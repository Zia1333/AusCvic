import { css } from "../color.js";
import { esc, popShort, pct } from "../format.js";
import { isCapital } from "../world.js";
import { yieldGrid, amenities, industries, gdpRow, popLine, growthSpan, showPanel } from "./infoPanel.js";
import { fyDash, L, landKeys, landLabel, landColor, landSource } from "../app/locale.js";

const fin = Number.isFinite;

/**
 * Opens the panel for state `idx` (index into world.json states / states.json).
 * ctx: {w, nation, states (states.json or null), cities, sources (sources.json or null), onClose, onPedia, onCity(city)}
 *
 * Every statistic may be null (the AU build has none until M1): a null shows as "–" or is left out with a note
 * naming the pending source (nation.json `vintage`), never as 0, NaN or "undefined".
 */
export function openStatePanel(idx, ctx) {
  const { w, nation } = ctx;
  const n = nation.nation || {};
  const geo = w.raw.states[idx] || {};
  // states.json is in the same order as world.json states; fall back to matching by fips.
  let st = ctx.states?.[idx];
  if (st && geo.fips && st.fips && st.fips !== geo.fips) st = ctx.states.find((s) => s.fips === geo.fips);
  st = st || { ...geo };
  const name = st.name || geo.name || "State";
  const abbr = st.abbr || geo.abbr || "";
  const count = ctx.states?.length || w.raw.states.length;
  const loc = L();
  const kind = loc.stateKind(name);

  const cities = (ctx.cities || []).filter((c) => (c.states || []).includes(abbr)).slice(0, 8);
  const cityRows = cities.length
    ? `<div class="city-list">${cities
        .map((c) => {
          const multi = (c.states || []).length > 1 ? `<span class="muted"> · ${esc(c.states.join("–"))}</span>` : "";
          return `<button class="city-row" data-city="${esc(c.id)}" title="${esc(c.full || c.name)}">
            <span class="cr-name">${isCapital(c) ? "★ " : ""}${esc(c.name)}${multi}</span>
            <span class="cr-pop">${popShort(c.population)}</span><span class="cr-go" aria-hidden="true">›</span></button>`;
        })
        .join("")}</div>`
    : (ctx.cities || []).length
      ? `<p class="muted">No ${loc.region === "au" ? "cities" : "metro or micro areas"} in this ${esc(kind.toLowerCase())}'s data.</p>`
      : `<p class="muted">No cities in this data build yet.${loc.region === "au" ? " Greater Capital City areas and Significant Urban Areas arrive in milestone M1." : ""}</p>`;

  // What this build actually holds for the state.
  const hasYields = !!st.yields && Object.values(st.yields).some(fin);
  const hasPop = fin(st.population);
  const hasHousing = ["unemployment", "median_income", "home_value", "median_rent", "rent_burden"].some((k) => fin(st[k])) || fin(st.gdp);
  const hasJobs = !!st.jobs && Object.values(st.jobs).some((v) => fin(v) && v > 0);
  const hasStats = hasYields || hasPop || hasHousing || hasJobs;
  const pending = nation.vintage ? `Coming with ${esc(nation.vintage)}.` : "Not in this data build.";

  // Land cover (states.json `land`, 0..1 shares of the AU `pct` keys; DEA Land Cover in AU): real data even in M0.
  const keys = landKeys(st.land);
  const src = (ctx.sources || []).find((s) => s.id === landSource());
  const landHtml = st.land && keys.length && loc.region === "au"
    ? `<div class="land-bars">${keys
        .map((k) => ({ k, v: st.land[k] }))
        .filter((x) => fin(x.v) && x.v > 0) // a 0 share (no such cover) adds nothing to the list
        .sort((a, b) => b.v - a.v)
        .map(({ k, v }) => `<div class="ind" title="${esc(landLabel(k))}: ${pct(v)} of the land">
          <span aria-hidden="true"><i class="swatch" style="background:${esc(landColor(k))}"></i></span>
          <span>${esc(landLabel(k))}</span><span class="n">${pct(v, v < 0.01 && v > 0 ? 1 : 0)}</span>
          <div class="bar"><i style="width:${Math.max(0, Math.min(100, v * 100)).toFixed(1)}%;background:${esc(landColor(k))}"></i></div></div>`)
        .join("")}</div>${src ? `<p class="muted small">Mean over the ${esc(kind.toLowerCase())}'s hexes · ${esc(src.title)}. The rest is bare ground or unclassified.</p>` : ""}`
    : "";

  const code = geo.fips ? ` · ${esc(loc.stateCode)} ${esc(geo.fips)}` : "";
  const rankNote = loc.region === "au"
    ? `Ranks are among the ${count} ${loc.statesNoun} (1 = largest).`
    : `Ranks are among the ${count} mapped states + DC (1 = largest).`;
  // AU: the Labour Force rate is credited when the panel shows it (states.json unemployment_latest.source, an id).
  const lf = loc.region === "au" && st.unemployment_latest?.source
    ? (ctx.sources || []).find((s) => s.id === st.unemployment_latest.source) : null;
  const foot = hasStats
    ? `Source: ${esc(nation.vintage)}${nation.gdp_vintage ? `; GDP: ${esc(fyDash(nation.gdp_vintage))}` : ""}${lf ? `; latest unemployment: ${esc(lf.title)}` : ""}. ${rankNote}${
      loc.region === "au" ? ` Census figures are for ${esc(String(nation.census_year || 2021))}; population is the ERP.` : ""}`
    : `Statistics: ${esc(nation.vintage || "not in this data build")}.${src ? ` Land cover: ${esc(src.vintage || src.title)}.` : ""}`;

  showPanel({
    kind: "state",
    kindLabel: kind,
    stripe: css(w.stateColor[idx] || [190, 190, 190]),
    title: name,
    sub: `${esc(abbr)}${code}`,
    headExtra: hasPop ? popLine(st, growthSpan(st, n)) : "",
    sections: [
      hasYields
        ? { title: `Yields · rank among ${esc(loc.statesNoun)}`, html: `<div class="yield-grid">${yieldGrid(nation, st.yields, st.ranks, count, st, loc.region === "au" ? loc.statesNoun : undefined)}</div>` }
        : st.yields && { title: "Yields", html: `<div class="yield-grid">${yieldGrid(nation, st.yields, null, count)}</div><p class="muted">${pending}</p>` },
      hasHousing && { title: "Amenities &amp; Housing", html: amenities(st, n, "state") + gdpRow(st) },
      hasJobs && { title: "Top industries · where people work", html: industries(st, nation, 8) },
      !hasStats && !st.yields && { title: "Statistics", html: `<p class="muted">Population, yields, housing and industries: ${pending}</p>` },
      landHtml && { title: "Land cover", html: landHtml },
      { title: "Biggest cities", html: cityRows },
    ],
    foot,
    onClose: ctx.onClose,
    onPedia: ctx.onPedia,
    wire(panel) {
      panel.querySelectorAll("[data-city]").forEach((b) => {
        b.onclick = () => {
          const c = ctx.cities.find((x) => x.id === b.dataset.city);
          if (c) ctx.onCity(c);
        };
      });
    },
  });
}
