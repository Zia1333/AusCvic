// Derived, render-ready data computed once from world.json (+ lens colours on demand).
// Works with world.json v2 (water / relief / cover / pct / tables) and falls back to v1 (`terrain` codes).
import { makeGrid, hash01 } from "./hex.js";
import {
  V1_TERRAIN, resolveTables, elevColor, OCEAN_DEEP, worldRegion, coverArtTable, coverIdByKey, REGION, auZones, AU_GRASS_VARIANT, ZONE,
} from "./terrain.js";
import { css, mix, shade, desaturate, rampColor, parseHex, STATE_PALETTE } from "./color.js";

export const WATER = -1;
export const FOREIGN = -2;

// pct group → the cover keys whose colour represents it (for blending mixed cells), first match in the cover table
// wins. US: forest_mixed, cropland, pasture, ... AU: forest_open, cropland, grassland, ... A pct key not listed here
// is looked up as a cover key itself (e.g. an AU `salt_pan` share).
const PCT_COVER_KEYS = {
  forest: ["forest_mixed", "forest_open"], crop: ["cropland"], pasture: ["pasture", "grassland"], grass: ["grassland"],
  shrub: ["scrub"], wetland: ["wetland"], developed: ["urban"],
};

/** [[pct key, cover id], ...] in a fixed order (the listed groups first), for the cover table and pct present. */
function pctCoverPairs(pct, coverTable) {
  if (!pct) return [];
  const keys = [...Object.keys(PCT_COVER_KEYS), ...Object.keys(pct).filter((k) => !(k in PCT_COVER_KEYS))];
  const out = [];
  for (const k of keys) {
    const id = coverIdByKey(coverTable, ...(PCT_COVER_KEYS[k] || [k]));
    if (id > 0) out.push([k, id]);
  }
  return out;
}

export function prepareWorld(world, cities, extras = {}) {
  const grid = makeGrid(world.grid);
  const n = grid.size;
  const { owner, elev } = world;
  const v2 = Array.isArray(world.water);

  // Normalise to the v2 arrays whatever the file version.
  const water = v2 ? world.water : world.terrain.map((t) => V1_TERRAIN[t]?.water || 0);
  const relief = Array.isArray(world.relief) ? world.relief : (world.terrain || []).map((t) => V1_TERRAIN[t]?.relief || 0);
  const cover = Array.isArray(world.cover) ? world.cover : new Array(n).fill(0);
  const pct = world.pct && typeof world.pct === "object" ? world.pct : null;
  const region = worldRegion(world);
  const tables = resolveTables(world.tables, region);

  // Hill-shading: light from the north-west, from neighbour elevation differences (m per km).
  const shadeK = new Float32Array(n);
  const e = (j, fallback) => (j < 0 || water[j] ? fallback : elev[j]);
  for (let i = 0; i < n; i++) {
    if (water[i]) continue;
    const z = elev[i];
    const dzx = e(grid.neighbour(i, 0), z) - e(grid.neighbour(i, 3), z);
    const north = (e(grid.neighbour(i, 4), z) + e(grid.neighbour(i, 5), z)) / 2;
    const south = (e(grid.neighbour(i, 1), z) + e(grid.neighbour(i, 2), z)) / 2;
    const illum = dzx / (2 * grid.W) + (south - north) / (3 * grid.R);
    shadeK[i] = Math.max(-0.32, Math.min(0.32, illum * 0.03));
  }

  // State colours: greedy graph colouring so neighbours differ.
  const nStates = world.states.length;
  const adj = Array.from({ length: nStates }, () => new Set());
  for (let i = 0; i < n; i++) {
    if (owner[i] < 0) continue;
    for (let d = 0; d < 3; d++) {
      const j = grid.neighbour(i, d);
      if (j >= 0 && owner[j] >= 0 && owner[j] !== owner[i]) {
        adj[owner[i]].add(owner[j]);
        adj[owner[j]].add(owner[i]);
      }
    }
  }
  const stateColor = new Array(nStates);
  const order = [...Array(nStates).keys()].sort((a, b) => adj[b].size - adj[a].size);
  for (const s of order) {
    const used = new Set([...adj[s]].map((t) => stateColor[t]).filter(Boolean));
    let k = (s * 5) % STATE_PALETTE.length;
    for (let m = 0; m < STATE_PALETTE.length && used.has(STATE_PALETTE[k]); m++) k = (k + 1) % STATE_PALETTE.length;
    stateColor[s] = STATE_PALETTE[k];
  }

  // Border segments, grouped for batched drawing. coastLines also carry the water-side normal for foam.
  const bands = new Map(); // stateIdx -> [x0,y0,x1,y1, ix0,iy0,ix1,iy1, ...]
  const stateLines = [], nationLines = [], coastLines = [];
  const INSET = 0.16;
  // AU: a one-hex state (the ACT) gets no colour bands, and its neighbours get none along it: inside one
  // hex, its own band, the neighbour's band and the selection glow stack into a rainbow ring. Its border line stays.
  const cellsOf = new Array(nStates).fill(0);
  for (let i = 0; i < n; i++) if (owner[i] >= 0) cellsOf[owner[i]]++;
  const tiny = (st) => region === REGION.AU && st >= 0 && cellsOf[st] <= 1; // the US keeps usaciv's bands
  for (let i = 0; i < n; i++) {
    const o = owner[i];
    if (o < 0) continue;
    const noBand = tiny(o);
    const cx = grid.cx(i), cy = grid.cy(i);
    for (let d = 0; d < 6; d++) {
      const j = grid.neighbour(i, d);
      const oj = j < 0 ? WATER : owner[j];
      if (oj === o) continue;
      const [ax, ay] = grid.corners[d];
      const [bx, by] = grid.corners[(d + 1) % 6];
      const seg = [cx + ax, cy + ay, cx + bx, cy + by];
      if (!noBand && !tiny(oj)) {
        if (!bands.has(o)) bands.set(o, []);
        bands.get(o).push(...seg, cx + ax * (1 - INSET), cy + ay * (1 - INSET), cx + bx * (1 - INSET), cy + by * (1 - INSET));
      }
      if (oj >= 0) { if (j > i) stateLines.push(...seg); }
      else if (oj === FOREIGN) nationLines.push(...seg);
      else coastLines.push(...seg);
    }
  }
  // Foreign coasts too (for foam around the fogged neighbours: Canada / Mexico, or PNG / Indonesia / NZ).
  const foreignCoast = [];
  for (let i = 0; i < n; i++) {
    if (owner[i] !== FOREIGN) continue;
    const cx = grid.cx(i), cy = grid.cy(i);
    for (let d = 0; d < 6; d++) {
      const j = grid.neighbour(i, d);
      if (j < 0 || owner[j] !== WATER) continue;
      const [ax, ay] = grid.corners[d];
      const [bx, by] = grid.corners[(d + 1) % 6];
      foreignCoast.push(cx + ax, cy + ay, cx + bx, cy + by);
    }
  }

  const cityByCell = new Map();
  for (const c of cities) if (c.cell != null && !cityByCell.has(c.cell)) cityByCell.set(c.cell, c);
  // cell → the city whose footprint (cities.json `footprint`, the metro's hexes) holds it. A city's own cell wins;
  // otherwise the first (biggest, cities.json is sorted by population) city listing the cell.
  const cityByFootprint = new Map(cityByCell);
  for (const c of cities) {
    if (!Array.isArray(c.footprint)) continue;
    for (const f of c.footprint) if (Number.isInteger(f) && f >= 0 && !cityByFootprint.has(f)) cityByFootprint.set(f, c);
  }

  const prepared = {
    raw: world, version: v2 ? 2 : 1, region, coverArt: coverArtTable(tables.cover, region), pctCover: pctCoverPairs(pct, tables.cover),
    grid, water, relief, cover, pct, tables, shadeK, stateColor, bands,
    stateLines, nationLines, coastLines, foreignCoast, cityByCell, cityByFootprint, coverRGB: null, stateLabels: null,
    resources: null, terrainColors: null, colors: null, rgb: null, dim: null,
    // AU only: per-cell lon/lat and climate zone for the regional art ({lon, lat, tropic, zone}, terrain.js auZones).
    zones: region === REGION.AU ? auZones(world, grid) : null,
  };
  prepared.coverRGB = tables.cover.reduce((a, t) => ((a[t.id] = t.color ? parseHex(t.color) : null), a), []);
  prepared.waterRGB = tables.water.reduce((a, t) => ((a[t.id] = t.color ? parseHex(t.color) : null), a), []);
  prepared.grassId = region === REGION.AU ? coverIdByKey(tables.cover, "grassland") : -1;
  prepared.grassVariant = { tropical: parseHex(AU_GRASS_VARIANT.tropical), temperate: parseHex(AU_GRASS_VARIANT.temperate) };
  prepared.terrainColors = terrainColors(prepared);
  prepared.stateLabels = computeStateLabels(prepared);
  prepared.resources = prepareResources(extras.resources);
  return prepared;
}

/** The national capital (cities.json `capital`: Canberra, 8ACTE, in AU). */
export const isCapital = (city) => !!city?.capital;

// --- tile colours ---------------------------------------------------------------------------------------------

/** Tile colour of cover `id` in cell i: the table colour, except AU grassland, which takes its regional art variant
 *  (STYLE_AU.md §3.3: tropical tussock north of 20°S, blended over 19–21°S; temperate pasture; arid spinifex). */
function coverRGBAt(w, i, id) {
  const c = w.coverRGB[id];
  if (id !== w.grassId || !c || !w.zones) return c;
  if (w.zones.zone[i] === ZONE.TEMPERATE) return w.grassVariant.temperate;
  const t = w.zones.tropic[i];
  return t > 0 ? mix(c, w.grassVariant.tropical, t) : c;
}

function landRGB(w, i) {
  const { elev } = w.raw;
  const cv = w.cover[i];
  let c = cv > 0 && w.coverRGB[cv] ? coverRGBAt(w, i, cv) : elevColor(elev[i]);
  if (cv > 0 && w.pct) {
    // Blend a little of the cell's mixture, so a farm cell with 40% forest reads greener than a pure one.
    let tot = 0, r = 0, g = 0, b = 0;
    for (const [key, id] of w.pctCover) {
      const p = w.pct[key]?.[i] || 0;
      const col = coverRGBAt(w, i, id);
      if (!p || !col) continue;
      tot += p; r += col[0] * p; g += col[1] * p; b += col[2] * p;
    }
    if (tot > 0) c = mix(c, [r / tot, g / tot, b / tot], 0.3);
  }
  if (cv > 0) {
    // Subtle elevation tint: high country goes dustier and paler.
    const t = Math.max(0, Math.min(1, (elev[i] - 300) / 2800));
    c = mix(c, [176, 160, 128], t * 0.28);
  }
  const rel = w.relief[i];
  if (rel >= 2) c = mix(c, rel === 3 ? [200, 204, 208] : [128, 116, 102], rel === 3 ? 0.45 : 0.32);
  else if (rel === 1) c = shade(c, -0.05);
  return c;
}

function terrainRGB(w, i) {
  const { elev, owner } = w.raw;
  const wt = w.water[i];
  if (wt) {
    const base = w.waterRGB[wt] || w.waterRGB[1];
    if (wt === 1) return mix(base, OCEAN_DEEP, Math.min(1, Math.max(0, -elev[i] / 4000)));
    if (wt === 2) return shade(base, Math.max(-0.08, Math.min(0.06, (elev[i] + 100) / 1500)));
    return base;
  }
  let c = landRGB(w, i);
  c = shade(c, (hash01(i, 7) - 0.5) * 0.08 + w.shadeK[i]);
  if (owner[i] === FOREIGN) c = mix(shade(desaturate(c, 0.6), -0.3), [70, 82, 96], 0.25); // fog of war
  return c;
}

/** Terrain-view colour ([r, g, b]) of every cell. Recompute (and re-apply the lens) after changing the cell
 *  arrays or w.shadeK of a prepared world, e.g. in the art gallery's synthetic worlds. */
export function terrainColors(w) {
  if (w.region === REGION.AU) return terrainColorsAU(w);
  const rgb = [];
  for (let i = 0; i < w.grid.size; i++) rgb.push(terrainRGB(w, i));
  return rgb;
}

// AU land tiles are calmer than the US ones (STYLE_AU.md T9): the per-cell hash jitter is ±2% (US ±4%), and one
// neighbour-average pass blends each land cell with its same-cover neighbours (the cell 60%, those neighbours 40%
// between them), so neighbouring hexes of one cover no longer read as a quilt. Relief shading survives at 60%.
const AU_JITTER = 0.04;
function terrainColorsAU(w) {
  const { grid, cover, water } = w;
  const owner = w.raw.owner;
  const n = grid.size;
  const base = new Array(n);
  for (let i = 0; i < n; i++) {
    if (water[i]) base[i] = terrainRGB(w, i);
    else base[i] = shade(landRGB(w, i), (hash01(i, 7) - 0.5) * AU_JITTER + w.shadeK[i]);
  }
  const rgb = new Array(n);
  for (let i = 0; i < n; i++) {
    if (water[i]) { rgb[i] = base[i]; continue; }
    let c = base[i];
    let k = 0, r = 0, g = 0, b = 0;
    let m = 0, r2 = 0, g2 = 0, b2 = 0;
    for (let d = 0; d < 6; d++) {
      const j = grid.neighbour(i, d);
      if (j < 0 || water[j] || (owner[j] === FOREIGN) !== (owner[i] === FOREIGN)) continue;
      const q = base[j];
      r2 += q[0]; g2 += q[1]; b2 += q[2]; m++;
      if (cover[j] !== cover[i]) continue;
      r += q[0]; g += q[1]; b += q[2]; k++;
    }
    if (k) c = mix(c, [r / k, g / k, b / k], 0.4);
    else if (m) c = mix(c, [r2 / m, g2 / m, b2 / m], 0.25); // a lone hex of its cover: softened, still distinct
    if (owner[i] === FOREIGN) c = mix(shade(desaturate(c, 0.6), -0.3), [70, 82, 96], 0.25); // fog of war
    rgb[i] = c;
  }
  return rgb;
}

const NO_DATA = parseHex("#55534d");
const DIM_RGB = [36, 42, 52];

/** Position (0..1 inside the domain, beyond it outside) of a lens value along its ramp. Works for every lens format
 *  (int, usd, pct, float, minutes, years, AU "index", category: index k of n sits at k / (n − 1)). A degenerate
 *  domain (d0 = d1, or a non-positive end on a log scale) maps to the middle instead of NaN. */
export function lensScale(lens) {
  const [d0, d1] = lens.domain;
  if (lens.scale === "log") {
    if (!(d0 > 0 && d1 > d0)) return () => 0.5;
    const l0 = Math.log(d0), l1 = Math.log(d1);
    return (v) => (Math.log(Math.max(v, 1e-9)) - l0) / (l1 - l0); // 0 (a real zero) draws at the low end colour
  }
  if (!(d1 !== d0 && Number.isFinite(d1 - d0))) return () => 0.5;
  return (v) => (v - d0) / (d1 - d0);
}

/** Colour of one lens value: null (or not a number) → the "no data" grey, never the low end of the ramp. A category
 *  lens takes its category's own colour (exact blocks, no blending between neighbouring categories); a value that is
 *  not a valid category index is no data. Other lenses: the ramp at lensScale(v), clamped to the end colours.
 *  Returns v → {c: [r, g, b], tv: ramp position or null}. (Also used by the art gallery's lens strips.) */
export function lensColorFn(lens) {
  const t = lensScale(lens);
  if (lens.format === "category") {
    const cats = Array.isArray(lens.categories) && lens.categories.length ? lens.categories.map((c) => c.color) : lens.ramp;
    const cols = cats.map((c) => (c ? parseHex(c) : NO_DATA));
    return (v) => {
      const k = typeof v === "number" ? Math.round(v) : NaN;
      return k >= 0 && k < cols.length ? { c: cols[k], tv: t(k) } : { c: NO_DATA, tv: null };
    };
  }
  const stops = lens.ramp.map(parseHex);
  return (v) => {
    if (typeof v !== "number" || !Number.isFinite(v)) return { c: NO_DATA, tv: null };
    const tv = t(v);
    return { c: rampColor(stops, tv), tv };
  };
}

/** AU M2: keep lenses.json's per-hex data on the prepared world, so hover code that only has `w` can read it:
 *  w.residents = lenses.json `residents` ({values, year, source, estimate, rule}) or null, w.lensById = Map id → lens. */
export function attachLensData(w, lensFile) {
  const res = lensFile?.residents;
  w.residents = res && Array.isArray(res.values) ? res : null;
  w.lensById = new Map((lensFile?.lenses || []).map((l) => [l.id, l]));
}

/** Estimated residents of a cell (lenses.json `residents`, always ≈): an int ≥ 0, or null (no data / off AU land). */
export function cellResidents(w, cell) {
  const v = w.residents?.values?.[cell];
  return typeof v === "number" ? v : null;
}

/** A lens's value at a cell (lens object or id): a number (a category index for category lenses) or null = no data. */
export function cellLensValue(w, lens, cell) {
  const l = typeof lens === "string" ? w.lensById?.get(lens) : lens;
  const v = l?.values?.[cell];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

// Sets w.rgb / w.colors for the terrain view (lens = null) or a lens. `band` = [t0, t1] in normalised lens
// units (0..1 along the ramp): cells whose value falls outside it are dimmed, and w.dim[i] is set.
export function applyLens(w, lens, band = null) {
  const n = w.grid.size;
  const rgb = new Array(n);
  const dim = new Uint8Array(n);
  if (!lens) {
    for (let i = 0; i < n; i++) rgb[i] = w.terrainColors[i];
  } else {
    const color = lensColorFn(lens);
    const { owner } = w.raw;
    const values = Array.isArray(lens.values) ? lens.values : [];
    for (let i = 0; i < n; i++) {
      const base = w.terrainColors[i];
      if (owner[i] < 0) {
        rgb[i] = w.water[i] ? base : shade(desaturate(base, 0.7), -0.2);
        continue;
      }
      let { c, tv } = color(values[i]);
      if (band && (tv == null || tv < band[0] || tv > band[1])) {
        // Out of band: mostly grey, pushed toward a cool slate so it recedes like fog rather than turning muddy.
        c = mix(desaturate(c, 0.92), DIM_RGB, 0.66);
        dim[i] = 1;
      }
      // No data stays a flat #55534d (no relief): shaded on mountains it went near-black and read as the dark end
      // of a ramp. Real values keep their relief.
      rgb[i] = tv == null ? c : shade(c, w.shadeK[i] * 0.6);
    }
  }
  w.rgb = rgb;
  w.dim = band ? dim : null;
  w.colors = rgb.map((c) => css(c));
}

// --- state labels ---------------------------------------------------------------------------------------------

// For each state: anchor at the hex farthest from its border (BFS), angle from the PCA of the hex centres of
// that part of the state (clamped to ±35°), and a font size (km) that fits the state's extent.
function computeStateLabels(w) {
  const { grid } = w;
  const { owner, states } = w.raw;
  const n = grid.size;
  const dist = new Int16Array(n).fill(-1);
  const queue = new Int32Array(n);
  let qh = 0, qt = 0;
  for (let i = 0; i < n; i++) {
    if (owner[i] < 0) continue;
    for (let d = 0; d < 6; d++) {
      const j = grid.neighbour(i, d);
      if (j < 0 || owner[j] !== owner[i]) { dist[i] = 0; queue[qt++] = i; break; }
    }
  }
  while (qh < qt) {
    const i = queue[qh++];
    for (let d = 0; d < 6; d++) {
      const j = grid.neighbour(i, d);
      if (j >= 0 && dist[j] < 0 && owner[j] === owner[i]) { dist[j] = dist[i] + 1; queue[qt++] = j; }
    }
  }

  // Rough centroid per state, used to break ties between equally deep hexes.
  const cxs = new Float64Array(states.length), cys = new Float64Array(states.length), cnt = new Int32Array(states.length);
  for (let i = 0; i < n; i++) {
    const o = owner[i];
    if (o < 0) continue;
    cxs[o] += grid.cx(i); cys[o] += grid.cy(i); cnt[o]++;
  }
  const best = new Int32Array(states.length).fill(-1);
  const score = (i) => {
    const o = owner[i];
    return dist[i] * 1e6 - Math.hypot(grid.cx(i) - cxs[o] / cnt[o], grid.cy(i) - cys[o] / cnt[o]);
  };
  for (let i = 0; i < n; i++) {
    const o = owner[i];
    if (o < 0) continue;
    if (best[o] < 0 || score(i) > score(best[o])) best[o] = i;
  }

  const labels = [];
  const seen = new Uint8Array(n);
  for (let s = 0; s < states.length; s++) {
    const a = best[s];
    if (a < 0) continue;
    // PCA over the connected part that holds the anchor (Michigan's Lower Peninsula, not both).
    let sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, m = 0;
    const part = [a];
    seen[a] = 1;
    for (let k = 0; k < part.length; k++) {
      const i = part[k];
      const x = grid.cx(i), y = grid.cy(i);
      sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y; m++;
      for (let d = 0; d < 6; d++) {
        const j = grid.neighbour(i, d);
        if (j >= 0 && !seen[j] && owner[j] === s) { seen[j] = 1; part.push(j); }
      }
    }
    const mx = sx / m, my = sy / m;
    const vxx = sxx / m - mx * mx, vyy = syy / m - my * my, vxy = sxy / m - mx * my;
    const tr = vxx + vyy, det = vxx * vyy - vxy * vxy;
    const disc = Math.sqrt(Math.max(0, (tr * tr) / 4 - det));
    const l1 = tr / 2 + disc, l2 = Math.max(tr / 2 - disc, 1);
    let angle = 0.5 * Math.atan2(2 * vxy, vxx - vyy);
    if (angle > Math.PI / 2) angle -= Math.PI;
    if (angle < -Math.PI / 2) angle += Math.PI;
    if (l1 / l2 < 1.6) angle = 0; // roundish states read best horizontal
    const lim = (35 * Math.PI) / 180;
    angle = Math.max(-lim, Math.min(lim, angle));
    // Extents along/across the text direction (uniform spread: length ≈ 3.46 σ), plus a hex's own size.
    const across = (ang) => {
      const ux = Math.cos(ang), uy = Math.sin(ang);
      return 3.46 * Math.sqrt(Math.max(vxx * uy * uy - 2 * vxy * ux * uy + vyy * ux * ux, 0)) + grid.W;
    };
    const depth = (dist[a] + 0.7) * 2 * grid.H; // how thick the state is at the anchor
    const name = states[s].name.toUpperCase();
    // Try the PCA angle (slightly preferred), horizontal and halfway; keep the largest text that stays inside.
    const tries = [angle, 0, angle / 2].filter((t, k, arr) => arr.findIndex((u) => Math.abs(u - t) < 0.03) === k);
    const bestFit = (text) => {
      let pick = null;
      for (const ang of tries) {
        const f = fitAlong(w, s, a, ang, text, Math.min(0.62 * across(ang), 0.75 * depth, 150));
        const score = f.size * (ang === angle ? 1.1 : 1);
        if (!pick || score > pick.score) pick = { ...f, text, angle: ang, score };
      }
      return pick;
    };
    let pick = bestFit(name);
    // AU (STYLE_AU.md §3.2): a tall, narrow two-word territory (NORTHERN / TERRITORY) may stack in two lines when
    // that sets it clearly larger than one rotated line.
    const words = name.split(" ");
    if (w.region === REGION.AU && words.length === 2 && vyy > 2.6 * vxx) { // tall and narrow (NT: ~3.1, WA: ~2.1)
      const two = fitTwoLines(w, s, a, words, Math.min(0.62 * across(0), 0.4 * depth, 150));
      if (two.size > pick.size * 1.15) pick = { ...two, text: name, lines: words, angle: 0 };
    }
    // Names that cannot be set at a readable size fall back to the postal code (capped, so it stays modest).
    if (pick.size < 18 && states[s].abbr) {
      pick = bestFit(states[s].abbr);
      pick.size = Math.min(pick.size, 40);
    }
    const lbl = { state: s, text: pick.text, x: pick.x, y: pick.y, angle: pick.angle, size: pick.size, depth: dist[a] };
    if (pick.lines) lbl.lines = pick.lines;
    labels.push(lbl);
  }
  return labels;
}

// State-name letter spacing (fraction of the font size); map.js draws with the same values.
export const LABEL_FONT = '"Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif';
export const LABEL_SPACING = 0.32;
let measureCtx = null;
/** Width of `text` in em at LABEL_FONT with LABEL_SPACING between letters (falls back to an estimate). */
function labelEm(text) {
  try {
    measureCtx ??= document.createElement("canvas").getContext("2d");
    measureCtx.font = `100px ${LABEL_FONT}`;
    let wsum = 0;
    for (const ch of text) wsum += measureCtx.measureText(ch).width;
    return wsum / 100 + LABEL_SPACING * (text.length - 1);
  } catch {
    return text.length * 1.02;
  }
}

// Fit `text` on a baseline through hex `a` at angle `ang`, staying inside state `s`: walk the baseline (and
// two parallel lines at ± half the cap height) both ways until the state ends, re-centre on the free run and
// size the text to ~92% of it. Iterates because the cap height depends on the size.
function fitAlong(w, s, a, ang, text, cap, at = null) {
  const { grid } = w, owner = w.raw.owner;
  const ux = Math.cos(ang), uy = Math.sin(ang), nx = -uy, ny = ux;
  const em = labelEm(text);
  const step = grid.H * 0.25;
  const inside = (x, y) => {
    const i = grid.cellAt(x, y);
    return i >= 0 && owner[i] === s;
  };
  const run = (x, y, dir) => {
    let t = 0;
    while (t < 4000 && inside(x + ux * (t + step) * dir, y + uy * (t + step) * dir)) t += step;
    return t;
  };
  let x = at ? at[0] : grid.cx(a), y = at ? at[1] : grid.cy(a), size = cap;
  for (let it = 0; it < 4; it++) {
    const h = 0.36 * size; // half the cap height of a serif capital
    let lo = Infinity, hi = Infinity;
    for (const off of [0, -h, h]) {
      const px = x + nx * off, py = y + ny * off;
      if (!inside(px, py)) { if (off === 0) lo = hi = 0; continue; }
      lo = Math.min(lo, run(px, py, -1));
      hi = Math.min(hi, run(px, py, 1));
    }
    const len = lo + hi + grid.H * 0.6; // a little slack for the half hex at each end
    const shift = (hi - lo) / 2;
    x += ux * shift; y += uy * shift;
    size = Math.min(cap, (0.92 * len) / em);
  }
  return { x, y, size };
}

// Two horizontal lines stacked about anchor hex `a` (baselines 1.12 sizes apart, matching map.js): each line is fitted
// on its own baseline, the size is the smaller of the two, and the block is centred between them. Iterates because
// the line offsets depend on the size.
function fitTwoLines(w, s, a, lines, cap) {
  const { grid } = w;
  const x0 = grid.cx(a), y0 = grid.cy(a);
  let size = cap, x = x0;
  for (let it = 0; it < 4; it++) {
    const fits = lines.map((t, k) => fitAlong(w, s, a, 0, t, cap, [x0, y0 + (k - 0.5) * 1.12 * size]));
    size = Math.min(cap, ...fits.map((f) => f.size));
    x = fits.reduce((p, f) => p + f.x, 0) / fits.length;
  }
  return { x, y: y0, size };
}


// --- resources ------------------------------------------------------------------------------------------------

// resources.json → {types, typeById, byCell: Map<cell, items sorted best-first>, norm: Map<item, 0..1>, count, byScore}.
// Null if not loaded or when no site maps to a cell (AU until M3), so `w.resources` alone says whether there are
// resources to show (main.js also checks w.resources?.count).
// Ranking inside a hex:
//   * AU (resources.json `ranking.rule` "score", DATA_CONTRACTS "AU M3"): the highest item `score` (value ÷ the
//     largest value of its type) first, then the earlier type in `types`, then the larger `value`. No energy-first rule.
//     `norm` is the item's `score`.
//   * US (no ranking rule): energy > minerals > agriculture, then the biggest site (value relative to the largest site
//     of the same type, so MW and tonnes compare), then the type order in resources.json.
// Types whose `threshold.per` is "hex" (AU wind, solar, battery) are already summed per hex by the pipeline: one item
// per (hex, type). Should a file carry several for one hex, the map shows the largest and the rest stay in
// `hexGroups` (Map<shown item, [items of that type in the hex]>) for readers that want them.
// Offshore items (`offshore: true`) may sit on water cells; they are kept like any other.
export const RESOURCE_CATEGORY_RANK = { energy: 0, mineral: 1, agri: 2 };

function prepareResources(res) {
  if (!res || !Array.isArray(res.items) || !Array.isArray(res.types)) return null;
  const byScore = res.ranking?.rule === "score";
  const typeById = new Map(res.types.map((t, k) => [t.id, {
    ...t, rank: k, rgb: parseHex(t.color || "#c9a45c"), cat: RESOURCE_CATEGORY_RANK[t.category] ?? 3, max: 0,
  }]));
  for (const it of res.items) {
    const t = typeById.get(it.type);
    if (t && Number.isFinite(it.value) && it.value > t.max) t.max = it.value;
  }
  const norm = new Map();
  const byCell = new Map();
  const hexGroups = new Map();
  const perHex = new Map(); // `${cell}:${type}` → the shown item, for "per hex" types
  const val = (it) => (Number.isFinite(it.value) ? it.value : -Infinity);
  for (const it of res.items) {
    if (it.cell == null || it.cell < 0 || !typeById.has(it.type)) continue;
    const t = typeById.get(it.type);
    const n = byScore && Number.isFinite(it.score) ? it.score
      : t.max > 0 && Number.isFinite(it.value) ? it.value / t.max : 0;
    norm.set(it, Math.max(0, Math.min(1, n)));
    if (t.threshold?.per === "hex") {
      const k = `${it.cell}:${it.type}`;
      const cur = perHex.get(k);
      if (cur) {
        const group = hexGroups.get(cur) || [cur];
        group.push(it);
        const best = val(it) > val(cur) ? it : cur;
        hexGroups.delete(cur);
        hexGroups.set(best, group);
        if (best !== cur) {
          const list = byCell.get(it.cell);
          list[list.indexOf(cur)] = it;
          perHex.set(k, it);
        }
        continue;
      }
      perHex.set(k, it);
    }
    if (!byCell.has(it.cell)) byCell.set(it.cell, []);
    byCell.get(it.cell).push(it);
  }
  if (!byCell.size) return null;
  const key = (it) => typeById.get(it.type);
  const cmp = byScore
    ? (a, b) => norm.get(b) - norm.get(a) || key(a).rank - key(b).rank || val(b) - val(a)
    : (a, b) => key(a).cat - key(b).cat || norm.get(b) - norm.get(a) || key(a).rank - key(b).rank;
  for (const list of byCell.values()) list.sort(cmp);
  return { types: res.types, typeById, byCell, norm, count: res.items.length, byScore, cmp, hexGroups };
}

// --- state outlines (selection highlight) ----------------------------------------------------------------------

/** Resolve a state reference (index, abbr, fips, or {abbr|fips|index}) to its index in world.states, or -1. */
export function stateIndex(w, ref) {
  if (ref == null) return -1;
  const states = w.raw.states;
  if (typeof ref === "number") return ref >= 0 && ref < states.length ? ref : -1;
  if (typeof ref === "object") {
    if (Number.isInteger(ref.index)) return stateIndex(w, ref.index);
    ref = ref.abbr ?? ref.fips ?? null;
    if (ref == null) return -1;
  }
  const s = String(ref);
  return states.findIndex((st) => st.abbr === s || st.fips === s);
}

/** Closed outline loops of a state as flat [x0, y0, x1, y1, ...] arrays (km), plus a Path2D of them. Cached. */
export function stateOutline(w, s) {
  w.stateOutlines ??= new Map();
  let o = w.stateOutlines.get(s);
  if (o) return o;
  const { grid } = w;
  const owner = w.raw.owner;
  // Boundary edges, each running clockwise around its cell (corner d → d + 1), so they chain head to tail.
  const key = (x, y) => `${Math.round(x * 20)},${Math.round(y * 20)}`;
  const from = new Map();
  const edges = [];
  for (let i = 0; i < grid.size; i++) {
    if (owner[i] !== s) continue;
    const cx = grid.cx(i), cy = grid.cy(i);
    for (let d = 0; d < 6; d++) {
      const j = grid.neighbour(i, d);
      if (j >= 0 && owner[j] === s) continue;
      const [ax, ay] = grid.corners[d], [bx, by] = grid.corners[(d + 1) % 6];
      const e = { ax: cx + ax, ay: cy + ay, bx: cx + bx, by: cy + by, used: false };
      edges.push(e);
      const k = key(e.ax, e.ay);
      if (!from.has(k)) from.set(k, []);
      from.get(k).push(e);
    }
  }
  const loops = [];
  for (const e0 of edges) {
    if (e0.used) continue;
    const pts = [e0.ax, e0.ay];
    let e = e0;
    while (e && !e.used) {
      e.used = true;
      pts.push(e.bx, e.by);
      e = (from.get(key(e.bx, e.by)) || []).find((n) => !n.used);
    }
    loops.push(pts);
  }
  const path = new Path2D();
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of loops) {
    path.moveTo(p[0], p[1]);
    for (let k = 2; k < p.length; k += 2) {
      path.lineTo(p[k], p[k + 1]);
      x0 = Math.min(x0, p[k]); y0 = Math.min(y0, p[k + 1]); x1 = Math.max(x1, p[k]); y1 = Math.max(y1, p[k + 1]);
    }
    path.closePath();
  }
  o = { loops, path, bbox: { x0, y0, x1, y1 } };
  w.stateOutlines.set(s, o);
  return o;
}

export { css };
