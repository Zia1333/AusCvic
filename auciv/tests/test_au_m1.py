"""AU M1 (docs/DATA_CONTRACTS.md "AU M1"): the city GDP estimate adds back to GSP, Census record arithmetic, RAID
parsing, ABS period helpers, and check_au_m1 on the committed AU data (incl. a broken GSP reconciliation)."""

import copy
import json
from datetime import date
import unittest
from pathlib import Path

from pipeline import check as K
from pipeline.build import au_census, au_m1
from pipeline.build.yields import AU_INDUSTRIES
from pipeline.sources import rdh_rent_affordability as RDH
from pipeline.sources.abs_economy import financial_year, quarter
from pipeline.sources.abs_m1_city_set import CITY_IDS, is_pseudo_sa2

WEB = Path(__file__).resolve().parents[1] / "web" / "data"


def state(gva, dwellings, gsp):
    return {"gva": gva, "dwellings": dwellings, "gsp": gsp}


class GdpSharesTest(unittest.TestCase):
    def setUp(self):
        keys = list(AU_INDUSTRIES)
        gva = {k: 10.0 for k in keys}
        gva["mining"] = 50.0  # no located mining jobs below: shared by all jobs instead
        self.acc = {"states": {"NSW": state(gva, 30.0, 300.0), "ACT": state({k: 1.0 for k in keys}, 2.0, 25.0)}}
        jobs = lambda n, mining=0: [n] + [mining] + [n] * 17 + [19 * n + mining]  # noqa: E731
        self.wpp = {"sa2": {"101000001": jobs(5), "101000002": jobs(15), "801000001": jobs(3)}}
        self.alloc = {"101000001": ["1GSYD", "1", "1031"], "101000002": ["1RNSW", "1", "1000"],
                      "101009499": ["19499", "1", "1999"], "801000001": ["8ACTE", "8", "8001"]}
        self.wpp["sa2"]["101009499"] = jobs(100)
        self.erp = {"101000001": {"2025": 100}, "101000002": {"2025": 300}, "801000001": {"2025": 50}}

    def test_parts_add_back_to_gsp(self):
        out = au_m1.gdp_shares(self.acc, self.wpp, self.erp, self.alloc)
        self.assertAlmostEqual(sum(out["NSW"].values()), 300.0, places=6)
        self.assertAlmostEqual(sum(out["ACT"].values()), 25.0, places=6)
        self.assertNotIn("101009499", out["NSW"])  # pseudo place-of-work rows are left out
        # SA2 2 has 3× the jobs and 3× the residents of SA2 1, so 3× the output
        self.assertAlmostEqual(out["NSW"]["101000002"], 3 * out["NSW"]["101000001"], places=6)

    def test_pseudo(self):
        self.assertTrue(is_pseudo_sa2("199999499"))  # No usual address (NSW)
        self.assertTrue(is_pseudo_sa2("299999799"))  # Migratory - Offshore - Shipping (Vic.)
        self.assertFalse(is_pseudo_sa2("101021007"))


def census_record():
    r = {"Tot_P_P": 1000, "lfs_Emplyed_wrked_full_time_P": 300, "lfs_Emplyed_wrked_part_time_P": 150,
         "lfs_Employed_away_from_work_P": 50, "lfs_Tot_LF_P": 530, "lfs_Unmplyed_lookng_for_wrk_P": 30,
         "Median_tot_hhd_inc_weekly": 2000, "Median_rent_weekly": 450, "Median_mortgage_repay_monthly": 2400,
         "Median_age_persons": 37}
    for c in au_census.G54.values():
        r[c] = 10
    for _, _, _, cols in sum(au_census.GROUPS.values(), []):
        for c in cols:
            r.setdefault(c, 1)
    r.update({f"G49B:P_Tot_{b}": 20 for b in au_census.AGE_BANDS_25})
    r.update({f"P_Lev_Edu_{k}_{b}": 0 for k in ("IDes", "NS") for b in au_census.AGE_BANDS_25})
    r.update({c: 30 for c in au_census.PERSONS_25})
    r.update({"P_Australia_Tot": 600, "P_COB_NS_Tot": 100, "P_Tot_Occu_ID_NS": 0, "Did_not_go_to_work_P": 0,
              "Method_travel_to_work_ns_P": 0, "Birthplace_Australia_P": 600, "Birthplace_Elsewhere_P": 300})
    r.update({f"P_{c}_Tot": 0 for c in au_census.G09_OTHER})
    r["P_Elsewhere_Tot"] = 300 - len(au_census.MESC)
    return r


class CensusTest(unittest.TestCase):
    def test_economy(self):
        e = au_census.economy(census_record())
        self.assertEqual(e["employed"], 500)
        self.assertEqual(e["unemployment"], round(30 / 530, 4))
        self.assertEqual((e["median_income"], e["median_rent"], e["median_mortgage"]), (104000, 1950, 2400))
        self.assertEqual(e["yields"], {"food": 10, "production": 30, "science": 20, "culture": 10})
        self.assertEqual(list(e["jobs"]), list(AU_INDUSTRIES))

    def test_education_and_nativity(self):
        rec = census_record()
        ed = au_census.counts(rec, "education")
        self.assertEqual(ed["no_qualification"], 7 * 30 - 7 * 20)  # persons 25+ − everyone in G49B's 25+ bands
        nv = au_census.counts(rec, "nativity")
        self.assertEqual(nv["english_speaking"], len(au_census.MESC))
        self.assertEqual(nv["other_overseas"], 900 - 600 - len(au_census.MESC))
        row = au_census.citizen_row(rec, "nativity")
        self.assertEqual(row["total"], 900)
        self.assertAlmostEqual(row["foreign_born"], 300 / 900, places=4)

    def test_rows_and_guards(self):
        rec = census_record()
        wf = au_census.citizen_row(rec, "workforce")
        self.assertEqual(sum(wf["figures"].values()), 20)
        self.assertEqual(wf["base"], 500)  # G43 employed minus occupation not stated
        # the synthetic workforce counts (8) are nowhere near the employed base (500): the build refuses the row
        with self.assertRaises(ValueError):
            au_census.citizens(rec, None, "test")
        rec["P_Australia_Tot"] = 700  # nativity now disagrees with the G01 birthplace split too
        with self.assertRaises(ValueError):
            au_census.verify(rec, {**{k: None for k in au_census.GROUPS},
                                   "nativity": au_census.citizen_row(rec, "nativity")}, "test")


class DatapackTest(unittest.TestCase):
    def test_shared_column_names_are_scoped_by_table(self):
        """P_Tot_Tot is in G09H (all persons) and G60B (employed): neither may overwrite the other."""
        import tempfile
        import zipfile
        from pipeline.sources._abs_util import datapack_tables

        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "pack.zip"
            with zipfile.ZipFile(p, "w") as z:
                z.writestr("x/2021Census_G09H_AUST_SUA.csv", "SUA_CODE_2021,P_Tot_Tot,P_COB_NS_Tot\n2008,1000,50\n")
                z.writestr("x/2021Census_G60B_AUST_SUA.csv", "SUA_CODE_2021,P_Tot_Tot,P_Tot_Managers\n2008,400,60\n")
            rec = datapack_tables(p, ["G09H", "G60B"])["2008"]
        self.assertEqual(rec["G09H:P_Tot_Tot"], 1000)
        self.assertEqual(rec["G60B:P_Tot_Tot"], 400)
        self.assertNotIn("P_Tot_Tot", rec)  # an unscoped read of a shared name fails loudly
        self.assertEqual((rec["P_COB_NS_Tot"], rec["P_Tot_Managers"]), (50, 60))


class SmallParsersTest(unittest.TestCase):
    def test_rdh(self):
        lines = ['"note"', "GEOGRAPHY_LEVEL,GEOGRAPHY_CODE_2021,Affordability_Indicator,Affordability_Indicator_Category,Total",
                 f"SA2 2021,101021007,{RDH.RAID},{RDH.OVER},40", f"SA2 2021,101021007,{RDH.RAID},{RDH.RENTING},100",
                 f"SA2 2021,101021007,MAID x,{RDH.OVER},999", f"AUS 2021,AUS,{RDH.RAID},{RDH.OVER},5",
                 f"AUS 2021,AUS,{RDH.RAID},{RDH.RENTING},10"]
        out = RDH.parse(lines)
        self.assertEqual(out["sa2"], {"101021007": [40, 100]})
        self.assertEqual(au_m1.raid(out, "aus", ["AUS"]), 0.5)
        self.assertIsNone(au_m1.raid(out, "sa2", ["999999999"]))

    def test_periods(self):
        self.assertEqual(financial_year(date(2026, 6, 1)), "2025-26")
        self.assertEqual(quarter(date(2026, 9, 1)), "2026-Q3")


@unittest.skipUnless((WEB / "cities.json").exists() and json.loads((WEB / "cities.json").read_text()),
                     "no AU M1 build in web/data")
class CheckAuM1Test(unittest.TestCase):
    def setUp(self):
        self.docs = {n: json.loads((WEB / n).read_text()) for n in ("cities.json", "states.json", "nation.json")}

    def run_check(self, docs):
        r = K.Report(quiet=True)
        K.check_au_m1(r, docs)
        return [m for lvl, m in r.lines if lvl == "FAIL"]

    def test_committed_build_passes(self):
        self.assertEqual(self.run_check(self.docs), [])
        self.assertEqual(sorted(c["id"] for c in self.docs["cities.json"]), sorted(CITY_IDS))

    def test_broken_reconciliation_fails(self):
        docs = copy.deepcopy(self.docs)
        docs["states.json"][0]["gdp_outside_cities"] += 50_000_000
        self.assertTrue(any("GSP reconciliation" in m for m in self.run_check(docs)))

    def test_sua_home_value_fails(self):
        docs = copy.deepcopy(self.docs)
        sua = next(c for c in docs["cities.json"] if c["kind"] == "sua")
        sua["home_value"] = 500000
        self.assertTrue(any("home_value must be null" in m for m in self.run_check(docs)))


if __name__ == "__main__":
    unittest.main()
