"""Australia, milestone M3: districts.json from Census 2021 jobs by place of work (WPP W09, SA2) and Jobs in Australia.

docs/DATA_CONTRACTS.md "AU M3", districts.json. A city's jobs in an industry are the sum over its member SA2s (cities.json
`counties`) of the Census place-of-work counts; Australia's are the sum over every real SA2 (pseudo rows left out),
and LQ = the city's share of its jobs in the industry ÷ Australia's share. Districts sum ANZSIC subdivisions and follow
the published rule (`rule.text`). Pay and the 1-year change in jobs come from Jobs in Australia (by SA4, where workers
live): ≈ jobs-weighted averages of SA4 medians, so both are marked as estimates.
"""

from __future__ import annotations

import json
from collections import defaultdict

from ..core.store import load_interim, write_web
from ..sources._anzsic import CODES, DIVISION, TITLE
from ..sources.abs_m1_city_set import is_pseudo_sa2
from .au_m3_common import Grid, load_web
from .yields import AU_INDUSTRIES

REQUIRES = ["world.json", "cities.json", "counties.json", "abs_census_wpp_2021", "abs_jobs_in_australia"]
PRODUCES = ["districts.json"]
REGIONS = {"au"}

RULE = {"min_lq": 1.25, "min_jobs": 1000, "min_share": 0.01, "specialty_lq": 3.0, "specialty_jobs": 2000,
        "specialty_share": 0.01, "specialty_floor": 500, "max_per_city": 5, "top_min_jobs": 500, "lq_min_jobs": 20,
        "port_needs_water": True, "badge_lq": 6.0, "badge_share": 0.03}
TOP_N = 8
RULE_TEXT = (
    "A district appears when the jobs in its industries have a location quotient (the city's share of its jobs in them "
    "divided by Australia's share) of at least 1.25 and number at least 1,000 or 1% of the city's jobs, or when one of "
    "its listed specialities has a location quotient of at least 3 with at least 2,000 jobs or 1% of the city's jobs "
    "(and never fewer than 500). Districts are ranked by how many jobs they have above the national norm (jobs minus "
    "jobs divided by the quotient); up to 5 per city. A Port also needs a city hex on or next to water or a mapped "
    "river. Jobs are Census 2021 counts where people work, summed over the city's SA2s. The city type is named after "
    "the strongest district, or after a listed district with a quotient of at least 6 and at least 3% of the city's "
    "jobs when there is one, and by its speciality's nickname when that speciality has a quotient of at least 3. A "
    "district stands on the city hex where most of its jobs are counted (by SA2). Pay and the 1-year change are ≈ "
    "Jobs in Australia figures for where workers live (2023–24).")

# (id, name, color, subdivisions, {sub: speciality}, generic label, {sub: label}, description)
CATALOG = [
    ("knowledge", "Knowledge precinct", "#4a7bd0", ["54", "59", "70", "81"],
     {"81": "Universities & TAFE", "70": "Computer services", "59": "Data & web services",
      "54": "Publishing (incl. software)"}, "Knowledge city", {"81": "University town", "70": "Tech city"},
     "Universities and TAFE, computer services, data and web services, and publishing (including software)."),
    ("business", "Business district", "#d9a62e", ["62", "63", "64"],
     {"62": "Banking & finance", "63": "Insurance & super", "64": "Finance services"}, "Business city", {},
     "Banking, insurance, superannuation and other financial services."),
    ("industrial", "Industrial estate", "#a0603a", [f"{i}" for i in range(11, 26)],
     {"11": "Food processing", "17": "Fuel refining", "18": "Chemicals", "21": "Metals", "23": "Transport equipment",
      "24": "Machinery"}, "Factory town", {"21": "Smelter town", "11": "Food-processing town"},
     "Manufacturing of every kind, from food processing to metals and machinery."),
    ("mine", "Mine works", "#7a5c3a", ["06", "07", "08", "09", "10"],
     {"06": "Coal mining", "07": "Oil & gas", "08": "Metal ore mining", "10": "Mining services"}, "Mining town",
     {"06": "Coal town", "07": "Gas town"}, "Mining, oil and gas, and the services that support them."),
    ("farm", "Farmlands", "#7fbf3f", ["01", "02", "03", "04", "05"],
     {"01": "Farming", "02": "Aquaculture", "03": "Forestry", "04": "Fishing"}, "Farm town", {},
     "Farming, aquaculture, forestry and fishing."),
    ("port", "Port", "#2f7fb8", ["48"], {"48": "Shipping"}, "Port city", {},
     "Water transport: shipping and ferries. Port operations are counted with airport services and are left out."),
    ("arts", "Arts precinct", "#b05fc7", ["55", "56", "89", "90"],
     {"55": "Film & sound", "56": "Broadcasting", "89": "Museums & heritage", "90": "Creative & performing arts"},
     "Arts city", {}, "Film and sound, broadcasting, museums and heritage, and the creative and performing arts."),
    ("leisure", "Leisure precinct", "#e07a5f", ["44", "91", "92"],
     {"44": "Hotels & resorts", "91": "Sport & recreation", "92": "Gambling"}, "Leisure city", {},
     "Hotels and resorts, sport and recreation, and gambling."),
    ("airport", "Airport", "#8fb8ec", ["49"], {"49": "Air transport"}, "Airport city", {}, "Air and space transport."),
    ("government", "Government precinct", "#c9a45c", ["75", "77"],
     {"75": "Public administration", "77": "Public order & safety"}, "Government town", {},
     "Public administration, and public order, safety and regulatory services (defence is not included)."),
    ("utilities", "Utilities works", "#3fa7d6", ["26", "27", "28", "29"],
     {"26": "Electricity", "27": "Gas supply", "28": "Water", "29": "Waste"}, "Utility town", {},
     "Electricity, gas, water and waste services."),
]
DIV_KEYS = list(AU_INDUSTRIES)
PAY_MEASURE = "jia_2023_24_median_per_job_weighted"  # one id for the one method (all three levels)
PAY_TEXT = ("≈ median employee income per job, all jobs including part-time, casual and short-term, averaged over "
            "industries by Census jobs, where workers live, 2023–24")
PAY_METHOD = ("Jobs in Australia 2023–24, Table 3.1: the median employee income per job for each ANZSIC subdivision in "
              "each SA4 (every job held in the year, including part-time, casual and short-term jobs; by the job "
              "holder's home address). A city's, a district's or an industry's figure is the average of those medians "
              "weighted by the Census 2021 place-of-work jobs of that city in each subdivision and SA4; Australia's is "
              "the same over Australia's subdivision medians. All pay figures use this one method, so they compare; "
              "a weighted average of medians is not itself a median, hence ≈.")


def lq(jobs: int, emp: int, nat_jobs: float, nat_emp: int) -> float | None:
    if jobs < RULE["lq_min_jobs"] or not nat_jobs or not emp:
        return None
    return round((jobs / emp) / (nat_jobs / nat_emp), 2)


class Pay:
    """≈ city figures from Jobs in Australia (SA4 × subdivision), weighted by the city's Census place-of-work jobs."""

    def __init__(self, jia: dict, wpp_sub: dict[str, list[int]]):
        self.y24, self.y23 = jia["years"]["2024"], jia["years"]["2023"]
        self.sa4_jobs: dict[str, list[int]] = defaultdict(lambda: [0] * len(CODES))  # Census POW jobs per SA4
        for sa2, row in wpp_sub.items():
            if not is_pseudo_sa2(sa2):
                acc = self.sa4_jobs[sa2[:3]]
                for i, v in enumerate(row):
                    acc[i] += v

    def weights(self, members: list[str], wpp_sub, idx: list[int]) -> dict[tuple[str, int], int]:
        w: dict[tuple[str, int], int] = defaultdict(int)
        for sa2 in members:
            row = wpp_sub.get(sa2)
            if row:
                for i in idx:
                    if row[i]:
                        w[(sa2[:3], i)] += row[i]
        return w

    def median(self, w) -> int | None:
        num = den = 0.0
        for (sa4, i), n in w.items():
            m = self.y24["median"].get(sa4, {}).get(CODES[i])
            if m is not None:
                num += n * m
                den += n
        return round(num / den / 100) * 100 if den else None

    def change(self, w) -> float | None:
        a = b = 0.0
        for (sa4, i), n in w.items():
            j24, j23 = self.y24["jobs"].get(sa4, {}).get(CODES[i]), self.y23["jobs"].get(sa4, {}).get(CODES[i])
            tot = self.sa4_jobs[sa4][i]
            if j24 is None or j23 is None or not tot:
                continue
            a += j24 * n / tot
            b += j23 * n / tot
        return round(a / b - 1, 3) if b > 0 else None

    def national_median(self, nat_sub: list[int]) -> int | None:
        """Australia, the same way: the AUS row's subdivision medians weighted by Australia's Census jobs in each."""
        num = den = 0.0
        for i, n in enumerate(nat_sub):
            m = self.y24["median"].get("AUS", {}).get(CODES[i])
            if m is not None and n:
                num += n * m
                den += n
        return round(num / den / 100) * 100 if den else None


def near_water(g: Grid, cells: list[int], rivers: list[dict]) -> bool:
    river_cells = set()
    for r in rivers:
        pts = r.get("pts") or []
        for k in range(0, len(pts) - 1, 2):
            river_cells.add(g.grid.cell_at(pts[k], pts[k + 1]))
    for c in cells:
        if g.water[c] or c in river_cells or any(n >= 0 and g.water[n] for n in g.grid.neighbours(c)):
            return True
    return False


def build() -> None:
    world, cities = load_web("world.json"), load_web("cities.json")
    counties = load_web("counties.json")
    g = Grid(world)
    wpp = load_interim("abs_census_wpp_2021")
    if wpp.get("subdivisions") != CODES:
        raise ValueError("abs_census_wpp_2021 interim lacks the subdivision columns (re-run process)")
    div_rows, sub_rows = wpp["sa2"], wpp["sub_sa2"]
    pay = Pay(load_interim("abs_jobs_in_australia"), sub_rows)
    ci = counties["columns"].index("cell")
    sa2_cell = {r[0]: r[ci] for r in counties["rows"]}

    real = [c for c in div_rows if not is_pseudo_sa2(c)]
    nat_div = [sum(div_rows[c][i] for c in real) for i in range(19)]
    nat_sub = [sum(sub_rows[c][i] for c in real) for i in range(len(CODES))]
    nat_emp = sum(nat_div)
    sub_i = {k: i for i, k in enumerate(CODES)}

    industries = {}
    for k, (letter, title) in AU_INDUSTRIES.items():
        industries[letter] = {"title": title, "level": "division", "division": k, "us_emp": nat_div[DIV_KEYS.index(k)]}
    for k in CODES:
        industries[k] = {"title": TITLE[k], "level": "subdivision", "division": DIVISION[k], "us_emp": nat_sub[sub_i[k]]}

    catalog = [{"id": did, "name": name, "icon": f"d-{did}", "color": color, "naics": codes, "sub": sub,
                "badge": {"id": did, "label": label, "labels": labels}, "description": desc, "caveat": None}
               for did, name, color, codes, sub, label, labels, desc in CATALOG]

    rows = {}
    for city in cities:
        members = [c for c in city["counties"] if c in div_rows]
        div = [sum(div_rows[c][i] for c in members) for i in range(19)]
        sub = [sum(sub_rows[c][i] for c in members) for i in range(len(CODES))]
        emp = sum(div)
        if not emp:
            rows[city["id"]] = None
            continue
        divisions = {k: [div[i], lq(div[i], emp, nat_div[i], nat_emp)] for i, k in enumerate(DIV_KEYS)}
        subdivisions = {k: [sub[i], lq(sub[i], emp, nat_sub[i], nat_emp)] for i, k in enumerate(CODES)}
        foot = [c for c in city["footprint"] if c != city["cell"]]
        water_ok = near_water(g, city["footprint"], world.get("rivers") or [])

        def sub_pay(idx):
            w = pay.weights(members, sub_rows, idx)
            return pay.median(w), pay.change(w)

        top = []
        ranked = sorted((k for k in CODES if subdivisions[k][0] >= RULE["top_min_jobs"] and subdivisions[k][1]),
                        key=lambda k: -subdivisions[k][1])[:TOP_N]
        for k in ranked:
            mp, ch = sub_pay([sub_i[k]])
            top.append({"naics": k, "emp": subdivisions[k][0], "lq": subdivisions[k][1], "avg_pay": None,
                        "median_pay": mp, "oty_pct": ch, "suppressed": 0, "lower_bound": False})

        ds = []
        for did, name, color, codes, subs, label, labels, desc in CATALOG:
            idx = [sub_i[k] for k in codes]
            jobs = sum(sub[i] for i in idx)
            nat = sum(nat_sub[i] for i in idx)
            d_lq = lq(jobs, emp, nat, nat_emp)
            share = jobs / emp
            broad = d_lq is not None and d_lq >= RULE["min_lq"] and (jobs >= RULE["min_jobs"] or share >= RULE["min_share"])
            cands = [k for k in subs if subdivisions[k][0] >= RULE["specialty_floor"] and (subdivisions[k][1] or 0) > 1]
            best = max(cands, key=lambda k: subdivisions[k][1], default=None)
            qual = [k for k in cands if subdivisions[k][1] >= RULE["specialty_lq"]
                    and (subdivisions[k][0] >= RULE["specialty_jobs"] or subdivisions[k][0] / emp >= RULE["specialty_share"])]
            if not broad and not qual:
                continue
            if did == "port" and not water_ok:
                continue
            strength = jobs - jobs / d_lq if broad else 0
            if qual:
                q = max(qual, key=lambda k: subdivisions[k][0] - subdivisions[k][0] / subdivisions[k][1])
                strength = max(strength, subdivisions[q][0] - subdivisions[q][0] / subdivisions[q][1])
                if not broad:
                    best = q
            mp, ch = sub_pay(idx)
            ds.append({"id": did, "lq": d_lq, "emp": jobs, "share": round(share, 3), "avg_pay": None, "median_pay": mp,
                       "oty_pct": ch, "sub": best, "sub_lq": subdivisions[best][1] if best else None,
                       "sub_emp": subdivisions[best][0] if best else None, "sub_lower_bound": False,
                       "via": "broad" if broad else "specialty", "strength": round(strength), "suppressed": 0,
                       "lower_bound": False, "cell": None, "_idx": idx})
        ds.sort(key=lambda d: -d["strength"])
        ds = ds[:RULE["max_per_city"]]
        # district hexes: the footprint hex (not the city's own) holding most of the district's jobs, by SA2 cell
        used = set()
        for d in ds:
            per_cell: dict[int, int] = defaultdict(int)
            for sa2 in members:
                c = sa2_cell.get(sa2)
                if c in foot:
                    per_cell[c] += sum(sub_rows[sa2][i] for i in d["_idx"])
            cands = sorted((c for c, n in per_cell.items() if n > 0 and c not in used),
                           key=lambda c: (-per_cell[c], c))
            if cands:
                d["cell"] = cands[0]
                used.add(cands[0])
        for d in ds:
            d.pop("_idx")
        badge = None
        if ds:
            extreme = [d for d in ds if (d["lq"] or 0) >= RULE["badge_lq"] and d["share"] >= RULE["badge_share"]]
            b = extreme[0] if extreme else ds[0]
            cat = next(c for c in CATALOG if c[0] == b["id"])
            label = cat[5]
            if b["sub"] and (b["sub_lq"] or 0) >= RULE["specialty_lq"] and b["sub"] in cat[6]:
                label = cat[6][b["sub"]]
            if b["id"] == "government" and city["kind"] == "gccsa":
                label = "Capital city" if city.get("capital") else "Seat of government"
            what = cat[4].get(b["sub"]) if b["sub"] and (b["sub_lq"] or 0) >= (b["lq"] or 0) else cat[1]
            val = b["sub_lq"] if what != cat[1] else b["lq"]
            badge = {"id": b["id"], "label": label, "district": b["id"], "basis": "census",
                     "text": f"{what}: {val:.1f}× the national share of jobs" if val else what}
        rows[city["id"]] = {
            "emp": emp, "avg_pay": None,
            "median_pay": pay.median(pay.weights(members, sub_rows, list(range(len(CODES))))),
            "counties": [sum(1 for c in members if sum(div_rows[c][:19]) > 0), len(city["counties"])],
            "divisions": divisions, "subdivisions": subdivisions, "top": top, "districts": ds, "badge": badge,
        }

    doc = {
        "version": 1, "vintage": "Census 2021, place of work · Jobs in Australia 2023–24", "year": 2021,
        "sources": ["abs_census_wpp_2021", "abs_jobs_in_australia"], "code_system": "ANZSIC 2006",
        "levels": ["division", "subdivision"], "rule": {**RULE, "text": RULE_TEXT},
        "pay": {"stat": "median", "what": "median employee income per job", "basis": "where workers live", "year": 2024,
                "estimate": True, "source": "abs_jobs_in_australia", "text": PAY_TEXT, "method": PAY_METHOD,
                # one descriptor per level; the same `measure` id = the same statistic, so the figures compare
                **{level: {"measure": PAY_MEASURE, "text": PAY_TEXT, "basis": "where workers live", "year": 2024,
                           "estimate": True, "applies_to": applies}
                   for level, applies in (("city", "cities[id].median_pay"),
                                          ("district", "cities[id].districts[].median_pay and top[].median_pay"),
                                          ("national", "national.median_pay"))},
                "comparable": ["city", "district", "national"]},
        "change": {"years": [2023, 2024], "what": "employee jobs, where workers live", "estimate": True,
                   "source": "abs_jobs_in_australia",
                   "text": "change in employee jobs, 2022–23 to 2023–24, where workers live"},
        "catalog": catalog, "industries": industries,
        "national": {"emp": nat_emp, "avg_pay": None, "median_pay": pay.national_median(nat_sub)},
        "cities": rows,
    }
    write_web("districts.json", doc)
    for cid in ("1GSYD", "8ACTE", "3017", "3006", "5004"):
        r = rows.get(cid)
        if r:
            print(f"    {cid}: {r['badge'] and r['badge']['label']} | "
                  + ", ".join(f"{d['id']} ×{d['lq']} ({d['emp']:,})" for d in r["districts"][:3]))


def check(web_dir) -> list[tuple[str, str]]:
    p = web_dir / "districts.json"
    if not p.exists():
        return [("NOTE", "districts.json missing")]
    doc = json.loads(p.read_text())
    if doc.get("code_system") != "ANZSIC 2006":
        return [("NOTE", "districts.json: not the Australian file")]
    rows = [r for r in doc["cities"].values() if r]
    badges = defaultdict(int)
    for r in rows:
        if r["badge"]:
            badges[r["badge"]["label"]] += 1
    return [("PASS", f"districts.json (AU): {len(rows)} cities; city types "
                     + ", ".join(f"{k} {v}" for k, v in sorted(badges.items(), key=lambda kv: -kv[1])))]
