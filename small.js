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
const D = JSON.parse($("snapshot").textContent);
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
let selected = "IJR",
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
 ${labels}${mini ? "" : '<defs><linearGradient id="area" x2="0" y2="1"><stop stop-color="#9466ff" stop-opacity=".27"/><stop offset="1" stop-color="#9466ff" stop-opacity=".01"/></linearGradient></defs><polygon points="0,190 ' + line + ' 580,190" fill="url(#area)"/>'}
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
  return `<div class="cards">${["IJR", "IWM", "SPY", "TLT"]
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
  let i = routes.indexOf(location.hash==="#watchlist/insider" ? "watchlist" : location.hash.startsWith("#lab/") ? "lab" : location.hash.slice(1));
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
      $("body").innerHTML="<p>No small-cap picks have been recorded.</p>"; return;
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
          rule: `Score = 12-month return − 3-month return − 3 × 1-month return, across the small-cap sample. Top ${P.top} shown.`,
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
          rule: "Momentum = price 1 month ago ÷ price 12 months ago − 1. Top 20% of the small-cap sample. The last month is skipped because very short-term moves tend to snap back.",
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
          rule: "Bottom 20% of the small-cap sample by (price 1 month ago ÷ price 12 months ago − 1).",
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
          rule: "Each month, compare the stock's last 36 monthly returns with the market, size (IWM − SPY) and value (IWD − IWF). Add up the unexplained part over months 12 to 2 ago and divide by how bumpy it was. Top 20% of the small-cap sample.",
          use: "A steadier kind of momentum. In the original research it had fewer big crashes than plain momentum; check the history below for how it did here.",
        },
        {
          name: "Residual Momentum, market-only (top 20%)",
          kind: "Trend state",
          line: "The same idea, only removing the market's effect.",
          plain:
            "Skips the small-vs-large and cheap-vs-expensive adjustments and only removes how much the stock normally follows the market.",
          example: "It's exactly the Stock A and Stock B math above.",
          rule: "Same as above, but compared with the market alone. Top 20% of the small-cap sample.",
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
          rule: "Bottom 20% of the small-cap sample by the full residual momentum score.",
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
  
  const rows = {...L.lists, sugg:L.lists.sugg.map(r=>({...r,...r.ins}))};
  // December's original export stored the producer's checks as reasons.
  const quality = r => r.passQuality ?? list(r.good).some(x=>x.startsWith("Quality "));
  const trend = r => r.passTrend ?? list(r.good).some(x=>x.startsWith("Healthy trend:"));
  const tiers = [
    ["High conviction · Quality + trend",r=>quality(r)&&trend(r)],
    ["Quality only",quality],
    ["All insider buying",()=>true]
  ];

  const market = L.regime;
  const meta = L.insider;
  $("body").innerHTML =
    '<a class="eqJump" href="#insiders">Explore Insider Intelligence →</a> <a class="eqJump" href="#watchlist/insider">Insider buying screens →</a><article class="panel"><h2>Published research lists</h2><p>SPY · ' +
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
    const key = $("listName").value,
      sector = $("listSector").value,
      q = $("findList").value.toLowerCase();
    const found = (key==="sugg"?rows.sugg.filter(tiers[tier][1]):rows[key]).filter(
      (r) =>
        (!sector || sector === r.sector) &&
        (r.t + " " + r.name).toLowerCase().includes(q),
    );
    $("matches").textContent =
      key === "sugg" && !D.insider.complete
        ? "Incomplete filings · partial list"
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
          ["Capitalization basis", ...rs.map(r=>esc(r.f.review))],["Yahoo reported cap", ...rs.map(r=>bn(r.f.yahooQuote?.marketCap))],["Trailing anchor", ...rs.map((r) => r.f.period)],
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
 <p>Try <a href="#compare/ALKS/ACAD">Alkermes and Acadia</a> to study competitors. Then try <a href="#compare/ALKS/MTCH">Alkermes and Match Group</a> to see why different businesses need different yardsticks. Pick up to four companies. Swap changes their order. The Reference menu chooses the chart benchmark.</p>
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
window.labPaths={};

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
  const storage = "indexscope.small.strategies.v1";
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
  function gate(c) { return "<p>Small-cap historical holdings and dated financials are unavailable.</p>";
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
  function archive() { return put("main",panel("Small-cap history","No point-in-time small-cap backtest is available."));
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
            select("ref", "Control", ["IJR", "IWM", "SPY", "EW"]),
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
        "Small-cap historical runs are unavailable. The archived charts compare the strategy after 10 bp per traded dollar against a gross eligible equal-weight portfolio. Scroll down for the original fee and benchmark controls.",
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
        "Compare with IJR, IWM, SPY and eligible EW after 21, 63, 126 and 252 additional trading sessions. These are roughly one, three, six and twelve months.",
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
          "compare/ALKS/ACAD",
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
try{select.value=localStorage.getItem('indexscope.small.theme')||'system'}catch{}
function apply(){root.dataset.theme=select.value==='dark'||(select.value!=='light'&&media.matches)?'dark':'light'}
select.onchange=()=>{apply();try{localStorage.setItem('indexscope.small.theme',select.value)}catch{}}
media.addEventListener('change',apply);apply()
document.body.insertAdjacentHTML('beforeend',`<button id="askLab" aria-haspopup="dialog">✧　Ask IndexScope</button><dialog id="researchChat" aria-label="IndexScope research assistant">
<div class="askTitle"><strong>✧　Ask IndexScope</strong><button id="askClose" aria-label="Close assistant">×</button></div>
<div class="askIntro">Local research tools · ${esc(z.X.date)}<br>Free · Runs in your browser ${pastDeadline()?'· STALE':''}<br>Experimental scores · — unavailable · No paid calls</div>
<div id="messages" role="log" aria-live="polite"></div>
<div id="askIdeas"></div>
<div class="askEntry"><input maxlength="220" id="askText" aria-label="Research question" placeholder="Compare ALKS and ACAD"><button id="askSend" aria-label="Send question">↑</button></div></dialog>`)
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
 '<p>'+ask('Compare Alkermes and Acadia')+ask('Profitable stocks with low debt')+ask('What is RSI?')+'</p>'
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
 if(/compare| vs |versus/.test(l)&&ts.length<2)return 'Please give two to four listed tickers, for example “Compare ALKS and ACAD”. Prefix ambiguous symbols with $.'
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
for(let q of ['Market conditions','Compare Alkermes and Acadia','Model overlap','Lowest sector correlation over 3 months','Profitable stocks with low debt','Sector breadth','Build a defensive strategy']){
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
  return; const worker = "about:blank";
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
