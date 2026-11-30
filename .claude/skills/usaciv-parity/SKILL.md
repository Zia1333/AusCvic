---
name: usaciv-parity
description: Feature-parity checklist between auciv and the reference app karpathy.ai/usaciv, covering map, cities, City View, state panel, lenses, resources, advisors, almanac, navigation and look. Load when planning a milestone, reviewing UI, or running QA.
---

# Parity checklist: auciv vs usaciv

The full teardown is in `REFERENCE_usaciv.md` at the project root. Mark each item PASS, FAIL or N/A, and add a note.
An item is N/A only if the data truly doesn't exist for Australia, and the Almanac must explain why.

## Map
- [ ] Hex grid over mainland Australia and Tasmania, equal-area, about 50 km hexes; neighbouring land under fog
- [ ] Relief (flat / hills / mountains) with NW hill-shading; thresholds tuned for Australia
- [ ] Land-cover biomes, including Australian ones (desert, scrub, savanna, rainforest, cropland, pasture, urban, salt lake)
- [ ] Ocean, coast and lakes; Great Barrier Reef shown; rivers (Murray–Darling, etc.)
- [ ] Roads, rail, ports and airports (Map menu toggles)
- [ ] State colours, borders and names; city art grows with population; LOD across zoom levels
- [ ] Minimap (click or drag to jump)

## Cities and states
- [ ] City banners: population, growth %, specialty icon; yields row when zoomed in
- [ ] City View tabs: Citizens (pictogram rows vs Australia), Districts (location quotients), Economy, Workforce, Resources
- [ ] Rank medallions; member small areas table; specialty badge (e.g. "Mining city", "Port city")
- [ ] State panel: totals, yields ranked "of 8", housing, top industries, biggest cities

## Data views
- [ ] Top bar national yields (Food, Production, Gold, Science, Culture) plus unemployment and data vintage
- [ ] Lenses grouped by People / Prosperity / Knowledge / Daily life / Faith / Hazards / Land, with a brushable histogram legend and a caveat for each
- [ ] Resources with stated thresholds (iron ore, coal, LNG/gas, lithium, gold, bauxite, uranium, power stations); R toggles them
- [ ] Wonders chosen by a published rule
- [ ] Advisors (Economy, Prosperity & Housing, Commerce, Energy & Resources, People, Knowledge, Culture, Land, Explorer), linked to the map in both directions
- [ ] Almanac: About, Yields, States, Terrain, Lenses, Resources, Sources (licence, URL, vintage, size for each file)

## Navigation and sharing
- [ ] Drag, arrows and WASD pan; scroll, +/− and double-click zoom; pinch on touch
- [ ] `/` and ⌘K search for cities and states; `?` help; L / Shift+L lenses; R resources; Esc closes
- [ ] URL hash round-trips the view, selection, lens and advisor; Share copies the link and saves a picture
- [ ] Usable at phone width; no console errors

## Localisation
- [ ] No US leftovers (U.S., FIPS, county, ACS, CBSA, miles, US$)
- [ ] A$, metric units, Australian names and spelling; First Nations names where official
- [ ] Original art and naming only, with no game branding; attribution for each licence (CC BY 4.0 for the ABS) in the Almanac
