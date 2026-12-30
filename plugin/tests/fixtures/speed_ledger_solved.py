import re
_AMT = re.compile(r"^(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$")
def parse_amount(text):
    s = text.strip()
    neg = False
    if s.startswith("(") and s.endswith(")"):
        neg, s = True, s[1:-1]
    elif s.startswith("-"):
        neg, s = True, s[1:]
    if s.startswith("$"):
        s = s[1:]
    m = _AMT.match(s)
    if not m:
        raise ValueError(text)
    whole = int(m.group(1).replace(",", ""))
    frac = (m.group(2) or "").ljust(2, "0")
    c = whole * 100 + int(frac or 0)
    return -c if neg else c
def format_cents(cents):
    sign = "-" if cents < 0 else ""
    c = abs(cents)
    return f"{sign}${c // 100:,}.{c % 100:02d}"
def read_rows(text):
    out = []
    for n, line in enumerate(text.splitlines(), 1):
        if not line.strip() or line.startswith("#"):
            continue
        if line.count(",") < 2:
            raise ValueError(f"line {n}")
        date, rest = line.split(",", 1)
        desc, amt = rest.rsplit(",", 1)
        try:
            out.append((date, desc, parse_amount(amt)))
        except ValueError:
            raise ValueError(f"line {n}")
    return out
def monthly_totals(text):
    t = {}
    for d, _, c in read_rows(text):
        t[d[:7]] = t.get(d[:7], 0) + c
    return dict(sorted(t.items()))
