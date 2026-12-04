// The Almanac: what every number means and exactly where it comes from.
import { resolveTables } from "../terrain.js";
import { esc } from "../format.js";
import { parseHex, luminance } from "../color.js";
import { icon, glyph } from "./icon.js";
import { L, gdpYearLabel, fyDash, regionText } from "../app/locale.js";
import { formatLensValue, nationalText } from "./lenses.js";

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
      A value marked <b>≈</b> is an estimate (see <i>Yields</i>). ${hasLenses ? "Lenses recolour the map by ABS SA2 small-area data (see <i>Lenses</i>)." : "Lenses come in milestone M2."}
      ${data.resources?.types?.length
        ? "The largest power stations, gas plants and mines are mapped as resources (see <i>Resources</i>), the World Heritage properties as wonders (see <i>Wonders</i>), and each city's City View shows its districts, economy and workforce."
        : "Resources, wonders, districts and the Economy and Workforce tabs come in milestone M3."}</p>` : ""}
      <h4>Controls</h4>
      <p>Drag or arrow keys / WASD to pan · scroll, +/– or double-click to zoom · click ${hasCities ? "a city or " : ""}a state or
      territory to open it · / or ⌘K to search${hasLenses ? " · L to cycle lenses" : ""}${data.hasResources ? " · R to show or hide resources" : ""}
      · ? for all shortcuts · Esc to close.</p>
      <p>The address bar always holds a link to what you're looking at (selection and view); use <i>Share</i> to copy it
      or to download a picture.</p>
      <h4>Credits</h4>
      <p>auciv is an Australian fork of <a href="https://karpathy.ai/usaciv/" target="_blank" rel="noopener">usaciv</a> by
      Andrej Karpathy, used under the MIT licence; its code, art direction and controls are carried over. The data and its
      licences are listed under <i>Sources</i>.</p>
      <h4>Disclaimer</h4>
      <p>Not affiliated with or endorsed by Andrej Karpathy, any game publisher, or any agency or publisher whose data it uses. The data is adapted from those sources (aggregated to hexes, simplified, and some figures estimated, marked ≈), is provided as is and may contain errors, and is not professional, financial or planning advice.</p>`,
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
    Lenses: () => hasLenses ? auLenses(data, { h2 }) : `
      ${h2("layers", "▤", "Lenses")}
      <p>Lenses recolour the map by one measure for small areas (ABS SA2s). ${esc(data.lenses?.vintage || "None in this build yet")}.</p>
      <p class="muted">They come in a later milestone, each with its source, scale and caveats listed here.</p>`,
    Resources: () => data.resources?.types?.length ? auResources(data, { h2, srcName }) : `
      ${h2("resources", "⛏️", "Resources")}
      <p>${esc(data.resources?.summary?.note || "No resources in this build yet.")}</p>
      <p class="muted">Mines, power stations and gas fields come in a later milestone, each type with its published threshold.</p>`,
    Wonders: () => auWonders(data, { h2, srcName }),
  };
}

// AU Resources page (DATA_CONTRACTS.md "AU M3" resources.json): every type by legend group, with its threshold, the
// unit of its value and its sources, and the per-hex ranking rule. All wording about thresholds comes from the file.
const PER = { site: "per site", hex: "summed per hex", operating: "every site in operation", class: "by resource size class" };
function auResources(data, { h2, srcName }) {
  const r = data.resources;
  const count = new Map();
  for (const it of r.items || []) count.set(it.type, (count.get(it.type) || 0) + 1);
  const groups = Array.isArray(r.groups) && r.groups.length ? r.groups
    : [...new Set(r.types.map((t) => t.category || "other"))].map((c) => ({ id: null, category: c, name: CATEGORY[c] || c }));
  const inGroup = (g) => r.types.filter((t) => (g.id ? t.group === g.id : (t.category || "other") === g.category));
  const srcList = (t) => [...new Set([...(t.sources || []), t.source].filter(Boolean))].map((id) => esc(regionText(srcName(id)))).join("; ");
  const thr = (t) => {
    const th = t.threshold || {};
    const min = th.min != null && Number.isFinite(th.min) ? `≥ ${th.min.toLocaleString("en-AU")} ${esc(th.unit || t.unit || "")}` : "";
    return `${min ? `<b>${min}</b> ${esc(PER[th.per] || "")}` : `<b>${esc(PER[th.per] || "")}</b>`}${th.text ? `<br>${esc(regionText(th.text))}` : ""}`;
  };
  const vint = typeof r.vintage === "string" ? r.vintage : "";
  return `
      ${h2("resources", "⛏️", "Resources")}
      <p>Resources mark Australia's largest power stations, storage, gas and LNG plants and mines on the hexes where they
      are. Only sites above each type's threshold are mapped, so the totals are not a state's or city's whole capacity or
      output. Values are as the source publishes them, in the unit shown, for the year given with each site. Press
      <b>R</b> to show or hide them.</p>
      ${r.ranking?.text ? `<h4>Ranking</h4><p>${esc(regionText(r.ranking.text))}</p>` : ""}
      ${r.coverage_note ? `<p class="muted">${esc(regionText(r.coverage_note))}</p>` : ""}
      ${r.types.some((t) => t.value_kind === "resource_class" || t.threshold?.per === "class")
        ? `<p class="muted">A mine's value is what its source publishes for it, in the unit shown for its type. Where that is a
          resource size class rather than a yearly output, it is never added up.</p>` : ""}
      ${groups.map((g) => {
        const ts = inGroup(g);
        if (!ts.length) return "";
        return `<h4>${esc(g.name || g.id || "")}</h4><table class="res-table">
        <tr><th></th><th>Type</th><th>Threshold</th><th>Sites</th></tr>
        ${ts.map((t) => `<tr>
          <td class="ic"><span class="res-ic" style="background:${esc(t.color || "#24384f")};color:${inkOn(t.color)}">${glyph(t, 20)}</span></td>
          <td class="nm"><b>${esc(t.name)}</b>${t.unit ? `<br><span class="muted">value in ${esc(t.unit)}</span>` : ""}</td>
          <td>${thr(t)}${srcList(t) ? `<br><span class="muted">Source: ${srcList(t)}</span>` : ""}</td>
          <td class="num">${count.get(t.id) || 0}</td></tr>`).join("")}</table>`;
      }).join("")}
      ${r.summary?.note ? `<p class="muted">${esc(regionText(r.summary.note))}</p>` : ""}
      ${vint ? `<p class="muted">Vintage: ${esc(fyDash(vint))}.</p>` : ""}`;
}

// AU Wonders page (DATA_CONTRACTS.md "AU M3" wonders.json): Australia's UNESCO World Heritage properties, the rule,
// and each property's year, kind, criteria and respect note. Properties off the map are listed too.
const KIND = { natural: "Natural", cultural: "Cultural", mixed: "Mixed" };
// The page's emblem: a pointy-top hex medallion holding a plain laurel wreath (original, generic: no landmark, so it
// stands for every property, natural or cultural). Drawn in currentColor like the other headings' icons.
const LEAVES = (side) => [0, 1, 2, 3].map((k) => {
  const a = (200 + k * 34) * Math.PI / 180, x = 12 + 5.6 * Math.cos(a) * side, y = 12.6 - 5.6 * Math.sin(a);
  const r = (side > 0 ? -1 : 1) * (k * 34 + 20);
  return `<ellipse cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" rx="1.7" ry="0.8" transform="rotate(${r} ${x.toFixed(2)} ${y.toFixed(2)})"/>`;
}).join("");
const WONDER_MEDALLION = `<svg class="icon" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
  <path d="M12 1.6l9 5.2v10.4l-9 5.2-9-5.2V6.8z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>
  <path d="M8.4 17.2a5.6 5.6 0 0 1-1.6-6.6M15.6 17.2a5.6 5.6 0 0 0 1.6-6.6" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>
  <g fill="currentColor">${LEAVES(1)}${LEAVES(-1)}</g>
  <path d="M10.6 17.6h2.8" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>
</svg>`;
function auWonders(data, { h2, srcName }) {
  const wd = data.loaded?.("wonders");
  const head = `<h2>${WONDER_MEDALLION}<span>Wonders</span></h2>`;
  if (wd === undefined) return `${head}<p class="muted">Loading the World Heritage list…</p>`;
  if (!wd || !Array.isArray(wd.wonders) || !wd.wonders.length) {
    return `${head}<p>Wonders are Australia's properties on the UNESCO World Heritage List.</p>
      <p class="muted">They are not in this data build yet.</p>`;
  }
  const rule = (wd.rules || []).find((x) => x.id === "world_heritage") || wd.rules?.[0];
  const nat = wd.national || {};
  // By year of inscription, then name (the file's `rank` rule); off-map properties are listed and marked.
  const list = [...wd.wonders].sort((a, b) => (a.inscribed ?? 9999) - (b.inscribed ?? 9999) || String(a.name).localeCompare(String(b.name)));
  const counts = ["natural", "cultural", "mixed"].filter((k) => nat[k] != null).map((k) => `${nat[k]} ${KIND[k].toLowerCase()}`).join(", ");
  const srcs = (wd.sources || []).map((id) => esc(regionText(srcName(id)))).join("; ");
  const vint = wd.vintage && typeof wd.vintage === "object" ? Object.values(wd.vintage).filter(Boolean).join(" · ") : wd.vintage || "";
  return `${head}
      <p>${rule?.text ? esc(regionText(rule.text)) : "Every Australian property on the UNESCO World Heritage List."}</p>
      <p>${nat.properties != null ? `<b>${nat.properties}</b> properties${counts ? ` (${esc(counts)})` : ""}` : ""}${
        nat.on_map != null && nat.properties != null && nat.on_map < nat.properties
          ? `; ${nat.on_map} are on the map, and ${nat.properties - nat.on_map === 1 ? "one lies on an island" : `${nat.properties - nat.on_map} lie on islands`} the map does not show, listed here only` : ""}.</p>
      <p class="muted">Places inscribed for Aboriginal and Torres Strait Islander cultural values are shown on the map as a
      plain emblem: the place itself, its rock art and its objects are not drawn, out of respect for the Traditional Owners.
      Follow each park's own visitor guidance.</p>
      <table class="wonder-table">
        <tr><th>Year</th><th>Property</th><th>Kind</th></tr>
        ${list.map((x) => `<tr>
          <td class="num">${esc(x.inscribed ?? "")}</td>
          <td><b>${esc(x.name)}</b> <span class="muted">${esc((x.states?.length ? x.states : [x.state]).filter(Boolean).join(", "))}</span>${x.on_map === false ? ` <span class="pill-off" title="On an island the map does not show">not on the map</span>` : ""}
            ${x.description ? `<br>${esc(x.description)}` : ""}
            ${Array.isArray(x.criteria) && x.criteria.length ? `<br><span class="muted">Criteria ${x.criteria.map((c) => `(${esc(c)})`).join("")}${
              x.metrics?.area_km2 != null ? ` · ${Math.round(x.metrics.area_km2).toLocaleString("en-AU")} km²` : ""}</span>` : ""}
            ${x.respect_note ? `<br><i class="muted">${esc(x.respect_note)}</i>` : ""}</td>
          <td>${esc(KIND[x.kind] || x.kind || "")}</td></tr>`).join("")}
      </table>
      ${srcs ? `<p class="muted">Sources: ${srcs}${vint ? ` (${esc(fyDash(vint))})` : ""}.</p>` : ""}`;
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

// AU Lenses page (DATA_CONTRACTS.md "AU M2", "Almanac (from data)"): lenses.json `method` verbatim, the residents
// rule, then every lens present (a dropped lens is simply not in the file, so never mentioned): what it measures, its
// format and scale, the "vs Australia" value and its source from sources.json by id.
const LENS_FORMAT = {
  int: "whole number", usd: "Australian dollars", pct: "percentage", float: "number", minutes: "minutes",
  years: "years", index: "index score (no unit)", category: "category",
};
const NATIONAL_BASIS = {
  published: "the ABS figure for Australia from the same release",
  definition: "fixed by the index's definition",
  map: "over all mapped Australian land",
};
const GROUP_NAMES = { people: "People", prosperity: "Prosperity", knowledge: "Knowledge", life: "Daily life", faith: "Faith", hazards: "Hazards", land: "Land" };
function auLenses(data, { h2 }) {
  const lf = data.lenses;
  const src = (id) => data.sources?.find((s) => s.id === id) || null;
  const known = new Set((lf.groups || []).map((g) => g.id));
  const groups = [...(lf.groups || []), ...(lf.lenses.some((l) => !known.has(l.group)) ? [{ id: null, name: "Other" }] : [])];
  const srcText = (id) => {
    const s = src(id);
    if (s) return `${esc(regionText(s.title))} <span class="muted">(${esc(s.publisher || "–")}${s.vintage ? `, ${esc(regionText(s.vintage))}` : ""})</span>`;
    return id ? `<code>${esc(id)}</code> <span class="muted">(not in this build's Sources yet)</span>` : "–";
  };
  const domainText = (l) => {
    if (l.format === "category" || !Array.isArray(l.domain)) return "";
    return `${esc(formatLensValue(l, l.domain[0]))} to ${esc(formatLensValue(l, l.domain[1]))}`;
  };
  const dir = (l) => (l.id === "irsd" ? "higher = less disadvantaged" : l.higher_is === "good" ? "higher is better" : l.higher_is === "bad" ? "higher is worse" : "");
  const entry = (l) => {
    const nat = nationalText(l, ": ");
    const facts = [
      ["Measures", esc(l.unit || "–")],
      ["Format", `${esc(LENS_FORMAT[l.format] || l.format || "–")}${l.format !== "category" ? `, ${esc(l.scale === "log" ? "log scale" : "linear scale")}` : ""}${l.estimate ? ", ≈ estimated" : ""}`],
      ...(domainText(l) ? [["Colours span", domainText(l)]] : []),
      ...(dir(l) ? [["Direction", esc(dir(l))]] : []),
      ["vs Australia", nat ? `${esc(nat)}${l.national?.basis && NATIONAL_BASIS[l.national.basis] ? ` <span class="muted">(${esc(NATIONAL_BASIS[l.national.basis])})</span>` : ""}` : "–"],
      ["Source", srcText(l.source)],
    ];
    const cats = l.format === "category" && Array.isArray(l.categories)
      ? `<table class="le-cats">${l.categories.map((c, k) => `<tr><td class="nm"><span class="swatch" style="background:${esc(c.color || l.ramp?.[k] || "#888")}"></span><b>${esc(c.name)}</b></td><td>${esc(c.description || "")}</td></tr>`).join("")}</table>` : "";
    return `
      <div class="lens-entry" id="lens-${esc(l.id)}"><div class="le-ic">${glyph(l, 26)}</div><div>
      <h4>${esc(l.name)}</h4><p>${esc(regionText(l.description || ""))}</p>
      ${l.note ? `<p class="le-note">${esc(l.note)}</p>` : ""}
      ${l.ramp ? `<i class="le-ramp" style="background:linear-gradient(90deg, ${l.ramp.map(esc).join(",")})"></i>` : ""}
      <table class="le-facts">${facts.map(([k, v]) => `<tr><td class="muted">${k}</td><td>${v}</td></tr>`).join("")}</table>
      ${cats}</div></div>`;
  };
  return `
      ${h2("layers", "▤", "Lenses")}
      <p>Lenses recolour the map by one measure for the ABS Statistical Areas Level 2 (SA2)${lf.vintage ? ` (${esc(regionText(lf.vintage))})` : ""}.
      Press <b>L</b> / <b>Shift L</b> to cycle through them, or pick one from the lens dock.</p>
      <h4>From SA2 areas to hexes</h4>
      <p>${esc(regionText(lf.method || "–"))}</p>
      ${lf.residents?.rule ? `<p>Each hex's <b>residents</b> (shown in the tooltip, marked ≈): ${esc(regionText(lf.residents.rule))}</p>` : ""}
      <p>The legend shows how many hexes fall at each value. Hover or drag on it to show only that range on the map. The white
      notch on the scale and the "Australia" line mark the national value. A value marked <b>≈</b> is an estimate.</p>
      ${groups.map((g) => {
        const ls = lf.lenses.filter((l) => (g.id == null ? !known.has(l.group) : l.group === g.id));
        if (!ls.length) return "";
        return `<h3 class="grp">${icon(`g-${g.id}`, "", { size: 16 })} ${esc(g.name || GROUP_NAMES[g.id] || g.id)}</h3>${ls.map(entry).join("")}`;
      }).join("")}`;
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

// Missing fields print "–" (sources.json is listed as it is; nothing is filled in).
const dash = (v) => (v == null || v === "" ? "–" : v);
function filesTable(files) {
  return `<table>${files.map((f) => `<tr><td><code>${esc(dash(f.url || f.file))}</code></td><td class="muted" style="white-space:nowrap">${esc(dash(day(f)))}<br>${dash(fmtBytes(f.bytes))}</td></tr>`).join("")}</table>`;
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
  const t = (x) => esc(regionText(dash(x)));
  const usedFor = (u) => (Array.isArray(u) ? u.join("; ") : u || "");
  return `
      ${h2("pedia", "📖", "Sources")}
      <p class="muted">Every dataset this build uses: publisher, licence, vintage, and each file's exact download address, the
      date it was retrieved and its size. "–" means the field is not recorded.</p>
      <p class="muted">auciv has changed this data: it is aggregated to 50 km hexes, boundaries are simplified and
      reprojected, and some figures are estimated (marked ≈). No publisher listed here endorses auciv or its use of
      their data.</p>
      ${data.sources.map((s) => `
        <h4 id="src-${esc(s.id)}">${t(s.title || s.id)}</h4>
        <p>${s.description ? esc(regionText(s.description)) + "<br>" : ""}
        ${usedFor(s.used_for) ? `<span class="muted">Used for: ${esc(regionText(usedFor(s.used_for)))}</span><br>` : ""}
        <span class="muted">Publisher: ${t(s.publisher)} · Licence: ${t(s.license)} · Vintage: ${t(s.vintage)} ·
        ${s.homepage ? `<a href="${esc(s.homepage)}" target="_blank" rel="noopener">homepage</a>` : "homepage –"}</span></p>
        ${(s.files || []).length ? filesHtml(s.files) : `<p class="muted">Files: –</p>`}`).join("")}`;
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
