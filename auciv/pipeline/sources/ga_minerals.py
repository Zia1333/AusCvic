"""Geoscience Australia mineral sites for resources.json (AU M3): AIMR 2025 producing mines and Operating Mines 2025.

See docs/AU_SOURCES.md "ga_aimr_2025" and "ga_operating_mines_2025". AIMR gives each producing mine's total identified
resource as a size class ("100-500" t gold): a resource size, not annual production. Operating Mines says whether a
mine is operating, in care and maintenance or developing. Column order differs between AIMR sheets, so columns are
matched by header name.
"""

from __future__ import annotations

import re

from ..core.source import Source, SourceInfo
from ._resource_util import num, xlsx_rows
from .au_energy import GA_LICENCE

AIMR_URL = "https://d28rz98at9flks.cloudfront.net/150676/150676_02_0.XLSX"
AIMR_FILE = "aimr_2025.xlsx"
AOM_URL = "https://d28rz98at9flks.cloudfront.net/150821/150821_01_0.xlsx"
AOM_FILE = "operating_mines_2025.xlsx"
AOM_SHEET = "Australian Operating Mines 2025"

# resources.json type → AIMR sheets (black and brown coal are one type, with different thresholds).
AIMR_SHEETS = {
    "iron": ["Figure 18 Iron Ore"], "coal_mine": ["Figure 9 Black Coal", "Figure 10 Brown Coal"],
    "bauxite": ["Figure 8 Bauxite"], "gold": ["Figure 15 Gold"], "copper": ["Figure 12 Copper"],
    "nickel": ["Figure 25 Nickel"], "lead_zinc": ["Figure 19 Lead-zinc"],
    "lithium": ["Fig20Lithium Tantalum & Niobium"], "rare_earths": ["Figure 29 Rare Earth Elements"],
    "uranium": ["Figure 34 Uranium"],
}


def class_bounds(text: str) -> tuple[float, float]:
    """An AIMR range string → (lower, upper) for sorting: '<500' → (0, 500), '100-500', '>5000' → (5000, inf)."""
    t = text.replace(" ", "").replace("–", "-")
    if t.startswith("<"):
        return 0.0, float(t[1:])
    if t.startswith(">"):
        return float(t[1:]), float("inf")
    a, b = t.split("-")
    return float(a), float(b)


def class_ladder(values) -> list[str]:
    """The distinct class strings, ascending."""
    return sorted({v for v in values if v}, key=class_bounds)


def _find(header: dict[str, str], *names: str) -> str | None:
    """Column letter of the first header whose text matches one of `names` (case-insensitive prefix)."""
    for col, h in header.items():
        if any(h.strip().lower().startswith(n.lower()) for n in names):
            return col
    return None


def read_aimr_sheet(rows) -> tuple[list[dict], list[str], str]:
    """(producing-mine rows, the sheet's class ladder over every row, unit) for one AIMR sheet."""
    rows = list(rows)
    hi = next(i for i, r in enumerate(rows) if "ENO" in r.values())
    h = rows[hi]
    c_name, c_state = _find(h, "Entity", "Deposit", "Entityid"), _find(h, "State")
    c_lon, c_lat = _find(h, "Longitude"), _find(h, "Latitude")
    c_status, c_unit, c_range = _find(h, "Current Status", "Operating status"), _find(h, "Unit"), _find(h, "Range")
    c_comm = _find(h, "Commodity")
    if None in (c_name, c_lon, c_lat, c_status, c_range):
        raise ValueError(f"AIMR sheet header not understood: {list(h.values())}")
    data = [r for r in rows[hi + 1:] if r.get("A", "").strip().isdigit()]
    ladder = class_ladder(r.get(c_range, "").strip() for r in data)
    units = {r.get(c_unit, "").strip() for r in data if c_unit and r.get(c_unit)}
    out = []
    for r in data:
        if not r.get(c_status, "").strip().lower().startswith("producing"):
            continue
        out.append({"eno": r["A"].strip(), "name": r.get(c_name, "").strip(), "state": r.get(c_state, "").strip(),
                    "lon": num(r.get(c_lon)), "lat": num(r.get(c_lat)), "class": r.get(c_range, "").strip(),
                    "commodity": r.get(c_comm, "").strip() if c_comm else None})
    return out, ladder, ";".join(sorted({"kt" if u == "Kt" else u for u in units}))


class GaAimr2025(Source):
    info = SourceInfo(
        id="ga_aimr_2025",
        title="Australia's Identified Mineral Resources 2025 (dataset)",
        publisher="Geoscience Australia",
        homepage="https://ecat.ga.gov.au/geonetwork/srv/eng/catalog.search#/metadata/150676",
        license=GA_LICENCE,
        description="Mines and deposits by commodity with their status (2024) and a size class of total identified "
        "resources (economic and subeconomic demonstrated plus inferred). The size class is a resource size, not annual "
        "production, so values are classes and never summed.",
        used_for=["Resources: mines (producing sites and resource size classes)"],
    )

    def fetch(self, force=False):
        self.download(AIMR_URL, AIMR_FILE, force=force, expect_binary=True)

    def process(self):
        out = {}
        for tid, sheets in AIMR_SHEETS.items():
            for sheet in sheets:
                mines, ladder, unit = read_aimr_sheet(xlsx_rows(self.raw_dir / AIMR_FILE, sheet))
                out[sheet] = {"type": tid, "mines": mines, "ladder": ladder, "unit": unit}
                print(f"    {sheet}: {len(mines)} producing, unit {unit}, classes {ladder}")
        return {"vintage": "GA AIMR 2025 (status 2024)", "_files": [AIMR_FILE], "sheets": out}


class GaOperatingMines2025(Source):
    info = SourceInfo(
        id="ga_operating_mines_2025",
        title="Australian Operating Mines Map 2025 (dataset)",
        publisher="Geoscience Australia",
        homepage="https://ecat.ga.gov.au/geonetwork/srv/eng/catalog.search#/metadata/150821",
        license=GA_LICENCE,
        description="Australia's operating, developing and care-and-maintenance mines (27th edition, January 2026) with "
        "location and commodity group. No operator, production or size.",
        used_for=["Resources: which producing mines are operating"],
    )

    def fetch(self, force=False):
        self.download(AOM_URL, AOM_FILE, force=force, expect_binary=True)

    def process(self):
        rows = list(xlsx_rows(self.raw_dir / AOM_FILE, AOM_SHEET))
        hi = next(i for i, r in enumerate(rows) if "Commodity Group" in r.values())
        h = rows[hi]
        col = {v.strip(): k for k, v in h.items()}
        mines = []
        for r in rows[hi + 1:]:
            name = r.get(col["Name"], "").strip()
            if not name:
                continue
            mines.append({"name": name, "state": r.get(col["State"], "").strip(),
                          "lat": num(r.get(col["Latitude"])), "lon": num(r.get(col["Longitude"])),
                          "status": re.sub(r"\s+", " ", r.get(col["Status"], "").strip()),
                          "group": r.get(col["Commodity Group"], "").strip()})
        n = sum(m["status"] == "Operating mine" for m in mines)
        print(f"    {len(mines)} sites, {n} operating")
        return {"vintage": "GA Australian Operating Mines 2025", "_files": [AOM_FILE], "mines": mines}
