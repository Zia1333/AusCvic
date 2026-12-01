// Economy advisor (Australia): GDP and GSP, GDP by industry (ANZSIC), city GDP on the map, leading cities and who
// specialises in what (location quotients by place of work, districts.json).
import { esc, fin, ratio, colorScale, robustDomain, RAMPS } from "../../core/util.js";
import { money, pct, int, signedPct, count3, fmtShort } from "../../core/fmt.js";
import { barList, rampLegend, sizeLegend } from "../../core/charts.js";
import { createTable } from "../../core/table.js";
import { createScatter } from "../../core/scatter.js";
import { section, tiles, segmented, selectBox, sourcesHtml, frameBtn } from "../../core/view.js";
import { rowsHighlight } from "../../core/data.js";
import { icon } from "../../../../ui/icon.js";
import { hasIcon } from "../../../../icons.js";
import { nameHtml, ax } from "./shared.js";

const PER_PERSON_MIN = 100000; // GDP per person ranks cities of 100,000+ (a mine or a port swings a small one)
const indIcon = (k) => (hasIcon(`i-${k}`) ? icon(`i-${k}`, "•", { size: 14 }) : "");

export async function mount(ctx) {
  const { app, data, el, link, params } = ctx;
  const nation = app.data.nation;
  const n = nation.nation || {};
  const metros = data.levels.metros;
  const states = data.levels.states;
  const rows = metros.rows;
  const gdpInd = n.gdp_by_industry || {};
  const indName = (k) => nation.industries?.[k] || k;
  const fy = data.gdpFy;
  const districts = await app.loadData("districts").catch(() => null);

  // --- headline -------------------------------------------------------------------------------------------------
  // The top actual industry: ownership of dwellings is imputed rent (no jobs, no business), so it is left out here.
  const topInd = Object.entries(gdpInd).filter(([k, v]) => k !== "dwellings" && fin(v)).sort((a, b) => b[1] - a[1])[0];
  el.insertAdjacentHTML("beforeend", tiles([
    { label: `GDP ${fy}`, value: money(n.gdp), sub: "current prices, as published" },
    { label: "GDP per person", value: money(ratio(n.gdp, n.population)), sub: `÷ ERP ${nation.year || ""}` },
    { label: "Top industry", wrap: true, value: topInd ? indName(topInd[0]) : "–", sub: topInd ? `≈ ${pct(topInd[1] / n.gdp)} of GDP` : "" },
  ]));

  // --- GDP by industry ------------------------------------------------------------------------------------------
  const indBody = section(el, {
    title: "GDP by industry", kicker: "Australia",
    note: `≈ Each industry's gross value added ${esc(fy)}, scaled to GDP (the eight states' published figures summed). Hover an industry to light up the states and territories where it is a larger share of output than nationally; click it to rank the cities that specialise in it.`,
  });
  const indRows = Object.entries(gdpInd).filter(([, v]) => fin(v)).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({
    key: k, label: indName(k), value: v, text: `≈ ${money(v)}`, sub: pct(v / n.gdp), icon: indIcon(k),
  }));
  const shareOf = (o, k) => ratio(o.gdp_by_industry?.[k], o.gdp);
  const indBars = barList(indBody, {
    rows: indRows, ariaLabel: "GDP by industry",
    onHover: (r) => {
      if (!r) return link.hover(null);
      const nat = shareOf(n, r.key);
      const hot = states.rows.filter((s) => fin(shareOf(s.ref != null ? app.data.states[s.ref] : null, r.key)) && shareOf(app.data.states[s.ref], r.key) > nat);
      link.hover({ states: new Set(hot.map((s) => s.ref)), dimOthers: true, label: `${r.label}: above the national share` });
    },
    onClick: (r) => {
      if (r.key === "dwellings") { specInfo.innerHTML = `Ownership of dwellings has no jobs, so no city can specialise in it.`; specBody.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" }); return; }
      setIndustry(r.key);
      specBody.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
    },
  });
  const stTable = createTable(indBody, {
    caption: "GSP by state and territory", rank: true, maxHeight: 260, rows: states.rows.filter((r) => fin(r.v.gdp)),
    columns: [
      { key: "name", label: "State / territory", align: "l", width: "minmax(0,1.6fr)", value: (r) => r.name, text: (r) => r.name },
      { key: "gdp", label: `GSP ${fy}`, value: (r) => r.v.gdp, text: (r) => money(r.v.gdp), bar: { max: Math.max(...states.rows.map((r) => r.v.gdp || 0)), color: "rgba(224,181,76,.35)" } },
      { key: "gdp_pc", label: "Per person", value: (r) => r.v.gdp_pc, text: (r) => money(r.v.gdp_pc) },
      { key: "out", label: "Outside cities", value: (r) => r.v.gdp_outside, text: (r) => ax(r, "gdp_outside", pct(r.v.gdp_outside, 0)), title: "≈ Share of GSP produced outside the state's cities" },
    ],
    sort: { key: "gdp", dir: "desc" },
    onHover: (r) => link.hover(r ? rowsHighlight(states, [r]) : null),
    onClick: (r) => states.focus(r),
  });
  ctx.cleanup(() => stTable.destroy());

  // --- real growth by state (gdp_volume: chain volume measures) -------------------------------------------------
  const vol = (o) => o?.gdp_volume?.series || null;
  const natVol = vol(n);
  if (natVol && states.rows.some((r) => vol(app.data.states[r.ref]))) {
    const years = Object.keys(natVol).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
    const last = years[years.length - 1];
    const fyOf = (y) => `${y - 1}–${String(y % 100).padStart(2, "0")}`;
    const gBody = section(el, {
      title: "Real growth by state and territory",
      note: `Growth of gross state product in chain volume measures (prices held constant), to ${esc(fyOf(last))}, ABS State Accounts. Hover a bar to outline the state; the map takes the colours of the chosen period. Chain volumes are not additive across states.`,
    });
    let span = 5;
    const growthOf = (o, k) => {
      const s = vol(o);
      return s && fin(s[last]) && fin(s[last - k]) && s[last - k] > 0 ? s[last] / s[last - k] - 1 : null;
    };
    const gHost = document.createElement("div");
    segmented(gBody, {
      label: "Period", value: span,
      options: [1, 5, 10, 20].filter((k) => years.includes(last - k)).map((k) => ({ value: k, label: k === 1 ? "1 year" : `${k} years` })),
      onChange: (v) => { span = +v; drawGrowth(); },
    });
    gBody.appendChild(gHost);
    const gLegend = document.createElement("div");
    gBody.appendChild(gLegend);
    function drawGrowth() {
      gHost.innerHTML = "";
      for (const r of states.rows) r.v.gsp_real = growthOf(app.data.states[r.ref], span);
      const nat = growthOf(n, span);
      const list = states.rows.filter((r) => fin(r.v.gsp_real)).sort((a, b) => b.v.gsp_real - a.v.gsp_real);
      barList(gHost, {
        ariaLabel: "Real GSP growth by state",
        rows: list.map((r) => ({ key: r.key, label: r.name, value: r.v.gsp_real, text: signedPct(r.v.gsp_real), tone: fin(nat) ? (r.v.gsp_real >= nat ? "good" : "bad") : null, row: r })),
        onHover: (x) => link.hover(x ? rowsHighlight(states, [x.row]) : null),
        onClick: (x) => states.focus(x.row),
      });
      gLegend.innerHTML = `<p class="adv-note">Australia (GDP): <b>${signedPct(nat)}</b> from ${esc(fyOf(last - span))} to ${esc(fyOf(last))}.</p>`;
      const vals = list.map((r) => r.v.gsp_real);
      const lens = {
        id: `adv-au-gsp-real-${span}`, group: "prosperity", name: `Real GSP growth, ${span} yr`, icon: "layers", emoji: "📈",
        unit: `chain volume change, ${fyOf(last - span)} to ${fyOf(last)}`, format: "pct", scale: "linear",
        domain: [Math.min(0, ...vals), Math.max(0.01, ...vals)], ramp: RAMPS.gold, higher_is: "good", source: "abs_state_accounts",
        description: "Growth of gross state product in chain volume measures (ABS State Accounts), by state and territory.",
        values: Array.from({ length: app.w.grid.size }, (_, i) => { const o = app.w.raw.owner[i]; return o >= 0 ? states.rows[o]?.v.gsp_real ?? null : null; }),
      };
      if (showGrowth) ctx.setLens(lens);
      gBody._lens = lens;
    }
    let showGrowth = false;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "adv-mini";
    btn.textContent = "Colour the map by real growth";
    btn.addEventListener("click", () => { showGrowth = !showGrowth; btn.setAttribute("aria-pressed", String(showGrowth)); ctx.setLens(showGrowth ? gBody._lens : null); });
    gBody.insertBefore(btn, gHost);
    drawGrowth();
  }

  // --- map: city GDP circles ------------------------------------------------------------------------------------
  const mapBody = section(el, { title: "City economies on the map", note: "Each circle is a city: its area is the city's ≈ GDP, its colour ≈ GDP per person. Hover a circle for the numbers; click it to open the city." });
  const ppDomain = robustDomain(rows.filter((r) => r.v.population >= PER_PERSON_MIN).map((r) => r.v.gdp_pc), 0.03, true) || [50000, 150000];
  const ppColor = colorScale({ type: "seq", domain: ppDomain, ramp: RAMPS.gold });
  const gMax = Math.max(...rows.map((r) => r.v.gdp || 0));
  const bubbles = ctx.bubbles("gdp", {
    rMax: 30, minR: 2, alpha: 0.6,
    tip: (b) => `<b>${esc(b.row.name)}</b> <span class="sub">${esc(b.row.sub)}</span><br>GDP <b>${ax(b.row, "gdp", money(b.row.v.gdp))}</b> · per person <b>${ax(b.row, "gdp_pc", money(b.row.v.gdp_pc))}</b><br>${count3(b.row.v.population)} people`,
    onHover: (b) => { table.setHot(b ? b.key : null); scatter.setHot(b ? b.key : null); specTable.setHot(b ? b.key : null); link.hover(b ? rowsHighlight(metros, [b.row]) : null); },
    onClick: (b) => app.selectCity(b.row.ref),
  });
  const bubbleItems = rows.filter((r) => fin(r.v.gdp)).map((r) => ({ key: r.key, x: app.w.grid.cx(r.ref.cell), y: app.w.grid.cy(r.ref.cell), value: r.v.gdp, color: ppColor(r.v.gdp_pc), row: r }));
  bubbles.set(bubbleItems, { vMax: gMax });
  const showBubbles = document.createElement("label");
  showBubbles.className = "adv-check";
  showBubbles.innerHTML = `<input type="checkbox" checked> Show GDP circles`;
  showBubbles.querySelector("input").addEventListener("change", (e) => bubbles.set(e.target.checked ? bubbleItems : [], { vMax: gMax }));
  mapBody.appendChild(showBubbles);
  mapBody.insertAdjacentHTML("beforeend", rampLegend({ ramp: RAMPS.gold, domain: ppDomain, fmt: money, label: "≈ GDP per person" })
    + sizeLegend([1e10, 1e11, 5e11].filter((v) => v <= gMax), (v) => 30 * Math.sqrt(v / gMax), money, "Circle area = ≈ GDP (at the home zoom)"));

  // --- leaders --------------------------------------------------------------------------------------------------
  const lBody = section(el, { title: "Leading cities", note: `GDP per person ranks only cities of ${count3(PER_PERSON_MIN)}+ people (a mine or a port swings a small one). Growth is population (ERP ${esc(data.growthYears)}).` });
  const big = rows.filter((r) => (r.v.population || 0) >= PER_PERSON_MIN);
  const cols = [
    { key: "name", label: "City", align: "l", value: (r) => r.name, html: nameHtml },
    { key: "gdp", label: "GDP", value: (r) => r.v.gdp, text: (r) => ax(r, "gdp", money(r.v.gdp)), bar: { max: gMax, color: "rgba(224,181,76,.35)" } },
    { key: "gdp_pc", label: "Per person", value: (r) => r.v.gdp_pc, text: (r) => ax(r, "gdp_pc", money(r.v.gdp_pc)) },
    { key: "growth", label: "Growth", value: (r) => r.v.growth, text: (r) => signedPct(r.v.growth) },
  ];
  segmented(lBody, {
    label: "Rank by", value: "gdp",
    options: [{ value: "gdp", label: "Largest" }, { value: "gdp_pc", label: "Per person" }, { value: "growth", label: "Fastest growing" }],
    onChange: (v) => { table.setRows(v === "gdp_pc" ? big : rows); table.setColumns(cols, { key: v, dir: "desc" }); },
  });
  const table = createTable(lBody, {
    caption: "Cities by GDP", columns: cols, rows, sort: { key: "gdp", dir: "desc" }, rank: true, maxHeight: 280,
    search: "Search cities",
    onHover: (r) => { link.hover(r ? rowsHighlight(metros, [r]) : null); bubbles.setHot(r ? r.key : null); scatter.setHot(r ? r.key : null); },
    onClick: (r) => app.selectCity(r.ref),
  });
  lBody.insertAdjacentHTML("beforeend", `<p class="adv-note">≈ City GDP is an estimate (Canberra's is the ACT's published GSP).</p>`);

  // --- specialisation -------------------------------------------------------------------------------------------
  const dc = districts?.cities || {};
  const dInd = districts?.industries || {};
  const natEmp = districts?.national?.emp;
  const specBody = section(el, {
    title: "Who specialises in what",
    note: `Location quotient: an industry's share of the jobs located in a city ÷ its share of jobs in Australia (Census ${data.census}, place of work, ANZSIC 2006). ×2 means twice as concentrated as the country. The 10 most specialised cities are outlined on the map.`,
  });
  const divKeys = Object.keys(nation.industries || {}).filter((k) => k !== "dwellings");
  const divLetter = new Map(Object.entries(dInd).filter(([, v]) => v.level === "division").map(([code, v]) => [v.division, code]));
  const subOpts = Object.entries(dInd).filter(([, v]) => v.level === "subdivision").sort((a, b) => a[0].localeCompare(b[0]))
    .map(([code, v]) => ({ value: `s:${code}`, label: `${code} ${v.title}`, group: `Subdivisions: ${indName(v.division)}` }));
  let industry = params.industry && (divKeys.includes(params.industry) || params.industry.startsWith("s:")) ? params.industry : "mining";
  const indSel = selectBox(specBody, {
    label: "Industry", value: industry,
    options: [...divKeys.map((k) => ({ value: k, label: indName(k), group: "Divisions" })), ...subOpts],
    onChange: (v) => setIndustry(v),
  });
  const specInfo = document.createElement("p");
  specInfo.className = "adv-note";
  specBody.appendChild(specInfo);
  const cell = (r, k = industry) => {
    const c = dc[r.key];
    if (!c) return null;
    return k.startsWith("s:") ? c.subdivisions?.[k.slice(2)] || null : c.divisions?.[k] || null;
  };
  const lq = (r) => cell(r)?.[1] ?? null;
  const jobs = (r) => cell(r)?.[0] ?? null;
  const specCols = (maxLq) => [
    { key: "name", label: "City", align: "l", value: (r) => r.name, html: nameHtml },
    { key: "jobs", label: "Jobs", value: jobs, text: (r) => count3(jobs(r)) },
    { key: "share", label: "Share of jobs", value: (r) => ratio(jobs(r), dc[r.key]?.emp), text: (r) => pct(ratio(jobs(r), dc[r.key]?.emp)) },
    { key: "lq", label: "LQ", value: lq, text: (r) => (fin(lq(r)) ? `×${lq(r).toFixed(2)}` : "–"), bar: { max: maxLq, color: "rgba(74,134,214,.45)" } },
  ];
  const specTable = createTable(specBody, {
    caption: "Most specialised cities", rank: true, maxHeight: 280, rows: [], search: "Search cities",
    columns: specCols(2), sort: { key: "lq", dir: "desc" },
    onHover: (r) => { link.hover(r ? rowsHighlight(metros, [r]) : null); scatter.setHot(r ? r.key : null); bubbles.setHot(r ? r.key : null); },
    onClick: (r) => app.selectCity(r.ref),
  });
  if (!districts) specInfo.textContent = "districts.json is not built, so location quotients are missing.";

  // --- scatter --------------------------------------------------------------------------------------------------
  const scBody = section(el, { title: "Growth vs output", note: "Each dot is a city: ≈ GDP per person across, population growth up, size = population, colour = specialisation in the chosen industry. Drag a rectangle to select cities and outline them on the map." });
  const legendEl = document.createElement("div");
  const scatter = createScatter(scBody, {
    points: [], height: 300,
    x: { label: "≈ GDP per person", fmt: (v) => money(v), log: true },
    y: { label: `Population growth ${data.growthYears}`, fmt: (v) => fmtShort("signed", v) },
    size: { label: "Population", fmt: count3, max: 15, min: 2 },
    refY: [{ v: n.growth ?? 0, label: `Australia ${signedPct(n.growth)}` }],
    onHover: (p) => { link.hover(p ? rowsHighlight(metros, [p.row]) : null); bubbles.setHot(p ? p.key : null); table.setHot(p ? p.key : null, false); },
    onClick: (p) => app.selectCity(p.row.ref),
    onBrush: (set) => {
      const sel = set ? rows.filter((r) => set.has(r.key)) : [];
      link.base(sel.length ? rowsHighlight(metros, sel, { dim: true }) : specHighlight(), { frame: sel.length > 1 });
      bubbles.setSelected(set);
      brushInfo.innerHTML = sel.length ? brushSummary(sel) : "";
    },
  });
  scBody.appendChild(legendEl);
  const brushInfo = document.createElement("div");
  brushInfo.className = "adv-brushinfo";
  scBody.appendChild(brushInfo);
  function brushSummary(sel) {
    const pop = sel.reduce((a, r) => a + (r.v.population || 0), 0);
    const gdp = sel.reduce((a, r) => a + (r.v.gdp || 0), 0);
    return `<b>${sel.length}</b> ${sel.length === 1 ? "city" : "cities"} selected · ${count3(pop)} people · ≈ ${money(gdp)} GDP (≈ ${pct(gdp / n.gdp)} of Australia's) ${frameBtn()}<button type="button" class="adv-mini" data-clear>Clear</button>`;
  }
  const clearBrush = () => { scatter.setSelected(null); link.base(specHighlight()); bubbles.setSelected(null); brushInfo.innerHTML = ""; };
  brushInfo.addEventListener("click", (e) => { if (e.target.closest("[data-clear]")) clearBrush(); });

  function drawScatter() {
    const dom = robustDomain(rows.map(lq), 0.03, true) || [0.5, 2];
    const spec = { type: "seq", domain: [Math.max(0.1, dom[0]), Math.max(1.5, dom[1])], log: true, ramp: RAMPS.seq };
    const cs = colorScale(spec);
    legendEl.innerHTML = rampLegend({ ramp: spec.ramp, domain: spec.domain, fmt: (v) => `×${v.toFixed(1)}`, log: true, label: `Specialisation in ${industryLabel(industry).toLowerCase()}` });
    const labels = [...rows].sort((a, b) => (b.v.population || 0) - (a.v.population || 0)).slice(0, 8).map((r) => r.key);
    scatter.update({
      points: rows.filter((r) => fin(r.v.gdp_pc) && fin(r.v.growth)).map((r) => ({ key: r.key, x: r.v.gdp_pc, y: r.v.growth, s: r.v.population, c: lq(r), label: r.name, sub: r.sub, row: r })),
      color: (c) => cs(c), labels, colorLabel: "LQ", colorFmt: (v) => (fin(+v) ? `×${(+v).toFixed(2)}` : "–"),
    });
  }

  let specTop = [];
  const specHighlight = () => (specTop.length ? rowsHighlight(metros, specTop, { ringMax: 10 }) : null);
  function industryLabel(k) { return k.startsWith("s:") ? dInd[k.slice(2)]?.title || k.slice(2) : indName(k); }
  function setIndustry(k) {
    industry = k;
    indSel.set(k);
    const list = rows.filter((r) => fin(lq(r))).sort((a, b) => lq(b) - lq(a));
    specTop = list.slice(0, 10);
    specTable.setColumns(specCols(Math.max(1, ...list.slice(0, 30).map(lq))), { key: "lq", dir: "desc" });
    specTable.setRows(list);
    const code = k.startsWith("s:") ? k.slice(2) : divLetter.get(k);
    const natJobs = dInd[code]?.us_emp;
    if (districts) specInfo.innerHTML = `Australia: <b>${pct(ratio(natJobs, natEmp))}</b> of jobs (${count3(natJobs)}) are in ${esc(industryLabel(k).toLowerCase())}. Blank LQs: fewer than ${int(districts.rule?.lq_min_jobs ?? 20)} jobs in the city.`;
    if (!scatter.selected) link.base(specHighlight());
    indBars.setSelected(k.startsWith("s:") ? dInd[k.slice(2)]?.division : k);
    drawScatter();
  }
  setIndustry(industry);

  el.insertAdjacentHTML("beforeend", sourcesHtml(data, ["abs_state_accounts", "abs_census_wpp_2021", "abs_census_gcp_2021", "abs_erp_regional", "abs_m1_city_set"], [
    `≈ City GDP: ${esc(data.goldMethod())}`,
    esc(nation.gdp_note || ""),
    `GDP is the financial year ${esc(fy)}; population is ERP at 30 June ${esc(nation.year)}; specialisation is Census ${esc(data.census)} jobs by place of work. Per-person figures divide numbers from different years.`,
    "State GSP and Australia's GDP are as the ABS publishes them; GDP by industry is each state's gross value added scaled to GSP (≈).",
  ].filter(Boolean)));

  return {
    onMapHover(h) {
      const r = h.cell >= 0 ? metros.rowAtCell(h.cell) : null;
      scatter.setHot(r ? r.key : null);
      specTable.setHot(r ? r.key : null);
      table.setHot(r ? r.key : null);
      const s = h.cell >= 0 ? states.rowAtCell(h.cell) : null;
      stTable.setHot(s ? s.key : null);
    },
    onEscape() {
      if (scatter.selected) { clearBrush(); return true; }
      return false;
    },
    destroy() { table.destroy(); specTable.destroy(); },
  };
}
