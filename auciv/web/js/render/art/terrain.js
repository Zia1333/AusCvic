// Land-tile art: a painterly texture over the flat tile colours, then per-cell "stamps" for land cover (forests,
// farmland patchwork, pasture, prairie grass, desert scrub, marsh, suburbs, barren rock, ice) and relief (rolling
// hills, mountain ranges, snowy peaks, desert mesas), combined sensibly (forested hills, desert mountains...).
//
// Interface (used by render/map.js and web/dev/gallery.js):
//
//   drawTerrainGlyphs(ctx, cells, w, {Rpx, s, lod, bridges})
//     ctx    2D context in WORLD transform (1 unit = 1 km; s css px per km already applied, dpr included)
//     cells  iterable of cell indices to decorate (water cells are skipped; pass every visible cell)
//     w      prepared world (world.js prepareWorld) or anything with the same fields:
//              grid {R, cols, rows, size, cx(i), cy(i), corners, neighbour(i, d)}, cover[], relief[], water[],
//              pct? {forest[], ...}, raw.elev[], raw.owner[], raw.margin, raw.projection?, cityByCell: Map<cell, city>,
//              coverRGB? [id] → [r, g, b], region? "us" | "au", coverArt? [id] → art kind (terrain.js ART)
//     Rpx   hex radius in css px (grid.R * s)
//     s      css px per km
//     lod    "far" | "mid" | "near" | "close" (render/art/lod.js lodFor(Rpx)); optional
//     bridges  join relief across neighbouring hexes (default: on, except when `cells` is a single cell)
//
//   Cells under a full city tile are skipped (render/art/city.js draws them); a city drawn as a dot keeps its
//   relief. Foreign land (owner -2) is painted at 40% opacity ("fog of war").
//
// How it is drawn (fast enough to re-render the static layer on every zoom settle):
//   1. Texture: one world-anchored repeating pattern per texture family (grass strokes, canopy dapples, sand
//      ripples, rock speckle, marsh streaks, snow), filled through one Path2D of hexes per family.
//   2. Fields: cropland is one world-anchored patchwork pattern (big fields, furrows, windbreaks), so fields run on
//      across neighbouring hexes. Its orientation follows the survey grid: west of ~82.5°W the fields are squared
//      to the meridians (the township-and-range grid), rotated per 3° band by the projection's convergence; in the
//      East each ~280 km region gets its own irregular direction.
//   3. Stamps: every piece of art is a sprite (render/art/sprites.js) painted once per (kind, variant, zoom
//      bucket) in "R units" (1 unit = the hex radius) and blitted with drawImage. Ground-level stamps (pastures,
//      marsh pools, centre pivots) go first; upright stamps (trees, hills, mountains, houses) are then sorted by
//      their base line so nearer things overlap farther ones, also across cells.
//   Relief is composed per cell, not stamped once: 1–3 jittered, rescaled massifs or mounds, plus "bridge"
//   stamps on the edges shared with neighbours of the same relief so ranges run on across hexes. Wooded hills
//   are earthy mounds strung along the local ridge direction (Appalachian Valley-and-Ridge) with single trees on
//   their crests and flanks; desert ranges are grey-brown fault-block mountains, lined up north–south and broken
//   by sage basins in the Great Basin; snow follows the highest sample (elev_max); mesas and buttes only appear on
//   the Colorado Plateau between 1,400 and 2,400 m.
//   Sprites are never mirrored: the light always comes from the upper left, so variety comes from variants,
//   jitter, scale and composition instead.
//   LOD: far = texture, fields, mountains, hills and one clump per forest; mid = + marsh, suburbs, sparse scrub;
//   near = full composition, meadows; close = denser clusters, farmsteads, flowers. Sprite detail (furrows,
//   windows, cattails) also scales with the sprite's pixel size.
//   Everything is deterministic per cell (hash01(cell, salt)), so tiles never shimmer between renders.
//
// Geography: lon/lat come from the world projection (world.json `projection` {lat1, lat2, lat0, lon0, min_x, max_y,
// margin, …} when present, else the US constants of the shipped grid). Worlds without one (the dev gallery) fall back to hash-based choices.
//
// Regions. The art draws a cell by its ART kind (js/terrain.js), which world.js derives from the cover table's keys
// and the map region (w.region, from world.json's cover keys / projection), never from a raw cover id. A US world
// draws exactly the usaciv art above; the US-only geography (Colorado Plateau mesas, Great Basin ranges, centre
// pivots west of 98°W, township-and-range fields, the Appalachian ridge trend) is gated on w.region === "us".
// Australia ("au") has its own kinds:
//   closed forest  dense dark eucalypt canopy; north of ~19.5°S (Wet Tropics, Top End) rainforest crowns and palms
//   open forest    spaced eucalypts with pale trunks over visible grassy ground
//   savanna        lone eucalypts on olive-green grass, termite mounds up close
//   mallee/scrub   grey-green multi-stemmed shrubs on red-orange earth, low red dunes
//   grassland      one data class in three regional art variants (w.zones, docs/STYLE_AU.md §3.3): tropical tussock
//                  savanna with lone trees by woody cover; temperate pasture and tussock with fence lines; arid
//                  hummock spinifex (domes and rings) on ochre ground, the odd desert bloodwood
//   salt lake      one lobed lake bed per connected group of salt cells (drawSaltPans): a flat crust, one brine patch
//                  per lake, strand lines inside the outer edge; drawn at every zoom (drawGroundShapes below glyphs)
//   wheat belt     a larger, squarer paddock patchwork (wheat, stubble, at most 1 in 8 canola, fallow, sown pasture,
//                  a third pasture in the south-east) with grain silos
//   red desert     dune fields as one world-anchored pattern of NNW–SSE ridges across hexes (drawDuneFields), gibber
//                  plains in the stony deserts, plain red ground for a lone hex
//   wetland        marsh, with mangrove fringes on hexes that touch the sea
// AU ranges are eucalypt-clad (green), grey rock, or red-ochre on arid covers outside the temperate zone; massifs,
// hills and bridges string along a ridge axis from the data (ridgeAxisAU). The Alps and Tasmanian highlands get a
// light snow dusting from AU thresholds; the US snow and alpine thresholds never fire there.
import { hash01 } from "../../hex.js";
import { ART, REGION, ZONE } from "../../terrain.js";
import { FOREIGN } from "../../world.js";
import { css, mix, shade, parseHex } from "../../color.js";
import { cityIsDot, CITY_DOT_RPX, metroSpill, SUBURB_ART } from "./city.js";
import { lodFor, atLeast } from "./lod.js";
import { bucketPx, deviceScale, getSprite, drawSprite, makePattern, wrapDraw, rng, spriteStats } from "./sprites.js";

/** Below this hex radius (css px) no terrain art is drawn at all (map.js checks it too). */
export const GLYPHS_MIN_RPX = 7;

/** Sprite cache counters, for profiling ({count, pixels, hits, misses, painted ms}). */
export const terrainArtStats = spriteStats;

const TAU = Math.PI * 2;
const FOREIGN_ALPHA = 0.4;
const C = parseHex;
const WARM = [255, 241, 196], COOL = [38, 52, 86];

/** Art kind of cell i (js/terrain.js ART), from the prepared world's cover → art table; worlds without one (plain
 *  objects) are US worlds, whose kinds equal their cover ids. */
const kindOf = (w, i) => (w.coverArt ? w.coverArt[w.cover[i]] : w.cover[i]);
const isAU = (w) => w.region === REGION.AU;
/** Tile colour of cell i's cover (by id), or null. */
const coverColor = (w, i) => (w.coverRGB && w.coverRGB[w.cover[i]]) || null;
/** AU climate zone of cell i (terrain.js ZONE; world.js prepareWorld → w.zones), ZONE.NONE without a projection. */
const zoneOf = (w, i) => (w.zones ? w.zones.zone[i] : ZONE.NONE);
/** Tile colour for art that sits on cell i (hills): AU grassland uses its regional variant (STYLE_AU.md §3.3). */
function artCoverColor(w, i) {
  if (isAU(w) && w.cover[i] === w.grassId && w.zones) {
    const z = w.zones.zone[i];
    if (z === ZONE.TEMPERATE) return w.grassVariant.temperate;
    if (z === ZONE.TROPICAL) return w.grassVariant.tropical;
  }
  return coverColor(w, i);
}

// --- entry point -------------------------------------------------------------------------------------------------

/** opts.saltPans (default true): draw the world's salt lake beds (drawSaltPans draws every lake, whatever `cells`
 *  holds). The dev gallery draws one specimen hex per call and passes false except on a salt cell. */
export function drawTerrainGlyphs(ctx, cells, w, { Rpx, s, lod, bridges, saltPans = true } = {}) {
  const R = w.grid.R;
  s = s ?? Rpx / R;
  Rpx = Rpx ?? R * s;
  lod = lod ?? lodFor(Rpx);
  const dev = deviceScale(ctx); // device px per km
  const dpr = dev / s || 1;
  const upx = bucketPx(R * dev, { min: 6, max: 256 });
  ctx.save();
  drawTextures(ctx, cells, w, s, dpr, lod, Rpx);
  if (isAU(w)) {
    drawDuneFields(ctx, cells, w, s, dpr, lod);
    if (saltPans) drawSaltPans(ctx, w, s, dpr, lod);
  }
  drawFields(ctx, cells, w, s, dpr, lod, Rpx);
  const ground = [], upright = [];
  // Bridges join relief across neighbouring hexes; a lone specimen hex (the dev gallery) is drawn without them.
  bridges = bridges ?? !(Array.isArray(cells) && cells.length === 1);
  const env = { w, R, Rpx, lod, upx, bridges, ground: null, upright: null, memo: new Map() };
  // Plans see Rpx only through cityIsDot() (planCell: a city or metro-spill hex is left to the city tile), so they are
  // keyed by its threshold band, not the exact zoom: every zoom between two thresholds in one sprite bucket shares
  // one plan set (re-planning ~40k stamps cost 15-60 ms on each zoom settle and flight frame; docs/PERFORMANCE.md).
  const plans = planCache(w, `${lod}|${upx}|${dotBand(Rpx)}|${bridges}`);
  for (const i of cells) {
    let pl = plans.get(i);
    if (!pl) {
      env.ground = [];
      env.upright = [];
      planCell(env, i);
      pl = { g: env.ground.length ? env.ground : NONE, u: env.upright.length ? env.upright : NONE };
      plans.set(i, pl);
    }
    for (const st of pl.g) ground.push(st);
    for (const st of pl.u) upright.push(st);
  }
  upright.sort((a, b) => a.z - b.z);
  // Stamps wholly outside the canvas are skipped (the visible range includes a margin of cells).
  const vis = visibleBounds(ctx);
  let alpha = -1;
  for (const list of [ground, upright]) {
    for (const st of list) {
      const spr = st.spr, x0 = st.x + spr.x0 * st.k, y0 = st.y + spr.y0 * st.k;
      if (vis && (x0 > vis.x1 || y0 > vis.y1 || x0 + spr.w * st.k < vis.x0 || y0 + spr.h * st.k < vis.y0)) continue;
      if (st.a !== alpha) ctx.globalAlpha = alpha = st.a;
      drawSprite(ctx, spr, st.x, st.y, st.k);
    }
  }
  ctx.restore();
}

/** Ground shapes that must read at every zoom, for views where drawTerrainGlyphs is off (map.js below
 *  GLYPHS_MIN_RPX, terrain view only): the AU salt lake beds. A no-op for other worlds. World transform, like
 *  drawTerrainGlyphs. */
export function drawGroundShapes(ctx, w, { s } = {}) {
  if (!isAU(w) || !saltGeom(w).loops.length) return;
  const dpr = deviceScale(ctx) / s || 1;
  ctx.save();
  drawSaltPans(ctx, w, s, dpr, "far");
  ctx.restore();
}

// Per-cell stamp plans depend only on the world, the cell and the zoom (lod, sprite bucket, cityIsDot band),
// so while the map pans at one zoom the static layer re-renders without re-planning the cells it has seen. A few
// zooms are kept (main.js warms sprites for the next zoom steps in idle time, which plans those too), least
// recently used first out, each capped at PLAN_CACHE_CELLS cells. Plans hold their sprites, so a palette change
// that clears the sprite cache (sprites.js clearSprites; render/map.js resetRenderCaches after a context loss) must
// also clear this one (clearTerrainPlans).
const NONE = [];
const PLAN_CACHE_ZOOMS = 3, PLAN_CACHE_CELLS = 40000;
let planCaches = new WeakMap(); // world → Map<zoom key, Map<cell, {g, u}>> (Map order = recency)
/** Forget every stamp plan (they hold sprites; call with sprites.js clearSprites). */
export function clearTerrainPlans() {
  planCaches = new WeakMap();
}
// Which of the zoom bands between cityIsDot()'s thresholds Rpx is in: inside one band it gives the same answer for
// every city (render/art/city.js CITY_DOT_RPX).
const dotBand = (Rpx) => CITY_DOT_RPX.filter((t) => Rpx >= t).length;
function planCache(w, key) {
  let byKey = planCaches.get(w);
  if (!byKey) planCaches.set(w, (byKey = new Map()));
  let map = byKey.get(key);
  if (map) byKey.delete(key);
  if (!map || map.size > Math.max(PLAN_CACHE_CELLS, w.grid.size)) map = new Map(); // never below one plan per cell
  byKey.set(key, map);
  while (byKey.size > PLAN_CACHE_ZOOMS) byKey.delete(byKey.keys().next().value);
  return map;
}

/** The canvas rectangle in ctx user units ({x0, y0, x1, y1}), or null when it cannot be worked out. */
function visibleBounds(ctx) {
  const cv = ctx.canvas;
  if (!cv || !(cv.width > 0) || !(cv.height > 0)) return null;
  const m = ctx.getTransform();
  if (!m.is2D || m.b || m.c) return null; // only plain scale + translate (the world transform)
  const inv = m.inverse();
  if (!Number.isFinite(inv.a) || !Number.isFinite(inv.d)) return null;
  const p = inv.transformPoint({ x: 0, y: 0 }), q = inv.transformPoint({ x: cv.width, y: cv.height });
  return { x0: Math.min(p.x, q.x), y0: Math.min(p.y, q.y), x1: Math.max(p.x, q.x), y1: Math.max(p.y, q.y) };
}

// --- 1. textures ---------------------------------------------------------------------------------------------------

const TEX_SIZE = 200; // css px per pattern tile
const TEX_ALPHA = { far: 0.55, mid: 0.8, near: 1, close: 1 };

function texFamily(w, i) {
  const cv = kindOf(w, i), rel = w.relief[i];
  if (cv === ART.ICE) return "snow";
  const au = isAU(w);
  if (rel >= 2) {
    if (au && (cv === ART.MALLEE || cv === ART.SPINIFEX || cv === ART.RED_DESERT) && zoneOf(w, i) !== ZONE.TEMPERATE) return "redsand";
    return rel === 3 || w.raw.elev[i] > 2600 ? "snowrock" : "rock";
  }
  if (au && cv === ART.SPINIFEX) {
    // Grassland's regional art (STYLE_AU.md §3.3): temperate pasture, tropical tussock savanna, arid spinifex.
    const z = zoneOf(w, i);
    return z === ZONE.TEMPERATE ? "grass" : z === ZONE.TROPICAL ? "savanna" : "spinifex";
  }
  switch (cv) {
    case ART.DECIDUOUS: case ART.EVERGREEN: case ART.MIXED: case ART.FOREST_CLOSED: return "canopy";
    case ART.SCRUB: return "sand";
    case ART.WETLAND: case ART.WETLAND_AU: return "marsh";
    case ART.URBAN: return "grass";
    case ART.BARREN: return "rock";
    case ART.FOREST_OPEN: return "openwood";
    case ART.SAVANNA: return "savanna";
    case ART.MALLEE: case ART.RED_DESERT: return "redsand";
    case ART.SPINIFEX: return "spinifex";
    case ART.SALT_PAN: return "salt";
    case ART.NONE: return w.raw.elev[i] > 1500 ? "rock" : "grass";
    default: return "grass";
  }
}

function drawTextures(ctx, cells, w, s, dpr, lod, Rpx) {
  const owner = w.raw.owner;
  const groups = new Map(); // family key → cells
  const au = isAU(w);
  for (const i of cells) {
    if (w.water[i] || isFieldCell(w, i, Rpx)) continue; // fields are opaque: no texture under them
    if (au && kindOf(w, i) === ART.SALT_PAN && w.relief[i] < 2) continue; // salt lake beds have their own crust (drawSaltPans)
    const key = texFamily(w, i) + (owner[i] === FOREIGN ? "|f" : "");
    let list = groups.get(key);
    if (!list) groups.set(key, (list = []));
    list.push(i);
  }
  for (const [key, list] of groups) {
    const [fam, f] = key.split("|");
    ctx.globalAlpha = f ? FOREIGN_ALPHA : 1;
    ctx.fillStyle = texPattern(ctx, fam, s, dpr, lod);
    ctx.fill(hexRunsPath(w.grid, list));
  }
  ctx.globalAlpha = 1;
}

/** The world-anchored texture pattern of family `fam` at this zoom. Pattern pixels are device pixels at the nearest
 *  power-of-two zoom, so brush strokes keep roughly the same screen size at every zoom while staying anchored to the
 *  ground. The LOD opacity is baked into the tile (see bakedAlpha), so the common case fills at globalAlpha 1. */
function texPattern(ctx, fam, s, dpr, lod) {
  const sb = 2 ** Math.round(Math.log2(s));
  const base = TEX_ALPHA[lod] ?? 1;
  const pat = makePattern(ctx, `terrain-tex:${fam}@${base}`, TEX_SIZE, dpr, bakedAlpha(base, (g, size) => TEXTURES[fam](g, size)));
  pat.setTransform(new DOMMatrix([1 / (sb * dpr), 0, 0, 1 / (sb * dpr), 0, 0]));
  return pat;
}

// Perf helpers for the big pattern fills (textures and fields), which dominate the static-layer cost at mid zoom.
// Both keep the output the same (within ±2 levels of 8-bit rounding):
//  - hexRunsPath outlines each horizontal run of neighbouring cells as one polygon instead of one hexagon per cell
//    (same union, a third fewer edges and far fewer contours for the rasterizer);
//  - bakedAlpha multiplies the tile's alpha by the LOD opacity once, since filling a complex path with a pattern at
//    globalAlpha < 1 is markedly slower in Chrome than at 1.

/** Path2D covering the hexes of `list`; consecutive same-row neighbours (i, i + 1, ...) become one polygon. */
function hexRunsPath(grid, list) {
  const K = grid.corners, cols = grid.cols, p = new Path2D();
  // Corners (pointy-top, y down): 0 upper right, 1 lower right, 2 bottom, 3 lower left, 4 upper left, 5 top.
  for (let a = 0; a < list.length; ) {
    let b = a;
    while (b + 1 < list.length && list[b + 1] === list[b] + 1 && list[b] % cols !== cols - 1) b++;
    let i = list[a];
    p.moveTo(grid.cx(i) + K[4][0], grid.cy(i) + K[4][1]);
    for (let k = a; k <= b; k++) {
      i = list[k];
      const x = grid.cx(i), y = grid.cy(i);
      p.lineTo(x + K[5][0], y + K[5][1]);
      p.lineTo(x + K[0][0], y + K[0][1]);
    }
    p.lineTo(grid.cx(i) + K[1][0], grid.cy(i) + K[1][1]);
    for (let k = b; k >= a; k--) {
      i = list[k];
      const x = grid.cx(i), y = grid.cy(i);
      p.lineTo(x + K[2][0], y + K[2][1]);
      p.lineTo(x + K[3][0], y + K[3][1]);
    }
    p.closePath();
    a = b + 1;
  }
  return p;
}

/** Wrap a pattern painter so the finished tile's alpha is multiplied by `a` (no-op for a = 1). */
function bakedAlpha(a, paint) {
  if (a >= 1) return paint;
  return (g, size) => {
    g.save();
    paint(g, size);
    g.restore();
    g.save();
    g.globalCompositeOperation = "destination-in";
    g.globalAlpha = 1;
    g.fillStyle = `rgba(0,0,0,${a})`;
    g.fillRect(-1, -1, size + 2, size + 2);
    g.restore();
  };
}

const TEXTURES = {
  grass(g, S) {
    const r = rng(11);
    blotches(g, S, r, 26, 10, 26, "rgba(255,250,210,.05)", "rgba(20,40,0,.05)");
    for (let k = 0; k < 260; k++) {
      const x = r() * S, y = r() * S, len = 3 + r() * 4, a = -1.1 + (r() - 0.5) * 0.7;
      g.strokeStyle = k % 2 ? "rgba(255,252,200,.13)" : "rgba(25,45,5,.13)";
      g.lineWidth = 0.9 + r() * 0.5;
      wrapDraw(S, (dx, dy) => {
        g.beginPath();
        g.moveTo(x + dx, y + dy);
        g.lineTo(x + dx + Math.cos(a) * len, y + dy + Math.sin(a) * len);
        g.stroke();
      });
    }
  },
  canopy(g, S) {
    const r = rng(23);
    blotches(g, S, r, 30, 8, 22, "rgba(200,230,120,.05)", "rgba(0,20,0,.07)");
    for (let k = 0; k < 170; k++) {
      const x = r() * S, y = r() * S, rr = 2 + r() * 3.5;
      wrapDraw(S, (dx, dy) => {
        g.beginPath();
        g.arc(x + dx, y + dy, rr, 0, TAU);
        g.fillStyle = "rgba(5,25,5,.13)";
        g.fill();
        g.beginPath();
        g.arc(x + dx - rr * 0.3, y + dy - rr * 0.35, rr * 0.55, 0, TAU);
        g.fillStyle = "rgba(220,240,150,.09)";
        g.fill();
      });
    }
  },
  sand(g, S) {
    const r = rng(37);
    blotches(g, S, r, 22, 12, 30, "rgba(255,240,200,.06)", "rgba(90,60,20,.05)");
    for (let k = 0; k < 70; k++) {
      const x = r() * S, y = r() * S, len = 9 + r() * 12;
      wrapDraw(S, (dx, dy) => {
        const X = x + dx, Y = y + dy;
        g.beginPath();
        g.moveTo(X - len, Y);
        g.quadraticCurveTo(X, Y - 4, X + len, Y);
        g.strokeStyle = "rgba(255,244,210,.16)";
        g.lineWidth = 1.1;
        g.stroke();
        g.beginPath();
        g.moveTo(X - len * 0.8, Y + 1.6);
        g.quadraticCurveTo(X, Y - 2.2, X + len * 0.8, Y + 1.6);
        g.strokeStyle = "rgba(110,70,25,.12)";
        g.lineWidth = 0.9;
        g.stroke();
      });
    }
    speckle(g, S, r, 220, "rgba(90,60,25,.16)", "rgba(255,245,215,.16)");
  },
  rock(g, S) {
    const r = rng(41);
    blotches(g, S, r, 26, 8, 24, "rgba(255,250,235,.05)", "rgba(30,20,10,.06)");
    speckle(g, S, r, 320, "rgba(40,30,20,.17)", "rgba(255,250,235,.15)");
    for (let k = 0; k < 16; k++) {
      let x = r() * S, y = r() * S;
      const pts = [[x, y]];
      for (let n = 0; n < 4; n++) pts.push([(x += (r() - 0.3) * 9), (y += (r() - 0.5) * 7)]);
      wrapDraw(S, (dx, dy) => {
        g.beginPath();
        pts.forEach(([px, py], n) => (n ? g.lineTo(px + dx, py + dy) : g.moveTo(px + dx, py + dy)));
        g.strokeStyle = "rgba(35,25,15,.12)";
        g.lineWidth = 0.8;
        g.stroke();
      });
    }
  },
  snowrock(g, S) {
    TEXTURES.rock(g, S);
    const r = rng(43);
    blotches(g, S, r, 18, 10, 24, "rgba(255,255,255,.08)", "rgba(80,100,140,.05)");
  },
  marsh(g, S) {
    const r = rng(53);
    blotches(g, S, r, 30, 8, 22, "rgba(170,210,200,.06)", "rgba(10,35,20,.08)");
    for (let k = 0; k < 120; k++) {
      const x = r() * S, y = r() * S, len = 4 + r() * 9;
      g.strokeStyle = k % 3 ? "rgba(185,225,230,.12)" : "rgba(15,40,25,.14)";
      g.lineWidth = 1;
      wrapDraw(S, (dx, dy) => {
        g.beginPath();
        g.moveTo(x + dx, y + dy);
        g.lineTo(x + dx + len, y + dy);
        g.stroke();
      });
    }
  },
  snow(g, S) {
    const r = rng(61);
    blotches(g, S, r, 24, 10, 28, "rgba(255,255,255,.12)", "rgba(110,140,190,.07)");
    for (let k = 0; k < 60; k++) {
      const x = r() * S, y = r() * S, len = 8 + r() * 14;
      wrapDraw(S, (dx, dy) => {
        g.beginPath();
        g.moveTo(x + dx - len, y + dy);
        g.quadraticCurveTo(x + dx, y + dy - 3, x + dx + len, y + dy);
        g.strokeStyle = "rgba(120,150,195,.12)";
        g.lineWidth = 1.2;
        g.stroke();
      });
    }
  },
  // --- Australia ---
  // Open eucalypt forest: straw-and-olive grass strokes with soft blue-green canopy shadows (ground shows through).
  openwood(g, S) {
    const r = rng(71);
    blotches(g, S, r, 26, 9, 24, "rgba(240,228,170,.06)", "rgba(20,40,20,.07)");
    for (let k = 0; k < 90; k++) {
      const x = r() * S, y = r() * S, rr = 2.5 + r() * 4;
      wrapDraw(S, (dx, dy) => {
        g.beginPath();
        g.ellipse(x + dx, y + dy, rr, rr * 0.75, 0, 0, TAU);
        g.fillStyle = "rgba(20,40,30,.11)";
        g.fill();
      });
    }
    for (let k = 0; k < 160; k++) {
      const x = r() * S, y = r() * S, len = 3 + r() * 3, a = -1.2 + (r() - 0.5) * 0.6;
      g.strokeStyle = k % 2 ? "rgba(250,236,180,.13)" : "rgba(40,50,20,.12)";
      g.lineWidth = 0.9;
      wrapDraw(S, (dx, dy) => {
        g.beginPath();
        g.moveTo(x + dx, y + dy);
        g.lineTo(x + dx + Math.cos(a) * len, y + dy + Math.sin(a) * len);
        g.stroke();
      });
    }
  },
  // Savanna: long golden grass strokes, leaning together like wind-combed tussock.
  savanna(g, S) {
    const r = rng(73);
    blotches(g, S, r, 24, 10, 28, "rgba(255,236,160,.07)", "rgba(90,70,10,.05)");
    for (let k = 0; k < 300; k++) {
      const x = r() * S, y = r() * S, len = 4 + r() * 5, a = -1.25 + (r() - 0.5) * 0.5;
      g.strokeStyle = k % 3 === 0 ? "rgba(110,80,20,.14)" : "rgba(255,238,170,.15)";
      g.lineWidth = 0.8 + r() * 0.4;
      wrapDraw(S, (dx, dy) => {
        g.beginPath();
        g.moveTo(x + dx, y + dy);
        g.quadraticCurveTo(x + dx + Math.cos(a) * len * 0.5 + 1, y + dy + Math.sin(a) * len * 0.5, x + dx + Math.cos(a) * len, y + dy + Math.sin(a) * len);
        g.stroke();
      });
    }
  },
  // Red earth: iron-oxide mottling and grit, with faint wind ripples.
  redsand(g, S) {
    const r = rng(79);
    blotches(g, S, r, 26, 10, 30, "rgba(255,210,160,.07)", "rgba(110,30,10,.07)");
    for (let k = 0; k < 40; k++) {
      const x = r() * S, y = r() * S, len = 8 + r() * 10;
      wrapDraw(S, (dx, dy) => {
        g.beginPath();
        g.moveTo(x + dx - len, y + dy);
        g.quadraticCurveTo(x + dx, y + dy - 3, x + dx + len, y + dy);
        g.strokeStyle = "rgba(255,220,180,.12)";
        g.lineWidth = 1;
        g.stroke();
      });
    }
    speckle(g, S, r, 300, "rgba(90,30,10,.2)", "rgba(255,225,190,.14)");
  },
  // Spinifex country: small round hummock dots (dark centre, straw rim) scattered on ochre.
  spinifex(g, S) {
    const r = rng(83);
    blotches(g, S, r, 24, 10, 28, "rgba(255,230,170,.07)", "rgba(120,60,20,.06)");
    for (let k = 0; k < 150; k++) {
      const x = r() * S, y = r() * S, rr = 1.6 + r() * 2.2;
      wrapDraw(S, (dx, dy) => {
        g.beginPath();
        g.ellipse(x + dx, y + dy, rr, rr * 0.7, 0, 0, TAU);
        g.fillStyle = "rgba(80,90,40,.16)";
        g.fill();
        g.beginPath();
        g.ellipse(x + dx - rr * 0.25, y + dy - rr * 0.3, rr * 0.55, rr * 0.35, 0, 0, TAU);
        g.fillStyle = "rgba(250,230,160,.14)";
        g.fill();
      });
    }
    speckle(g, S, r, 140, "rgba(120,50,20,.15)", "rgba(255,235,200,.12)");
  },
  // Salt crust: bright patches and a faint polygon crackle.
  salt(g, S) {
    const r = rng(89);
    blotches(g, S, r, 26, 10, 30, "rgba(255,255,255,.12)", "rgba(200,150,150,.07)");
    for (let k = 0; k < 40; k++) {
      let x = r() * S, y = r() * S;
      const pts = [[x, y]];
      for (let n = 0; n < 4; n++) pts.push([(x += (r() - 0.5) * 12), (y += (r() - 0.5) * 12)]);
      wrapDraw(S, (dx, dy) => {
        g.beginPath();
        pts.forEach(([px, py], n) => (n ? g.lineTo(px + dx, py + dy) : g.moveTo(px + dx, py + dy)));
        g.strokeStyle = "rgba(150,120,110,.14)";
        g.lineWidth = 0.7;
        g.stroke();
      });
    }
  },
};

function blotches(g, S, r, n, r0, r1, light, dark) {
  for (let k = 0; k < n; k++) {
    const x = r() * S, y = r() * S, rr = r0 + r() * (r1 - r0);
    g.fillStyle = k % 2 ? light : dark;
    wrapDraw(S, (dx, dy) => {
      g.beginPath();
      g.ellipse(x + dx, y + dy, rr, rr * 0.7, 0, 0, TAU);
      g.fill();
    });
  }
}

function speckle(g, S, r, n, dark, light) {
  for (let k = 0; k < n; k++) {
    const x = r() * S, y = r() * S, rr = 0.5 + r() * 0.9;
    g.fillStyle = k % 2 ? dark : light;
    g.fillRect(x, y, rr, rr);
  }
}

// --- geography (lon/lat of a cell) ---------------------------------------------------------------------------------

// Albers equal-area conic of the pipeline (pipeline/core/geo.py Albers + MapProjection); keep in sync.
// The parameters come from world.json `projection` {lat1, lat2, lat0, lon0, sphere_km, min_x, max_y, margin} when present;
// the US (lower-48) constants are the fallback for an older world.json without it.
const RAD = Math.PI / 180;
function albers({ lat1 = 29.5, lat2 = 45.5, lat0 = 37.5, lon0 = -96, sphere_km: RE = 6371.0088 } = {}) {
  const p1 = lat1 * RAD, p2 = lat2 * RAD, p0 = lat0 * RAD;
  const n = (Math.sin(p1) + Math.sin(p2)) / 2;
  const c = Math.cos(p1) ** 2 + 2 * n * Math.sin(p1);
  return { RE, n, c, rho0: (RE * Math.sqrt(c - 2 * n * Math.sin(p0))) / n, lon0, sign: n > 0 ? 1 : -1 };
}
const ALBERS = albers();
// US only: the projection of the US grid shipped before world.json carried `projection` (data/interim/_world.json),
// recognised by its exact grid. Any world.json with `projection` (all AU builds) never uses it. Drop it once the
// US world.json is rebuilt with `projection`.
const SHIPPED_PROJ = { min_x: -2350.109311515341, max_y: 1559.2228881834299, margin: 200, grid: [25, 117, 90] };
const geoTables = new WeakMap();

function geoTable(w) {
  let t = geoTables.get(w);
  if (t === undefined) {
    const raw = w.raw, g = w.grid, sp = SHIPPED_PROJ;
    const p = raw.projection || (!isAU(w) && raw.margin === sp.margin && g.R === sp.grid[0] && g.cols === sp.grid[1]
      && g.rows === sp.grid[2] ? sp : null);
    t = p ? { p, a: raw.projection ? albers(raw.projection) : ALBERS,
      lon: new Float32Array(g.size).fill(NaN), lat: new Float32Array(g.size) } : null;
    geoTables.set(w, t);
  }
  return t;
}

/** The geo table with cell i's lon/lat filled in, or null when the world has no known projection. */
function geo(w, i) {
  const t = geoTable(w);
  if (t && Number.isNaN(t.lon[i])) {
    const { RE, n, c, rho0, lon0, sign } = t.a;
    const X = w.grid.cx(i) + t.p.min_x - t.p.margin, Y = t.p.max_y + t.p.margin - w.grid.cy(i);
    const dy = rho0 - Y, rho = Math.hypot(X, dy);
    const s = (c - ((rho * n) / RE) ** 2) / (2 * n);
    t.lon[i] = lon0 + Math.atan2(sign * X, sign * dy) / n / RAD; // sign(n): southern-hemisphere cones (Snyder 14-11)
    t.lat[i] = Math.asin(Math.max(-1, Math.min(1, s))) / RAD;
  }
  return t;
}

// --- US-only geography (never fires outside the US region) ---

/** Colorado Plateau (canyon country): the only place mesas and buttes are drawn. */
function onPlateau(w, i) {
  if (isAU(w)) return false;
  const e = w.raw.elev[i];
  if (e < 1400 || e > 2400) return false; // tablelands, not the high ranges or the low desert
  const t = geo(w, i);
  if (!t) return hash01(i, 97) < 0.5; // synthetic worlds (the dev gallery): some high desert
  const lon = t.lon[i], lat = t.lat[i];
  return lat > 35.8 && lat < 38.6 && lon > -112.6 && lon < -107.8;
}

/** The Great Basin (Nevada, western Utah, eastern Oregon and California): basin-and-range country. */
function inGreatBasin(w, i) {
  if (isAU(w)) return false;
  const t = geo(w, i);
  if (!t) return false;
  const lon = t.lon[i], lat = t.lat[i];
  return lat > 36.2 && lat < 43.6 && lon > -120.3 && lon < -111.8;
}

/** Centre-pivot irrigation belongs to the dry High Plains and the West (west of ~98°W). */
function pivotCountry(w, i) {
  if (isAU(w)) return false;
  const t = geo(w, i);
  return !t || t.lon[i] < -98;
}

// --- Australian geography ---

/** The tropical north (Wet Tropics, Top End, Kimberley, Cape York): north of ~19.5°S. Worlds without a projection
 *  (synthetic) count as temperate. */
function tropical(w, i) {
  const t = geo(w, i);
  return !!t && t.lat[i] > -19.5;
}

/** True when cell i touches the sea (ocean or coastal water, not a lake). */
function onSeaCoast(w, i) {
  for (let d = 0; d < 6; d++) {
    const j = w.grid.neighbour(i, d);
    if (j >= 0 && (w.water[j] === 1 || w.water[j] === 2)) return true;
  }
  return false;
}

// --- 2. cropland patchwork ----------------------------------------------------------------------------------------

const FIELD_T = 256; // km per pattern tile (about six hexes across, so the repeat is hard to spot)
const FIELD_TILE_MAX_PX = 2048;
const FIELD_ALPHA = { far: 0.6, mid: 0.9, near: 1, close: 1 };

/** Cells that get the field patchwork: cropland on flat or hilly ground, not under a full city tile. */
function isFieldCell(w, i, Rpx) {
  const k = kindOf(w, i);
  if ((k !== ART.CROP && k !== ART.WHEATBELT) || w.relief[i] > 1 || w.water[i]) return false;
  const city = w.cityByCell.get(i);
  return !city || cityIsDot(city, Rpx);
}

/** Field orientation region of a cell: {key, ang (rad), ox, oy (km pattern offset)}. */
function fieldRegion(w, i) {
  const t = geo(w, i);
  if (isAU(w)) {
    // Wheat-belt paddocks follow the (mostly north–south) survey and road grid: squared to the meridians per 3° band
    // like the US sections, or nearly axis-aligned per ~280 km region where there is no projection.
    if (t) {
      const band = Math.floor((t.lon[i] - 108) / 3);
      const lonMid = band * 3 + 108 + 1.5;
      // South-east of 30°S / 140°E the paddocks are a third sown pasture (STYLE_AU.md §3.7): another tile.
      const se = t.lat[i] < -30 && t.lon[i] > 140;
      return { key: `a${band}${se ? "s" : ""}`, ang: -t.a.n * (lonMid - t.a.lon0) * RAD, ox: band * 41.7, oy: band * 19.3, se };
    }
    const bx = Math.floor(w.grid.cx(i) / 280), by = Math.floor(w.grid.cy(i) / 280);
    const id = bx * 7919 + by * 104729;
    return { key: `a${bx},${by}`, ang: (hash01(id, 5) - 0.5) * 0.12, ox: hash01(id, 6) * FIELD_T, oy: hash01(id, 7) * FIELD_T };
  }
  // US only below.
  if (t && t.lon[i] < -82.5) {
    // Township-and-range country: fields squared to the meridians. Rotating north by the Albers convergence
    // n·(lon − lon0) per 3° band keeps them aligned with the real section lines.
    const band = Math.floor((t.lon[i] + 130) / 3);
    const lonMid = band * 3 - 130 + 1.5;
    return { key: `p${band}`, ang: -t.a.n * (lonMid - t.a.lon0) * RAD, ox: band * 37.3, oy: band * 23.9 };
  }
  // Metes-and-bounds country (or no projection): an irregular direction per ~280 km region.
  const bx = Math.floor(w.grid.cx(i) / 280), by = Math.floor(w.grid.cy(i) / 280);
  const id = bx * 7919 + by * 104729;
  const ang = [-0.42, -0.2, 0.12, 0.3, 0.52, -0.08][Math.floor(hash01(id, 5) * 6)];
  return { key: `e${bx},${by}`, ang, ox: hash01(id, 6) * FIELD_T, oy: hash01(id, 7) * FIELD_T };
}

function drawFields(ctx, cells, w, s, dpr, lod, Rpx) {
  const groups = new Map();
  for (const i of cells) {
    if (!isFieldCell(w, i, Rpx)) continue;
    const reg = fieldRegion(w, i);
    const key = reg.key + (w.raw.owner[i] === FOREIGN ? "|f" : "");
    let gr = groups.get(key);
    if (!gr) groups.set(key, (gr = { reg, foreign: key.endsWith("|f"), cells: [] }));
    gr.cells.push(i);
  }
  if (!groups.size) return;
  // Pattern pixels per km: the power-of-two bucket of the zoom, capped so the tile canvas stays small.
  let sb = 2 ** Math.round(Math.log2(s));
  while (FIELD_T * sb * dpr > FIELD_TILE_MAX_PX && sb > 1 / 64) sb /= 2;
  const dpx = sb * dpr;
  const base = FIELD_ALPHA[lod] ?? 1;
  const au = isAU(w);
  const tile = (se) => makePattern(ctx, `terrain-fields${au ? (se ? "-au-se" : "-au") : ""}@${base}`, FIELD_T * sb, dpr, bakedAlpha(base, (g, size) => {
    g.scale(size / FIELD_T, size / FIELD_T);
    if (au) paintPaddockTile(g, dpx, se ? PADDOCKS_SE : PADDOCKS);
    else paintFieldTile(g, dpx);
  }));
  for (const { reg, foreign, cells: list } of groups.values()) {
    const pat = tile(!!reg.se);
    pat.setTransform(new DOMMatrix().translateSelf(reg.ox, reg.oy).rotateSelf(reg.ang / RAD).scaleSelf(1 / dpx));
    ctx.globalAlpha = foreign ? FOREIGN_ALPHA : 1;
    ctx.fillStyle = pat;
    ctx.fill(hexRunsPath(w.grid, list));
  }
  ctx.globalAlpha = 1;
}

// Crop colours (corn, soy, wheat, stubble, ploughed earth, hay) and their weights.
const CROPS = [
  ["#7f9f3c", 3], ["#94b04a", 2.5], ["#6c8c36", 2], ["#d8b84f", 2.5], ["#e2c86c", 1.5], ["#c9a446", 1.2],
  ["#d9cc98", 1], ["#a97f50", 1], ["#8d6a45", 0.8], ["#b4bf62", 1.2],
].map(([c, wgt]) => [C(c), wgt]);
const CROP_W = CROPS.map((c) => c[1]);

/** One seamless tile of fields, painted in km (dpx = device px per km): lanes between fields, furrows, windbreaks. */
function paintFieldTile(g, dpx) {
  const r = rng(4021);
  const T = FIELD_T, px = 1 / dpx;
  g.fillStyle = "#a18f5d"; // lanes and field margins
  g.fillRect(0, 0, T, T);
  const lane = Math.max(0.35, px * 0.9);
  const furrows = dpx >= 1.6;
  const breaks = [];
  for (let x = 0; x < T; ) {
    let cw = 13 + r() * 15;
    if (T - x - cw < 9) cw = T - x;
    for (let y = 0; y < T; ) {
      let rh = 9 + r() * 19;
      if (T - y - rh < 8) rh = T - y;
      // Some fields are split into two strips along their long side.
      const split = r() < 0.28 ? 2 : 1;
      for (let k = 0; k < split; k++) {
        const vert = cw > rh;
        const fx = vert ? x + (cw / split) * k : x, fy = vert ? y : y + (rh / split) * k;
        const fw = vert ? cw / split : cw, fh = vert ? rh : rh / split;
        paintField(g, r, fx + lane / 2, fy + lane / 2, fw - lane, fh - lane, px, furrows);
      }
      if (r() < 0.07) breaks.push([x, y + rh, cw, true]);
      y += rh;
    }
    if (r() < 0.2) breaks.push([x + cw, r() * T * 0.6, 30 + r() * 60, false]);
    x += cw;
  }
  // Windbreaks: soft continuous tree lines along a few lanes (never across the tile edge).
  if (dpx >= 1.2) {
    for (const [x0, y0, len, horiz] of breaks) {
      const pts = [];
      for (let t = 0; t <= len; t += 0.5) {
        const p = horiz ? [x0 + t, y0] : [x0, y0 + t];
        if (p[0] > 1 && p[0] < T - 1 && p[1] > 1 && p[1] < T - 1) pts.push(p);
      }
      if (pts.length > 3) treeLine(g, pts, 0.42, px, rng(Math.floor(x0 * 31 + y0 * 17)));
    }
  }
}

// Australian wheat-belt paddocks (STYLE_AU.md §3.7): wheat `#d9c27a` (and a darker barley), stubble `#cdb98e`, canola
// `#d8c548` (at most 1 paddock in 8, the most saturated colour allowed), fallow `#a8704e`, sown pasture `#9fae5e`.
// The south-east (Riverina, Victoria) tile is about a third sown pasture.
const paddockSet = (list) => {
  const set = list.map(([c, wgt]) => [C(c), wgt]);
  set.w = set.map((c) => c[1]);
  return set;
};
const PADDOCKS = paddockSet([["#d9c27a", 3], ["#cbb06a", 1.2], ["#cdb98e", 1.6], ["#d8c548", 0.8], ["#a8704e", 1], ["#9fae5e", 1.4]]);
const PADDOCKS_SE = paddockSet([["#d9c27a", 2.2], ["#cbb06a", 0.6], ["#cdb98e", 1.2], ["#d8c548", 0.7], ["#a8704e", 0.6], ["#9fae5e", 2.8]]);

/** One seamless tile of wheat-belt paddocks (km; dpx = device px per km): a near-regular grid of big rectangles
 *  between red gravel roads, furrows up close, and a few strips of grey-green remnant bush along the roads. */
function paintPaddockTile(g, dpx, crops = PADDOCKS) {
  const r = rng(5077);
  const T = FIELD_T, px = 1 / dpx;
  g.fillStyle = "#9a7454"; // red-brown gravel roads and fence lines
  g.fillRect(0, 0, T, T);
  const lane = Math.max(0.45, px * 1.1);
  const furrows = dpx >= 1.6;
  const strips = [];
  // Columns share their width all the way down (section roads), rows vary a little per column.
  for (let x = 0; x < T; ) {
    let cw = 22 + r() * 14;
    if (T - x - cw < 16) cw = T - x;
    for (let y = 0; y < T; ) {
      let rh = 18 + r() * 14;
      if (T - y - rh < 14) rh = T - y;
      const split = r() < 0.12 ? 2 : 1;
      for (let k = 0; k < split; k++) {
        const fx = x + (cw / split) * k;
        paintField(g, r, fx + lane / 2, y + lane / 2, cw / split - lane, rh - lane, px, furrows, crops, crops.w);
      }
      if (r() < 0.1) strips.push([x, y + rh, cw, true]);
      y += rh;
    }
    if (r() < 0.25) strips.push([x + cw, r() * T * 0.5, 40 + r() * 70, false]);
    x += cw;
  }
  // Remnant bush along a few roads: a soft grey-green band of dots.
  if (dpx >= 0.6) {
    for (const [x0, y0, len, horiz] of strips) {
      const rr = rng(Math.floor(x0 * 31 + y0 * 17));
      for (let t = 0; t <= len; t += 0.7) {
        const x = horiz ? x0 + t : x0, y = horiz ? y0 : y0 + t;
        if (x < 1 || x > T - 1 || y < 1 || y > T - 1) continue;
        const cr = 0.5 + rr() * 0.35;
        g.fillStyle = "rgba(30,36,20,.3)";
        g.beginPath();
        g.arc(x + cr * 0.4, y + cr * 0.3, cr, 0, TAU);
        g.fill();
        g.fillStyle = rr() < 0.5 ? "#66704c" : "#7d8660";
        g.beginPath();
        g.arc(x, y - cr * 0.3, cr, 0, TAU);
        g.fill();
      }
    }
  }
}

function paintField(g, r, x, y, fw, fh, px, furrows, crops = CROPS, cropW = CROP_W) {
  const c = crops[pickWeighted(r, cropW)][0];
  g.fillStyle = css(c);
  g.fillRect(x, y, fw, fh);
  // A soft within-field variation (wetter / drier ground), lit from the upper left.
  const gr = g.createLinearGradient(x, y, x + fw, y + fh);
  gr.addColorStop(0, "rgba(255,248,215,.16)");
  gr.addColorStop(0.6, "rgba(255,248,215,0)");
  gr.addColorStop(1, "rgba(40,30,0,.12)");
  g.fillStyle = gr;
  g.fillRect(x, y, fw, fh);
  if (furrows) {
    const step = Math.max(0.7, px * 3.2);
    const alongX = fw > fh ? r() < 0.8 : r() < 0.2;
    g.strokeStyle = css(shade(c, -0.28), 0.38);
    g.lineWidth = Math.max(px * 0.9, step * 0.28);
    g.beginPath();
    if (alongX) for (let yy = y + step / 2; yy < y + fh; yy += step) { g.moveTo(x + 0.2, yy); g.lineTo(x + fw - 0.2, yy); }
    else for (let xx = x + step / 2; xx < x + fw; xx += step) { g.moveTo(xx, y + 0.2); g.lineTo(xx, y + fh - 0.2); }
    g.stroke();
  }
  g.lineWidth = Math.max(px, 0.15);
  g.strokeStyle = "rgba(255,246,210,.3)";
  g.beginPath();
  g.moveTo(x, y + fh); g.lineTo(x, y); g.lineTo(x + fw, y);
  g.stroke();
  g.strokeStyle = "rgba(70,50,20,.3)";
  g.beginPath();
  g.moveTo(x + fw, y); g.lineTo(x + fw, y + fh); g.lineTo(x, y + fh);
  g.stroke();
}

/**
 * A soft, continuous line of tree crowns along a polyline (hedgerow / windbreak), lit from the upper left.
 * cr = crown radius (in the caller's units); the line casts a shadow down-right.
 */
function treeLine(g, pts, cr, px, r) {
  const stroke = (dx, dy, col, lw) => {
    g.beginPath();
    pts.forEach(([x, y], k) => (k ? g.lineTo(x + dx, y + dy) : g.moveTo(x + dx, y + dy)));
    g.strokeStyle = col;
    g.lineWidth = lw;
    g.stroke();
  };
  stroke(cr * 0.9, cr * 0.6, "rgba(20,30,10,.25)", cr * 2.4);
  stroke(0, -cr * 0.5, "#2b4520", cr * 1.9);
  // Overlapping crowns (spacing < radius) so the line reads as one soft mass with a bumpy top.
  const crowns = [];
  let acc = 0;
  for (let k = 1; k < pts.length; k++) {
    const [x0, y0] = pts[k - 1], [x1, y1] = pts[k];
    const d = Math.hypot(x1 - x0, y1 - y0);
    for (; acc < d; acc += cr * (0.55 + r() * 0.35)) {
      const t = acc / d;
      crowns.push([x0 + (x1 - x0) * t + (r() - 0.5) * cr * 0.3, y0 + (y1 - y0) * t + (r() - 0.5) * cr * 0.3, cr * (0.8 + r() * 0.4)]);
    }
    acc -= d;
  }
  crowns.sort((p, q) => p[1] - q[1]);
  for (const [x, y, rr] of crowns) {
    g.fillStyle = "#3a5e27";
    g.beginPath();
    g.arc(x, y - rr * 0.7, rr, 0, TAU);
    g.fill();
  }
  if (cr / px < 1.5) return;
  for (const [x, y, rr] of crowns) {
    g.fillStyle = "#6a9440";
    g.beginPath();
    g.arc(x - rr * 0.28, y - rr * 1.0, rr * 0.6, 0, TAU);
    g.fill();
  }
  if (cr / px < 3) return;
  g.fillStyle = "rgba(176,206,112,.7)";
  for (const [x, y, rr] of crowns) {
    g.beginPath();
    g.arc(x - rr * 0.42, y - rr * 1.15, rr * 0.26, 0, TAU);
    g.fill();
  }
}

// --- 3. stamp planning ---------------------------------------------------------------------------------------------

// Candidate spots for small stamps (R units): centre, an inner ring and an outer ring.
const SPOTS = [[0, 0.05]]
  .concat([0, 1, 2, 3, 4, 5].map((k) => [Math.cos(k * (Math.PI / 3) + Math.PI / 6) * 0.38, Math.sin(k * (Math.PI / 3) + Math.PI / 6) * 0.34 + 0.08]))
  .concat([0, 1, 2, 3, 4, 5].map((k) => [Math.cos(k * (Math.PI / 3)) * 0.6, Math.sin(k * (Math.PI / 3)) * 0.46 + 0.1]));

// Forest clump layouts by count (R units, clump base points).
const CLUMPS = [
  [],
  [[0, 0.22]],
  [[-0.3, -0.02], [0.3, 0.32]],
  [[-0.32, -0.18], [0.34, -0.08], [0, 0.44]],
  [[-0.36, -0.28], [0.34, -0.26], [-0.3, 0.32], [0.36, 0.4]],
  [[-0.38, -0.3], [0.3, -0.38], [0.02, 0.08], [-0.38, 0.44], [0.42, 0.4]],
];

// Midpoints of the edges shared with the E, SE and SW neighbours (R units): where "bridge" stamps go, so a range
// runs on across hexes. Each pair of cells is bridged once (by the cell to the west / north).
const BRIDGE = [[Math.sqrt(3) / 2, 0], [Math.sqrt(3) / 4, 0.75], [-Math.sqrt(3) / 4, 0.75]];
const NV_MTN = 12, NV_HILL = 12, NV_RIDGE = 4, NV_MESA = 6;

// Ridge directions on screen (rad; 0 = east, negative = rising to the north-east), already foreshortened.
const RIDGE_ANG = [-0.9, -0.72, -0.54, -0.37, -0.2, -0.04, 0.12];
const RIDGE_BIAS = -0.45; // SW–NE, the trend of the Appalachians, used where the terrain gives no clear direction
const RIDGE_BIAS_AU = -0.9; // the steepest bucket (NNE): the Great Dividing Range runs roughly north–south

// AU kinds by family.
const AU_FOREST = new Set([ART.FOREST_CLOSED, ART.FOREST_OPEN]);
const AU_DRY = new Set([ART.MALLEE, ART.SPINIFEX, ART.RED_DESERT, ART.SALT_PAN]);

function planCell(env, i) {
  const { w, R, lod } = env;
  if (w.water[i]) return;
  const city = w.cityByCell.get(i);
  const spill = metroSpill(w).get(i);
  const tiled = (city && !cityIsDot(city, env.Rpx)) || (spill && !cityIsDot(spill, env.Rpx) && !cityIsDot(spill.of, env.Rpx));
  const x = w.grid.cx(i), y = w.grid.cy(i);
  const a = w.raw.owner[i] === FOREIGN ? FOREIGN_ALPHA : 1;
  const rel = w.relief[i], cv = kindOf(w, i);
  const elev = w.raw.elev[i];
  const au = isAU(w);
  const h = (salt) => hash01(i, salt);
  const vary = (salt, n) => Math.floor(h(salt) * n) % n;
  const put = (list, name, arg, v, px, py, f = 1, z = py) =>
    list.push({ spr: sprite(env, name, arg, v), x: x + px * R, y: y + py * R, k: R * f, a, z: y + z * R });
  const up = (name, arg, v, px, py, f, z) => put(env.upright, name, arg, v, px, py, f, z);
  const flat = (name, arg, v, px = 0, py = 0, f = 1) => put(env.ground, name, arg, v, px, py, f);
  if (tiled) {
    // A full city tile covers the middle of the cell; its feathered edge fades into suburban lawn and streets.
    if (cv === ART.URBAN && atLeast(lod, "mid")) flat("suburbGround", "", vary(130, 8));
    return;
  }

  const isForest = cv === ART.DECIDUOUS || cv === ART.EVERGREEN || cv === ART.MIXED || AU_FOREST.has(cv);
  const forestPct = w.pct?.forest ? w.pct.forest[i] || 0 : isForest ? (cv === ART.FOREST_OPEN ? 55 : cv === ART.FOREST_CLOSED ? 80 : 70) : 0;
  const desert = cv === ART.SCRUB || cv === ART.BARREN || AU_DRY.has(cv);
  // Snow from absolute height: the highest sample in the hex (world.json elev_max) catches ranges like the Sierra
  // Nevada whose mean is held down by their valleys. Arid ranges stay bare below ~3200 m.
  const emax = w.raw.elev_max ? w.raw.elev_max[i] : elev;
  // Australia (STYLE_AU.md §3.4–3.5): the US snow heights are never reached, so the Alps and the Tasmanian highlands
  // get a light dusting from their own thresholds on the sampled maximum; ochre (red-rock) ranges belong to the arid
  // covers outside the temperate zone.
  const zone = au ? zoneOf(w, i) : ZONE.NONE;
  const lat = au && w.zones ? w.zones.lat[i] : NaN;
  const dusted = au && rel >= 2 && ((emax >= 1500 && lat < -35) || (emax >= 1200 && lat < -41));
  const arid = au && desert && zone !== ZONE.TEMPERATE;
  const snowy = au ? dusted : cv === ART.ICE || rel === 3 || (desert ? elev > 3000 || emax > 3200 : elev > 2400 || emax > 3000);
  const alpine = rel === 3 || (rel === 2 && emax > 3500); // the tallest summits get the big snow-capped peak
  const near = atLeast(lod, "near"), mid = atLeast(lod, "mid"), close = lod === "close";
  const c = { w, i, h, vary, up, rel, cv, elev, alpine, isForest, forestPct, desert, snowy, near, lod, city, bridges: env.bridges, au, zone, arid };

  // Basin and range: in the Great Basin about a third of the "mountain" hexes are drawn as the basin between two
  // ranges (sage flats and a dry lake), so the ranges read as separate north–south ridges, not a carpet of peaks.
  if (rel >= 2 && desert && !snowy && !city && inGreatBasin(w, i) && h(61) < 0.32) {
    flat("cracks", "", vary(62, 6), (h(63) - 0.5) * 0.3, (h(64) - 0.5) * 0.3, 0.7 + h(65) * 0.3);
    if (mid) {
      const n = lod === "mid" ? 2 : lod === "near" ? 4 : 6;
      for (let k = 0; k < n; k++) up(h(66 + k) < 0.8 ? "sage" : "rocks", "", vary(70 + k, 6), (h(80 + k) - 0.5) * 1.1, (h(90 + k) - 0.5) * 1.0, 0.8 + h(100 + k) * 0.3);
    }
    return;
  }
  if (rel >= 2) return planMountains(c);
  // tops: spots on the hills where small stamps can sit ([x, y, z, spread]); null on flat ground.
  const tops = rel === 1 && cv !== ART.SALT_PAN ? planHills(c) : null; // a salt lake is a flat pan whatever its relief
  if (city || tops?.ridge) return; // a city dot keeps only its relief; forest ridges carry their own trees
  const onHill = !!tops;
  const hillSpot = (k, salt) => {
    const t = tops[k % tops.length];
    return [t[0] + (h(salt + k) - 0.5) * t[3], t[1] + (h(salt + 20 + k) - 0.5) * 0.05, t[2] + 0.001 * (k + 1)];
  };
  const onTops = (n, salt, fn) => {
    if (tops?.length) for (let k = 0; k < n; k++) fn(...hillSpot(k, salt), k);
  };

  const spots = (n, salt, start = 0) => {
    const idx = SPOTS.map((_, k) => k).slice(start);
    idx.sort((p, q) => hash01(i, salt + p) - hash01(i, salt + q));
    return idx.slice(0, n).map((k, j) => [SPOTS[k][0] + (hash01(i, salt + 40 + j) - 0.5) * 0.1, SPOTS[k][1] + (hash01(i, salt + 60 + j) - 0.5) * 0.08]);
  };

  // Australia: salt lakes and red desert are ground art that reads from the country view down.
  if (au && (cv === ART.SALT_PAN || cv === ART.RED_DESERT)) return planAUGround(c, { flat, spots, onTops, onHill, close });

  // Forests on flat ground: clumps of trees, more and smaller as the zoom grows.
  if (au && isForest && forestPct >= 20 && !onHill) return planAUForest(c, { spots, close });
  if (isForest && forestPct >= 20 && !onHill) {
    const d = forestPct / 100;
    const n = lod === "far" ? (d >= 0.45 ? 1 : 0) : lod === "mid" ? (d >= 0.6 ? 3 : 2) : lod === "near" ? (d >= 0.6 ? 4 : d >= 0.4 ? 3 : 2) : d >= 0.6 ? 5 : 3;
    const kind = cv === ART.DECIDUOUS ? "decid" : cv === ART.EVERGREEN ? (elev > 2200 ? "conifsnow" : "conif") : "mixed";
    const L = CLUMPS[n] || [];
    const f = lod === "far" ? 1.3 : 1;
    L.forEach(([px, py], k) => up("clump", kind, vary(20 + k, 8), px + (h(30 + k) - 0.5) * 0.1, py + (h(40 + k) - 0.5) * 0.06, f * (0.88 + h(50 + k) * 0.22)));
    if (close) {
      spots(3, 300, 7).forEach(([px, py], k) => up("tree", kind === "decid" || (kind === "mixed" && k % 2) ? "decid" : "conif", vary(60 + k, 6), px, py, 0.8 + h(70 + k) * 0.2));
    }
    if (cv === ART.DECIDUOUS && close) spots(2, 320).forEach(([px, py], k) => up("tuft", "", vary(80 + k, 6), px, py, 0.9));
    return;
  }

  // Savanna reads as woodland from far: one lone tree in about three cells of four (tropical tussock grass with
  // some woody cover gets one too).
  if (au && !mid && !onHill && (cv === ART.SAVANNA ? h(505) < 0.75 : cv === ART.SPINIFEX && zone === ZONE.TROPICAL && auTreeCover(w, i) >= 15)) {
    up("tree", "euc", vary(506, 6), (h(507) - 0.5) * 0.6, 0.15 + (h(508) - 0.5) * 0.3, 1.25);
  }
  if (!mid) return; // far: texture, fields, relief and forests only

  // Ground cover (AU kinds first; urban, ice and unknown fall through to the shared art).
  if (!(au && planAUCover(c, { flat, spots, onTops, onHill, close }))) switch (cv) {
    case ART.CROP: {
      // The fields themselves are the world-anchored patchwork (drawFields); here: pivots and farmsteads.
      if (!onHill && pivotCountry(w, i) && h(105) < (elev > 700 ? 0.5 : 0.3)) {
        const two = h(106) < 0.35;
        const P = two ? [[-0.3, -0.16], [0.3, 0.24]] : [[0, 0.04]];
        P.forEach(([px, py], k) => flat("pivot", "", vary(107 + k, 6), px + (h(109 + k) - 0.5) * 0.3, py + (h(111 + k) - 0.5) * 0.24, 0.85 + h(113 + k) * 0.3));
      }
      if (near && h(101) < 0.3) {
        if (onHill) onTops(1, 115, (px, py, z) => up("barn", "", vary(102, 4), px, py, 0.8, z));
        else up("barn", "", vary(102, 4), (h(103) - 0.5) * 0.7, 0.1 + (h(104) - 0.5) * 0.5, 1);
      }
      break;
    }
    case ART.PASTURE:
      if (onHill) break;
      flat("pasture", "", vary(110, 8));
      if (near && h(111) < 0.22) up("barn", "", vary(112, 4), (h(113) - 0.5) * 0.7, 0.1 + (h(114) - 0.5) * 0.5, 0.9);
      break;
    case ART.WETLAND:
      if (!onHill) flat("marsh", "", vary(120, 8));
      break;
    case ART.URBAN:
      // Suburbs (render/art/city.js SUBURB_ART): lawn, winding roads and cul-de-sacs, houses and tree clumps.
      if (!onHill) {
        flat("suburbGround", "", vary(130, 8));
        up("suburbBuild", "", vary(130, 8), 0, 0, 1, 0);
      } else if (near) onTops(1, 132, (px, py, z) => up("suburbBuild", "small", vary(130, 8), px, py + 0.1, 0.7, z));
      break;
    case ART.ICE:
      if (!onHill) flat("ice", "", vary(140, 6));
      break;
    case ART.BARREN:
      if (!onHill) {
        flat("cracks", "", vary(150, 6));
        spots(near ? (close ? 4 : 3) : 1, 160).forEach(([px, py], k) => up("rocks", "", vary(170 + k, 6), px, py, 0.9 + h(180 + k) * 0.3));
      } else onTops(near ? 2 : 1, 160, (px, py, z, k) => up("rocks", "", vary(170 + k, 6), px, py, 0.8 + h(180 + k) * 0.3, z));
      break;
    case ART.SCRUB: {
      if (onHill) {
        // The hill sprite already carries sage; add a bush or a boulder up close.
        if (near) onTops(close ? 3 : 2, 200, (px, py, z, k) => up(h(220 + k) < 0.75 ? "sage" : "rocks", "", vary(240 + k, 6), px, py, 0.8 + h(260 + k) * 0.3, z));
        break;
      }
      const low = elev < 800;
      const n = lod === "mid" ? 3 : lod === "near" ? 5 : 8;
      if (low && h(190) < 0.35) up("dune", "", vary(191, 6), (h(192) - 0.5) * 0.3, 0.3 + (h(193) - 0.5) * 0.3, 1);
      spots(n, 200).forEach(([px, py], k) => {
        const t = h(220 + k);
        const kind = low && t < 0.3 ? "cactus" : t < 0.82 ? "sage" : "rocks";
        up(kind, "", vary(240 + k, 6), px, py, 0.85 + h(260 + k) * 0.3);
      });
      break;
    }
    case ART.GRASS: {
      if (onHill) {
        if (near) onTops(close ? 3 : 2, 280, (px, py, z, k) => up("tuft", close && k === 0 ? "flowers" : "", vary(290 + k, 6), px, py, 0.85 + h(300 + k) * 0.2, z));
        break;
      }
      // A meadow underlay (grass strokes, wildflower patches, a few stones), then tufts in little groups.
      if (near) flat("meadow", close ? "c" : "n", vary(270, 6));
      const groups = lod === "mid" ? 2 : lod === "near" ? 3 : 5;
      spots(groups, 280).forEach(([px, py], k) => {
        const m = lod === "mid" ? 1 : 1 + (h(310 + k) < 0.6) + (close && h(312 + k) < 0.5);
        for (let q = 0; q < m; q++) {
          const ox = q ? (h(320 + k * 3 + q) - 0.5) * 0.2 : 0, oy = q ? (h(340 + k * 3 + q) - 0.3) * 0.1 : 0;
          up("tuft", close && (k + q) % 3 === 0 ? "flowers" : "", vary(290 + k * 3 + q, 6), px + ox, py + oy, (q ? 0.72 : 0.92) + h(300 + k) * 0.2);
        }
      });
      break;
    }
    default:
      break;
  }

  // Scattered trees in non-forest cells (woodlots, hedgerows, riparian strips).
  if (forestPct >= 20 && au) {
    if (onHill) onTops(near && forestPct >= 30 ? 2 : 1, 410, (px, py, z, k) => up("tree", "euc", vary(410 + k, 6), px, py + 0.04, 0.7 + h(430 + k) * 0.15, z));
    else spots(near ? Math.min(3, Math.round(forestPct / 18)) : 1, 400, 7).forEach(([px, py], k) => up("tree", "euc", vary(420 + k, 6), px, py, 0.8 + h(440 + k) * 0.25));
  } else if (forestPct >= 20) {
    const kind = cv === ART.SCRUB || elev > 1500 ? "conif" : "decid";
    if (onHill) {
      onTops(near && forestPct >= 30 ? 2 : 1, 410, (px, py, z, k) => up("clump", kind === "conif" ? "conif" : "mixed", vary(410 + k, 8), px, py + 0.04, 0.55 + h(430 + k) * 0.12, z));
    } else {
      const n = near ? Math.min(3, Math.round(forestPct / 18)) : 1;
      spots(n, 400, 7).forEach(([px, py], k) => up("tree", kind, vary(420 + k, 6), px, py, 0.8 + h(440 + k) * 0.25));
    }
  }
}

// --- Australian cover plans -----------------------------------------------------------------------------------------

/** Salt lakes and red desert (all zooms): one whole-hex ground sprite, plus spinifex or stones up close. */
function planAUGround(c, { flat, spots, onTops, onHill, close }) {
  const { w, i, h, vary, up, cv, near } = c;
  if (cv === ART.SALT_PAN) return; // the lake bed is drawn as one shape per lake (drawSaltPans)
  if (onHill) {
    if (near) onTops(2, 510, (px, py, z, k) => up("rocks", "red", vary(512 + k, 6), px, py, 0.8 + h(514 + k) * 0.3, z));
    return;
  }
  // Dune fields are one world-anchored pattern (drawDuneFields); the other red desert is gibber where it has red
  // desert neighbours, and plain red ground when it stands alone (no isolated "sticker" hexes).
  const dunes = isDuneCell(w, i);
  if (!dunes && redNeighbours(w, i) > 0) flat("gibber", "", vary(502, 6));
  if (near) {
    spots(close ? 3 : 2, 520).forEach(([px, py], k) =>
      up(dunes ? "spinifex" : "rocks", dunes ? "" : "red", vary(530 + k, 6), px, py, 0.7 + h(540 + k) * 0.2));
  }
}

/** Closed and open eucalypt forest (and tropical rainforest) on flat ground. */
function planAUForest(c, { spots, close }) {
  const { w, i, h, vary, up, cv, forestPct, lod } = c;
  const d = forestPct / 100;
  const open = cv === ART.FOREST_OPEN;
  let n = lod === "far" ? (d >= 0.45 ? 1 : 0) : lod === "mid" ? (d >= 0.6 ? 3 : 2) : lod === "near" ? (d >= 0.6 ? 4 : d >= 0.4 ? 3 : 2) : d >= 0.6 ? 5 : 3;
  if (open && lod !== "far") n = Math.max(1, n - 1); // open forest: fewer clumps, ground between them
  const kind = open ? "eucopen" : tropical(w, i) ? "rain" : "eucdense";
  const f = lod === "far" ? 1.3 : 1;
  (CLUMPS[n] || []).forEach(([px, py], k) =>
    up("clump", kind, vary(20 + k, 8), px + (h(30 + k) - 0.5) * 0.1, py + (h(40 + k) - 0.5) * 0.06, f * (0.88 + h(50 + k) * 0.22)));
  if (open && lod !== "far") {
    // Lone trees in the gaps.
    spots(lod === "mid" ? 1 : close ? 4 : 2, 300, 7).forEach(([px, py], k) => up("tree", "euc", vary(60 + k, 6), px, py, 0.8 + h(70 + k) * 0.2));
    if (close) spots(2, 320).forEach(([px, py], k) => up("tuft", "gold", vary(80 + k, 6), px, py, 0.9));
  } else if (close) {
    spots(3, 300, 7).forEach(([px, py], k) => up("tree", kind === "rain" ? "rain" : "euc", vary(60 + k, 6), px, py, 0.8 + h(70 + k) * 0.2));
  }
}

/** AU ground cover at mid zoom and closer. Returns false for kinds the shared (US) art handles: urban, ice, none. */
function planAUCover(c, { flat, spots, onTops, onHill, close }) {
  const { w, i, h, vary, up, cv, elev, lod, near } = c;
  switch (cv) {
    case ART.SAVANNA: {
      // Lone eucalypts well apart on golden grass; termite mounds up close in the tropics.
      if (onHill) {
        onTops(near ? 3 : 2, 550, (px, py, z, k) => up(k % 2 ? "tuft" : "tree", k % 2 ? "gold" : "euc", vary(552 + k, 6), px, py, k % 2 ? 0.85 : 0.65, z));
        return true;
      }
      const nt = lod === "mid" ? 3 : lod === "near" ? 5 : 6; // STYLE_AU.md §3.3: about 50% more trees than M0
      spots(nt, 560).forEach(([px, py], k) => up("tree", "euc", vary(562 + k, 6), px, py, 0.82 + h(570 + k) * 0.25));
      const ng = lod === "mid" ? 2 : lod === "near" ? 3 : 5;
      spots(ng, 580, 1).forEach(([px, py], k) => up("tuft", "gold", vary(582 + k, 6), px + 0.06, py + 0.05, 0.85 + h(590 + k) * 0.2));
      if (near && (tropical(w, i) || !geoTable(w)) && h(600) < 0.7) {
        spots(close ? 3 : 1, 610, 7).forEach(([px, py], k) => up("termite", "", vary(612 + k, 6), px, py, 0.8 + h(620 + k) * 0.3));
      }
      return true;
    }
    case ART.MALLEE: {
      if (onHill) {
        if (near) onTops(close ? 3 : 2, 630, (px, py, z, k) => up(h(640 + k) < 0.75 ? "mallee" : "rocks", h(640 + k) < 0.75 ? "" : "red", vary(650 + k, 6), px, py, 0.75 + h(660 + k) * 0.25, z));
        return true;
      }
      if (elev < 500 && h(670) < 0.3) up("dune", "red", vary(671, 6), (h(672) - 0.5) * 0.3, 0.3 + (h(673) - 0.5) * 0.3, 1);
      const n = lod === "mid" ? 3 : lod === "near" ? 5 : 8;
      spots(n, 680).forEach(([px, py], k) => {
        const rock = h(690 + k) > 0.86;
        up(rock ? "rocks" : "mallee", rock ? "red" : "", vary(700 + k, 6), px, py, 0.85 + h(710 + k) * 0.3);
      });
      return true;
    }
    case ART.SPINIFEX: {
      // One data class, three regional art variants (STYLE_AU.md §3.3).
      if (c.zone === ZONE.TROPICAL) return planTropicalGrass(c, { spots, onTops, onHill, close });
      if (c.zone === ZONE.TEMPERATE) return planTemperateGrass(c, { flat, spots, onTops, onHill, close });
      if (onHill) {
        if (near) onTops(close ? 3 : 2, 720, (px, py, z, k) => up("spinifex", "", vary(730 + k, 6), px, py, 0.8 + h(740 + k) * 0.2, z));
        return true;
      }
      const n = lod === "mid" ? 3 : lod === "near" ? 5 : 8;
      spots(n, 750).forEach(([px, py], k) => up("spinifex", "", vary(760 + k, 6), px, py, 0.85 + h(770 + k) * 0.3));
      if (near && h(780) < 0.35) up("tree", "euc", vary(781, 6), (h(782) - 0.5) * 0.8, 0.1 + (h(783) - 0.5) * 0.4, 0.75);
      return true;
    }
    case ART.WHEATBELT: {
      // The paddocks are the world-anchored patchwork (drawFields); here: grain silos beside a road.
      if (near && h(790) < 0.35) {
        if (onHill) onTops(1, 795, (px, py, z) => up("silos", "", vary(791, 4), px, py, 0.8, z));
        else up("silos", "", vary(791, 4), (h(792) - 0.5) * 0.7, 0.1 + (h(793) - 0.5) * 0.5, 1);
      }
      return true;
    }
    case ART.WETLAND_AU:
      // Mangroves fringe the hexes that touch the sea (north coast, gulfs); inland wetlands are marsh.
      if (!onHill) flat(onSeaCoast(w, i) ? "mangrove" : "marsh", "", vary(120, 8));
      return true;
    default:
      return false;
  }
}

/** Woody cover of an AU cell in % (pct.forest + half of pct.shrub): how many lone trees its grass art carries. */
function auTreeCover(w, i) {
  return (w.pct?.forest?.[i] || 0) + 0.5 * (w.pct?.shrub?.[i] || 0);
}

/** Tropical tussock savanna (grassland north of ~20°S): gold tussock with lone eucalypts scaled by the woody cover
 *  (mid: 1 tree from 5%, 2 from 15%; near 2–4; close 3–6), termite mounds up close. No spinifex rings. */
function planTropicalGrass(c, { spots, onTops, onHill, close }) {
  const { w, i, h, vary, up, lod, near } = c;
  const tc = auTreeCover(w, i);
  const nTree = lod === "mid" ? (tc >= 15 ? 2 : tc >= 5 ? 1 : 0)
    : lod === "near" ? (tc >= 5 ? 2 + (tc >= 15) + (tc >= 30) : h(800) < 0.4 ? 1 : 0)
    : tc >= 5 ? 3 + (tc >= 10) + (tc >= 20) + (tc >= 35) : 1 + (h(800) < 0.5);
  if (onHill) {
    onTops(Math.max(1, nTree), 802, (px, py, z, k) => up(k === 0 && nTree ? "tree" : "tuft", k === 0 && nTree ? "euc" : "gold", vary(804 + k, 6), px, py, k ? 0.85 : 0.65, z));
    return true;
  }
  spots(nTree, 810).forEach(([px, py], k) => up("tree", "euc", vary(812 + k, 6), px, py, 0.82 + h(820 + k) * 0.25));
  const ng = lod === "mid" ? 2 : lod === "near" ? 3 : 5;
  spots(ng, 830, 1).forEach(([px, py], k) => up("tuft", "gold", vary(832 + k, 6), px + 0.06, py + 0.05, 0.85 + h(840 + k) * 0.2));
  if (near && h(850) < 0.55) spots(close ? 2 : 1, 852, 7).forEach(([px, py], k) => up("termite", "", vary(854 + k, 6), px, py, 0.8 + h(856 + k) * 0.3));
  return true;
}

/** Temperate pasture and tussock (Monaro, the Tasmanian Midlands, the south-west): soft pale tussocks on green-gold
 *  ground and the odd fence line. Never spinifex, never ochre. */
function planTemperateGrass(c, { flat, spots, onTops, onHill, close }) {
  const { h, vary, up, lod, near } = c;
  if (onHill) {
    if (near) onTops(close ? 3 : 2, 860, (px, py, z, k) => up("tuft", "tussock", vary(862 + k, 6), px, py, 0.8 + h(864 + k) * 0.2, z));
    return true;
  }
  if (near && h(870) < 0.4) flat("fence", "", vary(871, 6));
  const n = lod === "mid" ? 2 : lod === "near" ? 4 : 6;
  spots(n, 880).forEach(([px, py], k) => up("tuft", "tussock", vary(882 + k, 6), px, py, 0.8 + h(890 + k) * 0.25));
  return true;
}

/** Mountains and peaks: 1–3 massifs per cell (jittered, rescaled), bridges toward mountain neighbours, foothills. */
function planMountains(c) {
  const { w, i, h, vary, up, cv, elev, desert, isForest, snowy, near, city, lod, bridges } = c;
  const plateau = desert && !snowy && onPlateau(w, i);
  const hf = Math.min(1.14, Math.max(0.82, 0.8 + (elev - 1200) / 6000)); // higher ground, taller peaks
  if (plateau && h(3) < 0.34) {
    // Canyon country: a table mesa, sometimes with a butte standing off it.
    const jx = (h(1) - 0.5) * 0.4, jy = (h(2) - 0.5) * 0.16;
    up("mesa", "mesa", vary(4, NV_MESA), jx, 0.3 + jy, 0.9 + h(5) * 0.25);
    if (h(6) < 0.5) up("mesa", "butte", vary(7, NV_MESA), jx + (h(8) < 0.5 ? -0.62 : 0.64), 0.52 + (h(9) - 0.5) * 0.1, 0.62 + h(10) * 0.2);
  } else if (c.au) {
    planMountainsAU(c, hf);
  } else {
    const style = mtnStyle(c, plateau);
    const basin = desert && !snowy && inGreatBasin(w, i);
    const jx = (h(1) - 0.5) * 0.5, jy = (h(2) - 0.5) * 0.22;
    // Great Basin ranges vary more in size and line up north–south; elsewhere massifs cluster side by side.
    const f0 = basin ? 0.6 + h(5) * 0.55 : 0.8 + h(5) * 0.3;
    up("mtn", style, vary(4, NV_MTN), jx * (basin ? 0.5 : 1), (basin ? 0.02 : 0.26) + jy, f0 * hf);
    const extra = lod === "far" ? 0 : h(8) < 0.3 ? 0 : h(8) < 0.78 ? 1 : 2;
    const side = h(9) < 0.5 ? -1 : 1;
    for (let k = 0; k < extra; k++) {
      const sd = k ? -side : side;
      const ex = basin ? jx * 0.5 + (h(10 + k) - 0.5) * 0.3 : jx * 0.4 + sd * (0.45 + h(10 + k) * 0.2);
      const ey = basin ? (k ? -0.42 : 0.52) + (h(12 + k) - 0.5) * 0.1
        : k ? 0.5 + (h(12 + k) - 0.5) * 0.1 : 0.02 + (h(12 + k) - 0.5) * 0.14;
      up("mtn", style, vary(16 + k, NV_MTN), ex, ey, (basin ? 0.4 + h(14 + k) * 0.35 : 0.5 + h(14 + k) * 0.22) * hf);
    }
    for (let d = 0; d < (bridges ? 3 : 0); d++) {
      const j = w.grid.neighbour(i, d);
      if (j < 0 || w.water[j] || w.relief[j] < 2 || h(20 + d) > 0.8) continue;
      const [bx, by] = BRIDGE[d];
      up("mtn", style, vary(24 + d, NV_MTN), bx + (h(27 + d) - 0.5) * 0.2, by + 0.2 + (h(30 + d) - 0.5) * 0.1, (0.55 + h(33 + d) * 0.2) * hf);
    }
  }
  // AU tropical savanna ranges keep their lone tree at mid zoom (STYLE_AU.md §3.3: every wooded grassland hex).
  if (c.au && !near && !city && lod === "mid" && cv === ART.SPINIFEX && c.zone === ZONE.TROPICAL && auTreeCover(w, i) >= 5) {
    up("tree", "euc", vary(48, 6), (h(40) - 0.5) * 1.1, 0.62 + h(42) * 0.12, 0.8);
  }
  if (!near || city) return;
  // Foothills: a stand of trees or some sage and boulders at the foot of the range.
  const foot = (k) => [(h(40 + k) - 0.5) * 1.2, 0.6 + h(42 + k) * 0.14];
  if (c.au) {
    if (isForest) {
      const kind = cv === ART.FOREST_OPEN ? "eucopen" : tropical(w, i) ? "rain" : "eucdense";
      for (let k = 0, n = 1 + (h(44) < 0.5); k < n; k++) up("clump", kind, vary(45 + k, 8), ...foot(k), 0.5 + h(47 + k) * 0.15);
    } else if (c.arid) {
      up(cv === ART.MALLEE ? "mallee" : "spinifex", "", vary(45, 6), ...foot(0), 0.9);
      if (h(46) < 0.6) up("rocks", "red", vary(47, 6), ...foot(1), 0.85);
    } else if (desert || cv === ART.SPINIFEX) {
      up(cv === ART.MALLEE ? "mallee" : "tuft", cv === ART.MALLEE ? "" : "tussock", vary(45, 6), ...foot(0), 0.9);
      if (h(46) < 0.5) up("rocks", "", vary(47, 6), ...foot(1), 0.85);
    }
  } else if (isForest) {
    const kind = snowy ? "conifsnow" : cv === ART.DECIDUOUS ? "mixed" : "conif";
    for (let k = 0, n = 1 + (h(44) < 0.5); k < n; k++) up("clump", kind, vary(45 + k, 8), ...foot(k), 0.5 + h(47 + k) * 0.15);
  } else if (desert) {
    up("sage", "", vary(45, 6), ...foot(0), 0.9);
    if (h(46) < 0.6) up("rocks", "", vary(47, 6), ...foot(1), 0.85);
  }
}

function mtnStyle({ alpine, cv, desert, snowy, isForest, au, arid, zone }, plateau) {
  if (au) {
    // Australia (STYLE_AU.md §3.4–3.5): red-ochre ranges only on arid covers outside the temperate zone (MacDonnell,
    // Flinders, Hamersley); eucalypt-clad or grey-rock ranges elsewhere (Great Dividing Range, Snowy Mountains,
    // Tasmania), with a light snow dusting (never the full alpine cap) on the Alps and the Tasmanian highlands.
    const green = isForest || cv === ART.SAVANNA || cv === ART.WHEATBELT || cv === ART.WETLAND_AU || (cv === ART.SPINIFEX && zone === ZONE.TEMPERATE);
    if (snowy) return green ? "eucdust" : "rockdust";
    if (arid) return "ochre";
    return green ? "greeneuc" : "rock";
  }
  if (alpine) return snowy ? "peak" : "arid";
  if (desert) return snowy ? "rocksnow" : plateau ? "desert" : "arid";
  if (isForest || cv === ART.GRASS || cv === ART.PASTURE || cv === ART.CROP || cv === ART.WETLAND) return snowy ? "greensnow" : "green";
  return snowy ? "rocksnow" : "rock";
}

/** AU mountains: a main massif, 0–2 more strung along the local ridge axis, and bridges only toward mountain
 *  neighbours that lie along that axis, so ranges read as chains running the way the real ones do. */
function planMountainsAU(c, hf) {
  const { w, i, h, vary, up, lod, bridges } = c;
  const style = mtnStyle(c, false);
  const axis = ridgeAxisAU(w, i);
  const jx = (h(1) - 0.5) * 0.3, jy = (h(2) - 0.5) * 0.16;
  up("mtn", style, vary(4, NV_MTN), jx, 0.24 + jy, (0.8 + h(5) * 0.3) * hf);
  const extra = lod === "far" ? 0 : h(8) < 0.3 ? 0 : h(8) < 0.78 ? 1 : 2;
  const side = h(9) < 0.5 ? -1 : 1;
  for (let k = 0; k < extra; k++) {
    const t = (k ? -side : side) * (0.5 + h(10 + k) * 0.18);
    up("mtn", style, vary(16 + k, NV_MTN), jx + axis[0] * t, 0.24 + jy + axis[1] * t * 0.8, (0.5 + h(14 + k) * 0.22) * hf);
  }
  for (let d = 0; d < (bridges ? 3 : 0); d++) {
    const j = w.grid.neighbour(i, d);
    if (j < 0 || w.water[j] || w.relief[j] < 2 || h(20 + d) > 0.85 || !alongAxis(axis, d)) continue;
    const [bx, by] = BRIDGE[d];
    up("mtn", style, vary(24 + d, NV_MTN), bx + (h(27 + d) - 0.5) * 0.2, by + 0.2 + (h(30 + d) - 0.5) * 0.1, (0.55 + h(33 + d) * 0.2) * hf);
  }
}

/** True when bridge direction d (0 E, 1 SE, 2 SW) runs within ~53° of the ridge axis. */
function alongAxis(axis, d) {
  const [bx, by] = BRIDGE[d];
  const l = Math.hypot(bx, by);
  return Math.abs((bx * axis[0] + by * axis[1]) / l) >= 0.6;
}

// AU ridge axis per cell (STYLE_AU.md §3.5, task T7): the major axis of the relief ≥ 1 cells within 2 rings (PCA of
// their centres, mountains counted twice), when that cloud is clearly elongated; else across the smoothed elevation
// gradient; else the NNE trend of the Great Dividing Range. Unit vector in map km (x east, y south). Cached per world.
const ridgeAxes = new WeakMap();
function ridgeAxisAU(w, i) {
  let t = ridgeAxes.get(w);
  if (!t) ridgeAxes.set(w, (t = new Float32Array(w.grid.size * 2).fill(NaN)));
  if (Number.isNaN(t[2 * i])) {
    const [ax, ay] = computeRidgeAxis(w, i);
    t[2 * i] = ax;
    t[2 * i + 1] = ay;
  }
  return [t[2 * i], t[2 * i + 1]];
}

function computeRidgeAxis(w, i) {
  const { grid } = w;
  const seen = new Set([i]);
  let ring = [i];
  const pts = [];
  const take = (c) => {
    if (w.water[c] || w.relief[c] < 1) return;
    const wt = w.relief[c] >= 2 ? 2 : 1;
    pts.push([grid.cx(c), grid.cy(c), wt]);
  };
  take(i);
  for (let r = 0; r < 2; r++) {
    const next = [];
    for (const c of ring) {
      for (let d = 0; d < 6; d++) {
        const j = grid.neighbour(c, d);
        if (j < 0 || seen.has(j)) continue;
        seen.add(j);
        next.push(j);
        take(j);
      }
    }
    ring = next;
  }
  let sw = 0, mx = 0, my = 0;
  for (const [x, y, wt] of pts) { sw += wt; mx += x * wt; my += y * wt; }
  if (pts.length >= 4) {
    mx /= sw; my /= sw;
    let vxx = 0, vyy = 0, vxy = 0;
    for (const [x, y, wt] of pts) { vxx += wt * (x - mx) ** 2; vyy += wt * (y - my) ** 2; vxy += wt * (x - mx) * (y - my); }
    const tr = vxx + vyy, det = vxx * vyy - vxy * vxy;
    const disc = Math.sqrt(Math.max(0, (tr * tr) / 4 - det));
    const l1 = tr / 2 + disc, l2 = Math.max(tr / 2 - disc, 1e-6);
    if (l1 / l2 > 1.5) {
      const ang = 0.5 * Math.atan2(2 * vxy, vxx - vyy);
      return normAxis(Math.cos(ang), Math.sin(ang));
    }
  }
  // Fallback: across the elevation gradient (smoothed over the cell and its ring).
  const e = w.raw.elev;
  const grad = (c) => {
    const z = e[c];
    const E = (d) => {
      const j = grid.neighbour(c, d);
      return j < 0 || w.water[j] ? z : e[j];
    };
    return [(E(0) - E(3)) / (2 * grid.W), (E(1) + E(2) - E(4) - E(5)) / (6 * grid.R)];
  };
  let [gx, gy] = grad(i);
  for (let d = 0; d < 6; d++) {
    const j = grid.neighbour(i, d);
    if (j < 0 || w.water[j]) continue;
    const [qx, qy] = grad(j);
    gx += qx * 0.5;
    gy += qy * 0.5;
  }
  if (Math.hypot(gx, gy) > 0.5) return normAxis(-gy, gx);
  return normAxis(0.34, -0.94); // NNE
}

/** Unit axis with a fixed sign (pointing east, or north when it runs exactly north–south). */
function normAxis(x, y) {
  const l = Math.hypot(x, y) || 1;
  x /= l; y /= l;
  return x < -1e-6 || (Math.abs(x) <= 1e-6 && y > 0) ? [-x, -y] : [x, y];
}

/** Hills: forest ridges, plateau buttes, or 1–3 cover-tinted mounds plus bridges. Returns the spots on top. */
function planHills(c) {
  const { w, i, h, vary, up, cv, desert, isForest, forestPct, lod, bridges } = c;
  const tops = [];
  if (isForest ? forestPct >= 20 : forestPct >= 40) {
    planWoodedHills(c);
    tops.ridge = true;
    return tops;
  }
  if (desert && onPlateau(w, i) && h(3) < 0.34) {
    up("mesa", "butte", vary(4, NV_MESA), (h(1) - 0.5) * 0.4, 0.3 + (h(2) - 0.5) * 0.16, 0.72 + h(5) * 0.25);
    return tops;
  }
  const tone = hillTone(w, i, cv);
  const mound = (v, px, py, f) => {
    up("hill", tone, v, px, py, f, py);
    tops.push([px - 0.04 * f, py - 0.17 * f, py, 0.34 * f]);
  };
  const jx = (h(1) - 0.5) * 0.5, jy = (h(2) - 0.5) * 0.22;
  const extra = lod === "far" ? 0 : h(8) < 0.35 ? 0 : h(8) < 0.8 ? 1 : 2;
  const side = h(9) < 0.5 ? -1 : 1;
  const axis = c.au ? ridgeAxisAU(w, i) : null;
  if (axis) {
    // AU: the mounds string along the local ridge axis (STYLE_AU.md §3.5); sprites stay upright.
    mound(vary(4, NV_HILL), jx * 0.5, 0.2 + jy * 0.5, 0.85 + h(5) * 0.3);
    for (let k = 0; k < extra; k++) {
      const t = (k ? -side : side) * (0.48 + h(10 + k) * 0.16);
      mound(vary(16 + k, NV_HILL), jx * 0.5 + axis[0] * t, 0.2 + axis[1] * t * 0.8 + (h(12 + k) - 0.5) * 0.06, 0.55 + h(14 + k) * 0.25);
    }
  } else {
    mound(vary(4, NV_HILL), jx, 0.22 + jy, 0.85 + h(5) * 0.3);
    for (let k = 0; k < extra; k++) {
      const sd = k ? -side : side;
      mound(vary(16 + k, NV_HILL), jx * 0.4 + sd * (0.46 + h(10 + k) * 0.16), k ? 0.5 + (h(12 + k) - 0.5) * 0.1 : -0.06 + (h(12 + k) - 0.5) * 0.12, 0.55 + h(14 + k) * 0.25);
    }
  }
  for (let d = 0; d < (bridges ? 3 : 0); d++) {
    const j = w.grid.neighbour(i, d);
    if (j < 0 || w.water[j] || w.relief[j] < 1 || h(20 + d) > 0.65) continue;
    if (axis && !alongAxis(axis, d)) continue;
    const [bx, by] = BRIDGE[d];
    const py = by + 0.15 + (h(30 + d) - 0.5) * 0.1;
    up("hill", tone, vary(24 + d, NV_HILL), bx + (h(27 + d) - 0.5) * 0.2, py, 0.5 + h(33 + d) * 0.2, py);
  }
  return tops;
}

/**
 * Wooded hills: 1–3 earthy hill mounds strung along the local ridge direction (so the Appalachian Valley-and-Ridge
 * still runs SW–NE), then individual trees scattered over their crests and flanks, depth-sorted with them. Each
 * cell varies the count, size, spacing and tilt, so ranges never look stamped.
 */
function planWoodedHills(c) {
  const { w, i, h, vary, up, cv, elev, isForest, forestPct, lod, bridges } = c;
  const conif = cv === ART.EVERGREEN || (!isForest && (cv === ART.SCRUB || elev > 1500));
  const mixed = cv === ART.MIXED;
  const auKind = c.au ? (cv === ART.FOREST_CLOSED && tropical(w, i) ? "rain" : "euc") : null; // AU: eucalypts
  const base = artCoverColor(w, i) || [96, 120, 64];
  const tone = `${hillKind(w, i, cv)}.${mix(base, [134, 124, 78], 0.5).map((q) => q | 0).join(".")}`;
  // AU: the local ridge axis from the data (ridgeAxisAU); US: the bucketed Appalachian-biased direction.
  const ang = (c.au ? Math.atan2(...ridgeAxisAU(w, i).reverse()) : RIDGE_ANG[ridgeAngle(w, i)]) + (h(7) - 0.5) * 0.35; // ±10° of tilt per cell
  const ux = Math.cos(ang), uy = Math.sin(ang);
  const n = lod === "far" ? 1 : h(8) < 0.28 ? 1 : h(8) < 0.8 ? 2 : 3;
  const spread = 0.62 + h(9) * 0.3;
  const mounds = [];
  for (let k = 0; k < n; k++) {
    const t = n === 1 ? (h(11) - 0.5) * 0.2 : (k / (n - 1) - 0.5) * spread + (h(11 + k) - 0.5) * 0.12;
    const f = (n === 1 ? 1.15 : k === 1 || (n === 2 && k === 0) ? 1.0 : 0.8) + h(14 + k) * 0.22;
    const px = ux * t + (h(17 + k) - 0.5) * 0.1, py = 0.16 + uy * t * 0.7 + (h(20 + k) - 0.5) * 0.1;
    up("hill", tone, vary(24 + k, NV_HILL), px, py, f, py);
    mounds.push([px, py, f]);
  }
  for (let d = 0; d < (bridges && lod !== "far" ? 3 : 0); d++) {
    const j = w.grid.neighbour(i, d);
    if (j < 0 || w.water[j] || w.relief[j] !== 1 || h(30 + d) > 0.55) continue;
    const [bx, by] = BRIDGE[d];
    const py = by + 0.15 + (h(33 + d) - 0.5) * 0.1, f = 0.48 + h(36 + d) * 0.18;
    up("hill", tone, vary(39 + d, NV_HILL), bx + (h(42 + d) - 0.5) * 0.2, py, f, py);
    mounds.push([bx, py, f]);
  }
  // Trees: more where the forest is denser and the zoom closer; each stands on a mound's profile.
  const dens = Math.max(0.45, Math.min(1, forestPct / 75));
  const total = Math.round((lod === "far" ? 4 : lod === "mid" ? 8 : lod === "near" ? 11 : 15) * dens);
  for (let k = 0; k < total; k++) {
    const [mx, my, f] = mounds[k % Math.min(mounds.length, n + 1)];
    const u = (h(100 + k) - 0.5) * 1.8; // -0.9 … 0.9 across the mound
    const hh = 0.26 * f * Math.max(0, 1 - u * u * 0.95);
    const tx = mx + u * 0.46 * f - 0.03 * f, ty = my - hh * (0.2 + h(120 + k) * 0.75);
    const kind = auKind || (conif || (mixed && h(140 + k) < 0.5) ? "conif" : "decid");
    const ts =(0.46 + h(160 + k) * 0.16) * (0.7 + 0.3 * f);
    up("tree", kind, vary(180 + k, 6), tx, ty, ts, my + 0.001 + (ty - my + 0.3) * 0.01);
  }
  // A few trees on the flat around the foot, so the hill stands in woods rather than on a lawn.
  if (lod !== "far") {
    for (let k = 0, m = lod === "mid" ? 2 : 4; k < m; k++) {
      const tx = (h(200 + k) - 0.5) * 1.3, ty = 0.42 + h(210 + k) * 0.22;
      const kind = auKind || (conif || (mixed && h(220 + k) < 0.5) ? "conif" : "decid");
      up("tree", kind, vary(230 + k, 6), tx, ty, 0.6 + h(240 + k) * 0.2);
    }
  }
}

/** Ridge direction bucket: across the local elevation gradient, pulled toward SW–NE where the slope is gentle. */
function ridgeAngle(w, i) {
  const { grid } = w, e = w.raw.elev;
  // Elevation gradient (m per km, x east / y south) at a cell; smoothed over the cell and its ring so one noisy
  // neighbour cannot swing the direction and neighbouring ridges stay parallel.
  const grad = (c) => {
    const z = e[c];
    const E = (d) => {
      const j = grid.neighbour(c, d);
      return j < 0 || w.water[j] ? z : e[j];
    };
    return [(E(0) - E(3)) / (2 * grid.W), (E(1) + E(2) - E(4) - E(5)) / (6 * grid.R)]; // rows are 1.5 R apart
  };
  let [gx, gy] = grad(i);
  for (let d = 0; d < 6; d++) {
    const j = grid.neighbour(i, d);
    if (j < 0 || w.water[j]) continue;
    const [jx, jy] = grad(j);
    gx += jx * 0.5;
    gy += jy * 0.5;
  }
  gx /= 4;
  gy /= 4;
  const bias = isAU(w) ? RIDGE_BIAS_AU : RIDGE_BIAS;
  const bx = Math.cos(bias), by = Math.sin(bias);
  let ax = -gy, ay = gx * 0.62; // across the gradient, foreshortened like the art
  const m = Math.hypot(ax, ay);
  let vx = bx, vy = by;
  if (m > 1e-6) {
    if (ax * bx + ay * by < 0) (ax = -ax), (ay = -ay);
    const wgt = Math.min(0.65, Math.hypot(gx, gy) / 8);
    vx = bx * (1 - wgt) + (ax / m) * wgt;
    vy = by * (1 - wgt) + (ay / m) * wgt;
  }
  const ang = Math.atan2(vy, vx) + (hash01(i, 77) - 0.5) * 0.1;
  let best = 0;
  for (let k = 1; k < RIDGE_ANG.length; k++) if (Math.abs(RIDGE_ANG[k] - ang) < Math.abs(RIDGE_ANG[best] - ang)) best = k;
  return best;
}

/** The kind a hill's palette is pulled by (hillPalette): temperate AU grassland is pasture, not dry spinifex. */
function hillKind(w, i, cv) {
  return isAU(w) && cv === ART.SPINIFEX && zoneOf(w, i) === ZONE.TEMPERATE ? ART.SAVANNA : cv;
}

/** Hill tint key: the cover's own colour, so hills sit naturally on their tile. */
function hillTone(w, i, cv) {
  const c = artCoverColor(w, i) || (cv === ART.NONE ? [138, 136, 110] : [150, 160, 100]);
  return `${hillKind(w, i, cv)}.${c.map((v) => v | 0).join(".")}`;
}

// --- sprite registry ----------------------------------------------------------------------------------------------

// Boxes are in R units around the stamp's anchor (base point for upright art, hex centre for ground art).
const HEX_BOX = { x0: -0.92, y0: -1.02, x1: 0.92, y1: 1.02 };
const SPRITES = {
  clump: { box: { x0: -0.54, y0: -0.76, x1: 0.7, y1: 0.18 }, paint: paintClump },
  tree: { box: { x0: -0.2, y0: -0.6, x1: 0.32, y1: 0.1 }, paint: paintTree },
  mtn: { box: { x0: -1.0, y0: -1.46, x1: 1.12, y1: 0.26 }, paint: paintMountain },
  mesa: { box: { x0: -1.02, y0: -0.8, x1: 1.08, y1: 0.24 }, paint: paintMesa },
  hill: { box: { x0: -0.76, y0: -0.5, x1: 0.94, y1: 0.2 }, paint: paintHill },
  ridge: { box: { x0: -1.2, y0: -1.02, x1: 1.3, y1: 1.16 }, paint: paintRidge },
  tuft: { box: { x0: -0.17, y0: -0.26, x1: 0.2, y1: 0.06 }, paint: paintTuft },
  sage: { box: { x0: -0.17, y0: -0.17, x1: 0.26, y1: 0.07 }, paint: paintSage },
  cactus: { box: { x0: -0.1, y0: -0.32, x1: 0.2, y1: 0.06 }, paint: paintCactus },
  rocks: { box: { x0: -0.22, y0: -0.2, x1: 0.32, y1: 0.07 }, paint: paintRocks },
  dune: { box: { x0: -0.46, y0: -0.2, x1: 0.6, y1: 0.12 }, paint: paintDune },
  barn: { box: { x0: -0.3, y0: -0.36, x1: 0.42, y1: 0.09 }, paint: paintBarn },
  pivot: { box: { x0: -0.38, y0: -0.38, x1: 0.42, y1: 0.4 }, paint: paintPivot },
  pasture: { box: HEX_BOX, paint: paintPasture },
  meadow: { box: HEX_BOX, paint: paintMeadow },
  marsh: { box: HEX_BOX, paint: paintMarsh },
  suburbGround: SUBURB_ART.ground,
  suburbBuild: SUBURB_ART.build,
  ice: { box: HEX_BOX, paint: paintIce },
  cracks: { box: HEX_BOX, paint: paintCracks },
  // Australia
  mallee: { box: { x0: -0.2, y0: -0.27, x1: 0.3, y1: 0.07 }, paint: paintMallee },
  spinifex: { box: { x0: -0.3, y0: -0.18, x1: 0.36, y1: 0.08 }, paint: paintSpinifex },
  termite: { box: { x0: -0.1, y0: -0.36, x1: 0.2, y1: 0.06 }, paint: paintTermite },
  silos: { box: { x0: -0.3, y0: -0.44, x1: 0.44, y1: 0.09 }, paint: paintSilos },
  gibber: { box: HEX_BOX, paint: paintGibber },
  mangrove: { box: HEX_BOX, paint: paintMangrove },
  fence: { box: HEX_BOX, paint: paintFence },
};

const TUFT_GREEN = ["#3f5a22", "#6f9238", "#a8c660"];
const TUFT_GOLD = ["#7a5f22", "#c39a42", "#ecd07a"]; // savanna and open-forest grass, cured gold
const TUFT_TUSSOCK = ["#8f9450", "#c8c088", "#e2dcae"]; // temperate tussock grass (STYLE_AU.md §2.2), pale straw-green
const DUNE_PALE = ["#f2e1b0", "#d3b37a", "#a27c4a", "#c29d66"]; // lit crest, lit foot, slip face, slip foot
const DUNE_RED = ["#e79a62", "#c4683a", "#8a3e1e", "#a85530"];

function sprite(env, name, arg, v) {
  const key = `terrain:${name}:${arg}:${v}`;
  let spr = env.memo.get(key);
  if (!spr) {
    const def = SPRITES[name];
    spr = getSprite(key, env.upx, def.box, (g, upx) => def.paint(g, upx, v, arg));
    env.memo.set(key, spr);
  }
  return spr;
}

// --- painting helpers (all in R units; px = one device pixel) -------------------------------------------------------


function softShadow(g, x, y, rx, ry, a) {
  g.save();
  g.translate(x, y);
  g.scale(1, ry / rx);
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, rx);
  gr.addColorStop(0, `rgba(12,16,6,${a})`);
  gr.addColorStop(0.55, `rgba(12,16,6,${a * 0.55})`);
  gr.addColorStop(1, "rgba(12,16,6,0)");
  g.fillStyle = gr;
  g.beginPath();
  g.arc(0, 0, rx, 0, TAU);
  g.fill();
  g.restore();
}

function hexClip(g, f) {
  g.beginPath();
  for (let k = 0; k < 6; k++) {
    const a = ((60 * k - 30) * Math.PI) / 180;
    k ? g.lineTo(Math.cos(a) * f, Math.sin(a) * f) : g.moveTo(Math.cos(a) * f, Math.sin(a) * f);
  }
  g.closePath();
  g.clip();
}

function poly(g, pts) {
  g.beginPath();
  pts.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
}

/** A smooth irregular closed blob (quadratic curves through edge midpoints). */
function blobPath(g, x, y, rx, ry, r, n = 9, wob = 0.3) {
  const pts = [];
  for (let k = 0; k < n; k++) {
    const a = (k / n) * TAU, f = 1 - wob / 2 + r() * wob;
    pts.push([x + Math.cos(a) * rx * f, y + Math.sin(a) * ry * f]);
  }
  g.beginPath();
  const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  const m0 = mid(pts[n - 1], pts[0]);
  g.moveTo(m0[0], m0[1]);
  for (let k = 0; k < n; k++) {
    const p = pts[k], m = mid(p, pts[(k + 1) % n]);
    g.quadraticCurveTo(p[0], p[1], m[0], m[1]);
  }
  g.closePath();
}

// --- trees -------------------------------------------------------------------------------------------------------

const DECID = [
  { deep: "#203a17", dark: "#2f5220", mid: "#4f7d2e", light: "#80ab49", hi: "#bcd77d" },
  { deep: "#2a3f16", dark: "#3e5c22", mid: "#678c34", light: "#9bbd55", hi: "#d2e391" },
  { deep: "#1b3416", dark: "#2a4a1f", mid: "#3f6b2c", light: "#6b9a43", hi: "#a6c873" },
  { deep: "#3a3412", dark: "#5c5420", mid: "#8c8132", light: "#bfa54a", hi: "#e7cf82" },
  { deep: "#3c2410", dark: "#6a3c1a", mid: "#a35c2a", light: "#cf8a3e", hi: "#efc27a" },
];
const CONIF = [
  { deep: "#0d2318", dark: "#163423", mid: "#25523a", light: "#3e7650", hi: "#6e9e6e" },
  { deep: "#10281a", dark: "#1b3a26", mid: "#2f5f3a", light: "#4d8455", hi: "#82b078" },
  { deep: "#0c2420", dark: "#132e28", mid: "#1f4a3f", light: "#356c5a", hi: "#629682" },
];

/** Deciduous tree with its base at (x, y) and height h: trunk, a canopy of shaded lobes, highlight dabs. */
function decidTree(g, x, y, h, pal, px, shadow = true) {
  if (shadow) softShadow(g, x + h * 0.24, y - h * 0.01, h * 0.42, h * 0.13, 0.34);
  g.fillStyle = "#4a3622";
  g.fillRect(x - h * 0.035, y - h * 0.42, h * 0.07, h * 0.42);
  g.fillStyle = "#2a1e12";
  g.fillRect(x + h * 0.005, y - h * 0.42, h * 0.03, h * 0.42);
  const r = h * 0.3, cx = x, cy = y - h * 0.64;
  const lobes = [[-0.5, 0.18, 0.72], [0.52, 0.22, 0.7], [0.02, -0.42, 0.78], [-0.22, 0.4, 0.66], [0.28, 0.42, 0.64], [0, 0.02, 0.9]];
  const body = (grow) => {
    g.beginPath();
    for (const [dx, dy, f] of lobes) {
      g.moveTo(cx + dx * r + f * r + grow, cy + dy * r);
      g.arc(cx + dx * r, cy + dy * r, f * r + grow, 0, TAU);
    }
  };
  body(px * 1.1);
  g.fillStyle = "rgba(18,28,10,.8)";
  g.fill();
  body(0);
  g.fillStyle = pal.dark;
  g.fill();
  // Lobes back to front, each lit from the upper left; lobes on the lit side are brighter.
  for (const [dx, dy, f] of [...lobes].sort((p, q) => p[1] - q[1])) {
    const lx = cx + dx * r, ly = cy + dy * r, lr = f * r;
    const gr = g.createRadialGradient(lx - lr * 0.4, ly - lr * 0.45, lr * 0.05, lx, ly, lr * 1.05);
    const lit = dx + dy < -0.2;
    gr.addColorStop(0, lit ? pal.hi : pal.light);
    gr.addColorStop(0.45, lit ? pal.light : pal.mid);
    gr.addColorStop(1, pal.dark);
    g.fillStyle = gr;
    g.beginPath();
    g.arc(lx, ly, lr, 0, TAU);
    g.fill();
  }
  // Dark underside.
  g.save();
  body(0);
  g.clip();
  g.fillStyle = "rgba(10,25,5,.32)";
  g.beginPath();
  g.ellipse(cx + r * 0.25, cy + r * 1.05, r * 1.1, r * 0.55, 0, 0, TAU);
  g.fill();
  g.restore();
  if (h / px > 18) {
    g.fillStyle = pal.hi;
    g.globalAlpha = 0.7;
    for (const [dx, dy, f] of [[-0.45, -0.25, 0.14], [-0.1, -0.7, 0.12], [-0.6, 0.15, 0.1]]) {
      g.beginPath();
      g.arc(cx + dx * r, cy + dy * r, f * r, 0, TAU);
      g.fill();
    }
    g.globalAlpha = 1;
  }
}

/** Conifer with its base at (x, y) and height h: stacked two-tone tiers, optional snow on the tier tops. */
function conifTree(g, x, y, h, pal, px, shadow = true, snow = false) {
  if (shadow) softShadow(g, x + h * 0.26, y, h * 0.34, h * 0.1, 0.34);
  g.fillStyle = "#3a2a1a";
  g.fillRect(x - h * 0.025, y - h * 0.16, h * 0.05, h * 0.16);
  const tiers = 3;
  for (let t = 0; t < tiers; t++) {
    const yb = y - h * (0.1 + t * 0.24);
    const ya = t === tiers - 1 ? y - h : yb - h * (0.42 - t * 0.04);
    const wd = h * (0.25 - t * 0.055);
    const path = () => {
      g.beginPath();
      g.moveTo(x, ya);
      g.quadraticCurveTo(x - wd * 0.3, yb - (yb - ya) * 0.35, x - wd, yb);
      g.lineTo(x - wd * 0.45, yb - h * 0.025);
      g.lineTo(x, yb + h * 0.02);
      g.lineTo(x + wd * 0.45, yb - h * 0.025);
      g.lineTo(x + wd, yb);
      g.quadraticCurveTo(x + wd * 0.3, yb - (yb - ya) * 0.35, x, ya);
      g.closePath();
    };
    path();
    g.strokeStyle = pal.deep;
    g.lineWidth = px * 1.6;
    g.stroke();
    const gr = g.createLinearGradient(x - wd, 0, x + wd, 0);
    gr.addColorStop(0, pal.light);
    gr.addColorStop(0.46, pal.mid);
    gr.addColorStop(0.54, pal.dark);
    gr.addColorStop(1, pal.deep);
    g.fillStyle = gr;
    g.fill();
    if (snow) {
      g.fillStyle = "rgba(245,249,253,.92)";
      g.beginPath();
      g.moveTo(x, ya);
      g.quadraticCurveTo(x - wd * 0.2, ya + (yb - ya) * 0.3, x - wd * 0.55, ya + (yb - ya) * 0.62);
      g.lineTo(x - wd * 0.1, ya + (yb - ya) * 0.45);
      g.lineTo(x + wd * 0.2, ya + (yb - ya) * 0.35);
      g.closePath();
      g.fill();
    }
  }
  if (h / px > 20) {
    g.strokeStyle = pal.hi;
    g.globalAlpha = 0.55;
    g.lineWidth = px;
    g.beginPath();
    g.moveTo(x - h * 0.02, y - h * 0.95);
    g.lineTo(x - h * 0.09, y - h * 0.62);
    g.stroke();
    g.globalAlpha = 1;
  }
}

// --- Australian trees ---------------------------------------------------------------------------------------------

// Eucalypt foliage: blue-green, olive and grey-green (open country), and the darker closed-forest canopy.
const EUC = [
  { deep: "#1d2c22", dark: "#2f4634", mid: "#4f6d4e", light: "#7f9a72", hi: "#b9c9a0" },
  { deep: "#26301c", dark: "#3c4a2a", mid: "#5f7040", light: "#8c9a62", hi: "#c4cc92" },
  { deep: "#1f2a24", dark: "#33453a", mid: "#566e5c", light: "#869c88", hi: "#bccbb6" },
];
const EUC_DENSE = [
  { deep: "#0e1d15", dark: "#183022", mid: "#2b4c36", light: "#4a704e", hi: "#82a479" },
  { deep: "#121f13", dark: "#1f3520", mid: "#355634", light: "#577a4a", hi: "#90ad78" },
];
const RAIN = [
  { deep: "#0d2610", dark: "#18441b", mid: "#2b722a", light: "#56a443", hi: "#a3d577" },
  { deep: "#0f2a16", dark: "#1b4a26", mid: "#2f7a3a", light: "#5ea85a", hi: "#a8d88a" },
];

/**
 * Eucalypt with its base at (x, y) and height h: a trunk (pale "ghost gum" or dark bark) forking into 2–3 limbs,
 * each carrying a flattened, ragged foliage cluster; the gaps between clusters are what reads as a gum tree.
 */
function eucTree(g, x, y, h, pal, px, r, { shadow = true, ghost = false, spread = 1, crown = 1 } = {}) {
  if (shadow) softShadow(g, x + h * 0.26, y - h * 0.01, h * 0.44, h * 0.12, 0.32);
  const bark = ghost ? ["#ece6d6", "#b7ab95"] : ["#6e5a44", "#3e3022"];
  const fork = y - h * (0.32 + r() * 0.08);
  const n = 2 + (r() < 0.6);
  const limbs = [];
  for (let k = 0; k < n; k++) {
    const t = n === 1 ? 0 : k / (n - 1) - 0.5;
    limbs.push([x + t * h * 0.36 * spread + (r() - 0.5) * h * 0.06, y - h * (0.62 + r() * 0.16) + Math.abs(t) * h * 0.12]);
  }
  // Trunk and limbs: a lit left edge over a shaded body.
  const lw = Math.max(px * 1.4, h * 0.06);
  g.lineCap = "round";
  for (const [col, off, wf] of [[bark[1], 0, 1], [bark[0], -lw * 0.22, 0.5]]) {
    g.strokeStyle = col;
    g.lineWidth = lw * wf;
    g.beginPath();
    g.moveTo(x + off, y);
    g.lineTo(x + off, fork);
    for (const [lx, ly] of limbs) {
      g.moveTo(x + off, fork);
      g.quadraticCurveTo(x + off + (lx - x) * 0.3, fork - (fork - ly) * 0.5, lx + off, ly + h * 0.06);
    }
    g.lineWidth = lw * wf;
    g.stroke();
  }
  // Foliage clusters, one per limb plus a crown cluster, back to front.
  const clusters = limbs.map(([lx, ly]) => [lx, ly, h * crown * (0.17 + r() * 0.05), h * crown * (0.1 + r() * 0.03)]);
  clusters.push([x + (r() - 0.5) * h * 0.1, y - h * (0.86 + r() * 0.08), h * crown * (0.15 + r() * 0.04), h * crown * (0.09 + r() * 0.02)]);
  clusters.sort((p, q) => p[1] - q[1]);
  for (const [cx, cy, rx, ry] of clusters) {
    const seed = Math.floor(r() * 1e6);
    blobPath(g, cx, cy, rx + px * 1.1, ry + px * 1.1, rng(seed), 9, 0.45);
    g.fillStyle = css(C(pal.deep), 0.85);
    g.fill();
    blobPath(g, cx, cy, rx, ry, rng(seed), 9, 0.45);
    const gr = g.createRadialGradient(cx - rx * 0.4, cy - ry * 0.55, rx * 0.05, cx, cy, rx * 1.05);
    gr.addColorStop(0, pal.hi);
    gr.addColorStop(0.35, pal.light);
    gr.addColorStop(0.75, pal.mid);
    gr.addColorStop(1, pal.dark);
    g.fillStyle = gr;
    g.fill();
    if (h / px > 22) {
      // Leaf flecks along the lit edge.
      g.fillStyle = css(C(pal.hi), 0.6);
      for (let k = 0; k < 4; k++) {
        const a = Math.PI * (1.05 + r() * 0.6);
        g.beginPath();
        g.arc(cx + Math.cos(a) * rx * 0.7, cy + Math.sin(a) * ry * 0.7, Math.max(px, rx * 0.12), 0, TAU);
        g.fill();
      }
    }
  }
}

/** A fan palm (tropical north): a thin curved trunk and a burst of drooping fronds. */
function palmTree(g, x, y, h, px) {
  softShadow(g, x + h * 0.22, y, h * 0.3, h * 0.08, 0.3);
  const tx = x + h * 0.08, ty = y - h;
  g.strokeStyle = "#6b5638";
  g.lineWidth = Math.max(px * 1.3, h * 0.045);
  g.lineCap = "round";
  g.beginPath();
  g.moveTo(x, y);
  g.quadraticCurveTo(x + h * 0.02, y - h * 0.6, tx, ty);
  g.stroke();
  const fronds = [-2.7, -2.2, -1.75, -1.35, -0.95, -0.45, 0.0];
  for (const [col, lw, dy] of [["#1c4020", 2.2, h * 0.01], ["#4f8f3c", 1.3, 0]]) {
    g.strokeStyle = col;
    g.lineWidth = Math.max(px * lw, h * 0.03 * (lw / 2));
    g.beginPath();
    for (const a of fronds) {
      const len = h * (0.32 + 0.06 * Math.cos(a * 3));
      const ex = tx + Math.cos(a) * len, ey = ty + Math.sin(a) * len * 0.6 + len * 0.35;
      g.moveTo(tx, ty + dy);
      g.quadraticCurveTo(tx + Math.cos(a) * len * 0.6, ty + Math.sin(a) * len * 0.6 + dy, ex, ey + dy);
    }
    g.stroke();
  }
}

/** Clumps of Australian trees: "eucdense" (closed eucalypt forest), "eucopen" (open forest), "rain" (rainforest). */
function paintEucClump(g, upx, v, kind) {
  const r = rng(v * 7919 + kind.length * 131 + 17);
  const px = 1 / upx;
  const open = kind === "eucopen", rain = kind === "rain";
  const n = open ? 3 + Math.floor(r() * 2) : 6 + Math.floor(r() * 3);
  const trees = [];
  for (let k = 0; k < n; k++) {
    const ang = (k / n) * TAU + r() * 0.6;
    const rad = k === 0 ? 0 : 0.6 + r() * 0.4;
    trees.push({
      x: Math.cos(ang) * (open ? 0.4 : 0.32) * rad, y: Math.sin(ang) * (open ? 0.14 : 0.1) * rad,
      h: rain ? 0.36 + r() * 0.12 : open ? 0.42 + r() * 0.1 : 0.44 + r() * 0.12,
      palm: rain && r() < 0.22, seed: Math.floor(r() * 1e6),
      pal: rain ? RAIN[Math.floor(r() * RAIN.length)] : open ? EUC[Math.floor(r() * EUC.length)] : EUC_DENSE[Math.floor(r() * EUC_DENSE.length)],
      ghost: open ? r() < 0.6 : r() < 0.1,
    });
  }
  trees.sort((p, q) => p.y - q.y);
  softShadow(g, 0.14, 0.03, open ? 0.52 : 0.48, 0.15, open ? 0.22 : 0.34);
  for (const t of trees) softShadow(g, t.x + t.h * 0.24, t.y, t.h * 0.36, t.h * 0.1, 0.22);
  for (const t of trees) {
    if (t.palm) palmTree(g, t.x, t.y, t.h * 1.1, px);
    else if (rain) decidTree(g, t.x, t.y, t.h, t.pal, px, false);
    else eucTree(g, t.x, t.y, t.h, t.pal, px, rng(t.seed), { shadow: false, ghost: t.ghost, spread: open ? 1.1 : 0.9, crown: open ? 1 : 1.4 });
  }
}

function paintClump(g, upx, v, kind) {
  if (kind.startsWith("euc") || kind === "rain") return paintEucClump(g, upx, v, kind);
  const r = rng(v * 7919 + kind.length * 131 + 7);
  const px = 1 / upx;
  const n = 5 + Math.floor(r() * 3);
  const trees = [];
  for (let k = 0; k < n; k++) {
    const ang = (k / n) * TAU + r() * 0.6;
    const rad = k === 0 ? 0 : 0.6 + r() * 0.4;
    const conif = kind.startsWith("conif") || (kind === "mixed" && r() < 0.5);
    trees.push({
      x: Math.cos(ang) * 0.3 * rad, y: Math.sin(ang) * 0.1 * rad, conif,
      h: conif ? 0.44 + r() * 0.14 : 0.36 + r() * 0.1,
      pal: conif ? CONIF[Math.floor(r() * CONIF.length)] : DECID[Math.floor(r() * (kind === "mixed" ? 5 : 4))],
    });
  }
  trees.sort((p, q) => p.y - q.y);
  softShadow(g, 0.14, 0.03, 0.46, 0.14, 0.3);
  for (const t of trees) softShadow(g, t.x + t.h * 0.24, t.y, t.h * 0.36, t.h * 0.1, 0.22);
  for (const t of trees) {
    if (t.conif) conifTree(g, t.x, t.y, t.h, t.pal, px, false, kind === "conifsnow");
    else decidTree(g, t.x, t.y, t.h, t.pal, px, false);
  }
}

function paintTree(g, upx, v, kind) {
  const px = 1 / upx;
  if (kind === "euc") eucTree(g, 0, 0, 0.5, EUC[v % EUC.length], px, rng(v * 331 + 5), { ghost: v % 2 === 0 });
  else if (kind === "rain") {
    if (v % 3 === 0) palmTree(g, 0, 0, 0.5, px);
    else decidTree(g, 0, 0, 0.44, RAIN[v % RAIN.length], px);
  } else if (kind === "conif") conifTree(g, 0, 0, 0.5, CONIF[v % CONIF.length], px);
  else decidTree(g, 0, 0, 0.44, DECID[v % 4], px);
}

// --- mountains ---------------------------------------------------------------------------------------------------

// Rock palettes. arid = Great Basin fault-block ranges (grey-brown, sage on the lower slopes, no snow);
// desert = the red rock of the Colorado Plateau (faint bedding only, so nothing reads as a striped pyramid).
const MTN = {
  rock: { lit: "#b9a990", lit2: "#8d7d68", sh: "#5f5246", sh2: "#43392f", line: "#2a2119", snow: 0, h: 0.95 },
  rocksnow: { lit: "#aea89f", lit2: "#837c72", sh: "#5b5752", sh2: "#3d3a37", line: "#24211e", snow: 0.42, h: 1.02 },
  peak: { lit: "#b3aea7", lit2: "#8a847c", sh: "#5c5956", sh2: "#3e3c3a", line: "#211f1d", snow: 0.6, h: 1.24 },
  arid: { lit: "#c3b296", lit2: "#9a876b", sh: "#6b6052", sh2: "#4a4239", line: "#2b241c", snow: 0, h: 0.84, sage: true },
  desert: { lit: "#cf9a6c", lit2: "#a8754e", sh: "#7b4c34", sh2: "#583626", line: "#361f13", snow: 0, h: 0.82, strata: true, sage: true },
  green: { lit: "#a59b85", lit2: "#6c7a4a", sh: "#4f5442", sh2: "#2e3a25", line: "#1d2317", snow: 0, h: 0.9, trees: true },
  // Australia: eucalypt-clad ranges (Great Dividing Range, Tasmania), lower and rounder, gum trees on the slopes;
  // red-ochre quartzite ranges of the arid zone (MacDonnell, Flinders, Hamersley) with spinifex dots.
  greeneuc: { lit: "#a29a80", lit2: "#66784c", sh: "#4c5443", sh2: "#2c3828", line: "#1c2318", snow: 0, h: 0.8, trees: "euc" },
  ochre: { lit: "#d79a66", lit2: "#b06a40", sh: "#7a3f26", sh2: "#55291a", line: "#30160c", snow: 0, h: 0.74, sage: true },
  greensnow: { lit: "#aaa49a", lit2: "#6f7b52", sh: "#55574d", sh2: "#30392a", line: "#1f2219", snow: 0.36, h: 1.02, trees: true },
  // AU snow dusting (STYLE_AU.md §3.4): the upper third only, white #f2f4f6 with blue-grey shade #c8d2dc.
  eucdust: { lit: "#a29a80", lit2: "#66784c", sh: "#4c5443", sh2: "#2c3828", line: "#1c2318", snow: 0.33, h: 0.84, trees: "euc", snowLit: "#f2f4f6", snowSh: "#c8d2dc" },
  rockdust: { lit: "#b9a990", lit2: "#8d7d68", sh: "#5f5246", sh2: "#43392f", line: "#2a2119", snow: 0.33, h: 0.9, snowLit: "#f2f4f6", snowSh: "#c8d2dc" },
};
const HAZE = [150, 170, 190];

/** One massif: a main peak, sometimes a hazy shoulder behind and a low spur in front. Base centre at (0, 0). */
function paintMountain(g, upx, v, style) {
  const S = MTN[style] || MTN.rock;
  const r = rng(v * 104729 + style.length * 977 + 3);
  const px = 1 / upx;
  const H = S.h * (0.9 + r() * 0.16);
  const lean = r() < 0.5 ? -1 : 1;
  const peaks = [];
  if (r() < 0.65) peaks.push({ x: lean * (0.36 + r() * 0.1), h: H * (0.5 + r() * 0.2), wl: 0.34 + r() * 0.06, wr: 0.36 + r() * 0.06, haze: 0.24, y: -0.04 });
  peaks.push({ x: (r() - 0.5) * 0.1, h: H, wl: 0.48 + r() * 0.14, wr: 0.46 + r() * 0.14, haze: 0, y: 0 });
  if (r() < 0.45) peaks.push({ x: -lean * (0.36 + r() * 0.1), h: H * (0.3 + r() * 0.12), wl: 0.26, wr: 0.3, haze: 0, y: 0.07, foot: true });
  softShadow(g, 0.28, 0.04, 0.82, 0.17, 0.38);
  for (const p of peaks) drawPeak(g, p, S, r, px);
  // Scree: darken the lower slopes into the ground.
  g.save();
  g.globalCompositeOperation = "source-atop";
  const gr = g.createLinearGradient(0, -0.3, 0, 0.1);
  gr.addColorStop(0, "rgba(30,22,14,0)");
  gr.addColorStop(1, "rgba(30,22,14,.35)");
  g.fillStyle = gr;
  g.fillRect(-1.3, -0.3, 2.6, 0.6);
  g.restore();
  if (S.sage && upx > 24) {
    // Sparse sagebrush and juniper dots on the lower slopes.
    for (let k = 0, n = 7 + Math.floor(r() * 6); k < n; k++) {
      const x = (r() - 0.5) * 1.05, y = -0.02 - r() * 0.16 * (1 - Math.abs(x));
      const br = Math.max(px * 1.4, 0.014 + r() * 0.01);
      g.fillStyle = "rgba(40,44,24,.55)";
      g.beginPath();
      g.arc(x + br * 0.4, y + br * 0.3, br, 0, TAU);
      g.fill();
      g.fillStyle = k % 3 ? "#7d8656" : "#5f6b45";
      g.beginPath();
      g.arc(x, y, br, 0, TAU);
      g.fill();
    }
  }
  if (S.trees) {
    const n = 5 + Math.floor(r() * 3);
    const ts = [];
    for (let k = 0; k < n; k++) ts.push([(k / (n - 1) - 0.5) * 1.05 + (r() - 0.5) * 0.1, 0.03 + r() * 0.1, 0.17 + r() * 0.09]);
    ts.sort((p, q) => p[1] - q[1]);
    for (const [tx, ty, th] of ts) {
      if (S.trees === "euc") eucTree(g, tx, ty, th * 1.05, EUC_DENSE[Math.floor(r() * EUC_DENSE.length)], px, r, { ghost: r() < 0.3 });
      else conifTree(g, tx, ty, th, CONIF[Math.floor(r() * CONIF.length)], px, true, S.snow > 0 && r() < 0.4);
    }
  }
}

function drawPeak(g, p, S, r, px) {
  const by = p.y, sx = p.x, sy = by - p.h;
  const col = (c) => css(p.haze ? mix(C(c), HAZE, p.haze) : C(c));
  const L = [[sx - p.wl, by]], Rr = [];
  for (const t of [0.28, 0.52, 0.76]) {
    L.push([sx - p.wl * (1 - t) + (r() - 0.5) * 0.05, by - p.h * t + (r() - 0.5) * p.h * 0.1]);
    Rr.push([sx + p.wr * (1 - t) + (r() - 0.5) * 0.05, by - p.h * t + (r() - 0.5) * p.h * 0.1]);
  }
  Rr.reverse(); // summit → base
  const top = [sx, sy];
  const rEnd = sx + p.wr * (0.15 + r() * 0.15);
  const ridge = [top];
  for (const t of [0.22, 0.45, 0.7]) ridge.push([sx + (rEnd - sx) * t + (r() - 0.5) * 0.09, sy + p.h * t]);
  ridge.push([rEnd, by]);
  const lit = [...L, top, ...ridge.slice(1)];
  const shd = [top, ...Rr, [sx + p.wr, by], ...ridge.slice(1).reverse()];
  const sil = [...L, top, ...Rr, [sx + p.wr, by]];

  // Outline under the faces, then the lit and shaded faces.
  g.beginPath();
  sil.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.strokeStyle = S.line;
  g.globalAlpha = p.haze ? 0.45 : 0.8;
  g.lineWidth = px * 2.2;
  g.stroke();
  g.globalAlpha = 1;
  let gr = g.createLinearGradient(sx - p.wl * 0.4, sy, sx - p.wl * 0.2, by);
  gr.addColorStop(0, col(S.lit));
  gr.addColorStop(1, col(S.lit2));
  poly(g, lit);
  g.fillStyle = gr;
  g.fill();
  gr = g.createLinearGradient(sx, sy, sx + p.wr * 0.4, by);
  gr.addColorStop(0, col(S.sh));
  gr.addColorStop(1, col(S.sh2));
  poly(g, shd);
  g.fillStyle = gr;
  g.fill();

  // Strata for desert rock; gullies on both faces.
  if (S.strata) {
    g.save();
    poly(g, sil);
    g.clip();
    for (let yy = sy + p.h * 0.3, k = 0; yy < by - 0.04; yy += 0.09 + r() * 0.05, k++) {
      g.beginPath();
      g.moveTo(sx - p.wl - 0.1, yy);
      g.quadraticCurveTo(sx, yy + (r() - 0.5) * 0.05, sx + p.wr + 0.1, yy + 0.02);
      g.strokeStyle = k % 2 ? "rgba(255,214,160,.13)" : "rgba(90,36,14,.13)";
      g.lineWidth = 0.014;
      g.stroke();
    }
    g.restore();
  }
  g.lineWidth = Math.max(px, 0.012);
  for (let k = 1; k < ridge.length - 1; k++) {
    const [rx, ry] = ridge[k];
    g.beginPath();
    g.moveTo(rx, ry);
    g.quadraticCurveTo(rx - 0.06, ry + 0.08, rx - 0.12 - r() * 0.1, ry + 0.16 + r() * 0.1);
    g.strokeStyle = col(S.sh);
    g.globalAlpha = 0.55;
    g.stroke();
    g.beginPath();
    g.moveTo(rx + 0.02, ry + 0.02);
    g.quadraticCurveTo(rx + 0.08, ry + 0.1, rx + 0.12 + r() * 0.08, ry + 0.18 + r() * 0.08);
    g.strokeStyle = "rgba(255,255,255,.5)";
    g.globalAlpha = 0.28;
    g.stroke();
    g.globalAlpha = 1;
  }

  // Snow cap: everything above a jagged snow line, white on the lit face and blue-grey in shade.
  const snowF = S.snow * (p.foot ? 0 : p.haze ? 0.85 : 1);
  if (snowF > 0) {
    const y0 = sy + p.h * snowF;
    const cap = new Path2D();
    cap.moveTo(sx - p.wl - 0.2, sy - 0.2);
    cap.lineTo(sx + p.wr + 0.2, sy - 0.2);
    cap.lineTo(sx + p.wr + 0.2, y0 - p.h * 0.08);
    const n = 9;
    for (let k = 0; k <= n; k++) {
      const xx = sx + p.wr + 0.1 - ((p.wl + p.wr + 0.2) * k) / n;
      const drip = k % 2 ? p.h * (0.05 + r() * 0.09) : -p.h * (0.02 + r() * 0.04);
      cap.lineTo(xx, y0 + drip - (xx - sx) * 0.12);
    }
    cap.lineTo(sx - p.wl - 0.2, y0);
    cap.closePath();
    for (const [face, color] of [[lit, S.snowLit || "#f6f9fc"], [shd, S.snowSh || "#aebfd4"]]) {
      g.save();
      poly(g, face);
      g.clip();
      g.fillStyle = p.haze ? css(mix(C(color), HAZE, p.haze * 0.6)) : color;
      g.fill(cap);
      g.restore();
    }
  }

  // Sunlit ridge highlight near the summit.
  g.beginPath();
  g.moveTo(L[2][0], L[2][1]);
  g.lineTo(L[3][0], L[3][1]);
  g.lineTo(top[0], top[1]);
  g.strokeStyle = snowF > 0 ? "rgba(255,255,255,.85)" : "rgba(255,240,210,.45)";
  g.lineWidth = Math.max(px * 1.2, 0.012);
  g.stroke();
}

/**
 * Colorado Plateau tablelands. "mesa": a broad table (sometimes with a butte standing off it); "butte": a narrow
 * tower. Both: a flat caprock top, sheer cliffs (lit front face, shaded side face, vertical fluting, a dark caprock
 * lip) standing on a concave talus skirt that fans out onto the ground.
 */
function paintMesa(g, upx, v, kind) {
  const r = rng(v * 331 + kind.length * 17 + 5);
  const px = 1 / upx;
  const butte = kind === "butte";
  const forms = butte
    ? [{ x: (r() - 0.5) * 0.08, tw: 0.1 + r() * 0.04, h: 0.6 + r() * 0.1, y: 0 }]
    : v % 2
      ? [{ x: -0.16, tw: 0.27 + r() * 0.07, h: 0.5 + r() * 0.08, y: 0 }, { x: 0.56, tw: 0.075 + r() * 0.03, h: 0.52 + r() * 0.08, y: 0.07 }]
      : [{ x: (r() - 0.5) * 0.1, tw: 0.3 + r() * 0.08, h: 0.5 + r() * 0.08, y: 0 }];
  softShadow(g, 0.26, 0.05, butte ? 0.42 : 0.72, 0.15, 0.42);
  for (const f of forms) paintTable(g, f, r, px, upx);
}

// Bedding of the cliff, top to bottom: a cream caprock, then rust and ochre sandstone.
const STRATA = [["#efd3a2", "#a88a62"], ["#c8693c", "#7c3820"], ["#d8975a", "#8a5530"], ["#b9583a", "#6e301c"]];

/**
 * A mesa or butte standing on its base line (0 = ground): a sheer banded cliff on top of a broad sloping talus
 * apron, a flat caprock with a ragged lip, lit from the upper left (front face lit, right face in shade).
 */
function paintTable(g, { x, tw, h, y: by }, r, px, upx) {
  const top = by - h, cliffB = by - h * 0.48; // the cliff is the upper half; the talus apron is the lower
  const out = 0.08 + h * 0.42; // how far the apron fans out beyond the cliff foot
  const lean = Math.min(0.02, tw * 0.08); // cliffs lean in slightly toward the top
  const split = x + tw * 0.38; // corner between the lit front and the shaded side
  const d = Math.min(0.055, tw * 0.28); // depth of the flat top seen from above
  const line = Math.max(px * 1.4, 0.009);

  // Talus apron: a concave skirt from the cliff foot out onto the plain.
  const talus = new Path2D();
  talus.moveTo(x - tw - 0.004, cliffB - 0.008);
  talus.bezierCurveTo(x - tw - out * 0.25, cliffB + (by - cliffB) * 0.55, x - tw - out * 0.6, by - 0.004, x - tw - out, by);
  talus.lineTo(x + tw + out * 1.2, by);
  talus.bezierCurveTo(x + tw + out * 0.7, by - 0.004, x + tw + out * 0.3, cliffB + (by - cliffB) * 0.55, x + tw + 0.01, cliffB - 0.008);
  talus.closePath();
  let gr = g.createLinearGradient(0, cliffB, 0, by);
  gr.addColorStop(0, "#a85f3a");
  gr.addColorStop(0.6, "#c48a5c");
  gr.addColorStop(1, "rgba(206,160,112,.0)");
  g.fillStyle = gr;
  g.fill(talus);
  g.save();
  g.clip(talus);
  // shade on the right of the apron, gullies and scree streaks fanning down it
  poly(g, [[split, cliffB - 0.02], [x + tw + out * 0.5, by + 0.02], [x + tw + out * 2, by + 0.02], [x + tw + 0.3, cliffB - 0.02]]);
  g.fillStyle = "rgba(78,32,14,.32)";
  g.fill();
  g.lineWidth = Math.max(px, 0.006);
  for (let k = 0, n = Math.round(tw * 26) + 4; k < n; k++) {
    const sx = x - tw + ((k + 0.5) / n) * tw * 2, ex = sx + (sx - x) * 0.9 + (r() - 0.5) * 0.04;
    g.strokeStyle = k % 2 ? "rgba(80,34,14,.28)" : "rgba(255,228,184,.2)";
    g.beginPath();
    g.moveTo(sx, cliffB);
    g.quadraticCurveTo(sx + (sx - x) * 0.2, (cliffB + by) / 2, ex, by - 0.01);
    g.stroke();
  }
  if (upx * h > 20) {
    for (let k = 0; k < 12; k++) {
      const t = r(), bx = x - tw - out * 0.5 + t * (tw * 2 + out * 1.4), byy = cliffB + (by - cliffB) * (0.25 + r() * 0.65);
      const br = Math.max(px * 1.1, 0.006 + r() * 0.008);
      g.fillStyle = "rgba(60,26,10,.5)";
      g.beginPath();
      g.arc(bx + br * 0.4, byy + br * 0.3, br, 0, TAU);
      g.fill();
      g.fillStyle = "#d9aa7c";
      g.beginPath();
      g.arc(bx, byy, br, 0, TAU);
      g.fill();
    }
  }
  g.restore();

  // Cliff block: lit front face and shaded side face, leaning in a little; a ragged caprock edge.
  const xl = x - tw, xr = x + tw;
  const lip = [];
  for (let k = 0, n = Math.max(5, Math.round(tw * 30)); k <= n; k++) {
    const t = k / n, lx = xl + lean + (xr - xl - 2 * lean) * t;
    const notch = k > 0 && k < n && r() < 0.22 ? 0.012 + r() * 0.012 : (r() - 0.5) * 0.006;
    lip.push([lx, top + notch]);
  }
  const front = [[xl + lean, top], ...lip.filter(([lx]) => lx <= split), [split, top], [split + 0.004, cliffB], [xl - 0.004, cliffB]];
  const side = [[split, top], ...lip.filter(([lx]) => lx > split), [xr - lean, top], [xr + 0.01, cliffB], [split + 0.004, cliffB]];
  const block = new Path2D();
  [[xl + lean, top], ...lip, [xr - lean, top], [xr + 0.01, cliffB], [xl - 0.004, cliffB]].forEach(([qx, qy], k) => (k ? block.lineTo(qx, qy) : block.moveTo(qx, qy)));
  block.closePath();
  g.strokeStyle = "rgba(52,22,9,.8)";
  g.lineWidth = line * 1.3;
  g.stroke(block);
  // Strata: horizontal bands across both faces (lit colour on the front, shade colour on the side).
  const bands = [0, 0.2 + r() * 0.06, 0.46 + r() * 0.08, 0.74 + r() * 0.06, 1];
  for (let b = 0; b < 4; b++) {
    const y0 = top + (cliffB - top) * bands[b], y1 = top + (cliffB - top) * bands[b + 1] + 0.002;
    const [lit, shd] = STRATA[b];
    g.save();
    g.beginPath();
    g.rect(xl - 0.05, y0, xr - xl + 0.1, y1 - y0);
    g.clip();
    poly(g, front);
    g.fillStyle = lit;
    g.fill();
    poly(g, side);
    g.fillStyle = shd;
    g.fill();
    g.restore();
  }
  g.save();
  g.clip(block);
  // soft vertical shading on the front (darker toward the corner), varnish streaks, a dark seam at each bed
  gr = g.createLinearGradient(xl, 0, split, 0);
  gr.addColorStop(0, "rgba(255,236,200,.12)");
  gr.addColorStop(1, "rgba(60,20,8,.18)");
  g.fillStyle = gr;
  g.fillRect(xl - 0.02, top - 0.03, split - xl + 0.02, cliffB - top + 0.04);
  g.lineWidth = Math.max(px, 0.006);
  for (let fx = xl + 0.012; fx < xr; fx += 0.02 + r() * 0.024) {
    g.strokeStyle = fx < split ? "rgba(92,36,14,.24)" : "rgba(30,10,4,.26)";
    g.beginPath();
    g.moveTo(fx, top + 0.015);
    g.lineTo(fx + (r() - 0.5) * 0.006, cliffB - r() * (cliffB - top) * 0.45);
    g.stroke();
  }
  for (let b = 1; b < 4; b++) {
    g.fillStyle = "rgba(50,18,6,.28)";
    g.fillRect(xl - 0.02, top + (cliffB - top) * bands[b] - Math.max(px * 0.6, 0.003), xr - xl + 0.05, Math.max(px, 0.005));
  }
  g.restore();
  g.beginPath();
  g.moveTo(split, top);
  g.lineTo(split + 0.004, cliffB);
  g.strokeStyle = "rgba(255,226,186,.4)";
  g.lineWidth = Math.max(px, 0.006);
  g.stroke();

  // Flat caprock top seen from above, a lit lip along its front edge, a little juniper.
  const capTop = [[xl + lean, top], [xl + lean + d * 0.6, top - d * 0.8], [x - tw * 0.1, top - d + (r() - 0.5) * 0.01], [xr - lean - d * 0.4, top - d * 0.75], [xr - lean, top], ...lip.slice().reverse()];
  poly(g, capTop);
  gr = g.createLinearGradient(xl, top - d, xr, top);
  gr.addColorStop(0, "#f3d2a0");
  gr.addColorStop(1, "#d2a06c");
  g.fillStyle = gr;
  g.fill();
  g.strokeStyle = "rgba(52,22,9,.7)";
  g.lineWidth = line;
  g.stroke();
  g.beginPath();
  lip.filter(([lx]) => lx <= split + 0.01).forEach(([lx, ly], k) => (k ? g.lineTo(lx, ly) : g.moveTo(lx, ly)));
  g.strokeStyle = "rgba(255,240,210,.85)";
  g.lineWidth = Math.max(px * 1.1, 0.007);
  g.stroke();
  if (upx * tw > 16) {
    g.fillStyle = "#6f7a4c";
    for (let k = 0, n = Math.round(tw * 12); k < n; k++) {
      g.beginPath();
      g.arc(x - tw * 0.75 + r() * tw * 1.5, top - d * (0.25 + r() * 0.55), Math.max(px * 1.1, 0.009), 0, TAU);
      g.fill();
    }
  }
}

// --- hills -------------------------------------------------------------------------------------------------------

/** Hill colours from the cover colour: pulled toward olive (green covers) or ochre (dry ones) and darkened, so a
 *  hill never reads as pale snow; highlights stay well below white. */
function hillPalette(cv, c) {
  const dry = cv === ART.SCRUB || cv === ART.BARREN || AU_DRY.has(cv);
  const ice = cv === ART.ICE;
  // Unknown / foreign land keeps its own (elevation-ramp) hue, only darkened.
  const pull = cv === ART.NONE ? 0 : 0.38;
  const base = ice ? shade(c, -0.08) : shade(mix(c, dry ? [170, 128, 72] : [100, 116, 54], pull), -0.1);
  return {
    hi: mix(shade(base, 0.24), WARM, 0.22), light: mix(shade(base, 0.12), WARM, 0.12), base,
    dark: mix(shade(base, -0.3), COOL, 0.14), deep: mix(shade(base, -0.5), COOL, 0.2), dry, ice,
  };
}

/** One hill (base centre at 0, 0): a main mound, sometimes a shoulder behind and a knoll in front. */
function paintHill(g, upx, v, toneKey) {
  const [cvStr, ...rgb] = toneKey.split(".");
  const cv = +cvStr;
  const T = hillPalette(cv, rgb.map(Number));
  const r = rng(v * 613 + cv * 37 + 11);
  const px = 1 / upx;
  const mounds = [];
  if (v % 3 === 0) mounds.push({ x: 0.3 + r() * 0.1, w: 0.3 + r() * 0.06, h: 0.16 + r() * 0.05, y: -0.04 });
  mounds.push({ x: (r() - 0.5) * 0.08, w: 0.46 + r() * 0.1, h: 0.26 + r() * 0.08, y: 0 });
  if (v % 4 === 1) mounds.push({ x: -0.36 - r() * 0.05, w: 0.24, h: 0.11 + r() * 0.04, y: 0.05 });
  for (const m of mounds) softShadow(g, m.x + m.w * 0.35, m.y + 0.02, m.w * 0.95, 0.11, 0.34);
  for (const m of mounds) paintMound(g, m, T, r, px, upx);
}

function paintMound(g, { x, y, w, h }, T, r, px, upx) {
  const top = x - w * 0.12 + (r() - 0.5) * 0.08;
  const path = new Path2D();
  path.moveTo(x - w, y);
  path.bezierCurveTo(x - w * 0.62, y - h * 0.78, top - w * 0.28, y - h * 1.02, top, y - h);
  path.bezierCurveTo(top + w * 0.36, y - h * 0.98, x + w * 0.72, y - h * 0.45, x + w, y);
  path.quadraticCurveTo(x, y + h * 0.12, x - w, y);
  path.closePath();
  g.strokeStyle = css(T.deep, 0.6);
  g.lineWidth = px * 2;
  g.stroke(path);
  let gr = g.createLinearGradient(x - w, y - h, x + w * 0.6, y);
  gr.addColorStop(0, css(T.light));
  gr.addColorStop(0.45, css(T.base));
  gr.addColorStop(1, css(T.dark));
  g.fillStyle = gr;
  g.fill(path);
  g.save();
  g.clip(path);
  // Shadow side: right of a soft terminator through the summit.
  gr = g.createLinearGradient(top + w * 0.05, 0, x + w * 0.85, 0);
  gr.addColorStop(0, css(T.dark, 0));
  gr.addColorStop(0.35, css(T.dark, 0.55));
  gr.addColorStop(1, css(T.deep, 0.75));
  g.fillStyle = gr;
  g.fillRect(x - w, y - h * 1.2, w * 2.2, h * 1.4);
  // Sunlit upper-left slope, and the foot darkening into the ground.
  gr = g.createRadialGradient(top - w * 0.25, y - h * 0.85, 0, top - w * 0.2, y - h * 0.7, w * 0.55);
  gr.addColorStop(0, css(T.hi, 0.7));
  gr.addColorStop(1, css(T.hi, 0));
  g.fillStyle = gr;
  g.fillRect(x - w, y - h * 1.2, w * 2.2, h * 1.4);
  gr = g.createLinearGradient(0, y - h * 0.35, 0, y);
  gr.addColorStop(0, css(T.deep, 0));
  gr.addColorStop(1, css(T.deep, 0.35));
  g.fillStyle = gr;
  g.fillRect(x - w, y - h * 0.35, w * 2.2, h * 0.5);
  // Surface: sage and juniper dots on dry hills, grass strokes on green ones.
  if (upx * w > 20 && !T.ice) {
    const prof = (t) => Math.sin(Math.PI * (0.12 + t * 0.76));
    if (T.dry) {
      for (let k = 0, n = 6 + Math.floor(r() * 6); k < n; k++) {
        const t = r(), gx = x - w * 0.8 + t * w * 1.6, gy = y - h * (0.15 + r() * 0.7) * prof(t);
        const br = Math.max(px * 1.3, 0.016 + r() * 0.012);
        g.fillStyle = css(T.deep, 0.5);
        g.beginPath();
        g.arc(gx + br * 0.5, gy + br * 0.35, br, 0, TAU);
        g.fill();
        g.fillStyle = k % 3 ? "#7a8352" : "#5d6942";
        g.beginPath();
        g.arc(gx, gy, br, 0, TAU);
        g.fill();
        if (br / px > 3) {
          g.fillStyle = "rgba(205,212,160,.6)";
          g.beginPath();
          g.arc(gx - br * 0.35, gy - br * 0.35, br * 0.35, 0, TAU);
          g.fill();
        }
      }
    } else {
      g.lineWidth = Math.max(px, 0.01);
      for (let k = 0; k < 16; k++) {
        const t = r(), gx = x - w * 0.8 + t * w * 1.6, gy = y - h * (0.1 + r() * 0.75) * prof(t);
        g.strokeStyle = k % 2 ? css(T.hi, 0.5) : css(T.deep, 0.35);
        g.beginPath();
        g.moveTo(gx, gy);
        g.lineTo(gx - 0.008, gy - 0.035);
        g.stroke();
      }
    }
  }
  g.restore();
  // Sunlit crest.
  g.beginPath();
  g.moveTo(x - w * 0.82, y - h * 0.3);
  g.bezierCurveTo(x - w * 0.6, y - h * 0.78, top - w * 0.28, y - h * 1.0, top + w * 0.1, y - h * 0.99);
  g.strokeStyle = css(T.hi, 0.8);
  g.lineWidth = Math.max(px * 1.4, 0.014);
  g.stroke();
}

// --- forested ridges ---------------------------------------------------------------------------------------------

/**
 * A long, low, tree-crowned ridge centred on its base line at (0, 0), running along RIDGE_ANG[ai] (R units, about
 * 1.7 R long). The face toward the viewer grades from a lit crest to a dark foot with a clear shadow line along the
 * base; crowns of trees stand along the crest. arg = "kind|angle index|density" (kind: decid / conif / mixed;
 * density: d dense, s sparse).
 */
function paintRidge(g, upx, v, arg) {
  const [kind, ais, dens] = arg.split("|");
  const ai = +ais, ang = RIDGE_ANG[ai];
  const r = rng(v * 4241 + ai * 71 + kind.length * 13 + (dens === "d" ? 5 : 0) + 1);
  const px = 1 / upx;
  const ux = Math.cos(ang), uy = Math.sin(ang), nx = -uy, ny = ux; // n: toward the viewer (down the screen)
  const L = 0.82 + r() * 0.1, H = 0.2 + r() * 0.07, wf = 0.17 + r() * 0.04;
  const k1 = 5 + r() * 4, p1 = r() * TAU, k2 = 11 + r() * 5, p2 = r() * TAU;
  const pal = kind === "conif" ? CONIF[v % 2] : DECID[v % 3];
  const N = 30, crest = [], foot = [], envs = [];
  for (let k = 0; k <= N; k++) {
    const t = -1 + (2 * k) / N, env = Math.pow(1 - t * t, 0.55);
    const prof = env * (1 + 0.13 * Math.sin(t * k1 + p1) + 0.06 * Math.sin(t * k2 + p2));
    const bx = ux * t * L, by = uy * t * L, fw = wf * (0.35 + 0.65 * env);
    crest.push([bx, by - H * prof]);
    foot.push([bx + nx * fw, by + ny * fw]);
    envs.push(env);
  }
  // Cast shadow down-right of the whole ridge.
  g.save();
  g.translate(nx * wf * 0.9 + 0.06, ny * wf * 0.9 + 0.02);
  g.rotate(ang);
  softShadow(g, 0, 0, L * 1.05, wf * 0.95, 0.42);
  g.restore();
  const face = new Path2D();
  crest.forEach(([x, y], k) => (k ? face.lineTo(x, y) : face.moveTo(x, y)));
  for (let k = N; k >= 0; k--) face.lineTo(foot[k][0], foot[k][1]);
  face.closePath();
  g.strokeStyle = css(C(pal.deep), 0.85);
  g.lineWidth = px * 2.2;
  g.stroke(face);
  let gr = g.createLinearGradient(0, -H, nx * wf, ny * wf);
  gr.addColorStop(0, pal.light);
  gr.addColorStop(0.35, pal.mid);
  gr.addColorStop(0.75, pal.dark);
  gr.addColorStop(1, pal.deep);
  g.fillStyle = gr;
  g.fill(face);
  g.save();
  g.clip(face);
  // Light from the upper left: the western end brighter, the eastern end cooler.
  gr = g.createLinearGradient(-ux * L, -uy * L, ux * L, uy * L);
  gr.addColorStop(0, "rgba(255,240,190,.2)");
  gr.addColorStop(0.5, "rgba(255,240,190,0)");
  gr.addColorStop(1, "rgba(10,20,40,.22)");
  g.fillStyle = gr;
  g.fillRect(-1.3, -1.1, 2.6, 2.3);
  // Canopy texture on the face: dark dabs with lit tops, plus a few gullies running down.
  const dabs = Math.round((dens === "d" ? 90 : 55) * Math.min(1, upx / 40));
  for (let k = 0; k < dabs; k++) {
    const q = Math.floor(r() * N), s = 0.12 + r() * 0.85;
    const cx = crest[q][0] + (foot[q][0] - crest[q][0]) * s, cy = crest[q][1] + (foot[q][1] - crest[q][1]) * s;
    const br = Math.max(px * 1.2, 0.02 + r() * 0.015);
    g.fillStyle = css(C(pal.deep), 0.45);
    g.beginPath();
    g.arc(cx + br * 0.3, cy + br * 0.3, br, 0, TAU);
    g.fill();
    g.fillStyle = css(C(pal.light), 0.4);
    g.beginPath();
    g.arc(cx - br * 0.3, cy - br * 0.35, br * 0.6, 0, TAU);
    g.fill();
  }
  g.strokeStyle = css(C(pal.deep), 0.35);
  g.lineWidth = Math.max(px, 0.01);
  for (let k = 0; k < 4; k++) {
    const q = 4 + Math.floor(r() * (N - 8));
    g.beginPath();
    g.moveTo(crest[q][0], crest[q][1] + 0.02);
    g.quadraticCurveTo(crest[q][0] + 0.03, (crest[q][1] + foot[q][1]) / 2, foot[q][0] + 0.02, foot[q][1]);
    g.stroke();
  }
  g.restore();
  // Lit crest line (upper-left edge) and the shadow line along the foot.
  g.beginPath();
  for (let k = 1; k <= Math.round(N * 0.75); k++) (k > 1 ? g.lineTo : g.moveTo).call(g, crest[k][0], crest[k][1]);
  g.strokeStyle = css(C(pal.hi), 0.85);
  g.lineWidth = Math.max(px * 1.5, 0.012);
  g.stroke();
  g.beginPath();
  foot.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.strokeStyle = "rgba(12,20,8,.6)";
  g.lineWidth = Math.max(px * 1.5, 0.012);
  g.stroke();
  // Crowns along the crest, back to front.
  const step = dens === "d" ? 0.07 : 0.11;
  const crowns = [];
  for (let t = -0.94; t <= 0.94; t += step * (0.75 + r() * 0.5)) {
    const q = Math.round(((t + 1) / 2) * N), env = envs[q];
    if (env < 0.3 && r() < 0.5) continue;
    const conif = kind === "conif" || (kind === "mixed" && r() < 0.5);
    crowns.push({
      x: crest[q][0] + (r() - 0.5) * 0.02, y: crest[q][1] + 0.012 + r() * 0.025, s: (0.055 + r() * 0.028) * (0.6 + 0.4 * env), conif,
      pal: conif ? CONIF[Math.floor(r() * CONIF.length)] : DECID[Math.floor(r() * (kind === "mixed" ? 5 : 4))],
    });
  }
  crowns.sort((p, q) => p.y - q.y);
  for (const c of crowns) crown(g, c.x, c.y, c.s, c.pal, c.conif, px);
}

/** A small tree crown with its base at (x, y), height ~s: a two-tone spire or a round lit ball, outlined. */
function crown(g, x, y, s, pal, conif, px) {
  if (conif) {
    const w2 = s * 0.42, tip = y - s * 1.45;
    poly(g, [[x, tip], [x + w2, y], [x - w2, y]]);
    g.strokeStyle = pal.deep;
    g.lineWidth = px * 1.4;
    g.stroke();
    const gr = g.createLinearGradient(x - w2, 0, x + w2, 0);
    gr.addColorStop(0, pal.light);
    gr.addColorStop(0.48, pal.mid);
    gr.addColorStop(0.52, pal.dark);
    gr.addColorStop(1, pal.deep);
    g.fillStyle = gr;
    g.fill();
    return;
  }
  const cr = s * 0.62, cy = y - cr * 0.9;
  g.beginPath();
  g.arc(x, cy, cr + px * 1.1, 0, TAU);
  g.fillStyle = pal.deep;
  g.fill();
  const gr = g.createRadialGradient(x - cr * 0.4, cy - cr * 0.45, cr * 0.05, x, cy, cr);
  gr.addColorStop(0, pal.hi);
  gr.addColorStop(0.45, pal.mid);
  gr.addColorStop(1, pal.dark);
  g.fillStyle = gr;
  g.beginPath();
  g.arc(x, cy, cr, 0, TAU);
  g.fill();
}

// --- small cover stamps -----------------------------------------------------------------------------------------

function paintTuft(g, upx, v, kind) {
  const r = rng(v * 97 + kind.length * 13 + 3);
  const px = 1 / upx;
  softShadow(g, 0.05, 0.005, 0.13, 0.035, 0.26);
  const n = 11;
  const tips = [];
  for (let k = 0; k < n; k++) {
    const bx = (r() - 0.5) * 0.13, lean = bx * 0.9 + (r() - 0.5) * 0.1, hh = 0.11 + r() * 0.1;
    const wd = Math.max(0.011, px * 1.3);
    g.beginPath();
    g.moveTo(bx - wd, 0);
    g.quadraticCurveTo(bx + lean * 0.25, -hh * 0.6, bx + lean, -hh);
    g.quadraticCurveTo(bx + lean * 0.25 + wd * 0.6, -hh * 0.55, bx + wd, 0);
    g.closePath();
    g.fillStyle = (kind === "gold" ? TUFT_GOLD : kind === "tussock" ? TUFT_TUSSOCK : TUFT_GREEN)[k < n * 0.4 ? 0 : k < n * 0.75 ? 1 : 2];
    g.fill();
    tips.push([bx + lean, -hh]);
  }
  if (kind === "flowers") {
    const cols = ["#f4dc5c", "#fbf6ea", "#c79ade", "#f0a04a"];
    for (let k = 0; k < 4; k++) {
      const [tx, ty] = tips[n - 1 - k];
      g.fillStyle = cols[(v + k) % cols.length];
      g.beginPath();
      g.arc(tx, ty, Math.max(0.014, px * 1.4), 0, TAU);
      g.fill();
    }
  }
}

function paintSage(g, upx, v) {
  const r = rng(v * 151 + 9);
  const px = 1 / upx;
  const blobs = [];
  const n = 3 + Math.floor(r() * 2);
  for (let k = 0; k < n; k++) blobs.push([(r() - 0.5) * 0.18, -(r() * 0.04), 0.035 + r() * 0.025]);
  blobs.sort((p, q) => p[1] - q[1]);
  for (const [bx, by, br] of blobs) softShadow(g, bx + br * 0.8, by + 0.005, br * 1.4, br * 0.45, 0.28);
  for (const [bx, by, br] of blobs) {
    const cy = by - br * 0.8;
    g.beginPath();
    g.arc(bx, cy, br + px * 1.1, 0, TAU);
    g.fillStyle = "rgba(48,52,28,.75)";
    g.fill();
    const gr = g.createRadialGradient(bx - br * 0.4, cy - br * 0.45, br * 0.05, bx, cy, br);
    gr.addColorStop(0, "#d2d6a4");
    gr.addColorStop(0.45, "#97a06d");
    gr.addColorStop(1, "#5c6743");
    g.fillStyle = gr;
    g.beginPath();
    g.arc(bx, cy, br, 0, TAU);
    g.fill();
  }
}

function paintCactus(g, upx, v) {
  const r = rng(v * 173 + 21);
  const px = 1 / upx;
  const H = 0.2 + r() * 0.07, W = 0.04;
  softShadow(g, 0.07, 0.0, 0.12, 0.03, 0.3);
  const armL = r() < 0.8, armR = r() < 0.8;
  const ya = -H * (0.45 + r() * 0.15), yb = -H * (0.55 + r() * 0.15);
  const stems = [[[0, 0], [0, -H]]];
  if (armR) stems.push([[0, ya], [0.065, ya], [0.065, ya - 0.07]]);
  if (armL) stems.push([[0, yb], [-0.055, yb], [-0.055, yb - 0.055]]);
  const strokeAll = (width, style) => {
    g.strokeStyle = style;
    g.lineWidth = width;
    for (const s of stems) {
      g.beginPath();
      s.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.stroke();
    }
  };
  strokeAll(W + px * 2.2, "#1f3518");
  const gr = g.createLinearGradient(-0.08, 0, 0.09, 0);
  gr.addColorStop(0, "#9cc777");
  gr.addColorStop(0.5, "#5f8f46");
  gr.addColorStop(1, "#365a2b");
  strokeAll(W, gr);
  g.save();
  g.translate(-W * 0.22, 0);
  strokeAll(Math.max(W * 0.18, px), "rgba(210,240,170,.6)");
  g.restore();
}

function paintRocks(g, upx, v, kind = "") {
  const r = rng(v * 199 + 31);
  const px = 1 / upx;
  const n = 2 + Math.floor(r() * 2);
  const rocks = [];
  for (let k = 0; k < n; k++) rocks.push([(r() - 0.5) * 0.2, -r() * 0.04, 0.04 + r() * 0.04]);
  rocks.sort((p, q) => p[1] - q[1]);
  for (const [bx, by, br] of rocks) softShadow(g, bx + br * 0.7, by + 0.005, br * 1.4, br * 0.4, 0.3);
  for (const [bx, by, br] of rocks) {
    const pts = [];
    for (let k = 0; k < 7; k++) {
      const a = Math.PI + (k / 6) * Math.PI;
      const f = 0.8 + r() * 0.35;
      pts.push([bx + Math.cos(a) * br * f, by + Math.min(0, Math.sin(a) * br * 1.1 * f)]);
    }
    poly(g, pts);
    g.strokeStyle = "rgba(35,28,22,.8)";
    g.lineWidth = px * 2;
    g.stroke();
    g.fillStyle = kind === "red" ? "#6e3d27" : "#71675a";
    g.fill();
    g.save();
    g.clip();
    poly(g, [[bx - br * 1.2, by - br * 1.3], [bx + br * 0.25, by - br * 1.3], [bx - br * 0.1, by - br * 0.3], [bx - br * 1.2, by - br * 0.1]]);
    g.fillStyle = kind === "red" ? "#c27a52" : "#b9ad99";
    g.fill();
    g.restore();
  }
}

function paintDune(g, upx, v, kind = "") {
  const P = kind === "red" ? DUNE_RED : DUNE_PALE;
  const r = rng(v * 223 + 7);
  const px = 1 / upx;
  const w = 0.32 + r() * 0.08, h = 0.1 + r() * 0.04, cx = (r() - 0.5) * 0.08;
  softShadow(g, 0.1, 0.03, w * 1.1, 0.05, 0.18);
  const body = new Path2D();
  body.moveTo(-w, 0.02);
  body.quadraticCurveTo(cx - w * 0.4, -h * 1.1, cx + 0.04, -h);
  body.quadraticCurveTo(cx + w * 0.5, -h * 0.6, w, 0.03);
  body.quadraticCurveTo(0, 0.07, -w, 0.02);
  let gr = g.createLinearGradient(-w, -h, w * 0.3, 0.05);
  gr.addColorStop(0, P[0]);
  gr.addColorStop(1, P[1]);
  g.fillStyle = gr;
  g.fill(body);
  // Slip face in shade.
  const slip = new Path2D();
  slip.moveTo(cx + 0.04, -h);
  slip.quadraticCurveTo(cx + w * 0.5, -h * 0.6, w, 0.03);
  slip.quadraticCurveTo(cx + w * 0.35, 0.02, cx + 0.1, -h * 0.25);
  slip.closePath();
  gr = g.createLinearGradient(cx, -h, w, 0);
  gr.addColorStop(0, P[2]);
  gr.addColorStop(1, P[3]);
  g.fillStyle = gr;
  g.fill(slip);
  g.beginPath();
  g.moveTo(-w * 0.6, -h * 0.55);
  g.quadraticCurveTo(cx - w * 0.3, -h * 1.05, cx + 0.04, -h);
  g.quadraticCurveTo(cx + w * 0.5, -h * 0.6, w * 0.9, 0.02);
  g.strokeStyle = "rgba(255,250,228,.8)";
  g.lineWidth = Math.max(px * 1.2, 0.01);
  g.stroke();
  if (upx > 40) {
    g.strokeStyle = "rgba(160,120,70,.35)";
    g.lineWidth = px;
    for (let k = 1; k <= 3; k++) {
      g.beginPath();
      g.moveTo(-w * 0.8 + k * 0.08, 0.01 - k * 0.012);
      g.quadraticCurveTo(-w * 0.4 + k * 0.05, -h * 0.4 - k * 0.01, cx - 0.05 + k * 0.02, -h * 0.5);
      g.stroke();
    }
  }
}

// --- farm buildings ------------------------------------------------------------------------------------------------

function paintBarn(g, upx, v) {
  const px = 1 / upx;
  const roofs = ["#4b4a4f", "#5a3b2e", "#3f4b57", "#6b6a66"];
  softShadow(g, 0.1, 0.01, 0.28, 0.07, 0.34);
  // Silo behind.
  const sx = -0.2, sw = 0.055, sh = 0.24;
  let gr = g.createLinearGradient(sx - sw, 0, sx + sw, 0);
  gr.addColorStop(0, "#f2f0e8");
  gr.addColorStop(0.5, "#c9c7bd");
  gr.addColorStop(1, "#86857e");
  g.fillStyle = gr;
  g.fillRect(sx - sw, -0.02 - sh, sw * 2, sh);
  g.beginPath();
  g.ellipse(sx, -0.02 - sh, sw, sw * 0.9, 0, Math.PI, 0);
  g.fillStyle = "#9aa7b3";
  g.fill();
  g.strokeStyle = "rgba(40,40,40,.6)";
  g.lineWidth = px;
  g.strokeRect(sx - sw, -0.02 - sh, sw * 2, sh);
  // Barn: gable end facing the viewer (lit), long side going back to the right (shade), roof on top.
  const d = [0.15, -0.06];
  const A = [-0.13, 0], B = [0.03, 0], Cc = [0.03, -0.12], P = [-0.05, -0.2], D = [-0.13, -0.12];
  const add = (p) => [p[0] + d[0], p[1] + d[1]];
  const outline = (pts) => {
    poly(g, pts);
    g.strokeStyle = "rgba(30,14,8,.85)";
    g.lineWidth = px * 1.6;
    g.stroke();
  };
  outline([B, add(B), add(Cc), Cc]);
  g.fillStyle = "#7e2a1f";
  g.fill();
  outline([Cc, P, add(P), add(Cc)]);
  g.fillStyle = roofs[v % roofs.length];
  g.fill();
  gr = g.createLinearGradient(-0.13, -0.2, 0.03, 0);
  gr.addColorStop(0, "#d0563c");
  gr.addColorStop(1, "#a63a28");
  outline([A, B, Cc, P, D]);
  g.fillStyle = gr;
  g.fill();
  if (upx > 40) {
    g.strokeStyle = "rgba(255,245,230,.85)";
    g.lineWidth = Math.max(px, 0.008);
    g.strokeRect(-0.085, -0.075, 0.07, 0.075);
    g.beginPath();
    g.moveTo(-0.085, -0.075); g.lineTo(-0.015, 0);
    g.moveTo(-0.015, -0.075); g.lineTo(-0.085, 0);
    g.moveTo(D[0], D[1]); g.lineTo(P[0], P[1]); g.lineTo(Cc[0], Cc[1]);
    g.stroke();
  }
  decidTree(g, 0.22, 0.03, 0.2, DECID[v % 3], px);
}

// --- ground sprites (whole hex) -------------------------------------------------------------------------------------

function pickWeighted(r, weights) {
  let t = r() * weights.reduce((p, q) => p + q, 0);
  for (let k = 0; k < weights.length; k++) if ((t -= weights[k]) <= 0) return k;
  return weights.length - 1;
}

/** A centre-pivot circle (High Plains irrigation) laid over the field patchwork: a green or ripening disc with
 *  wheel tracks and the sprinkler arm, a soft dark rim where it meets the surrounding dry corners. */
function paintPivot(g, upx, v) {
  const r = rng(v * 557 + 19);
  const px = 1 / upx;
  const pr = 0.3;
  const ripe = v % 3 === 2;
  g.beginPath();
  g.arc(0.012, 0.012, pr + Math.max(px, 0.008), 0, TAU);
  g.fillStyle = "rgba(60,48,20,.35)";
  g.fill();
  const gr = g.createRadialGradient(-pr * 0.35, -pr * 0.35, pr * 0.05, 0, 0, pr);
  gr.addColorStop(0, ripe ? "#e6cd72" : "#a8cc5e");
  gr.addColorStop(1, ripe ? "#c19c45" : "#5f8f35");
  g.fillStyle = gr;
  g.beginPath();
  g.arc(0, 0, pr, 0, TAU);
  g.fill();
  if (upx * pr > 10) {
    g.strokeStyle = ripe ? "rgba(110,80,20,.3)" : "rgba(30,60,10,.3)";
    g.lineWidth = Math.max(px, 0.005);
    for (const f of [0.3, 0.52, 0.74, 0.92]) {
      g.beginPath();
      g.arc(0, 0, pr * f, 0, TAU);
      g.stroke();
    }
    const a = r() * TAU;
    g.strokeStyle = "rgba(245,245,235,.75)";
    g.lineWidth = Math.max(px * 1.2, 0.007);
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(Math.cos(a) * pr, Math.sin(a) * pr);
    g.stroke();
  }
  g.strokeStyle = "rgba(255,250,215,.3)";
  g.lineWidth = Math.max(px, 0.006);
  g.beginPath();
  g.arc(0, 0, pr, Math.PI * 0.9, Math.PI * 1.6);
  g.stroke();
}

/** Meadow underlay for grassland up close: dense grass strokes in mixed greens and straw, wildflower patches
 *  ("c" = close zoom only) and a few stones. Hex-clipped; strokes are short so the clip edge never shows. */
function paintMeadow(g, upx, v, kind) {
  const r = rng(v * 811 + 23);
  const px = 1 / upx;
  hexClip(g, 0.97);
  for (let k = 0; k < 6; k++) {
    blobPath(g, (r() - 0.5) * 1.4, (r() - 0.5) * 1.5, 0.18 + r() * 0.16, 0.1 + r() * 0.08, r);
    g.fillStyle = k % 2 ? "rgba(214,206,120,.16)" : "rgba(60,90,30,.14)";
    g.fill();
  }
  const cols = ["rgba(60,92,30,.5)", "rgba(110,146,52,.5)", "rgba(176,196,96,.55)", "rgba(206,196,128,.5)"];
  g.lineWidth = Math.max(px * 1.1, 0.008);
  const n = Math.round(Math.min(420, upx * 2.2));
  for (let k = 0; k < n; k++) {
    const x = (r() - 0.5) * 1.8, y = (r() - 0.5) * 2, len = 0.025 + r() * 0.035, lean = (r() - 0.6) * 0.5;
    g.strokeStyle = cols[k % cols.length];
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.sin(lean) * len, y - Math.cos(lean) * len);
    g.stroke();
  }
  if (kind === "c") {
    const flowers = ["#f4dc5c", "#fbf6ea", "#c79ade", "#f0a04a", "#e86a5a"];
    for (let p = 0; p < 3; p++) {
      const cx = (r() - 0.5) * 1.1, cy = (r() - 0.5) * 1.2, col = flowers[Math.floor(r() * flowers.length)];
      for (let k = 0; k < 9; k++) {
        const fx = cx + (r() - 0.5) * 0.2, fy = cy + (r() - 0.5) * 0.12;
        g.fillStyle = col;
        g.beginPath();
        g.arc(fx, fy, Math.max(px * 1.2, 0.01), 0, TAU);
        g.fill();
      }
    }
  }
  for (let k = 0, m = 1 + Math.floor(r() * 3); k < m; k++) {
    const x = (r() - 0.5) * 1.1, y = (r() - 0.5) * 1.2, br = 0.02 + r() * 0.015;
    softShadow(g, x + br * 0.6, y + br * 0.2, br * 1.5, br * 0.5, 0.3);
    g.fillStyle = "#8d877a";
    g.beginPath();
    g.ellipse(x, y - br * 0.3, br, br * 0.7, 0, 0, TAU);
    g.fill();
    g.fillStyle = "rgba(235,230,215,.7)";
    g.beginPath();
    g.ellipse(x - br * 0.3, y - br * 0.55, br * 0.45, br * 0.3, 0, 0, TAU);
    g.fill();
  }
}

function paintPasture(g, upx, v) {
  const r = rng(v * 389 + 17);
  const px = 1 / upx;
  hexClip(g, 0.94);
  const greens = ["rgba(176,204,104,.5)", "rgba(138,176,82,.5)", "rgba(196,210,120,.45)", "rgba(120,160,72,.45)"];
  g.fillStyle = greens[v % 4];
  g.fillRect(-1, -1.1, 2, 2.2);
  const lines = [];
  for (let k = 0; k < 2; k++) {
    const a = r() * Math.PI, ox = (r() - 0.5) * 0.5, oy = (r() - 0.5) * 0.5;
    lines.push({ a, ox, oy, dx: Math.cos(a), dy: Math.sin(a) });
  }
  // Half-plane patches in other greens, one of them mown in stripes.
  lines.forEach((L, k) => {
    const nx = -L.dy, ny = L.dx;
    poly(g, [[L.ox - L.dx * 3, L.oy - L.dy * 3], [L.ox + L.dx * 3, L.oy + L.dy * 3], [L.ox + L.dx * 3 + nx * 3, L.oy + L.dy * 3 + ny * 3], [L.ox - L.dx * 3 + nx * 3, L.oy - L.dy * 3 + ny * 3]]);
    g.fillStyle = greens[(v + k + 1) % 4];
    g.fill();
    if (k === 0) {
      g.save();
      g.clip();
      g.strokeStyle = "rgba(255,255,220,.1)";
      g.lineWidth = 0.05;
      for (let t = -1.4; t < 1.4; t += 0.1) {
        g.beginPath();
        g.moveTo(L.ox + nx * t - L.dx * 2, L.oy + ny * t - L.dy * 2);
        g.lineTo(L.ox + nx * t + L.dx * 2, L.oy + ny * t + L.dy * 2);
        g.stroke();
      }
      g.restore();
    }
  });
  // A hedgerow (a soft continuous tree line) along the first line, a fence along the second.
  const along = (L, step, fn) => {
    for (let t = -1.2; t <= 1.2; t += step) {
      const x = L.ox + L.dx * t, y = L.oy + L.dy * t;
      if (Math.hypot(x, y * 1.1) < 0.84) fn(x, y);
    }
  };
  const hedge = [];
  along(lines[0], 0.04, (x, y) => hedge.push([x, y]));
  if (hedge.length > 2) treeLine(g, hedge, 0.032, px, r);
  if (upx > 28) {
    const L = lines[1];
    g.strokeStyle = "rgba(110,80,45,.75)";
    g.lineWidth = Math.max(px, 0.007);
    g.beginPath();
    g.moveTo(L.ox - L.dx * 1.2, L.oy - L.dy * 1.2 - 0.025);
    g.lineTo(L.ox + L.dx * 1.2, L.oy + L.dy * 1.2 - 0.025);
    g.stroke();
    along(L, 0.08, (x, y) => {
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x, y - 0.04);
      g.stroke();
    });
  }
  // Hay bales or a few grazing cattle.
  const pts = [];
  for (let k = 0; k < 4; k++) pts.push([(r() - 0.5) * 1.0, (r() - 0.5) * 0.9]);
  pts.sort((p, q) => p[1] - q[1]);
  for (const [x, y] of pts) {
    if (v % 2) {
      softShadow(g, x + 0.03, y + 0.005, 0.05, 0.015, 0.3);
      g.beginPath();
      g.arc(x, y - 0.025, 0.028, 0, TAU);
      g.fillStyle = "#d9c27c";
      g.fill();
      g.strokeStyle = "rgba(120,90,40,.7)";
      g.lineWidth = Math.max(px, 0.005);
      g.stroke();
      g.beginPath();
      g.arc(x, y - 0.025, 0.013, 0, TAU);
      g.stroke();
    } else if (upx > 36) {
      const c = ["#f2ede2", "#3b2f25", "#8a5a34", "#2a2420"][Math.floor(r() * 4)];
      softShadow(g, x + 0.02, y + 0.004, 0.04, 0.012, 0.3);
      g.fillStyle = c;
      g.beginPath();
      g.ellipse(x, y - 0.018, 0.03, 0.016, 0, 0, TAU);
      g.fill();
      g.beginPath();
      g.ellipse(x - 0.032, y - 0.026, 0.011, 0.009, 0, 0, TAU);
      g.fill();
      g.strokeStyle = "rgba(20,15,10,.6)";
      g.lineWidth = px * 0.8;
      g.stroke();
    }
  }
  // Feather the patch out toward the hex edge, so neighbouring pastures blend instead of showing the grid.
  g.globalCompositeOperation = "destination-in";
  const fe = g.createRadialGradient(0, 0, 0.5, 0, 0, 0.98);
  fe.addColorStop(0, "rgba(0,0,0,1)");
  fe.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = fe;
  g.fillRect(-1, -1.1, 2, 2.2);
  g.globalCompositeOperation = "source-over";
}

function paintMarsh(g, upx, v) {
  const r = rng(v * 211 + 41);
  const px = 1 / upx;
  hexClip(g, 0.94);
  // Boggy vegetation mottling.
  for (let k = 0; k < 7; k++) {
    blobPath(g, (r() - 0.5) * 1.3, (r() - 0.5) * 1.4, 0.16 + r() * 0.12, 0.1 + r() * 0.08, r);
    g.fillStyle = k % 2 ? "rgba(30,64,34,.28)" : "rgba(140,170,90,.22)";
    g.fill();
  }
  // Pools: dark water with a shallow rim and sky glints.
  const pools = [];
  const n = 3 + Math.floor(r() * 3);
  for (let k = 0; k < n; k++) pools.push([(r() - 0.5) * 1.05, (r() - 0.5) * 1.1, 0.1 + r() * 0.12, 0.05 + r() * 0.05]);
  for (const [x, y, rx, ry] of pools) {
    const seed = Math.floor(r() * 1e6);
    const shape = () => blobPath(g, x, y, rx, ry, rng(seed), 10, 0.35);
    shape();
    g.strokeStyle = "rgba(124,150,96,.55)";
    g.lineWidth = Math.max(px * 2.5, 0.025);
    g.stroke();
    const gr = g.createLinearGradient(0, y - ry, 0, y + ry);
    gr.addColorStop(0, "#2c6170");
    gr.addColorStop(1, "#4a8c98");
    g.fillStyle = gr;
    g.fill();
    g.strokeStyle = "rgba(25,45,28,.6)";
    g.lineWidth = Math.max(px, 0.008);
    g.stroke();
    g.strokeStyle = "rgba(235,250,255,.75)";
    g.lineWidth = Math.max(px * 1.1, 0.01);
    g.beginPath();
    g.moveTo(x - rx * 0.5, y - ry * 0.25);
    g.lineTo(x - rx * 0.15, y - ry * 0.25);
    g.moveTo(x + rx * 0.05, y + ry * 0.15);
    g.lineTo(x + rx * 0.25, y + ry * 0.15);
    g.stroke();
    if (upx > 40) {
      g.fillStyle = "#6f9a48";
      for (let k = 0; k < 3; k++) {
        g.beginPath();
        g.arc(x + (r() - 0.5) * rx, y + (r() - 0.3) * ry * 0.8, 0.014, 0.4, TAU);
        g.fill();
      }
    }
  }
  // Reed and cattail clumps along the pool edges.
  const clumps = pools.flatMap(([x, y, rx, ry]) => [[x - rx * 0.9, y + ry * 0.6], [x + rx * 0.8, y + ry * 0.9]]);
  clumps.sort((p, q) => p[1] - q[1]);
  for (const [cx, cy] of clumps) {
    const m = 6 + Math.floor(r() * 4);
    const lw = Math.max(px * 1.1, 0.009);
    for (let k = 0; k < m; k++) {
      const bx = cx + (r() - 0.5) * 0.08, hh = 0.09 + r() * 0.09, lean = (r() - 0.5) * 0.05;
      g.strokeStyle = k % 3 ? "#5c7a36" : "#3c5626";
      g.lineWidth = lw;
      g.beginPath();
      g.moveTo(bx, cy);
      g.quadraticCurveTo(bx + lean * 0.3, cy - hh * 0.6, bx + lean, cy - hh);
      g.stroke();
      if (upx > 34 && k % 3 === 0) {
        g.fillStyle = "#6b4528";
        g.beginPath();
        g.ellipse(bx + lean * 0.9, cy - hh * 0.92, lw * 1.2, Math.max(0.022, px * 2.5), 0, 0, TAU);
        g.fill();
      }
    }
  }
}

function paintIce(g, upx, v) {
  const r = rng(v * 541 + 3);
  const px = 1 / upx;
  hexClip(g, 0.94);
  for (let k = 0; k < 7; k++) {
    const x = (r() - 0.5) * 1.4, y = (r() - 0.5) * 1.6, w = 0.25 + r() * 0.25;
    g.beginPath();
    g.moveTo(x - w, y);
    g.quadraticCurveTo(x, y - 0.08, x + w, y);
    g.strokeStyle = "rgba(255,255,255,.75)";
    g.lineWidth = Math.max(px * 1.5, 0.014);
    g.stroke();
    g.beginPath();
    g.moveTo(x - w * 0.9, y + 0.02);
    g.quadraticCurveTo(x, y - 0.05, x + w * 0.9, y + 0.02);
    g.strokeStyle = "rgba(110,145,190,.35)";
    g.lineWidth = Math.max(px * 1.5, 0.016);
    g.stroke();
  }
  for (let k = 0; k < 3; k++) {
    let x = (r() - 0.5) * 1.2, y = (r() - 0.5) * 1.2;
    const pts = [[x, y]];
    for (let n = 0; n < 4; n++) pts.push([(x += 0.08 + r() * 0.06), (y += (r() - 0.5) * 0.1)]);
    for (const [col, off] of [["rgba(255,255,255,.8)", -px], ["rgba(60,95,140,.6)", 0]]) {
      g.beginPath();
      pts.forEach(([px2, py2], n) => (n ? g.lineTo(px2, py2 + off) : g.moveTo(px2, py2 + off)));
      g.strokeStyle = col;
      g.lineWidth = Math.max(px, 0.01);
      g.stroke();
    }
  }
  if (upx > 40) {
    g.fillStyle = "rgba(255,255,255,.95)";
    for (let k = 0; k < 6; k++) {
      const x = (r() - 0.5) * 1.3, y = (r() - 0.5) * 1.5, s = 0.02 + r() * 0.015;
      poly(g, [[x, y - s], [x + s * 0.25, y - s * 0.25], [x + s, y], [x + s * 0.25, y + s * 0.25], [x, y + s], [x - s * 0.25, y + s * 0.25], [x - s, y], [x - s * 0.25, y - s * 0.25]]);
      g.fill();
    }
  }
}

function paintCracks(g, upx, v) {
  const r = rng(v * 467 + 13);
  const px = 1 / upx;
  hexClip(g, 0.92);
  const gr = g.createRadialGradient(-0.2, -0.2, 0.05, 0, 0, 0.9);
  gr.addColorStop(0, "rgba(255,250,236,.22)");
  gr.addColorStop(1, "rgba(255,250,236,0)");
  g.fillStyle = gr;
  g.fillRect(-1, -1.1, 2, 2.2);
  const walk = (x, y, a, n, depth) => {
    const pts = [[x, y]];
    for (let k = 0; k < n; k++) {
      a += (r() - 0.5) * 1.1;
      pts.push([(x += Math.cos(a) * 0.09), (y += Math.sin(a) * 0.09)]);
      if (depth < 2 && r() < 0.25) walk(x, y, a + (r() < 0.5 ? 1.2 : -1.2), 3, depth + 1);
    }
    for (const [col, off] of [["rgba(255,250,235,.3)", px], ["rgba(80,64,48,.4)", 0]]) {
      g.beginPath();
      pts.forEach(([px2, py2], k) => (k ? g.lineTo(px2 + off, py2 + off) : g.moveTo(px2 + off, py2 + off)));
      g.strokeStyle = col;
      g.lineWidth = Math.max(px, 0.008);
      g.stroke();
    }
  };
  for (let k = 0; k < 5; k++) walk((r() - 0.5) * 1.4, (r() - 0.5) * 1.6, r() * TAU, 7, 0);
}

// --- Australian stamps ------------------------------------------------------------------------------------------------

/** Fade a whole-hex ground sprite out toward the hex edge, so neighbouring cells of the same cover merge. */
function featherHex(g, r0 = 0.5, r1 = 0.98) {
  g.save();
  g.globalCompositeOperation = "destination-in";
  const fe = g.createRadialGradient(0, 0, r0, 0, 0, r1);
  fe.addColorStop(0, "rgba(0,0,0,1)");
  fe.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = fe;
  g.fillRect(-1.1, -1.1, 2.2, 2.2);
  g.restore();
}

/** Mallee / mulga: a low multi-stemmed shrub, pale stems fanning out of one root to an umbrella of grey-green leaves. */
function paintMallee(g, upx, v) {
  const r = rng(v * 263 + 29);
  const px = 1 / upx;
  const H = 0.16 + r() * 0.06, W = 0.1 + r() * 0.04;
  softShadow(g, 0.07, 0.005, W * 1.3, 0.035, 0.3);
  const n = 4 + Math.floor(r() * 3);
  const tips = [];
  for (let k = 0; k < n; k++) tips.push([(k / (n - 1) - 0.5) * W * 1.4 + (r() - 0.5) * 0.02, -H * (0.62 + r() * 0.2)]);
  g.strokeStyle = "#8c7a60";
  g.lineWidth = Math.max(px, 0.009);
  g.lineCap = "round";
  g.beginPath();
  for (const [tx, ty] of tips) {
    g.moveTo((r() - 0.5) * 0.02, 0);
    g.quadraticCurveTo(tx * 0.3, ty * 0.5, tx, ty);
  }
  g.stroke();
  // Foliage: small blobs along a flat-topped crown, back to front.
  const blobs = [];
  for (let k = 0; k < n + 2; k++) {
    const t = r();
    blobs.push([(t - 0.5) * W * 1.7, -H * (0.72 + r() * 0.26) + Math.abs(t - 0.5) * H * 0.3, 0.026 + r() * 0.018]);
  }
  blobs.sort((p, q) => p[1] - q[1]);
  for (const [bx, by, br] of blobs) {
    g.beginPath();
    g.ellipse(bx, by, br + px, br * 0.75 + px, 0, 0, TAU);
    g.fillStyle = "rgba(40,44,28,.75)";
    g.fill();
    const gr = g.createRadialGradient(bx - br * 0.4, by - br * 0.4, br * 0.05, bx, by, br);
    gr.addColorStop(0, "#cdd3a6");
    gr.addColorStop(0.5, "#919d6e");
    gr.addColorStop(1, "#56613f");
    g.fillStyle = gr;
    g.beginPath();
    g.ellipse(bx, by, br, br * 0.75, 0, 0, TAU);
    g.fill();
  }
}

/** Spinifex (hummock grass): spiky domes in straw and olive; older hummocks grow into rings with a bare centre. */
function paintSpinifex(g, upx, v) {
  const r = rng(v * 277 + 37);
  const px = 1 / upx;
  const ring = v % 3 === 0;
  const n = ring ? 1 : 2 + Math.floor(r() * 2);
  const humps = [];
  for (let k = 0; k < n; k++) humps.push([(k - (n - 1) / 2) * 0.1 + (r() - 0.5) * 0.04, -r() * 0.03, (ring ? 0.15 : 0.075) + r() * 0.03]);
  humps.sort((p, q) => p[1] - q[1]);
  for (const [hx, hy, hr] of humps) softShadow(g, hx + hr * 0.5, hy + 0.006, hr * 1.25, hr * 0.32, 0.28);
  const spikes = (cx, cy, rx, ry, count, cols) => {
    g.lineWidth = Math.max(px * 0.9, 0.006);
    for (let k = 0; k < count; k++) {
      const a = Math.PI + (k / (count - 1)) * Math.PI + (r() - 0.5) * 0.15;
      const x0 = cx + Math.cos(a) * rx * 0.5, y0 = cy + Math.sin(a) * ry * 0.5;
      g.strokeStyle = cols[k % cols.length];
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(cx + Math.cos(a) * rx * 1.15, cy + Math.sin(a) * ry * 1.25);
      g.stroke();
    }
  };
  for (const [hx, hy, hr] of humps) {
    if (ring) {
      // A ring of tussocks around bare ochre ground.
      g.fillStyle = "rgba(150,80,40,.35)";
      g.beginPath();
      g.ellipse(hx, hy - hr * 0.1, hr * 0.7, hr * 0.26, 0, 0, TAU);
      g.fill();
      for (let k = 0; k < 9; k++) {
        const a = (k / 9) * TAU + r() * 0.3;
        const tx = hx + Math.cos(a) * hr * 0.85, ty = hy - hr * 0.1 + Math.sin(a) * hr * 0.32, tr = 0.025 + r() * 0.012;
        g.fillStyle = "#6f6a34";
        g.beginPath();
        g.ellipse(tx, ty, tr, tr * 0.7, 0, Math.PI, 0);
        g.fill();
        g.fillStyle = "#c9b86a";
        g.beginPath();
        g.ellipse(tx - tr * 0.2, ty - tr * 0.1, tr * 0.7, tr * 0.5, 0, Math.PI, 0);
        g.fill();
      }
      continue;
    }
    const ry = hr * 0.62;
    g.beginPath();
    g.ellipse(hx, hy, hr + px, ry + px, 0, Math.PI, 0);
    g.closePath();
    g.fillStyle = "rgba(60,56,24,.8)";
    g.fill();
    const gr = g.createRadialGradient(hx - hr * 0.4, hy - ry * 0.7, hr * 0.05, hx, hy, hr);
    gr.addColorStop(0, "#efdc96");
    gr.addColorStop(0.45, "#bfae62");
    gr.addColorStop(1, "#6e6a36");
    g.fillStyle = gr;
    g.beginPath();
    g.ellipse(hx, hy, hr, ry, 0, Math.PI, 0);
    g.closePath();
    g.fill();
    if (hr * upx > 5) spikes(hx, hy, hr, ry, 11, ["rgba(250,236,170,.8)", "rgba(80,74,34,.7)"]);
  }
}

/** Cathedral termite mound (Top End): a tall fluted ochre spire. */
function paintTermite(g, upx, v) {
  const r = rng(v * 293 + 43);
  const px = 1 / upx;
  const H = 0.22 + r() * 0.09, W = 0.045 + r() * 0.02;
  softShadow(g, 0.08, 0.004, W * 2.2, 0.03, 0.3);
  const path = new Path2D();
  path.moveTo(-W, 0);
  path.bezierCurveTo(-W * 0.9, -H * 0.45, -W * 0.55, -H * 0.8, -W * 0.15, -H);
  path.quadraticCurveTo(W * 0.15, -H * 1.04, W * 0.3, -H * 0.9);
  path.bezierCurveTo(W * 0.7, -H * 0.65, W * 1.0, -H * 0.35, W * 1.05, 0);
  path.closePath();
  g.strokeStyle = "rgba(50,24,10,.8)";
  g.lineWidth = px * 1.6;
  g.stroke(path);
  const gr = g.createLinearGradient(-W, 0, W, 0);
  gr.addColorStop(0, "#e2a56a");
  gr.addColorStop(0.45, "#c07c46");
  gr.addColorStop(1, "#7a4425");
  g.fillStyle = gr;
  g.fill(path);
  if (upx * H > 14) {
    g.save();
    g.clip(path);
    g.strokeStyle = "rgba(90,45,20,.45)";
    g.lineWidth = Math.max(px, 0.004);
    for (const f of [-0.5, 0.05, 0.55]) {
      g.beginPath();
      g.moveTo(W * f, 0);
      g.quadraticCurveTo(W * f * 0.8, -H * 0.5, W * f * 0.3, -H * 0.95);
      g.stroke();
    }
    g.restore();
  }
}

/** Grain silos (wheat belt): a row of galvanised cylinders with conical caps and a low shed. */
function paintSilos(g, upx, v) {
  const r = rng(v * 307 + 47);
  const px = 1 / upx;
  const n = 3 + (v % 2);
  softShadow(g, 0.1, 0.01, 0.34, 0.07, 0.34);
  // Shed behind, to the right: corrugated roof.
  poly(g, [[0.08, -0.02], [0.34, -0.02], [0.34, -0.09], [0.22, -0.13], [0.08, -0.09]]);
  g.fillStyle = "#a9aca6";
  g.fill();
  g.strokeStyle = "rgba(30,30,30,.6)";
  g.lineWidth = px;
  g.stroke();
  const sw = 0.042, sh = 0.24 + r() * 0.05;
  for (let k = 0; k < n; k++) {
    const sx = -0.2 + k * sw * 2.05, base = 0.005 * k;
    let gr = g.createLinearGradient(sx - sw, 0, sx + sw, 0);
    gr.addColorStop(0, "#f1f2ee");
    gr.addColorStop(0.5, "#c3c6c2");
    gr.addColorStop(1, "#7f8380");
    g.fillStyle = gr;
    g.fillRect(sx - sw, base - sh, sw * 2, sh);
    g.strokeStyle = "rgba(40,40,40,.65)";
    g.lineWidth = px;
    g.strokeRect(sx - sw, base - sh, sw * 2, sh);
    if (upx * sw > 4) {
      g.strokeStyle = "rgba(90,95,95,.35)";
      g.beginPath();
      for (let y = base - sh + 0.03; y < base; y += 0.03) { g.moveTo(sx - sw, y); g.lineTo(sx + sw, y); }
      g.stroke();
    }
    poly(g, [[sx - sw, base - sh], [sx, base - sh - sw * 1.1], [sx + sw, base - sh]]);
    gr = g.createLinearGradient(sx - sw, 0, sx + sw, 0);
    gr.addColorStop(0, "#e8eae6");
    gr.addColorStop(1, "#8d918e");
    g.fillStyle = gr;
    g.fill();
    g.strokeStyle = "rgba(40,40,40,.65)";
    g.stroke();
  }
}

/** A post-and-wire fence line across a temperate paddock (STYLE_AU.md §2.2: `#8a7a5a` at 40%), with a short
 *  return at one end. Ground art, feathered so it fades out before the hex edge. */
function paintFence(g, upx, v) {
  const r = rng(v * 389 + 71);
  const px = 1 / upx;
  const ang = (r() - 0.5) * 0.5 + (v % 2 ? Math.PI / 2 : 0);
  const ux = Math.cos(ang), uy = Math.sin(ang);
  const off = (r() - 0.5) * 0.5;
  const x0 = -uy * off - ux * 0.9, y0 = ux * off - uy * 0.9, x1 = -uy * off + ux * 0.9, y1 = ux * off + uy * 0.9;
  g.strokeStyle = "rgba(138,122,90,.4)";
  g.lineWidth = Math.max(px, 0.012);
  g.beginPath();
  g.moveTo(x0, y0);
  g.lineTo(x1, y1);
  const t = 0.3 + r() * 0.4, bx = x0 + (x1 - x0) * t, by = y0 + (y1 - y0) * t;
  g.moveTo(bx, by);
  g.lineTo(bx - uy * 0.5, by + ux * 0.5);
  g.stroke();
  if (upx > 40) {
    g.fillStyle = "rgba(110,94,66,.5)";
    for (let k = 0; k <= 18; k++) {
      const x = x0 + ((x1 - x0) * k) / 18, y = y0 + ((y1 - y0) * k) / 18;
      g.fillRect(x - px, y - 0.02, 2 * px, 0.02);
    }
  }
  featherHex(g, 0.55, 0.95);
}

// --- AU salt lakes: one lake bed per connected group of salt-pan cells (STYLE_AU.md §3.1, task T1) -----------------
//
// The salt-pan cells of a world are grouped into connected lakes. Each lake's outline is traced along the cell edges
// that face other ground, smoothed (Chaikin through the edge midpoints, as the water shore in water.js) and pushed
// 10–25% of a hex into the pan with a slow wobble, so the bed is lobed and never shows a hex edge; a lone cell is a
// pan of about 55–70% of its hex. Drawn as: the neighbouring ground (colour and texture) in the cut-away margins of
// the salt cells, one flat crust with the salt texture, one brine patch per lake, strand lines (old shorelines) just
// inside the outer edge and a soft rim. Every salt cell is covered by the one shape, so there are no inner seams.

const saltGeoms = new WeakMap();

function isSaltCell(w, i) {
  return !w.water[i] && kindOf(w, i) === ART.SALT_PAN && w.relief[i] < 2;
}

/** {loops: [{x, y}] smoothed, inset outlines; strands: [[{x, y}]] offset lines; brine: [{x, y, rx, ry, col}];
 *  wedges: [{i, d, j}] the salt-cell edges facing other ground; bbox; pan: Path2D; outside: Path2D (even-odd)}. */
function saltGeom(w) {
  let G = saltGeoms.get(w);
  if (G) return G;
  const { grid } = w;
  const K = grid.corners, R = grid.R, n = grid.size;
  const comp = new Int32Array(n).fill(-1);
  const comps = [];
  for (let i = 0; i < n; i++) {
    if (comp[i] >= 0 || !isSaltCell(w, i)) continue;
    const cells = [i];
    comp[i] = comps.length;
    for (let k = 0; k < cells.length; k++) {
      for (let d = 0; d < 6; d++) {
        const j = grid.neighbour(cells[k], d);
        if (j >= 0 && comp[j] < 0 && isSaltCell(w, j)) { comp[j] = comps.length; cells.push(j); }
      }
    }
    comps.push(cells);
  }
  G = { loops: [], strands: [], brine: [], wedges: [], bbox: [Infinity, Infinity, -Infinity, -Infinity], pan: null, outside: null };
  const key = (x, y) => `${Math.round(x * 16)},${Math.round(y * 16)}`;
  comps.forEach((cells, ci) => {
    // Boundary edges, corner d → d + 1 (clockwise on screen): the pan is on the right of the direction of travel.
    const ex0 = [], ey0 = [], ex1 = [], ey1 = [];
    const out = new Map();
    for (const i of cells) {
      const x = grid.cx(i), y = grid.cy(i);
      for (let d = 0; d < 6; d++) {
        const j = grid.neighbour(i, d);
        if (j >= 0 && comp[j] === ci) continue;
        if (j >= 0) G.wedges.push({ i, d, j });
        const a = K[d], b = K[(d + 1) % 6];
        out.set(key(x + a[0], y + a[1]), ex0.length);
        ex0.push(x + a[0]); ey0.push(y + a[1]); ex1.push(x + b[0]); ey1.push(y + b[1]);
      }
    }
    const lone = cells.length === 1;
    const seed = cells[0];
    const used = new Uint8Array(ex0.length);
    for (let e0 = 0; e0 < ex0.length; e0++) {
      if (used[e0]) continue;
      const es = [];
      for (let e = e0; e != null && !used[e]; e = out.get(key(ex1[e], ey1[e]))) { used[e] = 1; es.push(e); }
      if (es.length < 3) continue;
      let xs = es.map((e) => (ex0[e] + ex1[e]) / 2), ys = es.map((e) => (ey0[e] + ey1[e]) / 2);
      for (let it = 0; it < 3; it++) {
        const m = xs.length, nx = new Array(2 * m), ny = new Array(2 * m);
        for (let k = 0; k < m; k++) {
          const k1 = (k + 1) % m;
          nx[2 * k] = 0.75 * xs[k] + 0.25 * xs[k1]; ny[2 * k] = 0.75 * ys[k] + 0.25 * ys[k1];
          nx[2 * k + 1] = 0.25 * xs[k] + 0.75 * xs[k1]; ny[2 * k + 1] = 0.25 * ys[k] + 0.75 * ys[k1];
        }
        xs = nx; ys = ny;
      }
      const m = xs.length;
      // Inward normals (right of travel, y down) and the arc length, for a wobble that is smooth along the shore.
      const nX = new Float64Array(m), nY = new Float64Array(m), arc = new Float64Array(m);
      for (let k = 0; k < m; k++) {
        const a = (k + m - 1) % m, b = (k + 1) % m;
        const tx = xs[b] - xs[a], ty = ys[b] - ys[a], tl = Math.hypot(tx, ty) || 1;
        nX[k] = -ty / tl; nY[k] = tx / tl;
        if (k) arc[k] = arc[k - 1] + Math.hypot(xs[k] - xs[k - 1], ys[k] - ys[k - 1]);
      }
      const total = arc[m - 1] + Math.hypot(xs[0] - xs[m - 1], ys[0] - ys[m - 1]);
      // Wobble: two sines with a whole number of periods around the loop, so it closes without a step.
      const p1 = Math.max(2, Math.round(total / (R * 2.2))), p2 = Math.max(3, Math.round(total / (R * 0.9)));
      const f1 = hash01(seed, 901) * TAU, f2 = hash01(seed, 902) * TAU;
      const [lo, amp] = lone ? [0.02, 0.15] : [0.1, 0.15]; // inset as a share of R (a lone pan: ~55–70% of its hex)
      const inset = (k, extra = 0) => {
        const u = (arc[k] / total) * TAU;
        const wob = 0.5 + 0.32 * Math.sin(p1 * u + f1) + 0.18 * Math.sin(p2 * u + f2);
        return R * (lo + amp * Math.max(0, Math.min(1, wob)) + extra);
      };
      const ring = (extra) => {
        const pts = [];
        for (let k = 0; k < m; k++) {
          const d = inset(k, extra);
          pts.push({ x: xs[k] + nX[k] * d, y: ys[k] + nY[k] * d });
        }
        return pts;
      };
      const loop = ring(0);
      G.loops.push(loop);
      for (const p of loop) {
        G.bbox[0] = Math.min(G.bbox[0], p.x); G.bbox[1] = Math.min(G.bbox[1], p.y);
        G.bbox[2] = Math.max(G.bbox[2], p.x); G.bbox[3] = Math.max(G.bbox[3], p.y);
      }
      G.strands.push(ring(lone ? 0.07 : 0.09));
      if (!lone) G.strands.push(ring(0.19));
    }
    // One brine patch per lake, on the cell nearest the lake's centre: pink (Lake Hart, Hillier style) or a thin
    // grey-blue sheet after rain.
    let mx = 0, my = 0;
    for (const i of cells) { mx += grid.cx(i); my += grid.cy(i); }
    mx /= cells.length; my /= cells.length;
    let best = cells[0];
    for (const i of cells) if (Math.hypot(grid.cx(i) - mx, grid.cy(i) - my) < Math.hypot(grid.cx(best) - mx, grid.cy(best) - my)) best = i;
    const sz = R * (lone ? 0.22 : 0.26 + 0.1 * Math.sqrt(cells.length));
    G.brine.push({
      x: (grid.cx(best) + mx) / 2, y: (grid.cy(best) + my) / 2, rx: sz, ry: sz * 0.62, seed: best,
      col: hash01(best, 903) < 0.5 ? "rgba(232,160,170,.4)" : "rgba(150,180,196,.38)",
    });
  });
  const trace = (P, pts) => {
    pts.forEach((p, k) => (k ? P.lineTo(p.x, p.y) : P.moveTo(p.x, p.y)));
    P.closePath();
  };
  G.pan = new Path2D();
  for (const L of G.loops) trace(G.pan, L);
  // The complement of the pan (for clipping the cut-away margins): a big rectangle plus every loop, even-odd.
  G.outside = new Path2D();
  G.outside.rect(-1e5, -1e5, 2e5, 2e5);
  for (const L of G.loops) trace(G.outside, L);
  saltGeoms.set(w, G);
  return G;
}

function drawSaltPans(ctx, w, s, dpr, lod) {
  const G = saltGeom(w);
  if (!G.loops.length) return;
  const vis = visibleBounds(ctx);
  const b = G.bbox, R = w.grid.R;
  if (vis && (b[0] > vis.x1 + R || b[1] > vis.y1 + R || b[2] < vis.x0 - R || b[3] < vis.y0 - R)) return;
  const { grid } = w, K = grid.corners;
  const px = 1 / s;
  ctx.save();
  // 1. The cut-away margins of the salt cells take the neighbouring ground: its tile colour, then its texture.
  ctx.save();
  ctx.clip(G.outside, "evenodd");
  const byColour = new Map(), byFam = new Map();
  for (const { i, d, j } of G.wedges) {
    const x = grid.cx(i), y = grid.cy(i), a = K[d], bb = K[(d + 1) % 6];
    const wedge = (map, k) => {
      let P = map.get(k);
      if (!P) map.set(k, (P = new Path2D()));
      P.moveTo(x, y);
      P.lineTo(x + a[0] * 1.03, y + a[1] * 1.03);
      P.lineTo(x + bb[0] * 1.03, y + bb[1] * 1.03);
      P.closePath();
    };
    // Toward water the margin is shore ground, not water: take the colour of a land neighbour that is not salt.
    let col = w.colors[j];
    if (w.water[j]) {
      let k = -1;
      for (let d2 = 0; d2 < 6 && k < 0; d2++) {
        const q = grid.neighbour(i, d2);
        if (q >= 0 && !w.water[q] && !isSaltCell(w, q)) k = q;
      }
      if (k < 0) continue;
      col = w.colors[k];
    }
    wedge(byColour, col);
    if (!w.water[j] && w.raw.owner[j] !== FOREIGN) {
      wedge(byFam, texFamily(w, j));
      if (isDuneCell(w, j)) wedge(byFam, "|dunes"); // the dune field runs on up to the lake shore
    }
  }
  for (const [col, P] of byColour) { ctx.fillStyle = col; ctx.fill(P); }
  if (Rpx_ok(w, s)) {
    for (const [fam, P] of byFam) {
      ctx.fillStyle = fam === "|dunes" ? dunePattern(ctx, s, dpr, lod) : texPattern(ctx, fam, s, dpr, lod);
      ctx.fill(P);
    }
  }
  ctx.restore();
  // 2. One crust over the whole lake bed.
  ctx.clip(G.pan, "nonzero");
  ctx.fillStyle = "#ede4dc";
  ctx.fill(G.pan);
  if (Rpx_ok(w, s)) {
    ctx.fillStyle = texPattern(ctx, "salt", s, dpr, lod);
    ctx.fill(G.pan);
  }
  // 3. One brine patch per lake.
  for (const br of G.brine) {
    // A smooth blob: quadratic curves through the midpoints of a jittered ring of points.
    const r = rng(br.seed * 17 + 5);
    const n = 9, P = [];
    for (let k = 0; k < n; k++) {
      const t = (k / n) * TAU, f = 1 + (r() - 0.5) * 0.5;
      P.push([br.x + Math.cos(t) * br.rx * f, br.y + Math.sin(t) * br.ry * f]);
    }
    const mid = (k) => [(P[k % n][0] + P[(k + 1) % n][0]) / 2, (P[k % n][1] + P[(k + 1) % n][1]) / 2];
    ctx.beginPath();
    ctx.moveTo(...mid(0));
    for (let k = 1; k <= n; k++) ctx.quadraticCurveTo(P[k % n][0], P[k % n][1], ...mid(k));
    ctx.closePath();
    ctx.fillStyle = br.col;
    ctx.fill();
  }
  // 4. Strand lines: old shorelines just inside the outer edge (pale ridge over a faint darker line).
  if (w.grid.R * s >= 10) {
    ctx.lineJoin = "round";
    for (const pts of G.strands) {
      const P = new Path2D();
      pts.forEach((p, k) => (k ? P.lineTo(p.x, p.y) : P.moveTo(p.x, p.y)));
      P.closePath();
      ctx.strokeStyle = "rgba(160,138,125,.35)";
      ctx.lineWidth = Math.max(px, R * 0.018);
      ctx.stroke(P);
      ctx.strokeStyle = "rgba(255,255,255,.45)";
      ctx.lineWidth = Math.max(px * 0.8, R * 0.01);
      ctx.translate(-px * 0.8, -px * 0.8);
      ctx.stroke(P);
      ctx.translate(px * 0.8, px * 0.8);
    }
  }
  // 5. A soft rim along the lobed edge (inside the bed: clipped), so the lake reads against pale ground.
  ctx.strokeStyle = "rgba(150,122,100,.55)";
  ctx.lineWidth = Math.max(px * 2.2, R * 0.05);
  ctx.stroke(G.pan);
  ctx.restore();
}

/** Textures are drawn from GLYPHS_MIN_RPX up (drawTerrainGlyphs); below it the salt bed is flat colour. */
const Rpx_ok = (w, s) => w.grid.R * s > GLYPHS_MIN_RPX;

// --- AU dune fields (task T8) --------------------------------------------------------------------------------------
//
// Linear dunes (Simpson, Great Sandy, Great Victoria) are one world-anchored pattern of parallel NNW–SSE ridges, so
// the stripes run on across hex edges. A red-desert cell is a dune cell when the slowly varying dune/gibber noise says
// dunes and at least 2 of its 6 neighbours could be dunes too (no lone striped "sticker" hexes); the pattern feathers
// about 15% of a hex into the land around a dune field in two steps.

const DUNE_T = 80; // km per pattern tile (16 ridges, ~5 km apart)
const DUNE_ANG = -0.19; // rad: the tile's vertical ridges turned to run NNW–SSE
const DUNE_ALPHA = { far: 0.75, mid: 0.9, near: 1, close: 1 };
const duneCache = new WeakMap();

/** Smooth value noise (0..1) over ~`km` km, for region-sized choices with organic edges. */
function regionNoise(w, i, km, salt) {
  const x = w.grid.cx(i) / km, y = w.grid.cy(i) / km;
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const v = (a, b) => hash01(a * 7919 + b * 104729, salt);
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const top = v(x0, y0) + (v(x0 + 1, y0) - v(x0, y0)) * sx;
  const bot = v(x0, y0 + 1) + (v(x0 + 1, y0 + 1) - v(x0, y0 + 1)) * sx;
  return top + (bot - top) * sy;
}

// The stony (gibber) deserts: Sturt Stony Desert, and the tablelands round Oodnadatta and Coober Pedy. Every other
// bare red desert (Simpson, Strzelecki, Great Sandy, Great Victoria, Tanami) is dune country.
const GIBBER_BOXES = [[139, 141.6, -29.6, -26], [133.8, 136.6, -30.2, -27.3]]; // lon0, lon1, lat0, lat1
function gibberCountry(w, i) {
  if (!w.zones) return regionNoise(w, i, 260, 501) >= 0.62; // synthetic worlds: a slowly varying choice
  const lon = w.zones.lon[i], lat = w.zones.lat[i];
  return GIBBER_BOXES.some(([a, b, c, d]) => lon > a && lon < b && lat > c && lat < d);
}

const duneCandidate = (w, i) => !w.water[i] && kindOf(w, i) === ART.RED_DESERT && w.relief[i] === 0 && !gibberCountry(w, i);

/** Red-desert neighbours of cell i. */
function redNeighbours(w, i) {
  let k = 0;
  for (let d = 0; d < 6; d++) {
    const j = w.grid.neighbour(i, d);
    if (j >= 0 && !w.water[j] && kindOf(w, j) === ART.RED_DESERT) k++;
  }
  return k;
}

function isDuneCell(w, i) {
  let m = duneCache.get(w);
  if (!m) duneCache.set(w, (m = new Int8Array(w.grid.size).fill(-1)));
  if (m[i] < 0) {
    let ok = isAU(w) && duneCandidate(w, i);
    if (ok) {
      let k = 0;
      for (let d = 0; d < 6; d++) {
        const j = w.grid.neighbour(i, d);
        if (j >= 0 && duneCandidate(w, j)) k++;
      }
      ok = k >= 2;
    }
    m[i] = ok ? 1 : 0;
  }
  return m[i] === 1;
}

function drawDuneFields(ctx, cells, w, s, dpr, lod) {
  const { grid } = w, K = grid.corners, R = grid.R;
  const core = [], rim1 = new Path2D(), rim2 = new Path2D();
  let nRim = 0;
  for (const i of cells) {
    if (!isDuneCell(w, i) || w.raw.owner[i] === FOREIGN) continue;
    core.push(i);
    const x = grid.cx(i), y = grid.cy(i);
    for (let d = 0; d < 6; d++) {
      const j = grid.neighbour(i, d);
      if (j < 0 || w.water[j] || isDuneCell(w, j)) continue;
      // Two strips beyond the edge, into the neighbour (0–7.5% and 7.5–15% of the hex width).
      const a = K[d], b = K[(d + 1) % 6];
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, ml = Math.hypot(mx, my);
      const ox = mx / ml, oy = my / ml, step = grid.W * 0.075;
      for (const [P, t0, t1] of [[rim1, 0, step], [rim2, step, 2 * step]]) {
        P.moveTo(x + a[0] + ox * t0, y + a[1] + oy * t0);
        P.lineTo(x + b[0] + ox * t0, y + b[1] + oy * t0);
        P.lineTo(x + b[0] + ox * t1, y + b[1] + oy * t1);
        P.lineTo(x + a[0] + ox * t1, y + a[1] + oy * t1);
        P.closePath();
      }
      nRim++;
    }
  }
  if (!core.length) return;
  ctx.fillStyle = dunePattern(ctx, s, dpr, lod);
  ctx.fill(hexRunsPath(grid, core));
  if (nRim) {
    ctx.globalAlpha = 0.55;
    ctx.fill(rim1);
    ctx.globalAlpha = 0.25;
    ctx.fill(rim2);
    ctx.globalAlpha = 1;
  }
}

/** The world-anchored dune pattern at this zoom (tile pixels at the power-of-two zoom bucket, capped in size). */
function dunePattern(ctx, s, dpr, lod) {
  let sb = 2 ** Math.round(Math.log2(s));
  while (DUNE_T * sb * dpr > FIELD_TILE_MAX_PX && sb > 1 / 64) sb /= 2;
  const dpx = sb * dpr;
  const base = DUNE_ALPHA[lod] ?? 1;
  const pat = makePattern(ctx, `terrain-dunes@${base}`, DUNE_T * sb, dpr, bakedAlpha(base, (g, size) => {
    g.scale(size / DUNE_T, size / DUNE_T);
    paintDuneTile(g, dpx);
  }));
  pat.setTransform(new DOMMatrix().rotateSelf(DUNE_ANG / RAD).scaleSelf(1 / dpx));
  return pat;
}

/** One seamless tile of linear dunes (km; dpx = device px per km): pale clay corridors, red sand ridges lit on the
 *  west flank and shaded on the east, a bright crest line. Ridges wobble with whole periods so the tile wraps. */
function paintDuneTile(g, dpx) {
  const r = rng(6151);
  const T = DUNE_T, px = 1 / dpx;
  g.fillStyle = "rgba(205,160,110,.18)"; // interdune clay corridors
  g.fillRect(0, 0, T, T);
  const N = 16, gap = T / N;
  for (let k = 0; k < N; k++) {
    const x0 = (k + 0.5) * gap + (r() - 0.5) * gap * 0.35;
    const a1 = 0.5 + r() * 0.9, ph1 = r() * TAU, a2 = 0.25 + r() * 0.35, ph2 = r() * TAU;
    const wd = 0.9 + r() * 0.5;
    const pts = [];
    for (let y = -2; y <= T + 2; y += 1) {
      const u = (y / T) * TAU;
      pts.push([x0 + a1 * Math.sin(2 * u + ph1) + a2 * Math.sin(5 * u + ph2), y]);
    }
    for (const dx of [-T, 0, T]) {
      if (x0 + dx < -4 || x0 + dx > T + 4) continue;
      for (const [side, col] of [[-1, "rgba(240,160,100,.75)"], [1, "rgba(140,62,30,.6)"]]) {
        g.beginPath();
        pts.forEach(([x, y], q) => (q ? g.lineTo(x + dx, y) : g.moveTo(x + dx, y)));
        for (let q = pts.length - 1; q >= 0; q--) g.lineTo(pts[q][0] + dx + side * wd, pts[q][1]);
        g.closePath();
        g.fillStyle = col;
        g.fill();
      }
      g.beginPath();
      pts.forEach(([x, y], q) => (q ? g.lineTo(x + dx, y) : g.moveTo(x + dx, y)));
      g.strokeStyle = "rgba(255,214,170,.7)";
      g.lineWidth = Math.max(px, 0.2);
      g.stroke();
    }
  }
}

/** Gibber plain (Sturt Stony Desert): a pavement of dark, wind-polished stones on pale ochre, cut by a dry creek
 *  with a few grey-green shrubs along it. */
function paintGibber(g, upx, v) {
  const r = rng(v * 359 + 61);
  const px = 1 / upx;
  hexClip(g, 1);
  g.fillStyle = "rgba(196,150,108,.3)";
  g.fillRect(-1.1, -1.1, 2.2, 2.2);
  const n = Math.round(Math.min(700, upx * 7));
  for (let k = 0; k < n; k++) {
    const x = (r() - 0.5) * 2, y = (r() - 0.5) * 2.1, s = Math.max(px * 0.9, 0.006 + r() * 0.01);
    g.fillStyle = k % 3 ? "rgba(92,44,24,.75)" : "rgba(60,30,18,.8)";
    g.beginPath();
    g.ellipse(x, y, s, s * 0.7, 0, 0, TAU);
    g.fill();
    if (s / px > 2.5) {
      g.fillStyle = "rgba(240,190,150,.6)";
      g.beginPath();
      g.ellipse(x - s * 0.3, y - s * 0.3, s * 0.35, s * 0.25, 0, 0, TAU);
      g.fill();
    }
  }
  // A dry creek line in a third of the variants, at its own slant, so the plain does not read as stripes.
  if (v % 3) {
    featherHex(g, 0.62, 1.0);
    return;
  }
  const slope = (r() - 0.5) * 1.2;
  let x = -0.9, y = (r() - 0.5) * 0.6 + 0.9 * slope * 0.5;
  const pts = [[x, y]];
  while (x < 0.9) pts.push([(x += 0.08 + r() * 0.06), (y += (r() - 0.5) * 0.12 - slope * 0.1)]);
  g.beginPath();
  pts.forEach(([px2, py2], k) => (k ? g.lineTo(px2, py2) : g.moveTo(px2, py2)));
  g.strokeStyle = "rgba(225,200,165,.75)";
  g.lineWidth = Math.max(px * 2, 0.03);
  g.stroke();
  for (let k = 1; k < pts.length - 1; k += 2) {
    const [bx, by] = pts[k], br = 0.022 + r() * 0.01;
    g.fillStyle = "#6f7a55";
    g.beginPath();
    g.arc(bx + (r() - 0.5) * 0.05, by - br, br, 0, TAU);
    g.fill();
  }
  featherHex(g, 0.62, 1.0);
}

/** Mangroves (tropical coasts and gulfs): grey mudflat cut by branching tidal creeks, dense dark-green mangrove
 *  canopy hugging the creeks. */
function paintMangrove(g, upx, v) {
  const r = rng(v * 373 + 67);
  const px = 1 / upx;
  hexClip(g, 0.97);
  g.fillStyle = "rgba(120,112,88,.35)";
  g.fillRect(-1.1, -1.1, 2.2, 2.2);
  // Tidal creeks: a main channel with side branches.
  const creeks = [];
  let x = (r() - 0.5) * 0.4, y = -1;
  const main = [[x, y]];
  while (y < 1) main.push([(x += (r() - 0.5) * 0.2), (y += 0.12)]);
  creeks.push([main, 0.05]);
  for (let k = 0; k < 3; k++) {
    const [sx, sy] = main[2 + Math.floor(r() * (main.length - 4))];
    const dir = r() < 0.5 ? -1 : 1;
    let bx = sx, by = sy;
    const b = [[bx, by]];
    for (let s = 0; s < 5; s++) b.push([(bx += dir * (0.1 + r() * 0.06)), (by += (r() - 0.5) * 0.12)]);
    creeks.push([b, 0.025]);
  }
  // Canopy along the creeks (drawn first, so the water cuts through).
  const crowns = [];
  for (const [pts] of creeks) {
    for (const [cx, cy] of pts) {
      for (let k = 0; k < 3; k++) crowns.push([cx + (r() - 0.5) * 0.36, cy + (r() - 0.5) * 0.2, 0.05 + r() * 0.04]);
    }
  }
  crowns.sort((p, q) => p[1] - q[1]);
  for (const [cx, cy, cr] of crowns) {
    g.fillStyle = "rgba(10,30,15,.55)";
    g.beginPath();
    g.ellipse(cx + cr * 0.3, cy + cr * 0.25, cr, cr * 0.7, 0, 0, TAU);
    g.fill();
    const gr = g.createRadialGradient(cx - cr * 0.4, cy - cr * 0.4, cr * 0.05, cx, cy, cr);
    gr.addColorStop(0, "#6f9f58");
    gr.addColorStop(0.5, "#2f6338");
    gr.addColorStop(1, "#173b22");
    g.fillStyle = gr;
    g.beginPath();
    g.ellipse(cx, cy, cr, cr * 0.7, 0, 0, TAU);
    g.fill();
  }
  for (const [pts, wd] of creeks) {
    for (const [col, lw] of [["rgba(80,70,50,.6)", wd * 1.6], ["#4a7f8c", wd]]) {
      g.beginPath();
      pts.forEach(([px2, py2], k) => (k ? g.lineTo(px2, py2) : g.moveTo(px2, py2)));
      g.strokeStyle = col;
      g.lineWidth = Math.max(px, lw);
      g.lineCap = "round";
      g.stroke();
    }
  }
  featherHex(g, 0.6, 0.98);
}
