"""Australia M4: the Defence base list (a dated hand transcription of Defence's Base induction directory) and the ABS
locality points that place the bases and the two airports GA's terminal file lacks.

See docs/AU_SOURCES.md "M4" (Defence bases, abs_sal_points) and docs/DATA_CONTRACTS.md "AU M4" (military.json).
defence.gov.au refuses scripted clients, so the directory was read in a browser (with the user's approval) on
2026-12-01 and transcribed into pipeline/config/defence_bases_2026-12-01.csv: names, services and states only.
"""

from __future__ import annotations

import csv
import io
import json
import urllib.parse
from pathlib import Path

from ..core import fetch
from ..core.source import Source, SourceInfo

CONFIG = Path(__file__).resolve().parents[1] / "config"
BASES_FILE = "defence_bases_2026-12-01.csv"
LOCALITIES_FILE = "defence_base_localities.csv"
DIRECTORY = "https://www.defence.gov.au/about/locations-property/base-induction"
READ_ON = "2026-12-01"
# The inclusion rule (DATA_CONTRACTS "AU M4"): offices and regional groupings are not single bases.
OFFICES = {"Defence Plaza Melbourne", "Defence Plaza Sydney", "Campbell Park", "Russell Office"}
GROUPINGS = {"Tasmania", "Metropolitan Perth and Regional Sites", "Metropolitan Adelaide and Regional Sites"}
SERVICES = {"navy", "army", "air_force", "dod"}
# Airports GA's 2012 terminal file lacks, placed at their locality (AU_SOURCES "ga_major_aviation_terminals").
AIRPORT_LOCALITIES = {"MORANBAH": "Moranbah", "OLYMPIC DAM": "Olympic Dam"}


def read_config(path: Path) -> list[dict]:
    """Rows of a config CSV, skipping its '#' header comment."""
    text = "".join(line for line in path.read_text(encoding="utf-8").splitlines(keepends=True)
                   if not line.startswith("#"))
    return list(csv.DictReader(io.StringIO(text)))


def component(services: set[str]) -> str:
    """One service → army | navy | air_force; several, or Department of Defence only → joint."""
    if not services <= SERVICES or not services:
        raise ValueError(f"unknown services {sorted(services)}")
    branches = services - {"dod"}
    return next(iter(branches)) if len(branches) == 1 and "dod" not in services else "joint"


def bases(rows: list[dict]) -> tuple[list[dict], list[dict]]:
    """(included bases, excluded entries with the reason) from the transcription."""
    keep, out = [], []
    for r in rows:
        name = r["name"].strip()
        if name in OFFICES or name in GROUPINGS:
            out.append({"name": name, "reason": "office" if name in OFFICES else "regional grouping"})
            continue
        svc = {s.strip() for s in r["services"].split("+") if s.strip()}
        keep.append({"name": name, "services": sorted(svc), "component": component(svc), "state": r["state"].strip()})
    return keep, out


class DefenceBases(Source):
    info = SourceInfo(
        id="defence_bases",
        title="Base induction directory (Defence bases), transcribed 1 Dec 2026",
        publisher="Department of Defence",
        homepage=DIRECTORY,
        license="© Commonwealth of Australia (Department of Defence), all rights reserved. Only facts are used (base "
        "names, the services and state each is listed under), transcribed by hand from the public page on 1 Dec "
        "2026; no page text, crests or images.",
        description="Defence's public directory of its bases, read in a browser with its own service and state "
        "filters (the site refuses scripts) and copied into pipeline/config/defence_bases_2026-12-01.csv. auciv keeps "
        "one site per named base or establishment, leaving out the 4 office-only entries and the 3 regional "
        "groupings: 57 of 64 entries. Branch = the one service listed, else Joint.",
        used_for=["Military: bases, their service and state (military.json)"],
    )

    def fetch(self, force=False):
        fetch.register_local(self.id, CONFIG / BASES_FILE, BASES_FILE, DIRECTORY, READ_ON,
                             "transcribed by hand from the public page in a browser; facts only")

    def process(self):
        keep, out = bases(read_config(self.raw_dir / BASES_FILE))
        print(f"    {len(keep) + len(out)} entries: {len(keep)} bases, {len(out)} left out ({', '.join(o['name'] for o in out)})")
        return {"vintage": "Department of Defence, Base induction directory (read 1 Dec 2026)", "_files": [BASES_FILE],
                "read_on": READ_ON, "url": DIRECTORY, "bases": keep, "excluded": out}


SAL_URL = "https://geo.abs.gov.au/arcgis/rest/services/ASGS2021/SAL/MapServer/2/query?"
SAL_FILE = "sal_pt_2021_m4.json"


def sal_names() -> list[str]:
    """Every SAL name M4 places something at: the base locality table and the airports GA lacks."""
    names = {r["sal_name"].strip() for r in read_config(CONFIG / LOCALITIES_FILE)} | set(AIRPORT_LOCALITIES.values())
    return sorted(names)


class AbsSalPoints(Source):
    info = SourceInfo(
        id="abs_sal_points",
        title="ASGS 2021 Suburbs and Localities (SAL) points",
        publisher="Australian Bureau of Statistics",
        homepage="https://www.abs.gov.au/statistics/standards/australian-statistical-geography-standard-asgs-edition-3",
        license="Creative Commons Attribution 4.0 (CC BY 4.0). Based on Australian Bureau of Statistics data.",
        description="The representative points of the suburbs and localities that place the Defence bases and two "
        "airports missing from GA's terminal file (Moranbah, Olympic Dam), queried by name from the ABS ArcGIS "
        "server. A locality's point is its area centroid, so these positions are approximate (≈), not base "
        "boundaries or runways.",
        used_for=["Military: ≈ base points (locality centroids)", "Commerce: ≈ points of 2 airports (Moranbah, "
                  "Olympic Dam)"],
    )

    def fetch(self, force=False):
        where = "sal_name_2021 IN (" + ",".join("'" + n.replace("'", "''") + "'" for n in sal_names()) + ")"
        q = {"where": where, "outFields": "sal_code_2021,sal_name_2021,state_code_2021", "outSR": "4326", "f": "json"}
        self.download(SAL_URL + urllib.parse.urlencode(q), SAL_FILE, force=force)

    def process(self):
        doc = json.loads((self.raw_dir / SAL_FILE).read_text(encoding="utf-8"))
        pts = {}
        for f in doc.get("features") or []:
            a, g = f["attributes"], f.get("geometry") or {}
            xy = (g["x"], g["y"]) if "x" in g else (g.get("points") or [None])[0]  # point or one-point multipoint
            if xy:
                pts[a["sal_name_2021"]] = {"code": a["sal_code_2021"], "state_code": a["state_code_2021"],
                                           "lon": round(xy[0], 5), "lat": round(xy[1], 5)}
        missing = sorted(set(sal_names()) - set(pts))
        print(f"    {len(pts)} SAL points" + (f"; not found: {missing}" if missing else ""))
        return {"vintage": "ASGS 2021 Suburbs and Localities (points)", "_files": [SAL_FILE], "points": pts,
                "missing": missing}
