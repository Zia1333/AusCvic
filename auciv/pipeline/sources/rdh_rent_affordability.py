"""Regional Data Hub: Census 2021 Rent Affordability Indicator (RAID) by SA2, state and Australia.

See docs/AU_SOURCES.md "rdh_rent_affordability". Rent burden = renting households paying more than 30% of household
income on rent ÷ all renting households (the QuickStats base).
"""

from __future__ import annotations

import csv

from ..core.source import Source, SourceInfo
from ._abs_m1_urls import RDH_RAID

FILE = "2021_MAID_RAID_x_HIED.csv"
RAID = "RAID Rent Affordability Indicator"
OVER = "Households where rent payments are more than 30% of household income"
RENTING = "Total renting households"
LEVELS = {"SA2 2021": "sa2", "STATE 2021": "ste", "AUS 2021": "aus"}


def parse(lines) -> dict:
    """{level: {code: [over 30%, renting]}} from the CSV lines (line 1 is a note, the header is line 2)."""
    it = iter(lines)
    next(it)
    out: dict = {v: {} for v in LEVELS.values()}
    for r in csv.DictReader(it):
        level = LEVELS.get(r["GEOGRAPHY_LEVEL"])
        if not level or r["Affordability_Indicator"] != RAID:
            continue
        cat = r["Affordability_Indicator_Category"]
        if cat in (OVER, RENTING):
            pair = out[level].setdefault(r["GEOGRAPHY_CODE_2021"], [None, None])
            pair[0 if cat == OVER else 1] = int(float(r["Total"]))
    return out


class RdhRentAffordability(Source):
    info = SourceInfo(
        id="rdh_rent_affordability",
        title="Census 2021 Mortgage and Rent Affordability Indicators for LGAs and SA2s",
        publisher="Regional Data Hub, Department of Infrastructure, Transport, Regional Development, Communications, "
                  "Sport and the Arts (ABS Census 2021 data)",
        homepage="https://catalogue.data.infrastructure.gov.au/dataset/rdh-census-housing-affordability-data-for-lgas-and-sa2s-mortgage-and-rent-affordability-indicators",
        # The catalogue (CKAN licence id "cc-by") gives no version; checked 2 Dec 2026.
        license="Creative Commons Attribution. © Commonwealth of Australia. Based on ABS Census 2021 data, via the Regional Data Hub. The "
        "catalogue gives no licence version (licence id cc-by); the department's own website licence is Creative "
        "Commons Attribution 4.0 International.",
        description="ABS Rent Affordability Indicator (RAID) from Census 2021: renting households paying more than 30% "
        "of household income on rent, and all renting households, by SA2, state and Australia (TableBuilder counts, "
        "randomly adjusted by the ABS). Cities sum their SA2s. The threshold is more than 30% of income, and "
        "household income is partly imputed.",
        used_for=["Rent burden (cities, states, Australia)"],
    )

    def fetch(self, force=False):
        self.download(RDH_RAID, FILE, force=force)

    def process(self):
        with open(self.raw_dir / FILE, encoding="utf-8-sig", newline="") as f:
            out = parse(f)
        bad = [k for lv in out.values() for k, v in lv.items() if None in v]
        if bad:
            raise ValueError(f"RAID rows missing a category: {bad[:5]}")
        a = out["aus"]["AUS"]
        print(f"    {len(out['sa2'])} SA2s; Australia {a[0]:,} of {a[1]:,} renting households over 30%")
        return {"vintage": "Census 2021 (RAID, Regional Data Hub extract updated 13 Oct 2023)", "_files": [FILE], **out}
