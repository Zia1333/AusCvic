import { esc } from "../format.js";
import { icon, glyph } from "./icon.js";
import { statDefs, fmtStat } from "./yieldReport.js";

// The national stats are buttons: each opens its report (ui/yieldReport.js, wired in main.js).
export function renderTopbar(nation) {
  const items = statDefs(nation).map((d) => {
    const ic = d.yield ? glyph(d.yield, 17) : icon(d.iconId, d.emoji, { size: 17 });
    const value = fmtStat(d, d.value);
    const tip = `${d.name}: ${d.description} Click for the report.`;
    return `<button type="button" class="yield" data-report="${esc(d.key)}" aria-expanded="false" aria-haspopup="dialog" aria-controls="yield-report"
      title="${esc(tip)}" aria-label="${esc(d.name)}: ${esc(value)}. Open the report">
      <span class="ico" style="color:${esc(d.color)}">${ic}</span><span style="color:${esc(d.color)}">${esc(value)}</span><span class="caret" aria-hidden="true"></span></button>`;
  });
  const el = document.getElementById("yields");
  el.innerHTML = items.join("");
  // When the bar is too narrow for every yield (narrow desktops and phones), the row scrolls on its own; a fade on
  // the right edge shows there is more.
  // The fade goes once the row is scrolled to its end (the last stat is then whole).
  const check = () => el.classList.toggle("clipped", el.scrollWidth > el.clientWidth + 1 && el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
  if (typeof ResizeObserver === "function") new ResizeObserver(check).observe(el);
  el.addEventListener("scroll", check, { passive: true });
  check();
  installMoreMenu(document.getElementById("topbar"));
  document.getElementById("turn").innerHTML = `Turn <b>${esc(nation.year ?? "")}</b> · ${esc(nation.vintage || "")}`;
}

// Phones: Advisors, Share, Help and the Almanac move into a "More" menu at the right end of the bar, so the bar fits
// a 390 px screen without scrolling sideways (the yields row scrolls on its own). On wider screens the toggle is
// hidden by CSS and the buttons sit in the bar as before. Extension buttons added later land in the same host.
function installMoreMenu(bar) {
  const host = bar?.querySelector(".tb-buttons");
  if (!host || bar.querySelector(".tb-more")) return;
  if (!host.id) host.id = "tb-buttons";
  const more = document.createElement("button");
  more.type = "button";
  more.id = "btn-more";
  more.className = "btn tb-more";
  more.setAttribute("aria-haspopup", "true");
  more.setAttribute("aria-expanded", "false");
  more.setAttribute("aria-controls", host.id);
  more.setAttribute("aria-label", "More: Advisors, Share, Help, Almanac");
  more.title = "More";
  more.innerHTML = `<svg class="icon" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="5" cy="12" r="2.2" fill="currentColor"/><circle cx="12" cy="12" r="2.2" fill="currentColor"/><circle cx="19" cy="12" r="2.2" fill="currentColor"/></svg><span class="dot" aria-hidden="true"></span>`;
  host.after(more);
  const items = () => [...host.querySelectorAll("button")].filter((b) => b.offsetParent !== null);
  const isOpen = () => bar.classList.contains("menu-open");
  function setOpen(on, focus = false) {
    if (on === isOpen()) return;
    bar.classList.toggle("menu-open", on);
    more.setAttribute("aria-expanded", String(on));
    if (on && focus) items()[0]?.focus();
    if (!on && focus) more.focus();
  }
  more.addEventListener("click", () => setOpen(!isOpen(), true));
  // Close before the chosen button acts (capture phase), so a popover it opens (Share) is placed against the
  // visible "More" button rather than the menu that is about to disappear.
  host.addEventListener("click", (e) => { if (isOpen() && e.target.closest("button")) setOpen(false); }, true);
  host.addEventListener("keydown", (e) => {
    if (!isOpen()) return;
    const list = items();
    let i = list.indexOf(document.activeElement);
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setOpen(false, true); return; }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    i = e.key === "Home" ? 0 : e.key === "End" ? list.length - 1 : (i + (e.key === "ArrowDown" ? 1 : -1) + list.length) % list.length;
    list[i]?.focus();
  });
  document.addEventListener("pointerdown", (e) => {
    if (isOpen() && !host.contains(e.target) && !more.contains(e.target)) setOpen(false);
  }, true);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && isOpen()) { e.preventDefault(); e.stopImmediatePropagation(); setOpen(false, true); }
  }, true);
  addEventListener("resize", () => { if (isOpen() && more.offsetParent === null) setOpen(false); });
}
