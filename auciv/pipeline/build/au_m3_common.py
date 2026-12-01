"""Helpers shared by the AU M3 builders (resources, wonders, districts): placing lon/lat points on the AU hex grid and
the footprint `cbsa` rule. Not a builder (no build()), so the registry ignores it.
"""

from __future__ import annotations

import json
import re

from ..core.geo import MapProjection
from ..core.hexgrid import HexGrid
from ..core.paths import WEB_DATA


def load_web(name: str):
    return json.loads((WEB_DATA / name).read_text())


class Grid:
    """world.json geometry: lon/lat → map km → cell, land tests and ring searches."""

    def __init__(self, world: dict):
        p = world["projection"]
        self.proj = MapProjection(**{k: p[k] for k in ("min_x", "max_y", "margin", "lat1", "lat2", "lat0", "lon0")})
        self.grid = HexGrid(**world["grid"])
        self.owner, self.water = world["owner"], world["water"]
        self.states = [s["abbr"] for s in world["states"]]
        self.county = world.get("county") or []
        self.counties = world.get("counties") or []

    def xy(self, lon: float, lat: float) -> tuple[float, float]:
        return self.proj(lon, lat)

    def land(self, c: int) -> bool:
        return 0 <= c < len(self.owner) and self.owner[c] >= 0

    def nearest(self, cell: int, ok, rings: int | None) -> int:
        """`cell` if ok, else the nearest cell (ring by ring, then by distance to `cell`'s centre) that is; -1 if none
        within `rings` (None = any distance)."""
        if cell < 0:
            return -1
        if ok(cell):
            return cell
        seen, ring, n = {cell}, [cell], 0
        cx, cy = self.grid.center(*self.grid.col_row(cell))
        while ring and (rings is None or n < rings):
            n += 1
            nxt = []
            for c in ring:
                for m in self.grid.neighbours(c):
                    if m >= 0 and m not in seen:
                        seen.add(m)
                        nxt.append(m)
            hits = [c for c in nxt if ok(c)]
            if hits:
                return min(hits, key=lambda c: ((self.grid.center(*self.grid.col_row(c))[0] - cx) ** 2
                                                + (self.grid.center(*self.grid.col_row(c))[1] - cy) ** 2, c))
            ring = nxt
        return -1

    def place(self, lon: float, lat: float, rings: int | None = 1, offshore: bool = False):
        """(x, y, cell): an AU land cell at the point, else the nearest within `rings`; offshore: the cell at the
        point whatever it is. cell -1 when there is none (off the grid or too far from land)."""
        x, y = self.xy(lon, lat)
        c = self.grid.cell_at(x, y)
        if offshore:
            return round(x, 1), round(y, 1), c
        return round(x, 1), round(y, 1), self.nearest(c, self.land, rings)

    def state_of(self, cell: int) -> str | None:
        return self.states[self.owner[cell]] if self.land(cell) else None

    def sa2_of(self, cell: int) -> str | None:
        if 0 <= cell < len(self.county) and self.county[cell] >= 0:
            return self.counties[self.county[cell]]["geoid"]
        return None


def city_lookup(cities: list[dict]):
    """cell → city id by the AU M3 `cbsa` rule: the city whose footprint holds the cell by the 4-of-7 majority (a
    footprint cell that is not the city's own cell), else the city whose own cell it is, else None."""
    foot, own = {}, {}
    for c in cities:
        for cell in c.get("footprint") or []:
            if cell != c["cell"]:
                foot[cell] = c["id"]
        own.setdefault(c["cell"], c["id"])
    for c in cities:  # a city's own cell is in its footprint unless a neighbour holds it by majority
        foot.setdefault(c["cell"], c["id"])
    return lambda cell: foot.get(cell, own.get(cell))


def slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def unique_ids(items: list[dict]) -> None:
    """Make item `id`s unique by appending -2, -3 … to repeats (in list order)."""
    seen: dict[str, int] = {}
    for it in items:
        base = it["id"]
        n = seen.get(base, 0) + 1
        seen[base] = n
        if n > 1:
            it["id"] = f"{base}-{n}"
