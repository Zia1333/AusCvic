// The trailer's storyboard: shots, camera moves and the words on screen. Every number shown comes from web/data at
// render time (see `gatherFacts` below); nothing here is hard-coded data. Places are looked up by the AU ids the data
// uses (cities.json GCCSA ids, wonders.json ids, lens ids), with a fallback by name or kind, and a beat whose data is
// missing degrades to a plainer shot rather than failing.
//
// Beats (AU): the national view → the Pilbara (terrain and resources) → Sydney → lenses over Sydney and Melbourne
// (born overseas, SEIFA disadvantage, degrees) → the Queensland coast with key freight routes, ports, airports and
// the Great Barrier Reef → Sydney's City View → major air passenger routes → GDP circles → Canberra → end card.
// First Nations World Heritage properties appear only as their plain emblem on the map, never as a featured beat;
// defence bases are not shown.
//
// To re-render with the site's name, edit CONFIG and press Render again.
export const CONFIG = {
  title: "Australia",
  subtitle: "as a strategy game — built from real public data",
  url: "", // shown big on the end card ("" shows the cta line instead)
  cta: "auciv · open source · after usaciv by Andrej Karpathy", // shown on the end card instead while url is empty ("" hides the line)
};

import {
  titleCard, endCard, caption, chip, lensLegend, cityPanel, caravans, routeGlow, pulseRing, vignette, darken, gdpCircles,
  win, smooth, lerp, clamp01,
} from "./overlays.js";
import { badgeOf, cityDistricts } from "../../js/ext/cityView/districts.js";
import { figureCanvas } from "../../js/ext/cityView/figures.js";

export const FPS = 30;
export const W = 1920, H = 1080;
const FADE = 0.45; // crossfade between shots, s

// --- number formatting ------------------------------------------------------------------------------------------
const money = (v) => {
  if (v >= 1e12) return `A$${(v / 1e12).toFixed(2)} trillion`;
  if (v >= 1e9) return `A$${(v / 1e9).toFixed(1)} billion`;
  return `A$${(v / 1e6).toFixed(0)} million`;
};
const moneyShort = (v) => (v >= 1e12 ? `A$${(v / 1e12).toFixed(2)}T` : v >= 1e9 ? `A$${(v / 1e9).toFixed(0)}B` : `A$${(v / 1e6).toFixed(0)}M`);
const people = (v) => (v >= 1e6 ? `${(v / 1e6).toFixed(1)} million` : `${Math.round(v / 1e3)},000`);
const peopleShort = (v) => (v >= 1e6 ? `${(v / 1e6).toFixed(2)}M` : `${Math.round(v / 1e3)}K`);
const int = (v) => Math.round(v).toLocaleString("en-AU");
/** The financial year that ends in `year`, "2025–26" (STYLE_AU: en dash). */
const fy = (year) => (Number.isFinite(year) ? `${year - 1}–${String(year % 100).padStart(2, "0")}` : "");
/** The City View header's official name: AU "Greater Sydney · GCCSA" (as app/locale.js cityOfficial), else `full`. */
function officialName(c, region) {
  const full = String(c?.full || c?.name || "");
  if (region !== "au") return full;
  const base = full.replace(/\s*\((Greater Capital City Statistical Area|Significant Urban Area)\)\s*$/i, "").trim();
  const tag = c?.kind === "gccsa" ? "GCCSA" : c?.kind === "sua" ? "SUA" : "";
  return base ? `${base}${tag ? ` · ${tag}` : ""}` : full;
}
const approxOf = (o, key) => (Array.isArray(o?.estimates) && o.estimates.includes(key) ? "≈" : "");
function oneIn(share) {
  if (!(share > 0)) return "none";
  if (share >= 0.3) return `${Math.round(share * 10)} in 10`;
  return `1 in ${Math.round(1 / share)}`;
}
const stripParen = (s) => String(s || "").replace(/\s*\(.*?\)\s*/g, " ").replace(/\s+/g, " ").trim();
// Short on-screen names for a few sources (the full titles are in sources.json and the app's Almanac); the year,
// when the title has one, is read from the title.
const SHORT = { etopo_au: "ETOPO1", dea_land_cover: "DEA Land Cover", ga_operating_mines_2025: "Geoscience Australia mines",
  abs_census_gcp_2021: "ABS Census", abs_seifa_2021_sa2: "ABS SEIFA" };
function srcLabel(s) {
  if (!s) return "";
  if (!SHORT[s.id]) return stripParen(s.title);
  const y = /\b(19|20)\d\d\b/.exec(s.title) || /\b(19|20)\d\d\b/.exec(s.vintage || "");
  return SHORT[s.id] + (y ? ` ${y[0]}` : "");
}

// --- camera -----------------------------------------------------------------------------------------------------
/** Interpolate two camera keys: position linearly, zoom geometrically (so a zoom feels even). */
function camAt(a, b, k) {
  return { x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), rpx: Math.exp(lerp(Math.log(a.rpx), Math.log(b.rpx), k)) };
}
/** A zoom between two keys that keeps the ground under the moving point steady (no swing): the position follows
 *  1/zoom, not time. */
function camZoom(a, b, k) {
  const rpx = Math.exp(lerp(Math.log(a.rpx), Math.log(b.rpx), k));
  const u = Math.abs(1 / b.rpx - 1 / a.rpx) < 1e-9 ? k : (1 / rpx - 1 / a.rpx) / (1 / b.rpx - 1 / a.rpx);
  return { x: lerp(a.x, b.x, u), y: lerp(a.y, b.y, u), rpx };
}
/** A flight between two far-apart keys: it rises (zooms out by up to 1 + h) mid-way, so the ground never streaks. */
function camFly(a, b, k, h = 4) {
  const c = camAt(a, b, k);
  return { ...c, rpx: c.rpx / (1 + h * Math.sin(Math.PI * k)) };
}
/** Quintic smootherstep: an even softer start and stop than smooth(). */
const smoother = (k) => { k = clamp01(k); return k * k * k * (k * (6 * k - 15) + 10); };
/** Slow-in, mostly constant speed, slow-out: for drifts that should never look parked. */
const glide = (k) => 0.35 * clamp01(k) + 0.65 * smooth(k);
/** Gentle start, peak speed early, then a long settle to rest (quartic ease-out of k^1.3). */
const easeOutQ = (k) => 1 - (1 - clamp01(k) ** 1.3) ** 4;

/** Everything the storyboard reads from the data, gathered once (so the words are checkable in one place). */
function gatherFacts(stage) {
  const { data, w } = stage;
  const g = w.grid;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < g.size; i++) {
    if (w.raw.owner[i] < 0) continue;
    const x = g.cx(i), y = g.cy(i);
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const land = { x0, y0, x1, y1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
  // whole-map zoom: the land fills the 1280×720 css frame with a little margin
  const css = { w: W / stage.dpr, h: H / stage.dpr };
  const homeRpx = Math.min((css.w * 0.94) / (x1 - x0 + 2 * g.R), (css.h * 0.9) / (y1 - y0 + 2 * g.R)) * g.R;
  const src = new Map((data.sources || []).map((s) => [s.id, s]));
  const cities = data.cities || [];
  // by cities.json id (GCCSA code for capitals), else by name; the largest city as a last resort
  const city = (id, name) => cities.find((c) => c.id === id) || cities.find((c) => c.name === name) || null;
  const at = (c) => (c ? { x: c.x, y: c.y } : { x: land.cx, y: land.cy });

  // The Pilbara: the mapped iron ore sites in WA's north-west (resources.json), else a fixed point of the region.
  const res = data.resources;
  const iron = (res?.items || []).filter((it) => it.type === "iron" && it.state === "WA" && it.y < land.y0 + 0.45 * (land.y1 - land.y0));
  const pilbara = iron.length
    ? { x: iron.reduce((a, it) => a + it.x, 0) / iron.length, y: iron.reduce((a, it) => a + it.y, 0) / iron.length }
    : { x: land.x0 + 0.17 * (land.x1 - land.x0), y: land.y0 + 0.36 * (land.y1 - land.y0) };
  const ironType = (res?.types || []).find((t) => t.id === "iron");

  // The Great Barrier Reef by its World Heritage id, else any reef property; never a First Nations property.
  const wonders = (data.wonders?.wonders || []).filter((x) => x.first_nations !== true && x.on_map !== false && Number.isFinite(x.x));
  const reef = wonders.find((x) => x.id === "whc-154") || wonders.find((x) => x.motif === "reef") || null;
  return { land, homeRpx, src, city, at, css, pilbara, iron, ironType, reef };
}

/**
 * Build the shot list. Each shot: {id, t0, t1, render(sec) → [{view, alpha}] (map layers to blend, in order),
 * overlay(ctx, sec, frame)} where sec is the shot's local time and frame = {toScreen(x, y) → output px}.
 * Shot ids are the soundtrack's slots (score.js): title, terrain, cities, lenses, improvements, city, trade, economy,
 * capital, end.
 */
export function buildStoryboard(stage, cfg = CONFIG) {
  const { data } = stage;
  const F = gatherFacts(stage);
  const { land, homeRpx, src } = F;
  const shots = [];
  const shot = (s) => { shots.push(s); return s; };
  const WIDE = { banners: false, resources: false, labels: false }; // whole-map look: no banners or state names
  const home = { x: land.cx, y: land.cy, rpx: homeRpx };

  // Transitions (`trans` on the incoming shot): "dip" = through dark (only out of the title), "punch" = a quick
  // zoom-through cut between places far apart, "cut" = the camera carries on from the previous shot's last frame
  // (one continuous move across the shot boundary). Times are absolute seconds.
  const T_TERR = 3.1, T_SYD = 5.8, T_LENS = 9.4, T_IMP = 14.4, T_CITY = 18.8, T_TRADE = 23.3, T_ECON = 26.3,
    T_CAP = 29.0, T_END = 31.6, T_OUT = 34.2;

  // 1. Title over the whole map, slow push-in. The map is already half lit on frame 0. --------------------------
  shot({
    id: "title", t0: 0, t1: T_TERR + 0.2,
    render: (t) => [{ view: { ...camAt({ ...home, rpx: homeRpx * 0.98 }, { x: land.cx + 40, y: land.cy - 10, rpx: homeRpx * 1.1 }, t / 3.3), ...WIDE } }],
    overlay(ctx, t) {
      darken(ctx, W, H, 0.42);
      vignette(ctx, W, H, 0.85);
      titleCard(ctx, W, H, cfg, win(t, -0.5, T_TERR + 0.15, 0.9, 0.4), clamp01((t + 0.4) / 1.6));
    },
  });

  // 2. Terrain and resources: a slow drift over the Pilbara's red ranges and iron ore sites. ---------------------
  const TERR_T = T_SYD - T_TERR;
  const pil = F.pilbara;
  const nIron = data.resources?.summary?.states?.WA?.iron?.count ?? F.iron.length;
  const terrSrc = ["etopo_au", "dea_land_cover", F.ironType?.source || "ga_operating_mines_2025"].map((id) => src.get(id)).filter(Boolean);
  shot({
    id: "terrain", t0: T_TERR, trans: "dip", t1: T_SYD,
    render: (t) => [{ view: camAt({ x: pil.x - 120, y: pil.y - 60, rpx: 30 }, { x: pil.x + 40, y: pil.y + 30, rpx: 37 }, glide(t / (TERR_T + 0.2))) }],
    overlay(ctx, t) {
      caption(ctx, W, H, {
        kicker: "Terrain & resources",
        title: "Every hex from real data",
        sub: nIron ? `The Pilbara: ${nIron} ${(F.ironType?.name || "iron ore").toLowerCase()} sites in Western Australia` : "Elevation and land cover paint the map",
        source: terrSrc.map(srcLabel).join(" · "),
      }, win(t, 0.45, TERR_T + 0.05, 0.45, 0.3), clamp01((t - 0.45) / 0.6));
    },
  });

  // 3. Cities: down the coast into Sydney, which ends on the right third, vertically centred. ---------------------
  const syd = F.city("1GSYD", "Sydney") || [...(data.cities || [])].sort((a, b) => b.population - a.population)[0];
  const sydP = F.at(syd);
  const SYD_T = T_LENS - T_SYD;
  const sydEnd = { x: sydP.x - 60, y: sydP.y + 10, rpx: 62 };
  const SYD_DRIFT = -24; // a slow westward drift (km/s), so the camera never parks before the pull-out
  const sydCam = (t) => { const c = camAt({ x: sydP.x + 60, y: sydP.y - 420, rpx: 28 }, sydEnd, smooth(t / SYD_T)); return { ...c, x: c.x + SYD_DRIFT * (t - SYD_T) }; };
  shot({
    id: "cities", t0: T_SYD, trans: "punch", t1: T_LENS,
    render: (t) => [{ view: sydCam(t) }],
    overlay(ctx, t, frame) {
      if (!syd) return;
      const a = win(t, 1.3, SYD_T - 0.05, 0.5, 0.4);
      const [sx, sy] = frame.toScreen(sydP.x, sydP.y);
      pulseRing(ctx, sx, sy, frame.cam.scale * stage.R * 1.5 * 2.2, a, t);
      caption(ctx, W, H, {
        kicker: "Cities",
        title: syd.name,
        sub: [syd.gdp ? `${approxOf(syd, "gdp")}${money(syd.gdp)} GDP` : "", `${people(syd.population)} people`].filter(Boolean).join(" · "),
        source: `${syd.gdp ? `City GDP: ABS ${fy(syd.gdp_year)}${approxOf(syd, "gdp") ? " (estimated)" : ""} · ` : ""}${data.nation?.vintage || ""}`,
      }, a, clamp01((t - 1.3) / 0.6));
    },
  });

  // 4. Lenses: pull out of Sydney to the south-east (Sydney and Melbourne) as the born-overseas lens washes in, then
  // SEIFA disadvantage and degrees while the camera drifts. ------------------------------------------------------
  const mel = F.at(F.city("2GMEL", "Melbourne"));
  const LENSES = ["foreign_born", "irsd", "bachelors", "income", "density"].map((id) => stage.lensById.get(id)).filter(Boolean).slice(0, 3);
  const nLens = data.lenses?.lenses?.length || LENSES.length;
  const lensFmt = stage.formatLensTick;
  const legendOf = (l) => ({ name: l.name, unit: l.unit, icon: l.icon, ramp: l.ramp, lo: lensFmt(l, 0, 0), hi: lensFmt(l, 1, 4) });
  const LENS_T = T_IMP - T_LENS, ZO = 1.0, LD = (LENS_T - ZO) / Math.max(1, LENSES.length), LK = 0.4;
  const se = { x: (sydP.x + mel.x) / 2 - 20, y: (sydP.y + mel.y) / 2 + 15 };
  const seRpx = Math.min(homeRpx * 2.6, Math.max(homeRpx * 1.2, (F.css.w * 0.5 * stage.R) / Math.max(400, Math.hypot(sydP.x - mel.x, sydP.y - mel.y))));
  const lensA = { x: se.x - 60, y: se.y + 10, rpx: seRpx };
  const lensB = { x: se.x + 60, y: se.y - 10, rpx: seRpx * 1.08 };
  const lensCam = (t) => {
    if (t >= ZO) return camAt(lensA, lensB, clamp01((t - ZO) / (LENS_T - ZO)));
    const c = camZoom(sydEnd, lensA, smooth(t / ZO));
    return { ...c, x: c.x + SYD_DRIFT * t * (1 - smooth(t / ZO)) };
  };
  const lensAt = (t) => {
    const u = Math.max(0, t - ZO);
    const i = Math.min(LENSES.length - 1, Math.floor(u / LD));
    const k = i < LENSES.length - 1 ? smooth((u - (i + 1) * LD + LK) / LK) : 0;
    return { i, k };
  };
  const hasLens = LENSES.length > 0;
  shot({
    id: "lenses", t0: T_LENS, trans: "cut", t1: T_IMP,
    // musical cues (shot-local seconds, read by score.js): each new lens
    cues: LENSES.map((l, i) => (i === 0 ? 0.1 : ZO + i * LD - LK / 2)),
    render(t) {
      const cam = lensCam(t);
      if (!hasLens) return [{ view: { ...cam } }];
      if (t < ZO) {
        return [
          { view: { ...cam } },
          { view: { ...cam, lens: LENSES[0].id, ...WIDE }, alpha: smooth((t - 0.1) / (ZO - 0.2)) },
        ];
      }
      const { i, k } = lensAt(t);
      const out = [{ view: { ...cam, lens: LENSES[i].id, ...WIDE } }];
      if (k > 0) out.push({ view: { ...cam, lens: LENSES[i + 1].id, ...WIDE }, alpha: k });
      return out;
    },
    overlay(ctx, t) {
      vignette(ctx, W, H, 0.5 * smooth(t / ZO)); // carried on (fading) by the next shot
      if (!hasLens) return;
      const { i, k } = lensAt(t);
      const whole = win(t, 0.55, LENS_T - 0.05, 0.4, 0.3);
      lensLegend(ctx, W, H, legendOf(LENSES[i]), whole, k > 0 ? legendOf(LENSES[i + 1]) : null, k);
      const cur = LENSES[k > 0.5 ? i + 1 : i];
      const s = src.get(cur.source);
      caption(ctx, W, H, {
        kicker: "Lenses",
        title: `${nLens} lenses`,
        sub: "Colour the map by birthplace, disadvantage, degrees, rent…",
        source: `${cur.name}: ${s ? srcLabel(s) : cur.source}`,
      }, whole, clamp01((t - 0.55) / 0.6));
    },
  });

  // 5. Tile improvements on the Queensland coast: key freight routes, ports and airports, then the World Heritage
  // layer with the Great Barrier Reef offshore. -------------------------------------------------------------------
  const infra = data.infrastructure, won = data.wonders;
  const reef = F.reef;
  // where the map draws the reef's medallion (a coastal hex), else its true point, else Townsville
  const reefIt = reef ? (stage.model.wonders || []).find((it) => it.data === reef || it.data?.id === reef.id) : null;
  const reefP = reefIt ? { x: reefIt.x, y: reefIt.y } : reef ? { x: reef.x, y: reef.y } : F.at(F.city("3017", "Townsville"));
  const onMap = (won?.wonders || []).filter((x) => x.on_map !== false).length;
  const IMP_T = T_CITY - T_IMP, ZI = 1.0;
  const STAGES = [
    infra && (infra.roads?.length || infra.rail?.length) && { at: 1.05, on: { roads: true, rail: true }, chip: { icon: "t-road", label: "Key freight routes: road & rail", sub: stripParen(infra.vintage?.roads) } },
    infra && { at: 1.75, on: { hubs: true }, chip: { icon: "d-harbor", label: `${infra.ports?.length || 0} seaports · ${infra.airports?.length || 0} airports`, sub: stripParen(infra.vintage?.airports) } },
    won && { at: 2.45, on: { wonders: true }, chip: { icon: "w-landmark", label: `${onMap} World Heritage properties`, sub: "UNESCO World Heritage List" } },
    reef && { at: 3.15, on: {}, chip: { icon: "w-park", label: reef.name, sub: `${reef.kind === "natural" ? "Natural World" : "World"} Heritage, inscribed ${reef.inscribed}` } },
  ].filter(Boolean);
  const layersAt = (n) => Object.assign({}, ...STAGES.slice(0, n).map((s) => s.on));
  const qA = { x: reefP.x - 60, y: reefP.y - 40, rpx: 34 };
  const qB = { x: reefP.x - 40, y: reefP.y - 30, rpx: 40 };
  const lensV = { x: (lensB.x - lensA.x) / (LENS_T - ZO), y: (lensB.y - lensA.y) / (LENS_T - ZO) }; // the lens drift, km/s
  const impCam = (t) => {
    if (t >= ZI) return camAt(qA, qB, glide((t - ZI) / (IMP_T - ZI + 0.35)));
    // a long hop north: fly (rise and fall) rather than zoom
    const c = camFly(lensB, qA, smooth(t / ZI), 1.5), d = t * (1 - smooth(t / ZI));
    return { ...c, x: c.x + lensV.x * d, y: c.y + lensV.y * d };
  };
  shot({
    id: "improvements", t0: T_IMP, trans: "cut", t1: T_CITY,
    cues: STAGES.map((s) => s.at + 0.1), // each map layer appearing (score.js rings a bell)
    render(t) {
      const cam = impCam(t);
      if (t < ZI) {
        const out = [{ view: { ...cam } }];
        if (hasLens) out.push({ view: { ...cam, lens: LENSES[LENSES.length - 1].id, ...WIDE }, alpha: 1 - smooth((t - 0.15) / (ZI - 0.3)) });
        return out;
      }
      let n = 0;
      while (n < STAGES.length && t >= STAGES[n].at + 0.45) n++;
      const out = [{ view: { ...cam, layers: layersAt(n) } }];
      if (n < STAGES.length && t > STAGES[n].at) out.push({ view: { ...cam, layers: layersAt(n + 1) }, alpha: smooth((t - STAGES[n].at) / 0.45) });
      return out;
    },
    overlay(ctx, t, frame) {
      vignette(ctx, W, H, 0.5 * (1 - smooth(t / (ZI * 0.8))));
      let y = 70;
      for (const s of STAGES) {
        const a = win(t, s.at, IMP_T - 0.1, 0.4, 0.3);
        if (a > 0) chip(ctx, 80 - (1 - smooth((t - s.at) / 0.4)) * 40, y, s.chip, a, { size: 0.9 });
        y += 86;
      }
      if (reef) {
        const st = STAGES[STAGES.length - 1];
        const [sx, sy] = frame.toScreen(reefP.x, reefP.y);
        pulseRing(ctx, sx, sy, frame.cam.scale * stage.R * 1.4 * 2.2, win(t, st.at, IMP_T - 0.1, 0.4, 0.3), t);
      }
    },
  });

  // 6. A city screen: fly down the coast to Sydney and open its City View. ---------------------------------------
  const CITY_T = T_TRADE - T_CITY, FLY = 1.7, CITY_IN = 0.6;
  const cv = syd ? stage.cityView(syd.id) : null;
  const bb = cv ? cv.model.bbox : { x0: sydP.x - 100, x1: sydP.x + 100, y0: sydP.y - 80, y1: sydP.y + 80 };
  const cit = data.citizens?.cities?.[syd?.id];
  const natW = data.citizens?.national?.workforce;
  const groups = data.citizens?.groups?.workforce || [];
  const figs = (fig) => groups.flatMap((g) => Array(fig?.[g.key] || 0).fill(g.key));
  const spec = (cit?.specialists || []).find((s) => s.row === "workforce" && s.ratio > 1) || null;
  const specLabel = spec ? groups.find((g) => g.key === spec.key)?.label : null;
  const badge = data.districts && syd ? badgeOf(data.districts, syd.id) : null;
  const dists = data.districts && syd ? cityDistricts(data.districts, data.military, syd.id).slice(0, 2) : [];
  const lqLine = (d) => {
    if (d.lq == null) return d.subName || "";
    const lead = d.subName ? ` · led by ${d.subName.charAt(0).toLowerCase()}${d.subName.slice(1)}` : "";
    return `${d.lower_bound ? "≥" : ""}${d.lq.toFixed(1)}× the national share of jobs${lead}`;
  };
  const panel = syd && cit ? {
    name: syd.name,
    full: officialName(syd, stage.w.region),
    badge: badge && badge.district ? { label: badge.label, color: badge.color, icon: badge.icon } : null,
    stats: [[peopleShort(syd.population), "people"],
      ...(syd.gdp ? [[`${approxOf(syd, "gdp")}${moneyShort(syd.gdp)}`, `GDP ${fy(syd.gdp_year)}`]] : []),
      ...(syd.median_income ? [[`A$${int(syd.median_income)}`, "median income / yr"]] : [])],
    highlight: spec && specLabel ? `Glowing: ${specLabel.toLowerCase()}` : "",
    rows: [
      { label: syd.name, figs: figs(cit.workforce?.figures), hi: spec?.key, ratio: spec ? `${oneIn(spec.share)} workers` : "" },
      { label: "Australia", figs: figs(natW?.figures), hi: spec?.key, ratio: spec ? `${oneIn(spec.national)} workers` : "" },
    ],
    districts: dists.map((d) => ({ icon: d.icon, name: d.name, line: lqLine(d) })),
    // AU: the City View's own AU figures (each category has its own painter and swatch colour)
    figure: stage.w.region === "au" ? (kind, h) => figureCanvas("workforce", kind, h, 2, { region: "au" }) : null,
    source: [data.citizens.vintage, syd.gdp? "ABS GDP (estimated for cities)" : "", data.districts?.vintage || ""].filter(Boolean).join(" · "),
  } : null;
  // frame: the metro in the left part of the frame (the panel covers the right 45%)
  const mapW = (W - 820 - 56) / stage.dpr; // css px of open map on the left
  const fitRpx = Math.min((mapW * 0.8) / Math.max(1, bb.x1 - bb.x0), (F.css.h * 0.7) / Math.max(1, bb.y1 - bb.y0)) * stage.R;
  const cityCam = (rpx) => {
    const s = rpx / stage.R;
    const cx = (bb.x0 + bb.x1) / 2, cy = (bb.y0 + bb.y1) / 2;
    return { x: cx + (F.css.w / 2 - mapW / 2) / s, y: cy + 10 / s, rpx };
  };
  const sA = cityCam(fitRpx * 0.95), sB = cityCam(fitRpx * 1.07);
  // the flight bows inland (km west at mid-way), so the Great Dividing Range fills the frame rather than the ocean
  const inland = (c, k) => ({ ...c, x: c.x - 260 * Math.sin(Math.PI * k) });
  shot({
    id: "city", t0: T_CITY, trans: "cut", t1: T_TRADE,
    cues: [FLY - CITY_IN, 1.3], // the city screen opening, the panel coming up
    render(t) {
      const cam = t < FLY ? inland(camFly(impCam(IMP_T), sA, smoother(t / FLY), 4), smoother(t / FLY)) : camAt(sA, sB, ((u) => 0.5 * u + 0.5 * u * u)(clamp01((t - FLY) / (CITY_T - FLY))));
      const on = cv ? smooth((t - (FLY - CITY_IN)) / CITY_IN) : 0;
      const cityAnimMs = Math.max(0, t - (FLY - CITY_IN)) * 1000;
      if (on >= 1) return [{ view: { ...cam, city: syd.id, cityAnimMs } }];
      // the Queensland layers carry over the cut and fade during the climb (state names off mid-height)
      const out = [{ view: { ...cam, layers: layersAt(STAGES.length) } }];
      const noNames = smooth(t / 0.35);
      if (noNames < 1) out.push({ view: { ...cam, labels: false, layers: layersAt(STAGES.length) }, alpha: noNames });
      else out[0].view.labels = false;
      const plain = smooth((t - 0.1) / 0.6);
      if (plain > 0) out.push({ view: { ...cam, labels: false }, alpha: plain });
      if (on > 0) out.push({ view: { ...cam, city: syd.id, cityAnimMs }, alpha: on });
      return out;
    },
    overlay(ctx, t) {
      if (panel) cityPanel(ctx, W, H, panel, win(t, 1.3, CITY_T + 0.3, 0.3, 0.4), clamp01((t - 1.3) / 0.7), t - 0.8);
    },
  });

  // 7. Major air passenger routes: start on the #1 pair, pull out towards the whole map (it carries on through the
  // GDP circles). -------------------------------------------------------------------------------------------------
  const trade = data.trade;
  const routes = stage.model.routes || [];
  const zone = new Map((trade?.zones || []).map((z) => [z.id, z]));
  const top = trade?.routes?.[0] || null;
  const topRt = top ? routes.find((r) => r.route === top) : null;
  const TRADE_T = T_ECON - T_TRADE, ECON_T = T_CAP - T_ECON;
  const za = top && zone.get(top.a), zb = top && zone.get(top.b);
  const topMid = topRt ? { x: (topRt.pts[0] + topRt.pts[topRt.pts.length - 2]) / 2, y: (topRt.pts[1] + topRt.pts[topRt.pts.length - 1]) / 2 } : sydP;
  const trA = { x: topMid.x - 40, y: topMid.y + 25, rpx: 26 };
  const endB = { x: land.cx + 10, y: land.cy + 5, rpx: homeRpx * 0.98 };
  const pull = (t) => {
    const k = easeOutQ(t / (T_CAP - T_TRADE)), z = camZoom(trA, endB, k), l = camAt(trA, endB, k);
    return { x: (z.x + l.x) / 2, y: (z.y + l.y) / 2, rpx: z.rpx }; // half anchored on the route, half straight to the centre
  };
  const pax = trade?.unit === "passengers";
  const vol = (v) => (pax ? `${people(v)} passenger trips a year` : `${int(v)} ${trade?.unit || ""} a year`);
  shot({
    id: "trade", t0: T_TRADE, trans: "punch", t1: T_ECON,
    render(t) {
      const cam = pull(t);
      if (!trade) return [{ view: { ...cam, resources: false } }];
      return [
        { view: { ...cam, resources: false } },
        { view: { ...cam, resources: false, layers: { trade: true, hubs: true } }, alpha: smooth((t - 0.1) / 0.4) },
        { view: { ...cam, ...WIDE, layers: { trade: true } }, alpha: smooth((t - 0.9) / 0.6) },
      ];
    },
    overlay(ctx, t, frame) {
      if (!trade || !top) return;
      caravans(ctx, routes, frame.toScreen, t, smooth((t - 0.4) / 0.5), 1.3);
      routeGlow(ctx, topRt, frame.toScreen, t, win(t, 0.25, TRADE_T, 0.4, 0.4), 7);
      caption(ctx, W, H, {
        kicker: pax ? "Air routes" : "Trade routes",
        title: `${trade.routes.length} ${(trade.title || "major routes").replace(/^Major/, "major")}`,
        sub: `#1: ${za?.short || top.a} ↔ ${zb?.short || top.b} (${int(top.dist_km)} km), ${vol(top.volume)}`,
        source: trade.vintage || "",
      }, win(t, 0.45, TRADE_T - 0.05, 0.45, 0.3), clamp01((t - 0.45) / 0.6));
    },
  });

  // 8. Economy: as the pull-out settles, a gold GDP circle rises on every city (the Economy advisor's view). --------
  const nat = data.nation?.nation;
  const gdpCities = (data.cities || []).filter((c) => c.gdp > 0);
  const anyEst = gdpCities.some((c) => approxOf(c, "gdp"));
  const circleItems = gdpCities.map((c) => ({ x: c.x, y: c.y, value: c.gdp, label: c.name }));
  shot({
    id: "economy", t0: T_ECON, trans: "cut", t1: T_CAP,
    render(t) {
      const cam = pull(TRADE_T + t);
      return [
        { view: { ...cam, ...WIDE } },
        { view: { ...cam, ...WIDE, layers: { trade: !!trade } }, alpha: 1 - smooth(t / 0.7) },
      ];
    },
    overlay(ctx, t, frame) {
      if (trade) caravans(ctx, routes, frame.toScreen, t + TRADE_T, 1 - smooth(t / 0.6), 1.3);
      darken(ctx, W, H, 0.25 * smooth(t / 0.5));
      gdpCircles(ctx, circleItems, frame.toScreen, win(t, 0.15, ECON_T + 0.2, 0.3, 0.3), clamp01((t - 0.15) / 1.3), { maxR: 95, labels: 3 });
      if (!nat?.gdp) return;
      caption(ctx, W, H, {
        kicker: "Economy",
        title: `${money(nat.gdp)} GDP`,
        sub: `Gold circles: the GDP of ${gdpCities.length} cities${anyEst ? " (≈ estimated)" : ""}`,
        source: data.nation?.gdp_vintage || `ABS ${fy(nat.gdp_year)}`,
      }, win(t, 0.4, ECON_T - 0.05, 0.45, 0.3), clamp01((t - 0.4) / 0.6));
    },
  });

  // 9. The capital: a quick cut to Canberra, close enough to see its government precinct tile. -------------------
  const cbr = F.city("8ACTE", "Canberra") || (data.cities || []).find((c) => c.capital) || null;
  const cbrP = F.at(cbr);
  const CAP_T = T_END - T_CAP;
  // the city tile (its banner cell) up and right of centre, clear of the caption in the lower left
  const g = stage.w.grid;
  const tile = cbr && Number.isInteger(cbr.cell) ? { x: g.cx(cbr.cell), y: g.cy(cbr.cell) } : cbrP;
  const capA = { x: tile.x - 60, y: tile.y + 22, rpx: 95 };
  const capB = { x: tile.x - 48, y: tile.y + 16, rpx: 108 };
  const capCam = (t) => camAt(capA, capB, glide(t / (CAP_T + 0.4)));
  shot({
    id: "capital", t0: T_CAP, trans: "punch", t1: T_END,
    render: (t) => [{ view: { ...capCam(t), resources: false } }],
    overlay(ctx, t) {
      if (!cbr) return;
      caption(ctx, W, H, {
        kicker: "The capital",
        title: cbr.name,
        sub: `${people(cbr.population)} people · the national capital`,
        source: data.nation?.vintage || "",
      }, win(t, 0.4, CAP_T + 0.1, 0.45, 0.3), clamp01((t - 0.4) / 0.6));
    },
  });

  // 10. End card: out of Canberra to the whole map as the card comes up. -------------------------------------------
  const END_T = T_OUT - T_END;
  shot({
    id: "end", t0: T_END, trans: "cut", t1: T_OUT,
    render(t) {
      const cam = camZoom(capCam(CAP_T), endB, easeOutQ(t / END_T));
      return [
        { view: { ...cam, resources: false } },
        { view: { ...cam, ...WIDE }, alpha: smooth((t - 0.3) / 0.8) },
      ];
    },
    overlay(ctx, t) {
      darken(ctx, W, H, 0.55 * smooth(t / 0.5));
      vignette(ctx, W, H, 0.9 * smooth(t / 0.5));
      endCard(ctx, W, H, cfg, { facts: `${(data.sources || []).length} public data sources · every number traceable`, fallback: cfg.cta },
        smooth((t - 0.1) / 0.5), clamp01((t - 0.15) / 0.6));
    },
  });

  const duration = T_OUT;
  return { shots, duration, fps: FPS, frames: Math.round(duration * FPS), fade: FADE, cfg, facts: F, panel };
}

/** Shots visible at absolute time T, each with its transition progress `alpha` (0..1 over the incoming shot's fade).
 * A shot stays on screen until the next one is fully in (whatever its own t1 says), and everything under a fully
 * opaque shot is dropped. Transitions (`trans` on the incoming shot): undefined = crossfade (FADE s); "dip" = through
 * dark (DIP s); "punch" = zoom-through cut (PUNCH s; main.js draws it); "cut" = none (the camera carries on). */
const DIP = 0.6, PUNCH = 0.4;
export const fadeOf = (sb, s) => s.fade ?? ({ dip: DIP, punch: PUNCH, cut: 0 }[s.trans] ?? sb.fade);
export function activeShots(sb, T) {
  const out = [];
  sb.shots.forEach((s, i) => {
    const next = sb.shots[i + 1];
    const end = next ? Math.max(s.t1, next.t0 + fadeOf(sb, next)) : s.t1;
    if (T < s.t0 || T >= end) return;
    const f = fadeOf(sb, s);
    const alpha = i === 0 || f <= 0 ? 1 : clamp01((T - s.t0) / f);
    out.push({ shot: s, alpha: s.trans ? alpha : smooth(alpha), sec: T - s.t0 });
  });
  let k = out.length - 1;
  while (k > 0 && out[k].alpha < 1) k--;
  return out.slice(k);
}
