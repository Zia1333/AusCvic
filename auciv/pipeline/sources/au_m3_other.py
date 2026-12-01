"""DCCEEW World Heritage Areas (wonders.json) and ABS Jobs in Australia (district pay and 1-year change), AU M3.

See docs/AU_SOURCES.md "dcceew_world_heritage" and "abs_jobs_in_australia".
"""

from __future__ import annotations

import json

from ..core.source import Source, SourceInfo
from ._abs_util import ABS_LICENCE
from ._anzsic import CODES, same_subdivision
from ._resource_util import num, xlsx_rows

WH_URL = ("https://gis.environment.gov.au/gispubmap/rest/services/ogc_services/World_Heritage_Areas/MapServer/0/query"
          "?where=1%3D1&outFields=PLACE_ID,NAME,STATE,HECTARES,NATURAL,CULTURAL,INSCRIBED,STATUS"
          "&outSR=4326&maxAllowableOffset=0.005&geometryPrecision=4&f=geojson")
WH_FILE = "world_heritage_areas.geojson"


def _rings(geom: dict) -> list[list[list[tuple[float, float]]]]:
    """GeoJSON Polygon / MultiPolygon → list of polygons, each a list of rings of (lon, lat)."""
    if not geom:
        return []
    if geom["type"] == "Polygon":
        polys = [geom["coordinates"]]
    elif geom["type"] == "MultiPolygon":
        polys = geom["coordinates"]
    else:
        raise ValueError(f"unexpected geometry {geom['type']}")
    return [[[(float(x), float(y)) for x, y, *_ in ring] for ring in poly] for poly in polys]


class DcceewWorldHeritage(Source):
    info = SourceInfo(
        id="dcceew_world_heritage",
        title="Australia, World Heritage Areas",
        publisher="Department of Climate Change, Energy, the Environment and Water (DCCEEW)",
        homepage="https://gis.environment.gov.au/gispubmap/rest/services/ogc_services/World_Heritage_Areas/MapServer/0",
        license="CC BY 4.0 (© Commonwealth of Australia (DCCEEW) 2026; users must acknowledge the Australian Government "
        "as the source). Simplified by auciv.",
        description="Boundaries of Australia's properties on the World Heritage List (declared properties and buffer "
        "zones) with year of inscription and the natural and cultural criteria, including Murujuga (2025). Polygons "
        "simplified to about 0.005°. UNESCO's own list was used once, by hand, to cross-check names, years and "
        "categories; it is not a source of this data.",
        used_for=["Wonders: Australia's World Heritage properties (boundaries, points, criteria, inscription years)"],
    )

    def fetch(self, force=False):
        self.download(WH_URL, WH_FILE, force=force)

    def process(self):
        doc = json.loads((self.raw_dir / WH_FILE).read_text())
        rows = []
        for f in doc.get("features", []):
            p = f["properties"]
            rows.append({"place_id": str(p["PLACE_ID"]), "name": p["NAME"], "state": p["STATE"],
                         "hectares": num(p["HECTARES"]), "natural": p.get("NATURAL"), "cultural": p.get("CULTURAL"),
                         "inscribed": p.get("INSCRIBED"), "status": p["STATUS"],
                         "polygons": _rings(f.get("geometry"))})
        ids = {r["place_id"] for r in rows if r["status"] == "Declared property"}
        if len(ids) != 21:
            raise ValueError(f"expected 21 declared World Heritage properties, found {len(ids)}")
        print(f"    {len(rows)} rows, {len(ids)} declared properties")
        return {"vintage": "DCCEEW Australia, World Heritage Areas (2026)", "_files": [WH_FILE], "rows": rows}


# --- ABS Jobs in Australia, Table 3 ---------------------------------------------------------------------------------

JIA_BASE = "https://www.abs.gov.au/statistics/labour/jobs/jobs-australia/"
JIA_FILES = {
    2024: ("2023-24/Table%203%20-%20Employee%20jobs%20and%20income%2C%20by%20industry%20and%20geography%2C%202023-24.xlsx",
           "jia_2023-24_table3.xlsx"),
    2023: ("2022-23/Table%203%20-%20Employee%20jobs%20and%20income%2C%20by%20industry%20and%20geography%2C%202022-23.xlsx",
           "jia_2022-23_table3.xlsx"),
}


def read_table31(rows) -> dict:
    """Table 3.1 (SA4 × 86 subdivisions + Total; jobs in thousands and median income per job) →
    {"jobs": {area: {code|'total': jobs}}, "median": {area: {code|'total': $}}}; area = 'AUS' or a 3-digit SA4.
    Suppressed ('np') cells are absent."""
    rows = list(rows)
    hi = next(i for i, r in enumerate(rows) if r.get("A") == "SA4")
    names, measures = rows[hi - 1], rows[hi]
    cols = sorted(set(names) | set(measures), key=lambda c: (len(c), c))
    blocks = {"jobs": [], "median": []}
    for c in cols:
        m = measures.get(c, "")
        if m.startswith("Number of jobs"):
            blocks["jobs"].append(c)
        elif m.startswith("Median employee income"):
            blocks["median"].append(c)
    out = {}
    for key, block in blocks.items():
        if len(block) != 87:
            raise ValueError(f"Table 3.1: {len(block)} {key} columns, expected 86 subdivisions + Total")
        labels = CODES + ["total"]
        for code, c in zip(CODES, block):
            if not same_subdivision(code, names.get(c, "")):
                raise ValueError(f"Table 3.1 column {c} {names.get(c)!r} is not subdivision {code}")
        if names.get(block[-1], "").strip() != "Total":
            raise ValueError("Table 3.1: the last column of a block is not Total")
        area_rows = {}
        for r in rows[hi + 1:]:
            a = r.get("A", "").strip()
            area = "AUS" if a == "Australia" else a if a.isdigit() and len(a) == 3 else None
            if not area:
                continue
            vals = {}
            for lab, c in zip(labels, block):
                v = num(r.get(c))
                if v is not None:
                    vals[lab] = round(v * 1000) if key == "jobs" else v
            area_rows[area] = vals
        out[key] = area_rows
    return out


class AbsJobsInAustralia(Source):
    info = SourceInfo(
        id="abs_jobs_in_australia",
        title="Jobs in Australia, 2023-24 and 2022-23 (Table 3: employee jobs and income by industry and geography)",
        publisher="Australian Bureau of Statistics",
        homepage="https://www.abs.gov.au/statistics/labour/jobs/jobs-australia/latest-release",
        license=ABS_LICENCE,
        description="Employee jobs and median employee income per job by ANZSIC subdivision and SA4, from personal "
        "income tax data (Linked Employer-Employee Database). Places are the job holder's home address, not the "
        "workplace, and only medians are published, so city figures are ≈ jobs-weighted averages of SA4 medians.",
        used_for=["Districts: ≈ median income per job and 1-year change in jobs (where workers live)"],
    )

    def fetch(self, force=False):
        for path, name in JIA_FILES.values():
            self.download(JIA_BASE + path, name, force=force, expect_binary=True)

    def process(self):
        years = {}
        for year, (_, name) in JIA_FILES.items():
            t = read_table31(xlsx_rows(self.raw_dir / name, "Table 3.1"))
            years[str(year)] = t
            print(f"    {year}: {len(t['jobs'])} areas; Australia median ${t['median']['AUS'].get('total'):,.0f}")
        return {"vintage": "Jobs in Australia 2023-24 (and 2022-23)", "_files": [n for _, n in JIA_FILES.values()],
                "years": years}
