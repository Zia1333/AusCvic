"""ABS Census 2021 DataPacks: General Community Profile (place of usual residence) and Working Population Profile
(place of work). See docs/AU_SOURCES.md "abs_census_gcp_2021" and "abs_census_wpp_2021".

The interims keep the persons columns of the tables the M1 builder reads, per geography code.
"""

from __future__ import annotations

from ..core.source import Source, SourceInfo
from ._abs_m1_urls import DATAPACK
from ._abs_util import datapack_tables

CENSUS_LICENCE = ("CC BY 4.0. Based on ABS data: Census of Population and Housing 2021. ABS data used with permission "
                  "from the Australian Bureau of Statistics.")
CENSUS_HOME = "https://www.abs.gov.au/census/find-census-data/datapacks"
GCP_LEVELS = {"gccsa": "GCCSA", "sua": "SUA", "ste": "STE", "aus": "AUS"}
GCP_TABLES = ["G01", "G02", "G04A", "G04B", "G09F", "G09G", "G09H", "G43", "G49A", "G49B", "G54C", "G54D", "G60B", "G62"]
WPP_FILE = "2021_WPP_SA2_for_AUS_short-header.zip"
WPP_TABLES = ["W09A", "W09B"]
WPP_DIVISIONS = ["AgFF", "Min", "Mnf", "EGWWS", "Const", "WST", "RetT", "AcFd", "TPW", "IMT", "FinIns", "RHRE", "ProSTS",
                 "AdSup", "PubAS", "EdTrn", "HC_SA", "ArtsR", "OthSvs"]


def gcp_file(level: str) -> str:
    return f"2021_GCP_{GCP_LEVELS[level]}_for_AUS_short-header.zip"


def keep_column(col: str) -> bool:
    """Persons columns only (the male/female splits are not used)."""
    return not (col.endswith(("_M", "_F")) or col.startswith(("M_", "F_")))


class AbsCensusGcp2021(Source):
    info = SourceInfo(
        id="abs_census_gcp_2021",
        title="Census of Population and Housing 2021, General Community Profile DataPacks",
        publisher="Australian Bureau of Statistics",
        homepage=CENSUS_HOME,
        license=CENSUS_LICENCE,
        description="2021 Census counts by place of usual residence (Census night 10 August 2021) for Greater Capital "
        "City Statistical Areas, Significant Urban Areas, states and Australia: tables G01 (people), G02 (medians), "
        "G04 (age), G09 (country of birth), G43 (labour force), G49B (qualifications), G54 (industry), G60B "
        "(occupation), G62 (travel to work). The ABS randomly adjusts small cells, so parts may not add to totals. "
        "Greater Sydney and Greater Melbourne were in COVID-19 lockdown on Census night.",
        used_for=["Food, Production, Science and Culture (workers by industry)", "City and state economy panels",
                  "City View Citizens"],
    )

    def fetch(self, force=False):
        for level in GCP_LEVELS:
            self.download(DATAPACK + gcp_file(level), gcp_file(level), force=force, expect_binary=True)

    def process(self):
        out = {}
        for level in GCP_LEVELS:
            data = datapack_tables(self.raw_dir / gcp_file(level), GCP_TABLES)
            out[level] = {code: {k: v for k, v in rec.items() if keep_column(k)} for code, rec in data.items()}
            print(f"    {level}: {len(out[level])} areas, {len(next(iter(out[level].values())))} columns")
        return {"vintage": "Census 2021 (GCP DataPacks, short header)",
                "_files": [gcp_file(level) for level in GCP_LEVELS], **out}


class AbsCensusWpp2021(Source):
    info = SourceInfo(
        id="abs_census_wpp_2021",
        title="Census of Population and Housing 2021, Working Population Profile DataPack (SA2)",
        publisher="Australian Bureau of Statistics",
        homepage=CENSUS_HOME,
        license=CENSUS_LICENCE,
        description="2021 Census employed persons by industry of employment (ANZSIC divisions), counted at their place "
        "of work, for every SA2 (table W09). Used only to share each state's output among its places of work for the "
        "≈ city GDP estimate.",
        used_for=["≈ City GDP (Gold)"],
    )

    def fetch(self, force=False):
        self.download(DATAPACK + WPP_FILE, WPP_FILE, force=force, expect_binary=True)

    def process(self):
        data = datapack_tables(self.raw_dir / WPP_FILE, WPP_TABLES)
        cols = [f"{d}_Tot_P" for d in WPP_DIVISIONS]
        sa2 = {}
        for code, rec in data.items():
            missing = [c for c in cols if c not in rec]
            if missing:
                raise ValueError(f"W09 row {code} lacks {missing}")
            total = rec.get("Tot_P", rec.get("W09B:Tot_P"))
            if total is None:
                raise ValueError(f"W09 row {code} lacks Tot_P")
            sa2[code] = [int(rec[c]) for c in cols] + [int(total)]
        print(f"    {len(sa2)} place-of-work SA2 rows")
        return {"vintage": "Census 2021 (WPP DataPack, SA2, table W09)", "_files": [WPP_FILE],
                "divisions": WPP_DIVISIONS, "sa2": sa2}
