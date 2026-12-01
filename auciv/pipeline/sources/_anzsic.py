"""ANZSIC 2006 subdivisions (2-digit), shared by the Census WPP and Jobs in Australia sources and the districts builder.

Not a source itself (no Source subclass), so the registry ignores it.

Each row: (code, ABS title, division key as in cities.json `jobs`, Census 2021 WPP table W09 persons column).
The W09 "nfd" (not further defined) columns belong to their division only and map to no subdivision.
Jobs in Australia (Table 3.1) lists the same 86 subdivisions in the same ANZSIC order, as "<Division> - <Title>".
"""

from __future__ import annotations

import re

SUBDIVISIONS: list[tuple[str, str, str, str]] = [
    ("01", "Agriculture", "agriculture", "AgFF_Agriculture_P"),
    ("02", "Aquaculture", "agriculture", "AgFF_Aquaculture_P"),
    ("03", "Forestry and Logging", "agriculture", "AgFF_Forestry_logging_P"),
    ("04", "Fishing, Hunting and Trapping", "agriculture", "AgFF_Fishing_hunt_trap_P"),
    ("05", "Agriculture, Forestry and Fishing Support Services", "agriculture", "AgFF_AgFF_support_Svs_P"),
    ("06", "Coal Mining", "mining", "Min_Coal_min_P"),
    ("07", "Oil and Gas Extraction", "mining", "Min_Oil_gas_extrac_P"),
    ("08", "Metal Ore Mining", "mining", "Min_Metal_ore_min_P"),
    ("09", "Non-Metallic Mineral Mining and Quarrying", "mining", "Min_NonMet_minral_min_quar_P"),
    ("10", "Exploration and Other Mining Support Services", "mining", "Min_Expl_oth_min_supt_Svs_P"),
    ("11", "Food Product Manufacturing", "manufacturing", "Mnf_Food_pdt_mnf_P"),
    ("12", "Beverage and Tobacco Product Manufacturing", "manufacturing", "Mnf_Beverag_tobac_pdt_mnf_P"),
    ("13", "Textile, Leather, Clothing and Footwear Manufacturing", "manufacturing", "Mnf_Tex_leath_clo_footw_mnf_P"),
    ("14", "Wood Product Manufacturing", "manufacturing", "Mnf_Wood_pdt_mnf_P"),
    ("15", "Pulp, Paper and Converted Paper Product Manufacturing", "manufacturing", "Mnf_Pul_pap_cvertd_pap_mnf_P"),
    ("16", "Printing (including the Reproduction of Recorded Media)", "manufacturing", "Mnf_Print_inc_repdtn_RM_mnf_P"),
    ("17", "Petroleum and Coal Product Manufacturing", "manufacturing", "Mnf_Petroleum_coal_pdt_mnf_P"),
    ("18", "Basic Chemical and Chemical Product Manufacturing", "manufacturing", "Mnf_Bas_che_and_chem_pr_mnf_P"),
    ("19", "Polymer Product and Rubber Product Manufacturing", "manufacturing", "Mnf_Polym_pd_rubber_pd_mnf_P"),
    ("20", "Non-Metallic Mineral Product Manufacturing", "manufacturing", "Mnf_NonMet_mineral_pdt_mnf_P"),
    ("21", "Primary Metal and Metal Product Manufacturing", "manufacturing", "Mnf_Pri_met_and_met_pr_mnf_P"),
    ("22", "Fabricated Metal Product Manufacturing", "manufacturing", "Mnf_Fab_metal_pdt_mnf_P"),
    ("23", "Transport Equipment Manufacturing", "manufacturing", "Mnf_Transpt_equip_mnf_P"),
    ("24", "Machinery and Equipment Manufacturing", "manufacturing", "Mnf_Machin_and_equip_mnf_P"),
    ("25", "Furniture and Other Manufacturing", "manufacturing", "Mnf_Furnitur_and_oth_mnf_P"),
    ("26", "Electricity Supply", "utilities", "EGWWS_ElecSup_P"),
    ("27", "Gas Supply", "utilities", "EGWWS_GasSup_P"),
    ("28", "Water Supply, Sewerage and Drainage Services", "utilities", "EGWWS_WatSup_SDS_P"),
    ("29", "Waste Collection, Treatment and Disposal Services", "utilities", "EGWWS_WasteCTDS_P"),
    ("30", "Building Construction", "construction", "Const_Blding_Const_P"),
    ("31", "Heavy and Civil Engineering Construction", "construction", "Const_HeavyCivl_eng_Const_P"),
    ("32", "Construction Services", "construction", "Const_Const_Svs_P"),
    ("33", "Basic Material Wholesaling", "wholesale", "WST_Basic_matl_W_P"),
    ("34", "Machinery and Equipment Wholesaling", "wholesale", "WST_Machin_and_equip_W_P"),
    ("35", "Motor Vehicle and Motor Vehicle Parts Wholesaling", "wholesale", "WST_MotV_and_motV_partsW_P"),
    ("36", "Grocery, Liquor and Tobacco Product Wholesaling", "wholesale", "WST_GrocLiq_and_tob_pdtW_P"),
    ("37", "Other Goods Wholesaling", "wholesale", "WST_Oth_gds_W_P"),
    ("38", "Commission-Based Wholesaling", "wholesale", "WST_Comm_based_W_P"),
    ("39", "Motor Vehicle and Motor Vehicle Parts Retailing", "retail", "RetT_MotV_and_motV_partsR_P"),
    ("40", "Fuel Retailing", "retail", "RetT_Fuel_ret_P"),
    ("41", "Food Retailing", "retail", "RetT_Food_ret_P"),
    ("42", "Other Store-Based Retailing", "retail", "RetT_Oth_store_based_ret_P"),
    ("43", "Non-Store Retailing and Retail Commission-Based Buying and/or Selling", "retail",
     "RetT_NonSR_and_RCB_buy_sell_P"),
    ("44", "Accommodation", "accommodation", "AcFd_Accomm_P"),
    ("45", "Food and Beverage Services", "accommodation", "AcFd_FoodBev_Svs_P"),
    ("46", "Road Transport", "transportation", "TPW_RoadTspt_P"),
    ("47", "Rail Transport", "transportation", "TPW_RailTspt_P"),
    ("48", "Water Transport", "transportation", "TPW_WaterTspt_P"),
    ("49", "Air and Space Transport", "transportation", "TPW_Air_space_tspt_P"),
    ("50", "Other Transport", "transportation", "TPW_Oth_tspt_P"),
    ("51", "Postal and Courier Pick-up and Delivery Services", "transportation", "TPW_PstCour_PU_D_Svc_P"),
    ("52", "Transport Support Services", "transportation", "TPW_Tspt_supt_Svs_P"),
    ("53", "Warehousing and Storage Services", "transportation", "TPW_Wh_storage_Svs_P"),
    ("54", "Publishing (except Internet and Music Publishing)", "information", "IMT_PubExc_InetMusP_P"),
    ("55", "Motion Picture and Sound Recording Activities", "information", "IMT_MotionP_SR_Act_P"),
    ("56", "Broadcasting (except Internet)", "information", "IMT_Brdcast_ex_Inet_P"),
    ("57", "Internet Publishing and Broadcasting", "information", "IMT_InetPub_brdcast_P"),
    ("58", "Telecommunications Services", "information", "IMT_Tel_Svs_P"),
    ("59", "Internet Service Providers, Web Search Portals and Data Processing Services", "information",
     "IMT_ISP_WSP_DP_svce_P"),
    ("60", "Library and Other Information Services", "information", "IMT_Lib_and_oth_IS_P"),
    ("62", "Finance", "finance", "FinIns_Finance_P"),
    ("63", "Insurance and Superannuation Funds", "finance", "FinIns_Ins_and_super_funds_P"),
    ("64", "Auxiliary Finance and Insurance Services", "finance", "FinIns_Aux_FinIns_Svs_P"),
    ("66", "Rental and Hiring Services (except Real Estate)", "real_estate", "RHRE_RHSvc_ex_RealE_P"),
    ("67", "Property Operators and Real Estate Services", "real_estate", "RHRE_POps_and_RE_svs_P"),
    ("69", "Professional, Scientific and Technical Services (except Computer System Design and Related Services)",
     "professional", "ProSTS_ProSTS_ex_CSD_RS_P"),
    ("70", "Computer System Design and Related Services", "professional", "ProSTS_CSD_RS_P"),
    ("72", "Administrative Services", "admin", "AdSup_Admin_Svs_P"),
    ("73", "Building Cleaning, Pest Control and Other Support Services", "admin", "AdSup_BldCln_PC_oth_Svc_P"),
    ("75", "Public Administration", "public_admin", "PubAS_PubAdm_P"),
    ("76", "Defence", "public_admin", "PubAS_Defen_P"),
    ("77", "Public Order, Safety and Regulatory Services", "public_admin", "PubAS_PO_S_and_R_Svs_P"),
    ("80", "Preschool and School Education", "education", "EdTrn_PreSch_and_Sch_ed_P"),
    ("81", "Tertiary Education", "education", "EdTrn_Tertiary_ed_P"),
    ("82", "Adult, Community and Other Education", "education", "EdTrn_AdultCom_andOthEd_P"),
    ("84", "Hospitals", "health", "HC_SA_Hospitals_P"),
    ("85", "Medical and Other Health Care Services", "health", "HC_SA_Med_oth_HCS_P"),
    ("86", "Residential Care Services", "health", "HC_SA_Resident_CS_P"),
    ("87", "Social Assistance Services", "health", "HC_SA_Soc_assis_Svs_P"),
    ("89", "Heritage Activities", "arts", "ArtsR_Heritage_ac_P"),
    ("90", "Creative and Performing Arts Activities", "arts", "ArtsR_Creative_PAA_P"),
    ("91", "Sports and Recreation Activities", "arts", "ArtsR_Sports_rec_ac_P"),
    ("92", "Gambling Activities", "arts", "ArtsR_Gambling_ac_P"),
    ("94", "Repair and Maintenance", "other", "OthSvs_Repair_maintenanc_P"),
    ("95", "Personal and Other Services", "other", "OthSvs_Personal_OthSvs_P"),
    ("96", "Private Households Employing Staff and Undifferentiated Goods- and Service-Producing Activities of "
     "Households for Own Use", "other", "OthSvs_PriHES_UG_SPA_HOU_P"),
]
CODES = [s[0] for s in SUBDIVISIONS]
TITLE = {s[0]: s[1] for s in SUBDIVISIONS}
DIVISION = {s[0]: s[2] for s in SUBDIVISIONS}
W09_COLUMN = {s[0]: s[3] for s in SUBDIVISIONS}
assert len(SUBDIVISIONS) == 86 and len(set(CODES)) == 86

_WORD = re.compile(r"[a-z]+")
_STOP = {"and", "the", "except", "other", "including", "of", "for", "services", "service", "products", "product"}


def words(text: str) -> set[str]:
    return {w for w in _WORD.findall(text.lower()) if w not in _STOP and len(w) > 2}


def same_subdivision(code: str, label: str) -> bool:
    """True when a published label ('Mining - Coal Mining', 'Agriculture - Agriculture, Forestry and Fishing Su…')
    names subdivision `code`: the part after ' - ' shares a word with the ABS title."""
    part = label.split(" - ", 1)[-1]
    return bool(words(part) & words(TITLE[code]))
