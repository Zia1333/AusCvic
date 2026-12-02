// Advisors: strategy-game-style exploration dashboards docked beside the map, linked both ways with it.
//
//   app mode "advisor", params {id, ...}  (id = an advisor id, or none for the council picker)
//   URL hash: #advisor=<id> ("council" for the picker)
//   top-bar button "Advisors"
// Each advisor is a module in views/ exporting mount(ctx) → {onMapHover?, onMapClick?, onEscape?, destroy?}.
// ctx = {app, data, el, link, params, on(name, fn), bubbles(id, opts), tip, setResourceFilter, setShowResources,
//        switchTo(id, params)} — everything registered through ctx is undone when the view goes away.
import { buildData } from "./core/data.js";
import { buildDataAU } from "./core/dataAu.js";
import { createLinker, createBubbles, createMapTip } from "./core/link.js";
import { emblem } from "./core/emblems.js";
import { frameNation } from "./core/frame.js";
import { esc, el } from "./core/util.js";
import { icon } from "../../ui/icon.js";
import { dataAbsent, L } from "../../app/locale.js";

// has(app): whether the data build holds what the advisor's dashboard shows. An advisor without data is left out
// (no tab, no council card, #advisor=<id> falls back to the council), rather than drawn empty. In the AU M0 build
// only Land has data (world.json land-cover shares); the rest return as their files arrive (M1–M4).
const fin = Number.isFinite;
const stats = (app) => fin(app.data.nation?.nation?.population) || (app.data.cities || []).length > 0;
const HAS = {
  energy: (app) => (app.data.resources?.items || []).length > 0,
  economy: (app) => fin(app.data.nation?.nation?.gdp) || (app.data.cities || []).length > 0,
  people: stats,
  prosperity: (app) => fin(app.data.nation?.nation?.median_income) || (app.data.cities || []).length > 0,
  knowledge: stats,
  land: (app) => !!app.w?.raw?.pct,
  military: () => !dataAbsent("military"),
  commerce: () => !dataAbsent("trade") || !dataAbsent("infrastructure"),
  culture: () => !dataAbsent("wonders") || !dataAbsent("counties"),
  explorer: stats,
};

// AU: advisors whose dashboards still hold the US build's measures and wording (metros, counties, BEA, ACS) or need
// data that is not built yet. They stay in the council as "coming in a later milestone" cards, with the reason,
// instead of opening a US or empty dashboard (CLAUDE.md milestones: SA2 data M2, resources M3, advisors M4).
// (All ten are built for Australia since M4; an advisor whose file is missing is left out by HAS instead.)
const LATER_AU = {};
const laterReason = (id) => (L().region === "au" ? LATER_AU[id] || null : null);

// The Australian dashboards (views/au/) replace the US ones in an AU build; Land and the Explorer are shared.
const AU_VIEW = {
  energy: () => import("./views/au/energy.js"), economy: () => import("./views/au/economy.js"),
  people: () => import("./views/au/people.js"), prosperity: () => import("./views/au/prosperity.js"),
  knowledge: () => import("./views/au/knowledge.js"), culture: () => import("./views/au/culture.js"),
  commerce: () => import("./views/au/commerce.js"), military: () => import("./views/au/military.js"),
};
// AU wording for the council cards and titles.
const AU_BLURB = {
  energy: "Power stations, storage and LNG, and the mines and what lies underground.",
  economy: "Who makes what: GDP by industry and the cities that lead it.",
  people: "Where people live, where they are moving, how old and where they were born.",
  prosperity: "Incomes, rents, house prices, disadvantage and who is out of work.",
  knowledge: "Degrees, knowledge precincts and the science workforce.",
  military: "Defence bases by state and service, and where veterans live.",
  commerce: "Airports and air routes, the major seaports and the key freight routes.",
  culture: "World Heritage, faith and health, and the disasters places endure.",
};

export const ADVISORS = [
  { id: "energy", name: "Energy & Resources", role: "Minister of Power", color: "#d98a2b", dark: "#3a1f08", blurb: "Where the power comes from, and what lies underground.", load: () => import("./views/energy.js") },
  { id: "economy", name: "Economy", role: "Treasurer", color: "#c9a43a", dark: "#3a2c08", blurb: "Who makes what: GDP by industry and the metros that lead it.", load: () => import("./views/economy.js") },
  { id: "people", name: "People", role: "Keeper of the Census", color: "#c46a4f", dark: "#3a140c", blurb: "Where people live, where they are moving, how old and how new.", load: () => import("./views/people.js") },
  { id: "prosperity", name: "Prosperity & Housing", role: "Steward of the Hearth", color: "#3f9c82", dark: "#082a22", blurb: "Incomes, home prices, rents and who is being left behind.", load: () => import("./views/prosperity.js") },
  { id: "knowledge", name: "Knowledge", role: "Royal Scholar", color: "#4a86d6", dark: "#0a1c3a", blurb: "Degrees, broadband and the science workforce.", load: () => import("./views/knowledge.js") },
  { id: "land", name: "Land", role: "Surveyor General", color: "#6e9a3c", dark: "#18280a", blurb: "Forest, farmland, desert and city: what covers the country.", load: () => import("./views/land.js") },
  { id: "military", name: "Military", role: "General", color: "#8796ab", dark: "#141b26", blurb: "Bases and ranges, troops and defense dollars by state, and where veterans live.", load: () => import("./views/military.js") },
  { id: "commerce", name: "Commerce", role: "Master of Trade", color: "#2fa4b8", dark: "#062630", blurb: "The great freight routes between metros, and the busiest ports and airports.", load: () => import("./views/commerce.js") },
  { id: "culture", name: "Culture", role: "Keeper of Wonders", color: "#c25b9a", dark: "#2e0c22", blurb: "Wonders of the land, faith and wellbeing, and the disasters places endure.", load: () => import("./views/culture.js") },
  { id: "explorer", name: "Explorer", role: "Cartographer", color: "#9a7bc9", dark: "#1e1236", blurb: "Slice and dice every number: any level, any columns, any chart.", load: () => import("./views/explorer.js") },
];
// The advisors this data build supports (set in install()); every lookup goes through these.
const auAdvisor = (a) => ({ ...a, blurb: AU_BLURB[a.id] || a.blurb, load: AU_VIEW[a.id] || a.load });
let avail = ADVISORS;
let byId = new Map(ADVISORS.map((a) => [a.id, a]));
// The council picker groups its advisors (any advisor not listed here is added to the last group).
const COUNCIL = (() => {
  const g = [
    { label: "Wealth and work", ids: ["economy", "prosperity", "commerce", "energy"] },
    { label: "People and land", ids: ["people", "knowledge", "culture", "land"] },
    { get label() { return L().region === "au" ? "Defence" : "Defense"; }, ids: ["military"] },
    { label: "Your own questions", ids: ["explorer"] },
  ];
  const listed = new Set(g.flatMap((x) => x.ids));
  g[g.length - 1].ids.push(...ADVISORS.filter((a) => !listed.has(a.id)).map((a) => a.id));
  return g;
})();
// 460 px, narrower below 1200 px wide so the whole country still fits beside the dock (matches advisors.css).
const dockW = () => (innerWidth >= 1200 ? 460 : Math.round(Math.min(460, Math.max(340, innerWidth * 0.38))));

function injectCss() {
  if (document.getElementById("advisors-css")) return;
  const l = document.createElement("link");
  l.id = "advisors-css";
  l.rel = "stylesheet";
  l.href = new URL("../../../css/advisors.css", import.meta.url).href;
  document.head.appendChild(l);
}

export function install(app) {
  const au = L().region === "au";
  const list = au ? ADVISORS.map(auAdvisor) : ADVISORS;
  avail = list.filter((a) => {
    if (laterReason(a.id)) return false;
    try { return HAS[a.id] ? !!HAS[a.id](app) : true; } catch { return false; }
  });
  const later = list.filter((a) => laterReason(a.id));
  byId = new Map(avail.map((a) => [a.id, a]));
  if (!avail.length) {
    app.advisors = { list: [], open() {}, get current() { return null; }, data: () => null, ensureData: () => Promise.resolve(null) };
    return; // nothing to advise on: no top-bar button
  }
  injectCss();
  let data = null, dataP = null;
  let dock = null;
  let active = null; // {adv, api, cleanup: [fn], bubbles: [b], token}
  let current = null; // advisor id or "council"
  let pendingTeardown = false;
  let token = 0;
  let lastId = null;
  let framedFor = null; // the advisor the map was last framed for
  let prevCam = null; // the camera when the advisors opened
  // True while the URL hash (page load, Back/Forward, a pasted link) is opening or closing an advisor rather than
  // the viewer. A hash that carries `at=` owns the camera then: no framing, no flying back on exit.
  let hashDriven = false;
  const link = createLinker(app);
  const tip = createMapTip();
  const canvas = document.getElementById("map");

  // AU: the city Census shares (citizens.json) join the SA2 table in the data model.
  const ensureData = () => (dataP ??= Promise.all([
    app.loadCounties().catch(() => null),
    au ? app.loadData("citizens").catch(() => null) : null,
  ]).then(() => (data = au ? buildDataAU(app) : buildData(app))));

  // --- top-bar button ---------------------------------------------------------------------------------------------
  const btn = app.ui.addTopButton({
    id: "btn-advisors", icon: "g-people", label: "Advisors", title: "Advisors: explore the data behind the map",
    onClick: () => (app.mode === "advisor" ? app.setMode(null) : app.setMode("advisor", { id: lastId })),
  });
  if (btn) {
    btn.innerHTML = `<svg class="icon" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 2.5 3 7v2h18V7z" fill="currentColor"/><path d="M5 10.5h2.6v7H5zM10.7 10.5h2.6v7h-2.6zM16.4 10.5H19v7h-2.6zM3.5 19h17v2.5h-17z" fill="currentColor"/></svg><span class="lbl">Advisors</span>`;
    btn.setAttribute("aria-pressed", "false");
  }
  app.on("mode", ({ name }) => btn?.setAttribute("aria-pressed", String(name === "advisor")));

  // --- dock shell -------------------------------------------------------------------------------------------------
  function shell() {
    dock = app.ui.dock("left", { width: dockW(), label: "Advisors" });
    if (dock.querySelector(".adv-root")) return dock.querySelector(".adv-root");
    dock.innerHTML = "";
    dock.classList.add("adv-dock");
    const root = el("div", "adv-root");
    root.innerHTML = `
      <div class="adv-grip" aria-hidden="true"></div>
      <header class="adv-head">
        <button type="button" class="adv-council-btn" data-adv="council" title="All advisors">${icon("g-people", "👥", { size: 14 })}<span>Council</span></button>
        <nav class="adv-tabs" role="tablist" aria-label="Advisors">${avail.map((a) => `<button type="button" role="tab" id="adv-tab-${a.id}" aria-controls="adv-panel" data-adv="${a.id}" aria-selected="false" title="${esc(`${a.name}: ${a.role}`)}" style="--adv:${a.color}">${emblem(a, 30)}<span class="sr-only">${esc(a.name)}</span></button>`).join("")}</nav>
        <button type="button" class="icon-btn adv-close" aria-label="Close the advisors (Esc)" title="Close (Esc)">${icon("close", "✕", { size: 12 })}</button>
      </header>
      <div class="adv-main" id="adv-panel" role="tabpanel" tabindex="-1" aria-label="Council of advisors"></div>`;
    dock.appendChild(root);
    root.addEventListener("click", (e) => {
      const t = e.target.closest("button");
      if (!t) return;
      if (t.classList.contains("adv-close")) return app.setMode(null);
      if (t.dataset.adv) return switchTo(t.dataset.adv === "council" ? null : t.dataset.adv);
      if (t.dataset.pedia) return app.pedia?.open?.(t.dataset.pedia);
      if (t.hasAttribute("data-frame")) return link.frame() || frameNation(app);
    });
    root.querySelector(".adv-tabs").addEventListener("keydown", (e) => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
      const tabs = [...root.querySelectorAll(".adv-tabs [role=tab]")];
      let i = tabs.indexOf(document.activeElement);
      i = e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : (i + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
      e.preventDefault();
      tabs[i].focus();
      switchTo(tabs[i].dataset.adv);
    });
    return root;
  }

  function switchTo(id, params = {}) {
    if (app.mode === "advisor" && (id || "council") === current && !Object.keys(params).length) return;
    app.setMode("advisor", { ...params, id: id || null });
  }

  // --- views ------------------------------------------------------------------------------------------------------
  function teardownView() {
    if (!active) return;
    const a = active;
    active = null;
    try { a.api?.destroy?.(); } catch (err) { console.error("advisor destroy failed", err); }
    dispose(a);
    link.clear();
    tip.hide();
  }
  // Run (and forget) a view's cleanups and bubbles; safe to call again for anything registered later.
  function dispose(a) {
    const fns = a.cleanup.splice(0).reverse(), bs = a.bubbles.splice(0);
    for (const f of fns) { try { f(); } catch (err) { console.error(err); } }
    for (const b of bs) b.destroy();
  }

  async function show(id, params) {
    const my = ++token;
    const fromHash = hashDriven;
    const hashAt = fromHash && app.hash.value("at") != null;
    // On load the hash camera is set without a flight; opening the dock would then re-centre it (main.js keeps the
    // middle of the usable area in the middle). With `at=` in the hash, keep exactly the camera the link names.
    const cam = app.cam;
    const held = hashAt && !cam.moving ? { x: cam.x, y: cam.y, scale: cam.scale } : null;
    // Keyboard focus: opening from the top-bar button, or switching from inside the dock (a council card or tab that is
    // about to be replaced), lands on the selected tab, so keyboard users are taken into the dashboard.
    const hadFocus = document.activeElement === btn || !!dock?.contains(document.activeElement) || document.activeElement === document.body;
    const root = shell();
    if (held && cam.moving) {
      cam.stop();
      Object.assign(cam, held);
      cam.clamp?.();
      app.requestDraw?.();
    }
    const adv = id ? byId.get(id) : null;
    current = adv ? adv.id : "council";
    if (adv) lastId = adv.id;
    root.style.setProperty("--adv", adv?.color || "#c9a45c");
    root.querySelectorAll(".adv-tabs [role=tab]").forEach((b) => {
      const on = b.dataset.adv === current;
      b.setAttribute("aria-selected", String(on));
      b.tabIndex = on || (!adv && b === root.querySelector(".adv-tabs [role=tab]")) ? 0 : -1;
    });
    root.querySelector(".adv-council-btn").setAttribute("aria-pressed", String(!adv));
    if (hadFocus && !fromHash) (root.querySelector('.adv-tabs [aria-selected="true"]') || root.querySelector(".adv-council-btn"))?.focus({ preventScroll: true });
    // The panel is labelled by the selected tab (or names the council when no advisor is chosen).
    const panel = root.querySelector(".adv-main");
    if (adv) { panel.setAttribute("aria-labelledby", `adv-tab-${adv.id}`); panel.removeAttribute("aria-label"); }
    else { panel.removeAttribute("aria-labelledby"); panel.setAttribute("aria-label", "Council of advisors"); }
    teardownView();
    // Every advisor is national in scope: frame the whole country beside the dock when one opens (or the council
    // first appears), not when the same advisor is re-shown with new parameters. An advisor restored from a hash
    // that names a view (`at=`) keeps that view: the link wins.
    if (current !== framedFor) {
      framedFor = current;
      if (!hashAt) requestAnimationFrame(() => { if (my === token && app.mode === "advisor") frameNation(app); });
    }
    const main = root.querySelector(".adv-main");
    main.scrollTop = 0;
    dock.scrollTop = 0;
    if (!adv) {
      main.innerHTML = councilHtml();
      main.querySelectorAll(".adv-card").forEach((c) => c.addEventListener("click", () => switchTo(c.dataset.adv)));
      return;
    }
    main.innerHTML = `${titleHtml(adv)}<div class="adv-body"><div class="adv-loading">The ${esc(adv.role.toLowerCase())} is gathering the figures…</div></div>`;
    let mod;
    try {
      [mod] = await Promise.all([adv.load(), ensureData()]);
    } catch (err) {
      console.error(err);
      if (my === token) main.querySelector(".adv-body").innerHTML = `<p class="adv-empty pad">This advisor could not load (${esc(err.message || err)}).</p>`;
      return;
    }
    if (my !== token || app.mode !== "advisor") return;
    const body = main.querySelector(".adv-body");
    // The loading line stays while an advisor that awaits its own files mounts; it is removed once the view is up.
    const loading = body.querySelector(".adv-loading");
    body.replaceChildren(...(loading ? [loading] : []));
    const a = { adv, api: null, cleanup: [], bubbles: [], token: my };
    active = a;
    const ctx = {
      app, data, el: body, link, tip, params: params || {}, advisor: adv,
      on(name, fn) { const off = app.on(name, fn); a.cleanup.push(off); return off; },
      bubbles(id, opts = {}) {
        const b = createBubbles(app, `adv-${adv.id}-${id}`, opts);
        b.handlers = opts;
        a.bubbles.push(b);
        return b;
      },
      setResourceFilter(f) {
        if (!a.savedFilter) { a.savedFilter = { f: app.state.resourceFilter }; a.cleanup.push(() => app.setResourceFilter(a.savedFilter.f)); }
        app.setResourceFilter(f);
      },
      setShowResources(on) {
        if (!a.savedShow) { a.savedShow = { v: app.state.showResources }; a.cleanup.push(() => app.setShowResources(a.savedShow.v)); }
        app.setShowResources(on);
      },
      /** Colour the map with a lens (a lenses.json id, a lens object, or null) while this view is open. The lens the
       *  viewer had is restored on exit, unless they have picked another one themselves since. */
      setLens(ref) {
        if (!a.lensSaved) {
          a.lensSaved = { lens: app.state.lens, ours: new Set() };
          a.cleanup.push(() => {
            const cur = app.state.lens;
            if (cur === a.lensSaved.lens || (cur && !a.lensSaved.ours.has(cur))) return;
            app.setLens(a.lensSaved.lens || null);
          });
        }
        app.setLens(ref);
        if (app.state.lens) a.lensSaved.ours.add(app.state.lens);
      },
      switchTo,
      cleanup: (fn) => a.cleanup.push(fn),
    };
    try {
      a.api = (await mod.mount(ctx)) || {};
    } catch (err) {
      console.error(`advisor "${adv.id}" failed`, err);
      body.insertAdjacentHTML("beforeend", `<p class="adv-empty pad">Something went wrong drawing this advisor.</p>`);
      a.api = {};
    }
    loading?.remove();
    // The view may have been switched away while it awaited its files: undo what it registered.
    if (active !== a) {
      try { a.api?.destroy?.(); } catch (err) { console.error(err); }
      dispose(a);
      return;
    }
    // Map hover → dashboard, only while a view that wants it is open (the app skips hover work without listeners).
    if (a.api.onMapHover && active === a) {
      a.cleanup.push(app.on("hover", (h) => {
        try { a.api.onMapHover(h); } catch (err) { console.error(err); }
      }));
    }
  }

  function titleHtml(adv) {
    return `<div class="adv-title" style="--adv:${adv.color}">
      ${emblem(adv, 64)}
      <div class="adv-titles"><div class="adv-kind">${esc(adv.role)}</div><h2>${esc(adv.name)}</h2><p>${esc(adv.blurb)}</p></div>
    </div>`;
  }

  function councilHtml() {
    return `<div class="adv-title council"><div class="adv-titles"><div class="adv-kind">Your council</div><h2>Advisors</h2>
      <p>Each advisor opens a dashboard on one part of the real ${L().region === "au" ? "country" : "economy"}. Hover anything to see it on the map; hover the map to find it in the charts; click to drill in.</p></div></div>
      ${COUNCIL.map((g) => ({ g, list: g.ids.map((id) => byId.get(id)).filter(Boolean) })).filter((x) => x.list.length).map(({ g, list }) => `<h4 class="adv-council-h">${esc(g.label)}</h4><div class="adv-council">${list.map((a) => `<button type="button" class="adv-card" data-adv="${a.id}" style="--adv:${a.color}">
        ${emblem(a, 48)}<span class="t"><span class="r">${esc(a.role)}</span><b>${esc(a.name)}</b><span class="d">${esc(a.blurb)}</span></span></button>`).join("")}</div>`).join("")}
      ${later.length ? `<h4 class="adv-council-h">Coming in a later milestone</h4><div class="adv-council later">${later.map((a) => `<div class="adv-card later" style="--adv:${a.color}" aria-disabled="true">
        ${emblem(a, 40)}<span class="t"><span class="r">${esc(a.role)}</span><b>${esc(a.name)}</b><span class="d">${esc(laterReason(a.id))}</span></span></div>`).join("")}</div>`
        : avail.length < ADVISORS.length ? `<p class="adv-note pad">More advisors join the council as their data arrives in later milestones.</p>` : ""}
      <p class="adv-note pad">All figures are public data${sourceList()}. Each dashboard lists its sources and caveats at the bottom.</p>`;
  }

  // The publishers in sources.json, for the council's credit line.
  function sourceList() {
    const pubs = [...new Set((app.data.sources || []).map((s) => String(s.publisher || "").replace(/\s*\(.*\)\s*$/, "").trim()).filter(Boolean))];
    return pubs.length ? `: ${esc(pubs.join(", "))}` : "";
  }

  // --- map → dashboard --------------------------------------------------------------------------------------------
  let lastBubble = null;
  canvas?.addEventListener("pointermove", (e) => {
    if (app.mode !== "advisor" || !active || e.pointerType !== "mouse" || e.buttons) return;
    let hit = null, owner = null;
    for (const b of active.bubbles) {
      hit = b.hit(e.clientX, e.clientY);
      if (hit) { owner = b; break; }
    }
    if (hit !== lastBubble) {
      for (const b of active.bubbles) b.setHot(b === owner ? hit.key : null);
      lastBubble = hit;
      link.fromMap(() => {
        owner?.handlers.onHover?.(hit);
        if (!hit) for (const b of active.bubbles) b.handlers.onHover?.(null);
      });
    }
    if (hit && owner.handlers.tip) tip.show(e.clientX, e.clientY, owner.handlers.tip(hit));
    else tip.hide();
  });
  canvas?.addEventListener("pointerleave", () => {
    if (!lastBubble || !active) return;
    link.fromMap(() => { for (const b of active.bubbles) { b.setHot(null); b.handlers.onHover?.(null); } });
    lastBubble = null;
    tip.hide();
  });
  app.on("mapclick", (ev) => {
    if (app.mode !== "advisor" || !active) return false;
    for (const b of active.bubbles) {
      const hit = b.hit(ev.x, ev.y);
      if (hit && b.handlers.onClick) { b.handlers.onClick(hit); return true; }
    }
    return active.api?.onMapClick?.(ev) === true;
  });

  // --- mode -------------------------------------------------------------------------------------------------------
  app.registerMode("advisor", {
    enter(params) {
      // Remember where the camera was when the advisors opened (not on a switch between advisors), to fly back on exit.
      if (!pendingTeardown && !current) prevCam = { x: app.cam.x, y: app.cam.y, scale: app.cam.scale };
      pendingTeardown = false;
      show(params?.id && byId.has(params.id) ? params.id : null, params);
    },
    exit() {
      // A switch between advisors is exit() + enter() in one go: keep the dock and only rebuild its content.
      pendingTeardown = true;
      token++;
      // Closed by the hash (e.g. Back, or a link with only `at=`): the hash has already placed the camera.
      const viaHash = hashDriven;
      queueMicrotask(() => {
        if (!pendingTeardown) return;
        pendingTeardown = false;
        teardownView();
        current = null;
        framedFor = null;
        // Back to the view the advisors were opened from (unless another mode, e.g. the City view, took over).
        const p = prevCam;
        prevCam = null;
        if (p && app.mode == null && !viaHash) {
          const fs = app.cam.fitScale;
          if (fs > 0 && Math.abs(p.scale / fs - 1) < 0.03) app.home();
          else { app.cam.flyTo(p.x, p.y, p.scale, 650); app.requestDraw(); }
        }
        // Leave the left dock alone if another mode has already put its own content there.
        const d = dock, root = d?.querySelector(".adv-root");
        dock = null;
        if (!d || !root) return;
        // Closing with focus inside the dock returns it to the button that opens the advisors.
        if (root.contains(document.activeElement)) (btn?.offsetParent ? btn : document.getElementById("btn-more") || btn)?.focus({ preventScroll: true });
        root.remove();
        d.classList.remove("adv-dock");
        if (!d.children.length) app.ui.undock("left");
      });
    },
    onEscape() {
      if (active?.api?.onEscape?.() === true) return true;
      return false;
    },
  });

  app.hash.register("advisor", {
    get: () => (app.mode === "advisor" ? current || "council" : null),
    set(v) {
      hashDriven = true;
      try {
        if (v) {
          const id = byId.has(v) ? v : null;
          if (app.mode !== "advisor" || (id || "council") !== current) app.setMode("advisor", { id });
        } else if (app.mode === "advisor") app.setMode(null);
      } finally {
        hashDriven = false;
      }
    },
  });

  app.advisors = { list: avail, open: (id, params) => switchTo(id, params), get current() { return current; }, data: () => data, ensureData };
}
