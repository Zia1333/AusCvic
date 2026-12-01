"""The AU M4 blocks on cities.json, states.json and nation.json (docs/DATA_CONTRACTS.md "AU M4" › Census,
GDP-volume and disasters blocks): official Census 2021 values with the M2 lens formulas (`census`; `bachelors` with
the citizens rule, so it equals citizens.json education.bachelors_plus), GSP/GDP chain
volume series (`gdp_volume`) and DRFA activations by year and hazard (`disasters`). A helper of au_m1, not a builder.
"""

from __future__ import annotations

from collections import Counter

from ..sources._abs_util import STE_ABBR
from .au_census import citizen_row
from .au_lenses import health_weights, sa2_values

CENSUS_SOURCE = "abs_census_gcp_2021"
# census key → (lens value key in sa2_values, decimals)
CENSUS_FIELDS = {"median_age": ("age", 1), "veterans": ("veterans", 4), "bachelors": ("bachelors", 4),
                 "faith": ("faith", 1), "health": ("health", 4), "transit": ("commute", 4)}


def census_block(rec: dict | None, weights: list[float], full: dict | None) -> dict:
    """One area's `census` block from its lens-column record (`rec`, "<table>:<column>" keys) and its full GCP record
    (`full`, for `bachelors`, which uses the citizens rule exactly); values null without a record."""
    vals = sa2_values(rec, weights) if rec else {}
    edu = citizen_row(full, "education") if full else None
    vals["bachelors"] = edu["bachelors_plus"] if edu else None  # = citizens.json education.bachelors_plus
    out = {"year": 2021, "source": CENSUS_SOURCE}
    for key, (lens_key, nd) in CENSUS_FIELDS.items():
        v = vals.get(lens_key)
        out[key] = None if v is None else round(v, nd)
    return out


def gdp_volume_block(series: dict[str, float], last_year: int) -> dict:
    """`gdp_volume`: the chain volume series in A$ (nearest million) by FY end year, up to `last_year`."""
    ser = {y: round(v) * 1_000_000 for y, v in sorted(series.items(), key=lambda kv: int(kv[0]))
           if int(y) <= last_year and v is not None}
    return {"measure": "chain volume measures", "unit": "aud", "source": "abs_state_accounts", "series": ser}


def disasters_blocks(acts: list[dict], since: str, last_year: int) -> tuple[dict[str, dict], dict]:
    """({state abbr: block}, nation block): distinct activations per state (each counted once per state it names)
    and nationally (each once), by calendar year of the start date and by first named hazard."""
    years = [str(y) for y in range(int(since[:4]), last_year + 1)]

    def block(rows):
        by_year = Counter(a["start"][:4] for a in rows)
        by_hz = Counter(a["hazard"] for a in rows)
        return {"source": "nema_drfa_activations", "since": since, "total": len(rows),
                "by_year": {y: by_year.get(y, 0) for y in years},
                "by_hazard": dict(sorted(by_hz.items(), key=lambda kv: (-kv[1], kv[0])))}

    states = {abbr: block([a for a in acts if code in a["states"]]) for code, abbr in STE_ABBR.items()
              if abbr in ("NSW", "VIC", "QLD", "SA", "WA", "TAS", "NT", "ACT")}
    return states, block(acts)


def add_blocks(cities: list[dict], states: list[dict], nat: dict, gcp: dict, acc: dict, drfa: dict) -> None:
    """Add `census` to every city, state and the nation; `gdp_volume` and `disasters` to the states and the nation."""
    weights = health_weights(gcp["aus_m2"]["AUS"])
    for c in cities:
        level = "gccsa" if c["kind"] == "gccsa" else "sua"
        c["census"] = census_block(gcp[f"{level}_m2"].get(c["id"]), weights, gcp[level].get(c["id"]))
    for s in states:
        s["census"] = census_block(gcp["ste_m2"].get(s["fips"]), weights, gcp["ste"].get(s["fips"]))
    nat["census"] = census_block(gcp["aus_m2"]["AUS"], weights, gcp["aus"]["AUS"])
    last = acc["year_end"]
    for s in states:
        s["gdp_volume"] = gdp_volume_block(acc["cvm"][s["abbr"]], last)
    nat["gdp_volume"] = gdp_volume_block(acc["cvm"]["AUS"], last)
    last_dis = int(drfa["last"][:4])
    by_state, national = disasters_blocks(drfa["activations"], drfa["since"], last_dis)
    for s in states:
        s["disasters"] = by_state[s["abbr"]]
    nat["disasters"] = national
