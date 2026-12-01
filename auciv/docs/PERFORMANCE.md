# auciv performance: budgets and how to measure

Owner: au-map-renderer. Measured for the M4 release on `map/m4-perf` (from `qa/m4` b03769f), on Chrome desktop
(MacBook, 1792×910 css px at dpr 2, 120 Hz) with no CPU throttling. Other tabs shared the renderer process, so single
frame maxima are noisy: compare medians and repeat a run before trusting one spike.

## Budgets

| What | Budget | Now | Guard |
|---|---|---|---|
| Data awaited before the first map frame | ≤ 3.0 MB raw, ≤ 350 kB gzip | 2.61 MB raw, 295 kB gzip | `tests/test_web_perf.py` |
| Map-layer data fetched right after the first frame (`EAGER_DATA`) | ≤ 300 kB raw | 133 kB raw, 27 kB gzip | `tests/test_web_perf.py` |
| JS modules before the first frame (static imports of main.js + snapshot.js) | ≤ 900 kB raw, ≤ 300 kB gzip | 39 modules, 785 kB raw, 267 kB gzip | `tests/test_web_perf.py` |
| `index.html` preloads exactly that data and those modules | exact match | 7 data + 39 modules | `tests/test_web_perf.py` |
| First map frame, desktop, local | ≤ 300 ms | ~140 ms | `dev/perf.js load()` |
| First map frame, Fast-4G-like (9 Mbps, 150 ms per request), gzip | ≤ 2.0 s | ~1.85 s (HTTP/1.1 proxy) | manual |
| Pan frame (`app.perf.frame` while panning: a blit, plus a re-render when the view runs off the cache) | p95 ≤ 8 ms | 0.8–7 ms | `dev/perf.js frames()` |
| Zoom-animation frame (`app.perf.frame` during wheel zoom; includes the re-render when a zoom settles or passes 2×), first visits to a new zoom level exempt (see Hotspots) | p95 ≤ 35 ms | 9–32 ms | `dev/perf.js frames()` |
| Static re-render, zoom already visited (`app.perf.static`) | p50 ≤ 50 ms | p50 3–43 ms, max 60 ms | `dev/perf.js frames()` |
| Static re-render, first visit to a zoom (cold sprites) | ≤ 150 ms | 60–120 ms, rare spikes to ~200 ms | `app.perf.slowStatic` |
| Any single frame | ≤ 250 ms | met except under contention | `app.perf.slow` |
| Phone (390 px): opening a sheet or City View | no frame > 100 ms on desktop CPU | 42–83 ms | manual |

Budgets that are not guarded by a test are checked by hand before a release with the probes below.

## Load (first visit)

Files fetched before the first map frame, raw / gzip -9:

| File | Raw | Gzip | When |
|---|---|---|---|
| world.json | 602 kB | 94 kB | before first frame |
| lenses.json | 1,311 kB | 76 kB | before first frame |
| sources.json | 407 kB | 70 kB | before first frame (setLocale reads which optional files exist from it) |
| cities.json | 133 kB | 24 kB | before first frame |
| resources.json | 116 kB | 13 kB | before first frame |
| states.json | 31 kB | 7 kB | before first frame |
| nation.json | 6 kB | 3 kB | before first frame |
| infrastructure, military, wonders, trade | 133 kB | 27 kB | right after the first frame (`EAGER_DATA`) |
| counties.json | 205 kB | 73 kB | lazy: City View member table, advisors |
| districts.json | 186 kB | 42 kB | lazy: City View Districts tab, advisors |
| citizens.json | 101 kB | 17 kB | lazy: advisors |
| JS (62 modules incl. extensions) + CSS | ~1.37 MB | ~0.4 MB | 39 modules before the first frame, extensions after |

First load transfers 4.1 MB uncompressed (0.79 MB with gzip). `pipeline serve` does **not** compress
(SimpleHTTPRequestHandler); the static host must gzip or brotli `.json`, `.js` and `.css`: lenses.json alone shrinks
17×. GitHub Pages, Netlify and Cloudflare Pages all do this by default.

First map frame (`performance.mark("auciv:first-frame")`, median of 3–5 loads, 1440×900 iframe):

| Network | Before (b03769f) | After |
|---|---|---|
| local, no throttling | ~140 ms | ~140–160 ms (noise) |
| 9 Mbps / 150 ms per request, no compression | 4.45 s | 3.54 s |
| 9 Mbps / 150 ms per request, gzip | 2.03 s | 1.85 s |

The throttled numbers come from a small reverse proxy (stdlib Python) that adds 150 ms to every request and shares a
9 Mbps pipe; Chrome speaks HTTP/1.1 to it, so at most 6 requests are in flight. On an HTTP/2 host the 46 preloads go
out at once and the gzip case should land near 1 s.

What changed: `index.html` now preloads the seven data files the first frame awaits and `modulepreload`s the 39
modules main.js imports statically. Before, data was requested only after the whole import graph had been fetched one
level per round trip and evaluated (~1.4 s into the throttled load); now it starts while the HTML parses (~0.17 s).

Known costs left:
- **lenses.json (1.3 MB raw) and sources.json (0.4 MB raw) block the first frame.** Uncompressed that is about 1.5 s on
  Fast 4G; gzipped it is ~150 kB. Making them lazy would need the lens dock, search, Almanac and setLocale to accept
  late data (UI files, au-ui-panels). Not worth it once the host compresses.
- **Request count.** 39 modules before the first frame and 23 extension modules after. Without a build step this
  stays; HTTP/2 hides most of it.
- `?fixture=` dev loads still preload `data/*.json` and Chrome warns that the preloads went unused. Dev only.

## Frame rate

The map draws in two layers (render/map.js): a static cache (tiles, glyphs, rivers, borders, cities, map layers,
resources, state names) rendered offscreen with a 160 css px margin, and per-frame banners, hover and selection on top.
Panning blits the cache and re-renders it only when the view runs off its edge (leading in the pan direction); zooming
blits it scaled and re-renders when the zoom settles or a zoom-in passes 2×.

Measured with `dev/perf.js frames()`: keyboard-speed pans (900 css px/s, and a diagonal) and four wheel notches in and
out at national, state (Sydney region, 1 css px/km) and city zoom (4 css px/km), every map layer, trade routes and
resources on, terrain view. "Draw p95" is every frame main.js draws: while panning that is almost always a blit of
the cache, so pans meet the 8 ms budget; while zooming it includes the static re-render that lands when a zoom settles
or a zoom-in passes 2×, so zoom has its own 35 ms budget.

| Run (warm caches) | rAF p50 | rAF max | draw p95 (`app.perf.frame`) | static re-render p50 / max |
|---|---|---|---|---|
| national pan | 8.3 ms | 25–42 ms | 2–4 ms (QA: 0.8–2.4 across pans) | 17–22 / 20–24 ms |
| national zoom | 8.3 ms | 32–51 ms | 19–29 ms (QA: 28) | 17–33 / 25–40 ms |
| state pan | 8.3 ms | 17–50 ms | 1–4 ms | 9–11 / 14 ms |
| state zoom | 8.3 ms | 33–58 ms | 10–29 ms (QA: 10) | 21–43 / 31–60 ms |
| city pan | 8.3 ms | 9–25 ms | 1.5–7 ms | 3–4 / 4–6 ms |
| city zoom | 8.3 ms | 41–59 ms | 9–32 ms (QA: 32) | 8–20 / 21–57 ms |

The first visit to a zoom costs more: `app.perf.slowStatic` shows 60–120 ms renders split between terrain glyphs
(painting that zoom's sprites and planning ~40k stamps) and city tiles (big close-zoom tiles are painted at the exact
device scale on purpose). The idle-time warm-up (main.js `scheduleWarm`) pre-paints one wheel notch in and out.

What changed: terrain stamp plans (render/art/terrain.js) were cached per exact `Rpx`, so every new zoom re-planned
every visible cell, even when the sprites were warm, and the idle warm-up's plans (made at `scale × 1.25`) never
matched the zoom a wheel notch actually landed on (`× e^0.22`). Plans depend on `Rpx` only through `cityIsDot()`, so they
are now keyed by its threshold band (`CITY_DOT_RPX` in render/art/city.js). A static render at a new zoom in an
already-painted sprite bucket dropped from 22–68 ms of glyph work (planning 15–80 ms of it) to 8–19 ms. Pixels are
unchanged: `dev/perf.js staticHashes()` gives identical hashes before and after, cold and with reuse.

Hotspots left, in order:
1. First visit to a new zoom level (exempt from the zoom-animation budget): cold sprite painting at a new zoom
   bucket (terrain glyphs 40–110 ms, site and city sprites 10–60 ms), so 60–120 ms static renders and occasional
   ~200 ms frames. A flight or a fast wheel spin across several buckets pays it once per bucket per session.
2. National static re-render 25–45 ms: water texture 7–19 ms and state labels plus banner keep-outs 5–22 ms.
3. Zoom frames: while a zoom animates, a re-render (zoom-in past 2× or a zoom-out that uncovers the edge) lands in
   one frame; p95 frame time during a zoom is 9–32 ms (within the 35 ms zoom budget, well over the 8 ms pan budget).

## Memory

Canvases at 1792×910, dpr 2 (desktop): the visible map 3584×1820 (6.5 Mpx), the static cache about 4224×2460
(10.4 Mpx; capped at 20 Mpx and 8192 px a side by `MAX_CACHE_PX` / `MAX_CACHE_SIDE`), the minimap and its thumbnail,
terrain sprite atlas pages (1024² pages, LRU-evicted past 24 Mpx; 176 pages / 22.3 Mpx after a full `frames()` run),
city sprites (≤ 14 Mpx + ≤ 12 Mpx for close-zoom tiles), banner sprites (≤ 500) and a 8×8 warm-up scratch canvas.
Worst case is roughly 70–90 Mpx of canvas (~300 MB), bounded by those budgets. The canvas-loss work still holds:
`app.recoverCanvases()` (what a `contextlost` triggers) rebuilds every cache and the map, City View and layers redraw
with no console errors.

## Phone (390 px)

In a 390 px wide iframe (dpr 2, desktop CPU): first frame ~150 ms; opening a city sheet, the City View, a state sheet
or an advisor shows its longest frame at 42–83 ms, usually when the camera flight lands and re-renders at the new
zoom. A real phone CPU is 3–5× slower, so expect 150–400 ms there; the cold-sprite work above is the main cost.

## Probes

```js
const p = await import("/dev/perf.js");  // from the console of a map tab served by `pipeline serve`
p.load()            // first-frame time and bytes before / after it, per data file
await p.frames()    // pan + zoom at three zooms with every layer on (keep the tab in front)
await p.notches()   // one wheel notch at a time with pauses (warm-up runs): ms per settle
await p.staticHashes()  // deterministic drawStatic hashes at four views, for before/after pixel checks
__app.perf.slow        // frames over 50 ms: static / overlay / banners / overlays / minimap ms
__app.perf.slowStatic  // static renders over 50 ms, by section (water, glyphs, cities, layer:<id>, labels, ...)
```

`pipeline serve` answers `If-Modified-Since` with 304s, and Chrome sometimes kept a stale module after an edit; for
before/after timing put a no-store proxy in front or open a fresh profile.
