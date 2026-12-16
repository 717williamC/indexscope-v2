"""Reuse dated private observations. Provider revisions require a fresh series."""

from datetime import date, timedelta
import json


def prior(dest, t, kind):
    for path in sorted(dest.parent.glob("????-??-??"), reverse=True):
        file = path / kind / (t + ".json")
        if path.name >= dest.name or not file.exists():
            continue
        if (date.fromisoformat(dest.name) - date.fromisoformat(path.name)).days > 14:
            break
        value = json.loads(file.read_bytes())
        if (
            value.get("ticker") != t
            or value.get("kind") != kind
            or value.get("version") != "1.8.0"
        ):
            raise ValueError("prior record identity")
        return value
    return None


def reuse(previous, current, day):
    if not previous or not current:
        return False
    received = previous["received"][:10]
    age = (date.fromisoformat(day) - date.fromisoformat(received)).days
    return (
        0 <= age < 7
        and previous.get("quarter") is not None
        and previous.get("quarter") == current.get("mostRecentQuarter")
    )


def merge(previous, delta, day):
    if not previous or not delta:
        return None
    overlap = sorted(set(previous) & set(delta))
    if not overlap or max(previous) != overlap[-1] or max(delta) != day:
        return None
    keys = (
        "Open",
        "High",
        "Low",
        "Volume",
        "Stock Splits",
        "Dividends",
        "Adj Close",
        "Close",
    )
    for d in overlap:
        for k in keys:
            a, b = previous[d].get(k), delta[d].get(k)
            if (
                a == b
                or a is None
                and d == max(previous)
                and k in ("Close", "Adj Close")
                and b is not None
            ):
                continue
            return None
    return {
        d: r
        for d, r in {**previous, **delta}.items()
        if date.fromisoformat(d) >= date.fromisoformat(day) - timedelta(days=1135)
    }
