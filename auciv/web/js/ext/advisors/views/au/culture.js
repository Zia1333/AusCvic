// Culture advisor (Australia): the World Heritage properties (wonders.json, with their respect notes; First Nations
// places are never depicted, only listed), faith and the largest religion, long-term health conditions, and disaster
// activations since September 2017 (lenses.json).
import { esc, fin, el as mk, colorScale } from "../../core/util.js";
import { int, pct, count3, fmtShort } from "../../core/fmt.js";
import { barList, histogram } from "../../core/charts.js";
import { createTable } from "../../core/table.js";
import { section, tiles, segmented, mapPicker, sourcesHtml } from "../../core/view.js";
import { rowsHighlight } from "../../core/data.js";
import { focusPoint } from "../../core/frame.js";
import { L, dateLabel } from "../../../../app/locale.js";
import { nameHtml, ax, sourceNote } from "./shared.js";
import { WONDER_KINDS } from "../../../../render/art/sites.js";

// One set of World Heritage kind colours app-wide: the map's wonder rings (natural green, cultural terracotta, mixed teal).
const KIND = {
  natural: { label: "Natural", color: WONDER_KINDS.natural.ring },
  cultural: { label: "Cultural", color: WONDER_KINDS.cultural.ring },
  mixed: { label: "Mixed", color: WONDER_KINDS.mixed.ring },
};

export async function mount(ctx) {
  const { app, data, el, link } = ctx;
  const won = await app.loadData("wonders").catch(() => null);
  const { states, metros } = data.levels;
  const lens = (id) => app.lensById?.get(id) || null;
  const lFaith = lens("faith"), lTrad = lens("faith_tradition"), lHealth = lens("health"), lDis = lens("disasters");
  const res = data.residents;
  const owner = app.w.raw.owner;
  const N = app.w.grid.size;

  // --- headline -------------------------------------------------------------------------------------------------
  const wonders = (won?.wonders || []).map((w) => ({ ...w, key: w.id }));
  const natW = won?.national || {};
  el.insertAdjacentHTML("beforeend", tiles([
    { label: "World Heritage", value: int(natW.properties ?? wonders.length), sub: `${int(natW.on_map ?? wonders.filter((w) => w.on_map).length)} on the map` },
    ...(lFaith ? [{ label: "Religious affiliation", value: `${fmtShort("float", lFaith.national?.value)} / 100`, sub: `of those who answered, Census ${data.census}` }] : []),
    ...(lHealth ? [{ label: "Long-term conditions", value: pct(lHealth.national?.value), sub: "of people, age-standardised" }] : []),
  ]));

  // --- map colour -----------------------------------------------------------------------------------------------
  const mapRow = mk("div", "adv-sec adv-mapsec");
  el.appendChild(mapRow);
  mapPicker(ctx, mapRow, {
    value: "terrain",
    options: [
      { value: "terrain", label: "Terrain", lens: () => null },
      ...(lFaith ? [{ value: "faith", label: "Religion", lens: () => "faith" }] : []),
      ...(lTrad ? [{ value: "trad", label: "Largest religion", lens: () => "faith_tradition" }] : []),
      ...(lHealth ? [{ value: "health", label: "Health", lens: () => "health" }] : []),
      ...(lDis ? [{ value: "dis", label: "Disasters", lens: () => "disasters" }] : []),
    ],
  });

  // --- World Heritage -------------------------------------------------------------------------------------------
  let wonderBars = [];
  const cellsOf = (w) => (Array.isArray(w.cells) && w.cells.length ? w.cells : fin(w.cell) ? [w.cell] : []);
  const wHi = (w) => (cellsOf(w).length ? { cells: new Set(cellsOf(w)), dimOthers: true, label: w.short || w.name } : null);
  const bubbles = ctx.bubbles("wonders", {
    rMax: 9, minR: 9, alpha: 0.28,
    tip: (b) => `<b>${esc(b.it.name)}</b><br>${esc(KIND[b.it.kind]?.label || b.it.kind)} · inscribed ${esc(b.it.inscribed)}${b.it.respect_note ? `<br><span class="sub">${esc(b.it.respect_note)}</span>` : ""}`,
    onHover: (b) => { for (const w of wonderBars) w.setHot(b ? b.key : null); },
    onClick: (b) => flyTo(b.it),
  });
  if (wonders.length) {
    const rule = (won.rules || [])[0];
    const wBody = section(el, {
      title: "World Heritage", kicker: "Every Australian property on the list",
      note: `${esc(rule?.text || "Australia's World Heritage properties, in order of inscription.")} Places inscribed for Aboriginal or Torres Strait Islander cultural values are shown on the map as a plain emblem, never drawn. Hover a property to outline it on the map; click to fly there.`,
    });
    let kind = "all";
    segmented(wBody, {
      label: "Kind", value: kind,
      options: [{ value: "all", label: "All" }, ...Object.entries(KIND).filter(([k]) => wonders.some((w) => w.kind === k)).map(([k, v]) => ({ value: k, label: v.label }))],
      onChange: (v) => { kind = v; drawWonders(); },
    });
    const wHost = mk("div");
    wBody.appendChild(wHost);
    const detail = mk("div", "adv-brushinfo");
    wBody.appendChild(detail);
    function drawWonders() {
      wHost.innerHTML = "";
      const list = wonders.filter((w) => kind === "all" || w.kind === kind).sort((a, b) => a.rank - b.rank);
      wonderBars = [barList(wHost, {
        ariaLabel: "World Heritage properties",
        rows: list.map((w) => ({
          key: w.key, label: w.name, sub: `${w.inscribed} · ${(w.states || [w.state]).filter(Boolean).join(", ")}${w.on_map ? "" : " · off the map"}`,
          value: 1, text: KIND[w.kind]?.label || w.kind, color: KIND[w.kind]?.color, row: w,
        })),
        onHover: (r) => link.hover(r ? wHi(r.row) : null),
        onClick: (r) => { showDetail(r.row); if (r.row.on_map) flyTo(r.row); },
      })];
      bubbles.set(list.filter((w) => w.on_map && fin(w.x)).map((w) => ({ key: w.key, x: w.x, y: w.y, value: 1, color: KIND[w.kind]?.color || "#e0b54c", it: w })), { vMax: 1 });
    }
    function showDetail(w) {
      const m = w.metrics || {};
      detail.innerHTML = `<b>${esc(w.name)}</b> <span class="sub">${esc(KIND[w.kind]?.label || w.kind)} · inscribed ${esc(w.inscribed)}${(m.extensions || []).length ? ` (extended ${esc(m.extensions.join(", "))})` : ""} · criteria ${esc((w.criteria || []).join(", "))}${fin(m.area_km2) ? ` · ${int(m.area_km2)} km²` : ""}</span>
        <p>${esc(w.description || "")}</p>${w.respect_note ? `<p class="adv-note"><b>Respect:</b> ${esc(w.respect_note)}</p>` : ""}${w.place_note ? `<p class="adv-note">${esc(w.place_note)}</p>` : ""}`;
    }
    drawWonders();
    wBody.insertAdjacentHTML("beforeend", `<p class="adv-note">Criteria as DCCEEW lists them. Off the map: ${esc(wonders.filter((w) => !w.on_map).map((w) => w.name).join(", ") || "none")}.</p>`);
  }

  // --- faith ----------------------------------------------------------------------------------------------------
  let tradBars = null;
  if (lTrad?.categories && res.length) {
    const cats = lTrad.categories;
    const by = cats.map(() => 0);
    let tot = 0;
    for (let i = 0; i < N; i++) {
      const v = lTrad.values[i], r = res[i];
      if (fin(v) && fin(r) && r > 0) { by[v] += r; tot += r; }
    }
    const fBody = section(el, {
      title: "Faith", kicker: `Census ${data.census}`,
      note: `Residents by the largest religious group of the hex they live in (≈: each hex's residents and its plurality). ${esc(lTrad.note || "")} Hover a group to light up its hexes.`,
    });
    tradBars = barList(fBody, {
      ariaLabel: "Residents by their hex's largest religion",
      rows: cats.map((c, i) => ({ key: String(i), label: c.name, value: by[i], text: `≈ ${pct(by[i] / (tot || 1))}`, sub: `≈ ${count3(by[i])} people`, color: c.color, full: c.description })).filter((r) => r.value > 0).sort((a, b) => b.value - a.value),
      onHover: (r) => {
        if (!r) return link.hover(null);
        const cells = new Set();
        for (let i = 0; i < N; i++) if (lTrad.values[i] === +r.key) cells.add(i);
        link.hover({ cells, dimOthers: true, color: cats[+r.key].color, label: `Largest: ${r.label}` });
      },
    });
    if (lFaith) {
      fBody.insertAdjacentHTML("beforeend", `<h4 class="adv-h4">Religious affiliation by ${esc(L().statesNoun)}</h4><p class="adv-note">${esc(sourceNote(data, "faith"))} The largest religion is ≈, from the hexes.</p>`);
      const sTable = createTable(fBody, {
        caption: "Faith by state and territory", rank: true, maxHeight: 260, rows: states.rows,
        columns: [
          { key: "name", label: "State / territory", align: "l", width: "minmax(0,1.5fr)", value: (r) => r.name, text: (r) => r.name },
          { key: "faith", label: "Per 100", value: (r) => r.v.faith, text: (r) => ax(r, "faith", fmtShort("float", r.v.faith)), bar: { max: 100, color: "rgba(194,91,154,.35)" }, title: `Affiliated per 100 who answered (Australia ${fmtShort("float", lFaith.national?.value)})` },
          { key: "trad", label: "Largest", align: "l", width: "minmax(0,1fr)", value: (r) => r.v.faith_tradition, text: (r) => ax(r, "faith_tradition", r.v.faith_tradition || "–") },
        ],
        sort: { key: "faith", dir: "desc" },
        onHover: (r) => link.hover(r ? rowsHighlight(states, [r]) : null),
        onClick: (r) => states.focus(r),
      });
      ctx.cleanup(() => sTable.destroy());
    }
  }

  // --- health ---------------------------------------------------------------------------------------------------
  if (lHealth) {
    const hBody = section(el, { title: "Health", note: `${esc(lHealth.unit.replace(/^./, (c) => c.toUpperCase()))} (Census ${data.census}; Australia ${pct(lHealth.national?.value)}). ${esc(lHealth.note || "")} ${esc(sourceNote(data, "health"))}` });
    let hLevel = "metros";
    const hHost = mk("div");
    segmented(hBody, { label: "Areas", value: hLevel, options: [{ value: "metros", label: "Cities" }, { value: "states", label: L().statesLabel }], onChange: (v) => { hLevel = v; drawH(); } });
    hBody.appendChild(hHost);
    function drawH() {
      hHost.innerHTML = "";
      const lv = hLevel === "metros" ? metros : states;
      const nat = lHealth.national?.value;
      const hi = topBy(lv.rows, "health", hLevel === "metros" ? 8 : 8, false);
      const lo = hLevel === "metros" ? topBy(lv.rows, "health", 5, true) : [];
      const max = Math.max(...hi.map((r) => r.v.health));
      const mkRows = (list) => list.map((r) => ({ key: r.key, label: r.name, sub: hLevel === "metros" ? r.sub : "", value: r.v.health, text: ax(r, "health", pct(r.v.health)), tone: fin(nat) ? (r.v.health > nat * 1.03 ? "bad" : r.v.health < nat * 0.97 ? "good" : null) : null, row: r }));
      const o = { max, onHover: (x) => link.hover(x ? rowsHighlight(lv, [x.row]) : null), onClick: (x) => lv.focus(x.row) };
      hHost.insertAdjacentHTML("beforeend", `<h4 class="adv-h4">${hLevel === "metros" ? "Most" : "All, highest first"}</h4>`);
      barList(hHost, { ...o, rows: mkRows(hi) });
      if (lo.length) { hHost.insertAdjacentHTML("beforeend", `<h4 class="adv-h4">Fewest</h4>`); barList(hHost, { ...o, rows: mkRows(lo) }); }
    }
    drawH();
  }

  // --- disasters ------------------------------------------------------------------------------------------------
  let disHist = null;
  if (lDis) {
    const dBody = section(el, { title: "Disasters", note: `${esc(lDis.description.replace(/\s*Colours span.*$/, ""))} ${esc(lDis.note || "")} Hexes by their count; switch to <i>people</i> to weight each hex by its residents. Hover a bar to light up those hexes.` });
    let weighted = false;
    segmented(dBody, { label: "Count", value: "hexes", options: [{ value: "hexes", label: "Hexes" }, { value: "people", label: "People" }], onChange: (v) => { weighted = v === "people"; drawD(); } });
    const dHost = mk("div");
    dBody.appendChild(dHost);
    const vals = [];
    for (let i = 0; i < N; i++) if (owner[i] >= 0 && fin(lDis.values[i])) vals.push({ key: i, v: lDis.values[i], w: res[i] || 0 });
    const dmax = Math.max(1, ...vals.map((d) => d.v));
    function drawD() {
      dHost.innerHTML = "";
      disHist = histogram(dHost, {
        values: vals, bins: Math.min(30, dmax + 1), domain: [0, dmax + 1], weighted, height: 120,
        fmt: (v) => String(Math.round(v)), unitLabel: "hexes", weightFmt: (w) => `≈ ${count3(w)} people`, label: "Histogram of disaster activations per hex",
        colorOf: (_, t) => colorScale({ type: "seq", domain: [0, 1], ramp: lDis.ramp })(t),
        onHover: (bin) => link.hover(bin ? { cells: new Set(bin.keys), dimOthers: true, label: `${Math.ceil(bin.x0)}–${Math.ceil(bin.x1) - 1} activations` } : null),
      });
    }
    drawD();
    // Official counts (states.json / nation.json `disasters`): distinct DRFA activations, by year and hazard.
    const sd = app.data.states || [];
    const nd = app.data.nation?.nation?.disasters;
    const statesWith = (f) => new Set(sd.map((x, i) => (f(x.disasters) > 0 ? i : -1)).filter((i) => i >= 0));
    if (nd) {
      dBody.insertAdjacentHTML("beforeend", `<h4 class="adv-h4">Activations by year, Australia (${int(nd.total)} since ${esc(String(nd.since || "").slice(0, 4))})</h4>`);
      const years = Object.entries(nd.by_year || {}).sort((p, q) => p[0].localeCompare(q[0]));
      barList(dBody, {
        ariaLabel: "Disaster activations by year",
        rows: years.map(([y, v]) => ({ key: `y${y}`, label: y, value: v, text: int(v), color: "#cf6a4a", y })),
        onHover: (x) => link.hover(x ? { states: statesWith((d) => d?.by_year?.[x.y]), dimOthers: true, label: `Activations in ${x.y}` } : null),
      });
      dBody.insertAdjacentHTML("beforeend", `<h4 class="adv-h4">By hazard</h4>`);
      barList(dBody, {
        ariaLabel: "Disaster activations by hazard",
        rows: Object.entries(nd.by_hazard || {}).sort((p, q) => q[1] - p[1]).map(([h, v]) => ({ key: `h${h}`, label: h, value: v, text: int(v), color: "#93405f", h })),
        onHover: (x) => link.hover(x ? { states: statesWith((d) => d?.by_hazard?.[x.h]), dimOthers: true, label: x.h } : null),
      });
      dBody.insertAdjacentHTML("beforeend", `<p class="adv-note">The year is when the disaster began (counted since ${esc(dateLabel(nd.since))}; the latest year is partial). An activation that names several states counts once in each, so the states add up to more than Australia.</p>`);
    }
    const sRows = states.rows.filter((r) => sd[r.ref]?.disasters).map((r) => ({ r, d: sd[r.ref].disasters })).sort((p, q) => q.d.total - p.d.total);
    if (sRows.length) {
      dBody.insertAdjacentHTML("beforeend", `<h4 class="adv-h4">By ${esc(L().stateNoun)}</h4>`);
      barList(dBody, {
        ariaLabel: "Disaster activations by state",
        rows: sRows.map(({ r, d }) => ({ key: r.key, label: r.name, value: d.total, text: int(d.total), sub: Object.entries(d.by_hazard || {}).sort((p, q) => q[1] - p[1]).slice(0, 2).map(([h, v]) => `${h} ${v}`).join(" · "), color: "#cf6a4a", row: r })),
        onHover: (x) => link.hover(x ? rowsHighlight(states, [x.row]) : null),
        onClick: (x) => states.focus(x.row),
      });
    }
  }

  function flyTo(w) {
    if (!fin(w.x)) return;
    focusPoint(app, w.x, w.y, Math.min(app.cam.maxScale, Math.max(app.cam.scale, (app.cam.fitScale || 1) * 2.6)));
  }
  function topBy(rows, k, n, asc) {
    return rows.filter((r) => fin(r.v[k])).sort((a, b) => (asc ? a.v[k] - b.v[k] : b.v[k] - a.v[k])).slice(0, n);
  }

  el.insertAdjacentHTML("beforeend", sourcesHtml(data, [...(won?.sources || []), "abs_census_gcp_2021", "nema_drfa_activations", "abs_lga_2021"], [
    "World Heritage places are listed as DCCEEW records them; respect notes name the Traditional Owners as the managing agency does. No sacred site, rock art or ancestral place is drawn.",
    "Religion is self-reported affiliation on an optional Census question, not attendance.",
    "Long-term conditions are self-reported, doctor-diagnosed conditions, age-standardised; they also reflect access to doctors.",
    "A disaster activation unlocks joint Commonwealth–state funding; it is not a measure of damage, and state practice differs.",
    `Faith: ${sourceNote(data, "faith")} Health: ${sourceNote(data, "health")} The largest religion is ≈ (a hex plurality).`,
  ]));

  return {
    onMapHover(h) {
      const c = h.cell;
      if (tradBars) tradBars.setHot(c >= 0 && fin(lTrad.values[c]) ? String(lTrad.values[c]) : null);
      if (disHist) disHist.setHot(c >= 0 && fin(lDis.values[c]) ? disHist.binOf(lDis.values[c])?.i ?? null : null);
      const w = c >= 0 ? wonders.find((x) => cellsOf(x).includes(c)) : null;
      for (const b of wonderBars) b.setHot(w ? w.key : null);
    },
  };
}
