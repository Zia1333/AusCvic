// Knowledge advisor (Australia): degrees (Census), the Knowledge precinct (districts.json: universities and TAFE,
// computer services, data and publishing jobs by place of work) and the science workforce (the Science yield).
import { esc, fin, ratio } from "../../core/util.js";
import { pct, int, count3, money } from "../../core/fmt.js";
import { barList } from "../../core/charts.js";
import { createTable } from "../../core/table.js";
import { section, tiles, segmented, mapPicker, sourcesHtml, topBy } from "../../core/view.js";
import { rowsHighlight } from "../../core/data.js";
import { L } from "../../../../app/locale.js";
import { levelLens, nameHtml, ax } from "./shared.js";

export async function mount(ctx) {
  const { app, data, el, link } = ctx;
  const n = data.nat;
  const { states, metros } = data.levels;
  const districts = await app.loadData("districts").catch(() => null);
  const degLens = app.lensById?.get("bachelors");
  const sci = (data.nation.yields || []).find((y) => y.key === "science");
  const kCat = (districts?.catalog || []).find((c) => c.id === "knowledge") || null;
  const dc = districts?.cities || {};
  const kOf = (r) => (dc[r.key]?.districts || []).find((d) => d.id === "knowledge") || null;
  const kCities = metros.rows.filter((r) => kOf(r));
  const natDeg = app.data.citizens?.national?.education?.bachelors_plus ?? degLens?.national?.value ?? null;

  el.insertAdjacentHTML("beforeend", tiles([
    { label: "Degrees", value: pct(natDeg), sub: "of people 25+, bachelor or higher" },
    { label: `${sci?.label || "Science"} workers`, value: count3(n.yields?.science), sub: `${pct(ratio(n.yields?.science, n.employed))} of employed` },
    ...(kCat ? [{ label: kCat.name, value: `${int(kCities.length)} cities`, sub: "pass the district rule" }] : []),
  ]));

  // --- map ------------------------------------------------------------------------------------------------------
  const mapRow = document.createElement("div");
  mapRow.className = "adv-sec adv-mapsec";
  el.appendChild(mapRow);
  mapPicker(ctx, mapRow, {
    value: degLens ? "deg" : "sci",
    options: [
      ...(degLens ? [{ value: "deg", label: "Degrees", lens: () => "bachelors" }] : []),
      { value: "sci", label: "Science workers", lens: () => levelLens(data, "metros", "science_share", { name: "Science workers by city", group: "knowledge", format: "pct", description: `${sci?.description || ""} As a share of employed residents, by city; grey hexes lie outside the cities.` }) },
      { value: "terrain", label: "Terrain", lens: () => null },
    ],
  });

  // --- degrees --------------------------------------------------------------------------------------------------
  const dBody = section(el, { title: "Degrees", note: `People aged 25+ with a bachelor degree or higher, of those whose level was stated (Census ${data.census}; Australia ${pct(natDeg)}). Cities are their own Census figure; ≈ states are means of their hexes weighted by residents.` });
  let dLevel = "metros";
  const dHost = document.createElement("div");
  segmented(dBody, { label: "Areas", value: dLevel, options: [{ value: "metros", label: "Cities" }, { value: "states", label: L().statesLabel }], onChange: (v) => { dLevel = v; drawDeg(); } });
  dBody.appendChild(dHost);
  function drawDeg() {
    dHost.innerHTML = "";
    const lv = dLevel === "metros" ? metros : states;
    const hi = topBy(lv.rows, (r) => r.v.bachelors, { n: dLevel === "metros" ? 10 : 8 });
    const lo = dLevel === "metros" ? topBy(lv.rows, (r) => r.v.bachelors, { n: 5, asc: true }) : [];
    const max = Math.max(...hi.map((x) => x.v));
    const mk = (list) => list.map((x) => ({ key: x.r.key, label: x.r.name, sub: dLevel === "metros" ? x.r.sub : "", value: x.v, text: ax(x.r, "bachelors", pct(x.v)), tone: fin(natDeg) ? (x.v > natDeg * 1.03 ? "good" : x.v < natDeg * 0.97 ? "bad" : null) : null, row: x.r }));
    const o = { max, onHover: (r) => link.hover(r ? rowsHighlight(lv, [r.row]) : null), onClick: (r) => lv.focus(r.row) };
    dHost.insertAdjacentHTML("beforeend", `<h4 class="adv-h4">${dLevel === "metros" ? "Most" : "All, highest first"}</h4>`);
    barList(dHost, { ...o, rows: mk(hi), ariaLabel: "Degree share" });
    if (lo.length) {
      dHost.insertAdjacentHTML("beforeend", `<h4 class="adv-h4">Fewest</h4>`);
      barList(dHost, { ...o, rows: mk(lo), ariaLabel: "Lowest degree share" });
    }
  }
  drawDeg();

  // --- Knowledge precinct ---------------------------------------------------------------------------------------
  let kTable = null;
  if (kCat && districts) {
    const subs = Object.entries(kCat.sub || {});
    const kBody = section(el, {
      title: kCat.name,
      note: `${esc(kCat.description || "")} Jobs located in the city (Census ${data.census}, place of work). A city earns the precinct when these jobs are at least ${districts.rule?.min_lq ?? 1.25}× the Australian share. Hover a city to outline it and its precinct hex; pick a speciality to rank every city by it.`,
    });
    let pick = "all";
    segmented(kBody, {
      label: "Speciality", value: pick,
      options: [{ value: "all", label: "Precinct cities" }, ...subs.map(([code, label]) => ({ value: code, label }))],
      onChange: (v) => { pick = v; drawK(); },
    });
    const dcell = (r) => kOf(r)?.cell;
    const hl = (r) => {
      const h = rowsHighlight(metros, [r]);
      const c = dcell(r);
      return fin(c) ? { ...h, cells: new Set([...(h.cells || []), c]) } : h;
    };
    const cols = () => pick === "all" ? [
      { key: "name", label: "City", align: "l", width: "minmax(0,1.4fr)", value: (r) => r.name, html: nameHtml },
      { key: "jobs", label: "Jobs", value: (r) => kOf(r)?.emp, text: (r) => count3(kOf(r)?.emp) },
      { key: "lq", label: "LQ", value: (r) => kOf(r)?.lq, text: (r) => (fin(kOf(r)?.lq) ? `×${kOf(r).lq.toFixed(2)}` : "–"), bar: { max: Math.max(1, ...kCities.map((r) => kOf(r).lq || 0)), color: "rgba(74,134,214,.45)" } },
      { key: "spec", label: "Strongest", align: "l", width: "minmax(0,1.2fr)", value: (r) => kCat.sub?.[kOf(r)?.sub] || "", text: (r) => kCat.sub?.[kOf(r)?.sub] || "–" },
      ...(districts.pay ? [{ key: "pay", label: "Pay / job", value: (r) => kOf(r)?.median_pay, text: (r) => (fin(kOf(r)?.median_pay) ? `≈ ${money(kOf(r).median_pay)}` : "–"), title: districts.pay.district?.text || districts.pay.text || "" }] : []),
    ] : [
      { key: "name", label: "City", align: "l", width: "minmax(0,1.4fr)", value: (r) => r.name, html: nameHtml },
      { key: "jobs", label: "Jobs", value: (r) => dc[r.key]?.subdivisions?.[pick]?.[0], text: (r) => count3(dc[r.key]?.subdivisions?.[pick]?.[0]) },
      { key: "share", label: "Share of jobs", value: (r) => ratio(dc[r.key]?.subdivisions?.[pick]?.[0], dc[r.key]?.emp), text: (r) => pct(ratio(dc[r.key]?.subdivisions?.[pick]?.[0], dc[r.key]?.emp)) },
      { key: "lq", label: "LQ", value: (r) => dc[r.key]?.subdivisions?.[pick]?.[1], text: (r) => (fin(dc[r.key]?.subdivisions?.[pick]?.[1]) ? `×${dc[r.key].subdivisions[pick][1].toFixed(2)}` : "–"), bar: { max: 3, color: "rgba(74,134,214,.45)" } },
    ];
    const info = document.createElement("p");
    info.className = "adv-note";
    kBody.appendChild(info);
    kTable = createTable(kBody, {
      caption: kCat.name, rank: true, maxHeight: 280, rows: [], columns: cols(), sort: { key: "lq", dir: "desc" }, search: "Search cities",
      onHover: (r) => link.hover(r ? { ...hl(r), label: `${r.name}${fin(dcell(r)) ? `: ${kCat.name}` : ""}` } : null),
      onClick: (r) => app.selectCity(r.ref),
    });
    function drawK() {
      kTable.setColumns(cols(), { key: "lq", dir: "desc" });
      const rows = pick === "all" ? kCities : metros.rows.filter((r) => fin(dc[r.key]?.subdivisions?.[pick]?.[1]));
      kTable.setRows(rows);
      const top = [...rows].sort((a, b) => ((pick === "all" ? kOf(b)?.lq : dc[b.key].subdivisions[pick][1]) || 0) - ((pick === "all" ? kOf(a)?.lq : dc[a.key].subdivisions[pick][1]) || 0)).slice(0, 10);
      link.base(top.length ? rowsHighlight(metros, top, { ringMax: 10 }) : null);
      const code = pick === "all" ? null : pick;
      info.innerHTML = code ? `Australia: ${count3(districts.industries?.[code]?.us_emp)} jobs in ${esc(districts.industries?.[code]?.title || code)} (${pct(ratio(districts.industries?.[code]?.us_emp, districts.national?.emp))} of all jobs). The 10 most specialised cities are outlined.`
        : `${int(rows.length)} of ${int(metros.rows.length)} cities have a ${esc(kCat.name.toLowerCase())}; the 10 strongest are outlined.`;
    }
    drawK();
  }

  // --- science workers ------------------------------------------------------------------------------------------
  const sBody = section(el, { title: "The science workforce", note: `${esc(sci?.description || "")} As a share of employed residents; Australia ${pct(ratio(n.yields?.science, n.employed))}.` });
  const list = topBy(metros.rows, (r) => r.v.science_share, { n: 10 });
  const natSci = ratio(n.yields?.science, n.employed);
  barList(sBody, {
    rank: true, ariaLabel: "Science workers share",
    rows: list.map((x) => ({ key: x.r.key, label: x.r.name, sub: `${count3(x.r.v.y_science)} workers`, value: x.v, text: pct(x.v), tone: x.v > natSci ? "good" : null, color: sci?.color, row: x.r })),
    onHover: (r) => link.hover(r ? rowsHighlight(metros, [r.row]) : null),
    onClick: (r) => metros.focus(r.row),
  });

  el.insertAdjacentHTML("beforeend", sourcesHtml(data, ["abs_census_gcp_2021", "abs_census_wpp_2021", ...(districts?.pay ? ["abs_jobs_in_australia"] : [])], [
    "Degree shares are of people aged 25+ (QuickStats quotes people aged 15+, so its figures are lower).",
    "The Knowledge precinct counts jobs where the work is done; degrees and science workers are counted where people live.",
    ...(districts?.pay ? [`Pay: ${esc(districts.pay.text || "")}. A weighted average of medians, so every figure is ≈.`] : []),
    "The Census has had no internet question since 2016, so there is no broadband measure for Australia.",
  ]));

  return {
    onMapHover(h) {
      const r = h.cell >= 0 ? metros.rowAtCell(h.cell) : null;
      kTable?.setHot(r ? r.key : null);
    },
    destroy() { kTable?.destroy(); },
  };
}
