"""AU M3 parsing, placement and apportionment logic (resources, wonders, districts, GDP by industry).

Synthetic inputs only, except the last class, which runs the AU M3 contract checks on the committed web/data files.
"""

import csv
import io
import json
import unittest
import zipfile
from pathlib import Path

from pipeline import check as K
from pipeline.build import au_districts, au_m1, au_resources, au_wonders
from pipeline.sources import _anzsic, au_energy, au_m3_other, ga_minerals

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "web" / "data"


class AnzsicTest(unittest.TestCase):
    def test_table(self):
        self.assertEqual(len(_anzsic.CODES), 86)
        self.assertEqual(_anzsic.DIVISION["06"], "mining")
        self.assertEqual(_anzsic.W09_COLUMN["70"], "ProSTS_CSD_RS_P")
        self.assertEqual(set(_anzsic.DIVISION.values()), set(au_m1.AU_INDUSTRIES))

    def test_published_labels(self):
        self.assertTrue(_anzsic.same_subdivision("06", "Mining - Coal Mining"))
        self.assertTrue(_anzsic.same_subdivision("05", "Agriculture - Agriculture, Forestry and Fishing Su"))
        self.assertFalse(_anzsic.same_subdivision("07", "Mining - Coal Mining"))


class MineralTest(unittest.TestCase):
    def test_classes(self):
        self.assertEqual(ga_minerals.class_bounds("<500"), (0.0, 500.0))
        self.assertEqual(ga_minerals.class_bounds("100-500"), (100.0, 500.0))
        self.assertEqual(ga_minerals.class_bounds(">5000")[0], 5000.0)
        self.assertEqual(ga_minerals.class_ladder([">5000", "<500", "100-500", "<500", ""]), ["<500", "100-500", ">5000"])
        self.assertEqual(au_resources.class_text("1000-5000", "Mt"), "1,000–5,000 Mt (resource class)")
        self.assertEqual(au_resources.class_text("<0.5", "Mt"), "under 0.5 Mt (resource class)")

    def test_aimr_sheet_columns_by_name(self):
        rows = [{"A": "Figure 34"}, {"A": "ENO", "B": "Entity ID", "C": "State", "D": "Latitude", "E": "Longitude",
                                     "F": "Current Status", "G": "Commodity", "H": "Unit", "I": "Range"},
                {"A": "1", "B": "Big", "C": "SA", "D": "-30.4", "E": "136.9", "F": "Producing mine", "G": "U", "H": "kt",
                 "I": ">1000"},
                {"A": "2", "B": "Small", "C": "SA", "D": "-31", "E": "139", "F": "Deposit", "G": "U", "H": "kt", "I": "<1"}]
        mines, ladder, unit = ga_minerals.read_aimr_sheet(rows)
        self.assertEqual([m["name"] for m in mines], ["Big"])
        self.assertEqual((mines[0]["lat"], mines[0]["lon"]), (-30.4, 136.9))  # latitude before longitude here
        self.assertEqual(ladder, ["<1", ">1000"])
        self.assertEqual(unit, "kt")


def mms_zip(rows: list[list[str]]) -> bytes:
    buf = io.StringIO()
    csv.writer(buf).writerows(rows)
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as z:
        z.writestr("PUBLIC_ARCHIVE#X.CSV", buf.getvalue())
    return out.getvalue()


class EnergyTest(unittest.TestCase):
    def test_read_mms(self):
        data = mms_zip([["C", "x"], ["I", "P", "T", "1", "DUID", "END_DATE"], ["D", "P", "T", "1", "LD01", "2023/05/01"],
                        ["C", "END"]])
        self.assertEqual(au_energy.read_mms(data), [{"DUID": "LD01", "END_DATE": "2023/05/01"}])

    def test_nem_units(self):
        gas = {"dispatch": "GENERATOR", "sources": ["Natural Gas (Pipeline)"], "region": "SA1",
               "station_name": "TORRENS ISLAND POWER STATION"}
        units = {
            "TORRA1": {**gas, "station": "TORRIS", "current": False, "registered_mw": 120},
            "TORRB1": {**gas, "station": "TORRIS", "current": True, "registered_mw": 200},
            "TORNL1": {**gas, "station": "TORRIS", "current": True, "registered_mw": 9},
        }
        self.assertEqual(au_resources.nem_units(units, ("TORRIS",), r"^TORRA\d$", ("gas",)), (0.0, [], 1))
        self.assertEqual(au_resources.nem_units(units, ("TORRIS",), None, ("gas",)), (200.0, ["TORRB1"], 2))  # no NL

    def test_nem_match_sums_every_station_of_the_name(self):
        hydro = {"dispatch": "GENERATOR", "sources": ["Hydro"], "region": "TAS1", "current": True}
        units = {"POAT110": {**hydro, "station": "PTINA110", "station_name": "Poatina Power Station", "registered_mw": 100},
                 "POAT220": {**hydro, "station": "PTINA220", "station_name": "Poatina Power Station", "registered_mw": 200},
                 "TNPS1": {**hydro, "station": "TARONGN", "station_name": "Tarong North Power Station", "region": "QLD1"},
                 "TARONG#1": {**hydro, "station": "TARONG", "station_name": "TARONG POWER STATION", "region": "QLD1"}}
        st = au_resources.nem_match(units, "Poatina", "TAS")
        self.assertEqual(st, ("PTINA110", "PTINA220"))
        self.assertEqual(au_resources.nem_units(units, st, None, ("hydro",))[0], 300.0)  # B3: 100 + 200 MW
        self.assertEqual(au_resources.nem_match(units, "Tarong", "QLD"), ("TARONG",))  # not Tarong North too

    def test_non_scheduled_units_never_counted(self):
        coal = {"dispatch": "GENERATOR", "sources": ["Black coal"], "region": "NSW1", "current": True,
                "station": "ERARING", "station_name": "ERARING POWER STATION"}
        units = {"ER01": {**coal, "schedule": "SCHEDULED", "registered_mw": 720},
                 "ERGT01": {**coal, "schedule": "NON-SCHEDULED", "registered_mw": 42}}  # AEMO tags it black coal
        self.assertEqual(au_resources.nem_units(units, ("ERARING",), None, ("coal",))[:2], (720.0, ["ER01"]))

    def test_years_and_mine_names(self):
        self.assertEqual(au_resources._year({"attribute_source_date": 1769731200000}), 2026)  # epoch milliseconds
        self.assertIsNone(au_resources._year({"attribute_source_date": None}))
        self.assertEqual(au_resources.name_variants("Newlands, Suttor, Eastern (RCM), Newlands OC")[1], "newlands")

    def test_scores_are_positive(self):
        items = [{"type": "lng", "value": 10}, {"type": "lng", "value": None}, {"type": "iron", "value": None,
                                                                              "_score": 0.2}]
        au_resources.score(items, {"lng": "capacity", "iron": "resource_class"})
        self.assertEqual([it["score"] for it in items], [1.0, 0.5, 0.2])


class JiaTest(unittest.TestCase):
    def test_table31(self):
        letters = [f"C{i}" for i in range(174)]
        names = {"A": ""}
        measures = {"A": "SA4", "B": "SA4 NAME"}
        labels = [f"X - {_anzsic.TITLE[c]}" for c in _anzsic.CODES] + ["Total"]
        for i, lab in enumerate(labels * 2):
            names[letters[i]] = lab
            measures[letters[i]] = "Number of jobs ('000)" if i < 87 else "Median employee income per job ($)"
        aus = {"A": "Australia", letters[0]: "1.5", letters[86]: "100", letters[87]: "40000", letters[173]: "33470"}
        sa4 = {"A": "101", letters[1]: "np", letters[173]: "50000"}
        t = au_m3_other.read_table31([{"A": "title"}, names, measures, aus, sa4, {"A": "Footnotes"}])
        self.assertEqual(t["jobs"]["AUS"]["01"], 1500)
        self.assertEqual(t["median"]["AUS"]["total"], 33470)
        self.assertNotIn("02", t["jobs"]["101"])  # np


class WonderGeometryTest(unittest.TestCase):
    def test_centroid_and_interior(self):
        square = [[(0, 0), (10, 0), (10, 10), (0, 10)]]
        self.assertEqual(au_wonders.point_of([square])[:3], (5.0, 5.0, "centroid"))
        # a U shape: its centroid falls in the notch, so an interior point is used instead
        u = [[(0, 0), (30, 0), (30, 30), (20, 30), (20, 10), (10, 10), (10, 30), (0, 30)]]
        x, y, basis, _ = au_wonders.point_of([u])
        self.assertEqual(basis, "interior")
        self.assertTrue(au_wonders.inside(u, x, y))

    def test_criteria_order(self):
        self.assertEqual(au_wonders.criteria({"natural": "vii,viii", "cultural": "v,vi"}), ["v", "vi", "vii", "viii"])


class EconomyTest(unittest.TestCase):
    def test_split_to_total_is_exact(self):
        raw = {k: 1.0 / 3 for k in au_m1.GDP_KEYS}
        out = au_m1.split_to_total(raw, 7_000_000)
        self.assertEqual(sum(out.values()), 7_000_000)
        self.assertTrue(all(v % 1_000_000 == 0 for v in out.values()))

    def test_lq(self):
        self.assertEqual(au_districts.lq(100, 1000, 50, 1000), 2.0)
        self.assertIsNone(au_districts.lq(10, 1000, 50, 1000))  # under lq_min_jobs


class DateTextTest(unittest.TestCase):
    def test_helpers(self):
        from pipeline.core.text import is_bad_date_text, month_label
        self.assertEqual(month_label("2026-10"), "Oct 2026")
        self.assertEqual(is_bad_date_text("Jobs in Australia 2023-24"), "2023-24")
        self.assertEqual(is_bad_date_text("AEMO MMSDM 2026-10"), "2026-10")
        for ok in ("Jobs in Australia 2023–24", "Oct 2026", "retrieved 2026-10-01", "ERP 30 June 2021–2025",
                   "class 1000-5000", "SA2 2021-25"):
            self.assertIsNone(is_bad_date_text(ok), ok)

    def test_lens_iso_dates(self):
        from pipeline.core.text import day_text
        self.assertEqual(day_text("2017-09-08"), "8 Sep 2017")
        r = K.Report(quiet=True)
        K.check_date_text(r, {"lenses.json": {"lenses": [{"id": "disasters", "description": "from 2017-09-08 to now"}]},
                              "sources.json": [{"files": [{"retrieved": "2026-12-01"}]}]})
        fails = [m for lvl, m in r.lines if lvl == "FAIL"]
        self.assertEqual(len(fails), 1)
        self.assertIn("2017-09-08", fails[0])

    def test_check_rule(self):
        r = K.Report(quiet=True)
        K.check_date_text(r, {"x.json": {"vintage": "State Accounts 2025-26",
                                         "files": [{"retrieved": "2026-10-01", "file": "a_2025-26.xlsx"}]}})
        fails = [m for lvl, m in r.lines if lvl == "FAIL"]
        self.assertEqual(len(fails), 1)
        self.assertIn("2025-26", fails[0])
        self.assertNotIn("retrieved", fails[0])


@unittest.skipUnless((WEB / "world.json").exists(), "no web/data")
class NearestLandTest(unittest.TestCase):
    def test_true_nearest_land_cell(self):
        from pipeline.build.au_m3_common import Grid
        world = json.loads((WEB / "world.json").read_text())
        if world.get("region") != "au":
            self.skipTest("not the AU map")
        g = Grid(world)
        x, y, cell = g.place(151.215, -33.857, rings=None)  # Sydney Opera House: its point is in a water cell
        land = [c for c in range(len(g.owner)) if g.land(c)]
        brute = min(land, key=lambda c: ((g.grid.center(*g.grid.col_row(c))[0] - x) ** 2
                                         + (g.grid.center(*g.grid.col_row(c))[1] - y) ** 2, c))
        self.assertEqual(cell, brute)


@unittest.skipUnless((WEB / "resources.json").exists(), "no web/data")
class RealDataTest(unittest.TestCase):
    """The committed AU M3 files pass the contract checks (inactive until they exist)."""

    def test_m3_files(self):
        load = lambda n: json.loads((WEB / n).read_text()) if (WEB / n).exists() else None  # noqa: E731
        world = load("world.json")
        if world.get("region") != "au" or not (load("resources.json") or {}).get("types"):
            self.skipTest("no AU M3 data")
        ctx = K.check_world(K.Report(quiet=True), world)
        r = K.Report(quiet=True)
        docs = {n: load(n) for n in ("cities.json", "states.json", "nation.json", "resources.json", "wonders.json",
                                     "districts.json")}
        K.check_au_m3(r, docs, ctx)
        self.assertEqual([m for lvl, m in r.lines if lvl == "FAIL"], [])
        res = docs["resources.json"]
        self.assertTrue(all(it["score"] > 0 for it in res["items"]))
        self.assertTrue(all(it["value_year"] is None or 1950 <= it["value_year"] <= 2026 for it in res["items"]))
        names = {it["name"] for it in res["items"]}
        self.assertNotIn("Muja C", names)  # B1: no WEM facility
        self.assertIn("Poatina", names)  # B3: 100 + 200 MW of AEMO units
        pay = docs["districts.json"]["pay"]
        self.assertEqual({pay[k]["measure"] for k in ("city", "district", "national")}, {pay["city"]["measure"]})
        ids = {it["id"] for it in res["items"]}
        for closed in ("coal_plant-liddell", "coal_plant-wallerawang-c", "gas_plant-torrens-island-a"):
            self.assertNotIn(closed, ids)  # AEMO registration ended (unit end dates)
        self.assertEqual(len(docs["wonders.json"]["wonders"]), 21)
        self.assertEqual(docs["wonders.json"]["national"]["on_map"], 18)
        sources = load("sources.json")
        self.assertTrue(any(u.startswith("Districts:") for s in sources for u in s["used_for"]))
        self.assertTrue(any(u.startswith("Wonders:") for s in sources for u in s["used_for"]))


if __name__ == "__main__":
    unittest.main()
