"""Manual private collection only. No dashboard writes or signed capture."""

import sys, time, json, datetime as dt, math
from pathlib import Path
from delta import prior, reuse, merge
from urllib.parse import urlsplit
import yfinance as yf
from curl_cffi import requests


class Trial(requests.Session):
    def request(self, *a, **kw):
        log = dest / "requests.log"
        if log.exists() and any(
            x.split()[1] in ("401", "403", "429") for x in log.read_text().splitlines()
        ):
            raise SystemExit("Prior restriction")
        r = super().request(*a, **kw)
        with (dest / "requests.log").open("a") as log:
            print(
                now(),
                r.status_code,
                urlsplit(r.url).hostname,
                urlsplit(r.url).path,
                file=log,
            )
        if r.status_code in [429, 403, 401]:
            raise SystemExit("Stopped on access restriction " + str(r.status_code))
        return r


def now():
    return dt.datetime.now(dt.timezone.utc).isoformat()


def save(file, record):
    tmp = file.with_suffix(".tmp")
    tmp.write_text(json.dumps(record, allow_nan=False, sort_keys=True))
    tmp.replace(file)


def fetch(t, kind, pause=2):
    folder = dest / kind
    folder.mkdir(exist_ok=True)
    path = folder / (t + ".json")
    if path.exists():
        r = json.loads(path.read_bytes())
        if r["ticker"] != t or r["kind"] != kind:
            raise ValueError("cache identity")
        return
    quote = dest / "info" / (t + ".json")
    current = json.loads(quote.read_bytes())["data"] if quote.exists() else {}
    prev = prior(dest, t, kind) if kind != "info" else None
    if kind not in ("info", "history") and reuse(prev, current, day):
        save(path, prev)
        return
    obj = yf.Ticker(t, session=session)
    for attempt in range(2):
        started = now()
        try:
            if kind == "info":
                result = obj.info
                if result.get("symbol") != t:
                    raise ValueError("wrong symbol")
                data = {
                    k: v
                    for k, v in result.items()
                    if type(v) in (float, int, str, bool)
                    and (type(v) != float or math.isfinite(v))
                }
            else:
                if kind == "history":
                    start = 21 if prev else 1135
                    frame = obj.history(
                        start=str(
                            dt.date.fromisoformat(day) - dt.timedelta(days=start)
                        ),
                        end=str(dt.date.fromisoformat(day) + dt.timedelta(days=1)),
                        auto_adjust=False,
                        actions=True,
                        repair=False,
                        keepna=True,
                    )
                    if (
                        frame.index.has_duplicates
                        or not frame.index.is_monotonic_increasing
                    ):
                        raise ValueError("calendar")
                    frame.index = frame.index.strftime("%Y-%m-%d")
                else:
                    frame = getattr(obj, kind)
                    frame.columns = frame.columns.strftime("%Y-%m-%d")
                if frame.empty:
                    raise ValueError("no rows")
                data = json.loads(frame.to_json(orient="index"))
                if kind == "history" and prev:
                    data = merge(prev["data"], data, day)
                    if data is None:
                        prev = None
                        raise RuntimeError("full history required")
            save(
                path,
                dict(
                    quarter=current.get("mostRecentQuarter"),
                    requested=started,
                    received=now(),
                    version=yf.__version__,
                    ticker=t,
                    kind=kind,
                    data=data,
                ),
            )
            print(now(), kind, t, len(data), flush=True)
            break
        except Exception as exc:
            print(now(), kind, t, "error", type(exc).__name__, flush=True)
            if attempt or isinstance(exc, ValueError):
                break
            time.sleep(8)
    time.sleep(pause)


if __name__ == "__main__":
    if "--authorized" not in sys.argv or yf.__version__ != "1.8.0":
        raise SystemExit("authorization and version required")
    source = json.loads(
        Path("index.html").read_text().split('id="snapshot">')[1].split("</script>")[0]
    )
    day = source["technical"]
    dest = Path("../yftrial") / day
    dest.mkdir(exist_ok=True)
    yf.set_tz_cache_location(str(dest / ("cache-" + sys.argv[2])))
    session = Trial(impersonate="chrome")
    names = sorted(source["library"]["stocks"])
    import re

    if len(names) != 503 or any(
        not re.fullmatch("[A-Z0-9.-]{1,12}", t) or ".." in t for t in names
    ):
        raise ValueError("roster review required")
    if sys.argv[2:] == ["supplement"]:
        for t in sorted(
            names,
            key=lambda t: (
                t
                not in (
                    "DHR",
                    "CHRW",
                    "HRL",
                    "CIEN",
                    "NKE",
                    "IBKR",
                    "V",
                    "BRK-B",
                    "MA",
                    "SPG",
                )
            ),
        ):
            for kind in ("history", "income_stmt", "balance_sheet", "cashflow"):
                fetch(t, kind, 0.55)
        sys.exit()
    for kind in sys.argv[2:]:
        assert kind in (
            "info",
            "history",
            "income_stmt",
            "balance_sheet",
            "cashflow",
            "quarterly_income_stmt",
            "quarterly_balance_sheet",
            "quarterly_cashflow",
        )
        for t in sorted(
            names,
            key=lambda t: (
                t
                not in (
                    "DHR",
                    "CHRW",
                    "HRL",
                    "CIEN",
                    "NKE",
                    "IBKR",
                    "V",
                    "BRK-B",
                    "MA",
                    "SPG",
                )
            ),
        ):
            fetch(t, kind)
