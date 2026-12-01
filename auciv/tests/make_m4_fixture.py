"""Regenerate tests/fixtures/m4_fixture/, the hand-made AU M4 fixture (FAKE values).

    uv run python tests/make_m4_fixture.py

The fixture follows docs/DATA_CONTRACTS.md "AU M4" so the front end can build the Commerce and Military advisors and
the ports, airports, routes and forts layers before the real M4 data exists. **Every figure in it is invented**:
throughputs, passengers, movements, freight and route volumes are round made-up numbers, and every port, airport and
base name starts with "FIXTURE". Real parts: the AU grid, land and water cells, the city ids, cells and footprints
(committed world.json and cities.json), and approximate positions of a few real places so the sites land in sensible
hexes. Never copy these files to web/data/. test_m4_fixture checks them against the contract (check_au_m4).
"""

from __future__ import annotations

import heapq
import json
import math
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from pipeline.check import AU_M4_HUBS, _au_cbsa, _footprint_city  # noqa: E402
from pipeline.core.geo import MapProjection  # noqa: E402
from pipeline.core.hexgrid import HexGrid  # noqa: E402

OUT = Path(__file__).parent / "fixtures" / "m4_fixture"
WEB = ROOT / "web" / "data"
FIXTURE = "FIXTURE: hand-made fake values for front-end development (tests/make_m4_fixture.py). Not real data."
FAKE = "FIXTURE (fake values). "

world = json.loads((WEB / "world.json").read_text())
cities = json.loads((WEB / "cities.json").read_text())
proj = MapProjection(**{k: world["projection"][k] for k in ("min_x", "max_y", "margin", "lat1", "lat2", "lat0", "lon0")})
grid = HexGrid(**world["grid"])
owner, county = world["owner"], world["county"]
geoids = [c["geoid"] for c in world["counties"]]
abbrs = [s["abbr"] for s in world["states"]]
by_id = {c["id"]: c for c in cities}
FOOT, OWN = _footprint_city(cities)


def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def land_cell(x, y, rings=2):
    """The AU land cell at the point, else the nearest within `rings` rings (contract "AU M4" › Placement)."""
    c = grid.cell_at(x, y)
    seen, ring = {c}, [c]
    for _ in range(rings + 1):
        for i in ring:
            if 0 <= i < grid.size and owner[i] >= 0:
                return i
        nxt = []
        for i in ring:
            for n in grid.neighbours(i):
                if n >= 0 and n not in seen:
                    seen.add(n)
                    nxt.append(n)
        ring = nxt
    raise ValueError(f"no AU land cell near {x:.0f}, {y:.0f}")


def site(name, lon, lat, state, basis, source, rings=2):
    x, y = proj(lon, lat)
    cell = land_cell(x, y, rings)
    k = county[cell]
    return {"name": name, "x": round(x, 1), "y": round(y, 1), "cell": cell, "point_basis": basis,
            "estimates": ["point"] if basis == "gazetteer" else [],
            "county": geoids[k] if k >= 0 else None, "cbsa": _au_cbsa(cell, FOOT, OWN), "state": state,
            "source": source}


# ---------------------------------------------------------------- infrastructure
# (name, lon, lat, state, throughput t, teu or None, point basis): approximate real positions, FAKE figures
PORTS = [
    ("FIXTURE Port Hedland", 118.58, -20.31, "WA", 500_000_000, None, "official"),
    ("FIXTURE Port of Newcastle", 151.78, -32.92, "NSW", 150_000_000, None, "official"),
    ("FIXTURE Port of Melbourne", 144.92, -37.84, "VIC", 100_000_000, 3_000_000, "official"),
    ("FIXTURE Port of Brisbane", 153.17, -27.38, "QLD", 40_000_000, 1_500_000, "gazetteer"),
]
# (IATA, name, city, lon, lat, state, passengers, movements or None, freight t or None, point basis)
AIRPORTS = [
    ("SYD", "FIXTURE Sydney Airport", "Sydney", 151.18, -33.95, "NSW", 40_000_000, 300_000, 400_000, "official"),
    ("MEL", "FIXTURE Melbourne Airport", "Melbourne", 144.84, -37.67, "VIC", 35_000_000, 250_000, 300_000, "official"),
    ("PER", "FIXTURE Perth Airport", "Perth", 115.97, -31.94, "WA", 15_000_000, None, 100_000, "official"),
    ("DRW", "FIXTURE Darwin Airport", "Darwin", 130.88, -12.41, "NT", 2_000_000, 40_000, None, "official"),
    ("ASP", "FIXTURE Alice Springs Airport", "Alice Springs", 133.90, -23.81, "NT", 500_000, None, None, "gazetteer"),
]
PORT_MIN, AIRPORT_MIN = 1_000_000, 100_000


def hub(passengers):
    return next(h for h, lo in AU_M4_HUBS if passengers >= lo)


def infrastructure():
    ports = []
    for rank, (name, lon, lat, st, tput, teu, basis) in enumerate(sorted(PORTS, key=lambda p: -p[4]), 1):
        s = site(name, lon, lat, st, basis, "bitre_ports")  # source: the row's figures (point_basis: the point's)
        ports.append({"id": "port-" + slug(name.replace("FIXTURE ", "")), "name": name, "type": "coastal", "rank": rank,
                      "throughput": tput, "unit": "t", "tons": tput,
                      "imports": round(tput * 0.1), "exports": round(tput * 0.8), "domestic": None, "foreign": None,
                      "teu": teu, "year": 2025, "period": "2024-25", **{k: v for k, v in s.items() if k != "name"}})
    airports = []
    for iata, name, city, lon, lat, st, pax, mov, frt, basis in sorted(AIRPORTS, key=lambda a: -a[6]):
        s = site(name, lon, lat, st, basis, "bitre_airport_traffic")
        airports.append({"id": iata, "name": name, "city": city, "hub": hub(pax), "passengers": pax,
                         "passengers_prev": round(pax * 0.95), "movements": mov, "freight_t": frt,
                         "year": 2025, "period": "2024-25", **{k: v for k, v in s.items() if k != "name"}})
    return {
        "_fixture": FIXTURE,
        "version": 1,
        "vintage": {"ports": "FIXTURE port throughput 2024–25", "airports": "FIXTURE airport traffic 2024–25",
                    "roads": "none (not built in the fixture)", "rail": "none (not built in the fixture)"},
        "sources": ["bitre_ports", "bitre_airport_traffic", "ga_gazetteer"],
        "rules": {"ports": f"{FAKE}Ports handling at least 1 million tonnes a year.",
                  "airports": f"{FAKE}Airports with at least 100,000 revenue passengers a year. The size class "
                              "(major, large, medium, regional) is derived from passengers, not an official designation.",
                  "roads": f"{FAKE}No roads in the fixture.", "rail": f"{FAKE}No rail in the fixture.",
                  "points": f"{FAKE}Official coordinates where published, else the gazetteer point (≈)."},
        "thresholds": {
            "ports": {"min": PORT_MIN, "unit": "t", "measure": "throughput",
                      "text": f"{FAKE}Ports handling at least 1 million tonnes in 2024–25."},
            "airports": {"min": AIRPORT_MIN, "unit": "passengers", "measure": "passengers",
                         "text": f"{FAKE}Airports with at least 100,000 revenue passengers in 2024–25."},
        },
        "units": {"throughput": "mass tonnes loaded and discharged", "teu": "twenty-foot equivalent units",
                  "passengers": "revenue passengers, domestic and international, arriving and departing",
                  "movements": "aircraft movements (landings and take-offs)",
                  "freight_t": "tonnes of international air freight, inbound and outbound"},
        "road_classes": [{"id": "highway", "name": "Highway"}, {"id": "major", "name": "Major road"}],
        "rail_tiers": [{"id": "main", "name": "Main line"}, {"id": "secondary", "name": "Secondary line"}],
        "hubs": {"L": "Major airport (10 million+ passengers)", "M": "Large airport (2–10 million)",
                 "S": "Medium airport (0.5–2 million)", "N": "Regional airport (under 0.5 million)"},
        "roads": [], "rail": [],
        "ports": ports, "airports": airports,
    }


# ---------------------------------------------------------------- trade
def path_between(a, b, ok):
    """Shortest chain of neighbouring cells from a to b over cells where ok(cell) (the ends always allowed)."""
    ax, ay = grid.center(*grid.col_row(b))
    dist, prev, heap = {a: 0}, {}, [(0, a)]
    while heap:
        d, c = heapq.heappop(heap)
        if c == b:
            break
        if d > dist[c]:
            continue
        for n in grid.neighbours(c):
            if n < 0 or not (n == b or ok(n)):
                continue
            if d + 1 < dist.get(n, math.inf):
                dist[n] = d + 1
                prev[n] = c
                heapq.heappush(heap, (d + 1, n))
    if b not in dist:
        raise ValueError(f"no path {a} → {b}")
    out = [b]
    while out[-1] != a:
        out.append(prev[out[-1]])
    return out[::-1]


def anchor_city(cid):
    c = by_id[cid]
    return {"cell": c["cell"], "x": c["x"], "y": c["y"], "city": cid}


def trade(infra):
    states = {s["abbr"]: s["name"] for s in world["states"]}
    capital = {"NSW": "1GSYD", "VIC": "2GMEL", "QLD": "3GBRI"}
    zones = {}
    for ab, cid in capital.items():
        members = [c["id"] for c in cities if ab in c["states"]]
        zones[ab] = {"id": ab, "kind": "state", "name": states[ab], "short": ab, "states": [ab],
                     "cities": members, "anchor": anchor_city(cid)}
    for pid in ("port-port-of-newcastle", "port-port-of-melbourne"):
        p = next(x for x in infra["ports"] if x["id"] == pid)
        zones[pid] = {"id": pid, "kind": "port", "name": p["name"], "short": p["name"].replace("FIXTURE ", ""),
                      "states": [p["state"]], "cities": [],
                      "anchor": {"cell": p["cell"], "x": p["x"], "y": p["y"], "city": p["cbsa"]}}
    land = lambda c: owner[c] >= 0  # noqa: E731
    # Sea: water cells, plus up to 2 rings of land around each end (a port's cell can be inland at hex scale:
    # Port Phillip Bay is land-filled at 50 km hexes).
    ends = set()
    for pid in ("port-port-of-newcastle", "port-port-of-melbourne"):
        ring = {zones[pid]["anchor"]["cell"]}
        ends |= ring
        for _ in range(2):
            ring = {n for c in ring for n in grid.neighbours(c) if n >= 0}
            ends |= ring
    sea = lambda c: owner[c] == -1 or (owner[c] >= 0 and c in ends)  # noqa: E731
    # (a, b, volume kt, mode shares, path rule): FAKE volumes
    spec = [("NSW", "VIC", 30_000, {"road": 0.75, "rail": 0.25}, land),
            ("NSW", "QLD", 20_000, {"road": 0.8, "rail": 0.2}, land),
            ("port-port-of-melbourne", "port-port-of-newcastle", 5_000, {"sea": 1.0}, sea)]
    routes = []
    for rank, (a, b, vol, modes, ok) in enumerate(sorted(spec, key=lambda s: -s[2]), 1):
        a, b = sorted((a, b))
        ca, cb = zones[a]["anchor"]["cell"], zones[b]["anchor"]["cell"]
        (xa, ya), (xb, yb) = grid.center(*grid.col_row(ca)), grid.center(*grid.col_row(cb))
        routes.append({"a": a, "b": b, "rank": rank, "volume": vol, "modes": modes,
                       "top_mode": max(modes, key=modes.get), "commodity": None,
                       "dist_km": round(math.hypot(xb - xa, yb - ya)), "path": path_between(ca, cb, ok)})
    used = sorted({z for r in routes for z in (r["a"], r["b"])})
    return {
        "_fixture": FIXTURE,
        "version": 1, "vintage": "FIXTURE freight flows 2024–25", "year": 2025, "period": "2024-25",
        "sources": ["bitre_freight"],
        "rule": f"{FAKE}The largest freight flows between states and between ports, by tonnes, both directions summed.",
        "path_note": f"{FAKE}The source gives where freight starts and ends, not its route: the lines are drawn along "
                     "land (road, rail) or sea cells as a drawing aid.",
        "unit": "kt", "units": {"volume": "thousand tonnes a year"}, "directed": False,
        "modes": [{"id": "road", "name": "Road"}, {"id": "rail", "name": "Rail"},
                  {"id": "sea", "name": "Coastal shipping"}],
        "national": {"volume": 100_000, "by_mode": {"road": 70_000, "rail": 20_000, "sea": 10_000},
                     "scope": f"{FAKE}All interstate and coastal freight in the source."},
        "zones": [zones[z] for z in used],
        "routes": routes,
    }


# ---------------------------------------------------------------- military
# (name, component, lon, lat, state, point basis): approximate real positions; names and branches are placeholders
BASES = [
    ("FIXTURE Navy Base West", "navy", 115.68, -32.24, "WA", "official"),
    ("FIXTURE Army Barracks North", "army", 146.78, -19.33, "QLD", "gazetteer"),
    ("FIXTURE Air Force Base East", "air_force", 152.71, -27.64, "QLD", "gazetteer"),
]


def military():
    items = []
    for name, comp, lon, lat, st, basis in BASES:
        s = site(name, lon, lat, st, basis, "defence_bases")
        items.append({"id": slug(name), "name": name, "component": comp, "joint": comp == "joint",
                      "status": "act", "tier": "major", **{k: v for k, v in s.items() if k != "name"}, "ref": None})
    return {
        "_fixture": FIXTURE,
        "version": 1,
        "vintage": "FIXTURE Defence base pages, Dec 2026",
        "sources": ["defence_bases", "ga_gazetteer"],
        "rule": f"{FAKE}Major bases named on the Department of Defence's public website, one site per base, with the "
                "service it belongs to.",
        "rules": {"installations": f"{FAKE}Bases, barracks and air or naval bases only; no offices, depots or ranges.",
                  "points": f"{FAKE}Official coordinates where published, else the gazetteer point (≈)."},
        "caveats": f"{FAKE}Shows only that a base exists and which service it belongs to: no units, capabilities or "
                   "personnel. Positions are approximate (≈) where taken from the gazetteer.",
        "components": [{"id": "army", "name": "Army"}, {"id": "navy", "name": "Navy"},
                       {"id": "air_force", "name": "Air Force"}, {"id": "joint", "name": "Joint"}],
        "installations": items,
    }


# Sources the fixture cites, for test_m4_fixture's sources.json check (a FAKE sources.json slice, same shape).
def sources():
    def src(i, title, used):
        return {"id": i, "title": f"FIXTURE {title}", "publisher": "FIXTURE", "homepage": "https://example.invalid/",
                "license": "FIXTURE", "description": FAKE.strip(), "used_for": used, "vintage": "FIXTURE",
                "files": []}
    return {"_fixture": FIXTURE, "sources": [
        src("bitre_ports", "port throughput", "Commerce: ports (throughput, imports, exports, containers)."),
        src("bitre_airport_traffic", "airport traffic", "Commerce: airports (passengers, aircraft movements)."),
        src("bitre_freight", "freight flows", "Commerce: freight routes (trade.json)."),
        src("ga_gazetteer", "gazetteer", "Commerce: ≈ port and airport points. Military: ≈ base points."),
        src("defence_bases", "Defence base pages", "Military: bases and their service."),
    ]}


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    infra = infrastructure()
    docs = {"infrastructure.json": infra, "trade.json": trade(infra), "military.json": military(),
            "sources_m4.json": sources()}
    for name, doc in docs.items():
        (OUT / name).write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n")
        print(f"wrote {OUT / name}")


if __name__ == "__main__":
    main()
