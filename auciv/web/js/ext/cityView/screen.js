// The city screen: a docked dashboard (a bottom sheet on phones) with the header (and its city-type badge),
// Citizens (figure rows from citizens.json), Districts (districts.json + military.json), Economy, Workforce,
// Resources and Compare. Plain HTML strings + inline SVG charts; render(el, model, handlers) fills `el`. The
// citizens and districts files load on demand (h.loadData) and fill their sections when they arrive.
import { dollars, esc, int, pct } from "../../format.js";
import { compact, money, popShort, yieldValue } from "./fmt.js";
import { icon, glyph } from "../../ui/icon.js";
import { css } from "../../color.js";
import { isCapital } from "../../world.js";
import { sparkline, meter, bar } from "./charts.js";
import { popSeries, rankCount, resourceValue, LAND } from "./model.js";
import { citizensHtml, mountCitizens } from "./citizens.js";
import { badgeHtml, cityDistricts, districtsHtml } from "./districts.js";
import { L, gdpYearLabel, cityOfficial, fyDash } from "../../app/locale.js";
import { approx, hasEstimates } from "../../app/estimates.js";

const TABS = [
  ["citizens", "Citizens", "pop"],
  ["districts", "Districts", "l-developed"],
  ["economy", "Economy", "y-gold"],
  ["workforce", "Workforce", "y-production"],
  ["resources", "Resources", "resources"],
  ["compare", "Compare", "layers"],
];

// Every tab is open in every region (AU from M3, DATA_CONTRACTS.md "AU M3"). A section whose data the build lacks
// says so in place (districts.json missing, no gdp_by_industry, no jobs, no mapped sites).

const signed = (g, d = 1) => (g == null ? "–" : `${g >= 0 ? "+" : "−"}${Math.abs(g * 100).toFixed(d)}%`);
const rankCache = new WeakMap();
function countOf(cities, key) {
  let m = rankCache.get(cities);
  if (!m) rankCache.set(cities, (m = new Map()));
  if (!m.has(key)) m.set(key, rankCount(cities, key));
  return m.get(key);
}

// pre: "≈" when the rank orders estimates (app/estimates.js).
function rankBadge(rank, of, label, tip, pre = "") {
  if (rank == null) return "";
  const tier = rank <= 10 ? "gold" : rank <= 50 ? "silver" : "bronze";
  const t = tip || `${label}: #${rank} of ${of} ${L().citiesNoun} (1 = highest)`;
  return `<div class="cv-rank ${tier}" title="${esc(t + (pre ? ". Ranks an estimate." : ""))}">
    <span class="cv-medal">#${rank}</span><span class="cv-rank-l">${pre ? `${pre} ` : ""}${esc(label)}</span></div>`;
}

function lqBadge(lq) {
  if (lq == null) return "";
  const tip = `Location quotient: this share is ${lq.toFixed(2)}× the ${L().adj} share`;
  const cls = lq >= 1.25 ? "hi" : lq <= 0.75 ? "lo" : "mid";
  return `<span class="cv-lq ${cls}" title="${esc(tip)}">×${lq.toFixed(1)}</span>`;
}

function medallion(id, fallback, bg, size = 18) {
  return `<span class="cv-med" style="--bg:${esc(bg)}">${icon(id, fallback, { size })}</span>`;
}

// --- header --------------------------------------------------------------------------------------------------------
function header(m) {
  const c = m.city, n = m.nation.nation;
  const cities = m.cityList;
  const col = css(m.stateRGB);
  const chips = m.states.map((s) => (s.index >= 0
    ? `<button class="chip" data-state="${s.index}" title="Open ${esc(s.name)}">${esc(s.abbr)}</button>`
    : `<span class="chip">${esc(s.abbr)}</span>`)).join("");
  const g = Number.isFinite(c.growth) ? c.growth : null;
  const yrs = Array.isArray(c.growth_years) ? c.growth_years : null;
  const growth = g == null ? "" : `<span class="cv-growth ${g >= 0 ? "good" : "bad"}" title="Population change ${yrs ? `${yrs[0]}–${yrs[1]}` : ""}, ${esc(L().growthSource)}. ${esc(L().short)}: ${signed(n.growth)}">${g >= 0 ? "▲" : "▼"} ${Math.abs(g * 100).toFixed(1)}%${yrs ? ` <small>since ${yrs[0]}</small>` : ""}</span>`;
  const perCap = c.gdp != null && c.population ? c.gdp / c.population : null;
  const r = c.ranks || {};
  const N = (k) => countOf(cities, k);
  return `
  <div class="sheet-grip cv-grip" aria-hidden="true"></div>
  <header class="cv-head" style="--sc:${col}">
    <div class="cv-ribbon" aria-hidden="true"></div>
    <button class="icon-btn cv-close" data-close aria-label="Close the City View (Esc)" title="Back to the map (Esc)">${icon("close", "✕", { size: 13 })}</button>
    <div class="cv-kind">City View · ${esc(L().cityKind(c))}</div>
    <div class="cv-title">
      <div class="cv-crest" aria-hidden="true"><span>${esc(popShort(c.population))}</span></div>
      <div class="cv-tt">
        <h2 class="cv-name" tabindex="-1">${isCapital(c) ? `<span class="cv-cap" title="National capital">★</span> ` : ""}${esc(c.name)}</h2>
        <div class="cv-full" title="${esc(c.full || "")}">${esc(cityOfficial(c))}</div>
        <div class="cv-typeslot" data-ctype></div>
        ${chips ? `<div class="chips">${chips}</div>` : ""}
      </div>
    </div>
    <div class="cv-headline">
      <div class="cv-big"><span class="lbl">${icon("pop", "👥", { size: 13 })} Population</span><b>${int(c.population)}</b>${growth}</div>
      <div class="cv-big"><span class="lbl">${icon("y-gold", "💰", { size: 13 })} GDP${c.gdp_year ? ` ${gdpYearLabel(c.gdp_year)}` : ""}</span><b>${c.gdp != null ? approx(c, "gdp") : ""}${money(c.gdp)}</b>${
        perCap != null ? `<span class="cv-sub">${approx(c, "gdp_per_capita")}${money(perCap)} per person</span>` : ""}</div>
    </div>
    <div class="cv-ranks" aria-label="Ranks among ${cities.length} ${esc(L().citiesNoun)}">
      ${rankBadge(r.population, N("population"), "Population")}
      ${rankBadge(r.gdp, N("gdp"), "GDP", "", approx(c, "ranks.gdp"))}
      ${rankBadge(r.gdp_per_capita, N("gdp_per_capita"), "GDP / person", "", approx(c, "ranks.gdp_per_capita"))}
      ${rankBadge(r.growth, N("growth"), "Growth", r.growth != null ? `Growth: #${r.growth} of ${N("growth")} (1 = fastest growing)` : "")}
    </div>
  </header>
  <nav class="cv-tabs" aria-label="City View sections">
    ${TABS.map(([id, label, ic]) => `<button type="button" data-tab="${id}">${icon(ic, "•", { size: 14 })}<span>${label}</span></button>`).join("")}
  </nav>`;
}

// --- citizens ------------------------------------------------------------------------------------------------------
function citizens(m) {
  const c = m.city, n = m.nation.nation;
  const series = popSeries(c);
  const ch = series.length >= 2 ? series.at(-1).value / series[0].value - 1 : null;
  // sub: the small line beside the value; by default the U.S. value, left out when there is none.
  const row = (ic, fb, label, v, us, fmt, better, max, sub = us != null ? `${L().cmp} ${fmt(us)}` : "", tick = us) => `
    <div class="cv-stat">
      <div class="cv-stat-top"><span class="sl">${icon(ic, fb, { size: 14 })}${esc(label)}</span>
        <span class="sv"><b>${v == null ? "–" : fmt(v)}</b>${sub ? `<small>${sub}</small>` : ""}</span></div>
      ${meter(v, tick, max ?? Math.max(v || 0, us || 0) * 1.35, better)}
    </div>`;
  // Employed residents: no U.S. figure to set beside a count, so the share of residents (and the U.S. share).
  // A Census count ÷ the Census population (AU: census_population; ERP is a different year), else population.
  const loc = L(), au = loc.region === "au", tag = loc.cmp;
  const base = (o) => o.census_population ?? o.population;
  const empShare = c.employed != null && base(c) > 0 ? c.employed / base(c) : null;
  const usEmpShare = n.employed != null && base(n) > 0 ? n.employed / base(n) : null;
  const empSub = empShare == null ? ""
    : `${pct(empShare)} of residents${usEmpShare != null ? ` · ${tag} ${pct(usEmpShare)}` : ""}`;
  const multi = m.tiles.length > 1;
  const hasRes = m.residentsSum > 0;
  const tilesNote = multi
    ? `On the map each ${au ? "city" : "metro"} hex shows ${hasRes ? `<b>≈ residents</b> (${au ? "small-area" : "county"} population density × hex area, an estimate) and ` : ""}its
       <b>main land use</b> (share of the hex's land)${hasRes
        ? `. Together the ${m.tiles.length} hexes hold about ${compact(m.residentsSum)} people by that estimate` : ""}.`
    : `This ${au ? "city" : "metro"} fits inside one map hex (about ${compact(m.hexArea)} km²), shown with its city.`;
  const cy = m.nation.census_year || 2021;
  return `
  <section class="cv-sec" id="cv-citizens" data-sec="citizens" aria-labelledby="cv-h-citizens">
    <h3 id="cv-h-citizens">${icon("pop", "👥", { size: 15 })}Citizens</h3>
    <div class="cv-citizens" data-citizens>${citizensHtml(m, undefined)}</div>
    <h4 class="cv-h4">Population</h4>
    <div class="cv-card">
      <div class="cv-card-h"><span>Population ${series.length ? `${series[0].year}–${series.at(-1).year}` : ""}</span>${
        ch != null ? `<span class="${ch >= 0 ? "good" : "bad"}">${signed(ch)}</span>` : ""}</div>
      ${sparkline(series, { fmt: (v) => popShort(v), title: `Population of ${c.name} by year` })}
      <p class="cv-note">${esc(loc.popSource)}</p>
    </div>
    <div class="cv-stats">
      ${row("pop", "👥", au ? `Employed residents (Census ${cy})` : "Employed residents", c.employed, null, int, null, base(c), empSub, usEmpShare != null ? usEmpShare * base(c) : null)}
      ${row("unemployment", "😐", au ? `Unemployment (Census ${cy})` : "Unemployment", c.unemployment, n.unemployment, (x) => pct(x), "low")}
      ${row("l-income", "💵", loc.incomeLabel, c.median_income, n.median_income, dollars, "high")}
      ${row("l-homeownership", "🔑", au ? loc.rentLabel : "Median rent / month", c.median_rent, n.median_rent, dollars, null)}
      ${au
        // AU: a city's median house price and Australia's mean dwelling price are different measures: no comparison.
        ? row("l-home", "🏠", loc.homeValueLabel("city", c), c.home_value, null, dollars, null, c.home_value != null ? c.home_value * 1.35 : 0, "")
        : row("l-home", "🏠", "Median home value", c.home_value, n.home_value, dollars, null)}
      ${row(null, "⚖️", au ? loc.rentBurdenLabel : "Rent burden (rent ÷ income)", c.rent_burden, n.rent_burden, (x) => pct(x), "low")}
    </div>
    <div class="cv-legend-tiles">${tileLegend(m)}<p>${tilesNote}</p></div>
    <h4 class="cv-h4">Member ${esc(loc.smallAreas)} <span class="muted">(${(c.counties || []).length})</span></h4>
    <div class="cv-counties" data-counties><p class="muted cv-note">Loading ${esc(loc.smallAreas)}…</p></div>
  </section>`;
}

function tileLegend(m) {
  const counts = new Map();
  for (const t of m.tiles) if (t.land) counts.set(t.land.key, (counts.get(t.land.key) || 0) + 1);
  return `<div class="cv-tl">${LAND.filter((g) => counts.has(g.key)).map((g) =>
    `<span class="cv-tl-i"><i style="background:${esc(m.landColor(g.key))}"></i>${esc(g.label)} <small>${counts.get(g.key)}</small></span>`).join("")}</div>`;
}

export function countiesTable(m, data) {
  const c = m.city;
  if (L().region === "au" && !(data && Array.isArray(data.rows))) {
    // AU: cities.json `counties` holds the city's ABS SA2 codes; the per-area table (people, density, income) needs
    // the small-area file, which arrives with the lenses (milestone M2).
    const n = (c.counties || []).length;
    return `<p class="muted cv-note">${esc(c.name)} is made of ${n} ABS Statistical Area Level 2 (SA2) area${n === 1 ? "" : "s"}${
      c.kind === "gccsa" ? ", the whole Greater Capital City Statistical Area" : c.kind === "sua" ? ", the whole Significant Urban Area" : ""}. The table of
      each area's people, density and income is not in this data build yet: it comes with the small-area (SA2) data.</p>`;
  }
  if (L().region === "au") return sa2Table(m, data);
  if (!data || !Array.isArray(data.rows)) return `<p class="muted cv-note">County table not available.</p>`;
  const col = Object.fromEntries(data.columns.map((k, j) => [k, j]));
  const want = new Set(c.counties || []);
  const rows = data.rows.filter((r) => want.has(r[col.geoid])).sort((a, b) => (b[col.population] || 0) - (a[col.population] || 0));
  if (!rows.length) return `<p class="muted cv-note">No county rows for this metro.</p>`;
  const maxPop = rows[0][col.population] || 1;
  const show = rows.slice(0, 8);
  const vint = data.vintage ? ` (${esc(data.vintage)})` : "";
  return `<div class="cv-ctable" role="table" aria-label="Member counties">
    <div class="cv-cr cv-cr-h" role="row"><span role="columnheader">County</span><span role="columnheader">People</span><span role="columnheader">/km²</span><span role="columnheader">Income</span></div>
    ${show.map((r) => `<div class="cv-cr" role="row">
      <span role="cell" class="cv-cn">${esc(r[col.name])} <small>${esc(r[col.state])}</small>${bar(r[col.population] / maxPop, "var(--sc, #c9a45c)")}</span>
      <span role="cell">${compact(r[col.population])}</span><span role="cell">${r[col.density] != null ? int(r[col.density]) : "–"}</span>
      <span role="cell">${money(r[col.income])}</span></div>`).join("")}
    ${rows.length > show.length ? `<p class="muted cv-note">and ${rows.length - show.length} more.</p>` : ""}
    <p class="cv-note">ACS 5-year county estimates${vint}.</p>
  </div>`;
}

// AU (DATA_CONTRACTS.md "AU M2"): the city's member SA2s from counties.json, biggest first, as the reference's member
// county table (people, density, income). The first 8 show; the rest open with "Show all".
const SA2_SHOWN = 8;
function sa2Table(m, data) {
  const c = m.city;
  const col = Object.fromEntries(data.columns.map((k, j) => [k, j]));
  const want = new Set(c.counties || []);
  const rows = data.rows.filter((r) => want.has(r[col.geoid])).sort((a, b) => (b[col.population] || 0) - (a[col.population] || 0));
  if (!rows.length) return `<p class="muted cv-note">None of ${esc(c.name)}'s ${want.size} SA2 areas is in the small-area table.</p>`;
  const maxPop = rows[0][col.population] || 1;
  // A city in more than one state (Albury–Wodonga, Gold Coast–Tweed Heads) tags each SA2 with its state.
  const multi = (c.states || []).length > 1;
  const dens = (v) => (v == null || !Number.isFinite(v) ? "–" : v >= 10 ? int(v) : v.toFixed(1));
  const row = (r, k) => `<div class="cv-cr" role="row"${k >= SA2_SHOWN ? " data-ct-more hidden" : ""}>
      <span role="cell" class="cv-cn" title="SA2 ${esc(r[col.geoid])}">${esc(r[col.name])}${multi && r[col.state] ? ` <small class="cv-st">${esc(r[col.state])}</small>` : ""}${bar((r[col.population] || 0) / maxPop, "var(--gold, #c9a45c)")}</span>
      <span role="cell">${r[col.population] != null ? compact(r[col.population]) : "–"}</span><span role="cell">${dens(r[col.density])}</span>
      <span role="cell">${money(r[col.income])}</span></div>`;
  const more = rows.length - Math.min(SA2_SHOWN, rows.length);
  const missing = want.size - rows.length;
  return `<div class="cv-ctable cv-ctable-au" role="table" aria-label="Member SA2 areas of ${esc(c.name)}">
    <div class="cv-cr cv-cr-h" role="row"><span role="columnheader">SA2</span><span role="columnheader">People</span><span role="columnheader" title="People per km² (area includes inland water)">/km²</span><span role="columnheader" title="Median household income per year">Income</span></div>
    ${rows.map(row).join("")}
    ${more ? `<button type="button" class="cv-more" data-ct-all aria-expanded="false">Show all ${rows.length}</button>` : ""}
    ${missing > 0 ? `<p class="muted cv-note">${missing} of the city's ${want.size} SA2 areas are not in the small-area table.</p>` : ""}
    <p class="cv-note">ABS Statistical Areas Level 2 (SA2)${data.vintage ? `: ${esc(fyDash(data.vintage))}` : ""}. People are the estimated resident population; income is the Census median household income per year.</p>
  </div>`;
}

// --- districts -----------------------------------------------------------------------------------------------------
function districts(m) {
  return `
  <section class="cv-sec" id="cv-districts" data-sec="districts" aria-labelledby="cv-h-districts">
    <h3 id="cv-h-districts">${icon("l-developed", "🏙", { size: 15 })}Districts</h3>
    <div data-districts>${districtsHtml(m, undefined, null)}</div>
  </section>`;
}

// --- economy -------------------------------------------------------------------------------------------------------
function economy(m) {
  if (L().region === "au") return auEconomy(m);
  const c = m.city, nat = m.nation, n = nat.nation;
  const r = c.ranks || {};
  const cities = m.cityList;
  const perCap = c.gdp != null && c.population ? c.gdp / c.population : null;
  const usPerCap = n.gdp && n.population ? n.gdp / n.population : null;
  const yields = nat.yields.map((y) => {
    const v = c.yields?.[y.key];
    const rk = r[y.key];
    return `<div class="cv-yield" style="--yc:${esc(y.color)}" title="${esc(y.label)}: ${esc(y.description || "")}">
      <div class="ico">${glyph(y, 20)}</div><div class="val">${yieldValue(y, v)}</div>
      <div class="lbl">${esc(y.key === "gold" ? "GDP" : y.label)}</div>
      ${rk != null ? `<div class="rk">#${rk} <small>of ${countOf(cities, y.key)}</small></div>` : ""}</div>`;
  }).join("");
  const gi = m.gdpInds;
  const maxShare = gi.length ? Math.max(...gi.map((d) => Math.max(d.share, d.natShare))) : 1;
  const gdpRow = (d) => d.undisclosed
    ? `<div class="cv-ind und" title="${esc(L().gdpPublisher)} withholds some ${L().region === "us" ? "county " : ""}figures to protect individual businesses: ${esc(d.missing.map((k) => nat.industries?.[k] || k).join(", ") || "several industries")}. This is the ${L().cityNoun}'s GDP minus every disclosed industry.">
      <span class="cv-ind-ic" style="--bg:${esc(d.color)}">${icon(d.icon, "?", { size: 13 })}</span>
      <span class="cv-ind-n">${esc(d.short)}</span>
      <span class="cv-ind-v">${money(d.value)} <small>${pct(d.share, 0)}</small></span>
      ${bar(d.share / maxShare, "#7c8494", 0)}
    </div>`
    : `<div class="cv-ind" title="${esc(d.label)}: ${money(d.value)} (${pct(d.share)} of the ${L().cityNoun}'s GDP; ${esc(L().short)} ${pct(d.natShare)})${d.estimated ? (L().region === "us" ? ". Includes an estimate for small counties whose figure BEA withholds." : ". Includes an estimate.") : ""}">
      <span class="cv-ind-ic" style="--bg:${esc(d.color)}">${icon(d.icon, "•", { size: 13 })}</span>
      <span class="cv-ind-n">${esc(d.short)}${lqBadge(d.lq)}</span>
      <span class="cv-ind-v">${d.estimated ? "≈" : ""}${money(d.value)} <small>${pct(d.share, 0)}</small></span>
      ${bar(d.share / maxShare, d.lq != null && d.lq >= 1.25 ? "#9fd76a" : "#c9a45c", d.natShare / maxShare)}
    </div>`;
  return `
  <section class="cv-sec" id="cv-economy" data-sec="economy" aria-labelledby="cv-h-economy">
    <h3 id="cv-h-economy">${icon("y-gold", "💰", { size: 15 })}Economy</h3>
    <div class="cv-gdp">
      <div><span class="lbl">GDP${c.gdp_year ? ` (${gdpYearLabel(c.gdp_year)})` : ""}</span><b>${money(c.gdp)}</b>${r.gdp != null ? `<small>#${r.gdp} of ${countOf(cities, "gdp")}</small>` : ""}</div>
      <div><span class="lbl">GDP per person</span><b>${money(perCap)}</b>${
        usPerCap ? `<small class="${perCap >= usPerCap ? "good" : "bad"}">${esc(L().cmp)} ${money(usPerCap)}</small>` : ""}</div>
      <div><span class="lbl">Share of ${L().region === "us" ? "U.S." : `${esc(L().country)}'s`} GDP</span><b>${c.gdp != null && n.gdp ? pct(c.gdp / n.gdp, 2) : "–"}</b><small>${pct(c.population / n.population, 2)} of people</small></div>
    </div>
    <h4 class="cv-h4">Yields <span class="muted">rank among ${esc(L().citiesNoun)}</span></h4>
    <div class="cv-yields">${yields}</div>
    <h4 class="cv-h4">GDP by industry <span class="muted">tick = ${esc(L().adj)} share</span></h4>
    ${gi.length ? `<div class="cv-inds">${gi.slice(0, 8).map(gdpRow).join("")}</div>
      ${gi.length > 8 ? `<details class="cv-more"><summary>All ${gi.length} industries</summary><div class="cv-inds">${gi.slice(8).map(gdpRow).join("")}</div></details>` : ""}`
      : `<p class="muted cv-note">No industry breakdown for this ${L().cityNoun}.</p>`}
    <p class="cv-note">${L().region === "us"
      ? `${esc(nat.gdp_vintage || "BEA GDP by county")}, current dollars, counted where the work is done; shares are of the metro's total GDP. ×N = the industry's share of GDP compared with its share of U.S. GDP.${
        gi.some((d) => d.estimated) ? " ≈ includes an estimate where BEA withholds a small county's figure (its sector total, split in U.S. proportions)." : ""}${
        gi.some((d) => d.undisclosed) ? " Undisclosed = GDP that BEA withholds for confidentiality." : ""}`
      : `${esc(fyDash(nat.gdp_vintage || ""))}, current prices, counted where the work is done; shares are of the ${L().cityNoun}'s total GDP. ×N = the industry's share of GDP compared with its share of ${esc(L().country)}'s GDP.${
        gi.some((d) => d.estimated) ? " ≈ marks an estimate." : ""}${gi.some((d) => d.undisclosed) ? ` Undisclosed = GDP the ${esc(L().gdpPublisher)} withholds for confidentiality.` : ""}`}</p>
  </section>`;
}

// AU (DATA_CONTRACTS.md "AU M3"): GDP is the ABS State Accounts apportioned to the city (≈ where `estimates` says
// so); gdp_by_industry splits it over the 19 ANZSIC divisions plus ownership of dwellings, every row an estimate.
function auEconomy(m) {
  const c = m.city, nat = m.nation, n = nat.nation;
  const r = c.ranks || {};
  const cities = m.cityList;
  const fy = c.gdp_year ? gdpYearLabel(c.gdp_year) : "";
  const perCap = c.gdp != null && c.population ? c.gdp / c.population : null;
  const auPerCap = n.gdp && n.population ? n.gdp / n.population : null;
  const yields = nat.yields.map((y) => {
    const v = c.yields?.[y.key];
    const rk = r[y.key];
    const pre = v != null ? approx(c, `yields.${y.key}`) : "";
    return `<div class="cv-yield" style="--yc:${esc(y.color)}" title="${esc(y.label)}: ${esc(y.description || "")}">
      <div class="ico">${glyph(y, 20)}</div><div class="val">${pre}${yieldValue(y, v)}</div>
      <div class="lbl">${esc(y.key === "gold" ? "GDP" : y.label)}</div>
      ${rk != null ? `<div class="rk">${approx(c, `ranks.${y.key}`)}#${rk} <small>of ${countOf(cities, y.key)}</small></div>` : ""}</div>`;
  }).join("");
  const gi = m.gdpInds;
  const maxShare = gi.length ? Math.max(...gi.map((d) => Math.max(d.share, d.natShare))) : 1;
  const gdpRow = (d) => `<div class="cv-ind" title="${esc(d.label)}: ${d.estimated ? "≈ " : ""}${money(d.value)} (${pct(d.share)} of the city's GDP; ${esc(L().short)} ${pct(d.natShare)})${d.lq != null ? `, ${d.lq.toFixed(2)}× ${esc(L().short)}'s share` : ""}${d.estimated ? ". An estimate: apportioned from the state's figure." : ""}">
      <span class="cv-ind-ic" style="--bg:${esc(d.color)}">${icon(d.icon, "•", { size: 13 })}</span>
      <span class="cv-ind-n">${esc(d.short)}${lqBadge(d.lq)}</span>
      <span class="cv-ind-v">${d.estimated ? "≈" : ""}${money(d.value)} <small>${pct(d.share, 0)}</small></span>
      ${bar(d.share / maxShare, d.lq != null && d.lq >= 1.25 ? "#9fd76a" : "#c9a45c", d.natShare / maxShare)}
    </div>`;
  const gAp = c.gdp != null ? approx(c, "gdp") : "";
  const anyEst = gi.some((d) => d.estimated);
  return `
  <section class="cv-sec" id="cv-economy" data-sec="economy" aria-labelledby="cv-h-economy">
    <h3 id="cv-h-economy">${icon("y-gold", "💰", { size: 15 })}Economy</h3>
    <div class="cv-gdp">
      <div><span class="lbl">GDP${fy ? ` (${fy})` : ""}</span><b>${gAp}${money(c.gdp)}</b>${r.gdp != null ? `<small>${approx(c, "ranks.gdp")}#${r.gdp} of ${countOf(cities, "gdp")}</small>` : ""}</div>
      <div><span class="lbl">GDP per person</span><b>${perCap != null ? approx(c, "gdp_per_capita") : ""}${money(perCap)}</b>${
        auPerCap && perCap != null ? `<small class="${perCap >= auPerCap ? "good" : "bad"}">${esc(L().cmp)} ${money(auPerCap)}</small>` : ""}</div>
      <div><span class="lbl">Share of ${esc(L().country)}'s GDP</span><b>${c.gdp != null && n.gdp ? `${approx(c, "gdp_share")}${pct(c.gdp / n.gdp, 2)}` : "–"}</b><small>${pct(c.population / n.population, 2)} of people</small></div>
    </div>
    <h4 class="cv-h4">Yields <span class="muted">rank among ${esc(L().citiesNoun)}</span></h4>
    <div class="cv-yields">${yields}</div>
    <h4 class="cv-h4">GDP by industry <span class="muted">×${esc(L().cmp)} vs ${esc(L().adj)} share · tick = ${esc(L().adj)} share</span></h4>
    ${gi.length ? `<div class="cv-inds">${gi.slice(0, 8).map(gdpRow).join("")}</div>
      ${gi.length > 8 ? `<details class="cv-more"><summary>All ${gi.length} industries</summary><div class="cv-inds">${gi.slice(8).map(gdpRow).join("")}</div></details>` : ""}`
      : `<p class="muted cv-note">GDP by industry is not in this data build yet.</p>`}
    <p class="cv-note">${gi.length && anyEst ? `<b>≈ apportioned from State Accounts${fy ? ` ${esc(fy)}` : ""}</b>: each industry's share of the state's output, split by the city's share of the state's jobs in that industry (ownership of dwellings by its share of residents). ` : ""}${
      nat.gdp_vintage ? `${esc(fyDash(nat.gdp_vintage))}. ` : ""}Counted where the work is done; shares are of the city's total GDP.
      ×N = the industry's share of the city's GDP compared with its share of ${esc(L().country)}'s GDP. Because the
      output is split by jobs, ×${esc(L().short)} here largely mirrors the Workforce tab's job shares; it is not a separate
      measure of productivity. The method is in the Almanac (Yields).</p>
  </section>`;
}

// --- workforce -----------------------------------------------------------------------------------------------------
function workforce(m) {
  const au = L().region === "au";
  const cards = m.inds.map((d) => {
    const spec = d.lq != null && d.lq >= 1.25;
    return `<div class="cv-bld${spec ? " spec" : ""}" title="${esc(d.label)}: ${int(d.jobs)} residents work here (${pct(d.share)}; ${esc(L().short)} ${pct(d.natShare)})">
      ${medallion(d.icon, "•", d.color, 17)}
      <div class="cv-bld-t"><span class="cv-bld-n">${esc(d.short)}</span>
        <span class="cv-bld-v">${compact(d.jobs)} <small>${pct(d.share, 1)}</small></span>${
        au ? `<span class="cv-bld-pow" data-pow="${esc(d.key)}" hidden></span>` : ""}</div>
      ${lqBadge(d.lq)}
    </div>`;
  }).join("");
  return `
  <section class="cv-sec" id="cv-workforce" data-sec="workforce" aria-labelledby="cv-h-workforce">
    <h3 id="cv-h-workforce">${icon("y-production", "⚙️", { size: 15 })}Workforce</h3>
    <p class="cv-lead">${m.inds.length ? `Where the ${L().cityNoun}'s ${int(m.city.employed)} employed residents work, by industry. <span class="cv-lq hi">×N</span> compares an industry's share of jobs with its ${esc(L().adj)} share.` : `Jobs by industry are not in this data build for this ${L().cityNoun}.`}</p>
    <div class="cv-blds">${cards || `<p class="muted cv-note">No industry data.</p>`}</div>
    <p class="cv-note">${L().region === "us"
      ? `${esc(m.nation.vintage)}, table C24030 (where residents work, by where they live). The map's districts come from jobs counted where the employers are (BLS QCEW): see Districts.`
      : `${esc(m.nation.vintage)}: residents' industry of employment (ANZSIC divisions), counted where they live.<span data-pow-note hidden> <b>Located here</b> = jobs counted at a workplace in the city, whoever fills them (Census place of work; the Districts use these).</span>`}</p>
  </section>`;
}

// --- resources -----------------------------------------------------------------------------------------------------
// AU M3: an item whose `estimates` list is non-empty (LNG plants placed by hand) is marked ≈.
// `estimates` names the estimated parts: "point" (placed by hand) marks the name, "value" the value.
const siteEst = (it, part) => Array.isArray(it?.estimates) && it.estimates.includes(part);
const siteEstimated = (it) => siteEst(it, "point");
function resources(m) {
  const list = m.sites.map((s, k) => {
    const t = s.type;
    const val = resourceValue(s.item, t, compact);
    const est = siteEstimated(s.item);
    return `<button type="button" class="cv-site" data-site="${k}" title="Fly to ${esc(s.item.name)}${est ? " (≈ position placed by hand)" : ""}">
      <span class="cv-med" style="--bg:${esc(t?.color || "#3a4a5e")}">${glyph(t, 16)}</span>
      <span class="cv-site-t"><b>${est ? "≈ " : ""}${esc(s.item.name)}</b><small>${esc(t?.name || s.item.type)}${s.item.state ? ` · ${esc(s.item.state)}` : ""}${s.item.operator ? ` · ${esc(s.item.operator)}` : ""}</small>
        ${s.item.detail ? `<small class="cv-site-d">${esc(s.item.detail)}</small>` : ""}
        ${s.item.data_note ? `<small class="cv-site-d cv-site-note">≈ ${esc(s.item.data_note)}</small>` : ""}</span>
      <span class="cv-site-v">${val && siteEst(s.item, "value") ? "≈" : ""}${esc(val || (t?.threshold?.per === "operating" || s.item.curated ? "operating" : ""))}${
        val && s.item.value_year != null ? `<small>${esc(String(s.item.value_year))}</small>` : ""}<i aria-hidden="true">›</i></span>
    </button>`;
  }).join("");
  const cats = {};
  for (const s of m.sites) cats[s.type?.category || "other"] = (cats[s.type?.category || "other"] || 0) + 1;
  const mw = m.sites.filter((s) => s.type?.unit === "MW").reduce((a, s) => a + (s.item.value || 0), 0);
  const summary = m.sites.length
    ? `<p class="cv-lead">${m.sites.length} mapped site${m.sites.length === 1 ? "" : "s"}${
      mw ? ` · ${mw >= 1000 ? `${(mw / 1000).toFixed(1)} GW` : `${Math.round(mw)} MW`} of mapped generating capacity` : ""}. Click one to fly there.</p>`
    : `<p class="muted cv-note">No mapped resource sites in this ${L().cityNoun}. Only large sites are mapped (each type has a size threshold).</p>`;
  return `
  <section class="cv-sec" id="cv-resources" data-sec="resources" aria-labelledby="cv-h-resources">
    <h3 id="cv-h-resources">${icon("resources", "⛏️", { size: 15 })}Resources</h3>
    ${summary}
    <div class="cv-sites">${list}</div>
    ${m.sites.length ? `<p class="cv-note">${L().region === "au"
      ? `Sites on the city's footprint hexes. Mapped sites only (each type has a threshold, listed in the Almanac under Resources), not the city's full capacity. Values are as the source publishes them, for the year shown.${
        m.sites.some((s) => s.item.value_text || /class/i.test(s.type?.unit || "")) ? " A mineral site's value is its resource size class, not a yearly output, so it is never added up." : ""}${
        m.sites.some((s) => siteEstimated(s.item)) ? " ≈ = the site's position is placed by hand (an estimate)." : ""}`
      : `Sites whose hex centre lies in one of the ${L().cityNoun}'s ${esc(L().smallAreas)}. Mapped sites only, not the ${L().cityNoun}'s full capacity.`}</p>` : ""}
  </section>`;
}

// --- compare -------------------------------------------------------------------------------------------------------
const COMPARE = {
  size: [
    ["Population", (c) => c.population, (v) => popShort(v)],
    ["GDP / person", (c) => (c.gdp != null && c.population ? c.gdp / c.population : null), money, "gdp_per_capita"],
    ["Income", (c) => c.median_income, money],
    ["Growth", (c) => (Number.isFinite(c.growth) ? c.growth : null), (v) => signed(v)],
  ],
  housing: [
    ["Home value", (c) => c.home_value, money],
    ["Rent / mo", (c) => c.median_rent, dollars],
    ["Rent burden", (c) => c.rent_burden, (v) => pct(v, 0)],
    ["Jobless", (c) => c.unemployment, (v) => pct(v)],
  ],
};

export function compareTable(m, set = "size") {
  const rows = [m.city, ...m.peers];
  const cols = COMPARE[set] || COMPARE.size;
  const max = cols.map(([, f]) => Math.max(...rows.map((c) => Math.abs(f(c) ?? 0))) || 1);
  return `<div class="cv-cmp" role="table" aria-label="${esc(m.city.name)} and its peers">
    <div class="cv-cmp-r cv-cmp-h" role="row"><span role="columnheader">${L().region === "au" ? "City" : "Metro"}</span>${cols.map(([l]) => `<span role="columnheader">${esc(l)}</span>`).join("")}</div>
    ${rows.map((c, k) => `<div class="cv-cmp-r${k === 0 ? " me" : ""}" role="row">
      <span role="cell">${k === 0 ? `<b class="cv-cmp-n">${esc(c.name)}</b>` : `<button type="button" class="cv-cmp-n" data-peer="${esc(c.id)}" title="Open ${esc(c.full || c.name)} in the City View">${esc(c.name)}</button>`}<small>${esc((c.states || []).join("–"))}</small></span>
      ${cols.map(([, f, fmt, estPath], j) => {
        const v = f(c);
        const pre = v != null && estPath ? approx(c, estPath) : "";
        const col = v != null && v < 0 ? "#f08a6a" : k === 0 ? "#ecd08e" : "#8fa6bd";
        return `<span role="cell"><em>${v == null ? "–" : pre + esc(fmt(v))}</em>${bar(v == null ? 0 : Math.abs(v) / max[j], col)}</span>`;
      }).join("")}
    </div>`).join("")}
  </div>`;
}

function compare(m) {
  return `
  <section class="cv-sec" id="cv-compare" data-sec="compare" aria-labelledby="cv-h-compare">
    <h3 id="cv-h-compare">${icon("layers", "⚖️", { size: 15 })}Compare</h3>
    <p class="cv-lead">The ${m.peers.length} ${L().region === "au" ? "cities" : "metros"} closest in population. Click one to open it.${
      L().region === "au" ? " ≈ marks an estimate; a city with no published house price shows –." : ""}</p>
    <div class="cv-seg" role="group" aria-label="Metrics">
      <button type="button" data-set="size" aria-pressed="true">Size &amp; wealth</button>
      <button type="button" data-set="housing" aria-pressed="false">Housing &amp; jobs</button>
    </div>
    <div data-compare>${compareTable(m, "size")}</div>
  </section>`;
}

function footer(m) {
  const nat = m.nation;
  if (L().region === "au") {
    const gold = nat.yields?.find((y) => y.key === "gold");
    return `<div class="cv-foot">Sources: ABS ${esc(nat.vintage)}${nat.gdp_vintage ? `; GDP: ${esc(fyDash(nat.gdp_vintage))}` : ""}.${
      hasEstimates(m.city) ? ` <span title="${esc(gold?.description || "")}">≈ = estimate: the ABS publishes no GDP for cities; the method is in the Almanac (Yields).</span>` : ""}
      Ranks are among all ${m.cityList.length} cities on the map. <a href="#" data-pedia>Almanac ›</a></div>`;
  }
  return `<div class="cv-foot">Sources: ${esc(nat.vintage)}${nat.gdp_vintage ? `; GDP: ${esc(nat.gdp_vintage)}` : ""}; Census population
    estimates; ACS 5-year county estimates; EIA, MSHA and USGS sites. Ranks are among all ${m.cityList.length} metro and micro areas on the map.
    <a href="#" data-pedia>Almanac ›</a></div>`;
}

// AU Workforce: the place-of-work count of the same 19 divisions (districts.json `divisions`), beside each card.
function fillPlaceOfWork(el, div) {
  if (!div || typeof div !== "object") return;
  let any = false;
  el.querySelectorAll("[data-pow]").forEach((s) => {
    const v = div[s.dataset.pow]?.[0];
    if (!Number.isFinite(v)) return;
    s.textContent = `${compact(v)} located here`;
    s.title = `${int(v)} jobs counted at a workplace in the city (Census place of work)`;
    s.hidden = false;
    any = true;
  });
  const note = el.querySelector("[data-pow-note]");
  if (note && any) note.hidden = false;
}

/**
 * Fill the dock. handlers: {onClose, onState(idx), onPeer(id), onSite(site), onSiteHover(site|null), onPedia,
 * loadCounties() → Promise<counties.json|null>, loadData(name) → Promise<data|null>, onDistricts(list)} (the
 * metro's districts once districts.json is in, for the map plaques).
 */
/**
 * Scrolls the dock to a section (its tab id, e.g. "districts"). Citizens and districts arrive later and change the
 * heights above, so the section is re-aligned as they do, for up to 4 s or until the user scrolls themselves.
 */
export function goToSection(el, id) {
  const sec = el?.querySelector(`[data-sec="${id}"]`);
  if (!sec) return false;
  const align = () => {
    const nav = el.querySelector(".cv-tabs");
    el.scrollTop = Math.max(0, sec.offsetTop - (nav?.offsetHeight || 0) - 4);
    el.onscroll?.(); // the tab spy (a scroll event is not always sent for a programmatic jump)
  };
  align();
  let ro = null;
  const stop = () => {
    ro?.disconnect();
    ro = null;
    for (const t of ["wheel", "touchstart", "keydown", "pointerdown"]) el.removeEventListener(t, stop);
  };
  for (const t of ["wheel", "touchstart", "keydown", "pointerdown"]) el.addEventListener(t, stop, { passive: true });
  if (typeof ResizeObserver === "function") {
    ro = new ResizeObserver(() => { if (sec.isConnected) align(); else stop(); });
    for (const c of el.children) ro.observe(c);
  }
  setTimeout(stop, 4000);
  return true;
}

export function render(el, m, h) {
  el.classList.add("cv-dock");
  el.style.setProperty("--sc", css(m.stateRGB));
  const sec = { districts, economy, workforce, resources };
  el.innerHTML = header(m) + citizens(m) + ["districts", "economy", "workforce", "resources"].map((id) => sec[id](m)).join("")
    + compare(m) + footer(m);
  el.scrollTop = 0;

  el.querySelector("[data-close]").onclick = () => h.onClose();
  el.querySelectorAll("[data-state]").forEach((b) => (b.onclick = () => h.onState(+b.dataset.state)));
  el.querySelector("[data-pedia]").onclick = (e) => { e.preventDefault(); h.onPedia(); };

  // Sites: hover lights the hex on the map, click flies there.
  el.querySelectorAll("[data-site]").forEach((b) => {
    const s = m.sites[+b.dataset.site];
    b.onclick = () => h.onSite(s);
    b.onmouseenter = b.onfocus = () => h.onSiteHover(s);
    b.onmouseleave = b.onblur = () => h.onSiteHover(null);
  });

  // Compare: metric sets and peer links (delegated, the table is re-rendered).
  const cmp = el.querySelector("[data-compare]");
  el.querySelectorAll("[data-set]").forEach((b) => (b.onclick = () => {
    el.querySelectorAll("[data-set]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    cmp.innerHTML = compareTable(m, b.dataset.set);
  }));
  cmp.addEventListener("click", (e) => {
    const b = e.target.closest("[data-peer]");
    if (b) h.onPeer(b.dataset.peer);
  });

  // Tabs scroll to their section; the active tab follows the scroll position.
  const nav = el.querySelector(".cv-tabs");
  const tabs = [...el.querySelectorAll("[data-tab]")];
  const secs = tabs.map((t) => el.querySelector(`[data-sec="${t.dataset.tab}"]`));
  // They are section links (scroll-spy), not ARIA tabs: the active one carries aria-current, and a click moves keyboard
  // and screen-reader focus to the section it scrolls to.
  tabs.forEach((t, k) => (t.onclick = () => {
    const top = secs[k].offsetTop - nav.offsetHeight - 4;
    el.scrollTo({ top, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    if (!secs[k].hasAttribute("tabindex")) secs[k].setAttribute("tabindex", "-1");
    secs[k].focus({ preventScroll: true });
  }));
  const spy = () => {
    const y = el.scrollTop + nav.offsetHeight + 24;
    let k = 0;
    secs.forEach((s, j) => { if (s.offsetTop <= y) k = j; });
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 4) k = secs.length - 1;
    tabs.forEach((t, j) => {
      t.classList.toggle("on", j === k);
      if (j === k) t.setAttribute("aria-current", "location");
      else t.removeAttribute("aria-current");
    });
  };
  el.onscroll = spy;
  spy();

  // Citizens and districts arrive with their files (each loaded once, on demand).
  const czHost = el.querySelector("[data-citizens]");
  Promise.resolve(h.loadData?.("citizens")).then((data) => {
    if (!czHost.isConnected) return;
    czHost.innerHTML = citizensHtml(m, data ?? null);
    mountCitizens(czHost, m, data);
  }, () => { if (czHost.isConnected) czHost.innerHTML = citizensHtml(m, null); });
  const dHost = el.querySelector("[data-districts]");
  const typeSlot = el.querySelector("[data-ctype]");
  if (dHost) Promise.all([h.loadData?.("districts"), Promise.resolve(h.loadData?.("military")).catch(() => null)]).then(([dd, mil]) => {
    if (!dHost.isConnected) return;
    dHost.innerHTML = districtsHtml(m, dd ?? null, mil ?? null);
    typeSlot.innerHTML = badgeHtml(m, dd ?? null);
    fillPlaceOfWork(el, dd?.cities?.[m.city.id]?.divisions);
    h.onDistricts?.(dd ? cityDistricts(dd, mil, m.city.id) : []);
  }, () => { if (dHost.isConnected) dHost.innerHTML = districtsHtml(m, null, null); });

  // Member counties arrive with counties.json (loaded once, on demand).
  const host = el.querySelector("[data-counties]");
  Promise.resolve(h.loadCounties()).then((data) => {
    if (!host.isConnected) return;
    host.innerHTML = countiesTable(m, data);
    const all = host.querySelector("[data-ct-all]");
    if (all) all.onclick = () => {
      const open = all.getAttribute("aria-expanded") !== "true";
      host.querySelectorAll("[data-ct-more]").forEach((r) => (r.hidden = !open));
      all.setAttribute("aria-expanded", String(open));
      all.textContent = open ? "Show fewer" : `Show all ${host.querySelectorAll(".cv-cr:not(.cv-cr-h)").length}`;
    };
  }, () => { if (host.isConnected) host.innerHTML = `<p class="muted cv-note">${L().region === "au" ? "The SA2 table" : "County table"} not available.</p>`; });
}
