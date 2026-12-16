# Matched benchmark review · private diagnostic

The original 18 configurations, annualized metrics and 0/10/25/50 bp scenarios remain in Preliminary history. Matched analysis uses both archived universes at 10 bp per traded dollar and adds 25 bp inference. No search over weights. The positive subset was chosen after the test. Treat every comparison, especially the stress tests, as exploratory.

## Reading the evidence

The same five configurations had positive 10 bp net compound annual spreads in both samples. Every pointwise 95% interval for those five includes zero. Only quarterly Residual Momentum top 10 stays positive at 25 bp, with a gap under 0.15 percentage points in both samples. The original and screened samples share almost all names, so agreement is not replication.

Monthly Momentum Pullback stays positive across sizes at 10 bp. Returns relative to the matched universe were concentrated in 2013–18. All three sizes trailed in 2019 and 2020 Q1 in the screened sample. Quarterly Residual Momentum weakens with size and turns negative at 50. For its 10-stock version, 2016–18 and 2020 Q1 contributed positively while the other three blocks detracted. This is exposure to specific periods, not evidence of a persistent premium.

## Computation

Use unmodified sampled-v1 signals, identical dates, next-close trades and the original self-financing engine. Check all 36 net paths against stored 10 bp CAGR, volatility, Sharpe, drawdown and annual turnover to 1e-8. Independently reproduce each matched control CAGR and 25 bp excess. EW is gross and includes all names with scores on each eligible rebalance date. Fee-free control, zero cash rate, no terminal liquidation. A skipped signal date means no order. See the original protocol for missing-price, share-class and coverage limits.

For daily log changes x and y, let U and V be exp(252 × mean) for the portfolio and benchmark. Annual compound spread = U − V. Its delta-method influence observations are 252 × [U(x − mean x) − V(y − mean y)]. The standard error uses the Bartlett long-run variance with 63 lags divided by the observation count, square rooted. Report two-sided approximate normal p values and ±1.96 SE. Also inspect 21 and 126 lags. Holm adjustments cover all 18 trials per fee per universe, including negative spreads. They do not account for all exploratory decisions. This tests a paired growth gap, not a difference in Sharpe, factor alpha or predictive power. Dependence, a short span of regimes, heavy tails and selected survivors limit interpretation. No p value corrects the data bias.

Annual and block returns compound daily observations without restarting holdings. The partial last year covers January–March only. SPY regimes use the previous close relative to the 200-session mean and trailing 21 simple-return sample standard deviation × √252. The 20% boundary is descriptive and was not used for signals. Compound only assigned days. Returns in different states span unequal numbers of sessions. Each state's contribution is its sum of active daily log returns × 252 / total observations.

Portfolio dollar P&L by stock uses prior shares and the adjusted-unit price change. Subtract transaction fees separately. Divide daily contributions by prior NAV and multiply by log(1+r)/r, using its limit 1 at zero. Sum and annualize across the full study. Subtract analogous gross benchmark contributions for active attribution, including stocks the strategy never owned. Sectors use later classifications, daily closing weights including drift and the time average of 1 / sum of squared sector weights. Attribution includes both selection and allocation. Reconciliation includes fees separately. Log contributions differ from CAGR differences.

Rank contributors by own portfolio log contribution, then rerun unchanged targets with their allocations held as cash for the entire period, without redistribution or changing benchmark weights. Recompute self-financing fees. This stress test also reduces market exposure. Top contributors are chosen retrospectively. It is not a prediction or recommendation to exclude a security.

## Extension check · 2026-12-16 UTC

* [DarkMatterNet v260](https://www.kaggle.com/datasets/darkmatternet/s-and-p-500-stocks-25-years-of-data-updated-daily) retained file covers stock OHLCV through 2026-12-14 with 503 company labels. No SPY, RSP or XLK in company metadata. Adjustment basis and action completeness unresolved.
* [Eric Stanley](https://www.kaggle.com/datasets/ericstanley/us-stock-market-history-data-csv) retained stock history reaches 2024-07-03. Separate dividends and splits do not resolve matched ETF coverage. Another local archive (benjaminpo.zip) has SPY to 2025-02-05 and a header-only RSP file. No authority inferred from file access.
* Read-only Yahoo chart availability probes for SPY, RSP, XLK and AAPL all returned HTTP 429. No bypass or ingestion. Current website snapshots do not contain full daily histories. Public display authorization for the dashboard does not establish historical bulk permissions for other archives.
* Keep the full-month endpoint 2020-03-31. Before extension require confirmed rights for historical use, contemporaneous membership, sector and security identity histories, documented action adjustments and delisting recoveries, plus aligned SPY/RSP and sector ETFs. Reconcile overlap before joining. A genuinely new period must remain untouched until the evaluation protocol is fixed.

## Reproduce locally

After following QUANT_LAB.md to build both baseline reports, use Python 3.12 and the same private directory OUT. No workflow required.

    python -B lab/replay_detail.py "$ARCHIVE" "$OUT" "$OUT/qa-checked.json"
    python -B lab/replay_detail.py "$ARCHIVE" "$OUT" "$OUT/base-checked.json"
    python -B lab/detail.py "$OUT" "$OUT/qa-checked.json" "$OUT/base-checked.json"
    python -B lab/fees.py "$OUT" "$OUT/qa-checked.json" "$OUT/base-checked.json"
    python -B lab/preview.py "$OUT/qa-checked.json" "$OUT/base-checked.json" "$OUT/site" "$OUT"
    python -B lab/test_lab.py

Do not serve the parent directory containing raw intermediate inputs. Only serve the private site subfolder. CSV returns and spreads use decimals.

## Prospective checkpoint

The unsigned in-memory plan spans 8 models × 3 sizes × 4 horizons. Preserve original bytes, publication timestamps and source revision, score nulls, ordered universe and model fingerprints. Select at close, enter next close and measure gross events after 21/63/126/252 exchange sessions. Unresolved levels block the comparison. No cohorts recorded. Daily event windows overlap. Require owner authorization, data rights, independent timestamp and publication verification, signed immutable storage and separate backups, reconciled total-return inputs, identity and liquidation handling, and a frozen statistical and fee protocol before activation. The existing site refresh remains separate.
