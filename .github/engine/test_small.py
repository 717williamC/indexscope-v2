import unittest
from small_sources import cap_basis, extend, pd
from operational.schedule import target
from datetime import datetime, timezone


class Small(unittest.TestCase):
    def test_caps(self):
        q = dict(regularMarketPrice=10, sharesOutstanding=2000000, marketCap=20000000)
        self.assertEqual(cap_basis({}, q, 10, False)[0], 2000000)
        self.assertIsNone(cap_basis({}, q, 10, True)[0])
        self.assertIsNone(cap_basis(dict(shares=1000000), q, 10, False)[0])
        self.assertIsNone(cap_basis({}, dict(q, marketCap=50000000), 10, False)[0])
        self.assertIsNone(cap_basis({}, q, 20, False)[0])

    def test_date(self):
        with self.assertRaises(ValueError):
            extend("AA", None, dict(t="AA", bars={"2026-12-28": []}), "2026-12-29")
        with self.assertRaises(ValueError):
            extend("AA", None, dict(t="BB"), "2026-12-29")

    def test_holiday(self):
        self.assertIsNone(target(datetime(2026, 12, 25, 23, 30, tzinfo=timezone.utc)))
        self.assertEqual(
            target(datetime(2026, 12, 30, 1, 45, tzinfo=timezone.utc)), "2026-12-29"
        )


if __name__ == "__main__":
    unittest.main()
