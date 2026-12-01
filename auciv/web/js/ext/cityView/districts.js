// City View "Districts": the city's real industry specialisation (districts.json) as strategy-game districts. US:
// BLS QCEW jobs, plus the Encampment tier from military.json (installations + armed-forces residents). AU (DATA_CONTRACTS.md
// "AU M3"): Census 2021 jobs by place of work, by ANZSIC subdivision (the file's `naics` keys hold ANZSIC codes).
//
//   cityDistricts(ddata, mil, id) → [district]   the metro's districts, strongest first, each with what the dock and
//                                                the map plaques need ({id, name, short, color, icon, lq, emp, …})
//   badgeOf(ddata, id) → {label, text, color, icon, district} | null | undefined   the city-type badge
//   districtsHtml(m, ddata, mil) → HTML          the section body
//   badgeHtml(m, ddata) → HTML                   the header badge
import { esc, int, pct } from "../../format.js";
import { compact, money } from "./fmt.js";
import { icon } from "../../ui/icon.js";
import { hasIcon } from "../../icons.js";
import { L, fyDash, gdpYearLabel } from "../../app/locale.js";

// Icons the district catalog names (d-*) are not drawn yet; until they are, a near icon from the set stands in,
// and canvas plaques without any icon get the letter in `mark`. AU ids (knowledge … utilities) borrow the shared
// district glyphs by meaning.
const FALLBACK = {
  campus: ["y-science", "🎓"], commercial_hub: ["i-finance", "💰"], industrial_zone: ["i-manufacturing", "🏭"],
  harbor: ["i-transportation", "⚓"], theater_square: ["i-arts", "🎭"], entertainment_complex: ["i-accommodation", "🎡"],
  aerodrome: ["i-transportation", "✈️"], government_plaza: ["i-public_admin", "🏛"], encampment: [null, "⛺"],
  aqueduct: ["i-utilities", "💧"],
  // AU M3 district ids (DATA_CONTRACTS "AU M3" catalog; icons are "d-" + id, these stand in if one is missing)
  knowledge: ["y-science", "🎓"], business: ["i-finance", "💰"], industrial: ["i-manufacturing", "🏭"], mine: ["i-mining", "⛏️"],
  farm: ["y-food", "🌾"], port: ["i-transportation", "⚓"], arts: ["i-arts", "🎭"], leisure: ["i-accommodation", "🎡"],
  airport: ["i-transportation", "✈️"], government: ["i-public_admin", "🏛"], utilities: ["i-utilities", "💧"],
};
// Map-plaque labels. AU: the catalog `name` is the map label ("Arts precinct ×2.0"), so these only stand in when
// a file lacks it.
const SHORT = {
  campus: "Campus", commercial_hub: "Commerce", industrial_zone: "Industry", harbor: "Harbor", theater_square: "Theater",
  entertainment_complex: "Leisure", aerodrome: "Aerodrome", government_plaza: "Gov. plaza", encampment: "Encampment",
  aqueduct: "Aqueduct",
  // AU M3: the catalog `name` is the map label; these are only the fallback when a catalog row lacks one.
  knowledge: "Knowledge precinct", business: "Business district", industrial: "Industrial estate", mine: "Mine works",
  farm: "Farmlands", port: "Port", arts: "Arts precinct", leisure: "Leisure precinct", airport: "Airport",
  government: "Government precinct", utilities: "Utilities works",
};
const au = () => L().region === "au";
// The code system of the file's `naics` keys: "ANZSIC" in AU (districts.json `code_system` "ANZSIC 2006").
const codeName = (ddata) => (ddata?.code_system ? String(ddata.code_system).replace(/\s+\d{4}$/, "") : au() ? "ANZSIC" : "NAICS");
// Pay: AU files say which statistic (`pay.stat`, median) the pay fields hold; US files have the average.
const payOf = (o) => (o == null ? null : o.median_pay ?? o.avg_pay ?? null);
// AU pay and 1-year change (ABS Jobs in Australia) are job-weighted averages of medians counted where workers live,
// so they are estimates: ≈ (DATA_CONTRACTS.md "AU M3" `pay`, `change`). US figures are QCEW averages, no mark.
const payAp = (ddata) => (au() && ddata?.pay && ddata.pay.estimate !== false ? "≈" : "");
/**
 * The pay measure behind one figure. City, district and national pay may be different measures (e.g. all-jobs
 * medians for the city), so each figure takes its own descriptor from the data: a record's `pay` object or
 * `pay_text`, else a level entry `pay[level]` (level: "city" | "district" | "national"), else districts.json `pay`.
 * Returns {text, estimate} or null. Never worded here: the text is the data's (`text`, else built from its fields).
 */
function payDesc(ddata, rec, level) {
  const base = ddata?.pay || null;
  let d = base && base[level] && typeof base[level] === "object" ? { ...base, ...base[level] } : base;
  if (rec?.pay && typeof rec.pay === "object") d = { ...(d || {}), ...rec.pay };
  else if (typeof rec?.pay_text === "string" && rec.pay_text) d = { ...(d || {}), text: rec.pay_text };
  if (!d) return null;
  // A national figure is ≈ only when its own level descriptor (pay.national) says so.
  const estimate = level === "national" ? !!(base?.[level]?.estimate ?? rec?.pay?.estimate) : d.estimate !== false;
  return { text: payBasisText(d), estimate: au() && estimate };
}
const payFig = (v, desc) => `${desc?.estimate ? "≈" : ""}${money(v)}`;
// Two levels' pay figures may stand side by side only when districts.json `pay.comparable` lists both (one measure).
// US files have no `pay`: their averages always compare.
const comparable = (ddata, a, b) => !au() || (Array.isArray(ddata?.pay?.comparable) && ddata.pay.comparable.includes(a) && ddata.pay.comparable.includes(b));
// A text that already starts with ≈ is not marked again.
const bare = (t) => String(t || "").replace(/^≈\s*/, "");
const chgAp = (ddata) => (au() && ddata?.change && ddata.change.estimate !== false ? "≈" : "");
const fyText = (y) => (y == null ? "" : typeof y === "number" ? gdpYearLabel(y) : fyDash(String(y)));
/** "median income per job, where workers live, 2023–24": districts.json `pay` (its own `text` when it has one). */
export function payBasisText(pay) {
  if (!pay) return "";
  if (pay.text) return fyDash(pay.text);
  const where = /residence|live/i.test(pay.basis || "") ? "where workers live" : /work/i.test(pay.basis || "") ? "where the jobs are" : pay.basis || "";
  return [[pay.stat, pay.what].filter(Boolean).join(" "), where, fyText(pay.year)].filter(Boolean).join(", ");
}
const payLabel = (ddata) => (ddata?.pay?.stat === "median" || (au() && ddata?.pay?.stat !== "mean") ? "Median pay" : "Avg pay");
const TIER = { garrison: "Garrison", fortress: "Fortress" };

const catCache = new WeakMap();
function catalog(ddata) {
  let m = catCache.get(ddata);
  if (!m) catCache.set(ddata, (m = new Map((ddata?.catalog || []).map((c) => [c.id, c]))));
  return m;
}

export function iconFor(id, cat) {
  if (cat?.icon && hasIcon(cat.icon)) return cat.icon;
  const f = FALLBACK[id]?.[0];
  return f && hasIcon(f) ? f : null;
}

const instCache = new WeakMap();
function installationsById(mil) {
  let m = instCache.get(mil);
  if (!m) instCache.set(mil, (m = new Map((mil?.installations || []).map((i) => [i.id, i]))));
  return m;
}

/**
 * The metro's districts: districts.json entries (strongest first), with military.json's Encampment merged in (its
 * tier label; added at the end when only military.json has one).
 */
export function cityDistricts(ddata, mil, id) {
  const cat = catalog(ddata);
  const row = ddata?.cities?.[id] || null;
  const mc = mil?.cities?.[id] || null;
  const out = [];
  // AU (districts.json `code_system`, DATA_CONTRACTS "AU M3"): the map label is the catalog name with the district's
  // own LQ ("Arts precinct ×2.0"), and the plaque stands on the district's `cell` when it has one (model.js).
  const au = !!ddata?.code_system;
  for (const d of row?.districts || []) {
    const c = cat.get(d.id) || {};
    const spec = !au && d.via === "specialty" && d.sub;
    out.push({
      ...d, name: c.name || d.id, color: c.color || "#5a6a7a", icon: iconFor(d.id, c), emoji: FALLBACK[d.id]?.[1] || "◆",
      cat: c, subName: d.sub ? c.sub?.[d.sub] || ddata.industries?.[d.sub]?.title || d.sub : null,
      // The map plaque: a speciality-qualified district is labelled by that speciality (its own LQ is the reason).
      short: au ? c.name || SHORT[d.id] || d.id : spec ? c.sub?.[d.sub] || SHORT[d.id] : SHORT[d.id] || c.name || d.id,
      mapLq: spec ? d.sub_lq : d.lq,
      military: d.id === "encampment" ? mc : null,
    });
  }
  if (mc && !out.some((d) => d.id === "encampment")) {
    const c = cat.get("encampment") || {};
    out.push({
      id: "encampment", name: c.name || "Encampment", color: c.color || "#8a4a3a", icon: iconFor("encampment", c), emoji: "⛺",
      cat: c, lq: null, emp: null, short: TIER[mc.tier] || "Encampment", mapLq: null, military: mc, militaryOnly: true,
    });
  }
  for (const d of out) {
    if (d.military) d.tierLabel = TIER[d.military.tier] || d.military.tier;
  }
  return out;
}

/** The city-type badge; undefined while districts.json is loading, null when there is none. */
export function badgeOf(ddata, id) {
  if (!ddata) return ddata; // undefined (loading) or null (missing)
  const row = ddata.cities?.[id];
  if (!row) return null;
  if (!row.badge) return { label: "Diversified", text: "No district passes the rule: no industry group stands out.", color: "#6a7484", icon: null, district: null };
  const c = catalog(ddata).get(row.badge.district) || {};
  return { ...row.badge, color: c.color || "#6a7484", icon: iconFor(row.badge.district, c), emoji: FALLBACK[row.badge.district]?.[1] };
}

export function badgeHtml(m, ddata) {
  const b = badgeOf(ddata, m.city.id);
  if (!b) return "";
  const basis = au() ? esc(ddata.vintage || `Census ${ddata.year || ""}, place of work`) : `BLS QCEW ${esc(String(ddata.year || ""))}`;
  return `<span class="cv-type${b.district ? "" : " plain"}" style="--tc:${esc(b.color)}" title="City type: ${esc(b.text || b.label)} (${basis})">
    <span class="cv-type-ic">${icon(b.icon, b.emoji || "◆", { size: 13 })}</span>${esc(b.label)}</span>`;
}

const ge = (lb) => (lb ? "≥" : "");
const signed = (x) => (x == null ? "–" : `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(1)}%`);

function lqTag(lq, lb, tip) {
  if (lq == null) return "";
  const cls = lq >= 1.25 ? "hi" : lq <= 0.75 ? "lo" : "mid";
  return `<span class="cv-lq ${cls}" title="${esc(tip || `Location quotient: ${lq.toFixed(2)}× the national share of jobs`)}">×${ge(lb)}${lq.toFixed(1)}</span>`;
}

function districtCard(d, row, ddata, mil) {
  const nat = ddata?.national || {};
  const c = d.cat || {};
  const lb = !!d.lower_bound;
  const supTip = lb ? ` BLS withheld part of this in ${d.suppressed} member count${d.suppressed === 1 ? "y" : "ies"}, so it is a lower bound.` : "";
  const facts = [];
  if (d.emp != null) {
    facts.push(`<div><span>Jobs</span><b>${ge(lb)}${compact(d.emp)}</b><small>${d.share != null ? `${pct(d.share, 1)} of the ${L().cityNoun}` : ""}</small></div>`);
  }
  if (payOf(d) != null) {
    const dd = payDesc(ddata, d, "district"), cd = payDesc(ddata, row, "city");
    // The city's figure is a comparator only when the data says it is the same measure (AU: never assumed from one
    // shared `pay`, since city medians cover all jobs; the city figure stands in the lead with its own text).
    const same = payOf(row) != null && comparable(ddata, "district", "city");
    facts.push(`<div${dd?.text ? ` title="${esc(dd.text)}${dd.estimate ? " (an estimate)" : ""}"` : ""}><span>${payLabel(ddata)}</span><b>${payFig(payOf(d), dd)}</b>${
      same ? `<small>${L().cityNoun} ${payFig(payOf(row), cd)}</small>` : ""}${
      // The measure's text stands in the lead (city pay) when the levels compare; a different measure shows its own here.
      dd?.text && !same ? `<small class="cv-pay-basis">${esc(bare(dd.text))}</small>` : ""}</div>`);
  }
  if (d.strength != null) {
    facts.push(`<div title="Jobs above the ${esc(L().adj)} norm: jobs − jobs ÷ LQ (how districts are ranked)"><span>Above norm</span><b>${ge(lb)}${compact(Math.max(0, d.strength))}</b><small>jobs</small></div>`);
  }
  let spec = "";
  if (d.sub && d.subName) {
    // the speciality's own withheld flag (districts.json sub_lower_bound; older files: the top-industries row)
    const slb = d.sub_lower_bound ?? !!(row?.top || []).find((t) => t.naics === d.sub)?.lower_bound;
    spec = `<p class="cv-dc-sub">${d.via === "specialty" ? "Qualifies through" : "Strongest speciality"}: <b>${esc(d.subName)}</b> ${lqTag(d.sub_lq, slb, slb ? `Location quotient: at least ${d.sub_lq.toFixed(2)}× the national share (BLS withheld part of it, so it is a lower bound)` : undefined)}${
      d.sub_emp != null ? ` <small>${ge(slb)}${compact(d.sub_emp)} jobs</small>` : ""}${
      d.via === "specialty" && d.lq != null ? `<br><small>The district's industries as a whole are ${d.lq.toFixed(2)}× the national share; this speciality alone passes the rule.</small>` : ""}</p>`;
  }
  let milHtml = "";
  if (d.military) {
    const mc = d.military;
    const inst = installationsById(mil);
    const names = (mc.installations || []).map((i) => inst.get(i)?.name).filter(Boolean);
    milHtml = `<div class="cv-dc-mil">
      <p><b>${esc(d.tierLabel)}</b>${mc.naval ? " (naval)" : ""}: ${int(mc.armed_forces)} residents in the armed forces, ${pct(mc.share, mc.share < 0.01 ? 2 : 1)} of people 16 and over.</p>
      ${names.length ? `<p class="cv-dc-inst">${names.slice(0, 5).map((n) => `<span>${esc(n)}</span>`).join("")}${
        mc.installation_count > Math.min(5, names.length) ? `<small>+${mc.installation_count - Math.min(5, names.length)} more</small>` : ""}</p>` : ""}
    </div>`;
  }
  const caveat = c.caveat ? `<p class="cv-dc-cav">${esc(c.caveat)}</p>` : "";
  const title = d.militaryOnly ? `${esc(d.name)} · ${esc(d.tierLabel)}` : d.military ? `${esc(d.name)} · ${esc(d.tierLabel)}` : esc(d.name);
  return `<div class="cv-dc" style="--dc:${esc(d.color)}" title="${esc(c.description || "")}${esc(supTip)}">
    <div class="cv-dc-h"><span class="cv-dc-hex">${icon(d.icon, d.emoji, { size: 18 })}</span>
      <div class="cv-dc-t"><b>${title}</b><small>${esc(c.description || "")}</small></div>
      ${d.lq != null ? lqTag(d.lq, lb, `Location quotient: the ${L().cityNoun}'s share of jobs in these industries is ${d.lq.toFixed(2)}× the national share.${supTip}`) : ""}</div>
    ${facts.length ? `<div class="cv-dc-f">${facts.join("")}</div>` : ""}
    ${spec}${milHtml}${caveat}
  </div>`;
}

function topTable(row, ddata) {
  const top = row?.top || [];
  if (!top.length) return "";
  const max = Math.max(...top.map((t) => t.lq || 0), 1);
  const code = codeName(ddata);
  // Columns with no value in any row (AU: no vetted pay or annual series yet) are left out, not shown as dashes.
  const hasPay = top.some((t) => payOf(t) != null);
  const hasOty = top.some((t) => t.oty_pct != null);
  const cols = 3 + (hasPay ? 1 : 0) + (hasOty ? 1 : 0);
  const topPay = hasPay ? payDesc(ddata, null, "district") : null;
  const chgText = hasOty && ddata.change ? (ddata.change.text ? fyDash(ddata.change.text) : "") : "";
  const cmpTip = `Location quotient: the ${L().cityNoun}'s share of jobs in the industry ÷ ${au() ? "Australia's" : "the national"} share`;
  return `<h4 class="cv-h4">Most specialised industries <span class="muted">by location quotient</span></h4>
  <div class="cv-top cv-top-c${cols}" role="table" aria-label="Most specialised industries">
    <div class="cv-top-r cv-top-hd" role="row"><span role="columnheader">Industry</span><span role="columnheader">Jobs</span><span role="columnheader" title="${esc(cmpTip)}">×${esc(L().cmp)}</span>${
      hasPay ? `<span role="columnheader"${topPay?.text ? ` title="${esc(topPay.text)}"` : ""}>${payLabel(ddata) === "Median pay" ? "Median pay" : "Pay"}</span>` : ""}${hasOty ? `<span role="columnheader">1 yr</span>` : ""}</div>
    ${top.map((t) => {
      const title = ddata.industries?.[t.naics]?.title || `${code} ${t.naics}`;
      const lb = !!t.lower_bound;
      return `<div class="cv-top-r" role="row" title="${esc(title)} (${esc(code)} ${esc(t.naics)})${lb ? `. Lower bound: BLS withheld it in ${t.suppressed} member count${t.suppressed === 1 ? "y" : "ies"}.` : ""}">
        <span role="cell" class="cv-top-n">${esc(title)}<i style="width:${((Math.log(1 + (t.lq || 0)) / Math.log(1 + max)) * 100).toFixed(1)}%"></i></span>
        <span role="cell">${ge(lb)}${compact(t.emp)}</span>
        <span role="cell"><b>${t.lq != null ? `${ge(lb)}${t.lq.toFixed(1)}` : "–"}</b></span>${
        hasPay ? `<span role="cell">${payOf(t) != null ? payFig(payOf(t), payDesc(ddata, t, "district")) : "–"}</span>` : ""}${
        hasOty ? `<span role="cell" class="${t.oty_pct == null ? "" : t.oty_pct >= 0 ? "good" : "bad"}">${t.oty_pct != null ? chgAp(ddata) : ""}${signed(t.oty_pct)}</span>` : ""}</div>`;
    }).join("")}
  </div>${topPay?.text || chgText ? `<p class="cv-note cv-pay-basis">${topPay?.text ? `${esc(payLabel(ddata))}: ${topPay.estimate ? "≈ " : ""}${esc(bare(topPay.text))}.` : ""}${
    chgText ? ` 1 yr: ${chgAp(ddata) ? "≈ " : ""}${esc(chgText)}.` : ""}</p>` : ""}`;
}

/** The Districts section body. ddata: districts.json (undefined while loading, null when missing). */
export function districtsHtml(m, ddata, mil) {
  if (ddata === undefined) return `<p class="muted cv-note">Loading districts…</p>`;
  if (!ddata) {
    return au()
      ? `<p class="muted cv-note">Districts are not in this data build yet: they need the Census jobs counted by place of work.</p>`
      : `<p class="muted cv-note">District data is not available.</p>`;
  }
  if (au()) return auDistrictsHtml(m, ddata);
  const id = m.city.id;
  const row = ddata.cities?.[id] || null;
  const list = cityDistricts(ddata, mil, id);
  const b = badgeOf(ddata, id);
  let lead;
  if (!row) {
    lead = `<p class="cv-lead">BLS publishes no county employment for ${esc(m.city.name)}'s member counties, so it has no industry districts.</p>`;
  } else {
    const cnt = row.counties ? ` from ${row.counties[0]} of ${row.counties[1]} member count${row.counties[1] === 1 ? "y" : "ies"}` : "";
    lead = `<p class="cv-lead">${b?.district ? `<b class="cv-type-l" style="--tc:${esc(b.color)}">${esc(b.label)}</b> · ${esc(b.text || "")}. ` : ""}${
      int(row.emp)} jobs counted${esc(cnt)}, average pay ${money(row.avg_pay)} (${esc(L().short)} ${money(ddata.national?.avg_pay)}).</p>`;
  }
  const cards = list.length
    ? `<div class="cv-dcs">${list.map((d) => districtCard(d, row, ddata, mil)).join("")}</div>`
    : row ? `<p class="muted cv-note">No district passes the rule here: the metro's jobs are spread like the nation's.</p>` : "";
  const milRule = mil?.rule && list.some((d) => d.military) ? `<p><b>Encampment tier</b> (military.json): ${esc(mil.rule)}</p>` : "";
  return `${lead}
    ${cards}
    ${topTable(row, ddata)}
    <div class="cv-schematic">
      <p><b>◆ On the map</b> each district stands as a plaque on a metro hex near the city. The positions are schematic: they show what the metro specialises in, not where the jobs are.</p>
    </div>
    <details class="cv-more cv-rule"><summary>How districts are chosen</summary>
      <p>${esc(ddata.rule?.text || "")}</p>${milRule}
      <p>QCEW counts jobs where the employer is, not where workers live; it leaves out the self-employed, most farm workers, railroads and uniformed military.</p>
    </details>
    <p class="cv-note">${esc(ddata.vintage || "BLS QCEW")}, all ownerships (federal and state only for the Government plaza and Encampment). ×N = location quotient; ≥ = a lower bound (BLS withheld a county's figure).${
      mil && list.some((d) => d.military) ? ` Encampment tier: ${esc(typeof mil.vintage === "object" ? [mil.vintage.installations, mil.vintage.acs].filter(Boolean).join("; ") : mil.vintage || "")}.` : ""}</p>`;
}

// AU (DATA_CONTRACTS.md "AU M3"): Census 2021 jobs by place of work, summed over the city's SA2 areas. Pay and the
// 1-year change come from a separate source when one is vetted (`pay`, `change`), else they are left out.
function auDistrictsHtml(m, ddata) {
  const id = m.city.id;
  const row = ddata.cities?.[id] || null;
  const list = cityDistricts(ddata, null, id);
  const b = badgeOf(ddata, id);
  const nat = ddata.national || {};
  const rule = ddata.rule || {};
  const pay = ddata.pay || null;
  const srcTitle = (sid) => (m.sources || []).find((x) => x.id === sid)?.title || "";
  let lead;
  if (!row) {
    lead = `<p class="cv-lead">No jobs are counted at a place of work in ${esc(m.city.name)}'s SA2 areas, so it has no districts.</p>`;
  } else {
    const cnt = Array.isArray(row.counties) ? ` in ${int(row.counties[0])} of its ${int(row.counties[1])} SA2 areas` : "";
    const rp = payOf(row), np = payOf(nat);
    const cd = payDesc(ddata, row, "city"), nd = payDesc(ddata, nat, "national");
    lead = `<p class="cv-lead">${b?.district ? `<b class="cv-type-l" style="--tc:${esc(b.color)}">${esc(b.label)}</b> · ${esc(b.text || "")}. ` : ""}${
      int(row.emp)} jobs are counted at a workplace${esc(cnt)}${rp != null ? `; ${payLabel(ddata).toLowerCase()} ${payFig(rp, cd)}${cd?.text ? ` <small class="cv-pay-basis">(${esc(bare(cd.text))})</small>` : ""}${
        np != null && comparable(ddata, "city", "national") ? `; ${esc(L().short)} ${payFig(np, nd)}` : ""}` : ""}.</p>`;
  }
  const cards = list.length
    ? `<div class="cv-dcs">${list.map((d) => districtCard(d, row, ddata, null)).join("")}</div>`
    : row ? `<p class="muted cv-note">No district passes the rule here: the city's jobs are spread much like Australia's.</p>` : "";
  const payNote = pay
    ? ` Pay${pay.source && srcTitle(pay.source) ? ` from ${esc(fyDash(srcTitle(pay.source)))}` : ""}: each figure is labelled with the measure it is${
      pay.estimate !== false ? "; ≈ marks an estimate (a job-weighted average of medians)" : ""}.`
    : "";
  const chg = ddata.change;
  // The 1-year change is labelled under the industries table (change.text); without a text, say what it is here.
  const chgNote = chg && !chg.text && chg.years ? ` 1 yr = change in ${esc(chg.what || "jobs")}, ${esc(chg.years.map(fyText).join(" to "))}${chg.estimate !== false ? " (≈)" : ""}.` : "";
  return `${lead}
    ${cards}
    ${topTable(row, ddata)}
    <div class="cv-schematic">
      <p><b>◆ On the map</b> each district stands on the city hex where most of its jobs are counted (each SA2's jobs at
      its hex). A district with no such hex of its own stands beside the city.</p>
    </div>
    <details class="cv-more cv-rule"><summary>How districts are chosen</summary>
      <p>${esc(rule.text || "")}</p>
      <p>Jobs are the Census count of employed people at their place of work, by ${esc(codeName(ddata))} industry. Jobs
      whose workplace or industry was not stated are left out. The ABS randomly adjusts small counts, so a location
      quotient is shown only from ${int(rule.lq_min_jobs ?? 20)} jobs.</p>
    </details>
    <p class="cv-note">${esc(ddata.vintage || "")}${ddata.code_system ? `, ${esc(ddata.code_system)} industries` : ""}. ×N = location quotient: the
      ${L().cityNoun}'s share of jobs in an industry ÷ Australia's share.${payNote}${chgNote}</p>`;
}
