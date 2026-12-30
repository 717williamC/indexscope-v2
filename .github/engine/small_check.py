"""Check packaged preview without making any external requests."""

import sys, json, math
from pathlib import Path

s = Path(sys.argv[1], "small.html").read_text()


def data(k):
    return json.loads(s.split('id="' + k + '">')[1].split("</script>")[0])


d = data("snapshot")
e = d["experimental"]
bars = data("daily-bars")
stocks = d["library"]["stocks"]
assert len(stocks) == 603 and set(stocks) == set(e["scores"]) == set(
    d["library"]["funds"]
)
assert len(e["weights"]) == 8 and not d["cohorts"] and not data("lab-aggregate")
assert bars["end"] == d["technical"] == d["fundamental"] == d["etf"] == sys.argv[2]
for t, r in stocks.items():
    assert abs(bars["bars"][t][1][-1][3] - r["c"]) < 0.0051
    for model, w in e["weights"].items():
        score = e["scores"][t][model]
        if score is None:
            continue
        expected = sum(e["ranks"][t][k] * v for k, v in w.items()) / 100
        assert math.isclose(score, expected, abs_tol=1e-8)
assert d["insider"]["asof"] == d["technical"] and d["watchTotal"] == len(d["watch"])
print(
    "Verified 603 endpoints, all available model sums, evidence separation and watchlist length."
)
assert d["insider"]["issuers"] == 600
assert d["insider"]["filings_read"] >= 0.98 * d["insider"]["expected"]
assert len(d["suggested"]) == len(d["library"]["lists"]["sugg"])
assert all(e["eligible"][k] >= 20 for k in e["weights"])
assert all(k in bars["bars"] for k in ("IJR", "IWM", "SPY"))
assert sum(bool(f["mcap"]) for f in d["funds"]) >= 500
assert sum(bool(f["period"]) for f in d["funds"]) >= 530
assert len(d["screens"]) == 25
from research.discovery import MODELS, GATES
from collections import defaultdict

assert e["weights"] == MODELS
for factor in set().union(*MODELS.values()):
    groups = defaultdict(list)
    for t, r in e["raw"].items():
        if r.get(factor) != None:
            groups[r[factor]].append(t)
    size = sum(map(len, groups.values()))
    seen = 0
    for value in sorted(groups):
        ts = groups[value]
        expected = 100 * (seen + (len(ts) - 1) / 2) / (size - 1)
        for t in ts:
            assert abs(expected - e["ranks"][t][factor]) < 1e-6, (t, factor)
        seen += len(ts)
for model, weights in MODELS.items():
    for t in stocks:
        expected = all(e["ranks"][t].get(f) != None for f in weights) and (
            model not in GATES or e["raw"][t][GATES[model]]
        )
        assert bool(expected) == (e["scores"][t][model] != None)
print("Independent percentile, eligibility and coverage checks passed")
