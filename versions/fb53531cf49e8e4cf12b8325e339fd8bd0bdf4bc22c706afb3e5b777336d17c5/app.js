function pastDeadline(){return Date.now() >= Date.parse(D.monitor.current.deadline)}
"use strict";
const $ = (id) => document.getElementById(id);
// Presentation only. Leave the embedded producer payload and its scores untouched.
function reviewedView(data) {
  const meta = document.getElementById("review-dates");
  const audit = meta ? JSON.parse(meta.textContent) : null;
  if (
    !audit ||
    audit.source !== data.experimental?.inputs?.fundamental ||
    audit.date !== data.fundamental
  ) {
    data.monitor.alerts.push(
      "Share dates not reviewed for this version · reported valuations only",
    );
    return data;
  }
  const candidate =
    audit.candidate?.date === data.technical &&
    (audit.yahoo
      ? new URLSearchParams(location.search).get("inputs") !== "original"
      : new URLSearchParams(location.search).get("inputs") === "reviewed");
  if (candidate)
    data = { ...data, experimental: audit.candidate, movement: null };
  const age = (d) =>
    d ? (Date.parse(data.technical) - Date.parse(d)) / 86400000 : Infinity;
  const mask = (r, keys) =>
    keys.split(" ").forEach((k) => {
      if (k in r) r[k] = null;
    });
  const funds = {};
  let hidden = 0,
    old = 0;
  for (const [t, original] of Object.entries(data.library.funds)) {
    const r = { ...original, ...audit.patch?.[t] },
      d = audit.dates[t],
      notes = [];
    if (
      !(
        r.mcap > 0 &&
        r.price > 0 &&
        r.mcap / r.price >= 1e6 &&
        age(d) >= 0 &&
        age(d) <= 365
      )
    ) {
      mask(r, "mcap pe pb ps ev_ebitda fcf_yield");
      notes.push(
        "Valuation withheld · " +
          (d ? "share count dated " + d : "no share count"),
      );
      hidden++;
    }
    if (!(age(r.period) >= 0 && age(r.period) <= 365)) {
      mask(
        r,
        "pe ps ev_ebitda fcf_yield gross_m op_m net_m roic roe cash_conv int_cov netdebt_ebitda",
      );
      notes.push("Trailing financials missing or over a year old");
      old++;
    }
    for (const [prefix, key] of [
      ["rev", "revenue"],
      ["eps", "netinc"],
    ]) {
      const dates = Object.keys(r.hist[key] || {}).sort();
      for (const years of [1, 3]) {
        const tail = dates.slice(-years - 1);
        if (
          tail.length !== years + 1 ||
          age(tail.at(-1)) > 550 ||
          age(tail.at(-1)) < 0 ||
          tail
            .slice(1)
            .some((v, i) => Math.abs(age(tail[i]) - age(v) - 365) > 45)
        )
          r[prefix + "_g" + years] = null;
      }
    }
    const gaps = audit.omit?.[t] || [];
    if (gaps.includes("debt")) {
      mask(r, "debt_eq ev_ebitda netdebt_ebitda roic");
      notes.push("Debt components unavailable");
    }
    if (gaps.includes("capex") && !r.fin) {
      r.fcf_yield = null;
      notes.push("Trailing capex unavailable");
    }
    if (gaps.includes("da") && !r.fin) {
      mask(r, "ev_ebitda netdebt_ebitda");
      notes.push("D&A unavailable");
    }
    if (r.capBasis) notes.push(r.capBasis);
    else if (audit.docs?.[t]?.equivalent)
      notes.push("SEC cover-based cap estimate · " + d);
    if (audit.yahoo) {
      for (const [name, used, reported] of [
        ["P/B", r.pb, r.providerPB],
        ["P/E", r.pe, r.providerPE],
      ]) {
        if (used > 0 && reported > 0 && Math.abs(reported / used - 1) > 0.2)
          notes.push(
            name + " differs from Yahoo by over 20% · SEC denominator used",
          );
      }
      if (r.barNote && !["history", "regularMarketPrice"].includes(r.barNote))
        notes.push("Daily chart · " + r.barNote);
    }
    if (!r.fin && r.debt_eq < 0) r.debt_eq = null;
    r.review = notes.join(" · ");
    funds[t] = r;
  }
  const keys = [
    "pe",
    "pb",
    "ps",
    "roe",
    "netdebt_ebitda",
    "Quality",
    "Value",
    "Growth",
    "Strength",
    "Overall",
    "rank",
    "sector_rank",
    "flags",
  ];
  const median = (vs) => {
    vs = vs.filter(Number.isFinite).sort((a, b) => a - b);
    let n = vs.length;
    return n ? (vs[Math.floor(n / 2)] + vs[Math.floor((n - 1) / 2)]) / 2 : null;
  };
  function aggregate(row) {
    const a = Object.values(funds).filter((r) => !row.s || r.sector === row.s),
      out = { ...row };
    for (const k of ["pe", "ev_ebitda", "fcf_yield", "op_m", "roe", "rev_g1"]) {
      out[k] = median(
        a.map((r) =>
          /REIT/i.test(r.industry) &&
          ["ev_ebitda", "fcf_yield", "op_m"].includes(k)
            ? null
            : ["pe", "ev_ebitda"].includes(k) && !(r[k] > 0)
              ? null
              : r[k],
        ),
      );
    }
    return out;
  }
  // Breadth is conditional on having an observable moving-average flag.
  function breadth(rows, key) {
    const available = rows.filter((r) => typeof r[key] === "boolean");
    return available.length
      ? Math.round(
          (1000 * available.filter((r) => r[key]).length) / available.length,
        ) / 10
      : null;
  }
  const sector = data.sector
    .map((row) => {
      const a = data.equities.filter((r) => r.s === row.s);
      return {
        ...row,
        a200: breadth(a, "a200"),
        a50: breadth(a, "a50"),
        n200: a.filter((r) => typeof r.a200 === "boolean").length,
      };
    })
    .sort((a, b) => (b.a200 ?? -1) - (a.a200 ?? -1));
  const project = (r) => ({
    ...r,
    ...Object.fromEntries(
      keys.filter((k) => k in r).map((k) => [k, funds[r.t]?.[k] ?? null]),
    ),
    ...Object.fromEntries(
      Object.entries({
        Q: "Quality",
        V: "Value",
        S: "Strength",
        G: "Growth",
        O: "Overall",
      })
        .filter(([k]) => audit.yahoo && k in r)
        .map(([k, v]) => [k, funds[r.t]?.[v] ?? null]),
    ),
    review: funds[r.t]?.review,
  });
  const lib = data.library;
  const lists = Object.fromEntries(
    Object.entries(lib.lists).map(([k, a]) => [k, a.map(project)]),
  );
  const evidence = audit.records || {};
  const supplemental = Object.values(evidence).filter(r=>r.financial.trailing).length;
  const covered = Object.values(evidence).filter(r=>r.latest).length;
  const ranges = Object.values(audit.ranges || {}).filter(x=>x!=="1d").length;
  const alerts = [
    ...(audit.features
      ? [
          "Daily chart history through " +
            Object.values(audit.features)[0].date +
            " · " +
            Object.keys(audit.features).length +
            " securities · adjustment basis unverified",
        ]
      : []),
    ...(audit.candidate
      ? [
          candidate
            ? audit.candidate.version +
              " · corrected inputs, unchanged formulas"
            : "Original scores · reviewed valuation display includes class estimates",
        ]
      : []),
    ...(audit.yahoo
      ? [
          "Yahoo quotes " +
            audit.yahoo.coverage +
            " / " +
            data.equities.length +
            " · watchlist membership and commentary retain publication inputs",
        ]
      : []),
    ...data.monitor.alerts.filter(x=>!x.startsWith("Insider raw feed unavailable") && !x.startsWith("Missing financial periods") && !x.startsWith("Valuations at ")),
    "Latest SEC report timestamps · "+covered+" securities · individual financial facts can have other dates",
    "Valuations at "+data.fundamental+" · SEC cache "+data.fetched,
    "Chart basis · "+ranges+" ranges reconstructed from intraday bars · split and dividend adjustments unverified",
    "SEC trailing gaps · "+old+" securities · "+supplemental+" supplemental results available in Company Research. Scoring still uses the original reporting rules.",

    ...(hidden ? [hidden+" caps withheld"] : []),
  ];
  return {
    ...data, evidence,
    sector,
    breadth: {
      ...data.breadth,
      a200: breadth(data.equities, "a200"),
      a50: breadth(data.equities, "a50"),
      m50: breadth(data.equities, "m"),
    },
    monitor: { ...data.monitor, alerts },
    watch: (data.watch || []).map(project),
    funds: data.funds.map(project),
    library: {
      ...lib,
      funds,
      lists,
      sectors: lib.sectors.map(aggregate),
      market: aggregate(lib.market),
    },
  };
}
const D = reviewedView(JSON.parse($("snapshot").textContent));
const NA = "Unavailable";
const esc = (x) =>
  String(x ?? NA).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const num = Number.isFinite;
const money = (n) => (num(n) ? "$" + n.toFixed(2) : NA);
const pct = (n) => (num(n) ? (n > 0 ? "+" : "") + n + "%" : NA);
const change = (n) =>
  '<span class="' +
  (n < 0 ? "down" : n > 0 ? "up" : "") +
  '">' +
  pct(n) +
  "</span>";
const list = (a) => (Array.isArray(a) ? a : []);
const fmt = (x) => (num(x) ? x.toLocaleString("en-US") : esc(x));
const pages = [
  "Market Overview",
  "Top Opportunities",
  "Technical Screens",
  "Fundamental Research",
  "Sector Rotation",
  "Strategy Models",
  "Quant Lab",
  "Recorded Picks",
];
const routes = [
  "overview",
  "opportunities",
  "technical",
  "fundamentals",
  "sectors",
  "models",
  "lab",
  "record",
];
const paths = [
  "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  "M2 18l7-7 4 4 9-10m-7 0h7v7",
  "M6 3v5m0 6v7M3 8h6v6H3zM17 3v8m0 6v4m-3-10h6v6h-6z",
  "M5 3h10l4 4v14H5zM9 11h6m-6 4h6",
  "M10 3a9 9 0 1 0 11 11H10zM14 2v8h8a9 9 0 0 0-8-8",
  "M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5",
  "M8 3h8m-6 0v7L3 21h18l-7-11V3M8 14h8",
  "M2 12h5l3-8 4 16 3-8h5",
];
pages.push("Weekly Market Report","Watchlist & Insiders");
routes.push("weekly","watchlist");
paths.push("M3 5h18v16H3zM3 10h18M8 3v5m8-5v5M7 14h10M7 17h6","M5 3h14v18l-7-5-7 5z");
document.querySelector("nav").innerHTML = pages
  .map(
    (name, i) =>
      (i === 0
        ? "<small>MARKET</small>"
        : i === 5
          ? "<small>RESEARCH</small>"
          : "") +
      `<a href="#${routes[i]}"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[i]}"/></svg>${name}</a>`,
  )
  .join("");
const navLinks=document.querySelectorAll("nav a");
navLinks[0].after(navLinks[8]);
navLinks[4].after(navLinks[9]);
function status(date, count, limit = 4) {
  if (count === false) return "Incomplete";
  if (!count) return "Missing";
  if (
    typeof date !== "string" ||
    !/^\d{4}-\d\d-\d\d$/.test(date) ||
    !num(Date.parse(date)) ||
    new Date(date).toISOString().slice(0, 10) !== date
  )
    return "Undated";
  const age = Math.floor(Date.now() / 86400000) - Date.parse(date) / 86400000;
  return age < 0 ? "Future date" : (limit === 4 && pastDeadline()) || age > limit || D.monitor.fallback ? "Stale" : "Recent";
}
const last = D.cohorts
  .map((c) => c.date)
  .filter(Boolean)
  .sort()
  .at(-1);
const feeds = [
  ["Technical", D.technical, D.equities.length],
  ["ETF", D.etf, D.etfs.length],
  ["Fundamentals", D.fundamental, D.funds.length],
  ["SEC cache", D.fetched, D.funds.length, 10],
  ["Weekly", D.weekly.week, list(D.weekly.summary).length, 10],
  ["Watchlist", D.watchDate, D.watch.length],
  ["Watchlist fundamentals", D.watchFund, D.watch.length],
  ["Insiders", D.insider.asof, D.insider.complete, 4],
  ["Tracking", last, D.cohorts.length, 40],

];
function stamp(i) {
  const [name, date, ...args] = feeds[i];
  return esc(name) + " · " + esc(date) + " · " + status(date, ...args);
}
function health() {
  const issues = feeds
    .filter(([, ...args]) => status(...args) !== "Recent")
    .map(([name, ...args]) => name + " · " + status(...args));
  if (!D.confirmed || D.watch.length !== D.watchTotal)
    issues.push(
      "Partial watchlist · " + D.watch.length + " of " + (D.watchTotal ?? NA),
    );
  if (
    new Set([D.technical, D.fundamental, D.watchDate, D.watchFund, D.etf])
      .size !== 1
  )
    issues.push("Source date mismatch");
  const ids = new Set(D.equities.map((r) => r.t));
  if (ids.size !== D.funds.length || D.funds.some((r) => !ids.has(r.t)))
    issues.push("Ticker coverage mismatch");
  return issues.concat(D.monitor.alerts.filter(x=>!informational(x)));
}
function informational(x) {
  return /^(descriptive-|Original scores|Yahoo quotes|Valuations at |Tracking cohorts retained|Chart basis|Latest SEC report timestamps)/.test(x) ||
    (x.startsWith("Daily chart history") && x.includes(" · "+D.equities.length+" securities")) ||
    x.startsWith("SEC trailing gaps · 0 ");
}
function refreshHealth() {
  const issues = health();
  $("sources").innerHTML =
    `<i class="${issues.length ? "warn" : ""}"></i>Data status · ${issues.length ? issues.length + (issues.length === 1 ? " alert" : " alerts") : "Recent"} ⌄`;
  $("health").textContent = issues.join("  •  ");
  $("health").hidden = !issues.length;
}
refreshHealth();
setInterval(refreshHealth, 60000);
document.addEventListener("visibilitychange", refreshHealth);
function modal(name, body) {
  $("title").textContent = name;
  $("detail").innerHTML = body;
  document.querySelector("dialog").showModal();
}
$("close").onclick = () => document.querySelector("dialog").close();
$("sources").onclick = () =>
  modal(
    "Data status",
    "<p>" +
      esc(health().join(" • ") || "No current alerts") + "</p><h3>Source notes</h3><p>" + esc(D.monitor.alerts.filter(informational).join(" • ")) +
      "</p>" +
      feeds.map((f, i) => '<p class="line">' + stamp(i) + "</p>").join("") +
      D.provenance
        .map(
          (
            r,
          ) => `<details><summary>${esc(r.file)} · ${fmt(r.count)} ${esc(r.unit)}</summary>
      <p>${esc(r.date)} · ${esc(r.schema)} · Generated ${esc(r.generated_at)}</p>SHA-256 <code>${esc(r.sha)}</code></details>`,
        )
        .join("") +
      "<p>End-of-day research exports. See snapshot history for publication evidence. Age in UTC calendar days. Stale after 4 days for daily sources, 10 for weekly and SEC, 40 for monthly. Tracking uses the latest cohort date. Model scores are descriptive only. Recent does not guarantee complete coverage.</p>",
  );
let selected = "SPY",
  horizon = 125;
const tickers = {
  "Information Technology": "XLK",
  Financials: "XLF",
  "Health Care": "XLV",
  Energy: "XLE",
  Industrials: "XLI",
  "Consumer Discretionary": "XLY",
  "Consumer Staples": "XLP",
  Utilities: "XLU",
  Materials: "XLB",
  "Real Estate": "XLRE",
  "Communication Services": "XLC",
};
const etf = (t) => D.etfs.find((r) => r.t === t) || {};
function plot(row, span, mini = false) {
  const px = list(row.px);
  const points = px.map((v, i) => [125 - i * 2, v]).filter(([x]) => x <= span);
  points.push([0, row.c]);
  if (px.length !== 63 || points.some(([, v]) => !num(v) || v <= 0))
    return mini ? "" : NA;
  const values = points.map((p) => p[1]),
    lo = Math.floor(Math.min(...values)),
    hi = Math.ceil(Math.max(...values)) + 1;
  const w = mini ? 100 : 580,
    h = mini ? 36 : 190;
  const x = (d) => w * (1 - d / span),
    y = (v) => (h * (hi - v)) / (hi - lo);
  const line = points.map(([d, v]) => x(d) + "," + y(v)).join(" ");
  const color = mini ? (row.r1 < 0 ? "#ce475d" : "#088572") : "#078875";
  const labels = mini
    ? ""
    : Array.from(
        { length: 5 },
        (_, i) =>
          `<path d="M0 ${(i * h) / 4}h580" stroke="#dfe7ed" stroke-dasharray="4 4"/><text x="590" y="${(i * h) / 4 + 4}">${(hi - (i * (hi - lo)) / 4).toFixed(1)}</text><text text-anchor="middle" x="${(i * w) / 4}" y="215">${i === 4 ? "Close" : "−" + Math.round(span * (1 - i / 4))}</text>`,
      ).join("");
  const desc =
    esc(row.t) +
    " sampled closes in USD, " +
    span +
    " sessions, " +
    money(values[0]) +
    " to " +
    money(row.c);
  return `<svg class="${mini ? "mini" : "plot"}" viewBox="${mini ? "0 -2 100 40" : "-18 -8 654 231"}" role="img" aria-label="${desc}">
 ${labels}${mini ? "" : '<defs><linearGradient id="area" x2="0" y2="1"><stop stop-color="#24bda2" stop-opacity=".27"/><stop offset="1" stop-color="#24bda2" stop-opacity=".01"/></linearGradient></defs><polygon points="0,190 ' + line + ' 580,190" fill="url(#area)"/>'}
 <polyline fill="none" stroke="${color}" stroke-width="${mini ? 1.8 : 2.7}" stroke-linejoin="round" points="${line}"/>
 ${mini ? "" : points.map(([d, v]) => `<circle cx="${x(d)}" cy="${y(v)}" r="${d ? 5 : 4}" fill="${d ? "transparent" : color}"><title>${d} sessions ago · ${money(v)}</title></circle>`).join("")}</svg>`;
}
function chart() {
  const row = etf(selected);
  $("chart").innerHTML =
    `<div class="between"><h2>${esc(row.n)} <em>${selected}</em></h2><div class="tabs">${[21, 63, 125].map((n, i) => `<button aria-pressed="${n === horizon}" data-span="${n}">${[1, 3, 6][i]}M</button>`).join("")}</div></div>
 <div class="price">${money(row.c)}</div>${plot(row, horizon)}
 <div class="muted">USD close · Sampled every 2 sessions plus latest · Axis in sessions · Market quotes only</div>`;
  $("chart")
    .querySelectorAll("button")
    .forEach(
      (b) =>
        (b.onclick = () => {
          horizon = +b.dataset.span;
          chart();
          $("chart").querySelector("[aria-pressed=true]").focus();
        }),
    );
}
function meter(name, n) {
  return `<div class="between"><span>${esc(name)}</span><b>${num(n) ? n + "%" : NA}</b></div><div class="meter"><div style="width:${num(n) ? n : 0}%"></div></div>`;
}
const publishedOrder = list(
  D.screens.find((s) => s.name === "Buy Candidates")?.tickers,
);
function priority(t) {
  const index = publishedOrder.indexOf(t);
  return index < 0 ? Infinity : index;
}
const legacy = D.equities
  .filter((r) => num(r.sc))
  .sort((a, b) => b.sc - a.sc || priority(a.t) - priority(b.t));
// The reader uses only the selected snapshot and model version.
function readingPath() {
  return [
    [
      "overview",
      "Start with the market",
      "Check how many stocks rose today. Compare that with how many are still above their long-term average. A good day can happen in a weak trend.",
    ],
    [
      "intelligence",
      "Read sector leadership",
      "Breadth counts participating stocks. ETF relative strength measures a fund against SPY. If the ETF leads but participation is narrow, check whether a few large stocks dominate.",
    ],
    [
      "opportunities",
      "Choose one company",
      "Pick a strategy that fits your question. Open a top-25 name and identify its biggest score contribution. A high score measures fit, without assigning a probability of profit.",
    ],
    [
      "models",
      "Understand the score",
      "Multiply each factor percentile by its weight, then add the points. A 90th percentile at 40% contributes 36 points. Overlapping factors can repeat the same idea.",
    ],
    [
      "technical",
      "Read the trend",
      "A moving average is the mean close over a window. Above both the 50- and 200-day averages suggests strength at two horizons. Near a reversal both averages can lag.",
    ],
    [
      "fundamentals",
      "Read the business",
      "Operating margin divides operating profit by sales. Compare similar businesses. A higher margin can reflect pricing power or a temporary windfall. Read the report date before comparing.",
    ],
    [
      "compare",
      "Compare two peers",
      "Use the same dates. A lower P/E means paying less per dollar of earnings. Check whether earnings are falling before calling the company inexpensive.",
    ],
    [
      "exposure",
      "Check concentration",
      "Look at the sector weights of the selected stocks. Ten tickers in one industry may all react to the same event. Check what happens when you broaden the list.",
    ],
    [
      "lab",
      "Question the evidence",
      "Compare returns with a matched benchmark after costs. Drawdown measures the decline from a prior peak. A deep loss or a result dominated by one period deserves scrutiny.",
    ],
    [
      "watchlist",
      "Write a research note",
      "Record one reason to investigate, one risk and one fact that would change your view. Check Form 4 transaction types before interpreting insider activity. Revisit after earnings.",
    ],
  ];
}
function readerGuide() {
  return (
    '<section class="panel reader" id="readingPath"><small>START HERE</small><h2>How to read IndexScope in 10 steps</h2>' +
    readingPath()
      .map(
        ([route, title, lesson], i) =>
          "<details><summary>" +
          (i + 1) +
          ". " +
          title +
          "</summary><p>" +
          lesson +
          '</p><a href="#' +
          route +
          '">Try it in the dashboard →</a></details>',
      )
      .join("") +
    "</section>"
  );
}
function briefLink(t) {
  return '<a href="#company/' + encodeURIComponent(t) + '">' + esc(t) + "</a>";
}
function marketLens(){
 const share=k=>{const known=D.equities.filter(x=>typeof x[k]==='boolean');return {n:known.length,p:known.length?100*known.filter(x=>x[k]).length/known.length:null}}
 const long=share('a200'),short=share('a50'),valid=Math.min(long.n,short.n)>=.9*D.equities.length&&long.n&&short.n
 const [label,meaning]=!valid?['Incomplete breadth','Wait for more complete data before drawing a conclusion.']:long.p>=60&&short.p>=60?['Broad participation','Many stocks support the trend. When considering a purchase, check valuation and avoid assuming that recent gains will continue.']:long.p<40&&short.p<40?['Defensive conditions','Few stocks are holding either trend. Investigate balance sheets and the risk of further declines before buying a dip.']:long.p<50&&short.p>=60?['Possible recovery','Shorter trends are stronger than long ones. Look for evidence that the rebound can hold before relying on it.']:long.p>=50&&short.p<40?['Cautious conditions','Short-term weakness is widespread. Check whether pullbacks reflect company news or a wider decline.']:long.p>=50?['Selective conditions','At least half the measured stocks hold their long trend. Compare individual candidates with sector peers and check earnings support.']:['Mixed participation','Long-term strength is limited. Compare companies individually and check downside risk before adding exposure.']
 return {label,meaning,long,short}
}
function lensHTML(){
 const {label,meaning,long,short}=marketLens()
 const meter=(x,d)=>'<div><span>Above '+d+' days · '+x.n+' measured</span><strong>'+(x.n?x.p.toFixed(1)+'%':'—')+'</strong><div class="lensTrack"><div style="width:'+x.p+'%"></div></div></div>'
 return '<div class="lens"><div><small>BUYING CONTEXT　/　'+esc(D.technical)+(pastDeadline()?' · STALE':'')+'</small><h2>'+label+'</h2><p>'+meaning+'</p></div><div class="lensMeters">'+meter(long,200)+meter(short,50)+'</div><details><summary>How to read this</summary>Each bar counts stocks above their moving average among those measured. Both need 90% coverage. In order, broad means both at least 60%, defensive both below 40%, possible recovery under 50% long and at least 60% short, cautious at least 50% long and under 40% short. Other readings are selective at 50% long or mixed below it. These are descriptive rules. They do not forecast returns.</details></div>'
}

function readMarket() {
  const stocks = D.equities,
    moves = stocks.filter((r) => num(r.chg)).sort((a, b) => b.chg - a.chg);
  const count = moves.filter((r) => r.chg > 0).length,
    down = moves.filter((r) => r.chg < 0).length;
  const trend = stocks.filter((r) => typeof r.a200 === "boolean"),
    above = trend.filter((r) => r.a200).length;
  const sectors = D.sector
    .filter((r) => num(r.a200) && r.n200 > 0)
    .sort((a, b) => b.a200 - a.a200);
  const sector = (r) => esc(r.s) + " (" + r.a200 + "% of " + r.n200 + ")";
  const overlap = report
    ? stocks
        .map((r) => ({ t: r.t, models: memberships(r.t) }))
        .filter((x) => x.models.length >= 2)
        .sort(
          (a, b) => b.models.length - a.models.length || a.t.localeCompare(b.t),
        )
    : [];
  const movers = [moves[0], moves.at(-1)]
    .filter((r, i) => r && (i ? r.chg < 0 : r.chg > 0))
    .map((r) => briefLink(r.t) + " " + pct(r.chg));
  const mood = trend.length
    ? above * 2 < trend.length
      ? "Fewer than half are above their long-term average"
      : above * 2 === trend.length
        ? "Participation is evenly split"
        : "Most stocks are above their long-term average"
    : "Long-term breadth unavailable";
  const line = (name, body) => "<div><h3>" + name + "</h3>" + body + "</div>";
  return `<section class="panel reader" id="morning">${lensHTML()}<small>DAILY BRIEFING · CLOSE OF ${esc(D.technical)}</small>
 <h2>${mood}</h2>
 <p>${trend.length ? above + " of " + trend.length + " stocks with sufficient history closed above their 200-day average. " : ""}${moves.length ? count + " rose and " + down + " fell over the latest session (" + moves.length + " reported)." : "Daily moves unavailable."}</p>
 <details open id="briefBody"><summary>Movers, sectors and research ideas</summary><div class="readGrid">
 ${line("What changed", movers.length ? "Biggest daily moves<br>" + movers.join(" &nbsp; · &nbsp; ") : "No directional moves available.")}
 ${line("Strongest and weakest sectors by breadth", sectors.length > 1 ? "Share above the 200-day average<br>" + sector(sectors[0]) + " vs " + sector(sectors.at(-1)) + "." : "Sector comparison unavailable.")}
 ${line(
   "Names to investigate",
   report
     ? overlap.length
       ? overlap
           .slice(0, 3)
           .map(
             ({ t, models }) =>
               briefLink(t) + " · " + models.length + " top-25 lists",
           )
           .join("<br>")
       : "No repeated top-25 names."
     : "No aligned rankings.",
 )}
 </div>
 <details><summary>Why these names and what could go wrong?</summary>
 ${overlap
   .slice(0, 3)
   .map(
     ({ t, models }) =>
       "<p>" +
       briefLink(t) +
       " · " +
       models.map(esc).join(", ") +
       ". " +
       riskNote(t) +
       "</p>",
   )
   .join("")}
 <p>Sorted by appearances across eight experimental lists, then ticker. Shared factors can count the same strength twice. Sector breadth gives each measured stock one vote. It does not measure a sector fund’s return.</p>
 <p>${D.movement ? "The movement table in Top Opportunities compares published versions." : "Rank changes are unavailable without a comparable prior ranking."} Daily moves use reported percentage changes.</p></details>
 </details><div class="readLinks"><a href="#intelligence">Check sectors →</a><a href="#opportunities">Explore candidates →</a><a href="#learn/path">10-step guide →</a></div></section>`;
}
function riskNote(t) {
  const f = D.library.funds[t],
    r = technical.get(t);
  const risks = (f?.flags || []).slice(0, 2).map(esc);
  if (r?.a200 === false) risks.push("Price is at or below its 200-day average");
  if (!num(f?.pe)) risks.push("A usable trailing P/E is unavailable");
  return risks.length
    ? risks.join(". ") + "."
    : "Check whether recent earnings support the current price.";
}
function companyReading(t) {
  const f = D.library.funds[t],
    r = technical.get(t);
  if (!r || !f) return "";
  const fits = report
    ? experiments
        .filter((m) => num(report.scores[t][m]))
        .sort((a, b) => report.scores[t][b] - report.scores[t][a])
    : [];
  const m = fits[0];
  let driver =
    "No complete experimental score is available. Check the eligibility conditions and missing inputs below.";
  if (m) {
    const parts = Object.entries(report.weights[m])
      .map(([k, w]) => ({
        k,
        w,
        p: report.ranks[t][k],
        points: (w * report.ranks[t][k]) / 100,
      }))
      .sort((a, b) => b.points - a.points);
    const a = parts[0];
    driver =
      esc(m) +
      " has the highest score for this stock (" +
      report.scores[t][m].toFixed(1) +
      "/100). " +
      esc(labels[a.k] || a.k) +
      " contributes the most points (" +
      a.points.toFixed(1) +
      ").";
  }
  const peers = Object.values(D.library.funds)
    .filter((x) => x.sector === f.sector && x.t !== t && num(x.pe) && x.pe > 0)
    .map((x) => x.pe)
    .sort((a, b) => a - b);
  const n = peers.length,
    med = (peers[Math.floor((n - 1) / 2)] + peers[Math.floor(n / 2)]) / 2;
  const valuation =
    num(f.pe) && n >= 5
      ? "Trailing P/E is " +
        f.pe.toFixed(1) +
        "× versus " +
        med.toFixed(1) +
        "× for the median of " +
        n +
        " other " +
        esc(f.sector) +
        " securities with positive P/E."
      : "A comparable trailing P/E is unavailable.";
  return `<article class="panel reader companyRead"><small>${esc(t)} · ${esc(D.technical)}</small><h2>What stands out</h2>
 <p>${typeof r.a200 === "boolean" ? "The stock closed " + (r.a200 ? "above" : "at or below") + " its 200-day average. " : ""}${driver}</p>
 <p>${valuation}</p><h3>What to check</h3><p>${riskNote(t)} ${num(f.pe) && n >= 5 ? (f.pe > med ? "Does growth justify paying more than peers?" : "Could unusually high earnings make the stock look inexpensive?") : "Check the latest filing for losses or missing reporting periods."}</p>
 ${
   m
     ? `<details><summary>Explain this score</summary><p>${esc(hypotheses[m])}</p>${Object.entries(
         report.weights[m],
       )
         .map(
           ([k, w]) =>
             "<p>" +
             esc(labels[k] || k) +
             " · " +
             report.ranks[t][k].toFixed(1) +
             " percentile points × " +
             w +
             "% = " +
             ((report.ranks[t][k] * w) / 100).toFixed(1) +
             " points</p>",
         )
         .join(
           "",
         )}<p>Higher percentiles indicate a better fit. Rounded points may differ slightly from the total. These experimental scores cannot predict a return.</p><a href="#learn/strategy/${experiments.indexOf(m)}">Read the strategy guide →</a></details>`
     : ""
 }</article>`;
}
function explainPage() {
  const route = location.hash.slice(1).split("/")[0] || "overview";
  const lesson =
    readingPath().find((x) => x[0] === route) ||
    {
      company: [
        "company",
        "Read this company",
        "Read the trend, score drivers and risks together. A stock can have a high percentile on a weak absolute result if peers are doing worse.",
      ],
      sectors: [
        "sectors",
        "Read fund rankings",
        "Check the window and the benchmark. A sector can outperform SPY while losing money if the market falls further.",
      ],
      industry: [
        "industry",
        "Review peers",
        "Compare companies in the same industry. Check how many names have usable values before trusting a percentile.",
      ],
      weekly: [
        "weekly",
        "Read this week",
        "Start with the week in brief. Check the release period and the original source before linking an economic report to a price move.",
      ],
      record: [
        "record",
        "Check recorded picks",
        "Look for the selection date and benchmark. An incomplete holding period has no final return.",
      ],
    }[route];
  const h = $("content").querySelector("h1");
  if (!h || !lesson || $("readerHelp")) return;
  const button = document.createElement("button");
  button.id = "readerHelp";
  button.className = "hint";
  button.textContent = "ⓘ Explain this page";
  button.onclick = () =>
    modal(
      lesson[1],
      "<p>" +
        lesson[2] +
        "</p><p>Open the 10-step guide under Learn &amp; Methodology for a walkthrough.</p>",
    );
  h.after(button);
}

function overview() {
  const b = D.breadth;
  return `<div class="cards">${["SPY", "QQQ", "IWM", "TLT"]
    .map((t) => {
      const r = etf(t);
      return `<button class="panel quote" aria-pressed="${selected === t}" data-etf="${t}"><b>${t}</b> <span class="muted">${esc({ IWM: "Russell 2000", TLT: "20+ yr Treasury" }[t] || r.n)}</span><div class="between"><strong>${money(r.c)}</strong>${plot(r, 21, true)}</div>${change(r.r1)} <span class="muted">1M</span></button>`;
    })
    .join("")}</div>
 <div class="grid"><article id="chart" class="panel"></article><article class="panel"><div class="between"><h2>Market breadth</h2><em>${fmt(b.n)} stocks</em></div>
 <div class="breadth"><div class="ring" style="--n:${num(b.a200) ? b.a200 : 0}%"><strong>${num(b.a200) ? b.a200 + "%" : "N/A"}</strong></div><div><b>Above 200-day SMA</b><p>${b.a200===null?"No valid flags":D.sector[0]?.n200!=null?D.equities.filter(r=>typeof r.a200==="boolean").length+" valid observations":"Share of screened stocks"}</p></div></div>
 ${meter("Above 50-day SMA", b.a50)}${meter("50-day above 200-day", b.m50)}${meter("8-day above 21-day EMA", b.e821)}
 <div class="between">52-week highs / lows · ${fmt(D.hl)}d <b>${fmt(b.hi)} / ${fmt(b.lo)}</b></div></article>
 <article class="panel"><div class="between"><h2>Legacy leaders</h2><a href="#opportunities">Explore models →</a></div>
 <p>Legacy Buy Score · Ranked screen only</p>${
   legacy
     .slice(0, 5)
     .map(
       (r) =>
         `<div class="line stock"><button data-t="${esc(r.t)}">${esc(r.t)}</button><span>${esc(r.n)}</span>${change(r.chg)}<em>${fmt(r.sc)}</em></div>`,
     )
     .join("") || NA
 }</article>
 <article class="panel"><div class="between"><h2>Sector breadth</h2><a href="#sectors">Explore →</a></div><p>Above 200-day SMA · Ranked by breadth</p>${
   D.sector
     .slice(0, 5)
     .map((r) => meter(r.s, r.a200))
     .join("") || NA
 }</article></div>
 ${intelligence()}<article class="panel"><h2><a href="#weekly">Weekly Market Report →</a></h2><p>${stamp(4)} · Generated commentary, unverified</p>${
   list(D.weekly.summary)
     .slice(0, 3)
     .map((s) => "<p>" + esc(s) + "</p>")
     .join("") || NA
 }</article>`;
}
const techCols = {
  t: "Ticker",
  n: "Company",
  s: "Sector",
  c: "Close",
  chg: "Day %",
  sc: "Legacy Buy Score",
  rsi: "RSI 14",
  stg: "Stage",
};
const watchCols = {
  t: "Ticker",
  name: "Company",
  sector: "Sector",
  close: "Close",
  score: "Watch score",
  Q: "Quality",
  S: "Strength",
};
const opportunityFilters = { sector: "", floor: "", query: "" };
function table(data, cols) {
  const keys = Object.keys(cols);
  let sort = "",
    dir = 1;
  $("table").innerHTML =
    '<div class="between"><input type="search" id="query" aria-label="Filter rows" placeholder="Ticker, name or value…"><span id="count" aria-live="polite"></span></div><div class="scroll" tabindex="0"><table><caption></caption><thead></thead><tbody></tbody></table></div>';
  const root = $("table").querySelector("table");
  root.caption.textContent = document.querySelector("h1").textContent;
  const filtered = cols.mp !== undefined;
  if (filtered) {
    const sectors = [...new Set(data.map((r) => r.s).filter(Boolean))].sort();
    $("table").insertAdjacentHTML(
      "afterbegin",
      formula +
        `<div id="filters" class="tools">
    <label>Sector <select id="sector"><option value="">All sectors</option>${sectors.map((s) => "<option>" + esc(s) + "</option>").join("")}</select></label>
    <label>Minimum legacy score<input type="number" min="0" max="100" id="floor" placeholder="0–100"></label>
    <span>Open a ticker to compare companies.</span></div>`,
    );
    for (const k of Object.keys(opportunityFilters))
      $(k).value = opportunityFilters[k];
    $("sector").onchange = draw;
    $("floor").oninput = draw;
  }
  const field = cols.sector ? "sector" : (cols.s==="Sector" && cols.t ? "s" : null);
  if (field && !filtered) {
    const select = document.createElement("select");
    select.id = "tableSector";
    select.setAttribute("aria-label","Filter by sector");
    select.add(new Option("All sectors",""));
    for (const name of [...new Set(data.map(r=>r[field]).filter(Boolean))].sort())
      select.add(new Option(name,name));
    $("query").after(select);
    select.onchange = draw;
  }
  function draw() {
    let rows = data.filter((r) =>
      (!$("tableSector") || !$("tableSector").value || r[field]===$("tableSector").value) &&
      [...keys,"t","n","name"].some((k) =>
        String(r[k] ?? "")
          .toLowerCase()
          .includes($("query").value.trim().toLowerCase()),
      ),
    );
    if (filtered)
      for (const k of Object.keys(opportunityFilters))
        opportunityFilters[k] = $(k).value;
    if (filtered)
      rows = rows.filter(
        (r) =>
          (!$("sector").value || r.s === $("sector").value) &&
          r.sc >= Number($("floor").value),
      );
    if (sort)
      rows.sort((a, b) => {
        const x = a[sort],
          y = b[sort];
        if (x == null || y == null) return (x == null) - (y == null);
        return (
          dir * (num(x) && num(y) ? x - y : String(x).localeCompare(String(y)))
        );
      });

    if (filtered) {
      const open = $("discovery").querySelector("details")?.open;
      $("discovery").innerHTML = candidateCards(rows);
      $("discovery").querySelector("details").open = !!open;
    }
    $("count").textContent = rows.length + " of " + data.length;
    root.tHead.innerHTML =
      "<tr>" +
      keys
        .map(
          (k) =>
            `<th scope="col" aria-sort="${k !== sort ? "none" : dir === 1 ? "ascending" : "descending"}"><button>${cols[k]} ${k !== sort ? "↕" : dir === 1 ? "↑" : "↓"}</button></th>`,
        )
        .join("") +
      "</tr>";
    root.tHead.querySelectorAll("button").forEach(
      (b, i) =>
        (b.onclick = () => {
          dir = sort === keys[i] ? -dir : 1;
          sort = keys[i];
          draw();
          root.tHead.querySelectorAll("button")[i].focus();
        }),
    );
    root.tBodies[0].innerHTML =
      rows
        .map(
          (r) =>
            "<tr>" +
            keys
              .map((k) => {
                const x = r[k];
                let v = fmt(x);
                if (k === "sample") v = sparkline(r);
                if (k === "link") v = chartLink(r.t);
                if (k === "t" && x && cols !== sectorCols && cols.t !== "ETF")
                  v = `<button data-t="${esc(x)}">${v}</button>` +
                    (report && D.library?.stocks?.[x] ? `<a class="eqAdd" href="#compare/${encodeURIComponent(x)}" aria-label="Compare ${esc(x)}">vs</a>` : "");
                if (["close", "c"].includes(k)) v = money(x);
                if (["chg", "avg", "r1", "r3", "r12"].includes(k))
                  v = change(x);
                if (k === "breakdown")
                  v = `<button class="points" data-score="${esc(x)}" aria-label="Explain ${esc(x)}">Details</button>`;
                return "<td>" + v + "</td>";
              })
              .join("") +
            "</tr>",
        )
        .join("") ||
      `<tr><td colspan="${keys.length}">${data.length ? "No matching rows" : NA}</td></tr>`;
  }
  $("query").oninput = draw;
  draw();
}
const sectorCols = {
  t: "ETF",
  n: "Sector",
  rk: "Rotation rank",
  c: "Close",
  r1: "21d %",
  relative: "21d vs SPY · pp",
  r3: "63d %",
  r12: "252d %",
};
function groups(options, discoveryMode = false) {
  $("body").innerHTML =
    (discoveryMode && report
      ? `<p class="warning">Experimental · ${report.date} · ${report.version} · Sampled every other session through t−1. Filled quotes may remain. SPY-only residuals retain sector risk. Annual filings lack verified release times. Zero reported debt may reflect missing data. Descriptive only. No verified total returns or predictive probabilities.</p>`
      : "") +
    '<article class="panel"><select id="group" aria-label="View">' +
    options.map((o) => "<option>" + esc(o[0]) + "</option>").join("") +
    '</select><p id="note"></p><div id="discovery"></div><div id="table"></div></article>';
  $("group").onchange = () => {
    const [, rows, cols, note, model] = options[$("group").selectedIndex];
    $("note").textContent = note;
    leaderboard(rows, cols, model);
  };
  if (discoveryMode && report) $("group").value = activeModel;
  $("group").onchange();
}
function render() {
  if (location.hash.startsWith("#company/")) {
    let names = [];
    try {
      names = location.hash.slice(9).split("/").map(decodeURIComponent);
    } catch {}
    document
      .querySelectorAll("nav a")
      .forEach((a) => a.setAttribute("aria-current", "false"));
    if (
      names.length >= 1 &&
      names.length <= 2 &&
      new Set(names).size === names.length &&
      names.every((t) => symbols.includes(t))
    )
      company(names);
    else
      $("content").innerHTML =
        '<h1>Company unavailable</h1><a href="#opportunities">Top Opportunities</a>';
    window.scrollTo(0, 0);
    return;
  }
  let i = routes.indexOf(location.hash.startsWith("#lab/") ? "lab" : location.hash.slice(1));
  if (i < 0) i = 0;
  document
    .querySelectorAll("nav a")
    .forEach((a, j) =>
      a.setAttribute("aria-current", a.hash === "#" + routes[i] ? "page" : "false"),
    );
  const note = [
    stamp(0) + " · " + stamp(1),
    report
      ? "Experimental leaderboards · " + stamp(0) + " · " + stamp(2)
      : "Experimental rankings unavailable · Legacy lists only",
    stamp(0),
    stamp(2) + " · " + stamp(3),
    stamp(1),
    "Experimental hypotheses · No validated signals or performance",
    "Quantitative research · Experimental comparisons",
    stamp(8), stamp(4), stamp(5) + " · " + stamp(7),
  ][i];
  $("content").innerHTML =
    `<h1>${pages[i]}</h1><p class="sub">${note}</p><div id="body"></div>`;
  switch (i) {
    case 0:
      $("body").innerHTML = readMarket()+overview();
      chart();
      document.querySelectorAll(".quote").forEach(
        (b) =>
          (b.onclick = () => {
            selected = b.dataset.etf;
            document
              .querySelectorAll(".quote")
              .forEach((x) => x.setAttribute("aria-pressed", x === b));
            chart();
          }),
      );
      break;
    case 1:
      groups(
        [
          ...discovery(),
          [
            "Legacy Buy Score",
            legacy.map((r) => ({
              ...r,
              Quality: fundamental.get(r.t)?.Quality,
              Value: fundamental.get(r.t)?.Value,
              Strength: fundamental.get(r.t)?.Strength,
              Growth: fundamental.get(r.t)?.Growth,
            })),
            {
              t: "Ticker",
              n: "Company",
              sc: "Legacy Buy Score",
              mp: "Momentum pctile",
              pp: "Pullback pctile",
              s: "Sector",
              Quality: "Quality",
              Value: "Value",
              Strength: "Strength",
              Growth: "Growth",
            },
            stamp(0) +
              " · " +
              stamp(2) +
              " · All scored names. Legacy uptrend filter with equal momentum and pullback percentile weights. Scores are not probabilities.",
          ],
          [
            "Watchlist",
            D.watch,
            watchCols,
            stamp(5) +
              " · " +
              stamp(6) +
              " · " +
              D.watch.length +
              " of " +
              (D.watchTotal ?? NA) +
              (D.confirmed
                ? " reconciled producer qualifiers. Separate watch score."
                : " published qualifiers. Partial export. Separate watch score."),
          ],
          ...(D.confirmed
            ? []
            : [
                [
                  "Reconstructed watchlist",
                  D.reconstructed,
                  { ...watchCols, origin: "Evidence" },
                  D.reconstructed.length
                    ? stamp(5) +
                      " · " +
                      D.reconstructed.length +
                      " rule matches. " +
                      D.watch.length +
                      " published, " +
                      (D.reconstructed.length - D.watch.length) +
                      " reconstructed only. No independent confirmation of remaining identities."
                    : "Unavailable · Rule or source reconciliation incomplete.",
                ],
              ]),
          [
            "Insider screen",
            D.suggested,
            {
              t: "Ticker",
              name: "Company",
              sector: "Sector",
              close: "Close",
              Q: "Quality",
              S: "Strength",
            },
            stamp(7) + " · Legacy screen only",
          ],
        ],
        true,
      );
      break;
    case 8: weeklyReport(L.weekly); break;
    case 9: watchTools(); break;
    case 2: technicalTools(); break;
    case 3: fundamentalTools(); break;
    case 4:
      groups([
        [
          "Sector ETFs",
          D.etfs
            .filter((r) => r.g === "Sector")
            .map((r) => ({
              ...r,
              relative:
                num(r.r1) && num(etf("SPY").r1)
                  ? Number((r.r1 - etf("SPY").r1).toFixed(1))
                  : null,
            }))
            .sort((a, b) => (a.rk ?? Infinity) - (b.rk ?? Infinity)),
          sectorCols,
          "Legacy rotation rank · Mean of 63, 126 and 252-session returns. ETF changes are descriptive, before trading costs. 21d vs SPY subtracts the rounded SPY return.",
        ],
        [
          "Sector breadth",
          D.sector,
          {
            s: "Sector",
            n: "Stocks",
            ...(D.sector[0]?.n200!=null?{n200:"Valid 200d"}:{}),a200: "Above 200d %",
            a50: "Above 50d %",
            chg: "Mean day %",
          },
          stamp(0),
        ],
        ...etfTools(),
      ]);
      $("body").insertAdjacentHTML("afterbegin",rotationSummary());
      break;
    case 5:
      modelCards();
      break;
    case 6:
      if (window.labWorkspace) window.labWorkspace(); else quantLab();
      break;
    case 7:
      tracking();
      break;
  }
  originalPages(i);
  window.scrollTo(0, 0);
}
function menu(open) {
  $("rail").classList.toggle("open", open);
  $("menu").setAttribute("aria-expanded", open);
  if (open)
    (
      document.querySelector("nav a[aria-current=page]") ||
      document.querySelector("nav a")
    ).focus();
}
$("menu").onclick = () => menu(!$("rail").classList.contains("open"));
document.addEventListener("click", (e) => {
  if (!e.target.closest("#menu")) menu(false);
  const b = e.target.closest("[data-t]");
  if (b) drill(b.dataset.t);
  if (e.target.dataset.score) explain(e.target.dataset.score);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && $("rail").classList.contains("open")) {
    menu(false);
    $("menu").focus();
  }
});
window.onhashchange = () => {
  render();
  $("content").focus({ preventScroll: true });
};

// Descriptive cross-section only. Never substitute these scores for the legacy fields.
const report =
  D.experimental &&
  D.experimental.date === D.technical &&
  D.technical === D.fundamental &&
  D.equities.length === Object.keys(D.experimental.scores).length
    ? D.experimental
    : null;
const hypotheses = {
  "Quality Momentum":
    "Residual strength supported by operating margins and lower reported debt/equity.",
  "Momentum Pullback":
    "Positive 12–1 momentum above SMA200 with a recent residual dip.",
  "Residual Momentum":
    "Sampled SPY-only residuals retain sector and style exposure.",
  "Contrarian Recovery":
    "Deeper drawdowns with a positive 21-session change and a close above the sampled mean.",
  "Fundamental Value":
    "Annual earnings and cash generation relative to current market cap.",
  "Defensive Compounders":
    "Operating margin, sampled price stability and lower reported debt/equity.",
  "Volatility Compression":
    "Narrowing price fluctuations with directional participation.",
  "Sector Rotation":
    "Sector ETF momentum, within-sector leadership and acceleration.",
};
const labels = {
  adjusted: "Vol-adjusted momentum",
  momentum: "12–1 momentum",
  residual: "Residual momentum",
  reversal: "Residual pullback",
  relative: "Stock vs sector",
  rotation: "Sector momentum",
  severity: "Drawdown depth",
  stability: "Low volatility",
  acceleration: "Momentum acceleration",
  compression: "Compression",
  consistency: "Trend consistency",
  volume: "Signed log relative volume",
  earnings: "Earnings yield",
  cashflow: "FCF yield",
  profitability: "Operating margin",
  strength: "Lower reported debt/equity",
  growth: "Revenue acceleration",
};
const experiments = Object.keys(hypotheses);
let activeModel = experiments[0],
  activeSector = "";
function memberships(t) {
  return experiments.filter((m) => report.top[m].includes(t));
}
function explain(t) {
  const ranks = report.ranks[t],
    raw = report.raw[t],
    weights = report.weights[activeModel];
  const rows = Object.entries(weights)
    .map(
      ([f, w]) =>
        `<tr><td>${labels[f]}</td><td>${raw[f]?.toFixed(4) ?? NA}</td><td>${decimal(ranks[f])}</td><td>${w}%</td><td>${num(ranks[f]) ? decimal((ranks[f] * w) / 100) : NA}</td></tr>`,
    )
    .join("");
  modal(
    t + " · " + activeModel,
    `<p>${hypotheses[activeModel]}</p>
 <div class="scroll" tabindex="0"><table><thead><tr><th>Factor</th><th>Raw</th><th>Percentile</th><th>Weight</th><th>Points</th></tr></thead><tbody>${rows}</tbody></table></div>
 <p>Raw rates are decimals. Strength and stability use negative debt/equity and negative volatility. Contributions use unrounded ranks.</p>
 <b>Experimental score · ${report.version} · ${decimal(report.scores[t][activeModel])}</b>
 <p>Legacy Buy Score · ${fmt(report.scores[t].Legacy)}</p>
 <b>Experimental top 25 memberships</b><p>${memberships(t).join(" · ") || "None"}</p>
 <p>Models reuse inputs. Memberships are descriptive and do not measure independent evidence.</p>`,
  );
}
function discovery() {
  if (!report) return [];
  const stocks = new Map(D.equities.map((r) => [r.t, r]));
  const options = experiments.map((m) => {
    const rows = Object.entries(report.scores)
      .filter(([, s]) => num(s[m]))
      .sort(([a, x], [b, y]) => y[m] - x[m] || a.localeCompare(b))
      .map(([t, s], i) => ({
        place: i + 1,
        t,
        score: +s[m].toFixed(2),
        breakdown: t,
        legacy: s.Legacy,
        agreement: memberships(t).length,
        sector: stocks.get(t)?.s,
        company: stocks.get(t)?.n,
      }));
    return [
      m,
      rows,
      {
        place: "Rank",
        t: "Ticker",
        score: "Score",
        breakdown: "Factors",
        legacy: "Legacy Buy Score",
        agreement: "Top 25 lists",
        sector: "Sector",
        company: "Company",
      },
      hypotheses[m],
      m,
    ];
  });
  const agreement = Object.keys(report.scores)
    .filter((t) => memberships(t).length)
    .map((t) => ({
      t,
      sector: stocks.get(t)?.s,
      agreement: memberships(t).length,
      legacy: report.scores[t].Legacy,
      lists: memberships(t).join(" · "),
    }));
  options.push([
    "Cross-model agreement",
    agreement,
    {
      t: "Ticker",
      sector: "Sector",
      agreement: "Top 25 lists",
      legacy: "Legacy Buy Score",
      lists: "Experimental memberships",
    },
    "Union of the eight top 25 lists. Counts include correlated models. No consensus ranking.",
    "agreement",
  ]);
  options.push([
    "Model overlap",
    report.models,
    {
      a: "Model",
      b: "Compared with",
      shared: "Shared top 25",
      rho: "Spearman ρ",
      n: "Paired stocks",
    },
    "Rank correlations use common eligible stocks. Top 25 sets use each model’s own eligible universe.",
  ]);
  options.push([
    "Factor correlations",
    report.factors.map((x) => ({ ...x, a: labels[x.a], b: labels[x.b] })),
    { a: "Factor", b: "Compared with", rho: "Spearman ρ", n: "Paired stocks" },
    "Pairwise Spearman correlation of favorable factor ranks. No return data.",
  ]);
  return options;
}
function leaderboard(rows, cols, model) {
  const tools = $("discovery");
  tools.innerHTML = "";
  if (!model) {
    table(rows, cols);
    return;
  }
  const w = report.weights[model];
  if (w) activeModel = model;
  const pair = report.models.find((x) => x.a === model && x.b === "Legacy");
  const sectors = [...new Set(D.equities.map((r) => r.s))].sort();
  tools.innerHTML = `<div class="weights">${
    w
      ? Object.entries(w)
          .map(([k, v]) => `<em>${labels[k]} · ${v}%</em>`)
          .join("")
      : ""
  }</div>
 <div class="tools"><label>Sector <select id="modelSector"><option value="">All sectors</option>${sectors.map((s) => "<option>" + esc(s) + "</option>").join("")}</select></label>
 <b>${rows.length} / ${D.equities.length} ${w ? "eligible" : "in union"}</b>${pair ? `<span>${pair.shared} of 25 shared with legacy · ρ ${fmt(pair.rho)} · ${pair.n} paired</span>` : ""}</div>
 <p>Full-universe ranks stay fixed. Top 25 counts span eight correlated screens. Use Model overlap to inspect dependence.</p>`;
  const filter = $("modelSector");
  filter.value = activeSector;
  filter.onchange = () => {
    activeSector = filter.value;
    table(
      rows.filter((r) => !activeSector || r.sector === activeSector),
      cols,
    );
  };
  filter.onchange();
}
function modelCards() {
  $("body").innerHTML =
    '<div class="models">' +
    experiments
      .map(
        (m) =>
          `<article class="panel"><em>Experimental · ${report?.version ?? NA} · ${report?.eligible[m] ?? NA} eligible</em><h2>${m}</h2><p>${hypotheses[m]}</p>${report ? `<a href="#opportunities" data-model="${m}">View leaderboard →</a>` : "Scores unavailable"}</article>`,
      )
      .join("") +
    '<article class="panel"><em>Disabled</em><h2>Earnings Acceleration</h2><p>Timestamped estimates and surprises unavailable.</p></article></div>';
  document
    .querySelectorAll("[data-model]")
    .forEach((a) => (a.onclick = () => (activeModel = a.dataset.model)));
}

function modelProfile(names) {
  if (!report)
    return "<p>Experimental scores unavailable for this snapshot.</p>";
  function cell(t, m) {
    const value = report.scores[t][m];
    if (num(value))
      return `<b>${decimal(value)}</b>${memberships(t).includes(m) ? " · Top 25" : ""}`;
    const missing = Object.keys(report.weights[m])
      .filter((f) => !num(report.ranks[t][f]))
      .map((k) => labels[k]);
    return missing.length
      ? "Unavailable · " + missing.join(", ")
      : "Entry condition unmet or unavailable";
  }
  return `<details class="guide"><summary>Experimental scores &amp; exclusions · ${report.version}</summary>
 <p>Snapshot ranks use the whole eligible universe. No predictive validation. A missing requirement excludes the stock from that model.</p>
 <div class="scroll" tabindex="0"><table><thead><tr><th>Model</th>${names.map((t) => "<th>" + esc(t) + "</th>").join("")}</tr></thead><tbody>
 ${experiments.map((m) => "<tr><th scope='row'>" + m + "</th>" + names.map((t) => "<td>" + cell(t, m) + "</td>").join("") + "</tr>").join("")}
 </tbody></table></div></details>`;
}

// Adapted from weekly.py. The feed supplies JSON only.
function weeklyReport(D) {
  if (!D?.reports?.[0]?.rows) {
    $("body").textContent = "Full report unavailable for this snapshot.";
    return;
  }
  $("body").innerHTML =
    '<div id="weeklyReport"><label>Report date <select id="wk"></select></label><p id="sub"></p><div id="weekCards"></div></div>';
  const source = (x) => {
    try {
      const url = new URL(x.url);
      if (url.protocol === "https:" && !url.username && !url.password)
        return `<a href="${esc(url.href)}" target="_blank" rel="noopener noreferrer">${esc(x.title || url.hostname)}</a>`;
    } catch {}
    return "Source unavailable";
  };
  const listSources = (sources) =>
    sources?.length ? sources.map(source).join(" · ") : "Sources unavailable";
  const n = (v) => (v == null || isNaN(v) ? null : +v);
  const sgn = (v, d = 1) =>
    n(v) == null ? "—" : (v > 0 ? "+" : "") + Number(v).toFixed(d);
  const cls = (v) =>
    n(v) == null ? "meh" : v > 0 ? "good" : v < 0 ? "bad" : "meh";
  const day = (s) =>
    new Date(s + "T12:00:00").toLocaleDateString("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
    });

  $("wk").innerHTML = D.reports
    .map(
      (r, i) =>
        `<option value="${i}">Week ending ${esc(day(r.week))}${i === 0 ? " (latest)" : ""}</option>`,
    )
    .join("");
  $("wk").onchange = () => draw(+$("wk").value);

  const item = (z, showWhy) =>
    `<li><span class="tk">${esc(z.s || z.t)}</span><span class="nm">${esc(z.n)}</span><span class="chg num ${cls(z.r1w)}">${sgn(z.r1w)}%</span>${showWhy ? `<span class="why">${esc((z.why || []).join("; "))}</span>` : ""}</li>`;
  const list = (arr, showWhy, none) =>
    arr.length
      ? `<ul class="items">${arr.map((z) => item(z, showWhy)).join("")}</ul>`
      : `<div class="empty">${none}</div>`;
  const lead = (arr, none) =>
    arr.length
      ? `<ul class="items">${arr.map((r) => `<li><span class="tk">${esc(r.s || r.t)}</span><span class="nm">${esc(r.n)}</span><span class="chg num ${cls(r.r12m)}" title="12-month return">${sgn(r.r12m)}%</span><span class="why">#${esc(r.rank)} by momentum · 3-month ${sgn(r.r13w)}%</span></li>`).join("")}</ul>`
      : `<div class="empty">${none}</div>`;

  function bars(rows) {
    const max = Math.max(1, ...rows.map((r) => Math.abs(n(r.r1w) || 0)));
    return `<div class="bars">${D.groups
      .map((g) => {
        const rs = rows
          .filter((r) => r.g === g && n(r.r1w) != null)
          .sort((a, b) => b.r1w - a.r1w);
        if (!rs.length) return "";
        return `<div class="bgrp"><h3>${esc(g)}</h3>${rs
          .map((r) => {
            const w = (Math.abs(r.r1w) / max) * 50;
            return `<div class="brow" title="${esc(r.n)}: ${sgn(r.r1w, 2)}% this week">
        <div class="lb"><b>${esc(r.s || r.t)}</b><span>${esc(r.n)}</span></div>
        <div class="track"><div class="bar ${r.r1w >= 0 ? "u" : "d"}" style="width:${w.toFixed(2)}%"></div></div>
        <div class="v num ${cls(r.r1w)}">${sgn(r.r1w)}%</div></div>`;
          })
          .join("")}</div>`;
      })
      .join("")}</div>`;
  }

  let boxP = "r1w";
  function styleBoxes(rows) {
    const by = Object.fromEntries(rows.map((r) => [r.t, r]));
    const vals = Object.values(D.box)
      .flatMap((g) => g.flatMap(([, ts]) => ts))
      .filter((t) => t && by[t] && n(by[t][boxP]) != null)
      .map((t) => Math.abs(by[t][boxP]));
    const max = Math.max(1, ...vals);
    const cell = (t) => {
      if (!t) return `<div class="bx empty"></div>`;
      const r = by[t];
      const v = r ? n(r[boxP]) : null;
      const a = v == null ? 0 : Math.min(1, Math.abs(v) / max);
      const bg =
        v == null
          ? "var(--soft)"
          : `color-mix(in srgb, ${v >= 0 ? "var(--bar-up)" : "var(--bar-dn)"} ${Math.round(8 + a * 42)}%, var(--panel))`;
      const tr = r && r.a200 != null ? (r.a200 ? "▲" : "▼") : "";
      return `<div class="bx" style="background:${bg}" title="${esc(r ? r.n : t)}: ${sgn(v)}%${r && r.a200 != null ? (r.a200 ? " · above" : " · below") + " its 200-day" : ""}"><b class="num">${sgn(v)}%</b><span>${esc(t)} <i>${tr}</i></span></div>`;
    };
    return Object.entries(D.box)
      .map(
        ([name, grid]) => `<div class="sbox"><h3>${esc(name)}</h3>
    <div class="grid"><div></div><div class="ch">Value</div><div class="ch">Blend</div><div class="ch">Growth</div>
    ${grid.map(([lab, ts]) => `<div class="rh">${esc(lab)}</div>${ts.map(cell).join("")}`).join("")}</div></div>`,
      )
      .join("");
  }
  let sortK = null,
    sortDir = -1;
  function table(rows) {
    const cols = [
      ["r1w", "1 week"],
      ["r4w", "1 month"],
      ["r13w", "3 months"],
      ["r12m", "12 months"],
      ["rank", "Momentum rank"],
      ["a200", "200-day"],
      ["ten", "10-month"],
    ];
    const trend = (v, x) =>
      v == null
        ? `<span class="meh">—</span>`
        : `<span class="pill ${v ? "g" : "r"}">${v ? "Above" : "Below"}${x ? " · new" : ""}</span>`;
    const body = (rs) =>
      rs
        .map(
          (
            r,
          ) => `<tr><td><b>${esc(r.s || r.t)}</b><span class="sm">${esc(r.n)}</span></td>
      ${["r1w", "r4w", "r13w", "r12m"].map((k) => `<td class="num ${cls(r[k])}">${sgn(r[k])}%</td>`).join("")}
      <td class="num">${esc(r.rank ?? "—")}${r.rank && r.prank && r.rank !== r.prank ? `<span class="sm ${r.rank < r.prank ? "good" : "bad"}">${r.rank < r.prank ? "▲" : "▼"}${Math.abs(r.prank - r.rank)}</span>` : ""}</td>
      <td>${trend(r.a200, r.x200)}</td><td>${trend(r.ten, r.xten)}</td></tr>`,
        )
        .join("");
    let inner;
    if (sortK) {
      const v = (r) => {
        const x = r[sortK];
        return x == null
          ? null
          : typeof x === "boolean"
            ? +x
            : sortK === "rank"
              ? -x
              : x;
      };
      inner = body(
        [...rows].sort((a, b) => {
          const A = v(a),
            B = v(b);
          if (A == null) return B == null ? 0 : 1;
          if (B == null) return -1;
          return sortDir < 0 ? B - A : A - B;
        }),
      );
    } else {
      inner = D.groups
        .map((g) => {
          const rs = rows.filter((r) => r.g === g);
          return rs.length
            ? `<tr class="gh"><td colspan="8">${esc(g)}</td></tr>` + body(rs)
            : "";
        })
        .join("");
    }
    return `<div class="tw" tabindex="0" role="region" aria-label="Weekly asset table"><table class="num"><thead><tr><th><button data-k="">Asset</button></th>${cols.map(([k, h]) => `<th scope="col" aria-sort="${sortK !== k ? "none" : sortDir < 0 === (k === "rank") ? "ascending" : "descending"}"><button data-k="${k}">${h}${sortK === k ? (sortDir < 0 === (k === "rank") ? " ▲" : " ▼") : ""}</button></th>`).join("")}</tr></thead><tbody>${inner}</tbody></table></div>`;
  }

  let cur = 0;
  function draw(i) {
    cur = i;
    const R = D.reports[i];
    if (!R) return;
    $("sub").textContent =
      `${i ? "Historical report" : "Latest completed report"} · Week ending ${day(R.week)} · compared with ${day(R.prev)} · snapshot through ${D.asof}`;
    if (!R.rows) {
      $("weekCards").textContent =
        "Detailed report unavailable. " + R.summary.join(" ");
      return;
    }
    const b = R.breadth;
    $("sub").textContent +=
      " · " +
      R.rows.length +
      " assets · " +
      R.rows.filter((r) => n(r.r1w) != null).length +
      " weekly returns · — unavailable";
    if (R.rows.length < 55 || R.macro.length < 6)
      $("sub").textContent += " · Partial coverage";
    $("weekCards").innerHTML = `
  <section class="card brief"><h2>The week in brief</h2><ol>${R.summary.map((s) => `<li>${esc(s)}</li>`).join("")}</ol></section>
  ${
    R.news?.events?.length
      ? `<section class="card"><h2>What moved markets</h2><p class="note">AI summary · ${esc(R.news.model)} · Generated ${esc(R.news.made)}. News and source links are unverified.</p>
    <ul class="news">${R.news.events.map((e) => `<li><b>${esc(e.title)}</b><p>${esc(e.text)}</p><span class="src">${listSources(e.sources)}</span></li>`).join("")}</ul></section>`
      : `<section class="card"><h2>What moved markets</h2><p>AI news and sources unavailable for this week.</p></section>`
  }
  ${
    Array.isArray(R.econ)
      ? `<section class="card"><h2>Economic data released this week</h2><p class="note">Producer-reported initial releases, not independently verified (source: FRED, Federal Reserve Bank of St. Louis).</p>
    ${R.econ.length ? `<ul class="econ">${R.econ.map((e) => `<li><span class="ed num">${esc(day(e.d).split(",").slice(0, 2).join(","))}</span><span><b>${esc(e.name)}:</b> ${esc(e.text)}${e.d > R.week ? " · Released after the week’s trading close" : ""}</span></li>`).join("")}</ul>` : `<div class="empty">No entries in the supplied FRED series. Coverage may be partial.</div>`}</section>`
      : `<section class="card"><h2>Economic data released this week</h2><p>FRED releases unavailable for this week.</p></section>`
  }
  ${
    R.signals
      ? `<section class="card sig ${esc(R.signals.tone)}"><h2>What the signals say</h2><p class="note">Original rule commentary. Historical claims are unverified. Benchmark, window, costs and coverage are not established here. No investment advice.</p>
    <p class="stance">${esc(R.signals.stance)}</p>
    <ul class="sigs">${R.signals.lines.map((l) => `<li><span class="sk">${esc(l.k)}</span><span class="sv ${esc(l.tone)}">${esc(l.v)}</span><span class="sw">${esc(l.why)}</span></li>`).join("")}</ul></section>`
      : `<section class="card"><h2>What the signals say</h2><p>Commentary unavailable.</p></section>`
  }
  <section class="card"><h2>Market breadth</h2><p>Above the 200-day average · <b>${esc(b.sec_up)} of ${esc(b.sec_n)}</b> sectors (previously ${esc(b.sec_up_prev)}) and <b>${esc(b.risk_up)} of ${esc(b.risk_n)}</b> stock and real-asset funds.</p></section>
  <section class="card"><div class="sbhead"><div><h2>Size, style and geography</h2><p class="note">Returns for each box. Shading shows how strong the move was; ▲ means above its 200-day average, ▼ below.</p></div>
    <div class="seg" role="group" aria-label="Period">${[
      ["r1w", "1W"],
      ["r4w", "1M"],
      ["r13w", "3M"],
      ["r12m", "12M"],
    ]
      .map(
        ([k, l]) =>
          `<button aria-pressed="${k === boxP}" data-p="${k}" class="${k === boxP ? "on" : ""}">${l}</button>`,
      )
      .join("")}</div></div>
    <div class="boxes" id="boxes">${styleBoxes(R.rows)}</div></section>
  <div class="two rowgap">
    <section class="card"><h2><span class="dot g"></span>Gaining strength</h2><p class="note">Crossed above a trend line or moved into the top ${esc(R.topn)} by momentum.</p>${list(R.gaining, true, "Nothing turned up this week.")}</section>
    <section class="card"><h2><span class="dot r"></span>Weakening assets · On the way out</h2><p class="note">Fell below a trend line or dropped out of the top ${esc(R.topn)}.</p>${list(R.losing, true, "Nothing broke down this week.")}</section>
  </div>
  <div class="two rowgap">
    <section class="card"><h2>Leaders</h2><p class="note">Highest momentum scores among assets above both trend lines.</p>${lead(R.leaders, "No asset is above both trend lines.")}</section>
    <section class="card"><h2>Laggards</h2><p class="note">Lowest momentum scores among assets below both trend lines.</p>${lead(R.laggards, "No asset is below both trend lines.")}</section>
  </div>
  <section class="card"><h2>Rates and risk gauges</h2><p class="note">Change from the previous week's close.</p>
    <div class="gauges">${!R.macro.length ? "Unavailable" : R.macro.map((m) => `<div class="gauge"><span>${esc(m.k)}</span><b class="num">${esc(m.v)}</b><i class="num" style="color:var(--muted)">${m.ch > 0 ? "+" : ""}${esc(m.ch)}${m.u === "%" ? "%" : " " + esc(m.u)}</i></div>`).join("")}</div></section>
  <section class="card"><h2>Sector rotation picks</h2><p class="note">Top 3 sectors by momentum score, the rule from the ETF backtest. ${esc(b.sec_up)} of ${esc(b.sec_n)} sectors are above their 200-day.</p>
    <div class="picks">${R.rotation.picks.length ? R.rotation.picks.map((p) => `<div class="pick"><b>${esc(p.t)}</b>${esc(p.n)}${R.rotation.new.includes(p.t) ? `<span class="tag new">New</span>` : ""}</div>`).join("") : "Unavailable"}</div>
    ${R.rotation.out.length ? `<p class="note" style="margin:10px 0 0">Dropped out: ${R.rotation.out.map(esc).join(", ")}</p>` : ""}</section>
  <section class="card"><h2>This week's moves by asset class</h2><p class="note">Price change since the prior week’s trading close. Biggest gain: ${esc(R.movers.up[0] ? R.movers.up[0].n : "—")}; biggest drop: ${esc(R.movers.down[0] ? R.movers.down[0].n : "—")}. A single week says little about what comes next.</p>${bars(R.rows)}</section>
  <section class="card"><h2>Every asset</h2><p class="note">Tap a column to sort; tap "Asset" to regroup. "new" means it crossed this week.</p><div id="tbl">${table(R.rows)}</div></section>`;
    bindSort();
    document.querySelectorAll(".seg button").forEach(
      (b) =>
        (b.onclick = () => {
          boxP = b.dataset.p;
          document.querySelectorAll(".seg button").forEach((x) => {
            x.classList.toggle("on", x === b);
            x.setAttribute("aria-pressed", x === b);
          });
          $("boxes").innerHTML = styleBoxes(D.reports[cur].rows);
        }),
    );
  }
  function bindSort() {
    document.querySelectorAll("#tbl th button").forEach(
      (th) =>
        (th.onclick = () => {
          const k = th.dataset.k || null;
          if (k && sortK === k) sortDir = -sortDir;
          else {
            sortK = k;
            sortDir = -1;
          }
          $("tbl").innerHTML = table(D.reports[cur].rows);
          bindSort();
          $("tbl")
            .querySelector(`[data-k="${k || ""}"]`)
            .focus();
        }),
    );
  }
  draw(0);
}

// Explanatory copy from sp500_screener.py. Never execute script from a feed.
function originalGuide(P) {
  const GUIDE = [
    {
      group: "Strong stocks on a dip",
      note: "These look for stocks that did well over the past year but have slipped lately, the idea being to buy strength while it's on sale.",
      items: [
        {
          name: "Buy Candidates",
          tab: "cand",
          kind: "Score",
          line: "Strong stocks that are taking a breather.",
          plain:
            "It only looks at stocks that are already in a healthy uptrend. Among those, it favors the ones that rose the most over the past year and have cooled off the most recently.",
          example:
            "A stock is up 60% over the past year, better than almost every other stock, but it's dipped over the last two weeks. It scores near the top.",
          rule: `Must be above its 200-day average, with the 50-day above the 200-day. Buy Score = half momentum rank (12-month return, skipping the last month) + half pullback rank (lower 14-day RSI = bigger dip). Top ${P.top} shown.`,
          use: "A shortlist to research. Look at the chart and the news to see why it dipped before doing anything.",
        },
        {
          name: "Momentum Pullback",
          kind: "Score",
          line: "A great year, a quiet few months, and a dip last month, but the bigger trend still intact.",
          plain:
            "Gives points for a strong 12-month return, takes points away for a hot last 3 months, and gives extra points for a drop in the last month. Only stocks still in a long-term uptrend can qualify.",
          example:
            "Up 52% this year, up 1% over 3 months, down 5% last month: 52 − 1 + (3 × 5) = a score of 66. Strong year, quiet quarter, recent dip.",
          rule: `Score = 12-month return − 3-month return − 3 × 1-month return. Only stocks in Stage 2, or above the 200-day with the 50-day above it. Top ${P.top} shown.`,
          use: "The safer version of the pullback idea, since the trend filter keeps out stocks that are breaking down.",
        },
        {
          name: "Momentum Pullback (raw)",
          kind: "Score",
          line: "The same score with no safety filter.",
          plain:
            "Uses the same math, but any stock can qualify, including ones that fell hard last month for a bad reason.",
          example:
            "Up 30% this year but down 15% last month. The big drop pushes its score near the top, even if the drop was bad news.",
          rule: `Score = 12-month return − 3-month return − 3 × 1-month return, across the whole S&P 500. Top ${P.top} shown.`,
          use: "It can pick stocks that are breaking down, so look at the crash risk below. If you use it, spread out across many names and keep positions small.",
        },
        {
          name: "12-1 Momentum (top 20%)",
          kind: "Trend state",
          line: "Last year's biggest winners.",
          plain:
            "Ranks every stock by how much it rose over the past year, ignoring the most recent month, and keeps the top fifth. This is the classic momentum measure from academic research.",
          example:
            "A stock was $80 a year ago and $120 a month ago. That's +50%. If that beats 80% of the index, it's on the list.",
          rule: "Momentum = price 1 month ago ÷ price 12 months ago − 1. Top 20% of the S&P 500. The last month is skipped because very short-term moves tend to snap back.",
          use: "Shows which stocks the market has rewarded most. Compare its history with Momentum Pullback below.",
        },
        {
          name: "12-1 Momentum (bottom 20%)",
          kind: "Risk",
          bear: true,
          line: "Last year's biggest losers.",
          plain: "The bottom fifth of the index by the same measure.",
          example:
            "A stock that went from $100 to $70 over the year (not counting last month) is down 30% and likely lands here.",
          rule: "Bottom 20% of the S&P 500 by (price 1 month ago ÷ price 12 months ago − 1).",
          use: "A warning list. Check the crash risk below before owning anything here.",
        },
      ],
    },
    {
      group: "Momentum that isn't just the market",
      note: "When the whole market rises, risky stocks rise even more, just because they're risky. These screens strip that out to find stocks that did well on their own.",
      items: [
        {
          name: "Residual Momentum (top 20%)",
          kind: "Trend state",
          line: "Stocks that beat what the market alone would have given them.",
          plain:
            "For each stock, it estimates how much it 'should' have moved given what the market (and small vs. large, cheap vs. expensive stocks) did. Whatever is left over is the company's own performance. Steady leftover gains rank highest.",
          example:
            "The market is up 20%. Stock A is up 40%, but it always moves about twice as much as the market, so 40% is just what you'd expect: nothing extra. Stock B is up 25% but usually moves less than the market, so you'd only expect about 14%: it earned 11% on its own. B ranks higher here, even though A went up more.",
          rule: "Each month, compare the stock's last 36 monthly returns with the market, size (IWM − SPY) and value (IWD − IWF). Add up the unexplained part over months 12 to 2 ago and divide by how bumpy it was. Top 20% of the S&P 500.",
          use: "A steadier kind of momentum. In the original research it had fewer big crashes than plain momentum; check the history below for how it did here.",
        },
        {
          name: "Residual Momentum, market-only (top 20%)",
          kind: "Trend state",
          line: "The same idea, only removing the market's effect.",
          plain:
            "Skips the small-vs-large and cheap-vs-expensive adjustments and only removes how much the stock normally follows the market.",
          example: "It's exactly the Stock A and Stock B math above.",
          rule: "Same as above, but compared with the market alone. Top 20% of the S&P 500.",
          use: "Compare it with the full version. If the two look alike, removing the market is doing most of the work.",
        },
        {
          name: "Residual Momentum (bottom 20%)",
          kind: "Risk",
          bear: true,
          line: "Stocks that did worse than the market says they should have.",
          plain:
            "Underperformance that can't be blamed on the market. Something specific to the company has been going wrong.",
          example:
            "Based on how the market did, a stock should have gained 15%. It fell 5% instead. That's a big shortfall of its own.",
          rule: "Bottom 20% of the S&P 500 by the full residual momentum score.",
          use: "A warning list. Check the crash risk below.",
        },
      ],
    },
    {
      group: "Short-term trend (weeks)",
      note: "Uses the 8-day and 21-day averages, which react quickly to new prices.",
      items: [
        {
          name: "8-21 Bull Cross",
          kind: "Event",
          line: "The short-term trend just turned up.",
          plain:
            "The last couple of weeks' prices have moved above the past month's average.",
          example:
            "A stock drifts down for three weeks, then rallies for four days. The day the fast average passes the slow one is the cross.",
          rule: `The 8-day EMA crossed above the 21-day EMA in the last ${P.cd} trading days.`,
          use: "An early sign that selling has paused. It works best alongside the longer trend.",
        },
        {
          name: "8-21 Bull Cross + Above 200",
          kind: "Event",
          line: "A dip that may be ending, in a stock that's already in a long uptrend.",
          plain:
            "The same short-term turn up, but only for stocks still above their long-term average.",
          example:
            "A stock that's been climbing all year pulls back for two weeks, then turns back up while staying above its 200-day average.",
          rule: `8-day EMA crossed above the 21-day in the last ${P.cd} trading days, and price is above the 200-day average.`,
          use: "The classic 'buy the dip in an uptrend' setup.",
        },
        {
          name: "8-21 Bear Cross",
          kind: "Event",
          bear: true,
          line: "The short-term trend just turned down.",
          plain: "Recent prices have dropped below the past month's average.",
          example:
            "After a strong run, a stock falls on five of seven days. The fast average dips under the slow one.",
          rule: `The 8-day EMA crossed below the 21-day EMA in the last ${P.cd} trading days.`,
          use: "A heads-up that a run is cooling off.",
        },
        {
          name: "8 above 21 EMA",
          kind: "Trend state",
          line: "The short-term trend is up right now.",
          plain:
            "No cross needed. The fast average is simply above the slow one today.",
          example:
            "Usually about half the S&P 500. Any stock that's risen steadily over the past month will be here.",
          rule: "The 8-day EMA is above the 21-day EMA today.",
          use: "A quick health check. The count also tells you how the whole market feels.",
        },
      ],
    },
    {
      group: "Long-term trend (months)",
      note: "Uses the 50-day and 200-day averages, the trend lines Wall Street watches most.",
      items: [
        {
          name: "Golden Cross",
          kind: "Event",
          line: "The medium-term trend just moved above the long-term trend.",
          plain:
            "Often seen as the start of a lasting uptrend. Because these averages are slow, it shows up late.",
          example:
            "A stock bottoms in March and climbs all summer. By August its 50-day average rises past its 200-day.",
          rule: `The 50-day average crossed above the 200-day average in the last ${P.mcd} trading days.`,
          use: "Confirms a recovery. By the time it happens, much of the move is often already done.",
        },
        {
          name: "Death Cross",
          kind: "Event",
          bear: true,
          line: "The medium-term trend just fell below the long-term trend.",
          plain:
            "The mirror image of the golden cross. It sounds scary, but check what actually happened next below.",
          example:
            "A stock slides for three months. Its 50-day average sinks below its 200-day.",
          rule: `The 50-day average crossed below the 200-day average in the last ${P.mcd} trading days.`,
          use: "Marks a damaged trend. The history may surprise you.",
        },
        {
          name: "50 above 200 SMA",
          kind: "Trend state",
          line: "A long-term uptrend is in place.",
          plain: "The 50-day average is above the 200-day average today.",
          example:
            "Any stock that has mostly risen over the past 6 to 12 months.",
          rule: "50-day simple moving average > 200-day simple moving average.",
          use: "A basic answer to the question 'is this stock in an uptrend?'",
        },
        {
          name: "Above 200 SMA",
          kind: "Trend state",
          line: "The price is above its long-term average.",
          plain: "The simplest and most common trend test there is.",
          example:
            "The 200-day average is $95 and the stock closes at $102. It's above.",
          rule: "Today's close > 200-day simple moving average.",
          use: "A quick first filter.",
        },
      ],
    },
    {
      group: "Weekly trend (Weinstein's stages)",
      note: "Based on weekly charts, from Stan Weinstein's classic trading book. 'Rising' means the average is higher than it was about a month ago.",
      items: [
        {
          name: "Stage 2 (above rising 30W)",
          kind: "Trend state",
          line: "Above a long-term average that's also going up.",
          plain:
            "Weinstein called this the 'advancing' stage, the one he liked to own.",
          example:
            "The 30-week average is $88, up from $85 a month ago, and the stock is at $96.",
          rule: "Price above the 30-week moving average, and the 30-week is higher than 4 weeks ago.",
          use: "A trend-health filter.",
        },
        {
          name: "10W & 30W Rising",
          kind: "Trend state",
          line: "A healthy uptrend on two timeframes at once.",
          plain:
            "Both the 10-week (about 2½ months) and the 30-week (about 7 months) averages are rising, and the faster one is on top.",
          example:
            "10-week at $104 (up from $99), 30-week at $96 (up from $93).",
          rule: "10-week average above the 30-week, and both higher than 4 weeks ago.",
          use: "A stricter version of Stage 2 for smooth, orderly uptrends.",
        },
        {
          name: "30W Just Turned Up",
          kind: "Event",
          line: "A long-term average that just started rising again.",
          plain:
            "After moving sideways or down, the 30-week average has just turned up for the first time. That can mean a new uptrend is starting.",
          example:
            "A stock goes sideways for six months, its 30-week average flattens out, then ticks up.",
          rule: `The 30-week average turned higher than its level 4 weeks earlier, in the last ${P.mcd} trading days.`,
          use: "Early notice. Wait for the price to break above its sideways range.",
        },
        {
          name: "Stage 4 (below falling 30W)",
          kind: "Risk",
          bear: true,
          line: "Below a long-term average that's going down.",
          plain: "Weinstein's 'declining' stage, the one he said to avoid.",
          example:
            "The 30-week average is $70, down from $74, and the stock is at $62.",
          rule: "Price below the 30-week average, and the 30-week is lower than 4 weeks ago.",
          use: "A warning list.",
        },
      ],
    },
    {
      group: "Highs and lows",
      note: "Compares today's price with the highest and lowest prices of the past year.",
      items: [
        {
          name: "New 52W Highs",
          kind: "Event",
          line: "Trading higher than at any point in the past year.",
          plain:
            "A sign of leadership. Buyers are willing to pay more than ever before.",
          example: "The highest price all year was $150. Today it hit $152.",
          rule: `Made a new 52-week high in the last ${P.hl} trading days.`,
          use: "Shows which stocks are leading.",
        },
        {
          name: "New 52W Highs on Volume",
          kind: "Event",
          line: "A new high, with far more shares trading hands than usual.",
          plain:
            "Heavy trading on a breakout is read as stronger conviction behind the move.",
          example:
            "It normally trades 2 million shares a day and hit a new high on 3.5 million.",
          rule: `New 52-week high in the last ${P.hl} days, on a day with at least 1.5× the 50-day average volume.`,
          use: "Check its history to see if the volume really mattered.",
        },
        {
          name: "New 52W Lows",
          kind: "Event",
          bear: true,
          line: "Trading lower than at any point in the past year.",
          plain:
            "A sign of weakness. No buyer has been willing to step in at higher prices.",
          example: "The lowest price all year was $40. Today it hit $38.",
          rule: `Made a new 52-week low in the last ${P.hl} trading days.`,
          use: "Signals weakness.",
        },
      ],
    },
    {
      group: "Everything lined up",
      note: "Every average, from fastest to slowest, stacked in order.",
      items: [
        {
          name: "Bull MA Stack",
          kind: "Trend state",
          line: "Every timeframe agrees the stock is going up.",
          plain:
            "Price is above the short averages, which are above the medium ones, which are above the long one.",
          example:
            "Price $120 > 8-day $118 > 21-day $114 > 50-day $108 > 200-day $95.",
          rule: "Price > 8-day EMA > 21-day EMA > 50-day SMA > 200-day SMA.",
          use: "The cleanest-looking uptrends.",
        },
        {
          name: "Bear MA Stack",
          kind: "Risk",
          bear: true,
          line: "Every timeframe agrees the stock is going down.",
          plain: "The perfect upside-down version of the bull stack.",
          example:
            "Price $60 < 8-day $62 < 21-day $65 < 50-day $70 < 200-day $82.",
          rule: "Price < 8-day EMA < 21-day EMA < 50-day SMA < 200-day SMA.",
          use: "A warning list: the most consistent downtrends.",
        },
      ],
    },
  ];
  const COLUMNS = [
    [
      "6 months",
      "A tiny price chart of the last 6 months. Green means up over that time, red means down. The dashed line is the 50-day average.",
    ],
    [
      "Off 52W High",
      "How far the price is below its highest point of the past year. −10% means 10% below the peak.",
    ],
    [
      "RSI",
      "A 0–100 gauge of recent buying vs. selling. Above 70 means it ran up fast. Below 30–40 means it's been sold off.",
    ],
    [
      "Buy Score",
      "0–100 rank for Buy Candidates. A dash means the stock isn't in an uptrend, so it doesn't qualify.",
    ],
    [
      "Mom. Pullback",
      "The pullback score: 12-month return − 3-month return − 3 × 1-month return. Higher means a strong year with a recent dip.",
    ],
    ["12–1 Mom.", "The return from a year ago to a month ago."],
    [
      "Resid. Mom.",
      "How much the stock beat what the market alone would explain, adjusted for how bumpy it was. +2 or higher is strong and steady; −2 or lower is consistently weak.",
    ],
    [
      "8 / 21",
      "Short-term trend: Bull if the 8-day is above the 21-day, Bear if below, plus how many days since it flipped.",
    ],
    [
      "50 / 200",
      "Long-term trend: Bull if the 50-day is above the 200-day, Bear if below, plus days since the last cross.",
    ],
    [
      "30-week",
      "Weinstein stage: Stage 2 (above a rising 30-week), Stage 4 (below a falling one), or Flat.",
    ],
    [
      "vs 200-day",
      "Whether today's price is above or below its 200-day average.",
    ],
  ];
  return (
    '<details class="guide"><summary>Technical guide · Rules, examples and column definitions</summary><p>Legacy explanations. Examples are illustrative. Historical performance claims are unverified.</p>' +
    GUIDE.map(
      (g) =>
        "<h3>" +
        esc(g.group) +
        "</h3><p>" +
        esc(g.note) +
        "</p>" +
        g.items
          .map(
            (x) =>
              "<details><summary>" +
              esc(x.name) +
              "</summary>" +
              [x.line, x.plain, x.rule, x.example, x.use]
                .filter(Boolean)
                .map((s) => "<p>" + esc(s) + "</p>")
                .join("") +
              "</details>",
          )
          .join(""),
    ).join("") +
    COLUMNS.map(
      ([k, v]) => "<p><b>" + esc(k) + "</b> · " + esc(v) + "</p>",
    ).join("") +
    "</details>"
  );
}

const L = D.library;
const rate = (x) => (num(x) ? +(100 * x).toFixed(2) : null);
const trendWord = (x) => (x == null ? NA : x ? "Above" : "Below");
const chartLink = (t, label = "Chart") =>
  '<a target="_blank" rel="noopener noreferrer" href="https://stockcharts.com/sc3/ui/?s=' +
  encodeURIComponent(t.replace("-", ".")) +
  '">' + esc(label) + ' ↗</a>';
function sparkline(r) {
  const values = list(r?.px),
    ma = list(r?.ma);
  if (!values.length || !values.every(num)) return NA;
  const lines = [values];
  if (ma.length === values.length && ma.every(num)) lines.push(ma);
  const lo = Math.min(...lines.flat()),
    span = Math.max(...lines.flat()) - lo || 1;
  return (
    '<svg width="124" height="38" viewBox="0 0 124 38" role="img" aria-label="Sampled prices' +
    (lines.length === 2 ? ", dashed 50-day average" : "") +
    '">' +
    lines
      .map(
        (line, i) =>
          '<polyline fill="none" stroke-width="1.8" ' +
          (i ? 'stroke="#6d7992" stroke-dasharray="3 2"' : 'stroke="#087766"') +
          ' points="' +
          line
            .map((v, j) =>
              [
                1 + (122 * j) / (line.length - 1),
                36 - (34 * (v - lo)) / span,
              ].join(","),
            )
            .join(" ") +
          '"/>',
      )
      .join("") +
    "</svg>"
  );
}
function technicalTools() {
  const rows = Object.values(L.stocks).map((r) => ({
    ...r,
    sample: r.t,
    bull: trendWord(r.e),
    long: trendWord(r.m),
    above: trendWord(r.a200),
    link: r.t,
  }));
  const cols = {
    ...techCols,
    sample: "6M sample",
    sc: "Legacy Buy Score",
    off: "Off high %",
    r3: "3M %",
    mps: "Mom. pullback",
    mom: "12–1 %",
    rm: "Residual",
    rv: "Rel. volume",
    bull: "8 vs 21",
    ed: "Days",
    long: "50 vs 200",
    md: "Days",
    above: "vs 200d",
    link: "StockCharts",
  };
  const index = new Map(rows.map((r) => [r.t, r]));
  groups([
    [
      "All stocks",
      rows,
      cols,
      "Sampled prices · dashed 50-day average where available",
    ],
    ...D.screens.map((s) => [
      s.name,
      s.tickers.map((t) => index.get(t)).filter(Boolean),
      cols,
      L.descriptions.find((x) => x.name === s.name)?.desc || NA,
    ]),
  ]);
  $("body").insertAdjacentHTML("beforeend", originalGuide(L.params));
}
const fundMeasures = {
  Valuation: {
    mcap: "Cap USD",
    pe: "P/E",
    pb: "P/B",
    ps: "P/S",
    ev_ebitda: "EV/EBITDA",
    fcf_yield: "FCF yield %",
  },
  Profitability: {
    gross_m: "Gross margin %",
    op_m: "Op. margin %",
    net_m: "Net margin %",
    roe: "ROE %",
    roic: "ROIC %",
    cash_conv: "Cash conversion",
  },
  "Balance sheet": {
    netdebt_ebitda: "Net debt/EBITDA",
    int_cov: "Interest cover",
    cur_ratio: "Current ratio",
    debt_eq: "Debt/equity",
  },
  Growth: {
    rev_g1: "Revenue 1y %",
    rev_g3: "Revenue 3y CAGR %",
    eps_g1: "Net income 1y %",
    eps_g3: "Net income 3y CAGR %",
    op_m_chg: "Margin Δ pp",
    share_chg3: "Shares 3y %",
  },
};
function scaleFund(row) {
  const r = { ...row };
  for (const [k, label] of Object.entries(
    Object.assign({}, ...Object.values(fundMeasures)),
  ))
    if (label.endsWith("%") || label.endsWith("pp")) r[k] = rate(r[k]);
  return r;
}
function fundamentalTools() {
  const rows = Object.values(L.funds)
    .sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity))
    .map((r) => ({
      ...scaleFund(r),
      warnings: [...list(r.flags),r.review].filter(Boolean).join(" · ") || "None reported",
    }));
  const lead = {
    t: "Ticker",
    name: "Company",
    sector: "Sector",
    period: "Fiscal period",
    mcap: "Cap USD",
  };
  const scores = {
    Overall: "Overall",
    Quality: "Quality",
    Value: "Value",
    Strength: "Strength",
    Growth: "Growth",
  };
  const note =
    (L.funds[Object.keys(L.funds)[0]]?.capBasis?"Recalculated pillars · ":"Original scores · ")+"Screened valuation medians · Fiscal periods vary · Cache " +
    D.fetched +
    " · Filing times unverified";
  groups([
    [
      "Company scores",
      rows,
      {
        ...lead,
        pe: "P/E",
        ...scores,
        rank: "Rank",
        sector_rank: "Sector rank",
        warnings: "Flags",
      },
      note,
    ],
    ...Object.entries(fundMeasures).map(([name, cols]) => [
      name,
      rows,
      { ...lead, ...cols, ...scores },
      note,
    ]),
    [
      "Score coverage",
      rows,
      {
        ...lead,
        Value_cov: "Value",
        Quality_cov: "Quality",
        Strength_cov: "Strength",
        Growth_cov: "Growth",
      },
      "Reported metrics per pillar",
    ],
    [
      "Risk flags",
      rows.filter((r) => r.flags.length),
      { ...lead, warnings: "Flags" },
      note,
    ],
    [
      "Sector medians",
      [...L.sectors, { ...L.market, s: "Market" }].map(scaleFund),
      {
        s: "Sector",
        n: "Stocks",
        pe: "P/E",
        ev_ebitda: "EV/EBITDA",
        fcf_yield: "FCF yield %",
        op_m: "Op. margin %",
        roe: "ROE %",
        rev_g1: "Revenue 1y %",
      },
      note,
    ],
  ]);
  $("body").insertAdjacentHTML(
    "beforeend",
    "<p>Producer weights · " +
      Object.entries(L.weights)
        .map(([k, v]) => esc(k) + " " + fmt(rate(v)) + "%")
        .join(" · ") +
      "</p>",
  );
}
function annualDetails(t) {
  const f = L.funds[t],
    h = f.hist,
    keys = {
      revenue: "Revenue",
      opinc: "Operating income",
      netinc: "Net income",
      eps: "EPS",
      ocf: "Operating cash flow",
      capex: "Capex",
    };
  const dates = [...new Set(Object.values(h).flatMap(Object.keys))].sort();
  const peak = Math.max(1, ...Object.values(h.revenue).filter(num));
  const med = L.sectors.find((s) => s.s === f.sector);
  return (
    '<details class="guide"><summary>' +
    esc(t) +
    " · Annual filings, revenue trend and sector comparisons</summary><p>" +
    sparkline(L.stocks[t]) +
    " Sampled quotes · dashed 50-day average where available · " +
    chartLink(t) +
    '</p><p>Annual periods from the current issuer lookup. Reported USD, EPS per share. Filing dates and historical ticker continuity unverified. <a target="_blank" rel="noopener noreferrer" href="https://www.sec.gov/edgar/search/#/q=' +
    encodeURIComponent(f.name) +
    '">Search EDGAR ↗</a></p>' +
    (dates.length
      ? '<div class="scroll" tabindex="0"><table><caption>Annual period ends</caption><thead><tr><th>Period</th>' +
        Object.values(keys)
          .map((k) => "<th>" + k + "</th>")
          .join("") +
        "</tr></thead><tbody>" +
        dates
          .map(
            (day) =>
              "<tr><th>" +
              esc(day) +
              "</th>" +
              Object.keys(keys)
                .map(
                  (k) =>
                    "<td>" +
                    fmt(h[k][day]) +
                    (k === "revenue" && num(h[k][day])
                      ? '<div class="meter"><div style="width:' +
                        Math.max(0, (h[k][day] / peak) * 100) +
                        '%"></div></div>'
                      : "") +
                    "</td>",
                )
                .join("") +
              "</tr>",
          )
          .join("") +
        "</tbody></table></div>"
      : NA) +
    "<p>Company / sector median</p>" +
    Object.entries(Object.assign({}, ...Object.values(fundMeasures)))
      .map(
        ([k, label]) =>
          "<p>" +
          esc(label) +
          " · " +
          fmt(scaleFund(f)[k]) +
          (med && k in med ? " / " + fmt(scaleFund(med)[k]) : "") +
          "</p>",
      )
      .join("") +
    "</details>"
  );
}
function etfTools() {
  const rows = L.etfs.map((r) => ({
    ...r,
    sample: r.t,
    above: trendWord(r.a200),
    cross: trendWord(r.m),
    month: trendWord(r.ten),
    link: r.t,
  }));
  const cols = {
    t: "ETF",
    n: "Name",
    sample: "6M sample",
    c: "Close",
    r1: "1M %",
    r3: "3M %",
    r12: "12M %",
    rk: "Sector rank",
    sc: "ETF score %",
    above: "vs 200d",
    cross: "50 vs 200",
    month: "vs 10M",
    link: "StockCharts",
  };
  return ["All ETFs", "Asset class", "Sector"].map((name, i) => [
    i === 2 ? "Sector trends" : name,
    rows.filter((r) => !i || r.g === name),
    cols,
    "10-month trend uses month-end closes. Sampled prices, unverified adjustments.",
  ]);
}
function rotationSummary() {
  return (
    '<article class="panel"><h2>Month-end rotation · ' +
    esc(L.rotation.month) +
    "</h2><p>" +
    list(L.rotation.picks)
      .map(
        (p) =>
          esc(p.t) +
          " · " +
          esc(p.n) +
          " " +
          pct(p.sc) +
          " · " +
          trendWord(p.ten) +
          " 10M",
      )
      .join("　") +
    "</p><p>" +
    L.etfs.filter((r) => r.ten).length +
    " of " +
    L.etfs.length +
    " ETFs above the 10-month average. Current ranks may differ from month-end selections.</p></article>"
  );
}
function watchTools() {
  const rows = L.lists;
  const market = L.regime;
  const meta = L.insider;
  $("body").innerHTML =
    '<a class="eqJump" href="#insiders">Explore Insider Intelligence →</a><article class="panel"><h2>Published research lists</h2><p>SPY · ' +
    esc(market.asof) +
    " · " +
    trendWord(market.a200) +
    " 200-day · " +
    trendWord(market.ten) +
    " 10-month · 12M " +
    pct(market.r12) +
    "</p>" +
    "<p>Watch · Quality ≥60, Stage 2 or established uptrend, at most one flag, no loss flag. Risk · Quality below 40 in Stage 4. Separate producer scores. Reconstructed watch entries remain under Top Opportunities.</p>" +
    "<p>" +
    stamp(7) +
    " · " +
    esc(L.rule) +
    " · " +
    fmt(meta.window) +
    " days · Minimum reported USD " +
    fmt(meta.min_value) +
    " · Published purchase screen. SEC filings include other transaction types.</p>" +
    (D.evidence ? '<details><summary>SEC Form 4 purchase details</summary>'+L.lists.sugg.map(x=>filingCard(x.t,true)).join("")+'</details>' : "") +
    '<div class="tools"><label>List <select id="listName">' +
    ["watch", "risk", "sugg"]
      .map(
        (k, i) =>
          '<option value="' +
          k +
          '">' +
          ["Watchlist", "Risk list", "Insider buying"][i] +
          " · " +
          (k === "sugg" && !D.insider.complete
            ? NA
            : rows[k].length + " of " + esc(L.controls[k])) +
          "</option>",
      )
      .join("") +
    "</select></label>" +
    '<label>Sector <select id="listSector"><option value="">All sectors</option>' +
    [
      ...new Set(
        Object.values(rows)
          .flat()
          .map((r) => r.sector),
      ),
    ]
      .sort()
      .map((s) => "<option>" + esc(s) + "</option>")
      .join("") +
    '</select></label><input type="search" id="findList" aria-label="Find company" placeholder="Company or ticker"></div><p id="matches" role="status"></p></article><div class="models" id="listCards"></div>';
  function draw() {
    const key = $("listName").value,
      sector = $("listSector").value,
      q = $("findList").value.toLowerCase();
    const found = rows[key].filter(
      (r) =>
        (!sector || sector === r.sector) &&
        (r.t + " " + r.name).toLowerCase().includes(q),
    );
    $("matches").textContent =
      key === "sugg" && !D.insider.complete
        ? "Insider update unavailable"
        : found.length +
          " shown · " +
          (rows[key].length < L.controls[key]
            ? "Partial export"
            : "Published list");
    $("listCards").innerHTML = found
      .map(
        (r) =>
          '<article class="panel"><h2><a href="' +
          symbolRoute(r.t) +
          '">' +
          esc(r.t) +
          " · " +
          esc(r.name) +
          "</a></h2>" +
          "<p>" +
          esc(r.sector) +
          " · " +
          money(r.close) +
          " · " +
          esc(r.stage) +
          (r.score != null ? " · List score " + fmt(r.score) : "") +
          "</p>" +
          sparkline(L.stocks[r.t]) +
          " " +
          chartLink(r.t) +
          "<p>RSI " +
          fmt(r.rsi) +
          " · Off high " +
          pct(r.off) +
          " · P/E " +
          fmt(r.pe) +
          " · Residual percentile " +
          fmt(r.rmp) +
          "</p>" +
          "<p>Quality " +
          fmt(r.Q) +
          " · Strength " +
          fmt(r.S) +
          " · Growth " +
          fmt(r.G) +
          " · Value " +
          fmt(r.V) +
          "</p>" +
          "<p>" +
          list(r.reasons || r.good)
            .map(esc)
            .join(" · ") +
          "</p>" +
          (list(r.cautions).length
            ? '<p class="warning">' + r.cautions.map(esc).join(" · ") + "</p>"
            : "") +
          (key === "sugg"
            ? "<p>" +
              fmt(r.insiders) +
              " insiders · USD " +
              fmt(r.total) +
              " · Last filed " +
              esc(r.last_filed) +
              "</p>" +
              list(r.buys)
                .map(
                  (b) =>
                    "<p>" +
                    esc(b.date) +
                    " · " +
                    esc(b.owner) +
                    " · " +
                    esc(b.title) +
                    " · USD " +
                    fmt(b.value) +
                    " at " +
                    money(b.price) +
                    "</p>",
                )
                .join("") +
              (Number.isInteger(r.cik)
                ? '<a href="https://www.sec.gov/edgar/browse/?CIK=' +
                  r.cik +
                  '" rel="noopener noreferrer" target="_blank">SEC filings ↗</a>'
                : "")
            : "") +
          "</article>",
      )
      .join("");
  }
  $("listName").onchange =
    $("listSector").onchange =
    $("findList").oninput =
      draw;
  draw();
}

function originalPages(i) {
  const pages = {
    1: "index",
    2: "index",
    3: "fundamentals",
    4: "index",
    7: "watchlist",
    8: "weekly",
    9: "watchlist",
  };
  if (!pages[i]) return;
  const extra =
    i === 7
      ? "<p>Original tracker windows · 63 and 126 sessions. RSP is the equal-weight benchmark and SPY the market reference. In-progress returns and incomplete baskets are withheld.</p>"
      : "";
  $("body").insertAdjacentHTML(
    "beforeend",
    extra +
      '<p class="muted"><a href="https://717williamc.github.io/sp500-dashboard/' +
      pages[i] +
      '.html" target="_blank" rel="noopener noreferrer">Open original producer page ↗</a> · May reflect a different date. Legacy retrospective results are unvalidated, with potential gaps and survivorship bias.</p>',
  );
}

// Producer rank stays fixed when a sector or minimum score is selected.
function candidateCards(rows) {
  const published = new Map(rows.map((r) => [r.t, r]));
  return (
    '<details class="guide"><summary>Original Buy Candidates · Published order</summary><p>Sampled prices and 50-day average where available. Percentiles are the two legacy components.</p><div class="models">' +
    publishedOrder
      .map((t, i) => {
        const r = published.get(t);
        if (!r) return "";
        return (
          '<article class="panel"><h2>#' +
          (i + 1) +
          ' <a href="' +
          symbolRoute(t) +
          '">' +
          esc(t) +
          "</a> · " +
          fmt(r.sc) +
          "</h2><p>" +
          esc(r.n) +
          " · " +
          esc(r.s) +
          "</p>" +
          sparkline(L.stocks[t]) +
          meter("Momentum", r.mp) +
          meter("Pullback", r.pp) +
          "<p>12–1 " +
          pct(r.mom) +
          " · RSI " +
          fmt(r.rsi) +
          " · Off high " +
          pct(r.off) +
          "</p>" +
          chartLink(t) +
          "</article>"
        );
      })
      .join("") +
    "</div></details>"
  );
}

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
function filingCard(t, purchases=false) {
  const r=D.evidence?.[t];
  if(!r)return "";
  const link=(f,label)=>f.link.startsWith("https://www.sec.gov/Archives/edgar/data/") ? '<a target="_blank" rel="noopener noreferrer" href="'+esc(f.link)+'">'+esc(label)+'</a>' : "";
  const staff=r.buys.map(b=>'<p>'+link(b,b.date+" · "+b.owner)+" · "+money(b.value)+" · filed "+esc(b.filed)+"</p>").join("");
  const forms=r.forms.map(f=>'<p>'+link(f,"Form "+f.form+" · "+f.accepted)+'</p>').join("");
  const report=r.latest;
  const figures=Object.entries(r.financial).map(([period,f])=>'<p>'+esc(f.basis || 'Yahoo')+' '+esc(period)+' · '+esc(f.end)+' · Net income '+money(f.NetIncome)+(f.basis?' · Revenue '+money(f.Revenue):' · Operating revenue '+money(f.OperatingRevenue))+'</p>').join("");
  return '<article class="panel"><h2>'+esc(t)+' · SEC filings</h2>'+
    (report?'<p>'+link(report,report.form+" · "+report.end)+" · Accepted "+esc(report.accepted)+" · Latest report only</p>":"<p>Latest periodic filing unavailable</p>")+
    (figures?figures+'<p>Supplemental USD figures. Provider periods may differ from SEC periods. Excluded from strategy scores.</p>':"")+
    (purchases?(staff||"<p>Transaction detail unavailable</p>"):"")+
    (forms?'<details><summary>Form 4 filings · 60 days · includes sales and awards</summary>'+forms+'</details>':'<p>No linked Form 4 records. This does not establish zero transactions.</p>')+'</article>';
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
        "Data checks": esc(f.review||"See source status"),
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
 ${names.map(companyReading).join("")}
 ${second ? `<div class="signals companies">${names.map((t) => `<div><a href="${symbolRoute(t)}">${esc(t)} · ${esc(title(t))}</a><strong>${money(technical.get(t)?.c)} &nbsp; ${change(technical.get(t)?.chg)}</strong></div>`).join("")}</div>` : ""}
 <p>Current ticker lookup only. Historical identity and filing availability unverified. Source dates have no intraday timestamps.</p>
 ${second ? comparison(names) : ""}
 <p>Current ticker history · Historical share-class identity unverified.</p>
 ${names.map(t=>filingCard(t)).join('')}${names.map(annualDetails).join('')}${modelProfile(names)}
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

{
  const { current, history, archived } = D.monitor;
  const state = archived ? "Archived view" : "Research snapshot";
  const entries = [current, ...history].map((r, i) => {
    const title = esc(r.asof) + " · " + esc(r.method.version);
    const link = i
      ? '<a href="' +
        (archived ? "../" : "versions/") +
        r.id +
        '/index.html">' +
        title +
        "</a>"
      : "<b>" + title + "</b>";
    return (
      "<article><p>" +
      link +
      " · " +
      esc(r.created) +
      "</p><p>" +
      esc(r.method.policy) +
      "</p><p>Changed exports · " +
      esc(
        r.changed.join(", ") ||
          (i === history.length ? "First import" : "None"),
      ) +
      "</p><details><summary>Coverage, model weights and source hashes</summary><pre>" +
      esc(
        JSON.stringify(
          {
            sources: r.sources,
            publication: r.publication,
            refreshDeadlineUTC: r.deadline,
            originals: r.inputs,
            eligible: r.eligible,
            factors: r.coverage,
            method: r.method,
          },
          null,
          2,
        ),
      ) +
      "</pre></details></article>"
    );
  });
  $("archive").innerHTML = entries.join("");
  $("versions").querySelector("summary").textContent =
    state + " · " + current.asof + " · Snapshot history & methodology";
  if (archived) {
    D.monitor.alerts.unshift("Archived comparison only");
    refreshHealth();
  }
}
if (D.monitor.fallback) {
  $("versions").querySelector("summary").textContent =
    "Recovery view · Snapshot history & methodology";
  $("health").classList.add("recovery");
}
if (D.movement) {
  const m = D.movement;
  $("archive").insertAdjacentHTML("afterbegin",
    '<h3>Top 25 changes · '+esc(m.start)+' → '+esc(m.end)+'</h3>'+
    '<p>Ranks within each list. Weighted percentile point changes, rounded. A dash means unavailable. Descriptive only.</p>'+
    Object.entries(m.models).map(([model, rows]) =>
      '<details><summary>'+esc(model)+'</summary><pre>'+rows.map(r =>
        esc(r.ticker)+' · '+(r.prior ?? 'Entry')+' → '+(r.current ?? 'Exit')+' · '+
        Object.entries(r.contributions).map(([k,v])=>esc(k)+' '+(v ?? '—')).join(' / ')
      ).join('\n')+'</pre></details>').join(''));
}
function checkDeadline() {
  if (pastDeadline() && !D.monitor.fallback) {
    D.monitor.alerts.unshift("STALE · Refresh overdue · Last snapshot "+D.technical);
    $("health").classList.add("recovery");
    refreshHealth();
    return true;
  }
  return false;
}
if (!checkDeadline()) {
  const timer = setInterval(() => { if (checkDeadline()) clearInterval(timer); }, 60000);
}

// Quant Lab module
// Private review view. Optional aggregate bundle is supplied only at build time.
function quantLab(){
  const mount=$("body"), raw=document.getElementById("lab-aggregate");
  const studies=raw?JSON.parse(raw.textContent):[];
  let data=studies[0];
  const options=(values)=>values.map(x=>`<option>${esc(x)}</option>`).join("");
  const pct=x=>Number.isFinite(x)?(100*x).toFixed(2)+"%":"Unavailable";
  const pp=x=>Number.isFinite(x)?(x>=0?"+":"")+(100*x).toFixed(2)+" pp":"Unavailable";
  const value=x=>Number.isFinite(x)?x.toFixed(2):"Unavailable";
  function grid(labels,rows){
    return '<div class="scroll" tabindex="0"><table><thead><tr>'+labels.map(k=>'<th scope="col">'+esc(k)+'</th>').join("")+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(x=>'<td>'+esc(x)+'</td>').join("")+'</tr>').join("")+'</tbody></table></div>';
  }
  mount.innerHTML=`<article class="panel"><label>Research view &nbsp;<select id="labMode">${options(["Preliminary history","Prospective tracking","Synthetic accounting",...(data?.results[0].detail?["Matched analysis"]:[])])}</select></label></article><div id="labArea"></div>`;
  const area=$("labArea");
  function analysis(){
    const label=r=>r.model+" · "+r.period+" · "+r.size;
    const fine=x=>(100*x).toFixed(3)+" pp";
    const prob=x=>x.toFixed(3);
    const wins=data.results.map((r,i)=>i).filter(i=>data.results[i].stats[10].excess.EW>0);
    area.innerHTML=`<p class="warning"><b>Exploratory only · 2010 to March 2020</b> · Later survivors and sector labels, uncertain corporate actions and ticker continuity. The five positive spreads were selected after observing the results. No independent holdout.</p>
    <article class="panel"><h2>What survived costs?</h2>
    <p>Equal-weight portfolios versus the same strategy’s eligible universe, rebalanced on the same dates without benchmark fees. Positive means a higher compound annual return. All returns below use 10 bp per side unless specified.</p>
    <label>Sample <select id="deepSample">${options(["434 · Discontinuities excluded","441 · Original diagnostic"])}</select></label>
    <p><b>Five positive spreads in each sample. None statistically significant.</b> At 25 bp only the quarterly 10-stock Residual Momentum portfolio stays ahead. The benchmark contains later survivors too. The control helps isolate selection within that sample but cannot establish historical investability.</p>
    <div id="deepWins"></div><p>Intervals test the annualized return gap, not the Sharpe ratio. The 95% intervals are pointwise. Two-sided p-values use paired daily log returns, a 63-session Newey–West estimate and a delta approximation. Holm correction covers all 18 portfolios within each sample and fee. It cannot repair data bias or selection across samples.</p>
    <details><summary>25 bp results and sampling sensitivity</summary><div id="deepFees"></div></details>
    <details><summary>Can the history extend beyond March 2020?</summary><p>Stock-only files reach 14 Dec 2026. They lack matching benchmark paths, documented adjustments and historical membership. A newer SPY file ends 5 Feb 2025 but its RSP file is empty. Direct price probes were rate limited. Usage rights and action histories still need reconciliation before extending the matched study. No series were spliced.</p></details>
    <p><a href="./diagnostics.csv" download>Download all 36 comparisons</a> · <a href="./analysis.md" download>Read methods and data assessment</a></p></article>
    <article class="panel"><h2>Explore a portfolio</h2><label>Configuration <select style="max-width:100%" id="deepChoice">${options(data.results.map(label))}</select></label>
    <div id="deepBody"></div></article>`;
    const sample=$("deepSample"),choice=$("deepChoice");
    sample.selectedIndex=studies.indexOf(data);
    choice.selectedIndex=wins[0];
    function show(){
      const doc=studies[sample.selectedIndex],rows=doc.results;
      $("deepWins").innerHTML=grid(["Positive at 10 bp","Net CAGR","Eligible","Excess","Sharpe","Max drawdown","95% interval (pp)","p","Holm p"],wins.map(i=>{
        const r=rows[i],s=r.stats[10],t=r.detail.test;
        return [label(r),pct(s.cagr),pct(r.benchmarks.EW.cagr),pp(s.excess.EW),value(s.sharpe),pct(s.max_drawdown),value(100*t.low)+" to "+value(100*t.high),prob(t.p),prob(t.holm)];
      }));
      $("deepFees").innerHTML=grid(["Configuration","434 at 10","441 at 10","434 at 25","441 at 25","Selected 25 bp p","Holm p"],wins.map(i=>[label(rows[i]),...[10,25].flatMap(c=>studies.map(d=>fine(d.results[i].stats[c].excess.EW))),prob(rows[i].test25.p),prob(rows[i].test25.holm)]));
      const idx=choice.selectedIndex,r=rows[idx],d=r.detail,s=r.stats[10];
      const max=Math.max(...d.line.flatMap(p=>p.slice(1)),1);
      function curve(k,color){
        const points=[[0,166-150/max],...d.line.map((p,i)=>[(i+1)*600/d.line.length,166-150*p[k]/max])];
        return `<polyline fill="none" stroke="${color}" stroke-width="2.5" stroke-dasharray="${k===2?'6 3':'none'}" points="${points.map(x=>x.join(',')).join(' ')}"/>`;
      }
      const detailTable=arr=>grid(["Window","Days","Net return","EW return","Return gap","Annual log contribution"],arr.map(([k,n,a,b,v])=>[k,n,pct(a),pct(b),pp(a-b),pp(v)]));
      const bar=(v,scale)=>`<div style="height:10px;background:#ecf1f4;position:relative"><div style="position:absolute;left:${v<0?50-48*Math.abs(v)/scale:50}%;height:100%;background:${v<0?'#ac4932':'#047665'};width:${48*Math.abs(v)/scale}%"></div></div>`;
      const scale=Math.max(...d.annual.map(x=>Math.abs(x[2]-x[3])),.001);
      const outcome=d.line.at(-1);
      $("deepBody").innerHTML=`<h3>Growth of $1 · month-end marks</h3>
      <p>Solid teal · portfolio $${value(outcome[1])} &nbsp; Dashed gray · eligible $${value(outcome[2])}</p>
      <svg style="width:100%;max-width:850px;display:block" viewBox="-4 0 610 194" role="img" aria-label="Monthly growth of one dollar. Portfolio ends at ${value(outcome[1])}, matched universe at ${value(outcome[2])}."><path d="M0 166H600M0 ${166-150/max}H600" stroke="#cad6de"/>${curve(2,"#526580")}${curve(1,"#047665")}<g font-size="12" fill="#536479"><text y="186">Jan 2010</text><text x="292" y="186">2015</text><text x="540" y="186">Mar 2020</text></g></svg>
      <p>Matched benchmark Sharpe ${value(r.benchmarks.EW.sharpe)}, drawdown ${pct(r.benchmarks.EW.max_drawdown)}. Unadjusted p at 21 / 63 / 126 lags · ${[d.p21,d.test.p,d.p126].map(prob).join(" / ")}.</p>
      <h3>Size and cost sensitivity</h3>${grid(["Holdings","434 excess","441 excess","Gross gap","10 bp gap","25 bp gap","50 bp gap","Annual turnover","Sharpe","Drawdown"],rows.map((v,i)=>[v,i]).filter(([v])=>v.model===r.model&&v.period===r.period).map(([v,i])=>[v.size,...studies.map(z=>pp(z.results[i].stats[10].excess.EW)),...[0,10,25,50].map(c=>fine(v.stats[c].excess.EW)),pct(v.stats[10].annual_turnover),value(v.stats[10].sharpe),pct(v.stats[10].max_drawdown)]))}
      <p>Two-sided annual turnover includes entry. A full replacement trades about 200% of capital. The cost scenarios charge purchases and sales separately.</p>
      <h3>When did the portfolio lead?</h3>${detailTable(d.blocks)}
      <p>Calendar return gap vs eligible universe · percentage points, left of center means a shortfall.</p>
      ${d.annual.map(([yr,n,a,b])=>`<div style="display:grid;grid-template-columns:78px 1fr 86px;align-items:center;margin:6px 0"><span>${yr}</span>${bar(a-b,scale)}<b style="text-align:right">${pp(a-b)}</b></div>`).join("")}
      <details><summary>Annual returns</summary>${detailTable(d.annual)}</details>
      <h3>Market environments</h3>${detailTable(d.regimes)}
      <p>Each row compounds only days with that prior-close condition. Trend uses SPY’s 200-session mean. Volatility uses 21 daily returns annualized. Each pair partitions all days. The pairs overlap each other. Annual log contributions add within a pair, unlike compounded gaps.</p>
      <h3>Sector concentration</h3><p>Average effective sector count ${value(d.effective)} · calculated daily as one divided by summed squared sector weights. Classifications are retrospective.</p>
      ${grid(["Sector","Mean","Eligible mean","Peak","Active log contribution"],d.sector.map(([name,w,b,p,c])=>[name,pct(w),pct(b),pct(p),pp(c)]))}
      <h3>Dependence on exceptional stocks</h3><p>Largest own-book contributors · ${d.winners.map(esc).join(", ")}. Replace their target weights with zero-yield cash, recalculate trading costs and leave the eligible control intact. These are hindsight stress tests, not alternative signals.</p>
      ${grid(["Scenario","Annual excess vs EW"],[["Original",pp(s.excess.EW)],...[1,3,5].map((n,i)=>["Without top "+n,pp(d.shocks[i])])])}
      <p>Contributions are annual log percentage points. Active includes omitted benchmark names. Fees contribute ${pp(d.fees)} separately. Together these reconcile to annual log relative growth, not the simple CAGR gap.</p>
      <label>Stock contributions <select id="deepSort">${options(["Largest active","Smallest active","Largest portfolio","Smallest portfolio","All by ticker"])}</select></label><div id="deepStocks"></div>`;
      const sort=$("deepSort");
      sort.onchange=()=>{
        const k=sort.selectedIndex,j=k<2?3:2;
        const list=d.stocks.slice().sort((a,b)=>k===4?a[0].localeCompare(b[0]):(k%2?1:-1)*(a[j]-b[j]));
        $("deepStocks").innerHTML=grid(["Stock","Sector","Portfolio","Active"],list.slice(0,k===4?list.length:10).map(([t,sector,a,b])=>[t,sector,pp(a),pp(b)]));
      };
      sort.onchange();
    }
    sample.onchange=choice.onchange=show;
    show();
  }

  function historical(){
    if(!data){area.innerHTML='<article class="panel">No authorized historical results loaded. The private study uses an incomplete survivor sample. No returns are inferred.</article>';return;}
    area.innerHTML=`<p class="warning"><b>Preliminary · survivorship and look-ahead bias</b> · Later constituents and sectors, incomplete historical identities and unverified adjusted prices. These results cannot establish alpha or represent a tradable historical S&amp;P 500 portfolio.</p>
    <article class="panel"><h2>Monthly and quarterly portfolios</h2>
    <label>Price coverage <select id="labQuality">${options(["434 · Discontinuities excluded","441 · Original diagnostic"])}</select></label>
    <p class="note">Seven histories contain one-day ratios above 3× or below ⅓×. The 434-stock sensitivity excludes BE, INVH, IR, TT, TWLO, VRT and VST over the whole window. This retrospective screen adds hindsight. The original diagnostic retains suspect prices. Neither universe represents historical membership.</p>
    <p>First fill 4 Jan 2010 through 31 Mar 2020 · $100,000 initial capital · Equal weights · Next close</p>
    <label>Strategy <select id="labModel">${options(["All strategies",...data.models])}</select></label>
    <label>Benchmark <select id="labRef">${options(["SPY","RSP","Eligible equal weight"])}</select></label>
    <label>Cost per side <select id="labFee">${options(["0 bp · Gross","10 bp","25 bp","50 bp"])}</select></label>
    <p id="labAnswer" role="status"></p><div id="labTable"></div>
    <p class="note">Annualized compound returns, volatility and two-sided turnover. Excess is the difference in compound annual returns in percentage points. Benchmark costs are zero. Scroll sideways for risk and trading details.</p></article>
    <article class="panel"><h2>Benchmark and cost sensitivity</h2><p><a download href="./comparison.csv">Download both studies (CSV)</a> · <a download href="./methodology.md">Research protocol</a></p><div id="labSensitivity"></div></article>
    <article class="panel"><h2>Coverage and missing signals</h2>
    <p>${data.matched} of 503 later stocks remain after screening the ${esc(data.universe)} universe. 43 absent ticker files and 19 name mismatches were excluded. Historical constituents and delisted companies are missing. Company and share-class continuity is unverified.</p>
    <div id="labCoverage"></div><details><summary>Eligible counts at every month-end</summary><div id="labDates"></div></details></article>
    <article class="panel"><h2>How to read this study</h2>
    <p>SPY tracks the cap-weighted S&amp;P 500. RSP tracks its equal-weight counterpart. The third comparison holds every scorable stock for that strategy on the same rebalance dates. This helps separate selection from the advantage of starting with later survivors. It cannot remove that bias.</p>
    <p>Signals use the existing sampled-v1 factors, gates and weights. Prices are sampled every other session through the preceding day. Flat adjacent samples invalidate the path. Missing SPY paths can disable both residual-based strategies. A decision with fewer than 50 eligible stocks leaves all sizes and their corresponding benchmark holdings unchanged. Missing held marks or cancelled orders block reporting.</p>
    <p>Quarterly decisions use March, June, September and December ends. Orders fill at the next session close. Shares drift until rebalancing. Costs apply to purchases and sales, including first entry, with no terminal liquidation. Zero cash rate, 252 sessions per year, no taxes, market impact or liquidity limits. Sharpe uses arithmetic daily returns and zero risk-free rate. Maximum drawdown measures the worst fall from a prior NAV peak.</p>
    <p>Source · Jackson Crow v2 adjusted closes and volume. Distributions and splits are implicit and unverified. No separate dividend credits. The last full month available is March 2020. Other models require dated fundamentals. No optimized weights, independent holdout or significance claim. Multiple comparisons share stocks and periods.</p>
    <a href="#learn/part/6">Factor methodology and limitations →</a></article>`;
    $("labQuality").selectedIndex=studies.indexOf(data);
    $("labQuality").onchange=()=>{
      const fields=["labFee","labRef","labModel"];
      const choices=fields.map(id=>$(id).selectedIndex);
      data=studies[$("labQuality").selectedIndex];
      historical();
      fields.forEach((id,i)=>$(id).selectedIndex=choices[i]);
      $("labFee").onchange();
    };
    $("labFee").selectedIndex=1;
    const dates=Object.entries(data.coverage);
    $("labDates").innerHTML=grid(["Decision",...data.models],dates.map(([d,r])=>[d,...data.models.map(m=>r[m])]));
    $("labCoverage").innerHTML=grid(["Model","Eligible range","Monthly orders","Quarterly orders"],data.models.map(m=>{
      const counts=dates.map(([,r])=>r[m]);
      return [m,Math.min(...counts)+"–"+Math.max(...counts),...["Monthly","Quarterly"].map((p,i)=>data.results.find(r=>r.model===m&&r.period===p).orders+(i?" / 41":" / 123"))];
    }));
    function draw(){
      const fee=parseInt($("labFee").value),ref=["SPY","RSP","EW"][$("labRef").selectedIndex];
      const rows=data.results.filter(r=>!$("labModel").selectedIndex||r.model===$("labModel").value);
      const complete=rows.filter(r=>Number.isFinite(r.stats[fee]?.excess[ref]));
      $("labAnswer").textContent=complete.filter(r=>r.stats[fee].excess[ref]>0).length+" of "+complete.length+" complete configurations exceeded "+$("labRef").value+" at "+fee+" bp per side. These are related trials, not independent wins.";
      $("labTable").innerHTML=grid(["Strategy","Rebalance","Top","Gross CAGR",fee?"Net CAGR":"CAGR","Benchmark","Excess","Volatility","Sharpe","Max drawdown","Turnover","Orders"],rows.map(r=>{
        const s=r.stats[fee],b=r.benchmarks[ref];
        return [r.model,r.period,r.size,pct(r.stats[0].cagr),pct(s.cagr),pct(b.cagr),pp(s.excess[ref]),pct(s.volatility),value(s.sharpe),pct(s.max_drawdown),pct(s.annual_turnover),r.orders];
      }));
      $("labSensitivity").innerHTML=grid(["Strategy","Rebalance","Top",...data.costs.map(c=>c+" bp excess"),"Benchmark volatility","Benchmark Sharpe","Benchmark drawdown"],rows.map(r=>{
        const b=r.benchmarks[ref];
        return [r.model,r.period,r.size,...data.costs.map(c=>pp(r.stats[c].excess[ref])),pct(b.volatility),value(b.sharpe),pct(b.max_drawdown)];
      }));
    }
    for(const key of ["labModel","labRef","labFee"])$(key).onchange=draw;
    draw();
  }
  $("labMode").onchange=()=>{
    if($("labMode").selectedIndex===3)return analysis();
    if(!$("labMode").selectedIndex)return historical();
    if($("labMode").selectedIndex===1){
      area.innerHTML=`<article class="panel"><h2>Recording off · No prospective returns</h2><p>Current descriptive coverage only. The daily website archive is not a record of predictions.</p>
      ${grid(["Strategy","Current eligible","Verified cohorts"],Object.keys(report?.weights||{}).map(m=>[m,report.eligible[m],0]))}
      <p>All eight rankings × 3 sizes × 4 horizons = 96 planned event cells per close. No records created. Missing or disputed outcomes stay unresolved.</p><p>Proposed daily close capture before the next open. Keep the original bytes, all rankings, exclusions, timestamps, model version and input hashes. Entry at next close. Check 21, 63, 126 and 252 sessions later against SPY, RSP and the contemporaneous eligible universe. These are overlapping events, not portfolio returns.</p>
      <p>Requires owner authorization, immutable independent backups, publication verification, security identities and reconciled total returns including settlements. No backfill.</p></article>`;
    }else{
      area.innerHTML='<article class="panel"><h2>Synthetic accounting · invented prices</h2><p>A signal at $10 fills the next close at $20. The ending mark is $21. The move before execution earns nothing.</p><label>Fee in basis points <select id="labDemo">'+options([0,10,25,50])+'</select></label><p id="labDemoResult"></p><p>One purchase, fractional shares, no exit trade. This illustrates execution mechanics only.</p></article>';
      $("labDemo").onchange=()=>$("labDemoResult").textContent="From $100,000 · gross $105,000 · net $"+(105000/(1+Number($("labDemo").value)/10000)).toFixed(2);
      $("labDemo").onchange();
    }
  };
  if(data?.results[0].detail){
    $("labMode").selectedIndex=3;
    analysis();
  }else historical();
}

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
["lab","Quant Lab","Can I test a strategy here?","Explore preliminary comparisons and check coverage before interpreting a return. The descriptive dashboard does not establish benchmark outperformance."],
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
 ${readerGuide()}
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
 <p><b>Testing limits.</b> Model overlap, incomplete histories, missing delistings and changes in index membership can distort comparisons. Today’s companies may exclude past failures. A retrospective signal average ignores portfolio constraints and trading costs. <a href="#lab">Formal validation remains restricted</a> until stronger evidence supports historical and prospective evaluation.</p>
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
 if(kind==="path") el=$("readingPath");
 else if(kind==="strategy"&&names[i]){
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

// Equity research extension
;(()=>{
// Pure numerical functions. Never coerce null into a measured zero.
const valid = Number.isFinite,
  clean = (a) => a.filter(valid),
  sum = (a) => a.reduce((x, y) => x + y, 0);
function mean(a) {
  a = clean(a);
  return a.length ? sum(a) / a.length : null;
}
function sd(a) {
  a = clean(a);
  let m = mean(a);
  return a.length > 1
    ? Math.sqrt(sum(a.map((x) => (x - m) ** 2)) / (a.length - 1))
    : null;
}
function q(a, p = 0.5) {
  a = clean(a).sort((x, y) => x - y);
  if (!a.length) return null;
  let i = p * (a.length - 1),
    j = Math.floor(i);
  return a[j] + (a[Math.ceil(i)] - a[j]) * (i - j);
}
function stats(a, x, min = 10) {
  a = clean(a);
  let n = a.length,
    med = q(a),
    lo = q(a, 0.25),
    hi = q(a, 0.75),
    mad = q(a.map((v) => Math.abs(v - med)));
  if (!valid(x) || n < min) return { n, med, lo, hi };
  return {
    n,
    med,
    lo,
    hi,
    gap: x - med,
    z: mad > 1e-10 ? (x - med) / (1.4826 * mad) : null,
    p:
      (100 *
        (a.filter((v) => v < x).length +
          (a.filter((v) => v === x).length - 1) / 2)) /
      (n - 1),
  };
}
const band = (x) =>
  !valid(x) || x <= 0
    ? "Unknown"
    : ["Small", "Mid", "Lower large", "Upper large", "Mega"][
        [2, 10, 50, 200].filter((b) => x >= b * 1e9).length
      ];
const growth = (a, b) =>
  valid(a) && valid(b) && b > 0 ? 100 * (a / b - 1) : null;
function annual(h = {}) {
  return Object.keys(h.revenue || {})
    .sort()
    .map((d) => {
      let o = h.ocf?.[d],
        c = h.capex?.[d],
        sales = h.revenue[d],
        fcf = valid(o) && valid(c) && c >= 0 ? o - c : null;
      return {
        d,
        sales,
        op: h.opinc?.[d],
        net: h.netinc?.[d],
        eps: h.eps?.[d],
        o,
        c,
        fcf,
        fcfm: valid(fcf) && sales > 0 ? (100 * fcf) / sales : null,
        intensity: c >= 0 && valid(c) && sales > 0 ? (100 * c) / sales : null,
      };
    });
}
function prior(a, k) {
  let x = a.at(-1),
    y = a.at(-2);
  return x &&
    y &&
    Math.abs((Date.parse(x.d) - Date.parse(y.d)) / 86400000 - 365) < 45
    ? growth(x[k], y[k])
    : null;
}
function pathValues(r, span, mode, b) {
  let path = (z) =>
    z?.px?.length === 63 ? [...z.px.slice(-Math.ceil(span / 2)), z.c] : [];
  let a = path(r),
    ref = path(b),
    ok = (v) => v.length && v.every((x) => valid(x) && x > 0);
  if (!ok(a) || (mode === 2 && !ok(ref))) return [];
  return a.map((v, i) => {
    let u = v / a[0];
    if (mode === 0) return u * 100;
    if (mode === 1) return 100 * (u - 1);
    if (mode === 2) return (u / (ref[i] / ref[0])) * 100;
    if (mode === 3) return (v / Math.max(...a.slice(0, i + 1)) - 1) * 100;
    if (mode === 4)
      return i < 10 || i === a.length - 1
        ? null
        : 100 * sd(a.slice(i - 9, i + 1).map((z, j) => z / a[i - 10 + j] - 1));
    let ma = r.ma?.length === 63 ? r.ma[63 - (a.length - 1) + i] : null;
    return valid(ma) && ma > 0 ? 100 * (v / ma - 1) : null;
  });
}
// Within-sector least squares on a clipped dependent variable.
function adjust(rows, get) {
  let pool = rows.filter((r) => valid(get(r)) && r.cap > 0 && r.s),
    xs = pool.map(get),
    lo = q(xs, 0.01),
    hi = q(xs, 0.99),
    pairs = [];
  for (let s of new Set(pool.map((r) => r.s))) {
    let group = pool.filter((r) => r.s === s);
    if (group.length < 10) continue;
    let x = group.map((r) => Math.log(r.cap)),
      y = group.map((r) => Math.min(hi, Math.max(lo, get(r)))),
      mx = mean(x),
      my = mean(y);
    group.forEach((r, i) => pairs.push([r.t, x[i] - mx, y[i] - my]));
  }
  let den = sum(pairs.map(([, x]) => x * x));
  if (den < 1e-9 || pairs.length < 30) return {};
  let slope = sum(pairs.map(([, x, y]) => x * y)) / den;
  return Object.fromEntries(pairs.map(([t, x, y]) => [t, y - slope * x]));
}
// Session-aligned OHLCV only. Seed EMA with first observation and Wilder with SMA.
function dailySeries(rows, dates) {
  if (!rows?.length || dates.length !== rows.length) return [];
  let state = {},
    obv = 0,
    adl = 0,
    events = {},
    history = [];
  const smooth = (k, x, n, w = false) => {
    if (!valid(x)) return null;
    const s = (state[k] ??= { n: 0, x: 0 });
    ++s.n;
    s.x += (x - s.x) * (w ? 1 / Math.min(n, s.n) : s.n === 1 ? 1 : 2 / (n + 1));
    return s.n >= n ? s.x : null;
  };
  const ratio = (a, b) => (valid(a) && b > 0 ? a / b : null);
  const pct = (a, b) => (ratio(a, b) === null ? null : 100 * (a / b - 1));
  const scale = (a, b) => (valid(a) ? a * b : null);
  const out = [];
  rows.forEach(([o, h, l, c, v], i) => {
    let prev = out.at(-1),
      p = prev?.c,
      d = c - p;
    const windowOf = (key, n, fn = mean) =>
      i + 1 < n ? null : fn(out.slice(-n).map((z) => z[key]));
    let z = { o, h, l, c, v, date: dates[i], ret: p ? c / p - 1 : null };
    out.push(z);
    for (let n of [8, 21]) z["ema" + n] = smooth("e" + n, c, n);
    for (let n of [20, 50, 100, 200]) z["sma" + n] = windowOf("c", n);
    for (let k of ["ema8", "ema21", "sma20", "sma50", "sma100", "sma200"]) {
      z[k + "Gap"] = pct(c, z[k]);
      z[k + "Slope"] = pct(z[k], out[i - 5]?.[k]);
    }
    for (let [k, a, b] of [
      ["fast", "ema8", "ema21"],
      ["slow", "sma50", "sma200"],
    ]) {
      z[k] = pct(z[a], z[b]);
      if (
        valid(prev?.[k]) &&
        valid(z[k]) &&
        ((z[k] > 0 && prev[k] <= 0) || (z[k] < 0 && prev[k] >= 0))
      ) {
        events[k] = { date: z.date, i, c, level: z[b], up: z[k] > 0, k };
        history.push(events[k]);
      }
      z[k + "Event"] = events[k];
    }
    const gain = smooth("g", Math.max(d, 0), 14, true),
      loss = smooth("l", Math.max(-d, 0), 14, true);
    z.rsi = scale(ratio(gain, gain + loss), 100);
    const e12 = smooth("12", c, 12),
      e26 = smooth("26", c, 26);
    z.macd = e26 ? e12 - e26 : null;
    z.signal = smooth("sig", z.macd, 9);
    z.hist = valid(z.signal) ? z.macd - z.signal : null;
    const max = (a) => Math.max(...a),
      min = (a) => Math.min(...a);
    for (let n of [14, 20, 50, 252]) {
      z["high" + n] = windowOf("h", n, max);
      z["low" + n] = windowOf("l", n, min);
      z["res" + n] = prev?.["high" + n];
      z["sup" + n] = prev?.["low" + n];
      z["toHigh" + n] = pct(c, z["res" + n]);
      z["toLow" + n] = pct(c, z["sup" + n]);
    }
    z.stoch = scale(ratio(c - z.low14, z.high14 - z.low14), 100);
    z.stochD = windowOf("stoch", 3, (a) => (a.every(valid) ? mean(a) : null));
    for (let n of [10, 21, 63, 126, 252]) z["roc" + n] = pct(c, out[i - n]?.c);
    z.skip = pct(out[i - 21]?.c, out[i - 252]?.c);
    z.acc = i >= 126 ? z.roc63 - out[i - 63].roc63 : null;
    z.dollar = c * v;
    z.dollars = windowOf("dollar", 50);
    z.avgVol = windowOf("v", 50);
    z.rv = ratio(v, z.avgVol);
    obv += p ? Math.sign(d) * v : 0;
    z.obv = obv;
    z.flow = h > l ? (v * (2 * c - h - l)) / (h - l) : 0;
    adl += z.flow;
    z.adl = adl;
    z.cmf = ratio(windowOf("flow", 20, sum), windowOf("v", 20, sum));
    z.ud = ratio(
      windowOf("v", 20, () =>
        sum(
          out
            .slice(-20)
            .filter((x) => x.ret > 0)
            .map((x) => x.v),
        ),
      ),
      windowOf("v", 20, () =>
        sum(
          out
            .slice(-20)
            .filter((x) => x.ret < 0)
            .map((x) => x.v),
        ),
      ),
    );
    if (i < 20) z.ud = null;
    let tr = p ? Math.max(h - l, Math.abs(h - p), Math.abs(l - p)) : null;
    z.atr = smooth("tr", tr, 14, true);
    z.atrPct = scale(z.atr, 100 / c);
    let up = h - prev?.h,
      dn = prev?.l - l;
    let plus = smooth(
        "plus",
        i ? (up > dn && up > 0 ? up : 0) : null,
        14,
        true,
      ),
      minus = smooth(
        "minus",
        i ? (dn > up && dn > 0 ? dn : 0) : null,
        14,
        true,
      );
    z.plusDI = scale(ratio(plus, z.atr), 100);
    z.minusDI = scale(ratio(minus, z.atr), 100);
    z.adx = smooth(
      "adx",
      scale(ratio(Math.abs(plus - minus), plus + minus), 100),
      14,
      true,
    );
    if (z.sma20) {
      const s = Math.sqrt(
        windowOf("c", 20, (a) => mean(a.map((x) => (x - z.sma20) ** 2))),
      );
      z.upper = z.sma20 + 2 * s;
      z.lower = z.sma20 - 2 * s;
      z.width = (400 * s) / z.sma20;
    }
    for (let n of [20, 63, 252])
      z["vol" + n] =
        i >= n ? windowOf("ret", n, sd) * 100 * Math.sqrt(252) : null;
    z.squeeze = ratio(z.vol20, z.vol63);
    z.down =
      i >= 63
        ? 100 *
          Math.sqrt(
            252 *
              windowOf("ret", 63, (a) =>
                mean(a.map((x) => Math.min(0, x) ** 2)),
              ),
          )
        : null;
    z.dd = i >= 251 ? pct(c, windowOf("c", 252, max)) : null;
    z.trend = !z.sma200
      ? "Unavailable"
      : z.slow > 0
        ? c > z.sma50
          ? z.fast > 0
            ? "Aligned uptrend"
            : "Uptrend · mixed short term"
          : c > z.sma200
            ? "Pullback in uptrend"
            : "Weakening"
        : z.slow < 0
          ? c > z.sma50
            ? "Early recovery"
            : "Downtrend"
          : "Transition";
  });
  const z = out.at(-1);
  z.history = history;
  z.widthRank =
    out.length >= 271
      ? stats(
          out.slice(-252).map((r) => r.width),
          z.width,
        ).p
      : null;
  if (out.length >= 252) {
    let peak = 0;
    z.maxDD = Math.min(
      ...out.slice(-252).map((r) => pct(r.c, (peak = Math.max(peak, r.c)))),
    );
  }
  return out;
}
let tape, review;
function contextData() {
  if (!$("daily-bars")) return false;
  tape ??= JSON.parse($("daily-bars").textContent);
  review ??= JSON.parse($("review-dates").textContent);
  return review.date === D.technical && review.candidate?.date === D.technical;
}
function dailyChart(rs, series) {
  const keys = [
    "v",
    "rsi",
    "macd",
    "hist",
    "stoch",
    "atrPct",
    "width",
    "obv",
    "cmf",
    "adl",
    "adx",
    "vol20",
    "roc21",
  ];
  const horizons = [
    "1 month",
    "3 months",
    "6 months",
    "YTD",
    "1 year",
    "2 years",
    "3 years",
  ];
  const toggles = [
    "ema8",
    "ema21",
    "sma20",
    "sma50",
    "sma100",
    "sma200",
    "Bands",
    "Prior 20 range",
    "52 weeks",
    "Crosses",
  ];
  $("chartTools").innerHTML =
    flex(
      select(
        "chartStock",
        "Focus",
        rs.map((r) => r.t),
      ) +
        select("styleDaily", "View", [
          "Candles",
          "Close",
          "Rebased · 100",
          "Focus / peer · 100",
        ]) +
        select("rangeDaily", "Window", horizons, 1) +
        select("studyDaily", "Study", [
          "Volume",
          "RSI",
          "MACD + signal",
          "Histogram",
          "Stochastic",
          "ATR %",
          "Bandwidth",
          "OBV",
          "CMF",
          "AD line",
          "ADX",
          "Volatility",
          "ROC 21",
        ]) +
        '<button id="bigChart">Expand</button>',
    ) +
    flex(
      toggles
        .map(
          (k, i) =>
            '<label><input type="checkbox" ' +
            ([1, 3, 5, 9].includes(i) ? "checked" : "") +
            ">" +
            k +
            "</label>",
        )
        .join(""),
    ) +
    '<div id="dailyPlot"></div><output id="dailyRead"></output>';
  $("bigChart").onclick = () =>
    $("chartTools")
      .requestFullscreen?.()
      .catch(() => {});
  function render() {
    const focus = +$("chartStock").value,
      mode = +$("styleDaily").value,
      k = keys[+$("studyDaily").value];
    const ending = series[focus].at(-1)?.date;
    const n = [
      21,
      63,
      126,
      series[focus].filter((z) => z.date.slice(0, 4) === ending?.slice(0, 4))
        .length,
      252,
      504,
      756,
    ][+$("rangeDaily").value];
    const single = series[focus].slice(-n),
      selected = series.map((a) =>
        a.at(-1)?.date === ending ? a.slice(-n) : [],
      ),
      dates = single.map((z) => z.date);
    const plot = $("dailyPlot"),
      read = $("dailyRead");
    read.textContent = "";
    if (!n || single.length < n) {
      plot.innerHTML = note(
        "Insufficient contiguous daily history for this window. Try a shorter period or another company.",
      );
      return;
    }
    const on = (i) => $("chartTools").querySelectorAll("input")[i].checked;
    const layers = [],
      add = (name, values, color) => layers.push({ name, values, color });
    if (mode < 2) {
      if (mode)
        add(
          "Close",
          single.map((z) => z.c),
          cols[focus],
        );
      toggles.slice(0, 6).forEach((x, i) => {
        if (on(i))
          add(
            x,
            single.map((z) => z[x]),
            cols[i + 2],
          );
      });
      if (on(6))
        for (let x of ["upper", "lower"])
          add(
            x,
            single.map((z) => z[x]),
            cols[8],
          );
      for (let [i, m] of [
        [7, 20],
        [8, 252],
      ])
        if (on(i))
          for (let x of ["res", "sup"])
            add(
              x + m,
              single.map((z) => z[x + m]),
              cols[i + 1],
            );
    } else
      selected.forEach((a, i) => {
        if (a.length === n && (mode === 2 || i !== focus))
          add(
            mode === 2 ? rs[i].t : rs[focus].t + "/" + rs[i].t,
            a.map((z, j) =>
              mode === 2
                ? (100 * z.c) / a[0].c
                : (((100 * single[j].c) / z.c) * a[0].c) / single[0].c,
            ),
            cols[i],
          );
      });
    const x = (j) => 84 + (788 * j) / (n - 1);
    const scale = (vals, top, bottom) => {
      let a = Math.min(...vals),
        b = Math.max(...vals);
      return (v) => bottom - ((bottom - top) * (v - a)) / (b - a || 1);
    };
    const values = clean(
      layers
        .flatMap((l) => l.values)
        .concat(!mode ? single.flatMap((z) => [z.h, z.l]) : []),
    );
    if (!values.length) {
      plot.innerHTML = note("No aligned peer in this window.");
      return;
    }
    const y = scale(values, 18, 244);
    const line = (v, f, color) =>
      '<path stroke="' +
      color +
      '" stroke-width="1.6" fill="none" d="' +
      v
        .map((u, j) =>
          valid(u) ? (valid(v[j - 1]) ? "L" : "M") + x(j) + "," + f(u) : "",
        )
        .join(" ") +
      '"/>';
    const axis = (vs, f) =>
      [
        Math.min(...vs),
        mean([Math.min(...vs), Math.max(...vs)]),
        Math.max(...vs),
      ]
        .map(
          (v) =>
            txt(
              75,
              f(v) + 4,
              Math.abs(v) > 1e5 ? v.toExponential(1) : fmtN(v),
              "end",
            ) +
            '<path stroke="#dae4eb" d="M80 ' +
            f(v) +
            'H880"/>',
        )
        .join("");
    let body =
      axis(values, y) + layers.map((l) => line(l.values, y, l.color)).join("");
    single.forEach((z, j) => {
      if (!mode)
        body +=
          '<path stroke="' +
          (z.c >= z.o ? cols[0] : "#b34138") +
          '" d="M' +
          x(j) +
          " " +
          y(z.l) +
          "V" +
          y(z.h) +
          '"/><path stroke="' +
          (z.c >= z.o ? cols[0] : "#b34138") +
          '" stroke-width="' +
          Math.max(1, 520 / n) +
          '" d="M' +
          x(j) +
          " " +
          y(z.o) +
          "V" +
          (y(z.c) + 0.1) +
          '"/>';
      if (mode < 2 && on(9))
        for (let kind of ["fast", "slow"]) {
          let e = z[kind + "Event"];
          if (e?.date === z.date)
            body += point(
              x(j),
              y(z.c),
              e.up ? 0 : 5,
              kind + " " + z.date,
              kind === "fast" ? 3 : 6,
            );
        }
    });
    let study = single.map((z) => z[k]),
      signal = single.map((z) => z.signal),
      vals = clean(study.concat(k === "macd" ? signal : []));
    if (vals.length) {
      if (["v", "hist"].includes(k)) vals.push(0);
      let sy = scale(vals, 288, 367);
      body +=
        axis(vals, sy) +
        (k === "v"
          ? study
              .map(
                (v, j) =>
                  '<path stroke="' +
                  cols[focus] +
                  '" stroke-width="' +
                  Math.max(1, 490 / n) +
                  '" d="M' +
                  x(j) +
                  " 367V" +
                  sy(v) +
                  '"/>',
              )
              .join("")
          : line(study, sy, cols[focus])) +
        (k === "macd" ? line(signal, sy, cols[5]) : "");
    } else body += txt(460, 325, "Study unavailable for this history");
    body +=
      txt(83, 268, dates[0], "start") +
      txt(870, 268, ending, "end") +
      '<path id="guideDaily" stroke="#536677" stroke-dasharray="3 4"/>';
    plot.innerHTML =
      note(
        rs[focus].t +
          (ending !== tape.end ? " · Prior session only · " + ending : "") +
          " · " +
          esc($("studyDaily").selectedOptions[0].text) +
          " · " +
          layers
            .map(
              (l) => '<b style="color:' + l.color + '">' + esc(l.name) + "</b>",
            )
            .join(" · ") +
          (mode >= 2
            ? " · Only full windows shown. Overlays apply to single prices."
            : " · Cross markers small 8/21, large 50/200"),
      ) +
      svg(body, "Daily chart with shared date cursor", 906, 390) +
      '<label>Inspect session <input id="scrub" style="width:70%" type="range" min="0" max="' +
      (n - 1) +
      '" value="' +
      (n - 1) +
      '"></label>';
    function inspect(j) {
      let z = single[j];
      $("scrub").value = j;
      $("guideDaily").setAttribute("d", "M" + x(j) + " 10V370");
      read.textContent = [
        z.date,
        rs[focus].t,
        "O " + z.o,
        "H " + z.h,
        "L " + z.l,
        "C " + z.c,
        k + " " + fmtN(z[k]),
        ...layers.map((l) => l.name + " " + fmtN(l.values[j])),
      ].join(" · ");
    }
    const s = plot.querySelector("svg");
    s.onpointermove = (e) => {
      let p = s.getBoundingClientRect();
      inspect(
        Math.max(
          0,
          Math.min(
            n - 1,
            Math.round(
              ((((e.clientX - p.left) * 906) / p.width - 84) * (n - 1)) / 788,
            ),
          ),
        ),
      );
    };
    $("scrub").oninput = (e) => inspect(+e.target.value);
    let peak = 0;
    const dd = Math.min(
      ...single.map((z) => 100 * (z.c / (peak = Math.max(peak, z.c)) - 1)),
    );
    plot.insertAdjacentHTML(
      "beforeend",
      note("Focus · max close drawdown over this window " + pc(dd)),
    );
    inspect(n - 1);
  }
  $("chartTools").onchange = (e) => {
    if (e.target.id !== "scrub") render();
  };
  render();
}
const dailyRow = (r) => review.features[r.t] || {};
function marketPanels(rs) {
  if (!contextData()) return;
  const names = rs.map((r) => r.t),
    rows = rs.map(dailyRow);
  const series = rs.map((r) => {
    const prior = !tape.bars[r.t] && tape.prior?.[r.t];
    const b = (tape.bars[r.t] || prior)?.[1] || [];
    return dailySeries(
      b,
      (prior ? tape.dates.slice(0, -1) : tape.dates).slice(-b.length),
    );
  });
  const dateNote = note(
    "Daily OHLCV · " +
      tape.end +
      (tape.provider
        ? " · Yahoo Finance via yfinance · unadjusted request. Blank final closes use matching regular-session quotes. Recovered high/low ranges use full-session intraday bars where indicated. Other invalid candles are excluded. Prior-session charts are labeled and omitted from current statistics. "
        : " · DarkMatterNet snapshot · provider price basis, adjustments unverified. ") +
      "Dashboard and sampled strategy factors · " +
      D.technical +
      ". Price changes exclude separately paid dividends. No verified daily benchmark or beta.",
  );
  const matrix = (fields) =>
    tbl(
      ["Measure", ...names],
      fields.map(([k, label]) => [label, ...rows.map((z) => fmtN(z[k]))]),
    );
  const nav = [
    "All",
    "Overview",
    "Fundamentals",
    "Valuation",
    "Growth",
    "Financial strength",
    "Technical Analysis",
    "Relative performance",
    "Strategy models",
    "Risk & exposure",
    "Convergence",
    "Sources",
  ];
  const shell = $("eq"),
    prior = [...shell.children];
  prior[0].insertAdjacentHTML(
    "beforeend",
    note(esc(E.version) + " · <a id=swapVersion>Switch model inputs</a>"),
  );
  $("swapVersion").href =
    (review.candidate.version === E.version
      ? "?inputs=original"
      : "?inputs=reviewed") + location.hash;
  prior[0].insertAdjacentHTML(
    "beforeend",
    flex(
      nav
        .map(
          (s, i) =>
            '<button class="dailyTab" aria-pressed="' +
            !i +
            '">' +
            s +
            "</button>",
        )
        .join(""),
    ),
  );
  const buttons = shell.querySelectorAll(".dailyTab");
  function panel(i, title, html) {
    shell.insertAdjacentHTML("beforeend", card(title, html));
    shell.lastElementChild.dataset.tab = i;
  }
  prior.slice(1).forEach((n, i) => (n.dataset.tab = [1, 7, 2, 8][i]));
  const financial = (keys) =>
    tbl(
      ["Measure", ...names],
      keys.map(([k, label]) => [
        label,
        ...rs.map((r) => fmtN(r.v[k] ?? r.f[k])),
      ]),
    );
  panel(
    2,
    "Financial statements · USD billions",
    note(
      "SEC cache · trailing flows can fall back to fiscal-year totals. Flow and balance dates are separate. Per-item period detail unavailable. Enterprise value uses complete SEC debt components or aligned Yahoo total debt where indicated.",
    ) +
      tbl(
        ["Item", ...names],
        [
          ["Trailing anchor", ...rs.map((r) => r.f.period)],
          ...Object.entries({
            revenue: "Revenue",
            gross: "Gross profit",
            opinc: "Operating income",
            netinc: "Net income",
            interest: "Interest expense",
            ocf: "Operating cash flow",
            capex: "Capital spending",
            da: "D&A",
          }).map(([k, l]) => [l, ...rs.map((r) => bn(r.f.statement[k]))]),
          ["Balance date", ...rs.map((r) => r.f.balanceDate)],
          ...Object.entries({
            assets: "Assets",
            equity: "Book equity",
            cash: "Cash",
            curassets: "Current assets",
            curliab: "Current liabilities",
            ltdebt: "Long debt",
            stdebt: "Current debt",
            shortborrow: "Short borrowing",
          }).map(([k, l]) => [l, ...rs.map((r) => bn(r.f.balance[k]))]),
          ["Enterprise value proxy", ...rs.map((r) => bn(r.f.evUSD))],
        ],
      ),
  );
  if (review.yahoo)
    panel(
      2,
      "Annual statements · Yahoo Finance",
      note(
        "USD billions · provider fiscal labels can differ from SEC dates. Operating revenue may differ from consolidated sales. Annual amounts are a separate cross-check. See Sources for trailing ratio inputs.",
      ) +
        tbl(
          ["Item", ...names],
          [
            ["Income period", ...rs.map((x) => x.f.income_stmtEnd)],
            ["Operating revenue", ...rs.map((x) => bn(x.f.operatingRevenueFY))],
            ["Net income", ...rs.map((x) => bn(x.f.income_stmtAnnual))],
            ["Balance date", ...rs.map((x) => x.f.balance_sheetEnd)],
            ["Equity", ...rs.map((x) => bn(x.f.balance_sheetAnnual))],
            ["Cash flow period", ...rs.map((x) => x.f.cashflowEnd)],
            ["Operating cash", ...rs.map((x) => bn(x.f.cashflowAnnual))],
            ["Capital expenditure · signed", ...rs.map((x) => bn(x.f.capexFY))],
            ["Free cash flow", ...rs.map((x) => bn(x.f.fcfFY))],
          ],
        ),
    );
  panel(
    3,
    "Valuation · " + D.fundamental,
    financial([
      ["pe", "Trailing P/E"],
      ["forwardPE", "Forward P/E · Yahoo"],
      ["dividendRate", "Dividend rate · Yahoo USD"],
      ["pb", "P/B"],
      ["ps", "P/S"],
      ["ev", "EV / EBITDA"],
      ["ey", "Earnings yield %"],
      ["fy", "Free cash flow yield %"],
    ]) +
      note(
        "Positive multiples only. See Sources for class estimates. Forward multiples are provider estimates, excluded from rankings.",
      ),
  );
  panel(
    4,
    "Growth · annual %",
    financial([
      ["rev", "Revenue 1Y"],
      ["rev3", "Revenue CAGR 3Y"],
      ["eps", "Net income 1Y"],
      ["eps3", "Net income CAGR 3Y"],
      ["op", "Operating profit"],
      ["fcf", "Free cash flow"],
    ]),
  );
  panel(
    5,
    "Financial strength",
    financial([
      ["om", "Operating margin %"],
      ["roe", "ROE %"],
      ["roaEnd", "Income / ending assets %"],
      ["de", "Debt / equity"],
      ["nd", "Net debt / EBITDA"],
      ["ic", "Interest cover"],
      ["cr", "Current ratio"],
    ]) +
      note(
        "Ending assets proxy uses cached balance sheet and trailing income. Missing line items and sector exclusions can suppress ratios.",
      ),
  );
  panel(
    7,
    "Relative strength · sampled through " + D.technical,
    note(
      "Price ratio indexed to 100 at −125 sessions. Last 10 samples include the latest close. Acceleration compares the latest 20 two-session intervals to the preceding 20 through t−1. Repeated or filled prices can distort these readings. Daily beta and RSP unavailable.",
    ) +
      tbl(
        [
          "Stock",
          "Reference",
          "Ratio index",
          "10-sample average",
          "Acceleration pp",
          "3M vs industry · " + tape.end + " pp",
          "Peers",
        ],
        rs.flatMap((r) =>
          ["SPY", r.et].map((ref) => {
            let a = pathValues(L.stocks[r.t], 125, 2, etf(ref)),
              peers = clean(
                all
                  .filter(
                    (x) => r.industry && x.industry === r.industry && x !== r,
                  )
                  .map((x) => dailyRow(x).roc63),
              );
            return [
              r.t,
              ref,
              fmtN(a.at(-1)),
              fmtN(mean(a.slice(-10))),
              fmtN(
                a.length
                  ? 100 * (a.at(-2) / a.at(-22) - a.at(-22) / a.at(-42))
                  : null,
              ),
              fmtN(
                peers.length >= 10 && valid(dailyRow(r).roc63)
                  ? dailyRow(r).roc63 - q(peers)
                  : null,
              ),
              peers.length,
            ];
          }),
        ),
      ),
  );
  panel(
    6,
    "Technical Analysis",
    dateNote +
      '<div class="eqGrid">' +
      rows
        .map((z, i) =>
          card(
            names[i] + " · " + esc(z.trend || "Unavailable"),
            !z.date
              ? esc(tape.log[names[i]] || "No coverage")
              : series[i].length +
                  " sessions · " +
                  money(z.c) +
                  note(
                    "RSI " +
                      fmtN(z.rsi) +
                      " · RVOL " +
                      fmtN(z.rv) +
                      "× · 3M " +
                      pc(z.roc63) +
                      " · 50-day gap " +
                      pc(z.sma50Gap),
                  ) +
                  note(
                    [
                      z.toHigh20 > 0
                        ? z.rv >= 1.5
                          ? "Breakout on high volume"
                          : "Above prior range"
                        : z.toHigh20 >= -2
                          ? "Near resistance"
                          : "",
                      z.widthRank <= 20 && valid(z.widthRank)
                        ? "Narrow bands"
                        : "",
                      z.ema21Gap >= 10 ? "Extended" : "",
                      z.roc21 > 0 && z.roc63 < 0 ? "Short recovery" : "",
                      z.roc21 < 0 && z.rv < 1 ? "Dip on light volume" : "",
                    ]
                      .filter(Boolean)
                      .join(" · "),
                  ),
          ),
        )
        .join("") +
      '</div><div id="chartTools" style="overflow:auto;background:white;padding:10px"></div>',
  );
  dailyChart(rs, series);
  const mas = ["ema8", "ema21", "sma20", "sma50", "sma100", "sma200"];
  panel(
    6,
    "Trend & alignment",
    tbl(
      ["Average", ...names],
      mas.map((k) => [
        k.toUpperCase(),
        ...rows.map((z) =>
          valid(z[k])
            ? '<span style="background:' +
              (z[k + "Gap"] >= 0 ? "#d7f4e8" : "#ffe5de") +
              '">' +
              fmtN(z[k]) +
              " · " +
              pc(z[k + "Gap"]) +
              " · " +
              pc(z[k + "Slope"]) +
              "</span>"
            : "—",
        ),
      ]),
    ) +
      note(
        "Level · close vs average · change in average over five sessions. Green indicates price at or above average.",
      ) +
      matrix([
        ["fast", "8/21 spread %"],
        ["slow", "50/200 spread %"],
        ["adx", "ADX 14"],
        ["plusDI", "+DI 14"],
        ["minusDI", "−DI 14"],
      ]) +
      note(
        "50 above 200 with close above 50 and 8 above 21 is aligned. A dip between 50 and 200 is a pullback, below 200 is weakening. With 50 below 200, a close above 50 suggests early recovery. Extension ≥10% above EMA21, narrow bands ≤20th percentile, proximity within 2% of prior 20-session high, high volume ≥1.5×. Descriptive only.",
      ),
  );
  const events = series
    .flatMap((a, i) =>
      (a.at(-1)?.history || []).map((e) => [
        names[i],
        e.date,
        e.k === "slow"
          ? e.up
            ? "Golden"
            : "Death"
          : e.up
            ? "8/21 up"
            : "8/21 down",
        a.length - 1 - e.i,
        fmtN(e.level),
        pc(100 * (a.at(-1).c / e.level - 1)),
      ]),
    )
    .sort((a, b) => b[1].localeCompare(a[1]));
  panel(
    6,
    "Crossover history",
    note(
      "Only observed transitions after warm-up. Level is the longer average at the cross. An empty history cannot establish the last cross.",
    ) +
      "<details><summary>" +
      events.length +
      " events · latest first</summary>" +
      tbl(
        ["Stock", "Date", "Cross", "Sessions ago", "Level", "Now vs level"],
        events,
      ) +
      "</details>",
  );
  panel(
    6,
    "Momentum & participation",
    matrix([
      ["rsi", "RSI 14"],
      ["macd", "MACD 12/26"],
      ["signal", "Signal 9"],
      ["hist", "Histogram"],
      ["stoch", "Stochastic %K 14"],
      ["stochD", "%D 3"],
      ["roc10", "ROC 10 %"],
      ["roc21", "1M %"],
      ["roc63", "3M %"],
      ["roc126", "6M %"],
      ["roc252", "12M %"],
      ["skip", "12–1 %"],
      ["acc", "3M acceleration pp"],
      ["avgVol", "Mean shares 50"],
      ["dollars", "Mean dollar volume 50"],
      ["rv", "Relative volume 50"],
      ["obv", "OBV"],
      ["adl", "Accumulation / distribution"],
      ["cmf", "CMF 20"],
      ["ud", "Up / down volume 20"],
    ]) +
      note(
        "Cumulative volume starts at the beginning of each series. Use relative volume and money flow to compare sizes. Trading activity cannot identify institutions.",
      ),
  );
  panel(
    9,
    "Risk & trading range",
    dateNote +
      matrix([
        ["atr", "ATR 14"],
        ["atrPct", "ATR %"],
        ["width", "Band width %"],
        ["widthRank", "Width percentile 252"],
        ["squeeze", "Volatility 20 / 63"],
        ["vol20", "Annualized volatility 20 %"],
        ["vol63", "Annualized volatility 63 %"],
        ["vol252", "Annualized volatility 252 %"],
        ["down", "Annualized downside RMS 63 %"],
        ["dd", "Drawdown vs 252 closes %"],
        ["maxDD", "Worst drawdown 252 %"],
        ...[20, 50, 252].flatMap((n) => [
          ["sup" + n, "Prior low " + n],
          ["res" + n, "Prior high " + n],
          ["toLow" + n, "From low % · " + n],
          ["toHigh" + n, "From high % · " + n],
        ]),
      ]) +
      note(
        "Ranges exclude the latest session. Volatility uses sample standard deviation × √252. No corporate-action certification.",
      ),
  );
  panel(
    6,
    "Technical percentiles",
    select("dailyPeers", "Reference", [
      "Market",
      "Industry · sector fallback",
      "Size",
      "Sector + size",
      "Sector",
    ]) +
      '<div id="dailyPeerRows"></div>' +
      note(
        "High means more of the measure, including risk. Minimum ten observations. Combined view uses the existing sector and log-size residuals.",
      ),
  );
  function peerRows() {
    const mode = +$("dailyPeers").value;
    $("dailyPeerRows").innerHTML = tbl(
      ["Percentile", ...names],
      [
        "roc21",
        "roc63",
        "roc126",
        "roc252",
        "acc",
        "slow",
        "rsi",
        "rv",
        "cmf",
        "vol63",
        "width",
        "dd",
      ].map((k) => {
        const get = (r) => dailyRow(r)[k],
          adj = mode === 3 ? adjust(all, get) : {};
        return [
          k,
          ...rs.map((r, i) => {
            let s =
              mode === 3
                ? stats(Object.values(adj), adj[r.t])
                : mode === 4
                  ? stats(groups(r.s).map(get), get(r))
                  : peer(r, get, mode);
            return bar(s.p, i) + " · " + esc(s.label || "") + " n=" + s.n;
          }),
        ];
      }),
    );
  }
  $("dailyPeers").onchange = peerRows;
  peerRows();
  panel(
    10,
    "Fundamentals × price action",
    dateNote +
      select("dailyAxes", "Horizontal × vertical", [
        "Operating margin × 3M momentum",
        "P/E × 50-day gap",
        "Debt / equity × volatility 63",
        "Earnings yield × 3M momentum",
        "Revenue growth × 8/21 spread",
      ]) +
      '<div id="dailyMap"></div>',
  );
  function scatter() {
    const [a, b] = [
      ["om", "roc63"],
      ["pe", "sma50Gap"],
      ["de", "vol63"],
      ["ey", "roc63"],
      ["rev", "fast"],
    ][+$("dailyAxes").value];
    const xy = all.filter((r) => valid(r.v[a]) && valid(dailyRow(r)[b]));
    const loc = (get, v) => stats(xy.map(get), v).p;
    $("dailyMap").innerHTML =
      note(
        "Market percentile axes 0–100 · " +
          xy.length +
          " complete pairs. Top right means higher on both dimensions, including risk or cost. No composite score.",
      ) +
      svg(
        '<path d="M50 10V220H730M390 10V220M50 115H730" stroke="#cedae0" fill="none"/>' +
          txt(390, 244, a + " percentile →") +
          txt(50, 12, b + " ↑", "start") +
          xy
            .sort((x, y) => Number(rs.includes(x)) - Number(rs.includes(y)))
            .map((r) => {
              let i = rs.indexOf(r),
                x = 50 + 6.8 * loc((p) => p.v[a], r.v[a]),
                y = 220 - 2.1 * loc((p) => dailyRow(p)[b], dailyRow(r)[b]);
              return (
                point(
                  x,
                  y,
                  i < 0 ? 4 : i,
                  r.t + " " + fmtN(r.v[a]) + " / " + fmtN(dailyRow(r)[b]),
                  i < 0 ? 1.6 : 6,
                ) + (i < 0 ? "" : txt(x, y - 7, r.t))
              );
            })
            .join(""),
        "Market percentile scatter",
      ) +
      tbl(
        ["Company", a, b],
        rs.map((r, i) => [r.t, fmtN(r.v[a]), fmtN(rows[i][b])]),
      );
  }
  $("dailyAxes").onchange = scatter;
  scatter();
  panel(
    11,
    "Financial source review",
    (review.yahoo
      ? note(
          "Yahoo Finance via yfinance 1.8.0 · reported class shares may differ from issuer equivalents. Yahoo ratios below are diagnostic only. P/B in the valuation table uses SEC equity.",
        ) +
        tbl(
          [
            "Ticker",
            "Quote",
            "Reported cap",
            "Used cap",
            "Reported P/E",
            "Reported P/B",
            "Debt source",
            "Daily close",
          ],
          rs.map(({ t, f }) => [
            t,
            esc(f.quoteDate || "—"),
            bn(f.providerCap),
            bn(f.mcap),
            fmtN(f.providerPE),
            fmtN(f.providerPB, 5),
            esc(f.debtBasis),
            esc(f.barNote),
          ]),
        )
      : "") +
      tbl(
        [
          "Ticker",
          "Flow period",
          "Balance date",
          "Assets",
          "Cash",
          "Book equity",
          review.yahoo ? "Quote shares" : "Shares used",
          review.yahoo ? "Cap basis date" : "Share date",
          "Cap",
          "Review",
        ],
        rs.map((r) => [
          r.t,
          r.f.period,
          r.f.balanceDate,
          bn(r.f.assetsUSD),
          bn(r.f.cashUSD),
          bn(r.f.bookUSD),
          r.f.shareObs?.toLocaleString(),
          review.dates[r.t],
          bn(r.cap),
          esc(r.f.review || "Producer cache"),
        ]),
      ) +
      rs
        .map((r) => {
          const d = review.docs[r.t];
          return d
            ? "<details><summary>" +
                r.t +
                " · " +
                d.form +
                " filed " +
                d.filed +
                "</summary>" +
                tbl(
                  ["Observation", "Context", "Reported shares"],
                  d.cover.map((c) => [
                    c.end,
                    esc(c.dimensions.map((x) => x[1]).join(", ") || "Issuer"),
                    c.shares.toLocaleString(),
                  ]),
                ) +
                '<a href="' +
                esc(d.url) +
                '">SEC cover</a> ' +
                (d.reason
                  ? '<a href="' +
                    esc(d.reference) +
                    '">' +
                    esc(d.reason) +
                    "</a>"
                  : "Contexts are separate. No automatic summation.") +
                "</details>"
            : "";
        })
        .join("") +
      note(
        "SEC cache and closing prices · class estimates use 1:1 economic rights or conversion, Berkshire A = 1,500 B. Voting rights and trading discounts can differ.",
      ),
  );
  panel(8, "Same-date input sensitivity", '<div id="compareInputs"></div>');
  sensitivity(rs);
  buttons.forEach(
    (b, i) =>
      (b.onclick = () => {
        buttons.forEach((x) => x.setAttribute("aria-pressed", String(b === x)));
        for (const node of [...shell.children].slice(1))
          node.hidden = !!i && +node.dataset.tab !== i;
      }),
  );
}
function sensitivity(rs) {
  const before = JSON.parse($("snapshot").textContent),
    a = before.experimental,
    b = review.candidate;
  const node = $("compareInputs");
  node.innerHTML =
    note(
      "Only financial inputs change. Daily charts never feed these rankings. Original and reviewed versions use identical sampled signals and weights. Rank ties use ticker order.",
    ) +
    flex(
      select("impactModel", "Strategy", models) +
        select("impactN", "Leaders", ["10", "25", "50"], 1),
    ) +
    '<div id="impactData"></div>';
  function render() {
    const m = models[+$("impactModel").value],
      n = [10, 25, 50][+$("impactN").value],
      order = (e) => rank(all, (r) => e.scores[r.t][m]);
    const p = order(a),
      q = order(b),
      u = p.slice(0, n),
      v = q.slice(0, n);
    const diff = (l, r) =>
      l
        .filter((x) => !r.includes(x))
        .map((x) => x.t)
        .join(", ") || "None";
    function counts(group, old) {
      let o = {};
      for (let r of group) {
        let k = old ? band(before.library.funds[r.t].mcap) : r.band;
        for (let label of [r.s, k]) o[label] = (o[label] || 0) + 1;
      }
      return o;
    }
    let old = counts(u, true),
      now = counts(v, false);
    $("impactData").innerHTML =
      note(
        "Eligible " +
          p.length +
          " → " +
          q.length +
          " · shared " +
          u.filter((r) => v.includes(r)).length +
          " of " +
          u.length +
          " / " +
          v.length +
          " · entrants " +
          diff(v, u) +
          " · departures " +
          diff(u, v),
      ) +
      tbl(
        [
          "Symbol",
          "Original",
          "Review",
          "Old rank",
          "New rank",
          "Input effect",
        ],
        rs.map(({ t }) => [
          t,
          fmtN(a.scores[t][m]),
          fmtN(b.scores[t][m]),
          p.findIndex((x) => x.t === t) + 1 || "—",
          q.findIndex((x) => x.t === t) + 1 || "—",
          Object.keys(a.weights[m]).some((k) => a.raw[t][k] !== b.raw[t][k])
            ? "Direct"
            : a.scores[t][m] !== b.scores[t][m]
              ? "Peer ranks"
              : "Unchanged",
        ]),
      ) +
      tbl(
        [
          "Stock",
          "Factor",
          "Percentile before → after",
          "Points before → after",
        ],
        rs.flatMap(({ t }) =>
          Object.entries(a.weights[m]).map(([k, w]) => [
            t,
            k,
            ...[1, w / 100].map((j) =>
              [a, b]
                .map((e) =>
                  valid(e.ranks[t][k]) ? fmtN(e.ranks[t][k] * j) : "—",
                )
                .join(" → "),
            ),
          ]),
        ),
      ) +
      "<details><summary>Sector and size counts · original bands use unfiltered caps</summary>" +
      tbl(
        ["Group", "Before", "After"],
        unique([...Object.keys(old), ...Object.keys(now)]).map((k) => [
          esc(k),
          old[k] || 0,
          now[k] || 0,
        ]),
      ) +
      "</details>";
  }
  $("impactN").onchange = $("impactModel").onchange = render;
  render();
}
function breadthPanel(gs) {
  if (!contextData()) return;
  $("eq").insertAdjacentHTML(
    "beforeend",
    card(
      "Daily sector breadth · " + tape.end,
      note(
        "Valid denominators only. Crosses count latest observed transitions in the last 20 sessions. Provider price basis. Medians use available observations.",
      ) +
        tbl(
          [
            "Sector",
            "Series",
            "Above 50",
            "Above 200",
            "50 > 200",
            "Golden / death",
            "Median RSI",
            "Median 3M",
            "Median volatility 63",
          ],
          gs.map((g) => {
            let a = g.a.map(dailyRow).filter((r) => r.date);
            const rate = (k) => {
              let v = clean(a.map((z) => z[k]));
              return v.length
                ? pc((100 * v.filter((x) => x > 0).length) / v.length) +
                    " / " +
                    v.length
                : "—";
            };
            const crosses = (up) =>
              a.filter((z) => z.slowAge < 20 && z.slowEvent?.up === up).length;
            return [
              sec(g.s),
              a.length + "/" + g.a.length,
              rate("sma50Gap"),
              rate("sma200Gap"),
              rate("slow"),
              crosses(true) + " / " + crosses(false),
              fmtN(q(a.map((z) => z.rsi))),
              pc(q(a.map((z) => z.roc63))),
              pc(q(a.map((z) => z.vol63))),
            ];
          }),
        ),
    ),
  );
}
if (!D.library?.stocks || !report) return;
const L = D.library,
  E = report,
  models = Object.keys(E.weights),
  cols = [
    "#00796b",
    "#3657ba",
    "#b55117",
    "#883d97",
    "#52687f",
    "#9a4052",
    "#008ca6",
    "#654e20",
    "#274a6e",
    "#625396",
    "#bc395f",
    "#036066",
  ];
const all = D.equities.map((r) => {
  const f = L.funds[r.t] || {},
    a = annual(f.hist).filter((x) => x.d <= D.fundamental),
    last = a.at(-1) || {},
    fresh = Date.parse(D.technical) - Date.parse(last.d) <= 550 * 86400000,
    bank = f.fin || r.s === "Financials",
    reit = /REIT/i.test(f.industry || ""),
    firm = !bank && !reit,
    cap = f.mcap > 0 && f.price > 0 && f.mcap / f.price >= 1e6 ? f.mcap : null;
  let p = (x) => (num(x) ? 100 * x : null),
    pos = (x) => (cap && x > 0 ? x : null);
  return {
    ...r,
    f,
    a,
    cap,
    band: band(cap),
    industry: f.industry,
    firm,
    bank,
    reit,
    et: tickers[r.s],
    v: {
      pe: pos(f.pe),
      pb: pos(f.pb),
      ps: bank ? null : pos(f.ps),
      ev: firm ? pos(f.ev_ebitda) : null,
      ey: cap && f.pe > 0 ? 100 / f.pe : null,
      fy: cap && firm ? p(f.fcf_yield) : null,
      gm: firm ? p(f.gross_m) : null,
      om: firm ? p(f.op_m) : null,
      nm: bank ? null : p(f.net_m),
      roe: p(f.roe),
      roic: firm ? p(f.roic) : null,
      fm: firm && fresh ? last.fcfm : null,
      rev: p(f.rev_g1),
      eps: p(f.eps_g1),
      op: firm && fresh ? prior(a, "op") : null,
      fcf: firm && fresh ? prior(a, "fcf") : null,
      acc: p(E.raw[r.t]?.growth),
      rev3: p(f.rev_g3),
      eps3: p(f.eps_g3),
      de: firm && num(f.debt_eq) && f.debt_eq >= 0 ? f.debt_eq : null,
      nd: firm ? f.netdebt_ebitda : null,
      ic: !bank ? f.int_cov : null,
      cr: firm ? f.cur_ratio : null,
      oc: firm && fresh && num(last.o) ? last.o / 1e9 : null,
      ci: firm && fresh ? last.intensity : null,
      quality: f.Quality,
      str: f.Strength,
      mom: r.mom,
      r3: r.r3,
      off: r.off,
      rsi: r.rsi,
      rv: r.rv,
      legacy: r.sc,
    },
  };
});
const by = Object.fromEntries(all.map((r) => [r.t, r])),
  sectors = Object.keys(tickers),
  groups = (s) => all.filter((r) => r.s === s);
const metrics = {
  pe: "P/E ×",
  pb: "P/B ×",
  ps: "P/S ×",
  ev: "EV/EBITDA ×",
  ey: "Inverse positive P/E %",
  fy: "FCF yield %",
  gm: "Gross margin %",
  om: "Operating margin %",
  nm: "Net margin %",
  roe: "ROE %",
  roic: "ROIC %",
  fm: "Annual FCF margin %",
  rev: "Revenue growth %",
  eps: "Net income growth %",
  op: "Annual operating growth %",
  fcf: "Annual FCF growth %",
  acc: "Sales acceleration pp",
  rev3: "Revenue 3Y CAGR %",
  eps3: "Net income 3Y CAGR %",
  de: "Debt/equity ×",
  nd: "Net debt/EBITDA ×",
  ic: "Interest cover ×",
  cr: "Current ratio ×",
  oc: "Annual operating cash $B",
  ci: "Annual capex / sales %",
  quality: "Quality score",
  str: "Strength score",
  mom: "12–1 momentum %",
  r3: "3M change %",
  off: "From high %",
  rsi: "RSI",
  rv: "Relative volume ×",
  legacy: "Legacy Buy Score",
};
const keys = Object.keys(metrics),
  unique = (a) => [...new Set(a)],
  fmtN = (x, d = 2) => (num(x) ? x.toFixed(d) : "—"),
  pc = (x) => (num(x) ? fmtN(x, 1) + "%" : "—"),
  bn = (n) => (num(n) ? "$" + fmtN(n / 1e9, 1) + "B" : "—"),
  ratio = (x, n) => (n ? (100 * x) / n : null);
const rank = (a, get) =>
    a
      .filter((r) => num(get(r)))
      .sort((x, y) => get(y) - get(x) || (x.t < y.t ? -1 : 1)),
  score = (r, m) => E.scores[r.t]?.[m],
  orders = Object.fromEntries(
    models.map((m) => [m, rank(all, (r) => score(r, m))]),
  );
const pos = (r, m) => orders[m].indexOf(r) + 1 || null;
const link = (t) => '<a href="' + symbolRoute(t) + '">' + esc(t) + "</a>",
  compare = (ts) => "#compare/" + ts.map(encodeURIComponent).join("/"),
  sec = (s) => '<a href="#industry/' + tickers[s] + '">' + esc(s) + "</a>",
  pair = (a, b) =>
    '<a href="' + compare([a, b].filter(Boolean)) + '">Compare →</a>';
const card = (title, body) =>
    '<section class="eqCard"><h2>' + title + "</h2>" + body + "</section>",
  note = (x) => '<p class="eqNote">' + x + "</p>",
  flex = (x) => '<div class="eqFlex">' + x + "</div>";
const select = (id, label, options, i = 0) =>
  "<label>" +
  label +
  ' <select id="' +
  id +
  '">' +
  options
    .map(
      (x, j) =>
        '<option value="' +
        j +
        '" ' +
        (j === i ? "selected" : "") +
        ">" +
        esc(x) +
        "</option>",
    )
    .join("") +
  "</select></label>";
const tbl = (head, rows) =>
  '<div class="scroll" tabindex="0"><table><thead><tr>' +
  head
    .map(
      (h) => '<th><button type="button" class="eqSort">' + h + "</button></th>",
    )
    .join("") +
  "</tr></thead><tbody>" +
  rows
    .map(
      (row) =>
        "<tr>" +
        row.map((x) => "<td>" + (x ?? "—") + "</td>").join("") +
        "</tr>",
    )
    .join("") +
  '</tbody></table></div><button class="eqCSV">Export CSV ↓</button>';
function bar(x, i, max = 100, signed = false) {
  if (!num(x)) return "—";
  let w = Math.min(1, Math.abs(x) / (max || 1)) * (signed ? 50 : 100);
  return (
    '<div class="eqBar"><i style="margin-left:' +
    (signed ? (x < 0 ? 50 - w : 50) : 0) +
    "%;width:" +
    w +
    "%;background:" +
    cols[i % cols.length] +
    '"></i></div>' +
    fmtN(x)
  );
}
const legend = (names) =>
  flex(
    names
      .map((t, i) => '<b style="color:' + cols[i] + '">● ' + esc(t) + "</b>")
      .join(""),
  );
function svg(body, label, w = 760, h = 254) {
  return (
    '<div class="eqCanvas" tabindex="0"><svg role="img" aria-label="' +
    esc(label) +
    '" viewBox="0 0 ' +
    w +
    " " +
    h +
    '" style="width:100%;display:block;max-height:360px;font:13px Arial" xmlns="http://www.w3.org/2000/svg">' +
    body +
    '</svg><button class="eqSave">Save SVG ↓</button></div>'
  );
}
const point = (x, y, i, title, r = 3) =>
  '<circle cx="' +
  x +
  '" cy="' +
  y +
  '" r="' +
  r +
  '" fill="' +
  cols[i] +
  '"><title>' +
  esc(title) +
  "</title></circle>";
const txt = (x, y, s, anchor = "middle") =>
  '<text x="' +
  x +
  '" y="' +
  y +
  '" fill="#34465d" text-anchor="' +
  anchor +
  '">' +
  esc(s) +
  "</text>";
function lines(series, axis, label, dates) {
  let vals = clean(series.flatMap((x) => x.v));
  if (!vals.length) return note("No supported observations.");
  let lo = Math.min(...vals),
    hi = Math.max(...vals),
    span = hi - lo || 1,
    Y = (v) => 210 - (188 * (v - lo)) / span,
    X = (i) => 76 + 650 * axis[i];
  let body = [0, 0.25, 0.5, 0.75, 1]
    .map(
      (z) =>
        '<path stroke="#dde5ea" d="M76 ' +
        Y(lo + span * z) +
        'h650"/>' +
        txt(69, Y(lo + span * z) + 4, fmtN(lo + span * z), "end"),
    )
    .join("");
  body += txt(76, 238, label[0], "start") + txt(726, 238, label[1], "end");
  series.forEach(({ v, t }, i) => {
    if (dates) {
      let last = null;
      for (let j = 0; j < v.length; j++)
        if (num(v[j])) {
          if (
            last !== null &&
            j > last + 1 &&
            dates[j] - dates[last] < 400 * 86400000
          )
            body +=
              '<path fill="none" stroke="' +
              cols[i] +
              '" stroke-width="2" d="M' +
              X(last) +
              " " +
              Y(v[last]) +
              "L" +
              X(j) +
              " " +
              Y(v[j]) +
              '"/>';
          last = j;
        }
    }
    body +=
      '<path fill="none" stroke="' +
      cols[i] +
      '" stroke-width="2.4" d="' +
      v
        .map((n, j) =>
          num(n)
            ? (num(v[j - 1]) &&
              (!dates || dates[j] - dates[j - 1] < 400 * 86400000)
                ? "L"
                : "M") +
              X(j) +
              " " +
              Y(n)
            : "",
        )
        .join(" ") +
      '"/>' +
      v
        .map((n, j) =>
          num(n) ? point(X(j), Y(n), i, t + " · " + fmtN(n), 2.7) : "",
        )
        .join("");
  });
  return (
    legend(series.map((r) => r.t)) +
    svg(body, "Comparison by observation") +
    tbl(
      ["Series", "First valid", "Last valid", "Low", "High", "Valid"],
      series.map(({ t, v }) => [
        esc(t),
        fmtN(clean(v)[0]),
        fmtN(clean(v).at(-1)),
        fmtN(clean(v).length ? Math.min(...clean(v)) : null),
        fmtN(q(v, 1)),
        clean(v).length,
      ]),
    )
  );
}
function performance(rows, id) {
  let refs = unique(["SPY", ...rows.map((r) => r.et).filter(Boolean)]),
    isETF = !rows[0].et;
  $(id).innerHTML =
    flex(
      select(
        id + "Span",
        "Period",
        ["~1M", "~3M", "~6M", "YTD", "1Y", "3Y", "5Y"],
        2,
      ) +
        select(id + "Mode", "Measure", [
          "Price index · starts at 100",
          "Cumulative change %",
          "Relative to reference · starts at 100",
          "Drawdown %",
          "10-interval volatility %",
          "Gap to 50-day average %",
        ]) +
        select(id + "Ref", "Reference", [...refs, "RSP"]),
    ) +
    '<div id="' +
    id +
    'Plot"></div>' +
    note(
      "Price observations only · offsets −125 to −1 every two sessions, then close. No verified total returns or daily path. Drawdown uses sampled peaks. Volatility is sample SD of ten two-session changes, excluding the final single session. MA gaps end before the close. Other windows and RSP unavailable.",
    );
  let [a, b, c] = ["Span", "Mode", "Ref"].map((k) => $(id + k));
  Array.from(a.options)
    .slice(3)
    .forEach((o) => (o.disabled = true));
  b.options[5].disabled = isETF;
  c.options[refs.length].disabled = true;
  function draw() {
    let span = [21, 63, 125][+a.value],
      m = +b.value,
      ref = etf(refs[+c.value]),
      n = Math.ceil(span / 2);
    let data = [
      ...rows,
      ...(m === 5 ||
      rows.some((x) => x.t === ref.t) ||
      !ref.t ||
      (!isETF && D.technical !== D.etf)
        ? []
        : [ref]),
    ];
    c.disabled = m === 5;
    $(id + "Plot").innerHTML =
      '<div class="eqRead" aria-live="polite">' +
      [
        "<b>Start at 100.</b> A reading of 108 means the price rose 8% from the first observation. Colors identify the companies and reference fund.",
        "<b>Start at 0%.</b> Each line tracks the percentage change since the start. A negative reading means the price fell.",
        "<b>Compare with " +
          esc(ref.t) +
          ".</b> Above 100 means the stock beat the reference since the start. Divide the rebased stock price by the rebased reference and multiply by 100.",
        "<b>Distance from a peak.</b> Zero marks a sampled high within this window. −12% means the price fell 12% from its highest sampled level so far.",
        "<b>Size of swings.</b> Higher readings mean more variable returns over the last ten two-session intervals. Direction is separate. The first ten samples and closing stub have no reading.",
        "<b>Position versus trend.</b> +5% means the sampled price was 5% above its 50-day average. The latest close has no matching average.",
      ][m] +
      "</div>" +
      lines(
        data.map((r) => ({
          t: r.t,
          v:
            m === 2 && !isETF && D.technical !== D.etf
              ? []
              : pathValues(r, span, m, ref),
        })),
        Array.from({ length: n + 1 }, (_, i) => Math.min(1, (i * 2) / span)),
        ["−" + span + " sessions", "Close"],
      );
  }
  a.onchange = b.onchange = c.onchange = draw;
  draw();
}
const modes = ["Raw", "Industry / sector", "Size band", "Sector + log size"];
function peer(r, get, mode) {
  let a = all,
    label = "Market";
  if (mode === 1) {
    a = all.filter((x) => r.industry && x.industry === r.industry);
    if (clean(a.map(get)).length < 10) {
      a = groups(r.s);
      label = "Sector fallback";
    } else label = "Industry";
  }
  if (mode === 2) {
    a = all.filter((x) => r.cap && x.band === r.band);
    label = r.band;
  }
  return { ...stats(a.map(get), get(r)), label };
}
function fundamentals(rs) {
  $("eqFinancial").innerHTML =
    flex(
      select("eqPerspective", "Perspective", modes) +
        select("eqMetric", "Inspect", Object.values(metrics), 6),
    ) +
    '<div id="eqNumbers"></div>' +
    note(
      "P / N shows percentile and sample size. Higher percentiles mean larger values, including prices and debt. Minimum 10 valid peers including the subject. Sector fallback for thin industries. Combined ranks use residuals after 1st / 99th percentile clipping and fitting sector intercepts plus one common log-cap slope. Robust z uses median absolute deviation × 1.4826. Neither adjusts model scores.",
    ) +
    "<details><summary>Statement trends · fiscal years</summary>" +
    select("eqAnnual", "Annual measure", [
      "Sales $B",
      "Operating income $B",
      "Net income $B",
      "EPS $",
      "Operating cash $B",
      "Capital spending $B",
      "Free cash flow $B",
    ]) +
    '<div id="eqYears"></div></details>';
  function draw() {
    let mode = +$("eqPerspective").value,
      k = keys[+$("eqMetric").value],
      get = (r) => r.v[k],
      res = adjust(all, get),
      max = Math.max(...clean(rs.map(get)).map(Math.abs)),
      signed = clean(rs.map(get)).some((x) => x < 0);
    let details = rs.map((r, i) => {
      let st = peer(r, get, 1),
        size = peer(r, get, 2),
        univ = peer(r, get, 0),
        both = stats(Object.values(res), res[r.t]),
        s = stats(groups(r.s).map(get), get(r)),
        cur = [univ, st, size, { ...both, label: "Residual" }][mode];
      return [
        link(r.t),
        bar(get(r), i, max, signed),
        cur.label,
        cur.n,
        fmtN(cur.p, 1),
        fmtN(cur.med),
        fmtN(cur.gap),
        fmtN(cur.lo) + " … " + fmtN(cur.hi),
        fmtN(cur.z),
        fmtN(univ.p) + " / " + univ.n,
        fmtN(s.p) + " / " + s.n,
        fmtN(s.med),
        fmtN(size.p) + " / " + size.n,
        fmtN(both.p) + " / " + both.n,
        fmtN(res[r.t]),
      ];
    });
    $("eqNumbers").innerHTML =
      '<div class="eqRead" aria-live="polite"><b>' +
      metrics[k] +
      "</b> · " +
      [
        "Compare the published or derived values. Percentiles use the full available market.",
        "Each company is measured against its own industry. With fewer than ten valid observations, the sector becomes the comparison group.",
        "Each company is measured against others in its market-cap band, across sectors.",
        "The first value remains raw. The gap and percentile compare residuals, the amounts above or below what sector and size would suggest.",
      ][mode] +
      "<p>Percentile 80 means above roughly 80% of peers. Higher debt or P/E can also rank high. N counts companies with data. A dash means unavailable.</p></div>" +
      tbl(
        [
          "Company",
          metrics[k],
          "Context",
          "N",
          "Percentile",
          "Median",
          "Gap",
          "Middle 50%",
          "Robust z",
          "Market P",
          "Sector P",
          "Sector median",
          "Size P",
          "Combined P",
          "Residual",
        ],
        details,
      ) +
      note(
        "All measures · raw values" +
          (mode ? " and selected percentile with valid N" : "") +
          " · — unavailable or unsuitable",
      ) +
      tbl(
        ["Measure", ...rs.map((r) => r.t)],
        keys.map((key) => {
          let g = (r) => r.v[key],
            adj = mode === 3 ? adjust(all, g) : {};
          return [
            metrics[key],
            ...rs.map((r, i) => {
              let p =
                mode === 3
                  ? stats(Object.values(adj), adj[r.t])
                  : peer(r, g, mode);
              return (
                fmtN(g(r)) + (mode ? " · P " + bar(p.p, i) + " / n " + p.n : "")
              );
            }),
          ];
        }),
      );
  }
  $("eqMetric").onchange = $("eqPerspective").onchange = draw;
  draw();
  function history() {
    let j = +$("eqAnnual").value,
      k = ["sales", "op", "net", "eps", "o", "c", "fcf"][j],
      dates = unique(rs.flatMap((r) => r.a.map((x) => x.d))).sort(),
      d = dates.map(Date.parse),
      vs = rs.map((r) => ({
        t: r.t,
        v: dates.map((t) => {
          let x = r.a.find((a) => a.d === t)?.[k];
          return num(x) && (![1, 4, 5, 6].includes(j) || r.firm)
            ? x / (j === 3 ? 1 : 1e9)
            : null;
        }),
      }));
    $("eqYears").innerHTML =
      lines(
        vs,
        d.map((x) => (x - d[0]) / (d.at(-1) - d[0] || 1)),
        [dates[0], dates.at(-1)],
        d,
      ) +
      tbl(
        ["Fiscal end", ...rs.map((r) => r.t)],
        dates.map((t, i) => [t, ...vs.map((v) => fmtN(v.v[i]))]),
      );
  }
  $("eqAnnual").onchange = history;
  history();
}
function radar(rs) {
  let xy = (i, v) => [
      350 + v * 1.19 * Math.sin((i * Math.PI) / 4),
      166 - v * 1.19 * Math.cos((i * Math.PI) / 4),
    ],
    s = "";
  for (let v of [25, 50, 75, 100])
    s +=
      '<polygon fill="none" stroke="#cbd7df" points="' +
      models.map((_, i) => xy(i, v).join(",")).join(" ") +
      '"/>';
  models.forEach((m, i) => {
    let [x, y] = xy(i, 100);
    s +=
      '<path stroke="#cbd7df" d="M350 166L' +
      x +
      " " +
      y +
      '"/>' +
      txt(
        ...xy(i, 129),
        m,
        i === 0 || i === 4 ? "middle" : i < 4 ? "start" : "end",
      );
  });
  rs.forEach((r, j) =>
    models.forEach((m, i) => {
      let v = score(r, m),
        u = score(r, models[(i + 1) % 8]);
      if (!num(v)) return;
      if (num(u))
        s +=
          '<path fill="none" stroke="' +
          cols[j] +
          '" stroke-width="2" d="M' +
          xy(i, v) +
          "L" +
          xy(i + 1, u) +
          '"/>';
      s += point(...xy(i, v), j, r.t + " " + m + " " + fmtN(v), 4);
    }),
  );
  return svg(s, "Model fit · rings 25 to 100 · missing axes open", 700, 338);
}
function modelView(rs) {
  let common = models.filter((m) =>
    rs.every((r) => pos(r, m) && pos(r, m) <= 25),
  );
  let spans = models
    .map((m) => [m, clean(rs.map((r) => score(r, m)))])
    .filter(([, v]) => v.length > 1)
    .map(([m, v]) => [m, Math.max(...v) - Math.min(...v)])
    .sort((a, b) => b[1] - a[1]);
  let out =
    note(
      "Shared top 25 · " +
        (common.join(", ") || "none") +
        " · Largest comparable score gap · " +
        (spans.length
          ? spans[0][0] + " (" + fmtN(spans[0][1]) + " points)"
          : "unavailable"),
    ) +
    legend(rs.map((r) => r.t)) +
    flex(
      rs
        .map(
          (r, i) =>
            '<label><input class="eqToggle" type="checkbox" checked value="' +
            i +
            '"> ' +
            r.t +
            "</label>",
        )
        .join(""),
    ) +
    '<div id="eqRadar"></div>' +
    note(
      "Each spoke is a strategy. Further from the center means a stronger fit. Checkboxes show or hide radar lines only. Rings 25 / 50 / 75 / 100. Missing scores leave gaps. Each cell shows score, rank and eligible percentile. Shared inputs can produce similar scores. No probabilities or validated forecasts.",
    ) +
    tbl(
      ["Strategy", ...rs.map((r) => r.t)],
      models.map((m, j) => [
        '<a href="#exposure/' + j + '">' + m + "</a>",
        ...rs.map((r, i) => {
          let n = pos(r, m),
            a = orders[m];
          return n
            ? "Score " +
                bar(score(r, m), i) +
                " · Rank #" +
                n +
                "/" +
                a.length +
                " · Percentile " +
                fmtN(
                  stats(
                    a.map((x) => score(x, m)),
                    score(r, m),
                  ).p,
                  1,
                ) +
                (n <= 25 ? " ★ Top 25" : "")
            : "Ineligible";
        }),
      ]),
    ) +
    models
      .map((m, j) => {
        let entries = Object.entries(E.weights[m]);
        return (
          "<details><summary>" +
          m +
          " · contributions</summary>" +
          note(
            (j === 1
              ? "Above SMA200 and positive 12–1 momentum. "
              : j === 3
                ? "Close above sample −11 and last ten samples’ mean. "
                : "") +
              'All weighted inputs required. Raw / percentile / points. <a href="#learn/strategy/' +
              j +
              '">Methodology</a>',
          ) +
          rs
            .map(
              (r) =>
                "<p>" +
                r.t +
                " · " +
                (num(score(r, m))
                  ? fmtN(score(r, m)) + " · #" + pos(r, m)
                  : "Excluded · " +
                    (entries
                      .filter(([k]) => !num(E.ranks[r.t][k]))
                      .map(([k]) => labels[k])
                      .join(", ") || "Gate failed or unavailable")) +
                '</p><div style="display:flex;background:#edf2f6">' +
                (num(score(r, m))
                  ? entries
                      .map(
                        ([k, w], i) =>
                          '<div title="' +
                          labels[k] +
                          " " +
                          fmtN((w * E.ranks[r.t][k]) / 100) +
                          '" style="height:12px;background:' +
                          cols[i] +
                          ";width:" +
                          (w * E.ranks[r.t][k]) / 100 +
                          '%"></div>',
                      )
                      .join("")
                  : "") +
                "</div>",
            )
            .join("") +
          tbl(
            ["Factor", ...rs.map((r) => r.t)],
            entries.map(([k, w], i) => [
              '<b style="color:' +
                cols[i] +
                '">● ' +
                labels[k] +
                " " +
                w +
                "%</b>",
              ...rs.map((r) => {
                let v = E.ranks[r.t][k];
                return (
                  "Raw " +
                  fmtN(E.raw[r.t][k], 5) +
                  " · Percentile " +
                  fmtN(v) +
                  " · Points " +
                  fmtN(num(v) ? (v * w) / 100 : null)
                );
              }),
            ]),
          ) +
          "</details>"
        );
      })
      .join("");
  $("eqModels").innerHTML = out;
  function draw() {
    let active = Array.from(document.querySelectorAll(".eqToggle")).map(
      (c) => c.checked,
    );
    $("eqRadar").innerHTML = radar(
      rs.map((r, i) => (active[i] ? r : { t: "" })),
    );
  }
  document.querySelectorAll(".eqToggle").forEach((c) => (c.onchange = draw));
  draw();
}
function profile(r) {
  let a = models.filter((m) => pos(r, m)).sort((a, b) => pos(r, a) - pos(r, b)),
    desc = (m) => (m ? m + " #" + pos(r, m) : "—"),
    x = r.f,
    flags = [
      ...(x.flags || []),
      ...(x.review ? [x.review] : []),
      ...(r.a200 === false ? ["Below SMA200"] : []),
      ...(r.off <= -30 ? ["30%+ off high"] : []),
    ];
  let guide = r.bank
    ? "Financials · inspect ROE. Capital adequacy, NIM and underwriting measures unavailable."
    : r.reit
      ? "REIT · FFO and AFFO unavailable. Earnings may understate property cash generation."
      : {
          Utilities: "Inspect capex intensity and interest cover.",
          Energy: "Check cash generation against cycle-sensitive investment.",
          Industrials: "Check operating margins and capital spending.",
          "Information Technology":
            "Compare growth and margins. Recurring revenue unavailable.",
        }[r.s] ||
        "Compare sales growth and operating margins with industry peers.";
  let shared = Object.keys(labels)
    .filter(
      (k) =>
        E.ranks[r.t]?.[k] >= 75 && a.filter((m) => E.weights[m][k]).length > 1,
    )
    .map((k) => labels[k]);
  let conflict =
    num(x.Quality) && num(r.mp) && Math.abs(x.Quality - r.mp) >= 40
      ? "Wide quality / momentum gap"
      : "Quality / momentum";
  return (
    "<p><b>Best rank</b> " +
    desc(a[0]) +
    " · weakest " +
    desc(a.at(-1)) +
    "</p>" +
    note(
      "Top 25 in " +
        memberships(r.t).length +
        " of 8 · excluded " +
        (models.filter((m) => !pos(r, m)).join(", ") || "none") +
        " · " +
        conflict +
        " " +
        fmtN(x.Quality, 0) +
        " / " +
        fmtN(r.mp, 0),
    ) +
    (shared.length
      ? note("Upper quartile in multiple models · " + shared.join(", "))
      : "") +
    note("Flags · " + (flags.map(esc).join(" · ") || "None reported")) +
    note(guide)
  );
}
function comparison(ts) {
  let rs = ts.map((t) => by[t]),
    base = rs[0],
    peers = all
      .filter((r) => r !== base && r.s === base.s)
      .sort(
        (a, b) =>
          Number(b.industry === base.industry) -
            Number(a.industry === base.industry) ||
          (base.cap
            ? (a.cap ? Math.abs(Math.log(a.cap / base.cap)) : Infinity) -
              (b.cap ? Math.abs(Math.log(b.cap / base.cap)) : Infinity)
            : a.t.localeCompare(b.t)),
      );
  if (rs.length === 1 && peers.length) rs.push(peers[0]);
  let names = rs.map((r) => r.t),
    inputs = Array.from(
      { length: 4 },
      (_, i) =>
        "<label>" +
        (i ? "Peer " + i : "Primary") +
        ' <input list="eqList" class="eqPick" placeholder="Ticker or name" value="' +
        esc(names[i] || "") +
        '"></label>',
    ).join("");
  let picker =
    '<datalist id="eqList">' +
    all
      .map((r) => '<option value="' + esc(r.t) + '">' + esc(r.n) + "</option>")
      .join("") +
    "</datalist>" +
    flex(inputs + '<button id="eqSwap">Swap</button>') +
    '<div id="eqWarn" role="status"></div>' +
    note(
      "Same industry first, then sector peers by size where reported · " +
        peers
          .slice(0, 6)
          .map(
            (r) => '<a href="' + compare([base.t, r.t]) + '">' + r.t + "</a>",
          )
          .join(" · "),
    );
  $("eq").innerHTML =
    card(
      "Compare companies",
      guideLink("compare", "How to read this comparison") + picker,
    ) +
    '<div class="eqGrid">' +
    rs
      .map(
        (r, i) =>
          '<section class="eqCard" style="border-top:4px solid ' +
          cols[i] +
          '"><h2>' +
          link(r.t) +
          " · " +
          esc(r.n) +
          "</h2>" +
          sec(r.s) +
          " · " +
          esc(r.industry) +
          "<h2>" +
          money(r.c) +
          " " +
          change(r.chg) +
          "</h2>" +
          bn(r.cap) +
          " · " +
          r.band +
          " · " +
          esc(r.stg) +
          " · Legacy Buy Score " +
          fmtN(r.sc, 0) +
          note(
            "Financial period " +
              esc(r.f.period) +
              " · Annual " +
              esc(r.a.at(-1)?.d),
          ) +
          profile(r) +
          "</section>",
      )
      .join("") +
    "</div>" +
    card("Relative performance", '<div id="eqPrice"></div>') +
    card(
      "Financial & technical comparison",
      '<div id="eqFinancial"></div>' +
        note(
          "Annual measures use the last reported fiscal year. Other financial fields follow producer conventions. See Valuation for available forward estimates. Market cap bands in USD billions · small <2, mid 2–10, lower large 10–50, upper large 50–200, mega ≥200.",
        ),
    ) +
    card("Eight strategies · " + esc(E.version), '<div id="eqModels"></div>');
  $("eqSwap").onclick = () => {
    [names[0], names[1]] = [names[1], names[0]];
    location.hash = compare(names);
  };
  function uniqueName(t) {
    const a = all.filter((r) => r.n.toUpperCase().includes(t));
    return a.length === 1 ? a[0].t : null;
  }
  let picks = [...document.querySelectorAll(".eqPick")];
  picks.forEach((input) => {
    input.onfocus = () => input.select();
    input.onkeydown = (e) => {
      if (e.key === "Enter") input.blur();
    };
    input.onchange = () => {
      let a = picks
        .map((i) => i.value.trim().toUpperCase())
        .filter(Boolean)
        .map((t) => by[t]?.t || uniqueName(t));
      if (
        a.includes(undefined) ||
        a.length < 2 ||
        unique(a).length !== a.length
      ) {
        $("eqWarn").textContent =
          "Select two to four different listed companies.";
        return;
      }
      location.hash = compare(a);
    };
  });
  performance(
    rs.map((r) => L.stocks[r.t]),
    "eqPrice",
  );
  fundamentals(rs);
  modelView(rs);
  marketPanels(rs);
}
const summary = (s) => {
  let a = groups(s),
    t = tickers[s],
    e = etf(t),
    spy = etf("SPY"),
    caps = clean(a.filter(r=>!r.f.issuerKey||r.t===r.f.issuerKey).map((r) => r.cap)),
    cap = sum(caps),
    ret = clean(a.map((r) => r.r3)),
    pctKey = (k) =>
      mean(a.map((r) => (typeof r[k] === "boolean" ? +r[k] * 100 : null)));
  let spread = (k) => (num(e[k]) && num(spy[k]) ? e[k] - spy[k] : null),
    x = spread("r3"),
    recent = spread("r1"),
    y = num(x) && num(recent) ? recent - x / 3 : null;
  let v = Object.fromEntries(keys.map((k) => [k, q(a.map((r) => r.v[k]))])),
    p = pathValues(e, 125, 4);
  return {
    s,
    t,
    e,
    a,
    cap,
    n: caps.length,
    top: ratio(q(caps, 1), cap),
    ew: mean(ret),
    disp: sd(ret),
    n3: ret.length,
    x,
    y,
    state:
      !num(x) || !num(y)
        ? "Unavailable"
        : x >= 0
          ? y >= 0
            ? "Leading"
            : "Weakening"
          : y >= 0
            ? "Improving"
            : "Lagging",
    v,
    vol: p.at(-2),
    ma: pctKey("a50"),
    long: pctKey("a200"),
    bull: mean(
      a.map((r) => (r.stg ? 100 * Number(r.stg === "Stage 2") : null)),
    ),
    mp: q(a.map((r) => r.mp)),
  };
};
const sectorsData = sectors.map(summary);
const sectorLabel = (g) =>
  '<a href="#industry/' + g.t + '">' + g.t + " · " + esc(g.s) + "</a>";
const heat = (x) =>
  num(x)
    ? '<span style="display:block;padding:5px;background:rgba(' +
      (x >= 0 ? "0,145,113" : "205,80,56") +
      "," +
      Math.min(0.29, Math.abs(x) / 60 + 0.04) +
      ')">' +
      pc(x) +
      "</span>"
    : "—";
function scatter(gs, j) {
  let [xl, yl, f, h] = [
    [
      "3M vs SPY · pp",
      "1M spread − ⅓ of 3M spread · pp",
      (g) => g.x,
      (g) => g.y,
    ],
    ["Median P/E", "Median revenue growth %", (g) => g.v.pe, (g) => g.v.rev],
    ["Median P/E", "Median operating margin %", (g) => g.v.pe, (g) => g.v.om],
    ["Sample volatility %", "ETF 3M %", (g) => g.vol, (g) => g.e.r3],
  ][j];
  let a = gs.filter((g) => num(f(g)) && num(h(g))),
    domain = (k) => [Math.min(0, ...a.map(k)), Math.max(0, ...a.map(k))],
    [l, r] = domain(f),
    [b, t] = domain(h);
  if (!a.length) return note("No valid pairs");
  const X = (v) => 85 + (605 * (v - l)) / (r - l || 1),
    Y = (v) => 264 - (212 * (v - b)) / (t - b || 1);
  let z = txt(385, 25, yl) + txt(385, 316, xl);
  for (let i = 0; i <= 4; i++) {
    let u = l + ((r - l) * i) / 4,
      v = b + ((t - b) * i) / 4;
    z +=
      '<path stroke="#e2e8ee" d="M85 ' +
      Y(v) +
      "H690 M" +
      X(u) +
      ' 52V264"/>' +
      txt(74, Y(v) + 4, fmtN(v, 1), "end") +
      txt(X(u), 285, fmtN(u, 1));
  }
  z += '<path stroke="#60768a" d="M85 ' + Y(0) + "H690 M" + X(0) + ' 52V264"/>';
  let used = [];
  a.forEach((g) => {
    let x = X(f(g)),
      y = Y(h(g)),
      u = x + 11,
      v = y - 7;
    while (used.some(([s, t]) => Math.abs(s - u) < 40 && Math.abs(t - v) < 15))
      v += 16;
    used.push([u, v]);
    z +=
      '<a href="#industry/' +
      g.t +
      '">' +
      point(
        x,
        y,
        gs.indexOf(g),
        g.s + " · " + fmtN(f(g)) + " / " + fmtN(h(g)),
        6,
      ) +
      txt(u, v, g.t, "start") +
      "</a>";
  });
  return svg(z, yl + " vs " + xl, 760, 330);
}
const sectorRank = (g) =>
  num(g.x) ? 1 + sectorsData.filter((h) => num(h.x) && h.x > g.x).length : null;
const fundRow = (g) => L.etfs.find((r) => r.t === g.t) || {};
const guideLink = (kind, label) =>
  '<a class="eqJump" href="#learn/' + kind + '">' + label + " →</a>";
function sectorExample(g) {
  if (!g || !num(g.x) || !num(g.y))
    return "A complete comparison needs one- and three-month changes for the ETF and SPY.";
  const spy = etf("SPY"),
    recent = g.e.r1 - spy.r1;
  return (
    "<b>" +
    esc(g.s) +
    " · " +
    g.t +
    " · " +
    esc(D.etf) +
    "</b><p>Over three months, " +
    g.t +
    " moved " +
    pc(g.e.r3) +
    " and SPY moved " +
    pc(spy.r3) +
    ". The difference was <b>" +
    fmtN(g.x, 1) +
    " percentage points</b>, giving a three-month rank of #" +
    sectorRank(g) +
    ".</p><p>Over one month, " +
    g.t +
    " moved " +
    pc(g.e.r1) +
    " versus " +
    pc(spy.r1) +
    " for SPY. Its " +
    fmtN(recent, 1) +
    " point spread compares with a monthly pace of " +
    fmtN(g.x / 3) +
    " points over three months. Subtracting the pace gives " +
    fmtN(g.y) +
    " points, placing it in <b>" +
    g.state +
    "</b>.</p>"
  );
}
const stateKey =
  '<div class="eqKey">' +
  [
    ["Leading", "Ahead of SPY and keeping up with or beating its recent pace."],
    [
      "Weakening",
      "Ahead over three months, but the latest month fell short of that pace.",
    ],
    [
      "Improving",
      "Behind over three months, but the latest spread improved on that pace.",
    ],
    [
      "Lagging",
      "Behind over three months and falling further behind the pace.",
    ],
  ]
    .map(([a, b]) => "<div><b>" + a + "</b><br>" + b + "</div>")
    .join("") +
  "</div>";
function guideLessons() {
  const book = $("learnBook");
  if (!book) return;
  if (!$("eqLessons")) {
    book
      .querySelector(".lIndex")
      .insertAdjacentHTML(
        "beforeend",
        '<a href="#learn/sectors">8 &nbsp; How sectors are ranked</a><a href="#learn/compare">9 &nbsp; How to compare stocks</a><a href="#lab/academy">10 &nbsp; Quant Lab Academy →</a>',
      );
    const first = sectorsData.find((g) => sectorRank(g) === 1),
      leader = sectorsData.find((g) => fundRow(g).rk === 1),
      pick = L.rotation?.picks?.[0];
    book.insertAdjacentHTML(
      "beforeend",
      `<div id="eqLessons">
 <article class="panel lPart" tabindex="-1" id="lesson-sectors"><small>PART VIII · SECTOR INTELLIGENCE</small>
 <h2>How can three sectors each be number one?</h2>
 <p>A sector ETF is a fund that follows a group of companies. SPY tracks the S&amp;P 500. The answer depends on the period and the question you ask.</p>
 <h3>Which sector beat SPY by the most over three months?</h3>
 <p><a href="#intelligence">Sector Intelligence</a> subtracts SPY’s 63-session change from each sector ETF’s change. The largest spread ranks first. A fund down 2% when SPY falls 5% is ahead by 3 percentage points (pp), even though investors lost money. Ties on the displayed source data share a rank.</p>
 <h3>Is that lead growing or fading?</h3><p>Read the map from left to right for relative strength. Read it from bottom to top for pace. Divide the three-month spread by three, then subtract that from the latest one-month spread. This simple approximation uses overlapping periods. Zero counts on the positive side of each axis.</p>${stateKey}
 <h3>Follow the numbers in this snapshot</h3>${sectorExample(first)}
 <h3>Which ETF has the strongest longer trend?</h3>
 <p><a href="#sectors">Sector Rotation</a> averages three price changes over 63, 126 and 252 sessions, with equal weight. The highest average takes the first sector rank. ${leader ? "At " + esc(D.etf) + ", " + leader.t + " led at " + pc(fundRow(leader).sc) + "." : ""} The sampled six-month chart spans 125 sessions, so it cannot reproduce the exact score.</p>
 <h3>Which funds made the monthly list?</h3>
 <p>The producer repeats the average using 3, 6 and 12 completed calendar months and keeps the top three. ${pick ? "On " + esc(L.rotation.month) + ", " + esc(pick.t) + " ranked first at " + pc(pick.sc) + "." : ""} The ten-month trend checks whether the last month-end close was above its ten-month average. It does not set the rank.</p>
 <h3>Are the underlying companies participating?</h3>
 <p>Compare the ETF with the equally weighted average of current members. Breadth counts the percentage above a moving average. A strong ETF with few companies above their 200-day average deserves a closer look at the largest holdings. Dispersion measures how widely individual returns vary. Neither metric changes the ETF rank.</p>
 <p>The <a href="#exposure/7">Sector Rotation stock model</a> ranks individual companies. It weights sector momentum 40%, stock strength relative to the sector 30%, price acceleration 15% and revenue growth acceleration 15%. An ETF leader can contain many ineligible stocks.</p>
 <a href="#intelligence">Explore the sector map →</a></article>
 <article class="panel lPart" tabindex="-1" id="lesson-compare"><small>PART IX · COMPANY COMPARISON</small>
 <h2>How to read a stock comparison</h2>
 <p>Try <a href="#compare/NVDA/AMD">Nvidia and AMD</a> to study competitors. Then try <a href="#compare/NVDA/JPM">Nvidia and JPMorgan</a> to see why different businesses need different yardsticks. Pick up to four companies. Swap changes their order. The Reference menu chooses the chart benchmark.</p>
 <h3>1. Separate price movement from relative performance</h3>
 <p>Imagine two companies starting at 100. One reaches 120 while the other reaches 110. Their changes are +20% and +10%, a gap of 10 percentage points. Against the second company, the first has a relative index of 100 × 120 ÷ 110 = 109.09. That is a ratio, so it differs from the point gap. The chart uses the selected ETF as the reference.</p>
 <p>A drop from 120 to 108 is a 10% drawdown from the peak, even though the stock remains 8% above its starting point. Sampled prices can miss a deeper dip between observations. These charts do not establish dividend-inclusive returns.</p>
 <h3>2. Choose the right peers</h3>
 <p><b>Raw</b> keeps the published units and uses the full market for context. <b>Industry / sector</b> starts with companies in the same business and uses their sector when fewer than ten have the metric. <b>Size</b> compares companies in the same market-cap band. <b>Combined</b> measures how far a company sits above or below a fitted value for its sector and size.</p>
 <p>Imagine a 22% margin, a peer median of 15% and a percentile of 80 among 40 observations. The gap is +7 percentage points. The company sits above about four out of five peers. For debt or P/E, a high percentile means more leverage or a higher price per dollar of earnings. Whether that makes sense depends on the business.</p>
 <p><b>Middle 50%</b> runs from the 25th to 75th percentile. <b>Robust z</b> measures the gap in units of typical variation around the median. A value of +2 is two such units above the median. Without meaningful variation, the value is unavailable. In combined mode, the distribution uses residuals while the raw company value remains visible.</p>
 <h3>3. Trace a model score back to its drivers</h3>
 <p>For example, a score of 82 with rank 8 of 100 means seven eligible companies finished ahead. The eligible percentile is about 93. A factor at the 90th percentile with a weight of 40% adds 36 points. Open the model below the radar to see each input. The bar colors within a contribution breakdown identify factors.</p>
 <p>Radar gaps mean an input or entry condition is missing. A measured zero sits at the center. Count shared factors before interpreting several high scores as agreement. The legacy Buy Score is a separate trend and pullback measure. No score estimates the probability of profit.</p>
 <a href="#compare">Try a company comparison →</a></article></div>`,
    );
  }
  const target = $("lesson-" + location.hash.split("/")[1]);
  if (target) {
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "start" });
  }
}

function sectorsPage() {
  $("eq").innerHTML =
    card(
      "Leadership map",
      flex(
        select("eqAxes", "Axes", [
          "Rotation quadrant",
          "Valuation / growth",
          "Valuation / profitability",
          "Risk / return",
        ]) + '<button id="eqAll">All sectors</button>',
      ) +
        flex(
          sectorsData
            .map(
              (g) =>
                '<label><input type="checkbox" class="eqSector" value="' +
                g.t +
                '" checked> ' +
                g.t +
                "</label>",
            )
            .join(""),
        ) +
        guideLink("sectors", "How sectors are ranked") +
        '<div id="eqScatter"></div>',
    ) +
    '<div id="eqSectorTables"></div>' +
    card("ETF comparison", '<div id="eqFunds"></div>');
  let boxes = [...document.querySelectorAll(".eqSector")];
  function draw() {
    let a = sectorsData.filter((g, i) => boxes[i].checked);
    const axis = +$("eqAxes").value;
    $("eqScatter").innerHTML =
      '<div class="eqRead">' +
      [
        "<b>Right of zero</b> means the sector kept up with or beat SPY over three months. <b>Above zero</b> means the latest one-month lead exceeded the average pace. Zero counts as positive. Select a dot to explore companies.",
        "<b>Further right</b> means a higher median price per dollar of earnings. <b>Higher up</b> means faster median revenue growth. Only positive P/E values enter the median.",
        "<b>Further right</b> means higher median P/E. <b>Higher up</b> means a larger share of sales becomes operating profit. Sectors without comparable margins are omitted.",
        "<b>Further right</b> means more variable sampled price changes. <b>Higher up</b> means a larger three-month ETF return. The two windows differ.",
      ][axis] +
      "</div>" +
      scatter(a, axis) +
      (axis === 0 ? stateKey : "");
    $("eqSectorTables").innerHTML =
      card(
        "ETF momentum · price changes",
        note(
          "Default order is the three-month lead over SPY, highest first. Rank stays fixed across filters and sorting. Pace = one-month lead minus one third of the three-month lead. Both use percentage points (pp). The ETF score averages 63-, 126- and 252-session changes.",
        ) +
          tbl(
            [
              "Sector",
              "3M rank",
              "Map position",
              "1M",
              "3M",
              "~6M",
              "12M",
              "3M vs SPY pp",
              "Pace pp",
              "ETF rank",
              "ETF score %",
              "Sample volatility %",
            ],
            [...a]
              .sort(
                (g, h) =>
                  (sectorRank(g) ?? Infinity) - (sectorRank(h) ?? Infinity),
              )
              .map((g) => [
                sectorLabel(g),
                sectorRank(g) ?? "—",
                g.state,
                heat(g.e.r1),
                heat(g.e.r3),
                heat(pathValues(g.e, 125, 1).at(-1)),
                heat(g.e.r12),
                fmtN(g.x),
                fmtN(g.y),
                fundRow(g).rk ?? "—",
                pc(fundRow(g).sc),
                fmtN(g.vol),
              ]),
          ) +
          note(
            "Volatility uses the latest ten sampled two-session changes before the close. No annualization.",
          ),
      ) +
      card(
        "Constituents · breadth & concentration",
        tbl(
          [
            "Sector",
            "Stocks",
            "Above 50-day avg",
            "Above 200-day avg",
            "Stage 2",
            "Median off high",
            "Median momentum percentile",
            "Equal-weight 3M",
            "N",
            "Dispersion pp",
            "Known cap",
            "Known issuer caps",
            "Largest share",
          ],
          a.map((g) => [
            sectorLabel(g),
            g.a.length,
            pc(g.ma),
            pc(g.long),
            pc(g.bull),
            pc(g.v.off),
            fmtN(g.mp),
            heat(g.ew),
            g.n3,
            fmtN(g.disp),
            bn(g.cap || null),
            g.n,
            pc(g.top),
          ]),
        ) +
          note(
            "Equal mean and sample SD of available current members’ 3M changes. Cap share uses known capitalizations. No official index weights, prior breadth or constituent contribution history.",
          ),
      ) +
      card(
        "Sector fundamentals · medians",
        tbl(
          [
            "Sector",
            "P/E",
            "P/B",
            "E/P",
            "FCF yield",
            "Op margin",
            "Sales growth",
            "Net income growth",
            "Strength",
            "Quality Q1 / Q2 / Q3",
          ],
          a.map((g) => [
            sectorLabel(g),
            fmtN(g.v.pe),
            fmtN(g.v.pb),
            pc(g.v.ey),
            pc(g.v.fy),
            pc(g.v.om),
            pc(g.v.rev),
            pc(g.v.eps),
            fmtN(g.v.str),
            [0.25, 0.5, 0.75]
              .map((p) =>
                fmtN(
                  q(
                    g.a.map((r) => r.v.quality),
                    p,
                  ),
                  1,
                ),
              )
              .join(" / "),
          ]),
        ) +
          select("eqBars", "Compare", Object.values(metrics)) +
          '<div id="eqSectorBars"></div>',
      ) +
      card(
        "Top 25 representation · company counts",
        tbl(
          ["Sector", ...models],
          a.map((g) => [
            sectorLabel(g),
            ...models.map(
              (m) => g.a.filter((r) => pos(r, m) && pos(r, m) <= 25).length,
            ),
          ]),
        ),
      );
    function bars() {
      let k = keys[+$("eqBars").value],
        max = Math.max(...a.map((g) => Math.abs(g.v[k])));
      $("eqSectorBars").innerHTML = tbl(
        ["Sector", "Median", "Valid"],
        a.map((g, i) => [
          sectorLabel(g),
          bar(g.v[k], i, max, true),
          clean(g.a.map((r) => r.v[k])).length,
        ]),
      );
    }
    $("eqBars").onchange = bars;
    bars();
    if (a.length)
      performance(
        a.map((g) => g.e),
        "eqFunds",
      );
    else $("eqFunds").textContent = "Select sectors above.";
  }
  boxes.forEach((c) => (c.onchange = draw));
  $("eqAxes").onchange = draw;
  $("eqAll").onclick = () => {
    boxes.forEach((c) => (c.checked = true));
    draw();
  };
  draw();
}
function drillSector(g) {
  let a = g.a,
    leaders = rank(a, (r) => r.r3),
    largest = rank(a.filter(r=>!r.f.issuerKey||r.t===r.f.issuerKey), (r) => r.cap),
    links = (b) => b.map((r) => link(r.t)).join(" · "),
    unusual = a.filter((r) => r.rv >= 2 || r.f.flags?.length);
  $("eq").innerHTML =
    card(
      esc(g.s) + " · " + g.t,
      guideLink("sectors", "How sectors are ranked") +
        '<div class="eqRead">' +
        sectorExample(g) +
        "</div>" +
        flex(
          [
            "1M " + pc(g.e.r1),
            "3M " + pc(g.e.r3),
            "12M " + pc(g.e.r12),
            "Above SMA50 " + pc(g.ma),
            "Above SMA200 " + pc(g.long),
            "Stage 2 " + pc(g.bull),
            g.state,
          ]
            .map((x) => "<b>" + x + "</b>")
            .join(""),
        ) +
        note(
          "Known issuer cap " +
            bn(g.cap || null) +
            " · " +
            g.n +
            "/" +
            a.length +
            " · EW 3M " +
            pc(g.ew) +
            " · 3M ETF versus SPY " +
            fmtN(g.x) +
            " pp",
        ) +
        '<div id="eqETF"></div>',
    ) +
    card(
      "Constituent distribution",
      tbl(
        [
          "Measure",
          "Valid",
          "Low",
          "25th",
          "Median",
          "75th",
          "High",
          "Middle 50% · own range",
        ],
        keys.map((k) => {
          let v = clean(a.map((r) => r.v[k])),
            z = [0, 0.25, 0.5, 0.75, 1].map((i) => q(v, i)),
            w = z[4] - z[0];
          return [
            metrics[k],
            v.length,
            ...z.map((x) => fmtN(x)),
            w
              ? '<div style="background:#edf2f6;width:160px"><div style="background:#087766;height:10px;margin-left:' +
                (100 * (z[1] - z[0])) / w +
                "%;width:" +
                (100 * (z[3] - z[1])) / w +
                '%"></div></div>'
              : "—",
          ];
        }),
      ),
    ) +
    card(
      "Company leadership",
      "<p>3M leaders · " +
        links(leaders.slice(0, 5)) +
        "</p><p>3M laggards · " +
        links(leaders.slice(-5).reverse()) +
        "</p><p>Largest · " +
        links(largest.slice(0, 5)) +
        "</p>" +
        note(
          "Relative volume ≥2× or producer flags · " +
            (links(unusual) || "none"),
        ) +
        tbl(
          ["Strategy", "Highest scores in sector · global rank"],
          models.map((m, j) => [
            '<a href="#exposure/' + j + '">' + m + "</a>",
            orders[m]
              .filter((r) => r.s === g.s)
              .slice(0, 5)
              .map((r) => link(r.t) + " #" + pos(r, m))
              .join(" · ") || "—",
          ]),
        ) +
        tbl(
          [
            "Company",
            "Research",
            "Market cap",
            "3M",
            "RV",
            "P/E",
            "Operating margin",
            "Sales growth",
            "Quality",
            "Flags",
          ],
          a.map((r) => [
            link(r.t),
            pair(r.t, leaders.find((x) => x !== r)?.t),
            bn(r.cap),
            heat(r.r3),
            fmtN(r.rv),
            fmtN(r.v.pe),
            pc(r.v.om),
            pc(r.v.rev),
            fmtN(r.v.quality),
            r.f.flags?.map(esc).join(", ") || "—",
          ]),
        ),
    );
  performance([g.e], "eqETF");
}
const counts = (a, key) => {
  let map = new Map();
  for (let r of a) map.set(r[key], (map.get(r[key]) || 0) + 1);
  return [...map].sort((a, b) => b[1] - a[1]);
};
function concentration(a, key = "s") {
  return a.length
    ? sum(counts(a, key).map(([, n]) => (n / a.length) ** 2))
    : null;
}
const overlap = (a, b) => a.filter((r) => b.includes(r)).length;
function rerank(m, mode) {
  let weights = Object.entries(E.weights[m]),
    parts = weights.map(([k, w]) => {
      let get = (r) =>
          !r.cap && ["earnings", "cashflow"].includes(k)
            ? null
            : E.raw[r.t]?.[k],
        res = mode === 3 ? adjust(all, get) : {},
        p = {};
      if (
        mode === 3 &&
        q(Object.values(res), 1) - q(Object.values(res), 0) < 1e-10
      )
        return p;
      let buckets = new Map();
      for (let r of all) {
        let key = mode === 1 ? r.s : mode === 2 ? r.band : "All",
          v = mode === 3 ? res[r.t] : get(r);
        if (!num(v) || key === "Unknown") continue;
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key).push([r, v]);
      }
      for (let pairs of buckets.values()) {
        if (pairs.length < 10) continue;
        pairs.sort((a, b) => a[1] - b[1]);
        for (let start = 0, end; start < pairs.length; start = end) {
          end = start + 1;
          while (end < pairs.length && pairs[end][1] === pairs[start][1]) end++;
          let contribution = (w * (start + end - 1)) / (2 * (pairs.length - 1));
          for (let i = start; i < end; i++) p[pairs[i][0].t] = contribution;
        }
      }
      return p;
    });
  let values = (r) => sum(parts.map((p) => p[r.t]));
  return rank(orders[m], values);
}
function exposure(j) {
  $("eq").innerHTML =
    card(
      "Strategy exposure",
      flex(
        select("eqStrategy", "Model", models, j) +
          select("eqCount", "Selections", ["Top 10", "Top 25", "Top 50"], 1) +
          '<a href="#lab">Quant Lab →</a>',
      ) +
        note(
          "Current selections only · equal company counts. These are neither historical positions nor official cap weights. Changes here never alter strategy inputs.",
        ) +
        '<div id="eqSelection"></div>',
    ) + '<div id="eqBreak"></div>';
  $("eqStrategy").onchange = () =>
    (location.hash = "#exposure/" + $("eqStrategy").value);
  let m = models[j],
    a = orders[m],
    alts = [a, ...[1, 2, 3].map((i) => rerank(m, i))];
  function draw() {
    let n = [10, 25, 50][+$("eqCount").value],
      sel = a.slice(0, n),
      dist = (key, choices) =>
        tbl(
          [
            key === "s" ? "Sector" : "Size",
            "All N",
            "Eligible N",
            "Chosen N",
            "All %",
            "Eligible %",
            "Chosen %",
            "vs all pp",
            "vs eligible pp",
            "Chosen / eligible",
            "Top 10",
            "Top 25",
            "Top 50",
          ],
          choices.map((k) => {
            let count = (b) => b.filter((r) => r[key] === k).length,
              share = (b) => ratio(count(b), b.length),
              delta = (b) =>
                sel.length && b.length ? fmtN(share(sel) - share(b)) : "—";
            return [
              key === "s" ? sec(k) : k,
              count(all),
              count(a),
              count(sel),
              pc(share(all)),
              pc(share(a)),
              bar(share(sel), 0),
              delta(all),
              delta(a),
              pc(ratio(count(sel), count(a))),
              ...[10, 25, 50].map((x) => count(a.slice(0, x))),
            ];
          }),
        );
    $("eqSelection").innerHTML =
      flex(
        [
          "Eligible " + a.length,
          "Selected " + sel.length + "/" + n,
          "Mean cap " + bn(mean(sel.map((r) => r.cap))),
          "Median " + bn(q(sel.map((r) => r.cap))),
          "Sector HHI " + fmtN(concentration(sel), 3),
          "Industry HHI " + fmtN(concentration(sel, "industry"), 3),
        ]
          .map((x) => "<b>" + x + "</b>")
          .join(""),
      ) +
      note(
        "Largest industries · " +
          counts(sel, "industry")
            .slice(0, 5)
            .map(([k, v]) => esc(k) + " (" + v + ")")
            .join(" · "),
      ) +
      dist("s", sectors);
    let fac = Object.keys(labels);
    $("eqBreak").innerHTML =
      card(
        "Size distribution",
        dist("band", [
          "Mega",
          "Upper large",
          "Lower large",
          "Mid",
          "Small",
          "Unknown",
        ]),
      ) +
      card(
        "Factor exposure · mean market percentile",
        tbl(
          ["Factor", "Chosen", "N", "Eligible", "N", "Gap pp"],
          fac.map((k) => {
            let v = (b) => clean(b.map((r) => E.ranks[r.t][k])),
              s = v(sel),
              u = v(a);
            return [
              labels[k],
              bar(mean(s), 0),
              s.length,
              fmtN(mean(u)),
              u.length,
              s.length && u.length ? fmtN(mean(s) - mean(u)) : "—",
            ];
          }),
        ) +
          note(
            "Fundamental factors use the model’s annual definitions. Growth is acceleration. HHI sums squared group weights from 0 to 1.",
          ),
      ) +
      card(
        "Overlap at selected depth",
        tbl(
          ["Strategy", "Available selections", "Shared", "Shared names"],
          models.map((k, i) => [
            '<a href="#exposure/' + i + '">' + k + "</a>",
            orders[k].slice(0, n).length,
            overlap(sel, orders[k].slice(0, n)),
            sel
              .filter((r) => pos(r, k) && pos(r, k) <= n)
              .map((r) => link(r.t))
              .join(" · "),
          ]),
        ),
      ) +
      card(
        "Experimental reranking · unchanged gates",
        note(
          "Each raw factor is ranked within sectors, within fixed size bands or on sector + log-size residuals across the market. Minimum 10. Tied groups receive midpoint rank. A sector-wide signal becomes neutral within sector and can vanish entirely after regression. Original eligibility is an upper bound. No performance inference.",
        ) +
          tbl(
            [
              "Method",
              "Eligible",
              "Lost",
              "Top 25 shared",
              "Top 25 sector HHI",
            ],
            alts.map((b, i) => [
              ["Original", "Sector", "Size", "Combined"][i],
              b.length,
              a.length - b.length,
              overlap(b.slice(0, 25), a.slice(0, 25)),
              fmtN(concentration(b.slice(0, 25)), 3),
            ]),
          ) +
          note(
            "Change = original rank minus new rank. Positive moves upward. Includes all originally eligible companies.",
          ) +
          tbl(
            [
              "Company",
              "Compare",
              "Sector",
              "Cap",
              "Score",
              "Original",
              "Sector rank · Δ",
              "Size rank · Δ",
              "Combined · Δ",
            ],
            a.map((r, i) => [
              link(r.t),
              pair(r.t, sel.find((x) => x !== r)?.t),
              sec(r.s),
              bn(r.cap),
              fmtN(score(r, m)),
              i + 1,
              ...alts.slice(1).map((b) => {
                let p = b.indexOf(r);
                return p < 0 ? "—" : p + 1 + " · " + (i - p);
              }),
            ]),
          ),
      );
  }
  $("eqCount").onchange = draw;
  draw();
}
const style = document.createElement("style");
style.textContent = `
.eqKey{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,185px),1fr));gap:10px;margin:14px 0}.eqKey>div,.eqRead{background:var(--shade1c3046,#f1f6f9);padding:12px;border-radius:8px;font-size:14px;color:var(--shadee1edfa,#34465d)}.eqKey b,.eqRead b{color:var(--shade69e3ca,#05695f)}.eqRead{margin:12px 0;border-left:3px solid #047665}.eqRead p{margin:5px 0}#eqLessons a{text-decoration:underline;color:var(--shade69e3ca,#006f62)}
.eqCard{background:var(--shade132438,white);padding:20px;border:1px solid var(--edge);border-radius:14px;min-width:0;margin:15px 0;overflow-wrap:anywhere}
.eqCard h2{font-size:19px;margin:0 0 14px}.eqFlex{display:flex;gap:10px 16px;flex-wrap:wrap;align-items:center;margin:12px 0}
.eqFlex label{max-width:100%;font-size:13px;font-weight:600}.eqFlex select,.eqPick{display:block;width:100%;margin-top:5px;font-weight:400}.eqPick{width:158px}
.eqFlex input[type=checkbox]{width:auto;accent-color:#047665}.eqNote{color:var(--shadeb4c8df,#51657b);line-height:1.6;font-size:13px}
.eqGrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,315px),1fr));gap:14px}.eqGrid .eqCard{margin:0}
#eq a,.eqJump,a.eqAdd{color:var(--shade69e3ca,#006f62);text-decoration:underline;text-underline-offset:3px;font-weight:600}
#eq button{color:var(--shade69e3ca,#076a60);font-weight:600;cursor:pointer}#eq button:not(.eqSort){padding:7px 12px;border:1px solid var(--shade354960,#c5dadd);border-radius:7px;background:var(--shade1c3046,#f3faf9);margin:8px 4px 4px 0}
#eq details{border-top:1px solid var(--shade354960,#dfe5ec);padding:12px 0}#eq summary{cursor:pointer;font-weight:bold}
#eq th:first-child,#eq td:first-child{position:sticky;left:0;background:var(--shade1c3046,#f4f7fa);z-index:1}#eq th:first-child{z-index:2}
#eq td,#eq th{padding:10px;font-size:13px}#eq th{z-index:1}.eqSort:after{content:' ⇅';font-size:10px}
.eqBar{display:inline-block;vertical-align:middle;width:84px;background:var(--shade1c3046,#e7edf2);margin-right:8px}.eqBar i{display:block;height:9px}
.eqAdd{font-size:12px;margin-left:5px;padding:6px}.eqCard svg circle:hover{stroke:#102238;stroke-width:2px}.eqCanvas:focus-visible{outline:2px solid #047665} @media(max-width:600px){.eqFlex select,.eqFlex input,#query{font-size:16px}#eq .eqSort{min-height:30px}.eqAdd{padding:9px}}.eqJump{display:inline-block;margin:6px 12px 10px 0}
@media(max-width:600px){.eqCard{padding:12px}.eqPick{width:119px}#eq svg{min-width:550px}.eqCanvas{overflow:auto}#eq td:first-child,#eq th:first-child{white-space:normal;min-width:85px;max-width:135px}#eq .eqSort{white-space:normal}}
`;
document.head.append(style);
function download(data, type, file) {
  let a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = file;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}
document.addEventListener("click", (e) => {
  let b = e.target.closest("#eq button");
  if (!b) return;
  if (b.matches(".eqCSV")) {
    let csv = [...b.previousElementSibling.querySelectorAll("tr")]
      .map((row) =>
        [...row.cells]
          .map(
            (c) =>
              '"' +
              c.textContent
                .replace(/^([=+@-])(?![0-9.])/, "'$1")
                .replaceAll('"', '""') +
              '"',
          )
          .join(","),
      )
      .join("\r\n");
    download(csv, "text/csv", "IndexScope-" + D.technical + ".csv");
  }
  if (b.matches(".eqSave")) {
    const copy = b.previousElementSibling.cloneNode(true);
    copy.querySelectorAll("a").forEach((a) => a.removeAttribute("href"));
    copy.setAttribute("style", "font:13px Arial");
    download(copy.outerHTML, "image/svg+xml", "IndexScope.svg");
  }
  if (b.matches(".eqSort")) {
    let body = b.closest("table").tBodies[0],
      idx = b.parentElement.cellIndex,
      dir = b.dataset.dir === "1" ? -1 : 1;
    b.dataset.dir = dir;
    for (const cell of b.closest("tr").cells)
      cell.setAttribute(
        "aria-sort",
        cell === b.parentElement
          ? dir === 1
            ? "ascending"
            : "descending"
          : "none",
      );
    let value = (row) =>
      row.cells[idx].textContent
        .trim()
        .replace(/^(Score|Raw)\s*/, "")
        .replace(/^[$#]/, "");
    body.append(
      ...[...body.rows].sort((r, s) => {
        let x = value(r),
          y = value(s);
        if (["—", "Ineligible"].includes(x) || ["—", "Ineligible"].includes(y))
          return (
            Number(["—", "Ineligible"].includes(x)) -
            Number(["—", "Ineligible"].includes(y))
          );
        return (
          dir *
          (num(parseFloat(x)) && num(parseFloat(y))
            ? parseFloat(x) - parseFloat(y)
            : x.localeCompare(y))
        );
      }),
    );
  }
});
const nav = document.querySelector("nav");
for (let [k, title, target] of [
  ["insiders", "Insider Intelligence", "watchlist"],
  ["compare", "Company Comparison", "opportunities"],
  ["intelligence", "Sector Intelligence", "sectors"],
  ["exposure", "Strategy Exposure", "models"],
]) {
  let a = document.createElement("a");
  a.href = "#" + k;
  a.innerHTML =
    '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3 20h18M5 16V9m7 7V3m7 13v-5"/></svg>' +
    title;
  nav.querySelector('[href="#' + target + '"]').after(a);
}
const jump = (url, text) =>
  '<a class="eqJump" href="' + url + '">' + text + " →</a>";
function companyChart(t, heading) {
  if (!contextData() || $('priceCard')) return
  const prior = !tape.bars[t]
  const record = tape.bars[t] || tape.prior?.[t]
  const card = document.createElement('section')
  card.id='priceCard'
  card.className='panel'
  heading.after(card)
  const dates = tape.dates.slice(0,prior?-1:undefined).slice(-record?.[1].length)
  if(!record || dates[0]!==record[0] || !record[1].length){
    card.innerHTML='Daily price history unavailable. '+chartLink(t,'StockCharts')
    return
  }
  const series=dailySeries(record[1],dates)
  const end=series.at(-1), year=end.date.slice(0,4)
  const ytd=tape.dates.filter(d=>d.startsWith(year)&&d<=end.date).length
  const windows={'1M':21,'3M':63,'6M':126,YTD:ytd,'1Y':252,'2Y':504,'3Y':756}
  let range=series.length>=63?'3M':'1M'
  const pane=document.createElement('div'), modal=document.createElement('dialog')
  pane.className='pricePane'
  modal.id='priceZoom'
  modal.setAttribute('aria-label',t+' price chart')
  card.append(pane,modal)
  pane.innerHTML='<div class="priceBar"><div id="priceWindows">'+Object.keys(windows).map(k=>'<button>'+k+'</button>').join('')+'</div>'+
    '<div>'+chartLink(t,'StockCharts')+'<button id="studies" aria-expanded="false">Indicators</button><button id="overlay" aria-expanded="false">Compare</button><button id="zoom">⛶ Expand</button></div></div>'+
    '<div hidden id="studyMenu"><label><input type="checkbox" value="sma50"> SMA 50</label><label><input type="checkbox" value="sma200"> SMA 200</label><select aria-label="Chart study" id="studyChoice"><option value="">No study</option><option value="v">Volume</option><option value="rsi">RSI</option><option value="macd">MACD</option></select></div>'+
    '<div hidden id="compareMenu"><select id="chartPeer" aria-label="Compare price change"><option value="">No comparison</option><option value="SPY">S&P 500 · SPY (sampled)</option>'+Object.keys(by).sort().filter(k=>k!==t).map(k=>'<option>'+esc(k)+'</option>').join('')+'</select></div>'+
    '<div id="priceQuote"></div><div id="priceCanvas"></div><small id="priceSource"></small>'
  for(const [id,menu] of [['studies','studyMenu'],['overlay','compareMenu']]){
    $(id).onclick=()=>{
      $(menu).hidden=!$(menu).hidden
      $(id).setAttribute('aria-expanded',String(!$(menu).hidden))
    }
  }
  $('zoom').onclick=()=>{
    if(modal.open)return modal.close()
    modal.append(pane)
    modal.showModal()
    $('zoom').textContent='Close ×'
    $('zoom').focus()
    draw()
  }
  modal.onclose=()=>{
    if(!card.isConnected)return
    card.prepend(pane)
    $('zoom').textContent='⛶ Expand'
    $('zoom').focus()
    draw()
  }
  for(const btn of $('priceWindows').children)btn.onclick=()=>{range=btn.textContent;draw()}
  pane.onchange=draw
  function draw(){
    const box=$('priceCanvas'),quote=$('priceQuote'),source=$('priceSource')
    const n=windows[range],rows=series.slice(-n),peer=$('chartPeer').value
    for(const btn of $('priceWindows').children)btn.setAttribute('aria-pressed',String(btn.textContent===range))
    quote.textContent=''
    source.textContent=''
    if(n<2||rows.length!==n){
      box.textContent='Insufficient history for '+range+'. Available from '+dates[0]+' to '+end.date+'.'
      return
    }
    const notes=['Price only · excludes dividends']
    let other=[],indices=rows.map((_,i)=>i)
    if(peer==='SPY'){
      const spy=etf('SPY')
      if(!prior&&D.etf===end.date&&n>=3&&n<=126&&spy.px?.length===63){
        // Producer samples offsets −125, −123, …, −1. Include the separately reported close.
        indices=indices.filter(i=>(n-1-i)%2===1||i===n-1)
        other=indices.map(i=>i===n-1?spy.c:spy.px[63-(n-i)/2])
        notes.push('SPY sampled every other session plus latest close · dates inferred, fills possible')
      }else notes.push('SPY unavailable here · use 1M, 3M or 6M with current data')
    }else if(peer){
      const b=tape.bars[peer]
      if(!prior&&b&&b[1].length>=n&&b[0]===tape.dates.at(-b[1].length))other=b[1].slice(-n).map(r=>r[3])
      else notes.push(peer+' unavailable for this window')
    }
    if(other.some(v=>!Number.isFinite(v)||v<=0)){other=[];notes.push('Missing comparison prices')}
    if(!other.length)indices=rows.map((_,i)=>i)
    const data=indices.map(i=>rows[i]),base=data[0].c
    const pct=(v,b)=>100*(v/b-1),scale=v=>other.length?pct(v,base):v
    notes.unshift((prior?'Prior session only · ':'')+data[0].date+' – '+end.date)
    const lines=[[t,data.map(r=>scale(r.c)),'var(--trace)']]
    if(other.length)lines.push([peer,other.map(v=>pct(v,other[0])),'#9980e5'])
    for(const input of $('studyMenu').querySelectorAll('input:checked')){
      const values=data.map(r=>valid(r[input.value])?scale(r[input.value]):null)
      if(values.some(valid))lines.push([input.value.toUpperCase(),values,input.value==='sma50'?'#d68a20':'#528ade'])
      else notes.push(input.value.toUpperCase()+' unavailable')
    }
    const w=Math.max(260,box.clientWidth),h=modal.open?Math.max(200,innerHeight-265):w<550?182:240
    const x=i=>6+(w-80)*i/(data.length-1)
    let markup=''
    function plot(layers,top,height,unit){
      const vals=layers.flatMap(l=>l[1]).filter(valid)
      if(!vals.length){notes.push('Study unavailable');return}
      const lo=Math.min(...vals),hi=Math.max(...vals)
      const y=v=>top+height*(hi===lo?0.5:(hi-v)/(hi-lo))
      for(const v of new Set([lo,(hi+lo)/2,hi])){
        const label=Math.abs(v)>9999?(v/1e6).toFixed(1)+'M':v.toFixed(2)+unit
        markup+='<path stroke="currentColor" opacity=".13" d="M6 '+y(v)+'H'+(w-68)+'"/><text x="'+(w-2)+'" y="'+(y(v)+4)+'" text-anchor="end">'+label+'</text>'
      }
      layers.forEach(([name,a,color],i)=>{
        const path=a.map((v,j)=>valid(v)?(valid(a[j-1])?'L':'M')+x(j)+' '+y(v):'').join(' ')
        if(top===10&&!i)markup+='<defs><linearGradient id="wash" x2="0" y2="1"><stop stop-color="'+color+'" stop-opacity=".18"/><stop offset="1" stop-color="'+color+'" stop-opacity="0"/></linearGradient></defs><path fill="url(#wash)" d="'+path+' V'+(top+height)+' H6 Z"/>'
        markup+='<path fill="none" stroke="'+color+'" stroke-width="'+(i?1.6:2.1)+'" d="'+path+'"/>'
      })
    }
    plot(lines,10,h-20,other.length?'%':'')
    const study=$('studyChoice').value
    const studies=study?[[study,data.map(r=>r[study]),'var(--trace)']]:[]
    if(study==='macd')studies.push(['signal',data.map(r=>r.signal),'#d68a20'])
    if(study)plot(studies,h+12,68,'')
    const height=h+(study?94:0)
    box.innerHTML='<svg role="slider" aria-label="Inspect closing prices" tabindex="0" aria-valuemin="0" aria-valuemax="'+(data.length-1)+'" viewBox="0 0 '+w+' '+height+'">'+markup+'<path id="probe" stroke="currentColor" stroke-dasharray="3 4" opacity=".55"/></svg>'
    source.textContent=notes.join(' · ')
    const svg=box.firstChild
    let index
    function inspect(i){
      index=Math.max(0,Math.min(data.length-1,i))
      const r=data[index],delta=pct(r.c,base)
      $('probe').setAttribute('d','M'+x(index)+' 0V'+height)
      quote.innerHTML='<strong>'+esc(t)+' '+money(r.c)+'</strong> '+(delta>=0?'+':'')+delta.toFixed(2)+'% since start · '+esc(r.date)
      for(const [name,a,color] of [...lines.slice(1),...studies]){
        const v=a[index]
        quote.innerHTML+=' <b style="color:'+color+'">'+esc(name==='v'?'Volume':name)+' '+(valid(v)?v.toLocaleString('en-US',{maximumFractionDigits:2})+(other.length&&!studies.some(layer=>layer[1]===a)?'%':''):'—')+'</b>'
      }
      svg.setAttribute('aria-valuenow',index)
      svg.setAttribute('aria-valuetext',quote.textContent)
    }
    svg.onpointermove=svg.onpointerdown=e=>{
      const rect=svg.getBoundingClientRect()
      inspect(Math.round(((e.clientX-rect.left)*w/rect.width-6)*(data.length-1)/(w-80)))
    }
    svg.onpointerleave=e=>{if(e.pointerType==='mouse')inspect(data.length-1)}
    svg.onkeydown=e=>{
      const keys={ArrowLeft:index-1,ArrowRight:index+1,Home:0,End:data.length-1}
      if(Object.hasOwn(keys,e.key)){e.preventDefault();inspect(keys[e.key])}
    }
    inspect(data.length-1)
  }
  draw()
  let width=pane.clientWidth
  const observer=new ResizeObserver(()=>{
    if(!card.isConnected)return observer.disconnect()
    if(pane.clientWidth!==width){width=pane.clientWidth;draw()}
  })
  observer.observe(pane)
}
function context() {
  let [k, ...ts] = location.hash.slice(1).split("/"),
    h = $("content").querySelector("h1");
  if (!h) return;
  if(k==='company' && ts.length===1 && Object.hasOwn(by,ts[0]))companyChart(ts[0],h)
  let links = "";
  if (k === "learn") {
    guideLessons();
    return;
  }
  if (k === "sectors")
    h.insertAdjacentHTML(
      "afterend",
      note(
        "ETF rank orders sectors by their average 63-, 126- and 252-session changes, highest first. Monthly picks use completed month-ends. " +
          guideLink("sectors", "Why the lists differ"),
      ),
    );
  if (k === "company" && Object.hasOwn(by, ts[0]))
    links =
      jump(compare(ts), "Company Comparison") +
      jump("#industry/" + by[ts[0]].et, "Sector peers");
  if (["overview", "sectors", ""].includes(k))
    links = jump("#intelligence", "Sector Intelligence");
  if (["opportunities", "models", "lab", "watchlist"].includes(k))
    links =
      jump("#exposure", "Strategy Exposure") +
      jump("#compare", "Compare companies");
  if (k === "overview" || k === "") {
    for (let td of $("content").querySelectorAll("td"))
      if (sectors.includes(td.textContent.trim()))
        td.innerHTML = sec(td.textContent.trim());
  }
  if (links) h.insertAdjacentHTML("afterend", links);
}
function route() {
  if(location.hash === "#insiders"){
    nav.querySelectorAll("a").forEach(a=>a.setAttribute("aria-current",a.hash==="#insiders"?"page":"false"));
    menu(false);
    window.drawInsider(D, !!D.holdings);
    window.scrollTo(0,0);
    return true;
  }
  let [k, ...ts] = location.hash.slice(1).split("/"),
    title = {
      compare: "Company Comparison",
      intelligence: "Sector Intelligence",
      industry: "Sector research",
      exposure: "Strategy Exposure",
    }[k];
  if (typeof title !== "string") return false;
  nav
    .querySelectorAll("a")
    .forEach((a) =>
      a.setAttribute(
        "aria-current",
        a.hash === "#" + (k === "industry" ? "intelligence" : k)
          ? "page"
          : "false",
      ),
    );
  $("content").innerHTML =
    "<h1>" +
    title +
    "</h1>" +
    note(
      "Stocks " +
        esc(D.technical) +
        " · ETFs " +
        esc(D.etf) +
        " · Financial snapshot " +
        esc(D.fundamental) +
        " · Current ticker joins · Experimental descriptive research · " +
        all.filter((r) => r.cap).length +
        "/" +
        all.length +
        " usable caps. Requires ≥1M implied shares. Reviewed caps use dated issuer evidence or screened quotes. Original model scores retain source limitations.",
    ) +
    jump("#intelligence", "Sectors") +
    jump("#sectors", "ETF rotation") +
    jump("#opportunities", "Rankings") +
    jump("#exposure", "Exposure") +
    jump("#lab", "Quant Lab") +
    '<div id="eq"></div>';
  $("eq").textContent =
    "Unavailable selection. Use the navigation to choose a listed company or sector.";
  if (
    k === "compare" &&
    ts.length <= 4 &&
    ts.every((t) => Object.hasOwn(by, t)) &&
    unique(ts).length === ts.length
  )
    comparison(
      ts.length
        ? ts
        : ["NVDA", "AMD"].every((t) => by[t])
          ? ["NVDA", "AMD"]
          : all.slice(0, 2).map((r) => r.t),
    );
  if (k === "intelligence") { sectorsPage(); breadthPanel(sectorsData); }
  let g = sectorsData.find((x) => x.t === ts[0]);
  if (k === "industry" && g) { drillSector(g); breadthPanel([g]); }
  if (k === "exposure" && models[Number(ts[0] || 0)])
    exposure(Number(ts[0] || 0));
  window.scrollTo(0, 0);
  $("content").focus({ preventScroll: true });
  return true;
}
document.addEventListener("click", (e) => {
  const a = e.target.closest("a");
  if (
    a &&
    a.hash === location.hash &&
    ["#learn/compare", "#learn/sectors"].includes(a.hash)
  )
    guideLessons();
});
const before = window.onhashchange;
window.onhashchange = (e) => {
  if (!route()) {
    before(e);
    context();
  }
};
if (!route()) context();

})();

window.addEventListener("hashchange",explainPage);
explainPage();

;
window.labPaths={"434":[{"model":"Residual Momentum","period":"Monthly","size":10,"beta":1.02687979986753,"alpha":0.019278407310141427,"se":0.024303637871498227,"sortino":0.964697535335147,"calmar":0.32805735530444224,"turnover":[0.9990009990009989,1.998001998001998,1.9980019980019978,1.7985611510791368,1.8004947071977118,1.610313965705989,1.3994402239104355,1.9980019980019978,0.0,1.998001998001998,0.0,1.9980019980019976,1.6071231845763159,1.7985611510791373,1.998001998001998,1.7985611510791368,1.7985611510791366,1.7985611510791368,1.7985611510791366,1.9980019980019983,1.998001998001998,1.7985611510791364,0.0,1.9980019980019983,0.0,0.0,0.0,0.0,0.0,0.0,1.9980019980019985,0.0,1.998001998001998,1.7985611510791366,1.5991612015452996,1.7998349019952367,1.998001998001998,0.0,1.9980019980019983,1.8030370506155975,1.9980019980019983,1.6045193557350557,1.4038123410381806,1.812204174185326,1.998001998001998,1.7985611510791366,1.7985611510791366,1.4001590701071887,1.798561151079137,1.8089779630710685,1.9980019980019983,1.7985611510791364,1.7985611510791368,1.7985611510791366,1.7985611510791368,1.8051410740429823,1.6103828870953083,1.7985611510791366,1.9980019980019983,1.6026290264175338,1.804154997754493,1.9980019980019976,0.0,0.0,1.998001998001998,1.8078970092740458,1.998001998001998,1.7985611510791368,1.599040575654607,1.998001998001998,1.9980019980019983,1.5990405756546069,1.9980019980019978,1.599040575654607,1.7985611510791366,1.998001998001998,1.7985611510791364,1.6018242775640743,1.7985611510791366,1.9980019980019978,1.9980019980019983,0.0,1.998001998001998,0.0,1.9980019980019985,1.7985611510791368,1.8080953163375781,1.9980019980019978,1.7985611510791373,1.4002916784346104,1.7985611510791368,1.8070238095948237,1.802690171390059,1.3994402239104358,1.7985611510791364,0.0,0.0,1.7985611510791368,1.7985611510791366,0.0,1.798561151079137,1.6262538930480772,0.0,1.998001998001998,0.0,1.7985611510791366,1.998001998001998,1.611982880113206,1.798895310286316,1.7985611510791373,1.798561151079137,1.809407431525315,0.0,0.0,0.0,0.0,0.0,0.0,1.9980019980019978,1.6135083836775392,1.9980019980019976,1.9980019980019983,1.9980019980019976],"sectors":{"Communication Services":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.20449596,0.0,0.10012307,0.09700016,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0],"Consumer Discretionary":[0.18766695,0.10563076,0.19939043,0.19979417,0.10655692,0.19916572,0.10583729,0.0,0.0,0.20828062,0.21816737,0.30011518,0.37578328,0.29593512,0.0,0.10067083,0.20697872,0.09953487,0.10448371,0.29109946,0.19660561,0.30302832,0.30447813,0.09062335,0.08557441,0.09128877,0.09882156,0.08441526,0.08251347,0.08340732,0.09390572,0.09838779,0.0,0.19703206,0.0,0.09339967,0.0,0.0,0.0,0.0,0.26056486,0.11693151,0.11359664,0.21083278,0.0,0.29788499,0.40010983,0.09766407,0.20089919,0.19462066,0.09801958,0.18858469,0.20546259,0.0,0.10157683,0.09600114,0.09980637,0.20668047,0.51232362,0.40412308,0.10071518,0.30790673,0.31208771,0.30917433,0.0,0.20845673,0.0,0.0,0.19630552,0.10031178,0.10025288,0.0,0.09932339,0.0,0.39710693,0.0,0.0,0.0,0.0,0.09978981,0.30563486,0.30917272,0.40886853,0.40352791,0.10087752,0.0,0.21525454,0.09641738,0.19634368,0.10251763,0.28092191,0.09135518,0.0,0.09671475,0.09720357,0.09298799,0.0933274,0.19124996,0.0,0.0,0.0,0.09887038,0.09624088,0.2355749,0.21883112,0.0,0.10217341,0.10111109,0.10201526,0.0,0.11289021,0.09769,0.09206161,0.08888819,0.08699407,0.09046831,0.09591148,0.10401649,0.19789479,0.21540992,0.09269244,0.09488177,0.06809324],"Consumer Staples":[0.09977419,0.0,0.10516775,0.0954213,0.10773413,0.0,0.0,0.10586989,0.10558871,0.1986863,0.18676959,0.0,0.0,0.0,0.0,0.20527782,0.10148643,0.09801399,0.10366751,0.0,0.10508529,0.18972723,0.190619,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.30864993,0.2895805,0.09664283,0.0,0.0,0.0,0.10682856,0.10734781,0.09837288,0.31031251,0.0,0.0,0.0,0.0,0.19164181,0.0,0.0,0.19192628,0.0,0.09805519,0.0,0.0,0.10085102,0.09829514,0.09469957,0.0,0.0,0.20391623,0.0981185,0.0,0.09798755,0.0,0.0,0.0,0.0,0.09630931,0.0,0.0,0.0,0.19670016,0.19769126,0.0,0.32063576,0.31496756,0.0,0.09656298,0.0,0.0,0.0,0.19536089,0.0974666,0.09748077,0.0,0.0,0.0,0.10458045,0.0,0.19087629,0.0,0.0,0.0,0.0,0.09659819,0.10154752,0.0,0.0,0.0,0.10464161,0.09990914,0.10326627,0.0,0.10495851,0.10054848,0.27912476,0.28373449,0.0,0.09930015,0.20371092,0.09310171,0.0,0.10653234,0.09826647,0.0925072,0.08784548,0.09294441,0.08029412,0.0871978,0.09162676,0.0,0.0,0.0,0.10255879,0.0],"Energy":[0.0,0.0,0.09142477,0.0,0.0,0.10180661,0.0,0.07895905,0.08162867,0.0,0.0,0.0986433,0.10668482,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.20016091,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09846034,0.0,0.0,0.0,0.10440291,0.18176589,0.10076878,0.100339,0.0,0.0,0.099096,0.0,0.0,0.10384305,0.2890094,0.09549857,0.10320217,0.21287789,0.0,0.11508039,0.30485554,0.30249393,0.0,0.18692092,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09565292,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10079358,0.09990431,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09089689,0.0,0.0,0.0,0.0,0.0,0.09777559,0.10074445,0.09552436,0.0,0.0,0.0,0.09942783,0.10027911,0.10796067,0.19828448,0.18489463,0.19396318,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10050995,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.18869632,0.18610674,0.0,0.28496191,0.0],"Financials":[0.0,0.10062926,0.20688564,0.0,0.29249113,0.10273175,0.10526542,0.20491118,0.20531812,0.09812709,0.10742702,0.20514439,0.10092119,0.19967117,0.0,0.0981192,0.1007408,0.18710306,0.0,0.09908138,0.10719273,0.20938969,0.21244215,0.32344736,0.30927418,0.28983789,0.28283243,0.28143186,0.29836599,0.29444879,0.20245965,0.20958852,0.09852134,0.31390893,0.19459855,0.41280243,0.09806456,0.09719761,0.29932215,0.30426378,0.0,0.19755361,0.29642912,0.38768744,0.20333275,0.0,0.10216323,0.0,0.09397689,0.0,0.0,0.0,0.20117167,0.29247963,0.19284359,0.30596711,0.0,0.10187028,0.09533358,0.19631007,0.19625705,0.0,0.0,0.0,0.09557079,0.19756418,0.0,0.20172869,0.40530642,0.0,0.10163844,0.19267836,0.0,0.09610666,0.09804742,0.20041807,0.09946348,0.10032946,0.09965927,0.0,0.09836609,0.10454838,0.0,0.0,0.29312275,0.19256514,0.0,0.0,0.0,0.0,0.09507457,0.29901827,0.0,0.0,0.0,0.0,0.0,0.09991533,0.0,0.0,0.09456067,0.20118198,0.2033002,0.19348877,0.19851152,0.21553768,0.10029803,0.09870553,0.09460478,0.0,0.289613,0.21154093,0.2433907,0.25053294,0.23777777,0.23500616,0.21488323,0.21733681,0.1073117,0.09919961,0.0,0.0,0.3219078],"Health Care":[0.52098996,0.10060918,0.09153326,0.19960055,0.10198218,0.0,0.18560617,0.10544625,0.11200096,0.0,0.0,0.1895484,0.2007256,0.09446702,0.50696857,0.21200603,0.0,0.31707387,0.20054195,0.10108352,0.09693496,0.0,0.0,0.19792388,0.18946075,0.1821791,0.19085718,0.20307549,0.21858756,0.2263935,0.09247263,0.09707265,0.19804626,0.10088578,0.19756642,0.0,0.10363726,0.10151641,0.30161405,0.0,0.17734584,0.10647881,0.1909601,0.0,0.0,0.09791772,0.09527655,0.19403114,0.20244555,0.09764628,0.48087084,0.0,0.0973391,0.09706457,0.0,0.09737411,0.39778375,0.10132293,0.0,0.19245866,0.31048614,0.10241244,0.10461489,0.09809066,0.31695487,0.10093399,0.40076698,0.40551329,0.0,0.18541842,0.0,0.20589358,0.48111945,0.20175932,0.19080813,0.19842155,0.0,0.40382605,0.20413293,0.19831848,0.20535839,0.19991883,0.0,0.0,0.09901477,0.19131036,0.29363919,0.31286901,0.20117879,0.61593772,0.18845253,0.21269097,0.0,0.09296293,0.19837708,0.19626646,0.20854781,0.0,0.17876661,0.18334674,0.21225831,0.21093072,0.21270307,0.10051228,0.0995123,0.28573048,0.30658386,0.0,0.10748453,0.09515079,0.19477631,0.39024614,0.39032373,0.39221389,0.39835376,0.40654813,0.41179776,0.39773482,0.0,0.19576476,0.39730474,0.20547005,0.0],"Industrials":[0.09202246,0.0,0.20337728,0.20642077,0.09242135,0.0,0.10452586,0.1924457,0.19756821,0.0,0.0,0.20654872,0.10361284,0.09517174,0.10810545,0.19691003,0.19356693,0.20022424,0.20420639,0.41378207,0.0,0.20294695,0.19576121,0.09679719,0.10864075,0.10554425,0.09560106,0.08893825,0.08323936,0.07687412,0.09936189,0.10156551,0.09414413,0.18940204,0.09699482,0.2029652,0.0,0.0,0.19628802,0.0,0.37362113,0.2026296,0.10267961,0.0960397,0.10365397,0.19881556,0.19937104,0.1966494,0.10950069,0.30206552,0.10398484,0.0965165,0.10066826,0.19460657,0.20246886,0.0,0.20202388,0.19928916,0.2942243,0.20710819,0.0,0.29657903,0.29411551,0.28647046,0.28931921,0.10183454,0.10473046,0.10199802,0.29610712,0.21199149,0.19895708,0.19546539,0.0,0.0,0.0,0.29511476,0.20018587,0.09742623,0.29521429,0.11090683,0.29317406,0.28887929,0.10863434,0.10555739,0.21233843,0.09837819,0.18317353,0.0,0.0,0.0,0.0,0.19990269,0.31003419,0.19619324,0.51753598,0.5245206,0.50795729,0.40173899,0.30170252,0.28969416,0.09909164,0.0,0.0,0.09741402,0.10083745,0.0,0.0,0.0,0.19740663,0.20000712,0.0,0.1040373,0.10044475,0.10125762,0.10096681,0.11879437,0.11654295,0.11540717,0.2004877,0.19715079,0.10227494,0.0,0.60999896],"Information Technology":[0.0,0.39025379,0.10222087,0.09960681,0.20397719,0.40094676,0.40645953,0.0,0.0,0.39918888,0.39332122,0.0,0.11227227,0.21747263,0.38492598,0.18701608,0.29803055,0.0,0.38710044,0.09495358,0.10941437,0.0,0.0,0.19142283,0.20772447,0.23603949,0.23491222,0.23984866,0.20569294,0.2097646,0.0,0.0,0.20668705,0.19877119,0.20420603,0.19364133,0.69146961,0.69393817,0.0,0.1031807,0.0,0.27606748,0.18116456,0.20871644,0.30321593,0.40538173,0.20307935,0.21588606,0.10416829,0.21211379,0.10604517,0.19314433,0.0,0.09891227,0.10355561,0.10259451,0.10298786,0.0,0.0,0.0,0.1941528,0.0,0.0,0.0,0.10585005,0.09899658,0.29361826,0.19510708,0.10228095,0.20776587,0.20750345,0.40596267,0.0989214,0.10249856,0.0,0.0979917,0.1087033,0.19733221,0.30436548,0.10629046,0.0,0.0,0.48249713,0.4909147,0.09753301,0.1142426,0.10008233,0.29917952,0.19917276,0.17898213,0.435551,0.0,0.20443517,0.4170572,0.18688337,0.18622495,0.1901675,0.10302628,0.21218224,0.20754374,0.202413,0.10064538,0.09760082,0.09388527,0.09857313,0.49873184,0.10026368,0.08950231,0.30582497,0.60471902,0.09867802,0.09821917,0.081272,0.07926188,0.08296318,0.06888891,0.07366679,0.07387795,0.30560949,0.10636819,0.40772788,0.20366868,0.0],"Materials":[0.0,0.10541856,0.0,0.19915641,0.0948371,0.19534916,0.09230573,0.10332785,0.0993803,0.0,0.0,0.0,0.0,0.09728233,0.0,0.0,0.09919657,0.09804995,0.0,0.0,0.18460613,0.09490781,0.09669951,0.0997854,0.09932543,0.0951105,0.09697556,0.10229047,0.11160068,0.10911166,0.20315018,0.20380504,0.20778891,0.0,0.20817383,0.09719137,0.0,0.0,0.0,0.10047712,0.0,0.0,0.11516997,0.0,0.09905954,0.0,0.0,0.0,0.0,0.0,0.10787742,0.20669077,0.0,0.0,0.0,0.09556919,0.19739814,0.0,0.0,0.0,0.10040129,0.20415216,0.20149542,0.21628562,0.19230508,0.19590467,0.20088431,0.0,0.0,0.09781228,0.0,0.0,0.0,0.0,0.0,0.0,0.18879481,0.10118174,0.09662803,0.0,0.0,0.0,0.0,0.0,0.19711352,0.0,0.0,0.0,0.09897351,0.0,0.0,0.0992573,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0898578,0.09851841,0.09564337,0.0,0.0,0.0,0.29138088,0.19910841,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10845879,0.0],"Real Estate":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.18841424,0.10345775,0.11149094,0.19621895,0.0,0.0,0.28933353,0.0,0.0,0.0,0.0,0.0,0.20802637,0.09818545,0.10065779,0.30433126,0.10256251,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10716038,0.10818842,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10336579,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0],"Utilities":[0.09954644,0.19745844,0.0,0.0,0.0,0.0,0.0,0.20904007,0.19851503,0.09571711,0.0943148,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09816948,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.08769939,0.0,0.0,0.09672364,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10218582,0.29450736,0.10356143,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.08894964,0.08768647,0.08997892,0.0,0.0,0.0,0.0,0.0,0.0,0.19395689,0.0,0.0,0.09625366,0.21057976,0.0,0.10584001,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10966495,0.0,0.0,0.0,0.0,0.0,0.288188,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.1035341,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09956212,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0]}},{"model":"Residual Momentum","period":"Monthly","size":25,"beta":1.033176814534876,"alpha":0.011207607220570322,"se":0.020252920487349883,"sortino":0.9525199225573822,"calmar":0.30498020492144334,"turnover":[0.9990009990009989,1.680246637339546,1.3693163479418493,1.7614584263350872,1.6821886589526656,1.375611706581603,1.360788953179681,1.6008718892802736,0.0,1.8384556972143402,0.0,1.9980019980019976,1.5257348186160358,1.3674237791760189,1.526448333796756,1.8395589670873334,1.5268007803789496,1.8408319454083688,1.4439543780681479,1.603209592555211,1.8386078254682772,1.8574773431410483,0.0,1.9182352235942939,0.0,0.0,0.0,0.0,0.0,0.0,1.83845569721434,0.0,1.9182352235942934,1.83845569721434,1.526347887555967,1.6121539517167742,1.919639696722076,0.0,1.9980019980019974,1.6001662695198748,1.5192100107943873,1.3763338312558095,1.5998961305900619,1.3679282751265995,1.7643767299568518,1.521501029132773,1.7586634158039893,1.6835265639511843,1.6790250306067052,1.6052696663794725,1.7648234697646437,1.8400569177534782,1.8396122272442275,1.5202872841883708,1.83845569721434,1.8396694187857452,1.692493482421272,1.5990405756546069,1.9182352235942937,1.6841692742912135,1.7607849650909693,1.602344045063922,0.0,0.0,1.9980019980019985,1.688124531836829,1.683543847716484,1.6789604784907437,1.6789267767606526,1.607553192206117,1.6796628581373274,1.5197307647689606,1.6034719214140196,1.7643909077865814,1.6034132425621677,1.6846219976494743,1.7606859047088306,1.5256264515766456,1.758663415803989,1.8431234863923323,1.8384556972143402,0.0,1.8384556972143398,0.0,1.9182352235942934,1.7657051169172295,1.685842131931262,1.8418917194939641,1.5990405756546076,1.523413746656214,1.6055286819956793,1.7727792912976472,1.9182352235942932,1.5217856280129225,1.679379540522901,0.0,0.0,1.83845569721434,1.6079354302921305,0.0,1.9182352235942932,1.6904130699121012,0.0,1.918235223594293,0.0,1.9182352235942934,1.83845569721434,1.763053722163496,1.6123511811512519,1.7601233590084484,1.9195474046606158,1.7624085881794693,0.0,0.0,0.0,0.0,0.0,0.0,1.9980019980019983,1.6058126390858412,1.6915144254926866,1.6871244894384436,1.9182352235942937],"sectors":{"Communication Services":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.08478723,0.08184693,0.08213346,0.0,0.03964941,0.03922979,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0800692,0.0,0.08310439],"Consumer Discretionary":[0.07583082,0.08182577,0.2006512,0.1208004,0.04306276,0.15306434,0.164891,0.03964628,0.03943812,0.08413461,0.08780199,0.19857259,0.22450727,0.16126167,0.07906068,0.03993541,0.16157154,0.12271634,0.21298997,0.28032858,0.16148149,0.12123989,0.12117456,0.15404728,0.14816826,0.15328595,0.15663591,0.15499611,0.14942714,0.14532306,0.07621616,0.08130299,0.03865882,0.24188096,0.20487435,0.03768422,0.07854956,0.07277668,0.04126289,0.0,0.18292906,0.12585058,0.08420029,0.16678622,0.07666565,0.3236827,0.19820002,0.1181349,0.19590917,0.16322747,0.11885675,0.15474914,0.08128696,0.07880923,0.08235458,0.07628988,0.12168693,0.16175803,0.28437519,0.20413435,0.07571373,0.16802255,0.17187406,0.16556492,0.0,0.12466622,0.0,0.07849186,0.15815878,0.23682738,0.15765474,0.08125905,0.07373088,0.11320097,0.31688083,0.07414375,0.03906971,0.03995754,0.0,0.08139795,0.20119596,0.21307645,0.27761541,0.27646426,0.0779554,0.11677702,0.16843734,0.03872246,0.31851104,0.12348651,0.15628398,0.0372376,0.04205025,0.11897987,0.16595995,0.16794191,0.16943577,0.11986955,0.07862211,0.07950112,0.1533111,0.11924999,0.11849318,0.1741177,0.16929085,0.0805409,0.0844566,0.19809717,0.07877736,0.08047267,0.0456562,0.07845047,0.07646528,0.07558283,0.07518276,0.07521566,0.07623144,0.08168163,0.1221322,0.16289993,0.19483752,0.15000261,0.09749749],"Consumer Staples":[0.20045082,0.0,0.08168278,0.15086821,0.08245055,0.12406701,0.1189147,0.08240558,0.0838576,0.080259,0.07516588,0.04070115,0.03880851,0.0,0.0,0.16085125,0.08523037,0.03965674,0.04102093,0.04390961,0.16973056,0.18774251,0.1869947,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.16441969,0.15384834,0.07860535,0.04204186,0.0,0.0,0.08207069,0.08117489,0.11884757,0.20296149,0.0369119,0.0,0.0,0.0413239,0.11690161,0.0,0.0,0.15622901,0.03901931,0.07878241,0.0,0.03708519,0.12109415,0.11417867,0.03861654,0.0,0.03963701,0.15670641,0.0387647,0.0,0.07932728,0.08143168,0.08229646,0.08253181,0.0,0.07556013,0.04258013,0.08184072,0.07944523,0.11729746,0.08027975,0.08354589,0.13180506,0.16662749,0.0,0.03836692,0.08212168,0.07543388,0.03901458,0.19201334,0.0388415,0.03941798,0.0,0.0,0.07211168,0.08178959,0.07652459,0.1921071,0.04102332,0.0,0.07445034,0.0,0.03922005,0.04064215,0.0,0.0,0.0,0.08075743,0.15305044,0.15633203,0.03782929,0.08412028,0.08004545,0.19481277,0.19880825,0.0,0.11493899,0.12237863,0.07417539,0.0,0.04308489,0.07639301,0.0705927,0.06622749,0.06759985,0.06000404,0.06089035,0.06540673,0.07315407,0.03831058,0.08062651,0.04130304,0.0],"Energy":[0.0,0.03982085,0.03635727,0.0,0.0386891,0.08213613,0.0393987,0.03095626,0.03250987,0.0,0.0,0.03987171,0.17439618,0.04097418,0.03981552,0.07735865,0.0,0.0,0.0,0.0,0.12182896,0.0,0.0,0.0413264,0.04162679,0.0402986,0.04061269,0.04411269,0.04390257,0.04073352,0.0426476,0.04304381,0.12444364,0.03977265,0.11842331,0.04005715,0.04496882,0.04957171,0.07941917,0.11003395,0.11421843,0.07905794,0.0,0.0,0.08125761,0.04166347,0.0,0.12240011,0.19550302,0.07714794,0.04107353,0.20947658,0.12425901,0.12932277,0.12431384,0.16050661,0.0,0.1122893,0.0,0.0,0.0,0.0,0.0,0.0,0.07324298,0.07722868,0.0,0.07770529,0.0,0.04233768,0.0,0.0,0.04129378,0.0,0.03891708,0.0,0.0779353,0.16251189,0.0,0.04616146,0.0,0.0,0.04650025,0.04873511,0.0,0.03630433,0.0,0.0,0.0,0.0,0.0,0.11777893,0.08399716,0.03823151,0.04076598,0.04312689,0.04311421,0.1578713,0.08103469,0.0866799,0.1206362,0.19645291,0.20023087,0.0,0.0,0.0,0.03922466,0.0,0.0,0.03473547,0.08191374,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0749882,0.0746595,0.03909651,0.18950677,0.0],"Financials":[0.0,0.07653441,0.20020119,0.0,0.31370321,0.08427664,0.07831916,0.27908683,0.27461715,0.08121026,0.08467741,0.28849385,0.03939797,0.15634336,0.08063558,0.1632162,0.08255749,0.11705129,0.04146232,0.07840717,0.16493149,0.20175344,0.20321683,0.28776466,0.27752744,0.26989051,0.2701756,0.26974759,0.28053437,0.28522846,0.11919664,0.12189637,0.11980641,0.28503998,0.19325667,0.36467654,0.07936085,0.07919967,0.24345746,0.23980167,0.12115544,0.12065684,0.39765222,0.15270908,0.08346591,0.0,0.24168174,0.12346454,0.07506021,0.1190561,0.08782861,0.0,0.15911824,0.19627358,0.07863766,0.1989192,0.15893506,0.16282323,0.15490823,0.15751181,0.11764785,0.08497859,0.08551243,0.085526,0.23702583,0.20514614,0.04028883,0.19845992,0.28149032,0.03997846,0.12075014,0.15786014,0.03308939,0.12163255,0.08006158,0.11747144,0.07799425,0.11479222,0.15490188,0.0,0.11845799,0.12244909,0.0,0.0,0.23418008,0.11794208,0.03930794,0.08104848,0.08092802,0.08169147,0.03906029,0.31535455,0.12314269,0.08063463,0.0,0.0,0.0,0.1582381,0.0,0.0,0.07775552,0.15605793,0.15358596,0.15727737,0.15833,0.16940935,0.07854013,0.1595625,0.11233114,0.07978134,0.349925,0.12668854,0.13886454,0.140227,0.1350746,0.13029746,0.12215391,0.11999731,0.16828388,0.08026829,0.04221295,0.11992496,0.28760253],"Health Care":[0.25213766,0.11606827,0.19819569,0.20094182,0.21884428,0.12204679,0.18914801,0.16390787,0.16762968,0.11744787,0.11140727,0.07661564,0.19721334,0.27925259,0.24516954,0.16929304,0.15527355,0.32042437,0.19349549,0.07712776,0.08223126,0.03643079,0.03710443,0.11724889,0.11273326,0.10775098,0.11184257,0.11598282,0.12637554,0.13249211,0.11308295,0.11631126,0.15924876,0.08088461,0.15904799,0.07618937,0.11952628,0.1169086,0.23781757,0.04063916,0.19673684,0.12244808,0.15573415,0.0829414,0.11839292,0.12020676,0.11346581,0.15785169,0.20491207,0.04035328,0.42599404,0.08056858,0.12032998,0.0393053,0.2296128,0.17192664,0.15610643,0.12650177,0.16835616,0.23239178,0.16213035,0.04118713,0.04256516,0.03881586,0.25631489,0.1238089,0.31999393,0.24095583,0.04054524,0.07295541,0.0,0.1227092,0.35710886,0.20105163,0.11672871,0.19761238,0.08054796,0.32419798,0.12238817,0.11985582,0.23840564,0.2237086,0.14889684,0.15027248,0.11771505,0.15761632,0.39781642,0.20701531,0.12090672,0.36353095,0.07742354,0.16926001,0.11609452,0.19587211,0.07769136,0.07601162,0.07971628,0.15943213,0.23635787,0.24276074,0.16795579,0.20685696,0.20711769,0.16004254,0.16358712,0.15633451,0.20607295,0.04134292,0.12780606,0.11721456,0.07877341,0.1907834,0.19816008,0.20156227,0.20435216,0.21822822,0.22239373,0.21076671,0.0,0.19641196,0.27867678,0.20689245,0.04076689],"Industrials":[0.11623887,0.08712892,0.12021739,0.28350331,0.03735016,0.0818811,0.17179517,0.11397237,0.11886729,0.07767718,0.07599029,0.1562381,0.15998925,0.11708639,0.2419456,0.15700364,0.2745697,0.20093818,0.11878736,0.32093196,0.03705544,0.25087704,0.2549734,0.2013924,0.21424145,0.21471852,0.20864726,0.2050783,0.19803084,0.18773248,0.23379291,0.23859519,0.15480897,0.15321536,0.0388905,0.16295319,0.20018319,0.2063909,0.20293058,0.07988624,0.276729,0.28372028,0.16505176,0.18920415,0.16505945,0.2341228,0.16148922,0.20026964,0.0815077,0.28152607,0.08404795,0.15954417,0.11745384,0.19716941,0.20201179,0.0758743,0.24140279,0.20145692,0.23173446,0.28208532,0.0830554,0.19909783,0.19718696,0.19290005,0.19354063,0.08083137,0.12103871,0.24395992,0.19599109,0.3336901,0.16012754,0.15406922,0.043807,0.04167255,0.03886727,0.27915934,0.08145829,0.03935001,0.27810019,0.12793336,0.15439462,0.15487173,0.08820541,0.08687952,0.25507228,0.07949301,0.07361907,0.07864842,0.0,0.07910148,0.1533627,0.19918782,0.19774163,0.27603033,0.56786193,0.56656936,0.56476628,0.24099671,0.16324778,0.15558871,0.0406942,0.11682009,0.12276803,0.07994898,0.08089543,0.11526068,0.12041638,0.03730818,0.20324762,0.20178856,0.11973574,0.24514058,0.23788889,0.23940991,0.23701159,0.23854189,0.24058109,0.24711139,0.19656597,0.23723371,0.04090787,0.04000704,0.32778681],"Information Technology":[0.07621653,0.36207646,0.16269448,0.0805916,0.11604086,0.1976282,0.16191147,0.08537154,0.08585233,0.32297017,0.32815566,0.11925943,0.16568748,0.16751255,0.27466262,0.19297893,0.16144074,0.118638,0.30933172,0.15994221,0.08519199,0.0,0.0,0.11882093,0.12359074,0.13709393,0.13588926,0.1346785,0.12168134,0.1271081,0.04207527,0.04254216,0.12001335,0.11569349,0.16290209,0.19746917,0.35674302,0.35675676,0.07626477,0.16114656,0.0,0.14837049,0.15264182,0.25062813,0.27841151,0.24101997,0.24581272,0.1216501,0.2080885,0.23990672,0.11608225,0.15926528,0.15994218,0.08215138,0.19980951,0.27914602,0.16108749,0.07846435,0.04379894,0.0,0.23340622,0.12679947,0.12294504,0.13217284,0.12403677,0.15561757,0.39824697,0.07858646,0.08229042,0.08174832,0.2447829,0.31890266,0.27541666,0.08047856,0.08103413,0.1179039,0.08507726,0.07970159,0.32964433,0.04299273,0.2487043,0.24647615,0.39407522,0.39535472,0.16473309,0.08725569,0.12164933,0.16128976,0.19785933,0.14782369,0.34062815,0.03999973,0.12369559,0.20723872,0.07319002,0.07212266,0.07269051,0.04169472,0.20763371,0.20031652,0.20598331,0.08087996,0.07926234,0.03845016,0.04010182,0.31172424,0.12024185,0.11583704,0.16192576,0.44635799,0.12051497,0.12265839,0.11213802,0.11295154,0.11505574,0.10600893,0.10504195,0.10239168,0.2862465,0.12928475,0.24357266,0.08202256,0.04040769],"Materials":[0.07551008,0.08139695,0.0,0.16329465,0.14985908,0.15489979,0.07562178,0.04051017,0.03957973,0.08042243,0.08304368,0.08024753,0.0,0.07756925,0.0,0.0,0.07935662,0.08057508,0.0,0.03935271,0.13523648,0.08619073,0.07980099,0.07939945,0.08211206,0.07696151,0.07619671,0.07540398,0.08004821,0.08138227,0.12413454,0.12405086,0.16517932,0.0414711,0.08346822,0.08203194,0.03859759,0.03722079,0.0,0.03901346,0.0,0.07655265,0.04471976,0.07830794,0.04066288,0.03930431,0.03935049,0.0,0.0,0.0,0.08260407,0.1185766,0.0,0.0,0.04464328,0.03733736,0.1211443,0.0,0.04064916,0.0,0.16526794,0.08210372,0.08198341,0.08558727,0.07669812,0.15714101,0.07785143,0.0,0.03575015,0.0751652,0.0,0.08165384,0.0,0.0,0.03965257,0.0919884,0.15522975,0.12831835,0.03932927,0.0,0.0,0.0,0.04470686,0.04229392,0.07823241,0.0,0.03910839,0.04074865,0.11779004,0.08300449,0.03809348,0.08117813,0.0,0.0,0.07453076,0.07422755,0.07027696,0.04114005,0.03723567,0.03575144,0.03690212,0.03956189,0.03849649,0.03911078,0.03869094,0.08194309,0.15426151,0.07996961,0.03686035,0.0,0.0,0.03867354,0.03747197,0.03901054,0.03835775,0.03834997,0.03790218,0.04233271,0.03977954,0.0403483,0.0,0.08888319,0.0],"Real Estate":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.07641534,0.04139897,0.04429817,0.15754653,0.0,0.03662158,0.27365052,0.0,0.0,0.0,0.0,0.0,0.24485811,0.0394616,0.12246274,0.12298153,0.1213614,0.03977219,0.04000321,0.07925938,0.04237068,0.0,0.0,0.0,0.0,0.04281773,0.04306954,0.07618899,0.0,0.0,0.11845016,0.11270716,0.0,0.0,0.16337047,0.1263042,0.0,0.12116626,0.08072256,0.08732496,0.08641637,0.09021741,0.09429364,0.09436565,0.08939808,0.0,0.0,0.0,0.04285413,0.0],"Utilities":[0.20361523,0.15514838,0.0,0.0,0.0,0.0,0.0,0.1641431,0.15764821,0.15587849,0.15375782,0.0,0.0,0.0,0.03871047,0.03936289,0.0,0.0,0.08291221,0.0,0.04231235,0.1157656,0.11673509,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.08443424,0.07840901,0.03923537,0.0,0.03913687,0.03893842,0.0,0.0,0.0,0.12651747,0.07131935,0.04334315,0.0,0.03809919,0.03918246,0.0,0.0,0.0,0.0,0.0,0.0435128,0.08073445,0.11651565,0.16278965,0.0,0.0,0.0,0.0,0.03741316,0.12387674,0.08345123,0.21637901,0.21563647,0.21690125,0.03914077,0.0,0.0,0.0,0.12632877,0.0,0.23640493,0.0,0.04374837,0.19892091,0.24645887,0.03905569,0.16301927,0.03573655,0.0,0.11599482,0.0,0.0,0.0,0.0,0.0,0.07796385,0.04407531,0.07795707,0.0,0.0,0.08092533,0.0,0.19479874,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.08274348,0.0,0.0,0.03778954,0.03758843,0.0,0.0,0.0,0.07857212,0.0,0.0,0.0404895,0.04109357,0.03861206,0.03714814,0.03906018,0.0404397,0.04091375,0.03884965,0.04058297,0.0,0.03860324,0.12283421]}},{"model":"Residual Momentum","period":"Monthly","size":50,"beta":1.0512835482669598,"alpha":0.0046008276412342185,"se":0.014689392395430075,"sortino":0.9327559736513653,"calmar":0.30030569905083193,"turnover":[0.999000999000999,1.4906168114606175,1.4109722487659502,1.523780627870289,1.5651520716211222,1.190384442824758,1.2853967471357541,1.6418809526238878,0.0,1.5599442170727627,0.0,1.718809765555581,1.3283584669694468,1.2444908967465678,1.450158376299305,1.6794266790660572,1.289761677702098,1.5301911190384747,1.171500417586388,1.376513655664101,1.568928668840323,1.6542153706655172,0.0,1.8783470545919592,0.0,0.0,0.0,0.0,0.0,0.0,1.6394653496159768,0.0,1.7586634158039889,1.4897152305282824,1.610004099494002,1.5293680106713552,1.6034309585748308,0.0,1.638951071314359,1.3217675353023013,1.2851794185766694,1.1160811155717776,1.4445909031028563,1.2128820160990494,1.369723254924173,1.326982560181224,1.5617556352806974,1.5657927433874697,1.6028351118931572,1.525576122250053,1.4867855508862526,1.5289481575791564,1.8385858291130441,1.4849118838167825,1.5667606025119698,1.4509293883908854,1.6468418554444995,1.4803599934602067,1.5637461557257977,1.6046120077393875,1.3667666672874643,1.444916161533108,0.0,0.0,1.8009963525513075,1.418573493378677,1.3223676406264135,1.2513900243591927,1.6029418821672057,1.4444255912614756,1.368427298450505,1.2831280724914977,1.5645833777084772,1.602293460564311,1.4869494871650568,1.7617203101321974,1.7597443567498086,1.5311113918407364,1.5598791557374538,1.5277683206093586,1.7994464265409906,0.0,1.6788583763041132,0.0,1.8384556972143402,1.6833611743454084,1.5255044704986631,1.4836572204089273,1.4020886412178575,1.4439867289037445,1.4518649952860432,1.6512239461898193,1.643713659340745,1.287583609931315,1.44456786956227,0.0,0.0,1.6408538867371898,1.6043024302455848,0.0,1.7586634158039895,1.5318527781202123,0.0,1.8384556972143398,0.0,1.7985611510791373,1.6835248366872815,1.4070036879278063,1.4922319676455509,1.6058556924364888,1.8037215543853549,1.5225648145960924,0.0,0.0,0.0,0.0,0.0,0.0,1.883039518319889,1.206025709150791,1.6074941194329402,1.685452035758381,1.5619071671817115],"sectors":{"Communication Services":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0421536,0.07909136,0.06081359,0.0,0.05808039,0.02000687,0.02108545,0.02254745,0.02188721,0.02118907,0.02282392,0.02277659,0.0254835,0.02037106,0.01985976,0.08043943,0.0,0.06259848],"Consumer Discretionary":[0.08036798,0.12387276,0.12213132,0.1441697,0.06079558,0.15272445,0.14344456,0.01998824,0.01972686,0.10514486,0.11004706,0.13357328,0.15576421,0.07940978,0.1006933,0.10080443,0.18905963,0.14574158,0.19132484,0.20408114,0.17960233,0.08288672,0.08068224,0.11716129,0.11488258,0.11991382,0.12259733,0.12147259,0.12202862,0.11603066,0.14048219,0.14315742,0.09855193,0.16471872,0.17853288,0.05922032,0.0988212,0.09562609,0.04092969,0.06186816,0.13133596,0.16365762,0.04199406,0.14290487,0.07873242,0.20092542,0.18218616,0.05966933,0.15632454,0.20742186,0.1576266,0.21384943,0.040609,0.05966607,0.10187189,0.07807285,0.12015089,0.20359761,0.20646501,0.18170745,0.19708771,0.1686973,0.17297889,0.16923459,0.05915055,0.08197073,0.08572565,0.15919997,0.15736489,0.22264718,0.13814373,0.06144058,0.07810167,0.14335959,0.25559749,0.07690316,0.03712664,0.03959615,0.06033625,0.08085872,0.20058832,0.20651159,0.17706406,0.17492833,0.03923155,0.07916523,0.14563524,0.07935855,0.28111772,0.13931179,0.11865646,0.05959972,0.09958054,0.13655517,0.14620934,0.14685374,0.14856133,0.20417223,0.1214251,0.12408024,0.09663183,0.11764052,0.11473889,0.12909021,0.12807127,0.15491369,0.06279562,0.16279574,0.0775902,0.05955623,0.06312426,0.11769998,0.11298814,0.11552568,0.11687726,0.11214287,0.11616586,0.12016804,0.10183805,0.15808109,0.15977108,0.11563683,0.08479426],"Consumer Staples":[0.10178701,0.01980584,0.06130415,0.07591563,0.10346664,0.06132975,0.05828531,0.08498141,0.08301621,0.09801255,0.09805296,0.02026127,0.05553518,0.02148803,0.03947035,0.13938166,0.06361331,0.07705646,0.06251358,0.06480614,0.10489405,0.14825144,0.14934573,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.11862335,0.11255731,0.05917693,0.05986732,0.0205629,0.0195856,0.06118868,0.06274811,0.09997801,0.15932985,0.03694744,0.01994079,0.0,0.04034331,0.11659542,0.01888256,0.05801823,0.13809844,0.03868224,0.03921187,0.0199985,0.01869262,0.11965282,0.07718341,0.01929542,0.0,0.08200574,0.07815062,0.12043674,0.0409498,0.09750962,0.07966429,0.08015463,0.07923847,0.0197966,0.07776601,0.06004697,0.06164181,0.08139242,0.07810159,0.1401963,0.06366393,0.06586858,0.14200677,0.0795087,0.03831147,0.08011425,0.08002415,0.05772242,0.1752223,0.03885104,0.03967796,0.01791576,0.01831766,0.07568491,0.1435802,0.05735795,0.11731821,0.0406858,0.01910053,0.09699609,0.02055309,0.01935212,0.03950071,0.02158011,0.0221548,0.02265363,0.09969254,0.11676478,0.11701791,0.03798785,0.04165676,0.03961214,0.17708573,0.17747113,0.0674865,0.09649838,0.10000295,0.07440093,0.0,0.03887597,0.03781009,0.03572347,0.03330641,0.03408315,0.03085454,0.03103243,0.03311517,0.05587956,0.01930792,0.08094312,0.03950038,0.0],"Energy":[0.02005984,0.05871688,0.03730727,0.0199261,0.03862532,0.08387258,0.05766677,0.03481609,0.03695899,0.01938371,0.01896871,0.06075957,0.109932,0.08334734,0.06099783,0.07745179,0.0,0.01979782,0.0,0.01816821,0.17638076,0.0,0.0,0.04160768,0.03943876,0.03825661,0.03791026,0.04102652,0.04184156,0.03999475,0.04391256,0.04340921,0.08310048,0.02026284,0.1035762,0.03967362,0.02234245,0.02494548,0.05977776,0.05386868,0.09691799,0.03925818,0.0,0.0,0.0401649,0.04103488,0.0,0.08132289,0.09842996,0.05674961,0.04025733,0.12650008,0.10181069,0.12719341,0.06211556,0.15841881,0.0,0.09640262,0.0,0.0197537,0.0,0.0,0.0,0.0,0.1282759,0.15809349,0.0,0.06036882,0.0,0.02128362,0.0,0.072799,0.03797996,0.0,0.08065823,0.02072684,0.08246456,0.08177968,0.0,0.02278878,0.0,0.0,0.06545586,0.06750369,0.03855022,0.0366975,0.0,0.0,0.0,0.0,0.02065006,0.10157244,0.10178809,0.01916984,0.09887766,0.10436932,0.10191435,0.15594137,0.04000798,0.04270036,0.0611591,0.13867996,0.14017868,0.03757672,0.03475249,0.0,0.04038185,0.0,0.0,0.01746947,0.08185793,0.03700963,0.03258551,0.03449983,0.03385184,0.02876466,0.03089611,0.02693498,0.05520464,0.03762719,0.01972314,0.16842586,0.0],"Financials":[0.0552648,0.13587403,0.2611959,0.0793524,0.23102479,0.1018569,0.14124581,0.23831982,0.23711554,0.12118445,0.12128617,0.2699107,0.10049506,0.17833736,0.17499475,0.12253362,0.06193585,0.07793864,0.10039678,0.11594332,0.20508263,0.20166565,0.20012101,0.22429599,0.2155705,0.21379415,0.21394741,0.21512508,0.21666283,0.22007083,0.13895643,0.14057833,0.10358423,0.22470811,0.13541834,0.32126872,0.08030966,0.0804848,0.1811866,0.13841664,0.14284422,0.16003856,0.3602507,0.1340588,0.04125645,0.06491143,0.16243987,0.16071758,0.15206583,0.1180685,0.06368694,0.0,0.23827835,0.19480472,0.11944057,0.1805601,0.1809218,0.18102633,0.17676848,0.11855171,0.07897596,0.18287175,0.1832033,0.18345933,0.28017845,0.14337425,0.16234793,0.19802533,0.18330789,0.05876458,0.16050857,0.12005882,0.09196436,0.11915197,0.11950537,0.13802954,0.10098013,0.18719658,0.11718572,0.02095196,0.19481803,0.19954263,0.01837337,0.01861287,0.23529563,0.11933014,0.09892086,0.12029055,0.08066405,0.14227026,0.08049019,0.29228232,0.14233284,0.04043138,0.06066154,0.05923721,0.05854109,0.13853832,0.13877542,0.13844537,0.09599542,0.23698594,0.23989108,0.13645396,0.13826962,0.10562474,0.09990292,0.23782737,0.15612128,0.09994155,0.34939558,0.14641903,0.15639748,0.15526829,0.15716842,0.15790575,0.15215879,0.15019207,0.20639976,0.12243155,0.05988211,0.14096888,0.30099791],"Health Care":[0.2299087,0.11677796,0.1554021,0.13856723,0.19085493,0.10089221,0.17083434,0.16399334,0.16478751,0.1405231,0.13378436,0.1585153,0.17940193,0.23742216,0.16658767,0.17122454,0.1169459,0.22184651,0.1788091,0.09768855,0.04008525,0.09871251,0.09910224,0.09675618,0.09305327,0.09288771,0.09400558,0.09591439,0.10252692,0.10830247,0.11554123,0.11785191,0.12116804,0.13641609,0.19792954,0.0975762,0.14337561,0.14217704,0.26068991,0.10855988,0.22290736,0.12346407,0.18042628,0.14239191,0.13850715,0.07835831,0.15862937,0.1781978,0.14419481,0.07786966,0.29066828,0.09857873,0.08184219,0.0996007,0.27869492,0.19062746,0.15861023,0.10448846,0.14280201,0.2160352,0.14300088,0.04055107,0.04332306,0.03954353,0.1717585,0.08226475,0.22113455,0.20143213,0.13343318,0.07387499,0.04049621,0.12337885,0.28010975,0.28036354,0.07851575,0.16339788,0.08030172,0.2643163,0.08104562,0.12073601,0.1391396,0.12822379,0.15567893,0.15552564,0.11460019,0.17910762,0.29728279,0.23865785,0.12112653,0.26477712,0.09741996,0.16912695,0.09651366,0.17842486,0.07866361,0.07653741,0.0793112,0.09984999,0.17783405,0.17914669,0.14650365,0.18416864,0.18563392,0.15769505,0.16272914,0.11980335,0.18460222,0.03968264,0.10483147,0.17956047,0.04017379,0.13574986,0.14044147,0.14115303,0.13798612,0.14534542,0.14528881,0.14226755,0.0,0.17796408,0.23853618,0.14447637,0.04363619],"Industrials":[0.17845841,0.08295414,0.18121368,0.32494885,0.05908177,0.15914787,0.10348261,0.11606262,0.11958945,0.07918503,0.08023684,0.15718161,0.1999338,0.15483227,0.14376416,0.09717058,0.2519308,0.18167061,0.17181502,0.33799734,0.05490375,0.268289,0.27307233,0.26322788,0.26837964,0.2639761,0.26002388,0.26082028,0.2629293,0.25823446,0.15500964,0.15958745,0.19902657,0.20095155,0.16023341,0.22301245,0.260839,0.26243565,0.16028008,0.11840795,0.1415684,0.16096619,0.18358759,0.23465479,0.20385125,0.23706655,0.16160511,0.18033131,0.20745813,0.20002929,0.12609376,0.18100738,0.16027792,0.17519661,0.19902638,0.11568137,0.23757003,0.16018137,0.19494839,0.20077075,0.11783121,0.15896052,0.15832001,0.1592635,0.13778467,0.22131952,0.15743918,0.16166941,0.13683428,0.24840072,0.07958591,0.19722235,0.14207896,0.04058786,0.05775482,0.23833386,0.11873487,0.0810987,0.21999209,0.12478323,0.15665901,0.15702799,0.10857397,0.10899728,0.29129773,0.11776797,0.09531943,0.06025147,0.07830345,0.1207541,0.19591448,0.15906476,0.20156004,0.2778202,0.44207816,0.44167452,0.44192756,0.26065092,0.10083816,0.09503726,0.08105346,0.07746355,0.08045787,0.06102967,0.06100488,0.13677055,0.17982698,0.0956178,0.20397401,0.12119876,0.13830826,0.20565344,0.20424961,0.20398839,0.19928688,0.2018321,0.20328571,0.2056676,0.22133526,0.19823431,0.0752647,0.04067705,0.24090278],"Information Technology":[0.11075961,0.28281977,0.14165263,0.13495158,0.13832507,0.15964854,0.1204746,0.11359964,0.11970134,0.26091501,0.26434349,0.15985057,0.12284089,0.18642678,0.21573444,0.21157618,0.1782378,0.10053528,0.17067793,0.08166033,0.06456502,0.02099969,0.02063051,0.17765373,0.18304663,0.19009384,0.19259535,0.18882328,0.17633505,0.17865222,0.06126209,0.06273903,0.194283,0.15237405,0.10283851,0.13982444,0.27438611,0.27387625,0.13756058,0.15594358,0.1197843,0.13219656,0.17346106,0.20717128,0.24093898,0.29791585,0.19940521,0.12141163,0.20284449,0.24123946,0.15482938,0.15933433,0.14054029,0.10486875,0.17871946,0.23865668,0.11994906,0.07848858,0.10012589,0.05809182,0.13662027,0.10496129,0.10192268,0.10737602,0.12544141,0.13836575,0.2565194,0.09774432,0.06182858,0.16169401,0.24403284,0.22134482,0.21824694,0.03980424,0.06103631,0.15495704,0.06443847,0.07801379,0.36735389,0.08786738,0.2497872,0.24843752,0.41469335,0.41420025,0.12197176,0.08457807,0.16285942,0.12191788,0.19713819,0.13071101,0.23199989,0.07632731,0.14226411,0.20578781,0.09458838,0.09221347,0.09230695,0.0207151,0.24417068,0.24411703,0.16685762,0.1223311,0.11841183,0.10280937,0.10504529,0.31129966,0.11994576,0.11932211,0.14301119,0.40710148,0.1030184,0.18079208,0.17431612,0.17470373,0.1804497,0.17770069,0.17447373,0.17344722,0.18170032,0.16622382,0.18483364,0.1004298,0.10127918],"Materials":[0.03834329,0.0807912,0.03979295,0.08216851,0.15742076,0.16062652,0.14236765,0.04101734,0.04110805,0.04026469,0.04154486,0.03994769,0.07609695,0.05873627,0.03823332,0.04056455,0.09833755,0.13626669,0.04307339,0.07965497,0.06592369,0.06450531,0.06226423,0.07929725,0.08562862,0.08107778,0.07892021,0.07681785,0.07767573,0.0787146,0.10117145,0.10291027,0.12136689,0.04070131,0.08139366,0.06105324,0.05873731,0.05770657,0.0,0.07883508,0.01999316,0.09854062,0.06028031,0.07946335,0.02009929,0.060905,0.07771604,0.04149127,0.0,0.0401995,0.06092092,0.14030211,0.0,0.01890706,0.02230679,0.01881607,0.10079225,0.0575983,0.02050697,0.0,0.14584937,0.08439385,0.08209226,0.08203705,0.05782991,0.07838822,0.05678631,0.0599182,0.05598405,0.07716872,0.0,0.11929366,0.04126585,0.0,0.01987322,0.12759281,0.11342594,0.10567305,0.05977908,0.0,0.0,0.0,0.02200722,0.02095812,0.083368,0.01661086,0.0401815,0.04078787,0.07911592,0.06177435,0.01899744,0.06074983,0.02267285,0.0,0.0573412,0.05695954,0.05478389,0.02043953,0.03904411,0.03823816,0.03786687,0.06002316,0.06086408,0.04242734,0.04321136,0.04073958,0.11754619,0.07925261,0.05743312,0.01957128,0.0207494,0.03769132,0.03437648,0.03667686,0.03554431,0.03336632,0.03341085,0.03576627,0.06051374,0.07981711,0.057368,0.0444639,0.01634816],"Real Estate":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.07653366,0.02074848,0.02218654,0.20119573,0.06431815,0.03658494,0.15516783,0.02015679,0.02057852,0.0,0.0,0.0,0.16345563,0.08033373,0.06176691,0.08162665,0.12130083,0.07837666,0.04046463,0.03910848,0.06134651,0.0,0.0,0.0,0.0,0.02113972,0.02121697,0.19571787,0.02105038,0.02021151,0.13665114,0.13029963,0.0,0.01940872,0.10468518,0.10424835,0.03752037,0.14448955,0.03995297,0.04419084,0.04345958,0.04548669,0.04848653,0.04809293,0.0452619,0.05746838,0.0,0.02144606,0.06326944,0.02608667],"Utilities":[0.18505035,0.09838742,0.0,0.0,0.02040516,0.01990116,0.06219835,0.1872215,0.17799605,0.13538659,0.13173556,0.0,0.0,0.0,0.05952418,0.03929265,0.03993916,0.03914641,0.08138937,0.0,0.10856251,0.11468968,0.11478171,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.12504107,0.11720908,0.01974193,0.0,0.01951455,0.03878541,0.0,0.0,0.05959738,0.12477018,0.08770118,0.10193742,0.0,0.01901169,0.11985414,0.0,0.0,0.03875974,0.0,0.01921024,0.08591829,0.06173533,0.11698874,0.14257927,0.01852901,0.01916666,0.0,0.04006611,0.0379465,0.16413957,0.08312497,0.17989994,0.17800518,0.1798475,0.01978402,0.01845728,0.0,0.0,0.18985471,0.05806458,0.19703644,0.02079798,0.04438394,0.15819237,0.22680165,0.01956087,0.12121767,0.01798344,0.0,0.21162381,0.0,0.0,0.02023748,0.02095617,0.0,0.05970679,0.02210907,0.15965072,0.04022169,0.0,0.06049876,0.02025894,0.13482725,0.04096351,0.0,0.0,0.0,0.0,0.0,0.0,0.08022633,0.0,0.0,0.01918081,0.01914519,0.02120833,0.0,0.0,0.07838944,0.0,0.0,0.04013615,0.04218343,0.03953099,0.03807655,0.04077721,0.04241818,0.04169572,0.03928923,0.02045317,0.02179253,0.14215148,0.12335638]}},{"model":"Residual Momentum","period":"Quarterly","size":10,"beta":1.0275060004346062,"alpha":0.051566643272155314,"se":0.03186542972308308,"sortino":1.1877843809442419,"calmar":0.5525723994213166,"turnover":[0.9990009990009989,0.0,0.0,1.998001998001998,0.0,0.0,1.998001998001998,0.0,0.0,1.7985611510791366,0.0,0.0,1.7985611510791364,0.0,0.0,1.7985611510791366,0.0,0.0,1.9980019980019976,0.0,0.0,1.9980019980019976,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,1.599040575654607,0.0,0.0,1.998001998001998,0.0,0.0,1.9980019980019974,0.0,0.0,1.9980019980019976,0.0,0.0,1.9980019980019978,0.0,0.0,1.998001998001998,0.0,0.0,1.998001998001998,0.0,0.0,1.998001998001998,0.0,0.0,1.798561151079137,0.0,0.0,1.7985611510791368,0.0,0.0,1.5990405756546073,0.0,0.0,0.0,0.0,0.0,1.9980019980019972,0.0,0.0,1.9980019980019983,0.0,0.0,1.998001998001998,0.0,0.0,1.7985611510791368,0.0,0.0,1.9980019980019978,0.0,0.0,0.0,0.0,0.0,1.998001998001998,0.0,0.0,1.9980019980019983,0.0,0.0,1.7985611510791368,0.0,0.0,1.9980019980019974,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,1.9980019980019983,0.0,0.0,1.7985611510791366,0.0,0.0,1.998001998001998,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,1.998001998001998,0.0,0.0],"sectors":{"Communication Services":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0],"Consumer Discretionary":[0.18766695,0.21050108,0.2117624,0.19979417,0.21116245,0.20333339,0.10583729,0.10483314,0.10422622,0.20828062,0.21816737,0.21679903,0.37578328,0.38704667,0.39573029,0.10067083,0.10081143,0.10634388,0.10448371,0.09711523,0.09613236,0.30302832,0.30447813,0.3090395,0.31172165,0.317433,0.32020012,0.33843333,0.32360651,0.29643548,0.09390572,0.09838779,0.09905306,0.19703206,0.19735984,0.19363083,0.0,0.0,0.0,0.0,0.0,0.0,0.11359664,0.1393698,0.14554029,0.29788499,0.28693207,0.2967656,0.20089919,0.21517779,0.20871519,0.18858469,0.18324953,0.1746617,0.10157683,0.10385776,0.10696248,0.20668047,0.21480305,0.22941654,0.10071518,0.10321874,0.10194016,0.09608464,0.09507884,0.09256834,0.0,0.0,0.0,0.10031178,0.0973781,0.09428481,0.09932339,0.09698157,0.09861852,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10087752,0.09859729,0.11250572,0.09641738,0.09626256,0.10248119,0.28092191,0.28053067,0.2777887,0.09671475,0.09789817,0.10511579,0.10396736,0.09863339,0.10460442,0.10468863,0.11804104,0.11439674,0.11604732,0.10994644,0.1159763,0.0,0.0,0.0,0.10201526,0.09465369,0.09816311,0.09769,0.09206161,0.08888819,0.08699407,0.09046831,0.09591148,0.10401649,0.10668382,0.10424521,0.09269244,0.08344614,0.05421379],"Consumer Staples":[0.09977419,0.0959109,0.08888128,0.0954213,0.09125825,0.08992938,0.0,0.0,0.0,0.1986863,0.18676959,0.19267986,0.0,0.0,0.0,0.20527782,0.22213266,0.21285905,0.10366751,0.11933833,0.134252,0.18972723,0.190619,0.19274773,0.18907863,0.18985768,0.19978406,0.20010571,0.21155523,0.22418464,0.30864993,0.2895805,0.27953216,0.0,0.0,0.0,0.10682856,0.10734781,0.11348423,0.31031251,0.29819871,0.29782098,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09469957,0.09327171,0.09201714,0.20391623,0.19967416,0.19768208,0.09798755,0.09651398,0.10140878,0.09886893,0.09751228,0.10209361,0.0,0.0,0.0,0.19670016,0.19888185,0.2068116,0.32063576,0.33218111,0.32428022,0.09656298,0.09056442,0.09349986,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.19087629,0.18800354,0.1861551,0.0,0.0,0.0,0.10154752,0.10879696,0.11140153,0.10711012,0.09795141,0.09051247,0.09315511,0.07384378,0.07845411,0.07960288,0.06760638,0.06942896,0.0,0.0,0.0,0.09310171,0.08963207,0.09528037,0.09826647,0.0925072,0.08784548,0.09294441,0.08029412,0.0871978,0.09162676,0.09183617,0.09292442,0.0,0.0,0.0],"Energy":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10668482,0.10377207,0.10342029,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.18176589,0.18949151,0.16268208,0.0,0.0,0.0,0.0,0.0,0.0,0.2890094,0.27527411,0.28516636,0.21287789,0.23160133,0.23006228,0.30485554,0.311538,0.30210859,0.18692092,0.17452339,0.15998789,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09552436,0.09100095,0.09773442,0.10543772,0.1084416,0.10239811,0.11244279,0.13422053,0.13633193,0.1370974,0.14887399,0.15599237,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0],"Financials":[0.0,0.0,0.0,0.0,0.0,0.0,0.10526542,0.09481309,0.0908282,0.09812709,0.10742702,0.10882987,0.10092119,0.09805361,0.09966893,0.0981192,0.09352781,0.09046269,0.0,0.0,0.0,0.20938969,0.21244215,0.21538276,0.21781239,0.2210146,0.21874756,0.21600259,0.21776374,0.22643019,0.20245965,0.20958852,0.21253256,0.31390893,0.30025915,0.30641756,0.09806456,0.09719761,0.10047892,0.30426378,0.31083939,0.33695141,0.29642912,0.27658719,0.26154443,0.0,0.0,0.0,0.09397689,0.09114978,0.09288333,0.0,0.0,0.0,0.19284359,0.1886874,0.1937892,0.10187028,0.10460282,0.10763462,0.19625705,0.19195757,0.18617195,0.18785309,0.18406399,0.18181589,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.20041807,0.20188175,0.20809798,0.09965927,0.09834225,0.09376946,0.09144104,0.08640331,0.08494255,0.29312275,0.29835797,0.28310549,0.0,0.0,0.0,0.09507457,0.09269518,0.09747282,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.21553768,0.20265318,0.20097345,0.09460478,0.08957085,0.08712895,0.21154093,0.2433907,0.25053294,0.23777777,0.23500616,0.21488323,0.21733681,0.21406269,0.2076178,0.0,0.0,0.0],"Health Care":[0.52098996,0.49714803,0.51145711,0.19960055,0.19641512,0.20138663,0.18560617,0.16690253,0.17484556,0.0,0.0,0.0,0.2007256,0.20685597,0.20625217,0.21200603,0.21205642,0.21225209,0.20054195,0.19838608,0.19290468,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09247263,0.09707265,0.09862833,0.10088578,0.09907533,0.09345787,0.10363726,0.10151641,0.09821654,0.0,0.0,0.0,0.1909601,0.20509189,0.20080359,0.09791772,0.11012263,0.11100624,0.20244555,0.20178363,0.2041624,0.0,0.0,0.0,0.0,0.0,0.0,0.10132293,0.08831271,0.08283067,0.31048614,0.30338313,0.30984196,0.31614932,0.32929712,0.33299738,0.40076698,0.39873385,0.392522,0.18541842,0.17940563,0.17550556,0.48111945,0.46564153,0.46602314,0.19842155,0.19972432,0.19967372,0.20413293,0.20749455,0.20447181,0.19400798,0.19481249,0.18396025,0.09901477,0.10106204,0.10063274,0.31286901,0.31698477,0.3180163,0.18845253,0.19131094,0.19343603,0.09296293,0.09639371,0.09339613,0.08907634,0.08631584,0.09090146,0.09407106,0.09341976,0.10141812,0.1013609,0.10969556,0.10992541,0.28573048,0.29341319,0.29475701,0.10748453,0.1057642,0.10508732,0.39024614,0.39032373,0.39221389,0.39835376,0.40654813,0.41179776,0.39773482,0.4069973,0.41204979,0.39730474,0.44167201,0.49050724],"Industrials":[0.09202246,0.10154357,0.09715772,0.20642077,0.20453317,0.20488142,0.10452586,0.09930424,0.10032619,0.0,0.0,0.0,0.10361284,0.09959232,0.10251538,0.19691003,0.18292749,0.19414647,0.20420639,0.22107783,0.22240131,0.20294695,0.19576121,0.19918258,0.19848138,0.19307352,0.19379478,0.18447205,0.18593104,0.190671,0.09936189,0.10156551,0.10320097,0.18940204,0.19502193,0.19571182,0.0,0.0,0.0,0.0,0.0,0.0,0.10267961,0.09930293,0.0972461,0.19881556,0.19466502,0.19006338,0.10950069,0.1092458,0.1114561,0.0965165,0.09171162,0.08768803,0.20246886,0.20152555,0.1974441,0.19928916,0.21808388,0.22244819,0.0,0.0,0.0,0.0,0.0,0.0,0.10473046,0.1026633,0.11130149,0.21199149,0.20506338,0.19782121,0.0,0.0,0.0,0.29511476,0.2986808,0.28369113,0.29521429,0.29358502,0.29155699,0.29703972,0.28272958,0.27460524,0.21233843,0.21156858,0.21463975,0.0,0.0,0.0,0.0,0.0,0.0,0.19619324,0.19444794,0.1892866,0.18941948,0.19195222,0.19152207,0.18731442,0.16814708,0.16498658,0.17517275,0.16645021,0.17910616,0.0,0.0,0.0,0.19740663,0.20172541,0.20353293,0.1040373,0.10044475,0.10125762,0.10096681,0.11879437,0.11654295,0.11540717,0.12240328,0.12433575,0.10227494,0.08195221,0.078239],"Information Technology":[0.0,0.0,0.0,0.09960681,0.10458222,0.1075418,0.40645953,0.43299632,0.43514289,0.39918888,0.39332122,0.39029975,0.11227227,0.10467935,0.09241294,0.18701608,0.18854418,0.18393581,0.38710044,0.36408252,0.35430964,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.19877119,0.20828375,0.21078191,0.69146961,0.69393817,0.68782031,0.1031807,0.10019941,0.10232189,0.18116456,0.17409455,0.1936444,0.40538173,0.40828028,0.40216479,0.10416829,0.1073689,0.09761662,0.19314433,0.19358327,0.20815058,0.10355561,0.10111958,0.10767849,0.0,0.0,0.0,0.1941528,0.2040153,0.20391283,0.20796086,0.2013089,0.20201476,0.29361826,0.28657161,0.29576005,0.20776587,0.21743417,0.2231879,0.0989214,0.10519579,0.11107812,0.0979917,0.10086866,0.09775531,0.30436548,0.30975668,0.31480913,0.32277334,0.3459882,0.36789364,0.09753301,0.10004285,0.09805167,0.29917952,0.30018008,0.29294672,0.435551,0.43546321,0.43130245,0.4170572,0.41146227,0.40306553,0.40498898,0.41670555,0.42006148,0.40832798,0.41232781,0.40441252,0.39071875,0.39742742,0.3695708,0.49873184,0.50393363,0.50426954,0.30582497,0.31888441,0.31091267,0.09821917,0.081272,0.07926188,0.08296318,0.06888891,0.07366679,0.07387795,0.05801673,0.05882703,0.40772788,0.39292964,0.37703997],"Materials":[0.0,0.0,0.0,0.19915641,0.1920488,0.19292737,0.09230573,0.10115069,0.09463094,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09490781,0.09669951,0.08364743,0.08290595,0.07862119,0.06747349,0.06098632,0.06114349,0.06227869,0.20315018,0.20380504,0.20705292,0.0,0.0,0.0,0.0,0.0,0.0,0.10047712,0.10127098,0.10022365,0.11516997,0.10555365,0.1012212,0.0,0.0,0.0,0.0,0.0,0.0,0.20669077,0.20460565,0.20205574,0.0,0.0,0.0,0.0,0.0,0.0,0.10040129,0.10091128,0.09672431,0.09308317,0.09273887,0.08851003,0.20088431,0.21203124,0.20041647,0.09781228,0.10183687,0.10238892,0.0,0.0,0.0,0.0,0.0,0.0,0.09662803,0.0908215,0.09539262,0.09473791,0.09006642,0.08859832,0.19711352,0.19037127,0.19106463,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0],"Real Estate":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.11149094,0.10828005,0.117282,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10065779,0.09856905,0.10040069,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0],"Utilities":[0.09954644,0.09489642,0.0907415,0.0,0.0,0.0,0.0,0.0,0.0,0.09571711,0.0943148,0.09139149,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10218582,0.09524861,0.09738168,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09956212,0.09976938,0.09989466,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0]}},{"model":"Residual Momentum","period":"Quarterly","size":25,"beta":1.006587697223959,"alpha":0.04773574689991921,"se":0.019058235306967482,"sortino":1.235084896756812,"calmar":0.46769444045688663,"turnover":[0.9990009990009989,0.0,0.0,1.9182352235942934,0.0,0.0,1.8384556972143395,0.0,0.0,1.7586634158039893,0.0,0.0,1.9182352235942934,0.0,0.0,1.83845569721434,0.0,0.0,1.9980019980019983,0.0,0.0,1.758663415803989,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,1.83845569721434,0.0,0.0,1.7586634158039884,0.0,0.0,1.9980019980019985,0.0,0.0,1.75950256961224,0.0,0.0,1.7586634158039887,0.0,0.0,1.9182352235942934,0.0,0.0,1.758663415803989,0.0,0.0,1.7586634158039889,0.0,0.0,1.6788583763041136,0.0,0.0,1.8384556972143402,0.0,0.0,1.7586634158039884,0.0,0.0,0.0,0.0,0.0,1.8384556972143402,0.0,0.0,1.998001998001998,0.0,0.0,1.83845569721434,0.0,0.0,1.7586634158039884,0.0,0.0,1.8384556972143402,0.0,0.0,0.0,0.0,0.0,1.762559414729313,0.0,0.0,1.9980019980019978,0.0,0.0,1.9182352235942932,0.0,0.0,1.9980019980019987,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,1.7587874604421125,0.0,0.0,1.9182352235942932,0.0,0.0,1.9182352235942934,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,1.7023882234828522,0.0,0.0],"sectors":{"Communication Services":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.08478723,0.07845454,0.07916799,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0800692,0.07053515,0.06165563],"Consumer Discretionary":[0.07583082,0.0845416,0.08653175,0.1208004,0.11650739,0.11240214,0.164891,0.16053405,0.16832277,0.08413461,0.08780199,0.08613823,0.22450727,0.22849833,0.23746841,0.03993541,0.03995599,0.04209815,0.21298997,0.21590255,0.21583583,0.12123989,0.12117456,0.12190755,0.12349813,0.12316358,0.12356868,0.13205788,0.12862052,0.11564337,0.07621616,0.08130299,0.08335629,0.24188096,0.24469162,0.23781743,0.07854956,0.07277668,0.07404142,0.0,0.0,0.0,0.08420029,0.09867011,0.1042763,0.3236827,0.3226328,0.32210592,0.19590917,0.19717446,0.19721473,0.15474914,0.15271971,0.14825824,0.08235458,0.08177907,0.08711443,0.16175803,0.16438373,0.16945499,0.07571373,0.07683991,0.07614237,0.07270753,0.07204107,0.07267785,0.0,0.0,0.0,0.23682738,0.22626851,0.23101324,0.07373088,0.07223716,0.07468921,0.07414375,0.07278905,0.07593279,0.0,0.0,0.0,0.0,0.0,0.0,0.0779554,0.07456043,0.07962326,0.03872246,0.03942823,0.04174247,0.15628398,0.15565843,0.15557471,0.11897987,0.12089783,0.12211471,0.12233338,0.11876077,0.11966198,0.11705157,0.12011024,0.11961014,0.11919914,0.12001537,0.12505704,0.0805409,0.07853703,0.07972052,0.07877736,0.07538601,0.07647341,0.07845047,0.07646528,0.07558283,0.07518276,0.07521566,0.07623144,0.08168163,0.08074879,0.08048459,0.19483752,0.187048,0.15762816],"Consumer Staples":[0.20045082,0.1932787,0.18689723,0.15086821,0.15040235,0.15452387,0.1189147,0.11943247,0.11432295,0.080259,0.07516588,0.07655524,0.03880851,0.03815275,0.03697633,0.16085125,0.16927153,0.165052,0.04102093,0.04631267,0.0510013,0.18774251,0.1869947,0.18950717,0.18425599,0.1815168,0.18865071,0.19503052,0.20474085,0.21080959,0.16441969,0.15384834,0.14854679,0.04204186,0.0421299,0.0404659,0.08207069,0.08117489,0.08380246,0.20296149,0.19860967,0.19878551,0.0,0.0,0.0,0.0,0.0,0.0,0.03901931,0.03751797,0.03787437,0.03708519,0.03632698,0.03492327,0.03861654,0.03771987,0.03624273,0.15670641,0.15908984,0.15999042,0.07932728,0.07698363,0.07909807,0.0763867,0.07383112,0.07608657,0.04258013,0.04347785,0.04650374,0.11729746,0.1235243,0.13052052,0.13180506,0.13422773,0.13078982,0.03836692,0.03639711,0.03714934,0.03901458,0.03260998,0.03100791,0.03027835,0.03242664,0.02804696,0.07211168,0.06695305,0.06560301,0.1921071,0.19228364,0.18751663,0.07445034,0.07246674,0.07119184,0.04064215,0.04413212,0.04598389,0.04520349,0.04176313,0.03872114,0.03953082,0.03218827,0.03367626,0.03398069,0.02886273,0.02913038,0.0,0.0,0.0,0.07417539,0.07340496,0.0747348,0.07639301,0.0705927,0.06622749,0.06759985,0.06000404,0.06089035,0.06540673,0.06618882,0.06747575,0.08062651,0.07625798,0.08177719],"Energy":[0.0,0.0,0.0,0.0,0.0,0.0,0.0393987,0.03780725,0.03712465,0.0,0.0,0.0,0.17439618,0.17378902,0.17600849,0.07735865,0.07607172,0.0767338,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0426476,0.04304381,0.04380951,0.03977265,0.03963691,0.03963878,0.04496882,0.04957171,0.05157537,0.11003395,0.11943882,0.10988593,0.0,0.0,0.0,0.04166347,0.03955165,0.03670773,0.19550302,0.19602292,0.20168458,0.20947658,0.21852498,0.22651775,0.12431384,0.12598862,0.11899132,0.1122893,0.10341523,0.09770622,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.04233768,0.04333527,0.03971393,0.04129378,0.03589716,0.03598499,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.03823151,0.03691339,0.04034243,0.04449769,0.04623578,0.04380581,0.04771564,0.0585063,0.05852019,0.05852382,0.06355775,0.06544988,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.03909651,0.03804191,0.0243167],"Financials":[0.0,0.0,0.0,0.0,0.0,0.0,0.07831916,0.07237631,0.07074522,0.08121026,0.08467741,0.08749018,0.03939797,0.03901295,0.0392694,0.1632162,0.16045987,0.15567989,0.04146232,0.04422108,0.04507325,0.20175344,0.20321683,0.2034387,0.20045273,0.20182081,0.19937045,0.19513465,0.18851496,0.19257116,0.11919664,0.12189637,0.1218437,0.28503998,0.27424699,0.28340019,0.07936085,0.07919967,0.0801054,0.23980167,0.24790826,0.25693278,0.39765222,0.38186931,0.370495,0.0,0.0,0.0,0.07506021,0.07250219,0.07584327,0.0,0.0,0.0,0.07863766,0.07630679,0.07632763,0.16282323,0.16272381,0.1666503,0.11764785,0.11894859,0.11610311,0.1187412,0.11764757,0.12001993,0.04028883,0.03972934,0.03840582,0.03997846,0.03454999,0.03386462,0.03308939,0.03220117,0.03297504,0.11747144,0.11949278,0.12160943,0.15490188,0.1554153,0.1519501,0.15377822,0.14757601,0.14942786,0.23418008,0.23572642,0.22679353,0.08104848,0.08047344,0.08240935,0.03906029,0.03812895,0.03985565,0.08063463,0.0791868,0.07974732,0.08074692,0.08490761,0.08387908,0.08806022,0.08737836,0.09094372,0.08716314,0.09086432,0.09302542,0.16940935,0.16577514,0.16059782,0.11233114,0.11133234,0.1062604,0.12668854,0.13886454,0.140227,0.1350746,0.13029746,0.12215391,0.11999731,0.11624819,0.11439855,0.04221295,0.04199061,0.03763203],"Health Care":[0.25213766,0.24068975,0.24841682,0.20094182,0.20826863,0.20347386,0.18914801,0.19133907,0.19465005,0.11744787,0.11140727,0.11183342,0.19721334,0.19177855,0.19119934,0.16929304,0.16758326,0.16704865,0.19349549,0.19450931,0.18599397,0.03643079,0.03710443,0.03912104,0.03511619,0.03366529,0.03472661,0.03410578,0.03515978,0.03659312,0.11308295,0.11631126,0.11911907,0.08088461,0.08042297,0.07826322,0.11952628,0.1169086,0.1159604,0.04063916,0.03865004,0.03783,0.15573415,0.16114184,0.16111452,0.12020676,0.12435685,0.12263861,0.20491207,0.20807088,0.20580858,0.08056858,0.08331011,0.08278136,0.2296128,0.23428666,0.22931642,0.12650177,0.12345223,0.11170336,0.16213035,0.15954066,0.16304286,0.16948968,0.17600095,0.18166574,0.31999393,0.31819476,0.30771425,0.07295541,0.07191351,0.07052756,0.35710886,0.34264989,0.34132973,0.19761238,0.19928956,0.20152773,0.12238817,0.11943147,0.11605716,0.10483888,0.10731881,0.10098544,0.11771505,0.11708542,0.11803186,0.20701531,0.20961226,0.21388514,0.07742354,0.07869326,0.07909404,0.19587211,0.19883041,0.1934709,0.19297255,0.19590668,0.1914183,0.19589785,0.19591273,0.2005444,0.20379954,0.20825002,0.20976315,0.15633451,0.1631086,0.16339525,0.12780606,0.13147462,0.13256645,0.1907834,0.19816008,0.20156227,0.20435216,0.21822822,0.22239373,0.21076671,0.22207427,0.22042076,0.27867678,0.30493973,0.3446409],"Industrials":[0.11623887,0.13476686,0.13836036,0.28350331,0.27750064,0.27284406,0.17179517,0.16629406,0.16567456,0.07767718,0.07599029,0.07751992,0.15998925,0.15673181,0.16113484,0.15700364,0.15126013,0.15655217,0.11878736,0.12286752,0.12068568,0.25087704,0.2549734,0.25456942,0.25904987,0.2652477,0.26560488,0.2540141,0.25339699,0.2497773,0.23379291,0.23859519,0.23555192,0.15321536,0.15624457,0.15475982,0.20018319,0.2063909,0.20755741,0.07988624,0.08458811,0.08439129,0.16505176,0.16589527,0.16637353,0.2341228,0.22891991,0.23112009,0.0815077,0.07956462,0.08053889,0.15954417,0.15501992,0.14877411,0.20201179,0.19686369,0.19923755,0.20145692,0.20789216,0.21448007,0.0830554,0.07820996,0.07932977,0.0746834,0.06898271,0.06874882,0.12103871,0.12621632,0.12814617,0.3336901,0.33550782,0.33067168,0.043807,0.0436613,0.04299888,0.27915934,0.28579321,0.26999569,0.27810019,0.27912574,0.27405478,0.27823181,0.27302881,0.27127134,0.25507228,0.25899731,0.2534578,0.07864842,0.07591037,0.07733107,0.1533627,0.14860912,0.15303321,0.27603033,0.27319344,0.27349255,0.26593051,0.26118329,0.26470796,0.26527806,0.25219672,0.24868392,0.26126586,0.25515128,0.26041635,0.11526068,0.11511241,0.11274797,0.20324762,0.20551825,0.20552233,0.24514058,0.23788889,0.23940991,0.23701159,0.23854189,0.24058109,0.24711139,0.24939244,0.25431793,0.04090787,0.03420401,0.03462411],"Information Technology":[0.07621653,0.07292924,0.07261165,0.0805916,0.08607696,0.08737238,0.16191147,0.17668273,0.17767608,0.32297017,0.32815566,0.32141287,0.16568748,0.17203659,0.15794319,0.19297893,0.19313799,0.19482218,0.30933172,0.28521206,0.28353141,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.04207527,0.04254216,0.04454234,0.11569349,0.12143485,0.12440103,0.35674302,0.35675676,0.35132821,0.16114656,0.15521079,0.15771583,0.15264182,0.15029954,0.15578803,0.24101997,0.24545048,0.24991381,0.2080885,0.20914696,0.20103559,0.15926528,0.16072389,0.16563097,0.19980951,0.20147812,0.20963909,0.07846435,0.07904299,0.08001464,0.23340622,0.24658287,0.24408084,0.24561468,0.24558473,0.23911085,0.39824697,0.39192681,0.40485415,0.08174832,0.08715699,0.08968889,0.27541666,0.29667835,0.29533154,0.1179039,0.11987149,0.11555341,0.32964433,0.34164671,0.35357537,0.35922947,0.37175587,0.38212446,0.16473309,0.17080773,0.18048638,0.16128976,0.16392164,0.16104728,0.34062815,0.34270061,0.34345861,0.20723872,0.202723,0.20248043,0.20680149,0.21251282,0.2155973,0.20648695,0.21642152,0.20842739,0.20041244,0.19961732,0.1824303,0.31172424,0.31959668,0.32122469,0.16192576,0.1709001,0.16613548,0.12265839,0.11213802,0.11295154,0.11505574,0.10600893,0.10504195,0.10239168,0.09731314,0.09603518,0.24357266,0.24698262,0.25772527],"Materials":[0.07551008,0.0783853,0.07616802,0.16329465,0.16124402,0.16938369,0.07562178,0.07553405,0.07148373,0.08042243,0.08304368,0.0903922,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.08619073,0.07980099,0.07494274,0.08270988,0.08128779,0.07507096,0.07476045,0.07141537,0.0758291,0.12413454,0.12405086,0.12563552,0.0414711,0.0411922,0.04125363,0.03859759,0.03722079,0.03562932,0.03901346,0.04018688,0.03966237,0.04471976,0.04212394,0.04195261,0.03930431,0.0390883,0.03751383,0.0,0.0,0.0,0.1185766,0.11840204,0.11709982,0.04464328,0.04557718,0.04313083,0.0,0.0,0.0,0.16526794,0.17047677,0.16975275,0.17129844,0.1773927,0.17514886,0.07785143,0.08045492,0.07437586,0.0751652,0.07774361,0.07399957,0.0,0.0,0.0,0.0919884,0.08525418,0.09275501,0.03932927,0.03636512,0.03888414,0.03876779,0.03738116,0.03633817,0.07823241,0.07586962,0.07600415,0.04074865,0.03886982,0.03821038,0.03809348,0.0380241,0.03980977,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.08194309,0.07941561,0.08314576,0.03686035,0.03497181,0.03574537,0.03867354,0.03747197,0.03901054,0.03835775,0.03834997,0.03790218,0.04233271,0.04120467,0.04107071,0.0,0.0,0.0],"Real Estate":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.04429817,0.04351688,0.04659845,0.03662158,0.03540568,0.03447054,0.03487548,0.0305127,0.03180577,0.0,0.0,0.0,0.12246274,0.12162872,0.12275297,0.03977219,0.04235313,0.03860315,0.04237068,0.04412299,0.04236778,0.04151395,0.03872993,0.04220843,0.03997889,0.03728585,0.03959397,0.03565536,0.03368121,0.03472748,0.0,0.0,0.0,0.1263042,0.11889443,0.12580097,0.08072256,0.08732496,0.08641637,0.09021741,0.09429364,0.09436565,0.08939808,0.09024053,0.08948293,0.0,0.0,0.0],"Utilities":[0.20361523,0.19540856,0.19101417,0.0,0.0,0.0,0.0,0.0,0.0,0.15587849,0.15375782,0.14865793,0.0,0.0,0.0,0.03936289,0.04225951,0.04201317,0.08291221,0.09097482,0.09787857,0.1157656,0.11673509,0.11651338,0.1149172,0.11329804,0.1130077,0.11489663,0.11815152,0.11877636,0.08443424,0.07840901,0.07759487,0.0,0.0,0.0,0.0,0.0,0.0,0.12651747,0.11540742,0.11479629,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.08073445,0.07497237,0.07601449,0.0,0.0,0.0,0.0,0.0,0.0,0.08345123,0.07241761,0.07245022,0.07107838,0.06851915,0.06654138,0.0,0.0,0.0,0.0,0.0,0.0,0.04374837,0.04244723,0.0459008,0.03905569,0.03759574,0.03887814,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.07795707,0.07787188,0.07510472,0.08092533,0.08336567,0.07937901,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.07857212,0.07811747,0.0767608,0.0404895,0.04109357,0.03861206,0.03714814,0.03906018,0.0404397,0.04091375,0.03658915,0.03631361,0.0,0.0,0.0]}},{"model":"Residual Momentum","period":"Quarterly","size":50,"beta":1.004350480131759,"alpha":0.03639700588092379,"se":0.01458079465920031,"sortino":1.184196996330349,"calmar":0.4488226009586296,"turnover":[0.999000999000999,0.0,0.0,1.7985611510791373,0.0,0.0,1.5603323138058034,0.0,0.0,1.6390962096441968,0.0,0.0,1.678858376304113,0.0,0.0,1.5990405756546069,0.0,0.0,1.918235223594293,0.0,0.0,1.5197928315026763,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,1.7397403754649636,0.0,0.0,1.800014022882217,0.0,0.0,1.6447282878307334,0.0,0.0,1.7204641392108273,0.0,0.0,1.8783470545919587,0.0,0.0,1.7187624910064756,0.0,0.0,1.6801797043677384,0.0,0.0,1.7985611510791366,0.0,0.0,1.720260777550753,0.0,0.0,1.798561151079136,0.0,0.0,1.7204320527044963,0.0,0.0,0.0,0.0,0.0,1.758663415803989,0.0,0.0,1.7586634158039887,0.0,0.0,1.7586634158039895,0.0,0.0,1.878347054591959,0.0,0.0,1.7586634158039889,0.0,0.0,0.0,0.0,0.0,1.6937119801144318,0.0,0.0,1.9182352235942932,0.0,0.0,1.8783470545919594,0.0,0.0,1.7985611510791362,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,1.5302256097647007,0.0,0.0,1.878347054591959,0.0,0.0,1.7985611510791368,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,1.6943414735609366,0.0,0.0],"sectors":{"Communication Services":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0421536,0.03867629,0.03911396,0.0,0.0,0.0,0.02108545,0.02254745,0.02188721,0.02118907,0.02282392,0.02277659,0.0254835,0.02455603,0.02474948,0.08043943,0.07634296,0.07424246],"Consumer Discretionary":[0.08036798,0.08528898,0.08611365,0.1441697,0.14270433,0.13314391,0.14344456,0.14275323,0.14793762,0.10514486,0.11004706,0.10469609,0.15576421,0.16070674,0.16435872,0.10080443,0.10582101,0.11114424,0.19132484,0.19257187,0.19640082,0.08288672,0.08068224,0.08059456,0.08161186,0.08398452,0.08330825,0.08734086,0.08380061,0.07662672,0.14048219,0.14315742,0.14309184,0.16471872,0.1642818,0.15898007,0.0988212,0.09562609,0.10002272,0.06186816,0.05985212,0.05918447,0.04199406,0.04970669,0.05279065,0.20092542,0.20108449,0.19956471,0.15632454,0.16109122,0.15839435,0.21384943,0.21147684,0.21046664,0.10187189,0.10176283,0.1042702,0.20359761,0.2083642,0.21086963,0.19708771,0.19848571,0.2009462,0.19536597,0.19748576,0.20392008,0.08572565,0.08463725,0.08875688,0.22264718,0.21388917,0.21683501,0.07810167,0.07725861,0.07878383,0.07690316,0.07449067,0.07677224,0.06033625,0.05861646,0.06085126,0.06137558,0.05957603,0.05893465,0.03923155,0.03791176,0.04049899,0.07935855,0.07924644,0.08212285,0.11865646,0.11790657,0.11894575,0.13655517,0.1423467,0.14793048,0.14510323,0.14063316,0.14165277,0.14367792,0.14536409,0.14415587,0.14199243,0.14140709,0.14358501,0.15491369,0.15856723,0.15830939,0.0775902,0.07576927,0.07780123,0.11769998,0.11298814,0.11552568,0.11687726,0.11214287,0.11616586,0.12016804,0.12198042,0.12325372,0.15977108,0.15892368,0.14055681],"Consumer Staples":[0.10178701,0.09849749,0.09621628,0.07591563,0.07538557,0.07709784,0.05828531,0.05927237,0.05723705,0.09801255,0.09805296,0.09905865,0.05553518,0.05396861,0.05592585,0.13938166,0.14340518,0.13923865,0.06251358,0.06603366,0.07089922,0.14825144,0.14934573,0.15067763,0.14329701,0.14217445,0.14513533,0.14681261,0.15324131,0.15821088,0.11862335,0.11255731,0.10888099,0.05986732,0.05838256,0.05574301,0.06118868,0.06274811,0.06390282,0.15932985,0.15704995,0.15959635,0.0,0.0,0.0,0.01888256,0.02084816,0.02095822,0.03868224,0.03719573,0.03740668,0.01869262,0.01858322,0.01792974,0.01929542,0.01896047,0.01834299,0.07815062,0.07942416,0.07940945,0.09750962,0.09452353,0.09484738,0.09383984,0.09287148,0.09175685,0.06004697,0.06210714,0.06474096,0.07810159,0.08126798,0.08436919,0.06586858,0.06886836,0.06650356,0.03831147,0.03459493,0.03521714,0.05772242,0.05466943,0.05181413,0.05104853,0.04977285,0.04832097,0.07568491,0.07108878,0.07014827,0.11731821,0.11849411,0.11497786,0.09699609,0.09763334,0.09693708,0.03950071,0.04181096,0.04383292,0.04455061,0.04161903,0.03978469,0.04105783,0.03476651,0.0379996,0.03743298,0.03578789,0.03614311,0.0674865,0.06498445,0.06723028,0.07440093,0.07234238,0.07407585,0.03781009,0.03572347,0.03330641,0.03408315,0.03085454,0.03103243,0.03311517,0.03367206,0.0339005,0.08094312,0.07473027,0.08225222],"Energy":[0.02005984,0.02022413,0.01964581,0.0199261,0.0196264,0.0193737,0.05766677,0.0556659,0.05502977,0.01938371,0.01896871,0.02035193,0.109932,0.11038675,0.11023097,0.07745179,0.07619552,0.07479822,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.04391256,0.04340921,0.04289949,0.02026284,0.01994005,0.0199074,0.02234245,0.02494548,0.02585179,0.05386868,0.05896177,0.05466879,0.0,0.0,0.0,0.04103488,0.03820895,0.03622855,0.09842996,0.09996773,0.10115713,0.12650008,0.13338169,0.13874567,0.06211556,0.06333011,0.06022329,0.09640262,0.09156946,0.08926607,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.02128362,0.02182507,0.01983563,0.03797996,0.03275876,0.03278467,0.02072684,0.02278674,0.02229723,0.0,0.0,0.0,0.0,0.0,0.0,0.03855022,0.03686608,0.0351439,0.0,0.0,0.0,0.02065006,0.01933091,0.02039756,0.01916984,0.01833036,0.02004935,0.02246269,0.02328533,0.02198827,0.02391341,0.02969028,0.0295348,0.03000156,0.03243506,0.03339013,0.0,0.0,0.0,0.0,0.0,0.0,0.03700963,0.03258551,0.03449983,0.03385184,0.02876466,0.03089611,0.02693498,0.02756135,0.03135921,0.01972314,0.01915771,0.01217432],"Financials":[0.0552648,0.05630279,0.0563459,0.0793524,0.07785285,0.08161765,0.14124581,0.1321375,0.1295033,0.12118445,0.12128617,0.12406146,0.10049506,0.10188305,0.09909178,0.12253362,0.12307115,0.1219797,0.10039678,0.09983357,0.097906,0.20166565,0.20012101,0.1988602,0.19402248,0.19359365,0.19419941,0.19086869,0.18698908,0.18596073,0.13895643,0.14057833,0.14204445,0.22470811,0.21838303,0.22150289,0.08030966,0.0804848,0.08221316,0.13841664,0.14454071,0.14925317,0.3602507,0.34902478,0.34397283,0.06491143,0.06174712,0.06085433,0.15206583,0.14752131,0.15084373,0.0,0.0,0.0,0.11944057,0.11743329,0.11768303,0.18102633,0.17960092,0.18237298,0.07897596,0.08056272,0.07848647,0.08051757,0.08035917,0.08084151,0.16234793,0.16242708,0.16129222,0.05876458,0.05592395,0.05559119,0.09196436,0.08839002,0.08862209,0.13802954,0.13875957,0.1363771,0.11718572,0.11743735,0.11241613,0.11302543,0.11064016,0.11242154,0.23529563,0.23994576,0.23499009,0.12029055,0.11697966,0.11793782,0.08049019,0.08185021,0.08500998,0.04043138,0.03932238,0.03963277,0.04076151,0.0427613,0.042103,0.0441327,0.04434203,0.04589877,0.04468318,0.04637027,0.04745816,0.10562474,0.10157756,0.09927268,0.15612128,0.15422008,0.14672187,0.14641903,0.15639748,0.15526829,0.15716842,0.15790575,0.15215879,0.15019207,0.14740584,0.14573932,0.05988211,0.057066,0.05026772],"Health Care":[0.2299087,0.22249834,0.22544217,0.13856723,0.1408594,0.14146255,0.17083434,0.17376666,0.17735158,0.1405231,0.13378436,0.1344981,0.17940193,0.17556653,0.17464553,0.17122454,0.16985402,0.174165,0.1788091,0.1789007,0.1755931,0.09871251,0.09910224,0.09708993,0.10913502,0.10746361,0.11081484,0.11374585,0.11484925,0.11204269,0.11554123,0.11785191,0.1220799,0.13641609,0.14192744,0.13879351,0.14337561,0.14217704,0.14370278,0.10855988,0.11110712,0.11109507,0.18042628,0.18345052,0.18134195,0.07835831,0.08104655,0.08030429,0.14419481,0.14785491,0.14589883,0.09857873,0.10122083,0.09788263,0.27869492,0.28195429,0.27920437,0.10448846,0.10339101,0.0965515,0.14300088,0.14306274,0.14591971,0.14931169,0.15468748,0.16191511,0.22113455,0.22372073,0.21585391,0.07387499,0.07476947,0.07564861,0.28010975,0.27726896,0.27325517,0.16339788,0.16197457,0.16474303,0.08104562,0.07913799,0.07642087,0.06996394,0.07149641,0.06859499,0.11460019,0.1178981,0.11809496,0.23865785,0.23804211,0.24783943,0.09741996,0.09810538,0.09620577,0.17842486,0.17966408,0.17286707,0.17774278,0.17909727,0.17883681,0.18172646,0.18227501,0.18439126,0.18974898,0.19679208,0.19911662,0.11980335,0.12487174,0.12076401,0.10483147,0.10737368,0.10734185,0.13574986,0.14044147,0.14115303,0.13798612,0.14534542,0.14528881,0.14226755,0.14886618,0.14694097,0.23853618,0.25976307,0.29462203],"Industrials":[0.17845841,0.19138063,0.19456253,0.32494885,0.31745133,0.31462353,0.10348261,0.10011588,0.10094748,0.07918503,0.08023684,0.08179883,0.1999338,0.19688546,0.20242171,0.09717058,0.09366916,0.09776935,0.17181502,0.1707726,0.17094571,0.268289,0.27307233,0.27500218,0.27695736,0.27967496,0.27804821,0.27141142,0.27028641,0.26903645,0.15500964,0.15958745,0.15713226,0.20095155,0.20358971,0.20390818,0.260839,0.26243565,0.25918629,0.11840795,0.12174285,0.11945721,0.18358759,0.18205875,0.186836,0.23706655,0.23554485,0.23674138,0.20745813,0.20452081,0.20571477,0.18100738,0.17639627,0.17155448,0.19902638,0.19766049,0.19719368,0.16018137,0.16087035,0.1625888,0.11783121,0.1134565,0.1146438,0.11483161,0.1093069,0.10839285,0.15743918,0.15763435,0.15909251,0.24840072,0.2497208,0.24630022,0.14207896,0.14061816,0.14091092,0.23833386,0.2425359,0.23620118,0.21999209,0.22312189,0.2201266,0.21886835,0.21859568,0.2155594,0.29129773,0.29581333,0.29340592,0.06025147,0.05885317,0.05944808,0.19591448,0.19241328,0.19688533,0.2778202,0.27369096,0.27628652,0.2706538,0.26966212,0.27046961,0.26502433,0.26024859,0.25559005,0.26253139,0.25608549,0.26123723,0.13677055,0.13961515,0.1337744,0.20397401,0.20767725,0.21042901,0.20565344,0.20424961,0.20398839,0.19928688,0.2018321,0.20328571,0.2056676,0.20714463,0.20574398,0.0752647,0.07133868,0.06733568],"Information Technology":[0.11075961,0.10869933,0.10791434,0.13495158,0.14530042,0.14816884,0.1204746,0.13154667,0.13232717,0.26091501,0.26434349,0.26331316,0.12284089,0.12770923,0.11943315,0.21157618,0.20803693,0.20111454,0.17067793,0.15605785,0.1553751,0.02099969,0.02063051,0.02006427,0.02069838,0.02051473,0.02082863,0.01988551,0.02002339,0.02068268,0.06126209,0.06273903,0.06257892,0.15237405,0.15306383,0.16008089,0.27438611,0.27387625,0.26811541,0.15594358,0.15445017,0.15503576,0.17346106,0.17660622,0.17705724,0.29791585,0.30258198,0.30675178,0.20284449,0.20184829,0.2005845,0.15933433,0.16152719,0.16686586,0.17871946,0.17709549,0.18232864,0.07848858,0.07985489,0.0802604,0.13662027,0.14371245,0.14093568,0.14040631,0.14004439,0.13471671,0.2565194,0.25266701,0.25733871,0.16169401,0.16619398,0.16632366,0.21824694,0.23195897,0.23286526,0.15495704,0.15701615,0.15346503,0.36735389,0.37745906,0.38931652,0.39556319,0.40053714,0.40558129,0.12197176,0.12474688,0.13135719,0.12191788,0.12568688,0.1207941,0.23199989,0.22961447,0.22908747,0.20578781,0.20368139,0.20281178,0.20922941,0.21717722,0.21440997,0.20976506,0.21676642,0.21110047,0.20588306,0.20605615,0.19461501,0.31129966,0.31024876,0.31555182,0.14301119,0.15101949,0.14618664,0.18079208,0.17431612,0.17470373,0.1804497,0.17770069,0.17447373,0.17344722,0.16827349,0.1670937,0.18483364,0.1859686,0.19180551],"Materials":[0.03834329,0.03994623,0.03921194,0.08216851,0.0808197,0.08451197,0.14236765,0.14029797,0.13900038,0.04026469,0.04154486,0.04476304,0.07609695,0.07289363,0.07389228,0.04056455,0.03896945,0.03980082,0.04307339,0.04756423,0.03911277,0.06450531,0.06226423,0.06047034,0.06299763,0.06337977,0.05919003,0.05877585,0.05462244,0.05924074,0.10117145,0.10291027,0.10440536,0.04070131,0.04043158,0.04108407,0.05873731,0.05770657,0.05700502,0.07883508,0.07886311,0.07788461,0.06028031,0.05915303,0.05800132,0.060905,0.05893789,0.05859674,0.0,0.0,0.0,0.14030211,0.13957494,0.13815523,0.02230679,0.02291007,0.02182916,0.0575983,0.05787578,0.05908613,0.14584937,0.15296985,0.15057427,0.15312801,0.1547915,0.15045073,0.05678631,0.05680645,0.05292481,0.07716872,0.07913634,0.07520219,0.04126585,0.03771589,0.03914727,0.12759281,0.12709193,0.13147048,0.05977908,0.05452294,0.05493918,0.0561434,0.05853244,0.05796549,0.083368,0.0757293,0.07636068,0.04078787,0.04014622,0.0383038,0.01899744,0.0190383,0.02007972,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.04073958,0.03915008,0.04107923,0.05743312,0.05654462,0.05719273,0.03769132,0.03437648,0.03667686,0.03554431,0.03336632,0.03341085,0.03576627,0.03689457,0.03857262,0.057368,0.05554816,0.0519501],"Real Estate":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.02218654,0.02186211,0.02369081,0.03658494,0.03503489,0.03411531,0.03401158,0.0308493,0.03262167,0.0,0.0,0.0,0.06176691,0.06181676,0.0622209,0.07837666,0.08188437,0.07706036,0.06134651,0.06064888,0.05846762,0.05525423,0.05219132,0.05555447,0.05412258,0.05151467,0.05484227,0.0520949,0.0501308,0.04974702,0.0,0.0,0.0,0.10424835,0.09877861,0.10432552,0.03995297,0.04419084,0.04345958,0.04548669,0.04848653,0.04809293,0.0452619,0.04590782,0.04495713,0.02144606,0.02115593,0.01624713],"Utilities":[0.18505035,0.17716208,0.17454736,0.0,0.0,0.0,0.06219835,0.06444381,0.06066564,0.13538659,0.13173556,0.12745875,0.0,0.0,0.0,0.03929265,0.04097758,0.03998948,0.08138937,0.08826552,0.09376728,0.11468968,0.11478171,0.11724088,0.11128026,0.10921432,0.10847531,0.1111592,0.11618752,0.1181991,0.12504107,0.11720908,0.11688678,0.0,0.0,0.0,0.0,0.0,0.0,0.12477018,0.11343221,0.11382456,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.06173533,0.05783903,0.05839975,0.01852901,0.01889294,0.01892463,0.04006611,0.03904921,0.03959505,0.08312497,0.0732265,0.07364649,0.072599,0.07045333,0.06800616,0.0,0.0,0.0,0.05806458,0.05727324,0.05989431,0.04438394,0.04516225,0.04712724,0.01956087,0.01888744,0.01976578,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.15965072,0.16073465,0.15635517,0.06049876,0.06222317,0.05939097,0.04096351,0.04050429,0.03812148,0.03424174,0.03357325,0.03520042,0.03657972,0.03503238,0.0364869,0.03563153,0.03493517,0.03470771,0.02120833,0.02230874,0.02490424,0.07838944,0.0762746,0.07592529,0.04013615,0.04218343,0.03953099,0.03807655,0.04077721,0.04241818,0.04169572,0.03773762,0.03768937,0.02179253,0.02000494,0.01854601]}},{"model":"Momentum Pullback","period":"Monthly","size":10,"beta":1.133593501458526,"alpha":0.03262689688047202,"se":0.03407941742288659,"sortino":0.990563393182751,"calmar":0.3120009529922459,"turnover":[0.9990009990009989,1.0328709774996594,1.4209250890520433,1.2275818470728743,1.2451770279740724,1.4310667908546426,1.820284171344833,1.6060028753950495,0.0,1.4257744105869068,0.0,1.233356769314914,1.4500438836288683,1.7985611510791366,1.0529025780228327,1.6196619623298996,1.426686619789555,1.9980019980019983,1.6303592937875846,1.4358887317965958,1.605019340350868,0.0,0.0,1.3997642182693397,0.0,0.0,0.0,0.0,0.0,0.0,1.9980019980019978,0.0,1.7985611510791368,1.806710673427373,1.600572590852587,1.9980019980019976,1.5990405756546073,0.0,1.440744240363563,1.4195743075528986,1.8266220532836315,1.62978835156173,1.798561151079137,1.621931304343773,1.4181176475282424,1.8051973035710533,1.6388737768548758,1.6580063749521434,1.8014431702616303,1.9980019980019978,1.618834516558156,1.8256878627136737,1.0303769367042657,1.610984722292625,1.629988951536545,1.8100461940929795,1.611533141065537,1.4392833505134919,1.8357851143372592,1.8062587527637408,1.4221131036974926,1.427373492304237,0.0,0.0,1.7985611510791368,1.6338779196886717,1.998001998001998,1.2356933421883953,1.7985611510791364,1.811330683062322,1.4238580276510695,1.6114697123917523,1.6177675443058133,1.0307586098959802,1.7985611510791366,1.417459717760678,1.4135028486525236,1.6080191190450746,1.2207117314931017,1.6196218129005602,1.6085369599178692,0.0,1.9980019980019983,0.0,1.599040575654607,1.8116829653481765,1.4510983541258218,1.4357526701183636,1.8223466238492472,1.9980019980019978,1.6344541986409125,1.8111344423077316,1.8146929385803814,1.7985611510791364,1.6240064825003275,0.0,0.0,1.8182963596801134,1.6057387349897823,0.0,1.998001998001998,1.7994781087278893,0.0,1.7985611510791366,0.0,1.8097747781945728,1.8155523761766124,1.816673352314175,1.6158816923203034,1.8056775853833629,1.6060472035752476,1.2313295957312722,0.0,0.0,0.0,0.0,0.0,0.0,1.9980019980019987,1.8186975260954346,1.8062631070889652,1.8208839515274349,1.9980019980019983],"sectors":{"Communication Services":[0.0,0.09720621,0.0,0.10582362,0.08506721,0.09434965,0.0,0.12672762,0.13926587,0.0,0.0,0.0,0.11536134,0.0,0.10827712,0.0,0.0,0.0,0.19863628,0.07365047,0.05210821,0.03312215,0.02656753,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.1045773,0.10685351,0.09615226,0.0,0.0,0.0,0.0,0.0,0.0,0.10024765,0.0,0.0,0.10295018,0.0969163,0.10744649,0.09944028,0.11007901,0.0,0.11059583,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09737157,0.11072608,0.0,0.0,0.0,0.19589652,0.19415392,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.18965128,0.10126647,0.0,0.0,0.10148123,0.19198706,0.18236178,0.18777428,0.0,0.0,0.0,0.0,0.0,0.0,0.09429725,0.0945879,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0],"Consumer Discretionary":[0.50556551,0.30613802,0.11326799,0.09916901,0.07891441,0.0,0.30815512,0.25933115,0.27899821,0.10947209,0.11951298,0.09892476,0.40344719,0.41293911,0.29697035,0.10568878,0.11054129,0.218754,0.21387274,0.09977165,0.5387566,0.54066288,0.53448373,0.09729677,0.10352236,0.11263448,0.10768842,0.10367321,0.0939775,0.08521295,0.58541752,0.58666465,0.09638822,0.09540139,0.10158938,0.10025784,0.31500263,0.29070657,0.29725233,0.19324621,0.0,0.0,0.0,0.23190797,0.0,0.17912653,0.38425851,0.11691154,0.09752447,0.09297423,0.0,0.19086532,0.10523062,0.210837,0.0,0.0,0.0,0.0,0.0,0.2114327,0.09501255,0.31251242,0.31726203,0.31483715,0.19391211,0.39952248,0.0,0.0,0.2124579,0.11444786,0.09562838,0.61028209,0.20211586,0.09831775,0.29200118,0.31258395,0.0,0.09725513,0.0,0.0,0.09968661,0.10228619,0.09287672,0.09326223,0.10531316,0.0,0.0,0.0,0.0,0.10058489,0.09556768,0.18625417,0.38427586,0.28800979,0.0,0.0,0.0,0.09504137,0.49834224,0.51343563,0.0,0.10430499,0.10637636,0.0,0.0,0.31016056,0.10040856,0.20118926,0.09824086,0.20284428,0.21396664,0.2050787,0.2008614,0.20373837,0.19552722,0.19175255,0.19484397,0.19971115,0.19731828,0.0,0.29901529,0.1073736,0.14993054],"Consumer Staples":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.20952018,0.0,0.09902043,0.0,0.0,0.0,0.0,0.11096076,0.0,0.0,0.0,0.0,0.10214828,0.10073877,0.10009193,0.10169495,0.1065918,0.11353589,0.11373305,0.0895136,0.07718027,0.0976695,0.0,0.0945081,0.09655484,0.08449676,0.11121345,0.0,0.0,0.09095439,0.0,0.0,0.0,0.0,0.09656306,0.0,0.0,0.08967221,0.0,0.0,0.0,0.10059446,0.0,0.09957981,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.08920376,0.30936912,0.10484344,0.10088332,0.09664458,0.0,0.19612264,0.0,0.0,0.0,0.09921153,0.29526691,0.18351224,0.10162673,0.10433912,0.10040936,0.0,0.0,0.07796623,0.08508054,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10425792,0.20576204,0.2005062,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.30661038,0.28603224,0.19689476,0.11003859,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09824442,0.09663763,0.0,0.19992809,0.0],"Energy":[0.0,0.0,0.0,0.0,0.0,0.10658019,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09954562,0.19286937,0.0,0.0,0.19548387,0.20069145,0.2145848,0.09003294,0.08023919,0.08082153,0.06994091,0.07041382,0.06936004,0.0770412,0.11032387,0.10987751,0.0,0.10000566,0.0,0.0,0.0,0.0,0.0,0.08812056,0.21308667,0.0,0.09610099,0.0,0.0,0.10694323,0.0,0.19574873,0.0,0.12064523,0.0,0.1071623,0.0,0.11268075,0.10840648,0.60346607,0.28346095,0.17570782,0.174493,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.11390045,0.0,0.0,0.0,0.0,0.0,0.18940358,0.39996459,0.20356014,0.07776577,0.10689804,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09677109,0.08900503,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0],"Financials":[0.20193127,0.19766911,0.20013391,0.0,0.0,0.10468724,0.0,0.08716402,0.08544224,0.18469999,0.19161118,0.0,0.09675165,0.09091921,0.08922084,0.09990731,0.0,0.0,0.18791916,0.09354495,0.0,0.0,0.0,0.10492657,0.10019196,0.09467932,0.09227427,0.08933267,0.08761847,0.08386071,0.0,0.0,0.0,0.0,0.0,0.40716105,0.10460352,0.10615473,0.10586571,0.0,0.19414501,0.10685804,0.30357352,0.28764443,0.38636961,0.20749654,0.0,0.09930386,0.08743692,0.28269822,0.20374608,0.09949577,0.10093033,0.0,0.0,0.0,0.0,0.0,0.0,0.09444652,0.0,0.09996953,0.10217862,0.09841073,0.0,0.0,0.20075972,0.0,0.09920503,0.0,0.0,0.0936973,0.2037186,0.20453454,0.0,0.09963934,0.41177624,0.0,0.10224892,0.0,0.0,0.0,0.10726594,0.10710044,0.0,0.41153484,0.18738899,0.70719092,0.0,0.2129684,0.0,0.0,0.2014265,0.0,0.20221007,0.20680668,0.19609453,0.19745939,0.09856618,0.10359201,0.19207536,0.2830993,0.28922827,0.0,0.0,0.0,0.0,0.19518341,0.0983048,0.09508567,0.0,0.1015538,0.11528763,0.12503564,0.11195563,0.11480812,0.10480728,0.1026575,0.18351088,0.19489973,0.09013954,0.10323263,0.10612365],"Health Care":[0.0,0.0,0.09293885,0.10030696,0.20038184,0.29044321,0.20449901,0.10277092,0.10181586,0.0,0.0,0.0,0.0,0.11293023,0.09786035,0.09843996,0.0,0.21018768,0.0933771,0.31115901,0.10678513,0.11700961,0.11793294,0.09527854,0.09870199,0.09277864,0.09552374,0.09897787,0.10134599,0.10750006,0.11237219,0.12005131,0.30921346,0.10525658,0.31395306,0.19286371,0.29125278,0.29199048,0.09979134,0.09725054,0.20717359,0.19892324,0.50229474,0.20171646,0.28967078,0.21020312,0.30632395,0.29705019,0.40543978,0.0,0.28790962,0.49808339,0.30511772,0.09986785,0.0,0.09570767,0.10066695,0.0,0.0942804,0.48868439,0.29612502,0.10315556,0.11162345,0.10221204,0.40773408,0.09534368,0.29918376,0.50631785,0.18671691,0.46071126,0.18615204,0.0,0.0,0.0,0.0,0.0,0.0,0.19986677,0.10872699,0.0,0.0,0.0,0.09341773,0.09249721,0.0,0.0,0.0,0.0,0.19528188,0.097549,0.09594049,0.20787301,0.10206497,0.40011989,0.19110456,0.19142431,0.19397106,0.0,0.0,0.0,0.0,0.0,0.0,0.20271937,0.20269623,0.27992113,0.0,0.09519026,0.21204048,0.30174779,0.28639603,0.18447538,0.18535056,0.18800994,0.18916735,0.18854747,0.19819328,0.2070637,0.11964704,0.0,0.21033839,0.0,0.11910316],"Industrials":[0.0,0.0,0.19969307,0.40844592,0.31977085,0.19636129,0.0941832,0.09022076,0.08565012,0.11167386,0.10301168,0.08379712,0.197291,0.19067335,0.40767135,0.09710897,0.49819911,0.09600667,0.0897205,0.108564,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10747157,0.09607578,0.0,0.20464432,0.19993477,0.2010151,0.20760503,0.20178671,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10826903,0.39748898,0.09995012,0.10439322,0.2909441,0.27924277,0.58773565,0.10162286,0.0,0.10438913,0.21366993,0.09900736,0.29048015,0.20588587,0.2046896,0.20376845,0.0,0.09081763,0.0,0.09252354,0.0,0.32746931,0.0,0.19783969,0.20463144,0.20810953,0.0,0.0,0.0,0.0,0.19540572,0.20321147,0.09259357,0.09940862,0.41098015,0.40717875,0.48868593,0.0,0.09728938,0.08924893,0.19237198,0.20612006,0.09435001,0.08979129,0.0,0.0,0.20261669,0.20546827,0.21397495,0.1015231,0.19732955,0.18246616,0.38837242,0.09628737,0.1035301,0.2011347,0.17721509,0.20761934,0.10814627,0.0,0.0,0.0,0.0,0.09248113,0.08501841,0.08217522,0.07845152,0.08775122,0.09888881,0.08674684,0.0,0.19710818,0.21274212,0.0,0.1766297],"Information Technology":[0.20215684,0.29572805,0.29867449,0.28625449,0.21034302,0.0,0.19796054,0.33378554,0.3088277,0.39960475,0.40183256,0.50615079,0.18714881,0.0,0.0,0.59885498,0.18995284,0.09449931,0.0,0.1990002,0.10686619,0.10851391,0.106431,0.19788263,0.21110843,0.22504247,0.23473212,0.22693866,0.22434933,0.2214304,0.0,0.0,0.09904596,0.17271223,0.0,0.0,0.0,0.0,0.0,0.10040629,0.0,0.0,0.09803075,0.27873114,0.11722021,0.10275123,0.20197104,0.0,0.10157858,0.0,0.29779835,0.0,0.09718278,0.10530079,0.09498027,0.1992034,0.6158721,0.41863651,0.41519798,0.10642903,0.20947494,0.1898006,0.17692567,0.19119179,0.21449454,0.10494709,0.18688042,0.1998687,0.40497558,0.0,0.21043539,0.09818092,0.29225435,0.48903818,0.09968018,0.09835589,0.0,0.28705127,0.20268278,0.0,0.09870346,0.10855861,0.21749323,0.21488083,0.29054979,0.39906158,0.21804643,0.0,0.53458037,0.08622834,0.61287535,0.41829613,0.20089961,0.10905538,0.10921367,0.10915034,0.11898169,0.29293241,0.0,0.0,0.41955222,0.51630835,0.50086527,0.50184867,0.52550079,0.0,0.61683102,0.20182668,0.10510467,0.10547396,0.18544205,0.416411,0.413482,0.40104083,0.42489827,0.41714065,0.40326666,0.40382081,0.11227782,0.31061363,0.08988248,0.3966056,0.11104216],"Materials":[0.09034638,0.1032586,0.0,0.0,0.10552268,0.10293724,0.09186526,0.0,0.0,0.0,0.0,0.0,0.0,0.09351768,0.0,0.0,0.0,0.18768298,0.10551347,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10237282,0.10622626,0.0,0.09961424,0.10264211,0.0,0.0,0.0,0.09652252,0.10779222,0.0,0.10169651,0.0,0.0,0.0,0.0,0.0,0.09540725,0.0,0.0,0.0,0.0,0.0,0.09022563,0.1092978,0.0,0.0,0.08643693,0.10235869,0.0,0.0,0.0,0.0,0.0,0.09465552,0.0,0.20833266,0.10040659,0.0,0.0,0.20093548,0.0,0.09727975,0.0,0.0,0.0,0.0,0.0,0.10028385,0.09795342,0.20560841,0.2015923,0.0,0.0,0.11545112,0.0,0.09731062,0.0,0.0,0.0,0.0,0.09778541,0.11133306,0.0,0.0,0.0,0.0,0.1045636,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.08560912,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0934141,0.0,0.0,0.19286009,0.0],"Real Estate":[0.0,0.0,0.09529169,0.0,0.0,0.10464117,0.10333686,0.0,0.0,0.19454932,0.18403161,0.10160714,0.0,0.0,0.0,0.0,0.10176114,0.0,0.0,0.0,0.0,0.0,0.0,0.21246888,0.21341268,0.20083021,0.20691922,0.21279895,0.21295762,0.21341161,0.0,0.0,0.19533036,0.21268482,0.1950793,0.20316255,0.0,0.0,0.19955299,0.20557916,0.09285364,0.38996709,0.0,0.0,0.10378921,0.0,0.0,0.09613814,0.0,0.10619334,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.21482961,0.0,0.0,0.10890734,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.3132106,0.0,0.30488028,0.0,0.0,0.28730319,0.29971436,0.28023016,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10133372,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10552788,0.0,0.0,0.0,0.0,0.10217422,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10552467,0.10175222,0.09788219,0.0,0.0],"Utilities":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.11430971,0.0,0.0,0.0,0.09996538,0.09208463,0.09312143,0.09122638,0.09127301,0.09685515,0.09781001,0.0,0.0,0.0977752,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10230747,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10184521,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.08867603,0.08732063,0.08957984,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09983125,0.3142001,0.18631261,0.19722211,0.20369359,0.20792412,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10286794,0.10478862,0.08920349,0.10422221,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.20027696,0.09795353,0.10198247,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09006278,0.09898861,0.0,0.0,0.33717078]}},{"model":"Momentum Pullback","period":"Monthly","size":25,"beta":1.0779779244118783,"alpha":0.04638268260628937,"se":0.02202575503150879,"sortino":1.1672096231127462,"calmar":0.4314533583605004,"turnover":[0.9990009990009989,1.3067435115524675,1.5327632338614121,1.3047139887900285,1.6292536047886945,1.4661622605223912,1.5288916756528466,1.1445000429120031,0.0,1.3911784071293574,0.0,1.2958845789316686,1.325481848173626,1.3148127350229617,1.2322371847520452,1.6154890330240224,1.2337205080021045,1.454952400513076,1.46978991208429,1.3787380623885936,1.5298462254925105,0.0,0.0,1.1198656161260647,0.0,0.0,0.0,0.0,0.0,0.0,1.4423935606926512,0.0,1.6126886762394395,1.5295195185725095,1.5350315057271355,1.6100748988493487,1.3747128615697037,0.0,1.3092290994402265,1.2967440468932006,1.6368369385434465,1.4607532878428011,1.3720103058515678,1.3763789911518185,1.2187311492705981,1.2276969373031024,1.5503369987791138,1.3999256308265282,1.3020746835329584,1.53375377782749,1.7019454915177654,1.620167482370716,1.2910906944884082,1.4567951179734184,1.5388961677069097,1.615870498286742,1.3822132557412659,1.3078288608683284,1.549413789694165,1.6091180763611792,1.0675295619207326,1.238093618735184,0.0,0.0,1.759483753015789,1.5371918610720483,1.6892652380424482,1.317299195160817,1.6824655028247932,1.2936173616865518,1.0611855284623217,1.4645212362667261,1.2212514936779308,1.1454609928415809,1.4516124599433515,1.1496255473890074,1.462981988673697,1.6049877140345323,1.4657324658037842,1.7664056650735165,1.2260541250622552,0.0,1.8439478306026749,0.0,1.6837101934956265,1.537426594745027,1.3239198841820903,1.3099530178860412,1.6207901801084026,1.6825064547610615,1.3223383576343526,1.469868263648165,1.6905858694690512,1.374534713105809,1.3158835138184746,0.0,0.0,1.622221967416021,1.5322334735696375,0.0,1.8453223377598174,1.5354727356469433,0.0,1.7699730826543494,0.0,1.614167308600933,1.4642093102653182,1.3740320739138066,1.606750928807474,1.2202351843304535,1.2958584606607262,1.2181785118362285,0.0,0.0,0.0,0.0,0.0,0.0,1.9182352235942934,1.5392277406103905,1.6069880971617083,1.779193859661015,1.998001998001998],"sectors":{"Communication Services":[0.03697129,0.07707489,0.0,0.04136084,0.03370673,0.03725422,0.0,0.05211942,0.06014857,0.0,0.0,0.03399394,0.04722083,0.0,0.08736848,0.03785408,0.04680414,0.03679155,0.15627249,0.06650432,0.06018088,0.04898657,0.05238411,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.04185781,0.04153688,0.11839709,0.03968375,0.0,0.0,0.0,0.04620148,0.04197278,0.03932536,0.04087594,0.16392834,0.04142253,0.07608313,0.07956214,0.03972467,0.08397816,0.0,0.08367265,0.07913324,0.08373002,0.0,0.0,0.08120325,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.03817415,0.0,0.0,0.07819095,0.03937627,0.04485341,0.04006333,0.11606374,0.07610481,0.0780926,0.11299578,0.0,0.03782935,0.07848455,0.0,0.0,0.0,0.04128427,0.04215953,0.0,0.0,0.08394032,0.0,0.0,0.07535621,0.17048212,0.0,0.04084058,0.08284278,0.07984304,0.07595759,0.07656414,0.0374132,0.0364916,0.03700807,0.04225477,0.0435947,0.03673971,0.03894175,0.03983946,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.04081053,0.0],"Consumer Discretionary":[0.32466134,0.24431577,0.16738226,0.08892818,0.16201995,0.06834183,0.2036796,0.18436385,0.19646604,0.04441547,0.05023653,0.08011287,0.313952,0.3288581,0.31584932,0.12441056,0.12654784,0.17408589,0.12779001,0.07851565,0.28899759,0.30184207,0.30001309,0.26557497,0.28162228,0.28873413,0.28661993,0.28097506,0.27535565,0.25588164,0.3090242,0.31005283,0.08065126,0.03708513,0.11792467,0.03957112,0.20850396,0.19502891,0.20048292,0.11776766,0.03670908,0.0367942,0.0,0.18023392,0.04329262,0.19084246,0.22831421,0.2514523,0.11679651,0.16389448,0.03781697,0.11720203,0.12231947,0.16196621,0.16362909,0.04071943,0.03985688,0.03718977,0.1201019,0.16460019,0.08053811,0.24739083,0.24746169,0.24055927,0.1567332,0.3672059,0.08301409,0.11865873,0.2504696,0.21063933,0.27021565,0.48493051,0.24890455,0.11947512,0.19322509,0.240013,0.07996314,0.11470329,0.11380483,0.0,0.03978842,0.04022218,0.07485367,0.07302407,0.08034254,0.0,0.0,0.03898118,0.04352567,0.03996649,0.11816742,0.27787394,0.27551691,0.11713384,0.11658165,0.11715112,0.11484348,0.15675604,0.3255197,0.32308319,0.0,0.08519728,0.08539721,0.09175221,0.08655338,0.20629198,0.20209454,0.1543814,0.1148362,0.15818586,0.2145493,0.12399355,0.12159402,0.12377907,0.12011838,0.11752584,0.12153075,0.12161093,0.12076317,0.07742186,0.2473276,0.12172595,0.12857307],"Consumer Staples":[0.0,0.0,0.0,0.0,0.03897627,0.0,0.0,0.03915461,0.0342079,0.0,0.0,0.08129107,0.0351984,0.03960823,0.0,0.0,0.0,0.03912856,0.04428246,0.12818454,0.04271285,0.04110428,0.04153305,0.12532008,0.12219694,0.11989289,0.11988728,0.12501776,0.13354963,0.13726099,0.11680069,0.10956946,0.11885253,0.12360992,0.07838712,0.03810957,0.03324248,0.04432256,0.04026573,0.04069899,0.15158605,0.0,0.0,0.0,0.0376975,0.03753735,0.0,0.0,0.03598427,0.03810992,0.0,0.03972041,0.03916961,0.0,0.03998269,0.0,0.0,0.0,0.0,0.0,0.04347651,0.0,0.0,0.0,0.07596459,0.24336581,0.08198648,0.08234474,0.11960068,0.11938568,0.16593391,0.04126584,0.04430436,0.15740834,0.15789051,0.19679662,0.19070168,0.12222956,0.04233093,0.12009025,0.0,0.0,0.03002268,0.03182954,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.04079893,0.12206367,0.12091015,0.0,0.0393882,0.03698464,0.0,0.0,0.08817742,0.08267551,0.16386932,0.15034216,0.11815668,0.12588089,0.04009384,0.04077613,0.04522763,0.0472094,0.05013199,0.04989918,0.05244765,0.08015375,0.0782703,0.0411438,0.0788047,0.0],"Energy":[0.0,0.0,0.03798965,0.04472017,0.0,0.04208349,0.0,0.0,0.0,0.0430086,0.04423812,0.0,0.0,0.0,0.0,0.11873607,0.15994031,0.19721949,0.17029674,0.0,0.11626614,0.12263887,0.1282845,0.07772743,0.07181809,0.07232362,0.06628765,0.06550572,0.06377411,0.06903793,0.08379236,0.08365605,0.0,0.03887494,0.04363693,0.04095426,0.04473269,0.04913697,0.0,0.06900236,0.12457405,0.07741149,0.11738701,0.03924697,0.0,0.04157248,0.0,0.07819824,0.07814306,0.09566389,0.04070998,0.04313055,0.04615936,0.16844516,0.1255561,0.31960585,0.26946871,0.17703025,0.06931381,0.0,0.0,0.0,0.0,0.0,0.0,0.03713032,0.0,0.0,0.0,0.0,0.0,0.0,0.03333958,0.0,0.0,0.0,0.0,0.0,0.0,0.09000373,0.0,0.0,0.04233366,0.04320412,0.07935196,0.26217833,0.24094438,0.08083573,0.06777085,0.04247496,0.0,0.0,0.0,0.03718648,0.03834625,0.04160328,0.04559466,0.04016847,0.12719109,0.13743341,0.0,0.04566385,0.04476841,0.03642869,0.03534275,0.11608264,0.03514699,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0],"Financials":[0.11594068,0.11746225,0.24444637,0.04204214,0.15337351,0.20428314,0.03926581,0.07662505,0.07169913,0.07493724,0.08054255,0.09301978,0.03960333,0.03636774,0.03635818,0.15813403,0.04030468,0.03741196,0.11347604,0.03682705,0.04052373,0.04394061,0.04310882,0.12464145,0.12088771,0.11709701,0.11566282,0.11592736,0.11707606,0.11606391,0.0,0.0,0.03919803,0.08213007,0.0,0.3649788,0.15507387,0.15072708,0.16297603,0.03926709,0.1199171,0.08177564,0.20405603,0.15247803,0.42836818,0.24333474,0.0,0.03967017,0.07441102,0.19225164,0.20310215,0.04004494,0.03930039,0.03775049,0.03889916,0.07927914,0.07947401,0.0,0.07651511,0.03791418,0.03818832,0.15691339,0.15945971,0.16123913,0.07749497,0.0,0.07816609,0.07733992,0.08098598,0.04267988,0.07899355,0.15517132,0.16497113,0.12662467,0.07544821,0.20629397,0.20327875,0.0,0.08201792,0.08295138,0.0,0.0,0.0782393,0.07266222,0.07580029,0.2421863,0.1501671,0.43650927,0.1511403,0.16756083,0.0,0.03735952,0.28755589,0.07952177,0.16318328,0.16502073,0.15851082,0.19641683,0.07832213,0.07938758,0.23691675,0.26873724,0.27363018,0.11182851,0.10760188,0.0,0.1199828,0.07958847,0.11394199,0.07761235,0.04128132,0.04143803,0.04854027,0.05326822,0.04699837,0.04739399,0.04159128,0.04106542,0.11395735,0.15846108,0.155482,0.11983892,0.19982096],"Health Care":[0.08704909,0.08036669,0.1192617,0.14985326,0.20767198,0.16384159,0.27502823,0.20159699,0.21296348,0.04007776,0.03286907,0.03712859,0.08381376,0.16515765,0.0787583,0.1227939,0.04149595,0.08428294,0.11511574,0.33115245,0.29276859,0.27583701,0.26857209,0.12350602,0.119627,0.11721919,0.12025045,0.12284878,0.12235285,0.12890569,0.07931831,0.08144213,0.12376488,0.07800616,0.36551708,0.15146353,0.15569052,0.15832191,0.20228572,0.07901632,0.20654416,0.16110388,0.28545299,0.08072497,0.23746501,0.16444837,0.24858335,0.19681152,0.25644014,0.04013804,0.31176439,0.28003696,0.19752691,0.12200986,0.03561597,0.12118961,0.08124019,0.12642812,0.07565943,0.39820818,0.27271626,0.24112365,0.25210492,0.25249544,0.37611836,0.08180619,0.31860088,0.28549187,0.2659188,0.22450429,0.15309118,0.0,0.0,0.0,0.0,0.08883265,0.03990587,0.11782684,0.12402914,0.12771892,0.0,0.0,0.23092669,0.22800332,0.0,0.04529085,0.0,0.0,0.11915951,0.16832499,0.15338679,0.20396771,0.18940451,0.20014283,0.1197714,0.11955905,0.12151344,0.0,0.03481362,0.0354651,0.11918261,0.03997851,0.03973174,0.12305884,0.12629221,0.10430775,0.04161876,0.1960461,0.17220822,0.19721269,0.22501445,0.22579303,0.23490108,0.23624475,0.2356605,0.23537397,0.23588554,0.23769046,0.09032454,0.04263733,0.08198646,0.0,0.08898635],"Industrials":[0.16746404,0.04514912,0.11800829,0.2863412,0.20499829,0.20114862,0.07919406,0.0371052,0.03699207,0.08650696,0.08599667,0.11638639,0.28633775,0.20072394,0.24814724,0.07670611,0.23248177,0.16231934,0.03580585,0.11694881,0.03843157,0.04244065,0.04437378,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.15567446,0.15678539,0.11853771,0.12599297,0.11370769,0.04180681,0.23904037,0.24107925,0.15815734,0.19918942,0.12312679,0.0,0.0,0.11458137,0.0,0.03914525,0.20148391,0.11542854,0.19687222,0.35606847,0.20498363,0.25040538,0.23260542,0.19056632,0.39280831,0.15821939,0.03606353,0.12501361,0.16281064,0.15628015,0.1982006,0.12218923,0.12047454,0.11832419,0.14677143,0.07654474,0.122862,0.12133258,0.0,0.13242593,0.08045033,0.08018864,0.11689296,0.20467024,0.04146103,0.04044833,0.0,0.04078836,0.15374867,0.11937622,0.15675763,0.1647277,0.19932763,0.1909132,0.35344833,0.08070316,0.19520135,0.27956096,0.27545021,0.16111884,0.11226282,0.15356362,0.0,0.03775165,0.16758489,0.1706122,0.17147143,0.07831978,0.15879098,0.14966062,0.31488269,0.15408777,0.16580268,0.12092558,0.11495669,0.11789692,0.12212295,0.11767381,0.0,0.11964309,0.07741871,0.07825657,0.07580952,0.07224728,0.07270478,0.07311657,0.07749229,0.07337283,0.15759379,0.11879933,0.16044183,0.08145302,0.06554598],"Information Technology":[0.15605466,0.27484218,0.15550292,0.2302208,0.15744135,0.16354652,0.19871485,0.16537507,0.1622307,0.20235393,0.20861332,0.36245901,0.15430969,0.1517098,0.10940192,0.32133955,0.27282855,0.15615174,0.19485212,0.16053405,0.08457541,0.08768785,0.08730311,0.11748521,0.12311842,0.1304684,0.13445957,0.13019188,0.12511403,0.12709544,0.09052697,0.09219893,0.03964385,0.15110009,0.04168919,0.0398172,0.12378724,0.1224518,0.0,0.08085643,0.03898359,0.0844143,0.15749169,0.19026185,0.12875351,0.12499256,0.20101163,0.16221587,0.08241081,0.0707222,0.11795022,0.07502517,0.19969958,0.16231746,0.15962407,0.16013221,0.41700227,0.28857216,0.4549392,0.1650857,0.15577822,0.16089521,0.15081653,0.15506084,0.08929078,0.08072277,0.11438631,0.23302693,0.16412974,0.06685225,0.12506614,0.11595521,0.19583995,0.31571681,0.07982033,0.11461965,0.08248156,0.11223244,0.16834924,0.0,0.07964943,0.08355707,0.22867198,0.24459946,0.32390849,0.32746728,0.12947938,0.12056945,0.34295346,0.34519768,0.44570085,0.28750591,0.16134982,0.28887581,0.23280703,0.22687405,0.23753993,0.28802337,0.07988272,0.08082733,0.24879062,0.28043819,0.27466648,0.47706442,0.48941364,0.32792017,0.36255245,0.28844091,0.08282087,0.24994946,0.11457987,0.41405774,0.4036543,0.39681611,0.40611808,0.3976951,0.38861109,0.3942341,0.20333464,0.24539747,0.15281532,0.40494766,0.21376465],"Materials":[0.1118589,0.04093692,0.03832642,0.0,0.04181193,0.04064506,0.03714233,0.0,0.0,0.0,0.0,0.0,0.03956426,0.07757454,0.04040551,0.04002571,0.03951166,0.07525881,0.04210855,0.03633133,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.08317138,0.08346106,0.08357467,0.03872278,0.04162627,0.04144326,0.03992887,0.03893151,0.07824194,0.12419508,0.07890592,0.08165513,0.19473634,0.07854456,0.04124052,0.04209372,0.0,0.07809317,0.03792804,0.0,0.0,0.03941371,0.03948924,0.03601278,0.0438846,0.03965113,0.03881558,0.03368681,0.04065991,0.0,0.0,0.0,0.0,0.0,0.03940364,0.03728868,0.11699262,0.08180524,0.0,0.12115542,0.08139583,0.0,0.07968373,0.0,0.0,0.0,0.0,0.08408489,0.16164671,0.03874764,0.08206553,0.0792725,0.03962744,0.03807299,0.08714839,0.04217408,0.20026748,0.0435434,0.0,0.0,0.0,0.0397293,0.04533229,0.0,0.03910205,0.03957527,0.03758976,0.08162318,0.03692448,0.03622456,0.0,0.0,0.0,0.0,0.0,0.0,0.03380599,0.0,0.0,0.0,0.0356187,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.03826094,0.03921504,0.0,0.15241922,0.04695077],"Real Estate":[0.0,0.11985218,0.11908238,0.0761834,0.0,0.07885553,0.16697512,0.24365979,0.22529212,0.31424367,0.30438267,0.11751219,0.0,0.0,0.08371104,0.0,0.04008511,0.03734972,0.0,0.0,0.03554324,0.03552208,0.03442745,0.08451534,0.08565099,0.08024165,0.08382677,0.08651096,0.0859662,0.08749253,0.08169164,0.08283413,0.23522717,0.28294107,0.07911397,0.2021717,0.0,0.0,0.15759032,0.16337174,0.07768049,0.27123315,0.0,0.0,0.04176012,0.03994994,0.04104477,0.03840553,0.03703578,0.04315136,0.0,0.03588761,0.0,0.0,0.0,0.0,0.03807884,0.21207928,0.0,0.07791161,0.21110197,0.0,0.0,0.0,0.03822304,0.03776145,0.08399154,0.0,0.04070426,0.04298094,0.0,0.08242515,0.0,0.0,0.20655392,0.0,0.16247382,0.0,0.0,0.15227665,0.27770893,0.26345717,0.03471267,0.03553154,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.11988981,0.0,0.0,0.0,0.03969524,0.0,0.0,0.03797255,0.04291426,0.04227896,0.0,0.0,0.03932313,0.0,0.0,0.08451782,0.0,0.12499121,0.03779026,0.04146407,0.04092097,0.04043438,0.04517268,0.04710687,0.0415625,0.04322124,0.07881135,0.16080298,0.0,0.04886645],"Utilities":[0.0,0.0,0.0,0.04035001,0.0,0.0,0.0,0.0,0.0,0.19445636,0.19312108,0.07809617,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.04500178,0.0,0.0,0.0,0.08122951,0.07507858,0.07402311,0.07300552,0.07302249,0.07681145,0.07826187,0.0,0.0,0.11869208,0.0,0.0,0.0,0.0,0.0,0.0,0.04043343,0.0,0.16628686,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.12093173,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.07148769,0.06968261,0.07232113,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.1675083,0.0,0.24119517,0.37030527,0.07558801,0.2688352,0.36403006,0.36876338,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.03665503,0.04278043,0.04364671,0.03637233,0.04078495,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.28133274,0.07923986,0.04066556,0.03857697,0.0332606,0.03149597,0.03075612,0.03358986,0.03788301,0.03801612,0.15239058,0.16098625,0.0,0.0,0.20749177]}},{"model":"Momentum Pullback","period":"Monthly","size":50,"beta":1.0657636217747883,"alpha":0.04196881680798471,"se":0.017393930971667367,"sortino":1.1743173664335795,"calmar":0.41697690810247057,"turnover":[0.999000999000999,1.0275152504018827,1.1778484656852677,1.146042784009204,1.3126270327653395,1.1050153592758936,1.2853965303090307,0.9475770552198179,0.0,1.3769936999870234,0.0,1.1427850762755618,0.9960019173655218,0.914232134338985,1.110816303279071,1.412552324515535,0.8807519246239123,1.3028985287334196,1.1098294947960015,0.9091437011174812,1.0974340473845146,0.0,0.0,1.085552725355728,0.0,0.0,0.0,0.0,0.0,0.0,1.4819604930728076,0.0,1.1315682880767715,1.0611686696550044,1.5275434316123175,1.415068389075803,1.1366194280825404,0.0,0.9018217125709904,0.9787484134283401,0.9968407060657969,1.226739634816222,1.220940237254531,1.0608037977055615,1.0193312792237028,1.0737270148079379,1.3823916051025955,1.2350674823414463,1.180572183334684,1.2331358359002849,1.493238018482059,1.3011783314894974,1.1370840977571937,1.223560292911322,1.3350516326120496,1.1490475837223806,1.3021287170090379,1.1498191466543828,1.42049018242509,1.377049004656355,0.9485000793456746,1.3093821085827881,0.0,0.0,1.4407993120951414,1.1078349369781066,1.1001249764566952,0.9648057560752921,1.4045557177390078,0.9332120806360031,0.7042846395932901,1.030916148251276,0.9494464214927758,1.0493054956879133,0.9789044922795265,0.8707153078503561,1.179881488738236,1.0588148798110537,1.3480567850616663,1.4189743932818693,1.2549168213006185,0.0,1.372724554275349,0.0,1.4056954602715408,1.072378350465325,1.1915317252109277,1.1066132793434305,1.1835256871955266,1.0692512012037634,1.3262433748211593,0.994117393855483,1.383045141323123,1.1341953546855843,1.3107201012378196,0.0,0.0,1.6120198368414262,1.136550902119004,0.0,1.4494004622290673,1.1934148658706978,0.0,1.3403189451763944,0.0,1.2174731819965792,1.2976384783242925,1.011114128128318,1.4461451869828186,0.9854407396254895,1.134708138746558,1.296998498767505,0.0,0.0,0.0,0.0,0.0,0.0,1.5603068948601413,1.147416525935378,1.1734087372598154,1.4128636679420472,1.4434445070422175],"sectors":{"Communication Services":[0.03641084,0.05825585,0.06137282,0.02098877,0.03649003,0.03867048,0.0,0.02633242,0.03064325,0.02141007,0.02520396,0.01693385,0.04328129,0.01926727,0.0438738,0.06097274,0.02307479,0.05787629,0.07866668,0.05263238,0.03043085,0.024476,0.02583642,0.02113779,0.01946901,0.01882733,0.0181902,0.01897793,0.02035008,0.02121853,0.0,0.0,0.02082094,0.03963736,0.07984677,0.03893112,0.0,0.0,0.0,0.04294547,0.05881325,0.04215826,0.03945049,0.08223237,0.04102354,0.03807665,0.03999016,0.03943176,0.04249052,0.01995073,0.07728148,0.07871551,0.06258262,0.0,0.01911743,0.05763346,0.0610273,0.0171594,0.01919741,0.01929783,0.0179666,0.0,0.0,0.0,0.0,0.03981966,0.0238768,0.01763598,0.05940032,0.04146711,0.02277935,0.05893222,0.08033958,0.07772527,0.05843604,0.07585537,0.0,0.0400185,0.05896595,0.01975545,0.0,0.0,0.02104884,0.02156107,0.0,0.0,0.06221431,0.0418613,0.06214449,0.05563551,0.14586103,0.02387083,0.02035646,0.04162062,0.0399155,0.03842696,0.03935336,0.0185805,0.01805332,0.01854453,0.02087331,0.02205335,0.01861778,0.04171459,0.04296113,0.0576409,0.0,0.04153664,0.02052964,0.0,0.03823837,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.02009527,0.02103925,0.03856026,0.0211098],"Consumer Discretionary":[0.22315736,0.18507121,0.14765395,0.17153024,0.08113264,0.07425587,0.14078199,0.13265216,0.14072017,0.10561044,0.1118649,0.15956145,0.23387213,0.20081646,0.28065875,0.22705665,0.18629946,0.12830741,0.14940672,0.20153257,0.22309293,0.22910461,0.22479424,0.21491173,0.22114084,0.22353972,0.22331678,0.22231102,0.21740504,0.20191589,0.21279883,0.21394818,0.05850583,0.06104992,0.13638352,0.09716368,0.22237901,0.21429551,0.13836772,0.09743359,0.0579934,0.09800267,0.0815064,0.11186639,0.08110819,0.15189939,0.13323479,0.18612205,0.15631092,0.14651547,0.06129234,0.13800172,0.1387061,0.15916944,0.10210895,0.08140252,0.062655,0.03984305,0.10218581,0.14237427,0.05891249,0.18585441,0.1901155,0.18593108,0.09855411,0.2047083,0.14567013,0.20335799,0.20311271,0.22707845,0.31227264,0.28605405,0.18170171,0.13780084,0.17556513,0.16113862,0.11863371,0.09612975,0.09837658,0.06057143,0.06085935,0.06028525,0.07924006,0.07580991,0.0989107,0.03701636,0.02077138,0.03962839,0.0852536,0.04103114,0.13470087,0.17875217,0.19625103,0.11923746,0.0760266,0.07862812,0.07830642,0.0964889,0.18026479,0.18116896,0.0641287,0.11790958,0.11674299,0.104276,0.1008645,0.14353495,0.12000959,0.19792987,0.0947064,0.12103697,0.21149012,0.1022406,0.09900744,0.1002356,0.0994123,0.09718722,0.0990825,0.10027424,0.08155527,0.0788211,0.1824789,0.13821213,0.10025661],"Consumer Staples":[0.06140639,0.0,0.01899395,0.0,0.05926377,0.02024941,0.07886042,0.04127172,0.03725119,0.07941838,0.07785869,0.08017517,0.03560963,0.06240932,0.02112299,0.02023361,0.020056,0.03822592,0.06266928,0.08435686,0.10598908,0.10122317,0.10438162,0.12105196,0.11756528,0.11508168,0.1171441,0.11842922,0.12519898,0.13070346,0.11883471,0.11302652,0.09892794,0.06213799,0.10034536,0.0191077,0.01674669,0.02244758,0.02002719,0.04002777,0.09537904,0.06175544,0.01957361,0.02115022,0.09577712,0.07992731,0.01831012,0.05960479,0.018207,0.01900213,0.0,0.03911747,0.01983354,0.02026074,0.07984853,0.0,0.0,0.0,0.02108437,0.0,0.0214407,0.03987389,0.04162591,0.0409885,0.11680904,0.14153009,0.10464416,0.08276916,0.07963327,0.0979078,0.14663185,0.08345401,0.06407508,0.14263904,0.15575999,0.13666239,0.15723684,0.14201499,0.02135639,0.1545219,0.07799937,0.0776757,0.03342352,0.03437128,0.0,0.01960714,0.0,0.01991771,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0593283,0.10113703,0.1012757,0.0,0.0199254,0.01874189,0.020441,0.02009348,0.04345562,0.11941621,0.10181665,0.15079923,0.09682929,0.1016471,0.03831717,0.03901262,0.04064068,0.04189922,0.04342264,0.04310547,0.04282572,0.07915062,0.05873522,0.04048187,0.06051093,0.0],"Energy":[0.02012564,0.0,0.05668326,0.04255409,0.01932458,0.02123396,0.03949507,0.01811217,0.0174605,0.0212909,0.02167531,0.0,0.0,0.0,0.0,0.0986219,0.11819932,0.13789508,0.08572641,0.0,0.05879072,0.06127617,0.06327133,0.03855877,0.03538671,0.03593423,0.03287201,0.03239281,0.03146951,0.03411646,0.04151054,0.04162979,0.04030464,0.01954221,0.04120681,0.02053399,0.04398953,0.04614428,0.02130861,0.03480777,0.06175183,0.07633176,0.09906435,0.06091878,0.01935788,0.03944511,0.01906661,0.03916739,0.03953813,0.04769934,0.0410451,0.06556305,0.04366137,0.10755704,0.10025371,0.15966721,0.13490001,0.12567352,0.03495224,0.0,0.0,0.0,0.0,0.0,0.0,0.01865546,0.0,0.0,0.02065364,0.02009167,0.02115033,0.0,0.03722296,0.01800612,0.0,0.0,0.0,0.0,0.01857506,0.066647,0.0,0.0,0.02158387,0.02209529,0.13491446,0.15072944,0.17888646,0.09863477,0.05206581,0.04072376,0.0,0.0,0.02026494,0.01868267,0.01917023,0.02104711,0.0234353,0.01994885,0.06292467,0.06886708,0.02224909,0.02310007,0.0226863,0.07361419,0.07512035,0.09733413,0.05383804,0.0,0.0,0.0,0.0,0.01981002,0.02062955,0.02004714,0.02006247,0.01969256,0.02010591,0.01946332,0.0,0.0189866,0.01623832,0.0,0.0],"Financials":[0.09703401,0.13582666,0.16377085,0.09841509,0.11377583,0.16384096,0.10014447,0.13277329,0.12909175,0.07676491,0.07976025,0.12702365,0.06125705,0.05865894,0.0758027,0.0787685,0.08019886,0.09530754,0.07663746,0.03872161,0.06182231,0.06320052,0.0629328,0.11997536,0.11818557,0.11954733,0.12002369,0.11816724,0.11566832,0.1166867,0.05783127,0.05851106,0.10323648,0.12168935,0.0,0.28453136,0.14024341,0.13551945,0.16310646,0.11828421,0.14274819,0.08013027,0.26118764,0.2144687,0.27260509,0.20312464,0.16160655,0.11928445,0.13234019,0.23379144,0.24513283,0.12068199,0.11752991,0.01889809,0.05844314,0.09871224,0.08059249,0.04264872,0.13611704,0.03846338,0.08049365,0.09920804,0.1004402,0.10106417,0.09866753,0.11710782,0.05836559,0.07734412,0.10185273,0.09949907,0.09848653,0.21500195,0.16403483,0.16147275,0.09700816,0.14219177,0.14299882,0.04046515,0.06140443,0.04197826,0.0582846,0.0567076,0.08166629,0.07875569,0.11656969,0.22371471,0.17101353,0.29700183,0.21128471,0.2103,0.03996452,0.0970149,0.26537849,0.1347022,0.16228568,0.16355406,0.16078748,0.15752723,0.11818752,0.1189931,0.15476192,0.25483465,0.25782982,0.11622861,0.1145615,0.04124397,0.07876402,0.08166839,0.05635315,0.05822589,0.05903332,0.0417806,0.04615861,0.04820052,0.04567454,0.04530511,0.04171568,0.04148811,0.11710382,0.07992532,0.16214563,0.07933797,0.19642988],"Health Care":[0.14893761,0.15847874,0.13761892,0.11256314,0.23025719,0.12296301,0.17577119,0.19911902,0.20549318,0.06054252,0.05569277,0.05805367,0.08250899,0.14188261,0.03955003,0.06116515,0.04058809,0.14335853,0.15414341,0.22235479,0.24696065,0.23809311,0.23625575,0.09922524,0.10735744,0.10836944,0.11252569,0.11536361,0.11641149,0.11245338,0.12078905,0.12121528,0.1430923,0.09167106,0.22478882,0.11486757,0.16074781,0.16105904,0.18135257,0.16326032,0.20600733,0.16111284,0.24388311,0.16220275,0.19834244,0.16204448,0.16437946,0.15513504,0.29627068,0.11747434,0.25002314,0.19643558,0.18274167,0.10005177,0.11757438,0.10087056,0.15997143,0.14402838,0.19574569,0.27808429,0.3376278,0.22241507,0.22980297,0.23078683,0.24990773,0.26358104,0.31562672,0.28180618,0.21356865,0.14977533,0.13541201,0.05928554,0.05383596,0.01885299,0.0,0.10827891,0.0199605,0.1191587,0.14214214,0.10549253,0.10101868,0.09947143,0.19112651,0.19161987,0.02013645,0.08179736,0.04339543,0.01934058,0.06024954,0.12463481,0.09717384,0.14373717,0.15377238,0.18036271,0.20249297,0.19877104,0.20216443,0.04093596,0.09754532,0.10025696,0.1027012,0.10133512,0.10235577,0.1212403,0.12442659,0.15467917,0.16595336,0.17601064,0.16537252,0.17781399,0.18857704,0.20791931,0.21188405,0.21476233,0.21142288,0.20627922,0.2043988,0.2026223,0.06456879,0.06049525,0.08047783,0.08462752,0.11248883],"Industrials":[0.1637136,0.14638618,0.1169717,0.26185729,0.21899141,0.25772605,0.14192727,0.09750597,0.10070073,0.12488886,0.12598246,0.14060938,0.24727014,0.20064612,0.26393789,0.09686853,0.17428242,0.16300134,0.05619565,0.14195667,0.10006566,0.1032474,0.10709133,0.04022944,0.04076926,0.04102528,0.03896223,0.04083903,0.04229248,0.04461811,0.1601781,0.1623378,0.13743582,0.12460491,0.17792241,0.14017773,0.17702618,0.17919014,0.19896719,0.19868309,0.1807358,0.01922658,0.0195779,0.15208177,0.10486224,0.13667879,0.26265527,0.09767092,0.1577017,0.3175195,0.18040284,0.22757016,0.19426292,0.25291101,0.26181492,0.22222912,0.05848168,0.10204969,0.10305996,0.18065568,0.13781012,0.08019744,0.07923577,0.07634903,0.1731578,0.05793156,0.08036088,0.1227328,0.11827243,0.17095574,0.0808384,0.13770209,0.22030186,0.12303472,0.02086942,0.08058296,0.04007899,0.09603633,0.17870241,0.12066049,0.09934523,0.10400761,0.22409434,0.21737039,0.28013446,0.19781409,0.21662983,0.22097912,0.27545235,0.22070166,0.13421565,0.19552185,0.0834239,0.03759529,0.26207605,0.26386668,0.26063811,0.17972868,0.15765052,0.15156612,0.23272194,0.15799135,0.16594028,0.11779362,0.11559276,0.058102,0.14317816,0.07765013,0.0,0.06034147,0.0379876,0.12244137,0.11713792,0.11583961,0.11414298,0.1158046,0.11995271,0.12123681,0.12006855,0.15897007,0.24099396,0.12143458,0.14624096],"Information Technology":[0.13391136,0.21834225,0.15744038,0.13456125,0.09896153,0.13713447,0.15892951,0.10460689,0.10464788,0.14225399,0.14603039,0.20141198,0.19681071,0.2202333,0.1720925,0.27669944,0.29866469,0.13870002,0.16871597,0.13782639,0.08349743,0.08365445,0.08275012,0.11729046,0.12137619,0.12808356,0.12858311,0.12388026,0.11705094,0.1186463,0.14395022,0.14453563,0.07984377,0.17375359,0.05865748,0.10329155,0.12280294,0.12373527,0.07937607,0.07839462,0.05876498,0.09987343,0.07928035,0.1153502,0.08595009,0.12656517,0.14070394,0.20538053,0.09897765,0.05663213,0.14482228,0.07618654,0.20111351,0.18382785,0.17861497,0.22140833,0.32495478,0.22111835,0.32846103,0.12306065,0.17766059,0.20729025,0.19331848,0.19751251,0.1460109,0.06111668,0.17182163,0.13547964,0.16316994,0.11235924,0.08227918,0.07820233,0.13599989,0.22060651,0.12009484,0.15447651,0.09863401,0.05600727,0.20674598,0.04134163,0.0798707,0.08099677,0.19530809,0.2041071,0.26572044,0.24990914,0.18824236,0.17918954,0.25354951,0.26734109,0.40790818,0.34117352,0.21772635,0.32926651,0.17896572,0.17625648,0.18328253,0.24696732,0.1647547,0.15910187,0.32515041,0.26012763,0.25419458,0.34539056,0.34767082,0.34129514,0.27952575,0.26090463,0.10825041,0.26603409,0.11687508,0.27006127,0.25965276,0.26329909,0.2704912,0.26144142,0.25390007,0.25925184,0.18529026,0.1655802,0.13480048,0.34162662,0.22865136],"Materials":[0.0749655,0.03781271,0.03958823,0.07733878,0.04029413,0.04081977,0.01854614,0.06177377,0.06120981,0.03784585,0.03786893,0.02150584,0.01987636,0.05750191,0.0609242,0.03822315,0.03887411,0.05854307,0.06422218,0.0982442,0.01439429,0.01703529,0.01491775,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.04120291,0.04153276,0.04157177,0.06165481,0.04292409,0.02077917,0.0782311,0.08011027,0.09885069,0.12335503,0.09929965,0.04040016,0.13720266,0.07972881,0.04092069,0.04224505,0.03942284,0.07896678,0.03942416,0.01989904,0.0,0.03999074,0.03956836,0.03776906,0.04214399,0.03885629,0.03967177,0.05734794,0.03943382,0.0,0.0,0.02022733,0.0196055,0.01919041,0.01993399,0.03787947,0.05799686,0.06005772,0.01982037,0.05969004,0.06141321,0.0192783,0.04062635,0.02187788,0.0,0.04142238,0.01976373,0.06120507,0.10136453,0.0397862,0.08162893,0.08115955,0.03746159,0.03601345,0.08361379,0.03941175,0.1188467,0.06329189,0.0,0.03963203,0.02073137,0.01992956,0.0225953,0.0,0.03768027,0.03736867,0.03333728,0.06029512,0.07696418,0.07717163,0.0,0.0,0.0,0.02170508,0.02283794,0.02091282,0.03931487,0.02094363,0.02022923,0.02037414,0.01747729,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.06103432,0.05948243,0.03965993,0.11480586,0.02332199],"Real Estate":[0.04033767,0.05982639,0.09990594,0.05971555,0.06077774,0.10108503,0.14554393,0.1643279,0.15355006,0.19478728,0.18571576,0.07805782,0.05951134,0.03858408,0.04203714,0.04139033,0.01976226,0.03878479,0.08416773,0.0,0.07495607,0.07868927,0.07776864,0.10535328,0.10616093,0.09972994,0.10057535,0.10238407,0.10233876,0.10579779,0.10290437,0.10326299,0.17651778,0.20325298,0.09962571,0.14118764,0.01825233,0.01771314,0.09864349,0.08241176,0.03850652,0.19747128,0.01927348,0.0,0.02091995,0.01999339,0.02063025,0.01923629,0.01873903,0.02151587,0.0,0.01773723,0.0,0.03911473,0.04007997,0.01922026,0.07774553,0.18833342,0.01976262,0.1368183,0.16808805,0.03784723,0.04034077,0.04042646,0.09695891,0.05766991,0.04163721,0.01881641,0.02051594,0.02117556,0.01941771,0.04158182,0.02186178,0.07798389,0.14399051,0.07942436,0.1624224,0.0619907,0.05527654,0.11715338,0.17847437,0.17190315,0.09458276,0.09759664,0.0,0.0,0.0,0.02015487,0.0,0.0,0.01944453,0.0,0.0,0.0807202,0.0,0.0,0.0,0.05947294,0.0,0.0,0.05664139,0.04272284,0.0428906,0.03759606,0.03587094,0.01937924,0.0,0.01971762,0.12540802,0.01961418,0.18803065,0.0572033,0.06246915,0.05930017,0.05957192,0.06444281,0.06594371,0.06403837,0.11768165,0.13698469,0.08168382,0.02088413,0.06843262],"Utilities":[0.0,0.0,0.0,0.02047582,0.04073113,0.022021,0.0,0.02152468,0.0192315,0.1351868,0.13234657,0.11666718,0.02000237,0.0,0.0,0.0,0.0,0.0,0.01944849,0.02237454,0.0,0.0,0.0,0.12226595,0.11258875,0.10986148,0.10780685,0.10725481,0.1118144,0.11384336,0.0,0.0,0.09974273,0.04100584,0.03829902,0.01942848,0.01958098,0.01978534,0.0,0.02039636,0.0,0.12353732,0.0,0.0,0.03913279,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.08044027,0.0,0.0,0.0,0.06179754,0.0,0.0812456,0.0,0.10708633,0.10551491,0.10775101,0.0,0.0,0.0,0.0,0.0,0.0,0.01931879,0.02050768,0.0,0.0,0.22827591,0.01996674,0.240271,0.28697354,0.05708997,0.23209171,0.26251877,0.26779295,0.02046413,0.02069931,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.02023116,0.05781234,0.02138699,0.02208088,0.01869509,0.06072621,0.02251795,0.02305406,0.02077205,0.0,0.0,0.0,0.0,0.02242205,0.0,0.0218218,0.25835141,0.17972997,0.04064342,0.14022636,0.14404791,0.13767485,0.1373225,0.14642442,0.15179516,0.1487993,0.17354673,0.16192384,0.0,0.0,0.10306797]}},{"model":"Momentum Pullback","period":"Quarterly","size":10,"beta":1.1754864812027948,"alpha":-0.032353444983773266,"se":0.03391056758565885,"sortino":0.6007868424359372,"calmar":0.17310223521657758,"turnover":[0.9990009990009989,0.0,0.0,1.7985611510791366,0.0,0.0,1.998001998001998,0.0,0.0,1.9980019980019978,0.0,0.0,1.2454314850108064,0.0,0.0,1.6280099865454976,0.0,0.0,1.9980019980019987,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,1.9980019980019978,0.0,0.0,1.5990405756546073,0.0,0.0,1.7985611510791364,0.0,0.0,1.606449626207927,0.0,0.0,1.9980019980019976,0.0,0.0,1.7985611510791366,0.0,0.0,1.7985611510791364,0.0,0.0,1.609231942093721,0.0,0.0,1.6228128491374698,0.0,0.0,1.411931757166069,0.0,0.0,1.7985611510791362,0.0,0.0,0.0,0.0,0.0,1.998001998001998,0.0,0.0,1.7985611510791368,0.0,0.0,1.4057504757799513,0.0,0.0,1.821726991558607,0.0,0.0,1.6006844864730436,0.0,0.0,0.0,0.0,0.0,1.798561151079137,0.0,0.0,1.9980019980019985,0.0,0.0,1.9980019980019978,0.0,0.0,1.7985611510791366,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,1.7985611510791368,0.0,0.0,1.9980019980019976,0.0,0.0,1.7985611510791366,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,1.9980019980019978,0.0,0.0],"sectors":{"Communication Services":[0.0,0.0,0.0,0.10582362,0.09346091,0.08871533,0.0,0.0,0.0,0.0,0.0,0.0,0.11536134,0.1107541,0.12242967,0.0,0.0,0.0,0.19863628,0.17282075,0.12545005,0.09411234,0.08458062,0.08944875,0.10101023,0.10028261,0.08932172,0.0682867,0.06574182,0.06544914,0.0,0.0,0.0,0.10685351,0.0982723,0.10215029,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0969163,0.08510434,0.08757597,0.11007901,0.11508366,0.09574299,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09737157,0.10730723,0.10226508,0.0,0.0,0.0,0.19415392,0.20680251,0.19510782,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10126647,0.12043529,0.12238067,0.10148123,0.09892078,0.10107692,0.10490116,0.09675623,0.08681549,0.08753026,0.09300814,0.09682965,0.09053828,0.09996164,0.10031176,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0],"Consumer Discretionary":[0.50556551,0.50348611,0.52495927,0.09916901,0.08196581,0.08409257,0.30815512,0.30649025,0.3115119,0.10947209,0.11951298,0.12423593,0.40344719,0.42622053,0.43290493,0.10568878,0.09830396,0.1025404,0.21387274,0.23671048,0.22376505,0.22325491,0.21039605,0.19957526,0.19409014,0.2051042,0.21429561,0.22994489,0.21167523,0.21972973,0.58541752,0.58666465,0.58289786,0.09540139,0.08977687,0.08238145,0.31500263,0.29070657,0.28586576,0.19324621,0.19545234,0.19899014,0.0,0.0,0.0,0.17912653,0.15856295,0.16729373,0.09752447,0.11033634,0.10267918,0.19086532,0.19208641,0.18127108,0.0,0.0,0.0,0.0,0.0,0.0,0.09501255,0.10168279,0.09833957,0.1010453,0.09602127,0.09117138,0.0,0.0,0.0,0.11444786,0.11772561,0.1229909,0.20211586,0.19591516,0.19454,0.31258395,0.31230372,0.31858061,0.0,0.0,0.0,0.0,0.0,0.0,0.10531316,0.11530548,0.11155286,0.0,0.0,0.0,0.09556768,0.09214278,0.09534073,0.28800979,0.27941098,0.28551732,0.27774454,0.27194552,0.26572146,0.26268533,0.2403266,0.22746289,0.23356932,0.23224052,0.23812422,0.31016056,0.31987329,0.31696933,0.09824086,0.10625089,0.10659971,0.2050787,0.2008614,0.20373837,0.19552722,0.19175255,0.19484397,0.19971115,0.19859507,0.20053363,0.29901529,0.30024359,0.28286241],"Consumer Staples":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.11096076,0.1192554,0.12997506,0.12705989,0.13723763,0.14392642,0.12227671,0.12920693,0.13053001,0.13304307,0.14381674,0.14938413,0.0895136,0.07718027,0.06960475,0.0,0.0,0.0,0.08449676,0.11121345,0.11209628,0.0,0.0,0.0,0.0,0.0,0.0,0.09656306,0.1065673,0.10905466,0.08967221,0.10094127,0.11064011,0.0,0.0,0.0,0.09957981,0.09342657,0.09799757,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10484344,0.11415995,0.11687803,0.0,0.0,0.0,0.0,0.0,0.0,0.29526691,0.27524307,0.28939523,0.10433912,0.10787157,0.10441147,0.10445828,0.08200141,0.08662686,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.28603224,0.27928338,0.29601974,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0],"Energy":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.11032387,0.10987751,0.11707715,0.10000566,0.10942787,0.09900999,0.0,0.0,0.0,0.08812056,0.09583238,0.08721875,0.09610099,0.10251193,0.08364351,0.10694323,0.11446399,0.11119512,0.0,0.0,0.0,0.1071623,0.12494823,0.12009964,0.10840648,0.1170958,0.11393067,0.17570782,0.15154278,0.1426068,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.20356014,0.2002742,0.19050064,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09677109,0.08267231,0.08715115,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0],"Financials":[0.20193127,0.19433112,0.18225387,0.0,0.0,0.0,0.0,0.0,0.0,0.18469999,0.19161118,0.2044871,0.09675165,0.10117234,0.09897313,0.09990731,0.10340616,0.10540518,0.18791916,0.18934208,0.22668743,0.22560589,0.2145447,0.2062307,0.19478626,0.18764106,0.19661155,0.20098887,0.21904472,0.20480633,0.0,0.0,0.0,0.0,0.0,0.0,0.10460352,0.10615473,0.10594636,0.0,0.0,0.0,0.30357352,0.30619024,0.30859842,0.20749654,0.21134232,0.20664505,0.08743692,0.08739625,0.09390602,0.09949577,0.10265336,0.10324407,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.20075972,0.18705337,0.19008202,0.0,0.0,0.0,0.2037186,0.20846319,0.20825891,0.09963934,0.10342263,0.10033444,0.10224892,0.10340521,0.09652152,0.09639185,0.09418237,0.09641713,0.0,0.0,0.0,0.70719092,0.70821119,0.71879759,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0983048,0.10254549,0.09762097,0.1015538,0.11528763,0.12503564,0.11195563,0.11480812,0.10480728,0.1026575,0.08930441,0.08865778,0.09013954,0.0866576,0.06236],"Health Care":[0.0,0.0,0.0,0.10030696,0.10173972,0.11051997,0.20449901,0.19847412,0.21845908,0.0,0.0,0.0,0.0,0.0,0.0,0.09843996,0.10522424,0.11261735,0.0933771,0.10726321,0.12063254,0.12288833,0.12707274,0.12696124,0.11503758,0.1064754,0.10701269,0.09419901,0.10211688,0.10355046,0.11237219,0.12005131,0.12171677,0.10525658,0.10905057,0.10225576,0.29125278,0.29199048,0.30346034,0.09725054,0.09983182,0.10337341,0.50229474,0.51334882,0.52924323,0.21020312,0.22034294,0.21402138,0.40543978,0.38812589,0.39188892,0.49808339,0.48609527,0.50696267,0.0,0.0,0.0,0.0,0.0,0.0,0.29612502,0.29299997,0.29643556,0.29157171,0.29722933,0.30919805,0.29918376,0.30824506,0.30635375,0.46071126,0.45147811,0.4631596,0.0,0.0,0.0,0.0,0.0,0.0,0.10872699,0.10987231,0.11267676,0.09383401,0.07962324,0.08761907,0.0,0.0,0.0,0.0,0.0,0.0,0.09594049,0.08659212,0.08420176,0.40011989,0.40660776,0.39814436,0.40346712,0.41289257,0.41054952,0.41885085,0.43402865,0.4453464,0.45371725,0.45224426,0.44626225,0.27992113,0.27828211,0.27214067,0.21204048,0.20089169,0.18209253,0.18447538,0.18535056,0.18800994,0.18916735,0.18854747,0.19819328,0.2070637,0.20374007,0.21773387,0.21033839,0.21424384,0.24916023],"Industrials":[0.0,0.0,0.0,0.40844592,0.41566699,0.39998402,0.0941832,0.08721669,0.08469984,0.11167386,0.10301168,0.08748466,0.197291,0.19492206,0.18353091,0.09710897,0.1006222,0.11486891,0.0897205,0.07176593,0.08671229,0.10520665,0.125181,0.13257208,0.15298446,0.15773794,0.15320984,0.16824976,0.14257787,0.1400478,0.0,0.0,0.0,0.10747157,0.10900343,0.1078158,0.20464432,0.19993477,0.19263126,0.20760503,0.20542268,0.19907733,0.0,0.0,0.0,0.0,0.0,0.0,0.10826903,0.11136567,0.123621,0.10439322,0.09421673,0.08842254,0.58773565,0.57824858,0.57270443,0.10438913,0.10741545,0.09804486,0.29048015,0.28734099,0.28689772,0.28103404,0.2635697,0.25598441,0.0,0.0,0.0,0.32746931,0.32348905,0.31158442,0.20463144,0.21150051,0.21520895,0.0,0.0,0.0,0.19540572,0.20419244,0.20804282,0.20826471,0.21467162,0.20590503,0.48868593,0.48486361,0.48295405,0.08924893,0.09151461,0.09070177,0.09435001,0.09952783,0.09879722,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.20761934,0.21512756,0.21698706,0.0,0.0,0.0,0.09248113,0.08501841,0.08217522,0.07845152,0.08775122,0.09888881,0.08674684,0.08900027,0.08016546,0.21274212,0.20660524,0.22486301],"Information Technology":[0.20215684,0.20728541,0.19968653,0.28625449,0.30716657,0.31668811,0.19796054,0.20301519,0.19833783,0.39960475,0.40183256,0.39328366,0.18714881,0.16693096,0.16216137,0.59885498,0.59244344,0.56456816,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.17271223,0.16055995,0.18404204,0.0,0.0,0.0,0.10040629,0.10040762,0.10478482,0.09803075,0.07794901,0.07851484,0.10275123,0.10361617,0.10421409,0.10157858,0.08675092,0.08152178,0.0,0.0,0.0,0.09498027,0.10287346,0.11095946,0.41863651,0.44307093,0.45915726,0.20947494,0.22311407,0.22275151,0.23162185,0.24724995,0.24595082,0.18688042,0.18293721,0.18774037,0.0,0.0,0.0,0.29225435,0.27508802,0.2731271,0.09835589,0.10222808,0.0965819,0.20268278,0.20458984,0.21169026,0.21227268,0.23732467,0.23604727,0.29054979,0.30628345,0.31279156,0.0,0.0,0.0,0.61287535,0.60130198,0.59927961,0.10905538,0.10924477,0.10953171,0.1123034,0.12278901,0.13023857,0.13205873,0.14042943,0.13540439,0.13306175,0.133885,0.13321876,0.0,0.0,0.0,0.10510467,0.11721844,0.11986408,0.416411,0.413482,0.40104083,0.42489827,0.41714065,0.40326666,0.40382081,0.41936018,0.41290926,0.08988248,0.09742575,0.1119713],"Materials":[0.09034638,0.09489736,0.09310033,0.0,0.0,0.0,0.09186526,0.09884827,0.0920985,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10551347,0.10284215,0.08677758,0.101872,0.10098725,0.10128555,0.11981462,0.11355186,0.10901859,0.1052877,0.11502676,0.11703241,0.10237282,0.10622626,0.10870348,0.09961424,0.10735059,0.10458174,0.0,0.0,0.0,0.10779222,0.11135914,0.11287995,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.1092978,0.1083556,0.10440788,0.08643693,0.07493886,0.07648912,0.0,0.0,0.0,0.0,0.0,0.0,0.20833266,0.20760441,0.19894583,0.0,0.0,0.0,0.09727975,0.10903313,0.10886503,0.0,0.0,0.0,0.10028385,0.09122215,0.0874465,0.09543033,0.11038712,0.10842442,0.11545112,0.09354745,0.09270153,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0],"Real Estate":[0.0,0.0,0.0,0.0,0.0,0.0,0.10333686,0.10595547,0.09489285,0.19454932,0.18403161,0.19050865,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.21268482,0.21655841,0.21776292,0.0,0.0,0.0,0.20557916,0.19169401,0.1936756,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.21482961,0.22303198,0.22370195,0.10890734,0.09486218,0.09557565,0.09472711,0.09592976,0.09769534,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10133372,0.10581572,0.10572969,0.10158379,0.09561667,0.10667496,0.09887483,0.09220718,0.09495667,0.08911341,0.08166859,0.08208302,0.10552788,0.10404473,0.10675178,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09788219,0.09482397,0.06878306],"Utilities":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.18631261,0.17884648,0.17921067,0.18934813,0.18180958,0.17896024,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.20027696,0.19381011,0.19780297,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0]}},{"model":"Momentum Pullback","period":"Quarterly","size":25,"beta":1.133063198843187,"alpha":0.005656663565507463,"se":0.02319235399535406,"sortino":0.889204142411756,"calmar":0.3106195450165793,"turnover":[0.9990009990009989,0.0,0.0,1.5260809911874824,0.0,0.0,1.6924745764776237,0.0,0.0,1.439795926623491,0.0,0.0,1.5317915762543963,0.0,0.0,1.3700594123200527,0.0,0.0,1.6826364024190823,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,1.83845569721434,0.0,0.0,1.4515222020345822,0.0,0.0,1.5197264347036936,0.0,0.0,1.2221398871098244,0.0,0.0,1.6313887970330716,0.0,0.0,1.6926118550685303,0.0,0.0,1.6819063163625678,0.0,0.0,1.4443594375434086,0.0,0.0,1.5348828354959583,0.0,0.0,1.4634231093299728,0.0,0.0,1.7586634158039893,0.0,0.0,0.0,0.0,0.0,1.83845569721434,0.0,0.0,1.440506058625669,0.0,0.0,1.28425485575873,0.0,0.0,1.2933587186370563,0.0,0.0,1.5278546193953986,0.0,0.0,0.0,0.0,0.0,1.8414729965885586,0.0,0.0,1.6874464113944074,0.0,0.0,1.9980019980019978,0.0,0.0,1.603645684008408,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,1.7586634158039893,0.0,0.0,1.9980019980019987,0.0,0.0,1.6007657342546067,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,1.918235223594293,0.0,0.0],"sectors":{"Communication Services":[0.03697129,0.03528735,0.03445221,0.04136084,0.03533485,0.03229434,0.0,0.0,0.0,0.0,0.0,0.0,0.04722083,0.04458881,0.04947748,0.03785408,0.0449502,0.04479337,0.15627249,0.14873997,0.13320735,0.11833651,0.11408647,0.11827671,0.12266655,0.1211488,0.11507331,0.10055068,0.10076262,0.10058894,0.0,0.0,0.0,0.04153688,0.03782171,0.03995279,0.0,0.0,0.0,0.04620148,0.04712918,0.04579234,0.04087594,0.04914664,0.05046406,0.07608313,0.07489711,0.07444982,0.08397816,0.08078113,0.07346753,0.07913324,0.08206356,0.08308271,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.03937627,0.04347203,0.04132503,0.11606374,0.11383458,0.11362924,0.11299578,0.1200182,0.11265424,0.07848455,0.08373295,0.08362862,0.0829427,0.08596731,0.08368317,0.0,0.0,0.0,0.0,0.0,0.0,0.17048212,0.17497484,0.16949425,0.08284278,0.0800816,0.08176377,0.0942016,0.09650631,0.09290749,0.09642936,0.10111868,0.10999209,0.09765796,0.10247868,0.10221474,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0],"Consumer Discretionary":[0.32466134,0.3242908,0.34440351,0.08892818,0.0741044,0.06629163,0.2036796,0.20114218,0.20744427,0.04441547,0.05023653,0.05132812,0.313952,0.321389,0.32092691,0.12441056,0.12457535,0.12627984,0.12779001,0.1354658,0.1275941,0.13003309,0.12486936,0.12165196,0.11512321,0.11972021,0.12282701,0.12843761,0.11784975,0.12026174,0.3090242,0.31005283,0.31140178,0.03708513,0.0345521,0.03222085,0.20850396,0.19502891,0.19147391,0.11776766,0.1198853,0.1209698,0.0,0.0,0.0,0.19084246,0.17435114,0.17549962,0.11679651,0.11707622,0.11991902,0.11720203,0.11623851,0.1161851,0.16362909,0.15946383,0.15967314,0.03718977,0.03827713,0.03948553,0.08053811,0.08298821,0.08144772,0.08462059,0.08169038,0.08306022,0.08301409,0.08412956,0.08855659,0.21063933,0.20384913,0.21013839,0.24890455,0.24894025,0.24332547,0.240013,0.23475207,0.23647985,0.11380483,0.11446561,0.11484618,0.11694541,0.11141398,0.10655609,0.08034254,0.08432113,0.08272556,0.03898118,0.04610113,0.04456506,0.11816742,0.11250491,0.10941576,0.11713384,0.11575703,0.11593948,0.11282178,0.10946991,0.10478691,0.10417447,0.09399158,0.08982998,0.09351679,0.0929335,0.09559223,0.20629198,0.2171085,0.21530873,0.1148362,0.11929172,0.12131122,0.12399355,0.12159402,0.12377907,0.12011838,0.11752584,0.12153075,0.12161093,0.1213546,0.12478095,0.2473276,0.2429688,0.20692274],"Consumer Staples":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0351984,0.03425119,0.03644755,0.0,0.0,0.0,0.04428246,0.0472848,0.04869652,0.04746515,0.05119752,0.05348208,0.04678034,0.04928237,0.05106125,0.05109987,0.05303387,0.05485615,0.11680069,0.10956946,0.10552562,0.12360992,0.12259758,0.11562812,0.03324248,0.04432256,0.04516498,0.04069899,0.04258869,0.04360785,0.0,0.0,0.0,0.03753735,0.04138845,0.04213857,0.03598427,0.0401235,0.04371176,0.03972041,0.03871983,0.03888539,0.03998269,0.03808926,0.04051915,0.0,0.0,0.0,0.04347651,0.04440614,0.03991374,0.04008118,0.03985341,0.03899282,0.08198648,0.08850835,0.08955711,0.11938568,0.12624834,0.12999785,0.04430436,0.0419366,0.04161611,0.19679662,0.18855649,0.19928936,0.04233093,0.04363798,0.04238124,0.04140189,0.03140179,0.03339021,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.08817742,0.08630423,0.08666649,0.15034216,0.14836959,0.15554133,0.04009384,0.04077613,0.04522763,0.0472094,0.05013199,0.04989918,0.05244765,0.05075555,0.04650078,0.0411438,0.04032077,0.04993523],"Energy":[0.0,0.0,0.0,0.04472017,0.04583082,0.04599671,0.0,0.0,0.0,0.0430086,0.04423812,0.04657173,0.0,0.0,0.0,0.11873607,0.11622196,0.11951104,0.17029674,0.16265231,0.15542536,0.15694248,0.15370424,0.15267599,0.14044088,0.13710901,0.12541209,0.12568535,0.12702809,0.13088118,0.08379236,0.08365605,0.08372052,0.03887494,0.04211511,0.03872456,0.04473269,0.04913697,0.05026747,0.06900236,0.07296727,0.06523342,0.11738701,0.11884385,0.10669976,0.04157248,0.04445536,0.04296564,0.07814306,0.09339439,0.09686924,0.04313055,0.05091172,0.04846453,0.1255561,0.12973158,0.12254017,0.17703025,0.15152218,0.1427826,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.03333958,0.02811774,0.02835329,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.07935196,0.07384432,0.07527086,0.08083573,0.07792151,0.07483579,0.0,0.0,0.0,0.03718648,0.03667525,0.04088107,0.04422983,0.0459492,0.04365916,0.0467995,0.05658619,0.05542592,0.05856319,0.06166947,0.06210233,0.11608264,0.09913652,0.10246685,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0],"Financials":[0.11594068,0.11570635,0.1124916,0.04204214,0.03983385,0.04261713,0.03926581,0.03523017,0.03503552,0.07493724,0.08054255,0.08448392,0.03960333,0.04073126,0.039998,0.15813403,0.15865304,0.15664553,0.11347604,0.11087185,0.11979701,0.12026268,0.11520501,0.11483174,0.11235231,0.10891272,0.11394866,0.11201412,0.11482667,0.11207621,0.0,0.0,0.0,0.08213007,0.08063875,0.08147853,0.15507387,0.15072708,0.15053344,0.03926709,0.04074967,0.04353555,0.20405603,0.19762002,0.19951123,0.24333474,0.2519554,0.24990655,0.07441102,0.07202117,0.07565235,0.04004494,0.04182739,0.0416627,0.03889916,0.03824819,0.03789063,0.0,0.0,0.0,0.03818832,0.0391904,0.04202373,0.0436862,0.04282372,0.04334116,0.07816609,0.07437876,0.074916,0.04267988,0.04224653,0.04250233,0.16497113,0.16867781,0.1671936,0.20629397,0.21303758,0.21134618,0.08201792,0.08234603,0.07797796,0.07653829,0.07378442,0.07348723,0.07580029,0.08002615,0.07782451,0.43650927,0.43104155,0.44076302,0.0,0.0,0.0,0.07952177,0.08355602,0.08620246,0.08219065,0.08519791,0.08619384,0.08455004,0.0838329,0.08207402,0.08148821,0.08557821,0.08347868,0.0,0.0,0.0,0.11394199,0.11288988,0.10643486,0.04143803,0.04854027,0.05326822,0.04699837,0.04739399,0.04159128,0.04106542,0.03589009,0.03523768,0.155482,0.15275323,0.14453157],"Health Care":[0.08704909,0.08647186,0.0825012,0.14985326,0.15194526,0.1604506,0.27502823,0.25856343,0.26974852,0.04007776,0.03286907,0.03858197,0.08381376,0.08693359,0.08755209,0.1227939,0.11985908,0.12462771,0.11511574,0.12686554,0.13103416,0.13366103,0.14014121,0.13577265,0.15010926,0.15340076,0.16183114,0.17363943,0.18818554,0.17641437,0.07931831,0.08144213,0.08226978,0.07800616,0.08775084,0.08354059,0.15569052,0.15832191,0.16264873,0.07901632,0.07962477,0.08408661,0.28545299,0.28644933,0.29879607,0.16444837,0.16781068,0.16538247,0.25644014,0.24625714,0.23809344,0.28003696,0.28165877,0.28536262,0.03561597,0.03713129,0.03489857,0.12642812,0.12084164,0.11959147,0.27271626,0.27091867,0.28021623,0.27958457,0.28578694,0.29271967,0.31860088,0.31684243,0.30854557,0.22450429,0.21789102,0.22518177,0.0,0.0,0.0,0.08883265,0.08463526,0.08470136,0.12402914,0.12314182,0.11956153,0.11058888,0.10000099,0.10573126,0.0,0.0,0.0,0.0,0.0,0.0,0.15338679,0.15101138,0.15241842,0.20014283,0.20544492,0.19568205,0.19825717,0.19971773,0.19534972,0.19935068,0.2004158,0.20763879,0.21655024,0.21295962,0.21292102,0.10430775,0.10743249,0.10382457,0.17220822,0.1700837,0.16337873,0.22579303,0.23490108,0.23624475,0.2356605,0.23537397,0.23588554,0.23769046,0.23776033,0.24492961,0.08198646,0.08343508,0.09104177],"Industrials":[0.16746404,0.17256836,0.16587115,0.2863412,0.28442195,0.27793968,0.07919406,0.0729639,0.07318947,0.08650696,0.08599667,0.07968212,0.28633775,0.28488228,0.28365458,0.07670611,0.07652428,0.08295474,0.03580585,0.02845521,0.03248767,0.03930154,0.04669971,0.04926288,0.05852844,0.06016472,0.05993324,0.06462224,0.05257702,0.05142771,0.15567446,0.15678539,0.15667413,0.12599297,0.12778195,0.12894061,0.23904037,0.24107925,0.23775,0.19918942,0.20051742,0.19707018,0.0,0.0,0.0,0.03914525,0.0373942,0.03836275,0.19687222,0.19443562,0.19680128,0.25040538,0.24301359,0.23398003,0.39280831,0.38899099,0.39175735,0.12501361,0.13416263,0.13349427,0.1982006,0.19960147,0.20058727,0.19085399,0.18492412,0.18409804,0.122862,0.1220153,0.12494651,0.13242593,0.13105107,0.12591039,0.11689296,0.11951069,0.12370234,0.04044833,0.04209317,0.04274617,0.15374867,0.15828579,0.15867511,0.1559111,0.15464852,0.15079716,0.35344833,0.34844739,0.34813998,0.27956096,0.28131577,0.2772059,0.11226282,0.11031401,0.10984642,0.03775165,0.04011038,0.04348967,0.04701969,0.04998572,0.04550404,0.04602845,0.04552904,0.04318054,0.04552343,0.04109875,0.04344687,0.11789692,0.11972445,0.11998062,0.0,0.0,0.0,0.07825657,0.07580952,0.07224728,0.07270478,0.07311657,0.07749229,0.07337283,0.07511019,0.07233187,0.16044183,0.1594122,0.16791336],"Information Technology":[0.15605466,0.15728273,0.15341919,0.2302208,0.24778039,0.24925276,0.19871485,0.22128734,0.21609761,0.20235393,0.20861332,0.20457063,0.15430969,0.14756067,0.14210134,0.32133955,0.31468902,0.30304824,0.19485212,0.19888757,0.21924569,0.21594168,0.21642243,0.21640897,0.20816059,0.20695023,0.20726698,0.20351125,0.20331916,0.2105176,0.09052697,0.09219893,0.09232244,0.15110009,0.14312602,0.14952925,0.12378724,0.1224518,0.12365699,0.08085643,0.08313786,0.08550737,0.15749169,0.15020667,0.15239758,0.12499256,0.1254172,0.13093811,0.08241081,0.07607762,0.07479305,0.07502517,0.07380564,0.08056844,0.15962407,0.16416916,0.16955136,0.28857216,0.31026728,0.31822902,0.15577822,0.16288534,0.15813669,0.16753573,0.17263246,0.16831814,0.11438631,0.11100052,0.11556218,0.06685225,0.0720321,0.06701955,0.19583995,0.18996363,0.19209622,0.11461965,0.11690723,0.11278284,0.16834924,0.16949677,0.17717574,0.18315294,0.20335531,0.2116694,0.32390849,0.33363535,0.334914,0.12056945,0.11799092,0.11431225,0.44570085,0.45119486,0.45882516,0.28887581,0.27680065,0.27317974,0.27392774,0.27205905,0.27624823,0.27206032,0.27559749,0.26842282,0.26291832,0.26512715,0.26308704,0.32792017,0.33012671,0.33102581,0.08282087,0.09129486,0.09041138,0.41405774,0.4036543,0.39681611,0.40611808,0.3976951,0.38861109,0.3942341,0.40790507,0.40474148,0.15281532,0.15987024,0.17559823],"Materials":[0.1118589,0.10839256,0.10686115,0.0,0.0,0.0,0.03714233,0.03925116,0.03821262,0.0,0.0,0.0,0.03956426,0.03966319,0.03984205,0.04002571,0.04452707,0.04213952,0.04210855,0.04077694,0.03251213,0.03805583,0.03767405,0.03763702,0.0458384,0.04331118,0.04264633,0.04043945,0.04241727,0.0429761,0.08317138,0.08346106,0.08602607,0.03872278,0.04131564,0.04090377,0.03992887,0.03893151,0.03850447,0.12419508,0.12465946,0.12564504,0.19473634,0.19773348,0.1921313,0.04209372,0.04195568,0.04177144,0.03792804,0.03866538,0.040665,0.03941371,0.03848871,0.03924838,0.0438846,0.0441757,0.04316963,0.03368681,0.02891426,0.02911114,0.0,0.0,0.0,0.0,0.0,0.0,0.11699262,0.11891024,0.10792469,0.12115542,0.12153549,0.11411294,0.07968373,0.08901871,0.09008373,0.0,0.0,0.0,0.16164671,0.15254312,0.15301093,0.15747091,0.16980513,0.16570549,0.08714839,0.07972567,0.0811251,0.0435434,0.04562912,0.04831799,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0],"Real Estate":[0.0,0.0,0.0,0.0761834,0.07896696,0.07987066,0.16697512,0.17156181,0.16027199,0.31424367,0.30438267,0.30496016,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.08169164,0.08283413,0.08205965,0.28294107,0.2823003,0.28908094,0.0,0.0,0.0,0.16337174,0.1500878,0.14775333,0.0,0.0,0.0,0.03994994,0.04037477,0.03858503,0.03703578,0.04116783,0.04002733,0.03588761,0.03327228,0.03256011,0.0,0.0,0.0,0.21207928,0.21601488,0.21730597,0.21110197,0.20000977,0.19767462,0.19363773,0.19228898,0.18946995,0.08399154,0.08421483,0.08999135,0.04298094,0.04167428,0.04381175,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.11988981,0.12164398,0.12100632,0.11291826,0.10568258,0.11328392,0.10809589,0.09916761,0.10436524,0.10373062,0.09636302,0.09412307,0.03932313,0.0401671,0.04072694,0.08451782,0.08040906,0.08107588,0.03779026,0.04146407,0.04092097,0.04043438,0.04517268,0.04710687,0.0415625,0.03541276,0.03560018,0.16080298,0.16123967,0.16405711],"Utilities":[0.0,0.0,0.0,0.04035001,0.04178153,0.0452865,0.0,0.0,0.0,0.19445636,0.19312108,0.18982134,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.04043343,0.03865257,0.0407985,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.07558801,0.07234992,0.07274268,0.07504787,0.06962254,0.06898,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.03665503,0.03993018,0.04185544,0.03443327,0.03543158,0.04206669,0.04251128,0.04376072,0.0390706,0.04005123,0.04179159,0.04303402,0.0,0.0,0.0,0.28133274,0.2776612,0.2818466,0.03857697,0.0332606,0.03149597,0.03075612,0.03358986,0.03788301,0.03801612,0.03581141,0.03587745,0.0,0.0,0.0]}},{"model":"Momentum Pullback","period":"Quarterly","size":50,"beta":1.0951806682166363,"alpha":0.019051917334026783,"se":0.01639116986829175,"sortino":1.0087885597959036,"calmar":0.35254587959993045,"turnover":[0.999000999000999,0.0,0.0,1.2989274741052224,0.0,0.0,1.5322865611288181,0.0,0.0,1.1368799800229663,0.0,0.0,1.1740183096702435,0.0,0.0,1.296492451659686,0.0,0.0,1.4039775633076181,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,1.638951071314358,0.0,0.0,1.3291493030698405,0.0,0.0,1.400067750164753,0.0,0.0,1.138759254107373,0.0,0.0,1.4659748990111419,0.0,0.0,1.3494793285023294,0.0,0.0,1.4171362135753653,0.0,0.0,1.3303842227381892,0.0,0.0,1.3771342731705445,0.0,0.0,1.5035472320103793,0.0,0.0,1.4872885892730776,0.0,0.0,0.0,0.0,0.0,1.559126888942193,0.0,0.0,1.085290038374194,0.0,0.0,0.9818655707732549,0.0,0.0,1.2038945796194738,0.0,0.0,1.3405637508029988,0.0,0.0,0.0,0.0,0.0,1.559832471391919,0.0,0.0,1.499563483391768,0.0,0.0,1.68585104285655,0.0,0.0,1.2941498719381894,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,1.40187576336205,0.0,0.0,1.878347054591959,0.0,0.0,1.251847002425527,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,1.8783470545919594,0.0,0.0],"sectors":{"Communication Services":[0.03641084,0.03471112,0.03427318,0.02098877,0.01777775,0.0162022,0.0,0.0,0.0,0.02141007,0.02520396,0.0208793,0.04328129,0.04302876,0.04761188,0.06097274,0.06354873,0.06155831,0.07866668,0.07319023,0.06399106,0.05744328,0.05609922,0.05860825,0.06112529,0.06130502,0.05797303,0.05097599,0.04937565,0.04879729,0.0,0.0,0.0,0.03963736,0.03828996,0.03908515,0.0,0.0,0.0,0.04294547,0.04195482,0.04227919,0.03945049,0.0430412,0.04340852,0.03807665,0.0374843,0.03761441,0.04249052,0.0405402,0.03607309,0.07871551,0.08132713,0.08154101,0.01911743,0.0171021,0.01908329,0.0171594,0.01487317,0.01467039,0.0179666,0.01853939,0.0182359,0.0184294,0.02018743,0.01976374,0.0238768,0.02515887,0.02327866,0.04146711,0.04467656,0.04349779,0.08033958,0.07953449,0.07984645,0.07585537,0.07783451,0.07449692,0.05896595,0.06357358,0.06450652,0.06323289,0.06600764,0.06579676,0.0,0.0,0.0,0.0418613,0.04173499,0.03835414,0.14586103,0.14689064,0.14188477,0.04162062,0.03987578,0.04055316,0.04764039,0.04852759,0.04685004,0.04901968,0.0525641,0.05733126,0.05064548,0.05354888,0.05454802,0.0576409,0.05700961,0.05883236,0.02052964,0.02090581,0.02299462,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.02103925,0.02142694,0.02257446],"Consumer Discretionary":[0.22315736,0.22336778,0.23863144,0.17153024,0.16690016,0.15697232,0.14078199,0.14211748,0.14454904,0.10561044,0.1118649,0.11027511,0.23387213,0.23603534,0.23606544,0.22705665,0.22685698,0.2376262,0.14940672,0.15165699,0.15709141,0.15937063,0.15648942,0.14722169,0.14744046,0.15045875,0.15220754,0.15324247,0.15068768,0.14391026,0.21279883,0.21394818,0.21509987,0.06104992,0.0610605,0.05821857,0.22237901,0.21429551,0.21171053,0.09743359,0.09682358,0.09719698,0.0815064,0.09056278,0.09271165,0.15189939,0.14666505,0.14589074,0.15631092,0.16392632,0.16038335,0.13800172,0.13453018,0.13279336,0.10210895,0.09849707,0.09731297,0.03984305,0.04076378,0.04117726,0.05891249,0.06019526,0.05988619,0.06205595,0.05995002,0.06246817,0.14567013,0.14705777,0.15407755,0.22707845,0.21901664,0.22548638,0.18170171,0.18108938,0.17956651,0.16113862,0.15605067,0.15367989,0.09837658,0.09729594,0.09576397,0.09752848,0.09552484,0.09316921,0.0989107,0.09814964,0.09870086,0.03962839,0.04528369,0.04289437,0.13470087,0.13109732,0.13122252,0.11923746,0.11793081,0.12044738,0.1167647,0.11290764,0.10608644,0.10976636,0.10176483,0.10104277,0.09880814,0.09541704,0.09565779,0.14353495,0.1465879,0.14675541,0.0947064,0.09990687,0.10039152,0.1022406,0.09900744,0.1002356,0.0994123,0.09718722,0.0990825,0.10027424,0.10211928,0.10263841,0.1824789,0.18047326,0.1543731],"Consumer Staples":[0.06140639,0.05950202,0.05701341,0.0,0.0,0.0,0.07886042,0.07895878,0.07551841,0.07941838,0.07785869,0.07779867,0.03560963,0.03447632,0.03704878,0.02023361,0.02103497,0.02103014,0.06266928,0.06566365,0.07080249,0.06700772,0.0702877,0.07101841,0.06400193,0.06467377,0.06579636,0.06515303,0.06790179,0.07024291,0.11883471,0.11302652,0.11036716,0.06213799,0.06147452,0.05780382,0.01674669,0.02244758,0.02299491,0.04002777,0.03932136,0.04035468,0.01957361,0.01950297,0.01791449,0.07992731,0.07862641,0.07768757,0.018207,0.02013607,0.02146279,0.03911747,0.03904869,0.03944241,0.07984853,0.08057508,0.08373982,0.0,0.0,0.0,0.0214407,0.02178533,0.01950777,0.01986041,0.01950019,0.01917603,0.10464416,0.10778249,0.1111193,0.0979078,0.10196447,0.10417165,0.06407508,0.0641162,0.06300717,0.13666239,0.13058663,0.13698436,0.02135639,0.02204163,0.02151081,0.02105091,0.01607206,0.0172009,0.0,0.0,0.0,0.01991771,0.02018115,0.01846745,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.04345562,0.04226159,0.04189711,0.15079923,0.14772926,0.15087371,0.03831717,0.03901262,0.04064068,0.04189922,0.04342264,0.04310547,0.04282572,0.04350503,0.0411482,0.04048187,0.04109538,0.04940201],"Energy":[0.02012564,0.01998156,0.01831462,0.04255409,0.03965279,0.04236818,0.03949507,0.03729891,0.0361875,0.0212909,0.02167531,0.02283754,0.0,0.0,0.0,0.0986219,0.09629731,0.09676811,0.08572641,0.08003605,0.0746643,0.07618351,0.07558029,0.07565372,0.06998232,0.06938137,0.06318163,0.06371847,0.06224624,0.06349254,0.04151054,0.04162979,0.04144487,0.01954221,0.02111792,0.01935885,0.04398953,0.04614428,0.04812268,0.03480777,0.03643606,0.03217424,0.09906435,0.10021626,0.09421959,0.03944511,0.04005882,0.03999553,0.03953813,0.0468702,0.04756349,0.06556305,0.06959574,0.07294869,0.10025371,0.10333588,0.09592755,0.12567352,0.10782177,0.10431618,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.02009167,0.02161839,0.02163884,0.03722296,0.03239706,0.03278682,0.0,0.0,0.0,0.01857506,0.02021793,0.02023929,0.0197393,0.02211903,0.02043079,0.13491446,0.12610038,0.12475728,0.09863477,0.09330768,0.0913651,0.0,0.0,0.0,0.01868267,0.01826205,0.02027617,0.02236827,0.02310527,0.02201581,0.02379044,0.02941496,0.02888969,0.03037091,0.03222457,0.03314159,0.09733413,0.08603297,0.08614942,0.0,0.0,0.0,0.01981002,0.02062955,0.02004714,0.02006247,0.01969256,0.02010591,0.01946332,0.01853126,0.01976274,0.01623832,0.01435972,0.01225532],"Financials":[0.09703401,0.09666439,0.09495739,0.09841509,0.09574359,0.09748611,0.10014447,0.09654786,0.09315083,0.07676491,0.07976025,0.08262141,0.06125705,0.06176959,0.06080018,0.0787685,0.07880879,0.07667529,0.07663746,0.07486456,0.07769036,0.07810534,0.07612743,0.07697499,0.07522433,0.07292247,0.07539546,0.07578073,0.07438276,0.07228213,0.05783127,0.05851106,0.05874965,0.12168935,0.11932346,0.11760641,0.14024341,0.13551945,0.13709232,0.11828421,0.12256755,0.13096296,0.26118764,0.25420984,0.25293874,0.20312464,0.20476585,0.2052525,0.13234019,0.12801041,0.13255825,0.12068199,0.12033696,0.11959251,0.05844314,0.05721516,0.05853206,0.04264872,0.04448248,0.04304856,0.08049365,0.08388326,0.08542286,0.08942173,0.08757222,0.08896068,0.05836559,0.0567667,0.05520862,0.09949907,0.09865963,0.09632861,0.16403483,0.16262403,0.16290602,0.14219177,0.14560789,0.14320726,0.06140443,0.06303776,0.06011764,0.06018129,0.05842743,0.05871918,0.11656969,0.12061401,0.11891779,0.29700183,0.28909981,0.29871202,0.03996452,0.03936425,0.04079039,0.1347022,0.13876054,0.143216,0.13931654,0.14233435,0.14187919,0.14240419,0.13813923,0.13630607,0.13601746,0.13542148,0.1326214,0.04124397,0.03972094,0.03995715,0.05635315,0.05583859,0.05240373,0.0417806,0.04615861,0.04820052,0.04567454,0.04530511,0.04171568,0.04148811,0.03918309,0.0389259,0.16214563,0.15702693,0.14466992],"Health Care":[0.14893761,0.14822787,0.14896617,0.11256314,0.11549004,0.12158815,0.17577119,0.16886596,0.17779396,0.06054252,0.05569277,0.05838103,0.08250899,0.08504294,0.08698134,0.06116515,0.0595384,0.06100312,0.15414341,0.15966831,0.16478334,0.15620504,0.15381726,0.15477828,0.16396687,0.16345423,0.16857494,0.17235178,0.18873728,0.1839402,0.12078905,0.12121528,0.1261641,0.09167106,0.0956035,0.09355203,0.16074781,0.16105904,0.16375875,0.16326032,0.16562211,0.16580525,0.24388311,0.24268881,0.24954534,0.16204448,0.16363809,0.16285183,0.29627068,0.28829344,0.2843989,0.19643558,0.19737129,0.19749614,0.11757438,0.11906764,0.11867456,0.14402838,0.14204508,0.14269363,0.3376278,0.33589479,0.34480192,0.34125977,0.34886188,0.35559513,0.31562672,0.31342856,0.30446221,0.14977533,0.14675031,0.15043136,0.05383596,0.05551352,0.05306395,0.10827891,0.10339521,0.10423951,0.14214214,0.144419,0.14387367,0.1362189,0.12627635,0.1292065,0.02013645,0.0231877,0.02442024,0.01934058,0.01962177,0.01915515,0.09717384,0.09701587,0.09663507,0.18036271,0.18454105,0.17677812,0.18214585,0.18102596,0.18118903,0.18470255,0.18568094,0.18874167,0.19396354,0.19654058,0.20089684,0.15467917,0.16139854,0.15548917,0.16537252,0.15978404,0.1567521,0.20791931,0.21188405,0.21476233,0.21142288,0.20627922,0.2043988,0.2026223,0.20667623,0.21086787,0.08047783,0.08811399,0.09810836],"Industrials":[0.1637136,0.16829774,0.16535715,0.26185729,0.25999358,0.25797453,0.14192727,0.14101703,0.14434988,0.12488886,0.12598246,0.12564295,0.24727014,0.2454684,0.24684527,0.09686853,0.09359482,0.0973794,0.05619565,0.05002147,0.05049968,0.0552269,0.05912833,0.05821253,0.06303568,0.06525126,0.0639471,0.06675324,0.0608678,0.05973147,0.1601781,0.1623378,0.16226112,0.12460491,0.12659983,0.12670778,0.17702618,0.17919014,0.17728921,0.19868309,0.2010098,0.19632077,0.0195779,0.01858189,0.01912102,0.13667879,0.13437066,0.13679695,0.1577017,0.15389847,0.1547627,0.22757016,0.22602035,0.21873711,0.26181492,0.2637021,0.2648756,0.10204969,0.11075297,0.11067561,0.13781012,0.13599419,0.1353657,0.13083231,0.1242467,0.12419582,0.08036088,0.08158267,0.08166512,0.17095574,0.17090213,0.16646687,0.22030186,0.22568792,0.22706996,0.08058296,0.08093798,0.08232347,0.17870241,0.18042927,0.18010278,0.17832276,0.18357338,0.17802059,0.28013446,0.27944801,0.27753499,0.22097912,0.21993625,0.21977495,0.13421565,0.1314758,0.13319455,0.03759529,0.03892263,0.04089514,0.04337551,0.04527628,0.04242233,0.04193316,0.04109802,0.03884896,0.04142568,0.03804956,0.04099437,0.058102,0.05862685,0.05800213,0.0,0.0,0.0,0.12244137,0.11713792,0.11583961,0.11414298,0.1158046,0.11995271,0.12123681,0.12111217,0.12073834,0.24099396,0.23696875,0.24460498],"Information Technology":[0.13391136,0.13644825,0.13224588,0.13456125,0.14339906,0.14371531,0.15892951,0.16550903,0.16821074,0.14225399,0.14603039,0.1464031,0.19681071,0.19314967,0.18677241,0.27669944,0.27745698,0.26733633,0.16871597,0.16860651,0.17734893,0.17899215,0.18223933,0.18129095,0.17725435,0.17961458,0.17894088,0.17332982,0.16468324,0.16970507,0.14395022,0.14453563,0.14085047,0.17375359,0.16823334,0.17679016,0.12280294,0.12373527,0.12179179,0.07839462,0.07986026,0.08069698,0.07928035,0.07501913,0.07641288,0.12656517,0.13254247,0.13260517,0.09897765,0.09672051,0.1017622,0.07618654,0.07521236,0.08073689,0.17861497,0.17862692,0.18082911,0.22111835,0.22990235,0.23239476,0.17766059,0.18671633,0.1809958,0.18551404,0.19110013,0.18375614,0.17182163,0.16684924,0.17204802,0.11235924,0.11518445,0.11397721,0.13599989,0.13259878,0.1335255,0.15447651,0.15882639,0.15217684,0.20674598,0.20844336,0.21364133,0.2193097,0.22719327,0.23046392,0.26572044,0.27230904,0.27642033,0.17918954,0.18614454,0.18395922,0.40790818,0.41295479,0.4139751,0.32926651,0.32078434,0.31800831,0.31725477,0.31911433,0.32067583,0.31051072,0.31764199,0.31236211,0.31287391,0.3173394,0.31134703,0.34129514,0.34077232,0.34639274,0.10825041,0.11610058,0.11143395,0.27006127,0.25965276,0.26329909,0.2704912,0.26144142,0.25390007,0.25925184,0.27093501,0.26803016,0.13480048,0.14000876,0.15176372],"Materials":[0.0749655,0.07233437,0.07253907,0.07733878,0.0776765,0.07817488,0.01854614,0.01974406,0.01930989,0.03784585,0.03786893,0.03881548,0.01987636,0.01961733,0.01984155,0.03822315,0.03972643,0.03766598,0.06422218,0.06592959,0.0520215,0.06062037,0.05781219,0.05836668,0.06807984,0.06738389,0.06419383,0.06489873,0.06367483,0.06611062,0.04120291,0.04153276,0.04258621,0.06165481,0.06480936,0.06551983,0.0782311,0.08011027,0.0806577,0.12335503,0.12215735,0.12121196,0.13720266,0.13798927,0.1352118,0.04224505,0.04164171,0.04181093,0.03942416,0.04094422,0.04138153,0.03999074,0.03985862,0.04046557,0.04214399,0.04268111,0.04244028,0.05734794,0.05618783,0.05767936,0.0,0.0,0.0,0.0,0.0,0.0,0.05799686,0.05934458,0.05351655,0.05969004,0.06048667,0.05636203,0.04062635,0.04490113,0.04603141,0.04142238,0.04544251,0.04503775,0.10136453,0.09533589,0.0957,0.09858452,0.10643618,0.10453422,0.08361379,0.08019122,0.07924851,0.06329189,0.06388628,0.06609699,0.02073137,0.02016819,0.02308407,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.02091282,0.02416402,0.02152097,0.02022923,0.02081237,0.02135391,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.03965993,0.03816987,0.04052946],"Real Estate":[0.04033767,0.04046489,0.03770168,0.05971555,0.06234531,0.0627979,0.14554393,0.14994088,0.14092974,0.19478728,0.18571576,0.18654317,0.05951134,0.0609994,0.05843726,0.04139033,0.04313659,0.04295712,0.08416773,0.08801151,0.0860994,0.0885997,0.08958044,0.09416734,0.08671648,0.08284478,0.0880618,0.09184988,0.09414567,0.09884291,0.10290437,0.10326299,0.10247655,0.20325298,0.20220737,0.20574439,0.01825233,0.01771314,0.01681143,0.08241176,0.07494604,0.07287448,0.01927348,0.01818784,0.01851596,0.01999339,0.02020665,0.01949438,0.01873903,0.02066017,0.01965371,0.01773723,0.01669868,0.01624632,0.04007997,0.03919693,0.03858476,0.18833342,0.19127822,0.18981498,0.16808805,0.15699144,0.15578385,0.1526264,0.14858142,0.14608429,0.04163721,0.04202913,0.04462396,0.02117556,0.02074076,0.02163926,0.02186178,0.02153749,0.02219621,0.07942436,0.08184297,0.08678934,0.05527654,0.05098907,0.05036771,0.04978675,0.04608099,0.04931012,0.0,0.0,0.0,0.02015487,0.02080383,0.0212206,0.01944453,0.02103313,0.01921354,0.0807202,0.08119401,0.08037136,0.07887174,0.07528256,0.08079529,0.07893642,0.07532395,0.08008427,0.07936356,0.07593186,0.07445658,0.01937924,0.01966908,0.01968859,0.12540802,0.12186596,0.12525758,0.0572033,0.06246915,0.05930017,0.05957192,0.06444281,0.06594371,0.06403837,0.05758903,0.05557961,0.08168382,0.08235641,0.08171867],"Utilities":[0.0,0.0,0.0,0.02047582,0.02102122,0.02272042,0.0,0.0,0.0,0.1351868,0.13234657,0.12980226,0.02000237,0.02041225,0.01959589,0.0,0.0,0.0,0.01944849,0.02235113,0.02500752,0.02224534,0.0228384,0.02370715,0.02317244,0.02270989,0.02172743,0.02194585,0.02329707,0.02294461,0.0,0.0,0.0,0.04100584,0.04128024,0.039613,0.01958098,0.01978534,0.01977069,0.02039636,0.01930108,0.02012252,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.06179754,0.06189233,0.06352927,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.01996674,0.01947523,0.02106467,0.05708997,0.05421655,0.05417629,0.0560445,0.05228883,0.0531478,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.05781234,0.05972879,0.05945435,0.05226223,0.05242602,0.05808605,0.05893648,0.05837198,0.0563932,0.05653132,0.05552663,0.05633637,0.02242205,0.02375619,0.02531494,0.25835141,0.25705653,0.25853889,0.14022636,0.14404791,0.13767485,0.1373225,0.14642442,0.15179516,0.1487993,0.14034891,0.14230877,0.0,0.0,0.0]}},{"model":"Volatility Compression","period":"Monthly","size":10,"beta":0.9661581895069297,"alpha":0.0034972549615077736,"se":0.02783917454437388,"sortino":0.8476238691886109,"calmar":0.3136841960083936,"turnover":[0.9990009990009989,1.9980019980019978,1.998001998001998,1.7985611510791366,1.9980019980019983,1.998001998001998,1.7985611510791368,1.8046694480706695,1.9980019980019978,1.998001998001998,1.8009428229587037,1.998001998001998,1.5990405756546073,1.9980019980019978,1.599040575654607,1.6028379215831776,1.5990405756546076,1.9980019980019983,1.9980019980019983,1.7985611510791366,1.998001998001998,1.798561151079137,1.8090116641876275,1.8082370923247943,1.5990405756546073,1.7985611510791366,1.7985611510791368,1.998001998001998,1.807172907517413,1.9980019980019978,1.9980019980019978,1.798561151079137,1.9980019980019976,1.9980019980019985,1.798561151079136,1.9980019980019985,1.9980019980019985,1.9980019980019978,1.9980019980019985,1.602107193492105,1.5990405756546076,1.798561151079137,1.998001998001998,1.7985611510791368,1.7985611510791364,1.599040575654607,1.998001998001998,1.998001998001998,1.9980019980019978,1.998001998001998,1.7985611510791364,1.9980019980019983,1.9980019980019978,1.9980019980019978,1.9980019980019985,1.9980019980019978,1.998001998001998,1.9980019980019974,1.9980019980019978,1.998001998001998,1.4028340448538192,1.7985611510791368,1.9980019980019978,1.9980019980019978,1.9980019980019978,1.9980019980019978,1.798561151079137,1.798561151079137,1.799717977520111,1.9980019980019976,1.7985611510791362,1.9980019980019983,1.9980019980019978,1.9980019980019983,1.7985611510791366,1.9980019980019983,1.9980019980019983,1.9980019980019978,1.998001998001998,1.7985611510791364,1.7985611510791366,1.9980019980019983,1.9980019980019983,1.9980019980019974,1.9980019980019978,1.7985611510791368,1.998001998001998,1.9980019980019985,1.8010390496913167,1.9980019980019983,1.7985611510791368,1.998001998001998,1.9980019980019978,1.7985611510791366,1.6004719134418495,1.9980019980019978,1.9980019980019983,1.9980019980019974,1.998001998001998,1.9980019980019976,1.998001998001998,1.998001998001998,1.9980019980019978,1.9980019980019976,1.9980019980019978,1.9980019980019976,1.998001998001998,1.9980019980019978,1.998001998001998,1.9980019980019978,1.9980019980019985,1.7985611510791366,1.7985611510791362,1.9980019980019983,1.9980019980019978,1.9980019980019978,1.9980019980019978,1.7985611510791366,1.7985611510791373,1.9980019980019976,1.9980019980019978,1.6222142824098764,1.7985611510791366],"sectors":{"Communication Services":[0.0,0.0,0.20438985,0.0,0.0859568,0.0,0.0,0.0,0.0,0.09680544,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.20475764,0.0,0.0,0.17381708,0.0,0.20111877,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10160077,0.10345836,0.0,0.09384088,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10494582,0.0,0.0,0.1026364,0.09999567,0.0,0.0,0.0,0.0,0.09029816,0.0,0.0,0.0,0.10054106,0.0,0.0,0.0,0.10426411,0.0,0.0,0.0,0.0,0.0,0.0,0.09584731,0.0,0.09971154,0.10011269,0.09862087,0.10151665,0.0,0.0,0.0,0.0,0.0,0.0,0.19700316,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.08918159,0.0,0.0,0.0,0.0,0.0960899,0.0,0.09922817,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.1128818],"Consumer Discretionary":[0.10411548,0.1039613,0.10389853,0.09794719,0.0,0.10608833,0.0,0.10098781,0.0,0.10372806,0.0,0.19213653,0.0,0.0,0.1009827,0.09689957,0.10282209,0.09923213,0.0,0.2901622,0.29922903,0.21025849,0.0,0.19692728,0.0,0.09948764,0.10297376,0.30625345,0.19314569,0.09077047,0.0,0.10417765,0.19866459,0.20949647,0.29070922,0.19274371,0.0,0.20473292,0.09935035,0.11215149,0.0997904,0.0,0.29593838,0.0,0.31218711,0.48374768,0.0975645,0.10090437,0.08793774,0.09470827,0.0,0.10073541,0.0,0.0,0.0,0.10507734,0.0,0.28312988,0.0,0.11041848,0.19045531,0.0,0.40173495,0.10387861,0.0,0.0,0.41220131,0.09966041,0.0,0.08273913,0.30328893,0.19560643,0.21110447,0.09876818,0.10042594,0.207962,0.0,0.0,0.0,0.0,0.19862287,0.19054401,0.09350651,0.10389247,0.0,0.10301271,0.0,0.09805751,0.0,0.10235739,0.0,0.195854,0.0,0.19503225,0.0,0.0,0.20506235,0.10811482,0.20822237,0.40456243,0.10442969,0.09798195,0.29903334,0.10018031,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09656587,0.0,0.0,0.0,0.10182166,0.0,0.18695484,0.09980368,0.0,0.1384831,0.0,0.17773889],"Consumer Staples":[0.1092928,0.0,0.0,0.0,0.20689729,0.0,0.0,0.0,0.0,0.0,0.0,0.10217762,0.0,0.0,0.10357848,0.0,0.10171273,0.0,0.0,0.21056577,0.20740754,0.18523649,0.39908783,0.10213476,0.10016324,0.0,0.1047608,0.1942742,0.20349673,0.10240681,0.10117615,0.19826712,0.0979393,0.29167104,0.0,0.19838327,0.08453601,0.1072773,0.0,0.09517339,0.0,0.0,0.30423004,0.0976809,0.0958865,0.0,0.20207882,0.09718926,0.0922409,0.0,0.0,0.19961195,0.0,0.09994513,0.0,0.0,0.0,0.19439536,0.0,0.0,0.1022377,0.0,0.0,0.09911475,0.10579878,0.09670273,0.0,0.21584505,0.10010239,0.10820277,0.0,0.0,0.20672141,0.10158507,0.0,0.0,0.0,0.0,0.29539639,0.0,0.09173783,0.0,0.0,0.0,0.09858989,0.0,0.29619534,0.0,0.10205446,0.10071031,0.0,0.19217135,0.20094843,0.10738608,0.0,0.19408528,0.0,0.0,0.09668659,0.10006395,0.18820915,0.0,0.29466722,0.0,0.0,0.11604758,0.30494659,0.31456564,0.19491602,0.19990126,0.09769873,0.0,0.10651471,0.19010769,0.0,0.0,0.09077431,0.0,0.0,0.09959967,0.09303436,0.0,0.21874063],"Energy":[0.10259792,0.09784447,0.0,0.0,0.0,0.0,0.10602191,0.09771519,0.0,0.0,0.0,0.09267074,0.0,0.10960514,0.20076328,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10052734,0.0,0.0,0.10344719,0.0922612,0.0,0.0,0.0,0.0,0.0,0.10526688,0.0,0.0,0.0,0.10235129,0.0,0.0,0.0,0.0,0.0,0.10376598,0.10537917,0.09730638,0.0,0.20578576,0.0,0.0,0.0,0.3048606,0.0,0.11915335,0.0,0.0,0.20627691,0.0,0.0,0.0,0.0,0.0,0.0,0.10256539,0.09309582,0.0,0.10751493,0.10225453,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10082302,0.0,0.0,0.0,0.0,0.0,0.09915027,0.10362485,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.1112597,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09684361,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0],"Financials":[0.29882729,0.29554338,0.21066251,0.4071003,0.09992454,0.19887341,0.61564527,0.18943716,0.0,0.0984311,0.20084257,0.20552486,0.4039925,0.10191231,0.09928242,0.0,0.19504437,0.20257149,0.0,0.0,0.09997479,0.10497549,0.0,0.2008385,0.20624292,0.10077109,0.10098033,0.09914453,0.10098018,0.09175352,0.0,0.08973688,0.09906777,0.0,0.11107401,0.0,0.31612943,0.10469421,0.0,0.20981603,0.11163734,0.19507769,0.0,0.0,0.10167368,0.0,0.0,0.19490111,0.1019829,0.0,0.09962753,0.2011915,0.09785658,0.09982636,0.10485006,0.0,0.40510385,0.10768143,0.0,0.09827322,0.19375612,0.0,0.10297243,0.0,0.10277403,0.0,0.0,0.0,0.09956661,0.10787851,0.0,0.30127411,0.0,0.10046089,0.0,0.0,0.1034562,0.19728973,0.0,0.21064692,0.10123508,0.41167258,0.21917814,0.09928448,0.0,0.11013215,0.0,0.0,0.0,0.0,0.21245262,0.0,0.0,0.0,0.0,0.10251431,0.30974782,0.19916138,0.09524702,0.09644651,0.59801813,0.10355375,0.10123673,0.0982984,0.19341485,0.10296701,0.39707753,0.19165509,0.0976061,0.1015794,0.09661611,0.10549113,0.41680116,0.20068042,0.0,0.29929506,0.0,0.19302321,0.29598626,0.69732258,0.09751031,0.0,0.0],"Health Care":[0.10381283,0.10028629,0.20246465,0.0,0.20382161,0.28810022,0.09032377,0.0,0.11149674,0.09519251,0.0984109,0.0,0.0,0.10211447,0.10183677,0.0,0.09833928,0.09833623,0.30800227,0.22013424,0.10678818,0.08674778,0.0,0.09857298,0.0,0.0,0.0,0.19934261,0.28868854,0.11274316,0.47218062,0.0,0.09956988,0.19400177,0.08782767,0.3100455,0.09932569,0.10491218,0.09850583,0.09330915,0.21505734,0.0977633,0.0,0.20090063,0.10039916,0.09784879,0.1032154,0.3004313,0.0,0.39728139,0.19663235,0.09643196,0.0,0.20510966,0.18281208,0.0,0.20921172,0.10954921,0.11478117,0.0,0.10184567,0.51330828,0.0,0.19815312,0.10116262,0.39878888,0.2038958,0.30155146,0.29781628,0.1011602,0.19367399,0.09909044,0.18197849,0.0,0.0,0.0,0.0,0.40436624,0.0,0.19092314,0.10051263,0.09250188,0.0,0.0,0.40685726,0.29472111,0.0,0.10389353,0.3945589,0.10343506,0.48804344,0.0,0.40708623,0.10269514,0.19215118,0.0,0.09183875,0.095919,0.0,0.09560046,0.0,0.1050824,0.0,0.29718698,0.10389459,0.67534485,0.09441512,0.10390529,0.10940591,0.09741088,0.19755982,0.19349763,0.0,0.1070115,0.4125919,0.12513489,0.0,0.11157441,0.10486137,0.0,0.09340654,0.33202949,0.10795134],"Industrials":[0.09353365,0.19799086,0.18039422,0.09511616,0.29975935,0.0,0.0,0.19815767,0.0,0.21517779,0.0,0.30881544,0.29756772,0.20669435,0.0,0.40035947,0.1039994,0.09977159,0.58632605,0.0,0.18994422,0.0,0.21578659,0.0,0.10004709,0.30424408,0.30127345,0.0,0.0,0.10073931,0.0,0.19845515,0.29776049,0.0,0.10223391,0.0,0.09865478,0.19720066,0.0,0.20659039,0.20060208,0.49115467,0.09664914,0.3002364,0.19548077,0.09863848,0.09717153,0.20616555,0.20253076,0.0,0.0,0.09157052,0.2818303,0.29361379,0.20021794,0.20526389,0.09252979,0.09993037,0.09829452,0.10096001,0.10524673,0.0,0.29931154,0.19760487,0.09017079,0.19413196,0.19364409,0.0,0.1942928,0.28562113,0.4013138,0.19541224,0.0949067,0.0,0.40719101,0.09728915,0.5010759,0.0,0.0,0.09944034,0.10108355,0.09572396,0.0,0.19969966,0.30029447,0.19603781,0.09124846,0.09774087,0.10406977,0.0,0.29950394,0.19779022,0.0,0.49345024,0.29964185,0.60780641,0.39335108,0.19939948,0.29788339,0.0,0.10934303,0.0,0.10509049,0.19318907,0.10207074,0.10564056,0.10110757,0.185504,0.10330162,0.20820705,0.20398414,0.20452258,0.10687126,0.10202271,0.1898172,0.10266368,0.10437085,0.11322777,0.19889215,0.0,0.09690908,0.09162338,0.09989409],"Information Technology":[0.0,0.0,0.0,0.0,0.10364041,0.20347473,0.10141955,0.0,0.0,0.3906651,0.39430385,0.0,0.10177933,0.0771643,0.0,0.0,0.29643671,0.19751622,0.0,0.0,0.09665624,0.11941717,0.0,0.0,0.0,0.20142948,0.0,0.09837944,0.0,0.10330231,0.21844945,0.10238275,0.0,0.09586983,0.0,0.09786455,0.0,0.0,0.40390913,0.09279336,0.0,0.21600435,0.0,0.10458561,0.09706641,0.10755718,0.10550638,0.10040841,0.30515194,0.0,0.10360572,0.10467136,0.0944075,0.09804237,0.30696381,0.09252831,0.29315464,0.10312517,0.0,0.69034829,0.2161603,0.10984101,0.09341568,0.0,0.19232836,0.10344096,0.08800428,0.28000367,0.20395781,0.31439826,0.10172328,0.20861678,0.19921147,0.0,0.19119613,0.29588618,0.10239469,0.09349321,0.0,0.1020541,0.20151539,0.10686566,0.41034333,0.29498818,0.09845129,0.29609622,0.0,0.40474485,0.09773656,0.39615909,0.0,0.2118808,0.0,0.10143629,0.50820697,0.095594,0.0,0.30822373,0.30196062,0.0,0.0,0.5969313,0.0,0.21435102,0.50139164,0.0,0.10245319,0.0,0.39711056,0.10002615,0.30383179,0.0,0.26497995,0.0,0.30203074,0.3710847,0.20167173,0.19812619,0.20877074,0.20307775,0.28750043,0.37520137,0.28279323],"Materials":[0.09135673,0.0,0.0,0.10131744,0.0,0.09813485,0.0865895,0.0,0.10209399,0.0,0.10870134,0.0,0.19666045,0.09805055,0.0,0.09287885,0.0,0.0,0.0,0.18924783,0.0,0.0,0.0,0.09547537,0.0,0.0,0.0,0.0,0.11259482,0.0,0.0,0.10659206,0.0,0.0,0.10159166,0.0993622,0.09668624,0.18750486,0.0,0.09740853,0.0,0.0,0.0,0.0,0.0,0.0,0.09692151,0.0,0.10371023,0.10478863,0.19739152,0.10084149,0.20704857,0.10191609,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09958912,0.0,0.10238608,0.2043605,0.09942055,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.20173704,0.10323223,0.09765406,0.0,0.0,0.10564878,0.0,0.0,0.0,0.19851036,0.0,0.0,0.0,0.09856008,0.10073777,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09645061,0.10388232,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10204922,0.10483292,0.10271971,0.09556016,0.0,0.10334504,0.0,0.0,0.0,0.0,0.0,0.0],"Real Estate":[0.0964633,0.20437371,0.0,0.29851891,0.0,0.10532845,0.0,0.41370218,0.19827262,0.0,0.09819943,0.09867481,0.0,0.20477286,0.29559037,0.40986211,0.10164541,0.19963346,0.10567168,0.08988996,0.0,0.0,0.28459824,0.30605112,0.41972966,0.19062051,0.0,0.10260576,0.10109405,0.10599603,0.20819379,0.2003884,0.10173109,0.10644125,0.20543936,0.0,0.0988582,0.09367788,0.1008319,0.09275766,0.18475996,0.0,0.0,0.09158603,0.0,0.10589366,0.0917561,0.0,0.0,0.40322171,0.09788229,0.0,0.19970371,0.1015466,0.10251971,0.29085787,0.0,0.0,0.68984962,0.0,0.0,0.18577375,0.0,0.0,0.10286388,0.0,0.0,0.10293941,0.0,0.0,0.0,0.0,0.10607747,0.0,0.0,0.10234268,0.09459612,0.0,0.10516446,0.19266585,0.103776,0.0,0.0903982,0.0,0.09580709,0.0,0.10677615,0.0,0.20084255,0.10102186,0.0,0.0,0.19685839,0.0,0.0,0.0,0.0,0.0,0.0,0.09437688,0.0,0.0,0.0,0.09679423,0.0,0.0,0.0,0.20436998,0.0,0.29287526,0.0,0.1009474,0.0,0.19756526,0.0,0.0,0.19899273,0.10126299,0.09168579,0.0,0.09021583,0.0,0.0],"Utilities":[0.0,0.0,0.09819024,0.0,0.0,0.0,0.0,0.0,0.58813665,0.0,0.09954191,0.0,0.0,0.09968602,0.09796597,0.0,0.0,0.10293887,0.0,0.0,0.0,0.08860694,0.0,0.0,0.0,0.0,0.0966317,0.0,0.0,0.29228838,0.0,0.0,0.0,0.10251964,0.10112418,0.0,0.0,0.0,0.20356191,0.0,0.18815286,0.0,0.19941646,0.09963126,0.0,0.1063142,0.0,0.0,0.10644553,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10218857,0.09707469,0.0,0.0,0.09148783,0.0,0.20576675,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.69918586,0.09944988,0.09744045,0.0,0.20513929,0.49932647,0.0,0.0,0.10269191,0.08742355,0.0,0.0,0.0,0.50578006,0.0,0.0,0.19631629,0.0,0.20230363,0.19510695,0.0,0.0,0.0,0.0,0.0,0.0,0.09769007,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0976598,0.0,0.10030942,0.10008256,0.0,0.0998927,0.0,0.0,0.30084534,0.09583059,0.0,0.0,0.10294036,0.20114576,0.0]}},{"model":"Volatility Compression","period":"Monthly","size":25,"beta":0.977248334638843,"alpha":0.008253347287678748,"se":0.02036401434376482,"sortino":0.9397375930420055,"calmar":0.34563629306231664,"turnover":[0.9990009990009989,1.9182352235942928,1.8407086087337896,1.83845569721434,1.9202735387151544,1.6790938718425203,1.8415331597759776,1.841125817150205,1.6789353738330746,1.840453198815509,1.6788583763041134,1.9980019980019978,1.7586634158039893,1.759792384304847,1.7586634158039889,1.8394229455281508,1.6794865289754082,1.9980019980019976,1.6014581789347235,1.7586634158039893,1.6788583763041134,1.7586634158039893,1.8428032934333054,1.690399737785155,1.6788583763041125,1.6790206248033916,1.8384556972143402,1.5217558209881494,1.6810703331791161,1.83845569721434,1.83845569721434,1.7586634158039898,1.9980019980019983,1.8399824934817244,1.8384556972143402,1.998001998001998,1.6797479728170053,1.8384556972143398,1.83845569721434,1.5234947751788277,1.5990405756546076,1.7586634158039889,1.7619062738205362,1.758663415803989,1.7586634158039884,1.519210010794387,1.7586634158039889,1.9182352235942932,1.83845569721434,1.599040575654607,1.8391664002418302,1.8398723139898654,1.6003269397486672,1.9980019980019976,1.918235223594293,1.7586634158039889,1.9182352235942932,1.83845569721434,1.7586634158039887,1.998001998001998,1.519785206935851,1.6044871734894146,1.9182352235942937,1.7592292050748286,1.9980019980019978,1.8384573566336133,1.5233452604344508,1.7586634158039889,1.8397770640118967,1.9182352235942932,1.601511066637952,1.6795771502385592,1.918235223594293,1.7586634158039898,1.7587663127155204,1.9182352235942934,1.8392073037833934,1.7586634158039889,1.8384556972143398,1.9182352235942934,1.83845569721434,1.7586634158039889,1.842067823902435,1.842429356411573,1.9182352235942937,1.6798513650678597,1.8384556972143404,1.9182352235942934,1.7595124979875663,1.5992951026303133,1.83845569721434,1.998001998001998,1.6788583763041136,1.839938176402359,1.6017856369333068,1.9980019980019978,1.6828171939155074,1.6788583763041132,1.758663415803989,1.7586646854216665,1.9182352235942937,1.9182352235942934,1.8384556972143404,1.9182352235942934,1.9182352235942932,1.9214910749596772,1.9182352235942932,1.9980019980019983,1.9980019980019985,1.8384556972143395,1.7598982679951862,1.6816602550179445,1.83845569721434,1.9182352235942932,1.9182352235942928,1.7586634158039893,1.83845569721434,1.5990405756546073,1.758663415803989,1.7600246262636245,1.8429986871143513,1.7606693035841823,1.7590095116290696],"sectors":{"Communication Services":[0.07325875,0.0,0.12439921,0.0,0.03328669,0.11784901,0.0,0.0,0.0,0.03955294,0.0,0.07549463,0.07859502,0.0,0.0,0.0,0.0,0.11599381,0.0,0.02843888,0.02010115,0.11778077,0.0,0.0,0.10658005,0.0,0.20021541,0.04093069,0.0,0.0,0.0,0.03884935,0.0,0.0,0.0,0.07993112,0.12217211,0.0,0.03750054,0.0,0.0,0.0,0.0391813,0.0,0.08266194,0.03919819,0.04000961,0.0,0.08511283,0.07856466,0.0,0.0414704,0.0,0.03948834,0.04057767,0.1175897,0.0,0.0,0.0,0.0,0.07832941,0.0,0.0,0.0,0.08145764,0.08257468,0.03982617,0.0,0.04137123,0.04363377,0.08122638,0.0820618,0.0,0.0,0.07842993,0.03807315,0.0,0.03992592,0.03998961,0.11837744,0.07983352,0.0,0.0,0.0,0.0,0.0,0.0,0.11928547,0.0,0.0,0.0,0.08698985,0.0,0.0,0.0,0.0,0.0,0.03581333,0.0,0.0,0.0,0.04385887,0.07739786,0.0,0.04055749,0.0,0.0398084,0.0,0.0,0.0,0.04051963,0.0,0.039578,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.04569113],"Consumer Discretionary":[0.08274058,0.20614914,0.08179668,0.07897214,0.1254104,0.12051785,0.07803807,0.20916155,0.08356431,0.08314163,0.08803323,0.11939651,0.0,0.12545133,0.12095335,0.07799978,0.12282496,0.124803,0.08370072,0.31396075,0.24808129,0.20560731,0.12006953,0.27494024,0.0,0.04057533,0.16169087,0.2430108,0.1572876,0.07780402,0.07892894,0.0411022,0.20272436,0.12520766,0.15787124,0.11561655,0.03962542,0.15736698,0.11816179,0.08679055,0.07968967,0.0,0.20147647,0.08325886,0.20661802,0.27354712,0.15899559,0.04035865,0.11652161,0.03810952,0.07766307,0.11946196,0.0811856,0.0,0.07950063,0.12799379,0.11514485,0.11399261,0.08420573,0.24145731,0.2307567,0.0,0.28232373,0.1635819,0.08123962,0.03738245,0.24884072,0.12034006,0.04126361,0.03277101,0.19965853,0.23879906,0.19697886,0.08067425,0.08185048,0.16236135,0.07855801,0.07546564,0.0,0.11895553,0.07838178,0.07557659,0.27714634,0.08001211,0.0,0.07893926,0.04023333,0.11790124,0.07518244,0.08329633,0.08063166,0.15262073,0.12480448,0.16031675,0.11688762,0.04437078,0.15914297,0.11650314,0.12425987,0.24054753,0.07693669,0.08038669,0.12047587,0.08419898,0.08284381,0.0,0.07740992,0.0,0.04174081,0.0,0.0,0.07927978,0.11956602,0.08062264,0.0,0.08095418,0.04294044,0.11708683,0.11807216,0.08142071,0.17438444,0.12107874,0.13810926],"Consumer Staples":[0.04368413,0.07991819,0.0424049,0.07464262,0.08012078,0.07991304,0.04025057,0.04118732,0.1602053,0.04056562,0.03989561,0.11854957,0.0,0.0,0.08243266,0.07745792,0.16944623,0.0,0.0,0.08372543,0.12473739,0.10756488,0.16042634,0.08234697,0.11755901,0.0,0.08319094,0.11562853,0.08329006,0.08232219,0.16207099,0.20112772,0.03931338,0.15281823,0.08204913,0.11672568,0.03347783,0.08317938,0.07975585,0.0388835,0.0,0.0,0.20569658,0.079778,0.03843674,0.0,0.19513008,0.03887272,0.03643696,0.08025621,0.0395797,0.20011142,0.04072284,0.03893529,0.0,0.0,0.12481343,0.27350313,0.0,0.03895997,0.07990647,0.0,0.12270746,0.07896,0.04165963,0.07523972,0.0,0.1691361,0.08196394,0.08440924,0.04213079,0.0,0.12855514,0.07895127,0.07895053,0.0,0.0,0.0,0.1971511,0.07980718,0.15403179,0.0,0.11063782,0.0,0.11806754,0.0,0.11864074,0.0389183,0.04096917,0.19731322,0.0,0.07747434,0.07861349,0.04212723,0.04065593,0.11896449,0.07348069,0.0,0.07809273,0.15431543,0.11150644,0.0,0.16067621,0.0,0.03985265,0.04770948,0.28518728,0.16570662,0.15416048,0.20395386,0.08174904,0.15885115,0.04288984,0.07472458,0.04016431,0.08415807,0.11481103,0.1574981,0.07627492,0.08036572,0.07952973,0.04029912,0.16633557],"Energy":[0.0410082,0.03887493,0.03997301,0.03890514,0.0,0.0,0.12263967,0.03797512,0.0,0.08034153,0.04061748,0.07682451,0.0,0.123537,0.08094609,0.0,0.03742385,0.0,0.0,0.07780064,0.0,0.0,0.07985685,0.04012227,0.04431216,0.08245432,0.07490221,0.0,0.0,0.0,0.0,0.04217606,0.08352202,0.04101645,0.0,0.0,0.11796967,0.0,0.08106824,0.07681788,0.0,0.07519266,0.04226304,0.08499948,0.07641955,0.0,0.08108422,0.0,0.03834853,0.0,0.12327669,0.08276079,0.08637183,0.04239336,0.07879879,0.12046188,0.0,0.0,0.0,0.0,0.0,0.04505603,0.08413514,0.11780292,0.03471274,0.04277313,0.15584715,0.0,0.03288111,0.0,0.0,0.0,0.0,0.0,0.0,0.03738076,0.03978172,0.0,0.0,0.0,0.0,0.0,0.04109131,0.15532574,0.03978226,0.03619069,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.03667774,0.04050354,0.08106408,0.0,0.0,0.0,0.04517151,0.04765762,0.0,0.03928672,0.0,0.0,0.0,0.03462905,0.0,0.0,0.0,0.0,0.03835371,0.0,0.0,0.04357661,0.03936067,0.0,0.04536776,0.0,0.03766289,0.09862059,0.0,0.02614788],"Financials":[0.11944071,0.15790044,0.12289943,0.36219744,0.03869569,0.12210628,0.37034867,0.11362728,0.12376928,0.04021716,0.19609839,0.15752797,0.32274855,0.20192125,0.15658767,0.0813005,0.11935914,0.12094161,0.15975219,0.0,0.08346149,0.0419394,0.07893322,0.15955275,0.15755199,0.12168821,0.1218729,0.15819983,0.11129477,0.07791578,0.0,0.03540474,0.07955902,0.12527103,0.12364051,0.03965394,0.2445378,0.08072215,0.03904272,0.24562236,0.084971,0.35749811,0.07859043,0.15873678,0.11914856,0.04647697,0.0,0.19679828,0.04028524,0.03992903,0.08102263,0.15973753,0.03935832,0.11808348,0.12174735,0.12102738,0.28382859,0.1626255,0.07721073,0.15790607,0.15891764,0.04110154,0.04065096,0.16260541,0.12185432,0.0790586,0.0,0.0,0.0823753,0.16559247,0.07592129,0.23686758,0.0,0.11911034,0.0,0.0,0.04082069,0.15777735,0.0,0.16819669,0.19561436,0.41214506,0.17410854,0.0809788,0.07744931,0.12158245,0.03884636,0.04138909,0.0798086,0.0,0.16480096,0.03751094,0.04088256,0.11740274,0.0,0.04086796,0.16100778,0.24124135,0.11720323,0.08017451,0.47114407,0.12062648,0.11959504,0.07826414,0.11677549,0.16617087,0.24690002,0.15464166,0.15790458,0.12209107,0.15668334,0.08358743,0.33409123,0.16104639,0.08251956,0.15895109,0.07286796,0.15709182,0.19837207,0.39179386,0.08251317,0.11834068,0.04297226],"Health Care":[0.16815539,0.19673661,0.15866023,0.07596806,0.16837309,0.19586935,0.11256894,0.03943116,0.04420546,0.15793352,0.03908641,0.03997165,0.03873715,0.0397211,0.12234389,0.0,0.11693623,0.07804334,0.15769582,0.16823961,0.11776449,0.11307185,0.0,0.11722718,0.03602052,0.11653231,0.0,0.08085665,0.23888851,0.16599004,0.30833456,0.07809226,0.20261474,0.22822223,0.15535138,0.24189241,0.03933482,0.16408082,0.08121185,0.23322105,0.17083935,0.12493924,0.07283081,0.12232302,0.11664678,0.1196984,0.12315166,0.19858796,0.04184378,0.42842864,0.16144614,0.07741108,0.0,0.28304244,0.15366689,0.04020946,0.12505918,0.12114361,0.12972266,0.03967441,0.20122701,0.28585242,0.0,0.07763148,0.16039568,0.3257813,0.24252299,0.28182549,0.20116832,0.08143581,0.15979002,0.08265147,0.30282425,0.04053617,0.11417476,0.11829167,0.03794737,0.36013879,0.0,0.1906409,0.03966491,0.15075818,0.0,0.08372092,0.37844472,0.23949042,0.15919585,0.19938579,0.31289108,0.12499247,0.390579,0.0,0.33226629,0.08921595,0.11784004,0.15631273,0.03660713,0.12609992,0.03769951,0.03881385,0.20662373,0.11919888,0.08333397,0.24184011,0.12259846,0.35206085,0.03816762,0.16456228,0.07488473,0.11422972,0.11709386,0.15493165,0.04594581,0.12437071,0.20578727,0.13750749,0.04048156,0.04481459,0.1283958,0.0805863,0.07986696,0.21321997,0.1352421],"Industrials":[0.12088762,0.15726382,0.18978623,0.07990455,0.19273202,0.07578052,0.03936193,0.15446858,0.04093708,0.12528132,0.08080603,0.2894233,0.16145986,0.12456468,0.12163219,0.24272585,0.11378065,0.07789374,0.39879651,0.0,0.19805689,0.0,0.25243419,0.11989773,0.16517715,0.28199915,0.20053131,0.16191085,0.12470846,0.19655925,0.20030904,0.12384398,0.19876313,0.12205338,0.23938759,0.12286141,0.16243457,0.27830715,0.12246905,0.16232113,0.28898761,0.23840983,0.12317794,0.16280969,0.07835975,0.16223257,0.12057064,0.2445189,0.20012501,0.0434528,0.08014708,0.1594917,0.19331789,0.15343163,0.16204861,0.08189544,0.07734995,0.08341608,0.079444,0.07901367,0.04217318,0.08107621,0.15754044,0.11981107,0.0747815,0.1587278,0.14939281,0.0,0.23370506,0.19874818,0.16410695,0.16034973,0.08016944,0.1240018,0.28492162,0.20146356,0.32355755,0.04011217,0.0,0.12339116,0.0796698,0.07664633,0.04000714,0.15844703,0.15348718,0.15434514,0.07659739,0.03917489,0.04177821,0.04193111,0.20009427,0.23694049,0.04249939,0.39252428,0.28884429,0.44210748,0.3550969,0.23586346,0.32120229,0.16103484,0.0427874,0.08103063,0.08616296,0.31422125,0.14948664,0.24019883,0.04087306,0.31763173,0.08086856,0.12186263,0.15914381,0.16221598,0.08215187,0.11857151,0.34786323,0.04162245,0.08391275,0.12713437,0.23691487,0.04149948,0.11842406,0.11487729,0.12628158],"Information Technology":[0.03731716,0.0,0.07970863,0.04034214,0.15900221,0.12421307,0.16262271,0.08186878,0.0,0.24173605,0.19467566,0.04385845,0.11862749,0.1025203,0.0,0.0,0.20130913,0.28136088,0.07499628,0.03644465,0.12484193,0.30282535,0.043305,0.0,0.12837108,0.16226259,0.0,0.07763792,0.07478159,0.12074829,0.08696903,0.12429834,0.11280103,0.08144197,0.0,0.20555822,0.12275716,0.08437998,0.16140952,0.07865033,0.0,0.12775583,0.15556272,0.15152682,0.16258928,0.23645127,0.16464351,0.20190983,0.24263635,0.04866151,0.15695897,0.07903105,0.07825746,0.16683025,0.24150825,0.15589975,0.19868824,0.08073564,0.16175629,0.40075934,0.16749995,0.21776093,0.23803424,0.03983348,0.16470511,0.15890942,0.16357016,0.23082964,0.19578605,0.24099552,0.1222939,0.19927036,0.20825973,0.07757296,0.11572615,0.24061414,0.15615126,0.11937169,0.0,0.08197591,0.33185111,0.20472838,0.24395455,0.36187396,0.11346903,0.33016622,0.07927046,0.27908053,0.24699613,0.1973856,0.08312783,0.16225303,0.04035933,0.16173531,0.35477329,0.11631249,0.17687191,0.2444788,0.32154239,0.08328835,0.04334404,0.43600586,0.19297619,0.24215816,0.41002665,0.19385998,0.1090648,0.03418617,0.32359764,0.12439994,0.32419867,0.20274955,0.2511583,0.08515208,0.20132017,0.38706239,0.12294905,0.11978916,0.20465768,0.28667104,0.19917458,0.19053137,0.19951294],"Materials":[0.11239,0.04050023,0.0,0.12598886,0.0397049,0.07781298,0.07416945,0.04079651,0.04047752,0.07775252,0.08455474,0.03957303,0.1970204,0.0381403,0.03635426,0.23267248,0.03878425,0.0,0.0,0.17047942,0.0419097,0.0,0.03669265,0.03897951,0.0,0.11674486,0.03951026,0.0,0.04608442,0.0,0.0,0.04205478,0.0,0.04061166,0.03986093,0.039085,0.03828955,0.11464113,0.0,0.03979667,0.0,0.07620433,0.0,0.0,0.03941599,0.04036353,0.03818926,0.07895366,0.11453038,0.04216574,0.07981934,0.03984853,0.12027654,0.0791512,0.08162026,0.03816812,0.03789486,0.0,0.0,0.04222923,0.04118964,0.03957891,0.07460803,0.04011233,0.11991576,0.0395529,0.0,0.0,0.0,0.0,0.0,0.0,0.03953731,0.0,0.12363147,0.0836824,0.07726016,0.0386273,0.0,0.04202199,0.0,0.03941416,0.0,0.07964145,0.04031561,0.0,0.0,0.08081731,0.0404406,0.07640808,0.0396442,0.0,0.0,0.0,0.0,0.0,0.03779262,0.0,0.0,0.0,0.0,0.07656158,0.08077679,0.0,0.0,0.0,0.0,0.03769818,0.04381692,0.03887602,0.0,0.04041533,0.08461893,0.08462713,0.03872121,0.03093164,0.083647,0.07382317,0.0,0.0,0.0,0.0,0.0389076],"Real Estate":[0.20111748,0.12265665,0.0822711,0.12307906,0.08200708,0.0859379,0.0,0.2814837,0.19612318,0.03714325,0.11667732,0.03938038,0.08281153,0.16415474,0.1991489,0.28784349,0.08013556,0.11982639,0.0840264,0.12091062,0.04104567,0.03896352,0.22828222,0.16693334,0.2051012,0.07774323,0.0,0.12182472,0.12009287,0.08286416,0.16338745,0.19808379,0.08070233,0.04246089,0.1621617,0.0,0.03914968,0.0373224,0.04029428,0.03789654,0.26352803,0.0,0.0,0.0782301,0.03921728,0.04093469,0.07822542,0.0,0.0,0.20043188,0.20008639,0.04067554,0.28373984,0.07864401,0.04053154,0.19675449,0.03722089,0.0,0.35177303,0.0,0.0,0.21839955,0.0,0.0,0.07987115,0.0,0.0,0.19786872,0.0,0.07441947,0.11512083,0.0,0.04367527,0.0,0.0,0.04065329,0.15918825,0.0434887,0.20622872,0.07663319,0.04095273,0.0,0.03746415,0.0,0.03817885,0.0,0.12357214,0.08404738,0.12090131,0.1224775,0.04112208,0.08419954,0.18856571,0.0,0.0,0.0,0.0,0.0,0.0,0.07554136,0.0,0.04233102,0.0393184,0.03931736,0.03785881,0.0,0.0,0.08425619,0.04391596,0.23307436,0.080713,0.03997897,0.0,0.23162069,0.04004764,0.0,0.19669917,0.08008929,0.0373125,0.0,0.03886247,0.04135737,0.0],"Utilities":[0.0,0.0,0.07810058,0.0,0.08066714,0.0,0.0,0.0,0.31071787,0.07633446,0.11955514,0.0,0.0,0.07998931,0.07960099,0.0,0.0,0.08113724,0.04103209,0.0,0.0,0.07224692,0.0,0.0,0.03932684,0.0,0.11808611,0.0,0.04357171,0.19579627,0.0,0.07496679,0.0,0.04089651,0.03967751,0.03867568,0.04025138,0.0,0.23908615,0.0,0.11198434,0.0,0.08122071,0.07833725,0.04048611,0.04109726,0.0,0.0,0.08415932,0.0,0.0,0.0,0.07676969,0.0,0.0,0.0,0.0,0.16458343,0.11588755,0.0,0.0,0.0711744,0.0,0.19966141,0.03940686,0.0,0.0,0.0,0.08948537,0.07799453,0.03975132,0.0,0.0,0.47915321,0.12231505,0.07747969,0.086735,0.12509244,0.55663057,0.0,0.0,0.0407313,0.07559015,0.0,0.0408055,0.03928581,0.36364373,0.0,0.04103246,0.15619568,0.0,0.16201107,0.15200875,0.0,0.04049529,0.0,0.0,0.0,0.0,0.12111262,0.0,0.0,0.0,0.0,0.0,0.0,0.12795986,0.04131718,0.07911033,0.04151241,0.03989865,0.03963645,0.0,0.03926427,0.0,0.03945202,0.24169104,0.07730491,0.0,0.0,0.128624,0.16029547,0.08079969]}},{"model":"Volatility Compression","period":"Monthly","size":50,"beta":1.0051970004202924,"alpha":0.004332345315884393,"se":0.01616410729332495,"sortino":0.9307030627909857,"calmar":0.32516428894170596,"turnover":[0.999000999000999,1.640763973858751,1.6807312919424684,1.7216416029244754,1.6053950031183457,1.6495580435344654,1.8006533462267822,1.6422765609245775,1.5600697666359402,1.799889497594814,1.5205522268441605,1.758663415803989,1.4427807840035467,1.323383498502565,1.678977943060124,1.6800256050352225,1.482006839773334,1.7590392026102448,1.4438009251547737,1.5599990690056496,1.5607249513526158,1.7207640769759878,1.6519963285481771,1.454929936174376,1.6412051513502455,1.5215972883645905,1.7187624910064752,1.562973608289971,1.4504328590539222,1.6788583763041136,1.7203668540609844,1.7586634158039884,1.6415215180107572,1.800452193508523,1.7202550045542078,1.720979820272253,1.4447951786913817,1.7187624910064754,1.6814476671229655,1.5266786884256502,1.484372953148509,1.7193210259680618,1.6028524386537375,1.5212617867025742,1.5993252325504241,1.4434528307686938,1.6907162586683848,1.7187624910064754,1.8388455672589066,1.523711171552134,1.8005629594281205,1.7194997576838003,1.5214684629920143,1.8387050105867018,1.561698264204947,1.480714007213744,1.8388747438327087,1.7203139096773772,1.6409055385264932,1.8783470545919592,1.4435067714045389,1.488362326756106,1.918775658499433,1.7587597622310318,1.719478004687208,1.6389510713143587,1.366691341153001,1.6413430253191506,1.7596996785663266,1.8384556972143398,1.2858495922127962,1.5606345053383264,1.4819864019589954,1.5633768659120233,1.7193136794648598,1.725287726462961,1.7595795224632746,1.7194386619277928,1.5596466580256798,1.8783470545919585,1.7604554651284494,1.7188890274380946,1.800159838687461,1.6482636835011155,1.6419489950255257,1.3643417577257975,1.6445462313861638,1.5995554731519788,1.56184602217346,1.5593924106935382,1.6788583763041134,1.6008600529436752,1.718777533652361,1.6792956264054228,1.5242750809473968,1.8384556972143395,1.4459170128590693,1.718975487666678,1.6415384903934025,1.761165397621451,1.7603729882408006,1.7596333518481433,1.7995903276700593,1.6045476721587142,1.678858376304113,1.5607698042314997,1.842437844137519,1.998001998001998,1.9182352235942937,1.6849006715047077,1.6011499394721191,1.560926349697639,1.7586634158039893,1.4413844155747826,1.8783470545919587,1.561351909029851,1.7985611510791366,1.5599817422761206,1.7220635231709875,1.5207788154360522,1.7609395149493292,1.5616432041953983,1.6438824726601065],"sectors":{"Communication Services":[0.03640065,0.0,0.08385304,0.02112646,0.06091747,0.07748964,0.01957206,0.0,0.01909397,0.03774992,0.0,0.03778268,0.05964118,0.0,0.01912887,0.0,0.01922261,0.07821975,0.0,0.0144909,0.01030225,0.05807261,0.0,0.0,0.07189671,0.0,0.11927182,0.05785735,0.04147509,0.0,0.06320114,0.01928192,0.02183302,0.0,0.0,0.03986392,0.08094335,0.0,0.03827333,0.0,0.0,0.02232773,0.039105,0.0,0.04153889,0.0384506,0.02014755,0.0,0.0421531,0.03936298,0.0,0.02085978,0.01930623,0.01981317,0.0396962,0.05901025,0.0,0.0,0.02069466,0.01919062,0.06394918,0.0,0.0,0.0,0.06054121,0.04143532,0.06500631,0.01787628,0.02078562,0.04259297,0.06079756,0.07961357,0.08386718,0.0,0.05819005,0.01934568,0.0,0.05772448,0.04012982,0.07831293,0.06015722,0.0,0.0,0.04099263,0.02146393,0.03848007,0.02023912,0.06030175,0.01830171,0.0,0.0,0.0641516,0.0,0.0,0.0,0.0,0.0,0.03798026,0.02004541,0.0,0.0,0.06238598,0.03842412,0.01978292,0.02022783,0.0,0.01984895,0.0,0.01904583,0.0392879,0.04012923,0.0,0.04076448,0.02066772,0.0,0.0,0.01993729,0.0,0.01854594,0.0,0.02091805,0.0,0.02354677],"Consumer Discretionary":[0.08100393,0.18781498,0.06170184,0.03996225,0.08375864,0.08036299,0.14196821,0.20035557,0.06261284,0.12932825,0.0442168,0.07775268,0.03941016,0.12002899,0.10307564,0.05910313,0.1368905,0.12632789,0.08685536,0.27518425,0.22484494,0.14454139,0.1610591,0.1954202,0.01953092,0.05914357,0.16469576,0.22800886,0.19737499,0.09183637,0.12003297,0.16884935,0.22167899,0.1021599,0.09878832,0.14022162,0.08127575,0.13911301,0.10277192,0.14426745,0.1190344,0.10113155,0.20157347,0.10261175,0.12389524,0.19867996,0.115804,0.07969428,0.15483412,0.11960589,0.03885429,0.11800124,0.10008175,0.04027214,0.07888884,0.12185956,0.07704061,0.09428771,0.0419804,0.26309108,0.23262789,0.10073381,0.24305439,0.16201173,0.09816555,0.08018354,0.25486051,0.14487055,0.07550637,0.05374517,0.17346323,0.22020334,0.23990734,0.0987821,0.06021799,0.10222206,0.0386349,0.0780259,0.0852245,0.07894354,0.09918185,0.13695735,0.15854659,0.09986073,0.01887597,0.10029422,0.04115724,0.11854193,0.05846009,0.04159605,0.09866457,0.07702312,0.10237253,0.11910392,0.05878572,0.08204567,0.14116556,0.15834915,0.15870651,0.22146098,0.0777413,0.11758073,0.08118538,0.12529269,0.14177028,0.04304116,0.1344085,0.05761479,0.05831076,0.05819618,0.04065085,0.05949071,0.07994397,0.07723736,0.08054603,0.11798314,0.0804948,0.17810306,0.12426929,0.04072585,0.1456611,0.15810072,0.13628226],"Consumer Staples":[0.02170567,0.06066139,0.0609644,0.07617525,0.06124203,0.10120916,0.03960219,0.08272238,0.14101711,0.02022743,0.07799278,0.13936007,0.07941089,0.02012158,0.04116324,0.07902905,0.14593858,0.0,0.02089538,0.10615574,0.23056419,0.08787091,0.11888272,0.10130205,0.09768543,0.0,0.10339608,0.05798188,0.04206601,0.1188022,0.10249883,0.16003525,0.03889849,0.13487937,0.08055618,0.07816709,0.03765787,0.08410497,0.09699016,0.05988652,0.04020126,0.0,0.12050428,0.08100768,0.07765776,0.02045855,0.17768295,0.03923768,0.01804582,0.05875632,0.04126818,0.12156726,0.0609639,0.01953568,0.0,0.0,0.10308484,0.15686285,0.12235156,0.01950442,0.03967881,0.0,0.08218341,0.09793581,0.08308476,0.05810389,0.0,0.14434344,0.0411801,0.16104653,0.0405425,0.0,0.08779276,0.09698324,0.07820623,0.03873359,0.04178177,0.04111213,0.21547408,0.07809104,0.13580023,0.03919168,0.09059008,0.01726903,0.07874062,0.03790257,0.09992489,0.0589502,0.07840349,0.15679795,0.04022411,0.03909898,0.03966738,0.05978476,0.02044688,0.07945925,0.09585749,0.0740025,0.03929118,0.09634341,0.07441496,0.0,0.16145603,0.09989616,0.05899574,0.06610218,0.15939834,0.12546158,0.11507326,0.14180252,0.04084266,0.1427969,0.04248631,0.056441,0.0401,0.10282125,0.07768134,0.1154092,0.15609773,0.07890688,0.0613332,0.0200578,0.08572049],"Energy":[0.02037606,0.01949531,0.03870073,0.04095689,0.01925879,0.0203734,0.08149009,0.03537932,0.0,0.04006109,0.0204011,0.03844825,0.02042779,0.14468713,0.10241141,0.01984696,0.01898212,0.0,0.02124021,0.09372672,0.01776303,0.02174381,0.10099787,0.04061947,0.04102012,0.04119464,0.03734633,0.0,0.0378313,0.0,0.02051164,0.02093305,0.06315875,0.07959193,0.0,0.0,0.0798021,0.02030424,0.06442353,0.05804728,0.0,0.07551319,0.06081763,0.06309541,0.03840199,0.04135588,0.0408314,0.01942649,0.06046731,0.04364056,0.10353032,0.06333337,0.06258927,0.04094949,0.05891105,0.1003969,0.0,0.01932952,0.0,0.0,0.02003814,0.08228687,0.04219529,0.09963697,0.0556024,0.02146322,0.09501304,0.0,0.03688708,0.0,0.0,0.0,0.0,0.0,0.05802188,0.01899386,0.11926831,0.02125608,0.0,0.0,0.0,0.0,0.06089039,0.09798909,0.03956719,0.03741169,0.0,0.0,0.0,0.0,0.0,0.01840578,0.0,0.01830391,0.02037025,0.08213437,0.0,0.0,0.0,0.08713931,0.06552939,0.0,0.06015591,0.0,0.0,0.0,0.01726647,0.0,0.04213374,0.03876574,0.0,0.01926224,0.0,0.0,0.06088129,0.03799914,0.0,0.02254961,0.0,0.01883861,0.06692757,0.0,0.04126079],"Financials":[0.13752322,0.17518254,0.06190149,0.240425,0.03908598,0.15756333,0.26730984,0.09802249,0.16282276,0.02005368,0.13832609,0.13961452,0.18099316,0.12104341,0.13549534,0.09859796,0.06054134,0.11711165,0.12094872,0.05997698,0.06184423,0.06253453,0.07819058,0.15958126,0.25263021,0.14146209,0.09899824,0.14077581,0.15440085,0.09976906,0.09607289,0.13637378,0.0992209,0.12448543,0.16016368,0.07941756,0.18185165,0.13944997,0.11771709,0.14185299,0.14956317,0.25795922,0.07884212,0.17606843,0.11824392,0.10246514,0.041551,0.15705894,0.0575826,0.02000551,0.17959831,0.23738749,0.05941251,0.15995406,0.11988045,0.14078166,0.28351214,0.13990248,0.05832558,0.19834952,0.1169909,0.06005822,0.17996294,0.11933678,0.16173093,0.11979036,0.06005757,0.03875123,0.06327176,0.15892342,0.07846923,0.19782098,0.0,0.14030583,0.08162726,0.04097665,0.05887254,0.07866594,0.0,0.14576032,0.15725921,0.29238081,0.14959239,0.10059074,0.0781267,0.13928195,0.0194973,0.06010475,0.09755763,0.0611002,0.16107308,0.13618417,0.04118691,0.11548681,0.0616692,0.09898032,0.17922439,0.14247847,0.07807767,0.1386194,0.39265355,0.08064246,0.1379463,0.07654506,0.11537375,0.12316363,0.18197328,0.17586662,0.09763041,0.14466622,0.15837933,0.06239899,0.29021424,0.26174809,0.14519824,0.16226209,0.05437404,0.13768112,0.17808878,0.35773692,0.10441965,0.13796213,0.07621121],"Health Care":[0.21273199,0.19726581,0.21846765,0.11752055,0.12343696,0.24158889,0.12956688,0.05785765,0.04388334,0.17537664,0.05904513,0.09914339,0.04054346,0.09847961,0.08045769,0.06603688,0.12168697,0.0960043,0.15782979,0.14262174,0.09766124,0.11441197,0.01971432,0.09803983,0.03810662,0.11570065,0.03889389,0.09807117,0.20213992,0.14698551,0.21138262,0.07760455,0.16193988,0.23512837,0.1170211,0.21862646,0.05844429,0.16067557,0.08304383,0.13635938,0.10598069,0.10371086,0.07680218,0.10096657,0.15727415,0.09990081,0.18537094,0.17794107,0.04808973,0.29250038,0.15822566,0.07759613,0.06256988,0.16215262,0.17970847,0.12592189,0.12101344,0.22503352,0.14467808,0.04060879,0.18377386,0.16327987,0.04164653,0.09892903,0.08069399,0.32711596,0.19504279,0.20452899,0.20118137,0.07940174,0.16385082,0.10281462,0.22779811,0.08015358,0.07546724,0.10100738,0.03905297,0.27484328,0.08682044,0.21474923,0.03984147,0.17264767,0.02020016,0.1211085,0.22866589,0.2029674,0.26142995,0.16018977,0.1964457,0.18700776,0.23612068,0.08154468,0.24487382,0.16777528,0.0957457,0.1157212,0.06216211,0.10322815,0.16854526,0.07904793,0.16314458,0.16318697,0.14184152,0.16234341,0.14220389,0.31228207,0.1221596,0.16432837,0.10060995,0.1169897,0.07697782,0.15283176,0.0615334,0.18703251,0.14291114,0.10903985,0.11972141,0.08412551,0.08698238,0.13957857,0.11874297,0.15003221,0.13509663],"Industrials":[0.19650416,0.07886591,0.17446647,0.11738609,0.2724461,0.05841282,0.04142745,0.1961857,0.06014036,0.16123766,0.16033625,0.2845007,0.20143655,0.10215267,0.12041899,0.3347123,0.13915869,0.22575042,0.33701041,0.06036063,0.13951158,0.10114584,0.16844325,0.13715526,0.16641576,0.3424251,0.17694704,0.15987534,0.10569758,0.16032194,0.1383269,0.10311638,0.15888008,0.08011441,0.1799126,0.14051357,0.18061254,0.20065293,0.10104058,0.23488353,0.16520425,0.17979497,0.08044676,0.2038102,0.14120865,0.11923735,0.10042933,0.28552021,0.21557398,0.10170106,0.11969645,0.26135508,0.23805844,0.17405422,0.12045364,0.08126136,0.07877455,0.06193907,0.15945922,0.11857394,0.05807437,0.10391297,0.09785294,0.12109853,0.07782957,0.11918683,0.13542909,0.06234573,0.19939182,0.16095119,0.14035734,0.14045705,0.08195636,0.16683133,0.2231382,0.18270285,0.28054288,0.07937443,0.01969661,0.16410052,0.1387614,0.11625786,0.14428863,0.11901194,0.1969357,0.13812681,0.05823399,0.06016532,0.12324385,0.06232336,0.22134148,0.17840981,0.06253549,0.31515736,0.30652379,0.30518715,0.33358185,0.15850688,0.21925138,0.15621986,0.06209362,0.12163846,0.14626207,0.19722967,0.15568184,0.19742991,0.06336289,0.29621796,0.12264391,0.11881398,0.15945994,0.14227987,0.10367567,0.11861772,0.22979161,0.04186886,0.10534288,0.10362564,0.21715242,0.10085218,0.11733117,0.15838985,0.12444157],"Information Technology":[0.07686295,0.06009296,0.11925282,0.11901418,0.1577607,0.1213814,0.14158815,0.08120937,0.06259379,0.26038045,0.20165707,0.06322652,0.13924912,0.06984306,0.10027108,0.04118481,0.19842172,0.17939224,0.11391707,0.05853116,0.102997,0.31707421,0.09798698,0.07842184,0.10640121,0.12128908,0.08234447,0.19634064,0.07325003,0.14155906,0.08523019,0.08104467,0.0947378,0.10032667,0.10514376,0.1660374,0.12002521,0.1221506,0.15733497,0.10378561,0.01887124,0.18191373,0.17921273,0.09683338,0.10342343,0.27879656,0.18496513,0.1628515,0.22199497,0.10337493,0.138917,0.05939573,0.05897781,0.16468865,0.24009427,0.15598218,0.19871327,0.09977074,0.12152585,0.29984967,0.15940499,0.17429315,0.21706659,0.07990703,0.16314208,0.21287355,0.15800689,0.19261977,0.22355723,0.2072931,0.12403685,0.23725578,0.23661594,0.11796478,0.11806165,0.25436831,0.22311777,0.11582881,0.0,0.12290146,0.24900556,0.18325635,0.28254587,0.30334404,0.13835857,0.18745151,0.15256858,0.28066771,0.22528941,0.17638858,0.08294249,0.20273869,0.18256205,0.16456596,0.33428262,0.13798826,0.12749948,0.26688231,0.29822877,0.10297162,0.08234657,0.35512667,0.13387909,0.21823583,0.2879045,0.25798106,0.1155225,0.01716316,0.22105235,0.1242326,0.28239115,0.20152877,0.21431788,0.04263017,0.18068517,0.35150838,0.10155632,0.20439187,0.12308334,0.2428463,0.15734263,0.19703226,0.26870026],"Materials":[0.07612691,0.03878361,0.03951991,0.12457138,0.07974431,0.05731412,0.09694558,0.04191894,0.04062809,0.05886683,0.06353629,0.04108259,0.11786674,0.07854504,0.08004236,0.1358126,0.09782825,0.03828444,0.05778634,0.08686702,0.03582434,0.0,0.05885238,0.04351057,0.0440173,0.12019194,0.03921307,0.0,0.04065978,0.02013708,0.02001692,0.04026851,0.02118534,0.02029774,0.01985436,0.05669885,0.07948245,0.07526002,0.03945611,0.04101222,0.06445861,0.07764874,0.02097242,0.02031403,0.09951866,0.06050187,0.05832637,0.05876314,0.05672247,0.06313589,0.0597146,0.02004397,0.07972145,0.13868202,0.12160711,0.03823411,0.09789363,0.0,0.01991606,0.0211411,0.03999877,0.04000106,0.05755511,0.06282246,0.06032881,0.01984733,0.0365838,0.0,0.07449075,0.02109037,0.04174114,0.0,0.01998532,0.01741153,0.08428007,0.04252059,0.05882738,0.01925912,0.0,0.06027735,0.0,0.03885611,0.0,0.05965131,0.0611065,0.0,0.0,0.08013454,0.03980821,0.03815624,0.05923709,0.01898272,0.0,0.01951986,0.0,0.03994677,0.01864524,0.01955777,0.01785383,0.0,0.06183965,0.05717451,0.04010159,0.0,0.0,0.0,0.03785941,0.06004842,0.08042415,0.01940267,0.0,0.02029764,0.08245529,0.04236736,0.05944224,0.03504296,0.06247474,0.05694433,0.01887666,0.02051468,0.01910946,0.01920925,0.06710016],"Real Estate":[0.14076446,0.16205393,0.10183426,0.08244998,0.04126875,0.06268102,0.04052957,0.20634858,0.19478321,0.0390707,0.13615213,0.03986545,0.06123287,0.18512641,0.15836487,0.16567631,0.06132922,0.0987301,0.04191185,0.10208486,0.05957874,0.03845261,0.19587279,0.12604834,0.12325067,0.05859293,0.0404918,0.06108895,0.06065342,0.08241746,0.1226194,0.09831402,0.11846674,0.06178207,0.16017508,0.06116489,0.06051674,0.05828868,0.03963665,0.03950808,0.18816944,0.0,0.0195531,0.07730406,0.03937863,0.02003686,0.05653188,0.0,0.02083848,0.15791647,0.13853151,0.02045996,0.2200551,0.07989795,0.02016791,0.17655209,0.01865542,0.0,0.1753749,0.01969086,0.08546309,0.16676224,0.03848279,0.0,0.08009887,0.0,0.0,0.194664,0.0187889,0.05751275,0.05694317,0.02183466,0.02207698,0.01957586,0.02041108,0.10031326,0.09724513,0.08530127,0.17976791,0.05686362,0.11999306,0.0,0.01887079,0.04018199,0.05784899,0.05744677,0.12379035,0.06331519,0.0809084,0.10135052,0.07942395,0.06132251,0.15349237,0.02030212,0.04207331,0.05853699,0.04186388,0.01826034,0.0,0.03742998,0.0,0.04226422,0.05874801,0.08023075,0.05870179,0.0,0.01992788,0.08255581,0.04336262,0.11632532,0.06164673,0.10000021,0.02137246,0.17360098,0.06044427,0.02164782,0.17636415,0.058746,0.05789139,0.0,0.08016516,0.06154963,0.0],"Utilities":[0.0,0.01978355,0.03933739,0.02041198,0.06108026,0.02162323,0.0,0.0,0.21242452,0.05764733,0.09833637,0.03922315,0.05978807,0.0599721,0.0591705,0.0,0.0,0.04017921,0.04160486,0.0,0.01910846,0.05415212,0.0,0.01990118,0.03904505,0.0,0.0984015,0.0,0.04445102,0.13817131,0.0201065,0.09417854,0.0,0.06123412,0.07838493,0.01928866,0.03938804,0.0,0.15931183,0.04039694,0.14851694,0.0,0.12217033,0.0779885,0.05945867,0.02011643,0.01835946,0.01950669,0.10369743,0.0,0.02166368,0.0,0.03826365,0.0,0.02059207,0.0,0.0213121,0.20287412,0.1356937,0.0,0.0,0.1086718,0.0,0.15832165,0.07878181,0.0,0.0,0.0,0.04495899,0.05744275,0.11979816,0.0,0.0,0.26199175,0.14237835,0.09881578,0.04265635,0.14860856,0.37288664,0.0,0.0,0.02045218,0.0744751,0.0,0.08030993,0.06063702,0.22315858,0.05762883,0.08158151,0.17527935,0.02097256,0.12213794,0.17330945,0.0,0.06010253,0.0,0.0,0.02075417,0.0,0.08076752,0.02023638,0.0,0.0,0.02044351,0.01914038,0.0,0.12827218,0.02074328,0.09971303,0.08151717,0.13952229,0.09911291,0.06323629,0.0196571,0.0,0.01982651,0.20205304,0.03842366,0.01901208,0.0,0.10804903,0.09766614,0.04163986]}},{"model":"Volatility Compression","period":"Quarterly","size":10,"beta":1.0479296524582,"alpha":0.014673189429266278,"se":0.027504573102972905,"sortino":0.9494698225489119,"calmar":0.31673915944153586,"turnover":[0.9990009990009989,0.0,0.0,1.9980019980019983,0.0,0.0,1.9980019980019985,0.0,0.0,1.9980019980019985,0.0,0.0,1.8400887733986784,0.0,0.0,1.7985611510791364,0.0,0.0,1.8218609599718885,0.0,0.0,1.998001998001998,0.0,0.0,1.5990405756546073,0.0,0.0,1.7985611510791373,0.0,0.0,1.7985611510791368,0.0,0.0,1.998001998001998,0.0,0.0,1.9980019980019983,0.0,0.0,1.9980019980019976,0.0,0.0,1.998001998001998,0.0,0.0,1.9980019980019983,0.0,0.0,1.998001998001998,0.0,0.0,1.998001998001998,0.0,0.0,1.9980019980019978,0.0,0.0,1.998001998001998,0.0,0.0,1.5990405756546073,0.0,0.0,1.9980019980019978,0.0,0.0,1.6356939778948505,0.0,0.0,1.9980019980019978,0.0,0.0,1.9980019980019985,0.0,0.0,1.7985611510791366,0.0,0.0,1.7985611510791366,0.0,0.0,1.998001998001998,0.0,0.0,1.9980019980019976,0.0,0.0,1.9980019980019974,0.0,0.0,1.9980019980019987,0.0,0.0,1.9980019980019985,0.0,0.0,1.9980019980019978,0.0,0.0,1.9980019980019974,0.0,0.0,1.9980019980019978,0.0,0.0,1.9980019980019976,0.0,0.0,1.8225047662280813,0.0,0.0,1.9980019980019983,0.0,0.0,1.9980019980019983,0.0,0.0,1.998001998001998,0.0,0.0,1.9980019980019978,0.0,0.0],"sectors":{"Communication Services":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09680544,0.09979223,0.10290855,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.20475764,0.20709037,0.22587028,0.17381708,0.18232185,0.18136074,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10345836,0.09954935,0.09691749,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10494582,0.10448278,0.10657511,0.1026364,0.09847256,0.09889629,0.0,0.0,0.0,0.09029816,0.10122036,0.10335799,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09584731,0.0936102,0.10142187,0.10011269,0.09804466,0.09939976,0.0,0.0,0.0,0.0,0.0,0.0,0.19700316,0.18642146,0.18952807,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0960899,0.09468803,0.10031335,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0],"Consumer Discretionary":[0.10411548,0.10726609,0.10819601,0.09794719,0.0952483,0.0870585,0.0,0.0,0.0,0.10372806,0.10778019,0.10167554,0.0,0.0,0.0,0.09689957,0.125281,0.12818954,0.0,0.0,0.0,0.21025849,0.19989002,0.1742838,0.0,0.0,0.0,0.30625345,0.3107153,0.29282751,0.0,0.0,0.0,0.20949647,0.20885695,0.20579898,0.0,0.0,0.0,0.11215149,0.10974917,0.11189533,0.29593838,0.31452388,0.33353909,0.48374768,0.47508535,0.49878374,0.08793774,0.08823053,0.08685832,0.10073541,0.09918668,0.09866272,0.0,0.0,0.0,0.28312988,0.29218773,0.304625,0.19045531,0.18905447,0.18681462,0.10387861,0.11710816,0.12193372,0.41220131,0.4153055,0.43135311,0.08273913,0.08883833,0.0946253,0.21110447,0.19897199,0.20030489,0.207962,0.2057849,0.19595847,0.0,0.0,0.0,0.19054401,0.18382881,0.18920707,0.0,0.0,0.0,0.09805751,0.09609289,0.10898792,0.0,0.0,0.0,0.19503225,0.19805636,0.20101136,0.20506235,0.21401841,0.21655173,0.40456243,0.42471653,0.41802239,0.29903334,0.30796228,0.30675228,0.0,0.0,0.0,0.0,0.0,0.0,0.09656587,0.09370823,0.09724643,0.0,0.0,0.0,0.18695484,0.186358,0.1844813,0.1384831,0.15435647,0.1365654],"Consumer Staples":[0.1092928,0.11077999,0.11041142,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.18523649,0.1863246,0.19316651,0.10016324,0.09858679,0.09553249,0.1942742,0.1962975,0.19905274,0.10117615,0.1004116,0.10077129,0.29167104,0.29285095,0.28821145,0.08453601,0.10975786,0.11059124,0.09517339,0.09569987,0.10168988,0.30423004,0.28455348,0.27151839,0.0,0.0,0.0,0.0922409,0.09014946,0.09077238,0.19961195,0.2050216,0.2091417,0.0,0.0,0.0,0.19439536,0.1862574,0.17402518,0.1022377,0.09216807,0.09037481,0.09911475,0.09769214,0.0945046,0.0,0.0,0.0,0.10820277,0.10485172,0.11185396,0.20672141,0.22220581,0.22858227,0.0,0.0,0.0,0.29539639,0.30445004,0.29376385,0.0,0.0,0.0,0.09858989,0.09363084,0.09178656,0.0,0.0,0.0,0.0,0.0,0.0,0.10738608,0.1040388,0.10605157,0.0,0.0,0.0,0.10006395,0.09184137,0.0971273,0.29466722,0.30158967,0.29716399,0.11604758,0.11386981,0.11633268,0.19491602,0.19139216,0.20041133,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09303436,0.09176335,0.10054372],"Energy":[0.10259792,0.10630948,0.10160884,0.0,0.0,0.0,0.10602191,0.09076587,0.09290466,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10235129,0.0996614,0.09458076,0.0,0.0,0.0,0.10376598,0.10579007,0.10761895,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09309582,0.09649458,0.10414008,0.10225453,0.100493,0.10356691,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.1112597,0.10208584,0.09460722,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09684361,0.09175856,0.09274526,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0],"Financials":[0.29882729,0.3022692,0.30894948,0.4071003,0.40851225,0.42344702,0.61564527,0.62612116,0.6315614,0.0984311,0.09878751,0.09799407,0.4039925,0.41528794,0.40976222,0.0,0.0,0.0,0.0,0.0,0.0,0.10497549,0.10308456,0.10124049,0.20624292,0.21392591,0.21304556,0.09914453,0.09300567,0.09646962,0.0,0.0,0.0,0.0,0.0,0.0,0.31612943,0.29719505,0.29673688,0.20981603,0.2190878,0.213851,0.0,0.0,0.0,0.0,0.0,0.0,0.1019829,0.09593914,0.09321027,0.2011915,0.20065924,0.20138639,0.10485006,0.10471008,0.10691915,0.10768143,0.10977507,0.10991697,0.19375612,0.19477314,0.189038,0.0,0.0,0.0,0.0,0.0,0.0,0.10787851,0.10561577,0.10611742,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.41167258,0.41810634,0.42245517,0.0,0.0,0.0,0.0,0.0,0.0,0.21245262,0.21170258,0.22423742,0.0,0.0,0.0,0.30974782,0.30931299,0.30339232,0.09644651,0.08883171,0.08671735,0.10123673,0.09485247,0.09583277,0.10296701,0.1009636,0.1038248,0.0976061,0.10059932,0.09564927,0.10549113,0.10556898,0.10377143,0.0,0.0,0.0,0.19302321,0.1908615,0.1900717,0.09751031,0.09865403,0.10904651],"Health Care":[0.10381283,0.0918177,0.07949485,0.0,0.0,0.0,0.09032377,0.10884581,0.10623775,0.09519251,0.09552692,0.09417065,0.0,0.0,0.0,0.0,0.0,0.0,0.30800227,0.31388845,0.31963618,0.08674778,0.08985106,0.09794659,0.0,0.0,0.0,0.19934261,0.20272459,0.21173284,0.47218062,0.47050118,0.48115175,0.19400177,0.20143168,0.19942874,0.09932569,0.09132273,0.09181592,0.09330915,0.09033132,0.08626672,0.0,0.0,0.0,0.09784879,0.09682795,0.09127489,0.0,0.0,0.0,0.09643196,0.09971418,0.09768068,0.18281208,0.19528376,0.18485687,0.10954921,0.11113399,0.10763238,0.10184567,0.10723215,0.11107763,0.19815312,0.19243257,0.18727202,0.2038958,0.19962227,0.19025811,0.1011602,0.10124586,0.10026119,0.18197849,0.17494899,0.16803892,0.0,0.0,0.0,0.0,0.0,0.0,0.09250188,0.10090061,0.09864905,0.40685726,0.40611816,0.41017893,0.10389353,0.11114755,0.11799261,0.48804344,0.47784562,0.45609704,0.10269514,0.09667007,0.09121015,0.09183875,0.09428187,0.0956415,0.09560046,0.10188093,0.10461008,0.0,0.0,0.0,0.67534485,0.68036942,0.67080687,0.10940591,0.09974739,0.10014553,0.19349763,0.18921117,0.20176882,0.4125919,0.41663966,0.41155345,0.11157441,0.1076289,0.11929119,0.09340654,0.09218081,0.101377],"Industrials":[0.09353365,0.08825167,0.08763915,0.09511616,0.08733491,0.07708313,0.0,0.0,0.0,0.21517779,0.20996701,0.21527457,0.29756772,0.29633084,0.30525499,0.40035947,0.3804962,0.38692352,0.58632605,0.58910261,0.57370948,0.0,0.0,0.0,0.10004709,0.10667603,0.10771189,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09865478,0.1018325,0.10577512,0.20659039,0.20108146,0.20770319,0.09664914,0.09571812,0.09915976,0.09863848,0.09901379,0.09594368,0.20253076,0.20606294,0.21068729,0.09157052,0.08627765,0.08245322,0.20021794,0.19348909,0.18673297,0.09993037,0.09671386,0.10225389,0.10524673,0.0944803,0.09256312,0.19760487,0.19012982,0.19235111,0.19364409,0.19746297,0.18986976,0.28562113,0.29296396,0.28965779,0.0949067,0.09638247,0.09239274,0.09728915,0.09731167,0.09815075,0.0,0.0,0.0,0.09572396,0.1007599,0.09926746,0.30029447,0.30108446,0.29354874,0.09774087,0.09660157,0.10296262,0.29950394,0.3104518,0.31966553,0.49345024,0.49861434,0.50337598,0.39335108,0.38238672,0.38441444,0.0,0.0,0.0,0.10509049,0.09573741,0.09839987,0.10564056,0.10479717,0.10903566,0.10330162,0.11280544,0.11117763,0.20452258,0.20331458,0.19876411,0.1898172,0.18799074,0.19391871,0.11322777,0.11177419,0.10720507,0.09690908,0.09989869,0.0941951],"Information Technology":[0.0,0.0,0.0,0.0,0.0,0.0,0.10141955,0.06981847,0.07245687,0.3906651,0.38814614,0.38797662,0.10177933,0.08946014,0.08177447,0.0,0.0,0.0,0.0,0.0,0.0,0.11941717,0.12423357,0.1143162,0.0,0.0,0.0,0.09837944,0.09393443,0.09345399,0.21844945,0.22454808,0.22303727,0.09586983,0.09658627,0.1029645,0.0,0.0,0.0,0.09279336,0.09367247,0.09199722,0.0,0.0,0.0,0.10755718,0.11025477,0.10563236,0.30515194,0.30678972,0.30918361,0.10467136,0.10381884,0.10355263,0.30696381,0.3082043,0.32535193,0.10312517,0.10781428,0.10368396,0.2161603,0.22107152,0.22677383,0.0,0.0,0.0,0.08800428,0.08711627,0.0849521,0.31439826,0.30648436,0.29748434,0.19921147,0.20623009,0.20575767,0.29588618,0.29526212,0.28889968,0.0,0.0,0.0,0.10686566,0.10176329,0.09641261,0.09845129,0.09824591,0.09829262,0.40474485,0.40923043,0.38331595,0.0,0.0,0.0,0.10143629,0.10262042,0.09835094,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.39711056,0.39870843,0.39623186,0.0,0.0,0.0,0.30203074,0.29926638,0.29966598,0.19812619,0.2107039,0.20619945,0.28750043,0.2693952,0.27915094],"Materials":[0.09135673,0.09121754,0.08992497,0.10131744,0.10936976,0.11426514,0.0865895,0.10444869,0.09683932,0.0,0.0,0.0,0.19666045,0.19892107,0.20320832,0.09287885,0.0959279,0.0925306,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09668624,0.09982742,0.1010472,0.09740853,0.10017135,0.09744402,0.0,0.0,0.0,0.0,0.0,0.0,0.10371023,0.11045049,0.10544902,0.10084149,0.10083902,0.10054754,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10238608,0.10365605,0.10470419,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10323223,0.10895086,0.10562209,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09856008,0.10050611,0.09721283,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10388232,0.10517015,0.10153774,0.0,0.0,0.0,0.0,0.0,0.0,0.10204922,0.10324687,0.10372293,0.09556016,0.09610322,0.09486186,0.0,0.0,0.0,0.0,0.0,0.0],"Real Estate":[0.0964633,0.10208834,0.11377527,0.29851891,0.29953478,0.29814621,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.40986211,0.3982949,0.39235634,0.10567168,0.09700895,0.10665434,0.0,0.0,0.0,0.41972966,0.39848942,0.40234932,0.10260576,0.10332251,0.1064633,0.20819379,0.20453914,0.19503968,0.10644125,0.10260055,0.10604229,0.0988582,0.10085369,0.10253539,0.09275766,0.09020655,0.08915264,0.0,0.0,0.0,0.10589366,0.11180538,0.10396303,0.0,0.0,0.0,0.0,0.0,0.0,0.10251971,0.09984023,0.0972428,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10607747,0.10126064,0.1049235,0.10234268,0.10470263,0.10760493,0.10516446,0.10429613,0.10227007,0.0,0.0,0.0,0.09580709,0.10092062,0.10619314,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09437688,0.0940449,0.09906261,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.1009474,0.10917032,0.10034162,0.0,0.0,0.0,0.10126299,0.10075707,0.0991251,0.09021583,0.08788716,0.06545615],"Utilities":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.08860694,0.08952582,0.09317613,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10251964,0.09767359,0.09755404,0.0,0.0,0.0,0.0,0.0,0.0,0.19941646,0.19941445,0.18816382,0.1063142,0.10701276,0.10440229,0.10644553,0.10237773,0.10383911,0.0,0.0,0.0,0.0,0.0,0.0,0.10218857,0.09611766,0.09786262,0.0,0.0,0.0,0.20576675,0.20248668,0.19509428,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09744045,0.09437761,0.10234222,0.49932647,0.49320916,0.50456632,0.10269191,0.09464105,0.09400864,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09769007,0.09659873,0.09985305,0.0,0.0,0.0,0.0,0.0,0.0,0.0976598,0.09674727,0.09638438,0.10008256,0.10402129,0.1016394,0.0,0.0,0.0,0.09583059,0.09191644,0.0936262,0.10294036,0.10586431,0.11366518]}},{"model":"Volatility Compression","period":"Quarterly","size":25,"beta":1.047644395270045,"alpha":0.009457538315056937,"se":0.019205374509930526,"sortino":0.9472262745472497,"calmar":0.2986831539299107,"turnover":[0.9990009990009989,0.0,0.0,1.6018093581576451,0.0,0.0,1.9182352235942934,0.0,0.0,1.924076255778682,0.0,0.0,1.6953541149079567,0.0,0.0,1.5280109810309515,0.0,0.0,1.8461488812426692,0.0,0.0,1.9980019980019976,0.0,0.0,1.6088016409933008,0.0,0.0,1.7689429283388425,0.0,0.0,1.839010625612196,0.0,0.0,1.920337616563627,0.0,0.0,1.7594228123344944,0.0,0.0,1.8460936971465636,0.0,0.0,1.8414777588860654,0.0,0.0,1.8384556972143395,0.0,0.0,1.9182352235942932,0.0,0.0,1.9182352235942934,0.0,0.0,1.7621397853152572,0.0,0.0,1.9209397774340897,0.0,0.0,1.758663415803989,0.0,0.0,1.8440404662086751,0.0,0.0,1.7749805307414372,0.0,0.0,1.8384556972143398,0.0,0.0,1.9980019980019978,0.0,0.0,1.9182352235942934,0.0,0.0,1.8384556972143398,0.0,0.0,1.9980019980019976,0.0,0.0,1.9980019980019985,0.0,0.0,1.7586634158039889,0.0,0.0,1.9182412460888398,0.0,0.0,1.9980019980019983,0.0,0.0,1.5375159895415837,0.0,0.0,1.8471337725795056,0.0,0.0,1.758663415803989,0.0,0.0,1.8384556972143398,0.0,0.0,1.852379614612197,0.0,0.0,1.998001998001998,0.0,0.0,1.9319124954877993,0.0,0.0,1.9182352235942932,0.0,0.0,1.7721969458831242,0.0,0.0],"sectors":{"Communication Services":[0.07325875,0.06988178,0.06943368,0.0,0.0,0.0,0.0,0.0,0.0,0.03955294,0.04051209,0.04203324,0.07859502,0.07903369,0.0747356,0.0,0.0,0.0,0.0,0.0,0.0,0.11778077,0.1245935,0.13557266,0.10658005,0.11008238,0.1092431,0.04093069,0.04098951,0.04142946,0.0,0.0,0.0,0.0,0.0,0.0,0.12217211,0.12330759,0.11785222,0.0,0.0,0.0,0.0391813,0.0380658,0.03607457,0.03919819,0.03870002,0.03736752,0.08511283,0.08469134,0.07763738,0.0414704,0.04050665,0.04076627,0.04057767,0.03935931,0.03926739,0.0,0.0,0.0,0.07832941,0.07643928,0.07689963,0.0,0.0,0.0,0.03982617,0.03777263,0.03952921,0.04363377,0.04390163,0.04509092,0.0,0.0,0.0,0.03807315,0.03690609,0.04051746,0.03998961,0.03991718,0.04016268,0.0,0.0,0.0,0.0,0.0,0.0,0.11928547,0.11062533,0.10761907,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.07739786,0.07850334,0.08335201,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0],"Consumer Discretionary":[0.08274058,0.0825672,0.08567853,0.07897214,0.08236126,0.08107983,0.07803807,0.07784637,0.07876217,0.08314163,0.08912889,0.08469475,0.0,0.0,0.0,0.07799978,0.09017143,0.09417293,0.08370072,0.08897276,0.09047879,0.20560731,0.1994261,0.18761711,0.0,0.0,0.0,0.2430108,0.2512437,0.23835481,0.07892894,0.07516188,0.07325766,0.12520766,0.12636956,0.1236878,0.03962542,0.0395116,0.03856567,0.08679055,0.08619603,0.08596072,0.20147647,0.20837931,0.21717659,0.27354712,0.2679801,0.27508432,0.11652161,0.11643605,0.11487806,0.11946196,0.11746289,0.12060199,0.07950063,0.0770103,0.07515177,0.11399261,0.11948641,0.12431878,0.2307567,0.23470809,0.23222681,0.1635819,0.16897993,0.17724384,0.24884072,0.24664978,0.25779576,0.03277101,0.03546508,0.03722838,0.19697886,0.19687658,0.20058721,0.16236135,0.15778475,0.1516705,0.0,0.0,0.0,0.07557659,0.07242321,0.07505264,0.0,0.0,0.0,0.11790124,0.12059813,0.12501784,0.08063166,0.08281773,0.08338514,0.16031675,0.15772781,0.15987656,0.15914297,0.15454408,0.15601444,0.24054753,0.24908574,0.24265845,0.12047587,0.12210564,0.12388461,0.0,0.0,0.0,0.04174081,0.04300083,0.0434737,0.07927978,0.08114514,0.079718,0.0,0.0,0.0,0.11708683,0.11724187,0.11382516,0.17438444,0.18026092,0.17765751],"Consumer Staples":[0.04368413,0.04308574,0.04270187,0.07464262,0.07998422,0.08473328,0.04025057,0.0432059,0.04310727,0.04056562,0.03987584,0.03970097,0.0,0.0,0.0,0.07745792,0.08037036,0.08155516,0.0,0.0,0.0,0.10756488,0.10886857,0.11423684,0.11755901,0.11195498,0.1123809,0.11562853,0.11792199,0.11929864,0.16207099,0.16243765,0.15980128,0.15281823,0.15160809,0.15044791,0.03347783,0.04422783,0.04519137,0.0388835,0.03817704,0.03959776,0.20569658,0.19675047,0.18697818,0.0,0.0,0.0,0.03643696,0.0364708,0.03732712,0.20011142,0.19987151,0.19691819,0.0,0.0,0.0,0.27350313,0.27356055,0.26514806,0.07990647,0.07595332,0.07857775,0.07896,0.07834086,0.07685581,0.0,0.0,0.0,0.08440924,0.08322027,0.08568249,0.12855514,0.13390332,0.13647751,0.0,0.0,0.0,0.1971511,0.20270797,0.19540592,0.0,0.0,0.0,0.11806754,0.1196424,0.12010751,0.0389183,0.03532433,0.03662749,0.0,0.0,0.0,0.04212723,0.04065599,0.04223219,0.07348069,0.0749458,0.07569854,0.15431543,0.1503199,0.15930526,0.16067621,0.15518035,0.1555035,0.04770948,0.04831578,0.0492211,0.15416048,0.15349368,0.15692338,0.15885115,0.15915984,0.15575418,0.04016431,0.04134846,0.04138849,0.1574981,0.15483017,0.15789857,0.07952973,0.07998798,0.08439782],"Energy":[0.0410082,0.04134702,0.03929745,0.03890514,0.0398104,0.04022698,0.12263967,0.11562882,0.11932544,0.08034153,0.07775139,0.07711172,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.04431216,0.0466784,0.04722931,0.0,0.0,0.0,0.0,0.0,0.0,0.04101645,0.04036183,0.04091813,0.11796967,0.11559891,0.11222092,0.07681788,0.07435845,0.07450046,0.04226304,0.04383167,0.04421254,0.0,0.0,0.0,0.03834853,0.03816989,0.03927811,0.08276079,0.09286837,0.09807144,0.07879879,0.07709414,0.07065847,0.0,0.0,0.0,0.0,0.0,0.0,0.11780292,0.11356017,0.11645584,0.15584715,0.15356202,0.14715266,0.0,0.0,0.0,0.0,0.0,0.0,0.03738076,0.03405879,0.03177814,0.0,0.0,0.0,0.0,0.0,0.0,0.03978226,0.03572813,0.03284872,0.0,0.0,0.0,0.0,0.0,0.0,0.03667774,0.03391255,0.03202712,0.0,0.0,0.0,0.04517151,0.04176734,0.03767735,0.03928672,0.0359647,0.0367853,0.0,0.0,0.0,0.0,0.0,0.0,0.03835371,0.03736971,0.03772266,0.04357661,0.04298042,0.04359682,0.04536776,0.04421064,0.04246519,0.09862059,0.09210015,0.06967859],"Financials":[0.11944071,0.11756177,0.11948693,0.36219744,0.35239319,0.3513298,0.37034867,0.3610292,0.3576978,0.04021716,0.04010421,0.04002591,0.32274855,0.33223383,0.33423296,0.0813005,0.07835481,0.07654191,0.15975219,0.15635259,0.15297906,0.0419394,0.04133442,0.04050724,0.15755199,0.16110956,0.16078021,0.15819983,0.14850814,0.15360283,0.0,0.0,0.0,0.12527103,0.12499712,0.12478487,0.2445378,0.2350052,0.23696728,0.24562236,0.24768628,0.24822319,0.07859043,0.07845542,0.07849097,0.04647697,0.04829018,0.04747878,0.04028524,0.03881306,0.03832962,0.15973753,0.15679033,0.15700514,0.12174735,0.12277379,0.12477473,0.1626255,0.16321171,0.16418844,0.15891764,0.15174591,0.1494745,0.16260541,0.16692108,0.17039849,0.0,0.0,0.0,0.16559247,0.15986996,0.16222323,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.41214506,0.43148851,0.43589828,0.07744931,0.08136704,0.08034677,0.04138909,0.04028964,0.0403043,0.16480096,0.15810163,0.16633567,0.11740274,0.11758285,0.1141998,0.16100778,0.16837755,0.16496603,0.08017451,0.07514547,0.07211689,0.11959504,0.12260809,0.12311083,0.16617087,0.16018836,0.16555716,0.15790458,0.15967245,0.15316312,0.08358743,0.08355782,0.0826389,0.08251956,0.08057258,0.083807,0.15709182,0.15846064,0.15728397,0.08251317,0.08420434,0.09120263],"Health Care":[0.16815539,0.16394321,0.15680119,0.07596806,0.07740907,0.07715569,0.11256894,0.11852956,0.11738147,0.15793352,0.15823309,0.15571527,0.03873715,0.03685441,0.03782093,0.0,0.0,0.0,0.15769582,0.16140107,0.16450993,0.11307185,0.11357155,0.11234102,0.03602052,0.03442672,0.03501837,0.08085665,0.08381749,0.08626885,0.30833456,0.30459158,0.31141706,0.22822223,0.23647567,0.2318799,0.03933482,0.03679924,0.03751914,0.23322105,0.23859878,0.23863649,0.07283081,0.07416077,0.07124919,0.1196984,0.11560037,0.11013165,0.04184378,0.0356224,0.03524268,0.07741108,0.07965744,0.07581686,0.15366689,0.15906885,0.15712886,0.12114361,0.11973406,0.12082782,0.20122701,0.20808474,0.21292763,0.07763148,0.07562904,0.07337277,0.24252299,0.25337434,0.24389283,0.08143581,0.0822321,0.08211342,0.30282425,0.29262526,0.28263931,0.11829167,0.11948839,0.11856725,0.0,0.0,0.0,0.15075818,0.1464632,0.14029083,0.37844472,0.3757314,0.3815761,0.19938579,0.20143095,0.20817187,0.390579,0.39303108,0.37891873,0.08921595,0.08955421,0.07992996,0.03660713,0.03841464,0.03803395,0.03881385,0.0416835,0.04166099,0.08333397,0.08653223,0.08393921,0.35206085,0.36793146,0.36017744,0.07488473,0.07273788,0.07310386,0.15493165,0.15691534,0.16387506,0.20578727,0.20968868,0.20316612,0.04481459,0.0438051,0.04884227,0.07986696,0.08416669,0.08761772],"Industrials":[0.12088762,0.13323882,0.13287403,0.07990455,0.07539045,0.07317531,0.03936193,0.04487226,0.04349277,0.12528132,0.12231753,0.12644601,0.16145986,0.15697844,0.16199793,0.24272585,0.23307217,0.23591219,0.39879651,0.39310988,0.3826576,0.0,0.0,0.0,0.16517715,0.16723144,0.1624359,0.16191085,0.15582374,0.15693189,0.20030904,0.20249925,0.20581601,0.12205338,0.11729475,0.11898082,0.16243457,0.16168065,0.16599901,0.16232113,0.16136024,0.16284179,0.12317794,0.12208125,0.12207079,0.16223257,0.16363253,0.16293865,0.20012501,0.20559926,0.20776998,0.1594917,0.15705222,0.15556671,0.16204861,0.1575913,0.15562221,0.08341608,0.08299749,0.08358883,0.04217318,0.03818047,0.03867105,0.11981107,0.11837887,0.1183742,0.14939281,0.15201193,0.14603416,0.19874818,0.20206375,0.19750348,0.08016944,0.08007757,0.07834789,0.20146356,0.20337034,0.20564586,0.0,0.0,0.0,0.07664633,0.08074847,0.08122474,0.15348718,0.15727114,0.14978691,0.03917489,0.03749623,0.03935689,0.20009427,0.20099772,0.20568311,0.39252428,0.398552,0.40986754,0.3550969,0.35046003,0.34631674,0.16103484,0.16357178,0.16492771,0.08616296,0.08001517,0.08044161,0.24019883,0.23128509,0.23053728,0.08086856,0.08411846,0.08268758,0.16221598,0.1573933,0.15706009,0.34786323,0.34514516,0.34880396,0.12713437,0.12504247,0.12277113,0.11842406,0.12089603,0.1208587],"Information Technology":[0.03731716,0.03931098,0.04086936,0.04034214,0.0399932,0.04220303,0.16262271,0.15588373,0.16159087,0.24173605,0.23947288,0.23792718,0.11862749,0.11822949,0.11367017,0.0,0.0,0.0,0.07499628,0.07383644,0.07856044,0.30282535,0.29821779,0.29380904,0.12837108,0.13728728,0.13677166,0.07763792,0.07489934,0.07597065,0.08696903,0.08949223,0.08843754,0.08144197,0.08008638,0.08294535,0.12275716,0.122328,0.12196964,0.07865033,0.07767674,0.07757935,0.15556272,0.15565253,0.16644477,0.23645127,0.24462228,0.25014618,0.24263635,0.24164584,0.24651312,0.07903105,0.07663756,0.07703555,0.24150825,0.24590997,0.25523499,0.08073564,0.08154731,0.07821868,0.16749995,0.17382866,0.17078519,0.03983348,0.04048932,0.03730996,0.16357016,0.1566293,0.16559538,0.24099552,0.24478072,0.23598126,0.20825973,0.21958593,0.22027541,0.24061414,0.24422672,0.24009241,0.0,0.0,0.0,0.20472838,0.19437214,0.19143412,0.11346903,0.11296145,0.11668505,0.27908053,0.29160781,0.27616637,0.08312783,0.08366139,0.08630873,0.16173531,0.16201459,0.16186683,0.17687191,0.17485301,0.18422468,0.08328835,0.08359167,0.0843316,0.19297619,0.20068171,0.19431623,0.19385998,0.19227932,0.19450703,0.32359764,0.3276473,0.33195716,0.20274955,0.19558573,0.1988909,0.20132017,0.19692059,0.19716466,0.11978916,0.12855124,0.12818872,0.19917458,0.1914382,0.19542694],"Materials":[0.11239,0.10417239,0.10370545,0.12598886,0.13101176,0.13120771,0.07416945,0.08300416,0.07864222,0.07775252,0.08092385,0.08817069,0.1970204,0.19443918,0.19501577,0.23267248,0.23189601,0.22732789,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.04061166,0.04241646,0.04560595,0.03828955,0.04022628,0.04129135,0.03979667,0.03996083,0.03794444,0.0,0.0,0.0,0.04036353,0.03859724,0.03691045,0.11453038,0.11945222,0.11767235,0.03984853,0.03909401,0.03846065,0.08162026,0.08128638,0.08355071,0.0,0.0,0.0,0.04118964,0.04105951,0.04043743,0.04011233,0.04073846,0.04102288,0.0,0.0,0.0,0.0,0.0,0.0,0.03953731,0.03598103,0.03872114,0.0836824,0.08649197,0.08527766,0.0,0.0,0.0,0.03941416,0.03721865,0.03880906,0.04031561,0.03596013,0.03587869,0.08081731,0.07788543,0.07919823,0.0396442,0.03936546,0.03756906,0.0,0.0,0.0,0.03779262,0.03840488,0.03474561,0.0,0.0,0.0,0.08077679,0.07966834,0.08017399,0.0,0.0,0.0,0.04381692,0.04089253,0.04009538,0.04041533,0.04204845,0.04218765,0.03872121,0.03959136,0.03820298,0.07382317,0.07343793,0.07437692,0.0,0.0,0.0],"Real Estate":[0.20111748,0.20489108,0.20915151,0.12307906,0.12164646,0.11888837,0.0,0.0,0.0,0.03714325,0.03532566,0.03489045,0.08281153,0.08223098,0.08252663,0.28784349,0.28613523,0.28448992,0.0840264,0.08199138,0.08334767,0.03896352,0.04073931,0.04171271,0.2051012,0.19339942,0.19849434,0.12182472,0.12679609,0.12814287,0.16338745,0.16581741,0.16127044,0.04246089,0.04118391,0.04205793,0.03914968,0.04063982,0.04189948,0.03789654,0.03598562,0.03471579,0.0,0.0,0.0,0.04093469,0.04219295,0.03988696,0.0,0.0,0.0,0.04067554,0.04005902,0.03975721,0.04053154,0.03990596,0.03861086,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.07441947,0.07341659,0.077053,0.04367527,0.0409503,0.04295153,0.04065329,0.04127932,0.04298755,0.20622872,0.20368501,0.20129008,0.0,0.0,0.0,0.03817885,0.04010361,0.04241138,0.08404738,0.08474213,0.08753795,0.04112208,0.04202499,0.04179956,0.0,0.0,0.0,0.0,0.0,0.0,0.07554136,0.07465112,0.07693756,0.0393184,0.03874042,0.03849273,0.0,0.0,0.0,0.04391596,0.03996921,0.03953767,0.03997897,0.04446084,0.04081235,0.04004764,0.04375275,0.04386997,0.08008929,0.07805362,0.07612813,0.03886247,0.03838918,0.02966304],"Utilities":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.07633446,0.07635455,0.07328381,0.0,0.0,0.0,0.0,0.0,0.0,0.04103209,0.04433588,0.04746651,0.07224692,0.07324877,0.07420339,0.03932684,0.03782983,0.0376462,0.0,0.0,0.0,0.0,0.0,0.0,0.04089651,0.03920622,0.03869136,0.04025138,0.04067489,0.04052391,0.0,0.0,0.0,0.08122071,0.08262278,0.07730238,0.04109726,0.04038432,0.04005549,0.08415932,0.08309913,0.08535157,0.0,0.0,0.0,0.0,0.0,0.0,0.16458343,0.15946247,0.16370939,0.0,0.0,0.0,0.19966141,0.19696226,0.18896622,0.0,0.0,0.0,0.07799453,0.07504989,0.07712383,0.0,0.0,0.0,0.07747969,0.07639363,0.08346318,0.55663057,0.55368984,0.56314132,0.0407313,0.03728582,0.03729034,0.0408055,0.04123471,0.04035886,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.12111262,0.12018348,0.12038419,0.0,0.0,0.0,0.0,0.0,0.0,0.07911033,0.07846766,0.07905815,0.03963645,0.04236384,0.04134021,0.0,0.0,0.0,0.07730491,0.07636632,0.07821993,0.128624,0.12855652,0.14349704]}},{"model":"Volatility Compression","period":"Quarterly","size":50,"beta":1.0515671488174774,"alpha":0.021277525153686944,"se":0.01578841147515943,"sortino":1.0590876615453417,"calmar":0.3512156045164802,"turnover":[0.999000999000999,0.0,0.0,1.5681117135139881,0.0,0.0,1.7604028188476974,0.0,0.0,1.5815875399618609,0.0,0.0,1.6110053611367194,0.0,0.0,1.415366419647904,0.0,0.0,1.7688774544232801,0.0,0.0,1.6913662621884007,0.0,0.0,1.6650133236254687,0.0,0.0,1.6205877243638365,0.0,0.0,1.698087748947985,0.0,0.0,1.6094384560035009,0.0,0.0,1.723447765784332,0.0,0.0,1.6077636837801301,0.0,0.0,1.5739007230477238,0.0,0.0,1.6046129931246762,0.0,0.0,1.6075775284659433,0.0,0.0,1.7716079000700309,0.0,0.0,1.7609559347822008,0.0,0.0,1.7663070017586093,0.0,0.0,1.7198666713194295,0.0,0.0,1.694938206539926,0.0,0.0,1.6150678219315002,0.0,0.0,1.7609022083647914,0.0,0.0,1.847033736844129,0.0,0.0,1.80105973055872,0.0,0.0,1.5995985398199322,0.0,0.0,1.9581202046035806,0.0,0.0,1.9581202046035813,0.0,0.0,1.577908468384799,0.0,0.0,1.7591064684900726,0.0,0.0,1.7645279305233483,0.0,0.0,1.5715710914845802,0.0,0.0,1.6944316051126551,0.0,0.0,1.6519775813863622,0.0,0.0,1.6836294414406328,0.0,0.0,1.6886362447413703,0.0,0.0,1.763302819876658,0.0,0.0,1.845316074227144,0.0,0.0,1.766482838116412,0.0,0.0,1.6624126140638027,0.0,0.0],"sectors":{"Communication Services":[0.03640065,0.03447227,0.03435944,0.02112646,0.02046278,0.01969644,0.01957206,0.02064228,0.02173314,0.03774992,0.04098267,0.04137447,0.05964118,0.0613276,0.05841082,0.0,0.0,0.0,0.0,0.0,0.0,0.05807261,0.0610715,0.06595501,0.07189671,0.07318361,0.07199447,0.05785735,0.05834044,0.05818192,0.06320114,0.06465917,0.06863388,0.0,0.0,0.0,0.08094335,0.08315213,0.0808187,0.0,0.0,0.0,0.039105,0.03830122,0.03855622,0.0384506,0.03974256,0.03838822,0.0421531,0.04138667,0.03847122,0.02085978,0.02046522,0.02065666,0.0396962,0.03707286,0.03885235,0.0,0.0,0.0,0.06394918,0.06309263,0.05959607,0.0,0.0,0.0,0.06500631,0.06364713,0.06403483,0.04259297,0.0421728,0.04170931,0.08386718,0.08095127,0.08219095,0.01934568,0.01876762,0.02035387,0.04012982,0.03996085,0.04071204,0.0,0.0,0.0,0.02146393,0.02073802,0.02168167,0.06030175,0.05639978,0.0541087,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.03842412,0.03925282,0.04170046,0.0,0.0,0.0,0.01904583,0.01521702,0.01610078,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.02091805,0.02145191,0.0222518],"Consumer Discretionary":[0.08100393,0.08301954,0.08481116,0.03996225,0.04127009,0.04002523,0.14196821,0.15035226,0.15280568,0.12932825,0.13475561,0.12993264,0.03941016,0.0384994,0.03850398,0.05910313,0.06647397,0.06839878,0.08685536,0.08945607,0.08764832,0.14454139,0.13827212,0.13251413,0.01953092,0.02118921,0.02113059,0.22800886,0.23605763,0.22552057,0.12003297,0.11788774,0.11740254,0.1021599,0.1054824,0.10217835,0.08127575,0.07940046,0.08011215,0.14426745,0.14222118,0.14232304,0.20157347,0.21114523,0.21751901,0.19867996,0.19639505,0.19992828,0.15483412,0.16098238,0.15831288,0.11800124,0.11543967,0.11685368,0.07888884,0.07720632,0.07772016,0.09428771,0.09912002,0.09886878,0.23262789,0.23614414,0.23592381,0.16201173,0.16390402,0.17179993,0.25486051,0.25589887,0.26657226,0.05374517,0.0542021,0.0552804,0.23990734,0.24392322,0.24705801,0.10222206,0.10077968,0.09630361,0.0852245,0.08853739,0.08332117,0.13695735,0.13156678,0.12836225,0.01887597,0.01743683,0.01705012,0.11854193,0.11934063,0.1224562,0.09866457,0.09813765,0.0982193,0.11910392,0.11903451,0.12149871,0.14116556,0.13983224,0.14197976,0.22146098,0.22418894,0.22333969,0.08118538,0.08375585,0.08512655,0.04304116,0.04494746,0.04713388,0.05831076,0.05930093,0.05721075,0.05949071,0.0603654,0.06018988,0.08054603,0.0770704,0.07531516,0.17810306,0.1728424,0.17242695,0.1456611,0.14585211,0.13695596],"Consumer Staples":[0.02170567,0.02125394,0.02113113,0.07617525,0.07829511,0.08112865,0.03960219,0.04192926,0.04027785,0.02022743,0.01987852,0.01988437,0.07941089,0.08182501,0.08103342,0.07902905,0.0834528,0.08255177,0.02089538,0.02286929,0.025231,0.08787091,0.08807361,0.09037956,0.09768543,0.09203829,0.09315069,0.05798188,0.05828214,0.05919914,0.10249883,0.1009941,0.09952026,0.13487937,0.13484864,0.13261165,0.03765787,0.04315716,0.04326778,0.05988652,0.05729973,0.05897274,0.12050428,0.11593879,0.11021829,0.02045855,0.01860286,0.01769911,0.01804582,0.01782242,0.0184965,0.12156726,0.12206383,0.11960896,0.0,0.0,0.0,0.15686285,0.15637609,0.15256985,0.03967881,0.03751379,0.0385933,0.09793581,0.09822557,0.09565196,0.0,0.0,0.0,0.16104653,0.16084955,0.16655126,0.08779276,0.08938787,0.08980881,0.03873359,0.03838863,0.04109896,0.21547408,0.21881453,0.21647652,0.03919168,0.03860142,0.03647868,0.07874062,0.07868407,0.07907963,0.0589502,0.05737879,0.05743006,0.04022411,0.03933185,0.03902143,0.05978476,0.06277502,0.06419683,0.09585749,0.09297456,0.08981606,0.09634341,0.09284295,0.09811736,0.16145603,0.15627561,0.15731858,0.06610218,0.06594827,0.06693042,0.11507326,0.11396445,0.1131168,0.1427969,0.14296649,0.14106599,0.0401,0.04547224,0.04493474,0.1154092,0.11439918,0.1158614,0.0613332,0.06073223,0.06467284],"Energy":[0.02037606,0.02039624,0.01944645,0.04095689,0.0382194,0.03893284,0.08149009,0.07633052,0.07862371,0.04006109,0.03875988,0.03862167,0.02042779,0.02188177,0.0223306,0.01984696,0.01958485,0.02002156,0.02124021,0.02129558,0.02178992,0.02174381,0.02325892,0.02407871,0.04102012,0.04216725,0.04176051,0.0,0.0,0.0,0.02051164,0.02045571,0.02074125,0.07959193,0.07761446,0.07852915,0.0798021,0.07922676,0.07958799,0.05804728,0.05698974,0.05651778,0.06081763,0.06133659,0.06110452,0.04135588,0.04204074,0.03973189,0.06046731,0.05967343,0.06194546,0.06333337,0.0684585,0.07191841,0.05891105,0.05703859,0.05192965,0.01932952,0.01989655,0.02016601,0.02003814,0.02024421,0.02039553,0.09963697,0.0965653,0.09787046,0.09501304,0.0950725,0.09285175,0.0,0.0,0.0,0.0,0.0,0.0,0.01899386,0.0173197,0.0159637,0.0,0.0,0.0,0.0,0.0,0.0,0.03956719,0.03609259,0.03537055,0.0,0.0,0.0,0.0,0.0,0.0,0.01830391,0.01686253,0.01591603,0.0,0.0,0.0,0.08713931,0.09356603,0.08658703,0.06015591,0.05826916,0.06020894,0.0,0.0,0.0,0.04213374,0.03979339,0.03946695,0.01926224,0.01851285,0.01886018,0.06088129,0.05533475,0.05604904,0.02254961,0.02196436,0.02087322,0.06692757,0.06094126,0.04788306],"Financials":[0.13752322,0.13618109,0.13673457,0.240425,0.23271517,0.23118808,0.26730984,0.25868143,0.25690961,0.02005368,0.01999237,0.02004711,0.18099316,0.18379195,0.18456736,0.09859796,0.09738186,0.09705087,0.12094872,0.11798476,0.11455326,0.06253453,0.05971076,0.05888885,0.25263021,0.26196917,0.26385254,0.14077581,0.13447505,0.13881928,0.09607289,0.09805307,0.09563031,0.12448543,0.12309201,0.12445977,0.18185165,0.17804789,0.17871842,0.14185299,0.14378912,0.14423464,0.07884212,0.07755399,0.07729636,0.10246514,0.1041066,0.10412529,0.0575826,0.05637082,0.05532102,0.23738749,0.23493154,0.23699295,0.11988045,0.12078009,0.12163257,0.13990248,0.13986404,0.14140867,0.1169909,0.11269028,0.11055249,0.11933678,0.1211928,0.12233268,0.06005757,0.0602024,0.06139601,0.15892342,0.15719499,0.15499913,0.0,0.0,0.0,0.04097665,0.04133302,0.04151922,0.0,0.0,0.0,0.29238081,0.30576058,0.31139735,0.0781267,0.08073242,0.07798611,0.06010475,0.05935115,0.06167111,0.16107308,0.15727639,0.16365521,0.11548681,0.11612604,0.11296349,0.17922439,0.18112885,0.17816464,0.1386194,0.13190209,0.13046211,0.1379463,0.13622457,0.13482587,0.12316363,0.11889964,0.12053226,0.09763041,0.10069745,0.09876687,0.06239899,0.0617589,0.06174631,0.14519824,0.13825888,0.14312738,0.13768112,0.14037479,0.13785061,0.10441965,0.10327535,0.10845246],"Health Care":[0.21273199,0.20759783,0.20212561,0.11752055,0.11753597,0.11937505,0.12956688,0.13013753,0.13043953,0.17537664,0.17574331,0.1741396,0.04054346,0.03778666,0.03893011,0.06603688,0.06541416,0.06809009,0.15782979,0.16012199,0.16220285,0.11441197,0.11754324,0.11964624,0.03810662,0.03585271,0.03621544,0.09807117,0.09953925,0.10383121,0.21138262,0.2105109,0.21381508,0.23512837,0.24137737,0.23747565,0.05844429,0.05658833,0.05625812,0.13635938,0.13967141,0.14021491,0.07680218,0.07821664,0.078659,0.09990081,0.09676849,0.09302808,0.04808973,0.04685679,0.04334092,0.07759613,0.07956864,0.07793811,0.17970847,0.18260266,0.18287749,0.22503352,0.22600873,0.22197553,0.18377386,0.18641051,0.19385253,0.09892903,0.09873825,0.1003454,0.19504279,0.19939059,0.19256313,0.07940174,0.08006088,0.08141867,0.22779811,0.2241487,0.21390509,0.10100738,0.10252017,0.10284851,0.08682044,0.08965385,0.09010867,0.17264767,0.16715964,0.16192186,0.22866589,0.22923344,0.23368287,0.16018977,0.15895024,0.16505734,0.23612068,0.23895368,0.23083134,0.16777528,0.16040356,0.15187297,0.06216211,0.06414539,0.06069912,0.07904793,0.07861396,0.08041224,0.14184152,0.1448753,0.14576955,0.31228207,0.32614411,0.32009105,0.10060995,0.09861666,0.09903113,0.15283176,0.15236691,0.15619212,0.14291114,0.15147034,0.1465384,0.08412551,0.08394643,0.08655842,0.11874297,0.13393247,0.14940873],"Industrials":[0.19650416,0.204057,0.20732426,0.11738609,0.11602331,0.11337315,0.04142745,0.04269785,0.04226917,0.16123766,0.15965323,0.15973692,0.20143655,0.19984346,0.20380148,0.3347123,0.32381782,0.32504898,0.33701041,0.33354158,0.32876262,0.10114584,0.10636558,0.1123962,0.16641576,0.16481835,0.16104458,0.15987534,0.16048578,0.16096409,0.1383269,0.13901444,0.14176358,0.08011441,0.07765906,0.07951315,0.18061254,0.17979336,0.17995213,0.23488353,0.24058617,0.24223092,0.08044676,0.08024594,0.07973405,0.11923735,0.11816571,0.11833318,0.21557398,0.21214216,0.21714631,0.26135508,0.25909587,0.25607716,0.12045364,0.11911235,0.11847421,0.06193907,0.06135869,0.06185202,0.05807437,0.05566326,0.05550571,0.12109853,0.11910561,0.11731047,0.13542909,0.13905247,0.13444701,0.16095119,0.16148684,0.15690292,0.08195636,0.08338244,0.08398977,0.18270285,0.18548777,0.18739827,0.01969661,0.02018569,0.02055868,0.11625786,0.12105766,0.1222773,0.1969357,0.19785453,0.19561317,0.06016532,0.05853395,0.06097609,0.22134148,0.22255055,0.22613789,0.31515736,0.32241462,0.33045781,0.33358185,0.32970937,0.32949054,0.15621986,0.1584761,0.15544619,0.14626207,0.14307,0.1447516,0.19742991,0.19082916,0.18636997,0.12264391,0.12896957,0.13027028,0.14227987,0.13951597,0.14102929,0.22979161,0.23047496,0.23364889,0.10362564,0.10527873,0.10242399,0.11733117,0.11433097,0.11640823],"Information Technology":[0.07686295,0.07872243,0.07814713,0.11901418,0.12577,0.1282954,0.14158815,0.13889749,0.14378636,0.26038045,0.25317481,0.25796337,0.13924912,0.13900126,0.13554187,0.04118481,0.04009386,0.04107331,0.11391707,0.11011066,0.11339896,0.31707421,0.30961308,0.29854414,0.10640121,0.11149679,0.11181102,0.19634064,0.19015159,0.18989592,0.08523019,0.08832592,0.08581254,0.10032667,0.09903906,0.10197475,0.12002521,0.12127625,0.12104779,0.10378561,0.1035532,0.10212187,0.17921273,0.17726462,0.18201288,0.27879656,0.28533403,0.29218636,0.22199497,0.22378112,0.22358653,0.05939573,0.05998615,0.06032035,0.24009427,0.24502775,0.25114572,0.09977074,0.09939943,0.09941416,0.15940499,0.17168661,0.16764929,0.07990703,0.08278487,0.08094336,0.15800689,0.15006923,0.15448971,0.2072931,0.21141092,0.20668985,0.23661594,0.23871284,0.2417535,0.25436831,0.25326594,0.2438565,0.0,0.0,0.0,0.18325635,0.17856113,0.17966921,0.13835857,0.14160266,0.13944779,0.28066771,0.29069007,0.27932899,0.08294249,0.08349184,0.0858146,0.16456596,0.16266455,0.16385294,0.12749948,0.12971479,0.13734374,0.10297162,0.10483735,0.10772773,0.13387909,0.14092874,0.13454712,0.25798106,0.25323136,0.25894241,0.22105235,0.2280056,0.23090103,0.20152877,0.19203576,0.19622013,0.18068517,0.17887072,0.17655374,0.20439187,0.20899885,0.21352907,0.15734263,0.15380971,0.1535561],"Materials":[0.07612691,0.07225343,0.07141943,0.12457138,0.12675256,0.12546971,0.09694558,0.09692996,0.09287466,0.05886683,0.06174359,0.06497034,0.11786674,0.11620431,0.11638811,0.1358126,0.13722076,0.13371567,0.05778634,0.05797188,0.05509043,0.0,0.0,0.0,0.0440173,0.04274971,0.04272294,0.0,0.0,0.0,0.02001692,0.01986545,0.01957335,0.02029774,0.02148226,0.02323164,0.07948245,0.07808696,0.07824399,0.04101222,0.0414433,0.03925644,0.02097242,0.02106216,0.02191723,0.06050187,0.05902982,0.05790396,0.05672247,0.05837351,0.05830953,0.02004397,0.01975151,0.01948838,0.12160711,0.12092609,0.11801244,0.0,0.0,0.0,0.03999877,0.04041244,0.04006128,0.06282246,0.06307138,0.06453369,0.0365838,0.03666681,0.0336453,0.02109037,0.02097552,0.02016021,0.01998532,0.01847131,0.01957749,0.04252059,0.04398322,0.04283908,0.0,0.0,0.0,0.03885611,0.03834395,0.04095166,0.0611065,0.05625279,0.05672059,0.08013454,0.07820366,0.0788136,0.05923709,0.05962828,0.05963482,0.01951986,0.01987935,0.0193767,0.01864524,0.018913,0.01731739,0.0,0.0,0.0,0.04010159,0.03983534,0.04011051,0.0,0.0,0.0,0.08042415,0.07605984,0.07447583,0.02029764,0.02083068,0.02109254,0.05944224,0.05534517,0.05637646,0.05694433,0.0572823,0.05733719,0.01910946,0.0193355,0.02062936],"Real Estate":[0.14076446,0.14204623,0.14450083,0.08244998,0.08195835,0.07997718,0.04052957,0.04340142,0.04028029,0.0390707,0.0386458,0.03893916,0.06123287,0.06110352,0.06000854,0.16567631,0.16655991,0.16404897,0.04191185,0.04127175,0.04233016,0.03845261,0.04057883,0.04199775,0.12325067,0.1171565,0.1192406,0.06108895,0.06266811,0.06358788,0.1226194,0.12198576,0.11943922,0.06178207,0.06069402,0.0619183,0.06051674,0.06119675,0.06162448,0.03950808,0.03685293,0.03576586,0.0195531,0.01935502,0.01942498,0.02003686,0.02034308,0.01929705,0.02083848,0.02039452,0.01975868,0.02045996,0.02023906,0.02014536,0.02016791,0.01977962,0.01890696,0.0,0.0,0.0,0.08546309,0.07614211,0.07786998,0.0,0.0,0.0,0.0,0.0,0.0,0.05751275,0.05655261,0.05905152,0.02207698,0.02102235,0.02171638,0.10031326,0.10120892,0.10429605,0.17976791,0.17635146,0.17532457,0.0,0.0,0.0,0.05784899,0.06059343,0.06157525,0.06331519,0.06367066,0.06389273,0.07942395,0.07956538,0.07690729,0.02030212,0.01983981,0.0198645,0.04186388,0.0435818,0.04518875,0.03742998,0.03676343,0.03812943,0.05874801,0.0575126,0.05564083,0.0,0.0,0.0,0.04336262,0.04027693,0.04065073,0.10000021,0.10809315,0.10244973,0.06044427,0.06770255,0.06745618,0.058746,0.05697328,0.05469115,0.08016516,0.08001169,0.06220672],"Utilities":[0.0,0.0,0.0,0.02041198,0.02099726,0.02253827,0.0,0.0,0.0,0.05764733,0.05667021,0.05439035,0.05978807,0.05873506,0.06048368,0.0,0.0,0.0,0.04160486,0.04537644,0.04899249,0.05415212,0.05551238,0.05559941,0.03904505,0.03737841,0.03707662,0.0,0.0,0.0,0.0201065,0.01824773,0.01766799,0.06123412,0.0587107,0.05810761,0.03938804,0.04007395,0.04036844,0.04039694,0.03759322,0.0383618,0.12217033,0.11957981,0.11355747,0.02011643,0.01947106,0.01937858,0.10369743,0.10221618,0.10531094,0.0,0.0,0.0,0.02059207,0.02045366,0.02044846,0.20287412,0.19797646,0.20374497,0.0,0.0,0.0,0.15832165,0.15641219,0.14921205,0.0,0.0,0.0,0.05744275,0.05509378,0.05723673,0.0,0.0,0.0,0.09881578,0.09694533,0.10352223,0.37288664,0.36649624,0.37349834,0.02045218,0.01894885,0.01894169,0.08030993,0.0807792,0.08179224,0.05762883,0.05748107,0.05626518,0.02097256,0.02106437,0.01977812,0.0,0.0,0.0,0.0,0.0,0.0,0.08076752,0.07880915,0.07977822,0.0,0.0,0.0,0.0,0.0,0.0,0.09971303,0.09909817,0.10000884,0.09911291,0.1035539,0.10115383,0.0,0.0,0.0,0.03842366,0.03793967,0.038448,0.10804903,0.10632678,0.11757474]}}],"441":[{"model":"Residual Momentum","period":"Monthly","size":10,"beta":1.026222275380439,"alpha":0.019277607065865936,"se":0.02435205980068849,"sortino":0.9649026769669847,"calmar":0.32931670211911,"turnover":[0.9990009990009989,1.998001998001998,1.9980019980019978,1.7985611510791368,1.8004947071977118,1.610313965705989,1.3994402239104355,1.9980019980019978,0.0,1.998001998001998,0.0,1.9980019980019976,1.6071231845763159,1.7985611510791373,1.9980019980019978,1.7985611510791368,1.798561151079137,1.7985611510791362,1.7985611510791368,1.9980019980019985,1.9980019980019978,1.7985611510791364,0.0,1.998001998001998,0.0,0.0,0.0,0.0,0.0,0.0,1.998001998001998,0.0,1.998001998001998,1.7985611510791368,1.5991612015452992,1.7998349019952369,1.9980019980019978,0.0,1.9980019980019983,1.803037050615597,1.998001998001998,1.6045193557350552,1.4038123410381809,1.8122041741853259,1.9980019980019978,1.7985611510791364,1.7985611510791366,1.4001590701071889,1.7985611510791368,1.808977963071068,1.998001998001998,1.7985611510791364,1.798561151079137,1.7985611510791368,1.7985611510791368,1.805141074042982,1.6103828870953083,1.7985611510791364,1.9980019980019978,1.6026290264175338,1.9980019980019978,1.998001998001998,0.0,0.0,1.998001998001998,1.8078970092740458,1.9980019980019983,1.7985611510791366,1.599040575654607,1.9980019980019978,1.998001998001998,1.5990405756546069,1.9980019980019978,1.599040575654607,1.7985611510791366,1.9980019980019978,1.7985611510791366,1.6018242775640743,1.798561151079137,1.9980019980019983,1.9980019980019987,0.0,1.998001998001998,0.0,1.9980019980019983,1.7985611510791368,1.8080953163375784,1.998001998001998,1.7985611510791366,1.4002916784346102,1.7985611510791373,1.8070238095948232,1.802690171390059,1.399440223910436,1.7985611510791366,0.0,0.0,1.7985611510791366,1.7985611510791366,0.0,1.9980019980019978,1.626157197201628,0.0,1.9980019980019983,0.0,1.7985611510791364,1.9980019980019983,1.611982880113206,1.7988953102863159,1.7985611510791368,1.798561151079137,1.8094074315253148,0.0,0.0,0.0,0.0,0.0,0.0,1.9980019980019978,1.6135083836775392,1.998001998001998,1.9980019980019983,1.9980019980019983],"sectors":{"Communication Services":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.20449596,0.0,0.10012307,0.09700016,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0],"Consumer Discretionary":[0.18766695,0.10563076,0.19939043,0.19979417,0.10655692,0.19916572,0.10583729,0.0,0.0,0.20828062,0.21816737,0.30011518,0.37578328,0.29738682,0.0,0.10067083,0.20697872,0.09953487,0.10448371,0.29109946,0.19660561,0.30279354,0.30379745,0.09062335,0.08557441,0.09128877,0.09882156,0.08441526,0.08251347,0.08340732,0.09390572,0.09838779,0.0,0.19703206,0.0,0.09339967,0.0,0.0,0.0,0.0,0.26056486,0.11693151,0.11359664,0.21083278,0.0,0.29788499,0.40010983,0.09766407,0.20089919,0.19462066,0.09801958,0.18858469,0.20546259,0.0,0.10157683,0.09600114,0.09980637,0.20668047,0.51232362,0.40305269,0.10071518,0.30790673,0.31208771,0.30917433,0.0,0.20845673,0.0,0.0,0.19630552,0.10031178,0.10025288,0.0,0.09932339,0.0,0.39710693,0.0,0.0,0.0,0.0,0.09978981,0.30563486,0.30917272,0.40886853,0.40352791,0.10087752,0.0,0.21525454,0.09641738,0.19634368,0.10251763,0.28092191,0.09135518,0.0,0.09671475,0.09720357,0.09298799,0.0933274,0.19124996,0.0,0.0,0.0,0.09887038,0.09624088,0.2355749,0.21883112,0.0,0.10217341,0.10111109,0.10201526,0.0,0.11289021,0.09769,0.09206161,0.08888819,0.08699407,0.09046831,0.09591148,0.10401649,0.19789479,0.21540992,0.09269244,0.09554392,0.06809324],"Consumer Staples":[0.09977419,0.0,0.10516775,0.0954213,0.10773413,0.0,0.0,0.10586989,0.10558871,0.1986863,0.18676959,0.0,0.0,0.0,0.0,0.20527782,0.10148643,0.09801399,0.10366751,0.0,0.10508529,0.09670757,0.09765131,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.30864993,0.2895805,0.09664283,0.0,0.0,0.0,0.10682856,0.10734781,0.09837288,0.31031251,0.0,0.0,0.0,0.0,0.19164181,0.0,0.0,0.19192628,0.0,0.09805519,0.0,0.0,0.10085102,0.09829514,0.09469957,0.0,0.0,0.20391623,0.0981185,0.0,0.09798755,0.0,0.0,0.0,0.0,0.09630931,0.0,0.0,0.0,0.19670016,0.19769126,0.0,0.32063576,0.31496756,0.0,0.09656298,0.0,0.0,0.0,0.19536089,0.0974666,0.09748077,0.0,0.0,0.0,0.10458045,0.0,0.19087629,0.0,0.0,0.0,0.0,0.09659819,0.10154752,0.0,0.0,0.0,0.10464161,0.09990914,0.10326627,0.0,0.10495851,0.10054848,0.27912476,0.28373449,0.0,0.09930015,0.20371092,0.09310171,0.0,0.10653234,0.09826647,0.0925072,0.08784548,0.09294441,0.08029412,0.0871978,0.09162676,0.0,0.0,0.0,0.10327451,0.0],"Energy":[0.0,0.0,0.09142477,0.0,0.0,0.10180661,0.0,0.07895905,0.08162867,0.0,0.0,0.0986433,0.10668482,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.20016091,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09846034,0.0,0.0,0.0,0.10440291,0.18176589,0.10076878,0.100339,0.0,0.0,0.099096,0.0,0.0,0.10384305,0.2890094,0.09549857,0.10320217,0.21287789,0.0,0.11508039,0.30485554,0.30249393,0.0,0.18692092,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09565292,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10079358,0.09990431,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09089689,0.0,0.0,0.0,0.0,0.0,0.09777559,0.10074445,0.09552436,0.0,0.0,0.0,0.09942783,0.10027911,0.10796067,0.19766059,0.18489463,0.19396318,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10050995,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.18869632,0.18610674,0.0,0.18344805,0.0],"Financials":[0.0,0.10062926,0.20688564,0.0,0.29249113,0.10273175,0.10526542,0.20491118,0.20531812,0.09812709,0.10742702,0.20514439,0.10092119,0.10037712,0.0,0.0981192,0.1007408,0.18710306,0.0,0.09908138,0.10719273,0.20922746,0.21196722,0.32344736,0.30927418,0.28983789,0.28283243,0.28143186,0.29836599,0.29444879,0.20245965,0.20958852,0.09852134,0.31390893,0.19459855,0.41280243,0.09806456,0.09719761,0.29932215,0.30426378,0.0,0.19755361,0.29642912,0.38768744,0.20333275,0.0,0.10216323,0.0,0.09397689,0.0,0.0,0.0,0.20117167,0.29247963,0.19284359,0.30596711,0.0,0.10187028,0.09533358,0.19579011,0.19625705,0.0,0.0,0.0,0.09557079,0.19756418,0.0,0.20172869,0.40530642,0.0,0.10163844,0.19267836,0.0,0.09610666,0.09804742,0.20041807,0.09946348,0.10032946,0.09965927,0.0,0.09836609,0.10454838,0.0,0.0,0.29312275,0.19256514,0.0,0.0,0.0,0.0,0.09507457,0.29901827,0.0,0.0,0.0,0.0,0.0,0.09991533,0.0,0.0,0.09426314,0.20118198,0.2033002,0.19348877,0.19851152,0.21553768,0.10029803,0.09870553,0.09460478,0.0,0.289613,0.21154093,0.2433907,0.25053294,0.23777777,0.23500616,0.21488323,0.21733681,0.1073117,0.09919961,0.0,0.0,0.3219078],"Health Care":[0.52098996,0.10060918,0.09153326,0.19960055,0.10198218,0.0,0.18560617,0.10544625,0.11200096,0.0,0.0,0.1895484,0.2007256,0.09493043,0.50696857,0.21200603,0.0,0.31707387,0.20054195,0.10108352,0.09693496,0.0,0.0,0.19792388,0.18946075,0.1821791,0.19085718,0.20307549,0.21858756,0.2263935,0.09247263,0.09707265,0.19804626,0.10088578,0.19756642,0.0,0.10363726,0.10151641,0.30161405,0.0,0.17734584,0.10647881,0.1909601,0.0,0.0,0.09791772,0.09527655,0.19403114,0.20244555,0.09764628,0.48087084,0.0,0.0973391,0.09706457,0.0,0.09737411,0.39778375,0.10132293,0.0,0.09621063,0.31048614,0.10241244,0.10461489,0.09809066,0.31695487,0.10093399,0.40076698,0.40551329,0.0,0.18541842,0.0,0.20589358,0.48111945,0.20175932,0.19080813,0.19842155,0.0,0.40382605,0.20413293,0.19831848,0.20535839,0.19991883,0.0,0.0,0.09901477,0.19131036,0.29363919,0.31286901,0.20117879,0.61593772,0.18845253,0.21269097,0.0,0.09296293,0.19837708,0.19626646,0.20854781,0.0,0.17876661,0.18334674,0.21159046,0.21093072,0.21270307,0.10051228,0.0995123,0.28573048,0.30658386,0.0,0.10748453,0.09515079,0.19477631,0.39024614,0.39032373,0.39221389,0.39835376,0.40654813,0.41179776,0.39773482,0.0,0.19576476,0.39730474,0.20690394,0.0],"Industrials":[0.09202246,0.0,0.20337728,0.20642077,0.09242135,0.0,0.10452586,0.1924457,0.19756821,0.0,0.0,0.20654872,0.10361284,0.19100665,0.10810545,0.19691003,0.19356693,0.20022424,0.20420639,0.41378207,0.0,0.20278971,0.19532358,0.09679719,0.10864075,0.10554425,0.09560106,0.08893825,0.08323936,0.07687412,0.09936189,0.10156551,0.09414413,0.18940204,0.09699482,0.2029652,0.0,0.0,0.19628802,0.0,0.37362113,0.2026296,0.10267961,0.0960397,0.10365397,0.19881556,0.19937104,0.1966494,0.10950069,0.30206552,0.10398484,0.0965165,0.10066826,0.19460657,0.20246886,0.0,0.20202388,0.19928916,0.2942243,0.30494657,0.0,0.29657903,0.29411551,0.28647046,0.28931921,0.10183454,0.10473046,0.10199802,0.29610712,0.21199149,0.19895708,0.19546539,0.0,0.0,0.0,0.29511476,0.20018587,0.09742623,0.29521429,0.11090683,0.29317406,0.28887929,0.10863434,0.10555739,0.21233843,0.09837819,0.18317353,0.0,0.0,0.0,0.0,0.19990269,0.31003419,0.19619324,0.51753598,0.5245206,0.50795729,0.40173899,0.30170252,0.28969416,0.09877985,0.0,0.0,0.09741402,0.10083745,0.0,0.0,0.0,0.19740663,0.20000712,0.0,0.1040373,0.10044475,0.10125762,0.10096681,0.11879437,0.11654295,0.11540717,0.2004877,0.19715079,0.10227494,0.0,0.60999896],"Information Technology":[0.0,0.39025379,0.10222087,0.09960681,0.20397719,0.40094676,0.40645953,0.0,0.0,0.39918888,0.39332122,0.0,0.11227227,0.21853943,0.38492598,0.18701608,0.29803055,0.0,0.38710044,0.09495358,0.10941437,0.0,0.0,0.19142283,0.20772447,0.23603949,0.23491222,0.23984866,0.20569294,0.2097646,0.0,0.0,0.20668705,0.19877119,0.20420603,0.19364133,0.69146961,0.69393817,0.0,0.1031807,0.0,0.27606748,0.18116456,0.20871644,0.30321593,0.40538173,0.20307935,0.21588606,0.10416829,0.21211379,0.10604517,0.19314433,0.0,0.09891227,0.10355561,0.10259451,0.10298786,0.0,0.0,0.0,0.1941528,0.0,0.0,0.0,0.10585005,0.09899658,0.29361826,0.19510708,0.10228095,0.20776587,0.20750345,0.40596267,0.0989214,0.10249856,0.0,0.0979917,0.1087033,0.19733221,0.30436548,0.10629046,0.0,0.0,0.48249713,0.4909147,0.09753301,0.1142426,0.10008233,0.29917952,0.19917276,0.17898213,0.435551,0.0,0.20443517,0.4170572,0.18688337,0.18622495,0.1901675,0.10302628,0.21218224,0.20754374,0.10571385,0.10064538,0.09760082,0.09388527,0.09857313,0.49873184,0.10026368,0.08950231,0.30582497,0.60471902,0.09867802,0.09821917,0.081272,0.07926188,0.08296318,0.06888891,0.07366679,0.07387795,0.30560949,0.10636819,0.40772788,0.20509,0.0],"Materials":[0.0,0.10541856,0.0,0.19915641,0.0948371,0.19534916,0.09230573,0.10332785,0.0993803,0.0,0.0,0.0,0.0,0.09775955,0.0,0.0,0.09919657,0.09804995,0.0,0.0,0.18460613,0.09483428,0.09648333,0.0997854,0.09932543,0.0951105,0.09697556,0.10229047,0.11160068,0.10911166,0.20315018,0.20380504,0.20778891,0.0,0.20817383,0.09719137,0.0,0.0,0.0,0.10047712,0.0,0.0,0.11516997,0.0,0.09905954,0.0,0.0,0.0,0.0,0.0,0.10787742,0.20669077,0.0,0.0,0.0,0.09556919,0.19739814,0.0,0.0,0.0,0.10040129,0.20415216,0.20149542,0.21628562,0.19230508,0.19590467,0.20088431,0.0,0.0,0.09781228,0.0,0.0,0.0,0.0,0.0,0.0,0.18879481,0.10118174,0.09662803,0.0,0.0,0.0,0.0,0.0,0.19711352,0.0,0.0,0.0,0.09897351,0.0,0.0,0.0992573,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.08957507,0.09851841,0.09564337,0.0,0.0,0.0,0.29138088,0.19910841,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10921568,0.0],"Real Estate":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.18841424,0.10345775,0.11149094,0.19621895,0.0,0.0,0.28933353,0.0,0.0,0.0,0.0,0.0,0.20802637,0.09818545,0.10065779,0.30433126,0.10256251,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10716038,0.10818842,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10336579,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0],"Utilities":[0.09954644,0.19745844,0.0,0.0,0.0,0.0,0.0,0.20904007,0.19851503,0.09571711,0.0943148,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09364744,0.09477711,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09816948,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.08769939,0.0,0.0,0.09672364,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10218582,0.29450736,0.10356143,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.08894964,0.08768647,0.08997892,0.0,0.0,0.0,0.0,0.0,0.0,0.19395689,0.0,0.0,0.09625366,0.21057976,0.0,0.10584001,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10966495,0.0,0.0,0.0,0.0,0.0,0.288188,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.20241703,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09956212,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09652391,0.0]}},{"model":"Residual Momentum","period":"Monthly","size":25,"beta":1.0301192007566407,"alpha":0.013101019390038847,"se":0.020340284304655815,"sortino":0.9659052654953688,"calmar":0.3137504020181244,"turnover":[0.9990009990009989,1.680246637339546,1.3693163479418493,1.7614584263350872,1.6821886589526656,1.375611706581603,1.2846850903710394,1.6013761643045894,0.0,1.8384556972143398,0.0,1.998001998001998,1.5257348186160355,1.3697706274733303,1.605519001880712,1.8395589670873331,1.52680078037895,1.8408319454083688,1.4439543780681479,1.6032095925552108,1.8386078254682772,1.8574773431410485,0.0,1.9182352235942934,0.0,0.0,0.0,0.0,0.0,0.0,1.83845569721434,0.0,1.9980019980019983,1.83845569721434,1.5263478875559673,1.6121539517167742,1.919639696722076,0.0,1.9980019980019978,1.6001662695198744,1.5192100107943873,1.376333831255809,1.5998961305900619,1.3679282751265998,1.7643767299568522,1.6004017508870716,1.758663415803989,1.6835265639511847,1.6790250306067045,1.6052696663794725,1.7648234697646443,1.8400569177534782,1.8396122272442277,1.5202872841883708,1.8384556972143402,1.8396694187857452,1.6924934824212727,1.5990405756546073,1.918235223594293,1.6841692742912138,1.7607849650909695,1.6023440450639221,0.0,0.0,1.9980019980019978,1.688124531836829,1.6835438477164844,1.6789604784907437,1.6789267767606526,1.6075531922061168,1.679662858137328,1.5197307647689606,1.6034719214140205,1.7643909077865814,1.6034132425621679,1.684596849170778,1.7608747453809561,1.5256264515766458,1.758663415803989,1.8431234863923325,1.83845569721434,0.0,1.8384556972143398,0.0,1.9182352235942934,1.7657051169172295,1.6858421319312624,1.8418917194939644,1.599040575654607,1.523413746656214,1.6055286819956793,1.7727792912976472,1.83845569721434,1.4420430279306915,1.6793795405229008,0.0,0.0,1.8384556972143395,1.6079354302921298,0.0,1.9182352235942934,1.6140231430207264,0.0,1.9182352235942932,0.0,1.9182352235942934,1.8384556972143398,1.7630537221634968,1.6123511811512519,1.7601233590084489,1.9195474046606162,1.7625067809933357,0.0,0.0,0.0,0.0,0.0,0.0,1.9980019980019976,1.6058126390858405,1.6915144254926864,1.687619594546517,1.918235223594293],"sectors":{"Communication Services":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.08478723,0.08184693,0.08213346,0.0,0.03964941,0.03915656,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.03995813,0.0,0.08324445],"Consumer Discretionary":[0.07583082,0.08182577,0.2006512,0.1208004,0.04306276,0.11374262,0.16427361,0.03964628,0.03943812,0.08413461,0.08780199,0.19857259,0.18405807,0.16170436,0.07906068,0.03993541,0.16157154,0.12271634,0.21298997,0.28032858,0.16148149,0.12123989,0.12117456,0.15404728,0.14816826,0.15328595,0.15663591,0.15499611,0.14942714,0.14532306,0.07632666,0.08118985,0.03865882,0.24188096,0.20487435,0.03768422,0.07854956,0.07277668,0.04126289,0.0,0.18292906,0.12585058,0.08420029,0.16678622,0.07648743,0.3236827,0.19820002,0.1181349,0.19590917,0.16322747,0.11885675,0.15474914,0.08128696,0.07880923,0.08235458,0.07628988,0.12168693,0.16175803,0.28437519,0.20413435,0.07571373,0.16802255,0.17187406,0.16556492,0.0,0.12466622,0.0,0.07849186,0.15815878,0.23682738,0.15765474,0.08125905,0.07373088,0.11320097,0.35496597,0.07399179,0.03906971,0.03995693,0.0,0.08139795,0.20119596,0.21307645,0.27761541,0.27646426,0.0779554,0.11677702,0.16843734,0.03872246,0.31851104,0.12348651,0.15628398,0.0372376,0.04201041,0.11897987,0.16595995,0.16794191,0.16943577,0.11986955,0.07862211,0.07950112,0.114964,0.11937688,0.11910859,0.1741177,0.16929085,0.0805409,0.0844566,0.19809717,0.07877736,0.08047267,0.04557098,0.07845047,0.07646528,0.07558283,0.07518276,0.07521566,0.07623144,0.08168163,0.1221322,0.16289993,0.19483963,0.15000261,0.0976618],"Consumer Staples":[0.20045082,0.0,0.08168278,0.15086821,0.08245055,0.12413509,0.11846946,0.08240558,0.0838576,0.080259,0.07516588,0.04070115,0.0388885,0.0,0.0,0.16085125,0.08523037,0.03965674,0.04102093,0.04390961,0.16973056,0.18774251,0.1869947,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.16465808,0.15363425,0.07860535,0.04204186,0.0,0.0,0.08207069,0.08117489,0.11884757,0.20296149,0.0369119,0.0,0.0,0.0413239,0.11662985,0.0,0.0,0.15622901,0.03901931,0.07878241,0.0,0.03708519,0.12109415,0.11417867,0.03861654,0.0,0.03963701,0.15670641,0.0387647,0.0,0.07932728,0.08143168,0.08229646,0.08253181,0.0,0.07556013,0.04258013,0.08184072,0.07944523,0.11729746,0.08027975,0.08354589,0.13180506,0.16662749,0.0,0.03828829,0.08212168,0.07543272,0.03901458,0.19201334,0.0388415,0.03941798,0.0,0.0,0.07211168,0.08178959,0.07652459,0.1921071,0.04102332,0.0,0.07445034,0.0,0.0391829,0.04064215,0.0,0.0,0.0,0.08075743,0.15305044,0.15633203,0.03734001,0.0842098,0.08046117,0.19481277,0.19880825,0.0,0.11493899,0.12237863,0.07417539,0.0,0.04300446,0.07639301,0.0705927,0.06622749,0.06759985,0.06000404,0.06089035,0.06540673,0.07315407,0.03831058,0.08062738,0.04130304,0.0],"Energy":[0.0,0.03982085,0.03635727,0.0,0.0386891,0.0821812,0.0,0.03095626,0.03250987,0.0,0.0,0.03987171,0.17475562,0.04108666,0.03981552,0.07735865,0.0,0.0,0.0,0.0,0.12182896,0.0,0.0,0.0413264,0.04162679,0.0402986,0.04061269,0.04411269,0.04390257,0.04073352,0.0,0.0,0.12444364,0.03977265,0.11842331,0.04005715,0.04496882,0.04957171,0.07941917,0.11003395,0.11421843,0.07905794,0.0,0.0,0.08106871,0.04166347,0.0,0.12240011,0.19550302,0.07714794,0.04107353,0.20947658,0.12425901,0.12932277,0.12431384,0.16050661,0.0,0.1122893,0.0,0.0,0.0,0.0,0.0,0.0,0.07324298,0.07722868,0.0,0.07770529,0.0,0.04233768,0.0,0.0,0.04129378,0.0,0.0,0.0,0.0779353,0.16250939,0.0,0.04616146,0.0,0.0,0.04650025,0.04873511,0.0,0.03630433,0.0,0.0,0.0,0.0,0.0,0.11777893,0.08391757,0.03823151,0.04076598,0.04312689,0.04311421,0.1578713,0.08103469,0.0866799,0.1190759,0.19666196,0.20127079,0.0,0.0,0.0,0.03922466,0.0,0.0,0.03473547,0.08176084,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0749882,0.0746595,0.03909693,0.18950677,0.0],"Financials":[0.0,0.07653441,0.20020119,0.0,0.31370321,0.08432288,0.07802592,0.27908683,0.27461715,0.08121026,0.08467741,0.28849385,0.03947917,0.15677254,0.08063558,0.1632162,0.08255749,0.11705129,0.04146232,0.07840717,0.16493149,0.20175344,0.20321683,0.28776466,0.27752744,0.26989051,0.2701756,0.26974759,0.28053437,0.28522846,0.11936946,0.12172675,0.11980641,0.28503998,0.19325667,0.36467654,0.07936085,0.07919967,0.24345746,0.23980167,0.12115544,0.12065684,0.39765222,0.15270908,0.08327188,0.0,0.24168174,0.12346454,0.07506021,0.1190561,0.08782861,0.0,0.15911824,0.19627358,0.07863766,0.1989192,0.15893506,0.16282323,0.15490823,0.15751181,0.11764785,0.08497859,0.08551243,0.085526,0.23702583,0.20514614,0.04028883,0.19845992,0.28149032,0.03997846,0.12075014,0.15786014,0.03308939,0.12163255,0.08016498,0.11723069,0.07799425,0.07590365,0.15490188,0.0,0.11845799,0.12244909,0.0,0.0,0.23418008,0.11794208,0.03930794,0.08104848,0.08092802,0.08169147,0.03906029,0.31535455,0.12302602,0.08063463,0.0,0.0,0.0,0.1582381,0.0,0.0,0.07674983,0.15622399,0.15438363,0.15727737,0.15833,0.16940935,0.07854013,0.1595625,0.11233114,0.07978134,0.34927181,0.12668854,0.13886454,0.140227,0.1350746,0.13029746,0.12215391,0.11999731,0.16828388,0.08026829,0.0422134,0.11992496,0.28808723],"Health Care":[0.25213766,0.11606827,0.19819569,0.20094182,0.21884428,0.12211376,0.1884398,0.16390787,0.16762968,0.11744787,0.11140727,0.07661564,0.19761981,0.28001917,0.24516954,0.16929304,0.15527355,0.32042437,0.19349549,0.07712776,0.08223126,0.03643079,0.03710443,0.11724889,0.11273326,0.10775098,0.11184257,0.11598282,0.12637554,0.13249211,0.11324691,0.11614941,0.15924876,0.08088461,0.15904799,0.07618937,0.11952628,0.1169086,0.23781757,0.04063916,0.19673684,0.12244808,0.15573415,0.0829414,0.1181177,0.12020676,0.11346581,0.15785169,0.20491207,0.04035328,0.42599404,0.08056858,0.12032998,0.0393053,0.2296128,0.17192664,0.15610643,0.12650177,0.16835616,0.23239178,0.16213035,0.04118713,0.04256516,0.03881586,0.25631489,0.1238089,0.31999393,0.24095583,0.04054524,0.07295541,0.0,0.1227092,0.35710886,0.20105163,0.11687945,0.19720738,0.08054796,0.32419299,0.12238817,0.11985582,0.23840564,0.2237086,0.14889684,0.15027248,0.11771505,0.15761632,0.39781642,0.20701531,0.12090672,0.36353095,0.07742354,0.16926001,0.11598453,0.19587211,0.07769136,0.07601162,0.07971628,0.15943213,0.23635787,0.24276074,0.12707415,0.16672853,0.16643164,0.16004254,0.16358712,0.15633451,0.20607295,0.04134292,0.12780606,0.11721456,0.07862637,0.1907834,0.19816008,0.20156227,0.20435216,0.21822822,0.22239373,0.21076671,0.0,0.19641196,0.2786798,0.20689245,0.04083559],"Industrials":[0.11623887,0.08712892,0.12021739,0.28350331,0.03735016,0.12078301,0.21414733,0.11397237,0.11886729,0.07767718,0.07599029,0.1562381,0.19916987,0.15560207,0.2419456,0.15700364,0.2745697,0.20093818,0.11878736,0.32093196,0.03705544,0.25087704,0.2549734,0.2013924,0.21424145,0.21471852,0.20864726,0.2050783,0.19803084,0.18773248,0.27539143,0.28263865,0.15480897,0.15321536,0.0388905,0.16295319,0.20018319,0.2063909,0.20293058,0.07988624,0.276729,0.28372028,0.16505176,0.18920415,0.16467575,0.2341228,0.16148922,0.20026964,0.0815077,0.28152607,0.08404795,0.15954417,0.11745384,0.19716941,0.20201179,0.0758743,0.24140279,0.20145692,0.23173446,0.28208532,0.0830554,0.19909783,0.19718696,0.19290005,0.19354063,0.08083137,0.12103871,0.24395992,0.19599109,0.3336901,0.16012754,0.15406922,0.043807,0.04167255,0.03891746,0.32040354,0.08145829,0.07825159,0.27810019,0.12793336,0.15439462,0.15487173,0.08820541,0.08687952,0.25507228,0.07949301,0.07361907,0.07864842,0.0,0.07910148,0.1533627,0.19918782,0.23782914,0.27603033,0.56786193,0.56656936,0.56476628,0.24099671,0.16324778,0.15558871,0.04016786,0.1169444,0.12340564,0.07994898,0.08089543,0.11526068,0.12041638,0.03730818,0.20324762,0.20178856,0.11951223,0.24514058,0.23788889,0.23940991,0.23701159,0.23854189,0.24058109,0.24711139,0.19656597,0.23723371,0.08100942,0.04000704,0.32833923],"Information Technology":[0.07621653,0.36207646,0.16269448,0.0805916,0.11604086,0.19773665,0.16130524,0.08537154,0.08585233,0.32297017,0.32815566,0.11925943,0.16602897,0.12703301,0.27466262,0.19297893,0.16144074,0.118638,0.30933172,0.15994221,0.08519199,0.0,0.0,0.11882093,0.12359074,0.13709393,0.13588926,0.1346785,0.12168134,0.1271081,0.04213628,0.04248296,0.12001335,0.11569349,0.16290209,0.19746917,0.35674302,0.35675676,0.07626477,0.16114656,0.0,0.14837049,0.15264182,0.25062813,0.2388374,0.24101997,0.24581272,0.1216501,0.2080885,0.23990672,0.11608225,0.15926528,0.15994218,0.08215138,0.19980951,0.27914602,0.16108749,0.07846435,0.04379894,0.0,0.23340622,0.12679947,0.12294504,0.13217284,0.12403677,0.15561757,0.39824697,0.07858646,0.08229042,0.08174832,0.2447829,0.31890266,0.27541666,0.08047856,0.08113878,0.11766226,0.08507726,0.07970036,0.32964433,0.04299273,0.2487043,0.24647615,0.39407522,0.39535472,0.16473309,0.08725569,0.12164933,0.16128976,0.19785933,0.14782369,0.34062815,0.03999973,0.12357839,0.20723872,0.07319002,0.07212266,0.07269051,0.04169472,0.20763371,0.20031652,0.25098434,0.08096602,0.079674,0.03845016,0.04010182,0.31172424,0.12024185,0.11583704,0.16192576,0.44635799,0.12029001,0.12265839,0.11213802,0.11295154,0.11505574,0.10600893,0.10504195,0.10239168,0.2862465,0.12928475,0.2435753,0.08202256,0.08036493],"Materials":[0.07551008,0.08139695,0.0,0.16329465,0.14985908,0.15498479,0.07533864,0.04051017,0.03957973,0.08042243,0.08304368,0.08024753,0.0,0.07778219,0.0,0.0,0.07935662,0.08057508,0.0,0.03935271,0.13523648,0.08619073,0.07980099,0.07939945,0.08211206,0.07696151,0.07619671,0.07540398,0.08004821,0.08138227,0.12431452,0.12387824,0.16517932,0.0414711,0.08346822,0.08203194,0.03859759,0.03722079,0.0,0.03901346,0.0,0.07655265,0.04471976,0.07830794,0.04056835,0.03930431,0.03935049,0.0,0.0,0.0,0.08260407,0.1185766,0.0,0.0,0.04464328,0.03733736,0.1211443,0.0,0.04064916,0.0,0.16526794,0.08210372,0.08198341,0.08558727,0.07669812,0.15714101,0.07785143,0.0,0.03575015,0.0751652,0.0,0.08165384,0.0,0.0,0.03970377,0.05203301,0.15522975,0.12831637,0.03932927,0.0,0.0,0.0,0.04470686,0.04229392,0.07823241,0.0,0.03910839,0.04074865,0.11779004,0.08300449,0.03809348,0.08117813,0.0,0.0,0.07453076,0.07422755,0.07027696,0.04114005,0.03723567,0.03575144,0.03642483,0.03960398,0.03869643,0.03911078,0.03869094,0.08194309,0.15426151,0.07996961,0.03686035,0.0,0.0,0.03867354,0.03747197,0.03901054,0.03835775,0.03834997,0.03790218,0.04233271,0.03977954,0.0403483,0.0,0.08888319,0.0],"Real Estate":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.07641534,0.04145243,0.04420739,0.15754653,0.0,0.03662158,0.27365052,0.0,0.0,0.0,0.0,0.0,0.24485811,0.0394616,0.12246274,0.12298153,0.1213614,0.03977219,0.04000321,0.03985686,0.04237068,0.0,0.0,0.0,0.0,0.04281773,0.04306954,0.07520357,0.0,0.0,0.11845016,0.11270716,0.0,0.0,0.16337047,0.1263042,0.0,0.12280673,0.08072256,0.08732496,0.08641637,0.09021741,0.09429364,0.09436565,0.08939808,0.0,0.0,0.0,0.04285413,0.0],"Utilities":[0.20361523,0.15514838,0.0,0.0,0.0,0.0,0.0,0.1641431,0.15764821,0.15587849,0.15375782,0.0,0.0,0.0,0.03871047,0.03936289,0.0,0.0,0.08291221,0.0,0.04231235,0.1157656,0.11673509,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.08455666,0.07829989,0.03923537,0.0,0.03913687,0.03893842,0.0,0.0,0.0,0.12651747,0.07131935,0.04334315,0.0,0.03809919,0.08034293,0.0,0.0,0.0,0.0,0.0,0.0435128,0.08073445,0.11651565,0.16278965,0.0,0.0,0.0,0.0,0.03741316,0.12387674,0.08345123,0.21637901,0.21563647,0.21690125,0.03914077,0.0,0.0,0.0,0.12632877,0.0,0.23640493,0.0,0.04374837,0.19892091,0.24677715,0.03897565,0.16301927,0.035736,0.0,0.11599482,0.0,0.0,0.0,0.0,0.0,0.07796385,0.04407531,0.07795707,0.0,0.0,0.08092533,0.0,0.19461418,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.12201552,0.03928443,0.03656811,0.03778954,0.03758843,0.0,0.0,0.0,0.07857212,0.0,0.0,0.0404895,0.04109357,0.03861206,0.03714814,0.03906018,0.0404397,0.04091375,0.03884965,0.04058297,0.0,0.03860324,0.08146677]}},{"model":"Residual Momentum","period":"Monthly","size":50,"beta":1.0495343686062446,"alpha":0.007426772732183366,"se":0.014764142930810636,"sortino":0.9536719255126753,"calmar":0.30614799777322715,"turnover":[0.999000999000999,1.4906168114606175,1.4109722487659502,1.523780627870289,1.5651520716211222,1.1903844428247576,1.2476346580171396,1.6419820357793593,0.0,1.5598305262019219,0.0,1.7587090937024412,1.2892290478525852,1.204937423048613,1.4886500319377765,1.6794266790660577,1.2897616777020982,1.5302778991723034,1.1715004175863881,1.3765136556641013,1.5689286688403237,1.6542153706655167,0.0,1.8783470545919594,0.0,0.0,0.0,0.0,0.0,0.0,1.679371038905703,0.0,1.7586774475466795,1.489715230528282,1.6104115413158588,1.5293680106713545,1.6034309585748314,0.0,1.6788583763041136,1.3216720179690045,1.2851794185766698,1.1160811155717771,1.4445909031028565,1.2128820160990494,1.369723254924173,1.3269825601812237,1.5617556352806972,1.5657927433874699,1.6028351118931572,1.5255761222500532,1.4867884168989334,1.5289481575791561,1.8385858291130446,1.4849118838167819,1.6064328052393833,1.4509293883908851,1.6468418554444997,1.4803599934602063,1.5637461557257974,1.6046120077393877,1.3670479965572615,1.4848215952575223,0.0,0.0,1.800996352551308,1.4187763093736583,1.3223676406264129,1.2509744927129864,1.6029418821672055,1.444425591261476,1.3684272984505053,1.2831280724914975,1.5645648678824366,1.602293460564311,1.486949487165057,1.7617203101321974,1.719898527129746,1.4914346687502478,1.559953160618199,1.5668755590423662,1.7995161970221418,0.0,1.6788583763041132,0.0,1.83845569721434,1.6833611743454082,1.5255611593404907,1.4836572204089271,1.4020886412178573,1.4439867289037445,1.451864995286043,1.651223946189819,1.643713659340745,1.2485012455485414,1.4447847299483,0.0,0.0,1.6807579255122518,1.6043995112086722,0.0,1.7586634158039889,1.4944946047498786,0.0,1.8384556972143395,0.0,1.798561151079137,1.6835248366872817,1.407003687927807,1.492231967645551,1.6064107027937824,1.8037215543853546,1.52288925337457,0.0,0.0,0.0,0.0,0.0,0.0,1.8830395183198894,1.206025709150791,1.6074941194329404,1.6456351875281052,1.5619834460025355],"sectors":{"Communication Services":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0421536,0.07909136,0.06081359,0.0,0.05808039,0.01996782,0.02108545,0.02254745,0.02188721,0.02118907,0.02282392,0.02277659,0.0254835,0.02037106,0.01985976,0.0805322,0.0,0.06256782],"Consumer Discretionary":[0.08036798,0.12387276,0.12213132,0.1441697,0.06079558,0.15289052,0.14322096,0.01998133,0.01975494,0.10514486,0.11004706,0.13330134,0.13453857,0.07946593,0.1006933,0.10080443,0.18895908,0.14574158,0.19132484,0.20408114,0.17960233,0.08288672,0.08068224,0.11716129,0.11488258,0.11991382,0.12259733,0.12147259,0.12202862,0.11603066,0.14014986,0.14273065,0.09855193,0.16428423,0.17853288,0.05922032,0.0988212,0.09562609,0.04097144,0.06186816,0.13133596,0.16365762,0.04199406,0.14290487,0.07873242,0.20092542,0.18218616,0.05966933,0.15632454,0.18794026,0.1576266,0.21384943,0.040609,0.05962704,0.10187189,0.07807285,0.12015089,0.20359761,0.20646501,0.18170745,0.19712553,0.1686973,0.17297889,0.16923459,0.05911975,0.08197073,0.08582687,0.15919997,0.15736489,0.22264718,0.13814373,0.0614984,0.07810167,0.14335959,0.25559749,0.07681661,0.0371104,0.03956329,0.06033625,0.08080426,0.20058832,0.20651159,0.17706406,0.17492833,0.03923155,0.07914819,0.14563524,0.07935855,0.28111772,0.13931179,0.11865646,0.05959972,0.09931813,0.13640511,0.14620934,0.14685374,0.14856133,0.2040716,0.1214251,0.12408024,0.0960493,0.11766441,0.11478171,0.12909021,0.12807127,0.15491369,0.06279562,0.16279574,0.07721592,0.05955623,0.06300107,0.11769998,0.11298814,0.11552568,0.11687726,0.11214287,0.11616586,0.12016804,0.10183805,0.15808109,0.15995536,0.1151794,0.08475274],"Consumer Staples":[0.10178701,0.01980584,0.06130415,0.07591563,0.10346664,0.06139644,0.05819445,0.08495203,0.08313437,0.09801255,0.09805296,0.02022003,0.05563354,0.02150323,0.03947035,0.13938166,0.06357948,0.07705646,0.06251358,0.06480614,0.10489405,0.14825144,0.14934573,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.11834272,0.11222176,0.05917693,0.0597094,0.0205629,0.0195856,0.06118868,0.06274811,0.10008,0.15932985,0.03694744,0.01994079,0.0,0.04034331,0.11659542,0.01888256,0.05801823,0.13809844,0.03868224,0.03920512,0.0199985,0.01869262,0.11965282,0.07713293,0.01929542,0.0,0.08200574,0.07815062,0.12043674,0.0409498,0.09752834,0.07966429,0.08015463,0.07923847,0.0,0.07776601,0.06011787,0.06164181,0.08139242,0.07810159,0.1401963,0.06372383,0.06586858,0.14200677,0.0795087,0.03826835,0.08007921,0.07995774,0.05772242,0.15505957,0.03885104,0.03967796,0.01791576,0.01831766,0.07568491,0.1435493,0.05735795,0.11731821,0.0406858,0.01910053,0.09699609,0.02055309,0.01930112,0.02035617,0.02158011,0.0221548,0.02265363,0.09964341,0.11676478,0.11701791,0.03775885,0.04166522,0.03962692,0.17708573,0.17747113,0.0674865,0.09649838,0.10000295,0.07404204,0.0,0.03880011,0.03781009,0.03572347,0.03330641,0.03408315,0.03085454,0.03103243,0.03311517,0.05587956,0.01930792,0.08103648,0.03934413,0.0],"Energy":[0.02005984,0.05871688,0.03730727,0.0199261,0.03862532,0.08396379,0.05757687,0.03480406,0.03701159,0.01938371,0.01896871,0.06063587,0.11012671,0.08340627,0.06099783,0.07745179,0.0,0.01979782,0.0,0.01816821,0.17638076,0.0,0.0,0.04160768,0.03943876,0.03825661,0.03791026,0.04102652,0.04184156,0.03999475,0.04380868,0.0432798,0.08310048,0.02020939,0.1035762,0.03967362,0.02234245,0.02494548,0.05983874,0.05386868,0.09691799,0.03925818,0.0,0.0,0.0401649,0.04103488,0.0,0.08132289,0.09842996,0.05673984,0.04025733,0.12650008,0.10181069,0.12711022,0.06211556,0.15841881,0.0,0.09640262,0.0,0.0197537,0.0,0.0,0.0,0.0,0.12820912,0.15809349,0.0,0.06036882,0.0,0.02128362,0.0,0.07286751,0.03797996,0.0,0.08065823,0.02070351,0.06291955,0.08171181,0.0,0.02277343,0.0,0.0,0.06545586,0.06750369,0.03855022,0.03668961,0.0,0.0,0.0,0.0,0.02065006,0.10157244,0.08123896,0.01914877,0.09887766,0.10436932,0.10191435,0.15586452,0.04000798,0.04270036,0.06079041,0.13870812,0.14023099,0.03757672,0.03475249,0.0,0.04038185,0.0,0.0,0.01746947,0.08169819,0.03700963,0.03258551,0.03449983,0.03385184,0.02876466,0.03089611,0.02693498,0.05520464,0.03762719,0.01974589,0.16775962,0.0],"Financials":[0.0552648,0.13587403,0.2611959,0.0793524,0.23102479,0.08166183,0.14102563,0.23823742,0.23745303,0.12118445,0.12128617,0.2693612,0.10067306,0.17846345,0.17499475,0.12253362,0.06190291,0.07793864,0.10039678,0.11594332,0.20508263,0.20166565,0.20012101,0.22429599,0.2155705,0.21379415,0.21394741,0.21512508,0.21666283,0.22007083,0.13862771,0.14015925,0.10358423,0.20587725,0.13541834,0.32126872,0.08030966,0.0804848,0.18137143,0.13841664,0.14284422,0.16003856,0.3602507,0.1340588,0.04125645,0.06491143,0.16243987,0.16071758,0.15206583,0.11804817,0.06368694,0.0,0.23827835,0.19467731,0.11944057,0.1805601,0.1809218,0.18102633,0.17676848,0.11855171,0.09887634,0.18287175,0.1832033,0.18345933,0.2800326,0.14337425,0.16253963,0.19802533,0.18330789,0.05876458,0.16050857,0.1201718,0.09196436,0.11915197,0.11950537,0.13787419,0.10093596,0.16843509,0.11718572,0.0416561,0.19481803,0.19954263,0.01837337,0.01861287,0.23529563,0.11930446,0.09892086,0.12029055,0.08066405,0.14227026,0.08049019,0.29228232,0.14195777,0.04038695,0.06066154,0.05923721,0.05854109,0.13847004,0.13877542,0.13844537,0.09541673,0.23703406,0.2399806,0.13645396,0.13826962,0.10562474,0.09990292,0.23782737,0.15536817,0.09994155,0.34871374,0.14641903,0.15639748,0.15526829,0.15716842,0.15790575,0.15215879,0.15019207,0.20639976,0.12243155,0.05995117,0.12102824,0.28183187],"Health Care":[0.2299087,0.11677796,0.1554021,0.13856723,0.19085493,0.10100192,0.15100672,0.14289753,0.14350042,0.1405231,0.13378436,0.15819259,0.1797197,0.21811331,0.16658767,0.17122454,0.1168837,0.22184651,0.1788091,0.09768855,0.04008525,0.09871251,0.09910224,0.09675618,0.09305327,0.09288771,0.09400558,0.09591439,0.10252692,0.10830247,0.09742086,0.09865438,0.12116804,0.13605625,0.19792954,0.0975762,0.14337561,0.14217704,0.27791501,0.10855988,0.22290736,0.12346407,0.18042628,0.14239191,0.13850715,0.07835831,0.15862937,0.1781978,0.14419481,0.07785625,0.29066828,0.09857873,0.08184219,0.07982164,0.27869492,0.19062746,0.15861023,0.10448846,0.14280201,0.2160352,0.14302832,0.04055107,0.04332306,0.03954353,0.17166908,0.08226475,0.22021489,0.20143213,0.13343318,0.07387499,0.04049621,0.10307607,0.28010975,0.28036354,0.07851575,0.14337653,0.08026659,0.26409694,0.08104562,0.12065469,0.1391396,0.12822379,0.15567893,0.15552564,0.11460019,0.17906908,0.29728279,0.23865785,0.12112653,0.26477712,0.09741996,0.16912695,0.09625933,0.17822879,0.07866361,0.07653741,0.0793112,0.09980077,0.17783405,0.17914669,0.14562048,0.18420603,0.18570319,0.15769505,0.16272914,0.11980335,0.18460222,0.03968264,0.10432578,0.17956047,0.04009539,0.13574986,0.14044147,0.14115303,0.13798612,0.14534542,0.14528881,0.14226755,0.0,0.17796408,0.23881131,0.14390487,0.04361482],"Industrials":[0.17845841,0.08295414,0.18121368,0.32494885,0.05908177,0.17853935,0.12444145,0.1160225,0.11975966,0.07918503,0.08023684,0.17835694,0.22001822,0.17371144,0.14376416,0.09717058,0.27148687,0.18167061,0.17181502,0.33799734,0.05490375,0.268289,0.27307233,0.26322788,0.26837964,0.2639761,0.26002388,0.26082028,0.2629293,0.25823446,0.17485565,0.18093902,0.19902657,0.22129741,0.16023341,0.22301245,0.260839,0.26243565,0.16044358,0.11840795,0.1415684,0.16096619,0.18358759,0.23465479,0.20385125,0.23706655,0.16160511,0.18033131,0.20745813,0.21961291,0.12609376,0.18100738,0.16027792,0.19544998,0.19902638,0.11568137,0.23757003,0.16018137,0.19494839,0.20077075,0.11785382,0.15896052,0.15832001,0.1592635,0.1580198,0.22131952,0.15762508,0.16166941,0.13683428,0.24840072,0.07958591,0.2168858,0.14207896,0.04058786,0.05775482,0.25902854,0.13862935,0.10046744,0.21999209,0.12469918,0.15665901,0.15702799,0.10857397,0.10899728,0.29129773,0.11774262,0.09531943,0.06025147,0.07830345,0.1207541,0.19591448,0.15906476,0.22394501,0.29771497,0.44207816,0.44167452,0.44192756,0.26101531,0.10083816,0.09503726,0.06115668,0.07747927,0.08048789,0.06102967,0.06100488,0.13677055,0.17982698,0.0956178,0.20299007,0.12119876,0.11862728,0.20565344,0.20424961,0.20398839,0.19928688,0.2018321,0.20328571,0.2056676,0.22133526,0.19823431,0.09560456,0.06385484,0.24078481],"Information Technology":[0.11075961,0.28281977,0.14165263,0.13495158,0.13832507,0.15982215,0.12028679,0.11356036,0.11987171,0.26091501,0.26434349,0.14006567,0.12305847,0.18655858,0.21573444,0.21157618,0.15898478,0.10053528,0.17067793,0.08166033,0.06456502,0.02099969,0.02063051,0.17765373,0.18304663,0.19009384,0.19259535,0.18882328,0.17633505,0.17865222,0.06111716,0.062552,0.194283,0.15197212,0.10283851,0.13982444,0.27438611,0.27387625,0.11972162,0.15594358,0.1197843,0.13219656,0.17346106,0.20717128,0.24093898,0.29791585,0.19940521,0.12141163,0.20284449,0.24119793,0.15482938,0.15933433,0.14054029,0.10480016,0.17871946,0.23865668,0.11994906,0.07848858,0.10012589,0.05809182,0.13664649,0.10496129,0.10192268,0.10737602,0.12537611,0.13836575,0.2568223,0.09774432,0.06182858,0.16169401,0.24403284,0.22155311,0.21824694,0.03980424,0.06103631,0.15478264,0.06441028,0.07794905,0.36735389,0.08780819,0.2497872,0.24843752,0.41469335,0.41420025,0.12197176,0.08455986,0.16285942,0.12191788,0.19713819,0.13071101,0.23199989,0.07632731,0.14188921,0.20556166,0.09458838,0.09221347,0.09230695,0.02070489,0.24417068,0.24411703,0.17069277,0.10271579,0.10007317,0.10280937,0.10504529,0.31129966,0.11994576,0.11932211,0.14714518,0.40710148,0.10281736,0.18079208,0.17431612,0.17470373,0.1804497,0.17770069,0.17447373,0.17344722,0.18170032,0.16622382,0.16364039,0.10003253,0.12073792],"Materials":[0.03834329,0.0807912,0.03979295,0.08216851,0.15742076,0.16080119,0.14214572,0.04100316,0.04116656,0.04026469,0.04154486,0.03986637,0.07623173,0.0587778,0.03823332,0.04056455,0.09828525,0.13626669,0.04307339,0.07965497,0.06592369,0.06450531,0.06226423,0.07929725,0.08562862,0.08107778,0.07892021,0.07681785,0.07767573,0.0787146,0.10093211,0.10260348,0.12136689,0.04059395,0.08139366,0.06105324,0.05873731,0.05770657,0.0,0.07883508,0.01999316,0.09854062,0.06028031,0.07946335,0.02009929,0.060905,0.07771604,0.04149127,0.0,0.04019258,0.06092092,0.14030211,0.0,0.01889469,0.02230679,0.01881607,0.10079225,0.0575983,0.02050697,0.0,0.14587736,0.08439385,0.08209226,0.08203705,0.0577998,0.07838822,0.05685336,0.0599182,0.05598405,0.07716872,0.0,0.11940592,0.04126585,0.0,0.01987322,0.12744921,0.11337631,0.10558535,0.05977908,0.0,0.0,0.0,0.02200722,0.02095812,0.083368,0.01660729,0.0401815,0.04078787,0.07911592,0.06177435,0.01899744,0.06074983,0.0226131,0.0,0.0573412,0.05695954,0.05478389,0.02042945,0.03904411,0.03823816,0.0376386,0.06003535,0.06088679,0.04242734,0.04321136,0.04073958,0.11754619,0.07925261,0.05715607,0.01957128,0.0207089,0.03769132,0.03437648,0.03667686,0.03554431,0.03336632,0.03341085,0.03576627,0.06051374,0.07981711,0.05743417,0.04428801,0.01634015],"Real Estate":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.07653366,0.02074848,0.02216157,0.20110771,0.06426477,0.03658494,0.15506332,0.02015679,0.02057852,0.0,0.0,0.0,0.16342045,0.08033373,0.06176691,0.08162665,0.12130083,0.07837666,0.04046463,0.03900542,0.0612791,0.0,0.0,0.0,0.0,0.02113972,0.02121697,0.19453802,0.02105465,0.02021905,0.13665114,0.13029963,0.0,0.01940872,0.10468518,0.10374547,0.03752037,0.16557014,0.03995297,0.04419084,0.04345958,0.04548669,0.04848653,0.04809293,0.0452619,0.05746838,0.0,0.0214708,0.06301917,0.02607389],"Utilities":[0.18505035,0.09838742,0.0,0.0,0.02040516,0.0199228,0.06210139,0.20854161,0.19834772,0.13538659,0.13173556,0.0,0.0,0.0,0.05952418,0.03929265,0.03991792,0.03914641,0.08138937,0.0,0.10856251,0.11468968,0.11478171,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.12474526,0.11685967,0.01974193,0.0,0.01951455,0.03878541,0.0,0.0,0.05965818,0.12477018,0.08770118,0.10193742,0.0,0.01901169,0.11985414,0.0,0.0,0.03875974,0.0,0.01920694,0.08591829,0.06173533,0.11698874,0.14248602,0.01852901,0.01916666,0.0,0.04006611,0.0379465,0.16413957,0.06306381,0.17989994,0.17800518,0.1798475,0.01977372,0.01845728,0.0,0.0,0.18985471,0.05806458,0.19703644,0.02081755,0.04438394,0.15819237,0.22680165,0.01953885,0.12116464,0.01796852,0.0,0.21148127,0.0,0.0,0.02023748,0.02095617,0.0,0.05990913,0.02210907,0.15965072,0.04022169,0.0,0.06049876,0.02025894,0.13447195,0.04091849,0.0,0.0,0.0,0.0,0.0,0.0,0.10033815,0.0194371,0.0180097,0.01918081,0.01914519,0.02120833,0.0,0.0,0.0780113,0.0,0.0,0.04013615,0.04218343,0.03953099,0.03807655,0.04077721,0.04241818,0.04169572,0.03928923,0.02045317,0.02181767,0.14158918,0.12329597]}},{"model":"Residual Momentum","period":"Quarterly","size":10,"beta":1.0279321055311135,"alpha":0.050460844514841785,"se":0.03183535739445644,"sortino":1.1802677357601015,"calmar":0.5483281912304261,"turnover":[0.9990009990009989,0.0,0.0,1.998001998001998,0.0,0.0,1.998001998001998,0.0,0.0,1.7985611510791366,0.0,0.0,1.7985611510791364,0.0,0.0,1.7985611510791366,0.0,0.0,1.9980019980019976,0.0,0.0,1.9980019980019976,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,1.5990405756546073,0.0,0.0,1.9980019980019983,0.0,0.0,1.998001998001998,0.0,0.0,1.9980019980019978,0.0,0.0,1.9980019980019978,0.0,0.0,1.9980019980019976,0.0,0.0,1.998001998001998,0.0,0.0,1.9980019980019978,0.0,0.0,1.7985611510791368,0.0,0.0,1.7985611510791368,0.0,0.0,1.5990405756546073,0.0,0.0,0.0,0.0,0.0,1.9980019980019976,0.0,0.0,1.998001998001998,0.0,0.0,1.9980019980019983,0.0,0.0,1.7985611510791368,0.0,0.0,1.9980019980019978,0.0,0.0,0.0,0.0,0.0,1.9980019980019976,0.0,0.0,1.998001998001998,0.0,0.0,1.7985611510791368,0.0,0.0,1.9980019980019983,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,1.9980019980019978,0.0,0.0,1.7985611510791368,0.0,0.0,1.998001998001998,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,1.9980019980019985,0.0,0.0],"sectors":{"Communication Services":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0],"Consumer Discretionary":[0.18766695,0.21050108,0.2117624,0.19979417,0.21116245,0.20333339,0.10583729,0.10483314,0.10422622,0.20828062,0.21816737,0.21679903,0.37578328,0.38704667,0.39573029,0.10067083,0.10081143,0.10634388,0.10448371,0.09711523,0.09613236,0.30279354,0.30379745,0.30858512,0.30934951,0.3161168,0.32002154,0.33886963,0.32590258,0.2997358,0.09390572,0.09838779,0.09905306,0.19703206,0.19735984,0.19363083,0.0,0.0,0.0,0.0,0.0,0.0,0.11359664,0.1393698,0.14554029,0.29788499,0.28693207,0.2967656,0.20089919,0.21517779,0.20871519,0.18858469,0.18324953,0.1746617,0.10157683,0.10385776,0.10696248,0.20668047,0.21480305,0.22941654,0.10071518,0.10321874,0.10194016,0.09608464,0.09507884,0.09256834,0.0,0.0,0.0,0.10031178,0.0973781,0.09428481,0.09932339,0.09698157,0.09861852,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10087752,0.09859729,0.11250572,0.09641738,0.09626256,0.10248119,0.28092191,0.28053067,0.2777887,0.09671475,0.09789817,0.10511579,0.10396736,0.09863339,0.10460442,0.10468863,0.11804104,0.11439674,0.11604732,0.10994644,0.1159763,0.0,0.0,0.0,0.10201526,0.09465369,0.09816311,0.09769,0.09206161,0.08888819,0.08699407,0.09046831,0.09591148,0.10401649,0.10668382,0.10424521,0.09269244,0.08344614,0.05421379],"Consumer Staples":[0.09977419,0.0959109,0.08888128,0.0954213,0.09125825,0.08992938,0.0,0.0,0.0,0.1986863,0.18676959,0.19267986,0.0,0.0,0.0,0.20527782,0.22213266,0.21285905,0.10366751,0.11933833,0.134252,0.09670757,0.09765131,0.09787482,0.09746811,0.09471427,0.10321696,0.10330907,0.10847415,0.11909898,0.30864993,0.2895805,0.27953216,0.0,0.0,0.0,0.10682856,0.10734781,0.11348423,0.31031251,0.29819871,0.29782098,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09469957,0.09327171,0.09201714,0.20391623,0.19967416,0.19768208,0.09798755,0.09651398,0.10140878,0.09886893,0.09751228,0.10209361,0.0,0.0,0.0,0.19670016,0.19888185,0.2068116,0.32063576,0.33218111,0.32428022,0.09656298,0.09056442,0.09349986,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.19087629,0.18800354,0.1861551,0.0,0.0,0.0,0.10154752,0.10879696,0.11140153,0.10711012,0.09795141,0.09051247,0.09315511,0.07384378,0.07845411,0.07960288,0.06760638,0.06942896,0.0,0.0,0.0,0.09310171,0.08963207,0.09528037,0.09826647,0.0925072,0.08784548,0.09294441,0.08029412,0.0871978,0.09162676,0.09183617,0.09292442,0.0,0.0,0.0],"Energy":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10668482,0.10377207,0.10342029,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.18176589,0.18949151,0.16268208,0.0,0.0,0.0,0.0,0.0,0.0,0.2890094,0.27527411,0.28516636,0.21287789,0.23160133,0.23006228,0.30485554,0.311538,0.30210859,0.18692092,0.17452339,0.15998789,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09552436,0.09100095,0.09773442,0.10543772,0.1084416,0.10239811,0.11244279,0.13422053,0.13633193,0.1370974,0.14887399,0.15599237,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0],"Financials":[0.0,0.0,0.0,0.0,0.0,0.0,0.10526542,0.09481309,0.0908282,0.09812709,0.10742702,0.10882987,0.10092119,0.09805361,0.09966893,0.0981192,0.09352781,0.09046269,0.0,0.0,0.0,0.20922746,0.21196722,0.21506608,0.21615489,0.22009819,0.21862556,0.21628105,0.21930883,0.22895112,0.20245965,0.20958852,0.21253256,0.31390893,0.30025915,0.30641756,0.09806456,0.09719761,0.10047892,0.30426378,0.31083939,0.33695141,0.29642912,0.27658719,0.26154443,0.0,0.0,0.0,0.09397689,0.09114978,0.09288333,0.0,0.0,0.0,0.19284359,0.1886874,0.1937892,0.10187028,0.10460282,0.10763462,0.19625705,0.19195757,0.18617195,0.18785309,0.18406399,0.18181589,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.20041807,0.20188175,0.20809798,0.09965927,0.09834225,0.09376946,0.09144104,0.08640331,0.08494255,0.29312275,0.29835797,0.28310549,0.0,0.0,0.0,0.09507457,0.09269518,0.09747282,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.21553768,0.20265318,0.20097345,0.09460478,0.08957085,0.08712895,0.21154093,0.2433907,0.25053294,0.23777777,0.23500616,0.21488323,0.21733681,0.21406269,0.2076178,0.0,0.0,0.0],"Health Care":[0.52098996,0.49714803,0.51145711,0.19960055,0.19641512,0.20138663,0.18560617,0.16690253,0.17484556,0.0,0.0,0.0,0.2007256,0.20685597,0.20625217,0.21200603,0.21205642,0.21225209,0.20054195,0.19838608,0.19290468,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09247263,0.09707265,0.09862833,0.10088578,0.09907533,0.09345787,0.10363726,0.10151641,0.09821654,0.0,0.0,0.0,0.1909601,0.20509189,0.20080359,0.09791772,0.11012263,0.11100624,0.20244555,0.20178363,0.2041624,0.0,0.0,0.0,0.0,0.0,0.0,0.10132293,0.08831271,0.08283067,0.31048614,0.30338313,0.30984196,0.31614932,0.32929712,0.33299738,0.40076698,0.39873385,0.392522,0.18541842,0.17940563,0.17550556,0.48111945,0.46564153,0.46602314,0.19842155,0.19972432,0.19967372,0.20413293,0.20749455,0.20447181,0.19400798,0.19481249,0.18396025,0.09901477,0.10106204,0.10063274,0.31286901,0.31698477,0.3180163,0.18845253,0.19131094,0.19343603,0.09296293,0.09639371,0.09339613,0.08907634,0.08631584,0.09090146,0.09407106,0.09341976,0.10141812,0.1013609,0.10969556,0.10992541,0.28573048,0.29341319,0.29475701,0.10748453,0.1057642,0.10508732,0.39024614,0.39032373,0.39221389,0.39835376,0.40654813,0.41179776,0.39773482,0.4069973,0.41204979,0.39730474,0.44167201,0.49050724],"Industrials":[0.09202246,0.10154357,0.09715772,0.20642077,0.20453317,0.20488142,0.10452586,0.09930424,0.10032619,0.0,0.0,0.0,0.10361284,0.09959232,0.10251538,0.19691003,0.18292749,0.19414647,0.20420639,0.22107783,0.22240131,0.20278971,0.19532358,0.19888972,0.19697098,0.19227296,0.19368669,0.18470987,0.18725027,0.19279381,0.09936189,0.10156551,0.10320097,0.18940204,0.19502193,0.19571182,0.0,0.0,0.0,0.0,0.0,0.0,0.10267961,0.09930293,0.0972461,0.19881556,0.19466502,0.19006338,0.10950069,0.1092458,0.1114561,0.0965165,0.09171162,0.08768803,0.20246886,0.20152555,0.1974441,0.19928916,0.21808388,0.22244819,0.0,0.0,0.0,0.0,0.0,0.0,0.10473046,0.1026633,0.11130149,0.21199149,0.20506338,0.19782121,0.0,0.0,0.0,0.29511476,0.2986808,0.28369113,0.29521429,0.29358502,0.29155699,0.29703972,0.28272958,0.27460524,0.21233843,0.21156858,0.21463975,0.0,0.0,0.0,0.0,0.0,0.0,0.19619324,0.19444794,0.1892866,0.18941948,0.19195222,0.19152207,0.18731442,0.16814708,0.16498658,0.17517275,0.16645021,0.17910616,0.0,0.0,0.0,0.19740663,0.20172541,0.20353293,0.1040373,0.10044475,0.10125762,0.10096681,0.11879437,0.11654295,0.11540717,0.12240328,0.12433575,0.10227494,0.08195221,0.078239],"Information Technology":[0.0,0.0,0.0,0.09960681,0.10458222,0.1075418,0.40645953,0.43299632,0.43514289,0.39918888,0.39332122,0.39029975,0.11227227,0.10467935,0.09241294,0.18701608,0.18854418,0.18393581,0.38710044,0.36408252,0.35430964,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.19877119,0.20828375,0.21078191,0.69146961,0.69393817,0.68782031,0.1031807,0.10019941,0.10232189,0.18116456,0.17409455,0.1936444,0.40538173,0.40828028,0.40216479,0.10416829,0.1073689,0.09761662,0.19314433,0.19358327,0.20815058,0.10355561,0.10111958,0.10767849,0.0,0.0,0.0,0.1941528,0.2040153,0.20391283,0.20796086,0.2013089,0.20201476,0.29361826,0.28657161,0.29576005,0.20776587,0.21743417,0.2231879,0.0989214,0.10519579,0.11107812,0.0979917,0.10086866,0.09775531,0.30436548,0.30975668,0.31480913,0.32277334,0.3459882,0.36789364,0.09753301,0.10004285,0.09805167,0.29917952,0.30018008,0.29294672,0.435551,0.43546321,0.43130245,0.4170572,0.41146227,0.40306553,0.40498898,0.41670555,0.42006148,0.40832798,0.41232781,0.40441252,0.39071875,0.39742742,0.3695708,0.49873184,0.50393363,0.50426954,0.30582497,0.31888441,0.31091267,0.09821917,0.081272,0.07926188,0.08296318,0.06888891,0.07366679,0.07387795,0.05801673,0.05882703,0.40772788,0.39292964,0.37703997],"Materials":[0.0,0.0,0.0,0.19915641,0.1920488,0.19292737,0.09230573,0.10115069,0.09463094,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09483428,0.09648333,0.08352444,0.08227505,0.0782952,0.06743586,0.06106494,0.06157732,0.06297206,0.20315018,0.20380504,0.20705292,0.0,0.0,0.0,0.0,0.0,0.0,0.10047712,0.10127098,0.10022365,0.11516997,0.10555365,0.1012212,0.0,0.0,0.0,0.0,0.0,0.0,0.20669077,0.20460565,0.20205574,0.0,0.0,0.0,0.0,0.0,0.0,0.10040129,0.10091128,0.09672431,0.09308317,0.09273887,0.08851003,0.20088431,0.21203124,0.20041647,0.09781228,0.10183687,0.10238892,0.0,0.0,0.0,0.0,0.0,0.0,0.09662803,0.0908215,0.09539262,0.09473791,0.09006642,0.08859832,0.19711352,0.19037127,0.19106463,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0],"Real Estate":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.11149094,0.10828005,0.117282,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10065779,0.09856905,0.10040069,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0],"Utilities":[0.09954644,0.09489642,0.0907415,0.0,0.0,0.0,0.0,0.0,0.0,0.09571711,0.0943148,0.09139149,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09364744,0.09477711,0.09605981,0.09778146,0.09850258,0.0970134,0.09576544,0.09748687,0.09644823,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10218582,0.09524861,0.09738168,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09956212,0.09976938,0.09989466,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0]}},{"model":"Residual Momentum","period":"Quarterly","size":25,"beta":1.01167140792846,"alpha":0.046704842020507134,"se":0.018975504553957745,"sortino":1.2213513141773757,"calmar":0.4388704575106557,"turnover":[0.9990009990009989,0.0,0.0,1.9182352235942934,0.0,0.0,1.8384556972143395,0.0,0.0,1.7586634158039893,0.0,0.0,1.9182352235942934,0.0,0.0,1.8384556972143398,0.0,0.0,1.9980019980019983,0.0,0.0,1.7586634158039889,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,1.83845569721434,0.0,0.0,1.7586634158039889,0.0,0.0,1.998001998001998,0.0,0.0,1.7595025696122395,0.0,0.0,1.758663415803989,0.0,0.0,1.9182352235942932,0.0,0.0,1.7586634158039895,0.0,0.0,1.7586634158039887,0.0,0.0,1.6788583763041136,0.0,0.0,1.8384556972143402,0.0,0.0,1.758663415803989,0.0,0.0,0.0,0.0,0.0,1.83845569721434,0.0,0.0,1.998001998001998,0.0,0.0,1.83845569721434,0.0,0.0,1.7586634158039893,0.0,0.0,1.8384556972143395,0.0,0.0,0.0,0.0,0.0,1.762559414729313,0.0,0.0,1.998001998001998,0.0,0.0,1.9182352235942932,0.0,0.0,1.9980019980019978,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,1.758787460442113,0.0,0.0,1.918235223594293,0.0,0.0,1.9182352235942928,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,1.702388223482852,0.0,0.0],"sectors":{"Communication Services":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.08478723,0.07845454,0.07916799,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.03995813,0.03491687,0.0305555],"Consumer Discretionary":[0.07583082,0.0845416,0.08653175,0.1208004,0.11650739,0.11240214,0.16427361,0.16044695,0.16809469,0.08413461,0.08780199,0.08613823,0.18405807,0.19019424,0.19450229,0.03993541,0.03995599,0.04209815,0.21298997,0.21590255,0.21583583,0.12123989,0.12117456,0.12190755,0.12349813,0.12316358,0.12356868,0.13205788,0.12862052,0.11564337,0.07632666,0.08118985,0.08351594,0.24188096,0.24469162,0.23781743,0.07854956,0.07277668,0.07404142,0.0,0.0,0.0,0.08420029,0.09867011,0.1042763,0.3236827,0.3226328,0.32210592,0.19590917,0.19717446,0.19721473,0.15474914,0.15271971,0.14825824,0.08235458,0.08177907,0.08711443,0.16175803,0.16438373,0.16945499,0.07571373,0.07683991,0.07614237,0.07270753,0.07204107,0.07267785,0.0,0.0,0.0,0.23682738,0.22626851,0.23101324,0.07373088,0.07223716,0.07468921,0.07399179,0.07252317,0.07579933,0.0,0.0,0.0,0.0,0.0,0.0,0.0779554,0.07456043,0.07962326,0.03872246,0.03942823,0.04174247,0.15628398,0.15565843,0.15557471,0.11897987,0.12089783,0.12211471,0.12233338,0.11876077,0.11966198,0.11705157,0.12011024,0.11961014,0.11919914,0.12001537,0.12505704,0.0805409,0.07853703,0.07972052,0.07877736,0.07538601,0.07647341,0.07845047,0.07646528,0.07558283,0.07518276,0.07521566,0.07623144,0.08168163,0.08074879,0.08048459,0.19483963,0.18453167,0.15746309],"Consumer Staples":[0.20045082,0.1932787,0.18689723,0.15086821,0.15040235,0.15452387,0.11846946,0.11936767,0.11416804,0.080259,0.07516588,0.07655524,0.0388885,0.03830704,0.03725154,0.16085125,0.16927153,0.165052,0.04102093,0.04631267,0.0510013,0.18774251,0.1869947,0.18950717,0.18425599,0.1815168,0.18865071,0.19503052,0.20474085,0.21080959,0.16465808,0.15363425,0.14883131,0.04204186,0.0421299,0.0404659,0.08207069,0.08117489,0.08380246,0.20296149,0.19860967,0.19878551,0.0,0.0,0.0,0.0,0.0,0.0,0.03901931,0.03751797,0.03787437,0.03708519,0.03632698,0.03492327,0.03861654,0.03771987,0.03624273,0.15670641,0.15908984,0.15999042,0.07932728,0.07698363,0.07909807,0.0763867,0.07383112,0.07608657,0.04258013,0.04347785,0.04650374,0.11729746,0.1235243,0.13052052,0.13180506,0.13422773,0.13078982,0.03828829,0.03626417,0.03708405,0.03901458,0.03260998,0.03100791,0.03027835,0.03242664,0.02804696,0.07211168,0.06695305,0.06560301,0.1921071,0.19228364,0.18751663,0.07445034,0.07246674,0.07119184,0.04064215,0.04413212,0.04598389,0.04520349,0.04176313,0.03872114,0.03953082,0.03218827,0.03367626,0.03398069,0.02886273,0.02913038,0.0,0.0,0.0,0.07417539,0.07340496,0.0747348,0.07639301,0.0705927,0.06622749,0.06759985,0.06000404,0.06089035,0.06540673,0.06618882,0.06747575,0.08062738,0.07523209,0.08169155],"Energy":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.17475562,0.17449185,0.17731852,0.07735865,0.07607172,0.0767338,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.03977265,0.03963691,0.03963878,0.04496882,0.04957171,0.05157537,0.11003395,0.11943882,0.10988593,0.0,0.0,0.0,0.04166347,0.03955165,0.03670773,0.19550302,0.19602292,0.20168458,0.20947658,0.21852498,0.22651775,0.12431384,0.12598862,0.11899132,0.1122893,0.10341523,0.09770622,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.04233768,0.04333527,0.03971393,0.04129378,0.03589716,0.03598499,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.03823151,0.03691339,0.04034243,0.04449769,0.04623578,0.04380581,0.04771564,0.0585063,0.05852019,0.05852382,0.06355775,0.06544988,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.03909693,0.03753014,0.02429124],"Financials":[0.0,0.0,0.0,0.0,0.0,0.0,0.07802592,0.07233704,0.07064936,0.08121026,0.08467741,0.08749018,0.03947917,0.03917072,0.03956169,0.1632162,0.16045987,0.15567989,0.04146232,0.04422108,0.04507325,0.20175344,0.20321683,0.2034387,0.20045273,0.20182081,0.19937045,0.19513465,0.18851496,0.19257116,0.11936946,0.12172675,0.12207707,0.28503998,0.27424699,0.28340019,0.07936085,0.07919967,0.0801054,0.23980167,0.24790826,0.25693278,0.39765222,0.38186931,0.370495,0.0,0.0,0.0,0.07506021,0.07250219,0.07584327,0.0,0.0,0.0,0.07863766,0.07630679,0.07632763,0.16282323,0.16272381,0.1666503,0.11764785,0.11894859,0.11610311,0.1187412,0.11764757,0.12001993,0.04028883,0.03972934,0.03840582,0.03997846,0.03454999,0.03386462,0.03308939,0.03220117,0.03297504,0.11723069,0.11905631,0.1213957,0.15490188,0.1554153,0.1519501,0.15377822,0.14757601,0.14942786,0.23418008,0.23572642,0.22679353,0.08104848,0.08047344,0.08240935,0.03906029,0.03812895,0.03985565,0.08063463,0.0791868,0.07974732,0.08074692,0.08490761,0.08387908,0.08806022,0.08737836,0.09094372,0.08716314,0.09086432,0.09302542,0.16940935,0.16577514,0.16059782,0.11233114,0.11133234,0.1062604,0.12668854,0.13886454,0.140227,0.1350746,0.13029746,0.12215391,0.11999731,0.11624819,0.11439855,0.0422134,0.04142572,0.03759262],"Health Care":[0.25213766,0.24068975,0.24841682,0.20094182,0.20826863,0.20347386,0.1884398,0.19123526,0.19438631,0.11744787,0.11140727,0.11183342,0.19761981,0.19255413,0.19262244,0.16929304,0.16758326,0.16704865,0.19349549,0.19450931,0.18599397,0.03643079,0.03710443,0.03912104,0.03511619,0.03366529,0.03472661,0.03410578,0.03515978,0.03659312,0.11324691,0.11614941,0.11934722,0.08088461,0.08042297,0.07826322,0.11952628,0.1169086,0.1159604,0.04063916,0.03865004,0.03783,0.15573415,0.16114184,0.16111452,0.12020676,0.12435685,0.12263861,0.20491207,0.20807088,0.20580858,0.08056858,0.08331011,0.08278136,0.2296128,0.23428666,0.22931642,0.12650177,0.12345223,0.11170336,0.16213035,0.15954066,0.16304286,0.16948968,0.17600095,0.18166574,0.31999393,0.31819476,0.30771425,0.07295541,0.07191351,0.07052756,0.35710886,0.34264989,0.34132973,0.19720738,0.19856162,0.20117355,0.12238817,0.11943147,0.11605716,0.10483888,0.10731881,0.10098544,0.11771505,0.11708542,0.11803186,0.20701531,0.20961226,0.21388514,0.07742354,0.07869326,0.07909404,0.19587211,0.19883041,0.1934709,0.19297255,0.19590668,0.1914183,0.19589785,0.19591273,0.2005444,0.20379954,0.20825002,0.20976315,0.15633451,0.1631086,0.16339525,0.12780606,0.13147462,0.13256645,0.1907834,0.19816008,0.20156227,0.20435216,0.21822822,0.22239373,0.21076671,0.22207427,0.22042076,0.2786798,0.30083742,0.34427999],"Industrials":[0.11623887,0.13476686,0.13836036,0.28350331,0.27750064,0.27284406,0.21414733,0.20453316,0.20387939,0.07767718,0.07599029,0.07751992,0.19916987,0.19254968,0.19962475,0.15700364,0.15126013,0.15655217,0.11878736,0.12286752,0.12068568,0.25087704,0.2549734,0.25456942,0.25904987,0.2652477,0.26560488,0.2540141,0.25339699,0.2497773,0.27539143,0.28263865,0.27798115,0.15321536,0.15624457,0.15475982,0.20018319,0.2063909,0.20755741,0.07988624,0.08458811,0.08439129,0.16505176,0.16589527,0.16637353,0.2341228,0.22891991,0.23112009,0.0815077,0.07956462,0.08053889,0.15954417,0.15501992,0.14877411,0.20201179,0.19686369,0.19923755,0.20145692,0.20789216,0.21448007,0.0830554,0.07820996,0.07932977,0.0746834,0.06898271,0.06874882,0.12103871,0.12621632,0.12814617,0.3336901,0.33550782,0.33067168,0.043807,0.0436613,0.04299888,0.32040354,0.32631786,0.30840107,0.27810019,0.27912574,0.27405478,0.27823181,0.27302881,0.27127134,0.25507228,0.25899731,0.2534578,0.07864842,0.07591037,0.07733107,0.1533627,0.14860912,0.15303321,0.27603033,0.27319344,0.27349255,0.26593051,0.26118329,0.26470796,0.26527806,0.25219672,0.24868392,0.26126586,0.25515128,0.26041635,0.11526068,0.11511241,0.11274797,0.20324762,0.20551825,0.20552233,0.24514058,0.23788889,0.23940991,0.23701159,0.23854189,0.24058109,0.24711139,0.24939244,0.25431793,0.08100942,0.0818661,0.06667064],"Information Technology":[0.07621653,0.07292924,0.07261165,0.0805916,0.08607696,0.08737238,0.16130524,0.17658686,0.17743534,0.32297017,0.32815566,0.32141287,0.16602897,0.17273233,0.15911876,0.19297893,0.19313799,0.19482218,0.30933172,0.28521206,0.28353141,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.04213628,0.04248296,0.04462765,0.11569349,0.12143485,0.12440103,0.35674302,0.35675676,0.35132821,0.16114656,0.15521079,0.15771583,0.15264182,0.15029954,0.15578803,0.24101997,0.24545048,0.24991381,0.2080885,0.20914696,0.20103559,0.15926528,0.16072389,0.16563097,0.19980951,0.20147812,0.20963909,0.07846435,0.07904299,0.08001464,0.23340622,0.24658287,0.24408084,0.24561468,0.24558473,0.23911085,0.39824697,0.39192681,0.40485415,0.08174832,0.08715699,0.08968889,0.27541666,0.29667835,0.29533154,0.11766226,0.11943364,0.11535033,0.32964433,0.34164671,0.35357537,0.35922947,0.37175587,0.38212446,0.16473309,0.17080773,0.18048638,0.16128976,0.16392164,0.16104728,0.34062815,0.34270061,0.34345861,0.20723872,0.202723,0.20248043,0.20680149,0.21251282,0.2155973,0.20648695,0.21642152,0.20842739,0.20041244,0.19961732,0.1824303,0.31172424,0.31959668,0.32122469,0.16192576,0.1709001,0.16613548,0.12265839,0.11213802,0.11295154,0.11505574,0.10600893,0.10504195,0.10239168,0.09731314,0.09603518,0.2435753,0.24365999,0.25745538],"Materials":[0.07551008,0.0783853,0.07616802,0.16329465,0.16124402,0.16938369,0.07533864,0.07549307,0.07138687,0.08042243,0.08304368,0.0903922,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.08619073,0.07980099,0.07494274,0.08270988,0.08128779,0.07507096,0.07476045,0.07141537,0.0758291,0.12431452,0.12387824,0.12587616,0.0414711,0.0411922,0.04125363,0.03859759,0.03722079,0.03562932,0.03901346,0.04018688,0.03966237,0.04471976,0.04212394,0.04195261,0.03930431,0.0390883,0.03751383,0.0,0.0,0.0,0.1185766,0.11840204,0.11709982,0.04464328,0.04557718,0.04313083,0.0,0.0,0.0,0.16526794,0.17047677,0.16975275,0.17129844,0.1773927,0.17514886,0.07785143,0.08045492,0.07437586,0.0751652,0.07774361,0.07399957,0.0,0.0,0.0,0.05203301,0.04702689,0.0554696,0.03932927,0.03636512,0.03888414,0.03876779,0.03738116,0.03633817,0.07823241,0.07586962,0.07600415,0.04074865,0.03886982,0.03821038,0.03809348,0.0380241,0.03980977,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.08194309,0.07941561,0.08314576,0.03686035,0.03497181,0.03574537,0.03867354,0.03747197,0.03901054,0.03835775,0.03834997,0.03790218,0.04233271,0.04120467,0.04107071,0.0,0.0,0.0],"Real Estate":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.04420739,0.04335793,0.04651656,0.03662158,0.03540568,0.03447054,0.03487548,0.0305127,0.03180577,0.0,0.0,0.0,0.12246274,0.12162872,0.12275297,0.03977219,0.04235313,0.03860315,0.04237068,0.04412299,0.04236778,0.04151395,0.03872993,0.04220843,0.03997889,0.03728585,0.03959397,0.03565536,0.03368121,0.03472748,0.0,0.0,0.0,0.1263042,0.11889443,0.12580097,0.08072256,0.08732496,0.08641637,0.09021741,0.09429364,0.09436565,0.08939808,0.09024053,0.08948293,0.0,0.0,0.0],"Utilities":[0.20361523,0.19540856,0.19101417,0.0,0.0,0.0,0.0,0.0,0.0,0.15587849,0.15375782,0.14865793,0.0,0.0,0.0,0.03936289,0.04225951,0.04201317,0.08291221,0.09097482,0.09787857,0.1157656,0.11673509,0.11651338,0.1149172,0.11329804,0.1130077,0.11489663,0.11815152,0.11877636,0.08455666,0.07829989,0.07774349,0.0,0.0,0.0,0.0,0.0,0.0,0.12651747,0.11540742,0.11479629,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.08073445,0.07497237,0.07601449,0.0,0.0,0.0,0.0,0.0,0.0,0.08345123,0.07241761,0.07245022,0.07107838,0.06851915,0.06654138,0.0,0.0,0.0,0.0,0.0,0.0,0.04374837,0.04244723,0.0459008,0.03897565,0.03745842,0.03880981,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.07795707,0.07787188,0.07510472,0.08092533,0.08336567,0.07937901,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.07857212,0.07811747,0.0767608,0.0404895,0.04109357,0.03861206,0.03714814,0.03906018,0.0404397,0.04091375,0.03658915,0.03631361,0.0,0.0,0.0]}},{"model":"Residual Momentum","period":"Quarterly","size":50,"beta":1.0089697342872626,"alpha":0.03451086283529734,"se":0.014417498665408991,"sortino":1.1667070551731682,"calmar":0.4238642477531522,"turnover":[0.999000999000999,0.0,0.0,1.7985611510791373,0.0,0.0,1.5603323138058034,0.0,0.0,1.6789029549546903,0.0,0.0,1.6788583763041136,0.0,0.0,1.638951071314359,0.0,0.0,1.918235223594293,0.0,0.0,1.5197928315026763,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,1.739740375464964,0.0,0.0,1.7600646238093431,0.0,0.0,1.6450641011335418,0.0,0.0,1.720464139210827,0.0,0.0,1.878347054591959,0.0,0.0,1.7187624910064752,0.0,0.0,1.680179704367739,0.0,0.0,1.798561151079136,0.0,0.0,1.7202607775507535,0.0,0.0,1.7985611510791364,0.0,0.0,1.7204320527044965,0.0,0.0,0.0,0.0,0.0,1.7586634158039884,0.0,0.0,1.7586634158039889,0.0,0.0,1.7586634158039878,0.0,0.0,1.878347054591959,0.0,0.0,1.7586634158039889,0.0,0.0,0.0,0.0,0.0,1.6937119801144316,0.0,0.0,1.9182352235942937,0.0,0.0,1.878347054591959,0.0,0.0,1.798561151079137,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,1.5695937172558196,0.0,0.0,1.8783470545919592,0.0,0.0,1.8384556972143398,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,1.6943414735609363,0.0,0.0],"sectors":{"Communication Services":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0421536,0.03867629,0.03911396,0.0,0.0,0.0,0.02108545,0.02254745,0.02188721,0.02118907,0.02282392,0.02277659,0.0254835,0.02455603,0.02474948,0.0805322,0.07613531,0.07479456],"Consumer Discretionary":[0.08036798,0.08528898,0.08611365,0.1441697,0.14270433,0.13314391,0.14322096,0.14307232,0.14830119,0.10514486,0.11004706,0.10469609,0.13453857,0.13834407,0.13937428,0.10080443,0.10582101,0.11114424,0.19132484,0.19257187,0.19640082,0.08288672,0.08068224,0.08059456,0.08161186,0.08398452,0.08330825,0.08734086,0.08380061,0.07662672,0.14014986,0.14273065,0.14322265,0.16428423,0.16363101,0.15852073,0.0988212,0.09562609,0.10002272,0.06186816,0.05985212,0.05918447,0.04199406,0.04970669,0.05279065,0.20092542,0.20108449,0.19956471,0.15632454,0.16109122,0.15839435,0.21384943,0.21147684,0.21046664,0.10187189,0.10176283,0.1042702,0.20359761,0.2083642,0.21086963,0.19712553,0.19811456,0.20054194,0.19511727,0.19718076,0.20355767,0.08582687,0.08477025,0.08876121,0.22264718,0.21388917,0.21683501,0.07810167,0.07725861,0.07878383,0.07681661,0.07444586,0.07679364,0.06033625,0.05861646,0.06085126,0.06137558,0.05957603,0.05893465,0.03923155,0.03791176,0.04049899,0.07935855,0.07924644,0.08212285,0.11865646,0.11790657,0.11894575,0.13640511,0.14209121,0.14766197,0.14511521,0.14061775,0.14171242,0.1437528,0.14504702,0.14448415,0.14236405,0.14208257,0.14426817,0.15491369,0.15856723,0.15830939,0.07721592,0.07556561,0.07745857,0.11769998,0.11298814,0.11552568,0.11687726,0.11214287,0.11616586,0.12016804,0.12198042,0.12325372,0.15995536,0.15849141,0.14160204],"Consumer Staples":[0.10178701,0.09849749,0.09621628,0.07591563,0.07538557,0.07709784,0.05819445,0.05940486,0.05737772,0.09801255,0.09805296,0.09905865,0.05563354,0.05424165,0.05632956,0.13938166,0.14340518,0.13923865,0.06251358,0.06603366,0.07089922,0.14825144,0.14934573,0.15067763,0.14329701,0.14217445,0.14513533,0.14681261,0.15324131,0.15821088,0.11834272,0.11222176,0.10898052,0.0597094,0.05815128,0.05558195,0.06118868,0.06274811,0.06390282,0.15932985,0.15704995,0.15959635,0.0,0.0,0.0,0.01888256,0.02084816,0.02095822,0.03868224,0.03719573,0.03740668,0.01869262,0.01858322,0.01792974,0.01929542,0.01896047,0.01834299,0.07815062,0.07942416,0.07940945,0.09752834,0.09434678,0.09465657,0.09372038,0.09272805,0.09159378,0.06011787,0.06220474,0.06474413,0.07810159,0.08126798,0.08436919,0.06586858,0.06886836,0.06650356,0.03826835,0.03457412,0.03522695,0.05772242,0.05466943,0.05181413,0.05104853,0.04977285,0.04832097,0.07568491,0.07108878,0.07014827,0.11731821,0.11849411,0.11497786,0.09699609,0.09763334,0.09693708,0.02035617,0.02187568,0.02281156,0.02282087,0.0210305,0.01944421,0.01982179,0.016299,0.01703492,0.0174654,0.01479971,0.01493196,0.0674865,0.06498445,0.06723028,0.07404204,0.07214793,0.0737496,0.03781009,0.03572347,0.03330641,0.03408315,0.03085454,0.03103243,0.03311517,0.03367206,0.0339005,0.08103648,0.074527,0.08286388],"Energy":[0.02005984,0.02022413,0.01964581,0.0199261,0.0196264,0.0193737,0.05757687,0.05579033,0.05516501,0.01938371,0.01896871,0.02035193,0.11012671,0.11094521,0.11102669,0.07745179,0.07619552,0.07479822,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.04380868,0.0432798,0.04293871,0.02020939,0.01986105,0.01984988,0.02234245,0.02494548,0.02585179,0.05386868,0.05896177,0.05466879,0.0,0.0,0.0,0.04103488,0.03820895,0.03622855,0.09842996,0.09996773,0.10115713,0.12650008,0.13338169,0.13874567,0.06211556,0.06333011,0.06022329,0.09640262,0.09156946,0.08926607,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.02128362,0.02182507,0.01983563,0.03797996,0.03275876,0.03278467,0.02070351,0.02277304,0.02230344,0.0,0.0,0.0,0.0,0.0,0.0,0.03855022,0.03686608,0.0351439,0.0,0.0,0.0,0.02065006,0.01933091,0.02039756,0.01914877,0.01829746,0.02001296,0.02246455,0.02328278,0.02199753,0.02392588,0.02962552,0.02960206,0.03008008,0.03259,0.03354899,0.0,0.0,0.0,0.0,0.0,0.0,0.03700963,0.03258551,0.03449983,0.03385184,0.02876466,0.03089611,0.02693498,0.02756135,0.03135921,0.01974589,0.0191056,0.01226485],"Financials":[0.0552648,0.05630279,0.0563459,0.0793524,0.07785285,0.08161765,0.14102563,0.13243286,0.12982157,0.12118445,0.12128617,0.12406146,0.10067306,0.10239849,0.09980709,0.12253362,0.12307115,0.1219797,0.10039678,0.09983357,0.097906,0.20166565,0.20012101,0.1988602,0.19402248,0.19359365,0.19419941,0.19086869,0.18698908,0.18596073,0.13862771,0.14015925,0.14217431,0.20587725,0.20040431,0.20350139,0.08030966,0.0804848,0.08221316,0.13841664,0.14454071,0.14925317,0.3602507,0.34902478,0.34397283,0.06491143,0.06174712,0.06085433,0.15206583,0.14752131,0.15084373,0.0,0.0,0.0,0.11944057,0.11743329,0.11768303,0.18102633,0.17960092,0.18237298,0.09887634,0.10009366,0.09828521,0.09939018,0.0987621,0.09888429,0.16253963,0.16268233,0.16130009,0.05876458,0.05592395,0.05559119,0.09196436,0.08839002,0.08862209,0.13787419,0.13867611,0.13641512,0.11718572,0.11743735,0.11241613,0.11302543,0.11064016,0.11242154,0.23529563,0.23994576,0.23499009,0.12029055,0.11697966,0.11793782,0.08049019,0.08185021,0.08500998,0.04038695,0.0392518,0.03956083,0.04076488,0.04275661,0.04212073,0.0441557,0.04424532,0.0460033,0.04480012,0.04659177,0.04768396,0.10562474,0.10157756,0.09927268,0.15536817,0.15380555,0.14607566,0.14641903,0.15639748,0.15526829,0.15716842,0.15790575,0.15215879,0.15019207,0.14740584,0.14573932,0.05995117,0.05691078,0.05064153],"Health Care":[0.2299087,0.22249834,0.22544217,0.13856723,0.1408594,0.14146255,0.15100672,0.15284474,0.15601634,0.1405231,0.13378436,0.1344981,0.1797197,0.17645474,0.17590623,0.17122454,0.16985402,0.174165,0.1788091,0.1789007,0.1755931,0.09871251,0.09910224,0.09708993,0.10913502,0.10746361,0.11081484,0.11374585,0.11484925,0.11204269,0.09742086,0.09865438,0.10073786,0.13605625,0.1413652,0.13839249,0.14337561,0.14217704,0.14370278,0.10855988,0.11110712,0.11109507,0.18042628,0.18345052,0.18134195,0.07835831,0.08104655,0.08030429,0.14419481,0.14785491,0.14589883,0.09857873,0.10122083,0.09788263,0.27869492,0.28195429,0.27920437,0.10448846,0.10339101,0.0965515,0.14302832,0.14279522,0.14562615,0.14912161,0.15444858,0.16162735,0.22021489,0.22250083,0.21581563,0.07387499,0.07476947,0.07564861,0.28010975,0.27726896,0.27325517,0.14337653,0.14153138,0.14470323,0.08104562,0.07913799,0.07642087,0.06996394,0.07149641,0.06859499,0.11460019,0.1178981,0.11809496,0.23865785,0.23804211,0.24783943,0.09741996,0.09810538,0.09620577,0.17822879,0.1793416,0.17255329,0.17775746,0.17907765,0.17891211,0.18182117,0.18187744,0.18481117,0.19024557,0.19773211,0.20006399,0.11980335,0.12487174,0.12076401,0.10432578,0.10708506,0.10686908,0.13574986,0.14044147,0.14115303,0.13798612,0.14534542,0.14528881,0.14226755,0.14886618,0.14694097,0.23881131,0.25905651,0.29681295],"Industrials":[0.17845841,0.19138063,0.19456253,0.32494885,0.31745133,0.31462353,0.12444145,0.11941475,0.12050909,0.07918503,0.08023684,0.08179883,0.22001822,0.2159981,0.22283517,0.09717058,0.09366916,0.09776935,0.17181502,0.1707726,0.17094571,0.268289,0.27307233,0.27500218,0.27695736,0.27967496,0.27804821,0.27141142,0.27028641,0.26903645,0.17485565,0.18093902,0.17781539,0.22129741,0.22385826,0.22356982,0.260839,0.26243565,0.25918629,0.11840795,0.12174285,0.11945721,0.18358759,0.18205875,0.186836,0.23706655,0.23554485,0.23674138,0.20745813,0.20452081,0.20571477,0.18100738,0.17639627,0.17155448,0.19902638,0.19766049,0.19719368,0.16018137,0.16087035,0.1625888,0.11785382,0.11324434,0.11441317,0.11468543,0.10913809,0.10820021,0.15762508,0.15788206,0.15910028,0.24840072,0.2497208,0.24630022,0.14207896,0.14061816,0.14091092,0.25902854,0.26333728,0.256074,0.21999209,0.22312189,0.2201266,0.21886835,0.21859568,0.2155594,0.29129773,0.29581333,0.29340592,0.06025147,0.05885317,0.05944808,0.19591448,0.19241328,0.19688533,0.29771497,0.29485483,0.29854197,0.29232699,0.29032609,0.29051964,0.28589871,0.28025381,0.27494606,0.28066689,0.27369109,0.2791054,0.13677055,0.13961515,0.1337744,0.20299007,0.20711903,0.20950222,0.20565344,0.20424961,0.20398839,0.19928688,0.2018321,0.20328571,0.2056676,0.20714463,0.20574398,0.09560456,0.09564239,0.08403528],"Information Technology":[0.11075961,0.10869933,0.10791434,0.13495158,0.14530042,0.14816884,0.12028679,0.13184071,0.13265237,0.26091501,0.26434349,0.26331316,0.12305847,0.12835533,0.1202953,0.21157618,0.20803693,0.20111454,0.17067793,0.15605785,0.1553751,0.02099969,0.02063051,0.02006427,0.02069838,0.02051473,0.02082863,0.01988551,0.02002339,0.02068268,0.06111716,0.062552,0.06263613,0.15197212,0.15245747,0.15961837,0.27438611,0.27387625,0.26811541,0.15594358,0.15445017,0.15503576,0.17346106,0.17660622,0.17705724,0.29791585,0.30258198,0.30675178,0.20284449,0.20184829,0.2005845,0.15933433,0.16152719,0.16686586,0.17871946,0.17709549,0.18232864,0.07848858,0.07985489,0.0802604,0.13664649,0.14344372,0.14065215,0.14022757,0.13982811,0.13447729,0.2568223,0.25306407,0.25735127,0.16169401,0.16619398,0.16632366,0.21824694,0.23195897,0.23286526,0.15478264,0.1569217,0.1535078,0.36735389,0.37745906,0.38931652,0.39556319,0.40053714,0.40558129,0.12197176,0.12474688,0.13135719,0.12191788,0.12568688,0.1207941,0.23199989,0.22961447,0.22908747,0.20556166,0.2033158,0.20244365,0.20924668,0.21715343,0.21450025,0.20987439,0.21629362,0.2115812,0.20642188,0.20704044,0.19554096,0.31129966,0.31024876,0.31555182,0.14714518,0.15330149,0.14994709,0.18079208,0.17431612,0.17470373,0.1804497,0.17770069,0.17447373,0.17344722,0.16827349,0.1670937,0.16364039,0.16368501,0.16959662],"Materials":[0.03834329,0.03994623,0.03921194,0.08216851,0.0808197,0.08451197,0.14214572,0.14061157,0.13934199,0.04026469,0.04154486,0.04476304,0.07623173,0.07326241,0.07442568,0.04056455,0.03896945,0.03980082,0.04307339,0.04756423,0.03911277,0.06450531,0.06226423,0.06047034,0.06299763,0.06337977,0.05919003,0.05877585,0.05462244,0.05924074,0.10093211,0.10260348,0.1045008,0.04059395,0.04027141,0.04096537,0.05873731,0.05770657,0.05700502,0.07883508,0.07886311,0.07788461,0.06028031,0.05915303,0.05800132,0.060905,0.05893789,0.05859674,0.0,0.0,0.0,0.14030211,0.13957494,0.13815523,0.02230679,0.02291007,0.02182916,0.0575983,0.05787578,0.05908613,0.14587736,0.15268381,0.15027135,0.15293307,0.15455244,0.15018335,0.05685336,0.05689572,0.05292739,0.07716872,0.07913634,0.07520219,0.04126585,0.03771589,0.03914727,0.12744921,0.12701548,0.13150712,0.05977908,0.05452294,0.05493918,0.0561434,0.05853244,0.05796549,0.083368,0.0757293,0.07636068,0.04078787,0.04014622,0.0383038,0.01899744,0.0190383,0.02007972,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.04073958,0.03915008,0.04107923,0.05715607,0.05639264,0.05694084,0.03769132,0.03437648,0.03667686,0.03554431,0.03336632,0.03341085,0.03576627,0.03689457,0.03857262,0.05743417,0.05539707,0.05233642],"Real Estate":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.02216157,0.02184896,0.02369741,0.03658494,0.03503489,0.03411531,0.03401158,0.0308493,0.03262167,0.0,0.0,0.0,0.06176691,0.06181676,0.0622209,0.07837666,0.08188437,0.07706036,0.0612791,0.06054002,0.0583615,0.05525879,0.0521856,0.05557786,0.05415078,0.05140231,0.05496716,0.05223124,0.05037026,0.04998371,0.0,0.0,0.0,0.10374547,0.0985131,0.10386604,0.03995297,0.04419084,0.04345958,0.04548669,0.04848653,0.04809293,0.0452619,0.04590782,0.04495713,0.0214708,0.02109839,0.01636795],"Utilities":[0.18505035,0.17716208,0.17454736,0.0,0.0,0.0,0.06210139,0.06458786,0.06081473,0.13538659,0.13173556,0.12745875,0.0,0.0,0.0,0.03929265,0.04097758,0.03998948,0.08138937,0.08826552,0.09376728,0.11468968,0.11478171,0.11724088,0.11128026,0.10921432,0.10847531,0.1111592,0.11618752,0.1181991,0.12474526,0.11685967,0.11699363,0.0,0.0,0.0,0.0,0.0,0.0,0.12477018,0.11343221,0.11382456,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.06173533,0.05783903,0.05839975,0.01852901,0.01889294,0.01892463,0.04006611,0.03904921,0.03959505,0.06306381,0.05527791,0.05555346,0.05480449,0.05336187,0.05147607,0.0,0.0,0.0,0.05806458,0.05727324,0.05989431,0.04438394,0.04516225,0.04712724,0.01953885,0.01887608,0.01977129,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.15965072,0.16073465,0.15635517,0.06049876,0.06222317,0.05939097,0.04091849,0.04043159,0.03805229,0.03424457,0.03356957,0.03521524,0.03659878,0.03495597,0.03656999,0.03572478,0.03510205,0.03487284,0.02120833,0.02230874,0.02490424,0.0780113,0.07606958,0.07559089,0.04013615,0.04218343,0.03953099,0.03807655,0.04077721,0.04241818,0.04169572,0.03773762,0.03768937,0.02181767,0.01995053,0.01868393]}},{"model":"Momentum Pullback","period":"Monthly","size":10,"beta":1.134054291474597,"alpha":0.03362269995263683,"se":0.035058506271019176,"sortino":0.9937133766893221,"calmar":0.30588574167933424,"turnover":[0.9990009990009989,1.0328709774996594,1.4209250890520433,1.4281463089689157,1.2451770279740726,1.4310667908546424,1.8202841713448326,1.6060028753950493,0.0,1.425774410586907,0.0,1.2333567693149141,1.4500438836288683,1.7985611510791364,1.052902578022833,1.6196619623298996,1.4266866197895551,1.9980019980019978,1.6303592937875848,1.4358887317965958,1.605019340350868,0.0,0.0,1.3997642182693395,0.0,0.0,0.0,0.0,0.0,0.0,1.9980019980019976,0.0,1.7985611510791366,1.8067106734273728,1.600572590852587,1.9980019980019985,1.5990405756546073,0.0,1.4407442403635633,1.4195743075528988,1.8266220532836315,1.6297883515617302,1.7985611510791366,1.811284418624326,1.2331325145667271,1.8057132315923716,1.6388737768548758,1.6580063749521432,1.8014431702616305,1.998001998001998,1.618834516558156,1.825687862713674,1.0303769367042657,1.610984722292625,1.6299889515365453,1.8100461940929795,1.611533141065537,1.439283350513492,1.8357851143372594,1.8062587527637404,1.4221131036974926,1.427373492304237,0.0,0.0,1.7985611510791364,1.6338779196886715,1.998001998001998,1.2356933421883955,1.7985611510791366,1.811330683062322,1.4238580276510695,1.6114697123917525,1.6177675443058135,1.0307586098959807,1.7985611510791364,1.417459717760678,1.4135028486525236,1.6080191190450743,1.2207117314931022,1.61962181290056,1.6085369599178687,0.0,1.998001998001998,0.0,1.7985611510791364,1.8105650506019801,1.4510983541258224,1.4357526701183636,1.822346623849247,1.998001998001998,1.6369765961621112,1.8111344423077316,1.8146929385803818,1.7985611510791366,1.6240064825003278,0.0,0.0,1.8182963596801132,1.609720556751736,0.0,1.9980019980019978,1.7994781087278897,0.0,1.7985611510791366,0.0,1.8097747781945726,1.8155523761766121,1.8166733523141751,1.6158816923203034,1.805677585383363,1.4062494929168132,1.2301389810255094,0.0,0.0,0.0,0.0,0.0,0.0,1.9980019980019976,1.8186975260954348,1.8062631070889654,1.8210664357819089,1.9980019980019985],"sectors":{"Communication Services":[0.0,0.09720621,0.0,0.10582362,0.08506721,0.09434965,0.0,0.12672762,0.13926587,0.0,0.0,0.0,0.11536134,0.0,0.10827712,0.0,0.0,0.0,0.19863628,0.07365047,0.05210821,0.03312215,0.02656753,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.1045773,0.10685351,0.09615226,0.0,0.0,0.0,0.0,0.0,0.0,0.10024765,0.0,0.0,0.1026276,0.0969163,0.10744649,0.09944028,0.11007901,0.0,0.11059583,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09737157,0.11072608,0.0,0.0,0.0,0.19589652,0.19415392,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.18817261,0.10126647,0.0,0.0,0.10148123,0.19198706,0.18236178,0.18777428,0.0,0.0,0.0,0.0,0.0,0.0,0.09429725,0.0945879,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0],"Consumer Discretionary":[0.50556551,0.30613802,0.11291785,0.09916901,0.07891441,0.0,0.30815512,0.25933115,0.27899821,0.10947209,0.11951298,0.09892476,0.40344719,0.41293911,0.29697035,0.10568878,0.11054129,0.218754,0.21387274,0.09977165,0.5387566,0.54066288,0.53448373,0.09729677,0.10352236,0.11263448,0.10768842,0.10367321,0.0939775,0.08521295,0.58541752,0.58666465,0.09638822,0.09540139,0.10158938,0.10025784,0.31500263,0.29070657,0.29725233,0.19324621,0.0,0.0,0.0,0.22787567,0.0,0.17912653,0.38425851,0.11691154,0.09752447,0.09297423,0.0,0.19086532,0.10523062,0.210837,0.0,0.0,0.0,0.0,0.0,0.2114327,0.09501255,0.31251242,0.31726203,0.31483715,0.19391211,0.39952248,0.0,0.0,0.2124579,0.11444786,0.09562838,0.61028209,0.20211586,0.09831775,0.29200118,0.31258395,0.0,0.09725513,0.0,0.0,0.09968661,0.10228619,0.09287672,0.09326223,0.10564361,0.0,0.0,0.0,0.0,0.09980064,0.09556768,0.18625417,0.38427586,0.28800979,0.0,0.0,0.0,0.09431379,0.49834224,0.51343563,0.0,0.10430499,0.10637636,0.0,0.0,0.31016056,0.10040856,0.20118926,0.09824086,0.20327215,0.21416883,0.10317205,0.10039254,0.10580208,0.09553151,0.09389907,0.10165773,0.10514773,0.19731828,0.0,0.19490129,0.1073736,0.14993054],"Consumer Staples":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.20952018,0.0,0.09902043,0.0,0.0,0.0,0.0,0.11096076,0.0,0.0,0.0,0.0,0.10214828,0.10073877,0.10009193,0.10169495,0.1065918,0.11353589,0.11373305,0.0895136,0.07718027,0.0976695,0.0,0.0945081,0.09655484,0.08449676,0.11121345,0.0,0.0,0.09095439,0.0,0.0,0.0,0.0,0.09656306,0.0,0.0,0.08967221,0.0,0.0,0.0,0.10059446,0.0,0.09957981,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.08920376,0.30936912,0.10484344,0.10088332,0.09664458,0.0,0.19612264,0.0,0.0,0.0,0.09921153,0.29526691,0.18351224,0.10162673,0.10433912,0.10040936,0.0,0.0,0.07796623,0.08508054,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10345978,0.20576204,0.2005062,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.30661038,0.28603224,0.19731009,0.11014257,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09824442,0.09663763,0.0,0.19992809,0.0],"Energy":[0.0,0.0,0.0,0.0,0.0,0.10658019,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09954562,0.19286937,0.0,0.0,0.19548387,0.20069145,0.2145848,0.09003294,0.08023919,0.08082153,0.06994091,0.07041382,0.06936004,0.0770412,0.11032387,0.10987751,0.0,0.10000566,0.0,0.0,0.0,0.0,0.0,0.08812056,0.21308667,0.0,0.09610099,0.0,0.0,0.10694323,0.0,0.19574873,0.0,0.12064523,0.0,0.1071623,0.0,0.11268075,0.10840648,0.60346607,0.28346095,0.17570782,0.174493,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.11390045,0.0,0.0,0.0,0.0,0.0996448,0.18940358,0.39996459,0.20356014,0.07776577,0.10606457,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09677109,0.08900503,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0],"Financials":[0.20193127,0.19766911,0.19951524,0.0,0.0,0.10468724,0.0,0.08716402,0.08544224,0.18469999,0.19161118,0.0,0.09675165,0.09091921,0.08922084,0.09990731,0.0,0.0,0.18791916,0.09354495,0.0,0.0,0.0,0.10492657,0.10019196,0.09467932,0.09227427,0.08933267,0.08761847,0.08386071,0.0,0.0,0.0,0.0,0.0,0.40716105,0.10460352,0.10615473,0.10586571,0.0,0.19414501,0.10685804,0.30357352,0.28264302,0.38829234,0.20749654,0.0,0.09930386,0.08743692,0.28269822,0.20374608,0.09949577,0.10093033,0.0,0.0,0.0,0.0,0.0,0.0,0.09444652,0.0,0.09996953,0.10217862,0.09841073,0.0,0.0,0.20075972,0.0,0.09920503,0.0,0.0,0.0936973,0.2037186,0.20453454,0.0,0.09963934,0.41177624,0.0,0.10224892,0.0,0.0,0.0,0.10726594,0.10710044,0.0,0.41153484,0.18738899,0.70719092,0.0,0.10550057,0.0,0.0,0.2014265,0.0,0.20221007,0.20680668,0.19609453,0.09878698,0.09856618,0.10359201,0.19207536,0.2830993,0.28922827,0.0,0.0,0.0,0.0,0.19518341,0.0983048,0.09528624,0.0,0.10143196,0.11532638,0.12560819,0.11226063,0.1151337,0.10558038,0.10499077,0.18351088,0.19489973,0.08975727,0.10323263,0.10612365],"Health Care":[0.0,0.0,0.09265155,0.10030696,0.20038184,0.29044321,0.20449901,0.10277092,0.10181586,0.0,0.0,0.0,0.0,0.11293023,0.09786035,0.09843996,0.0,0.21018768,0.0933771,0.31115901,0.10678513,0.11700961,0.11793294,0.09527854,0.09870199,0.09277864,0.09552374,0.09897787,0.10134599,0.10750006,0.11237219,0.12005131,0.30921346,0.10525658,0.31395306,0.19286371,0.29125278,0.29199048,0.09979134,0.09725054,0.20717359,0.19892324,0.50229474,0.19820912,0.28876314,0.21020312,0.30632395,0.29705019,0.40543978,0.0,0.28790962,0.49808339,0.30511772,0.09986785,0.0,0.09570767,0.10066695,0.0,0.0942804,0.48868439,0.29612502,0.10315556,0.11162345,0.10221204,0.40773408,0.09534368,0.29918376,0.50631785,0.18671691,0.46071126,0.18615204,0.0,0.0,0.0,0.0,0.0,0.0,0.19986677,0.10872699,0.0,0.0,0.0,0.09341773,0.09249721,0.0,0.0,0.0,0.0,0.19528188,0.09678843,0.09594049,0.20787301,0.10206497,0.40011989,0.19110456,0.19142431,0.19397106,0.0,0.0,0.0,0.0,0.0,0.0,0.20271937,0.20269623,0.27992113,0.0,0.09519026,0.21204048,0.30238429,0.17967759,0.18425407,0.18541286,0.18887085,0.18968269,0.18908215,0.19965523,0.21176998,0.11964704,0.0,0.20944638,0.0,0.11910316],"Industrials":[0.0,0.0,0.20216707,0.40844592,0.31977085,0.19636129,0.0941832,0.09022076,0.08565012,0.11167386,0.10301168,0.08379712,0.197291,0.19067335,0.40767135,0.09710897,0.49819911,0.09600667,0.0897205,0.108564,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10747157,0.09607578,0.0,0.20464432,0.19993477,0.2010151,0.20760503,0.20178671,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10826903,0.39748898,0.09995012,0.10439322,0.2909441,0.27924277,0.58773565,0.10162286,0.0,0.10438913,0.21366993,0.09900736,0.29048015,0.20588587,0.2046896,0.20376845,0.0,0.09081763,0.0,0.09252354,0.0,0.32746931,0.0,0.19783969,0.20463144,0.20810953,0.0,0.0,0.0,0.0,0.19540572,0.20321147,0.09259357,0.09940862,0.41098015,0.40717875,0.49021932,0.0,0.09728938,0.08924893,0.19237198,0.20451298,0.09435001,0.08979129,0.0,0.0,0.20261669,0.20546827,0.21397495,0.1007459,0.19732955,0.18246616,0.38837242,0.09628737,0.1035301,0.2011347,0.17721509,0.20761934,0.10814627,0.0,0.0,0.0,0.0,0.09237018,0.08504699,0.0825515,0.07866525,0.08800006,0.09961825,0.08871848,0.0,0.19710818,0.21183992,0.0,0.1766297],"Information Technology":[0.20215684,0.29572805,0.29775119,0.28625449,0.21034302,0.0,0.19796054,0.33378554,0.3088277,0.39960475,0.40183256,0.50615079,0.18714881,0.0,0.0,0.59885498,0.18995284,0.09449931,0.0,0.1990002,0.10686619,0.10851391,0.106431,0.19788263,0.21110843,0.22504247,0.23473212,0.22693866,0.22434933,0.2214304,0.0,0.0,0.09904596,0.17271223,0.0,0.0,0.0,0.0,0.0,0.10040629,0.0,0.0,0.09803075,0.19640498,0.11685292,0.10275123,0.20197104,0.0,0.10157858,0.0,0.29779835,0.0,0.09718278,0.10530079,0.09498027,0.1992034,0.6158721,0.41863651,0.41519798,0.10642903,0.20947494,0.1898006,0.17692567,0.19119179,0.21449454,0.10494709,0.18688042,0.1998687,0.40497558,0.0,0.21043539,0.09818092,0.29225435,0.48903818,0.09968018,0.09835589,0.0,0.28705127,0.20268278,0.0,0.09870346,0.10855861,0.21749323,0.21488083,0.18867889,0.39906158,0.21804643,0.0,0.53458037,0.08555603,0.61287535,0.41829613,0.20089961,0.10905538,0.10921367,0.10915034,0.11898169,0.29068989,0.0,0.0,0.41955222,0.51630835,0.50086527,0.50184867,0.52550079,0.0,0.61683102,0.20182668,0.10510467,0.10358708,0.29166139,0.51877173,0.51382123,0.49716737,0.52385992,0.51388502,0.49348841,0.48937304,0.11227782,0.31061363,0.0895013,0.3966056,0.11104216],"Materials":[0.09034638,0.1032586,0.0,0.0,0.10552268,0.10293724,0.09186526,0.0,0.0,0.0,0.0,0.0,0.0,0.09351768,0.0,0.0,0.0,0.18768298,0.10551347,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10237282,0.10622626,0.0,0.09961424,0.10264211,0.0,0.0,0.0,0.09652252,0.10779222,0.0,0.10169651,0.0,0.09486721,0.0,0.0,0.0,0.09540725,0.0,0.0,0.0,0.0,0.0,0.09022563,0.1092978,0.0,0.0,0.08643693,0.10235869,0.0,0.0,0.0,0.0,0.0,0.09465552,0.0,0.20833266,0.10040659,0.0,0.0,0.20093548,0.0,0.09727975,0.0,0.0,0.0,0.0,0.0,0.10028385,0.09795342,0.20560841,0.2015923,0.0,0.0,0.11581338,0.0,0.09731062,0.0,0.0,0.0,0.0,0.09778541,0.11133306,0.0,0.0,0.0,0.0,0.10376312,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.08560912,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0934141,0.0,0.0,0.19286009,0.0],"Real Estate":[0.0,0.0,0.09499711,0.0,0.0,0.10464117,0.10333686,0.0,0.0,0.19454932,0.18403161,0.10160714,0.0,0.0,0.0,0.0,0.10176114,0.0,0.0,0.0,0.0,0.0,0.0,0.21246888,0.21341268,0.20083021,0.20691922,0.21279895,0.21295762,0.21341161,0.0,0.0,0.19533036,0.21268482,0.1950793,0.20316255,0.0,0.0,0.19955299,0.20557916,0.09285364,0.38996709,0.0,0.0,0.103464,0.0,0.0,0.09613814,0.0,0.10619334,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.21482961,0.0,0.0,0.10890734,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.3132106,0.0,0.30488028,0.0,0.0,0.28730319,0.29971436,0.28023016,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10133372,0.0,0.0,0.0,0.1048162,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10552788,0.0,0.0,0.0,0.0,0.10227077,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10552467,0.10175222,0.20455385,0.0,0.0],"Utilities":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.11430971,0.0,0.0,0.0,0.09996538,0.09208463,0.09312143,0.09122638,0.09127301,0.09685515,0.09781001,0.0,0.0,0.0977752,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10230747,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10184521,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.08867603,0.08732063,0.08957984,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09983125,0.3142001,0.18631261,0.19722211,0.20369359,0.20792412,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.11360416,0.0,0.0,0.0,0.0,0.10286794,0.10478862,0.08920349,0.10342434,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.20027696,0.09816015,0.10207884,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09006278,0.09898861,0.0,0.0,0.33717078]}},{"model":"Momentum Pullback","period":"Monthly","size":25,"beta":1.0797043918766847,"alpha":0.045457687039962176,"se":0.022212254329459873,"sortino":1.1598240321268962,"calmar":0.42901397719252304,"turnover":[0.9990009990009989,1.3028632022890594,1.4561809504229712,1.2244709074396074,1.6279436348922922,1.4661622605223912,1.5288916756528466,1.1445000429120034,0.0,1.3911784071293576,0.0,1.2958845789316686,1.325481848173626,1.314812735022962,1.232237184752045,1.6171901144561232,1.2337205080021048,1.4549524005130754,1.46978991208429,1.3787380623885936,1.5298462254925103,0.0,0.0,1.119865616126065,0.0,0.0,0.0,0.0,0.0,0.0,1.4423935606926515,0.0,1.6126886762394397,1.607212097156379,1.5345344179351867,1.6100748988493494,1.3747128615697035,0.0,1.309229099440227,1.2967440468932003,1.6368369385434465,1.4607532878428011,1.3720103058515678,1.376378991151819,1.2187311492705983,1.2276969373031021,1.5503369987791136,1.3947466962020383,1.3020746835329584,1.5337537778274901,1.7019454915177652,1.619195114747535,1.291090694488408,1.4567951179734187,1.5388961677069093,1.6158704982867413,1.3822132557412656,1.3078288608683286,1.549413789694165,1.609118076361179,1.0675295619207328,1.238093618735184,0.0,0.0,1.7594837530157892,1.5371918610720487,1.689265238042447,1.317299195160817,1.6824655028247926,1.2936173616865516,1.0611855284623215,1.4645212362667264,1.2212514936779308,1.145460992841581,1.4516124599433515,1.1496255473890074,1.4629819886736974,1.6049877140345326,1.4657324658037838,1.766405665073517,1.2260541250622552,0.0,1.8439478306026753,0.0,1.6837101934956267,1.5381728524210592,1.3239198841820903,1.3099530178860412,1.6207901801084035,1.682506454761062,1.3254438733196143,1.4698682636481648,1.6905858694690512,1.3745347131058088,1.3158835138184748,0.0,0.0,1.6222219674160212,1.532680849812945,0.0,1.8453223377598171,1.5354727356469426,0.0,1.7699730826543494,0.0,1.6926540592681367,1.4642093102653184,1.3740320739138059,1.606750928807474,1.2240532295537674,1.2165125427414196,1.218048785504412,0.0,0.0,0.0,0.0,0.0,0.0,1.918235223594293,1.5410276837141477,1.6877670931554045,1.8522256330338007,1.9980019980019978],"sectors":{"Communication Services":[0.0,0.0771954,0.0,0.04157613,0.03370673,0.03725422,0.0,0.05211942,0.06014857,0.0,0.0,0.03399394,0.04722083,0.0,0.0868724,0.03785408,0.04680414,0.03679155,0.15627249,0.06650432,0.06018088,0.04898657,0.05238411,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.04185781,0.04156307,0.11839709,0.03968375,0.0,0.0,0.0,0.04620148,0.04197278,0.03932536,0.04087594,0.16392834,0.04142253,0.07608313,0.08029668,0.03972467,0.08397816,0.0,0.08382925,0.07913324,0.08373002,0.0,0.0,0.08120325,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.03817415,0.0,0.0,0.07819095,0.03937627,0.04485341,0.04006333,0.11606374,0.07610481,0.0780926,0.11299578,0.0,0.03782935,0.07848455,0.0,0.0,0.0,0.04128427,0.04215953,0.0,0.0,0.08394032,0.0,0.0,0.07504387,0.17048212,0.0,0.04084058,0.08284278,0.07984304,0.07595759,0.07656414,0.03738968,0.0364916,0.03700807,0.04225477,0.0435947,0.03673971,0.03957145,0.04021018,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.04081053,0.0],"Consumer Discretionary":[0.32395434,0.24469777,0.16764738,0.08939106,0.16201995,0.06834183,0.2036796,0.18436385,0.19646604,0.04441547,0.05023653,0.08011287,0.313952,0.3288581,0.27864787,0.12441056,0.12654784,0.17408589,0.12779001,0.07851565,0.28899759,0.30184207,0.30001309,0.26557497,0.28162228,0.28873413,0.28661993,0.28097506,0.27535565,0.25588164,0.3090242,0.31005283,0.08065126,0.03710851,0.11792467,0.03957112,0.20850396,0.19502891,0.20048292,0.11776766,0.03670908,0.0367942,0.0,0.18023392,0.04329262,0.19084246,0.23042206,0.2514523,0.11679651,0.16389448,0.03788775,0.11720203,0.12231947,0.16196621,0.16362909,0.04071943,0.03985688,0.03718977,0.1201019,0.16460019,0.08053811,0.24739083,0.24746169,0.24055927,0.1567332,0.3672059,0.08301409,0.11865873,0.2504696,0.21063933,0.27021565,0.48493051,0.24890455,0.11947512,0.19322509,0.240013,0.07996314,0.11470329,0.11380483,0.0,0.03978842,0.04022218,0.07485367,0.07302407,0.08026319,0.0,0.0,0.03898118,0.04352567,0.03980083,0.11816742,0.27787394,0.27551691,0.11713384,0.11658165,0.11715112,0.11484348,0.15665747,0.3255197,0.32308319,0.0,0.08519728,0.08539721,0.03933317,0.03822804,0.20629198,0.20209454,0.1543814,0.11395769,0.15809439,0.21434269,0.12356791,0.12051981,0.12273694,0.11890673,0.11685424,0.12195928,0.12260943,0.12087081,0.03901394,0.24578343,0.12172595,0.12857307],"Consumer Staples":[0.0,0.0,0.0,0.0,0.03897627,0.0,0.0,0.03915461,0.0342079,0.0,0.0,0.08129107,0.0351984,0.03960823,0.0,0.0,0.0,0.03912856,0.04428246,0.12818454,0.04271285,0.04110428,0.04153305,0.12532008,0.12219694,0.11989289,0.11988728,0.12501776,0.13354963,0.13726099,0.11680069,0.10956946,0.11885253,0.12368784,0.07838712,0.03810957,0.03324248,0.04432256,0.04026573,0.04069899,0.15158605,0.0,0.0,0.0,0.0376975,0.03753735,0.03676508,0.0,0.03598427,0.03810992,0.0,0.03972041,0.03916961,0.0,0.03998269,0.0,0.0,0.0,0.0,0.0,0.04347651,0.0,0.0,0.0,0.07596459,0.24336581,0.08198648,0.08234474,0.11960068,0.11938568,0.16593391,0.04126584,0.04430436,0.15740834,0.15789051,0.19679662,0.19070168,0.12222956,0.04233093,0.12009025,0.0,0.0,0.03002268,0.03182954,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.04077327,0.12206367,0.12091015,0.0,0.0393882,0.03698464,0.0,0.0,0.08817742,0.08267551,0.16386932,0.14919203,0.11808835,0.12575967,0.03995621,0.0404159,0.04484684,0.04673319,0.04984551,0.05007513,0.05287827,0.0802252,0.07827309,0.04088692,0.0788047,0.0],"Energy":[0.0,0.0,0.03804982,0.0,0.0,0.04208349,0.0,0.0,0.0,0.0430086,0.04423812,0.0,0.0,0.0,0.0,0.11873607,0.15994031,0.19721949,0.17029674,0.0,0.11626614,0.12263887,0.1282845,0.07772743,0.07181809,0.07232362,0.06628765,0.06550572,0.06377411,0.06903793,0.08379236,0.08365605,0.0,0.03889945,0.04363693,0.04095426,0.04473269,0.04913697,0.0,0.06900236,0.12457405,0.07741149,0.11738701,0.03924697,0.0,0.04157248,0.0,0.07819824,0.07814306,0.09566389,0.04078617,0.04313055,0.04615936,0.16844516,0.1255561,0.31960585,0.26946871,0.17703025,0.06931381,0.0,0.0,0.0,0.0,0.0,0.0,0.03713032,0.0,0.0,0.0,0.0,0.0,0.0,0.03333958,0.0,0.0,0.0,0.0,0.0,0.0,0.09000373,0.0,0.0,0.04233366,0.04320412,0.07927359,0.26217833,0.24094438,0.08083573,0.06777085,0.04229891,0.0,0.0,0.0,0.03718648,0.03834625,0.04160328,0.04559466,0.04014321,0.12719109,0.13743341,0.0,0.04566385,0.04476841,0.03701775,0.03567162,0.11608264,0.03514699,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0],"Financials":[0.1156882,0.1176459,0.20301802,0.04226098,0.15337351,0.20428314,0.03926581,0.07662505,0.07169913,0.07493724,0.08054255,0.09301978,0.03960333,0.03636774,0.03615174,0.15813403,0.04030468,0.03741196,0.11347604,0.03682705,0.04052373,0.04394061,0.04310882,0.12464145,0.12088771,0.11709701,0.11566282,0.11592736,0.11707606,0.11606391,0.0,0.0,0.03919803,0.08218184,0.0,0.3649788,0.15507387,0.15072708,0.16297603,0.03926709,0.1199171,0.08177564,0.20405603,0.15247803,0.42836818,0.24333474,0.0,0.03967017,0.07441102,0.19225164,0.20348225,0.04004494,0.03930039,0.03775049,0.03889916,0.07927914,0.07947401,0.0,0.07651511,0.03791418,0.03818832,0.15691339,0.15945971,0.16123913,0.07749497,0.0,0.07816609,0.07733992,0.08098598,0.04267988,0.07899355,0.15517132,0.16497113,0.12662467,0.07544821,0.20629397,0.20327875,0.0,0.08201792,0.08295138,0.0,0.0,0.0782393,0.07266222,0.07572542,0.2421863,0.1501671,0.43650927,0.1511403,0.16686632,0.0,0.03735952,0.28755589,0.07952177,0.16318328,0.16502073,0.15851082,0.19629332,0.07832213,0.07938758,0.23691675,0.26873724,0.27363018,0.11363681,0.10860315,0.0,0.1199828,0.07958847,0.11307033,0.07756747,0.0,0.04129579,0.04811145,0.05281974,0.04652429,0.04712316,0.04173794,0.04140259,0.11405892,0.15846673,0.15451126,0.11983892,0.19982096],"Health Care":[0.08685953,0.08049235,0.1194506,0.15063326,0.20767198,0.16384159,0.27502823,0.20159699,0.21296348,0.04007776,0.03286907,0.03712859,0.08381376,0.16515765,0.07831112,0.1227939,0.04149595,0.08428294,0.11511574,0.33115245,0.29276859,0.27583701,0.26857209,0.12350602,0.119627,0.11721919,0.12025045,0.12284878,0.12235285,0.12890569,0.07931831,0.08144213,0.12376488,0.07805533,0.36551708,0.15146353,0.15569052,0.15832191,0.20228572,0.07901632,0.20654416,0.16110388,0.28545299,0.08072497,0.23746501,0.16444837,0.204881,0.19681152,0.25644014,0.04013804,0.27173763,0.28003696,0.19752691,0.12200986,0.03561597,0.12118961,0.08124019,0.12642812,0.07565943,0.39820818,0.27271626,0.24112365,0.25210492,0.25249544,0.37611836,0.08180619,0.31860088,0.28549187,0.2659188,0.22450429,0.15309118,0.0,0.0,0.0,0.0,0.08883265,0.03990587,0.11782684,0.12402914,0.12771892,0.0,0.0,0.23092669,0.22800332,0.0,0.04529085,0.0,0.0,0.11915951,0.16762731,0.15338679,0.20396771,0.18940451,0.20014283,0.1197714,0.11955905,0.12151344,0.0,0.03481362,0.0354651,0.11918261,0.03997851,0.03973174,0.12504873,0.1274674,0.10430775,0.04161876,0.1960461,0.17089081,0.19709865,0.22479776,0.22501794,0.23282587,0.23425573,0.23328335,0.23402893,0.2367173,0.23964203,0.09040504,0.04263885,0.08147458,0.0,0.08898635],"Industrials":[0.2061678,0.08304645,0.15842682,0.32757948,0.20499829,0.20114862,0.07919406,0.0371052,0.03699207,0.08650696,0.08599667,0.11638639,0.28633775,0.20072394,0.2878243,0.07670611,0.23248177,0.16231934,0.03580585,0.11694881,0.03843157,0.04244065,0.04437378,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.15567446,0.15678539,0.11853771,0.16864618,0.11370769,0.04180681,0.23904037,0.24107925,0.15815734,0.19918942,0.12312679,0.0,0.0,0.11458137,0.0,0.03914525,0.20334406,0.11542854,0.19687222,0.35606847,0.24410599,0.25040538,0.23260542,0.19056632,0.39280831,0.15821939,0.03606353,0.12501361,0.16281064,0.15628015,0.1982006,0.12218923,0.12047454,0.11832419,0.14677143,0.07654474,0.122862,0.12133258,0.0,0.13242593,0.08045033,0.08018864,0.11689296,0.20467024,0.04146103,0.04044833,0.0,0.04078836,0.15374867,0.11937622,0.15675763,0.1647277,0.19932763,0.1909132,0.31429359,0.08070316,0.19520135,0.27956096,0.27545021,0.16045104,0.11226282,0.15356362,0.0,0.03775165,0.16758489,0.1706122,0.17147143,0.07827054,0.15879098,0.14966062,0.31488269,0.15408777,0.16580268,0.12288098,0.1160264,0.11789692,0.12212295,0.11767381,0.0,0.0791912,0.07734415,0.07798793,0.07513978,0.07163901,0.07197139,0.07269874,0.07776554,0.07397526,0.15773425,0.11880357,0.15944013,0.08145302,0.06554598],"Information Technology":[0.15571482,0.23588162,0.15574923,0.23141912,0.15744135,0.16354652,0.19871485,0.16537507,0.1622307,0.20235393,0.20861332,0.36245901,0.15430969,0.1517098,0.10878074,0.32133955,0.27282855,0.15615174,0.19485212,0.16053405,0.08457541,0.08768785,0.08730311,0.11748521,0.12311842,0.1304684,0.13445957,0.13019188,0.12511403,0.12709544,0.09052697,0.09219893,0.03964385,0.10799116,0.04168919,0.0398172,0.12378724,0.1224518,0.0,0.08085643,0.03898359,0.0844143,0.15749169,0.19026185,0.12875351,0.12499256,0.20286741,0.16221587,0.08241081,0.0707222,0.11817097,0.07502517,0.19969958,0.16231746,0.15962407,0.16013221,0.41700227,0.28857216,0.4549392,0.1650857,0.15577822,0.16089521,0.15081653,0.15506084,0.08929078,0.08072277,0.11438631,0.23302693,0.16412974,0.06685225,0.12506614,0.11595521,0.19583995,0.31571681,0.07982033,0.11461965,0.08248156,0.11223244,0.16834924,0.0,0.07964943,0.08355707,0.22867198,0.24459946,0.36338189,0.32746728,0.12947938,0.12056945,0.34295346,0.30260598,0.44570085,0.28750591,0.16134982,0.28887581,0.23280703,0.22687405,0.23753993,0.28784226,0.07988272,0.08082733,0.24879062,0.28043819,0.27466648,0.48477868,0.4939678,0.32792017,0.36255245,0.28844091,0.12978846,0.29076589,0.15667407,0.45451368,0.44188943,0.4331253,0.44255455,0.43453488,0.42447183,0.42758867,0.16415372,0.24540623,0.11644793,0.40494766,0.21376465],"Materials":[0.11161531,0.04100093,0.03838713,0.0,0.04181193,0.04064506,0.03714233,0.0,0.0,0.0,0.0,0.0,0.03956426,0.07757454,0.04017609,0.04002571,0.03951166,0.07525881,0.04210855,0.03633133,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.08317138,0.08346106,0.08357467,0.03874719,0.04162627,0.04144326,0.03992887,0.03893151,0.07824194,0.12419508,0.07890592,0.08165513,0.19473634,0.07854456,0.04124052,0.04209372,0.0,0.07809317,0.03792804,0.0,0.0,0.03941371,0.03948924,0.03601278,0.0438846,0.03965113,0.03881558,0.03368681,0.04065991,0.0,0.0,0.0,0.0,0.0,0.03940364,0.03728868,0.11699262,0.08180524,0.0,0.12115542,0.08139583,0.0,0.07968373,0.0,0.0,0.0,0.0,0.08408489,0.16164671,0.03874764,0.08206553,0.0792725,0.03962744,0.03807299,0.08706232,0.04217408,0.20026748,0.0435434,0.0,0.0,0.0,0.0397293,0.04533229,0.0,0.03910205,0.03957527,0.03758976,0.04089282,0.03692448,0.03622456,0.0,0.0,0.0,0.0,0.0,0.0,0.03380599,0.0,0.0,0.0,0.0355844,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.03829505,0.03921644,0.0,0.15241922,0.04695077],"Real Estate":[0.0,0.12003958,0.119271,0.07657994,0.0,0.07885553,0.16697512,0.24365979,0.22529212,0.31424367,0.30438267,0.11751219,0.0,0.0,0.08323573,0.0,0.04008511,0.03734972,0.0,0.0,0.03554324,0.03552208,0.03442745,0.08451534,0.08565099,0.08024165,0.08382677,0.08651096,0.0859662,0.08749253,0.08169164,0.08283413,0.23522717,0.28311943,0.07911397,0.2021717,0.0,0.0,0.15759032,0.16337174,0.07768049,0.27123315,0.0,0.0,0.04176012,0.03994994,0.04142371,0.03840553,0.03703578,0.04315136,0.0,0.03588761,0.0,0.0,0.0,0.0,0.03807884,0.21207928,0.0,0.07791161,0.21110197,0.0,0.0,0.0,0.03822304,0.03776145,0.08399154,0.0,0.04070426,0.04298094,0.0,0.08242515,0.0,0.0,0.20655392,0.0,0.16247382,0.0,0.0,0.15227665,0.27770893,0.26345717,0.03471267,0.03553154,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.11988981,0.0,0.0,0.0,0.08097812,0.0,0.0,0.03797255,0.04291426,0.04227896,0.0,0.0,0.03932313,0.0,0.0,0.08387126,0.0,0.12487085,0.03766054,0.04109776,0.04057644,0.04002651,0.04491454,0.04727298,0.04190375,0.08173061,0.11718916,0.20145574,0.0,0.04886645],"Utilities":[0.0,0.0,0.0,0.04056004,0.0,0.0,0.0,0.0,0.0,0.19445636,0.19312108,0.07809617,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.04500178,0.0,0.0,0.0,0.08122951,0.07507858,0.07402311,0.07300552,0.07302249,0.07681145,0.07826187,0.0,0.0,0.11869208,0.0,0.0,0.0,0.0,0.0,0.0,0.04043343,0.0,0.16628686,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.12093173,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.07148769,0.06968261,0.07232113,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.1675083,0.0,0.24119517,0.37030527,0.07558801,0.2688352,0.36403006,0.36876338,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.04530572,0.0,0.0,0.0,0.03665503,0.04278043,0.04364671,0.03637233,0.04075931,0.0,0.0,0.0,0.0,0.0,0.03773243,0.03982541,0.0,0.0,0.0,0.23922941,0.07919404,0.0406264,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.15252641,0.16099199,0.0,0.0,0.20749177]}},{"model":"Momentum Pullback","period":"Monthly","size":50,"beta":1.0675087915933974,"alpha":0.04300363384390694,"se":0.01740037803370389,"sortino":1.1808626259703778,"calmar":0.42054886034627165,"turnover":[0.999000999000999,1.028323203198753,1.138550041762621,1.1071570246865567,1.3495029505141976,1.142039032113533,1.2457955429850556,0.9475770552198177,0.0,1.3769936999870236,0.0,1.1427850762755618,0.9960019173655219,0.9142321343389852,1.1125398595402824,1.4124484361918874,0.8807519246239122,1.3028985287334198,1.1495652487621595,0.9467716763254997,1.097434047384515,0.0,0.0,1.085552725355728,0.0,0.0,0.0,0.0,0.0,0.0,1.481960493072807,0.0,1.1315682880767712,1.0611686696550044,1.527960048459364,1.4150683890758022,1.1366194280825404,0.0,0.9018217125709903,0.977700692752977,0.9968407060657969,1.226739634816222,1.2608394148054785,1.0608037977055609,1.0193312792237028,1.0737270148079376,1.3823916051025955,1.1962436476340916,1.1805721833346843,1.2331358359002849,1.494127045692895,1.302686715332368,1.1776699331156963,1.223560292911322,1.3350516326120494,1.1889728756088735,1.3019054761467652,1.1498191466543828,1.4204901824250902,1.3770490046563546,0.9485000793456745,1.3093821085827884,0.0,0.0,1.4407993120951414,1.1078349369781069,1.1001249764566956,0.964805756075292,1.4045557177390073,0.9332120806360034,0.7042846395932902,1.0309161482512763,0.9893780955636223,1.0504607730214044,0.9789044922795263,0.8707153078503562,1.1798814887382365,1.0588148798110535,1.3480567850616656,1.4189743932818701,1.2549168213006185,0.0,1.3727245542753495,0.0,1.4056954602715412,1.0723783504653248,1.1915317252109277,1.1066132793434302,1.183525687195527,1.0692512012037634,1.3274679060144943,0.9941173938554833,1.3830451413231224,1.134195354685585,1.3107201012378193,0.0,0.0,1.6120198368414258,1.1766905607242504,0.0,1.4494004622290673,1.1934148658706982,0.0,1.3802334008540458,0.0,1.2573995411142782,1.297638478324292,1.0510609005960034,1.4063967339390722,0.9485544106727644,1.1345636805190737,1.2570799263635004,0.0,0.0,0.0,0.0,0.0,0.0,1.5602417482128277,1.1467857218998239,1.174391205828606,1.414497012508372,1.443444507042218],"sectors":{"Communication Services":[0.036462,0.05842333,0.06126408,0.02093622,0.03649003,0.03860592,0.0,0.02633242,0.03064325,0.02141007,0.02520396,0.01693385,0.04328129,0.01927552,0.04387764,0.06097274,0.02307479,0.05789876,0.07895836,0.05263238,0.03043085,0.024476,0.02583642,0.02113779,0.01946901,0.01882733,0.0181902,0.01897793,0.02035008,0.02121853,0.0,0.0,0.02082094,0.02082556,0.07984677,0.03893112,0.0,0.0,0.01967739,0.04294547,0.05881325,0.04215634,0.03945049,0.08223237,0.04102354,0.03807665,0.04004062,0.03943176,0.04249052,0.01995643,0.07733936,0.07863649,0.06258262,0.0,0.01911743,0.05765948,0.0610273,0.0171594,0.01919741,0.01929783,0.0179666,0.0,0.0,0.0,0.0,0.03981966,0.0238768,0.01763598,0.05940032,0.04146711,0.02277935,0.05893222,0.07997734,0.07772527,0.05843604,0.07585537,0.0,0.0400185,0.05896595,0.01975545,0.0,0.0,0.02104884,0.02156107,0.0,0.0,0.06221431,0.0418613,0.06214449,0.05553632,0.14586103,0.02387083,0.02035646,0.04162062,0.0399155,0.03842696,0.03935336,0.01857825,0.01805332,0.01854453,0.02087331,0.02205335,0.01861778,0.04175175,0.04297434,0.0576409,0.0,0.04148731,0.02043174,0.0,0.03823688,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.02010597,0.02094822,0.03856026,0.0211098],"Consumer Discretionary":[0.20275862,0.18560327,0.14739234,0.17110079,0.08113264,0.0741319,0.14078199,0.13265216,0.14072017,0.10561044,0.1118649,0.15956145,0.23387213,0.20090243,0.28068329,0.22705665,0.18629946,0.12835723,0.12956694,0.20153257,0.22309293,0.22910461,0.22479424,0.21491173,0.22114084,0.22353972,0.22331678,0.22231102,0.21740504,0.20191589,0.21279883,0.21394818,0.05850583,0.06088971,0.13638352,0.09716368,0.22237901,0.21429551,0.13855665,0.09743359,0.0579934,0.09799822,0.0815064,0.11186639,0.08110819,0.15189939,0.1334029,0.18612205,0.15631092,0.14655736,0.06133825,0.13786318,0.1387061,0.15916944,0.10210895,0.08143927,0.062655,0.03984305,0.10218581,0.14237427,0.05891249,0.18585441,0.1901155,0.18593108,0.09855411,0.2047083,0.14567013,0.20335799,0.20311271,0.22707845,0.31227264,0.28605405,0.18088245,0.13780084,0.17556513,0.16113862,0.11863371,0.09612975,0.09837658,0.06057143,0.06085935,0.06028525,0.07924006,0.07580991,0.0989107,0.03701636,0.02077138,0.03962839,0.0852536,0.04095798,0.13470087,0.17875217,0.19625103,0.11923746,0.0760266,0.07862812,0.07830642,0.09647721,0.18026479,0.18116896,0.0641287,0.11790958,0.11674299,0.10436889,0.10089551,0.14353495,0.12000959,0.19769481,0.09425476,0.12097694,0.21148187,0.10177852,0.09852258,0.09982365,0.09892801,0.09684802,0.09912243,0.10042574,0.08150294,0.07886306,0.1816894,0.13821213,0.10025661],"Consumer Staples":[0.06149268,0.0,0.01896029,0.0,0.05926377,0.0202156,0.07886042,0.04127172,0.03725119,0.07941838,0.07785869,0.08017517,0.03560963,0.06243603,0.02112484,0.02023361,0.020056,0.03824077,0.06290164,0.08435686,0.10598908,0.10122317,0.10438162,0.12105196,0.11756528,0.11508168,0.1171441,0.11842922,0.12519898,0.13070346,0.11883471,0.11302652,0.09892794,0.06197493,0.10034536,0.0191077,0.01674669,0.02244758,0.02005454,0.04002777,0.09537904,0.0821542,0.01957361,0.02115022,0.09577712,0.07992731,0.01833322,0.05960479,0.018207,0.01900756,0.0,0.0390782,0.01983354,0.02026074,0.07984853,0.0,0.0,0.0,0.02108437,0.0,0.0214407,0.03987389,0.04162591,0.0409885,0.11680904,0.14153009,0.10464416,0.08276916,0.07963327,0.0979078,0.14663185,0.08345401,0.06378618,0.14263904,0.15575999,0.13666239,0.15723684,0.14201499,0.02135639,0.1545219,0.07799937,0.0776757,0.03342352,0.03437128,0.0,0.01960714,0.0,0.01991771,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0389171,0.10113703,0.1012757,0.0,0.0199254,0.01874189,0.02045921,0.02009966,0.04345562,0.11941621,0.10169573,0.1312381,0.09678127,0.10164314,0.03814399,0.03882157,0.04047365,0.04169511,0.04327108,0.04312284,0.04289042,0.07909984,0.05876648,0.04030672,0.06051093,0.0],"Energy":[0.02015392,0.0,0.05658283,0.04244755,0.01932458,0.02119851,0.03949507,0.01811217,0.0174605,0.0212909,0.02167531,0.0,0.0,0.0,0.0,0.0986219,0.11819932,0.13794862,0.08604426,0.0,0.05879072,0.06127617,0.06327133,0.03855877,0.03538671,0.03593423,0.03287201,0.03239281,0.03146951,0.03411646,0.04151054,0.04162979,0.04030464,0.01949092,0.04120681,0.02053399,0.04398953,0.04614428,0.0213377,0.03480777,0.06175183,0.05597214,0.09906435,0.06091878,0.01935788,0.03944511,0.03791349,0.03916739,0.03953813,0.04771297,0.04107584,0.06549723,0.04366137,0.10755704,0.10025371,0.15973929,0.13490001,0.12567352,0.03495224,0.0,0.0,0.0,0.0,0.0,0.0,0.01865546,0.0,0.0,0.02065364,0.02009167,0.02115033,0.0,0.03705513,0.01800612,0.0,0.0,0.0,0.0,0.01857506,0.066647,0.0,0.0,0.02158387,0.02209529,0.13491446,0.15072944,0.17888646,0.09863477,0.05206581,0.04065116,0.0,0.0,0.02026494,0.01868267,0.01917023,0.02104711,0.0234353,0.01994643,0.06292467,0.06886708,0.02224909,0.02310007,0.0226863,0.07367977,0.07514345,0.09733413,0.05383804,0.0,0.0,0.0,0.0,0.01972049,0.02052852,0.01996475,0.01996474,0.01962383,0.02011401,0.01949273,0.0,0.01899671,0.01616807,0.0,0.0],"Financials":[0.09717036,0.13621715,0.16348068,0.09816869,0.11377583,0.14401434,0.10014447,0.13277329,0.12909175,0.07676491,0.07976025,0.12702365,0.06125705,0.05868405,0.07580933,0.0787685,0.08019886,0.09534454,0.07692161,0.03872161,0.06182231,0.06320052,0.0629328,0.11997536,0.11818557,0.11954733,0.12002369,0.11816724,0.11566832,0.1166867,0.05783127,0.05851106,0.10323648,0.12137001,0.0,0.28453136,0.14024341,0.13551945,0.16332916,0.11828421,0.14274819,0.08012663,0.26118764,0.2144687,0.27260509,0.20312464,0.1417259,0.11928445,0.13234019,0.21409671,0.24531644,0.09979385,0.11752991,0.01889809,0.05844314,0.09875681,0.08059249,0.04264872,0.13611704,0.03846338,0.08049365,0.09920804,0.1004402,0.10106417,0.09866753,0.11710782,0.05836559,0.07734412,0.10185273,0.09949907,0.09848653,0.21500195,0.14751926,0.16147275,0.09700816,0.14219177,0.14299882,0.04046515,0.06140443,0.04197826,0.0582846,0.0567076,0.08166629,0.07875569,0.11656969,0.22371471,0.17101353,0.29700183,0.21128471,0.20992507,0.03996452,0.0970149,0.26537849,0.1347022,0.16228568,0.16355406,0.16078748,0.15750816,0.11818752,0.1189931,0.15476192,0.25483465,0.25782982,0.11633214,0.11459673,0.04124397,0.07876402,0.0815714,0.05608441,0.05819701,0.05903101,0.04159177,0.04593257,0.04800242,0.04545204,0.04514699,0.04173249,0.04155079,0.11702869,0.07996787,0.1614441,0.07933797,0.19642988],"Health Care":[0.14914689,0.15893435,0.13737509,0.11228131,0.23025719,0.12275772,0.17577119,0.19911902,0.20549318,0.06054252,0.05569277,0.05805367,0.08250899,0.14194335,0.03955349,0.06116515,0.04058809,0.1636509,0.15471493,0.22235479,0.24696065,0.23809311,0.23625575,0.09922524,0.10735744,0.10836944,0.11252569,0.11536361,0.11641149,0.11245338,0.12078905,0.12121528,0.1430923,0.09143049,0.22478882,0.11486757,0.16074781,0.16105904,0.16055741,0.16326032,0.20600733,0.16110552,0.24388311,0.16220275,0.19834244,0.16204448,0.16458686,0.15513504,0.29627068,0.11750793,0.25021041,0.19623838,0.18274167,0.10005177,0.11757438,0.1009161,0.15997143,0.14402838,0.19574569,0.27808429,0.3376278,0.22241507,0.22980297,0.23078683,0.24990773,0.26358104,0.31562672,0.28180618,0.21356865,0.14977533,0.13541201,0.05928554,0.05359322,0.01885299,0.0,0.10827891,0.0199605,0.1191587,0.14214214,0.10549253,0.10101868,0.09947143,0.19112651,0.19161987,0.02013645,0.08179736,0.04339543,0.01934058,0.06024954,0.103715,0.09717384,0.14373717,0.15377238,0.18036271,0.20249297,0.19877104,0.20216443,0.040931,0.09754532,0.10025696,0.1027012,0.10133512,0.10235577,0.10145559,0.10400381,0.15467917,0.16595336,0.17580161,0.16458389,0.1777258,0.18856968,0.19039864,0.19468815,0.19777814,0.19463377,0.18970219,0.18764066,0.18716685,0.04571529,0.06052746,0.06325481,0.08462752,0.11248883],"Industrials":[0.18325081,0.14393212,0.11853624,0.26370536,0.21899141,0.25729577,0.14192727,0.09750597,0.10070073,0.12488886,0.12598246,0.14060938,0.24727014,0.21960139,0.28471275,0.09686853,0.17428242,0.16306463,0.07309005,0.14195667,0.10006566,0.1032474,0.10709133,0.04022944,0.04076926,0.04102528,0.03896223,0.04083903,0.04229248,0.04461811,0.1601781,0.1623378,0.13743582,0.14560991,0.17792241,0.14017773,0.17702618,0.17919014,0.19923886,0.19868309,0.1807358,0.01922571,0.0195779,0.15208177,0.10486224,0.13667879,0.26298667,0.09767092,0.1577017,0.33708597,0.17978895,0.24911259,0.19426292,0.25291101,0.26181492,0.20239937,0.05848168,0.10204969,0.10305996,0.18065568,0.13781012,0.08019744,0.07923577,0.07634903,0.1731578,0.05793156,0.08036088,0.1227328,0.11827243,0.17095574,0.0808384,0.13770209,0.23959334,0.12303472,0.02086942,0.08058296,0.04007899,0.09603633,0.17870241,0.12066049,0.09934523,0.10400761,0.22409434,0.21737039,0.28013446,0.19781409,0.21662983,0.22097912,0.27545235,0.22030819,0.13421565,0.19552185,0.0834239,0.03759529,0.26207605,0.26386668,0.26063811,0.17970692,0.15765052,0.15156612,0.23272194,0.15799135,0.16594028,0.11789855,0.1156283,0.058102,0.14317816,0.05827717,0.0,0.06031154,0.03798612,0.12188799,0.11656428,0.11536352,0.11358694,0.11540041,0.12000106,0.12141998,0.11999152,0.15905469,0.23995129,0.12143458,0.14624096],"Information Technology":[0.13409953,0.21896997,0.15716143,0.13422435,0.09896153,0.15812815,0.15892951,0.10460689,0.10464788,0.14225399,0.14603039,0.20141198,0.19681071,0.22032758,0.15126832,0.27669944,0.29866469,0.11812889,0.16934152,0.13782639,0.08349743,0.08365445,0.08275012,0.11729046,0.12137619,0.12808356,0.12858311,0.12388026,0.11705094,0.1186463,0.14395022,0.14453563,0.07984377,0.17329762,0.05865748,0.10329155,0.12280294,0.12373527,0.07948445,0.07839462,0.05876498,0.09986889,0.07928035,0.1153502,0.08595009,0.12656517,0.14088147,0.20538053,0.09897765,0.05664832,0.14493075,0.07611006,0.20111351,0.18382785,0.17861497,0.22150829,0.32495478,0.22111835,0.32846103,0.12306065,0.17766059,0.20729025,0.19331848,0.19751251,0.1460109,0.06111668,0.17182163,0.13547964,0.16316994,0.11235924,0.08227918,0.07820233,0.1353867,0.22060651,0.12009484,0.15447651,0.09863401,0.05600727,0.20674598,0.04134163,0.0798707,0.08099677,0.19530809,0.2041071,0.26572044,0.24990914,0.18824236,0.17918954,0.25354951,0.26686446,0.40790818,0.34117352,0.21772635,0.32926651,0.17896572,0.17625648,0.18328253,0.24693742,0.1647547,0.15910187,0.32515041,0.26012763,0.25419458,0.34569822,0.34777773,0.34129514,0.27952575,0.28106313,0.13134501,0.28656233,0.13759848,0.28994121,0.27943663,0.28242839,0.28980416,0.27987623,0.27043988,0.27389427,0.18517139,0.16566834,0.13421727,0.34162662,0.22865136],"Materials":[0.07507084,0.03792142,0.03951809,0.07714514,0.04029413,0.04075161,0.01854614,0.06177377,0.06120981,0.03784585,0.03786893,0.02150584,0.01987636,0.03822906,0.06092952,0.03822315,0.03887411,0.0585658,0.0644603,0.0982442,0.01439429,0.01703529,0.01491775,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.04120291,0.04153276,0.04157177,0.06149301,0.04292409,0.02077917,0.0782311,0.08011027,0.09898566,0.12335503,0.09929965,0.04039833,0.13720266,0.07972881,0.04092069,0.04224505,0.03947258,0.07896678,0.03942416,0.01990473,0.0,0.03995059,0.03956836,0.03776906,0.04214399,0.03887384,0.03967177,0.05734794,0.03943382,0.0,0.0,0.02022733,0.0196055,0.01919041,0.01993399,0.03787947,0.05799686,0.06005772,0.01982037,0.05969004,0.06141321,0.0192783,0.04044317,0.02187788,0.0,0.04142238,0.01976373,0.06120507,0.10136453,0.0397862,0.08162893,0.08115955,0.03746159,0.03601345,0.08361379,0.03941175,0.1188467,0.06329189,0.0,0.03956137,0.02073137,0.01992956,0.0225953,0.0,0.03768027,0.03736867,0.03333728,0.06028782,0.07696418,0.07717163,0.0,0.0,0.0,0.02172441,0.02284496,0.02091282,0.03931487,0.02091875,0.02013276,0.02036403,0.01747661,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.06099517,0.03961643,0.03948834,0.11480586,0.02332199],"Real Estate":[0.04039435,0.05999839,0.09972892,0.05956604,0.06077774,0.10091626,0.14554393,0.1643279,0.15355006,0.19478728,0.18571576,0.07805782,0.05951134,0.0386006,0.04204082,0.04139033,0.01976226,0.03879985,0.0844798,0.0,0.07495607,0.07868927,0.07776864,0.10535328,0.10616093,0.09972994,0.10057535,0.10238407,0.10233876,0.10579779,0.10290437,0.10326299,0.17651778,0.2027196,0.09962571,0.14118764,0.01825233,0.01771314,0.09877818,0.08241176,0.03850652,0.19746232,0.01927348,0.0,0.02091995,0.01999339,0.02065628,0.01923629,0.01873903,0.02152202,0.0,0.01771942,0.0,0.03911473,0.04007997,0.03870754,0.07774553,0.18833342,0.01976262,0.1368183,0.16808805,0.03784723,0.04034077,0.04042646,0.09695891,0.05766991,0.04163721,0.01881641,0.02051594,0.02117556,0.01941771,0.04158182,0.02176321,0.07798389,0.14399051,0.07942436,0.1624224,0.0619907,0.05527654,0.11715338,0.17847437,0.17190315,0.09458276,0.09759664,0.0,0.0,0.0,0.02015487,0.0,0.0,0.01944453,0.0,0.0,0.0807202,0.0,0.0,0.0,0.07999085,0.0,0.0,0.05664139,0.04272284,0.0428906,0.03762955,0.03588197,0.01937924,0.0,0.0196942,0.12480997,0.01960445,0.18802332,0.05694477,0.06216323,0.05905645,0.05928171,0.06421789,0.06597029,0.06413512,0.13705977,0.15642298,0.10253178,0.02088413,0.06843262],"Utilities":[0.0,0.0,0.0,0.02042455,0.04073113,0.02198423,0.0,0.02152468,0.0192315,0.1351868,0.13234657,0.11666718,0.02000237,0.0,0.0,0.0,0.0,0.0,0.0195206,0.02237454,0.0,0.0,0.0,0.12226595,0.11258875,0.10986148,0.10780685,0.10725481,0.1118144,0.11384336,0.0,0.0,0.09974273,0.04089823,0.03829902,0.01942848,0.01958098,0.01978534,0.0,0.02039636,0.0,0.12353171,0.0,0.0,0.03913279,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.08044027,0.0,0.0,0.0,0.06179754,0.0,0.0812456,0.0,0.10708633,0.10551491,0.10775101,0.0,0.0,0.0,0.0,0.0,0.0,0.01931879,0.02050768,0.0,0.0,0.22827591,0.01996674,0.240271,0.28697354,0.05708997,0.23209171,0.26251877,0.26779295,0.02046413,0.02069931,0.0,0.0,0.0,0.0,0.0,0.02248044,0.0,0.0,0.02023116,0.05781234,0.02138699,0.02208088,0.01869509,0.06071885,0.02251795,0.02305406,0.02077205,0.0,0.0,0.01900193,0.02015354,0.02242205,0.0,0.02179588,0.25711938,0.15947662,0.01995289,0.13959261,0.14334248,0.13710903,0.13665353,0.14591336,0.15185634,0.14902411,0.17343539,0.16201003,0.0,0.0,0.10306797]}},{"model":"Momentum Pullback","period":"Quarterly","size":10,"beta":1.179256171520544,"alpha":-0.03719137236984816,"se":0.034847636182315046,"sortino":0.5712589820419629,"calmar":0.15354674482099667,"turnover":[0.9990009990009989,0.0,0.0,1.7985611510791366,0.0,0.0,1.998001998001998,0.0,0.0,1.9980019980019978,0.0,0.0,1.2454314850108064,0.0,0.0,1.6280099865454976,0.0,0.0,1.9980019980019987,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,1.9980019980019978,0.0,0.0,1.5990405756546073,0.0,0.0,1.7985611510791364,0.0,0.0,1.606449626207927,0.0,0.0,1.9980019980019976,0.0,0.0,1.7985611510791366,0.0,0.0,1.7985611510791364,0.0,0.0,1.609231942093721,0.0,0.0,1.6228128491374698,0.0,0.0,1.411931757166069,0.0,0.0,1.7985611510791362,0.0,0.0,0.0,0.0,0.0,1.998001998001998,0.0,0.0,1.7985611510791368,0.0,0.0,1.4057504757799513,0.0,0.0,1.821726991558607,0.0,0.0,1.6006844864730436,0.0,0.0,0.0,0.0,0.0,1.7985611510791368,0.0,0.0,1.9980019980019985,0.0,0.0,1.9980019980019983,0.0,0.0,1.7985611510791368,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,1.7985611510791368,0.0,0.0,1.998001998001998,0.0,0.0,1.9980019980019987,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,1.998001998001998,0.0,0.0],"sectors":{"Communication Services":[0.0,0.0,0.0,0.10582362,0.09346091,0.08871533,0.0,0.0,0.0,0.0,0.0,0.0,0.11536134,0.1107541,0.12242967,0.0,0.0,0.0,0.19863628,0.17282075,0.12545005,0.09411234,0.08458062,0.08944875,0.10101023,0.10028261,0.08932172,0.0682867,0.06574182,0.06544914,0.0,0.0,0.0,0.10685351,0.0982723,0.10215029,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0969163,0.08510434,0.08757597,0.11007901,0.11508366,0.09574299,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09737157,0.10730723,0.10226508,0.0,0.0,0.0,0.19415392,0.20680251,0.19510782,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10126647,0.12043529,0.12238067,0.10148123,0.09892078,0.10107692,0.10490116,0.09675623,0.08681549,0.08753026,0.09300814,0.09682965,0.09053828,0.09996164,0.10031176,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0],"Consumer Discretionary":[0.50556551,0.50348611,0.52495927,0.09916901,0.08196581,0.08409257,0.30815512,0.30649025,0.3115119,0.10947209,0.11951298,0.12423593,0.40344719,0.42622053,0.43290493,0.10568878,0.09830396,0.1025404,0.21387274,0.23671048,0.22376505,0.22325491,0.21039605,0.19957526,0.19409014,0.2051042,0.21429561,0.22994489,0.21167523,0.21972973,0.58541752,0.58666465,0.58289786,0.09540139,0.08977687,0.08238145,0.31500263,0.29070657,0.28586576,0.19324621,0.19545234,0.19899014,0.0,0.0,0.0,0.17912653,0.15856295,0.16729373,0.09752447,0.11033634,0.10267918,0.19086532,0.19208641,0.18127108,0.0,0.0,0.0,0.0,0.0,0.0,0.09501255,0.10168279,0.09833957,0.1010453,0.09602127,0.09117138,0.0,0.0,0.0,0.11444786,0.11772561,0.1229909,0.20211586,0.19591516,0.19454,0.31258395,0.31230372,0.31858061,0.0,0.0,0.0,0.0,0.0,0.0,0.10564361,0.11697972,0.11387364,0.0,0.0,0.0,0.09556768,0.09214278,0.09534073,0.28800979,0.27941098,0.28551732,0.27774454,0.27194552,0.26572146,0.26268533,0.2403266,0.22746289,0.23356932,0.23224052,0.23812422,0.31016056,0.31987329,0.31696933,0.09824086,0.10625089,0.10659971,0.10317205,0.10039254,0.10580208,0.09553151,0.09389907,0.10165773,0.10514773,0.10880369,0.11093827,0.19490129,0.19947162,0.17164715],"Consumer Staples":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.11096076,0.1192554,0.12997506,0.12705989,0.13723763,0.14392642,0.12227671,0.12920693,0.13053001,0.13304307,0.14381674,0.14938413,0.0895136,0.07718027,0.06960475,0.0,0.0,0.0,0.08449676,0.11121345,0.11209628,0.0,0.0,0.0,0.0,0.0,0.0,0.09656306,0.1065673,0.10905466,0.08967221,0.10094127,0.11064011,0.0,0.0,0.0,0.09957981,0.09342657,0.09799757,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10484344,0.11415995,0.11687803,0.0,0.0,0.0,0.0,0.0,0.0,0.29526691,0.27524307,0.28939523,0.10433912,0.10787157,0.10441147,0.10445828,0.08200141,0.08662686,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.28603224,0.27928338,0.29601974,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0],"Energy":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.11032387,0.10987751,0.11707715,0.10000566,0.10942787,0.09900999,0.0,0.0,0.0,0.08812056,0.09583238,0.08721875,0.09610099,0.10251193,0.08364351,0.10694323,0.11446399,0.11119512,0.0,0.0,0.0,0.1071623,0.12494823,0.12009964,0.10840648,0.1170958,0.11393067,0.17570782,0.15154278,0.1426068,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0996448,0.09678281,0.0987437,0.20356014,0.2002742,0.19050064,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09677109,0.08267231,0.08715115,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0],"Financials":[0.20193127,0.19433112,0.18225387,0.0,0.0,0.0,0.0,0.0,0.0,0.18469999,0.19161118,0.2044871,0.09675165,0.10117234,0.09897313,0.09990731,0.10340616,0.10540518,0.18791916,0.18934208,0.22668743,0.22560589,0.2145447,0.2062307,0.19478626,0.18764106,0.19661155,0.20098887,0.21904472,0.20480633,0.0,0.0,0.0,0.0,0.0,0.0,0.10460352,0.10615473,0.10594636,0.0,0.0,0.0,0.30357352,0.30619024,0.30859842,0.20749654,0.21134232,0.20664505,0.08743692,0.08739625,0.09390602,0.09949577,0.10265336,0.10324407,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.20075972,0.18705337,0.19008202,0.0,0.0,0.0,0.2037186,0.20846319,0.20825891,0.09963934,0.10342263,0.10033444,0.10224892,0.10340521,0.09652152,0.09639185,0.09418237,0.09641713,0.0,0.0,0.0,0.70719092,0.70821119,0.71879759,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0983048,0.10254549,0.09762097,0.10143196,0.11532638,0.12560819,0.11226063,0.1151337,0.10558038,0.10499077,0.09074659,0.09035803,0.08975727,0.08622609,0.06309438],"Health Care":[0.0,0.0,0.0,0.10030696,0.10173972,0.11051997,0.20449901,0.19847412,0.21845908,0.0,0.0,0.0,0.0,0.0,0.0,0.09843996,0.10522424,0.11261735,0.0933771,0.10726321,0.12063254,0.12288833,0.12707274,0.12696124,0.11503758,0.1064754,0.10701269,0.09419901,0.10211688,0.10355046,0.11237219,0.12005131,0.12171677,0.10525658,0.10905057,0.10225576,0.29125278,0.29199048,0.30346034,0.09725054,0.09983182,0.10337341,0.50229474,0.51334882,0.52924323,0.21020312,0.22034294,0.21402138,0.40543978,0.38812589,0.39188892,0.49808339,0.48609527,0.50696267,0.0,0.0,0.0,0.0,0.0,0.0,0.29612502,0.29299997,0.29643556,0.29157171,0.29722933,0.30919805,0.29918376,0.30824506,0.30635375,0.46071126,0.45147811,0.4631596,0.0,0.0,0.0,0.0,0.0,0.0,0.10872699,0.10987231,0.11267676,0.09383401,0.07962324,0.08761907,0.0,0.0,0.0,0.0,0.0,0.0,0.09594049,0.08659212,0.08420176,0.40011989,0.40660776,0.39814436,0.40346712,0.41289257,0.41054952,0.41885085,0.43402865,0.4453464,0.45371725,0.45224426,0.44626225,0.27992113,0.27828211,0.27214067,0.21204048,0.20089169,0.18209253,0.18425407,0.18541286,0.18887085,0.18968269,0.18908215,0.19965523,0.21176998,0.20703027,0.22190949,0.20944638,0.21317701,0.25209447],"Industrials":[0.0,0.0,0.0,0.40844592,0.41566699,0.39998402,0.0941832,0.08721669,0.08469984,0.11167386,0.10301168,0.08748466,0.197291,0.19492206,0.18353091,0.09710897,0.1006222,0.11486891,0.0897205,0.07176593,0.08671229,0.10520665,0.125181,0.13257208,0.15298446,0.15773794,0.15320984,0.16824976,0.14257787,0.1400478,0.0,0.0,0.0,0.10747157,0.10900343,0.1078158,0.20464432,0.19993477,0.19263126,0.20760503,0.20542268,0.19907733,0.0,0.0,0.0,0.0,0.0,0.0,0.10826903,0.11136567,0.123621,0.10439322,0.09421673,0.08842254,0.58773565,0.57824858,0.57270443,0.10438913,0.10741545,0.09804486,0.29048015,0.28734099,0.28689772,0.28103404,0.2635697,0.25598441,0.0,0.0,0.0,0.32746931,0.32348905,0.31158442,0.20463144,0.21150051,0.21520895,0.0,0.0,0.0,0.19540572,0.20419244,0.20804282,0.20826471,0.21467162,0.20590503,0.49021932,0.49190382,0.49300158,0.08924893,0.09151461,0.09070177,0.09435001,0.09952783,0.09879722,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.20761934,0.21512756,0.21698706,0.0,0.0,0.0,0.09237018,0.08504699,0.0825515,0.07866525,0.08800006,0.09961825,0.08871848,0.09043753,0.08170285,0.21183992,0.20557645,0.22751112],"Information Technology":[0.20215684,0.20728541,0.19968653,0.28625449,0.30716657,0.31668811,0.19796054,0.20301519,0.19833783,0.39960475,0.40183256,0.39328366,0.18714881,0.16693096,0.16216137,0.59885498,0.59244344,0.56456816,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.17271223,0.16055995,0.18404204,0.0,0.0,0.0,0.10040629,0.10040762,0.10478482,0.09803075,0.07794901,0.07851484,0.10275123,0.10361617,0.10421409,0.10157858,0.08675092,0.08152178,0.0,0.0,0.0,0.09498027,0.10287346,0.11095946,0.41863651,0.44307093,0.45915726,0.20947494,0.22311407,0.22275151,0.23162185,0.24724995,0.24595082,0.18688042,0.18293721,0.18774037,0.0,0.0,0.0,0.29225435,0.27508802,0.2731271,0.09835589,0.10222808,0.0965819,0.20268278,0.20458984,0.21169026,0.21227268,0.23732467,0.23604727,0.18867889,0.19942789,0.19975095,0.0,0.0,0.0,0.61287535,0.60130198,0.59927961,0.10905538,0.10924477,0.10953171,0.1123034,0.12278901,0.13023857,0.13205873,0.14042943,0.13540439,0.13306175,0.133885,0.13321876,0.0,0.0,0.0,0.10510467,0.11721844,0.11986408,0.51877173,0.51382123,0.49716737,0.52385992,0.51388502,0.49348841,0.48937304,0.50298193,0.49509137,0.0895013,0.09694061,0.11328993],"Materials":[0.09034638,0.09489736,0.09310033,0.0,0.0,0.0,0.09186526,0.09884827,0.0920985,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10551347,0.10284215,0.08677758,0.101872,0.10098725,0.10128555,0.11981462,0.11355186,0.10901859,0.1052877,0.11502676,0.11703241,0.10237282,0.10622626,0.10870348,0.09961424,0.10735059,0.10458174,0.0,0.0,0.0,0.10779222,0.11135914,0.11287995,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.1092978,0.1083556,0.10440788,0.08643693,0.07493886,0.07648912,0.0,0.0,0.0,0.0,0.0,0.0,0.20833266,0.20760441,0.19894583,0.0,0.0,0.0,0.09727975,0.10903313,0.10886503,0.0,0.0,0.0,0.10028385,0.09122215,0.0874465,0.09543033,0.11038712,0.10842442,0.11581338,0.09490576,0.09463012,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0],"Real Estate":[0.0,0.0,0.0,0.0,0.0,0.0,0.10333686,0.10595547,0.09489285,0.19454932,0.18403161,0.19050865,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.21268482,0.21655841,0.21776292,0.0,0.0,0.0,0.20557916,0.19169401,0.1936756,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.21482961,0.22303198,0.22370195,0.10890734,0.09486218,0.09557565,0.09472711,0.09592976,0.09769534,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10133372,0.10581572,0.10572969,0.10158379,0.09561667,0.10667496,0.09887483,0.09220718,0.09495667,0.08911341,0.08166859,0.08208302,0.10552788,0.10404473,0.10675178,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.20455385,0.19860822,0.17236294],"Utilities":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.18631261,0.17884648,0.17921067,0.18934813,0.18180958,0.17896024,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.20027696,0.19381011,0.19780297,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0]}},{"model":"Momentum Pullback","period":"Quarterly","size":25,"beta":1.1321557493449006,"alpha":0.006867922327772125,"se":0.023707370529811766,"sortino":0.8936460473133642,"calmar":0.30866278589789303,"turnover":[0.9990009990009989,0.0,0.0,1.4525276760905643,0.0,0.0,1.6922065554884227,0.0,0.0,1.439795926623491,0.0,0.0,1.5317915762543959,0.0,0.0,1.3700594123200531,0.0,0.0,1.6826364024190819,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,1.8384556972143402,0.0,0.0,1.4515222020345822,0.0,0.0,1.520082830770698,0.0,0.0,1.2221398871098241,0.0,0.0,1.6313887970330716,0.0,0.0,1.6926118550685305,0.0,0.0,1.681906316362568,0.0,0.0,1.444359437543409,0.0,0.0,1.5348828354959583,0.0,0.0,1.4634231093299732,0.0,0.0,1.7586634158039889,0.0,0.0,0.0,0.0,0.0,1.83845569721434,0.0,0.0,1.4405060586256693,0.0,0.0,1.28425485575873,0.0,0.0,1.2933587186370563,0.0,0.0,1.5278546193953984,0.0,0.0,0.0,0.0,0.0,1.8414729965885583,0.0,0.0,1.6877638120875997,0.0,0.0,1.998001998001998,0.0,0.0,1.6036456840084081,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,1.758663415803989,0.0,0.0,1.9980019980019978,0.0,0.0,1.6000441945269417,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,1.9182352235942932,0.0,0.0],"sectors":{"Communication Services":[0.0,0.0,0.0,0.04157613,0.03540942,0.03238038,0.0,0.0,0.0,0.0,0.0,0.0,0.04722083,0.04458881,0.04947748,0.03785408,0.0449502,0.04479337,0.15627249,0.14873997,0.13320735,0.11833651,0.11408647,0.11827671,0.12266655,0.1211488,0.11507331,0.10055068,0.10076262,0.10058894,0.0,0.0,0.0,0.04156307,0.0376548,0.03977369,0.0,0.0,0.0,0.04620148,0.04712918,0.04579234,0.04087594,0.04914664,0.05046406,0.07608313,0.07489711,0.07444982,0.08397816,0.08078113,0.07346753,0.07913324,0.08206356,0.08308271,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.03937627,0.04347203,0.04132503,0.11606374,0.11383458,0.11362924,0.11299578,0.1200182,0.11265424,0.07848455,0.08373295,0.08362862,0.0829427,0.08596731,0.08368317,0.0,0.0,0.0,0.0,0.0,0.0,0.17048212,0.17497484,0.16949425,0.08284278,0.0800816,0.08176377,0.0942016,0.09650631,0.09290749,0.09642936,0.10111868,0.10999209,0.09765796,0.10247868,0.10221474,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0],"Consumer Discretionary":[0.32395434,0.32371965,0.34362426,0.08939106,0.07426079,0.06646827,0.2036796,0.20114218,0.20744427,0.04441547,0.05023653,0.05132812,0.313952,0.321389,0.32092691,0.12441056,0.12457535,0.12627984,0.12779001,0.1354658,0.1275941,0.13003309,0.12486936,0.12165196,0.11512321,0.11972021,0.12282701,0.12843761,0.11784975,0.12026174,0.3090242,0.31005283,0.31140178,0.03710851,0.03439962,0.03207641,0.20850396,0.19502891,0.19147391,0.11776766,0.1198853,0.1209698,0.0,0.0,0.0,0.19084246,0.17435114,0.17549962,0.11679651,0.11707622,0.11991902,0.11720203,0.11623851,0.1161851,0.16362909,0.15946383,0.15967314,0.03718977,0.03827713,0.03948553,0.08053811,0.08298821,0.08144772,0.08462059,0.08169038,0.08306022,0.08301409,0.08412956,0.08855659,0.21063933,0.20384913,0.21013839,0.24890455,0.24894025,0.24332547,0.240013,0.23475207,0.23647985,0.11380483,0.11446561,0.11484618,0.11694541,0.11141398,0.10655609,0.08026319,0.08425856,0.08254078,0.03898118,0.04610113,0.04456506,0.11816742,0.11250491,0.10941576,0.11713384,0.11575703,0.11593948,0.11282178,0.10946991,0.10478691,0.10417447,0.09399158,0.08982998,0.09351679,0.0929335,0.09559223,0.20629198,0.2171085,0.21530873,0.11395769,0.1179937,0.11973875,0.12356791,0.12051981,0.12273694,0.11890673,0.11685424,0.12195928,0.12260943,0.12201563,0.12564999,0.24578343,0.2416377,0.20758508],"Consumer Staples":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0351984,0.03425119,0.03644755,0.0,0.0,0.0,0.04428246,0.0472848,0.04869652,0.04746515,0.05119752,0.05348208,0.04678034,0.04928237,0.05106125,0.05109987,0.05303387,0.05485615,0.11680069,0.10956946,0.10552562,0.12368784,0.12205655,0.11510979,0.03324248,0.04432256,0.04516498,0.04069899,0.04258869,0.04360785,0.0,0.0,0.0,0.03753735,0.04138845,0.04213857,0.03598427,0.0401235,0.04371176,0.03972041,0.03871983,0.03888539,0.03998269,0.03808926,0.04051915,0.0,0.0,0.0,0.04347651,0.04440614,0.03991374,0.04008118,0.03985341,0.03899282,0.08198648,0.08850835,0.08955711,0.11938568,0.12624834,0.12999785,0.04430436,0.0419366,0.04161611,0.19679662,0.18855649,0.19928936,0.04233093,0.04363798,0.04238124,0.04140189,0.03140179,0.03339021,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.08817742,0.08630423,0.08666649,0.14919203,0.14675517,0.15352515,0.03995621,0.0404159,0.04484684,0.04673319,0.04984551,0.05007513,0.05287827,0.05103202,0.04682463,0.04088692,0.04009987,0.05009507],"Energy":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0430086,0.04423812,0.04657173,0.0,0.0,0.0,0.11873607,0.11622196,0.11951104,0.17029674,0.16265231,0.15542536,0.15694248,0.15370424,0.15267599,0.14044088,0.13710901,0.12541209,0.12568535,0.12702809,0.13088118,0.08379236,0.08365605,0.08372052,0.03889945,0.04192926,0.03855097,0.04473269,0.04913697,0.05026747,0.06900236,0.07296727,0.06523342,0.11738701,0.11884385,0.10669976,0.04157248,0.04445536,0.04296564,0.07814306,0.09339439,0.09686924,0.04313055,0.05091172,0.04846453,0.1255561,0.12973158,0.12254017,0.17703025,0.15152218,0.1427826,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.03333958,0.02811774,0.02835329,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.07927359,0.07378952,0.07510274,0.08083573,0.07792151,0.07483579,0.0,0.0,0.0,0.03718648,0.03667525,0.04088107,0.04422983,0.0459492,0.04365916,0.0467995,0.05658619,0.05542592,0.05856319,0.06166947,0.06210233,0.11608264,0.09913652,0.10246685,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0],"Financials":[0.1156882,0.11550256,0.11223707,0.04226098,0.03991792,0.04273068,0.03926581,0.03523017,0.03503552,0.07493724,0.08054255,0.08448392,0.03960333,0.04073126,0.039998,0.15813403,0.15865304,0.15664553,0.11347604,0.11087185,0.11979701,0.12026268,0.11520501,0.11483174,0.11235231,0.10891272,0.11394866,0.11201412,0.11482667,0.11207621,0.0,0.0,0.0,0.08218184,0.08028288,0.08111329,0.15507387,0.15072708,0.15053344,0.03926709,0.04074967,0.04353555,0.20405603,0.19762002,0.19951123,0.24333474,0.2519554,0.24990655,0.07441102,0.07202117,0.07565235,0.04004494,0.04182739,0.0416627,0.03889916,0.03824819,0.03789063,0.0,0.0,0.0,0.03818832,0.0391904,0.04202373,0.0436862,0.04282372,0.04334116,0.07816609,0.07437876,0.074916,0.04267988,0.04224653,0.04250233,0.16497113,0.16867781,0.1671936,0.20629397,0.21303758,0.21134618,0.08201792,0.08234603,0.07797796,0.07653829,0.07378442,0.07348723,0.07572542,0.07996677,0.07765068,0.43650927,0.43104155,0.44076302,0.0,0.0,0.0,0.07952177,0.08355602,0.08620246,0.08219065,0.08519791,0.08619384,0.08455004,0.0838329,0.08207402,0.08148821,0.08557821,0.08347868,0.0,0.0,0.0,0.11307033,0.11166151,0.10505521,0.04129579,0.04811145,0.05281974,0.04652429,0.04712316,0.04173794,0.04140259,0.03608559,0.0354831,0.15451126,0.15191637,0.1449942],"Health Care":[0.08685953,0.08631956,0.08231454,0.15063326,0.15226594,0.16087813,0.27502823,0.25856343,0.26974852,0.04007776,0.03286907,0.03858197,0.08381376,0.08693359,0.08755209,0.1227939,0.11985908,0.12462771,0.11511574,0.12686554,0.13103416,0.13366103,0.14014121,0.13577265,0.15010926,0.15340076,0.16183114,0.17363943,0.18818554,0.17641437,0.07931831,0.08144213,0.08226978,0.07805533,0.08736359,0.0831661,0.15569052,0.15832191,0.16264873,0.07901632,0.07962477,0.08408661,0.28545299,0.28644933,0.29879607,0.16444837,0.16781068,0.16538247,0.25644014,0.24625714,0.23809344,0.28003696,0.28165877,0.28536262,0.03561597,0.03713129,0.03489857,0.12642812,0.12084164,0.11959147,0.27271626,0.27091867,0.28021623,0.27958457,0.28578694,0.29271967,0.31860088,0.31684243,0.30854557,0.22450429,0.21789102,0.22518177,0.0,0.0,0.0,0.08883265,0.08463526,0.08470136,0.12402914,0.12314182,0.11956153,0.11058888,0.10000099,0.10573126,0.0,0.0,0.0,0.0,0.0,0.0,0.15338679,0.15101138,0.15241842,0.20014283,0.20544492,0.19568205,0.19825717,0.19971773,0.19534972,0.19935068,0.2004158,0.20763879,0.21655024,0.21295962,0.21292102,0.10430775,0.10743249,0.10382457,0.17089081,0.16823301,0.16126096,0.22501794,0.23282587,0.23425573,0.23328335,0.23402893,0.2367173,0.23964203,0.23905543,0.24663541,0.08147458,0.08297798,0.09133319],"Industrials":[0.2061678,0.20925085,0.2021327,0.32757948,0.32883927,0.32213499,0.07919406,0.0729639,0.07318947,0.08650696,0.08599667,0.07968212,0.28633775,0.28488228,0.28365458,0.07670611,0.07652428,0.08295474,0.03580585,0.02845521,0.03248767,0.03930154,0.04669971,0.04926288,0.05852844,0.06016472,0.05993324,0.06462224,0.05257702,0.05142771,0.15567446,0.15678539,0.15667413,0.16864618,0.17092785,0.17072485,0.23904037,0.24107925,0.23775,0.19918942,0.20051742,0.19707018,0.0,0.0,0.0,0.03914525,0.0373942,0.03836275,0.19687222,0.19443562,0.19680128,0.25040538,0.24301359,0.23398003,0.39280831,0.38899099,0.39175735,0.12501361,0.13416263,0.13349427,0.1982006,0.19960147,0.20058727,0.19085399,0.18492412,0.18409804,0.122862,0.1220153,0.12494651,0.13242593,0.13105107,0.12591039,0.11689296,0.11951069,0.12370234,0.04044833,0.04209317,0.04274617,0.15374867,0.15828579,0.15867511,0.1559111,0.15464852,0.15079716,0.31429359,0.30964938,0.30855415,0.27956096,0.28131577,0.2772059,0.11226282,0.11031401,0.10984642,0.03775165,0.04011038,0.04348967,0.04701969,0.04998572,0.04550404,0.04602845,0.04552904,0.04318054,0.04552343,0.04109875,0.04344687,0.11789692,0.11972445,0.11998062,0.0,0.0,0.0,0.07798793,0.07513978,0.07163901,0.07197139,0.07269874,0.07776554,0.07397526,0.07551932,0.07283562,0.15944013,0.15853887,0.16845083],"Information Technology":[0.15571482,0.15700572,0.15307206,0.23141912,0.24830333,0.2499169,0.19871485,0.22128734,0.21609761,0.20235393,0.20861332,0.20457063,0.15430969,0.14756067,0.14210134,0.32133955,0.31468902,0.30304824,0.19485212,0.19888757,0.21924569,0.21594168,0.21642243,0.21640897,0.20816059,0.20695023,0.20726698,0.20351125,0.20331916,0.2105176,0.09052697,0.09219893,0.09232244,0.10799116,0.10319765,0.11097941,0.12378724,0.1224518,0.12365699,0.08085643,0.08313786,0.08550737,0.15749169,0.15020667,0.15239758,0.12499256,0.1254172,0.13093811,0.08241081,0.07607762,0.07479305,0.07502517,0.07380564,0.08056844,0.15962407,0.16416916,0.16955136,0.28857216,0.31026728,0.31822902,0.15577822,0.16288534,0.15813669,0.16753573,0.17263246,0.16831814,0.11438631,0.11100052,0.11556218,0.06685225,0.0720321,0.06701955,0.19583995,0.18996363,0.19209622,0.11461965,0.11690723,0.11278284,0.16834924,0.16949677,0.17717574,0.18315294,0.20335531,0.2116694,0.36338189,0.37266926,0.37520774,0.12056945,0.11799092,0.11431225,0.44570085,0.45119486,0.45882516,0.28887581,0.27680065,0.27317974,0.27392774,0.27205905,0.27624823,0.27206032,0.27559749,0.26842282,0.26291832,0.26512715,0.26308704,0.32792017,0.33012671,0.33102581,0.12978846,0.14026454,0.1412986,0.45451368,0.44188943,0.4331253,0.44255455,0.43453488,0.42447183,0.42758867,0.44068635,0.43672314,0.11644793,0.12389164,0.13572613],"Materials":[0.11161531,0.10820166,0.10661937,0.0,0.0,0.0,0.03714233,0.03925116,0.03821262,0.0,0.0,0.0,0.03956426,0.03966319,0.03984205,0.04002571,0.04452707,0.04213952,0.04210855,0.04077694,0.03251213,0.03805583,0.03767405,0.03763702,0.0458384,0.04331118,0.04264633,0.04043945,0.04241727,0.0429761,0.08317138,0.08346106,0.08602607,0.03874719,0.04113331,0.04072041,0.03992887,0.03893151,0.03850447,0.12419508,0.12465946,0.12564504,0.19473634,0.19773348,0.1921313,0.04209372,0.04195568,0.04177144,0.03792804,0.03866538,0.040665,0.03941371,0.03848871,0.03924838,0.0438846,0.0441757,0.04316963,0.03368681,0.02891426,0.02911114,0.0,0.0,0.0,0.0,0.0,0.0,0.11699262,0.11891024,0.10792469,0.12115542,0.12153549,0.11411294,0.07968373,0.08901871,0.09008373,0.0,0.0,0.0,0.16164671,0.15254312,0.15301093,0.15747091,0.16980513,0.16570549,0.08706232,0.07966651,0.0809439,0.0435434,0.04562912,0.04831799,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0],"Real Estate":[0.0,0.0,0.0,0.07657994,0.07913361,0.08008348,0.16697512,0.17156181,0.16027199,0.31424367,0.30438267,0.30496016,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.08169164,0.08283413,0.08205965,0.28311943,0.28105449,0.28778508,0.0,0.0,0.0,0.16337174,0.1500878,0.14775333,0.0,0.0,0.0,0.03994994,0.04037477,0.03858503,0.03703578,0.04116783,0.04002733,0.03588761,0.03327228,0.03256011,0.0,0.0,0.0,0.21207928,0.21601488,0.21730597,0.21110197,0.20000977,0.19767462,0.19363773,0.19228898,0.18946995,0.08399154,0.08421483,0.08999135,0.04298094,0.04167428,0.04381175,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.11988981,0.12164398,0.12100632,0.11291826,0.10568258,0.11328392,0.10809589,0.09916761,0.10436524,0.10373062,0.09636302,0.09412307,0.03932313,0.0401671,0.04072694,0.08387126,0.07953413,0.08002495,0.03766054,0.04109776,0.04057644,0.04002651,0.04491454,0.04727298,0.04190375,0.03560565,0.03584812,0.20145574,0.20093757,0.2018155],"Utilities":[0.0,0.0,0.0,0.04056004,0.04186971,0.04540717,0.0,0.0,0.0,0.19445636,0.19312108,0.18982134,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.04043343,0.03865257,0.0407985,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.07558801,0.07234992,0.07274268,0.07504787,0.06962254,0.06898,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.03665503,0.03993018,0.04185544,0.03443327,0.03543158,0.04206669,0.04251128,0.04376072,0.0390706,0.04005123,0.04179159,0.04303402,0.0,0.0,0.0,0.23922941,0.23555795,0.2390964,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0]}},{"model":"Momentum Pullback","period":"Quarterly","size":50,"beta":1.1003322198229877,"alpha":0.01867942680388833,"se":0.016550466205564534,"sortino":1.0048195227340848,"calmar":0.3481498259526189,"turnover":[0.999000999000999,0.0,0.0,1.3011244008757152,0.0,0.0,1.5325574269699838,0.0,0.0,1.1368799800229659,0.0,0.0,1.1740183096702432,0.0,0.0,1.2964924516596859,0.0,0.0,1.4438990481735607,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,1.678858376304113,0.0,0.0,1.3291493030698402,0.0,0.0,1.4002416423228443,0.0,0.0,1.138759254107373,0.0,0.0,1.4659748990111414,0.0,0.0,1.3494793285023292,0.0,0.0,1.4171362135753653,0.0,0.0,1.3676084053654527,0.0,0.0,1.3772135345219263,0.0,0.0,1.503547232010379,0.0,0.0,1.4872885892730774,0.0,0.0,0.0,0.0,0.0,1.5591268889421925,0.0,0.0,1.0852900383741937,0.0,0.0,0.9818655707732548,0.0,0.0,1.2039494145558718,0.0,0.0,1.3405637508029988,0.0,0.0,0.0,0.0,0.0,1.5598324713919187,0.0,0.0,1.499563483391768,0.0,0.0,1.68585104285655,0.0,0.0,1.294149871938189,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,1.4018757633620498,0.0,0.0,1.878347054591959,0.0,0.0,1.2503559302487066,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,1.8783470545919592,0.0,0.0],"sectors":{"Communication Services":[0.036462,0.03479808,0.03435531,0.02093622,0.01769828,0.0161341,0.0,0.0,0.0,0.02141007,0.02520396,0.0208793,0.04328129,0.04302876,0.04761188,0.06097274,0.06354873,0.06155831,0.07895836,0.07351077,0.06450841,0.05792659,0.05654494,0.05910967,0.06168538,0.0618008,0.05846822,0.05149871,0.04983795,0.0491043,0.0,0.0,0.0,0.02082556,0.01891419,0.0199298,0.0,0.0,0.0,0.04294547,0.04195482,0.04227919,0.03945049,0.0430412,0.04340852,0.03807665,0.0374843,0.03761441,0.04249052,0.0405402,0.03607309,0.07863649,0.08127129,0.08151011,0.01911743,0.0171021,0.01908329,0.0171594,0.01487317,0.01467039,0.0179666,0.01853939,0.0182359,0.0184294,0.02018743,0.01976374,0.0238768,0.02515887,0.02327866,0.04146711,0.04467656,0.04349779,0.07997734,0.07933179,0.0798001,0.07585537,0.07783451,0.07449692,0.05896595,0.06357358,0.06450652,0.06323289,0.06600764,0.06579676,0.0,0.0,0.0,0.0418613,0.04173499,0.03835414,0.14586103,0.14689064,0.14188477,0.04162062,0.03987578,0.04055316,0.04764039,0.04852759,0.04685004,0.04901968,0.0525641,0.05733126,0.05064548,0.05354888,0.05454802,0.0576409,0.05700961,0.05883236,0.02043174,0.02078346,0.02280991,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.02094822,0.02138094,0.02264528],"Consumer Discretionary":[0.20275862,0.20315311,0.21849863,0.17110079,0.16615409,0.15631254,0.14078199,0.14211748,0.14454904,0.10561044,0.1118649,0.11027511,0.23387213,0.23603534,0.23606544,0.22705665,0.22685698,0.2376262,0.12956694,0.13191802,0.13532555,0.13772301,0.13426735,0.12539726,0.1242378,0.12678197,0.1280758,0.12721531,0.1248473,0.12053621,0.21279883,0.21394818,0.21509987,0.06088971,0.06089669,0.05809307,0.22237901,0.21429551,0.21171053,0.09743359,0.09682358,0.09719698,0.0815064,0.09056278,0.09271165,0.15189939,0.14666505,0.14589074,0.15631092,0.16392632,0.16038335,0.13786318,0.13443781,0.13274304,0.10210895,0.09849707,0.09731297,0.03984305,0.04076378,0.04117726,0.05891249,0.06019526,0.05988619,0.06205595,0.05995002,0.06246817,0.14567013,0.14705777,0.15407755,0.22707845,0.21901664,0.22548638,0.18088245,0.18062786,0.17946228,0.16113862,0.15605067,0.15367989,0.09837658,0.09729594,0.09576397,0.09752848,0.09552484,0.09316921,0.0989107,0.09814964,0.09870086,0.03962839,0.04528369,0.04289437,0.13470087,0.13109732,0.13122252,0.11923746,0.11793081,0.12044738,0.1167647,0.11290764,0.10608644,0.10976636,0.10176483,0.10104277,0.09880814,0.09541704,0.09565779,0.14353495,0.1465879,0.14675541,0.09425476,0.09932221,0.09958512,0.10177852,0.09852258,0.09982365,0.09892801,0.09684802,0.09912243,0.10042574,0.10224777,0.1029238,0.1816894,0.18008584,0.15485737],"Consumer Staples":[0.06149268,0.05965109,0.05715003,0.0,0.0,0.0,0.07886042,0.07895878,0.07551841,0.07941838,0.07785869,0.07779867,0.03560963,0.03447632,0.03704878,0.02023361,0.02103497,0.02103014,0.06290164,0.06595123,0.07137491,0.0675715,0.07084615,0.071626,0.06458838,0.0651968,0.06635837,0.06582112,0.06853756,0.07068483,0.11883471,0.11302652,0.11036716,0.06197493,0.0613096,0.05767921,0.01674669,0.02244758,0.02299491,0.04002777,0.03932136,0.04035468,0.01957361,0.01950297,0.01791449,0.07992731,0.07862641,0.07768757,0.018207,0.02013607,0.02146279,0.0390782,0.03902188,0.03942746,0.07984853,0.08057508,0.08373982,0.0,0.0,0.0,0.0214407,0.02178533,0.01950777,0.01986041,0.01950019,0.01917603,0.10464416,0.10778249,0.1111193,0.0979078,0.10196447,0.10417165,0.06378618,0.06395279,0.0629706,0.13666239,0.13058663,0.13698436,0.02135639,0.02204163,0.02151081,0.02105091,0.01607206,0.0172009,0.0,0.0,0.0,0.01991771,0.02018115,0.01846745,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.04345562,0.04226159,0.04189711,0.1312381,0.12787799,0.13193476,0.03814399,0.03882157,0.04047365,0.04169511,0.04327108,0.04312284,0.04289042,0.04355977,0.04126262,0.04030672,0.04100716,0.04955699],"Energy":[0.02015392,0.02003162,0.0183585,0.04244755,0.03947554,0.0421901,0.03949507,0.03729891,0.0361875,0.0212909,0.02167531,0.02283754,0.0,0.0,0.0,0.0986219,0.09629731,0.09676811,0.08604426,0.08038658,0.07526794,0.07682449,0.07618079,0.07630097,0.07062357,0.06994248,0.06372131,0.06437185,0.06282906,0.06389199,0.04151054,0.04162979,0.04144487,0.01949092,0.02106127,0.01931712,0.04398953,0.04614428,0.04812268,0.03480777,0.03643606,0.03217424,0.09906435,0.10021626,0.09421959,0.03944511,0.04005882,0.03999553,0.03953813,0.0468702,0.04756349,0.06549723,0.06954796,0.07292105,0.10025371,0.10333588,0.09592755,0.12567352,0.10782177,0.10431618,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.02009167,0.02161839,0.02163884,0.03705513,0.03231449,0.03276779,0.0,0.0,0.0,0.01857506,0.02021793,0.02023929,0.0197393,0.02211903,0.02043079,0.13491446,0.12610038,0.12475728,0.09863477,0.09330768,0.0913651,0.0,0.0,0.0,0.01868267,0.01826205,0.02027617,0.02236827,0.02310527,0.02201581,0.02379044,0.02941496,0.02888969,0.03037091,0.03222457,0.03314159,0.09733413,0.08603297,0.08614942,0.0,0.0,0.0,0.01972049,0.02052852,0.01996475,0.01996474,0.01962383,0.02011401,0.01949273,0.01855457,0.01981769,0.01616807,0.01432889,0.01229376],"Financials":[0.09717036,0.09690657,0.09518494,0.09816869,0.0953156,0.09707636,0.10014447,0.09654786,0.09315083,0.07676491,0.07976025,0.08262141,0.06125705,0.06176959,0.06080018,0.0787685,0.07880879,0.07667529,0.07692161,0.07519243,0.07831847,0.0787625,0.07673228,0.07763354,0.07591362,0.07351221,0.07603946,0.0765578,0.07507921,0.07273688,0.05783127,0.05851106,0.05874965,0.12137001,0.11900337,0.11735288,0.14024341,0.13551945,0.13709232,0.11828421,0.12256755,0.13096296,0.26118764,0.25420984,0.25293874,0.20312464,0.20476585,0.2052525,0.13234019,0.12801041,0.13255825,0.09979385,0.10012868,0.09862521,0.05844314,0.05721516,0.05853206,0.04264872,0.04448248,0.04304856,0.08049365,0.08388326,0.08542286,0.08942173,0.08757222,0.08896068,0.05836559,0.0567667,0.05520862,0.09949907,0.09865963,0.09632861,0.14751926,0.14529726,0.14446158,0.14219177,0.14560789,0.14320726,0.06140443,0.06303776,0.06011764,0.06018129,0.05842743,0.05871918,0.11656969,0.12061401,0.11891779,0.29700183,0.28909981,0.29871202,0.03996452,0.03936425,0.04079039,0.1347022,0.13876054,0.143216,0.13931654,0.14233435,0.14187919,0.14240419,0.13813923,0.13630607,0.13601746,0.13542148,0.1326214,0.04124397,0.03972094,0.03995715,0.05608441,0.05551181,0.05198279,0.04159177,0.04593257,0.04800242,0.04545204,0.04514699,0.04173249,0.04155079,0.03923239,0.03903413,0.1614441,0.15668984,0.14512375],"Health Care":[0.14914689,0.14859922,0.14932314,0.11228131,0.11497379,0.12107709,0.17577119,0.16886596,0.17779396,0.06054252,0.05569277,0.05838103,0.08250899,0.08504294,0.08698134,0.06116515,0.0595384,0.06100312,0.15471493,0.16036759,0.16611558,0.1575193,0.15503937,0.15610247,0.16546931,0.16477612,0.17001485,0.17411911,0.19050445,0.18509743,0.12078905,0.12121528,0.1261641,0.09143049,0.09534704,0.09335035,0.16074781,0.16105904,0.16375875,0.16326032,0.16562211,0.16580525,0.24388311,0.24268881,0.24954534,0.16204448,0.16363809,0.16285183,0.29627068,0.28829344,0.2843989,0.19623838,0.19723578,0.1974213,0.11757438,0.11906764,0.11867456,0.14402838,0.14204508,0.14269363,0.3376278,0.33589479,0.34480192,0.34125977,0.34886188,0.35559513,0.31562672,0.31342856,0.30446221,0.14977533,0.14675031,0.15043136,0.05359322,0.05537204,0.05303315,0.10827891,0.10339521,0.10423951,0.14214214,0.144419,0.14387367,0.1362189,0.12627635,0.1292065,0.02013645,0.0231877,0.02442024,0.01934058,0.01962177,0.01915515,0.09717384,0.09701587,0.09663507,0.18036271,0.18454105,0.17677812,0.18214585,0.18102596,0.18118903,0.18470255,0.18568094,0.18874167,0.19396354,0.19654058,0.20089684,0.15467917,0.16139854,0.15548917,0.16458389,0.15884897,0.15549298,0.19039864,0.19468815,0.19777814,0.19463377,0.18970219,0.18764066,0.18716685,0.19089536,0.19475621,0.06325481,0.06927439,0.07673401],"Industrials":[0.18325081,0.18698836,0.18406173,0.26370536,0.26330151,0.26109339,0.14192727,0.14101703,0.14434988,0.12488886,0.12598246,0.12564295,0.24727014,0.2454684,0.24684527,0.09686853,0.09359482,0.0973794,0.07309005,0.06626414,0.06585908,0.07026641,0.07511833,0.07323912,0.07900391,0.08258529,0.08138351,0.08478209,0.07932589,0.07809534,0.1601781,0.1623378,0.16226112,0.14560991,0.14821587,0.1476615,0.17702618,0.17919014,0.17728921,0.19868309,0.2010098,0.19632077,0.0195779,0.01858189,0.01912102,0.13667879,0.13437066,0.13679695,0.1577017,0.15389847,0.1547627,0.24911259,0.2466774,0.23995514,0.26181492,0.2637021,0.2648756,0.10204969,0.11075297,0.11067561,0.13781012,0.13599419,0.1353657,0.13083231,0.1242467,0.12419582,0.08036088,0.08158267,0.08166512,0.17095574,0.17090213,0.16646687,0.23959334,0.24457362,0.24586847,0.08058296,0.08093798,0.08232347,0.17870241,0.18042927,0.18010278,0.17832276,0.18357338,0.17802059,0.28013446,0.27944801,0.27753499,0.22097912,0.21993625,0.21977495,0.13421565,0.1314758,0.13319455,0.03759529,0.03892263,0.04089514,0.04337551,0.04527628,0.04242233,0.04193316,0.04109802,0.03884896,0.04142568,0.03804956,0.04099437,0.058102,0.05862685,0.05800213,0.0,0.0,0.0,0.12188799,0.11656428,0.11536352,0.11358694,0.11540041,0.12000106,0.12141998,0.12126456,0.12107405,0.23995129,0.23646006,0.24537231],"Information Technology":[0.13409953,0.1367901,0.13256279,0.13422435,0.14275805,0.14311125,0.15892951,0.16550903,0.16821074,0.14225399,0.14603039,0.1464031,0.19681071,0.19314967,0.18677241,0.27669944,0.27745698,0.26733633,0.16934152,0.16934493,0.17878276,0.18049814,0.18368726,0.18284196,0.17887854,0.18106716,0.18046933,0.17510718,0.16622519,0.17077274,0.14395022,0.14453563,0.14085047,0.17329762,0.16778204,0.17640904,0.12280294,0.12373527,0.12179179,0.07839462,0.07986026,0.08069698,0.07928035,0.07501913,0.07641288,0.12656517,0.13254247,0.13260517,0.09897765,0.09672051,0.1017622,0.07611006,0.07516072,0.08070629,0.17861497,0.17862692,0.18082911,0.22111835,0.22990235,0.23239476,0.17766059,0.18671633,0.1809958,0.18551404,0.19110013,0.18375614,0.17182163,0.16684924,0.17204802,0.11235924,0.11518445,0.11397721,0.1353867,0.13226084,0.133448,0.15447651,0.15882639,0.15217684,0.20674598,0.20844336,0.21364133,0.2193097,0.22719327,0.23046392,0.26572044,0.27230904,0.27642033,0.17918954,0.18614454,0.18395922,0.40790818,0.41295479,0.4139751,0.32926651,0.32078434,0.31800831,0.31725477,0.31911433,0.32067583,0.31051072,0.31764199,0.31236211,0.31287391,0.3173394,0.31134703,0.34129514,0.34077232,0.34639274,0.13134501,0.14025997,0.13629845,0.28994121,0.27943663,0.28242839,0.28980416,0.27987623,0.27043988,0.27389427,0.28605858,0.2826929,0.13421727,0.13970821,0.15223981],"Materials":[0.07507084,0.07251559,0.0727129,0.07714514,0.07732927,0.0778463,0.01854614,0.01974406,0.01930989,0.03784585,0.03786893,0.03881548,0.01987636,0.01961733,0.01984155,0.03822315,0.03972643,0.03766598,0.0644603,0.06621833,0.05244209,0.06113041,0.05827152,0.05886603,0.06870366,0.06792884,0.06474215,0.06556421,0.06427103,0.06652654,0.04120291,0.04153276,0.04258621,0.06149301,0.0646355,0.06537858,0.0782311,0.08011027,0.0806577,0.12335503,0.12215735,0.12121196,0.13720266,0.13798927,0.1352118,0.04224505,0.04164171,0.04181093,0.03942416,0.04094422,0.04138153,0.03995059,0.03983126,0.04045024,0.04214399,0.04268111,0.04244028,0.05734794,0.05618783,0.05767936,0.0,0.0,0.0,0.0,0.0,0.0,0.05799686,0.05934458,0.05351655,0.05969004,0.06048667,0.05636203,0.04044317,0.0447867,0.04600469,0.04142238,0.04544251,0.04503775,0.10136453,0.09533589,0.0957,0.09858452,0.10643618,0.10453422,0.08361379,0.08019122,0.07924851,0.06329189,0.06388628,0.06609699,0.02073137,0.02016819,0.02308407,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.02091282,0.02416402,0.02152097,0.02013276,0.02069057,0.02118238,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.03948834,0.03808793,0.0406566],"Real Estate":[0.04039435,0.04056626,0.03779202,0.05956604,0.06206662,0.06253395,0.14554393,0.14994088,0.14092974,0.19478728,0.18571576,0.18654317,0.05951134,0.0609994,0.05843726,0.04139033,0.04313659,0.04295712,0.0844798,0.08839697,0.0867955,0.08934515,0.09029218,0.09497298,0.08751106,0.08351477,0.08881399,0.09279172,0.09502717,0.09946476,0.10290437,0.10326299,0.10247655,0.2027196,0.20166493,0.20530085,0.01825233,0.01771314,0.01681143,0.08241176,0.07494604,0.07287448,0.01927348,0.01818784,0.01851596,0.01999339,0.02020665,0.01949438,0.01873903,0.02066017,0.01965371,0.01771942,0.01668722,0.01624016,0.04007997,0.03919693,0.03858476,0.18833342,0.19127822,0.18981498,0.16808805,0.15699144,0.15578385,0.1526264,0.14858142,0.14608429,0.04163721,0.04202913,0.04462396,0.02117556,0.02074076,0.02163926,0.02176321,0.0214826,0.02218333,0.07942436,0.08184297,0.08678934,0.05527654,0.05098907,0.05036771,0.04978675,0.04608099,0.04931012,0.0,0.0,0.0,0.02015487,0.02080383,0.0212206,0.01944453,0.02103313,0.01921354,0.0807202,0.08119401,0.08037136,0.07887174,0.07528256,0.08079529,0.07893642,0.07532395,0.08008427,0.07936356,0.07593186,0.07445658,0.01937924,0.01966908,0.01968859,0.12480997,0.12115279,0.12425144,0.05694477,0.06216323,0.05905645,0.05928171,0.06421789,0.06597029,0.06413512,0.05766149,0.05573415,0.10253178,0.10297674,0.10052013],"Utilities":[0.0,0.0,0.0,0.02042455,0.02092725,0.02262492,0.0,0.0,0.0,0.1351868,0.13234657,0.12980226,0.02000237,0.02041225,0.01959589,0.0,0.0,0.0,0.0195206,0.02244902,0.0252097,0.02243251,0.02301985,0.02390998,0.02338477,0.02289355,0.02191301,0.02217089,0.0235152,0.02308897,0.0,0.0,0.0,0.04089823,0.0411695,0.0395276,0.01958098,0.01978534,0.01977069,0.02039636,0.01930108,0.02012252,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.06179754,0.06189233,0.06352927,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.01996674,0.01947523,0.02106467,0.05708997,0.05421655,0.05417629,0.0560445,0.05228883,0.0531478,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.05781234,0.05972879,0.05945435,0.05226223,0.05242602,0.05808605,0.05893648,0.05837198,0.0563932,0.05653132,0.05552663,0.05633637,0.02242205,0.02375619,0.02531494,0.25711938,0.25555221,0.25646216,0.13959261,0.14334248,0.13710903,0.13665353,0.14591336,0.15185634,0.14902411,0.14052551,0.14270446,0.0,0.0,0.0]}},{"model":"Volatility Compression","period":"Monthly","size":10,"beta":0.9669020704732624,"alpha":0.0035067629512342763,"se":0.027811537759094274,"sortino":0.8476627669384298,"calmar":0.3139166902364527,"turnover":[0.9990009990009989,1.9980019980019978,1.998001998001998,1.7985611510791366,1.9980019980019983,1.998001998001998,1.7985611510791368,1.8046694480706695,1.9980019980019978,1.998001998001998,1.8009428229587037,1.998001998001998,1.5990405756546076,1.9980019980019976,1.5990405756546073,1.602837921583178,1.5990405756546073,1.9980019980019983,1.998001998001998,1.7985611510791366,1.9980019980019978,1.7985611510791368,1.8090116641876277,1.8082370923247941,1.5990405756546073,1.7985611510791364,1.798561151079137,1.998001998001998,1.8071729075174132,1.9980019980019978,1.9980019980019976,1.7985611510791366,1.9980019980019978,1.998001998001998,1.7985611510791368,1.9980019980019978,1.9980019980019983,1.9980019980019983,1.9980019980019983,1.6021071934921047,1.5990405756546076,1.798561151079137,1.9980019980019978,1.7985611510791368,1.7985611510791368,1.5990405756546076,1.9980019980019978,1.9980019980019974,1.9980019980019978,1.998001998001998,1.7985611510791368,1.9980019980019983,1.9980019980019978,1.9980019980019978,1.9980019980019978,1.9980019980019983,1.9980019980019985,1.9980019980019974,1.9980019980019978,1.998001998001998,1.4028340448538192,1.7985611510791366,1.9980019980019983,1.998001998001998,1.998001998001998,1.9980019980019976,1.7985611510791368,1.798561151079137,1.799717977520111,1.998001998001998,1.7985611510791366,1.998001998001998,1.998001998001998,1.9980019980019978,1.7985611510791366,1.9980019980019976,1.998001998001998,1.9980019980019976,1.998001998001998,1.798561151079137,1.7985611510791368,1.9980019980019978,1.998001998001998,1.998001998001998,1.998001998001998,1.7985611510791368,1.9980019980019985,1.9980019980019978,1.8010390496913167,1.998001998001998,1.7985611510791368,1.9980019980019983,1.9980019980019983,1.7985611510791368,1.6005053899331756,1.998001998001998,1.998001998001998,1.9980019980019987,1.9980019980019983,1.998001998001998,1.9980019980019983,1.9980019980019983,1.9980019980019976,1.998001998001998,1.9980019980019983,1.998001998001998,1.998001998001998,1.998001998001998,1.998001998001998,1.9980019980019983,1.9980019980019976,1.798561151079137,1.798561151079137,1.9980019980019978,1.998001998001998,1.998001998001998,1.9980019980019978,1.7985611510791368,1.7985611510791368,1.9980019980019983,1.998001998001998,1.6222142824098762,1.7985611510791366],"sectors":{"Communication Services":[0.0,0.0,0.20438985,0.0,0.0859568,0.0,0.0,0.0,0.0,0.09680544,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.20475764,0.0,0.0,0.17381708,0.0,0.20111877,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10160077,0.10345836,0.0,0.09384088,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10494582,0.0,0.0,0.1026364,0.09999567,0.0,0.0,0.0,0.0,0.09029816,0.0,0.0,0.0,0.10054106,0.0,0.0,0.0,0.10426411,0.0,0.0,0.0,0.0,0.0,0.0,0.09584731,0.0,0.09971154,0.10028184,0.09862087,0.10151665,0.0,0.0,0.0,0.0,0.0,0.0,0.19700316,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.08918159,0.0,0.0,0.0,0.0,0.09621712,0.0,0.09922817,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.1128818],"Consumer Discretionary":[0.10411548,0.1039613,0.10389853,0.09794719,0.0,0.10608833,0.0,0.10098781,0.0,0.10372806,0.0,0.19213653,0.0,0.0,0.1009827,0.09689957,0.10282209,0.09923213,0.0,0.2901622,0.29922903,0.21025849,0.0,0.19692728,0.0,0.09948764,0.10297376,0.30625345,0.19314569,0.09077047,0.0,0.10417765,0.19866459,0.20949647,0.28947086,0.19274371,0.0,0.20473292,0.09935035,0.11215149,0.0997904,0.0,0.29593838,0.0,0.31218711,0.48374768,0.0975645,0.1007213,0.08793774,0.09470827,0.0,0.10073541,0.0,0.0,0.0,0.10507734,0.0,0.28312988,0.0,0.11041848,0.19045531,0.0,0.40173495,0.10387861,0.0,0.0,0.41220131,0.09966041,0.0,0.08273913,0.30328893,0.19560643,0.21110447,0.09876818,0.10042594,0.207962,0.0,0.0,0.0,0.0,0.19862287,0.19054401,0.09350651,0.10389247,0.0,0.10301271,0.0,0.09805751,0.0,0.10235739,0.0,0.195854,0.0,0.1948598,0.0,0.0,0.20506235,0.10811482,0.20822237,0.40456243,0.10442969,0.09798195,0.29942926,0.10018031,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09656587,0.0,0.0,0.0,0.10182166,0.0,0.18695484,0.09980368,0.0,0.1384831,0.0,0.17773889],"Consumer Staples":[0.1092928,0.0,0.0,0.0,0.20689729,0.0,0.0,0.0,0.0,0.0,0.0,0.10217762,0.0,0.0,0.10357848,0.0,0.10171273,0.0,0.0,0.21056577,0.20740754,0.18523649,0.39908783,0.10213476,0.10016324,0.0,0.1047608,0.1942742,0.20349673,0.10240681,0.10117615,0.19826712,0.0979393,0.29167104,0.0,0.19838327,0.08453601,0.1072773,0.0,0.09517339,0.0,0.0,0.30423004,0.0976809,0.0958865,0.0,0.20207882,0.09701293,0.0922409,0.0,0.0,0.19961195,0.0,0.09994513,0.0,0.0,0.0,0.19439536,0.0,0.0,0.1022377,0.0,0.0,0.09911475,0.10579878,0.09670273,0.0,0.21584505,0.10010239,0.10820277,0.0,0.0,0.20672141,0.10158507,0.0,0.0,0.0,0.0,0.2958955,0.0,0.09173783,0.0,0.0,0.0,0.09858989,0.0,0.29619534,0.0,0.10205446,0.10071031,0.0,0.19217135,0.20094843,0.10729113,0.0,0.19504181,0.0,0.0,0.09668659,0.10006395,0.18820915,0.0,0.19717061,0.0,0.0,0.11604758,0.30494659,0.31456564,0.19491602,0.19990126,0.09769873,0.0,0.10651471,0.19033047,0.0,0.0,0.09077431,0.0,0.0,0.09959967,0.09303436,0.0,0.21874063],"Energy":[0.10259792,0.09784447,0.0,0.0,0.0,0.0,0.10602191,0.09771519,0.0,0.0,0.0,0.09267074,0.0,0.10960514,0.20076328,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10052734,0.0,0.0,0.10344719,0.0922612,0.0,0.0,0.0,0.0,0.0,0.10526688,0.0,0.0,0.0,0.10235129,0.0,0.0,0.0,0.0,0.0,0.10376598,0.10537917,0.09730638,0.0,0.20578576,0.0,0.0,0.0,0.3048606,0.0,0.11915335,0.0,0.0,0.20627691,0.0,0.0,0.0,0.0,0.0,0.0,0.10256539,0.09309582,0.0,0.10751493,0.10225453,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10082302,0.0,0.0,0.0,0.0,0.0,0.09915027,0.10362485,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.1112597,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09684361,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0],"Financials":[0.29882729,0.29554338,0.21066251,0.4071003,0.09992454,0.19887341,0.61564527,0.18943716,0.0,0.0984311,0.20062226,0.20552486,0.4039925,0.10191231,0.09928242,0.0,0.19504437,0.20257149,0.0,0.0,0.09997479,0.10497549,0.0,0.2008385,0.20624292,0.10077109,0.10098033,0.09914453,0.10098018,0.09175352,0.0,0.08973688,0.09906777,0.0,0.11060086,0.0,0.31612943,0.10469421,0.0,0.20981603,0.11163734,0.19507769,0.0,0.0,0.10167368,0.0,0.0,0.19454751,0.1019829,0.0,0.09962753,0.2011915,0.09785658,0.09982636,0.10485006,0.0,0.40510385,0.10768143,0.0,0.09827322,0.19375612,0.0,0.10297243,0.0,0.10277403,0.0,0.0,0.0,0.09956661,0.10787851,0.0,0.30127411,0.0,0.10046089,0.0,0.0,0.1034562,0.19728973,0.0,0.21064692,0.10123508,0.41167258,0.21917814,0.09928448,0.0,0.11013215,0.0,0.0,0.0,0.0,0.21245262,0.0,0.0,0.0,0.0,0.10301954,0.30974782,0.19916138,0.09524702,0.09644651,0.59801813,0.10355375,0.10137076,0.0982984,0.19341485,0.10296701,0.39707753,0.19165509,0.0976061,0.1015794,0.09661611,0.10549113,0.41680116,0.20091559,0.0,0.29929506,0.0,0.19302321,0.29598626,0.69732258,0.09751031,0.0,0.0],"Health Care":[0.10381283,0.10028629,0.20246465,0.0,0.20382161,0.28810022,0.09032377,0.0,0.11149674,0.09519251,0.0,0.0,0.0,0.10211447,0.10183677,0.0,0.09833928,0.09833623,0.30800227,0.22013424,0.10678818,0.08674778,0.0,0.09857298,0.0,0.0,0.0,0.19934261,0.28868854,0.11274316,0.47218062,0.0,0.09956988,0.19400177,0.08745354,0.3100455,0.09932569,0.10491218,0.09850583,0.09330915,0.21505734,0.0977633,0.0,0.20090063,0.10039916,0.09784879,0.1032154,0.29988624,0.0,0.39728139,0.19663235,0.09643196,0.0,0.20510966,0.18281208,0.0,0.20921172,0.10954921,0.11478117,0.0,0.10184567,0.51330828,0.0,0.19815312,0.10116262,0.39878888,0.2038958,0.30155146,0.29781628,0.1011602,0.19367399,0.09909044,0.18197849,0.0,0.0,0.0,0.0,0.40436624,0.0,0.19092314,0.10051263,0.09250188,0.0,0.0,0.40685726,0.29472111,0.0,0.10389353,0.3945589,0.10343506,0.48804344,0.0,0.40708623,0.10260434,0.19215118,0.0,0.09183875,0.095919,0.0,0.09560046,0.0,0.1050824,0.0,0.29718698,0.10389459,0.67534485,0.09441512,0.10390529,0.10940591,0.09741088,0.19755982,0.19349763,0.0,0.1071369,0.4125919,0.12513489,0.0,0.11157441,0.10486137,0.0,0.09340654,0.33202949,0.10795134],"Industrials":[0.09353365,0.19799086,0.18039422,0.09511616,0.29975935,0.0,0.0,0.19815767,0.0,0.21517779,0.0,0.30881544,0.29756772,0.20669435,0.0,0.40035947,0.1039994,0.09977159,0.58632605,0.0,0.18994422,0.0,0.21578659,0.0,0.10004709,0.30424408,0.30127345,0.0,0.0,0.10073931,0.0,0.19845515,0.29776049,0.0,0.20675162,0.0,0.09865478,0.19720066,0.0,0.20659039,0.20060208,0.49115467,0.09664914,0.3002364,0.19548077,0.09863848,0.09717153,0.20760577,0.20253076,0.0,0.0,0.09157052,0.2818303,0.29361379,0.20021794,0.20526389,0.09252979,0.09993037,0.09829452,0.10096001,0.10524673,0.0,0.29931154,0.19760487,0.09017079,0.19413196,0.19364409,0.0,0.1942928,0.28562113,0.4013138,0.19541224,0.0949067,0.0,0.40719101,0.09728915,0.5010759,0.0,0.0,0.09944034,0.10108355,0.09572396,0.0,0.19969966,0.30029447,0.19603781,0.09124846,0.09774087,0.10406977,0.0,0.29950394,0.19779022,0.0,0.59524474,0.29964185,0.60587353,0.39335108,0.19939948,0.29788339,0.0,0.10934303,0.0,0.10522963,0.19318907,0.10207074,0.10564056,0.10110757,0.185504,0.10330162,0.20820705,0.20398414,0.20452258,0.10687126,0.10214227,0.1898172,0.10266368,0.10437085,0.11322777,0.19889215,0.0,0.09690908,0.09162338,0.09989409],"Information Technology":[0.0,0.0,0.0,0.0,0.10364041,0.20347473,0.10141955,0.0,0.0,0.3906651,0.39387132,0.0,0.10177933,0.0771643,0.0,0.0,0.29643671,0.19751622,0.0,0.0,0.09665624,0.11941717,0.0,0.0,0.0,0.20142948,0.0,0.09837944,0.0,0.10330231,0.21844945,0.10238275,0.0,0.09586983,0.0,0.09786455,0.0,0.0,0.40390913,0.09279336,0.0,0.21600435,0.0,0.10458561,0.09706641,0.10755718,0.10550638,0.10022625,0.30515194,0.0,0.10360572,0.10467136,0.0944075,0.09804237,0.30696381,0.09252831,0.29315464,0.10312517,0.0,0.69034829,0.2161603,0.10984101,0.09341568,0.0,0.19232836,0.10344096,0.08800428,0.28000367,0.20395781,0.31439826,0.10172328,0.20861678,0.19921147,0.0,0.19119613,0.29588618,0.10239469,0.09349321,0.0,0.1020541,0.20151539,0.10686566,0.41034333,0.29498818,0.09845129,0.29609622,0.0,0.40474485,0.09773656,0.39615909,0.0,0.2118808,0.0,0.0,0.50820697,0.09606512,0.0,0.30822373,0.30196062,0.0,0.0,0.5969313,0.09656275,0.21435102,0.50139164,0.0,0.10245319,0.0,0.39711056,0.10002615,0.30383179,0.0,0.26497995,0.0,0.30203074,0.3710847,0.20167173,0.19812619,0.20877074,0.20307775,0.28750043,0.37520137,0.28279323],"Materials":[0.09135673,0.0,0.0,0.10131744,0.0,0.09813485,0.0865895,0.0,0.10209399,0.0,0.1085821,0.0,0.19666045,0.09805055,0.0,0.09287885,0.0,0.0,0.0,0.18924783,0.0,0.0,0.0,0.09547537,0.0,0.0,0.0,0.0,0.11259482,0.0,0.0,0.10659206,0.0,0.0,0.1011589,0.0993622,0.09668624,0.18750486,0.0,0.09740853,0.0,0.0,0.0,0.0,0.0,0.0,0.09692151,0.0,0.10371023,0.10478863,0.19739152,0.10084149,0.20704857,0.10191609,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09958912,0.0,0.10238608,0.2043605,0.09942055,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.20173704,0.10323223,0.09765406,0.0,0.0,0.10564878,0.0,0.0,0.0,0.19851036,0.0,0.0,0.0,0.09856008,0.10073777,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09645061,0.10401986,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10204922,0.10483292,0.0,0.09556016,0.0,0.10334504,0.0,0.0,0.0,0.0,0.0,0.0],"Real Estate":[0.0964633,0.20437371,0.0,0.29851891,0.0,0.10532845,0.0,0.41370218,0.19827262,0.0,0.19749161,0.09867481,0.0,0.20477286,0.29559037,0.40986211,0.10164541,0.19963346,0.10567168,0.08988996,0.0,0.0,0.28459824,0.30605112,0.41972966,0.19062051,0.0,0.10260576,0.10109405,0.10599603,0.20819379,0.2003884,0.10173109,0.10644125,0.20456423,0.0,0.0988582,0.09367788,0.1008319,0.09275766,0.18475996,0.0,0.0,0.09158603,0.0,0.10589366,0.0917561,0.0,0.0,0.40322171,0.09788229,0.0,0.19970371,0.1015466,0.10251971,0.29085787,0.0,0.0,0.68984962,0.0,0.0,0.18577375,0.0,0.0,0.10286388,0.0,0.0,0.10293941,0.0,0.0,0.0,0.0,0.10607747,0.0,0.0,0.10234268,0.09459612,0.0,0.10534215,0.19266585,0.103776,0.0,0.0903982,0.0,0.09580709,0.0,0.10677615,0.0,0.20084255,0.10102186,0.0,0.0,0.19685839,0.0,0.0,0.0,0.0,0.0,0.0,0.09437688,0.0,0.0,0.0,0.09679423,0.0,0.0,0.0,0.20436998,0.0,0.29287526,0.0,0.1009474,0.0,0.299465,0.0,0.0,0.19899273,0.10126299,0.09168579,0.0,0.09021583,0.0,0.0],"Utilities":[0.0,0.0,0.09819024,0.0,0.0,0.0,0.0,0.0,0.58813665,0.0,0.09943272,0.0,0.0,0.09968602,0.09796597,0.0,0.0,0.10293887,0.0,0.0,0.0,0.08860694,0.0,0.0,0.0,0.0,0.0966317,0.0,0.0,0.29228838,0.0,0.0,0.0,0.10251964,0.0,0.0,0.0,0.0,0.20356191,0.0,0.18815286,0.0,0.19941646,0.09963126,0.0,0.1063142,0.0,0.0,0.10644553,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10218857,0.09707469,0.0,0.0,0.09148783,0.0,0.20576675,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.69918586,0.09944988,0.09744045,0.0,0.20513929,0.49848051,0.0,0.0,0.10269191,0.08742355,0.0,0.0,0.0,0.50578006,0.0,0.0,0.19631629,0.0,0.20230363,0.19510695,0.0,0.0,0.0,0.0,0.0,0.0,0.09769007,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0976598,0.0,0.10030942,0.10008256,0.0,0.10000976,0.0,0.0,0.30084534,0.09583059,0.0,0.0,0.10294036,0.20114576,0.0]}},{"model":"Volatility Compression","period":"Monthly","size":25,"beta":0.9822871607053655,"alpha":0.008458620089980896,"se":0.02020209210254306,"sortino":0.9381560789937261,"calmar":0.3335407207737428,"turnover":[0.9990009990009989,1.9182352235942932,1.8407086087337894,1.8384556972143402,1.920257820165251,1.7589065102388062,1.8415331597759779,1.8411258171502047,1.6789353738330737,1.8404531988155093,1.6788583763041132,1.9980019980019985,1.758663415803989,1.7597952268457018,1.758663415803989,1.8396115952029044,1.6796188446681124,1.998001998001998,1.601458178934725,1.758663415803989,1.6788583763041134,1.7586634158039893,1.8428032934333058,1.6903997377851554,1.6788583763041134,1.6790206248033916,1.83845569721434,1.5217558209881494,1.6810703331791168,1.8384556972143402,1.8384556972143402,1.758663415803989,1.9980019980019983,1.8399824934817246,1.9182352235942934,1.998001998001998,1.6797479728170048,1.8384556972143402,1.8384556972143395,1.5234947751788275,1.5990405756546078,1.758663415803989,1.7619062738205362,1.7586634158039889,1.7586634158039889,1.519210010794387,1.7586634158039882,1.9182352235942934,1.8386607144533398,1.5990405756546076,1.83916640024183,1.8398723139898654,1.6003269397486677,1.9980019980019978,1.918235223594293,1.758663415803989,1.9182352235942934,1.8384556972143398,1.7586634158039889,1.998001998001998,1.5197852069358513,1.6044871734894144,1.918235223594293,1.7592292050748286,1.9980019980019976,1.8384573566336133,1.5233452604344508,1.758663415803989,1.8397770640118967,1.9182352235942937,1.6813222892234563,1.759065575243285,1.9182352235942934,1.7586634158039884,1.7587663127155204,1.918235223594293,1.8392073037833936,1.758663415803989,1.8384556972143402,1.9182352235942934,1.8384556972143398,1.758663415803989,1.842067823902435,1.842429356411573,1.9182352235942932,1.6798513650678604,1.8384556972143398,1.9182352235942932,1.7595124979875671,1.5992951026303133,1.8384556972143402,1.9182352235942932,1.6788583763041125,1.760531010515633,1.6813795202621236,1.9980019980019976,1.6031752418988552,1.679038095531236,1.758663415803989,1.7586646854216665,1.9182352235942932,1.9182352235942928,1.83845569721434,1.9182352235942934,1.9182352235942932,1.921491074959677,1.9182352235942932,1.998001998001998,1.998001998001998,1.8384556972143398,1.7598982679951858,1.6816602550179451,1.83845569721434,1.9182352235942934,1.9182352235942934,1.7586634158039893,1.8384556972143398,1.599040575654607,1.7586634158039893,1.760024626263626,1.842998687114351,1.7611771518093828,1.7590095116290698],"sectors":{"Communication Services":[0.07362925,0.0,0.12439921,0.0,0.03331594,0.11784901,0.0,0.0,0.0,0.039535,0.0,0.07549463,0.07864439,0.0,0.0,0.0,0.0,0.11599381,0.0,0.02843888,0.02010115,0.11778077,0.0,0.0,0.10658005,0.0,0.20021541,0.04093069,0.0,0.0,0.0,0.03884935,0.0,0.0,0.0,0.07993112,0.12217211,0.0,0.03750054,0.0,0.0,0.0,0.0391813,0.0,0.08266194,0.03919819,0.04000961,0.0,0.08511283,0.07856466,0.0,0.0414704,0.0,0.03948834,0.04057767,0.1175897,0.0,0.0,0.0,0.0,0.07832941,0.0,0.0,0.0,0.08145764,0.08257468,0.03982617,0.0,0.04137123,0.04363377,0.08155089,0.0820618,0.0,0.0,0.07842993,0.03807315,0.0,0.03992592,0.03998961,0.11837744,0.08008601,0.0,0.0,0.0,0.0,0.0,0.0,0.11928547,0.0,0.0,0.0,0.08723926,0.0,0.0,0.0,0.0,0.0,0.03567248,0.0,0.0,0.0,0.04385887,0.07739786,0.0,0.04055749,0.0,0.0395433,0.0,0.0,0.0,0.04051963,0.0,0.039578,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.04641079],"Consumer Discretionary":[0.08315903,0.20614914,0.08179668,0.07903409,0.08198391,0.12051785,0.07803807,0.20916155,0.08356431,0.08310391,0.08803323,0.11939651,0.0,0.12545133,0.12077213,0.0779128,0.12259081,0.124803,0.08356668,0.31396075,0.24808129,0.20560731,0.12006953,0.27506503,0.0,0.04057533,0.16169087,0.2430108,0.1572876,0.07780402,0.07892894,0.0411022,0.20272436,0.12520766,0.15788895,0.11561655,0.03962542,0.15727902,0.11816179,0.08679055,0.07968967,0.0,0.20147647,0.08325886,0.20661802,0.27354712,0.15899559,0.04019356,0.11652161,0.03810952,0.07766307,0.11946196,0.0811856,0.0,0.07950063,0.12799379,0.11514485,0.11399261,0.08420573,0.24145731,0.2307567,0.0,0.28232373,0.1635819,0.08123962,0.03738245,0.24884072,0.12034006,0.04126361,0.03277101,0.23747909,0.23879906,0.19697886,0.08067425,0.08185048,0.16236135,0.07855801,0.07546564,0.0,0.11895553,0.07862968,0.07557659,0.27714634,0.08001211,0.0,0.07893926,0.04023333,0.11790124,0.07518244,0.08329633,0.08072763,0.15305833,0.08352225,0.16057669,0.11688762,0.04427173,0.12193399,0.08367002,0.12425987,0.24197323,0.07693669,0.08038669,0.12047587,0.08419898,0.08284381,0.0,0.07689443,0.0,0.04174081,0.0,0.0,0.07927978,0.11956602,0.08049893,0.04096723,0.08095418,0.04294044,0.11708683,0.11807216,0.08142071,0.17383996,0.12107874,0.14028458],"Consumer Staples":[0.04390506,0.07991819,0.0424049,0.03710342,0.08019118,0.07991304,0.04025057,0.04118732,0.1602053,0.04054722,0.03989561,0.11854957,0.0,0.0,0.08230916,0.07737155,0.16912321,0.0,0.04182473,0.08372543,0.12473739,0.10756488,0.16042634,0.08238434,0.11755901,0.0,0.08319094,0.11562853,0.08329006,0.08232219,0.16207099,0.20112772,0.03931338,0.15281823,0.08205833,0.11672568,0.03347783,0.08313289,0.07975585,0.0388835,0.0,0.0,0.20569658,0.079778,0.03843674,0.0,0.19513008,0.03871371,0.03643696,0.08025621,0.0395797,0.20011142,0.04072284,0.03893529,0.0,0.0,0.12481343,0.27350313,0.0,0.03895997,0.07990647,0.0,0.12270746,0.07896,0.04165963,0.07523972,0.0,0.1691361,0.08196394,0.08440924,0.04229911,0.0,0.12855514,0.07895127,0.07895053,0.0,0.0,0.0,0.1971511,0.07980718,0.19342915,0.0,0.11063782,0.0,0.11806754,0.0,0.11864074,0.0389183,0.04096917,0.19731322,0.0,0.07769648,0.07819521,0.04219554,0.04065593,0.11869891,0.07329717,0.0,0.07809273,0.15402574,0.11150644,0.0,0.16067621,0.0,0.03985265,0.04770948,0.28328816,0.16570662,0.15416048,0.20395386,0.08174904,0.15885115,0.04288984,0.07460991,0.04012584,0.08415807,0.11481103,0.1574981,0.07627492,0.08036572,0.07928142,0.04029912,0.16895546],"Energy":[0.04121559,0.03887493,0.03997301,0.03893566,0.0,0.0,0.12263967,0.03797512,0.0,0.04238516,0.04061748,0.07682451,0.0,0.123537,0.08082481,0.0,0.03735251,0.0,0.0,0.07780064,0.0,0.0,0.07985685,0.04014048,0.04431216,0.08245432,0.07490221,0.0,0.0,0.0,0.0,0.04217606,0.08352202,0.04101645,0.0,0.0,0.11796967,0.0,0.08106824,0.07681788,0.0,0.07519266,0.04226304,0.08499948,0.07641955,0.0,0.08108422,0.0,0.03834853,0.0,0.12327669,0.08276079,0.08637183,0.04239336,0.07879879,0.12046188,0.0,0.0,0.0,0.0,0.0,0.04505603,0.08413514,0.11780292,0.03471274,0.04277313,0.15584715,0.0,0.03288111,0.0,0.0,0.0,0.0,0.0,0.0,0.03738076,0.03978172,0.0,0.0,0.0,0.0,0.0,0.04109131,0.15532574,0.03978226,0.03619069,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.03673721,0.04050354,0.08088311,0.0,0.0,0.0,0.04508671,0.04765762,0.0,0.03928672,0.0,0.0,0.0,0.03439845,0.0,0.0,0.0,0.0,0.03835371,0.0,0.0,0.04353487,0.03936067,0.0,0.04536776,0.0,0.03766289,0.09831267,0.0,0.02655972],"Financials":[0.12004477,0.15790044,0.12289943,0.36248154,0.03872969,0.12210628,0.37034867,0.11362728,0.12376928,0.04019892,0.19609839,0.15752797,0.32295127,0.20192125,0.15635305,0.08120984,0.1191316,0.12094161,0.15949637,0.0,0.08346149,0.0419394,0.07893322,0.15962517,0.15755199,0.12168821,0.1218729,0.15819983,0.11129477,0.07791578,0.0,0.03540474,0.07955902,0.12527103,0.08218153,0.03965394,0.2445378,0.08067704,0.03904272,0.24562236,0.084971,0.35749811,0.07859043,0.15873678,0.11914856,0.04647697,0.0,0.19599326,0.04028524,0.03992903,0.08102263,0.15973753,0.03935832,0.11808348,0.12174735,0.12102738,0.28382859,0.1626255,0.07721073,0.15790607,0.15891764,0.04110154,0.04065096,0.16260541,0.12185432,0.0790586,0.0,0.0,0.0823753,0.16559247,0.03520659,0.23686758,0.0,0.11911034,0.0,0.0,0.04082069,0.15777735,0.0,0.16819669,0.19623301,0.41214506,0.17410854,0.0809788,0.07744931,0.12158245,0.03884636,0.04138909,0.0798086,0.0,0.16499711,0.03761849,0.04066503,0.1175931,0.0,0.04077672,0.16060567,0.24029261,0.11720323,0.080024,0.47114407,0.12062648,0.11959504,0.07826414,0.11677549,0.16617087,0.28702344,0.15464166,0.15790458,0.12209107,0.15668334,0.08358743,0.33409123,0.16079926,0.08244051,0.15895109,0.07286796,0.15709182,0.19837207,0.39179386,0.08225554,0.11834068,0.0436491],"Health Care":[0.12496063,0.19673661,0.15866023,0.07602765,0.16852103,0.19586935,0.11256894,0.03943116,0.04420546,0.15786188,0.03908641,0.03997165,0.03876148,0.0397211,0.08281756,0.0,0.11671331,0.07804334,0.15744329,0.16823961,0.11776449,0.11307185,0.0,0.07580094,0.03602052,0.11653231,0.0,0.08085665,0.23888851,0.16599004,0.30833456,0.07809226,0.20261474,0.22822223,0.15536881,0.24189241,0.03933482,0.16398911,0.08121185,0.23322105,0.17083935,0.12493924,0.07283081,0.12232302,0.11664678,0.1196984,0.12315166,0.15873655,0.04184378,0.42842864,0.16144614,0.07741108,0.0,0.28304244,0.15366689,0.04020946,0.12505918,0.12114361,0.12972266,0.03967441,0.20122701,0.28585242,0.0,0.07763148,0.16039568,0.3257813,0.24252299,0.28182549,0.20116832,0.08143581,0.1604284,0.08265147,0.30282425,0.04053617,0.11417476,0.11829167,0.03794737,0.36013879,0.0,0.1906409,0.03979036,0.15075818,0.0,0.08372092,0.37844472,0.23949042,0.15919585,0.19938579,0.31289108,0.12499247,0.34986179,0.0,0.3304984,0.08936061,0.11784004,0.15596378,0.03651571,0.125604,0.03769951,0.03874098,0.20662373,0.11919888,0.08333397,0.24184011,0.12259846,0.35206085,0.03791345,0.16456228,0.07488473,0.11422972,0.11709386,0.15493165,0.04594581,0.12417986,0.20559013,0.13750749,0.04048156,0.04481459,0.1283958,0.0805863,0.07961759,0.21321997,0.13737226],"Industrials":[0.16048677,0.15726382,0.18978623,0.07996723,0.23555941,0.07578052,0.03936193,0.15446858,0.04093708,0.16359801,0.08080603,0.2894233,0.20076275,0.12456468,0.16229125,0.2827924,0.11547008,0.07789374,0.35793451,0.0,0.19805689,0.0,0.25243419,0.11995215,0.16517715,0.28199915,0.20053131,0.16191085,0.12470846,0.19655925,0.20030904,0.12384398,0.19876313,0.12205338,0.28077513,0.12286141,0.16243457,0.31862513,0.12246905,0.16232113,0.28898761,0.23840983,0.12317794,0.16280969,0.07835975,0.16223257,0.12057064,0.28664834,0.20012501,0.0434528,0.08014708,0.1594917,0.19331789,0.15343163,0.16204861,0.08189544,0.07734995,0.08341608,0.079444,0.07901367,0.04217318,0.08107621,0.15754044,0.11981107,0.0747815,0.1587278,0.14939281,0.0,0.23370506,0.19874818,0.16476257,0.16034973,0.08016944,0.1240018,0.28492162,0.20146356,0.32355755,0.04011217,0.0,0.12339116,0.07992177,0.07664633,0.04000714,0.15844703,0.15348718,0.15434514,0.07659739,0.03917489,0.04177821,0.04193111,0.19997341,0.27845938,0.08821218,0.43336614,0.28884429,0.44335292,0.39351906,0.27124356,0.32120229,0.16073254,0.0427874,0.08103063,0.08616296,0.31422125,0.14948664,0.24019883,0.04060088,0.31763173,0.08086856,0.12186263,0.15914381,0.16221598,0.08215187,0.08006994,0.34752999,0.04162245,0.08391275,0.12713437,0.23691487,0.04149948,0.12117659,0.11487729,0.11251992],"Information Technology":[0.03750589,0.0,0.07970863,0.07718714,0.15914192,0.12421307,0.16262271,0.08186878,0.0,0.2416264,0.19467566,0.04385845,0.118702,0.1025203,0.0,0.0,0.20092537,0.28136088,0.07487618,0.03644465,0.12484193,0.30282535,0.043305,0.0,0.12837108,0.16226259,0.0,0.07763792,0.07478159,0.12074829,0.08696903,0.12429834,0.11280103,0.08144197,0.0,0.20555822,0.12275716,0.08433281,0.16140952,0.07865033,0.0,0.12775583,0.15556272,0.15152682,0.16258928,0.23645127,0.16464351,0.20108389,0.24263635,0.04866151,0.15695897,0.07903105,0.07825746,0.16683025,0.24150825,0.15589975,0.19868824,0.08073564,0.16175629,0.40075934,0.16749995,0.21776093,0.23803424,0.03983348,0.16470511,0.15890942,0.16357016,0.23082964,0.19578605,0.24099552,0.12278248,0.19927036,0.20825973,0.07757296,0.11572615,0.24061414,0.15615126,0.11937169,0.0,0.08197591,0.29082778,0.20472838,0.24395455,0.36187396,0.11346903,0.33016622,0.07927046,0.27908053,0.24699613,0.1973856,0.12357765,0.16271825,0.04014459,0.12017071,0.35477329,0.11605283,0.17643017,0.24351733,0.32154239,0.083132,0.04334404,0.43600586,0.19297619,0.24215816,0.41002665,0.19385998,0.07323014,0.03418617,0.32359764,0.12439994,0.32419867,0.20274955,0.2511583,0.08502141,0.20112731,0.38706239,0.12294905,0.11978916,0.20465768,0.28667104,0.1985527,0.19053137,0.2026554],"Materials":[0.11295841,0.04050023,0.0,0.12608768,0.03973979,0.07781298,0.07416945,0.04079651,0.04047752,0.07771726,0.08455474,0.03957303,0.15731458,0.0381403,0.03629979,0.1931909,0.03871031,0.0,0.0,0.17047942,0.0419097,0.0,0.03669265,0.03899721,0.0,0.11674486,0.03951026,0.0,0.04608442,0.0,0.0,0.04205478,0.0,0.04061166,0.0398654,0.039085,0.03828955,0.07466246,0.0,0.03979667,0.0,0.07620433,0.0,0.0,0.03941599,0.04036353,0.03818926,0.07863069,0.11453038,0.04216574,0.07981934,0.03984853,0.12027654,0.0791512,0.08162026,0.03816812,0.03789486,0.0,0.0,0.04222923,0.04118964,0.03957891,0.07460803,0.04011233,0.11991576,0.0395529,0.0,0.0,0.0,0.0,0.0,0.0,0.03953731,0.0,0.12363147,0.0836824,0.07726016,0.0386273,0.0,0.04202199,0.0,0.03941416,0.0,0.07964145,0.04031561,0.0,0.0,0.08081731,0.0404406,0.07640808,0.03969138,0.0,0.0,0.0,0.0,0.0,0.03769823,0.0,0.0,0.0,0.0,0.07656158,0.08077679,0.0,0.0,0.0,0.0,0.03769818,0.04381692,0.03887602,0.0,0.04041533,0.08461893,0.08449727,0.03868412,0.03093164,0.083647,0.07382317,0.0,0.0,0.0,0.0,0.03952042],"Real Estate":[0.20213461,0.12265665,0.0822711,0.1231756,0.08207913,0.0859379,0.0,0.2814837,0.19612318,0.0371264,0.11667732,0.03938038,0.08286354,0.16415474,0.19885052,0.28752252,0.0799828,0.11982639,0.08389184,0.12091062,0.04104567,0.03896352,0.22828222,0.20803468,0.2051012,0.07774323,0.0,0.12182472,0.12009287,0.08286416,0.16338745,0.19808379,0.08070233,0.04246089,0.16217989,0.0,0.03914968,0.03730154,0.04029428,0.03789654,0.26352803,0.0,0.0,0.0782301,0.03921728,0.04093469,0.07822542,0.0,0.0,0.20043188,0.20008639,0.04067554,0.28373984,0.07864401,0.04053154,0.19675449,0.03722089,0.0,0.35177303,0.0,0.0,0.21839955,0.0,0.0,0.07987115,0.0,0.0,0.19786872,0.0,0.07441947,0.11558075,0.0,0.04367527,0.0,0.0,0.04065329,0.15918825,0.0434887,0.20622872,0.07663319,0.04108224,0.0,0.03746415,0.0,0.03817885,0.0,0.12357214,0.08404738,0.12090131,0.1224775,0.04117103,0.04073421,0.1875624,0.0,0.0,0.0,0.0,0.0,0.0,0.07539955,0.0,0.04233102,0.0393184,0.03931736,0.03785881,0.0,0.0,0.08425619,0.04391596,0.23307436,0.080713,0.03997897,0.0,0.2711194,0.0,0.0,0.19669917,0.08008929,0.0373125,0.0,0.03874113,0.04135737,0.0],"Utilities":[0.0,0.0,0.07810058,0.0,0.08073801,0.0,0.0,0.0,0.31071787,0.07629983,0.11955514,0.0,0.0,0.07998931,0.07948172,0.0,0.0,0.08113724,0.04096638,0.0,0.0,0.07224692,0.0,0.0,0.03932684,0.0,0.11808611,0.0,0.04357171,0.19579627,0.0,0.07496679,0.0,0.04089651,0.03968196,0.03867568,0.04025138,0.0,0.23908615,0.0,0.11198434,0.0,0.08122071,0.07833725,0.04048611,0.04109726,0.0,0.0,0.08415932,0.0,0.0,0.0,0.07676969,0.0,0.0,0.0,0.0,0.16458343,0.11588755,0.0,0.0,0.0711744,0.0,0.19966141,0.03940686,0.0,0.0,0.0,0.08948537,0.07799453,0.03991013,0.0,0.0,0.47915321,0.12231505,0.07747969,0.086735,0.12509244,0.55663057,0.0,0.0,0.0407313,0.07559015,0.0,0.0408055,0.03928581,0.36364373,0.0,0.04103246,0.15619568,0.0,0.1624756,0.15119995,0.0,0.04049529,0.0,0.0,0.0,0.0,0.12088525,0.0,0.0,0.0,0.0,0.0,0.0,0.12710775,0.04131718,0.07911033,0.04151241,0.03989865,0.03963645,0.0,0.03920402,0.0,0.03945202,0.24169104,0.07730491,0.0,0.0,0.1282224,0.16029547,0.08207234]}},{"model":"Volatility Compression","period":"Monthly","size":50,"beta":1.0061036751440564,"alpha":0.0019538179784489547,"se":0.01635525087850925,"sortino":0.9093771744729247,"calmar":0.3092361627872859,"turnover":[0.999000999000999,1.6405113086636187,1.680731291942469,1.7216416029244748,1.6053950031183453,1.650537195191784,1.8006533462267824,1.6422765609245775,1.559978097223821,1.7998894975948152,1.5205522268441607,1.7586634158039887,1.4427807840035467,1.323257883308257,1.6789779430601233,1.6800256050352218,1.5218512864495752,1.7590392026102457,1.4438009251547737,1.5599990690056498,1.5607249513526151,1.6809302655935086,1.6519963285481765,1.4549299361743762,1.641205151350245,1.5215972883645899,1.7187624910064758,1.5236475041825768,1.4504247806583315,1.6788583763041138,1.7203668540609858,1.7586634158039893,1.6415215180107576,1.800452193508523,1.7601526803063938,1.760803670430384,1.4447951786913817,1.7586634158039889,1.6814103124491384,1.52667868842565,1.4843729531485093,1.7193210259680625,1.6028524386537377,1.5212617867025744,1.5993252325504241,1.4434528307686938,1.690716258668385,1.7187624910064754,1.8389121624952527,1.5237111715521339,1.8005629594281203,1.7593182799383695,1.521468462992014,1.8387050105867018,1.561811321195601,1.4807140072137437,1.8388747438327089,1.7203139096773776,1.640905538526494,1.8783470545919587,1.483421888853818,1.524992171153756,1.9187756584994322,1.7587597622310318,1.719478004687208,1.6389510713143585,1.3666913411530013,1.6413430253191506,1.7596996785663266,1.8384556972143398,1.2858495922127962,1.5207208788944064,1.5215620902418405,1.5633768659120233,1.7193136794648598,1.7252877264629614,1.7595795224632749,1.7192241606660872,1.5596466580256796,1.8783470545919592,1.72049859423231,1.7189024333520198,1.8001598386874613,1.6482636835011153,1.6403819636017798,1.3647152686805133,1.644546231386164,1.599555473151979,1.5618460221734605,1.5593597949544813,1.6788583763041136,1.6008119813128134,1.678942188922231,1.6793523825347705,1.5237294222359974,1.83845569721434,1.4058427691340798,1.719493004697596,1.641454678290557,1.76116539762145,1.7604161020440732,1.7596333518481437,1.7995903276700596,1.6044777141493132,1.6788583763041132,1.5607698042315,1.842437844137519,1.998001998001998,1.9581202046035808,1.6849006715047077,1.6011499394721198,1.5608418970173916,1.7586634158039889,1.520678258715343,1.8783470545919585,1.5613519090298515,1.7985611510791368,1.5599694107602822,1.7220635231709878,1.480983273144798,1.76093951494933,1.563210909680565,1.7227090917477232],"sectors":{"Communication Services":[0.03650012,0.0,0.08385304,0.02112646,0.06064569,0.07748964,0.01957206,0.0,0.01909397,0.03774992,0.0,0.03778268,0.05966131,0.0,0.01912887,0.0,0.01922261,0.07821975,0.0,0.0144909,0.01028046,0.05807261,0.0,0.0,0.07189671,0.0,0.11913198,0.07800688,0.04147509,0.0,0.06320114,0.01928192,0.02183302,0.0,0.0,0.03986392,0.08094335,0.0,0.03827333,0.0,0.0,0.02232773,0.039105,0.0,0.04153889,0.0384506,0.02014755,0.0,0.0421531,0.03936298,0.0,0.02085978,0.01930623,0.01980033,0.0396962,0.05901025,0.0,0.0,0.02069466,0.01919062,0.06385791,0.0,0.0,0.0,0.06054121,0.04143532,0.06500631,0.01787628,0.02078562,0.04259297,0.06079756,0.07980404,0.08386718,0.0,0.05819005,0.01934568,0.0,0.05772448,0.04012982,0.05870635,0.08033171,0.0,0.0,0.04099263,0.02144417,0.03848007,0.02023912,0.06030175,0.0183173,0.0,0.0,0.06401424,0.0,0.0,0.0,0.0,0.0,0.03801488,0.02004541,0.0,0.0,0.06238598,0.03844977,0.01978292,0.02022783,0.0,0.01984895,0.0,0.01904583,0.0392879,0.04012782,0.0,0.04096544,0.02065813,0.0,0.0,0.01994379,0.0,0.01853034,0.0,0.02097626,0.0,0.02375101],"Consumer Discretionary":[0.08122528,0.18781498,0.06170184,0.03996225,0.08338496,0.08036299,0.14196821,0.20085301,0.06261284,0.12932825,0.0442168,0.07775268,0.03942346,0.12002899,0.10307564,0.05910832,0.1368905,0.12632789,0.08685536,0.27518425,0.22436947,0.14454139,0.1610591,0.1954202,0.01953092,0.05897874,0.16450266,0.22796663,0.19737499,0.09183637,0.12003297,0.16884935,0.22167899,0.1021599,0.0988509,0.14022162,0.08127575,0.13910437,0.10277192,0.14426745,0.1190344,0.10113155,0.20157347,0.10261175,0.12389524,0.19867996,0.115804,0.05895113,0.15483412,0.11960589,0.03895579,0.11800124,0.10008175,0.04024603,0.07888884,0.12185956,0.07704061,0.09428771,0.0419804,0.26309108,0.2137805,0.10073381,0.24305439,0.16201173,0.09816555,0.08018354,0.25486051,0.14487055,0.07550637,0.05374517,0.17346323,0.19956201,0.23990734,0.0987821,0.06021799,0.10222206,0.0387428,0.0780259,0.0852245,0.07875615,0.09910589,0.13695735,0.15854659,0.09986073,0.0,0.10029422,0.04115724,0.11854193,0.05850987,0.04159605,0.09864184,0.0768582,0.10215973,0.11937344,0.05878572,0.08206406,0.14109154,0.15849348,0.15870651,0.22145696,0.0777413,0.11758073,0.08123957,0.12529269,0.14177028,0.04304116,0.1344085,0.05778308,0.05831076,0.05819618,0.04064942,0.05949071,0.08033807,0.0772015,0.08054603,0.11798314,0.0599382,0.17810306,0.12416474,0.04072585,0.14606647,0.17532059,0.13746435],"Consumer Staples":[0.02176499,0.06066139,0.0609644,0.07617525,0.06096881,0.10120916,0.03960219,0.08292776,0.14101711,0.02022743,0.07799278,0.13936007,0.07943769,0.02012158,0.04116324,0.079036,0.14593858,0.0,0.02089538,0.10615574,0.21079039,0.08787091,0.11888272,0.10130205,0.09768543,0.0,0.10327485,0.05797114,0.04206601,0.1188022,0.10249883,0.16003525,0.03889849,0.13487937,0.08060721,0.07816709,0.03765787,0.08409975,0.09699016,0.05988652,0.04020126,0.0,0.12050428,0.08100768,0.07765776,0.02045855,0.17768295,0.03920724,0.01804582,0.05875632,0.04137599,0.12156726,0.0609639,0.01952301,0.0,0.0,0.10308484,0.15686285,0.12235156,0.01950442,0.03962219,0.0,0.08218341,0.09793581,0.08308476,0.05810389,0.0,0.14434344,0.0411801,0.16104653,0.0405425,0.0,0.08779276,0.09698324,0.07820623,0.03873359,0.04189846,0.04111213,0.21547408,0.07790566,0.11624153,0.03919168,0.09059008,0.01726903,0.07866814,0.03790257,0.09992489,0.0589502,0.07847025,0.15679795,0.04021485,0.03901527,0.03958493,0.05992005,0.02044688,0.07947706,0.09580723,0.07406996,0.03929118,0.09634166,0.07441496,0.0,0.1615638,0.09989616,0.05899574,0.06610218,0.15939834,0.12582804,0.11507326,0.14180252,0.04084122,0.1427969,0.04269576,0.0564148,0.0401,0.10282125,0.07770663,0.1154092,0.1559664,0.07890688,0.06150389,0.02015236,0.08646402],"Energy":[0.04013566,0.01949531,0.03870073,0.04095689,0.01917287,0.0203734,0.08149009,0.03546716,0.0,0.04006109,0.0204011,0.03844825,0.02043469,0.14468713,0.10241141,0.0198487,0.01898212,0.0,0.02124021,0.09372672,0.01772547,0.02174381,0.10099787,0.04061947,0.04102012,0.04107983,0.03730254,0.0,0.0378313,0.0,0.02051164,0.02093305,0.06315875,0.07959193,0.0,0.0,0.0798021,0.02030298,0.06442353,0.05804728,0.0,0.07551319,0.06081763,0.06309541,0.03840199,0.04135588,0.0408314,0.01941142,0.06046731,0.04364056,0.10380079,0.06333337,0.06258927,0.04092294,0.05891105,0.1003969,0.0,0.01932952,0.0,0.0,0.02000955,0.08228687,0.04219529,0.09963697,0.0556024,0.02146322,0.09501304,0.0,0.03688708,0.0,0.0,0.0,0.0,0.0,0.05802188,0.01899386,0.13874711,0.02125608,0.0,0.0,0.0,0.0,0.06089039,0.09798909,0.03953077,0.03741169,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.01834533,0.02037025,0.08215278,0.0,0.0,0.0,0.08713772,0.06552939,0.0,0.06019606,0.0,0.0,0.0,0.01726647,0.0,0.04213374,0.03876574,0.0,0.01926224,0.0,0.0,0.06088129,0.03799914,0.0,0.02254961,0.0,0.01883861,0.06711382,0.0,0.04161868],"Financials":[0.13789903,0.17518254,0.06190149,0.240425,0.05909794,0.15756333,0.26730984,0.07748745,0.16282276,0.02005368,0.13832609,0.13961452,0.18105425,0.12104341,0.13549534,0.09860662,0.06054134,0.11711165,0.12094872,0.05997698,0.06171345,0.06253453,0.07819058,0.15958126,0.25263021,0.12169273,0.09888217,0.14074974,0.15440085,0.09976906,0.09607289,0.13637378,0.0992209,0.12448543,0.14039442,0.07941756,0.18185165,0.11920515,0.11771709,0.14185299,0.14956317,0.25795922,0.07884212,0.17606843,0.11824392,0.10246514,0.041551,0.1569371,0.0575826,0.02000551,0.18006751,0.23738749,0.05941251,0.14005431,0.11988045,0.14078166,0.28351214,0.13990248,0.05832558,0.19834952,0.11682394,0.06005822,0.17996294,0.11933678,0.16173093,0.11979036,0.06005757,0.03875123,0.06327176,0.15892342,0.07846923,0.19829426,0.0,0.14030583,0.08162726,0.04097665,0.05903696,0.07866594,0.0,0.14541432,0.15713877,0.29238081,0.14959239,0.10059074,0.09783383,0.13928195,0.0194973,0.06010475,0.0976407,0.0611002,0.12047768,0.13589257,0.0411013,0.11574815,0.0616692,0.0990025,0.17913042,0.14260834,0.07807767,0.13861688,0.39265355,0.08064246,0.11791242,0.07654506,0.11537375,0.12316363,0.18197328,0.17638031,0.09763041,0.14466622,0.15837376,0.06239899,0.29164492,0.26162657,0.14519824,0.16226209,0.05439175,0.13768112,0.17878031,0.35773692,0.10471024,0.13861252,0.07687225],"Health Care":[0.21331331,0.19726581,0.21846765,0.11752055,0.12288626,0.24158889,0.12956688,0.0580013,0.04388334,0.17537664,0.05904513,0.09914339,0.04055714,0.09847961,0.08045769,0.06604269,0.12168697,0.0960043,0.15782979,0.14262174,0.09745472,0.11441197,0.01971432,0.09803983,0.03810662,0.1153782,0.03884829,0.098053,0.20213992,0.14698551,0.21138262,0.07760455,0.16193988,0.23512837,0.11709523,0.21862646,0.05844429,0.16066559,0.08304383,0.13635938,0.10598069,0.10371086,0.07680218,0.10096657,0.15727415,0.09990081,0.18537094,0.17780303,0.04808973,0.29250038,0.15863902,0.07759613,0.06256988,0.16204749,0.17970847,0.12592189,0.12101344,0.22503352,0.14467808,0.04060879,0.1835116,0.16327987,0.04164653,0.09892903,0.08069399,0.32711596,0.19504279,0.20452899,0.20118137,0.07940174,0.16385082,0.10306061,0.22779811,0.08015358,0.07546724,0.10100738,0.03916204,0.27484328,0.08682044,0.21423946,0.03981095,0.17264767,0.02020016,0.1211085,0.22845542,0.2029674,0.26142995,0.16018977,0.2153847,0.18700776,0.23606629,0.08137007,0.24436481,0.16815494,0.0957457,0.11574714,0.06212951,0.10332224,0.16854526,0.0790465,0.16314458,0.16318697,0.1419362,0.16234341,0.14220389,0.31228207,0.1221596,0.18302471,0.10060995,0.1169897,0.07697511,0.15283176,0.06183674,0.16743616,0.14291114,0.10903985,0.11976039,0.08412551,0.08690919,0.13957857,0.09725629,0.1507395,0.13626844],"Industrials":[0.17460455,0.07886591,0.17446647,0.11738609,0.25550567,0.05841282,0.04142745,0.21496841,0.06014036,0.16123766,0.16033625,0.2845007,0.20116702,0.10215267,0.12041899,0.35501744,0.13915869,0.22575042,0.33701041,0.06036063,0.13921656,0.10114584,0.16844325,0.13715526,0.16641576,0.36363287,0.15731833,0.15984573,0.10569758,0.16032194,0.1383269,0.10311638,0.15888008,0.08011441,0.18043853,0.14051357,0.18061254,0.22093874,0.10104058,0.23488353,0.16520425,0.17979497,0.08044676,0.2038102,0.14120865,0.11923735,0.10042933,0.3067558,0.21557398,0.10170106,0.11865585,0.26135508,0.23805844,0.19438576,0.12045364,0.08126136,0.07877455,0.06193907,0.15945922,0.11857394,0.05799149,0.10391297,0.09785294,0.12109853,0.07782957,0.11918683,0.13542909,0.06234573,0.19939182,0.16095119,0.14035734,0.15956877,0.08195636,0.16683133,0.2231382,0.18270285,0.28132641,0.07937443,0.01969661,0.16371098,0.13865513,0.11625786,0.14428863,0.11901194,0.19675443,0.13812681,0.05823399,0.06016532,0.12334879,0.06232336,0.2418938,0.19853536,0.08566126,0.33594777,0.30652379,0.32598955,0.33393129,0.15773986,0.21925138,0.15621702,0.06209362,0.12163846,0.1463597,0.19722967,0.15568184,0.19742991,0.06336289,0.27594592,0.12264391,0.11881398,0.15945432,0.14227987,0.09833701,0.11856265,0.22979161,0.04186886,0.10537718,0.10362564,0.21696971,0.10085218,0.13669191,0.15913654,0.13973221],"Information Technology":[0.07707299,0.06009296,0.11925282,0.11901418,0.15705687,0.1213814,0.14158815,0.081411,0.06259379,0.26038045,0.20165707,0.06322652,0.13929612,0.06984306,0.10027108,0.02082481,0.19842172,0.17939224,0.11391707,0.05853116,0.10277919,0.31707421,0.09798698,0.07842184,0.10640121,0.12095105,0.10284163,0.17632924,0.07325003,0.14155906,0.08523019,0.08104467,0.0947378,0.10032667,0.12403564,0.1660374,0.12002521,0.12214301,0.15733497,0.10378561,0.01887124,0.18191373,0.17921273,0.09683338,0.10342343,0.27879656,0.18496513,0.16272516,0.22199497,0.10337493,0.15764617,0.05939573,0.05897781,0.16458188,0.24009427,0.15598218,0.19871327,0.09977074,0.12152585,0.29984967,0.1591775,0.17429315,0.21706659,0.07990703,0.16314208,0.21287355,0.15800689,0.19261977,0.22355723,0.2072931,0.12403685,0.23782341,0.23661594,0.11796478,0.11806165,0.25436831,0.20180232,0.11582881,0.0,0.14440418,0.24881485,0.18325635,0.28254587,0.30334404,0.13823122,0.18745151,0.15256858,0.28066771,0.22548125,0.17638858,0.10310873,0.20230459,0.16100546,0.14259822,0.33428262,0.11706108,0.12743263,0.26712557,0.29822877,0.1029879,0.08234657,0.35512667,0.13396846,0.21823583,0.2879045,0.25798106,0.1155225,0.01721329,0.22105235,0.1242326,0.28241641,0.20152877,0.23683342,0.04261038,0.18068517,0.35150838,0.10158939,0.20439187,0.12297978,0.2428463,0.1577805,0.17677231,0.24814581],"Materials":[0.07633494,0.03878361,0.03951991,0.12457138,0.07938854,0.05731412,0.09694558,0.04202302,0.04062809,0.05886683,0.06353629,0.04108259,0.11790652,0.07854504,0.08004236,0.13582454,0.09782825,0.03828444,0.05778634,0.08686702,0.03574858,0.0,0.05885238,0.04351057,0.0440173,0.11985696,0.0391671,0.0,0.04065978,0.02013708,0.02001692,0.04026851,0.02118534,0.02029774,0.01986694,0.05669885,0.07948245,0.07525535,0.03945611,0.04101222,0.06445861,0.07764874,0.02097242,0.02031403,0.09951866,0.06050187,0.05832637,0.05871756,0.05672247,0.06313589,0.0598706,0.02004397,0.07972145,0.13859211,0.12160711,0.03823411,0.09789363,0.0,0.01991606,0.0211411,0.05988418,0.04000106,0.05755511,0.06282246,0.06032881,0.01984733,0.0365838,0.0,0.07449075,0.02109037,0.04174114,0.0,0.01998532,0.01741153,0.08428007,0.04252059,0.05899168,0.01925912,0.0,0.06013426,0.0,0.03885611,0.0,0.05965131,0.06105026,0.0,0.0,0.08013454,0.02021886,0.03815624,0.05922344,0.01894208,0.0,0.01956403,0.0,0.03995572,0.01863546,0.0195756,0.01785383,0.0,0.06183965,0.05717451,0.04012836,0.0,0.0,0.0,0.03785941,0.06022382,0.08042415,0.01940267,0.0,0.02029764,0.0623228,0.04234769,0.05944224,0.03504296,0.06249509,0.05694433,0.01886077,0.02051468,0.01916264,0.01929981,0.06768218],"Real Estate":[0.14114912,0.16205393,0.10183426,0.08244998,0.04108464,0.06268102,0.04052957,0.2068609,0.19478321,0.0390707,0.13615213,0.03986545,0.06125354,0.18512641,0.15836487,0.16569088,0.06132922,0.0987301,0.04191185,0.10208486,0.05945275,0.03845261,0.19587279,0.12604834,0.12325067,0.05842963,0.04044432,0.06107764,0.06065342,0.08241746,0.1226194,0.09831402,0.11846674,0.06178207,0.16027655,0.06116489,0.06051674,0.05828506,0.03963665,0.03950808,0.18816944,0.0,0.0195531,0.07730406,0.03937863,0.02003686,0.05653188,0.0,0.02083848,0.15791647,0.11926801,0.02045996,0.2200551,0.07984615,0.02016791,0.17655209,0.01865542,0.0,0.1753749,0.01969086,0.08534113,0.16676224,0.03848279,0.0,0.08009887,0.0,0.0,0.194664,0.0187889,0.05751275,0.05694317,0.0218869,0.02207698,0.01957586,0.02041108,0.10031326,0.09751673,0.08530127,0.17976791,0.05672864,0.11990116,0.0,0.01887079,0.04018199,0.05779575,0.05744677,0.12379035,0.06331519,0.0809773,0.10135052,0.07940565,0.06119121,0.15317332,0.02034807,0.04207331,0.05855011,0.04184193,0.01827698,0.0,0.0374293,0.0,0.04226422,0.07824567,0.08023075,0.05870179,0.0,0.01992788,0.08279695,0.04336262,0.11632532,0.06164456,0.10000021,0.02147782,0.19349417,0.06044427,0.02164782,0.19667874,0.058746,0.05784268,0.0,0.08038826,0.0618398,0.0],"Utilities":[0.0,0.01978355,0.03933739,0.02041198,0.06080776,0.02162323,0.0,0.0,0.21242452,0.05764733,0.09833637,0.03922315,0.05980825,0.0599721,0.0591705,0.0,0.0,0.04017921,0.04160486,0.0,0.04046896,0.05415212,0.0,0.01990118,0.03904505,0.0,0.09828613,0.0,0.04445102,0.13817131,0.0201065,0.09417854,0.0,0.06123412,0.07843458,0.01928866,0.03938804,0.0,0.15931183,0.04039694,0.14851694,0.0,0.12217033,0.0779885,0.05945867,0.02011643,0.01835946,0.01949155,0.10369743,0.0,0.02172027,0.0,0.03826365,0.0,0.02059207,0.0,0.0213121,0.20287412,0.1356937,0.0,0.0,0.1086718,0.0,0.15832165,0.07878181,0.0,0.0,0.0,0.04495899,0.05744275,0.11979816,0.0,0.0,0.26199175,0.14237835,0.09881578,0.04277549,0.14860856,0.37288664,0.0,0.0,0.02045218,0.0744751,0.0,0.08023601,0.06063702,0.22315858,0.05762883,0.08165098,0.17527935,0.02096773,0.12187642,0.1729492,0.0,0.06010253,0.0,0.0,0.02077308,0.0,0.08076606,0.02023638,0.0,0.0,0.02044351,0.01914038,0.0,0.12827218,0.02080387,0.09971303,0.08151717,0.13951738,0.09911291,0.06354803,0.01964797,0.0,0.01982651,0.20211884,0.03842366,0.01899608,0.0,0.10834972,0.09812657,0.04200104]}},{"model":"Volatility Compression","period":"Quarterly","size":10,"beta":1.0488010744592287,"alpha":0.015810016050031767,"se":0.02762735336668514,"sortino":0.9575436064035746,"calmar":0.3202238687379003,"turnover":[0.9990009990009989,0.0,0.0,1.9980019980019983,0.0,0.0,1.9980019980019985,0.0,0.0,1.9980019980019985,0.0,0.0,1.8400887733986784,0.0,0.0,1.7985611510791364,0.0,0.0,1.8218609599718885,0.0,0.0,1.998001998001998,0.0,0.0,1.5990405756546073,0.0,0.0,1.7985611510791373,0.0,0.0,1.7985611510791368,0.0,0.0,1.998001998001998,0.0,0.0,1.9980019980019983,0.0,0.0,1.9980019980019976,0.0,0.0,1.998001998001998,0.0,0.0,1.9980019980019983,0.0,0.0,1.998001998001998,0.0,0.0,1.998001998001998,0.0,0.0,1.9980019980019978,0.0,0.0,1.998001998001998,0.0,0.0,1.5990405756546073,0.0,0.0,1.9980019980019978,0.0,0.0,1.6356939778948505,0.0,0.0,1.9980019980019978,0.0,0.0,1.9980019980019985,0.0,0.0,1.7985611510791366,0.0,0.0,1.7985611510791366,0.0,0.0,1.998001998001998,0.0,0.0,1.9980019980019976,0.0,0.0,1.9980019980019983,0.0,0.0,1.9980019980019976,0.0,0.0,1.9980019980019978,0.0,0.0,1.9980019980019978,0.0,0.0,1.9980019980019976,0.0,0.0,1.9980019980019985,0.0,0.0,1.9980019980019985,0.0,0.0,1.8225047662280809,0.0,0.0,1.998001998001998,0.0,0.0,1.9980019980019978,0.0,0.0,1.9980019980019978,0.0,0.0,1.998001998001998,0.0,0.0],"sectors":{"Communication Services":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09680544,0.09979223,0.10290855,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.20475764,0.20709037,0.22587028,0.17381708,0.18232185,0.18136074,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10345836,0.09954935,0.09691749,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10494582,0.10448278,0.10657511,0.1026364,0.09847256,0.09889629,0.0,0.0,0.0,0.09029816,0.10122036,0.10335799,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09584731,0.0936102,0.10142187,0.10028184,0.09841028,0.09945909,0.0,0.0,0.0,0.0,0.0,0.0,0.19700316,0.18642146,0.18952807,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09621712,0.09478027,0.10053978,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0],"Consumer Discretionary":[0.10411548,0.10726609,0.10819601,0.09794719,0.0952483,0.0870585,0.0,0.0,0.0,0.10372806,0.10778019,0.10167554,0.0,0.0,0.0,0.09689957,0.125281,0.12818954,0.0,0.0,0.0,0.21025849,0.19989002,0.1742838,0.0,0.0,0.0,0.30625345,0.3107153,0.29282751,0.0,0.0,0.0,0.20949647,0.20885695,0.20579898,0.0,0.0,0.0,0.11215149,0.10974917,0.11189533,0.29593838,0.31452388,0.33353909,0.48374768,0.47508535,0.49878374,0.08793774,0.08823053,0.08685832,0.10073541,0.09918668,0.09866272,0.0,0.0,0.0,0.28312988,0.29218773,0.304625,0.19045531,0.18905447,0.18681462,0.10387861,0.11710816,0.12193372,0.41220131,0.4153055,0.43135311,0.08273913,0.08883833,0.0946253,0.21110447,0.19897199,0.20030489,0.207962,0.2057849,0.19595847,0.0,0.0,0.0,0.19054401,0.18382881,0.18920707,0.0,0.0,0.0,0.09805751,0.09609289,0.10898792,0.0,0.0,0.0,0.1948598,0.19624275,0.19786833,0.20506235,0.21401841,0.21655173,0.40456243,0.42471653,0.41802239,0.29942926,0.30826227,0.30744469,0.0,0.0,0.0,0.0,0.0,0.0,0.09656587,0.09370823,0.09724643,0.0,0.0,0.0,0.18695484,0.186358,0.1844813,0.1384831,0.15435647,0.1365654],"Consumer Staples":[0.1092928,0.11077999,0.11041142,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.18523649,0.1863246,0.19316651,0.10016324,0.09858679,0.09553249,0.1942742,0.1962975,0.19905274,0.10117615,0.1004116,0.10077129,0.29167104,0.29285095,0.28821145,0.08453601,0.10975786,0.11059124,0.09517339,0.09569987,0.10168988,0.30423004,0.28455348,0.27151839,0.0,0.0,0.0,0.0922409,0.09014946,0.09077238,0.19961195,0.2050216,0.2091417,0.0,0.0,0.0,0.19439536,0.1862574,0.17402518,0.1022377,0.09216807,0.09037481,0.09911475,0.09769214,0.0945046,0.0,0.0,0.0,0.10820277,0.10485172,0.11185396,0.20672141,0.22220581,0.22858227,0.0,0.0,0.0,0.2958955,0.30558536,0.2939392,0.0,0.0,0.0,0.09858989,0.09363084,0.09178656,0.0,0.0,0.0,0.0,0.0,0.0,0.10729113,0.10308611,0.10439333,0.0,0.0,0.0,0.10006395,0.09184137,0.0971273,0.19717061,0.19929312,0.19486271,0.11604758,0.11386981,0.11633268,0.19491602,0.19139216,0.20041133,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09303436,0.09176335,0.10054372],"Energy":[0.10259792,0.10630948,0.10160884,0.0,0.0,0.0,0.10602191,0.09076587,0.09290466,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10235129,0.0996614,0.09458076,0.0,0.0,0.0,0.10376598,0.10579007,0.10761895,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09309582,0.09649458,0.10414008,0.10225453,0.100493,0.10356691,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.1112597,0.10208584,0.09460722,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09684361,0.09175856,0.09274526,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0],"Financials":[0.29882729,0.3022692,0.30894948,0.4071003,0.40851225,0.42344702,0.61564527,0.62612116,0.6315614,0.0984311,0.09878751,0.09799407,0.4039925,0.41528794,0.40976222,0.0,0.0,0.0,0.0,0.0,0.0,0.10497549,0.10308456,0.10124049,0.20624292,0.21392591,0.21304556,0.09914453,0.09300567,0.09646962,0.0,0.0,0.0,0.0,0.0,0.0,0.31612943,0.29719505,0.29673688,0.20981603,0.2190878,0.213851,0.0,0.0,0.0,0.0,0.0,0.0,0.1019829,0.09593914,0.09321027,0.2011915,0.20065924,0.20138639,0.10485006,0.10471008,0.10691915,0.10768143,0.10977507,0.10991697,0.19375612,0.19477314,0.189038,0.0,0.0,0.0,0.0,0.0,0.0,0.10787851,0.10561577,0.10611742,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.41167258,0.41810634,0.42245517,0.0,0.0,0.0,0.0,0.0,0.0,0.21245262,0.21170258,0.22423742,0.0,0.0,0.0,0.30974782,0.30931299,0.30339232,0.09644651,0.08883171,0.08671735,0.10137076,0.09494487,0.09604908,0.10296701,0.1009636,0.1038248,0.0976061,0.10059932,0.09564927,0.10549113,0.10556898,0.10377143,0.0,0.0,0.0,0.19302321,0.1908615,0.1900717,0.09751031,0.09865403,0.10904651],"Health Care":[0.10381283,0.0918177,0.07949485,0.0,0.0,0.0,0.09032377,0.10884581,0.10623775,0.09519251,0.09552692,0.09417065,0.0,0.0,0.0,0.0,0.0,0.0,0.30800227,0.31388845,0.31963618,0.08674778,0.08985106,0.09794659,0.0,0.0,0.0,0.19934261,0.20272459,0.21173284,0.47218062,0.47050118,0.48115175,0.19400177,0.20143168,0.19942874,0.09932569,0.09132273,0.09181592,0.09330915,0.09033132,0.08626672,0.0,0.0,0.0,0.09784879,0.09682795,0.09127489,0.0,0.0,0.0,0.09643196,0.09971418,0.09768068,0.18281208,0.19528376,0.18485687,0.10954921,0.11113399,0.10763238,0.10184567,0.10723215,0.11107763,0.19815312,0.19243257,0.18727202,0.2038958,0.19962227,0.19025811,0.1011602,0.10124586,0.10026119,0.18197849,0.17494899,0.16803892,0.0,0.0,0.0,0.0,0.0,0.0,0.09250188,0.10090061,0.09864905,0.40685726,0.40611816,0.41017893,0.10389353,0.11114755,0.11799261,0.48804344,0.47784562,0.45609704,0.10260434,0.09578486,0.08978398,0.09183875,0.09428187,0.0956415,0.09560046,0.10188093,0.10461008,0.0,0.0,0.0,0.67534485,0.68036942,0.67080687,0.10940591,0.09974739,0.10014553,0.19349763,0.18921117,0.20176882,0.4125919,0.41663966,0.41155345,0.11157441,0.1076289,0.11929119,0.09340654,0.09218081,0.101377],"Industrials":[0.09353365,0.08825167,0.08763915,0.09511616,0.08733491,0.07708313,0.0,0.0,0.0,0.21517779,0.20996701,0.21527457,0.29756772,0.29633084,0.30525499,0.40035947,0.3804962,0.38692352,0.58632605,0.58910261,0.57370948,0.0,0.0,0.0,0.10004709,0.10667603,0.10771189,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09865478,0.1018325,0.10577512,0.20659039,0.20108146,0.20770319,0.09664914,0.09571812,0.09915976,0.09863848,0.09901379,0.09594368,0.20253076,0.20606294,0.21068729,0.09157052,0.08627765,0.08245322,0.20021794,0.19348909,0.18673297,0.09993037,0.09671386,0.10225389,0.10524673,0.0944803,0.09256312,0.19760487,0.19012982,0.19235111,0.19364409,0.19746297,0.18986976,0.28562113,0.29296396,0.28965779,0.0949067,0.09638247,0.09239274,0.09728915,0.09731167,0.09815075,0.0,0.0,0.0,0.09572396,0.1007599,0.09926746,0.30029447,0.30108446,0.29354874,0.09774087,0.09660157,0.10296262,0.29950394,0.3104518,0.31966553,0.59524474,0.60488628,0.60795436,0.39335108,0.38238672,0.38441444,0.0,0.0,0.0,0.10522963,0.09583067,0.09862198,0.10564056,0.10479717,0.10903566,0.10330162,0.11280544,0.11117763,0.20452258,0.20331458,0.19876411,0.1898172,0.18799074,0.19391871,0.11322777,0.11177419,0.10720507,0.09690908,0.09989869,0.0941951],"Information Technology":[0.0,0.0,0.0,0.0,0.0,0.0,0.10141955,0.06981847,0.07245687,0.3906651,0.38814614,0.38797662,0.10177933,0.08946014,0.08177447,0.0,0.0,0.0,0.0,0.0,0.0,0.11941717,0.12423357,0.1143162,0.0,0.0,0.0,0.09837944,0.09393443,0.09345399,0.21844945,0.22454808,0.22303727,0.09586983,0.09658627,0.1029645,0.0,0.0,0.0,0.09279336,0.09367247,0.09199722,0.0,0.0,0.0,0.10755718,0.11025477,0.10563236,0.30515194,0.30678972,0.30918361,0.10467136,0.10381884,0.10355263,0.30696381,0.3082043,0.32535193,0.10312517,0.10781428,0.10368396,0.2161603,0.22107152,0.22677383,0.0,0.0,0.0,0.08800428,0.08711627,0.0849521,0.31439826,0.30648436,0.29748434,0.19921147,0.20623009,0.20575767,0.29588618,0.29526212,0.28889968,0.0,0.0,0.0,0.10686566,0.10176329,0.09641261,0.09845129,0.09824591,0.09829262,0.40474485,0.40923043,0.38331595,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09656275,0.1016162,0.10071483,0.0,0.0,0.0,0.39711056,0.39870843,0.39623186,0.0,0.0,0.0,0.30203074,0.29926638,0.29966598,0.19812619,0.2107039,0.20619945,0.28750043,0.2693952,0.27915094],"Materials":[0.09135673,0.09121754,0.08992497,0.10131744,0.10936976,0.11426514,0.0865895,0.10444869,0.09683932,0.0,0.0,0.0,0.19666045,0.19892107,0.20320832,0.09287885,0.0959279,0.0925306,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09668624,0.09982742,0.1010472,0.09740853,0.10017135,0.09744402,0.0,0.0,0.0,0.0,0.0,0.0,0.10371023,0.11045049,0.10544902,0.10084149,0.10083902,0.10054754,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10238608,0.10365605,0.10470419,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10323223,0.10895086,0.10562209,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09856008,0.10050611,0.09721283,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10401986,0.1052726,0.10176694,0.0,0.0,0.0,0.0,0.0,0.0,0.10204922,0.10324687,0.10372293,0.09556016,0.09610322,0.09486186,0.0,0.0,0.0,0.0,0.0,0.0],"Real Estate":[0.0964633,0.10208834,0.11377527,0.29851891,0.29953478,0.29814621,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.40986211,0.3982949,0.39235634,0.10567168,0.09700895,0.10665434,0.0,0.0,0.0,0.41972966,0.39848942,0.40234932,0.10260576,0.10332251,0.1064633,0.20819379,0.20453914,0.19503968,0.10644125,0.10260055,0.10604229,0.0988582,0.10085369,0.10253539,0.09275766,0.09020655,0.08915264,0.0,0.0,0.0,0.10589366,0.11180538,0.10396303,0.0,0.0,0.0,0.0,0.0,0.0,0.10251971,0.09984023,0.0972428,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10607747,0.10126064,0.1049235,0.10234268,0.10470263,0.10760493,0.10534215,0.10468506,0.10233111,0.0,0.0,0.0,0.09580709,0.10092062,0.10619314,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09437688,0.0940449,0.09906261,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.1009474,0.10917032,0.10034162,0.0,0.0,0.0,0.10126299,0.10075707,0.0991251,0.09021583,0.08788716,0.06545615],"Utilities":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.08860694,0.08952582,0.09317613,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.10251964,0.09767359,0.09755404,0.0,0.0,0.0,0.0,0.0,0.0,0.19941646,0.19941445,0.18816382,0.1063142,0.10701276,0.10440229,0.10644553,0.10237773,0.10383911,0.0,0.0,0.0,0.0,0.0,0.0,0.10218857,0.09611766,0.09786262,0.0,0.0,0.0,0.20576675,0.20248668,0.19509428,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09744045,0.09437761,0.10234222,0.49848051,0.49131929,0.5042706,0.10269191,0.09464105,0.09400864,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.09769007,0.09659873,0.09985305,0.0,0.0,0.0,0.0,0.0,0.0,0.0976598,0.09674727,0.09638438,0.10008256,0.10402129,0.1016394,0.0,0.0,0.0,0.09583059,0.09191644,0.0936262,0.10294036,0.10586431,0.11366518]}},{"model":"Volatility Compression","period":"Quarterly","size":25,"beta":1.0474527000741258,"alpha":0.010294866690635635,"se":0.01945604314582475,"sortino":0.9520469170078786,"calmar":0.29690833844619224,"turnover":[0.9990009990009989,0.0,0.0,1.6010985678879126,0.0,0.0,1.9182352235942937,0.0,0.0,1.9240762557786817,0.0,0.0,1.7741790322429254,0.0,0.0,1.4503514320653186,0.0,0.0,1.8460727301450073,0.0,0.0,1.9182352235942932,0.0,0.0,1.6088016409933006,0.0,0.0,1.7689429283388425,0.0,0.0,1.8390106256121956,0.0,0.0,1.9203376165636268,0.0,0.0,1.7594228123344946,0.0,0.0,1.8460936971465636,0.0,0.0,1.8414777588860656,0.0,0.0,1.8384556972143398,0.0,0.0,1.9182352235942934,0.0,0.0,1.9182352235942932,0.0,0.0,1.7621397853152567,0.0,0.0,1.9209397774340897,0.0,0.0,1.7586634158039893,0.0,0.0,1.8440404662086753,0.0,0.0,1.7749805307414375,0.0,0.0,1.83845569721434,0.0,0.0,1.9980019980019976,0.0,0.0,1.9182352235942934,0.0,0.0,1.8384556972143398,0.0,0.0,1.998001998001998,0.0,0.0,1.9980019980019983,0.0,0.0,1.758663415803989,0.0,0.0,1.9182412460888396,0.0,0.0,1.9182352235942934,0.0,0.0,1.4586460655454598,0.0,0.0,1.847241676715894,0.0,0.0,1.7587902268512816,0.0,0.0,1.8384556972143402,0.0,0.0,1.852379614612197,0.0,0.0,1.9980019980019978,0.0,0.0,1.9319124954877993,0.0,0.0,1.9182352235942932,0.0,0.0,1.7721969458831246,0.0,0.0],"sectors":{"Communication Services":[0.07362925,0.07041181,0.06980315,0.0,0.0,0.0,0.0,0.0,0.0,0.039535,0.04027086,0.04166675,0.07864439,0.07906434,0.07471819,0.0,0.0,0.0,0.0,0.0,0.0,0.11778077,0.1245935,0.13557266,0.10658005,0.11008238,0.1092431,0.04093069,0.04098951,0.04142946,0.0,0.0,0.0,0.0,0.0,0.0,0.12217211,0.12330759,0.11785222,0.0,0.0,0.0,0.0391813,0.0380658,0.03607457,0.03919819,0.03870002,0.03736752,0.08511283,0.08469134,0.07763738,0.0414704,0.04050665,0.04076627,0.04057767,0.03935931,0.03926739,0.0,0.0,0.0,0.07832941,0.07643928,0.07689963,0.0,0.0,0.0,0.03982617,0.03777263,0.03952921,0.04363377,0.04390163,0.04509092,0.0,0.0,0.0,0.03807315,0.03690609,0.04051746,0.03998961,0.03991718,0.04016268,0.0,0.0,0.0,0.0,0.0,0.0,0.11928547,0.11062533,0.10761907,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.07739786,0.07850334,0.08335201,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0],"Consumer Discretionary":[0.08315903,0.08319345,0.08613445,0.07903409,0.08255778,0.08171391,0.07803807,0.07784637,0.07876217,0.08310391,0.08859817,0.0839563,0.0,0.0,0.0,0.0779128,0.09042902,0.0944538,0.08356668,0.08906155,0.09013579,0.20560731,0.1994261,0.18761711,0.0,0.0,0.0,0.2430108,0.2512437,0.23835481,0.07892894,0.07516188,0.07325766,0.12520766,0.12636956,0.1236878,0.03962542,0.0395116,0.03856567,0.08679055,0.08619603,0.08596072,0.20147647,0.20837931,0.21717659,0.27354712,0.2679801,0.27508432,0.11652161,0.11643605,0.11487806,0.11946196,0.11746289,0.12060199,0.07950063,0.0770103,0.07515177,0.11399261,0.11948641,0.12431878,0.2307567,0.23470809,0.23222681,0.1635819,0.16897993,0.17724384,0.24884072,0.24664978,0.25779576,0.03277101,0.03546508,0.03722838,0.19697886,0.19687658,0.20058721,0.16236135,0.15778475,0.1516705,0.0,0.0,0.0,0.07557659,0.07242321,0.07505264,0.0,0.0,0.0,0.11790124,0.12059813,0.12501784,0.08072763,0.08270858,0.08265783,0.16057669,0.15734246,0.15900142,0.12193399,0.12112329,0.12180933,0.24197323,0.25535585,0.24873972,0.12047587,0.12210564,0.12388461,0.0,0.0,0.0,0.04174081,0.04300083,0.0434737,0.07927978,0.08114514,0.079718,0.04096723,0.02881027,0.02965511,0.11708683,0.11724187,0.11382516,0.17383996,0.17963526,0.17798571],"Consumer Staples":[0.04390506,0.04341254,0.0429291,0.03710342,0.03948148,0.04220338,0.04025057,0.0432059,0.04310727,0.04054722,0.0396384,0.03935482,0.0,0.0,0.0,0.07737155,0.08059995,0.0817984,0.04182473,0.04547798,0.04949126,0.10756488,0.10886857,0.11423684,0.11755901,0.11195498,0.1123809,0.11562853,0.11792199,0.11929864,0.16207099,0.16243765,0.15980128,0.15281823,0.15160809,0.15044791,0.03347783,0.04422783,0.04519137,0.0388835,0.03817704,0.03959776,0.20569658,0.19675047,0.18697818,0.0,0.0,0.0,0.03643696,0.0364708,0.03732712,0.20011142,0.19987151,0.19691819,0.0,0.0,0.0,0.27350313,0.27356055,0.26514806,0.07990647,0.07595332,0.07857775,0.07896,0.07834086,0.07685581,0.0,0.0,0.0,0.08440924,0.08322027,0.08568249,0.12855514,0.13390332,0.13647751,0.0,0.0,0.0,0.1971511,0.20270797,0.19540592,0.0,0.0,0.0,0.11806754,0.1196424,0.12010751,0.0389183,0.03532433,0.03662749,0.0,0.0,0.0,0.04219554,0.04055666,0.04200102,0.07329717,0.07456918,0.07553819,0.15402574,0.14906473,0.15802607,0.16067621,0.15518035,0.1555035,0.04770948,0.04831578,0.0492211,0.15416048,0.15349368,0.15692338,0.15885115,0.15915984,0.15575418,0.04012584,0.04199458,0.04200381,0.1574981,0.15483017,0.15789857,0.07928142,0.07971035,0.08455373],"Energy":[0.04121559,0.04166063,0.03950656,0.03893566,0.03990539,0.04054157,0.12263967,0.11562882,0.11932544,0.04238516,0.04269156,0.04325098,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.04431216,0.0466784,0.04722931,0.0,0.0,0.0,0.0,0.0,0.0,0.04101645,0.04036183,0.04091813,0.11796967,0.11559891,0.11222092,0.07681788,0.07435845,0.07450046,0.04226304,0.04383167,0.04421254,0.0,0.0,0.0,0.03834853,0.03816989,0.03927811,0.08276079,0.09286837,0.09807144,0.07879879,0.07709414,0.07065847,0.0,0.0,0.0,0.0,0.0,0.0,0.11780292,0.11356017,0.11645584,0.15584715,0.15356202,0.14715266,0.0,0.0,0.0,0.0,0.0,0.0,0.03738076,0.03405879,0.03177814,0.0,0.0,0.0,0.0,0.0,0.0,0.03978226,0.03572813,0.03284872,0.0,0.0,0.0,0.0,0.0,0.0,0.03673721,0.0338297,0.03185181,0.0,0.0,0.0,0.04508671,0.04141858,0.03737481,0.03928672,0.0359647,0.0367853,0.0,0.0,0.0,0.0,0.0,0.0,0.03835371,0.03736971,0.03772266,0.04353487,0.04365203,0.04424498,0.04536776,0.04421064,0.04246519,0.09831267,0.09178048,0.06980732],"Financials":[0.12004477,0.11845345,0.12012275,0.36248154,0.35323402,0.35407736,0.37034867,0.3610292,0.3576978,0.04019892,0.03986541,0.03967692,0.32295127,0.33236267,0.33415512,0.08120984,0.07857865,0.07677019,0.15949637,0.15650862,0.15239912,0.0419394,0.04133442,0.04050724,0.15755199,0.16110956,0.16078021,0.15819983,0.14850814,0.15360283,0.0,0.0,0.0,0.12527103,0.12499712,0.12478487,0.2445378,0.2350052,0.23696728,0.24562236,0.24768628,0.24822319,0.07859043,0.07845542,0.07849097,0.04647697,0.04829018,0.04747878,0.04028524,0.03881306,0.03832962,0.15973753,0.15679033,0.15700514,0.12174735,0.12277379,0.12477473,0.1626255,0.16321171,0.16418844,0.15891764,0.15174591,0.1494745,0.16260541,0.16692108,0.17039849,0.0,0.0,0.0,0.16559247,0.15986996,0.16222323,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.41214506,0.43148851,0.43589828,0.07744931,0.08136704,0.08034677,0.04138909,0.04028964,0.0403043,0.16499711,0.15789326,0.16488484,0.1175931,0.11729558,0.11357469,0.16060567,0.16753141,0.16461658,0.080024,0.07451801,0.07153781,0.11959504,0.12260809,0.12311083,0.16617087,0.16018836,0.16555716,0.15790458,0.15967245,0.15316312,0.08358743,0.08355782,0.0826389,0.08244051,0.08183162,0.08505296,0.15709182,0.15846064,0.15728397,0.08225554,0.08391208,0.09137112],"Health Care":[0.12496063,0.12063577,0.11511544,0.07602765,0.07759377,0.07775908,0.11256894,0.11852956,0.11738147,0.15786188,0.15729089,0.15435759,0.03876148,0.0368687,0.03781212,0.0,0.0,0.0,0.15744329,0.16156213,0.16388627,0.11307185,0.11357155,0.11234102,0.03602052,0.03442672,0.03501837,0.08085665,0.08381749,0.08626885,0.30833456,0.30459158,0.31141706,0.22822223,0.23647567,0.2318799,0.03933482,0.03679924,0.03751914,0.23322105,0.23859878,0.23863649,0.07283081,0.07416077,0.07124919,0.1196984,0.11560037,0.11013165,0.04184378,0.0356224,0.03524268,0.07741108,0.07965744,0.07581686,0.15366689,0.15906885,0.15712886,0.12114361,0.11973406,0.12082782,0.20122701,0.20808474,0.21292763,0.07763148,0.07562904,0.07337277,0.24252299,0.25337434,0.24389283,0.08143581,0.0822321,0.08211342,0.30282425,0.29262526,0.28263931,0.11829167,0.11948839,0.11856725,0.0,0.0,0.0,0.15075818,0.1464632,0.14029083,0.37844472,0.3757314,0.3815761,0.19938579,0.20143095,0.20817187,0.34986179,0.35073248,0.33518226,0.08936061,0.08933542,0.07949243,0.03651571,0.0382216,0.03795338,0.03874098,0.04133545,0.04132646,0.08333397,0.08653223,0.08393921,0.35206085,0.36793146,0.36017744,0.07488473,0.07273788,0.07310386,0.15493165,0.15691534,0.16387506,0.20559013,0.21296531,0.20618661,0.04481459,0.0438051,0.04884227,0.07961759,0.08387456,0.08777958],"Industrials":[0.16048677,0.17121557,0.17077997,0.07996723,0.07557034,0.07374757,0.03936193,0.04487226,0.04349277,0.16359801,0.16214055,0.16725094,0.20076275,0.19405957,0.20103849,0.2827924,0.27288303,0.27276422,0.35793451,0.34702627,0.33550668,0.0,0.0,0.0,0.16517715,0.16723144,0.1624359,0.16191085,0.15582374,0.15693189,0.20030904,0.20249925,0.20581601,0.12205338,0.11729475,0.11898082,0.16243457,0.16168065,0.16599901,0.16232113,0.16136024,0.16284179,0.12317794,0.12208125,0.12207079,0.16223257,0.16363253,0.16293865,0.20012501,0.20559926,0.20776998,0.1594917,0.15705222,0.15556671,0.16204861,0.1575913,0.15562221,0.08341608,0.08299749,0.08358883,0.04217318,0.03818047,0.03867105,0.11981107,0.11837887,0.1183742,0.14939281,0.15201193,0.14603416,0.19874818,0.20206375,0.19750348,0.08016944,0.08007757,0.07834789,0.20146356,0.20337034,0.20564586,0.0,0.0,0.0,0.07664633,0.08074847,0.08122474,0.15348718,0.15727114,0.14978691,0.03917489,0.03749623,0.03935689,0.19997341,0.20420442,0.21349024,0.43336614,0.44118464,0.45286618,0.39351906,0.38636831,0.38157608,0.16073254,0.16220596,0.16360339,0.08616296,0.08001517,0.08044161,0.24019883,0.23128509,0.23053728,0.08086856,0.08411846,0.08268758,0.16221598,0.1573933,0.15706009,0.34752999,0.35053845,0.35398966,0.12713437,0.12504247,0.12277113,0.12117659,0.1239473,0.1192346],"Information Technology":[0.03750589,0.03960915,0.04108683,0.07718714,0.07839615,0.07790518,0.16262271,0.15588373,0.16159087,0.2416264,0.23804695,0.23585269,0.118702,0.11827534,0.1136437,0.0,0.0,0.0,0.07487618,0.07391012,0.07826262,0.30282535,0.29821779,0.29380904,0.12837108,0.13728728,0.13677166,0.07763792,0.07489934,0.07597065,0.08696903,0.08949223,0.08843754,0.08144197,0.08008638,0.08294535,0.12275716,0.122328,0.12196964,0.07865033,0.07767674,0.07757935,0.15556272,0.15565253,0.16644477,0.23645127,0.24462228,0.25014618,0.24263635,0.24164584,0.24651312,0.07903105,0.07663756,0.07703555,0.24150825,0.24590997,0.25523499,0.08073564,0.08154731,0.07821868,0.16749995,0.17382866,0.17078519,0.03983348,0.04048932,0.03730996,0.16357016,0.1566293,0.16559538,0.24099552,0.24478072,0.23598126,0.20825973,0.21958593,0.22027541,0.24061414,0.24422672,0.24009241,0.0,0.0,0.0,0.20472838,0.19437214,0.19143412,0.11346903,0.11296145,0.11668505,0.27908053,0.29160781,0.27616637,0.12357765,0.12317808,0.12510848,0.12017071,0.12045555,0.12121245,0.17643017,0.17397432,0.18383443,0.083132,0.08289368,0.08365444,0.19297619,0.20068171,0.19431623,0.19385998,0.19227932,0.19450703,0.32359764,0.3276473,0.33195716,0.20274955,0.19558573,0.1988909,0.20112731,0.19999771,0.20009592,0.11978916,0.12855124,0.12818872,0.1985527,0.19077373,0.19578797],"Materials":[0.11295841,0.10496251,0.10425729,0.12608768,0.13132436,0.13223382,0.07416945,0.08300416,0.07864222,0.07771726,0.08044199,0.08740193,0.15731458,0.15710652,0.15612498,0.1931909,0.19055671,0.18887498,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.04061166,0.04241646,0.04560595,0.03828955,0.04022628,0.04129135,0.03979667,0.03996083,0.03794444,0.0,0.0,0.0,0.04036353,0.03859724,0.03691045,0.11453038,0.11945222,0.11767235,0.03984853,0.03909401,0.03846065,0.08162026,0.08128638,0.08355071,0.0,0.0,0.0,0.04118964,0.04105951,0.04043743,0.04011233,0.04073846,0.04102288,0.0,0.0,0.0,0.0,0.0,0.0,0.03953731,0.03598103,0.03872114,0.0836824,0.08649197,0.08527766,0.0,0.0,0.0,0.03941416,0.03721865,0.03880906,0.04031561,0.03596013,0.03587869,0.08081731,0.07788543,0.07919823,0.03969138,0.03931358,0.03724137,0.0,0.0,0.0,0.03769823,0.03821189,0.03467201,0.0,0.0,0.0,0.08077679,0.07966834,0.08017399,0.0,0.0,0.0,0.04381692,0.04089253,0.04009538,0.04041533,0.04204845,0.04218765,0.03868412,0.04021002,0.03877095,0.07382317,0.07343793,0.07437692,0.0,0.0,0.0],"Real Estate":[0.20213461,0.20644513,0.21026445,0.1231756,0.12193672,0.11981813,0.0,0.0,0.0,0.0371264,0.03511531,0.03458624,0.08286354,0.08226287,0.08250741,0.28752252,0.28695263,0.28533841,0.08389184,0.0820732,0.0830317,0.03896352,0.04073931,0.04171271,0.2051012,0.19339942,0.19849434,0.12182472,0.12679609,0.12814287,0.16338745,0.16581741,0.16127044,0.04246089,0.04118391,0.04205793,0.03914968,0.04063982,0.04189948,0.03789654,0.03598562,0.03471579,0.0,0.0,0.0,0.04093469,0.04219295,0.03988696,0.0,0.0,0.0,0.04067554,0.04005902,0.03975721,0.04053154,0.03990596,0.03861086,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.07441947,0.07341659,0.077053,0.04367527,0.0409503,0.04295153,0.04065329,0.04127932,0.04298755,0.20622872,0.20368501,0.20129008,0.0,0.0,0.0,0.03817885,0.04010361,0.04241138,0.08404738,0.08474213,0.08753795,0.04117103,0.0419696,0.04143497,0.0,0.0,0.0,0.0,0.0,0.0,0.07539955,0.07402779,0.07631977,0.0393184,0.03874042,0.03849273,0.0,0.0,0.0,0.04391596,0.03996921,0.03953767,0.03997897,0.04446084,0.04081235,0.0,0.0,0.0,0.08008929,0.07805362,0.07612813,0.03874113,0.03825593,0.02971784],"Utilities":[0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.07629983,0.0758999,0.07264485,0.0,0.0,0.0,0.0,0.0,0.0,0.04096638,0.04438012,0.04728657,0.07224692,0.07324877,0.07420339,0.03932684,0.03782983,0.0376462,0.0,0.0,0.0,0.0,0.0,0.0,0.04089651,0.03920622,0.03869136,0.04025138,0.04067489,0.04052391,0.0,0.0,0.0,0.08122071,0.08262278,0.07730238,0.04109726,0.04038432,0.04005549,0.08415932,0.08309913,0.08535157,0.0,0.0,0.0,0.0,0.0,0.0,0.16458343,0.15946247,0.16370939,0.0,0.0,0.0,0.19966141,0.19696226,0.18896622,0.0,0.0,0.0,0.07799453,0.07504989,0.07712383,0.0,0.0,0.0,0.07747969,0.07639363,0.08346318,0.55663057,0.55368984,0.56314132,0.0407313,0.03728582,0.03729034,0.0408055,0.04123471,0.04035886,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.12088525,0.11917996,0.11941753,0.0,0.0,0.0,0.0,0.0,0.0,0.07911033,0.07846766,0.07905815,0.03963645,0.04236384,0.04134021,0.0,0.0,0.0,0.07730491,0.07636632,0.07821993,0.1282224,0.12811031,0.14376213]}},{"model":"Volatility Compression","period":"Quarterly","size":50,"beta":1.0538312690017548,"alpha":0.0188690209499514,"se":0.015699212820855398,"sortino":1.0405898975467358,"calmar":0.3410309814881856,"turnover":[0.999000999000999,0.0,0.0,1.606858323081886,0.0,0.0,1.7604028188476974,0.0,0.0,1.581587539961861,0.0,0.0,1.6110053611367192,0.0,0.0,1.4162198724610437,0.0,0.0,1.768582649342056,0.0,0.0,1.6913662621884007,0.0,0.0,1.6650133236254694,0.0,0.0,1.6205877243638362,0.0,0.0,1.6986950216945298,0.0,0.0,1.6094384560035007,0.0,0.0,1.7234477657843317,0.0,0.0,1.60776368378013,0.0,0.0,1.573900723047724,0.0,0.0,1.6046129931246764,0.0,0.0,1.6075775284659433,0.0,0.0,1.7716079000700309,0.0,0.0,1.7609559347822004,0.0,0.0,1.7663070017586098,0.0,0.0,1.7198666713194295,0.0,0.0,1.694676954055948,0.0,0.0,1.615067821931501,0.0,0.0,1.7609022083647918,0.0,0.0,1.8470337368441292,0.0,0.0,1.8010597305587208,0.0,0.0,1.599598539819932,0.0,0.0,1.9581202046035806,0.0,0.0,1.9182352235942928,0.0,0.0,1.578402650281338,0.0,0.0,1.7990025914880143,0.0,0.0,1.7247299058459005,0.0,0.0,1.531722020661754,0.0,0.0,1.6944524438620205,0.0,0.0,1.6523285399703784,0.0,0.0,1.7233486020747737,0.0,0.0,1.68863624474137,0.0,0.0,1.7633028198766585,0.0,0.0,1.845316074227144,0.0,0.0,1.7664828381164117,0.0,0.0,1.6624126140638034,0.0,0.0],"sectors":{"Communication Services":[0.03650012,0.03466922,0.03463633,0.02112646,0.02046278,0.01969644,0.01957206,0.02064228,0.02173314,0.03774992,0.04098267,0.04137447,0.05966131,0.06151711,0.05858809,0.0,0.0,0.0,0.0,0.0,0.0,0.05807261,0.0610715,0.06595501,0.07189671,0.07318361,0.07199447,0.07800688,0.07866723,0.08041132,0.06320114,0.06465917,0.06863388,0.0,0.0,0.0,0.08094335,0.08315213,0.0808187,0.0,0.0,0.0,0.039105,0.03830122,0.03855622,0.0384506,0.03974256,0.03838822,0.0421531,0.04138667,0.03847122,0.02085978,0.02046522,0.02065666,0.0396962,0.03707286,0.03885235,0.0,0.0,0.0,0.06385791,0.06311863,0.05973603,0.0,0.0,0.0,0.06500631,0.06364713,0.06403483,0.04259297,0.0421728,0.04170931,0.08386718,0.08095127,0.08219095,0.01934568,0.01876762,0.02035387,0.04012982,0.03996085,0.04071204,0.0,0.0,0.0,0.02144417,0.02068812,0.02162398,0.06030175,0.05639978,0.0541087,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.03844977,0.03927912,0.04178956,0.0,0.0,0.0,0.01904583,0.01521702,0.01610078,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.02097626,0.02162211,0.02255614],"Consumer Discretionary":[0.08122528,0.08349387,0.08549462,0.03996225,0.04127009,0.04002523,0.14196821,0.15035226,0.15280568,0.12932825,0.13475561,0.12993264,0.03942346,0.03861837,0.03862084,0.05910832,0.06650176,0.06862048,0.08685536,0.08945607,0.08764832,0.14454139,0.13827212,0.13251413,0.01953092,0.02118921,0.02113059,0.22796663,0.23583277,0.224937,0.12003297,0.11788774,0.11740254,0.1021599,0.1054824,0.10217835,0.08127575,0.07940046,0.08011215,0.14426745,0.14222118,0.14232304,0.20157347,0.21114523,0.21751901,0.19867996,0.19639505,0.19992828,0.15483412,0.16098238,0.15831288,0.11800124,0.11543967,0.11685368,0.07888884,0.07720632,0.07772016,0.09428771,0.09912002,0.09886878,0.2137805,0.21657113,0.21528903,0.16201173,0.16390402,0.17179993,0.25486051,0.25589887,0.26657226,0.05374517,0.0542021,0.0552804,0.23990734,0.24392322,0.24705801,0.10222206,0.10077968,0.09630361,0.0852245,0.08853739,0.08332117,0.13695735,0.13156678,0.12836225,0.0,0.0,0.0,0.11854193,0.11934063,0.1224562,0.09864184,0.09817936,0.09813189,0.11937344,0.11898827,0.12139087,0.14109154,0.13974779,0.14189727,0.22145696,0.2238588,0.22283428,0.08123957,0.08381196,0.08530845,0.04304116,0.04494746,0.04713388,0.05831076,0.05930093,0.05721075,0.05949071,0.0603654,0.06018988,0.08054603,0.0770704,0.07531516,0.17810306,0.1728424,0.17242695,0.14606647,0.14700931,0.13882911],"Consumer Staples":[0.02176499,0.02137538,0.02130142,0.07617525,0.07829511,0.08112865,0.03960219,0.04192926,0.04027785,0.02022743,0.01987852,0.01988437,0.07943769,0.08207786,0.08127934,0.079036,0.08348769,0.08281935,0.02089538,0.02286929,0.025231,0.08787091,0.08807361,0.09037956,0.09768543,0.09203829,0.09315069,0.05797114,0.05822663,0.05904595,0.10249883,0.1009941,0.09952026,0.13487937,0.13484864,0.13261165,0.03765787,0.04315716,0.04326778,0.05988652,0.05729973,0.05897274,0.12050428,0.11593879,0.11021829,0.02045855,0.01860286,0.01769911,0.01804582,0.01782242,0.0184965,0.12156726,0.12206383,0.11960896,0.0,0.0,0.0,0.15686285,0.15637609,0.15256985,0.03962219,0.03752925,0.03868394,0.09793581,0.09822557,0.09565196,0.0,0.0,0.0,0.16104653,0.16084955,0.16655126,0.08779276,0.08938787,0.08980881,0.03873359,0.03838863,0.04109896,0.21547408,0.21881453,0.21647652,0.03919168,0.03860142,0.03647868,0.07866814,0.07849473,0.07886922,0.0589502,0.05737879,0.05743006,0.04021485,0.03934857,0.03898671,0.05992005,0.06275063,0.06413985,0.09580723,0.09291841,0.08976387,0.09634166,0.09270623,0.09789532,0.1615638,0.1563803,0.15765473,0.06610218,0.06594827,0.06693042,0.11507326,0.11396445,0.1131168,0.1427969,0.14296649,0.14106599,0.0401,0.04547224,0.04493474,0.1154092,0.11439918,0.1158614,0.06150389,0.06121408,0.06555737],"Energy":[0.04013566,0.03959372,0.03848015,0.04095689,0.0382194,0.03893284,0.08149009,0.07633052,0.07862371,0.04006109,0.03875988,0.03862167,0.02043469,0.02194938,0.02239837,0.0198487,0.01959304,0.02008646,0.02124021,0.02129558,0.02178992,0.02174381,0.02325892,0.02407871,0.04102012,0.04216725,0.04176051,0.0,0.0,0.0,0.02051164,0.02045571,0.02074125,0.07959193,0.07761446,0.07852915,0.0798021,0.07922676,0.07958799,0.05804728,0.05698974,0.05651778,0.06081763,0.06133659,0.06110452,0.04135588,0.04204074,0.03973189,0.06046731,0.05967343,0.06194546,0.06333337,0.0684585,0.07191841,0.05891105,0.05703859,0.05192965,0.01932952,0.01989655,0.02016601,0.02000955,0.02025255,0.02044343,0.09963697,0.0965653,0.09787046,0.09501304,0.0950725,0.09285175,0.0,0.0,0.0,0.0,0.0,0.0,0.01899386,0.0173197,0.0159637,0.0,0.0,0.0,0.0,0.0,0.0,0.03953077,0.03600574,0.03527644,0.0,0.0,0.0,0.0,0.0,0.0,0.01834533,0.01685598,0.01590191,0.0,0.0,0.0,0.08713772,0.09342825,0.08639108,0.06019606,0.0583082,0.06033759,0.0,0.0,0.0,0.04213374,0.03979339,0.03946695,0.01926224,0.01851285,0.01886018,0.06088129,0.05533475,0.05604904,0.02254961,0.02196436,0.02087322,0.06711382,0.06142477,0.04853795],"Financials":[0.13789903,0.13695915,0.13783647,0.240425,0.23271517,0.23118808,0.26730984,0.25868143,0.25690961,0.02005368,0.01999237,0.02004711,0.18105425,0.18435988,0.18512748,0.09860662,0.09742257,0.09736544,0.12094872,0.11798476,0.11455326,0.06253453,0.05971076,0.05888885,0.25263021,0.26196917,0.26385254,0.14074974,0.13434695,0.13846006,0.09607289,0.09805307,0.09563031,0.12448543,0.12309201,0.12445977,0.18185165,0.17804789,0.17871842,0.14185299,0.14378912,0.14423464,0.07884212,0.07755399,0.07729636,0.10246514,0.1041066,0.10412529,0.0575826,0.05637082,0.05532102,0.23738749,0.23493154,0.23699295,0.11988045,0.12078009,0.12163257,0.13990248,0.13986404,0.14140867,0.11682394,0.11273671,0.11081212,0.11933678,0.1211928,0.12233268,0.06005757,0.0602024,0.06139601,0.15892342,0.15719499,0.15499913,0.0,0.0,0.0,0.04097665,0.04133302,0.04151922,0.0,0.0,0.0,0.29238081,0.30576058,0.31139735,0.09783383,0.10033937,0.09744408,0.06010475,0.05935115,0.06167111,0.12047768,0.11618214,0.1202675,0.11574815,0.11608093,0.11286322,0.17913042,0.18101946,0.17806113,0.13861688,0.13170786,0.13016688,0.11791242,0.11648771,0.11445556,0.12316363,0.11889964,0.12053226,0.09763041,0.10069745,0.09876687,0.06239899,0.0617589,0.06174631,0.14519824,0.13825888,0.14312738,0.13768112,0.14037479,0.13785061,0.10471024,0.10409474,0.10993576],"Health Care":[0.21331331,0.20878392,0.20375447,0.11752055,0.11753597,0.11937505,0.12956688,0.13013753,0.13043953,0.17537664,0.17574331,0.1741396,0.04055714,0.03790342,0.03904826,0.06604269,0.06544151,0.06831079,0.15782979,0.16012199,0.16220285,0.11441197,0.11754324,0.11964624,0.03810662,0.03585271,0.03621544,0.098053,0.09944443,0.10356253,0.21138262,0.2105109,0.21381508,0.23512837,0.24137737,0.23747565,0.05844429,0.05658833,0.05625812,0.13635938,0.13967141,0.14021491,0.07680218,0.07821664,0.078659,0.09990081,0.09676849,0.09302808,0.04808973,0.04685679,0.04334092,0.07759613,0.07956864,0.07793811,0.17970847,0.18260266,0.18287749,0.22503352,0.22600873,0.22197553,0.1835116,0.18648731,0.19430778,0.09892903,0.09873825,0.1003454,0.19504279,0.19939059,0.19256313,0.07940174,0.08006088,0.08141867,0.22779811,0.2241487,0.21390509,0.10100738,0.10252017,0.10284851,0.08682044,0.08965385,0.09010867,0.17264767,0.16715964,0.16192186,0.22845542,0.22868183,0.23306111,0.16018977,0.15895024,0.16505734,0.23606629,0.23905524,0.23062593,0.16815494,0.16034124,0.15173816,0.06212951,0.06410665,0.06066385,0.0790465,0.07849819,0.08023027,0.1419362,0.14497235,0.14608103,0.31228207,0.32614411,0.32009105,0.10060995,0.09861666,0.09903113,0.15283176,0.15236691,0.15619212,0.14291114,0.15147034,0.1465384,0.08412551,0.08394643,0.08655842,0.09725629,0.10794365,0.12033233],"Industrials":[0.17460455,0.18042849,0.18205936,0.11738609,0.11602331,0.11337315,0.04142745,0.04269785,0.04226917,0.16123766,0.15965323,0.15973692,0.20116702,0.19737089,0.20138519,0.35501744,0.34382473,0.34439502,0.33701041,0.33354158,0.32876262,0.10114584,0.10636558,0.1123962,0.16641576,0.16481835,0.16104458,0.15984573,0.16033291,0.16054757,0.1383269,0.13901444,0.14176358,0.08011441,0.07765906,0.07951315,0.18061254,0.17979336,0.17995213,0.23488353,0.24058617,0.24223092,0.08044676,0.08024594,0.07973405,0.11923735,0.11816571,0.11833318,0.21557398,0.21214216,0.21714631,0.26135508,0.25909587,0.25607716,0.12045364,0.11911235,0.11847421,0.06193907,0.06135869,0.06185202,0.05799149,0.05568619,0.05563606,0.12109853,0.11910561,0.11731047,0.13542909,0.13905247,0.13444701,0.16095119,0.16148684,0.15690292,0.08195636,0.08338244,0.08398977,0.18270285,0.18548777,0.18739827,0.01969661,0.02018569,0.02055868,0.11625786,0.12105766,0.1222773,0.19675443,0.19737842,0.1950927,0.06016532,0.05853395,0.06097609,0.2418938,0.24341592,0.25002652,0.33594777,0.34401666,0.35275149,0.33393129,0.33011419,0.32988011,0.15621702,0.15824273,0.15509442,0.1463597,0.14316585,0.1450609,0.19742991,0.19082916,0.18636997,0.12264391,0.12896957,0.13027028,0.14227987,0.13951597,0.14102929,0.22979161,0.23047496,0.23364889,0.10362564,0.10527873,0.10242399,0.13669191,0.13435549,0.13544323],"Information Technology":[0.07707299,0.0791722,0.07877689,0.11901418,0.12577,0.1282954,0.14158815,0.13889749,0.14378636,0.26038045,0.25317481,0.25796337,0.13929612,0.13943079,0.13595321,0.02082481,0.01982105,0.01967268,0.11391707,0.11011066,0.11339896,0.31707421,0.30961308,0.29854414,0.10640121,0.11149679,0.11181102,0.17632924,0.17054067,0.16961223,0.08523019,0.08832592,0.08581254,0.10032667,0.09903906,0.10197475,0.12002521,0.12127625,0.12104779,0.10378561,0.1035532,0.10212187,0.17921273,0.17726462,0.18201288,0.27879656,0.28533403,0.29218636,0.22199497,0.22378112,0.22358653,0.05939573,0.05998615,0.06032035,0.24009427,0.24502775,0.25114572,0.09977074,0.09939943,0.09941416,0.1591775,0.17175735,0.16804301,0.07990703,0.08278487,0.08094336,0.15800689,0.15006923,0.15448971,0.2072931,0.21141092,0.20668985,0.23661594,0.23871284,0.2417535,0.25436831,0.25326594,0.2438565,0.0,0.0,0.0,0.18325635,0.17856113,0.17966921,0.13823122,0.14126192,0.13907676,0.28066771,0.29069007,0.27932899,0.10310873,0.10349261,0.10578033,0.14259822,0.14126255,0.14200814,0.12743263,0.12963645,0.13726394,0.1029879,0.10615556,0.10974692,0.13396846,0.14102315,0.13483462,0.25798106,0.25323136,0.25894241,0.22105235,0.2280056,0.23090103,0.20152877,0.19203576,0.19622013,0.18068517,0.17887072,0.17655374,0.20439187,0.20899885,0.21352907,0.1577805,0.15503004,0.15565628],"Materials":[0.07633494,0.07266625,0.07199497,0.12457138,0.12675256,0.12546971,0.09694558,0.09692996,0.09287466,0.05886683,0.06174359,0.06497034,0.11790652,0.11656339,0.11674133,0.13582454,0.13727813,0.13414908,0.05778634,0.05797188,0.05509043,0.0,0.0,0.0,0.0440173,0.04274971,0.04272294,0.0,0.0,0.0,0.02001692,0.01986545,0.01957335,0.02029774,0.02148226,0.02323164,0.07948245,0.07808696,0.07824399,0.04101222,0.0414433,0.03925644,0.02097242,0.02106216,0.02191723,0.06050187,0.05902982,0.05790396,0.05672247,0.05837351,0.05830953,0.02004397,0.01975151,0.01948838,0.12160711,0.12092609,0.11801244,0.0,0.0,0.0,0.05988418,0.05968741,0.05899574,0.06282246,0.06307138,0.06453369,0.0365838,0.03666681,0.0336453,0.02109037,0.02097552,0.02016021,0.01998532,0.01847131,0.01957749,0.04252059,0.04398322,0.04283908,0.0,0.0,0.0,0.03885611,0.03834395,0.04095166,0.06105026,0.05611743,0.05656967,0.08013454,0.07820366,0.0788136,0.05922344,0.05965362,0.05958175,0.01956403,0.01987163,0.0193595,0.01863546,0.01890157,0.01730733,0.0,0.0,0.0,0.04012836,0.03986202,0.04019622,0.0,0.0,0.0,0.08042415,0.07605984,0.07447583,0.02029764,0.02083068,0.02109254,0.05944224,0.05534517,0.05637646,0.05694433,0.0572823,0.05733719,0.01916264,0.01948891,0.02091151],"Real Estate":[0.14114912,0.1428578,0.14566531,0.08244998,0.08195835,0.07997718,0.04052957,0.04340142,0.04028029,0.0390707,0.0386458,0.03893916,0.06125354,0.06129234,0.06019066,0.16569088,0.16662954,0.16458071,0.04191185,0.04127175,0.04233016,0.03845261,0.04057883,0.04199775,0.12325067,0.1171565,0.1192406,0.06107764,0.06260841,0.06342333,0.1226194,0.12198576,0.11943922,0.06178207,0.06069402,0.0619183,0.06051674,0.06119675,0.06162448,0.03950808,0.03685293,0.03576586,0.0195531,0.01935502,0.01942498,0.02003686,0.02034308,0.01929705,0.02083848,0.02039452,0.01975868,0.02045996,0.02023906,0.02014536,0.02016791,0.01977962,0.01890696,0.0,0.0,0.0,0.08534113,0.07617348,0.07805285,0.0,0.0,0.0,0.0,0.0,0.0,0.05751275,0.05655261,0.05905152,0.02207698,0.02102235,0.02171638,0.10031326,0.10120892,0.10429605,0.17976791,0.17635146,0.17532457,0.0,0.0,0.0,0.05779575,0.06044762,0.06141141,0.06331519,0.06367066,0.06389273,0.07940565,0.0795992,0.07683885,0.02034807,0.0198321,0.01984687,0.04184193,0.04355548,0.0451625,0.0374293,0.03670929,0.03804315,0.07824567,0.07670935,0.07428134,0.0,0.0,0.0,0.04336262,0.04027693,0.04065073,0.10000021,0.10809315,0.10244973,0.06044427,0.06770255,0.06745618,0.058746,0.05697328,0.05469115,0.08038826,0.0806465,0.06305752],"Utilities":[0.0,0.0,0.0,0.02041198,0.02099726,0.02253827,0.0,0.0,0.0,0.05764733,0.05667021,0.05439035,0.05980825,0.05891656,0.06066723,0.0,0.0,0.0,0.04160486,0.04537644,0.04899249,0.05415212,0.05551238,0.05559941,0.03904505,0.03737841,0.03707662,0.0,0.0,0.0,0.0201065,0.01824773,0.01766799,0.06123412,0.0587107,0.05810761,0.03938804,0.04007395,0.04036844,0.04039694,0.03759322,0.0383618,0.12217033,0.11957981,0.11355747,0.02011643,0.01947106,0.01937858,0.10369743,0.10221618,0.10531094,0.0,0.0,0.0,0.02059207,0.02045366,0.02044846,0.20287412,0.19797646,0.20374497,0.0,0.0,0.0,0.15832165,0.15641219,0.14921205,0.0,0.0,0.0,0.05744275,0.05509378,0.05723673,0.0,0.0,0.0,0.09881578,0.09694533,0.10352223,0.37288664,0.36649624,0.37349834,0.02045218,0.01894885,0.01894169,0.08023601,0.08058482,0.08157461,0.05762883,0.05748107,0.05626518,0.02096773,0.02107332,0.01976052,0.0,0.0,0.0,0.0,0.0,0.0,0.08076606,0.0786931,0.07959768,0.0,0.0,0.0,0.0,0.0,0.0,0.09971303,0.09909817,0.10000884,0.09911291,0.1035539,0.10115383,0.0,0.0,0.0,0.03842366,0.03793967,0.038448,0.10834972,0.10717038,0.1191828]}}]};

;
"use strict";
window.IndexScopeV3 = (() => {
  const X = D.experimental,
    A = JSON.parse($("review-dates").textContent),
    history = JSON.parse($("lab-aggregate").textContent);
  const models = Object.keys(X.weights),
    valid = Number.isFinite,
    keys = Object.keys,
    entries = Object.entries;
  const definitions = {
    momentum: [
      "Momentum",
      "12–1 momentum",
      "Published 12–1 price momentum / 100",
      "technical",
    ],
    residual: [
      "Momentum",
      "Residual momentum",
      "SPY OLS with intercept on first 41 sampled log returns. Sum next 11 errors / (training residual SD × √11)",
      "sample",
    ],
    adjusted: [
      "Momentum",
      "Risk-adjusted momentum",
      "12–1 momentum / positive sampled annualized volatility",
      "sample",
    ],
    consistency: [
      "Trend",
      "Return consistency",
      "Fraction of 62 sampled log returns above zero",
      "sample",
    ],
    acceleration: [
      "Momentum",
      "Momentum acceleration",
      "Last 10 log returns summed less prior 10 sum",
      "sample",
    ],
    reversal: [
      "Momentum",
      "Short-term reversal",
      "Negative sum of last 10 SPY model errors / (training residual SD × √10)",
      "sample",
    ],
    earnings: [
      "Value",
      "Earnings yield",
      "Annual net income / positive market cap",
      "annual",
    ],
    cashflow: [
      "Value",
      "Free cash flow yield",
      "(Annual operating cash flow − nonnegative capex) / positive cap, excluding financials",
      "annual",
    ],
    profitability: [
      "Quality",
      "Profitability",
      "Operating income / positive annual revenue, excluding financials",
      "annual",
    ],
    growth: [
      "Growth",
      "Revenue acceleration",
      "Change in annual sales growth, three positive sales years 330–400 days apart",
      "annual",
    ],
    strength: [
      "Financial strength",
      "Financial strength",
      "Negative nonnegative debt/equity, excluding financials",
      "balance",
    ],
    severity: [
      "Risk",
      "Drawdown severity",
      "Negative published percentage off 52-week high / 100",
      "technical",
    ],
    stability: [
      "Risk",
      "Price stability",
      "−√126 × sample SD of sampled log returns",
      "sample",
    ],
    compression: [
      "Risk",
      "Volatility compression",
      "1 − SD(last 10) / positive SD(previous 30) sampled log returns",
      "sample",
    ],
    volume: [
      "Volume",
      "Directional volume",
      "Sign of price change × ln(1 + published relative volume)",
      "technical",
    ],
    rotation: [
      "Sector and relative performance",
      "Sector momentum",
      "Mapped sector ETF three-month price return / 100 (percentage input)",
      "technical",
    ],
    relative: [
      "Sector and relative performance",
      "Sector-relative strength",
      "(1 + stock three-month return) / (1 + sector return) − 1",
      "technical",
    ],
    revenue: [
      "Growth",
      "Revenue growth",
      "Latest annual sales / prior year − 1, positive endpoints",
      "annual",
      "rev_g1",
    ],
    income: [
      "Growth",
      "Earnings growth",
      "Latest annual net income / prior year − 1, positive endpoints, not per-share growth",
      "annual",
      "eps_g1",
    ],
    vol63: [
      "Risk",
      "Volatility",
      "63-session return SD × √252 × 100 (%)",
      "daily",
      "vol63",
    ],
    rv: [
      "Volume",
      "Relative volume",
      "Volume / trailing 50-session mean including today",
      "daily",
      "rv",
    ],
    sma200Gap: [
      "Trend",
      "200-day structure",
      "100 × (close / SMA200 − 1) (%)",
      "daily",
      "sma200Gap",
    ],
    sma50Gap: [
      "Trend",
      "50-day structure",
      "100 × (close / SMA50 − 1) (%)",
      "daily",
      "sma50Gap",
    ],
    rsi: [
      "Trend",
      "RSI",
      "100 × Wilder gain / (gain + loss), 14 sessions",
      "daily",
      "rsi",
    ],
  };
  const registry = Object.fromEntries(
    entries(definitions).map(([id, [group, name, formula, source, field]]) => [
      id,
      {
        id,
        group,
        name,
        formula,
        source,
        field,
        direction: id === "vol63" ? "low" : "high",
        version: "screen/1",
        asOf: X.date,
        sourceCreated: D.monitor.current.created,
        financialCache: D.fetched,
        observation:
          source === "daily"
            ? "date"
            : source === "annual"
              ? "annualEnds"
              : source === "balance"
                ? "balance"
                : "snapshot date (sampled inputs lag)",
        inputs:
          {
            residual: "stock and SPY sampled closes",
            reversal: "stock and SPY sampled closes",
            adjusted: "12–1 momentum and sampled closes",
            rotation: "mapped ETF r3",
            relative: "stock and mapped ETF r3",
            earnings: "netinc, mcap",
            cashflow: "ocf, capex, mcap, financial flag",
            profitability: "opinc, revenue, financial flag",
            strength: "debt_eq, period, financial flag",
            growth: "three annual revenues",
            momentum: "mom",
            severity: "off",
            volume: "chg, rv",
            rv: "50 volumes",
            rsi: "close differences",
            vol63: "64 closes",
            sma50Gap: "50 closes",
            sma200Gap: "200 closes",
            revenue: "two annual revenues",
            income: "two annual net incomes",
          }[id] || "63 sampled closes",
        frequency: ["annual", "balance"].includes(source)
          ? "statement, repriced at snapshot for yields"
          : "market snapshot",
        history: "Screen only · no verified point-in-time panel",
        missing: "Require finite observation and sufficient peer sample",
        limit: {
          daily: "Yahoo price bars, actions unverified",
          sample:
            "63 two-session sampled closes through prior session, adjacent ties rejected, hidden fills possible",
          annual:
            "Reported period, publication time unavailable. Model FY anchor ≤550 days",
          balance: "Dated balance sheet proxy only",
          technical: "Rounded producer inputs, price proxy",
        }[source],
      },
    ]),
  );
  const band = (x) =>
    !valid(x) || x <= 0
      ? null
      : ["<2B", "2–10B", "10–50B", "50–200B", "≥200B"][
          [2, 10, 50, 200].filter((b) => x >= b * 1e9).length
        ];
  const rows = D.equities.map(({ t, s, n, c }) => {
    const f = D.library.funds[t] || {},
      d = A.features?.[t]?.date === X.date ? A.features[t] : {},
      raw = { ...X.raw[t] };
    for (const k of keys(registry)) {
      const { source, field } = registry[k];
      if (field) raw[k] = (source === "daily" ? d : f)[field] ?? null;
    }
    return {
      t,
      s,
      n,
      c,
      annualEnds: Object.fromEntries(
        ["revenue", "netinc"].map((k) => [
          k,
          keys(f.hist?.[k] || {})
            .filter((d) => d <= X.date)
            .sort()
            .slice(-3),
        ]),
      ),
      structuralBreak: !!A.docs?.[t]?.structuralBreak,
      industry: f.industry,
      cap: f.mcap,
      size: band(f.mcap),
      pe: f.pe,
      debt: f.debt_eq,
      liquidity: d.dollars,
      period: f.period,
      balance: f.balanceDate,
      date: d.date,
      raw,
      scores: X.scores[t],
    };
  });
  const by = Object.fromEntries(rows.map((r) => [r.t, r]));
  function percent(values) {
    let out = values.map(() => null),
      a = values
        .map((v, i) => ({ v, i }))
        .filter((x) => valid(x.v))
        .sort((a, b) => a.v - b.v);
    if (a.length >= 2)
      for (let i = 0, j; i < a.length; i = j) {
        j = i + 1;
        while (j < a.length && a[j].v === a[i].v) j++;
        for (let l = i; l < j; l++)
          out[a[l].i] = (50 * (i + j - 1)) / (a.length - 1);
      }
    return out;
  }
  const modes = ["Universe", "Sector", "Size", "Sector × size"],
    cache = new Map();
  function ranks(k, mode) {
    const id = k + mode;
    if (cache.has(id)) return cache.get(id);
    let groups = new Map(),
      out = {};
    for (let r of rows) {
      let group = [true, r.s, r.size, r.s && r.size && r.s + r.size][
        modes.indexOf(mode)
      ];
      if (!group || !valid(r.raw[k])) continue;
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group).push(r);
    }
    for (let g of groups.values()) {
      let p = percent(g.map((r) => r.raw[k]));
      g.forEach(
        ({ t }, i) =>
          (out[t] = {
            n: g.length,
            p:
              g.length < (mode === modes[0] ? 2 : 10)
                ? null
                : mode === modes[0] && !registry[k].field
                  ? X.ranks[t][k]
                  : p[i],
          }),
      );
    }
    cache.set(id, out);
    return out;
  }
  const filters = {
    sector: "Sector",
    industry: "Industry",
    cap: "Min cap ($B)",
    ma50: "50-day price",
    ma200: "200-day price",
    profit: "Positive earnings",
    fcf: "Positive FCF",
    margin: "Min operating margin (%)",
    pe: "Max positive P/E",
    leverage: "Max debt/equity",
    mom: "Min momentum (%)",
    liquid: "Min daily $M · 50d",
    vol: "Max volatility (%)",
    quality: "Dated bars + cap + FY",
  };
  const options = {
    sector: [...new Set(rows.map((r) => r.s))].sort(),
    industry: [...new Set(rows.map((r) => r.industry).filter(Boolean))].sort(),
    ma50: ["Above", "Below"],
    ma200: ["Above", "Below"],
    profit: ["Yes"],
    fcf: ["Yes"],
    quality: ["Yes"],
  };
  function example(name, w) {
    return {
      schema: "strategy/1",
      name,
      mode: modes[0],
      factors: entries(w).map(([id, weight]) => ({
        id,
        weight,
        direction: registry[id].direction,
      })),
      filters: {},
      count: 25,
      allocation: "Equal",
      position: 100,
      sector: 100,
      period: "Monthly",
      bps: 10,
      benchmark: "EW",
    };
  }
  const examples = [
    example("Quality Value Momentum", {
      residual: 35,
      earnings: 25,
      profitability: 25,
      strength: 15,
    }),
    example("Growth at a Reasonable Price", {
      revenue: 25,
      income: 25,
      earnings: 25,
      profitability: 25,
    }),
    example("Technical Breakout", {
      compression: 30,
      acceleration: 30,
      relative: 25,
      rv: 15,
    }),
    example("Defensive Value", {
      earnings: 30,
      cashflow: 25,
      strength: 25,
      vol63: 20,
    }),
  ];
  function check(ok, msg = "Invalid strategy configuration") {
    if (!ok) throw Error(msg);
  }
  function shape(x, allowed) {
    check(
      x &&
        Object.getPrototypeOf(x) === Object.prototype &&
        keys(x).every((k) => allowed.includes(k)),
    );
  }
  function validate(c) {
    shape(c, keys(examples[0]));
    check(
      c.schema === "strategy/1" &&
        typeof c.name === "string" &&
        c.name.trim() &&
        c.name.length <= 80 &&
        modes.includes(c.mode),
    );
    check(
      Array.isArray(c.factors) &&
        c.factors.length &&
        new Set(c.factors.map((f) => f?.id)).size === c.factors.length,
      "Select distinct factors",
    );
    let total = 0;
    for (let f of c.factors) {
      shape(f, ["id", "direction", "weight"]);
      check(
        keys(registry).includes(f.id) &&
          ["high", "low"].includes(f.direction) &&
          valid(f.weight) &&
          f.weight > 0,
        "Each factor needs a positive weight",
      );
      total += f.weight;
    }
    check(Math.abs(total - 100) < 1e-7, "Weights must total 100%");
    shape(c.filters, keys(filters));
    for (let [k, v] of entries(c.filters))
      check(
        options[k]
          ? options[k].includes(v)
          : valid(v) &&
              Math.abs(v) <= 1e9 &&
              (["mom", "margin"].includes(k) || v >= 0),
        "Check " + filters[k],
      );
    check(
      Number.isInteger(c.count) &&
        c.count >= 1 &&
        c.count <= rows.length &&
        [c.position, c.sector].every((x) => valid(x) && x > 0 && x <= 100) &&
        valid(c.bps) &&
        c.bps >= 0 &&
        c.bps <= 500 &&
        ["Monthly", "Quarterly"].includes(c.period) &&
        ["Equal", "Score"].includes(c.allocation) &&
        ["EW", "SPY", "RSP"].includes(c.benchmark),
      "Check portfolio settings and limits",
    );
    return structuredClone(c);
  }
  function filter(r, conditions) {
    let a = r.raw,
      issues = [];
    for (let [k, v] of entries(conditions)) {
      let [x, test] = {
        sector: [r.s, (x) => x === v],
        industry: [r.industry, (x) => x === v],
        cap: [r.cap, (x) => x >= v * 1e9],
        ma50: [a.sma50Gap, (x) => (v === "Above" ? x > 0 : x < 0)],
        ma200: [a.sma200Gap, (x) => (v === "Above" ? x > 0 : x < 0)],
        profit: [a.earnings, (x) => x > 0],
        fcf: [a.cashflow, (x) => x > 0],
        margin: [a.profitability, (x) => 100 * x >= v],
        pe: [r.pe, (x) => x > 0 && x <= v],
        leverage: [r.debt, (x) => x >= 0 && x <= v],
        mom: [a.momentum, (x) => 100 * x >= v],
        liquid: [r.liquidity, (x) => x >= 1e6 * v],
        vol: [a.vol63, (x) => x <= v],
        quality: [r.annualEnds.revenue.at(-1) && r.date && r.size, Boolean],
      }[k];
      if (!(valid(x) || (typeof x === "string" && x)))
        issues.push("Missing " + filters[k]);
      else if (!test(x)) issues.push("Failed " + filters[k]);
    }
    return issues;
  }
  function allocate(p, c) {
    let cash = 1,
      sector = {},
      cap = c.position / 100,
      limit = c.sector / 100;
    for (let i = 0; i <= p.length && cash > 1e-10; i++) {
      let a = p.filter(
        (x) =>
          x.weight < cap - 1e-12 &&
          (sector[x.s] || 0) < limit - 1e-12 &&
          (c.allocation === "Equal" || x.score > 0),
      );
      if (!a.length) break;
      let scale = Infinity,
        total = 0,
        g = {};
      for (let x of a) {
        let w = c.allocation === "Equal" ? 1 : x.score;
        total += w;
        g[x.s] = (g[x.s] || 0) + w;
        scale = Math.min(scale, (cap - x.weight) / w);
      }
      for (let [s, w] of entries(g))
        scale = Math.min(scale, (limit - (sector[s] || 0)) / w);
      scale = Math.min(scale, cash / total);
      for (let x of a) {
        let add = scale * (c.allocation === "Equal" ? 1 : x.score);
        x.weight += add;
        sector[x.s] = (sector[x.s] || 0) + add;
        cash -= add;
      }
    }
    return Math.max(0, cash);
  }
  function run(input) {
    const c = validate(input),
      ranked = [],
      excluded = [];
    for (const r of rows) {
      let { t, s, size } = r,
        reasons = filter(r, c.filters),
        parts = {},
        score = 0;
      for (const { id, weight, direction } of c.factors) {
        let { p, n } = ranks(id, c.mode)[t] || {};
        if (!valid(p)) {
          reasons.push(
            (r.structuralBreak && ["earnings", "cashflow"].includes(id)
              ? "Structural break · "
              : n
                ? "Insufficient peers · "
                : "Missing · ") + registry[id].name,
          );
          continue;
        }
        if (direction === "low") p = 100 - p;
        let points = (p * weight) / 100;
        score += points;
        parts[id] = { p, n, points, value: r.raw[id] };
      }
      if (reasons.length) excluded.push({ t, reasons });
      else ranked.push({ t, s, size, parts, score, weight: 0 });
    }
    ranked.sort(sort);
    const portfolio = ranked.slice(0, c.count),
      cash = allocate(portfolio, c);
    return { config: c, ranked, excluded, portfolio, cash };
  }
  function sort(a, b) {
    return b.score - a.score || a.t.localeCompare(b.t, "en");
  }
  function original(model) {
    check(models.includes(model));
    return rows
      .filter((r) => valid(r.scores[model]))
      .map((r) => ({ t: r.t, score: r.scores[model] }))
      .sort(sort);
  }
  function explain(t, model) {
    check(models.includes(model) && Object.hasOwn(by, t));
    return {
      t,
      model,
      score: X.scores[t][model],
      dates: { annual: by[t].annualEnds, balance: by[t].balance },
      gate:
        model === "Momentum Pullback"
          ? X.raw[t].uptrend
          : model === "Contrarian Recovery"
            ? X.raw[t].recovery
            : true,
      parts: entries(X.weights[model]).map(([id, weight]) => {
        let p = X.ranks[t][id];
        return {
          id,
          weight,
          p,
          value: X.raw[t][id],
          points: valid(p) ? (p * weight) / 100 : null,
        };
      }),
    };
  }
  function correlation(a, b) {
    let ix = a.map((v, i) => i).filter((i) => valid(a[i]) && valid(b[i])),
      n = ix.length;
    let [x, y] = [a, b].map((q) =>
      percent(ix.map((i) => q[i])).map((v) => v - 50),
    );
    let dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0),
      r = dot(x, y) / Math.sqrt(dot(x, x) * dot(y, y));
    return { n, r: n >= 3 && valid(r) ? r : null };
  }
  const tools = {
    registry: () => registry,
    profile: ({ ticker }) => {
      check(Object.hasOwn(by, ticker));
      return by[ticker];
    },
    compare: ({ tickers }) =>
      tickers.map((ticker) => tools.profile({ ticker })),
    screen: ({ filters }) => {
      validate({ ...examples[0], filters });
      return rows.filter((r) => !filter(r, filters).length);
    },
    rankings: ({ model }) => original(model),
    explain: ({ ticker, model }) => explain(ticker, model),
    contributions: (q) => tools.explain(q).parts,
    sector: ({ sector }) => D.sector.filter((r) => r.s === sector),
    historical: ({ model, size, period }) =>
      history.map((h) => ({
        matched: h.matched,
        coverage: h.coverage,
        results: h.results.flatMap((r, i) =>
          r.model === model && r.size === size && r.period === period
            ? [{ ...r, additional10bp: window.labPaths[h.matched][i] }]
            : [],
        ),
      })),
    validate: ({ config }) => validate(config),
    custom: ({ config }) => run(config),
    quality: () => ({
      alerts: D.monitor.alerts,
      registry,
      coverage: keys(registry).map((id) => [
        id,
        rows.filter((r) => valid(r.raw[id])).length,
      ]),
    }),
  };
  function call(name, args = {}) {
    check(Object.hasOwn(tools, name));
    return structuredClone({
      asOf: X.date,
      modelVersion: X.version,
      inputs: X.inputs,
      archiveInputs:
        name === "historical"
          ? history.map((h) => ({
              engine: h.engine,
              snapshot: h.snapshot_sha256,
            }))
          : undefined,
      created: D.monitor.current.created,
      units:
        "USD, returns in fractions except stated %, scores in points, portfolio weights in fractions. Sector breadth and change in %.",
      limitations:
        name === "historical"
          ? "Archived price proxies, survivor bias. Use result dates."
          : "Descriptive snapshot. No verified filing availability or total returns.",
      data: tools[name](args),
    });
  }
  return {
    call,
    registry,
    examples,
    models,
    rows,
    by,
    run,
    validate,
    history,
    X,
    percent,
    ranks,
    options,
    filters,
    modes,
    original,
    correlation,
    allocate,
  };
})();

;
// Local input only. No fetching or persistence of the historical panel.
window.localReplay = (() => {
  let panel;
  const factors =
    "momentum residual relative adjusted consistency acceleration reversal stability compression rotation volume".split(
      " ",
    );
  function reason(c) {
    if (c.factors.some((f) => !factors.includes(f.id)))
      return "Unverified historical factor inputs";
    if (
      c.mode !== "Universe" ||
      Object.keys(c.filters).length ||
      c.position !== 100 ||
      c.sector !== 100 ||
      c.allocation !== "Equal" ||
      c.count > 50
    )
      return "Local engine requires universe ranks, equal weights, up to 50 stocks and no caps or filters";
    return "";
  }
  async function load(file) {
    if (!file || file.size > 40000000)
      throw Error("Choose the locally generated panel");
    let bytes = await file.arrayBuffer(),
      hash = await crypto.subtle.digest("SHA-256", bytes);
    if (
      Array.from(new Uint8Array(hash), (x) =>
        x.toString(16).padStart(2, "0"),
      ).join("") !==
      "97f7d7962c7c5a6359b7443b5ee9e024408c43d07057b71022068ef13cfcb5e7"
    )
      throw Error(
        "Unexpected panel digest. Use the specified archive and converter.",
      );
    panel = JSON.parse(new TextDecoder().decode(bytes));
  }
  function compute(config, first = 2010, last = 2020) {
    let c = IndexScopeV3.validate(config);
    if (
      reason(c) ||
      !panel ||
      first > last ||
      first < 2010 ||
      last > 2020 ||
      !Number.isInteger(first) ||
      !Number.isInteger(last)
    )
      throw Error(reason(c) || "Check date range and local panel");
    let { dates, names, prices, series } = panel,
      orders = new Map();
    for (let { i, r } of series) {
      let month = +dates[i].slice(5, 7),
        year = +dates[i].slice(0, 4);
      if (
        (c.period === "Quarterly" && month % 3) ||
        year < first - 1 ||
        (year === first - 1 && month < 12) ||
        year > last
      )
        continue;
      let eligible = [];
      for (let j = 0; j < names.length; j++) {
        let score = 0;
        for (let f of c.factors) {
          let p = r[f.id]?.[j];
          if (!Number.isFinite(p)) {
            score = null;
            break;
          }
          score += ((f.direction === "high" ? p : 100 - p) * f.weight) / 100;
        }
        if (score !== null) eligible.push({ score, j });
      }
      if (eligible.length < 50) continue;
      eligible.sort((a, b) => b.score - a.score || a.j - b.j);
      orders.set(
        i + 1,
        eligible.map((x) => x.j),
      );
    }
    let start = orders.keys().next().value,
      end = dates.findLastIndex((d) => +d.slice(0, 4) <= last);
    if (!(start < end)) throw Error("No executable rebalance in this period");
    function book(kind, cost) {
      let shares = new Map(),
        nav = 1,
        turn = 0,
        path = [1],
        trades = 0;
      for (let i = start; i <= end; i++) {
        let quote = (j) => {
          let x = prices[i][j];
          if (!(x > 0))
            throw Error("Unresolved " + names[j] + " · " + dates[i]);
          return x;
        };
        if (shares.size) {
          nav = 0;
          for (let [j, q] of shares) nav += q * quote(j);
        }
        if (orders.has(i) && (!shares.size || !["SPY", "RSP"].includes(kind))) {
          let order = orders.get(i),
            picks =
              kind === "EW"
                ? order
                : kind === "basket"
                  ? order.slice(0, c.count)
                  : [names.length + (kind === "RSP" ? 1 : 0)];
          let target = new Set(picks),
            sold = 0,
            current = [];
          for (let [j, q] of shares) if (!target.has(j)) sold += q * quote(j);
          for (let j of picks) current.push((shares.get(j) || 0) * quote(j));
          let after = nav,
            traded;
          for (let n = 0; n < 18; n++) {
            traded = current.reduce(
              (v, x) => v + Math.abs(after / target.size - x),
              sold,
            );
            after = nav - cost * traded;
          }
          turn += traded / nav;
          nav = after;
          shares = new Map(picks.map((j) => [j, nav / target.size / quote(j)]));
          trades++;
        }
        path.push(nav);
      }
      let peak = 1,
        dd = 0,
        s = 0,
        q = 0,
        down = 0,
        n = path.length - 1;
      for (let i = 1; i <= n; i++) {
        peak = Math.max(peak, path[i]);
        dd = Math.min(dd, path[i] / peak - 1);
        let x = path[i] / path[i - 1] - 1;
        s += x;
        q += x * x;
        down += Math.min(x, 0) ** 2;
      }
      let vol = Math.sqrt(Math.max(0, (q - (s * s) / n) / (n - 1)) * 252),
        cagr = nav ** (252 / n) - 1;
      return {
        path,
        cagr,
        turnover: (turn * 252) / n,
        drawdown: dd,
        trades,
        vol,
        sharpe: vol ? ((s / n) * 252) / vol : null,
        sortino: down ? (s / n) * Math.sqrt((252 * n) / down) : null,
        calmar: dd ? -cagr / dd : null,
      };
    }
    let net = book("basket", c.bps / 10000),
      bench = book(c.benchmark, 0);
    return {
      config: c,
      dates: dates.slice(start - 1, end + 1),
      gross: book("basket", 0),
      net,
      bench,
      gap: net.cagr - bench.cagr,
      source:
        "Jackson Crow v2 · later survivors · adjusted-price diagnostic only",
    };
  }
  return { reason, load, compute };
})();

;
"use strict";
(() => {
  const {
    X,
    rows,
    registry: R,
    by,
    examples,
    models,
    run,
    validate,
    original,
    options,
    filters,
    modes,
    history: studies,
    correlation,
    call,
  } = IndexScopeV3;
  const keys = Object.keys,
    entries = Object.entries,
    F = Number.isFinite,
    e = esc,
    fmt = (n, d = 2) => (F(n) ? n.toFixed(d) : "—"),
    pc = (x) => (F(x) ? fmt(x * 100) + "%" : "—"),
    sum = (a) => a.reduce((x, y) => x + y, 0),
    median = (a) => {
      let b = a.slice().sort((x, y) => x - y);
      return (
        (b[Math.floor(b.length / 2)] + b[Math.floor((b.length - 1) / 2)]) / 2
      );
    };
  const tabs = {
    "": "Research Overview",
    library: "Strategy Library",
    builder: "Strategy Builder",
    history: "Historical Backtests",
    factors: "Factor Research",
    tracker: "Prospective Tracker",
    methods: "Methodology & Data Coverage",
    academy: "Quant Lab Academy",
  };
  const link = (k, l = tabs[k]) =>
      '<a href="#lab' + (k ? "/" + k : "") + '">' + e(l) + "</a>",
    company = (t) =>
      '<a href="#company/' + encodeURIComponent(t) + '">' + e(t) + "</a>";
  const panel = (title, html) =>
      "<section><h2>" + e(title) + "</h2>" + html + "</section>",
    grid = (...a) => '<div class="vg">' + a.join("") + "</div>",
    stat = (label, v) =>
      '<div class="vs">' + e(label) + "<strong>" + e(v) + "</strong></div>",
    table = (h, a) =>
      '<div class="vt" tabindex="0"><table><thead><tr>' +
      h.map((v) => '<th scope="col">' + e(v) + "</th>").join("") +
      "</tr></thead><tbody>" +
      a
        .map(
          (r) => "<tr>" + r.map((v) => "<td>" + v + "</td>").join("") + "</tr>",
        )
        .join("") +
      "</tbody></table></div>";
  const btn = (id, text) =>
      '<button type="button" id="v' + id + '">' + e(text) + "</button>",
    select = (id, label, list, v) =>
      "<label>" +
      e(label) +
      '<select id="v' +
      id +
      '">' +
      list
        .map((x) => {
          let [a, b] = Array.isArray(x) ? x : [x, x];
          return (
            '<option value="' +
            e(a) +
            '"' +
            (String(a) === String(v) ? " selected" : "") +
            ">" +
            e(b) +
            "</option>"
          );
        })
        .join("") +
      "</select></label>",
    input = (k, l, v, type = "number") =>
      "<label>" +
      e(l) +
      '<input type="' +
      type +
      '" step="any" id="v' +
      k +
      '" value="' +
      e(v ?? "") +
      '"></label>';
  const get = (k) => $("v" + k),
    val = (k) => get(k).value,
    put = (k, s) => (get(k).innerHTML = s),
    on = (k, fn) => (get(k).onclick = fn);
  const bar = (label, x, max, text) =>
    '<div class="vb" title="' +
    e(label) +
    '"><span>' +
    e(label) +
    '</span><div><i style="width:' +
    Math.max(0, Math.min(100, (100 * x) / (max || 1))) +
    '%"></i></div><b>' +
    e(text) +
    "</b></div>";
  function download(name, obj) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" }),
    );
    a.download = name + ".json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  const storage = "indexscope.strategies.v1";
  let saved = [],
    notice = "",
    draft = structuredClone(examples[0]),
    factor = "residual",
    second = "earnings";
  try {
    saved = JSON.parse(localStorage.getItem(storage) || "[]").map(validate);
  } catch {
    notice =
      "Local library unavailable or incompatible. Export JSON to keep changes.";
  }
  const all = () => examples.concat(saved);
  function home() {
    put(
      "main",
      grid(
        stat("Current universe", rows.length + " stocks"),
        stat("Screening factors", keys(R).length),
        stat(
          "Archived tests",
          studies.reduce((n, h) => n + h.results.length, 0) + " runs",
        ),
        stat("Recorded cohorts", "Inactive"),
      ) +
        panel(
          "Build a research screen",
          "<p>Start with a question. Choose a template, change its weights and inspect the companies left out. Each score describes today’s snapshot.</p>" +
            grid(
              ...examples.map((c, i) => {
                let z = run(c);
                return (
                  "<article><small>EXPERIMENTAL · " +
                  z.ranked.length +
                  " ELIGIBLE</small><h3>" +
                  e(c.name) +
                  "</h3>" +
                  c.factors
                    .map((f) => bar(R[f.id].name, f.weight, 50, f.weight + "%"))
                    .join("") +
                  btn("ex" + i, "Open builder →") +
                  "</article>"
                );
              }),
            ),
        ) +
        grid(
          panel(
            "Cross-sectional evidence",
            "Explore distributions and shared signals. <p>" +
              link("factors", "Inspect factors →") +
              "</p>",
          ),
          panel(
            "Historical evidence",
            "2010–March 2020 · survivor-biased price replays. <p>" +
              link("history", "Explore prior research →") +
              "</p>",
          ),
          panel(
            "Forward evidence",
            "No prospective records. <p>" +
              link("tracker", "Review entry rules →") +
              "</p>",
          ),
        ),
    );
    examples.forEach((c, i) => on("ex" + i, () => edit(c)));
  }
  window.openLabDraft=c=>{edit(validate(c));render()};
  function edit(c) {
    draft = structuredClone(c);
    location.hash = "lab/builder";
  }
  function library() {
    let a = all(),
      names = a.map((c, i) => [
        i,
        (i < 4 ? "Template " : "Revision ") +
          (i < 4 ? i + 1 : i - 3) +
          " · " +
          c.name,
      ]);
    put(
      "main",
      panel(
        "Local strategy versions",
        "<p>Saving appends a revision on this browser and origin. Open any revision to restore it. Keep JSON backups. " +
          e(notice) +
          "</p>" +
          table(
            ["Version", "Configuration", "Eligible", "Actions"],
            a.map((c, i) => [
              e(names[i][1]),
              e(c.mode) + " · " + c.count + " · " + c.allocation,
              run(c).ranked.length,
              btn("open" + i, "Open") +
                btn("dup" + i, "Duplicate") +
                btn("json" + i, "Export"),
            ]),
          ) +
          '<label>Import strategy JSON<input id="vload" type="file" accept=".json"></label><p role="alert" id="vmsg"></p>',
      ) +
        panel(
          "Compare current portfolios",
          grid(
            select("a", "First", names, 0),
            select("b", "Second", names, 1),
          ) + '<div id="vdiff"></div>',
        ) +
        panel(
          "Original eight · fixed definitions",
          table(
            ["Model", "Eligible", "Current leaders", "Inspect"],
            models.map((m) => [
              e(m),
              original(m).length,
              original(m)
                .slice(0, 5)
                .map((x) => company(x.t))
                .join(" · "),
              '<a href="#models">Models →</a>',
            ]),
          ),
        ),
    );
    a.forEach((c, i) => {
      on("open" + i, () => edit(c));
      on("dup" + i, () => edit({ ...c, name: c.name.slice(0, 73) + " copy" }));
      on("json" + i, () => download("strategy", c));
    });
    get("load").onchange = async () => {
      try {
        let f = get("load").files[0];
        if (!f || f.size > 32768) throw Error("Choose a JSON file under 32 KB");
        edit(validate(JSON.parse(await f.text())));
      } catch {
        get("msg").textContent =
          "Import rejected. Check schema, weights and filters.";
      }
    };
    function diff() {
      let [x, y] = ["a", "b"].map((k) =>
          run(a[val(k)]).portfolio.filter((r) => r.weight > 0),
        ),
        ts = [...new Set([...x, ...y].map((r) => r.t))],
        lookup = (b, t) => pc(b.find((r) => r.t === t)?.weight);
      put(
        "diff",
        "<p>" +
          (x.length + y.length - ts.length) +
          " shared positions · current targets</p>" +
          table(
            ["Stock", "First weight", "Second weight"],
            ts.map((t) => [company(t), lookup(x, t), lookup(y, t)]),
          ),
      );
    }
    get("a").onchange = get("b").onchange = diff;
    diff();
  }
  const factorList = keys(R)
    .sort((a, b) => R[a].group.localeCompare(R[b].group))
    .map((k) => [k, R[k].group + " · " + R[k].name]);
  function builder() {
    let c = draft;
    put(
      "main",
      panel(
        "01   /   Define your score",
        grid(
          input("name", "Strategy name", c.name, "text"),
          select("mode", "Rank within", modes, c.mode),
        ) +
          '<div id="vweights"></div><div class="va">' +
          btn("add", "+ Factor") +
          btn("norm", "Normalize to 100%") +
          '<strong id="vtotal"></strong></div><p>High rewards larger values. Low reverses the percentile. Rank before filtering, using ≥10 observations per peer group or ≥2 across the universe.</p>',
      ) +
        panel(
          "02   /   Eligibility & portfolio",
          "<details " +
            (keys(c.filters).length ? "open" : "") +
            "><summary>Eligibility filters · blank means unrestricted</summary>" +
            grid(
              ...entries(filters).map(([k, l]) =>
                options[k]
                  ? select(k, l, [["", "Any"], ...options[k]], c.filters[k])
                  : input(k, l, c.filters[k]),
              ),
            ) +
            "</details>" +
            grid(
              input("count", "Top N", c.count),
              select(
                "allocation",
                "Allocate by",
                ["Equal", "Score"],
                c.allocation,
              ),
              input("position", "Max stock %", c.position),
              input("sectorCap", "Max sector %", c.sector),
              select("period", "Rebalance", ["Monthly", "Quarterly"], c.period),
              input("bps", "Cost per side (bp)", c.bps),
              select(
                "benchmark",
                "Benchmark",
                [["EW", "Eligible equal weight"], "SPY", "RSP"],
                c.benchmark,
              ),
            ) +
            '<p>Frequency, costs and benchmark apply to evaluation only. Caps redistribute within the top N. Unfillable amounts remain cash.</p><div class="va">' +
            btn("go", "Generate rankings") +
            btn("save", "Save revision") +
            btn("export", "Export JSON") +
            btn("results", "Export results") +
            '</div><p role="status" id="vmsg"></p>',
        ) +
        '<div id="vout"></div>',
    );
    function weights() {
      put(
        "weights",
        c.factors
          .map(
            (f, i) =>
              '<div class="vf">' +
              select("id" + i, "Factor", factorList, f.id) +
              select("dir" + i, "Prefer", ["high", "low"], f.direction) +
              input("w" + i, "Weight %", f.weight) +
              btn("del" + i, "Remove") +
              "</div>",
          )
          .join(""),
      );
      c.factors.forEach((f, i) => {
        on("del" + i, () => {
          read();
          c.factors.splice(i, 1);
          weights();
          dirty();
        });
        get("id" + i).onchange = () =>
          (get("dir" + i).value = R[val("id" + i)].direction);
      });
      total();
    }
    function total() {
      get("total").textContent =
        fmt(sum(c.factors.map((_, i) => +val("w" + i)))) + "% allocated";
    }
    function read() {
      for (let k of ["name", "mode", "period", "allocation", "benchmark"])
        c[k] = val(k);
      for (let k of ["count", "position", "bps", "sectorCap"])
        c[k === "sectorCap" ? "sector" : k] = get(k).valueAsNumber;
      c.filters = Object.fromEntries(
        keys(filters)
          .filter((k) => val(k) !== "")
          .map((k) => [k, options[k] ? val(k) : +val(k)]),
      );
      c.factors = c.factors.map((_, i) => ({
        id: val("id" + i),
        direction: val("dir" + i),
        weight: +val("w" + i),
      }));
    }
    function dirty() {
      total();
      put("out", "");
      get("msg").textContent = "Generate rankings to apply changes.";
    }
    weights();
    get("main").oninput = (ev) => {
      if (!get("out").contains(ev.target)) {
        if (ev.target.id.startsWith("vid"))
          get("dir" + ev.target.id.slice(3)).value =
            R[ev.target.value].direction;
        read();
        dirty();
      }
    };
    on("add", () => {
      read();
      let id = keys(R).find((k) => !c.factors.some((f) => f.id === k));
      if (id) c.factors.push({ id, direction: R[id].direction, weight: 10 });
      weights();
      dirty();
    });
    on("norm", () => {
      read();
      let t = sum(c.factors.map((f) => f.weight));
      if (t > 0 && c.factors.every((f) => f.weight > 0)) {
        let rest = 100;
        c.factors.forEach((f, i) => {
          f.weight =
            i === c.factors.length - 1
              ? +rest.toFixed(6)
              : +((100 * f.weight) / t).toFixed(6);
          rest -= f.weight;
        });
        weights();
        dirty();
      } else get("msg").textContent = "Enter positive weights first.";
    });
    function apply(action) {
      try {
        read();
        let z = run(c);
        get("msg").textContent = "Snapshot · " + X.date;
        results(z);
        if (action === "save") {
          if (notice) throw Error(notice);
          let next = saved.concat(z.config);
          try {
            localStorage.setItem(storage, JSON.stringify(next));
          } catch {
            throw Error("Storage unavailable. Export JSON instead.");
          }
          saved = next;
          get("msg").textContent =
            "Saved revision " +
            saved.length +
            " · open Strategy Library to restore";
        }
        if (action === "export") download("strategy", z.config);
        if (action === "results")
          download("screen-" + X.date, call("custom", { config: c }));
      } catch (err) {
        put("out", "");
        get("msg").textContent = err.message;
      }
    }
    for (let k of ["go", "save", "export", "results"]) on(k, () => apply(k));
    apply();
  }
  function results({ ranked, excluded, portfolio, cash, config: c }) {
    let held = portfolio.filter((r) => r.weight > 0);
    function exposure(k) {
      let g = new Map();
      for (let r of held) {
        let v = r[k] || "Unknown";
        g.set(v, (g.get(v) || 0) + r.weight);
      }
      return [...g]
        .sort((a, b) => b[1] - a[1])
        .map(([s, w]) => bar(s, w, 1, pc(w)))
        .join("");
    }
    put(
      "out",
      grid(
        stat("Eligible", ranked.length),
        stat("Excluded", excluded.length),
        stat("Funded positions", held.length + " / " + c.count),
        stat("Residual cash", pc(cash)),
      ) +
        panel(
          "Ranked companies",
          "<p>Each factor shows oriented percentile × weight → points and peer count. A dash in Target means outside the funded allocation.</p>" +
            input("query", "Find company or ticker", "", "search") +
            '<div id="vlist"></div>',
        ) +
        grid(
          panel("Sector weights", exposure("s")),
          panel("Market cap · USD", exposure("size")),
          panel(
            "Shared names · original top 25",
            models
              .map((m) => {
                let n = held.filter((x) => X.top[m].includes(x.t)).length;
                return bar(m, n, 25, String(n));
              })
              .join(""),
          ),
        ) +
        panel(
          "Eligibility exceptions",
          "<details><summary>" +
            excluded.length +
            " exclusions</summary>" +
            table(
              ["Company", "Reason"],
              excluded.map((r) => [company(r.t), e(r.reasons.join(" · "))]),
            ) +
            "</details>",
        ) +
        panel("Historical feasibility", gate(c) + '<div id="vlocal"></div>'),
    );
    wireReplay(c);
    function list() {
      let q = val("query").trim().toUpperCase();
      put(
        "list",
        table(
          [
            "Rank",
            "Stock",
            "Sector",
            "Score",
            "Target",
            "Compare",
            ...c.factors.map(
              (f) => R[f.id].name + " · " + fmt(f.weight, 1) + "%",
            ),
          ],
          ranked.flatMap(({ t, s, score, weight, parts }, i) => {
            if (!(t + " " + by[t].n).toUpperCase().includes(q)) return [];
            let other = ranked[i === 0 ? 1 : 0];
            return [
              [
                i + 1,
                company(t) + " " + e(by[t].n),
                e(s),
                "<strong>" + fmt(score) + "</strong>",
                weight ? pc(weight) : "—",
                other
                  ? '<a href="#compare/' +
                    t +
                    "/" +
                    other.t +
                    '">vs ' +
                    other.t +
                    "</a>"
                  : "—",
                ...Object.values(parts).map(
                  (p) => fmt(p.p, 1) + " → " + fmt(p.points) + " · n=" + p.n,
                ),
              ],
            ];
          }),
        ),
      );
    }
    get("query").oninput = list;
    list();
  }
  function wireReplay(c) {
    let why = localReplay.reason(c);
    if (why) {
      put("local", "<p>" + why + "</p>");
      return;
    }
    let years = Array.from({ length: 11 }, (_, i) => 2010 + i);
    put(
      "local",
      "<h3>Local technical replay · optional</h3><p>Use only your authorized copy of Jackson Crow v2, converted with lab/local_panel.py. Stays in memory. The 434-name survivor screen uses later sectors and hindsight exclusions. Unverified adjusted prices, missing delistings, no independent validation. First fill follows the first qualifying decision from the previous December. Last mark is no later than March 2020.</p>" +
        grid(
          '<label>Personal panel<input id="vpanel" type="file"></label>',
          select("start", "Start year", years, 2010),
          select("end", "End year", years, 2020),
        ) +
        btn("localGo", "Run local backtest") +
        '<div id="vback" role="status"></div>',
    );
    on("localGo", async () => {
      try {
        put("back", "Checking panel…");
        let target = get("back");
        if (get("panel").files.length)
          await localReplay.load(get("panel").files[0]);
        if (get("back") !== target) return;
        let z = localReplay.compute(c, +val("start"), +val("end"));
        put(
          "back",
          "<p>Exploratory · " +
            z.dates[1] +
            " to " +
            z.dates.at(-1) +
            " · " +
            z.net.trades +
            " rebalances at next close · " +
            c.bps +
            " bp per side · no terminal liquidation · CAGR gap " +
            fmt(z.gap * 100) +
            " pp</p>" +
            table(
              [
                "Leg",
                "CAGR",
                "Volatility",
                "Sharpe",
                "Sortino",
                "Calmar",
                "Max drawdown",
                "Annual turnover",
              ],
              [
                [z.net, "Net"],
                [z.gross, "Gross"],
                [z.bench, c.benchmark + " gross"],
              ].map(([x, l]) => [
                l,
                pc(x.cagr),
                pc(x.vol),
                fmt(x.sharpe),
                fmt(x.sortino),
                fmt(x.calmar),
                pc(x.drawdown),
                fmt(x.turnover) + "×",
              ]),
            ) +
            btn("localSave", "Export daily paths"),
        );
        on("localSave", () => download("local-replay", z));
      } catch (err) {
        if (get("back")) get("back").textContent = err.message;
      }
    });
    for (let k of ["start", "end", "panel"])
      get(k).onchange = () => put("back", "");
  }
  function gate(c) {
    let match = studies[0].models.find(
      (m) =>
        keys(X.weights[m]).length === c.factors.length &&
        c.factors.every(
          (f) => X.weights[m][f.id] === f.weight && f.direction === "high",
        ),
    );
    let why = [];
    if (!match) why.push("No archived run for this factor combination");
    if (c.factors.some((f) => ["annual", "balance"].includes(R[f.id].source)))
      why.push("Historical filing times and capitalizations unavailable");
    if (match === "Momentum Pullback")
      why.push(
        "The original joint positive momentum and published uptrend gate is required",
      );
    if (
      c.mode !== "Universe" ||
      keys(c.filters).length ||
      c.position !== 100 ||
      c.sector !== 100 ||
      c.allocation !== "Equal" ||
      ![10, 25, 50].includes(c.count) ||
      ![0, 10, 25, 50].includes(c.bps)
    )
      why.push(
        "Archive requires universe ranking, equal weights, no filters or caps, 10/25/50 names and 0/10/25/50 bp",
      );
    if (why.length)
      return (
        "<button disabled>Archived match unavailable</button><p>" +
        why.join(". ") +
        ". No verified point-in-time panel is available.</p>" +
        link("history", "Inspect original archive →")
      );
    return (
      "<p>Exact archived settings · " +
      e(match) +
      " · " +
      c.period +
      " · " +
      c.bps +
      " bp versus gross " +
      c.benchmark +
      ". Survivor-biased price replays.</p>" +
      table(
        [
          "Sample",
          "CAGR",
          "Volatility",
          "Sharpe",
          "Worst drawdown",
          "Annual turnover",
          "CAGR gap (pp)",
        ],
        studies.map((h) => {
          let r = h.results.find(
            (r) =>
              r.model === match && r.period === c.period && r.size === c.count,
          ).stats[c.bps];
          return [
            h.matched,
            pc(r.cagr),
            pc(r.volatility),
            fmt(r.sharpe),
            pc(r.max_drawdown),
            fmt(r.annual_turnover) + "×",
            fmt(100 * r.excess[c.benchmark]),
          ];
        }),
      ) +
      link("history")
    );
  }
  function archive() {
    let h = studies[0];
    put(
      "main",
      panel(
        "Archived paths · exploratory",
        "<p>Survivor sample with later sectors and uncertain adjustments. Strategy net of 10 bp per traded dollar versus gross eligible equal weight. Monthly observations miss intramonth losses. The original study below has separate controls.</p>" +
          grid(
            select(
              "sample",
              "Matched names",
              studies.map((v, i) => [i, v.matched]),
              0,
            ),
            select(
              "run",
              "Configuration",
              h.results.map((r, i) => [
                i,
                r.model + " · " + r.period + " · " + r.size,
              ]),
              0,
            ),
            select("metric", "Series", [
              "Growth of $100",
              "Cumulative gap (pp)",
              "Month-end drawdown",
              "12-month excess (pp)",
              "Calendar returns (%)",
              "Monthly traded notional (%)",
              "Month-end sector weight (%)",
            ]),
            select(
              "histSector",
              "Sector for weight chart",
              Object.keys(window.labPaths[434][0].sectors),
              "Industrials",
            ),
            select(
              "from",
              "First year",
              Array.from({ length: 11 }, (_, i) => 2010 + i),
              2010,
            ),
            select(
              "until",
              "Last year",
              Array.from({ length: 11 }, (_, i) => 2010 + i),
              2020,
            ),
          ) +
          '<div id="vchart"></div>' +
          btn("csv", "Export archived run") +
          '<p>The year filter crops the original series. Wealth, peaks and rolling windows keep their earlier history. Turnover sums purchases and sales relative to pre-trade NAV. Sector labels use the later snapshot. Risk statistics below cover the full run.</p><div id="vcopy"></div>',
      ),
    );
    function draw() {
      let r = studies[val("sample")].results[val("run")],
        m = get("metric").selectedIndex,
        peak = [1, 1],
        line = r.detail.line;
      let extra = window.labPaths[studies[val("sample")].matched][val("run")];
      let a =
        m === 4
          ? r.detail.annual.map(([d, n, x, y]) => [d, 100 * x, 100 * y])
          : m >= 5
            ? line.map(([d], i) => [
                d,
                100 *
                  (m === 5 ? extra.turnover : extra.sectors[val("histSector")])[
                    i
                  ],
              ])
            : line.flatMap(([d, x, y], i) => {
                peak = [Math.max(peak[0], x), Math.max(peak[1], y)];
                if (m === 3 && i < 12) return [];
                return [
                  [
                    d,
                    ...(m === 0
                      ? [100 * x, 100 * y]
                      : m === 1
                        ? [100 * (x - y)]
                        : m === 2
                          ? [100 * (x / peak[0] - 1), 100 * (y / peak[1] - 1)]
                          : [
                              100 * (x / line[i - 12][1] - y / line[i - 12][2]),
                            ]),
                  ],
                ];
              });
      a = a.filter(
        ([d]) =>
          +d.slice(0, 4) >= +val("from") && +d.slice(0, 4) <= +val("until"),
      );
      if (!a.length) {
        put("chart", "Choose an ordered range with enough observations.");
        put("copy", "");
        get("csv").hidden = true;
        return;
      }
      get("csv").hidden = false;
      let ys = a.flatMap((x) => x.slice(1)),
        lo = Math.min(0, ...ys),
        hi = Math.max(...ys, 0),
        y = (v) => 180 - (160 * (v - lo)) / (hi - lo || 1),
        x = (i) => 65 + (600 * i) / Math.max(1, a.length - 1);
      put(
        "chart",
        "<p>" +
          e(a[0][0]) +
          " – " +
          e(a.at(-1)[0]) +
          " · " +
          e(val("metric")) +
          (m === 4
            ? " · 2020 partial"
            : m === 6
              ? " · " + e(val("histSector"))
              : "") +
          '</p><svg viewBox="0 0 730 220" role="img" aria-label="' +
          e(val("metric")) +
          '"><path stroke="#aabaca" d="M65 ' +
          y(0) +
          'H665"/>' +
          [hi, (hi + lo) / 2, lo]
            .map((v) => '<text x="0" y="' + y(v) + '">' + fmt(v, 1) + "</text>")
            .join("") +
          a[0]
            .slice(1)
            .map(
              (_, j) =>
                '<polyline fill="none" stroke="' +
                (j ? "#8572be" : "#007665") +
                '" stroke-width="2.6" points="' +
                a.map((b, i) => x(i) + "," + y(b[j + 1])).join(" ") +
                '"/>',
            )
            .join("") +
          a
            .map(
              ([d, ...v], i) =>
                '<circle cx="' +
                x(i) +
                '" cy="' +
                y(v[0]) +
                '" r="' +
                (a.length < 20 ? 5 : 2) +
                '" fill="#047665"><title>' +
                d +
                " · " +
                v.map((x) => fmt(x)).join(" / ") +
                "</title></circle>",
            )
            .join("") +
          '<text x="65" y="211">' +
          a[0][0] +
          '</text><text x="665" text-anchor="end" y="211">' +
          a.at(-1)[0] +
          "</text></svg><p>Teal · " +
          (m === 1 || m === 3 ? "strategy minus eligible EW" : "strategy") +
          (a[0].length === 3 ? " &nbsp; Purple · gross eligible EW" : "") +
          "</p><details><summary>Chart data</summary>" +
          table(
            [
              "Observation",
              val("metric"),
              ...(a[0].length === 3 ? ["Gross EW"] : []),
            ],
            a.map(([d, ...v]) => [d, ...v.map((x) => fmt(x))]),
          ) +
          "</details>",
      );
      get("chart").insertAdjacentHTML(
        "beforeend",
        "<p>Full run · 10 bp · zero cash rate · daily regression against gross SPY with matched entry</p>" +
          grid(
            stat("Sortino", fmt(extra.sortino)),
            stat("Calmar", fmt(extra.calmar)),
            stat("Beta", fmt(extra.beta)),
            stat("Annual intercept", pc(extra.alpha)),
            stat("HAC SE · lag 63", pc(extra.se)),
          ) +
          "<p>The intercept is descriptive. Later membership and multiple comparisons limit inference.</p>",
      );
      on("csv", () =>
        download("archive", {
          ...call("historical", r),
          sample: studies[val("sample")].matched,
          extra,
          metric: val("metric"),
          sector: val("histSector"),
          chart: a,
        }),
      );
      put(
        "copy",
        r.model === "Momentum Pullback"
          ? "Uptrend gate applies. See original study below."
          : btn("clone", "Load these weights in Builder"),
      );
      if (get("clone"))
        on("clone", () =>
          edit({
            ...examples[0],
            name: r.model + " copy",
            count: r.size,
            period: r.period,
            factors: entries(X.weights[r.model]).map(([id, weight]) => ({
              id,
              weight,
              direction: "high",
            })),
          }),
        );
    }
    for (let k of ["sample", "run", "metric", "histSector", "from", "until"])
      get(k).onchange = draw;
    draw();
    $("body").hidden = false;
    quantLab();
  }
  function factors() {
    put(
      "main",
      panel(
        "Compare factors · " + X.date,
        grid(
          select("f", "Factor", factorList, factor),
          select("g", "Compare with", factorList, second),
          select("basis", "Peer group", modes, modes[0]),
        ) +
          '<p>Raw distributions use observed values. Rankings use preferred direction. Correlations use pairwise Spearman ranks of oriented percentiles. Ties and incomplete samples affect overlap.</p><div id="vstats"></div>',
      ) + '<div id="vheat"></div>',
    );
    function draw() {
      factor = val("f");
      second = val("g");
      let mode = val("basis"),
        cols = {},
        ids = keys(R);
      for (let k of ids) {
        let ranks = IndexScopeV3.ranks(k, mode);
        cols[k] = rows.map((r) => {
          let p = ranks[r.t]?.p;
          return F(p) && R[k].direction === "low" ? 100 - p : p;
        });
      }
      let order = (k) =>
        rows
          .map(({ t, s }, i) => ({ t, s, i, p: cols[k][i], v: by[t].raw[k] }))
          .filter((r) => F(r.p))
          .sort((a, b) => b.p - a.p || a.t.localeCompare(b.t));
      let list = order(factor),
        b = order(second),
        raw = rows.map((r) => r.raw[factor]).filter(F),
        min = Math.min(...raw),
        max = Math.max(...raw),
        bins = Array(8).fill(0);
      raw.forEach(
        (x) =>
          bins[Math.min(7, Math.floor(((x - min) / (max - min || 1)) * 8))]++,
      );
      let rel = correlation(cols[factor], cols[second]),
        shared = list
          .slice(0, 25)
          .filter((x) => b.slice(0, 25).some((y) => x.t === y.t)).length;
      const extreme = (a) =>
        table(
          ["Stock", "Value", "Percentile", "Peer n", R[second].name + " pct"],
          a.map((r) => [
            company(r.t),
            fmt(r.v, 4),
            fmt(r.p, 1),
            IndexScopeV3.ranks(factor, mode)[r.t].n,
            fmt(cols[second][r.i], 1),
          ]),
        );
      put(
        "stats",
        "<p>" +
          e(R[factor].formula) +
          " · " +
          e(R[factor].limit) +
          "</p>" +
          grid(
            stat(
              "Ranked / missing raw",
              list.length + " / " + (rows.length - raw.length),
            ),
            stat("Spearman · n=" + rel.n, fmt(rel.r, 3)),
            stat("Shared top 25", shared),
          ) +
          grid(
            panel(
              "Distribution · lower edge",
              bins
                .map((v, i) =>
                  bar(
                    "≥ " + fmt(min + (i * (max - min)) / 8, 3),
                    v,
                    Math.max(...bins),
                    v,
                  ),
                )
                .join(""),
            ),
            panel(
              "Sector medians",
              table(
                ["Sector", "n", "Raw median"],
                options.sector.map((s) => {
                  let v = rows
                    .filter((r) => r.s === s)
                    .map((r) => r.raw[factor])
                    .filter(F);
                  return [e(s), v.length, fmt(median(v), 4)];
                }),
              ),
            ),
            panel(
              "Original model relationships",
              table(
                ["Model", "ρ", "Pairs"],
                models.map((m) => {
                  let p = correlation(
                    cols[factor],
                    rows.map((r) => r.scores[m]),
                  );
                  return [e(m), fmt(p.r), p.n];
                }),
              ),
            ),
          ) +
          grid(
            panel("Highest ranked", extreme(list.slice(0, 10))),
            panel("Lowest ranked", extreme(list.slice(-10).reverse())),
          ) +
          btn("factorExport", "Export factor ranks") +
          "<p>No matured labels. Predictive spreads, information coefficients and significance remain unavailable.</p>",
      );
      on("factorExport", () =>
        download("factor", {
          asOf: X.date,
          mode,
          factor,
          inputs: X.inputs,
          list,
        }),
      );
      put(
        "heat",
        panel(
          "Correlation matrix",
          "<p>Choose a cell to inspect the pair. Teal means positive, amber negative. Shared signals can duplicate exposure.</p>" +
            table(
              ["Factor", ...ids.map((_, i) => i + 1)],
              ids.map((k, i) => [
                i + 1 + " · " + R[k].name,
                ...ids.map((j, l) => {
                  let { n, r } = correlation(cols[k], cols[j]);
                  return (
                    '<button data-pair="' +
                    i +
                    "," +
                    l +
                    '" title="' +
                    R[k].name +
                    " / " +
                    R[j].name +
                    " · " +
                    n +
                    ' pairs" style="background:rgba(' +
                    (r < 0 ? "237,160,60" : "15,169,137") +
                    "," +
                    Math.abs(r) * 0.57 +
                    ')">' +
                    fmt(r, 2) +
                    "</button>"
                  );
                }),
              ]),
            ),
        ),
      );
      get("heat").onclick = (ev) => {
        if (ev.target.dataset.pair) {
          let [a, b] = ev.target.dataset.pair.split(",");
          get("f").value = ids[a];
          get("g").value = ids[b];
          draw();
          get("f").scrollIntoView();
        }
      };
    }
    for (let k of ["f", "g", "basis"]) get(k).onchange = draw;
    draw();
  }
  function tracker() {
    const events = []; // Deliberately disconnected until independent approval of signed evidence.
    put(
      "main",
      panel(
        "Prospective cohorts · recording disabled",
        "<p>No signals have been recorded here. A model snapshot is not a timestamped forecast. Overlapping cohorts share returns and cannot be compounded into an independent track record.</p>" +
          grid(
            select("model", "Model", models),
            select("size", "Top N", [10, 25, 50], 25),
            select("h", "Sessions", [21, 63, 126, 252]),
            select("ref", "Control", ["SPY", "RSP", "EW"]),
            select("fee", "Cost each side (bp)", [0, 5, 10, 25], 10),
          ) +
          '<div id="vtrack"></div>',
      ) +
        panel(
          "Prepared model definitions · " + X.version,
          table(
            ["Model", "Eligible now", "10 / 25 / 50 capacity"],
            models.map((m) => [
              m,
              original(m).length,
              [10, 25, 50]
                .map((n) => (original(m).length >= n ? "Yes" : "No"))
                .join(" / "),
            ]),
          ) +
            "<p>Equal initial weights at next session close. Exit after the selected number of additional exchange sessions. EW holds every eligible name from the same signal. Cost each leg independently. Missing marks, unverified actions or unpaid delistings block complete results.</p>",
        ),
    );
    function update() {
      const selected=original(val("model")).slice(0,+val("size"))
      const preview=panel("Candidate preview · "+X.date,"<p>Current screen only. No portfolio or forecast has been recorded. The proposed entry is the next trading session’s close. Compare after "+val("h")+" more sessions against "+e(val("ref"))+" at "+val("fee")+" bp per side. Overlapping selections are separate observations.</p>"+(selected.length<+val("size")?"Too few eligible names.":table(["Stock","Model score","Initial target"],selected.map(x=>[company(x.t),fmt(x.score),pc(1/selected.length)]))))
      let a = events.filter(
          (x) =>
            x.model === val("model") &&
            x.size === +val("size") &&
            x.h === +val("h") &&
            x.fee === +val("fee"),
        ),
        done = a.filter((x) => x.status === "mature"),
        v = done.map((x) => x.excess[val("ref")]);
      put(
        "track",
        preview+grid(
          stat("Latest signal", a.at(-1)?.date || "—"),
          stat("Active", a.filter((x) => x.status === "active").length),
          stat("Pending", a.filter((x) => x.status === "pending").length),
          stat("Mature", done.length),
          stat("Unresolved", a.filter((x) => x.status === "unresolved").length),
          stat("Hit rate", pc(v.filter((x) => x > 0).length / v.length)),
          stat("Mean excess", pc(sum(v) / v.length)),
          stat("Median excess", pc(median(v))),
        ) +
          table(
            [
              "Signal",
              "Version",
              "Net return",
              "Benchmark",
              "Excess",
              "Cohort drawdown",
            ],
            done.map((x) => [
              e(x.date),
              e(x.version),
              pc(x.net),
              pc(x.net - x.excess[val("ref")]),
              pc(x.excess[val("ref")]),
              pc(x.drawdown),
            ]),
          ),
      );
    }
    for (let k of ["model", "size", "h", "ref", "fee"])
      get(k).onchange = update;
    update();
  }
  function methods() {
    put(
      "main",
      panel(
        "Evidence boundaries",
        "<p>All current scores are descriptive. The original eight retain producer gates and weights. Custom screens use average tied ranks scaled from 0 to 100. Sector and size comparisons are exploratory within-group ranks, not validated risk neutralization. USD cap boundaries are 2, 10, 50 and 200 billion. No imputation. Low reverses a percentile.</p><p>Period ends are not publication dates. Annual cache " +
          e(D.fetched) +
          ". Structural breaks can exclude annual yields even when a current capitalization exists. Repeated sampled prices can reduce eligibility. No historical point-in-time factor panel or verified prospective outcomes. Market regime research and optimization remain deferred.</p><p>" +
          e(D.monitor.alerts.join(" · ")) +
          "</p>" +
          btn("reg", "Export registry and provenance"),
      ) +
        panel(
          "Factor registry · screen/1",
          keys(R)
            .map((k) => {
              let r = R[k];
              return (
                "<details><summary>" +
                r.name +
                " · " +
                rows.filter((x) => F(x.raw[k])).length +
                " / " +
                rows.length +
                " · " +
                r.source +
                "</summary><p>" +
                k +
                " · " +
                r.formula +
                "</p><p>Inputs · " +
                e(r.inputs) +
                " · as of " +
                r.asOf +
                "</p><p>" +
                r.direction +
                " preferred · " +
                r.frequency +
                " · " +
                r.limit +
                ". " +
                r.missing +
                ". " +
                r.history +
                "</p></details>"
              );
            })
            .join(""),
        ) +
        panel(
          "Source fingerprints · " + D.monitor.current.created,
          table(
            ["Source", "SHA-256"],
            entries(X.inputs).map(([k, v]) => [e(k), e(v)]),
          ),
        ),
    );
    on("reg", () => download("registry", call("quality")));
  }
const course = [
  [
    "start",
    "Your first screen",
    "Choose a question and find companies to investigate.",
  ],
  [
    "score",
    "Read a score",
    "Move the sliders to see where each point comes from.",
  ],
  [
    "catalog",
    "Explore 24 factors",
    "Find the measure that fits your question.",
  ],
  [
    "build",
    "Build a strategy",
    "Choose peers, filters and weights. Save your work.",
  ],
  [
    "cash",
    "Allocate a portfolio",
    "See how limits affect a hypothetical $100,000.",
  ],
  [
    "factor",
    "Spot overlap",
    "Read the heatmap and check for repeated signals.",
  ],
  [
    "past",
    "Read a backtest",
    "Compare results, trading costs and difficult years.",
  ],
  [
    "future",
    "Track a prediction",
    "Understand the timing of a fair forward test.",
  ],
  [
    "routine",
    "Your daily routine",
    "Turn a long list into two companies to research.",
  ],
];
const helpLab = {
  "": [
    "start",
    "Start with Quality Value Momentum. Open its builder and check the date and number of eligible stocks before looking at the leaders.",
  ],
  library: [
    "build",
    "Compare a saved version with a duplicate. Change one setting at a time. Export JSON before switching devices.",
  ],
  builder: [
    "score",
    "Weights say what matters. Filters decide who can enter. Generate rankings, then check the exclusions and cash balance before reading the first score.",
  ],
  history: [
    "past",
    "Compare the same size and frequency across both samples. Inspect the worst loss and the gross equal-weight control. These samples omit many former members.",
  ],
  factors: [
    "factor",
    "Choose two factors and check the number of pairs. A dark teal cell can mean you’re rewarding the same pattern twice.",
  ],
  tracker: [
    "future",
    "Recording is off. Empty statistics mean there are no verified completed observations.",
  ],
  methods: [
    "catalog",
    "Expand a factor to check its definition, preferred direction and sample count. Missing records can change who is ranked.",
  ],
};
function labHint(k) {
  let [slug, text] = helpLab[k],
    mode = false;
  try {
    mode = localStorage.getItem("lab.help") === "yes";
  } catch {}
  $("vmain").insertAdjacentHTML(
    "beforebegin",
    '<div class="acHint"><details ' +
      (mode ? "open" : "") +
      "><summary>What should I look for?</summary><p>" +
      text +
      ' <a href="#lab/academy/' +
      slug +
      '">Read this lesson →</a></p></details><label><input type="checkbox" ' +
      (mode ? "checked" : "") +
      "> Beginner mode</label></div>",
  );
  let box = document.querySelector(".acHint");
  box.querySelector("input").onchange = (ev) => {
    let b = ev.target.checked;
    box.querySelector("details").open = b;
    try {
      localStorage.setItem("lab.help", b ? "yes" : "no");
    } catch {}
  };
}
function academy() {
  const ix = Math.max(
      0,
      course.findIndex((x) => x[0] === location.hash.split("/")[2]),
    ),
    [slug, title, sub] = course[ix];
  const go = (i, label) =>
    '<a href="#lab/academy/' +
    course[i][0] +
    '">' +
    e(label || course[i][1]) +
    "</a>";
  const lesson = (name, body) => "<h3>" + name + "</h3><p>" + body + "</p>";
  const cards = (a) =>
    a
      .map(
        ([x, y]) =>
          "<details><summary>" + x + "</summary><p>" + y + "</p></details>",
      )
      .join("");
  const task = (t, l) =>
    '<div class="acTask"><b>Try it yourself</b><p>' + t + "</p>" + l + "</div>";
  const list = (a) =>
    "<ol>" + a.map((x) => "<li>" + x + "</li>").join("") + "</ol>";
  const text = {
    start:
      lesson(
        "What makes a company worth a closer look?",
        "Imagine asking an analyst to find 25 profitable companies with reasonable prices and strong recent performance. A strategy turns that request into a repeatable set of instructions. A factor is one thing you can measure, like profit per dollar of sales.",
      ) +
      list([
        "<b>Open the first template.</b> Choose Quality Value Momentum under " +
          link("", "Research Overview") +
          ". The four weights are already set.",
        "<b>Keep Universe selected.</b> Leave the filters blank, Top N at 25 and allocation at Equal. Click Generate rankings. No trades are placed.",
        "<b>Check eligibility.</b> Expand Eligibility exceptions. Was a stock left out because it failed a rule or because a number was missing?",
        "<b>Read the first row.</b> Find the factor contributing the most points. Open the ticker and check whether the business supports that story.",
        "<b>Compare two companies.</b> Follow the comparison link. Look for a risk the score misses, such as falling revenue or rising debt.",
      ]) +
      lesson(
        "Which template fits your question?",
        "These are experiments. The eight original strategies stay separate.",
      ) +
      examples
        .map(
          (c, i) =>
            "<details><summary>" +
            e(c.name) +
            "</summary><p>" +
            [
              "Are strong stocks also profitable and reasonably priced? Look for the biggest contributor.",
              "Are sales and profit increasing together? A weak prior year can exaggerate growth.",
              "Is trading getting quieter while momentum improves? A breakout can go either way.",
              "Does cash flow support the valuation? Lower volatility can still mean substantial losses.",
            ][i] +
            "</p>" +
            c.factors
              .map((f) => bar(R[f.id].name, f.weight, 50, f.weight + "%"))
              .join("") +
            btn("try" + i, "Use template in Builder →") +
            "</details>",
        )
        .join("") +
      "<p>Opening a template replaces your unsaved draft. Saved revisions stay in the library.</p>",
    score:
      lesson(
        "A percentile tells you where a company stands",
        "An operating margin of 22% means $22 in operating profit per $100 in sales. A profitability percentile of 90 means the margin ranks above roughly 90% of the comparison group. These two numbers answer different questions.",
      ) +
      '<div class="acDemo"><small>FICTIONAL • ABC INDUSTRIES</small><output id="acScore" aria-live="polite"></output>' +
      examples[0].factors
        .map(
          (f, i) =>
            "<label>" +
            R[f.id].name +
            " · " +
            f.weight +
            '% <b id="acP' +
            i +
            '"></b><input type="range" min="0" max="100" value="' +
            [95, 80, 90, 75][i] +
            '"></label>',
        )
        .join("") +
      btn("resetScore", "Reset example") +
      "</div>" +
      lesson(
        "Read 95 → 33.25 · n = 450",
        "The oriented percentile is 95. A 35% weight gives 95 × 0.35 = 33.25 points. There were 450 usable observations for that factor. Add all four contributions to get the score.",
      ) +
      lesson(
        "How strong is a score of 87?",
        "It fits this model well. As informal reading aids, 90–100 is very strong, 80–89 strong, 70–79 favorable, 60–69 moderately favorable, 40–59 mixed and below 40 weak. These bands have no validated predictive meaning. A score of 87 says nothing about an 87% chance of profit. N/A can mean missing inputs or an unmet rule.",
      ),
    catalog:
      '<label>Search by name, topic or question<input id="acFind" type="search" placeholder="Try debt, volume or risk"></label><p id="acCount" role="status"></p><div id="acTerms"></div>',
    build:
      lesson(
        "Start with one sentence",
        "Write down what you want to find. For example, “I want profitable companies that look inexpensive and are gaining strength.” Choose factors for those characteristics and give your most important idea the largest weight.",
      ) +
      cards([
        [
          "Rank within · Who is the competition?",
          "Universe compares all usable names. Sector compares similar businesses. Size uses USD market cap bands divided at $2B, $10B, $50B and $200B. Sector × size requires both matches. Group ranks need 10 observations per factor, universe ranks need two. Sector momentum often ties within one sector.",
        ],
        [
          "High or low · Which end should win?",
          "High rewards larger values. Low converts a percentile of 80 into 20. Choose Low for less volatility. Financial strength already reverses debt, so High favors less leverage.",
        ],
        [
          "Weights · How important is each factor?",
          "Use positive percentages totaling 100. Normalize changes weights of 50, 50 and 25 into 40, 40 and 20. It keeps the same proportions.",
        ],
        [
          "Sector, industry and size · Which businesses?",
          "Select a sector or a narrower industry. Minimum cap uses billions of dollars, so 10 means $10 billion. Leave a filter blank to remove that restriction. Filters apply after ranking.",
        ],
        [
          "Price trend · Which direction?",
          "Above 200-day price requires the close above its long average. The 50-day option responds faster. Minimum momentum is a percentage. A stock can pass one test and fail the other.",
        ],
        [
          "Earnings and cash · Can the business support its price?",
          "Positive earnings and free cash flow require usable positive yields. Minimum operating margin uses percent. A max positive P/E of 35 excludes losses and companies priced above 35 times earnings. Max leverage of 1 requires debt no greater than equity with a usable nonnegative ratio.",
        ],
        [
          "Liquidity, volatility and quality · Can I use the data?",
          "Minimum daily liquidity uses 50-day average trading dollars in millions. Max volatility of 40 means 40% annualized. The quality switch checks for a dated daily record, size group and revenue date. It cannot verify every observation.",
        ],
        [
          "Save, restore and compare",
          "Name your screen, generate rankings and Save revision. In Strategy Library duplicate it and change one setting. Save again. Compare the funded positions and weights. Open an earlier version to restore it. Export each strategy as a JSON file for backup and import it on another device. Browser storage does not sync.",
        ],
      ]) +
      lesson(
        "Four experiments to enter by hand",
        "Use High unless marked Low. Keep a record of your hypothesis before looking at outcomes.",
      ) +
      cards([
        [
          "Profitable growth",
          "Revenue growth 25%, earnings growth 25%, profitability 25%, financial strength 15%, earnings yield 10%. Try 25 equal positions with a 30% sector ceiling.",
        ],
        [
          "Strong stocks on sale",
          "12–1 momentum 30%, reversal 25%, residual momentum 20%, profitability 15%, financial strength 10%. Require positive earnings and price above the 200-day average. Check the reason for the decline.",
        ],
        [
          "Conservative value",
          "Earnings yield 25%, cash flow yield 25%, strength 20%, profitability 15%, volatility 15% Low. Compare within sectors and inspect exclusions.",
        ],
        [
          "Sector leaders",
          "Sector momentum 30%, sector-relative strength 25%, residual momentum 20%, acceleration 15%, directional volume 10%. Rank across the universe to retain between-sector differences.",
        ],
      ]) +
      task(
        "Change Universe to Sector and compare which companies move.",
        link("builder"),
      ),
    cash:
      lesson(
        "How much goes into each stock?",
        "Top N selects the highest N eligible companies. Equal divides capital evenly. Score divides it in proportion to scores. For scores of 90, 75 and 60, the first receives 90 / 225 = 40% before caps. Higher scores do not prove larger positions are justified.",
      ) +
      '<div class="acDemo"><small>HYPOTHETICAL • EQUAL WEIGHTS</small><output id="acMoney" aria-live="polite"></output><div class="acMeter"><i></i></div><label>Number of stocks <b id="acN"></b><input type="range" min="1" max="50" value="10"></label><label>Maximum stock weight <b id="acCap"></b><input type="range" min="1" max="20" value="5"></label></div>' +
      lesson(
        "Why is there cash left over?",
        "With 10 positions capped at 5% each you can invest only half the money. Move the first slider to 25. This example assumes enough eligible stocks and no sector limit. In the builder, a 25% sector limit can leave more cash if the top names are concentrated. The model redistributes within Top N and never borrows.",
      ) +
      lesson(
        "Check how often you trade",
        "Monthly checks up to 12 times per year. Quarterly checks four times. A basis point is 0.01%. At 10 bp, each $10,000 traded costs $10. Buying and later selling the same dollar amount costs $20. Frequency and costs affect evaluations, not current scores.",
      ) +
      task(
        "Compare funded positions, cash and sector weights before and after applying a cap.",
        link("builder"),
      ),
    factor:
      lesson(
        "Are two factors telling the same story?",
        "Select Residual momentum and Earnings yield. Check the number of companies with both measurements. Click a heatmap cell to change the pair. Spearman correlation compares their ranking order.",
      ) +
      '<div class="acScale"><span>−1 · Opposite</span><span>0 · Weak</span><span>+1 · Similar</span></div>' +
      lesson(
        "Read the color and the sign",
        "Deep teal means similar rankings. Amber means opposing rankings. Near zero means little monotonic relationship. Low correlation alone does not establish predictive value. The comparison uses the preferred directions, so Low volatility and High stability can agree.",
      ) +
      cards([
        [
          "Distribution",
          "Each bar counts raw observations in a range. The label is the lower edge. Long tails can make most stocks appear in just a few bins.",
        ],
        [
          "Sector medians",
          "The middle value is less affected by outliers. For margins of 5%, 10%, 15%, 20% and 80%, the median is 15% while the average is 26%.",
        ],
        [
          "Shared top 25",
          "Fourteen shared companies means fourteen names are in both lists. Shared factors can produce repeated signals across different models.",
        ],
        [
          "Highest and lowest",
          "Compare the raw values, peer counts and percentiles. Open a company to investigate unusual values. Missing observations do not receive a zero score.",
        ],
      ]) +
      task(
        "Compare Momentum with Residual momentum, then compare Earnings yield with Free cash flow yield. Which pair has more shared names?",
        link("factors"),
      ),
    past:
      lesson(
        "Start with the comparison",
        "Choose 434 names, Residual Momentum, quarterly rebalancing and 10 stocks. The archived charts compare the strategy after 10 bp per traded dollar against a gross eligible equal-weight portfolio. Scroll down for the original fee and benchmark controls.",
      ) +
      lesson(
        "Which benchmark answers your question?",
        "SPY represents the cap-weighted market. RSP gives stocks more equal influence. Eligible EW holds every qualifying stock for the same model. If a strategy earned 15%, SPY 11% and eligible EW 16%, stock selection lagged its own pool by one percentage point despite beating SPY. This example is hypothetical.",
      ) +
      lesson(
        "Seven ways to read the charts",
        "The year filter crops the display. It keeps earlier peaks and accumulated wealth.",
      ) +
      cards([
        [
          "Growth of $100",
          "A line ending at $300 means wealth tripled. Look for long periods when the strategy fell behind.",
        ],
        [
          "Cumulative gap",
          "A rising line means the difference in cumulative returns is improving. Below zero means the strategy still trails.",
        ],
        [
          "Drawdown",
          "A fall from a $150,000 peak to $105,000 is a 30% drawdown. Month ends can miss larger daily losses.",
        ],
        [
          "Rolling 12-month excess",
          "Each point compares the preceding year. Look for persistent negative stretches. Adjacent windows share most observations.",
        ],
        [
          "Calendar returns",
          "Check whether one year explains most of the lead. The 2020 observation covers January through March only.",
        ],
        [
          "Monthly turnover",
          "Adds buys and sells relative to portfolio value. More trading increases the impact of costs.",
        ],
        [
          "Sector weights",
          "Look for dependence on one sector. The historical classification uses later sector labels.",
        ],
      ]) +
      lesson("Performance glossary", "Compare risk as well as return.") +
      cards([
        [
          "CAGR and volatility",
          "CAGR is the constant annual rate that compounds to the ending wealth. Volatility measures how widely returns fluctuate. It is not an expected loss.",
        ],
        [
          "Sharpe and Sortino",
          "Sharpe divides annualized arithmetic excess return by volatility. Sortino uses downside variation. This study assumes zero cash return. Compare identical windows.",
        ],
        [
          "Maximum drawdown and Calmar",
          "Maximum drawdown is the worst peak-to-trough decline. Calmar divides CAGR by the magnitude of that loss. A 15% CAGR and 30% loss give 0.5.",
        ],
        [
          "Beta and alpha",
          "Beta estimates market sensitivity. A beta of 1.5 suggests larger moves than the market on average. The annual regression intercept estimates return unexplained by market exposure. It can reflect omitted risks or chance.",
        ],
        [
          "Statistical significance",
          "A p-value gauges how unusual results this extreme would be under a stated null model. A 95% interval from −3 to +7 points includes zero. HAC standard errors account for dependence. Testing many variants raises false-positive risk. Avoid tuning on the same sample.",
        ],
      ]) +
      task(
        "Switch to 441 securities. Both samples use later survivors and uncertain corporate actions from 2010 to March 2020. Missing delistings limit conclusions. Custom technical replays need an authorized local panel. No verified evidence of alpha.",
        link("history"),
      ),
    future:
      lesson(
        "What happens after a signal?",
        "Recording is disabled. The daily dashboard refresh updates the screen. It does not create a verified forecast.",
      ) +
      list([
        "Freeze the full ranking, source hashes, model version and timestamp before trading.",
        "Enter the top 10, 25 or 50 with equal weights at the next trading session’s close.",
        "Compare with SPY, RSP and eligible EW after 21, 63, 126 and 252 additional trading sessions. These are roughly one, three, six and twelve months.",
        "Reconcile dividends, splits, missing observations and delistings. Compare gross and net results at the same cost assumptions.",
      ]) +
      lesson(
        "Read the counters",
        "Latest signal is the last recorded selection. Pending means waiting to enter. Active means waiting for the horizon. Mature means completed. Unresolved means evidence is missing. An empty metric means unavailable.",
      ) +
      lesson(
        "Read the results",
        "Hit rate is the percentage of completed cohorts beating the benchmark. Mean excess is the average gap. Median is the middle gap. Many overlapping cohorts can reflect the same market move. Never compound them as independent portfolio returns.",
      ) +
      link("tracker"),
    routine:
      lesson(
        "Fifteen minutes each morning",
        "Use this checklist to narrow your research. Tick items as you go. It resets when you leave the lesson.",
      ) +
      [
        [
          "01–03",
          "overview",
          "Check the date and market breadth. How many companies are participating?",
        ],
        [
          "04–06",
          "intelligence",
          "Which sectors are gaining strength? Check concentration.",
        ],
        [
          "07–09",
          "opportunities",
          "Find recurring names. Check whether their models share factors.",
        ],
        [
          "10–12",
          "lab/library",
          "Open a saved strategy. Inspect cash, exclusions and the strongest contributors.",
        ],
        [
          "13–15",
          "compare/NVDA/AMD",
          "Compare two businesses. Write down one reason to investigate and one risk.",
        ],
      ]
        .map(
          ([time, url, t]) =>
            '<div class="acCheck"><input type="checkbox" aria-label="Complete minutes ' +
            time +
            '"><a href="#' +
            url +
            '"><b>' +
            time +
            "</b> " +
            t +
            " →</a></div>",
        )
        .join("") +
      lesson(
        "Once a week",
        'Read the <a href="#weekly">Weekly Market Report</a> and <a href="#watchlist">Watchlist & Insiders</a>. Check economic news, changes in leadership and deteriorating holdings. Review correlations before adding another factor.',
      ) +
      task(
        "Keep a dated note of your original idea. Ask what evidence would change your mind. Avoid chasing the best historical result.",
        link("", "Return to Quant Lab"),
      ),
  };
  put(
    "main",
    '<div class="ac"><div class="acHero"><div><small>QUANT LAB ACADEMY &nbsp; / &nbsp; 0' +
      (ix + 1) +
      " OF 09</small><h2>" +
      title +
      "</h2><p>" +
      sub +
      '</p></div><svg viewBox="0 0 300 120" aria-hidden="true">' +
      Array.from(
        { length: 29 },
        (_, i) =>
          '<path d="M0 ' +
          (95 + i) +
          " Q82 " +
          (120 - i * 4) +
          " 145 " +
          (71 + i / 2) +
          " T300 " +
          (7 + i * 2) +
          '" fill="none" stroke="#5cffe1" stroke-opacity="' +
          (0.88 - i * 0.023) +
          '"/>',
      ).join("") +
      '</svg></div><div class="acGrid"><div class="acMenu">' +
      course
        .map(
          (c, i) =>
            '<div class="' +
            (ix === i ? "here" : "") +
            '">' +
            go(i, "0" + (i + 1) + "　" + c[1]) +
            "</div>",
        )
        .join("") +
      '</div><section id="acLesson">' +
      text[slug] +
      '<div class="acFoot">' +
      (ix ? go(ix - 1, "← Previous") : "<span></span>") +
      (ix < 8
        ? go(ix + 1, "Next · " + course[ix + 1][1] + " →")
        : go(0, "Start again ↑")) +
      "</div></section></div></div>",
  );
  if (!ix) examples.forEach((c, i) => on("try" + i, () => edit(c)));
  const demo = document.querySelector(".acDemo");
  if (demo) {
    let sliders = [...demo.querySelectorAll("input")];
    function update() {
      if (slug === "score") {
        let total = 0;
        sliders.forEach((s, i) => {
          let v = (s.value * examples[0].factors[i].weight) / 100;
          total += v;
          $("acP" + i).textContent = s.value + " → " + fmt(v) + " pts";
        });
        $("acScore").textContent = fmt(total) + " / 100";
      } else {
        let [n, c] = sliders.map((s) => +s.value),
          funded = Math.min(n * c, 100);
        $("acN").textContent = n;
        $("acCap").textContent = c + "%";
        $("acMoney").textContent =
          "$" +
          (funded * 1000).toLocaleString("en-US") +
          " invested · " +
          (100 - funded) +
          "% cash";
        demo.querySelector("i").style.width = funded + "%";
      }
    }
    demo.oninput = update;
    update();
    if (slug === "score")
      on("resetScore", () => {
        sliders.forEach((s) => (s.value = s.defaultValue));
        update();
      });
  }
  if (slug === "catalog") {
    const simple = {
      momentum:
        "How much did the stock rise over a year, skipping the latest month? A winner can reverse.",
      residual:
        "How much strength remains after estimated market exposure? A 20% gain versus 12% expected leaves 8 percentage points in a simple example. The model standardizes errors. Sector news can still matter.",
      adjusted:
        "How smooth was the climb? With 30% momentum, 15% volatility gives 2 versus 0.75 at 40% volatility.",
      consistency:
        "How often did the price rise? 42 positive periods out of 62 beat 31. One big loss can still outweigh small gains.",
      acceleration:
        "Is momentum picking up? A recent climb of 12% after 3% suggests improvement. Short bursts can fade.",
      reversal:
        "Has the stock fallen more than market exposure suggests? High means recent weakness. Check whether the reason is temporary.",
      earnings:
        "How much annual profit do you get per dollar of market value? $1B profit on $10B is 10%. Earnings may shrink.",
      cashflow:
        "How much cash remains after capital spending? $1.5B operating cash less $500M spending leaves $1B. Financial companies are excluded.",
      profitability:
        "How much operating profit remains from sales? $25 on $100 means 25%. Compare similar industries. Financials are excluded.",
      growth:
        "Is sales growth itself speeding up? Growth of 20% after 10% is a 10-point improvement.",
      strength:
        "How large is debt relative to equity? Lower leverage scores higher. This misses interest rates and debt maturity dates.",
      severity:
        "How far below the yearly high? $75 after a $100 high is 25% down. Choose High for deeper declines or Low for stocks nearer highs.",
      stability:
        "How calm are sampled price moves? High favors smoother stocks. Large losses can occur between samples.",
      compression:
        "Is the trading range getting quieter? Lower recent variation than before can precede a move in either direction.",
      volume:
        "Did an unusually busy day finish up or down? A high reading rewards a price increase with heavy trading.",
      rotation:
        "Which sector ETF has been strongest over three months? Stocks in the same sector share this input.",
      relative:
        "Did the stock beat its sector? A 30% gain against 18% produces about 10.17% relative growth. The sector itself might still be falling.",
      revenue:
        "Are sales growing? $100M to $120M means 20% growth. Sales can grow while profits fall.",
      income:
        "Is annual net profit growing? $10M to $15M means 50%. A small starting figure can exaggerate growth.",
      vol63:
        "How widely do daily returns fluctuate? Choose Low to favor steadier prices. A 25% reading does not forecast a 25% loss.",
      rv: "Is trading busier than usual? 2× means twice the usual volume. Check the direction of price moves separately.",
      sma200Gap:
        "Where is the price relative to its longer trend? $120 versus a $100 average is 20% above. High can also mean stretched.",
      sma50Gap:
        "Where is price relative to its medium trend? $110 versus a $100 average is 10% above. This reacts faster than the 200-day measure.",
      rsi: "How strong are recent gains compared with losses? Above 70 is often called overbought and below 30 oversold. Neither guarantees a reversal.",
    };
    $("acFind").oninput = () => {
      let ids = keys(R).filter((k) =>
        (R[k].name + " " + R[k].group + " " + simple[k] + " " + k)
          .toLowerCase()
          .includes($("acFind").value.trim().toLowerCase()),
      );
      $("acCount").textContent =
        ids.length + " of " + keys(R).length + " factors · select a name";
      $("acTerms").innerHTML = ids
        .map(
          (k) =>
            "<details><summary>" +
            R[k].name +
            " <small>" +
            R[k].group +
            "</small></summary><p>" +
            simple[k] +
            "</p><p><b>Default preference · " +
            R[k].direction +
            "</b><br>" +
            e(R[k].formula) +
            "<br>" +
            e(R[k].limit) +
            "</p>" +
            btn("inspect" + k, "Inspect in Factor Research →") +
            "</details>",
        )
        .join("");
      ids.forEach((k) =>
        on("inspect" + k, () => {
          factor = k;
          second = k === "earnings" ? "residual" : "earnings";
          location.hash = "lab/factors";
        }),
      );
    };
    $("acFind").oninput();
  }
}

  window.labWorkspace = () => {
    let k = location.hash.split("/")[1] || "";
    if (!Object.hasOwn(tabs, k)) k = "";
    $("body").hidden = true;
    $("body").insertAdjacentHTML(
      "beforebegin",
      '<div id="v3"><div class="vnav">' +
        keys(tabs)
          .map(
            (j) =>
              '<span class="' +
              (j === k ? "active" : "") +
              '">' +
              link(j) +
              "</span>",
          )
          .join("") +
        '</div><p class="vstamp">V3 &nbsp; / &nbsp; QUANT LAB &nbsp; · &nbsp; ' +
        X.date +
        " &nbsp; · &nbsp; " +
        e(X.version) +
        ' &nbsp; · &nbsp; Experimental</p><div id="vmain"></div></div>',
    );
    ({
      "": home,
      library,
      builder,
      history: archive,
      factors,
      tracker,
      methods,academy,
    })[k]();
    if(k!=="academy") labHint(k);
  };
  if (/^#lab($|\/)/.test(location.hash)) {
    render();
    explainPage();
  }
})();
function cycleLesson(q){
  const micron=/\b(mu|micron)\b/i.test(q)
  if(!(/\bcyclicals?\b/i.test(q)||micron)||!/\bp[ /.]?e\b|price.to.earnings/i.test(q)||!/\b(low|high|when|why|cycle|cheap|expensive|buy|buying|interpret|misleading)\b/i.test(q))return ''
  return 'Neither high nor low trailing P/E alone tells you when to buy a cyclical business.'+
    '\n\nAt a peak, unusually high earnings can make the stock look cheap just before profits fall. At a trough, depressed earnings can make it look expensive just before profits recover. With losses, P/E is not meaningful.'+
    '\n\nExample at a fixed $100 share price: $10 of earnings per share gives 10×, $2 gives 50×. If sustainable earnings across the cycle are $5, both represent 20× normalized earnings.'+
    (micron?'\n\nFor Micron (MU), check DRAM and NAND selling prices, customer inventories, capacity additions and gross margins. Falling inventories and stabilizing prices can support a recovery case. New supply can undermine it.':'')+
    '\n\nEstimate earnings across a full cycle and check cash flow after capital spending and debt capacity in a downturn. This example does not identify the current cycle stage.'
}
function sectorPairs(question){
  const q=question.toLowerCase()
  const span=q.match(/\b(1|one|3|three|6|six)[ -]*(?:months?|mos?|m)\b/)
  if(!span||/\bdaily\b/.test(q))return 'Sector ETF history is sampled. Ask for sector correlation over 1, 3 or 6 months.'
  const months={one:1,three:3,six:6}[span[1]]||Number(span[1])
  const count={1:11,3:32,6:63}[months]
  const unavailable='Sector correlation unavailable. All 11 funds need complete, varying prices over the requested window.'
  const series=[]
  for(const [name,t] of Object.entries(tickers)){
    const fund=etf(t)
    if(fund.px?.length!==63)return unavailable
    const p=fund.px.slice(-count)
    if(p.some(v=>!Number.isFinite(v)||v<=0))return unavailable
    const returns=p.slice(1).map((v,i)=>v/p[i]-1)
    const mean=returns.reduce((a,b)=>a+b,0)/returns.length
    const centered=returns.map(v=>v-mean)
    const norm=Math.hypot(...centered)
    if(!(norm>1e-12))return unavailable
    series.push({name,t,values:centered.map(v=>v/norm)})
  }
  const pairs=[]
  for(const [i,a] of series.entries())for(const b of series.slice(i+1)){
    const r=a.values.reduce((s,v,j)=>s+v*b.values[j],0)
    pairs.push({a,b,r})
  }
  const low=/invers|negativ|lowest|opposite/.test(q)
  pairs.sort((a,b)=>low?a.r-b.r:b.r-a.r)
  const {a,b,r}=pairs[0]
  const value=x=>x.toFixed(3)
  const intro=low&&r>=0?'No pair had negative correlation. ':''
  return intro+(low?'Lowest':'Highest')+' correlation · '+a.name+' ('+a.t+') and '+b.name+' ('+b.t+') · '+value(r)+
    '\n\n'+pairs.slice(0,3).map(x=>x.a.t+' / '+x.b.t+'   '+value(x.r)).join('\n')+
    '\n\n'+D.etf+' ETF snapshot · about '+months+' month'+(months===1?'':'s')+' · 55 pairs. Pearson correlation of '+(count-1)+' two-session price changes (%), ending one session before the snapshot. Rounded prices may include forward fills. Near zero means little linear relationship. No guarantee of a hedge.'
}
;(()=>{
const z=window.IndexScopeV3,media=matchMedia('(prefers-color-scheme: dark)'),root=document.documentElement
$('sources').insertAdjacentHTML('afterend','<label id="scheme"><select aria-label="Color theme" title="Color theme"><option value="system">◐ System</option><option value="light">☀ Light</option><option value="dark">☾ Dark</option></select></label>')
const select=$('scheme').firstChild
try{select.value=localStorage.getItem('indexscope.theme')||'system'}catch{}
function apply(){root.dataset.theme=select.value==='dark'||(select.value!=='light'&&media.matches)?'dark':'light'}
select.onchange=()=>{apply();try{localStorage.setItem('indexscope.theme',select.value)}catch{}}
media.addEventListener('change',apply);apply()
document.body.insertAdjacentHTML('beforeend',`<button id="askLab" aria-haspopup="dialog">✧　Ask IndexScope</button><dialog id="researchChat" aria-label="IndexScope research assistant">
<div class="askTitle"><strong>✧　Ask IndexScope</strong><button id="askClose" aria-label="Close assistant">×</button></div>
<div class="askIntro">Local research tools · ${esc(z.X.date)}<br>Free · Runs in your browser ${pastDeadline()?'· STALE':''}<br>Experimental scores · — unavailable · No paid calls</div>
<div id="messages" role="log" aria-live="polite"></div>
<div id="askIdeas"></div>
<div class="askEntry"><input maxlength="220" id="askText" aria-label="Research question" placeholder="Compare NVDA and AMD"><button id="askSend" aria-label="Send question">↑</button></div></dialog>`)
const dialog=$('researchChat'),input=$('askText'),log=$('messages')
function say(s,mine=false){
let el=document.createElement('div');el.className=mine?'mine':'answer'
if(mine)el.textContent=s;else el.innerHTML=s
log.append(el);log.scrollTop=mine?log.scrollHeight:log.scrollTop+el.getBoundingClientRect().top-log.getBoundingClientRect().top-8}
say('What would you like to investigate? Ask about a ticker, compare stocks or screen the market. Type “help” for examples. Use $ before ambiguous tickers.')
const link=t=>'<a href="#company/'+encodeURIComponent(t)+'">'+esc(t)+'</a>',fmt=v=>Number.isFinite(v)?v.toFixed(2):'—'
const aliases={NVIDIA:'NVDA',APPLE:'AAPL',MICROSOFT:'MSFT',AMAZON:'AMZN',GOOGLE:'GOOGL',TESLA:'TSLA'}
const all=Object.values(z.by), finite=Number.isFinite
const percent=v=>finite(v)?fmt(v*100)+'%':'—'
const grid=(head,rows)=>'<div class="chatGrid"><table><thead><tr>'+head.map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'
const ask=q=>'<button data-question="'+esc(q)+'">'+esc(q)+'</button>'
const help='Try a ticker, a company comparison or a screen. I use dashboard data and fixed rules. I can’t predict prices or explain breaking news.'+
 '<p>'+ask('Compare Nvidia and AMD')+ask('Profitable stocks with low debt')+ask('What is RSI?')+'</p>'
let last=[]
const common=new Set('RANK POORLY SCORE DOES HIGH RANKING STRONG GOOD A ON IT ALL ARE IS FOR NOW HAS LOW CAN GO SO TELL THE HOW AND ME MY DO BE AT OF OR IN BY TO AS AN SEE WHAT WHY P E VS WITH AM ABOUT MORE BEST ANY OPEN WELL UP OUT YOU C WHY THAT THIS STOCK SHOW FIND'.split(' '))
function companies(q){
 const ids=new Set()
 let text=q.toUpperCase()
 for(const [name,t] of Object.entries(aliases)){
   text=text.replace(new RegExp('\\b'+name+'\\b','g'),t)
 }
 for(const part of text.match(/\$?[A-Z]+(?:[.-][A-Z]+)?/g)||[]){
   const t=part.replace('$','')
   if(Object.hasOwn(z.by,t)&&(!common.has(t)||part[0]==='$'||t===text))ids.add(t)
 }
 return [...ids]
}
function reply(q){
 const lesson=cycleLesson(q)
 if(lesson)return esc(lesson).replaceAll('\n','<br>')+(/\b(mu|micron)\b/i.test(q)?'<p>'+link('MU')+' · Company research</p>':'')
 if(/sector/i.test(q)&&/correlat|move.*opposite/i.test(q))return esc(sectorPairs(q)).replaceAll('\n','<br>')
 const l=q.toLowerCase().replace(/[?!.]+$/,'').trim()
 const model=z.models.find(m=>l.includes(m.toLowerCase()))
 if(/backtest|historical performance|beat the market/.test(l))return 'Screening scores cannot establish outperformance. See the <a href="#lab">Quant Lab</a> for historical samples, costs and coverage limits.'
 if(/^(help|examples|what can you do)$/.test(l))return help+ask('Top 10 Quality Momentum')+ask('What is residual momentum?')+ask('Build a strategy')
 const n=Math.min(25,Math.max(1,Number(l.match(/(?:top|find|show)\s+(\d+)/)?.[1]||5)))
 if(/predict|tomorrow|forecast|breaking news|should i (buy|sell)|price target/.test(l))return help
 if(/^(what is|define|explain) /.test(l)){
   const term=l.replace(/^(what is|define|explain) (the )?/,'')
   const glossary={'rsi':'Relative strength index measures recent gains relative to losses on a 0–100 scale. A low reading alone does not establish a reversal.','p/e':'Price divided by earnings per share. Losses can make comparisons misleading.','market breadth':'The share of measured stocks participating in a trend. Try “Market conditions” for current readings.','drawdown':'The percentage decline from a previous peak. A 20% drop takes a 25% gain to recover.'}
   if(Object.hasOwn(glossary,term))return glossary[term]+' <a href="#learn">Learn →</a>'
   const factor=Object.values(z.registry).find(f=>f.name.toLowerCase()===term)
   if(factor)return '<b>'+esc(factor.name)+'</b><p>'+esc(factor.formula)+'</p>'+esc(factor.limit)+' <a href="#lab/factors">Factor Lab →</a>'
   if(model&&term===model.toLowerCase())return '<b>'+model+'</b><p>'+esc(hypotheses[model])+'</p>'+ask('Top 5 '+model)
 }
 if(/market conditions|market breadth|buying environment|buying context|good time to buy|how.*market/.test(l)){
   const a=marketLens()
   return '<b>'+a.label+'</b><p>'+a.meaning+'</p>'+grid(['Above average','Share','Measured'],[50,200].map(d=>{const x=d===50?a.short:a.long;return [d+' days',x.n?fmt(x.p)+'%':'—',x.n]}))+'<a href="#overview">Market overview →</a>'
 }
 if(/sectors|sector leadership|sector breadth/.test(l)&&!model){
   const rows=D.sector.filter(r=>finite(r.a200)&&r.n200>0).sort((a,b)=>b.a200-a.a200)
   return '<b>Sector breadth</b><p>Sorted by participation above the 200-day average. A single snapshot cannot establish improving strength.</p>'+grid(['Sector','Above 200d','Measured'],rows.map(r=>[esc(r.s),fmt(r.a200)+'%',r.n200]))+'<a href="#intelligence">Sector intelligence →</a>'
 }
 if(/multiple (models|strategies)|across (models|strategies)|overlap|agreement/.test(l)){
   const rows=all.map(r=>[r.t,memberships(r.t)]).filter(x=>x[1].length>=2).sort((a,b)=>b[1].length-a[1].length||a[0].localeCompare(b[0]))
   return '<b>'+rows.length+' names in multiple top 25s</b><p>Models share factors. Agreement is not independent evidence.</p>'+rows.slice(0,n).map(([t,ms])=>link(t)+' · '+ms.length+' lists<br>'+ms.map(esc).join(' · ')).join('<hr>')
 }
 if(/build|create|make a strategy/.test(l)){
   const c=z.examples.find(x=>l.includes(x.name.toLowerCase()))||z.examples.find(x=>/defensive/.test(l)&&x.name==='Defensive Value')
   if(!c)return 'Choose a starting template or use the <a href="#lab/builder">custom builder</a>.'+z.examples.map(x=>ask('Build '+x.name)).join('')
   const draft=structuredClone(c),cap=l.match(/sector[^0-9]{0,25}(\d+)%/)
   if(cap)draft.sector=+cap[1]
   if(/low debt|avoid.*leverag/.test(l))draft.filters.leverage=1
   if(draft.sector<1||draft.sector>100)return 'Choose a sector cap from 1% to 100%.'
   const result=z.run(draft)
   return '<b>Experimental template · '+esc(c.name)+'</b><p>'+draft.factors.map(f=>esc(z.registry[f.id].name)+' '+f.weight+'%').join(' · ')+'</p>Sector cap '+draft.sector+'%'+(draft.filters.leverage?' · debt/equity ≤ 1':'')+' · '+result.ranked.length+' eligible. Only these settings apply.<p><button data-draft="'+esc(JSON.stringify(draft))+'">Replace unsaved draft in Builder →</button></p>'
 }
 const filters={},rules=[]
 const sectors=z.options.sector.filter(s=>s&&l.includes(s.toLowerCase()))
 if(sectors.length>1)return 'Please screen one sector at a time.'
 const sector=sectors[0]
 if(sector){filters.sector=sector;rules.push(esc(sector))}
 if(/profitable|positive earnings|pullbacks/.test(l)){filters.profit='Yes';rules.push('Positive earnings yield')}
 if(/low debt|low leverage/.test(l)){filters.leverage=1;rules.push('Debt/equity 0–1')}
 if(/positive (free cash flow|fcf)/.test(l)){filters.fcf='Yes';rules.push('Positive FCF yield')}
 const pe=l.match(/p\/?e (under|below|up to|<)\s*(\d+(?:\.\d+)?)/)
 if(pe){filters.pe=+pe[2];rules.push('Positive P/E '+(pe[1]==='up to'?'≤':'<')+' '+pe[2])}
 for(const [,side,d] of l.matchAll(/\b(above|below|over|under) (?:the |their |its )?(50|200)\b/g)){
   filters['ma'+d]=/above|over/.test(side)?'Above':'Below'
   rules.push(filters['ma'+d]+' '+d+'d average')
 }
 if(/pullbacks/.test(l)){filters.ma200='Above';rules.push('Above 200d, positive momentum and recent market-adjusted weakness')}
 if(new Set(rules.filter(x=>x.includes('200d')).map(x=>x.split(' ')[0])).size>1||rules.includes('Above 50d average')&&rules.includes('Below 50d average'))return 'Choose one direction per moving average.'
 if(/uptrend/.test(l))rules.push('Established uptrend')
 if(rules.length||model&&/top|leaders|rankings|best/.test(l)){
   const eligible=z.call('screen',{filters}).data.filter(r=>
     (!pe||pe[1]==='up to'||r.pe<filters.pe)&&
     (!/uptrend/.test(l)||r.raw.uptrend===true)&&
     (!/pullbacks/.test(l)||r.raw.momentum>0&&r.raw.reversal>0))
   const set=new Set(eligible.map(r=>r.t))
   const rows=model?z.original(model).filter(r=>set.has(r.t)):eligible.sort((a,b)=>/pullbacks/.test(l)?b.raw.reversal-a.raw.reversal:a.t.localeCompare(b.t))
   const order=model||(/pullbacks/.test(l)?'Reversal':'Ticker')
   return '<b>'+rows.length+' qualifying stocks · '+esc(order)+'</b><p>Only applied rules: '+(rules.join(' · ')||'model eligibility')+'. Missing required inputs excluded. Showing '+Math.min(n,rows.length)+'.</p>'+grid(['Stock',model?'Score':'P/E','Debt/equity','Margin'],rows.slice(0,n).map(x=>{const r=z.by[x.t];return [link(r.t),fmt(model?x.score:r.pe),fmt(r.debt),percent(r.raw.profitability)]}))
 }
 let ts=companies(model?q.replace(new RegExp(model,'i'),''):q)
 const here=location.hash.split('/'),current=here[0]==='#company'&&Object.hasOwn(z.by,here[1])?here[1]:null
 if(/\b(this company|this stock|it|them|these)\b/.test(l))ts=[...new Set([...(current?[current]:last),...ts])]
 if(!ts.length&&model&&current)ts=[current]
 if(ts.length>4)return 'Compare up to four tickers at once.'
 if(/compare| vs |versus/.test(l)&&ts.length<2)return 'Please give two to four listed tickers, for example “Compare NVDA and AMD”. Prefix ambiguous symbols with $.'
 if(ts.length>1&&/compare| vs |versus|them|these/.test(l)){
   last=ts
   const rows=z.call('compare',{tickers:ts}).data
   return '<b>Side by side</b>'+grid(['Metric',...ts.map(link)],[['Price USD',r=>fmt(r.c)],['P/E',r=>fmt(r.pe)],['Annual operating margin',r=>percent(r.raw.profitability)],['Debt/equity',r=>fmt(r.debt)],...z.models.map(m=>[m,r=>fmt(r.scores[m])])].map(([k,f])=>[k,...rows.map(f)]))+'<a href="#compare/'+ts.join('/')+'">Full comparison →</a>'
 }
 if(ts.length===1){
   const r=z.by[ts[0]]
   last=ts
   if(model){
     const x=z.call('explain',{ticker:r.t,model}).data
     return link(x.t)+' · '+model+' <b>'+fmt(x.score)+'</b>'+grid(['Factor','Weight','Rank / 100','Points'],x.parts.map(y=>[esc(z.registry[y.id].name),y.weight+'%',fmt(y.p),fmt(y.points)]))+(x.gate?'':'Eligibility condition unmet or unavailable. ')+'Higher favorable percentiles contribute more points.'
   }
   return link(r.t)+' · '+esc(r.n)+'<p>'+esc(r.s)+' · P/E '+fmt(r.pe)+' · operating margin '+percent(r.raw.profitability)+'</p>'+grid(['Model','Score'],z.models.map(m=>[ask('Explain $'+r.t+' '+m),fmt(r.scores[m])]))
 }
 return help
}
for(let q of ['Market conditions','Compare Nvidia and AMD','Model overlap','Lowest sector correlation over 3 months','Profitable stocks with low debt','Sector breadth','Build a defensive strategy']){
let b=document.createElement('button');b.textContent=q;b.onclick=()=>send(q);$('askIdeas').append(b)}
function send(q){if(!q.trim())return;say(q,true);input.value='';try{say(reply(q.trim()))}catch{say('I could not verify those inputs. '+help)}input.focus()}
$('askLab').onclick=()=>{dialog.showModal();input.focus()}
$('askClose').onclick=()=>dialog.close()
$('askSend').onclick=()=>send(input.value)
input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)send(input.value)}
log.onclick=ev=>{if(ev.target.dataset.question)send(ev.target.dataset.question);if(ev.target.closest('a'))dialog.close()
if(ev.target.dataset.draft){window.openLabDraft(JSON.parse(ev.target.dataset.draft));dialog.close()}}
})()
;
(() => {
  const worker = "https://indexscope-ai.717william.workers.dev";
  if (window.parent === window) {
    const bar = document.querySelector("#askIdeas");
    if (bar && !D.monitor.archived) {
      const link = document.createElement("a");
      link.id = "privateChat";
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = "✦  Claude · Open owner dashboard ↗";
      link.style.cssText = "padding:10px 16px;font-weight:700;display:block";
      const sync = () => link.href = worker + "/?dashboard=1" + location.hash;
      sync();
      addEventListener("hashchange", sync);
      bar.before(link);
    }
    return;
  }
  const z = window.IndexScopeV3;
  if (new URLSearchParams(location.search).get("assistant")==="panel" && !D.monitor.archived) {
    const button=document.getElementById("askLab");
    const sync=()=>parent.postMessage({
      type:"view", route:location.hash, theme:document.documentElement.dataset.theme,
      model:document.querySelector("#eqStrategy,#labModel,#group")?.value
    },worker);
    addEventListener("hashchange",sync);
    document.addEventListener("change",sync);
    new MutationObserver(sync).observe(document.documentElement,{attributes:true,attributeFilter:["data-theme"]});
    sync();
    addEventListener("message",e=>{
      if(e.source!==parent||e.origin!==worker)return;
      if(e.data?.type==="connected"){
        button.textContent="✦  Ask Claude";
        button.onclick=()=>{sync();parent.postMessage({type:"open"},worker)};
      }
      if(e.data?.type==="company" && /^[A-Z.-]{1,10}$/.test(e.data.ticker))
        location.hash="company/"+e.data.ticker;
    });
  } else if (location.hash !== "#research-tools") return;
  const slim = (r) => ({
    ticker: r.t,
    name: r.n,
    sector: r.s,
    capUSD: r.cap,
    pe: r.pe,
    operatingMargin: r.raw.profitability,
    momentum: r.raw.momentum,
  });
  function run(p) {
    const ids = p.tickers || [],
      model = p.model,
      limit = Math.min(15, Math.max(1, Number(p.limit) || 5));
    if (
      !Array.isArray(ids) ||
      ids.length > 4 ||
      ids.some((t) => typeof t !== "string" || !Object.hasOwn(z.by, t))
    )
      throw Error();
    switch (p.action) {
      case "lesson": return {summary:cycleLesson(String(p.question))};
      case "sectorPairs": return {summary:sectorPairs(String(p.question))};
      case "market":
        return { breadth: marketLens(), sectors: D.sector };
      case "compare":
        return ids.map((t) => {
          let r = z.by[t];
          return {
            ...slim(r),
            closeUSD: r.c,
            annualEnds: r.annualEnds,
            period: r.period,
            raw: r.raw,
            scores: r.scores,
          };
        });
      case "explain":
        return ids.map((ticker) => z.call("explain", { ticker, model }).data);
      case "screen": {
        let a = z.call("screen", { filters: p.filters || {} }).data;
        if (model && !z.models.includes(model)) throw Error();
        if (model)
          a = a
            .filter((r) => Number.isFinite(r.scores[model]))
            .sort((a, b) => b.scores[model] - a.scores[model]);
        else a.sort((a, b) => a.t.localeCompare(b.t));
        return {
          eligible: a.length,
          order: model || "ticker",
          filters: p.filters || {},
          leaders: a
            .slice(0, limit)
            .map((r) => ({ ...slim(r), score: r.scores[model] })),
        };
      }
      case "strategy": {
        const c = z.validate({
          ...z.examples[0],
          name: "Claude draft",
          filters: p.filters || {},
          count: p.count ?? 25,
          sector: p.sectorCap ?? 100,
          factors: p.factors,
        });
        const a = z.run(c);
        return {
          config: c,
          eligible: a.ranked.length,
          cash: a.cash,
          leaders: a.portfolio
            .slice(0, limit)
            .map(({ t, score, weight }) => ({ ticker: t, score, weight })),
        };
      }
      case "history":
        return z
          .call("historical", { model, period: p.period, size: p.count })
          .data.map((h) => ({
            matched: h.matched,
            results: h.results.map((r) => ({
              start: r.start,
              end: r.end,
              stats: r.stats,
            })),
          }));
      case "method":
        return p.factors.slice(0, 4).map((k) => z.registry[k]);
      default:
        throw Error();
    }
  }
  addEventListener("message", (ev) => {
    if (
      ev.source !== parent ||
      ev.origin !== worker ||
      ev.data?.type !== "query"
    )
      return;
    let result;
    try {
      result = run(ev.data.plan);
    } catch {
      result = {
        error:
          "Unsupported tool settings. Ask for exact ticker, model or filters.",
      };
    }
    parent.postMessage({ type: "result", id: ev.data.id, result }, worker);
  });
  parent.postMessage(
    {
      type: "ready",
      date: z.X.date,
      version: z.X.version,
      stale: pastDeadline(),
      models: z.models,
      registry: Object.fromEntries(
        Object.entries(z.registry).map(([k, v]) => [k, v.name]),
      ),
      sectors: z.options.sector,
    },
    worker,
  );
})();
