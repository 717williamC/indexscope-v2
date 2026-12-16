# Quant Lab · private review

Local branch review/quant-lab based on IndexScope V2 f1f0702. No remote push, production workflow, external recording, optimization or public release. All result bundles stay outside Git. No separate data licenses purchased.

## What can be measured

The question is whether the model selects better stocks than a broad ETF or other stocks that could have been selected from the same biased sample. This is a preliminary replay, **not an investable historical S&P 500 test**. The current membership, names and sectors come from the December 15, 2026 V2 snapshot, SHA-256 ffde1d190563b81f95c776cec36436cac89607404c00114d34cb38e62d87d6ee. This introduces substantial future information. In particular bankruptcies, acquired companies, ticker reassignments, historical sector changes and delisted stocks are not reconstructed. Neither relative nor absolute performance is evidence of alpha. No inference from the number of winning configurations. They overlap heavily.

* Jackson Crow [US stock market dataset v2](https://www.kaggle.com/datasets/jacksoncrow/stock-market-dataset) contains volume and adjusted closes for stocks and ETFs. Local retained market.zip SHA-256 072d36a18e3e2f675e7775fcd4ff1af6508a439dc7c39d73ce3be2b432f0f356. Last full month March 2020. Do not extrapolate to today. Yahoo lineage. Adjusted close is an unverified reinvestment proxy. We treat units as synthetic adjusted-price units, not raw executable shares. No double dividend or split credits.
* Eric Stanley [US Stock Market History v13](https://www.kaggle.com/datasets/ericstanley/us-stock-market-history-data-csv) provides separate dividends and splits. Local inspection found 31 dividend records and one split for AAPL from 2010 through March 2020 but neither benchmark had action rows in that interval. Absence is not evidence of zero events. Different vendor adjustment bases, action completeness, dates and identity remain unresolved. Do not splice.
* Both local archives have uploader [CC0](https://creativecommons.org/publicdomain/zero/1.0/) declarations. Upstream rights are not independently established. Use only as local exploratory research. Reconfirm underlying permissions before redistribution, commercial use or hosted integration. No new raw data published. The original S&P 500 membership reconstruction has unclear rights and gaps and was not used. Obtain licensed point-in-time membership, effective issuer/share-class histories and delisting proceeds before confirmation. Compustat/CRSP or other validated data would require review and potentially separate authorization.
* Exact symbol plus first five normalized company-name characters (lowercase, remove leading “the” and punctuation). 43 tickers missing, 19 failed name test. This is screening, not verification. The 441-stock diagnostic retains extreme discontinuities. A second 434-stock sensitivity removes any stock with a one-session price ratio above 3 or below 1/3 anywhere including warm-up (BE, INVH, IR, TT, TWLO, VRT, VST). The rule was added after examining price anomalies. It uses hindsight and is not a trading rule. Both runs are shown. No tuning or substitution of outcomes.
* No formal historical scores for Quality Momentum, Contrarian Recovery, Fundamental Value, Defensive Compounders or Sector Rotation. Their required financial data lack reliable filing availability, historical capitalizations or point-in-time fiscal comparisons. Do not use today's statements to fill past ranks.

## Protocol

V2's own discovery.price_factors and rank_models, unchanged sampled-v1 version and gates. Input conversion in study.py recreates published rounding. 63 two-session observations ending at t−1, missing or adjacent identical samples invalidate the path. Daily data supply execution, volume, trend, momentum and 63-session sector comparisons. Positive, observed prices only, no filling gaps or substituting missing volume with zero. No change to weights. Today’s sector-to-ETF mapping is applied retrospectively. The 260-session live ETF display filter is not applied to historical sector returns, which need both 63-session endpoints. No new daily residual model.

NYSE sessions from Dec 2008 for warm-up. First decision Dec 31, 2009, first fill Jan 4, 2010. Final mark Mar 31, 2020. 123 monthly or 41 quarter-end opportunities with room for execution. Ties alphabetical. Under 50 eligible means hold through that rebalance for all sizes and the corresponding equal-weight control. Eligibility can fall to zero when SPY fails the sample check. A held missing mark or cancelled fill prevents complete comparisons. No explicit liquidation at end. Reused research.portfolio engine, comparison metrics and NYSE validation from the earlier research package. Starting capital $100,000. Fractional, long only. Next closing price, actual drift and zero cash yield. Fixed 0, 10, 25, 50 bp per traded dollar including buys and sells. Gross SPY, RSP and eligible equal-weight controls enter at the same close. EW trades on matching dates. ETF tracking differences remain. Comparing net to gross is conservative on cost. No liquidity, impact, borrowing or taxes.

CAGR = ending wealth ratio raised to 252 / daily interval count, minus 1, including initial cash-to-entry interval. Annual volatility = sample daily standard deviation × √252. Sharpe = mean daily return × √252 / daily standard deviation at zero cash rate. Drawdown = worst NAV / running peak − 1. Annual turnover = sum of absolute traded notional / pretrade NAV per fill × 252 / intervals. 100% turnover represents trading one portfolio value. Excess = portfolio CAGR less benchmark CAGR in percentage points. check.py uses separate interval holdings and iterative cost reconstruction with the same signals and data. This checks arithmetic, not factor independence.

## Prospective handoff

forward.py prepares only an unsigned in-memory candidate after the close and before next open, never backdating. Keep the exact source bytes, full scores, nulls and factors, all eight ordered lists, version, input hashes, code digest, source publication metadata and the UTC observation time. Retain rank ties in symbol order. The current dashboard history is descriptive and cannot be converted to prior predictions. No live recording or workflow. Pending owner's explicit activation, verified publication and rights, immutable storage with collision rejection, separate trusted timestamps, signatures and independent backups, persistent identity mapping and audited action-adjusted wealth. Reconcile documented liquidations explicitly before accepting zero endpoints.

Entry next NYSE close. Gross equal-dollar buy-and-hold cohorts at 21, 63, 126 and 252 sessions after entry versus SPY, RSP and every eligible name at selection. No daily rebalancing or dropping missing symbols. Feed only externally verified aligned total-return levels. Missing or nonpositive levels block the observation. Event returns are not portfolio performance. Prior to analysis freeze the comparison family and cost policy. Daily cohorts overlap. Use horizon-aware dependence corrections and multiplicity control before inference.

## Reproduction

Use a private workspace with the base snapshot fixed, Python 3.12 and .github/engine/requirements.txt. From repository root, with ARCHIVE pointing to the approved local market.zip and OUT an empty directory outside the repo, run

```sh
python -B lab/test_lab.py
python -B lab/study.py "$ARCHIVE" "$OUT/base.json" --unfiltered
python -B lab/check.py "$ARCHIVE" "$OUT/base.json" "$OUT/base-checked.json" --unfiltered
python -B lab/study.py "$ARCHIVE" "$OUT/qa.json"
python -B lab/check.py "$ARCHIVE" "$OUT/qa.json" "$OUT/qa-checked.json"
python -B lab/preview.py "$OUT/qa-checked.json" "$OUT/base-checked.json" "$OUT/site"
python -m http.server 3157 --bind 127.0.0.1 --directory "$OUT/site"
# Separate terminal with Playwright and Chromium
node lab/browser.cjs http://127.0.0.1:3157/
```

The first run predated the QA sensitivity option and corresponds to --unfiltered. Use lab/sync.py after editing lab/workspace.js. The checked reports are required only for private display. Without the aggregate bundle the interface shows no historical returns.
