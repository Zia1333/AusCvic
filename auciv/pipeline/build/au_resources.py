"""Australia, milestone M3: resources.json (power stations, storage, LNG, mines) and states.json `energy`.

docs/DATA_CONTRACTS.md "AU M3", resources.json. Locations come from Geoscience Australia (power stations, batteries,
mines) or a curated hand-placed list (LNG plants). In the NEM a GA power station counts only if AEMO's registration
tables list one of its generating units as current, and its MW is those units' registered capacity (NEM_STATIONS
below ties GA rows to AEMO units; rows AEMO registers as one station become one item). Mines are GA AIMR 2025
producing mines that GA Operating Mines 2025 lists as operating; their value is the AIMR resource size class, never
summed. The build prints the site count per type and flags any type with fewer than 1 or more than 60 sites.

states.json `energy` is filled here (MW of the mapped sites per state), by updating the file au_m1 wrote.
"""

from __future__ import annotations

import json
import math
import re
from collections import defaultdict

from ..core.paths import WEB_DATA
from ..core.store import load_interim, write_web
from ..core.text import month_label
from ..sources.ga_minerals import AIMR_SHEETS, class_bounds
from .au_m3_common import Grid, city_lookup, load_web, slug, unique_ids

REQUIRES = ["world.json", "cities.json", "ga_major_power_stations", "ga_battery_storage", "nemweb_registration",
            "lng_plants", "ga_aimr_2025", "ga_operating_mines_2025"]
PRODUCES = ["resources.json"]
REGIONS = {"au"}

NEM_STATES = {"NSW", "ACT", "VIC", "QLD", "SA", "TAS"}
OFF_NEM = {"Mica Creek", "Diamantina"}  # Mount Isa's isolated grid (Queensland, not in the NEM): GA status and MW
NOT_POWER_STATIONS = {"Tomago Aluminium Smelter", "Capral (Aluminium Smelter)"}  # GA rows that are loads, not stations
SITES_RANGE = (1, 60)
NULL_SCORE = 0.5
COVERAGE_NOTE = ("Geoscience Australia's dataset predates many recent plants; about half of registered wind and solar "
                 "capacity is not mapped.")

# GA feature_name → (AEMO STATIONID, regex of that station's generating DUIDs, pumped hydro?). GA rows sharing an
# entry are one item (AEMO registers Murray 1 and 2 as one unit). DUIDs ending in NL<n> (small non-scheduled parts)
# are never counted.
NEM_STATIONS = {
    "Eraring": ("ERARING", r"^ER0\d$", False), "Bayswater": ("BAYSW", r"^BW0\d$", False),
    "Liddell": ("LIDDELL", r"^LD0\d$", False), "Loy Yang A": ("LOYYANGA", r"^LYA\d$", False),
    "Gladstone": ("G/STONE", r"^GSTONE\d$", False), "Yallourn": ("YALLOURN", r"^YWPS\d$", False),
    "Stanwell": ("STANWELL", r"^STAN-\d$", False), "Tarong": ("TARONG", r"^TARONG#\d$", False),
    "Mt Piper": ("MP", r"^MP\d$", False), "Vales Point B": ("VP", r"^VP\d$", False),
    "Loy Yang B": ("LOYYB", r"^LOYYB\d$", False), "Millmerran": ("MILLMERN", r"^MPP_\d$", False),
    "Callide C": ("CALLIDEC", r"^CPP_\d$", False), "Kogan Creek": ("KOGANCK", r"^KPP_\d$", False),
    "Callide B": ("CALLIDE", r"^CALL_B_\d$", False), "Wallerawang C": ("WW", r"^WW\d$", False),
    "Tarong North": ("TARONGN", r"^TNPS\d$", False),
    "Torrens Island B": ("TORRIS", r"^TORRB\d$", False), "Torrens Island A": ("TORRIS", r"^TORRA\d$", False),
    "Colongra": ("COLONGRA", r"^CG\d$", False), "Uranquinty": ("URANQ", r"^URANQ\d+$", False),
    "Darling Downs": ("DDPS1", r"^DDPS1$", False), "Mortlake": ("MORTLK", r"^MORTLK\d+$", False),
    "Braemar 2": ("B2PS", r"^BRAEMAR[567]$", False), "Braemar 1": ("BRAEMARA", r"^BRAEMAR[123]$", False),
    "Newport": ("NEWPORT", r"^NPS$", False), "Pelican Point": ("NPPPPS", r"^PPCCGT$", False),
    "Tallawarra": ("TALLAWAR", r"^TALWA1$", False), "Tallawarra B": ("TALLAWAR", r"^TALWB1$", False),
    "Tamar Valley": ("TVCCPS", r"^TVCC\d+$", False), "Swanbank E": ("SWANBANK", r"^SWAN_E$", False),
    "Laverton North": ("LNGS", r"^LNGS\d$", False), "Valley Power (Peaking Facility)": ("VPGS", r"^VPGS\d$", False),
    "Oakey": ("OAKEY", r"^OAKEY\d$", False), "Gordon": ("GORDON", r"^GORDON$", False),
    "Murray 1": ("MURRAY", r"^MURRAY$", False), "Murray 2": ("MURRAY", r"^MURRAY$", False),
    "Tumut 1 (Upper Tumut)": ("SNOWY2", r"^UPPTUMUT$", False), "Tumut 2 (Upper Tumut)": ("SNOWY2", r"^UPPTUMUT$", False),
    "Bogong (Mount Beauty Hydro Scheme)": ("MCKAY", r"^MCKAY1$", False),
    "Tumut 3": ("SNOWY1", r"^TUMUT3$", True), "Wivenhoe Hydroelectric": ("WIVENHOE", r"^W/HOE#\d$", True),
    "Bendeela (Shoalhaven Scheme)": ("SHOALHAV", r"^SHGEN$", True),
    "Kangaroo Valley (Shoalhaven Scheme)": ("SHOALHAV", r"^SHGEN$", True),
}
MERGED_NAMES = {("MURRAY", r"^MURRAY$"): "Murray 1 and 2", ("SNOWY2", r"^UPPTUMUT$"): "Upper Tumut (Tumut 1 and 2)",
                ("SHOALHAV", r"^SHGEN$"): "Shoalhaven Scheme (Bendeela and Kangaroo Valley)"}
FUEL = {"coal_plant": ("coal",), "gas_plant": ("gas", "methane"), "hydro": ("hydro",), "pumped_storage": ("hydro",)}


def _t(id, name, category, group, emoji, color, kind, unit, mn, per, rule, sources, extra=""):
    if per == "site":
        th_text = f"{name}s of at least {mn:,g} {unit}, operating."
    elif per == "hex":
        th_text = f"{name}: at least {mn:,g} {unit} per hex (stations summed per hex), operating."
    elif per == "operating":
        th_text = f"Every operating {name.lower()}."
    else:
        th_text = rule
    return {"id": id, "name": name, "category": category, "group": group, "emoji": emoji, "icon": f"r-{id}",
            "color": color, "unit": unit, "value_kind": kind,
            "threshold": {"min": mn, "unit": unit, "per": per, "text": th_text},
            "description": f"{th_text} {extra}".strip(), "source": sources[0], "sources": sources}


NEM_RULE = ("In the NEM, a station counts only while AEMO's registration lists one of its generating units as current "
            "(so Liddell, Wallerawang C and Torrens Island A are out), and its MW is those units' registered capacity; "
            "WA and NT stations use Geoscience Australia's status and capacity.")
CLASS_NOTE = ("Values are GA AIMR 2025 resource size classes (total identified resources, status 2024), not annual "
              "production; they are never added up. Only producing mines that GA Operating Mines 2025 lists as "
              "operating are shown.")
TYPES = [
    _t("coal_plant", "Coal power station", "energy", "power", "🏭", "#5a5a5a", "capacity", "MW", 400, "site", None,
       ["ga_major_power_stations", "nemweb_registration"], NEM_RULE),
    _t("gas_plant", "Gas power station", "energy", "power", "⚡", "#f08a24", "capacity", "MW", 300, "site", None,
       ["ga_major_power_stations", "nemweb_registration"], NEM_RULE),
    _t("hydro", "Hydro power station", "energy", "power", "💧", "#3fa7d6", "capacity", "MW", 250, "site", None,
       ["ga_major_power_stations", "nemweb_registration"], "Conventional hydro only (pumped hydro is its own type). " + NEM_RULE),
    _t("wind", "Wind farms", "energy", "power", "🌬️", "#9fd8cb", "capacity", "MW", 400, "hex", None,
       ["ga_major_power_stations"], "Geoscience Australia's operational wind farms only. " + COVERAGE_NOTE),
    _t("solar", "Solar farms", "energy", "power", "☀️", "#ffc93c", "capacity", "MW", 300, "hex", None,
       ["ga_major_power_stations"], "Geoscience Australia's operational utility-scale solar farms only (no rooftop "
       "solar). " + COVERAGE_NOTE),
    _t("pumped_storage", "Pumped hydro", "energy", "storage", "🔄", "#2f7fb8", "capacity", "MW", None, "operating", None,
       ["ga_major_power_stations", "nemweb_registration"], "Generating capacity. " + NEM_RULE),
    _t("battery", "Battery storage", "energy", "storage", "🔋", "#7bc96f", "capacity", "MW", 250, "hex", None,
       ["ga_battery_storage"], "Geoscience Australia's NEM batteries in service (AEMO inventory, July 2024; no WA or "
       "NT), nameplate MW with MWh in the detail. Batteries commissioned since are not mapped."),
    _t("lng", "LNG export plant", "energy", "gas", "🚢", "#4f8fb8", "capacity", "Mt/yr", None, "operating", None,
       ["lng_plants"], "A curated list; positions are hand-placed (≈). Nameplate capacity from the WA Government LNG "
       "profile for WA plants; none vetted for the NT and Queensland plants. Offshore gas fields are not mapped."),
]
MINERAL_TYPES = [
    # id, name, group, emoji, color, per, min, rule text
    ("iron", "Iron ore mine", "bulk", "⛓️", "#8a4b2a", "operating", None, "Every operating producing iron ore mine."),
    ("coal_mine", "Coal mine", "bulk", "⛏️", "#4a4038", "class", 500,
     "Black coal mines with a resource class of at least 500 Mt, and brown coal mines of at least 1,000 Mt."),
    ("bauxite", "Bauxite mine", "bulk", "🪨", "#b5653a", "operating", None,
     "Every operating producing bauxite mine (alumina refineries are not mapped)."),
    ("gold", "Gold mine", "metals", "🥇", "#d4af37", "class", 100, "Gold mines with a resource class of at least 100 t."),
    ("copper", "Copper mine", "metals", "🥉", "#b87333", "class", 1, "Copper mines with a resource class of at least 1 Mt."),
    ("nickel", "Nickel mine", "metals", "🔩", "#6f8f7f", "operating", None, "Every operating producing nickel mine."),
    ("lead_zinc", "Zinc-lead mine", "metals", "🪙", "#7d8a99", "class", 1,
     "Zinc-lead mines with a resource class of at least 1 Mt."),
    ("lithium", "Lithium mine", "critical", "🧪", "#c7e3f0", "operating", None, "Every operating producing lithium mine."),
    ("rare_earths", "Rare-earth mine", "critical", "🧲", "#b05fc7", "operating", None,
     "Every operating producing rare-earth mine."),
    ("uranium", "Uranium mine", "critical", "⚛️", "#6fcf3f", "operating", None, "Every operating producing uranium mine."),
]
SHEET_MIN = {"Figure 10 Brown Coal": 1000}  # per-sheet class threshold where it differs from the type's
# GA Operating Mines commodity groups that confirm each type (distance match); a name match may be any group.
AOM_GROUPS = {"iron": ("Iron ore",), "coal_mine": ("Coal",), "bauxite": ("Bauxite",), "gold": ("Precious metals",),
              "copper": ("Base metals - Cu",), "nickel": ("Battery/alloy metals - Ni",),
              "lead_zinc": ("Base metals - Zn",), "lithium": ("Battery/alloy metals - Li",),
              "rare_earths": ("Rare earth", "Heavy mineral sands - Ti, Zr, REE"),
              "uranium": ("Uranium", "Base metals - Cu, Au, U")}
MATCH_KM = 20.0
SHEET_LABEL = {"Figure 18 Iron Ore": "Iron ore", "Figure 9 Black Coal": "Black coal", "Figure 10 Brown Coal": "Brown coal",
               "Figure 8 Bauxite": "Bauxite", "Figure 15 Gold": "Gold", "Figure 12 Copper": "Copper",
               "Figure 25 Nickel": "Nickel", "Figure 19 Lead-zinc": "Zinc-lead",
               "Fig20Lithium Tantalum & Niobium": "Lithium", "Figure 29 Rare Earth Elements": "Rare-earth",
               "Figure 34 Uranium": "Uranium"}


def mineral_types(units: dict[str, str]) -> list[dict]:
    out = []
    for tid, name, group, emoji, color, per, mn, rule in MINERAL_TYPES:
        unit = f"{units[tid]} (resource class)"
        t = _t(tid, name, "mineral", group, emoji, color, "resource_class", unit, mn, per, rule, ["ga_aimr_2025",
               "ga_operating_mines_2025"], CLASS_NOTE)
        t["threshold"]["text"] = rule
        out.append(t)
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


def nem_station(units: dict, station: str, pattern: str, fuel: tuple[str, ...]) -> tuple[float, int, int]:
    """(current registered MW, current units, all matched units) of an AEMO station's generating units."""
    rx = re.compile(pattern)
    mw, cur, n = 0.0, 0, 0
    for d, u in units.items():
        if u["station"] != station or u["dispatch"] != "GENERATOR" or not rx.match(d) or re.search(r"NL\d*$", d):
            continue
        if not any(f in " ".join(u["sources"]).lower() for f in fuel):
            continue
        n += 1
        if u["current"]:
            cur += 1
            mw += u["registered_mw"] or 0
    return mw, cur, n


def power_items(g: Grid, ga: list[dict], nem: dict) -> tuple[list[dict], list[str]]:
    units, month = nem["units"], nem["month"]
    year = int(month[:4])
    items, notes = [], []
    mins = {t["id"]: t["threshold"]["min"] for t in TYPES}
    # NEM stations, grouped by AEMO entry
    groups: dict[tuple, list[dict]] = defaultdict(list)
    for s in ga:
        k = _kind(s)
        if k not in FUEL or s["feature_name"] in NOT_POWER_STATIONS or s["status"] == "Decommissioned":
            continue
        if s["state"] in NEM_STATES and s["feature_name"] not in OFF_NEM:
            entry = NEM_STATIONS.get(s["feature_name"])
            if entry is None:
                if (s["mw"] or 0) >= (mins.get(k) or 250):
                    notes.append(f"NEM station not tied to AEMO units, left out: {s['feature_name']} ({s['mw']} MW)")
                continue
            groups[entry[:2] + (entry[2],)].append(s)
            continue
        # WA, NT and off-grid Queensland: GA status and MW
        if s["status"] != "Operational" or s["mw"] is None:
            continue
        if mins.get(k) is not None and s["mw"] < mins[k]:
            continue
        items.append(_power_item(g, k, s["feature_name"], s, s["mw"], f"{s['number_of_units'] or '?'} units, "
                                 f"GA capacity and status ({str(s['attribute_source_date'] or '')[:4]})",
                                 _year(s) or year, "ga_major_power_stations"))
    for (station, pattern, pumped), rows in groups.items():
        k = "pumped_storage" if pumped else _kind(rows[0])
        fuel = FUEL[k]
        mw, cur, n = nem_station(units, station, pattern, fuel)
        lead = max(rows, key=lambda s: s["mw"] or 0)
        name = MERGED_NAMES.get((station, pattern), lead["feature_name"]) if len(rows) > 1 else lead["feature_name"]
        if not cur:
            notes.append(f"{name}: no current AEMO unit ({n} ended), left out")
            continue
        if mins.get(k) is not None and mw < mins[k]:
            continue
        items.append(_power_item(g, k, name, lead, round(mw), f"{cur} unit{'s' if cur != 1 else ''} registered "
                                 f"with AEMO ({month_label(month)})", year, "ga_major_power_stations"))
    return items, notes


def _year(s) -> int | None:
    m = re.match(r"(\d{4})", str(s.get("attribute_source_date") or ""))
    return int(m.group(1)) if m else None


def _power_item(g: Grid, k, name, s, mw, detail, year, source) -> dict:
    x, y, cell = g.place(s["lon"], s["lat"], rings=1)
    return {"id": f"{k}-{slug(name)}", "type": k, "name": name, "x": x, "y": y, "cell": cell, "value": mw,
            "value_class": None, "value_text": f"{mw:,.0f} MW", "value_year": year,
            "detail": f"{detail}, {s['state']}", "state": s["state"], "offshore": False, "curated": False,
            "estimates": [], "source": source}


def cluster_items(g: Grid, k: str, sites: list[dict], mn: float, source: str, detail_fn) -> list[dict]:
    """Sum `sites` ({name, lon, lat, mw, state, …}) per hex; one item per hex reaching `mn` MW, named after its
    largest site and placed at it."""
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
        out.append({"id": f"{k}-{slug(lead['name'])}", "type": k,
                    "name": lead["name"] + (f" and {others} more" if others else ""), "x": x, "y": y, "cell": cell,
                    "value": round(mw), "value_class": None, "value_text": f"{mw:,.0f} MW",
                    "value_year": max((s.get("year") or 0) for s, _, _ in group) or None,
                    "detail": detail_fn(group), "state": lead["state"], "offshore": False, "curated": False,
                    "estimates": [], "source": source})
    return out


def renewables(g: Grid, ga: list[dict], batteries: list[dict]) -> list[dict]:
    out = []
    for k, mn in (("wind", 400), ("solar", 300)):
        sites = [{"name": s["feature_name"], "lon": s["lon"], "lat": s["lat"], "mw": s["mw"], "state": s["state"],
                  "year": _year(s)} for s in ga if _kind(s) == k and s["status"] == "Operational" and s["mw"]]
        out += cluster_items(g, k, sites, mn, "ga_major_power_stations",
                             lambda grp: f"{len(grp)} GA {'farm' if len(grp) == 1 else 'farms'} in the hex: "
                             + ", ".join(f"{s['name']} {s['mw']:,.0f} MW" for s, _, _ in sorted(grp, key=lambda t: -t[0]['mw'])[:4]))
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
                                               for s, _, _ in grp) + " (AEMO inventory via GA, July 2024)")
    return out


def lng_items(g: Grid, plants: list[dict]) -> list[dict]:
    out = []
    for p in plants:
        x, y, cell = g.place(p["lon"], p["lat"], rings=3, offshore=p["offshore"])
        v = p["mtpa"]
        out.append({"id": f"lng-{slug(p['name'])}", "type": "lng", "name": p["name"], "x": x, "y": y, "cell": cell,
                    "value": v, "value_class": None, "value_text": f"≈ {v:g} Mt/yr" if v is not None else "–",
                    "value_year": 2026 if v is not None else None,
                    "detail": p["detail"] + ("; nameplate capacity from the WA LNG profile (July 2026)" if v is not None
                                             else "; no vetted capacity") + "; position ≈ (hand-placed)",
                    "state": p["state"], "offshore": p["offshore"], "curated": True, "estimates": ["point"],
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


def mine_items(g: Grid, aimr: dict, aom: list[dict]) -> tuple[list[dict], dict[str, str], list[str]]:
    operating = [m for m in aom if m["status"] == "Operating mine" and m["lat"] is not None]
    by_name: dict[str, list[dict]] = defaultdict(list)
    for m in operating:
        by_name[_norm(m["name"])].append(m)
    items, units, notes = [], {}, []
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
            match = by_name.get(_norm(m["name"]))
            how = "name"
            if not match:
                near = [(_km(g, (m["lon"], m["lat"]), (o["lon"], o["lat"])), o) for o in operating
                        if o["group"].startswith(AOM_GROUPS[tid])]
                near = [t for t in near if t[0] <= MATCH_KM]
                match = [min(near, key=lambda t: t[0])[1]] if near else None
                how = "distance"
            if not match:
                notes.append(f"{tid}: {m['name']} ({m['state']}) is producing in AIMR but not operating in GA Operating "
                             "Mines 2025, left out")
                continue
            x, y, cell = g.place(m["lon"], m["lat"], rings=1)
            if cell < 0:
                notes.append(f"{tid}: {m['name']} has no AU land cell, left out")
                continue
            name = m["name"].title() if m["name"].isupper() else m["name"]
            value = lo if not m["class"].strip().startswith("<") else None
            items.append({"id": f"{tid}-{slug(name)}", "type": tid, "name": name, "x": x, "y": y, "cell": cell,
                          "value": value, "value_class": m["class"], "value_text": class_text(m["class"], unit),
                          "value_year": 2024 if value is not None else None,
                          "detail": f"{SHEET_LABEL[sheet]} resources {class_text(m['class'], unit)}"
                                    f" (GA AIMR 2025, status 2024); operating in GA Operating Mines 2025"
                                    f"{'' if how == 'name' else ' (as ' + match[0]['name'] + ')'}",
                          "state": m["state"] or g.state_of(cell), "offshore": False, "curated": False,
                          "estimates": [], "source": "ga_aimr_2025",
                          "_score": (ladder.index(m["class"]) + 1) / len(ladder)})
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


def summarize(items: list[dict], types: list[dict]) -> dict:
    kinds = {t["id"]: t for t in types}

    def blank(t):
        return {"count": 0, "value": 0 if t["value_kind"] == "capacity" else None, "unit": t["unit"]}

    nat = {t["id"]: blank(t) for t in types}
    sts: dict[str, dict] = {}
    for it in items:
        t = kinds[it["type"]]
        for row in (nat[t["id"]], sts.setdefault(it["state"], {}).setdefault(t["id"], blank(t))):
            row["count"] += 1
            if t["value_kind"] == "capacity":
                if it["value"] is None:
                    row["lower_bound"] = True
                else:
                    row["value"] = round(row["value"] + it["value"], 1)
    return {"note": "Totals of the mapped sites only (each type's threshold applies), not a state's or Australia's "
                    "full capacity. Mine values are resource size classes and are never added up. " + COVERAGE_NOTE,
            "national": nat, "states": {k: sts[k] for k in sorted(sts)}}


def energy_rows(states: list[dict], items: list[dict], types: list[dict]) -> None:
    mw_types = [t["id"] for t in types if t["unit"] == "MW"]
    for s in states:
        mine = [it for it in items if it["state"] == s["abbr"] and it["type"] in mw_types]
        by = {t: round(sum(it["value"] or 0 for it in mine if it["type"] == t)) for t in mw_types}
        s["energy"] = {"unit": "MW", "total": sum(by.values()), "by_type": by,
                       "sites": {t: sum(1 for it in mine if it["type"] == t) for t in mw_types},
                       "note": "Only the mapped sites in resources.json above each type's threshold, not the state's "
                               "total generating capacity. " + COVERAGE_NOTE}


def build() -> None:
    world, cities = load_web("world.json"), load_web("cities.json")
    if world.get("region") != "au":
        raise RuntimeError("web/data/world.json is not the AU map")
    g = Grid(world)
    city_of = city_lookup(cities)
    ga = load_interim("ga_major_power_stations")["stations"]
    power, notes = power_items(g, ga, load_interim("nemweb_registration"))
    items = power + renewables(g, ga, load_interim("ga_battery_storage")["batteries"])
    items += lng_items(g, load_interim("lng_plants")["plants"])
    mines, units, mine_notes = mine_items(g, load_interim("ga_aimr_2025"), load_interim("ga_operating_mines_2025")["mines"])
    items += mines
    notes += mine_notes
    types = TYPES + mineral_types(units)
    dropped = [it for it in items if it["cell"] < 0]
    for it in dropped:
        notes.append(f"{it['type']}: {it['name']} has no cell on the map, left out")
    items = [it for it in items if it["cell"] >= 0]
    order = {t["id"]: i for i, t in enumerate(types)}
    present = {it["type"] for it in items}
    types = [t for t in types if t["id"] in present]  # a type with no site is absent
    items.sort(key=lambda it: (order[it["type"]], -(it["value"] or 0), it["name"]))
    kinds = {t["id"]: t["value_kind"] for t in types}
    score(items, kinds)
    for it in items:
        it["cbsa"] = None if it["offshore"] else city_of(it["cell"])
        if not it["state"]:
            it["state"] = g.state_of(it["cell"])
    unique_ids(items)
    keys = ["id", "type", "name", "x", "y", "cell", "value", "value_class", "value_text", "value_year", "detail",
            "state", "cbsa", "offshore", "curated", "estimates", "score", "source"]
    items = [{k: it[k] for k in keys} for it in items]
    srcs = sorted({s for t in types for s in t["sources"]})
    doc = {
        "vintage": "GA Major Power Stations 2026 · AEMO MMSDM Oct 2026 · GA Battery Storage 2024 · LNG (curated) · "
                   "GA AIMR 2025 · GA Operating Mines 2025",
        "sources": srcs,
        "ranking": {"rule": "score", "text": "Zoomed out, one icon per hex: the site with the highest score wins (power "
                    "and LNG: its capacity ÷ the largest site of its type; mines: its resource class's place in the "
                    "class ladder), ties going to the earlier type, then the larger value. Each state shows its top "
                    "two sites of different types."},
        "coverage_note": COVERAGE_NOTE,
        "groups": [{"id": "power", "name": "Power stations", "category": "energy"},
                   {"id": "storage", "name": "Storage", "category": "energy"},
                   {"id": "gas", "name": "Gas and LNG", "category": "energy"},
                   {"id": "bulk", "name": "Bulk minerals", "category": "mineral"},
                   {"id": "metals", "name": "Base and precious metals", "category": "mineral"},
                   {"id": "critical", "name": "Critical and energy minerals", "category": "mineral"}],
        "types": types, "items": items, "summary": summarize(items, types),
    }
    states = json.loads((WEB_DATA / "states.json").read_text())
    energy_rows(states, items, types)
    write_web("states.json", states)
    write_web("resources.json", doc)
    lo, hi = SITES_RANGE
    counts = defaultdict(int)
    for it in items:
        counts[it["type"]] += 1
    print("    sites per type: " + ", ".join(f"{t['id']} {counts[t['id']]}" for t in TYPES + mineral_types(units)))
    for t in TYPES + mineral_types(units):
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
