// Keyboard & mouse cheat-sheet.
import { icon } from "../ui/icon.js";

const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || "");
const MOD = isMac ? "⌘" : "Ctrl";

// has: {cities, lenses, resources}: rows for features the data build lacks are left out (AU before M1–M3).
const rows = (has) => [
  ["Move", [
    [["Drag", "←↑→↓", "WASD"], "Pan the map"],
    [["Scroll", "+", "–"], "Zoom in and out"],
    [["Double-click"], "Zoom in on a spot"],
    [["Two fingers"], "Pinch to zoom, drag to pan (touch)"],
    [["Minimap"], "Click or drag to jump"],
  ]],
  ["Explore", [
    has.cities && [["Click city"], "Open the city screen"],
    [["Click land"], `Open that ${has.stateNoun}`],
    [["/", `${MOD} K`], has.cities ? "Search cities and states" : `Search ${has.statesNoun}`],
    has.lenses && [["L", "Shift L"], "Next / previous lens"],
    has.lenses && [["Legend"], "Hover or drag the scale to show only that range"],
    has.resources && [["R"], "Show or hide resources"],
  ].filter(Boolean)],
  ["Panels", [
    [["?"], "This help"],
    [["Esc"], "Close help, search, Almanac, then the panel"],
  ]],
];

/** opts: {cities, lenses, resources (booleans: the data build has them), stateNoun, statesNoun} */
export function initHelp(opts = {}) {
  const has = { cities: true, lenses: true, resources: true, stateNoun: "state", statesNoun: "states", ...opts };
  const modal = document.getElementById("help");
  if (!modal) return { open() {}, close() {}, get isOpen() { return false; } };
  const card = modal.querySelector(".help-card");
  let restore = null;
  card.innerHTML = `
    <button class="icon-btn help-close" data-close aria-label="Close help">${icon("close", "✕", { size: 13 })}</button>
    <h2 id="help-title">${icon("help", "?", { size: 22 })}<span>Controls</span></h2>
    <div class="help-cols">${rows(has).map(([title, list]) => `
      <section><h3>${title}</h3>${list.map(([keys, what]) => `
        <div class="help-row"><span class="keys">${keys.map((k) => `<kbd>${k}</kbd>`).join("")}</span><span>${what}</span></div>`).join("")}
      </section>`).join("")}</div>
    <p class="help-foot">Every number traces back to public data: open the <b>Almanac</b> for sources.
      The link in the address bar always reopens this exact view.
      auciv is an Australian fork of <a href="https://karpathy.ai/usaciv/" target="_blank" rel="noopener">usaciv</a>
      by Andrej Karpathy, used under the MIT licence.
      Source code: <a href="usaciv-source.zip" download>usaciv-source.zip</a> (MIT; run it with uv, see its README).</p>`;

  const close = () => {
    if (modal.hidden) return;
    modal.hidden = true;
    if (restore && document.contains(restore)) restore.focus();
    restore = null;
  };
  modal.addEventListener("click", (e) => {
    if (e.target === modal || e.target.closest("[data-close]")) close();
  });
  modal.addEventListener("keydown", (e) => {
    if (e.key !== "Tab") return;
    e.preventDefault(); // the only focusable control is the close button
    card.querySelector("[data-close]").focus();
  });

  return {
    open() {
      if (!modal.hidden) return;
      restore = document.activeElement;
      modal.hidden = false;
      card.querySelector("[data-close]").focus();
    },
    close,
    toggle() { modal.hidden ? this.open() : close(); },
    get isOpen() { return !modal.hidden; },
  };
}
