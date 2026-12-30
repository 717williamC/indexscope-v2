# Small Cap private trial

Run from the release root. These scripts target the December 28, 2026 snapshot only. Keep caches and output outside the checkout. No workflow or public distribution is configured.

Inputs in the private source folder are spsm.xlsx (State Street SPSM daily holdings, December 28), ciks (SEC company_tickers.json), scwiki, wiki400 and wiki500 (Wikipedia constituent list HTML) and scsector/TICKER (Stock Analysis company HTML for 26 supplemental classifications). The trial uses 603 equities before the cash line excluding the money market fund. The ETF can differ from official membership. Inspect the workbook before reuse. No historical membership is inferred.

Use the existing Python dependencies and Node. With permission to collect data, small_collect.py accepts holdings path, ticker file, date, cache directory and SEC contact. Use sc5 and 2026-12-29 for Yahoo Finance chart responses and facts and 2026-12-28 for SEC extraction. Yahoo daily adjusted OHLC ends at December 28 in the calculation. A December 29 timestamp without a bar was widespread. Companyfacts is filtered by filing date, without intraday acceptance evidence. PFBC had no Companyfacts object. Share observations below one million, over 180 days old or with multiple held classes are withheld. The underlying legacy ratios may treat absent debt and capex as zero. Review filings before relying on ratios.

Run python .github/engine/small_build.py SOURCE OUT then python .github/engine/small_package.py OUT and python .github/engine/small_check.py OUT with absolute paths. Rebuild into empty private storage. Serve OUT on localhost for testing. Distribute only to authorized users. Include the original versions directory and supporting CSV, JSON and methodology downloads for large-cap history. The private ZIP includes those files.

Release gates include licensed holdings and data distribution, share and debt reconciliation, Form 4 coverage, independent refresh with stale-state protection, and separate forward evidence. The dashboard references SPY and sector ETFs to preserve original model definitions. Do not use the large-cap backtests as small-cap results.
