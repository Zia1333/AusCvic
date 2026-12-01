"""The hand-made AU M1 fixture (tests/fixtures/m1_cities_fixture/, FAKE values) follows docs/DATA_CONTRACTS.md "AU M1".

Front-end agents build against these files until the real AU data exists, so their shape must match the contract.
The shared shape rules come from pipeline/check.py (economy, ranks, growth); the AU M1 rules that check.py does not
know yet (ids, kinds, SA2 members, estimates, citizens categories) are written out here from the contract.
"""

import json
import math
import re
import unittest
from pathlib import Path

from pipeline import check as K

ROOT = Path(__file__).resolve().parents[1]
FIX = Path(__file__).parent / "fixtures" / "m1_cities_fixture"
WEB = ROOT / "web" / "data"

# docs/DATA_CONTRACTS.md "AU M1"
INDUSTRY_KEYS = ["agriculture", "mining", "manufacturing", "utilities", "construction", "wholesale", "retail",
                 "accommodation", "transportation", "information", "finance", "real_estate", "professional", "admin",
                 "public_admin", "education", "health", "arts", "other"]
YIELD_INDUSTRIES = {"food": ["agriculture"], "production": ["manufacturing", "construction", "mining"],
                    "science": ["professional", "information"], "culture": ["arts"]}
CITIZEN_GROUPS = {
    "workforce": ["managers", "professionals", "technicians_trades", "community_personal", "clerical_admin", "sales",
                  "machinery_drivers", "labourers"],
    "age": ["child", "young", "midlife", "elder"],
    "commute": ["drove_alone", "carpool", "transit", "walk", "other", "home"],
    "education": ["no_qualification", "certificate", "diploma", "bachelors", "postgraduate"],
    "nativity": ["australia", "english_speaking", "other_overseas"],
}
FIGURES = {"workforce": 20, "age": 10, "commute": 10}
GCCSA = re.compile(r"^[1-8][A-Z]{4}$")
SUA = re.compile(r"^\d{4}$")
SA2 = re.compile(r"^\d{9}$")
ESTIMATE_PATHS = {"gdp", "gdp_by_state", "gdp_outside_cities"} | {f"yields.{k}" for k in K.YIELD_KEYS}
BASIS = {"median": "established house transfers", "mean": "residential dwellings"}


def load(name):
    return json.loads((FIX / name).read_text())


class M1FixtureTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.world = json.loads((WEB / "world.json").read_text())
        cls.cities, cls.states = load("cities.json"), load("states.json")
        cls.nation, cls.citizens = load("nation.json"), load("citizens.json")
        r = K.Report(quiet=True)
        cls.ctx = K.check_world(r, cls.world)

    def no_fail(self, fn, *args):
        r = K.Report(quiet=True)
        fn(r, *args)
        self.assertEqual([m for lvl, m in r.lines if lvl == "FAIL"], [])

    def test_labelled_as_fixture_and_not_in_web_data(self):
        for c in self.cities + self.states:
            self.assertTrue(c["_fixture"].startswith("FIXTURE"))
        for doc in (self.nation, self.citizens):
            self.assertTrue(doc["_fixture"].startswith("FIXTURE"))
        for p in WEB.glob("*.json"):
            self.assertNotIn('"_fixture"', p.read_text(), f"fixture data leaked into {p}")

    def test_nation(self):
        n = self.nation
        self.assertEqual(n["vintage"], f"Census {n['census_year']} · ERP {n['year']}")
        self.assertEqual((n["census_year"], n["currency"]), (2021, "AUD"))
        self.assertIsInstance(n["gdp_vintage"], str)
        self.assertEqual([y["key"] for y in n["yields"]], K.YIELD_KEYS)
        for y in n["yields"]:
            self.assertEqual(y["unit"], "aud" if y["key"] == "gold" else "workers")
            for k in ("icon", "emoji", "label", "color", "description"):
                self.assertTrue(y[k])
        self.assertEqual(list(n["industries"]), INDUSTRY_KEYS)
        nat = n["nation"]
        self.assertEqual(nat["estimates"], [])
        self.no_fail(K._check_econ, "nation", nat, K.YIELD_KEYS)
        self.assertTrue(set(K.ECON_KEYS) <= set(nat))

    def test_econ_rows(self):
        rows = [("nation", self.nation["nation"])] + [(c["id"], c) for c in self.cities] + \
               [(s["abbr"], s) for s in self.states]
        for what, o in rows:
            with self.subTest(what):
                self.assertTrue(set(K.ECON_KEYS) <= set(o))
                self.no_fail(K._check_econ, what, o, K.YIELD_KEYS)
                self.assertEqual(list(o["jobs"]), INDUSTRY_KEYS)
                self.assertLessEqual(sum(o["jobs"].values()), o["employed"])
                for y, inds in YIELD_INDUSTRIES.items():
                    self.assertEqual(o["yields"][y], sum(o["jobs"][k] for k in inds))
                self.assertEqual(o["yields"]["gold"], o["gdp"])
                self.assertTrue(K.is_int(o["median_mortgage"]))
                self.assertTrue(0 <= o["rent_burden"] <= 1)
                b = o["home_value_basis"]
                if o["home_value"] is None:
                    self.assertIsNone(b)
                else:
                    self.assertEqual(set(b), {"stat", "what", "period", "source"})
                    self.assertEqual(BASIS[b["stat"]], b["what"])
                    self.assertTrue(re.match(r"^\d{4}-Q[1-4]$", b["period"]))
                self.assertTrue(K.is_int(o["census_population"]) and o["census_population"] > 0)
                self.assertTrue(set(o["estimates"]) <= ESTIMATE_PATHS)
                self.assertIsNone(o["gdp_by_industry"])
                self.assertIsNone(o["gdp_estimated"])
                self.assertEqual(o["growth_years"], [2021, self.nation["year"]])
        self.no_fail(K.check_growth, {"nation.json": self.nation, "states.json": self.states,
                                      "cities.json": self.cities})

    def test_cities(self):
        cs, ctx = self.cities, self.ctx
        abbrs = {s["abbr"] for s in self.world["states"]}
        pops = [c["population"] for c in cs]
        self.assertEqual(pops, sorted(pops, reverse=True))
        self.assertEqual([c["id"] for c in cs if c["capital"]], ["8ACTE"])
        ids = {c["id"] for c in cs}
        year = str(self.nation["year"])
        for c in cs:
            with self.subTest(c["id"]):
                self.assertEqual(c["kind"], "gccsa" if GCCSA.match(c["id"]) else "sua")
                self.assertTrue(GCCSA.match(c["id"]) or SUA.match(c["id"]))
                self.assertIs(c["metro"], True)
                self.assertTrue(c["states"] and set(c["states"]) <= abbrs)
                self.assertTrue(K.is_num(c["x"]) and K.is_num(c["y"]))
                self.assertGreaterEqual(ctx["owner"][c["cell"]], 0)
                self.assertIn(self.world["states"][ctx["owner"][c["cell"]]]["abbr"], c["states"])
                self.assertTrue(c["counties"] and all(SA2.match(g) for g in c["counties"]))
                self.assertEqual(c["counties"], sorted(c["counties"]))
                self.assertEqual(list(c["pop_series"]), [str(y) for y in range(2021, int(year) + 1)])
                self.assertEqual(c["population"], c["pop_series"][year])
                self.assertAlmostEqual(c["growth"], c["population"] / c["pop_series"]["2021"] - 1, places=4)
                whole_state = c["id"] == "8ACTE"
                self.assertEqual(c["estimates"], [] if whole_state else ["gdp", "yields.gold", "gdp_by_state"])
                self.assertEqual(set(c["gdp_by_state"]), set(c["states"]))
                self.assertEqual(sum(c["gdp_by_state"].values()), c["gdp"])
                if c["kind"] == "sua":
                    self.assertIsNone(c["home_value"])
                else:
                    self.assertEqual(c["home_value_basis"]["stat"], "median")
                self.assertTrue(c["name"] and c["full"])
                for s in c["counties"]:  # SA2 codes start with the STE code of one of the city's states
                    self.assertIn(self.world["states"][int(s[0]) - 1]["abbr"], c["states"])
        self.no_fail(K._check_city_ranks, cs, K.CITY_RANK_BASE + K.YIELD_KEYS)
        for c in cs:
            self.assertTrue(set(c["peers"]) <= ids - {c["id"]} and len(c["peers"]) == min(K.PEERS, len(cs) - 1))

    def test_footprints(self):
        seen = {}
        for c in self.cities:
            fp = c["footprint"]
            self.assertEqual(fp, sorted(set(fp)))
            self.assertIn(c["cell"], fp)
            self.assertTrue(all(self.ctx["owner"][i] >= 0 for i in fp))
            for i in fp:
                if i in seen:  # only a city's own cell may also be in another footprint
                    self.assertEqual(i, c["cell"], f"{c['id']} shares cell {i} with {seen[i]}")
                seen[i] = c["id"]

    def test_states(self):
        st, ws = self.states, self.world["states"]
        self.assertEqual([s["fips"] for s in st], [s["fips"] for s in ws])
        self.no_fail(K.check_states, st, self.ctx, K.YIELD_KEYS)
        for s in st:
            self.assertEqual(s["estimates"], ["gdp_outside_cities"])
            self.assertEqual(s["home_value_basis"]["stat"], "mean")
            u = s["unemployment_latest"]
            self.assertEqual(set(u), {"rate", "period", "basis", "source"})
            self.assertEqual(u["basis"], "Trend")
            self.assertTrue(0 <= u["rate"] <= 1 and re.match(r"^\d{4}-\d{2}$", u["period"]))
            # GSP reconciliation: cities' state parts + the remainder = GSP
            parts = sum(c["gdp_by_state"].get(s["abbr"], 0) for c in self.cities)
            self.assertGreaterEqual(s["gdp_outside_cities"], 0)
            self.assertEqual(parts + s["gdp_outside_cities"], s["gdp"])
        self.assertEqual(self.nation["nation"]["unemployment_latest"]["basis"], "Seasonally Adjusted")
        self.assertGreaterEqual(self.nation["nation"]["population"], sum(s["population"] for s in st))

    def test_citizens(self):
        z = self.citizens
        self.assertEqual((z["version"], z["year"], z["vintage"]), (1, 2021, "Census 2021"))
        self.assertEqual(z["figures"], FIGURES)
        self.assertEqual(set(z["rows"]), set(CITIZEN_GROUPS))
        self.assertEqual({k: [g["key"] for g in v] for k, v in z["groups"].items()}, CITIZEN_GROUPS)
        for gs in z["groups"].values():
            for g in gs:
                self.assertTrue(g["label"] and g["icon"].startswith("c-") and g["lines"])
        self.assertEqual(set(z["cities"]), {c["id"] for c in self.cities})
        nat = z["national"]
        self.assertEqual(nat["specialists"], [])
        self.assertNotIn("reliable", nat)
        rule = z["rule"]
        for cid, row in [("national", nat), *z["cities"].items()]:
            with self.subTest(cid):
                if cid != "national":
                    self.assertIs(row["reliable"], True)
                for name, keys in CITIZEN_GROUPS.items():
                    r = row[name]
                    self.assertEqual(list(r["counts"]), keys)
                    self.assertEqual(r["total"], sum(r["counts"].values()))
                    self.assertAlmostEqual(sum(r["shares"].values()), 1, delta=0.01)
                    if name in FIGURES:
                        self.assertEqual(sum(r["figures"].values()), FIGURES[name])
                    else:
                        self.assertNotIn("figures", r)
                self.assertIsInstance(row["age"]["median"], float)
                ed, nv = row["education"], row["nativity"]
                self.assertAlmostEqual(ed["bachelors_plus"],
                                       (ed["counts"]["bachelors"] + ed["counts"]["postgraduate"]) / ed["total"], 3)
                self.assertAlmostEqual(nv["foreign_born"], 1 - nv["counts"]["australia"] / nv["total"], 3)
                for s in row["specialists"]:
                    self.assertIn(s["key"], CITIZEN_GROUPS[s["row"]])
                    self.assertTrue(s["ratio"] >= rule["specialist_high"] or s["ratio"] <= rule["specialist_low"])
                    self.assertTrue(math.isclose(s["national"], nat[s["row"]]["shares"][s["key"]], abs_tol=0.001))


if __name__ == "__main__":
    unittest.main()
