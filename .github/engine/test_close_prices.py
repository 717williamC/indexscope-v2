import unittest
from unittest.mock import patch
import sqlite3
import pandas as pd
from close_prices import prices


@patch.dict('os.environ', TARGET_CLOSE='2026-12-16')
class Coverage(unittest.TestCase):
    def test_single_retry(self):
        for problem in ['lock','stale','empty','null']:
            calls=[]
            def fake(names, **args):
                t,=names
                self.assertFalse(args['threads'])
                calls.append(t)
                fail=t=='MOS' and calls.count(t)==1
                if fail and problem=='lock':
                    raise sqlite3.OperationalError('database is locked')
                if fail and problem=='empty':
                    return pd.DataFrame()
                index=pd.to_datetime(['2026-12-15' if fail and problem=='stale' else '2026-12-16'])
                return pd.DataFrame({(k,t):[None if fail else 42.] for k in ['Close','High','Low','Volume']},index=index)
            out=prices(['A','MOS'],'4y',True,fake,lambda _:None)
            self.assertEqual(calls,['A','MOS','MOS'])
            self.assertEqual(out[0].iloc[-1].to_dict(),{'A':42.,'MOS':42.})
    def test_stop(self):
        with self.assertRaisesRegex(ValueError,'MOS'):
            prices(['MOS'],'5d',False,lambda *a,**k:pd.DataFrame(),lambda _:None)

    def test_session_recheck(self):
        from close_prices import complete_funds
        def fake(names, **kwargs):
            exact = 'start' in kwargs
            values = [42.] if exact else [41.,float('nan')]
            return pd.DataFrame({('Close',names[0]):values},index=pd.to_datetime(['2026-12-15','2026-12-16'][-len(values):]))
        data = fake(['SPY'])['Close']
        self.assertEqual(complete_funds(data,['SPY'],fake,True).iloc[-1].SPY,42.)
        self.assertEqual(prices(['MOS'],'5d',False,fake,lambda _:None)[0].iloc[-1].MOS,42.)
        with self.assertRaises(ValueError):
            complete_funds(data,['SPY'],lambda *a,**kw:data.iloc[:1],True)
