# Credits and data attribution

auciv is a fork of **usaciv** by **Andrej Karpathy** ([karpathy.ai/usaciv](https://karpathy.ai/usaciv)). The code is
used under the MIT licence; see [LICENSE](LICENSE). That licence covers the **code only**. Every dataset
below keeps its own licence, and the files in `web/data/` are derived from them.

<!-- The blocks between credits:begin/end markers are generated from web/data/sources.json by
     `uv run python -m pipeline credits` (pipeline/credits.py); edit the prose outside them only.
     tests/test_credits.py fails when they are out of date. -->

Every dataset in `web/data/sources.json` is listed below.
<!-- credits:begin count -->
That makes **35 datasets**: 34 from 11 publishers, plus 1 curated by auciv with no third-party data.
<!-- credits:end count -->
In the app, the **Almanac → Sources** lists the same datasets with every downloaded file, its URL, retrieval date,
size and sha256. If you reuse the data, keep these attributions.

## Licences at a glance

<!-- credits:begin licences -->
| Licence | Datasets | What it requires |
|---|---|---|
| CC BY 4.0 | ABS (14), Geoscience Australia (6), DCCEEW (1), Dept of Infrastructure (2), Queensland Government (1) | Credit the publisher, name and link the licence, and say what was changed. ABS: "Source: Australian Bureau of Statistics" / "Based on ABS data". Commonwealth agencies: "© Commonwealth of Australia (…)"; DCCEEW also asks that the Australian Government be acknowledged as the source. Queensland: "© State of Queensland (…)". |
| CC BY (version not stated) | Dept of Infrastructure (1) | Credit the publisher and the underlying source. |
| CC BY 3.0 AU | BITRE (3) | Credit the publisher and name the licence. |
| CC BY 2.5 AU | NEMA (1) | Credit the publisher and name the licence. |
| AEMO copyright permission | AEMO (2) | AEMO permits use for any purpose "only with accurate and appropriate attribution of the relevant AEMO Material and AEMO as its author". |
| All rights reserved (facts only used) | Defence (1) | Nothing but facts is copied; see the note below. |
| Public domain | NOAA (1), Natural Earth (1) | No conditions; credited as a courtesy. |
| None (own work) | auciv (1) | Hand-made, with no third-party data. |
<!-- credits:end licences -->

## Datasets

<!-- credits:begin datasets -->
| # | Dataset (`id`) | Publisher | Vintage | Licence | URL |
|---|---|---|---|---|---|
| 1 | Census of Population and Housing 2021, General Community Profile DataPacks (`abs_census_gcp_2021`) | Australian Bureau of Statistics | Census 2021 (GCP DataPacks, short header) | CC BY 4.0 | <https://www.abs.gov.au/census/find-census-data/datapacks> |
| 2 | Census of Population and Housing 2021, Working Population Profile DataPack (SA2) (`abs_census_wpp_2021`) | Australian Bureau of Statistics | Census 2021 (WPP DataPack, SA2, table W09) | CC BY 4.0 | <https://www.abs.gov.au/census/find-census-data/datapacks> |
| 3 | Total Value of Dwellings, September Quarter 2026 (`abs_dwelling_prices`) | Australian Bureau of Statistics | Total Value of Dwellings, September Quarter 2026 | CC BY 4.0 | <https://www.abs.gov.au/statistics/economy/price-indexes-and-inflation/total-value-dwellings/sep-quarter-2026> |
| 4 | Regional population, 2024–25 (Estimated Resident Population) (`abs_erp_regional`) | Australian Bureau of Statistics | Regional population 2024–25 (ERP 30 June 2021–2025; 2025 preliminary) | CC BY 4.0 | <https://www.abs.gov.au/statistics/people/population/regional-population/2024-25> |
| 5 | Jobs in Australia, 2023–24 and 2022–23 (Table 3: employee jobs and income by industry and geography) (`abs_jobs_in_australia`) | Australian Bureau of Statistics | Jobs in Australia 2023–24 (and 2022–23) | CC BY 4.0 | <https://www.abs.gov.au/statistics/labour/jobs/jobs-australia/latest-release> |
| 6 | Labour Force, Australia (monthly) (`abs_labour_force`) | Australian Bureau of Statistics | Labour Force, Australia, October 2026 | CC BY 4.0 | <https://www.abs.gov.au/statistics/labour/employment-and-unemployment/labour-force-australia/oct-2026> |
| 7 | ASGS 2021 Local Government Areas (outlines) (`abs_lga_2021`) | Australian Bureau of Statistics | ASGS Edition 3 (2021): LGA_GEN (simplified to 0.01°) | CC BY 4.0 | <https://www.abs.gov.au/statistics/standards/australian-statistical-geography-standard-asgs-edition-3> |
| 8 | ASGS 2021 allocation files: SA2 to GCCSA, SUA and state (`abs_m1_city_set`) | Australian Bureau of Statistics | ASGS Edition 3 (2021) allocation files | CC BY 4.0 | <https://www.abs.gov.au/statistics/standards/australian-statistical-geography-standard-asgs-edition-3> |
| 9 | ASGS 2021 Urban Centres and Localities (points) and city outlines (`abs_place_points`) | Australian Bureau of Statistics | ASGS Edition 3 (2021): UCL_PT, GCCSA_GEN and SUA_GEN (simplified to 0.005°) | CC BY 4.0 | <https://www.abs.gov.au/statistics/standards/australian-statistical-geography-standard-asgs-edition-3> |
| 10 | ASGS 2021 Statistical Areas Level 2 (outlines and points) (`abs_sa2_2021`) | Australian Bureau of Statistics | ASGS Edition 3 (2021): SA2_GEN (simplified to 0.005°) and SA2_PT | CC BY 4.0 | <https://www.abs.gov.au/statistics/standards/australian-statistical-geography-standard-asgs-edition-3> |
| 11 | ASGS 2021 Suburbs and Localities (SAL) points (`abs_sal_points`) | Australian Bureau of Statistics | ASGS Edition 3 (2021): SAL_PT (the localities named in the M4 tables) | CC BY 4.0 | <https://www.abs.gov.au/statistics/standards/australian-statistical-geography-standard-asgs-edition-3> |
| 12 | Socio-Economic Indexes for Areas (SEIFA) 2021, SA2: Index of Relative Socio-economic Disadvantage (`abs_seifa_2021_sa2`) | Australian Bureau of Statistics | SEIFA 2021 (IRSD, SA2) | CC BY 4.0 | <https://www.abs.gov.au/statistics/people/people-and-communities/socio-economic-indexes-areas-seifa-australia/2021> |
| 13 | Australian National Accounts: State Accounts, 2025–26 (`abs_state_accounts`) | Australian Bureau of Statistics | State Accounts 2025–26 (current prices; chain volume measures) | CC BY 4.0 | <https://www.abs.gov.au/statistics/economy/national-accounts/australian-national-accounts-state-accounts/2025-26-financial-year> |
| 14 | ASGS 2021 States and Territories (generalised) (`abs_ste_2021`) | Australian Bureau of Statistics | ASGS Edition 3 (2021), STE_GEN simplified to 0.02° | CC BY 4.0 | <https://www.abs.gov.au/statistics/standards/australian-statistical-geography-standard-asgs-edition-3> |
| 15 | DEA Land Cover (Landsat Collection 3), calendar year 2025, cultivation by the 2021–2025 majority (`dea_land_cover`) | Geoscience Australia (Digital Earth Australia) | DEA Land Cover C3, calendar year 2025, level 4, cultivated vs natural by the 2021–2025 majority, resampled to 0.02° | CC BY 4.0 | <https://knowledge.dea.ga.gov.au/data/product/dea-land-cover-landsat/> |
| 16 | Australia's Identified Mineral Resources 2025 (dataset) (`ga_aimr_2025`) | Geoscience Australia | GA AIMR 2025 (status 2024) | CC BY 4.0 | <https://ecat.ga.gov.au/geonetwork/srv/eng/catalog.search#/metadata/150676> |
| 17 | Battery Storage Facilities (`ga_battery_storage`) | Geoscience Australia | GA Battery Storage Facilities (AEMO inventory, July 2024) | CC BY 4.0 | <https://services.ga.gov.au/gis/rest/services/BatteryStorageFacilities/MapServer/0> |
| 18 | Major Aviation Terminals (`ga_major_aviation_terminals`) | Geoscience Australia | GA Major Aviation Terminals (2012) | CC BY 4.0 | <https://ecat.ga.gov.au/geonetwork/srv/eng/catalog.search#/metadata/74775> |
| 19 | Electricity Infrastructure: Major Power Stations (`ga_major_power_stations`) | Geoscience Australia | GA Major Power Stations (2026) | CC BY 4.0 | <https://services.ga.gov.au/gis/rest/services/Electricity_Infrastructure/MapServer/1> |
| 20 | Australian Operating Mines Map 2025 (dataset) (`ga_operating_mines_2025`) | Geoscience Australia | GA Australian Operating Mines 2025 | CC BY 4.0 | <https://ecat.ga.gov.au/geonetwork/srv/eng/catalog.search#/metadata/150821> |
| 21 | Australia, World Heritage Areas (`dcceew_world_heritage`) | Department of Climate Change, Energy, the Environment and Water (DCCEEW) | DCCEEW Australia, World Heritage Areas (2026) | CC BY 4.0 | <https://gis.environment.gov.au/gispubmap/rest/services/ogc_services/World_Heritage_Areas/MapServer/0> |
| 22 | National Key Freight Routes Map: major seaports and airports (`kfr_points`) | Department of Infrastructure, Transport, Regional Development, Communications, Sport and the Arts | National Key Freight Routes Map (2022) | CC BY 4.0 | <https://data.gov.au/data/dataset/key-freight-route-seaports> |
| 23 | National Key Freight Routes Map: key freight routes (road and rail) (`kfr_routes`) | Department of Infrastructure, Transport, Regional Development, Communications, Sport and the Arts | National Key Freight Routes Map (2022) | CC BY 4.0 | <https://data.gov.au/data/dataset/key-freight-route-road> |
| 24 | Census 2021 Mortgage and Rent Affordability Indicators for LGAs and SA2s (`rdh_rent_affordability`) | Regional Data Hub, Department of Infrastructure, Transport, Regional Development, Communications, Sport and the Arts (ABS Census 2021 data) | Census 2021 (RAID, Regional Data Hub extract updated 13 Oct 2023) | CC BY (version not stated) | <https://catalogue.data.infrastructure.gov.au/dataset/rdh-census-housing-affordability-data-for-lgas-and-sa2s-mortgage-and-rent-affordability-indicators> |
| 25 | Airport traffic data (years ended June) (`bitre_airport_traffic`) | Bureau of Infrastructure and Transport Research Economics (BITRE) | BITRE Airport traffic data 2023–24 | CC BY 3.0 AU | <https://data.gov.au/data/dataset/airport-traffic-data> |
| 26 | Domestic airlines: top routes and totals (city pairs) (`bitre_domestic_city_pairs`) | Bureau of Infrastructure and Transport Research Economics (BITRE) | BITRE Domestic airlines: top routes and totals (monthly) | CC BY 3.0 AU | <https://data.gov.au/data/dataset/domestic-airlines-top-routes-and-totals> |
| 27 | International airlines: traffic by city pairs (`bitre_intl_city_pairs`) | Bureau of Infrastructure and Transport Research Economics (BITRE) | BITRE International airlines: traffic by city pairs (monthly) | CC BY 3.0 AU | <https://data.gov.au/data/dataset/international-airlines-traffic-by-city-pairs> |
| 28 | DRFA Activation History by LGA (`nema_drfa_activations`) | National Emergency Management Agency | DRFA activations 8 Sep 2017 to 29 Jun 2026 | CC BY 2.5 AU | <https://www.data.gov.au/data/dataset/drfa-activation-history-by-lga> |
| 29 | MMSDM monthly archive: participant registration tables (NEM) (`nemweb_registration`) | Australian Energy Market Operator (AEMO) | AEMO MMSDM Oct 2026 | AEMO copyright permission | <https://nemweb.com.au/Data_Archive/Wholesale_Electricity/MMSDM/> |
| 30 | Wholesale Electricity Market (WA): registered facilities (`wem_facilities`) | Australian Energy Market Operator (AEMO), WA | AEMO WEM facilities (extracted 1 Dec 2026) | AEMO copyright permission | <https://data.wa.aemo.com.au/#facilities> |
| 31 | Airport point overrides (documented) (`airport_point_overrides`) | auciv (curated) | Curated table (Dec 2026; no file) | CC BY 4.0 | <https://spatial-gis.information.qld.gov.au/arcgis/rest/services/Transportation/OtherTransport/MapServer/175> |
| 32 | Base induction directory (Defence bases), transcribed 1 Dec 2026 (`defence_bases`) | Department of Defence | Department of Defence, Base induction directory (read 1 Dec 2026) | All rights reserved (facts only used) | <https://www.defence.gov.au/about/locations-property/base-induction> |
| 33 | ETOPO1 global relief model (Australian window) (`etopo_au`) | NOAA National Centers for Environmental Information (via ERDDAP) | ETOPO1, 1 arc-minute, sampled every ~9 km (Australian window) | Public domain | <https://www.ncei.noaa.gov/products/etopo-global-relief-model> |
| 34 | Natural Earth 1:50m (countries, lakes, rivers) and 1:10m salt lakes: Australian window (`natural_earth_au`) | Natural Earth | Natural Earth v5.1.2 (1:50m; salt lakes 1:10m), Australian window | Public domain | <https://www.naturalearthdata.com/> |
| 35 | LNG export plants (curated list) (`lng_plants`) | auciv (curated) | Curated list, Dec 2026 (no file; positions ≈) | None (own work) | <https://www.ga.gov.au/digital-publication/aecr2026> |
<!-- credits:end datasets -->

## Attribution wording, dataset by dataset

Verbatim from the `license` field of `sources.json` (the Almanac shows the same text).

<!-- credits:begin attribution -->
**Australian Bureau of Statistics**

- `abs_census_gcp_2021`: CC BY 4.0. © Commonwealth of Australia. Based on ABS data: Census of Population and Housing 2021. ABS data used with permission from the Australian Bureau of Statistics.
- `abs_census_wpp_2021`: CC BY 4.0. © Commonwealth of Australia. Based on ABS data: Census of Population and Housing 2021. ABS data used with permission from the Australian Bureau of Statistics.
- `abs_dwelling_prices`: CC BY 4.0. © Commonwealth of Australia. Source: Australian Bureau of Statistics. Based on ABS data.
- `abs_erp_regional`: CC BY 4.0. © Commonwealth of Australia. Source: Australian Bureau of Statistics. Based on ABS data.
- `abs_jobs_in_australia`: CC BY 4.0. © Commonwealth of Australia. Source: Australian Bureau of Statistics. Based on ABS data.
- `abs_labour_force`: CC BY 4.0. © Commonwealth of Australia. Source: Australian Bureau of Statistics. Based on ABS data.
- `abs_lga_2021`: CC BY 4.0. © Commonwealth of Australia. Source: Australian Bureau of Statistics, Australian Statistical Geography Standard (ASGS) Edition 3, July 2021 – June 2026. Boundaries simplified and reprojected by auciv.
- `abs_m1_city_set`: CC BY 4.0. © Commonwealth of Australia. Source: Australian Bureau of Statistics. Based on ABS data.
- `abs_place_points`: CC BY 4.0. © Commonwealth of Australia. Source: Australian Bureau of Statistics, Australian Statistical Geography Standard (ASGS) Edition 3, July 2021 – June 2026. Boundaries simplified and reprojected by auciv.
- `abs_sa2_2021`: CC BY 4.0. © Commonwealth of Australia. Source: Australian Bureau of Statistics, Australian Statistical Geography Standard (ASGS) Edition 3, July 2021 – June 2026. Boundaries simplified and reprojected by auciv.
- `abs_sal_points`: CC BY 4.0. © Commonwealth of Australia. Source: Australian Bureau of Statistics, Australian Statistical Geography Standard (ASGS) Edition 3, July 2021 – June 2026.
- `abs_seifa_2021_sa2`: CC BY 4.0. © Commonwealth of Australia. Source: Australian Bureau of Statistics. Based on ABS data.
- `abs_state_accounts`: CC BY 4.0. © Commonwealth of Australia. Source: Australian Bureau of Statistics. Based on ABS data.
- `abs_ste_2021`: CC BY 4.0. © Commonwealth of Australia. Source: Australian Bureau of Statistics, Australian Statistical Geography Standard (ASGS) Edition 3, July 2021 – June 2026. Boundaries simplified and reprojected by auciv.

**Geoscience Australia**

- `dea_land_cover`: CC BY 4.0. © Commonwealth of Australia (Geoscience Australia) 2026. Tissott, B. et al., 2025, DEA Land Cover 30m, Geoscience Australia, Canberra, https://doi.org/10.26186/149976
- `ga_aimr_2025`: CC BY 4.0 (© Commonwealth of Australia (Geoscience Australia) 2026)
- `ga_battery_storage`: CC BY 4.0 (© Commonwealth of Australia (Geoscience Australia) 2026)
- `ga_major_aviation_terminals`: Creative Commons Attribution 4.0 (CC BY 4.0). © Commonwealth of Australia (Geoscience Australia) 2026.
- `ga_major_power_stations`: CC BY 4.0 (© Commonwealth of Australia (Geoscience Australia) 2026)
- `ga_operating_mines_2025`: CC BY 4.0 (© Commonwealth of Australia (Geoscience Australia) 2026)

**Department of Climate Change, Energy, the Environment and Water**

- `dcceew_world_heritage`: CC BY 4.0 (© Commonwealth of Australia (DCCEEW) 2026; users must acknowledge the Australian Government as the source). Simplified by auciv.

**Department of Infrastructure, Transport, Regional Development, Communications, Sport and the Arts**

- `kfr_points`: Creative Commons Attribution 4.0 (CC BY 4.0). © Commonwealth of Australia. Department of Infrastructure, Transport, Regional Development, Communications, Sport and the Arts, National Key Freight Routes Map (2022).
- `kfr_routes`: Creative Commons Attribution 4.0 (CC BY 4.0). © Commonwealth of Australia. Department of Infrastructure, Transport, Regional Development, Communications, Sport and the Arts, National Key Freight Routes Map (2022).
- `rdh_rent_affordability`: Creative Commons Attribution. © Commonwealth of Australia. Based on ABS Census 2021 data, via the Regional Data Hub. The catalogue gives no licence version (licence id cc-by); the department's own website licence is Creative Commons Attribution 4.0 International.

**Bureau of Infrastructure and Transport Research Economics**

- `bitre_airport_traffic`: Creative Commons Attribution 3.0 Australia (CC BY 3.0 AU). © Commonwealth of Australia. Source: Bureau of Infrastructure and Transport Research Economics (BITRE), Airport traffic data (data.gov.au).
- `bitre_domestic_city_pairs`: Creative Commons Attribution 3.0 Australia (CC BY 3.0 AU). © Commonwealth of Australia. Source: Bureau of Infrastructure and Transport Research Economics (BITRE), Domestic Airlines – Top Routes and Totals (data.gov.au).
- `bitre_intl_city_pairs`: Creative Commons Attribution 3.0 Australia (CC BY 3.0 AU). © Commonwealth of Australia. Source: Bureau of Infrastructure and Transport Research Economics (BITRE), International Airlines – Traffic by city pairs (data.gov.au).

**National Emergency Management Agency**

- `nema_drfa_activations`: Creative Commons Attribution 2.5 Australia (CC BY 2.5 AU). © Commonwealth of Australia. Source: National Emergency Management Agency, DRFA Activation History by LGA (data.gov.au).

**Australian Energy Market Operator**

- `nemweb_registration`: AEMO copyright. "AEMO confirms its general permission for anyone to use AEMO Material for any purpose, but only with accurate and appropriate attribution of the relevant AEMO Material and AEMO as its author." (https://aemo.com.au/privacy-and-legal-notices/copyright-permissions, read 1 Dec 2026). Source: Australian Energy Market Operator (AEMO), MMSDM monthly archive, participant registration tables (NEM), accessed 2026-12-01.
- `wem_facilities`: AEMO copyright. "AEMO confirms its general permission for anyone to use AEMO Material for any purpose, but only with accurate and appropriate attribution of the relevant AEMO Material and AEMO as its author." (https://aemo.com.au/privacy-and-legal-notices/copyright-permissions, read 1 Dec 2026). Source: Australian Energy Market Operator (AEMO), Wholesale Electricity Market (WA) registered facilities, accessed 2026-12-01.

**State of Queensland**

- `airport_point_overrides`: Curated by auciv: one point (Moranbah Aerodrome), the centroid of its polygon in the Queensland Government's Airport areas layer, © State of Queensland (Department of Natural Resources and Mines, Manufacturing and Regional and Rural Development) 2026, CC BY 4.0. No file is cited: the table is pipeline/config/airport_point_overrides.csv.

**Department of Defence**

- `defence_bases`: © Commonwealth of Australia (Department of Defence), all rights reserved. Only facts are used (base names, the services and state each is listed under), transcribed by hand from the public page on 1 Dec 2026; no page text, crests or images.

**NOAA National Centers for Environmental Information**

- `etopo_au`: Public domain (US Government work)

**Natural Earth**

- `natural_earth_au`: Public domain

**auciv (curated)**

- `lng_plants`: Curated by auciv from public knowledge of the plants' locations; no third-party data is reproduced
<!-- credits:end attribution -->

## Special notes

- **Defence bases were transcribed by hand, facts only.** defence.gov.au is © Commonwealth of Australia, all rights
  reserved, with no Creative Commons licence. The Base induction directory refuses scripted clients, so it was read in
  a browser on 1 Dec 2026 and only facts were copied: base names, the service each is listed under, and its state
  (`pipeline/config/defence_bases_2026-12-01.csv`). No page text, crests, badges or images are used. 57 of the
  64 entries are kept (offices and regional groupings left out). Positions are ABS locality centroids (≈), not base
  boundaries, and nothing about units, capabilities or personnel is shown.
- **WA LNG capacities were deliberately not used.** The WA Government's *Western Australia LNG profile* (July 2026)
  lists capacity per project, but wa.gov.au's terms allow only non-commercial use (with attribution), and no openly
  licensed capacity figures exist. The `lng_plants` list therefore has hand-placed positions (≈) and a null capacity
  for every plant.
- **Share-alike and non-commercial sources were avoided**, so that the derived data carries no extra obligations:
  - UNESCO's World Heritage dataset (CC BY-SA 4.0): DCCEEW is used instead; UNESCO is only a cross-check.
  - PHIDU Social Health Atlas (CC BY-NC-SA 3.0 AU): not used for wellbeing measures.
  - Open Electricity (CC BY-NC 4.0, and needs an API key): not used for power stations.
  - OpenStreetMap (ODbL): not used, because the derived database would have to be share-alike.
  - The WA LNG profile (non-commercial terms): see above.
- **Changes made by auciv.** Boundaries are simplified and reprojected to Australian Albers; figures are summed or
  shared onto the 50 km hex grid and onto cities. Estimates are marked ≈ in the app and explained in the Almanac.
- **First Nations places.** The six World Heritage properties inscribed for First Nations cultural values are shown
  only as a plain emblem, with nothing of the place depicted. The Traditional Owners are named where the property's
  management names them, following Parks Australia's guidance and the ICIP principles (`docs/STYLE_AU.md` §5.3 in
  the repository).

## Verification status

<!-- credits:begin unverified -->
Nothing in `sources.json` is flagged UNVERIFIED.
<!-- credits:end unverified -->

Checked by hand on 2 Dec 2026 (read in a browser, as the pages refuse scripted clients):
- **BITRE attribution wording.** BITRE's copyright link goes to its department's page
  (infrastructure.gov.au/copyright), which asks that material be attributed as "© Commonwealth of Australia". The
  BITRE entries now carry that line with the CC BY 3.0 AU licence shown on data.gov.au.
- **ABS wording.** The ABS copyright page gives "© Commonwealth of Australia" and CC BY 4.0, and asks that material
  be attributed to the ABS; its old "Attributing ABS material" page now redirects to a citation guide with no
  attribution template. Every ABS entry carries the copyright line, "Source: Australian Bureau of Statistics" and
  "Based on ABS data".
- **Regional Data Hub licence version.** The catalogue's licence field is the generic `cc-by` with no version. The
  entry says so and notes that the department's own website licence is CC BY 4.0.
- **Defence copyright terms** were read from search results, not from the copyright page itself. Only facts are
  used, so this doesn't change what we may publish.

The AEMO permission was confirmed by hand on 1 Dec 2026, and its wording is quoted above.

## Art and names

All glyphs, icons and textures are original and drawn in code. auciv is not affiliated with or endorsed by Andrej
Karpathy, any game publisher, or any government agency or data publisher named here. Every dataset above has been
adapted (aggregated to hexes, simplified, partly estimated and marked ≈). It is provided as is, may contain errors, and
is not advice.
