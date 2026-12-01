"""The hand-made AU M3 fixture (tests/fixtures/m3_fixture/, FAKE values) follows docs/DATA_CONTRACTS.md "AU M3".

Front-end agents build the resources layer, wonder tiles and the City View Districts, Economy, Workforce and Resources
tabs against these files until the real M3 data exists, so their shape must match the contract. The rules live in
pipeline/check.py (check_resources and the AU M3 checks); this test runs them on the fixture and checks that they
catch contract breaks.
"""

import copy
import json
import unittest
from pathlib import Path

from pipeline import check as K

ROOT = Path(__file__).resolve().parents[1]
FIX = Path(__file__).parent / "fixtures" / "m3_fixture"
WEB = ROOT / "web" / "data"


def load(path):
    return json.loads(Path(path).read_text())


def fails(fn, *args, **kw):
    r = K.Report(quiet=True)
    fn(r, *args, **kw)
    return [m for lvl, m in r.lines if lvl == "FAIL"]


class M3FixtureTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.world = load(WEB / "world.json")
        cls.ctx = K.check_world(K.Report(quiet=True), cls.world)
        cls.cities = load(WEB / "cities.json")
        cls.res, cls.won = load(FIX / "resources.json"), load(FIX / "wonders.json")
        cls.dis, cls.eco = load(FIX / "districts.json"), load(FIX / "economy.json")

    def test_marked_fake_and_not_in_web_data(self):
        for doc in (self.res, self.won, self.dis, self.eco):
            self.assertTrue(doc["_fixture"].startswith("FIXTURE"))
        for t in self.res["types"]:
            self.assertTrue(t["description"].startswith("FIXTURE (fake values)"))
        for it in self.res["items"]:
            self.assertTrue(it["name"].startswith("FIXTURE"))
        for p in WEB.glob("*.json"):
            self.assertNotIn('"_fixture"', p.read_text(), f"fixture data leaked into {p}")

    def test_score_positive_and_gdp_sane(self):
        self.assertTrue(all(0 < it["score"] <= 1 for it in self.res["items"]))
        nat = self.eco["nation"]["gdp"]
        for row in self.eco["cities"]:
            self.assertLess(row["gdp"], nat / 2)  # the old fixture had Sydney at 15,162% of national GDP

    def test_coverage(self):
        self.assertGreaterEqual(len({t["group"] for t in self.res["types"]}), 5)
        self.assertTrue(any(it["offshore"] for it in self.res["items"]))
        self.assertTrue(any(it["value"] is None for it in self.res["items"]))
        self.assertTrue(any(it["cbsa"] for it in self.res["items"]))
        self.assertEqual(len(self.won["wonders"]), 3)
        self.assertEqual({w["kind"] for w in self.won["wonders"]}, {"natural", "cultural", "mixed"})
        self.assertEqual(set(self.dis["cities"]), {"1GSYD", "8ACTE", "3017"})

    def test_resources_shared_shape(self):
        ids = {c["id"] for c in self.cities}
        self.assertEqual(fails(K.check_resources, self.res, self.ctx, None, ids), [])

    def test_resources_au_m3(self):
        self.assertEqual(fails(K.check_au_m3_resources, self.res, self.ctx, self.cities), [])

    def test_wonders_au_m3(self):
        self.assertEqual(fails(K.check_au_m3_wonders, self.won, self.ctx, self.cities, complete=False), [])
        full = fails(K.check_au_m3_wonders, self.won, self.ctx, self.cities, complete=True)
        self.assertTrue(any("missing World Heritage" in m for m in full))  # a partial list fails the full rule

    def test_districts_au_m3(self):
        self.assertEqual(fails(K.check_au_m3_districts, self.dis, self.ctx, self.cities, complete=False), [])
        full = fails(K.check_au_m3_districts, self.dis, self.ctx, self.cities, complete=True)
        self.assertTrue(any("every cities.json id" in m for m in full))

    def test_economy_au_m3(self):
        for row in self.eco["cities"]:
            base = [] if row["id"] == "8ACTE" else ["gdp", "yields.gold", "gdp_by_state"]
            self.assertEqual(fails(K.check_au_m3_economy, row["id"], row, base), [])
        self.assertEqual(fails(K.check_au_m3_economy, "nation", self.eco["nation"], []), [])

    def test_run_is_inactive_without_m3_data(self):
        # The committed web/data has no M3 data: the M3 checks add no FAIL to a normal run.
        r = K.Report(quiet=True)
        K.check_au_m3(r, {"cities.json": self.cities, "resources.json": load(WEB / "resources.json"),
                          "states.json": load(WEB / "states.json"), "nation.json": load(WEB / "nation.json")}, self.ctx)
        self.assertEqual([m for lvl, m in r.lines if lvl == "FAIL"], [])

    # ---- the AU M3 checks catch contract breaks ------------------------------------------------------------------
    def broken(self, fn, doc, mutate, **kw):
        doc = copy.deepcopy(doc)
        mutate(doc)
        return fails(fn, doc, self.ctx, self.cities, **kw)

    def test_check_rejects_bad_resources(self):
        item = lambda d, t: next(i for i in d["items"] if i["type"] == t)  # noqa: E731
        typ = lambda d, t: next(x for x in d["types"] if x["id"] == t)  # noqa: E731
        b = lambda m: self.broken(K.check_au_m3_resources, self.res, m)  # noqa: E731
        self.assertTrue(b(lambda d: d["types"].reverse()))
        self.assertTrue(b(lambda d: typ(d, "iron").update(unit="t")))
        self.assertTrue(b(lambda d: typ(d, "gold")["threshold"].update(min=None)))
        self.assertTrue(b(lambda d: typ(d, "gold").update(value_kind="capacity")))
        self.assertTrue(b(lambda d: item(d, "iron").update(score=0)))              # every item scores above 0
        self.assertTrue(b(lambda d: item(d, "iron").update(operator="X")))         # no operator in AU
        self.assertTrue(b(lambda d: item(d, "iron").update(value_class=None)))
        self.assertTrue(b(lambda d: d["summary"]["national"]["gold"].update(value=600)))   # classes are never summed
        self.assertTrue(b(lambda d: typ(d, "wind")["threshold"].update(per="cluster")))
        self.assertTrue(b(lambda d: item(d, "coal_plant").update(value=100)))   # below the 500 MW threshold
        self.assertTrue(b(lambda d: item(d, "coal_plant").update(score=0.5)))
        self.assertTrue(b(lambda d: item(d, "coal_plant").update(offshore=True)))
        self.assertTrue(b(lambda d: next(i for i in d["items"] if i["offshore"]).update(offshore=False)))  # water cell
        self.assertTrue(b(lambda d: item(d, "battery").update(cbsa=None)))
        self.assertTrue(b(lambda d: d["items"][1].update(id=d["items"][0]["id"])))
        self.assertTrue(b(lambda d: d["groups"].pop()))
        self.assertTrue(b(lambda d: d.pop("ranking")))

    def test_check_rejects_bad_wonders(self):
        w = lambda d, i: next(x for x in d["wonders"] if x["id"] == i)  # noqa: E731
        b = lambda m: self.broken(K.check_au_m3_wonders, self.won, m, complete=False)  # noqa: E731
        self.assertTrue(b(lambda d: w(d, "whc-447").update(motif="ranges")))        # First Nations: never depicted
        self.assertTrue(b(lambda d: w(d, "whc-447").update(respect_note=None)))
        self.assertTrue(b(lambda d: w(d, "whc-166").update(respect_note=None)))      # required for the Opera House
        self.assertTrue(b(lambda d: w(d, "whc-154").update(kind="mixed")))
        self.assertTrue(b(lambda d: w(d, "whc-154").update(criteria=["xi"])))
        self.assertTrue(b(lambda d: w(d, "whc-154").update(id="gbr")))
        self.assertTrue(b(lambda d: w(d, "whc-154").update(on_map=False)))
        self.assertTrue(b(lambda d: w(d, "whc-154").update(point_basis=None)))
        self.assertTrue(b(lambda d: w(d, "whc-154").update(description="x" * 201)))
        self.assertTrue(b(lambda d: d["wonders"].reverse()))
        self.assertTrue(b(lambda d: d["wonders"].append(dict(d["wonders"][0], id="whc-1", name="Statue of Liberty"))))
        self.assertTrue(b(lambda d: d["national"].update(properties=20)))

    def test_check_rejects_bad_districts(self):
        b = lambda m: self.broken(K.check_au_m3_districts, self.dis, m, complete=False)  # noqa: E731
        syd = lambda d: d["cities"]["1GSYD"]  # noqa: E731
        self.assertTrue(b(lambda d: d["catalog"].append({"id": "encampment"})))
        self.assertTrue(b(lambda d: d["catalog"][0].update(name="Campus")))              # a game's district name
        self.assertTrue(b(lambda d: syd(d)["badge"].update(id="commercial")))
        self.assertTrue(b(lambda d: syd(d)["divisions"]["finance"].__setitem__(1, 9.9)))   # LQ does not recompute
        self.assertTrue(b(lambda d: syd(d)["divisions"].pop("other")))
        self.assertTrue(b(lambda d: syd(d)["subdivisions"]["62"].__setitem__(0, 10 ** 7)))  # more than its division
        self.assertTrue(b(lambda d: syd(d)["districts"].reverse()))
        self.assertTrue(b(lambda d: syd(d)["badge"].update(label="Finance city")))
        self.assertTrue(b(lambda d: syd(d)["badge"].update(label="Capital city")))
        self.assertTrue(b(lambda d: syd(d)["districts"][0].update(cell=0)))               # not in the footprint
        self.assertTrue(b(lambda d: (d.update(pay=None), None)[1] or syd(d)["top"][0].update(median_pay=90000)))
        self.assertTrue(b(lambda d: d["pay"].update(year="2023-24")))                     # pay.year is a number
        self.assertTrue(b(lambda d: syd(d)["top"][0].update(lower_bound=True)))
        self.assertTrue(b(lambda d: d.update(code_system="NAICS 2022")))

    def test_check_rejects_bad_economy(self):
        row = next(r for r in self.eco["cities"] if r["id"] == "1GSYD")
        base = ["gdp", "yields.gold", "gdp_by_state"]
        for mutate in (lambda o: o["gdp_by_industry"].update(mining=o["gdp_by_industry"]["mining"] + 10 ** 9),
                       lambda o: o["gdp_by_industry"].pop("dwellings"),
                       lambda o: o.update(gdp_estimated=["mining"]),
                       lambda o: o.update(gdp_undisclosed=0),
                       lambda o: o.update(estimates=base)):
            o = copy.deepcopy(row)
            mutate(o)
            self.assertTrue(fails(K.check_au_m3_economy, "1GSYD", o, base))


if __name__ == "__main__":
    unittest.main()
