"""Readers shared by the ABS M1 sources: time-series workbooks, Census DataPack zips and ERP cubes.

Not a source itself (no Source subclass), so the registry ignores it. Standard library only.
"""

from __future__ import annotations

import csv
import io
import re
import zipfile
from datetime import date, timedelta
from pathlib import Path

from ._resource_util import xlsx_rows

ABS_LICENCE = "CC BY 4.0. © Commonwealth of Australia. Source: Australian Bureau of Statistics. Based on ABS data."
ABS_HOME = "https://www.abs.gov.au/"
STE_ABBR = {"1": "NSW", "2": "VIC", "3": "QLD", "4": "SA", "5": "WA", "6": "TAS", "7": "NT", "8": "ACT"}
STATE_NAMES = {"New South Wales": "NSW", "Victoria": "VIC", "Queensland": "QLD", "South Australia": "SA",
               "Western Australia": "WA", "Tasmania": "TAS", "Northern Territory": "NT",
               "Australian Capital Territory": "ACT"}


def excel_date(serial: str | float) -> date:
    return date(1899, 12, 30) + timedelta(days=int(float(serial)))


def num(text) -> float | None:
    try:
        return float(text)
    except (TypeError, ValueError):
        return None


# --- ABS time-series workbooks (5220.0, 6202.0, 6432.0) -------------------------------------------------------------
# Row 1 holds each series' description, row 3 its type (Original, Seasonally Adjusted, Trend), row 10 its Series ID;
# data rows start after the "Series ID" row with an Excel date serial in column A. Series are picked by description
# (and type), never by column letter, which differs between workbooks.


def read_series(path: Path, sheet: str) -> list[dict]:
    """[{description, type, id, values: [(date, float)]}] for every series column of the sheet."""
    rows = list(xlsx_rows(path, sheet))
    if not rows:
        return []
    head = rows[0]
    id_row = next((i for i, r in enumerate(rows) if r.get("A") == "Series ID"), None)
    if id_row is None:
        raise ValueError(f"{path.name} {sheet}: no 'Series ID' row")
    type_row = next((r for r in rows[:id_row] if r.get("A") == "Series Type"), {})
    out = []
    for col, desc in head.items():
        if col == "A" or not desc:
            continue
        values = []
        for r in rows[id_row + 1:]:
            v, d = num(r.get(col)), r.get("A")
            if v is not None and num(d) is not None:
                values.append((excel_date(d), v))
        out.append({"description": " ".join(desc.split()), "type": type_row.get(col, ""),
                    "id": rows[id_row].get(col, ""), "values": values})
    return out


def find_series(series: list[dict], pattern: str, kind: str | None = None) -> dict:
    """The one series whose description matches the regex `pattern` (and whose type is `kind`)."""
    rx = re.compile(pattern)
    hits = [s for s in series if rx.search(s["description"]) and (kind is None or s["type"] == kind)]
    if len(hits) != 1:
        raise ValueError(f"expected one series matching {pattern!r} ({kind}), found {[h['description'] for h in hits]}")
    return hits[0]


def latest(s: dict) -> tuple[date, float]:
    if not s["values"]:
        raise ValueError(f"series {s['id']} has no values")
    return s["values"][-1]


# --- Census DataPacks ---------------------------------------------------------------------------------------------


def datapack_tables(path: Path, tables: list[str]) -> dict[str, dict[str, float]]:
    """{geography code: {column: value}} for the named tables (e.g. "G01", "G04A", "W09A") of a DataPack zip.

    Files are matched on the table id (`_G04A_`), since their full names differ between packs. The first column is
    the geography key (`GCCSA_CODE_2021`, `SUA_CODE_2021`, `POW_SA2_CODE_2021` …). Column names shared by two
    of the requested tables are returned as "<table>:<column>"."""
    out: dict[str, dict[str, float]] = {}
    with zipfile.ZipFile(path) as z:
        files = {}
        for t in tables:
            names = [n for n in z.namelist() if n.endswith(".csv") and f"_{t}_" in Path(n).name]
            if len(names) != 1:
                raise ValueError(f"{path.name}: expected one CSV for table {t}, found {names}")
            files[t] = names[0]
        headers = {}
        for t, name in files.items():
            with z.open(name) as f:
                headers[t] = next(csv.reader(io.TextIOWrapper(f, encoding="utf-8-sig")))[1:]
        seen: dict[str, int] = {}
        for h in headers.values():
            for c in h:
                seen[c] = seen.get(c, 0) + 1
        for t, name in files.items():
            # A column name used by more than one of the tables (P_Tot_Tot is in G09H, G54D and G60B) is kept as
            # "<table>:<column>", so one table's totals never overwrite another's.
            keys = [f"{t}:{c}" if seen[c] > 1 else c for c in headers[t]]
            with z.open(name) as f:
                rows = csv.reader(io.TextIOWrapper(f, encoding="utf-8-sig"))
                next(rows)
                for row in rows:
                    rec = out.setdefault(row[0], {})
                    for k, v in zip(keys, row[1:]):
                        x = num(v)
                        if x is not None:
                            rec[k] = x
    return out


# --- ERP cubes (3218.0) ---------------------------------------------------------------------------------------------


def erp_table(path: Path, sheet: str, code_header: str, years: range) -> dict[str, dict[int, int]]:
    """{area code: {year: ERP}} from a Regional population sheet. The year row is the one holding the years as text;
    the header row is the one containing `code_header` (e.g. "SUA code"). Rows without a code (totals) are keyed by
    their first non-empty text cell (e.g. "Total Australia")."""
    rows = list(xlsx_rows(path, sheet))
    year_col: dict[int, str] = {}
    hdr_i = None
    for i, r in enumerate(rows):
        ys = {int(v): c for c, v in r.items() if re.fullmatch(r"(19|20)\d\d", v or "")}
        if len(ys) >= 5 and not year_col:
            year_col = ys
        if code_header in r.values():
            hdr_i = i
            code_col = next(c for c, v in r.items() if v == code_header)
            break
    if hdr_i is None or not year_col:
        raise ValueError(f"{path.name} {sheet}: header {code_header!r} or year row not found")
    missing = [y for y in years if y not in year_col]
    if missing:
        raise ValueError(f"{path.name} {sheet}: no column for years {missing}")
    out = {}
    for r in rows[hdr_i + 1:]:
        vals = {y: num(r.get(year_col[y])) for y in years}
        if any(v is None for v in vals.values()):
            continue
        key = r.get(code_col) or next((v for c, v in sorted(r.items()) if v and num(v) is None), "")
        if key:
            out[key] = {y: int(v) for y, v in vals.items()}
    return out


def datapack_columns(path: Path, columns: dict[str, list[str]]) -> dict[str, dict[str, float]]:
    """{geography code: {"<table>:<column>": value}} for exactly the named columns of the named tables of a DataPack
    zip (e.g. {"G22": ["P_Prev_ADF_Ncs_Tot", "P_Tot_Tot"]}). Keys always carry their table, so a name repeated across
    tables (P_Tot_Tot is in G20B and G22) is never ambiguous. A missing column raises."""
    out: dict[str, dict[str, float]] = {}
    with zipfile.ZipFile(path) as z:
        for t, cols in columns.items():
            names = [n for n in z.namelist() if n.endswith(".csv") and f"_{t}_" in Path(n).name]
            if len(names) != 1:
                raise ValueError(f"{path.name}: expected one CSV for table {t}, found {names}")
            with z.open(names[0]) as f:
                rows = csv.reader(io.TextIOWrapper(f, encoding="utf-8-sig"))
                header = next(rows)
                missing = [c for c in cols if c not in header]
                if missing:
                    raise ValueError(f"{path.name} {t}: no columns {missing}")
                idx = [(f"{t}:{c}", header.index(c)) for c in cols]
                for row in rows:
                    rec = out.setdefault(row[0], {})
                    for k, j in idx:
                        x = num(row[j])
                        if x is not None:
                            rec[k] = x
    return out
