"""ABS Regional population 2024-25 (cat. 3218.0): Estimated Resident Population at 30 June, ASGS 2021 boundaries.

See docs/AU_SOURCES.md "abs_erp_regional". Keeps 2021..2025 for SA2s, GCCSAs, SUAs, states and Australia.
"""

from __future__ import annotations

from ..core.source import Source, SourceInfo
from ._abs_m1_urls import ERP
from ._abs_util import ABS_LICENCE, erp_table

DS3, DS4 = "32180DS0003_2001-25.xlsx", "32180DS0004_2001-25.xlsx"
YEARS = range(2021, 2026)


class AbsErpRegional(Source):
    info = SourceInfo(
        id="abs_erp_regional",
        title="Regional population, 2024–25 (Estimated Resident Population)",
        publisher="Australian Bureau of Statistics",
        homepage="https://www.abs.gov.au/statistics/people/population/regional-population/2024-25",
        license=ABS_LICENCE,
        description="Estimated Resident Population at 30 June 2001–2025 for SA2s, Greater Capital City Statistical "
        "Areas, Significant Urban Areas and states (cat. 3218.0, released 31 March 2026; 2022–2024 revised, 2025 "
        "preliminary), all on ASGS 2021 boundaries, so growth since 2021 is like for like. ERP adds net Census "
        "undercount and residents temporarily overseas, so it is a few per cent above the Census count.",
        used_for=["Population and growth (cities, states, Australia)", "City-set threshold (30,000)",
                  "Lenses: Population (density) and hex residents", "Member SA2 table: people",
                  "Sharing out the value of home ownership (GDP estimate)"],
    )

    def fetch(self, force=False):
        for f in (DS3, DS4):
            self.download(ERP + f, f, force=force, expect_binary=True)

    def process(self):
        p3, p4 = self.raw_dir / DS3, self.raw_dir / DS4
        sa2 = erp_table(p3, "Table 1", "SA2 code", YEARS)
        gccsa = erp_table(p3, "Table 4", "GCCSA code", YEARS)
        ste_rows = erp_table(p3, "Table 5", "S/T code", YEARS)
        sua = erp_table(p4, "Table 2", "SUA code", YEARS)
        aus = ste_rows.pop("Total Australia")
        print(f"    {len(sa2)} SA2s, {len(gccsa)} GCCSA rows, {len(sua)} SUAs, {len(ste_rows)} states; "
              f"Australia 2025 = {aus[2025]:,}")
        return {
            "vintage": "Regional population 2024–25 (ERP 30 June 2021–2025; 2025 preliminary)",
            "_files": [DS3, DS4],
            "years": list(YEARS),
            "sa2": sa2, "gccsa": gccsa, "sua": sua, "ste": ste_rows, "aus": aus,
        }
