// Keyboard & mouse cheat-sheet.
import { icon } from "../ui/icon.js";

const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || "");
const MOD = isMac ? "⌘" : "Ctrl";
// Written next to index.html by `python -m pipeline package` (pipeline/package.py, SOURCE_ZIP).
const SOURCE_ZIP = "auciv-source.zip";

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
      by Andrej Karpathy, used under the MIT licence. It is not affiliated with or endorsed by him, any game publisher
      or any data publisher. Data is adapted from public sources, provided as is and may contain errors; it is not advice.
      <span class="help-src">Source code: ${SOURCE_ZIP} (in deployed builds; MIT, run it with uv, see its README).</span></p>`;
  // The source zip is made by `pipeline package` for the deployed site; a local dev server has none. Show it as a
  // download link only once a HEAD request finds it, so there is never a dead link.
  fetch(SOURCE_ZIP, { method: "HEAD", cache: "no-store" })
    .then((r) => {
      if (!r.ok) return;
      const src = card.querySelector(".help-src");
      if (src) src.innerHTML = `Source code: <a href="${SOURCE_ZIP}" download>${SOURCE_ZIP}</a> (MIT; run it with uv, see its README).`;
    })
    .catch(() => {});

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
    // Keep focus inside the card: the close button and the footer links.
    const f = [...card.querySelectorAll("button, a[href]")];
    if (!f.length) return;
    const i = f.indexOf(document.activeElement);
    const at = e.shiftKey ? (i <= 0 ? f.length - 1 : i - 1) : (i < 0 || i === f.length - 1 ? 0 : i + 1);
    e.preventDefault();
    f[at].focus();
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
