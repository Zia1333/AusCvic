"""Australia, milestone M4: military.json = the bases named in Defence's Base induction directory (a dated hand
transcription), one site per base with its service branch, at the ABS locality point (≈). Nothing more: no units,
capabilities, personnel or areas (user decision). docs/DATA_CONTRACTS.md "AU M4" › military.json.
"""

from __future__ import annotations

import re

from ..core.store import load_interim, write_web
from ..sources.au_defence import CONFIG, LOCALITIES_FILE, read_config
from .au_m3_common import Grid, city_lookup, load_web, slug

REQUIRES = ["world.json", "cities.json", "defence_bases", "abs_sal_points"]
PRODUCES = ["military.json"]
REGIONS = {"au"}

SITE_RINGS = 2
COMPONENTS = [("army", "Army"), ("navy", "Navy"), ("air_force", "Air Force"), ("joint", "Joint")]


def build() -> None:
    world, cities = load_web("world.json"), load_web("cities.json")
    g = Grid(world)
    cbsa_of = city_lookup(cities)
    src = load_interim("defence_bases")
    sal = load_interim("abs_sal_points")["points"]
    loc = {r["name"].strip(): r for r in read_config(CONFIG / LOCALITIES_FILE)}
    items, unplaced = [], []
    for b in src["bases"]:
        row = loc.get(b["name"])
        p = sal.get(row["sal_name"].strip()) if row else None
        if p is None:
            unplaced.append(f"{b['name']} ({'no locality row' if not row else 'locality not in SAL: ' + row['sal_name']})")
            continue
        x, y, cell = g.place(p["lon"], p["lat"], rings=SITE_RINGS)
        if cell < 0:
            unplaced.append(f"{b['name']} (no AU land hex within {SITE_RINGS} hexes)")
            continue
        items.append({"id": slug(b["name"]), "name": b["name"], "component": b["component"],
                      "joint": b["component"] == "joint", "status": "act", "tier": "major",
                      "x": x, "y": y, "cell": cell, "point_basis": "locality", "estimates": ["point"],
                      "locality": re.sub(r" \([^)]*\)$", "", row["sal_name"].strip()),   # "Derby (WA)" → "Derby"
                      "county": g.sa2_of(cell), "cbsa": cbsa_of(cell), "state": b["state"],
                      "source": "defence_bases", "ref": src["url"]})
    order = [c for c, _ in COMPONENTS]
    items.sort(key=lambda it: (order.index(it["component"]), it["name"]))
    if len({it["id"] for it in items}) != len(items):
        raise ValueError("duplicate base ids")
    excluded = ", ".join(e["name"] for e in src["excluded"])
    placed = {it["name"] for it in items}
    n_near = sum(1 for n, r in loc.items() if n in placed and r["basis"].strip() == "near")
    n_base = len(placed) - n_near
    doc = {
        "version": 1,
        "vintage": src_vintage(),
        "sources": ["defence_bases", "abs_sal_points"],
        "rule": "Bases and establishments named in the Department of Defence's Base induction directory, one site per "
                "base, with the service it belongs to. Offices and regional groupings are left out.",
        "rules": {
            "installations": f"Every entry of Defence's Base induction directory (read 1 Dec 2026), one site per named "
                             f"base or establishment. Left out: {excluded} (offices, or groupings of several places). "
                             "Branch: the one service the directory lists the base under; Joint when it lists several "
                             "services or only the Department of Defence.",
            "points": f"Each base at the ABS point (area centroid) of a suburb or locality (its locality): its own "
                      f"locality for {n_base} bases, the nearest named locality or the town it is known by for "
                      f"{n_near} (a documented table). Approximate (≈), not the base boundary."
                      + (f" Not placed: {'; '.join(unplaced)}." if unplaced else ""),
        },
        "caveats": "Shows only that a base exists and which service it belongs to: no units, capabilities or "
                   "personnel. Positions are locality centroids (≈), not base boundaries.",
        "components": [{"id": i, "name": n} for i, n in COMPONENTS],
        "installations": items,
    }
    write_web("military.json", doc)
    by = {c: sum(it["component"] == c for it in items) for c in order}
    print(f"    {len(items)} bases {by}" + (f"; not placed: {unplaced}" if unplaced else ""))


def src_vintage() -> str:
    return "Department of Defence, Base induction directory (read 1 Dec 2026)"
