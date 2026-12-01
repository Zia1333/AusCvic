"""SA2s on the AU hex grid (docs/DATA_CONTRACTS.md "AU M2", "SA2 → hex"). A helper, not a builder.

* `hex_county` names a land cell by the SA2 giving it the most residents (world.json `county`).
* `place_sa2` samples every AU land cell at the 7 points world.py uses (centre + 6 points 60% of the way to the
  corners), finds the SA2 under each point, and gives every mapped SA2 a home cell (the cell holding its ABS SA2_PT
  point, moved to the nearest AU land cell of its state if that is water). world.py (full AU build) and
  au_lenses.py both call it, so world.json `county` and the lens weights always agree.
* `spread_weights` turns the samples into each cell's SA2 parts [(sa2 index, people)]: an SA2 hit by h of its H
  sample points gives P·h/H people to each cell it hits; an SA2 hit by none gives all of P to its home cell.

`uv run python -m pipeline.build.au_sa2` writes the SA2 list into an existing AU web/data/world.json (`counties`,
`county`) without rebuilding the terrain, for checkouts that lack the M0 raw inputs. Every other key is kept.
"""

from __future__ import annotations

import json
import math
from collections import Counter

from ..core.geo import MapProjection, Shape, ShapeIndex
from ..core.hexgrid import HexGrid
from ..core.paths import WEB_DATA
from ..core.store import atomic_write_text, load_interim
from ..sources.abs_asgs import STE_ABBR
from .cities import nearest_land

JERVIS_BAY = "901031003"  # STE 9 (Other Territories) but on the map, counted with NSW as for ownership
OTHER_TERRITORIES = "9"


def sample_offsets(radius: float) -> list[tuple[float, float]]:
    """The 7 sample points of a hex relative to its centre (identical to world.py's ownership samples)."""
    return [(0.0, 0.0)] + [
        (0.6 * radius * math.cos(math.radians(60 * k - 30)), 0.6 * radius * math.sin(math.radians(60 * k - 30)))
        for k in range(6)
    ]


def state_fips_of(sa2: dict) -> str:
    """The world.json state (fips) an SA2 counts with: its STE, Jervis Bay → NSW."""
    return "1" if sa2["code"] == JERVIS_BAY else sa2["ste"]


def state_abbr(sa2: dict) -> str:
    return "NSW" if sa2["ste"] == OTHER_TERRITORIES and sa2["code"] == JERVIS_BAY else STE_ABBR.get(sa2["ste"], "")


def world_frame(world: dict) -> tuple[HexGrid, MapProjection, list[int], list[str]]:
    """Grid, projection, owner and state fips from a world.json document (or the _world interim's equivalents)."""
    p = world["projection"]
    proj = MapProjection(**{k: p[k] for k in ("min_x", "max_y", "margin", "lat1", "lat2", "lat0", "lon0")})
    return HexGrid(**world["grid"]), proj, world["owner"], [s["fips"] if isinstance(s, dict) else s
                                                             for s in world["states"]]


def place_sa2(grid: HexGrid, proj: MapProjection, owner: list[int], state_fips: list[str], sa2: list[dict],
              width: float | None = None, height: float | None = None) -> dict:
    """{"sa2": mapped SA2 records (code order), "excluded": [code name], "samples": per cell [7 indices | -1] ([] off
    AU land), "county": per cell (index at the centre or -1), "home": per mapped SA2 its home cell}."""
    width = width if width is not None else grid.cols * grid.radius * math.sqrt(3)
    height = height if height is not None else grid.rows * grid.radius * 1.5
    state_index = {f: k for k, f in enumerate(state_fips)}
    mapped, excluded, home = [], [], []
    for s in sa2:
        x, y = proj(*s["pt"])
        cell = grid.cell_at(x, y) if 0 <= x <= width and 0 <= y <= height else -1
        if cell >= 0 and owner[cell] < 0:  # a coastal point on water: the nearest land cell of its state
            fips = "1" if s["code"] == JERVIS_BAY else s["ste"]
            cell = nearest_land(grid, owner, cell, x, y, state_index.get(fips, -1))
        # Off the map: Other Territories (except Jervis Bay), points outside the grid, and islands more than
        # nearest_land's 8 rings from the mainland or Tasmania (Lord Howe Island).
        if s["ste"] == OTHER_TERRITORIES and s["code"] != JERVIS_BAY or cell < 0:
            excluded.append(f"{s['code']} {s['name']}")
            continue
        mapped.append(s)
        home.append(cell)
    index = ShapeIndex([Shape([[proj(lon, lat) for lon, lat in r] for r in s["rings"]]) for s in mapped], cell_km=60)
    offsets = sample_offsets(grid.radius)
    samples: list[list[int]] = [[] for _ in range(grid.size)]
    county = [-1] * grid.size
    for i in range(grid.size):
        if owner[i] < 0:
            continue
        cx, cy = grid.center(*grid.col_row(i))
        samples[i] = [index.locate(cx + dx, cy + dy) for dx, dy in offsets]
        county[i] = samples[i][0]
    return {"sa2": mapped, "excluded": excluded, "samples": samples, "county": county, "home": home}


def spread_weights(samples: list[list[int]], home: list[int], people: list[float | None]) -> list[list[tuple[int, float]]]:
    """Per cell, its SA2 parts [(sa2 index, people)] (see the module docstring). SA2s with people None are skipped."""
    hits = Counter(k for s in samples for k in s if k >= 0)
    parts: list[list[tuple[int, float]]] = [[] for _ in samples]
    for i, s in enumerate(samples):
        for k, h in sorted(Counter(k for k in s if k >= 0).items()):
            if people[k] is not None:
                parts[i].append((k, people[k] * h / hits[k]))
    for k, cell in enumerate(home):
        if not hits[k] and people[k] is not None and cell >= 0:
            parts[cell].append((k, float(people[k])))
    return parts


def main_state(parts: list[tuple[int, float]], sa2_fips: list[str], owner_fips: str | None) -> str | None:
    """The state (fips) whose SA2s give the cell the most residents; ties go to the owner state, then the lower
    fips; None if the cell has no residents."""
    by_state: dict[str, float] = {}
    for k, p in parts:
        if p > 0:
            by_state[sa2_fips[k]] = by_state.get(sa2_fips[k], 0.0) + p
    if not by_state:
        return None
    return min(by_state, key=lambda f: (-by_state[f], f != owner_fips, f))


def hex_county(samples: list[list[int]], parts: list[list[tuple[int, float]]], owner: list[int],
               sa2_fips: list[str] | None = None, state_fips: list[str] | None = None) -> list[int]:
    """world.json `county` (AU): per land cell, the SA2 giving it the most residents among the SA2s of the state that
    gives it the most residents (`main_state`), so a border hex full of Canberrans is named by an ACT SA2 even if NSW
    owns it. A cell with no residents takes the SA2 with the most of its 7 sample points, the owner state's first;
    else -1. Ties go to the lower SA2 index (code order). Without state lists, states are ignored."""
    out = [-1] * len(owner)
    states = sa2_fips is not None and state_fips is not None
    for i, o in enumerate(owner):
        if o < 0:
            continue
        people: dict[int, float] = {}
        for k, p in parts[i]:
            if p > 0:
                people[k] = people.get(k, 0.0) + p
        if people:
            main = main_state(parts[i], sa2_fips, state_fips[o]) if states else None
            pool = [k for k in people if main is None or sa2_fips[k] == main]
            out[i] = min(pool, key=lambda k: (-people[k], k))
            continue
        hits = Counter(k for k in samples[i] if k >= 0)
        own = Counter({k: n for k, n in hits.items() if states and sa2_fips[k] == state_fips[o]})
        pick = own or hits
        if pick:
            out[i] = min(pick, key=lambda k: (-pick[k], k))
    return out


def sa2_people(codes: list[str], erp: dict, year: str | None = None) -> list[int | None]:
    """ERP of each SA2 at `year` (default: the latest year in the abs_erp_regional interim)."""
    year = str(year or max(int(y) for y in erp["years"]))
    return [None if (v := (erp["sa2"].get(c) or {}).get(year)) is None else int(v) for c in codes]


def patch_world(web_dir=WEB_DATA) -> None:
    """Write `counties` and `county` into the AU world.json in place (see the module docstring)."""
    path = web_dir / "world.json"
    world = json.loads(path.read_text())
    if world.get("region") != "au":
        raise SystemExit("world.json is not the AU region")
    grid, proj, owner, fips = world_frame(world)
    res = place_sa2(grid, proj, owner, fips, load_interim("abs_sa2_2021")["sa2"], world["width"], world["height"])
    year = json.loads((web_dir / "nation.json").read_text()).get("year")
    people = sa2_people([s["code"] for s in res["sa2"]], load_interim("abs_erp_regional"), year)
    world["counties"] = [{"geoid": s["code"], "name": s["name"]} for s in res["sa2"]]
    world["county"] = hex_county(res["samples"], spread_weights(res["samples"], res["home"], people), owner,
                                 [state_fips_of(s) for s in res["sa2"]], fips)
    text = json.dumps(world, separators=(",", ":"), allow_nan=False)
    atomic_write_text(path, text)
    land = sum(1 for o in owner if o >= 0)
    print(f"    world.json: {len(world['counties'])} SA2s, {sum(1 for c in world['county'] if c >= 0)} of {land} land "
          f"cells named by their main SA2; excluded {', '.join(res['excluded'])} ({len(text) / 1e3:.0f} kB)")


if __name__ == "__main__":
    patch_world()
