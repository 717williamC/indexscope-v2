import unittest
from unittest.mock import patch
import insider_feed as feed

XML = """<ownershipDocument><documentType>4</documentType>
<issuer><issuerCik>000012</issuerCik></issuer>
<reportingOwner><reportingOwnerId><rptOwnerCik>34</rptOwnerCik><rptOwnerName>A</rptOwnerName></reportingOwnerId>
<reportingOwnerRelationship><isOfficer>1</isOfficer><officerTitle>CFO</officerTitle></reportingOwnerRelationship></reportingOwner>
<nonDerivativeTable><nonDerivativeTransaction>
<securityTitle><value>Common Stock</value></securityTitle>
<transactionDate><value>2026-12-14</value></transactionDate>
<transactionCoding><transactionCode>P</transactionCode></transactionCoding>
<transactionAmounts><transactionShares><value>1,000</value></transactionShares>
<transactionPricePerShare><value>25.50</value></transactionPricePerShare>
<transactionAcquiredDisposedCode><value>A</value></transactionAcquiredDisposedCode></transactionAmounts>
<postTransactionAmounts><sharesOwnedFollowingTransaction><value>5000</value></sharesOwnedFollowingTransaction></postTransactionAmounts>
<ownershipNature><directOrIndirectOwnership><value>D</value></directOrIndirectOwnership></ownershipNature>
</nonDerivativeTransaction></nonDerivativeTable></ownershipDocument>"""


class Ledger(unittest.TestCase):
    def test_owner(self):
        self.assertEqual(feed.issuer_record(XML, 34)[0], 12)
        with self.assertRaises(ValueError):
            feed.issuer_record(XML, 56)
        (r,) = feed.parse(XML, 12)
        self.assertEqual(
            (r["owners"], r["after"], r["shares"], r["price"]),
            ([[34, "A", "CFO"]], 5000, 1000, 25.5),
        )

    def test_types(self):
        for a, b in [
            (">P<", ">S<"),
            (">A</value>", ">D</value>"),
            (">1<", ">0<"),
            ("25.50", "NaN"),
            ("25.50", "0"),
        ]:
            self.assertEqual(feed.parse(XML.replace(a, b), 12), [])

    def test_duplicate_and_window(self):
        day = "2026-12-29"
        ids = {34: ["B"], 12: ["A", "AA"]}
        entries = {
            k: [
                (k, "abc", day, "doc"),
                (k, "too-old", "2026-09-30", "doc"),
                (k, "future", "2026-12-30", "doc"),
            ]
            for k in ids
        }
        cache = {}
        with patch.object(
            feed, "document", return_value=feed.issuer_record(XML, 34)
        ) as get:
            for _ in range(2):
                d = feed.collect("test", day, ids, entries, cache)
                self.assertEqual(d["forms"], 1)
                self.assertEqual(len(d["rows"]), 1)
                self.assertEqual(d["rows"][0]["tickers"], ["A", "AA"])
            get.assert_called_once()

    def test_missing(self):
        with patch.object(feed, "document", side_effect=ValueError):
            r = feed.collect(
                "test",
                "2026-12-29",
                {12: ["X"]},
                {12: [(12, "a", "2026-12-28", "doc")]},
                {},
            )
            self.assertEqual(r["missing"], 1)


if __name__ == "__main__":
    unittest.main()
