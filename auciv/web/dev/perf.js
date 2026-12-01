// Dev-only performance probes for the running map (docs/PERFORMANCE.md). Not loaded by the app; from the console of
// an open map tab:
//
//   const p = await import("/dev/perf.js");
//   await p.frames()            // pan + wheel-zoom at national, state and city zoom; rAF and draw timings
//   await p.frames({ lens: "income" })
//   p.load()                    // bytes per file this page has fetched so far, eager vs after first frame
//
// The tab must stay in the foreground while frames() runs (rAF stops in a background tab).
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const q = (arr, p) => (arr.length ? Math.round(arr[Math.min(arr.length - 1, Math.floor(arr.length * p))] * 10) / 10 : null);

/** Pan and zoom at three zoom levels with every map layer and resources on; returns one row per run. */
export async function frames({ lens = null, city = "1GSYD", log = true } = {}) {
  const a = window.__app, cam = a.cam;
  if (!a) throw new Error("open the map first (window.__app)");
  if (a.mapArt) for (const k in a.mapArt.on) a.mapArt.on[k] = true;
  a.state.showResources = !!a.w.resources?.count;
  location.hash = `${lens ? `lens=${lens}&` : ""}res=1`;
  await sleep(300);
  a.invalidate();
  const c = a.cityById.get(city) || a.data.cities[0];
  const cx = a.w.grid.cx(c.cell), cy = a.w.grid.cy(c.cell);

  async function measure(label, run, ms) {
    const ts = [];
    let stop = false;
    a.perf.static.length = 0;
    a.perf.frame.length = 0;
    const tick = (t) => { ts.push(t); if (!stop) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    await run();
    await sleep(ms);
    stop = true;
    cam.pan.x = cam.pan.y = 0;
    await sleep(100);
    const d = ts.slice(1).map((t, i) => t - ts[i]).sort((x, y) => x - y);
    const st = a.perf.static.slice().sort((x, y) => x - y), fr = a.perf.frame.slice().sort((x, y) => x - y);
    return {
      label, frames: d.length, p50: q(d, 0.5), p95: q(d, 0.95), max: q(d, 1), over50: d.filter((x) => x > 50).length,
      staticN: st.length, staticP50: q(st, 0.5), staticMax: q(st, 1), drawP50: q(fr, 0.5), drawP95: q(fr, 0.95), drawMax: q(fr, 1),
    };
  }

  const out = [];
  const views = [["national", cam.fitScale, null, null], ["state", 1.0, cx - 300, cy - 200], ["city", 4.0, cx, cy]];
  for (const [name, s, x, y] of views) {
    cam.stop();
    cam.scale = s;
    if (x != null) { cam.x = x; cam.y = y; }
    a.requestDraw();
    await sleep(1500);
    out.push(await measure(`${name} pan`, async () => { cam.pan.x = 900; a.requestDraw(); }, 2500));
    await sleep(800);
    out.push(await measure(`${name} pan diag`, async () => { cam.pan.x = -700; cam.pan.y = 500; a.requestDraw(); }, 2000));
    await sleep(800);
    out.push(await measure(`${name} zoom`, async () => {
      for (const f of [1, 1, 1, 1, -1, -1, -1, -1]) {
        cam.zoomBy(cam.w / 2, cam.h / 2, Math.exp(0.22 * f));
        a.requestDraw();
        await sleep(250);
      }
    }, 800));
    await sleep(800);
  }
  if (log) console.table(out);
  return out;
}

/** Bytes fetched by this page so far (encoded body), split at the first map frame. */
export function load() {
  const nav = performance.getEntriesByType("navigation")[0];
  const res = performance.getEntriesByType("resource");
  const mark = performance.getEntriesByName("auciv:first-frame")[0]?.startTime ?? Infinity;
  const rows = res.map((e) => ({ file: e.name.replace(location.origin, ""), kB: Math.round(e.encodedBodySize / 1000), start: Math.round(e.startTime), end: Math.round(e.responseEnd) }));
  const sum = (rs) => Math.round(rs.reduce((s, r) => s + r.kB, 0));
  return {
    firstFrameMs: Number.isFinite(mark) ? Math.round(mark) : null,
    beforeFirstFrameKB: sum(rows.filter((r) => r.start < mark)) + Math.round((nav?.encodedBodySize || 0) / 1000),
    afterFirstFrameKB: sum(rows.filter((r) => r.start >= mark)),
    data: rows.filter((r) => r.file.includes("/data/")),
  };
}

/** SHA-256 of the map canvas pixels once the view has settled: compare before/after a perf change at fixed #at= views
 *  (rendering must not change). Wait for the map layers and banners to finish loading before calling. */
export async function pixels() {
  const a = window.__app;
  await sleep(300);
  while (a.cam.moving) await sleep(100);
  await sleep(300);
  a.invalidate();
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const cv = document.getElementById("map");
  const data = cv.getContext("2d").getImageData(0, 0, cv.width, cv.height).data;
  const buf = await crypto.subtle.digest("SHA-256", data);
  return { size: `${cv.width}x${cv.height}`, sha: [...new Uint8Array(buf)].slice(0, 8).map((b) => b.toString(16).padStart(2, "0")).join("") };
}

/** One wheel notch at a time with a pause between (the idle sprite warm-up gets to run, as for a person reading the
 *  map): the static re-render each notch costs once the zoom settles. Returns ms per notch, in then out. */
export async function notches({ city = "1GSYD", n = 4, pause = 2500 } = {}) {
  const a = window.__app, cam = a.cam;
  const c = a.cityById.get(city) || a.data.cities[0];
  cam.stop();
  cam.scale = 0.8;
  cam.x = a.w.grid.cx(c.cell);
  cam.y = a.w.grid.cy(c.cell);
  a.requestDraw();
  await sleep(pause);
  const out = [];
  for (const f of [...Array(n).fill(1), ...Array(n).fill(-1)]) {
    a.perf.static.length = 0;
    cam.zoomBy(cam.w / 2, cam.h / 2, Math.exp(0.22 * f));
    a.requestDraw();
    await sleep(pause);
    out.push(Math.round(Math.max(0, ...a.perf.static)));
  }
  return out;
}

/** SHA-256 prefixes of drawStatic() renders at fixed views (cold caches, then again after rendering a nearby zoom
 *  first so stamp plans and sprites are reused): a deterministic before/after check for renderer changes. */
export async function staticHashes() {
  const M = await import("../js/render/map.js");
  const a = window.__app;
  if (a.mapArt) for (const k in a.mapArt.on) a.mapArt.on[k] = true;
  await sleep(1500); // map-layer data
  const c = a.cityById.get("1GSYD");
  const cx = a.w.grid.cx(c.cell), cy = a.w.grid.cy(c.cell);
  const cv = document.createElement("canvas");
  const ctx = cv.getContext("2d", { willReadFrequently: true });
  const render = (s, x, y, lens = null) => {
    const cssW = 900, cssH = 600, dpr = 2;
    cv.width = cssW * dpr;
    cv.height = cssH * dpr;
    const hw = cssW / 2 / s, hh = cssH / 2 / s;
    M.drawStatic(ctx, { x0: x - hw, y0: y - hh, x1: x + hw, y1: y + hh, s, dpr, cssW, cssH }, a.w, {
      lens, showResources: true, selectedCity: null, hits: {}, layers: a.mapArt?.layers || [], app: a,
    });
  };
  const hash = async () => {
    const buf = await crypto.subtle.digest("SHA-256", ctx.getImageData(0, 0, cv.width, cv.height).data);
    return [...new Uint8Array(buf)].slice(0, 3).map((b) => b.toString(16).padStart(2, "0")).join("");
  };
  const views = [["national", a.cam.fitScale * 1.6, 2576, 2178], ["state", 1, cx - 300, cy - 200], ["metro", 2, cx, cy], ["city", 4, cx, cy]];
  const out = {};
  for (const [name, s, x, y] of views) {
    M.resetRenderCaches();
    render(s, x, y);
    const cold = await hash();
    M.resetRenderCaches();
    render(s * 1.03, x, y); // a nearby zoom first (same sprite bucket): plans and sprites are reused
    render(s, x, y);
    out[name] = `${cold}/${await hash()}`;
  }
  a.recoverCanvases();
  return out;
}
