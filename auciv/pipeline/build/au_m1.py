"""Australia, milestone M1: cities.json, states.json, nation.json and citizens.json from ABS data.

docs/DATA_CONTRACTS.md "AU M1". The city set is the frozen list in sources/abs_m1_city_set.py (8 capital GCCSAs + 42
SUAs). Population and growth come from ERP (2021–2025); the economy and citizens from Census 2021; Gold from State
Accounts 2025-26 (states and Australia as published, cities ≈ estimated by apportioning each state's industry output
by Census place-of-work jobs, see gdp_shares()); rent burden from the Census RAID; unemployment_latest from Labour
Force; home values from Total Value of Dwellings; the AU M4 blocks (census, gdp_volume, disasters) from
au_m4_blocks.py. World geometry (grid, owners, projection) is read from the committed
web/data/world.json, so M1 rebuilds without the M0 rasters.
"""

from __future__ import annotations

import json
import math

from ..core.geo import MapProjection, Shape
from ..core.hexgrid import HexGrid
from ..core.paths import WEB_DATA
from ..core.store import load_interim, write_web
from ..sources._abs_util import STE_ABBR
from ..sources.abs_m1_city_set import CAPITALS, CITY_IDS, CITY_MIN_ERP, CITY_SET_RULE, SUAS, is_pseudo_sa2
from . import au_census
from .au_m4_blocks import add_blocks
from .au_placeholders import land_shares
from .cities import RANK_KEYS, add_ranks, free_cell, nearest_land
from .citizens import MAX_HIGH, MAX_LOW, MIN_SHARE, SPECIALIST_HIGH, SPECIALIST_LOW
from .states import label_anchor
from .yields import AU_INDUSTRIES, AU_YIELDS

REQUIRES = ["world.json", "abs_m1_city_set", "abs_place_points", "abs_erp_regional", "abs_census_gcp_2021",
            "abs_census_wpp_2021", "abs_state_accounts", "abs_labour_force", "abs_dwelling_prices",
            "rdh_rent_affordability", "nema_drfa_activations"]
PRODUCES = ["cities.json", "states.json", "nation.json", "citizens.json"]
REGIONS = {"au"}

YEAR, BASE_YEAR, CENSUS_YEAR = 2025, 2021, 2021
FOOTPRINT_MAJORITY = 4
SAMPLE_OFFSETS = [(0.0, 0.0)] + [(0.6 * math.cos(math.radians(60 * k - 30)), 0.6 * math.sin(math.radians(60 * k - 30)))
                                 for k in range(6)]  # × hex radius: the world builder's 7 ownership samples
GROWTH_MAX = 0.25
CITY_ESTIMATES = ["gdp", "yields.gold", "gdp_by_state"]
ABBR_STE = {a: s for s, a in STE_ABBR.items()}


# ---------------------------------------------------------------- city GDP estimate


def gdp_shares(acc: dict, wpp: dict, erp_sa2: dict, alloc: dict) -> dict[str, dict[str, float]]:
    """{state abbr: {SA2 code: GDP $m}}: each state's GSP shared among its located SA2s (contract "City GDP estimate").

    Industry GVA by place-of-work jobs in that division, ownership of dwellings by ERP 2025, then everything scaled by
    GSP / (Σ divisions + dwellings) for taxes less subsidies and the statistical discrepancy. A division with GVA but
    no located jobs in a state (none today) is shared by all located jobs, so the SA2s always add back to GSP."""
    divisions = list(AU_INDUSTRIES)
    out: dict[str, dict[str, float]] = {}
    for abbr, s in acc["states"].items():
        ste = ABBR_STE[abbr]
        sa2s = [c for c, a in alloc.items() if a[1] == ste and not is_pseudo_sa2(c)]
        jobs = {c: wpp["sa2"].get(c, [0] * 20) for c in sa2s}
        tot = [sum(j[i] for j in jobs.values()) for i in range(20)]
        pop = {c: (erp_sa2.get(c) or {}).get(str(YEAR), 0) for c in sa2s}
        pop_tot = sum(pop.values())
        base = sum(s["gva"].values()) + s["dwellings"]
        scale = s["gsp"] / base
        res = {}
        for c in sa2s:
            g = 0.0
            for i, d in enumerate(divisions):
                if tot[i] > 0:
                    g += s["gva"][d] * jobs[c][i] / tot[i]
                elif tot[19] > 0:
                    g += s["gva"][d] * jobs[c][19] / tot[19]
            g += s["dwellings"] * pop[c] / pop_tot if pop_tot else 0.0
            res[c] = g * scale
        out[abbr] = res
    return out


GDP_KEYS = list(AU_INDUSTRIES) + ["dwellings"]
GDP_NOTE = ("≈ Each city's GDP by industry shares its state's output among its jobs, so ×Australia here largely mirrors "
            "the Workforce tab; it is not an independent measure.")


def gdp_by_industry_sa2(acc: dict, wpp: dict, erp_sa2: dict, alloc: dict) -> dict[str, dict[str, dict[str, float]]]:
    """{state abbr: {SA2: {industry key | 'dwellings': GDP $m}}}: gdp_shares() kept per industry (AU M3). Summed over
    the keys, an SA2's values equal its gdp_shares() value."""
    divisions = list(AU_INDUSTRIES)
    out: dict[str, dict[str, dict[str, float]]] = {}
    for abbr, s in acc["states"].items():
        ste = ABBR_STE[abbr]
        sa2s = [c for c, a in alloc.items() if a[1] == ste and not is_pseudo_sa2(c)]
        jobs = {c: wpp["sa2"].get(c, [0] * 20) for c in sa2s}
        tot = [sum(j[i] for j in jobs.values()) for i in range(20)]
        pop = {c: (erp_sa2.get(c) or {}).get(str(YEAR), 0) for c in sa2s}
        pop_tot = sum(pop.values())
        scale = s["gsp"] / (sum(s["gva"].values()) + s["dwellings"])
        res = {}
        for c in sa2s:
            row = {}
            for i, d in enumerate(divisions):
                if tot[i] > 0:
                    row[d] = s["gva"][d] * jobs[c][i] / tot[i] * scale
                elif tot[19] > 0:
                    row[d] = s["gva"][d] * jobs[c][19] / tot[19] * scale
                else:
                    row[d] = 0.0
            row["dwellings"] = (s["dwellings"] * pop[c] / pop_tot if pop_tot else 0.0) * scale
            res[c] = row
        out[abbr] = res
    return out


def split_to_total(raw: dict[str, float], total_aud: int) -> dict[str, int]:
    """{key: $m (float)} → {key: A$ in whole millions} summing exactly to `total_aud` (largest remainder)."""
    total_m = round(total_aud / 1_000_000)
    scale = total_m / sum(raw.values()) if sum(raw.values()) else 0
    exact = {k: raw[k] * scale for k in GDP_KEYS}
    out = {k: math.floor(v) for k, v in exact.items()}
    for k in sorted(GDP_KEYS, key=lambda k: -(exact[k] - out[k]))[:total_m - sum(out.values())]:
        out[k] += 1
    return {k: v * 1_000_000 for k, v in out.items()}


def state_industries(s: dict) -> dict[str, float]:
    """A state's GVA by industry + dwellings ($m), as published (State Accounts)."""
    return {**{k: s["gva"][k] for k in AU_INDUSTRIES}, "dwellings": s["dwellings"]}


def economy_fields(by: dict[str, int], estimates: list[str]) -> dict:
    return {"gdp_by_industry": by, "gdp_undisclosed": None, "gdp_estimated": [k for k in GDP_KEYS if by[k] is not None],
            "estimates": estimates + ["gdp_by_industry"]}


# ---------------------------------------------------------------- geometry


def city_geometry(world: dict, outlines: dict, ucl: list, city_states: dict[str, list[str]]):
    """(positions {id: (x, y, ucl name)}, cells {id: cell}, footprints {id: [cells]})."""
    grid = HexGrid(**world["grid"])
    proj = MapProjection(**{k: world["projection"][k] for k in ("min_x", "max_y", "margin", "lat1", "lat2", "lat0", "lon0")})
    owner, abbrs = world["owner"], [s["abbr"] for s in world["states"]]
    shapes = {cid: Shape([[proj(lon, lat) for lon, lat in r] for r in o["rings"]]) for cid, o in outlines.items()}
    pts = [(u, *proj(u["lon"], u["lat"])) for u in ucl]
    pos = {}
    for cid, shp in shapes.items():
        inside = [(u["area"], u["name"], x, y) for u, x, y in pts if shp.contains(x, y)]
        if not inside:
            raise ValueError(f"{cid}: no UCL point inside its outline")
        _, name, x, y = max(inside)
        pos[cid] = (x, y, name)
    # Footprints: land cells with ≥ 4 of 7 samples inside the outline; a cell contested by two cities goes to the one
    # with more samples there, ties to the larger outline.
    votes: dict[int, list[tuple[int, float, str]]] = {}
    r = grid.radius
    for cid, shp in shapes.items():
        x0, y0, x1, y1 = shp.bbox
        for c in range(grid.size):
            cx, cy = grid.center(*grid.col_row(c))
            if owner[c] < 0 or cx < x0 - r or cx > x1 + r or cy < y0 - r or cy > y1 + r:
                continue
            n = sum(shp.contains(cx + dx * r, cy + dy * r) for dx, dy in SAMPLE_OFFSETS)
            if n >= FOOTPRINT_MAJORITY:
                votes.setdefault(c, []).append((n, outlines[cid]["area_km2"], cid))
    fps: dict[str, set[int]] = {cid: set() for cid in shapes}
    for c, vs in votes.items():
        fps[max(vs)[2]].add(c)
    # Banner cells: the hex under the UCL point, nudged onto land in the city's main state and off other banners.
    cells, taken = {}, set()
    order = sorted(shapes, key=lambda cid: -outlines[cid]["area_km2"])
    for cid in order:
        x, y, _ = pos[cid]
        st = abbrs.index(city_states[cid][0])
        c = grid.cell_at(x, y)
        if c < 0:
            raise ValueError(f"{cid}: point outside the map grid")
        if owner[c] < 0:
            c = nearest_land(grid, owner, c, x, y, st)
        if c in taken:
            c = free_cell(grid, owner, taken, c, x, y, st) or c
        cells[cid] = c
        taken.add(c)
        fps[cid].add(c)
    return pos, cells, {cid: sorted(v) for cid, v in fps.items()}


# ---------------------------------------------------------------- rows


def raid(rdh: dict, level: str, codes) -> float | None:
    over = rent = 0
    for c in codes:
        v = rdh[level].get(c)
        if v:
            over, rent = over + v[0], rent + v[1]
    return round(over / rent, 4) if rent else None


def growth(series: dict[int, int]) -> float | None:
    g = series[YEAR] / series[BASE_YEAR] - 1
    return round(g, 4) if abs(g) <= GROWTH_MAX else None


def basis(stat: str, period: str) -> dict:
    return {"stat": stat, "what": "established house transfers" if stat == "median" else "residential dwellings",
            "period": period, "source": "abs_dwelling_prices"}


def econ_row(rec: dict, erp: dict, gdp: int | None) -> dict:
    e = au_census.economy(rec)
    e["yields"]["gold"] = gdp
    erp = {int(k): v for k, v in erp.items()}
    return {
        "population": erp[YEAR], **e, "gdp": gdp, "gdp_year": None,
        "gdp_by_industry": None, "gdp_undisclosed": None, "gdp_estimated": None,
        "growth": growth(erp), "growth_years": [BASE_YEAR, YEAR],
    }


def order_econ(row: dict) -> dict:
    """Yields in the contract's key order (food, production, gold, science, culture)."""
    row["yields"] = {y["key"]: row["yields"][y["key"]] for y in AU_YIELDS}
    return row


def short_name(cid: str, alloc: dict) -> tuple[str, str]:
    if cid in CAPITALS:
        full = alloc["gccsa_names"][cid]
        name = "Canberra" if cid == "8ACTE" else full.removeprefix("Greater ")
        return name, f"{full} (Greater Capital City Statistical Area)"
    full = alloc["sua_names"][cid]
    return full.replace(" - ", "–"), f"{full} (Significant Urban Area)"


def build() -> None:
    world = json.loads((WEB_DATA / "world.json").read_text())
    if world.get("region") != "au":
        raise RuntimeError("web/data/world.json is not the AU map; build world for AU first")
    alloc = load_interim("abs_m1_city_set")
    places = load_interim("abs_place_points")
    erp = load_interim("abs_erp_regional")
    gcp = load_interim("abs_census_gcp_2021")
    wpp = load_interim("abs_census_wpp_2021")
    acc = load_interim("abs_state_accounts")
    lf = load_interim("abs_labour_force")
    dw = load_interim("abs_dwelling_prices")
    rdh = load_interim("rdh_rent_affordability")

    sa2 = alloc["sa2"]
    members = {cid: sorted(c for c, a in sa2.items() if (a[0] if cid in CAPITALS else a[2]) == cid) for cid in CITY_IDS}
    # Frozen-list guard: every SUA must still clear the threshold in this ERP vintage (warn, never drop silently).
    for cid in SUAS:
        p = erp["sua"][cid][str(YEAR)]
        if p < CITY_MIN_ERP:
            print(f"    ! {cid} {alloc['sua_names'][cid]}: ERP {YEAR} {p:,} is under {CITY_MIN_ERP:,} in this vintage "
                  f"(the frozen list keeps it; changing the list is a contract change)")

    # cities' state parts, largest ERP 2025 share first
    def parts(cid):
        by: dict[str, list[str]] = {}
        for c in members[cid]:
            if not is_pseudo_sa2(c):
                by.setdefault(STE_ABBR[sa2[c][1]], []).append(c)
        return dict(sorted(by.items(), key=lambda kv: -sum((erp["sa2"].get(c) or {}).get(str(YEAR), 0) for c in kv[1])))

    city_parts = {cid: parts(cid) for cid in CITY_IDS}
    shares = gdp_shares(acc, wpp, erp["sa2"], sa2)
    ind_shares = gdp_by_industry_sa2(acc, wpp, erp["sa2"], sa2)
    gsp = {a: s["gsp"] for a, s in acc["states"].items()}
    gdp_year = acc["year_end"]

    pos, cells, fps = city_geometry(world, places["outlines"], places["ucl"],
                                    {cid: list(p) for cid, p in city_parts.items()})

    cities = []
    for cid in CITY_IDS:
        name, full = short_name(cid, alloc)
        rec = gcp["gccsa" if cid in CAPITALS else "sua"][cid]
        series = erp["gccsa" if cid in CAPITALS else "sua"][cid]
        by_state = {a: round(sum(shares[a][c] for c in codes)) for a, codes in city_parts[cid].items()}
        whole = cid == "8ACTE"
        if whole:  # all of the ACT: its published GSP, not an estimate
            by_state = {"ACT": round(gsp["ACT"])}
        gdp = sum(by_state.values()) * 1_000_000
        row = econ_row(rec, series, gdp)
        hv = dw["median_house"].get(cid) if cid in CAPITALS else None
        x, y, _ = pos[cid]
        cities.append(order_econ({
            "id": cid, "kind": "gccsa" if cid in CAPITALS else "sua", "name": name, "full": full,
            "states": list(city_parts[cid]), "metro": True, "capital": whole,
            "x": round(x, 1), "y": round(y, 1), "cell": cells[cid],
            **row, "gdp_year": gdp_year,
            "gdp_by_state": {a: v * 1_000_000 for a, v in by_state.items()},
            "home_value": hv, "home_value_basis": basis("median", dw["period"]) if hv else None,
            "rent_burden": raid(rdh, "sa2", members[cid]),
            **economy_fields(
                split_to_total(state_industries(acc["states"]["ACT"]) if whole else
                               {k: sum(ind_shares[a][c][k] for a, codes in city_parts[cid].items() for c in codes)
                                for k in GDP_KEYS}, gdp),
                [] if whole else list(CITY_ESTIMATES)),
            "counties": [c for c in members[cid] if not is_pseudo_sa2(c)],
            "footprint": fps[cid],
            "pop_series": {str(y): series[str(y)] for y in range(BASE_YEAR, YEAR + 1)},
        }))
    cities.sort(key=lambda c: -c["population"])
    add_ranks(cities)
    assert RANK_KEYS == ["population", "gdp", "gdp_per_capita", "growth"] + [y["key"] for y in AU_YIELDS]

    # states
    grid = HexGrid(**world["grid"])
    states = []
    for i, st in enumerate(world["states"]):
        a, code = st["abbr"], st["fips"]
        g = round(gsp[a]) * 1_000_000
        in_cities = sum(c["gdp_by_state"].get(a, 0) for c in cities)
        row = econ_row(gcp["ste"][code], erp["ste"][code], g)
        states.append(order_econ({
            "fips": code, "abbr": a, "name": st["name"], **row, "gdp_year": gdp_year,
            "gdp_outside_cities": g - in_cities,
            **economy_fields(split_to_total(state_industries(acc["states"][a]), g), ["gdp_outside_cities"]),
            "home_value": dw["mean"][a], "home_value_basis": basis("mean", dw["period"]),
            "rent_burden": raid(rdh, "ste", [code]),
            "unemployment_latest": {"rate": lf["states_trend"][a], "period": lf["period"], "basis": "Trend",
                                    "source": "abs_labour_force"},
            "label": label_anchor(grid, world["owner"], i, st["name"]),
            "land": land_shares(world, i), "energy": None,
        }))
    for s in states:
        s["ranks"] = {}
    for y in AU_YIELDS:
        k = y["key"]
        have = sorted((s for s in states if s["yields"][k] is not None), key=lambda s: -s["yields"][k])
        for r, s in enumerate(have, 1):
            s["ranks"][k] = r
        for s in states:
            s["ranks"].setdefault(k, None)

    # nation
    nat = order_econ(econ_row(gcp["aus"]["AUS"], erp["aus"], round(acc["gdp_aus"]) * 1_000_000))
    # Australia = Σ of the states' rows (AU M3, contract): it still adds up to GDP, since the states' GSP add up to it
    nat.update(economy_fields({k: sum(s["gdp_by_industry"][k] for s in states) for k in GDP_KEYS}, []))
    nat.update(gdp_year=gdp_year, home_value=dw["mean"]["AUS"],
               home_value_basis=basis("mean", dw["period"]), rent_burden=raid(rdh, "aus", ["AUS"]),
               unemployment_latest={"rate": lf["nation_sa"], "period": lf["period"], "basis": "Seasonally Adjusted",
                                    "source": "abs_labour_force"})
    nation = {
        "vintage": f"Census {CENSUS_YEAR} · ERP {YEAR}", "year": YEAR, "census_year": CENSUS_YEAR,
        "gdp_vintage": f"ABS State Accounts {acc['year']}, current prices (cities ≈ estimated)", "currency": "AUD",
        "city_set": CITY_SET_RULE, "nation": nat,
        "yields": [{k: y[k] for k in ("key", "icon", "emoji", "label", "color", "unit", "description")} for y in AU_YIELDS],
        "industries": {**{k: name for k, (_, name) in AU_INDUSTRIES.items()}, "dwellings": "Ownership of Dwellings"},
        "gdp_note": GDP_NOTE,
    }

    # citizens
    national = au_census.citizens(gcp["aus"]["AUS"], None, "Australia")
    citizens = {
        "version": 1, "vintage": f"Census {CENSUS_YEAR}", "year": CENSUS_YEAR, "sources": ["abs_census_gcp_2021"],
        "figures": dict(au_census.FIGURES), "rows": au_census.ROWS, "groups": au_census.groups_doc(),
        "rule": {"specialist_high": SPECIALIST_HIGH, "specialist_low": SPECIALIST_LOW, "min_share": MIN_SHARE,
                 "max_high": MAX_HIGH, "max_low": MAX_LOW,
                 "text": f"A category is a specialist when its share is at least {SPECIALIST_HIGH}× (up to {MAX_HIGH}, "
                         f"strongest first) or at most {SPECIALIST_LOW}× (up to {MAX_LOW}) the Australian share; "
                         f"categories under {MIN_SHARE:.0%} both here and nationally are skipped."},
        "national": national,
        "cities": {c["id"]: au_census.citizens(gcp["gccsa" if c["kind"] == "gccsa" else "sua"][c["id"]], national,
                                               c["id"]) for c in cities},
    }

    add_blocks(cities, states, nat, gcp, acc, load_interim("nema_drfa_activations"))  # AU M4: census, gdp_volume, disasters
    write_web("cities.json", cities)
    write_web("states.json", states)
    write_web("nation.json", nation)
    write_web("citizens.json", citizens)
    outside = {s["abbr"]: f"{s['gdp_outside_cities'] / s['gdp']:.0%}" for s in states}
    print(f"    {len(cities)} cities ({sum(len(c['footprint']) for c in cities)} footprint hexes); "
          f"GSP outside cities {outside}")


def check(web_dir) -> list[tuple[str, str]]:
    """citizens.json in AU: categories as in the contract, every city present, totals = Σ counts, figures sum."""
    from pathlib import Path

    p = Path(web_dir) / "citizens.json"
    if not p.exists():
        return [("NOTE", "citizens.json: missing (optional, skipped)")]
    try:
        doc = json.loads(p.read_text())
    except ValueError as exc:
        return [("FAIL", f"citizens.json: invalid JSON ({exc})")]
    if not isinstance(doc, dict) or "abs_census_gcp_2021" not in (doc.get("sources") or []):
        return [("NOTE", "citizens.json: not the Australian file (checked by citizens)")]
    out = []
    want = {row: [g[0] for g in groups] for row, groups in au_census.GROUPS.items()}
    got = {row: [g.get("key") for g in gs] for row, gs in (doc.get("groups") or {}).items()}
    if got != want:
        out.append(("FAIL", f"citizens.json: groups differ from the contract: {got}"[:240]))
    cp = Path(web_dir) / "cities.json"
    ids = {c["id"] for c in json.loads(cp.read_text())} if cp.exists() else set()
    if ids and set(doc.get("cities") or {}) != ids:
        out.append(("FAIL", "citizens.json: cities differ from cities.json ids"))
    bad, incomplete, zeros = [], [], []
    for cid, row in [("national", doc.get("national")), *(doc.get("cities") or {}).items()]:
        for name, keys in want.items():
            r = (row or {}).get(name)
            if r is None:
                continue
            if list(r.get("counts", {})) != keys or r.get("total") != sum(r["counts"].values()) or (
                    name in au_census.FIGURES and sum(r.get("figures", {}).values()) != au_census.FIGURES[name]):
                bad.append(f"{cid}.{name}")
            b = r.get("base")
            # completeness: the counted total must match the row's published universe (catches column mix-ups)
            if not (isinstance(b, (int, float)) and b > 0 and abs(r["total"] / b - 1) <= au_census.BASE_TOLERANCE):
                incomplete.append(f"{cid}.{name} {r.get('total')}/{b}")
            if isinstance(b, (int, float)) and b > 10_000 and any(v == 0 for v in r["counts"].values()):
                zeros.append(f"{cid}.{name}")
        if cid != "national" and (row or {}).get("reliable") is not True:
            bad.append(f"{cid}.reliable")
    if bad:
        out.append(("FAIL", f"citizens.json: bad rows {bad[:6]}"))
    if incomplete:
        out.append(("FAIL", f"citizens.json: row totals more than {au_census.BASE_TOLERANCE:.0%} off their population "
                            f"base: {incomplete[:6]}"))
    if zeros:
        out.append(("FAIL", f"citizens.json: a category is exactly 0 in an area of over 10,000 people: {zeros[:6]}"))
    if not any(lvl == "FAIL" for lvl, _ in out):
        out.append(("PASS", f"citizens.json (AU): {len(doc.get('cities') or {})} cities, Census 2021 categories; every "
                            f"row within {au_census.BASE_TOLERANCE:.0%} of its population base"))
    return out
