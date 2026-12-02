import { css } from "../color.js";
import { esc } from "../format.js";
import { isCapital } from "../world.js";
import { yieldGrid, amenities, industries, gdpRow, popLine, growthSpan, showPanel, hidePanel } from "./infoPanel.js";
import { L, cityOfficial, fyDash } from "../app/locale.js";
import { hasEstimates } from "../app/estimates.js";

/**
 * ctx: {w, nation, onClose, onPedia, onState(stateIndex)}
 */
export function openCityPanel(city, ctx) {
  const { w, nation } = ctx;
  const n = nation.nation;
  const owner = city.cell != null ? w.raw.owner[city.cell] : -1;
  const col = css(w.stateColor[owner] || [190, 190, 190]);

  // The city's states as links to their state panels.
  const states = (city.states || [])
    .map((abbr) => ({ abbr, i: w.raw.states.findIndex((s) => s.abbr === abbr) }))
    .map(({ abbr, i }) => (i >= 0 && ctx.onState
      ? `<button class="chip" data-state="${i}" title="Open ${esc(w.raw.states[i].name)}">${esc(abbr)}</button>`
      : `<span class="chip">${esc(abbr)}</span>`))
    .join("");

  const growth = growthSpan(city, n);
  const au = L().region === "au";
  // AU: GDP is an estimate for most cities (≈, the record's `estimates`); the method is the Gold yield's description.
  const goldDesc = nation.yields?.find((y) => y.key === "gold")?.description || "";
  const foot = au
    ? `Source: ABS ${esc(nation.vintage)}${nation.gdp_vintage ? `; GDP: ${esc(fyDash(nation.gdp_vintage))}` : ""}.${
      hasEstimates(city) ? ` <span title="${esc(goldDesc)}">≈ = estimate: the ABS publishes no GDP for cities.</span>` : ""}
      Green ×N = this industry's share of jobs is N× the ${esc(L().short)} share.`
    : `Source: ${esc(nation.vintage)} (tables C24030, B19025, B19013, B25064, B25077, B23025)${nation.gdp_vintage ? `; GDP: ${esc(nation.gdp_vintage)}` : ""}.
      Green ×N = this industry's share of jobs is N× the U.S. share.`;

  showPanel({
    kind: "city",
    stripe: col,
    kindLabel: au ? L().cityKind(city) : undefined,
    title: city.name,
    titleHtml: `${isCapital(city) ? `<span class="cap" title="National capital">★</span> ` : ""}${esc(city.name)}`,
    sub: `<span title="${esc(city.full || "")}">${esc(cityOfficial(city))}</span>${states ? `<div class="chips">${states}</div>` : ""}`,
    headExtra: popLine(city, growth),
    sections: [
      { title: "Yields", html: `<div class="yield-grid">${yieldGrid(nation, city.yields, null, 0, city)}</div>` },
      { title: "Amenities &amp; Housing", html: amenities(city, n, "city") + gdpRow(city) },
      // AU: residents' industries (Census, by where they live); the City View's Districts come later (M3).
      { title: au ? "Industries · where residents work" : "Districts · where people work", html: industries(city, nation) },
    ],
    foot,
    onClose: ctx.onClose,
    onPedia: ctx.onPedia,
    wire(panel) {
      panel.querySelectorAll("[data-state]").forEach((b) => (b.onclick = () => ctx.onState(+b.dataset.state)));
    },
  });
}

export const closeCityPanel = hidePanel;
