// Hover tooltips for the map-art layers (HTML strings; every data value is escaped). Each says where the number comes
// from and the caveat that matters for it (FAF values are model estimates; bases have no published headcount; the
// trade arc is a drawing aid; curated landmarks are an editorial pick).
//
// AU M4 (DATA_CONTRACTS.md "AU M4"): ports, airports, freight routes and defence bases have their own AU tips below
// (metric tonnes, financial years "2024–25", passengers and the AU hub classes from the file, volumes not dollars,
// bases by service only). They are chosen by the world's region (m.w.region), never by guessing from the row.
import { esc, compact, int, pct } from "../../format.js";
import { FORT_KINDS, fortKind, WONDER_KINDS, AU_BASE_KINDS } from "../../render/art/sites.js";
import { MODE_STYLE, modeStyle } from "../../render/art/improvements.js";

const muted = (s) => `<span class="muted">${s}</span>`;
const num = (n, d = 1) => (n == null || !Number.isFinite(n) ? "–" : compact(n));
const sign = (x) => (x > 0 ? "+" : x < 0 ? "−" : "±");

function usd(n) {
  if (n == null || !Number.isFinite(n)) return "–";
  const a = Math.abs(n);
  if (a >= 1e12) return `$${(n / 1e12).toFixed(2)} trillion`;
  if (a >= 1e9) return `$${(n / 1e9).toFixed(a >= 1e10 ? 1 : 2)} billion`;
  if (a >= 1e6) return `$${(n / 1e6).toFixed(1)} million`;
  return `$${int(n)}`;
}

const HUB_NAME = { L: "Large hub", M: "Medium hub", S: "Small hub", N: "Nonhub primary airport" };
const PORT_TYPE = { coastal: "Coastal port", great_lakes: "Great Lakes port", inland: "Inland river port" };

// AU M3 (DATA_CONTRACTS.md "AU M3" wonders.json): a UNESCO World Heritage property. Name, kind, year of inscription,
// criteria, our own short description and the respect note; never a visit count (there is none in AU).
const HERITAGE_KIND = { natural: "Natural", cultural: "Cultural", mixed: "Mixed (natural and cultural)" };
function heritageTip(x) {
  const states = (Array.isArray(x.states) && x.states.length ? x.states : [x.state]).filter(Boolean).join(", ");
  const crit = Array.isArray(x.criteria) && x.criteria.length ? ` · criteria ${x.criteria.map((c) => `(${esc(c)})`).join("")}` : "";
  const area = x.metrics?.area_km2;
  const lines = [
    `<b>${esc(x.name)}</b>${states ? ` ${muted(esc(states))}` : ""}`,
    `${esc(HERITAGE_KIND[x.kind] || "World Heritage")} World Heritage property`,
    `Inscribed ${esc(x.inscribed ?? "–")}${crit}${area != null && Number.isFinite(area) ? ` · ${int(area)} km²` : ""}`,
  ];
  if (x.description) lines.push(esc(x.description));
  if (x.respect_note) lines.push(muted(`<span class="tt-note">${esc(x.respect_note)}</span>`));
  lines.push(muted("UNESCO World Heritage List"));
  return lines.join("<br>");
}

// --- AU M4 -----------------------------------------------------------------------------------------------------------

const isAU = (m) => m?.w?.region === "au";
const APPROX = (x) => Array.isArray(x?.estimates) && x.estimates.includes("point");
const approxLine = (x) => (APPROX(x) ? muted("≈ Approximate position: the centre of the locality it is in or near, not the site itself") : null);

/** "2024-25" (machine text) → "2024–25" (en dash); else the year the financial year ends, as "2024–25". */
function fy(period, year) {
  const m = /^(\d{4})\s*[-–]\s*(\d{2})$/.exec(String(period ?? ""));
  if (m) return `${m[1]}–${m[2]}`;
  if (Number.isFinite(year)) return `${year - 1}–${String(year % 100).padStart(2, "0")}`;
  return period != null ? String(period) : "";
}
/** The financial year before `period` ("2024–25" → "2023–24"). */
function fyPrev(period, year) {
  const m = /^(\d{4})/.exec(String(period ?? ""));
  const end = m ? +m[1] + 1 : year;
  return Number.isFinite(end) ? fy(null, end - 1) : "the year before";
}
/** Tonnes, compact ("500M t", "3.2K t"). */
const tonnes = (n) => `${num(n)} t`;
/** The year line: "2024–25 (financial year to June 2025)". */
const fyText = (x) => {
  const p = fy(x.period, x.year);
  return Number.isFinite(x.year) ? `${esc(p)} ${muted(`(financial year to June ${esc(x.year)})`)}` : esc(p);
};

function auPort(p, m) {
  const infra = m.data.infrastructure || {};
  const lines = [
    // "Port Botany", "Mackay Port": the name already says port, so only the state follows it
    `<b>${esc(p.name)}</b> ${muted(/\bport\b/i.test(p.name || "") ? esc(p.state || "") : `Port, ${esc(p.state || "")}`)}`,
  ];
  const tp = p.throughput ?? p.tons;
  const rank = p.rank != null ? `#${esc(p.rank)} by cargo throughput · ` : "";
  const t = infra.thresholds?.ports?.text || infra.rules?.ports;
  if (tp == null) {
    // the file's own rule text may already say so
    if (!/not openly published/i.test(t || "")) lines.push(muted("Cargo tonnage by port is not openly published, so ports are not sized or ranked by it."));
  } else {
    lines.push(!p.unit || p.unit === "t"
      ? `${rank}<b>${tonnes(tp)}</b> ${muted("(metric tonnes)")}`
      : `${rank}<b>${num(tp)} ${esc(p.unit)}</b>`);
    if (p.year != null || p.period != null) lines.push(fyText(p));
  }
  // optional figures: only those the source publishes for this port (null = not published, never shown as 0)
  const pairs = (list) => list.filter(([, v]) => v != null).map(([k, v]) => `${k} ${tonnes(v)}`).join(" · ");
  const trade = pairs([["Imports", p.imports], ["Exports", p.exports]]);
  if (trade) lines.push(trade);
  const scope = pairs([["Overseas", p.foreign], ["Coastal", p.domestic]]);
  if (scope) lines.push(scope);
  if (p.teu != null) lines.push(`Containers <b>${num(p.teu)}</b> TEU ${muted("(twenty-foot equivalent units)")}`);
  const ap = approxLine(p);
  if (ap) lines.push(ap);
  if (t) lines.push(muted(esc(t)));
  return lines.join("<br>");
}

function auAirport(a, m) {
  const infra = m.data.infrastructure || {};
  const hub = infra.hubs?.[a.hub];
  // AU ids are IATA codes, or "x-<slug>" for an airport without one (not shown)
  const code = /^[A-Z0-9]{3}$/.test(String(a.id)) ? `${esc(a.id)} · ` : "";
  const lines = [`<b>${code}${esc(a.name)}</b> ${muted(esc([a.city, a.state].filter(Boolean).join(", ")))}`];
  if (hub) lines.push(esc(hub));
  else if (a.hub == null) {
    const min = infra.thresholds?.airports?.min;
    lines.push(muted(`No passenger size class${Number.isFinite(min) ? ` (under ${int(min)} passenger movements)` : ""}`));
  }
  // AU `passengers` are passenger movements (a domestic trip counts at both ends: infrastructure.json units.passengers)
  const paxWord = /movement/i.test(infra.units?.passengers || "") ? "passenger movements" : "passengers";
  if (a.passengers != null) {
    let ch = "";
    if (a.passengers_prev > 0) {
      const r = a.passengers / a.passengers_prev - 1;
      ch = ` (${sign(r)}${Math.abs(r * 100).toFixed(1)}% on ${esc(fyPrev(a.period, a.year))})`;
    }
    lines.push(`<b>${num(a.passengers)}</b> ${paxWord} in ${esc(fy(a.period, a.year))}${ch}`);
  }
  if (a.passengers_intl != null) lines.push(`${num(a.passengers_intl)} international`);
  if (a.movements != null) lines.push(`${num(a.movements)} aircraft movements`);
  if (a.freight_t != null) lines.push(`International air freight ${tonnes(a.freight_t)}`);
  const ap = approxLine(a);
  if (ap) lines.push(ap);
  const rule = [infra.thresholds?.airports?.text, infra.thresholds?.airports_freight?.text].filter(Boolean).join(" ").replace(/ … …/g, "");
  lines.push(muted(esc(rule || "Revenue passengers, domestic and international, arriving and departing.")));
  return lines.join("<br>");
}

// A defence base: the service, the name and the state, ≈ when gazetteer-placed. Nothing more (user decision, M4).
function auBase(f) {
  const kind = AU_BASE_KINDS[fortKind(f.component)] || AU_BASE_KINDS.joint;
  const lines = [`<b>${esc(f.name)}</b> ${muted(esc(f.state || ""))}`, esc(kind.name)];
  // military.json `locality`: the locality whose centre the base is placed at (else the generic ≈ line)
  const ap = APPROX(f) && f.locality ? muted(`≈ Placed at the centre of ${esc(f.locality)}, not the base itself`) : approxLine(f);
  if (ap) lines.push(ap);
  return lines.join("<br>");
}

// A cluster of 3+ bases in one hex: the bases grouped by branch (Army, Navy, Air Force, Joint), each with the locality
// its ≈ point is at. Service, name and locality only, as for a single base.
const BRANCH_ORDER = ["army", "navy", "air", "joint"];
const BRANCH_PLURAL = { army: "Army bases", navy: "Navy bases", air: "Air Force bases", joint: "Joint bases" };
function auCluster(c) {
  const members = (c.members || []).map((i) => i.data);
  const states = [...new Set(members.map((f) => f.state).filter(Boolean))].join(", ");
  const lines = [`<b>${members.length} Defence bases</b> ${muted(esc(states))}`];
  for (const k of BRANCH_ORDER) {
    const list = members.filter((f) => (Object.hasOwn(AU_BASE_KINDS, fortKind(f.component)) ? fortKind(f.component) : "joint") === k);
    if (!list.length) continue;
    lines.push(`<b>${esc(BRANCH_PLURAL[k])}</b>`);
    for (const f of list) lines.push(`${esc(f.name)}${f.locality ? ` ${muted(`· ${esc(f.locality)}`)}` : ""}`);
  }
  if (members.some((f) => APPROX(f))) lines.push(muted("≈ Each is placed at the centre of its locality, not the base itself"));
  lines.push(muted("Zoom in or click to see each base"));
  return lines.join("<br>");
}

function auRoute(rt, m) {
  const r = rt.route;
  const t = m.data.trade || {};
  const a = rt.a?.short || rt.a?.name || r.a, b = rt.b?.short || rt.b?.name || r.b;
  const modeName = (id) => t.modes?.find((x) => x.id === id)?.name || modeStyle(id).label || id;
  const modes = Object.entries(r.modes || {}).filter(([, v]) => v >= 0.05).sort((p, q) => q[1] - p[1])
    .map(([k, v]) => `${esc(modeName(k))} ${Math.round(v * 100)}%`).join(" · ");
  const unit = t.unit ? ` ${esc(t.unit)}` : "";
  // AU trade.json may hold air passenger routes (unit "passengers") rather than freight flows
  const pax = t.unit === "passengers" || (Array.isArray(t.routes) && t.routes.length > 0 && t.routes.every((x) => x.top_mode === "air"));
  const lines = [
    `<b>${esc(a)} ${t.directed ? "→" : "⇄"} ${esc(b)}</b> ${muted(`${pax ? "air passenger" : "freight"} route #${esc(r.rank)}`)}`,
    pax && (!t.unit || t.unit === "passengers")
      ? `<b>${num(r.volume)}</b> ${esc(t.units?.volume || "passengers a year")}${t.period || t.year ? ` · ${esc(fy(t.period, t.year))}` : ""}`
      : `<b>${int(r.volume)}${unit}</b>${t.units?.volume ? ` ${muted(`(${esc(t.units.volume)})`)}` : ""}${t.period || t.year ? ` · ${esc(fy(t.period, t.year))}` : ""}`,
  ];
  if (modes && !pax) lines.push(modes);
  if (r.commodity) lines.push(`Commodity: ${esc(r.commodity)}`);
  if (!pax) lines.push(muted(t.directed ? "One direction, origin to destination." : "Both directions summed."));
  if (pax && t.rule) lines.push(muted(esc(t.rule)));
  if (t.path_note) lines.push(muted(esc(t.path_note)));
  return lines.join("<br>");
}

export const tips = {
  port(p, m) {
    if (isAU(m)) return auPort(p, m);
    const yr = p.year ?? "";
    const lines = [
      `<b>${esc(p.name)}</b> ${muted(`${esc(PORT_TYPE[p.type] || "Port")}, ${esc(p.state || "")}`)}`,
      `#${esc(p.rank)} by tonnage · <b>${num(p.tons)}</b> short tons (${esc(yr)})`,
    ];
    if (p.foreign != null || p.domestic != null) lines.push(`Foreign ${num(p.foreign)} · domestic ${num(p.domestic)}`);
    if (p.imports != null || p.exports != null) lines.push(`Imports ${num(p.imports)} · exports ${num(p.exports)}`);
    lines.push(muted("USACE principal ports; placed at the port area's centre (long river ports are approximate)."));
    return lines.join("<br>");
  },
  airport(a, m) {
    if (isAU(m)) return auAirport(a, m);
    const lines = [`<b>${esc(a.id)} · ${esc(a.name)}</b> ${muted(esc([a.city, a.state].filter(Boolean).join(", ")))}`];
    lines.push(a.hub ? esc(HUB_NAME[a.hub] || a.hub) : "All-cargo airport (not a primary passenger airport)");
    if (a.enplanements != null) {
      let ch = "";
      if (a.enplanements_prev > 0) {
        const r = a.enplanements / a.enplanements_prev - 1;
        ch = ` (${sign(r)}${Math.abs(r * 100).toFixed(1)}% on ${a.year - 1})`;
      }
      lines.push(`<b>${num(a.enplanements)}</b> boardings in ${esc(a.year)}${ch}`);
    }
    if (a.cargo_lbs != null) lines.push(`All-cargo landed weight ${num(a.cargo_lbs)} lb`);
    lines.push(muted("FAA CY enplanements and all-cargo data."));
    return lines.join("<br>");
  },
  cluster(c) {
    return auCluster(c);
  },
  fort(f, m) {
    if (isAU(m)) return auBase(f);
    const comp = m.data.military?.components?.find((c) => c.id === f.component);
    const name = comp?.name || FORT_KINDS[fortKind(f.component)]?.name || "Defense site";
    const tier = { major: "Major installation", base: "Base", site: "Site" }[f.tier] || "";
    const status = { act: "", semi: " · semi-active", care: " · caretaker status" }[f.status] ?? "";
    const lines = [
      `<b>${esc(f.name)}</b> ${muted(esc(f.state || ""))}`,
      `${esc(name)}${f.joint ? " · joint base" : ""} · ${esc(tier)}${esc(status)}`,
    ];
    if (f.area_km2 != null) lines.push(`Boundary ${int(f.area_km2)} km²`);
    lines.push(muted("DoD MIRTA. Sized by boundary area: no per-base headcount is published."));
    return lines.join("<br>");
  },
  range(r, m) {
    const comp = m.data.military?.components?.find((c) => c.id === r.component);
    return [
      `<b>${esc(r.name)}</b> ${muted(esc(r.state || ""))}`,
      `Restricted ground · ${esc(comp?.name || "")} · ${int(r.area_km2)} km²`,
      muted("One of the 30 largest DoD boundaries (MIRTA), drawn on the hexes it covers."),
    ].join("<br>");
  },
  wonder(x, m) {
    if (x.rule === "world_heritage" || x.inscribed != null) return heritageTip(x, m);
    const k = WONDER_KINDS[x.kind]?.name || "Wonder";
    const rule = m.data.wonders?.rules?.find((r) => r.id === x.rule);
    const mt = x.metrics || {};
    const lines = [`<b>${esc(x.name)}</b> ${muted(esc([x.state].filter(Boolean).join("")))}`];
    if (x.kind === "university") {
      lines.push(`${esc(k)} · #${esc(x.rank)} by research spending`);
      if (mt.rd_usd != null) lines.push(`R&amp;D ${usd(mt.rd_usd)} (FY${esc(mt.year)})${mt.federal_usd != null ? `, ${pct(mt.federal_usd / mt.rd_usd, 0)} federal` : ""}`);
      if (mt.enrollment != null) lines.push(`${int(mt.enrollment)} students (12-month headcount, ${esc(mt.enrollment_year)})`);
    } else if (x.curated) {
      lines.push(`${esc(k)} · hand-picked (curated, not ranked by data)`);
      if (mt.visits != null) lines.push(`${num(mt.visits)} recreation visits (${esc(mt.year)})`);
      if (mt.designated) lines.push(`National Historic Landmark since ${esc(mt.designated)}`);
    } else {
      lines.push(`${esc(k)} · #${esc(x.rank)} by visits${mt.unit_type ? ` among ${esc(mt.unit_type === "National Park" ? "National Parks" : "other park units")}` : ""}`);
      if (mt.visits != null) lines.push(`<b>${num(mt.visits)}</b> recreation visits (${esc(mt.year)})${mt.visits_of ? ` ${muted(`(${esc(mt.visits_of)})`)}` : ""}`);
      if (mt.area_km2 != null) lines.push(`${int(mt.area_km2)} km²`);
    }
    if (rule?.text) lines.push(muted(esc(rule.text)));
    return lines.join("<br>");
  },
  route(rt, m) {
    if (isAU(m)) return auRoute(rt, m);
    const r = rt.route;
    const t = m.data.trade || {};
    const a = rt.a?.short || rt.a?.name || r.a, b = rt.b?.short || rt.b?.name || r.b;
    const modes = Object.entries(r.modes || {}).filter(([, v]) => v >= 0.05).sort((p, q) => q[1] - p[1])
      .map(([k, v]) => `${esc(MODE_STYLE[k]?.label || k)} ${Math.round(v * 100)}%`).join(" · ");
    const com = t.commodities?.[r.top_commodity];
    const lines = [
      `<b>${esc(a)} ⇄ ${esc(b)}</b> ${muted(`trade route #${esc(r.rank)}`)}`,
      `<b>${usd(r.value_musd * 1e6)}</b> of freight a year, ${num(r.tons_k * 1e3)} short tons (FAF ${esc(t.year ?? "")} estimate)`,
    ];
    if (modes) lines.push(modes);
    if (com) lines.push(`Top commodity: ${esc(com)}`);
    lines.push(muted("Both directions summed. Drawn as an arc between each zone's largest city: FAF records where freight starts and ends, not its route."));
    return lines.join("<br>");
  },
};
