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
const TOGGLES = [
  { id: "roads", file: "infrastructure", label: "Roads", icon: "t-road", def: true, title: "Interstates and major highways (Natural Earth, as map art)", auTitle: "Key freight routes, road (National Key Freight Routes Map 2022; no volumes)", layers: ["roads"] },
  { id: "rail", file: "infrastructure", label: "Railroads", icon: "t-rail", def: true, title: "Main and secondary rail lines (Natural Earth, as map art)", auLabel: "Rail", auTitle: "Key freight routes, rail (National Key Freight Routes Map 2022; no volumes)", layers: ["rail"] },
  { id: "hubs", file: "infrastructure", label: "Ports & airports", icon: "d-harbor", def: true, title: "USACE principal ports by tonnage, FAA primary and cargo airports", auTitle: "Major seaports (Key Freight Routes Map) and airports by passenger movements (BITRE)", layers: ["hubs"] },
  { id: "military", file: "military", label: "Military", auLabel: "Defence bases", icon: "m-army", def: true, title: "DoD installations as forts, the largest ranges as restricted ground", auTitle: "Defence bases named in the Base induction directory (positions ≈)", layers: ["forts", "restricted", "plates"] },
  { id: "wonders", file: "wonders", label: "Wonders", icon: "w-landmark", def: true, title: "Most-visited parks, top research universities and curated landmarks", auTitle: "UNESCO World Heritage properties", layers: ["wonders", "protected", "plates"] },
  { id: "trade", file: "trade", label: "Trade routes", auLabel: "Air routes", icon: "t-trade", def: false, title: "The 40 largest freight flows between states (FAF5 estimates)", auTitle: "Major air passenger routes (BITRE 2023–24): passengers, not freight", layers: ["trade"] },
];

export function install(app) {
  const model = createModel(app.w);
  const on = Object.fromEntries(TOGGLES.map((t) => [t.id, t.def]));
  const layers = makeLayers(model, on, { tips, app });
  for (const l of layers) app.registerStaticLayer(l);

  const addToggle = (t) => app.ui.addMapToggle({
    id: t.id, label: (L().region === "au" && t.auLabel) || t.label, icon: t.icon, title: (L().region === "au" && t.auTitle) || t.title, default: t.def,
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
    for (const t of TOGGLES) if (have.has(t.file)) addToggle(t);
  });

  // For debugging and the gallery: the model and switches.
  app.mapArt = { model, on, layers };
}
