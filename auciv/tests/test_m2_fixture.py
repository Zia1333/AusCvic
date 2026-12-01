"""The hand-made AU M2 fixture (tests/fixtures/m2_lenses_fixture/, FAKE values) follows docs/DATA_CONTRACTS.md "AU M2".

Front-end agents build the lens dock, tooltip and member-SA2 table against these files until the real SA2 data exists,
so their shape must match the contract. The rules live in pipeline/check.py (check_lenses, check_counties and the AU
M2 checks); this test runs them on the fixture and adds a few unit tests of the AU M2 checks themselves.
"""

import copy
import json
import unittest
from pathlib import Path

from pipeline import check as K

ROOT = Path(__file__).resolve().parents[1]
FIX = Path(__file__).parent / "fixtures" / "m2_lenses_fixture"
M1 = Path(__file__).parent / "fixtures" / "m1_cities_fixture"
WEB = ROOT / "web" / "data"


def load(path):
    return json.loads(Path(path).read_text())


def fails(fn, *args, **kw):
    r = K.Report(quiet=True)
    fn(r, *args, **kw)
    return [m for lvl, m in r.lines if lvl == "FAIL"]


class M2FixtureTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.world = load(WEB / "world.json")
        cls.ctx = K.check_world(K.Report(quiet=True), cls.world)
        cls.lenses, cls.counties = load(FIX / "lenses.json"), load(FIX / "counties.json")
        cls.cities = load(WEB / "cities.json")

    def test_marked_fake_and_not_in_web_data(self):
        for doc in (self.lenses, self.counties):
            self.assertTrue(doc["_fixture"].startswith("FIXTURE"))
        for lens in self.lenses["lenses"]:
            self.assertTrue(lens["description"].startswith("FIXTURE (fake values)"))
        for p in WEB.glob("*.json"):
            self.assertNotIn('"_fixture"', p.read_text(), f"fixture data leaked into {p}")

    def test_region_is_au(self):
        self.assertEqual(self.ctx["region"], "au")

    def test_lenses_shared_shape(self):
        self.assertEqual(fails(K.check_lenses, self.lenses, self.ctx, None), [])

    def test_lenses_au_m2(self):
        size = (FIX / "lenses.json").stat().st_size
        self.assertEqual(fails(K.check_au_m2_lenses, self.lenses, self.ctx, size=size), [])

    def test_one_lens_per_kind(self):
        kinds = {(l["format"], l["scale"]) for l in self.lenses["lenses"]}
        self.assertTrue({("int", "log"), ("pct", "linear"), ("index", "linear"), ("category", "linear")} <= kinds)

    def test_residents_and_density_agree(self):
        hex_area = 1.5 * 3 ** 0.5 * self.world["grid"]["radius"] ** 2
        dens = next(l for l in self.lenses["lenses"] if l["id"] == "density")["values"]
        for i, people in enumerate(self.lenses["residents"]["values"]):
            self.assertEqual(people is None, dens[i] is None)
            if people is not None:
                self.assertAlmostEqual(people / hex_area, dens[i], delta=max(0.01, 0.01 * dens[i]))

    def test_counties_shared_shape(self):
        ids = {c["id"] for c in self.cities}
        self.assertEqual(fails(K.check_counties, self.counties, dict(self.ctx, counties=[]), ids), [])

    def test_counties_au_m2(self):
        for cities in (self.cities, load(M1 / "cities.json")):
            self.assertEqual(fails(K.check_au_m2_counties, self.counties, self.ctx, cities, complete=False), [])
        self.assertEqual({r[7] for r in self.counties["rows"]}, {"3017", "8ACTE"})

    # ---- the AU M2 checks catch contract breaks ------------------------------------------------------------------
    def broken(self, mutate):
        doc = copy.deepcopy(self.lenses)
        mutate(doc)
        return fails(K.check_au_m2_lenses, doc, self.ctx)

    def test_check_rejects_bad_lenses(self):
        by = lambda d, i: next(l for l in d["lenses"] if l["id"] == i)  # noqa: E731
        self.assertTrue(self.broken(lambda d: by(d, "irsd").update(format="int")))
        self.assertTrue(self.broken(lambda d: by(d, "irsd").update(note=None)))
        self.assertTrue(self.broken(lambda d: by(d, "bachelors").update(domain=[0, 1])))
        self.assertTrue(self.broken(lambda d: by(d, "bachelors").update(estimate=True)))
        self.assertTrue(self.broken(lambda d: by(d, "bachelors").update(national={"value": 1})))
        self.assertTrue(self.broken(lambda d: by(d, "faith_tradition")["categories"].reverse()))
        self.assertTrue(self.broken(lambda d: d["lenses"].append(dict(by(d, "bachelors"), id="broadband"))))
        self.assertTrue(self.broken(lambda d: d["lenses"].reverse()))
        self.assertTrue(self.broken(lambda d: d["groups"].pop()))
        self.assertTrue(self.broken(lambda d: d.pop("method")))
        self.assertTrue(self.broken(lambda d: by(d, "irsd").update(source="abs_seifa_2021")))
        self.assertTrue(self.broken(lambda d: by(d, "irsd").update(national={"value": 990, "label": "Australia",
                                                                             "basis": "definition"})))
        self.assertTrue(self.broken(lambda d: by(d, "irsd")["deciles"].reverse()))
        self.assertTrue(self.broken(lambda d: by(d, "bachelors").update(deciles=[1] * 9)))
        self.assertTrue(self.broken(lambda d: d["residents"]["values"].__setitem__(0, 5)))  # cell 0 is not land

    def test_dropped_lens_is_fine(self):
        def drop(d):
            d["lenses"] = [l for l in d["lenses"] if l["id"] != "bachelors"]
            d["groups"] = [g for g in d["groups"] if g["id"] != "knowledge"]
        self.assertEqual(self.broken(drop), [])

    def test_check_rejects_bad_counties(self):
        def bad(mutate, cities=None):
            doc = copy.deepcopy(self.counties)
            mutate(doc)
            return fails(K.check_au_m2_counties, doc, self.ctx, cities or self.cities, complete=False)
        self.assertTrue(bad(lambda d: d["rows"][0].__setitem__(0, "119999499")))  # pseudo-SA2
        self.assertTrue(bad(lambda d: d["rows"].reverse()))
        self.assertTrue(bad(lambda d: d["rows"][0].__setitem__(7, "8ACTE")))  # wrong city
        self.assertTrue(bad(lambda d: d["rows"][0].__setitem__(5, 1.0)))  # density != population / area
        self.assertTrue(bad(lambda d: d["columns"].append("poverty")))
        self.assertTrue(bad(lambda d: d["rows"][0].__setitem__(10, 11)))  # decile out of range
        full = fails(K.check_au_m2_counties, self.counties, self.ctx, self.cities, complete=True)
        self.assertTrue(any("no row" in m for m in full))  # a partial file fails the full rules


if __name__ == "__main__":
    unittest.main()
