"""ABS ASGS 2021 small areas from the ABS ArcGIS REST server: SA2 outlines and points (the lens unit) and LGA
outlines (to give each SA2 its LGA's disaster count).

See docs/AU_SOURCES.md "abs_sa2_2021", "abs_lga_2021" and "Method: SA2 → hex"; DATA_CONTRACTS.md "AU M2".
"""

from __future__ import annotations

import json
import re
import urllib.parse

from ..core.geo import geojson_rings
from ..core.source import Source, SourceInfo
from ._abs_m1_urls import ARCGIS
from .abs_asgs import ABS_LICENCE, clean_rings

SA2_COUNT_MAX = 2600  # 2,473 rows in ASGS 2021 (incl. pseudo-SA2s); pages below are sized from this
SA2_GEN_PAGE = 500
SA2_PT_PAGE = 2000
PSEUDO_SA2 = re.compile(r"^\d{5}9[47]99$|^Z+$")  # x9499 No usual address, x9799 Migratory - Offshore - Shipping


def _query(service: str, layer: int, fields: str, offset: int, count: int, simplify: float | None) -> str:
    q = {"where": "1=1", "outFields": fields, "outSR": "4326", "orderByFields": fields.split(",")[0],
         "resultOffset": str(offset), "resultRecordCount": str(count), "f": "geojson"}
    if simplify:
        q.update(maxAllowableOffset=str(simplify), geometryPrecision="4")
    return f"{ARCGIS}{service}/MapServer/{layer}/query?" + urllib.parse.urlencode(q)


SA2_FIELDS = "sa2_code_2021,sa2_name_2021,state_code_2021,area_albers_sqkm"
SA2_GEN = [(f"sa2_gen_2021_{o:04d}.geojson", _query("SA2", 1, SA2_FIELDS, o, SA2_GEN_PAGE, 0.005))
           for o in range(0, SA2_COUNT_MAX, SA2_GEN_PAGE)]
SA2_PT = [(f"sa2_pt_2021_{o:04d}.geojson", _query("SA2", 2, "sa2_code_2021,sa2_name_2021,state_code_2021", o,
                                                   SA2_PT_PAGE, None))
          for o in range(0, SA2_COUNT_MAX, SA2_PT_PAGE)]
LGA_FILE = "lga_gen_2021.geojson"
LGA_URL = _query("LGA", 1, "lga_code_2021,lga_name_2021,state_code_2021,area_albers_sqkm", 0, 1000, 0.01)


def _features(path) -> list[dict]:
    doc = json.loads(path.read_text(encoding="utf-8"))
    if "features" not in doc:
        raise ValueError(f"{path.name}: not a FeatureCollection: {str(doc)[:200]}")
    return doc["features"]  # exceededTransferLimit only says more pages follow; pages are counted in process()


def parse_sa2(gen: list[dict], pts: list[dict]) -> tuple[list[dict], list[str]]:
    """SA2_GEN + SA2_PT features → [{code, name, ste, area_km2, pt: [lon, lat], rings}] in code order, real SA2s only.

    Pseudo-SA2s and rows with no geometry or no point are dropped (returned as the second value)."""
    point = {}
    for f in pts:
        p, g = f.get("properties") or {}, f.get("geometry") or {}
        coords = g.get("coordinates")
        if g.get("type") == "MultiPoint" and coords:
            coords = coords[0]
        if coords:
            point[str(p["sa2_code_2021"])] = [round(coords[0], 5), round(coords[1], 5)]
    out, dropped = [], []
    for f in gen:
        p, geom = f.get("properties") or {}, f.get("geometry")
        code = str(p.get("sa2_code_2021"))
        rings = clean_rings(geojson_rings(geom))[0] if geom else []
        if PSEUDO_SA2.match(code) or not rings or code not in point:
            dropped.append(f"{code} {p.get('sa2_name_2021')}")
            continue
        out.append({"code": code, "name": p["sa2_name_2021"], "ste": str(p["state_code_2021"]),
                    "area_km2": p.get("area_albers_sqkm"), "pt": point[code], "rings": rings})
    out.sort(key=lambda s: s["code"])
    return out, dropped


class AbsSa2_2021(Source):
    info = SourceInfo(
        id="abs_sa2_2021",
        title="ASGS 2021 Statistical Areas Level 2 (outlines and points)",
        publisher="Australian Bureau of Statistics",
        homepage="https://www.abs.gov.au/statistics/standards/australian-statistical-geography-standard-asgs-edition-3",
        license=ABS_LICENCE,
        description="The 2,454 Statistical Areas Level 2 of ASGS Edition 3 (2021): generalised outlines (SA2_GEN, "
        "simplified by the ABS server to about 0.5 km) and one representative point each (SA2_PT), with names and "
        "ABS areas (area_albers_sqkm, total area including inland water), in lon/lat. Each map hex is sampled at 7 "
        "points; an SA2 that no point hits is placed at its representative point. Pseudo-SA2s with no geometry "
        "('No usual address', 'Migratory - Offshore - Shipping') are left out, as are SA2s off the map (Christmas "
        "Island, Cocos (Keeling) Islands, Norfolk Island, Lord Howe Island).",
        used_for=["Lenses: how SA2 figures are placed on hexes", "Hex residents and density",
                  "Member SA2 table: names, areas"],
    )

    def fetch(self, force=False):
        for name, url in SA2_GEN + SA2_PT:
            self.download(url, name, force=force)

    def process(self):
        gen_pages = [_features(self.raw_dir / name) for name, _ in SA2_GEN]
        pt_pages = [_features(self.raw_dir / name) for name, _ in SA2_PT]
        for pages, size in ((gen_pages, SA2_GEN_PAGE), (pt_pages, SA2_PT_PAGE)):
            n = [len(p) for p in pages]
            k = next((i for i, m in enumerate(n) if m < size), len(n))  # the first short page ends the data
            if k == len(n) or any(n[k + 1:]):  # all pages full (more may exist), or data after a short page
                raise ValueError(f"SA2 pages are incomplete ({[len(p) for p in pages]}, page size {size})")
        gen = [f for p in gen_pages for f in p]
        pts = [f for p in pt_pages for f in p]
        sa2, dropped = parse_sa2(gen, pts)
        print(f"    {len(gen)} SA2_GEN rows, {len(pts)} SA2_PT rows → {len(sa2)} SA2s; dropped {len(dropped)}: "
              f"{', '.join(dropped)}")
        return {"vintage": "ASGS Edition 3 (2021): SA2_GEN (simplified to 0.005°) and SA2_PT",
                "_files": [n for n, _ in SA2_GEN + SA2_PT], "sa2": sa2}


class AbsLga2021(Source):
    info = SourceInfo(
        id="abs_lga_2021",
        title="ASGS 2021 Local Government Areas (outlines)",
        publisher="Australian Bureau of Statistics",
        homepage="https://www.abs.gov.au/statistics/standards/australian-statistical-geography-standard-asgs-edition-3",
        license=ABS_LICENCE,
        description="Local Government Area outlines (ASGS Edition 3 non-ABS structures, LGA 2021, layer LGA_GEN), "
        "simplified by the ABS server to about 1 km, in lon/lat. Each SA2 takes the disaster count of the LGA that "
        "holds its representative point.",
        used_for=["Lenses: Disasters (SA2 → LGA)"],
    )

    def fetch(self, force=False):
        self.download(LGA_URL, LGA_FILE, force=force)

    def process(self):
        lgas = []
        for f in _features(self.raw_dir / LGA_FILE):
            p, geom = f.get("properties") or {}, f.get("geometry")
            rings = clean_rings(geojson_rings(geom))[0] if geom else []
            if rings:
                lgas.append({"code": str(p["lga_code_2021"]), "name": p["lga_name_2021"],
                             "ste": str(p["state_code_2021"]), "rings": rings})
        lgas.sort(key=lambda r: r["code"])
        print(f"    {len(lgas)} LGAs with geometry")
        return {"vintage": "ASGS Edition 3 (2021): LGA_GEN (simplified to 0.01°)", "_files": [LGA_FILE],
                "lga": lgas}
