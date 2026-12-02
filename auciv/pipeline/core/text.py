"""Human-readable date text for strings written to web/data (STYLE_AU §5.4).

Financial years use an en dash ("2023–24") and months read "Oct 2026". Machine fields (ISO dates such as `retrieved`,
`period`, numeric years) keep their own formats; pipeline/check.py `check_date_text` enforces the rule.
"""

from __future__ import annotations

import re

MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
FY_HYPHEN = re.compile(r"(?<![\d-])((?:19|20)\d{2})-(\d{2})(?![\d-])")   # 2023-24 (not 2026-10-01)
MONTH_ISO = re.compile(r"(?<![\d-])((?:19|20)\d{2})-(0[1-9]|1[0-2])(?![\d-])")  # 2026-10


def month_name(year: int, month: int) -> str:
    """(2026, 10) → "Oct 2026"."""
    return f"{MONTHS[month - 1]} {year}"


def month_label(iso: str) -> str:
    """"2026-10" → "Oct 2026"."""
    y, m = iso.split("-")[:2]
    return month_name(int(y), int(m))


ISO_DATE = re.compile(r"(?<![\d-])((?:19|20)\d{2})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])(?![\d-])")


def day_text(iso: str) -> str:
    """"2017-09-08" → "8 Sep 2017"."""
    y, m, d = (int(x) for x in iso[:10].split("-"))
    return f"{d} {MONTHS[m - 1]} {y}"


def is_bad_date_text(text: str) -> str | None:
    """The first YYYY-YY financial year or YYYY-MM month written with a hyphen in `text`, or None."""
    m = FY_HYPHEN.search(text)
    if m and int(m.group(2)) == (int(m.group(1)) + 1) % 100:
        return m.group(0)
    m = MONTH_ISO.search(text)
    return m.group(0) if m else None
