"""Screen same-session quotes, reconcile daily bars and bind private inputs."""

from pathlib import Path
from datetime import datetime, timezone
from collections import Counter
import hashlib, json, math
import pandas as pd
import exchange_calendars as xc
from bars import validated, D, S

day = D["technical"]
base = Path("../yftrial") / day
cache = base / "built"
cal = xc.get_calendar("XNYS")
dates = cal.sessions_window(day, -756).strftime("%Y-%m-%d").tolist()
close = cal.session_close(day).timestamp()


def finite(x):
    return type(x) in (int, float) and math.isfinite(x)


def positive(x):
    return finite(x) and x > 0


def stamp(x):
    return (
        datetime.fromtimestamp(x, timezone.utc).date().isoformat()
        if positive(x)
        else None
    )


def digest(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()


def read(kind, t):
    path = base / kind / (t + ".json")
    if not path.exists():
        return {}
    r = json.loads(path.read_bytes())
    if r["ticker"] != t or r["kind"] != kind or r["version"] != "1.8.0":
        raise ValueError("identity " + t)
    return r["data"]


def aligned(a, t):
    ts = a.get("regularMarketTime")
    p = a.get("regularMarketPrice")
    return (
        a.get("symbol") == t
        and a.get("currency") == "USD"
        and positive(ts)
        and close - 60 <= ts <= close + 900
        and positive(p)
        and abs(p - S[t]["c"]) <= 0.0051
    )


def same_quote(r, a, t):
    if not aligned(a, t):
        return False
    return all(
        positive(r.get(k))
        and positive(
            a.get("regularMarket" + ("Day" if k in ("High", "Low") else "") + k)
        )
        and abs(r[k] - a["regularMarket" + ("Day" if k in ("High", "Low") else "") + k])
        <= (0 if k == "Volume" else 0.0051)
        for k in ("Open", "High", "Low", "Volume")
    )


def series(t, h, a, log):
    if not h or day not in h:
        return "No dated history"
    last = h[day]
    log.update(
        history=len(h),
        nativeClose=last.get("Close"),
        splits=sum(positive(r.get("Stock Splits")) for r in h.values()),
        dividends=sum(positive(r.get("Dividends")) for r in h.values()),
    )
    if last.get("Close") is None:
        if not same_quote(last, a, t):
            return "Quote and OHLCV mismatch"
        last = dict(last, Close=a["regularMarketPrice"])
        log["closeSource"] = "regularMarketPrice"
    else:
        log["closeSource"] = "history"
    if not positive(last["Close"]) or abs(last["Close"] - S[t]["c"]) > 0.0051:
        return "Unmatched close"
    if (
        not last["Low"]
        <= min(last["Open"], last["Close"])
        <= max(last["Open"], last["Close"])
        <= last["High"]
    ):
        from recover import recovery
        last = recovery(t,last,log)
        if last is None: return "Invalid daily range"
    h = {**h, day: last}
    if any(k not in dates for k in h if k >= dates[0]):
        return "Off session"
    frame = pd.DataFrame.from_dict(
        {k: v for k, v in h.items() if k >= dates[0]}, orient="index"
    )
    frame = frame[["Open", "High", "Low", "Close", "Volume"]]
    frame.columns = ["open", "high", "low", "close", "volume"]
    frame.loc[frame.volume <= 0, "volume"] = float("nan")
    b, breaks, gaps = validated(frame, pd.Index(dates))
    log.update(breaks=breaks, gaps=gaps, sessions=len(b))
    if len(b) < 20:
        return "Fewer than 20 contiguous sessions"
    return [
        b.index[0],
        [[round(float(v), 5) for v in row[:4]] + [int(row[4])] for row in b.values],
    ]


def build():
    cache.mkdir(exist_ok=True)
    manifest = {}
    bars = {}
    log = {}
    audit = {}
    prior = {}
    for path in sorted((base/"extra").glob("*.csv")):
        manifest["extra/"+path.name] = digest(path)
    for t in sorted(S):
        for kind in ("info", "history", "income_stmt", "balance_sheet", "cashflow"):
            path = base / kind / (t + ".json")
            if path.exists():
                manifest[kind + "/" + t] = digest(path)
        a = read("info", t)
        row = audit[t] = dict(
            quoteAligned=aligned(a, t),
            price=a.get("regularMarketPrice"),
            date=stamp(a.get("regularMarketTime")),
        )
        history = read("history", t)
        result = series(t, history, a, row)
        reference = S[t]["px"][-1]
        # Producer sparklines use auto-adjusted closes, including ex-dividend dates.
        previous = history.get(dates[-2], {}).get("Adj Close")
        row["priorCheck"] = within_price = (
            positive(previous)
            and positive(reference)
            and abs(previous / reference - 1) <= 0.002
        )
        if not within_price and isinstance(result, list):
            result = "Previous close conflict"
        if isinstance(result, str) and within_price:
            frame = pd.DataFrame.from_dict(
                {k: v for k, v in history.items() if dates[0] <= k < day},
                orient="index",
            )
            frame = frame[["Open", "High", "Low", "Close", "Volume"]]
            frame.columns = ["open", "high", "low", "close", "volume"]
            frame.loc[frame.volume <= 0, "volume"] = float("nan")
            b, _, _ = validated(frame, pd.Index(dates[:-1]))
            if len(b) >= 20:
                prior[t] = [
                    b.index[0],
                    [
                        [round(float(v), 5) for v in x[:4]] + [int(x[4])]
                        for x in b.values
                    ],
                ]
                row["previousSeries"] = len(b)
        if isinstance(result, str):
            log[t] = row["excluded"] = result
        else:
            bars[t] = result
            log[t] = [row["sessions"], row["breaks"], row["gaps"], None]
    print(
        "quotes",
        sum(r["quoteAligned"] for r in audit.values()),
        "series",
        len(bars),
        Counter(r.get("excluded") for r in audit.values()),
    )
    (cache / "manifest.json").write_text(json.dumps(manifest, sort_keys=True))
    (cache / "observations.json").write_text(json.dumps(audit))
    data = dict(
        bars=bars,
        prior=prior,
        log=log,
        end=day,
        dates=dates,
        source=digest(cache / "manifest.json"),
        provider="Yahoo Finance via yfinance 1.8.0",
    )
    (cache / "daily.json").write_text(
        json.dumps(data, allow_nan=False, separators=(",", ":"))
    )


if __name__ == "__main__":
    build()
