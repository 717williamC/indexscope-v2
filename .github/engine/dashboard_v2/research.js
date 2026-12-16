// Current snapshot lookups only. No historical mapping or score recomputation.
const technical = new Map(D.equities.map((r) => [r.t, r]));
const fundamental = new Map(D.funds.map((r) => [r.t, r]));
const symbols = [
  ...new Set([...technical.keys(), ...fundamental.keys()]),
].sort();
const formula = `<details class="guide"><summary>How the legacy Buy Score works</summary>
<p>Eligible when close &gt; 200-day SMA and 50-day SMA &gt; 200-day SMA. Each component uses the full technical cross-section with available inputs, before the trend filter.</p>
<p>Momentum = close 21 sessions ago ÷ close 252 sessions ago − 1. Momentum percentile = 100 × average ascending rank ÷ valid count. Pullback percentile = 100 × (1 − RSI(14) average ascending rank ÷ valid count).</p>
<p>Legacy Buy Score = 0.5 × momentum percentile + 0.5 × pullback percentile. Components and total are rounded independently by the publisher. Fundamental scores remain separate.</p></details>`;
const yes = (v) => (v === true ? "Yes" : v === false ? "No" : NA);
const decimal = (v) => (num(v) ? v.toFixed(2) : NA);
const symbolRoute = (...names) =>
  "#company/" + names.map(encodeURIComponent).join("/");
function drill(t) {
  location.hash = symbolRoute(t);
}
const definitions = {
  "RSI (14)":
    "14-period relative strength index. Lower values increase the legacy pullback component.",
  "Relative volume":
    "Published volume multiple relative to its recent average.",
  "12–1 momentum":
    "Close 21 sessions ago divided by close 252 sessions ago, minus one.",
  "Sector above 200d":
    "Percentage of the technical sector above its own 200-day moving average.",
  "Published flags":
    "Warnings from the fundamental snapshot. An empty list does not establish safety.",
  "Published score":
    "Original Buy Score on a 0–100 scale. Independently rounded inputs may not sum to the printed score.",
  "Trend gate passed":
    "Both the close and 50-day average must exceed the 200-day simple moving average.",
};
function metricLabel(k) {
  const text = definitions[k];
  return text
    ? `<button class="hint" data-hint="${esc(k)}" title="${esc(text)}" aria-label="${esc(k)} definition">${k} ⓘ</button>`
    : esc(k);
}
function comparison([left, right]) {
  const a = fundamental.get(left),
    b = fundamental.get(right);
  const ta = technical.get(left),
    tb = technical.get(right);
  if (!a || !b || !ta || !tb || D.technical !== D.fundamental || !D.technical)
    return '<p class="warning">Comparison unavailable · Missing records or mismatched dates.</p>';
  const differences = (x, y, fields) =>
    fields
      .map(([key, label]) => {
        if (!num(x[key]) || !num(y[key])) return esc(label) + " unavailable";
        const gap = Number(x[key].toFixed(2)) - Number(y[key].toFixed(2));
        return (
          esc(label) +
          (Math.abs(gap) < 0.005
            ? " tied"
            : " " +
              Math.abs(gap).toFixed(2) +
              " " +
              (gap > 0 ? "higher" : "lower"))
        );
      })
      .join(" · ");
  const flags = (r) =>
    Array.isArray(r.flags)
      ? r.flags.map(esc).join(", ") || "None reported"
      : NA;
  return `<article class="panel contrast"><h2>${esc(left)} relative to ${esc(right)}</h2>
 <p>Technical percentiles · ${differences(ta, tb, [
   ["mp", "Momentum"],
   ["pp", "Pullback"],
 ])}</p>
 <p>Sector scores · ${differences(a, b, [
   ["Quality", "Quality"],
   ["Strength", "Strength"],
   ["Value", "Value"],
   ["Growth", "Growth"],
 ])}</p>
 <p>Differences in displayed points. Higher pullback means lower relative RSI. Sector scores use each company’s own peer group. Fiscal periods may differ.</p>
 <b>Reported flags</b><p>${esc(left)} · ${flags(a)}<br>${esc(right)} · ${flags(b)}</p></article>`;
}
function company(names) {
  const [first, second] = names;
  const title = (t) => technical.get(t)?.n || fundamental.get(t)?.name || NA;
  const values = names.map((t) => {
    const r = technical.get(t) || {},
      f = fundamental.get(t) || {};
    const sector = D.sector.find((s) => s.s === r.s);
    const eligible =
      r.a200 === false || r.m === false
        ? false
        : r.a200 === true && r.m === true
          ? true
          : null;
    return {
      "Price & trend": {
        Close: money(r.c),
        "Daily change": change(r.chg),
        Stage: esc(r.stg),
        "Above 50-day SMA": yes(r.a50),
        "Above 200-day SMA": yes(r.a200),
        "50-day > 200-day": yes(r.m),
        "From 52-week high": pct(r.off),
        "Relative volume": decimal(r.rv),
      },
      "Legacy Buy Score": {
        "Published score": fmt(r.sc),
        "Trend gate passed": yes(eligible),
        "Momentum percentile · 50%": fmt(r.mp),
        "Pullback percentile · 50%": fmt(r.pp),
        "12–1 momentum": pct(r.mom),
        "63-session change": pct(r.r3),
        "RSI (14)": fmt(r.rsi),
      },
      "Valuation & fundamentals": {
        "Fiscal period": esc(f.period),
        "P/E": decimal(f.pe),
        "Price / book": decimal(f.pb),
        "Price / sales": decimal(f.ps),
        Value: decimal(f.Value),
        Quality: decimal(f.Quality),
        Strength: decimal(f.Strength),
        Growth: decimal(f.Growth),
      },
      "Sector & risk": {
        "Technical sector": esc(r.s),
        "Sector above 200d": num(sector?.a200) ? sector.a200 + "%" : NA,
        "Sector mean day": pct(sector?.chg),
        "Fundamental sector": esc(f.sector),
        Industry: esc(f.industry),
        "Net debt / EBITDA": decimal(f.netdebt_ebitda),
        "Published flags": Array.isArray(f.flags)
          ? f.flags.map(esc).join(" · ") || "None reported"
          : NA,
      },
    };
  });
  const options = symbols
    .map((t) => `<option value="${esc(t)}">${esc(title(t))}</option>`)
    .join("");
  $("content").innerHTML = `<a href="#opportunities">← Top Opportunities</a>
 <h1>${second ? "Company comparison" : esc(first) + " · " + esc(title(first))}</h1>
 <p>${stamp(0)} &nbsp; / &nbsp; ${stamp(2)} &nbsp; / &nbsp; ${stamp(3)}</p>
 <div class="tools"><form id="switch"><label>Company<input id="primary" list="tickers" value="${esc(first)}" required></label><button>Open</button></form>
 <form id="pair"><label>Compare with<input id="peer" list="tickers" placeholder="Ticker" value="${esc(second || "")}" required></label><button>Compare</button></form>
 ${second ? `<a href="${symbolRoute(first)}">Remove comparison</a>` : ""}<datalist id="tickers">${options}</datalist></div>
 <p role="status" id="message"></p>
 ${second ? `<div class="signals companies">${names.map((t) => `<div><a href="${symbolRoute(t)}">${esc(t)} · ${esc(title(t))}</a><strong>${money(technical.get(t)?.c)} &nbsp; ${change(technical.get(t)?.chg)}</strong></div>`).join("")}</div>` : ""}
 <p>Current ticker lookup only. Historical identity and filing availability unverified. Source dates have no intraday timestamps.</p>
 ${second ? comparison(names) : ""}
 <p>Historical company trends unavailable · No verified dated share-class series.</p>
 ${modelProfile(names)}
 ${formula}
 <div class="models">${Object.keys(values[0])
   .map(
     (section) => `<article class="panel research"><h2>${section}</h2>
 <table><thead><tr><th scope="col">Measure</th>${names.map((t) => `<th scope="col"><a href="${symbolRoute(t)}" title="${esc(title(t))}">${esc(t)}</a></th>`).join("")}</tr></thead>
 <tbody>${Object.keys(values[0][section])
   .map(
     (k) =>
       `<tr><th scope="row">${metricLabel(k)}</th>${values.map((v) => `<td>${v[section][k]}</td>`).join("")}</tr>`,
   )
   .join("")}</tbody></table></article>`,
   )
   .join("")}</div>`;
  document
    .querySelectorAll(".hint")
    .forEach(
      (b) =>
        (b.onclick = () =>
          modal(
            b.dataset.hint,
            "<p>" + esc(definitions[b.dataset.hint]) + "</p>",
          )),
    );
  for (const id of ["switch", "pair"])
    $(id).onsubmit = (e) => {
      e.preventDefault();
      const t = $(id === "switch" ? "primary" : "peer")
        .value.trim()
        .toUpperCase();
      if (!symbols.includes(t) || (id === "pair" && t === first)) {
        $("message").textContent = "Choose a different available ticker.";
        return;
      }
      location.hash = id === "switch" ? symbolRoute(t) : symbolRoute(first, t);
    };
}
function intelligence() {
  const spy = etf("SPY");
  const sectors = D.etfs
    .filter((r) => r.g === "Sector" && num(r.r1))
    .sort((a, b) => b.r1 - a.r1);
  const valid = D.equities.filter((r) => typeof r.a200 === "boolean").length;
  return `<article class="panel context"><h2>Market conditions</h2>
 <p>Descriptive snapshot · Unvalidated · ${stamp(1)}</p><div class="signals">
 <div>SPY above 200-day SMA<strong>${yes(spy.a200)}</strong></div>
 <div>Stocks with a 200-day reading<strong>${valid} / ${fmt(D.breadth.n)}</strong></div>
 <div>Sector ETFs ahead of SPY · 21d<strong>${num(spy.r1) && sectors.length ? sectors.filter((r) => r.r1 > spy.r1).length + " / " + sectors.length : NA}</strong></div>
 </div><details class="guide"><summary>Interpret breadth and relative strength</summary>
 <p>Published breadth divides the number above the average by the entire screen, including missing readings. Changes in participation over 21 sessions are unavailable. No recovery classification is assigned.</p>
 <p>ETF change minus SPY change over 21 sessions, in percentage points from rounded figures. Descriptive market changes before costs. See Sector Rotation for all sectors.</p></details>
 <p>Leading sector ETFs · 21-session change minus SPY</p><div class="tools">${sectors
   .slice(0, 3)
   .map(
     (r) =>
       `<span>${esc(r.n)} <b>${num(spy.r1) ? (r.r1 - spy.r1).toFixed(1) + " pp" : NA}</b></span>`,
   )
   .join("")}</div></article>`;
}
function tracking() {
  $("body").innerHTML =
    `<article class="panel"><h2>Recorded insider cohorts</h2>
 <p>Tracker snapshot · ${stamp(5)} · Execution and maturity unverified independently. Gross and net returns unavailable. Pending status comes from the published tracker, without extrapolation.</p>
 ${
   D.cohorts
     .map(
       (c) => `<section class="cohort"><h2>${esc(c.date)} · ${esc(c.rule)}</h2>
 <p>${c.picks.length} recorded picks · ${c.picks.map((p) => esc(p.t)).join(", ")}</p>
 <div class="signals"><div>3 months<strong>${esc(c.maturity["3M"])}</strong></div><div>6 months<strong>${esc(c.maturity["6M"])}</strong></div><div>Verified SPY / RSP returns<strong>Unavailable</strong></div></div></section>`,
     )
     .join("") || NA
 }
 <div id="table"></div></article>`;
  table(
    D.cohorts.flatMap((c) => c.picks.map((p) => ({ ...p, date: c.date }))),
    {
      date: "Snapshot",
      t: "Ticker",
      insiders: "Insiders",
      total: "Reported USD",
    },
  );
}
render();

/* IndexScope education begins */
// IndexScope education. All examples are independent of the market snapshot.
;(() => {
const weights = {"Quality Momentum": {"residual": 40, "profitability": 30, "adjusted": 20, "strength": 10}, "Momentum Pullback": {"momentum": 40, "reversal": 35, "adjusted": 25}, "Residual Momentum": {"residual": 60, "relative": 25, "consistency": 15}, "Contrarian Recovery": {"severity": 40, "profitability": 30, "strength": 30}, "Fundamental Value": {"earnings": 25, "cashflow": 25, "profitability": 30, "strength": 20}, "Defensive Compounders": {"profitability": 40, "stability": 30, "strength": 30}, "Volatility Compression": {"compression": 40, "consistency": 25, "volume": 20, "acceleration": 15}, "Sector Rotation": {"rotation": 40, "relative": 30, "acceleration": 15, "growth": 15}};
const names = Object.keys(weights);
const lessons = [
["Quality Momentum","Is a rising stock backed by a profitable business?","A parts maker gains 12% while the broad market barely moves. It keeps $18 of every $100 of sales after operating costs. Check how much of its rise remains after accounting for the market.","Unusual past gains and operating margins carry most of the score. A strong trend can offset ordinary leverage.","An expensive stock can fall sharply if margins shrink. A whole sector moving together can also look like company-specific strength.","Stock versus market",[100,102,101,105,107,106,109,112],[100,101,99,101,102,100,101,102]],
["Momentum Pullback","Has a longer-term winner dipped recently?","A retailer climbs from $50 to $70 and pulls back to $64.40. The model checks whether its recent drop was larger than its relationship with SPY would suggest.","Earlier gains and an unusually weak recent stretch coincide. The close must be above its 200-session average and 12–1 momentum must be positive.","A profit warning can turn a dip into a long decline. Check what changed before treating a lower price as attractive.","Price during an uptrend",[50,54,53,60,64,70,67,64.4]],
["Residual Momentum","Did a stock outperform what its usual market sensitivity would explain?","Two stocks rise 8%. A market model expected one to rise 7% and the other 2%. Before adjusting for noise, their unexplained gains are one and six percentage points.","Positive market-adjusted surprises, outperformance versus sector peers and frequent gains contribute. The market adjustment gets the largest weight.","Sector news and changes in market sensitivity can masquerade as company news. The regression uses SPY alone.","Stock versus market-model estimate",[100,101,103,102,104,106,105,108],[100,101,101,100,101,102,101,102]],
["Contrarian Recovery","Is a beaten-down but profitable business starting to recover?","A manufacturer falls from $100 to $65 and recovers to $68. It is still 32% below its high. For eligibility, today’s close must exceed both the 11th most recent sampled price and the average of the last ten samples.","A deep decline combines with operating profit and low leverage after the recovery test passes. The larger decline earns more points here.","A rebound may be temporary. Old financial statements may miss a permanent loss of customers.","Price after a decline",[100,91,83,71,65,66,67,68]],
["Fundamental Value","How much profit and cash generation come with the price?","A company worth $1 billion earns $80 million and generates $60 million after capital spending. Its earnings yield is 8% and free cash flow yield is 6%. Neither is a promised payout.","Large yields relative to peers combine with solid operating margins and lower leverage. The lowest price alone cannot tell you this.","A one-time gain or a cyclical peak can make a shrinking business look cheap. Check several years of cash flows.","Earnings yield versus cash flow yield (%)",[4,5,5,6,7,8,7,8],[3,3,4,4,5,5,6,6]],
["Defensive Compounders","Does a profitable, lightly indebted business trade relatively steadily?","A household goods company keeps a stable margin while its shares fluctuate less than a volatile peer. Compare how much the two paths swing, even if both finish higher.","Higher operating margins, lower sampled volatility and lower debt relative to equity are favored. The model does not directly measure reinvestment or compounding.","Steady prices can hide expensive valuations or slow growth. Even defensive shares can lose money.","Steadier stock versus volatile peer",[100,101,100,102,103,102,104,105],[100,110,94,111,92,107,97,105]],
["Volatility Compression","Have price swings narrowed while participation and direction improve?","A stock used to move roughly 4% between observations and now moves about 1%. A rise on heavy trading adds support. A fall on heavy trading counts against it.","Recent swings are small relative to earlier swings. Frequent gains, signed volume and improving momentum add points.","Quiet trading alone gives no reliable direction. An earnings announcement can break the range downward.","Price swings narrowing",[100,108,94,105,97,103,99,102,101,102,101,102]],
["Sector Rotation","Which companies are leading a strong part of the market?","A sector ETF gains 10% while a supplier gains 15%. Relative strength is 1.15 divided by 1.10 minus one, or about 4.55%. Revenue growth also rises from 5% to 9%.","A strong sector and a stock beating that sector drive most points. Faster price gains and improving revenue growth help.","Several leaders may share the same exposure. A change in rates or commodity prices could hurt them together.","Stock versus sector ETF",[100,99,103,105,104,108,111,115],[100,100,102,103,102,105,107,110]]
];
const factors = {
 residual:["Residual momentum","How far the stock ran ahead of its usual relationship with SPY. Sum the next 11 regression errors after fitting the first 41 returns, divided by the fit error standard deviation times √11."],
 profitability:["Profitability","Operating margin. Annual operating income divided by positive revenue. It measures cents kept per sales dollar before interest and tax, only one aspect of quality."],
 adjusted:["Risk-adjusted momentum","12–1 momentum divided by sampled volatility. With equal positive gains, the smoother stock scores higher."],
 strength:["Financial strength","Negative debt-to-equity. Lower nonnegative debt per dollar of equity ranks higher. This narrow measure says little about cash on hand. Reported zero debt can reflect missing inputs."],
 momentum:["Momentum","Return from 252 sessions ago to 21 sessions ago. Skipping the most recent month separates earlier winners from recent moves."],
 reversal:["Residual reversal","Negative sum of the last ten market-model errors divided by fit error deviation times √10. Unexpectedly weak recent returns score higher."],
 relative:["Sector-relative strength","Divide one plus the stock’s 63-session return by one plus its sector ETF return, then subtract one. Positive means the stock led."],
 consistency:["Return consistency","Share of 62 sampled returns above zero. Many small gains count more often than one big jump."],
 severity:["Drawdown severity","One minus close divided by the highest high in the 252-session window, with at least 200 observations. A deeper drop scores higher in recovery."],
 earnings:["Earnings yield","Annual net income divided by positive market capitalization. A loss can produce a negative yield."],
 cashflow:["Free cash flow yield","Annual operating cash flow less nonnegative capital spending, divided by positive market capitalization. Cash left after investment can be negative."],
 stability:["Price stability","Negative sampled volatility. Smaller swings rank higher, regardless of direction."],
 compression:["Volatility compression","One minus the standard deviation of the last ten sampled returns divided by that of the preceding 30. A positive result means quieter trading."],
 volume:["Directional volume","Sign of the daily price change times the natural log of one plus relative volume. High activity matters differently on up and down days."],
 acceleration:["Momentum acceleration","Price acceleration uses the same calculation. Sum the last ten sampled log returns and subtract the preceding ten. A decline that slows can also score well."],
 rotation:["Sector momentum","The mapped sector ETF’s 63-session return. Stocks in the same sector share this input."],
 growth:["Revenue growth acceleration","Latest annual sales growth minus the previous annual growth rate. Requires three positive revenue figures with year ends 330–400 days apart."]
};
const chapters=["Eight strategies","Cheat sheet","Scores & calculator","Financial glossary","Dashboard tour","ABC Industries","Methods & limits"];
const tour=[
["overview","Market Overview","How broad is the move?","Compare the index chart with the proportion above trend. A rising index with fewer participating stocks may depend on a few large companies."],
["opportunities","Top Opportunities","Which names match an idea?","Choose a model, inspect factor points and filter by sector. Check the eligible count before comparing ranks across lists."],
["technical","Technical Screens","What changed in trading?","Explore the 25 original screens for trend crossings, momentum, pullbacks and highs. A crossing tells you when two lines switched places. Check volume and the longer trend."],
["fundamentals","Fundamental Research","How does the business earn its money?","Compare margins, historical growth, cash flow, valuation and leverage within an industry. Check fiscal dates before comparing two firms."],
["sectors","Sector Rotation","Where is leadership shifting?","Compare ETF returns over several windows and breadth within sectors. The legacy rotation rank averages three horizons. The stock model uses different inputs."],
["models","Strategy Models","What drives each list?","Review factor weights, eligible counts and shared leaders. Look for repeated exposure before treating agreement as new evidence."],
["weekly","Weekly Market Report","What happened this week?","Pick a week. Compare heatmaps, rates and economic releases with the market summary. Follow news sources to check explanations."],
["watchlist","Watchlist & Insiders","Which names warrant another look?","Read screening reasons, risk flags and reported purchases. A filing can arrive after the trade. Missing coverage cannot establish zero buying."],
["record","Recorded Picks","What was recorded at the time?","Check cohort dates, original picks, benchmark conventions and maturity. Pending records have no realized result. A list does not establish an executable portfolio."],
["lab","Quant Lab · Locked","Can I test a strategy here?","This restricted area explains the evidence needed for testing. The descriptive dashboard does not establish benchmark outperformance."],
["company/MMM","Company research","How does one company compare?","Select a ticker, inspect its financial periods and trend, then add a peer. Compare the same measures and look for differences in capital needs."],
["company/MMM/HON","Company comparison","What explains the gap?","Compare two companies side by side. Check whether sector context, reporting dates or missing factors explain score differences."],
["learn","Learn & Methodology","How is a score built?","Return here to experiment with ranks, look up terms and review limitations."]
];
const simple=[
["Find good companies that are already performing well.","Look for businesses that make money, have manageable debt and show strength beyond the overall market. Imagine a growing, profitable company outperforming the S&P 500. How much of its rise comes from the market?","Even excellent companies can become overpriced.","Good companies getting stronger"],
["Buy strength when it temporarily goes on sale.","A stock has risen 40% over the past year but recently fallen 8%, while remaining in a healthy long-term uptrend. The strategy searches for this combination of longer-term strength and recent weakness.","A temporary pullback can turn into a sustained decline.","Strong stocks experiencing a dip"],
["Find stocks winning on their own merits.","When the whole market rises, many companies rise with it. This strategy tries to separate the part explained by market exposure from the part left over.","Unexplained performance may be temporary. It need not reflect lasting company strength.","Stocks outperforming beyond market influence"],
["Find good businesses that the market may have punished too severely.","A profitable company falls 35% following disappointing earnings but maintains a healthy balance sheet and begins recovering. Unlike Momentum Pullback, this model can pick up much deeper declines and requires early signs of recovery.","The stock may be cheap for a legitimate reason.","Beaten-down companies beginning to recover"],
["Find businesses that offer attractive financial results for the price investors are paying.","Imagine buying the entire company. How much profit and cash generation would you get for your purchase price?","Cheap companies can remain cheap or experience declining earnings.","Attractive businesses at attractive prices"],
["Find profitable, financially stable businesses whose stock prices are relatively steady.","Think of a mature consumer goods company with healthy profits, manageable debt and modest price swings. Stability matters more here than finding the next explosive growth stock.","Stable companies can lag in aggressive bull markets. Stability does not guarantee future earnings growth.","Profitable, financially stable businesses"],
["Find stocks that may be preparing for a significant price movement.","A stock with large price swings starts trading in an increasingly narrow range while momentum and buying activity improve. The strategy looks for these clues together.","A breakout can occur downward rather than upward.","Stocks potentially preparing for a breakout"],
["Find strong companies in strong areas of the market.","Different industries lead at different times. Suppose energy stocks are doing particularly well and one energy company is outperforming even its own sector benchmark.","Sector leadership can change quickly.","Strong companies within strong sectors"]
];
const cats=["Technical analysis","Fundamental analysis","Macroeconomics"];
const meanings=["Technical analysis studies price behavior and trading activity.","Fundamental analysis studies the business behind the stock.","Macroeconomics studies the wider economy in which companies operate."];
const dictionary=[
`Momentum|How strongly an investment has performed over a chosen period.
Moving average|The average of recent closing prices. Each new close replaces the oldest one.
50-day moving average|Average close over 50 trading sessions, a medium-term trend indicator.
200-day moving average|Average close over 200 trading sessions, a longer-term trend indicator.
Uptrend|A price generally moving higher. Each strategy may require a specific test.
Pullback|A retreat after a period of strength. A dip can become a larger decline.
Drawdown|The fall from a previous high. A drop from $100 to $75 is a 25% drawdown.
Relative strength|How an investment performs compared with another, such as its sector ETF.
Relative volume|Trading activity divided by normal activity. Here 2 means twice the 50-session average.
Volatility|How widely returns fluctuate. Sharp gains and losses both increase volatility.
Beta|Estimated sensitivity to a market move. A beta of 1.2 suggests about 1.2% market-related movement for a 1% move, on average.
Residual momentum|Recent strength left over after accounting for estimated market influence.
Breakout|A price moving outside an established trading range, upward or downward.
Acceleration|A change in momentum. A smaller loss than before can mean positive acceleration.
RSI|Relative Strength Index compares recent gains with losses on a 0–100 scale. It does not compare the stock with another company.
ETF|An exchange-traded fund holds a basket of investments that trades like a stock.
SPY|An ETF tracking the S&P 500, used here to estimate broad market exposure.
Percentile|A position among peers. Near 90 means near the top tenth of available observations, allowing for ties.
Factor|A measurable characteristic such as momentum or profitability. A model combines several factors.
Correlation|How closely two sets of values move together. Similar ranks across two models can point to shared information.`,
`Revenue|Money a company generates from sales before expenses.
Net income|Profit remaining after expenses, interest and taxes.
Operating margin|Operating profit as a percentage of sales. A margin of 22% means $22 per $100 sold.
Free cash flow|Cash generated by operations after spending on long-lived assets such as factories.
Market capitalization|The market value of shareholders’ stakes. Multiply share price by shares outstanding.
P/E ratio|Share price divided by earnings per share. At 17.5× you pay $17.50 per dollar of annual earnings.
P/B ratio|Share price divided by book value per share, the accounting value of assets less liabilities per share.
P/S ratio|Market capitalization divided by revenue. It measures the price of sales without showing whether they are profitable.
Earnings yield|Net income divided by market capitalization. A positive P/E of 10× implies a 10% earnings yield.
Free cash flow yield|Free cash flow divided by market capitalization. It describes cash generation relative to price.
Debt-to-equity|Debt relative to shareholders’ equity. Compare firms with similar financing needs.
Revenue growth|How quickly sales change from one period to the next.
SEC Form 4|A filing that reports changes in an insider’s ownership. The filing date and trade date can differ.`,
`FRED|Federal Reserve Economic Data, a database maintained by the Federal Reserve Bank of St. Louis.
CPI|Consumer Price Index tracks changes in prices paid for a basket of goods and services.
Core CPI|Consumer inflation excluding food and energy, two categories with volatile prices.
PCE|The Personal Consumption Expenditures price index tracks prices for consumer spending, including spending on households’ behalf.
GDP|Gross domestic product measures the value of final goods and services produced within an economy.
Nonfarm payrolls|A count of payroll jobs excluding farming and certain other categories. One person can have multiple jobs.
Unemployment rate|Share of the labor force without work and actively looking, or on temporary layoff.
Treasury yield|The annualized return implied by a US government security’s price and scheduled payments.
Yield curve|A plot of yields across maturities. A spread such as the ten-year yield less the two-year yield measures its slope.
VIX|An estimate of expected S&P 500 volatility over roughly 30 days from option prices. It says little about direction.
Market breadth|How many investments participate in a move. Compare a rising index with the share of stocks above a moving average.
Sector rotation|A change in leadership between market sectors, such as energy overtaking technology.`
].flatMap((block,i)=>block.split("\n").map(row=>[i,...row.split("|")]));
const label=(key,i)=>i===7&&key==="acceleration"?"Price acceleration":factors[key][0];
function bars(rows,max=100){
 return rows.map(([name,value,display])=>`<div class="lBar"><span>${name}</span><b>${display??value??"N/A"}</b>${value==null?"":`<i><i style="width:${100*value/max}%"></i></i>`}</div>`).join("");
}
function figure(i){
 const [, , , , ,caption,a,b]=lessons[i];
 if(i===2)return `${bars([["Actual stock return",20,"+20%"],["Expected from market exposure",12,"+12%"],["Unexplained performance",8,"+8%"]],20)}<p>The difference is eight percentage points in this simplified example. The model also scales surprises by their usual variability.</p>`;
 if(i===4)return `${bars([["Company A · $10 billion · $1 billion profit · 10× P/E",10,"10%"],["Company B · $10 billion · $250 million profit · 40× P/E",2.5,"2.5%"]],10)}<p>Company A offers more current earnings for the same price. Company B might have better growth prospects. The bars show earnings yield.</p>`;
 if(i===7)return `<b>Three-month returns</b>${bars([["Individual energy stock",18,"+18%"],["Energy sector",12,"+12%"],["S&P 500",5,"+5%"],["Technology sector",2,"+2%"]],18)}`;
 const data=a.concat(b||[]),min=Math.min(...data),max=Math.max(...data);
 const line=(series,other)=>`<polyline points="${series.map((v,j)=>[10+300*j/(series.length-1),95-80*(v-min)/(max-min)].join(",")).join(" ")}" fill="none" stroke="${other?"#627894":"#047665"}" stroke-width="3" stroke-dasharray="${other?"5 4":"none"}"/>`;
 return `<b>${caption}</b><svg viewBox="0 0 320 108" role="img" aria-label="${caption}. Stock prices ${a.join(", ")}${b?". Peer prices "+b.join(", "):""}"><path d="M10 15H310 M10 55H310 M10 95H310" stroke="#d1dce6"/>${b?line(b,true):""}${line(a,false)}</svg><small>Earlier → Later · Stock ${a[0]} → ${a.at(-1)}${b?" · Dashed peer "+b[0]+" → "+b.at(-1):""}</small>`;
}
function card(name,i){
 const [idea,example,risk]=simple[i], [,question,extra,fit,warning]=lessons[i];
 return `<details id="lesson-${i}" class="lesson"><summary><span>${String(i+1).padStart(2,"0")}</span><div><b>${name}</b><br>${idea}</div></summary>
 <div class="lInside"><div><h3>${question}</h3><p>${example}</p>
 <figure><figcaption>Hypothetical example</figcaption>${figure(i)}</figure>
 <p><b>What a high score means</b><br>${fit}</p><p class="lRisk"><b>Main risk</b> · ${risk} ${warning}</p></div>
 <div><h3>What matters to this model</h3>${Object.entries(weights[name]).map(([k,w])=>`${bars([[label(k,i),w,w+"%"]])}<p>${factors[k][1]}</p>`).join("")}
 ${[2,4,7].includes(i)?"":`<p><b>Another example</b><br>${extra}</p>`}
 ${i===7?`<p>${extra}</p>`:""}<a href="#learn/calculator/${i}">Try these weights →</a> · <a href="#opportunities" data-study="${i}">See leaderboard →</a></div></div></details>`;
}
const part=(i,title,body)=>`<article id="part-${i}" class="panel lPart"><small>PART ${["I","II","III","IV","V","VI","VII"][i]}</small><h2>${title}</h2>${body}</article>`;
const links=names.map((n,i)=>`<a href="#learn/strategy/${i}">${n}</a>`);
function guide(){
 return `<div id="learnBook"><div class="lIntro"><small>INDEXSCOPE V2 &nbsp; / &nbsp; LEARN &amp; METHODOLOGY</small>
 <h1>A Beginner’s Guide</h1><p>Discover interesting stocks, understand why they might be attractive and evaluate them from several perspectives. You don’t need advanced mathematics, statistics or financial modeling to start.</p>
 <p>Think of the eight strategies as eight different investors looking at the same market. Each is searching for different qualities in a company.</p>
 <div class="lIndex">${chapters.map((c,i)=>`<a href="#learn/part/${i}">${i+1} &nbsp; ${c}</a>`).join("")}</div></div>
 ${part(0,"Understanding the eight strategies",'<p>Open a strategy to explore its idea, example, weights and risks. All charts are hypothetical. The scores describe experimental model fit.</p>'+names.map(card).join(""))}
 ${part(1,"Quick strategy cheat sheet",`<p>These strategies look for different opportunities. They can complement each other.</p>${links.map((l,i)=>`<div class="lPair">${l}<span>${simple[i][3]}</span></div>`).join("")}<div class="lPair"><a href="#learn/legacy">Original Buy Score</a>Established uptrends with attractive pullbacks</div>`)}
 ${part(2,"Understanding the scores",`<h3>What does a score of 90 mean?</h3><p>Every strategy evaluates characteristics called factors. The model ranks each factor relative to other companies with that input and combines the percentile ranks using predetermined weights. A percentile of 95 puts a factor near the top 5%. The weighted score itself need not be a percentile.</p>
 <div id="lCalc"><label for="lSelect">Interactive scoring example</label><select id="lSelect">${names.map(n=>`<option>${n}</option>`).join("")}</select>
 <div id="lControls"></div><div class="lResult"><span id="lName"></span><output id="lTotal" aria-live="polite"></output><progress id="lProgress" max="100" aria-label="Weighted score"></progress><div id="lFormula"></div></div>
 <button id="lReset">Reset example</button><p>Adjust hypothetical factor percentile ranks to see how each contributes. This shows scoring only. It skips eligibility checks and makes no stock predictions.</p></div>
 ${["90–100|Very strong model fit","80–89|Strong model fit","60–79|Moderately favorable","40–59|Mixed characteristics","0–39|Weak model fit"].map(s=>`<div class="lPair"><b>${s.split("|")[0]}</b>${s.split("|")[1]}</div>`).join("")}
 <p>These informal ranges use whole points for illustration. They are educational conventions without validated investment thresholds.</p>
 <p class="lRisk"><b>A score of 90 means a strong fit.</b> It gives neither a 90% chance of profit nor a 90% chance of beating the S&amp;P 500. It does not imply a 90% expected return or an automatic recommendation to buy.</p>
 <h3>What does N/A mean?</h3><p>Information may be missing or a company may fail an eligibility condition. For instance, a stock below its 200-session average cannot qualify for Momentum Pullback. An unavailable score says nothing by itself about whether the company is a good investment.</p>
 <h3 id="lLegacy">Original Buy Score</h3><p>The legacy screen requires price and the 50-session average to exceed the 200-session average. Half the score comes from 12–1 momentum rank and half from the inverse RSI(14) rank. Lower RSI adds pullback points. It uses the producer’s percentage ranks, so compare it separately from the eight experimental scores.</p>`)}
 ${part(3,"Important financial terminology",`<div class="lTools"><label>Search the glossary<input id="lSearch" type="search" placeholder="Try beta, P/E or inflation"></label><label>Category<select id="lCategory">${["All terms",...cats].map(n=>`<option>${n}</option>`).join("")}</select></label></div><p id="lCount" role="status"></p><div id="lTerms"></div>`)}
 ${part(4,"How to navigate IndexScope",`<p>Start with the market, narrow the search to a sector and open a company. Use your browser’s Back button to return here.</p><div class="lTour">${tour.filter(([r])=>routes.includes(r)||r.startsWith("company/")).map(([r,n,q,t])=>`<div><a href="#${r}">${n} →</a><h3>${q}</h3>${t}</div>`).join("")}</div>`)}
 ${part(5,"Putting everything together",`<h3>ABC Industries</h3><small>ABC · INDUSTRIALS · FICTIONAL EXAMPLE</small>
 <div class="lStats">${["12-month return|+32%","Recent pullback|−7%","P/E ratio|17.5×","Operating margin|22%"].map(s=>`<div>${s.split("|")[0]}<strong>${s.split("|")[1]}</strong></div>`).join("")}</div>
 <div class="lInside"><div><h3>Illustrative strategy scores</h3>${bars(links.map((l,i)=>[l,[94,91,87,null,82,74,62,88][i]]))}<p>These are teaching examples. The four headline figures alone cannot reproduce eight scores.</p></div>
 <div><h3>What is the dashboard telling us?</h3><p>ABC appears profitable. It kept $22 of operating profit per $100 of sales and gained 32% over a year, but recently fell 7%.</p>
 <p>Quality Momentum at 94 suggests attractive financial characteristics and price behavior. Momentum Pullback at 91 makes the recent dip worth investigating. Residual Momentum at 87 suggests some strength beyond the market. Recovery is unavailable, so we cannot tell from this example whether it met the recovery conditions.</p>
 <p>Fundamental Value at 82 suggests financial results compare favorably with valuation. Sector Rotation at 88 suggests industry leadership and favorable relative performance. Defensive Compounders at 74 and Volatility Compression at 62 are less emphatic.</p>
 <p><b>Four high scores need not be four independent reasons to expect outperformance.</b> Residual momentum appears in two models and operating margin appears in several. The same evidence can influence multiple scores.</p>
 <p><b>A research thesis to test</b> · ABC may be a profitable industrial leader experiencing a temporary setback. Investigate why it fell. Read recent earnings, compare margins and valuation with peers and check cash flow and debt. If orders are shrinking or margins are deteriorating, the dip may reflect a weaker business. That would challenge the thesis.</p></div></div>`)}
 ${part(6,"What IndexScope can and cannot do",`<div class="lInside"><div><h3>IndexScope can</h3><ul><li>Identify interesting companies.</li><li>Compare strategies.</li><li>Highlight attractive characteristics.</li><li>Identify technical and fundamental signals.</li><li>Explain high rankings.</li><li>Organize research.</li></ul></div><div><h3>IndexScope cannot</h3><ul><li>Guarantee returns.</li><li>Predict the future with certainty.</li><li>Eliminate investment risk.</li><li>Guarantee recovery after a decline.</li><li>Establish that a high score predicts outperformance.</li><li>Replace independent judgment.</li></ul></div></div>
 <h3>Inside sampled-v1</h3>
 <p>The eight models use fixed experimental weights. No independently validated market outperformance has been demonstrated. The operational dashboard calls its descriptive snapshot version descriptive-sampled-v1. Check the exact version and source dates in Snapshot history.</p>
 <p><b>Ranking.</b> For each factor, available companies across the universe are ranked from low to high. Ties receive the average rank. Percentile = 100 × (rank − 1) ÷ (count − 1). Fewer than two valid observations yield no percentile. A missing required input makes the entire model score unavailable. No zero substitution or redistribution of weights occurs. Eligibility gates apply separately.</p>
 <p><b>Prices.</b> The sampled factors use 63 positive prices every other session through the preceding session, yielding 62 log returns. Consecutive identical samples invalidate this path even when a genuine flat quote is possible. Hidden forward fills can remain. Volatility uses sample standard deviation × √126. This is a proxy, without verified daily total returns. Other inputs such as the current close and 12–1 momentum come separately from the screener.</p>
 <p><b>Market adjustment.</b> Estimate an intercept and SPY sensitivity from the first 41 returns. Subtract fitted returns to obtain residuals. Use the following 11 residuals for strength and the last ten for reversal. Scale by the fitting error deviation with 39 degrees of freedom and the square root of the window size. Unstable fits or negligible denominators can make factors unavailable. Sector exposure can remain.</p>
 <p><b>Business data.</b> Annual factors use the most recent revenue period ending by the snapshot date within 550 days. Financial firms are excluded from operating margin, free cash flow yield and the leverage proxy. The separate leverage input requires a reported period and nonnegative debt-to-equity. Market cap and financial statements can have different dates. Period ends do not prove when filings became public.</p>
 <p><b>Testing limits.</b> Model overlap, incomplete histories, missing delistings and changes in index membership can distort comparisons. Today’s companies may exclude past failures. A retrospective signal average ignores portfolio constraints and trading costs. <a href="#lab">Quant Lab remains restricted</a> until stronger evidence supports historical and prospective evaluation.</p>
 <p>Weights come from the <a href="https://github.com/717williamC/sp500-dashboard/blob/c3d660e270169e5ac16cad2e4cf64688f1f643c9/research/discovery.py" rel="noreferrer">IndexScope V2 calculation engine</a>. Examples, charts and score bands are illustrative.</p><a href="#learn">Back to the guide ↑</a>`)}
 </div>`;
}
function calculator(){
 const i=$("lSelect").selectedIndex, name=names[i], entries=Object.entries(weights[name]);
 $("lName").textContent=name+" score";
 $("lControls").innerHTML=entries.map(([k,w],j)=>`<label>${label(k,i)} <b></b><input type="range" aria-label="${label(k,i)}" min="0" max="100" value="${[95,85,90,70][j]}"><span></span></label>`).join("");
 function sum(){
  let total=0, formula=[];
  $("lControls").querySelectorAll("label").forEach((row,j)=>{
   const value=Number(row.querySelector("input").value),w=entries[j][1];
   total+=value*w;
   formula.push(value+" × "+w+"%");
   row.querySelector("b").textContent=value;
   row.querySelector("span").textContent=w+"% weight · "+Number((value*w/100).toFixed(2))+" points";
  });
  $("lTotal").textContent=Number((total/100).toFixed(2))+" / 100";
  $("lProgress").value=total/100;
  $("lFormula").textContent=formula.join(" + ");
 }
 $("lControls").oninput=sum;
 sum();
}
function glossary(){
 const q=$("lSearch").value.trim().toLowerCase(),cat=$("lCategory").selectedIndex-1;
 const rows=dictionary.filter(([i,n,d])=>(cat===-1||cat===i)&&(n+" "+d).toLowerCase().includes(q));
 $("lCount").textContent=rows.length?rows.length+" matching terms":"No matches. Try a shorter search or choose All terms.";
 $("lTerms").innerHTML=cats.map((name,i)=>{
  const matches=rows.filter(r=>r[0]===i);
  return matches.length?`<h3>${name}</h3><p>${meanings[i]}</p>${matches.map(([,n,d])=>`<div class="lPair"><b>${n}</b><span>${d}</span></div>`).join("")}`:"";
 }).join("");
}
document.querySelector("nav").insertAdjacentHTML("beforeend",'<a href="#learn" id="lNav"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 6Q7 3 2 5V19Q7 17 12 20Q17 17 22 19V5Q17 3 12 6V20"/></svg>Learn &amp; Methodology</a>');
function show(){
 const [,kind,num]=location.hash.split("/");
 const i=Number(num);
 document.querySelectorAll("nav a").forEach(a=>a.setAttribute("aria-current",a.id==="lNav"?"page":"false"));
 if(!$("learnBook")){
  $("content").innerHTML=guide();
  if(document.querySelector('script[src^="./app.js"]') && !D.monitor?.archived && !location.pathname.endsWith("local.html")){
    $("part-6").insertAdjacentHTML("beforeend",'<p><a href="./local.html">Open an approved private ZIP on this device →</a></p>');
  }
  $("lSelect").onchange=calculator;
  $("lReset").onclick=calculator;
  $("lSearch").oninput=glossary;
  $("lCategory").onchange=glossary;
  $("learnBook").querySelectorAll("[data-study]").forEach(a=>a.onclick=()=>{activeModel=names[Number(a.dataset.study)]});
  calculator();glossary();
 }
 let el=$("learnBook");
 if(kind==="strategy"&&names[i]){
  el=$("lesson-"+i); el.open=true;
 }else if(kind==="calculator"&&names[i]){
  $("lSelect").selectedIndex=i;calculator();el=$("lCalc");
 }else if(kind==="term"){
  $("lSearch").value=({rsi:"RSI",macro:"FRED",price:"P/E",breadth:"Market breadth",rotation:"Sector rotation",insider:"SEC Form 4",rank:"Percentile"})[num]||"";
  $("lCategory").selectedIndex=0;glossary();el=$("part-3");
 }else if(kind==="part"&&chapters[i]) el=$("part-"+i);
 else if(kind==="legacy") el=$("lLegacy");
 el.tabIndex=-1; el.focus({preventScroll:true});
 if(el===$("learnBook"))window.scrollTo(0,0);
 else el.scrollIntoView({block:"start"});
}
function contextual(){
 const section=location.hash.slice(1).split("/")[0]||"overview";
 const dest={overview:"term/breadth",technical:"term/rsi",fundamentals:"term/price",company:"part/5",models:"part/0",sectors:"term/rotation",weekly:"term/macro",watchlist:"term/insider",record:"part/6",lab:"part/6",opportunities:"part/2"}[section];
 if(!dest)return;
 const a=document.createElement("a");a.className="lHelp";a.href="#learn/"+dest;
 a.textContent=({overview:"What is market breadth?",company:"Worked company example",technical:"What is RSI?",fundamentals:"What does P/E mean?",weekly:"What is FRED?",sectors:"About sector rotation",watchlist:"What is Form 4?",models:"Compare the eight strategies"})[section]||"Learn about the methodology";
 $("content").querySelector("h1")?.after(a);
 if(section==="models")document.querySelectorAll("#content .models article").forEach(el=>{
  const i=names.indexOf(el.querySelector("h2")?.textContent);
  if(i>=0)el.insertAdjacentHTML("beforeend",`<p><a href="#learn/strategy/${i}">Learn about this strategy →</a></p>`);
 });
 if(section==="opportunities"&&$("group")){
  const update=()=>{
   const n=$("group").value,i=names.indexOf(n);
   a.href="#learn/"+(i>=0?"strategy/"+i:n.includes("Buy Score")?"legacy":"part/2");
   a.textContent=i>=0?"Learn about "+n:"How scores work";
  };
  $("group").addEventListener("change",update);update();
 }
}
const original=window.onhashchange;
const learning=()=>/^#learn(?:\/|$)/.test(location.hash);
window.onhashchange=(e)=>{
 if(learning())show();
 else {original(e);contextual();}
};
document.addEventListener("click",e=>{
 const a=e.target.closest("a");
 if(a&&learning()&&a.hash===location.hash&&a.pathname===location.pathname)show();
});
if(learning())show();else contextual();
})();
