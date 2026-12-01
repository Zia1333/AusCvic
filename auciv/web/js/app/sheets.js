// Phones: the info panel (#city-panel) and the docks (app.ui.dock, e.g. the Advisors) are all bottom sheets of the
// same height, so with two open one would hide the other completely. The most recently opened (or re-filled) one
// is in front, and a row of tabs on top of the sheets names every open one and switches between them.
// Nothing here changes what is open, so the URL hash (state=, city=, advisor=) is untouched by a switch.
//
//   installSheetTabs(app, getDocks)   getDocks() → the dock elements that exist (shown or hidden)
import { esc } from "../format.js";

const PHONE = "(max-width: 700px)";

export function installSheetTabs(app, getDocks) {
  const mq = matchMedia(PHONE);
  const panel = document.getElementById("city-panel");
  if (!panel) return { sync() {} };
  const bar = document.createElement("div");
  bar.id = "sheet-tabs";
  bar.className = "sheet-tabs";
  bar.setAttribute("role", "tablist");
  bar.setAttribute("aria-label", "Open panels");
  bar.hidden = true;
  document.body.appendChild(bar);

  let front = null; // the element in front when more than one sheet is open
  let bound = false;
  let lastSig = "";
  const shown = (el) => !!el && !el.hidden;
  const sheets = () => [...getDocks().filter(shown), ...(shown(panel) ? [panel] : [])];

  function labelOf(el) {
    if (el === panel) {
      const name = panel.querySelector(".cp-name")?.textContent?.trim();
      const kind = panel.dataset.kind === "city" ? "City" : panel.dataset.kind === "state" ? "State" : "Details";
      return { kind, name: name || kind };
    }
    const adv = el.querySelector(".adv-tabs [aria-selected='true'] .sr-only")?.textContent?.trim();
    if (el.querySelector(".adv-root")) return { kind: "Advisor", name: adv || "Council" };
    const lbl = el.getAttribute("aria-label") || "Panel";
    const i = lbl.indexOf(":");
    return i > 0 ? { kind: lbl.slice(0, i).trim(), name: lbl.slice(i + 1).trim() } : { kind: "", name: lbl };
  }

  function bringToFront(el) {
    front = el;
    sync();
  }

  function sync() {
    bindEvents();
    const open = sheets();
    const multi = mq.matches && open.length > 1;
    if (!multi) {
      for (const el of [panel, ...getDocks()]) el.classList.remove("sheet-front", "sheet-back");
      if (!open.includes(front)) front = open[open.length - 1] || null;
      if (!bar.hidden) { bar.hidden = true; bar.innerHTML = ""; lastSig = ""; }
      document.body.classList.remove("sheets-stacked");
      return;
    }
    if (!open.includes(front)) front = open[open.length - 1];
    for (const el of [panel, ...getDocks()]) {
      el.classList.toggle("sheet-front", el === front);
      el.classList.toggle("sheet-back", open.includes(el) && el !== front);
    }
    document.body.classList.add("sheets-stacked");
    const items = open.map((el) => ({ el, ...labelOf(el) }));
    const sig = items.map((t) => `${t.el === front}|${t.kind}|${t.name}`).join("¦");
    bar.hidden = false;
    if (sig === lastSig) return;
    lastSig = sig;
    const hadFocus = bar.contains(document.activeElement);
    bar.innerHTML = items.map((t, i) => `<button type="button" role="tab" class="sheet-tab" data-i="${i}"
      aria-selected="${t.el === front}" tabindex="${t.el === front ? 0 : -1}" title="${esc(`${t.kind ? `${t.kind}: ` : ""}${t.name}`)}">
      ${t.kind ? `<span class="st-kind">${esc(t.kind)}</span>` : ""}<span class="st-name">${esc(t.name)}</span></button>`).join("");
    bar._items = items;
    if (hadFocus) bar.querySelector('[aria-selected="true"]')?.focus();
  }

  bar.addEventListener("click", (e) => {
    const b = e.target.closest(".sheet-tab");
    const it = b && bar._items?.[+b.dataset.i];
    if (it) bringToFront(it.el);
  });
  bar.addEventListener("keydown", (e) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    const tabs = [...bar.querySelectorAll(".sheet-tab")];
    let i = tabs.indexOf(document.activeElement);
    if (i < 0) return;
    i = e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : (i + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
    e.preventDefault();
    bringToFront(bar._items[i].el);
    bar.querySelector('[aria-selected="true"]')?.focus();
  });

  // A sheet that opens comes to the front.
  const seen = new WeakMap();
  const onAttr = () => {
    for (const el of [panel, ...getDocks()]) {
      const now = shown(el);
      if (now && !seen.get(el)) front = el;
      seen.set(el, now);
    }
    sync();
  };
  const mo = new MutationObserver(onAttr);
  mo.observe(panel, { attributes: true, attributeFilter: ["hidden"] });
  // Labels (an advisor's selected tab, the panel's title) change while the sheets stay open: refresh the tabs only.
  const labels = new MutationObserver(() => { if (!bar.hidden) sync(); });
  labels.observe(panel, { childList: true });
  const watched = new WeakSet();
  function watchDocks() {
    for (const d of getDocks()) {
      if (watched.has(d)) continue;
      watched.add(d);
      mo.observe(d, { attributes: true, attributeFilter: ["hidden"] });
      labels.observe(d, { attributes: true, subtree: true, attributeFilter: ["aria-selected", "aria-label"] });
    }
  }
  // A new selection (city or state) brings the panel forward; opening or switching a mode's dock brings that forward.
  // app.on exists once main.js has finished building the app, so bind on first use.
  function bindEvents() {
    watchDocks();
    if (bound || typeof app.on !== "function") return;
    bound = true;
    app.on("select", (sel) => {
      if (sel && shown(panel)) front = panel;
      queueMicrotask(sync);
    });
    app.on("mode", ({ name }) => {
      // The mode's dock is filled after this event: bring the dock forward once it is.
      requestAnimationFrame(() => {
        if (name) {
          const d = getDocks().filter(shown).pop();
          if (d) front = d;
        }
        lastSig = "";
        sync();
      });
    });
  }
  mq.addEventListener?.("change", sync);
  return { sync: onAttr };
}
