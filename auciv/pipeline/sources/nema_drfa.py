"""NEMA, DRFA Activation History by LGA (data.gov.au, CC BY 2.5 AU).

See docs/AU_SOURCES.md "nema_drfa_activations". The CSV's file name changes with each update, so its URL is found
through the CKAN API (skipped under --offline: the newest cached CSV is used).
"""

from __future__ import annotations

import csv
import io
import json
from collections import defaultdict

from ..core.source import Source, SourceInfo
from ..core.text import day_text

PACKAGE = "https://data.gov.au/data/api/3/action/package_show?id=drfa-activation-history-by-lga"
PACKAGE_FILE = "package_show.json"
SINCE = "2017-09-08"  # the earliest disaster_start_date in the file (DRFA era); the lens says "since Sept 2017"


def count_activations(text: str, since: str = SINCE) -> tuple[dict[str, int], dict]:
    """{ASGS 2021 LGA code: distinct `agrn`} over LGA rows with a hazard type and a start date on or after `since`.

    Suburb rows (Location_Type SAL, Victorian AGDRP listings) and rows with no hazard_type (non-natural events)
    are left out."""
    seen: dict[str, set] = defaultdict(set)
    stats = {"rows": 0, "sal": 0, "no_hazard": 0, "before": 0, "first": None, "last": None}
    for r in csv.DictReader(io.StringIO(text)):
        stats["rows"] += 1
        if (r.get("Location_Type") or "").strip() != "LGA":
            stats["sal"] += 1
            continue
        if not (r.get("hazard_type") or "").strip():
            stats["no_hazard"] += 1
            continue
        day = (r.get("disaster_start_date") or "")[:10]
        if day < since:
            stats["before"] += 1
            continue
        stats["first"] = min(filter(None, [stats["first"], day]))
        stats["last"] = max(filter(None, [stats["last"], day]))
        seen[r["Location_code"].strip()].add(r["agrn"].strip())
    return {code: len(a) for code, a in sorted(seen.items())}, stats


def activations(text: str, since: str = SINCE) -> list[dict]:
    """Every activation (`agrn`) with an LGA row under the lens rules (LGA rows, a hazard type, start on or after
    `since`): its start date, first named hazard and the STE codes of its LGAs (the LGA code's first digit).
    For the AU M4 states.json / nation.json `disasters` blocks."""
    acts: dict[str, dict] = {}
    for r in csv.DictReader(io.StringIO(text)):
        hz = (r.get("hazard_type") or "").strip()
        day = (r.get("disaster_start_date") or "")[:10]
        if (r.get("Location_Type") or "").strip() != "LGA" or not hz or day < since:
            continue
        a = acts.setdefault(r["agrn"].strip(), {"agrn": r["agrn"].strip(), "start": day,
                                                "hazard": hz.split(",")[0].strip(), "states": set()})
        a["start"] = min(a["start"], day)
        a["states"].add(r["Location_code"].strip()[:1])
    return [{**a, "states": sorted(a["states"])} for _, a in sorted(acts.items())]


class NemaDrfaActivations(Source):
    info = SourceInfo(
        id="nema_drfa_activations",
        title="DRFA Activation History by LGA",
        publisher="National Emergency Management Agency",
        homepage="https://www.data.gov.au/data/dataset/drfa-activation-history-by-lga",
        license="Creative Commons Attribution 2.5 Australia (CC BY 2.5 AU). © Commonwealth of Australia. Source: "
        "National Emergency Management Agency, DRFA Activation History by LGA (data.gov.au).",
        description="Every activation of the Disaster Recovery Funding Arrangements (joint Commonwealth–state "
        "disaster funding) with the Local Government Areas it names, from September 2017. auciv counts distinct "
        "activations (AGRN) per LGA for natural hazards. An activation is an administrative decision that unlocks "
        "funding, not a measure of damage, and state practice differs.",
        used_for=["Lenses: Disasters (DRFA activations since Sept 2017)",
                  "Culture: disaster activations by year and hazard, per state and for Australia"],
    )

    def _csv_name(self) -> str:
        return "drfa_activation_history.csv"

    def fetch(self, force=False):
        if self.offline:
            return
        self.download(PACKAGE, PACKAGE_FILE, force=True)
        pkg = json.loads((self.raw_dir / PACKAGE_FILE).read_text(encoding="utf-8"))
        url = next(r["url"] for r in pkg["result"]["resources"] if r.get("format", "").upper() == "CSV" or
                   r["url"].lower().endswith(".csv"))
        self.download(url, self._csv_name(), force=True)

    def process(self):
        text = (self.raw_dir / self._csv_name()).read_text(encoding="utf-8-sig")
        counts, stats = count_activations(text)
        print(f"    {stats['rows']} rows ({stats['sal']} suburb rows, {stats['no_hazard']} non-natural left out); "
              f"{len(counts)} LGAs with activations, {stats['first']} … {stats['last']}")
        return {"vintage": f"DRFA activations {day_text(stats['first'])} to {day_text(stats['last'])}", "_files": [self._csv_name()],
                "since": SINCE, "first": stats["first"], "last": stats["last"], "lga": counts,
                "activations": activations(text)}
