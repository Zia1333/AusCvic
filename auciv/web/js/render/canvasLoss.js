// Canvas 2D context loss: detection and a single notification channel.
//
// Chrome can drop a 2D canvas's backing store (GPU process reset, memory pressure across many tabs, a page coming
// back from the back/forward cache). The canvas fires `contextlost`, and later `contextrestored` with a blank
// bitmap. Our offscreen layers (the static map cache, the sprite caches, the minimap thumbnail) would then blit
// nothing for ever, leaving a map of plain ocean. Every canvas the renderer keeps is passed through watchCanvas();
// main.js subscribes with onCanvasLoss() and rebuilds the caches and redraws.
//
//   watchCanvas(cv) → cv           listen for contextlost / contextrestored on cv (HTMLCanvasElement or OffscreenCanvas)
//   newCanvas(w, h) → canvas       a watched canvas element (OffscreenCanvas without a DOM)
//   onCanvasLoss(fn) → unsubscribe fn({lost, restored}) once per burst of events (many canvases go at once)
//   isLost(cvOrCtx) → boolean      ctx.isContextLost() where the browser has it, else false
//   lossCount() → number           events seen so far (for tests and app.perf)

const subs = new Set();
let pending = null; // {lost, restored} counts of the burst being collected
let count = 0;

function onEvent(e) {
  count++;
  if (!pending) {
    pending = { lost: 0, restored: 0 };
    // A timer, not requestAnimationFrame: frames never fire in a background tab, and the caches should be dropped
    // (freeing their memory) whether or not the page is visible.
    setTimeout(flush, 0);
  }
  if (e.type === "contextlost") pending.lost++;
  else pending.restored++;
}

function flush() {
  const p = pending;
  pending = null;
  for (const fn of [...subs]) {
    try {
      fn(p);
    } catch (err) {
      console.warn("canvas loss handler failed", err);
    }
  }
}

export function watchCanvas(cv) {
  if (cv && typeof cv.addEventListener === "function") {
    cv.addEventListener("contextlost", onEvent);
    cv.addEventListener("contextrestored", onEvent);
  }
  return cv;
}

export function newCanvas(w, h) {
  let cv;
  if (typeof document !== "undefined") {
    cv = document.createElement("canvas");
    cv.width = w;
    cv.height = h;
  } else {
    cv = new OffscreenCanvas(w, h);
  }
  return watchCanvas(cv);
}

export function onCanvasLoss(fn) {
  subs.add(fn);
  return () => subs.delete(fn);
}

export function isLost(cvOrCtx) {
  if (!cvOrCtx) return false;
  try {
    const c = typeof cvOrCtx.getContext === "function" ? cvOrCtx.getContext("2d") : cvOrCtx;
    return !!(c && typeof c.isContextLost === "function" && c.isContextLost());
  } catch {
    return false;
  }
}

export const lossCount = () => count;
