"""ABS Census 2021 DataPacks: General Community Profile (place of usual residence) and Working Population Profile
(place of work). See docs/AU_SOURCES.md "abs_census_gcp_2021" and "abs_census_wpp_2021".

The interims keep the persons columns of the tables the M1 builder reads, per geography code.
"""

from __future__ import annotations

from ..core.source import Source, SourceInfo
from ._anzsic import CODES as SUB_CODES, W09_COLUMN
from ._abs_m1_urls import DATAPACK
from ._abs_util import datapack_columns, datapack_tables

CENSUS_LICENCE = ("CC BY 4.0. © Commonwealth of Australia. Based on ABS data: Census of Population and Housing 2021. ABS data used with "
                  "permission from the Australian Bureau of Statistics.")
CENSUS_HOME = "https://www.abs.gov.au/census/find-census-data/datapacks"
GCP_LEVELS = {"gccsa": "GCCSA", "sua": "SUA", "ste": "STE", "aus": "AUS"}
SA2_LEVEL = "SA2"  # M2: the SA2 pack (42 MB), read for M2_COLUMNS only
AGE_BANDS = ["0_14", "15_24", "25_34", "35_44", "45_54", "55_64", "65_74", "75_84", "85_over"]
# The SA2 lens inputs (docs/AU_SOURCES.md "abs_census_gcp_2021, SA2 pack"; DATA_CONTRACTS.md "AU M2"), read from the
# SA2 and AUS packs as "<table>:<column>".
M2_COLUMNS = {
    "G01": ["Tot_P_P", "Birthplace_Australia_P", "Birthplace_Elsewhere_P", "Age_25_34_yr_P", "Age_35_44_yr_P",
            "Age_45_54_yr_P", "Age_55_64_yr_P", "Age_65_74_yr_P", "Age_75_84_yr_P", "Age_85ov_P"],
    "G02": ["Median_age_persons", "Median_tot_hhd_inc_weekly", "Median_rent_weekly"],
    "G14": ["Christianity_Catholic_P", "Christianity_Anglican_P", "Christianity_Uniting_Church_P",
            "Christianity_Eastrn_Orthdox_P", "Christianity_Orintal_Orthdx_P", "Christianity_Asyrin_Apstlic_P",
            "Christianity_Tot_P", "Islam_P", "Buddhism_P", "Hinduism_P", "Judaism_P", "Othr_Rel_Sikhism_P",
            "Othr_Rel_Aust_Abor_Trad_Rel_P", "Othr_Reln_Other_reln_groups_P", "SB_OSB_NRA_Tot_P",
            "Religious_affiliation_ns_P", "Tot_P"],
    "G20A": [f"P_1m_cond_Tot_{a}" for a in AGE_BANDS] + [f"P_cond_NS_{a}" for a in AGE_BANDS],
    "G20B": [f"P_Tot_{a}" for a in AGE_BANDS],
    "G22": ["P_Prev_ADF_Ncs_Tot", "P_Tot_Tot", "P_NS_Tot"],
    "G37": ["O_OR_Total", "O_MTG_Total", "Total_Total", "Ten_type_NS_Total"],
    "G49A": ["P_PGrad_Deg_15_24"],
    "G49B": ["P_BachDeg_Total", "P_BachDeg_15_24", "P_GradDip_and_GradCert_Total", "P_GradDip_and_GradCert_15_24",
             "P_PGrad_Deg_Total", "P_Lev_Edu_IDes_Total", "P_Lev_Edu_IDes_15_24", "P_Lev_Edu_NS_Total",
             "P_Lev_Edu_NS_15_24"],
    "G62": ["One_method_Train_P", "One_method_Bus_P", "One_method_Ferry_P", "One_met_Tram_or_lt_rail_P",
            "Two_methods_Train_Tot_P", "Two_methods_Bus_Tot_P", "Three_meth_Tr_2_oth_meth_P",
            "Three_met_Bs_2_ot_met_ex_tr_P", "Tot_P", "Worked_home_P", "Did_not_go_to_work_P",
            "Method_travel_to_work_ns_P"],
}
GCP_TABLES = ["G01", "G02", "G04A", "G04B", "G09F", "G09G", "G09H", "G43", "G49A", "G49B", "G54C", "G54D", "G60B", "G62"]
WPP_FILE = "2021_WPP_SA2_for_AUS_short-header.zip"
WPP_TABLES = ["W09A", "W09B"]
WPP_DIVISIONS = ["AgFF", "Min", "Mnf", "EGWWS", "Const", "WST", "RetT", "AcFd", "TPW", "IMT", "FinIns", "RHRE", "ProSTS",
                 "AdSup", "PubAS", "EdTrn", "HC_SA", "ArtsR", "OthSvs"]


def gcp_file(level: str) -> str:
    return f"2021_GCP_{GCP_LEVELS.get(level, level.upper())}_for_AUS_short-header.zip"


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
        "Greater Sydney and Greater Melbourne were in COVID-19 lockdown on Census night. The SA2 pack feeds the "
        "small-area lenses: G01 (birthplace, age), G02 (median age, household income, rent), G14 (religion), G20 "
        "(long-term health conditions by age), G22 (ADF service), G37 (tenure), G49 (degrees) and G62 (travel to work).",
        used_for=["Food, Production, Science and Culture (workers by industry)", "City and state economy panels",
                  "City View Citizens", "Lenses: Median age, Born overseas, Veterans, Income, Median weekly rent, "
                  "Degrees, Public transport, Homeowners, Long-term conditions, Religion, Largest religion",
                  "Member SA2 table: income",
                  "People: official Census values for cities, states and Australia (median age, veterans, degrees, "
                  "religion, long-term conditions, public transport; the census blocks)"],
    )

    def fetch(self, force=False):
        for level in [*GCP_LEVELS, "sa2"]:
            self.download(DATAPACK + gcp_file(level), gcp_file(level), force=force, expect_binary=True)

    def process(self):
        out = {}
        for level in GCP_LEVELS:
            data = datapack_tables(self.raw_dir / gcp_file(level), GCP_TABLES)
            out[level] = {code: {k: v for k, v in rec.items() if keep_column(k)} for code, rec in data.items()}
            print(f"    {level}: {len(out[level])} areas, {len(next(iter(out[level].values())))} columns")
        out["sa2"] = datapack_columns(self.raw_dir / gcp_file("sa2"), M2_COLUMNS)
        out["aus_m2"] = datapack_columns(self.raw_dir / gcp_file("aus"), M2_COLUMNS)
        for level in ("gccsa", "sua", "ste"):  # AU M4 `census` blocks: the lens columns for cities and states
            out[f"{level}_m2"] = datapack_columns(self.raw_dir / gcp_file(level), M2_COLUMNS)
        print(f"    sa2: {len(out['sa2'])} areas × {sum(map(len, M2_COLUMNS.values()))} lens columns; aus_m2: "
              f"{len(out['aus_m2'])} row")
        return {"vintage": "Census 2021 (GCP DataPacks, short header)",
                "_files": [gcp_file(level) for level in [*GCP_LEVELS, "sa2"]], **out}


class AbsCensusWpp2021(Source):
    info = SourceInfo(
        id="abs_census_wpp_2021",
        title="Census of Population and Housing 2021, Working Population Profile DataPack (SA2)",
        publisher="Australian Bureau of Statistics",
        homepage=CENSUS_HOME,
        license=CENSUS_LICENCE,
        description="2021 Census employed persons by industry of employment (ANZSIC divisions and their 86 "
        "subdivisions), counted at their place of work, for every SA2 (table W09). Shares each state's output among "
        "its places of work for the ≈ city GDP estimate, and gives each city's jobs by industry where the work is "
        "done for the districts.",
        used_for=["Districts: jobs by place of work, ANZSIC divisions and subdivisions, location quotients",
                  "Economy: ≈ GDP by industry (shares of each state's output)", "≈ City GDP (Gold)"],
    )

    def fetch(self, force=False):
        self.download(DATAPACK + WPP_FILE, WPP_FILE, force=force, expect_binary=True)

    def process(self):
        data = datapack_tables(self.raw_dir / WPP_FILE, WPP_TABLES)
        cols = [f"{d}_Tot_P" for d in WPP_DIVISIONS]
        sa2, sub = {}, {}
        for code, rec in data.items():
            missing = [c for c in cols if c not in rec]
            if missing:
                raise ValueError(f"W09 row {code} lacks {missing}")
            total = rec.get("Tot_P", rec.get("W09B:Tot_P"))
            if total is None:
                raise ValueError(f"W09 row {code} lacks Tot_P")
            sa2[code] = [int(rec[c]) for c in cols] + [int(total)]
            sub_missing = [c for c in W09_COLUMN.values() if c not in rec]
            if sub_missing:
                raise ValueError(f"W09 row {code} lacks subdivision columns {sub_missing[:3]}")
            sub[code] = [int(rec[W09_COLUMN[k]]) for k in SUB_CODES]
        print(f"    {len(sa2)} place-of-work SA2 rows, {len(SUB_CODES)} subdivisions")
        return {"vintage": "Census 2021 (WPP DataPack, SA2, table W09)", "_files": [WPP_FILE],
                "divisions": WPP_DIVISIONS, "sa2": sa2, "subdivisions": SUB_CODES, "sub_sa2": sub}
