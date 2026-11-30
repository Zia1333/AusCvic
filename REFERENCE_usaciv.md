# Reference: usaciv (karpathy.ai/usaciv) — teardown for the Australia build

Observed in a real browser on 2026-11-30. Goal of this project: an Australian equivalent
meeting similar specs. Source of the original is published as `usaciv-source.zip` (MIT,
linked from the in-app help; runs with `uv`) — not downloaded yet.

## Concept
"The real United States, drawn like a strategy game. Nothing is invented: every tile, city
and number comes from public data." A Civilization-style hex map where real statistics are
re-skinned as game concepts (yields, districts, advisors, resources, wonders).

## Map
- Lower 48 projected with **Albers equal-area**, cut into **117×90 hexes, 50 km corner to corner**.
- Each hex belongs to the state + county under its centre.
- **Terrain** from ETOPO1 elevation samples per hex: relief = Flat (σ<85 m) / Hills (σ≥85 m) /
  Mountains (σ≥260 m or mean≥2,300 m) / Peaks (mean≥2,700 m). Hill-shading lit from the NW.
- **Land cover** (NLCD, ~400 samples/hex) → base colour: deciduous/conifer/mixed forest, scrub &
  desert, grassland, pasture, cropland, wetland, urban (≥30% developed), barren, ice. Small
  symbols show the mix (trees, fields, reeds, shrubs, tufts).
- **Water**: ocean (>200 m deep, not next to land), coast, lakes (Natural Earth).
- Rivers, roads, railroads drawn as map art (Natural Earth 1:10m).
- Neighbouring countries drawn under fog.
- Painted city art on metro hexes; landmark/wonder icons (e.g. Gateway, Independence Hall);
  resource icons; LOD changes with zoom.

## Cities
- = ACS metro/micro areas (~65k+ people), placed at principal city; numbers are whole-metro.
- Map banner: population, growth %, specialty icon; zoomed in shows per-city yields row.
- City occupies multiple hexes ("New York · 11 hexes"), each showing est. residents + main land use.
- Districts drawn on hexes (e.g. "Theater ×2.0", "Commerce ×1.4") from industry location quotients.

## City screen (side panel, tabs: Citizens · Districts · Economy · Workforce · Resources)
- Header: name, official metro name, specialty badge ("Finance capital"), states, population,
  GDP, GDP/person, rank medallions (#1 pop, #1 GDP, #8 GDP/person, #250 growth).
- **Citizens**: median age, % degree, % born abroad vs US; "standout citizens" (biggest ratio vs US);
  pictogram rows (each figure ≈ N people) for Workforce by occupation, Generations, Commute,
  Education, Origins — each with a US comparison bar and ▲▼ markers (≥1.5× / ≤0.67× US).
- Population sparkline 2020–2025; employed, unemployment, income, rent, home value, rent burden.
- Member counties table (people, density, income).
- **Districts**: specialty districts with jobs, avg pay, LQ, "above norm" jobs, strongest speciality;
  "most specialised industries" table (jobs, ×US, pay, 1-yr change).
- **Economy**: GDP, rank, share of national GDP; yields ranked among metros; GDP by industry with ×US.
- **Workforce**: jobs by industry with share and ×US.
- **Resources**: mapped sites in the metro (power plants etc.), click to fly there.

## State screen
Population, employed, growth; yields with rank among states; amenities & housing vs US;
top industries; biggest cities list.

## Top bar ("empire" stats)
Population 342M · Food 1.7M · Production 27.9M · Gold $29.3T · Science 17.3M · Culture 3.8M ·
Unemployment 4.9% · "Turn 2025 · ACS 2025 1-year" · Search · Advisors · Share · Help · Almanac.

## Yields (Civ yields mapped to real measures)
| Yield | Measure |
|---|---|
| Food | workers in agriculture, forestry, fishing & hunting (by residence) |
| Production | workers in manufacturing, construction, mining |
| Gold | GDP (by place of work) |
| Science | workers in professional/scientific/technical + information |
| Culture | workers in arts, entertainment & recreation |
| Amenities | unemployment, rent ÷ income; Wellbeing index lens |

## Lenses (recolour hexes by one county measure; legend is a histogram you can hover/drag to filter)
- Base: Terrain
- People: Population density (log), Median age, Born abroad, Veterans
- Prosperity: Income, Home value (log), Poverty
- Knowledge: Degrees, Broadband
- Daily life: Commute, Homeowners, Uninsured, Wellbeing (CDC PLACES z-score index, 100 = avg)
- Faith: Faith (adherents/100), Largest tradition
- Hazards: Disasters (FEMA declarations since 2000)
- Land: Forest, Farmland, Built-up
- County → hex: 7 sample points per hex, area-share weighting; colours span 2nd–98th percentile.
- Quick-lens chips along the bottom bar; L / Shift+L cycles.

## Resources (R toggles; zoomed out shows highest-ranked per hex)
Energy: nuclear, hydro ≥250 MW, coal ≥1 GW, gas ≥1.5 GW, geothermal, pumped storage, wind ≥500 MW/hex,
solar ≥500 MW/hex, battery ≥400 MW/hex, oil & gas shale plays.
Minerals: coal mines ≥2 Mt/yr, gold, copper, iron, silver, PGM, molybdenum, lead-zinc, rare earth, uranium.
Each has an explicit inclusion threshold and value unit.

## Advisors (left sidebar; each a dashboard linked to the map — hover chart ↔ highlight map)
Economy (Treasurer) · Prosperity & Housing · Commerce (freight routes, ports, airports) ·
Energy & Resources · People · Knowledge · Culture (wonders, faith, wellbeing, disasters) ·
Land · Military · Explorer.
Example — Economy: GDP / per person / top industry tiles; GDP by industry bars (hover lights
states, click ranks metros); GDP circles on map (area = GDP, colour = GDP/person); Leading
metros table (largest / per person / fastest growing, searchable); "Who specialises in what"
by location quotient with industry picker.

## Almanac (Civilopedia-style docs)
About · Yields · States · Terrain · Lenses · Resources · Sources. Every number is traceable:
Sources lists each dataset with publisher, licence, vintage, exact download URL, date and size.

## UX details
- URL hash holds full view state: `#at=x,y,zoom`, `city=<CBSA>`, `state=<FIPS>`, `view=city`,
  `advisor=economy`, lens. Share copies link or downloads a picture.
- Controls: drag/arrows/WASD pan; scroll/+/−/double-click zoom; pinch; minimap click/drag;
  `/` or ⌘K search; `?` help; Esc closes layers.
- Dark navy UI, gold serif headings, Civ-style banners and medallions.

## Tech (observed)
- Vanilla JS ES modules (no framework): `js/main.js`, `camera.js`, `world.js`, `hex.js`,
  `terrain.js`, `render/map.js`, `render/banners.js`, `render/overlays.js`, `render/art/{city,terrain,lod}.js`,
  `ui/{topbar,lenses,pedia,infoPanel,cityPanel,statePanel,minimap,tooltip,yieldReport}.js`,
  `app/{api,search,share,help}.js`.
- Rendering on a single `<canvas>` (+ minimap canvas); panels are DOM/SVG.
- Precomputed static JSON: nation, world, cities, states, counties, lenses, resources,
  infrastructure, wonders, military, trade, citizens, districts, sources.
- Offline Python pipeline (uv) downloads public data → builds the JSON.

## US → Australia data mapping (first pass, to verify)
| US source | Australian equivalent |
|---|---|
| States / counties | States & territories / LGAs or SA2–SA4 (ABS ASGS) |
| Metro areas (CBSA) | Greater Capital City Statistical Areas + Significant Urban Areas (ABS) |
| ACS 1-yr / 5-yr | ABS Census 2021 (5-yearly; 2026 Census results due 2027), ABS ERP for population |
| BEA GDP by county | ABS state accounts (GSP); regional GDP is sparse → consider SGS/REMPLAN-style estimates or Gross Regional Product where published |
| BLS QCEW | ABS Labour Force (detailed), Census industry of employment (place of work) |
| Albers equal-area (US) | GDA2020 / Australian Albers (EPSG:3577) |
| ETOPO1 / NLCD | ETOPO / Geoscience Australia DEM; ABARES Land Use or Dynamic Land Cover |
| EIA-860M power plants | AEMO generation info / Open Electricity (NEM + WEM), Clean Energy Regulator |
| MSHA mines / shale plays | Geoscience Australia OZMIN / Australian Operating Mines map; basins |
| FAA airports / USACE ports | BITRE airport & port statistics |
| FEMA disasters | DisasterAssist / AIDR Knowledge Hub disaster mapper |
| CDC PLACES | AIHW / PHIDU Social Health Atlas |
| Religion census | ABS Census religious affiliation |
| NPS parks / landmarks | CAPAD protected areas, World/National Heritage List |
| DoD MIRTA | Defence estate (limited public data) |
| Natural Earth | same |
