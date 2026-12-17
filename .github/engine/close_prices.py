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
                if target:
                    frame=frame.loc[:target].copy()
                    if frame.empty or not frame['Close'].notna().any():
                        continue
                    if str(frame.index[-1].date())!=target or frame.iloc[-1].isna().any():
                        row=session_row(t,target,adjusted,download)
                        frame.loc[pd.Timestamp(target)] = row[fields]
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


def session_row(t, target, adjusted, download):
    end = str((pd.Timestamp(target) + pd.Timedelta(days=1)).date())
    frame = download([t], start=target, end=end, interval='1d', auto_adjust=adjusted,
                     progress=False, threads=False, group_by='column')
    if isinstance(frame.columns, pd.MultiIndex):
        frame = frame.xs(t, axis=1, level=1)
    if len(frame) != 1 or str(frame.index[0].date()) != target:
        raise ValueError('Wrong session for ' + t)
    return frame.iloc[0]


def complete_funds(close, tickers, download, weekly=False):
    target = os.getenv('TARGET_CLOSE')
    if not target:
        return close
    day = pd.Timestamp(target)
    out = close.loc[:day].copy()
    for t in tickers:
        if day in out.index and t in out and pd.notna(out.at[day,t]):
            continue
        if t not in out or not out[t].notna().any():
            raise ValueError('No history for '+t)
        # Only the last completed Friday and earlier enter midweek reports.
        if weekly and t!='SPY' and day.weekday()!=4:
            continue
        v = session_row(t,target,True,download)['Close']
        if not np.isfinite(v) or v<=0:
            raise ValueError('Missing close for '+t)
        out.at[day,t]=v
    return out.sort_index()
