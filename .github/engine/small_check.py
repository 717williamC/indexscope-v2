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
assert bars["end"] == d["technical"] == d["fundamental"] == d["etf"] == "2026-12-28"
for t, r in stocks.items():
    assert abs(bars["bars"][t][1][-1][3] - r["c"]) < 0.0051
    for model, w in e["weights"].items():
        score = e["scores"][t][model]
        if score is None:
            continue
        expected = sum(e["ranks"][t][k] * v for k, v in w.items()) / 100
        assert math.isclose(score, expected, abs_tol=1e-8)
assert not d["insider"]["complete"] and d["watchTotal"] == len(d["watch"])
print(
    "Verified 603 endpoints, all available model sums, evidence separation and watchlist length."
)
