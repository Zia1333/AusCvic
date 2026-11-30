// Terrain tables. world.json v2 ships its own `tables` (water / relief / cover); these are the fallbacks used
// when a field is missing, and the v1 `terrain` codes, which are translated into the v2 arrays.
import { parseHex } from "./color.js";

// v1 terrain codes (pipeline/build/world.py before v2). Only used to derive water/relief from old files.
export const V1_TERRAIN = [
  { id: 0, name: "Ocean", water: 1 }, { id: 1, name: "Coast", water: 2 }, { id: 2, name: "Lake", water: 3 },
  { id: 3, name: "Lowlands" }, { id: 4, name: "Plains" }, { id: 5, name: "High plains" }, { id: 6, name: "Plateau" },
  { id: 7, name: "Hills", relief: 1 }, { id: 8, name: "Mountains", relief: 2 }, { id: 9, name: "Alpine", relief: 3 },
];

export const DEFAULT_TABLES = {
  water: [
    { id: 0, name: "Land" },
    { id: 1, name: "Ocean", color: "#1b4266", rule: "Water deeper than ~200 m, away from land." },
    { id: 2, name: "Coast", color: "#2d6d97", rule: "Water next to land or shallower than 200 m." },
    { id: 3, name: "Lake", color: "#3a80b0", rule: "Hex centre inside a Natural Earth lake." },
  ],
  relief: [
    { id: 0, name: "Flat", rule: "Gentle terrain." },
    { id: 1, name: "Hills", rule: "Rough terrain inside the hex." },
    { id: 2, name: "Mountains", rule: "Very rough or high terrain." },
    { id: 3, name: "Peaks", rule: "Alpine heights." },
  ],
  cover: [
    { id: 0, key: "none", name: "Unknown" },
    { id: 1, key: "forest_deciduous", name: "Deciduous forest", color: "#4f7a35" },
    { id: 2, key: "forest_evergreen", name: "Evergreen forest", color: "#2f5f3a" },
    { id: 3, key: "forest_mixed", name: "Mixed forest", color: "#436d36" },
    { id: 4, key: "scrub", name: "Scrub & desert", color: "#b8a26a" },
    { id: 5, key: "grassland", name: "Grassland", color: "#9fb35a" },
    { id: 6, key: "pasture", name: "Pasture & hay", color: "#a8b862" },
    { id: 7, key: "cropland", name: "Cropland", color: "#c2b65c" },
    { id: 8, key: "wetland", name: "Wetland", color: "#4f7f68" },
    { id: 9, key: "urban", name: "Urban", color: "#8c8780" },
    { id: 10, key: "barren", name: "Barren", color: "#b9ab94" },
    { id: 11, key: "ice", name: "Ice & snow", color: "#e8eef2" },
  ],
};

// Cover ids of the US build (usaciv's NLCD groups). Art code should not compare raw ids: use coverArtTable().
export const COVER = {
  NONE: 0, DECIDUOUS: 1, EVERGREEN: 2, MIXED: 3, SCRUB: 4, GRASS: 5, PASTURE: 6, CROP: 7, WETLAND: 8, URBAN: 9,
  BARREN: 10, ICE: 11,
};

// Cover ids of the Australian build (DATA_CONTRACTS.md world.json, AU land-cover table). Ids 1-3 and 6 reuse US
// slots with another meaning, so never compare a raw id across regions; go by the table's `key`.
export const COVER_AU = {
  NONE: 0, FOREST_CLOSED: 1, FOREST_OPEN: 2, WOODLAND: 3, SCRUB: 4, GRASSLAND: 5, SALT_PAN: 6, CROP: 7, WETLAND: 8,
  URBAN: 9, BARREN: 10, ICE: 11,
};

// AU cover defaults, used where world.json's tables.cover omits a field. The colours are the flat tile colours that
// render/art/terrain.js paints over (closed canopy, olive open forest, olive-green savanna woodland, red-earth mallee,
// burnt-ochre spinifex, white salt crust, light wheat, wetland, urban, red sand). Palette: docs/STYLE_AU.md §2.1, the
// same values as pipeline/build/world.py AU_COVER; every pair is at least ΔE 14 (CIE76) apart.
export const DEFAULT_COVER_AU = [
  { id: 0, key: "none", name: "Unknown" },
  { id: 1, key: "forest_closed", name: "Closed forest", color: "#30573a" },
  { id: 2, key: "forest_open", name: "Open forest", color: "#5f7d45" },
  { id: 3, key: "woodland", name: "Savanna woodland", color: "#88924a" },
  { id: 4, key: "scrub", name: "Scrub & mallee", color: "#a8805a" },
  { id: 5, key: "grassland", name: "Grassland & spinifex", color: "#cc8d4c" },
  { id: 6, key: "salt_pan", name: "Salt lake", color: "#ece6dc" },
  { id: 7, key: "cropland", name: "Cropland", color: "#e0c870" },
  { id: 8, key: "wetland", name: "Wetland & mangrove", color: "#4f7f68" },
  { id: 9, key: "urban", name: "Urban", color: "#8c8780" },
  { id: 10, key: "barren", name: "Bare ground", color: "#b9562f" },
  { id: 11, key: "ice", name: "Ice & snow", color: "#e8eef2" },
];

// AU grassland is one data class drawn in three regional art variants (STYLE_AU.md §3.3). The arid variant is the
// table's own grassland colour; these two replace it in the tropics and the temperate south-east, south-west and
// Tasmania. Art only: legends and the Almanac keep the data class name.
export const AU_GRASS_VARIANT = Object.freeze({ tropical: "#c4a050", temperate: "#b9be72" });
/** Grass zones of an AU cell (world.js prepareWorld → w.zone): 0 no projection / not AU, then arid, tropical, temperate. */
export const ZONE = Object.freeze({ NONE: 0, ARID: 1, TROPICAL: 2, TEMPERATE: 3 });

/** Inverse of the pipeline's Albers equal-area conic (pipeline/core/geo.py Albers + MapProjection) for a world.json
 *  `projection`: (x, y) map km (origin top-left, y down) → [lon, lat] in degrees. */
export function albersInverse(p) {
  const RAD = Math.PI / 180, RE = p.sphere_km ?? 6371.0088;
  const p1 = p.lat1 * RAD, p2 = p.lat2 * RAD, p0 = p.lat0 * RAD;
  const n = (Math.sin(p1) + Math.sin(p2)) / 2;
  const c = Math.cos(p1) ** 2 + 2 * n * Math.sin(p1);
  const rho0 = (RE * Math.sqrt(c - 2 * n * Math.sin(p0))) / n, sign = n > 0 ? 1 : -1;
  const margin = p.margin ?? 0;
  return (x, y) => {
    const X = x + p.min_x - margin, Y = p.max_y + margin - y;
    const dy = rho0 - Y, rho = Math.hypot(X, dy);
    const s = (c - ((rho * n) / RE) ** 2) / (2 * n);
    return [p.lon0 + Math.atan2(sign * X, sign * dy) / n / RAD, Math.asin(Math.max(-1, Math.min(1, s))) / RAD];
  };
}

/** AU climate zones per cell, for the regional art (STYLE_AU.md §3.3–3.5): {lon, lat, zone, tropic}, where
 *  tropic (0..1) blends the tropical grass variant in between 21°S and 19°S. Temperate: Tasmania (state fips "6"),
 *  south of 31°S and east of 140°E or west of 121°E, and high country (mean ≥ 700 m) south of 28°S. The 28°S limit
 *  keeps the MacDonnell and Hamersley tablelands (700–780 m) arid. Null for a world without a projection. */
export function auZones(world, grid) {
  if (!world.projection) return null;
  const inv = albersInverse(world.projection);
  const n = grid.size;
  const lon = new Float32Array(n), lat = new Float32Array(n), tropic = new Float32Array(n), zone = new Uint8Array(n);
  const tasIdx = (world.states || []).findIndex((s) => s.fips === "6");
  for (let i = 0; i < n; i++) {
    const [lo, la] = inv(grid.cx(i), grid.cy(i));
    lon[i] = lo;
    lat[i] = la;
    tropic[i] = Math.min(1, Math.max(0, (la + 21) / 2));
    const temperate = (tasIdx >= 0 && world.owner[i] === tasIdx) || la < -39.2
      || (la < -31 && (lo > 140 || lo < 121)) || (world.elev[i] >= 700 && la < -28);
    zone[i] = temperate ? ZONE.TEMPERATE : tropic[i] >= 0.5 ? ZONE.TROPICAL : ZONE.ARID;
  }
  return { lon, lat, tropic, zone };
}

// Map regions: "us" = usaciv's lower 48 (the default); "au" = Australia (Australian Albers, EPSG:3577 parameters).
export const REGION = Object.freeze({ US: "us", AU: "au" });
const AU_ONLY_KEYS = new Set(["forest_closed", "forest_open", "woodland", "salt_pan"]);

/** The region a cover table belongs to, from its keys; null when it has none. */
function regionOfTables(tables) {
  const cover = tables?.cover;
  if (!Array.isArray(cover) || !cover.some((t) => t.key)) return null;
  return cover.some((t) => AU_ONLY_KEYS.has(t.key)) ? REGION.AU : REGION.US;
}

/** The region of a world.json: from its land-cover keys (what the art depends on), else from `projection`
 *  (EPSG:3577, or a cone with both standard parallels south of the equator), else US. */
export function worldRegion(world) {
  const byKeys = regionOfTables(world?.tables);
  if (byKeys) return byKeys;
  const p = world?.projection;
  if (p && (/3577/.test(p.crs || "") || (p.lat1 < 0 && p.lat2 < 0))) return REGION.AU;
  return REGION.US;
}

// Art kinds: what render/art/terrain.js draws for a cell's cover. The US kinds equal the US cover ids, so a US world
// keeps exactly its old art; the AU covers get kinds of their own.
export const ART = Object.freeze({
  NONE: 0, DECIDUOUS: 1, EVERGREEN: 2, MIXED: 3, SCRUB: 4, GRASS: 5, PASTURE: 6, CROP: 7, WETLAND: 8, URBAN: 9,
  BARREN: 10, ICE: 11,
  // Australia
  FOREST_CLOSED: 12, FOREST_OPEN: 13, SAVANNA: 14, MALLEE: 15, SPINIFEX: 16, SALT_PAN: 17, WHEATBELT: 18,
  RED_DESERT: 19, WETLAND_AU: 20,
});
const ART_BY_KEY = {
  us: {
    none: ART.NONE, forest_deciduous: ART.DECIDUOUS, forest_evergreen: ART.EVERGREEN, forest_mixed: ART.MIXED,
    scrub: ART.SCRUB, grassland: ART.GRASS, pasture: ART.PASTURE, cropland: ART.CROP, wetland: ART.WETLAND,
    urban: ART.URBAN, barren: ART.BARREN, ice: ART.ICE,
  },
  au: {
    none: ART.NONE, forest_closed: ART.FOREST_CLOSED, forest_open: ART.FOREST_OPEN, woodland: ART.SAVANNA,
    scrub: ART.MALLEE, grassland: ART.SPINIFEX, salt_pan: ART.SALT_PAN, cropland: ART.WHEATBELT,
    wetland: ART.WETLAND_AU, urban: ART.URBAN, barren: ART.RED_DESERT, ice: ART.ICE,
  },
};

/** cover id → art kind (a Uint8Array indexed by id), from the cover table's keys in `region`. A US entry without a
 *  key falls back to its id (the US kinds equal the US ids); an unknown key draws as "none" (texture only). */
export function coverArtTable(coverTable, region = REGION.US) {
  const byKey = ART_BY_KEY[region] || ART_BY_KEY.us;
  const out = new Uint8Array(Math.max(11, ...coverTable.map((t) => t.id)) + 1);
  for (const t of coverTable) {
    const k = t.key != null ? byKey[t.key] ?? ART_BY_KEY.us[t.key] : undefined;
    out[t.id] = k ?? (region === REGION.US && t.key == null && t.id <= 11 ? t.id : ART.NONE);
  }
  return out;
}

/** Id of the first cover-table entry with one of `keys`, or -1. */
export function coverIdByKey(coverTable, ...keys) {
  for (const k of keys) {
    const t = coverTable.find((x) => x.key === k);
    if (t) return t.id;
  }
  return -1;
}

// Merge the file's tables over the region's defaults (by id), so a missing colour or name never breaks rendering.
export function resolveTables(tables, region = regionOfTables(tables) || REGION.US) {
  const out = {};
  for (const key of ["water", "relief", "cover"]) {
    const defaults = key === "cover" && region === REGION.AU ? DEFAULT_COVER_AU : DEFAULT_TABLES[key];
    const byId = new Map(defaults.map((t) => [t.id, { ...t }]));
    for (const t of tables?.[key] || []) byId.set(t.id, { ...(byId.get(t.id) || {}), ...t });
    out[key] = [...byId.values()].sort((a, b) => a.id - b.id);
  }
  return out;
}

// Elevation colour ramp for land without land-cover data (foreign land under fog, v1 files).
const ELEV_STOPS = [
  [-100, "#5d8a39"], [250, "#7c9744"], [700, "#a39c58"], [1400, "#b09366"], [2200, "#9a8068"], [3000, "#8c8078"],
  [3800, "#d8dde0"],
].map(([e, c]) => [e, parseHex(c)]);

export function elevColor(elev) {
  if (elev <= ELEV_STOPS[0][0]) return ELEV_STOPS[0][1];
  for (let k = 1; k < ELEV_STOPS.length; k++) {
    const [e1, c1] = ELEV_STOPS[k];
    if (elev <= e1) {
      const [e0, c0] = ELEV_STOPS[k - 1];
      const t = (elev - e0) / (e1 - e0);
      return [c0[0] + (c1[0] - c0[0]) * t, c0[1] + (c1[1] - c0[1]) * t, c0[2] + (c1[2] - c0[2]) * t];
    }
  }
  return ELEV_STOPS[ELEV_STOPS.length - 1][1];
}

export const OCEAN_DEEP = parseHex("#0d2a47");
export const OCEAN_DEEP_CSS = "#0d2a47";
