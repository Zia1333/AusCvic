// Military advisor (Australia, "General"): the Defence bases named in the Department of Defence's base directory
// (military.json: name, service and state only, ≈ locality points), and where veterans live (Census).
// Deliberately nothing else: no personnel, spending, ranges, units or capabilities are published or shown.
import { esc, fin, el as mk } from "../../core/util.js";
import { int, pct, nOf } from "../../core/fmt.js";
import { barList, stackedBars, swatchLegend } from "../../core/charts.js";
import { createTable } from "../../core/table.js";
import { section, tiles, segmented, mapPicker, sourcesHtml, topBy } from "../../core/view.js";
import { rowsHighlight } from "../../core/data.js";
import { focusPoint, frameBox } from "../../core/frame.js";
import { L } from "../../../../app/locale.js";
import { ax, sourceNote } from "./shared.js";

const COMP_COLOR = { army: "#8a9a5b", navy: "#4f7cc0", air_force: "#8a9bb0", joint: "#c9a45c" };

export async function mount(ctx) {
  const { app, data, el, link } = ctx;
  const mil = await app.loadData("military").catch(() => null);
  const { states, metros } = data.levels;
  const bases = (mil?.installations || []).map((b) => ({ ...b, key: b.id }));
  if (!bases.length) {
    el.innerHTML = `<p class="adv-empty pad">military.json is not built, so there are no Defence bases to show.</p>`;
    return {};
  }
  const comps = mil.components || [];
  const compName = (id) => comps.find((c) => c.id === id)?.name || id;
  const stIdx = new Map((app.data.states || []).map((s, i) => [s.abbr, i]));
  const vNat = app.data.nation?.nation?.census?.veterans ?? app.lensById?.get("veterans")?.national?.value ?? null;
  const ptHi = (list, label) => ({ cells: new Set(list.map((b) => b.cell).filter((c) => c != null)), dimOthers: true, label });

  // --- headline -------------------------------------------------------------------------------------------------
  const count = (id) => bases.filter((b) => b.component === id).length;
  el.insertAdjacentHTML("beforeend", tiles([
    { label: "Defence bases", value: int(bases.length), sub: "named in the base directory" },
    { label: "Services", value: int(comps.length), sub: comps.map((c) => `${c.name} ${count(c.id)}`).join(" · ") },
    ...(fin(vNat) ? [{ label: "Veterans", value: pct(vNat), sub: `of people 15+, Census ${data.census}` }] : []),
  ]) + `<p class="adv-callout">${esc(mil.caveats || "")}</p>`);

  // --- map ------------------------------------------------------------------------------------------------------
  const mapRow = mk("div", "adv-sec adv-mapsec");
  el.appendChild(mapRow);
  mapPicker(ctx, mapRow, {
    value: "terrain",
    options: [{ value: "terrain", label: "Terrain", lens: () => null }, ...(app.lensById?.get("veterans") ? [{ value: "vet", label: "Veterans", lens: () => "veterans" }] : [])],
  });
  const marks = ctx.bubbles("bases", {
    rMax: 6, minR: 6, alpha: 0.85,
    tip: (b) => `<b>${esc(b.it.name)}</b> ≈<br>${esc(compName(b.it.component))} · ${esc(b.it.state || "")}<br><span class="sub">${b.it.locality ? `≈ Placed at the centre of ${esc(b.it.locality)}, not the base itself` : "Position ≈ (locality point)"}</span>`,
    onHover: (b) => table.setHot(b ? b.key : null),
    onClick: (b) => flyTo(b.it),
  });
  marks.set(bases.filter((b) => fin(b.x)).map((b) => ({ key: b.key, x: b.x, y: b.y, value: 1, color: COMP_COLOR[b.component] || "#c9a45c", it: b })), { vMax: 1 });

  // --- by service -----------------------------------------------------------------------------------------------
  const cBody = section(el, { title: "By service", note: `Each base under the one service the directory lists it under; Joint when it lists several services or only the Department of Defence. Hover a service to light up its bases.` });
  barList(cBody, {
    ariaLabel: "Bases by service",
    rows: comps.map((c) => ({ key: c.id, label: c.name, value: count(c.id), text: nOf(count(c.id), "base"), color: COMP_COLOR[c.id], list: bases.filter((b) => b.component === c.id) })),
    onHover: (r) => { link.hover(r ? ptHi(r.list, `${r.label} bases`) : null); marks.setSelected(r ? new Set(r.list.map((b) => b.key)) : null); },
    onClick: (r) => { filter.comp = filter.comp === r.key ? null : r.key; applyFilter(); },
  });
  cBody.insertAdjacentHTML("beforeend", swatchLegend(comps.map((c) => ({ label: c.name, color: COMP_COLOR[c.id] })), "Map markers"));

  // --- by state -------------------------------------------------------------------------------------------------
  const sBody = section(el, { title: `By ${L().stateNoun}`, note: `Bases by the state or territory the directory files them under, split by service. Click one to list only its bases.` });
  const sRows = [...new Set(bases.map((b) => b.state))].map((abbr) => {
    const list = bases.filter((b) => b.state === abbr);
    return { key: abbr, label: states.rows[stIdx.get(abbr)]?.name || abbr, idx: stIdx.get(abbr), list, parts: Object.fromEntries(comps.map((c) => [c.id, list.filter((b) => b.component === c.id).length])), text: nOf(list.length, "base") };
  }).sort((a, b) => b.list.length - a.list.length);
  const stacks = stackedBars(sBody, {
    rows: sRows, keys: comps.map((c) => ({ key: c.id, label: c.name, color: COMP_COLOR[c.id] })), fmt: (v) => nOf(v, "base"),
    ariaLabel: "Bases by state and service",
    onHover: (x) => {
      if (!x) return link.hover(null);
      const list = x.part ? x.row.list.filter((b) => b.component === x.part) : x.row.list;
      link.hover({ ...ptHi(list, `${x.row.label}${x.part ? `: ${compName(x.part)}` : ""}`), states: x.row.idx != null ? new Set([x.row.idx]) : undefined });
    },
    onClick: (x) => { filter.state = filter.state === x.row.key ? null : x.row.key; applyFilter(); },
  });

  // --- list -----------------------------------------------------------------------------------------------------
  const tBody = section(el, { title: "Bases", note: "Every base in the file. Hover to find it on the map; click to fly there." });
  const chip = mk("div", "adv-row adv-filterbar");
  tBody.appendChild(chip);
  chip.addEventListener("click", (e) => { if (e.target.closest("[data-clear]")) { filter.state = null; filter.comp = null; applyFilter(); } });
  const table = createTable(tBody, {
    caption: "Defence bases", rank: false, maxHeight: 320, rows: bases, sort: { key: "name", dir: "asc" },
    search: "Search bases", searchText: (b) => `${b.name} ${b.state} ${compName(b.component)} ${b.locality || ""} ${metros.byKey.get(b.cbsa)?.name || ""}`,
    columns: [
      { key: "name", label: "Base", align: "l", width: "minmax(0,1.8fr)", value: (b) => b.name, html: (b) => `<span class="dot" style="background:${COMP_COLOR[b.component]}"></span>${esc(b.name)}` },
      { key: "comp", label: "Service", align: "l", width: "minmax(0,.8fr)", value: (b) => compName(b.component), text: (b) => compName(b.component) },
      { key: "state", label: "State", align: "l", width: "54px", value: (b) => b.state, text: (b) => b.state || "–" },
      { key: "loc", label: "Placed at ≈", align: "l", width: "minmax(0,1fr)", hideBelow: 380, value: (b) => b.locality || "", text: (b) => b.locality || "–", title: "The locality whose centre the base is placed at (≈), not the base itself" },
    ],
    onHover: (b) => { link.hover(b ? ptHi([b], b.name) : null); marks.setHot(b ? b.key : null); },
    onClick: (b) => flyTo(b),
  });
  const filter = { state: null, comp: null };
  function applyFilter() {
    const list = bases.filter((b) => (!filter.state || b.state === filter.state) && (!filter.comp || b.component === filter.comp));
    table.setRows(list);
    stacks.setSelected(filter.state);
    marks.setSelected(filter.state || filter.comp ? new Set(list.map((b) => b.key)) : null);
    link.base(filter.state || filter.comp ? ptHi(list, "") : null);
    const bits = [filter.state && (states.rows[stIdx.get(filter.state)]?.name || filter.state), filter.comp && compName(filter.comp)].filter(Boolean);
    chip.innerHTML = bits.length ? `<span class="adv-fchip">${esc(bits.join(" · "))} · ${nOf(list.length, "base")}<button type="button" data-clear aria-label="Clear the filter">✕</button></span>` : "";
    if (filter.state && !filter.comp) {
      const b = app.highlightBounds({ states: new Set([stIdx.get(filter.state)]) });
      if (b) frameBox(app, b, { pad: 30, maxScale: 2.6 });
    }
  }

  // --- veterans -------------------------------------------------------------------------------------------------
  const vBody = section(el, { title: "Where veterans live", note: `People 15+ who have served in the Australian Defence Force and no longer serve (Census ${data.census}; Australia ${pct(vNat)}). ${esc(app.lensById?.get("veterans")?.note || "")} ${esc(sourceNote(data, "veterans"))}` });
  let vLevel = "states";
  const vHost = mk("div");
  segmented(vBody, { label: "Areas", value: vLevel, options: [{ value: "states", label: L().statesLabel }, { value: "metros", label: "Cities" }], onChange: (v) => { vLevel = v; drawV(); } });
  vBody.appendChild(vHost);
  function drawV() {
    vHost.innerHTML = "";
    const lv = vLevel === "metros" ? metros : states;
    const list = topBy(lv.rows, (r) => r.v.veterans, { n: vLevel === "metros" ? 12 : 8 });
    barList(vHost, {
      rank: true, ariaLabel: "Veterans share",
      rows: list.map((x) => ({ key: x.r.key, label: x.r.name, sub: vLevel === "metros" ? x.r.sub : "", value: x.v, text: ax(x.r, "veterans", pct(x.v)), color: "#8a9a5b", row: x.r })),
      onHover: (r) => link.hover(r ? rowsHighlight(lv, [r.row]) : null),
      onClick: (r) => lv.focus(r.row),
    });
  }
  drawV();

  el.insertAdjacentHTML("beforeend", sourcesHtml(data, [...(mil.sources || []), "abs_census_gcp_2021"], [
    esc(mil.caveats || ""),
    esc(mil.rules?.installations || ""),
    esc(mil.rules?.points || ""),
    "Veterans are counted where they live (Census), not at a base.",
  ].filter(Boolean)));

  function flyTo(b) { if (fin(b.x)) focusPoint(app, b.x, b.y, Math.min(app.cam.maxScale, Math.max(app.cam.scale, (app.cam.fitScale || 1) * 3))); }

  return {
    onMapHover(h) {
      const b = h.cell >= 0 ? bases.find((x) => x.cell === h.cell) : null;
      table.setHot(b ? b.key : null);
      const s = h.cell >= 0 ? owner(h.cell) : null;
      stacks.setHot(s);
    },
    onEscape() {
      if (filter.state || filter.comp) { filter.state = null; filter.comp = null; applyFilter(); return true; }
      return false;
    },
    destroy() { table.destroy(); },
  };
  function owner(cell) { const o = app.w.raw.owner[cell]; return o >= 0 ? app.data.states?.[o]?.abbr ?? null : null; }
}
