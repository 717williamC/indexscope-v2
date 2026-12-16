# V2 after-close reconciliation

On the Pages checkout the existing V2 close job stages the producer and its matching SEC cache before running, from the repository root,

    python -B .github/daily/update.py --after-close

Use --cached for a local replay with the matching sibling yftrial/YYYY-MM-DD and field directories. Use fresh isolated storage per new run. The runner needs Python 3.12 with engine requirements, Node and curl. Never publish the sibling caches. Restrict Git staging to the named outputs. An exception stops the release before the Git publication step. Inspect the run log and source timestamps before retrying. The prior Git release remains available. No prediction capture.

Full-session ranges use valid daily rechecks first, then complete time grids of one, five, fifteen or thirty minute bars from the same provider. They retain the daily volume and regular close. Intraday volume and last trade can differ from closing auction data. These descriptive bars are not verified total returns. Do not use them to change sampled strategy factors.

Supplemental income figures remain separate from SEC scoring. In the December 15 build SKYD trailing net income was −586 − (−13) + 282 = −291 million USD. SEC successor-period revenue was 12,269 − 4,121 + 21,285 = 29,433 million. SEC accessions are in financial.csv. Other fallback rows are provider figures and can have different report dates. Latest periodic acceptance is not necessarily the timestamp of every component. Form 4 links include awards, sales and amendments. The purchase drilldown covers the published suggestions only.
