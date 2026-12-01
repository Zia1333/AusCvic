// Energy & Resources advisor (Australia): the mapped power stations, storage and LNG plants (resources.json, MW),
// the mines (GA resource size classes: never added up) and states.json `energy`.
import { esc, fin } from "../../core/util.js";
import { mw, int, nOf } from "../../core/fmt.js";
import { barList, shareBar, stackedBars, sizeLegend } from "../../core/charts.js";
import { createTable } from "../../core/table.js";
import { section, tiles, chips, sourcesHtml } from "../../core/view.js";
import { frameBox, focusPoint } from "../../core/frame.js";
import { glyph } from "../../../../ui/icon.js";
import { regionText } from "../../../../app/locale.js";

export function mount(ctx) {
  const { app, data, el, link } = ctx;
  const res = app.data.resources;
  if (!res || !(res.items || []).length) {
    el.innerHTML = `<p class="adv-empty pad">resources.json has no sites, so there is nothing to show here.</p>`;
    return {};
  }
  const types = res.types;
  const typeById = new Map(types.map((t) => [t.id, t]));
  const items = res.items.map((it, i) => ({ ...it, idx: i, key: String(i) }));
  const nat = res.summary?.national || {};
  const isMW = (t) => typeById.get(t)?.unit === "MW";
  const mwTypes = types.filter((t) => t.unit === "MW");
  const states = app.data.states || [];
  const stateIdx = new Map(states.map((s, i) => [s.abbr, i]));
  const groups = (res.groups || []).map((g) => ({ ...g, types: types.filter((t) => t.group === g.id).map((t) => t.id) })).filter((g) => g.types.length);
  const est = (it) => (Array.isArray(it.estimates) && it.estimates.length ? "≈ " : "");

  const st = { on: new Set(types.map((t) => t.id)), min: 0, state: null };
  ctx.setShowResources(true);

  // --- headline -------------------------------------------------------------------------------------------------
  const totalMW = mwTypes.reduce((a, t) => a + (nat[t.id]?.value || 0), 0);
  const sitesMW = mwTypes.reduce((a, t) => a + (nat[t.id]?.count || 0), 0);
  const count = (cat) => types.filter((t) => t.category === cat && t.unit !== "MW").reduce((a, t) => a + (nat[t.id]?.count || 0), 0);
  const top = el.appendChild(document.createElement("div"));
  top.innerHTML = tiles([
    { label: "Mapped power", value: mw(totalMW), sub: nOf(sitesMW, "station or farm", "stations and farms") },
    { label: "LNG plants", value: int(nat.lng?.count || 0), sub: "capacity not shown" },
    { label: "Mines", value: int(count("mineral")), sub: "operating, above thresholds" },
  ]) + `<p class="adv-callout">${esc(regionText(res.coverage_note || ""))}</p>`;

  // --- national mix ---------------------------------------------------------------------------------------------
  const mixBody = section(el, { title: "The mapped power mix", kicker: "Mapped sites above thresholds", note: "Registered capacity of the power stations, farms and batteries on the map, by type (MW). Small sites are not mapped and many recent wind and solar farms are missing, so this is <b>not</b> Australia's generating capacity: it shows where the large sites are and what they run on." });
  const mixParts = mwTypes.map((t) => ({ key: t.id, label: t.name, value: nat[t.id]?.value || 0, color: t.color, text: mw(nat[t.id]?.value), icon: glyph(t, 14) })).filter((p) => p.value > 0).sort((a, b) => b.value - a.value);
  const mixHover = (p) => {
    if (!p) { link.hover(null); bubbles.setSelected(null); return; }
    const vis = visible().filter((it) => it.type === p.key);
    link.hover({ resources: new Set(vis.map((it) => it.idx)), dimOthers: true, label: p.label });
    bubbles.setSelected(new Set(vis.map((it) => it.key)));
  };
  const solo = (typeId) => {
    const only = st.on.size === 1 && st.on.has(typeId);
    st.on = only ? new Set(types.map((t) => t.id)) : new Set([typeId]);
    typeChips.set(st.on);
    apply();
  };
  shareBar(mixBody, { parts: mixParts, legend: false, onHover: mixHover, onClick: (p) => solo(p.key) });
  const mixBars = barList(mixBody, {
    rows: mixParts.map((p) => ({ ...p, sub: nOf(nat[p.key]?.count || 0, "site") })),
    onHover: mixHover, onClick: (p) => solo(p.key), ariaLabel: "Mapped capacity by type",
  });

  // --- filters --------------------------------------------------------------------------------------------------
  const fBody = section(el, { title: "Filter the map", note: "Toggle types (Alt-click to show only one). The map dims the terrain and draws each power site as a circle sized by its capacity; mines and LNG plants keep their icons (they have no MW)." });
  const typeChips = chips(fBody, {
    label: "Resource types",
    items: groups.flatMap((g) => g.types.map((t) => {
      const ty = typeById.get(t);
      return { key: t, label: ty.name, color: ty.color, icon: glyph(ty, 13), count: nat[t]?.count ?? null };
    })),
    onChange: (on) => { st.on = on; apply(); },
  });
  const quick = document.createElement("div");
  quick.className = "adv-row";
  quick.innerHTML = groups.map((g) => `<button type="button" class="adv-mini" data-g="${esc(g.id)}">${esc(g.name)}</button>`).join("") +
    `<button type="button" class="adv-mini" data-g="all">All</button><button type="button" class="adv-mini" data-g="none">None</button>`;
  fBody.appendChild(quick);
  quick.addEventListener("click", (e) => {
    const g = e.target.closest("[data-g]")?.dataset.g;
    if (!g) return;
    st.on = g === "all" ? new Set(types.map((t) => t.id)) : g === "none" ? new Set() : new Set(groups.find((x) => x.id === g).types);
    typeChips.set(st.on);
    apply();
  });
  const slider = document.createElement("div");
  slider.className = "adv-slider";
  slider.innerHTML = `<label><span>Minimum size</span><input type="range" min="0" max="3000" step="100" value="0" aria-label="Minimum power-site capacity in MW"><b>Any size</b></label>
    <p class="adv-note adv-min-note" hidden>Mines and LNG plants are hidden while a minimum is set: they are not measured in MW.</p>`;
  fBody.appendChild(slider);
  const range = slider.querySelector("input");
  range.addEventListener("input", () => {
    st.min = +range.value;
    slider.querySelector("b").textContent = st.min ? `≥ ${int(st.min)} MW` : "Any size";
    slider.querySelector(".adv-min-note").hidden = !st.min;
    apply();
  });
  const stateChip = document.createElement("div");
  stateChip.className = "adv-row adv-filterbar";
  fBody.appendChild(stateChip);
  stateChip.addEventListener("click", (e) => { if (e.target.closest("[data-clear-state]")) setState(null); });
  const legendBox = document.createElement("div");
  fBody.appendChild(legendBox);

  // --- sites ----------------------------------------------------------------------------------------------------
  const tBody = section(el, { title: "Sites", note: "Every mapped site that passes the filters. Power sites sort by capacity; mines show their GA resource size class (identified resources, not production). Hover to find a site on the map; click to fly there." });
  const table = createTable(tBody, {
    caption: "Mapped resource sites",
    search: "Search sites and states",
    searchText: (r) => `${r.name} ${r.state || ""} ${r.detail || ""} ${typeById.get(r.type)?.name || ""}`,
    rank: true,
    columns: [
      { key: "name", label: "Site", align: "l", width: "minmax(0,1.6fr)", value: (r) => r.name, html: (r) => `<span class="ic">${glyph(typeById.get(r.type), 13)}</span>${esc(r.name)}` },
      { key: "type", label: "Type", align: "l", width: "minmax(0,1fr)", value: (r) => typeById.get(r.type)?.name, text: (r) => typeById.get(r.type)?.name || r.type },
      { key: "state", label: "State", align: "l", width: "46px", value: (r) => r.state, text: (r) => r.state || "–" },
      { key: "value", label: "Size", width: "minmax(0,1.1fr)", value: (r) => (isMW(r.type) && fin(r.value) ? r.value : null), text: (r) => `${est(r)}${r.value_text || "–"}`, tip: (r) => [r.value_text, r.detail, r.data_note].filter(Boolean).join(" · "), title: "Sort by capacity (MW); mines and LNG sort last" },
    ],
    rows: [],
    sort: { key: "value", dir: "desc" },
    maxHeight: 300,
    onHover: (r) => {
      link.hover(r ? { resources: new Set([r.idx]), dimOthers: true, label: r.name } : null);
      bubbles.setHot(r ? r.key : null);
    },
    onClick: (r) => flyTo(r),
  });
  function flyTo(r) {
    focusPoint(app, r.x, r.y, Math.min(app.cam.maxScale, Math.max(app.cam.scale, (app.cam.fitScale || 1) * 3.2)));
  }

  // --- per state ------------------------------------------------------------------------------------------------
  const sBody = section(el, { title: "Power by state and territory", note: "Mapped capacity (MW) per state and territory, by type (states.json). Click one to filter everything to it; click it again to clear." });
  const stateRows = states
    .map((s, i) => ({ key: s.abbr, label: s.name, idx: i, parts: s.energy?.by_type || {}, total: s.energy?.total || 0, text: mw(s.energy?.total) }))
    .filter((r) => r.total > 0)
    .sort((a, b) => b.total - a.total);
  const stacks = stackedBars(sBody, {
    rows: stateRows, keys: mwTypes.map((t) => ({ key: t.id, label: t.name, color: t.color })), fmt: (v) => mw(v),
    ariaLabel: "Mapped power capacity by state and territory",
    onHover: (x) => {
      if (!x) return link.hover(null);
      const set = x.part ? new Set(items.filter((it) => it.state === x.row.key && it.type === x.part).map((it) => it.idx)) : undefined;
      link.hover({ states: new Set([x.row.idx]), resources: set, dimOthers: true, label: x.part ? `${x.row.label}: ${typeById.get(x.part)?.name || x.part}` : x.row.label });
    },
    onClick: (x) => setState(st.state === x.row.key ? null : x.row.key, true),
  });
  const noPower = states.filter((s) => !(s.energy?.total > 0)).map((s) => s.abbr);
  if (noPower.length) sBody.insertAdjacentHTML("beforeend", `<p class="adv-note">No mapped power site: ${esc(noPower.join(", "))}.</p>`);
  const stNote = states.find((s) => s.energy?.note)?.energy?.note;
  if (stNote) sBody.insertAdjacentHTML("beforeend", `<p class="adv-note">${esc(regionText(stNote))}</p>`);

  // --- mines by state (counts only) -----------------------------------------------------------------------------
  const mineTypes = types.filter((t) => t.value_kind === "resource_class");
  if (mineTypes.length) {
    const mBody = section(el, { title: "Mines by state and territory", note: "Number of mapped operating mines by commodity. Sizes are GA resource size classes (total identified resources, in different units per commodity), so they are counted, never added." });
    const mRows = states.map((s, i) => {
      const parts = {};
      for (const t of mineTypes) parts[t.id] = items.filter((it) => it.type === t.id && it.state === s.abbr).length;
      const total = Object.values(parts).reduce((a, v) => a + v, 0);
      return { key: s.abbr, label: s.name, idx: i, parts, total, text: nOf(total, "mine") };
    }).filter((r) => r.total > 0).sort((a, b) => b.total - a.total);
    stackedBars(mBody, {
      rows: mRows, keys: mineTypes.map((t) => ({ key: t.id, label: t.name, color: t.color })), fmt: (v) => nOf(v, "mine"),
      ariaLabel: "Mapped mines by state and territory",
      onHover: (x) => {
        if (!x) return link.hover(null);
        const set = new Set(items.filter((it) => it.state === x.row.key && (x.part ? it.type === x.part : typeById.get(it.type)?.value_kind === "resource_class")).map((it) => it.idx));
        link.hover({ states: new Set([x.row.idx]), resources: set, dimOthers: true, label: x.part ? `${x.row.label}: ${typeById.get(x.part)?.name || x.part}` : `${x.row.label}: mines` });
      },
      onClick: (x) => setState(st.state === x.row.key ? null : x.row.key, true),
    });
  }

  // --- explainer ------------------------------------------------------------------------------------------------
  const eBody = section(el, { title: "What the symbols mean", note: "Each resource type, the threshold a site must pass to be mapped, and where the data comes from." });
  eBody.innerHTML = groups.map((g) => `<h4 class="adv-h4">${esc(g.name)}</h4>${g.types.map((t) => {
    const ty = typeById.get(t);
    const s = nat[t] || {};
    const total = ty.unit === "MW" && fin(s.value) ? mw(s.value) : ty.value_kind === "resource_class" ? "size classes, not added" : "capacity not shown";
    const srcs = (ty.sources || [ty.source]).map((id) => data.source(id)).filter(Boolean);
    return `<div class="adv-explain" style="--cc:${esc(ty.color)}"><span class="ic">${glyph(ty, 22)}</span><div>
      <b>${esc(ty.name)}</b> <span class="sub">${int(s.count || 0)} mapped · ${esc(total)} · ${esc(ty.unit)}</span>
      <p>${esc(regionText(ty.threshold?.text || ""))} ${esc(regionText(ty.description || ""))}</p><span class="src">Source: ${esc(regionText(srcs.map((x) => x.title).join("; ") || ty.source))}</span></div></div>`;
  }).join("")}`).join("");

  el.insertAdjacentHTML("beforeend", sourcesHtml(data, res.sources || [], [
    esc(regionText(res.coverage_note || "")),
    "Only sites above each type's threshold are mapped, so the MW totals are <b>not</b> a state's or Australia's capacity. Capacity is registered MW, not how much electricity a site produces.",
    "Mine sizes are GA resource size classes (total identified resources, not annual production) and are never added up; their units differ by commodity.",
    "LNG plant positions are hand-placed (≈) and no capacity is shown: none is published under an open licence.",
    "Stations outside the NEM and WA's main grid take GA's status and capacity (≈), not a market register's.",
  ].filter(Boolean)));

  // --- map ------------------------------------------------------------------------------------------------------
  const bubbles = ctx.bubbles("sites", {
    rMax: 24,
    tip: (b) => {
      const it = b.it, t = typeById.get(it.type);
      return `<b>${esc(it.name)}</b><br>${esc(t.name)} · <b>${esc(est(it) + (it.value_text || mw(it.value)))}</b>${it.state ? ` · ${esc(it.state)}` : ""}${it.detail ? `<br><span class="sub">${esc(it.detail)}</span>` : ""}${it.data_note ? `<br><span class="sub">${esc(it.data_note)}</span>` : ""}`;
    },
    onHover: (b) => table.setHot(b ? b.key : null),
    onClick: (b) => { table.setHot(b.key); flyTo(b.it); },
  });

  function visible() {
    return items.filter((it) => st.on.has(it.type) && (!st.min || (isMW(it.type) && fin(it.value) && it.value >= st.min)) && (!st.state || it.state === st.state));
  }
  function setState(abbr, fly = false) {
    st.state = abbr;
    stacks.setSelected(abbr);
    apply();
    if (abbr && fly) {
      const b = app.highlightBounds({ states: new Set([stateIdx.get(abbr)]) });
      if (b) frameBox(app, b, { pad: 30, maxScale: 2.6 });
    }
  }
  function apply() {
    const typesOn = st.min ? new Set([...st.on].filter(isMW)) : st.on;
    const all = typesOn.size === types.length && !st.min;
    ctx.setResourceFilter(all ? null : { types: new Set(typesOn), minValue: st.min || undefined });
    const vis = visible();
    table.setRows(vis);
    const mwVis = vis.filter((it) => isMW(it.type) && fin(it.value));
    const vMax = Math.max(1, ...items.filter((it) => isMW(it.type) && fin(it.value)).map((it) => it.value));
    bubbles.set(mwVis.map((it) => ({ key: it.key, x: it.x, y: it.y, value: it.value, color: typeById.get(it.type).color, it })), { vMax });
    const sIdx = st.state ? stateIdx.get(st.state) : null;
    link.base({ dimOthers: true, states: sIdx != null ? new Set([sIdx]) : undefined });
    stateChip.innerHTML = st.state
      ? `<span class="adv-fchip">${esc(states[sIdx]?.name || st.state)} · ${nOf(vis.length, "site")}<button type="button" data-clear-state aria-label="Clear the state filter">✕</button></span>`
      : "";
    const r = (v) => 24 * Math.sqrt(v / vMax);
    legendBox.innerHTML = sizeLegend([250, 1000, 2500].filter((v) => v <= vMax * 1.2), r, (v) => `${int(v)} MW`, "Circle area = capacity");
    mixBars.setSelected(st.on.size === 1 ? [...st.on][0] : null);
  }
  apply();

  return {
    onMapHover(h) {
      if (h.resource) {
        const it = items[res.items.indexOf(h.resource)];
        if (it) table.setHot(it.key);
      }
      const s = h.cell >= 0 ? app.w.raw.owner[h.cell] : -1;
      stacks.setHot(s >= 0 ? states[s]?.abbr : null);
    },
    onEscape() {
      if (st.state) { setState(null); return true; }
      return false;
    },
  };
}
