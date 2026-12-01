"""Regenerate tests/fixtures/m2_lenses_fixture/, the hand-made AU M2 fixture (FAKE values).

    uv run python tests/make_m2_fixture.py

The fixture follows docs/DATA_CONTRACTS.md "AU M2" so the front end can build the lens dock, legend, hex tooltip and
the City View member-SA2 table before the real SA2 data exists. **Every statistic in it is invented**: hex values are a
smooth made-up function of the distance to the nearest city plus a fixed hash wobble, and the SA2 people and incomes
are round numbers. Real parts: the AU grid and land cells (committed world.json), the city cells (committed
cities.json), and the 10 SA2 codes, names and ABS areas (ASGS 2021 SA2_GEN, queried 2026-12-01). Never copy these
files to web/data/. test_m2_fixture checks them against the contract.

Four lenses, one per kind: density (int, log, estimate), bachelors (pct), irsd (index), faith_tradition (category).
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from pipeline.build.lenses import DOMAIN_NOTE, percentile_domain  # noqa: E402
from pipeline.core.hexgrid import HexGrid  # noqa: E402

OUT = Path(__file__).parent / "fixtures" / "m2_lenses_fixture"
WEB = ROOT / "web" / "data"
FIXTURE = "FIXTURE: hand-made fake values for front-end development (tests/make_m2_fixture.py). Not real data."
FAKE = "FIXTURE (fake values). "
YEAR = 2025

FAITH_CATEGORIES = [
    ("catholic", "Catholic", "#e3b23c", "The Catholic Church."),
    ("anglican", "Anglican", "#4f7cc0", "The Anglican Church of Australia."),
    ("uniting", "Uniting Church", "#8a5bb5", "The Uniting Church in Australia."),
    ("other_christian", "Other Christian", "#c8643b",
     "Presbyterian and Reformed, Baptist, Pentecostal, Lutheran and every other Christian group, incl. not further defined."),
    ("orthodox", "Orthodox", "#2f9e95", "Eastern and Oriental Orthodox churches."),
    ("islam", "Islam", "#5f9e3f", "Islam."),
    ("buddhism", "Buddhism", "#e88fb0", "Buddhism."),
    ("hinduism", "Hinduism", "#b8326a", "Hinduism."),
    ("other", "Other religions", "#9a9aa8",
     "Judaism, Sikhism, Australian Aboriginal Traditional Religions and other religions."),
]
FAITH_WEIGHTS = [40, 25, 8, 12, 4, 4, 3, 2, 2]  # fake mix for the hash pick

# (code, ABS name, ABS area_albers_sqkm) — real; city id from cities.json; fake people and income.
SA2 = [
    ("318021467", "Aitkenvale", 3.3069, "3017", 5100, 74800),
    ("318021468", "Annandale (Qld)", 18.8364, "3017", 8900, 112300),
    ("318021469", "Belgian Gardens - Pallarenda", 39.829, "3017", 4300, 98500),
    ("318021470", "Bohle Plains", 100.0626, "3017", 7200, 121700),
    ("318021471", "Condon - Rasmussen", 46.1617, "3017", 9600, 81200),
    ("801011001", "Aranda", 1.5631, "8ACTE", 2700, 152900),
    ("801011002", "Belconnen", 4.4261, "8ACTE", 6300, 99600),
    ("801011003", "Bruce", 5.7975, "8ACTE", 8100, 113400),
    ("801011004", "Charnwood", 1.8559, "8ACTE", 3500, 104800),
    ("801011005", "Cook", 1.5831, "8ACTE", 3000, 141200),
]

METHOD = (FAKE + "Each hex is sampled at 7 points. An SA2 covering some of them is assumed to cover that share of the "
          "hex and gives it that share of its people (ERP at 30 June 2025); an SA2 that no point hits (most inner-city "
          "SA2s) gives all its people to the hex holding its centre. Density is people ÷ the hex's land area; other "
          "lenses are the people-weighted mean of the hex's SA2s. Census 2021 counts are randomly adjusted by the ABS "
          "to protect privacy, so small areas are approximate.")


def wobble(i: int, salt: int) -> float:
    """A fixed pseudo-random number in [0, 1) per cell (no RNG state, so the fixture is reproducible)."""
    return ((i * 2654435761 + salt * 40503) % 1_000_003) / 1_000_003


def dens_round(v: float) -> float:
    return round(v, 2 if v < 10 else 1)


def main() -> None:
    world = json.loads((WEB / "world.json").read_text())
    cities = json.loads((WEB / "cities.json").read_text())
    grid = HexGrid(**world["grid"])
    owner = world["owner"]
    n = grid.size
    hex_area = 1.5 * math.sqrt(3) * grid.radius ** 2
    at = lambda i: grid.center(i % grid.cols, i // grid.cols)
    centres = [at(c["cell"]) for c in cities]
    city_cell = {c["id"]: c["cell"] for c in cities}

    residents, density, bach, irsd, faith = ([None] * n for _ in range(5))
    for i in range(n):
        if owner[i] < 0:
            continue
        x, y = at(i)
        d = min(math.hypot(x - cx, y - cy) for cx, cy in centres)
        people = round(hex_area * (400 * math.exp(-d / 20) + 0.3 * wobble(i, 1)))
        residents[i] = people
        density[i] = dens_round(people / hex_area)
        bach[i] = round(0.12 + 0.28 * math.exp(-d / 120) + 0.05 * wobble(i, 2), 3)
        irsd[i] = round(880 + 170 * math.exp(-d / 200) + 40 * wobble(i, 3))
        t, acc = wobble(i, 4) * sum(FAITH_WEIGHTS), 0
        for k, wgt in enumerate(FAITH_WEIGHTS):
            acc += wgt
            if t < acc:
                faith[i] = k
                break

    def lens(lid, group, name, icon, emoji, unit, fmt, scale, ramp, hib, source, desc, values, note=None,
             national=None, estimate=False, categories=None):
        out = {"id": lid, "group": group, "name": name, "icon": icon, "emoji": emoji, "unit": unit, "format": fmt,
               "scale": scale}
        if categories:
            out["categories"] = categories
            out["domain"] = [0, len(categories) - 1]
            out["description"] = FAKE + desc
        else:
            out["domain"] = percentile_domain(values, scale == "log")
            out["description"] = FAKE + desc + DOMAIN_NOTE
        out.update({"ramp": ramp, "higher_is": hib, "source": source, "note": note, "estimate": estimate,
                    "national": national, "values": values})
        return out

    deciles = [880, 920, 950, 975, 1000, 1020, 1040, 1060, 1085]  # fake cut points
    cats = [{"id": i, "name": nm, "color": col, "description": ds} for i, nm, col, ds in FAITH_CATEGORIES]
    lenses_doc = {
        "_fixture": FIXTURE,
        "vintage": "Census 2021 (SA2) · ERP 2025",
        "method": METHOD,
        "groups": [{"id": "people", "name": "People"}, {"id": "prosperity", "name": "Prosperity"},
                   {"id": "knowledge", "name": "Knowledge"}, {"id": "faith", "name": "Faith"}],
        "lenses": [
            lens("density", "people", "Population", "l-people", "👥", "people / km²", "int", "log",
                 ["#1b1035", "#4b2377", "#9a3b8a", "#e0645e", "#f9b24a", "#fff3a8"], "neutral", "abs_erp_regional",
                 "Residents per km² of land: each SA2's people (ERP at 30 June 2025) spread over its hexes by area share.",
                 density, national={"value": 3.4, "label": "Australia", "basis": "published"}, estimate=True),
            lens("irsd", "prosperity", "Disadvantage (SEIFA IRSD)", "l-irsd", "⚖️",
                 "IRSD score: higher = less disadvantaged", "index",
                 "linear", ["#3a1c0b", "#7a4413", "#b8781f", "#e3b23c", "#f6e27f", "#fffbe0"], "good",
                 "abs_seifa_2021_sa2",
                 "ABS SEIFA 2021 Index of Relative Socio-economic Disadvantage score of the SA2s in each hex, weighted "
                 "by people. Higher means less disadvantaged.", irsd,
                 note="Higher score = less disadvantaged. An area index, not a poverty rate.",
                 national={"value": 1000, "label": "Australia", "basis": "definition"}),
            lens("bachelors", "knowledge", "Degrees", "l-degrees", "🎓",
                 "adults 25+ with a bachelor degree or higher", "pct", "linear",
                 ["#08203e", "#0f4c81", "#2a7fc1", "#5fa8e0", "#a6d1f2", "#eaf5ff"], "good", "abs_census_gcp_2021",
                 "Share of people aged 25 and over whose highest non-school qualification is a bachelor degree or "
                 "higher (Census 2021).", bach, national={"value": 0.27, "label": "Australia", "basis": "published"}),
            lens("faith_tradition", "faith", "Largest religion", "l-faith-tradition", "⛪", "largest religious group",
                 "category", "linear", [c["color"] for c in cats], "neutral", "abs_census_gcp_2021",
                 "The religious group with the most people among those stating a religion (Census 2021), summed over "
                 "the SA2s in the hex by area share. No religion is not a category.", faith,
                 note="Self-reported affiliation on an optional question, not attendance; can be a plurality of a "
                 "small share.", national={"value": 0, "label": "Australia", "basis": "published"}, categories=cats),
        ],
        "residents": {
            "values": residents, "year": YEAR, "source": "abs_erp_regional", "estimate": True,
            "rule": FAKE + "ERP at 30 June 2025 of each SA2, spread over hexes by area share (7 sample points); SA2s "
            "no point hits go to the hex holding their centre.",
        },
    }

    next(l for l in lenses_doc["lenses"] if l["id"] == "irsd")["deciles"] = deciles
    lenses = lenses_doc
    fields = [
        ("geoid", "SA2 code", "text", None, "abs_sa2_2021", "ASGS 2021 SA2 code (9 digits)."),
        ("name", "Name", "text", None, "abs_sa2_2021", "ABS SA2 name."),
        ("state", "State", "text", None, "abs_sa2_2021", "Postal abbreviation of the SA2's state or territory."),
        ("population", "People", "int", "people", "abs_erp_regional", FAKE + "ERP at 30 June 2025."),
        ("land_km2", "Area", "km2", "km²", "abs_sa2_2021", "ABS area (area_albers_sqkm), including inland water."),
        ("density", "Density", "float", "people / km²", "abs_erp_regional", FAKE + "population ÷ land_km2."),
        ("income", "Income", "usd", "median household income, $ / year", "abs_census_gcp_2021",
         FAKE + "Census 2021 median total household income, $/week × 52."),
        ("cbsa", "City", "text", None, "abs_m1_city_set", "The cities.json id whose counties list this SA2, or null."),
        ("cell", "Cell", "int", None, "abs_sa2_2021", "The AU land cell holding the SA2's representative point."),
        ("irsd", "IRSD", "index", "IRSD score", "abs_seifa_2021_sa2", FAKE + "SEIFA 2021 IRSD score."),
        ("irsd_decile", "IRSD decile", "int", "decile", "abs_seifa_2021_sa2", FAKE + "Decile within Australia."),
    ]
    state = {"3": "QLD", "8": "ACT"}
    rows = []
    for code, name, area, city, pop, inc in SA2:
        area = round(area, 2 if area < 10 else 1)
        score = round(900 + inc / 1000, 1)
        rows.append([code, name, state[code[0]], pop, area, dens_round(pop / area), inc, city, city_cell[city],
                     score, 1 + sum(1 for d in deciles if d <= score)])
    counties = {
        "_fixture": FIXTURE,
        "vintage": f"Census 2021 · ERP {YEAR}",
        "fields": [{"key": k, "label": lb, "format": f, "unit": u, "higher_is": "neutral", "source": s,
                    "description": d} for k, lb, f, u, s, d in fields],
        "columns": [f[0] for f in fields],
        "rows": rows,
    }
    for c in counties["fields"]:
        if c["key"] in ("income", "irsd"):
            c["higher_is"] = "good"

    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "lenses.json").write_text(json.dumps(lenses, ensure_ascii=False, separators=(",", ":")) + "\n")
    (OUT / "counties.json").write_text(json.dumps(counties, ensure_ascii=False, indent=1) + "\n")
    for p in sorted(OUT.glob("*.json")):
        print(f"  {p.relative_to(ROOT)}  {p.stat().st_size:,} bytes")


if __name__ == "__main__":
    main()
