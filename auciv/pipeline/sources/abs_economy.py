"""ABS economic series for M1: State Accounts (GSP and industry GVA), Labour Force (unemployment) and Total Value of
Dwellings (prices). See docs/AU_SOURCES.md "abs_state_accounts", "abs_labour_force" and "abs_dwelling_prices".
Series are found by their description, never by column letter.
"""

from __future__ import annotations

import re

from ..core.source import Source, SourceInfo
from ._abs_m1_urls import DWELLINGS, LABOUR_FORCE, STATE_ACCOUNTS
from ._abs_util import ABS_LICENCE, STATE_NAMES, find_series, latest, read_series

ABBR_ORDER = ["NSW", "VIC", "QLD", "SA", "WA", "TAS", "NT", "ACT"]
GSP_FILE = "5220001_Annual_Gross_State_Product_All_States.xlsx"
STATE_FILES = {a: f"52200{n:02d}_Annual_{a}.xlsx" for n, a in enumerate(ABBR_ORDER, 2)}
# ANZSIC division letter → contract industry key (yields.AU_INDUSTRIES)
DIVISION_KEYS = {"A": "agriculture", "B": "mining", "C": "manufacturing", "D": "utilities", "E": "construction",
                 "F": "wholesale", "G": "retail", "H": "accommodation", "I": "transportation", "J": "information",
                 "K": "finance", "L": "real_estate", "M": "professional", "N": "admin", "O": "public_admin",
                 "P": "education", "Q": "health", "R": "arts", "S": "other"}
LF_FILES = ["62020001.xlsx", "62020010.xlsx"]
DW_FILES = ["643201.xlsx", "643202.xlsx"]
CAPITAL_CITY = {"1GSYD": "Sydney", "2GMEL": "Melbourne", "3GBRI": "Brisbane", "4GADE": "Adelaide", "5GPER": "Perth",
                "6GHOB": "Hobart", "7GDAR": "Darwin", "8ACTE": "Canberra"}


def financial_year(d) -> str:
    """The financial year ending in the June of date d: 2026-06 → "2025–26" (en dash, STYLE_AU §5.4)."""
    return f"{d.year - 1}–{d.year % 100:02d}"


def chain_volume(series: dict) -> dict[str, float]:
    """{FY end year: $m} of an annual chain volume series (dates are the June ending each financial year)."""
    return {str(d.year): v for d, v in series["values"] if v is not None}


def quarter_text(q: str) -> str:
    """ "2026-Q3" (machine) → "September Quarter 2026" (the ABS's own wording, for vintages)."""
    y, n = q.split("-Q")
    return f"{['March', 'June', 'September', 'December'][int(n) - 1]} Quarter {y}"


def quarter(d) -> str:
    return f"{d.year}-Q{(d.month - 1) // 3 + 1}"


def state_accounts(state_series: list[dict]) -> dict:
    """One state's latest-year GVA by division, ownership of dwellings, total GVA, taxes, discrepancy and GSP ($m)."""
    gva, year = {}, None
    for s in state_series:
        m = re.fullmatch(r"(.+) \(([A-S])\) ; Industry gross value added: Current prices ;", s["description"])
        if m:
            d, v = latest(s)
            gva[DIVISION_KEYS[m.group(2)]] = v
            year = year or d
    if len(gva) != 19:
        raise ValueError(f"expected 19 ANZSIC divisions, found {sorted(gva)}")

    def one(pattern):
        d, v = latest(find_series(state_series, pattern))
        if d != year:
            raise ValueError(f"{pattern}: latest {d} differs from the industries' {year}")
        return v

    out = {
        "gva": gva,
        "dwellings": one(r"^Ownership of dwellings ; Industry gross value added: Current prices ;$"),
        "total_gva": one(r"^Total all industries ; Industry gross value added: Current prices ;$"),
        "taxes": one(r"^Total all industries ; Industry gross value added - Taxes less subsidies on products: Current prices ;$"),
        "discrepancy": one(r"^Total all industries ; Industry gross value added - Statistical Discrepancy \(P\): Current prices ;$"),
        "gsp": one(r"^Total all industries ; Gross state product: Current prices ;$"),
        "period_end": year.isoformat(),
    }
    resid = out["total_gva"] - sum(gva.values()) - out["dwellings"]
    if abs(resid) > 2:  # $m; published components are rounded
        raise ValueError(f"industries + dwellings differ from total GVA by {resid} $m")
    resid = out["gsp"] - out["total_gva"] - out["taxes"] - out["discrepancy"]
    if abs(resid) > 2:
        raise ValueError(f"GVA + taxes + discrepancy differ from GSP by {resid} $m")
    return out


class AbsStateAccounts(Source):
    info = SourceInfo(
        id="abs_state_accounts",
        title="Australian National Accounts: State Accounts, 2025–26",
        publisher="Australian Bureau of Statistics",
        homepage="https://www.abs.gov.au/statistics/economy/national-accounts/australian-national-accounts-state-accounts/2025-26-financial-year",
        license=ABS_LICENCE,
        description="Gross state product and industry gross value added by ANZSIC division, current prices, financial "
        "year 2025–26 (cat. 5220.0, released 18 November 2026; the latest year is revised in later releases), and GSP "
        "and GDP in chain volume measures (real) for every year from 1989–90. States' "
        "Gold is the published GSP; cities' Gold is an estimate that shares each industry's state output by Census "
        "2021 jobs at the place of work.",
        used_for=["Gold (GDP): states and Australia", "≈ City GDP",
                  "Economy: ≈ GDP by industry (each state's gross value added by industry)",
                  "Economy: real growth over time (GSP and GDP chain volume measures, every year from 1989–90)"],
    )

    def fetch(self, force=False):
        for f in [GSP_FILE, *STATE_FILES.values()]:
            self.download(STATE_ACCOUNTS + f, f, force=force, expect_binary=True)

    def process(self):
        states = {a: state_accounts(read_series(self.raw_dir / f, "Data2")) for a, f in STATE_FILES.items()}
        allstates = read_series(self.raw_dir / GSP_FILE, "Data1")
        d, gdp = latest(find_series(allstates, r"^Australia ; Gross domestic product: Current prices ;$"))
        for a, s in states.items():
            name = next(n for n, ab in STATE_NAMES.items() if ab == a)
            _, gsp = latest(find_series(allstates, rf"^{name} ; Gross state product: Current prices ;$"))
            if abs(gsp - s["gsp"]) > 1:
                raise ValueError(f"{a}: GSP {s['gsp']} in its workbook vs {gsp} in 5220001")
        fy = financial_year(d)
        print(f"    {fy}: Australia GDP {gdp:,.0f} $m; states sum {sum(s['gsp'] for s in states.values()):,.0f} $m")
        cvm = {"AUS": chain_volume(find_series(allstates, r"^Australia ; Gross domestic product: Chain volume measures ;$"))}
        for name, abbr in STATE_NAMES.items():
            cvm[abbr] = chain_volume(find_series(allstates, rf"^{name} ; Gross state product: Chain volume measures ;$"))
        print(f"    chain volume GSP/GDP: {min(cvm['AUS'])}–{max(cvm['AUS'])} (FY end years)")
        return {"vintage": f"State Accounts {fy} (current prices; chain volume measures)",
                "_files": [GSP_FILE, *STATE_FILES.values()],
                "year": fy, "year_end": d.year, "gdp_aus": gdp, "states": states, "cvm": cvm}


class AbsLabourForce(Source):
    info = SourceInfo(
        id="abs_labour_force",
        title="Labour Force, Australia (monthly)",
        publisher="Australian Bureau of Statistics",
        homepage="https://www.abs.gov.au/statistics/labour/employment-and-unemployment/labour-force-australia/oct-2026",
        license=ABS_LICENCE,
        description="Monthly unemployment rate from the Labour Force Survey (cat. 6202.0), October 2026: Australia "
        "seasonally adjusted (the top bar) and the trend series for each state and territory (the NT and ACT have no "
        "seasonally adjusted series). A sample survey: not comparable with the Census 2021 rates shown for cities.",
        used_for=["Unemployment: top bar and state panels"],
    )

    def fetch(self, force=False):
        for f in LF_FILES:
            self.download(LABOUR_FORCE + f, f, force=force, expect_binary=True)

    def process(self):
        t1 = read_series(self.raw_dir / LF_FILES[0], "Data1")
        d, sa = latest(find_series(t1, r"^Unemployment rate ; Persons ;$", "Seasonally Adjusted"))
        t10 = read_series(self.raw_dir / LF_FILES[1], "Data2")
        states = {}
        for name, abbr in STATE_NAMES.items():
            sd, tr = latest(find_series(t10, rf"^Unemployment rate ; Persons ; > {name} ;$", "Trend"))
            if sd != d:
                raise ValueError(f"{abbr} trend ends {sd}, Australia {d}")
            states[abbr] = round(tr / 100, 4)
        period = f"{d.year}-{d.month:02d}"
        print(f"    {period}: Australia {sa:.2f}% (SA); states trend {states}")
        return {"vintage": f"Labour Force, Australia, {d:%B %Y}", "_files": LF_FILES, "period": period,
                "nation_sa": round(sa / 100, 4), "states_trend": states}


class AbsDwellingPrices(Source):
    info = SourceInfo(
        id="abs_dwelling_prices",
        title="Total Value of Dwellings, September Quarter 2026",
        publisher="Australian Bureau of Statistics",
        homepage="https://www.abs.gov.au/statistics/economy/price-indexes-and-inflation/total-value-dwellings/sep-quarter-2026",
        license=ABS_LICENCE,
        description="Mean price of residential dwellings by state and for Australia (table 1), and median price of "
        "established house transfers for each capital city (table 2), latest quarter (preliminary). The Census has no "
        "home-value question, so cities outside the capitals have no official home value.",
        used_for=["Home value: capitals (median house price), states and Australia (mean dwelling price)"],
    )

    def fetch(self, force=False):
        for f in DW_FILES:
            self.download(DWELLINGS + f, f, force=force, expect_binary=True)

    def process(self):
        t1 = read_series(self.raw_dir / DW_FILES[0], "Data1")
        mean, when = {}, set()
        for name, abbr in [*STATE_NAMES.items(), ("Australia", "AUS")]:
            d, v = latest(find_series(t1, rf"^Mean price of residential dwellings ; {name} ;$"))
            mean[abbr] = round(v * 1000)
            when.add(d)
        t2 = read_series(self.raw_dir / DW_FILES[1], "Data1")
        median = {}
        for code, city in CAPITAL_CITY.items():
            d, v = latest(find_series(t2, rf"^Median Price of Established House Transfers \(Unstratified\) ; {city} ;$"))
            median[code] = round(v * 1000)
            when.add(d)
        if len(when) != 1:
            raise ValueError(f"dwelling price series end in different quarters: {sorted(when)}")
        q = quarter(when.pop())
        print(f"    {q}: mean {mean}; capital median houses {median}")
        return {"vintage": f"Total Value of Dwellings, {quarter_text(q)}", "_files": DW_FILES, "period": q, "mean": mean,
                "median_house": median}
