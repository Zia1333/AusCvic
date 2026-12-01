// Map-art extension: tile improvements (Interstates and major highways, railroads, ports, airports),
// military forts and restricted ground, wonders and protected land, and freight trade routes, each as a static layer
// drawn into the cached map (nothing animates; an idle map draws no frames), with a switch in the "Map" menu.
//
// Data: infrastructure.json, military.json, wonders.json and trade.json (loaded eagerly by main.js right after the
// first frame; app.loadData returns the same promise). A switch appears in the Map menu only once its file has
// loaded: a missing file (null, e.g. every one of them in the AU build until M3/M4) leaves its layers off and no
// switch. Defaults: roads, rail, ports & airports, military and wonders on (roads, rail and hubs only from the region
// view in: see each layer's minRpx), trade routes off.
import { createModel } from "./model.js";
import { makeLayers } from "./layers.js";
import { tips } from "./tips.js";
import { L } from "../../app/locale.js";

// file: the optional data file the switch needs (docs/DATA_CONTRACTS.md, "Optional map-layer files").
// au*: the AU wording (DATA_CONTRACTS.md "AU M4"); has(model): the switch shows only when its layer has something to
// draw (AU infrastructure.json may carry `roads: []` and `rail: []`).
// AU trade.json may hold air passenger routes (unit "passengers", every route by air) instead of freight flows.
export const airPassengers = (m) => {
  const t = m?.data?.trade;
  return !!t && (t.unit === "passengers" || ((t.routes || []).length > 0 && t.routes.every((r) => r.top_mode === "air")));
};
const TOGGLES = [
  { id: "roads", file: "infrastructure", label: "Roads", auLabel: "Key freight routes (road)", icon: "t-road", def: true, title: "Interstates and major highways (Natural Earth, as map art)", auTitle: "National Key Freight Routes, road, drawn on hex links (no volumes)", layers: ["roads"], has: (m) => m.net?.counts.roads > 0 },
  { id: "rail", file: "infrastructure", label: "Railroads", auLabel: "Key freight routes (rail)", icon: "t-rail", def: true, title: "Main and secondary rail lines (Natural Earth, as map art)", auTitle: "National Key Freight Routes, rail, drawn on hex links (no volumes)", layers: ["rail"], has: (m) => m.net?.counts.rail > 0 },
  { id: "hubs", file: "infrastructure", label: "Ports & airports", icon: "d-harbor", def: true, title: "USACE principal ports by tonnage, FAA primary and cargo airports", auTitle: "Major seaports (not ranked: port tonnage is not openly published) and airports by passenger movements, sized by class", layers: ["hubs"], has: (m) => m.ports.length + m.airports.length > 0 },
  { id: "military", file: "military", label: "Military", auLabel: "Defence bases", icon: "m-army", auIcon: "m-base", def: true, title: "DoD installations as forts, the largest ranges as restricted ground", auTitle: "Major bases named by the Department of Defence, by service only", layers: ["forts", "restricted", "plates"], has: (m) => m.installations.length + m.ranges.length > 0 },
  { id: "wonders", file: "wonders", label: "Wonders", icon: "w-landmark", def: true, title: "Most-visited parks, top research universities and curated landmarks", auTitle: "UNESCO World Heritage properties", layers: ["wonders", "reef", "protected", "plates"] },
  { id: "trade", file: "trade", label: "Trade routes", auLabel: (m) => m.data.trade?.title || (airPassengers(m) ? "Major air passenger routes" : "Freight routes"), icon: "t-trade", auIcon: (m) => (airPassengers(m) ? "t-airport" : "t-trade"), def: false, title: "The 40 largest freight flows between states (FAF5 estimates)",
    auTitle: (m) => (airPassengers(m) ? "City pairs with the most air passengers a year (arcs between airports)" : "The largest freight flows by volume (lines are a drawing aid)"), layers: ["trade"], has: (m) => m.routes.length > 0 },
];

export function install(app) {
  const model = createModel(app.w);
  const on = Object.fromEntries(TOGGLES.map((t) => [t.id, t.def]));
  const layers = makeLayers(model, on, { tips, app });
  for (const l of layers) app.registerStaticLayer(l);

  const au = () => L().region === "au";
  const val = (v) => (typeof v === "function" ? v(model) : v);
  const addToggle = (t) => app.ui.addMapToggle({
    id: t.id, label: (au() && val(t.auLabel)) || t.label, icon: (au() && val(t.auIcon)) || t.icon,
    title: (au() && val(t.auTitle)) || t.title, default: t.def,
    get: () => on[t.id],
    set: (v) => {
      on[t.id] = !!v;
      app.requestDraw();
    },
  });

  const apply = (name, data) => {
    model.setData(name, data);
    app.requestDraw();
    return data;
  };
  const files = [...new Set(TOGGLES.map((t) => t.file))];
  const loads = files.map((name) => (app.data[name] !== undefined ? Promise.resolve(apply(name, app.data[name]))
    : app.loadData(name).then((d) => apply(name, d), (err) => { console.warn(`map layers: ${name} failed to load`, err); return null; })));
  // Switches in their fixed order, once every file has answered; only those whose file exists.
  Promise.all(loads).then((data) => {
    const have = new Set(files.filter((_, k) => data[k]));
    for (const t of TOGGLES) if (have.has(t.file) && (!t.has || t.has(model))) addToggle(t);
  });

  // An open Defence cluster closes on Esc, on a click in its own hex (between its bases), or on a click anywhere else
  // (which then goes on to do its usual thing).
  const redraw = () => { app.invalidate?.(); app.requestDraw(); };
  app.on?.("escape", () => {
    if (!model.closeClusters()) return false;
    redraw();
    return true;
  });
  app.on?.("mapclick", (ev) => {
    if (!model.expanded.size) return false;
    const own = ev?.cell != null && ev.cell >= 0 ? model.openClusterAt(ev.cell) : null;
    model.closeClusters();
    redraw();
    return !!own; // a click in the open cluster's hex only closes it; elsewhere the click carries on
  });

  // For debugging and the gallery: the model and switches.
  app.mapArt = { model, on, layers };
}
