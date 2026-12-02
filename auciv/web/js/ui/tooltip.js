import { esc, int, popShort, compact } from "../format.js";
import { lensValueText, nationalText } from "./lenses.js";
import { glyph } from "./icon.js";
import { FOREIGN } from "../world.js";
import { cityOfficial } from "../app/locale.js";

const el = () => document.getElementById("tooltip");

const nameOf = (table, id) => table.find((t) => t.id === id)?.name;

// The residents line (AU M2) reads lenses.json `residents` and the `density` lens from the world: `w.residents` and
// `w.lensById`, which world.js attachLensData sets once at load (main.js, au-map-renderer). Without them (no M2
// data) the line is simply left out.

// Residents to 2 significant figures (nearest 10 under 1,000), as DATA_CONTRACTS.md "Hex tooltip (AU)" says.
function residentsText(n) {
  if (n === 0) return "no residents (ERP 0)";
  const r = n < 1000 ? Math.round(n / 10) * 10 : +n.toPrecision(2);
  return `≈ ${Math.max(r, 10).toLocaleString("en-US")} residents`;
}
// People per km² in full ("1,541 /km²", "7.4 /km²", "0.34 /km²"), not the legend's compact "1.5K".
function densityText(v) {
  const a = Math.abs(v);
  const num = a >= 10 ? Math.round(v).toLocaleString("en-US") : a >= 1 ? v.toFixed(1) : String(+v.toPrecision(2));
  return `≈ ${num} people/km²`;
}

// AU M3 resources (DATA_CONTRACTS.md "AU M3" resources.json): an item with `value_year` or a type with `threshold`.
// Each site shows its type, value with unit and year, operator, and the type's threshold text (once per type).
const isAuResource = (it, t) => it && ("value_year" in it || !!t?.threshold);
function resNum(v) {
  if (v == null || !Number.isFinite(v)) return null;
  const a = Math.abs(v);
  return a >= 1e6 ? compact(v) : a >= 100 || Number.isInteger(v) ? int(v) : String(+v.toFixed(1));
}
function auResourceLines(res, typeById) {
  const out = [];
  const seen = new Set();
  for (const it of res.slice(0, 3)) {
    const t = typeById.get(it.type) || {};
    // `estimates` names the estimated parts (DATA_CONTRACTS.md "AU M3"): "point" (placed by hand), "value", "status".
    const ests = Array.isArray(it.estimates) ? it.estimates : [];
    const est = ests.includes("point");
    out.push(`<span class="tt-ic" style="color:${esc(t.color || "#efe4c6")}">${glyph(t, 13)}</span><b>${est ? "≈ " : ""}${esc(it.name || t.name || "")}</b>${
      it.name && t.name && it.name !== t.name ? ` <span class="muted">· ${esc(t.name)}</span>` : ""}`);
    const vt = typeof it.value_text === "string" && it.value_text && it.value_text !== "–" ? it.value_text : null;
    const n = vt ?? resNum(it.value);
    const vAp = ests.includes("value") ? "≈ " : "";
    const shown = n != null && n === vt ? `<b>${vAp}${esc(n)}</b>` : n != null ? `<b>${vAp}${esc(n)}</b>${t.unit ? ` ${esc(t.unit)}` : ""}` : null;
    const bits = [
      shown ? `${shown}${it.value_year != null ? ` (${esc(String(it.value_year))})` : ""}`
        : t.threshold?.per === "operating" || t.threshold?.per === "class" || it.curated ? "in operation · no capacity published" : null,
      ests.includes("status") && it.register?.status ? `≈ ${esc(it.register.status)}` : null,
      it.operator ? esc(it.operator) : null,
      it.offshore ? "offshore" : null,
    ].filter(Boolean);
    if (bits.length) out.push(`<span class="muted">${bits.join(" · ")}</span>`);
    if (it.data_note) out.push(`<span class="muted tt-note">≈ ${esc(it.data_note)}</span>`);
    if (est) out.push(`<span class="muted tt-note">≈ Position placed by hand: the source gives no exact location.</span>`);
    if (t.threshold?.text && !seen.has(it.type)) {
      seen.add(it.type);
      out.push(`<span class="muted tt-note">${esc(t.threshold.text)}</span>`);
    }
  }
  if (res.length > 3) out.push(`<span class="muted">+${res.length - 3} more</span>`);
  return out;
}

/** extra: more HTML lines for the hex (map-layer sites in it, e.g. an airport under a mine icon). */
export function showCellTooltip(mx, my, w, i, lens, showResources = true, extra = []) {
  const raw = w.raw;
  const lines = [];
  const city = w.cityByCell.get(i);
  // The metro this hex belongs to (cities.json footprint): "Sydney · 5.5M people · 5 hexes" on the city's own hex,
  // "Sydney · 5 hexes" on the rest of its footprint. (No per-hex resident count: that needs a density lens.)
  const metro = city || w.cityByFootprint?.get(i) || null;
  if (metro) {
    const n = Array.isArray(metro.footprint) ? metro.footprint.length : 0;
    const est = Array.isArray(metro.estimates) && metro.estimates.includes("population") ? "≈" : "";
    const bits = [city && city.population != null ? `${est}${popShort(city.population)} people` : null, n > 1 ? `${n} hexes` : null];
    lines.push(`<b>${esc(metro.name)}</b>${bits.filter(Boolean).map((b) => ` <span class="muted">· ${b}</span>`).join("")}`);
  }

  const wt = w.water[i];
  if (wt) {
    const depth = raw.elev[i] < 0 ? ` <span class="muted">· ${int(-raw.elev[i])} m deep</span>` : "";
    lines.push(`<b>${esc(nameOf(w.tables.water, wt) || "Water")}</b>${depth}`);
  } else {
    const cover = w.cover[i] > 0 ? nameOf(w.tables.cover, w.cover[i]) : null;
    const relief = w.relief[i] > 0 ? nameOf(w.tables.relief, w.relief[i]) : null;
    const terrain = [cover, relief].filter(Boolean).join(" · ") || (relief ?? "Land");
    lines.push(`<b>${esc(terrain)}</b> <span class="muted">· ${int(raw.elev[i])} m</span>`);
  }
  const o = raw.owner[i];
  if (o >= 0) {
    const county = raw.county[i] >= 0 ? raw.counties[raw.county[i]].name + ", " : "";
    lines.push(`${esc(county)}${esc(raw.states[o].name)}`);
    const n = w.residents?.values?.[i];
    if (n != null && Number.isFinite(n)) {
      const d = w.lensById?.get("density")?.values?.[i];
      lines.push(`<span class="muted">${esc(residentsText(n))}${n > 0 && d != null && Number.isFinite(d) ? ` · ${esc(densityText(d))}` : ""}</span>`);
    }
    if (lens) {
      const v = lens.values[i];
      // The national value goes on its own line ("Australia: A$375"), so a long lens line never wraps into an orphan.
      const nat = v != null && nationalText(lens) ? `<span class="muted">${esc(nationalText(lens, ": "))}</span>` : "";
      // SEIFA deciles, when the lens carries them per hex (optional `deciles` array, 1 = most disadvantaged).
      const dec = Array.isArray(lens.deciles) && Number.isFinite(lens.deciles[i]) ? ` <span class="muted">· decile ${lens.deciles[i]} of 10</span>` : "";
      // No literal space after the icon (its gap is CSS margin), so there is never a double space before the name.
      lines.push(`<span class="tt-ic">${glyph(lens, 13)}</span>${esc(lens.name)}: <b>${esc(lensValueText(lens, v))}</b>${dec}`);
      if (nat) lines.push(nat);
    }
  } else if (o === FOREIGN) {
    lines.push(`<span class="muted">Beyond the borders (not mapped)</span>`);
  }
  const res = showResources && w.resources?.byCell.get(i);
  if (res && res.some((it) => isAuResource(it, w.resources.typeById.get(it.type)))) {
    lines.push(...auResourceLines(res, w.resources.typeById));
  } else if (res) {
    for (const it of res.slice(0, 4)) {
      const t = w.resources.typeById.get(it.type);
      const num = it.value == null ? "" : Math.abs(it.value) < 1e6 ? int(it.value) : compact(it.value);
      const val = num ? ` · ${num}${t.unit ? " " + esc(t.unit) : ""}` : "";
      const kind = it.name && it.name !== t.name ? ` <span class="muted">· ${esc(t.name)}${val}</span>` : `<span class="muted">${val}</span>`;
      lines.push(`<span class="tt-ic" style="color:${esc(t.color || "#efe4c6")}">${glyph(t, 13)}</span>${esc(it.name || t.name)}${kind}`);
    }
    if (res.length > 4) lines.push(`<span class="muted">+${res.length - 4} more</span>`);
  }
  if (extra?.length) lines.push(...extra);
  if (city) lines.push(`<span class="muted">Click to open the city</span>`);
  else if (o >= 0) lines.push(`<span class="muted">Click to open ${esc(raw.states[o].name)}</span>`);
  show(mx, my, lines.join("<br>"));
}

/**
 * A tooltip with ready-made content: a string is HTML (escape any data yourself with format.js esc), {text} is
 * plain text. Used for registered static layers' tooltip(item).
 */
export function showHtmlTooltip(mx, my, content) {
  if (content == null || content === "") return hideTooltip();
  const html = typeof content === "string" ? content : esc(content.text ?? "");
  show(mx, my, html);
}

export function showCityTooltip(mx, my, city) {
  // The short official form, as in the City View header ("Greater Sydney · GCCSA"); the full ABS name is in the panel.
  show(mx, my, `<b>${esc(cityOfficial(city))}</b><br><span class="muted">Click to open the city</span>`);
}

function show(mx, my, html) {
  const t = el();
  t.innerHTML = html;
  t.hidden = false;
  const r = t.getBoundingClientRect();
  t.style.left = Math.max(4, Math.min(window.innerWidth - r.width - 8, mx + 16)) + "px";
  t.style.top = Math.max(4, Math.min(window.innerHeight - r.height - 8, my + 16)) + "px";
}

export function hideTooltip() {
  const t = el();
  if (t) t.hidden = true;
}

// A link, back/forward or a hand-edited hash changes the view under a still mouse: drop the old cell's text (as the
// share popover closes, app/share.js).
if (typeof window !== "undefined") for (const ev of ["hashchange", "popstate"]) window.addEventListener(ev, () => hideTooltip());
