"""ABS ASGS 2021 Urban Centre and Locality points and the M1 cities' GCCSA/SUA outlines (ABS ArcGIS REST server).

See docs/AU_SOURCES.md "abs_place_points". A city's banner sits at the point of its largest UCL; the outlines decide
which hexes form its footprint.
"""

from __future__ import annotations

import json
import urllib.parse

from ..core.geo import geojson_rings
from ..core.source import Source, SourceInfo
from ._abs_m1_urls import ARCGIS
from .abs_asgs import ABS_LICENCE, clean_rings
from .abs_m1_city_set import CAPITALS, SUAS

UCL_FILE = "ucl_pt_2021.json"
GCCSA_FILE = "gccsa_gen_2021_cities.geojson"
SUA_FILE = "sua_gen_2021_cities.geojson"


def _query(service: str, layer: int, where: str, fields: str, geojson: bool, offset: float | None = None) -> str:
    q = {"where": where, "outFields": fields, "outSR": "4326", "f": "geojson" if geojson else "json"}
    if offset:
        q.update(maxAllowableOffset=str(offset), geometryPrecision="4")
    return f"{ARCGIS}{service}/MapServer/{layer}/query?" + urllib.parse.urlencode(q)


UCL_URL = _query("UCL", 2, "1=1", "ucl_code_2021,ucl_name_2021,sos_name_2021,state_code_2021,area_albers_sqkm", False)
GCCSA_URL = _query("GCCSA", 1, "gccsa_code_2021 IN (" + ",".join(f"'{c}'" for c in CAPITALS) + ")",
                   "gccsa_code_2021,gccsa_name_2021,area_albers_sqkm", True, 0.005)
SUA_URL = _query("SUA", 1, "sua_code_2021 IN (" + ",".join(f"'{c}'" for c in SUAS) + ")",
                 "sua_code_2021,sua_name_2021,area_albers_sqkm", True, 0.005)


class AbsPlacePoints(Source):
    info = SourceInfo(
        id="abs_place_points",
        title="ASGS 2021 Urban Centres and Localities (points) and city outlines",
        publisher="Australian Bureau of Statistics",
        homepage="https://www.abs.gov.au/statistics/standards/australian-statistical-geography-standard-asgs-edition-3",
        license=ABS_LICENCE,
        description="Urban Centre and Locality (UCL 2021) points, and the generalised outlines of the cities' Greater "
        "Capital City Statistical Areas and Significant Urban Areas (ASGS Edition 3), from the ABS ArcGIS server in "
        "lon/lat. A city's marker sits at the point of the largest urban centre inside it (UCL points are area "
        "centroids); its outline decides which map hexes belong to it.",
        used_for=["City positions", "City footprints"],
    )

    def fetch(self, force=False):
        self.download(UCL_URL, UCL_FILE, force=force)
        self.download(GCCSA_URL, GCCSA_FILE, force=force)
        self.download(SUA_URL, SUA_FILE, force=force)

    def process(self):
        doc = json.loads((self.raw_dir / UCL_FILE).read_text(encoding="utf-8"))
        if doc.get("exceededTransferLimit"):
            raise ValueError("UCL query hit the server's record limit; page it")
        ucl = []
        for f in doc["features"]:
            a, pts = {k.lower(): v for k, v in f["attributes"].items()}, (f.get("geometry") or {}).get("points")
            if not pts or a.get("area_albers_sqkm") is None:
                continue
            lon, lat = pts[0]
            ucl.append({"code": a["ucl_code_2021"], "name": a["ucl_name_2021"], "ste": str(a["state_code_2021"]),
                        "area": a["area_albers_sqkm"], "lon": round(lon, 5), "lat": round(lat, 5)})
        outlines = {}
        for fname, key in ((GCCSA_FILE, "gccsa_code_2021"), (SUA_FILE, "sua_code_2021")):
            gj = json.loads((self.raw_dir / fname).read_text(encoding="utf-8"))
            for f in gj["features"]:
                rings, _ = clean_rings(geojson_rings(f["geometry"]))
                outlines[f["properties"][key]] = {"area_km2": f["properties"]["area_albers_sqkm"], "rings": rings}
        missing = [c for c in CAPITALS + SUAS if c not in outlines]
        if missing:
            raise ValueError(f"no outline for cities {missing}")
        print(f"    {len(ucl)} UCL points; outlines for {len(outlines)} cities")
        return {"vintage": "ASGS Edition 3 (2021): UCL_PT, GCCSA_GEN and SUA_GEN (simplified to 0.005°)",
                "_files": [UCL_FILE, GCCSA_FILE, SUA_FILE], "ucl": ucl, "outlines": outlines}
