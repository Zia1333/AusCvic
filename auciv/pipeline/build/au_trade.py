"""Australia, milestone M4: trade.json = the major domestic air passenger routes (BITRE city pairs), between the
airports of infrastructure.json. No open origin–destination freight table exists, so there are no freight flows.

docs/DATA_CONTRACTS.md "AU M4" › trade.json.
"""

from __future__ import annotations

from ..core.store import load_interim, write_web
from .au_m3_common import load_web

REQUIRES = ["infrastructure.json", "cities.json", "bitre_domestic_city_pairs"]
PRODUCES = ["trade.json"]
REGIONS = {"au"}

MIN_TRIPS = 250_000
MAX_ROUTES = 50


def build() -> None:
    infra = load_web("infrastructure.json")
    airports = infra["airports"]
    year = airports[0]["year"]
    fy = f"{year - 1}–{str(year)[2:]}"
    by_city = {a["city"].upper(): a for a in airports}  # BITRE city names = the airport file's AIRPORT names
    pairs = load_interim("bitre_domestic_city_pairs")["pairs"].get(str(year)) or {}
    routes, skipped = [], []
    for key, rec in pairs.items():
        if rec["trips"] < MIN_TRIPS:
            continue
        c1, c2 = key.split("|")
        a1, a2 = by_city.get(c1), by_city.get(c2)
        if not a1 or not a2:
            skipped.append(key)
            continue
        if rec["months"] != 12:
            raise ValueError(f"{key}: {rec['months']} months in {fy}")
        a, b = sorted((a1["id"], a2["id"]))
        routes.append({"a": a, "b": b, "volume": int(round(rec["trips"])), "modes": {"air": 1}, "top_mode": "air",
                       "commodity": None, "dist_km": None if rec["km"] is None else int(round(rec["km"])),
                       "path": [next(x for x in airports if x["id"] == a)["cell"],
                                next(x for x in airports if x["id"] == b)["cell"]]})
    routes.sort(key=lambda r: (-r["volume"], r["a"], r["b"]))
    routes = routes[:MAX_ROUTES]
    for i, r in enumerate(routes, 1):
        r["rank"] = i
    routes = [{k: r[k] for k in ("a", "b", "rank", "volume", "modes", "top_mode", "commodity", "dist_km", "path")}
              for r in routes]
    used = sorted({z for r in routes for z in (r["a"], r["b"])})
    air = {a["id"]: a for a in airports}
    zones = [{"id": z, "kind": "airport", "name": air[z]["name"], "short": air[z]["city"], "states": [air[z]["state"]],
              "cities": [air[z]["cbsa"]] if air[z]["cbsa"] else [],
              "anchor": {"cell": air[z]["cell"], "x": air[z]["x"], "y": air[z]["y"], "city": air[z]["cbsa"]}}
             for z in used]
    doc = {
        "version": 1, "title": "Major air passenger routes",
        "vintage": f"BITRE Domestic airlines: top routes {fy}", "year": year, "period": f"{year - 1}-{str(year)[2:]}",
        "sources": ["bitre_domestic_city_pairs"],
        "rule": f"Domestic city pairs with at least {MIN_TRIPS:,} passenger trips in {fy}, both directions together "
                "(BITRE publishes its top routes only). Air passengers, not freight: no open origin–destination "
                f"freight data exists for Australia. {fy} by design, the year of the airport figures: BITRE's "
                "annual airport file stops there, although its city-pairs file runs to July 2026.",
        "path_note": "Drawn as arcs between the two airports: not flight paths. Passengers, not freight.",
        "unit": "passengers", "units": {"volume": "passenger trips a year, both directions"}, "directed": False,
        "modes": [{"id": "air", "name": "Air passengers"}],
        "national": None, "zones": zones, "routes": routes,
    }
    write_web("trade.json", doc)
    print(f"    {len(routes)} air routes ≥ {MIN_TRIPS:,} trips in {fy} between {len(zones)} airports"
          + (f"; pairs with an airport not in infrastructure.json: {skipped}" if skipped else ""))
