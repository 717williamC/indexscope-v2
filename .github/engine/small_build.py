"""Build an isolated, fixed-date small-cap preview from private source caches."""

import os, json, sys, tempfile, hashlib, subprocess, re
from datetime import date, datetime, timezone
from pathlib import Path
from types import SimpleNamespace
import pandas as pd
import fundamentals as f, sp500_screener as tech, watchlist
from research.discovery import snapshot

base = Path.cwd()
src, out = map(Path, sys.argv[1:])
out.mkdir(exist_ok=True)
day = "2026-12-28"
cache = src / "facts" / day
five = src / "sc5" / "2026-12-29"
hold = pd.read_excel(src / "spsm.xlsx", header=4).iloc[:604]
hold = hold[hold.Ticker != "-"].set_index("Ticker")
assert len(hold) == 603 and hold.index.is_unique
wiki = (
    pd.concat([pd.read_html(src / n)[0] for n in ["scwiki", "wiki400", "wiki500"]])
    .drop_duplicates("Symbol")
    .set_index("Symbol")
)
ids = {
    r["ticker"]: str(r["cik_str"])
    for r in json.loads((src / "ciks").read_text()).values()
}
table = (
    pd.DataFrame(
        dict(
            name=hold.Name,
            sector=wiki["GICS Sector"].reindex(hold.index).fillna("Unclassified"),
            industry=wiki["GICS Sub-Industry"]
            .reindex(hold.index)
            .fillna("Unavailable"),
            cik=hold.index.map(ids),
        )
    )
    .rename_axis("ticker")
    .reset_index()
)
print(
    "Supplemental classifications",
    table[table.sector == "Unclassified"].ticker.tolist(),
)
import html

for i, r in table[table.sector == "Unclassified"].iterrows():
    profile = (src / "scsector" / r.ticker).read_text()
    for key in ["industry", "sector"]:
        label = html.unescape(
            re.findall('href="/stocks/' + key + '/[^"]+">([^<]+)', profile)[0]
        )
        table.loc[i, key] = {
            "Technology": "Information Technology",
            "Healthcare": "Health Care",
        }.get(label, label)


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
        or (date.fromisoformat(day) - date.fromisoformat(v["shares_end"])).days > 180
        or list(table.cik).count(k) > 1
    ):
        v["shares"] = None
frames = {}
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
    data = data.loc[:day]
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
df = f.compute(table, dict(companies=companies), close.iloc[-1])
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
watchlist.build()
W = read("lists")
os.chdir(base)


def keyed(rows):
    return {v["t"]: v for v in rows}


stocks, funds = keyed(T["rows"]), keyed(F["rows"])
for t, r in funds.items():
    c = companies.get(ids[t], {})
    b = c.get("bs", {})
    r.update(
        statement=c.get("ttm", {}),
        balance=b,
        balanceDate=c.get("bs_end"),
        shareObs=c.get("shares"),
        assetsUSD=b.get("assets"),
        cashUSD=b.get("cash"),
        bookUSD=b.get("equity"),
    )
pins = {
    k: hashlib.sha256(dumps(v).encode()).hexdigest()
    for k, v in [("technical", stocks), ("fundamental", funds), ("etf", etf)]
}
E = snapshot(stocks, funds, keyed(etf["rows"]), date.fromisoformat(day), pins)
E.update(version="smallcap-sampled-v1", scope="SPSM holdings proxy · exploratory")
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
    insider=dict(asof=None, complete=False),
    rule=None,
)
created = datetime.now(timezone.utc).isoformat()
sources = [
    dict(
        name=k,
        file=k,
        sha=v,
        schema="Small cap trial 1",
        date=day,
        generated_at=created,
        count=len(etf["rows"] if k == "etf" else valid),
        unit="rows",
    )
    for k, v in pins.items()
]
current = dict(
    asof=day,
    created=created,
    method=dict(
        version=E["version"],
        policy="Original eight formulas. Within-proxy ranks, SPY and US sector ETF references. SEC shares limited to 180 days. Multiple classes excluded from valuation.",
        weights=E["weights"],
    ),
    changed=[],
    inputs=pins,
    sources=sources,
    coverage=E["coverage"],
    eligible=E["eligible"],
    deadline="2026-12-30T03:00:00Z",
)
D = dict(
    technical=day,
    fundamental=day,
    fetched=created[:10],
    etf=day,
    weekly=weekly["reports"][0],
    watchDate=day,
    watchFund=day,
    watchTotal=len(W["watch"]),
    watch=W["watch"],
    confirmed=True,
    insider=L["insider"],
    suggested=[],
    reconstructed=[],
    rules=W["rules"],
    months=[],
    cohorts=[],
    version="smallcap.preview.1",
    hashes=pins,
    provenance=sources,
    monitor=dict(
        current=current,
        history=[],
        archived=False,
        alerts=[
            "Static preview · insider filings and tracking unavailable",
            "SEC shares and debt may be incomplete. Verify valuations.",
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
