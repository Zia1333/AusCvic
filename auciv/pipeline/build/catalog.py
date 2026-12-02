"""sources.json – the Almanac's bibliography, generated from the registry + manifests.

Each source cites only the raw files its latest process() used (interim "files"),
or every manifest entry if it did not say. Only the sources the active region's builders read are listed.
"""

import json

from ..core.fetch import read_manifest
from ..core.paths import WEB_DATA
from ..core.store import load_interim_payload, write_web
from ..sources import SOURCES

REQUIRES: list[str] = []
PRODUCES = ["sources.json"]
RUN_LAST = True


def build() -> None:
    from . import region_sources  # the registry is complete by the time builders run

    wanted = set(region_sources())
    try:  # entries of the previous build, kept for sources not fetched in this checkout (no manifest, no interim)
        previous = {e["id"]: e for e in json.loads((WEB_DATA / "sources.json").read_text())}
    except (OSError, ValueError, KeyError, TypeError):
        previous = {}
    out = []
    for s in SOURCES:
        if s.id not in wanted:
            continue
        try:
            payload = load_interim_payload(s.id)
        except FileNotFoundError:
            payload = {}
        manifest = read_manifest(s.id)
        if not manifest and not payload and s.id in previous:
            print(f"    {s.id}: not fetched here, keeping its previous entry")
            # registry text (title, description, licence …) from the code; vintage and files from the last build
            out.append({**previous[s.id], **s.info.to_dict()})
            continue
        used = payload.get("files")  # raw files the latest process() said it used, else cite them all
        names = sorted(manifest) if used is None else [f for f in sorted(used) if f in manifest]
        if used is not None and len(names) < len(used):
            print(f"    ! {s.id}: {len(used) - len(names)} used file(s) missing from manifest")
        files = [
            {"file": name, "url": m["url"], "retrieved": m["retrieved"], "sha256": m["sha256"], "bytes": m["bytes"]}
            for name in names
            for m in [manifest[name]]
        ]
        vintage = payload.get("vintage")
        out.append({**s.info.to_dict(), "vintage": vintage, "files": files})
    write_web("sources.json", out)
