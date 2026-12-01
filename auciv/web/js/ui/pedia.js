// The Almanac: what every number means and exactly where it comes from.
import { resolveTables } from "../terrain.js";
import { esc } from "../format.js";
import { parseHex, luminance } from "../color.js";
import { icon, glyph } from "./icon.js";
import { L, gdpYearLabel, fyDash } from "../app/locale.js";

// Land-cover key (world.json tables.cover[].key, US or AU) → a small icon beside its row.
const COVER_ICON = {
  forest_deciduous: "l-forest", forest_evergreen: "l-forest", forest_mixed: "l-forest", pasture: "l-farmland",
  forest_closed: "l-forest", forest_open: "l-forest", woodland: "l-forest",
  cropland: "l-farmland", urban: "l-developed",
};
// "-18" → "18°S", "132" → "132°E" (world.json projection parameters).
const lat = (v) => `${Math.abs(v)}°${v < 0 ? "S" : "N"}`;
const lon = (v) => `${Math.abs(v)}°${v < 0 ? "W" : "E"}`;
// Glyph colour that reads on a resource medallion (dark on light faces such as nuclear yellow or silver).
const inkOn = (hex) => {
  try { return /^#[0-9a-f]{6}$/i.test(hex || "") && luminance(parseHex(hex)) > 0.4 ? "#1c1710" : "#f8f0d8"; } catch { return "#f8f0d8"; }
};
const CATEGORY = { energy: "Energy", mineral: "Minerals", agri: "Agriculture" };

export function initPedia(data) {
  const modal = document.getElementById("pedia");
  const card = modal.querySelector(".modal-card");
  const nav = document.getElementById("pedia-nav");
  const body = document.getElementById("pedia-body");
  const srcName = (id) => data.sources?.find((s) => s.id === id)?.title || id || "";
  const h2 = (ic, fb, text) => `<h2>${icon(ic, fb, { size: 24 })}<span>${esc(text)}</span></h2>`;

  // Same page names in every region (links such as pedia.open("Yields") and the advisors' "Sources" rely on them).
  const pages = L().region === "au" ? auPages(data, { h2, srcName }) : usPages(data, { h2, srcName });
  pages.Sources = () => sourcesPage(data, h2);
  return mountPedia(pages, { modal, card, nav, body });
}

// --- Australia ------------------------------------------------------------------------------------------------------
// Every fact here comes from the data files: world.json (grid, projection, states, tables with their rules and notes),
// sources.json (titles, vintages, descriptions), nation.json / lenses.json / resources.json (pending notes), and
// docs/DATA_CONTRACTS.md ("Australian region (AU)") for the fixed rules they implement.
function auPages(data, { h2, srcName }) {
  const { world, nation } = data;
  const g = world.grid, p = world.projection || {};
  const src = (id) => data.sources?.find((s) => s.id === id) || null;
  const ste = src("abs_ste_2021"), dea = src("dea_land_cover"), etopo = src("etopo_au"), ne = src("natural_earth_au");
  const cite = (s) => (s ? `<i>${esc(fyDash(s.title))}</i>${s.vintage ? ` <span class="muted">(${esc(fyDash(s.vintage))})</span>` : ""}` : "");
  const t = data.w?.tables || resolveTables(world.tables, "au");
  const notes = world.tables?.notes || {};
  const nStates = world.states.length;
  const hasCities = (data.cities || []).length > 0;
  const hasLenses = (data.lenses?.lenses || []).length > 0;
  const hasStats = Number.isFinite(nation.nation?.population);
  const pending = nation.vintage ? esc(nation.vintage) : "a later data build";
  const row = (x) => `<tr><td class="nm">${x.color ? `<span class="swatch" style="background:${esc(x.color)}"></span>` : ""}${
    COVER_ICON[x.key] ? icon(COVER_ICON[x.key], "", { size: 15 }) + " " : ""}<b>${esc(x.name)}</b></td><td>${esc(x.rule || "")}</td></tr>`;

  return {
    "About this map": () => `
      ${h2("pedia", "📖", "About this map")}
      <p>This is the real Australia, drawn like a strategy game. Nothing is invented: every tile and number comes from
      public data, listed under <i>Sources</i>.</p>
      <h4>How it's built</h4>
      <p>Mainland Australia and Tasmania are projected with ${esc(p.name || "an Albers equal-area projection")}${p.crs ? ` (${esc(p.crs)}
      parameters: standard parallels ${lat(p.lat1)} and ${lat(p.lat2)}, central meridian ${lon(p.lon0)})` : ""}, so every hex covers the
      same area, and cut into ${g.cols}×${g.rows} hexes, each ${g.radius * 2} km corner to corner. Each hex belongs to the state or
      territory under most of its 7 sample points. Terrain comes from the elevation samples inside each hex, land cover from
      the satellite land-cover map.</p>
      <p>The ${nStates} states and territories are mapped. Offshore islands and the external territories (Christmas Island,
      the Cocos (Keeling) Islands, Norfolk Island, Lord Howe and Macquarie Islands) are not mapped yet.</p>
      <h4>What's here so far</h4>
      <p>This build has the map itself: terrain, land cover, rivers, lakes and the state and territory borders, from
      ${cite(ste)} and ${cite(dea)}, among others. ${hasStats ? "" : `Population, yields and the other statistics are not in it yet: they come with ${pending}.`}
      ${hasCities ? "" : "Cities (Greater Capital City areas and Significant Urban Areas) arrive in milestone M1, lenses in M2 and resources in M3."}</p>
      ${hasCities ? `<h4>Cities</h4>
      <p>The ${data.cities.length} cities are the 8 <b>Greater Capital City Statistical Areas</b> (each capital with its
      surrounding commuter belt) and the other <b>Significant Urban Areas</b> of 30,000 people or more, from the ABS
      Australian Statistical Geography Standard 2021. An urban area that lies mostly inside a capital's area is part of that
      capital. Each city is a whole set of ABS SA2 areas, so its numbers cover all of it, not just the centre. Population is
      the ABS Estimated Resident Population (${esc(String(nation.year ?? ""))}); the citizen mix, jobs, incomes and rents are from the Census ${esc(String(nation.census_year ?? 2021))}.
      A value marked <b>≈</b> is an estimate (see <i>Yields</i>). Lenses come in milestone M2 and resources, districts and the
      Economy and Workforce tabs in M3.</p>` : ""}
      <h4>Controls</h4>
      <p>Drag or arrow keys / WASD to pan · scroll, +/– or double-click to zoom · click ${hasCities ? "a city or " : ""}a state or
      territory to open it · / or ⌘K to search${hasLenses ? " · L to cycle lenses" : ""}${data.hasResources ? " · R to show or hide resources" : ""}
      · ? for all shortcuts · Esc to close.</p>
      <p>The address bar always holds a link to what you're looking at (selection and view); use <i>Share</i> to copy it
      or to download a picture.</p>
      <h4>Credits</h4>
      <p>auciv is an Australian fork of <a href="https://karpathy.ai/usaciv/" target="_blank" rel="noopener">usaciv</a> by
      Andrej Karpathy, used under the MIT licence; its code, art direction and controls are carried over. The data and its
      licences are listed under <i>Sources</i>.</p>`,
    Yields: () => auYields(data, { h2, cite, hasStats, pending }),
    States: () => `
      ${h2("terrain", "🗺️", "States & territories")}
      <p>The map has Australia's ${nStates} states and territories, from ${cite(ste)}. Click any land hex${hasCities ? " without a city" : ""}
      to open one. Each has its ABS state code (STE), which links use: <code>#state=1</code> and <code>#state=NSW</code> open the same panel.</p>
      <table>${world.states.map((s) => `<tr><td class="num">${esc(s.fips)}</td><td><b>${esc(s.name)}</b></td><td class="muted">${esc(s.abbr)}</td></tr>`).join("")}</table>
      <h4>Borders</h4>
      <p>A hex belongs to the state or territory under most of its 7 sample points (centre + 6). The Australian Capital
      Territory is too small to win a hex that way, so it takes the land hex holding most of its sample points.
      <b>Jervis Bay Territory</b> (part of the ABS "Other Territories") is counted with New South Wales; the rest of Other
      Territories, the external territories, is not mapped. Salt lakes count as land of the state that contains them.</p>
      <h4>Numbers</h4>
      <p>${hasStats
        ? `A state's numbers are its own totals and medians (${esc(nation.vintage)}), not the sum of its cities. <b>Ranks</b> ("#3 of ${nStates}") compare the ${nStates} states and territories; 1 is the largest.`
        : `State statistics are not in this build yet: they come with ${pending}. Ranks will then compare the ${nStates} states and territories ("#3 of ${nStates}"; 1 is the largest).`}
      Each panel already shows the state's <b>land cover</b>: the mean of its hexes' shares from ${cite(dea)}.</p>`,
    Terrain: () => `
      ${h2("terrain", "🗺️", "Terrain")}
      <p>Each hex averages the elevation samples inside it, from ${cite(etopo)}. Relief comes from the mean elevation and
      roughness (standard deviation) of those samples; shading comes from elevation differences with neighbouring hexes,
      lit from the north-west.</p>
      ${notes.relief ? `<p class="muted">${esc(notes.relief)}</p>` : ""}
      <h4>Relief</h4>
      <p>The thresholds are tuned to Australia's old, worn landforms, so ranges such as the Hamersley and the MacDonnell
      read as hills and mountains while the Nullarbor stays flat.</p>
      <table>${t.relief.map(row).join("")}</table>
      <h4>${icon("l-forest", "🌲", { size: 16 })} Land cover</h4>
      <p>The base colour of each hex is its dominant land-cover group from ${cite(dea)}: the largest group among the land
      samples inside it. Small symbols show the mix: trees scale with the forest share.</p>
      ${notes.cover ? `<p class="muted">${esc(notes.cover)}</p>` : ""}
      <table>${t.cover.filter((x) => x.id > 0 && x.key !== "ice").map(row).join("")}</table>
      <p class="muted">Salt lakes are always land, never blue water, so Kati Thanda–Lake Eyre reads as a salt pan; a hex at a
      lake's edge that is mostly vegetated keeps its ordinary cover. Only permanent lakes and reservoirs are drawn as water.</p>
      <h4>${icon("r-hydro", "💧", { size: 16 })} Water</h4>
      <table>${t.water.filter((x) => x.id > 0).map(row).join("")}</table>
      ${notes.water ? `<p class="muted">${esc(notes.water)}</p>` : ""}
      <h4>Beyond the borders</h4>
      <p class="muted">Neighbouring land (Papua New Guinea, Indonesia and Timor-Leste, and the Solomon Islands where they reach
      the map's edge; from ${ne ? esc(ne.title) : "Natural Earth"}) is drawn under a light fog: it is shown for context and not
      mapped in detail.</p>`,
    Lenses: () => hasLenses ? usPages(data, { h2, srcName }).Lenses() : `
      ${h2("layers", "▤", "Lenses")}
      <p>Lenses recolour the map by one measure for small areas (ABS SA2s). ${esc(data.lenses?.vintage || "None in this build yet")}.</p>
      <p class="muted">They come in a later milestone, each with its source, scale and caveats listed here.</p>`,
    Resources: () => data.hasResources ? usPages(data, { h2, srcName }).Resources() : `
      ${h2("resources", "⛏️", "Resources")}
      <p>${esc(data.resources?.summary?.note || "No resources in this build yet.")}</p>
      <p class="muted">Mines, power stations and gas fields come in a later milestone, each type with its published threshold.</p>`,
  };
}

// AU Yields page (DATA_CONTRACTS.md "AU M1"): the yields' own descriptions (nation.json), the ANZSIC division behind
// each worker yield (nation.json `industries`), the method of the ≈ city GDP estimate, and the amenities. Sources are
// looked up in sources.json (by what they cover), never named here.
const YIELD_INDUSTRIES = { food: ["agriculture"], production: ["manufacturing", "construction", "mining"], science: ["professional", "information"], culture: ["arts"] };
function auYields(data, { h2, cite, hasStats, pending }) {
  const { nation } = data;
  const srcs = data.sources || [];
  const find = (re) => srcs.filter((s) => re.test(`${s.title || ""} ${s.used_for || ""} ${s.description || ""}`));
  const cites = (list) => (list.length ? list.map(cite).join(", ") : `<span class="muted">listed under <i>Sources</i> once built</span>`);
  const accounts = find(/state accounts|gross state product/i);
  const census = find(/census of population and housing/i).filter((s) => !/place of work|working population/i.test(`${s.title} ${s.used_for || ""}`));
  const pow = find(/place of work|working population/i);
  const erp = find(/estimated resident population/i);
  const lf = find(/labour force/i);
  const cy = esc(String(nation.census_year ?? 2021));
  const gy = nation.nation?.gdp_year;
  const yieldOf = {};
  for (const [y, ks] of Object.entries(YIELD_INDUSTRIES)) for (const k of ks) yieldOf[k] = nation.yields.find((x) => x.key === y);
  const inds = Object.entries(nation.industries || {});
  const nCities = (data.cities || []).length;
  const est = (data.cities || []).filter((c) => Array.isArray(c.estimates) && c.estimates.includes("gdp")).length;
  return `
      ${h2("y-production", "⚙️", "Yields")}
      <p>Strategy-game yields mapped onto real measures. ${hasStats ? "" : `<b>Not in this build yet</b>: they come with ${pending}.`}
      The four worker yields count Census ${cy} <i>residents</i> employed in an industry (where workers live, not where
      they work). <b>Gold is GDP</b>: output per year at current prices, in Australian dollars.</p>
      <table>${nation.yields.map((y) => `<tr><td class="ic" style="color:${esc(y.color)}">${glyph(y, 26)}</td><td><b style="color:${esc(y.color)}">${esc(y.label)}${y.key === "gold" ? " (GDP)" : ""}</b><br>${esc(fyDash(y.description))}</td></tr>`).join("")}</table>
      ${inds.length ? `<h4>Industries (ANZSIC 2006 divisions)</h4>
      <p>Jobs are grouped by the ${inds.length} divisions of the Australian and New Zealand Standard Industrial Classification.
      People whose industry was not stated or inadequately described are in no division.</p>
      <table>${inds.map(([k, name]) => {
        const y = yieldOf[k];
        return `<tr><td>${icon(`i-${k}`, "•", { size: 15 })} ${esc(name)}</td><td>${y ? `<b style="color:${esc(y.color)}">${esc(y.label)}</b>` : `<span class="muted">in employed and Gold only</span>`}</td></tr>`;
      }).join("")}</table>` : ""}
      <h4>≈ City GDP is an estimate</h4>
      <p>The ABS publishes gross state product (GSP) for the states and territories, not GDP for cities. So a city's Gold is
      <b>estimated</b> and marked ≈, as is everything worked out from it (GDP per person, the GDP ranks, shares of
      Australia's GDP). For each industry division, the state's gross value added is shared out by the city's share of the
      state's Census ${cy} jobs in that industry, <b>counted where people work</b> (not where they live); ownership of
      dwellings is shared by population, and taxes less subsidies by all jobs. Summed over the industries, that is the
      city's estimate${gy ? ` for the financial year ${esc(gdpYearLabel(gy))}` : ""}.</p>
      <p class="muted">Assumes output per worker in an industry is the same across a state, and mixes ${cy} jobs with the
      GSP year. A city that is a whole state or territory (Canberra, the ACT) gets that territory's published GSP, with no ≈.
      ${nCities ? `In this build ${est} of the ${nCities} cities carry the estimate.` : ""}</p>
      <p>Sources: GSP and gross value added: ${cites(accounts)}. Jobs by place of work: ${cites(pow)}.
      Census ${cy}: ${cites(census)}. Population: ${cites(erp)}.</p>
      <h4>Amenities &amp; housing</h4>
      <p><b>Unemployment</b> (panels and rankings) = Census ${cy} unemployed ÷ labour force, people 15+, where they live: the
      one rate both cities and states have. The top bar and the state panels also show the latest monthly ABS Labour Force
      rate, labelled with its month and basis (${cites(lf)}).
      <b>Income</b> = Census median total household income, weekly × 52 (a year). <b>Rent</b> = Census median weekly rent
      × 52 ÷ 12 (a month). <b>Renters paying more than 30% of income</b>: the ABS rent-burden measure from the Census.
      <b>House prices</b>: for the 8 capitals the ABS median price of established houses; for states and territories the
      ABS mean price of residential dwellings (a different measure, so the two are not compared); other cities have no
      official figure and show –. Census money is nominal ${cy} dollars.</p>
      <p class="muted">The ABS randomly adjusts small Census cells to protect privacy, so categories may not add up exactly
      to published totals; shares use the sum of the categories shown.</p>`;
}

// --- United States (usaciv) -----------------------------------------------------------------------------------------
function usPages(data, { h2, srcName }) {
  return {
    "About this map": () => `
      ${h2("pedia", "📖", "About this map")}
      <p>This is the real United States, drawn like a strategy game. Nothing is invented: every tile, city and
      number comes from public data, listed under <i>Sources</i>.</p>
      <h4>How it's built</h4>
      <p>The lower 48 states are projected (Albers equal-area) and cut into ${data.world.grid.cols}×${data.world.grid.rows}
      hexes, each ${data.world.grid.radius * 2} km corner to corner. Each hex belongs to the state and county under its centre.
      Terrain comes from elevation samples inside each hex.</p>
      <p><b>Cities</b> are the metropolitan and micropolitan areas published in the ACS 1-year estimates (the Census Bureau
      includes areas of roughly 65,000+ people, so a few now fall slightly below that), placed at their principal city. Their numbers cover the whole metro area, not just the city proper.</p>
      <h4>Controls</h4>
      <p>Drag or arrow keys / WASD to pan · scroll, +/– or double-click to zoom · click a city or a state to open it ·
      / or ⌘K to search · L to cycle lenses · R to show or hide resources · ? for all shortcuts · Esc to close.</p>
      <p>The address bar always holds a link to what you're looking at (lens, selection and view); use <i>Share</i> to copy it
      or to download a picture.</p>`,
    Yields: () => `
      ${h2("y-production", "⚙️", "Yields")}
      <p>Strategy-game yields mapped onto real measures. Job-based yields count <i>residents</i> employed in an industry
      (where workers live, not where they work). <b>Gold is GDP</b>: output per year, counted where the work is done.</p>
      <table>${data.nation.yields.map((y) => `<tr><td class="ic" style="color:${esc(y.color)}">${glyph(y, 26)}</td><td><b style="color:${esc(y.color)}">${esc(y.label)}${y.key === "gold" ? " (GDP)" : ""}</b><br>${esc(y.description)}</td></tr>`).join("")}</table>
      <h4>Amenities &amp; housing</h4>
      <p>Unemployment = unemployed ÷ civilian labour force (B23025). Rent ÷ income = median gross rent × 12 ÷ median household
      income: a rough affordability signal, not a household-level burden rate.</p>`,
    States: () => `
      ${h2("terrain", "🗺️", "States")}
      <p>Click any land hex without a city to open its state. A state's numbers are the state totals and medians from the
      same tables as the cities (${esc(data.nation.vintage)}${data.nation.gdp_vintage ? `; GDP from ${esc(data.nation.gdp_vintage)}` : ""}),
      not the sum of its cities, so rural areas count too.</p>
      <p><b>Ranks</b> ("#3 of 49") compare the 48 contiguous states and the District of Columbia; 1 is the largest. Alaska,
      Hawaii and the territories are not mapped yet, so they are not ranked.</p>
      <p>Metro areas that cross state lines (New York–Newark, Kansas City, Philadelphia…) are listed under every state they
      touch, with their whole-metro numbers.</p>
      ${data.states ? "" : `<p class="muted">This data build has no states.json, so state panels show names and cities only.</p>`}`,
    Terrain: () => {
      const t = data.w?.tables || resolveTables(data.world.tables);
      const hasCover = Array.isArray(data.world.cover);
      const row = (x) => `<tr><td class="nm">${x.color ? `<span class="swatch" style="background:${esc(x.color)}"></span>` : ""}${
        COVER_ICON[x.key] ? icon(COVER_ICON[x.key], "", { size: 15 }) + " " : ""}<b>${esc(x.name)}</b></td><td>${esc(x.rule || "")}</td></tr>`;
      return `
      ${h2("terrain", "🗺️", "Terrain")}
      <p>Each hex averages the ETOPO1 elevation samples inside it. Relief comes from the mean elevation and roughness
      (standard deviation) of those samples; shading comes from elevation differences with neighbouring hexes, lit from the
      north-west.</p>
      <h4>${icon("l-forest", "🌲", { size: 16 })} Land cover</h4>
      ${hasCover
        ? `<p>The base colour of each hex is its dominant land-cover group: the largest group among the land samples inside it.
           Small symbols show the mix: trees scale with the forest share, and fields, reeds, shrubs and grass tufts mark farmland,
           wetland, scrub and grassland.</p>
           <table>${t.cover.filter((x) => x.id > 0).map(row).join("")}</table>`
        : `<p class="muted">This data build has no land-cover layer yet; land is coloured by elevation.</p>`}
      <h4>Relief</h4>
      <table>${t.relief.map(row).join("")}</table>
      <h4>${icon("r-hydro", "💧", { size: 16 })} Water</h4>
      <table>${t.water.filter((x) => x.id > 0).map(row).join("")}</table>
      <h4>Beyond the borders</h4>
      <p class="muted">Foreign land (Canada, Mexico, and in the Caribbean Cuba and the Bahamas) is drawn under a light fog:
      it is shown for context and not mapped in detail.</p>`;
    },
    Lenses: () => `
      ${h2("layers", "▤", "Lenses")}
      <p>Lenses recolour the map by one measure, built from county data (${esc(data.lenses.vintage)}). Each hex is sampled
      at 7 points. A county covering some of them is assumed to cover that share of the hex. Small dense counties that no
      sample hits (Manhattan, Virginia's independent cities) are added to the hex containing their centre. Income and home
      value are averaged over the counties in a hex, weighted by population.</p>
      <p>The legend shows how many hexes fall at each value. Hover or drag on it to show only that range on the map.</p>
      ${(data.lenses.groups || [{ id: null, name: "" }]).map((g) => {
        const ls = data.lenses.lenses.filter((l) => !g.id || l.group === g.id);
        if (!ls.length) return "";
        return `${g.name ? `<h3 class="grp">${icon(`g-${g.id}`, "", { size: 16 })} ${esc(g.name)}</h3>` : ""}${ls.map((l) => `
          <div class="lens-entry"><div class="le-ic">${glyph(l, 26)}</div><div>
          <h4>${esc(l.name)}</h4><p>${esc(l.description)}<br>
          <i class="le-ramp" style="background:linear-gradient(90deg, ${(l.ramp || []).map(esc).join(",")})"></i>
          <span class="muted">Scale: ${esc(l.scale)}, ${l.domain[0].toLocaleString()}–${l.domain[1].toLocaleString()} ${esc(l.unit)}${
            l.higher_is === "good" ? " · higher is better" : l.higher_is === "bad" ? " · higher is worse" : ""}${l.source ? " · " + esc(srcName(l.source)) : ""}</span></p></div></div>`).join("")}`;
      }).join("")}`,
    Resources: () => {
      const r = data.resources;
      if (!r?.types?.length) return `${h2("resources", "⛏️", "Resources")}<p class="muted">This data build has no resources layer.</p>`;
      const count = new Map();
      for (const it of r.items || []) count.set(it.type, (count.get(it.type) || 0) + 1);
      const cats = [...new Set(r.types.map((t) => t.category || "other"))];
      return `
      ${h2("resources", "⛏️", "Resources")}
      <p>Resources mark the country's biggest power plants, mines and oil &amp; gas fields on the tiles where they are.
      Only meaningful sites are shown: each type's threshold is in its description. When zoomed out, a hex shows its
      highest-ranked resource; zoom in to see more. Press <b>R</b> to show or hide them.</p>
      ${cats.map((c) => `<h4>${esc(CATEGORY[c] || c)}</h4><table class="res-table">
        <tr><th></th><th>Type</th><th>What counts</th><th>Sites</th></tr>
        ${r.types.filter((t) => (t.category || "other") === c).map((t) => `<tr>
          <td class="ic"><span class="res-ic" style="background:${esc(t.color || "#24384f")};color:${inkOn(t.color)}">${glyph(t, 20)}</span></td>
          <td class="nm"><b>${esc(t.name)}</b>${t.unit ? `<br><span class="muted">value in ${esc(t.unit)}</span>` : ""}</td>
          <td>${esc(t.description || "")}<br><span class="muted">Source: ${esc(srcName(t.source))}</span></td>
          <td class="num">${count.get(t.id) || 0}</td></tr>`).join("")}</table>`).join("")}`;
    },
  };
}

// --- shared -----------------------------------------------------------------------------------------------------------
// Sizes: MB with one decimal, or KB under 0.1 MB (a 2 KB tile is not "0.0 MB"); unknown sizes are left blank.
function fmtBytes(b) {
  if (!Number.isFinite(b) || b < 0) return "";
  if (b < 1e5) return `${Math.max(1, Math.round(b / 1e3)).toLocaleString()} KB`;
  return `${(b / 1e6).toFixed(1)} MB`;
}
const day = (f) => String(f.retrieved || "").slice(0, 10);
// A source with more files than this (e.g. a tiled raster) gets one summary row that expands into the list.
const FILES_INLINE = 6;

function filesTable(files) {
  return `<table>${files.map((f) => `<tr><td><code>${esc(f.url)}</code></td><td class="muted" style="white-space:nowrap">${esc(day(f))}<br>${fmtBytes(f.bytes)}</td></tr>`).join("")}</table>`;
}

function filesHtml(files) {
  if (files.length <= FILES_INLINE) return filesTable(files);
  const sized = files.filter((f) => Number.isFinite(f.bytes));
  const total = sized.reduce((a, f) => a + f.bytes, 0);
  const days = [...new Set(files.map(day).filter(Boolean))].sort();
  const when = days.length ? ` · retrieved ${esc(days[0])}${days.length > 1 ? `–${esc(days[days.length - 1])}` : ""}` : "";
  const size = sized.length ? `, ${fmtBytes(total)} total${sized.length < files.length ? ` (${sized.length.toLocaleString()} sized)` : ""}` : "";
  return `<details class="src-files"><summary>${files.length.toLocaleString()} files${size}${when}</summary>${filesTable(files)}</details>`;
}

function sourcesPage(data, h2) {
  return `
      ${h2("pedia", "📖", "Sources")}
      ${data.sources.map((s) => `
        <h4>${esc(fyDash(s.title))}</h4>
        <p>${esc(fyDash(s.description))}<br>
        <span class="muted">${esc(s.publisher)} · ${esc(s.license)}${s.vintage ? " · " + esc(fyDash(s.vintage)) : ""} ·
        <a href="${esc(s.homepage)}" target="_blank" rel="noopener">homepage</a></span></p>
        ${filesHtml(s.files || [])}`).join("")}`;
}

function mountPedia(pages, { modal, card, nav, body }) {
  let restoreFocus = null;
  const show = (name) => {
    if (!pages[name]) name = "About this map";
    body.innerHTML = pages[name]();
    body.scrollTop = 0;
    nav.querySelectorAll("button").forEach((b) => {
      const on = b.dataset.page === name;
      b.classList.toggle("active", on);
      b.setAttribute("aria-current", on ? "page" : "false");
    });
  };
  nav.innerHTML = `<div class="hd">Almanac</div>` + Object.keys(pages).map((p) => `<button data-page="${esc(p)}">${esc(p)}</button>`).join("");
  nav.onclick = (e) => {
    const b = e.target.closest("button[data-page]");
    if (b) show(b.dataset.page);
  };
  const close = () => {
    if (modal.hidden) return;
    modal.hidden = true;
    if (restoreFocus && document.contains(restoreFocus)) restoreFocus.focus();
    restoreFocus = null;
  };
  modal.onclick = (e) => {
    if (e.target === modal || e.target.closest("[data-close]")) close();
  };
  // Keep Tab inside the dialog.
  modal.addEventListener("keydown", (e) => {
    if (e.key !== "Tab") return;
    const f = [...card.querySelectorAll("button, a[href], [tabindex]:not([tabindex='-1'])")].filter((x) => x.offsetParent);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });

  return {
    open(page = "About this map") {
      if (modal.hidden) restoreFocus = document.activeElement;
      show(page);
      modal.hidden = false;
      (nav.querySelector("button.active") || card.querySelector("[data-close]"))?.focus();
    },
    close,
    get isOpen() {
      return !modal.hidden;
    },
  };
}
