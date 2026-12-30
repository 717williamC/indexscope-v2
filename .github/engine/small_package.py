"""Combine two separately loaded dashboards in a private output folder."""

from pathlib import Path
import sys, re, shutil, json, hashlib

out = Path(sys.argv[1])
for f in [
    "apple-touch-icon.png",
    "favicon.png",
    "app.js",
    "styles.css",
    "indexscope.svg",
]:
    shutil.copy(f, out / f)
css = """<style>
.universes{display:flex;align-items:center;gap:6px;padding:9px 3%;background:var(--nav);color:#fff}
.universes a{border-radius:9px;padding:8px 15px;color:#ddd9f7;font-size:13px}
.universes a[aria-current]{background:#087966;color:white}
.universes a:last-child[aria-current]{background:#7135dc}
.universes a:hover{color:white}
</style>"""
violet = """<style>
:root,:root[data-theme=light]{--teal:#7135dc;--nav:#211638;--ink:#281d40;--edge:#e5def4;--muted:#675e79}
:root[data-theme=dark]{--teal:#c4a4ff;--nav:#150f25;--edge:#43335e;--paper:#1c1630;--ink:#f4efff;--muted:#c0b4d6;--shade132438:#1c1630;--shade1c3046:#251b3d}
body{background:#f8f7fc} [data-theme=dark] body{background:#100d1c}
#rail,.universes{background:linear-gradient(125deg,#281743,#150f29)}
#rail nav a[aria-current=page],#rail nav a:hover{background:#452974;color:#f5eaff}
.brand path{fill:#b697ff}
#morning .lens,#v3 .acHero,#askLab,.askTitle{background:radial-gradient(ellipse at 95% 0,#593691,transparent 66%),#20163b;border-color:#9873e8}
#morning .lens :is(summary,small){color:#d7bfff}
.lensTrack div{background:linear-gradient(90deg,#9865ed,#d4bbff)}
.guide summary{color:var(--teal)}
.scnote{margin:14px 3%;border-left:3px solid #9466ff;padding:6px 14px;font-size:13px}
[data-theme=dark] :is(input,select,textarea,dialog){background:#281f41}
</style>"""
for small in (False, True):
    name = "small.html" if small else "index.html"
    s = (out / "snapshot.html" if small else Path(name)).read_text()
    tabs = (
        '<div class="universes">'
        + "".join(
            '<a href="'
            + url
            + '"'
            + (' aria-current="page"' if small == i else "")
            + ">"
            + label
            + "</a>"
            for i, (url, label) in enumerate(
                [("index.html", "Large Cap · 500"), ("small.html", "Small Cap · 600")]
            )
        )
        + "</div>"
    )
    s = re.sub("<!--universes-->.*?<!--/universes-->", "", s, flags=re.S)
    s = s.replace(
        "<main>", "<main><!--universes-->" + css + tabs + "<!--/universes-->", 1
    )
    if small:
        d = json.loads(s.split('id="snapshot">')[1].split("</script>")[0])
        meta = d["insider"]
        checked = meta["filings_read"]
        expected = meta["expected"]
        s = (
            s.replace("<main>", "<main>" + violet, 1)
            .replace("S&amp;P 500", "Small Cap · SPSM", 2)
            .replace("./app.js?", "./small.js?")
        )
        s = s.replace(
            '<div id="health"',
            f'''<div class="scnote"><b>Small Cap Research · {d["technical"]}</b> · Holdings {d["holdings"]}<br>603 stock holdings in State Street’s SPSM ETF, a proxy for the S&amp;P SmallCap 600. Rankings use this group only. SPY and sector ETFs remain model references.<details><summary>Sources &amp; limitations</summary>Yahoo Finance adjusted prices · SEC facts cutoff {d["fetched"]} · yfinance quotes and selected annual statements · IJR sectors · industries from Wikipedia and Stock Analysis. Fund exposures agree by symbol including swaps. Membership is a proxy. Verify debt, shares and valuation ratios against filings. Weekly reports cover the broader market. Reviewed {checked} of {expected} recent Form 4 filings from {meta["issuers"]} issuers. Amendments excluded. No small-cap forward recording or historical tests.</details></div><div id="health"''',
            1,
        )
    (out / name).write_text(s)
js = Path("app.js").read_text()
js = re.sub(r"^window.labPaths=.*$", "window.labPaths={};", js, flags=re.M)
for a, b in [
    (
        'const D = reviewedView(JSON.parse($("snapshot").textContent));',
        'const D = JSON.parse($("snapshot").textContent);',
    ),
    ('let selected = "SPY"', 'let selected = "IJR"'),
    ('["SPY", "QQQ", "IWM", "TLT"]', '["IJR", "IWM", "SPY", "TLT"]'),
    ("indexscope.strategies.v1", "indexscope.small.strategies.v1"),
    ("indexscope.theme", "indexscope.small.theme"),
    (
        "function gate(c) {",
        'function gate(c) { return "<p>Small-cap historical holdings and dated financials are unavailable.</p>";',
    ),
    (
        "function archive() {",
        'function archive() { return put("main",panel("Small-cap history","No point-in-time small-cap backtest is available."));',
    ),
    (
        "tracking();",
        '$("body").innerHTML="<p>No small-cap picks have been recorded.</p>"; return;',
    ),
    (
        'const worker = "https://indexscope-ai',
        'return; const worker = "https://indexscope-ai',
    ),
    ("#24bda2", "#9466ff"),
    ("of the S&P 500", "of the small-cap sample"),
    ("across the whole S&P 500", "across the small-cap sample"),
]:
    assert a in js, a
    js = js.replace(a, b)
js = (
    js.replace("NVDA/AMD", "ALKS/ACAD")
    .replace("NVDA/JPM", "ALKS/MTCH")
    .replace("Nvidia and AMD", "Alkermes and Acadia")
    .replace("Nvidia and JPMorgan", "Alkermes and Match Group")
    .replace("Compare NVDA and AMD", "Compare ALKS and ACAD")
    .replace(
        "Choose 434 names, Residual Momentum, quarterly rebalancing and 10 stocks.",
        "Small-cap historical runs are unavailable.",
    )
)
js = js.replace(
    "Insider update unavailable", "Incomplete filings · partial list"
).replace(
    'key === "sugg" && !D.insider.complete', 'key === "sugg" && !D.insider.complete'
)
js = js.replace(
    '["Item", ...names],\n        [\n          ["Trailing anchor"',
    '["Item", ...names],\n        [\n          ["Capitalization basis", ...rs.map(r=>esc(r.f.review))],["Yahoo reported cap", ...rs.map(r=>bn(r.f.yahooQuote?.marketCap))],["Trailing anchor"',
)
js = js.replace(
    'select("ref", "Control", ["SPY", "RSP", "EW"])',
    'select("ref", "Control", ["IJR", "IWM", "SPY", "EW"])',
).replace(
    "Compare with SPY, RSP and eligible EW",
    "Compare with IJR, IWM, SPY and eligible EW",
)
js = js.replace("https://indexscope-ai.717william.workers.dev", "about:blank")
# Keep the full purchase list and offer the original producer's nested screens.
js = js.replace('routes.indexOf(location.hash.startsWith("#lab/")', 'routes.indexOf(location.hash==="#watchlist/insider" ? "watchlist" : location.hash.startsWith("#lab/")')
assert js.count("const rows = L.lists;") == 1
js = js.replace("const rows = L.lists;", """
  const rows = {...L.lists, sugg:L.lists.sugg.map(r=>({...r,...r.ins}))};
  // December's original export stored the producer's checks as reasons.
  const quality = r => r.passQuality ?? list(r.good).some(x=>x.startsWith("Quality "));
  const trend = r => r.passTrend ?? list(r.good).some(x=>x.startsWith("Healthy trend:"));
  const tiers = [
    ["High conviction · Quality + trend",r=>quality(r)&&trend(r)],
    ["Quality only",quality],
    ["All insider buying",()=>true]
  ];
""").replace('  function draw() {\n    const key = $("listName").value,', """
  const filters = document.createElement("section");
  filters.innerHTML = '<div class="tools">'+tiers.map(([label,test],i)=>
    '<button type="button" data-tier="'+i+'">'+label+' · '+rows.sugg.filter(test).length+'</button>').join("")+'</div>'+
    '<p>At least one officer or director reported $50,000 or more in purchases in filings over the last 60 calendar days. Quality requires a score of 60+, at most one financial flag and no loss flag. High conviction also requires Stage 2 or both price and the 50-day average above the 200-day average.</p>'+
    '<small>Experimental Small Cap screen · No independent Small Cap backtest. Counts precede search and sector filters. Buyer details show up to five reported owner/title groups.</small>';
  $("matches").before(filters);
  let tier=0;
  const picker=$("listName");
  if(location.hash==="#watchlist/insider")picker.value="sugg";
  const buttons=filters.querySelectorAll("button");
  buttons.forEach((b,i)=>b.onclick=()=>{tier=i;draw()});
  function draw() {
    filters.hidden=picker.value!=="sugg";
    buttons.forEach((b,i)=>{
      b.setAttribute("aria-pressed",String(i===tier));
      b.style.cssText=i===tier?"background:#6943af;color:white;border-color:#6943af":"";
    });
    const key = $("listName").value,""").replace(
    'const found = rows[key].filter(', 'const found = (key==="sugg"?rows.sugg.filter(tiers[tier][1]):rows[key]).filter('
).replace('Explore Insider Intelligence →</a>', 'Explore Insider Intelligence →</a> <a class="eqJump" href="#watchlist/insider">Insider buying screens →</a>')
assert 'const filters = document.createElement("section");' in js and 'tiers[tier][1]' in js

(out / "small.js").write_text(js)
page = out / "small.html"
page.write_text(
    re.sub(
        r'src="./small.js\?v=[a-f0-9]+"',
        'src="./small.js?v=' + hashlib.sha256(js.encode()).hexdigest()[:12] + '"',
        page.read_text(),
    )
)
