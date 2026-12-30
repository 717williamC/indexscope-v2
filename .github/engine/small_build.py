"""Build an isolated, small-cap close from private source caches."""

import os, json, sys, tempfile, hashlib, subprocess, re
from datetime import date, datetime, timezone
from pathlib import Path
from types import SimpleNamespace
import pandas as pd
import fundamentals as f, sp500_screener as tech, watchlist
from research.discovery import snapshot

base = Path.cwd()
src, out = map(Path, sys.argv[1:3])
out.mkdir(exist_ok=True)
from operational.schedule import deadline
from small_sources import roster, extend, cap_basis
import yfinance as yf

yf.set_tz_cache_location(str(src / "yfcache"))
day = sys.argv[3]
fact_day = sys.argv[4] if len(sys.argv) > 4 else day
assert 0 <= (pd.Timestamp(day) - pd.Timestamp(fact_day)).days <= 2
cache = src / "facts" / fact_day
five = src / "sc5" / day
table, ids, hold_day = roster(src, day)


def digest(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()


def dumps(d):
    return json.dumps(d, allow_nan=False, separators=(",", ":")).replace("<", r"\u003c")


def read(p):
    return json.loads(Path(p).read_text())


companies = {p.stem[1:]: read(p) for p in cache.glob("s*.json")}
for k, v in companies.items():
    if (
        (v.get("shares") or 0) < 1000000
        or not v.get("shares_end")
        or v["shares_end"] > day
        or (date.fromisoformat(day) - date.fromisoformat(v["shares_end"])).days > 180
        or list(table.cik).count(k) > 1
    ):
        v["shares"] = None
frames = {}
quotes = {}
for p in sorted(five.glob("p*.json")):
    a = read(p)
    data = pd.DataFrame(
        a["indicators"]["quote"][0],
        index=pd.to_datetime(a["timestamp"], unit="s").normalize(),
    ).sort_index()
    ratio = (
        pd.Series(a["indicators"]["adjclose"][0]["adjclose"], index=data.index)
        / data.close
    )
    data[["open", "high", "low", "close"]] = data[["open", "high", "low", "close"]].mul(
        ratio, axis=0
    )
    t = p.stem[1:]
    assert a["meta"]["symbol"] == t and a["meta"]["currency"] == "USD"
    q = read(src / "quotes" / day / (t + ".json"))
    quotes[t] = q["info"]
    data = extend(t, data.loc[:day], q, day)
    if data.index[-1].date().isoformat() == day and data.close.iloc[-1] > 0:
        frames[p.stem[1:]] = data
dates = frames["SPY"].index
valid = sorted(set(table.ticker) & frames.keys())
print("missing", set(table.ticker) - set(valid), len(companies))
assert len(valid) == 603 and len(companies) >= 599
table = table[table.ticker.isin(valid)]


def field(k):
    return pd.DataFrame({t: df[k] for t, df in frames.items()}).reindex(dates)


prices = field("close")
tech.ETF_ASSETS["IJR"] = "S&P 600 proxy"
etf = tech.get_etf_view(prices.drop(columns=valid + ["IWD", "IWF", "^IRX"]))
monthly = prices.groupby(dates.to_period("M")).last()
ret = monthly.pct_change(fill_method=None)
rf = (monthly["^IRX"] / 1200).shift()
fac = pd.DataFrame(
    dict(MKT=ret.SPY - rf, SMB=ret.IWM - ret.SPY, HML=ret.IWD - ret.IWF, RF=rf)
).dropna()
close = prices[valid]
results, screens = tech.compute_signals(
    close, *(field(k)[valid] for k in ["high", "low", "volume"]), factors=fac
)
results = (
    table.set_index("ticker")[["name", "sector"]]
    .rename(columns=dict(name="Name", sector="Sector"))
    .join(results)
)
basis = {}
supplement = []
from copy import deepcopy

for t in valid:
    k = ids[t]
    c = companies.setdefault(k, dict(ttm={}, bs={}, annual={}))
    shares, basis[t] = cap_basis(
        c, quotes[t], close[t].iloc[-1], list(table.cik).count(k) > 1
    )
    c["shares"] = shares
    if basis[t].startswith("Yahoo"):
        c["shares_end"] = day
    path = src / "statements" / day / (t + ".json")
    if path.exists() and not c["annual"].get("revenue"):
        c["annual"] = read(path)
        supplement.append(t)
calc = deepcopy(companies)
for c in calc.values():

    def recent(k):
        return c.get(k) and 0 <= (pd.Timestamp(day) - pd.Timestamp(c[k])).days <= 365

    if not recent("bs_end"):
        c["bs"] = {}
    if not recent("ttm_end"):
        c["ttm"] = {}
    b = c["bs"]
    if not any(b.get(key) is not None for key in ["ltdebt", "stdebt", "shortborrow"]):
        b["ltdebt"] = float("nan")
    if b.get("cash") is None:
        b["cash"] = float("nan")
    for key in ("capex", "da"):
        if c["ttm"].get(key) is None:
            c["ttm"][key] = float("nan")
df = f.compute(table, dict(companies=calc), close.iloc[-1])
print("Basis", pd.Series(basis).value_counts().to_dict(), "supplement", len(supplement))

temp = tempfile.TemporaryDirectory()
os.chdir(temp.name)


def payload(file):
    return json.JSONDecoder().raw_decode(Path(file).read_text().split("const D = ")[1])[
        0
    ]


tech.write_dashboard(
    results,
    screens,
    "t",
    day,
    SimpleNamespace(cross_days=5, ma_cross_days=10, high_low_days=5, top=25),
    close=close,
)
f.build_page(df, day, day, "f")
T, F = payload("t"), payload("f")
tech.export_technical(results, close, day, etf=etf)
f.export_fundamentals(df, day)
os.environ["INDEXSCOPE_FULL_WATCHLIST"] = "lists"
ins = read(src / "insiders.json")
assert ins["asof"] == day and ins["issuers"] >= 590
watchlist.build(ins_path=src / "insiders.json")
W = read("lists")
for rule, key in [("ins_quality", "passQuality"), ("ins_quality_trend", "passTrend")]:
    selected, _ = watchlist.suggested(read("technical_latest.json"), read("fundamentals_latest.json"), ins, {"decision": {"rule": rule}})
    eligible = {r["t"] for r in selected}
    for row in W["sugg"]:
        row[key] = row["t"] in eligible
os.chdir(base)


def keyed(rows):
    return {v["t"]: v for v in rows}


stocks, funds = keyed(T["rows"]), keyed(F["rows"])
for t, r in funds.items():
    c = companies.get(ids[t], {})
    b = c.get("bs", {})
    r.update(
        statement={k: v for k, v in calc[ids[t]]["ttm"].items() if pd.notna(v)},
        review=basis[t] + (" · Yahoo annual statements" if t in supplement else ""),
        yahooQuote=quotes[t],
        balance=b,
        balanceDate=c.get("bs_end"),
        shareObs=c.get("shares"),
        assetsUSD=b.get("assets"),
        cashUSD=b.get("cash"),
        bookUSD=b.get("equity"),
    )
pins = {
    k: hashlib.sha256(dumps(v).encode()).hexdigest()
    for k, v in [
        ("technical", stocks),
        ("fundamental", funds),
        ("etf", etf),
        ("insiders", ins),
        ("holdings", table.to_dict("records")),
    ]
}
E = snapshot(stocks, funds, keyed(etf["rows"]), date.fromisoformat(day), pins)
E.update(version="smallcap-sampled-v2", scope="SPSM holdings proxy · exploratory")
print(E["eligible"])
bars = {}
for t, data in frames.items():
    tail = data.reindex(dates)[["open", "high", "low", "close", "volume"]].tail(756)
    tail = tail.iloc[
        max([i + 1 for i, bad in enumerate(tail.isna().any(axis=1)) if bad] + [0]) :
    ]
    if len(tail) >= 25:
        bars[t] = [str(tail.index[0].date()), tail.round(5).values.tolist()]
tape = dict(
    bars=bars,
    dates=list(dates[-756:].strftime("%Y-%m-%d")),
    end=day,
    prior={},
    log={},
    provider="Yahoo Finance · adjusted OHLC",
    source=pins["technical"],
)
Path(temp.name, "daily.json").write_text(dumps(tape))
trial = out / "snapshot.html"
if (
    trial.exists()
    and json.loads(trial.read_text().split('id="daily-bars">')[1].split("</script>")[0])
    == tape
):
    features = json.loads(
        trial.read_text().split('id="review-dates">')[1].split("</script>")[0]
    )["features"]
else:
    subprocess.run(["node", ".github/daily/features.cjs", temp.name], check=True)
    features = read(Path(temp.name, "features.json"))
template = Path("index.html").read_text()


def embedded(key):
    return json.loads(template.split('id="' + key + '">')[1].split("</script>")[0])


weekly = embedded("snapshot")["library"]["weekly"]
lists = {k: W[k] for k in ["watch", "risk", "sugg"]}
spy = keyed(etf["rows"])["SPY"]
L = dict(
    weekly=weekly,
    stocks=stocks,
    params=T["params"],
    descriptions=T["screens"],
    funds=funds,
    sectors=F["sectors"],
    market=F["mkt"],
    weights=F["weights"],
    rotation=dict(picks=etf["picks"], month=etf["month"]),
    etfs=etf["rows"],
    lists=lists,
    controls={k: len(v) for k, v in lists.items()},
    regime=dict(asof=day, **{k: spy[k] for k in ["ten", "a200", "r12"]}),
    insider={k: v for k, v in ins.items() if k != "companies"},
    rule="Officer/director purchases · Form 4 · no amendments",
)
created = datetime.now(timezone.utc).isoformat()
sources = [
    dict(
        name=k,
        file=k,
        sha=v,
        schema="Small Cap v2",
        date=hold_day if k == "holdings" else day,
        generated_at=created,
        count=(
            ins["filings_read"]
            if k == "insiders"
            else len(etf["rows"] if k == "etf" else valid)
        ),
        unit="rows",
    )
    for k, v in pins.items()
]
current = dict(
    asof=day,
    created=created,
    method=dict(
        version=E["version"],
        policy="Original eight formulas. Within-proxy ranks, SPY and US sector ETF references. Yahoo quote cap when shares agree within 2%, SEC conflicts above 5% withheld. Eligible SEC share inputs limited to 180 days. Yahoo annual history only for missing SEC annual revenue. Multiple classes excluded from valuation.",
        weights=E["weights"],
    ),
    changed=[],
    inputs=pins,
    sources=sources,
    coverage=E["coverage"],
    eligible=E["eligible"],
    deadline=deadline(day),
)
D = dict(
    technical=day,
    fundamental=day,
    fetched=fact_day,
    etf=day,
    weekly=weekly["reports"][0],
    watchDate=day,
    watchFund=day,
    watchTotal=len(W["watch"]),
    watch=W["watch"],
    confirmed=True,
    insider=L["insider"],
    suggested=W["sugg"],
    reconstructed=[],
    rules=W["rules"],
    months=[],
    cohorts=[],
    version="smallcap.close.1",
    holdings=hold_day,
    hashes=pins,
    provenance=sources,
    monitor=dict(
        current=current,
        history=[],
        archived=False,
        alerts=[
            f"Market caps {df.mcap.count()}/603 · verify share classes and incomplete debt in filings.",
        ],
    ),
    movement=None,
    library=L,
    experimental=E,
    equities=T["rows"],
    screens=T["screens"],
    breadth=T["breadth"],
    hl=5,
    sector=T["sectors"],
    funds=F["rows"],
    etfs=L["etfs"],
)
review = dict(
    date=day,
    candidate=E,
    features=features,
    dates={t: companies.get(ids[t], {}).get("shares_end") for t in valid},
    docs={},
    records={},
    ranges={},
    patch={},
    omit={},
)
for k, v in [
    ("snapshot", D),
    ("lab-aggregate", []),
    ("review-dates", review),
    ("daily-bars", tape),
]:
    a, b = template.split('id="' + k + '">')
    template = (
        a + 'id="' + k + '">' + dumps(v) + "</script>" + b.split("</script>", 1)[1]
    )
print(
    "caps",
    df.mcap.count(),
    "periods",
    df.period.count(),
    "charts",
    len(set(valid) & bars.keys()),
)
(out / "snapshot.html").write_text(template)
(out / "app.js").write_bytes(Path("app.js").read_bytes())
(out / "styles.css").write_bytes(Path("styles.css").read_bytes())
