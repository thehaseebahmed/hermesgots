import unittest

from ledger import format_cents, monthly_totals, parse_amount, read_rows


class ParseAmount(unittest.TestCase):
    def test_plain(self):
        self.assertEqual(parse_amount("12"), 1200)
        self.assertEqual(parse_amount("12.5"), 1250)
        self.assertEqual(parse_amount(" 0.99 "), 99)

    def test_money(self):
        self.assertEqual(parse_amount("$1,234.56"), 123456)
        self.assertEqual(parse_amount("-$3.10"), -310)
        self.assertEqual(parse_amount("(4.00)"), -400)

    def test_refused(self):
        for text in ("", "abc", "1.234", "$-"):
            with self.assertRaises(ValueError):
                parse_amount(text)


class FormatCents(unittest.TestCase):
    def test_format(self):
        self.assertEqual(format_cents(123456), "$1,234.56")
        self.assertEqual(format_cents(-310), "-$3.10")
        self.assertEqual(format_cents(0), "$0.00")


class Rows(unittest.TestCase):
    TEXT = "# January\n2026-01-03,Coffee, beans,$12.50\n\n2026-01-20,Refund,(2.00)\n2026-02-01,Rent,-$900\n"

    def test_rows(self):
        self.assertEqual(
            read_rows(self.TEXT),
            [
                ("2026-01-03", "Coffee, beans", 1250),
                ("2026-01-20", "Refund", -200),
                ("2026-02-01", "Rent", -90000),
            ],
        )

    def test_bad_line(self):
        with self.assertRaises(ValueError) as caught:
            read_rows("2026-01-01,Fine,1\nnot a row\n")
        self.assertIn("2", str(caught.exception))

    def test_totals(self):
        self.assertEqual(monthly_totals(self.TEXT), {"2026-01": 1050, "2026-02": -90000})


if __name__ == "__main__":
    unittest.main()
