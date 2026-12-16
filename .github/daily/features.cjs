const fs = require("fs"),
  vm = require("vm");
const { dailySeries } = vm.runInNewContext(
  [".github/daily/math.js", ".github/daily/indicators.js"]
    .map((f) => fs.readFileSync(f, "utf8"))
    .join("\n") + "\n;({dailySeries})",
);
const folder = process.argv[2] || "../field";
const raw = JSON.parse(fs.readFileSync(folder + "/daily.json"));
const features = {};
for (const [t, [start, rows]] of Object.entries(raw.bars)) {
  const dates = raw.dates.slice(-rows.length);
  if (
    dates[0] !== start ||
    dates.at(-1) !== raw.end ||
    rows.some((r) => r.length !== 5 || !r.every(Number.isFinite))
  )
    throw Error(t);
  const { history, ...z } = dailySeries(rows, dates).at(-1);
  for (const k of ["fast", "slow"])
    if (z[k + "Event"]) z[k + "Age"] = rows.length - 1 - z[k + "Event"].i;
  features[t] = z;
}
fs.writeFileSync(folder + "/features.json", JSON.stringify(features));
console.log(Object.keys(features).length);
const assert = require("node:assert/strict");
for (const n of [1, 13, 14, 19, 20, 33, 34, 49, 50, 199, 200, 270, 271]) {
  const flat = dailySeries(
    Array(n).fill([20, 20, 20, 20, 0]),
    raw.dates.slice(-n),
  ).at(-1);
  assert.equal(flat.rsi, null);
  assert.equal(flat.rv, null);
  assert.equal(flat.cmf, null);
  assert.equal(flat.sma200, n < 200 ? null : 20);
  assert.equal(flat.signal, n < 34 ? null : 0);
  assert.equal(flat.slowEvent, undefined);
}
