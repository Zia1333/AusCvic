"""Australia, milestone M3: resources.json (power stations, storage, LNG, mines) and states.json `energy`.

docs/DATA_CONTRACTS.md "AU M3", resources.json. Locations come from Geoscience Australia (power stations, batteries,
mines) or a curated hand-placed list (LNG plants). A power station's status and MW come from its market register:
in the NEM, AEMO's registration (every current generating unit of the station's AEMO entries, matched by name, with
a few documented splits and merges in NEM_STATIONS); in WA's South West Interconnected System, AEMO's WEM facility
list (WEM_STATIONS). Stations in neither market (the NT, Mount Isa's grid, WA's north-west) keep GA's status and MW,
marked as an estimate with a `data_note`. Mines are GA AIMR 2025 producing mines whose name GA Operating Mines 2025
lists as an operating mine (the nearest operating mine within 20 km is used only when the name is not in that list);
their value is the AIMR resource size class, never summed. One item per site and type. The build prints the site
count per type and flags any type with fewer than 1 or more than 60 sites.

states.json `energy` is filled here (MW of the mapped sites per state), by updating the file au_m1 wrote.
"""

from __future__ import annotations

import json
import math
import re
import statistics
from collections import defaultdict
from datetime import datetime, timezone

from ..core.paths import WEB_DATA
from ..core.store import load_interim, write_web
from ..core.text import month_label
from ..sources.ga_minerals import class_bounds
from .au_m3_common import Grid, city_lookup, load_web, slug, unique_ids

REQUIRES = ["world.json", "cities.json", "ga_major_power_stations", "ga_battery_storage", "nemweb_registration",
            "wem_facilities", "lng_plants", "ga_aimr_2025", "ga_operating_mines_2025"]
PRODUCES = ["resources.json"]
REGIONS = {"au"}

NEM_STATES = {"NSW", "ACT", "VIC", "QLD", "SA", "TAS"}
OFF_NEM = {"Mica Creek", "Diamantina"}  # Mount Isa's isolated grid (Queensland, not in the NEM)
SWIS_LAT = -27.5  # WA stations south of this latitude are in the SWIS (the WEM); the Pilbara and Kimberley are not
NOT_POWER_STATIONS = {"Tomago Aluminium Smelter", "Capral (Aluminium Smelter)"}  # GA rows that are loads, not stations
SITES_RANGE = (1, 60)
NULL_SCORE = 0.5
YEAR_RANGE = (1950, 2026)

# GA feature_name → (AEMO STATIONIDs, DUID regex or None = every current generating unit, pumped hydro?). GA rows
# sharing an entry become one item. Entries are needed only where a name match would be wrong: AEMO stations split
# (Torrens Island A and B, Tallawarra A and B share one station) or merged (Murray 1 and 2 are one unit), names that
# differ, and pumped hydro. Every other NEM row is matched by name (nem_match).
NEM_STATIONS = {
    "Vales Point B": (("VP",), None, False), "Callide B": (("CALLIDE",), r"^CALL_B_\d$", False),
    "Callide C": (("CALLIDEC",), None, False), "Mt Piper": (("MP",), None, False), "Gladstone": (("G/STONE",), None, False),
    "Torrens Island B": (("TORRIS",), r"^TORRB\d$", False), "Torrens Island A": (("TORRIS",), r"^TORRA\d$", False),
    "Tallawarra": (("TALLAWAR",), r"^TALWA1$", False), "Tallawarra B": (("TALLAWAR",), r"^TALWB1$", False),
    "Braemar 2": (("B2PS",), None, False), "Braemar 1": (("BRAEMARA",), None, False),
    "Pelican Point": (("NPPPPS",), None, False), "Swanbank E": (("SWANBANK",), r"^SWAN_E$", False),
    "Valley Power (Peaking Facility)": (("VPGS",), None, False), "Wallerawang C": (("WW",), None, False),
    "Murray 1": (("MURRAY",), None, False), "Murray 2": (("MURRAY",), None, False),
    "Tumut 1 (Upper Tumut)": (("SNOWY2",), None, False), "Tumut 2 (Upper Tumut)": (("SNOWY2",), None, False),
    "Bogong (Mount Beauty Hydro Scheme)": (("MCKAY",), None, False),
    "Tumut 3": (("SNOWY1",), None, True), "Wivenhoe Hydroelectric": (("WIVENHOE",), None, True),
    "Bendeela (Shoalhaven Scheme)": (("SHOALHAV",), None, True),
    "Kangaroo Valley (Shoalhaven Scheme)": (("SHOALHAV",), None, True),
}
MERGED_NAMES = {("MURRAY",): "Murray 1 and 2", ("SNOWY2",): "Upper Tumut (Tumut 1 and 2)",
                ("SHOALHAV",): "Shoalhaven Scheme (Bendeela and Kangaroo Valley)"}
# GA feature_name (SWIS) → regex of WEM facility codes. A SWIS row at or above its threshold that is not here, or whose
# facilities are not registered (Muja C: units 5 and 6 are gone), is left out.
WEM_STATIONS = {
    "Muja D": r"^MUJA_G[78]$", "Muja C": r"^MUJA_G[56]$", "Collie (Bluewaters)": r"^BW\d_BLUEWATERS_G\d$",
    "Collie A": r"^COLLIE_G1$", "Pinjar": r"^PINJAR_GT\d+$", "Wagerup": r"^ALINTA_WGP_(GT|U2)$",
    "Neerabup": r"^NEWGEN_NEERABUP_GT1$", "Kwinana Newgen": r"^NEWGEN_KWINANA_CCG1$", "Kemerton": r"^KEMERTON_GT1\d$",
    "Kwinana High Efficiency Gas Turbine Plant": r"^KWINANA_GT[23]$", "Cockburn": r"^COCKBURN_CCG1$",
    "Pinjarra Bauxite Mine And Alumina Refinery": r"^ALINTA_PNJ_U\d$",
}
FUEL = {"coal_plant": ("coal",), "gas_plant": ("gas", "methane"), "hydro": ("hydro",), "pumped_storage": ("hydro",)}
NAME_STOP = {"power", "station", "ps", "hydro", "hydroelectric", "scheme", "the", "and", "plant", "gas", "turbine",
             "turbines", "facility", "peaking", "project", "nett", "off"}

# Explicit per-site overrides (contract "AU M3": documented exceptions). (type, AIMR name) → note; the item's score is
# capped at the median score of its type so a doubtful class cannot make it the type's headline site.
DATA_NOTES = {("iron", "kara"): "GA AIMR 2025 publishes this size class; it looks anomalous for this mine."}  # _norm name


def _t(id, name, category, group, emoji, color, kind, unit, mn, per, rule, sources, extra=""):
    return {"id": id, "name": name, "category": category, "group": group, "emoji": emoji, "icon": f"r-{id}",
            "color": color, "unit": unit, "value_kind": kind,
            "threshold": {"min": mn, "unit": unit, "per": per, "text": rule},
            "description": f"{rule} {extra}".strip(), "source": sources[0], "sources": sources}


MARKET_RULE = ("Status and MW come from the market registers: AEMO's NEM registration (every current generating unit; "
               "so Liddell, Wallerawang C and Torrens Island A are out) and AEMO's WEM facility list for WA's south-west "
               "grid. Stations outside both markets keep Geoscience Australia's status and MW, marked ≈.")
CLASS_NOTE = ("Values are GA AIMR 2025 resource size classes (total identified resources, status 2024), not annual "
              "production; they are never added up. Only mines that GA Operating Mines 2025 lists as operating are "
              "shown.")
TYPES = [
    _t("coal_plant", "Coal power station", "energy", "power", "🏭", "#5a5a5a", "capacity", "MW", 400, "site",
       "Coal power stations of at least 400 MW, operating.", ["ga_major_power_stations", "nemweb_registration",
                                                               "wem_facilities"], MARKET_RULE),
    _t("gas_plant", "Gas power station", "energy", "power", "⚡", "#f08a24", "capacity", "MW", 300, "site",
       "Gas power stations of at least 300 MW, operating.", ["ga_major_power_stations", "nemweb_registration",
                                                              "wem_facilities"], MARKET_RULE),
    _t("hydro", "Hydro power station", "energy", "power", "💧", "#3fa7d6", "capacity", "MW", 250, "site",
       "Hydro power stations of at least 250 MW (not pumped hydro), operating.",
       ["ga_major_power_stations", "nemweb_registration"], MARKET_RULE),
    _t("wind", "Wind farms", "energy", "power", "🌬️", "#9fd8cb", "capacity", "MW", 400, "hex",
       "Wind farms totalling at least 400 MW in a hex, operating.", ["ga_major_power_stations"],
       "Geoscience Australia's operational wind farms only."),
    _t("solar", "Solar farms", "energy", "power", "☀️", "#ffc93c", "capacity", "MW", 300, "hex",
       "Solar farms totalling at least 300 MW in a hex, operating (no rooftop solar).", ["ga_major_power_stations"],
       "Geoscience Australia's operational utility-scale solar farms only."),
    _t("pumped_storage", "Pumped hydro", "energy", "storage", "🔄", "#2f7fb8", "capacity", "MW", None, "operating",
       "Every operating pumped-hydro station (generating capacity).", ["ga_major_power_stations", "nemweb_registration"],
       MARKET_RULE),
    _t("battery", "Battery storage", "energy", "storage", "🔋", "#7bc96f", "capacity", "MW", 250, "hex",
       "Grid batteries totalling at least 250 MW in a hex, in service (NEM only).", ["ga_battery_storage"],
       "Geoscience Australia's NEM batteries in service (AEMO inventory, July 2024), nameplate MW with MWh in the "
       "detail. Batteries commissioned since, and every WA battery, are not mapped."),
    _t("lng", "LNG export plant", "energy", "gas", "🚢", "#4f8fb8", "capacity", "Mt/yr", None, "operating",
       "Every operating LNG export plant.", ["lng_plants"],
       "A curated list; positions are hand-placed (≈). No capacity is shown: none is published under an open licence. "
       "Offshore gas fields are not mapped."),
]
MINERAL_TYPES = [
    # id, name, group, emoji, color, per, min, threshold text
    ("iron", "Iron ore mine", "bulk", "⛓️", "#8a4b2a", "operating", None, "Every operating iron ore mine."),
    ("coal_mine", "Coal mine", "bulk", "⛏️", "#4a4038", "class", 500,
     "Black coal mines with resources of at least 500 Mt, and brown coal mines of at least 1,000 Mt (AIMR class)."),
    ("bauxite", "Bauxite mine", "bulk", "🪨", "#b5653a", "operating", None,
     "Every operating bauxite mine (alumina refineries are not mapped)."),
    ("gold", "Gold mine", "metals", "🥇", "#d4af37", "class", 100,
     "Gold mines with resources of at least 100 t (AIMR class)."),
    ("copper", "Copper mine", "metals", "🥉", "#b87333", "class", 1,
     "Copper mines with resources of at least 1 Mt of copper (AIMR class)."),
    ("nickel", "Nickel mine", "metals", "🔩", "#6f8f7f", "operating", None, "Every operating nickel mine."),
    ("lead_zinc", "Zinc-lead mine", "metals", "🪙", "#7d8a99", "class", 1,
     "Zinc-lead mines with resources of at least 1 Mt (AIMR class)."),
    ("lithium", "Lithium mine", "critical", "🧪", "#c7e3f0", "operating", None, "Every operating lithium mine."),
    ("rare_earths", "Rare-earth mine", "critical", "🧲", "#b05fc7", "operating", None, "Every operating rare-earth mine."),
    ("uranium", "Uranium mine", "critical", "⚛️", "#6fcf3f", "operating", None, "Every operating uranium mine."),
]
SHEET_MIN = {"Figure 10 Brown Coal": 1000}  # per-sheet class threshold where it differs from the type's
# GA Operating Mines commodity groups for the 20 km fallback (used only when the AIMR name is not in that list).
AOM_GROUPS = {"iron": ("Iron ore",), "coal_mine": ("Coal",), "bauxite": ("Bauxite",), "gold": ("Precious metals",),
              "copper": ("Base metals - Cu",), "nickel": ("Battery/alloy metals - Ni",),
              "lead_zinc": ("Base metals - Zn",), "lithium": ("Battery/alloy metals - Li",),
              "rare_earths": ("Rare earth", "Heavy mineral sands - Ti, Zr, REE"),
              "uranium": ("Uranium", "Base metals - Cu, Au, U")}
MATCH_KM = 20.0
SAME_SITE_KM = 0.05  # two AIMR rows of one type at the same point (within 50 m) are one site
SHEET_LABEL = {"Figure 18 Iron Ore": "Iron ore", "Figure 9 Black Coal": "Black coal", "Figure 10 Brown Coal": "Brown coal",
               "Figure 8 Bauxite": "Bauxite", "Figure 15 Gold": "Gold", "Figure 12 Copper": "Copper",
               "Figure 25 Nickel": "Nickel", "Figure 19 Lead-zinc": "Zinc-lead",
               "Fig20Lithium Tantalum & Niobium": "Lithium", "Figure 29 Rare Earth Elements": "Rare-earth",
               "Figure 34 Uranium": "Uranium"}


def mineral_types(units: dict[str, str]) -> list[dict]:
    out = []
    for tid, name, group, emoji, color, per, mn, rule in MINERAL_TYPES:
        out.append(_t(tid, name, "mineral", group, emoji, color, "resource_class", f"{units[tid]} (resource class)", mn,
                      per, rule, ["ga_aimr_2025", "ga_operating_mines_2025"], CLASS_NOTE))
    return out


# ---------------------------------------------------------------- power


def _kind(s: dict) -> str | None:
    d, t, f = s["primary_fuel_type_descriptor"] or "", s["technology_type"] or "", s["primary_fuel_type"] or ""
    if d.startswith("Coal"):
        return "coal_plant"
    if d.startswith("Natural Gas"):
        return "gas_plant"
    if "Pumped Storage" in t:
        return "pumped_storage"
    if f == "Water" or "Hydropower" in t:
        return "hydro"
    if f == "Wind":
        return "wind"
    if f == "Solar":
        return "solar"
    return None


def _year(s) -> int | None:
    """GA `attribute_source_date` (epoch milliseconds, or an ISO date string) → year, or None."""
    v = s.get("attribute_source_date")
    if isinstance(v, (int, float)) and v > 0:
        return datetime.fromtimestamp(v / 1000, tz=timezone.utc).year
    m = re.match(r"((?:19|20)\d{2})-", str(v or ""))
    return int(m.group(1)) if m else None


def _tokens(name: str) -> set[str]:
    return {w for w in re.findall(r"[a-z0-9]+", name.lower()) if w not in NAME_STOP}


def nem_units(units: dict, stations, pattern: str | None, fuel: tuple[str, ...]) -> tuple[float, list[str], int]:
    """(registered MW of the current generating units, their DUIDs, all matched units) at AEMO `stations`. Only
    scheduled or semi-scheduled units of the item's fuel count: NON-SCHEDULED units (Gordon's GOVILLB1 placeholder,
    Eraring's ERGT01 gas turbine) and units ending in NL<n> never do."""
    rx = re.compile(pattern) if pattern else None
    mw, cur, n = 0.0, [], 0
    for d, u in units.items():
        if u["station"] not in stations or u["dispatch"] != "GENERATOR" or re.search(r"NL\d*$", d):
            continue
        if u.get("schedule") == "NON-SCHEDULED":
            continue
        if (rx and not rx.match(d)) or not any(f in " ".join(u["sources"]).lower() for f in fuel):
            continue
        n += 1
        if u["current"]:
            cur.append(d)
            mw += u["registered_mw"] or 0
    return mw, sorted(cur), n


def nem_match(units: dict, name: str, state: str) -> tuple[str, ...]:
    """AEMO stations named exactly like the GA station (ignoring words such as 'power station'), else those whose
    name holds every word of the GA name; region = the GA state. GA 'Poatina' → PTINA110 and PTINA220, both named
    'Poatina Power Station'."""
    want = _tokens(name)
    region = "NSW1" if state == "ACT" else f"{state}1"
    if not want:
        return ()
    names = {(u["station"], frozenset(_tokens(u["station_name"]))) for u in units.values() if u["region"] == region}
    exact = sorted({st for st, t in names if t == want})  # 'Tarong' must not also take 'Tarong North'
    return tuple(exact or sorted({st for st, t in names if want <= t}))


def power_items(g: Grid, ga: list[dict], nem: dict, wem: dict) -> tuple[list[dict], list[str]]:
    units, month = nem["units"], nem["month"]
    nem_year = int(month[:4])
    facilities, extracted = wem["facilities"], wem["extracted"]
    items, notes = [], []
    mins = {t["id"]: t["threshold"]["min"] for t in TYPES}
    groups: dict[tuple, list[dict]] = defaultdict(list)
    for s in ga:
        k = _kind(s)
        if k not in FUEL or s["feature_name"] in NOT_POWER_STATIONS or s["status"] == "Decommissioned":
            continue
        name = s["feature_name"]
        if s["state"] in NEM_STATES and name not in OFF_NEM:
            entry = NEM_STATIONS.get(name)
            if entry is None:
                st = nem_match(units, name, s["state"])
                if not st:
                    if (s["mw"] or 0) >= (mins.get(k) or 250):
                        notes.append(f"NEM station not found in AEMO's registration, left out: {name} ({s['mw']} MW)")
                    continue
                entry = (st, None, k == "pumped_storage")
            groups[entry].append(s)
            continue
        if s["state"] == "WA" and s["lat"] is not None and s["lat"] < SWIS_LAT:
            rx = WEM_STATIONS.get(name)
            if rx is None:
                if (s["mw"] or 0) >= (mins.get(k) or 250):
                    notes.append(f"WA (SWIS) station not tied to WEM facilities, left out: {name} ({s['mw']} MW)")
                continue
            codes = sorted(c for c in facilities if re.match(rx, c))
            mw = round(sum(facilities[c]["mw"] or 0 for c in codes))
            if not codes:
                notes.append(f"{name}: no registered WEM facility, left out")
                continue
            if mins.get(k) is not None and mw < mins[k]:
                continue
            items.append(_power_item(g, k, name, s, mw, f"{len(codes)} WEM facilit{'y' if len(codes) == 1 else 'ies'} "
                                     f"registered ({extracted[:4] if extracted else 'n.d.'})", nem_year,
                                     {"source": "wem_facilities", "refs": codes, "status": "registered"}))
            continue
        # NT, Mount Isa's grid and WA's north-west: GA status and MW, marked as estimates
        if s["status"] != "Operational" or s["mw"] is None or (mins.get(k) is not None and s["mw"] < mins[k]):
            continue
        y = _year(s)
        it = _power_item(g, k, name, s, s["mw"], f"{s['number_of_units'] or '?'} units", y,
                         {"source": "ga_major_power_stations", "refs": [name], "status": s["status"]})
        it["estimates"] = ["status", "value"]
        it["data_note"] = (f"Outside the NEM and WEM: status and capacity as Geoscience Australia lists them "
                           f"(attributes dated {y or 'n.d.'}); not confirmed by a market register.")
        items.append(it)
    for (stations, pattern, pumped), rows in groups.items():
        k = "pumped_storage" if pumped else _kind(rows[0])
        mw, cur, n = nem_units(units, stations, pattern, FUEL[k])
        lead = max(rows, key=lambda s: s["mw"] or 0)
        name = MERGED_NAMES.get(stations, lead["feature_name"]) if len(rows) > 1 else lead["feature_name"]
        if not cur:
            notes.append(f"{name}: no current AEMO unit ({n} ended), left out")
            continue
        if mins.get(k) is not None and mw < mins[k]:
            continue
        items.append(_power_item(g, k, name, lead, round(mw), f"{len(cur)} unit{'s' if len(cur) != 1 else ''} "
                                 f"registered with AEMO ({month_label(month)})", nem_year,
                                 {"source": "nemweb_registration", "refs": cur, "status": "current"}))
    return items, notes


def _power_item(g: Grid, k, name, s, mw, detail, year, register) -> dict:
    x, y, cell = g.place(s["lon"], s["lat"], rings=1)
    return {"id": f"{k}-{slug(name)}", "type": k, "name": name, "x": x, "y": y, "cell": cell, "value": mw,
            "value_class": None, "value_text": f"{mw:,.0f} MW", "value_year": year,
            "detail": f"{detail}, {s['state']}", "state": s["state"], "offshore": False, "curated": False,
            "estimates": [], "data_note": None, "register": register, "source": "ga_major_power_stations"}


def cluster_items(g: Grid, k: str, sites: list[dict], mn: float, source: str, detail_fn, status: str) -> list[dict]:
    """Sum `sites` ({name, lon, lat, mw, state, year}) per hex; one item per hex reaching `mn` MW, named after its
    largest site and placed at it. value_year = the newest data year among the hex's sites."""
    by_cell: dict[int, list[tuple]] = defaultdict(list)
    for s in sites:
        x, y, cell = g.place(s["lon"], s["lat"], rings=1)
        if cell >= 0:
            by_cell[cell].append((s, x, y))
    out = []
    for cell, group in by_cell.items():
        mw = sum(s["mw"] for s, _, _ in group)
        if mw < mn:
            continue
        lead, x, y = max(group, key=lambda t: t[0]["mw"])
        others = len(group) - 1
        years = [s["year"] for s, _, _ in group if s.get("year")]
        out.append({"id": f"{k}-{slug(lead['name'])}", "type": k,
                    "name": lead["name"] + (f" and {others} more" if others else ""), "x": x, "y": y, "cell": cell,
                    "value": round(mw), "value_class": None, "value_text": f"{mw:,.0f} MW",
                    "value_year": max(years) if years else None,
                    "detail": detail_fn(group), "state": lead["state"], "offshore": False, "curated": False,
                    "estimates": [], "data_note": None,
                    "register": {"source": source, "refs": sorted(s["name"] for s, _, _ in group), "status": status},
                    "source": source})
    return out


def renewables(g: Grid, ga: list[dict], batteries: list[dict]) -> list[dict]:
    out = []
    for k, mn in (("wind", 400), ("solar", 300)):
        sites = [{"name": s["feature_name"], "lon": s["lon"], "lat": s["lat"], "mw": s["mw"], "state": s["state"],
                  "year": _year(s)} for s in ga if _kind(s) == k and s["status"] == "Operational" and s["mw"]]
        out += cluster_items(g, k, sites, mn, "ga_major_power_stations",
                             lambda grp: f"{len(grp)} GA {'farm' if len(grp) == 1 else 'farms'} in the hex: "
                             + ", ".join(f"{s['name']} {s['mw']:,.0f} MW"
                                         for s, _, _ in sorted(grp, key=lambda t: -t[0]['mw'])[:4]), "Operational")
    seen, sites = set(), []
    for b in batteries:
        key = (b["name"], b["mw"], b["lat"], b["lon"])
        if b["status"] != "In Service" or not b["mw"] or not b["lat"] or not b["lon"] or key in seen:
            continue  # Hazelwood BESS has latitude 0 (and a duplicate row) in the GA layer
        seen.add(key)
        state = {"NSW1": "NSW", "VIC1": "VIC", "QLD1": "QLD", "SA1": "SA", "TAS1": "TAS"}.get(b["region"])
        sites.append({"name": b["name"], "lon": b["lon"], "lat": b["lat"], "mw": b["mw"], "mwh": b["mwh"],
                      "state": state, "year": 2024})
    out += cluster_items(g, "battery", sites, 250, "ga_battery_storage",
                         lambda grp: ", ".join(f"{s['name']} {s['mw']:,.0f} MW / {s['mwh'] or 0:,.0f} MWh"
                                               for s, _, _ in grp) + " (AEMO inventory via GA, July 2024)", "In Service")
    return out


def lng_items(g: Grid, plants: list[dict]) -> list[dict]:
    out = []
    for p in plants:
        x, y, cell = g.place(p["lon"], p["lat"], rings=3, offshore=p["offshore"])
        out.append({"id": f"lng-{slug(p['name'])}", "type": "lng", "name": p["name"], "x": x, "y": y, "cell": cell,
                    "value": None, "value_class": None, "value_text": "–", "value_year": None,
                    "detail": p["detail"] + "; position ≈ (hand-placed); no capacity shown", "state": p["state"],
                    "offshore": p["offshore"], "curated": True, "estimates": ["point"], "data_note": None,
                    "register": {"source": "lng_plants", "refs": [p["name"]], "status": "operating (curated)"},
                    "source": "lng_plants"})
    return out


# ---------------------------------------------------------------- mines


def _norm(name: str) -> str:
    n = re.sub(r"\b(mine|mines|project|operations?|complex|open cut|underground|pit|deposit)\b", " ", name.lower())
    return re.sub(r"[^a-z0-9]+", "", n)


def _km(g: Grid, a, b) -> float:
    (x1, y1), (x2, y2) = g.xy(*a), g.xy(*b)
    return math.hypot(x1 - x2, y1 - y2)


def class_text(cls: str, unit: str) -> str:
    t = cls.replace(" ", "").replace("-", "–")
    if t.startswith("<"):
        t = f"under {float(t[1:]):,g}"
    elif t.startswith(">"):
        t = f"over {float(t[1:]):,g}"
    else:
        a, b = t.split("–")
        t = f"{float(a):,g}–{float(b):,g}"
    return f"{t} {unit} (resource class)"


def name_variants(name: str) -> list[str]:
    """Normalised forms of an AIMR name to look up in Operating Mines: the whole name, then its part before the first
    comma or bracket ('Newlands, Suttor, Eastern (RCM), Newlands OC' → 'newlands')."""
    out = [_norm(name)]
    for sep in (",", "("):
        head = _norm(name.split(sep, 1)[0])
        if head and head not in out:
            out.append(head)
    return out


def operating_match(g: Grid, m: dict, tid: str, by_name: dict, operating: list[dict]):
    """(the GA Operating Mines row confirming an AIMR producing mine, how, its status). By name when the name is in
    Operating Mines (operating only if that row is an operating mine); the nearest operating mine of the type's
    commodity group within 20 km only when no form of the name is in the list at all (name_variants)."""
    rows = next((by_name[n] for n in name_variants(m["name"]) if n in by_name), None)
    if rows:
        op = [r for r in rows if r["status"] == "Operating mine"]
        return (op[0], "name", "Operating mine") if op else (rows[0], "name", rows[0]["status"])
    near = [(_km(g, (m["lon"], m["lat"]), (o["lon"], o["lat"])), o) for o in operating
            if o["group"].startswith(AOM_GROUPS[tid])]
    near = [t for t in near if t[0] <= MATCH_KM]
    if near:
        return min(near, key=lambda t: t[0])[1], "distance", "Operating mine"
    return None, None, None


def mine_items(g: Grid, aimr: dict, aom: list[dict]) -> tuple[list[dict], dict[str, str], list[str]]:
    operating = [m for m in aom if m["status"] == "Operating mine" and m["lat"] is not None]
    by_name: dict[str, list[dict]] = defaultdict(list)
    for m in aom:
        by_name[_norm(m["name"])].append(m)
    cands, units, notes = [], {}, []
    mins = {t[0]: t[6] for t in MINERAL_TYPES}
    for sheet, d in aimr["sheets"].items():
        tid, ladder, unit = d["type"], d["ladder"], d["unit"]
        units.setdefault(tid, unit)
        mn = SHEET_MIN.get(sheet, mins[tid])
        for m in d["mines"]:
            if m["lat"] is None or not m["class"]:
                continue
            lo = class_bounds(m["class"])[0]
            if mn is not None and lo < mn:
                continue
            match, how, status = operating_match(g, m, tid, by_name, operating)
            if status != "Operating mine":
                notes.append(f"{tid}: {m['name']} ({m['state']}) is producing in AIMR but "
                             + (f"'{status}' in GA Operating Mines 2025" if status else "not in GA Operating Mines 2025")
                             + ", left out")
                continue
            x, y, cell = g.place(m["lon"], m["lat"], rings=1)
            if cell < 0:
                notes.append(f"{tid}: {m['name']} has no AU land cell, left out")
                continue
            name = m["name"].title() if m["name"].isupper() else m["name"]
            value = lo if not m["class"].strip().startswith("<") else None
            cands.append({"id": f"{tid}-{slug(name)}", "type": tid, "name": name, "x": x, "y": y, "cell": cell,
                          "value": value, "value_class": m["class"], "value_text": class_text(m["class"], unit),
                          "value_year": 2024 if value is not None else None,
                          "detail": f"{SHEET_LABEL[sheet]} resources {class_text(m['class'], unit)} (GA AIMR 2025, "
                                    f"status 2024); operating in GA Operating Mines 2025"
                                    f"{'' if how == 'name' else ' (as ' + match['name'] + ')'}",
                          "state": m["state"] or g.state_of(cell), "offshore": False, "curated": False,
                          "estimates": [], "data_note": DATA_NOTES.get((tid, _norm(m["name"]))),
                          "register": {"source": "ga_operating_mines_2025", "refs": [match["name"]],
                                       "status": "Operating mine"},
                          "source": "ga_aimr_2025", "_lonlat": (m["lon"], m["lat"]),
                          "_score": (ladder.index(m["class"]) + 1) / len(ladder)})
    # one item per site and type: rows confirmed by the same Operating Mines row, or at the same point, are one site
    # (keep the larger class). Neighbouring mines with their own Operating Mines rows (Peak Downs, Caval Ridge) stay.
    items: list[dict] = []
    for it in sorted(cands, key=lambda it: (-it["_score"], it["name"])):
        dup = next((o for o in items if o["type"] == it["type"] and (
            o["register"]["refs"] == it["register"]["refs"] or _km(g, o["_lonlat"], it["_lonlat"]) < SAME_SITE_KM)), None)
        if dup:
            notes.append(f"{it['type']}: {it['name']} ({it['value_class']}) is the same site as {dup['name']} "
                         f"({dup['value_class']}), merged")
            continue
        items.append(it)
    for it in items:
        it.pop("_lonlat")
    return items, units, notes


# ---------------------------------------------------------------- assembly


def score(items: list[dict], kinds: dict[str, str]) -> None:
    best: dict[str, float] = {}
    for it in items:
        if kinds[it["type"]] == "capacity" and it["value"] is not None:
            best[it["type"]] = max(best.get(it["type"], 0), it["value"])
    for it in items:
        if kinds[it["type"]] == "capacity":
            s = it["value"] / best[it["type"]] if it["value"] is not None and best.get(it["type"]) else NULL_SCORE
        else:
            s = it.pop("_score")
        it["score"] = max(0.001, round(s, 3))
    for it in items:  # documented overrides: capped at the median score of the type
        if it.get("data_note") and it["type"] in {t for t, _ in DATA_NOTES}:
            med = statistics.median(o["score"] for o in items if o["type"] == it["type"])
            it["score"] = min(it["score"], round(med, 3))


def summarize(items: list[dict], types: list[dict], note: str) -> dict:
    kinds = {t["id"]: t for t in types}

    def blank(t):
        return {"count": 0, "value": 0 if t["value_kind"] == "capacity" else None, "unit": t["unit"]}

    nat = {t["id"]: blank(t) for t in types}
    sts: dict[str, dict] = {}
    known: dict[int, int] = defaultdict(int)
    for it in items:
        t = kinds[it["type"]]
        for row in (nat[t["id"]], sts.setdefault(it["state"], {}).setdefault(t["id"], blank(t))):
            row["count"] += 1
            if t["value_kind"] == "capacity":
                if it["value"] is None:
                    row["lower_bound"] = True
                else:
                    known[id(row)] += 1
                    row["value"] = round(row["value"] + it["value"], 1)
    for row in [*nat.values(), *(r for s in sts.values() for r in s.values())]:
        if row["value"] == 0 and row.get("lower_bound") and not known[id(row)]:
            row["value"] = None  # no item has a value (LNG): unknown, not zero
            row.pop("lower_bound")
    return {"note": "Totals of the mapped sites only (each type's threshold applies), not a state's or Australia's "
                    "full capacity. Mine values are resource size classes and are never added up. " + note,
            "national": nat, "states": {k: sts[k] for k in sorted(sts)}}


def energy_rows(states: list[dict], items: list[dict], types: list[dict], note: str) -> None:
    mw_types = [t["id"] for t in types if t["unit"] == "MW"]
    for s in states:
        mine = [it for it in items if it["state"] == s["abbr"] and it["type"] in mw_types]
        by = {t: round(sum(it["value"] or 0 for it in mine if it["type"] == t)) for t in mw_types}
        s["energy"] = {"unit": "MW", "total": sum(by.values()), "by_type": by,
                       "sites": {t: sum(1 for it in mine if it["type"] == t) for t in mw_types},
                       "note": "Only the mapped sites in resources.json above each type's threshold, not the state's "
                               "total generating capacity. " + note}


def coverage_note(items: list[dict], nem: dict) -> str:
    reg = sum(u["max_mw"] or 0 for u in nem["units"].values() if u["dispatch"] == "BIDIRECTIONAL" and u["current"])
    mapped = sum(it["value"] or 0 for it in items if it["type"] == "battery")
    return ("Geoscience Australia's datasets predate many recent plants: about half of registered wind and solar "
            f"capacity is not mapped, and only {mapped / 1000:.1f} GW of about {reg / 1000:.0f} GW of batteries "
            f"registered in the NEM ({month_label(nem['month'])}) is; WA batteries are not mapped.")


def build() -> None:
    world, cities = load_web("world.json"), load_web("cities.json")
    if world.get("region") != "au":
        raise RuntimeError("web/data/world.json is not the AU map")
    g = Grid(world)
    city_of = city_lookup(cities)
    ga = load_interim("ga_major_power_stations")["stations"]
    nem = load_interim("nemweb_registration")
    power, notes = power_items(g, ga, nem, load_interim("wem_facilities"))
    items = power + renewables(g, ga, load_interim("ga_battery_storage")["batteries"])
    items += lng_items(g, load_interim("lng_plants")["plants"])
    mines, units, mine_notes = mine_items(g, load_interim("ga_aimr_2025"), load_interim("ga_operating_mines_2025")["mines"])
    items += mines
    notes += mine_notes
    all_types = TYPES + mineral_types(units)
    for it in [it for it in items if it["cell"] < 0]:
        notes.append(f"{it['type']}: {it['name']} has no cell on the map, left out")
    items = [it for it in items if it["cell"] >= 0]
    order = {t["id"]: i for i, t in enumerate(all_types)}
    present = {it["type"] for it in items}
    types = [t for t in all_types if t["id"] in present]  # a type with no site is absent
    items.sort(key=lambda it: (order[it["type"]], -(it["value"] or 0), it["name"]))
    score(items, {t["id"]: t["value_kind"] for t in types})
    for it in items:
        it["cbsa"] = None if it["offshore"] else city_of(it["cell"])
        if not it["state"]:
            it["state"] = g.state_of(it["cell"])
    unique_ids(items)
    keys = ["id", "type", "name", "x", "y", "cell", "value", "value_class", "value_text", "value_year", "detail",
            "state", "cbsa", "offshore", "curated", "estimates", "data_note", "register", "score", "source"]
    items = [{k: it[k] for k in keys} for it in items]
    note = coverage_note(items, nem)
    doc = {
        "vintage": f"GA Major Power Stations 2026 · AEMO MMSDM {month_label(nem['month'])} · AEMO WEM facilities "
                   "Dec 2026 · GA Battery Storage 2024 · LNG (curated) · GA AIMR 2025 · GA Operating Mines 2025",
        "sources": sorted({s for t in types for s in t["sources"]}),
        "ranking": {"rule": "score", "text": "Zoomed out, one icon per hex: the site with the highest score wins (power "
                    "stations: capacity ÷ the largest site of its type; LNG plants 0.5, as no capacity is shown; "
                    "mines: their resource class's place in the class ladder), ties going to the earlier type, then "
                    "the larger value. Each state shows its top two sites of different types."},
        "coverage_note": note,
        "groups": [{"id": "power", "name": "Power stations", "category": "energy"},
                   {"id": "storage", "name": "Storage", "category": "energy"},
                   {"id": "gas", "name": "Gas and LNG", "category": "energy"},
                   {"id": "bulk", "name": "Bulk minerals", "category": "mineral"},
                   {"id": "metals", "name": "Base and precious metals", "category": "mineral"},
                   {"id": "critical", "name": "Critical and energy minerals", "category": "mineral"}],
        "types": types, "items": items, "summary": summarize(items, types, note),
    }
    states = json.loads((WEB_DATA / "states.json").read_text())
    energy_rows(states, items, types, note)
    write_web("states.json", states)
    write_web("resources.json", doc)
    lo, hi = SITES_RANGE
    counts = defaultdict(int)
    for it in items:
        counts[it["type"]] += 1
    print("    sites per type: " + ", ".join(f"{t['id']} {counts[t['id']]}" for t in all_types))
    for t in all_types:
        if not lo <= counts[t["id"]] <= hi:
            print(f"    ! {t['id']}: {counts[t['id']]} sites (outside {lo}–{hi})")
    for n in notes:
        print(f"    · {n}")


def check(web_dir) -> list[tuple[str, str]]:
    p = web_dir / "resources.json"
    if not p.exists():
        return [("NOTE", "resources.json missing")]
    doc = json.loads(p.read_text())
    if not doc.get("types"):
        return [("NOTE", "resources.json has no AU M3 types yet")]
    per = defaultdict(int)
    for it in doc["items"]:
        per[it["type"]] += 1
    out = [("PASS", "sites per type: " + ", ".join(f"{t['id']} {per[t['id']]}" for t in doc["types"]))]
    lo, hi = SITES_RANGE
    odd = {t["id"]: per[t["id"]] for t in doc["types"] if not lo <= per[t["id"]] <= hi}
    if odd:
        out.append(("WARN", f"types with fewer than {lo} or more than {hi} sites: {odd}"))
    return out
