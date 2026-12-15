function pastDeadline(){return Date.now() >= Date.parse(D.monitor.current.deadline)}
"use strict";
const $ = (id) => document.getElementById(id);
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
  "Quant Lab · Locked",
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
  return issues.concat(D.monitor.alerts);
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
      esc(health().join(" • ")) +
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
function overview() {
  const b = D.breadth;
  return `<div class="cards">${["SPY", "QQQ", "IWM", "TLT"]
    .map((t) => {
      const r = etf(t);
      return `<button class="panel quote" aria-pressed="${selected === t}" data-etf="${t}"><b>${t}</b> <span class="muted">${esc({ IWM: "Russell 2000", TLT: "20+ yr Treasury" }[t] || r.n)}</span><div class="between"><strong>${money(r.c)}</strong>${plot(r, 21, true)}</div>${change(r.r1)} <span class="muted">1M</span></button>`;
    })
    .join("")}</div>
 <div class="grid"><article id="chart" class="panel"></article><article class="panel"><div class="between"><h2>Market breadth</h2><em>${fmt(b.n)} stocks</em></div>
 <div class="breadth"><div class="ring" style="--n:${num(b.a200) ? b.a200 : 0}%"><strong>${num(b.a200) ? b.a200 + "%" : "N/A"}</strong></div><div><b>Above 200-day SMA</b><p>Share of screened stocks</p></div></div>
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
 <article class="panel"><div class="between"><h2>Sector breadth</h2><a href="#sectors">Explore →</a></div><p>Above 200-day SMA · Leading sectors</p>${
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
    '<div class="between"><input type="search" id="query" aria-label="Filter rows" placeholder="Filter rows…"><span id="count" aria-live="polite"></span></div><div class="scroll" tabindex="0"><table><caption></caption><thead></thead><tbody></tbody></table></div>';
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
      keys.some((k) =>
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
                  v = `<button data-t="${esc(x)}">${v}</button>`;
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
  let i = routes.indexOf(location.hash.slice(1));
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
    "Separate product · Access disabled",
    stamp(8), stamp(4), stamp(5) + " · " + stamp(7),
  ][i];
  $("content").innerHTML =
    `<h1>${pages[i]}</h1><p class="sub">${note}</p><div id="body"></div>`;
  switch (i) {
    case 0:
      $("body").innerHTML = overview();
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
            a200: "Above 200d %",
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
      $("body").innerHTML = '<article class="panel"><h2>IndexScope Quant Lab</h2><p>Restricted · Historical testing and prospective evaluation require independently verified inputs. No connection to this research snapshot.</p></article>';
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
const chartLink = (t) =>
  '<a target="_blank" rel="noopener noreferrer" href="https://stockcharts.com/sc3/ui/?s=' +
  encodeURIComponent(t.replace("-", ".")) +
  '">Chart ↗</a>';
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
    eps_g1: "EPS 1y %",
    eps_g3: "EPS 3y CAGR %",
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
      warnings: list(r.flags).join(" · ") || "None reported",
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
    "Legacy producer metrics · Fiscal periods vary · Cache " +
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
    rk: "Rank",
    sc: "Score",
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
    '<article class="panel"><h2>Published research lists</h2><p>SPY · ' +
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
    " · Raw feed unavailable.</p>" +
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
 ${names.map(annualDetails).join('')}${modelProfile(names)}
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
