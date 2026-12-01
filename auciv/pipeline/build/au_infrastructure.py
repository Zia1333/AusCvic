"""Australia, milestone M4: infrastructure.json: airports (BITRE traffic, GA points), the Key Freight Routes Map's
major seaports (no tonnage) and its key freight road and rail lines as hex links.

docs/DATA_CONTRACTS.md "AU M4" › infrastructure.json; sources in docs/AU_SOURCES.md "M4".
"""

from __future__ import annotations

from collections import Counter, defaultdict

from ..core.store import load_interim, write_web
from .au_m3_common import Grid, city_lookup, load_web, slug
from .infrastructure import links_of, sample_cells

REQUIRES = ["world.json", "cities.json", "kfr_points", "kfr_routes", "bitre_airport_traffic", "bitre_intl_city_pairs",
            "ga_major_aviation_terminals", "abs_sal_points", "airport_point_overrides"]
PRODUCES = ["infrastructure.json"]
REGIONS = {"au"}

SITE_RINGS = 2
PAX_MIN, FREIGHT_MIN = 100_000, 1_000
HUBS = [("L", 10_000_000), ("M", 1_000_000), ("S", 250_000), ("N", 100_000)]
HUB_LABELS = {"L": "Major airport (10 million+ passenger movements)", "M": "Large airport (1–10 million)",
              "S": "Medium airport (250,000–1 million)", "N": "Regional airport (100,000–250,000)"}
# BITRE names the place served, GA the airport (docs/AU_SOURCES.md "ga_major_aviation_terminals").
GA_ALIASES = {"NEWCASTLE": "WILLIAMTOWN", "THURSDAY ISLAND": "HORN ISLAND", "KALGOORLIE": "KALGOORLIE-BOULDER"}
# Documented corrections of GA's 2012 codes: GA files Canberra as "CNB" (Coonamble's code); Canberra is CBR.
GA_CODE_FIX = {"CANBERRA": "CBR"}
# Airports GA lacks: Wellcamp from the Key Freight Routes Map's Major Airport layer (official); the rest at their
# ABS locality point (≈). Names as BITRE writes them.
KFR_AIRPORTS = {"TOOWOOMBA WELLCAMP": "Charlton-Wellcamp"}
LOCALITY_AIRPORTS = {"MORANBAH": "Moranbah", "OLYMPIC DAM": "Olympic Dam"}
ROAD_CLASSES = [{"id": "key_freight", "name": "Key freight route"},
                {"id": "secondary_freight", "name": "Secondary freight route"}]
RAIL_TIERS = [{"id": "key_freight", "name": "Key freight route"}]
STATE_ABBR = {"NSW": "NSW", "VIC": "VIC", "QLD": "QLD", "SA": "SA", "WA": "WA", "TAS": "TAS", "NT": "NT", "ACT": "ACT",
              "NEW SOUTH WALES": "NSW", "VICTORIA": "VIC", "QUEENSLAND": "QLD", "SOUTH AUSTRALIA": "SA",
              "WESTERN AUSTRALIA": "WA", "TASMANIA": "TAS", "NORTHERN TERRITORY": "NT",
              "AUSTRALIAN CAPITAL TERRITORY": "ACT"}


def hub_class(pax) -> str | None:
    return next((h for h, lo in HUBS if pax is not None and pax >= lo), None)


def title(name: str) -> str:
    """BITRE's upper-case AIRPORT name in title case ("AYERS ROCK" → "Ayers Rock")."""
    return " ".join(w.capitalize() if not w.isdigit() else w for w in name.split())


def ga_matches(name: str, terminals: list[dict]) -> list[dict]:
    """GA terminals of the airport BITRE calls `name`: GA NAME equal to it (or its alias), or it followed by
    " -", " (" or " International" (terminal rows); "Brisbane-Archerfield" and the like are other airports."""
    n = GA_ALIASES.get(name, name)
    return [t for t in terminals if (u := t["name"].upper()) == n
            or u.startswith((n + " -", n + " (", n + " INTERNATIONAL"))]


def site_fields(g: Grid, lon, lat, cbsa_of, state=None):
    x, y, cell = g.place(lon, lat, rings=SITE_RINGS)
    if cell < 0:
        return None
    return {"x": x, "y": y, "cell": cell, "county": g.sa2_of(cell), "cbsa": cbsa_of(cell),
            "state": state or g.state_of(cell)}


def build_airports(g: Grid, cbsa_of) -> tuple[list[dict], dict]:
    bt = load_interim("bitre_airport_traffic")
    year = bt["year"]
    cur, prev = bt["years"][str(year)], bt["years"].get(str(year - 1), {})
    freight = load_interim("bitre_intl_city_pairs")["freight_t"].get(str(year), {})
    freight_up = {k.upper(): v for k, v in freight.items()}
    terminals = load_interim("ga_major_aviation_terminals")["terminals"]
    kfr = {a["name"]: a for a in load_interim("kfr_points")["airports"]}
    sal = load_interim("abs_sal_points")["points"]
    overrides = load_interim("airport_point_overrides")["points"]
    names = sorted(set(cur) | {n for n in freight_up if n not in cur})
    out, dropped = [], []
    for n in names:
        v = cur.get(n) or {"pax": None, "pax_intl": None, "acm": None}
        frt = freight_up.get(n)
        if not ((v["pax"] or 0) >= PAX_MIN or (frt or 0) >= FREIGHT_MIN):
            continue
        ga = ga_matches(n, terminals)
        if ga:
            codes = Counter(t["code"] for t in ga if t["code"])
            code = GA_CODE_FIX.get(n) or (codes.most_common(1)[0][0] if codes else None)
            lon = sum(t["lon"] for t in ga) / len(ga)
            lat = sum(t["lat"] for t in ga) / len(ga)
            aid, gname, basis, st = code or "x-" + slug(n), ga[0]["name"], "official", STATE_ABBR.get(ga[0]["state"].upper())
            gname = gname.split(" - ")[0].split(" (")[0]
        elif n in overrides:  # the airfield, from a documented official polygon (Moranbah)
            o = overrides[n]
            lon, lat, aid, gname, basis, st = o["lon"], o["lat"], "x-" + slug(n), title(n), "official", None
        elif n in KFR_AIRPORTS and KFR_AIRPORTS[n] in kfr:
            k = kfr[KFR_AIRPORTS[n]]
            lon, lat, aid, gname, basis, st = k["lon"], k["lat"], "x-" + slug(n), title(n), "official", None
        elif n in LOCALITY_AIRPORTS and LOCALITY_AIRPORTS[n] in sal:
            p = sal[LOCALITY_AIRPORTS[n]]
            lon, lat, aid, gname, basis, st = p["lon"], p["lat"], "x-" + slug(n), title(n), "locality", None
        else:
            dropped.append(f"{n} (no point)")
            continue
        site = site_fields(g, lon, lat, cbsa_of, st)
        if site is None:
            dropped.append(f"{n} (no AU land cell within {SITE_RINGS} rings)")
            continue
        pv = prev.get(n) or {}
        name = gname if gname.lower().endswith(("airport", "international")) else f"{gname} Airport"
        out.append({"id": aid, "name": name, "city": title(n), "hub": hub_class(v["pax"]),
                    "passengers": _int(v["pax"]), "passengers_prev": _int(pv.get("pax")),
                    "passengers_intl": _int(v["pax_intl"]), "movements": _int(v["acm"]),
                    "freight_t": None if frt is None else round(frt), "year": year,
                    "period": f"{year - 1}-{str(year)[2:]}", "x": site["x"], "y": site["y"], "cell": site["cell"],
                    "point_basis": basis, "estimates": ["point"] if basis == "locality" else [],
                    "county": site["county"], "cbsa": site["cbsa"], "state": site["state"],
                    "source": "bitre_airport_traffic"})
    out.sort(key=lambda a: (-(a["passengers"] if a["passengers"] is not None else -1), a["id"]))
    return out, {"year": year, "dropped": dropped}


def _int(v):
    return None if v is None else int(round(v))


def build_ports(g: Grid, cbsa_of) -> tuple[list[dict], list[str]]:
    out, dropped = [], []
    for p in load_interim("kfr_points")["seaports"]:
        site = site_fields(g, p["lon"], p["lat"], cbsa_of)  # state: the owner of the cell (Amrun is filed NT)
        if site is None:
            dropped.append(p["name"])
            continue
        out.append({"id": "port-" + slug(p["name"]), "name": p["name"], "type": "coastal", "rank": None,
                    "throughput": None, "unit": None, "tons": None, "imports": None, "exports": None,
                    "domestic": None, "foreign": None, "teu": None, "year": 2022, "period": "2022",
                    "x": site["x"], "y": site["y"], "cell": site["cell"], "point_basis": "official", "estimates": [],
                    "county": site["county"], "cbsa": site["cbsa"], "state": site["state"], "source": "kfr_points"})
    out.sort(key=lambda p: (p["state"], p["name"]))
    seen = Counter(p["id"] for p in out)
    if any(n > 1 for n in seen.values()):
        raise ValueError(f"duplicate port ids: {[k for k, n in seen.items() if n > 1]}")
    return out, dropped


def rasterise(g: Grid, features: list[dict], cls: int, best: dict, names: dict) -> int:
    """Add each feature's hex links to `best` ((a, b) → class) and `names` ((a, b) → Counter); returns the number
    of features that produced a link."""
    used = 0
    owner = g.owner
    for f in features:
        hit = False
        label = f.get("name") or f.get("number")
        for line in f["lines"]:
            pts = [g.xy(lon, lat) for lon, lat in line]
            for run in sample_cells(g.grid, pts):
                for a, b in links_of(g.grid, run):
                    if (owner[a] < 0 and owner[b] < 0) or owner[a] == -2 or owner[b] == -2:
                        continue
                    hit = True
                    if cls < best.get((a, b), 9):
                        best[(a, b)] = cls
                        names[(a, b)] = Counter()
                    if cls == best[(a, b)] and label:
                        names[(a, b)][label] += 1
        used += hit
    return used


def build_links(g: Grid) -> tuple[list, list, dict]:
    kfr = load_interim("kfr_routes")
    best, names = {}, defaultdict(Counter)
    n_road = rasterise(g, kfr["road"], 0, best, names)
    n_sec = rasterise(g, kfr["secondary_road"], 1, best, names)
    roads = [[a, b, c, (min(names[(a, b)].items(), key=lambda kv: (-kv[1], kv[0]))[0] if names[(a, b)] else None)]
             for (a, b), c in sorted(best.items())]
    rbest, rnames = {}, defaultdict(Counter)
    n_rail = rasterise(g, kfr["rail"], 0, rbest, rnames)
    rail = [[a, b, c] for (a, b), c in sorted(rbest.items())]
    stats = {"road_features": len(kfr["road"]), "road_drawn": n_road, "secondary_features": len(kfr["secondary_road"]),
             "secondary_drawn": n_sec, "rail_features": len(kfr["rail"]), "rail_drawn": n_rail}
    return roads, rail, stats


def build() -> None:
    world, cities = load_web("world.json"), load_web("cities.json")
    g = Grid(world)
    cbsa_of = city_lookup(cities)
    airports, ainfo = build_airports(g, cbsa_of)
    ports, pdrop = build_ports(g, cbsa_of)
    roads, rail, stats = build_links(g)
    yr = ainfo["year"]
    fy = f"{yr - 1}–{str(yr)[2:]}"
    doc = {
        "version": 1,
        "vintage": {"ports": "National Key Freight Routes Map (2022)", "airports": f"BITRE Airport traffic data {fy}",
                    "roads": "National Key Freight Routes Map (2022)", "rail": "National Key Freight Routes Map (2022)"},
        "sources": ["kfr_points", "kfr_routes", "bitre_airport_traffic", "bitre_intl_city_pairs",
                    "ga_major_aviation_terminals", "abs_sal_points", "airport_point_overrides"],
        "rules": {
            "ports": "Every Major Seaport on the National Key Freight Routes Map (2022) with a land hex within 2 hexes, "
                     "at the map's point. Port tonnage is not openly published (BITRE's sea freight tables and the "
                     "ABS port tables cannot be read by scripts), so ports carry no throughput or rank."
                     + (f" Left out (no land hex within 2 hexes): {', '.join(sorted(pdrop))}." if pdrop else ""),
            "airports": f"Airports with at least {PAX_MIN:,} passenger movements in {fy} (BITRE: revenue passengers "
                        f"arriving plus departing on scheduled services, so a domestic trip counts at both ends), plus "
                        f"any airport with at least {FREIGHT_MIN:,} t of international air freight in {fy}. Avalon is "
                        "not published by BITRE. The size class is derived from passenger movements (10 million, "
                        "1 million, 250,000, 100,000), not an official designation. International freight only: "
                        "domestic air freight by airport is not published. Airports and air routes are both "
                        f"{fy} by design: BITRE's annual airport file on data.gov.au stops at {fy}, although its "
                        "city-pairs files run later.",
            "roads": "The Key Freight Routes (road) of the National Key Freight Routes Map (2022), and its Secondary "
                     "Freight Routes, drawn on the hex links they pass through. A policy map of nationally significant "
                     "freight routes: no tonnage, values or origin–destination flows.",
            "rail": "The Key Freight Routes (rail) of the National Key Freight Routes Map (2022), drawn on hex links. "
                    "No volumes.",
            "points": "Airports at Geoscience Australia's terminal points (2012; one point per airport, the mean of its "
                      "terminals; Newcastle = Williamtown, Thursday Island = Horn Island; Canberra's code corrected "
                      "from GA's CNB to CBR). Toowoomba Wellcamp (built 2014) at the Key Freight Routes Map's point. "
                      "Moranbah, which GA lacks, at the centroid of its aerodrome polygon in the Queensland "
                      "Government's Airport areas layer (a documented override: its locality's centroid lies 25.6 km "
                      "away, in another hex); Olympic Dam at its ABS locality point (≈; nearly all of the locality is "
                      "in one hex). Ports at the map's "
                      "points. Each site sits on the land hex at its point, else the nearest within 2 hexes.",
        },
        "thresholds": {
            "ports": {"min": None, "unit": None, "measure": "listed",
                      "text": "Every Major Seaport on the National Key Freight Routes Map (2022) with a land hex within "
                              "2 hexes. Port tonnage is not openly published."},
            "airports": {"min": PAX_MIN, "unit": "passengers", "measure": "passengers",
                         "text": f"Airports with at least {PAX_MIN:,} passenger movements in {fy} …"},
            "airports_freight": {"min": FREIGHT_MIN, "unit": "t", "measure": "freight_t",
                                 "text": f"… and any airport with at least {FREIGHT_MIN:,} t of international air "
                                         f"freight in {fy}."},
        },
        "units": {"passengers": "passenger movements: revenue passengers arriving plus departing on scheduled services "
                                "(a domestic trip counts at both ends)",
                  "movements": "aircraft movements (arrivals plus departures, scheduled services)",
                  "freight_t": "tonnes of international air freight, inbound plus outbound"},
        "road_classes": ROAD_CLASSES, "rail_tiers": RAIL_TIERS, "hubs": HUB_LABELS,
        "roads": roads, "rail": rail, "ports": ports, "airports": airports,
    }
    write_web("infrastructure.json", doc)
    by_hub = Counter(str(a["hub"]) for a in airports)
    print(f"    {len(airports)} airports {dict(sorted(by_hub.items()))}, "
          f"{sum(a['point_basis'] == 'locality' for a in airports)} at localities"
          + (f"; left out: {ainfo['dropped']}" if ainfo["dropped"] else ""))
    print(f"    {len(ports)} ports" + (f"; left out (no land hex within 2): {pdrop}" if pdrop else ""))
    print(f"    key freight routes: road {stats['road_drawn']}/{stats['road_features']} features → "
          f"{sum(1 for r in roads if r[2] == 0)} links, secondary {stats['secondary_drawn']}/"
          f"{stats['secondary_features']} → {sum(1 for r in roads if r[2] == 1)} links, rail "
          f"{stats['rail_drawn']}/{stats['rail_features']} → {len(rail)} links")
