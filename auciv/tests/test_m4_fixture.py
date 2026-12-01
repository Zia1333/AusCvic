"""The hand-made AU M4 fixture (tests/fixtures/m4_fixture/, FAKE values) follows docs/DATA_CONTRACTS.md "AU M4".

Front-end agents build the Commerce and Military advisors and the ports, airports, routes and forts layers against
these files until the real M4 data exists, so their shape must match the contract. The rules live in pipeline/check.py
(check_au_m4); this test runs them on the fixture, checks that they catch contract breaks, and that they stay
inactive while web/data has no M4 files.
"""

import copy
import json
import tempfile
import unittest
from pathlib import Path

from pipeline import check as K
from pipeline.build import infrastructure, military, trade

ROOT = Path(__file__).resolve().parents[1]
FIX = Path(__file__).parent / "fixtures" / "m4_fixture"
WEB = ROOT / "web" / "data"


def load(path):
    return json.loads(Path(path).read_text())


def fails(fn, *args, **kw):
    r = K.Report(quiet=True)
    fn(r, *args, **kw)
    return [m for lvl, m in r.lines if lvl == "FAIL"]


class M4FixtureTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.world = load(WEB / "world.json")
        cls.ctx = K.check_world(K.Report(quiet=True), cls.world)
        cls.cities = load(WEB / "cities.json")
        cls.infra, cls.trade = load(FIX / "infrastructure.json"), load(FIX / "trade.json")
        cls.mil, cls.src = load(FIX / "military.json"), load(FIX / "sources_m4.json")["sources"]
        # military.json's key list is closed: the checks see the file without its `_fixture` marker
        cls.mil_marked, cls.mil = cls.mil, {k: v for k, v in cls.mil.items() if k != "_fixture"}
        cls.ids = {s["id"] for s in cls.src}

    def docs(self, **over):
        d = {"cities.json": self.cities, "sources.json": self.src, "infrastructure.json": self.infra,
             "trade.json": self.trade, "military.json": self.mil}
        d.update(over)
        return d

    def test_marked_fake_and_not_in_web_data(self):
        for doc in (self.infra, self.trade, self.mil_marked):
            self.assertTrue(doc["_fixture"].startswith("FIXTURE"))
        for s in self.infra["ports"] + self.infra["airports"] + self.mil["installations"]:
            self.assertTrue(s["name"].startswith("FIXTURE"))
        for p in WEB.glob("*.json"):
            self.assertNotIn('"_fixture"', p.read_text(), f"fixture data leaked into {p}")
        for name in K.AU_M4_FILES:
            self.assertFalse((WEB / name).exists(), f"{name} must not be in web/data before the M4 builders")

    def test_coverage(self):
        self.assertGreaterEqual(len(self.infra["ports"]), 3)
        self.assertGreaterEqual(len(self.infra["airports"]), 3)
        self.assertIn(len(self.trade["routes"]), (2, 3))
        self.assertEqual(len(self.mil["installations"]), 3)
        sites = self.infra["ports"] + self.infra["airports"] + self.mil["installations"]
        self.assertEqual({s["point_basis"] for s in sites}, {"official", "gazetteer"})
        self.assertTrue(any(s["cbsa"] is None for s in sites) and any(s["cbsa"] for s in sites))
        self.assertEqual({a["hub"] for a in self.infra["airports"]}, {"L", "M", "S"})
        self.assertEqual({r["top_mode"] for r in self.trade["routes"]}, {"road", "sea"})
        self.assertEqual({z["kind"] for z in self.trade["zones"]}, {"state", "port"})

    def test_fixture_passes(self):
        self.assertEqual(fails(K.check_au_m4, self.docs(), self.ctx, complete=False), [])

    def test_military_has_no_capability_fields(self):
        for it in self.mil["installations"]:
            self.assertEqual(list(it), K.AU_M4_MIL_ITEM_KEYS)
        r = K.Report(quiet=True)
        K.check_au_m4_military(r, self.mil, self.ctx, self.cities, self.ids, complete=True)
        self.assertTrue(any(lvl == "WARN" and "3 bases" in m for lvl, m in r.lines))  # a 3-base file is partial

    def test_inactive_without_m4_data(self):
        r = K.Report(quiet=True)
        K.check_au_m4(r, {"cities.json": self.cities, "sources.json": load(WEB / "sources.json")}, self.ctx)
        self.assertEqual(r.lines, [])

    def test_us_builder_checks_step_aside_in_au(self):
        with tempfile.TemporaryDirectory() as d:
            for name in ("infrastructure.json", "trade.json", "military.json"):
                (Path(d) / name).write_text(json.dumps(load(FIX / name)))
            (Path(d) / "world.json").write_text(json.dumps({"region": "au"}))
            for mod in (infrastructure, trade, military):
                lines = mod.check(Path(d))
                self.assertEqual([lvl for lvl, _ in lines], ["NOTE"], mod.__name__)

    # ---- the AU M4 checks catch contract breaks ------------------------------------------------------------------
    def broken(self, name, mutate):
        doc = copy.deepcopy({"infrastructure.json": self.infra, "trade.json": self.trade,
                             "military.json": self.mil}[name])
        mutate(doc)
        return fails(K.check_au_m4, self.docs(**{name: doc}), self.ctx, complete=False)

    def test_check_rejects_bad_infrastructure(self):
        b = lambda m: self.broken("infrastructure.json", m)  # noqa: E731
        port = lambda d, i=0: d["ports"][i]  # noqa: E731
        air = lambda d, i=0: d["airports"][i]  # noqa: E731
        self.assertTrue(b(lambda d: d.pop("thresholds")))
        self.assertTrue(b(lambda d: d["ports"].reverse()))                            # rank order
        self.assertTrue(b(lambda d: port(d).update(throughput=10)))                   # below the threshold
        self.assertTrue(b(lambda d: port(d).update(tons=None)))                       # tons = throughput in t
        self.assertTrue(b(lambda d: port(d).update(id="hedland")))
        self.assertTrue(b(lambda d: port(d).update(cell=0)))                          # not AU land
        self.assertTrue(b(lambda d: port(d, 3).update(estimates=[])))                 # gazetteer ⇒ ["point"]
        self.assertTrue(b(lambda d: port(d, 1).update(cbsa=None)))                    # footprint rule
        self.assertTrue(b(lambda d: port(d).update(year=2031)))
        self.assertTrue(b(lambda d: port(d).update(source="nope")))
        self.assertTrue(b(lambda d: air(d).update(hub="M")))                          # class from passengers
        self.assertTrue(b(lambda d: air(d).update(enplanements=1)))                   # US key
        self.assertTrue(b(lambda d: air(d).update(id="Sydney")))
        self.assertTrue(b(lambda d: d["airports"].reverse()))
        self.assertTrue(b(lambda d: air(d).update(movements=-1)))
        self.assertTrue(b(lambda d: d["roads"].append([0, 5, 0, None])))              # not neighbours / not AU

    def test_check_rejects_bad_trade(self):
        b = lambda m: self.broken("trade.json", m)  # noqa: E731
        rt = lambda d, i=0: d["routes"][i]  # noqa: E731
        self.assertTrue(b(lambda d: d.update(unit="AUD")))
        self.assertTrue(b(lambda d: d["modes"].reverse()))
        self.assertTrue(b(lambda d: rt(d).update(value_musd=1.0)))                     # US key
        self.assertTrue(b(lambda d: rt(d).update(a=rt(d)["b"], b=rt(d)["a"])))         # undirected: a < b
        self.assertTrue(b(lambda d: rt(d).update(modes={"road": 0.5, "rail": 0.2})))   # shares sum to 1
        self.assertTrue(b(lambda d: rt(d).update(top_mode="rail")))
        self.assertTrue(b(lambda d: rt(d).update(volume=0)))
        self.assertTrue(b(lambda d: d["routes"].reverse()))
        self.assertTrue(b(lambda d: rt(d)["path"].pop(1)))                             # broken neighbour chain
        self.assertTrue(b(lambda d: rt(d)["path"].pop()))                              # must end at b's anchor
        self.assertTrue(b(lambda d: d["zones"][0].update(kind="city")))                # NSW is not a city id
        self.assertTrue(b(lambda d: rt(d, 2)["path"].insert(len(rt(d, 2)["path"]) // 2, rt(d, 2)["path"][len(rt(d, 2)["path"]) // 2])))

    def test_check_rejects_bad_military(self):
        b = lambda m: self.broken("military.json", m)  # noqa: E731
        base = lambda d, i=0: d["installations"][i]  # noqa: E731
        self.assertTrue(b(lambda d: base(d).update(personnel=1200)))
        self.assertTrue(b(lambda d: base(d).update(capability="submarines")))
        self.assertTrue(b(lambda d: base(d).update(units=["FIXTURE unit"])))
        self.assertTrue(b(lambda d: base(d).update(area_km2=10.0)))
        self.assertTrue(b(lambda d: d.update(states={})))
        self.assertTrue(b(lambda d: d.update(ranges=[])))
        self.assertTrue(b(lambda d: base(d).update(component="marines")))
        self.assertTrue(b(lambda d: base(d).update(component="joint")))                # joint flag must follow
        self.assertTrue(b(lambda d: base(d).update(tier="base")))
        self.assertTrue(b(lambda d: base(d).update(ref="http://example.invalid")))
        self.assertTrue(b(lambda d: d["components"].pop()))
        self.assertTrue(b(lambda d: base(d, 1).update(point_basis="survey")))
        self.assertTrue(fails(K.check_au_m4, self.docs(**{"military.json": self.mil_marked}), self.ctx,
                              complete=False))  # the closed key list rejects even the fixture marker

    def test_check_rejects_bad_sources(self):
        src = copy.deepcopy(self.src)
        next(s for s in src if s["id"] == "defence_bases")["used_for"] = "Bases."
        self.assertTrue(fails(K.check_au_m4, self.docs(**{"sources.json": src}), self.ctx, complete=False))


if __name__ == "__main__":
    unittest.main()
