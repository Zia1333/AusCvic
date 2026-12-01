// Static map layers for the map art, as factories over a model (model.js) and a switch state, so the app
// (index.js) and the art gallery (web/dev/gallery.js) draw exactly the same thing.
//
//   makeLayers(model, on, {tips}) → [layer, …]   on = {roads, rail, hubs, military, wonders, trade} (booleans, read live)
//
// z slots (render/map.js Z): roads 55 and rail 56 (above rivers and borders, under city tiles), protected land 57 and
// restricted ground 58 (hatching on hexes), ports & airports 65, forts 66, wonders 67 (above city tiles, under the fog),
// name plates 68 (forts and wonders laid out together, clear of city banners and City View district plaques), trade
// routes 85 (above resources, under state names). Everything is drawn into the cached static map; nothing animates.
import { drawRoads, drawRail, drawPort, drawAirport, drawTradeRoutes, hitRoute, ROAD_MIN_RPX } from "../../render/art/improvements.js";
import { drawFort, drawBaseAU, drawBaseCluster, drawCountBadge, drawReefRibbon, drawRestricted, drawProtected, drawWonder, drawPlaque, drawApproxChip } from "../../render/art/sites.js";
import { visibleSites, siteSize, hitSites, fortItems } from "./model.js";
import { esc } from "../../format.js";

const inVp = (it, vp, padKm) => it.x > vp.x0 - padKm && it.x < vp.x1 + padKm && it.y > vp.y0 - padKm && it.y < vp.y1 + padKm;

// From this zoom a site at an approximate (gazetteer) point carries a small ≈ chip at its lower right.
const APPROX_MIN_RPX = 22;

/** Draw a list of sites with their painter (world transform, sizes from css px). */
function drawSites(ctx, vp, o, list, paint) {
  const s = vp.s;
  const pad = 90 / s;
  const approx = [], badges = [];
  for (const it of list) {
    if (!inVp(it, vp, pad)) continue;
    const size = siteSize(it, o.Rpx) / s;
    if (it.dim) ctx.globalAlpha = 0.5;
    paint(it, size);
    ctx.globalAlpha = 1;
    // one ≈ chip per cluster, none on its fanned-out members (each says ≈ in its tooltip)
    const member = !!it.cluster && it.cluster !== true;
    if (it.approx && !member && o.Rpx >= APPROX_MIN_RPX) approx.push([it, size * s]);
    if (it.cluster === true) badges.push([it, size * s]);
  }
  if (!approx.length && !badges.length) return;
  o.screen();
  for (const [it, px] of badges) {
    const [sx, sy] = o.toScreen(it.x, it.y);
    drawCountBadge(ctx, sx + px * 0.36, sy - px * 0.34, `×${it.members.length}`);
  }
  for (const [it, px] of approx) {
    const [sx, sy] = o.toScreen(it.x, it.y);
    drawApproxChip(ctx, sx + px * 0.36, sy + px * 0.3, Math.max(10, Math.min(15, px * 0.3)));
  }
  o.world();
}

export function makeLayers(model, on, { tips = {}, app = null } = {}) {
  const m = model;
  // A site moved off its city tile says so under its tooltip (the numbers are always the true site's).
  const moved = (it, html) => {
    if (!html || !it.nudged || typeof html !== "string") return html;
    const city = m.w.cityByCell.get(it.cell);
    const where = city ? `${esc(city.name)}'s city hex` : "a city hex";
    return `${html}<br><span class="muted">Drawn on the next hex so it stays visible; its true location falls in ${where}.</span>`;
  };
  const ver = () => `v${m.version}`;
  const grid = () => m.w.grid;
  // While a lens colours the map, roads and rail fade so the data stays readable.
  const lensAlpha = (o) => (o.lens ? 0.55 : 1);

  const roads = {
    id: "roads", z: 55, minRpx: ROAD_MIN_RPX,
    visible: () => !!on.roads && !!m.net,
    sig: ver,
    draw(ctx, vp, w, o) {
      ctx.globalAlpha = lensAlpha(o);
      drawRoads(ctx, m.net, vp, o);
    },
  };
  // AU key freight routes: a hover on a road or rail hex link names it (the National Key Freight Routes Map carries
  // no volumes). Links indexed by cell once per data version.
  let linkIdx = null, linkVer = -1;
  const linksNear = (kind, x, y, Rpx) => {
    const infra = m.data.infrastructure;
    if (m.w.region !== "au" || !infra) return null;
    const v = ver();
    if (!linkIdx || linkVer !== v) {
      linkVer = v;
      linkIdx = { roads: new Map(), rail: new Map() };
      for (const k of ["roads", "rail"]) for (const l of infra[k] || []) for (const c of [l[0], l[1]]) {
        if (!linkIdx[k].has(c)) linkIdx[k].set(c, []);
        linkIdx[k].get(c).push(l);
      }
    }
    const g = grid(), R = g.R;
    const cell = g.cellAt(x, y);
    if (cell < 0) return null;
    const tol = Math.max(0.1 * R, (5 * R) / Math.max(1, Rpx));
    let best = null, bd = Infinity;
    const cand = new Set([cell]);
    for (let d = 0; d < 6; d++) cand.add(g.neighbour(cell, d));
    for (const c of cand) for (const l of linkIdx[kind].get(c) || []) {
      const ax = g.cx(l[0]), ay = g.cy(l[0]), bx = g.cx(l[1]), by = g.cy(l[1]);
      const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2));
      const d = Math.hypot(x - (ax + t * dx), y - (ay + t * dy));
      if (d < tol && d < bd) { bd = d; best = l; }
    }
    return best ? { kind, data: best } : null;
  };
  const linkTip = (it) => {
    const infra = m.data.infrastructure || {};
    const [, , cls, name] = it.data;
    const what = it.kind === "rail"
      ? `${(infra.rail_tiers || [])[cls]?.name || "Key freight route"} (rail)`
      : `${(infra.road_classes || [])[cls]?.name || "Key freight route"} (road)`;
    const src = (infra.vintage?.[it.kind] || "National Key Freight Routes Map").replace(/\s*\(\d{4}\)$/, "");
    return `${name ? `<b>${esc(name)}</b><br>` : ""}${esc(what)} <span class="muted">· ${esc(src)} · no volumes</span>`;
  };
  roads.hit = (x, y, Rpx) => linksNear("roads", x, y, Rpx);
  roads.tooltip = linkTip;
  const rail = {
    id: "rail", z: 56, minRpx: ROAD_MIN_RPX,
    visible: () => !!on.rail && !!m.net,
    sig: ver,
    draw(ctx, vp, w, o) {
      ctx.globalAlpha = lensAlpha(o);
      drawRail(ctx, m.net, vp, o);
    },
    hit: (x, y, Rpx) => linksNear("rail", x, y, Rpx),
    tooltip: linkTip,
  };
  // AU M4: the Great Barrier Reef's offshore turquoise patches (STYLE_AU §5.3), under the sites, with the wonders.
  const reef = {
    id: "reef", z: 57, minRpx: 0,
    visible: () => !!on.wonders && m.reefCells.length > 0,
    sig: ver,
    draw(ctx, vp, w, o) {
      if (o.lens) return; // a lens owns the water colours too
      drawReefRibbon(ctx, m.reefCells, m.w.grid, vp, o);
    },
  };
  const protectedLand = {
    id: "protected", z: 57, minRpx: 3,
    visible: () => !!on.wonders && m.parks.length > 0,
    sig: ver,
    draw(ctx, vp, w, o) {
      if (o.lens) return; // a lens owns the hex colours
      drawProtected(ctx, m.parks, vp, o);
    },
  };
  const restricted = {
    id: "restricted", z: 58, minRpx: 3,
    visible: () => !!on.military && m.ranges.length > 0,
    sig: ver,
    draw(ctx, vp, w, o) {
      drawRestricted(ctx, m.ranges, vp, o);
    },
    hit(x, y, Rpx) {
      const cell = grid().cellAt(x, y);
      if (cell < 0) return null;
      // forts on top get their own hit first (higher z); here, the range whose hexes hold the pointer
      for (const r of m.ranges) if (r.cells.has(cell)) return { kind: "range", data: r.range };
      return null;
    },
    tooltip: (it) => tips.range?.(it.data, m) ?? null,
  };
  // Every site whose hex is `cell` (its data cell or the hex it is drawn in), as one short tooltip line each, so a hex
  // whose resource icon covers a site (or a site not yet drawn at this zoom) still names it in the hex tooltip.
  const SITE_WORD = { port: "Major seaport", airport: "Airport", fort: "Defence base", wonder: "World Heritage" };
  const sitesAt = (items, cell, on, drawnOnly = false) => (on ? items.filter((it) => (drawnOnly ? it.drawCell === cell : it.cell === cell || it.drawCell === cell)).map((it) => {
    const d = it.data || {};
    const comp = it.kind === "fort" ? m.data.military?.components?.find((c) => c.id === d.component)?.name : null;
    const word = comp ? `${comp} base` : SITE_WORD[it.kind] || "";
    const approx = Array.isArray(d.estimates) && d.estimates.includes("point") ? " ≈" : "";
    return `${esc(d.name || "")}${approx} <span class="muted">· ${esc(word)}</span>`;
  }) : []);
  const hubs = {
    id: "hubs", z: 65, minRpx: 10,
    visible: () => !!on.hubs && (m.ports.length > 0 || m.airports.length > 0),
    sig: ver,
    list: (Rpx) => visibleSites(m, "hubs", [...m.ports, ...m.airports], Rpx),
    draw(ctx, vp, w, o) {
      drawSites(ctx, vp, o, hubs.list(o.Rpx), (it, size) => {
        if (it.kind === "port") drawPort(ctx, it.x, it.y, size, { tier: it.tier, type: it.data.type });
        else drawAirport(ctx, it.x, it.y, size, { tier: it.tier });
      });
    },
    warm(ctx, vp, w, o) { hubs.draw(ctx, vp, w, o); },
    hit: (x, y, Rpx) => hitSites(hubs.list(Rpx), x, y, Rpx, grid()),
    tooltip: (it) => moved(it, (it.kind === "port" ? tips.port?.(it.data, m) : tips.airport?.(it.data, m)) ?? null),
    sitesAt: (cell) => sitesAt([...m.airports, ...m.ports], cell, !!on.hubs),
  };
  const forts = {
    id: "forts", z: 66, minRpx: 8,
    visible: () => !!on.military && m.installations.length > 0,
    sig: ver,
    list: (Rpx) => visibleSites(m, "forts", fortItems(m), Rpx),
    draw(ctx, vp, w, o) {
      drawSites(ctx, vp, o, forts.list(o.Rpx), (it, size) => {
        // AU M4: one generic base glyph per branch (no tier, status or airfield variants: the data has none); 3+ bases
        // in one hex draw as one cluster glyph until R 40 px or a click opens it
        if (it.cluster === true) drawBaseCluster(ctx, it.fort, it.x, it.y, size);
        else if (it.au) drawBaseAU(ctx, it.fort, it.x, it.y, size, { inland: !!it.inlandNavy });
        else drawFort(ctx, it.fort, it.x, it.y, size, { tier: it.tier, joint: !!it.data.joint, muted: !!it.muted, coastal: it.coastal, airfield: !!it.airfield });
      });
    },
    warm(ctx, vp, w, o) { forts.draw(ctx, vp, w, o); },
    // a cluster's hit target is its whole glyph and its ×N badge (top right), wider than a single site's
    hit: (x, y, Rpx) => {
      const list = forts.list(Rpx);
      const s = Rpx / grid().R;
      for (const it of list) {
        if (it.cluster !== true) continue;
        const px = siteSize(it, Rpx);
        const r = (px * 0.62 + 6) / s;
        const bx = it.x + (px * 0.36) / s, by = it.y - (px * 0.34) / s; // the badge
        if ((it.x - x) ** 2 + (it.y - y) ** 2 <= r * r || (bx - x) ** 2 + (by - y) ** 2 <= (12 / s) ** 2) return it;
      }
      return hitSites(list, x, y, Rpx, grid());
    },
    // AU M4: a base's tip is its service, name, state and ≈ only (user decision), so no placement note is added; a
    // cluster's lists its bases by branch with their localities.
    tooltip: (it) => (it.cluster === true ? tips.cluster?.(it, m) ?? null
      : it.au ? tips.fort?.(it.data, m) ?? null : moved(it, tips.fort?.(it.data, m) ?? null)),
    // a click opens a cluster into its single bases; a click on the open cluster or on any of its bases closes it again
    click(it) {
      const open = it?.cluster && it.cluster !== true && m.expanded.has(it.cluster.id) ? it.cluster : null;
      if (it?.cluster !== true && !open) return false;
      m.toggleCluster(open || it);
      app?.invalidate?.();
      app?.requestDraw?.();
      return true;
    },
    // each base once, under the hex where it is drawn (a clustered base: the cluster's hex, open or not), never also
    // under its data cell
    sitesAt: (cell) => sitesAt(m.installations, cell, !!on.military, true),
  };
  const wonders = {
    id: "wonders", z: 67, minRpx: 2.4,
    visible: () => !!on.wonders && m.wonders.length > 0,
    sig: ver,
    list: (Rpx) => visibleSites(m, "wonders", m.wonders, Rpx),
    draw(ctx, vp, w, o) {
      drawSites(ctx, vp, o, wonders.list(o.Rpx), (it, size) => {
        drawWonder(ctx, it.wkind, it.x, it.y, size, { variant: it.variant, motif: it.motif, rank: it.data.rank });
      });
    },
    warm(ctx, vp, w, o) { wonders.draw(ctx, vp, w, o); },
    hit: (x, y, Rpx) => hitSites(wonders.list(Rpx), x, y, Rpx, grid()),
    tooltip: (it) => moved(it, tips.wonder?.(it.data, m) ?? null),
    sitesAt: (cell) => sitesAt(m.wonders, cell, !!on.wonders),
  };
  const trade = {
    id: "trade", z: 85, minRpx: 2,
    visible: () => !!on.trade && m.routes.length > 0,
    sig: ver,
    draw(ctx, vp, w, o) {
      drawTradeRoutes(ctx, m.routes, vp, o);
    },
    hit: (x, y, Rpx) => {
      const rt = hitRoute(m.routes, x, y, Rpx, Rpx / grid().R);
      return rt ? { kind: "route", data: rt } : null;
    },
    tooltip: (it) => tips.route?.(it.data, m) ?? null,
  };

  // Name plates under the forts (major ones, close in) and wonders, laid out together in one pass (wonders first, by
  // rank), so no two overlap; each keeps clear of where city banners stand and, in the City View, of the hexes that
  // hold a district plaque.
  const cvKey = () => {
    const cv = app?.cityView;
    const city = cv?.city;
    if (!city) return "";
    const mm = cv.model;
    return `${city.id}:${(mm?.placed || []).length}:${(mm?.inCity || []).length}`;
  };
  const plates = {
    id: "plates", z: 68, minRpx: 30,
    visible: () => (!!on.wonders && m.wonders.length > 0) || (!!on.military && m.installations.length > 0),
    sig: () => `v${m.version}|${on.wonders ? 1 : 0}${on.military ? 1 : 0}${on.hubs ? 1 : 0}|${cvKey()}`,
    draw(ctx, vp, w, o) {
      const list = [];
      if (on.wonders) list.push(...wonders.list(o.Rpx));
      if (on.military && o.Rpx >= 60) {
        // AU: no base plate on a hex that also holds a drawn port or airport, so the plates never hide it
        const hubCells = on.hubs ? new Set(hubs.list(o.Rpx).map((h) => h.drawCell)) : new Set();
        list.push(...forts.list(o.Rpx).filter((it) => it.tier === "major" && !(it.au && hubCells.has(it.drawCell))));
      }
      if (list.length) plaques(ctx, vp, o, list);
    },
  };

  // Screen rects (css px) where banner plates stand: a box above each sizeable city tile. Banners are drawn over the
  // static map every frame and depend on hover, so this is a conservative stand-in rather than their exact boxes.
  function bannerRects(o, vp) {
    const out = [];
    const floor = o.Rpx < 40 ? 1e5 : o.Rpx < 70 ? 4e4 : 0;
    const pad = 2 * m.w.grid.R;
    for (const [cell, city] of m.w.cityByCell) {
      if (!(city.population >= floor)) continue;
      const x = m.w.grid.cx(cell), y = m.w.grid.cy(cell);
      if (x < vp.x0 - pad || x > vp.x1 + pad || y < vp.y0 - pad || y > vp.y1 + pad) continue;
      const [sx, sy] = o.toScreen(x, y);
      const half = Math.min(110, 40 + String(city.name || "").length * 4);
      out.push([sx - half, sy - o.Rpx * 0.75 - (o.Rpx > 24 ? 52 : 30), sx + half, sy - o.Rpx * 0.35]);
    }
    return out;
  }

  function districtCells() {
    const mm = app?.cityView?.city ? app.cityView.model : null;
    const out = new Set();
    if (!mm) return out;
    for (const d of mm.placed || []) if (d && d.cell != null) out.add(d.cell);
    if ((mm.inCity || []).length && mm.city?.cell != null) out.add(mm.city.cell);
    return out;
  }

  // Name plates under the sites (screen space), skipping any that would overlap one already placed or a banner.
  function plaques(ctx, vp, o, list) {
    o.screen();
    const busy = districtCells();
    const placed = bannerRects(o, vp);
    // In the City View, the open metro's hexes carry district plaques, yield chips and site labels (drawn over the
    // map each frame), so no fort or wonder plate may stand on them: the dock lists those sites instead.
    const mm = app?.cityView?.city ? app.cityView.model : null;
    for (const t of mm?.tiles || []) {
      if (t?.x == null || t?.y == null) continue;
      const [hx, hy] = o.toScreen(t.x, t.y);
      placed.push([hx - o.Rpx * 0.95, hy - o.Rpx, hx + o.Rpx * 0.95, hy + o.Rpx * 1.05]);
    }
    const scale = Math.min(1.2, 0.85 + o.Rpx / 200);
    const g = m.w.grid;
    for (const it of list) {
      if (!inVp(it, vp, 0)) continue;
      if (busy.size && (busy.has(it.drawCell) || busy.has(g.cellAt(it.x, it.y)))) continue;
      const [sx, sy] = o.toScreen(it.x, it.y);
      const size = siteSize(it, o.Rpx);
      const text = it.data.short || it.data.name || "";
      if (!text) continue;
      const kind = it.kind === "fort" ? "fort" : it.wkind;
      const y = sy + size * 0.42;
      const box = drawPlaque(ctx, text, sx, y, { kind, scale, measureOnly: true });
      if (placed.some((p) => box[0] < p[2] && p[0] < box[2] && box[1] < p[3] && p[1] < box[3])) continue;
      placed.push(box);
      drawPlaque(ctx, text, sx, y, { kind, scale });
    }
    o.world();
  }

  return [roads, rail, reef, protectedLand, restricted, hubs, forts, wonders, plates, trade];
}
