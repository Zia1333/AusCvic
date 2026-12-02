# Data contracts (v2)

## AU changelog

* 2026-12-01 **AU M4 fact-check fixes.** military.json installations **+ `locality`** (string: the ABS locality
  of the point, state suffix dropped; location metadata only, the closed key list gains it and nothing else); 46
  bases "base", **11 "near"**. Airports: **Moranbah** placed by a documented override (the Queensland Government's
  Moranbah Aerodrome polygon centroid, `point_basis` "official", new source **`airport_point_overrides`**), cell 5734
  (was 5614 on its 3,047 km² locality's centroid); Olympic Dam stays on its locality point (cell 8347, checked).
  The FY2023–24 airport and air-route year is stated in the sources and rules. sources.json tidy-ups:
  `abs_sal_points` licence and vintage worded like the other ASGS entries; every vintage and title in the
  human-readable date form (machine fields stay ISO); `lng_plants` says it is a curated list with no file and ≈
  positions.
* 2026-12-01 AU M4 details from the build (no shape change): base locality `basis` is "base" | **"near"** (was
  "town"); airport GA matching rule, aliases + KALGOORLIE → Kalgoorlie-Boulder, **Canberra id CBR** (GA's 2012 file
  says CNB, Coonamble's code), airport `name` rule; ports **45** (Barrow Island and Varanus Island have no land hex);
  `census.bachelors` uses the citizens code (exactly `bachelors_plus`; the lens formula differs by perturbation, e.g.
  Mount Gambier 0.1445 vs 0.1457).
* 2026-12-01 **AU M4, vetted sources and final decisions** (revises the AU M4 entry below; the map branch built on
  `a5a9a18`, the UI on dev). Changes since `a5a9a18`:
  * **Sources** final (`docs/m4-sources`): `bitre_airport_traffic`, `bitre_intl_city_pairs`,
    `bitre_domestic_city_pairs`, `ga_major_aviation_terminals`, `kfr_points`, `kfr_routes`, `abs_sal_points`.
    **Removed** ids: `bitre_ports`, `bitre_intl_airfreight`, `bitre_freight`, `au_site_points`, `ga_gazetteer`;
    `natural_earth_roads` is not used in AU.
  * **`point_basis`** values are now `"official"` | **`"locality"`** (≈ ABS SAL point; was `"gazetteer"`), in
    infrastructure.json and military.json; `estimates: ["point"]` exactly for `"locality"`.
  * infrastructure.json **ports**: the 47 Key Freight Routes Map Major Seaports (official points), **`rank` and every
    throughput field null** (`throughput`, `unit`, `tons`, `imports`, `exports`, `domestic`, `foreign`, `teu`),
    `year` 2022, sorted by state then name, `state` = owner of the cell; `thresholds.ports` `{min: null, unit: null,
    measure: "listed"}`. Tooltip and Almanac: port tonnage is not openly published.
  * infrastructure.json **airports**: BITRE FY2023–24 (`year` 2024, `period` "2023-24"); `passengers` = passenger
    movements (a domestic trip counts at both ends; `units.passengers` says so); **+ `passengers_intl`**; `movements`;
    `freight_t` = international freight (BITRE city pairs); inclusion ≥ 100,000 passengers **or** ≥ 1,000 t freight
    (**+ `thresholds.airports_freight`**): 48; **`hub` tiers L ≥ 10 M, M ≥ 1 M, S ≥ 250 k, N ≥ 100 k**, null below
    (Wellcamp); new `hubs` labels; ids = GA IATA code or `x-<slug>`; points GA 2012 terminals, Wellcamp from
    `kfr_points`, Moranbah and Olympic Dam ≈ `locality`. `units` drops `throughput`/`teu`.
  * infrastructure.json **roads/rail**: the National Key Freight Routes (road layers 5, 4; rail layer 6), `road_classes`
    `key_freight`, `secondary_freight`; `rail_tiers` `key_freight` only; labelled "key freight routes"; no volumes.
  * **trade.json = air passenger routes only**: + `title` "Major air passenger routes", `unit` "passengers",
    modes `[air]`, zone kind **`"airport"`** (id = airport id), `national` null, routes ≥ 250,000 passenger trips
    FY2023–24 (≈ 40, at most **50**), `dist_km` = BITRE's great-circle distance, `path` = the two airport cells.
  * **military.json built in M4** from Defence's Base induction directory, read by hand on 2026-12-01 (64 entries →
    **57 bases**: 4 offices and 3 regional groupings out), config `pipeline/config/defence_bases_2026-12-01.csv`,
    source `defence_bases`; component from the service filter (several services or "Department of Defence" only →
    `joint`); points = ABS SAL locality (`abs_sal_points`, ≈) via a documented locality table; unplaceable bases left
    off; `state` = the directory's state; `ref` = the directory URL; sorted by component then name. Schema closed.
  * sources.json: `bitre_domestic_city_pairs` `used_for` "Commerce: major air passenger routes (trade.json)";
    `defence_bases` "Military: …"; **AEMO licence confirmed** on `nemweb_registration` and `wem_facilities`
    (no longer UNVERIFIED).
  * **New blocks** on cities.json, states.json, nation.json `nation`: **`census`** {year, source, `median_age`,
    `veterans`, `bachelors`, `faith`, `health`, `transit`} (official Census 2021 values, the M2 lens formulas);
    states and nation: **`gdp_volume`** {measure, unit, source, series} (GSP/GDP chain volume by FY end year) and
    **`disasters`** {source, since, total, by_year, by_hazard} (DRFA activations).
  * Advisors: People, Knowledge, Culture, Military read the `census` fields instead of ≈ hex averages (the hex
    average stays for `irsd`, `disasters`); Economy + `gdp_volume`; Culture + `disasters`; Commerce gating on
    `airports`; Military ungated (military.json).
  * Checks updated to all of the above; fixture regenerated (airports with passengers, movements, freight, a locality
    point; listed ports with null tonnage; air passenger routes; bases with locality points).

* 2026-12-01 **AU M4 contract** (advisors, commerce, defence bases), see "AU M4" under "Australian region (AU)".
  infrastructure.json written in AU: ports + `throughput`, `unit`, `teu`, `period`, `point_basis`, `estimates`,
  `source` (`tons` kept, metric tonnes); airports + `passengers`, `passengers_prev`, `movements`, `freight_t`,
  `period`, `point_basis`, `estimates`, `source`, `hub` = AU passenger class (`enplanements`, `cargo_lbs` absent);
  top level + `thresholds`, `units`, `rules.points`; roads and rail optional (`[]`). trade.json written only if a
  freight source is vetted: volumes not dollars (+ `unit`, `units`, `directed`, `national`, zone `kind`, route
  `volume`, `commodity`; modes road/rail/sea/air; `value_musd` and the FAF keys absent), else the file is absent.
  military.json written in AU with closed key lists: bases named on Defence's public pages, `component`
  army/navy/air_force/joint, `point_basis`, `estimates`, `source`, `ref`; no capability, unit, personnel, area,
  ranges, states, national or cities. Advisors: all 10 read existing M1–M3 keys (table), no new fields; "Who
  specialises in what" reads districts.json `divisions`/`subdivisions` LQs; city/state lens values are a ≈ hex
  average. sources.json: proposed ids, `used_for` "Commerce:"/"Military:". Items marked [R] await `docs/m4-sources`.
  Fixture: `tests/fixtures/m4_fixture/`.

* 2026-12-01 **AU M3, fact-check and QA fixes** (additive unless marked). resources.json items + `data_note`,
  + `register` {source, refs, status}; WA (SWIS) station status and MW from **`wem_facilities`** (new source), NEM
  stations sum every current unit of the AEMO stations matching the GA name (Poatina in, 300 MW); stations outside
  both markets carry `estimates: ["status", "value"]` + `data_note` (Channel Island, Mica Creek, Cape Preston); Muja C
  out (no WEM facility). Mines: a name in GA Operating Mines with any status other than operating is out, the 20 km
  fallback only when the name is absent; one item per site and type. Documented override: Kara (data_note, score capped
  at its type's median). **LNG `value` null for every plant** (no openly licensed capacity), score 0.5, summary value
  null; `lng_plants` cites no file. `coverage_note` adds batteries. `value_year` must be a real year (1950–2026; the
  per-hex years were wrong). districts.json: one pay measure at every level; + `pay.city`, `pay.district`,
  `pay.national`, `pay.comparable`, `pay.method`; city and national `median_pay` now use the same weighted-median
  method as the districts (not the JiA "Total" medians). nation `gdp_by_industry` = Σ states. wonders `area_km2` with 2
  decimals under 1 km². sources: + `wem_facilities`; `abs_state_accounts` used_for + "Economy: …". Checks added for all
  of these. Fixture: items + `data_note`, `register`.

* 2026-12-01 AU M3 sources.json: the WA LNG profile is cited as the file of `lng_plants` (no separate
  `wa_lng_profile` id). Shapes unchanged.

* 2026-12-01 **AU M3, vetted sources** (revises the AU M3 entries below; front-end branches from `31375c5`). Changes:
  * resources.json types: **removed** `offshore_gas` (no current dataset); `bauxite` = bauxite mines only (no alumina
    refineries); thresholds coal ≥ 400 MW, gas ≥ 300 MW, hydro ≥ 250 MW, wind ≥ 400 MW/hex, solar ≥ 300 MW/hex,
    battery ≥ 250 MW/hex (NEM only), pumped hydro every operating station (`per` "operating"); `lng` = a curated list.
    Mineral types are **resource size classes** (GA AIMR 2025), not production: units "Mt|t|kt (resource class)",
    + type `value_kind` ("capacity"|"resource_class"), + `threshold.per` value **"class"** (coal ≥ 500 Mt black /
    ≥ 1,000 Mt brown, gold ≥ 100 t, copper ≥ 1 Mt, zinc-lead ≥ 1 Mt; the rest every operating mine); their `summary`
    values are null (never summed).
  * resources.json items: **removed** `operator`; + `value_class` (AIMR class string), + `value_text` (display string),
    + `curated` (bool), + `estimates` (list; `["point"]` for hand-placed LNG points); `score` is always in (0, 1]
    (resource classes by their place in the class ladder; a null capacity scores 0.5). + top-level `coverage_note`
    ("GA's dataset predates many recent plants; about half of registered wind and solar capacity is not mapped").
    Sources: `ga_major_power_stations` + `nemweb_registration` (NEM status and MW by unit end dates),
    `ga_battery_storage`, `lng_plants` (citing the WA LNG profile), `ga_aimr_2025` + `ga_operating_mines_2025`.
  * wonders.json: source **`dcceew_world_heritage` only** (UNESCO a manual cross-check); + `place_id` (DCCEEW),
    + `point_basis` ("centroid"|"interior"|"curated"); criteria as DCCEEW lists them, `kind` derived from them; point =
    centroid of the largest declared part (interior point if outside); Convict Sites → Port Arthur (curated); marine
    properties take the nearest land cell at any distance; components = DCCEEW declared rows; areas from DCCEEW;
    respect notes named per property. 21 properties, 18 on the map.
  * districts.json: `knowledge` sums 54, 59, 70, 81 (not 69); `port` = 48, `airport` = 49 only; `pay` = Jobs in
    Australia 2023-24 ≈ median income per job where workers live, + `pay.estimate`, `pay.text`, `pay.year` a
    **number** (2024); `change` = JiA 2022-23 → 2023-24 jobs, + `change.estimate`, `change.text`; `avg_pay` always
    null, `median_pay` filled; `sources` + `abs_jobs_in_australia`.
  * nation.json + `gdp_note`; nation `gdp_by_industry` = the states' GVA summed and scaled.
  * sources.json `used_for` starts with "Resources:", "Wonders:", "Districts:" or "Economy:" (the browser requests
    districts.json / wonders.json only when a "Districts:" / "Wonders:" entry exists).
  * Fixture: city GDP fixed (an extra ×1,000), regenerated to the shapes above.

* 2026-12-01 **AU M3 revision** (revises the AU M3 contract entry below). wonders.json: all **21** current Australian
  World Heritage properties, Murujuga Cultural Landscape (2025) included without an [R] mark; `pipeline check`
  requires the full list. districts.json: neutral ids and generic Australian labels in place of the draft names,
  which echoed a commercial game: `knowledge` Knowledge precinct, `business` Business district, `industrial`
  Industrial estate, `mine` Mine works, `farm` Farmlands, `port` Port, `arts` Arts precinct, `leisure` Leisure
  precinct, `airport` Airport, `government` Government precinct, `utilities` Utilities works. Catalog `name` is the
  map label ("Arts precinct ×2.0"). Badge ids = district ids; badge labels Finance city → Business city, Resort city
  → Leisure city, Air hub → Airport city; `rule.harbor_needs_water` → `port_needs_water`. Fixture regenerated.
* 2026-12-01 **AU M3 contract** (resources, wonders, districts, City View Economy/Workforce/Resources), see "AU M3"
  under "Australian region (AU)". resources.json: 19 AU types in 6 groups (energy: coal, gas, hydro, wind, solar,
  pumped hydro, battery, LNG plants, offshore gas; minerals: iron ore, coal mines, bauxite/alumina, gold, copper,
  nickel, zinc-lead, lithium, rare earths, uranium), + top-level `vintage`, `sources`, `ranking`, `groups`; types +
  `group`, `threshold` {min, unit, per, text}, `sources`; items + `id`, `value_year`, `operator`, `offshore`, `score`,
  `source`; AU per-hex ranking by `score` (no energy-first rule); `cbsa` = city footprint; offshore items may sit on
  water cells; states.json `energy` filled. wonders.json written in AU: the UNESCO World Heritage properties only
  (frozen list of 21, Murujuga 2025 included), `kind` natural|cultural|mixed, + `inscribed`, `criteria`,
  `motif` (generic; First Nations properties always the non-depictive `country`), `description`,
  `first_nations`, `respect_note`, `on_map`, `components`, `states`, `source`, `place_note`. districts.json written in
  AU from Census 2021 place-of-work jobs: `naics` holds ANZSIC codes, + `code_system`, `levels`, `pay`, `change`,
  per city `median_pay`, `divisions`, `subdivisions`, district `cell`; 11 AU districts (neutral ids, generic labels; no
  `encampment`); `counties` absent. cities/states/nation: `gdp_by_industry` (19 keys + `dwellings`, ≈, sums to
  `gdp`), `gdp_estimated` = its keys, `estimates` + `gdp_by_industry`; nation `industries` + `dwellings`.
  sources.json: proposed ids, final ids [R] from `docs/m3-sources`. Fixture: `tests/fixtures/m3_fixture/`.

* 2026-12-01 world.json (AU) `county`: the hex's main SA2 is chosen within the state giving the hex the most
  residents (owner state only breaks ties or names empty hexes), fixing NSW names on Canberra's hexes and on the
  Gold Coast–Tweed, Albury–Wodonga and Murray border hexes; check added. Shape unchanged.
* 2026-12-01 **AU M2, art and fact-check fixes**: lens **domain** = union of area and residents-weighted 2nd–98th
  percentiles, widened to the national value (cities no longer saturate; `method` and descriptions say so); check:
  national inside the domain, ≤ 10% of residents clipped per end, residents total = mapped SA2 ERP exactly; units
  `"A$ per year"` / `"A$ per week"`, no bare `$` or "US" wording; `bachelors` leaves out level not stated (= citizens,
  32.0%); `faith_tradition` colours `hinduism` #d0452a, `other_christian` #6b4423 (min CIEDE2000 between categories
  20.6). world.json `county` = the hex's main SA2 (the state with most of its residents, then that state's
  biggest SA2 there; owner state only as a tie-break), not the SA2 at the centre;
  lens notes and descriptions name no other lens or country (no "Wellbeing", "US" or "usaciv"). Shapes unchanged.
* 2026-12-01 **AU M2, vetted sources** (revises the AU M2 entry below; front-end readers branched from `df3924e`):
  lens `home` → **`rent`** (prosperity, "Median weekly rent", usd, log, G02 median weekly rent, required note: a
  housing-cost stand-in, no free SA2 home value); `irsd` named "Disadvantage (SEIFA IRSD)", unit "IRSD score: higher
  = less disadvantaged", source id **`abs_seifa_2021_sa2`** (was `abs_seifa_2021`), + optional lens key `deciles`
  (9 national cut points) and optional counties.json columns `irsd`, `irsd_decile` after `cell`; `veterans` = G22
  previously served ÷ persons 15+ with service stated (note required); `commute` denominator = people who travelled
  to work; `health` = **age-standardised** share with one or more long-term conditions (direct method, 2021
  Australian weights), note "Age-standardised; self-reported, Census 2021"; `faith` format **pct → float** (affiliated
  per 100 who answered), domain fixed `[0, 100]`; `faith_tradition` orthodox adds Assyrian Apostolic, ties → earlier
  category; `disasters` kept: `nema_drfa_activations`, distinct `agrn` per LGA since **2017-09-08** (LGA rows with a
  hazard type), unit "DRFA activations since Sept 2017", `national` null; SA2 point = ABS `SA2_PT`; G02 medians of 0
  → null; unscored SEIFA SA2s null; check adds finite domains, published national values, `deciles` shape. Fixture
  regenerated (`irsd` source id, `deciles`, counties `irsd`/`irsd_decile`). `commute` icon **`l-transit`**; ramps
  run low value → high value (`irsd`: more disadvantaged at `ramp[0]`). **Then dropped again: no lens key
  `deciles`** (a hex mixes SA2s, so a hex decile is not defined); the SA2 decile stays in counties.json.
  Build details: Lord Howe Island excluded (more than 8 hex rings from land); SA2 → LGA falls back to points up to
  10 km away; usd hex values under $10,000 (rent) round to whole dollars; null-share WARN at 5%; city member
  population sums FAIL beyond 0.1%.

* 2026-12-01 **AU M2 contract** (lenses, small areas, tooltips, Almanac), see "AU M2" under "Australian region (AU)".
  lenses.json: AU lens set of 15 (+ `home`, `disasters` if their sources are vetted) with fixed ids, groups,
  formats and caveats; lens format + `"index"` (SEIFA IRSD); per lens + `estimate` (bool, ≈) and `national` ("vs
  Australia": {value, label, basis} or null); top level + `method` (Almanac text) and `residents` (estimated
  residents per hex for the tooltip); a dropped lens is absent. SA2 → hex: 7 samples, ERP area-share weights,
  pseudo-SA2s and off-map SA2s excluded. world.json AU: `counties` = mapped SA2s, `county` = SA2 at the cell centre.
  counties.json written in AU (lazy, ≤ 250 kB): 9 columns, SA2 rows. sources.json: + `abs_sa2_2021`,
  `abs_seifa_2021` (+ `abs_lga_2021` and a hazards source if vetted). Items marked [R] await `docs/m2-lens-sources`.
  Fixture: `tests/fixtures/m2_lenses_fixture/`. (Revised by the next entry.)

* 2026-12-01 citizens.json (AU): + `base` per row and a completeness rule (total within 5% of base, no zero category
  in areas over 10,000); `other_overseas` is the sum of G09's other birthplace columns; degree shares are aged 25+.
* 2026-12-01 AU M1 wording: `unemployment_latest.basis` is the ABS series type verbatim ("Trend" for states,
  "Seasonally Adjusted" for the nation); the US cities.json example notes the AU `rent_burden` (RAID > 30% share);
  cross-border `states` order by ERP 2025; sources.json `used_for` names the fields each source covers.
* 2026-12-01 **AU M1, vetted sources** (additive to the entry below): final source ids (`abs_census_gcp_2021`,
  `abs_census_wpp_2021`, `abs_erp_regional`, `abs_state_accounts`, `abs_labour_force`, `abs_dwelling_prices`,
  `rdh_rent_affordability`, `abs_m1_city_set`, `abs_place_points`); city list frozen at 50 (8 GCCSAs + 42 SUAs, ERP
  30 June 2025, Central Coast out), nation.json adds `city_set`; State Accounts 2025-26 (`gdp_year` 2026); GDP method:
  dwellings by SA2 ERP 2025, taxes and discrepancy pro rata to GVA; cities add `gdp_by_state` (≈), states add
  `gdp_outside_cities` (≈, in `estimates`), `pipeline check` reconciles cities + remainder = GSP; `rent_burden` = RAID
  share of renting households paying **more than 30%** of income; `home_value` = capitals' median established house
  price, states'/nation's mean dwelling price, SUAs null, + `home_value_basis`; + `median_mortgage` ($/month);
  `unemployment_latest` required on states (trend) and nation (seasonally adjusted; the top bar shows it); citizens
  `sources` `["abs_census_gcp_2021"]`, commute/education/nativity rules made exact; lockdown note drops the ACT.
* 2026-12-01 **AU M1 contract** (cities, states, nation, citizens, sources), see "AU M1" under "Australian region
  (AU)". cities.json: 8 capital GCCSAs (id = GCCSA code) + non-capital SUAs with ERP ≥ 30,000 (id = 4-digit SUA code);
  adds `kind` ("gccsa"|"sua"), `census_population`, `estimates` (list of estimated field paths, ≈ in the UI);
  `counties` holds SA2 codes; `footprint` by 7 samples in the city's SA2s; `metro` always true; `capital` only 8ACTE;
  `population`/`pop_series`/`growth` from ERP, the rest from Census 2021; `home_value` null; Gold = GSP apportioned by
  Census place-of-work jobs per ANZSIC division (an estimate); `gdp_by_industry`/`gdp_undisclosed`/`gdp_estimated`
  null until M3; 19 ANZSIC `jobs` keys (US keys minus `management`). states.json: real values, `ranks` 1..8,
  adds `census_population`, `estimates` `[]` and optional `unemployment_latest` {rate, period, basis, source}.
  nation.json: `vintage` "Census 2021 · ERP <year>", `year` = ERP year, + `census_year`, + `currency` "AUD", Gold
  `unit` "aud". citizens.json written in AU (Census 2021): ANZSCO workforce keys, method-of-travel commute, non-school
  qualification education, birthplace origins (`australia`, `english_speaking`, `other_overseas`), `reliable` always
  true. sources.json: + the Census, ERP, State Accounts, place and SA2 sources. Fixture:
  `tests/fixtures/m1_cities_fixture/`.
* 2026-12-01 world.json (AU): **cultivation by the 2021–2025 majority**: a DEA pixel's cultivated (1–18) vs natural
  (19–36) status follows the majority of 2021–2025, its lifeform and cover stay 2025's (twin code ±18). Removes the
  2025 flood-year "cropland" from the Channel Country (box 139.6–142.4°E 24–27°S: 10 → 0; about 30 Cooper,
  Diamantina, Bulloo and Mitchell-grass-downs hexes in all). Cropland 328 → 316 home hexes; `pct.crop` and the
  other shares use the corrected pixels; `tables.cover[7].rule` and `notes.cover` say so. Shape unchanged.

* 2026-12-01 world.json (AU): salt_pan uses Natural Earth **1:10m** salt lakes (`ne_10m_lakes` +
  `ne_10m_lakes_australia`; adds Amadeus, Carnegie, Lefroy …) instead of 1:50m, and its DEA test counts only the
  cell's DEA points inside the lake polygon (Barlee failed on shoreline grass); a salt lake ≥ 1,000 km² that wins
  no cell claims its best one. Permanent lakes stay 1:50m. Shape unchanged; salt_pan cells 17 → 45.
* 2026-12-01 world.json (AU): relief hills threshold 85 m → **50 m** elevation standard deviation (mountains
  unchanged: 200 m std or 1,000 m mean). Hills 306 → 683 home hexes; Hamersley 12 → 35 of 70, MacDonnell
  6 → 16 of 27; Nullarbor and Barkly stay flat. Shape unchanged; `tables.relief[].rule` text follows.
* 2026-12-01 world.json (AU): `tables.cover[].color` takes the STYLE_AU §2.1 (T4) palette: forest_open #5f7d45,
  woodland #88924a, scrub #a8805a, grassland #cc8d4c, salt_pan #ece6dc, cropland #e0c870, barren #b9562f (forest_closed,
  wetland, urban, ice unchanged). Shape unchanged.
* 2026-11-30 world.json (AU): salt_pan test widened: DEA 95/96 count as bare (with 94, 97) for the salt-lake test
  only, since DEA classes most dry salt-lake beds as sparsely vegetated. Shape unchanged; more hexes get cover 6.
* 2026-11-30 world.json (AU): fixed `tables.cover[].color` per AU key (renderer palette); salt-lake hexes are
  always land (never `water` 3); "Cover ids (fixed)" lists both regions; AU `pct` keys unchanged (only `forest` and
  `wetland` match cover keys).
* 2026-11-30 **AU region (M0 world)**, see "Australian region (AU)" below. Region selection: `--region au|us` on the
  CLI, else env `AUCIV_REGION`, else the committed default `[tool.auciv] region` in `pyproject.toml` (now **`au`**).
  world.json: + optional `region` (`"us"`|`"au"`, absent = `"us"`); AU cover table (ids 1–11, keys `forest_closed`,
  `forest_open`, `woodland`, `scrub`, `grassland`, `salt_pan`, `cropland`, `wetland`, `urban`, `barren`, `ice`
  reserved) with `tables.cover[].dea` (DEA level-4 codes) in place of `nlcd`; AU `pct` keys `forest crop grass shrub
  wetland developed` (**`pasture` is omitted**, the key is absent, in world.json `pct` and states.json `land`);
  `county` all -1 and `counties` [] until M2. states.json/nation.json: the 8 states and territories with null
  statistics until M1. cities.json may be `[]` in AU. lenses.json `{groups: [], lenses: []}`, resources.json with no
  types or items. counties.json and the optional layer files are not written in AU.
* 2026-11-30 world.json: + optional `projection` {name, crs, sphere_km, lat1, lat2, lat0, lon0, min_x, max_y, margin}
  (the map's Albers parameters and origin, so the browser can turn map km back into lon/lat). `_world.projection` gains
  `lat1, lat2, lat0, lon0` (defaults = US). The map region is chosen by env `AUCIV_REGION` (`us` default; `au` = EPSG:3577
  parameters, grid 120×121 at 25 km). Old readers are unaffected.

The pipeline (Python) and the browser (web/js) agree on these files in `web/data/`. Change a contract here first, then on
both sides. All coordinates are **map km**: Albers equal-area on a sphere (R 6371.0088 km), origin top-left, y **down**
(see `pipeline/core/geo.py`). The Albers parameters come from the map region (`pipeline/core/region.py`): US lower-48
(29.5/45.5/37.5/−96) or Australian Albers (EPSG:3577 parameters −18/−36/0/132), and are written to world.json `projection`.
Per-cell arrays have length `grid.cols * grid.rows`, with index `row * cols + col` (pointy-top, odd-r layout, see
`pipeline/core/hexgrid.py` ⇄ `web/js/hex.js`). `null` always means "no data". Never write `0` as a stand-in for "unknown".

## Pipeline conventions

* **Sources** (`pipeline/sources/*.py`) are discovered automatically: any `Source` subclass with `info = SourceInfo(...)`.
  `process()` returns a dict. It may include `"vintage"` (str) and `"_files"` (list of raw-file paths relative to
  `data/raw/<id>/` that this processing actually used; the Almanac cites only those).
* **Builders** (`pipeline/build/*.py`) are discovered automatically: a module with `REQUIRES`, `PRODUCES` and `build()`.
  They run in dependency order. Interims made by builders start with `_`. Helpers without `build()` (e.g. `yields.py`) are fine.
* The **`_world` interim** (made by `world`) holds: `grid`, `projection` (`MapProjection` kwargs: `min_x, max_y, margin`
  plus the Albers `lat1, lat2, lat0, lon0`, which default to the US values when absent), `owner`, `county`,
  `county_samples` (7 county indices per US cell, `[]` for other cells; sample 0 = centre), `states` (fips list, same order as
  world.json states), `counties` (geoid list), `water`, `cover`, `pct` (same as world.json). Builders that need to know whether a
  cell is land must use `owner[cell] >= 0`.
* Python is **standard library only**. Downloads go through `Source.download()` (or `Source.download_prefix()` for the
  leading block of a big sorted file), which cache them and record provenance in `data/raw/<id>/manifest.json`;
  `Source.discard(rel_path)` forgets a cached file that turned out to be bad. All three wrap `core.fetch`.
* Under `--offline` (`core.fetch.OFFLINE`, `Source.offline`) sources skip discovery requests and use the newest complete
  cached data; a download of a file that is not cached raises `OfflineError`.
* **Builder checks.** Any module in `pipeline/build/` may define `check(web_dir: Path) -> list[(level, message)]`, level one
  of `PASS`, `NOTE`, `WARN`, `FAIL`. `pipeline check` discovers and runs them after its own checks (section "builder
  checks", each line prefixed with the module name), so a new builder never edits `pipeline/check.py`. Rules: read only
  `web_dir` (tests point it at a tiny synthetic dataset); report a **missing output as a NOTE** (never WARN/FAIL: the unit
  tests run every discovered check against a dataset without your files); a check that raises is reported as a FAIL.
  Validate your file's shape against this document (keys, types, null rules, cell ranges against world.json) and add a
  short data-quality summary (counts, coverage) as PASS/NOTE lines.
* **ACS interims.** `acs_1yr` keeps every estimate line (`<TABLE>_<line>`, e.g. `C24010_007`) of its tables for the nation
  (`geos["0100000US"]`), the states (`geos["0400000USss"]`) and every CBSA (`cbsa["<5-digit code>"]`): `b01003 c24030 b19025
  b19013 b25064 b25077 b23025` plus, for citizens, `c24010` (occupation; male lines 002-037, female = male + 36), `b01001`
  (age; male 003-025, female = male + 24), `b01002` (median age), `c08301` (commute), `c15003` (education 25+) and `b05002`
  (place of birth). Sexes are **not** summed in the interim: builders add male + female lines. Census leaves some small
  CBSAs out of a table entirely (C24010 has 520 of 536 CBSAs, C08301 525, B05002 535): the CBSA's record then simply lacks
  those keys (treat as null). `acs_5yr` (`geos["0500000USsscc"]`, counties) adds `b21001` (veterans: `B21001_001` civilian
  population 18+, `_002` veterans) and `b23025` (`B23025_001` population 16+, `_006` in the armed forces, by residence).

## world.json

```jsonc
{
  "version": 2,
  "grid": {"radius": 25, "cols": 117, "rows": 90},
  "width": 5002.0, "height": 3301.7, "margin": 200,
  "projection": {    // optional: older files lack it, and readers then fall back to the US constants shown here
    "name": "Albers equal-area (USGS lower-48 parameters)",
    "crs": "EPSG:5070",                                    // the raster CRS whose parameters the map uses (AU: "EPSG:3577")
    "sphere_km": 6371.0088,                                // map km are spherical Albers with this radius
    "lat1": 29.5, "lat2": 45.5, "lat0": 37.5, "lon0": -96, // AU: -18, -36, 0, 132
    "min_x": -2350.1, "max_y": 1559.2, "margin": 200       // map x = albers_x - min_x + margin; map y = max_y - albers_y + margin
  },                                                       // inverse: south of the equator n < 0, use atan2(sign(n)·x, sign(n)·(rho0 - y))
  "owner":  [int],   // -1 water, -2 foreign land (Canada, Mexico, the Caribbean), >=0 index into states
  "county": [int],   // index into counties, -1 if none
  "elev":   [int],   // metres. Land: mean of land samples only. Water: mean of the hex's ETOPO samples below sea
                     // level (its depth, <= 0); lakes: min(mean, 0); -4000 where ETOPO has no samples
  "elev_max": [int], // optional: metres, the highest land sample in the hex (0 for water); the art uses it for snow
  "water":  [int],   // 0 land, 1 ocean, 2 coast (next to land or shallower than 200 m), 3 lake
  "relief": [int],   // 0 flat, 1 hills, 2 mountains, 3 peaks (alpine). 0 for water. A hex whose lower 60% of land
                     // samples is flat lowland (spread < 60 m, under 400 m) is eased one class (valley floors)
  "cover":  [int],   // land-cover id (see tables.cover). 0 = unknown/none (water, foreign land outside NLCD)
  "pct": {           // share of the cell's land samples, 0..100 ints (US cells; 0 elsewhere)
    "forest": [int], "crop": [int], "pasture": [int], "grass": [int], "shrub": [int],
    "wetland": [int], "developed": [int]
  },
  "tables": {
    "water":  [{"id": 0, "name": "Land"}, {"id": 1, "name": "Ocean", "color": "#1b4266", "rule": "..."}, ...],
    "relief": [{"id": 0, "name": "Flat", "rule": "..."}, ...],
    "cover":  [{"id": 1, "key": "forest_deciduous", "name": "Deciduous forest", "color": "#4f7a35", "nlcd": [41], "rule": "..."}, ...]
  },
  "states":   [{"fips": "01", "abbr": "AL", "name": "Alabama"}],
  "counties": [{"geoid": "01001", "name": "Autauga County"}],
  "rivers":   [{"name": "Mississippi", "rank": 1, "pts": [x0, y0, x1, y1, ...]}]   // clipped to the map; no lake centerlines
}
```

Cover ids (fixed) per region; the art keys off `tables.cover[].key`, so readers should too:
* region `us`: 0 none · 1 forest_deciduous · 2 forest_evergreen · 3 forest_mixed · 4 scrub (scrub & desert) ·
  5 grassland · 6 pasture · 7 cropland · 8 wetland · 9 urban · 10 barren · 11 ice.
* region `au`: 0 none · 1 forest_closed · 2 forest_open · 3 woodland · 4 scrub · 5 grassland · 6 salt_pan ·
  7 cropland · 8 wetland · 9 urban · 10 barren · 11 ice (reserved, unused). Details in "Australian region (AU)".

The rest of this paragraph describes the US (NLCD) rules.
Dominant cover per cell = the largest group among its land samples. A cell is **urban** if NLCD 22+23+24 (developed
low/med/high) ≥ 30% of land samples. NLCD 21 (developed open space) counts toward grassland.
The cover ids above are the **US** table; the Australian table follows.

## Australian region (AU)

The pipeline builds one region at a time into `web/data/`. The region is chosen by `--region au|us`
(`uv run python -m pipeline build --region au`), else env `AUCIV_REGION`, else `[tool.auciv] region` in
`auciv/pyproject.toml` (committed default: `au`). world.json carries `"region": "au"` (absent in older files = `"us"`),
and `pipeline check` validates each file against the region named there.

**world.json in AU**

* `projection`: Australian Albers (EPSG:3577 parameters, −18/−36/0/132), fixed lon/lat box 112°E–154°E, 9°S–44.5°S plus
  a 200 km margin. Offshore territories (Christmas, Cocos, Norfolk, Lord Howe, Macquarie) are not on the map.
* `states`: the 8 states and territories in ASGS 2021 STE code order. `fips` = the STE code as a string, `abbr` = the
  postal abbreviation, `name` = the ABS name:
  `{"fips": "1", "abbr": "NSW", "name": "New South Wales"}`, `"2" VIC Victoria`, `"3" QLD Queensland`,
  `"4" SA South Australia`, `"5" WA Western Australia`, `"6" TAS Tasmania`, `"7" NT Northern Territory`,
  `"8" ACT Australian Capital Territory`. **Jervis Bay Territory** (STE 9) is folded into NSW (`"1"`) for ownership;
  the rest of STE 9 (Other Territories) is outside the map. `owner` ≥ 0 indexes this list. Every AU state owns at
  least one hex: a territory that wins none by the 7-point majority (the ACT, about 1.5 hexes of area) takes the land
  hex holding most of its sample points (never another state's only hex).
* `owner -2` (foreign land, fogged): Natural Earth countries other than Australia and its external territories, i.e.
  Papua New Guinea, Indonesia, Timor-Leste (and the Solomon Islands where they reach the margin).
* `county`: every cell `-1`; `counties`: `[]`; `_world.county_samples`: `[]` for every cell. Small areas (SA2/LGA)
  arrive in M2 (then `counties` holds the mapped SA2s, see "AU M2").
* `tables.cover` entries carry `dea` (DEA Land Cover level-4 codes) instead of `nlcd`. Cover ids (fixed, AU):

  | id | key | name | colour | DEA level 4 |
  |---|---|---|---|---|
  | 0 | none | None | — | water, foreign land, or no DEA land pixels |
  | 1 | forest_closed | Closed forest | #30573a | 27 |
  | 2 | forest_open | Open forest | #5f7d45 | 28 |
  | 3 | woodland | Savanna woodland | #88924a | 29 |
  | 4 | scrub | Scrub & mallee | #a8805a | 30, 31, 95, 96 |
  | 5 | grassland | Grassland & spinifex | #cc8d4c | 21, 32–36 |
  | 6 | salt_pan | Salt lake | #ece6dc | rule below |
  | 7 | cropland | Cropland | #e0c870 | 1–18 (includes plantations and orchards), cultivated in most of 2021–2025 |
  | 8 | wetland | Wetland & mangrove | #4f7f68 | 55–92 |
  | 9 | urban | Urban | #8c8780 | 93 (≥ 30% of land samples) |
  | 10 | barren | Bare ground | #b9562f | 94, 97 |
  | 11 | ice | (reserved, unused in AU) | #e8eef2 | — |

  `tables.cover[].key` and `.color` are exactly as above (the AU terrain art keys off `key`).

  Dominant cover = the largest of the groups forest (27–29: then the largest of 27/28/29 picks id 1/2/3), scrub,
  grassland, cropland, wetland, barren among the cell's land samples (DEA water 98–104 and nodata 255 are ignored, as
  NLCD water is). A cell is **urban** when 93 is ≥ 30% of its land samples. Codes outside the table count as land but
  join no group.
* **salt_pan (6)**: a land cell (owner ≥ 0) whose centre, or at least 4 of its 7 sample points, lies inside a Natural
  Earth **1:10m salt lake** polygon (featurecla "Alkaline Lake" in `ne_10m_lakes` plus its Australian supplement
  `ne_10m_lakes_australia`: Kati Thanda–Lake Eyre, Torrens, Gairdner, Frome, Mackay, Disappointment, Amadeus,
  Carnegie, Barlee, Lefroy …), and whose largest DEA group in this salt test is **bare (94, 95, 96, 97)** or
  **water (98–104)**. The test counts only the cell's DEA points (2 km lattice) that lie **inside the salt-lake
  polygon** (all its points if none do), so a narrow lake's shoreline vegetation does not outvote its bed.
  **Big-lake claim:** a salt lake of at least 1,000 km² that straddles hexes so that none of the cells it reaches
  gets cover 6 (Lake Amadeus, Lake Carey) gives cover 6 to the land cell holding most of its DEA points, if the same
  DEA test passes on that cell's in-lake points (the salt-lake counterpart of the ACT's claimed hex). For this test only, 95/96 (natural surface, sparsely / very sparsely vegetated: how DEA classes
  most dry salt-lake beds) count as bare, and the groups are forest (27–29), scrub (30, 31 only), grassland, cropland,
  wetland, bare (94–97) and water. Everywhere else 95/96 stay in scrub (cover 4 and `pct.shrub`).
  Salt-lake polygons count as land of the state containing them when ownership is decided.
  **Precedence:** a hex in a salt lake is always a land cell (`owner` ≥ 0, `water` 0), never water class 3 (lake),
  so Kati Thanda–Lake Eyre never draws as blue water. It gets cover 6 when the DEA test above passes, else its
  ordinary dominant cover (a mostly vegetated hex at a lake's edge). Only permanent lakes and reservoirs (other
  featurecla, e.g. Lake Argyle) stay water (`water = 3`) as in the US.
* `pct` keys (AU): `forest` (27–29), `crop` (1–18), `grass` (21, 32–36), `shrub` (30, 31, 95, 96), `wetland` (55–92),
  `developed` (93). **No `pasture` key** (DEA does not separate pasture from native grassland). Same 0..100 ints of
  the cell's land samples; 0 on non-AU cells. Of these keys only `forest` (read by the art as the forest share) and
  `wetland` coincide with AU cover keys; no other `pct` keys are added (no `woodland` or `salt_pan` share).
* `relief`: same ids and rules, AU thresholds (Australia's highest point is 2,228 m): hills = elevation standard
  deviation ≥ 50 m (US 85 m: at ~9 km ETOPO sampling Australia's worn ranges give 50–120 m, so 85 m left the
  Hamersley and MacDonnell Ranges flat; the Nullarbor and Barkly plateaus stay under 35 m at the 90th percentile);
  mountains = standard deviation ≥ 200 m or mean ≥ 1,000 m (US: 260 m / 2,300 m, which left only
  33 Australian mountain hexes); peaks = mean ≥ 2,700 m, so none. The rule text is also in `tables.relief[].rule`.
* Land-cover year: DEA Land Cover (Landsat C3) calendar year 2025 (`time=2025-01-01`), level 4, resampled by DEA's WCS
  to 0.02° (~2 km).
* **Cultivation by the 2021–2025 majority.** Before any cover rule, each 0.02° pixel whose 2025 class is terrestrial
  vegetation (cultivated 1–18 or natural 19–36) takes its cultivated/natural status from the majority of the years
  2021–2025 that have data there (a tie keeps 2025's). A pixel that flips takes its **twin code**: DEA level 4 lists
  natural vegetation in the same order as cultivated, 18 codes later (17 cultivated herbaceous sparse ↔ 35 natural
  herbaceous sparse; 11 ↔ 29 woody open 15–40%), so lifeform and cover stay 2025's. Every other code (aquatic, urban,
  bare, water, no data) is 2025's unchanged. Reason: in the 2025 flood year DEA read the Channel Country floodplains
  (Cooper Creek, the Diamantina) as cultivated, 17% of them against 0–6% in 2018–2024, which painted cropland in the
  desert. Cropland (7), `pct.crop` and the other shares use the corrected pixels.

**Other files in AU (M0)**

* states.json: one row per world.json state (same order) with `fips`, `abbr`, `name`, `label`, `land` (AU `pct` keys,
  0..1) as for the US; every statistic (`population`, `employed`, medians, `unemployment`, `rent_burden`, `gdp`,
  `gdp_year`, `growth`, `growth_years`) is `null`, `yields` has every yield key with `null`, `jobs` is `{}`, every
  `ranks` value is `null`, `energy` is `null`. Statistics arrive in M1 (ABS Census 2021).
* nation.json: `vintage` names the pending source, `year` 2021, `gdp_vintage` null, `nation` has the economic shape
  with null values, `yields` the usual five definitions (descriptions say they are pending), `industries` `{}`.
* cities.json: `[]` (allowed only when world.json `region` is `au`; cities arrive in M1).
* lenses.json: `{"vintage": "…", "groups": [], "lenses": []}` (lenses arrive in M2).
* resources.json: `{"types": [], "items": [], "summary": {"note": "…", "national": {}, "states": {}}}`.
* sources.json: only the sources the AU build uses (`abs_ste_2021`, `etopo_au`, `dea_land_cover`, `natural_earth_au`).
* Not written in AU: counties.json and every optional map-layer file (citizens, districts, infrastructure, trade,
  military, wonders, disasters). The browser treats a missing optional file as `null` (404).

The M0 rules above for states.json, nation.json, cities.json, sources.json and citizens.json are replaced by M1 below
once the M1 builders land; until then an M0 build stays valid.

### AU M1: cities, Census yields, state panel, top bar, citizens

Milestone M1 fills cities.json, states.json, nation.json and sources.json with real Australian data and writes
citizens.json. Every key keeps its US name and meaning unless a rule below says otherwise; keys new in AU are marked
**(new)** and are optional for US readers (absent = the US meaning). A hand-made fixture with fake values for front-end
work is in `auciv/tests/fixtures/m1_cities_fixture/` (never copy it to `web/data/`).

**Vintages (one rule for every M1 file).**

| What | Source (sources.json id, as in `docs/AU_SOURCES.md`) | Used for |
|---|---|---|
| ABS Census of Population and Housing 2021, General Community Profile (GCP) DataPacks (GCCSA, SUA, STE, AUS), by place of usual residence | `abs_census_gcp_2021` | the four worker yields, `jobs`, `employed`, `census_population`, medians, `median_mortgage`, `unemployment`, citizens.json |
| ABS Census 2021 Working Population Profile (WPP) DataPack, SA2, table W09 industry **by place of work** | `abs_census_wpp_2021` | apportioning GSP to cities (Gold) only |
| ABS Regional population 2024-25 (cat. 3218.0; ERP at 30 June 2001–2025, 2025 preliminary), on ASGS 2021 boundaries | `abs_erp_regional` | `population`, `pop_series`, `growth`; the city-set threshold; SA2 ERP 2025 for dwellings GVA |
| ABS Australian National Accounts: State Accounts **2025-26** (cat. 5220.0), GSP and GVA by industry, current prices | `abs_state_accounts` | `gdp` (states, nation; cities as an estimate) |
| ABS Labour Force, Australia (cat. 6202.0, monthly; tables 1 and 10) | `abs_labour_force` | `unemployment_latest` (nation: seasonally adjusted; states: trend) |
| ABS Total Value of Dwellings (cat. 6432.0, quarterly; tables 1 and 2) | `abs_dwelling_prices` | `home_value` (capitals: median established house price; states and nation: mean dwelling price) |
| Regional Data Hub, Census 2021 Rent Affordability Indicator (RAID) by SA2 / state / Australia | `rdh_rent_affordability` | `rent_burden` |
| ABS ASGS 2021 allocation files (SA2 → SUA, SA2 → GCCSA/STE) | `abs_m1_city_set` | city set, `counties` (members), cross-border parts |
| ABS ASGS 2021 UCL points and GCCSA/SUA polygons | `abs_place_points` | `x`/`y`/`cell`, `footprint` |

* nation.json `year` = the latest ERP reference year (30 June), e.g. 2025. `vintage` = `"Census 2021 · ERP <year>"`, so
  the top bar reads **"Turn 2025 · Census 2021 · ERP 2025"**. `census_year` **(new)** = 2021. `growth_years` =
  `[2021, year]` everywhere (`check_growth` unchanged: it must end at `year`).
* Census-based values (`employed`, the worker yields, `jobs`, medians, `unemployment`, `rent_burden`, citizens.json) are
  **2021** values even though `population` is the ERP of `year`. Ratios of Census counts must use `census_population`
  **(new)**, the Census 2021 count of usual residents of the same area, never `population`.
* `gdp_year` = the year in which the State Accounts financial year **ends** (2025-26 → 2026); `gdp_vintage` names the
  release, e.g. `"ABS State Accounts 2025-26 (cities ≈ estimated)"`.
* Money is **Australian dollars**: nation.json `currency` **(new)** = `"AUD"`, and the Gold yield's `unit` is `"aud"`
  (US: `"usd"`; readers format both as `$`). Census money is nominal 2021 dollars.
* Census perturbation: the ABS randomly adjusts small cells, so categories do not add up exactly to published totals.
  Wherever a total is needed it is the **sum of the categories used** (stated per field below), so shares add to 1.

**Industries (ANZSIC 2006 divisions).** `jobs`, the yields and nation.json `industries` use 19 keys, the US keys minus
`management` (ANZSIC has no such division). nation.json `industries` maps each key to its ABS division name:

| key | ANZSIC division | key | ANZSIC division |
|---|---|---|---|
| agriculture | A Agriculture, Forestry and Fishing | finance | K Financial and Insurance Services |
| mining | B Mining | real_estate | L Rental, Hiring and Real Estate Services |
| manufacturing | C Manufacturing | professional | M Professional, Scientific and Technical Services |
| utilities | D Electricity, Gas, Water and Waste Services | admin | N Administrative and Support Services |
| construction | E Construction | public_admin | O Public Administration and Safety |
| wholesale | F Wholesale Trade | education | P Education and Training |
| retail | G Retail Trade | health | Q Health Care and Social Assistance |
| accommodation | H Accommodation and Food Services | arts | R Arts and Recreation Services |
| transportation | I Transport, Postal and Warehousing | other | S Other Services |
| information | J Information Media and Telecommunications | | |

`jobs[key]` = Census 2021 employed persons aged 15+ in that division, **by place of usual residence**. "Inadequately
described" and "not stated" industry are in no key, so `sum(jobs) <= employed`.

**Yields (AU).** Same five keys, icons and colours as the US; definitions (also each yield's `description`):

| Yield | Measure | unit |
|---|---|---|
| food | Census 2021 workers in A Agriculture, Forestry and Fishing, where they live | workers |
| production | Census 2021 workers in C Manufacturing + E Construction + B Mining, where they live | workers |
| gold | GDP per year, current prices (States: GSP as published. Cities: **estimated**, see below. Nation: Australia's total from the same release) | aud |
| science | Census 2021 workers in M Professional, Scientific and Technical Services + J Information Media and Telecommunications, where they live | workers |
| culture | Census 2021 workers in R Arts and Recreation Services, where they live | workers |

Amenities (not a yield) stay `unemployment` and `rent_burden` as below.

**Housing and unemployment (AU M1 decisions).**

* `rent_burden` = renting households paying **more than 30%** of household income on rent ÷ all renting households
  (Census 2021 RAID, `rdh_rent_affordability`; cities: SA2 counts summed over `counties`; states and nation: the
  published STATE / AUS rows). The UI and Almanac say "more than 30% of income".
  It is a share of renting households, not rent ÷ income.
* `home_value` (AUD) and `home_value_basis` **(new)**:
  * capitals (`kind` "gccsa"): ABS Total Value of Dwellings table 2, **median price of established house transfers**
    for the capital city, latest quarter. Official: not an estimate, no ≈;
  * states and the nation: table 1, **mean price of residential dwellings** (a mean, labelled "mean");
  * other cities: `null` (no official figure; the UI shows "–"). Never derived from mortgages or "Rest of state".
  * `home_value_basis` = `{"stat": "median"|"mean", "what": "established house transfers"|"residential dwellings",
    "period": "2026-Q3", "source": "abs_dwelling_prices"}`, or `null` when `home_value` is null.
* `median_mortgage` **(new)**: Census 2021 median mortgage repayment, $/month (G02), on every row. A housing-cost line
  of its own; never shown as home value.
* `unemployment` (every row) = Census 2021 unemployed ÷ labour force. Cities are compared only with
  `nation.unemployment` (Census 2021 Australia), never with Labour Force rates.
* `unemployment_latest` **(new)** on states.json rows and nation.json `nation` (null when not built):
  `{"rate": 0.0486, "period": "2026-10", "basis": "Seasonally Adjusted"|"Trend", "source": "abs_labour_force"}`
  (`basis` is the ABS series type, verbatim).
  Nation: the seasonally adjusted Australia rate (**the top bar shows this**, labelled with its month). States: the
  **trend** series for all eight (NT and ACT have no seasonally adjusted series). Cities have none.

**Estimates: the `estimates` list (new).** Every city row, state row and nation.json `nation` carries
`"estimates": [field paths]`, the fields whose value is a modelled estimate rather than a published statistic. Paths are
top-level keys (`"gdp"`) or `"yields.<key>"` (`"yields.gold"`). The UI prefixes ≈ to every listed value and to values
derived from them (GDP per person, `ranks.gdp`, `ranks.gdp_per_capita`, `ranks.gold`, shares of national GDP) and the
tooltip/Almanac quotes the gold yield's `description` for the method. In AU M1: every city has
`["gdp", "yields.gold", "gdp_by_state"]`, except a city whose SA2s are a whole state or territory (8ACTE = the ACT):
its `gdp` is that GSP as published, so `[]`; states have `["gdp_outside_cities"]` and the nation `[]` (GSP and GDP
are published). `[]` means nothing is estimated;
absent (US files) means `[]`. This is separate from the US `gdp_estimated` (a list of *industries* with an apportioned
county figure), which stays `null` in AU M1.

**City GDP estimate (Gold).** The ABS publishes no GDP for cities. For each city and each state `s` it overlaps (`part`
= the city's SA2s in `s`; one part except for the cross-border SUAs 1001 Albury–Wodonga, 2012 Mildura–Buronga and
3007 Gold Coast–Tweed Heads):

```
gva(part) = Σ_division  GVA(s, division) × jobs_pow(part, division) / jobs_pow(s, division)
          + GVA(s, ownership of dwellings) × ERP2025(part) / ERP2025(s)      // SA2 ERP at 30 June 2025
gdp(part) = gva(part) × GSP(s) / Σ GVA(s, ·)        // taxes less subsidies + statistical discrepancy, pro rata
gdp(city) = Σ parts;  gdp_by_state = {abbr: gdp(part)}, each rounded to the nearest A$1 million
```

`GVA`/`GSP` from State Accounts 2025-26 (current prices); `Σ GVA(s, ·)` is "Total all industries" (the 19 divisions +
ownership of dwellings). `jobs_pow` = WPP W09 employed persons by division **by place of work**, summed over SA2s; the
pseudo place-of-work rows (x9499, x9799) and "inadequately described"/"not stated" industry are left out of numerator
and denominator, which spreads their output pro rata. Applied to every SA2 of a state the parts add back exactly to
GSP(s). Assumption, stated in the description: output per worker in a division is the same across a state.

* `gdp_by_state` **(new, cities)**: `{abbr: aud}`, the city's state parts (one key except for the three cross-border
  cities); the values sum to `gdp` (to rounding). In `estimates` with `gdp`.
* `gdp_outside_cities` **(new, states)**: `gdp − Σ` of the `gdp_by_state[abbr]` of every city in the state, the ≈ output
  of the rest of the state (rural areas, mines, towns under 30,000). Listed in the state's `estimates`. The state panel
  may say "≈ X% of <state> GSP is produced outside its cities".
* **Reconciliation** (`pipeline check`, FAIL otherwise): for every state, `Σ_cities gdp_by_state[abbr] +
  gdp_outside_cities == gdp` within A$1 million per city, `gdp_outside_cities >= 0`, and `gdp` is the published GSP. The description must say "estimate", name the method in one sentence and the year mismatch (Census 2021 jobs ×
GSP `gdp_year`). If State Accounts or place-of-work data is missing for a state, the city's `gdp` and `yields.gold` are
`null` (never 0) and stay in `estimates`.

**cities.json (AU).** A list sorted by `population` (ERP), descending. The city set is decided once, from ASGS 2021:

* the **8 Greater Capital City Statistical Areas** (1GSYD, 2GMEL, 3GBRI, 4GADE, 5GPER, 6GHOB, 7GDAR, 8ACTE), whatever
  their size; and
* every **Significant Urban Area** with ERP ≥ 30,000 at **30 June 2025** (ABS Regional population 2024-25, released
  31 March 2026), **except** an SUA with at least half of its Census 2021 usual residents inside a capital GCCSA (it is
  part of that capital: the capital-city SUAs 1031, 2011, 3002, 4001, 5009, 6003, 7002, 8001, and 1010 Central Coast,
  wholly inside Greater Sydney). The "Not in any Significant Urban Area" pseudo-SUAs are never cities.

**The list is frozen** (8 GCCSAs + 42 SUAs = **50 cities**) against that ERP vintage, in the pipeline config and here, so
a later ERP revision cannot silently add or drop a city; changing it is a contract change. nation.json `city_set`
**(new)** names the rule and vintage for the Almanac. The 42 SUAs: 1001 1003 1005 1006 1011 1012 1021 1025 1026 1027
1028 1032 1035 1036 2003 2004 2008 2012 2016 2018 2020 2021 3003 3004 3006 3007 3009 3011 3014 3015 3016 3017 4002
4007 5001 5003 5004 5006 5007 6002 6004 7001. Cross-border cities list both states: 1001 `["NSW", "VIC"]`, 2012
`["VIC", "NSW"]`, 3007 `["QLD", "NSW"]`.

Per city, every US key with these AU meanings:

```jsonc
{
  "id": "1GSYD",                  // GCCSA code (capitals, /^[1-8][A-Z]{4}$/) or 4-digit SUA code "2008" (others)
  "kind": "gccsa",                // (new) "gccsa" (a state or territory capital) | "sua"
  "name": "Sydney",               // GCCSA name without "Greater "; ACT → "Canberra". SUA: its name with " - " as "–"
  "full": "Greater Sydney (Greater Capital City Statistical Area)",   // ABS name + "(Significant Urban Area)" for SUAs
  "states": ["NSW"],              // postal abbrs (world.json states), largest share of ERP 2025 first
  "metro": true,                  // always true in AU (ASGS has no metro/micro split; the city floor is 30,000)
  "capital": false,               // the national capital only: true for 8ACTE (Canberra)
  "x": 1.0, "y": 2.0, "cell": 3,  // the point of the city's largest UCL 2021 (Urban Centre and Locality) inside it
                                  // (abs_place_points UCL_PT; for cross-border SUAs the larger part), in map km
  "population": 5450496,          // ERP at nation.json year (so it equals pop_series[year])
  "census_population": 5231147,   // (new) Census 2021 usual residents: the denominator for Census-based shares
  "employed": 2493514,            // Census 2021 employed persons 15+, place of usual residence
  "yields": {"food": 1, "production": 1, "gold": 1, "science": 1, "culture": 1},   // any may be null
  "jobs": {"agriculture": 1, "...": 1},           // the 19 keys above
  "median_income": 109876,        // Census 2021 median total household income, $/week × 52 (annual)
  "median_rent": 2042,            // Census 2021 median weekly rent × 52 / 12 (monthly, like the US key)
  "median_mortgage": 2427,        // (new) Census 2021 median mortgage repayment, $/month
  "home_value": 1450000,          // capitals: ABS median established house price; other cities null (see Housing)
  "home_value_basis": {"stat": "median", "what": "established house transfers", "period": "2026-Q3",
                       "source": "abs_dwelling_prices"},   // (new) null when home_value is null
  "unemployment": 0.0512,         // Census 2021 unemployed ÷ labour force (15+), place of usual residence
  "rent_burden": 0.353,           // renting households paying more than 30% of income on rent (RAID), 0..1
  "gdp": 5.2e11, "gdp_year": 2026,                 // estimate (see above); null if unavailable
  "gdp_by_state": {"NSW": 5.2e11},                 // (new) the state parts of the estimate
  "gdp_by_industry": null, "gdp_undisclosed": null, "gdp_estimated": null,   // Economy tab: M3
  "estimates": ["gdp", "yields.gold", "gdp_by_state"],   // (new) see "Estimates" ([] for 8ACTE)
  "growth": 0.0412, "growth_years": [2021, 2025],  // ERP(year) / ERP(2021) − 1, both on ASGS 2021 borders
  "counties": ["102011028", "..."],                // member SA2 codes (9-digit ASGS 2021), sorted
  "footprint": [1234, 1235],                       // AU land cells, sorted (rule below)
  "pop_series": {"2021": 5259764, "...": 1, "2025": 5450496},  // ERP, every year 2021..year; null years allowed
  "ranks": {"population": 1, "gdp": 1, "gdp_per_capita": 3, "growth": 20,
            "food": 2, "production": 1, "gold": 1, "science": 1, "culture": 1},
  "peers": ["2GMEL", "3GBRI", "..."]
}
```

* **`counties` holds SA2 codes** (the contract keeps the US key, as for county `geoid` → SA2 in M2). Both GCCSAs and
  SUAs are whole aggregations of SA2s in ASGS 2021, so membership is the ABS allocation, with no splitting. The UI
  calls them "areas (SA2)" in AU; counties.json (the per-member table) arrives in M2, until then the table is absent.
* **`footprint`** (AU rule): a land cell (`owner >= 0`) belongs to a city when at least 4 of its 7 sample points (the
  same centre + 6 points the US uses for `county_samples`) fall inside one of the city's SA2s (equivalently, the
  GCCSA/SUA polygon). The city's own `cell` is always included. A cell is in at most one footprint by this rule (the
  city with more of its points wins; ties go to the larger city), but a city's own `cell` may also sit in a bigger
  neighbour's footprint. GCCSAs are large (Greater Sydney ≈ 12,400 km², several hexes); most SUAs are one hex.
* **`growth` / `pop_series`**: ABS regional ERP is published on current (2021) boundaries for every year, so growth is
  like for like. Nulls and the ±25 % cap as in the US. `population` equals `pop_series[str(year)]`.
* **`ranks`**: among all AU cities, as in the US. **`peers`**: 5 nearest by population, as in the US.
* Unknown stays `null` (e.g. an SUA the place-of-work table misses: `gdp` null). Never 0.

**states.json (AU M1).** One row per world.json state (8, same order), with `fips`, `abbr`, `name`, `label`, `land`,
`energy` (still `null` until resources, M3) as in M0, and now real values for every economic key, with the same AU
meanings as a city: `population` (ERP, `year`), `census_population`, `employed`, `yields` (Gold = **GSP**, published,
not an estimate), `jobs`, `median_income`, `median_rent`, `median_mortgage`, `home_value` (mean dwelling price) +
`home_value_basis`, `unemployment` (Census 2021), `unemployment_latest` (Labour Force trend), `rent_burden`, `gdp`
(GSP), `gdp_year`, `gdp_outside_cities`, `gdp_by_industry`/`gdp_undisclosed`/`gdp_estimated` (`null`), `growth`,
`growth_years`, `estimates` (`["gdp_outside_cities"]`), and `ranks: {yieldKey: 1..8}` (1 = largest). States use the
ABS STE totals: Jervis Bay Territory (Other Territories) is **not** added to NSW's statistics even though NSW owns its
hex.

```jsonc
"unemployment_latest": {"rate": 0.041, "period": "2026-10", "basis": "Trend", "source": "abs_labour_force"}
```

`unemployment` stays the Census 2021 rate (comparable with cities); the state panel's headline rate is
`unemployment_latest.rate`, labelled with its `period` and "Trend".
The state panel's other parts come from existing data: "top industries" from `jobs`, "biggest cities" from
cities.json rows whose `states` contain the state's `abbr`.

**nation.json (AU M1).**

```jsonc
{
  "vintage": "Census 2021 · ERP 2025", "year": 2025, "census_year": 2021,          // census_year: (new)
  "gdp_vintage": "ABS State Accounts 2025-26 (cities ≈ estimated)",
  "currency": "AUD",                                                              // (new)
  "city_set": "8 capital GCCSAs + SUAs with ERP ≥ 30,000 at 30 June 2025 (Regional population 2024-25); frozen",  // (new)
  "nation": { /* Australia, the economic shape as a state (no gdp_outside_cities), "estimates": [],
               "unemployment_latest" seasonally adjusted, home_value = mean dwelling price */ },
  "yields": [{"key": "gold", "icon": "y-gold", "emoji": "💰", "label": "Gold", "color": "#f2c94c", "unit": "aud",
              "description": "Gross domestic product … States: … Cities: an estimate …"}],   // the five, AU text
  "industries": {"agriculture": "Agriculture, Forestry and Fishing", "...": "…"}     // the 19 ANZSIC keys
}
```

`nation` is Australia as the ABS publishes it (Census "Australia", ERP "Australia", State Accounts "Australia"), so it
includes Other Territories and the 8 states sum to slightly less. Top bar: Population = `nation.population` (ERP),
the yields, Unemployment = `nation.unemployment_latest.rate` (Labour Force, seasonally adjusted, with its month).

**citizens.json (AU M1, lazy).** Written in AU from M1 (drop `citizens` from the AU `absentData` in
`web/js/app/locale.js`). Same top-level shape and row shape as the US file (below), from Census 2021 GCP DataPacks:
`"vintage": "Census 2021"`, `"year": 2021`, `"sources": ["abs_census_gcp_2021"]`, `figures` `{workforce: 20, age: 10,
commute: 10}`, the same `rule` (specialist ≥ 1.5× / ≤ 0.67× the **Australian** share, `min_share` 0.01, up to 4 high
and 2 low), `national` = Australia, `cities` = every cities.json id. Row keys stay `workforce, age, commute, education,
nativity`; their categories change. Each group entry keeps `key`, `label`, `icon` (c-*), and `lines` = the DataPack
table and columns summed (free text for the Almanac, e.g. `"G60B P_Tot_Managers"`). Tables: workforce G60B, age G04A/B
(single years), commute G62, education G49B (age bands 25_34 … 85ov) with G01 persons 25+, nativity G09; median age G02.
Differences from the US:

* `reliable` is always `true` (the Census is a full count, not a survey); the "micropolitan" warning never shows.
* `total` = the sum of the row's category counts (perturbation, see above); "not stated" and "inadequately
  described" are in no category and not in the total.
* `base` **(new, AU rows)**: the row's universe from published totals minus what the row leaves out: workforce = G43
  employed − occupation not stated; age = G01 persons; commute = G43 employed − did not go to work − not stated;
  education = G01 persons 25+ − level inadequately described / not stated (25+); nativity = G01 persons − birthplace
  not stated. `pipeline check` fails when `|total / base − 1| > 5%` or when a category is exactly 0 in an area of over
  10,000 people; the build also fails when `nativity.foreign_born` is more than 1 point off G01's
  Birthplace_Elsewhere ÷ (Australia + Elsewhere). Every DataPack column is read from an explicit table (column
  names such as `P_Tot_Tot` repeat across tables). Degree shares are of people **aged 25+** (QuickStats uses 15+).
* Category keys (display order) and what they count:

| row (UI title) | universe | categories |
|---|---|---|
| workforce (Workforce, by occupation) | employed persons 15+ | ANZSCO 2013 major groups: `managers` 1, `professionals` 2, `technicians_trades` 3 Technicians and Trades Workers, `community_personal` 4 Community and Personal Service Workers, `clerical_admin` 5 Clerical and Administrative Workers, `sales` 6 Sales Workers, `machinery_drivers` 7 Machinery Operators and Drivers, `labourers` 8 |
| age (Generations) | all usual residents | `child` 0–17, `young` 18–34, `midlife` 35–64, `elder` 65+ (as US); `age.median` = Census median age |
| commute (Method of travel to work, Census day 10 Aug 2021) | employed persons who travelled to work or worked at home (excludes "did not go to work" and not stated) | `drove_alone` car as driver (only method), `carpool` car as passenger (only), `transit` train, bus, ferry or tram as the only method, or two or three methods including a train or bus, `walk` walked only, `other` bicycle, motorbike, taxi/ride share, truck, other, and the remaining two/three-method combinations, `home` worked at home |
| education (Highest non-school qualification) | persons 25+ | `no_qualification` persons 25+ (G01) minus everyone in G49B (incl. level not stated), `certificate` Certificate I–IV and level not further defined, `diploma` Advanced Diploma and Diploma, `bachelors` Bachelor Degree, `postgraduate` Graduate Diploma, Graduate Certificate and Postgraduate Degree; `education.bachelors_plus` = (bachelors + postgraduate) / total |
| nativity (Origins, country of birth) | all usual residents | `australia` born in Australia, `english_speaking` born in the main English-speaking countries (England, Scotland, Wales, Ireland, New Zealand, USA, Canada, South Africa: the G09 columns), `other_overseas` born in any other country; country not stated is excluded; `nativity.foreign_born` = (english_speaking + other_overseas) / total. No `born_in_state` (the Census does not ask the state of birth) |

* The commute row carries the lockdown caveat in `rows.commute` text: on Census day 2021 Greater Sydney and Greater
  Melbourne were in COVID-19 lockdown, so working at home is far above normal there.
* The UI's US-only wording (`PHRASE`/`SHORT` for these rows, "U.S." comparisons) needs AU entries for the new keys;
  until then it falls back to the file's `label`.

**sources.json (AU M1).** Shape unchanged. Adds one entry per source in the table above that the build used
(`abs_m1_city_set`, `abs_erp_regional`, `abs_census_gcp_2021`, `abs_census_wpp_2021`, `abs_state_accounts`,
`rdh_rent_affordability`, `abs_labour_force`, `abs_dwelling_prices`, `abs_place_points`), each with `vintage` and the
exact files. Each entry's `used_for` names the fields it covers (e.g. `rdh_rent_affordability`: "Rent burden"), so
the Almanac can find a source by what it covers. Readers should still take ids from the data (`citizens.json`
`sources`, …).

**Checks (pipeline/check.py).** For region `au`: city ids match the GCCSA/SUA patterns above (not 5-digit CBSA) and
are exactly the frozen list; `counties` are 9-digit SA2 codes; exactly one `capital` (8ACTE); `kind` matches the id;
the Gold unit is `aud` and nation `currency` `AUD`; `estimates` is a list of known paths; `population ==
pop_series[year]` when both are set; `home_value` non-null only with a `home_value_basis` (and null for SUAs);
`unemployment_latest` shape; the GSP reconciliation above.

### AU M2: SA2 lenses, hex residents, member-SA2 table, Almanac Lenses and Sources

Milestone M2 fills lenses.json, writes counties.json (the small-area file; the US name stays, it holds **SA2s** in
AU), gives world.json its SA2 list and adds the M2 sources to sources.json. Every key keeps its US name and meaning
unless a rule below says otherwise; **(new)** keys are optional for US readers. Advisors stay gated until M4. A
hand-made fixture with fake values is in `auciv/tests/fixtures/m2_lenses_fixture/` (never copy it to `web/data/`).
Until the M2 builders land, the M0/M1 rules (`lenses: []`, no counties.json, `county` all −1) stay valid.

**Sources (vetted: `docs/AU_SOURCES.md` "M2", 2026-12-01).** Table and column ids are in AU_SOURCES; this section
fixes what each lens measures. Source ids: `abs_sa2_2021` (SA2_GEN polygons and the SA2_PT points), `abs_lga_2021`
(LGA_GEN polygons, for `disasters`), `abs_census_gcp_2021` (+ the SA2 GCP DataPack), `abs_erp_regional` (SA2 ERP,
DS0003 Table 1), `abs_seifa_2021_sa2` (SEIFA 2021 SA2 cube, sheet `Table 2`), `nema_drfa_activations` (DRFA Activation
History by LGA, CC BY 2.5 AU), `dea_land_cover` (via world.json `pct`). Earlier drafts of this section used `home`,
`abs_seifa_2021` and **[R]** marks; those are replaced as listed in the changelog.

**SA2 → hex (one method for every SA2 lens).**

* Small areas: ASGS 2021 SA2s from `abs_sa2_2021` (SA2_GEN polygons; the **representative point** of an SA2 is its
  ABS `SA2_PT` point, layer 2 of the same service). **Excluded**: pseudo-SA2s with no geometry
  (codes ending 9499 "No usual address", 9799 "Migratory - Offshore - Shipping", `ZZZZZZZZZ`), Other Territories
  SA2s except Jervis Bay (Christmas Island, Cocos (Keeling) Islands, Norfolk Island), and SA2s whose representative
  point is off the grid or more than 8 hex rings from AU land (Lord Howe Island). Jervis Bay (901031003) is mapped and reported under `"NSW"`, as for ownership. The build prints
  the excluded codes; they are in no file.
* **world.json (AU, from M2)**: `counties` = the mapped SA2s in ascending code order, `{"geoid": "801011001", "name":
  "Aranda"}` (ABS name verbatim); `county[cell]` = the hex's **main SA2**: on a land cell, first the state whose SA2s
  give it the most residents (the weights below; a tie goes to the owner state), then that state's SA2 giving it the
  most residents. So a border hex owned by NSW but full of Canberrans is named by an ACT SA2. A cell with no residents
  takes the SA2 with the most of its 7 sample points, the owner state's first; −1 on water, foreign land, or a cell no
  SA2 reaches. `pipeline check` FAILs when a populated hex's SA2 is not of the state holding most of its residents. `_world.county_samples[cell]` = the 7 SA2 indices of an AU land cell's sample points
  (centre + 6, as in the US; −1 for a point in no SA2), `[]` for other cells. Expected world.json growth ≤ 150 kB.
* **Weights**: each SA2's people `P` = ERP at nation.json `year` (`abs_erp_regional`, SA2 level). An SA2 hit by `h`
  of its `H` sample points (over all cells) gives `P × h / H` people to each cell it hits (area-share: a sample point
  stands for 1/7 of the hex). An SA2 hit by **no** sample point (most inner-city SA2s are far smaller than a
  1,624 km² hex) gives all of `P` to the cell holding its representative point, moved to the nearest AU land cell of
  its state if that cell is water. Every mapped SA2's people are counted exactly once.
* **Hex values**: `residents[cell]` = Σ people from its SA2 parts. `density` = residents ÷ (hex area × land samples ÷ 7).
  Every other SA2 lens = the people-weighted mean of its parts' SA2 values, skipping parts whose value is null (null if
  none has one). A **category** lens sums each category's SA2 count × (part people ÷ `P`) over the parts and takes the
  largest (null if all are 0). An SA2 with `P = 0` adds no weight: its hex gets `residents` 0 and density 0 (real
  zeros), and null for the other SA2 lenses if no part has people.
* **SA2 values from Census ratios are null** when the ratio's denominator is under 50 (small-cell perturbation makes
  them noise) or when the ABS publishes no figure. A Census **median of 0** (G02, SA2s with no or very few people)
  means "not available" and is **null**. SEIFA: the 101 real SA2s the ABS leaves unscored (`Table 6`) are null.
* LGA-only data (disasters) reaches SA2s first: an SA2 takes the value of the ASGS 2021 LGA (`abs_lga_2021` LGA_GEN)
  that contains its representative point (if none does, the LGA found at the nearest of 12 points on rings of
  1, 2, 5 and 10 km around it; else null); the SA2 value is then spread
  like any other (people-weighted mean). DRFA rows carry ASGS 2021 LGA codes, so no name matching is needed.

**lenses.json (AU M2).** The US shape (keys, formats, categorical rules above under "lenses.json") with these additions:

```jsonc
{
  "vintage": "Census 2021 (SA2) · ERP 2025",
  "method": "Each hex is sampled at 7 points …",   // (new) the SA2 → hex rule and the domain rule in plain words, + the Census
                                                   // perturbation caveat; the Almanac Lenses page quotes it verbatim
  "groups": [{"id": "people", "name": "People"}, …],  // only groups that have a lens, in the order below
  "lenses": [{
    "id": "age", "group": "people", "name": "Median age", "icon": "l-age", "emoji": "🎂",
    "unit": "years", "format": "years", "scale": "linear", "domain": [31, 52], "ramp": ["#00224e", "…"],
    "higher_is": "neutral", "source": "abs_census_gcp_2021", "description": "… Colours span the 2nd–98th …",
    "note": null,                                  // legend caveat, required for the lenses marked below
    "estimate": false,                             // (new) true: the UI prefixes ≈ to the hex value (density only)
    "national": {"value": 38.0, "label": "Australia", "basis": "published"},   // (new) "vs Australia"; or null
    "values": [number|null]                        // per cell, null on non-AU cells
  }],
  "residents": {                                   // (new) estimated residents per hex, for the tooltip
    "values": [int|null], "year": 2025, "source": "abs_erp_regional", "estimate": true,
    "rule": "ERP at 30 June 2025 of each SA2, spread over hexes by area share (7 sample points) …"
  }
}
```

* **format** gains `"index"` **(new)**: a dimensionless score, printed as a whole number with thousands separators and
  no unit suffix (the unit goes on the legend's unit line). The other formats are unchanged (`int|usd|pct|float|
  minutes|years|category`); `scale` stays `log|linear`. `usd` values are Australian dollars, and their units
  say so: `"A$ per year"` (income), `"A$ per week"` (rent). No unit, note or description uses a bare `$` or mentions
  the US or usaciv: each states the AU definition plainly.
* **domain** (area + residents rule, `pipeline/build/au_scale.py` `au_domain`): the union of the area percentiles
  (2nd–98th of the non-null hex values on AU land cells) and the **population-weighted** percentiles (2nd–98th with
  each hex weighted by `residents`), widened to include `national.value`, then rounded outward to 2 significant
  digits (positive values only on a log scale). Area percentiles alone let the outback set the scale, so cities
  saturated (88% of residents at the top of `density`); the residents percentiles give the inner cities their own
  colours (`density` reaches the inner-city hexes, about 2,000 people/km² at 50 km hexes). The description ends with
  "Colours span the 2nd–98th percentile of hexes by area and by residents, whichever reaches further, and always
  include the Australian value …", and `method` says the same. Fixed domains: categories `[0, n−1]`; `faith`
  `[0, 100]` (as the US). Both ends finite. Values beyond the domain draw at the end colours.
* **ramp**: 6 stops dark → light; a lens with a US id reuses the US ramp; categories' colours as listed below.
* **national** `{value, label: "Australia", basis}` or `null`: `basis` `"published"` = the same formula on the ABS
  Australia (AUS) row of the same release (Census lenses: medians as published by QuickStats, ratios from the AUS
  counts; density = ERP Australia ÷ Australia's area), `"definition"` = fixed by the index (IRSD: 1,000), `"map"` =
  computed over all AU land samples (land lenses). For a category lens `value` is the category index of Australia's
  largest. `disasters` has `null` (no national figure). The UI shows it as "Australia: …" in the legend and tooltip.
* **Rounding** of hex values: pct 3 decimals; years, float 1 decimal; usd nearest 100 from $10,000 up, else whole
  dollars (weekly rent); index, int, category whole numbers; density 1 decimal (2 under 10, 4 under 0.01). `residents` whole numbers.
* **Null handling**: `null` on every non-AU cell and as stated in the method; never 0 for unknown. `check` WARNs when
  more than 5% of AU land cells are null for a lens that is not a land lens (as the US `LENS_NULL_WARN`; huge
  near-empty SA2s such as SA's "Western", 144 people over about 85 hexes, are null for ratios below 50).
* **A dropped lens is simply absent**: no placeholder, no null array; a group left empty is left out of `groups`.
  Readers must look lenses up by id (the default quick row `density, income, bachelors` skips missing ids) and never by
  position. The order of the present lenses is the order of the table.

The AU lens set (ids are a contract with the front end, which may link to them; icons fall back to the emoji):

| id | group | name | format · scale | unit | higher_is | source | SA2 value | note (legend caveat) |
|---|---|---|---|---|---|---|---|---|
| `density` | people | Population | int · log | people / km² | neutral | abs_erp_regional | (hex rule above); `estimate: true` | |
| `age` | people | Median age | years · linear | years | neutral | abs_census_gcp_2021 | Census median age of persons | |
| `foreign_born` | people | Born overseas | pct · linear | share of residents born overseas | neutral | abs_census_gcp_2021 | born overseas ÷ (born in Australia + overseas); not stated excluded (as citizens `nativity`) | |
| `veterans` | people | Veterans | pct · linear | share of people 15+ who previously served in the ADF | neutral | abs_census_gcp_2021 | G22 previously served, not currently serving ÷ (persons 15+ − service not stated); current members not counted | required: first asked in 2021; people aged 15 and over; includes brief and Reserves-only service |
| `income` | prosperity | Income | usd · linear | A$ per year | good | abs_census_gcp_2021 | median total household income A$/week × 52 (as cities `median_income`) | |
| `rent` | prosperity | Median weekly rent | usd · log | A$ per week | neutral | abs_census_gcp_2021 | G02 median weekly rent as published (0 → null); stands in for Home value | required: Census 2021 rents, a housing-cost stand-in: no free SA2 home-value data exists; public and community housing rents lower some medians |
| `irsd` | prosperity | Disadvantage (SEIFA IRSD) | index · linear | IRSD score: higher = less disadvantaged | good | abs_seifa_2021_sa2 | SEIFA 2021 IRSD score (`Table 2` col D); no hex decile (a hex mixes SA2s); stands in for Poverty | required: higher score = less disadvantaged; an area index, not a poverty rate; hexes average SA2 scores |
| `bachelors` | knowledge | Degrees | pct · linear | adults 25+ with a bachelor degree or higher | good | abs_census_gcp_2021 | (bachelor + postgraduate, 25+) ÷ (persons 25+ − qualification level not stated or inadequately described, 25+), exactly as citizens `education.bachelors_plus` (Australia 32.0%) | |
| `commute` | life | Public transport | pct · linear | share of people who travelled to work by public transport | neutral | abs_census_gcp_2021 | G62 train, bus, ferry or tram as one method, or two/three methods including a train or bus ÷ (persons − worked at home − did not go to work − method not stated). The Census has no travel time, so this replaces minutes | required: Census day 10 Aug 2021, Sydney and Melbourne in lockdown |
| `homeownership` | life | Homeowners | pct · linear | occupied private dwellings owned by their residents | neutral | abs_census_gcp_2021 | (owned outright + with a mortgage) ÷ occupied private dwellings with tenure stated | |
| `health` | life | Long-term conditions | pct · linear | share of people with a long-term health condition (age-standardised) | bad | abs_census_gcp_2021 | age-standardised share with one or more long-term health conditions (method below); stands in for Wellbeing | required: "Age-standardised; self-reported, Census 2021" (doctor-diagnosed conditions, so it also reflects access to doctors) |
| `faith` | faith | Religion | float · linear, domain `[0, 100]` | affiliated per 100 residents who answered | neutral | abs_census_gcp_2021 | 100 × (persons − secular/other spiritual/no religion − not stated) ÷ (persons − not stated), 1 decimal | required: self-reported affiliation on an optional question, not attendance or congregation counts |
| `faith_tradition` | faith | Largest religion | category | largest religious group | neutral | abs_census_gcp_2021 | the largest category below among people stating a religion (no religion is not a category); ties go to the earlier category; no stated religion → null | required: as `faith`; can be a plurality of a small share |
| `disasters` | hazards | Disasters | int · linear | DRFA activations since Sept 2017 | bad | nema_drfa_activations | distinct `agrn` activations naming the SA2's LGA with `disaster_start_date` ≥ 2017-09-08 (LGA rows only: suburb `SAL` rows and rows with no `hazard_type`, i.e. non-natural events, are left out); hex = people-weighted mean rounded to a whole number; 0 = none (a real zero) | required: an activation is an administrative decision that unlocks joint funding, not a measure of damage; state practice differs; since Sept 2017 only |
| `forest` | land | Forest | pct · linear | share of land | neutral | dea_land_cover | world.json `pct.forest` ÷ 100 per hex (not via SA2s); null where `cover` is 0 | |
| `farmland` | land | Cropland | pct · linear | share of land | neutral | dea_land_cover | `pct.crop` ÷ 100 | required: grazing on native or sown pasture is not counted (DEA does not separate it) |
| `developed` | land | Built-up | pct · linear | share of land | neutral | dea_land_cover | `pct.developed` ÷ 100 | |

Not in AU (absent): `home` (→ `rent`; no free SA2 home value), `poverty` (→ `irsd`), `broadband` (no Census question
since 2016), `uninsured` (universal Medicare), `amenities` (→ `health`). New icons `l-rent` (🏘️), `l-irsd` (⚖️),
`l-health` (🩺) and `l-transit` (🚆, the `commute` lens); the rest reuse the US icons. Ramps run from the
**lowest value at `ramp[0]`** to the highest at the end; for `irsd` that is low score (more disadvantaged) first.

**`health` method (direct age standardisation).** Census 2021 G20 "count of selected long-term health conditions by
age": for each SA2 and each of the nine age bands `a` (0–14, 15–24, 25–34, 35–44, 45–54, 55–64, 65–74, 75–84, 85+),
`r_a` = persons with one or more conditions ÷ (persons − condition not stated) in that band. The SA2 value is
`Σ_a w_a r_a / Σ_a w_a` over the bands with at least one stated person, where `w_a` = Australia's stated persons in
band `a` ÷ all stated persons (the 2021 Australian population as the standard). Null when the SA2's stated persons
are under 50. Australia's own value equals its crude share (`national`, basis `published`). The weights are printed in
the lens `description`.

`faith_tradition` categories, in this order (`{id, name, color, description}`), from the Census religious affiliation
groups: `catholic` Catholic #e3b23c · `anglican` Anglican #4f7cc0 · `uniting` Uniting Church #8a5bb5 ·
`other_christian` Other Christian (Presbyterian and Reformed, Baptist, Pentecostal, Lutheran, other and nfd) #6b4423 ·
`orthodox` Orthodox (Eastern, Oriental and Assyrian Apostolic) #2f9e95 · `islam` Islam #5f9e3f · `buddhism` Buddhism
#e88fb0 · `hinduism` Hinduism #d0452a · `other` Other religions (Judaism, Sikhism, Australian Aboriginal Traditional
Religions, other religious groups) #9a9aa8. `other_christian` = Christianity total − the four Christian categories.

**Hex tooltip (AU).** On every AU land cell with `residents.values[cell] != null`, whatever lens is active, one line:
**"≈ 12,000 residents · ≈ 7.4 /km²"** from `residents.values[cell]` and the `density` lens value. Both always carry ≈
(spread by area share). Residents print as 2 significant figures (nearest 10 under 1,000); 0 prints "no residents
(ERP 0)". The SA2 line is `world.json counties[county[cell]].name` (the hex's main SA2). With a lens active
the lens line adds ≈ when the lens has `estimate: true` and "· Australia X" from `national`. Hexes show no
IRSD decile (a hex mixes SA2s); the SA2 decile is only in counties.json `irsd_decile`.

**counties.json (AU M2, lazy).** One row per mapped SA2, in world.json `counties` order (ascending SA2 code), same
column-oriented shape as the US file. The first 9 columns, exactly and in this order, then the
optional SEIFA pair (only what the City View member-SA2 table and the tooltips need; more columns need a contract
change):

| column | format | meaning |
|---|---|---|
| `geoid` | text | 9-digit SA2 code (ASGS 2021) |
| `name` | text | ABS SA2 name, verbatim |
| `state` | text | postal abbr of the SA2's state (Jervis Bay: `"NSW"`) |
| `population` | int | ERP at nation.json `year` (`abs_erp_regional`), as the lens weights |
| `land_km2` | km2 | ABS `area_albers_sqkm`, 1 decimal (2 under 10). **Total area including inland water**; key kept from the US |
| `density` | float | `population ÷ land_km2`, 1 decimal (2 under 10, 4 under 0.01); null if the area is null or 0 |
| `income` | usd | the `income` lens's SA2 value (Census 2021 median household income × 52), unit `"A$ per year"`; null as in the method |
| `cbsa` | text | the cities.json `id` whose `counties` contains the SA2, or null |
| `cell` | int | the AU land cell holding the SA2's representative point (nearest AU land cell of its state if water) |
| `irsd` | index | (optional, after `cell`) the SA2's SEIFA 2021 IRSD score, 1 decimal; null where unscored |
| `irsd_decile` | int | (optional, with `irsd`) the ABS decile within Australia, 1 = most disadvantaged |

* `vintage` = `"Census 2021 · ERP <year>"`. `fields[]` as in the US (`source` per column: `abs_sa2_2021`,
  `abs_erp_regional`, `abs_census_gcp_2021`, `abs_m1_city_set`). The City View footnote quotes `vintage`.
* **Mapping from cities.json**: every code in a city's `counties` is a counties.json `geoid` (cities never list
  pseudo-SA2s), and that row's `cbsa` is the city's id; the cities' SA2 sets are disjoint. For every city, Σ member
  `population` = the city's `population` (both ERP of `year`).
* **Loading**: lazy (`app.loadData("counties")`, on first City View open); drop `counties` from the AU `absentData` in
  `web/js/app/locale.js` once it is written. **Size budget ≤ 250 kB** uncompressed (≈ 2,450 rows × 9 columns,
  about 160 kB expected); `check` WARNs above it. lenses.json is eager: **≤ 2.0 MB** (≈ 17 lenses + `residents` over
  14,520 cells); `check` WARNs above it.

**sources.json (AU M2).** Shape unchanged; each entry's `used_for` names the lenses and columns it covers. Adds:
`abs_sa2_2021` (SA2 polygons, points, names, areas: the method, world.json `counties`, counties.json),
`abs_seifa_2021_sa2` (`irsd`, counties.json `irsd`/`irsd_decile`), `abs_lga_2021` and `nema_drfa_activations`
(`disasters`). Existing ids gain files: `abs_census_gcp_2021` the SA2 GCP DataPack (the Census lenses, `income`),
`abs_erp_regional` the SA2 ERP (`density`, `residents`, `population`), `dea_land_cover` (`forest`, `farmland`,
`developed`). Every lens `source` and counties.json field `source` is a sources.json id.

**Almanac (from data).** The Lenses page shows lenses.json `method` (not the US county text), then per lens its
`description`, `note`, scale/domain/unit, `national` ("Australia: …") and the source title (sources.json); dropped
lenses are not mentioned. The Sources page lists sources.json as is. No other Almanac data is needed.

**Checks (pipeline/check.py, region `au`, once lenses.json has lenses).** Lens ids are AU ids in table order; group,
format, scale and higher_is as in the table; the required `note`s; `national` shape (category: a valid index);
`estimate` true only on `density`; the domain is finite, equals the area + residents rule (except fixed domains)
and contains `national.value`; at most **10% of residents clipped** at either end of each non-category scale (at or
beyond the end, except a hex exactly at a natural limit that is also the end: 0, or 100% / 100 per 100), with the
shares reported per lens;
`national` within a small tolerance of the published Australia figure where one exists (QuickStats medians: age 38,
household income $1,746/week, rent $375/week; IRSD 1,000); no lens carries `deciles`; the categories of
`faith_tradition` are the ids above in order; `residents` shape (ints ≥ 0, null off AU land) and its total **equal** to Σ counties.json `population`
(mapped SA2 ERP; at most 1 person per city of slack; the build rounds residents by largest remainder); groups not empty. counties.json: the AU columns in order, 9-digit non-pseudo
`geoid`s, rows ascending (= world.json `counties`), `cbsa` consistent with cities.json, every city member present,
city population sums (FAIL beyond 0.1%), size budgets. world.json AU: `counties` mapped SA2s in ascending order and
`county` −1 off land.

### AU M3: resources, wonders, districts and the City View Economy, Workforce and Resources tabs

Milestone M3 fills resources.json and writes wonders.json and districts.json for Australia. It also fills the cities.json
Economy fields and states.json `energy`, and opens all four gated City View tabs: Districts, Economy, Workforce and
Resources. Advisors stay gated until M4. Ports, airports, freight (infrastructure.json, trade.json) and military
(military.json, the Encampment district) are also M4, so none of them is written in M3. Every key keeps its US name and
meaning unless a rule below says otherwise. **(new)** keys are optional for US readers. A hand-made fixture with fake
values is in `auciv/tests/fixtures/m3_fixture/` (never copy it to `web/data/`). Until the M3 builders land, the M0–M2
rules stay valid: resources.json has no types, and there is no wonders.json or districts.json.

**Sources (vetted).** `docs/AU_SOURCES.md` "M3" (researcher branch `docs/m3-sources`) lists URLs, licences and
caveats. Final source ids: `ga_major_power_stations`, `nemweb_registration`, `ga_battery_storage`, `lng_plants` (its file is the WA
LNG profile), `ga_aimr_2025`, `ga_operating_mines_2025` (resources); `dcceew_world_heritage` (wonders; UNESCO's
own data is a manual cross-check only, never a pipeline source: its open copy is CC BY-SA); `abs_census_wpp_2021`
(districts, Workforce), `abs_jobs_in_australia` (district pay and 1-year change), `abs_state_accounts` (Economy).
Readers always take ids from the data.

#### resources.json (AU M3)

The shape is the US shape ("resources.json" below: `types`, `items`, `summary`), plus the **(new)** keys here. With
it, `prepareResources` in `web/js/world.js`, the R toggle, the map icons, the state panel `energy` and the City View
Resources tab keep working unchanged. `category` stays `"energy"` or `"mineral"` (there is no `agri` in AU).

```jsonc
{
  "vintage": "GA Major Power Stations 2026 · AEMO MMSDM 2026-10 · GA AIMR 2025 · GA Operating Mines 2025",   // (new)
  "sources": ["ga_major_power_stations", "…"],                                     // (new) every id the types cite
  "ranking": {"rule": "score", "text": "Zoomed out, one icon per hex: …"},          // (new) the per-hex rule (below)
  "coverage_note": "Geoscience Australia's dataset predates many recent plants; …", // (new) shown in the Almanac
  "groups": [{"id": "power", "name": "Power stations", "category": "energy"}, …],   // (new) legend groups, in order
  "types": [{
    "id": "coal_plant", "name": "Coal power station", "category": "energy", "group": "power",   // group: (new)
    "emoji": "🏭", "icon": "r-coal_plant", "color": "#5a5a5a",
    "unit": "MW",                                                    // the unit of item `value`
    "value_kind": "capacity",                                        // (new) "capacity" | "resource_class"
    "threshold": {"min": 400, "unit": "MW", "per": "site",          // (new) per: "site" | "hex" | "operating" | "class"
                  "text": "Coal-fired stations of at least 400 MW, operating."},
    "description": "… states the threshold, the unit, the operating rule and the sources …",
    "source": "ga_major_power_stations", "sources": ["ga_major_power_stations", "nemweb_registration"]   // sources: (new)
  }],
  "items": [{
    "id": "coal_plant-bayswater",          // (new) stable: "<type>-<slug of name>", unique in the file
    "type": "coal_plant", "name": "Bayswater", "x": 0.0, "y": 0.0, "cell": 0,
    "value": 2640,                         // in the type's unit (see value_kind); null where allowed (below)
    "value_class": null,                   // (new) resource_class types: the AIMR class string, e.g. "100-500"; else null
    "value_text": "2,640 MW",              // (new) display string: "100–500 t (resource class)", "≈ 7.8 Mt/yr", "–"
    "value_year": 2026,                    // (new) the year of `value` (capacity: the registration or GA attribute
                                           // year; resource class: the AIMR status year); null with value null
    "detail": "4 units, NSW",
    "state": "NSW", "cbsa": "1035",        // cbsa: the city whose footprint holds the cell (rule below), or null
    "offshore": false,                     // (new) true: the site is at sea and `cell` may be a water cell
    "curated": false,                      // (new) true: the site list or position is hand-made (LNG plants)
    "estimates": [],                       // (new) estimated parts: ["point"] for a hand-placed point, ["status", "value"]
                                           // for a station outside the market registers, else []
    "data_note": null,                     // (new) a caveat the tooltip shows (string), or null
    "register": {"source": "nemweb_registration", "refs": ["BW01", "…"], "status": "current"},
                                           // (new) where the site's status comes from: the register, its entries
                                           // (AEMO DUIDs, WEM facility codes, GA Operating Mines names, GA names) and
                                           // the status found there
    "score": 1.0,                          // (new) in (0, 1], 3 decimals: see "Score"
    "source": "ga_major_power_stations"    // (new) the sources.json id of this item's location record
  }],
  "summary": {"note": "…", "national": {"coal_plant": {"count": 16, "value": 21000, "unit": "MW"}}, "states": {"NSW": {}}}
}
```

**Groups (fixed ids, in this order):** `power` Power stations (energy), `storage` Storage (energy), `gas` Gas and LNG
(energy), `bulk` Bulk minerals (mineral), `metals` Base and precious metals (mineral), `critical` Critical and energy
minerals (mineral).

**Sources (vetted, `docs/AU_SOURCES.md` "M3").** `ga_major_power_stations` (GA Electricity Infrastructure: Major Power
Stations, CC BY 4.0: locations, fuel, technology; WA and NT status and MW), `nemweb_registration` (AEMO MMSDM monthly
participant registration tables: which NEM units still operate, by unit end date, and their registered capacity;
licence wording UNVERIFIED), `ga_battery_storage` (GA Battery Storage Facilities, NEM only, CC BY 4.0),
`lng_plants` (a curated list of the operating LNG export plants; its cited file is the WA Government LNG profile,
the source of the WA capacities), `ga_aimr_2025` (GA Australia's Identified Mineral Resources 2025: producing mines and their
resource size class, CC BY 4.0) and `ga_operating_mines_2025` (GA Australian Operating Mines 2025: operating status,
CC BY 4.0).

**Types (fixed ids, in this order; the order is the tie-break in the ranking).** Ids shared with the US keep the US id
and icon (`r-<id>`). New icons are `r-lng`, `r-bauxite`, `r-nickel` and `r-lithium`; until they exist, the emoji
stands in. A type with no qualifying site is **absent** (not empty); readers look types up by id, never by position.

| id | name | group | value_kind | unit | threshold | `per` |
|---|---|---|---|---|---|---|
| `coal_plant` | Coal power station | power | capacity | MW | ≥ 400 MW at the station | site |
| `gas_plant` | Gas power station | power | capacity | MW | ≥ 300 MW at the station | site |
| `hydro` | Hydro power station | power | capacity | MW | ≥ 250 MW, conventional hydro (not pumped) | site |
| `wind` | Wind farms | power | capacity | MW | GA wind stations summed per hex ≥ 400 MW | hex |
| `solar` | Solar farms | power | capacity | MW | GA solar stations summed per hex ≥ 300 MW (no rooftop solar) | hex |
| `pumped_storage` | Pumped hydro | storage | capacity | MW | every operating pumped-hydro station | operating |
| `battery` | Battery storage | storage | capacity | MW | GA batteries in service summed per hex ≥ 250 MW (NEM only; MWh in `detail`) | hex |
| `lng` | LNG export plant | gas | capacity | Mt/yr | every operating LNG export plant (curated list) | operating |
| `iron` | Iron ore mine | bulk | resource_class | Mt (resource class) | every operating producing mine | operating |
| `coal_mine` | Coal mine | bulk | resource_class | Mt (resource class) | black coal ≥ 500 Mt class, brown coal ≥ 1,000 Mt class | class |
| `bauxite` | Bauxite mine | bulk | resource_class | Mt (resource class) | every operating producing mine (no alumina refineries) | operating |
| `gold` | Gold mine | metals | resource_class | t (resource class) | ≥ 100 t class | class |
| `copper` | Copper mine | metals | resource_class | Mt (resource class) | ≥ 1 Mt class | class |
| `nickel` | Nickel mine | metals | resource_class | Mt (resource class) | every operating producing mine | operating |
| `lead_zinc` | Zinc-lead mine | metals | resource_class | Mt (resource class) | ≥ 1 Mt class | class |
| `lithium` | Lithium mine | critical | resource_class | kt (resource class) | every operating producing mine | operating |
| `rare_earths` | Rare-earth mine | critical | resource_class | kt (resource class) | every operating producing mine | operating |
| `uranium` | Uranium mine | critical | resource_class | kt (resource class) | every operating producing mine | operating |

* **Power stations** (coal, gas, hydro, pumped hydro): the station list and points come from `ga_major_power_stations`;
  **status and MW come from the market registers**.
  * NEM (NSW, ACT, Vic, Qld except Mount Isa's grid, SA, Tas): `nemweb_registration`. A GA station is matched to the
    AEMO stations of the same name (words such as "power station" ignored; an exact name first, else every station
    whose name holds the GA name's words), and its MW is the registered capacity of **every** current generating unit
    of those stations (end date on or after the archive month; small "NL" units left out). So Poatina = PTINA110 +
    PTINA220 (300 MW), and Liddell, Wallerawang C and Torrens Island A are out. A short documented table in the
    builder handles AEMO splits and merges (Torrens Island A/B and Tallawarra A/B share a station; Murray 1 and 2 are
    one unit) and pumped hydro (Tumut 3, Wivenhoe, Shoalhaven).
  * WA's South West Interconnected System (GA points south of 27.5°S): **`wem_facilities`** (AEMO's WEM facility list).
    Each GA station is tied to its WEM facility codes in a documented table, and its MW is their registered system size.
    A station with no registered facility is out (Muja C).
  * **Outside both markets** (the NT, Mount Isa's grid, WA's north-west): GA's status ("Operational") and
    `generation_capacity_mw`, with `estimates: ["status", "value"]` and a `data_note` saying the status and capacity are
    GA's (with the GA attribute year) and not confirmed by a market register. Today: Channel Island, Mica Creek, Cape
    Preston.
  * `register` names the source, its entries and the status. A short documented exclusion list removes GA rows that
    are not power stations (an aluminium smelter filed as a gas station).
* **Wind, solar and batteries** use GA's sets only (no other dataset): wind and solar = GA "Operational" stations with
  GA's MW; batteries = `ga_battery_storage` rows "In Service" with GA's nameplate MW (NEM only; WA batteries have no
  coordinates in any open dataset and are not mapped). `value_year` of a per-hex item = the newest GA attribute year of
  its sites. `coverage_note` (also in `summary.note` and states.json `energy.note`) says, with the figures computed at
  build time: **"Geoscience Australia's datasets predate many recent plants: about half of registered wind and solar
  capacity is not mapped, and only 0.6 GW of about 11 GW of batteries registered in the NEM (Oct 2026) is; WA batteries
  are not mapped."**
* **LNG plants** (`lng`): a curated list of the operating export plants (about 10: North West Shelf, Pluto, Gorgon,
  Wheatstone, Prelude FLNG, Ichthys, Darwin LNG, QCLNG, APLNG, GLNG). Positions are hand-placed at the plant's site,
  `curated: true`, `estimates: ["point"]` (≈ in the UI). **`value` is `null` for every plant**: no capacity is
  published under an open licence (the WA Government LNG profile allows personal and non-commercial use only), so all
  score 0.5 and `summary` `value` is `null`. `lng_plants` is a curated source with no cited file. Prelude is
  `offshore: true`. Offshore gas fields are **not** mapped (no current official dataset).
* **Mines** (`resource_class`): the sites are GA AIMR 2025 "Producing mine" rows that GA Operating Mines 2025 lists as
  **"Operating mine"**. The match is by name (the whole AIMR name, then its part before the first comma or bracket:
  "Newlands, Suttor, Eastern (RCM), Newlands OC" → "Newlands"); a name found there with any other status (care and
  maintenance) is out. Only when no form of the name is in Operating Mines does the nearest operating mine of the same
  commodity group within 20 km confirm it. **One item per site and type**: AIMR rows confirmed by the same Operating
  Mines row, or at the same point (within 50 m), are one item (the larger class is kept; Iron Bridge). Neighbouring
  mines with their own Operating Mines rows stay separate (Peak Downs, Caval Ridge). `register` names the Operating
  Mines row.
* **Documented overrides.** A small table in the builder adds a `data_note` to a site whose published value looks
  wrong, and caps its `score` at the median score of its type so it cannot become the type's headline site. Today:
  Kara (Tas., iron ore): "GA AIMR 2025 publishes this size class; it looks anomalous for this mine." The value itself is
  GA's, unchanged.
  `value` = the lower bound of the AIMR **resource size class** in the sheet's unit (`value_class` holds the class string;
  an open "<X" class has `value` null), `value_year` = the AIMR status year. **These are total identified resources,
  not annual production**, and they are never summed: `summary` `value` is `null` for every resource_class type (as for
  the US oil and gas plays), and `threshold.per` is `"class"` (the class's lower bound ≥ `min`) or `"operating"`. There
  is no operator (neither GA file has one).
* `threshold.per`: `"site"` = one station must pass `min`; `"hex"` = the type's sites are summed per hex first, and the
  hex passes `min` (one item per hex, named after its largest site); `"operating"` = every operating site, `min` is
  `null`; `"class"` = the resource class lower bound must be ≥ `min`. A `site` or `hex` item always has a numeric
  `value` ≥ `min`; `value` may be null only for `operating` and `class` types.
* **Score** (always > 0, so the zoomed-out overview never picks a valueless item by accident). Capacity types:
  `value` ÷ the largest `value` of the type; an item with `value` null (every LNG plant) gets 0.5. Resource-class types, including every "all operating" mineral type: (the position of the item's AIMR class in
  the sheet's ascending class ladder + 1) ÷ the number of classes in that ladder (every class the AIMR sheet uses,
  deposits included), so the largest class scores 1 and an open "<X" class still scores above 0. `pipeline check`
  FAILs when an item's score is not in (0, 1].
* **Counts.** The build prints the number of sites per type and flags any type with fewer than 1 or more than 60
  sites; `pipeline check` WARNs on the same.
* **`value_year`** is `null` or a real year between 1950 and 2026 (registration year, GA attribute year or AIMR status
  year); `pipeline check` FAILs otherwise.
* **Placement.** `x`, `y` = the site's true position (map km). `cell` = the AU land cell (`owner >= 0`) at that point,
  else the nearest AU land cell within 3 rings. An `offshore` item's `cell` is the grid cell at its point, which may be
  water. A site with no cell is left out (and printed). `state` = the state the source files the site under (GA
  `state`; the AIMR `State`), else the owner of its cell.
* **`cbsa`** (AU) = the cities.json city whose `footprint` holds the item's `cell` by the 4-of-7 rule. If no footprint
  does, it is the city whose own `cell` it is, else `null`. The City View Resources tab lists the items whose `cbsa`
  is the city ("sites in the city footprint"), so its existing reader works unchanged.
* **Per-hex ranking (zoomed-out display), AU.** One icon per hex: the item with the highest `score` wins; ties go to
  the earlier type in `types`, then to the larger `value`. There is **no** energy-before-minerals rule in AU. The
  national overview picks each state's top 2 items of distinct types by `score`; offshore items count in their
  `state`. `ranking.text` states this rule for the Almanac. Readers that ignore `score` fall back to the US rule.
* `summary`: as in the US. Capacity types are additive (`value` = the sum of the non-null item values; `lng` adds
  `"lower_bound": true` **(new)** when any item value is null); resource-class types have `value: null`.
* **states.json `energy` (AU M3)**: filled from resources.json as in the US (`unit` "MW", `by_type` / `sites` over
  the MW types present: `coal_plant gas_plant hydro wind solar pumped_storage battery`, `total`, `note`). The note says
  that only mapped sites above each type's threshold are counted, and repeats the GA coverage note. `null` until
  resources.json has items.

#### wonders.json (AU M3, eager)

**Rule (user decision): Australia's UNESCO World Heritage properties, and nothing else.** There are no parks by
visits, no universities and no curated landmarks. The list is **frozen** in the pipeline config and here, like the
city list: all **21** current Australian properties, including the Murujuga Cultural Landscape (inscribed July 2025,
47th session). `pipeline check` requires exactly this list. A later inscription is a contract change.

```jsonc
{
  "version": 1, "vintage": {"list": "DCCEEW Australia, World Heritage Areas (2026)", "boundaries": "DCCEEW …"},
  "sources": ["dcceew_world_heritage"],
  "rules": [{"id": "world_heritage", "kind": "natural", "kinds": ["natural", "cultural", "mixed"], "year": 2026,
             "text": "Every Australian property on the UNESCO World Heritage List. Ranked by year of inscription. …"}],
  "national": {"properties": 21, "on_map": 18, "natural": 12, "cultural": 5, "mixed": 4},   // (new keys) counts
  "motifs": {"reef": "Reef", "country": "Plain emblem (not depicted)", "…": "…"},             // (new) motif → label
  "wonders": [{
    "id": "whc-154",                       // "whc-" + UNESCO id_no, from a curated DCCEEW PLACE_ID → id_no table
    "place_id": "105060",                  // (new) the DCCEEW PLACE_ID
    "name": "Great Barrier Reef",          // DCCEEW name (component brackets dropped); Parks Australia spelling
                                           // "Uluṟu-Kata Tjuṯa National Park"
    "short": "Great Barrier Reef",         // ≤ 24 characters, for plates
    "kind": "natural",                     // from the criteria: natural only | cultural only | both = "mixed"
    "rule": "world_heritage", "rank": 1,   // 1-based: year of inscription, then name
    "inscribed": 1981,                     // (new) year of inscription (first inscription; extensions in metrics)
    "criteria": ["vii", "viii", "ix", "x"],   // (new) DCCEEW NATURAL + CULTURAL criteria, lower-case roman numerals
    "motif": "reef",                       // (new) art key, from the motif table below; never null
    "description": "…",                    // (new) ≤ 200 characters, our own words (not UNESCO's text), factual
    "first_nations": false,                // (new) true: inscribed for Aboriginal or Torres Strait Islander cultural values
    "respect_note": null,                  // (new) string or null; required where the table says so
    "on_map": true,                        // (new) false: off the map (no x/y/cell); listed in the Almanac only
    "x": 0.0, "y": 0.0, "cell": 0,         // null when on_map is false
    "point_basis": "centroid",             // (new) "centroid" | "interior" | "curated" (see Placement); null off the map
    "cells": [0, 1] | null,                // AU land cells whose centre lies inside the boundary (≥ 2), else null
    "components": [{"name": "…", "x": 0.0, "y": 0.0, "cell": 0, "state": "TAS", "on_map": true}] | null,   // (new) serial properties
    "county": "…" | null, "cbsa": "…" | null, "state": "QLD", "states": ["QLD"],   // states: (new) every state it spans
    "metrics": {"area_km2": 348700, "buffer_km2": null, "components": 1, "extensions": []},   // UNESCO figures; null = not published
    "curated": false,
    "source": "dcceew_world_heritage",     // (new)
    "place_note": null                     // (new) optional: why the point or cell differs from the publisher's
  }]
}
```

* **Source.** Everything comes from `dcceew_world_heritage` ("Australia, World Heritage Areas", CC BY 4.0): the
  "Declared property" rows (buffer-zone rows only for `buffer_km2`), grouped by `PLACE_ID`. The first `INSCRIBED`
  year is `inscribed`, later ones are `metrics.extensions`. DCCEEW criteria can differ from UNESCO's current ones for a
  few properties (Kakadu, Convict Sites, Uluṟu); the Almanac says the criteria are as DCCEEW lists them.
* **Placement.** The point is the area centroid of the property's **largest declared polygon part**
  (`point_basis: "centroid"`). If that centroid falls outside the part, it is an interior point of the part: the
  midpoint of the widest horizontal chord through the centroid's latitude (`"interior"`). **Australian Convict Sites**
  is a documented exception: the centroid of its Port Arthur Historic Site component (`"curated"`; `place_note` says
  so). `cell` = the AU land cell at the point, else the nearest AU land cell at any distance (marine properties: the
  reef, Ningaloo, Shark Bay), with x/y kept true. Lord Howe Island Group, Heard and McDonald Islands and Macquarie
  Island are off the map (`on_map: false`, null `x`, `y`, `cell`, `cells`, `county`, `cbsa`, `point_basis`): 21
  properties, **18 drawn**. Off-map properties stay in the file (Almanac, later the Culture advisor); the map layer
  skips null cells. `county` = world.json `counties[county[cell]].geoid`; `cbsa` = as for resources (footprint rule).
* **Components.** A property with more than one declared row has `components`, one per row (serial properties name
  them in brackets: Convict Sites 11, Fossil Mammal Sites 2; Gondwana is split by state), each placed by the same
  point rule on its own polygon; the Norfolk Island component and the off-map properties' parts have `on_map: false`.
  `states` = every state of its declared rows (not `EXT`), largest area first; `state` = the first.
* `cells` = AU land cells whose centre lies inside a declared polygon, when there are at least 2, else `null`. Sea
  hexes are never in `cells`.
* `metrics.area_km2` = Σ declared `HECTARES` ÷ 100 and `buffer_km2` = Σ buffer-zone `HECTARES` ÷ 100 (null if none),
  1 decimal, or 2 decimals under 1 km² (Sydney Opera House 0.04); `components` = the number of declared rows; `extensions` = the later `INSCRIBED` years.
* `rank` = 1..21 by (`inscribed`, `name`). There are no visit counts (no national World Heritage visits data); the
  rule text says the order is by inscription.
* **Art motifs and respect (fixed).** Every motif is **original and generic**: a kind of landscape or building, never
  a portrait of a named landform, rock art, ceremony or object. For `first_nations: true` the motif is always
  **`country`**: a plain, non-depictive emblem (the wonder plinth with a neutral horizon band). It must not draw the
  place itself (no Uluṟu, no escarpment, no rock art, no ancestral remains). It also must not imitate Aboriginal or
  Torres Strait Islander art styles: no dot work, concentric circles, cross-hatching (rarrk), x-ray figures or rock-art
  figures. No motif may show a feature that Traditional Owners ask visitors not to photograph or climb (for example
  Wollumbin in the Gondwana Rainforests, or the Three Sisters as a portrait). The Sydney Opera House motif is a generic
  shell-roofed hall, not a logo or a likeness: its image is a registered trade mark.
* `respect_note` (shown with the wonder's tooltip and Almanac entry) is **required** for every `first_nations: true`
  property and for the rows marked below. It acknowledges the Traditional Owners **as the managing agency names
  them** (taken from the source, never guessed; else "the Traditional Owners"). It says the place is shown as a plain
  emblem out of respect, and points to the park's own visitor guidance. It never says "discovered". Other properties
  may carry a note acknowledging Traditional Owners where the source names them. The required notes say at least:
  Uluṟu-Kata Tjuṯa: shown as an emblem only; Parks Australia marks sensitive sites "no filming, photography or
  painting". Kakadu: no rock art is copied. Murujuga: no petroglyph motifs. Willandra Lakes: human remains are never
  depicted. Tasmanian Wilderness: no cave art. Budj Bim: no Gunditjmara designs. Gondwana: Wollumbin is not drawn.
  Sydney Opera House: generic hall (trade mark). Convict Sites: forced labour, and colonisation on Aboriginal land.

| Property (UNESCO name may differ) | inscribed | kind | on map | motif | `first_nations` | `respect_note` |
|---|---|---|---|---|---|---|
| Great Barrier Reef | 1981 | natural | yes | `reef` | false | optional |
| Kakadu National Park | 1981 | mixed | yes | `country` | true | required |
| Willandra Lakes Region | 1981 | mixed | yes | `country` | true | required (ancestral remains: never depicted) |
| Lord Howe Island Group | 1982 | natural | **no** | `island` | false | optional |
| Tasmanian Wilderness | 1982 | mixed | yes | `country` | true | required |
| Gondwana Rainforests of Australia | 1986 | natural | yes | `rainforest` | false | required (Wollumbin) |
| Uluṟu-Kata Tjuṯa National Park | 1987 | mixed | yes | `country` | true | required |
| Wet Tropics of Queensland | 1988 | natural | yes | `rainforest` | false | optional |
| Shark Bay, Western Australia | 1991 | natural | yes | `bay` | false | optional |
| K'gari (Fraser Island) | 1992 | natural | yes | `sand_island` | false | optional |
| Australian Fossil Mammal Sites (Riversleigh / Naracoorte) | 1994 | natural | yes | `fossil` | false | optional |
| Heard and McDonald Islands | 1997 | natural | **no** | `island` | false | optional |
| Macquarie Island | 1997 | natural | **no** | `island` | false | optional |
| Greater Blue Mountains Area | 2000 | natural | yes | `ranges` | false | optional |
| Purnululu National Park | 2003 | natural | yes | `ranges` | false | optional (generic ranges, not the domes) |
| Royal Exhibition Building and Carlton Gardens | 2004 | cultural | yes | `hall` | false | optional |
| Sydney Opera House | 2007 | cultural | yes | `concert_hall` | false | required (trade mark: generic hall only) |
| Australian Convict Sites | 2010 | cultural | yes (1 component off map) | `gaol` | false | required (forced labour, and colonisation on Aboriginal land) |
| Ningaloo Coast | 2011 | natural | yes | `reef` | false | optional |
| Budj Bim Cultural Landscape | 2019 | cultural | yes | `country` | true | required |
| Murujuga Cultural Landscape | 2025 | cultural | yes | `country` | true | required |

Motif keys (`motifs` in the file gives the labels): `reef`, `bay`, `rainforest`, `ranges`, `sand_island`, `fossil`,
`island`, `hall` (the existing "Domed hall"), `concert_hall`, `gaol`, `country`. Names, years and kinds come from
`dcceew_world_heritage`; the table is the expected result and `pipeline check` requires it (UNESCO's list was used
once, by hand, to cross-check names, years, categories and the id_no table).

#### districts.json (AU M3, lazy)

This is real industry specialisation from **Census 2021 jobs by place of work** (`abs_census_wpp_2021`, by SA2,
summed over the city's `counties`), presented as districts. The shape is the US shape (see "districts.json" below),
with these AU rules. To keep the reader unchanged, the US key **`naics` holds ANZSIC 2006 codes** (like `fips` holds
STE codes), and `us_emp` holds Australia's jobs.

```jsonc
{
  "version": 1, "vintage": "Census 2021, place of work · Jobs in Australia 2023-24", "year": 2021,
  "sources": ["abs_census_wpp_2021", "abs_jobs_in_australia"],
  "code_system": "ANZSIC 2006",                     // (new) what `naics` keys hold
  "levels": ["division", "subdivision"],            // (new) levels present
  "rule": {"min_lq": 1.25, "min_jobs": 1000, "min_share": 0.01, "specialty_lq": 3.0, "specialty_jobs": 2000,
           "specialty_share": 0.01, "specialty_floor": 500, "max_per_city": 5, "top_min_jobs": 500, "lq_min_jobs": 20,
           "port_needs_water": true, "badge_lq": 6.0, "badge_share": 0.03, "text": "…"},
  "pay": {"stat": "median", "what": "median employee income per job", "basis": "where workers live",
          "year": 2024,                                  // number: the year the financial year ends (2023–24 → 2024)
          "estimate": true, "source": "abs_jobs_in_australia", "method": "…",
          "city": {"measure": "jia_2023_24_median_per_job_weighted", "text": "…", "basis": "where workers live",
                   "year": 2024, "estimate": true, "applies_to": "cities[id].median_pay"},   // (new) per level
          "district": {"measure": "…", "…": "…"}, "national": {"measure": "…", "…": "…"},  // (new)
          "comparable": ["city", "district", "national"],   // (new) levels sharing one measure (compare them)
          "text": "median income per job, where workers live, 2023–24"} | null,   // (new) null = no pay anywhere
  "change": {"years": [2023, 2024], "what": "employee jobs, where workers live", "estimate": true,
             "source": "abs_jobs_in_australia",
             "text": "change in employee jobs, 2022–23 to 2023–24, where workers live"} | null,   // (new) oty_pct
  "catalog": [{"id": "knowledge", "name": "Knowledge precinct", "icon": "d-knowledge", "color": "#4a7bd0",
               "naics": ["54", "59", "70", "81"],                 // ANZSIC subdivisions summed for the score
               "sub": {"81": "Universities & TAFE", "70": "Computer services", "59": "Data & web services",
                       "54": "Publishing (incl. software)"},
               "badge": {"id": "knowledge", "label": "Knowledge city", "labels": {"81": "University town", "70": "Tech city"}},
               "description": "…", "caveat": null}],
  "industries": {"06": {"title": "Coal Mining", "level": "subdivision", "division": "mining", "us_emp": 49000},
                 "B": {"title": "Mining", "level": "division", "division": "mining", "us_emp": 270000}},
  "national": {"emp": 12000000, "avg_pay": null, "median_pay": 65000},
  "cities": {"1GSYD": {
    "emp": 2400000, "avg_pay": null, "median_pay": 70000,          // median_pay: (new)
    "counties": [312, 312],                                        // [member SA2s with place-of-work jobs, member SA2s]
    "divisions": {"mining": [12000, 0.21], "…": [0, null]},        // (new) the 19 cities.json jobs keys: [jobs, LQ]
    "subdivisions": {"06": [1500, 0.05], "…": [0, null]},          // (new) every ANZSIC subdivision: [jobs, LQ]
    "top": [{"naics": "62", "emp": 95000, "lq": 2.1, "avg_pay": null, "median_pay": 98000, "oty_pct": null,
             "suppressed": 0, "lower_bound": false}],
    "districts": [{"id": "business", "lq": 2.0, "emp": 150000, "share": 0.062, "avg_pay": null, "median_pay": 95000,
                   "sub": "62", "sub_lq": 2.1, "sub_emp": 95000, "sub_lower_bound": false, "via": "broad",
                   "strength": 75000, "suppressed": 0, "lower_bound": false,
                   "cell": 1234 | null}],                          // cell: (new) see "District hexes"
    "badge": {"id": "business", "label": "Business city", "district": "business", "basis": "census",
              "text": "Finance: 2.1× the national share of jobs"} | null
  } | null}
}
```

* **Jobs** = Census 2021 employed persons 15+ by **place of work** (POW SA2), summed over the city's member SA2s
  (cities.json `counties`). As in the M1 GDP apportionment, pseudo POW rows (x9499, x9799) and industry "inadequately
  described" / "not stated" are in no industry **and not in `emp`**. `national.emp` and `industries[].us_emp` are
  the same sums over every non-pseudo POW SA2 in Australia, so LQ = (city jobs in k ÷ city `emp`) ÷ (national jobs in
  k ÷ `national.emp`). LQ has 2 decimals and is `null` when the city has fewer than `lq_min_jobs` (20) jobs in k,
  because Census perturbation makes such cells noise. Jobs are whole numbers; a real 0 stays 0.
* **Levels.** Divisions use the 19 cities.json `jobs` keys (`divisions`). Subdivisions use the 2-digit ANZSIC codes
  01–96 as strings (`subdivisions`, every subdivision the source has). `industries` titles every division
  (letter key) and subdivision (2-digit key) and gives its `division` (the jobs key). Group or class codes (3 or 4
  digits) are not available by place of work in the DataPack and are not used. Each W09 subdivision column maps to one
  code (e.g. `Min_Coal_min_P` → 06, `ProSTS_CSD_RS_P` → 70); the "nfd" (not further defined) columns count in their
  division only.
* `suppressed` is always 0 and `lower_bound` always false: the Census perturbs rather than withholds. The keys are
  kept for the reader. `counties` = [member SA2s with any POW jobs, member SA2s].
* **Pay** (`abs_jobs_in_australia`, Jobs in Australia 2023–24, **Table 3.1**). One measure for every level:
  the median employee income per job for each ANZSIC subdivision in each SA4 (every job held in the year, **including
  part-time, casual and short-term jobs**, by the job holder's home address), averaged with the city's Census 2021
  place-of-work jobs in each subdivision and SA4 as weights. A district or `top` row averages its own subdivisions; a
  city's `median_pay` averages **all** its subdivisions; `national.median_pay` averages Australia's subdivision medians
  by Australia's jobs. (The Table 3.1 "Total" medians, about A$33,500 for Australia, are not used: they mix in every
  short job and are not comparable with the industry figures.) A weighted average of medians is not a median, so every
  figure is ≈. `pay.city`, `pay.district`, `pay.national` **(new)** describe each level (`measure` id, `text`,
  `basis`, `year`, `estimate`, `applies_to`); levels with the same `measure` are listed in `pay.comparable`, and only
  those may be shown side by side. `pay.text` (and each level's `text`): "≈ median employee income per job, all jobs
  including part-time, casual and short-term, averaged over industries by Census jobs, where workers live, 2023–24".
  `avg_pay` is always `null` in AU. Values are `null` where JiA suppresses every SA4 cell (`np`). Never derived from
  Census income bands.
* **1-year change** (`abs_jobs_in_australia` 2022-23 and 2023-24 Table 3.1). `oty_pct` = the city's ≈ JiA jobs in the
  subdivision (or district) in 2023-24 ÷ 2022-23 − 1, 3 decimals, where the city's jobs in an SA4 are the SA4's JiA jobs
  × the city's share of that SA4's Census place-of-work jobs in the subdivision. Same residence basis and ≈;
  `change.text` says so. `null` where either year is suppressed.
* **`top`**: up to 8 subdivisions by LQ with at least `top_min_jobs` (500) jobs, strongest first.

**District catalog (AU, fixed ids in this order).** Ids are neutral and stable; `name` is a plain Australian term and
is also the map label on a hex ("Arts precinct ×2.0"). No district id or name copies a commercial game's district names
(the US file's names are not reused in AU). There is no military district (M4). `icon` = `"d-" + id`.

| id | name (map label) | summed ANZSIC subdivisions | specialities (`sub`) | badge label · `labels` |
|---|---|---|---|---|
| `knowledge` | Knowledge precinct | 54, 59, 70, 81 | 81 Universities & TAFE, 70 Computer services, 59 Data & web services, 54 Publishing (incl. software) | Knowledge city · 81 University town, 70 Tech city |
| `business` | Business district | 62, 63, 64 | 62 Banking & finance, 63 Insurance & super, 64 Finance services | Business city |
| `industrial` | Industrial estate | 11–25 | 11 Food processing, 17 Fuel refining, 18 Chemicals, 21 Metals, 23 Transport equipment, 24 Machinery | Factory town · 21 Smelter town, 11 Food-processing town |
| `mine` | Mine works | 06, 07, 08, 09, 10 | 06 Coal mining, 07 Oil & gas, 08 Metal ore mining, 10 Mining services | Mining town · 06 Coal town, 07 Gas town |
| `farm` | Farmlands | 01, 02, 03, 04, 05 | 01 Farming, 02 Aquaculture, 03 Forestry, 04 Fishing | Farm town |
| `port` | Port | 48 | 48 Shipping (port operations sit with airport services in 52 and are left out) | Port city |
| `arts` | Arts precinct | 55, 56, 89, 90 | 55 Film & sound, 56 Broadcasting, 89 Museums & heritage, 90 Creative & performing arts | Arts city |
| `leisure` | Leisure precinct | 44, 91, 92 | 44 Hotels & resorts, 91 Sport & recreation, 92 Gambling | Leisure city |
| `airport` | Airport | 49 | 49 Air transport | Airport city |
| `government` | Government precinct | 75, 77 | 75 Public administration, 77 Public order & safety | Government town |
| `utilities` | Utilities works | 26, 27, 28, 29 | 26 Electricity, 27 Gas supply, 28 Water, 29 Waste | Utility town |

`badge.id` (catalog and city rows) = the district id.

* **Rule** (`rule.text`, the US rule with AU numbers). A district appears when the summed LQ is ≥ 1.25 and it has
  ≥ 1,000 jobs or ≥ 1% of the city's jobs (`via: "broad"`). It also appears when one of its specialities has LQ ≥ 3
  with ≥ 2,000 jobs or ≥ 1% of the city's jobs, and never fewer than 500 (`via: "specialty"`). Districts are ranked by
  `strength` (jobs above the national norm, emp − emp ÷ LQ, the larger of the district's and its qualifying
  speciality's), up to 5. A Port needs a footprint hex (`rule.port_needs_water`) that is water, next to water, or crossed by a world.json
  river. 76 Defence is in no district (military is M4).
* **Badge (city specialty)** is the US rule. It goes to the strongest district, unless a listed district has LQ ≥ 6
  and ≥ 3% of the city's jobs; then the strongest such district wins. The label is the speciality's nickname from
  `labels` when that speciality has LQ ≥ 3, else the generic label. The Government precinct is labelled **"Capital
  city"** in 8ACTE (cities.json `capital`) and **"Seat of government"** in the other GCCSAs. `basis` is always
  `"census"` (there is no IPEDS rule and no `withheld`). The badge is `null` when no district passes (the UI says
  "Diversified"). One vocabulary: Knowledge city, University town, Tech city, Business city, Factory town, Smelter
  town, Food-processing town, Mining town, Coal town, Gas town, Farm town, Port city, Arts city, Leisure city, Airport
  city, Government town, Seat of government, Capital city, Utility town.
* **District hexes** (`districts[].cell`, **(new)**, user decision "district types on hexes"): the footprint hex
  holding the most of the district's POW jobs. Each member SA2's jobs in the district's subdivisions are placed at
  that SA2's counties.json `cell`. Ties go to the hex nearest the city's `cell`, and two districts never share a hex
  (the weaker takes its next-best hex). The value is `null` when no footprint hex other than the city's own holds
  any. The City View then places the district schematically as today (`placeDistricts`). The rule text says these
  are where the jobs are counted, by SA2.
* `counties` (the US per-county district table) is **absent** in AU: SA2 cells by subdivision are too small to read.
* Every cities.json id has a row; `null` only if no member SA2 has POW jobs (none expected).
* **Size:** ≤ 400 kB uncompressed (50 cities × ~105 industries); `check` WARNs above it.

#### cities.json, states.json, nation.json additions (AU M3): Economy, Workforce

* **`gdp_by_industry`** (cities, states and nation.json `nation`): `{key: aud}` over the 19 cities.json `jobs` keys
  plus **`dwellings`** (ownership of dwellings, an ABS GVA industry with no jobs). It is the M1 apportionment kept
  per industry and scaled to GDP prices:

  ```
  city:  gdp_by_industry[k] = Σ_parts  GVA(s, k) × jobs_pow(part, k) / jobs_pow(s, k) × GSP(s) / Σ GVA(s, ·)
         gdp_by_industry["dwellings"] = Σ_parts GVA(s, dwellings) × ERP2025(part) / ERP2025(s) × GSP(s) / Σ GVA(s, ·)
  state / nation: GVA(k) × GSP / Σ GVA(·)        // published GVA, scaled the same way, so shares equal the GVA shares
  ```

  The nation's values are the **sums of the eight states' values** (`nation[k] = Σ states[k]`); they add up to the
  nation's GDP because the states' GSP do.
  Each value is rounded to the nearest A$1 million. Σ `gdp_by_industry` = `gdp` within A$1 million × the number of
  keys (`check` FAILs otherwise). An industry with no place-of-work jobs in the city is a real `0`; the value is `null`
  only if the state's GVA for it is not published (then `gdp` stays as in M1). The Economy tab's ×AU compares each
  share with `nation.gdp_by_industry`.
* **`gdp_estimated`** = every key with a non-null value (all are apportioned or scaled), on cities, states and the
  nation. The reader then prints ≈ on every row. **`gdp_undisclosed`** stays `null` (the ABS withholds no division).
* **`estimates`**: cities add `"gdp_by_industry"` (8ACTE: `["gdp_by_industry"]`, as its industry split is scaled).
  States: `["gdp_outside_cities", "gdp_by_industry"]`. Nation: `["gdp_by_industry"]`. The UI prefixes ≈ to the
  Economy rows and the gold yield description names the method. `AU_ESTIMATE_PATHS` gains `gdp_by_industry`.
* nation.json `industries` gains **`dwellings`: "Ownership of Dwellings"** (a label only; it is never a `jobs` key).
* nation.json `gdp_note` **(new)**: the Almanac / Economy footnote: "≈ Each city's GDP by industry shares its state's
  output among its jobs, so ×Australia here largely mirrors the Workforce tab; it is not an independent measure."
* **Workforce tab**: reads cities.json **`jobs`** (Census 2021, by place of **residence**, unchanged since M1)
  against nation.json `nation.jobs`, i.e. "where the city's employed residents work". The place-of-work view of the
  same 19 keys is districts.json `cities[id].divisions`. The tab may show it as a second column labelled "jobs
  located in the city". No new cities.json key is needed.
* **Districts tab**: districts.json (above). **Resources tab**: resources.json items with `cbsa` = the city.
  **Economy tab**: `gdp`, `gdp_by_industry` (≈), ranks (as M1).

#### sources.json (AU M3)

Shape unchanged. It adds every source the M3 build used: `ga_major_power_stations`, `nemweb_registration`,
`wem_facilities` (AEMO's WEM facility list, licence UNVERIFIED as for NEMWEB),
`ga_battery_storage`, `lng_plants`, `ga_aimr_2025`, `ga_operating_mines_2025`,
`dcceew_world_heritage`, `abs_jobs_in_australia` (and `abs_census_wpp_2021`, `abs_state_accounts` gain files;
`abs_state_accounts` adds the use "Economy: ≈ GDP by industry …"). `lng_plants` cites no file (a curated list,
publisher "auciv (curated)"; `pipeline check` does not WARN on it). Each
entry's `used_for` names what it covers and **starts with the file's area and a colon**: "Resources: …",
"Wonders: …", "Districts: …", "Economy: …". The browser decides whether to request districts.json and wonders.json from
this: some sources.json entry's `used_for` must start exactly with **"Districts:"** (`abs_census_wpp_2021`, and
`abs_jobs_in_australia`) and with **"Wonders:"** (`dcceew_world_heritage`) once those files are written. A source whose
licence wording could not be confirmed says so in its `license` text ("UNVERIFIED", e.g. `nemweb_registration`). Every
`types[].source`, `types[].sources`, item `source`, wonders `sources`/`source` and districts `sources` id is a
sources.json id.

#### Checks (pipeline/check.py, region `au`, active once the M3 data exists)

* resources.json (once `types` is non-empty): type ids ⊆ the table and in table order; `group` and `category` as in
  the table; `value_kind` as in the table; `threshold` shape (`per` in site/hex/operating/class, `min` a number unless
  `operating`); every item's `score` in (0, 1]; resource-class `summary` values null (and a capacity type's whose items
  have no value); a WARN for a type with fewer than 1 or more than 60 sites; `value_year` null or 1950–2026; **one item
  per site and type** (no two items of a type at the same point or with the same `register` entries); every mine's
  `register` is an operating mine in GA Operating Mines 2025; every station's status comes from `nemweb_registration`
  (NSW, ACT, Vic, SA, Tas: always) or `wem_facilities`, unless it carries `estimates: ["status", …]` and a
  `data_note`; with the cached registers present, every NEM unit is current, every WEM facility registered and every
  mine operating; every item has
  `id` (unique), `value_class`, `value_text`, `curated`, `estimates`, `data_note`, `register`, `offshore` and `source`; `value` ≥ `threshold.min` for
  site/hex types and non-null there; a non-offshore item is on an AU land cell; `cbsa` follows the footprint rule;
  the summary as in the US; states.json `energy` agrees with the items.
* wonders.json (when present): ids `whc-<digits>`, exactly the 21 properties of the frozen list; `kind` in natural/cultural/mixed;
  `criteria` roman numerals i–x; `motif` from the motif keys; `first_nations` ⇒ `motif` "country" and a
  `respect_note`; the required notes present; `on_map` false ⇔ null `x`/`y`/`cell`; on-map cells are AU land;
  `rank` = 1..N by (inscribed, name); `description` ≤ 200 characters; `national` counts agree (21, 18 on the map);
  `point_basis` in centroid/interior/curated on the map, null off it.
* districts.json (when present): catalog ids and names = the AU table in order; `code_system`; every city
  id has a row; `divisions` has exactly the 19 jobs keys; LQs recompute from jobs within 0.01; `null` LQ only under
  `lq_min_jobs`; ≤ 5 districts ranked by strength; `badge.district` in `districts` and `badge.id` = it; badge labels from the vocabulary;
  `cell` null or in the city's footprint, never shared; `pay`/`change` null ⇔ the pay / `oty_pct` fields all null;
  the size budget.
* cities/states/nation (once `gdp_by_industry` is non-null): the 20 keys; the sum equals `gdp`; `gdp_estimated` =
  the non-null keys; `estimates` as above.

### AU M4: advisors, commerce (airports, ports, key freight routes, air routes) and defence bases

Milestone M4 writes infrastructure.json and trade.json (air passenger routes) for Australia, adds three blocks to
cities.json / states.json / nation.json (`census`, `gdp_volume`, `disasters`), and rebuilds **all 10 advisors** for
Australia, and writes military.json from a hand transcription of Defence's Base induction directory. Every key keeps its US name and meaning unless a rule below says otherwise;
**(new)** keys are optional for US readers. A hand-made fixture with fake values is in
`auciv/tests/fixtures/m4_fixture/` (never copy it to `web/data/`). Release polish (phone layout, wording) follows later.

**Sources (vetted: `docs/AU_SOURCES.md` "M4", branch `docs/m4-sources`).** Only hosts that answer scripts are used
(data.gov.au, spatial.infrastructure.gov.au, geo.abs.gov.au, abs.gov.au, GA); bitre.gov.au, infrastructure.gov.au and
the Defence sites refuse scripted clients and are never worked around.

| id | publisher, dataset | licence | used for |
|---|---|---|---|
| `bitre_airport_traffic` | BITRE, Airport traffic data (data.gov.au), years ended June, FY2023–24 | CC BY 3.0 AU | airports `passengers`, `passengers_prev`, `passengers_intl`, `movements` |
| `bitre_intl_city_pairs` | BITRE, International airlines: traffic by city pairs (data.gov.au), FY2023–24 summed | CC BY 3.0 AU | airports `freight_t` (international freight, in + out) |
| `bitre_domestic_city_pairs` | BITRE, Domestic airlines: top routes and totals (data.gov.au), FY2023–24 summed | CC BY 3.0 AU | trade.json air passenger routes |
| `ga_major_aviation_terminals` | Geoscience Australia, Major Aviation Terminals (2012) | CC BY 4.0 | airport points (official), IATA codes |
| `kfr_points` | Department of Infrastructure, National Key Freight Routes Map (2022): Major Seaport and Major Airport layers | CC BY 4.0 | ports (list and points); the Toowoomba Wellcamp point |
| `kfr_routes` | same map: Key Freight Route road and rail, Secondary Freight Route road | CC BY 4.0 | infrastructure.json `roads`, `rail` |
| `abs_sal_points` | ABS ASGS 2021 Suburbs and Localities points (SAL_PT) | CC BY 4.0 | ≈ points for Olympic Dam airport and for every base |
| `airport_point_overrides` | auciv (curated): a documented point table; today Moranbah Aerodrome from the Queensland Government's Airport areas layer | CC BY 4.0 (Queensland) | the Moranbah airport point |
| `defence_bases` | Department of Defence, Base induction directory, transcribed by hand on 2026-12-01 (names, services, states only) into `pipeline/config/defence_bases_2026-12-01.csv` | © Commonwealth, all rights reserved (facts only copied) | military.json bases, branch, state |
| `abs_census_gcp_2021` | (M1) + the GCCSA, SUA, STE and AUS packs' tables G14, G20, G22, G37 | CC BY 4.0 | the `census` blocks |
| `abs_state_accounts` | (M1) 5220001 `Data1` GSP chain volume measures | CC BY 4.0 | `gdp_volume` |
| `nema_drfa_activations` | (M2) | CC BY 2.5 AU | `disasters` blocks |

BITRE attribution (checked by hand 2 Dec 2026, infrastructure.gov.au/copyright): "© Commonwealth of Australia" with CC BY 3.0 AU; sources.json `license` carries it.

#### infrastructure.json (AU M4, eager)

The US shape ("infrastructure.json" below) with AU values. `prepareNetwork`, the hubs layer and `airportTier` keep
working (airports keep `hub`); ports have no tonnage, so `portTier` gets `tons: null` (its smallest tier).

```jsonc
{
  "version": 1,
  "vintage": {"ports": "National Key Freight Routes Map (2022)", "airports": "BITRE Airport traffic data 2023–24",
              "roads": "National Key Freight Routes Map (2022)", "rail": "National Key Freight Routes Map (2022)"},
  "sources": ["kfr_points", "kfr_routes", "bitre_airport_traffic", "bitre_intl_city_pairs",
              "ga_major_aviation_terminals", "abs_sal_points", "airport_point_overrides"],
  "rules": {"ports": "…", "airports": "…", "roads": "…", "rail": "…", "points": "…"},   // quotable texts
  "thresholds": {                                            // (new) the inclusion rules as numbers
    "ports":    {"min": null, "unit": null, "measure": "listed",
                 "text": "Every Major Seaport on the National Key Freight Routes Map (2022) with a land hex within 2 hexes. Port tonnage is not openly published."},
    "airports": {"min": 100000, "unit": "passengers", "measure": "passengers",
                 "text": "Airports with at least 100,000 passenger movements in 2023–24 …"},
    "airports_freight": {"min": 1000, "unit": "t", "measure": "freight_t",
                 "text": "… and any airport with at least 1,000 t of international air freight in 2023–24."}
  },
  "units": {"passengers": "passenger movements: revenue passengers arriving plus departing on scheduled services (a domestic trip counts at both ends)",
            "movements": "aircraft movements (arrivals plus departures, scheduled services)",
            "freight_t": "tonnes of international air freight, inbound plus outbound"},   // (new)
  "road_classes": [{"id": "key_freight", "name": "Key freight route"},
                   {"id": "secondary_freight", "name": "Secondary freight route"}],
  "rail_tiers":   [{"id": "key_freight", "name": "Key freight route"}],
  "hubs": {"L": "Major airport (10 million+ passenger movements)", "M": "Large airport (1–10 million)",
           "S": "Medium airport (250,000–1 million)", "N": "Regional airport (100,000–250,000)"},   // AU labels
  "roads": [[3721, 3722, 0, "Hume Highway"]],   // as the US: [a, b, class, name|null]
  "rail":  [[3721, 3845, 0]],                   // as the US: [a, b, tier]
  "ports": [{
    "id": "port-port-hedland",               // "port-" + slug of the map's name; unique
    "name": "Port Hedland", "type": "coastal",   // type: always "coastal" in AU (the art key)
    "rank": null,                            // no throughput ranking (tonnage not openly published)
    "throughput": null, "unit": null, "tons": null, "imports": null, "exports": null,
    "domestic": null, "foreign": null, "teu": null,   // all null in M4 (kept so a later tonnage source slots in)
    "year": 2022, "period": "2022",          // the map's year
    "x": 0.0, "y": 0.0, "cell": 0, "point_basis": "official", "estimates": [],
    "county": "…" | null, "cbsa": "…" | null, "state": "WA", "source": "kfr_points"
  }],
  "airports": [{
    "id": "SYD",                             // GA's IATA code; an airport GA lacks: "x-" + slug of its BITRE name
    "name": "Sydney Airport",                // GA's name; else the BITRE name in title case
    "city": "Sydney",                        // BITRE's AIRPORT name in title case (the place served)
    "hub": "L",                              // passenger class (below); null only for a freight-only inclusion
    "passengers": 40567873,                  // (new) passenger movements FY2023–24 (units.passengers); null if not in BITRE's file
    "passengers_prev": 39000000 | null,      // (new) FY2022–23, same basis
    "passengers_intl": 15847476 | null,      // (new) of which international (Int_Pax_Total)
    "movements": 300000 | null,              // (new) aircraft movements FY2023–24 (Acm_Total)
    "freight_t": 520440 | null,              // (new) international freight, t; null = no international services in the file
    "year": 2024, "period": "2023-24",       // year = the year the financial year ends
    "x": 0.0, "y": 0.0, "cell": 0,
    "point_basis": "official",               // (new) "official" | "locality" (≈ ABS SAL point)
    "estimates": [],                         // (new) ["point"] exactly when point_basis is "locality"
    "county": "…" | null, "cbsa": "1GSYD" | null, "state": "NSW",
    "source": "bitre_airport_traffic"        // the row's figures
  }]
}
```

* **Absent in AU** (US-only meanings): airport `enplanements`, `enplanements_prev` (FAA boardings) and `cargo_lbs`
  (FAA landed weight). Readers use `passengers` (labelled "passenger movements", with the double-count note from
  `units.passengers`), `passengers_prev`, `freight_t`.
* **Year.** Airports and air routes are both FY2023–24 **by design**: BITRE's annual airport file on data.gov.au
  stops at 2023–24 (its newer workbook is on bitre.gov.au, which refuses scripts), although the city-pairs files run
  to July 2026. `rules.airports`, trade.json `rule` and both sources' descriptions say so.
* **Airports.** Every airport in BITRE's FY2023–24 file with `passengers` ≥ 100,000 (47), plus every airport with
  `freight_t` ≥ 1,000 t (adds Toowoomba Wellcamp): **48**. Avalon is not in BITRE's file (commercial in confidence).
  Sorted by `passengers`, descending (null last). **`hub`** is a size class from `passengers`, not an official
  designation (`rules.airports` says so): `L` ≥ 10,000,000, `M` ≥ 1,000,000, `S` ≥ 250,000, `N` ≥ 100,000; `null`
  below 100,000 (Wellcamp). `freight_t` = Σ `Freight_Total_(tonnes)` over FY2023–24 (July 2023 – June 2024) for the
  airport's `AustralianPort`, rounded to whole tonnes; domestic air freight by airport is not published.
* **Airport points.** GA Major Aviation Terminals by BITRE name (GA `NAME` equal to it, or it followed by " -",
  " (" or " International": terminal rows; "Brisbane-Archerfield" and the like are other airports), with the
  researcher's aliases (NEWCASTLE → Williamtown NTL, THURSDAY ISLAND → Horn Island HID, KALGOORLIE →
  Kalgoorlie-Boulder); one point per airport (the mean of its terminals); `point_basis` "official". `id` = the
  terminals' IATA code, with one documented correction: GA's 2012 file codes Canberra "CNB" (Coonamble's code), so
  Canberra is **CBR**. `name` = GA's name without its terminal suffix, with " Airport" added unless it ends in
  "Airport" or "International" ("Williamtown Airport", "Cairns International"). Toowoomba Wellcamp (built 2014, not
  in GA's 2012 file): the Major Airport point of `kfr_points` ("official"). **Moranbah** (not in GA's file; its
  locality covers 3,047 km² and its centroid lies 25.6 km from the airfield, in another hex): a documented override,
  the centroid of the "Moranbah Aerodrome" polygon in the Queensland Government's Airport areas layer (CC BY 4.0), in
  `pipeline/config/airport_point_overrides.csv`, source **`airport_point_overrides`** ("official"). **Olympic Dam**
  (not in GA's file): the ABS SAL point of its locality ("locality", ≈, `estimates: ["point"]`); 282 of the
  locality's 284 km², and all of Roxby Downs, lie in its hex. An airport that cannot be placed is left out and printed (none expected).
* **Ports.** Every Major Seaport of `kfr_points` (47) whose point has an AU land cell within 2 rings: **45**
  (Barrow Island Port and Port Varanus Island have none and are left out, named in `rules.ports`). Sorted by `state`, then `name`. `rank` and
  every throughput field are `null`: BITRE's Australian Sea Freight and the ABS port tables are not reachable by script,
  and `rules.ports` and the Almanac say "port tonnage is not openly published". `state` = the owner of `cell` (the map
  files Amrun under NT; it is in Queensland).
* **Placement (ports, airports, bases: one rule).** `x`, `y` = the true point, map km. `point_basis`: `"official"` =
  the publisher's coordinates (GA, Key Freight Routes; later a Defence dataset); `"locality"` = the ABS SAL point of the
  site's locality (`abs_sal_points`), shown with ≈, `estimates: ["point"]`. `cell` = the AU land cell (`owner >= 0`) at
  the point, else the nearest AU land cell within 2 rings (`x`, `y` stay true). `county` = world.json
  `counties[county[cell]].geoid` or null; `cbsa` = the AU M3 footprint rule; `state` = the source's state as a postal
  abbr, else the owner of `cell` (ports: always the owner).
* **Roads and rail: the National Key Freight Routes (no volumes).** `kfr_routes` road layers 5 (Key Freight Route,
  class 0 `key_freight`) and 4 (Secondary Freight Route, class 1 `secondary_freight`), rail layer 6 (tier 0
  `key_freight`), rasterised to hex links with the US rules (4 km samples, hex walk, corner clips dropped; at least
  one end on AU land, no foreign end; a pair once with its best class). Road names: the map's `name`, else its
  `RouteNumbe`, else null; several names on one link → the most frequent. The UI labels both layers "key freight
  routes" (a 2022 policy map of nationally significant freight routes): no tonnage, values or origin–destination.
* Size ≤ 300 kB (eager).

#### trade.json (AU M4, eager): major air passenger routes

No open, scriptable origin–destination **freight** table exists, so trade.json holds **air passenger routes only**,
from `bitre_domestic_city_pairs`. The UI title is `title` ("Major air passenger routes"); it never says freight.

```jsonc
{
  "version": 1, "title": "Major air passenger routes",   // title: (new)
  "vintage": "BITRE Domestic airlines: top routes 2023–24", "year": 2024, "period": "2023-24",
  "sources": ["bitre_domestic_city_pairs"],
  "rule": "Domestic city pairs with at least 250,000 passenger trips in 2023–24 (BITRE publishes its top routes only), both directions.",
  "path_note": "Drawn as arcs between the two airports: not flight paths. Passengers, not freight.",
  "unit": "passengers",                    // (new) the unit of every `volume`
  "units": {"volume": "passenger trips a year, both directions"},   // (new)
  "directed": false,                       // (new) both directions in one figure, a < b
  "modes": [{"id": "air", "name": "Air passengers"}],
  "national": null,                        // (new) no national total is published with the top routes
  "zones": [{"id": "SYD", "kind": "airport", "name": "Sydney Airport", "short": "Sydney", "states": ["NSW"],
             "cities": ["1GSYD"], "anchor": {"cell": 9937, "x": 0.0, "y": 0.0, "city": "1GSYD" | null}}],
  "routes": [{"a": "MEL", "b": "SYD", "rank": 1, "volume": 8080486, "modes": {"air": 1}, "top_mode": "air",
              "commodity": null, "dist_km": 705, "path": [11123, 9937]}]
}
```

* **Zones** are airports (`kind` **"airport"**, `id` = the infrastructure.json airport `id`, `anchor` = its cell and
  point, `anchor.city` = its `cbsa`); `cities` = `[cbsa]` or `[]`. The kinds `state`, `city` and `port` stay valid
  for a later freight source. A BITRE city name matches the airport file's `AIRPORT` name (same publisher).
* **Routes**: every FY2023–24 pair with Σ `Passenger_Trips` ≥ 250,000 (about 40), both airports in infrastructure.json;
  at most 50; `rank` 1..N by `volume`; `a < b`; `dist_km` = BITRE's `Distance_GC_(km)`; `path` = `[a cell, b cell]`
  (drawn as an arc, as the US draws its route arcs).
* **Absent in AU**: `national_musd`, `commodities`, route `value_musd`, `tons_k`, `tmiles_m`, `top_commodity`, zone
  `faf`, `counties`, `partners`, `totals_musd`. Readers that size routes by `value_musd` use `volume`.

#### Census, GDP-volume and disasters blocks (cities.json, states.json, nation.json; AU M4)

The advisors used ≈ hex averages for six measures that the Census publishes for each city, state and Australia. These
**official** values are added, from the GCCSA, SUA, STE and AUS GCP DataPacks (`abs_census_gcp_2021`), with exactly
the formulas of the M2 lenses of the same name (so the AUS values equal the lenses' `national` values):

```jsonc
"census": {                       // (new) on every cities.json row, states.json row and nation.json `nation`
  "year": 2021, "source": "abs_census_gcp_2021",
  "median_age": 38.0,             // G02 median age of persons, years (1 decimal); 0 → null
  "veterans": 0.0254,             // G22 previously served ÷ (persons 15+ − ADF service not stated)
  "bachelors": 0.32,              // adults 25+ with a bachelor degree or higher: the citizens rule (au_census), so it
                                  // equals citizens.json education.bachelors_plus exactly
  "faith": 56.0,                  // affiliated per 100 who answered (G14), 1 decimal
  "health": 0.3165,               // age-standardised share with one or more long-term conditions (G20, 2021 Australian weights)
  "transit": 0.0672               // public transport share of people who travelled to work (G62), as the commute lens
}
```

Shares have 4 decimals. A value is null where the ratio's denominator is under 50 or the ABS publishes no figure.
Cities: the GCCSA row (capitals) or the SUA row (others; a cross-border SUA is one row); states: the STE row (not
Jervis Bay); nation: the AUS row. These are not estimates (no `estimates` entry, no ≈).

```jsonc
"gdp_volume": {                   // (new) states.json rows and nation.json `nation`; cities have none
  "measure": "chain volume measures", "unit": "aud", "source": "abs_state_accounts",
  "series": {"1990": 4.1e11, "…": 0, "2026": 7.9e11}   // year = the year the financial year ends; A$, nearest million
}
```

From 5220001 `Data1`: "<State> ; Gross state product: Chain volume measures ;" and "Australia ; Gross domestic
product: Chain volume measures ;", every year published (FY1989–90 to 2025–26). Real growth = ratio of two years;
chain volume components are not additive across states (never sum them).

```jsonc
"disasters": {                    // (new) states.json rows and nation.json `nation`
  "source": "nema_drfa_activations", "since": "2017-09-08", "total": 120,
  "by_year": {"2017": 3, "…": 0, "2026": 9},          // calendar year of disaster_start_date; every year since, 0 kept
  "by_hazard": {"Flood": 40, "Bushfire": 30, "…": 0} // hazard_type as NEMA writes it (first named hazard)
}
```

Distinct DRFA activations (`agrn`) with at least one LGA row in the state (LGA rows with a hazard type, start date on
or after 8 Sep 2017, as the `disasters` lens). The state is the LGA code's first digit. An activation is counted once
per state it names; the nation counts each `agrn` once (so states can sum to more than the nation). `by_hazard` keys
are the hazard types found (an activation with several listed takes the first). Same caveat as the lens: an
administrative funding decision, not a measure of damage.

#### military.json (AU M4, eager)

**Rule (user decision): only the major bases that the Department of Defence names on its public website, one generic
site per base, with its service branch, and nothing more.** The list is Defence's **Base induction directory**
(https://www.defence.gov.au/about/locations-property/base-induction), which scripts cannot read. With the user's
approval it was read in a browser on **2026-12-01** with the page's own service-group and state filters and
transcribed by hand (name, services, state; no page text, crests or images: the site is all rights reserved) into the
dated config `pipeline/config/defence_bases_2026-12-01.csv`, cited as source `defence_bases`. 64 entries.

* **Inclusion: one site per named base or establishment.** Excluded (7): the office-only entries Defence Plaza
  Melbourne, Defence Plaza Sydney, Campbell Park and Russell Office; and the regional groupings that are not single
  places, "Tasmania", "Metropolitan Perth and Regional Sites" and "Metropolitan Adelaide and Regional Sites". **57
  bases.** A later reading of the directory is a new dated config and a changelog line.
* **Component** (from the directory's service filter): exactly one of Navy, Army, Air Force → `navy`, `army`,
  `air_force`; several services, or listed only under "Department of Defence" → `joint`.
* **Point**: the ABS SAL point (`abs_sal_points`) of the base's locality, `point_basis: "locality"`,
  `estimates: ["point"]`, via a documented locality table in the builder
  (`pipeline/config/defence_base_localities.csv`: base name → SAL name, with `basis` "base" when the base lies in
  that locality (46 bases), or "near" (11 bases) when it is the nearest named locality or the town the base is known by, the base within
  about 30 km, e.g. RAAF Curtin → Derby (WA), RAAF Scherger → Weipa Airport). Every SAL name is checked against the
  ABS service. A base whose locality cannot be found is **left off** (printed, and listed in `rules.points`), never
  guessed.
* `state` = the directory's state filter as a postal abbr (HMAS Creswell is filed under ACT: it is in the Jervis Bay
  Territory, whose hex NSW owns). `ref` = the directory URL.

```jsonc
{
  "version": 1,
  "vintage": "Department of Defence, Base induction directory (read 1 Dec 2026)",
  "sources": ["defence_bases", "abs_sal_points"],
  "rule": "Bases and establishments named in the Department of Defence's Base induction directory, one site per base, with the service it belongs to. Offices and regional groupings are left out.",
  "rules": {"installations": "…", "points": "…"},
  "caveats": "Shows only that a base exists and which service it belongs to: no units, capabilities or personnel. Positions are locality centroids (≈), not base boundaries.",
  "components": [{"id": "army", "name": "Army"}, {"id": "navy", "name": "Navy"},
                 {"id": "air_force", "name": "Air Force"}, {"id": "joint", "name": "Joint"}],
  "installations": [{
    "id": "lavarack-barracks", "name": "Lavarack Barracks",   // name as the directory gives it
    "component": "army",                   // "army" | "navy" | "air_force" | "joint"
    "joint": false,                        // = (component == "joint")
    "status": "act", "tier": "major",      // always these in AU (kept for the forts layer)
    "x": 0.0, "y": 0.0, "cell": 0,
    "point_basis": "locality",             // "official" | "locality" (≈ ABS SAL point)
    "estimates": ["point"],                // ["point"] exactly for a locality point
    "locality": "Townsville City",         // (new) the ABS locality whose centre is the point, without its state
                                           // suffix ("Derby (WA)" → "Derby"): location metadata for the tooltip
                                           // ("≈ placed at the centre of Derby"), never anything about the base
    "county": "…" | null, "cbsa": "3017" | null, "state": "QLD",
    "source": "defence_bases",
    "ref": "https://www.defence.gov.au/about/locations-property/base-induction"
  }]                                       // sorted by component (army, navy, air_force, joint), then name
}
```

* **The key lists are closed.** Top level: exactly the 8 keys above. Installation: exactly the keys above. **Absent in
  AU**: `flagships`, `ranges`, `states`, `national`, `cities` (no Encampment), installation `area_km2`, `cells`,
  `parts`, `components`, `name_mirta`, `state_filed`, `curated`. No key anywhere may name personnel, capabilities,
  units, squadrons, ships, aircraft, headcounts or spending; `pipeline check` FAILs otherwise.
* `pipeline check` WARNs outside 10–100 bases. Serving and former ADF members by area are the Census (`veterans`
  lens, `census.veterans`), not this file.

#### Advisors (AU M4): what each one reads

All 10 advisors are rebuilt for Australia. Levels in `core/data.js`: **States** (8), **Cities** (50), **Small areas
(SA2)** (counties.json: the 9 AU M2 columns + `irsd`, `irsd_decile`). City, state and national values of median age,
veterans, degrees, religion, long-term conditions and public transport come from the **`census`** blocks (official).
For any other lens measure at city or state level the advisors use a **hex average (derived, ≈)**: the
residents-weighted mean of the lens's hex values over the city's `footprint` (state: its cells), labelled "≈ hex
average" with the lens's `note` (in M4 this applies to `irsd` and `disasters`).

| advisor (id) | reads | new in M4 |
|---|---|---|
| **Economy** (`economy`) | nation `gdp`, `gdp_year`, `gdp_by_industry` (≈), `industries`, `gdp_note`; states `gdp`, `gdp_by_industry`, **`gdp_volume`** (real growth over time); cities `gdp`, `gdp_by_state`, `population`, `growth`, `estimates`. GDP circles (area = `gdp`, colour = per person), leading cities (largest / per person ≥ 100,000 people / fastest growing), growth-vs-output scatter, **"Who specialises in what"** (below) | `gdp_volume` |
| **Prosperity & Housing** (`prosperity`) | `median_income`, `median_rent`, `median_mortgage`, `home_value` + basis, `rent_burden`, `unemployment`, `unemployment_latest`; lenses `income`, `rent`, `irsd`; counties `income`, `irsd`, `irsd_decile` | none |
| **Commerce** (`commerce`) | infrastructure.json airports (passenger movements, aircraft movements, international freight, classes), ports (listed, no tonnage: say so), `roads`/`rail` as "key freight routes"; trade.json "Major air passenger routes"; districts.json subdivisions 48 and 49 | infrastructure.json, trade.json |
| **Energy & Resources** (`energy`) | resources.json, states `energy` | none |
| **People** (`people`) | `population`, `pop_series`, `growth`, `census_population`, **`census.median_age`**; lenses `density`, `age`, `foreign_born`, `veterans`, `residents`; citizens age and nativity; counties `population`, `density` | `census` |
| **Knowledge** (`knowledge`) | **`census.bachelors`**, citizens education, `yields.science`, the knowledge district (54, 59, 70, 81); lens `bachelors` | `census` |
| **Culture** (`culture`) | wonders.json; **`census.faith`**, **`census.health`**; lenses `faith`, `faith_tradition`, `health`, `disasters`; states/nation **`disasters`** (activations by year and hazard) | `census`, `disasters` |
| **Land** (`land`) | world.json `cover`, `pct`, `tables.cover`; states `land`; lenses `forest`, `farmland`, `developed`; `yields.food` | none |
| **Military** (`military`) | military.json (bases by branch and state, map sites, table); **`census.veterans`**; lens `veterans`. No troops, spending, ranges or Encampment | military.json, `census` |
| **Explorer** (`explorer`) | every column above at the three levels, incl. the `census` fields, airports/ports counted per city (`cbsa`) and state | none |

The People and Explorer advisors may also show **`census.transit`** (public transport share).

**"Who specialises in what" (Economy, AU).** Location quotients from **districts.json** (Census 2021 jobs by place of
work): picker = the 19 divisions (nation.json `industries` without `dwellings`), then the subdivisions under their
division (districts.json `industries` with `level: "subdivision"`); per city `cities[id].divisions[key]` /
`.subdivisions[code]` = `[jobs, LQ]`; null LQ prints "–" and sorts last; label "jobs located in the city (place of
work, Census 2021)"; map: city circles coloured by LQ, log scale centred on 1.

**Gating.** The front end drops `commerce` and `military` from `LATER_AU` and `infrastructure`, `trade`, `military`
from the AU `absentData`. `HAS.commerce` = infrastructure.json `airports` non-empty; `HAS.military` = military.json
`installations` non-empty. Military's council group label is "Defence" in AU.

#### sources.json (AU M4)

Shape unchanged. Adds `bitre_airport_traffic`, `bitre_intl_city_pairs`, `bitre_domestic_city_pairs`,
`ga_major_aviation_terminals`, `kfr_points`, `kfr_routes`, `abs_sal_points`, `defence_bases` (publisher Department
of Defence, `license` "© Commonwealth of Australia, all rights reserved; names, services and states only, transcribed
by hand (facts)", the directory URL and the config file); `abs_census_gcp_2021`, `abs_state_accounts` and
`nema_drfa_activations` gain uses. Each M4 entry's `used_for` starts with "Commerce:" (airports, ports, key freight
routes, air routes) or "Military:" (bases); the extended uses start "People:", "Economy:" or "Culture:" as fits.
**`bitre_domestic_city_pairs`'s `used_for` is "Commerce: major air passenger routes (trade.json)"**: the map requests
trade.json only when some "Commerce:" line mentions routes or trade.json. `defence_bases`'s starts "Military:".
**AEMO licence (confirmed 2026-12-01)** on `nemweb_registration` and `wem_facilities`: "AEMO confirms its general
permission for anyone to use AEMO Material for any purpose, but only with accurate and appropriate attribution of the
relevant AEMO Material and AEMO as its author (https://aemo.com.au/privacy-and-legal-notices/copyright-permissions,
read 1 Dec 2026). Source: Australian Energy Market Operator (AEMO), <dataset>, accessed 2026-12-01." (no longer
UNVERIFIED). BITRE entries carry "© Commonwealth of Australia" (verified 2 Dec 2026) in `license`. Every `sources` id and row
`source` of infrastructure.json and trade.json is a sources.json id.

#### Checks (pipeline/check.py, region `au`, active once the M4 data exists)

`check_au_m4` runs on whichever M4 file or block exists and adds nothing before. The US builders' own `check()`
(infrastructure.py, trade.py, military.py) return a NOTE on AU files.

* infrastructure.json: top-level keys; `thresholds` (`ports.min` may be null), `units`; `hubs` keys L/M/S/N; road
  and rail links (neighbours, `a < b`, an AU land end, no foreign end, class in range, unique); ports: `port-<slug>`
  ids, `type` "coastal", `rank` 1..N by throughput or all null, `tons` = `throughput` when the unit is "t" else null,
  figures null or ≥ 0; airports: IATA or `x-<slug>` ids, sorted by `passengers`, each at or above the passenger
  threshold or the freight threshold, `hub` = its class (null only below 100,000), no `enplanements`/`cargo_lbs`;
  every site: `year` 1990–2026, `period`, a cell on AU land, `point_basis` official/locality with `estimates` ["point"]
  exactly for locality, `county`, `cbsa` by the footprint rule, `state`, `source` in `sources`. Counts are printed.
* trade.json: top-level keys, `unit` (incl. "passengers"), `directed`; mode ids ⊆ road/rail/sea/air in order; zones
  (kind state/city/port/airport, ids that exist); routes: known zones, `a < b` and unique, `rank` 1..N by volume,
  `volume` > 0, shares sum to 1, `top_mode` the largest, ≤ 50, `path` from anchor to anchor (air: 2 cells), no US keys.
* `census` blocks: shape and ranges on every city, state and the nation; the nation's values equal the lenses'
  `national` values (median age ±0.5, shares ±0.001, faith ±0.1); `census.bachelors` = citizens
  `education.bachelors_plus` ±0.001 where both exist. `gdp_volume`: years ascending to `gdp_year`, numbers > 0.
  `disasters`: `total` = Σ `by_year` = Σ `by_hazard`, the nation's total ≤ Σ states and ≥ the largest state.
* military.json (when present): the closed key lists, `components` exactly the four, branch/`joint` consistency,
  no forbidden keys, placement as above (every base `locality` unless official), a WARN outside 10–100 bases; the
  57 bases of the config's inclusion rule, minus the ones printed as unplaceable.
* sources.json: every cited id exists and its `used_for` names "Commerce:" or "Military:".

## cities.json

A list sorted by population, descending:

```jsonc
{
  "id": "35620",                  // 5-digit CBSA code
  "name": "New York", "full": "New York-Newark-Jersey City, NY-NJ Metro Area",
  "states": ["NY", "NJ"], "metro": true, "capital": false,   // capital: the national capital (Washington)
  "x": 3912.1, "y": 1100.4,       // principal city's true position (map km)
  "cell": 4567,                   // land cell (owner >= 0), unique per city where possible; banners anchor here
  "population": 20112448, "employed": 9876543,
  "yields": {"food": 15523, "production": 1059252, "gold": 2.1e12, "science": 1470849, "culture": 252479},  // any may be null
  "jobs": {"agriculture": 123, "...": null},
  "median_income": 98000, "median_rent": 1700, "home_value": 650000, "unemployment": 0.0578, "rent_burden": 0.227,
  // US: rent_burden = median_rent × 12 ÷ median_income. AU (M1): the share of renting households paying MORE THAN 30%
  // of income (RAID, SA2 sums); see "Housing and unemployment (AU M1 decisions)".
  "gdp": 2.1e12, "gdp_year": 2024,                       // BEA, current dollars; null if unavailable
  "gdp_by_industry": {"manufacturing": 1.2e11, "...": null},  // optional. BEA-withheld (D) county values are
                       // recovered from parent/sibling lines, else the parent's remainder is split in national proportions
  "gdp_undisclosed": null,          // optional: total minus the industries above when some stay null (usd), else null
  "gdp_estimated": ["utilities"],   // optional: industries whose value includes an apportioned county figure, or null
  "growth": 0.0174, "growth_years": [2021, 2025],         // population change, see below
  "counties": ["34003", "36005", "..."],                  // member county GEOIDs (OMB delineation, list 1), sorted
  "footprint": [3721, 3722, 3845, "..."],                 // US land cells of the metro, sorted (see below)
  "pop_series": {"2020": 20081935, "2021": 19708911, "...": null, "2025": 20112448},  // PEP, or null
  "ranks": {"population": 1, "gdp": 1, "gdp_per_capita": 12, "growth": 301,
            "food": 1, "production": 1, "gold": 1, "science": 1, "culture": 1},     // 1 = top; null if value null
  "peers": ["31080", "16980", "..."]                      // ids of the 5 cities closest in population
}
```

* **`footprint`**: the hexes that make up the metro on the map (City view). A US land cell (`owner >= 0`) belongs to
  a city when at least 4 of its 7 county samples (`_world.county_samples`) fall in the CBSA's member counties. The
  city's own `cell` is always included, even when it fails that test (a small metro, or a banner cell nudged away), so
  `footprint` is never empty. A cell is in at most one footprint by the majority rule, but a city's own `cell` may also
  sit in a bigger neighbour's footprint.
* **`counties`**: the CBSA's member counties from the OMB delineation (`cbsa_delineation`, list 1), the same list GDP is
  summed over. Some may be outside the map's county list (none are, today).
* **`pop_series`**: `{year (string): population}` for every year of the population-estimates vintage (2020 … latest,
  `pep_population`), on today's metro borders. A year without an estimate is `null`; the whole field is `null` when the
  CBSA is not in the estimates or its county list there differs from the delineation (the same guard as `growth`).
  These are PEP numbers, so the latest year will not equal the ACS `population`.
* **`ranks`**: rank among all cities in cities.json (metro and micro), 1 = highest, for `population`, `gdp`,
  `gdp_per_capita` (`gdp / population`), `growth` (1 = fastest growing) and each yield key. `null` where the value is
  null; non-null ranks are a permutation of 1..N, ties broken by population.
* **`peers`**: the 5 other cities whose population is closest to this one's, by ratio (|log(p / q)|), nearest first.

**Growth** (cities, states and `nation.nation`): `growth = population(end) / population(2021) - 1`, a fraction
(0.0174 = +1.74%), over `growth_years = [2021, end]`, where `end` equals nation.json `year` (the ACS year the panels
show). Both populations come from one vintage of the Census population estimates (PEP, source `pep_population`), which
estimates every year on the current (July 2023) metro delineations and with the same methods. So a city's growth is
like for like: no county added or dropped between the two years (e.g. Chicago without Kenosha County in both years,
Connecticut's planning regions back to 2020, renamed areas such as Kiryas Joel-Poughkeepsie-Newburgh), and no mix of
estimate vintages. `population` itself stays the ACS 1-year total; the two are different estimates and will not
divide exactly. The same `growth_years` is used in every file; it is null only when no estimates were fetched.
`growth` is **null** (never a guess) when:

* |growth| > 25% (a sanity cap; no area comes near it);
* for cities: the CBSA is not in the PEP metro file, or its member counties there differ from the OMB delineation
  the rest of the map uses (`cbsa_delineation`). See `pipeline/build/growth.py`.

Currently every city, every state and the nation have a rate. `check` fails if a state or the nation has none while
`growth_years` is set, if rows disagree on `growth_years`, or if it does not end at nation.json `year`.

## states.json

A list in the same order as world.json `states`, each with the same economic fields as a city (`population`, `employed`,
`yields`, `jobs`, medians, `unemployment`, `rent_burden`, `gdp`, …) plus `fips`, `abbr`, `name`,
`growth`/`growth_years` (as above), `ranks: {yieldKey: 1..49}` (1 = largest), and `label: {x, y, angle, size}` (null
for a state without hexes, i.e. DC). `label` is an optional suggested anchor for the big state name: `angle` in degrees
clockwise, `size` a suggested font height in map km, clamped to 14..110 km. The 14 km minimum can exceed very small
states (RI, DE), so the frontend should still clamp or hide those labels. The frontend may compute its own.

Also, per state:

```jsonc
"land": {"forest": 0.312, "crop": 0.204, "pasture": 0.051, "grass": 0.12, "shrub": 0.08, "wetland": 0.06,
         "developed": 0.044},   // or null (no hexes, i.e. DC)
"energy": {"unit": "MW", "total": 30530,
           "by_type": {"nuclear": 3937, "hydro": 0, "coal_plant": 0, "gas_plant": 5100, "geothermal": 0,
                       "pumped_storage": 0, "wind": 0, "solar": 7250, "battery": 4200},
           "sites": {"nuclear": 1, "hydro": 0, "...": 0},
           "note": "Only the mapped sites in resources.json ... not the state's total capacity."}
```

* **`land`**: land-cover shares as **0..1 fractions**: the mean of world.json `pct` over the state's cells
  (`owner == index`) that have land-cover samples (`cover > 0`). Keys are world.json `pct` keys. `null` for a state
  without such cells (DC).
* **`energy`**: MW summed from resources.json items whose `cell` is in the state, for every resource type with unit
  `MW` (all such types appear; `0` means no mapped site, a real zero for the map, not for the state). **It only counts
  the mapped sites above each type's threshold** (e.g. gas plants ≥ 1,500 MW, wind ≥ 500 MW per hex; see the types'
  `description`), so it is **not** the state's total generating capacity; `note` says so in plain words for the UI.
  Items count in their resources.json `state`; a site EIA files once per state (Hoover Dam, AZ + NV) is one item
  and counts in the state of its larger part. `sites` = number of mapped sites per type.
  `energy` is `null` if resources.json was not built.

## nation.json

```jsonc
{
  "vintage": "ACS 2025 1-year", "year": 2025,
  "gdp_vintage": "BEA CAGDP2, 2024",
  "nation": { /* same economic shape as a city */ },
  "yields": [{"key": "food", "icon": "y-food", "emoji": "🌾", "label": "Food", "color": "#7fbf3f",
              "unit": "workers|usd", "description": "..."}],
  "industries": {"agriculture": "Agriculture, forestry, fishing & hunting"}
}
```

## lenses.json

Produced by `pipeline/build/lenses.py`. The AU lens set and the AU additions (`method`, `residents`, `estimate`,
`national`, format `index`) are under "AU M2".

```jsonc
{
  "vintage": "ACS 2024 5-year",
  "groups": [{"id": "people", "name": "People"}, {"id": "prosperity", "name": "Prosperity"}, {"id": "knowledge", "name": "Knowledge"},
             {"id": "life", "name": "Daily life"}, {"id": "land", "name": "Land"}],
  "lenses": [{
    "id": "density", "group": "people", "name": "Population", "icon": "l-people", "emoji": "👥",
    "unit": "people / km²", "format": "int|usd|pct|float|minutes|years",   // pct values are 0..1 fractions
    "scale": "log|linear", "domain": [1, 2000],   // 2nd-98th percentile of the hex values, computed at build time "ramp": ["#..", "..."], "higher_is": "good|bad|neutral",
    "source": "acs_5yr", "description": "...",
    "values": [number|null],       // per cell; null on non-US cells
    "note": "..."                  // optional: a short caveat the legend always shows (e.g. what a count does not measure)
  }]
}
```

**Categorical lenses** (`"format": "category"`): each value is an integer index into `categories` (or null);
`"categories": [{"id": "catholic", "name": "Catholic", "color": "#…", "description"?: "…"}]` (≥ 2), `ramp` = the
categories' colours in the same order, `"scale": "linear"`, `"domain": [0, n - 1]` (so the ramp stops land exactly on the
colours). The legend shows swatches (click one to show only it) and tooltips show the category name. `check` enforces all
of this.

**County lenses from the Religion Census, CDC PLACES, FEMA and ACS veterans** (ids are a contract with the frontend, which may link to them):

| id | group | format | values | note (legend caveat) |
|---|---|---|---|---|
| `faith` | `faith` (group "Faith") | `float`, unit `adherents per 100 residents`, domain clamped to `[0, 100]` | 2020 U.S. Religion Census adherents ÷ 2020 population × 100 (compute it; do not trust the RATE columns), per county spread to hexes like the other county lenses. Can exceed 100 (adherents are counted where the congregation is) | required: counts congregations' adherents where they worship, not residents' beliefs; about half of Americans are counted; some traditions (notably historically Black churches) are under-reported; 2020 data |
| `faith_tradition` | `faith` | `category`: `evangelical`, `mainline`, `black_protestant`, `catholic`, `orthodox`, `lds`, `other` (Latter-day Saints split out of ARDA's "Other") | the county's largest tradition by adherents; null where no adherents were reported | same caveat |
| `amenities` | `life` | `float`, unit `index`, `higher_is: good` | 100 − 10 × mean z-score of the CDC PLACES age-adjusted shares of frequent mental distress, depression, fair/poor health and no leisure-time activity (state the exact recipe in `description`); null where PLACES has no BRFSS core data (all of KY and PA in the 2025 release): never imputed | required: model-based estimates, not a happiness survey |
| `disasters` | `hazards` (group "Hazards") | `int`, unit `declarations` | distinct FEMA major-disaster (DR) declarations naming the county since 2000 (Biological/COVID excluded; deduplicated by disaster number) | required: a declaration is an administrative act, not a measure of damage |
| `veterans` | `people` | `pct` (0..1) | ACS 5-year `B21001_002 / B21001_001` (veterans among civilian adults 18+) | |

Connecticut: the map's counties are the 2022 planning regions (`09110`…`09190`). Sources on the 8 legacy counties (USRC,
FEMA) need an overlap crosswalk, or CT stays null and the lens `note`/`description` says so.

**As built** (`pipeline/build/lenses.py` `community_lenses`, appended after the land lenses so the
existing lenses keep their array positions; every county value is spread to hexes with the same population weights as
the other county lenses, and the county formulas are shared with counties.json):

* `faith` (source `usrc_2020`): county `adherents / POP2020 × 100` (1 decimal); hex = population-weighted mean;
  `domain` fixed `[0, 100]` (no percentile note); counties can exceed 100 (max ≈ 450). **CT is null** (USRC's 8 old
  counties are not apportioned: no town-level adherent counts exist), as are the two counties with a blank total.
* `faith_tradition` (`usrc_2020`): categories in this order `evangelical, mainline, black_protestant, catholic, orthodox,
  lds, other` (each `{id, name, color, description}`; `other` = ARDA "Other" minus Latter-day Saints). Hex value = the
  tradition with the most adherents after summing each county's adherents × the share of the county in the hex; null
  where none were reported. Icon `l-faith-tradition`, name "Largest tradition".
* `amenities` (`cdc_places`), **named "Wellbeing"** (the id stays `amenities` for URLs and icons; the description says
  it stands in for the strategy-game Amenities): `100 − 10 × mean(z)` over `mhlth, depression, ghlth, lpa` (`_adjprev`), z against the
  unweighted mean ± SD of all mapped counties that have all four (the values are printed in `description`); unit
  `index (100 = average county)`, 1 decimal. Null for KY, PA (and Loving County, TX). PLACES already uses CT planning
  regions.
* `disasters` (`fema_declarations`): hex = population-weighted mean of the county counts **rounded to a whole number**
  (`format: int`); no nulls (0 = no declaration, a real zero). CT regions count a disaster declared for any old county
  they overlap (Census town crosswalk `ct_cou_to_cousub_crosswalk.xlsx`).
* `veterans` (`acs_5yr`): pct, 4 decimals; no `note`.
* Icons (fall back to the emoji until `web/js/icons.js` has them): `l-faith` 🕍, `l-faith-tradition` ⛪, `l-amenities` 🎭,
  `l-disasters` 🌪️, `l-veterans` 🎖️. Groups `faith` and `hazards` sit between `life` and `land`.
* `lenses.py` defines `check(web_dir)` (presence, required notes, faith domain, a short coverage summary).

## resources.json

```jsonc
{
  "types": [{"id": "nuclear", "name": "Nuclear plant", "category": "energy|mineral|agri",
             "emoji": "☢️", "icon": "r-nuclear", "color": "#e8d44d",
             "unit": "MW", "description": "...", "source": "eia_860m"}],
  "items": [{"type": "nuclear", "name": "Palo Verde", "x": 1234.5, "y": 2345.6, "cell": 4321,
             "value": 3937, "detail": "3 units, Arizona Public Service"}]
}
```

Each item also has `"state": "AZ"` (the state the source files the site under, e.g. EIA's plant state; for oil/gas
play hexes, or when that state is not on the map, the state owning its `cell`; a border site such as Vogtle, GA, can sit
in a hex another state owns) and `"cbsa": "38060"` (the id of the
cities.json city whose member counties contain the county at the cell's centre, `world.county[cell]`, or `null`).

Items are the meaningful sites only (thresholds are documented in each type's `description`). The frontend draws at most
one icon per cell at low zoom (the highest-ranked type wins) and may show more when zoomed in.

```jsonc
"summary": {
  "note": "Totals of the mapped sites only (each type's threshold applies) ...",
  "national": {"nuclear": {"count": 54, "value": 96952, "unit": "MW"}, "oil": {"count": 120, "value": null, "unit": "km² play area"}},
  "states":   {"AZ": {"nuclear": {"count": 1, "value": 3937, "unit": "MW"}, "...": {}}}   // only types present
}
```

`summary.national` has every type in `types`; `summary.states` has, per state abbr with at least one item, the types
present there. `value` is the sum of the items' `value` (nulls skipped), or `null` for a type whose values are not
additive: oil and gas items each carry their whole play's area, so summing them is meaningless.

## counties.json

One row per county on the map (the lower 48 + DC, world.json `counties` order), **column-oriented** (AU: one row per
mapped SA2 with the 9 columns of "AU M2"):

```jsonc
{
  "vintage": "ACS 2024 5-year",
  "fields": [{"key": "population", "label": "Population", "format": "int", "unit": "people", "higher_is": "neutral",
              "source": "acs_5yr", "description": "..."}],    // one entry per column, in column order
  "columns": ["geoid", "name", "state", "population", "land_km2", "density", "income", "home_value", "poverty",
              "median_age", "foreign_born", "bachelors", "broadband", "commute", "homeownership", "uninsured",
              "forest", "crop", "pasture", "developed", "cbsa", "cell"],
  "rows": [["01001", "Autauga County", "AL", 59285, 1539.6, 38.5, 69841, 197900, 0.11, 39.1, ...,  "33860"]]
}
```

`rows[i][j]` is column `columns[j]` of county i; `fields` describes each column (`fields[j].key == columns[j]`).
`format` is one of the lens formats plus `text` (geoid, name, state, cbsa) and `km2`; as in lenses, `pct` values are
**0..1 fractions**. County metrics are computed exactly as the matching lenses (lens id `age` → `median_age`, `home` →
`home_value`). `density` = ACS population ÷ Gazetteer land area (people / km²). Land shares (`forest`, `crop`,
`pasture`, `developed`, same groupings as world.json `pct`) are the mean of the hex shares over the county's sample
points (`_world.county_samples`: a hex counts once per sample of the county in it), `null` for small counties that no
sample hits. `cbsa` is the cities.json id of the metro/micro area the county belongs to (OMB delineation), or `null`
(not in a CBSA, or in one too small for ACS 1-year data and so not in cities.json). `cell` (format `int`) is a
representative US land cell: the one nearest the county's Gazetteer centre point, in its own state where possible, so a
county smaller than a hex can still be ringed and framed. `null` always means no data.

**Faith, wellbeing, disaster and veteran columns** (`pipeline/build/counties.py` `community_fields`; `fields` describe
each, same null rules), after `cell`, in this order: `faith` (float, adherents per 100 residents, 1 decimal; null for CT), `faith_tradition` (text: a `faith_tradition`
category id), `amenities` (float index, 1 decimal), `mhlth` (pct, PLACES age-adjusted frequent mental distress),
`loneliness` (pct, PLACES; null in about 845 counties of states PLACES 2025 left out), `disasters` (int, DR declarations
since 2000-01-01, 0 = none), `veterans` (int, `B21001_002`), `veterans_pct` (pct of civilians 18+), `armed_forces` (int,
ACS `B23025_006`), `armed_forces_pct` (pct of population 16+). A column whose source interim is missing is all null.
Categorical county columns are `text` (the category id), not `category`.

## Optional map-layer files

Every file below is **optional**: the app and `check` work without it, and each owning builder validates its own file with
a `check(web_dir)` (see Pipeline conventions). Shared rules:

* Top level always has `"version": 1`, `"vintage"` (a human string, or `{part: string}`), and `"sources": [source ids]`
  (sources.json ids, so the Almanac can cite them).
* `cell` = a world.json cell index (pointy-top odd-r, `row * cols + col`); a site's `cell` is a US land cell (`owner >= 0`)
  unless stated. `x`, `y` = map km. `county` = 5-digit GEOID from world.json `counties` (or null), `cbsa` = a cities.json
  `id` (or null), `state` = postal abbr.
* Money is **US dollars** (not thousands or millions) unless the key says otherwise (`_musd`); shares are 0..1 fractions;
  `null` = unknown, never `0`. A value that is a **lower bound** (suppressed parts left out) says so (`lower_bound: true`
  or a `suppressed` count).
* Rules that pick things (districts, wonders, routes) are published inside the file as text (`rule` / `rules`) so the UI
  and the Almanac can quote them.
* **Loading** (browser): `infrastructure`, `military`, `wonders`, `trade` load eagerly right after the first frame (keep
  each **under ~300 kB**); `citizens`, `districts`, `disasters` load on demand with `app.loadData(name)`.

### citizens.json (lazy)

Per metro, the citizen mix for the City View's person icons, from ACS 1-year (`acs_1yr`), built by
`pipeline/build/citizens.py`. Figures are computed in the pipeline with **largest-remainder rounding** (each row's
figures sum exactly to its `figures` count), so the frontend only draws icons. About 950 kB: load on demand.

```jsonc
{
  "version": 1, "vintage": "ACS 2025 1-year", "year": 2025, "sources": ["acs_1yr"],
  "figures": {"workforce": 20, "age": 10, "commute": 10},   // icons per row (education/nativity have no figures)
  "rows": {"workforce": "Employed civilians 16+ by occupation", "age": "…", "commute": "…", "education": "…", "nativity": "…"},
  "groups": {   // the categories of each row, in display order
    "workforce": [{"key": "executive", "label": "Executives & managers", "icon": "c-executive",
                   "lines": "C24010 004 (male lines; female = male + 36)"},
                  {"key": "engineer"}, {"key": "scholar"}, {"key": "healer"}, {"key": "service"}, {"key": "clerk"},
                  {"key": "farmer"}, {"key": "builder"}, {"key": "maker"}],
    "age": [{"key": "child"}, {"key": "young"}, {"key": "midlife"}, {"key": "elder"}],
    "commute": [{"key": "drove_alone"}, {"key": "carpool"}, {"key": "transit"}, {"key": "walk"}, {"key": "other"}, {"key": "home"}],
    "education": [{"key": "less_than_hs"}, {"key": "high_school"}, {"key": "some_college"}, {"key": "bachelors"}, {"key": "graduate"}],
    "nativity": [{"key": "born_in_state"}, {"key": "other_state"}, {"key": "native_abroad"}, {"key": "foreign_born"}]
  },   // every entry has "label", "lines" and a suggested "icon" id (c-*; not yet in icons.js: fall back to a person)
  "rule": {"specialist_high": 1.5, "specialist_low": 0.67, "min_share": 0.01, "max_high": 4, "max_low": 2, "text": "…"},
  "national": { /* a row for the US (geos 0100000US); "specialists": [] and no "reliable" */ },
  "cities": {"41940": { /* a row */ }}   // every cities.json id; a city absent from all five tables → null
}
// a row:
{
  "workforce": {"total": 1056000, "counts": {"executive": 211000, …}, "shares": {"executive": 0.2, …},
                "figures": {"executive": 4, …}} | null,      // null when Census left the CBSA out of C24010
  "age": {"total": …, "counts": {…}, "shares": {…}, "figures": {…}, "median": 38.4 /* B01002_001, or null */} | null,
  "commute": {"total": …, "counts": {…}, "shares": {…}, "figures": {…}} | null,   // workers 16+ (C08301_001)
  "education": {"total": …, "counts": {…}, "shares": {…}, "bachelors_plus": 0.57} | null,  // adults 25+
  "nativity": {"total": …, "counts": {…}, "shares": {…}, "foreign_born": 0.42, "born_in_state": 0.31} | null,
  "specialists": [{"row": "workforce", "key": "engineer", "share": 0.26, "national": 0.074, "ratio": 3.5}],
  "reliable": true   // false for micropolitan areas (1-year margins of error are large there; the UI greys them)
}
```

* `counts` are whole people (rounded estimates); `shares` = count ÷ `total`, 3 decimals; every category of a row is
  present (a category can be 0). A row is null when Census left the CBSA out of that table (2025: 15 cities have no
  C24010 row, 10 no C08301 row) — never zeros.
* `specialists`: categories of any row whose share is ≥ 1.5× (up to 4, strongest first) or ≤ 0.67× (up to 2,
  strongest first) the national share; categories under 1% both in the city and nationally are skipped as noise.
  Ratios are computed from unrounded shares. Use them for the up/down chevrons and the "great person" call-out.

Category → lines (C24010 male line, female = +36): executive 004; engineer 007; scholar 011; healer 016 + 020; service
019 − 020; clerk 027; farmer 031; builder 030 − 031; maker 034 (they sum to `C24010_001`). Age (B01001 male, female = +24):
child 003-006, young 007-012, midlife 013-019, elder 020-025. Commute (C08301): drove_alone 003, carpool 004, transit 008,
walk 009, other 010, home 011 (shares of workers, not of all people). Education (C15003): less_than_hs 002-009,
high_school 010-011, some_college 012-014, bachelors 015, graduate 016-018. Nativity (B05002): born_in_state 003,
other_state 004, native_abroad 002 − 003 − 004, foreign_born 013. All five sums were verified to equal each table's
total line on the national row. Labels are plain words (original names; no game's unit names).

### districts.json (lazy)

Real industry specialisation from BLS QCEW annual averages (`bls_qcew`, ~40 industry slices), as strategy-game
districts, built by `pipeline/build/districts.py`. 2025 QCEW publishes metros as totals only, so **metro values are
sums of member counties** (cities.json `counties`), and LQ = (metro jobs in the district's NAICS ÷ metro total covered
jobs) ÷ (the same US ratio). The total is QCEW industry 10, all ownerships. About 670 kB: load on demand.

```jsonc
{
  "version": 1, "vintage": "BLS QCEW 2025 annual averages", "year": 2025, "sources": ["bls_qcew", "ipeds"],
  "rule": {"min_lq": 1.25, "min_jobs": 1000, "min_share": 0.01, "specialty_lq": 3.0, "specialty_jobs": 5000, "specialty_share": 0.005, "max_per_city": 5,
           "harbor_needs_water": true, "badge_lq": 6.0, "badge_share": 0.03, "college_share": 0.15, "text": "…(quote this in the UI)…", "county_note": "…"},
  "catalog": [{
    "id": "campus", "name": "Campus", "icon": "d-campus", "color": "#4a7bd0",
    "naics": ["5417", "6113", "5415", "5132", "5182"],   // codes summed for the district's score
    "own": [1, 2, 3, 5],                                  // QCEW ownership codes summed
    "sub": {"5417": "Research labs", "6113": "Universities", "5132": "Software", …},  // the listed specialities
    "badge": {"id": "scientific", "label": "Knowledge city", "labels": {"6113": "College town", "5132": "Tech city", …}},
    "description": "…", "caveat": null        // e.g. encampment: "Civilian defense staff only; …"
  }],
  "industries": {"3344": {"title": "Semiconductor and other electronic component manufacturing", "us_emp": 380000}},
  "national": {"emp": 155732363, "avg_pay": 76000},
  "cities": {"41940": {
    "emp": 1180000, "avg_pay": 152000, "counties": [2, 2],      // [counties with a disclosed total, member counties]
    "top": [{"naics": "3344", "emp": 45000, "lq": 15.1, "avg_pay": 251000, "oty_pct": 0.021,
             "suppressed": 0, "lower_bound": false}],           // up to 8 fetched industries by LQ (≥ 1,000 jobs,
                                                                // all ownerships; the 2-digit 31_33/52/22 excluded)
    "districts": [{"id": "campus", "lq": 2.82, "emp": 157377, "share": 0.133, "avg_pay": 190000,
                   "sub": "5415", "sub_lq": 4.66, "sub_emp": 60000,  // strongest speciality (null if none ≥ 1,000 jobs, LQ > 1)
                   "sub_lower_bound": false,  // the speciality's own value is a lower bound (show ≥)
                   "via": "broad",            // "broad" (the district passes) | "specialty" (only a speciality does)
                   "strength": 101000,        // jobs above the national norm, emp − emp/LQ: the ranking key
                   "suppressed": 2, "lower_bound": true}],   // passing the rule, strongest first, ≤ 5
    "badge": {"id": "scientific", "label": "Tech city", "district": "campus", "basis": "qcew",
              "text": "Computer services: 4.7× the national share of jobs"}  // "≥4.7×" when a lower bound;
                                                    // "Seat of government"/"Capital city" only for capital metros
           | {"id": "scientific", "label": "College town", "district": "campus", "basis": "ipeds", "withheld": true,
              "text": "Pennsylvania State University: R1 research university enrolment equal to 34% …"}
           | null
  } | null},                                                    // null: no member county has QCEW data
  "counties": {"06085": {"emp": 1100000, "districts": [["campus", 2.9, 150000]]}}  // [id, lq, emp], same rule
}                                                               // (no Harbor water test), every county with a total
```

Districts (fixed ids, in this order; NAICS 2022):

| id | name | summed NAICS (own) | specialities (`sub`) | badge id |
|---|---|---|---|---|
| campus | Campus | 5417, 6113, 5415, 5132, 5182 (all) | research labs, universities, software, computer services, data hosting | scientific |
| commercial_hub | Commercial hub | 52 (all) | 5231 securities, 524 insurance | commercial |
| industrial_zone | Industrial zone | 31-33, 211, 2121 (all) | 3361 autos, 3344 chips, 3254 pharma, 3241 refining, 331 metals, 211 oil & gas, 2121 coal | industrial |
| harbor | Harbor | 483, 4883 (all) | shipping lines, port services | maritime |
| theater_square | Theater square | 711, 512, 516 (all) | arts & sports, film, broadcasting | cultural |
| entertainment_complex | Entertainment complex | 713, 721 (all) | 7132 casinos, 713 amusement, 721 hotels | entertainment |
| aerodrome | Aerodrome | 481, 4881, 3364 (all) | airlines, airport services, aerospace | aviation |
| government_plaza | Government plaza | 921-927 (federal, state) | offices, courts/police/prisons, benefits, economic agencies, 927 space | governmental |
| encampment | Encampment | 928110 (federal, state) | defense civilians | militaristic |
| aqueduct | Aqueduct & dam | 22 (all) | 2211 power, 2213 water | utility |

* **Rule** (also in `rule.text`): a district appears when its summed LQ ≥ 1.25 and it has ≥ 1,000 jobs or ≥ 1% of the
  metro's jobs (`via: "broad"`), or when one of its specialities has LQ ≥ 3 with ≥ 1,000 jobs (`via: "specialty"`, e.g.
  Houston's oil and gas inside an average-sized Industrial zone: `lq` is then below 1.25). Districts are ranked by
  `strength` (jobs above the national norm, the larger of the district's and its qualifying speciality's), so a small,
  extreme speciality does not outrank what most of a city does; up to 5. Harbor needs a footprint hex that is water or
  next to water, or that a world.json river crosses.
* **Badge** = the strongest district's `badge`, unless a listed district has LQ ≥ `badge_lq` (6) and ≥ `badge_share`
  (3%) of the metro's jobs, in which case the strongest such district (Huntsville, Alamogordo: Military town). So
  `badge.district` is one of the city's `districts`, not always the first. The label is the speciality's nickname
  (`labels[sub]`) when that speciality has LQ ≥ 3, else the district's generic nickname — one vocabulary of nicknames:
  Knowledge city, Finance city, Factory town, Port city, Arts city, Resort city, Air hub, Government town, Military
  town, Utility town. A Government plaza in the national capital (cities.json `capital`) is "Capital city".
  `basis: "ipeds"`: when no Campus district passes because BLS withheld some of a member county's Campus rows, and R1
  universities' IPEDS 12-month enrolment is ≥ `college_share` (15%) of the metro's population, the badge is
  "College town" (`district: "campus"`, `withheld: true`; the campus is *not* in `districts`; State College, Ithaca,
  Champaign, Ames …). null when no district passes and no such rule applies ("diversified").
* Suppressed county rows (`disclosure_code` N, published as 0) are left out of the sums: `suppressed` = how many member
  counties had a withheld part of that value, `lower_bound` = suppressed > 0 (the UI shows "≥"). A value with no
  disclosed county at all is null, never 0. Big single employers are often withheld (e.g. the University of Michigan in
  Ann Arbor, Penn State), so Campus undercounts some college towns.
* Encampment here is QCEW NAICS 928110 (civilian DoD staff and state Guard employees). Uniformed troops come from
  military.json `cities`: the City View shows an Encampment when either file has one, with military.json's tier label.
* QCEW leaves out the self-employed, most farm workers, railroads and uniformed military; jobs are counted where the
  employer's establishment is, not where workers live.

### infrastructure.json (eager)

Tile improvements: roads and rail rasterised onto hex links (no polylines), plus ports and airports as sites. Built by
`pipeline/build/infrastructure.py` from `natural_earth_roads` (NE 1:10m roads + railroads, pinned v5.1.2), `usace_ports`
and `faa_airports` (both in `pipeline/sources/transport_hubs.py`). About 200 kB.

```jsonc
{
  "version": 1,
  "vintage": {"roads": "Natural Earth v5.1.2 (1:10m)", "rail": "…", "ports": "USACE principal ports, CY2023 tonnage",
              "airports": "FAA CY2025 enplanements, CY2025 all-cargo"},
  "sources": ["natural_earth_roads", "usace_ports", "faa_airports"],
  "rules": {"roads": "…", "rail": "…", "ports": "…", "airports": "…"},   // selection rules, quotable in the UI
  "road_classes": [{"id": "interstate", "name": "Interstate"}, {"id": "major", "name": "Major highway"}],
  "rail_tiers": [{"id": "main", "name": "Main line"}, {"id": "secondary", "name": "Secondary line"}],
  "hubs": {"L": "Large hub", "M": "Medium hub", "S": "Small hub", "N": "Nonhub primary"},
  "roads": [[3721, 3722, 0, "I-95"]],   // [cell a, cell b, class index, route name or null]; a < b, neighbours, unique pair
  "rail": [[3721, 3845, 0]],            // [a, b, tier index]; a < b, neighbours, unique pair
  "ports": [{"id": "2031", "name": "Houston Port Authority", "type": "coastal|great_lakes|inland", "rank": 1,
             "tons": 309531236, "domestic": …, "foreign": …, "imports": …, "exports": …, "year": 2023,   // short tons
             "x": …, "y": …, "cell": 9123, "county": "48201", "cbsa": "26420", "state": "TX"}],     // sorted by rank
  "airports": [{"id": "ATL", "name": "Hartsfield/Jackson Atlanta International", "city": "Atlanta", "hub": "L|M|S|N|null",
                "enplanements": 51459786, "enplanements_prev": 52511402, "cargo_lbs": 2864017498 | null, "year": 2025,
                "x": …, "y": …, "cell": …, "county": …, "cbsa": …, "state": "GA"}]   // sorted by enplanements, desc
}
```

* **Links** join **neighbouring** cells, at least one end on US land (`owner >= 0`) and neither end foreign land
  (`owner == -2`). Each line is sampled every 4 km, gaps are filled by a hex line walk, and a cell the line only clips
  at a corner is dropped (so a road along a row boundary does not zigzag). A pair appears once, with its best class
  (an Interstate link is never also a major link). Rail samples inside Canada or Mexico are dropped.
* **Road classes**: 0 = every NE road with `level == "Interstate"`; 1 = other roads at NE scale rank ≤ 6 plus
  expressways typed "Major Highway"/"Beltway". Route names: `I-95`, `US 101`, or the NE name for state roads; where
  several routes share a link the lowest number wins. **Rail tiers**: 0 = NE scale rank ≤ 5, 1 = 6–7.
  Natural Earth road and rail work is map art, not statistics (older alignment, about half the real rail network).
* **Ports**: USACE principal ports in the lower 48 (port-area centroid; long river ports are approximate). **Airports**:
  every primary airport (`hub` L/M/S/N) plus every airport in FAA's all-cargo table (`hub` null if not primary),
  placed by FAA id with the NASR airport master. `enplanements` null when the airport is only in the cargo table;
  `cargo_lbs` (all-cargo landed weight) null when it is not in the cargo table (not zero cargo).
* A site's `cell` is the US land cell at its point, else the nearest within 2 hexes; `x`/`y` stay the true position (a
  port's may be on water). `county`/`cbsa` come from that cell's centre county (OMB delineation, cities.json ids only).
  Tons and pounds are as published (short tons, landed lbs).

### trade.json (eager)

Freight "trade routes" between FAF5 zones (`faf5`), domestic flows only (`trade_type` 1), newest FAF year. Built by
`pipeline/build/trade.py` (after infrastructure, whose road links the drawn paths follow). About 70 kB.

```jsonc
{
  "version": 1, "vintage": "FAF5.7.1, 2024", "year": 2024, "sources": ["faf5"],
  "rule": "The 40 largest domestic freight flows by value between FAF zones in different states …",   // quote in the UI
  "path_note": "FAF gives a shipment's start and end zones, not its route: …",                          // quote in the UI
  "units": {"value_musd": "million current US dollars", "tons_k": "thousand short tons", "tmiles_m": "million ton-miles"},
  "modes": [{"id": "truck", "name": "Truck"}, {"id": "rail", …}, {"id": "water"}, {"id": "air"}, {"id": "multiple"},
            {"id": "pipeline"}, {"id": "other"}],                  // FAF dms_mode 1..7, in this order
  "commodities": {"43": "Mixed freight"},                          // SCTG2 code → FAF's short name (codes used below)
  "national_musd": {"domestic": 19788731.6, "import": 3134841.1, "export": 2045950.5},   // all zones incl. AK and HI
  "zones": [{"id": "092", "faf": ["092", "341", "363", "423"], "name": "New York-Newark, NY-NJ-CT-PA", "short": "New York",
             "kind": "metro|rest_of_state", "states": ["CT", "NJ", "NY", "PA"], "cities": ["35620", "…"],   // population order
             "counties": 30,                                          // member counties on the map
             "anchor": {"cell": 3845, "x": …, "y": …, "city": "35620" | null} | null,
             "partners": [["251", 61923.5, "truck"]],                // top 5 partner zones, any state: [zone, value_musd, top mode]
             "totals_musd": {"within": …, "other_zones": …, "import": …, "export": …}}],   // sorted by id
  "routes": [{"a": "092", "b": "251", "rank": 1, "value_musd": 61923.5, "tons_k": 15089.1, "tmiles_m": 3471.2,
              "modes": {"truck": 0.7268, "rail": 0.01, "...": 0}, "top_mode": "truck", "top_commodity": "43",
              "dist_km": 306, "path": [3845, 3846, "…"]}]           // rank order (value, desc)
}
```

* **Zones**: Alaska and Hawaii are dropped (115 zones remain). The parts of one CFS area split by a state line
  (same CSA/CBSA code) are **merged** into one zone: `id` = its lowest FAF code, `faf` lists the parts. Member counties
  come from the 2023 OMB delineation (CSA or CBSA code within the part's state; Knoxville's 2017 CSA 314 is today's 315);
  a rest-of-state zone holds the state's other counties. Each cities.json city joins the zone holding most of its
  member counties. `anchor` = the biggest city's banner cell, or (no city) the land cell nearest the middle of the
  zone's cells; `null` only if neither exists.
* **Routes**: only flows between FAF parts in **different states** count, the two zones may share no state, and their
  anchors must be ≥ 250 km apart; both directions are summed; the 40 largest by value are kept. `modes` are value
  shares (sum to 1). `top_commodity` is the largest SCTG2 by value among each part pair's top 5. `path` is a chain of
  neighbouring cells from `a`'s anchor to `b`'s along the cheapest road links (Interstate < major < rail < cross-country
  < water steps): a drawing aid, not data (FAF assigns no route).
* Values are FAF model estimates in **million current dollars** (`value_musd`) and **thousand short tons** (`tons_k`), as
  FAF publishes them; say so in the UI. Pipeline-dominated routes (crude, gas) are real and should get their own style.

### military.json (eager)

Built by `pipeline/build/military.py` from `mirta` (`sources/mirta.py`), `dmdc_personnel` (`sources/dmdc.py`),
`oldcc_spending` (`sources/oldcc.py`) and `acs_5yr`. About 280 kB (mostly installations).

```jsonc
{
  "version": 1,
  "vintage": {"installations": "DoD MIRTA FY2025 (layer edited …)", "personnel": "DMDC, as of September 30, 2026",
              "spending": "OLDCC FY2024", "acs": "ACS 2024 5-year"},
  "sources": ["mirta", "dmdc_personnel", "oldcc_spending", "acs_5yr"],
  "rule": "A metro gets an Encampment when …",           // the Encampment rule, quotable as is
  "rules": {"tier": "…", "ranges": "…", "encampment": "…", "installations": "…",   // every selection rule as text
            "names": "…"},                       // the 2025 Army renames applied to MIRTA names, with the source URL
  "flagships": ["Naval Station Norfolk", …],             // the curated flagship list (names as in MIRTA)
  "caveats": "…",                                         // show where installation/personnel numbers appear
  "components": [{"id": "army", "name": "Army", "codes": ["usa"]}, {"id": "navy"}, {"id": "air_force"}, {"id": "marines"},
                 {"id": "army_reserve"}, {"id": "navy_reserve"}, {"id": "air_force_reserve"}, {"id": "marine_reserve"},
                 {"id": "army_guard"}, {"id": "air_guard"}, {"id": "other"}],   // Space Force sites are filed as air_force
  "installations": [{"id": "fort-bragg-usa", "name": "Fort Bragg", "component": "army", "joint": false,
                     "name_mirta": "Fort Cavazos",          // optional: only when `name` differs (see rules.names);
                                                           // ids keep the MIRTA spelling (fort-cavazos-usa = Fort Hood)
                     "status": "act|semi|care",           // closed (clsd) and excess (excs) sites are left out
                     "tier": "major|base|site",            // rules.tier: by boundary area / component, never headcount
                     "curated": false,                     // true: a flagship base made 'major' by the published list
                     "area_km2": 628.4 | null,             // null: MIRTA has no boundary for the site (incl. folded parts)
                     "parts": ["NNSY St Helena", …],       // optional: small parcels folded into this installation
                     "components": ["air_force", "marines"],   // optional: when the folded parts span components
                     "cells": [..] | null,                 // hexes whose centre the boundary covers (boundaries >= 200 km²)
                     "x": …, "y": …, "cell": …, "county": "37051" | null, "cbsa": "22180" | null,
                     "state": "NC",                        // where the point lies (county, else hex owner)
                     "state_filed": "NC"}],                // the state MIRTA files it under (UTTR: NV)
                                                           // sorted major → base → site, then by area
  "ranges": [{"id": "nevada-test-and-training-range-usaf", "name": "Nevada Test and Training Range",
              "component": "air_force", "area_km2": 11702.8, "cells": [..],   // never empty (see rules.ranges)
              "state": "NV",                  // its installation's point state when mapped (Fort Bliss: TX), else hex_state
              "hex_state": "NV",              // the state holding most of its hexes (Fort Bliss: NM)
              "installation": "…" | null, "name_mirta": "…",   // name_mirta optional, as for installations
              "components": ["air_force", "marines"]}],   // optional; the 30 largest boundaries: restricted ground
  "states": {"NC": {                                       // postal abbr; 50 states, DC and PR (no data → null)
    "personnel": {"active": {"army": …, "navy": …, "marines": …, "air_force": …, "space_force": …, "coast_guard": …, "total": …},
                  "guard_reserve": {"army_guard": …, "army_reserve": …, "navy_reserve": …, "marine_reserve": …,
                                    "air_guard": …, "air_force_reserve": …, "coast_guard_reserve": …, "total": …},
                  "civilian": {"army": …, "navy": …, "marines": …, "air_force": …, "defense_wide": …, "total": …},
                  "total": …} | null,                     // DMDC, by duty state
    "spending": {"total": 1.2e10, "contracts": …, "grants": …, "payroll": …,          // OLDCC, US dollars
                 "payroll_parts": {"civilian": …, "active_duty": …, "guard_reserve": …},
                 "pct_gdp": 0.021, "per_resident": 1150, "personnel": …,              // OLDCC's own personnel count
                 "top_counties": [{"name": "Onslow", "county": "37133" | null, "contracts": …}],   // top 10, OLDCC names
                 "top_vendors": [{"name": "Austal", "contracts": …}]} | null}},       // top 5 contractors
  "national": {"personnel": {…same shape…}, "personnel_scope": "50 states, DC and US territories …",
               "spending": {"total": …, "contracts": …, "grants": …, "payroll": …, "pct_gdp": …, "per_resident": …,
                            "scope": "50 states and DC"},
               "veterans": 16900000, "armed_forces_resident": 1100000, "acs_scope": "…"},   // ACS 5-year, 50 states + DC
  "cities": {"22180": {"tier": "garrison|fortress", "armed_forces": 36721, "share": 0.1212, "naval": false,
                       "installations": ["fort-bragg-usa"],   // up to 8 ids, largest first
                       "installation_count": 1}}             // only cities that pass the Encampment rule
}
```

* Tiers: `major` = active-duty (or other DoD) boundary ≥ 100 km², or one of the curated `flagships` (large bases on
  small land: Naval Station Norfolk, Naval Base San Diego, Wright-Patterson …; `curated: true`). Guard and Reserve
  sites are never `major` (`base` from 10 km², else `site`). Other active-duty sites are `base` from 1 km², else `site`.
  Parcels under 1 km² sharing a hex and component with a larger installation are folded into the nearest one
  (`parts`); the two Barry M. Goldwater Range halves (Air Force, Marine Corps) are one installation and one range.
* Encampment (cities): (a) an active non-Guard installation of tier `major` or `base` in one of the metro's member
  counties, or a range covering one of its hexes, **and** (b) ACS armed forces (`B23025_006`, by residence, summed over
  member counties) ≥ 1% of the 16+ population, or ≥ 2,000 **and** ≥ 0.3%: `fortress` at ≥ 3%, else `garrison`.
  `naval` when the qualifying Navy and Marine installations outweigh the Army and Air Force ones, a `major` counting 4
  and a `base` 1 (so a cluster of small Navy parcels does not make Washington naval). New York and Detroit do not
  qualify; the smallest qualifying shares are about 0.3% (Tampa, Kansas City, Providence).
* Installation-level headcounts are not published; never invent them. Veterans and armed forces by county live in
  counties.json (`veterans`, `armed_forces`), not here.
* `top_counties[].county` is null where OLDCC's county name does not match one on the map (Connecticut: OLDCC uses the
  old counties, the map the 2022 planning regions; Alaska and Hawaii are not on the map). Contract dollars are by place
  of performance, not where bases are.
* Not on the map: sites outside the lower 48 and a few island sites with no US land hex within two rings (Key West,
  San Clemente and San Nicolas Islands).

### wonders.json (eager)

Built by `pipeline/build/wonders.py` from `nps_boundaries` (`sources/nps.py`), `nps_visits`, `ipeds`, `herd`
(`sources/nsf_herd.py`) and `nhl_landmarks` (`sources/nrhp_nhl.py`). About 20 kB, 52 wonders.

```jsonc
{
  "version": 1,
  "vintage": {"parks": "NPS recreation visits 2025", "boundaries": "…", "universities": "NSF HERD FY2025; IPEDS …",
              "landmarks": "NPS National Register GIS (NHL subset)"},
  "sources": ["nps_boundaries", "nps_visits", "ipeds", "herd", "nhl_landmarks"],
  "rules": [{"id": "national_park", "kind": "natural", "kinds": ["natural", "recreation", "coastal", "monument"],
             "year": 2025, "text": "The 15 lower-48 National Parks …"},
            {"id": "park_unit", "kind": "natural", "kinds": […same…], "year": 2025, "text": "The 5 most-visited other …"},
            {"id": "research_university", "kind": "university", "year": 2025, "text": "The 20 universities …"},
            {"id": "landmark", "kind": "landmark", "curated": true, "text": "Hand-picked by this project …"}],
  "national": {"park_visits": 323014305, "park_visits_year": 2025, "r1_universities": 187},
  "wonders": [{"id": "nps-GRSM", "name": "Great Smoky Mountains National Park", "short": "Great Smoky Mountains",
               "kind": "natural|recreation|coastal|monument|university|landmark",   // must be in its rule's `kinds`
               "rule": "national_park", "rank": 1,   // rank within its rule
               "metrics": {…},                    // see below; unknown values are null
               "x": …, "y": …, "cell": …, "cells": [..] | null,   // cells: hexes a big park covers (protected land)
               "county": "37173" | null, "cbsa": "…" | null, "state": "NC", "curated": false,
               "listed_as": "…",                  // landmarks only: the name in the NPS layer
               "state_note": "…"}]                // optional: why state/county differ from the publisher's (Statue of Liberty → NY)
}
```

* `metrics` by rule. Parks: `{visits, year, area_km2, unit_type}`; the merged National Mall (`nps-MALL`) adds
  `visits_of` (the memorial its `visits` come from), `memorials` ({code: visits}) and a `note`: never add the memorial
  counts together. Universities: `{rd_usd, federal_usd, year, enrollment, enrollment_year, r1, med_school,
  reported_as?}` (dollars; `enrollment` is IPEDS 12-month unduplicated headcount, which includes online students;
  `reported_as` names a combined HERD report matched to its lead campus, e.g. Texas A&M with its Health Science Center).
  Landmarks: NPS sites `{visits, year, unit_type}`, NHLs `{designated, nhl_ref, note?}` (`note` when a value the
  NHL layer leaves blank was filled in by hand: Wrigley Field's 2020 designation).
* Park `kind` follows the NPS unit type: National Recreation Areas → `recreation` (Golden Gate, Gateway, Lake Mead),
  seashores and lakeshores → `coastal` (Gulf Islands), memorials, historic sites and battlefields → `monument`, plus
  overrides for the National Mall and the Gateway Arch (a National Park, but a monument); everything else `natural`.
  `rule.kind` stays "natural" for old readers; `rule.kinds` lists what the rule allows. Parks of any of these kinds
  have `metrics.visits` and may have `cells` (protected land): readers should key on `rule` (national_park,
  park_unit), not `kind`, for visits and protected land.
* `rank` is 1-based within the wonder's rule; curated landmarks are ranked alphabetically (not by importance).
  Recreation visits are counted differently by unit type, so parks are ranked only within their rule (the rule text
  says so). Wonders are in rule order: national_park, park_unit, research_university, landmark.
* `state`/`county`: the publisher's filed state wins when the point lands across a border river on the 1:20M county
  outlines (Gateway Arch → St. Louis city). The curated landmarks never repeat a site a park rule already holds
  (Hoover Dam was dropped for Golden Spike because Lake Mead NRA is a park-unit wonder). Statue of Liberty: NPS files it under NJ,
  but Liberty Island is part of New York County, so `state` "NY", `county` "36061" with a `state_note`.

### disasters.json (lazy)

Built by `pipeline/build/disasters.py` from the sources `fema_declarations` (`pipeline/sources/openfema.py`) and
`noaa_billions` (`pipeline/sources/noaa_billion.py`). About 160 kB.

```jsonc
{
  "version": 1, "sources": ["fema_declarations", "noaa_billions"],
  "vintage": {"fema": "OpenFEMA declarations as of 2026-11-25", "noaa": "NOAA NCEI billion-dollar disasters 1980–2024 (final release)"},
  "fema": {
    "window": ["2000-01-01", "2026-11-25"], "as_of": "2026-11-25",     // as_of = the day the declarations were fetched
    "rule": "Distinct major-disaster (DR) declarations naming the county …",   // full text, quote it in the UI
    "types": [{"id": "hurricane", "name": "Hurricanes & tropical storms", "incident_types": ["Hurricane", "Tropical Storm", "Tropical Depression", "Typhoon"]},
              {"id": "flood", …}, {"id": "fire", …}, {"id": "severe_storm", …}, {"id": "winter", …},
              {"id": "other", "incident_types": []}],          // other = every FEMA incidentType not listed above
    "counties": {"columns": ["geoid", "total", "hurricane", "flood", "fire", "severe_storm", "winter", "other", "last_date"],
                 "rows": [["01001", 14, 3, 2, 0, 8, 1, 0, "2025-04-02"]]},   // world.json counties order; 0 = none declared; last_date null if none
    "states": {"TX": {"total": 120, "statewide": 3, "by_type": {"hurricane": 30, "...": 0}}},   // every DR disaster in the state (incl. AK, HI, territories)
    "recent_days": 365,
    "recent": [{"disaster": 4870, "type": "hurricane", "incident_type": "Hurricane", "title": "Severe Storms And Flooding",
                "date": "2026-10-02", "state": "FL", "counties": ["12086"], "statewide": false, "areas": 1}]
                // declared within recent_days of as_of, newest first; counties = map GEOIDs only (CT mapped to regions),
                // areas = FEMA's designated-county count (also counts areas off the map, e.g. Alaska or Puerto Rico)
  },
  "noaa": {
    "years": [1980, 2024], "final": true, "unit": "USD, CPI-adjusted", "rule": "…",
    "types": [{"id": "drought", "name": "Drought"}, {"id": "flooding"}, {"id": "freeze"}, {"id": "severe_storm"},
              {"id": "tropical_cyclone"}, {"id": "wildfire"}, {"id": "winter_storm"}],
    "states": {"TX": {"count": {"drought": 20, "...": 0}, "cost_usd": {"drought": 4.4e10, "...": 0}}},   // incl. AK, HI, PR, VI, GU
    "national": {"events": 403, "cost_usd": 2.92e12, "deaths": 16000,
                 "by_year": [{"year": 1980, "events": 3, "cost_usd": …}],      // from the national event list
                 "costliest": [{"name": "Hurricane Katrina (August 2005)", "type": "Tropical Cyclone", "begin": "2005-08-25",
                                "cost_usd": 2.0e11, "deaths": 1833}]}          // top 10 by CPI-adjusted cost
  }
}
```

NOAA events span many states: never add state costs together into a national figure (use `national`). The shared
helper `disasters.county_declarations(fema_interim, geoids)` gives the per-county counts used by the `disasters` lens,
the counties.json column and this file, so the three always agree.

## sources.json

A list of `{id, title, publisher, homepage, license, description, used_for, vintage, files: [{file, url, retrieved, sha256, bytes}]}`.
`files` lists only files the latest `process()` used (`_files`), or every manifest entry if the source didn't say. A file
saved by `download_prefix()` has a `partial` note in the manifest, and its `sha256`/`bytes` describe the saved part.

## Browser module boundaries (web/js)

* `world.js`: `prepareWorld(world, cities, extras) → w` with `w.grid`, `w.raw`, `w.stateColor[]`, `w.cityByCell: Map<cell, city>`;
  `applyLens(w, lens, band = null)` sets `w.colors`/`w.rgb`; exports `WATER = -1`, `FOREIGN = -2`.
* `camera.js`: `Camera` with `fit()`, `toScreen()`, `toWorld()`, `zoomAt()`, `panBy()`, `centerOn()`, `flyTo(x, y, scale, ms)`,
  `step(dt) → bool stillMoving`, `view()`.
* `render/*`: map drawing and banners. `main.js` owns input, state and wiring. `ui/*` owns DOM panels.
* The `state` object (owned by `main.js`, read by `render/*`): `cities`, `lens` (a lenses.json lens or null = terrain),
  `band` (`[t0, t1]` in normalised lens units 0..1, or null: cells outside are dimmed, see `applyLens`), `hoverCell`,
  `selectedCity` (a city object or null), `selectedState` (a state index, abbr, fips or `{index|abbr|fips}`, or null;
  resolved with `world.js` `stateIndex(w, ref)`), `showResources`.
* `render/snapshot.js`: `renderToCanvas(target, cam, w, state, nation, opts) → {cam, hits}` draws a full frame off-screen
  (share images, OG cards) without touching the on-screen cache. `target` is a canvas, OffscreenCanvas or 2D context;
  `opts`: `banners = true`, `overlay = true`, `dpr = 1`, `fit = "contain"|"cover"|"same"`, or an explicit `scale`, `x`, `y`.

## Browser extension API (window.__app; main.js "extension API", app/api.js)

Extensions live in `web/js/ext/<name>/index.js` and export `install(app)`; `ext/index.js` loads `cityView`, `advisors` and
`layers` (roads, rail, forts, ports, airports, wonders and trade routes). The API:

**Data.**
* `app.data.<name>`: the core files (`world`, `cities`, `states`, `nation`, `lenses`, `resources`, `sources`) are loaded
  before anything runs. Optional files: `undefined` until loaded, `null` when missing (404) or invalid.
* `app.loadData(name) → Promise<data | null>`: loads `data/<name>.json` once (cached promise; later calls return the same
  promise) and sets `app.data[name]`. Emits `"data"` `{name, data}` when it arrives. `infrastructure`, `military`,
  `wonders`, `trade` are requested automatically right after the first frame; `citizens`, `districts`, `disasters` (and
  `counties`) only when something calls `loadData`. `app.loadCounties()` = `app.loadData("counties")`.

**Static map layers** (art that belongs in the cached map, drawn once per cache render):

```js
const off = app.registerStaticLayer({
  id: "roads",                 // unique; registering the same id again replaces the layer
  z: 55,                       // where it draws among the built-in steps (app.layerZ / render/map.js Z)
  draw(ctx, vp, w, o) {},      // required. ctx starts in world km (saved/restored around the call)
  visible() { return on; },    // optional; false = not drawn, not hit-tested (part of the cache key)
  sig() { return "v1"; },      // optional; any string that changes when the art must re-render (cache key)
  minRpx: 6, maxRpx: Infinity, // optional zoom range in hex radius css px (drawn when minRpx <= Rpx < maxRpx)
  hit(xKm, yKm, Rpx) { return item | null; },   // optional hover / click test, pointer in world km
  tooltip(item) { return "<b>html</b>" | {text: "plain"} | null; },  // optional; a string is HTML: escape data yourself
  click(item, ev) { return true; },             // optional; true consumes the click (see below)
  warm(ctx, vp, w, o) {},      // optional; paint sprites for vp's zoom in idle time (stamps may land anywhere)
  snapshot: true,              // default true: drawn into share images too
});
off();   // or app.unregisterStaticLayer("roads" | layer)
```

* `o` = `{Rpx, s, dpr, lod, lens, selectedCity, showResources, snapshot, app, cells, range: {r0, r1, c0, c1},
  world(), screen(), toScreen(x, y) → [css px]}`. `cells` are the visible cell indices; `o.screen()` switches ctx to
  screen css px of the cache canvas (use `o.toScreen`), `o.world()` back. Use sprites (`render/art/sprites.js`
  getSprite/drawSprite) for anything richer than a few paths.
* Built-in z steps: `WATER 10`, `LAND 20` (land tiles), `GRID 30`, `GLYPHS 40` (terrain), `RIVERS_BORDERS 50`, `CITIES 60`
  (city tiles), `FOG 70` (edge mist), `RESOURCES 80` (screen-space icons), `LABELS 90` (state names). A layer with z
  between two steps draws after the lower one; equal to a step = right after it. Suggested slots: 45 terrain
  improvements, **55 roads and rail**, 58 restricted ground / protected land hatching, **65 sites** (ports, airports,
  forts, wonders, plaques), **85 trade routes** (above resources, under state names).
* The cache key includes every layer's id, `visible()` and `sig()`, so toggling or restyling re-renders the cache and
  nothing else does. Errors in `draw`/`hit`/`sig`/... are logged once per layer and the layer is skipped.
* **Performance**: nothing may animate continuously (an idle map draws no frames); keep each layer under ~3 ms per cache
  render at typical zooms (time it with `drawStatic(..., {layers: app.staticLayers(), timings: T})`: it reports
  `layer:<id>`); precompute geometry once (not per draw); cull to `vp`.
* `app.staticLayers()` lists the registered layers; `app.hitLayer(mx, my)` (screen css px) → `{layer: id, item} | null`.

**Hover and click.** The hover tooltip asks the layers (highest z first, only those drawn at the current zoom) after the
city banners: the first non-null `hit()` wins and its `tooltip(item)` is shown (the cell tooltip otherwise). The
`"hover"` event payload is `{cell, city, resource, x, y, layer, item}` (`layer` = id or null). A click builds
`ev = {cell, city, resource, state, x, y, pointerType, layer, item}`; outside a mode the layer's `click(item, ev)` goes
first (true consumes it), then the `"mapclick"` handlers, then the default (select city/state). While a mode is active
(City View, advisors) the `"mapclick"` handlers go first and the layer's `click` only after them.

**Map toggles.** `app.ui.addMapToggle({id, label, icon, get() → bool, set(on), title?, default?}) → remove()`: a switch
in the "Map" menu next to the Resources toggle in the lens dock (one button + a small menu, so it fits phones). `set` is
yours (flip the state your layer's `visible()` reads); main redraws. The hash key `layers` lists the switches that are on
(`#layers=roads,rail,military`, `layers=none`) and is written only while some switch differs from its default; switches
added after load are set from it, and ids whose extension has not loaded yet stay in the URL. `app.ui.mapToggles()` →
`[{id, label, on}]`. `app.ui.setMapToggle(id, on) → bool` switches one from code exactly as the menu would (redraw,
hash), e.g. an advisor's "show roads, rail and forts" button; false if no toggle has that id (yet).

**URL.** Core keys: `lens`, `city` (CBSA id), `state`, `at`, plus extension keys (`advisor`, `layers`, ...).
* `#state=` accepts a FIPS code (`48`, `6`), a postal code (`TX`, `tx`) or a state name; a link keeps the form it
  was opened with.
* `at=x,y,z`: `x`, `y` = the map-km point at the centre of the screen (rounded), and `z` = **log2(camera scale ÷
  home-fit scale)**, the zoom relative to the "whole country fits" view: `0` = home framing, `1` = twice as close,
  negative = zoomed out past it. It is relative so a link frames the same area on any screen size; it is *not* the
  absolute scale (css px per km) that `app.flyTo(x, y, scale)` and `camera.scale` use. Convert with
  `scale = fitScale × 2^z`. `at` is written only once the user (or an extension) has moved the camera.
* When the hash is written: during a fly-to the link names the **destination** right away (within one 350 ms debounce
  of the flight starting); after a pan or wheel zoom it catches up 350 ms after the camera settles; `app.setMode`
  writes it on the next task. Lens, selection and mode changes push a history entry (Back undoes them); camera moves
  replace the current one. `app.hash.flush()` writes immediately (Share calls it before copying).

**Optional state and debug handles** (not data contracts; don't rely on them from other extensions without asking):
* `state.cityBadges`: an optional `Map<city id, {label, color: "#rrggbb"}>` that `render/banners.js` reads to draw a
  city-type tab on banners that show their yield row. Filled by `ext/cityView` from districts.json; absent = no tabs.
* `app.cityView.model`: read-only getter on the City View's current model (debugging).
* `app.mapArt = {model, on, layers}`: added by `ext/layers` for debugging. `model` holds `installations`, `ports`,
  `airports`, `wonders`, each item `{data (the json row), cell, x, y}`. The layers' hit items have the shape
  `{kind: "fort"|"range"|"port"|"airport"|"wonder"|"route", data}` (route items: `data.route` with `a`/`b`); the
  advisors rely on that shape for map-to-dashboard links, so keep it.

**Who reads which fields.** (AU: see "AU M4" › Advisors.) The advisors read every counties.json column after `cell`, military.json `states`, districts.json
`cities` and `counties`, and citizens.json `cities`; the City View reads citizens.json, districts.json, military.json
`cities`, trade.json zones and infrastructure.json `cbsa`. Update `web/js/ext/advisors` and `web/js/ext/cityView`
when renaming a field in those files.

**Lenses.** Legend ticks print numbers only (plus short units: %, $, min, /km²); a longer `unit` is printed once under
the ticks, so keep `unit` a plain phrase ("adherents per 100 residents"), not part of the number. `lens.note` is shown in the legend; `format: "category"` lenses get a swatch legend (see lenses.json).
