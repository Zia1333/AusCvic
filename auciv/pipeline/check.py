"""Validate web/data/*.json against docs/DATA_CONTRACTS.md (v2) and report data quality.

    uv run python -m pipeline check

Part 1 checks each file's shape: required keys, types, per-cell array lengths
and value ranges, cross references (lens sources, resource types, state order).
Part 2 is a data-quality report: population conservation of the density lens,
cities on water or sharing a cell, null yields, rivers outside the map, counties
missing from the hex sampling and per-lens null shares.

Every line is PASS, WARN or FAIL (NOTE for information). The exit code is 1 if
anything FAILed. WARN thresholds are the constants below.

Part 3 runs builder-level checks: any module in pipeline/build/ may define

    def check(web_dir: Path) -> list[tuple[str, str]]   # [(level, message)], level in PASS/NOTE/WARN/FAIL

to validate the files it PRODUCES, so a new builder never has to edit this file. It is discovered
automatically (see run_builder_checks); a missing output should be reported as a NOTE (or WARN), not a FAIL,
unless the file is required. A check that raises is reported as a FAIL with the error.
"""

from __future__ import annotations

import json
import math
import re
from collections import Counter, defaultdict
from pathlib import Path

from .core.paths import INTERIM, WEB_DATA

# Density lens total vs ACS county total. Tight because lenses.py uses the same
# land-share formula, so this mainly catches dropped or double-counted people.
CONSERVATION_TOLERANCE = 0.005
LENS_NULL_WARN = 0.05  # share of US (or AU land) cells with a null lens value
CONUS_EXCLUDE = {"02", "15", "60", "66", "69", "72", "78"}  # AK, HI, territories

REQUIRED = ["world.json", "cities.json", "states.json", "nation.json", "lenses.json", "sources.json"]
OPTIONAL = ["resources.json", "counties.json"]
AU_M3_FILES = ["wonders.json", "districts.json"]  # AU M3 layer files, checked by check_au_m3 when present

WATER_IDS = range(0, 4)
RELIEF_IDS = range(0, 4)
COVER_KEYS = [
    "none", "forest_deciduous", "forest_evergreen", "forest_mixed", "scrub", "grassland",
    "pasture", "cropland", "wetland", "urban", "barren", "ice",
]
PCT_KEYS = ["forest", "crop", "pasture", "grass", "shrub", "wetland", "developed"]
# Australia (world.json "region": "au"; docs/DATA_CONTRACTS.md "Australian region (AU)")
AU_COVER_KEYS = [
    "none", "forest_closed", "forest_open", "woodland", "scrub", "grassland",
    "salt_pan", "cropland", "wetland", "urban", "barren", "ice",
]
AU_PCT_KEYS = ["forest", "crop", "grass", "shrub", "wetland", "developed"]
REGION_KEYS = {"us": (COVER_KEYS, PCT_KEYS), "au": (AU_COVER_KEYS, AU_PCT_KEYS)}
YIELD_KEYS = ["food", "production", "gold", "science", "culture"]
LENS_FORMATS = {"int", "usd", "pct", "float", "minutes", "years", "category", "index"}  # index: AU M2 (SEIFA)
LENS_SCALES = {"log", "linear"}
HIGHER_IS = {"good", "bad", "neutral"}
RESOURCE_CATEGORIES = {"energy", "mineral", "agri"}
COLOR = re.compile(r"^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?([0-9a-fA-F]{2})?$")
ECON_NUMBERS = ["population", "employed", "median_income", "median_rent", "home_value", "unemployment", "rent_burden", "gdp"]
# The economic shape shared by a city, a state and nation.json "nation" (gdp_by_industry is optional).
ECON_KEYS = ["population", "employed", "yields", "jobs", "median_income", "median_rent", "home_value",
             "unemployment", "rent_burden", "gdp", "gdp_year", "growth", "growth_years"]
GROWTH_MAX = 0.25  # the pipeline nulls |growth| above this (see pipeline/build/growth.py)
CITY_RANK_BASE = ["population", "gdp", "gdp_per_capita", "growth"]
PEERS = 5
COUNTY_FORMATS = (LENS_FORMATS - {"category"}) | {"text", "km2"}  # categorical county columns are "text"
COUNTY_TEXT = ["geoid", "name", "state", "cbsa"]
NOT_ADDITIVE = {"oil", "gas"}
# Australia M1 (docs/DATA_CONTRACTS.md "AU M1")
AU_GCCSA = re.compile(r"^[1-8][A-Z]{4}$")
AU_SUA = re.compile(r"^\d{4}$")
AU_SA2 = re.compile(r"^\d{9}$")
AU_ESTIMATE_PATHS = {"gdp", "gdp_by_state", "gdp_outside_cities", "gdp_by_industry"} | {f"yields.{k}" for k in YIELD_KEYS}
# Australia M2 (docs/DATA_CONTRACTS.md "AU M2"): lens id → (group, format, scale, higher_is, note required), in order.
AU_LENSES = {
    "density": ("people", "int", "log", "neutral", False),
    "age": ("people", "years", "linear", "neutral", False),
    "foreign_born": ("people", "pct", "linear", "neutral", False),
    "veterans": ("people", "pct", "linear", "neutral", True),
    "income": ("prosperity", "usd", "linear", "good", False),
    "rent": ("prosperity", "usd", "log", "neutral", True),
    "irsd": ("prosperity", "index", "linear", "good", True),
    "bachelors": ("knowledge", "pct", "linear", "good", False),
    "commute": ("life", "pct", "linear", "neutral", True),
    "homeownership": ("life", "pct", "linear", "neutral", False),
    "health": ("life", "pct", "linear", "bad", True),
    "faith": ("faith", "float", "linear", "neutral", True),
    "faith_tradition": ("faith", "category", "linear", "neutral", True),
    "disasters": ("hazards", "int", "linear", "bad", True),
    "forest": ("land", "pct", "linear", "neutral", False),
    "farmland": ("land", "pct", "linear", "neutral", True),
    "developed": ("land", "pct", "linear", "neutral", False),
}
AU_LENS_GROUPS = ["people", "prosperity", "knowledge", "life", "faith", "hazards", "land"]
AU_LAND_LENSES = {"forest", "farmland", "developed"}
AU_FAITH_CATEGORIES = ["catholic", "anglican", "uniting", "other_christian", "orthodox", "islam", "buddhism",
                       "hinduism", "other"]
AU_NATIONAL_BASIS = {"published", "definition", "map"}
AU_COUNTY_COLUMNS = ["geoid", "name", "state", "population", "land_km2", "density", "income", "cbsa", "cell"]
AU_COUNTY_OPTIONAL = ["irsd", "irsd_decile"]  # the optional SEIFA pair, after `cell`
AU_LENS_SOURCES = {"density": "abs_erp_regional", "irsd": "abs_seifa_2021_sa2", "disasters": "nema_drfa_activations",
                   "forest": "dea_land_cover", "farmland": "dea_land_cover", "developed": "dea_land_cover"}  # else GCP
AU_FIXED_DOMAINS = {"faith": [0, 100]}
# Published Australia figures (ABS Census 2021 QuickStats, Australia; SEIFA by definition) and tolerances: a lens's
# `national` must match where one exists (check_au_m2_lenses).
AU_PUBLISHED_NATIONAL = {"age": (38, 0.5), "income": (1746 * 52, 52), "rent": (375, 1), "irsd": (1000, 0)}
AU_PSEUDO_SA2 = re.compile(r"^\d{5}9[47]99$|^Z+$")
AU_COUNTIES_BUDGET = 250_000  # bytes, uncompressed
AU_LENSES_BUDGET = 2_000_000
AU_HOME_BASIS = {"median": "established house transfers", "mean": "residential dwellings"}
AU_LATEST_BASIS = {"nation": "Seasonally Adjusted", "state": "Trend"}
GSP_TOLERANCE = 1_000_000  # A$ per city part (each part is rounded to the nearest A$1 million)  # resource types whose item values are play areas (summary value is null)


# ---------------------------------------------------------------- reporting


class Report:
    """Collects PASS/WARN/FAIL/NOTE lines and prints them as they come."""

    def __init__(self, quiet: bool = False):
        self.lines: list[tuple[str, str]] = []
        self.quiet = quiet

    def _add(self, level: str, msg: str) -> None:
        self.lines.append((level, msg))
        if not self.quiet:
            print(f"  {level:4}  {msg}")

    def ok(self, msg):
        self._add("PASS", msg)

    def warn(self, msg):
        self._add("WARN", msg)

    def fail(self, msg):
        self._add("FAIL", msg)

    def note(self, msg):
        self._add("NOTE", msg)

    def section(self, title):
        if not self.quiet:
            print(f"\n[{title}]")

    def count(self, level: str) -> int:
        return sum(1 for lv, _ in self.lines if lv == level)

    @property
    def failed(self) -> bool:
        return self.count("FAIL") > 0


def is_int(v) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def is_num(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def _sample(items, n=5) -> str:
    items = list(items)
    more = f" … (+{len(items) - n})" if len(items) > n else ""
    return ", ".join(str(x) for x in items[:n]) + more


def need_keys(r: Report, what: str, obj, keys) -> bool:
    """FAIL (once per object kind) if `obj` is not a dict or lacks keys. Returns True if all present."""
    if not isinstance(obj, dict):
        r.fail(f"{what}: expected an object, got {type(obj).__name__}")
        return False
    missing = [k for k in keys if k not in obj]
    if missing:
        r.fail(f"{what}: missing {', '.join(missing)}")
        return False
    return True


def check_cells(r: Report, name: str, arr, n: int, lo=None, hi=None, *, kind="int") -> bool:
    """A per-cell array: length n, every value an int (or number) within [lo, hi]."""
    if not isinstance(arr, list) or len(arr) != n:
        got = len(arr) if isinstance(arr, list) else type(arr).__name__
        r.fail(f"{name}: expected {n} values, got {got}")
        return False
    test = is_int if kind == "int" else is_num
    bad = [i for i, v in enumerate(arr) if not test(v) or (lo is not None and v < lo) or (hi is not None and v > hi)]
    if bad:
        r.fail(f"{name}: {len(bad)} values not {kind} in [{lo}, {hi}] (cells {_sample(bad)}; e.g. {arr[bad[0]]!r})")
        return False
    return True


# ---------------------------------------------------------------- validators


def check_world(r: Report, w) -> dict | None:
    """Validate world.json. Returns a small context (n, owner, states, …) for the other checks, or None."""
    if not isinstance(w, dict):
        r.fail("world.json: not an object")
        return None
    fails_before = r.count("FAIL")
    if w.get("version") != 2:
        r.fail(f"world.json: version is {w.get('version')!r}, expected 2 (still v1?)")
    if not need_keys(r, "world.json grid", w.get("grid"), ["radius", "cols", "rows"]):
        return None
    g = w["grid"]
    if not (is_num(g["radius"]) and g["radius"] > 0 and is_int(g["cols"]) and is_int(g["rows"]) and g["cols"] > 0 and g["rows"] > 0):
        r.fail(f"world.json grid: bad values {g}")
        return None
    n = g["cols"] * g["rows"]
    region = w.get("region", "us")
    if region not in REGION_KEYS:
        r.fail(f"world.json region: {region!r} is not one of {sorted(REGION_KEYS)}")
        region = "us"
    cover_keys, pct_keys = REGION_KEYS[region]
    need_keys(r, "world.json", w, ["width", "height", "margin", "owner", "county", "elev", "water", "relief", "cover", "pct", "tables", "states", "counties", "rivers"])
    for k in ("width", "height", "margin"):
        if k in w and not is_num(w[k]):
            r.fail(f"world.json {k}: not a number ({w[k]!r})")
    if "projection" in w:  # optional (AU changelog 2026-11-30); the browser falls back to the US constants without it
        p = w["projection"]
        keys = ["lat1", "lat2", "lat0", "lon0", "min_x", "max_y", "margin", "sphere_km"]
        if need_keys(r, "world.json projection", p, keys + ["name", "crs"]):
            if not all(is_num(p[k]) for k in keys) or p["sphere_km"] <= 0 or p["lat1"] == -p["lat2"]:
                r.fail(f"world.json projection: bad values {p}")
            elif is_num(w.get("margin")) and p["margin"] != w["margin"]:
                r.fail(f"world.json projection: margin {p['margin']} differs from world.json margin {w['margin']}")

    states, counties = w.get("states") or [], w.get("counties") or []
    if not all(isinstance(s, dict) and {"fips", "abbr", "name"} <= s.keys() for s in states):
        r.fail("world.json states: every entry needs fips, abbr, name")
    if not all(isinstance(c, dict) and {"geoid", "name"} <= c.keys() for c in counties):
        r.fail("world.json counties: every entry needs geoid, name")

    ok = True
    owner = w.get("owner")
    ok &= check_cells(r, "world.json owner", owner, n, -2, len(states) - 1)
    ok &= check_cells(r, "world.json county", w.get("county"), n, -1, len(counties) - 1)
    ok &= check_cells(r, "world.json elev", w.get("elev"), n)
    if "elev_max" in w:
        ok &= check_cells(r, "world.json elev_max", w["elev_max"], n, 0, 9000)
    water = w.get("water")
    if "water" in w:
        ok &= check_cells(r, "world.json water", water, n, 0, 3)
    if "relief" in w:
        ok &= check_cells(r, "world.json relief", w["relief"], n, 0, 3)
    if "cover" in w:
        ok &= check_cells(r, "world.json cover", w["cover"], n, 0, len(cover_keys) - 1)
    owner_ok = isinstance(owner, list) and len(owner) == n and all(is_int(v) for v in owner)

    if owner_ok and isinstance(water, list) and len(water) == n:
        wet_land = sum(1 for o, wt in zip(owner, water) if o != -1 and wt != 0)
        dry_water = sum(1 for o, wt in zip(owner, water) if o == -1 and wt == 0)
        if wet_land or dry_water:
            r.warn(f"world.json: owner/water disagree on {wet_land} land cells with water>0 and {dry_water} water cells with water=0")
        if isinstance(w.get("relief"), list) and len(w["relief"]) == n:
            bad = sum(1 for wt, rl in zip(water, w["relief"]) if is_int(wt) and wt != 0 and rl != 0)
            if bad:
                r.fail(f"world.json relief: {bad} water cells have relief != 0")
        elev = w.get("elev")
        if isinstance(elev, list) and len(elev) == n:
            high = [i for i, (wt, e) in enumerate(zip(water, elev)) if is_int(wt) and wt != 0 and is_num(e) and e > 0]
            if high:
                r.fail(f"world.json elev: {len(high)} water cells have elev > 0 (water elev is mean depth, <= 0; cells {_sample(high)})")

    pct = w.get("pct")
    if "pct" in w:
        if need_keys(r, "world.json pct", pct, pct_keys):
            for k in pct_keys:
                ok &= check_cells(r, f"world.json pct.{k}", pct[k], n, 0, 100)
            if owner_ok and all(isinstance(pct[k], list) and len(pct[k]) == n for k in pct_keys):
                over = [i for i in range(n) if sum(pct[k][i] or 0 for k in pct_keys if is_num(pct[k][i])) > 100 + len(pct_keys)]
                outside = [i for i in range(n) if owner[i] < 0 and any(pct[k][i] for k in pct_keys)]
                if over:
                    r.fail(f"world.json pct: {len(over)} cells sum above 100% (cells {_sample(over)})")
                if outside:
                    r.fail(f"world.json pct: {len(outside)} cells off the home country have non-zero land-cover shares (must be 0)")

    tables = w.get("tables")
    if "tables" in w and need_keys(r, "world.json tables", tables, ["water", "relief", "cover"]):
        for t, ids in (("water", WATER_IDS), ("relief", RELIEF_IDS)):
            got = sorted(e.get("id") for e in tables[t] if isinstance(e, dict))
            if got != list(ids) or not all("name" in e for e in tables[t]):
                r.fail(f"world.json tables.{t}: expected ids {list(ids)} with names, got {got}")
        bad = [e for e in tables["cover"] if not isinstance(e, dict) or not is_int(e.get("id")) or not 0 <= e["id"] < len(cover_keys)
               or e.get("key") != cover_keys[e["id"]] or "name" not in e or (e["id"] and not COLOR.match(str(e.get("color", ""))))]
        if bad:
            r.fail(f"world.json tables.cover: {len(bad)} entries don't match the fixed cover ids/keys or lack name/color: {_sample(bad, 2)}")

    rivers = w.get("rivers") or []
    bad = [i for i, rv in enumerate(rivers) if not isinstance(rv, dict) or not {"name", "rank", "pts"} <= rv.keys()
           or not is_int(rv["rank"]) or not isinstance(rv["pts"], list) or len(rv["pts"]) < 4 or len(rv["pts"]) % 2 or not all(is_num(v) for v in rv["pts"])]
    if bad:
        r.fail(f"world.json rivers: {len(bad)} malformed (need name, int rank, pts=[x0,y0,x1,y1,…])")

    if ok and r.count("FAIL") == fails_before:
        r.ok(f"world.json: {g['cols']}×{g['rows']} grid, {len(states)} states, {len(counties)} counties, {len(rivers)} rivers")
    return {
        "n": n, "grid": g, "owner": owner if owner_ok else None, "states": states, "counties": counties,
        "width": w.get("width"), "height": w.get("height"), "rivers": rivers, "region": region, "pct_keys": pct_keys,
    }


def _check_econ(r: Report, what: str, obj: dict, yield_keys) -> None:
    """The economic fields shared by cities, states and the nation."""
    bad = [k for k in ECON_NUMBERS if k in obj and obj[k] is not None and not is_num(obj[k])]
    if bad:
        r.fail(f"{what}: non-numeric {', '.join(bad)}")
    y = obj.get("yields")
    if not isinstance(y, dict) or set(y) != set(yield_keys) or not all(v is None or is_num(v) for v in y.values()):
        r.fail(f"{what}: yields must have exactly {list(yield_keys)} with number|null values, got {y!r}"[:240])
    if not isinstance(obj.get("jobs"), dict) or not all(v is None or is_num(v) for v in obj["jobs"].values()):
        r.fail(f"{what}: jobs must be {{industry: number|null}}")
    for k in ("unemployment", "rent_burden"):
        v = obj.get(k)
        if is_num(v) and not 0 <= v <= 1:
            r.fail(f"{what}: {k}={v} is not a 0..1 fraction")
    g, gy = obj.get("growth"), obj.get("growth_years")
    if g is not None and not (is_num(g) and abs(g) <= GROWTH_MAX):
        r.fail(f"{what}: growth={g!r} must be null or a fraction within ±{GROWTH_MAX:.0%}")
    if gy is not None and not (isinstance(gy, list) and len(gy) == 2 and all(is_int(v) for v in gy) and gy[0] < gy[1]):
        r.fail(f"{what}: growth_years must be null or [earlier, later] ints, got {gy!r}")
    elif g is not None and gy is None:
        r.fail(f"{what}: growth without growth_years")


def _au_home(r: Report, what: str, o: dict, want: str | None) -> None:
    hv, b = o.get("home_value"), o.get("home_value_basis")
    if want is None:
        if hv is not None or b is not None:
            r.fail(f"{what}: home_value must be null (no official figure) with a null home_value_basis")
        return
    if not (is_num(hv) and hv > 0 and isinstance(b, dict) and b.get("stat") == want
            and b.get("what") == AU_HOME_BASIS[want] and re.fullmatch(r"\d{4}-Q[1-4]", str(b.get("period")))
            and b.get("source") == "abs_dwelling_prices"):
        r.fail(f"{what}: home_value needs a {want} price and a matching home_value_basis, got {hv!r} {b!r}"[:240])


def _au_latest(r: Report, what: str, u, basis: str) -> None:
    if u is None:
        return
    if not (isinstance(u, dict) and set(u) == {"rate", "period", "basis", "source"} and is_num(u["rate"])
            and 0 <= u["rate"] <= 1 and re.fullmatch(r"\d{4}-\d{2}", str(u["period"])) and u["basis"] == basis
            and u["source"] == "abs_labour_force"):
        r.fail(f"{what}: unemployment_latest must be {{rate, period YYYY-MM, basis {basis!r}, source}}, got {u!r}"[:240])


def check_au_m1(r: Report, docs: dict) -> None:
    """AU M1 rules beyond the shared shape (docs/DATA_CONTRACTS.md "AU M1"): the frozen city list, kinds, estimates,
    home values, Labour Force rates, population = ERP series, and the GSP reconciliation (cities' state parts + the
    remainder outside cities = each state's published GSP)."""
    from .sources.abs_m1_city_set import CAPITALS, CITY_IDS

    cities = [c for c in docs.get("cities.json") or [] if isinstance(c, dict)]
    states = [s for s in docs.get("states.json") or [] if isinstance(s, dict)]
    nat = docs.get("nation.json") if isinstance(docs.get("nation.json"), dict) else {}
    fails = r.count("FAIL")
    ids = [c.get("id") for c in cities]
    if sorted(ids) != sorted(CITY_IDS):
        r.fail(f"cities.json: ids differ from the frozen M1 list (extra {sorted(set(ids) - set(CITY_IDS))}, "
               f"missing {sorted(set(CITY_IDS) - set(ids))})")
    if nat.get("currency") != "AUD":
        r.fail("nation.json: currency must be 'AUD' in AU M1")
    year = str(nat.get("year"))
    for c in cities:
        what = f"cities.json {c.get('id')}"
        cap = c.get("id") in CAPITALS
        if c.get("kind") != ("gccsa" if cap else "sua"):
            r.fail(f"{what}: kind must be {'gccsa' if cap else 'sua'}")
        if c.get("capital") is not (c.get("id") == "8ACTE"):
            r.fail(f"{what}: capital is true only for 8ACTE (Canberra)")
        ps = c.get("pop_series") or {}
        if ps.get(year) is not None and ps.get(year) != c.get("population"):
            r.fail(f"{what}: population {c.get('population')} != pop_series[{year}] {ps.get(year)}")
        est = c.get("estimates")
        want = [] if c.get("id") == "8ACTE" else ["gdp", "yields.gold", "gdp_by_state"]
        if c.get("gdp_by_industry") is not None:  # AU M3 adds it (check_au_m3_economy checks the rest)
            want = want + ["gdp_by_industry"]
        if not isinstance(est, list) or not set(est) <= AU_ESTIMATE_PATHS or (c.get("gdp") is not None and est != want):
            r.fail(f"{what}: estimates must be {want}, got {est!r}")
        gbs = c.get("gdp_by_state")
        if c.get("gdp") is not None and not (isinstance(gbs, dict) and set(gbs) == set(c.get("states") or [])
                                             and abs(sum(gbs.values()) - c["gdp"]) <= GSP_TOLERANCE * len(gbs)):
            r.fail(f"{what}: gdp_by_state must have one part per state that sum to gdp")
        _au_home(r, what, c, "median" if cap else None)
        if "unemployment_latest" in c:
            r.fail(f"{what}: cities have no unemployment_latest (Census 2021 only)")
    for s in states:
        what = f"states.json {s.get('abbr')}"
        want_s = ["gdp_outside_cities"] + (["gdp_by_industry"] if s.get("gdp_by_industry") is not None else [])
        if s.get("estimates") != want_s:
            r.fail(f"{what}: estimates must be {want_s}")
        _au_home(r, what, s, "mean")
        _au_latest(r, what, s.get("unemployment_latest"), AU_LATEST_BASIS["state"])
    if nat.get("nation"):
        _au_home(r, "nation.json nation", nat["nation"], "mean")
        _au_latest(r, "nation.json nation", nat["nation"].get("unemployment_latest"), AU_LATEST_BASIS["nation"])
    # GSP reconciliation
    rec = []
    for s in states:
        a, g, rest = s.get("abbr"), s.get("gdp"), s.get("gdp_outside_cities")
        if not (is_num(g) and is_num(rest)):
            r.fail(f"states.json {a}: gdp and gdp_outside_cities must be numbers")
            continue
        parts = [c["gdp_by_state"][a] for c in cities if isinstance(c.get("gdp_by_state"), dict) and a in c["gdp_by_state"]]
        diff = sum(parts) + rest - g
        if rest < 0 or abs(diff) > GSP_TOLERANCE * max(1, len(parts)):
            r.fail(f"GSP reconciliation {a}: cities {sum(parts):,.0f} + outside {rest:,.0f} != GSP {g:,.0f} (off {diff:,.0f})")
        else:
            rec.append(f"{a} {sum(parts) / g:.0%}")
    if r.count("FAIL") == fails:
        r.ok(f"AU M1: {len(cities)} cities = the frozen list; GSP reconciles for {len(rec)} states "
             f"(share in cities: {', '.join(rec)})")


def check_growth(r: Report, docs: dict) -> None:
    """Growth invariants across files: one growth window everywhere, ending at nation.json's year,
    and every state and the nation have a rate whenever the window is set (their borders are fixed)."""
    nat = docs.get("nation.json") if isinstance(docs.get("nation.json"), dict) else None
    nation = nat.get("nation") if nat and isinstance(nat.get("nation"), dict) else None
    states = [s for s in docs.get("states.json") or [] if isinstance(s, dict)]
    cities = [c for c in docs.get("cities.json") or [] if isinstance(c, dict)]
    fixed = [("nation.json nation", nation)] if nation else []  # fixed borders: always a rate
    fixed += [(f"states.json {s.get('abbr') or s.get('fips')}", s) for s in states]
    rows = fixed + [(f"cities.json {c.get('id')}", c) for c in cities]
    windows = {tuple(o["growth_years"]) for _, o in rows if isinstance(o.get("growth_years"), list)}
    bad = 0
    if len(windows) > 1:
        r.fail(f"growth_years differ between rows: {sorted(windows)}")
        bad += 1
    year = nat.get("year") if nat else None
    for w in windows:
        if is_int(year) and len(w) == 2 and w[1] != year:
            r.fail(f"growth_years end in {w[1]} but nation.json year is {year} (growth must end at the year shown)")
            bad += 1
    for what, o in fixed:
        if o.get("growth_years") is not None and o.get("growth") is None:
            r.fail(f"{what}: growth is null although growth_years is set (states and the nation always have one)")
            bad += 1
    if not bad and windows:
        (w,) = windows
        r.ok(f"growth: one window {w[0]}→{w[1]} ending at nation.json year; every state and the nation have a rate")


def check_cities(r: Report, cities, ctx: dict | None, yield_keys=YIELD_KEYS) -> None:
    if cities == [] and ctx and ctx.get("region") == "au":
        r.note("cities.json: empty (Australia, M0: cities arrive in M1)")
        return
    if not isinstance(cities, list) or not cities:
        r.fail("cities.json: expected a non-empty list")
        return
    keys = ["id", "name", "full", "states", "metro", "capital", "x", "y", "cell"] + ECON_KEYS
    fails_before = r.count("FAIL")
    missing = Counter(k for c in cities for k in keys if not isinstance(c, dict) or k not in c)
    if missing:
        r.fail(f"cities.json: missing keys {dict(missing)} (counts of cities)")
    ids = Counter(c.get("id") for c in cities)
    dup = [i for i, k in ids.items() if k > 1]
    if dup:
        r.fail(f"cities.json: duplicate ids {_sample(dup)}")
    au = bool(ctx and ctx.get("region") == "au")
    id_ok = (lambda i: AU_GCCSA.match(i) or AU_SUA.match(i)) if au else (lambda i: re.fullmatch(r"\d{5}", i))
    bad_id = [c.get("id") for c in cities if not (isinstance(c.get("id"), str) and id_ok(c["id"]))]
    if bad_id:
        r.fail(f"cities.json: ids must be {'GCCSA or 4-digit SUA codes' if au else '5-digit CBSA strings'}: {_sample(bad_id)}")
    pops = [c.get("population") for c in cities]
    if any(not is_num(p) or p <= 0 for p in pops):
        r.fail("cities.json: every city needs a positive population")
    elif pops != sorted(pops, reverse=True):
        r.fail("cities.json: not sorted by population, descending")
    capitals = [c.get("name") for c in cities if c.get("capital") is True]
    if len(capitals) != 1:
        r.warn(f"cities.json: expected exactly one capital ({'Canberra' if au else 'Washington'}), found {capitals}")
    n = ctx["n"] if ctx else None
    abbrs = {s.get("abbr") for s in ctx["states"] if isinstance(s, dict)} if ctx and ctx["states"] else None
    for c in cities:
        what = f"cities.json {c.get('id')} {c.get('name')}"
        if not (is_num(c.get("x")) and is_num(c.get("y"))):
            r.fail(f"{what}: x/y must be numbers")
        if not is_int(c.get("cell")) or (n is not None and not 0 <= c["cell"] < n):
            r.fail(f"{what}: cell {c.get('cell')!r} out of range")
        if not isinstance(c.get("states"), list) or not c.get("states"):
            r.fail(f"{what}: states must be a non-empty list")
        elif abbrs is not None and not set(c["states"]) <= abbrs:
            r.fail(f"{what}: states {sorted(set(map(str, c['states'])) - abbrs)} are not world.json state abbrs")
        if not (isinstance(c.get("metro"), bool) and isinstance(c.get("capital"), bool)):
            r.fail(f"{what}: metro and capital must be true/false")
        _check_econ(r, what, c, yield_keys)
        _check_city_view(r, what, c, ctx, set(ids))
        if r.count("FAIL") - fails_before > 20:
            r.fail("cities.json: too many errors, stopping")
            return
    _check_city_ranks(r, cities, CITY_RANK_BASE + list(yield_keys))
    if r.count("FAIL") == fails_before:
        r.ok(f"cities.json: {len(cities)} cities, footprints {sum(len(c.get('footprint') or []) for c in cities)} hexes, "
             f"ranks are 1..N permutations")


def _check_city_view(r: Report, what: str, c: dict, ctx: dict | None, ids: set) -> None:
    """counties, footprint, pop_series, peers of one city (ranks are checked across cities)."""
    fp = c.get("footprint")
    if not (isinstance(fp, list) and fp and all(is_int(v) for v in fp) and fp == sorted(set(fp))):
        r.fail(f"{what}: footprint must be a non-empty sorted list of distinct cell ints")
    else:
        if c.get("cell") not in fp:
            r.fail(f"{what}: footprint does not include the city's own cell {c.get('cell')}")
        owner = ctx["owner"] if ctx else None
        if owner and any(not 0 <= v < ctx["n"] or owner[v] < 0 for v in fp):
            r.fail(f"{what}: footprint has cells that are not land on the map")
    cs = c.get("counties")
    au = bool(ctx and ctx.get("region") == "au")
    member = AU_SA2 if au else re.compile(r"^\d{5}$")
    if not (isinstance(cs, list) and all(isinstance(g, str) and member.match(g) for g in cs)):
        r.fail(f"{what}: counties must be a list of {'9-digit SA2 codes' if au else '5-digit GEOID strings'}")
    ps = c.get("pop_series")
    if ps is not None and not (isinstance(ps, dict) and ps and all(re.fullmatch(r"\d{4}", str(y)) for y in ps)
                               and all(v is None or (is_num(v) and v > 0) for v in ps.values())):
        r.fail(f"{what}: pop_series must be null or {{year: positive number|null}}")
    peers, n_peers = c.get("peers"), min(PEERS, len(ids) - 1)
    if not (isinstance(peers, list) and len(peers) == n_peers and len(set(peers)) == len(peers)
            and c.get("id") not in peers and set(peers) <= ids):
        r.fail(f"{what}: peers must be {n_peers} distinct other city ids, got {peers!r}"[:200])


def _check_city_ranks(r: Report, cities: list, keys: list) -> None:
    """ranks: exactly `keys`; per key the non-null ranks are a permutation of 1..N, null exactly where the value is."""
    def value(c, k):
        if k == "gdp_per_capita":
            return c["gdp"] / c["population"] if is_num(c.get("gdp")) and is_num(c.get("population")) and c["population"] else None
        return c.get(k) if k in CITY_RANK_BASE else (c.get("yields") or {}).get(k)

    rows = [c for c in cities if isinstance(c, dict)]
    bad = [c.get("id") for c in rows if not isinstance(c.get("ranks"), dict) or set(c["ranks"]) != set(keys)]
    if bad:
        r.fail(f"cities.json ranks: must have exactly {keys} ({_sample(bad)})")
        return
    for k in keys:
        ranked = [(c["ranks"][k], value(c, k), c.get("id")) for c in rows]
        mismatch = [i for rk, v, i in ranked if (rk is None) != (v is None)]
        have = sorted((rk, v) for rk, v, _ in ranked if is_int(rk) and is_num(v))
        if mismatch:
            r.fail(f"cities.json ranks.{k}: rank and value disagree on null for {_sample(mismatch)}")
        if [rk for rk, _ in have] != list(range(1, len(have) + 1)):
            r.fail(f"cities.json ranks.{k}: not a permutation of 1..{len(have)}")
        elif any(have[i][1] < have[i + 1][1] - 1e-9 * abs(have[i + 1][1]) for i in range(len(have) - 1)):
            r.fail(f"cities.json ranks.{k}: rank order does not follow the value (1 = highest)")


def check_states(r: Report, states, ctx: dict | None, yield_keys=YIELD_KEYS) -> None:
    if not isinstance(states, list) or not states:
        r.fail("states.json: expected a non-empty list")
        return
    fails_before = r.count("FAIL")
    if ctx and [s.get("fips") for s in states] != [s.get("fips") for s in ctx["states"]]:
        r.fail("states.json: not in the same order (fips) as world.json states")
    for s in states:
        what = f"states.json {s.get('abbr') if isinstance(s, dict) else s!r}"
        if not need_keys(r, what, s, ["fips", "abbr", "name", "ranks"] + ECON_KEYS):
            continue
        _check_econ(r, what, s, yield_keys)
        ranks = s["ranks"]
        if not isinstance(ranks, dict) or set(ranks) != set(yield_keys) or not all(v is None or (is_int(v) and 1 <= v <= len(states)) for v in ranks.values()):
            r.fail(f"{what}: ranks must be {{yieldKey: 1..{len(states)}}} for exactly {list(yield_keys)}, got {ranks!r}"[:240])
        lab = s.get("label")
        if lab is not None and not (isinstance(lab, dict) and all(is_num(lab.get(k)) for k in ("x", "y", "angle", "size"))):
            r.fail(f"{what}: label must be {{x, y, angle, size}} numbers")
        land = s.get("land", "missing")
        pct_keys = ctx["pct_keys"] if ctx else PCT_KEYS
        if land is not None and not (isinstance(land, dict) and set(land) == set(pct_keys)
                                     and all(is_num(v) and 0 <= v <= 1 for v in land.values())
                                     and sum(land.values()) <= 1 + 0.01 * len(pct_keys)):
            r.fail(f"{what}: land must be null or {{{', '.join(pct_keys)}}} 0..1 fractions, got {land!r}"[:240])
        _check_energy(r, what, s.get("energy", "missing"))
        if r.count("FAIL") - fails_before > 20:
            r.fail("states.json: too many errors, stopping")
            return
    _check_ranks(r, states, yield_keys)
    if r.count("FAIL") == fails_before:
        r.ok(f"states.json: {len(states)} states, ranks are 1..N permutations ordered by yield")


def _check_energy(r: Report, what: str, e) -> None:
    if e is None:
        return
    if not need_keys(r, f"{what} energy", e, ["unit", "total", "by_type", "sites", "note"]):
        return
    bt, st = e["by_type"], e["sites"]
    if e["unit"] != "MW" or not isinstance(e["note"], str) or not e["note"]:
        r.fail(f"{what} energy: unit must be 'MW' and note a non-empty string")
    if not (isinstance(bt, dict) and isinstance(st, dict) and set(bt) == set(st)
            and all(is_num(v) and v >= 0 for v in bt.values()) and all(is_int(v) and v >= 0 for v in st.values())):
        r.fail(f"{what} energy: by_type/sites must be {{type: MW >= 0}} / {{type: count}} with the same keys")
    elif not is_num(e["total"]) or abs(e["total"] - sum(bt.values())) > 1:
        r.fail(f"{what} energy: total {e['total']!r} != sum of by_type {sum(bt.values())}")
    elif any((bt[k] > 0) != (st[k] > 0) for k in bt):
        r.fail(f"{what} energy: MW and site counts disagree on which types are present")


def _check_ranks(r: Report, states: list, yield_keys) -> None:
    """Per yield key: ranks of states with a yield are a permutation of 1..N, null where the yield is null, 1 = largest."""
    rows = [s for s in states if isinstance(s, dict) and isinstance(s.get("ranks"), dict) and isinstance(s.get("yields"), dict)]
    for k in yield_keys:
        ranked = [(s["ranks"].get(k), s["yields"].get(k), s.get("abbr")) for s in rows]
        mismatch = [a for rk, y, a in ranked if (rk is None) != (y is None)]
        have = sorted((rk, y, a) for rk, y, a in ranked if is_int(rk) and is_num(y))
        if mismatch:
            r.fail(f"states.json ranks.{k}: rank and yield disagree on null for {_sample(mismatch)}")
        if [rk for rk, _, _ in have] != list(range(1, len(have) + 1)):
            r.fail(f"states.json ranks.{k}: not a permutation of 1..{len(have)}")
        elif any(have[i][1] < have[i + 1][1] for i in range(len(have) - 1)):
            r.fail(f"states.json ranks.{k}: rank order does not follow the yield (1 = largest)")


def check_nation(r: Report, nat) -> list[str]:
    """Validate nation.json; returns the yield keys it defines (for the city/state checks)."""
    if not need_keys(r, "nation.json", nat, ["vintage", "year", "gdp_vintage", "nation", "yields", "industries"]):
        return [y.get("key") for y in nat.get("yields", []) if isinstance(y, dict)] if isinstance(nat, dict) else YIELD_KEYS
    fails_before = r.count("FAIL")
    if not isinstance(nat["vintage"], str) or not is_int(nat["year"]):
        r.fail("nation.json: vintage must be a string and year an int")
    if nat["gdp_vintage"] is not None and not isinstance(nat["gdp_vintage"], str):
        r.fail("nation.json: gdp_vintage must be a string or null")
    keys = []
    for y in nat["yields"]:
        if not need_keys(r, f"nation.json yield {y.get('key') if isinstance(y, dict) else y!r}", y,
                         ["key", "icon", "emoji", "label", "color", "unit", "description"]):
            continue
        keys.append(y["key"])
        if y["unit"] not in ("workers", "usd", "aud") or not COLOR.match(str(y["color"])):
            r.fail(f"nation.json yield {y['key']}: unit must be workers|usd|aud and color #hex")
        elif nat.get("currency") == "AUD" and y["key"] == "gold" and y["unit"] != "aud":
            r.fail("nation.json: currency AUD but the Gold unit is not 'aud'")
    if not isinstance(nat["industries"], dict) or not all(isinstance(v, str) for v in nat["industries"].values()):
        r.fail("nation.json: industries must be {key: label}")
    if need_keys(r, "nation.json nation", nat["nation"], ECON_KEYS):
        _check_econ(r, "nation.json nation", nat["nation"], keys)
    if r.count("FAIL") == fails_before:
        r.ok(f"nation.json: {nat['vintage']}, yields {keys}")
    return keys


def check_lenses(r: Report, doc, ctx: dict | None, source_ids: set | None) -> None:
    if not need_keys(r, "lenses.json", doc, ["vintage", "groups", "lenses"]):
        return
    fails_before = r.count("FAIL")
    groups = {g.get("id") for g in doc["groups"] if isinstance(g, dict) and "name" in g}
    if len(groups) != len(doc["groups"]):
        r.fail("lenses.json groups: every group needs id and name")
    ids = Counter(l.get("id") for l in doc["lenses"] if isinstance(l, dict))
    if any(k > 1 for k in ids.values()):
        r.fail(f"lenses.json: duplicate lens ids {[i for i, k in ids.items() if k > 1]}")
    keys = ["id", "group", "name", "icon", "emoji", "unit", "format", "scale", "domain", "ramp", "higher_is", "source", "description", "values"]
    for lens in doc["lenses"]:
        what = f"lenses.json {lens.get('id') if isinstance(lens, dict) else lens!r}"
        if not need_keys(r, what, lens, keys):
            continue
        if lens["group"] not in groups:
            r.fail(f"{what}: unknown group {lens['group']!r}")
        if lens["format"] not in LENS_FORMATS or lens["scale"] not in LENS_SCALES or lens["higher_is"] not in HIGHER_IS:
            r.fail(f"{what}: format/scale/higher_is must be one of {sorted(LENS_FORMATS)}/{sorted(LENS_SCALES)}/{sorted(HIGHER_IS)}")
        d = lens["domain"]
        if not (isinstance(d, list) and len(d) == 2 and all(is_num(v) for v in d) and d[0] < d[1]) or (lens["scale"] == "log" and d[0] <= 0):
            r.fail(f"{what}: domain must be [lo, hi] with lo < hi (lo > 0 for log): {d!r}")
        if not (isinstance(lens["ramp"], list) and len(lens["ramp"]) >= 2 and all(COLOR.match(str(c)) for c in lens["ramp"])):
            r.fail(f"{what}: ramp must be ≥2 #hex colours")
        if source_ids is not None and lens["source"] not in source_ids:
            r.warn(f"{what}: source {lens['source']!r} is not in sources.json")
        if "note" in lens and not (lens["note"] is None or isinstance(lens["note"], str)):
            r.fail(f"{what}: note must be a string or null")
        if lens["format"] == "category":
            _check_categories(r, what, lens)
        elif "categories" in lens:
            r.fail(f"{what}: categories is only for format 'category'")
        vals = lens["values"]
        if ctx is None:
            continue
        if not isinstance(vals, list) or len(vals) != ctx["n"]:
            r.fail(f"{what}: values must have {ctx['n']} entries, got {len(vals) if isinstance(vals, list) else type(vals).__name__}")
            continue
        bad = [i for i, v in enumerate(vals) if v is not None and not is_num(v)]
        if bad:
            r.fail(f"{what}: {len(bad)} values are neither number nor null (cells {_sample(bad)})")
        if ctx["owner"]:
            off = [i for i, v in enumerate(vals) if v is not None and ctx["owner"][i] < 0]
            if off:
                r.fail(f"{what}: {len(off)} values on cells outside the map's own land (must be null)")
        if lens["format"] == "pct" and any(is_num(v) and not -1e-9 <= v <= 1 + 1e-9 for v in vals):
            r.fail(f"{what}: format pct but some values are outside 0..1 (pct lenses are fractions)")
        if lens["format"] == "category":
            n = len(lens["categories"]) if isinstance(lens.get("categories"), list) else 0
            if any(is_num(v) and not (is_int(v) and 0 <= v < n) for v in vals):
                r.fail(f"{what}: category values must be integer indices into categories (0..{n - 1}) or null")
    if r.count("FAIL") == fails_before:
        r.ok(f"lenses.json: {len(doc['lenses'])} lenses in {len(groups)} groups ({doc['vintage']})")


def _check_categories(r: Report, what: str, lens: dict) -> None:
    """A categorical lens: categories [{id, name, color}], ramp = their colours, linear domain [0, n-1]."""
    cats = lens.get("categories")
    if not (isinstance(cats, list) and len(cats) >= 2
            and all(isinstance(c, dict) and {"id", "name", "color"} <= c.keys() and COLOR.match(str(c["color"])) for c in cats)):
        r.fail(f"{what}: format category needs categories: [{{id, name, color}}] (≥2, #hex colours)")
        return
    n = len(cats)
    if [str(c).lower() for c in lens["ramp"]] != [str(c["color"]).lower() for c in cats]:
        r.fail(f"{what}: ramp must list the categories' colours in order")
    if lens["scale"] != "linear" or lens["domain"] != [0, n - 1]:
        r.fail(f"{what}: a categorical lens needs scale 'linear' and domain [0, {n - 1}]")
    if len({c["id"] for c in cats}) != n:
        r.fail(f"{what}: duplicate category ids")


def _size(path: Path) -> int | None:
    return path.stat().st_size if path.exists() else None


def check_au_m2_lenses(r: Report, doc: dict, ctx: dict | None, size: int | None = None) -> None:
    """AU M2 lens rules beyond the shared shape (docs/DATA_CONTRACTS.md "AU M2"): the fixed lens set and order,
    per-lens group/format/scale/higher_is, required notes, `estimate`, `national`, the percentile domain, the
    faith_tradition categories, `method`, `residents` and the size budget."""
    from .build.au_scale import MAX_END_SHARE, au_domain, end_shares, natural_limits

    fails = r.count("FAIL")
    lenses = [l for l in doc.get("lenses") or [] if isinstance(l, dict)]
    ids = [l.get("id") for l in lenses]
    unknown = [i for i in ids if i not in AU_LENSES]
    if unknown:
        r.fail(f"lenses.json (AU): unknown lens ids {unknown} (the AU set is fixed by the contract)")
    order = [i for i in AU_LENSES if i in ids]
    if not unknown and ids != order:
        r.fail(f"lenses.json (AU): lenses must follow the contract order {order}")
    groups = [g.get("id") for g in doc.get("groups") or [] if isinstance(g, dict)]
    used = [g for g in AU_LENS_GROUPS if any(AU_LENSES.get(i, ("",))[0] == g for i in ids)]
    if groups != used:
        r.fail(f"lenses.json (AU): groups must be exactly the groups that have a lens, in order: {used}, got {groups}")
    if not (isinstance(doc.get("method"), str) and doc["method"].strip()):
        r.fail("lenses.json (AU): method (the SA2 → hex text the Almanac quotes) is required")
    owner, n = (ctx or {}).get("owner"), (ctx or {}).get("n")
    res_vals = (doc.get("residents") or {}).get("values") if isinstance(doc.get("residents"), dict) else None
    res_ok = isinstance(res_vals, list) and (n is None or len(res_vals) == n)
    land = [i for i in range(n) if owner[i] >= 0] if owner else []
    for l in lenses:
        lid = l.get("id")
        if lid not in AU_LENSES:
            continue
        what = f"lenses.json {lid} (AU)"
        group, fmt, scale, hib, need_note = AU_LENSES[lid]
        got = (l.get("group"), l.get("format"), l.get("scale"), l.get("higher_is"))
        if got != (group, fmt, scale, hib):
            r.fail(f"{what}: group/format/scale/higher_is must be {(group, fmt, scale, hib)}, got {got}")
        if need_note and not (isinstance(l.get("note"), str) and l["note"].strip()):
            r.fail(f"{what}: the legend caveat (note) is required")
        if l.get("estimate", False) is not (lid == "density"):
            r.fail(f"{what}: estimate must be {lid == 'density'}")
        nat = l.get("national")
        if nat is not None:
            if not (isinstance(nat, dict) and is_num(nat.get("value")) and isinstance(nat.get("label"), str)
                    and nat.get("basis") in AU_NATIONAL_BASIS):
                r.fail(f"{what}: national must be null or {{value, label, basis in {sorted(AU_NATIONAL_BASIS)}}}")
            elif fmt == "category" and not (is_int(nat["value"]) and 0 <= nat["value"] < len(l.get("categories") or [])):
                r.fail(f"{what}: national value must be a category index")
        want_src = AU_LENS_SOURCES.get(lid, "abs_census_gcp_2021")
        if l.get("source") != want_src:
            r.fail(f"{what}: source must be {want_src!r}, got {l.get('source')!r}")
        if isinstance(nat, dict) and is_num(nat.get("value")) and lid in AU_PUBLISHED_NATIONAL:
            pub, tol = AU_PUBLISHED_NATIONAL[lid]
            if abs(nat["value"] - pub) > tol:
                r.fail(f"{what}: national {nat['value']} differs from the published Australia figure {pub}")
        if lid == "disasters" and nat is not None:
            r.fail(f"{what}: national must be null (no national figure)")
        dom = l.get("domain")
        if not (isinstance(dom, list) and len(dom) == 2 and all(is_num(v) and math.isfinite(v) for v in dom)):
            r.fail(f"{what}: domain must be two finite numbers, got {dom!r}")
        if "deciles" in l:
            r.fail(f"{what}: no hex deciles (a hex mixes SA2s; the SA2 decile is counties.json irsd_decile)")
        if lid == "faith_tradition" and [c.get("id") for c in l.get("categories") or [] if isinstance(c, dict)] != AU_FAITH_CATEGORIES:
            r.fail(f"{what}: categories must be {AU_FAITH_CATEGORIES} in order")
        vals = l.get("values")
        if lid in AU_FIXED_DOMAINS:
            if l.get("domain") != AU_FIXED_DOMAINS[lid]:
                r.fail(f"{what}: domain must be {AU_FIXED_DOMAINS[lid]}")
        elif fmt != "category" and isinstance(vals, list) and (n is None or len(vals) == n) and res_ok:
            natv = nat.get("value") if isinstance(nat, dict) else None
            want = au_domain(vals, res_vals, scale == "log", natv, owner)
            if want is not None and l.get("domain") != want:
                r.fail(f"{what}: domain {l.get('domain')} != the area + residents percentile rule {want}")
        if fmt != "category" and isinstance(nat, dict) and is_num(nat.get("value")) and isinstance(dom, list) \
                and len(dom) == 2 and not dom[0] <= nat["value"] <= dom[1]:
            r.fail(f"{what}: the Australian value {nat['value']} is outside the domain {dom}")
        if fmt != "category" and res_ok and isinstance(vals, list) and len(vals) == len(res_vals) and \
                isinstance(dom, list) and len(dom) == 2:
            lo_s, hi_s = end_shares(vals, res_vals, dom, natural_limits(l))
            (r.fail if max(lo_s, hi_s) > MAX_END_SHARE else r.ok)(
                f"{what}: residents clipped at the low end {lo_s:.1%}, high end {hi_s:.1%} "
                f"(at most {MAX_END_SHARE:.0%} each)")
        if land and isinstance(vals, list) and len(vals) == n and lid not in AU_LAND_LENSES:
            nulls = sum(1 for i in land if vals[i] is None)
            if nulls > LENS_NULL_WARN * len(land):
                r.warn(f"{what}: {nulls} of {len(land)} AU land cells are null ({nulls / len(land):.1%})")
    res = doc.get("residents")
    if res is None:
        r.fail("lenses.json (AU): residents is required with the SA2 lenses")
    elif not need_keys(r, "lenses.json residents", res, ["values", "year", "source", "estimate", "rule"]):
        pass
    else:
        vals = res["values"]
        if res["estimate"] is not True:
            r.fail("lenses.json residents: estimate must be true")
        if not isinstance(vals, list) or (n is not None and len(vals) != n):
            r.fail(f"lenses.json residents: values must have {n} entries")
        else:
            bad = [i for i, v in enumerate(vals) if v is not None and not (is_int(v) and v >= 0)]
            off = [i for i, v in enumerate(vals) if v is not None and owner and owner[i] < 0]
            if bad or off:
                r.fail(f"lenses.json residents: values must be ints >= 0 on AU land, null elsewhere "
                       f"(bad {_sample(bad)}, off land {_sample(off)})")
    if size is not None and size > AU_LENSES_BUDGET:
        r.warn(f"lenses.json (AU): {size:,} bytes, over the {AU_LENSES_BUDGET:,} budget")
    if r.count("FAIL") == fails:
        r.ok(f"lenses.json (AU M2): {len(ids)} lenses ({', '.join(ids)})")


def check_au_m2_counties(r: Report, doc: dict, ctx: dict | None, cities, lenses=None, size: int | None = None,
                         complete: bool = True) -> None:
    """AU M2 counties.json (SA2 rows): exact columns, codes, order, cbsa ↔ cities.json `counties`, city population
    sums, residents conservation and the size budget. complete=False (a partial fixture) skips the rules that need
    every SA2 (every city member present, population sums, residents total)."""
    fails = r.count("FAIL")
    cols, rows = doc.get("columns"), doc.get("rows")
    if not isinstance(cols, list) or cols[:len(AU_COUNTY_COLUMNS)] != AU_COUNTY_COLUMNS or \
            cols[len(AU_COUNTY_COLUMNS):] not in ([], AU_COUNTY_OPTIONAL):
        r.fail(f"counties.json (AU): columns must be {AU_COUNTY_COLUMNS}, optionally + {AU_COUNTY_OPTIONAL}")
        return
    if not isinstance(rows, list) or any(not isinstance(x, list) or len(x) != len(cols) for x in rows):
        r.fail("counties.json (AU): rows malformed")
        return
    recs = [dict(zip(cols, x)) for x in rows]
    codes = [x["geoid"] for x in recs]
    bad = [g for g in codes if not (isinstance(g, str) and AU_SA2.match(g)) or AU_PSEUDO_SA2.match(str(g))]
    if bad:
        r.fail(f"counties.json (AU): geoids must be 9-digit mapped SA2 codes, not pseudo-SA2s: {_sample(bad)}")
    if codes != sorted(codes) or len(set(codes)) != len(codes):
        r.fail("counties.json (AU): rows must be in ascending, unique SA2 code order (= world.json counties)")
    abbrs = {s.get("abbr") for s in (ctx or {}).get("states") or [] if isinstance(s, dict)}
    errs = Counter()
    for x in recs:
        if abbrs and x["state"] not in abbrs:
            errs["state not a world.json abbr"] += 1
        if x["population"] is not None and not (is_int(x["population"]) and x["population"] >= 0):
            errs["population not an int >= 0"] += 1
        if x["land_km2"] is not None and x["population"] is not None and x["land_km2"] > 0:
            want = x["population"] / x["land_km2"]
            if x["density"] is None or abs(x["density"] - want) > max(0.01, 0.01 * want):
                errs["density != population / land_km2"] += 1
        if "irsd_decile" in x and x["irsd_decile"] is not None and x["irsd_decile"] not in range(1, 11):
            errs["irsd_decile not 1..10"] += 1
        if "irsd" in x and (x["irsd"] is None) != (x.get("irsd_decile") is None):
            errs["irsd and irsd_decile must be null together"] += 1
        c = x["cell"]
        if c is not None and not (is_int(c) and ctx and 0 <= c < ctx["n"] and (not ctx["owner"] or ctx["owner"][c] >= 0)):
            errs["cell not an AU land cell"] += 1
    if errs:
        r.fail(f"counties.json (AU): {dict(errs)}")
    if ctx and ctx.get("counties") and complete:
        if codes != [c.get("geoid") for c in ctx["counties"] if isinstance(c, dict)]:
            r.fail("counties.json (AU): rows must be world.json counties, in the same order")
    city_list = [c for c in cities or [] if isinstance(c, dict)]
    by_code = {x["geoid"]: x for x in recs}
    owner_of: dict = {}
    for c in city_list:
        for g in c.get("counties") or []:
            if g in owner_of:
                r.fail(f"cities.json: SA2 {g} is in both {owner_of[g]} and {c.get('id')} (sets must be disjoint)")
            owner_of[g] = c.get("id")
    wrong = [x["geoid"] for x in recs if x["cbsa"] != owner_of.get(x["geoid"])]
    if wrong:
        r.fail(f"counties.json (AU): cbsa must be the cities.json id listing the SA2: {_sample(wrong)}")
    if complete:
        missing = [g for g in owner_of if g not in by_code]
        if missing:
            r.fail(f"counties.json (AU): city member SA2s with no row: {_sample(missing)}")
        for c in city_list:
            pops = [by_code[g]["population"] for g in c.get("counties") or [] if g in by_code]
            if c.get("population") and all(is_num(p) for p in pops) and abs(sum(pops) - c["population"]) > 0.001 * c["population"]:
                r.fail(f"counties.json (AU): {c.get('id')} member population {sum(pops):,} != city {c['population']:,}")
        res = (lenses or {}).get("residents") if isinstance(lenses, dict) else None
        total = sum(x["population"] or 0 for x in recs)
        if isinstance(res, dict) and isinstance(res.get("values"), list) and total:
            got = sum(v for v in res["values"] if is_num(v))
            if abs(got - total) > max(len(city_list), 1):  # whole-person rounding only
                r.fail(f"lenses.json residents total {got:,} != Σ mapped SA2 ERP {total:,} "
                       f"(off by {got - total:+,}; at most {max(len(city_list), 1)} allowed for rounding)")
            else:
                r.ok(f"residents conservation: {got:,} on hexes of {total:,} SA2 ERP ({got / total:.4%})")
    if size is not None and size > AU_COUNTIES_BUDGET:
        r.warn(f"counties.json (AU): {size:,} bytes, over the {AU_COUNTIES_BUDGET:,} budget")
    if r.count("FAIL") == fails:
        r.ok(f"counties.json (AU M2): {len(recs)} SA2s, {sum(1 for x in recs if x['cbsa'])} in cities")


def check_resources(r: Report, doc, ctx: dict | None, source_ids: set | None, city_ids: set | None = None) -> None:
    if not need_keys(r, "resources.json", doc, ["types", "items"]):
        return
    fails_before = r.count("FAIL")
    types = {}
    for t in doc["types"]:
        what = f"resources.json type {t.get('id') if isinstance(t, dict) else t!r}"
        if not need_keys(r, what, t, ["id", "name", "category", "emoji", "icon", "color", "unit", "description", "source"]):
            continue
        types[t["id"]] = t
        if t["category"] not in RESOURCE_CATEGORIES or not COLOR.match(str(t["color"])):
            r.fail(f"{what}: category must be {sorted(RESOURCE_CATEGORIES)} and color #hex")
        if source_ids is not None and t["source"] not in source_ids:
            r.warn(f"{what}: source {t['source']!r} is not in sources.json")
    abbrs = {s.get("abbr") for s in ctx["states"] if isinstance(s, dict)} if ctx and ctx["states"] else None
    bad_type, bad_shape, outside, bad_place = Counter(), 0, 0, 0
    for it in doc["items"]:
        if not isinstance(it, dict) or not {"type", "name", "x", "y", "cell", "value", "detail", "state", "cbsa"} <= it.keys():
            bad_shape += 1
            continue
        if it["type"] not in types:
            bad_type[it["type"]] += 1
        if (it["state"] is not None and abbrs is not None and it["state"] not in abbrs) or not (
                it["cbsa"] is None or (city_ids is None and isinstance(it["cbsa"], str)) or (city_ids and it["cbsa"] in city_ids)):
            bad_place += 1
        if not (is_num(it["x"]) and is_num(it["y"]) and is_int(it["cell"])) or (it["value"] is not None and not is_num(it["value"])):
            bad_shape += 1
        elif ctx and (not 0 <= it["cell"] < ctx["n"] or not (0 <= it["x"] <= (ctx["width"] or math.inf) and 0 <= it["y"] <= (ctx["height"] or math.inf))):
            outside += 1
    if bad_shape:
        r.fail(f"resources.json: {bad_shape} items malformed (need type, name, x, y, cell, value number|null, detail, state, cbsa)")
    if bad_place:
        r.fail(f"resources.json: {bad_place} items with a state that is not a world.json abbr or a cbsa that is not a cities.json id")
    _check_resource_summary(r, doc.get("summary"), types, [it for it in doc["items"] if isinstance(it, dict)])
    if bad_type:
        r.fail(f"resources.json: items with unknown types {dict(bad_type)}")
    if outside:
        r.warn(f"resources.json: {outside} items outside the map")
    if r.count("FAIL") == fails_before:
        per = Counter(it.get("type") for it in doc["items"] if isinstance(it, dict))
        r.ok(f"resources.json: {len(types)} types, {len(doc['items'])} items ({_sample(f'{k} {v}' for k, v in per.most_common())})")


def _check_resource_summary(r: Report, summary, types: dict, items: list) -> None:
    """summary.national/states recomputed from the items: counts and value sums must match."""
    if not need_keys(r, "resources.json summary", summary, ["note", "national", "states"]):
        return
    expect_n: dict = defaultdict(lambda: [0, 0, 0])
    expect_s: dict = defaultdict(lambda: defaultdict(lambda: [0, 0, 0]))
    for it in items:
        v = it.get("value") if is_num(it.get("value")) else 0
        for row in [expect_n[it.get("type")]] + ([expect_s[it["state"]][it.get("type")]] if it.get("state") else []):
            row[0] += 1
            row[1] += v
            row[2] += is_num(it.get("value"))  # items with a value

    def same(what, got, want, t):
        if not (isinstance(got, dict) and {"count", "value", "unit"} <= got.keys()):
            return f"{what}: needs count, value, unit"
        if got["count"] != want[0] or (types.get(t) and got["unit"] != types[t]["unit"]):
            return f"{what}: count/unit {got['count']}/{got['unit']!r} do not match the items ({want[0]})"
        if t in NOT_ADDITIVE or (types.get(t) or {}).get("value_kind") == "resource_class" or (
                want[0] and not want[2]):  # resource classes, or no item has a value (AU LNG): null
            return None if got["value"] is None else f"{what}: value must be null (not additive, or no value known)"
        if not is_num(got["value"]) or abs(got["value"] - want[1]) > 1:
            return f"{what}: value {got['value']!r} != sum of item values {round(want[1])}"
        return None

    errs = []
    nat = summary["national"]
    if not isinstance(nat, dict) or set(nat) != set(types):
        errs.append(f"national must have exactly the types {sorted(types)}")
    else:
        errs += [e for t in types if (e := same(f"national.{t}", nat[t], expect_n[t], t))]
    st = summary["states"]
    if not isinstance(st, dict) or set(st) != set(expect_s):
        errs.append(f"states must have exactly the states with items {sorted(expect_s)}")
    else:
        for a, rows in expect_s.items():
            if not isinstance(st[a], dict) or set(st[a]) != set(rows):
                errs.append(f"states.{a}: types {sorted(st[a]) if isinstance(st[a], dict) else st[a]!r} != {sorted(rows)}")
                continue
            errs += [e for t in rows if (e := same(f"states.{a}.{t}", st[a][t], rows[t], t))]
    for e in errs[:5]:
        r.fail(f"resources.json summary {e}")


# ---------------------------------------------------------------- AU M3 (docs/DATA_CONTRACTS.md "AU M3")

AU_M3_GROUPS = [("power", "energy"), ("storage", "energy"), ("gas", "energy"), ("bulk", "mineral"),
                ("metals", "mineral"), ("critical", "mineral")]
# id: (group, value_kind, unit, per) in contract order (docs/DATA_CONTRACTS.md "AU M3", resources.json).
AU_M3_TYPES = {
    "coal_plant": ("power", "capacity", "MW", "site"), "gas_plant": ("power", "capacity", "MW", "site"),
    "hydro": ("power", "capacity", "MW", "site"), "wind": ("power", "capacity", "MW", "hex"),
    "solar": ("power", "capacity", "MW", "hex"), "pumped_storage": ("storage", "capacity", "MW", "operating"),
    "battery": ("storage", "capacity", "MW", "hex"), "lng": ("gas", "capacity", "Mt/yr", "operating"),
    "iron": ("bulk", "resource_class", "Mt (resource class)", "operating"),
    "coal_mine": ("bulk", "resource_class", "Mt (resource class)", "class"),
    "bauxite": ("bulk", "resource_class", "Mt (resource class)", "operating"),
    "gold": ("metals", "resource_class", "t (resource class)", "class"),
    "copper": ("metals", "resource_class", "Mt (resource class)", "class"),
    "nickel": ("metals", "resource_class", "Mt (resource class)", "operating"),
    "lead_zinc": ("metals", "resource_class", "Mt (resource class)", "class"),
    "lithium": ("critical", "resource_class", "kt (resource class)", "operating"),
    "rare_earths": ("critical", "resource_class", "kt (resource class)", "operating"),
    "uranium": ("critical", "resource_class", "kt (resource class)", "operating"),
}
AU_M3_PER = {"site", "hex", "operating", "class"}
AU_M3_MW_TYPES = [t for t, (_, _, u, _) in AU_M3_TYPES.items() if u == "MW"]
AU_M3_OFFSHORE_OK = {"lng"}  # types whose items may be offshore (water cells): floating LNG
AU_M3_SITES_RANGE = (1, 60)  # WARN outside this many sites per type
AU_M3_NULL_CAPACITY_SCORE = 0.5
AU_M3_YEARS = (1950, 2026)  # value_year is null or in this range
AU_M3_STATIONS = {"coal_plant", "gas_plant", "hydro", "pumped_storage"}
AU_NEM_ONLY = {"NSW", "ACT", "VIC", "SA", "TAS"}  # states wholly in the NEM (Queensland's Mount Isa grid is not)
AU_MARKETS = {"nemweb_registration", "wem_facilities"}
AU_M3_FUEL = {"coal_plant": ("coal",), "gas_plant": ("gas", "methane"), "hydro": ("hydro",),
              "pumped_storage": ("hydro",)}  # AEMO CO2E_ENERGY_SOURCE words a summed unit must have

AU_WONDER_KINDS = {"natural", "cultural", "mixed"}
AU_WONDER_MOTIFS = {"reef", "bay", "rainforest", "ranges", "sand_island", "fossil", "island", "hall", "concert_hall",
                    "gaol", "country"}
AU_CRITERIA = {"i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x"}
# The frozen World Heritage list: (name keyword, inscribed, kind, motif, first_nations, on_map, note required).
AU_WORLD_HERITAGE = [
    ("Great Barrier Reef", 1981, "natural", "reef", False, True, False),
    ("Kakadu", 1981, "mixed", "country", True, True, True),
    ("Willandra", 1981, "mixed", "country", True, True, True),
    ("Lord Howe", 1982, "natural", "island", False, False, False),
    ("Tasmanian Wilderness", 1982, "mixed", "country", True, True, True),
    ("Gondwana", 1986, "natural", "rainforest", False, True, True),
    ("Kata Tju", 1987, "mixed", "country", True, True, True),
    ("Wet Tropics", 1988, "natural", "rainforest", False, True, False),
    ("Shark Bay", 1991, "natural", "bay", False, True, False),
    ("K'gari", 1992, "natural", "sand_island", False, True, False),
    ("Fossil Mammal", 1994, "natural", "fossil", False, True, False),
    ("Heard and McDonald", 1997, "natural", "island", False, False, False),
    ("Macquarie Island", 1997, "natural", "island", False, False, False),
    ("Blue Mountains", 2000, "natural", "ranges", False, True, False),
    ("Purnululu", 2003, "natural", "ranges", False, True, False),
    ("Royal Exhibition Building", 2004, "cultural", "hall", False, True, False),
    ("Sydney Opera House", 2007, "cultural", "concert_hall", False, True, True),
    ("Convict Sites", 2010, "cultural", "gaol", False, True, True),
    ("Ningaloo", 2011, "natural", "reef", False, True, False),
    ("Budj Bim", 2019, "cultural", "country", True, True, True),
    ("Murujuga", 2025, "cultural", "country", True, True, True),
]
AU_WH_OPTIONAL: set = set()  # all 21 current properties are required

AU_DISTRICTS = {  # id → name (the map label); neutral ids, generic Australian terms
    "knowledge": "Knowledge precinct", "business": "Business district", "industrial": "Industrial estate",
    "mine": "Mine works", "farm": "Farmlands", "port": "Port", "arts": "Arts precinct", "leisure": "Leisure precinct",
    "airport": "Airport", "government": "Government precinct", "utilities": "Utilities works",
}
AU_BADGE_LABELS = {
    "Knowledge city", "University town", "Tech city", "Business city", "Factory town", "Smelter town",
    "Food-processing town", "Mining town", "Coal town", "Gas town", "Farm town", "Port city", "Arts city",
    "Leisure city", "Airport city", "Government town", "Seat of government", "Capital city", "Utility town",
}
AU_DIVISION_LETTER = {
    "agriculture": "A", "mining": "B", "manufacturing": "C", "utilities": "D", "construction": "E", "wholesale": "F",
    "retail": "G", "accommodation": "H", "transportation": "I", "information": "J", "finance": "K",
    "real_estate": "L", "professional": "M", "admin": "N", "public_admin": "O", "education": "P", "health": "Q",
    "arts": "R", "other": "S",
}
AU_GDP_KEYS = list(AU_DIVISION_LETTER) + ["dwellings"]
AU_DISTRICTS_BUDGET = 400_000
AU_ROUND = 1_000_000  # A$: gdp_by_industry values are rounded to the nearest A$1 million


def _footprint_city(cities: list) -> tuple[dict, dict]:
    """(cell → city id by footprint, cell → city id by own cell): the AU `cbsa` rule for resources and wonders."""
    foot, own = {}, {}
    for c in cities:
        if not isinstance(c, dict):
            continue
        for cell in c.get("footprint") or []:
            if cell != c.get("cell"):
                foot[cell] = c.get("id")
        if c.get("cell") is not None:
            own.setdefault(c["cell"], c.get("id"))
    for c in cities:  # a city's own cell counts for its footprint unless a bigger neighbour holds it by majority
        if isinstance(c, dict) and c.get("cell") is not None:
            foot.setdefault(c["cell"], c.get("id"))
    return foot, own


def _au_cbsa(cell, foot: dict, own: dict):
    return foot.get(cell, own.get(cell))


def check_au_m3_resources(r: Report, doc: dict, ctx: dict | None, cities: list, states=None) -> None:
    """AU M3 resources.json rules beyond the shared shape (check_resources): types, groups, thresholds, item ids,
    scores, placement (land unless offshore), the footprint `cbsa` rule and states.json `energy`."""
    fails = r.count("FAIL")
    groups = doc.get("groups")
    if not isinstance(groups, list) or [(g.get("id"), g.get("category")) for g in groups if isinstance(g, dict)] != AU_M3_GROUPS:
        r.fail(f"resources.json (AU M3): groups must be {[g for g, _ in AU_M3_GROUPS]} with their categories, in order")
    for k in ("vintage", "sources", "ranking"):
        if k not in doc:
            r.fail(f"resources.json (AU M3): needs top-level {k!r}")
    rk = doc.get("ranking")
    if isinstance(rk, dict) and (rk.get("rule") != "score" or not rk.get("text")):
        r.fail("resources.json (AU M3): ranking must be {rule: 'score', text}")
    types = {t.get("id"): t for t in doc.get("types", []) if isinstance(t, dict)}
    ids = [t for t in types]
    if [t for t in AU_M3_TYPES if t in types] != ids:
        r.fail(f"resources.json (AU M3): type ids must be AU M3 ids in contract order (got {ids})")
    group_cat = dict(AU_M3_GROUPS)
    for tid, t in types.items():
        if tid not in AU_M3_TYPES:
            continue
        group, kind, unit, per = AU_M3_TYPES[tid]
        what = f"resources.json type {tid}"
        if (t.get("group"), t.get("category"), t.get("unit"), t.get("value_kind")) != (group, group_cat[group], unit, kind):
            r.fail(f"{what}: group/category/unit/value_kind must be {group}/{group_cat[group]}/{unit}/{kind}")
        th = t.get("threshold")
        if not (isinstance(th, dict) and th.get("per") == per and th.get("unit") == unit and th.get("text")
                and (per == "operating" and th.get("min") is None or per != "operating" and is_num(th.get("min")))):
            r.fail(f"{what}: threshold must be {{min, unit {unit!r}, per {per!r}, text}} (min null only for 'operating')")
        if not isinstance(t.get("sources"), list) or t.get("source") not in (t.get("sources") or []):
            r.fail(f"{what}: sources must be a list containing source")
    foot, own = _footprint_city(cities or [])
    owner = ctx["owner"] if ctx and ctx.get("owner") else None
    seen, best = set(), defaultdict(float)
    items = [it for it in doc.get("items", []) if isinstance(it, dict)]
    for it in items:
        if is_num(it.get("value")):
            best[it.get("type")] = max(best[it.get("type")], it["value"])
    errs = []
    for it in items:
        what = f"item {it.get('id')!r}"
        t = types.get(it.get("type")) or {}
        th = t.get("threshold") or {}
        if not isinstance(it.get("id"), str) or not it["id"].startswith(f"{it.get('type')}-") or it["id"] in seen:
            errs.append(f"{what}: id must be '<type>-<slug>' and unique")
        seen.add(it.get("id"))
        for k in ("value_class", "value_text", "value_year", "offshore", "curated", "estimates", "data_note", "register",
                  "score", "source"):
            if k not in it:
                errs.append(f"{what}: needs {k!r}")
        if "operator" in it:
            errs.append(f"{what}: no `operator` in AU (neither GA file has one)")
        reg = it.get("register")
        if not (isinstance(reg, dict) and isinstance(reg.get("refs"), list) and reg.get("refs") and reg.get("source")
                and reg.get("status")):
            errs.append(f"{what}: register must be {{source, refs: [..], status}}")
            reg = {}
        vy = it.get("value_year")
        if vy is not None and not (is_int(vy) and AU_M3_YEARS[0] <= vy <= AU_M3_YEARS[1]):
            errs.append(f"{what}: value_year {vy!r} must be null or {AU_M3_YEARS[0]}–{AU_M3_YEARS[1]}")
        if it.get("data_note") is not None and not (isinstance(it["data_note"], str) and it["data_note"].strip()):
            errs.append(f"{what}: data_note must be null or text")
        if t.get("value_kind") == "resource_class" and (reg.get("source") != "ga_operating_mines_2025"
                                                        or reg.get("status") != "Operating mine"):
            errs.append(f"{what}: a mine must be an operating mine in GA Operating Mines 2025 (register)")
        if it.get("type") in AU_M3_STATIONS:
            exception = "status" in (it.get("estimates") or []) and it.get("data_note")
            if it.get("state") in AU_NEM_ONLY and reg.get("source") != "nemweb_registration":
                errs.append(f"{what}: a NEM station's status must come from nemweb_registration")
            elif reg.get("source") not in AU_MARKETS and not exception:
                errs.append(f"{what}: a station outside the market registers needs estimates ['status', …] and a data_note")
            elif it.get("state") == "WA" and reg.get("source") not in ("wem_facilities",) and not exception:
                errs.append(f"{what}: a WA station's status must come from wem_facilities")
        if not isinstance(it.get("estimates"), list):
            errs.append(f"{what}: estimates must be a list")
        if th.get("per") in ("site", "hex") and not (is_num(it.get("value")) and is_num(th.get("min"))
                                                     and it["value"] >= th["min"]):
            errs.append(f"{what}: value {it.get('value')!r} below the {th.get('per')} threshold {th.get('min')}")
        if th.get("per") == "class" and is_num(it.get("value")) and is_num(th.get("min")) and it["value"] < th["min"]:
            errs.append(f"{what}: resource class {it.get('value_class')!r} below the threshold {th.get('min')}")
        if t.get("value_kind") == "resource_class" and not isinstance(it.get("value_class"), str):
            errs.append(f"{what}: a resource-class item needs value_class")
        s = it.get("score")
        if not (is_num(s) and 0 < s <= 1):
            errs.append(f"{what}: score {s!r} must be in (0, 1]")
        elif t.get("value_kind") == "capacity":
            want = (round(it["value"] / best[it["type"]], 3) if is_num(it.get("value")) and best[it.get("type")] > 0
                    else AU_M3_NULL_CAPACITY_SCORE)
            if abs(s - want) > 0.0015:
                errs.append(f"{what}: score {s!r} != value / type max ({want})")
        if it.get("value") is None and it.get("value_year") is not None:
            errs.append(f"{what}: value_year must be null with value null")
        if owner is not None and is_int(it.get("cell")) and 0 <= it["cell"] < len(owner):
            if it.get("offshore") is True:
                if it.get("type") not in AU_M3_OFFSHORE_OK:
                    errs.append(f"{what}: only {sorted(AU_M3_OFFSHORE_OK)} items may be offshore")
            elif owner[it["cell"]] < 0:
                errs.append(f"{what}: a non-offshore item must sit on an AU land cell")
        if cities and it.get("cbsa") != _au_cbsa(it.get("cell"), foot, own):
            errs.append(f"{what}: cbsa {it.get('cbsa')!r} != the city whose footprint holds cell {it.get('cell')}")
    for e in errs[:8]:
        r.fail(f"resources.json (AU M3) {e}")
    if len(errs) > 8:
        r.fail(f"resources.json (AU M3): {len(errs) - 8} more item errors")
    seen_sites: dict[tuple, str] = {}
    for it in items:
        reg = it.get("register") if isinstance(it.get("register"), dict) else {}
        for key in ((it.get("type"), "point", it.get("x"), it.get("y")),
                    (it.get("type"), "register", reg.get("source"), tuple(reg.get("refs") or []))):
            if key in seen_sites:
                r.fail(f"resources.json (AU M3): {it.get('id')!r} is the same site as {seen_sites[key]!r} "
                       f"(one item per site and type)")
            seen_sites[key] = it.get("id")
    summary = (doc.get("summary") or {}).get("national") or {}
    for tid, t in types.items():
        if t.get("value_kind") == "resource_class" and (summary.get(tid) or {}).get("value") is not None:
            r.fail(f"resources.json (AU M3) summary.national.{tid}: a resource class is never summed (value must be null)")
    lo, hi = AU_M3_SITES_RANGE
    per_type = Counter(it.get("type") for it in items)
    odd = {tid: per_type[tid] for tid in types if not lo <= per_type[tid] <= hi}
    if odd:
        r.warn(f"resources.json (AU M3): types with fewer than {lo} or more than {hi} sites: {odd}")
    for s in states or []:
        e = s.get("energy") if isinstance(s, dict) else None
        if e is None:
            continue
        want = {t: sum(it["value"] for it in items if it.get("type") == t and it.get("state") == s.get("abbr")
                       and is_num(it.get("value"))) for t in AU_M3_MW_TYPES if t in types}
        got = e.get("by_type") or {}
        if set(got) != set(want) or any(abs(got[t] - want[t]) > 1 for t in want):
            r.fail(f"states.json {s.get('abbr')} energy: by_type must be the MW types' item sums {want}")
    if r.count("FAIL") == fails:
        r.ok(f"resources.json (AU M3): {len(types)} types in {len(groups or [])} groups, {len(items)} items, "
             f"{sum(1 for it in items if it.get('offshore'))} offshore")


def _wh_entry(name: str):
    return next((e for e in AU_WORLD_HERITAGE if e[0].lower() in str(name).lower()), None)


def check_au_m3_wonders(r: Report, doc: dict, ctx: dict | None, cities: list, complete: bool = True) -> None:
    """AU M3 wonders.json: the frozen UNESCO World Heritage list, kinds, criteria, motifs and respect notes,
    placement (off-map properties have no cell) and ranks. complete=False checks a partial file (the fixture)."""
    fails = r.count("FAIL")
    if not need_keys(r, "wonders.json", doc, ["version", "vintage", "sources", "rules", "national", "motifs", "wonders"]):
        return
    rules = doc["rules"]
    if not (isinstance(rules, list) and len(rules) == 1 and rules[0].get("id") == "world_heritage"
            and set(rules[0].get("kinds") or []) == AU_WONDER_KINDS and rules[0].get("text")):
        r.fail("wonders.json (AU M3): rules must be one 'world_heritage' rule with kinds natural/cultural/mixed and text")
    if set(doc["motifs"]) != AU_WONDER_MOTIFS:
        r.fail(f"wonders.json (AU M3): motifs must label exactly {sorted(AU_WONDER_MOTIFS)}")
    owner = ctx["owner"] if ctx and ctx.get("owner") else None
    foot, own = _footprint_city(cities or [])
    ws = [x for x in doc["wonders"] if isinstance(x, dict)]
    keys = ["id", "place_id", "point_basis", "name", "short", "kind", "rule", "rank", "inscribed", "criteria", "motif", "description",
            "first_nations", "respect_note", "on_map", "x", "y", "cell", "cells", "components", "county", "cbsa",
            "state", "states", "metrics", "curated", "source"]
    errs, matched, ids = [], [], set()
    for x in ws:
        what = f"wonder {x.get('id')!r}"
        if not need_keys(r, f"wonders.json {what}", x, keys):
            continue
        if not re.fullmatch(r"whc-\d+", str(x["id"])) or x["id"] in ids:
            errs.append(f"{what}: id must be 'whc-<UNESCO id_no>' and unique")
        ids.add(x["id"])
        e = _wh_entry(x["name"])
        if e is None:
            errs.append(f"{what}: {x['name']!r} is not on the frozen World Heritage list")
            continue
        matched.append(e[0])
        _, year, kind, motif, fn, on_map, note = e
        if (x["inscribed"], x["kind"], x["motif"], x["first_nations"], x["on_map"]) != (year, kind, motif, fn, on_map):
            errs.append(f"{what}: inscribed/kind/motif/first_nations/on_map must be {(year, kind, motif, fn, on_map)}")
        if x["rule"] != "world_heritage" or x["curated"] is not False or len(str(x["short"])) > 24:
            errs.append(f"{what}: rule 'world_heritage', curated false, short ≤ 24 characters")
        if not (isinstance(x["criteria"], list) and x["criteria"] and set(x["criteria"]) <= AU_CRITERIA):
            errs.append(f"{what}: criteria must be roman numerals i–x")
        if not (isinstance(x["description"], str) and 0 < len(x["description"]) <= 200):
            errs.append(f"{what}: description must be 1–200 characters")
        if x["first_nations"] and x["motif"] != "country":
            errs.append(f"{what}: a First Nations property must use the non-depictive 'country' motif")
        if (note or x["first_nations"]) and not (isinstance(x["respect_note"], str) and x["respect_note"].strip()):
            errs.append(f"{what}: respect_note is required")
        placed = [x["x"], x["y"], x["cell"]]
        if (x["point_basis"] in ("centroid", "interior", "curated")) != bool(x["on_map"]):
            errs.append(f"{what}: point_basis is centroid/interior/curated on the map and null off it")
        if not x["on_map"]:
            if any(v is not None for v in placed + [x["cells"], x["county"], x["cbsa"]]):
                errs.append(f"{what}: off the map, so x, y, cell, cells, county, cbsa must be null")
        else:
            if not (is_num(x["x"]) and is_num(x["y"]) and is_int(x["cell"])):
                errs.append(f"{what}: on the map, so x, y, cell are needed")
            elif owner is not None and not (0 <= x["cell"] < len(owner) and owner[x["cell"]] >= 0):
                errs.append(f"{what}: cell must be an AU land cell")
            if x["cells"] is not None and not (isinstance(x["cells"], list) and len(x["cells"]) >= 2
                                               and (owner is None or all(owner[c] >= 0 for c in x["cells"]))):
                errs.append(f"{what}: cells must be null or ≥ 2 AU land cells")
            if cities and x["cbsa"] != _au_cbsa(x["cell"], foot, own):
                errs.append(f"{what}: cbsa must follow the footprint rule")
        if not (isinstance(x["states"], list) and (x["state"] is None or x["state"] in x["states"])):
            errs.append(f"{what}: states must be a list holding state")
        for comp in x["components"] or []:
            if not isinstance(comp, dict) or (comp.get("on_map") is False) != (comp.get("cell") is None):
                errs.append(f"{what}: a component has a cell exactly when on_map")
        m = x["metrics"]
        if not (isinstance(m, dict) and {"area_km2", "buffer_km2", "components", "extensions"} <= m.keys()):
            errs.append(f"{what}: metrics needs area_km2, buffer_km2, components, extensions")
    order = sorted(ws, key=lambda x: (x.get("inscribed") or 0, str(x.get("name"))))
    if [x.get("rank") for x in order] != list(range(1, len(ws) + 1)) or ws != order:
        errs.append("wonders: rank must be 1..N by (inscribed, name), and the list in rank order")
    if len(set(matched)) != len(matched):
        errs.append("wonders: a World Heritage property appears twice")
    if complete:
        missing = [e[0] for e in AU_WORLD_HERITAGE if e[0] not in matched and e[0] not in AU_WH_OPTIONAL]
        if missing:
            errs.append(f"wonders: missing World Heritage properties {missing}")
    nat = doc["national"]
    want = {"properties": len(ws), "on_map": sum(1 for x in ws if x.get("on_map"))}
    want.update({k: sum(1 for x in ws if x.get("kind") == k) for k in AU_WONDER_KINDS})
    if not isinstance(nat, dict) or any(nat.get(k) != v for k, v in want.items()):
        errs.append(f"national must be {want}")
    for e in errs[:8]:
        r.fail(f"wonders.json (AU M3) {e}")
    if r.count("FAIL") == fails:
        r.ok(f"wonders.json (AU M3): {len(ws)} World Heritage properties ({want['on_map']} on the map), "
             f"{sum(1 for x in ws if x.get('first_nations'))} First Nations with plain emblems")


def check_au_m3_districts(r: Report, doc: dict, ctx: dict | None, cities: list, complete: bool = True,
                          size: int | None = None) -> None:
    """AU M3 districts.json: the AU catalog, Census place-of-work rows (19 divisions, subdivisions, LQs that
    recompute), the rule's limits, badges from the vocabulary, district hexes in the footprint, pay/change nulls."""
    fails = r.count("FAIL")
    if not need_keys(r, "districts.json", doc, ["version", "vintage", "year", "sources", "code_system", "levels", "rule",
                                                "pay", "change", "catalog", "industries", "national", "cities"]):
        return
    errs = []
    if doc["code_system"] != "ANZSIC 2006" or "counties" in doc:
        errs.append("code_system must be 'ANZSIC 2006' and there is no `counties` table in AU")
    cat = [(c.get("id"), c.get("name")) for c in doc["catalog"] if isinstance(c, dict)]
    if cat != list(AU_DISTRICTS.items()) or any((c.get("badge") or {}).get("id") != c.get("id")
                                                 for c in doc["catalog"] if isinstance(c, dict)):
        errs.append(f"catalog ids and names must be {list(AU_DISTRICTS.items())} in order, badge.id = id")
    rule = doc["rule"]
    need_rule = ["min_lq", "min_jobs", "min_share", "specialty_lq", "specialty_jobs", "specialty_share",
                 "specialty_floor", "max_per_city", "top_min_jobs", "lq_min_jobs", "badge_lq", "badge_share", "text"]
    if not isinstance(rule, dict) or not set(need_rule) <= rule.keys():
        errs.append(f"rule needs {need_rule}")
        rule = {}
    ind = doc["industries"]
    nat = doc["national"]
    nat_emp = nat.get("emp") if isinstance(nat, dict) else None
    letters = {v: k for k, v in AU_DIVISION_LETTER.items()}
    nat_div = {letters[c]: v.get("us_emp") for c, v in ind.items() if c in letters and isinstance(v, dict)}
    if set(nat_div) != set(AU_DIVISION_LETTER) or not is_num(nat_emp):
        errs.append("industries must title the 19 divisions (letter keys) with us_emp, and national.emp a number")
    pay_null, change_null = doc["pay"] is None, doc["change"] is None
    if not pay_null and not (isinstance(doc["pay"], dict) and is_int(doc["pay"].get("year")) and doc["pay"].get("text")
                             and doc["pay"].get("estimate") is True):
        errs.append("pay must be null or {stat, what, basis, year (a number), estimate: true, source, text}")
    if not change_null and not (isinstance(doc["change"], dict) and doc["change"].get("text")
                                and isinstance(doc["change"].get("years"), list)):
        errs.append("change must be null or {years, what, estimate, source, text}")
    by_id = {c.get("id"): c for c in cities or [] if isinstance(c, dict)}
    rows = doc["cities"]
    if complete and set(rows) != set(by_id):
        errs.append("cities must have a row for every cities.json id")
    lq_min = rule.get("lq_min_jobs", 20)

    def lq_ok(pair, nat_jobs, emp):
        if not (isinstance(pair, list) and len(pair) == 2 and is_int(pair[0]) and pair[0] >= 0):
            return False
        jobs, lq = pair
        if jobs < lq_min or not (nat_jobs and emp):
            return lq is None
        return is_num(lq) and abs(lq - (jobs / emp) / (nat_jobs / nat_emp)) <= 0.011

    for cid, row in rows.items():
        what = f"city {cid}"
        if cid not in by_id and by_id:
            errs.append(f"{what}: not a cities.json id")
        if row is None:
            continue
        emp = row.get("emp")
        div = row.get("divisions") or {}
        if set(div) != set(AU_DIVISION_LETTER):
            errs.append(f"{what}: divisions must have exactly the 19 jobs keys")
        elif sum(v[0] for v in div.values()) != emp:
            errs.append(f"{what}: emp must equal the sum of the division jobs")
        elif not all(lq_ok(div[k], nat_div.get(k), emp) for k in div):
            errs.append(f"{what}: a division LQ does not recompute from jobs (or is not null under {lq_min} jobs)")
        sub = row.get("subdivisions") or {}
        if not all(re.fullmatch(r"\d{2}", k) and lq_ok(v, (ind.get(k) or {}).get("us_emp"), emp) for k, v in sub.items()):
            errs.append(f"{what}: subdivisions must be 2-digit ANZSIC codes with [jobs, LQ] that recompute")
        per_div = defaultdict(int)
        for k, v in sub.items():
            if isinstance(v, list) and v and is_int(v[0]):
                per_div[(ind.get(k) or {}).get("division")] += v[0]
        if any(n > 1.01 * (div.get(d) or [0])[0] + 20 for d, n in per_div.items() if d in div):
            errs.append(f"{what}: a division's subdivisions add up to more than the division's jobs")
        ds = row.get("districts") or []
        if len(ds) > rule.get("max_per_city", 5) or [d.get("strength") for d in ds] != sorted(
                [d.get("strength") for d in ds], reverse=True) or any(d.get("id") not in AU_DISTRICTS for d in ds):
            errs.append(f"{what}: districts must be catalog ids, ≤ max_per_city, by strength")
        foot = set((by_id.get(cid) or {}).get("footprint") or [])
        cells = [d.get("cell") for d in ds if d.get("cell") is not None]
        if len(set(cells)) != len(cells) or (foot and not set(cells) <= foot):
            errs.append(f"{what}: district cells must be distinct footprint hexes")
        b = row.get("badge")
        if b is not None and (b.get("district") not in {d.get("id") for d in ds} or b.get("id") != b.get("district")
                              or b.get("label") not in AU_BADGE_LABELS
                              or b.get("basis") != "census"):
            errs.append(f"{what}: badge must name one of its districts, a label from the vocabulary, basis 'census'")
        if b is not None and b.get("label") == "Capital city" and not (by_id.get(cid) or {}).get("capital", cid == "8ACTE"):
            errs.append(f"{what}: 'Capital city' is only for the national capital")
        for t in (row.get("top") or []) + ds:
            if (pay_null and (t.get("avg_pay") is not None or t.get("median_pay") is not None)) or \
                    (change_null and t.get("oty_pct") is not None):
                errs.append(f"{what}: pay / oty_pct must be null when the file's pay / change is null")
                break
            if t.get("suppressed", 0) != 0 or t.get("lower_bound", False):
                errs.append(f"{what}: suppressed is 0 and lower_bound false in AU (the Census perturbs, never withholds)")
                break
    if size is not None and size > AU_DISTRICTS_BUDGET:
        r.warn(f"districts.json: {size:,} bytes, over the {AU_DISTRICTS_BUDGET:,} budget")
    for e in errs[:8]:
        r.fail(f"districts.json (AU M3) {e}")
    if r.count("FAIL") == fails:
        n = sum(1 for v in rows.values() if v and v.get("badge"))
        r.ok(f"districts.json (AU M3): {len(rows)} cities, {n} with a city type; LQs recompute from place-of-work jobs")


def check_au_m3_economy(r: Report, what: str, o: dict, base_estimates: list) -> None:
    """AU M3 `gdp_by_industry` on a city, state or nation row: the 20 keys, values that sum to `gdp`,
    `gdp_estimated` = the non-null keys, `gdp_undisclosed` null, and `estimates` gains 'gdp_by_industry'."""
    g = o.get("gdp_by_industry")
    if g is None:
        return
    if not isinstance(g, dict) or set(g) != set(AU_GDP_KEYS) or not all(v is None or (is_num(v) and v >= 0) for v in g.values()):
        r.fail(f"{what}: gdp_by_industry must have exactly the keys {AU_GDP_KEYS} (A$ >= 0 or null)")
        return
    known = [k for k in AU_GDP_KEYS if g[k] is not None]
    if is_num(o.get("gdp")) and len(known) == len(AU_GDP_KEYS) and abs(sum(g.values()) - o["gdp"]) > AU_ROUND * len(g):
        r.fail(f"{what}: gdp_by_industry sums to {sum(g.values()):,.0f}, not gdp {o['gdp']:,.0f}")
    if sorted(o.get("gdp_estimated") or []) != sorted(known):
        r.fail(f"{what}: gdp_estimated must list every non-null gdp_by_industry key")
    if o.get("gdp_undisclosed") is not None:
        r.fail(f"{what}: gdp_undisclosed must be null in AU")
    est = o.get("estimates")
    if not isinstance(est, list) or sorted(est) != sorted(base_estimates + ["gdp_by_industry"]):
        r.fail(f"{what}: estimates must be {base_estimates + ['gdp_by_industry']}")


def check_au_m3(r: Report, docs: dict, ctx: dict | None, sizes: dict | None = None) -> None:
    """Run the AU M3 checks on whatever M3 data exists (they are inactive before it does, as for M2)."""
    sizes = sizes or {}
    cities = [c for c in docs.get("cities.json") or [] if isinstance(c, dict)]
    res = docs.get("resources.json")
    if isinstance(res, dict) and res.get("types"):
        check_au_m3_resources(r, res, ctx, cities, docs.get("states.json"))
    if isinstance(docs.get("wonders.json"), dict):
        check_au_m3_wonders(r, docs["wonders.json"], ctx, cities)
    if isinstance(docs.get("districts.json"), dict):
        check_au_m3_districts(r, docs["districts.json"], ctx, cities, size=sizes.get("districts.json"))
    for c in cities:
        check_au_m3_economy(r, f"cities.json {c.get('id')}", c,
                            [] if c.get("id") == "8ACTE" else ["gdp", "yields.gold", "gdp_by_state"])
    for s in docs.get("states.json") or []:
        if isinstance(s, dict):
            check_au_m3_economy(r, f"states.json {s.get('abbr')}", s, ["gdp_outside_cities"])
    nat = docs.get("nation.json")
    if isinstance(nat, dict) and isinstance(nat.get("nation"), dict):
        check_au_m3_economy(r, "nation.json nation", nat["nation"], [])


def quality_au_m3_registers(r: Report, resources, interim_dir: Path) -> None:
    """Every mapped mine is an operating mine in the cached GA Operating Mines 2025, every NEM station's units are
    current in the cached AEMO registration and every WEM facility is registered (skipped when the interims are
    not here)."""
    if not (isinstance(resources, dict) and resources.get("types")):
        return
    aom, nem, wem = (_interim(interim_dir, n) for n in ("ga_operating_mines_2025", "nemweb_registration",
                                                         "wem_facilities"))
    if not (aom and nem and wem):
        r.note("AU M3 registers: interims not here, cross-check skipped")
        return
    status = defaultdict(set)
    for m in aom["data"]["mines"]:
        status[m["name"]].add(m["status"])
    units, fac = nem["data"]["units"], wem["data"]["facilities"]
    bad = []
    for it in resources["items"]:
        reg = it.get("register") or {}
        refs = reg.get("refs") or []
        if reg.get("source") == "ga_operating_mines_2025" and not all("Operating mine" in status.get(x, ()) for x in refs):
            bad.append(f"{it['id']} (not operating: {[sorted(status.get(x, ())) for x in refs]})")
        if reg.get("source") == "nemweb_registration":
            fuel = AU_M3_FUEL.get(it["type"], ())
            if not all(units.get(d, {}).get("current") for d in refs):
                bad.append(f"{it['id']} (AEMO units not current)")
            if any(units.get(d, {}).get("schedule") == "NON-SCHEDULED" for d in refs):
                bad.append(f"{it['id']} (sums a NON-SCHEDULED unit)")
            if fuel and not all(any(f in " ".join(units.get(d, {}).get("sources") or []).lower() for f in fuel)
                                for d in refs):
                bad.append(f"{it['id']} (sums a unit of another fuel)")
        if reg.get("source") == "wem_facilities" and not all(c in fac for c in refs):
            bad.append(f"{it['id']} (WEM facilities not registered)")
    if bad:
        r.fail(f"AU M3 registers: {len(bad)} items not confirmed by their register: {_sample(bad)}")
    else:
        r.ok("AU M3 registers: every mine operating (GA Operating Mines 2025), every NEM unit current, scheduled and "
             "of the item's fuel, every WEM facility registered")


# ---------------------------------------------------------------- AU M4 (infrastructure, trade, military)

AU_M4_FILES = ["infrastructure.json", "trade.json", "military.json"]  # checked by check_au_m4 when present (AU)
AU_ABBRS = {"NSW", "VIC", "QLD", "SA", "WA", "TAS", "NT", "ACT"}
AU_M4_POINT_BASIS = {"official", "locality"}
AU_M4_YEARS = (1990, 2026)
AU_M4_HUBS = [("L", 10_000_000), ("M", 1_000_000), ("S", 250_000), ("N", 100_000)]  # passenger class lower bounds
AU_M4_INFRA_KEYS = ["version", "vintage", "sources", "rules", "thresholds", "units", "road_classes", "rail_tiers",
                    "hubs", "roads", "rail", "ports", "airports"]
AU_M4_SITE_KEYS = ["id", "name", "year", "period", "x", "y", "cell", "point_basis", "estimates", "county", "cbsa",
                   "state", "source"]
AU_M4_PORT_KEYS = AU_M4_SITE_KEYS + ["type", "rank", "throughput", "unit", "tons", "imports", "exports", "domestic",
                                     "foreign", "teu"]
AU_M4_AIRPORT_KEYS = AU_M4_SITE_KEYS + ["city", "hub", "passengers", "passengers_prev", "passengers_intl",
                                        "movements", "freight_t"]
AU_M4_US_AIRPORT_KEYS = {"enplanements", "enplanements_prev", "cargo_lbs"}
AU_M4_PORT_ID = re.compile(r"^port-[a-z0-9]+(-[a-z0-9]+)*$")
AU_M4_AIRPORT_ID = re.compile(r"^([A-Z]{3}|x-[a-z0-9]+(-[a-z0-9]+)*)$")  # GA IATA code, else x-<slug>
AU_M4_SLUG = re.compile(r"^[a-z0-9]+(-[a-z0-9]+)*$")
AU_M4_TRADE_KEYS = ["version", "title", "vintage", "year", "period", "sources", "rule", "path_note", "unit", "units", "directed",
                    "modes", "national", "zones", "routes"]
AU_M4_TRADE_UNITS = {"t", "kt", "Mt", "tkm", "btkm", "passengers"}
AU_M4_MODES = ["road", "rail", "sea", "air"]
AU_M4_ZONE_KINDS = {"state", "city", "port", "airport"}
AU_M4_US_TRADE_KEYS = {"national_musd", "commodities", "value_musd", "tons_k", "tmiles_m", "top_commodity", "faf",
                       "counties", "partners", "totals_musd"}
AU_M4_MAX_ROUTES = 50
AU_M4_MIL_KEYS = ["version", "vintage", "sources", "rule", "rules", "caveats", "components", "installations"]
AU_M4_MIL_ITEM_KEYS = ["id", "name", "component", "joint", "status", "tier", "x", "y", "cell", "point_basis",
                       "estimates", "locality", "county", "cbsa", "state", "source", "ref"]
AU_M4_COMPONENTS = [("army", "Army"), ("navy", "Navy"), ("air_force", "Air Force"), ("joint", "Joint")]
AU_M4_MIL_FORBIDDEN = re.compile(r"personnel|capabilit|unit|squadron|regiment|battalion|brigade|fleet|ship|aircraft|"
                                 r"headcount|troop|staff|spending|budget|area_km2|range", re.I)
AU_M4_BASES_RANGE = (10, 100)  # WARN outside this many bases (complete files only)


def _hub_class(passengers) -> str | None:
    if not is_num(passengers):
        return None
    return next((h for h, lo in AU_M4_HUBS if passengers >= lo), None)


def _grid_of(ctx: dict | None):
    if not ctx or not isinstance(ctx.get("grid"), dict):
        return None
    from .core.hexgrid import HexGrid
    try:
        return HexGrid(**ctx["grid"])
    except TypeError:
        return None


def _check_au_m4_site(r: Report, what: str, s: dict, ctx: dict | None, foot: dict, own: dict, sources) -> None:
    """The placement and provenance rules shared by ports, airports and bases (contract "AU M4" › Placement)."""
    owner = ctx.get("owner") if ctx else None
    n = ctx.get("n") if ctx else None
    geoids = {c.get("geoid") for c in (ctx or {}).get("counties") or [] if isinstance(c, dict)}
    if not (is_num(s.get("x")) and is_num(s.get("y"))):
        r.fail(f"{what}: x, y must be numbers (map km)")
    cell = s.get("cell")
    if not is_int(cell) or (n is not None and not 0 <= cell < n) or (owner and owner[cell] < 0):
        r.fail(f"{what}: cell {cell!r} must be an AU land cell")
    pb, est = s.get("point_basis"), s.get("estimates")
    if pb not in AU_M4_POINT_BASIS:
        r.fail(f"{what}: point_basis must be official|locality (got {pb!r})")
    elif est != (["point"] if pb == "locality" else []):
        r.fail(f"{what}: estimates must be ['point'] exactly for a locality point, else [] (got {est!r})")
    if s.get("county") is not None and (not AU_SA2.match(str(s["county"])) or (geoids and s["county"] not in geoids)):
        r.fail(f"{what}: county {s['county']!r} must be a world.json SA2 geoid or null")
    if is_int(cell) and (foot or own) and s.get("cbsa") != _au_cbsa(cell, foot, own):
        r.fail(f"{what}: cbsa {s.get('cbsa')!r} breaks the footprint rule (expected {_au_cbsa(cell, foot, own)!r})")
    if s.get("state") not in AU_ABBRS:
        r.fail(f"{what}: state {s.get('state')!r} is not an AU abbr")
    if not isinstance(s.get("source"), str) or (sources is not None and s["source"] not in sources):
        r.fail(f"{what}: source {s.get('source')!r} must be one of the file's sources")


def _check_au_m4_year(r: Report, what: str, s: dict) -> None:
    y = s.get("year")
    if not (is_int(y) and AU_M4_YEARS[0] <= y <= AU_M4_YEARS[1]) or not isinstance(s.get("period"), str):
        r.fail(f"{what}: year must be a number in {AU_M4_YEARS[0]}–{AU_M4_YEARS[1]} with a period string")


def _check_au_m4_links(r: Report, key: str, links, ncls: int, ctx: dict | None, grid) -> None:
    if not isinstance(links, list):
        r.fail(f"infrastructure.json (AU M4) {key}: must be a list")
        return
    owner, n = (ctx or {}).get("owner"), (ctx or {}).get("n")
    bad, pairs = [], set()
    for link in links:
        why = None
        if not isinstance(link, list) or len(link) < 3 or not all(is_int(v) for v in link[:3]):
            why = "shape"
        else:
            a, b, c = link[:3]
            if n is not None and not 0 <= a < b < n:
                why = "order/range"
            elif grid is not None and b not in grid.neighbours(a):
                why = "not neighbours"
            elif owner and (owner[a] < 0 and owner[b] < 0 or -2 in (owner[a], owner[b])):
                why = "needs an AU land end and no foreign end"
            elif not 0 <= c < ncls:
                why = "class"
            elif (a, b) in pairs:
                why = "duplicate"
            else:
                pairs.add((a, b))
        if why:
            bad.append((link, why))
    if bad:
        r.fail(f"infrastructure.json (AU M4) {key}: {len(bad)} bad links (e.g. {bad[:2]})")


def check_au_m4_infrastructure(r: Report, doc: dict, ctx: dict | None, cities: list, source_ids=None) -> None:
    """AU M4 infrastructure.json: top level, thresholds, ports, airports, links and placement."""
    fails = r.count("FAIL")
    if not need_keys(r, "infrastructure.json (AU M4)", doc, AU_M4_INFRA_KEYS):
        return
    if doc["version"] != 1:
        r.fail("infrastructure.json (AU M4): version must be 1")
    srcs = doc["sources"] if isinstance(doc["sources"], list) else []
    if source_ids is not None and set(srcs) - source_ids:
        r.fail(f"infrastructure.json (AU M4): sources missing from sources.json: {sorted(set(srcs) - source_ids)}")
    th = doc["thresholds"]
    for k, unit in (("ports", None), ("airports", "passengers"), ("airports_freight", "t")):
        t = th.get(k) if isinstance(th, dict) else None
        listed = k == "ports" and isinstance(t, dict) and t.get("min") is None and t.get("unit") is None
        if not (isinstance(t, dict) and t.get("text") and t.get("measure")
                and (listed or is_num(t.get("min")) and isinstance(t.get("unit"), str)
                     and (unit is None or t["unit"] == unit))):
            r.fail(f"infrastructure.json (AU M4): thresholds.{k} must be {{min, unit, measure, text}} "
                   "(ports may be listed: min and unit null)")
    if not isinstance(doc["units"], dict):
        r.fail("infrastructure.json (AU M4): units must be an object")
    if not isinstance(doc["rules"], dict) or not all(doc["rules"].get(k) for k in ("ports", "airports", "points")):
        r.fail("infrastructure.json (AU M4): rules needs ports, airports and points texts")
    if not isinstance(doc["hubs"], dict) or set(doc["hubs"]) != {h for h, _ in AU_M4_HUBS}:
        r.fail("infrastructure.json (AU M4): hubs must label exactly L, M, S, N")
    grid = _grid_of(ctx)
    _check_au_m4_links(r, "roads", doc["roads"], len(doc["road_classes"] or []), ctx, grid)
    _check_au_m4_links(r, "rail", doc["rail"], len(doc["rail_tiers"] or []), ctx, grid)
    foot, own = _footprint_city(cities or [])
    pth = th.get("ports") if isinstance(th, dict) else {}
    ath = th.get("airports") if isinstance(th, dict) else {}
    ports = [p for p in doc["ports"] if isinstance(p, dict)] if isinstance(doc["ports"], list) else []
    ranked = any(p.get("rank") is not None for p in ports)
    abbr_of = [s.get("abbr") for s in (ctx or {}).get("states") or []]
    owner = (ctx or {}).get("owner")
    ids = set()
    for i, p in enumerate(ports):
        what = f"infrastructure.json port {p.get('id')}"
        if not need_keys(r, what, p, AU_M4_PORT_KEYS):
            continue
        if not AU_M4_PORT_ID.match(str(p["id"])) or p["id"] in ids:
            r.fail(f"{what}: id must be a unique 'port-<slug>'")
        ids.add(p["id"])
        if p["type"] != "coastal":
            r.fail(f"{what}: type must be 'coastal' in AU")
        if p["rank"] != (i + 1 if ranked else None):
            r.fail(f"{what}: rank {p['rank']!r} must be {i + 1 if ranked else None} (1..N by throughput, or all null)")
        if ranked and (not is_num(p["throughput"])
                       or isinstance(pth, dict) and is_num(pth.get("min")) and p["throughput"] < pth["min"]):
            r.fail(f"{what}: a ranked port's throughput must be a number at or above thresholds.ports.min")
        if is_int(p.get("cell")) and owner and abbr_of and 0 <= p["cell"] < len(owner) and owner[p["cell"]] >= 0 \
                and p["state"] != abbr_of[owner[p["cell"]]]:
            r.fail(f"{what}: state must be the owner of its cell ({abbr_of[owner[p['cell']]]})")
        if isinstance(pth, dict) and p["unit"] != pth.get("unit"):
            r.fail(f"{what}: unit {p['unit']!r} must be thresholds.ports.unit")
        if p["tons"] != (p["throughput"] if p["unit"] == "t" else None):
            r.fail(f"{what}: tons must equal throughput when unit is 't', else null")
        for k in ("imports", "exports", "domestic", "foreign", "teu"):
            if p[k] is not None and not (is_num(p[k]) and p[k] >= 0):
                r.fail(f"{what}: {k} must be null or a number ≥ 0")
        _check_au_m4_year(r, what, p)
        _check_au_m4_site(r, what, p, ctx, foot, own, srcs)
    tp = [p.get("throughput") for p in ports]
    if ranked and all(is_num(v) for v in tp) and tp != sorted(tp, reverse=True):
        r.fail("infrastructure.json (AU M4): ports must be ranked by throughput, descending")
    order = [(str(p.get("state")), str(p.get("name"))) for p in ports]
    if not ranked and order != sorted(order):
        r.fail("infrastructure.json (AU M4): unranked ports must be sorted by state, then name")
    airports = [a for a in doc["airports"] if isinstance(a, dict)] if isinstance(doc["airports"], list) else []
    ids = set()
    for a in airports:
        what = f"infrastructure.json airport {a.get('id')}"
        if not need_keys(r, what, a, AU_M4_AIRPORT_KEYS):
            continue
        if not AU_M4_AIRPORT_ID.match(str(a["id"])) or a["id"] in ids:
            r.fail(f"{what}: id must be a unique IATA code or x-<slug>")
        ids.add(a["id"])
        if set(a) & AU_M4_US_AIRPORT_KEYS:
            r.fail(f"{what}: US keys {sorted(set(a) & AU_M4_US_AIRPORT_KEYS)} are absent in AU")
        fth = th.get("airports_freight") if isinstance(th, dict) else {}
        pax_ok = is_num(a["passengers"]) and isinstance(ath, dict) and a["passengers"] >= (ath.get("min") or 0)
        frt_ok = is_num(a["freight_t"]) and isinstance(fth, dict) and is_num(fth.get("min")) and a["freight_t"] >= fth["min"]
        if not (pax_ok or frt_ok):
            r.fail(f"{what}: needs passengers ≥ thresholds.airports.min or freight_t ≥ thresholds.airports_freight.min")
        if a["hub"] != _hub_class(a["passengers"]):
            r.fail(f"{what}: hub {a['hub']!r} must be the passenger class {_hub_class(a['passengers'])!r}")
        if a["passengers"] is not None and not (is_num(a["passengers"]) and a["passengers"] >= 0):
            r.fail(f"{what}: passengers must be null or a number ≥ 0")
        for k in ("passengers_prev", "passengers_intl", "movements", "freight_t"):
            if a[k] is not None and not (is_num(a[k]) and a[k] >= 0):
                r.fail(f"{what}: {k} must be null or a number ≥ 0")
        _check_au_m4_year(r, what, a)
        _check_au_m4_site(r, what, a, ctx, foot, own, srcs)
    pax = [a.get("passengers") if is_num(a.get("passengers")) else -1 for a in airports]
    if pax != sorted(pax, reverse=True):
        r.fail("infrastructure.json (AU M4): airports must be sorted by passengers, descending")
    if r.count("FAIL") == fails:
        r.ok(f"infrastructure.json (AU M4): {len(ports)} ports, {len(airports)} airports, {len(doc['roads'])} road and "
             f"{len(doc['rail'])} rail links; "
             f"{sum(1 for s in ports + airports if s.get('point_basis') == 'locality')} ≈ locality points; airports by "
             f"class {dict(sorted(Counter(str(a.get('hub')) for a in airports).items()))}")


def check_au_m4_trade(r: Report, doc: dict, ctx: dict | None, cities: list, infra=None, source_ids=None) -> None:
    """AU M4 trade.json: volumes by mode between state, city and port zones, with drawing paths."""
    fails = r.count("FAIL")
    if not need_keys(r, "trade.json (AU M4)", doc, AU_M4_TRADE_KEYS):
        return
    if doc["version"] != 1:
        r.fail("trade.json (AU M4): version must be 1")
    if source_ids is not None and set(doc["sources"] or []) - source_ids:
        r.fail(f"trade.json (AU M4): sources missing from sources.json: {sorted(set(doc['sources']) - source_ids)}")
    if doc["unit"] not in AU_M4_TRADE_UNITS:
        r.fail(f"trade.json (AU M4): unit must be one of {sorted(AU_M4_TRADE_UNITS)}")
    if not isinstance(doc["directed"], bool):
        r.fail("trade.json (AU M4): directed must be true or false")
    if not is_int(doc["year"]) or not AU_M4_YEARS[0] <= doc["year"] <= AU_M4_YEARS[1]:
        r.fail("trade.json (AU M4): year must be a number")
    modes = [m.get("id") for m in doc["modes"] or [] if isinstance(m, dict)]
    if not modes or [m for m in AU_M4_MODES if m in modes] != modes:
        r.fail(f"trade.json (AU M4): modes must be a non-empty subset of {AU_M4_MODES} in that order (got {modes})")
    nat = doc["national"]
    if nat is not None and not (isinstance(nat, dict) and is_num(nat.get("volume"))
                                and isinstance(nat.get("by_mode"), dict) and set(nat["by_mode"]) <= set(modes)):
        r.fail("trade.json (AU M4): national must be null or {volume, by_mode (mode ids), scope}")
    city_ids = {c.get("id") for c in cities or []}
    port_ids = {p.get("id") for p in (infra or {}).get("ports") or [] if isinstance(p, dict)} if infra else None
    airport_ids = {a.get("id") for a in (infra or {}).get("airports") or [] if isinstance(a, dict)} if infra else None
    n = (ctx or {}).get("n")
    zones = {}
    for z in doc["zones"] or []:
        what = f"trade.json zone {z.get('id') if isinstance(z, dict) else z!r}"
        if not need_keys(r, what, z, ["id", "kind", "name", "short", "states", "cities", "anchor"]):
            continue
        if z["id"] in zones:
            r.fail(f"{what}: duplicate id")
        zones[z["id"]] = z
        ok = {"state": z["id"] in AU_ABBRS, "city": z["id"] in city_ids,
              "port": AU_M4_PORT_ID.match(str(z["id"])) and (port_ids is None or z["id"] in port_ids),
              "airport": AU_M4_AIRPORT_ID.match(str(z["id"])) and (airport_ids is None or z["id"] in airport_ids),
              }.get(z["kind"])
        if z["kind"] not in AU_M4_ZONE_KINDS or not ok:
            r.fail(f"{what}: kind {z['kind']!r} and id must match (state abbr, cities.json id, infrastructure.json "
                   "port or airport id)")
        an = z["anchor"]
        if an is not None and not (isinstance(an, dict) and is_int(an.get("cell")) and (n is None or 0 <= an["cell"] < n)
                                   and (an.get("city") is None or an["city"] in city_ids)):
            r.fail(f"{what}: anchor must be null or {{cell on the grid, x, y, city: a cities.json id or null}}")
    grid = _grid_of(ctx)
    owner = (ctx or {}).get("owner")
    routes = [x for x in doc["routes"] or [] if isinstance(x, dict)]
    if len(routes) > AU_M4_MAX_ROUTES:
        r.fail(f"trade.json (AU M4): {len(routes)} routes (at most {AU_M4_MAX_ROUTES})")
    pairs = set()
    for i, rt in enumerate(routes):
        what = f"trade.json route {rt.get('a')}–{rt.get('b')}"
        if not need_keys(r, what, rt, ["a", "b", "rank", "volume", "modes", "top_mode", "dist_km", "path"]):
            continue
        if set(rt) & AU_M4_US_TRADE_KEYS:
            r.fail(f"{what}: US keys {sorted(set(rt) & AU_M4_US_TRADE_KEYS)} are absent in AU")
        a, b = rt["a"], rt["b"]
        if a not in zones or b not in zones or a == b:
            r.fail(f"{what}: a and b must be two different zones")
            continue
        key = (a, b) if doc["directed"] is True else tuple(sorted((a, b)))
        if doc["directed"] is not True and not str(a) < str(b) or key in pairs:
            r.fail(f"{what}: an undirected pair is stored once with a < b")
        pairs.add(key)
        if rt["rank"] != i + 1:
            r.fail(f"{what}: rank {rt['rank']!r} must be {i + 1} (routes in rank order)")
        if not (is_num(rt["volume"]) and rt["volume"] > 0):
            r.fail(f"{what}: volume must be a number > 0")
        sh = rt["modes"] if isinstance(rt["modes"], dict) else {}
        if not sh or not set(sh) <= set(modes) or not all(is_num(v) and 0 <= v <= 1 for v in sh.values()) \
                or abs(sum(sh.values()) - 1) > 0.01:
            r.fail(f"{what}: modes must be shares of mode ids summing to 1")
        elif rt["top_mode"] != max(sh, key=sh.get):
            r.fail(f"{what}: top_mode must be the largest share")
        path = rt["path"]
        ends = (zones[a].get("anchor") or {}).get("cell"), (zones[b].get("anchor") or {}).get("cell")
        if not isinstance(path, list) or len(path) < 2 or not all(is_int(c) and (n is None or 0 <= c < n) for c in path):
            r.fail(f"{what}: path must be at least 2 grid cells")
            continue
        if (path[0], path[-1]) != ends:
            r.fail(f"{what}: path must run from a's anchor cell to b's")
        if rt["top_mode"] == "air":
            if len(path) != 2:
                r.fail(f"{what}: an air route's path is its two anchor cells")
            continue
        if grid is not None and any(q not in grid.neighbours(p) for p, q in zip(path, path[1:])):
            r.fail(f"{what}: path cells must be neighbours")
        if owner and rt["top_mode"] in ("road", "rail") and any(owner[c] < 0 for c in path):
            r.fail(f"{what}: a road or rail path runs over AU land cells only")
        if owner and grid is not None and rt["top_mode"] == "sea":
            near = set(ends)
            ring = set(ends)
            for _ in range(2):
                ring = {q for c in ring if is_int(c) for q in grid.neighbours(c) if q >= 0}
                near |= ring
            if any(owner[c] >= 0 and c not in near for c in path):
                r.fail(f"{what}: a sea path runs over water, with land only within 2 rings of an end")
        if owner and any(owner[c] == -2 for c in path):
            r.fail(f"{what}: path crosses foreign land")
    vols = [x.get("volume") for x in routes]
    if all(is_num(v) for v in vols) and vols != sorted(vols, reverse=True):
        r.fail("trade.json (AU M4): routes must be ranked by volume, descending")
    if r.count("FAIL") == fails:
        r.ok(f"trade.json (AU M4): {len(routes)} routes between {len(zones)} zones, unit {doc['unit']}, "
             f"modes {', '.join(modes)}")


def _forbidden_keys(o, path="") -> list[str]:
    out = []
    if isinstance(o, dict):
        for k, v in o.items():
            if AU_M4_MIL_FORBIDDEN.search(str(k)):
                out.append(f"{path}.{k}")
            out += _forbidden_keys(v, f"{path}.{k}")
    elif isinstance(o, list):
        for v in o:
            out += _forbidden_keys(v, f"{path}[]")
    return out


def check_au_m4_military(r: Report, doc: dict, ctx: dict | None, cities: list, source_ids=None,
                         complete: bool = True) -> None:
    """AU M4 military.json: closed key lists (major bases and branch only), placement, provenance."""
    fails = r.count("FAIL")
    if not need_keys(r, "military.json (AU M4)", doc, AU_M4_MIL_KEYS):
        return
    extra = set(doc) - set(AU_M4_MIL_KEYS)
    if extra:
        r.fail(f"military.json (AU M4): keys not in the AU contract: {sorted(extra)}")
    bad = _forbidden_keys(doc)
    if bad:
        r.fail(f"military.json (AU M4): no capability, unit, personnel or area fields allowed: {_sample(bad)}")
    if doc["version"] != 1:
        r.fail("military.json (AU M4): version must be 1")
    srcs = doc["sources"] if isinstance(doc["sources"], list) else []
    if source_ids is not None and set(srcs) - source_ids:
        r.fail(f"military.json (AU M4): sources missing from sources.json: {sorted(set(srcs) - source_ids)}")
    comps = [(c.get("id"), c.get("name")) for c in doc["components"] or [] if isinstance(c, dict)]
    if comps != AU_M4_COMPONENTS:
        r.fail(f"military.json (AU M4): components must be exactly {AU_M4_COMPONENTS}")
    foot, own = _footprint_city(cities or [])
    items = [it for it in doc["installations"] or [] if isinstance(it, dict)]
    ids = set()
    for it in items:
        what = f"military.json base {it.get('id')}"
        if not need_keys(r, what, it, AU_M4_MIL_ITEM_KEYS):
            continue
        if set(it) - set(AU_M4_MIL_ITEM_KEYS):
            r.fail(f"{what}: keys not in the AU contract: {sorted(set(it) - set(AU_M4_MIL_ITEM_KEYS))}")
        if not AU_M4_SLUG.match(str(it["id"])) or it["id"] in ids:
            r.fail(f"{what}: id must be a unique slug")
        ids.add(it["id"])
        if it["component"] not in dict(AU_M4_COMPONENTS):
            r.fail(f"{what}: component must be army|navy|air_force|joint")
        if it["joint"] is not (it["component"] == "joint"):
            r.fail(f"{what}: joint must be true exactly for component 'joint'")
        if (it["tier"], it["status"]) != ("major", "act"):
            r.fail(f"{what}: tier must be 'major' and status 'act' in AU")
        if not (isinstance(it["locality"], str) and it["locality"].strip() and not it["locality"].endswith(")")):
            r.fail(f"{what}: locality must be the locality name, without its state suffix")
        if it["ref"] is not None and not str(it["ref"]).startswith("https://"):
            r.fail(f"{what}: ref must be null or an https URL")
        _check_au_m4_site(r, what, it, ctx, foot, own, srcs)
    comp_order = [c for c, _ in AU_M4_COMPONENTS]
    order = [(comp_order.index(it["component"]) if it.get("component") in comp_order else 9, str(it.get("name")))
             for it in items]
    if order != sorted(order):
        r.fail("military.json (AU M4): bases must be sorted by component (army, navy, air_force, joint), then name")
    lo, hi = AU_M4_BASES_RANGE
    if complete and not lo <= len(items) <= hi:
        r.warn(f"military.json (AU M4): {len(items)} bases (expected {lo}–{hi})")
    if r.count("FAIL") == fails:
        by = Counter(it.get("component") for it in items)
        r.ok(f"military.json (AU M4): {len(items)} bases ({', '.join(f'{k} {v}' for k, v in by.items())}), "
             f"{sum(1 for it in items if it.get('point_basis') == 'locality')} ≈ locality points, no capability fields")


def _used_for(s) -> list[str]:
    u = (s or {}).get("used_for")
    return [str(x) for x in u] if isinstance(u, list) else [str(u or "")]


def check_au_m4_sources(r: Report, sources, docs: dict) -> None:
    """Every source an M4 file cites exists and has a used_for line starting with its area ("Commerce:" /
    "Military:"); trade.json's must name routes or trade.json (the map loads trade.json on that line)."""
    if not isinstance(sources, list):
        return
    by_id = {s.get("id"): s for s in sources if isinstance(s, dict)}
    bad = []
    for name, area in (("infrastructure.json", "Commerce:"), ("trade.json", "Commerce:"), ("military.json", "Military:")):
        doc = docs.get(name)
        for sid in (doc.get("sources") or []) if isinstance(doc, dict) else []:
            # abs_sal_points places both airports and bases: one area line is enough for a shared source
            if sid not in by_id or not any(u.startswith(("Commerce:", "Military:")) for u in _used_for(by_id[sid])):
                bad.append(f"{name}: {sid}")
        if isinstance(doc, dict) and not any(u.startswith(area) for sid in doc.get("sources") or []
                                             for u in _used_for(by_id.get(sid))):
            bad.append(f"{name}: no source with a used_for line starting {area!r}")
    tr = docs.get("trade.json")
    if isinstance(tr, dict) and not any(u.startswith("Commerce:") and re.search(r"route|trade\.json", u, re.I)
                                        for sid in tr.get("sources") or [] for u in _used_for(by_id.get(sid))):
        bad.append("trade.json: no source whose used_for starts 'Commerce:' and names routes or trade.json")
    if bad:
        r.fail(f"sources.json (AU M4): used_for lines missing: {_sample(bad)}")


AU_M4_CENSUS_KEYS = ["year", "source", "median_age", "veterans", "bachelors", "faith", "health", "transit"]
AU_M4_CENSUS_LENS = {"median_age": ("age", 0.5), "veterans": ("veterans", 0.001), "bachelors": ("bachelors", 0.001),
                     "faith": ("faith", 0.1), "health": ("health", 0.001), "transit": ("commute", 0.001)}


def _check_census(r: Report, what: str, c) -> bool:
    if not need_keys(r, f"{what} census", c, AU_M4_CENSUS_KEYS):
        return False
    ok = c["year"] == 2021 and c["source"] == "abs_census_gcp_2021"
    for k in AU_M4_CENSUS_KEYS[2:]:
        v = c[k]
        hi = 120 if k == "median_age" else 100 if k == "faith" else 1
        if v is not None and not (is_num(v) and 0 <= v <= hi):
            ok = False
    if not ok:
        r.fail(f"{what} census: year 2021, source abs_census_gcp_2021, values null or in range")
    return ok


def check_au_m4_blocks(r: Report, docs: dict) -> None:
    """The AU M4 census, gdp_volume and disasters blocks on cities, states and the nation (active once present)."""
    cities = [c for c in docs.get("cities.json") or [] if isinstance(c, dict)]
    states = [s for s in docs.get("states.json") or [] if isinstance(s, dict)]
    nat_doc = docs.get("nation.json") if isinstance(docs.get("nation.json"), dict) else {}
    nat = nat_doc.get("nation") if isinstance(nat_doc.get("nation"), dict) else {}
    fails = r.count("FAIL")
    rows = [(f"cities.json {c.get('id')}", c) for c in cities] + [(f"states.json {s.get('abbr')}", s) for s in states]
    rows.append(("nation.json nation", nat))
    if any("census" in o for _, o in rows):
        for what, o in rows:
            if "census" not in o:
                r.fail(f"{what}: census block missing (every city, state and the nation has one)")
            else:
                _check_census(r, what, o["census"])
        lenses = {l.get("id"): l for l in (docs.get("lenses.json") or {}).get("lenses") or [] if isinstance(l, dict)}
        nc = nat.get("census") or {}
        for k, (lid, tol) in AU_M4_CENSUS_LENS.items():
            lv = ((lenses.get(lid) or {}).get("national") or {}).get("value")
            if is_num(lv) and is_num(nc.get(k)) and abs(lv - nc[k]) > tol:
                r.fail(f"nation.json census.{k} {nc[k]} differs from the {lid} lens national value {lv}")
        cz = (docs.get("citizens.json") or {}).get("cities") or {}
        for c in cities:
            bp = ((cz.get(c.get("id")) or {}).get("education") or {}).get("bachelors_plus")
            v = (c.get("census") or {}).get("bachelors")
            if is_num(bp) and is_num(v) and abs(bp - v) > 0.001:
                r.fail(f"cities.json {c.get('id')}: census.bachelors {v} ≠ citizens bachelors_plus {bp}")
    srows = [(f"states.json {s.get('abbr')}", s) for s in states] + [("nation.json nation", nat)]
    if any("gdp_volume" in o for _, o in srows):
        for what, o in srows:
            g = o.get("gdp_volume")
            if not need_keys(r, f"{what} gdp_volume", g, ["measure", "unit", "source", "series"]):
                continue
            ser = g["series"]
            years = [int(y) for y in ser] if isinstance(ser, dict) and all(str(y).isdigit() for y in ser) else []
            if (g["source"] != "abs_state_accounts" or not years or years != sorted(years)
                    or (is_int(o.get("gdp_year")) and years[-1] != o["gdp_year"])
                    or not all(is_num(v) and v > 0 for v in ser.values())):
                r.fail(f"{what} gdp_volume: source abs_state_accounts, ascending years ending at gdp_year, values > 0")
    if any("disasters" in o for _, o in srows):
        totals = {}
        for what, o in srows:
            d = o.get("disasters")
            if not need_keys(r, f"{what} disasters", d, ["source", "since", "total", "by_year", "by_hazard"]):
                continue
            ok = (d["source"] == "nema_drfa_activations" and is_int(d["total"])
                  and isinstance(d["by_year"], dict) and isinstance(d["by_hazard"], dict)
                  and sum(d["by_year"].values()) == d["total"] == sum(d["by_hazard"].values()))
            if not ok:
                r.fail(f"{what} disasters: total = Σ by_year = Σ by_hazard (source nema_drfa_activations)")
            totals[what] = d.get("total") if is_int(d.get("total")) else 0
        st = [v for k, v in totals.items() if k.startswith("states")]
        n = totals.get("nation.json nation")
        if n is not None and st and not max(st) <= n <= sum(st):
            r.fail(f"nation.json disasters total {n} must lie between the largest state and the sum of states")
    if r.count("FAIL") == fails and any(k in o for _, o in rows for k in ("census", "gdp_volume", "disasters")):
        nc = nat.get("census") or {}
        r.ok("AU M4 blocks: census on every row (Australia: " + ", ".join(f"{k} {nc.get(k)}" for k in AU_M4_CENSUS_KEYS[2:])
             + f"); gdp_volume and disasters on {len(states)} states and the nation")


def check_au_m4(r: Report, docs: dict, ctx: dict | None, complete: bool = True) -> None:
    """Run the AU M4 checks on whichever M4 files exist (inactive before the M4 data does, as for M2 and M3)."""
    cities = [c for c in docs.get("cities.json") or [] if isinstance(c, dict)]
    srcs = docs.get("sources.json")
    source_ids = {s.get("id") for s in srcs if isinstance(s, dict)} if isinstance(srcs, list) else None
    infra = docs.get("infrastructure.json") if isinstance(docs.get("infrastructure.json"), dict) else None
    if infra:
        check_au_m4_infrastructure(r, infra, ctx, cities, source_ids)
    if isinstance(docs.get("trade.json"), dict):
        check_au_m4_trade(r, docs["trade.json"], ctx, cities, infra, source_ids)
    if isinstance(docs.get("military.json"), dict):
        check_au_m4_military(r, docs["military.json"], ctx, cities, source_ids, complete=complete)
    if any(isinstance(docs.get(n), dict) for n in AU_M4_FILES):
        check_au_m4_sources(r, srcs, docs)
    check_au_m4_blocks(r, docs)


# ---------------------------------------------------------------- date text (STYLE_AU §5.4, region au)

DATE_TEXT_SKIP = {"retrieved", "url", "file", "sha256", "homepage", "period", "id", "geoid"}  # machine fields


def check_date_text(r: Report, docs: dict) -> None:
    """Human-readable strings must write financial years with an en dash ("2023–24") and months as "Oct 2026": FAIL
    on a YYYY-YY financial year or a YYYY-MM month written with a hyphen. Machine fields (ISO dates in `retrieved`,
    `period`, URLs, file names, ids) are skipped."""
    from .core.text import is_bad_date_text

    bad: dict[str, list[str]] = {}

    def walk(o, path, name):
        if isinstance(o, dict):
            for k, v in o.items():
                if k not in DATE_TEXT_SKIP:
                    walk(v, f"{path}.{k}", name)
        elif isinstance(o, list):
            for v in o:
                walk(v, f"{path}[]", name)
        elif isinstance(o, str):
            hit = is_bad_date_text(o)
            if hit:
                bad.setdefault(name, []).append(f"{path or '.'} {hit!r}")

    for name, doc in docs.items():
        if doc is not None:
            walk(doc, "", name)
    # ISO dates (2017-09-08) in the lenses' human-readable text: "8 Sep 2017"
    from .core.text import ISO_DATE
    lens_doc = docs.get("lenses.json")
    if isinstance(lens_doc, dict):
        texts = [(".method", lens_doc.get("method")), (".residents.rule", (lens_doc.get("residents") or {}).get("rule"))]
        for l in lens_doc.get("lenses") or []:
            for k in ("description", "note", "unit", "name"):
                texts.append((f".lenses[{l.get('id')}].{k}", l.get(k)))
            for c in l.get("categories") or []:
                texts.append((f".lenses[{l.get('id')}].categories.description", c.get("description")))
        for path, t in texts:
            m = ISO_DATE.search(t) if isinstance(t, str) else None
            if m:
                bad.setdefault("lenses.json", []).append(f"{path} {m.group(0)!r} (write '8 Sep 2017')")
    for name, hits in bad.items():
        r.fail(f"{name}: date text must read '2023–24' (en dash) and 'Oct 2026', found {len(hits)}: "
               f"{_sample(sorted(set(hits)))}")
    if not bad:
        r.ok(f"date text: financial years with an en dash and months as 'Oct 2026' in {len(docs)} files")


def check_counties(r: Report, doc, ctx: dict | None, city_ids: set | None) -> None:
    if not need_keys(r, "counties.json", doc, ["vintage", "fields", "columns", "rows"]):
        return
    fails_before = r.count("FAIL")
    fields, cols, rows = doc["fields"], doc["columns"], doc["rows"]
    fkeys = ["key", "label", "format", "unit", "higher_is", "source", "description"]
    if not (isinstance(fields, list) and all(isinstance(f, dict) and set(fkeys) <= f.keys() for f in fields)):
        r.fail(f"counties.json fields: each needs {', '.join(fkeys)}")
        return
    if [f["key"] for f in fields] != cols:
        r.fail("counties.json: fields[].key must equal columns, in order")
        return
    bad = [f["key"] for f in fields if f["format"] not in COUNTY_FORMATS or f["higher_is"] not in HIGHER_IS]
    if bad:
        r.fail(f"counties.json fields: bad format/higher_is for {_sample(bad)} (formats {sorted(COUNTY_FORMATS)})")
    missing = [k for k in ["geoid", "name", "state", "population", "land_km2", "density", "cbsa"] if k not in cols]
    if missing:
        r.fail(f"counties.json: missing columns {missing}")
        return
    if not isinstance(rows, list) or any(not isinstance(row, list) or len(row) != len(cols) for row in rows):
        r.fail(f"counties.json: rows must be lists of {len(cols)} values")
        return
    fmt = {f["key"]: f["format"] for f in fields}
    au = bool(ctx and ctx.get("region") == "au")
    geoid_re = r"\d{9}" if au else r"\d{5}"
    errs = Counter()
    for row in rows:
        rec = dict(zip(cols, row))
        for k, v in rec.items():
            if v is None:
                continue
            if fmt[k] == "text":
                if not isinstance(v, str):
                    errs[f"{k} not text"] += 1
            elif not is_num(v) or (fmt[k] == "pct" and not 0 <= v <= 1) or (k in ("population", "land_km2", "density") and v < 0):
                errs[f"{k} out of range"] += 1
        if not (isinstance(rec["geoid"], str) and re.fullmatch(geoid_re, rec["geoid"])):
            errs[f"geoid not {'9-digit SA2' if au else '5 digits'}"] += 1
        if city_ids is not None and rec["cbsa"] is not None and rec["cbsa"] not in city_ids:
            errs["cbsa not a cities.json id"] += 1
    if errs:
        r.fail(f"counties.json: {dict(errs)}")
    if ctx and ctx["counties"]:
        want = [c.get("geoid") for c in ctx["counties"] if isinstance(c, dict)]
        if [row[cols.index("geoid")] for row in rows] != want:
            r.fail("counties.json: rows must be world.json counties, in the same order")
    if r.count("FAIL") == fails_before:
        r.ok(f"counties.json: {len(rows)} counties × {len(cols)} columns ({doc['vintage']})")


def check_sources(r: Report, doc) -> set | None:
    if not isinstance(doc, list):
        r.fail("sources.json: expected a list")
        return None
    fails_before = r.count("FAIL")
    keys = ["id", "title", "publisher", "homepage", "license", "description", "used_for", "vintage", "files"]
    ids = set()
    for s in doc:
        what = f"sources.json {s.get('id') if isinstance(s, dict) else s!r}"
        if not need_keys(r, what, s, keys):
            continue
        if s["id"] in ids:
            r.fail(f"{what}: duplicate id")
        ids.add(s["id"])
        bad = [f for f in s["files"] if not isinstance(f, dict) or not {"file", "url", "retrieved", "sha256", "bytes"} <= f.keys()]
        if bad:
            r.fail(f"{what}: {len(bad)} file entries lack file/url/retrieved/sha256/bytes")
        if not s["files"] and not str(s.get("publisher", "")).startswith("auciv"):  # a curated list has no file
            r.warn(f"{what}: no files cited (not fetched yet?)")
    if r.count("FAIL") == fails_before:
        r.ok(f"sources.json: {len(doc)} sources, {sum(len(s['files']) for s in doc if isinstance(s, dict))} files")
    return ids


# ---------------------------------------------------------------- data quality


def _interim(interim_dir: Path, name: str):
    p = interim_dir / f"{name}.json"
    return json.loads(p.read_text()) if p.exists() else None


def county_population(acs5: dict, geoids) -> dict[str, float]:
    """ACS county population (B01003_001) for the given geoids, where known."""
    geos = acs5.get("data", {}).get("geos", {})
    out = {}
    for g in geoids:
        pop = geos.get("0500000US" + g, {}).get("B01003_001")
        if is_num(pop):
            out[g] = pop
    return out


def quality_density(r: Report, ctx: dict, lenses: dict, samples, county_pop: dict[str, float]) -> float | None:
    """Σ density × land area over US cells vs the ACS total of the map's counties. Returns the ratio."""
    dens = next((l for l in lenses.get("lenses", []) if isinstance(l, dict) and l.get("id") == "density"), None)
    if not dens or not isinstance(dens.get("values"), list) or len(dens["values"]) != ctx["n"] or not ctx["owner"]:
        r.note("density conservation: no usable density lens")
        return None
    if not county_pop:
        r.note("density conservation: no ACS county populations (acs_5yr interim missing)")
        return None
    hex_area = 1.5 * math.sqrt(3) * ctx["grid"]["radius"] ** 2
    total = 0.0
    for i, v in enumerate(dens["values"]):
        if v is None or ctx["owner"][i] < 0:
            continue
        s = samples[i] if samples and i < len(samples) else None
        land = sum(1 for k in s if k >= 0) / len(s) if s else 1.0
        total += v * hex_area * land
    acs_total = sum(county_pop.values())
    ratio = total / acs_total
    msg = (f"density conservation: Σ density × land area = {total / 1e6:.1f}M vs ACS county total {acs_total / 1e6:.1f}M "
           f"({ratio:.2%}; tolerance ±{CONSERVATION_TOLERANCE:.1%}; land share {'from _world samples' if samples else 'assumed 1'})")
    (r.ok if abs(ratio - 1) <= CONSERVATION_TOLERANCE else r.warn)(msg)
    return ratio


def quality_cities(r: Report, ctx: dict, cities: list) -> None:
    owner = ctx["owner"]
    if owner:
        wet = [(c["name"], c.get("population")) for c in cities if is_int(c.get("cell")) and 0 <= c["cell"] < ctx["n"] and owner[c["cell"]] < 0]
        (r.warn if wet else r.ok)(f"cities on non-land cells: {len(wet)}" + (f" ({_sample([n for n, _ in wet], 8)})" if wet else ""))
    by_cell = defaultdict(list)
    for c in cities:
        by_cell[c.get("cell")].append(c.get("name"))
    shared = {cell: names for cell, names in by_cell.items() if len(names) > 1}
    (r.warn if shared else r.ok)(
        f"cells holding more than one city: {len(shared)}" + (f" ({_sample(['+'.join(v) for v in shared.values()], 6)})" if shared else ""))


def quality_null_yields(r: Report, name: str, rows: list, published: dict | None = None) -> None:
    """Null and zero yields. A zero is a WARN (a stand-in for unknown?) unless `published`
    ({row id: {yield key: value}}, recomputed from the ACS interim) shows the source said 0 too."""
    nulls, zeros, confirmed = Counter(), Counter(), Counter()
    for row in rows:
        src = (published or {}).get(row.get("id")) or {}
        for k, v in (row.get("yields") or {}).items():
            if v is None:
                nulls[k] += 1
            elif v == 0:
                (confirmed if src.get(k) == 0 else zeros)[k] += 1
    r.note(f"{name} null yields: {dict(nulls) or 'none'}")
    if confirmed:
        r.note(f"{name} yields of 0 published as 0 by the ACS (small samples): {dict(confirmed)}")
    if zeros:
        r.warn(f"{name} yields exactly 0 (a stand-in for unknown?): {dict(zeros)}")


def published_city_yields(acs1: dict | None) -> dict:
    """{CBSA code: worker yields} recomputed from the acs_1yr interim, to tell real zeros from bugs."""
    if not acs1:
        return {}
    from .build.yields import economy

    return {code: economy(rec)["yields"] for code, rec in (acs1.get("data", {}).get("cbsa") or {}).items()}


def quality_growth(r: Report, name: str, rows: list) -> None:
    """How many rows have a growth rate (see pipeline/build/growth.py for when a city has none)."""
    have = [row["growth"] for row in rows if is_num(row.get("growth"))]
    if not rows:
        return
    years = next((row.get("growth_years") for row in rows if row.get("growth_years")), None)
    span = f" {years[0]}→{years[1]}" if isinstance(years, list) and len(years) == 2 else ""
    rng = f", range {min(have):+.1%} … {max(have):+.1%}" if have else ""
    r.note(f"{name} growth{span}: {len(have)} of {len(rows)} have a rate{rng}")


def quality_rivers(r: Report, ctx: dict) -> None:
    W, H = ctx["width"], ctx["height"]
    if not (is_num(W) and is_num(H)):
        return
    outside_all, stray = [], 0
    for rv in ctx["rivers"]:
        pts = rv.get("pts") if isinstance(rv, dict) else None
        if not isinstance(pts, list):
            continue
        inside = [0 <= pts[j] <= W and 0 <= pts[j + 1] <= H for j in range(0, len(pts) - 1, 2)]
        if not any(inside):
            outside_all.append(rv.get("name"))
        stray += inside.count(False)
    if outside_all:
        r.warn(f"rivers entirely outside the map: {len(outside_all)} ({_sample(outside_all)})")
    elif stray:
        r.warn(f"rivers: {stray} vertices outside the map (contract says clipped)")
    else:
        r.ok(f"rivers: all {len(ctx['rivers'])} inside the map")


def quality_counties(r: Report, ctx: dict, world_interim: dict | None, county_pop: dict[str, float], gaz: dict | None,
                     ratio: float | None = None) -> None:
    """Counties with ACS population that no hex sample hits, and whether their centre lands on a US cell.

    A group of such counties is a WARN unless the density lens conserves population to
    within the smaller of the tolerance and half that group's share. Dropping the group
    would move the ratio by its whole share, so only then is the ratio evidence that
    (at least most of) them are placed.
    """
    if not world_interim or "county_samples" not in world_interim:
        r.note("county coverage: _world interim missing")
        return
    geoids = world_interim.get("counties") or [c.get("geoid") for c in ctx["counties"]]
    hit = {k for s in world_interim["county_samples"] for k in s if k >= 0}
    hit |= {k for k in (world_interim.get("county") or []) if is_int(k) and k >= 0}
    unsampled = [(geoids[k], county_pop[geoids[k]]) for k in range(len(geoids)) if k not in hit and geoids[k] in county_pop]
    if not unsampled:
        r.ok("county coverage: every county with ACS population is hit by a hex sample")
        return
    total_pop = sum(county_pop.values())

    def consistent(pop: float) -> bool:
        return ratio is not None and abs(ratio - 1) < min(CONSERVATION_TOLERANCE, pop / total_pop / 2)

    un_pop = sum(p for _, p in unsampled)
    (r.note if consistent(un_pop) else r.warn)(
        f"county coverage: {len(unsampled)} counties ({un_pop / 1e6:.2f}M people, {un_pop / total_pop:.2%}) are hit by no sample; "
        + ("the density ratio is consistent with them being placed by their centre" if consistent(un_pop)
           else "the density ratio cannot confirm they are placed (builders must place them by their centre)"))
    if not (gaz and ctx["owner"] and "projection" in world_interim):
        return
    try:
        from .core.geo import MapProjection
        from .core.hexgrid import HexGrid

        proj, grid = MapProjection(**world_interim["projection"]), HexGrid(**ctx["grid"])
    except Exception as exc:  # geo.py is shared code; don't let it take the report down
        r.note(f"county coverage: cannot project centres ({exc})")
        return
    off = []
    for geoid, pop in unsampled:
        g = gaz.get("counties", {}).get(geoid)
        if not g:
            off.append((geoid, pop, "no gazetteer point"))
            continue
        cell = grid.cell_at(*proj(g["lon"], g["lat"]))
        if cell < 0 or ctx["owner"][cell] < 0:
            off.append((geoid, pop, g.get("name")))
    if off:
        off_pop = sum(p for _, p, _ in off)
        placed = consistent(off_pop)
        names = _sample([f"{n} {g}" for g, _, n in sorted(off, key=lambda t: -t[1])])
        (r.note if placed else r.warn)(
            f"county coverage: {len(off)} unsampled counties ({off_pop:,.0f} people) have their centre off US land: {names}; "
            + ("the density ratio is consistent with them being snapped onto land" if placed else "unless a builder snaps them they are dropped"))
    else:
        r.ok("county coverage: every unsampled county's centre is on a US land cell")


def quality_au_hex_names(r: Report, w: dict, nation, interim_dir: Path) -> None:
    """AU M2: every labelled hex (world.json `county`) names an SA2 of the state giving that hex the most residents.
    Recomputes the SA2 weights from the abs_sa2_2021 and abs_erp_regional interims (a NOTE when they are missing)."""
    if not w.get("counties"):
        return
    sa2_doc, erp_doc = _interim(interim_dir, "abs_sa2_2021"), _interim(interim_dir, "abs_erp_regional")
    if not sa2_doc or not erp_doc:
        r.note("hex SA2 names: abs_sa2_2021 / abs_erp_regional interims missing, not checked")
        return
    from .build.au_sa2 import main_state, place_sa2, sa2_people, spread_weights, state_fips_of, world_frame

    grid, proj, owner, fips = world_frame(w)
    placed = place_sa2(grid, proj, owner, fips, sa2_doc["data"]["sa2"], w.get("width"), w.get("height"))
    codes = [s["code"] for s in placed["sa2"]]
    if codes != [c.get("geoid") for c in w["counties"]]:
        r.fail("hex SA2 names: world.json counties differ from the SA2 placement (rebuild world)")
        return
    year = (nation or {}).get("year") if isinstance(nation, dict) else None
    parts = spread_weights(placed["samples"], placed["home"], sa2_people(codes, erp_doc["data"], year))
    sa2_fips = [state_fips_of(s) for s in placed["sa2"]]
    bad = []
    for i, ps in enumerate(parts):
        if owner[i] < 0:
            continue
        main = main_state(ps, sa2_fips, fips[owner[i]])
        k = w["county"][i]
        if main is not None and (k < 0 or sa2_fips[k] != main):
            bad.append(f"{i} {w['counties'][k]['name'] if k >= 0 else '-'}")
    if bad:
        r.fail(f"hex SA2 names: {len(bad)} hexes are not named by an SA2 of the state with most of their residents: "
               f"{_sample(bad)}")
    else:
        r.ok("hex SA2 names: every populated hex is named by an SA2 of the state holding most of its residents")


def quality_au_world(r: Report, ctx: dict, w: dict) -> None:
    """Australia: every state owns hexes, no county leftovers, a land-cover summary and the relief mix."""
    owner = ctx["owner"]
    if not owner:
        return
    n_states = len(ctx["states"])
    per_state = Counter(o for o in owner if o >= 0)
    empty = [ctx["states"][s].get("abbr") for s in range(n_states) if not per_state[s]]
    (r.fail if empty else r.ok)(f"AU states with hexes: {n_states - len(empty)} of {n_states}" + (f" (none: {empty})" if empty else ""))
    counties = w.get("counties") or []
    county = w.get("county") or []
    if not counties:
        if any(c != -1 for c in county):
            r.fail("world.json: AU county must be -1 everywhere while counties is [] (before M2)")
    else:  # AU M2: SA2s in ascending code order; county = the SA2 at a land cell's centre, -1 elsewhere
        codes = [c.get("geoid") for c in counties if isinstance(c, dict)]
        if codes != sorted(codes) or any(not (isinstance(g, str) and AU_SA2.match(g)) or AU_PSEUDO_SA2.match(g)
                                         for g in codes):
            r.fail("world.json: AU counties must be mapped 9-digit SA2 codes in ascending order")
        off = sum(1 for i, c in enumerate(county) if c >= 0 and owner[i] < 0)
        if off:
            r.fail(f"world.json: {off} non-land cells have an SA2 (county must be -1 there)")
        land = sum(1 for o in owner if o >= 0)
        r.ok(f"world.json: {len(codes)} SA2s; {sum(1 for c in county if c >= 0)} of {land} land cells have one "
             "at the centre")
    home = [i for i, o in enumerate(owner) if o >= 0]
    cover = w.get("cover") or []
    if len(cover) == ctx["n"] and home:
        keys = REGION_KEYS["au"][0]
        mix = Counter(cover[i] for i in home)
        r.note("AU cover mix: " + ", ".join(f"{keys[k]} {v}" for k, v in sorted(mix.items())))
        if mix[0] > 0.02 * len(home):
            r.warn(f"AU cover: {mix[0]} of {len(home)} Australian hexes have no land-cover samples")
        if mix[11]:
            r.fail(f"AU cover: {mix[11]} hexes use the reserved ice id")
    relief = w.get("relief") or []
    if len(relief) == ctx["n"] and home:
        mix = Counter(relief[i] for i in home)
        r.note(f"AU relief mix: flat {mix[0]}, hills {mix[1]}, mountains {mix[2]}, peaks {mix[3]}")


def quality_lens_nulls(r: Report, ctx: dict, lenses: dict) -> None:
    if not ctx["owner"]:
        return
    us = [i for i, o in enumerate(ctx["owner"]) if o >= 0]
    where = "AU land cells" if ctx.get("region") == "au" else "US cells"
    for lens in lenses.get("lenses", []):
        vals = lens.get("values") if isinstance(lens, dict) else None
        if not isinstance(vals, list) or len(vals) != ctx["n"] or not us:
            continue
        share = sum(1 for i in us if vals[i] is None) / len(us)
        (r.warn if share > LENS_NULL_WARN else r.ok)(f"lens {lens.get('id')}: {share:.1%} of {len(us)} {where} are null (warn above {LENS_NULL_WARN:.0%})")


# ---------------------------------------------------------------- entry point


def _load(r: Report, web_dir: Path, name: str, required: bool):
    p = web_dir / name
    if not p.exists():
        (r.fail if required else r.note)(f"{name}: missing" + ("" if required else " (optional, skipped)"))
        return None
    try:
        return json.loads(p.read_text())
    except ValueError as exc:
        r.fail(f"{name}: invalid JSON ({exc})")
        return None


LEVELS = ("PASS", "NOTE", "WARN", "FAIL")


def builder_checks() -> list[tuple[str, object]]:
    """(builder module name, check function) for every pipeline/build module that defines check(web_dir).

    Helpers without build() count too, so a module can check a file another builder writes.
    """
    import importlib
    import pkgutil

    from . import build as build_pkg

    out = []
    for m in sorted(pkgutil.iter_modules(build_pkg.__path__), key=lambda m: m.name):
        mod = importlib.import_module(f"{build_pkg.__name__}.{m.name}")
        fn = getattr(mod, "check", None)
        if callable(fn):
            out.append((m.name, fn))
    return out


def builder_in_region(name: str, region: str | None) -> bool:
    """False only for a pipeline/build module whose REGIONS leaves out `region` (a US-only builder in an AU
    build); unknown names, helpers and region None count as in the region."""
    if region is None:
        return True
    import importlib

    from .build import runs_in

    try:
        mod = importlib.import_module(f"{__package__}.build.{name}")
    except ImportError:
        return True
    return runs_in(mod, region)


def run_builder_checks(r: Report, web_dir: Path, checks=None, region: str | None = None) -> None:
    """Run each builder's check(web_dir) and add its lines to the report (prefixed with the builder name).

    region: the world.json region. A builder that does not run in it (REGIONS) still has its check run, so a stale
    file it wrote is still checked; but when that check only has NOTEs (its file or inputs are missing, as expected),
    they collapse into one NOTE saying the builder is not part of this region's build, instead of naming its inputs."""
    checks = builder_checks() if checks is None else checks
    if not checks:
        return
    r.section("builder checks")
    for name, fn in checks:
        try:
            lines = fn(web_dir) or []
        except Exception as exc:  # a broken check must not hide the rest of the report
            r.fail(f"{name}: check() raised {type(exc).__name__}: {exc}")
            continue
        if not builder_in_region(name, region) and all(
                isinstance(it, (tuple, list)) and len(it) == 2 and str(it[0]).upper() == "NOTE" for it in lines):
            r.note(f"{name}: not part of the {region.upper()} build yet "
                   f"({len(lines)} note(s) on its missing inputs or output skipped)")
            continue
        for item in lines:
            try:
                level, msg = item
            except (TypeError, ValueError):
                r.fail(f"{name}: check() returned {item!r}, expected (level, message)")
                continue
            level = str(level).upper()
            if level not in LEVELS:
                r.fail(f"{name}: unknown level {level!r} for: {msg}")
                continue
            r._add(level, f"{name}: {msg}")


def run(web_dir: Path = WEB_DATA, interim_dir: Path = INTERIM, quiet: bool = False, builder_checks_=None) -> Report:
    """Run every check and return the report.

    builder_checks_: None = discover the builder check() functions (part 3); a list of (name, fn) to run those
    instead; [] to skip part 3.
    """
    r = Report(quiet)
    r.section("contracts (docs/DATA_CONTRACTS.md v2)")
    docs = {name: _load(r, web_dir, name, True) for name in REQUIRED}
    docs.update({name: _load(r, web_dir, name, False) for name in OPTIONAL})
    ctx = check_world(r, docs["world.json"]) if docs["world.json"] is not None else None
    source_ids = check_sources(r, docs["sources.json"]) if docs["sources.json"] is not None else None
    yield_keys = check_nation(r, docs["nation.json"]) if docs["nation.json"] is not None else YIELD_KEYS
    city_ids = None
    if docs["cities.json"] is not None:
        check_cities(r, docs["cities.json"], ctx, yield_keys)
        if isinstance(docs["cities.json"], list):
            city_ids = {c.get("id") for c in docs["cities.json"] if isinstance(c, dict)}
    if docs["states.json"] is not None:
        check_states(r, docs["states.json"], ctx, yield_keys)
    if docs["lenses.json"] is not None:
        check_lenses(r, docs["lenses.json"], ctx, source_ids)
    if docs["resources.json"] is not None:
        check_resources(r, docs["resources.json"], ctx, source_ids, city_ids)
    if docs["counties.json"] is not None:
        check_counties(r, docs["counties.json"], ctx, city_ids)
    check_growth(r, docs)
    if ctx and ctx["region"] == "au" and docs.get("cities.json"):
        check_au_m1(r, docs)
    if ctx and ctx["region"] == "au" and isinstance(docs.get("lenses.json"), dict) and docs["lenses.json"].get("lenses"):
        check_au_m2_lenses(r, docs["lenses.json"], ctx, size=_size(web_dir / "lenses.json"))
    if ctx and ctx["region"] == "au" and isinstance(docs.get("counties.json"), dict):
        check_au_m2_counties(r, docs["counties.json"], ctx, docs.get("cities.json"),
                             lenses=docs.get("lenses.json"), size=_size(web_dir / "counties.json"))

    if ctx and ctx["region"] == "au":
        m3 = {n: _load(r, web_dir, n, False) for n in AU_M3_FILES}
        check_au_m3(r, dict(docs, **m3), ctx, {n: _size(web_dir / n) for n in AU_M3_FILES})
        m4 = {n: _load(r, web_dir, n, False) for n in AU_M4_FILES}
        cz = _load(r, web_dir, "citizens.json", False) if (web_dir / "citizens.json").exists() else None
        check_au_m4(r, dict(docs, **m4, **{"citizens.json": cz}), ctx)
        extra = {p.name: _load(r, web_dir, p.name, False) for p in sorted(web_dir.glob("*.json"))
                 if p.name not in docs and p.name not in m3 and p.name not in m4}
        check_date_text(r, {**docs, **m3, **m4, **extra})

    r.section("data quality")
    if ctx is None:
        r.note("world.json unusable; skipping the data-quality report")
        run_builder_checks(r, web_dir, builder_checks_)
        return r
    wi = _interim(interim_dir, "_world")
    world_interim = wi.get("data") if wi else None
    acs5 = _interim(interim_dir, "acs_5yr")
    gaz = _interim(interim_dir, "census_gazetteer")
    geoids = [c.get("geoid") for c in ctx["counties"] if isinstance(c, dict)]
    geoids = [g for g in geoids if isinstance(g, str) and g[:2] not in CONUS_EXCLUDE]
    county_pop = county_population(acs5, geoids) if acs5 else {}
    samples = world_interim.get("county_samples") if world_interim else None
    ratio = None
    if isinstance(docs["lenses.json"], dict):
        ratio = quality_density(r, ctx, docs["lenses.json"], samples, county_pop)
        quality_lens_nulls(r, ctx, docs["lenses.json"])
    if ctx["region"] == "au":
        if ctx["counties"]:
            r.note(f"county coverage: {len(ctx['counties'])} mapped SA2s (AU M2 checks above)")
        else:
            r.note("county coverage: Australia has no small areas yet (county = -1, counties = []; SA2/LGA in M2)")
        quality_au_world(r, ctx, docs["world.json"])
        quality_au_m3_registers(r, docs.get("resources.json"), interim_dir)
        quality_au_hex_names(r, docs["world.json"], docs.get("nation.json"), interim_dir)
    else:
        quality_counties(r, ctx, world_interim, county_pop, gaz.get("data") if gaz else None, ratio)
    if isinstance(docs["cities.json"], list):
        cities = [c for c in docs["cities.json"] if isinstance(c, dict)]
        quality_cities(r, ctx, cities)
        quality_null_yields(r, "cities", cities, published_city_yields(_interim(interim_dir, "acs_1yr")))
        quality_growth(r, "cities", cities)
    if isinstance(docs["states.json"], list):
        states = [s for s in docs["states.json"] if isinstance(s, dict)]
        quality_null_yields(r, "states", states)
        quality_growth(r, f"states ({len(states) - 1} + DC)" if any(s.get("abbr") == "DC" for s in states)
                       else "states", states)
    quality_rivers(r, ctx)
    run_builder_checks(r, web_dir, builder_checks_, ctx["region"])
    return r


def main(web_dir: Path = WEB_DATA, interim_dir: Path = INTERIM) -> int:
    r = run(web_dir, interim_dir)
    print(f"\ncheck: {r.count('PASS')} pass, {r.count('WARN')} warn, {r.count('FAIL')} fail")
    return 1 if r.failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
