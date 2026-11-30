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
| 2 | Repeat 1 at phone width (700 px or less) | Same camera; the advisor is a bottom sheet |
| 3 | From 1, set `location.hash = "at=3000,2500,1.5"` | Advisor closes, selection clears, camera flies to `3000, 2500, 1.5` (not the home view) |
| 4 | Set `location.hash = "at=3714,3276,2.61&advisor=land"` | Advisor opens, camera at `3714, 3276, 2.61` (no nation framing) |
| 5 | Browser Back | Advisor closes, camera back at `3000, 2500, 1.5` |
| 6 | Set `location.hash = "advisor=land"` | Advisor opens and frames the whole country beside the dock |
| 7 | Close it, pan somewhere, click the top-bar Advisors button, then click it again | Opens framed on the country; closing flies back to where you were |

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
