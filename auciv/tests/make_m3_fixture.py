"""Regenerate tests/fixtures/m3_fixture/, the hand-made AU M3 fixture (FAKE values).

    uv run python tests/make_m3_fixture.py

The fixture follows docs/DATA_CONTRACTS.md "AU M3" so the front end can build the resources layer, the wonder tiles and
the City View Districts, Economy, Workforce and Resources tabs before the real M3 data exists. **Every statistic in it
is invented**: capacities, tonnages, jobs, pay, GDP and areas are round made-up numbers, and site names are labelled
"FIXTURE". Real parts: the AU grid, land and water cells, the city ids, cells and footprints (committed world.json and
cities.json), and, for the 3 wonders, the UNESCO names, inscription years, categories and criteria. Never copy these
files to web/data/. test_m3_fixture checks them against the contract (pipeline/check.py AU M3 checks).
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from pipeline.check import AU_DIVISION_LETTER, AU_GDP_KEYS  # noqa: E402
from pipeline.core.geo import MapProjection  # noqa: E402
from pipeline.core.hexgrid import HexGrid  # noqa: E402

OUT = Path(__file__).parent / "fixtures" / "m3_fixture"
WEB = ROOT / "web" / "data"
FIXTURE = "FIXTURE: hand-made fake values for front-end development (tests/make_m3_fixture.py). Not real data."
FAKE = "FIXTURE (fake values). "

world = json.loads((WEB / "world.json").read_text())
cities = json.loads((WEB / "cities.json").read_text())
proj_kw = {k: world["projection"][k] for k in ("min_x", "max_y", "margin", "lat1", "lat2", "lat0", "lon0")}
proj = MapProjection(**proj_kw)
grid = HexGrid(**world["grid"])
owner, water = world["owner"], world["water"]
abbrs = [s["abbr"] for s in world["states"]]
by_id = {c["id"]: c for c in cities}


def footprint_city(cell):
    for c in cities:
        if cell in c["footprint"] and cell != c["cell"]:
            return c["id"]
    for c in cities:
        if cell == c["cell"]:
            return c["id"]
    return None


def nearest(cell, ok):
    """The cell itself if ok, else the nearest cell (ring by ring) that is."""
    seen, ring = {cell}, [cell]
    while ring:
        for c in ring:
            if ok(c):
                return c
        nxt = []
        for c in ring:
            for n in grid.neighbours(c):
                if n >= 0 and n not in seen:
                    seen.add(n)
                    nxt.append(n)
        ring = nxt
    raise ValueError("no cell")


def place(lon, lat, offshore=False):
    x, y = proj(lon, lat)
    c = grid.cell_at(x, y)
    c = nearest(c, (lambda i: water[i] in (1, 2)) if offshore else (lambda i: owner[i] >= 0))
    return round(x, 1), round(y, 1), c


def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


# ---------------------------------------------------------------- resources
GROUPS = [("power", "Power stations", "energy"), ("storage", "Storage", "energy"), ("gas", "Gas and LNG", "energy"),
          ("bulk", "Bulk minerals", "mineral"), ("metals", "Base and precious metals", "mineral"),
          ("critical", "Critical and energy minerals", "mineral")]
# (id, name, group, emoji, color, value_kind, unit, min, per, source)
TYPES = [
    ("coal_plant", "Coal power station", "power", "🏭", "#5a5a5a", "capacity", "MW", 400, "site", "ga_major_power_stations"),
    ("wind", "Wind farms", "power", "🌬️", "#9fd8cb", "capacity", "MW", 400, "hex", "ga_major_power_stations"),
    ("battery", "Battery storage", "storage", "🔋", "#7bc96f", "capacity", "MW", 250, "hex", "ga_battery_storage"),
    ("lng", "LNG export plant", "gas", "🚢", "#4f8fb8", "capacity", "Mt/yr", None, "operating", "lng_plants"),
    ("iron", "Iron ore mine", "bulk", "⛓️", "#8a4b2a", "resource_class", "Mt (resource class)", None, "operating", "ga_aimr_2025"),
    ("gold", "Gold mine", "metals", "🥇", "#d4af37", "resource_class", "t (resource class)", 100, "class", "ga_aimr_2025"),
    ("lithium", "Lithium mine", "critical", "🧪", "#c7e3f0", "resource_class", "kt (resource class)", None, "operating", "ga_aimr_2025"),
]
# A fake AIMR class ladder per resource-class type (ascending); the score is (index + 1) / len.
LADDER = {"iron": ["<100", "100-500", "500-1000", "1000-5000", ">5000"],
          "gold": ["<5", "5-50", "50-100", "100-500", ">500"],
          "lithium": ["<10", "10-100", "100-500", "500-1500", ">1500"]}
# (type, name, lon, lat, value or class, state, offshore, curated)
ITEMS = [
    ("coal_plant", "FIXTURE Coal Station A", 150.95, -32.40, 2600, "NSW", False, False),
    ("coal_plant", "FIXTURE Coal Station B", 150.55, -24.00, 1600, "QLD", False, False),
    ("wind", "FIXTURE Wind Cluster", 149.20, -35.30, 450, "ACT", False, False),
    ("battery", "FIXTURE Big Battery", 151.20, -33.85, 800, "NSW", False, False),
    ("lng", "FIXTURE LNG Plant", 116.80, -20.60, 16.0, "WA", False, True),
    ("lng", "FIXTURE Floating LNG", 123.30, -13.80, None, "WA", True, True),
    ("iron", "FIXTURE Iron Ore Mine", 119.10, -22.70, "1000-5000", "WA", False, False),
    ("iron", "FIXTURE Iron Ore Mine 2", 118.60, -23.20, "<100", "WA", False, False),
    ("gold", "FIXTURE Gold Mine", 121.50, -30.75, ">500", "WA", False, False),
    ("gold", "FIXTURE Gold Mine 2", 146.80, -19.35, "100-500", "QLD", False, False),
    ("lithium", "FIXTURE Lithium Mine", 116.10, -33.85, "500-1500", "WA", False, False),
]


# Where each fake item's status "comes from" (resources.json `register`); refs are filled with the item's name.
REGISTER = {"coal_plant": {"source": "nemweb_registration", "status": "current"},
            "wind": {"source": "ga_major_power_stations", "status": "Operational"},
            "battery": {"source": "ga_battery_storage", "status": "In Service"},
            "lng": {"source": "lng_plants", "status": "operating (curated)"},
            "iron": {"source": "ga_operating_mines_2025", "status": "Operating mine"},
            "gold": {"source": "ga_operating_mines_2025", "status": "Operating mine"},
            "lithium": {"source": "ga_operating_mines_2025", "status": "Operating mine"}}


def lower(cls):
    """Lower bound of an AIMR class string; None for an open '<X' class."""
    if cls.startswith("<"):
        return None
    return float(cls.lstrip(">").split("-")[0])


def resources():
    types = []
    for tid, name, group, emoji, color, kind, unit, mn, per, src in TYPES:
        rule = "every operating site" if per == "operating" else {
            "site": f"at least {mn:g} {unit} per site", "hex": f"at least {mn:g} {unit} summed per hex",
            "class": f"resource class of at least {mn:g} {unit}"}[per]
        types.append({"id": tid, "name": name, "category": dict((g, c) for g, _, c in GROUPS)[group], "group": group,
                      "emoji": emoji, "icon": f"r-{tid}", "color": color, "unit": unit, "value_kind": kind,
                      "threshold": {"min": mn, "unit": unit, "per": per, "text": f"{FAKE}{name}s: {rule}."},
                      "description": f"{FAKE}{name}s, {rule}. Values in {unit} as the source publishes them.",
                      "source": src, "sources": [src]})
    kinds = {t[0]: t[5] for t in TYPES}
    units = {t[0]: t[6] for t in TYPES}
    best = {}
    for t, _, _, _, v, *_ in ITEMS:
        if kinds[t] == "capacity" and v is not None:
            best[t] = max(best.get(t, 0), v)
    items = []
    for t, name, lon, lat, v, st, off, cur in ITEMS:
        x, y, cell = place(lon, lat, off)
        if kinds[t] == "capacity":
            value, cls = v, None
            score = round(v / best[t], 3) if v is not None else 0.5
            text = "–" if v is None else (f"{v:,.0f} {units[t]}" if units[t] == "MW" else f"≈ {v:g} {units[t]}")
        else:
            value, cls = lower(v), v
            score = round((LADDER[t].index(v) + 1) / len(LADDER[t]), 3)
            text = f"{v.replace('-', '–')} {units[t].replace(' (resource class)', '')} (resource class)"
        items.append({"id": f"{t}-{slug(name)}", "type": t, "name": name, "x": x, "y": y, "cell": cell, "value": value,
                      "value_class": cls, "value_text": text,
                      "value_year": (2026 if kinds[t] == "capacity" else 2024) if value is not None else None,
                      "detail": f"{FAKE}{st}", "state": st, "cbsa": None if off else footprint_city(cell),
                      "offshore": off, "curated": cur, "estimates": ["point"] if cur else [], "data_note": None,
                      "register": REGISTER[t] | {"refs": [name]}, "score": score,
                      "source": next(tt[9] for tt in TYPES if tt[0] == t)})
    nat, sts = {}, {}
    def blank(t):
        return {"count": 0, "value": 0 if kinds[t] == "capacity" else None, "unit": units[t]}
    for t in units:
        nat[t] = blank(t)
    for it in items:
        for row in (nat[it["type"]], sts.setdefault(it["state"], {}).setdefault(it["type"], blank(it["type"]))):
            row["count"] += 1
            if kinds[it["type"]] == "capacity":
                row["value"] += it["value"] or 0
                if it["value"] is None:
                    row["lower_bound"] = True
    return {
        "_fixture": FIXTURE, "vintage": "FIXTURE (fake values)", "sources": sorted({t[9] for t in TYPES}),
        "ranking": {"rule": "score", "text": f"{FAKE}Zoomed out, one icon per hex: the site with the highest score "
                    "wins; ties go to the earlier type."},
        "coverage_note": f"{FAKE}Geoscience Australia's dataset predates many recent plants; about half of registered "
                         "wind and solar capacity is not mapped.",
        "groups": [{"id": g, "name": n, "category": c} for g, n, c in GROUPS],
        "types": types, "items": items,
        "summary": {"note": f"{FAKE}Totals of the mapped sites only (each type's threshold applies); resource classes "
                            "are never summed.", "national": nat, "states": sts},
    }


# ---------------------------------------------------------------- wonders
MOTIFS = {"reef": "Reef", "bay": "Bay", "rainforest": "Rainforest", "ranges": "Ranges", "sand_island": "Sand island",
          "fossil": "Fossil beds", "island": "Island", "hall": "Domed hall", "concert_hall": "Concert hall",
          "gaol": "Stone gaol", "country": "Plain emblem (not depicted)"}
# (id, name, short, kind, inscribed, criteria, motif, first_nations, lon, lat, states, note); place ids are DCCEEW's
WONDERS = [
    ("whc-154", "Great Barrier Reef", "Great Barrier Reef", "natural", 1981, ["vii", "viii", "ix", "x"], "reef", False,
     147.70, -18.29, ["QLD"], None),
    ("whc-447", "Uluṟu-Kata Tjuṯa National Park", "Uluṟu-Kata Tjuṯa", "mixed", 1987, ["v", "vi", "vii", "viii"],
     "country", True, 131.03, -25.33, ["NT"],
     "FIXTURE (fake wording). Shown as a plain emblem out of respect for the Traditional Owners; the place is not "
     "depicted. Follow the park's visitor guidance."),
    ("whc-166", "Sydney Opera House", "Sydney Opera House", "cultural", 2007, ["i"], "concert_hall", False,
     151.215, -33.857, ["NSW"],
     "FIXTURE (fake wording). Drawn as a generic shell-roofed hall: the building's image is a registered trade mark."),
]


def wonders():
    rows = []
    for k, (wid, name, short, kind, year, crit, motif, fn, lon, lat, states, note) in enumerate(WONDERS):
        x, y, cell = place(lon, lat)
        cid = footprint_city(cell)
        rows.append({
            "id": wid, "place_id": {"whc-154": "105060", "whc-447": "105040", "whc-166": "105914"}[wid],
            "point_basis": "centroid", "name": name, "short": short, "kind": kind, "rule": "world_heritage", "rank": k + 1,
            "inscribed": year, "criteria": crit, "motif": motif,
            "description": f"{FAKE}A short description in our own words goes here.",
            "first_nations": fn, "respect_note": note, "on_map": True, "x": x, "y": y, "cell": cell, "cells": None,
            "components": None, "county": None, "cbsa": cid, "state": states[0], "states": states,
            "metrics": {"area_km2": [300000, 1300, 6][k], "buffer_km2": None, "components": 1, "extensions": []},
            "curated": False, "source": "dcceew_world_heritage", "place_note": None,
        })
    rows.sort(key=lambda w: (w["inscribed"], w["name"]))
    for i, w in enumerate(rows):
        w["rank"] = i + 1
    kinds = {k: sum(1 for w in rows if w["kind"] == k) for k in ("natural", "cultural", "mixed")}
    return {
        "_fixture": FIXTURE, "version": 1,
        "vintage": {"list": "FIXTURE (fake values): DCCEEW Australia, World Heritage Areas", "boundaries": "FIXTURE"},
        "sources": ["dcceew_world_heritage"],
        "rules": [{"id": "world_heritage", "kind": "natural", "kinds": ["natural", "cultural", "mixed"], "year": 2026,
                   "text": f"{FAKE}Every Australian property on the UNESCO World Heritage List, ranked by year of "
                           "inscription. This fixture holds 3 of them."}],
        "national": {"properties": len(rows), "on_map": len(rows), **kinds},
        "motifs": MOTIFS, "wonders": rows,
    }


# ---------------------------------------------------------------- districts and the Economy fields
SUBS = {  # subdivision: (title, division key, fake national jobs)
    "06": ("Coal Mining", "mining", 50000), "08": ("Metal Ore Mining", "mining", 120000),
    "21": ("Primary Metal and Metal Product Manufacturing", "manufacturing", 70000),
    "48": ("Water Transport", "transportation", 12000), "62": ("Finance", "finance", 250000),
    "63": ("Insurance and Superannuation Funds", "finance", 80000),
    "70": ("Computer System Design and Related Services", "professional", 200000),
    "75": ("Public Administration", "public_admin", 400000), "81": ("Tertiary Education", "education", 250000),
    "90": ("Creative and Performing Arts Activities", "arts", 30000),
}
DIV_TITLE = {"agriculture": "Agriculture, Forestry and Fishing", "mining": "Mining", "manufacturing": "Manufacturing",
             "utilities": "Electricity, Gas, Water and Waste Services", "construction": "Construction",
             "wholesale": "Wholesale Trade", "retail": "Retail Trade", "accommodation": "Accommodation and Food Services",
             "transportation": "Transport, Postal and Warehousing",
             "information": "Information Media and Telecommunications", "finance": "Financial and Insurance Services",
             "real_estate": "Rental, Hiring and Real Estate Services",
             "professional": "Professional, Scientific and Technical Services",
             "admin": "Administrative and Support Services", "public_admin": "Public Administration and Safety",
             "education": "Education and Training", "health": "Health Care and Social Assistance",
             "arts": "Arts and Recreation Services", "other": "Other Services"}
NAT_DIV = {"agriculture": 250000, "mining": 260000, "manufacturing": 800000, "utilities": 150000,
           "construction": 1100000, "wholesale": 350000, "retail": 1150000, "accommodation": 800000,
           "transportation": 600000, "information": 180000, "finance": 480000, "real_estate": 200000,
           "professional": 1100000, "admin": 400000, "public_admin": 800000, "education": 1050000,
           "health": 1700000, "arts": 180000, "other": 450000}
NAT_EMP = sum(NAT_DIV.values())
# city: (scale, overrides {division: jobs}, overrides {sub: jobs}, districts spec, badge)
CITY_SPEC = {
    "1GSYD": (0.21, {"finance": 230000, "professional": 330000}, {"62": 150000, "63": 50000, "70": 90000}),
    "8ACTE": (0.02, {"public_admin": 95000, "mining": 100}, {"75": 85000, "81": 9000, "06": 10, "08": 60}),
    "3017": (0.009, {"mining": 4000, "public_admin": 14000}, {"08": 2500, "21": 2400, "48": 300}),
}


def lq(jobs, emp, nat_jobs):
    return None if jobs < 20 else round((jobs / emp) / (nat_jobs / NAT_EMP), 2)


def districts():
    cities_rows, econ = {}, []
    for cid, (scale, div_over, sub_over) in CITY_SPEC.items():
        c = by_id[cid]
        div = {k: div_over.get(k, round(v * scale)) for k, v in NAT_DIV.items()}
        emp = sum(div.values())
        divisions = {k: [v, lq(v, emp, NAT_DIV[k])] for k, v in div.items()}
        subs = {s: [sub_over.get(s, round(SUBS[s][2] * scale)), None] for s in SUBS}
        for s, pair in subs.items():
            pair[1] = lq(pair[0], emp, SUBS[s][2])
        top = sorted((s for s in subs if subs[s][0] >= 500 and subs[s][1] is not None), key=lambda s: -subs[s][1])[:8]
        ds = []
        spec = {"1GSYD": [("business", ["62", "63"], "62"), ("knowledge", ["70", "81"], "70")],
                "8ACTE": [("government", ["75"], "75"), ("knowledge", ["70", "81"], "81")],
                "3017": [("mine", ["06", "08"], "08"), ("industrial", ["21"], "21")]}[cid]
        free = [f for f in c["footprint"] if f != c["cell"]]
        for k, (did, codes, sub) in enumerate(spec):
            jobs = sum(subs[s][0] for s in codes)
            nat = sum(SUBS[s][2] for s in codes)
            dlq = round((jobs / emp) / (nat / NAT_EMP), 2)
            ds.append({"id": did, "lq": dlq, "emp": jobs, "share": round(jobs / emp, 3), "avg_pay": None,
                       "median_pay": 70000 + 5000 * k, "oty_pct": round(0.01 + 0.01 * k, 3), "sub": sub, "sub_lq": subs[sub][1], "sub_emp": subs[sub][0],
                       "sub_lower_bound": False, "via": "broad", "strength": round(jobs - jobs / dlq),
                       "suppressed": 0, "lower_bound": False, "cell": free[k] if k < len(free) else None})
        ds.sort(key=lambda d: -d["strength"])
        badge_label = {"business": "Business city", "government": "Capital city", "mine": "Mining town",
                       "industrial": "Smelter town", "knowledge": "Knowledge city"}
        lead = ds[0]
        cities_rows[cid] = {
            "emp": emp, "avg_pay": None, "median_pay": 68000, "counties": [len(c["counties"]), len(c["counties"])],
            "divisions": divisions, "subdivisions": subs,
            "top": [{"naics": s, "emp": subs[s][0], "lq": subs[s][1], "avg_pay": None,
                     "median_pay": 60000 + 1000 * int(s), "oty_pct": round(0.002 * (int(s) % 7) - 0.004, 3), "suppressed": 0, "lower_bound": False} for s in top],
            "districts": ds,
            "badge": {"id": lead["id"], "label": badge_label[lead["id"]], "district": lead["id"], "basis": "census",
                      "text": f"{FAKE}{SUBS[lead['sub']][0]}: {lead['sub_lq']:.1f}× the national share of jobs"},
        }
        # Economy: fake GDP by industry, scaled so it sums to the city's (fake) gdp
        gdp = 10 ** 6 * round(emp * 0.16)  # fake: about A$160,000 of GDP per job, in whole A$ millions
        weights = {k: v for k, v in div.items()} | {"dwellings": round(emp * 0.08)}
        tot = sum(weights.values())
        gbi = {k: round(gdp * weights[k] / tot / 1e6) * 10 ** 6 for k in AU_GDP_KEYS}
        gbi["dwellings"] += gdp - sum(gbi.values())
        est = [] if cid == "8ACTE" else ["gdp", "yields.gold", "gdp_by_state"]
        econ.append({"id": cid, "gdp": gdp, "gdp_by_industry": gbi, "gdp_undisclosed": None,
                     "gdp_estimated": list(AU_GDP_KEYS), "estimates": est + ["gdp_by_industry"]})
    industries = {AU_DIVISION_LETTER[k]: {"title": DIV_TITLE[k], "level": "division", "division": k, "us_emp": v}
                  for k, v in NAT_DIV.items()}
    industries |= {s: {"title": t, "level": "subdivision", "division": d, "us_emp": n} for s, (t, d, n) in SUBS.items()}
    catalog = []
    for did, name, color, codes, sub, label, labels in [
        ("knowledge", "Knowledge precinct", "#4a7bd0", ["54", "59", "70", "81"],
         {"81": "Universities & TAFE", "70": "Computer services", "59": "Data & web services",
          "54": "Publishing (incl. software)"},
         "Knowledge city", {"81": "University town", "70": "Tech city"}),
        ("business", "Business district", "#d9a62e", ["62", "63", "64"],
         {"62": "Banking & finance", "63": "Insurance & super", "64": "Finance services"}, "Business city", {}),
        ("industrial", "Industrial estate", "#a0603a", [f"{i}" for i in range(11, 26)],
         {"11": "Food processing", "17": "Fuel refining", "18": "Chemicals", "21": "Metals",
          "23": "Transport equipment", "24": "Machinery"}, "Factory town",
         {"21": "Smelter town", "11": "Food-processing town"}),
        ("mine", "Mine works", "#7a5c3a", ["06", "07", "08", "09", "10"],
         {"06": "Coal mining", "07": "Oil & gas", "08": "Metal ore mining", "10": "Mining services"},
         "Mining town", {"06": "Coal town", "07": "Gas town"}),
        ("farm", "Farmlands", "#7fbf3f", ["01", "02", "03", "04", "05"],
         {"01": "Farming", "02": "Aquaculture", "03": "Forestry", "04": "Fishing"}, "Farm town", {}),
        ("port", "Port", "#2f7fb8", ["48"], {"48": "Shipping"}, "Port city", {}),
        ("arts", "Arts precinct", "#b05fc7", ["55", "56", "89", "90"],
         {"55": "Film & sound", "56": "Broadcasting", "89": "Museums & heritage", "90": "Creative & performing arts"},
         "Arts city", {}),
        ("leisure", "Leisure precinct", "#e07a5f", ["44", "91", "92"],
         {"44": "Hotels & resorts", "91": "Sport & recreation", "92": "Gambling"}, "Leisure city", {}),
        ("airport", "Airport", "#8fb8ec", ["49"], {"49": "Airlines"}, "Airport city", {}),
        ("government", "Government precinct", "#c9a45c", ["75", "77"],
         {"75": "Public administration", "77": "Public order & safety"}, "Government town", {}),
        ("utilities", "Utilities works", "#3fa7d6", ["26", "27", "28", "29"],
         {"26": "Electricity", "27": "Gas supply", "28": "Water", "29": "Waste"}, "Utility town", {}),
    ]:
        catalog.append({"id": did, "name": name, "icon": f"d-{did}", "color": color, "naics": codes,
                        "sub": sub, "badge": {"id": did, "label": label, "labels": labels},
                        "description": f"{FAKE}{name}: industries summed for this district.", "caveat": None})
    doc = {
        "_fixture": FIXTURE, "version": 1, "vintage": "FIXTURE (fake values): Census 2021, place of work · Jobs in Australia 2023-24", "year": 2021,
        "sources": ["abs_census_wpp_2021", "abs_jobs_in_australia"], "code_system": "ANZSIC 2006", "levels": ["division", "subdivision"],
        "rule": {"min_lq": 1.25, "min_jobs": 1000, "min_share": 0.01, "specialty_lq": 3.0, "specialty_jobs": 2000,
                 "specialty_share": 0.01, "specialty_floor": 500, "max_per_city": 5, "top_min_jobs": 500,
                 "lq_min_jobs": 20, "port_needs_water": True, "badge_lq": 6.0, "badge_share": 0.03,
                 "text": f"{FAKE}A district appears when the jobs in its industries have a location quotient of at "
                         "least 1.25 …"},
        "pay": {"stat": "median", "what": "median employee income per job", "basis": "where workers live", "year": 2024,
                "estimate": True, "source": "abs_jobs_in_australia",
                "text": "median income per job, where workers live, 2023–24"},
        "change": {"years": [2023, 2024], "what": "employee jobs, where workers live", "estimate": True,
                   "source": "abs_jobs_in_australia",
                   "text": "change in employee jobs, 2022–23 to 2023–24, where workers live"},
        "catalog": catalog, "industries": industries,
        "national": {"emp": NAT_EMP, "avg_pay": None, "median_pay": 66000}, "cities": cities_rows,
    }
    nat_gdp = 2_900_000 * 10 ** 6
    ntot = NAT_EMP * 1.08
    ngbi = {k: round(nat_gdp * (NAT_DIV.get(k) or NAT_EMP * 0.08) / ntot / 1e6) * 10 ** 6 for k in AU_GDP_KEYS}
    ngbi["dwellings"] += nat_gdp - sum(ngbi.values())
    economy = {"_fixture": FIXTURE,
               "gdp_note": "FIXTURE (fake values). ≈ Each city's GDP by industry shares its state's output among its jobs, so "
                           "×Australia here largely mirrors the Workforce tab.",
               "_note": "FIXTURE (fake values). Patches for cities.json rows (by id) and nation.json `nation`: the AU "
                        "M3 Economy fields only. Merge onto the M1 fixture rows to use them.",
               "cities": econ,
               "nation": {"gdp": nat_gdp, "gdp_by_industry": ngbi, "gdp_undisclosed": None,
                          "gdp_estimated": list(AU_GDP_KEYS), "estimates": ["gdp_by_industry"]},
               "industries_add": {"dwellings": "Ownership of Dwellings"}}
    return doc, economy


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    d, e = districts()
    for name, doc in [("resources.json", resources()), ("wonders.json", wonders()), ("districts.json", d),
                      ("economy.json", e)]:
        (OUT / name).write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n")
        print("wrote", OUT / name)


if __name__ == "__main__":
    main()
