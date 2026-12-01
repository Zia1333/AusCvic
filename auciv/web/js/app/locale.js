// Region wording for the DOM UI: the country's name, what its states are called, the land-cover shares' labels and
// which optional data files the region's build never writes. One profile per map region (world.json `region`,
// read with terrain.js worldRegion: "us" = usaciv's lower 48, "au" = Australia). Call setLocale(world) once at load;
// everything else reads L().
//
// Text here is wording only. Every number and vintage still comes from the data files (nation.json, states.json,
// sources.json, world.json tables), never from this module.
import { worldRegion, REGION } from "../terrain.js";

const PROFILES = {
  [REGION.US]: {
    region: REGION.US,
    country: "United States", // "Share of the United States", panel and report rows
    short: "U.S.", // comparisons: "U.S. 4.1%", "× the U.S. share"
    cmp: "US", // the compact tag on panel stat rows: "▲ US $80K"
    growthSource: "Census population estimates",
    brand: "United States", // top bar
    slug: "united-states", // share-image file names
    mapName: "the contiguous United States",
    statesLabel: "States", // search sub-label, ranking headers
    stateNoun: "state", // "Click land: open that state"
    statesNoun: "states", // "Ranks are among the 49 mapped states"
    stateCode: "FIPS", // the label in front of a state's fips in its panel
    stateKind: () => "State",
    searchPlaceholder: (hasCities) => (hasCities ? "Search cities & states" : "Search states"),
    // Optional data files (docs/DATA_CONTRACTS.md, "Optional map-layer files") the region's build does not write.
    absentData: [],
    // Cities and their wording (panels, City View, reports).
    cityKind: (c) => (c?.metro === false ? "Micropolitan area" : "Metropolitan area"),
    citiesNoun: "metro and micro areas", // "#3 of 412 metro and micro areas"
    citiesShort: "Metros", // leaderboard tab
    smallAreas: "counties", // a city's member areas (cities.json `counties`)
    adj: "U.S.", // "the U.S. share"
    cityNoun: "metro", // "the metro's GDP"
    gdpPublisher: "BEA",
    smallArea: "County",
    popSource: "Census population estimates (July 1, today's metro borders). They differ slightly from the ACS count above.",
    // Stat-row labels. scope: "city" | "state" | "nation"; o: the record (for its kind).
    homeValueLabel: () => "Median home value",
    incomeLabel: "Median household income",
    rentLabel: "Median gross rent / mo",
    rentBurdenLabel: "Rent ÷ income",
    rentBurdenTip: "Median gross rent × 12 ÷ median household income.",
  },
  [REGION.AU]: {
    region: REGION.AU,
    country: "Australia",
    short: "Australia",
    cmp: "AU",
    growthSource: "population estimates",
    brand: "Australia",
    slug: "australia",
    mapName: "mainland Australia and Tasmania",
    statesLabel: "States & territories",
    stateNoun: "state or territory",
    statesNoun: "states and territories",
    stateCode: "ABS STE", // world.json `fips` holds the ASGS 2021 STE code in AU
    // The ABS names say which are territories (Northern Territory, Australian Capital Territory).
    stateKind: (name) => (/\bTerritory$/.test(String(name || "")) ? "Territory" : "State"),
    searchPlaceholder: (hasCities) => (hasCities ? "Search cities & states" : "Search states & territories"),
    // DATA_CONTRACTS.md "Other files in AU (M0)": counties.json and every optional map-layer file are not written in
    // AU, so the app does not request them (no 404s). Drop a name here when the AU pipeline starts writing it.
    // citizens.json is written from M1 (DATA_CONTRACTS.md "AU M1"). counties (M2), districts and wonders (M3) are
    // dropped by setLocale once the data shows they exist.
    absentData: ["counties", "districts", "infrastructure", "trade", "military", "wonders", "disasters"],
    // Cities: the 8 Greater Capital City Statistical Areas and Significant Urban Areas (cities.json `kind`).
    cityKind: (c) => (c?.kind === "gccsa" ? "Greater Capital City" : c?.kind === "sua" ? "Significant Urban Area" : "City"),
    citiesNoun: "cities",
    citiesShort: "Cities",
    smallAreas: "SA2 areas", // cities.json `counties` holds ABS SA2 codes in AU
    adj: "Australian",
    cityNoun: "city",
    gdpPublisher: "ABS",
    smallArea: "SA2",
    popSource: "ABS Estimated Resident Population (30 June, on the 2021 ASGS borders). Census counts (the citizen mix, jobs and incomes) are from Census night 2021, so they differ from these.",
    // home_value: the capitals' ABS median established-house price; states' ABS mean dwelling price; other cities
    // null ("–"). Mortgage repayments are a different measure and never shown under this label.
    homeValueLabel: (scope, o) => (scope === "state" || scope === "nation" ? "Mean dwelling price"
      : o?.kind === "gccsa" ? "Median house price (established)" : "Median house price"),
    incomeLabel: "Median household income / yr",
    rentLabel: "Median rent / month",
    rentBurdenLabel: "Renters paying more than 30% of income",
    rentBurdenTip: "ABS Census 2021: renting households whose rent is more than 30% of household income.",
  },
};

let current = PROFILES[REGION.US];

// AU M3: a source's sources.json `used_for` names the file it feeds ("Districts: jobs by place of work …", "Wonders:
// World Heritage properties", DATA_CONTRACTS.md "AU M3" sources.json), so a build whose sources cite it wrote that file.
// AU M4 (DATA_CONTRACTS.md "AU M4" sources.json): "Commerce: …" sources feed infrastructure.json, and one that names
// trade.json or air/passenger routes (or freight flows) feeds trade.json; "Commerce: key freight routes, road and rail"
// is infrastructure.json, not trade.json. A source whose used_for starts with "Military:" feeds military.json (the
// gazetteer's "Commerce: … Military: …" alone does not), so an absent military.json or trade.json is never requested.
const USED_FOR = {
  districts: /^Districts\b/i, wonders: /^Wonders\b/i,
  infrastructure: /^Commerce\b/i, trade: /^Commerce\b.*(trade\.json|\b(?:air|passenger) routes?\b|\bfreight flows?\b)/i, military: /^Military\b/i,
};
const usedFor = (sources, re) => (Array.isArray(sources) ? sources : []).some((s) =>
  (Array.isArray(s?.used_for) ? s.used_for : [s?.used_for]).some((u) => re.test(String(u ?? "").trim())));

/** Pick the profile for a world.json (call once, before any panel renders). data: {sources} (sources.json or null). */
export function setLocale(world, data = {}) {
  current = PROFILES[worldRegion(world)] || PROFILES[REGION.US];
  if (current.region !== REGION.AU) return current;
  const present = new Set();
  // AU M2: counties.json (the SA2 table) is written together with world.json `counties` (the mapped SA2s), so a
  // world with SA2s has the file and the app may request it; before M2 it stays absent (no 404).
  if (Array.isArray(world?.counties) && world.counties.length > 0) present.add("counties");
  // AU M3: districts.json and wonders.json exist once sources.json credits a source for them.
  for (const [name, re] of Object.entries(USED_FOR)) if (usedFor(data?.sources, re)) present.add(name);
  if ([...present].some((n) => current.absentData.includes(n))) {
    current = { ...current, absentData: current.absentData.filter((n) => !present.has(n)) };
  }
  return current;
}

/** The active profile. */
export const L = () => current;

/** True when the region's build never writes data/<name>.json (so it must not be fetched). */
export const dataAbsent = (name) => current.absentData.includes(String(name));

// --- land-cover shares (world.json `pct`, states.json `land`) ------------------------------------------------------
// The shares' keys differ by region (AU has no `pasture`), so readers take the keys from the data and only the
// wording and chart colours from here. A key the data has but this table lacks still shows, under its own name.
const PCT_ORDER = ["forest", "crop", "pasture", "grass", "shrub", "wetland", "developed"];
const PCT_LABEL = {
  [REGION.US]: { forest: "Forest", crop: "Cropland", pasture: "Pasture & hay", grass: "Grassland", shrub: "Scrub & desert", wetland: "Wetland", developed: "Built-up" },
  // AU: DEA Land Cover groups (world.json tables.cover rules): forest = closed + open forest + woodland (27–29);
  // crop = cultivated (1–18, which includes sown pasture and plantations); grass = tussock and hummock grassland;
  // shrub = sparse woody and sparsely vegetated ground (mallee, mulga, saltbush); developed = artificial surface.
  [REGION.AU]: { forest: "Forest & woodland", crop: "Cropland", grass: "Grassland & spinifex", shrub: "Scrub & mallee", wetland: "Wetland & mangrove", developed: "Built-up" },
};
const PCT_COLOR = {
  [REGION.US]: { forest: "#3f7a3a", crop: "#d2c457", pasture: "#93b852", grass: "#b9b06a", shrub: "#c9a874", wetland: "#4f9a86", developed: "#9a8f9e" },
  // Chart colours, kept apart from each other (the map's own cover colours for crop and grass are near-identical).
  [REGION.AU]: { forest: "#4a7a3c", crop: "#e0c95a", grass: "#c08a48", shrub: "#93704f", wetland: "#4f8f7a", developed: "#9a8f9e" },
};
// The land-cover class (world.json tables.cover key) whose map colour and icon stand for each share.
const PCT_COVER = {
  [REGION.US]: { forest: "forest_mixed", crop: "cropland", pasture: "pasture", grass: "grassland", shrub: "scrub", wetland: "wetland", developed: "urban" },
  [REGION.AU]: { forest: "forest_open", crop: "cropland", grass: "grassland", shrub: "scrub", wetland: "wetland", developed: "urban" },
};

/** The share keys present in a world.json `pct` (or a states.json `land`) object, in a stable order. */
export function landKeys(pct) {
  if (!pct || typeof pct !== "object") return [];
  const have = Object.keys(pct);
  return [...PCT_ORDER.filter((k) => have.includes(k)), ...have.filter((k) => !PCT_ORDER.includes(k)).sort()];
}
export const landLabel = (k) => PCT_LABEL[current.region]?.[k] || PCT_LABEL[REGION.US][k] || k;
export const landColor = (k) => PCT_COLOR[current.region]?.[k] || "#8a8170";
export const landCover = (k) => PCT_COVER[current.region]?.[k] || null;

/** The source id the land-cover shares come from (sources.json), and the bare-ground wording for "other". */
export const landSource = () => (current.region === REGION.AU ? "dea_land_cover" : "nlcd");
export const landOtherLabel = () => (current.region === REGION.AU ? "Other (bare ground, rock, sand and dry lake beds)" : "Other (barren rock, sand, ice)");

// --- dates ------------------------------------------------------------------------------------------------------------
// AU GDP is by financial year: gdp_year is the year it ends (2026 → "2025–26", DATA_CONTRACTS.md "AU M1"). The US
// keeps calendar years.
export function gdpYearLabel(y) {
  if (!Number.isFinite(+y) || y === null || y === "") return "";
  return current.region === REGION.AU ? `${+y - 1}–${String(+y % 100).padStart(2, "0")}` : String(y);
}
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-10" → "Oct 2026" (any other text is returned as it is). */
export function monthLabel(period) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(period || ""));
  return m && +m[2] >= 1 && +m[2] <= 12 ? `${MONTHS[+m[2] - 1]} ${m[1]}` : String(period || "");
}
/** "2017-09-08" → "8 Sep 2017" (display only; any other text is returned as it is). */
export function dateLabel(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
  return m && +m[2] >= 1 && +m[2] <= 12 ? `${+m[3]} ${MONTHS[+m[2] - 1]} ${m[1]}` : String(iso || "");
}
/** A Labour Force rate's label from `unemployment_latest`: "Oct 2026 (trend)". */
export const labourForceLabel = (ul) =>
  `${monthLabel(ul?.period) || "latest"}${ul?.basis ? ` (${String(ul.basis).toLowerCase()})` : ""}`;

/** A city's official name for a header under its kind: AU "Greater Sydney · GCCSA" (the ABS name without the
 * "(Greater Capital City Statistical Area)" suffix the kind heading already says); US: cities.json `full`. */
export function cityOfficial(c) {
  const full = String(c?.full || "");
  if (current.region !== REGION.AU) return full;
  const base = full.replace(/\s*\((Greater Capital City Statistical Area|Significant Urban Area)\)\s*$/i, "").trim();
  const tag = c?.kind === "gccsa" ? "GCCSA" : c?.kind === "sua" ? "SUA" : "";
  return base ? `${base}${tag ? ` · ${tag}` : ""}` : full;
}

/** Data text shown in the AU DOM (source licences, descriptions): "U.S." becomes "US", since no "U.S." may appear in the
 * AU DOM (STYLE_AU §5.4) even inside a quoted licence such as "Public domain (U.S. Government work)". US text is
 * unchanged. Financial years get their en dash too. */
export function regionText(text) {
  const t = fyDash(text);
  return current.region === REGION.AU ? t.replace(/\bU\.S\.(?:A\.)?/g, "US") : t;
}

/** Financial years in display text take an en dash: "2025-26" → "2025–26" (only a year followed by the next year's
 * two digits, so months such as "2026-10" and dates are left alone). Data strings keep their hyphen. */
export function fyDash(text) {
  return String(text ?? "")
    .replace(/\b((?:19|20)\d\d)-(\d\d)\b/g, (m, y, n) => ((+y + 1) % 100 === +n ? `${y}–${n}` : m))
    .replace(QUARTER_RE, (m, y, q) => quarterLabel(`${y}-Q${q}`));
}

// Quarters (e.g. home_value_basis.period "2026-Q3") display in the ABS style, named after the quarter's last month:
// "Sep qtr 2026". The data keeps the machine format.
const QUARTER_END = ["Mar", "Jun", "Sep", "Dec"];
const QUARTER_RE = /\b((?:19|20)\d\d)-Q([1-4])\b/g;
/** "2026-Q3" → "Sep qtr 2026" (any other text is returned as it is). */
export function quarterLabel(period) {
  const m = /^((?:19|20)\d\d)-Q([1-4])$/.exec(String(period ?? "").trim());
  return m ? `${QUARTER_END[+m[2] - 1]} qtr ${m[1]}` : String(period ?? "");
}
