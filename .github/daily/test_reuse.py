import unittest,json
from pathlib import Path
from reuse import reuse
class Evidence(unittest.TestCase):
    def test_reprice(self):
        item=json.loads(Path(__file__).with_name('reviewed.json').read_text())['IBKR']
        doc=item['doc']
        rec=dict(form=['10-Q'],accessionNumber=[doc['accession']],filingDate=[doc['filed']])
        sub=dict(cik=doc['cik'],tickers=['IBKR'],filings=dict(recent=rec))
        a=dict(marketCap=item['implied']*100,sharesOutstanding=item['shares'])
        def use():return reuse('IBKR',['IBKR'],a,sub,'2026-12-16',{'IBKR':{'c':100}},item)
        self.assertEqual(use()[0],item['units']['IBKR']*100)
        a['sharesOutstanding']+=1
        self.assertIsNone(use())
        a['sharesOutstanding']-=1
        rec['accessionNumber']=['different']
        self.assertIsNone(use())
if __name__=='__main__':unittest.main()
