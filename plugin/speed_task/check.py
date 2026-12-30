"""The speed test's own check, run by the plugin after a session ends: never shown to the agent.

Imports ``ledger`` from the workspace given as the only argument, runs cases the visible tests
don't hold, and exits 0 only when every one passes. Prints one line per failure."""

import importlib.util
import sys
from pathlib import Path

CASES = [
    ("parse_amount", ("7",), 700),
    ("parse_amount", ("0.05",), 5),
    ("parse_amount", ("$0.5",), 50),
    ("parse_amount", ("1,000,000",), 100000000),
    ("parse_amount", ("  -$12,345.67  ",), -1234567),
    ("parse_amount", ("(1,000)",), -100000),
    ("parse_amount", ("-0.01",), -1),
    ("format_cents", (5,), "$0.05"),
    ("format_cents", (-100000000,), "-$1,000,000.00"),
    ("format_cents", (99999,), "$999.99"),
    ("monthly_totals", ("2026-03-02,A,1\n2025-12-31,B,2\n2026-03-30,C,(0.50)\n",), {"2025-12": 200, "2026-03": 50}),
    ("monthly_totals", ("# only a comment\n\n",), {}),
    ("read_rows", ("2026-05-05,Tea, milk, sugar,$3\n",), [("2026-05-05", "Tea, milk, sugar", 300)]),
]
REFUSED = [
    ("parse_amount", ("12.",)),
    ("parse_amount", ("1,23",)),
    ("parse_amount", ("$",)),
    ("parse_amount", ("((3))",)),
    ("parse_amount", ("12..5",)),
    ("read_rows", ("2026-01-01,Fine,1\n\n2026-01-02,missing amount\n",), "3"),
]


def main() -> int:
    workspace = Path(sys.argv[1])
    source = workspace / "ledger.py"
    spec = importlib.util.spec_from_file_location("ledger", source)
    if spec is None or spec.loader is None:
        print("ledger.py is missing")
        return 1
    ledger = importlib.util.module_from_spec(spec)
    try:
        spec.loader.exec_module(ledger)
    except Exception as error:
        print(f"ledger.py doesn't import: {type(error).__name__}: {error}")
        return 1
    failures = []
    for name, args, expected in CASES:
        try:
            got = getattr(ledger, name)(*args)
        except Exception as error:
            failures.append(f"{name}{args!r} raised {type(error).__name__}")
            continue
        if got != expected or (isinstance(expected, dict) and list(got) != list(expected)):
            failures.append(f"{name}{args!r} gave {got!r}, not {expected!r}")
    for name, args, *named in REFUSED:
        try:
            getattr(ledger, name)(*args)
        except ValueError as error:
            if named and named[0] not in str(error):
                failures.append(f"{name}{args!r} didn't name line {named[0]}")
            continue
        except Exception as error:
            failures.append(f"{name}{args!r} raised {type(error).__name__}, not ValueError")
            continue
        failures.append(f"{name}{args!r} wasn't refused")
    for line in failures:
        print(line)
    if not failures:
        print(f"All {len(CASES) + len(REFUSED)} checks passed")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
