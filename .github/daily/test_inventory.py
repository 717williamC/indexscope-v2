import unittest
from inventory import issuer_matches


class Identity(unittest.TestCase):
    def test_unavailable_separate_and_shared(self):
        row = dict(period=None,hist={},flags=['SEC fundamentals unavailable'],mcap=None)
        companies={}
        ids={'A':'1','B':'2','B-B':'2'}
        self.assertEqual(issuer_matches(dict.fromkeys(ids,row),companies,ids),
                         {'A':['1'],'B':['2'],'B-B':['2']})
        self.assertIsNot(companies['1'],companies['2'])

    def test_missing_unflagged_fails(self):
        with self.assertRaises(ValueError):
            issuer_matches({'A':dict(flags=[])},{},{'A':'1'})

    def test_wrong_statement_fails(self):
        with self.assertRaises(ValueError):
            issuer_matches({'A':dict(period='2026-10-01')},{'1':{}},{'A':'1'})
