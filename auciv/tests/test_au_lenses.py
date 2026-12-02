"""AU M2: SA2 sources, SA2 → hex placement and the lens formulas (docs/DATA_CONTRACTS.md "AU M2")."""

import json
import math
import unittest
from pathlib import Path

from pipeline import check as K
from pipeline.build import au_lenses as AL
from pipeline.build.au_sa2 import place_sa2, sample_offsets, spread_weights, world_frame
from pipeline.core.hexgrid import HexGrid
from pipeline.sources.abs_seifa import parse_irsd
from pipeline.sources.abs_small_areas import parse_sa2
from pipeline.sources.nema_drfa import count_activations

WEB = Path(__file__).resolve().parents[1] / "web" / "data"


def square(lon, lat, d=0.5):
    return {"type": "Polygon", "coordinates": [[[lon, lat], [lon + d, lat], [lon + d, lat + d], [lon, lat + d], [lon, lat]]]}


class SourceParsingTest(unittest.TestCase):
    def test_parse_sa2_drops_pseudo_and_pointless_rows(self):
        gen = [
            {"properties": {"sa2_code_2021": "101021007", "sa2_name_2021": "Braidwood", "state_code_2021": "1",
                            "area_albers_sqkm": 3418.3}, "geometry": square(149.5, -35.6)},
            {"properties": {"sa2_code_2021": "199999499", "sa2_name_2021": "No usual address (NSW)",
                            "state_code_2021": "1", "area_albers_sqkm": None}, "geometry": None},
            {"properties": {"sa2_code_2021": "101021008", "sa2_name_2021": "No point", "state_code_2021": "1",
                            "area_albers_sqkm": 5.0}, "geometry": square(150, -35)},
        ]
        pts = [{"properties": {"sa2_code_2021": "101021007"},
                "geometry": {"type": "MultiPoint", "coordinates": [[149.8, -35.45]]}}]
        sa2, dropped = parse_sa2(gen, pts)
        self.assertEqual([s["code"] for s in sa2], ["101021007"])
        self.assertEqual(sa2[0]["pt"], [149.8, -35.45])
        self.assertEqual(len(dropped), 2)

    def test_parse_irsd(self):
        rows = [{"A": "Statistical Area Level 2"}, {"A": "101021007", "D": "1024.29", "G": "6"},
                {"A": "101021008", "D": "", "G": ""}, {"A": "© Commonwealth of Australia"}]
        self.assertEqual(parse_irsd(rows), {"101021007": [1024.3, 6]})

    def test_drfa_counts_distinct_natural_lga_activations(self):
        head = "Location_Name,Location_Type,Location_code,agrn,hazard_type,disaster_start_date\n"
        text = head + "\n".join([
            "A,LGA,10050,AGRN1,Flood,2022-02-22",
            "A,LGA,10050,AGRN1,Flood,2022-02-22",   # duplicate row: one activation
            "A,LGA,10050,AGRN2,Bushfire,2019-11-08",
            "Suburb,SAL,20001,AGRN3,Flood,2022-10-01",  # suburb rows are ignored
            "B,LGA,10100,AGRN4,,2025-12-14",           # no hazard type: a non-natural event
            "C,LGA,10150,AGRN5,Storm,2017-01-01",      # before the window
        ])
        counts, stats = count_activations(text)
        self.assertEqual(counts, {"10050": 2})
        self.assertEqual((stats["sal"], stats["no_hazard"], stats["before"]), (1, 1, 1))


class PlacementTest(unittest.TestCase):
    def test_sample_offsets_match_world(self):
        offs = sample_offsets(25)
        self.assertEqual(offs[0], (0.0, 0.0))
        self.assertEqual(len(offs), 7)
        for dx, dy in offs[1:]:
            self.assertAlmostEqual(math.hypot(dx, dy), 15.0)

    def test_spread_weights_counts_everyone_once(self):
        samples = [[0, 0, 0, 1, 1, -1, -1], [0, 0, 0, 0, 0, 0, 0], [], [-1] * 7]
        home = [1, 0, 3]  # SA2 2 is hit by no point: all of it goes to its home cell 3
        people = [900, 100, 50]
        parts = spread_weights(samples, home, people)
        self.assertEqual(parts[0], [(0, 900 * 3 / 10), (1, 100.0)])
        self.assertEqual(parts[3], [(2, 50.0)])
        self.assertAlmostEqual(sum(p for ps in parts for _, p in ps), 1050)

    def test_hex_county_is_the_main_sa2_of_the_cell_state(self):
        from pipeline.build.au_sa2 import hex_county
        owner = [0, 0, 1, -1]
        samples = [[0, 0, 0, 0, 1, 1, 1], [2, 2, 2, 2, 2, 2, 2], [-1] * 7, []]
        parts = [[(0, 10.0), (1, 30.0), (3, 500.0)], [(2, 0.0)], [], []]
        # cell 0 is owned by state "1", but SA2 3 (state "8") gives it most of its residents: state "8" names it
        self.assertEqual(hex_county(samples, parts, owner, ["1", "1", "1", "8"], ["1", "8"]), [3, 2, -1, -1])
        # SA2s 4 and 5 (state "8") together outweigh SA2 1 (state "1"), though SA2 1 alone is the biggest part
        parts2 = [[(1, 50.0), (4, 30.0), (5, 30.0)], [(2, 0.0)], [], []]
        self.assertEqual(hex_county(samples, parts2, owner, ["1", "1", "1", "8", "8", "8"], ["1", "8"])[0], 4)
        # with no residents, the owner state's sample points win
        self.assertEqual(hex_county([[3, 3, 3, 0, 0, -1, -1]], [[]], [0], ["1", "1", "1", "8"], ["1", "8"]), [0])
        self.assertEqual(hex_county(samples, parts, owner), [3, 2, -1, -1])

    def test_place_sa2_on_a_tiny_grid(self):
        from pipeline.core.geo import MapProjection
        proj = MapProjection(min_x=-2260.154404257498, max_y=-945.8109888138279, margin=200.0, lat1=-18, lat2=-36,
                             lat0=0, lon0=132)
        grid = HexGrid(radius=25.0, cols=120, rows=121)
        x, y = proj(149.75, -35.35)
        cell = grid.cell_at(x, y)
        owner = [-1] * grid.size
        owner[cell] = 0
        sa2 = [{"code": "101021007", "name": "Braidwood", "ste": "1", "area_km2": 3418.3, "pt": [149.75, -35.35],
                "rings": [[(149.0, -36.0), (150.5, -36.0), (150.5, -34.8), (149.0, -34.8)]]},
               {"code": "901041004", "name": "Norfolk Island", "ste": "9", "area_km2": 38.0, "pt": [167.95, -29.03],
                "rings": [[(167.9, -29.1), (168.0, -29.1), (168.0, -29.0), (167.9, -29.0)]]}]
        res = place_sa2(grid, proj, owner, ["1"], sa2)
        self.assertEqual([s["code"] for s in res["sa2"]], ["101021007"])
        self.assertEqual(res["home"], [cell])
        self.assertEqual(res["county"][cell], 0)
        self.assertEqual(res["samples"][cell], [0] * 7)
        self.assertEqual(res["excluded"], ["901041004 Norfolk Island"])


def rec(**cols):
    return {k.replace("__", ":"): v for k, v in cols.items()}


class LensFormulaTest(unittest.TestCase):
    def test_medians_of_zero_are_null_and_small_denominators_too(self):
        r = {"G02:Median_age_persons": 0, "G02:Median_rent_weekly": 410, "G01:Birthplace_Australia_P": 20,
             "G01:Birthplace_Elsewhere_P": 10}
        v = AL.sa2_values(r, [1 / 9] * 9)
        self.assertIsNone(v["age"])
        self.assertEqual(v["rent"], 410)
        self.assertIsNone(v["foreign_born"])  # 30 < 50
        r.update({"G01:Birthplace_Australia_P": 60, "G01:Birthplace_Elsewhere_P": 40})
        self.assertAlmostEqual(AL.sa2_values(r, [1 / 9] * 9)["foreign_born"], 0.4)

    def test_health_is_age_standardised(self):
        def area(rates, sizes):
            r = {}
            for a, rate, n in zip(AL.AGE_BANDS, rates, sizes):
                r[f"G20A:P_1m_cond_Tot_{a}"] = rate * n
                r[f"G20A:P_cond_NS_{a}"] = 0
                r[f"G20B:P_Tot_{a}"] = n
            return r
        rates = [0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.7]
        young = area(rates, [500, 400, 300, 200, 100, 50, 20, 10, 5])
        old = area(rates, [5, 10, 20, 50, 100, 200, 300, 400, 500])
        w = AL.health_weights(area(rates, [100] * 9))
        # same age-specific rates → same standardised value, whatever the age mix
        self.assertAlmostEqual(AL.health_rate(young, w), AL.health_rate(old, w))
        self.assertAlmostEqual(AL.health_rate(young, w), sum(rates) / 9)
        # the standard population's own value is its crude share
        aus = area(rates, [300, 200, 150, 120, 100, 90, 60, 30, 10])
        crude = sum(r * n for r, n in zip(rates, [300, 200, 150, 120, 100, 90, 60, 30, 10])) / 1060
        self.assertAlmostEqual(AL.health_rate(aus, AL.health_weights(aus)), crude)

    def test_largest_religion_ties_and_empty(self):
        self.assertEqual(AL.largest([5, 5, 0, 0, 0, 0, 0, 0, 0]), 0)
        self.assertEqual(AL.largest([0, 1, 0, 0, 0, 0, 0, 0, 7]), 8)
        self.assertIsNone(AL.largest([0] * 9))
        self.assertIsNone(AL.largest(None))

    def test_faith_counts_split_christianity(self):
        cols = {"Christianity_Catholic_P": 50, "Christianity_Anglican_P": 30, "Christianity_Uniting_Church_P": 10,
                "Christianity_Eastrn_Orthdox_P": 5, "Christianity_Orintal_Orthdx_P": 2,
                "Christianity_Asyrin_Apstlic_P": 1, "Christianity_Tot_P": 120, "Islam_P": 9, "Buddhism_P": 8,
                "Hinduism_P": 7, "Judaism_P": 3, "Othr_Rel_Sikhism_P": 2, "Othr_Rel_Aust_Abor_Trad_Rel_P": 1,
                "Othr_Reln_Other_reln_groups_P": 1}
        counts = AL.faith_counts({f"G14:{k}": v for k, v in cols.items()})
        self.assertEqual(counts, [50, 30, 10, 22, 8, 9, 8, 7, 7])

    def test_hex_mean_weights_by_people(self):
        parts = [[(0, 300.0), (1, 100.0)], [(1, 50.0)], [(2, 10.0)]]
        self.assertEqual(AL.hex_mean(parts, [1.0, 2.0, None]), [1.25, 2.0, None])


class ScaleTest(unittest.TestCase):
    def test_weighted_percentile(self):
        from pipeline.build.au_scale import weighted_percentile
        self.assertEqual(weighted_percentile([(1, 1), (2, 1), (100, 98)], 0.02), 2)
        self.assertEqual(weighted_percentile([(1, 1), (2, 1), (100, 98)], 0.98), 100)
        self.assertIsNone(weighted_percentile([(1, 0)], 0.5))

    def test_domain_reaches_the_cities_and_the_national_value(self):
        from pipeline.build.au_scale import au_domain
        # 100 empty outback hexes and 2 dense city hexes holding almost everyone
        values = [1.0] * 100 + [500.0, 3000.0]
        residents = [10] * 100 + [400_000, 4_000_000]
        dom = au_domain(values, residents, log=True)
        self.assertLessEqual(dom[0], 1.0)
        self.assertGreaterEqual(dom[1], 3000)
        self.assertEqual(au_domain([0.1] * 50, [1] * 50, log=False, national=0.4), [0.1, 0.4])

    def test_end_shares_spare_natural_limits(self):
        from pipeline.build.au_scale import end_shares, natural_limits
        vals, res = [0, 0.5, 1.0], [80, 10, 10]
        self.assertEqual(end_shares(vals, res, [0, 1], natural_limits({"format": "pct", "scale": "linear"})), (0, 0))
        self.assertEqual(end_shares(vals, res, [0.1, 0.9]), (0.8, 0.1))

    def test_round_residents_keeps_the_total(self):
        raw = {0: 0.4, 1: 0.4, 2: 0.4, 5: 10.8}
        out = AL.round_residents(raw, 6)
        self.assertEqual(sum(v for v in out if v), 12)
        self.assertEqual(out[3], None)
        self.assertEqual(out[5], 11)


class BuiltFilesTest(unittest.TestCase):
    """The committed AU M2 files (skipped until they are built)."""

    @classmethod
    def setUpClass(cls):
        try:
            cls.world = json.loads((WEB / "world.json").read_text())
            cls.lenses = json.loads((WEB / "lenses.json").read_text())
            cls.counties = json.loads((WEB / "counties.json").read_text())
            cls.cities = json.loads((WEB / "cities.json").read_text())
        except FileNotFoundError:
            raise unittest.SkipTest("AU M2 files not built")
        if cls.world.get("region") != "au" or not cls.lenses.get("lenses"):
            raise unittest.SkipTest("not an AU M2 build")

    def fails(self, fn, *args, **kw):
        r = K.Report(quiet=True)
        fn(r, *args, **kw)
        return [m for lvl, m in r.lines if lvl in ("FAIL", "WARN")]

    def test_contract(self):
        ctx = K.check_world(K.Report(quiet=True), self.world)
        self.assertEqual(self.fails(K.check_lenses, self.lenses, ctx, None), [])
        self.assertEqual(self.fails(K.check_au_m2_lenses, self.lenses, ctx), [])
        self.assertEqual(self.fails(K.check_counties, self.counties, ctx, {c["id"] for c in self.cities}), [])
        self.assertEqual(self.fails(K.check_au_m2_counties, self.counties, ctx, self.cities, lenses=self.lenses), [])

    def test_world_counties_are_the_counties_rows(self):
        self.assertEqual([c["geoid"] for c in self.world["counties"]], [r[0] for r in self.counties["rows"]])
        grid, proj, owner, _ = world_frame(self.world)
        self.assertTrue(all(c == -1 for c, o in zip(self.world["county"], owner) if o < 0))

    def test_city_members_sum_to_city_population(self):
        col = {k: j for j, k in enumerate(self.counties["columns"])}
        pop = {r[col["geoid"]]: r[col["population"]] for r in self.counties["rows"]}
        for c in self.cities:
            with self.subTest(c["id"]):
                self.assertEqual(sum(pop[g] for g in c["counties"]), c["population"])

    def test_residents_add_up_and_units_name_the_currency(self):
        col = {k: j for j, k in enumerate(self.counties["columns"])}
        total = sum(r[col["population"]] or 0 for r in self.counties["rows"])
        self.assertEqual(sum(v for v in self.lenses["residents"]["values"] if v), total)
        for l in self.lenses["lenses"]:
            if l["format"] == "usd":
                self.assertTrue(l["unit"].startswith("A$"), l["id"])
            for text in (l["unit"], l["description"], l.get("note") or ""):
                self.assertNotRegex(text, r"(?<!A)\$|\bU\.?S\b", l["id"])

    def test_hex_names_follow_the_residents_state(self):
        import copy
        from pipeline.core.paths import INTERIM
        if not (INTERIM / "abs_sa2_2021.json").exists() or not (INTERIM / "abs_erp_regional.json").exists():
            self.skipTest("SA2 interims not processed")
        nation = json.loads((WEB / "nation.json").read_text())
        r = K.Report(quiet=True)
        K.quality_au_hex_names(r, self.world, nation, INTERIM)
        self.assertEqual([m for lv, m in r.lines if lv == "FAIL"], [])
        bad = copy.deepcopy(self.world)
        nsw = next(k for k, c in enumerate(bad["counties"]) if c["geoid"].startswith("1"))
        canberra = next(c["cell"] for c in self.cities if c["id"] == "8ACTE")
        bad["county"][canberra] = nsw
        r = K.Report(quiet=True)
        K.quality_au_hex_names(r, bad, nation, INTERIM)
        self.assertTrue(any(lv == "FAIL" for lv, _ in r.lines))

    def test_every_lens_source_is_cited(self):
        ids = {s["id"] for s in json.loads((WEB / "sources.json").read_text())}
        self.assertLessEqual({l["source"] for l in self.lenses["lenses"]} | {self.lenses["residents"]["source"]}, ids)
        self.assertLessEqual({f["source"] for f in self.counties["fields"]}, ids)


if __name__ == "__main__":
    unittest.main()
