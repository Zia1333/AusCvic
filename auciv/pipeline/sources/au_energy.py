"""Australian energy sites for resources.json (AU M3): GA power stations and batteries, AEMO NEM registration, LNG.

See docs/AU_SOURCES.md "M3" (ga_major_power_stations, ga_battery_storage, nemweb_registration, lng_plants) and
docs/DATA_CONTRACTS.md "AU M3" (resources.json). Locations always come from Geoscience Australia (or, for the LNG
plants, a curated hand-placed list); AEMO's registration tables say which NEM generating units still operate and
their registered capacity, but have no coordinates.
"""

from __future__ import annotations

import csv
import io
import json
import zipfile

from ..core.source import Source, SourceInfo
from ..core.text import day_text
from ..core.text import month_name

GA_LICENCE = "CC BY 4.0 (© Commonwealth of Australia (Geoscience Australia) 2026)"
GA_POWER_URL = ("https://services.ga.gov.au/gis/rest/services/Electricity_Infrastructure/MapServer/1/query"
                "?where=1%3D1&outFields=*&outSR=4326&f=geojson")
GA_BATTERY_URL = ("https://services.ga.gov.au/gis/rest/services/BatteryStorageFacilities/MapServer/0/query"
                  "?where=1%3D1&outFields=*&outSR=4326&f=geojson")
GA_POWER_FILE, GA_BATTERY_FILE = "major_power_stations.geojson", "battery_storage.geojson"

# The newest MMSDM month when M3 was built (vetted 2026-12-01); pinned so a rebuild is reproducible.
NEM_MONTH = (2026, 10)
NEM_TABLES = ["DUDETAILSUMMARY", "DUDETAIL", "GENUNITS", "DUALLOC", "STATION"]


def nem_url(table: str) -> str:
    y, m = NEM_MONTH
    return (f"https://nemweb.com.au/Data_Archive/Wholesale_Electricity/MMSDM/{y}/MMSDM_{y}_{m:02d}/"
            f"MMSDM_Historical_Data_SQLLoader/DATA/PUBLIC_ARCHIVE%23{table}%23FILE01%23{y}{m:02d}010000.zip")


def _features(path) -> list[dict]:
    doc = json.loads(path.read_text())
    if doc.get("type") != "FeatureCollection":
        raise ValueError(f"{path.name}: not a GeoJSON FeatureCollection ({str(doc)[:120]})")
    return doc["features"]


def _num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


# AEMO's copyright permissions page, read in a browser on 2026-12-01 (scripts cannot open it), quoted verbatim.
AEMO_LICENCE = ("AEMO copyright. \"AEMO confirms its general permission for anyone to use AEMO Material for any purpose, "
                "but only with accurate and appropriate attribution of the relevant AEMO Material and AEMO as its "
                "author.\" (https://aemo.com.au/privacy-and-legal-notices/copyright-permissions, read 1 Dec 2026). "
                "Source: Australian Energy Market Operator (AEMO), {dataset}, accessed 2026-12-01.")

class GaMajorPowerStations(Source):
    info = SourceInfo(
        id="ga_major_power_stations",
        title="Electricity Infrastructure: Major Power Stations",
        publisher="Geoscience Australia",
        homepage="https://services.ga.gov.au/gis/rest/services/Electricity_Infrastructure/MapServer/1",
        license=GA_LICENCE,
        description="Points of Australia's major power stations with fuel, technology, status and generation capacity "
        "(MW). Attributes range from 2005 to 2026; wind and solar are incomplete for recent plants (about half of "
        "registered wind and solar capacity is not mapped), and some closed stations are still marked operational, so "
        "NEM stations take their status and capacity from AEMO's registration tables. Not a substitute for "
        "Dial Before You Dig.",
        used_for=["Resources: coal, gas, hydro and pumped-hydro power stations, wind and solar farms (locations; WA "
                  "and NT status and MW)"],
    )

    def fetch(self, force=False):
        self.download(GA_POWER_URL, GA_POWER_FILE, force=force)

    def process(self):
        rows = []
        for f in _features(self.raw_dir / GA_POWER_FILE):
            p, g = f["properties"], f.get("geometry") or {}
            lon, lat = (g.get("coordinates") or [p.get("longitude"), p.get("latitude")])[:2]
            rows.append({k: p.get(k) for k in ("feature_name", "status", "primary_fuel_type",
                                                "primary_fuel_type_descriptor", "technology_type", "number_of_units",
                                                "state", "attribute_source_date")}
                        | {"mw": _num(p.get("generation_capacity_mw")), "lon": _num(lon), "lat": _num(lat)})
        if len(rows) < 300:
            raise ValueError(f"only {len(rows)} power stations (expected about 430)")
        print(f"    {len(rows)} stations")
        return {"vintage": "GA Major Power Stations (2026)", "_files": [GA_POWER_FILE], "stations": rows}


class GaBatteryStorage(Source):
    info = SourceInfo(
        id="ga_battery_storage",
        title="Battery Storage Facilities",
        publisher="Geoscience Australia",
        homepage="https://services.ga.gov.au/gis/rest/services/BatteryStorageFacilities/MapServer/0",
        license=GA_LICENCE,
        description="Grid batteries in the National Electricity Market (no WA or NT) with nameplate MW, storage MWh and "
        "unit status, from AEMO's National Generation Inventory of July 2024; locations checked against imagery. "
        "Batteries commissioned since are not in it.",
        used_for=["Resources: battery storage (NEM)"],
    )

    def fetch(self, force=False):
        self.download(GA_BATTERY_URL, GA_BATTERY_FILE, force=force)

    def process(self):
        rows = []
        for f in _features(self.raw_dir / GA_BATTERY_FILE):
            p = f["properties"]
            rows.append({"name": p.get("site_name"), "region": p.get("region"), "status": p.get("unitstatus"),
                         "duid": p.get("duid"), "mw": _num(p.get("nameplatecapacity_mw")),
                         "mwh": _num(p.get("storagecapacity_mwh")), "lat": _num(p.get("latitude")),
                         "lon": _num(p.get("longitude"))})
        print(f"    {len(rows)} battery rows")
        return {"vintage": "GA Battery Storage Facilities (AEMO inventory, July 2024)", "_files": [GA_BATTERY_FILE],
                "batteries": rows}


def read_mms(data: bytes) -> list[dict]:
    """An AEMO MMS 'C/I/D' CSV (inside its zip) → list of row dicts (I rows are headers, D rows data)."""
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        text = z.read(z.namelist()[0]).decode("utf-8", "replace")
    header, out = None, []
    for row in csv.reader(io.StringIO(text)):
        if row and row[0] == "I":
            header = row[4:]
        elif row and row[0] == "D" and header:
            out.append(dict(zip(header, row[4:])))
    return out


class NemwebRegistration(Source):
    info = SourceInfo(
        id="nemweb_registration",
        title="MMSDM monthly archive: participant registration tables (NEM)",
        publisher="Australian Energy Market Operator (AEMO)",
        homepage="https://nemweb.com.au/Data_Archive/Wholesale_Electricity/MMSDM/",
        license=AEMO_LICENCE.format(dataset="MMSDM monthly archive, participant registration tables (NEM)"),
        description="Dispatchable units of the National Electricity Market with their start and end dates, region, "
        "station, energy source and registered capacity (tables DUDETAILSUMMARY, DUDETAIL, GENUNITS, DUALLOC, STATION). "
        "A unit operates when its registration has not ended; no coordinates.",
        used_for=["Resources: which NEM power stations operate, and their registered MW"],
    )

    def fetch(self, force=False):
        for t in NEM_TABLES:
            self.download(nem_url(t), f"{t}.zip", force=force, expect_binary=True)

    def process(self):
        y, m = NEM_MONTH
        cutoff = f"{y}/{m:02d}/01"
        t = {name: read_mms((self.raw_dir / f"{name}.zip").read_bytes()) for name in NEM_TABLES}
        last = {}
        for r in t["DUDETAILSUMMARY"]:
            if r["DUID"] not in last or r["START_DATE"] > last[r["DUID"]]["START_DATE"]:
                last[r["DUID"]] = r
        cap = {}
        for r in t["DUDETAIL"]:
            k = (r["EFFECTIVEDATE"], int(r["VERSIONNO"] or 0))
            if r["DUID"] not in cap or k > cap[r["DUID"]][0]:
                cap[r["DUID"]] = (k, r)
        src = {g["GENSETID"]: g["CO2E_ENERGY_SOURCE"] for g in t["GENUNITS"] if g.get("CO2E_ENERGY_SOURCE")}
        dsrc: dict[str, set] = {}
        for a in t["DUALLOC"]:
            if a["GENSETID"] in src:
                dsrc.setdefault(a["DUID"], set()).add(src[a["GENSETID"]])
        names = {r["STATIONID"]: r["STATIONNAME"] for r in t["STATION"]}
        units = {}
        for d, r in last.items():
            c = cap.get(d, (None, {}))[1]
            units[d] = {"station": r["STATIONID"], "station_name": names.get(r["STATIONID"], r["STATIONID"]),
                        "region": r["REGIONID"], "dispatch": r["DISPATCHTYPE"], "schedule": r.get("SCHEDULE_TYPE"),
                        "start": r["START_DATE"][:10],
                        "end": r["END_DATE"][:10], "current": r["END_DATE"][:10] >= cutoff,
                        "registered_mw": _num(c.get("REGISTEREDCAPACITY")), "max_mw": _num(c.get("MAXCAPACITY")),
                        "sources": sorted(dsrc.get(d, []))}
        n = sum(u["current"] for u in units.values())
        print(f"    {len(units)} units, {n} current at {cutoff}")
        return {"vintage": f"AEMO MMSDM {month_name(y, m)}", "_files": [f"{x}.zip" for x in NEM_TABLES],
                "month": f"{y}-{m:02d}", "units": units}


# --- WEM (Western Australia's South West Interconnected System) ----------------------------------------------

WEM_URL = "https://data.wa.aemo.com.au/public/public-data/datafiles/post-facilities/facilities.csv"
WEM_FILE = "wem_facilities.csv"


class WemFacilities(Source):
    info = SourceInfo(
        id="wem_facilities",
        title="Wholesale Electricity Market (WA): registered facilities",
        publisher="Australian Energy Market Operator (AEMO), WA",
        homepage="https://data.wa.aemo.com.au/#facilities",
        license=AEMO_LICENCE.format(dataset="Wholesale Electricity Market (WA) registered facilities"),
        description="The generating, storage and load facilities registered in Western Australia's Wholesale "
        "Electricity Market (South West Interconnected System), with participant and system size (MW). A station is "
        "operating when one of its facilities is registered; no coordinates or fuel.",
        used_for=["Resources: which WA (SWIS) power stations operate, and their registered MW"],
    )

    def fetch(self, force=False):
        self.download(WEM_URL, WEM_FILE, force=force)

    def process(self):
        rows = list(csv.DictReader(io.StringIO((self.raw_dir / WEM_FILE).read_text(encoding="utf-8-sig"))))
        fac = {}
        for r in rows:
            code = (r.get("Facility Code") or "").strip()
            if code:
                fac[code] = {"participant": r.get("Participant Name"), "class": r.get("Facility Class"),
                             "mw": _num(r.get("System Size (MW)"))}
        extracted = next((r["Extracted At"][:10] for r in rows if r.get("Extracted At")), None)
        if len(fac) < 100:
            raise ValueError(f"only {len(fac)} WEM facilities (expected about 180)")
        print(f"    {len(fac)} facilities (extracted {extracted})")
        return {"vintage": f"AEMO WEM facilities (extracted {day_text(extracted) if extracted else 'date unknown'})",
                "_files": [WEM_FILE],
                "extracted": extracted, "facilities": fac}


# --- LNG export plants (curated) --------------------------------------------------------------------------------

# The operating export plants (AU_SOURCES "lng_plants"), hand-placed at the plant's site from the gazetteer locality
# (≈, never surveyed). No capacity is published under an open licence (the WA Government LNG profile allows personal
# and non-commercial use only), so `value` is null for every plant.
LNG_PLANTS = [
    {"name": "North West Shelf (Karratha Gas Plant)", "state": "WA", "lon": 116.775, "lat": -20.595,
     "detail": "Withnell Bay, Burrup Peninsula"},
    {"name": "Pluto LNG", "state": "WA", "lon": 116.770, "lat": -20.625, "detail": "Burrup Peninsula"},
    {"name": "Gorgon LNG", "state": "WA", "lon": 115.400, "lat": -20.790, "detail": "Barrow Island"},
    {"name": "Wheatstone LNG", "state": "WA", "lon": 115.030, "lat": -21.690,
     "detail": "Ashburton North, near Onslow"},
    {"name": "Prelude FLNG", "state": "WA", "lon": 123.310, "lat": -13.790,
     "detail": "Floating LNG vessel, Browse Basin", "offshore": True},
    {"name": "Ichthys LNG", "state": "NT", "lon": 130.870, "lat": -12.545, "detail": "Bladin Point, Darwin"},
    {"name": "Darwin LNG", "state": "NT", "lon": 130.880, "lat": -12.520, "detail": "Wickham Point, Darwin"},
    {"name": "Queensland Curtis LNG", "state": "QLD", "lon": 151.150, "lat": -23.770,
     "detail": "Curtis Island, Gladstone"},
    {"name": "Australia Pacific LNG", "state": "QLD", "lon": 151.120, "lat": -23.740,
     "detail": "Curtis Island, Gladstone"},
    {"name": "Gladstone LNG", "state": "QLD", "lon": 151.160, "lat": -23.795,
     "detail": "Curtis Island, Gladstone"},
]


class LngPlants(Source):
    info = SourceInfo(
        id="lng_plants",
        title="LNG export plants (curated list)",
        publisher="auciv (curated)",
        homepage="https://www.ga.gov.au/digital-publication/aecr2026",
        license="Curated by auciv from public knowledge of the plants' locations; no third-party data is reproduced",
        description="The operating LNG export plants in Australia, a hand-made list: no open national dataset of LNG "
        "plants with coordinates exists. A curated list with no file: it lives in the pipeline code "
        "(pipeline/sources/au_energy.py), so no download is cited. Every position is approximate (≈), hand-placed "
        "at the plant's site from the locality. No capacity is given: none is published under an open licence.",
        used_for=["Resources: LNG export plants (curated, positions ≈, no capacities)"],
    )

    def fetch(self, force=False):
        pass  # nothing to download: the list is curated in this module

    def process(self):
        plants = [{**{k: v for k, v in p.items() if k != "wa"}, "mtpa": None, "offshore": bool(p.get("offshore"))}
                  for p in LNG_PLANTS]
        print(f"    {len(plants)} plants (curated)")
        return {"vintage": "Curated list, Dec 2026 (no file; positions ≈)", "_files": [], "plants": plants}
