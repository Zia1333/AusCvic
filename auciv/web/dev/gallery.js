// Art gallery: every piece of tile art side by side, drawn by the REAL art modules (render/art/*, icons.js,
// banners.js), so an artist's change shows up on reload. Open http://127.0.0.1:8765/dev/art.html.
//
// Sections: terrain specimens (cover × relief at four zoom tiers), a synthetic landscape rendered by map.js
// drawStatic (coast, lake, river, borders, cities), city tiles by population, water pieces, the static map layers
// (roads, rail, ports, airports, forts, ranges, wonders, trade) on the landscape, every site glyph, citizen figures,
// every icon, banners.
// Everything here is synthetic except the banners, which use real cities from data/cities.json.
import { prepareWorld, applyLens, terrainColors, lensColorFn } from "../js/world.js";
import { css } from "../js/color.js";
import { resolveTables, COVER, COVER_AU, REGION } from "../js/terrain.js";
import { STATE_PALETTE } from "../js/color.js";
import { drawStatic, resetRenderCaches } from "../js/render/map.js";
import { watchCanvas, onCanvasLoss, isLost } from "../js/render/canvasLoss.js";
import { drawTerrainGlyphs, GLYPHS_MIN_RPX, terrainArtStats } from "../js/render/art/terrain.js";
import { drawCityTile, cityTileVisible, cityIsDot, cityClass } from "../js/render/art/city.js";
import { drawOceanTexture, drawWaterGlyphs, drawRivers } from "../js/render/art/water.js";
import { lodFor } from "../js/render/art/lod.js";
import { drawIcon, ICON_IDS, ALIASES } from "../js/icons.js";
import { drawBanners } from "../js/render/banners.js";
import { drawPort, drawAirport, drawTradeMarker, MODE_STYLE, MODE_ALIAS, modeStyle, routeWidth } from "../js/render/art/improvements.js";
import { drawFort, drawWonder, drawPlaque, WONDER_MOTIFS, MOTIF_LABELS, AU_MOTIFS, WONDER_KINDS, drawBaseAU, AU_BASE_KINDS, drawApproxChip, drawBaseCluster, drawCountBadge } from "../js/render/art/sites.js";
import { drawBrandMark } from "../js/render/art/brand.js";
import { paintDistrictPlaque } from "../js/ext/cityView/mapLayer.js";
import { drawCitizen, citizenSVG, CITIZEN_KINDS, CITIZEN_ROWS } from "../js/render/art/people.js";
import { createModel, SITE_RULES } from "../js/ext/layers/model.js";
import { fixtureURL } from "../js/devFixture.js";
// Namespace import, so a figures.js without the gallery API (auFigureList, figureCanvas's region option) still loads.
import * as FIG from "../js/ext/cityView/figures.js";
import { setLocale, L } from "../js/app/locale.js";
import { makeLayers } from "../js/ext/layers/layers.js";

const R = 25; // km, as in world.json
const TIERS = [8, 14, 28, 60]; // hex radius in css px: far, mid, near, close

// Canvas memory. The gallery has ~75 specimen canvases, about 90 Mpx at dpr 2 if all were alive at once, which is
// past Chrome's canvas budget (every canvas comes up blank). So each specimen is a lazy slot: its canvas gets a
// backing store only while it is near the viewport (IntersectionObserver), is freed (0×0) when it scrolls far
// away, and the live total is held under LIVE_BUDGET_PX by freeing the farthest slots first. A canvas is drawn at
// the device ratio (max 2) only while it stays under HIDPI_MAX_PX device pixels; bigger ones draw at dpr 1.
const DEVICE_DPR = Math.min(2, window.devicePixelRatio || 1);
const HIDPI_MAX_PX = 3e6;
const LIVE_BUDGET_PX = 24e6;
// Gallery caps on the shared sprite caches (render/art/sprites.js keeps up to 24 Mpx of atlas pages): the gallery
// draws every zoom tier, so without a cap it would pile them all up (the original gallery reached 64 MB).
// Canvas count matters as much as pixels: Chrome drops every 2D context of the process at about 512 live canvases.
const SPRITE_BUDGET_PX = 8e6;
const SPRITE_BUDGET_CANVASES = 24;
const NEAR_MARGIN = "100% 0px"; // draw when within one viewport height
const FAR_MARGIN = "300% 0px"; // free when more than three viewport heights away
let DPR = DEVICE_DPR; // the dpr of the slot being drawn (set by drawSlot; every draw is synchronous)
const opts = { outline: false, lodLabels: true };
const LABEL = "600 11px -apple-system, system-ui, sans-serif";
const SERIF = '12px "Palatino Linotype", Palatino, Georgia, serif';
const inkColor = () => getComputedStyle(document.body).getPropertyValue("--ink").trim() || "#efe4c6";
const dimColor = () => getComputedStyle(document.body).getPropertyValue("--ink-dim").trim() || "#b9ab88";

// --- helpers -----------------------------------------------------------------------------------------------------

// --- lazy canvas slots ---------------------------------------------------------------------------------------------

const slots = new Set(); // {cv, wrap, cssW, cssH, dpr, draw, live, near, failed}
const mem = { live: 0, peak: 0, draws: 0, frees: 0, failures: 0, recoveries: 0 };
let nearObs = null, farObs = null;
const bySlotWrap = new WeakMap();

/** A specimen canvas of cssW × cssH css px in `host`. draw(ctx) runs when the canvas comes near the viewport (and
 *  again after it was freed or its context was lost), with the transform set to the slot's dpr. */
function makeCanvas(host, cssW, cssH, draw) {
  const cv = watchCanvas(document.createElement("canvas"));
  cv.width = 0;
  cv.height = 0;
  cv.style.width = `${cssW}px`;
  cv.style.height = `${cssH}px`;
  const wrap = document.createElement("div");
  wrap.className = "scroll";
  wrap.appendChild(cv);
  host.appendChild(wrap);
  const dpr = cssW * cssH * DEVICE_DPR * DEVICE_DPR <= HIDPI_MAX_PX ? DEVICE_DPR : 1;
  const slot = { cv, wrap, cssW, cssH, dpr, draw, live: false, near: false, failed: false };
  cv.dataset.dpr = String(dpr);
  slots.add(slot);
  bySlotWrap.set(wrap, slot);
  nearObs?.observe(wrap);
  farObs?.observe(wrap);
}

const slotPx = (sl) => Math.ceil(sl.cssW * sl.dpr) * Math.ceil(sl.cssH * sl.dpr);

function freeSlot(sl) {
  if (!sl.live) return;
  sl.cv.width = 0; // drops the backing store; the css size keeps the layout
  sl.cv.height = 0;
  sl.live = false;
  mem.live -= slotPx(sl);
  mem.frees++;
}

/** Distance (css px) from the slot to the viewport, 0 when on screen. */
function slotDistance(sl) {
  const r = sl.wrap.getBoundingClientRect();
  return r.bottom < 0 ? -r.bottom : r.top > innerHeight ? r.top - innerHeight : 0;
}

function drawSlot(sl) {
  const need = slotPx(sl);
  // Keep the live total under the budget: free the farthest live slots first, never one inside the near margin
  // (its observer would not fire again to redraw it).
  if (mem.live + need > LIVE_BUDGET_PX) {
    const live = [...slots].filter((o) => o.live && !o.near && o !== sl).map((o) => [slotDistance(o), o]).sort((a, b) => b[0] - a[0]);
    for (const [, o] of live) {
      if (mem.live + need <= LIVE_BUDGET_PX) break;
      freeSlot(o);
    }
  }
  if (!sl.live) {
    sl.cv.width = Math.ceil(sl.cssW * sl.dpr);
    sl.cv.height = Math.ceil(sl.cssH * sl.dpr);
    sl.live = true;
    mem.live += need;
    mem.peak = Math.max(mem.peak, mem.live);
  }
  const ctx = sl.cv.getContext("2d");
  if (!ctx || isLost(ctx)) {
    sl.failed = true;
    mem.failures++;
    return;
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, sl.cv.width, sl.cv.height);
  DPR = sl.dpr;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  try {
    sl.draw(ctx);
    sl.failed = false;
  } catch (err) {
    console.error(err);
    sl.failed = true;
    sl.wrap.insertAdjacentHTML("afterend", `<p class="err">draw failed: ${String(err.message || err)}</p>`);
  } finally {
    DPR = DEVICE_DPR;
  }
  mem.draws++;
  // The sprite caches are shared by every specimen; the terrain stamp plans hold sprites too, so drop them all
  // together (map.js resetRenderCaches) once they grow past the gallery's budget. They repaint on demand.
  const ts = terrainArtStats();
  if ((ts.pixels || 0) > SPRITE_BUDGET_PX || (ts.canvases || 0) > SPRITE_BUDGET_CANVASES) resetRenderCaches();
}

function startObservers() {
  nearObs?.disconnect();
  farObs?.disconnect();
  nearObs = new IntersectionObserver((entries) => {
    for (const e of entries) {
      const sl = bySlotWrap.get(e.target);
      if (!sl) continue;
      sl.near = e.isIntersecting;
      if (sl.near && !sl.live && !document.hidden) drawSlot(sl);
    }
  }, { rootMargin: NEAR_MARGIN });
  farObs = new IntersectionObserver((entries) => {
    for (const e of entries) {
      const sl = bySlotWrap.get(e.target);
      if (sl && !e.isIntersecting) freeSlot(sl);
    }
  }, { rootMargin: FAR_MARGIN });
  for (const sl of slots) {
    nearObs.observe(sl.wrap);
    farObs.observe(sl.wrap);
  }
}

function dropAllSlots() {
  nearObs?.disconnect();
  farObs?.disconnect();
  for (const sl of slots) freeSlot(sl);
  slots.clear();
}

// Context loss (render/canvasLoss.js, as in main.js): drop the shared caches, free every slot and redraw the near
// ones. A canvas that came up lost when drawn is retried here too.
// Bursts that follow each other quickly back off (100 ms doubling to 3.2 s), so a browser under GPU pressure is not
// pushed into a loop of redraw → loss → redraw.
let lossTimer = 0, lossBackoff = 100, lastLoss = 0;
onCanvasLoss(({ lost, restored }) => {
  mem.recoveries++;
  const now = performance.now();
  lossBackoff = now - lastLoss < 2000 ? Math.min(3200, lossBackoff * 2) : 100;
  lastLoss = now;
  if (mem.recoveries <= 3 || mem.recoveries % 20 === 0) {
    console.warn(`gallery: canvas context ${lost ? "lost" : ""}${lost && restored ? "+" : ""}${restored ? "restored" : ""}; redrawing in ${lossBackoff} ms`);
  }
  resetRenderCaches();
  for (const sl of slots) freeSlot(sl);
  clearTimeout(lossTimer);
  // Chrome drops the 2D contexts of a background tab; redrawing while hidden only gets them dropped again. The
  // visibilitychange handler below redraws when the tab is shown.
  if (!document.hidden) lossTimer = setTimeout(redrawNear, lossBackoff);
});

function redrawNear() {
  if (document.hidden) return;
  for (const sl of slots) {
    if (sl.live && isLost(sl.cv)) freeSlot(sl);
    if (sl.near && !sl.live) drawSlot(sl);
  }
}
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) setTimeout(redrawNear, 50);
});

// For QA: window.__gallery.mem() → live / peak canvas Mpx, slot counts.
window.__gallery = {
  mem: () => ({
    slots: slots.size, live: [...slots].filter((s) => s.live).length, failed: [...slots].filter((s) => s.failed).length,
    liveMpx: +(mem.live / 1e6).toFixed(2), peakMpx: +(mem.peak / 1e6).toFixed(2),
    spriteMpx: +((terrainArtStats().pixels || 0) / 1e6).toFixed(2), draws: mem.draws, frees: mem.frees, recoveries: mem.recoveries,
  }),
};

function section(id, title, text) {
  const s = document.createElement("section");
  s.id = id;
  s.innerHTML = `<h2>${title}</h2>${text ? `<p>${text}</p>` : ""}`;
  document.getElementById("gallery").appendChild(s);
  return s;
}

function tierBlock(host, title, note = "") {
  const d = document.createElement("div");
  d.className = "tier";
  d.innerHTML = `<h3>${title}${note ? `<span class="muted">${note}</span>` : ""}</h3>`;
  host.appendChild(d);
  return d;
}

const tierName = (Rpx) => `${lodFor(Rpx)} · R ${Rpx}px`;

function text(ctx, str, x, y, { font = LABEL, color = inkColor(), align = "center", base = "middle" } = {}) {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = base;
  ctx.fillText(str, x, y);
}

/** Put world point (wx, wy) at css (px, py) with `s` css px per km. */
function worldAt(ctx, px, py, wx, wy, s) {
  ctx.setTransform(DPR * s, 0, 0, DPR * s, DPR * (px - wx * s), DPR * (py - wy * s));
}

function hexPathAt(ctx, grid, i, f = 1) {
  const x = grid.cx(i), y = grid.cy(i);
  ctx.beginPath();
  ctx.moveTo(x + grid.corners[0][0] * f, y + grid.corners[0][1] * f);
  for (let k = 1; k < 6; k++) ctx.lineTo(x + grid.corners[k][0] * f, y + grid.corners[k][1] * f);
  ctx.closePath();
}

// A world.json-shaped object for prepareWorld(). cell(c, r) → {owner, water, relief, cover, elev, pct: {..}}.
// region "au" uses the AU cover table (DATA_CONTRACTS.md); `projection` (see auProjection) places the grid on the
// map so the art's geography (tropics, field bands) works as on a real world.json.
function synthWorld(cols, rows, cell, { rivers = [], states = 2, region = REGION.US, projection = null } = {}) {
  const n = cols * rows;
  const W = Math.sqrt(3) * R, H = 1.5 * R;
  const keys = ["forest", "crop", "pasture", "grass", "shrub", "wetland", "developed"];
  const world = {
    version: 2, grid: { radius: R, cols, rows }, width: cols * W + W / 2, height: (rows - 1) * H + 2 * R, margin: 0,
    owner: new Array(n), county: new Array(n).fill(-1), elev: new Array(n), water: new Array(n), relief: new Array(n),
    cover: new Array(n), pct: Object.fromEntries(keys.map((k) => [k, new Array(n).fill(0)])),
    tables: resolveTables(null, region),
    states: [{ fips: "90", abbr: "AL", name: "Alpha" }, { fips: "91", abbr: "BE", name: "Beta" }].slice(0, states),
    counties: [], rivers,
  };
  if (projection) world.projection = projection;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      const d = cell(c, r);
      world.owner[i] = d.owner ?? 0;
      world.water[i] = d.water ?? 0;
      world.relief[i] = d.water ? 0 : d.relief ?? 0;
      world.cover[i] = d.water ? 0 : d.cover ?? 0;
      world.elev[i] = d.elev ?? 200;
      if (d.elevMax != null) (world.elev_max ??= new Array(n).fill(null))[i] = d.elevMax;
      for (const [k, v] of Object.entries(d.pct || {})) world.pct[k][i] = v;
    }
  }
  return world;
}

const PCT_KEY = { 1: "forest", 2: "forest", 3: "forest", 4: "shrub", 5: "grass", 6: "pasture", 7: "crop", 8: "wetland", 9: "developed" };
const RELIEF_ELEV = [250, 650, 1900, 3200];

// --- 1. terrain specimens --------------------------------------------------------------------------------------

function renderTerrain() {
  const sec = section("terrain", "Terrain: cover × relief <span class=\"ref\">US reference table</span>",
    "Each hex: the tile colour from world.js, then <code>drawTerrainGlyphs()</code> from <code>render/art/terrain.js</code>. " +
    "Columns are the land-cover ids of world.json (the last one is foreign land, painted as fog of war); rows are relief, " +
    "plus flat and hilly cells that are 35% forest. Hex shading is switched off so every specimen is lit the same.");
  const covers = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, "foreign"];
  const rowsSpec = [
    { name: "Flat", relief: 0 }, { name: "Hills", relief: 1 }, { name: "Mountains", relief: 2 }, { name: "Peaks", relief: 3 },
    { name: "Flat, 35% forest", relief: 0, forest: 35 }, { name: "Hills, 35% forest", relief: 1, forest: 35 },
  ];
  const tables = resolveTables(null);
  const coverName = (c) => (c === "foreign" ? "Foreign land" : tables.cover.find((t) => t.id === c)?.name ?? `cover ${c}`);
  const world = synthWorld(covers.length, rowsSpec.length, (c, r) => {
    const cv = covers[c], rs = rowsSpec[r];
    if (cv === "foreign") return { owner: -2, cover: 0, relief: rs.relief, elev: RELIEF_ELEV[rs.relief] };
    const pct = {};
    if (PCT_KEY[cv]) pct[PCT_KEY[cv]] = rs.forest ? 55 : 85;
    if (rs.forest && PCT_KEY[cv] !== "forest") pct.forest = rs.forest;
    if (rs.forest && PCT_KEY[cv] === "forest") pct.forest = 90;
    return { owner: 0, cover: cv, relief: rs.relief, elev: RELIEF_ELEV[rs.relief], pct };
  });
  const w = prepareWorld(world, []);
  w.shadeK.fill(0); // even lighting for specimens
  w.terrainColors = terrainColors(w);
  applyLens(w, null);
  const { grid } = w;

  for (const Rpx of TIERS) {
    const s = Rpx / R;
    const colW = Math.max(Math.sqrt(3) * Rpx + 26, 92), rowH = Math.max(2 * Rpx + 26, 44);
    const left = 120, top = 40;
    const cssW = left + colW * covers.length + 10, cssH = top + rowH * rowsSpec.length + 8;
    makeCanvas(tierBlock(sec, tierName(Rpx), Rpx <= GLYPHS_MIN_RPX ? "glyphs are off at this size (flat colour only)" : ""), cssW, cssH, (ctx) => {
      covers.forEach((cv, c) => {
        const name = coverName(cv);
        const words = name.split(" ");
        const half = Math.ceil(words.length / 2);
        const lines = words.length > 1 && name.length > 12 ? [words.slice(0, half).join(" "), words.slice(half).join(" ")] : [name];
        lines.forEach((ln, k) => text(ctx, ln, left + colW * (c + 0.5), 12 + k * 13, { font: "600 11px -apple-system, system-ui, sans-serif" }));
      });
      rowsSpec.forEach((rs, r) => {
        text(ctx, rs.name, 8, top + rowH * (r + 0.5), { align: "left", color: dimColor() });
        covers.forEach((_, c) => {
          const i = r * grid.cols + c;
          const px = left + colW * (c + 0.5), py = top + rowH * (r + 0.5);
          worldAt(ctx, px, py, grid.cx(i), grid.cy(i), s);
          hexPathAt(ctx, grid, i);
          ctx.fillStyle = w.colors[i];
          ctx.fill();
          if (opts.outline || Rpx > 11) {
            ctx.strokeStyle = opts.outline ? "rgba(255,240,200,.5)" : "rgba(0,0,0,.14)";
            ctx.lineWidth = 1 / s;
            ctx.stroke();
          }
          if (Rpx > GLYPHS_MIN_RPX) drawTerrainGlyphs(ctx, [i], w, { Rpx, s, lod: lodFor(Rpx) });
        });
      });
    });
  }
}

// --- 1b. Australian terrain specimens ------------------------------------------------------------------------------

/** A world.json `projection` (Australian Albers, EPSG:3577 parameters, margin 0) that puts map point (atX, atY) km at
 *  (lon, lat), so a synthetic grid sits at a real latitude (pipeline/core/geo.py Albers + MapProjection). */
function auProjection(lon, lat, atX, atY) {
  const p = { name: "Australian Albers (gallery)", crs: "EPSG:3577", sphere_km: 6371.0088, lat1: -18, lat2: -36, lat0: 0, lon0: 132, margin: 0 };
  const RAD = Math.PI / 180, RE = p.sphere_km;
  const n = (Math.sin(p.lat1 * RAD) + Math.sin(p.lat2 * RAD)) / 2;
  const c = Math.cos(p.lat1 * RAD) ** 2 + 2 * n * Math.sin(p.lat1 * RAD);
  const rho0 = (RE * Math.sqrt(c - 2 * n * Math.sin(p.lat0 * RAD))) / n;
  const rho = (RE * Math.sqrt(c - 2 * n * Math.sin(lat * RAD))) / n, th = n * (lon - p.lon0) * RAD;
  const X = rho * Math.sin(th), Y = rho0 - rho * Math.cos(th);
  return { ...p, min_x: X - atX, max_y: Y + atY };
}

const AU_COVERS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, "foreign"];
const PCT_KEY_AU = { 1: "forest", 2: "forest", 3: "grass", 4: "shrub", 5: "grass", 7: "crop", 8: "wetland", 9: "developed" };
const RELIEF_ELEV_AU = [220, 600, 1150, 2000]; // Australia tops out at 2,228 m: "Peaks" barely exists

function renderTerrainAU() {
  const sec = section("terrain-au", "Terrain: Australia",
    "The AU land-cover table (world.json <code>tables.cover</code> keys <code>forest_closed … barren</code>; ids 1–3 and 6 " +
    "reuse US slots), drawn by the same <code>drawTerrainGlyphs()</code>: the art picks AU kinds from the keys. Each group is " +
    "a synthetic world placed at a real latitude with an Australian Albers <code>projection</code>, so the closed forest turns " +
    "to rainforest and termite mounds appear in the tropics, and wetland on the sea coast turns to mangroves. Ice (11) is " +
    "reserved and unused in AU. Hex shading is off.");
  const tables = resolveTables(null, REGION.AU);
  const coverName = (c) => (c === "foreign" ? "Foreign land" : tables.cover.find((t) => t.id === c)?.name ?? `cover ${c}`);
  const groups = [
    { name: "34°S", lon: 147, lat: -34, rows: [
      { name: "Flat", relief: 0 }, { name: "Hills", relief: 1 }, { name: "Mountains", relief: 2 }, { name: "Peaks", relief: 3 },
      { name: "Flat, 35% forest", relief: 0, forest: 35 }, { name: "Hills, 35% forest", relief: 1, forest: 35 },
    ] },
    { name: "15°S", lon: 133, lat: -15, rows: [{ name: "Flat, tropics", relief: 0 }, { name: "Hills, tropics", relief: 1 }] },
    { name: "17°S", lon: 141, lat: -17, rows: [{ name: "Flat, sea coast", relief: 0 }], coast: true },
  ];
  const W = Math.sqrt(3) * R, H = 1.5 * R;
  for (const gp of groups) {
    const cols = AU_COVERS.length, rows = gp.rows.length + (gp.coast ? 1 : 0);
    const world = synthWorld(cols, rows, (c, r) => {
      if (r >= gp.rows.length) return { owner: -1, water: 2, elev: -30 }; // the sea below the coast row
      const cv = AU_COVERS[c], rs = gp.rows[r];
      if (cv === "foreign") return { owner: -2, cover: 0, relief: rs.relief, elev: RELIEF_ELEV_AU[rs.relief] };
      const pct = {};
      if (PCT_KEY_AU[cv]) pct[PCT_KEY_AU[cv]] = rs.forest ? 55 : 85;
      if (rs.forest && PCT_KEY_AU[cv] !== "forest") pct.forest = rs.forest;
      if (rs.forest && PCT_KEY_AU[cv] === "forest") pct.forest = 90;
      if (!rs.forest && cv === COVER_AU.FOREST_OPEN) pct.forest = 55;
      return { owner: 0, cover: cv, relief: rs.relief, elev: RELIEF_ELEV_AU[rs.relief], pct };
    }, { region: REGION.AU, projection: auProjection(gp.lon, gp.lat, (cols * W) / 2, (rows * H) / 2) });
    gp.w = prepareWorld(world, []);
    gp.w.shadeK.fill(0);
    gp.w.terrainColors = terrainColors(gp.w);
    applyLens(gp.w, null);
  }
  const nRows = groups.reduce((a, gp) => a + gp.rows.length, 0);
  for (const Rpx of TIERS) {
    const s = Rpx / R;
    const colW = Math.max(Math.sqrt(3) * Rpx + 26, 92), rowH = Math.max(2 * Rpx + 26, 44);
    const left = 150, top = 40;
    const cssW = left + colW * AU_COVERS.length + 10, cssH = top + rowH * nRows + 8;
    makeCanvas(tierBlock(sec, tierName(Rpx), Rpx <= GLYPHS_MIN_RPX ? "glyphs are off at this size (flat colour only)" : ""), cssW, cssH, (ctx) => {
      AU_COVERS.forEach((cv, c) => {
        const name = coverName(cv);
        const words = name.split(" ");
        const half = Math.ceil(words.length / 2);
        const lines = words.length > 1 && name.length > 12 ? [words.slice(0, half).join(" "), words.slice(half).join(" ")] : [name];
        lines.forEach((ln, k) => text(ctx, ln, left + colW * (c + 0.5), 12 + k * 13, { font: "600 11px -apple-system, system-ui, sans-serif" }));
      });
      let row = 0;
      for (const gp of groups) {
        const { grid } = gp.w;
        gp.rows.forEach((rs, r) => {
          const py = top + rowH * (row + 0.5);
          text(ctx, `${gp.name} · ${rs.name}`, 8, py, { align: "left", color: dimColor() });
          AU_COVERS.forEach((_, c) => {
            const i = r * grid.cols + c;
            const px = left + colW * (c + 0.5);
            worldAt(ctx, px, py, grid.cx(i), grid.cy(i), s);
            hexPathAt(ctx, grid, i);
            ctx.fillStyle = gp.w.colors[i];
            ctx.fill();
            if (opts.outline || Rpx > 11) {
              ctx.strokeStyle = opts.outline ? "rgba(255,240,200,.5)" : "rgba(0,0,0,.14)";
              ctx.lineWidth = 1 / s;
              ctx.stroke();
            }
            if (Rpx > GLYPHS_MIN_RPX) {
              // drawTerrainGlyphs draws every salt lake of the world on each call, so the specimen grid (where the salt
              // column is one long lake) draws the lake only for a salt cell, clipped to its hex: the crust as a tile.
              // The lobed lake beds themselves are in "AU specimens" below.
              const salt = AU_COVERS[c] === COVER_AU.SALT_PAN;
              ctx.save();
              if (salt) {
                hexPathAt(ctx, grid, i);
                ctx.clip();
              }
              drawTerrainGlyphs(ctx, [i], gp.w, { Rpx, s, lod: lodFor(Rpx), saltPans: salt });
              ctx.restore();
            }
          });
          row++;
        });
      }
    });
  }
}

// --- 2. landscape scene (map.js drawStatic on a synthetic world) ----------------------------------------------------

function sceneWorld() {
  const cols = 26, rows = 16;
  const cityCells = new Map([[11 * cols + 8, 5.2e6], [8 * cols + 14, 3.1e5], [12 * cols + 19, 6.3e6], [4 * cols + 9, 7e4]]);
  const lake = new Set([6 * cols + 10, 6 * cols + 11, 7 * cols + 10, 5 * cols + 11]);
  const urban = new Set([10 * cols + 8, 11 * cols + 7, 11 * cols + 9, 12 * cols + 8, 12 * cols + 7, 11 * cols + 19, 12 * cols + 20]);
  const world = synthWorld(cols, rows, (c, r) => {
    const i = r * cols + c;
    if (c <= 3) return { owner: -1, water: 1, elev: -3600 + c * 900 };
    if (c === 4 || (c === 5 && (r < 4 || r > 13))) return { owner: -1, water: 2, elev: -60 };
    if (r <= 1) return { owner: -2, cover: 0, relief: c > 20 ? 2 : 0, elev: c > 20 ? 1800 : 300 };
    if (lake.has(i)) return { owner: 0, water: 3, elev: -20 };
    const owner = c < 16 ? 0 : 1;
    const base = { owner, relief: 0, elev: 200 + c * 40 };
    if (urban.has(i)) return { ...base, cover: COVER.URBAN, pct: { developed: 70, grass: 20 } };
    if (cityCells.has(i)) return { ...base, cover: COVER.URBAN, pct: { developed: 80 } };
    if (c <= 6) return { ...base, cover: COVER.WETLAND, pct: { wetland: 70, forest: 20 } };
    if (c <= 8) return { ...base, cover: COVER.CROP, pct: { crop: 80 } };
    if (c === 9) return { ...base, cover: COVER.PASTURE, pct: { pasture: 70, forest: 20 } };
    if (c <= 11) return { ...base, cover: r % 3 ? COVER.DECIDUOUS : COVER.MIXED, pct: { forest: 85 } };
    if (c <= 13) return { ...base, cover: COVER.GRASS, pct: { grass: 80 } };
    if (c <= 15) return { ...base, cover: COVER.SCRUB, pct: { shrub: 80 }, elev: 900 };
    if (c <= 17) return { ...base, cover: r % 4 ? COVER.SCRUB : COVER.BARREN, pct: { shrub: 50 }, relief: r % 2, elev: 1200 };
    if (c <= 21) return { ...base, cover: COVER.EVERGREEN, pct: { forest: 85 }, relief: c >= 20 ? 1 : 0, elev: 1400 + (c - 18) * 200 };
    if (c <= 23) return { ...base, cover: COVER.EVERGREEN, pct: { forest: 50 }, relief: 2, elev: 2300 };
    return { ...base, cover: r < 8 ? COVER.ICE : COVER.BARREN, relief: 3, elev: 3400 };
  });
  const g = { W: Math.sqrt(3) * R, H: 1.5 * R };
  const at = (c, r) => [g.W * (c + 0.5 * (r & 1)), g.H * r];
  world.rivers = [
    { name: "Big River", rank: 2, pts: [...at(22.6, 2), ...at(20, 4.2), ...at(17, 5.6), ...at(14, 6.4), ...at(11.5, 6.4)] },
    { name: "Outflow", rank: 3, pts: [...at(10, 7.4), ...at(8.4, 8.8), ...at(6.5, 9.4), ...at(4.6, 9.8)] },
    { name: "Creek", rank: 6, pts: [...at(16.4, 12.6), ...at(14, 11), ...at(13, 8.6)] },
  ];
  const cities = [...cityCells].map(([cell, population], k) => ({
    id: `9000${k}`, name: ["Harbor City", "Midtown", "Capitol", "Pinefield"][k], cell, population, capital: k === 2,
  }));
  const w = prepareWorld(world, cities);
  applyLens(w, null);
  return w;
}

function renderScene() {
  const sec = section("scene", "Landscape <span class=\"ref\">US reference</span>",
    "A synthetic map drawn by <code>render/map.js drawStatic()</code> exactly as the app draws the real one: ocean, coast, a lake, " +
    "rivers, two states with their border bands, foreign land in the north, urban fringe and four cities (one is the capital). " +
    "Edge fog is off.");
  const w = sceneWorld();
  const W = w.raw.width, H = w.raw.height;
  for (const Rpx of TIERS) {
    const s = Rpx / R;
    // The close tier shows the middle of the scene only.
    const crop = Rpx >= 44 ? { x0: W * 0.18, y0: H * 0.18, x1: W * 0.68, y1: H * 0.92 } : { x0: 0, y0: 0, x1: W, y1: H };
    const cssW = Math.ceil((crop.x1 - crop.x0) * s), cssH = Math.ceil((crop.y1 - crop.y0) * s);
    makeCanvas(tierBlock(sec, tierName(Rpx), Rpx >= 44 ? "centre crop" : ""), cssW, cssH, (ctx) => {
      drawStatic(ctx, { ...crop, s, dpr: DPR, cssW, cssH }, w, { lens: null, showResources: false, edgeFog: false, labels: true });
      if (opts.outline) {
        ctx.setTransform(DPR * s, 0, 0, DPR * s, -crop.x0 * DPR * s, -crop.y0 * DPR * s);
        ctx.beginPath();
        for (let i = 0; i < w.grid.size; i++) {
          const x = w.grid.cx(i), y = w.grid.cy(i);
          ctx.moveTo(x + w.grid.corners[0][0], y + w.grid.corners[0][1]);
          for (let k = 1; k < 6; k++) ctx.lineTo(x + w.grid.corners[k][0], y + w.grid.corners[k][1]);
          ctx.closePath();
        }
        ctx.strokeStyle = "rgba(255,240,200,.35)";
        ctx.lineWidth = 1 / s;
        ctx.stroke();
      }
    });
  }
}

// A synthetic Australian landscape, west to east: sea, mangrove coast, wheat belt, a eucalypt-clad range, savanna,
// mallee, spinifex with a red-ochre range, a salt lake, then red dune fields and gibber; foreign land (fog) on top.
function sceneWorldAU() {
  const cols = 26, rows = 16;
  const cityCells = new Map([[10 * cols + 8, 2.1e6], [6 * cols + 13, 4.5e4]]);
  const salt = new Set([7 * cols + 19, 7 * cols + 20, 8 * cols + 19, 8 * cols + 20, 8 * cols + 21, 9 * cols + 20, 6 * cols + 20]);
  const urban = new Set([10 * cols + 7, 10 * cols + 9, 11 * cols + 8, 9 * cols + 8]);
  const W = Math.sqrt(3) * R, H = 1.5 * R;
  const world = synthWorld(cols, rows, (c, r) => {
    const i = r * cols + c;
    if (c <= 3) return { owner: -1, water: 1, elev: -3600 + c * 900 };
    if (c === 4 || (c === 5 && (r < 4 || r > 13))) return { owner: -1, water: 2, elev: -40 };
    if (r <= 1) return { owner: -2, cover: 0, relief: c > 20 ? 1 : 0, elev: c > 20 ? 700 : 150 };
    const owner = c < 16 ? 0 : 1;
    const base = { owner, relief: 0, elev: 150 + c * 12 };
    const A = COVER_AU;
    if (urban.has(i)) return { ...base, cover: A.URBAN, pct: { developed: 70, grass: 20 } };
    if (cityCells.has(i)) return { ...base, cover: A.URBAN, pct: { developed: 80 } };
    if (salt.has(i)) return { ...base, cover: A.SALT_PAN, elev: -10 };
    if (c === 5 || (c === 6 && r % 3 === 0)) return { ...base, cover: A.WETLAND, pct: { wetland: 70 } };
    if (c <= 9) return { ...base, cover: A.CROP, pct: { crop: 85 } };
    if (c <= 11) return { ...base, cover: r < 8 ? A.FOREST_CLOSED : A.FOREST_OPEN, pct: { forest: r < 8 ? 85 : 55 }, relief: c === 11 ? 2 : 1, elev: c === 11 ? 1300 : 700 };
    if (c <= 13) return { ...base, cover: A.WOODLAND, pct: { grass: 70, forest: 15 } };
    if (c <= 15) return { ...base, cover: A.SCRUB, pct: { shrub: 80 }, relief: r % 5 === 0 ? 1 : 0 };
    if (c <= 18) return { ...base, cover: A.GRASSLAND, pct: { grass: 80 }, relief: c === 17 && r > 8 ? 2 : 0, elev: c === 17 && r > 8 ? 900 : 350 };
    return { ...base, cover: A.BARREN, elev: 120 };
  }, { region: REGION.AU, projection: auProjection(137, -29, (cols * W) / 2, (rows * H) / 2) });
  const at = (c, r) => [W * (c + 0.5 * (r & 1)), H * r];
  world.rivers = [
    { name: "Creek", rank: 4, pts: [...at(11.2, 4), ...at(9, 6.5), ...at(7, 8), ...at(5, 9.2)] },
  ];
  const cities = [...cityCells].map(([cell, population], k) => ({
    id: `9100${k}`, name: ["Port City", "Siding"][k], cell, population, capital: k === 0,
  }));
  const w = prepareWorld(world, cities);
  applyLens(w, null);
  return w;
}

function renderSceneAU() {
  const sec = section("scene-au", "Landscape: Australia",
    "A synthetic Australian map (at about 29°S) drawn by <code>render/map.js drawStatic()</code>: mangrove coast, wheat-belt " +
    "paddocks, a eucalypt-clad range, savanna, mallee, spinifex with a red-ochre range, a salt lake and red dune fields, " +
    "with fogged foreign land along the top. Edge fog is off.");
  const w = sceneWorldAU();
  const W = w.raw.width, H = w.raw.height;
  for (const Rpx of TIERS) {
    const s = Rpx / R;
    const crop = Rpx >= 44 ? { x0: W * 0.18, y0: H * 0.18, x1: W * 0.68, y1: H * 0.92 } : { x0: 0, y0: 0, x1: W, y1: H };
    const cssW = Math.ceil((crop.x1 - crop.x0) * s), cssH = Math.ceil((crop.y1 - crop.y0) * s);
    makeCanvas(tierBlock(sec, tierName(Rpx), Rpx >= 44 ? "centre crop" : ""), cssW, cssH, (ctx) => {
      drawStatic(ctx, { ...crop, s, dpr: DPR, cssW, cssH }, w, { lens: null, showResources: false, edgeFog: false, labels: true });
    });
  }
}

// --- 2c. AU specimens (STYLE_AU.md tasks T1, T3, T5) -----------------------------------------------------------------

// Small synthetic AU worlds, each placed at a real latitude, drawn by drawStatic at every zoom tier.
const SPECIMENS_AU = [
  {
    name: "Salt lakes", note: "a 3-hex lake bed and a lone pan on dune country and spinifex (28.5°S)", lon: 137.3, lat: -28.5, cols: 9, rows: 6,
    cell: (c, r) => {
      const A = COVER_AU;
      if ((r === 2 && (c === 2 || c === 3)) || (r === 3 && c === 2)) return { cover: A.SALT_PAN, elev: -12 };
      if (r === 3 && c === 6) return { cover: A.SALT_PAN, elev: 40 };
      if (c <= 4) return { cover: A.BARREN, elev: 40 };
      return { cover: A.GRASSLAND, pct: { grass: 80 }, elev: 120 };
    },
  },
  {
    name: "Grassland: tropical tussock savanna", note: "15°S, woody cover 3–30%", lon: 133, lat: -15, cols: 6, rows: 4,
    cell: (c, r) => ({ cover: COVER_AU.GRASSLAND, pct: { grass: 80, forest: [3, 6, 12, 18, 25, 30][c] }, elev: 150, relief: r === 3 && c > 3 ? 1 : 0 }),
  },
  {
    name: "Grassland: temperate pasture and tussock", note: "Monaro, 36.5°S", lon: 149, lat: -36.5, cols: 6, rows: 4,
    cell: (c, r) => ({ cover: COVER_AU.GRASSLAND, pct: { grass: 85 }, elev: 900, relief: r === 3 && c > 3 ? 1 : 0 }),
  },
  {
    name: "Grassland: arid hummock spinifex", note: "24°S", lon: 128, lat: -24, cols: 6, rows: 4,
    cell: (c, r) => ({ cover: COVER_AU.GRASSLAND, pct: { grass: 85 }, elev: 450, relief: r === 3 && c > 3 ? 1 : 0 }),
  },
  {
    name: "Alps: snow dusting", note: "36.4°S; left columns sample 1,900 m (dusted), right columns 1,300 m (bare)", lon: 148.3, lat: -36.4, cols: 6, rows: 4,
    cell: (c) => ({ cover: c % 3 === 2 ? COVER_AU.GRASSLAND : COVER_AU.FOREST_OPEN, pct: { forest: c % 3 === 2 ? 10 : 60 }, relief: 2, elev: 1300, elevMax: c < 3 ? 1900 : 1300 }),
  },
];

function renderSpecimensAU() {
  const sec = section("specimens-au", "AU specimens",
    "The M0 art fixes (docs/STYLE_AU.md §7): salt lakes drawn as one lobed bed per lake (T1), the three regional art " +
    "variants of the one grassland class (T3) and the snow dusting on the Alps (T5). Each specimen is a small synthetic " +
    "world at a real latitude, drawn by <code>render/map.js drawStatic()</code>; the edge cells are sea so coasts show.");
  const W = Math.sqrt(3) * R, H = 1.5 * R;
  const worlds = SPECIMENS_AU.map((sp) => {
    const world = synthWorld(sp.cols, sp.rows, (c, r) => {
      if (c === 0 || r === 0 || c === sp.cols - 1 || r === sp.rows - 1) return { owner: -1, water: 2, elev: -30 };
      return { owner: 0, relief: 0, ...sp.cell(c - 1, r - 1) };
    }, { region: REGION.AU, projection: auProjection(sp.lon, sp.lat, (sp.cols * W) / 2, (sp.rows * H) / 2) });
    const w = prepareWorld(world, []);
    applyLens(w, null);
    return { sp, w };
  });
  for (const Rpx of TIERS) {
    const s = Rpx / R;
    const tier = tierBlock(sec, tierName(Rpx), Rpx <= GLYPHS_MIN_RPX ? "glyphs are off at this size (salt lakes are still drawn)" : "");
    for (const { sp, w } of worlds) {
      const cap = document.createElement("div");
      cap.className = "muted";
      cap.style.margin = "6px 0 2px";
      cap.textContent = `${sp.name} · ${sp.note}`;
      tier.appendChild(cap);
      const vp = { x0: 0, y0: 0, x1: w.raw.width, y1: w.raw.height };
      const cssW = Math.ceil(vp.x1 * s), cssH = Math.ceil(vp.y1 * s);
      makeCanvas(tier, cssW, cssH, (ctx) => {
        drawStatic(ctx, { ...vp, s, dpr: DPR, cssW, cssH }, w, { lens: null, showResources: false, edgeFog: false, labels: false });
      });
    }
  }
}

// --- 3. city tiles ------------------------------------------------------------------------------------------------

function renderCities() {
  const sec = section("cities", "City tiles",
    "<code>render/art/city.js drawCityTile()</code> on a grassland hex, by population, plus the national capital: the US " +
    "reference capitol, and the AU parliament (<code>region: \"au\"</code>; a colonnade with a grassed mound and a bare flagpole, a forecourt and a lake shore). " +
    "At small zoom a city is a dot (<code>cityIsDot</code>) or hidden (<code>cityTileVisible</code>).");
  // One population per size class (render/art/city.js cityClass), labelled with the class.
  const pops = [8e4, 2.5e5, 8e5, 3e6, 2e7];
  const specs = pops.map((p, k) => ({ id: `c${k}`, name: `${p}`, population: p, capital: false, label: `${cityClass(p).id} · ${fmtPop(p)}` }));
  specs.push({ id: "cap", name: "Capital", population: 6.3e6, capital: true, label: "Capital, US (6.3M)" });
  // AU national capital: the generic parliament (region "au"), at Canberra's size class.
  specs.push({ id: "cap-au", name: "Capital", population: 4.85e5, capital: true, region: "au", label: "Capital, AU (485K)" });
  const grass = "rgb(150,170,92)";
  for (const Rpx of TIERS) {
    const s = Rpx / R;
    const colW = Math.max(Math.sqrt(3) * Rpx + 40, 110), rowH = Math.max(2 * Rpx + 34, 60);
    const cssW = colW * specs.length + 10, cssH = rowH + 26;
    makeCanvas(tierBlock(sec, tierName(Rpx)), cssW, cssH, (ctx) => {
      specs.forEach((city, k) => {
        const px = colW * (k + 0.5), py = 22 + rowH / 2;
        text(ctx, city.label, px, 10, { color: dimColor() });
        // A plain land hex under the city (world units around (0, 0)).
        worldAt(ctx, px, py, 0, 0, s);
        ctx.beginPath();
        for (let j = 0; j < 6; j++) {
          const a = ((60 * j - 30) * Math.PI) / 180;
          const x = R * Math.cos(a), y = R * Math.sin(a);
          j ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        }
        ctx.closePath();
        ctx.fillStyle = grass;
        ctx.fill();
        ctx.strokeStyle = opts.outline ? "rgba(255,240,200,.5)" : "rgba(0,0,0,.2)";
        ctx.lineWidth = 1 / s;
        ctx.stroke();
        if (!cityTileVisible(city, Rpx)) {
          text(ctx, "hidden", px, py, { color: "rgba(30,20,10,.7)" });
          return;
        }
        worldAt(ctx, px, py, 0, 0, s);
        drawCityTile(ctx, city, 0, 0, R, { Rpx, s, lod: lodFor(Rpx), stateColor: STATE_PALETTE[k % STATE_PALETTE.length], seed: 1000 + k * 37, region: city.region || "us" });
        if (opts.lodLabels) text(ctx, cityIsDot(city, Rpx) ? "dot" : "tile", px, py + rowH / 2 - 2, { color: dimColor(), font: "10px -apple-system, system-ui, sans-serif" });
      });
    });
  }
}

const fmtPop = (p) => (p >= 1e6 ? `${p / 1e6}M` : `${p / 1e3}K`);

// --- 4. water ----------------------------------------------------------------------------------------------------

function renderWater() {
  const sec = section("water", "Water",
    "Water tiles (deep ocean, ocean, coast, lake) with the wave texture and <code>drawWaterGlyphs()</code> from " +
    "<code>render/art/water.js</code>, and rivers by rank (1 = biggest) over land. Coast foam is visible in the landscape above.");
  const kinds = [
    { name: "Deep ocean", water: 1, elev: -4000 }, { name: "Ocean", water: 1, elev: -900 },
    { name: "Coast", water: 2, elev: -60 }, { name: "Lake", water: 3, elev: -20 }, { name: "Land", water: 0, elev: 200 },
  ];
  const world = synthWorld(kinds.length, 1, (c) => {
    const k = kinds[c];
    return k.water ? { owner: -1, water: k.water, elev: k.elev } : { owner: 0, cover: COVER.GRASS, elev: k.elev, pct: { grass: 80 } };
  }, { states: 1 });
  const w = prepareWorld(world, []);
  w.shadeK.fill(0);
  w.terrainColors = terrainColors(w);
  applyLens(w, null);
  const { grid } = w;
  for (const Rpx of TIERS) {
    const s = Rpx / R;
    const colW = Math.max(Math.sqrt(3) * Rpx + 30, 100), rowH = Math.max(2 * Rpx + 26, 50);
    const riverW = Math.max(240, 8 * Rpx);
    const cssW = colW * kinds.length + riverW + 30, cssH = rowH + 26;
    makeCanvas(tierBlock(sec, tierName(Rpx)), cssW, cssH, (ctx) => {
      kinds.forEach((k, c) => {
        const px = colW * (c + 0.5), py = 22 + rowH / 2;
        text(ctx, k.name, px, 10, { color: dimColor() });
        const i = c;
        worldAt(ctx, px, py, grid.cx(i), grid.cy(i), s);
        hexPathAt(ctx, grid, i);
        ctx.fillStyle = w.colors[i];
        ctx.fill();
        if (k.water) {
          ctx.save();
          ctx.clip();
          // The texture is screen-space: give it a viewport whose origin puts this hex where it is on the canvas.
          const vp = { x0: grid.cx(i) - px / s, y0: grid.cy(i) - py / s, s, dpr: DPR };
          drawOceanTexture(ctx, vp);
          ctx.restore();
          worldAt(ctx, px, py, grid.cx(i), grid.cy(i), s);
          drawWaterGlyphs(ctx, [i], w, { Rpx, s, lod: lodFor(Rpx) });
        }
        if (opts.outline) {
          worldAt(ctx, px, py, grid.cx(i), grid.cy(i), s);
          hexPathAt(ctx, grid, i);
          ctx.strokeStyle = "rgba(255,240,200,.5)";
          ctx.lineWidth = 1 / s;
          ctx.stroke();
        }
      });
      // Rivers by rank on a land strip.
      const x0 = colW * kinds.length + 20, y0 = 22, h = rowH;
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      ctx.fillStyle = w.colors[kinds.length - 1];
      ctx.fillRect(x0, y0, riverW, h);
      text(ctx, "Rivers, rank 1 · 3 · 5 · 8", x0 + riverW / 2, 10, { color: dimColor() });
      const ranks = [1, 3, 5, 8];
      const fake = {
        raw: {
          rivers: ranks.map((rank, k) => {
            const ry = (y0 + (h * (k + 0.6)) / (ranks.length + 0.2)) / s;
            const pts = [];
            for (let t = 0; t <= 12; t++) pts.push((x0 + 6 + (t / 12) * (riverW - 12)) / s, ry + Math.sin(t * 0.9 + k) * (h * 0.06) / s);
            return { name: `rank ${rank}`, rank, pts };
          }),
        },
      };
      ctx.setTransform(DPR * s, 0, 0, DPR * s, 0, 0);
      drawRivers(ctx, fake, { s, Rpx, lod: lodFor(Rpx), lens: false });
    });
  }
}

// --- 5. icons ------------------------------------------------------------------------------------------------------

function renderIcons() {
  const ids = ICON_IDS.filter((id) => !(id in ALIASES)).sort();
  const sec = section("icons", `Icons (${ids.length})`,
    "Every icon in <code>icons.js</code> as drawn on the map by <code>drawIcon()</code>: medallions at 14, 20 and 32 px, then the bare glyph at 32 px. " +
    "Aliases are left out.");
  const cellW = 150, cellH = 64, perRow = Math.max(1, Math.floor((Math.min(window.innerWidth, 1800) - 60) / cellW));
  const rows = Math.ceil(ids.length / perRow);
  makeCanvas(sec, cellW * perRow + 10, rows * cellH + 10, (ctx) => {
    ids.forEach((id, k) => {
      const x = (k % perRow) * cellW + 8, y = Math.floor(k / perRow) * cellH + 6;
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      let cx = x + 10;
      for (const size of [14, 20, 32]) {
        drawIcon(ctx, id, cx, y + 22, size);
        cx += size + 8;
      }
      drawIcon(ctx, id, cx + 12, y + 22, 32, { medallion: false, color: "#f8f0d8" });
      text(ctx, id, x + cellW / 2 - 8, y + 50, { color: dimColor(), font: "10.5px ui-monospace, Menlo, monospace" });
    });
  });
  // Resource medallions with the value-pip ring (map.js passes 1–5 pips from the site's size within its type).
  const pipIds = ["r-nuclear", "r-wind", "r-solar", "r-coal_mine", "r-oil"].filter((id) => ICON_IDS.includes(id));
  if (pipIds.length) {
    makeCanvas(tierBlock(sec, "value pips (1–5) at 24 px"), 5 * 44 * pipIds.length / 2 + 40, 6 + 40 * Math.ceil(pipIds.length / 2), (c2) => {
      c2.setTransform(DPR, 0, 0, DPR, 0, 0);
      pipIds.forEach((id, k) => {
        for (let p = 1; p <= 5; p++) drawIcon(c2, id, 24 + ((k % 2) * 5 + p - 1) * 44, 24 + Math.floor(k / 2) * 40, 24, { pips: p });
      });
    });
  }
}

// --- 5b. AU lenses ---------------------------------------------------------------------------------------------------

// The AU lens set (DATA_CONTRACTS "AU M2", plus `rent`, which replaces `home`) and the icon each one uses.
const AU_LENS_ICONS = [
  ["density", "l-people", "Population"], ["age", "l-age", "Median age"], ["foreign_born", "l-foreign-born", "Born overseas"],
  ["veterans", "l-veterans", "Veterans"], ["income", "l-income", "Income"], ["rent", "l-rent", "Rent"],
  ["irsd", "l-irsd", "SEIFA disadvantage"], ["bachelors", "l-degrees", "Degrees"], ["commute", "l-transit", "Public transport"],
  ["homeownership", "l-homeownership", "Homeowners"], ["health", "l-health", "Long-term conditions"], ["faith", "l-faith", "Religion"],
  ["faith_tradition", "l-faith-tradition", "Largest religion"], ["disasters", "l-disasters", "Disasters"],
  ["forest", "l-forest", "Forest"], ["farmland", "l-farmland", "Cropland"], ["developed", "l-developed", "Built-up"],
];

async function renderLensesAU() {
  const sec = section("lenses-au", "Lenses AU",
    "The AU lens set with its icons, then each lens of <code>lenses.json</code> coloured by the map's own " +
    "<code>world.js lensColorFn()</code> (what <code>applyLens</code> paints on the hexes, before relief shading): " +
    "below the domain, 9 steps across it, above it, and null (no data). Category lenses show one block per category. " +
    "(Dev: open with <code>?fixture=m2</code>, served from auciv/, for the FAKE M2 fixture.)");
  const cellW = 250, cellH = 44, perRow = Math.max(1, Math.floor((Math.min(window.innerWidth, 1800) - 60) / cellW));
  makeCanvas(tierBlock(sec, "AU lens icons", " lens id → icon"), cellW * perRow + 10, Math.ceil(AU_LENS_ICONS.length / perRow) * cellH + 8, (ctx) => {
    AU_LENS_ICONS.forEach(([id, icon, name], k) => {
      const x = (k % perRow) * cellW + 8, y = Math.floor(k / perRow) * cellH + 4;
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      drawIcon(ctx, icon, x + 10, y + 18, 20);
      drawIcon(ctx, icon, x + 40, y + 18, 32);
      text(ctx, name, x + 62, y + 12, { align: "left", color: inkColor() });
      text(ctx, `${id} · ${icon}`, x + 62, y + 27, { align: "left", color: dimColor(), font: "10px ui-monospace, Menlo, monospace" });
    });
  });

  let file = null;
  try {
    const r = await fetch(fixtureURL("lenses") || "../data/lenses.json");
    if (r.ok) file = await r.json();
  } catch { /* no lenses file: icons only */ }
  const lenses = Array.isArray(file?.lenses) ? file.lenses : [];
  if (!lenses.length) {
    sec.insertAdjacentHTML("beforeend", "<p>data/lenses.json has no lenses yet, so no lens strips.</p>");
    return;
  }
  const SW = 30, rowH = 50, W = 200 + 13 * (SW + 2) + 20;
  makeCanvas(tierBlock(sec, "Lens colours", file._fixture ? " FIXTURE (fake values)" : ""), W, lenses.length * rowH + 10, (ctx) => {
    lenses.forEach((lens, k) => {
      const y = k * rowH + 6;
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      drawIcon(ctx, lens.icon || "", 14, y + 16, 22);
      text(ctx, lens.name, 30, y + 10, { align: "left", color: inkColor() });
      text(ctx, `${lens.id} · ${lens.format} · ${lens.scale}`, 30, y + 26, { align: "left", color: dimColor(), font: "10px ui-monospace, Menlo, monospace" });
      const color = lensColorFn(lens);
      const [d0, d1] = lens.domain;
      let samples;
      if (lens.format === "category") {
        samples = (lens.categories || []).map((c, i) => [i, c.name]);
      } else {
        const at = (t) => (lens.scale === "log" ? Math.exp(Math.log(d0) + t * (Math.log(d1) - Math.log(d0))) : d0 + t * (d1 - d0));
        samples = [[lens.scale === "log" ? 0 : at(-0.3), "below"]];
        for (let i = 0; i <= 8; i++) samples.push([at(i / 8), i === 0 ? "d0" : i === 8 ? "d1" : ""]);
        samples.push([at(1.3), "above"]);
      }
      samples.push([null, "null"]);
      samples.forEach(([v, label], j) => {
        const x = 200 + j * (SW + 2);
        ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
        ctx.fillStyle = css(color(v).c);
        ctx.fillRect(x, y + 2, SW, 22);
        if (label) text(ctx, label.length > 6 ? label.slice(0, 5) + "…" : label, x + SW / 2, y + 34, { color: dimColor(), font: "9px -apple-system, system-ui, sans-serif" });
      });
    });
  });
}

// --- 6. banners ----------------------------------------------------------------------------------------------------

const SHRINK_SPECIMEN = -0.021; // gallery-only growth value for the "shrinking" banner (never written to data/)

async function renderBanners() {
  const sec = section("banners", "City banners",
    "<code>render/banners.js drawBanners()</code> with real cities: short and long names, with and without a growth figure, " +
    "the capital and a selected city; first as seen zoomed out (name plate), then zoomed in (with the yield strip). " +
    "Each cap takes the colour of the city's state on the map (STYLE_AU §5.1), from the real world.json. The shrinking " +
    "banner carries a <b>specimen</b> growth value set here in the gallery (no AU city of 100K+ shrank), never in data/.");
  let cities, nation, world;
  try {
    [cities, nation, world] = await Promise.all(["cities", "nation", "world"].map((n) => fetch(fixtureURL(n) || `../data/${n}.json`).then((r) => {
      if (!r.ok) throw new Error(`data/${n}.json: HTTP ${r.status}`);
      return r.json();
    })));
  } catch (err) {
    sec.insertAdjacentHTML("beforeend", `<p class="err">Could not load the data for the banners (${err.message}).</p>`);
    return;
  }
  const big = cities.filter((c) => c.population >= 1e5 && c.cell != null);
  if (big.length < 2) {
    // The AU cities arrive in M1 (data/cities.json is empty until then).
    sec.insertAdjacentHTML("beforeend", "<p>No cities with 100,000+ people in data/cities.json yet, so no banner specimens. (Dev: open this page with <code>?fixture=m1</code>, served from auciv/, for the fake M1 fixture.)</p>");
    return;
  }
  const byLen = [...big].sort((a, b) => a.name.length - b.name.length);
  const fast = big.find((c) => Number.isFinite(c.growth) && c.growth > 0.05) || big[3];
  const capital = cities.find((c) => c.capital);
  // The shrinking specimen borrows a city no other specimen shows, so the row has no duplicate plates.
  const shown = new Set([byLen[0], byLen[byLen.length - 1], fast, big[0], big[1], capital].map((c) => c?.id));
  const shrinkBase = big.find((c) => !shown.has(c.id)) || big[big.length - 1];
  const pick = [
    { c: byLen[0], note: "short name" },
    { c: byLen[byLen.length - 1], note: "long name" },
    { c: fast, note: "fast growth" },
    // Specimen only: a real city's record with a made-up negative growth, so the ▼ chevron and the red figure show.
    { c: { ...shrinkBase, id: `${shrinkBase.id}-specimen-shrink`, growth: SHRINK_SPECIMEN },
      note: `shrinking (specimen ${(SHRINK_SPECIMEN * 100).toFixed(1).replace("-", "−")}%)` },
    { c: { ...big[1], id: `${big[1].id}-nogrowth`, growth: null }, note: "no growth data" },
    { c: capital, note: "capital" },
    { c: big[0], note: "selected", selected: true },
  ].filter((p) => p.c);
  // The real state colours: world.js colours the states exactly as the app does, and a city's cap takes the colour of
  // the state that owns its cell.
  let real = null;
  try {
    real = prepareWorld(world, cities);
  } catch (err) {
    sec.insertAdjacentHTML("beforeend", `<p class="err">world.json could not be prepared, so the caps are grey (${err.message}).</p>`);
  }
  const ownerOf = (c) => (real && c.cell != null ? real.raw.owner[c.cell] : -1);
  for (const Rpx of [6, 16, 30]) {
    const colW = Rpx > 24 ? 300 : Rpx < 8 ? 200 : 250, rowH = Rpx > 24 ? 92 : 70;
    const perRow = Math.max(1, Math.floor((Math.min(window.innerWidth, 1800) - 60) / colW));
    const rows = Math.ceil(pick.length / perRow);
    const cssW = colW * Math.min(perRow, pick.length) + 10, cssH = rows * rowH + 10;
    makeCanvas(tierBlock(sec, Rpx > 24 ? "zoomed in (R 30px)" : Rpx < 8 ? "national view (R 6px, compact plates)" : "zoomed out (R 16px)"), cssW, cssH, (ctx) => {
      // A fake world/camera: city k sits at "cell" k, whose centre is where its banner should stand.
      const pos = pick.map((p, k) => [colW * ((k % perRow) + 0.5), Math.floor(k / perRow) * rowH + rowH - 18]);
      const list = pick.map((p, k) => ({ ...p.c, cell: k, population: Math.max(p.c.population, 1e5) }));
      const w = {
        grid: { R: Rpx, cx: (i) => pos[i][0], cy: (i) => pos[i][1] },
        raw: { owner: pick.map((p) => ownerOf(p.c)) },
        stateColor: real ? real.stateColor : [], dim: null,
      };
      const cam = { scale: 1, w: cssW, h: cssH, toScreen: (x, y) => [x, y] };
      const selected = list.find((c, k) => pick[k].selected) || null;
      const order = [...list].sort((a, b) => b.population - a.population);
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      drawBanners(ctx, cam, w, { cities: order, selectedCity: selected }, nation.yields, nation);
      pick.forEach((p, k) => {
        text(ctx, p.note, pos[k][0], pos[k][1] + 6, { color: dimColor(), font: "10.5px -apple-system, system-ui, sans-serif" });
      });
    });
  }
}

// --- 7. map layers (tile improvements, military, wonders, trade) ----------------------------------------------------

// Synthetic map-layer data on the landscape scene, drawn through the real layer factories (ext/layers/layers.js), so the
// gallery shows exactly what the app draws: roads, rail (shifted beside a road where they share links), ports,
// airports, forts by component, a restricted range, a park with protected land, the three wonder kinds and trade arcs.
function sceneLayerData(w) {
  const { grid } = w;
  const cols = grid.cols;
  const at = (r, c) => r * cols + c;
  const walk = (start, dirs) => {
    const cells = [start];
    for (const d of dirs) cells.push(grid.neighbour(cells[cells.length - 1], d));
    return cells.filter((c) => c >= 0);
  };
  const links = (cells, cls, name) => cells.slice(1).map((b, k) => {
    const a = cells[k];
    return a < b ? [a, b, cls, name] : [b, a, cls, name];
  });
  const roads = [
    ...links(walk(at(11, 5), Array(18).fill(0)), 0, "R1"),
    ...links(walk(at(11, 8), [5, 5, 4, 5, 5, 4, 5]), 0, "R2"),
    ...links(walk(at(14, 6), [0, 0, 5, 0, 0, 0, 1, 0, 0, 0, 0, 5, 0, 0]), 1, "R9"),
  ];
  const rail = [
    ...links(walk(at(9, 5), [0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 5, 5, 0, 0]), 0),
    ...links(walk(at(11, 12), [0, 0, 0, 0]), 0),
    ...links(walk(at(8, 14), [1, 1, 0, 1, 1]), 1),
  ];
  const site = (cell, o) => ({ cell, x: grid.cx(cell), y: grid.cy(cell), state: "AL", county: null, cbsa: null, ...o });
  const infrastructure = {
    roads, rail,
    ports: [
      site(at(11, 5), { id: "p1", name: "Bay City Port", type: "coastal", rank: 1, tons: 1.6e8, year: 2023 }),
      site(at(8, 10), { id: "p2", name: "Lake Port", type: "great_lakes", rank: 30, tons: 9e6, year: 2023 }),
      site(at(6, 14), { id: "p3", name: "River Landing", type: "inland", rank: 12, tons: 3e7, year: 2023 }),
    ],
    airports: [
      site(at(12, 9), { id: "AAA", name: "Bay City Airport", hub: "L", enplanements: 3e7, year: 2025 }),
      site(at(8, 15), { id: "BBB", name: "Midtown Regional", hub: "M", enplanements: 5e6, year: 2025 }),
      site(at(4, 10), { id: "CCC", name: "Pinefield", hub: "N", enplanements: 4e4, year: 2025 }),
      site(at(13, 22), { id: "DDD", name: "Cargo Field", hub: null, enplanements: null, cargo_lbs: 1e9, year: 2025 }),
    ],
  };
  const inst = (cell, id, component, tier, o = {}) => site(cell, { id, name: id, component, tier, status: "act", joint: false, area_km2: 100, cells: null, ...o });
  const military = {
    components: [],
    installations: [
      inst(at(13, 12), "Base Alpha", "army", "major"),
      inst(at(10, 5), "Naval Base Bay", "navy", "major", { joint: true }),
      inst(at(6, 18), "Air Base Beta", "air_force", "major"),
      inst(at(14, 9), "Camp Gamma", "marines", "base"),
      inst(at(9, 20), "Reserve Depot", "army_guard", "site"),
      inst(at(13, 16), "Air Reserve Station", "air_guard", "base"),
      inst(at(3, 15), "Reserve Center", "army_reserve", "site"),
    ],
    ranges: [{ id: "r1", name: "Proving Ground", component: "army", area_km2: 4000, state: "BE",
      cells: [at(4, 20), at(4, 21), at(5, 20), at(5, 21), at(5, 22), at(6, 21), at(6, 22)] }],
  };
  const wonders = {
    rules: [], wonders: [
      site(at(3, 23), { id: "nps-X", name: "Snowcap National Park", short: "Snowcap", kind: "natural", rule: "national_park", rank: 1,
        metrics: {}, cells: [at(2, 23), at(3, 22), at(3, 23), at(4, 23), at(3, 24)] }),
      site(at(12, 19), { id: "univ-1", name: "Central University", short: "Central U.", kind: "university", rule: "research_university", rank: 4, metrics: {} }),
      site(at(9, 12), { id: "nhl-1", name: "Old Memorial", short: "Old Memorial", kind: "landmark", rule: "landmark", rank: 2, metrics: {}, curated: true }),
    ],
  };
  const trade = {
    zones: [], routes: [
      { a: "1", b: "2", rank: 1, value_musd: 60000, top_mode: "truck", path: [at(11, 8), at(12, 19)] },
      { a: "3", b: "2", rank: 2, value_musd: 30000, top_mode: "pipeline", path: [at(4, 9), at(12, 19)] },
      { a: "4", b: "1", rank: 3, value_musd: 18000, top_mode: "water", path: [at(8, 14), at(13, 6)] },
      { a: "5", b: "6", rank: 4, value_musd: 20000, top_mode: "rail", path: [at(3, 12), at(14, 22)] },
    ],
  };
  return { infrastructure, military, wonders, trade };
}

function renderLayers() {
  const sec = section("layers", "Map layers <span class=\"ref\">US reference · AU layers in M3/M4</span>",
    "<b>US reference set.</b> usaciv's static map layers (<code>ext/layers/layers.js</code> over " +
    "<code>render/art/improvements.js</code> and <code>render/art/sites.js</code>) on the synthetic landscape with made-up " +
    "data; the AU road, rail, port, airport, defence and wonder layers arrive in M3/M4. Shown: two top-class roads (paved), " +
    "a major road (dirt track, from R 18px), rail (main and secondary; beside the road where they share links), ports, " +
    "airports, defence sites by US service branch, a restricted range (red hatching), a park with protected land, the three " +
    "wonder kinds with plaques (from R 30px) and four trade arcs (truck, pipeline, water, rail). Roads, rail and hubs start at R 10px.");
  const w = sceneWorld();
  const model = createModel(w);
  for (const [name, data] of Object.entries(sceneLayerData(w))) model.setData(name, data);
  const on = { roads: true, rail: true, hubs: true, military: true, wonders: true, trade: true };
  const layers = makeLayers(model, on);
  const W = w.raw.width, H = w.raw.height;
  for (const Rpx of TIERS) {
    const s = Rpx / R;
    const crop = Rpx >= 44 ? { x0: W * 0.12, y0: H * 0.3, x1: W * 0.62, y1: H * 0.98 } : { x0: 0, y0: 0, x1: W, y1: H };
    const cssW = Math.ceil((crop.x1 - crop.x0) * s), cssH = Math.ceil((crop.y1 - crop.y0) * s);
    makeCanvas(tierBlock(sec, tierName(Rpx), Rpx >= 44 ? "centre crop" : ""), cssW, cssH, (ctx) => {
      const T = {};
      drawStatic(ctx, { ...crop, s, dpr: DPR, cssW, cssH }, w, { lens: null, showResources: false, edgeFog: false, labels: true, layers, timings: T });
      const ms = Object.entries(T).filter(([k]) => k.startsWith("layer:")).map(([k, v]) => `${k.slice(6)} ${v.toFixed(1)}`).join(" · ");
      ctx.canvas.title = `layer ms (first paint, includes sprite painting): ${ms}`;
    });
  }
}

function renderSites() {
  const sec = section("sites", "Sites <span class=\"ref\">US reference · AU layers in M3/M4</span>",
    "<b>US reference set.</b> These are usaciv's site layers, built on US data classes; Australia gets its own defence, " +
    "wonder, port and airport layers in M3/M4, and they are not drawn on the AU map until then. Every site glyph at the four " +
    "zoom tiers, at the size the map uses (<code>ext/layers/model.js SITE_RULES</code>): defence sites by the US service " +
    "branch and tier (<code>render/art/sites.js drawFort</code>; a gold ring = joint base, greyed = caretaker status), wonders " +
    "by kind and motif (each wonder's motif is set by its id; gold star = top three of its rule), ports by tonnage tier, " +
    "airports by the US hub class, trade-route markers, and plaques.");
  const grass = "rgb(150,170,92)";
  const groups = [
    { name: "Defence sites by US service branch (US reference; AU layer in M3)", items: [
      ...["army", "navy", "air", "marines"].flatMap((k) => ["major", "base"].map((t) => ({ label: `${k} ${t}`, kind: "fort", f: k, tier: t }))),
      { label: "navy inland", kind: "fort", f: "navy", tier: "base", coastal: false },
      { label: "naval air station", kind: "fort", f: "navy", tier: "major", airfield: true },
      { label: "guard site", kind: "fort", f: "guard", tier: "site" }, { label: "air guard", kind: "fort", f: "air_guard", tier: "base" },
      { label: "reserve site", kind: "fort", f: "reserve", tier: "site" }, { label: "joint", kind: "fort", f: "army", tier: "major", joint: true },
      { label: "caretaker", kind: "fort", f: "air", tier: "base", muted: true },
    ] },
    { name: "Wonders (US reference; AU layer in M3)", items: [
      // every motif once, under the kind that uses it on the map (ext/layers/model.js WONDER_MOTIF_BY_ID)
      ...Object.entries(WONDER_MOTIFS).filter(([k]) => k !== "cultural" && k !== "mixed").flatMap(([k, motifs]) =>
        motifs.filter((mo) => k === "university" || !AU_MOTIFS.includes(mo)).filter((mo) => k !== "natural" || !["obelisk"].includes(mo)).filter((mo) => k !== "landmark" || !["dam", "obelisk"].includes(mo))
          .map((mo, j) => ({ label: MOTIF_LABELS[mo] || mo, kind: "wonder", w: k, motif: mo, rank: j === 0 ? 1 : 9 }))),
    ] },
    { name: "Ports, airports by US hub class, trade markers (US reference; AU layer in M4)", items: [
      ...[0, 1, 2].map((t) => ({ label: `port tier ${t}`, kind: "port", tier: t, type: "coastal" })),
      { label: "Great Lakes", kind: "port", tier: 1, type: "great_lakes" }, { label: "river port", kind: "port", tier: 2, type: "inland" },
      ...["L", "M", "S", "N", "cargo"].map((h, t) => ({ label: `airport ${h}`, kind: "airport", tier: t })),
      ...["cart", "boat", "rail", "plane", "barrel"].map((mk) => ({ label: `marker ${mk}`, kind: "marker", mk })),
    ] },
  ];
  for (const Rpx of TIERS) {
    const block = tierBlock(sec, tierName(Rpx));
    for (const grp of groups) {
      block.insertAdjacentHTML("beforeend", `<div class="cap">${grp.name}</div>`);
      const colW = Math.max(Math.sqrt(3) * Rpx + 26, 84), rowH = Math.max(2.2 * Rpx + 30, 62);
      const perRow = Math.max(1, Math.floor((Math.min(window.innerWidth, 1800) - 60) / colW));
      const rows = Math.ceil(grp.items.length / perRow);
      makeCanvas(block, colW * Math.min(perRow, grp.items.length) + 10, rows * rowH + 8, (ctx) => {
        const s = Rpx / R;
        grp.items.forEach((it, k) => {
          const px = colW * ((k % perRow) + 0.5), py = Math.floor(k / perRow) * rowH + rowH / 2 + 2;
          worldAt(ctx, px, py, 0, 0, s);
          ctx.beginPath();
          for (let j = 0; j < 6; j++) {
            const a = ((60 * j - 30) * Math.PI) / 180;
            j ? ctx.lineTo(R * Math.cos(a), R * Math.sin(a)) : ctx.moveTo(R * Math.cos(a), R * Math.sin(a));
          }
          ctx.closePath();
          ctx.fillStyle = grass;
          ctx.fill();
          ctx.strokeStyle = "rgba(0,0,0,.2)";
          ctx.lineWidth = 1 / s;
          ctx.stroke();
          let px2 = 0;
          if (it.kind === "fort") {
            px2 = SITE_RULES.fort.size(it.tier, Rpx);
            drawFort(ctx, it.f, 0, 0, px2 / s, { tier: it.tier, joint: it.joint, muted: it.muted, coastal: it.coastal !== false, airfield: !!it.airfield });
          } else if (it.kind === "wonder") {
            px2 = SITE_RULES.wonder.size(it.rank, Rpx);
            drawWonder(ctx, it.w, 0, 0, px2 / s, { motif: it.motif, rank: it.rank });
          } else if (it.kind === "port") {
            px2 = SITE_RULES.port.size(it.tier, Rpx);
            drawPort(ctx, 0, 0, px2 / s, { tier: it.tier, type: it.type });
          } else if (it.kind === "airport") {
            px2 = SITE_RULES.airport.size(it.tier, Rpx);
            drawAirport(ctx, 0, 0, px2 / s, { tier: it.tier });
          } else {
            ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
            drawTradeMarker(ctx, it.mk, px, py, 16, MODE_STYLE[{ cart: "truck", boat: "water", rail: "rail", plane: "air", barrel: "pipeline" }[it.mk]].color);
          }
          text(ctx, it.label, px, py + rowH / 2 - 7, { color: dimColor(), font: "10px -apple-system, system-ui, sans-serif" });
        });
      });
    }
  }
  // plaques
  makeCanvas(tierBlock(sec, "Plaques", "drawPlaque at scale 1 and 1.2, made-up names"), 640, 60, (ctx) => {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    drawPlaque(ctx, "Snowcap Range National Park", 110, 8, { kind: "natural" });
    drawPlaque(ctx, "Central University", 290, 8, { kind: "university", scale: 1.2 });
    drawPlaque(ctx, "Old Memorial", 450, 8, { kind: "landmark" });
    drawPlaque(ctx, "Base Alpha", 580, 8, { kind: "fort" });
  });
}

// --- 3d. AU M3: resources, wonders, districts --------------------------------------------------------------------

// The 19 AU resource types (DATA_CONTRACTS "AU M3" resources.json), by group, with their icon ids.
const AU_RESOURCE_GROUPS = [
  ["Power stations", [["coal_plant", "Coal"], ["gas_plant", "Gas"], ["hydro", "Hydro"], ["wind", "Wind (per hex)"], ["solar", "Solar (per hex)"]]],
  ["Storage", [["pumped_storage", "Pumped hydro"], ["battery", "Battery (per hex)"]]],
  ["Gas and LNG", [["lng", "LNG plant"], ["offshore_gas", "Offshore gas"]]],
  ["Bulk minerals", [["iron", "Iron ore"], ["coal_mine", "Coal mine"], ["bauxite", "Bauxite, alumina"]]],
  ["Base and precious metals", [["gold", "Gold"], ["copper", "Copper"], ["nickel", "Nickel"], ["lead_zinc", "Zinc-lead"]]],
  ["Critical and energy minerals", [["lithium", "Lithium"], ["rare_earths", "Rare earths"], ["uranium", "Uranium"]]],
];
const AU_NEW_ICONS = new Set(["r-lng", "r-offshore_gas", "r-bauxite", "r-nickel", "r-lithium", "r-iron", "r-rare_earths", "r-uranium"]); // new or redrawn in M3

function renderResourcesAU() {
  const sec = section("resources-au", "Resources AU <span class=\"ref au\">M3</span>",
    "The AU resource medallions (<code>icons.js</code>, drawn by <code>render/map.js</code>) in the six legend groups, at the " +
    "overview size (12 px), zoomed-in sizes (16 and 24 px, with 1, 3 and 5 value pips = the item's <code>score</code>) and " +
    "32 px. On the map the face takes the type's <code>color</code> from resources.json; here each glyph's own medallion " +
    "colour (STYLE_AU 5.2). <b>New</b> marks the M3 glyphs. Last row: an offshore site on a water hex (offshore items sit " +
    "on water cells and count in their <code>state</code> in the overview).");
  for (const [gname, types] of AU_RESOURCE_GROUPS) {
    const block = tierBlock(sec, gname);
    const cellW = 190, cellH = 58;
    const perRow = Math.max(1, Math.floor((Math.min(window.innerWidth, 1800) - 60) / cellW));
    makeCanvas(block, cellW * Math.min(perRow, types.length) + 10, Math.ceil(types.length / perRow) * cellH + 6, (ctx) => {
      types.forEach(([id, label], k) => {
        const x = (k % perRow) * cellW + 10, y = Math.floor(k / perRow) * cellH + 4;
        ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
        const icon = `r-${id}`;
        drawIcon(ctx, icon, x + 8, y + 18, 12);
        drawIcon(ctx, icon, x + 32, y + 18, 16, { pips: 1 });
        drawIcon(ctx, icon, x + 60, y + 18, 24, { pips: 3 });
        drawIcon(ctx, icon, x + 96, y + 18, 32, { pips: 5 });
        text(ctx, `${label}${AU_NEW_ICONS.has(icon) ? " · new" : ""}`, x, y + 44, { align: "left", color: AU_NEW_ICONS.has(icon) ? inkColor() : dimColor(), font: "10.5px -apple-system, system-ui, sans-serif" });
      });
    });
  }
  // offshore specimen: a water hex at three tiers with the offshore-gas and LNG medallions
  makeCanvas(tierBlock(sec, "Offshore site on a water hex", "R 8 / 14 / 28 px"), 330, 90, (ctx) => {
    let px = 30;
    for (const Rpx of [8, 14, 28]) {
      const s = Rpx / R;
      worldAt(ctx, px, 44, 0, 0, s);
      ctx.beginPath();
      for (let j = 0; j < 6; j++) {
        const a = ((60 * j - 30) * Math.PI) / 180;
        j ? ctx.lineTo(R * Math.cos(a), R * Math.sin(a)) : ctx.moveTo(R * Math.cos(a), R * Math.sin(a));
      }
      ctx.closePath();
      ctx.fillStyle = "#2d6d97";
      ctx.fill();
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      const size = Rpx < 11 ? 12 : Math.max(16, Math.min(24, 16 + (Rpx - 11) * 0.2));
      drawIcon(ctx, "r-offshore_gas", px, 44, size, { pips: Rpx < 11 ? 0 : 1 });
      text(ctx, `R ${Rpx}`, px, 82, { color: dimColor(), font: "10px -apple-system, system-ui, sans-serif" });
      px += Math.sqrt(3) * Rpx + 60;
    }
  });
}

// The AU World Heritage motifs (wonders.json `motif`), with the kind that uses them in the frozen list.
const AU_WONDER_SPECIMENS = [
  ["reef", "natural"], ["bay", "natural"], ["rainforest", "natural"], ["ranges", "natural"], ["sand_island", "natural"],
  ["fossil", "natural"], ["island", "natural"], ["hall", "cultural"], ["concert_hall", "cultural"], ["gaol", "cultural"],
  ["country", "cultural"], ["country", "mixed"],
];

function renderWondersAU() {
  const sec = section("wonders-au", "Wonders AU <span class=\"ref au\">M3</span>",
    "The World Heritage motifs (<code>render/art/sites.js</code>), each on the plinth of the kind that uses it (rim colour: " +
    "natural green, cultural terracotta, mixed teal), at the four zoom tiers and the size the map uses " +
    "(<code>SITE_RULES.wonder</code>). All are generic: a kind of landscape or building, never a likeness of a named place. " +
    "<b>country</b> is the plain, non-depictive emblem every First Nations property gets (a plain tablet with a neutral " +
    "horizon band; no place, landform, rock art or art style is shown). The concert hall is a generic vaulted hall, not " +
    "any real building's silhouette. Off-map properties (<code>on_map: false</code>) are not drawn. Gold star = rank 1–3.");
  const grass = "rgb(170,150,96)";
  const items = AU_WONDER_SPECIMENS.map(([mo, k], j) => ({ label: `${mo === "country" ? "Plain emblem" : MOTIF_LABELS[mo] || mo} · ${k}`, motif: mo, w: k, rank: j === 0 ? 1 : 9 }));
  for (const Rpx of TIERS) {
    const block = tierBlock(sec, tierName(Rpx));
    const colW = Math.max(Math.sqrt(3) * Rpx + 26, 110), rowH = Math.max(2.2 * Rpx + 30, 62);
    const perRow = Math.max(1, Math.floor((Math.min(window.innerWidth, 1800) - 60) / colW));
    const rows = Math.ceil(items.length / perRow);
    makeCanvas(block, colW * Math.min(perRow, items.length) + 10, rows * rowH + 8, (ctx) => {
      const s = Rpx / R;
      items.forEach((it, k) => {
        const px = colW * ((k % perRow) + 0.5), py = Math.floor(k / perRow) * rowH + rowH / 2 + 2;
        worldAt(ctx, px, py, 0, 0, s);
        ctx.beginPath();
        for (let j = 0; j < 6; j++) {
          const a = ((60 * j - 30) * Math.PI) / 180;
          j ? ctx.lineTo(R * Math.cos(a), R * Math.sin(a)) : ctx.moveTo(R * Math.cos(a), R * Math.sin(a));
        }
        ctx.closePath();
        ctx.fillStyle = grass;
        ctx.fill();
        const size = SITE_RULES.wonder.size(it.rank, Rpx);
        drawWonder(ctx, it.w, 0, 0, size / s, { motif: it.motif, rank: it.rank });
        text(ctx, it.label, px, py + rowH / 2 - 7, { color: dimColor(), font: "10px -apple-system, system-ui, sans-serif" });
      });
    });
  }
  makeCanvas(tierBlock(sec, "Plaques by kind", "made-up names"), 620, 40, (ctx) => {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    drawPlaque(ctx, "Coral Coast Reef", 100, 8, { kind: "natural" });
    drawPlaque(ctx, "Old Stone Gaol", 300, 8, { kind: "cultural", scale: 1.1 });
    drawPlaque(ctx, "Example Country", 500, 8, { kind: "mixed" });
  });
  sec.insertAdjacentHTML("beforeend", `<p class="cap">Kinds: ${["natural", "cultural", "mixed"].map((k) =>
    `<span class="swatch" style="background:${WONDER_KINDS[k].ring}"></span>${WONDER_KINDS[k].name}`).join(" · ")}</p>`);
}

// --- 3e. AU M4: defence bases, ports and airports, freight routes ------------------------------------------------------

function hexAt(ctx, fill) {
  ctx.beginPath();
  for (let j = 0; j < 6; j++) {
    const a = ((60 * j - 30) * Math.PI) / 180;
    j ? ctx.lineTo(R * Math.cos(a), R * Math.sin(a)) : ctx.moveTo(R * Math.cos(a), R * Math.sin(a));
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function renderSitesAU() {
  const sec = section("sites-au", "Commerce and defence AU <span class=\"ref au\">M4</span>",
    "The AU M4 site glyphs at the four zoom tiers and the size the map uses (<code>SITE_RULES</code>). " +
    "<b>Defence bases</b> (<code>render/art/sites.js drawBaseAU</code>): one generic glyph per base, by branch only, as " +
    "military.json allows: a fenced compound with a low office and a bare flagpole, and one plain civil cue (Army: barrack " +
    "blocks round a parade square; Navy: a wharf with bollards; Air Force: a runway strip, hangar and windsock, in slate #8a9bb0 as in the Military charts; Joint: a " +
    "gold-ringed pad with a three-band service key). No weapons, ships, aircraft, flags, roundels, badges or other insignia, " +
    "and no size or tier variants. <b>Ports</b> by throughput tier in metric tonnes (<code>portTier</code>: 100 Mt+, 25–100 Mt, " +
    "under 25 Mt); with <code>tons</code> null (no open tonnage by port) every AU port is drawn at the fixed \"major port\" " +
    "tier (the middle one). <b>Airports</b> by the AU passenger class L/M/S/N (thresholds and labels from infrastructure.json " +
    "<code>hubs</code>). The <b>≈ chip</b> " +
    "(from R 22 px) marks a site at a gazetteer point (<code>estimates: [\"point\"]</code>).");
  const ground = "rgb(170,150,96)";
  const groups = [
    { name: "Defence bases by branch (military.json component)", items: [
      ["army", "army"], ["navy", "navy"], ["air_force", "air"], ["joint", "joint"],
    ].map(([c, k]) => ({ label: AU_BASE_KINDS[k].name, kind: "base", f: k, comp: c })) },
    { name: "Base clusters (3+ bases in one hex, mid and near tiers) and the inland Navy variant", items: [
      { label: "cluster, mixed ×8", kind: "cluster", f: "joint", n: 8, approx: true },
      { label: "cluster, all Army ×3", kind: "cluster", f: "army", n: 3, approx: true },
      { label: "cluster, all Navy ×3", kind: "cluster", f: "navy", n: 3 },
      { label: "Navy base, inland hex", kind: "base", f: "navy", inland: true },
    ] },
    { name: "Ports (metric tonnes) and airports (AU passenger class)", items: [
      ...["100 Mt+", "25–100 Mt, major", "under 25 Mt"].map((l, t) => ({ label: `port ${l}`, kind: "port", tier: t })),
      ...["L", "M", "S", "N"].map((h, t) => ({ label: `airport ${h}`, kind: "airport", tier: t })),
      { label: "port ≈ point", kind: "port", tier: 1, approx: true },
      { label: "base ≈ point", kind: "base", f: "army", approx: true },
    ] },
  ];
  for (const Rpx of TIERS) {
    const block = tierBlock(sec, tierName(Rpx));
    for (const grp of groups) {
      block.insertAdjacentHTML("beforeend", `<div class="cap">${grp.name}</div>`);
      // wide enough for the longest label ("port 25–100 Mt, major" at 10 px) so neighbouring labels never touch
      const colW = Math.max(Math.sqrt(3) * Rpx + 26, 136), rowH = Math.max(2.2 * Rpx + 30, 62);
      const perRow = Math.max(1, Math.floor((Math.min(window.innerWidth, 1800) - 60) / colW));
      const rows = Math.ceil(grp.items.length / perRow);
      makeCanvas(block, colW * Math.min(perRow, grp.items.length) + 10, rows * rowH + 8, (ctx) => {
        const s = Rpx / R;
        grp.items.forEach((it, k) => {
          const px = colW * ((k % perRow) + 0.5), py = Math.floor(k / perRow) * rowH + rowH / 2 + 2;
          worldAt(ctx, px, py, 0, 0, s);
          hexAt(ctx, ground);
          let size = 0;
          if (it.kind === "cluster") {
            size = SITE_RULES.fort.size("major", Rpx);
            drawBaseCluster(ctx, it.f, 0, 0, size / s);
            ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
            drawCountBadge(ctx, px + size * 0.36, py - size * 0.34, `×${it.n}`);
          } else if (it.kind === "base") {
            size = SITE_RULES.fort.size("major", Rpx);
            drawBaseAU(ctx, it.f, 0, 0, size / s, { inland: !!it.inland });
          } else if (it.kind === "port") {
            size = SITE_RULES.port.size(it.tier, Rpx);
            drawPort(ctx, 0, 0, size / s, { tier: it.tier, type: "coastal" });
          } else {
            size = SITE_RULES.airport.size(it.tier, Rpx);
            drawAirport(ctx, 0, 0, size / s, { tier: it.tier });
          }
          if (it.approx && Rpx >= 22) {
            ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
            drawApproxChip(ctx, px + size * 0.36, py + size * 0.3, Math.max(10, Math.min(15, size * 0.3)));
          }
          text(ctx, it.label, px, py + rowH / 2 - 7, { color: dimColor(), font: "10px -apple-system, system-ui, sans-serif" });
        });
      });
    }
  }
  makeCanvas(tierBlock(sec, "Brand mark", "render/art/brand.js: the plain gold hex medallion (top bar, share image, trailer cards) at 16, 24, 48 and 96 px"), 260, 110, (ctx) => {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    drawBrandMark(ctx, 20, 55, 8);
    drawBrandMark(ctx, 50, 55, 12);
    drawBrandMark(ctx, 100, 55, 24);
    drawBrandMark(ctx, 190, 55, 48);
  });
  makeCanvas(tierBlock(sec, "Map switch icon", "m-base (Defence bases), next to the US m-army"), 200, 44, (ctx) => {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    drawIcon(ctx, "m-base", 24, 22, 24);
    drawIcon(ctx, "m-base", 64, 22, 32);
    drawIcon(ctx, "m-army", 120, 22, 24);
  });
}

// Synthetic AU layer data on the AU landscape (sceneWorldAU): a road, a rail and a sea route along their cell chains,
// an air route as an arc between its two anchors, ports and airports (two at ≈ points) and the four base kinds.
function sceneLayerDataAU(w) {
  const { grid } = w;
  const at = (c, r) => r * grid.cols + c;
  const walk = (start, dirs) => {
    const cells = [start];
    for (const d of dirs) cells.push(grid.neighbour(cells[cells.length - 1], d));
    return cells.filter((c) => c >= 0);
  };
  const site = (cell, o) => ({ cell, x: grid.cx(cell), y: grid.cy(cell), state: "SA", county: null, cbsa: null, year: 2025, period: "2024-25", point_basis: "official", estimates: [], ...o });
  const approx = { point_basis: "gazetteer", estimates: ["point"] };
  const infrastructure = {
    roads: [], rail: [],
    hubs: { L: "Major airport", M: "Large airport", S: "Medium airport", N: "Regional airport" },
    ports: [
      site(at(6, 3), { id: "port-north", name: "North Harbour", type: "coastal", rank: 1, throughput: 1.2e8, unit: "t", tons: 1.2e8, ...approx }),
      site(at(6, 12), { id: "port-south", name: "South Harbour", type: "coastal", rank: 2, throughput: 9e6, unit: "t", tons: 9e6 }),
    ],
    airports: [
      site(at(9, 11), { id: "AAA", name: "Port City Airport", hub: "L", passengers: 1.2e7 }),
      site(at(14, 6), { id: "BBB", name: "Siding Airport", hub: "S", passengers: 6e5, ...approx }),
    ],
  };
  const base = (cell, id, component, o = {}) => site(cell, { id, name: id, component, joint: component === "joint", status: "act", tier: "major", ...o });
  const military = {
    components: [{ id: "army", name: "Army" }, { id: "navy", name: "Navy" }, { id: "air_force", name: "Air Force" }, { id: "joint", name: "Joint" }],
    installations: [
      base(at(12, 9), "Example Barracks", "army", approx), base(at(6, 7), "Example Naval Base", "navy"),
      base(at(17, 12), "Example Air Base", "air_force"), base(at(20, 6), "Example Joint Base", "joint", approx),
    ],
  };
  const road = walk(at(8, 10), Array(13).fill(0));
  const rail = walk(at(8, 10), [5, 5, 0, 5, 0, 0, 0, 5, 0, 0, 0, 0, 0]);
  const sea = [at(6, 3), ...walk(at(5, 3), [3, 2, 1, 2, 1, 2, 1, 2, 1, 2]), at(5, 12), at(6, 12)];
  const trade = {
    unit: "kt", units: { volume: "thousand tonnes a year" }, directed: false,
    modes: [{ id: "road", name: "Road" }, { id: "rail", name: "Rail" }, { id: "sea", name: "Coastal shipping" }, { id: "air", name: "Air" }],
    zones: [],
    routes: [
      { a: "A", b: "B", rank: 1, volume: 30000, modes: { road: 1 }, top_mode: "road", path: road },
      { a: "A", b: "C", rank: 2, volume: 12000, modes: { rail: 1 }, top_mode: "rail", path: rail },
      { a: "D", b: "E", rank: 3, volume: 5000, modes: { sea: 1 }, top_mode: "sea", path: sea },
      { a: "A", b: "F", rank: 4, volume: 300, modes: { air: 1 }, top_mode: "air", path: [at(8, 10), at(23, 3)] },
    ],
  };
  return { infrastructure, military, trade };
}

function renderRoutesAU() {
  const sec = section("routes-au", "Freight routes AU <span class=\"ref au\">M4</span>",
    "trade.json routes as the map draws them (<code>render/art/improvements.js prepareRoutes</code>, " +
    "<code>drawTradeRoutes</code>), through the real layer factories on the AU landscape with made-up data. Road, rail " +
    "and sea routes follow their <code>path</code> cell chain (smoothed); an air route is an arc between its two anchor " +
    "cells. The AU mode ids take the existing styles (road → truck, sea → water); line width follows <code>volume</code> " +
    "(square root, largest = widest). Ports, airports and the four base kinds stand on the same map; ≈ chips from R 22 px. " +
    "The lines are a drawing aid, not the freight's actual route.");
  // legend: each AU mode with its style, marker and the width range
  makeCanvas(tierBlock(sec, "Route styles by AU mode", "line at R 14 px, widest and narrowest weight"), 380, 4 * 34 + 8, (ctx) => {
    ["road", "rail", "sea", "air"].forEach((id, k) => {
      const st = modeStyle(id);
      const y = 20 + k * 34;
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      for (const [x0, wgt] of [[96, 1], [226, 0.2]]) {
        const wpx = routeWidth({ top: true, weight: wgt }, 14);
        ctx.lineCap = "round";
        ctx.strokeStyle = "rgba(250,241,214,.9)";
        ctx.lineWidth = wpx * 1.5 + 2;
        ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x0 + 110, y); ctx.stroke();
        ctx.strokeStyle = st.color;
        ctx.lineWidth = wpx;
        if (st.dash) { ctx.lineCap = "butt"; ctx.setLineDash(st.dash.map((d) => d * wpx)); }
        ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x0 + 110, y); ctx.stroke();
        ctx.setLineDash([]);
      }
      drawTradeMarker(ctx, st.marker, 360, y, 18, st.color);
      text(ctx, `${id} → ${MODE_ALIAS[id] || id}`, 8, y, { align: "left", color: inkColor(), font: "11px -apple-system, system-ui, sans-serif" });
    });
  });
  const w = sceneWorldAU();
  const model = createModel(w);
  for (const [name, data] of Object.entries(sceneLayerDataAU(w))) model.setData(name, data);
  const on = { roads: true, rail: true, hubs: true, military: true, wonders: false, trade: true };
  const layers = makeLayers(model, on);
  const W = w.raw.width, H = w.raw.height;
  for (const Rpx of TIERS) {
    const s = Rpx / R;
    const crop = Rpx >= 44 ? { x0: W * 0.12, y0: H * 0.1, x1: W * 0.6, y1: H * 0.9 } : { x0: 0, y0: 0, x1: W, y1: H };
    const cssW = Math.ceil((crop.x1 - crop.x0) * s), cssH = Math.ceil((crop.y1 - crop.y0) * s);
    makeCanvas(tierBlock(sec, tierName(Rpx), Rpx >= 44 ? "centre crop" : ""), cssW, cssH, (ctx) => {
      drawStatic(ctx, { ...crop, s, dpr: DPR, cssW, cssH }, w, { lens: null, showResources: false, edgeFog: false, labels: true, layers });
    });
  }
}

// The 11 AU districts (DATA_CONTRACTS "AU M3" catalog: id, name = map label, icon "d-" + id); colours as in the fixture.
const AU_DISTRICTS = [
  ["knowledge", "Knowledge precinct", "#4a7bd0"], ["business", "Business district", "#d9a62e"], ["industrial", "Industrial estate", "#a0603a"],
  ["mine", "Mine works", "#7a5c3a"], ["farm", "Farmlands", "#7fbf3f"], ["port", "Port", "#2f7fb8"], ["arts", "Arts precinct", "#b05fc7"],
  ["leisure", "Leisure precinct", "#e07a5f"], ["airport", "Airport", "#8fb8ec"], ["government", "Government precinct", "#c9a45c"],
  ["utilities", "Utilities works", "#3fa7d6"],
];

function renderDistrictsAU() {
  const sec = section("districts-au", "Districts AU <span class=\"ref au\">M3</span>",
    "The City View district plaques (<code>ext/cityView/mapLayer.js paintDistrictPlaque</code>) for the 11 AU districts, as " +
    "they stand on a footprint hex: icon only (R 9–35 px) and labelled from R 36 px with the catalog name and the " +
    "district's location quotient (made-up ×2.0 here). A district stands on its districts.json <code>cell</code> when it " +
    "has one, else on the nearest free footprint hex.");
  const cellW = 170, cellH = 84;
  const perRow = Math.max(1, Math.floor((Math.min(window.innerWidth, 1800) - 60) / cellW));
  makeCanvas(sec, cellW * Math.min(perRow, AU_DISTRICTS.length) + 10, Math.ceil(AU_DISTRICTS.length / perRow) * cellH + 8, (ctx) => {
    AU_DISTRICTS.forEach(([id, name, color], k) => {
      const x = (k % perRow) * cellW + 10, y = Math.floor(k / perRow) * cellH + 6;
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      const d = { id, short: name, lq: 2.0, color, icon: `d-${id}` };
      paintDistrictPlaque(ctx, d, x + 14, y + 22, 11, false);
      paintDistrictPlaque(ctx, d, x + 95, y + 26, 20, true);
      text(ctx, id, x, y + 74, { align: "left", color: dimColor(), font: "10.5px ui-monospace, Menlo, monospace" });
    });
  });
}

async function renderCitizens() {
  const sec = section("citizens", "Citizens",
    "First the <b>AU set</b>: the City View's Citizens figures for the Census 2021 categories of citizens.json " +
    "(<code>ext/cityView/figures.js figureCanvas()</code>), each with its AU label and swatch, by row. Then the " +
    "<b>US reference set</b> from usaciv (<code>render/art/people.js</code>), which the AU map does not show.");
  await renderCitizensAU(sec);
  const us = tierBlock(sec, "US reference set <span class=\"ref\">usaciv · not shown in AU</span>",
    "render/art/people.js: every US citizen kind, by row, drawn by drawCitizen() at 16, 24, 40 and 64 px (one neutral skin " +
    "tone for every figure), then five variants (hair colour and a slight clothing shade only), greyed (dim) and on a disk; " +
    "the last line is the HTML version (citizenSVG()) at 28 px. Labels are the US Census (ACS) categories.");
  us.querySelector("h3").style.marginTop = "18px";
  for (const [row, kinds] of Object.entries(CITIZEN_ROWS)) {
    const block = tierBlock(sec, `${row} <span class="ref">US reference</span>`);
    const sizes = [16, 24, 40, 64];
    const colW = 210, rowH = 86;
    const perRow = Math.max(1, Math.floor((Math.min(window.innerWidth, 1800) - 60) / colW));
    const rows = Math.ceil(kinds.length / perRow);
    makeCanvas(block, colW * Math.min(perRow, kinds.length) + 10, rows * rowH + 6, (ctx) => {
      kinds.forEach((kind, k) => {
        const x0 = (k % perRow) * colW + 8, y0 = Math.floor(k / perRow) * rowH + 4;
        ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
        let x = x0;
        for (const sz of sizes) {
          drawCitizen(ctx, kind, x + sz / 2, y0 + 66 - sz / 2, sz);
          x += sz + 4;
        }
        text(ctx, CITIZEN_KINDS[kind].label, x0, y0 + 76, { color: dimColor(), align: "left", font: "10.5px -apple-system, system-ui, sans-serif" });
      });
    });
    // variants, dim and disk
    makeCanvas(block, kinds.length * 7 * 30 + 20, 40, (c2) => {
      c2.setTransform(DPR, 0, 0, DPR, 0, 0);
      kinds.forEach((kind, k) => {
        const bx = 12 + k * 7 * 30;
        for (let v = 0; v < 5; v++) drawCitizen(c2, kind, bx + v * 26, 20, 26, { variant: v });
        drawCitizen(c2, kind, bx + 5 * 26 + 4, 20, 26, { variant: 1, dim: true });
        drawCitizen(c2, kind, bx + 6 * 26 + 8, 20, 26, { variant: 2, disk: "#2c3a4a" });
      });
    });
    const html = document.createElement("div");
    html.className = "scroll";
    html.style.cssText = "display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:4px";
    html.innerHTML = kinds.map((kind, k) => citizenSVG(kind, { size: 28, title: CITIZEN_KINDS[kind].label })).join("");
    block.appendChild(html);
  }
}

// The AU set. Against figures.js's gallery API (auFigureList, figureCanvas(..., {region})) when it has one; otherwise
// from citizens.json's groups, with the app locale switched to AU around each synchronous figures.js call (figures.js
// reads the region from the locale), then switched back.
const AU_LOCALE_WORLD = { projection: { crs: "EPSG:3577" } }; // terrain.js worldRegion → "au"
function inRegion(region, fn) {
  const was = L().region;
  if (was === region) return fn();
  setLocale(region === "au" ? AU_LOCALE_WORLD : {});
  try {
    return fn();
  } finally {
    setLocale(was === "au" ? AU_LOCALE_WORLD : {});
  }
}
const auColor = (row, key) => inRegion("au", () => FIG.categoryColor(row, key, "au"));
const auFigure = (row, key, cssH, dpr) => inRegion("au", () => FIG.figureCanvas(row, key, cssH, dpr, { region: "au" }));

async function auFigureRows() {
  if (typeof FIG.auFigureList === "function") return { list: FIG.auFigureList(), api: true };
  const cz = await fetch(fixtureURL("citizens") || "../data/citizens.json").then((r) => {
    if (!r.ok) throw new Error(`data/citizens.json: HTTP ${r.status}`);
    return r.json();
  });
  const list = Object.entries(cz.groups || {}).flatMap(([row, gs]) =>
    (gs || []).map((g) => ({ row, key: g.key, label: g.label, color: auColor(row, g.key) })));
  return { list, api: false };
}

async function renderCitizensAU(sec) {
  if (typeof FIG.figureCanvas !== "function") {
    sec.insertAdjacentHTML("beforeend", "<p class=\"err\">ext/cityView/figures.js has no figureCanvas(), so there is no AU set.</p>");
    return;
  }
  let got;
  try {
    got = await auFigureRows();
  } catch (err) {
    sec.insertAdjacentHTML("beforeend", `<p class="err">Could not list the AU citizen figures (${err.message}).</p>`);
    return;
  }
  const { list, api } = got;
  const head = tierBlock(sec, "AU set <span class=\"ref au\">Census 2021 · shown in AU</span>",
    api ? "figures.js auFigureList()" : "citizens.json groups (figures.js has no auFigureList() yet)");
  head.querySelector("h3").style.marginTop = "6px";
  if (!list.length) {
    sec.insertAdjacentHTML("beforeend", "<p>citizens.json has no AU categories.</p>");
    return;
  }
  const esc = (t) => String(t).replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]);
  const rows = [...new Set(list.map((f) => f.row))];
  const sizes = [24, 40, 64];
  for (const row of rows) {
    const items = list.filter((f) => f.row === row);
    const block = tierBlock(sec, `${row} <span class="ref au">AU</span>`, `${items.length} categories`);
    const box = document.createElement("div");
    box.className = "scroll figs";
    for (const it of items) {
      const color = it.color || auColor(row, it.key);
      const cell = document.createElement("div");
      cell.className = "fig";
      const strip = document.createElement("div");
      strip.className = "row";
      for (const h of sizes) {
        // Copy the cached figure: figures.js hands back one shared canvas per (row, key, size), so it must not be
        // moved into the page.
        const src = auFigure(row, it.key, h, DEVICE_DPR);
        const cv = document.createElement("canvas");
        cv.width = src.width;
        cv.height = src.height;
        cv.style.width = `${Math.round((h * 2) / 3)}px`;
        cv.style.height = `${h}px`;
        cv.getContext("2d").drawImage(src, 0, 0);
        strip.appendChild(cv);
      }
      cell.appendChild(strip);
      cell.insertAdjacentHTML("beforeend",
        `<span><i class="swatch" style="background:${esc(color)}"></i>${esc(it.label)}</span><code style="font-size:10px">${esc(it.key)} · ${esc(color)}</code>`);
      cell.title = `${row} / ${it.key}`;
      box.appendChild(cell);
    }
    block.appendChild(box);
  }
}

// --- go ------------------------------------------------------------------------------------------------------------

async function renderAll() {
  const main = document.getElementById("gallery");
  dropAllSlots();
  resetRenderCaches();
  main.innerHTML = '<p class="muted" id="status">Rendering…</p>';
  startObservers();
  const t0 = performance.now();
  const steps = [renderTerrain, renderTerrainAU, renderScene, renderSceneAU, renderSpecimensAU, renderCities, renderWater, renderLayers, renderSites, renderResourcesAU, renderWondersAU, renderDistrictsAU, renderSitesAU, renderRoutesAU, renderCitizens, renderIcons, renderLensesAU, renderBanners];
  for (const step of steps) {
    try {
      await step();
    } catch (err) {
      console.error(err);
      main.insertAdjacentHTML("beforeend", `<p class="err">${step.name} failed: ${String(err.message || err)}</p>`);
    }
  }
  const st = document.getElementById("status");
  if (st) {
    st.textContent = `Built ${slots.size} specimen canvases in ${Math.round(performance.now() - t0)} ms · device pixel ratio ${DEVICE_DPR} ` +
      `(dpr 1 above ${HIDPI_MAX_PX / 1e6} Mpx) · canvases draw as they scroll near and are freed far away ` +
      `(live budget ${LIVE_BUDGET_PX / 1e6} Mpx). Edit render/art/*.js or icons.js and press Reload art.`;
  }
}

const bind = (id, fn) => document.getElementById(id)?.addEventListener("change", (e) => fn(e.target.checked));
bind("opt-outline", (v) => { opts.outline = v; renderAll(); });
bind("opt-light", (v) => { document.body.classList.toggle("light", v); renderAll(); });
bind("opt-lod", (v) => { opts.lodLabels = v; renderAll(); });
document.getElementById("btn-reload")?.addEventListener("click", () => location.reload());
renderAll();
