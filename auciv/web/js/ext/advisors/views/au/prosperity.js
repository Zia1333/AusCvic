// Prosperity & Housing advisor (Australia): household income, rent and mortgage, house prices where the ABS
// publishes them, rent burden (renters paying more than 30% of income), SEIFA disadvantage and unemployment.
import { esc, fin, colorScale, RAMPS } from "../../core/util.js";
import { money, dollars, pct, int, count3, fmtShort } from "../../core/fmt.js";
import { barList, histogram, rampLegend } from "../../core/charts.js";
import { createTable } from "../../core/table.js";
import { createScatter } from "../../core/scatter.js";
import { section, tiles, segmented, lensButton, sourcesHtml, topBy, frameBtn } from "../../core/view.js";
import { rowsHighlight } from "../../core/data.js";
import { L, monthLabel, labourForceLabel, quarterLabel } from "../../../../app/locale.js";
import { nameHtml, ax } from "./shared.js";

export function mount(ctx) {
  const { app, data, el, link } = ctx;
  const n = data.nat;
  const { states, metros, counties } = data.levels;
  const lf = n.unemployment_latest;
  const hvb = n.home_value_basis;
  const stPeriod = (app.data.states || []).find((s) => s.unemployment_latest)?.unemployment_latest?.period;

  el.insertAdjacentHTML("beforeend", tiles([
    { label: "Household income", value: dollars(n.median_income), sub: `median per year; rent ${dollars(n.median_rent)}/mo (Census ${data.census})` },
    { label: "Dwelling price", value: money(n.home_value), sub: hvb ? `${hvb.stat}, ${quarterLabel(hvb.period)}` : "" },
    { label: "Unemployment", value: pct(lf?.rate ?? n.unemployment), sub: lf ? labourForceLabel(lf) : `Census ${data.census}` },
  ]));

  // --- rent and income (all cities) -----------------------------------------------------------------------------
  const aBody = section(el, { title: "Rent and income", note: `Each dot is a city: median household income across, median rent up (Census ${data.census}), colour = the share of renters paying more than 30% of their income. Drag a rectangle to select cities; hover the map to find one here.` });
  const aCtl = document.createElement("div");
  aCtl.className = "adv-row";
  aBody.appendChild(aCtl);
  for (const [id, label] of [["income", "Income lens"], ["rent", "Rent lens"]]) {
    const b = lensButton(app, id, label);
    if (b) aCtl.appendChild(b);
  }
  const burdenDomain = [0.25, 0.45];
  const burdenColor = colorScale({ type: "seq", domain: burdenDomain, ramp: RAMPS.heat });
  const cityRows = metros.rows.filter((r) => fin(r.v.median_income) && fin(r.v.median_rent));
  const scatter = createScatter(aBody, {
    height: 300,
    points: cityRows.map((r) => ({ key: r.key, x: r.v.median_income, y: r.v.median_rent, s: r.v.population, c: r.v.rent_burden, label: r.name, sub: r.sub, row: r })),
    x: { label: "Median household income (A$ / year)", fmt: money },
    y: { label: "Median rent (A$ / month)", fmt: money },
    size: { label: "Population", fmt: count3, max: 14, min: 2 },
    color: (c) => burdenColor(c), colorLabel: "Renters paying > 30%", colorFmt: (v) => pct(+v),
    labels: topBy(cityRows, (r) => r.v.population, { n: 8 }).map((x) => x.r.key),
    refX: [{ v: n.median_income, label: "Australia" }], refY: [{ v: n.median_rent, label: "Australia" }],
    onHover: (p) => { link.hover(p ? rowsHighlight(metros, [p.row]) : null); hTable.setHot(p ? p.key : null, false); },
    onClick: (p) => metros.focus(p.row),
    onBrush: (set) => {
      const sel = set ? metros.rows.filter((r) => set.has(r.key)) : [];
      link.base(sel.length ? rowsHighlight(metros, sel, { dim: true }) : null, { frame: sel.length > 1 });
      hTable.setSelected(set);
      selInfo.innerHTML = sel.length ? `<b>${int(sel.length)}</b> ${sel.length === 1 ? "city" : "cities"} selected · ${count3(sel.reduce((a, r) => a + (r.v.population || 0), 0))} people ${frameBtn()}<button type="button" class="adv-mini" data-clear>Clear</button>` : "";
    },
  });
  aBody.insertAdjacentHTML("beforeend", rampLegend({ ramp: RAMPS.heat, domain: burdenDomain, fmt: (v) => pct(v, 0), label: "Renting households paying more than 30% of income" }));
  const selInfo = document.createElement("div");
  selInfo.className = "adv-brushinfo";
  aBody.appendChild(selInfo);
  const clearSel = () => { scatter.setSelected(null); hTable.setSelected(null); link.base(null); selInfo.innerHTML = ""; };
  selInfo.addEventListener("click", (e) => { if (e.target.closest("[data-clear]")) clearSel(); });

  // --- housing table --------------------------------------------------------------------------------------------
  const hBody = section(el, { title: "Housing costs", note: `House prices are published for the capital cities only (ABS median established house price${hvb ? `, ${esc(quarterLabel(hvb.period))}` : ""}); states show the ABS mean dwelling price. Other cities have no official figure (–). Mortgage repayments are a housing cost, not a home value.` });
  let hLevel = "metros";
  segmented(hBody, { label: "Areas", value: hLevel, options: [{ value: "metros", label: "Cities" }, { value: "states", label: L().statesLabel }], onChange: (v) => { hLevel = v; drawHousing(); } });
  const hCols = () => [
    { key: "name", label: hLevel === "metros" ? "City" : "State / territory", align: "l", width: "minmax(0,1.5fr)", value: (r) => r.name, html: hLevel === "metros" ? nameHtml : (r) => esc(r.name) },
    { key: "rent", label: "Rent / mo", value: (r) => r.v.median_rent, text: (r) => dollars(r.v.median_rent) },
    { key: "mort", label: "Mortgage / mo", short: "Mort&shy;gage / mo", value: (r) => r.v.median_mortgage, text: (r) => dollars(r.v.median_mortgage) },
    { key: "price", label: hLevel === "metros" ? "House price" : "Dwelling price", value: (r) => r.v.home_value, text: (r) => money(r.v.home_value) },
    // Only a median price is divided by a median income (the capitals), never a mean dwelling price.
    ...(hLevel === "metros" ? [{ key: "pi", label: "Price ÷ income", value: (r) => r.v.price_income, text: (r) => (fin(r.v.price_income) ? `×${r.v.price_income.toFixed(1)}` : "–"), title: "Median house price ÷ median household income (years of income)" }] : []),
  ];
  const hTable = createTable(hBody, {
    caption: "Housing costs", rank: true, maxHeight: 280, rows: [], columns: hCols(), search: "Search places",
    sort: { key: "price", dir: "desc" },
    onHover: (r) => { link.hover(r ? rowsHighlight(hLevel === "metros" ? metros : states, [r]) : null); if (hLevel === "metros") scatter.setHot(r ? r.key : null); },
    onClick: (r) => (hLevel === "metros" ? metros : states).focus(r),
  });
  function drawHousing() {
    hTable.setColumns(hCols(), { key: "price", dir: "desc" });
    hTable.setRows((hLevel === "metros" ? metros : states).rows);
  }
  drawHousing();

  // --- rent burden ----------------------------------------------------------------------------------------------
  const rBody = section(el, { title: "Rent burden", note: `${esc(L().rentBurdenTip)} A share of renting households, not rent ÷ income. Australia: ${pct(n.rent_burden)}.` });
  const rentRows = (list) => list.map((x) => ({ key: x.r.key, label: x.r.name, sub: `${dollars(x.r.v.median_rent)}/mo`, value: x.v, text: pct(x.v), tone: x.v > n.rent_burden * 1.03 ? "bad" : x.v < n.rent_burden * 0.97 ? "good" : null, row: x.r }));
  const rOpts = { onHover: (r) => link.hover(r ? rowsHighlight(metros, [r.row]) : null), onClick: (r) => metros.focus(r.row) };
  const hi = topBy(metros.rows, (r) => r.v.rent_burden, { n: 10 });
  const lo = topBy(metros.rows, (r) => r.v.rent_burden, { n: 5, asc: true });
  const rmax = Math.max(...hi.map((x) => x.v));
  rBody.insertAdjacentHTML("beforeend", `<h4 class="adv-h4">Heaviest</h4>`);
  barList(rBody, { ...rOpts, rows: rentRows(hi), max: rmax, ariaLabel: "Heaviest rent burden" });
  rBody.insertAdjacentHTML("beforeend", `<h4 class="adv-h4">Lightest</h4>`);
  barList(rBody, { ...rOpts, rows: rentRows(lo), max: rmax, ariaLabel: "Lightest rent burden" });

  // --- SEIFA ----------------------------------------------------------------------------------------------------
  let seifaHist = null, seifaTable = null;
  const irsdLens = app.lensById?.get("irsd");
  if (counties && counties.field("irsd")) {
    const sBody = section(el, { title: "Disadvantage (SEIFA)", note: `SA2 areas by their SEIFA 2021 Index of Relative Socio-economic Disadvantage: higher scores are less disadvantaged, and Australia is 1,000 by definition. ${esc(irsdLens?.note || "An area index, not a poverty rate.")} Hover a bar to outline those areas.` });
    const sCtl = document.createElement("div");
    sCtl.className = "adv-row";
    sBody.appendChild(sCtl);
    let weighted = false;
    segmented(sCtl, { label: "Count", value: "areas", options: [{ value: "areas", label: "Areas" }, { value: "people", label: "People" }], onChange: (v) => { weighted = v === "people"; drawSeifa(); } });
    const lb = lensButton(app, "irsd", "Disadvantage lens");
    if (lb) sCtl.appendChild(lb);
    const host = document.createElement("div");
    sBody.appendChild(host);
    const scored = counties.rows.filter((r) => fin(r.v.irsd));
    const ramp = irsdLens?.ramp || RAMPS.seq;
    function drawSeifa() {
      host.innerHTML = "";
      seifaHist = histogram(host, {
        values: scored.map((r) => ({ key: r.key, v: r.v.irsd, w: r.v.population })), bins: 30, domain: [600, 1200], height: 120, weighted,
        fmt: (v) => int(v), unitLabel: "SA2 areas", weightFmt: (w) => `${count3(w)} people`, label: "Histogram of SA2 IRSD scores",
        colorOf: (_, t) => colorScale({ type: "seq", domain: [0, 1], ramp })(t),
        markers: [{ v: 1000, label: "Australia 1,000" }],
        onHover: (bin) => link.hover(bin ? rowsHighlight(counties, bin.keys.map((k) => counties.byKey.get(k)), { dim: true, label: `IRSD ${int(bin.x0)}–${int(bin.x1)}` }) : null),
      });
    }
    drawSeifa();
    sBody.insertAdjacentHTML("beforeend", `<p class="adv-note">${int(counties.rows.length - scored.length)} SA2s have no score (the ABS leaves areas with very few people unscored).</p>`);
    seifaTable = createTable(sBody, {
      caption: "SA2 areas by disadvantage", rank: true, maxHeight: 240, rows: scored, search: "Search SA2 areas",
      columns: [
        { key: "name", label: "SA2", align: "l", width: "minmax(0,1.6fr)", value: (r) => r.name, html: nameHtml },
        { key: "population", label: "People", value: (r) => r.v.population, text: (r) => count3(r.v.population) },
        { key: "irsd", label: "IRSD", value: (r) => r.v.irsd, text: (r) => int(r.v.irsd) },
        { key: "dec", label: "Decile", value: (r) => r.v.irsd_decile, text: (r) => (fin(r.v.irsd_decile) ? String(r.v.irsd_decile) : "–"), title: "1 = the most disadvantaged 10% of SA2s" },
        { key: "income", label: "Income", value: (r) => r.v.income, text: (r) => money(r.v.income) },
      ],
      sort: { key: "irsd", dir: "asc" },
      onHover: (r) => link.hover(r ? rowsHighlight(counties, [r]) : null),
      onClick: (r) => counties.focus(r),
    });
    ctx.cleanup(() => seifaTable.destroy());
  }

  // --- unemployment ---------------------------------------------------------------------------------------------
  const uBody = section(el, { title: "Unemployment", note: `Census ${data.census}: unemployed ÷ labour force, where people live (the only rate published for cities). States also show the latest ABS Labour Force trend rate${stPeriod ? ` (${esc(monthLabel(stPeriod))})` : ""}.` });
  const uHost = document.createElement("div");
  let uLevel = "metros";
  segmented(uBody, { label: "Areas", value: uLevel, options: [{ value: "metros", label: "Cities" }, { value: "states", label: L().statesLabel }], onChange: (v) => { uLevel = v; drawU(); } });
  uBody.appendChild(uHost);
  function drawU() {
    uHost.innerHTML = "";
    const lvU = uLevel === "states" ? states : metros;
    const tone = (v) => (v > n.unemployment * 1.03 ? "bad" : v < n.unemployment * 0.97 ? "good" : null);
    const o = { onHover: (r) => link.hover(r ? rowsHighlight(lvU, [r.row]) : null), onClick: (r) => lvU.focus(r.row) };
    if (uLevel === "states") {
      const list = topBy(states.rows, (r) => r.v.unemployment, { n: 8 });
      const max = Math.max(...list.map((x) => Math.max(x.v, x.r.v.unemp_latest || 0)));
      uHost.insertAdjacentHTML("beforeend", `<h4 class="adv-h4">Census ${data.census} (Australia ${pct(n.unemployment)})</h4>`);
      barList(uHost, { ...o, max, rows: list.map((x) => ({ key: x.r.key, label: x.r.name, value: x.v, text: pct(x.v), tone: tone(x.v), row: x.r })) });
      const latest = topBy(states.rows, (r) => r.v.unemp_latest, { n: 8 });
      uHost.insertAdjacentHTML("beforeend", `<h4 class="adv-h4">Latest, Labour Force trend (Australia ${pct(lf?.rate)} seasonally adjusted)</h4>`);
      barList(uHost, { ...o, max, rows: latest.map((x) => ({ key: x.r.key, label: x.r.name, value: x.v, text: pct(x.v), tone: lf ? (x.v > lf.rate * 1.03 ? "bad" : x.v < lf.rate * 0.97 ? "good" : null) : null, row: x.r })) });
      return;
    }
    const high = topBy(metros.rows, (r) => r.v.unemployment, { n: 8 });
    const low = topBy(metros.rows, (r) => r.v.unemployment, { n: 8, asc: true });
    const max = Math.max(...high.map((x) => x.v));
    const mk = (list) => list.map((x) => ({ key: x.r.key, label: x.r.name, sub: x.r.sub, value: x.v, text: pct(x.v), tone: tone(x.v), row: x.r }));
    uHost.insertAdjacentHTML("beforeend", `<h4 class="adv-h4">Highest</h4>`);
    barList(uHost, { ...o, max, rows: mk(high) });
    uHost.insertAdjacentHTML("beforeend", `<h4 class="adv-h4">Lowest</h4>`);
    barList(uHost, { ...o, max, rows: mk(low) });
  }
  drawU();

  el.insertAdjacentHTML("beforeend", sourcesHtml(data, ["abs_census_gcp_2021", "rdh_rent_affordability", "abs_dwelling_prices", "abs_seifa_2021_sa2", "abs_labour_force"], [
    `Incomes, rents, mortgages and the Census unemployment rate are from Census night ${data.census}, at ${data.census} prices; house prices are ${esc(hvb?.period ? quarterLabel(hvb.period) : "the latest quarter")}. Price ÷ income divides figures years apart.`,
    "House prices: medians of established house transfers for the capitals; states and Australia show the mean price of all residential dwellings, a different measure.",
    "Rent burden is the share of renting households paying more than 30% of household income on rent (Census RAID).",
    "SEIFA scores rank areas, not people: a mid-ranked SA2 can hold disadvantaged households. Hexes on the map average SA2 scores.",
    "The Labour Force rates are survey estimates for whole states (trend) and Australia (seasonally adjusted); they are not comparable with the Census rates.",
  ]));

  return {
    onMapHover(h) {
      const r = h.cell >= 0 ? metros.rowAtCell(h.cell) : null;
      scatter.setHot(r ? r.key : null);
      if (hLevel === "metros") hTable.setHot(r ? r.key : null);
      else { const s = h.cell >= 0 ? states.rowAtCell(h.cell) : null; hTable.setHot(s ? s.key : null); }
      if (seifaHist && counties) {
        const c = h.cell >= 0 ? counties.rowAtCell(h.cell) : null;
        seifaHist.setHot(c ? seifaHist.binOf(c.v.irsd)?.i ?? null : null);
      }
    },
    onEscape() {
      if (scatter.selected) { clearSel(); return true; }
      return false;
    },
    destroy() { hTable.destroy(); },
  };
}
