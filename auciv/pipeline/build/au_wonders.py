"""Australia, milestone M3: wonders.json = Australia's 21 World Heritage properties (DCCEEW boundaries only).

docs/DATA_CONTRACTS.md "AU M3", wonders.json. Each property's point is the area centroid of its largest declared
polygon part, or an interior point of that part when the centroid falls outside it; Australian Convict Sites is shown
at its Port Arthur Historic Site component (a documented curated point). Lord Howe Island, Heard and McDonald Islands
and Macquarie Island are off the map. Descriptions, motifs and respect notes are written by this project (FIRST
NATIONS properties are drawn as a plain, non-depictive emblem); everything else comes from DCCEEW's dataset. UNESCO's
own list was used once, by hand, to cross-check names, years, categories and the UNESCO id numbers below.
"""

from __future__ import annotations

import json
import re

from ..core.store import load_interim, write_web
from .au_m3_common import Grid, city_lookup, load_web

REQUIRES = ["world.json", "cities.json", "dcceew_world_heritage"]
PRODUCES = ["wonders.json"]
REGIONS = {"au"}

OFF_MAP = {"105085", "105129", "105142"}  # Lord Howe Island Group, Macquarie Island, Heard and McDonald Islands
ROMAN = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x"]
MOTIFS = {"reef": "Reef", "bay": "Bay and seagrass", "rainforest": "Rainforest", "ranges": "Ranges",
          "sand_island": "Sand island", "fossil": "Fossil beds", "island": "Island", "hall": "Domed hall",
          "concert_hall": "Vaulted hall", "gaol": "Stone gaol", "country": "Plain emblem (not depicted)"}

# DCCEEW PLACE_ID → curated fields. whc = UNESCO id_no (cross-checked by hand against UNESCO's list, 2026-12-01).
EMBLEM = "Shown as a plain emblem out of respect: the place itself is not drawn."
PROPERTIES = {
    "105060": dict(whc=154, name="Great Barrier Reef", short="Great Barrier Reef", motif="reef",
                   description="The world's largest coral reef system: thousands of reefs and hundreds of islands along "
                               "Queensland's coast, home to whales, dugongs, turtles and countless fish."),
    "105041": dict(whc=147, name="Kakadu National Park", short="Kakadu", motif="country", first_nations=True,
                   description="Tidal flats, floodplains, escarpment and stone country in the Top End, and one of the "
                               "great rock-art landscapes of a living Aboriginal culture.",
                   respect_note=f"{EMBLEM} No rock art is copied or imitated. Bininj/Mungguy are the Traditional "
                                "Owners (as named on kakadu.gov.au, Parks Australia); follow Parks Australia's "
                                "guidance at rock-art sites."),
    "105107": dict(whc=167, name="Willandra Lakes Region", short="Willandra Lakes", motif="country", first_nations=True,
                   description="A chain of dry Ice Age lakes in western NSW whose dunes hold a record of human life "
                               "reaching back more than 40,000 years.",
                   respect_note=f"{EMBLEM} Ancestral remains are never depicted. The Traditional Owners care for "
                                "this place; follow the park's visitor guidance."),
    "105085": dict(whc=186, name="Lord Howe Island Group", short="Lord Howe Island", motif="island",
                   description="Volcanic islands in the Tasman Sea with the world's southernmost coral reef, sheer peaks "
                               "and seabird colonies. Not on the map."),
    "105086": dict(whc=181, name="Tasmanian Wilderness", short="Tasmanian Wilderness", motif="country",
                   first_nations=True,
                   description="Glaciated mountains, wild rivers and temperate rainforest across south-west Tasmania, "
                               "with caves that hold evidence of people from the last Ice Age.",
                   respect_note=f"{EMBLEM} No cave art is depicted: Aboriginal cave sites are restricted. Follow the "
                                "park's visitor guidance."),
    "105135": dict(whc=368, name="Gondwana Rainforests of Australia", short="Gondwana Rainforests", motif="rainforest",
                   description="Subtropical and temperate rainforests along the Great Escarpment of NSW and Queensland, "
                               "living links to the ancient supercontinent Gondwana.",
                   respect_note="Drawn as generic rainforest. Wollumbin, highly significant to Aboriginal people, particularly "
                                "the Bundjalung nation (NSW National Parks), is not drawn."),
    "105040": dict(whc=447, name="Uluṟu-Kata Tjuṯa National Park", short="Uluṟu-Kata Tjuṯa", motif="country",
                   first_nations=True,
                   description="Desert country in central Australia, a living cultural landscape of the Aṉangu, who "
                               "manage it jointly with Parks Australia.",
                   respect_note=f"{EMBLEM} Aṉangu are the Traditional Owners (as named on uluru.gov.au, Parks Australia), "
                                "which asks visitors not to enter or photograph restricted areas, including sacred "
                                "sites. Follow the park's visitor guidance."),
    "105080": dict(whc=486, name="Wet Tropics of Queensland", short="Wet Tropics", motif="rainforest",
                   description="Tropical rainforest along Queensland's north-east coast, among the oldest continuously "
                               "surviving rainforests on Earth, rich in plants and animals found nowhere else."),
    "105020": dict(whc=578, name="Shark Bay, Western Australia", short="Shark Bay", motif="bay",
                   description="Australia's westernmost point: vast seagrass beds, dugongs, and living stromatolites, "
                               "rock-like mats built by microbes over thousands of years."),
    "105087": dict(whc=630, name="K'gari", short="K'gari", motif="sand_island",
                   description="The world's largest sand island, off Queensland, with rainforest growing on sand, "
                               "perched freshwater lakes and long surf beaches."),
    "105089": dict(whc=698, name="Australian Fossil Mammal Sites (Riversleigh / Naracoorte)",
                   short="Fossil Mammal Sites", motif="fossil",
                   description="Two fossil sites, Riversleigh in Queensland and Naracoorte in South Australia, that "
                               "record the evolution of Australia's mammals over tens of millions of years."),
    "105142": dict(whc=577, name="Heard and McDonald Islands", short="Heard and McDonald Is.", motif="island",
                   description="Active volcanic islands in the Southern Ocean, the only sub-Antarctic islands with an "
                               "active volcano. An external territory, not on the map."),
    "105129": dict(whc=629, name="Macquarie Island", short="Macquarie Island", motif="island",
                   description="An island of ocean-floor rock pushed above sea level, halfway between Tasmania and "
                               "Antarctica, with huge penguin and seal colonies. Not on the map."),
    "105127": dict(whc=917, name="Greater Blue Mountains Area", short="Greater Blue Mountains", motif="ranges",
                   description="Sandstone plateaus and gorges west of Sydney, cloaked in a great diversity of eucalypt "
                               "forest and woodland."),
    "105128": dict(whc=1094, name="Purnululu National Park", short="Purnululu", motif="ranges",
                   description="Striped sandstone ranges and gorges in the East Kimberley, on Gija and Jaru country."),
    "105143": dict(whc=1131, name="Royal Exhibition Building and Carlton Gardens", short="Exhibition Building",
                   motif="hall",
                   description="A great hall built for Melbourne's 1880 International Exhibition, set in formal "
                               "gardens; Australia's first federal parliament opened here in 1901."),
    "105914": dict(whc=166, name="Sydney Opera House", short="Sydney Opera House", motif="concert_hall",
                   description="A twentieth-century masterpiece of architecture on Sydney Harbour, opened in 1973.",
                   respect_note="Drawn as a generic vaulted hall, not a likeness: the building's image is a "
                                "registered trade mark."),
    "106209": dict(whc=1306, name="Australian Convict Sites", short="Convict Sites", motif="gaol", curated_point=
                   "Port Arthur Historic Site",
                   description="Eleven sites in NSW, Tasmania, WA and Norfolk Island that tell the story of convict "
                               "transportation to Australia between 1788 and 1868.",
                   respect_note="Places of forced labour, built during the colonisation of Aboriginal land. Shown at "
                                "Port Arthur, one of its 11 sites (a curated point)."),
    "106208": dict(whc=1369, name="Ningaloo Coast", short="Ningaloo Coast", motif="reef",
                   description="A long fringing reef close to Western Australia's arid coast, where whale sharks gather, "
                               "with karst caves and dunes on land."),
    "106357": dict(whc=1577, name="Budj Bim Cultural Landscape", short="Budj Bim", motif="country", first_nations=True,
                   description="Lava-flow country in western Victoria where Gunditjmara people built channels, weirs and "
                               "traps to farm eels, one of the world's oldest aquaculture systems.",
                   respect_note=f"{EMBLEM} No Gunditjmara designs are imitated. Gunditjmara are the Traditional "
                                "Owners (Gunditj Mirring Traditional Owners Aboriginal Corporation, budjbim.com.au)."),
    "106396": dict(whc=1709, name="Murujuga Cultural Landscape", short="Murujuga", motif="country", first_nations=True,
                   description="The Burrup Peninsula and islands of the Dampier Archipelago, holding one of the world's "
                               "largest collections of rock engravings.",
                   respect_note=f"{EMBLEM} No petroglyph motifs are reproduced: the engravings are the cultural "
                                "property of the Ngarda-Ngarli, the five Traditional Owner and custodial groups "
                                "(Murujuga Aboriginal Corporation, murujuga.org.au)."),
}


# ---------------------------------------------------------------- polygon geometry (projected map km)


def ring_area_centroid(ring) -> tuple[float, float, float]:
    a = cx = cy = 0.0
    for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
        f = x1 * y2 - x2 * y1
        a += f
        cx += (x1 + x2) * f
        cy += (y1 + y2) * f
    a /= 2
    if abs(a) < 1e-12:
        xs, ys = zip(*ring)
        return 0.0, sum(xs) / len(xs), sum(ys) / len(ys)
    return abs(a), cx / (6 * a), cy / (6 * a)


def inside(poly, x, y) -> bool:
    """Even-odd test over all rings of a polygon (outer + holes)."""
    hit = False
    for ring in poly:
        for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
            if (y1 > y) != (y2 > y) and x < x1 + (y - y1) * (x2 - x1) / (y2 - y1):
                hit = not hit
    return hit


def interior_point(poly, y) -> tuple[float, float]:
    """Midpoint of the widest horizontal chord through `y` (even-odd pairs of edge crossings)."""
    xs = []
    for ring in poly:
        for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
            if (y1 > y) != (y2 > y):
                xs.append(x1 + (y - y1) * (x2 - x1) / (y2 - y1))
    xs.sort()
    pairs = [(xs[i], xs[i + 1]) for i in range(0, len(xs) - 1, 2)]
    a, b = max(pairs, key=lambda p: p[1] - p[0])
    return (a + b) / 2, y


def project(g: Grid, polys) -> list:
    return [[[g.xy(lon, lat) for lon, lat in ring] for ring in poly] for poly in polys]


def point_of(polys_km) -> tuple[float, float, str, float]:
    """(x, y, basis, area km²) of the largest part's centroid (or interior point) for a list of projected polygons."""
    best = max(polys_km, key=lambda p: ring_area_centroid(p[0])[0])
    area, cx, cy = ring_area_centroid(best[0])
    if inside(best, cx, cy):
        return cx, cy, "centroid", area
    x, y = interior_point(best, cy)
    return x, y, "interior", area


def covered_cells(g: Grid, polys_km) -> list[int]:
    out = set()
    for poly in polys_km:
        xs = [x for x, _ in poly[0]]
        ys = [y for _, y in poly[0]]
        x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
        for c in range(len(g.owner)):
            if not g.land(c):
                continue
            cx, cy = g.grid.center(*g.grid.col_row(c))
            if x0 <= cx <= x1 and y0 <= cy <= y1 and inside(poly, cx, cy):
                out.add(c)
    return sorted(out)


# ---------------------------------------------------------------- build


def km2(hectares: float) -> float:
    """Hectares → km², 1 decimal, or 2 decimals under 1 km² (the Opera House is 0.04 km², never 0.0)."""
    v = hectares / 100
    return round(v, 2) if v < 1 else round(v, 1)


def criteria(row) -> list[str]:
    vals = [v.strip() for f in ("natural", "cultural") for v in (row.get(f) or "").split(",") if v.strip()]
    return sorted(set(vals), key=ROMAN.index)


def build() -> None:
    world, cities = load_web("world.json"), load_web("cities.json")
    g = Grid(world)
    city_of = city_lookup(cities)
    rows = load_interim("dcceew_world_heritage")["rows"]
    by_place: dict[str, dict[str, list]] = {}
    for r in rows:
        kind = "declared" if r["status"] == "Declared property" else "buffer"
        by_place.setdefault(r["place_id"], {"declared": [], "buffer": []})[kind].append(r)
    if set(by_place) != set(PROPERTIES):
        raise ValueError(f"DCCEEW properties differ from the curated table: {sorted(set(by_place) ^ set(PROPERTIES))}")
    wonders = []
    for pid, cur in PROPERTIES.items():
        dec = sorted(by_place[pid]["declared"], key=lambda r: -(r["hectares"] or 0))
        first = dec[0]
        years = [int(y) for y in re.findall(r"\d{4}", first["inscribed"] or "")]
        crit = criteria(first)
        nat = bool(first.get("natural")) and first["natural"] != "None"
        cul = bool(first.get("cultural")) and first["cultural"] != "None"
        kind = "mixed" if nat and cul else "natural" if nat else "cultural"
        on_map = pid not in OFF_MAP
        all_km = [poly for r in dec for poly in project(g, r["polygons"])]
        x = y = cell = basis = None
        place_note = None
        if on_map:
            if cur.get("curated_point"):
                comp = next(r for r in dec if cur["curated_point"] in r["name"])
                x, y, _, _ = point_of(project(g, comp["polygons"]))
                basis = "curated"
                place_note = (f"Shown at the {cur['curated_point']} component (a curated point); by area the largest "
                              f"component is {max(dec, key=lambda r: r['hectares'])['name'].split('(')[-1].rstrip(')')}.")
            else:
                x, y, basis, _ = point_of(all_km)
            cell = g.nearest(g.grid.cell_at(x, y), g.land, None, (x, y))
        cells = covered_cells(g, all_km) if on_map else []
        comps = None
        if len(dec) > 1:
            comps = []
            for i, r in enumerate(dec):
                m = re.search(r"\(([^)]*)\)\s*$", r["name"])
                cname = m.group(1) if m else f"{cur['short']} ({r['state']}{'' if len({d['state'] for d in dec}) == len(dec) else f', part {i + 1}'})"
                c_on = on_map and r["state"] != "EXT"
                cx = cy = ccell = None
                if c_on:
                    cx, cy, _, _ = point_of(project(g, r["polygons"]))
                    ccell = g.nearest(g.grid.cell_at(cx, cy), g.land, None, (cx, cy))
                comps.append({"name": cname, "x": round(cx, 1) if cx is not None else None,
                              "y": round(cy, 1) if cy is not None else None, "cell": ccell,
                              "state": r["state"] if r["state"] != "EXT" else None, "on_map": c_on})
        area_by_state: dict[str, float] = {}
        for r in dec:
            if r["state"] != "EXT":
                area_by_state[r["state"]] = area_by_state.get(r["state"], 0) + (r["hectares"] or 0)
        states = sorted(area_by_state, key=lambda s: -area_by_state[s])
        buf = [r["hectares"] for r in by_place[pid]["buffer"] if r["hectares"]]
        wonders.append({
            "id": f"whc-{cur['whc']}", "place_id": pid, "name": cur["name"], "short": cur["short"], "kind": kind,
            "rule": "world_heritage", "rank": 0, "inscribed": years[0], "criteria": crit, "motif": cur["motif"],
            "description": cur["description"], "first_nations": bool(cur.get("first_nations")),
            "respect_note": cur.get("respect_note"), "on_map": on_map,
            "x": round(x, 1) if x is not None else None, "y": round(y, 1) if y is not None else None, "cell": cell,
            "point_basis": basis, "cells": cells if len(cells) >= 2 else None, "components": comps,
            "county": g.sa2_of(cell) if on_map else None, "cbsa": city_of(cell) if on_map else None,
            "state": states[0] if states else None, "states": states,
            "metrics": {"area_km2": km2(sum(r["hectares"] or 0 for r in dec)),
                        "buffer_km2": km2(sum(buf)) if buf else None, "components": len(dec),
                        "extensions": years[1:]},
            "curated": False, "source": "dcceew_world_heritage", "place_note": place_note,
        })
    wonders.sort(key=lambda w: (w["inscribed"], w["name"]))
    for i, w in enumerate(wonders, 1):
        w["rank"] = i
    counts = {k: sum(1 for w in wonders if w["kind"] == k) for k in ("natural", "cultural", "mixed")}
    doc = {
        "version": 1,
        "vintage": {"list": "DCCEEW Australia, World Heritage Areas (2026)",
                    "boundaries": "DCCEEW declared properties and buffer zones, simplified to about 0.005°"},
        "sources": ["dcceew_world_heritage"],
        "rules": [{"id": "world_heritage", "kind": "natural", "kinds": ["natural", "cultural", "mixed"], "year": 2026,
                   "text": "Every Australian property on the World Heritage List (21; three are off the map). They are "
                           "listed in order of inscription: there are no visitor numbers to rank them by. Each is shown "
                           "at the centre of its largest declared area (Australian Convict Sites at Port Arthur). "
                           "Places inscribed for Aboriginal cultural values are shown as a plain emblem."}],
        "national": {"properties": len(wonders), "on_map": sum(1 for w in wonders if w["on_map"]), **counts},
        "motifs": MOTIFS,
        "wonders": wonders,
    }
    write_web("wonders.json", doc)
    for w in wonders:
        print(f"    {w['rank']:2} {w['short']:24} {w['kind']:8} {w['inscribed']} cell {w['cell']} "
              f"({w['point_basis']}) {w['state']} cbsa {w['cbsa']} cells {len(w['cells'] or [])}")


def check(web_dir) -> list[tuple[str, str]]:
    p = web_dir / "wonders.json"
    if not p.exists():
        return [("NOTE", "wonders.json missing")]
    doc = json.loads(p.read_text())
    if "dcceew_world_heritage" not in (doc.get("sources") or []):
        return [("NOTE", "wonders.json: not the Australian file")]
    n = len(doc.get("wonders") or [])
    return [("PASS", f"wonders.json (AU): {n} World Heritage properties, {doc['national'].get('on_map')} on the map")]
