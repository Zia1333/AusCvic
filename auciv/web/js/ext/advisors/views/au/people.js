// People advisor (Australia): population (ERP), growth, density by SA2, age, birthplace and veterans.
import { esc, fin, colorScale, robustDomain, RAMPS } from "../../core/util.js";
import { pct, int, signedPct, count3, fmtShort, fmtValue } from "../../core/fmt.js";
import { barList, histogram, rampLegend } from "../../core/charts.js";
import { createScatter } from "../../core/scatter.js";
import { section, tiles, segmented, mapPicker, frameBtn, sourcesHtml, topBy, lensButton } from "../../core/view.js";
import { rowsHighlight } from "../../core/data.js";
import { L } from "../../../../app/locale.js";
import { growthLensAU, ax } from "./shared.js";

export function mount(ctx) {
  const { app, data, el, link } = ctx;
  const n = data.nat;
  const { states, metros, counties } = data.levels;
  const nl = (id) => app.lensById?.get(id)?.national?.value ?? null;
  const cz = app.data.citizens?.national || {};

  el.insertAdjacentHTML("beforeend", tiles([
    { label: "Residents", value: count3(n.population), sub: `ERP 30 June ${data.nation.year || ""}` },
    { label: `Growth ${data.growthYears}`, value: signedPct(n.growth, 1), sub: "ERP, same borders" },
    { label: "Cities", value: int(metros.rows.length), sub: counties ? `${int(counties.rows.length)} SA2 areas mapped` : "" },
  ]));

  // --- the map --------------------------------------------------------------------------------------------------
  let gLevel = "metros";
  const mapRow = document.createElement("div");
  mapRow.className = "adv-sec adv-mapsec";
  el.appendChild(mapRow);
  const has = (id) => !!app.lensById?.get(id);
  const picker = mapPicker(ctx, mapRow, {
    value: "growth",
    options: [
      { value: "growth", label: "Growth", lens: () => growthLensAU(data, gLevel) },
      ...[["density", "Density"], ["age", "Age"], ["foreign_born", "Born overseas"], ["veterans", "Veterans"]].filter(([id]) => has(id)).map(([id, label]) => ({ value: id, label, lens: () => id })),
      { value: "terrain", label: "Terrain", lens: () => null },
    ],
  });

  // --- growth ---------------------------------------------------------------------------------------------------
  const gBody = section(el, { title: "Who is growing, who is shrinking", note: `Estimated Resident Population change ${esc(data.growthYears)} (ABS Regional population), on the 2021 borders both years. Australia: ${signedPct(n.growth)}.` });
  const gHost = document.createElement("div");
  segmented(gBody, { label: "Areas", value: gLevel, options: [{ value: "metros", label: "Cities" }, { value: "states", label: L().statesLabel }], onChange: (v) => { gLevel = v; drawGrowth(); if (picker.value === "growth") picker.refresh(); } });
  gBody.appendChild(gHost);
  function drawGrowth() {
    gHost.innerHTML = "";
    const lv = gLevel === "metros" ? metros : states;
    const k = gLevel === "metros" ? 8 : 8;
    const fast = topBy(lv.rows, (r) => r.v.growth, { n: k });
    const slow = topBy(lv.rows, (r) => r.v.growth, { n: gLevel === "metros" ? 8 : 0, asc: true });
    const max = Math.max(...[...fast, ...slow].map((x) => Math.abs(x.v)));
    const mk = (list) => list.map((x) => ({ key: x.r.key, label: x.r.name, sub: gLevel === "metros" ? x.r.sub : "", value: x.v, text: signedPct(x.v), tone: x.v >= n.growth ? "good" : x.v < 0 ? "bad" : null, row: x.r }));
    const opts = { diverging: true, max, onHover: (r) => link.hover(r ? rowsHighlight(lv, [r.row]) : null), onClick: (r) => lv.focus(r.row) };
    gHost.insertAdjacentHTML("beforeend", `<h4 class="adv-h4">${gLevel === "metros" ? "Fastest growing" : "All, fastest first"}</h4>`);
    barList(gHost, { ...opts, rows: mk(fast), ariaLabel: "Fastest growing" });
    if (slow.length) {
      gHost.insertAdjacentHTML("beforeend", `<h4 class="adv-h4">${slow.every((x) => x.v < 0) ? "Shrinking" : "Slowest growing"}</h4>`);
      barList(gHost, { ...opts, rows: mk(slow), ariaLabel: "Slowest growing" });
    }
  }
  drawGrowth();

  // --- density --------------------------------------------------------------------------------------------------
  let hist = null, pinnedBin = null;
  const binInfo = document.createElement("div");
  if (counties) {
    const dBody = section(el, { title: "How crowded", note: "SA2 areas by residents per km² (log scale; area includes inland water). Switch to <i>people</i> to weight each area by its residents: most Australians live in the dense tail. Hover a bar to see those areas; click to keep them outlined." });
    const dCtl = document.createElement("div");
    dCtl.className = "adv-row";
    dBody.appendChild(dCtl);
    let weighted = false;
    segmented(dCtl, { label: "Count", value: "areas", options: [{ value: "areas", label: "Areas" }, { value: "people", label: "People" }], onChange: (v) => { weighted = v === "people"; drawHist(); } });
    const dLens = document.createElement("button");
    dLens.type = "button";
    dLens.className = "adv-mini";
    dLens.textContent = "Colour the map by density";
    dLens.addEventListener("click", () => picker.set("density"));
    dCtl.appendChild(dLens);
    const histHost = document.createElement("div");
    dBody.appendChild(histHost);
    binInfo.className = "adv-brushinfo";
    dBody.appendChild(binInfo);
    const auDensity = nl("density");
    function drawHist() {
      histHost.innerHTML = "";
      hist = histogram(histHost, {
        values: counties.rows.map((r) => ({ key: r.key, v: r.v.density, w: r.v.population })), log: true, bins: 30, domain: [0.01, 20000], weighted, height: 130,
        fmt: (v) => fmtShort("float", v), unitLabel: "SA2 areas", weightFmt: (w) => `${count3(w)} people`,
        label: "Histogram of SA2 population density",
        colorOf: (_, t) => colorScale({ type: "seq", domain: [0, 1], ramp: RAMPS.heat })(t),
        markers: fin(auDensity) ? [{ v: auDensity, label: `Australia ${fmtValue("float", auDensity)}/km²` }] : [],
        onHover: (bin) => link.hover(bin ? rowsHighlight(counties, bin.keys.map((k) => counties.byKey.get(k)), { dim: true, label: `${fmtShort("float", bin.x0)}–${fmtShort("float", bin.x1)} people/km²` }) : null),
        onClick: (bin) => {
          pinnedBin = pinnedBin === bin.i ? null : bin.i;
          const rows = pinnedBin != null ? bin.keys.map((k) => counties.byKey.get(k)) : [];
          link.base(rows.length ? rowsHighlight(counties, rows, { dim: true }) : null, { frame: rows.length > 1 });
          binInfo.innerHTML = rows.length ? `<b>${int(rows.length)}</b> SA2s of ${fmtShort("float", bin.x0)}–${fmtShort("float", bin.x1)} people/km² · ${count3(rows.reduce((a, r) => a + (r.v.population || 0), 0))} people ${frameBtn()}<button type="button" class="adv-mini" data-clear>Clear</button>` : "";
        },
      });
    }
    binInfo.addEventListener("click", (e) => { if (e.target.closest("[data-clear]")) { pinnedBin = null; link.base(null); binInfo.innerHTML = ""; } });
    drawHist();
  }

  // --- age and birthplace (cities, Census) ----------------------------------------------------------------------
  const aBody = section(el, { title: "Age and birthplace", note: `Each dot is a city: median age across, share born overseas up (Census ${data.census}), size = population, colour = growth. Drag a rectangle to select cities; hover the map to find one here.` });
  const aCtl = document.createElement("div");
  aCtl.className = "adv-row";
  aBody.appendChild(aCtl);
  aCtl.innerHTML = `<span class="adv-note">Colour the map by</span><button type="button" class="adv-mini" data-map="age">median age</button><button type="button" class="adv-mini" data-map="foreign_born">born overseas</button>`;
  aCtl.addEventListener("click", (e) => { const v = e.target.closest("[data-map]")?.dataset.map; if (v) picker.set(v); });
  const gDom = robustDomain(metros.rows.map((r) => r.v.growth), 0.03) || [-0.05, 0.15];
  const gm = Math.max(Math.abs(gDom[0]), Math.abs(gDom[1]));
  const gColor = colorScale({ type: "div", domain: [-gm, gm], mid: 0 });
  const pts = metros.rows.filter((r) => fin(r.v.median_age) && fin(r.v.foreign_born));
  const scatter = createScatter(aBody, {
    height: 300,
    points: pts.map((r) => ({ key: r.key, x: r.v.median_age, y: r.v.foreign_born, s: r.v.population, c: r.v.growth, label: r.name, sub: r.sub, row: r })),
    x: { label: "Median age", fmt: (v) => String(+v.toFixed(0)) },
    y: { label: "Born overseas", fmt: (v) => fmtShort("pct", v) },
    size: { label: "Population", fmt: count3, max: 14, min: 2 },
    color: (c) => gColor(c), colorLabel: "Growth", colorFmt: (v) => signedPct(+v),
    labels: topBy(pts, (r) => r.v.population, { n: 8 }).map((x) => x.r.key),
    refX: fin(cz.age?.median ?? nl("age")) ? [{ v: cz.age?.median ?? nl("age"), label: "Australia" }] : [],
    refY: fin(cz.nativity?.foreign_born ?? nl("foreign_born")) ? [{ v: cz.nativity?.foreign_born ?? nl("foreign_born"), label: "Australia" }] : [],
    onHover: (p) => link.hover(p ? rowsHighlight(metros, [p.row]) : null),
    onClick: (p) => metros.focus(p.row),
    onBrush: (set) => {
      const sel = set ? metros.rows.filter((r) => set.has(r.key)) : [];
      link.base(sel.length ? rowsHighlight(metros, sel, { dim: true }) : null, { frame: sel.length > 1 });
      selInfo.innerHTML = sel.length ? `<b>${int(sel.length)}</b> cities · ${count3(sel.reduce((a, r) => a + (r.v.population || 0), 0))} people ${frameBtn()}<button type="button" class="adv-mini" data-clear>Clear</button>` : "";
    },
  });
  aBody.insertAdjacentHTML("beforeend", rampLegend({ ramp: RAMPS.div, domain: [-gm, gm], fmt: (v) => fmtShort("signed", v), label: `Population growth ${data.growthYears}`, mid: 0 }));
  const selInfo = document.createElement("div");
  selInfo.className = "adv-brushinfo";
  aBody.appendChild(selInfo);
  selInfo.addEventListener("click", (e) => { if (e.target.closest("[data-clear]")) { scatter.setSelected(null); link.base(null); selInfo.innerHTML = ""; } });

  // --- veterans -------------------------------------------------------------------------------------------------
  const vLens = app.lensById?.get("veterans");
  if (vLens) {
    const vBody = section(el, { title: "Veterans", note: `${esc(vLens.unit.replace(/^./, (c) => c.toUpperCase()))} (Census ${data.census}; Australia ${pct(vLens.national?.value)}). ${esc(vLens.note || "")} ≈ States and cities are means of their hexes weighted by residents.` });
    const vCtl = document.createElement("div");
    vCtl.className = "adv-row";
    vBody.appendChild(vCtl);
    let vLevel = "metros";
    segmented(vCtl, { label: "Areas", value: vLevel, options: [{ value: "metros", label: "Cities" }, { value: "states", label: L().statesLabel }], onChange: (v) => { vLevel = v; drawV(); } });
    const lb = lensButton(app, "veterans", "Veterans lens");
    if (lb) vCtl.appendChild(lb);
    const vHost = document.createElement("div");
    vBody.appendChild(vHost);
    function drawV() {
      vHost.innerHTML = "";
      const lv = vLevel === "metros" ? metros : states;
      const list = topBy(lv.rows, (r) => r.v.veterans, { n: vLevel === "metros" ? 10 : 8 });
      barList(vHost, {
        rank: true, ariaLabel: "Veterans share",
        rows: list.map((x) => ({ key: x.r.key, label: x.r.name, sub: vLevel === "metros" ? x.r.sub : "", value: x.v, text: ax(x.r, "veterans", pct(x.v)), row: x.r })),
        onHover: (r) => link.hover(r ? rowsHighlight(lv, [r.row]) : null),
        onClick: (r) => lv.focus(r.row),
      });
    }
    drawV();
  }

  el.insertAdjacentHTML("beforeend", sourcesHtml(data, ["abs_erp_regional", "abs_census_gcp_2021", "abs_sa2_2021"], [
    "The growth map colours each city's hexes by its own change; grey hexes are outside the cities. Switch the chart to states and territories to colour every hex.",
    `Population and growth are ERP (30 June); median age and birthplace are Census ${data.census} counts of the city's own SA2s, so they do not divide exactly.`,
    "SA2 density uses the ABS area including inland water.",
    "≈ State and city veteran shares average the hex values (each an SA2 figure spread by people); they are not the ABS's own figure for the area.",
  ]));

  return {
    onMapHover(h) {
      const r = h.cell >= 0 ? metros.rowAtCell(h.cell) : null;
      scatter.setHot(r ? r.key : null);
      if (hist && counties) {
        const c = h.cell >= 0 ? counties.rowAtCell(h.cell) : null;
        hist.setHot(c ? hist.binOf(c.v.density)?.i ?? null : null);
      }
    },
    onEscape() {
      if (scatter.selected || pinnedBin != null) {
        scatter.setSelected(null); pinnedBin = null; link.base(null); selInfo.innerHTML = ""; binInfo.innerHTML = "";
        return true;
      }
      return false;
    },
  };
}
