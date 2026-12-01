"""CREDITS.md from web/data/sources.json, so the attribution list can't drift from the data.

CREDITS.md is hand-written prose with generated blocks between marker comments:

    <!-- credits:begin NAME -->
    ...generated...
    <!-- credits:end NAME -->

`render()` replaces the inside of every block and leaves the rest alone. Run `uv run python -m pipeline credits`
after the data changes; tests/test_credits.py fails while CREDITS.md is out of date.

A new publisher or an unfamiliar licence text raises ValueError on purpose: add it to ORGS or LICENCES below, so a
person reads its terms before it is credited.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

from .core.paths import ROOT, WEB_DATA

CREDITS = ROOT / "CREDITS.md"
SOURCES = WEB_DATA / "sources.json"

# Publisher (as sources.json writes it) → (organisation, short name). The organisations are counted and give the
# order of the tables.
ORGS = {
    "Australian Bureau of Statistics": ("Australian Bureau of Statistics", "ABS"),
    "Geoscience Australia": ("Geoscience Australia", "Geoscience Australia"),
    "Geoscience Australia (Digital Earth Australia)": ("Geoscience Australia", "Geoscience Australia"),
    "Department of Climate Change, Energy, the Environment and Water (DCCEEW)":
        ("Department of Climate Change, Energy, the Environment and Water", "DCCEEW"),
    "Department of Infrastructure, Transport, Regional Development, Communications, Sport and the Arts":
        ("Department of Infrastructure, Transport, Regional Development, Communications, Sport and the Arts",
         "Dept of Infrastructure"),
    "Regional Data Hub, Department of Infrastructure, Transport, Regional Development, Communications, Sport and the "
    "Arts (ABS Census 2021 data)":
        ("Department of Infrastructure, Transport, Regional Development, Communications, Sport and the Arts",
         "Dept of Infrastructure"),
    "Bureau of Infrastructure and Transport Research Economics (BITRE)":
        ("Bureau of Infrastructure and Transport Research Economics", "BITRE"),
    "National Emergency Management Agency": ("National Emergency Management Agency", "NEMA"),
    "Australian Energy Market Operator (AEMO)": ("Australian Energy Market Operator", "AEMO"),
    "Australian Energy Market Operator (AEMO), WA": ("Australian Energy Market Operator", "AEMO"),
    "Department of Defence": ("Department of Defence", "Defence"),
    "NOAA National Centers for Environmental Information (via ERDDAP)":
        ("NOAA National Centers for Environmental Information", "NOAA"),
    "Natural Earth": ("Natural Earth", "Natural Earth"),
}
# Curated entries (publisher "auciv (curated)") credit the publisher of the data they derive from, if any.
CURATED_UPSTREAM = {
    "airport_point_overrides": ("State of Queensland", "Queensland Government"),
    "lng_plants": None,
}
CURATED = "auciv (curated)"
ORG_ORDER = [
    "Australian Bureau of Statistics", "Geoscience Australia", "Department of Climate Change, Energy, the Environment "
    "and Water", "Department of Infrastructure, Transport, Regional Development, Communications, Sport and the Arts",
    "Bureau of Infrastructure and Transport Research Economics", "National Emergency Management Agency",
    "Australian Energy Market Operator", "State of Queensland", "Department of Defence",
    "NOAA National Centers for Environmental Information", "Natural Earth", CURATED,
]

# Licence classes, tested in this order against the `license` text: (class, pattern, what the licence requires).
LICENCES = [
    ("All rights reserved (facts only used)", r"all rights reserved",
     "Nothing but facts is copied; see the note below."),
    ("AEMO copyright permission", r"^AEMO copyright",
     "AEMO permits use for any purpose \"only with accurate and appropriate attribution of the relevant AEMO Material "
     "and AEMO as its author\"."),
    ("Public domain", r"^Public domain", "No conditions; credited as a courtesy."),
    ("CC BY 3.0 AU", r"CC BY 3\.0 AU", "Credit the publisher and name the licence."),
    ("CC BY 2.5 AU", r"CC BY 2\.5 AU", "Credit the publisher and name the licence."),
    ("CC BY 4.0", r"CC BY 4\.0",
     "Credit the publisher, name and link the licence, and say what was changed. ABS: \"Source: Australian Bureau of "
     "Statistics\" / \"Based on ABS data\". Commonwealth agencies: \"© Commonwealth of Australia (…)\"; DCCEEW also "
     "asks that the Australian Government be acknowledged as the source. Queensland: \"© State of Queensland (…)\"."),
    ("CC BY (version not stated)", r"^Creative Commons Attribution\.",
     "Credit the publisher and the underlying source."),
    ("None (own work)", r"^Curated by auciv", "Hand-made, with no third-party data."),
]

# The order of the "at a glance" table (LICENCES is in matching order).
DISPLAY_ORDER = ["CC BY 4.0", "CC BY (version not stated)", "CC BY 3.0 AU", "CC BY 2.5 AU", "AEMO copyright permission",
                 "All rights reserved (facts only used)", "Public domain", "None (own work)"]


def _org(s):
    p = s["publisher"]
    if p == CURATED:
        if s["id"] not in CURATED_UPSTREAM:
            raise ValueError(f"credits: curated source {s['id']!r} is not in CURATED_UPSTREAM")
        return CURATED_UPSTREAM[s["id"]] or (CURATED, "auciv")
    if p not in ORGS:
        raise ValueError(f"credits: publisher {p!r} ({s['id']}) is not in ORGS; read its terms and add it")
    return ORGS[p]


def licence_class(s):
    for name, pat, _ in LICENCES:
        if re.search(pat, s["license"], re.IGNORECASE if name.startswith("All") else 0):
            return name
    raise ValueError(f"credits: licence of {s['id']!r} matches no class in LICENCES: {s['license']!r}")


def _cell(text):
    return str(text or "").replace("|", "\\|").replace("\n", " ")


def _sorted(sources):
    return sorted(sources, key=lambda s: (ORG_ORDER.index(_org(s)[0]) if _org(s)[0] in ORG_ORDER else 99, s["id"]))


def blocks(sources):
    """The generated blocks, by name."""
    srcs = _sorted(sources)
    orgs = {_org(s)[0] for s in srcs} - {CURATED}
    n_cur_only = sum(1 for s in srcs if _org(s)[0] == CURATED)
    out = {}
    out["count"] = (f"That makes **{len(srcs)} datasets**: {len(srcs) - n_cur_only} from {len(orgs)} publishers"
                    + (f", plus {n_cur_only} curated by auciv with no third-party data" if n_cur_only else "") + ".")

    rows = ["| Licence | Datasets | What it requires |", "|---|---|---|"]
    for name, _, need in sorted(LICENCES, key=lambda c: DISPLAY_ORDER.index(c[0])):
        group = [s for s in srcs if licence_class(s) == name]
        if not group:
            continue
        counts = {}
        for s in group:
            short = _org(s)[1]
            counts[short] = counts.get(short, 0) + 1
        who = ", ".join(f"{k} ({v})" for k, v in counts.items())
        flag = " Some wording is **UNVERIFIED** (see below)." if any("UNVERIFIED" in s["license"] for s in group) else ""
        rows.append(f"| {name} | {who} | {need}{flag} |")
    out["licences"] = "\n".join(rows)

    rows = ["| # | Dataset (`id`) | Publisher | Vintage | Licence | URL |", "|---|---|---|---|---|---|"]
    for i, s in enumerate(srcs, 1):
        unv = " (wording **UNVERIFIED**)" if "UNVERIFIED" in s["license"] else ""
        rows.append(f"| {i} | {_cell(s['title'])} (`{s['id']}`) | {_cell(s['publisher'])} | {_cell(s.get('vintage'))} "
                    f"| {licence_class(s)}{unv} | <{s['homepage']}> |")
    out["datasets"] = "\n".join(rows)

    lines, last = [], None
    for s in srcs:
        org = _org(s)[0]
        if org != last:
            if last is not None:
                lines.append("")
            lines += [f"**{org}**", ""]
            last = org
        lines.append(f"- `{s['id']}`: {s['license']}")
    out["attribution"] = "\n".join(lines)

    unv = [s["id"] for s in srcs if "UNVERIFIED" in json.dumps(s, ensure_ascii=False)]
    out["unverified"] = ("Flagged UNVERIFIED in `sources.json`: " + ", ".join(f"`{i}`" for i in unv) + "."
                         if unv else "Nothing in `sources.json` is flagged UNVERIFIED.")
    return out


BLOCK = re.compile(r"(<!-- credits:begin (\w+) -->\n)(.*?)(<!-- credits:end \2 -->)", re.S)


def render(text, sources):
    """`text` with every generated block replaced. Raises if a block is missing or unknown."""
    gen = blocks(sources)
    seen = set()

    def sub(m):
        name = m.group(2)
        if name not in gen:
            raise ValueError(f"credits: unknown block {name!r}")
        seen.add(name)
        return f"{m.group(1)}{gen[name]}\n{m.group(4)}"

    text = BLOCK.sub(sub, text)
    if seen != set(gen):
        raise ValueError(f"credits: CREDITS.md lacks blocks {sorted(set(gen) - seen)}")
    return text


def load_sources(path=SOURCES):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def cmd_credits():
    old = CREDITS.read_text(encoding="utf-8")
    new = render(old, load_sources())
    if new == old:
        print("CREDITS.md is up to date")
    else:
        CREDITS.write_text(new, encoding="utf-8")
        print("CREDITS.md regenerated from web/data/sources.json")
