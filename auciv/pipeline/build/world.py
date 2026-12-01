"""The map itself: hex grid, land/water, relief, land cover, states, counties, rivers.

Also saves interim "_world" (grid + projection + per-cell state/county/water/cover)
so the other builders can drop their data onto the same hexes.

Two regions (pipeline/core/region.py): the US (Census outlines, NLCD 2021, counties) and Australia (ABS STE 2021,
DEA Land Cover 2025, cultivation by the 2021–2025 majority, with the Australian cover table and salt lakes; no small
areas until M2). Ownership, elevation, relief, water classes and rivers are the same code for both.
"""

from __future__ import annotations

import base64
import math
from collections import Counter

from ..core import region as regions
from ..core.geo import AlbersEllipsoid, Shape, ShapeIndex, ring_contains
from ..core.hexgrid import SQRT3, HexGrid
from ..core.store import load_interim, save_interim, write_web
from .au_sa2 import hex_county, place_sa2, sa2_people, sample_offsets, spread_weights, state_fips_of

# Geometry and inputs come from the active map region (pipeline/core/region.py: --region, env AUCIV_REGION, or
# pyproject [tool.auciv] region).
REGION = regions.active()
IS_AU = REGION.key == "au"
US_REQUIRES = ["census_boundaries", "natural_earth", "etopo", "nlcd"]
AU_REQUIRES = ["abs_ste_2021", "natural_earth_au", "etopo_au", "dea_land_cover", "abs_sa2_2021", "abs_erp_regional"]
REQUIRES = AU_REQUIRES if IS_AU else US_REQUIRES
PRODUCES = ["_world", "world.json"]

HEX_RADIUS_KM = REGION.hex_radius_km
MARGIN_KM = REGION.margin_km
CONUS_EXCLUDE = {"02", "15", "60", "66", "69", "72", "78"}  # AK, HI, territories

# Cell owner codes (besides state index >= 0)
WATER, FOREIGN = -1, -2

# --- tables (written to world.json so the frontend and Almanac read one definition) ---------

LAND, OCEAN, COAST, LAKE = range(4)
TIDAL_SEA_SHARE = 0.5  # share of ETOPO samples below 0 m that keeps a sea-centred hex as water
COAST_DEPTH_M = -200
LAND_RULE = {
    "us": "At least 4 of the hex's 7 sample points (centre + 6) fall on Census state or Natural Earth country outlines, "
    "unless the centre is sea and the ETOPO1 mean is at or below sea level, or at least half its ETOPO1 samples are "
    "(tidal bays such as the Chesapeake stay water).",
    "au": "At least 4 of the hex's 7 sample points (centre + 6) fall on ABS state and territory or Natural Earth country "
    "outlines (salt lakes count as land), unless the centre is sea and the ETOPO1 mean is at or below sea level, or at "
    "least half its ETOPO1 samples are (shallow bays stay water). A territory that wins no hex this way (the ACT) "
    "takes the land hex holding most of its sample points.",
}
WATER_TABLE = [
    {"id": LAND, "name": "Land", "rule": LAND_RULE[REGION.key]},
    {"id": OCEAN, "name": "Ocean", "color": "#1b4266", "rule": "Sea deeper than 200 m and not next to land."},
    {"id": COAST, "name": "Coast", "color": "#2d6d97", "rule": "Sea next to a land hex, or shallower than 200 m (ETOPO1 mean)."},
    {"id": LAKE, "name": "Lake", "color": "#3a80b0", "rule": "Water hex (most of its 7 sample points off land) with "
     "Natural Earth 1:50m lake points that outnumber sea points, or above sea level."
     + (" Salt lakes (Natural Earth 'Alkaline Lake') are land instead: see the Salt lake cover." if IS_AU else "")},
]

WATER_NOTE = (
    ("ABS 2021 state and territory outlines (simplified to ~2 km)" if IS_AU else "Census 1:20M state outlines")
    + " and Natural Earth 1:50m country and lake outlines don't meet exactly. A sea hex whose "
    "ETOPO1 mean is above sea level (and under half of its samples below it) becomes land when at least 4 of its 6 "
    f"neighbours are land, or when it touches both {'Australian' if IS_AU else 'US'} and foreign land; it takes the "
    "neighbours' majority owner. Narrow reservoirs that cover less than half a hex "
    "are land, and their river is drawn through them. Tidal bays stay water when the hex centre is sea and its "
    "ETOPO1 mean is at or below sea level or at least half of its ETOPO1 samples are. A sea hex's "
    "elevation is the mean of its ETOPO1 samples below sea level (its water depth)."
)

FLAT, HILLS, MOUNTAINS, PEAKS = range(4)
LAND_MIN_ALT_M = -100  # ETOPO samples below this inside a land hex are treated as sea floor
# Relief thresholds (metres) per region. Australia is old and worn (Kosciuszko 2,228 m): peaks stay unreachable, and
# the US mountain thresholds left only 33 of 4,748 Australian land hexes as mountains (Snowy Mountains, Victorian Alps,
# western Tasmania), so AU mountains start at a 200 m spread or a 1,000 m mean, which adds New England, the Barrington
# Tops, the Blue Mountains plateau edge, the Monaro and the Wet Tropics ranges. AU hills start at a 50 m spread: at the
# ~9 km ETOPO sampling the Hamersley and MacDonnell Ranges give 50–120 m (median 53 and 67), so the US 85 m left 58 of
# 70 Hamersley hexes flat, while the Nullarbor and Barkly plateaus stay under 35 m (90th percentile).
RELIEF_THRESHOLDS = {
    "us": {"hills_std": 85, "mountains_std": 260, "mountains_mean": 2300, "peaks_mean": 2700},
    "au": {"hills_std": 50, "mountains_std": 200, "mountains_mean": 1000, "peaks_mean": 2700},
}
RELIEF = RELIEF_THRESHOLDS[REGION.key]


def relief_table(t: dict, au: bool = IS_AU) -> list[dict]:
    mtn = f"Elevation standard deviation ≥ {t['mountains_std']:,} m"
    if t["mountains_mean"] < t["peaks_mean"]:
        mtn += f", or mean elevation ≥ {t['mountains_mean']:,} m"
    return [
        {"id": FLAT, "name": "Flat", "rule": f"Elevation standard deviation inside the hex under {t['hills_std']:,} m."},
        {"id": HILLS, "name": "Hills", "rule": f"Elevation standard deviation ≥ {t['hills_std']:,} m."},
        {"id": MOUNTAINS, "name": "Mountains", "rule": mtn + "."},
        {"id": PEAKS, "name": "Peaks", "rule": f"Mean elevation ≥ {t['peaks_mean']:,} m (alpine)."
         + (" None in Australia (highest point 2,228 m)." if au else "")},
    ]


RELIEF_TABLE = relief_table(RELIEF)
RELIEF_NOTE = (
    "From ETOPO1 samples (~9 km apart, about 20 per hex) with altitude ≥ -100 m, so bays and sea floor don't "
    "count; all samples are used if none qualify. Water hexes are always flat."
)

URBAN_MIN_PCT = 30
# id, key, name, colour, NLCD codes, rule. Ids are fixed by docs/DATA_CONTRACTS.md.
COVER = [
    (1, "forest_deciduous", "Deciduous forest", "#4f7a35", [41], "Forest (41+42+43) is the largest group and deciduous (41) the largest forest type."),
    (2, "forest_evergreen", "Conifer forest", "#2f5a3a", [42], "Forest is the largest group and evergreen (42) the largest forest type."),
    (3, "forest_mixed", "Mixed forest", "#43703f", [43], "Forest is the largest group and mixed (43) the largest forest type."),
    (4, "scrub", "Scrub & desert", "#c9b07a", [52], "Shrub/scrub (52) is the largest group: deserts, chaparral, sagebrush."),
    (5, "grassland", "Grassland", "#a9b35a", [71, 21], "Grassland/herbaceous (71) plus developed open space (21: lawns, parks) is the largest group."),
    (6, "pasture", "Pasture", "#8fb04e", [81], "Pasture/hay (81) is the largest group."),
    (7, "cropland", "Cropland", "#c2b84e", [82], "Cultivated crops (82) is the largest group."),
    (8, "wetland", "Wetland", "#4f8a6e", [90, 95], "Woody (90) plus emergent herbaceous (95) wetlands is the largest group."),
    (9, "urban", "Urban", "#8a8378", [22, 23, 24], f"Developed low/medium/high intensity (22+23+24) is ≥ {URBAN_MIN_PCT}% of the hex's land, whatever else is there."),
    (10, "barren", "Barren", "#bfae95", [31], "Barren land (31: rock, sand, playa) is the largest group."),
    (11, "ice", "Ice & snow", "#e8eef2", [12], "Perennial ice/snow (12) is the largest group."),
]
COVER_NOTE = (
    "From NLCD 2021 (~2 km pixels), sampled on a 2 km lattice inside each US hex (about 400 points). Open water (11) "
    "and no-data pixels are ignored; shares are of the remaining land points, rounded to whole percent, and the urban "
    "threshold is applied to the rounded developed share. NLCD covers only the lower 48, so foreign hexes (Canada, "
    "Mexico, the Caribbean) have cover 0 (none)."
)
# Groups competing for the dominant cover (urban is decided by its threshold first).
GROUPS = {
    "forest": (41, 42, 43), "scrub": (52,), "grassland": (71, 21), "pasture": (81,), "cropland": (82,),
    "wetland": (90, 95), "barren": (31,), "ice": (12,),
}
FOREST_ID = {41: 1, 42: 2, 43: 3}
GROUP_ID = {"scrub": 4, "grassland": 5, "pasture": 6, "cropland": 7, "wetland": 8, "barren": 10, "ice": 11}
URBAN_ID = 9
PCT = {
    "forest": (41, 42, 43), "crop": (82,), "pasture": (81,), "grass": (71, 21), "shrub": (52,),
    "wetland": (90, 95), "developed": (22, 23, 24),
}
NLCD_STEP_KM = 2.0

# --- Australian land cover (DEA Land Cover level 4; docs/DATA_CONTRACTS.md "Australian region") -----------------
AU_CROP = tuple(range(1, 19))
AU_GRASS = (21, 32, 33, 34, 35, 36)
AU_SCRUB = (30, 31, 95, 96)
AU_WETLAND = tuple(range(55, 93))
AU_BARREN = (94, 97)
AU_URBAN = (93,)
AU_WATER = tuple(range(98, 105))
DEA_NODATA = 255
SALT_PAN_ID = 6
AU_COVER = [
    (1, "forest_closed", "Closed forest", "#30573a", [27], "Forest (27+28+29) is the largest group and closed forest (27: woody cover over 65%) the largest forest type."),
    (2, "forest_open", "Open forest", "#5f7d45", [28], "Forest is the largest group and open forest (28: woody cover 40–65%) the largest forest type."),
    (3, "woodland", "Savanna woodland", "#88924a", [29], "Forest is the largest group and woodland (29: woody cover 15–40%) the largest forest type."),
    (4, "scrub", "Scrub & mallee", "#a8805a", list(AU_SCRUB), "Sparse and scattered woody vegetation (30, 31) plus sparsely vegetated ground (95, 96) is the largest group: mallee, mulga, saltbush."),
    (5, "grassland", "Grassland & spinifex", "#cc8d4c", list(AU_GRASS), "Natural herbaceous vegetation (21, 32–36) is the largest group: tussock and hummock grasslands (Mitchell grass, spinifex)."),
    (6, "salt_pan", "Salt lake", "#ece6dc", [], "The hex lies in a Natural Earth 1:10m salt lake (centre or at least 4 of its 7 sample points; Kati Thanda–Lake Eyre, Torrens, Gairdner, Frome, Amadeus, Barlee …) and, among its DEA points inside the lake, bare ground (94–97, counting the sparsely vegetated 95 and 96 that DEA gives most dry salt-lake beds) or water (98–104) is the largest group, water counted as a group."),
    (7, "cropland", "Cropland", "#e0c870", list(AU_CROP), "Cultivated vegetation (1–18, including sown pasture, plantations and orchards) is the largest group. A pixel counts as cultivated only if DEA classed it cultivated in most of the years 2021–2025 (otherwise it takes the matching natural class), so one flood or drought year does not paint farms in the outback."),
    (8, "wetland", "Wetland & mangrove", "#4f7f68", list(AU_WETLAND), "Natural aquatic vegetation (55–92: mangroves, saltmarsh, swamps) is the largest group."),
    (9, "urban", "Urban", "#8c8780", list(AU_URBAN), f"Artificial surface (93) is ≥ {URBAN_MIN_PCT}% of the hex's land, whatever else is there."),
    (10, "barren", "Bare ground", "#b9562f", list(AU_BARREN), "Natural bare surface (94, 97: rock, sand, red desert, dry lake beds) is the largest group."),
    (11, "ice", "Ice & snow (unused)", "#e8eef2", [], "Reserved: there is no perennial ice on the Australian mainland or Tasmania."),
]
AU_COVER_NOTE = (
    "From DEA Land Cover (Landsat Collection 3), calendar year 2025, level 4, resampled by the DEA web coverage service "
    "to 0.02° (~2 km) and sampled on a 2 km lattice inside each Australian hex (about 400 points). Water (98–104) and "
    "no-data pixels are ignored; shares are of the remaining land points, rounded to whole percent, and the urban "
    "threshold is applied to the rounded developed share. One year can be skewed by drought or flood, so whether a "
    "pixel's vegetation is cultivated or natural follows the majority of the years 2021–2025 (in 2025 DEA read the "
    "flooded Channel Country as cultivated); its lifeform and cover stay 2025's. DEA does not "
    "separate sown pasture from native grassland, so there is no pasture biome; plantations count as cropland. DEA "
    "covers only Australia, so foreign hexes (Papua New Guinea, Indonesia, Timor-Leste) have cover 0 (none)."
)
AU_GROUPS = {
    "forest": (27, 28, 29), "scrub": AU_SCRUB, "grassland": AU_GRASS, "cropland": AU_CROP,
    "wetland": AU_WETLAND, "barren": AU_BARREN,
}
AU_FOREST_ID = {27: 1, 28: 2, 29: 3}
AU_GROUP_ID = {"scrub": 4, "grassland": 5, "cropland": 7, "wetland": 8, "barren": 10}
AU_PCT = {
    "forest": (27, 28, 29), "crop": AU_CROP, "grass": AU_GRASS, "shrub": AU_SCRUB,
    "wetland": AU_WETLAND, "developed": AU_URBAN,
}
SALT_LAKE_FEATURECLA = "Alkaline Lake"
SALT_MIN_SAMPLES = 4  # of the 7 ownership sample points (or the centre alone)
# A salt lake at least this big (about 0.6 of a 25 km hex) that wins no hex by the 7-point test, because it straddles
# hexes (Lake Amadeus, Lake Carey), claims the hex holding most of its DEA points if the in-lake DEA test passes there.
SALT_CLAIM_MIN_KM2 = 1000
DEA_STEP_KM = 2.0

US_SPEC = {"urban": (22, 23, 24), "groups": GROUPS, "forest": FOREST_ID, "group_id": GROUP_ID}
AU_SPEC = {"urban": AU_URBAN, "groups": AU_GROUPS, "forest": AU_FOREST_ID, "group_id": AU_GROUP_ID}


def classify_relief(mean: float, std: float, t: dict = RELIEF) -> int:
    if mean >= t["peaks_mean"]:
        return PEAKS
    if std >= t["mountains_std"] or mean >= t["mountains_mean"]:
        return MOUNTAINS
    if std >= t["hills_std"]:
        return HILLS
    return FLAT


def is_valley_floor(samples: list) -> bool:
    """True when the lower 60% of a hex's land samples is flat lowland (within 60 m, under 400 m): the hex is mostly
    valley floor even if a range at its edge makes the whole hex's spread look hilly or mountainous."""
    if len(samples) < 6:
        return False
    v = sorted(samples)
    lo = v[: max(3, int(len(v) * 0.6))]
    return lo[-1] < 400 and lo[-1] - lo[0] < 60


def dominant_cover(counts: Counter, land: int, spec: dict = US_SPEC) -> int:
    """Cover id for a hex from its class counts (land = points that are not water or no-data)."""
    if not land:
        return 0
    if round(100 * sum(counts[c] for c in spec["urban"]) / land) >= URBAN_MIN_PCT:  # same rounding as pct.developed
        return URBAN_ID
    best, best_n = None, 0
    for g, codes in spec["groups"].items():  # dict order breaks ties
        n = sum(counts[c] for c in codes)
        if n > best_n:
            best, best_n = g, n
    if best is None:
        return 0  # only developed land below the urban threshold (or classes outside every group)
    if best == "forest":
        return spec["forest"][max(spec["forest"], key=lambda c: counts[c])]
    return spec["group_id"][best]


# The salt test's groups: DEA classes most dry salt-lake beds as 95/96 (sparsely / very sparsely vegetated natural
# surface), so for this test only they count as bare with 94 and 97, and scrub keeps just the woody 30 and 31.
SALT_BARE = (94, 95, 96, 97)
SALT_GROUPS = {**AU_GROUPS, "scrub": (30, 31), "barren": SALT_BARE, "water": AU_WATER}


def salt_pan_candidate(counts: Counter) -> bool:
    """True when bare ground (94–97, incl. sparsely vegetated 95/96) or water (98–104) is the largest DEA group of a
    hex, water counting as a group (the salt_pan rule's land-cover half; the other half is lying inside a Natural
    Earth salt lake)."""
    groups = SALT_GROUPS
    best, best_n = None, 0
    for g, codes in groups.items():
        n = sum(counts[c] for c in codes)
        if n > best_n:
            best, best_n = g, n
    return best in ("barren", "water")


def in_salt_lake(hits: list[bool]) -> bool:
    """hits: for the hex centre then its 6 other ownership sample points, whether each lies in a salt lake."""
    return bool(hits) and (hits[0] or sum(hits) >= SALT_MIN_SAMPLES)


def au_cover(counts: Counter, salt: bool, lake_counts: Counter | None = None) -> tuple[int, int]:
    """(cover id, land sample count) for an Australian land hex from its DEA level-4 counts; `salt` = it lies in a
    Natural Earth salt lake. `lake_counts`: the DEA counts of the hex's points inside the salt-lake polygon; the salt
    test uses them when there are any (a narrow lake such as Barlee fills only a third of a hex, and the shoreline's
    sparse grass and scrub would otherwise outvote the bare lake bed), else the whole hex's counts."""
    land = sum(n for code, n in counts.items() if code not in AU_WATER and code != DEA_NODATA)
    if salt and salt_pan_candidate(lake_counts if lake_counts and sum(lake_counts.values()) else counts):
        return SALT_PAN_ID, land
    return dominant_cover(counts, land, AU_SPEC), land


def ring_area(ring: list[tuple[float, float]]) -> float:
    """Shoelace area of a ring in map km² (equal-area projection)."""
    return abs(sum(x1 * y2 - x2 * y1 for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]))) / 2


def shape_area(rings: list[list[tuple[float, float]]]) -> float:
    """Area (km²) of a bag of rings under the even-odd rule: a ring inside an odd number of others is a hole."""
    total = 0.0
    for j, r in enumerate(rings):
        depth = sum(ring_contains(o, *r[0]) for k, o in enumerate(rings) if k != j)
        total += -ring_area(r) if depth % 2 else ring_area(r)
    return total


def claim_salt_lakes(cover: list[int], per_lake: list[dict[int, Counter]], areas: list[float]) -> list[tuple[int, int]]:
    """Big salt lakes that won no salt hex. per_lake[k] = {hex: DEA counts of its points inside lake k} (land hexes
    only); areas[k] in km². A lake of at least SALT_CLAIM_MIN_KM2 with no cover-6 hex among those it reaches gets
    the hex holding most of its points, if the salt DEA test passes on them. Changes `cover`; returns [(lake, hex)]."""
    claimed = []
    for k, hexes in enumerate(per_lake):
        if areas[k] < SALT_CLAIM_MIN_KM2 or not hexes or any(cover[i] == SALT_PAN_ID for i in hexes):
            continue
        i = max(hexes, key=lambda h: (sum(hexes[h].values()), -h))
        if salt_pan_candidate(hexes[i]):
            cover[i] = SALT_PAN_ID
            claimed.append((k, i))
    return claimed


def simplify(points: list[tuple[float, float]], min_km: float) -> list[tuple[float, float]]:
    out = [points[0]]
    for p in points[1:-1]:
        if math.dist(p, out[-1]) >= min_km:
            out.append(p)
    out.append(points[-1])
    return out


def clip_segment(p, q, w, h):
    """Liang–Barsky: the part of segment p→q inside [0,w]×[0,h], or None."""
    (x0, y0), (x1, y1) = p, q
    dx, dy = x1 - x0, y1 - y0
    t0, t1 = 0.0, 1.0
    for pk, qk in ((-dx, x0), (dx, w - x0), (-dy, y0), (dy, h - y0)):
        if pk == 0:
            if qk < 0:
                return None
            continue
        t = qk / pk
        if pk < 0:
            t0 = max(t0, t)
        else:
            t1 = min(t1, t)
        if t0 > t1:
            return None
    return (x0 + t0 * dx, y0 + t0 * dy), (x0 + t1 * dx, y0 + t1 * dy)


def clip_polyline(pts, w, h) -> list[list[tuple[float, float]]]:
    """Split a polyline into the pieces that lie inside the map rectangle."""
    pieces, cur = [], []
    for p, q in zip(pts, pts[1:]):
        seg = clip_segment(p, q, w, h)
        if seg is None:
            if len(cur) >= 2:
                pieces.append(cur)
            cur = []
            continue
        a, b = seg
        if cur and math.dist(cur[-1], a) < 1e-9:
            cur.append(b)
        else:
            if len(cur) >= 2:
                pieces.append(cur)
            cur = [a, b]
        if b != q:  # left the map inside this segment
            pieces.append(cur)
            cur = []
    if len(cur) >= 2:
        pieces.append(cur)
    return pieces


def land_runs(pts, is_land, step: float = 2.0) -> list[list[tuple[float, float]]]:
    """Split a projected polyline (densified every `step` km) into the runs whose points satisfy is_land."""
    runs, cur = [], []
    for k, (p, q) in enumerate(zip(pts, pts[1:])):
        n = max(1, math.ceil(math.dist(p, q) / step))
        for j in range(0 if k == 0 else 1, n + 1):
            t = j / n
            pt = (p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1]))
            if is_land(pt):
                cur.append(pt)
            else:
                if len(cur) >= 2:
                    runs.append(cur)
                cur = []
    if len(cur) >= 2:
        runs.append(cur)
    return runs


def join_lines(lines: list[list[tuple[float, float]]], tol: float = 0.5) -> list[list[tuple[float, float]]]:
    """Greedily join polylines whose ends meet (within `tol` km), reversing pieces as needed."""
    lines = [list(l) for l in lines]
    joined = True
    while joined:
        joined = False
        for a in range(len(lines)):
            for b in range(len(lines)):
                if a == b or not lines[a] or not lines[b]:
                    continue
                la, lb = lines[a], lines[b]
                for la2, lb2 in ((la, lb), (la, lb[::-1]), (la[::-1], lb), (la[::-1], lb[::-1])):
                    if math.dist(la2[-1], lb2[0]) <= tol:
                        lines[a] = la2 + lb2[1:]
                        lines[b] = []
                        joined = True
                        break
        lines = [l for l in lines if l]
    return lines


def hex_lattice(radius: float, step: float) -> list[tuple[float, float]]:
    """Offsets of a square lattice (spacing `step`) that fall inside a pointy-top hex."""
    half_w = SQRT3 / 2 * radius
    n = int(radius // step) + 1
    out = []
    for iy in range(-n, n + 1):
        for ix in range(-n, n + 1):
            x, y = (ix + 0.5) * step, (iy + 0.5) * step
            if abs(x) <= half_w and abs(y) <= radius - abs(x) / SQRT3:
                out.append((x, y))
    return out


def majority(values: list, centre) -> object:
    """Most common value; ties go to `centre` if it is among the tied, else to the first seen."""
    counts = Counter(values)
    top = max(counts.values())
    tied = [v for v in counts if counts[v] == top]
    return centre if centre in tied else tied[0]


def claim_small_states(owner: list[int], water: list[int], state_points: list[Counter]) -> list[tuple[int, int]]:
    """A state or territory that owns no hex after the majority vote (the ACT: ~1.5 hexes of area, outvoted by NSW)
    takes the land hex holding most of its 7-point samples, unless that hex is its owner's only one. Changes `owner`
    in place; returns [(state, cell)]. Used for Australia only (the US map keeps DC without a hex)."""
    owned = Counter(o for o in owner if o >= 0)
    claimed = []
    for s, pts in enumerate(state_points):
        if owned[s]:
            continue
        for i, _ in sorted(pts.items(), key=lambda kv: (-kv[1], kv[0])):
            if water[i] == LAND and (owner[i] < 0 or owned[owner[i]] > 1):
                if owner[i] >= 0:
                    owned[owner[i]] -= 1
                owner[i] = s
                owned[s] += 1
                claimed.append((s, i))
                break
    return claimed


def load_inputs() -> dict:
    """The region's inputs in one shape: states [{fips, abbr, name, rings}], counties, ne, etopo, cover raster."""
    if IS_AU:
        ste = load_interim("abs_ste_2021")
        ne = load_interim("natural_earth_au")
        return {"states": ste["states"], "counties": [], "ne": ne, "etopo": load_interim("etopo_au"),
                "dea": load_interim("dea_land_cover"), "sa2": load_interim("abs_sa2_2021")["sa2"],
                "erp": load_interim("abs_erp_regional")}
    bounds = load_interim("census_boundaries")
    states = [s for s in bounds["states"] if s["fips"] not in CONUS_EXCLUDE]
    states.sort(key=lambda s: s["name"])
    counties = [c for c in bounds["counties"] if c["state_fips"] not in CONUS_EXCLUDE]
    counties.sort(key=lambda c: c["geoid"])
    return {"states": states, "counties": counties, "ne": load_interim("natural_earth"), "etopo": load_interim("etopo")}


def nlcd_cover(grid, proj, owner) -> tuple[list[int], dict]:
    """US: cover ids and pct shares from the NLCD 2021 raster (EPSG:5070)."""
    nlcd = load_interim("nlcd")
    albers = AlbersEllipsoid(**REGION.ellipsoid)  # NLCD is in EPSG:5070 (the US region's raster CRS)
    rows, legend = nlcd["rows"], nlcd["legend"]
    x0, dx, y0, dy = nlcd["x0"], nlcd["dx"], nlcd["y0"], nlcd["dy"]
    ncols, nrows = nlcd["cols"], len(rows)
    lattice = hex_lattice(HEX_RADIUS_KM, NLCD_STEP_KM)
    cover = [0] * grid.size
    pct = {k: [0] * grid.size for k in PCT}
    no_cover = 0
    for i in range(grid.size):
        if owner[i] < 0:
            continue
        cx, cy = grid.center(*grid.col_row(i))
        counts: Counter = Counter()
        for ox, oy in lattice:
            ex, ey = albers(*proj.inverse(cx + ox, cy + oy))
            c, r = round((ex - x0) / dx), round((ey - y0) / dy)
            if 0 <= c < ncols and 0 <= r < nrows:
                counts[rows[r][c]] += 1
        counts = Counter({legend[ch]: n for ch, n in counts.items()})
        land = sum(n for code, n in counts.items() if code not in (0, 11))
        cover[i] = dominant_cover(counts, land)
        if not land:
            no_cover += 1
            continue
        for k, codes in PCT.items():
            pct[k][i] = round(100 * sum(counts[c] for c in codes) / land)
    print(f"    {len(lattice)} NLCD points per hex; {no_cover} US hexes without land-cover samples")
    return cover, pct


def dea_cover(grid, proj, owner, dea: dict, salt_hits: list[list[bool]], salt_idx=None,
              salt_areas: list[float] | None = None) -> tuple[list[int], dict]:
    """AU: cover ids and pct shares from the DEA Land Cover level-4 mosaic (lon/lat, 0.02°), plus the salt_pan rule
    (`salt_idx`: the salt-lake ShapeIndex, so a salt hex's test uses only its DEA points inside the lake;
    `salt_areas`: each salt lake's km², for claim_salt_lakes)."""
    rows = [base64.b64decode(r) for r in dea["rows"]]
    x0, dx, y0, dy = dea["x0"], dea["dx"], dea["y0"], dea["dy"]
    ncols, nrows = dea["cols"], len(rows)
    lattice = hex_lattice(HEX_RADIUS_KM, DEA_STEP_KM)
    cover = [0] * grid.size
    pct = {k: [0] * grid.size for k in AU_PCT}
    no_cover, unmapped = 0, Counter()
    per_lake: list[dict[int, Counter]] = [{} for _ in (salt_areas or [])]
    grouped = {c for codes in AU_PCT.values() for c in codes} | set(AU_BARREN) | set(AU_WATER) | {DEA_NODATA}
    for i in range(grid.size):
        if owner[i] < 0:
            continue
        cx, cy = grid.center(*grid.col_row(i))
        counts: Counter = Counter()
        lake_counts: Counter = Counter()
        salt = in_salt_lake(salt_hits[i])
        near = salt_idx is not None and any(salt_hits[i])  # any of the 7 points in a salt lake
        for ox, oy in lattice:
            lon, lat = proj.inverse(cx + ox, cy + oy)
            c, r = round((lon - x0) / dx), round((lat - y0) / dy)
            if 0 <= c < ncols and 0 <= r < nrows:
                code = rows[r][c]
                counts[code] += 1
                if near and (k := salt_idx.locate(cx + ox, cy + oy)) >= 0:
                    if salt:
                        lake_counts[code] += 1
                    if per_lake:
                        per_lake[k].setdefault(i, Counter())[code] += 1
        unmapped.update({k: v for k, v in counts.items() if k not in grouped})
        cover[i], land = au_cover(counts, salt, lake_counts)
        if not land:
            no_cover += 1
            continue
        for k, codes in AU_PCT.items():
            pct[k][i] = round(100 * sum(counts[c] for c in codes) / land)
    if per_lake:
        claimed = claim_salt_lakes(cover, per_lake, salt_areas)
        print(f"    {len(claimed)} big salt lakes with no hex claimed one: {claimed}")
    print(f"    {len(lattice)} DEA points per hex; {no_cover} Australian hexes without land samples; "
          f"codes outside the cover table: {dict(unmapped.most_common(8)) or 'none'}")
    return cover, pct


def build() -> None:
    inp = load_inputs()
    states, counties, ne, etopo = inp["states"], inp["counties"], inp["ne"], inp["etopo"]

    # Projection: the region's fixed lon/lat box, or (US) the state outlines, plus the margin.
    if REGION.bbox:
        proj, width, height = REGION.fit_bbox()
    else:
        proj, width, height = REGION.fit(pt for s in states for ring in s["rings"] for pt in ring)
    grid = HexGrid.covering(width, height, HEX_RADIUS_KM)
    print(f"    region {REGION.key} ({REGION.crs} parameters): grid {grid.cols}×{grid.rows} = {grid.size} hexes of {HEX_RADIUS_KM:g} km")

    def shape(rings):
        return Shape([[proj(lon, lat) for lon, lat in r] for r in rings])

    state_idx = ShapeIndex([shape(s["rings"]) for s in states])
    county_idx = ShapeIndex([shape(c["rings"]) for c in counties], cell_km=60)
    foreign_idx = ShapeIndex([shape(c["rings"]) for c in ne["countries"]], cell_km=200)
    # Australia: salt lakes ("Alkaline Lake") are land (cover salt_pan), not lake water; permanent lakes stay water.
    is_salt = [IS_AU and l.get("featurecla") == SALT_LAKE_FEATURECLA for l in ne["lakes"]]
    lake_idx = ShapeIndex([shape(l["rings"]) for l, salt in zip(ne["lakes"], is_salt) if not salt])
    salt_shapes = [shape(l["rings"]) for l, salt in zip(ne["lakes"], is_salt) if salt]
    salt_idx = ShapeIndex(salt_shapes)
    salt_areas = [shape_area(sh.rings) for sh in salt_shapes]
    if IS_AU:
        print(f"    {sum(is_salt)} Natural Earth salt lakes (land), {len(is_salt) - sum(is_salt)} permanent lakes (water)")

    # --- elevation statistics per hex (land samples and all samples) -----------------------------
    stats_all = [[0, 0.0, 0.0] for _ in range(grid.size)]
    stats_land = [[0, 0.0, 0.0] for _ in range(grid.size)]
    samples_land = [[] for _ in range(grid.size)]  # land altitudes, for the peak height and the valley-floor test
    below_sea = [0] * grid.size  # ETOPO samples below 0 m ...
    below_sum = [0.0] * grid.size  # ... and their altitude sum
    for lat, lon, alt in zip(etopo["lat"], etopo["lon"], etopo["alt"]):
        i = grid.cell_at(*proj(lon, lat))
        if i < 0:
            continue
        if alt < 0:
            below_sea[i] += 1
            below_sum[i] += alt
        for st in (stats_all[i], stats_land[i]) if alt >= LAND_MIN_ALT_M else (stats_all[i],):
            st[0] += 1
            st[1] += alt
            st[2] += alt * alt
        if alt >= LAND_MIN_ALT_M:
            samples_land[i].append(alt)

    def sea_share(i):
        return below_sea[i] / stats_all[i][0] if stats_all[i][0] else 0.0

    def mean_std(st):
        n, s1, s2 = st
        if not n:
            return None, None
        m = s1 / n
        return m, math.sqrt(max(0.0, s2 / n - m * m))

    # --- ownership: majority of 7 sample points --------------------------------------------------
    # The centre plus six points 60% of the way to each corner. Each point is lake, a state, foreign
    # land or other water; the majority decides (the centre breaks ties). All seven also give an
    # area-weighted county mix for lenses.
    offsets = sample_offsets(HEX_RADIUS_KM)  # shared with build/au_sa2.py (SA2 samples)
    owner = [WATER] * grid.size
    water = [OCEAN] * grid.size
    salt_hits: list[list[bool]] = [[] for _ in range(grid.size)]  # per sample point: inside a salt lake (AU)
    state_points: list[Counter] = [Counter() for _ in states]  # per state: {cell: its sample points there}
    for i in range(grid.size):
        cx, cy = grid.center(*grid.col_row(i))
        kinds = []
        for dx, dy in offsets:
            x, y = cx + dx, cy + dy
            if IS_AU:
                salt_hits[i].append(salt_idx.locate(x, y) >= 0)
            if lake_idx.locate(x, y) >= 0:
                kinds.append("lake")
            elif (s := state_idx.locate(x, y)) >= 0:
                kinds.append(s)
                state_points[s][i] += 1
            elif foreign_idx.locate(x, y) >= 0:
                kinds.append(FOREIGN)
            else:
                kinds.append("sea")
        land = [k for k in kinds if not isinstance(k, str)]
        m_all, _ = mean_std(stats_all[i])
        # Tidal bays (Chesapeake, Mobile, Biscayne, Puget Sound) are narrower than half a hex; keep them
        # water when the centre is sea and the hex is mostly at or below sea level in ETOPO1.
        tidal = kinds[0] == "sea" and m_all is not None and (m_all <= 0 or sea_share(i) >= TIDAL_SEA_SHARE)
        if len(land) * 2 > len(kinds) and not tidal:
            us = [k for k in land if k >= 0]
            n_foreign = len(land) - len(us)
            if len(us) > n_foreign or (len(us) == n_foreign and kinds[0] != FOREIGN):
                owner[i] = majority(us, kinds[0])
            else:
                owner[i] = FOREIGN
            water[i] = LAND
        else:
            wet = [k for k in kinds if isinstance(k, str)]
            # Points in neither the lake nor the land outlines are usually sea, but next to a lake they are
            # mostly gaps between the two datasets' shorelines, so a lake hex needs only to be above sea level.
            above_sea = m_all is not None and m_all > 0
            lakeish = "lake" in wet and (above_sea or majority(wet, kinds[0] if kinds[0] in wet else "lake") == "lake")
            water[i] = LAKE if lakeish else OCEAN

    # Sliver fix: the land outlines and Natural Earth (1:50m) don't meet exactly, leaving water hexes on land along
    # borders (the 49th parallel, the Rio Grande). A non-lake water hex whose ETOPO mean is above sea level becomes
    # land if at least 4 of its neighbours are land, or if it touches both home and foreign land. It takes its land
    # neighbours' majority owner.
    slivers = []
    for i in range(grid.size):
        if water[i] != OCEAN:
            continue
        m, _ = mean_std(stats_all[i])
        land_nb = [owner[j] for j in grid.neighbours(i) if water[j] == LAND]
        border = FOREIGN in land_nb and any(o >= 0 for o in land_nb)
        if m is not None and m > 0 and sea_share(i) < TIDAL_SEA_SHARE and (len(land_nb) >= 4 or border):
            slivers.append((i, Counter(land_nb).most_common(1)[0][0]))
    for i, o in slivers:
        owner[i], water[i] = o, LAND
    print(f"    {len(slivers)} sliver water hexes turned into land: {[i for i, _ in slivers]}")
    if IS_AU:
        for s, i in claim_small_states(owner, water, state_points):
            print(f"    {states[s]['abbr']} won no hex by majority; it takes hex {i} (most of its sample points)")

    # --- counties for US cells (none in AU until M2) ---------------------------------------------
    county = [-1] * grid.size
    county_samples: list[list[int]] = [[] for _ in range(grid.size)]
    if counties:
        for i in range(grid.size):
            if owner[i] >= 0:
                cx, cy = grid.center(*grid.col_row(i))
                county_samples[i] = [county_idx.locate(cx + dx, cy + dy) for dx, dy in offsets]
        # Hexes whose seven points all miss the county polygons (e.g. reclaimed slivers) borrow the most
        # common county of their same-state neighbours for the centre sample.
        borrowed = 0
        for i in range(grid.size):
            smp = county_samples[i]
            if smp and max(smp) < 0:
                nb = [k for j in grid.neighbours(i) if owner[j] == owner[i] for k in county_samples[j] if k >= 0]
                if nb:
                    smp[0] = Counter(nb).most_common(1)[0][0]
                    borrowed += 1
        # The hex's county must lie in its owner state (majority ownership can differ from the centre point):
        # the centre if it does, else the most common in-state sample, else any sample. county_samples keep
        # every point, so lenses still area-weight across state lines.
        county_state = [c["state_fips"] for c in counties]
        off_state = 0
        for i, smp in enumerate(county_samples):
            valid = [k for k in smp if k >= 0]
            if not valid:
                continue
            same = [k for k in valid if county_state[k] == states[owner[i]]["fips"]]
            pool = same or valid
            county[i] = smp[0] if smp[0] in pool else Counter(pool).most_common(1)[0][0]
            off_state += not same
        print(f"    {borrowed} hexes borrowed a neighbour's county; {off_state} have no county in their own state")
    elif IS_AU:  # SA2s (docs/DATA_CONTRACTS.md "AU M2"): county = the SA2 giving the cell the most residents, or -1
        placed = place_sa2(grid, proj, owner, [s["fips"] for s in states], inp["sa2"], width, height)
        counties = [{"geoid": s["code"], "name": s["name"]} for s in placed["sa2"]]
        county_samples = placed["samples"]
        people = sa2_people([c["geoid"] for c in counties], inp["erp"])
        county = hex_county(county_samples, spread_weights(county_samples, placed["home"], people), owner,
                            [state_fips_of(s) for s in placed["sa2"]], [s["fips"] for s in states])
        print(f"    {len(counties)} SA2s; excluded (off the map) {', '.join(placed['excluded'])}")
    else:
        print("    no small areas for this region (county = -1 everywhere, counties = [])")

    # --- elevation, water depth classes and relief -------------------------------------------------
    elev = [0] * grid.size
    relief = [FLAT] * grid.size
    elev_max = [0] * grid.size  # highest land sample (m): snow on high ranges whose mean is held down by valleys
    valley_floor = 0
    no_elev = 0
    for i in range(grid.size):
        if water[i] == LAND:
            m, sd = mean_std(stats_land[i])
            if m is None:
                m, sd = mean_std(stats_all[i])
                m = None if m is None else max(m, 0.0)
            if m is None:
                no_elev += 1
                continue  # elev 0, flat
            elev[i] = round(m)
            relief[i] = classify_relief(max(m, 0.0), sd)
            if relief[i] in (HILLS, MOUNTAINS) and is_valley_floor(samples_land[i]):
                relief[i] -= 1  # mostly flat lowland with a range at one edge (the Central Valley's rim)
                valley_floor += 1
            if samples_land[i]:
                elev_max[i] = max(0, round(max(samples_land[i])))
        else:
            m, _ = mean_std(stats_all[i])
            if m is None:
                no_elev += 1
                elev[i] = -4000  # outside the elevation window: assume deep ocean
            elif water[i] != LAKE and below_sea[i]:
                elev[i] = round(below_sum[i] / below_sea[i])  # sea: mean depth of the samples under water
            else:
                elev[i] = min(round(m), 0)
            if water[i] == OCEAN:
                near_land = any(water[j] == LAND for j in grid.neighbours(i))
                water[i] = COAST if near_land or elev[i] > COAST_DEPTH_M else OCEAN
    print(f"    {no_elev} hexes without elevation samples; {valley_floor} valley-floor hexes eased one relief class")
    home = [i for i in range(grid.size) if owner[i] >= 0]
    print(f"    relief of {len(home)} home land hexes: {dict(sorted(Counter(relief[i] for i in home).items()))}")

    # --- land cover ------------------------------------------------------------------------------
    if IS_AU:
        cover, pct = dea_cover(grid, proj, owner, inp["dea"], salt_hits, salt_idx, salt_areas)
    else:
        cover, pct = nlcd_cover(grid, proj, owner)
    print(f"    cover ids of home land hexes: {dict(sorted(Counter(cover[i] for i in home).items()))}")

    # --- rivers ----------------------------------------------------------------------------------
    # Lake centerlines are kept only where they cross land hexes (reservoirs narrower than half a hex,
    # e.g. Lake Sakakawea or Lake Mead), so rivers don't stop in the middle of land; over water hexes they go.
    def on_land(pt):
        c = grid.cell_at(*pt)
        return c >= 0 and water[c] == LAND

    by_river: dict[tuple, list] = {}
    for r in ne["rivers"]:
        if r["rank"] > 8:
            continue
        line = [proj(lon, lat) for lon, lat in r["line"]]
        if (r.get("featurecla") or "").startswith("Lake Centerline"):
            parts = [run for p in clip_polyline(line, width, height) for run in land_runs(p, on_land)]
        else:
            parts = clip_polyline(line, width, height)
        by_river.setdefault((r["name"], r["rank"]), []).extend(parts)
    rivers = []
    for (name, rank), parts in by_river.items():
        for piece in join_lines(parts):
            if sum(math.dist(a, b) for a, b in zip(piece, piece[1:])) < 1.0:
                continue  # a corner clipped down to nothing
            pts = simplify(piece, 4.0)
            if len(pts) >= 2:
                rivers.append({"name": name, "rank": rank, "pts": [round(v, 1) for p in pts for v in p]})

    if IS_AU:
        cover_table = [{"id": 0, "key": "none", "name": "None", "rule": "Water, foreign land, or no DEA land pixels."}] + [
            {"id": cid, "key": key, "name": name, "color": color, "dea": codes, "rule": rule}
            for cid, key, name, color, codes, rule in AU_COVER
        ]
    else:
        cover_table = [{"id": 0, "key": "none", "name": "None", "rule": "Water, foreign land, or no NLCD land pixels."}] + [
            {"id": cid, "key": key, "name": name, "color": color, "nlcd": codes, "rule": rule}
            for cid, key, name, color, codes, rule in COVER
        ]
    tables = {
        "water": WATER_TABLE,
        "relief": RELIEF_TABLE,
        "cover": cover_table,
        "notes": {"water": WATER_NOTE, "relief": RELIEF_NOTE, "cover": AU_COVER_NOTE if IS_AU else COVER_NOTE},
    }
    states_out = [{"fips": s["fips"], "abbr": s["abbr"], "name": s["name"]} for s in states]
    write_web(
        "world.json",
        {
            "version": 2,
            "region": REGION.key,
            "grid": grid.to_dict(),
            "width": round(width, 1),
            "height": round(height, 1),
            "margin": MARGIN_KM,
            "projection": REGION.projection_json(proj),
            "owner": owner,
            "county": county,
            "elev": elev,
            "elev_max": elev_max,
            "water": water,
            "relief": relief,
            "cover": cover,
            "pct": pct,
            "tables": tables,
            "states": states_out,
            "counties": [{"geoid": c["geoid"], "name": c["name"]} for c in counties],
            "rivers": rivers,
        },
    )
    save_interim(
        "_world",
        {
            "region": REGION.key,
            "grid": grid.to_dict(),
            "projection": proj.to_dict(),
            "owner": owner,
            "county": county,
            "county_samples": county_samples,
            "states": [s["fips"] for s in states],
            "counties": [c["geoid"] for c in counties],
            "water": water,
            "cover": cover,
            "pct": pct,
        },
    )
