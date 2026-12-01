// The map-art model: turns the optional map-layer files (infrastructure, military, wonders, trade) into what the layers
// draw, once per data arrival, and decides where each site stands inside its hex so sites never sit on a city tile
// or on each other.
//
//   createModel(w) → model; model.setData(name, data) (re-runs the placement); model.version (bumps on change)
//   model fields: net, ports, airports, installations, ranges (cell sets), parks (cell sets), wonders, routes, data
//   each site item: {kind, data, cell, x, y (km, where it is drawn), size(Rpx) → css px, minRpx, prio}
//   visibleSites(model, layerId, Rpx) → items drawn at this zoom (decluttered, cached per zoom bucket)
//   wonderMotif(wonder) → the sprite motif for a wonders.json row (`country` for First Nations properties, else the
//                         row's `motif`, else WONDER_MOTIF_BY_ID, else a generic one by kind)
//
// Sites whose true hex is a city tile (or a big metro's spill tile, or the hexes its banner covers) are drawn on the
// nearest free hex one ring out, leaning toward their true point; item.cell stays the true hex and item.drawCell is
// where the glyph stands (item.nudged = true). Tooltips always describe the true site.
import { prepareNetwork, prepareRoutes, portTier, airportTier } from "../../render/art/improvements.js";
import { prepareCellSet, fortKind, isAirfieldName, MOTIF_LABELS } from "../../render/art/sites.js";
import { metroSpill } from "../../render/art/city.js";

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/**
 * What each wonder looks like, by wonders.json id: the motif names a sprite in render/art/sites.js WONDER_MOTIFS.
 * Picked by hand from what the site is (a canyon, a forest, a statue, …); ids not listed get a generic motif for
 * their kind (see sites.js drawWonder).
 */
export const WONDER_MOTIF_BY_ID = {
  // national parks and park units
  "nps-GRCA": "canyon", "nps-ZION": "canyon",
  "nps-ROMO": "peak", "nps-GLAC": "peak", "nps-GRTE": "peak", "nps-YOSE": "peak",
  "nps-GRSM": "forest", "nps-OLYM": "forest", "nps-ACAD": "forest", "nps-CUVA": "forest", "nps-INDU": "forest",
  "nps-JOTR": "desert",
  "nps-YELL": "geyser", "nps-HOSP": "geyser",
  "nps-JEFF": "arch", "nps-MALL": "obelisk",
  "nps-GOGA": "bridge", "nps-GATE": "coast", "nps-GUIS": "coast",
  "nps-LAKE": "dam",
  // landmarks
  "nps-STLI": "statue", "nhl-66000808": "mission", "nhl-84003872": "gantry", "nhl-66000899": "mound",
  "nhl-66000496": "adobe", "nhl-87002652": "ballpark", "nps-INDE": "brickhall", "nhl-66000826": "rotunda",
  "nps-MORU": "carved", "nhl-66000377": "quarter", "nps-WRBR": "flight", "nps-GOSP": "spike",
};
const UNI_MOTIFS = ["hall", "redhall", "spire"];

export function wonderMotif(x) {
  // AU M3: a First Nations property is always the plain `country` emblem (respect rule), whatever else the row says.
  if (x?.first_nations === true) return "country";
  // The row's own motif (AU wonders.json `motif`) wins when the art has it.
  if (x?.motif && Object.hasOwn(MOTIF_LABELS, x.motif)) return x.motif;
  const m = WONDER_MOTIF_BY_ID[x?.id];
  if (m) return m;
  if (x?.kind === "university") return UNI_MOTIFS[hashStr(x.id) % 3];
  return null; // drawWonder falls back to a generic motif by kind and variant
}

// Slots inside a hex, in hex radii from the centre: the centre (only when the hex has no city and no resource), then
// a ring, preferring the lower half (city banners stand above the city tile).
// In a city hex the ring sits further out (0.64 R) so sites flank the city tile rather than cover it.
const ring = (r) => [90, 30, 150, 330, 210, 270].map((deg) => [r * Math.cos((deg * Math.PI) / 180), r * Math.sin((deg * Math.PI) / 180), deg]);
const RING = ring(0.52), CITY_RING = ring(0.64);

// Zoom rules (hex radius in css px) and sizes (css px), per site kind. Exported for the gallery and the docs.
export const SITE_RULES = {
  port: {
    // A port with no rank (AU: tonnage not openly published, so no ranking) shows from the region view in, like a top port.
    minRpx: (p) => (p.rank == null ? 10 : p.rank <= 12 ? 10 : p.rank <= 50 ? 22 : 40),
    size: (tier, Rpx) => clamp(Rpx * [1.0, 0.86, 0.72][tier], 13, [66, 58, 50][tier]),
  },
  airport: {
    minRpx: (tier) => [10, 15, 22, 36, 36][tier],
    size: (tier, Rpx) => clamp(Rpx * [1.0, 0.86, 0.72, 0.62, 0.62][tier], 12, [62, 54, 46, 40, 40][tier]),
  },
  fort: {
    minRpx: (f) => (f.tier === "major" ? 8 : f.tier === "base" ? 22 : 40),
    size: (tier, Rpx) => clamp(Rpx * (tier === "major" ? 1.0 : tier === "base" ? 0.8 : 0.62), 12, tier === "major" ? 66 : 52),
  },
  wonder: {
    minRpx: () => 2.4,
    size: (rank, Rpx) => clamp(Rpx * 1.3, rank <= 5 ? 15 : 13, 88),
  },
};

export function createModel(w) {
  const m = {
    w, version: 0, data: {},
    net: null, ports: [], airports: [], installations: [], ranges: [], parks: [], wonders: [], routes: [],
    clusters: [], expanded: new Set(), reefCells: [],
    rangeById: new Map(),
    _vis: new Map(),
  };
  m.setData = (name, data) => {
    m.data[name] = data || null;
    if (name === "infrastructure") {
      m.net = data ? prepareNetwork(w, data) : null;
      m.ports = (data?.ports || []).filter(okCell(w)).map((p) => ({
        kind: "port", data: p, cell: p.cell, tier: portTierFor(w, p), approx: isApprox(p), prio: 300 + (p.rank || 999),
        minRpx: SITE_RULES.port.minRpx(p), pref: waterAngle(w, p),
      }));
      m.airports = (data?.airports || []).filter(okCell(w)).map((a, k) => {
        const tier = airportTier(a);
        return { kind: "airport", data: a, cell: a.cell, tier, approx: isApprox(a), prio: 400 + tier * 1000 + k, minRpx: SITE_RULES.airport.minRpx(tier), pref: towards(w, a, 30) };
      });
    } else if (name === "military") {
      m.installations = (data?.installations || []).filter(okCell(w)).map((f, k) => ({
        // AU: bases are placed after ports and airports (prio 6000+), so a city's airport keeps its slot when many bases
        // share the city's locality point (Sydney has 8)
        kind: "fort", data: f, cell: f.cell, tier: f.tier, fort: fortKind(f.component), au: w.region === "au", prio: (w.region === "au" ? 6000 : 200) + k,
        minRpx: SITE_RULES.fort.minRpx(f), pref: 150, muted: f.status && f.status !== "act", coastal: nearWater(w, f.cell), airfield: isAirfieldName(f.name),
        approx: isApprox(f), navyAU: w.region === "au" && fortKind(f.component) === "navy",
      }));
      buildClusters(m);
      m.ranges = (data?.ranges || []).filter((r) => Array.isArray(r.cells) && r.cells.length).map((r) => ({ range: r, ...prepareCellSet(w, r.cells) }));
      m.rangeById = new Map(m.ranges.map((r) => [r.range.id, r]));
    } else if (name === "wonders") {
      // Off-map properties (AU `on_map: false`: Lord Howe, Heard and McDonald, Macquarie) have no cell and are skipped.
      m.wonders = (data?.wonders || []).filter((x) => x?.on_map !== false).filter(okCell(w)).map((x, k) => ({
        kind: "wonder", data: x, cell: x.cell, wkind: x.kind, prio: (x.rank || 99) * 4 + k * 0.01, minRpx: SITE_RULES.wonder.minRpx(),
        pref: 90, variant: hashStr(x.id) % 3, motif: wonderMotif(x),
      }));
      m.reefCells = reefRibbonCells(w, data);
      m.parks = (data?.wonders || []).filter((x) => (x.kind === "natural" || x.kind === "mixed") && x.on_map !== false && Array.isArray(x.cells) && x.cells.length > 1)
        .map((x) => ({ wonder: x, ...prepareCellSet(w, x.cells) }));
    } else if (name === "trade") {
      m.routes = data ? prepareRoutes(w, data) : [];
    }
    place(m);
    m._vis.clear();
    m.version++;
  };
  /** Open (or close) a base cluster into its single bases (a click on the cluster); returns the new state. */
  m.toggleCluster = (c) => {
    if (!c?.cluster) return false;
    if (m.expanded.has(c.id)) m.expanded.delete(c.id); else m.expanded.add(c.id);
    applyExpand(m);
    m._vis.clear();
    m.version++;
    return m.expanded.has(c.id);
  };
  return m;
}

// --- AU M4 defence base clusters (STYLE_AU review, M4) ----------------------------------------------------------------
// Three or more bases in one hex (most share a city's locality points: Sydney has 8) draw as ONE cluster glyph from
// the mid tier until R 40 px (never at the far tier); from R 40 px, or once the cluster is clicked open, its bases
// fan out inside the cluster's hex, Navy members on its water edge.
export const CLUSTER_MIN = 3;
export const CLUSTER_MIN_RPX = 10; // the mid tier: no clusters at the far tier
export const CLUSTER_OPEN_RPX = 40;

function buildClusters(m) {
  const { w } = m;
  m.clusters = [];
  for (const it of m.installations) it.cluster = null;
  if (w.region !== "au") return;
  const byCell = new Map();
  for (const it of m.installations) {
    if (!byCell.has(it.cell)) byCell.set(it.cell, []);
    byCell.get(it.cell).push(it);
  }
  for (const [cell, list] of byCell) {
    if (list.length < CLUSTER_MIN) continue;
    const kinds = new Set(list.map((i) => i.fort));
    const c = {
      kind: "fort", cluster: true, au: true, id: `cluster-${cell}`, members: list, cell, tier: "major",
      fort: kinds.size === 1 ? [...kinds][0] : "joint", mixed: kinds.size > 1,
      navy: list.some((i) => i.fort === "navy"),
      approx: list.some((i) => i.approx),
      prio: Math.min(...list.map((i) => i.prio)) - 0.5, pref: 150,
      minRpx: CLUSTER_MIN_RPX, maxRpx: CLUSTER_OPEN_RPX,
      data: {
        name: `${list.length} Defence bases`, members: list.map((i) => i.data), state: list[0].data.state,
        x: list.reduce((a, i) => a + i.data.x, 0) / list.length, y: list.reduce((a, i) => a + i.data.y, 0) / list.length,
      },
    };
    for (const i of list) i.cluster = c;
    m.clusters.push(c);
  }
  applyExpand(m);
}

// Zoom rules for a cluster and its members, by whether it is clicked open.
function applyExpand(m) {
  for (const c of m.clusters) {
    const open = m.expanded.has(c.id);
    c.minRpx = open ? Infinity : CLUSTER_MIN_RPX;
    for (const i of c.members) i.minRpx = open ? CLUSTER_MIN_RPX : CLUSTER_OPEN_RPX;
  }
}

/** The fort items a layer considers: lone bases, clusters and clustered members (their zoom rules pick which). */
export const fortItems = (m) => [...m.installations, ...m.clusters];

// The two hexes above each big city where its banner plate stands (see blockedCells).
let bannerCache = null;
function bannerCells(w) {
  if (bannerCache?.w === w) return bannerCache.set;
  const set = new Set();
  for (const [cell, city] of w.cityByCell) {
    if (!(city.population >= BANNER_POP)) continue;
    for (const d of [4, 5]) { const j = w.grid.neighbour(cell, d); if (j >= 0) set.add(j); }
  }
  bannerCache = { w, set };
  return set;
}

// Hexes a big city's banner plate can cover at mid zoom (the row above the city tile, three hexes either side, and
// the tile's own row two either side): a cluster avoids them where it can, so the plate does not hide it.
let plateCache = null;
function plateZone(w) {
  if (plateCache?.w === w) return plateCache.set;
  const { grid } = w;
  const set = new Set();
  for (const [cell, city] of w.cityByCell) {
    if (!(city.population >= BANNER_POP)) continue;
    const c = cell % grid.cols, r = (cell / grid.cols) | 0;
    for (const [dr, span] of [[-1, 3], [0, 2]]) {
      for (let dc = -span; dc <= span; dc++) {
        const rr = r + dr, cc = c + dc;
        if (rr >= 0 && cc >= 0 && cc < grid.cols && rr < grid.rows) set.add(rr * grid.cols + cc);
      }
    }
  }
  plateCache = { w, set };
  return set;
}

// The hex for a cluster: the locality's own hex; on a city tile, the nearest free hex of that city's footprint (then
// any free neighbour); with a Navy member, a coastal hex wins over an inland one.
function chooseClusterCell(m, c, blocked, load) {
  const { w } = m;
  const { grid } = w;
  const coastal = (x) => x >= 0 && !w.water?.[x] && nearWater(w, x);
  // a footprint hex of the city is fine even when its spill art is there (sites draw above city art); only city tiles
  // and the hexes under big cities' banners are off limits
  const own = new Set(Array.isArray(w.cityByCell.get(c.cell)?.footprint) ? w.cityByCell.get(c.cell).footprint : []);
  const free = (x) => x >= 0 && !w.water?.[x] && (!blocked.has(x) || (own.has(x) && !w.cityByCell.has(x) && !bannerCells(w).has(x)));
  const navyBad = (x) => (c.navy && !coastal(x) ? 3 : 0);
  if (free(c.cell) && !navyBad(c.cell)) return c.cell;
  const city = w.cityByCell.get(c.cell);
  const cand = new Set(Array.isArray(city?.footprint) ? city.footprint : []);
  for (let d = 0; d < 6; d++) cand.add(grid.neighbour(c.cell, d));
  for (const x of [...cand]) if (x >= 0) for (let d = 0; d < 6; d++) cand.add(grid.neighbour(x, d));
  if (free(c.cell)) cand.add(c.cell);
  // with a Navy member, look one ring further for a free coastal hex (a big coastal city fills its own shore). When
  // there is none (Sydney: its shore hexes are city tiles or under Wollongong's banner) the cluster stays inland and its
  // Navy members draw the inland variant (a paved yard, no wharf), facing the coast.
  if (c.navy && ![...cand].some((x) => free(x) && coastal(x))) {
    for (const x of [...cand]) if (x >= 0) for (let d = 0; d < 6; d++) cand.add(grid.neighbour(x, d));
  }
  let best = -1, bestS = Infinity;
  for (const x of cand) {
    if (!free(x)) continue;
    const sc = Math.hypot(grid.cx(x) - grid.cx(c.cell), grid.cy(x) - grid.cy(c.cell)) / grid.R + navyBad(x) + (load.get(x) || 0) * 0.7 +
      (plateZone(w).has(x) ? 2 : 0);
    if (sc < bestS) { bestS = sc; best = x; }
  }
  return best >= 0 ? best : chooseCell(m, c, blocked, load);
}

// A cluster's members fanned out inside its hex: Navy members on the slots facing water (spread over the water
// edge), the rest on the remaining slots, two rings when there are more than seven.
function fanMembers(m, c) {
  const { w } = m;
  const { grid } = w;
  const cell = c.drawCell, R = grid.R, cx = grid.cx(cell), cy = grid.cy(cell);
  const waterDeg = [];
  for (let d = 0; d < 6; d++) {
    const j = grid.neighbour(cell, d);
    if (j >= 0 && w.water?.[j]) waterDeg.push((Math.atan2(grid.cy(j) - cy, grid.cx(j) - cx) * 180) / Math.PI);
  }
  // no water beside the hex: Navy members face the nearest water instead (and draw inland, see layers.js)
  const inland = waterDeg.length === 0;
  if (inland) {
    let best = -1, bestD = Infinity;
    for (let i = 0; i < grid.size; i++) {
      if (!w.water?.[i]) continue;
      const dd = Math.hypot(grid.cx(i) - cx, grid.cy(i) - cy);
      if (dd < bestD && dd < 6 * R) { bestD = dd; best = i; }
    }
    if (best >= 0) waterDeg.push((Math.atan2(grid.cy(best) - cy, grid.cx(best) - cx) * 180) / Math.PI);
  }
  for (const it of c.members) it.inlandNavy = inland && it.fort === "navy";
  const n = c.members.length;
  const outer = n > 7 ? 0.66 : 0.56;
  const slots = [];
  const nOuter = n > 7 ? Math.min(n - 1, 8) : n === 1 ? 0 : n - 1;
  for (let k = 0; k < nOuter; k++) slots.push({ deg: (360 * k) / nOuter + 90, r: outer });
  slots.push({ deg: 0, r: 0 }); // the centre
  if (n > nOuter + 1) for (let k = 0; k < n - nOuter - 1; k++) slots.push({ deg: (360 * k) / (n - nOuter - 1) + 30, r: 0.3 });
  const taken = new Set();
  const order = [...c.members].sort((a, b) => (b.fort === "navy") - (a.fort === "navy") || a.prio - b.prio);
  for (const it of order) {
    let best = -1, bestS = Infinity;
    slots.forEach((s, k) => {
      if (taken.has(k)) return;
      // Navy: the outer slot closest to a water side; others: prefer slots away from water
      const toWater = waterDeg.length ? Math.min(...waterDeg.map((a) => angDist(a, s.deg))) : 90;
      const sc = it.fort === "navy" ? (s.r < outer ? 1000 : 0) + toWater : (s.r === 0 ? -5 : 0) - toWater * 0.05 + k * 0.01;
      if (sc < bestS) { bestS = sc; best = k; }
    });
    taken.add(best);
    const s = slots[best];
    it.drawCell = cell;
    it.nudged = cell !== it.cell;
    it.x = cx + Math.cos((s.deg * Math.PI) / 180) * s.r * R;
    it.y = cy + Math.sin((s.deg * Math.PI) / 180) * s.r * R;
    it.k = n > 7 ? 0.48 : 0.56;
    it.slot = best;
  }
}

// --- AU M4 Great Barrier Reef ribbon (STYLE_AU §5.3) -------------------------------------------------------------------
// The water hexes of the Queensland shelf (about 10.5–24.5°S, east of 142.5°E), 1–5 hexes from the coast, that the
// reef art paints with turquoise patches; only when wonders.json lists the Great Barrier Reef.
function reefRibbonCells(w, data) {
  const gbr = (data?.wonders || []).find((x) => x?.id === "whc-154" || /Great Barrier Reef/i.test(x?.name || ""));
  if (!gbr || w.region !== "au" || !w.zones) return [];
  const { grid } = w;
  const owner = w.raw.owner;
  const dist = new Int16Array(grid.size).fill(-1);
  let front = [];
  for (let i = 0; i < grid.size; i++) if (owner[i] >= 0) { dist[i] = 0; front.push(i); }
  for (let d = 1; d <= 5 && front.length; d++) {
    const next = [];
    for (const i of front) for (let k = 0; k < 6; k++) {
      const j = grid.neighbour(i, k);
      if (j >= 0 && dist[j] < 0 && owner[j] === -1 && w.water?.[j]) { dist[j] = d; next.push(j); }
    }
    front = next;
  }
  const out = [];
  for (let i = 0; i < grid.size; i++) {
    if (dist[i] < 1) continue;
    const lat = w.zones.lat[i], lon = w.zones.lon[i];
    if (lat > -10.5 || lat < -24.5 || lon < 142.5 || lon > 154) continue;
    out.push({ cell: i, ring: dist[i] });
  }
  return out;
}

// AU M4: with `tons` null (no open tonnage by port) every port is drawn at one fixed "major port" tier (1), not as
// the smallest; the US keeps portTier (a null there still means the smallest tier).
const portTierFor = (w, p) => (w.region === "au" && p?.tons == null ? 1 : portTier(p));

// AU M4: a site placed at a gazetteer point (estimates ["point"]) is drawn and described with ≈.
export const isApprox = (x) => Array.isArray(x?.estimates) && x.estimates.includes("point");

const okCell = (w) => (x) => x && Number.isInteger(x.cell) && x.cell >= 0 && x.cell < w.grid.size;

function hashStr(s) {
  let h = 2166136261;
  for (const ch of String(s)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

// Preferred direction (deg, y down) toward the site's true position, or `def` when it sits at the centre.
function towards(w, it, def) {
  const { grid } = w;
  if (!Number.isFinite(it.x) || !Number.isFinite(it.y)) return def;
  const dx = it.x - grid.cx(it.cell), dy = it.y - grid.cy(it.cell);
  if (Math.hypot(dx, dy) < 0.2 * grid.R) return def;
  return (Math.atan2(dy, dx) * 180) / Math.PI;
}

// A port leans toward open water: its true point if it is off the centre, else the first water neighbour.
function waterAngle(w, p) {
  const a = towards(w, p, null);
  if (a != null) return a;
  for (let d = 0; d < 6; d++) {
    const j = w.grid.neighbour(p.cell, d);
    if (j >= 0 && w.water?.[j]) return d * 60;
  }
  return 90;
}

function nearWater(w, cell) {
  if (w.water?.[cell]) return true;
  for (let d = 0; d < 6; d++) {
    const j = w.grid.neighbour(cell, d);
    if (j >= 0 && w.water?.[j]) return true;
  }
  return false;
}

const angDist = (a, b) => {
  const d = Math.abs((((a - b) % 360) + 360) % 360);
  return Math.min(d, 360 - d);
};

// Hexes a site should not stand on: city tiles, big metros' spill tiles, and the two hexes above a sizeable city where
// its banner plate sits (banners are drawn over the map every frame, so a site there would be hidden).
const BANNER_POP = 2.5e5;
function blockedCells(w) {
  const out = new Set(w.cityByCell.keys());
  try { for (const c of metroSpill(w).keys()) out.add(c); } catch { /* no spill art: city tiles only */ }
  for (const [cell, city] of w.cityByCell) {
    if (!(city.population >= BANNER_POP)) continue;
    for (const d of [4, 5]) {
      const j = w.grid.neighbour(cell, d);
      if (j >= 0) out.add(j);
    }
  }
  return out;
}

/**
 * The hex to draw a site on: its own, or for a blocked hex the best free one: its own footprint nearby or one ring out,
 * and only when that ring is all taken (a dense metro on a coast) two rings out. Null-safe for sites without x/y.
 */
const WATER_OK = new Set(["coast", "bridge", "dam"]);
// Wonders whose art is about the shore (AU World Heritage motifs): they stand on a coastal hex, never inland.
export const COASTAL_MOTIFS = new Set(["reef", "bay", "island", "sand_island", "concert_hall"]);
const isCoastal = (it) => it.kind === "wonder" && COASTAL_MOTIFS.has(it.motif);
// The water neighbour of `cell` nearest (tx, ty), or -1.
function waterSide(w, cell, tx, ty) {
  let best = -1, bestD = Infinity;
  for (let d = 0; d < 6; d++) {
    const j = w.grid.neighbour(cell, d);
    if (j < 0 || !w.water?.[j]) continue;
    const dd = Math.hypot(w.grid.cx(j) - tx, w.grid.cy(j) - ty);
    if (dd < bestD) { bestD = dd; best = j; }
  }
  return best;
}
/**
 * A coastal wonder: its own hex when that is free coastal land; else the nearest free coastal land hex one ring out
 * (two for an inland data cell); else (a coastal city fills the shore, e.g. a harbour-side hall) an inset on the water
 * edge of the shore hex nearest its true point, its own or a neighbour (it.inset = true; place() puts it there, small).
 */
function chooseCoastal(m, it, blocked) {
  const { w } = m;
  const { grid } = w;
  const tx = Number.isFinite(it.data.x) ? it.data.x : grid.cx(it.cell);
  const ty = Number.isFinite(it.data.y) ? it.data.y : grid.cy(it.cell);
  const shore = (c) => c >= 0 && !w.water?.[c] && nearWater(w, c);
  if (shore(it.cell) && !blocked.has(it.cell)) return it.cell;
  const rings = [new Set()];
  for (let d = 0; d < 6; d++) rings[0].add(grid.neighbour(it.cell, d));
  if (!shore(it.cell)) {
    rings.push(new Set());
    for (const c of rings[0]) if (c >= 0) for (let d = 0; d < 6; d++) rings[1].add(grid.neighbour(c, d));
  }
  for (const ring of rings) {
    let best = -1, bestD = Infinity;
    for (const c of ring) {
      if (c === it.cell || blocked.has(c) || !shore(c)) continue;
      const dd = Math.hypot(grid.cx(c) - tx, grid.cy(c) - ty);
      if (dd < bestD) { bestD = dd; best = c; }
    }
    if (best >= 0) return best;
  }
  // Inset: on the shore hex (its own or a neighbour, city-filled) nearest the true point, at its water edge.
  let best = shore(it.cell) ? it.cell : -1;
  let bestD = best >= 0 ? Math.hypot(grid.cx(best) - tx, grid.cy(best) - ty) : Infinity;
  for (const c of rings[0]) {
    if (!shore(c)) continue;
    const dd = Math.hypot(grid.cx(c) - tx, grid.cy(c) - ty);
    if (dd < bestD) { bestD = dd; best = c; }
  }
  if (best < 0) return it.cell;
  it.inset = true;
  return best;
}
function chooseCell(m, it, blocked, load) {
  const { grid } = m.w;
  it.inset = false;
  if (it.cluster && it.members) return chooseClusterCell(m, it, blocked, load);
  if (it.kind === "wonder" && it.motif === "reef") {
    const wc = chooseWater(m, it);
    if (wc >= 0) return wc;
  }
  if (isCoastal(it)) return chooseCoastal(m, it, blocked);
  if (it.navyAU) {
    const nc = chooseNavy(m, it, blocked, load);
    if (nc >= 0) return nc;
  }
  if (!blocked.has(it.cell)) return it.cell;
  const tx = Number.isFinite(it.data.x) ? it.data.x : grid.cx(it.cell);
  const ty = Number.isFinite(it.data.y) ? it.data.y : grid.cy(it.cell);
  const own = new Set(Array.isArray(it.data.cells) ? it.data.cells : []);
  const waterOk = it.kind === "port" || WATER_OK.has(it.motif); // a harbour, a bridge or a lighthouse may stand on water
  const ring1 = new Set();
  for (let d = 0; d < 6; d++) ring1.add(grid.neighbour(it.cell, d));
  // a fort or park that spans several hexes may stand anywhere on its own ground nearby
  for (const c of own) if (Math.hypot(grid.cx(c) - tx, grid.cy(c) - ty) < 2.6 * grid.R) ring1.add(c);
  const pick = (cand, extra) => {
    let best = -1, bestS = Infinity;
    for (const c of cand) {
      if (!(c >= 0) || c === it.cell || blocked.has(c)) continue;
      if (m.w.water?.[c] && !waterOk) continue;
      const sc = Math.hypot(grid.cx(c) - tx, grid.cy(c) - ty) / grid.R + extra + (load.get(c) || 0) * 0.7 - (own.has(c) ? 0.4 : 0) +
        (m.w.resources?.byCell?.get(c)?.length ? 0.3 : 0);
      if (sc < bestS) { bestS = sc; best = c; }
    }
    return best;
  };
  let best = pick(ring1, 0);
  if (best < 0) {
    const ring2 = new Set();
    for (const c of ring1) if (c >= 0) for (let d = 0; d < 6; d++) ring2.add(grid.neighbour(c, d));
    best = pick(ring2, 0.5);
  }
  return best >= 0 ? best : it.cell;
}

// AU M4: a reef wonder stands on the water hex nearest its true point (its own hex when that is water), up to 3 rings.
function chooseWater(m, it) {
  const { w } = m;
  const { grid } = w;
  const tx = Number.isFinite(it.data.x) ? it.data.x : grid.cx(it.cell), ty = Number.isFinite(it.data.y) ? it.data.y : grid.cy(it.cell);
  const at = grid.cellAt(tx, ty);
  if (at >= 0 && w.water?.[at] && w.raw.owner[at] === -1) return at;
  let ring = new Set([it.cell, at].filter((c) => c >= 0));
  const seen = new Set(ring);
  for (let d = 0; d < 3; d++) {
    const next = new Set();
    for (const c of ring) for (let k = 0; k < 6; k++) {
      const j = grid.neighbour(c, k);
      if (j >= 0 && !seen.has(j)) { seen.add(j); next.add(j); }
    }
    let best = -1, bestD = Infinity;
    for (const c of next) {
      if (!w.water?.[c] || w.raw.owner[c] !== -1) continue;
      const dd = Math.hypot(grid.cx(c) - tx, grid.cy(c) - ty);
      if (dd < bestD) { bestD = dd; best = c; }
    }
    if (best >= 0) return best;
    ring = next;
  }
  return -1;
}

// AU M4: a lone Navy base stands on a coastal land hex where one is free within 2 rings (its own first), so its wharf
// glyph meets water; -1 when none is (then the usual rule applies).
function chooseNavy(m, it, blocked, load) {
  const { w } = m;
  const { grid } = w;
  const coastal = (x) => x >= 0 && !w.water?.[x] && nearWater(w, x) && !blocked.has(x);
  if (coastal(it.cell)) return it.cell;
  let ring = [it.cell];
  const seen = new Set(ring);
  for (let d = 0; d < 2; d++) {
    const next = [];
    for (const c of ring) for (let k = 0; k < 6; k++) {
      const j = grid.neighbour(c, k);
      if (j >= 0 && !seen.has(j)) { seen.add(j); next.push(j); }
    }
    let best = -1, bestS = Infinity;
    for (const c of next) {
      if (!coastal(c)) continue;
      const sc = Math.hypot(grid.cx(c) - grid.cx(it.cell), grid.cy(c) - grid.cy(it.cell)) / grid.R + (load.get(c) || 0) * 0.7;
      if (sc < bestS) { bestS = sc; best = c; }
    }
    if (best >= 0) return best;
    ring = next;
  }
  return -1;
}

/** Assign each site a hex (off city tiles) and a slot in it (highest priority first). */
function place(m) {
  const { grid } = m.w;
  const R = grid.R;
  // clustered bases are placed with their cluster (fanned out inside its hex below)
  const all = [...m.wonders, ...m.installations.filter((i) => !i.cluster), ...m.clusters, ...m.ports, ...m.airports].sort((a, b) => a.prio - b.prio);
  const res = m.w.resources?.byCell;
  const blocked = blockedCells(m.w);
  const load = new Map(); // drawCell → sites so far
  for (const it of all) {
    it.drawCell = chooseCell(m, it, blocked, load);
    // a lone Navy base that found no coastal hex draws the inland variant (no wharf on dry land)
    if (it.navyAU) it.inlandNavy = !nearWater(m.w, it.drawCell);
    it.nudged = it.drawCell !== it.cell && !it.inset; // an inset stands at the true point's water edge
    load.set(it.drawCell, (load.get(it.drawCell) || 0) + 1);
  }
  const taken = new Map(); // drawCell → Set(slot index; -1 = centre)
  for (const it of all) {
    const cell = it.drawCell;
    if (it.inset) {
      // On the water edge of its (city-filled) coastal hex, toward the true point, drawn small.
      const tx = Number.isFinite(it.data.x) ? it.data.x : grid.cx(cell), ty = Number.isFinite(it.data.y) ? it.data.y : grid.cy(cell);
      const j = waterSide(m.w, cell, tx, ty);
      const a = j >= 0 ? Math.atan2(grid.cy(j) - grid.cy(cell), grid.cx(j) - grid.cx(cell)) : Math.PI / 2;
      it.x = grid.cx(cell) + Math.cos(a) * 0.62 * R;
      it.y = grid.cy(cell) + Math.sin(a) * 0.62 * R;
      it.k = 0.6;
      it.slot = -2;
      continue;
    }
    // sites sharing a hex are drawn smaller so each keeps its own slot
    const n = load.get(cell);
    const isCity = m.w.cityByCell.has(cell);
    it.k = Math.min(isCity ? 0.72 : 1, n >= 3 ? 0.6 : n === 2 ? 0.74 : 1);
    let t = taken.get(cell);
    if (!t) taken.set(cell, (t = new Set()));
    // a Navy base (or a cluster holding one) never takes the centre: it stands on the water edge
    const centreFree = !isCity && !(res && res.get(cell)?.length) && !t.has(-1) && !it.navyAU && !(it.cluster && it.navy);
    let slot = -1;
    if (!centreFree) {
      // lean toward the true point (for a moved site: toward the city it belongs to)
      let pref = it.nudged ? (Math.atan2(grid.cy(it.cell) - grid.cy(cell), grid.cx(it.cell) - grid.cx(cell)) * 180) / Math.PI : it.pref ?? 90;
      if (isCoastal(it)) {
        // a coastal wonder leans toward the water
        const j = waterSide(m.w, cell, Number.isFinite(it.data.x) ? it.data.x : grid.cx(cell), Number.isFinite(it.data.y) ? it.data.y : grid.cy(cell));
        if (j >= 0) pref = (Math.atan2(grid.cy(j) - grid.cy(cell), grid.cx(j) - grid.cx(cell)) * 180) / Math.PI;
      }
      if (it.navyAU || (it.cluster && it.navy) || (it.kind === "wonder" && it.motif === "reef")) {
        // a Navy wharf (or a cluster with one) leans to the hex's water edge; a reef medallion away from the shore
        const j = waterSide(m.w, cell, grid.cx(cell) + Math.cos((pref * Math.PI) / 180) * R, grid.cy(cell) + Math.sin((pref * Math.PI) / 180) * R);
        if (j >= 0) pref = (Math.atan2(grid.cy(j) - grid.cy(cell), grid.cx(j) - grid.cx(cell)) * 180) / Math.PI;
      }
      let best = -1, bestD = Infinity;
      RING.forEach(([, , deg], k) => {
        if (t.has(k)) return;
        const d = angDist(deg, pref) + k * 0.01;
        if (d < bestD) { bestD = d; best = k; }
      });
      slot = best >= 0 ? best : t.size % 6;
    }
    t.add(slot);
    const [ox, oy] = slot < 0 ? [0, 0] : (isCity ? CITY_RING : RING)[slot];
    it.x = grid.cx(cell) + ox * R;
    it.y = grid.cy(cell) + oy * R;
    it.slot = slot;
  }
  for (const c of m.clusters) fanMembers(m, c);
}

/** Glyph size (css px) of a site at a zoom. */
export function siteSize(it, Rpx) {
  const k = Rpx >= 16 ? it.k ?? 1 : 1; // zoomed out only one site per hex shows anyway
  if (it.kind === "port") return k * SITE_RULES.port.size(it.tier, Rpx);
  if (it.kind === "airport") return k * SITE_RULES.airport.size(it.tier, Rpx);
  if (it.kind === "fort") return k * SITE_RULES.fort.size(it.tier, Rpx);
  return k * SITE_RULES.wonder.size(it.data.rank || 99, Rpx);
}

/**
 * The items of a layer drawn at this zoom: passing their zoom rule, then decluttered greedily by priority (a site is
 * skipped when it would cover more than ~40% of one already kept). Depends only on the zoom (not the viewport), so
 * hit tests agree with what was drawn; cached per 0.25 px bucket.
 */
export function visibleSites(m, layerId, items, Rpx) {
  const b = Math.round(Rpx * 4) / 4;
  const key = `${layerId}|${b}`;
  let out = m._vis.get(key);
  if (out) return out;
  const s = b / m.w.grid.R; // css px per km
  const cand = items.filter((it) => b >= it.minRpx && !(it.maxRpx && b >= it.maxRpx)).sort((p, q) => p.prio - q.prio);
  out = [];
  const kept = [];
  for (const it of cand) {
    const r = siteSize(it, b) / 2;
    const x = it.x * s, y = it.y * s;
    let ok = true;
    for (const [kx, ky, kr] of kept) {
      if ((kx - x) ** 2 + (ky - y) ** 2 < ((kr + r) * 0.62) ** 2) { ok = false; break; }
    }
    if (!ok) continue;
    kept.push([x, y, r]);
    out.push(it);
  }
  if (m._vis.size > 400) m._vis.clear();
  m._vis.set(key, out);
  return out;
}

/** The topmost item of `list` under (x, y) km at this zoom, or null. */
export function hitSites(list, x, y, Rpx, grid) {
  const s = Rpx / grid.R;
  for (let k = list.length - 1; k >= 0; k--) {
    const it = list[k];
    const r = (siteSize(it, Rpx) / 2) * 0.85 / s;
    if ((it.x - x) ** 2 + (it.y - y) ** 2 <= r * r) return it;
  }
  return null;
}
