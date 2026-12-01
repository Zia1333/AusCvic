// Draws the hex world. Two layers:
//  * drawStatic(): everything that only depends on the view, the lens and toggles (ocean, tiles, biome and
//    relief glyphs, rivers, borders, city tiles, resources, edge fog, state names). main.js renders it into an
//    offscreen cache and blits it.
//  * drawOverlay(): hover and selection, drawn every frame on top.
// `vp` is the static layer's viewport: {x0, y0, x1, y1} in km, `s` = css px per km, `dpr` = device pixel ratio.
// World drawing uses transform dpr·s with the origin at (x0, y0); screen-space drawing uses dpr.
//
// The tile ART lives in render/art/: terrain.js (cover + relief glyphs), city.js (city tiles, capital landmark)
// and water.js (ocean texture, foam, lakes, rivers). This file orders the layers and draws the map furniture
// (borders, resources, state names, fog, selection). web/dev/art.html shows every art piece side by side.
import { css, smoothstep } from "../color.js";
import { OCEAN_DEEP_CSS } from "../terrain.js";
import { LABEL_FONT, LABEL_SPACING, stateIndex, stateOutline } from "../world.js";
import { drawIcon, hasIcon } from "../icons.js";
import { drawTerrainGlyphs, drawGroundShapes, GLYPHS_MIN_RPX } from "./art/terrain.js";
import { drawCityTile, cityTileVisible, cityIsDot, metroSpill } from "./art/city.js";
import { drawWater, drawRivers, strokeSegs } from "./art/water.js";
import { lodFor } from "./art/lod.js";
import { clearSprites } from "./art/sprites.js";
import { clearTerrainPlans } from "./art/terrain.js";
import { clearCitySprites } from "./art/city.js";
import { clearWaterPatterns } from "./art/water.js";
import { clearIconCache } from "../icons.js";
import { clearBannerSprites, bannerKeepouts, NATIONAL_ZOOM } from "./banners.js";

export const OCEAN_BG = OCEAN_DEEP_CSS;

/** Drop every cached sprite, pattern and stamp plan the renderer keeps in offscreen canvases (they are blank after
 *  a canvas context loss). The next render repaints what it needs. See render/canvasLoss.js. */
export function resetRenderCaches() {
  clearSprites();
  clearTerrainPlans();
  clearCitySprites();
  clearWaterPatterns();
  clearIconCache();
  clearBannerSprites();
}
export { cityIsDot } from "./art/city.js";

/**
 * z order of the built-in steps of drawStatic(). A registered static layer (app.registerStaticLayer, passed here as
 * opts.layers) with z between two steps draws after the lower one and before the higher one; a layer whose z equals
 * a step's draws right after that step. Suggested slots:
 *   45  tile improvements under the rivers (farms, terrain decals)
 *   55  roads and railroads (above rivers and borders, below the city tiles)
 *   58  restricted ground / protected land hatching on hexes
 *   65  sites on hexes: ports, airports, forts, wonders, district plaques (above city tiles, under the fog)
 *   85  trade routes and other long lines over everything on the map (above resources, below state names)
 *   95  labels above the state names (rarely needed)
 */
export const Z = Object.freeze({
  WATER: 10, LAND: 20, GRID: 30, GLYPHS: 40, RIVERS_BORDERS: 50, CITIES: 60, FOG: 70, RESOURCES: 80, LABELS: 90,
});

/** Is a static layer drawn at this zoom? (its visible() and its minRpx / maxRpx range) */
export function layerActive(l, Rpx) {
  if (!l || typeof l.draw !== "function") return false;
  if (l.minRpx != null && Rpx < l.minRpx) return false;
  if (l.maxRpx != null && Rpx >= l.maxRpx) return false;
  try {
    return typeof l.visible !== "function" || l.visible() !== false;
  } catch (err) {
    layerError(l, "visible", err);
    return false;
  }
}

const failedLayers = new WeakSet();
/** Log a layer's first failure (per layer object) and carry on; the rest of the map still draws. */
export function layerError(l, what, err) {
  if (failedLayers.has(l)) return;
  failedLayers.add(l);
  console.error(`static layer "${l?.id}" ${what}() failed; it is skipped while it keeps failing`, err);
}

// Options handed to a layer's draw() / warm(): the zoom, the visible cells and transform helpers.
function layerOpts(ctx, vp, w, opts, extra) {
  const { s, dpr } = vp;
  const Rpx = w.grid.R * s;
  return {
    Rpx, s, dpr, lod: lodFor(Rpx),
    lens: opts.lens || null, selectedCity: opts.selectedCity || null, showResources: !!opts.showResources,
    snapshot: !!opts.snapshot, app: opts.app || null,
    // ctx back to world units (km, the default when draw() is called) or to screen css px of this canvas
    world: () => ctx.setTransform(dpr * s, 0, 0, dpr * s, -vp.x0 * dpr * s, -vp.y0 * dpr * s),
    screen: () => ctx.setTransform(dpr, 0, 0, dpr, 0, 0),
    toScreen: (x, y) => [(x - vp.x0) * s, (y - vp.y0) * s],
    ...extra,
  };
}

/**
 * Draw the static layer into ctx (see the header for `vp`).
 * opts:
 *   lens            a lenses.json lens or null (terrain)
 *   showResources   draw resource icons
 *   resourceFilter  {types?: Set<typeId>, minValue?: number} | null: only matching resources are drawn
 *   selectedCity    the selected city (passed to the city art as `selected`)
 *   edgeFog = true  sea mist beyond the world's edges
 *   labels = true   the big state names
 *   hits            optional object; gets hits.resources = [{item, x, y, r}] (x, y in km, r in css px)
 *   timings         optional {section: ms} for profiling (registered layers time as "layer:<id>")
 *   layers          registered static layers ({id, z, draw(ctx, vp, w, o), visible?, minRpx?, maxRpx?}, see
 *                   app.registerStaticLayer in main.js), drawn at their z among the steps below (see Z)
 *   app             handed to the layers as o.app
 *   snapshot        true when drawing a share image (layers see o.snapshot)
 *
 * A layer's draw(ctx, vp, w, o) starts in world units (km; o.screen() / o.world() switch transforms) with ctx saved
 * and restored around it. o = {Rpx, s, dpr, lod, lens, selectedCity, showResources, snapshot, app, cells, range,
 * world(), screen(), toScreen(x, y) → css px}. An error is logged once per layer and the layer is skipped.
 */
export function drawStatic(ctx, vp, w, opts) {
  const { grid } = w;
  const { s, dpr } = vp;
  const R = grid.R;
  const Rpx = R * s;
  const lod = lodFor(Rpx);
  const W = w.raw.width, H = w.raw.height;
  const { r0, r1, c0, c1 } = grid.range(vp.x0, vp.y0, vp.x1, vp.y1);
  const worldT = () => ctx.setTransform(dpr * s, 0, 0, dpr * s, -vp.x0 * dpr * s, -vp.y0 * dpr * s);

  const T = opts.timings; // optional {section: ms} for profiling
  let tMark = T ? performance.now() : 0;
  const lap = (name) => {
    if (!T) return;
    const t = performance.now();
    T[name] = (T[name] || 0) + t - tMark;
    tMark = t;
  };
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = OCEAN_BG;
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  worldT();
  if (opts.edgeFog !== false) fillBeyondEdges(ctx, w, W, H);

  // Visible cells, row by row.
  const cells = [];
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) cells.push(r * grid.cols + c);

  // Registered static layers, by z (stable), drawn by upTo(z) before each built-in step.
  const layers = (opts.layers || []).filter((l) => layerActive(l, Rpx)).sort((a, b) => (a.z ?? 0) - (b.z ?? 0));
  let nextLayer = 0;
  let lo = null;
  const upTo = (z) => {
    while (nextLayer < layers.length && (layers[nextLayer].z ?? 0) < z) {
      const l = layers[nextLayer++];
      lo ??= layerOpts(ctx, vp, w, opts, { cells, range: { r0, r1, c0, c1 } });
      ctx.save();
      lo.world();
      try {
        l.draw(ctx, vp, w, lo);
      } catch (err) {
        layerError(l, "draw", err);
      }
      ctx.restore();
      lap(`layer:${l.id}`);
    }
    worldT();
  };
  upTo(Z.WATER);

  // Corners grown by ~0.7px so neighbouring fills overlap (no seams).
  const grow = (R + 0.7 / s) / R;
  const K = grid.corners.map(([x, y]) => [x * grow, y * grow]);
  const tile = (i) => {
    const x = grid.cx(i), y = grid.cy(i);
    ctx.beginPath();
    ctx.moveTo(x + K[0][0], y + K[0][1]);
    for (let k = 1; k < 6; k++) ctx.lineTo(x + K[k][0], y + K[k][1]);
    ctx.fillStyle = w.colors[i];
    ctx.fill();
  };

  // 1. Water tiles, then the water art (texture, per-cell decoration, coast foam).
  for (const i of cells) if (w.water[i]) tile(i);
  drawWater(ctx, vp, w, cells, { Rpx, s, lod });
  lap("water");

  // 2. Land tiles.
  upTo(Z.LAND);
  for (const i of cells) if (!w.water[i]) tile(i);
  lap("land");
  if (w.dim) drawBandEdge(ctx, w, r0, r1, c0, c1, s);

  // 3. Hex grid lines once hexes are big enough to read.
  upTo(Z.GRID);
  if (Rpx > 11) {
    ctx.beginPath();
    for (const i of cells) {
      if (w.water[i]) continue; // open water and lakes read as one surface, without the grid
      const x = grid.cx(i), y = grid.cy(i);
      // Each cell draws its NE, E-side and SE edges (corners 5→0→1→2); together they cover every edge once.
      ctx.moveTo(x + grid.corners[5][0], y + grid.corners[5][1]);
      for (const k of [0, 1, 2]) ctx.lineTo(x + grid.corners[k][0], y + grid.corners[k][1]);
    }
    ctx.lineJoin = "miter";
    ctx.lineCap = "butt";
    ctx.strokeStyle = `rgba(0,0,0,${Math.min(0.14, (Rpx - 11) * 0.012)})`;
    ctx.lineWidth = 1 / s;
    ctx.stroke();
  }

  // 4. Biome + relief glyphs (terrain view only, readable sizes only).
  lap("grid");
  upTo(Z.GLYPHS);
  if (!opts.lens && Rpx > GLYPHS_MIN_RPX) drawTerrainGlyphs(ctx, cells, w, { Rpx, s, lod });
  else if (!opts.lens) drawGroundShapes(ctx, w, { s }); // shapes that read at every zoom (AU salt lakes)
  lap("glyphs");

  // 5. Rivers and borders, clipped to the world rectangle.
  upTo(Z.RIVERS_BORDERS);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, W, H);
  ctx.clip();
  drawRivers(ctx, w, { s, Rpx, lod, lens: !!opts.lens });
  drawBorders(ctx, w, s, Rpx, !!opts.lens);
  ctx.restore();

  // 6. City tiles.
  lap("rivers+borders");
  upTo(Z.CITIES);
  drawCityTiles(ctx, w, Rpx, s, lod, opts.selectedCity || null, vp);
  lap("cities");

  // 7. Sea mist around the edges of the known world.
  upTo(Z.FOG);
  if (opts.edgeFog !== false) drawEdgeFog(ctx, vp, W, H, w.raw.margin);
  lap("fog");

  // 8. Screen-space bits: resources, then the big state names.
  upTo(Z.RESOURCES);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const placed = opts.showResources && w.resources ? drawResources(ctx, vp, w, r0, r1, c0, c1, Rpx, opts.resourceFilter) : [];
  if (opts.hits) opts.hits.resources = placed;
  lap("resources");
  upTo(Z.LABELS);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (opts.labels !== false) {
    // STYLE_AU §5.1 (amended): at the national view (up to NATIONAL_ZOOM × the home fit) the state names are
    // placed before the banners, which collide against them (banners.js reads w.labelShapes); a name moves (never
    // hides) only off the spot of a capital, whose plate is never dropped. Closer in, a name moves off every spot
    // where a banner can stand (banners.js bannerKeepouts), but is never hidden for one.
    const app = opts.app || null;
    const fit = app?.cam?.fitScale;
    const national = fit > 0 && s <= NATIONAL_ZOOM * fit;
    const cities = app?.state?.cities || (opts.banners === false ? null : [...w.cityByCell.values()]);
    const keep = opts.banners === false ? []
      : bannerKeepouts(w, cities, Rpx, s, app?.data?.nation || null, { anchorsOnly: national });
    const shapes = drawStateLabels(ctx, vp, w, Rpx, keep, national);
    if (!opts.snapshot) w.labelShapes = { s, national, quads: shapes };
  }
  lap("labels");
  upTo(Infinity);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function drawCityTiles(ctx, w, Rpx, s, lod, selectedCity, vp) {
  const { grid } = w;
  const R = grid.R;
  // Only cities near the viewport: every tile is a cached sprite, and painting sprites for the whole country at a
  // new zoom is what made the first render at each zoom slow. 3R covers the tallest skyline and the capital dome.
  const m = 3 * R;
  for (const [cell, city] of w.cityByCell) {
    if (!cityTileVisible(city, Rpx)) continue;
    if (vp) {
      const x = grid.cx(cell), y = grid.cy(cell);
      if (x < vp.x0 - m || x > vp.x1 + m || y < vp.y0 - m || y > vp.y1 + m) continue;
    }
    const stateColor = w.stateColor[w.raw.owner[cell]] || [200, 200, 200];
    drawCityTile(ctx, city, grid.cx(cell), grid.cy(cell), R, { Rpx, s, lod, stateColor, seed: cell, selected: city === selectedCity, region: w.region });
  }
  // Big metros spill their mid-rise blocks into the most built-up neighbouring hexes, so a skyline reads as a
  // cluster across several hexes rather than one tower hex in a ring of suburbs.
  for (const [cell, spill] of metroSpill(w)) {
    if (cityIsDot(spill, Rpx) || !cityTileVisible(spill.of, Rpx) || cityIsDot(spill.of, Rpx)) continue;
    const x = grid.cx(cell), y = grid.cy(cell);
    if (vp && (x < vp.x0 - m || x > vp.x1 + m || y < vp.y0 - m || y > vp.y1 + m)) continue;
    const stateColor = w.stateColor[w.raw.owner[cell]] || [200, 200, 200];
    drawCityTile(ctx, spill, x, y, R, { Rpx, s, lod, stateColor, seed: cell });
  }
}



/**
 * Warm the sprite caches for a render of `vp` without drawing anything that matters: paints the terrain-glyph and
 * city-tile sprites that drawStatic() would need at vp.s, so the first real render at that zoom is mostly blits.
 * `ctx` should be a small scratch canvas (the sprites are sized from ctx's transform, not its canvas, and every
 * stamp lands off-canvas). opts: {lens, selectedCity, layers, app}: registered layers with a warm(ctx, vp, w, o)
 * get it called (same o as draw(); paint your sprites, stamps may land anywhere). Used by main.js in idle time for
 * the next zoom steps.
 */
export function warmSprites(ctx, vp, w, opts = {}) {
  const { grid } = w;
  const { s, dpr } = vp;
  const Rpx = grid.R * s;
  const lod = lodFor(Rpx);
  ctx.setTransform(dpr * s, 0, 0, dpr * s, -vp.x0 * dpr * s, -vp.y0 * dpr * s);
  if (!opts.lens && Rpx > GLYPHS_MIN_RPX) {
    const { r0, r1, c0, c1 } = grid.range(vp.x0, vp.y0, vp.x1, vp.y1);
    const cells = [];
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) cells.push(r * grid.cols + c);
    drawTerrainGlyphs(ctx, cells, w, { Rpx, s, lod });
  }
  drawCityTiles(ctx, w, Rpx, s, lod, opts.selectedCity || null, vp);
  const layers = (opts.layers || []).filter((l) => typeof l.warm === "function" && layerActive(l, Rpx));
  if (layers.length) {
    const { r0, r1, c0, c1 } = grid.range(vp.x0, vp.y0, vp.x1, vp.y1);
    const cells = [];
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) cells.push(r * grid.cols + c);
    const lo = layerOpts(ctx, vp, w, opts, { cells, range: { r0, r1, c0, c1 } });
    for (const l of layers) {
      ctx.save();
      lo.world();
      try {
        l.warm(ctx, vp, w, lo);
      } catch (err) {
        layerError(l, "warm", err);
      }
      ctx.restore();
    }
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

// Sea mist around the world rectangle (0, 0, W, H) km. Inside, it thickens over the last FOG_IN of the map (kept
// within the world's margin, so no Australian coast is fogged) to EDGE_A at the edge; outside, it keeps thickening
// over FOG_OUT to FAR_A. FOG_OUT has a screen-px floor, so the ocean and its wave texture (painted over the whole
// canvas) fade out gradually at any zoom and aspect ratio. Before, the mist jumped to 0.92 at the edge: on a portrait
// phone (~0.1 px/km) the top and bottom edges were a hard straight line with flat navy beyond. Drawn as nested
// rectangular rings (Chebyshev distance to the rectangle), so the corners have no seams.
const FOG_RGB = "24,48,74";

// Beyond the map the sea continues in the colour of the edge it adjoins (the mean of that edge's water cells), not the
// flat OCEAN_BG, which is darker than most deep-water tiles and left a straight step at the edge under the mist. The
// wave texture is painted over it like any water. World transform.
const edgeRGB = new WeakMap(); // w.rgb → {top, bottom, left, right} css colours
function fillBeyondEdges(ctx, w, W, H) {
  const rgb = w.rgb, g = w.grid;
  if (!rgb || !g) return;
  let ec = edgeRGB.get(rgb);
  if (!ec) {
    const mean = (cells) => {
      let r = 0, gg = 0, b = 0, n = 0;
      for (const i of cells) {
        if (!w.raw.water[i] || !rgb[i]) continue;
        r += rgb[i][0]; gg += rgb[i][1]; b += rgb[i][2]; n++;
      }
      return n ? `rgb(${Math.round(r / n)},${Math.round(gg / n)},${Math.round(b / n)})` : OCEAN_BG;
    };
    const rowCells = (r) => Array.from({ length: g.cols }, (_, c) => r * g.cols + c);
    const colCells = (c) => Array.from({ length: g.rows }, (_, r) => r * g.cols + c);
    ec = { top: mean(rowCells(0)), bottom: mean(rowCells(g.rows - 1)), left: mean(colCells(0)), right: mean(colCells(g.cols - 1)) };
    edgeRGB.set(rgb, ec);
  }
  const big = 1e5;
  ctx.fillStyle = ec.top; ctx.fillRect(-big, -big, W + 2 * big, big);
  ctx.fillStyle = ec.bottom; ctx.fillRect(-big, H, W + 2 * big, big);
  ctx.fillStyle = ec.left; ctx.fillRect(-big, 0, big, H);
  ctx.fillStyle = ec.right; ctx.fillRect(W, 0, big, H);
}

const EDGE_A = 0.6, FAR_A = 0.9, FOG_RINGS = 16, FOG_IN_KM = 260, FOG_OUT_KM = 260, FOG_OUT_PX = 200;

function drawEdgeFog(ctx, vp, W, H, margin = null) {
  const v = vp, s = vp.s || 1;
  const fin = Math.min(FOG_IN_KM, margin > 0 ? margin * 0.9 : FOG_IN_KM, Math.min(W, H) / 4);
  const fout = Math.max(FOG_OUT_KM, FOG_OUT_PX / s);
  if (v.x0 > fin && v.y0 > fin && v.x1 < W - fin && v.y1 < H - fin) return;
  const fog = (a) => `rgba(${FOG_RGB},${a.toFixed(3)})`;
  const ss = (t) => t * t * (3 - 2 * t);
  const ring = (d0, d1, a) => {
    // the region between the rectangle grown by d0 and by d1 (d < 0 shrinks it)
    ctx.beginPath();
    ctx.rect(-d1, -d1, W + 2 * d1, H + 2 * d1);
    ctx.rect(-d0, -d0, W + 2 * d0, H + 2 * d0);
    ctx.fillStyle = fog(a);
    ctx.fill("evenodd");
  };
  for (let k = 0; k < FOG_RINGS; k++) {
    const t = (k + 0.5) / FOG_RINGS;
    ring(-fin + fin * (k / FOG_RINGS), -fin + fin * ((k + 1) / FOG_RINGS), EDGE_A * ss(t));
    ring(fout * (k / FOG_RINGS), fout * ((k + 1) / FOG_RINGS), EDGE_A + (FAR_A - EDGE_A) * ss(t));
  }
  ring(fout, 1e5, FAR_A);
  // No cloud puffs: soft radial blobs read as a rendering glitch; the flat mist bands read as open sea.
}


function drawBorders(ctx, w, s, Rpx, lens) {
  // Inner colour band per state (strategy-game style), then the edge lines.
  for (const [st, segs] of w.bands) {
    ctx.beginPath();
    for (let k = 0; k < segs.length; k += 8) {
      ctx.moveTo(segs[k], segs[k + 1]);
      ctx.lineTo(segs[k + 2], segs[k + 3]);
      ctx.lineTo(segs[k + 6], segs[k + 7]);
      ctx.lineTo(segs[k + 4], segs[k + 5]);
      ctx.closePath();
    }
    ctx.fillStyle = css(w.stateColor[st], lens ? 0.45 : 0.62);
    ctx.fill();
  }
  // The smoothed shore (render/art/water.js drawShore) draws the waterline; a stroke along the hex edges here would
  // bring the hex staircase back, so it is only drawn when hexes are too small for the shore pass's lobes.
  if (Rpx < 4) strokeSegs(ctx, w.coastLines, "rgba(240,226,180,.5)", 1.1 / s);
  // With a lens on, dark ramp ends (low density, born overseas, IRSD) sit next to the navy ocean: a 1 px light
  // coastline keeps the shore readable, and state lines go up to 0.7 (art director, M2). Lens off is unchanged.
  if (lens) strokeSegs(ctx, w.coastLines, "rgba(239,228,198,.55)", 1 / s);
  strokeSegs(ctx, w.stateLines, `rgba(15,10,5,${lens ? 0.7 : 0.55})`, Math.max(0.8, Math.min(2, Rpx * 0.08)) / s);
  strokeSegs(ctx, w.nationLines, "rgba(255,232,160,.85)", Math.max(1.2, Math.min(3, Rpx * 0.12)) / s);
}


export function hexPath(ctx, grid, i, f = 1) {
  const x = grid.cx(i), y = grid.cy(i);
  ctx.beginPath();
  ctx.moveTo(x + grid.corners[0][0] * f, y + grid.corners[0][1] * f);
  for (let k = 1; k < 6; k++) ctx.lineTo(x + grid.corners[k][0] * f, y + grid.corners[k][1] * f);
  ctx.closePath();
}


// --- resources (screen space) --------------------------------------------------------------------------------------

export const RESOURCE_MIN_RPX = 11; // below this only each state's headline sites show (overview mode)
const RESOURCE_OVERVIEW_MIN_RPX = 2.5; // nothing at all below this
const RESOURCE_OVERVIEW_PER_STATE = 2;
// Slots inside a hex (in R units) for 1, 2 and 3 icons; city cells push them off the skyline.
const RES_SLOTS = {
  free: [[[0, 0.08]], [[-0.36, 0.12], [0.36, 0.12]], [[-0.4, 0.22], [0.4, 0.22], [0, -0.34]]],
  city: [[[0.46, 0.4]], [[0.46, 0.4], [-0.46, 0.4]], [[0.46, 0.4], [-0.46, 0.4], [0, 0.66]]],
};

/** Icon diameter (css px) for a resource at this zoom; very large sites get a boost. */
export function resourceIconSize(Rpx, norm = 0) {
  if (Rpx < RESOURCE_MIN_RPX) return 11 + 3 * smoothstep(RESOURCE_OVERVIEW_MIN_RPX, RESOURCE_MIN_RPX, Rpx) + 3 * smoothstep(0.6, 1, norm);
  const base = Math.max(16, Math.min(24, 16 + (Rpx - RESOURCE_MIN_RPX) * 0.2));
  return base + 5 * smoothstep(0.45, 1, norm);
}

// Zoomed out: each state's few headline sites, so the resource layer still says something at the national view.
// US: per state, the biggest site of each type (relative to the largest site of that type nationally), then up to
// RESOURCE_OVERVIEW_PER_STATE of distinct types, with types already picked often elsewhere discounted so the
// overview isn't a wall of coal plants.
// AU (resources.json ranking rule "score", DATA_CONTRACTS "AU M3"): each state's top RESOURCE_OVERVIEW_PER_STATE items
// of distinct types by `score` (ties: the earlier type, then the larger value), with no discount. Sites of an
// "operating" type with no published value (score 0) still count. Offshore items count in their `state`, not in the
// owner of their (water) cell; every item counts in its `state` when that is a known abbreviation. Cached on the prepared resources as Map<cell, item>.
function overviewItems(w, filter = null, sig = "") {
  const res = w.resources;
  if (res.overview && res.overviewSig === sig) return res.overview;
  const owner = w.raw.owner;
  const stateByAbbr = new Map((w.raw.states || []).map((s, k) => [s.abbr, k]));
  // An item counts in the state the source files it under (`state`), which for offshore items is never the owner of
  // their water cell; without a known `state` (US files), the owner of its cell.
  const stateOf = (it, i) => {
    const o = owner[i];
    return stateByAbbr.get(it.state) ?? (o != null && o >= 0 ? o : -1);
  };
  const better = res.byScore ? (a, b) => res.cmp(a, b) < 0 : (a, b) => (res.norm.get(a) ?? 0) > (res.norm.get(b) ?? 0);
  const cand = new Map(); // state -> Map<type, item>
  for (const [i, list] of res.byCell) {
    for (const it of list) {
      if (filter && !filter(it)) continue;
      const st = stateOf(it, i);
      if (st < 0) continue;
      if (!cand.has(st)) cand.set(st, new Map());
      const m = cand.get(st);
      const cur = m.get(it.type);
      if (!cur || better(it, cur)) m.set(it.type, it);
    }
  }
  const used = new Map();
  const out = new Map();
  const states = [...cand.keys()].sort((a, b) => a - b);
  for (let round = 0; round < RESOURCE_OVERVIEW_PER_STATE; round++) {
    for (const st of states) {
      const m = cand.get(st);
      let best = null, bestScore = 0.02;
      for (const it of m.values()) {
        if (out.has(it.cell)) continue;
        if (res.byScore) {
          if (!best || better(it, best)) best = it;
          continue;
        }
        const score = (res.norm.get(it) ?? 0) * 0.8 ** (used.get(it.type) ?? 0);
        if (score > bestScore) { best = it; bestScore = score; }
      }
      if (!best) continue;
      out.set(best.cell, best);
      m.delete(best.type);
      used.set(best.type, (used.get(best.type) ?? 0) + 1);
    }
  }
  res.overview = out;
  res.overviewSig = sig;
  return out;
}

/** A predicate for app.state.resourceFilter ({types?: Set<typeId>, minValue?: number}), or null for "all". */
export function resourcePredicate(f) {
  if (!f || (!f.types && !(f.minValue > 0))) return null;
  return (it) => (!f.types || f.types.has(it.type)) && (!(f.minValue > 0) || (Number.isFinite(it.value) && it.value >= f.minValue));
}
/** A string that changes whenever the filter's effect changes (for cache keys). */
export function resourceFilterSig(f) {
  if (!f) return "";
  return `${f.types ? [...f.types].sort().join(",") : "*"}|${f.minValue ?? ""}`;
}

function drawResources(ctx, vp, w, r0, r1, c0, c1, Rpx, filterSpec = null) {
  if (Rpx < RESOURCE_OVERVIEW_MIN_RPX) return [];
  const filter = resourcePredicate(filterSpec);
  const overview = Rpx < RESOURCE_MIN_RPX ? overviewItems(w, filter, resourceFilterSig(filterSpec)) : null;
  const { grid } = w;
  const R = grid.R;
  const { typeById, byCell, norm } = w.resources;
  const perCell = overview ? 1 : Rpx < 26 ? 1 : Rpx < 42 ? 2 : 3;
  const badges = !overview && Rpx >= 24;
  const toS = (x, y) => [(x - vp.x0) * vp.s, (y - vp.y0) * vp.s];

  // Visible cells, best first (the first item of each list is that cell's best), so the most important
  // sites win the screen-space declutter below.
  const cells = [];
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const i = r * grid.cols + c;
      if (overview) {
        const it = overview.get(i);
        if (it) cells.push([i, [it]]);
        continue;
      }
      let list = byCell.get(i);
      if (list && filter) list = list.filter(filter);
      if (list && list.length) cells.push([i, list]);
    }
  }
  // AU (score ranking): the best item of each hex by score, with no category order; US: energy first.
  const prio = overview || w.resources.byScore ? (it) => -(norm?.get(it) ?? 0) : (it) => typeById.get(it.type).cat * 2 - (norm?.get(it) ?? 0);
  cells.sort((a, b) => prio(a[1][0]) - prio(b[1][0]));

  const placed = []; // [x, y, r]
  // Zoomed out, icons keep clear of each other (fewer, more important ones); zoomed in they may touch.
  const gap = overview ? 1.6 ** 2 : (1.3 - 0.45 * smoothstep(13, 30, Rpx)) ** 2;
  const free = (x, y, r) => placed.every(([px, py, pr]) => (px - x) ** 2 + (py - y) ** 2 > (pr + r) ** 2 * gap);
  const draws = [], extras = [];
  for (const [i, list] of cells) {
    const n = Math.min(perCell, list.length);
    const slots = overview ? [[0, 0]] : RES_SLOTS[w.cityByCell.has(i) ? "city" : "free"][n - 1];
    let shown = 0, last = null;
    for (let k = 0; k < n; k++) {
      const it = list[k];
      const size = resourceIconSize(Rpx, norm?.get(it) ?? 0);
      const [sx, sy] = toS(grid.cx(i) + slots[k][0] * R, grid.cy(i) + slots[k][1] * R);
      if (!free(sx, sy, size / 2)) continue;
      placed.push([sx, sy, size / 2]);
      draws.push({ it, sx, sy, size, dim: w.dim && w.dim[i] });
      shown++;
      last = [sx, sy, size];
    }
    if (badges && last && list.length > shown) extras.push([last, list.length - shown]);
  }

  // Draw lowest priority first so the important ones sit on top where they touch.
  for (let k = draws.length - 1; k >= 0; k--) {
    const { it, sx, sy, size, dim } = draws[k];
    const t = typeById.get(it.type);
    if (dim) ctx.globalAlpha = 0.45;
    // medallions carry their own soft cast shadow; the value-pip ring shows the site's size within its type
    const id = t.icon || `r-${t.id}`;
    const pips = Math.max(1, Math.round((norm?.get(it) ?? 0) * 5));
    if (!hasIcon(id) || !drawIcon(ctx, id, sx, sy, size, { bg: t.color || "#24384f", pips })) {
      ctx.beginPath();
      ctx.arc(sx, sy, size / 2, 0, Math.PI * 2);
      ctx.fillStyle = css(t.rgb);
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "#c9a45c";
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  ctx.font = "700 9px -apple-system, system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const [[sx, sy, size], n] of extras) {
    const text = `+${n}`;
    const bw = Math.max(14, ctx.measureText(text).width + 7), bh = 12;
    const bx = sx + size * 0.32, by = sy - size * 0.5 - 1;
    pill(ctx, bx, by, bw, bh);
    ctx.fillStyle = "rgba(18,14,8,.92)";
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = "#c9a45c";
    ctx.stroke();
    ctx.fillStyle = "#f6e7bf";
    ctx.fillText(text, bx + bw / 2, by + bh / 2 + 0.5);
  }
  // Where each icon landed, in km (so hit tests and highlight rings survive pans of the cached layer).
  return draws.map((d) => ({ item: d.it, x: vp.x0 + d.sx / vp.s, y: vp.y0 + d.sy / vp.s, r: d.size / 2 }));
}

function pill(ctx, x, y, w, h) {
  const r = h / 2;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arc(x + w - r, y + r, r, -Math.PI / 2, Math.PI / 2);
  ctx.lineTo(x + r, y + h);
  ctx.arc(x + r, y + r, r, Math.PI / 2, (3 * Math.PI) / 2);
  ctx.closePath();
}

// --- lens band edge ------------------------------------------------------------------------------------------------

// A thin bright line where in-band cells meet dimmed US cells, so the selected range reads as a region.
function drawBandEdge(ctx, w, r0, r1, c0, c1, s) {
  const { grid, dim } = w;
  const owner = w.raw.owner;
  ctx.beginPath();
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const i = r * grid.cols + c;
      if (owner[i] < 0 || dim[i]) continue;
      const x = grid.cx(i), y = grid.cy(i);
      for (let d = 0; d < 6; d++) {
        const j = grid.neighbour(i, d);
        if (j < 0 || owner[j] < 0 || !dim[j]) continue;
        const [ax, ay] = grid.corners[d], [bx, by] = grid.corners[(d + 1) % 6];
        ctx.moveTo(x + ax, y + ay);
        ctx.lineTo(x + bx, y + by);
      }
    }
  }
  ctx.lineCap = "round";
  ctx.strokeStyle = "rgba(10,8,4,.55)";
  ctx.lineWidth = 3 / s;
  ctx.stroke();
  ctx.strokeStyle = "rgba(255,236,170,.85)";
  ctx.lineWidth = 1.3 / s;
  ctx.stroke();
}

// --- state names (screen space) ------------------------------------------------------------------------------------

export function stateLabelAlpha(lbl, Rpx, s, au = false) {
  const px = lbl.size * s;
  // AU (STYLE_AU.md §3.2): a full name that nearly fits is shown at the 9 px floor, so it fades in from ~6 px.
  if (au && lbl.text.length > 3) return smoothstep(4.5, 6.5, px) * (1 - smoothstep(13, 22, Rpx));
  return smoothstep(8, 13, px) * (1 - smoothstep(13, 22, Rpx));
}

/** Minimum readable size (css px) of a full state name in AU. */
const AU_LABEL_MIN_PX = 9;

/** Corners of a label's own rotated box (screen px): centre (x, y), half sizes (hw, hh), angle. */
function labelCorners(x, y, hw, hh, ang) {
  const c = Math.cos(ang), s = Math.sin(ang);
  return [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([u, v]) => [x + u * c - v * s, y + u * s + v * c]);
}

/** Separating-axis test of two convex quads (4 corners each): true when they overlap. */
function quadsOverlap(P, Q) {
  for (const poly of [P, Q]) {
    for (let k = 0; k < 4; k++) {
      const [x0, y0] = poly[k], [x1, y1] = poly[(k + 1) % 4];
      const nx = y0 - y1, ny = x1 - x0;
      let pMin = Infinity, pMax = -Infinity, qMin = Infinity, qMax = -Infinity;
      for (const [x, y] of P) { const d = x * nx + y * ny; pMin = Math.min(pMin, d); pMax = Math.max(pMax, d); }
      for (const [x, y] of Q) { const d = x * nx + y * ny; qMin = Math.min(qMin, d); qMax = Math.max(qMax, d); }
      if (pMax <= qMin || qMax <= pMin) return false;
    }
  }
  return true;
}

// Cells per state (for sizing postal-code labels of small states). Cached on w.
function stateCells(w) {
  if (!w._stateCells) {
    const n = new Int32Array(w.raw.states.length);
    for (const o of w.raw.owner) if (o >= 0) n[o]++;
    w._stateCells = n;
  }
  return w._stateCells;
}

function drawStateLabels(ctx, vp, w, Rpx, keep = [], national = false) {
  const { s } = vp;
  // Banner keep-outs (world km, banners.js bannerKeepouts) in this canvas's css px, as boxes and as quads.
  const keepBox = keep.map((k) => [(k.x0 - vp.x0) * s, (k.y0 - vp.y0) * s, (k.x1 - vp.x0) * s, (k.y1 - vp.y0) * s]);
  const keepQuad = keepBox.map(([a, b, c, d]) => labelCorners((a + c) / 2, (b + d) / 2, (c - a) / 2, (d - b) / 2, 0));
  // A moved label's centre must stay on its own state's land.
  const inState = (lbl, sx, sy) => {
    const cell = w.grid.cellAt(sx / s + vp.x0, sy / s + vp.y0);
    return cell >= 0 && w.raw.owner[cell] === lbl.state;
  };
  // Second anchors: the state's own hexes on this canvas (css px), nearest the home spot first, thinned to ~48.
  const anchorsFor = (lbl, hx, hy) => {
    const out = [];
    const owner = w.raw.owner;
    for (let i = 0; i < owner.length; i++) {
      if (owner[i] !== lbl.state) continue;
      const x = (w.grid.cx(i) - vp.x0) * s, y = (w.grid.cy(i) - vp.y0) * s;
      if (x >= 0 && y >= 0 && x <= vp.cssW && y <= vp.cssH) out.push([x, y, Math.hypot(x - hx, y - hy)]);
    }
    out.sort((a, b) => a[2] - b[2]);
    const step = Math.max(1, Math.ceil(out.length / 48));
    return out.filter((_, k) => k % step === 0);
  };
  const spaced = "letterSpacing" in ctx;
  const cells = stateCells(w);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  // Biggest labels first; a label that would collide with one already placed is dropped.
  const order = [...w.stateLabels].sort((a, b) => b.size - a.size);
  const placed = [];
  // The placed names as quads in world km (a box [x0, y0, x1, y1] becomes its 4 corners), for banners.js.
  const placedWorld = () => placed.map((p) => (p.length === 4 && !Array.isArray(p[0])
    ? [[p[0], p[1]], [p[2], p[1]], [p[2], p[3]], [p[0], p[3]]] : p)
    .map(([x, y]) => [x / s + vp.x0, y / s + vp.y0]));
  // AU (STYLE_AU.md §3.2): labels collide by their own rotated boxes, not by axis-aligned bounds, and full names
  // have a 9 px floor; a two-line label (NORTHERN / TERRITORY) stacks its lines. The US keeps its original rules.
  const au = w.region === "au";
  // Two passes: every name that fits its home spot first; then the ones a banner displaced try nearby spots, so a
  // moved name never takes another state's home spot.
  const displaced = [];
  // moved: false = the home spot only; true = slides along / across its line; "anchor" = second anchors inside
  // the state; "force" = home, ignoring banners (a name is never hidden for a banner). shrink scales the size
  // (never under the 9 px floor; 0 = the floor).
  const place = (lbl, moved, shrink = 1) => {
    let a = stateLabelAlpha(lbl, Rpx, s, au);
    const abbr = lbl.text.length <= 3;
    // AU national view (STYLE_AU §3.2, amended): every state and territory is named, small ones at the 9 px floor.
    if (au && national && !abbr) a = 1;
    if (a < 0.02 && !(au && abbr)) return false;
    let px = Math.min(lbl.size * s, 110);
    if (shrink < 1) px = Math.max(AU_LABEL_MIN_PX, px * shrink);
    if (au && !abbr) px = Math.max(px, AU_LABEL_MIN_PX);
    if (abbr && au) {
      // AU (STYLE_AU.md §3.2): the ACT is the only abbreviation; it sits at the 9 px floor from the national view
      // until the state names fade out, beside its tiny territory rather than inside it.
      px = 9 + Math.min(4, Math.max(0, (Rpx - 6) * 0.5));
      a = national ? 1 : smoothstep(3.5, 4.5, Rpx) * (1 - smoothstep(13, 22, Rpx));
      if (a < 0.02) return false;
    } else if (abbr) {
      // Small states (DE, RI, CT, NJ, MD, DC...): a modest postal code that must fit the state on screen.
      const extent = Math.sqrt(cells[lbl.state] || 1) * Rpx * 1.6;
      px = Math.min(px, 15, extent * 0.42);
      if (px < 9) return false;
      a = Math.min(a, smoothstep(9, 11, px));
    }
    let sx = (lbl.x - vp.x0) * s, sy = (lbl.y - vp.y0) * s;
    if (sx < -600 || sy < -200 || sx > vp.cssW + 600 || sy > vp.cssH + 200) return false;
    const lines = au && lbl.lines ? lbl.lines : [lbl.text];
    const lineGap = px * 1.12; // baseline to baseline of a two-line label
    if (au) {
      // The text's own rotated box (approximate width from the em estimate).
      const longest = Math.max(...lines.map((t) => t.length));
      const tw = px * (longest * 0.78 + LABEL_SPACING * (longest - 1)), th = px * 0.8 + lineGap * (lines.length - 1);
      // Over a banner's spot: slide along the label's own line, then off it, keeping to the state; else drop it.
      const spot = labelSpot(lbl, sx, sy, tw, th, (x, y) => labelCorners(x, y, tw / 2, th / 2, lbl.angle),
        (q) => !placed.some((p) => quadsOverlap(p, q)), (q) => !keepQuad.some((k) => quadsOverlap(k, q)), inState, moved, anchorsFor);
      if (spot === BANNER) displaced.push(lbl);
      if (!spot || spot === BANNER) return false;
      [sx, sy] = spot.at;
      placed.push(spot.shape);
    } else {
      // Axis-aligned box of the rotated text (approximate width from the em estimate).
      const tw = px * (lbl.text.length * 0.78 + LABEL_SPACING * (lbl.text.length - 1)), th = px * 0.8;
      const c = Math.abs(Math.cos(lbl.angle)), sn = Math.abs(Math.sin(lbl.angle));
      const bw = (tw * c + th * sn) / 2, bh = (tw * sn + th * c) / 2;
      const hit = (A, B) => A[0] < B[2] && B[0] < A[2] && A[1] < B[3] && B[1] < A[3];
      const spot = labelSpot(lbl, sx, sy, tw, th, (x, y) => [x - bw, y - bh, x + bw, y + bh],
        (b) => !placed.some((p) => hit(b, p)), (b) => !keepBox.some((k) => hit(k, b)), inState, moved, anchorsFor);
      if (spot === BANNER) displaced.push(lbl);
      if (!spot || spot === BANNER) return false;
      [sx, sy] = spot.at;
      placed.push(spot.shape);
    }
    if (lines.length > 1) {
      lines.forEach((text, k) => drawLabelText(ctx, { ...lbl, text }, sx, sy, px, a, abbr, spaced, (k - (lines.length - 1) / 2) * lineGap));
      return true;
    }
    drawLabelText(ctx, lbl, sx, sy, px, a, abbr, spaced, 0);
    return true;
  };
  for (const lbl of order) place(lbl, false);
  for (const lbl of displaced) {
    if (LABEL_SHRINKS.some((k) => place(lbl, true, k))) continue;
    if (LABEL_SHRINKS.some((k) => place(lbl, "anchor", k))) continue;
    place(lbl, "force", 0);
  }
  return placedWorld();
}

// Offsets tried for a state name that sits under a banner's spot: along its own line (shares of its width) and
// across it (shares of its height), nearest first (a step across counts as much as a quarter width along).
const LABEL_SLIDES = (() => {
  const out = [];
  for (const u of [0, -0.1, 0.1, -0.2, 0.2, -0.3, 0.3, -0.4, 0.4, -0.5, 0.5]) {
    for (const v of [0, -0.8, 0.8, -1.4, 1.4, -2.2, 2.2]) out.push([u, v]);
  }
  return out.sort((p, q) => Math.hypot(p[0], p[1] / 4) - Math.hypot(q[0], q[1] / 4));
})();

const LABEL_SHRINKS = [1, 0.8, 0.65, 0]; // sizes a displaced name tries (0 = the 9 px floor)
const BANNER = { banner: true }; // labelSpot: the home spot is free of names but under a banner

/**
 * A spot for a label of tw × th css px near (sx, sy): {at: [x, y], shape}, null (dropped) or BANNER. shapeAt(x, y)
 * builds its collision shape; free(shape) = clear of the names placed so far; clear(shape) = clear of the banners;
 * inState(lbl, x, y) keeps a moved label on its state. moved = false tries the home spot only (another name there:
 * null, as before; a banner there: BANNER, so the caller retries it after the other names); true tries the slides.
 */
function labelSpot(lbl, sx, sy, tw, th, shapeAt, free, clear, inState, moved = false, anchorsFor = null) {
  const c = Math.cos(lbl.angle), sn = Math.sin(lbl.angle);
  if (!moved) {
    const shape = shapeAt(sx, sy);
    if (!free(shape)) return null;
    return clear(shape) ? { at: [sx, sy], shape } : BANNER;
  }
  if (moved === "force") {
    // Never hidden for a banner: the first spot clear of the other names (home, slides, then second anchors).
    const spots = LABEL_SLIDES.map(([u, v]) => [sx + u * tw * c - v * th * sn, sy + u * tw * sn + v * th * c, true]);
    for (const [x, y] of anchorsFor ? anchorsFor(lbl, sx, sy) : []) spots.push([x, y, false]);
    for (const [x, y, slid] of spots) {
      const shape = shapeAt(x, y);
      if (free(shape) && (!slid || (x === sx && y === sy) || inState(lbl, x, y))) return { at: [x, y], shape };
    }
    return null;
  }
  if (moved === "anchor") {
    for (const [x, y] of anchorsFor ? anchorsFor(lbl, sx, sy) : []) {
      const shape = shapeAt(x, y);
      if (free(shape) && clear(shape)) return { at: [x, y], shape };
    }
    return null;
  }
  for (const [u, v] of LABEL_SLIDES) { // the home spot again too: a shrunk name may fit it
    const x = sx + u * tw * c - v * th * sn, y = sy + u * tw * sn + v * th * c;
    const shape = shapeAt(x, y);
    if (free(shape) && clear(shape) && inState(lbl, x, y)) return { at: [x, y], shape };
  }
  return null;
}

/** One line of a state label, centred at (sx, sy) and rotated by lbl.angle, `dy` px below the centre line. */
function drawLabelText(ctx, lbl, sx, sy, px, a, abbr, spaced, dy) {
  {
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(lbl.angle);
    if (dy) ctx.translate(0, dy);
    ctx.font = `${abbr ? "bold " : ""}${px.toFixed(1)}px ${LABEL_FONT}`;
    ctx.lineWidth = Math.max(abbr ? 2.5 : 1.5, px * 0.07);
    ctx.strokeStyle = `rgba(25,18,10,${(abbr ? 0.6 : 0.45) * a})`;
    ctx.fillStyle = `rgba(255,246,222,${(abbr ? 0.8 : 0.72) * a})`;
    const gap = px * (abbr ? 0.12 : LABEL_SPACING);
    if (spaced) {
      ctx.letterSpacing = `${gap.toFixed(1)}px`;
      // letterSpacing also adds space after the last glyph; shift by half of it to stay centred.
      ctx.strokeText(lbl.text, gap / 2, 0);
      ctx.fillText(lbl.text, gap / 2, 0);
      ctx.letterSpacing = "0px";
    } else {
      const widths = [...lbl.text].map((ch) => ctx.measureText(ch).width);
      let x = -(widths.reduce((p, q) => p + q, 0) + gap * (widths.length - 1)) / 2;
      ctx.textAlign = "left";
      [...lbl.text].forEach((ch, k) => {
        ctx.strokeText(ch, x, 0);
        ctx.fillText(ch, x, 0);
        x += widths[k] + gap;
      });
      ctx.textAlign = "center";
    }
    ctx.restore();
  }
}

// --- per-frame overlay ------------------------------------------------------------------------------------------

const reducedMotion = (() => {
  try {
    return matchMedia("(prefers-reduced-motion: reduce)");
  } catch {
    return { matches: false };
  }
})();

// The selected state's border pulses for a short while after it is selected, then rests on a still frame, so an
// idle map draws nothing. The pulse period is 2π·420 ms; the animation stops 1.5 periods in, where the pulse is
// back at 0.6 (the still / reduced-motion value), so the hand-off is seamless.
const SELECT_ANIM_MS = Math.round(420 * (3 * Math.PI - Math.asin(0.2))); // ≈ 3.87 s
let selAnim = { key: null, t0: 0 };

/** True while the overlay animates (the selected state's border); main's draw loop keeps requesting frames. */
export function isAnimating(state) {
  if (state?.selectedState == null || reducedMotion.matches) return false;
  // A selection the overlay has not drawn yet starts its animation on the next frame.
  return selAnim.key !== state.selectedState || performance.now() - selAnim.t0 < SELECT_ANIM_MS;
}

// Selected state (dim the rest, glowing marching border), hover outline and the selected city's ring.
// ctx is in world transform. `now` (ms) drives the animation; it defaults to performance.now().
export function drawOverlay(ctx, cam, w, state, now = performance.now()) {
  const { grid } = w;
  const s = cam.scale;
  const si = state.selectedState != null ? stateIndex(w, state.selectedState) : -1;
  // now === 0 (share images) draws the still frame and leaves the live animation's clock alone.
  if (now && selAnim.key !== state.selectedState) selAnim = { key: state.selectedState, t0: now };
  const t = now && !reducedMotion.matches && si >= 0 ? Math.min(SELECT_ANIM_MS, Math.max(0, now - selAnim.t0)) : -1;
  if (si >= 0) drawSelectedState(ctx, cam, w, si, t);
  if (state.selectedCity && state.selectedCity.cell != null) {
    const i = state.selectedCity.cell;
    hexPath(ctx, grid, i, 1.0);
    ctx.lineJoin = "round";
    ctx.strokeStyle = `rgba(255,214,110,.5)`;
    ctx.lineWidth = Math.max(5 / s, grid.R * 0.16);
    ctx.stroke();
    ctx.strokeStyle = "#ffe9a8";
    ctx.lineWidth = Math.max(2 / s, grid.R * 0.05);
    ctx.stroke();
  }
  if (state.hoverCell >= 0) {
    hexPath(ctx, grid, state.hoverCell);
    ctx.strokeStyle = "rgba(255,240,200,.9)";
    ctx.lineWidth = 2 / s;
    ctx.stroke();
  }
}

let dimPath = null, dimFor = -1, dimWorld = null;
// t: ms into the selection animation (it rests at SELECT_ANIM_MS), or -1 for the still frame.
function drawSelectedState(ctx, cam, w, si, t) {
  const s = cam.scale;
  const o = stateOutline(w, si);
  // Everything outside the state, as one even-odd path: a big rectangle with the state's loops cut out.
  if (dimFor !== si || dimWorld !== w) {
    dimPath = new Path2D();
    dimPath.rect(-1e5, -1e5, 2e5 + w.raw.width, 2e5 + w.raw.height);
    dimPath.addPath(o.path);
    dimFor = si;
    dimWorld = w;
  }
  ctx.save();
  ctx.fillStyle = "rgba(6,10,18,.4)";
  ctx.fill(dimPath, "evenodd");
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  const pulse = t >= 0 ? 0.5 + 0.5 * Math.sin(t / 420) : 0.6;
  // Glow: wide soft strokes under a crisp line.
  ctx.strokeStyle = `rgba(255,200,90,${0.12 + 0.1 * pulse})`;
  ctx.lineWidth = 11 / s;
  ctx.stroke(o.path);
  ctx.strokeStyle = `rgba(255,214,120,${0.28 + 0.14 * pulse})`;
  ctx.lineWidth = 5.5 / s;
  ctx.stroke(o.path);
  ctx.strokeStyle = "rgba(30,20,6,.85)";
  ctx.lineWidth = 3.2 / s;
  ctx.stroke(o.path);
  ctx.strokeStyle = "#ffe7a3";
  ctx.lineWidth = 2 / s;
  ctx.setLineDash([9 / s, 6 / s]);
  ctx.lineDashOffset = -((Math.max(0, t) / 1000) * 22) / s;
  ctx.stroke(o.path);
  ctx.restore();
}
