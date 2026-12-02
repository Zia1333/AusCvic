// Helpers shared by the Australian advisor views: map colourings built from the data model, "vs Australia" text,
// estimate marks and the city / state level switch.
import { esc, fin, quantile } from "../../core/util.js";
import { fmtValue } from "../../core/fmt.js";
import { rowsHighlight } from "../../core/data.js";

export { approxOf } from "../../core/dataAu.js";

const GROWTH_RAMP = ["#7a1f2b", "#c2463d", "#e8a07a", "#efe6d2", "#8fcbb8", "#2e9c8a", "#0f5e57"];
export const SEQ_RAMP = ["#0a1a33", "#173a6b", "#2f63a8", "#4f93d6", "#8cc2ee", "#e4f3ff"];
const cache = new WeakMap();
const memo = (data, key, make) => {
  let m = cache.get(data);
  if (!m) cache.set(data, (m = new Map()));
  if (!m.has(key)) m.set(key, make());
  return m.get(key);
};
const robust = (vals, q = 0.02) => {
  const s = vals.filter(fin).sort((a, b) => a - b);
  return s.length ? [quantile(s, q), quantile(s, 1 - q)] : [0, 1];
};

/**
 * A row value of a level as a map lens: by state (every hex its owner's value) or by city (the footprint hexes;
 * other hexes grey). opts: {name, format, unit, ramp, domain, description, source, higher_is, group, emoji, diverging}
 */
export function levelLens(data, level, key, opts = {}) {
  return memo(data, `au-${level}-${key}`, () => {
    const app = data.app, n = app.w.grid.size, owner = app.w.raw.owner;
    const lv = data.levels[level];
    const values = new Array(n).fill(null);
    if (level === "states") {
      for (let i = 0; i < n; i++) if (owner[i] >= 0) { const v = lv.rows[owner[i]]?.v[key]; if (fin(v)) values[i] = v; }
    } else {
      for (const r of lv.rows) for (const c of data.cityCells(r.ref)) if (owner[c] >= 0 && fin(r.v[key])) values[c] = r.v[key];
    }
    const vals = lv.rows.map((r) => r.v[key]);
    let domain = opts.domain || robust(vals, level === "states" ? 0 : 0.03);
    if (opts.diverging) {
      const s = vals.filter(fin).map(Math.abs).sort((a, b) => a - b);
      const m = Math.max(0.005, Math.round((quantile(s, 0.97) ?? 0.05) * 200) / 200);
      domain = [-m, m];
    }
    const f = lv.field(key);
    return {
      id: `adv-au-${level === "metros" ? "cities" : level}-${key}`, group: opts.group || "people", name: opts.name || f?.label || key,
      icon: "layers", emoji: opts.emoji || "🗺️", unit: opts.unit || f?.unit || "", format: opts.format || (f?.format === "signed" ? "pct" : f?.format === "money" ? "usd" : f?.format) || "float",
      scale: "linear", domain, ramp: opts.ramp || (opts.diverging ? GROWTH_RAMP : SEQ_RAMP), higher_is: opts.higher_is || f?.higher_is || "neutral",
      source: opts.source || f?.source || "", description: opts.description || f?.description || "",
      values,
    };
  });
}

/** Population growth per hex, by city (other hexes grey) or by state. */
export function growthLensAU(data, level = "metros") {
  return levelLens(data, level, "growth", {
    name: level === "states" ? "Growth by state and territory" : "Growth by city", diverging: true, format: "pct",
    description: `ERP change ${data.growthYears} (ABS Regional population), ${level === "states" ? "by state and territory" : "by city; grey hexes lie outside the cities"}.`,
  });
}

/** "vs Australia" text for a value against the national one. */
export function vsAU(format, v, nat) {
  if (!fin(v) || !fin(nat)) return "";
  return `Australia ${fmtValue(format, nat)}`;
}

/** Table/bar hover options for a level (highlight the row on the map). */
export const hoverRow = (link, level) => (r) => link.hover(r ? rowsHighlight(level, [r.row || r]) : null);

/** Name cell html with its state. */
export const nameHtml = (r) => `${esc(r.name)}${r.sub ? ` <span class="sub">${esc(r.sub)}</span>` : ""}`;

/** Text with a ≈ prefix when the row's value is an estimate. */
export const ax = (r, key, text) => `${r?.est?.has(key) && text !== "–" ? "≈ " : ""}${text}`;

/** How a city/state measure was obtained: the Census figure, or (≈) a hex average where it is missing. */
export function sourceNote(data, key) {
  const rows = [...data.levels.states.rows, ...data.levels.metros.rows].filter((r) => Number.isFinite(r.v[key]));
  const est = rows.filter((r) => r.est?.has(key)).length;
  if (!est) return "Each city, state and territory shows its own Census figure.";
  if (est === rows.length) return "≈ States and cities are hex averages: their hexes weighted by residents, not ABS figures.";
  return "Cities, states and territories show their own Census figure; ≈ marks a hex average where none is published.";
}
