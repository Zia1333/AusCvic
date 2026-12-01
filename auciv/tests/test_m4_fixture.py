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
M4_BLOCKS = {"census", "gdp_volume", "disasters"}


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
        # M3-shaped city rows: the committed web/data now has the real M4 blocks, the fixture brings its own
        cls.cities = [{k: v for k, v in c.items() if k not in M4_BLOCKS} for c in load(WEB / "cities.json")]
        cls.infra, cls.trade = load(FIX / "infrastructure.json"), load(FIX / "trade.json")
        cls.mil, cls.src = load(FIX / "military.json"), load(FIX / "sources_m4.json")["sources"]
        # military.json's key list is closed: the checks see the file without its `_fixture` marker
        cls.mil_marked, cls.mil = cls.mil, {k: v for k, v in cls.mil.items() if k != "_fixture"}
        cls.ids = {s["id"] for s in cls.src}
        cls.blocks = load(FIX / "blocks.json")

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
            self.assertNotIn("FIXTURE", p.read_text(), f"fixture names leaked into {p}")

    def test_coverage(self):
        self.assertGreaterEqual(len(self.infra["ports"]), 3)
        self.assertTrue(all(p["rank"] is None and p["tons"] is None for p in self.infra["ports"]))  # no tonnage
        self.assertEqual({a["hub"] for a in self.infra["airports"]}, {"L", "M", "S", "N", None})
        self.assertTrue(self.infra["roads"] and self.infra["rail"])
        self.assertEqual({r["top_mode"] for r in self.trade["routes"]}, {"air"})
        self.assertEqual({z["kind"] for z in self.trade["zones"]}, {"airport"})
        self.assertEqual(self.trade["unit"], "passengers")
        self.assertEqual({b["component"] for b in self.mil["installations"]}, {"army", "navy", "air_force", "joint"})
        sites = self.infra["ports"] + self.infra["airports"] + self.mil["installations"]
        self.assertEqual({s["point_basis"] for s in sites}, {"official", "locality"})
        self.assertTrue(any(s["cbsa"] is None for s in sites) and any(s["cbsa"] for s in sites))

    def test_fixture_passes(self):
        self.assertEqual(fails(K.check_au_m4, self.docs(), self.ctx, complete=False), [])

    def test_military_has_no_capability_fields(self):
        for it in self.mil["installations"]:
            self.assertEqual(list(it), K.AU_M4_MIL_ITEM_KEYS)
        r = K.Report(quiet=True)
        K.check_au_m4_military(r, self.mil, self.ctx, self.cities, self.ids, complete=True)
        self.assertTrue(any(lvl == "WARN" and "4 bases" in m for lvl, m in r.lines))  # a 4-base file is partial

    def test_inactive_without_m4_data(self):
        # An M3-shaped build (no M4 files, no blocks) gets no M4 lines at all.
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
        air = lambda d, k: next(a for a in d["airports"] if a["id"] == k)  # noqa: E731
        self.assertTrue(b(lambda d: d.pop("thresholds")))
        self.assertTrue(b(lambda d: d["ports"].reverse()))                            # state, name order
        self.assertTrue(b(lambda d: port(d).update(rank=1)))                          # ranks: all or none
        self.assertTrue(b(lambda d: port(d).update(state="TAS")))                     # owner of the cell
        self.assertTrue(b(lambda d: port(d).update(id="hedland")))
        self.assertTrue(b(lambda d: port(d).update(cell=0)))                          # not AU land
        self.assertTrue(b(lambda d: port(d).update(year=2031)))
        self.assertTrue(b(lambda d: port(d).update(source="nope")))
        self.assertTrue(b(lambda d: air(d, "SYD").update(hub="M")))                   # class from passengers
        self.assertTrue(b(lambda d: air(d, "WTB").update(hub="N")))                   # below 100,000: null
        self.assertTrue(b(lambda d: air(d, "WTB").update(freight_t=10)))              # passes neither threshold
        self.assertTrue(b(lambda d: air(d, "SYD").update(enplanements=1)))            # US key
        self.assertTrue(b(lambda d: air(d, "SYD").update(id="Sydney")))
        self.assertTrue(b(lambda d: air(d, "x-moranbah").update(estimates=[])))       # locality ⇒ ["point"]
        self.assertTrue(b(lambda d: air(d, "SYD").update(point_basis="gazetteer")))
        self.assertTrue(b(lambda d: air(d, "SYD").pop("passengers_intl")))
        self.assertTrue(b(lambda d: d["airports"].reverse()))
        self.assertTrue(b(lambda d: d["roads"].append([0, 5, 0, None])))              # not neighbours / not AU

    def test_check_rejects_bad_trade(self):
        b = lambda m: self.broken("trade.json", m)  # noqa: E731
        rt = lambda d, i=0: d["routes"][i]  # noqa: E731
        self.assertTrue(b(lambda d: d.update(unit="AUD")))
        self.assertTrue(b(lambda d: d.pop("title")))
        self.assertTrue(b(lambda d: d["modes"].append({"id": "road", "name": "Road"})))   # road after air: order
        self.assertTrue(b(lambda d: rt(d).update(value_musd=1.0)))                     # US key
        self.assertTrue(b(lambda d: rt(d).update(a=rt(d)["b"], b=rt(d)["a"])))         # undirected: a < b
        self.assertTrue(b(lambda d: rt(d).update(modes={"air": 0.5})))                 # shares sum to 1
        self.assertTrue(b(lambda d: rt(d).update(volume=0)))
        self.assertTrue(b(lambda d: d["routes"].reverse()))
        self.assertTrue(b(lambda d: rt(d)["path"].append(rt(d)["path"][0])))           # air: 2 cells
        self.assertTrue(b(lambda d: d["zones"][0].update(id="ZZZ")))                   # not an airport id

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
        self.assertTrue(b(lambda d: d["installations"].reverse()))                     # component, name order
        self.assertTrue(b(lambda d: base(d).update(locality="Derby (WA)")))           # state suffix dropped
        self.assertTrue(b(lambda d: base(d).pop("locality")))
        self.assertTrue(fails(K.check_au_m4, self.docs(**{"military.json": self.mil_marked}), self.ctx,
                              complete=False))  # the closed key list rejects even the fixture marker

    def blocks_docs(self, mutate=None):
        bl = copy.deepcopy(self.blocks)
        if mutate:
            mutate(bl)
        cities = [dict(c, **next((x for x in bl["cities"] if x["id"] == c["id"]), {})) for c in self.cities
                  if c["id"] in {x["id"] for x in bl["cities"]}]
        states = [dict(s) for s in bl["states"]]
        return {"cities.json": cities, "states.json": states, "nation.json": {"nation": bl["nation"]}}

    def test_blocks(self):
        self.assertEqual(fails(K.check_au_m4_blocks, self.blocks_docs()), [])
        b = lambda m: fails(K.check_au_m4_blocks, self.blocks_docs(m))  # noqa: E731
        self.assertTrue(b(lambda d: d["cities"][0]["census"].update(veterans=3)))
        self.assertTrue(b(lambda d: d["cities"][0]["census"].pop("transit")))
        self.assertTrue(b(lambda d: d["cities"][1].pop("census")))
        self.assertTrue(b(lambda d: d["states"][0]["disasters"].update(total=999)))
        self.assertTrue(b(lambda d: d["nation"]["disasters"].update(total=1, by_year={"2017": 1}, by_hazard={"Flood": 1})))
        self.assertTrue(b(lambda d: d["states"][0]["gdp_volume"]["series"].update({"2027": -1})))
        lenses = {"lenses": [{"id": "age", "national": {"value": 45.0}}]}  # the nation's census must match the lens
        docs = dict(self.blocks_docs(), **{"lenses.json": lenses})
        self.assertTrue(fails(K.check_au_m4_blocks, docs))

    def test_check_rejects_bad_sources(self):
        src = copy.deepcopy(self.src)
        next(s for s in src if s["id"] == "defence_bases")["used_for"] = "Bases."
        self.assertTrue(fails(K.check_au_m4, self.docs(**{"sources.json": src}), self.ctx, complete=False))


if __name__ == "__main__":
    unittest.main()
