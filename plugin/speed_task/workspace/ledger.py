"""A small household ledger. Amounts are kept as whole cents (int), never floats."""


def parse_amount(text):
    """Reads one amount written by a person and answers it in cents.

    "12" -> 1200, "12.5" -> 1250, "$1,234.56" -> 123456, "-$3.10" -> -310,
    "(4.00)" -> -400 (brackets mean negative), surrounding spaces are ignored.
    Anything else (an empty string, "abc", "1.234", "$-") raises ValueError.
    """
    raise NotImplementedError


def format_cents(cents):
    """Writes cents back for a person: 123456 -> "$1,234.56", -310 -> "-$3.10", 0 -> "$0.00"."""
    raise NotImplementedError


def read_rows(text):
    """Reads CSV-like lines "YYYY-MM-DD,description,amount" into (date, description, cents) tuples.

    Blank lines and lines starting with "#" are skipped. The description may itself contain commas:
    the date is everything before the first comma and the amount everything after the last one.
    A line that doesn't fit raises ValueError naming its line number (counted from 1).
    """
    raise NotImplementedError


def monthly_totals(text):
    """The rows' cents summed per month, as a dict like {"2026-01": 1250, "2026-02": -300},
    with months in ascending order."""
    raise NotImplementedError
