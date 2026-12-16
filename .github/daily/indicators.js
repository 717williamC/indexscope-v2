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
