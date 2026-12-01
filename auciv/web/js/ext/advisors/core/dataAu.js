// The advisors' data model for the Australian build (world.json region "au"). Same shape as core/data.js
// (levels "states", "metros" = cities, "counties" = SA2 areas; rows {key, name, sub, level, ref, v}; fields), read
// from the AU contract (docs/DATA_CONTRACTS.md "AU M1–M3"):
//
//   * states and cities: their own published values (ERP, Census 2021, State Accounts, Labour Force, dwelling prices,
//     RAID); city GDP is the ABS-based estimate (≈, `estimates`).
//   * cities: Census 2021 shares from citizens.json (median age, born overseas, degrees, public transport): exact.
//   * SA2 roll-ups from counties.json: density (Σ ERP ÷ Σ area), IRSD (population-weighted mean of SA2 scores, ≈).
//   * hex roll-ups from lenses.json (≈): every other lens measure (veterans, homeowners, long-term conditions, faith,
//     disasters …) is the residents-weighted mean of the hex values over the state's hexes or the city's footprint.
//     The hexes themselves are already SA2 values spread by people (lenses.json `method`), so this is an
//     approximation of the area's own figure, never a published one; each such field is marked ≈.
//
// Every row keeps `est`: the set of its field keys whose value is an estimate (the UI prefixes ≈).
import { fin, ratio } from "./util.js";
import { frameBox } from "./frame.js";
import { hexAverage, hexCategoryResidents, cityCells as cityCellsOf, HEX_AVG_LABEL } from "./hexavg.js";
import { landKeys, landLabel, landSource, L, gdpYearLabel, monthLabel } from "../../../app/locale.js";

// Hex lenses rolled up to states and cities (residents-weighted means of the hex values). key → lens id.
const HEX = {
  median_age: "age", foreign_born: "foreign_born", veterans: "veterans", bachelors: "bachelors", rent_wk: "rent",
  transit: "commute", homeownership: "homeownership", health: "health", faith: "faith", disasters: "disasters",
};
// Of those, the ones a city takes exactly from citizens.json (Census 2021 for the city's own SA2s).
const CZ_EXACT = {
  median_age: (c) => c?.age?.median,
  foreign_born: (c) => c?.nativity?.foreign_born ?? c?.nativity?.shares?.foreign_born,
  bachelors: (c) => c?.education?.bachelors_plus,
  transit: (c) => c?.commute?.shares?.transit,
};

// AU M4: the official Census 2021 values for each city, state and Australia (the `census` block). Preferred over the
// ≈ hex average, which stays only as a fallback where the block or its value is missing.
export const CENSUS_KEYS = ["median_age", "veterans", "bachelors", "faith", "health", "transit"];
const censusOf = (o) => Object.fromEntries(CENSUS_KEYS.map((k) => [k, o?.census?.[k]]).filter(([, v]) => Number.isFinite(v)));
const CENSUS_DESC = {
  median_age: "Median age of persons (G02).",
  veterans: "People 15+ who previously served in the ADF (not currently serving) ÷ people 15+ whose service was stated (G22).",
  bachelors: "People 25+ with a bachelor degree or higher ÷ people 25+ whose level was stated.",
  faith: "People with a religious affiliation per 100 who answered the optional question (G14).",
  health: "Share with one or more long-term health conditions, age-standardised to the 2021 Australian population (G20).",
  transit: "Share of people who travelled to work by train, bus, ferry or tram (G62); Census day 10 Aug 2021, Sydney and Melbourne in lockdown.",
};

export function buildDataAU(app) {
  const { cities = [], states = [], nation = {}, counties, resources, sources = [] } = app.data;
  const citizens = app.data.citizens || null;
  const w = app.w;
  const LAND_KEYS = landKeys(w?.raw?.pct || (Array.isArray(states) ? states.find((s) => s?.land)?.land : null));
  const grid = w.grid;
  const owner = w.raw.owner;
  const countyOf = w.raw.county || [];
  const n = grid.size;
  const residents = app.data.lenses?.residents?.values || [];
  const lens = (id) => app.lensById?.get(id) || null;
  const nat = nation.nation || {};
  const srcTitle = new Map(sources.map((s) => [s.id, s]));
  const census = nation.census_year || 2021;
  const vintage = nation.vintage || "Census 2021";
  const gdpFy = gdpYearLabel(nat.gdp_year);
  const yrs = (nat.growth_years || []).join("–");

  // --- cell indexes ---------------------------------------------------------------------------------------------
  const stateCells = new Map();
  const countyCells = new Map();
  for (let i = 0; i < n; i++) {
    const o = owner[i];
    if (!(o >= 0)) continue;
    if (!stateCells.has(o)) stateCells.set(o, []);
    stateCells.get(o).push(i);
    const c = countyOf[i];
    if (c >= 0) {
      if (!countyCells.has(c)) countyCells.set(c, []);
      countyCells.get(c).push(i);
    }
  }
  // cell → city: footprints (one city per cell by the 4-of-7 rule), then every city's own cell.
  const cellMetro = new Map();
  for (let k = cities.length - 1; k >= 0; k--) for (const cell of cities[k].footprint || []) cellMetro.set(cell, cities[k]);
  for (const c of cities) if (c.cell != null) cellMetro.set(c.cell, c);
  const cityCells = cityCellsOf;

  // --- hex roll-ups -----------------------------------------------------------------------------------------------
  function rollHex(cells) {
    const out = {};
    for (const [key, id] of Object.entries(HEX)) out[key] = lens(id) ? hexAverage(app, cells, id) : null;
    // Largest religion: the category whose hexes hold the most residents.
    const ft = lens("faith_tradition");
    const { top } = ft?.categories ? hexCategoryResidents(app, cells, ft) : { top: null };
    out.faith_tradition = top != null ? ft.categories[top]?.name ?? null : null;
    return out;
  }

  // --- SA2 roll-ups (counties.json) ------------------------------------------------------------------------------
  const sa2 = { states: new Map(), metros: new Map() };
  const cRows = [];
  let col = {};
  if (counties) {
    col = Object.fromEntries(counties.columns.map((k, j) => [k, j]));
    counties.rows.forEach((r, i) => cRows.push({ r, i }));
    const add = (map, key, r) => {
      if (key == null) return;
      let a = map.get(key);
      if (!a) map.set(key, (a = { n: 0, pop: 0, land: 0, irsd: 0, irsdW: 0 }));
      const pop = r[col.population];
      a.n++;
      if (fin(pop)) a.pop += pop;
      if (fin(r[col.land_km2])) a.land += r[col.land_km2];
      const s = r[col.irsd];
      if (fin(s) && fin(pop) && pop > 0) { a.irsd += s * pop; a.irsdW += pop; }
    };
    for (const { r } of cRows) {
      add(sa2.states, r[col.state], r);
      add(sa2.metros, r[col.cbsa], r);
    }
  }
  const sa2Of = (map, key) => {
    const a = map.get(key);
    if (!a) return { density: null, land_km2: null, irsd: null, n_sa2: null };
    return { density: a.land > 0 ? a.pop / a.land : null, land_km2: a.land || null, irsd: a.irsdW ? a.irsd / a.irsdW : null, n_sa2: a.n };
  };

  // --- values shared by states and cities -------------------------------------------------------------------------
  const yieldKeys = (nation.yields || []).filter((y) => y.unit !== "usd" && y.unit !== "aud").map((y) => y.key);
  const econValues = (o) => ({
    population: o.population ?? null,
    growth: o.growth ?? null,
    gdp: o.gdp ?? null,
    gdp_pc: ratio(o.gdp, o.population),
    median_income: o.median_income ?? null,
    median_rent: o.median_rent ?? null,
    median_mortgage: o.median_mortgage ?? null,
    home_value: o.home_value ?? null,
    // Only a median price over a median income (the capitals); a mean dwelling price is not divided (AU M4).
    price_income: o.home_value_basis?.stat === "median" ? ratio(o.home_value, o.median_income) : null,
    rent_burden: o.rent_burden ?? null,
    unemployment: o.unemployment ?? null,
    employed: o.employed ?? null,
    science_share: ratio(o.yields?.science, o.employed),
    ...Object.fromEntries(yieldKeys.map((k) => [`y_${k}`, o.yields?.[k] ?? null])),
  });
  const estOf = (o, extra = []) => {
    const e = new Set(extra);
    const list = Array.isArray(o.estimates) ? o.estimates : [];
    if (list.includes("gdp")) for (const k of ["gdp", "gdp_pc"]) e.add(k);
    if (list.includes("gdp_outside_cities")) e.add("gdp_outside");
    return e;
  };

  // --- resources by place (MW only: capacities add, resource classes never do) ------------------------------------
  const items = resources?.items || [];
  const typeById = new Map((resources?.types || []).map((t) => [t.id, t]));
  const mwByMetro = new Map();
  items.forEach((it) => {
    if (typeById.get(it.type)?.unit !== "MW" || !fin(it.value) || !it.cbsa) return;
    mwByMetro.set(it.cbsa, (mwByMetro.get(it.cbsa) || 0) + it.value);
  });
  // Site counts per place (AU M4 Explorer: resources counted per city `cbsa` and state): power and storage sites,
  // LNG plants and mines, counted (mine sizes are never added).
  const sitesByState = new Map(), sitesByMetro = new Map();
  const bump = (map, key, kind) => {
    if (!key) return;
    let a = map.get(key);
    if (!a) map.set(key, (a = { power: 0, mines: 0 }));
    a[kind]++;
  };
  items.forEach((it) => {
    const t = typeById.get(it.type);
    if (!t) return;
    const kind = t.category === "mineral" ? "mines" : "power";
    bump(sitesByState, it.state, kind);
    bump(sitesByMetro, it.cbsa, kind);
  });
  const siteCounts = (a) => (items.length ? { sites_power: a?.power ?? 0, sites_mines: a?.mines ?? 0 } : {});
  const siteFields = (scope) => items.length ? [
    F("sites_power", "Energy sites", "int", { unit: "mapped sites", source: "ga_major_power_stations", group: "Energy", description: `Mapped power stations, wind and solar farms, batteries and LNG plants in the ${scope} (each type above its threshold; resources.json).` }),
    F("sites_mines", "Mines", "int", { unit: "mapped operating mines", source: "ga_operating_mines_2025", group: "Energy", description: `Mapped operating mines in the ${scope} (resources.json). Counted only: their sizes are resource classes and are never added.` }),
  ] : [];

  // --- fields ---------------------------------------------------------------------------------------------------
  const F = (key, label, format, o = {}) => ({
    key, label: label + (o.approx ? " ≈" : ""), format, unit: o.unit || null, higher_is: o.higher_is || "neutral",
    source: o.source || "", description: o.description || "", lens: o.lens || null, group: o.group || "Economy",
    derived: !!o.derived, approx: !!o.approx,
  });
  const hexNote = (lensId, scope) => {
    const l = lens(lensId);
    return `${HEX_AVG_LABEL}: ${scope.toLowerCase()}'s hexes averaged, each weighted by its estimated residents (lenses.json); not an ABS figure for the area.${l?.note ? ` ${l.note}` : ""} Measure: ${l?.description ? l.description.replace(/\s*Colours span.*$/, "") : l?.name || ""}`;
  };
  const lensField = (key, scope, approx = true, extra = {}, rows = null) => {
    const id = HEX[key], l = lens(id);
    if (!l) return null;
    // Official where every row of the level has its Census value (the hex average only fills gaps, marked per row).
    if (rows && CENSUS_KEYS.includes(key) && rows.every((r) => !r.est.has(key))) {
      approx = false;
      extra = { ...extra, source: "abs_census_gcp_2021", description: `Census ${census}, the ABS figure for the ${scope.replace(/^The /, "").toLowerCase()}: ${CENSUS_DESC[key]}` };
    }
    const label = { median_age: "Median age", foreign_born: "Born overseas", veterans: "Veterans", bachelors: "Degrees", rent_wk: "Rent / week", transit: "Public transport", homeownership: "Homeowners", health: "Long-term conditions", faith: "Religious affiliation", disasters: "Disasters since 2017" }[key] || l.name;
    return F(key, label, l.format === "years" ? "years" : l.format === "usd" ? "usd" : l.format === "int" ? "float" : l.format, {
      unit: l.unit, higher_is: l.higher_is, source: l.source, lens: id, group: groupOf(key), approx,
      description: approx ? hexNote(id, scope) : extra.description || l.description, ...extra,
    });
  };
  const econFields = (scope) => {
    const city = scope === "city";
    return [
      F("population", "Population", "int", { unit: "people", source: "abs_erp_regional", group: "People", lens: "density", description: `Estimated Resident Population at 30 June ${nation.year || ""} (ABS).` }),
      F("growth", "Growth", "signed", { unit: "population change", source: "abs_erp_regional", group: "People", description: `ERP change ${yrs}, on the 2021 ASGS borders both years (ABS).` }),
      F("gdp", city ? "GDP" : "GSP", "money", { unit: `A$ per year, ${gdpFy}`, source: "abs_state_accounts", approx: city, description: city ? `≈ An estimate: the ABS publishes no GDP for cities. ${goldMethod()}` : `Gross state product ${gdpFy}, current prices, as published (ABS State Accounts).` }),
      F("gdp_pc", city ? "GDP per person" : "GSP per person", "usd", { unit: "A$ per resident", higher_is: "good", source: "abs_state_accounts", approx: city, description: `${city ? "≈ GDP" : "GSP"} ${gdpFy} ÷ ERP ${nation.year || ""}: a financial year's output over a mid-year population.` }),
      F("median_income", "Income", "usd", { unit: "A$ per year, median household", higher_is: "good", source: "abs_census_gcp_2021", group: "Prosperity", lens: "income", description: `Median total household income, Census ${census} (weekly × 52).` }),
      F("median_rent", "Rent / month", "usd", { unit: "A$ per month, median", source: "abs_census_gcp_2021", group: "Prosperity", description: `Median weekly rent × 52 ÷ 12, Census ${census}.` }),
      F("median_mortgage", "Mortgage / month", "usd", { unit: "A$ per month, median repayment", source: "abs_census_gcp_2021", group: "Prosperity", description: `Median monthly mortgage repayment, Census ${census}. A housing cost, not a home value.` }),
      F("home_value", city ? "House price" : "Dwelling price", "usd", { unit: city ? "A$, median established house (capitals only)" : "A$, mean residential dwelling", source: "abs_dwelling_prices", group: "Prosperity", description: city ? "ABS Total Value of Dwellings: median price of established house transfers, capital cities only. Other cities have no official figure (–)." : "ABS Total Value of Dwellings: mean price of residential dwellings." }),
      city && F("price_income", "House price ÷ income", "ratio", { unit: "years of median household income", higher_is: "bad", group: "Prosperity", derived: true, description: `Median house price ÷ median household income (Census ${census}): roughly how many years of income it costs. The two figures are years apart.` }),
      F("rent_burden", "Rent > 30% of income", "pct", { unit: "share of renting households", higher_is: "bad", source: "rdh_rent_affordability", group: "Prosperity", description: L().rentBurdenTip }),
      F("unemployment", "Unemployment", "pct", { unit: "unemployed ÷ labour force", higher_is: "bad", source: "abs_census_gcp_2021", group: "Prosperity", description: `Census ${census}: unemployed ÷ labour force, where people live. Comparable across cities and states.` }),
      F("employed", "Employed", "int", { unit: "employed residents", source: "abs_census_gcp_2021", description: `Employed residents 15+, where they live (Census ${census}).` }),
      F("science_share", "Science workers", "pct", { unit: "share of employed residents", source: "abs_census_gcp_2021", group: "Knowledge", description: (nation.yields || []).find((y) => y.key === "science")?.description || "" }),
      ...(nation.yields || []).filter((y) => yieldKeys.includes(y.key)).map((y) => F(`y_${y.key}`, `${y.label} workers`, "int", { unit: "workers", source: "abs_census_gcp_2021", group: "Yields", description: y.description })),
    ];
  };
  const sa2Fields = (scope) => counties ? [
    F("density", "Density", "float", { unit: "people / km²", source: "abs_erp_regional", group: "People", lens: "density", derived: true, description: `ERP ÷ area (including inland water), summed over the ${scope}'s SA2s.` }),
    F("irsd", "SEIFA IRSD", "index", { unit: "IRSD score (higher = less disadvantaged)", higher_is: "good", source: "abs_seifa_2021_sa2", group: "Prosperity", lens: "irsd", approx: true, derived: true, description: `≈ The mean of the ${scope}'s SA2 IRSD scores, each weighted by its people. An area index (Australia = 1,000), not a poverty rate; the ABS publishes no ${scope} score.` }),
    F("n_sa2", "SA2 areas", "int", { unit: "SA2s", source: "abs_m1_city_set", group: "Land", derived: true, description: `ASGS 2021 SA2s in the ${scope}.` }),
    F("land_km2", "Area", "km2", { unit: "km²", source: "abs_sa2_2021", group: "Land", derived: true, description: `ABS area of the ${scope}'s SA2s, including inland water.` }),
  ] : [];
  const faithField = (scope) => lens("faith_tradition") ? F("faith_tradition", "Largest religion", "text", { source: "abs_census_gcp_2021", group: "Faith", approx: true, description: `≈ The religious group that is largest in the hexes holding most of the ${scope}'s residents (lenses.json, Census ${census}). A plurality of those stating a religion.` }) : null;

  // --- states ---------------------------------------------------------------------------------------------------
  const stateRows = (Array.isArray(states) ? states : []).map((s, idx) => {
    const hex = rollHex(stateCells.get(idx) || []);
    const v = {
      name: s.name, abbr: s.abbr, ...econValues(s), ...sa2Of(sa2.states, s.abbr), ...hex, ...censusOf(s),
      unemp_latest: s.unemployment_latest?.rate ?? null,
      gdp_outside: ratio(s.gdp_outside_cities, s.gdp),
      ...Object.fromEntries(LAND_KEYS.map((k) => [`land_${k}`, s.land?.[k] ?? null])),
      energy_mw: s.energy ? s.energy.total : null, ...siteCounts(sitesByState.get(s.abbr)),
    };
    return { key: s.abbr, name: s.name, sub: s.abbr, level: "states", ref: idx, v, est: estOf(s, [...Object.keys(HEX).filter((k) => !(k in censusOf(s))), "faith_tradition", "irsd"]) };
  });
  const landSrc = landSource();
  const landSrcName = srcTitle.get(landSrc)?.title || "land cover";
  const landFields = LAND_KEYS.map((k) => F(`land_${k}`, landLabel(k), "pct", { unit: "share of land", source: landSrc, group: "Land", description: `Share of the land in ${landLabel(k).toLowerCase()} (${landSrcName}, mean over the area's hexes).`, lens: k === "forest" ? "forest" : k === "developed" ? "developed" : k === "crop" ? "farmland" : null }));
  const energyField = F("energy_mw", "Mapped power", "mw", { unit: "MW of mapped sites", source: "ga_major_power_stations", group: "Energy", description: "Capacity of the power stations mapped as resources (each type above its size threshold): not the total generating capacity. Mines are never added in (their sizes are resource classes)." });
  const lf = nat.unemployment_latest;
  const stateFields = [
    F("name", "State / territory", "text", { group: "Name" }),
    ...econFields("state"),
    F("unemp_latest", "Unemployment (latest)", "pct", { unit: "unemployed ÷ labour force, trend", higher_is: "bad", source: "abs_labour_force", group: "Prosperity", description: `ABS Labour Force, trend series, ${monthLabel(states.find((s) => s.unemployment_latest)?.unemployment_latest?.period) || "latest month"}. Not comparable with the Census rate of the cities.` }),
    F("gdp_outside", "GSP outside cities", "pct", { unit: "share of GSP", source: "abs_state_accounts", group: "Economy", approx: true, description: "≈ The share of the state's GSP not apportioned to any of its cities (rural areas, mines, towns under 30,000)." }),
    ...sa2Fields("state"),
    ...Object.keys(HEX).filter((k) => k !== "rent_wk").map((k) => lensField(k, "The state or territory", true, {}, stateRows)).filter(Boolean),
    faithField("state"),
    ...landFields, energyField, ...siteFields("state or territory"),
  ].filter(Boolean);
  const states_ = makeLevel({
    id: "states", label: L().statesLabel, noun: L().stateNoun,
    rows: stateRows, fields: stateFields,
    highlight: (rows) => ({ states: new Set(rows.map((r) => r.ref)) }),
    rowAtCell: (cell) => (owner[cell] >= 0 ? stateRows[owner[cell]] || null : null),
    focus: (row) => app.selectState(row.ref, { fly: true }),
    cellsOf: (row) => stateCells.get(row.ref) || [],
  });

  // --- cities ---------------------------------------------------------------------------------------------------
  const czCity = citizens?.cities || {};
  const metroRows = cities.map((c) => {
    const hex = rollHex(cityCells(c));
    const cz = czCity[c.id];
    const exact = {};
    for (const [k, f] of Object.entries(CZ_EXACT)) { const v = f(cz); if (fin(v)) exact[k] = v; }
    Object.assign(exact, censusOf(c));
    const est = estOf(c, [...Object.keys(HEX).filter((k) => !(k in exact)), "faith_tradition", "irsd"]);
    return {
      key: c.id, name: c.name, sub: (c.states || []).join("–"), level: "metros", ref: c,
      v: {
        name: c.name, states: (c.states || []).join("–"), kind: c.kind === "gccsa" ? "Capital city" : "Urban area",
        ...econValues(c), ...sa2Of(sa2.metros, c.id), ...hex, ...exact, energy_mw: mwByMetro.get(c.id) ?? 0, ...siteCounts(sitesByMetro.get(c.id)),
      },
      est,
    };
  });
  const metroByCity = new Map(metroRows.map((r) => [r.ref, r]));
  const czLabel = { median_age: "Median age", foreign_born: "Born overseas", bachelors: "Degrees", transit: "Public transport" };
  const czDesc = {
    median_age: `Median age of the city's residents, Census ${census} (citizens.json).`,
    foreign_born: `Residents born overseas ÷ residents whose birthplace was stated, Census ${census}.`,
    bachelors: `People 25+ with a bachelor degree or higher ÷ people 25+ whose level was stated, Census ${census}.`,
    transit: `Workers who travelled by train, bus, ferry or tram, Census day ${census}. Sydney and Melbourne were in lockdown that day.`,
  };
  const cityLensFields = Object.keys(HEX).map((k) => {
    if (CENSUS_KEYS.includes(k) && metroRows.every((r) => !r.est.has(k))) return lensField(k, "The city", true, {}, metroRows);
    if (citizens && CZ_EXACT[k]) {
      const l = lens(HEX[k]);
      return F(k, czLabel[k], k === "median_age" ? "years" : "pct", { unit: l?.unit, higher_is: l?.higher_is, source: "abs_census_gcp_2021", lens: HEX[k], group: groupOf(k), description: czDesc[k] });
    }
    if (k === "rent_wk") return null; // cities have their own median rent
    return lensField(k, "The city");
  }).filter(Boolean);
  const metros = makeLevel({
    id: "metros", label: L().citiesShort, noun: "city",
    rows: metroRows,
    fields: [
      F("name", "City", "text", { group: "Name" }), F("states", "State", "text", { group: "Name" }),
      F("kind", "Type", "text", { group: "Name", description: "Capital city (Greater Capital City Statistical Area) or urban area (Significant Urban Area of 30,000+ people), ASGS 2021." }),
      ...econFields("city"), ...sa2Fields("city"), ...cityLensFields, faithField("city"), energyField, ...siteFields("city"),
    ].filter(Boolean),
    highlight: (rows, o = {}) => {
      const cells = new Set();
      for (const r of rows) for (const c of cityCells(r.ref)) cells.add(c);
      return { cells, cities: rows.length <= (o.ringMax ?? 30) ? new Set(rows.map((r) => r.key)) : undefined };
    },
    rowAtCell: (cell) => { const c = cellMetro.get(cell); return c ? metroByCity.get(c) : null; },
    focus: (row) => app.selectCity(row.ref, { fly: true }),
    cellsOf: (row) => cityCells(row.ref),
  });

  // --- SA2 areas --------------------------------------------------------------------------------------------------
  let counties_ = null;
  if (counties) {
    const cityName = new Map(cities.map((c) => [c.id, c.name]));
    const countyRows = cRows.map(({ r, i }) => {
      const v = {};
      counties.columns.forEach((k, j) => (v[k] = r[j]));
      v.city = v.cbsa ? cityName.get(v.cbsa) || null : null;
      return { key: v.geoid, name: v.name, full: v.name, sub: v.state, level: "counties", ref: i, v, est: new Set() };
    });
    const worldIdx = new Map((w.raw.counties || []).map((c, k) => [c.geoid, k]));
    for (const row of countyRows) row.ref = worldIdx.get(row.key) ?? row.ref;
    const rowByWorld = new Map(countyRows.map((r) => [r.ref, r]));
    // Most SA2s are far smaller than a hex and are no hex's main SA2: their `cell` (the representative point) stands in.
    const cellsOfRow = (r) => countyCells.get(r.ref) || (Number.isInteger(r.v.cell) ? [r.v.cell] : []);
    const skip = new Set(["geoid", "cbsa", "cell"]);
    const fields = counties.fields.filter((f) => !skip.has(f.key)).map((f) => F(f.key, f.key === "name" ? "SA2" : f.label, f.format, {
      unit: f.unit, higher_is: f.higher_is, source: f.source, description: f.description, group: groupOf(f.key),
      lens: f.key === "income" ? "income" : f.key === "irsd" ? "irsd" : f.key === "density" ? "density" : null,
    }));
    fields.splice(2, 0, F("city", "City", "text", { group: "Name", description: "The city (GCCSA or SUA) the SA2 belongs to, if any." }));
    counties_ = makeLevel({
      id: "counties", label: "Small areas (SA2)", noun: "SA2",
      rows: countyRows, fields,
      highlight: (rows) => {
        const cells = new Set();
        for (const r of rows) for (const c of cellsOfRow(r)) cells.add(c);
        return { cells };
      },
      rowAtCell: (cell) => (countyOf[cell] >= 0 ? rowByWorld.get(countyOf[cell]) || null : null),
      focus: (row) => {
        const cells = cellsOfRow(row);
        if (!cells.length) return app.selectState(row.v.state, { fly: true });
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const c of cells) {
          const x = grid.cx(c), y = grid.cy(c);
          x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        }
        const R = grid.R * 6;
        frameBox(app, { x0: x0 - R, y0: y0 - R, x1: x1 + R, y1: y1 + R }, { pad: 24, maxScale: 2.4 });
      },
      cellsOf: (row) => cellsOfRow(row),
    });
  }

  function goldMethod() {
    const d = (nation.yields || []).find((y) => y.key === "gold")?.description || "";
    const i = d.indexOf("Cities:");
    return i >= 0 ? d.slice(i + 7).trim() : "";
  }

  return {
    app, nation, nat, vintage, countyVintage: counties?.vintage || vintage, countiesOffMap: 0, landKeys: LAND_KEYS,
    levels: { states: states_, metros, counties: counties_ },
    stateCells, countyCells, cellMetro, metroByCity, cityCells,
    items, typeById, residents,
    au: true, gdpFy, growthYears: yrs, census, goldMethod,
    source: (id) => srcTitle.get(id) || null,
  };
}

/** "≈ " when a row's value for `key` is an estimate (row.est), else "". */
export const approxOf = (row, key) => (row?.est?.has(key) ? "≈ " : "");

function groupOf(k) {
  if (["population", "density", "median_age", "foreign_born", "growth", "veterans"].includes(k)) return "People";
  if (["income", "irsd", "irsd_decile", "rent_wk", "homeownership"].includes(k)) return "Prosperity";
  if (["bachelors"].includes(k)) return "Knowledge";
  if (["transit"].includes(k)) return "Daily life";
  if (["land_km2"].includes(k)) return "Land";
  if (["name", "state", "city"].includes(k)) return "Name";
  if (["faith", "faith_tradition"].includes(k)) return "Faith";
  if (["health"].includes(k)) return "Wellbeing";
  if (["disasters"].includes(k)) return "Hazards";
  return "Other";
}

function makeLevel(def) {
  const fieldByKey = new Map(def.fields.map((f) => [f.key, f]));
  const byKey = new Map(def.rows.map((r) => [r.key, r]));
  return {
    ...def,
    byKey,
    field: (k) => fieldByKey.get(k) || null,
    value: (row, k) => row.v[k] ?? null,
    numericFields: () => def.fields.filter((f) => f.format !== "text"),
    addFields(list) {
      for (const f of list) {
        if (fieldByKey.has(f.key)) continue;
        def.fields.push(f);
        fieldByKey.set(f.key, f);
      }
    },
  };
}

// --- districts.json columns for the Explorer (AU: ANZSIC by place of work) ----------------------------------------
export function extendDistrictsAU(data, d) {
  const { metros } = data.levels;
  const cat = new Map((d.catalog || []).map((c) => [c.id, c]));
  const vint = d.vintage || "Census 2021, place of work";
  const F4 = (key, label, format, o = {}) => ({ key, label, format, unit: o.unit || null, higher_is: "neutral", source: o.source || "abs_census_wpp_2021", description: o.description || "", lens: null, group: "Districts", derived: false, approx: !!o.approx });
  metros.addFields([
    F4("city_type", "City type", "text", { description: `The city's badge, named after its strongest district (${vint}). Blank: no district passes (a diversified economy).` }),
    F4("districts", "Districts", "text", { description: `Districts the city qualifies for, strongest first. ${d.rule?.text || ""}` }),
    F4("pow_jobs", "Jobs located in the city", "int", { unit: "jobs, where the work is done", description: `Census ${data.census} employed persons by place of work, summed over the city's SA2s (${vint}).` }),
    ...(d.pay ? [F4("median_pay", "Pay per job ≈", "usd", { unit: "A$ per job per year", source: d.pay.source || "abs_jobs_in_australia", approx: true, description: d.pay.city?.text || d.pay.text || "" })] : []),
    F4("top_industry", "Most specialised industry", "text", { description: "The ANZSIC subdivision with the highest location quotient among those with at least 500 jobs located in the city." }),
    F4("top_lq", "Its location quotient", "lq", { unit: "× the Australian share of jobs", description: "Its share of the jobs located in the city ÷ its share of jobs in Australia (Census, place of work)." }),
  ]);
  for (const r of metros.rows) {
    const c = d.cities?.[r.key];
    const top = c?.top?.[0];
    Object.assign(r.v, {
      city_type: c?.badge?.label ?? null,
      districts: c ? (c.districts || []).map((x) => cat.get(x.id)?.name || x.id).join(", ") || null : null,
      pow_jobs: c?.emp ?? null, median_pay: c?.median_pay ?? null,
      top_industry: top ? d.industries?.[top.naics]?.title || top.naics : null,
      top_lq: top?.lq ?? null,
    });
    if (fin(r.v.median_pay)) r.est.add("median_pay");
  }
}

// --- infrastructure.json and military.json counts for the Explorer (AU M4: counted per city `cbsa` and state) -----
export function extendPlacesAU(data, { infra = null, mil = null } = {}) {
  const { states, metros } = data.levels;
  const F4 = (key, label, format, o = {}) => ({ key, label, format, unit: o.unit || null, higher_is: "neutral", source: o.source || "", description: o.description || "", lens: null, group: o.group || "Commerce", derived: false, approx: false });
  const tally = (list, by, val = () => 1) => {
    const m = new Map();
    for (const x of list || []) { const k = x[by]; if (k) m.set(k, (m.get(k) || 0) + (val(x) || 0)); }
    return m;
  };
  const sets = [];
  if (infra) {
    sets.push(
      ["airports", "Airports", "int", infra.airports, () => 1, { source: "bitre_airport_traffic", unit: "airports", description: "Airports with 100,000+ passenger movements (or 1,000 t of international freight), BITRE." }],
      ["air_pax", "Airport passengers", "int", infra.airports, (a) => a.passengers, { source: "bitre_airport_traffic", unit: "passenger movements", description: "Passenger movements at those airports (a domestic trip counts at both ends), BITRE." }],
      ["ports", "Major seaports", "int", infra.ports, () => 1, { source: "kfr_points", unit: "ports", description: "Major seaports on the National Key Freight Routes Map (2022). Not ranked: port tonnage is not openly published." }],
    );
  }
  if (mil) sets.push(["bases", "Defence bases", "int", mil.installations, () => 1, { source: "defence_bases", group: "Defence", unit: "bases", description: "Bases named in the Department of Defence's base directory (existence and service only)." }]);
  for (const [key, label, fmt, list, val, o] of sets) {
    const byCity = tally(list, "cbsa", val), byState = tally(list, "state", val);
    for (const [lv, m] of [[metros, byCity], [states, byState]]) {
      lv.addFields([F4(key, label, fmt, o)]);
      for (const r of lv.rows) r.v[key] = m.get(r.key) ?? 0;
    }
  }
}
