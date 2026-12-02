"""ABS ASGS 2021 allocation files: which SA2s make up each GCCSA, SUA and state, and the frozen M1 city list.

See docs/AU_SOURCES.md "abs_m1_city_set" and docs/DATA_CONTRACTS.md "AU M1". The city list is frozen here (and in the
contract) against ERP at 30 June 2025 (Regional population 2024-25), so a later ERP revision cannot silently add or
drop a city: the builder checks every listed SUA still has ERP >= 30,000 in its vintage and warns otherwise.
"""

from __future__ import annotations

from ..core.source import Source, SourceInfo
from ._abs_m1_urls import ASGS
from ._abs_util import ABS_LICENCE
from ._resource_util import xlsx_records

FILES = {"sa2": "SA2_2021_AUST.xlsx", "sua": "SUA_2021_AUST.xlsx"}

# The frozen M1 city set (contract "AU M1"): the 8 capital-city GCCSAs + 42 SUAs with ERP >= 30,000 at 30 June 2025
# that are not capital-city SUAs and not mostly inside a capital GCCSA (1010 Central Coast is out).
CITY_SET_VINTAGE = "ERP at 30 June 2025 (ABS Regional population 2024–25, released 31 March 2026)"
CITY_SET_RULE = ("8 capital-city GCCSAs + every other Significant Urban Area with ERP ≥ 30,000 at 30 June 2025 (ABS "
                 "Regional population 2024–25), except SUAs inside a capital (Central Coast); list frozen")
CITY_MIN_ERP = 30_000
CAPITALS = ["1GSYD", "2GMEL", "3GBRI", "4GADE", "5GPER", "6GHOB", "7GDAR", "8ACTE"]
SUAS = ["1001", "1003", "1005", "1006", "1011", "1012", "1021", "1025", "1026", "1027", "1028", "1032", "1035", "1036",
        "2003", "2004", "2008", "2012", "2016", "2018", "2020", "2021", "3003", "3004", "3006", "3007", "3009", "3011",
        "3014", "3015", "3016", "3017", "4002", "4007", "5001", "5003", "5004", "5006", "5007", "6002", "6004", "7001"]
CITY_IDS = CAPITALS + SUAS
PSEUDO_SUFFIXES = ("9499", "9799")  # "No usual address" and "Migratory - Offshore - Shipping" pseudo SA2s


def is_pseudo_sa2(code: str) -> bool:
    return code.endswith(PSEUDO_SUFFIXES) or not code[:1].isdigit() or code[:1] == "9"


class AbsM1CitySet(Source):
    info = SourceInfo(
        id="abs_m1_city_set",
        title="ASGS 2021 allocation files: SA2 to GCCSA, SUA and state",
        publisher="Australian Bureau of Statistics",
        homepage="https://www.abs.gov.au/statistics/standards/australian-statistical-geography-standard-asgs-edition-3",
        license=ABS_LICENCE,
        description="Australian Statistical Geography Standard Edition 3 (2021) allocation files listing, for every "
        "Statistical Area Level 2 (SA2), its Greater Capital City Statistical Area, Significant Urban Area and state. "
        "Cities are whole groups of SA2s: the 8 capital-city GCCSAs and 42 Significant Urban Areas with at least "
        "30,000 residents at 30 June 2025 (the list is fixed at that population vintage).",
        used_for=["Which places are cities", "Each city's member SA2s and state parts", "Member SA2 table: city"],
    )

    def fetch(self, force=False):
        for name in FILES.values():
            self.download(ASGS + name, name, force=force, expect_binary=True)

    def process(self):
        sa2 = {}
        for r in xlsx_records(self.raw_dir / FILES["sa2"], "SA2_CODE_2021"):
            code = r["SA2_CODE_2021"]
            if code:
                sa2[code] = {"name": r["SA2_NAME_2021"], "gccsa": r["GCCSA_CODE_2021"], "gccsa_name": r["GCCSA_NAME_2021"],
                             "ste": r["STATE_CODE_2021"], "sua": None}
        sua_names = {}
        for r in xlsx_records(self.raw_dir / FILES["sua"], "SA2_CODE_2021"):
            code = r["SA2_CODE_2021"]
            if code in sa2:
                sa2[code]["sua"] = r["SUA_CODE_2021"]
                sua_names[r["SUA_CODE_2021"]] = r["SUA_NAME_2021"]
        missing = [s for s in SUAS if s not in sua_names]
        if missing:
            raise ValueError(f"SUA allocation file lacks frozen city SUAs {missing}")
        gccsa_names = {v["gccsa"]: v["gccsa_name"] for v in sa2.values()}
        print(f"    {len(sa2)} SA2s, {len(sua_names)} SUAs, {len(gccsa_names)} GCCSAs")
        return {
            "vintage": "ASGS Edition 3 (2021) allocation files",
            "_files": list(FILES.values()),
            "sa2": {k: [v["gccsa"], v["ste"], v["sua"]] for k, v in sorted(sa2.items())},
            "sua_names": sua_names,
            "gccsa_names": gccsa_names,
        }
