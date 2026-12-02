# Manual browser checks

There is no JavaScript test runner (no npm, no build step), so browser behaviour that unit tests cannot reach is
checked by hand. Serve with `uv run python -m pipeline serve --port 8765` and use a **fresh** tab for each load check.
In DevTools, `__app` is the app object.

## URL hash round-trip with an advisor

The hash's `at=` (camera) always wins over advisor framing when the view comes from the URL. The advisors frame the
whole country only when the viewer opens them (top-bar button, council, tabs) or when the hash has no `at=`.

| # | Do | Expect |
|---|----|--------|
| 1 | Open `/#state=2&at=3714,3276,2.61&advisor=land` in a new tab, wait 3 s | Land advisor open, Victoria selected, and `[__app.cam.x, __app.cam.y, Math.log2(__app.cam.scale / __app.cam.fitScale)]` is `3714, 3276, 2.61`; the address bar keeps the same `at=` |
| 2 | Repeat 1 at phone width (700 px or less) | Same camera; the advisor is a bottom sheet with tabs "Advisor · Land" and "State · Victoria" above it (see below) |
| 3 | From 1, set `location.hash = "at=3000,2500,1.5"` | Advisor closes, selection clears, camera flies to `3000, 2500, 1.5` (not the home view) |
| 4 | Set `location.hash = "at=3714,3276,2.61&advisor=land"` | Advisor opens, camera at `3714, 3276, 2.61` (no nation framing) |
| 5 | Browser Back | Advisor closes, camera back at `3000, 2500, 1.5` |
| 6 | Set `location.hash = "advisor=land"` | Advisor opens and frames the whole country beside the dock |
| 7 | Close it, pan somewhere, click the top-bar Advisors button, then click it again | Opens framed on the country; closing flies back to where you were |

## Phone width (390 x 844 and 492 x 844)

Use DevTools device mode, or an iframe of that size on the same origin (`__app` is then `frame.contentWindow.__app`).

| # | Do | Expect |
|---|----|--------|
| 1 | Load `/` at 390 px | The top bar fits with no sideways scrolling (`topbar.scrollWidth == clientWidth`): emblem, Search, the yields (they scroll on their own, with a fade at the right) and a "More" button (three dots) at the right edge |
| 2 | Tap More | A menu with Advisors, Share, Help and Almanac, each labelled. Arrow keys move through it; Esc or a tap outside closes it and focus returns to More |
| 3 | More, then Share | The Share popover opens under the More button |
| 4 | Open `/#state=4&advisor=land` in a new tab | One bottom sheet with two tabs above it, "Advisor · Land" and "State · South Australia"; the hash keeps `state=4` and `advisor=land`. The camera is at the home zoom (`at=…,0`), never below it, and More shows a gold dot (an advisor is open) |
| 5 | Tap each tab | That sheet comes to the front; the hash does not change |
| 6 | With the advisor in front, tap a state on the map | The state's sheet comes to the front with the new name on its tab |
| 7 | Close the state (✕ or swipe down) | The tabs go away and the advisor sheet is shown alone; More, Advisors closes the advisor and the map returns home |
| 8 | Widen past 700 px | No tabs, no More button; the advisor dock is on the left and the state panel on the right as before |

## Advisor hover label

Land advisor, "The states' and territories' make-up" table: hover Victoria (a gold beacon labelled "Victoria" appears
on the map), then click the row. The state panel opens and the beacon and its label are gone. Switching advisor tab,
closing the advisors, or selecting another place also clears it.

## Help and Almanac

* `?` opens help. On a dev server (no `auciv-source.zip`) the footer reads "Source code: auciv-source.zip (in deployed
  builds; ...)" with no link; with the zip next to index.html (`python -m pipeline package`) it is a download link.
  The usaciv MIT credit is there either way.
* Almanac, Yields: "Strategy-game yields mapped onto real measures" (no game names anywhere).
* Almanac, Sources: a source with many files (the DEA Land Cover tiles) shows one summary row ("183 files, ... MB
  total, retrieved ...") that expands into the list; sizes under 0.1 MB are shown in KB, never "0.0 MB".
* Console: no errors throughout.

## City View figures after a canvas loss

Chrome can wipe canvas backing stores (sleep, GPU reset) and return them blank. The Citizens figures are canvases
(ext/cityView/figures.js caches them, citizens.js copies them into the rows); both are watched through
render/canvasLoss.js, and a loss repaints them. In the console, with a City View open (e.g. `#city=1GSYD&view=city`):

| # | Do | Expect |
|---|----|--------|
| 1 | Run `document.querySelectorAll(".cv-fig canvas, .cv-great-fig canvas").forEach((c) => { c.getContext("2d").clearRect(0, 0, c.width, c.height); c.dispatchEvent(new Event("contextlost")); })` | The figure rows and the standout medallion go blank, then redraw within a frame |
| 2 | Close the City View and open another city | Its figures draw (the cache was emptied and repainted, not left blank) |
| 3 | Repeat at 390 px | Same |
