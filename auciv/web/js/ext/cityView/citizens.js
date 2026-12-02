// City View "Citizens" rows: the metro's people as rows of small figures (citizens.json, ACS 1-year).
//
//   citizensHtml(m, data) → HTML      the rows (placeholders for the figure canvases)
//   mountCitizens(host, m, data)       paints the figures and wires the hover / focus read-out
//
// Each row: N figures (workforce 20, ages 10, commute 10 from the file; education and origins 10, rounded here with
// the same largest-remainder method), a caption ("each figure ≈ 72K workers"), a read-out line that a hovered or
// focused figure fills ("1 in 7 workers in San Jose is an engineer, coder or scientist (US: 1 in 14)"), and a thin
// U.S. bar for comparison. A row Census left out is said so, never drawn as zeros.
import { esc, int, pct } from "../../format.js";
import { compact } from "./fmt.js";
import { categoryColor, figureCanvas, loadPainter, resetFigureCache } from "./figures.js";
import { watchCanvas, onCanvasLoss } from "../../render/canvasLoss.js";
import { L } from "../../app/locale.js";

// Region wording: the comparison tag ("US" / "AU"), the adjective ("the U.S. share" / "the Australian share").
const au = () => L().region === "au";
const tag = () => L().cmp;
const adj = () => (au() ? "Australian" : "U.S.");

const ROWS = [
  { id: "workforce", title: "Workforce", sub: "by occupation", noun: ["worker", "workers"], n: null },
  { id: "age", title: "Generations", sub: "by age", noun: ["resident", "residents"], n: null },
  { id: "commute", title: "Commute", sub: "how workers get to work", noun: ["worker", "workers"], n: null },
  { id: "education", title: "Education", sub: "adults 25 and over", noun: ["adult", "adults 25+"], n: 10 },
  { id: "nativity", title: "Origins", sub: "where residents were born", noun: ["resident", "residents"], n: 10 },
];

// AU (Census 2021) rows: their own titles and categories (DATA_CONTRACTS.md "AU M1", citizens.json).
const ROWS_AU = {
  workforce: { title: "Workforce", sub: "by occupation (ANZSCO major group)" },
  age: { title: "Generations", sub: "by age" },
  commute: { title: "Commute", sub: "method of travel to work, Census day 2021" },
  education: { title: "Education", sub: "highest non-school qualification, 25 and over" },
  nativity: { title: "Origins", sub: "country of birth" },
};
const rowDef = (rd) => (au() ? { ...rd, ...ROWS_AU[rd.id] } : rd);

// [singular verb phrase, plural verb phrase] per category, for "1 in 7 workers in X is …" / "7 in 10 … are …".
const PHRASE = {
  workforce: {
    executive: ["is an executive or manager", "are executives or managers"],
    engineer: ["is an engineer, coder or scientist", "are engineers, coders or scientists"],
    scholar: ["is a teacher, lawyer, artist or media worker", "are teachers, lawyers, artists or media workers"],
    healer: ["works in health care", "work in health care"],
    service: ["works in food, cleaning, care or protective service", "work in food, cleaning, care or protective service"],
    clerk: ["works in sales or an office", "work in sales or offices"],
    farmer: ["farms, fishes or works in forestry", "farm, fish or work in forestry"],
    builder: ["builds, installs or repairs", "build, install or repair"],
    maker: ["works in a factory, transport or a warehouse", "work in factories, transport or warehouses"],
  },
  age: {
    child: ["is a child (under 18)", "are children (under 18)"],
    young: ["is a young adult (18–34)", "are young adults (18–34)"],
    midlife: ["is middle-aged (35–64)", "are middle-aged (35–64)"],
    elder: ["is 65 or older", "are 65 or older"],
  },
  commute: {
    drove_alone: ["drives to work alone", "drive to work alone"],
    carpool: ["carpools to work", "carpool to work"],
    transit: ["takes public transit to work", "take public transit to work"],
    walk: ["walks to work", "walk to work"],
    other: ["bikes or takes a taxi, motorcycle or other way to work", "bike or take a taxi, motorcycle or other way to work"],
    home: ["works from home", "work from home"],
  },
  education: {
    less_than_hs: ["has no high-school diploma", "have no high-school diploma"],
    high_school: ["finished high school (or a GED) but no college", "finished high school (or a GED) but no college"],
    some_college: ["has some college or an associate's degree", "have some college or an associate's degree"],
    bachelors: ["has a bachelor's degree (and no higher)", "have a bachelor's degree (and no higher)"],
    graduate: ["has a master's, professional degree or doctorate", "have a master's, professional degree or doctorate"],
  },
  nativity: {
    born_in_state: ["was born in the state they live in", "were born in the state they live in"],
    other_state: ["was born in another U.S. state", "were born in another U.S. state"],
    native_abroad: ["was born a U.S. citizen abroad or in a U.S. territory", "were born U.S. citizens abroad or in U.S. territories"],
    foreign_born: ["was born in another country", "were born in another country"],
  },
};

// AU categories (Census 2021; ANZSCO 2013 major groups, method of travel to work, non-school qualifications,
// country of birth). Keys shared with the US (age groups, commute keys, bachelors) take the AU wording here.
const PHRASE_AU = {
  workforce: {
    managers: ["is a manager", "are managers"],
    professionals: ["is a professional (such as a teacher, nurse, engineer or accountant)", "are professionals (such as teachers, nurses, engineers or accountants)"],
    technicians_trades: ["is a technician or trades worker", "are technicians or trades workers"],
    community_personal: ["is a community or personal service worker (carers, hospitality, police)", "are community or personal service workers (carers, hospitality, police)"],
    clerical_admin: ["is a clerical or administrative worker", "are clerical or administrative workers"],
    sales: ["is a sales worker", "are sales workers"],
    machinery_drivers: ["is a machinery operator or driver", "are machinery operators or drivers"],
    labourers: ["is a labourer", "are labourers"],
  },
  commute: {
    drove_alone: ["drove to work (car, as driver)", "drove to work (car, as driver)"],
    carpool: ["got to work as a car passenger", "got to work as car passengers"],
    transit: ["took public transport to work", "took public transport to work"],
    walk: ["walked to work", "walked to work"],
    other: ["cycled or took a motorbike, taxi or other way to work", "cycled or took a motorbike, taxi or other way to work"],
    home: ["worked at home", "worked at home"],
  },
  education: {
    no_qualification: ["has no non-school qualification", "have no non-school qualification"],
    certificate: ["has a Certificate I–IV (a trade or vocational qualification)", "have a Certificate I–IV (a trade or vocational qualification)"],
    diploma: ["has a diploma or advanced diploma", "have a diploma or advanced diploma"],
    bachelors: ["has a bachelor degree (and no higher)", "have a bachelor degree (and no higher)"],
    postgraduate: ["has a graduate certificate, graduate diploma or postgraduate degree", "have a graduate certificate, graduate diploma or postgraduate degree"],
  },
  nativity: {
    australia: ["was born in Australia", "were born in Australia"],
    english_speaking: ["was born in a main English-speaking country (UK, NZ, Ireland, USA, Canada, South Africa)", "were born in a main English-speaking country (UK, NZ, Ireland, USA, Canada, South Africa)"],
    other_overseas: ["was born overseas, outside the main English-speaking countries", "were born overseas, outside the main English-speaking countries"],
  },
};
const SHORT_AU = {
  workforce: { managers: "Managers", professionals: "Professionals", technicians_trades: "Trades", community_personal: "Community & care",
    clerical_admin: "Clerical", sales: "Sales", machinery_drivers: "Drivers & operators", labourers: "Labourers" },
  commute: { drove_alone: "Car, driver", carpool: "Car, passenger", transit: "Public transport", walk: "Walked", other: "Bike & other", home: "At home" },
  education: { no_qualification: "None", certificate: "Certificate", diploma: "Diploma", bachelors: "Bachelor", postgraduate: "Postgraduate" },
  nativity: { australia: "Australia", english_speaking: "English-speaking countries", other_overseas: "Other overseas" },
};
// AU names for a category when it is the standout (the file's label can read wider than the category: other_overseas
// is not "born in another country", which would include the English-speaking countries).
const STANDOUT_AU = {
  nativity: { australia: "Born in Australia", english_speaking: "Born in a main English-speaking country", other_overseas: "Born in a non-English-speaking country" },
};
const standoutLabel = (row, k, fallback) => (au() && STANDOUT_AU[row]?.[k]) || fallback || k;
const phrase = (row, k) => (au() && PHRASE_AU[row]?.[k]) || PHRASE[row]?.[k];
const short = (row, k, fallback) => (au() && SHORT_AU[row]?.[k]) || SHORT[row]?.[k] || fallback || k;

// Short legend labels (the file's labels are long).
const SHORT = {
  workforce: { executive: "Executives", engineer: "Engineers", scholar: "Teachers & arts", healer: "Health", service: "Service",
    clerk: "Sales & office", farmer: "Farm", builder: "Builders", maker: "Makers & movers" },
  age: { child: "Under 18", young: "18–34", midlife: "35–64", elder: "65+" },
  commute: { drove_alone: "Drive alone", carpool: "Carpool", transit: "Transit", walk: "Walk", other: "Bike & other", home: "From home" },
  education: { less_than_hs: "No diploma", high_school: "High school", some_college: "Some college", bachelors: "Bachelor's", graduate: "Graduate" },
  nativity: { born_in_state: "This state", other_state: "Other state", native_abroad: "U.S. citizen abroad", foreign_born: "Other country" },
};

/** Largest-remainder rounding of counts into n figures (the pipeline's method, for rows without figures). */
export function largestRemainder(counts, keys, n) {
  const tot = keys.reduce((a, k) => a + (counts[k] || 0), 0);
  if (!(tot > 0)) return null;
  const raw = keys.map((k) => ((counts[k] || 0) / tot) * n);
  const out = raw.map(Math.floor);
  let left = n - out.reduce((a, v) => a + v, 0);
  const order = raw.map((v, j) => [v - Math.floor(v), j]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0; k < left; k++) out[order[k][1]]++;
  return Object.fromEntries(keys.map((k, j) => [k, out[j]]));
}

/** "1 in 7", "3 in 10", "fewer than 1 in 1,000". */
export function oneIn(share) {
  if (share == null || !Number.isFinite(share)) return null;
  if (share <= 0) return { text: "none", plural: true };
  if (share < 0.001) return { text: "fewer than 1 in 1,000", plural: false };
  if (share >= 0.3) {
    const k = Math.round(share * 10);
    return k >= 10 ? { text: "nearly all", plural: true } : { text: `${k} in 10`, plural: k !== 1 };
  }
  const n = Math.round(1 / share);
  return { text: `1 in ${int(n)}`, plural: false };
}

function sentence(rowId, key, share, natShare, cityName, noun) {
  const a = oneIn(share);
  if (!a) return "";
  const ph = phrase(rowId, key) || ["is in this group", "are in this group"];
  const us = oneIn(natShare);
  const lead = a.text.charAt(0).toUpperCase() + a.text.slice(1);
  return `${lead} ${noun[1]} in ${cityName} ${a.plural ? ph[1] : ph[0]}${us ? ` (${tag()}: ${us.text})` : ""}`;
}

function rowModel(rowDef, row, nat, groups, figuresN) {
  const keys = (groups[rowDef.id] || []).map((g) => g.key);
  const n = figuresN[rowDef.id] ?? rowDef.n ?? 10;
  const figs = row.figures || largestRemainder(row.counts || {}, keys, n);
  const natFigs = nat?.figures || (nat ? largestRemainder(nat.counts || {}, keys, n) : null);
  return { keys, n, figs, natFigs };
}

// Specialists by row/key from the file (ratios from unrounded shares).
function specMap(city) {
  const m = new Map();
  for (const s of city?.specialists || []) m.set(`${s.row}|${s.key}`, s);
  return m;
}

/** The Citizens rows. data = citizens.json (or null / undefined while loading). */
export function citizensHtml(m, data) {
  const c = m.city;
  if (data === undefined) return `<p class="muted cv-note">Loading the citizen mix…</p>`;
  if (!data || !data.cities) return `<p class="muted cv-note">The citizen mix is not available.</p>`;
  const row0 = data.cities[c.id];
  if (!row0) {
    return au()
      ? `<p class="muted cv-note">${esc(data.vintage || "The Census")} has no citizen tables for ${esc(c.name)} in this build, so there are no citizen figures here.</p>`
      : `<p class="muted cv-note">Census published none of the citizen tables for ${esc(c.name)} in the ${esc(data.vintage || "ACS 1-year")} release (it leaves out small areas), so there are no citizen figures here.</p>`;
  }
  const nat = data.national || {};
  const groups = data.groups || {};
  const specs = specMap(row0);
  const label = Object.fromEntries(Object.entries(groups).map(([r, gs]) => [r, Object.fromEntries(gs.map((g) => [g.key, g.label]))]));

  // Headline: median age, degrees, foreign-born, and the "great person" call-out (the strongest specialist).
  const med = row0.age?.median, usMed = nat.age?.median;
  const ba = row0.education?.bachelors_plus, usBa = nat.education?.bachelors_plus;
  const fb = row0.nativity?.foreign_born ?? row0.nativity?.shares?.foreign_born;
  const usFb = nat.nativity?.foreign_born ?? nat.nativity?.shares?.foreign_born;
  const chip = (v, us, fmt, lbl, tip) => (v == null ? "" : `<div class="cv-cz-chip" title="${esc(tip)}"><b>${fmt(v)}</b><span>${esc(lbl)}</span>${us != null ? `<small>${tag()} ${fmt(us)}</small>` : ""}</div>`);
  // AU: working at home on Census day 2021 is a lockdown effect in Sydney and Melbourne (citizens.json rows.commute),
  // not a trait of the city, so it is never the headline standout; it keeps its ▲ and the caveat in the Commute row.
  const lockdownArtefact = (sp) => au() && sp.row === "commute" && sp.key === "home";
  const top = (row0.specialists || []).find((s) => s.ratio >= (data.rule?.specialist_high ?? 1.5) && !lockdownArtefact(s));
  const topRow0 = ROWS.find((r) => r.id === top?.row);
  const topRow = topRow0 && rowDef(topRow0);
  const great = top && topRow ? `<div class="cv-great" style="--fc:${esc(categoryColor(top.row, top.key))}">
      <span class="cv-great-fig" data-great="${esc(top.row)}|${esc(top.key)}" aria-hidden="true"></span>
      <div><small>Standout citizens</small><b>${esc(standoutLabel(top.row, top.key, label[top.row]?.[top.key]))}</b>
      <span>${pct(top.share, 1)} of ${esc(topRow.noun[1])} here, ${pct(top.national, 1)} nationally: ${top.ratio.toFixed(1)}× the ${adj()} share.</span></div></div>` : "";

  const rows = ROWS.map(rowDef).map((rd) => {
    const row = row0[rd.id];
    const head = `<div class="cv-cz-h"><b>${esc(rd.title)}</b><span>${esc(rd.sub)}</span></div>`;
    if (!row) {
      return `<div class="cv-cz-row missing" data-row="${rd.id}">${head}
        <p class="muted cv-note">${au() ? `${esc(data.vintage || "The Census")} has no such table for ${esc(c.name)} in this build` : `Census did not publish this table for ${esc(c.name)} in the ${esc(data.vintage || "ACS 1-year")} release`}, so this row is left out.</p></div>`;
    }
    const { keys, n, figs, natFigs } = rowModel(rd, row, nat[rd.id], groups, data.figures || {});
    if (!figs) return `<div class="cv-cz-row missing" data-row="${rd.id}">${head}<p class="muted cv-note">No counts for this row.</p></div>`;
    const per = row.total / n;
    const cells = [];
    for (const k of keys) {
      for (let j = 0; j < (figs[k] || 0); j++) {
        const sp = specs.get(`${rd.id}|${k}`);
        const mark = sp ? (sp.ratio >= 1 ? "up" : "down") : "";
        // One tab stop per category (its first figure), not one per figure.
        cells.push(`<span class="cv-fig${mark ? ` ${mark}` : ""}" tabindex="${j ? -1 : 0}" role="img" data-k="${esc(k)}" aria-label="${esc(label[rd.id]?.[k] || k)}"></span>`);
      }
    }
    // Legend: every category, with its share, the U.S. share and a chevron for specialists. Categories that
    // round to no figure are still listed (greyed), so nothing silently disappears.
    const legend = keys.map((k) => {
      const sh = row.shares?.[k], us = nat[rd.id]?.shares?.[k];
      const sp = specs.get(`${rd.id}|${k}`);
      const chev = sp ? `<em class="${sp.ratio >= 1 ? "up" : "down"}" title="${sp.ratio.toFixed(1)}× the ${adj()} share">${sp.ratio >= 1 ? "▲" : "▼"}</em>` : "";
      return `<span class="cv-cz-k${figs[k] ? "" : " zero"}" data-k="${esc(k)}" title="${esc(label[rd.id]?.[k] || k)}: ${sh != null ? pct(sh, 1) : "–"}${us != null ? ` (${tag()} ${pct(us, 1)})` : ""}${figs[k] ? "" : ". Rounds to no figure."}"><i style="background:${esc(categoryColor(rd.id, k))}"></i>${esc(short(rd.id, k, label[rd.id]?.[k]))} <small>${sh != null ? pct(sh, 0) : "–"}</small>${chev}</span>`;
    }).join("");
    // U.S. comparison bar (shares), aligned with the figures' order.
    const usBar = nat[rd.id]?.shares ? `<div class="cv-cz-us" title="${adj()} mix, same order"><span>${tag()}</span><div>${keys.map((k) => {
      const s = nat[rd.id].shares[k] || 0;
      return s > 0 ? `<i style="flex:${s};background:${esc(categoryColor(rd.id, k))}" title="${esc(short(rd.id, k, label[rd.id]?.[k]))}: ${pct(s, 1)} in ${esc(au() ? L().country : "the U.S.")}"></i>` : "";
    }).join("")}</div></div>` : "";
    const cap = `Each figure ≈ ${compact(per)} ${rd.noun[1]} · ${compact(row.total)} in all${rd.n && !row.figures ? " · rounded here" : ""}`;
    const extra = rd.id === "age" && med != null ? ` · median age ${med.toFixed(1)}${usMed != null ? ` (${tag()} ${usMed.toFixed(1)})` : ""}` : "";
    // AU: the commute row's caveat (citizens.json rows.commute: Census day 2021 was in lockdown in Sydney, Melbourne
    // and the ACT, so working at home is far above normal there).
    const caveat = au() && rd.id === "commute" && data.rows?.commute ? `<p class="cv-note cv-cz-caveat">${esc(data.rows.commute)}</p>` : "";
    return `<div class="cv-cz-row" data-row="${rd.id}" style="--n:${n}">${head}
      <div class="cv-figs" role="group" aria-label="${esc(rd.title)}: ${keys.filter((k) => figs[k]).map((k) => `${figs[k]} of ${n} ${esc(short(rd.id, k, label[rd.id]?.[k]))}`).join(", ")}">${cells.join("")}</div>
      ${usBar}
      <div class="cv-cz-out" aria-live="polite" data-default="${esc(cap + extra)}">${esc(cap + extra)}</div>
      <div class="cv-cz-legend">${legend}</div>
      ${caveat}
    </div>`;
  }).join("");

  const unreliable = row0.reliable === false
    ? `<p class="cv-warn">Micropolitan area: the 1-year survey's margins of error are large here, so read these figures as rough.</p>` : "";
  const A = au();
  const vint = esc(data.vintage || (A ? "Census" : "ACS 1-year"));
  // AU: the sources come from citizens.json `sources` (sources.json ids), titled from sources.json when it has them.
  const srcs = (data.sources || []).map((id) => (m.sources || []).find((x) => x.id === id)?.title).filter(Boolean);
  const note = A
    ? `${vint}${srcs.length ? ` (${esc(srcs.join("; "))})` : ""}, place of usual residence. Figures are rounded (largest remainder) so each row adds up; hover or tap a figure for its share. ▲▼ = at least ${data.rule?.specialist_high ?? 1.5}× or at most ${data.rule?.specialist_low ?? 0.67}× the Australian share. Commute counts employed people who travelled to work or worked at home, not all residents. The ABS randomly adjusts small Census cells, so counts can differ slightly from totals.`
    : `${vint}, tables C24010, B01001, C08301, C15003 and B05002. Figures are rounded (largest remainder) so each row adds up; hover or tap a figure for its share. ▲▼ = at least 1.5× or at most 0.67× the U.S. share. Commute counts workers, not all residents.`;
  return `
    <div class="cv-cz-top">
      ${chip(med, usMed, (v) => v.toFixed(1), "median age", A ? `Median age (${vint})` : "Median age (ACS B01002)")}
      ${chip(ba, usBa, (v) => pct(v, 0), A ? "of 25+ have a degree" : "have a degree", A ? `People aged 25+ with a bachelor degree or higher (${vint}). ABS QuickStats quotes people aged 15+, so its figure differs.` : "Adults 25+ with a bachelor's degree or higher (ACS C15003)")}
      ${chip(fb, usFb, (v) => pct(v, 0), A ? "born overseas" : "born abroad", A ? `Residents born overseas (${vint}, country of birth; not stated left out)` : "Residents born in another country (ACS B05002)")}
    </div>
    ${great}
    ${unreliable}
    <div class="cv-cz${row0.reliable === false ? " unreliable" : ""}">${rows}</div>
    <p class="cv-note">${note}</p>`;
}

/** Paint the figure canvases and wire the read-outs. */
export function mountCitizens(host, m, data) {
  if (!host || !data?.cities?.[m.city.id]) return;
  const row0 = data.cities[m.city.id];
  const nat = data.national || {};
  const dpr = Math.min(3, Math.max(1, Math.round((devicePixelRatio || 1) * 2) / 2));
  // Each figure on the page is its own (watched) canvas, a copy of the cached one.
  const copy = (src) => {
    const cv = watchCanvas(document.createElement("canvas"));
    cv.width = src.width;
    cv.height = src.height;
    cv.getContext("2d").drawImage(src, 0, 0);
    return cv;
  };
  const paintAll = () => {
    host.querySelectorAll(".cv-cz-row[data-row]").forEach((rowEl) => {
      const rid = rowEl.dataset.row;
      rowEl.querySelectorAll(".cv-fig").forEach((el) => el.replaceChildren(copy(figureCanvas(rid, el.dataset.k, 36, dpr))));
    });
    const g = host.querySelector("[data-great]");
    if (g) {
      const [rid, k] = g.dataset.great.split("|");
      g.replaceChildren(copy(figureCanvas(rid, k, 36, dpr)));
    }
  };
  paintAll();
  // Canvas loss (GPU reset, sleep): the figures come back blank, so repaint them from a fresh cache while this City
  // View is on the page; once it is gone the subscription ends itself.
  host._czOff?.(); // a re-mount on the same host replaces its subscription
  const off = (host._czOff = onCanvasLoss(() => {
    if (!host.isConnected) { off(); return; }
    resetFigureCache();
    paintAll();
  }));
  // Once the citizen painter (render/art/people.js) loads, repaint the figures.
  loadPainter().then(() => { if (host.isConnected) paintAll(); });

  host.querySelectorAll(".cv-cz-row[data-row]").forEach((rowEl) => {
    const rid = rowEl.dataset.row;
    const rd = rowDef(ROWS.find((r) => r.id === rid));
    const row = row0[rid];
    const out = rowEl.querySelector(".cv-cz-out");
    if (!row || !out) return;
    const show = (k) => {
      rowEl.querySelectorAll("[data-k]").forEach((el) => el.classList.toggle("lit", el.dataset.k === k));
      rowEl.classList.toggle("focus", !!k);
      if (!k) {
        out.textContent = out.dataset.default;
        out.classList.remove("on");
        return;
      }
      const sh = row.shares?.[k], us = nat[rid]?.shares?.[k];
      out.innerHTML = `${esc(sentence(rid, k, sh, us, m.city.name, rd.noun))}<small>${sh != null ? pct(sh, 1) : "–"} here${us != null ? ` · ${pct(us, 1)} in ${esc(au() ? L().country : "the U.S.")}` : ""}${row.counts?.[k] != null ? ` · ≈${compact(row.counts[k])} people` : ""}</small>`;
      out.classList.add("on");
    };
    let pinned = null;
    rowEl.addEventListener("pointerover", (e) => {
      const el = e.target.closest("[data-k]");
      if (el && rowEl.contains(el)) show(el.dataset.k);
    });
    rowEl.addEventListener("pointerleave", () => show(pinned));
    rowEl.addEventListener("focusin", (e) => {
      const el = e.target.closest("[data-k]");
      if (el) show(el.dataset.k);
    });
    rowEl.addEventListener("focusout", () => show(pinned));
    // A tap pins the category (phones have no hover); another tap on it lets go.
    rowEl.addEventListener("click", (e) => {
      const el = e.target.closest("[data-k]");
      if (!el) return;
      pinned = pinned === el.dataset.k ? null : el.dataset.k;
      show(pinned);
    });
  });
}
