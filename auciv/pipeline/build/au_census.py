"""Census 2021 GCP records → the AU economic fields and the citizens.json rows (docs/DATA_CONTRACTS.md "AU M1").

A helper (no build()): au_m1.py calls it for every city, state and Australia. Inputs are one GCP DataPack record
({column: value}, persons columns of G01 G02 G04A/B G09F-H G43 G49B G54C/D G60B G62).
"""

from __future__ import annotations

from .citizens import largest_remainder, specialists
from .yields import AU_INDUSTRIES, AU_YIELD_INDUSTRIES

# G54C/G54D persons totals, by place of usual residence
G54 = {"agriculture": "P_Ag_For_Fshg_Tot", "mining": "P_Mining_Tot", "manufacturing": "P_Manufact_Tot",
       "utilities": "P_El_Gas_Wt_Waste_Tot", "construction": "P_Constru_Tot", "wholesale": "P_WhlesaleTde_Tot",
       "retail": "P_RetTde_Tot", "accommodation": "P_Accom_food_Tot", "transportation": "P_Trans_post_wrehsg_Tot",
       "information": "P_Info_media_teleco_Tot", "finance": "P_Fin_Insur_Tot", "real_estate": "P_RtnHir_REst_Tot",
       "professional": "P_Pro_scien_tec_Tot", "admin": "P_Admin_supp_Tot", "public_admin": "P_Public_admin_sfty_Tot",
       "education": "P_Educ_trng_Tot", "health": "P_HlthCare_SocAs_Tot", "arts": "P_Art_recn_Tot",
       "other": "P_Oth_scs_Tot"}
assert list(G54) == list(AU_INDUSTRIES)

FIGURES = {"workforce": 20, "age": 10, "commute": 10}
AGE_BANDS_25 = ["25_34", "35_44", "45_54", "55_64", "65_74", "75_84", "85ov"]
SINGLE_YEARS = [f"Age_yr_{a}_P" for a in range(0, 80)]
OLD_GROUPS = ["Age_yr_80_84_P", "Age_yr_85_89_P", "Age_yr_90_94_P", "Age_yr_95_99_P", "Age_yr_100_yr_over_P"]
MESC = ["England", "Scotland", "Wales", "Ireland", "New_Zealand", "USA", "Canada", "South_Africa"]
# Every other overseas birthplace column of G09 (persons), "Elsewhere" included: summed, not taken as a remainder, so
# the row's total can be checked against the published population.
G09_OTHER = ["Afghanistan", "Bangladesh", "Bosnia_Herzegov", "Brazil", "Cambodia", "Chile", "China", "Croatia", "Egypt",
             "Fiji", "France", "Germany", "Greece", "Hong_Kong_SAR_Ch", "India", "Indonesia", "Iran", "Iraq", "Italy",
             "Japan", "Korea_South", "Lebanon", "Malaysia", "Malta", "Mauritius", "Myanmar", "Nepal", "Netherlands",
             "North_Macedonia", "Pakistan", "PNG", "Philippines", "Poland", "Samoa", "Singapore", "Sri_Lanka", "Taiwan",
             "Thailand", "Turkey", "Vietnam", "Zimbabwe", "Elsewhere"]
PT_ONE = ["One_method_Train_P", "One_method_Bus_P", "One_method_Ferry_P", "One_met_Tram_or_lt_rail_P"]
PT_MULTI = ["Two_methods_Train_Tot_P", "Two_methods_Bus_Tot_P", "Three_meth_Tr_2_oth_meth_P",
            "Three_met_Bs_2_ot_met_ex_tr_P"]
OTHER = ["One_met_Taxi_or_Rideshare_P", "One_method_Truck_P", "One_method_Motorbike_scootr_P", "One_method_Bicycle_P",
         "One_method_Other_P", "Two_methds_Othr_two_methds_P", "Three_meth_Othr_three_meth_P"]


def _ages(lo: int, hi: int | None) -> list[str]:
    cols = [f"Age_yr_{a}_P" for a in range(lo, 80 if hi is None else hi + 1)]
    return cols + (OLD_GROUPS if hi is None else [])


# row → [(key, label, icon, [columns added], [columns subtracted])]; "no_qualification" is computed below
GROUPS = {
    "workforce": [
        ("managers", "Managers", "c-executive", ["P_Tot_Managers"]),
        ("professionals", "Professionals", "c-scholar", ["P_Tot_Professionals"]),
        ("technicians_trades", "Technicians & trades workers", "c-builder", ["P_Tot_TechnicTrades_W"]),
        ("community_personal", "Community & personal service workers", "c-healer", ["P_Tot_CommunPersnlSvc_W"]),
        ("clerical_admin", "Clerical & administrative workers", "c-clerk", ["P_Tot_ClericalAdminis_W"]),
        ("sales", "Sales workers", "c-service", ["P_Tot_Sales_W"]),
        ("machinery_drivers", "Machinery operators & drivers", "c-maker", ["P_Tot_Mach_oper_drivers"]),
        ("labourers", "Labourers", "c-farmer", ["P_Tot_Labourers"]),
    ],
    "age": [
        ("child", "Children (0–17)", "c-child", _ages(0, 17)),
        ("young", "Young adults (18–34)", "c-young", _ages(18, 34)),
        ("midlife", "Middle-aged (35–64)", "c-midlife", _ages(35, 64)),
        ("elder", "65 and over", "c-elder", _ages(65, None)),
    ],
    "commute": [
        ("drove_alone", "Car, as driver", "c-car", ["One_method_Car_as_driver_P"]),
        ("carpool", "Car, as passenger", "c-carpool", ["One_method_Car_as_passenger_P"]),
        ("transit", "Train, bus, ferry or tram", "c-transit", PT_ONE + PT_MULTI),
        ("walk", "Walked only", "c-walk", ["One_method_Walked_only_P"]),
        ("other", "Bicycle, motorbike, taxi & other", "c-bike", OTHER),
        ("home", "Worked at home", "c-home", ["Worked_home_P"]),
    ],
    "education": [
        ("no_qualification", "No non-school qualification", "c-school", []),
        ("certificate", "Certificate I–IV", "c-trade", [f"P_Cert_Lev_Tot_{b}" for b in AGE_BANDS_25]),
        ("diploma", "Advanced diploma & diploma", "c-diploma", [f"P_AdvDip_and_Dip_{b}" for b in AGE_BANDS_25]),
        ("bachelors", "Bachelor degree", "c-bachelors", [f"P_BachDeg_{b}" for b in AGE_BANDS_25]),
        ("postgraduate", "Graduate diploma, certificate & postgraduate degree", "c-graduate",
         [f"P_PGrad_Deg_{b}" for b in AGE_BANDS_25] + [f"P_GradDip_and_GradCert_{b}" for b in AGE_BANDS_25]),
    ],
    "nativity": [
        ("australia", "Born in Australia", "c-native", ["P_Australia_Tot"]),
        ("english_speaking", "Born in a main English-speaking country", "c-abroad", [f"P_{c}_Tot" for c in MESC]),
        ("other_overseas", "Born in another country", "c-foreign", [f"P_{c}_Tot" for c in G09_OTHER]),
    ],
}
LINES = {
    "workforce": "G60B {}", "age": "G04A/G04B single years {}", "commute": "G62 {}", "education": "G49B {} (25+)",
    "nativity": "G09 {}",
}
PERSONS_25 = [f"Age_{b}_yr_P" if b != "85ov" else "Age_85ov_P" for b in AGE_BANDS_25]
ROWS = {
    "workforce": "Employed persons 15+ by occupation (ANZSCO 2013 major group); Census 2021, place of usual residence",
    "age": "Usual residents by age; Census 2021",
    "commute": "Employed persons by method of travel to work on Census day, 10 August 2021 (excludes those who did "
               "not go to work and not stated). Greater Sydney and Greater Melbourne were in COVID-19 lockdown that "
               "day, so working at home is far above normal there.",
    "education": "Persons aged 25+ by highest non-school qualification; Census 2021 (a qualification whose level "
                 "is inadequately described or not stated is left out). Degree shares are of people aged 25+ "
                 "(QuickStats quotes people aged 15+).",
    "nativity": "Usual residents by country of birth (not stated excluded); Census 2021",
}


def _sum(rec: dict, cols: list[str]) -> float:
    missing = [c for c in cols if c not in rec]
    if missing:
        raise KeyError(f"Census record lacks {missing[:4]}")
    return sum(rec[c] for c in cols)


def counts(rec: dict, row: str) -> dict[str, int]:
    out = {}
    for key, _, _, cols in GROUPS[row]:
        out[key] = round(_sum(rec, cols)) if cols else 0
    if row == "education":  # persons 25+ minus everyone in G49B's 25+ bands (incl. level not described / not stated)
        in_g49 = _sum(rec, [f"G49B:P_Tot_{b}" for b in AGE_BANDS_25])
        rest = round(_sum(rec, PERSONS_25) - in_g49)
        if rest < 0:
            raise ValueError(f"education: more people in G49B (25+) than persons 25+ in G01 ({rest})")
        out["no_qualification"] = rest
    return out


def base(rec: dict, row: str) -> int:
    """The row's universe from published totals, mostly of another table than the categories (so a wrong column
    shows up as a gap between `total` and `base`), minus the counts the contract leaves out (not stated)."""
    employed = _sum(rec, ["lfs_Emplyed_wrked_full_time_P", "lfs_Emplyed_wrked_part_time_P",
                          "lfs_Employed_away_from_work_P"])
    if row == "workforce":
        return round(employed - _sum(rec, ["P_Tot_Occu_ID_NS"]))
    if row == "age":
        return round(_sum(rec, ["Tot_P_P"]))
    if row == "commute":
        return round(employed - _sum(rec, ["Did_not_go_to_work_P", "Method_travel_to_work_ns_P"]))
    if row == "education":
        left_out = [f"P_Lev_Edu_IDes_{b}" for b in AGE_BANDS_25] + [f"P_Lev_Edu_NS_{b}" for b in AGE_BANDS_25]
        return round(_sum(rec, PERSONS_25) - _sum(rec, left_out))
    if row == "nativity":
        return round(_sum(rec, ["Tot_P_P"]) - _sum(rec, ["P_COB_NS_Tot"]))
    raise KeyError(row)


BASE_TOLERANCE = 0.05  # |total / base − 1|: Census perturbation stays far below this


def citizen_row(rec: dict, row: str) -> dict | None:
    c = counts(rec, row)
    total = sum(c.values())
    if total <= 0:
        return None
    out = {"total": total, "base": base(rec, row), "counts": c,
           "shares": {k: round(v / total, 3) for k, v in c.items()}}
    if row in FIGURES:
        out["figures"] = largest_remainder(c, FIGURES[row])
    if row == "age":
        out["median"] = float(rec["Median_age_persons"]) if rec.get("Median_age_persons") else None
    if row == "education":
        out["bachelors_plus"] = round((c["bachelors"] + c["postgraduate"]) / total, 4)
    if row == "nativity":
        out["foreign_born"] = round((c["english_speaking"] + c["other_overseas"]) / total, 4)
    return out


def verify(rec: dict, row: dict, what: str) -> None:
    """Regression guards against column mix-ups (the build fails rather than publish a wrong row)."""
    for name in GROUPS:
        r = row[name]
        if r and abs(r["total"] / r["base"] - 1) > BASE_TOLERANCE:
            raise ValueError(f"{what} {name}: total {r['total']:,} is not within {BASE_TOLERANCE:.0%} of {r['base']:,}")
    born = _sum(rec, ["Birthplace_Elsewhere_P"]) / _sum(rec, ["Birthplace_Australia_P", "Birthplace_Elsewhere_P"])
    if row["nativity"] and abs(row["nativity"]["foreign_born"] - born) > 0.01:
        raise ValueError(f"{what}: foreign_born {row['nativity']['foreign_born']} vs G01 {born:.4f}")
    if row["education"] and row["education"]["total"] > _sum(rec, PERSONS_25):
        raise ValueError(f"{what}: education total exceeds persons 25+")


def citizens(rec: dict, national: dict | None, what: str = "") -> dict:
    """A citizens.json row; `national` = Australia's row (None when building it)."""
    row = {name: citizen_row(rec, name) for name in GROUPS}
    verify(rec, row, what)
    row["specialists"] = specialists(row, national) if national else []
    if national is not None:
        row["reliable"] = True
    return row


def groups_doc() -> dict:
    return {row: [{"key": k, "label": label, "icon": icon,
                   "lines": LINES[row].format(" + ".join(cols[:3]) + (" …" if len(cols) > 3 else "") if cols else
                                              "persons 25+ (G01) − everyone in G49B")}
                  for k, label, icon, cols in g] for row, g in GROUPS.items()}


def economy(rec: dict) -> dict:
    """The Census part of the economic shape (contract "AU M1"); gdp, population and growth come from elsewhere."""
    get = rec.get
    jobs = {k: int(_sum(rec, [c])) for k, c in G54.items()}
    yields = {y: sum(jobs[k] for k in ks) for y, ks in AU_YIELD_INDUSTRIES.items()}
    lf, unemp = get("lfs_Tot_LF_P"), get("lfs_Unmplyed_lookng_for_wrk_P")
    inc, rent = get("Median_tot_hhd_inc_weekly"), get("Median_rent_weekly")
    return {
        "census_population": int(_sum(rec, ["Tot_P_P"])),
        "employed": int(_sum(rec, ["lfs_Emplyed_wrked_full_time_P", "lfs_Emplyed_wrked_part_time_P",
                                   "lfs_Employed_away_from_work_P"])),
        "yields": yields,  # gold added by the caller
        "jobs": jobs,
        "median_income": round(inc * 52) if inc else None,
        "median_rent": round(rent * 52 / 12) if rent else None,
        "median_mortgage": round(get("Median_mortgage_repay_monthly")) if get("Median_mortgage_repay_monthly") else None,
        "unemployment": round(unemp / lf, 4) if lf and unemp is not None else None,
    }
