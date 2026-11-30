"""Australia, milestone M0: the core files the app needs, with no US data and no invented numbers.

The US builders (cities, states, lenses, resources, counties and the optional map layers) are US-only
(`REGIONS = {"us"}`). In the AU region this builder writes contract-valid stand-ins instead (docs/DATA_CONTRACTS.md
"Australian region (AU)"):

* states.json: the 8 states and territories with names, postal abbreviations, label anchors and land-cover shares
  from world.json; every statistic null until M1 (ABS Census 2021);
* nation.json: the economic shape with null values; the five yield definitions, marked pending;
* cities.json `[]`, lenses.json with no lenses, resources.json with no types or items;

and removes US-only files (counties.json and the optional layers) left in web/data by an earlier US build, so the
browser never draws US data on the Australian grid.
"""

from __future__ import annotations

from ..core.paths import WEB_DATA
from ..core.hexgrid import HexGrid
from ..core.store import load_interim, write_web
from .states import label_anchor
from .yields import YIELDS

REQUIRES = ["_world", "abs_ste_2021"]
PRODUCES = ["states.json", "nation.json", "cities.json", "lenses.json", "resources.json"]
REGIONS = {"au"}

# Written only by US builders; an AU build must not leave them behind.
US_ONLY_FILES = ["counties.json", "citizens.json", "districts.json", "infrastructure.json", "trade.json",
                 "military.json", "wonders.json", "disasters.json"]
PCT_KEYS = ["forest", "crop", "grass", "shrub", "wetland", "developed"]
PENDING = "ABS Census 2021 (pending: milestone M1)"
NULL_ECON = {
    "population": None, "employed": None, "yields": None, "jobs": {}, "median_income": None, "median_rent": None,
    "home_value": None, "unemployment": None, "rent_burden": None, "gdp": None, "gdp_year": None,
    "growth": None, "growth_years": None,
}


def null_economy() -> dict:
    return {**NULL_ECON, "yields": {y["key"]: None for y in YIELDS}, "jobs": {}}


def land_shares(world: dict, s: int) -> dict | None:
    """Mean world `pct` (0..100) over the state's cells with land-cover samples, as 0..1 fractions (AU keys)."""
    pct, cover, owner = world.get("pct"), world.get("cover"), world["owner"]
    cells = [i for i, o in enumerate(owner) if o == s and cover[i]]
    if not pct or not cells:
        return None
    return {k: round(sum(pct[k][i] for i in cells) / len(cells) / 100, 3) for k in PCT_KEYS}


def state_rows(world: dict, ste: list[dict]) -> list[dict]:
    grid = HexGrid(**world["grid"])
    meta = {s["fips"]: s for s in ste}
    rows = []
    for i, fips in enumerate(world["states"]):
        m = meta[fips]
        rows.append({
            "fips": fips, "abbr": m["abbr"], "name": m["name"], **null_economy(),
            "ranks": {y["key"]: None for y in YIELDS},
            "label": label_anchor(grid, world["owner"], i, m["name"]),
            "land": land_shares(world, i),
            "energy": None,
        })
    return rows


def nation_doc() -> dict:
    yields = [
        {k: y[k] for k in ("key", "icon", "emoji", "label", "color", "unit")}
        | {"description": f"Not yet available for Australia: {y['label']} arrives with the ABS Census 2021 data "
                          "(milestone M1)."}
        for y in YIELDS
    ]
    return {"vintage": PENDING, "year": 2021, "gdp_vintage": None, "nation": null_economy(), "yields": yields,
            "industries": {}}


def build() -> None:
    world = load_interim("_world")
    if world.get("region") != "au":
        raise RuntimeError(f"_world is for region {world.get('region', 'us')!r}; rebuild world for AU first")
    states = state_rows(world, load_interim("abs_ste_2021")["states"])
    write_web("states.json", states)
    write_web("nation.json", nation_doc())
    write_web("cities.json", [])
    write_web("lenses.json", {"vintage": "No lenses yet (small-area data: milestone M2)", "groups": [], "lenses": []})
    write_web("resources.json", {
        "types": [], "items": [],
        "summary": {"note": "No resources are mapped for Australia yet (milestone M3).", "national": {}, "states": {}},
    })
    removed = []
    for name in US_ONLY_FILES:
        p = WEB_DATA / name
        if p.exists():
            p.unlink()
            removed.append(name)
    print(f"    {len(states)} states and territories (statistics null until M1); placeholders for cities, nation, "
          f"lenses, resources" + (f"; removed US-only {', '.join(removed)}" if removed else ""))
