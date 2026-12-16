"""Require actual prices on the requested close before running the V2 screens."""
import os
import time
import numpy as np
import pandas as pd


def prices(tickers, period, adjusted, download=None, pause=time.sleep):
    if download is None:
        from yfinance import download
    symbols = list(dict.fromkeys(tickers))
    fields = ['Close', 'High', 'Low', 'Volume'] if adjusted else ['Close']
    target = os.getenv('TARGET_CLOSE')
    rows = {}
    for attempt, delay in enumerate((0, 3, 12), 1):
        pending = [t for t in symbols if t not in rows]
        if not pending:
            break
        if delay:
            print('Retrying missing prices:', ', '.join(pending[:20]), flush=True)
            pause(delay)
        # Never let concurrent yfinance workers initialize the same SQLite cache.
        for t in pending:
            try:
                frame = download([t], period=period, interval='1d', auto_adjust=adjusted,
                                 progress=False, threads=False, group_by='column')
                if isinstance(frame.columns, pd.MultiIndex):
                    frame = frame.xs(t, axis=1, level=1)
                frame = frame[fields]
                if frame.empty or not frame.index.is_monotonic_increasing or not frame.index.is_unique:
                    continue
                if target and str(frame.index[-1].date()) != target:
                    continue
                last = frame.iloc[-1]
                if not np.isfinite(last).all() or last.Close <= 0:
                    continue
                rows[t] = frame
            except Exception as exc:
                if type(exc).__name__ == 'YFRateLimitError':
                    raise
                print(t, type(exc).__name__, 'attempt', attempt, flush=True)
    missing = sorted(set(symbols) - rows.keys())
    if missing:
        raise ValueError('Missing current prices after 3 attempts: ' + ', '.join(missing))
    print('Validated close', target, len(rows), 'of', len(symbols), flush=True)
    return tuple(pd.concat({t: rows[t][f] for t in symbols}, axis=1).sort_index() for f in fields)
