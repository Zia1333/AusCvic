"""Australia, milestone M2: SA2 lenses (lenses.json) and the small-area file (counties.json).

docs/DATA_CONTRACTS.md "AU M2". Every SA2 value is computed from the ABS counts (ratios) or taken as published
(medians, SEIFA scores), then spread to hexes with au_sa2.spread_weights: each SA2's ERP is shared among the cells
its sample points hit (an SA2 no point hits goes to its home cell), and a hex value is the people-weighted mean of
its SA2 parts. Density = hex residents ÷ the hex's land area. Land lenses come straight from world.json `pct`.
"""

from __future__ import annotations

import json
import math
from collections import Counter

from ..core.text import day_text

from ..core.geo import Shape, ShapeIndex
from ..core.store import load_interim, load_interim_payload, write_web
from ..core.paths import WEB_DATA
from .au_sa2 import hex_county, place_sa2, spread_weights, state_abbr, state_fips_of, world_frame
from .au_scale import DOMAIN_NOTE, au_domain

REQUIRES = ["world.json", "cities.json", "nation.json", "abs_sa2_2021", "abs_lga_2021", "abs_erp_regional",
            "abs_census_gcp_2021", "abs_seifa_2021_sa2", "nema_drfa_activations"]
PRODUCES = ["lenses.json", "counties.json"]
REGIONS = {"au"}

GCP = "abs_census_gcp_2021"
MIN_DENOMINATOR = 50  # Census ratio values below this denominator are null (perturbation)
AGE_BANDS = ["0_14", "15_24", "25_34", "35_44", "45_54", "55_64", "65_74", "75_84", "85_over"]
AGES_25 = ["25_34", "35_44", "45_54", "55_64", "65_74", "75_84", "85ov"]

GROUPS = [
    {"id": "people", "name": "People"}, {"id": "prosperity", "name": "Prosperity"},
    {"id": "knowledge", "name": "Knowledge"}, {"id": "life", "name": "Daily life"}, {"id": "faith", "name": "Faith"},
    {"id": "hazards", "name": "Hazards"}, {"id": "land", "name": "Land"},
]

FAITH_CATEGORIES = [
    {"id": "catholic", "name": "Catholic", "color": "#e3b23c", "description": "The Catholic Church."},
    {"id": "anglican", "name": "Anglican", "color": "#4f7cc0", "description": "The Anglican Church of Australia."},
    {"id": "uniting", "name": "Uniting Church", "color": "#8a5bb5", "description": "The Uniting Church in Australia."},
    {"id": "other_christian", "name": "Other Christian", "color": "#6b4423",
     "description": "Every other Christian group: Presbyterian and Reformed, Baptist, Pentecostal, Lutheran, "
     "Churches of Christ, Seventh-day Adventist, Latter-day Saints, Jehovah's Witnesses and others, incl. not further defined."},
    {"id": "orthodox", "name": "Orthodox", "color": "#2f9e95",
     "description": "Eastern Orthodox, Oriental Orthodox and the Assyrian Apostolic Church."},
    {"id": "islam", "name": "Islam", "color": "#5f9e3f", "description": "Islam."},
    {"id": "buddhism", "name": "Buddhism", "color": "#e88fb0", "description": "Buddhism."},
    {"id": "hinduism", "name": "Hinduism", "color": "#d0452a", "description": "Hinduism."},
    {"id": "other", "name": "Other religions", "color": "#9a9aa8",
     "description": "Judaism, Sikhism, Australian Aboriginal Traditional Religions and other religious groups."},
]

CENSUS = "ABS Census 2021 (10 August 2021), by SA2 of usual residence"
HEX_MEAN = ("A hex shows the mean of the SA2s it covers, weighted by their people (each SA2's 2025 residents shared "
            "by how many of the hex's 7 sample points fall in it).")
MEDIAN_MEAN = " For a median this mean of SA2 medians is an approximation of the hex's true median."
METHOD = (
    "Each hex is sampled at 7 points (its centre and six points towards its corners). An SA2 (ABS Statistical Area "
    "Level 2, about 2,450 of them) covering some of the points is assumed to cover that share of the hex and gives "
    "it that share of its people (Estimated Resident Population at 30 June {year}); an SA2 that no point hits (most "
    "city SA2s are far smaller than a hex) gives all its people to the hex holding its ABS centre point. A hex's "
    "residents and density are therefore estimates (≈). Every other lens is the people-weighted mean of the SA2 "
    "values in the hex. Colours span the 2nd–98th percentile of hexes by area and by residents, whichever reaches "
    "further, and always include the Australian value, so both the outback and the inner cities get their own "
    "colours; values beyond are drawn at the end colours. SA2 values come from the 2021 Census, SEIFA 2021 and the DRFA activation list; the land "
    "lenses come from the hex's own land cover. The ABS randomly adjusts small Census counts to protect privacy, so "
    "SA2 ratios with fewer than {min} people (or dwellings) in the denominator are left blank. Pseudo-areas (no "
    "usual address, offshore and shipping) and SA2s off the map (Christmas, Cocos (Keeling) and Norfolk Islands) "
    "are not shown."
)


def _g(r: dict, *cols: str) -> list[float] | None:
    vals = [r.get(c) for c in cols]
    return None if any(v is None for v in vals) else vals


def _ratio(num: float | None, den: float | None) -> float | None:
    return None if num is None or den is None or den < MIN_DENOMINATOR else num / den


def _median(r: dict, col: str) -> float | None:
    v = r.get(col)
    return None if not v else v  # a published median of 0 means "not available"


def faith_counts(r: dict) -> list[float] | None:
    """The 9 faith_tradition category counts (people stating a religion), in FAITH_CATEGORIES order."""
    g = _g(r, *(f"G14:{c}" for c in ("Christianity_Catholic_P", "Christianity_Anglican_P",
                                      "Christianity_Uniting_Church_P", "Christianity_Eastrn_Orthdox_P",
                                      "Christianity_Orintal_Orthdx_P", "Christianity_Asyrin_Apstlic_P",
                                      "Christianity_Tot_P", "Islam_P", "Buddhism_P", "Hinduism_P", "Judaism_P",
                                      "Othr_Rel_Sikhism_P", "Othr_Rel_Aust_Abor_Trad_Rel_P",
                                      "Othr_Reln_Other_reln_groups_P")))
    if g is None:
        return None
    cath, angl, unit, eo, oo, asy, chr_, isl, bud, hin, jud, sik, abo, oth = g
    orth = eo + oo + asy
    return [cath, angl, unit, max(chr_ - cath - angl - unit - orth, 0.0), orth, isl, bud, hin, jud + sik + abo + oth]


def largest(counts: list[float] | None) -> int | None:
    """Index of the largest count; ties go to the earlier category; None if every count is 0."""
    if not counts or max(counts) <= 0:
        return None
    return counts.index(max(counts))


def health_weights(aus: dict) -> list[float]:
    """Australia's share of stated persons in each age band (the 2021 standard population)."""
    stated = [aus[f"G20B:P_Tot_{a}"] - aus[f"G20A:P_cond_NS_{a}"] for a in AGE_BANDS]
    return [s / sum(stated) for s in stated]


def health_rate(r: dict, weights: list[float]) -> float | None:
    """Directly age-standardised share with one or more long-term conditions (bands with ≥ 1 stated person)."""
    num = den = stated_all = 0.0
    for a, w in zip(AGE_BANDS, weights):
        g = _g(r, f"G20A:P_1m_cond_Tot_{a}", f"G20A:P_cond_NS_{a}", f"G20B:P_Tot_{a}")
        if g is None:
            return None
        cond, ns, tot = g
        stated = tot - ns
        stated_all += max(stated, 0)
        if stated >= 1:
            num += w * min(cond / stated, 1.0)
            den += w
    return None if stated_all < MIN_DENOMINATOR or not den else num / den


def sa2_values(r: dict, weights: list[float]) -> dict:
    """The Census lens values of one area's GCP record (an SA2, or the AUS row for `national`)."""
    out = {"age": _median(r, "G02:Median_age_persons")}
    g = _g(r, "G01:Birthplace_Australia_P", "G01:Birthplace_Elsewhere_P")
    out["foreign_born"] = _ratio(g[1], g[0] + g[1]) if g else None
    g = _g(r, "G22:P_Prev_ADF_Ncs_Tot", "G22:P_Tot_Tot", "G22:P_NS_Tot")
    out["veterans"] = _ratio(g[0], g[1] - g[2]) if g else None
    inc = _median(r, "G02:Median_tot_hhd_inc_weekly")
    out["income"] = None if inc is None else inc * 52
    out["rent"] = _median(r, "G02:Median_rent_weekly")
    g = _g(r, "G49B:P_BachDeg_Total", "G49B:P_BachDeg_15_24", "G49B:P_GradDip_and_GradCert_Total",
           "G49B:P_GradDip_and_GradCert_15_24", "G49B:P_PGrad_Deg_Total", "G49A:P_PGrad_Deg_15_24")
    den = _g(r, *(f"G01:Age_{a}_yr_P" if a != "85ov" else "G01:Age_85ov_P" for a in AGES_25))
    left = _g(r, "G49B:P_Lev_Edu_IDes_Total", "G49B:P_Lev_Edu_IDes_15_24", "G49B:P_Lev_Edu_NS_Total",
              "G49B:P_Lev_Edu_NS_15_24")  # level inadequately described / not stated, 25+ (left out, as citizens)
    out["bachelors"] = (_ratio(g[0] - g[1] + g[2] - g[3] + g[4] - g[5], sum(den) - (left[0] - left[1])
                               - (left[2] - left[3])) if g and den and left else None)
    pt = _g(r, *(f"G62:{c}" for c in ("One_method_Train_P", "One_method_Bus_P", "One_method_Ferry_P",
                                       "One_met_Tram_or_lt_rail_P", "Two_methods_Train_Tot_P", "Two_methods_Bus_Tot_P",
                                       "Three_meth_Tr_2_oth_meth_P", "Three_met_Bs_2_ot_met_ex_tr_P")))
    tr = _g(r, "G62:Tot_P", "G62:Worked_home_P", "G62:Did_not_go_to_work_P", "G62:Method_travel_to_work_ns_P")
    out["commute"] = _ratio(sum(pt), tr[0] - tr[1] - tr[2] - tr[3]) if pt and tr else None
    g = _g(r, "G37:O_OR_Total", "G37:O_MTG_Total", "G37:Total_Total", "G37:Ten_type_NS_Total")
    out["homeownership"] = _ratio(g[0] + g[1], g[2] - g[3]) if g else None
    out["health"] = health_rate(r, weights)
    g = _g(r, "G14:Tot_P", "G14:SB_OSB_NRA_Tot_P", "G14:Religious_affiliation_ns_P")
    f = _ratio(g[0] - g[1] - g[2], g[0] - g[2]) if g else None
    out["faith"] = None if f is None else 100 * f
    out["faith_counts"] = faith_counts(r)
    for k in ("foreign_born", "veterans", "bachelors", "commute", "homeownership", "health"):
        if out[k] is not None:
            out[k] = min(max(out[k], 0.0), 1.0)  # perturbation can push a ratio a hair past 0..1
    if out["faith"] is not None:
        out["faith"] = min(max(out["faith"], 0.0), 100.0)
    return out


def hex_mean(parts: list[list[tuple[int, float]]], vals: list) -> list[float | None]:
    """People-weighted mean of the SA2 values over each cell's parts (None where no part with people has a value)."""
    out = []
    for ps in parts:
        num = den = 0.0
        for k, p in ps:
            if vals[k] is not None and p > 0:
                num += vals[k] * p
                den += p
        out.append(num / den if den else None)
    return out


def round_residents(raw: dict[int, float], size: int) -> list[int | None]:
    """Whole residents per cell by largest remainder, so the cells add up exactly to the (whole) total."""
    out: list[int | None] = [None] * size
    floors = {i: math.floor(p) for i, p in raw.items()}
    short = round(sum(raw.values())) - sum(floors.values())
    for i in sorted(raw, key=lambda i: (floors[i] - raw[i], i))[:max(short, 0)]:
        floors[i] += 1
    for i, v in floors.items():
        out[i] = v
    return out


def density_round(v: float) -> float:
    """1 decimal, 2 under 10, 4 under 0.01 (so a near-empty desert SA2 never reads as a real 0)."""
    return round(v, 1 if v >= 10 else 2 if v >= 0.01 else 4)


def rounder(fmt: str, lid: str):
    if fmt == "pct":
        return lambda v: round(v, 3)
    if fmt in ("years", "float"):
        return lambda v: round(v, 1)
    if fmt == "usd":
        return lambda v: round(v, -2) if abs(v) >= 10000 else round(v)
    if lid == "density":
        return density_round
    return lambda v: int(round(v))


def lga_of_points(points: list[tuple[float, float]], lgas: list[dict], proj) -> list[int]:
    """Index of the LGA polygon holding each (lon, lat) point; a point in none (coastal generalisation) takes the
    LGA found at the nearest of a few rings of nearby points (up to 10 km), else -1."""
    index = ShapeIndex([Shape([[proj(lon, lat) for lon, lat in r] for r in l["rings"]]) for l in lgas], cell_km=60)
    out = []
    for lon, lat in points:
        x, y = proj(lon, lat)
        k = index.locate(x, y)
        for rad in (1, 2, 5, 10):
            if k >= 0:
                break
            for a in range(12):
                k = index.locate(x + rad * math.cos(a * math.pi / 6), y + rad * math.sin(a * math.pi / 6))
                if k >= 0:
                    break
        out.append(k)
    return out


def lens(lid, group, name, icon, emoji, unit, fmt, scale, ramp, higher_is, source, description, values, **extra):
    return {"id": lid, "group": group, "name": name, "icon": icon, "emoji": emoji, "unit": unit, "format": fmt,
            "scale": scale, "ramp": ramp, "higher_is": higher_is, "source": source, "description": description,
            "note": extra.pop("note", None), "estimate": extra.pop("estimate", False),
            "national": extra.pop("national", None), **extra, "values": values}


def national(value, basis="published"):
    return None if value is None else {"value": value, "label": "Australia", "basis": basis}


def build() -> None:
    world = json.loads((WEB_DATA / "world.json").read_text())
    cities = json.loads((WEB_DATA / "cities.json").read_text())
    nation = json.loads((WEB_DATA / "nation.json").read_text())
    if world.get("region") != "au":
        raise RuntimeError("world.json is not the AU region")
    year = str(nation["year"])
    grid, proj, owner, fips = world_frame(world)
    sa2_all = load_interim("abs_sa2_2021")["sa2"]
    placed = place_sa2(grid, proj, owner, fips, sa2_all, world["width"], world["height"])
    sa2 = placed["sa2"]
    codes = [s["code"] for s in sa2]
    if [c["geoid"] for c in world.get("counties") or []] != codes:
        raise RuntimeError("world.json counties differ from the SA2 placement: rebuild world (or run "
                           "`uv run python -m pipeline.build.au_sa2`) first")
    print(f"    {len(sa2)} mapped SA2s; excluded {', '.join(placed['excluded'])}")

    erp = load_interim("abs_erp_regional")
    people = []
    for c in codes:
        v = (erp["sa2"].get(c) or {}).get(year)
        people.append(None if v is None else int(v))
    missing_erp = [c for c, p in zip(codes, people) if p is None]
    if missing_erp:
        print(f"    ! {len(missing_erp)} SA2s without ERP {year}: {missing_erp[:5]}")
    parts = spread_weights(placed["samples"], placed["home"], people)
    if world["county"] != hex_county(placed["samples"], parts, owner, [state_fips_of(s) for s in sa2], fips):
        raise RuntimeError("world.json county is not the main SA2 of each hex: run "
                           "`uv run python -m pipeline.build.au_sa2` (or rebuild world) first")

    gcp_payload = load_interim_payload(GCP)
    gcp = gcp_payload["data"]
    aus = gcp["aus_m2"]["AUS"]
    weights = health_weights(aus)
    vals = [sa2_values(gcp["sa2"].get(c, {}), weights) for c in codes]
    nat = sa2_values(aus, weights)
    seifa = load_interim("abs_seifa_2021_sa2")["irsd"]
    drfa = load_interim("nema_drfa_activations")
    lgas = load_interim("abs_lga_2021")["lga"]
    lga_k = lga_of_points([s["pt"] for s in sa2], lgas, proj)
    disasters = [None if k < 0 else drfa["lga"].get(lgas[k]["code"], 0) for k in lga_k]
    print(f"    {sum(1 for k in lga_k if k < 0)} SA2 points in no LGA; health standard weights "
          f"{', '.join(f'{w:.3f}' for w in weights)}")

    # --- hex residents and density -------------------------------------------------------------------------------
    hex_area = 1.5 * math.sqrt(3) * grid.radius ** 2
    density: list[float | None] = [None] * grid.size
    raw: dict[int, float] = {}
    for i, ps in enumerate(parts):
        if owner[i] < 0 or not ps:
            continue
        p = sum(x for _, x in ps)
        land = sum(1 for k in placed["samples"][i] if k >= 0) or 1
        raw[i] = p
        density[i] = rounder("int", "density")(p / (hex_area * land / 7))
    residents = round_residents(raw, grid.size)
    mapped_total = sum(p for p in people if p)
    print(f"    residents on hexes {sum(r for r in residents if r):,} (unrounded {sum(raw.values()):,.1f}) of "
          f"{mapped_total:,} SA2 ERP {year}")

    def spread(key_vals, fmt, lid):
        r = rounder(fmt, lid)
        return [None if v is None or owner[i] < 0 else r(v) for i, v in enumerate(hex_mean(parts, key_vals))]

    def col(k):
        return [v[k] for v in vals]

    # category: sum each category's count × (part people ÷ SA2 people) over the parts
    fc = col("faith_counts")
    trad = []
    for i, ps in enumerate(parts):
        tot = [0.0] * len(FAITH_CATEGORIES)
        for k, p in ps:
            if fc[k] and people[k]:
                for j, n in enumerate(fc[k]):
                    tot[j] += n * p / people[k]
        trad.append(largest(tot) if owner[i] >= 0 else None)

    area_all = sum(s["area_km2"] or 0 for s in sa2_all)
    aus_erp = erp["aus"][year]
    land_cells = [i for i in range(grid.size) if owner[i] >= 0 and world["cover"][i]]
    w_text = ", ".join(f"{a.replace('_over', '+').replace('_', '–')} {w:.1%}" for a, w in zip(AGE_BANDS, weights))
    seifa_sa2 = [seifa.get(c, [None, None]) for c in codes]
    drfa_window = f"{day_text(drfa['first'])} to {day_text(drfa['last'])}"  # STYLE_AU: "8 Sep 2017", not ISO

    L = []
    L.append(lens(
        "density", "people", "Population", "l-people", "👥", "people / km²", "int", "log",
        ["#1b1035", "#4b2377", "#9a3b8a", "#e0645e", "#f9b24a", "#fff3a8"], "neutral", "abs_erp_regional",
        f"Residents per km² of land (≈): each SA2's Estimated Resident Population at 30 June {year} shared among the "
        "hexes it covers by how many of their sample points fall in it, ÷ the hex's land area.", density,
        estimate=True, national=national(round(aus_erp / area_all, 1))))
    L.append(lens(
        "age", "people", "Median age", "l-age", "🎂", "years", "years", "linear",
        ["#00224e", "#35456c", "#666970", "#948e77", "#c8b866", "#fee838"], "neutral", GCP,
        f"Median age of residents ({CENSUS}, G02). {HEX_MEAN}{MEDIAN_MEAN}", spread(col("age"), "years", "age"),
        national=national(nat["age"])))
    L.append(lens(
        "foreign_born", "people", "Born overseas", "l-foreign-born", "🌍", "share of residents born overseas", "pct",
        "linear", ["#0b0405", "#382a54", "#395d9c", "#3497a9", "#60ceac", "#def5e5"], "neutral", GCP,
        f"Share of residents born outside Australia, of those whose birthplace was stated ({CENSUS}, G01). {HEX_MEAN}",
        spread(col("foreign_born"), "pct", "foreign_born"), national=national(round(nat["foreign_born"], 3))))
    L.append(lens(
        "veterans", "people", "Veterans", "l-veterans", "🎖️", "share of people 15+ who previously served in the ADF",
        "pct", "linear", ["#0d1a12", "#1f3d2a", "#3b6340", "#6b8a4e", "#a9b46a", "#ece2a6"], "neutral", GCP,
        f"Share of people aged 15 and over who have previously served in the Australian Defence Force (Regular or "
        f"Reserves) and are not serving now, of those who answered ({CENSUS}, G22). {HEX_MEAN}",
        spread(col("veterans"), "pct", "veterans"), national=national(round(nat["veterans"], 4)),
        note="The 2021 Census was the first to ask about ADF service. It counts people aged 15 and over; "
        "includes brief and Reserves-only service; current members are not counted."))
    L.append(lens(
        "income", "prosperity", "Income", "l-income", "💵", "A$ per year", "usd", "linear",
        ["#3a1c0b", "#7a4413", "#b8781f", "#e3b23c", "#f6e27f", "#fffbe0"], "good", GCP,
        f"Median total household income, A$ per week × 52, in 2021 dollars ({CENSUS}, G02). {HEX_MEAN}{MEDIAN_MEAN}",
        spread(col("income"), "usd", "income"), national=national(nat["income"])))
    L.append(lens(
        "rent", "prosperity", "Median weekly rent", "l-rent", "🏘️", "A$ per week", "usd", "log",
        ["#0b2a2e", "#165a5c", "#2f8f83", "#7cc29a", "#d4ecb0", "#ffffe0"], "neutral", GCP,
        f"Median weekly rent paid by renting households, A$, August 2021 ({CENSUS}, G02). It stands in for home value, "
        f"which no free source publishes for SA2s. {HEX_MEAN}{MEDIAN_MEAN}", spread(col("rent"), "usd", "rent"),
        national=national(nat["rent"]),
        note="Census 2021 rents: a housing-cost stand-in, not home values (no free SA2 home-value data exists). "
        "Public and community housing rents are set by income, which lowers medians in some areas."))
    L.append(lens(
        "irsd", "prosperity", "Disadvantage (SEIFA IRSD)", "l-irsd", "⚖️", "IRSD score: higher = less disadvantaged",
        "index", "linear", ["#2b0f2e", "#5a1e4f", "#8f3a5e", "#c4685f", "#e8a66f", "#f9e3a1"], "good",
        "abs_seifa_2021_sa2",
        "ABS SEIFA 2021 Index of Relative Socio-economic Disadvantage: the SA2's score (built from the 2021 Census; "
        "SA1 scores were standardised to mean 1,000 and standard deviation 100). Higher means less disadvantaged. "
        "A hex shows the people-weighted mean of its SA2 scores, an approximation (the ABS weights SA1 scores). "
        "SA2s the ABS leaves unscored (almost no residents) are blank.",
        spread([s[0] for s in seifa_sa2], "index", "irsd"), national=national(1000, "definition"),
        note="Higher score = less disadvantaged. An area index, not a poverty rate (Australia has no official "
        "poverty line); it ranks areas, not people."))
    L.append(lens(
        "bachelors", "knowledge", "Degrees", "l-degrees", "🎓", "adults 25+ with a bachelor degree or higher", "pct",
        "linear", ["#08203e", "#0f4c81", "#2a7fc1", "#5fa8e0", "#a6d1f2", "#eaf5ff"], "good", GCP,
        f"Share of people aged 25 and over whose highest non-school qualification is a bachelor degree, graduate "
        f"diploma or certificate, or postgraduate degree ({CENSUS}, G49 ÷ G01 persons 25+, leaving out people whose "
        f"qualification level was not stated or inadequately described, as the City View education row does). "
        f"{HEX_MEAN}", spread(col("bachelors"), "pct", "bachelors"),
        national=national(round(nat["bachelors"], 3))))
    L.append(lens(
        "commute", "life", "Public transport", "l-transit", "🚆",
        "share of people who travelled to work by public transport", "pct", "linear",
        ["#2b0b1e", "#5e1742", "#93275f", "#c84f7c", "#ea8fa8", "#fbd9e1"], "neutral", GCP,
        f"Share of people who travelled to work on Census day who used a train, bus, ferry or tram (as their only "
        f"method, or with other methods including a train or bus), of all who travelled (people who worked at home "
        f"or did not go to work are left out) ({CENSUS}, G62). The Census asks no travel time. {HEX_MEAN}",
        spread(col("commute"), "pct", "commute"), national=national(round(nat["commute"], 3)),
        note="Census day was 10 August 2021, during the Sydney and Melbourne COVID-19 lockdowns: public transport "
        "use there was far below normal."))
    L.append(lens(
        "homeownership", "life", "Homeowners", "l-homeownership", "🔑",
        "occupied private dwellings owned by their residents", "pct", "linear",
        ["#1c1a05", "#45410f", "#76701d", "#a8a033", "#d4ce62", "#f8f6c4"], "neutral", GCP,
        f"Owned outright or with a mortgage ÷ occupied private dwellings whose tenure was stated ({CENSUS}, G37). "
        f"{HEX_MEAN}", spread(col("homeownership"), "pct", "homeownership"),
        national=national(round(nat["homeownership"], 3))))
    L.append(lens(
        "health", "life", "Long-term conditions", "l-health", "🩺",
        "share with a long-term health condition (age-standardised)", "pct", "linear",
        ["#1a0505", "#4a0f0f", "#80201a", "#b8452b", "#e07b54", "#f9c9a8"], "bad", GCP,
        f"Share of people with one or more long-term health conditions diagnosed by a doctor or nurse (arthritis, "
        f"asthma, cancer, dementia, diabetes, heart, kidney or lung disease, mental health condition, stroke, other), "
        f"of those who answered ({CENSUS}, G20). Directly age-standardised to the 2021 Australian population: the "
        f"SA2's rate in each age band weighted by Australia's share of people in that band ({w_text}), so older "
        f"areas do not score higher just for their age. {HEX_MEAN}",
        spread(col("health"), "pct", "health"), national=national(round(nat["health"], 3)),
        note="Age-standardised; self-reported, Census 2021. Counts diagnosed conditions, so it also reflects access "
        "to doctors."))
    L.append(lens(
        "faith", "faith", "Religion", "l-faith", "🕍", "affiliated per 100 residents who answered", "float", "linear",
        ["#1a1033", "#3d2466", "#6b3d8f", "#a5649c", "#d99a8f", "#f7dca0"], "neutral", GCP,
        f"People stating a religious affiliation per 100 residents who answered the question ('No religion', "
        f"secular and other spiritual beliefs count as not affiliated; not stated is left out) ({CENSUS}, G14). "
        f"{HEX_MEAN}", spread(col("faith"), "float", "faith"), national=national(round(nat["faith"], 1)),
        domain=[0, 100],
        note="Self-reported affiliation on an optional question: not attendance, belief strength or congregation "
        "counts."))
    L.append(lens(
        "faith_tradition", "faith", "Largest religion", "l-faith-tradition", "⛪", "largest religious group",
        "category", "linear", [c["color"] for c in FAITH_CATEGORIES], "neutral", GCP,
        f"The religious group with the most people among those stating a religion ({CENSUS}, G14), summing each "
        "group's SA2 counts over the hex by each SA2's share of its people there. Christianity is split into "
        "Catholic, Anglican, Uniting, Orthodox and other Christian; 'No religion' is not a category (see Religion). "
        "Ties go to the group listed first.", trad, categories=FAITH_CATEGORIES,
        national=national(largest(nat["faith_counts"])), domain=[0, len(FAITH_CATEGORIES) - 1],
        note="Self-reported affiliation; 'largest' can be a plurality of a small share of residents."))
    L.append(lens(
        "disasters", "hazards", "Disasters", "l-disasters", "🌪️", "DRFA activations since Sept 2017", "int", "linear",
        ["#14161f", "#2e2a4a", "#5b3466", "#93405f", "#cf6a4a", "#f4b860"], "bad", "nema_drfa_activations",
        f"Distinct Disaster Recovery Funding Arrangements activations (by AGRN) naming the SA2's Local Government "
        f"Area, disasters starting {drfa_window} (natural hazards only; suburb-level rows ignored). Each SA2 takes the "
        f"count of the LGA holding its centre point. {HEX_MEAN} "
        "Rounded to a whole number.",
        [None if v is None else int(round(v)) for v in spread(disasters, "float", "disasters")],
        note="An activation is an administrative decision that unlocks joint Commonwealth–state funding, not a "
        "measure of damage; state practice differs (NSW, Queensland and Victoria activate more often). Since "
        "September 2017 only."))
    for lid, key, name, icon, emoji, ramp, desc, note in (
        ("forest", "forest", "Forest", "l-forest", "🌲", ["#0b1f0f", "#14401c", "#1f6b2b", "#3a9443", "#7fc07a", "#d5efcd"],
         "Share of the hex's land with woody cover of 15% or more (DEA Land Cover 2025 level 4 codes 27–29), which "
         "includes open savanna woodland.", None),
        ("farmland", "crop", "Cropland", "l-farmland", "🚜", ["#141d05", "#2f4510", "#557019", "#84a02a", "#b8cf55", "#eef7b8"],
         "Share of the hex's land under cultivated vegetation: crops, plantations and orchards (DEA Land Cover 2025, "
         "codes 1–18, cultivated in most of 2021–2025).",
         "Grazing on native or sown pasture is not counted (DEA does not separate it), and that is most of "
         "Australia's farmland."),
        ("developed", "developed", "Built-up", "l-developed", "🏙️", ["#121218", "#2c2c3c", "#4b4b66", "#727294", "#a3a3c2", "#e2e2f0"],
         "Share of the hex's land that is artificial surface (DEA Land Cover 2025 code 93).", None)):
        pct = world["pct"][key]
        values = [round(pct[i] / 100, 2) if owner[i] >= 0 and world["cover"][i] else None for i in range(grid.size)]
        share = round(sum(pct[i] for i in land_cells) / len(land_cells) / 100, 3)
        L.append(lens(lid, "land", name, icon, emoji, "share of land", "pct", "linear", ramp, "neutral",
                      "dea_land_cover", desc, values, note=note, national=national(share, "map")))

    for l in L:
        if "domain" in l:
            continue
        nat = (l.get("national") or {}).get("value")
        l["domain"] = au_domain(l["values"], residents, l["scale"] == "log", nat, owner)
        l["description"] += DOMAIN_NOTE
    order = ["id", "group", "name", "icon", "emoji", "unit", "format", "scale", "domain", "ramp", "higher_is",
             "source", "description", "note", "estimate", "national", "categories", "values"]
    L = [{k: l[k] for k in order if k in l} for l in L]
    groups = [g for g in GROUPS if any(l["group"] == g["id"] for l in L)]
    write_web("lenses.json", {
        "vintage": f"Census 2021 (SA2) · ERP {year}",
        "method": METHOD.format(year=year, min=MIN_DENOMINATOR),
        "groups": groups, "lenses": L,
        "residents": {"values": residents, "year": int(year), "source": "abs_erp_regional", "estimate": True,
                      "rule": f"Estimated Resident Population at 30 June {year} of each SA2, shared among the hexes it "
                      "covers by its 7-point sample hits (an SA2 no point hits goes to the hex holding its ABS "
                      "centre point). An estimate (≈)."},
    })

    # --- counties.json (SA2 rows) ---------------------------------------------------------------------------------
    member = {g: c["id"] for c in cities for g in c.get("counties") or []}
    rows = []
    for k, s in enumerate(sa2):
        area = s["area_km2"]
        area_r = None if area is None else round(area, 2 if area < 10 else 1)
        pop = people[k]
        dens = None if not area or pop is None else density_round(pop / area)
        inc = vals[k]["income"]
        score, decile = seifa_sa2[k]
        rows.append([s["code"], s["name"], state_abbr(s), pop, area_r, dens, None if inc is None else round(inc),
                     member.get(s["code"]), placed["home"][k], score, decile])
    fields = [
        ("geoid", "SA2 code", "text", None, "neutral", "abs_sa2_2021", "ASGS 2021 Statistical Area Level 2 code."),
        ("name", "SA2", "text", None, "neutral", "abs_sa2_2021", "ABS SA2 name."),
        ("state", "State", "text", None, "neutral", "abs_sa2_2021",
         "Postal abbreviation of the SA2's state or territory (Jervis Bay: NSW)."),
        ("population", "People", "int", "people", "neutral", "abs_erp_regional",
         f"Estimated Resident Population at 30 June {year}."),
        ("land_km2", "Area", "km2", "km²", "neutral", "abs_sa2_2021",
         "ABS area (area_albers_sqkm): total area including inland water."),
        ("density", "Density", "float", "people / km²", "neutral", "abs_erp_regional", "population ÷ land_km2."),
        ("income", "Income", "usd", "A$ per year", "good", GCP,
         "Census 2021 median total household income, A$ per week × 52; null where the ABS publishes none."),
        ("cbsa", "City", "text", None, "neutral", "abs_m1_city_set",
         "The cities.json id (GCCSA or SUA) whose member SA2s include this one, or null."),
        ("cell", "Cell", "int", None, "neutral", "abs_sa2_2021",
         "The map cell holding the SA2's ABS centre point (moved to the nearest land cell of its state if water)."),
        ("irsd", "IRSD", "index", "IRSD score", "good", "abs_seifa_2021_sa2",
         "SEIFA 2021 IRSD score (higher = less disadvantaged); null where unscored."),
        ("irsd_decile", "IRSD decile", "int", "decile", "good", "abs_seifa_2021_sa2",
         "SEIFA 2021 IRSD decile within Australia (1 = most disadvantaged 10%)."),
    ]
    write_web("counties.json", {
        "vintage": f"Census 2021 · ERP {year}",
        "fields": [{"key": k, "label": lb, "format": f, "unit": u, "higher_is": h, "source": src, "description": d}
                   for k, lb, f, u, h, src, d in fields],
        "columns": [f[0] for f in fields],
        "rows": rows,
    })
    off = set(member) - set(codes)
    if off:
        print(f"    ! city member SA2s not mapped: {sorted(off)[:10]}")


def check(web_dir) -> list[tuple[str, str]]:
    """A per-lens summary (national value, domain, nulls on AU land); pipeline.check validates the AU M2 shape."""
    from pathlib import Path

    lp, wp = Path(web_dir) / "lenses.json", Path(web_dir) / "world.json"
    if not lp.exists() or not wp.exists():
        return [("NOTE", "lenses.json or world.json missing (pipeline.check reports it)")]
    doc, world = json.loads(lp.read_text()), json.loads(wp.read_text())
    if world.get("region") != "au" or not doc.get("lenses"):
        return [("NOTE", "no AU SA2 lenses in this build")]
    land = [i for i, o in enumerate(world["owner"]) if o >= 0]
    out = []
    for l in doc["lenses"]:
        nulls = sum(1 for i in land if l["values"][i] is None)
        nat = (l.get("national") or {}).get("value")
        out.append(("PASS", f"{l['id']}: national {nat}, domain {l['domain']}, {nulls} null of {len(land)} land cells"))
    return out
