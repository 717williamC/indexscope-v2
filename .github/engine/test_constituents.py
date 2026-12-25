import unittest
from unittest.mock import patch
import pandas as pd
import fundamentals as f


class Membership(unittest.TestCase):
    def setUp(self):
        self.table = pd.DataFrame(dict(ticker=["OLD","NEW","NEW-B"], cik=[1,2,2],
            name=["First","Second","Second"], sector=["Energy"]*3, industry=["Gas"]*3))
        self.cache = {"fetched":"2026-12-22","companies":{"1":{
            "ttm":{"netinc":10},"bs":{},"annual":{},"shares":2}}}

    def test_unknown(self):
        df = f.compute(self.table,self.cache,dict.fromkeys(self.table.ticker,100))
        self.assertEqual(df.index.tolist(),self.table.ticker.tolist())
        self.assertEqual(df.at["OLD","pe"],20)
        self.assertTrue(df.loc["NEW",["pe","Overall","rank","Strength","Quality","Growth","Value"]].isna().all())
        self.assertIn("SEC fundamentals unavailable",df.at["NEW","flags"])

    @patch("fundamentals.fetch_facts",return_value={"cik":2})
    @patch("fundamentals.extract",return_value={"ttm":{"netinc":5}})
    def test_supplement(self,extract,fetch):
        for _ in range(2):
            f.supplement(self.table,self.cache,"2026-12-24","a@b",object())
        fetch.assert_called_once()
        extract.assert_called_once_with({"cik":2},asof="2026-12-24")
        self.assertTrue(f.missing_issuers(self.table,self.cache).empty)
        self.assertEqual(self.cache["fetched"],"2026-12-22")

    @patch("fundamentals.fetch_facts",return_value={"cik":3})
    def test_wrong_identity(self,fetch):
        with self.assertRaises(ValueError):
            f.supplement(self.table,self.cache,"2026-12-24","a@b",object())
