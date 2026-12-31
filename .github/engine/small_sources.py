"""Fail closed on changes to the reviewed SPSM + IJR universe."""

import json, re
from pathlib import Path
import pandas as pd
from research.discovery import SECTORS


def equity_rows(path):
    h = pd.read_excel(path, header=4, keep_default_na=False)
    stocks = h[h.Ticker.str.fullmatch("[A-Z][A-Z.-]{0,6}", na=False)].copy()
    expected = json.loads(Path(__file__).with_name("small_map.json").read_text())
    if not stocks.Ticker.is_unique or set(stocks.Ticker) != set(expected):
        raise ValueError("Duplicate or changed SPSM holdings. Reconcile before collection.")
    return stocks


def roster(root, day):
    path = root / "spsm.xlsx"
    stocks = equity_rows(path)
    held = pd.Timestamp(
        pd.read_excel(path, header=None).iloc[2, 1].removeprefix("As of ")
    )
    ijr = root / "ijr.csv"
    reported = pd.Timestamp(
        ijr.read_text(encoding="utf-8-sig").splitlines()[1].split(",", 1)[1].strip('"')
    )
    peer = pd.read_csv(ijr, skiprows=9)
    peer = peer[peer.Type.isin(["EQUITY", "SWAP"])]
    mapping = json.loads(Path(__file__).with_name("small_map.json").read_text())
    ids = {
        r["ticker"]: str(r["cik_str"])
        for r in json.loads((root / "ciks").read_text()).values()
    }
    if not (held == reported and 0 <= (pd.Timestamp(day) - held).days <= 5):
        raise ValueError("Fund dates require review")
    if not (
        stocks.Ticker.is_unique
        and set(stocks.Ticker) == set(peer.Ticker) == set(mapping)
    ):
        raise ValueError("Fund membership changed. Reconcile before publication.")
    if peer.groupby("Ticker").Sector.nunique().max() != 1:
        raise ValueError("Ambiguous sector")
    sectors = dict(
        zip(
            peer.Ticker,
            peer.Sector.replace({"Communication": "Communication Services"}),
        )
    )
    rows = []
    for t, n in zip(stocks.Ticker, stocks.Name):
        cik, industry = mapping[t]
        if ids[t] != str(cik) or sectors[t] not in SECTORS:
            raise ValueError("Issuer or sector mismatch")
        rows.append(
            dict(ticker=t, cik=ids[t], sector=sectors[t], industry=industry, name=n)
        )
    return pd.DataFrame(rows), ids, str(held.date())


def extend(t, data, record, day):
    if record["t"] != t or max(record["bars"]) != day:
        raise ValueError(t)
    recent = pd.DataFrame.from_dict(
        record["bars"],
        orient="index",
        columns=["open", "high", "low", "close", "volume"],
    )
    recent.index = pd.to_datetime(recent.index)
    overlap = (recent.close / data.close).dropna()
    if len(overlap) < 5 or (overlap - 1).abs().max() > 0.001:
        import yfinance as yf

        data = yf.Ticker(t).history(period="5y", auto_adjust=True)
        data.index = data.index.tz_localize(None)
        data.columns = data.columns.str.lower()
        overlap = (recent.close / data.close).dropna()
        if len(overlap) < 5 or (overlap - 1).abs().max() > 0.001:
            raise ValueError("Inconsistent adjustments " + t)
    joined = pd.concat([data[data.index < recent.index.min()], recent]).sort_index()
    if (
        joined.index.has_duplicates
        or joined.index[-1] != pd.Timestamp(day)
        or not joined.close.iloc[-1] > 0
    ):
        raise ValueError(t)
    return joined


def cap_basis(c, q, price, multi):
    observed = c.get("shares")
    if multi:
        return None, "Multiple share classes — issuer valuation withheld"
    shares = q.get("sharesOutstanding") or 0
    cap = q.get("marketCap") or 0
    if not (cap > 0 and shares > 0 and abs(q["regularMarketPrice"] - price) < 0.02):
        return observed, "SEC only" if observed else "No current share evidence"
    implied = cap / price
    if abs(implied / shares - 1) <= 0.02:
        if observed and abs(implied / observed - 1) > 0.05:
            return None, "Share counts conflict"
        return implied, (
            "Yahoo cap · SEC aligned" if observed else "Yahoo cap · provider only"
        )
    if observed and abs(observed / shares - 1) <= 0.01:
        return observed, "SEC common shares · Yahoo implied units differ"
    return None, "Unresolved share class"
