"""Regenerate tests/fixtures/m1_cities_fixture/, the hand-made AU M1 fixture (FAKE values).

    uv run python tests/make_m1_fixture.py

The fixture follows docs/DATA_CONTRACTS.md "AU M1" so the front end can be built before the real Census/ERP/State
Accounts data exists. **Every statistic in it is invented** (round numbers on purpose); only the ids, names, SA2 codes,
UCL points and the grid cells are real. Never copy these files to web/data/.

Real parts: GCCSA/SUA codes and names, SA2 codes (a truncated sample per city) and the UCL points come from the ABS
ASGS 2021 ArcGIS server (queried 2026-12-01); x/y/cell use the committed AU world.json projection and grid; state
`label` and `land` are copied from the committed AU states.json. test_m1_fixture checks the files against the contract.
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from pipeline.build.cities import add_ranks  # noqa: E402
from pipeline.build.citizens import largest_remainder, specialists  # noqa: E402
from pipeline.core.geo import MapProjection  # noqa: E402
from pipeline.core.hexgrid import HexGrid  # noqa: E402

OUT = Path(__file__).parent / "fixtures" / "m1_cities_fixture"
WEB = ROOT / "web" / "data"
FIXTURE = "FIXTURE: hand-made fake values for front-end development (tests/make_m1_fixture.py). Not real data."
YEAR, CENSUS_YEAR, GDP_YEAR = 2025, 2021, 2026
SERIES = list(range(CENSUS_YEAR, YEAR + 1))

# ANZSIC 2006 divisions (contract key → ABS division name) and a made-up national share of workers.
INDUSTRIES = {
    "agriculture": ("Agriculture, Forestry and Fishing", 0.025), "mining": ("Mining", 0.019),
    "manufacturing": ("Manufacturing", 0.059), "utilities": ("Electricity, Gas, Water and Waste Services", 0.012),
    "construction": ("Construction", 0.092), "wholesale": ("Wholesale Trade", 0.028), "retail": ("Retail Trade", 0.092),
    "accommodation": ("Accommodation and Food Services", 0.060),
    "transportation": ("Transport, Postal and Warehousing", 0.050),
    "information": ("Information Media and Telecommunications", 0.015),
    "finance": ("Financial and Insurance Services", 0.040),
    "real_estate": ("Rental, Hiring and Real Estate Services", 0.016),
    "professional": ("Professional, Scientific and Technical Services", 0.085),
    "admin": ("Administrative and Support Services", 0.033), "public_admin": ("Public Administration and Safety", 0.068),
    "education": ("Education and Training", 0.090), "health": ("Health Care and Social Assistance", 0.150),
    "arts": ("Arts and Recreation Services", 0.016), "other": ("Other Services", 0.037),
}
YIELD_INDUSTRIES = {"food": ["agriculture"], "production": ["manufacturing", "construction", "mining"],
                    "science": ["professional", "information"], "culture": ["arts"]}
CENSUS = "Counted where they live (ABS Census 2021)."
YIELDS = [
    {"key": "food", "icon": "y-food", "emoji": "🌾", "label": "Food", "color": "#7fbf3f", "unit": "workers",
     "description": f"Workers in agriculture, forestry and fishing (ANZSIC A). {CENSUS}"},
    {"key": "production", "icon": "y-production", "emoji": "⚙️", "label": "Production", "color": "#d9823b",
     "unit": "workers", "description": f"Workers in manufacturing, construction and mining (ANZSIC C, E, B). {CENSUS}"},
    {"key": "gold", "icon": "y-gold", "emoji": "💰", "label": "Gold", "color": "#f2c94c", "unit": "aud",
     "description": "Gross domestic product per year, current prices, A$ (ABS State Accounts). States and territories: "
     "gross state product as published. Cities: an estimate (≈). The ABS publishes no GDP for cities, so each "
     "industry's state output is shared out by the city's share of the state's Census 2021 jobs in that industry "
     "(counted where people work); this assumes output per worker in an industry is the same across a state, and "
     "mixes 2021 jobs with the GSP year."},
    {"key": "science", "icon": "y-science", "emoji": "🔬", "label": "Science", "color": "#4fa3e0", "unit": "workers",
     "description": "Workers in professional, scientific and technical services and in information media and "
     f"telecommunications (ANZSIC M, J). {CENSUS}"},
    {"key": "culture", "icon": "y-culture", "emoji": "🎭", "label": "Culture", "color": "#b07ce0", "unit": "workers",
     "description": f"Workers in arts and recreation services (ANZSIC R). {CENSUS}"},
]

# state abbr: (pop 2021, pop 2025, GSP per person, weekly household income, weekly rent, unemployment, industry tilt)
STATES = {
    "NSW": (8_100_000, 8_500_000, 95_000, 1_800, 420, 0.050, {"finance": 1.3}),
    "VIC": (6_550_000, 7_000_000, 85_000, 1_750, 370, 0.050, {"manufacturing": 1.15}),
    "QLD": (5_200_000, 5_600_000, 85_000, 1_700, 400, 0.055, {"agriculture": 1.4, "mining": 1.5}),
    "SA": (1_800_000, 1_900_000, 78_000, 1_500, 320, 0.055, {"manufacturing": 1.1}),
    "WA": (2_750_000, 3_000_000, 140_000, 1_800, 360, 0.050, {"mining": 3.5}),
    "TAS": (565_000, 580_000, 70_000, 1_350, 300, 0.060, {"agriculture": 1.6}),
    "NT": (247_000, 255_000, 125_000, 2_100, 400, 0.045, {"public_admin": 1.7, "mining": 1.8}),
    "ACT": (455_000, 480_000, 115_000, 2_400, 480, 0.035, {"public_admin": 4.0, "agriculture": 0.05}),
}
OTHER_TERRITORIES = (5_000, 5_000)  # in the nation's totals only

# Cities: id, kind, name, full, states, UCL point (lon, lat), area km², pop 2021, pop 2025, weekly income, weekly rent,
# unemployment, industry tilt, SA2 sample. Canberra (8ACTE) is the whole ACT, so its GDP is the ACT's GSP (no ≈).
CITIES = [
    ("1GSYD", "gccsa", "Sydney", "Greater Sydney (Greater Capital City Statistical Area)", ["NSW"],
     (150.9320, -33.8493), 12368, 5_250_000, 5_500_000, 2_000, 450, 0.050,
     {"finance": 1.6, "professional": 1.3, "information": 1.4, "agriculture": 0.1, "mining": 0.2},
     ["102011028", "102011029", "102011030", "102011031", "102011032", "102011033", "102011034", "102011035"]),
    ("2GMEL", "gccsa", "Melbourne", "Greater Melbourne (Greater Capital City Statistical Area)", ["VIC"],
     (145.0460, -37.7959), 9993, 4_950_000, 5_350_000, 1_900, 400, 0.052,
     {"professional": 1.25, "finance": 1.2, "arts": 1.2, "agriculture": 0.1, "mining": 0.15},
     ["206011106", "206011107", "206011109", "206011495", "206011496", "206011497", "206011498", "206021110"]),
    ("3007", "sua", "Gold Coast–Tweed Heads", "Gold Coast - Tweed Heads (Significant Urban Area)", ["QLD", "NSW"],
     (153.3693, -28.0094), 1251, 700_000, 760_000, 1_700, 500, 0.055,
     {"construction": 1.4, "accommodation": 1.6, "arts": 1.5, "agriculture": 0.2, "mining": 0.2},
     ["112031250", "112031254", "112031550", "309011224", "309011225", "309011226", "309011227", "309021230"]),
    ("8ACTE", "gccsa", "Canberra", "Australian Capital Territory (Greater Capital City Statistical Area)", ["ACT"],
     (149.1010, -35.3871), 2358, 455_000, 480_000, 2_400, 480, 0.035,
     {"public_admin": 4.0, "agriculture": 0.05, "mining": 0.05, "manufacturing": 0.3},
     ["801011001", "801011002", "801011003", "801011004", "801011005", "801011006", "801011007", "801011008"]),
    ("2008", "sua", "Geelong", "Geelong (Significant Urban Area)", ["VIC"],
     (144.3476, -38.1537), 1329, 280_000, 305_000, 1_600, 350, 0.055,
     {"manufacturing": 1.3, "health": 1.2, "agriculture": 0.4},
     ["203021037", "203021039", "203021040", "203021042", "203021044", "203021045", "203021046", "203021047"]),
    ("3017", "sua", "Townsville", "Townsville (Significant Urban Area)", ["QLD"],
     (146.7529, -19.2593), 693, 181_000, 190_000, 1_650, 350, 0.065,
     {"public_admin": 1.8, "mining": 1.3, "health": 1.2, "agriculture": 0.5},
     ["318021467", "318021468", "318021469", "318021470", "318021471", "318021472", "318021474", "318021475"]),
]

# Citizens (citizens.json AU categories), made-up national shares and per-city tilts.
GROUPS = {
    "workforce": [("managers", "Managers", 0.137), ("professionals", "Professionals", 0.252),
                  ("technicians_trades", "Technicians & trades workers", 0.125),
                  ("community_personal", "Community & personal service workers", 0.117),
                  ("clerical_admin", "Clerical & administrative workers", 0.128), ("sales", "Sales workers", 0.083),
                  ("machinery_drivers", "Machinery operators & drivers", 0.062), ("labourers", "Labourers", 0.096)],
    "age": [("child", "Children (0–17)", 0.22), ("young", "Young adults (18–34)", 0.24),
            ("midlife", "Middle-aged (35–64)", 0.37), ("elder", "65 and over", 0.17)],
    "commute": [("drove_alone", "Car, as driver", 0.53), ("carpool", "Car, as passenger", 0.04),
                ("transit", "Public transport", 0.05), ("walk", "Walked only", 0.03),
                ("other", "Bicycle, motorbike, taxi & other", 0.04), ("home", "Worked at home", 0.31)],
    "education": [("no_qualification", "No non-school qualification", 0.38), ("certificate", "Certificate I–IV", 0.22),
                  ("diploma", "Advanced diploma & diploma", 0.11), ("bachelors", "Bachelor degree", 0.19),
                  ("postgraduate", "Graduate diploma, certificate & postgraduate degree", 0.10)],
    "nativity": [("australia", "Born in Australia", 0.70),
                 ("english_speaking", "Born in a main English-speaking country", 0.09),
                 ("other_overseas", "Born in another country", 0.21)],
}
ROWS = {
    "workforce": "Employed persons 15+ by occupation (ANZSCO 2013 major group)",
    "age": "Usual residents by age",
    "commute": "Employed persons by method of travel to work on Census day, 10 August 2021 (excludes did not go to "
               "work). Greater Sydney and Greater Melbourne were in COVID-19 lockdown that day, so working at "
               "home is far above normal there.",
    "education": "Persons 25+ by highest non-school qualification",
    "nativity": "Usual residents by country of birth",
}
CITIZEN_TILT = {
    "1GSYD": {"professionals": 1.2, "labourers": 0.8, "transit": 2.4, "drove_alone": 0.7, "home": 1.3,
              "postgraduate": 1.5, "bachelors": 1.2, "other_overseas": 1.7, "australia": 0.8},
    "2GMEL": {"professionals": 1.15, "transit": 2.0, "drove_alone": 0.75, "home": 1.35, "postgraduate": 1.4,
              "other_overseas": 1.6, "australia": 0.82},
    "3007": {"sales": 1.3, "community_personal": 1.3, "home": 0.5, "drove_alone": 1.4, "elder": 1.1,
             "english_speaking": 1.6, "other_overseas": 0.6},
    "8ACTE": {"professionals": 1.4, "clerical_admin": 1.3, "machinery_drivers": 0.4, "labourers": 0.5,
              "postgraduate": 2.0, "home": 1.4, "drove_alone": 0.8},
    "2008": {"technicians_trades": 1.2, "home": 0.7, "drove_alone": 1.3, "other_overseas": 0.6, "australia": 1.15},
    "3017": {"community_personal": 1.3, "machinery_drivers": 1.2, "home": 0.2, "drove_alone": 1.55, "young": 1.15,
             "other_overseas": 0.35, "australia": 1.2, "postgraduate": 0.6},
}
MEDIAN_AGE = {"_nation": 38.0, "1GSYD": 37.0, "2GMEL": 37.0, "3007": 40.0, "8ACTE": 35.0, "2008": 40.0, "3017": 34.0}
UNIVERSE = {"workforce": 0.48, "age": 1.0, "commute": 0.40, "education": 0.69, "nativity": 0.94}  # share of residents


def jobs_for(employed: int, tilt: dict) -> dict[str, int]:
    """Workers per ANZSIC key: national shares × tilt, renormalised to 97% of employed (3% not stated)."""
    w = {k: s * tilt.get(k, 1.0) for k, (_, s) in INDUSTRIES.items()}
    tot = sum(w.values())
    return {k: int(round(employed * 0.97 * v / tot, -1)) for k, v in w.items()}


def yields_for(jobs: dict, gdp) -> dict:
    out = {k: sum(jobs[i] for i in inds) for k, inds in YIELD_INDUSTRIES.items()}
    return {"food": out["food"], "production": out["production"], "gold": gdp, "science": out["science"],
            "culture": out["culture"]}


def series(p21: int, p25: int) -> dict[str, int]:
    n = len(SERIES) - 1
    return {str(y): int(round(p21 + (p25 - p21) * i / n, -2)) if i < n else p25 for i, y in enumerate(SERIES)}


def basis(stat: str) -> dict:
    return {"stat": stat, "what": "established house transfers" if stat == "median" else "residential dwellings",
            "period": "2026-Q3", "source": "abs_dwelling_prices"}


def econ(p21, p25, weekly_income, weekly_rent, unemp, tilt, gdp, home=None, home_stat=None) -> dict:
    census_pop = int(round(p21 * 0.97, -3))
    employed = int(round(census_pop * 0.48, -3))
    jobs = jobs_for(employed, tilt)
    income, rent = weekly_income * 52, round(weekly_rent * 52 / 12)
    return {
        "population": p25, "census_population": census_pop, "employed": employed, "yields": yields_for(jobs, gdp),
        "jobs": jobs, "median_income": income, "median_rent": rent, "median_mortgage": weekly_rent * 4 + 300,
        "home_value": home, "home_value_basis": basis(home_stat) if home else None, "unemployment": unemp,
        "rent_burden": round(0.25 + weekly_rent / weekly_income / 2, 3), "gdp": gdp, "gdp_year": GDP_YEAR,
        "gdp_by_industry": None, "gdp_undisclosed": None, "gdp_estimated": None,
        "growth": round(p25 / p21 - 1, 4), "growth_years": [CENSUS_YEAR, YEAR],
    }


def state_ranks(states: list[dict]) -> None:
    for s in states:
        s["ranks"] = {}
    for y in YIELDS:
        k = y["key"]
        for r, s in enumerate(sorted(states, key=lambda s: -s["yields"][k]), 1):
            s["ranks"][k] = r


def citizen_row(cid: str | None, residents: int, nat: dict | None) -> dict:
    tilt = CITIZEN_TILT.get(cid, {})
    row = {}
    for name, cats in GROUPS.items():
        total = round(residents * UNIVERSE[name])
        w = {k: s * tilt.get(k, 1.0) for k, _, s in cats}
        tw = sum(w.values())
        counts = largest_remainder({k: total * v / tw for k, v in w.items()}, total)
        r = {"total": total, "counts": counts, "shares": {k: round(v / total, 3) for k, v in counts.items()}}
        if name in ("workforce", "age", "commute"):
            r["figures"] = largest_remainder(counts, {"workforce": 20, "age": 10, "commute": 10}[name])
        if name == "age":
            r["median"] = MEDIAN_AGE[cid or "_nation"]
        if name == "education":
            r["bachelors_plus"] = round((counts["bachelors"] + counts["postgraduate"]) / total, 4)
        if name == "nativity":
            r["foreign_born"] = round((counts["english_speaking"] + counts["other_overseas"]) / total, 4)
        row[name] = r
    row["specialists"] = specialists(row, nat) if nat else []
    if nat:
        row["reliable"] = True
    return row


def main() -> None:
    world = json.loads((WEB / "world.json").read_text())
    if world.get("region") != "au":
        raise SystemExit("web/data/world.json is not the AU build")
    grid, proj = HexGrid(**world["grid"]), MapProjection(**{k: world["projection"][k] for k in (
        "min_x", "max_y", "margin", "lat1", "lat2", "lat0", "lon0")})
    owner, abbrs = world["owner"], [s["abbr"] for s in world["states"]]
    m0_states = {s["abbr"]: s for s in json.loads((WEB / "states.json").read_text())}

    # states.json
    states = []
    for st in world["states"]:
        p21, p25, gsp_pc, inc, rent, unemp, tilt = STATES[st["abbr"]]
        m0 = m0_states[st["abbr"]]
        gdp = int(round(p25 * gsp_pc, -6))
        row = {"_fixture": FIXTURE, "fips": st["fips"], "abbr": st["abbr"], "name": st["name"],
               **econ(p21, p25, inc, rent, unemp, tilt, gdp, round(inc * 450, -4), "mean"),
               "gdp_outside_cities": None, "estimates": ["gdp_outside_cities"],
               "unemployment_latest": {"rate": round(unemp - 0.01, 3), "period": "2026-10",
                                       "basis": "trend", "source": "abs_labour_force"},
               "label": m0["label"], "land": m0["land"], "energy": None}
        states.append(row)
    state_ranks(states)
    by_abbr = {s["abbr"]: s for s in states}

    # nation.json: the states plus Other Territories
    p21 = sum(STATES[a][0] for a in STATES) + OTHER_TERRITORIES[0]
    p25 = sum(STATES[a][1] for a in STATES) + OTHER_TERRITORIES[1]
    nat_econ = econ(p21, p25, 1_750, 380, 0.051, {}, sum(s["gdp"] for s in states) + 1_000_000_000, 900_000, "mean")
    nation = {
        "_fixture": FIXTURE, "vintage": f"Census {CENSUS_YEAR} · ERP {YEAR}", "year": YEAR, "census_year": CENSUS_YEAR,
        "gdp_vintage": f"ABS State Accounts {GDP_YEAR - 1}-{GDP_YEAR % 100:02d} (cities ≈ estimated)", "currency": "AUD",
        "city_set": "FIXTURE: 6 of the 50 cities (8 capital GCCSAs + SUAs with ERP ≥ 30,000 at 30 June 2025)",
        "nation": {**nat_econ, "estimates": [],
                   "unemployment_latest": {"rate": 0.041, "period": "2026-10", "basis": "seasonally adjusted",
                                           "source": "abs_labour_force"}},
        "yields": YIELDS, "industries": {k: v[0] for k, v in INDUSTRIES.items()},
    }

    # cities.json
    cities, taken = [], {}
    hex_area = 3 * math.sqrt(3) / 2 * grid.radius ** 2
    for (cid, kind, name, full, sts, (lon, lat), area, c21, c25, inc, rent, unemp, tilt, sa2s) in CITIES:
        x, y = proj(lon, lat)
        cell = grid.cell_at(x, y)
        if owner[cell] < 0:  # nudge a coastal point onto land
            cell = min((c for c in [cell, *grid.neighbours(cell)] if owner[c] >= 0),
                       key=lambda c: math.dist(grid.center(*grid.col_row(c)), (x, y)))
        if cid == "8ACTE":
            gdp_by_state, est = {"ACT": by_abbr["ACT"]["gdp"]}, []
        else:  # fake: per-person GSP × 1.05, the city's population split 85/15 between its states when cross-border
            split = [1.0] if len(sts) == 1 else [0.85, 0.15]
            gdp_by_state = {a: int(round(c25 * f * by_abbr[a]["gdp"] / by_abbr[a]["population"] * 1.05, -6))
                            for a, f in zip(sts, split)}
            est = ["gdp", "yields.gold", "gdp_by_state"]
        gdp = sum(gdp_by_state.values())
        home = round(inc * 600, -4) if kind == "gccsa" else None
        radius = math.sqrt(area / math.pi) if area > hex_area else 0
        taken.setdefault(cid, set())
        city = {"_fixture": FIXTURE, "id": cid, "kind": kind, "name": name, "full": full, "states": sts,
                "metro": True, "capital": cid == "8ACTE", "x": round(x, 1), "y": round(y, 1), "cell": cell,
                **econ(c21, c25, inc, rent, unemp, tilt, gdp, home, "median"), "gdp_by_state": gdp_by_state,
                "estimates": est,
                "counties": sorted(sa2s), "pop_series": series(c21, c25), "_radius": radius}
        cities.append(city)
    cities.sort(key=lambda c: -c["population"])
    claimed: set[int] = set()
    for c in cities:  # biggest first: a cell joins at most one footprint
        fp = {c["cell"]}
        for i, o in enumerate(owner):
            if o >= 0 and i not in claimed and math.dist(grid.center(*grid.col_row(i)), (c["x"], c["y"])) <= c["_radius"]:
                fp.add(i)
        claimed |= fp
        c["footprint"] = sorted(fp)
        del c["_radius"]
    add_ranks(cities)
    for s in states:  # the remainder of each state's GSP outside the fixture's cities
        s["gdp_outside_cities"] = s["gdp"] - sum(c["gdp_by_state"].get(s["abbr"], 0) for c in cities)

    # citizens.json
    nat_row = citizen_row(None, nation["nation"]["census_population"], None)
    groups = {name: [{"key": k, "label": label, "icon": f"c-{k.replace('_', '-')}",
                      "lines": "FIXTURE (the DataPack table and columns summed go here)"} for k, label, _ in cats]
              for name, cats in GROUPS.items()}
    citizens = {
        "_fixture": FIXTURE, "version": 1, "vintage": f"Census {CENSUS_YEAR}", "year": CENSUS_YEAR,
        "sources": ["abs_census_gcp_2021"], "figures": {"workforce": 20, "age": 10, "commute": 10}, "rows": ROWS,
        "groups": groups,
        "rule": {"specialist_high": 1.5, "specialist_low": 0.67, "min_share": 0.01, "max_high": 4, "max_low": 2,
                 "text": "A category is a specialist when its share is at least 1.5× (up to 4, strongest first) or at "
                         "most 0.67× (up to 2) the Australian share; categories under 1% both here and nationally are "
                         "skipped."},
        "national": nat_row,
        "cities": {c["id"]: citizen_row(c["id"], c["census_population"], nat_row) for c in cities},
    }

    OUT.mkdir(parents=True, exist_ok=True)
    for name, doc in (("cities.json", cities), ("states.json", states), ("nation.json", nation),
                      ("citizens.json", citizens)):
        (OUT / name).write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n")
    print(f"wrote {OUT.relative_to(ROOT)}: {len(cities)} cities, {len(states)} states "
          f"(footprints {[len(c['footprint']) for c in cities]})")


if __name__ == "__main__":
    main()
