"""AU M4 pipeline logic: the transport and Defence sources' parsing, the infrastructure/trade/military builders' rules
and the census/gdp_volume/disasters blocks (docs/DATA_CONTRACTS.md "AU M4"). Small synthetic inputs, plus checks on
the committed web/data when it holds the M4 files."""

import json
import unittest
from pathlib import Path

from pipeline import check as K
from pipeline.build import au_infrastructure as INF
from pipeline.build.au_m4_blocks import disasters_blocks, gdp_volume_block
from pipeline.sources import au_defence as DEF
from pipeline.sources import au_transport as TR
from pipeline.sources.nema_drfa import activations

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "web" / "data"


class SourcesTest(unittest.TestCase):
    def test_fy_end(self):
        self.assertEqual(TR.fy_end(2023, 7), 2024)
        self.assertEqual(TR.fy_end(2024, 6), 2024)
        self.assertEqual(TR.fy_end(2024, 1), 2024)

    def test_airport_years(self):
        pax = [{"AIRPORT": "TOTAL AUSTRALIA", "Year_Ended_June": "2024", "Pax_Total": "9", "Int_Pax_Total": "1"},
               {"AIRPORT": "SYDNEY", "Year_Ended_June": "2024", "Pax_Total": "40,567,873", "Int_Pax_Total": "15847476"},
               {"AIRPORT": "ARMIDALE", "Year_Ended_June": "2024", "Pax_Total": "105691", "Int_Pax_Total": "-"}]
        acm = [{"AIRPORT": "SYDNEY", "Year_Ended_June": "2024", "Acm_Total": "300104"}]
        y = TR.airport_years(pax, acm)[2024]
        self.assertNotIn("TOTAL AUSTRALIA", y)
        self.assertEqual(y["SYDNEY"], {"pax": 40567873, "pax_intl": 15847476, "acm": 300104})
        self.assertEqual(y["ARMIDALE"], {"pax": 105691, "pax_intl": None, "acm": None})   # "-" → null, never 0

    def test_intl_freight_financial_year(self):
        rows = [{"Year": "2023", "Month_num": "6", "AustralianPort": "Sydney", "Freight_Total_(tonnes)": "5"},
                {"Year": "2023", "Month_num": "7", "AustralianPort": "Sydney", "Freight_Total_(tonnes)": "10"},
                {"Year": "2024", "Month_num": "6", "AustralianPort": "Sydney", "Freight_Total_(tonnes)": "2.5"}]
        self.assertEqual(TR.intl_freight(rows), {2023: {"Sydney": 5.0}, 2024: {"Sydney": 12.5}})

    def test_city_pairs_sorted_and_summed(self):
        rows = [{"City1": "SYDNEY", "City2": "MELBOURNE", "Year": "2023", "Month_num": "7", "Passenger_Trips": "100",
                 "Distance_GC_(km)": "706"},
                {"City1": "MELBOURNE", "City2": "SYDNEY", "Year": "2024", "Month_num": "1", "Passenger_Trips": "50",
                 "Distance_GC_(km)": "706"}]
        self.assertEqual(TR.city_pairs(rows)[2024]["MELBOURNE|SYDNEY"], {"trips": 150, "km": 706, "months": 2})

    def test_defence_component_rule(self):
        self.assertEqual(DEF.component({"army"}), "army")
        self.assertEqual(DEF.component({"navy"}), "navy")
        self.assertEqual(DEF.component({"air_force"}), "air_force")
        self.assertEqual(DEF.component({"army", "air_force"}), "joint")     # several services
        self.assertEqual(DEF.component({"dod"}), "joint")                   # Department of Defence only
        self.assertEqual(DEF.component({"navy", "army", "air_force", "dod"}), "joint")
        with self.assertRaises(ValueError):
            DEF.component({"marines"})

    def test_defence_config_inclusion(self):
        rows = DEF.read_config(DEF.CONFIG / DEF.BASES_FILE)
        self.assertEqual(len(rows), 64)
        keep, out = DEF.bases(rows)
        self.assertEqual(len(keep), 57)
        self.assertEqual({o["name"] for o in out}, DEF.OFFICES | DEF.GROUPINGS)
        self.assertEqual({k["state"] for k in keep}, {"NSW", "VIC", "QLD", "SA", "WA", "NT", "ACT"})
        loc = {r["name"] for r in DEF.read_config(DEF.CONFIG / DEF.LOCALITIES_FILE)}
        self.assertEqual(loc, {k["name"] for k in keep})   # every base has a documented locality, no extras
        basis = {r["basis"] for r in DEF.read_config(DEF.CONFIG / DEF.LOCALITIES_FILE)}
        self.assertEqual(basis, {"base", "near"})
        near = [r for r in DEF.read_config(DEF.CONFIG / DEF.LOCALITIES_FILE) if r["basis"] == "near"]
        self.assertEqual(len(near), 11)

    def test_drfa_activations(self):
        text = ("Location_Type,Location_code,agrn,hazard_type,disaster_start_date\n"
                "LGA,10050,1001,Flood,2022-01-05\n"
                "LGA,20110,1001,Flood,2022-01-04\n"          # same AGRN in a second state: counted in both
                "SAL,10050,1002,Flood,2022-02-01\n"          # suburb row: out
                "LGA,30100,1003,\"Bushfire, Storm\",2019-11-01\n"
                "LGA,30100,1004,,2020-01-01\n"               # no hazard: out
                "LGA,30100,0999,Flood,2016-01-01\n")         # before 8 Sep 2017: out
        acts = activations(text)
        self.assertEqual(acts, [{"agrn": "1001", "start": "2022-01-04", "hazard": "Flood", "states": ["1", "2"]},
                                {"agrn": "1003", "start": "2019-11-01", "hazard": "Bushfire", "states": ["3"]}])
        states, nation = disasters_blocks(acts, "2017-09-08", 2022)
        self.assertEqual(states["NSW"]["total"], 1)
        self.assertEqual(states["VIC"]["total"], 1)
        self.assertEqual(nation["total"], 2)          # each AGRN once nationally
        self.assertEqual(nation["by_year"]["2018"], 0)   # every year since, zeros kept
        self.assertEqual(sum(nation["by_year"].values()), nation["total"])
        self.assertEqual(nation["by_hazard"], {"Bushfire": 1, "Flood": 1})

    def test_gdp_volume_block(self):
        b = gdp_volume_block({"2026": 2.4, "1990": 1.0, "2027": 9.0}, 2026)
        self.assertEqual(b["series"], {"1990": 1_000_000, "2026": 2_000_000})   # $m → A$, ascending, ≤ gdp year
        self.assertEqual(b["source"], "abs_state_accounts")


class InfrastructureRulesTest(unittest.TestCase):
    def test_hub_classes(self):
        self.assertEqual(INF.hub_class(40_000_000), "L")
        self.assertEqual(INF.hub_class(10_000_000), "L")
        self.assertEqual(INF.hub_class(9_999_999), "M")
        self.assertEqual(INF.hub_class(1_000_000), "M")
        self.assertEqual(INF.hub_class(250_000), "S")
        self.assertEqual(INF.hub_class(100_000), "N")
        self.assertIsNone(INF.hub_class(73_539))
        self.assertIsNone(INF.hub_class(None))
        self.assertEqual([lo for _, lo in INF.HUBS], [lo for _, lo in K.AU_M4_HUBS])   # builder and check agree

    def test_ga_matching(self):
        t = lambda n, c: {"name": n, "code": c}  # noqa: E731
        ga = [t("Brisbane-Archerfield", "YBAF"), t("Brisbane", "BNE"), t("Melbourne - Terminal 4", "MEL"),
              t("Melbourne-Essendon", "MEB"), t("Cairns International", "CNS"), t("Williamtown", "NTL"),
              t("Sydney (Kingsford Smith) - Terminal 1", "SYD"), t("Sydney Metro Bankstown", "BWU")]
        codes = lambda n: [m["code"] for m in INF.ga_matches(n, ga)]  # noqa: E731
        self.assertEqual(codes("BRISBANE"), ["BNE"])
        self.assertEqual(codes("MELBOURNE"), ["MEL"])
        self.assertEqual(codes("CAIRNS"), ["CNS"])
        self.assertEqual(codes("NEWCASTLE"), ["NTL"])      # alias: BITRE names the town, GA the airport
        self.assertEqual(codes("SYDNEY"), ["SYD"])
        self.assertEqual(codes("MORANBAH"), [])

    def test_title(self):
        self.assertEqual(INF.title("AYERS ROCK"), "Ayers Rock")


@unittest.skipUnless((WEB / "infrastructure.json").exists(), "no M4 data in web/data")
class CommittedM4DataTest(unittest.TestCase):
    """The committed AU M4 files pass check_au_m4 and match the decisions."""

    @classmethod
    def setUpClass(cls):
        load = lambda n: json.loads((WEB / n).read_text())  # noqa: E731
        cls.docs = {n: load(n) for n in ("world.json", "cities.json", "states.json", "nation.json", "lenses.json",
                                         "citizens.json", "sources.json", "infrastructure.json", "trade.json",
                                         "military.json")}
        cls.ctx = K.check_world(K.Report(quiet=True), cls.docs["world.json"])

    def test_check_passes(self):
        r = K.Report(quiet=True)
        K.check_au_m4(r, self.docs, self.ctx)
        self.assertEqual([m for lvl, m in r.lines if lvl == "FAIL"], [])

    def test_counts(self):
        inf, tr, mil = self.docs["infrastructure.json"], self.docs["trade.json"], self.docs["military.json"]
        self.assertEqual(len(inf["airports"]), 48)
        self.assertEqual(sum(a["hub"] is None for a in inf["airports"]), 1)    # Wellcamp: freight-only
        self.assertTrue(all(p["tons"] is None and p["rank"] is None for p in inf["ports"]))
        self.assertGreaterEqual(len(inf["ports"]), 41)
        self.assertEqual({r["top_mode"] for r in tr["routes"]}, {"air"})
        self.assertTrue(all(r["volume"] >= 250_000 for r in tr["routes"]))
        self.assertEqual(len(mil["installations"]), 57)
        self.assertEqual(next(a for a in inf["airports"] if a["city"] == "Canberra")["id"], "CBR")
        air = {a["id"]: a for a in inf["airports"]}
        self.assertEqual((air["x-moranbah"]["cell"], air["x-moranbah"]["point_basis"]), (5734, "official"))  # airfield
        self.assertEqual((air["x-olympic-dam"]["cell"], air["x-olympic-dam"]["point_basis"]), (8347, "locality"))
        self.assertEqual(sum(1 for b in mil["installations"] if b["locality"] == "Derby"), 1)   # RAAF Curtin
        self.assertTrue(all(not b["locality"].endswith(")") for b in mil["installations"]))

    def test_sources_used_for(self):
        by = {s["id"]: s for s in self.docs["sources.json"]}
        self.assertIn("Commerce: major air passenger routes (trade.json)", by["bitre_domestic_city_pairs"]["used_for"])
        self.assertTrue(by["defence_bases"]["used_for"][0].startswith("Military:"))
        for s in self.docs["sources.json"]:   # human-readable dates in vintages and titles; machine fields stay ISO
            for k in ("vintage", "title"):
                self.assertNotRegex(str(s.get(k) or ""), r"\d{4}-\d{2}-\d{2}|\d{4}-Q\d", f"{s['id']} {k}")
        self.assertIn("no file", by["lng_plants"]["description"])
        self.assertIn("≈", by["lng_plants"]["description"])
        for sid in ("nemweb_registration", "wem_facilities"):
            self.assertNotIn("UNVERIFIED", by[sid]["license"])
            self.assertIn("AEMO confirms its general permission", by[sid]["license"])


if __name__ == "__main__":
    unittest.main()
