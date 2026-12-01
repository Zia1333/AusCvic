// Commerce advisor (Australia, "Master of Trade"): airports by passenger movements (BITRE), the major air passenger
// routes (trade.json: passengers, never freight), the major seaports (listed, not ranked: port tonnage is not openly
// published), the key freight routes (a 2022 policy map, no volumes) and the port and airport districts
// (districts.json, ANZSIC 48 and 49).
import { esc, fin, ratio, el as mk } from "../../core/util.js";
import { int, pct, count3, signedPct, fmtShort } from "../../core/fmt.js";
import { barList, stackedBars, sizeLegend } from "../../core/charts.js";
import { createTable } from "../../core/table.js";
import { section, tiles, segmented, sourcesHtml } from "../../core/view.js";
import { rowsHighlight } from "../../core/data.js";
import { focusPoint, frameBox } from "../../core/frame.js";
import { L, fyDash } from "../../../../app/locale.js";
import { nameHtml } from "./shared.js";
import { routeArc, routeVolume, modeStyle } from "../../../../render/art/improvements.js";

const TIER_COLOR = { L: "#e6cf86", M: "#d9a457", S: "#a3acb8", N: "#7d8a99" };
const ROUTE_COLOR = "#c9a0e0";
const ROAD_COLOR = { 0: "#d9a457", 1: "#a07a4a" }, RAIL_COLOR = "#a3acb8";

export async function mount(ctx) {
  const { app, data, el, link } = ctx;
  const [infra, trade, districts] = await Promise.all([
    app.loadData("infrastructure").catch(() => null), app.loadData("trade").catch(() => null), app.loadData("districts").catch(() => null),
  ]);
  if (!infra) {
    el.innerHTML = `<p class="adv-empty pad">infrastructure.json is not built, so the Master of Trade has nothing to report.</p>`;
    return {};
  }
  const grid = app.w.grid, owner = app.w.raw.owner;
  const { metros, states } = data.levels;
  const stIdx = new Map((app.data.states || []).map((s, i) => [s.abbr, i]));
  const airports = (infra.airports || []).map((a) => ({ ...a, key: a.id }));
  const ports = (infra.ports || []).map((p) => ({ ...p, key: p.id }));
  const apById = new Map(airports.map((a) => [a.id, a]));
  const hubs = infra.hubs || {};
  const period = fyDash(airports.find((a) => a.period)?.period || "");
  const approx = (x) => (Array.isArray(x.estimates) && x.estimates.includes("point") ? " ≈" : "");
  const change = (a) => (fin(a.passengers) && a.passengers_prev > 0 ? a.passengers / a.passengers_prev - 1 : null);
  const ptHi = (list, label) => ({ cells: new Set(list.map((x) => x.cell).filter((c) => c != null)), dimOthers: true, label });

  // --- headline -------------------------------------------------------------------------------------------------
  const top = airports[0];
  el.insertAdjacentHTML("beforeend", tiles([
    { label: "Airports", value: int(airports.length), sub: `100,000+ passenger movements, ${period}` },
    { label: "Busiest airport", value: top ? count3(top.passengers) : "–", sub: top ? `${top.id} passenger movements` : "" },
    { label: "Major seaports", value: int(ports.length), sub: "listed, not ranked" },
  ]) + `<p class="adv-callout">${esc(infra.units?.passengers ? `${infra.units.passengers.replace(/^./, (c) => c.toUpperCase())}.` : "")} Ports are listed, not ranked: their tonnage is not openly published. The routes are air passenger routes.</p>`);

  // --- airport circles on the map -------------------------------------------------------------------------------
  const pMax = Math.max(1, ...airports.map((a) => a.passengers || 0));
  const bubbles = ctx.bubbles("airports", {
    rMax: 26, minR: 3, alpha: 0.5,
    tip: (b) => `<b>${esc(b.it.id)} · ${esc(b.it.name)}</b>${approx(b.it)}<br>${int(b.it.passengers)} passenger movements${fin(change(b.it)) ? ` (${signedPct(change(b.it))})` : ""}<br><span class="sub">${esc(hubs[b.it.hub] || "")}</span>`,
    onHover: (b) => { aTable.setHot(b ? b.key : null); hotAirport = b ? b.key : null; drawArcs(); },
    onClick: (b) => flyTo(b.it),
  });
  const bubbleItems = airports.filter((a) => fin(a.passengers)).map((a) => ({ key: a.key, x: a.x, y: a.y, value: a.passengers, color: TIER_COLOR[a.hub] || "#9a9aa8", it: a }));

  // --- airports -------------------------------------------------------------------------------------------------
  const aBody = section(el, { title: "Airports", kicker: `BITRE, ${period}`, note: `${esc([infra.thresholds?.airports?.text, infra.thresholds?.airports_freight?.text].filter(Boolean).join(" ").replace(/\s*…\s*…\s*/, ", ") )} Hover an airport to find it on the map; click to fly there. Circles on the map: area = passenger movements.` });
  const showB = mk("label", "adv-check");
  showB.innerHTML = `<input type="checkbox" checked> Show airport circles`;
  showB.querySelector("input").addEventListener("change", (e) => bubbles.set(e.target.checked ? bubbleItems : [], { vMax: pMax }));
  aBody.appendChild(showB);
  aBody.insertAdjacentHTML("beforeend", sizeLegend([1e6, 1e7, 4e7].filter((v) => v <= pMax * 1.1), (v) => 26 * Math.sqrt(v / pMax), (v) => count3(v), "Circle area = passenger movements"));
  let aView = "passengers";
  const aCols = () => [
    { key: "name", label: "Airport", align: "l", width: "minmax(0,1.6fr)", value: (a) => a.name, html: (a) => `<b>${esc(a.id)}</b> ${esc(a.city || a.name)}${approx(a)} <span class="sub">${esc(a.state || "")}</span>` },
    aView === "freight"
      ? { key: "freight", label: "Intl freight (t)", value: (a) => a.freight_t, text: (a) => (fin(a.freight_t) ? int(a.freight_t) : "–"), bar: { max: Math.max(1, ...airports.map((a) => a.freight_t || 0)), color: "rgba(217,164,87,.35)" } }
      : { key: "passengers", label: "Passengers", value: (a) => a.passengers, text: (a) => count3(a.passengers), bar: { max: pMax, color: "rgba(230,207,134,.35)" } },
    { key: "change", label: "Change", value: change, text: (a) => (fin(change(a)) ? signedPct(change(a)) : "–"), title: "Passenger movements on the year before (same basis)" },
    { key: "intl", label: "International", value: (a) => ratio(a.passengers_intl, a.passengers), text: (a) => (fin(ratio(a.passengers_intl, a.passengers)) ? pct(ratio(a.passengers_intl, a.passengers), 0) : "–"), title: "Share of passenger movements on international services" },
  ];
  segmented(aBody, {
    label: "Rank by", value: aView,
    options: [{ value: "passengers", label: "Passengers" }, { value: "change", label: "Change" }, { value: "freight", label: "International freight" }],
    onChange: (v) => { aView = v; aTable.setColumns(aCols(), { key: v, dir: "desc" }); aTable.setRows(v === "freight" ? airports.filter((a) => fin(a.freight_t)) : airports); },
  });
  const aTable = createTable(aBody, {
    caption: "Airports", rank: true, maxHeight: 300, rows: airports, columns: aCols(), sort: { key: "passengers", dir: "desc" },
    search: "Search airports", searchText: (a) => `${a.id} ${a.name} ${a.city || ""} ${a.state || ""}`,
    onHover: (a) => { link.hover(a ? ptHi([a], `${a.id} · ${a.name}`) : null); bubbles.setHot(a ? a.key : null); hotAirport = a ? a.key : null; drawArcs(); },
    onClick: (a) => flyTo(a),
  });
  aBody.insertAdjacentHTML("beforeend", `<p class="adv-note">International freight: inbound plus outbound tonnes on international services; domestic air freight by airport is not published. ${esc(airports.filter((a) => approx(a)).map((a) => a.name).join(", "))}${airports.some((a) => approx(a)) ? ": ≈ positions (locality points)." : ""}</p>`);

  // tier breakdown
  aBody.insertAdjacentHTML("beforeend", `<h4 class="adv-h4">By size class</h4>`);
  const tierRows = ["L", "M", "S", "N", null].map((t) => {
    const list = airports.filter((a) => (a.hub ?? null) === t);
    if (!list.length) return null;
    const pax = list.reduce((s, a) => s + (a.passengers || 0), 0);
    return { key: t || "none", label: t ? hubs[t] || t : "Freight only", value: pax, text: `${int(list.length)} airports`, sub: pax ? `${count3(pax)} movements` : "", color: TIER_COLOR[t] || "#9a9aa8", list };
  }).filter(Boolean);
  barList(aBody, {
    ariaLabel: "Airports by size class", rows: tierRows,
    onHover: (r) => { link.hover(r ? ptHi(r.list, r.label) : null); bubbles.setSelected(r ? new Set(r.list.map((a) => a.key)) : null); },
  });
  aBody.insertAdjacentHTML("beforeend", `<p class="adv-note">${esc(infra.rules?.airports?.match(/The size class[^.]*\./)?.[0] || "Size classes follow passenger movements; they are not official designations.")}</p>`);

  // --- air passenger routes -------------------------------------------------------------------------------------
  let hotRoute = null, hotAirport = null, routes = [], rTable = null;
  if (trade?.routes?.length) {
    const zById = new Map((trade.zones || []).map((z) => [z.id, z]));
    const zName = (id) => zById.get(id)?.short || apById.get(id)?.city || id;
    routes = trade.routes.map((r) => {
      const za = zById.get(r.a)?.anchor || apById.get(r.a), zb = zById.get(r.b)?.anchor || apById.get(r.b);
      return { ...r, key: `${r.a}-${r.b}`, label: `${zName(r.a)} ⇄ ${zName(r.b)}`, pa: za, pb: zb };
    });
    const rBody = section(el, { title: trade.title || "Major air passenger routes", kicker: `BITRE, ${fyDash(trade.period || "")}`, note: `${esc(trade.rule || "")} ${esc(trade.path_note || "")} Hover a route to draw it brighter on the map.` });
    const vMax = Math.max(1, ...routes.map(routeVolume));
    rTable = createTable(rBody, {
      caption: "Air passenger routes", rank: true, maxHeight: 300, rows: routes, sort: { key: "volume", dir: "desc" },
      search: "Search routes", searchText: (r) => `${r.label} ${r.a} ${r.b}`,
      columns: [
        { key: "label", label: "Route", align: "l", width: "minmax(0,1.6fr)", value: (r) => r.label, html: (r) => `${esc(r.label)} <span class="sub">${esc(r.a)}–${esc(r.b)}</span>` },
        { key: "volume", label: "Passengers", value: (r) => r.volume, text: (r) => count3(r.volume), bar: { max: vMax, color: "rgba(201,160,224,.35)" }, title: trade.units?.volume || "passenger trips a year" },
        { key: "dist", label: "Distance", value: (r) => r.dist_km, text: (r) => (fin(r.dist_km) ? `${int(r.dist_km)} km` : "–") },
      ],
      onHover: (r) => {
        hotRoute = r ? r.key : null; drawArcs();
        link.hover(r ? { cells: new Set([r.pa?.cell, r.pb?.cell].filter((c) => c != null)), dimOthers: true, label: r.label } : null);
      },
      onClick: (r) => frameRoute(r),
    });
    rBody.insertAdjacentHTML("beforeend", `<p class="adv-note">Unit: ${esc(trade.units?.volume || trade.unit || "")}. No national total is published with the top routes.</p>`);
  }
  // Arcs between the two airports (an overlay while the advisor is open): the map's own arc geometry (routeArc), width
  // ∝ √ routeVolume (trade.json `volume`, passengers), colour from the route's mode style.
  const arcMax = Math.max(1, ...routes.map(routeVolume));
  for (const r of routes) { const ca = r.pa?.cell, cb = r.pb?.cell; r.arc = ca != null && cb != null ? routeArc(grid, ca, cb) : null; }
  const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
  const arcOff = routes.length ? app.registerOverlay({
    id: "adv-au-air-routes", z: 18, space: "world",
    draw(c, cam) {
      const s = cam.scale;
      for (const r of [...routes].sort((p, q) => (p.key === hotRoute) - (q.key === hotRoute))) {
        if (!r.arc) continue;
        const hot = r.key === hotRoute || (hotAirport && (r.a === hotAirport || r.b === hotAirport));
        const dim = (hotRoute || hotAirport) && !hot;
        const col = modeStyle(r.top_mode || "air").color || ROUTE_COLOR;
        c.lineWidth = (1 + 5 * Math.sqrt(routeVolume(r) / arcMax)) / s;
        c.strokeStyle = hot ? "rgba(255,243,196,.95)" : rgba(col, dim ? 0.18 : 0.65);
        c.stroke(r.arc.path);
      }
    },
  }) : null;
  if (arcOff) ctx.cleanup(arcOff);
  function drawArcs() { if (arcOff) app.requestDraw(); }

  // --- ports ----------------------------------------------------------------------------------------------------
  const pBody = section(el, { title: "Major seaports", kicker: `National Key Freight Routes Map ${ports[0]?.year || ""}`, note: `Every major seaport on the map, by ${esc(L().stateNoun)}. <b>Port tonnage is not openly published</b>, so the ports are listed, not ranked. Hover a port to find it on the map.` });
  const byState = new Map();
  for (const p of ports) { if (!byState.has(p.state)) byState.set(p.state, []); byState.get(p.state).push(p); }
  const pStateRows = [...byState].sort((a, b) => b[1].length - a[1].length).map(([abbr, list]) => ({ key: abbr, label: states.rows[stIdx.get(abbr)]?.name || abbr, value: list.length, text: `${list.length} ports`, color: "#4f9ad6", list }));
  barList(pBody, {
    ariaLabel: "Major seaports by state", rows: pStateRows,
    onHover: (r) => link.hover(r ? ptHi(r.list, `${r.label}: major seaports`) : null),
    onClick: (r) => pTable.setRows(pTable._all.filter((p) => p.state === r.key)),
  });
  const pTable = createTable(pBody, {
    caption: "Major seaports", maxHeight: 260, rows: ports, sort: { key: "state", dir: "asc" }, search: "Search ports",
    searchText: (p) => `${p.name} ${p.state}`,
    columns: [
      { key: "name", label: "Port", align: "l", width: "minmax(0,1.6fr)", value: (p) => p.name, text: (p) => p.name },
      { key: "state", label: "State", align: "l", width: "60px", value: (p) => p.state, text: (p) => p.state || "–" },
      { key: "city", label: "City", align: "l", width: "minmax(0,1fr)", value: (p) => metros.byKey.get(p.cbsa)?.name || "", text: (p) => metros.byKey.get(p.cbsa)?.name || "–" },
    ],
    onHover: (p) => link.hover(p ? ptHi([p], p.name) : null),
    onClick: (p) => flyTo(p),
  });
  pTable._all = ports;
  if (infra.rules?.ports) pBody.insertAdjacentHTML("beforeend", `<p class="adv-note">${esc(infra.rules.ports.replace(/^[^.]*\.\s*/, ""))}</p>`);

  // --- key freight routes ---------------------------------------------------------------------------------------
  const roads = infra.roads || [], rail = infra.rail || [];
  if (roads.length || rail.length) {
    const fBody = section(el, { title: "Key freight routes", kicker: "National Key Freight Routes Map (2022)", note: `Hex links on the nationally significant freight routes, by ${esc(L().stateNoun)} (each link counted in the state of its first hex). ${esc(infra.rules?.roads?.match(/A policy map[^.]*\./)?.[0] || "A policy map: no volumes.")} Hover a bar to light up those links.` });
    const keys = [
      { key: "road0", label: "Key freight route (road)", color: ROAD_COLOR[0] },
      { key: "road1", label: "Secondary freight route (road)", color: ROAD_COLOR[1] },
      { key: "rail", label: "Key freight route (rail)", color: RAIL_COLOR },
    ];
    const per = new Map();
    const add = (abbrIdx, k, link_) => {
      if (!(abbrIdx >= 0)) return;
      if (!per.has(abbrIdx)) per.set(abbrIdx, { road0: [], road1: [], rail: [] });
      per.get(abbrIdx)[k].push(link_);
    };
    const stOf = (a, b) => (owner[a] >= 0 ? owner[a] : owner[b]);
    for (const r of roads) add(stOf(r[0], r[1]), r[2] === 1 ? "road1" : "road0", r);
    for (const r of rail) add(stOf(r[0], r[1]), "rail", r);
    const fRows = [...per].map(([i, p]) => ({ key: states.rows[i]?.key, label: states.rows[i]?.name || String(i), idx: i, parts: { road0: p.road0.length, road1: p.road1.length, rail: p.rail.length }, links: p, text: `${int(p.road0.length + p.road1.length + p.rail.length)} links` }))
      .filter((r) => r.key).sort((a, b) => b.parts.road0 + b.parts.road1 + b.parts.rail - (a.parts.road0 + a.parts.road1 + a.parts.rail));
    stackedBars(fBody, {
      rows: fRows, keys, fmt: (v) => `${int(v)} links`, ariaLabel: "Key freight route links by state",
      onHover: (x) => {
        if (!x) return link.hover(null);
        const ks = x.part ? [x.part] : ["road0", "road1", "rail"];
        const cells = new Set();
        for (const k of ks) for (const l of x.row.links[k]) { cells.add(l[0]); cells.add(l[1]); }
        link.hover({ cells, dimOthers: true, label: `${x.row.label}${x.part ? `: ${keys.find((k) => k.key === x.part)?.label}` : ": key freight routes"}` });
      },
      onClick: (x) => states.focus(states.rows[x.row.idx]),
    });
    const names = new Map();
    for (const r of roads) if (r[3]) names.set(r[3], (names.get(r[3]) || 0) + 1);
    const topNames = [...names].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([nm]) => nm);
    fBody.insertAdjacentHTML("beforeend", `<p class="adv-note">${int(roads.length)} road and ${int(rail.length)} rail links in all. Longest named roads on the map: ${esc(topNames.join(", ") || "–")}. Turn them on with the Map menu's road and rail switches.</p>`);
  }

  // --- port and airport districts -------------------------------------------------------------------------------
  let dTable = null;
  if (districts?.cities) {
    const dc = districts.cities;
    const dBody = section(el, { title: "Port and airport cities", note: `Jobs located in each city in shipping (ANZSIC 48) and air transport (49), Census ${data.census}, place of work, and their location quotient against Australia. A city gets the Port or Airport district when it passes the district rule; ${esc(districts.rule?.port_needs_water ? "a Port also needs water on its footprint." : "")}` });
    let which = "48";
    const code = () => which;
    const lq = (r) => dc[r.key]?.subdivisions?.[code()]?.[1] ?? null;
    const jobs = (r) => dc[r.key]?.subdivisions?.[code()]?.[0] ?? null;
    const has = (r, id) => (dc[r.key]?.districts || []).some((d) => d.id === id);
    const cols = () => [
      { key: "name", label: "City", align: "l", width: "minmax(0,1.5fr)", value: (r) => r.name, html: nameHtml },
      { key: "jobs", label: "Jobs", value: jobs, text: (r) => count3(jobs(r)) },
      { key: "lq", label: "LQ", value: lq, text: (r) => (fin(lq(r)) ? `×${lq(r).toFixed(2)}` : "–"), bar: { max: 4, color: "rgba(79,154,214,.4)" } },
      { key: "d", label: "District", align: "l", width: "minmax(0,.9fr)", value: (r) => (has(r, which === "48" ? "port" : "airport") ? 1 : 0), text: (r) => (has(r, which === "48" ? "port" : "airport") ? (which === "48" ? "Port" : "Airport") : "–") },
    ];
    segmented(dBody, {
      label: "Industry", value: which,
      options: [{ value: "48", label: districts.industries?.["48"]?.title || "Water transport" }, { value: "49", label: districts.industries?.["49"]?.title || "Air and space transport" }],
      onChange: (v) => { which = v; dTable.setColumns(cols(), { key: "lq", dir: "desc" }); dTable.setRows(metros.rows.filter((r) => fin(lq(r)))); },
    });
    dTable = createTable(dBody, {
      caption: "Port and airport cities", rank: true, maxHeight: 260, rows: metros.rows.filter((r) => fin(lq(r))), columns: cols(), sort: { key: "lq", dir: "desc" },
      search: "Search cities",
      onHover: (r) => link.hover(r ? rowsHighlight(metros, [r]) : null),
      onClick: (r) => app.selectCity(r.ref),
    });
  }

  bubbles.set(bubbleItems, { vMax: pMax });

  el.insertAdjacentHTML("beforeend", sourcesHtml(data, [...(infra.sources || []), ...(trade?.sources || []), ...(districts ? ["abs_census_wpp_2021"] : [])], [
    esc(infra.units?.passengers ? `Passenger movements count ${infra.units.passengers.replace(/^passenger movements:\s*/i, "")}; summing airports double-counts domestic trips.` : ""),
    "Port tonnage is not openly published in a form scripts can read, so ports are not ranked. The key freight routes are a policy map of nationally significant routes, not traffic counts.",
    esc(trade?.path_note || ""),
    esc(infra.rules?.points || ""),
  ].filter(Boolean)));

  function flyTo(x) { if (fin(x.x)) focusPoint(app, x.x, x.y, Math.min(app.cam.maxScale, Math.max(app.cam.scale, (app.cam.fitScale || 1) * 3))); }
  function frameRoute(r) {
    if (!r.pa || !r.pb) return;
    const R = grid.R * 4;
    frameBox(app, { x0: Math.min(r.pa.x, r.pb.x) - R, y0: Math.min(r.pa.y, r.pb.y) - R, x1: Math.max(r.pa.x, r.pb.x) + R, y1: Math.max(r.pa.y, r.pb.y) + R }, { pad: 30, maxScale: 2 });
  }

  return {
    onMapHover(h) {
      const a = h.cell >= 0 ? airports.find((x) => x.cell === h.cell) : null;
      aTable.setHot(a ? a.key : null);
      const r = h.cell >= 0 ? metros.rowAtCell(h.cell) : null;
      dTable?.setHot(r ? r.key : null);
      if (a !== null || hotAirport) { hotAirport = a ? a.key : null; drawArcs(); }
      if (rTable) rTable.setHot(a ? routes.find((x) => x.a === a.id || x.b === a.id)?.key ?? null : null);
    },
    destroy() { aTable.destroy(); pTable.destroy(); rTable?.destroy(); dTable?.destroy(); },
  };
}
