"""Australia M4 commerce sources: BITRE airport and airline traffic (data.gov.au), GA Major Aviation Terminals, the
National Key Freight Routes Map (spatial.infrastructure.gov.au) and ABS locality points.

See docs/AU_SOURCES.md "M4". bitre.gov.au and infrastructure.gov.au refuse scripted clients; only the data.gov.au
copies, the Department's ArcGIS server, GA's CloudFront downloads and the ABS ArcGIS server are used.
"""

from __future__ import annotations

import csv
import io
import json
import urllib.parse
from collections import defaultdict
from pathlib import Path

from ..core.source import Source, SourceInfo

DATA_GOV = "https://data.gov.au/data/dataset/"
# Attribution per the department's copyright page (infrastructure.gov.au/copyright, BITRE's parent; read 2 Dec 2026):
# material is to be attributed as "© Commonwealth of Australia". Licence per data.gov.au: CC BY 3.0 AU.
BITRE_LICENCE = ("Creative Commons Attribution 3.0 Australia (CC BY 3.0 AU). © Commonwealth of Australia. Source: Bureau of "
                 "Infrastructure and Transport Research Economics (BITRE), {dataset} (data.gov.au).")
KFR_LICENCE = ("Creative Commons Attribution 4.0 (CC BY 4.0). © Commonwealth of Australia. Department of "
               "Infrastructure, Transport, Regional Development, Communications, Sport and the Arts, National Key Freight Routes Map (2022).")
KFR_SERVICE = "https://spatial.infrastructure.gov.au/server/rest/services/KeyFreightRoutes/Key_Freight_Routes/MapServer/"
ABS_LICENCE = ("Creative Commons Attribution 4.0 (CC BY 4.0). © Commonwealth of Australia. Based on Australian Bureau of Statistics "
               "data.")


def fy_end(year: int, month: int) -> int:
    """The year a July–June financial year ends: July 2023 – June 2024 → 2024."""
    return year + 1 if month >= 7 else year


def _num(v) -> float | None:
    v = (v or "").strip().replace(",", "")
    if v in ("", "-", "..", "np", "n.a."):
        return None
    try:
        return float(v)
    except ValueError:
        return None


def _csv(path: Path, encoding="utf-8-sig") -> list[dict]:
    return list(csv.DictReader(io.StringIO(path.read_text(encoding=encoding))))


# ------------------------------------------------------------------ BITRE airport traffic

AIRPORT_PKG = DATA_GOV + "cc5d888f-5850-47f3-815d-08289b22f5a8/resource/"
PAX_FILE, ACM_FILE = "yej_pax_web.csv", "yej_acm_web.csv"
PAX_URL = AIRPORT_PKG + "b90f4957-1fc7-405e-92ba-8183e7395089/download/" + PAX_FILE
ACM_URL = AIRPORT_PKG + "ffeb5841-82c9-4518-aed4-622d100a1bfd/download/" + ACM_FILE


def airport_years(pax_rows: list[dict], acm_rows: list[dict]) -> dict:
    """{year ended June: {AIRPORT: {pax, pax_intl, acm}}} from BITRE's annual CSVs ("TOTAL AUSTRALIA" left out)."""
    out: dict[int, dict] = defaultdict(dict)
    for r in pax_rows:
        name = (r.get("AIRPORT") or "").strip()
        if not name or name.upper().startswith("TOTAL"):
            continue
        y = int(r["Year_Ended_June"])
        out[y][name] = {"pax": _num(r.get("Pax_Total")), "pax_intl": _num(r.get("Int_Pax_Total")), "acm": None}
    for r in acm_rows:
        name = (r.get("AIRPORT") or "").strip()
        if not name or name.upper().startswith("TOTAL"):
            continue
        y = int(r["Year_Ended_June"])
        out[y].setdefault(name, {"pax": None, "pax_intl": None, "acm": None})["acm"] = _num(r.get("Acm_Total"))
    return dict(out)


class BitreAirportTraffic(Source):
    info = SourceInfo(
        id="bitre_airport_traffic",
        title="Airport traffic data (years ended June)",
        publisher="Bureau of Infrastructure and Transport Research Economics (BITRE)",
        homepage="https://data.gov.au/data/dataset/airport-traffic-data",
        license=BITRE_LICENCE.format(dataset="Airport traffic data"),
        description="Revenue passengers (arriving plus departing, so a domestic trip counts at both ends) and aircraft "
        "movements on scheduled services at each Australian airport, by financial year (years ended June). Avalon is "
        "not published (commercial in confidence); figures may include estimates. The annual file on data.gov.au "
        "stops at 2023–24 (BITRE's own newer workbook cannot be read by scripts), so auciv uses 2023–24 for the "
        "airports and, to match, for the air routes.",
        used_for=["Commerce: airports (passenger movements, international passengers, aircraft movements; the "
                  "100,000-passenger threshold and size classes)"],
    )

    def fetch(self, force=False):
        self.download(PAX_URL, PAX_FILE, force=force)
        self.download(ACM_URL, ACM_FILE, force=force)

    def process(self):
        years = airport_years(_csv(self.raw_dir / PAX_FILE), _csv(self.raw_dir / ACM_FILE))
        last = max(y for y, a in years.items() if any(v["pax"] for v in a.values()))
        keep = {str(y): years[y] for y in (last - 1, last) if y in years}
        print(f"    years ended June {min(years)}–{last}; {len(years[last])} airports in {last - 1}–{str(last)[2:]}")
        return {"vintage": f"BITRE Airport traffic data {last - 1}–{str(last)[2:]}", "_files": [PAX_FILE, ACM_FILE],
                "year": last, "years": keep}


# ------------------------------------------------------------------ BITRE international city pairs

INTL_FILE = "city_pairs.csv"
INTL_URL = DATA_GOV + "d9fbffaa-836f-4f52-80e8-324249ff269f/resource/ebcafd83-9514-4f72-a995-fe7ee90cb9da/download/" + INTL_FILE


def intl_freight(rows: list[dict]) -> dict[int, dict[str, float]]:
    """{FY end year: {AustralianPort: Σ Freight_Total_(tonnes)}} (Year + Month_num; the Month column changes format)."""
    out: dict[int, dict[str, float]] = defaultdict(lambda: defaultdict(float))
    for r in rows:
        try:
            y, m = int(r["Year"]), int(r["Month_num"])
        except (KeyError, ValueError):
            continue
        port = (r.get("AustralianPort") or "").strip()
        t = _num(r.get("Freight_Total_(tonnes)"))
        if port and t is not None:
            out[fy_end(y, m)][port] += t
    return {y: dict(v) for y, v in out.items()}


class BitreIntlCityPairs(Source):
    info = SourceInfo(
        id="bitre_intl_city_pairs",
        title="International airlines: traffic by city pairs",
        publisher="Bureau of Infrastructure and Transport Research Economics (BITRE)",
        homepage="https://data.gov.au/data/dataset/international-airlines-traffic-by-city-pairs",
        license=BITRE_LICENCE.format(dataset="International Airlines – Traffic by city pairs"),
        description="Monthly passengers, freight and mail on scheduled international services between each "
        "Australian airport and each foreign airport. auciv sums freight (tonnes, inbound plus outbound) over a "
        "financial year per Australian airport. Domestic air freight by airport is not published.",
        used_for=["Commerce: airports (international air freight, tonnes; the 1,000 t inclusion rule)"],
    )

    def fetch(self, force=False):
        self.download(INTL_URL, INTL_FILE, force=force)

    def process(self):
        fy = intl_freight(_csv(self.raw_dir / INTL_FILE))
        print(f"    freight by Australian port for FY {min(fy)}–{max(fy)} (the last may be partial)")
        return {"vintage": "BITRE International airlines: traffic by city pairs (monthly)", "_files": [INTL_FILE],
                "freight_t": {str(y): {p: round(t, 1) for p, t in v.items()} for y, v in fy.items() if y >= max(fy) - 4}}


# ------------------------------------------------------------------ BITRE domestic city pairs

DOM_FILE = "dom_citypairs_web.csv"
DOM_URL = DATA_GOV + "c5029f2a-39b3-4aef-8ae1-73e7962f6170/resource/677d307f-6a1f-4de4-9b85-5e1aa7074423/download/" + DOM_FILE


def city_pairs(rows: list[dict]) -> dict[int, dict[str, dict]]:
    """{FY end year: {"CITY1|CITY2" (sorted): {trips: Σ Passenger_Trips, km: Distance_GC_(km), months}}}."""
    out: dict[int, dict[str, dict]] = defaultdict(dict)
    for r in rows:
        try:
            y, m = int(r["Year"]), int(r["Month_num"])
        except (KeyError, ValueError):
            continue
        a, b = sorted(((r.get("City1") or "").strip(), (r.get("City2") or "").strip()))
        trips = _num(r.get("Passenger_Trips"))
        if not a or not b or trips is None:
            continue
        rec = out[fy_end(y, m)].setdefault(f"{a}|{b}", {"trips": 0.0, "km": _num(r.get("Distance_GC_(km)")),
                                                         "months": 0})
        rec["trips"] += trips
        rec["months"] += 1
    return dict(out)


class BitreDomesticCityPairs(Source):
    info = SourceInfo(
        id="bitre_domestic_city_pairs",
        title="Domestic airlines: top routes and totals (city pairs)",
        publisher="Bureau of Infrastructure and Transport Research Economics (BITRE)",
        homepage="https://data.gov.au/data/dataset/domestic-airlines-top-routes-and-totals",
        license=BITRE_LICENCE.format(dataset="Domestic Airlines – Top Routes and Totals"),
        description="Monthly passenger trips (both directions) on BITRE's top domestic city pairs, with the "
        "great-circle distance. auciv sums a financial year. These are air passengers, not freight. The file runs to "
        "July 2026, but auciv uses 2023–24 by design, the year of the airport figures (BITRE's annual airport file "
        "stops there).",
        used_for=["Commerce: major air passenger routes (trade.json)"],
    )

    def fetch(self, force=False):
        self.download(DOM_URL, DOM_FILE, force=force)

    def process(self):
        fy = city_pairs(_csv(self.raw_dir / DOM_FILE))
        print(f"    {len(fy)} financial years, {max(fy)}: {len(fy[max(fy)])} pairs")
        return {"vintage": "BITRE Domestic airlines: top routes and totals (monthly)", "_files": [DOM_FILE],
                "pairs": {str(y): v for y, v in fy.items() if y >= max(fy) - 4}}


# ------------------------------------------------------------------ GA Major Aviation Terminals

GA_FILE = "MajorAviationTerminals_v1.csv"
GA_URL = "https://d28rz98at9flks.cloudfront.net/74775/" + GA_FILE


class GaMajorAviationTerminals(Source):
    info = SourceInfo(
        id="ga_major_aviation_terminals",
        title="Major Aviation Terminals",
        publisher="Geoscience Australia",
        homepage="https://ecat.ga.gov.au/geonetwork/srv/eng/catalog.search#/metadata/74775",
        license="Creative Commons Attribution 4.0 (CC BY 4.0). © Commonwealth of Australia (Geoscience Australia) 2026.",
        description="Points of Australia's major aviation terminals with their IATA codes, digitised in 2012. Airports "
        "built since (Toowoomba Wellcamp) are absent. Terminal buildings, not runway reference points.",
        used_for=["Commerce: airport points and IATA codes"],
    )

    def fetch(self, force=False):
        self.download(GA_URL, GA_FILE, force=force)

    def process(self):
        rows = _csv(self.raw_dir / GA_FILE, encoding="latin-1")
        out = [{"name": r["NAME"].strip(), "code": (r.get("AIRPORTCODE") or "").strip() or None,
                "suburb": (r.get("SUBURB") or "").strip(), "state": (r.get("STATE") or "").strip(),
                "lon": float(r["LONGITUDE"]), "lat": float(r["LATITUDE"])} for r in rows if r.get("LATITUDE")]
        print(f"    {len(out)} terminals, {len({t['code'] for t in out if t['code']})} IATA codes")
        return {"vintage": "GA Major Aviation Terminals (2012)", "_files": [GA_FILE], "terminals": out}


# ------------------------------------------------------------------ National Key Freight Routes Map


def kfr_query(layer: int, simplify: bool = False) -> str:
    q = {"where": "1=1", "outFields": "*", "outSR": "4326", "f": "geojson"}
    if simplify:
        q.update(maxAllowableOffset="0.01", geometryPrecision="3")
    return f"{KFR_SERVICE}{layer}/query?" + urllib.parse.urlencode(q)


def _features(path: Path) -> list[dict]:
    doc = json.loads(path.read_text(encoding="utf-8"))
    if doc.get("exceededTransferLimit") or (doc.get("properties") or {}).get("exceededTransferLimit"):
        raise ValueError(f"{path.name}: the server's record limit was hit; page the query")
    return doc.get("features") or []


KFR_POINT_FILES = {"airports": (0, "kfr_major_airport.geojson"), "seaports": (1, "kfr_major_seaport.geojson")}
KFR_LINE_FILES = {"road": (5, "kfr_road.geojson"), "secondary_road": (4, "kfr_secondary_road.geojson"),
                  "rail": (6, "kfr_rail.geojson")}


class KfrPoints(Source):
    info = SourceInfo(
        id="kfr_points",
        title="National Key Freight Routes Map: major seaports and airports",
        publisher="Department of Infrastructure, Transport, Regional Development, Communications, Sport and the Arts",
        homepage="https://data.gov.au/data/dataset/key-freight-route-seaports",
        license=KFR_LICENCE,
        description="The nationally significant freight places on the National Key Freight Routes Map (2022): the "
        "Major Seaport and Major Airport layers (names, states and points). A policy map, not a throughput ranking; "
        "port tonnage is not openly published.",
        used_for=["Commerce: ports (the 2022 list of major seaports and their points)",
                  "Commerce: the Toowoomba Wellcamp airport point"],
    )

    def fetch(self, force=False):
        for layer, f in KFR_POINT_FILES.values():
            self.download(kfr_query(layer), f, force=force)

    def process(self):
        out = {}
        for key, (_, f) in KFR_POINT_FILES.items():
            out[key] = [{"name": (ft["properties"].get("name") or "").strip(),
                         "state": (ft["properties"].get("state") or "").strip(),
                         "lon": ft["geometry"]["coordinates"][0], "lat": ft["geometry"]["coordinates"][1]}
                        for ft in _features(self.raw_dir / f) if ft.get("geometry")]
        print(f"    {len(out['seaports'])} major seaports, {len(out['airports'])} major airports")
        return {"vintage": "National Key Freight Routes Map (2022)",
                "_files": [f for _, f in KFR_POINT_FILES.values()], **out}


class KfrRoutes(Source):
    info = SourceInfo(
        id="kfr_routes",
        title="National Key Freight Routes Map: key freight routes (road and rail)",
        publisher="Department of Infrastructure, Transport, Regional Development, Communications, Sport and the Arts",
        homepage="https://data.gov.au/data/dataset/key-freight-route-road",
        license=KFR_LICENCE,
        description="The roads and railways that connect Australia's nationally significant freight places (Key Freight "
        "Route road and rail, Secondary Freight Route road), 2022, simplified by the server to about 1 km. Drawn as "
        "map lines on hex links: no tonnage, values or origin–destination flows.",
        used_for=["Commerce: key freight routes, road and rail (map lines, no volumes)"],
    )

    def fetch(self, force=False):
        for layer, f in KFR_LINE_FILES.values():
            self.download(kfr_query(layer, simplify=True), f, force=force)

    def process(self):
        out = {}
        for key, (_, f) in KFR_LINE_FILES.items():
            feats = []
            for ft in _features(self.raw_dir / f):
                g = ft.get("geometry") or {}
                lines = g.get("coordinates") or []
                if g.get("type") == "LineString":
                    lines = [lines]
                p = ft.get("properties") or {}
                feats.append({"name": (p.get("name") or "").strip() or None,
                              "number": (p.get("RouteNumbe") or "").strip() or None,
                              "state": (p.get("state") or "").strip() or None,
                              "lines": [[[round(x, 4), round(y, 4)] for x, y, *_ in ln] for ln in lines if ln]})
            out[key] = feats
        print("    " + ", ".join(f"{k} {len(v)} features" for k, v in out.items()))
        return {"vintage": "National Key Freight Routes Map (2022)",
                "_files": [f for _, f in KFR_LINE_FILES.values()], **out}
