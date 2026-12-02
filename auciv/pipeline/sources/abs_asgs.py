"""ABS ASGS 2021 boundaries from the ABS ArcGIS REST server (GeoJSON, simplified by the server).

See docs/AU_SOURCES.md "abs_ste_2021". SA2/LGA boundaries (M2) will join this module.
"""

from __future__ import annotations

import json

from ..core.geo import geojson_rings
from ..core.source import Source, SourceInfo

ABS_LICENCE = (
    "CC BY 4.0. © Commonwealth of Australia. Source: Australian Bureau of Statistics, Australian Statistical Geography Standard (ASGS) Edition 3, "
    "July 2021 – June 2026. Boundaries simplified and reprojected by auciv."
)
STE_URL = (
    "https://geo.abs.gov.au/arcgis/rest/services/ASGS2021/STE/MapServer/1/query?where=1%3D1"
    "&outFields=state_code_2021,state_name_2021,area_albers_sqkm&outSR=4326&maxAllowableOffset=0.02"
    "&geometryPrecision=3&f=geojson"
)
STE_FILE = "ste_2021_gen_0.02.geojson"

# Postal abbreviations (the analogue of US postal codes in URLs and labels); ABS has no abbreviation field.
STE_ABBR = {"1": "NSW", "2": "VIC", "3": "QLD", "4": "SA", "5": "WA", "6": "TAS", "7": "NT", "8": "ACT"}
OTHER_TERRITORIES = "9"
JERVIS_BAY_INTO = "1"  # Jervis Bay Territory (part of STE 9) is folded into NSW for ownership
# Rings of STE 9 inside this box are Jervis Bay Territory; Christmas, Cocos and Norfolk Islands lie far outside it.
JERVIS_BAY_BOX = (150.4, -35.3, 150.9, -34.9)
MIN_RING_AREA_DEG2 = 1e-6  # ~0.01 km²: server-side simplification leaves zero-area slivers


def ring_area(ring: list[tuple[float, float]]) -> float:
    """Unsigned shoelace area in the ring's own units (deg² here)."""
    return abs(sum(x0 * y1 - x1 * y0 for (x0, y0), (x1, y1) in zip(ring, ring[1:] + ring[:1]))) / 2


def clean_rings(rings: list[list[tuple[float, float]]]) -> tuple[list, int]:
    """Drop degenerate rings: fewer than 3 distinct points (4 with the closing point) or near-zero area."""
    keep = [r for r in rings if len(set(r)) >= 3 and ring_area(r) >= MIN_RING_AREA_DEG2]
    return keep, len(rings) - len(keep)


def in_box(ring, box) -> bool:
    w, s, e, n = box
    return all(w <= x <= e and s <= y <= n for x, y in ring)


def parse_ste(features: list[dict]) -> tuple[list[dict], dict]:
    """GeoJSON STE features → the 8 states/territories [{fips, abbr, name, area_km2, rings}] in code order.

    Drops rows without geometry and pseudo-areas ("Z" Outside Australia), drops degenerate rings, and folds Jervis Bay
    Territory (the STE 9 rings near 150.7°E 35.1°S) into NSW. Returns (states, stats)."""
    by_code, stats = {}, {"dropped_rows": [], "dropped_rings": 0, "jervis_bay_rings": 0}
    for f in features:
        p = f.get("properties") or {}
        code, geom = str(p.get("state_code_2021") or ""), f.get("geometry")
        if not geom or code not in STE_ABBR and code != OTHER_TERRITORIES:
            stats["dropped_rows"].append(f"{code} {p.get('state_name_2021')}")
            continue
        rings, dropped = clean_rings(geojson_rings(geom))
        stats["dropped_rings"] += dropped
        by_code[code] = {"name": p.get("state_name_2021"), "area_km2": p.get("area_albers_sqkm"), "rings": rings}
    other = by_code.pop(OTHER_TERRITORIES, None)
    if other:
        jbt = [r for r in other["rings"] if in_box(r, JERVIS_BAY_BOX)]
        stats["jervis_bay_rings"] = len(jbt)
        stats["dropped_rows"].append(f"{OTHER_TERRITORIES} {other['name']} (except Jervis Bay, folded into NSW)")
        if JERVIS_BAY_INTO in by_code:
            by_code[JERVIS_BAY_INTO]["rings"] += jbt
    missing = sorted(set(STE_ABBR) - set(by_code))
    if missing:
        raise ValueError(f"ABS STE response lacks states {missing}")
    states = [
        {"fips": c, "abbr": STE_ABBR[c], "name": by_code[c]["name"], "area_km2": by_code[c]["area_km2"],
         "rings": by_code[c]["rings"]}
        for c in sorted(STE_ABBR, key=int)
    ]
    return states, stats


class AbsSte2021(Source):
    info = SourceInfo(
        id="abs_ste_2021",
        title="ASGS 2021 States and Territories (generalised)",
        publisher="Australian Bureau of Statistics",
        homepage="https://www.abs.gov.au/statistics/standards/australian-statistical-geography-standard-asgs-edition-3",
        license=ABS_LICENCE,
        description="State and territory outlines (ASGS Edition 3, STE 2021, generalised layer STE_GEN), simplified by "
        "the ABS ArcGIS server to about 2 km and served as GeoJSON in lon/lat. Used to decide which state or territory "
        "each hex belongs to. Jervis Bay Territory (part of 'Other Territories') is counted with New South Wales; "
        "Christmas Island, Cocos (Keeling) Islands, Norfolk Island, Lord Howe and Macquarie Islands are off the map.",
        used_for=["Map: land vs. water", "State and territory borders"],
    )

    def fetch(self, force=False):
        self.download(STE_URL, STE_FILE, force=force)

    def process(self):
        doc = json.loads((self.raw_dir / STE_FILE).read_text(encoding="utf-8"))
        if "features" not in doc:
            raise ValueError(f"ABS STE response is not a FeatureCollection: {str(doc)[:200]}")
        states, stats = parse_ste(doc["features"])
        print(f"    {len(states)} states/territories; dropped rows {stats['dropped_rows']}; "
              f"{stats['dropped_rings']} degenerate rings; {stats['jervis_bay_rings']} Jervis Bay ring(s) → NSW")
        return {
            "vintage": "ASGS Edition 3 (2021), STE_GEN simplified to 0.02°",
            "_files": [STE_FILE],
            "states": states,
        }
