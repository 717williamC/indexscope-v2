"""Fetch dated quote evidence and complete recent bars independently of the long series."""

import sys, json, time, math
from pathlib import Path
from small_sources import equity_rows
from concurrent.futures import ThreadPoolExecutor
import pandas as pd
import yfinance as yf
from sp500_screener import ETF_ASSETS, ETF_SECTORS

root = Path(sys.argv[1])
day = sys.argv[2]
out = root / "quotes" / day
out.mkdir(exist_ok=True, parents=True)
yf.set_tz_cache_location(str(root / "yfcache"))

symbols = set(equity_rows(root / "spsm.xlsx").Ticker)


def get(t, attempt=0):
    path = out / (t + ".json")
    if path.exists():
        return
    try:
        y = yf.Ticker(t)
        h = y.history(period="1mo", auto_adjust=True, timeout=20)
        assert str(h.index[-1].date()) == day
        cols = ["Open", "High", "Low", "Close", "Volume"]
        # yfinance can prepend a dividend-only row before the first quote.
        # Preserve that session from the adjusted long history in extend().
        while len(h) > 1 and h.iloc[0][cols[:4]].isna().all() and h.iloc[0]["Volume"] == 0 and h.iloc[0].get("Dividends", 0) > 0:
            h = h.iloc[1:]
        bars = {str(i.date()): r.tolist() for i, r in h[cols].iterrows()}
        info = {}
        if t in symbols:
            try:
                q = y.info
                if (
                    q["symbol"] == t
                    and q["currency"] == "USD"
                    and str(pd.Timestamp(q["regularMarketTime"], unit="s").date())
                    == day
                    and abs(q["regularMarketPrice"] - bars[day][3]) < 0.02
                ):
                    info = {
                        k: q.get(k)
                        for k in (
                            "sharesOutstanding",
                            "marketCap",
                            "regularMarketTime",
                            "regularMarketPrice",
                            "totalRevenue",
                            "netIncomeToCommon",
                            "operatingCashflow",
                            "freeCashflow",
                            "mostRecentQuarter",
                            "totalDebt",
                            "totalCash",
                            "trailingPE",
                        )
                    }
            except Exception:
                pass
        path.write_text(json.dumps(dict(t=t, bars=bars, info=info), allow_nan=False))
    except Exception as e:
        if attempt < 2:
            time.sleep(3 * (attempt + 1))
            return get(t, attempt + 1)
        print(t, type(e).__name__, str(e)[:100], flush=True)


with ThreadPoolExecutor(6) as pool:
    for t in sorted(
        symbols | set(ETF_ASSETS) | set(ETF_SECTORS) | {"IJR", "IWD", "IWF", "^IRX"}
    ):
        pool.submit(get, t)
        time.sleep(0.2)
