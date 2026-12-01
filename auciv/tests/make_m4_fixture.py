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
            "estimates": ["point"] if basis == "locality" else [],
            "county": geoids[k] if k >= 0 else None, "cbsa": _au_cbsa(cell, FOOT, OWN), "state": state,
            "source": source}


# ---------------------------------------------------------------- infrastructure
# (name, lon, lat): approximate real positions; listed ports have no tonnage (contract: null)
PORTS = [
    ("FIXTURE Port Hedland", 118.58, -20.31),
    ("FIXTURE Port of Newcastle", 151.78, -32.92),
    ("FIXTURE Port of Melbourne", 144.92, -37.84),
    ("FIXTURE Port of Brisbane", 153.17, -27.38),
]
# (id, name, city, lon, lat, state, passengers, intl, movements, freight t, point basis): FAKE figures
AIRPORTS = [
    ("SYD", "FIXTURE Sydney Airport", "Sydney", 151.18, -33.95, "NSW", 40_000_000, 15_000_000, 300_000, 500_000, "official"),
    ("MEL", "FIXTURE Melbourne Airport", "Melbourne", 144.84, -37.67, "VIC", 35_000_000, 11_000_000, 250_000, 300_000, "official"),
    ("DRW", "FIXTURE Darwin Airport", "Darwin", 130.88, -12.41, "NT", 2_000_000, 200_000, 40_000, 250, "official"),
    ("ASP", "FIXTURE Alice Springs Airport", "Alice Springs", 133.90, -23.81, "NT", 500_000, None, 9_000, None, "official"),
    ("x-moranbah", "FIXTURE Moranbah", "Moranbah", 148.05, -22.00, "QLD", 150_000, None, None, None, "locality"),
    ("WTB", "FIXTURE Toowoomba Wellcamp Airport", "Toowoomba Wellcamp", 151.79, -27.56, "QLD", 50_000, 0, 3_000, 1_500, "official"),
]
AIRPORT_MIN, FREIGHT_MIN = 100_000, 1_000


def hub(passengers):
    return next((h for h, lo in AU_M4_HUBS if passengers is not None and passengers >= lo), None)


def infrastructure():
    ports = []
    for name, lon, lat in PORTS:
        s = site(name, lon, lat, None, "official", "kfr_points")
        s["state"] = abbrs[owner[s["cell"]]]  # ports: the owner of the cell
        ports.append({"id": "port-" + slug(name.replace("FIXTURE ", "")), "name": name, "type": "coastal", "rank": None,
                      "throughput": None, "unit": None, "tons": None, "imports": None, "exports": None,
                      "domestic": None, "foreign": None, "teu": None, "year": 2022, "period": "2022",
                      **{k: v for k, v in s.items() if k != "name"}})
    ports.sort(key=lambda p: (p["state"], p["name"]))
    airports = []
    for aid, name, city, lon, lat, st, pax, intl, mov, frt, basis in sorted(AIRPORTS, key=lambda a: -a[6]):
        s = site(name, lon, lat, st, basis, "bitre_airport_traffic")
        airports.append({"id": aid, "name": name, "city": city, "hub": hub(pax), "passengers": pax,
                         "passengers_prev": round(pax * 0.95), "passengers_intl": intl, "movements": mov,
                         "freight_t": frt, "year": 2024, "period": "2023-24",
                         **{k: v for k, v in s.items() if k != "name"}})
    return {
        "_fixture": FIXTURE,
        "version": 1,
        "vintage": {"ports": "FIXTURE Key Freight Routes Map (2022)", "airports": "FIXTURE airport traffic 2023–24",
                    "roads": "FIXTURE Key Freight Routes Map (2022)", "rail": "FIXTURE Key Freight Routes Map (2022)"},
        "sources": ["kfr_points", "kfr_routes", "bitre_airport_traffic", "bitre_intl_city_pairs",
                    "ga_major_aviation_terminals", "abs_sal_points"],
        "rules": {"ports": f"{FAKE}Every listed major seaport. Port tonnage is not openly published.",
                  "airports": f"{FAKE}Airports with at least 100,000 passenger movements, or 1,000 t of international "
                              "freight. The size class is derived from passenger movements, not an official designation.",
                  "roads": f"{FAKE}Key freight routes (road), drawn on hex links; no volumes.",
                  "rail": f"{FAKE}Key freight routes (rail), drawn on hex links; no volumes.",
                  "points": f"{FAKE}Publisher coordinates where published, else the locality point (≈)."},
        "thresholds": {
            "ports": {"min": None, "unit": None, "measure": "listed",
                      "text": f"{FAKE}Every listed major seaport with a land hex within 2 hexes."},
            "airports": {"min": AIRPORT_MIN, "unit": "passengers", "measure": "passengers",
                         "text": f"{FAKE}Airports with at least 100,000 passenger movements in 2023–24 …"},
            "airports_freight": {"min": FREIGHT_MIN, "unit": "t", "measure": "freight_t",
                                 "text": f"{FAKE}… or at least 1,000 t of international air freight in 2023–24."},
        },
        "units": {"passengers": "passenger movements: revenue passengers arriving plus departing on scheduled "
                                "services (a domestic trip counts at both ends)",
                  "movements": "aircraft movements (arrivals plus departures, scheduled services)",
                  "freight_t": "tonnes of international air freight, inbound plus outbound"},
        "road_classes": [{"id": "key_freight", "name": "Key freight route"},
                         {"id": "secondary_freight", "name": "Secondary freight route"}],
        "rail_tiers": [{"id": "key_freight", "name": "Key freight route"}],
        "hubs": {"L": "Major airport (10 million+ passenger movements)", "M": "Large airport (1–10 million)",
                 "S": "Medium airport (250,000–1 million)", "N": "Regional airport (100,000–250,000)"},
        "roads": road_links(), "rail": rail_links(),
        "ports": ports, "airports": airports,
    }


def _pairs(a, b):
    """The neighbour links (low, high) of a land path between two cells."""
    path = path_between(a, b, lambda c: owner[c] >= 0)
    return {tuple(sorted((u, v))) for u, v in zip(path, path[1:])}


def road_links():
    """A FAKE key freight road Sydney → Melbourne (class 0) and a secondary one Brisbane → Toowoomba (class 1)."""
    links = {}
    for a, b, cls, name in (("1GSYD", "2GMEL", 0, "FIXTURE Highway"), ("3GBRI", "3016", 1, None)):
        for lo, hi in _pairs(by_id[a]["cell"], by_id[b]["cell"]):
            links.setdefault((lo, hi), [lo, hi, cls, name])
    return [links[k] for k in sorted(links)]


def rail_links():
    """A FAKE key freight rail line Perth → Kalgoorlie–Boulder."""
    return [[lo, hi, 0] for lo, hi in sorted(_pairs(by_id["5GPER"]["cell"], by_id["5007"]["cell"]))]


# ---------------------------------------------------------------- trade (air passenger routes)
def path_between(a, b, ok):
    """Shortest chain of neighbouring cells from a to b over cells where ok(cell) (the ends always allowed)."""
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


def trade(infra):
    air = {a["id"]: a for a in infra["airports"]}
    # (a, b, passenger trips, great-circle km): FAKE volumes
    spec = [("MEL", "SYD", 8_000_000, 705), ("DRW", "SYD", 600_000, 3150), ("ASP", "MEL", 300_000, 1890)]
    routes = []
    for rank, (a, b, vol, km) in enumerate(sorted(spec, key=lambda s: -s[2]), 1):
        a, b = sorted((a, b))
        routes.append({"a": a, "b": b, "rank": rank, "volume": vol, "modes": {"air": 1}, "top_mode": "air",
                       "commodity": None, "dist_km": km, "path": [air[a]["cell"], air[b]["cell"]]})
    used = sorted({z for r in routes for z in (r["a"], r["b"])})
    zones = [{"id": z, "kind": "airport", "name": air[z]["name"], "short": air[z]["city"], "states": [air[z]["state"]],
              "cities": [air[z]["cbsa"]] if air[z]["cbsa"] else [],
              "anchor": {"cell": air[z]["cell"], "x": air[z]["x"], "y": air[z]["y"], "city": air[z]["cbsa"]}}
             for z in used]
    return {
        "_fixture": FIXTURE,
        "version": 1, "title": "Major air passenger routes",
        "vintage": "FIXTURE domestic airline top routes 2023–24", "year": 2024, "period": "2023-24",
        "sources": ["bitre_domestic_city_pairs"],
        "rule": f"{FAKE}Domestic city pairs with at least 250,000 passenger trips in 2023–24, both directions.",
        "path_note": f"{FAKE}Drawn as arcs between the two airports: not flight paths. Passengers, not freight.",
        "unit": "passengers", "units": {"volume": "passenger trips a year, both directions"}, "directed": False,
        "modes": [{"id": "air", "name": "Air passengers"}],
        "national": None, "zones": zones, "routes": routes,
    }


# ---------------------------------------------------------------- military
# (name, component, lon, lat, state): approximate locality points; names are placeholders
BASES = [
    ("FIXTURE Army Barracks North", "army", 146.78, -19.33, "QLD"),
    ("FIXTURE Navy Base West", "navy", 115.68, -32.24, "WA"),
    ("FIXTURE Air Force Base East", "air_force", 152.71, -27.64, "QLD"),
    ("FIXTURE Joint Precinct", "joint", 149.17, -35.30, "ACT"),
]
DIRECTORY = "https://www.defence.gov.au/about/locations-property/base-induction"


def military():
    items = []
    for name, comp, lon, lat, st in BASES:
        s = site(name, lon, lat, st, "locality", "defence_bases")
        fields = {k: v for k, v in s.items() if k != "name"}
        fields = {**{k: fields[k] for k in ("x", "y", "cell", "point_basis", "estimates")},
                  "locality": f"FIXTURE locality {len(items) + 1}",
                  **{k: fields[k] for k in ("county", "cbsa", "state", "source")}}
        items.append({"id": slug(name), "name": name, "component": comp, "joint": comp == "joint",
                      "status": "act", "tier": "major", **fields, "ref": DIRECTORY})
    return {
        "_fixture": FIXTURE,
        "version": 1,
        "vintage": "FIXTURE Defence Base induction directory (read 1 Dec 2026)",
        "sources": ["defence_bases", "abs_sal_points"],
        "rule": f"{FAKE}Bases and establishments named in the Department of Defence's Base induction directory, one "
                "site per base, with the service it belongs to. Offices and regional groupings are left out.",
        "rules": {"installations": f"{FAKE}One site per named base; offices and regional groupings left out.",
                  "points": f"{FAKE}The ABS locality point of each base (≈)."},
        "caveats": f"{FAKE}Shows only that a base exists and which service it belongs to: no units, capabilities or "
                   "personnel. Positions are locality centroids (≈), not base boundaries.",
        "components": [{"id": "army", "name": "Army"}, {"id": "navy", "name": "Navy"},
                       {"id": "air_force", "name": "Air Force"}, {"id": "joint", "name": "Joint"}],
        "installations": items,
    }


# ---------------------------------------------------------------- census, gdp_volume, disasters blocks
def blocks():
    """FAKE block values for 2 cities, 2 states and the nation (merge onto the M1 fixture rows by id / abbr)."""
    def census(age, vet, bach, faith, health, transit):
        return {"year": 2021, "source": "abs_census_gcp_2021", "median_age": age, "veterans": vet, "bachelors": bach,
                "faith": faith, "health": health, "transit": transit}

    def volume(base):
        return {"measure": "chain volume measures", "unit": "aud", "source": "abs_state_accounts",
                "series": {str(y): round(base * 1.025 ** (y - 2016), -6) for y in range(2016, 2027)}}

    def disasters(by_year, by_hazard):
        assert sum(by_year.values()) == sum(by_hazard.values())
        return {"source": "nema_drfa_activations", "since": "2017-09-08", "total": sum(by_year.values()),
                "by_year": by_year, "by_hazard": by_hazard}

    years = [str(y) for y in range(2017, 2027)]
    return {
        "_fixture": FIXTURE,
        "cities": [{"id": "1GSYD", "census": census(37.0, 0.018, 0.36, 60.0, 0.30, 0.15)},
                   {"id": "3017", "census": census(34.0, 0.060, 0.22, 58.0, 0.33, 0.02)}],
        "states": [{"abbr": "NSW", "census": census(39.0, 0.024, 0.31, 61.0, 0.31, 0.09),
                    "gdp_volume": volume(6.0e11),
                    "disasters": disasters(dict(zip(years, [1, 3, 4, 6, 5, 8, 4, 3, 2, 1])),
                                           {"Flood": 20, "Bushfire": 10, "Storm": 7})},
                   {"abbr": "QLD", "census": census(38.0, 0.032, 0.25, 57.0, 0.32, 0.05),
                    "gdp_volume": volume(4.0e11),
                    "disasters": disasters(dict(zip(years, [2, 2, 5, 3, 4, 6, 5, 2, 1, 0])),
                                           {"Flood": 18, "Cyclone": 8, "Storm": 4})}],
        "nation": {"census": census(38.0, 0.025, 0.32, 56.0, 0.32, 0.07), "gdp_volume": volume(2.0e12),
                   "disasters": disasters(dict(zip(years, [3, 5, 9, 9, 9, 14, 9, 5, 3, 1])),
                                          {"Flood": 38, "Bushfire": 10, "Storm": 11, "Cyclone": 8})},
    }


# Sources the fixture cites, for test_m4_fixture's sources.json check (a FAKE sources.json slice, same shape).
def sources():
    def src(i, title, used):
        return {"id": i, "title": f"FIXTURE {title}", "publisher": "FIXTURE", "homepage": "https://example.invalid/",
                "license": "FIXTURE", "description": FAKE.strip(), "used_for": used, "vintage": "FIXTURE",
                "files": []}
    return {"_fixture": FIXTURE, "sources": [
        src("kfr_points", "key freight places", ["Commerce: major seaports and the Wellcamp airport point."]),
        src("kfr_routes", "key freight routes", ["Commerce: key freight routes, road and rail (map lines, no volumes)."]),
        src("bitre_airport_traffic", "airport traffic", ["Commerce: airports (passenger and aircraft movements)."]),
        src("bitre_intl_city_pairs", "international city pairs", ["Commerce: airports (international freight)."]),
        src("bitre_domestic_city_pairs", "domestic city pairs", ["Commerce: major air passenger routes (trade.json)."]),
        src("ga_major_aviation_terminals", "aviation terminals", ["Commerce: airport points."]),
        src("abs_sal_points", "locality points", ["Commerce: ≈ points of 2 airports.", "Military: ≈ base points."]),
        src("defence_bases", "Defence base directory", ["Military: bases and their service."]),
    ]}


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    infra = infrastructure()
    docs = {"infrastructure.json": infra, "trade.json": trade(infra), "military.json": military(),
            "sources_m4.json": sources(), "blocks.json": blocks()}
    for name, doc in docs.items():
        (OUT / name).write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n")
        print(f"wrote {OUT / name}")


if __name__ == "__main__":
    main()
