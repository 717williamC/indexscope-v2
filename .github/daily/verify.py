"""Independent numerical checks and downloadable same-session comparisons."""

import json, csv, math
from collections import Counter
import pandas as pd
from market import read, aligned, day, dates
from inventory import F, E, S, resolve


def legacy_close(history, quote, ticker):
    # A dated adjusted daily close can verify the producer independently
    # of quote metadata. Never substitute stale quotes or forward-fill today.
    last = history.get(day, {})
    value = last.get("Adj Close")
    if value is None and aligned(quote, ticker):
        value = quote["regularMarketPrice"]
    if not isinstance(value, (float, int)) or not math.isfinite(value) or value <= 0:
        return None
    if abs(value - S[ticker]["c"]) > 0.0051:
        return None
    return value


def legacy(out):
    paths = {}
    for t in S:
        h = read("history", t)
        a = read("info", t)
        value = legacy_close(h, a, t) if h else None
        if value is None:
            continue
        prices = {d: r.get("Adj Close") for d, r in h.items() if d in dates}
        prices[day] = value
        paths[t] = prices
    # This diagnostic deliberately mirrors original ffill. Never fill chart bars.
    if len(paths) != len(S):
        raise ValueError(f"Legacy missing or conflicting closes: {sorted(set(S) - paths.keys())}")
    df = pd.DataFrame(paths).reindex(dates).ffill()
    delta = df.diff()
    gain = (
        delta.clip(lower=0)
        .ewm(alpha=1 / 14, adjust=False, min_periods=14)
        .mean()
        .iloc[-1]
    )
    loss = (
        (-delta.clip(upper=0))
        .ewm(alpha=1 / 14, adjust=False, min_periods=14)
        .mean()
        .iloc[-1]
    )
    rsi = 100 - 100 / (1 + gain / loss)
    mom = df.iloc[-22] / df.iloc[-253] - 1
    ma = df.rolling(200).mean().iloc[-1]
    eligible = (df.iloc[-1] > ma) & (df.rolling(50).mean().iloc[-1] > ma)
    result = (50 * (mom.rank(pct=True) + 1 - rsi.rank(pct=True))).where(eligible)
    table = pd.DataFrame(
        dict(
            stored={t: r["sc"] for t, r in S.items()},
            recomputed=result,
            rounded=result.round(),
            rsi=rsi,
            momentum=mom,
        )
    )
    table.to_csv(out / "legacy.csv")
    print(
        "Legacy reconstructed eligible",
        result.count(),
        "rounded differences",
        list(table.index[table.stored.fillna(-1) != table["rounded"].fillna(-1)])[:25],
        sum(table.stored.fillna(-1) != table["rounded"].fillna(-1)),
    )


def verify(meta, out):
    new = meta["candidate"]
    assert new["weights"] == E["weights"]
    funds = {t: {**F[t], **meta["patch"][t]} for t in F}
    errors = []
    checked = Counter()
    for t, r in funds.items():
        c = resolve(t)
        cap = r["mcap"]
        for k, v in [
            ("pe", c["ttm"].get("netinc")),
            ("pb", c["bs"].get("equity")),
            ("ps", c["ttm"].get("revenue")),
        ]:
            if r[k] is not None:
                assert v > 0 and math.isclose(r[k] * v, cap, rel_tol=1e-10)
                checked[k] += 1
        if r["fcf_yield"] is not None:
            assert math.isclose(
                r["fcf_yield"] * cap, c["ttm"]["ocf"] - c["ttm"]["capex"], rel_tol=1e-10
            )
            checked["fcf_yield"] += 1
        if r["evUSD"] is not None:
            assert math.isclose(
                r["evUSD"] + c["bs"]["cash"], cap + r["totalDebtUSD"], rel_tol=1e-10
            )
            checked["ev"] += 1
        if r["debt_eq"] is not None:
            assert math.isclose(
                r["debt_eq"] * c["bs"]["equity"], r["totalDebtUSD"], rel_tol=1e-10
            )
            checked["debt"] += 1
        if S[t]["sc"] is not None:
            assert S[t]["a200"] and S[t]["m"]
            assert abs(S[t]["sc"] - (S[t]["mp"] + S[t]["pp"]) / 2) <= 0.5
        assert new["scores"][t]["Legacy"] == S[t]["sc"]
        for model, w in E["weights"].items():
            gate = {
                "Momentum Pullback": "uptrend",
                "Contrarian Recovery": "recovery",
            }.get(model)
            expected = new["scores"][t][model]
            if (
                any(new["ranks"][t][k] is None for k in w)
                or gate
                and not new["raw"][t][gate]
            ):
                assert expected is None
            else:
                errors.append(
                    abs(
                        expected
                        - math.fsum(new["ranks"][t][k] * v for k, v in w.items()) / 100
                    )
                )
    assert max(errors) < 1e-8
    for k in ("earnings", "cashflow", "strength"):
        vals = [r[k] for r in new["raw"].values() if r[k] != None]
        for t, r in new["raw"].items():
            v = r[k]
            if v is None:
                continue
            p = (
                100
                * (sum(x < v for x in vals) + (vals.count(v) - 1) / 2)
                / (len(vals) - 1)
            )
            assert abs(p - new["ranks"][t][k]) < 1e-7, (t, k, p, new["ranks"][t][k])
            checked[k] += 1
    print(
        "independent checks", checked, "scores", len(errors), "max error", max(errors)
    )
    assert (
        math.isclose(
            funds["BRK-B"]["mcap"],
            (480476 * 1500 + 1403805594) * S["BRK-B"]["c"],
            rel_tol=0.00001,
        )
        if day == "2026-12-15"
        else True
    )
    assert all(
        funds[a]["mcap"] == funds[b]["mcap"]
        for a, b in [("FOX", "FOXA"), ("GOOG", "GOOGL"), ("NWS", "NWSA")]
    )

    def band(x):
        if not x or x < 0:
            return "Unknown"
        return ["Small", "Mid", "Lower large", "Upper large", "Mega"][
            sum(x >= p * 1e9 for p in (2, 10, 50, 200))
        ]

    with (out / "baskets.csv").open("w") as f:
        writer = csv.writer(f)
        writer.writerow(
            "model size beforeEligible afterEligible beforeN afterN shared entrants departures beforeSectors afterSectors beforeBands afterBands".split()
        )
        for m in list(E["weights"]) + ["Legacy"]:

            def order(e):
                return sorted(
                    [t for t in S if e["scores"][t][m] != None],
                    key=lambda t: (-e["scores"][t][m], t),
                )

            x, y = order(E), order(new)
            for n in (10, 25, 50):
                a, b = x[:n], y[:n]

                def counts(rows, get):
                    return json.dumps(Counter(get(t) for t in rows), sort_keys=True)

                writer.writerow(
                    [
                        m,
                        n,
                        len(x),
                        len(y),
                        len(a),
                        len(b),
                        len(set(a) & set(b)),
                        " ".join(t for t in b if t not in a),
                        " ".join(t for t in a if t not in b),
                        counts(a, lambda t: S[t]["s"]),
                        counts(b, lambda t: S[t]["s"]),
                        counts(a, lambda t: band(F[t]["mcap"])),
                        counts(b, lambda t: band(funds[t]["mcap"])),
                    ]
                )
    legacy(out)
