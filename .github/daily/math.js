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
