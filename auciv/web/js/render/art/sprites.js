// Shared sprite cache for the tile-art modules (render/art/*): small offscreen canvases painted once per
// (key, size bucket) and stamped with drawImage, so rich vector art costs one blit per use.
//
// Units. A sprite is painted in "art units" chosen by the caller (terrain.js uses 1 unit = the hex radius R).
// `upx` = device pixels per art unit at the current zoom; it is rounded to a quarter-octave bucket, so every zoom
// between two buckets shares the same canvases and a sprite is never scaled by more than ~9% when drawn.
//
//   bucketPx(upx, {min, max}) → number        the bucket for a device-px-per-unit value
//   deviceScale(ctx) → number                  device px per user unit of ctx's current transform
//   getSprite(key, upx, box, paint) → sprite   cached; box = {x0, y0, x1, y1} in art units around the anchor
//                                              (0, 0); paint(g, upx) draws in art units (the transform is set,
//                                              1 device px = 1 / upx units). Returns {canvas, sx, sy, pw, ph, x0,
//                                              y0, w, h}: the (sx, sy, pw, ph) px rectangle of canvas, an atlas page
//                                              shared with other sprites; x0, y0, w, h in art units.
//   drawSprite(ctx, spr, x, y, k)               draw with the anchor at (x, y) in ctx user units, k user units per
//                                              art unit (terrain.js: k = R km, times any size jitter)
//   makePattern(ctx, key, sizePx, dpr, paint) → CanvasPattern   a cached repeating tile of sizePx css px
//                                              (paint(g, size) in css px; wrap shapes yourself, see wrapDraw)
//   rng(seed) → () => [0, 1)                    small deterministic PRNG (mulberry32) for painting variants
//   spriteStats()                               {count, pixels, hits, misses, painted ms} for profiling
//   clearSprites()                              drop everything (after a palette change or a context loss)
//
// Memory: sprites share a few atlas pages (see place()); whole pages are evicted least-recently-used once the cache
// holds more than BUDGET_PX device pixels.

import { newCanvas } from "../canvasLoss.js";

const BUDGET_PX = 24e6; // ~96 MB of RGBA at most
const cache = new Map(); // key → sprite (a rectangle of an atlas page, see place())
const stats = { count: 0, canvases: 0, pixels: 0, hits: 0, misses: 0, painted: 0 };


/** Quarter-octave bucket of a device-px-per-unit value, clamped to [min, max]. */
export function bucketPx(upx, { min = 4, max = 256 } = {}) {
  const v = Math.min(max, Math.max(min, upx || min));
  return Math.pow(2, Math.round(Math.log2(v) * 4) / 4);
}

/** Device pixels per user unit of ctx's current transform (assumes no skew). */
export function deviceScale(ctx) {
  const t = ctx.getTransform();
  return Math.hypot(t.a, t.b) || 1;
}

export function getSprite(key, upx, box, paint) {
  const k = `${key}@${upx}`;
  let spr = cache.get(k);
  if (spr) {
    stats.hits++;
    spr.store.used = ++tick;
    return spr;
  }
  stats.misses++;
  const t0 = typeof performance !== "undefined" ? performance.now() : 0;
  const pw = Math.max(1, Math.ceil((box.x1 - box.x0) * upx));
  const ph = Math.max(1, Math.ceil((box.y1 - box.y0) * upx));
  const slot = place(pw, ph);
  const g = slot.store.g;
  g.save();
  // The clip keeps the paint (and any compositing, such as destination-in) inside this sprite's cell of the page.
  g.beginPath();
  g.rect(slot.sx, slot.sy, pw, ph);
  g.clip();
  g.setTransform(upx, 0, 0, upx, slot.sx - box.x0 * upx, slot.sy - box.y0 * upx);
  g.lineCap = "round";
  g.lineJoin = "round";
  paint(g, upx);
  g.restore();
  spr = { canvas: slot.store.cv, sx: slot.sx, sy: slot.sy, pw, ph, x0: box.x0, y0: box.y0, w: pw / upx, h: ph / upx, store: slot.store };
  slot.store.keys.push(k);
  slot.store.used = ++tick;
  cache.set(k, spr);
  stats.count++;
  if (t0) stats.painted += performance.now() - t0;
  evict();
  return spr;
}

// Atlas. Chrome starts dropping the 2D contexts of a renderer process (and loses and restores them in a loop) once
// about 512 canvases are alive, and the terrain art alone made ~1,800 sprites. So sprites up to PACK_MAX px a side
// are packed on shelves into shared PAGE × PAGE canvases; bigger ones get a canvas of their own. A page is never
// repacked: the budget evicts whole pages (least recently used first), and a stamp plan that still holds a sprite of
// an evicted page keeps drawing from it until the plan goes.
const PAGE = 1024, PACK_MAX = 256, PAD = 2;
const stores = new Set(); // {cv, g, px, used, keys}
let cur = null; // the page being filled: {store, x, y, rowH}
let tick = 0;

function newStore(w, h) {
  const cv = newCanvas(w, h);
  const st = { cv, g: cv.getContext("2d"), px: w * h, used: ++tick, keys: [] };
  stores.add(st);
  stats.canvases++;
  stats.pixels += st.px;
  return st;
}

function place(pw, ph) {
  if (pw > PACK_MAX || ph > PACK_MAX) return { store: newStore(pw, ph), sx: 0, sy: 0 };
  if (cur && cur.x + pw > PAGE) {
    cur.x = 0;
    cur.y += cur.rowH + PAD;
    cur.rowH = 0;
  }
  if (!cur || cur.y + ph > PAGE || !stores.has(cur.store)) cur = { store: newStore(PAGE, PAGE), x: 0, y: 0, rowH: 0 };
  const slot = { store: cur.store, sx: cur.x, sy: cur.y };
  cur.x += pw + PAD;
  cur.rowH = Math.max(cur.rowH, ph);
  return slot;
}

function dropStore(st) {
  stores.delete(st);
  for (const k of st.keys) {
    if (cache.get(k)?.store !== st) continue;
    cache.delete(k);
    stats.count--;
  }
  stats.canvases--;
  stats.pixels -= st.px;
  if (cur && cur.store === st) cur = null;
}

function evict() {
  if (stats.pixels <= BUDGET_PX) return;
  for (const st of [...stores].sort((a, b) => a.used - b.used)) {
    if (stats.pixels <= BUDGET_PX * 0.8 || stores.size <= 1) break;
    dropStore(st);
  }
}

export function drawSprite(ctx, spr, x, y, k) {
  ctx.drawImage(spr.canvas, spr.sx, spr.sy, spr.pw, spr.ph, x + spr.x0 * k, y + spr.y0 * k, spr.w * k, spr.h * k);
}

// Patterns: the tile canvas is cached by (key, dpr); the CanvasPattern by context (patterns are cheap to make).
const patternTiles = new Map();
let patterns = new WeakMap(); // ctx → Map<key, CanvasPattern>
export function makePattern(ctx, key, sizePx, dpr, paint) {
  const k = `${key}|${sizePx}|${dpr}`;
  let tile = patternTiles.get(k);
  if (!tile) {
    const n = Math.max(1, Math.round(sizePx * dpr));
    tile = newCanvas(n, n);
    const g = tile.getContext("2d");
    g.setTransform(n / sizePx, 0, 0, n / sizePx, 0, 0);
    g.lineCap = "round";
    g.lineJoin = "round";
    paint(g, sizePx);
    patternTiles.set(k, tile);
  }
  let m = patterns.get(ctx);
  if (!m) patterns.set(ctx, (m = new Map()));
  let p = m.get(k);
  if (!p) m.set(k, (p = ctx.createPattern(tile, "repeat")));
  return p;
}

/** Call draw(dx, dy) for the 3×3 copies of a tile of `size`, so shapes crossing an edge wrap seamlessly. */
export function wrapDraw(size, draw) {
  for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) draw(dx, dy);
}

/** mulberry32: a small, fast, deterministic PRNG. */
export function rng(seed) {
  let a = (seed | 0) + 0x6d2b79f5;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const spriteStats = () => ({ ...stats, painted: Math.round(stats.painted * 10) / 10 });

export function clearSprites() {
  cache.clear();
  patternTiles.clear();
  patterns = new WeakMap();
  stores.clear();
  cur = null;
  stats.count = 0;
  stats.canvases = 0;
  stats.pixels = 0;
}
