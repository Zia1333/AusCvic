# auciv: vetted Australian data sources

Owned by au-data-researcher. One entry per source; each lists the usaciv source id(s) in
`auciv/pipeline/sources/` that it replaces. Anything not opened and checked is marked **UNVERIFIED**.

Milestone coverage so far: **M0 base map** (boundaries, elevation, land cover, Natural Earth, place points);
**M1 cities** (city set, ERP, Census GCP/WPP, State Accounts and the ≈ city GDP method, rent affordability, Labour
Force, dwelling prices); **M2 lenses** (SA2 lens set, SEIFA 2021, DRFA disaster activations, SA2 → hex method);
**M3** (World Heritage wonders, power stations, batteries, NEM registration, LNG, mines and mineral resources, Jobs in
Australia pay, WPP districts); **M4** (airport traffic and positions, key freight ports and routes, Defence base
list rule and coordinates, advisor data check).

## Common notes

### ABS licence and attribution (applies to every `abs_*` entry)
- Licence: **Creative Commons Attribution 4.0 International (CC BY 4.0)**. The ABS copyright page says: "The
  Commonwealth owns the copyright in all material produced by the Australian Bureau of Statistics (ABS)" and "All
  material presented on this website is provided under a Creative Commons Attribution 4.0 International licence"
  (exceptions: Coat of Arms, ABS logo, trade marks, microdata). The ArcGIS services' `copyrightText` says: "Unless
  otherwise noted, content is licensed under a Creative Commons Attribution4.0 International (CC BY 4.0)".
- Proposed attribution for the Almanac (meets CC BY 4.0: creator, title, licence, and notice of changes):
  `Source: Australian Bureau of Statistics, Australian Statistical Geography Standard (ASGS) Edition 3, July 2021 – June 2026, CC BY 4.0. Boundaries simplified and reprojected by auciv.`
  The ABS's "Attributing ABS material" page gives no example wording (checked 2026-11-30), so this exact phrasing is
  our own proposal and **UNVERIFIED** against an ABS template.

### Why the ArcGIS REST endpoint and not the ABS download files
The ABS digital boundary files page offers 2021 boundaries **only as ESRI Shapefile or GeoPackage** (no KML/GeoJSON).
Sizes: STE shapefile 20.56 MB, SA2 48.33 MB, LGA 38.01 MB, GCCSA 21.5 MB, SUA 24.33 MB (GDA2020); GeoPackage only inside
the 504.8 MB main-structure zip. GeoPackage needs SQLite (stdlib `sqlite3` can open it, but geometries are GPKG binary
blobs), and the shapefiles are full resolution (5 cm generalisation). The ABS ArcGIS server
`https://geo.abs.gov.au/arcgis/rest/services/ASGS2021/<LEVEL>/MapServer` exposes, for every level, three layers:
`0 = <LEVEL>` (full), `1 = <LEVEL>_GEN` (generalised), `2 = <LEVEL>_PT` (points). The `query` operation returns
**GeoJSON (`f=geojson`)**, reprojects (`outSR=4326`), and simplifies on the server (`maxAllowableOffset`, in outSR units,
so degrees), with `geometryPrecision` to trim decimals. `maxRecordCount` = 2000 on every service; paging with
`orderByFields` + `resultOffset` + `resultRecordCount` works (checked). The response carries `exceededTransferLimit: true`
when more pages exist. **Recommended for all ASGS layers.**

Other services on the same server (checked 2026-11-30): ADD, AUS, CED, DZN, GCCSA, IARE, ILOC, IREG, LGA, MB, POA, RA,
SA1, SA2, SA3, SA4, SAL, SED, SOS, SOSR, STE, SUA, TR, UCL (each MapServer + FeatureServer).

---

### abs_ste_2021  (replaces: census_boundaries [states])
- Publisher / dataset / vintage: Australian Bureau of Statistics, ASGS Edition 3, State and Territory (STE) 2021,
  generalised layer `STE_GEN`.
- Direct download URL(s) (must work without login or API key):
  - Layer metadata: `https://geo.abs.gov.au/arcgis/rest/services/ASGS2021/STE/MapServer/1?f=json`
  - Query (recommended, 0.02° ≈ 2 km tolerance, all features in one request):
    `https://geo.abs.gov.au/arcgis/rest/services/ASGS2021/STE/MapServer/1/query?where=1%3D1&outFields=state_code_2021,state_name_2021,area_albers_sqkm&outSR=4326&maxAllowableOffset=0.02&geometryPrecision=3&f=geojson`
  - Fallback full-resolution file (Shapefile, not stdlib-friendly):
    `https://www.abs.gov.au/statistics/standards/australian-statistical-geography-standard-asgs/edition-3-july-2021-june-2026/access-and-downloads/digital-boundary-files/STE_2021_AUST_SHP_GDA2020.zip`
    (link path as listed on the ABS page; the zip itself was not downloaded).
- Format & approx size: GeoJSON FeatureCollection, MultiPolygon/Polygon, lon/lat. About **574 KB** for all 10 features at
  `maxAllowableOffset=0.02, geometryPrecision=3`. ACT alone at 0.01° is a 46-vertex polygon.
- Licence (exact, e.g. CC BY 4.0) and required attribution text: CC BY 4.0; see "ABS licence and attribution" above.
- Geography level and code system: STE, ASGS 2021 (Edition 3).
- Fields we need → how they map to the usaciv concept:
  - `state_code_2021` ("1".."9", plus "Z") → state `fips` (string, per the auciv-contracts id mapping).
  - `state_name_2021` → state `name`. There is no abbreviation field: the `abbr` (NSW, Vic., Qld, SA, WA, Tas., NT, ACT)
    must be a hard-coded table in the pipeline.
  - polygon rings → `rings`; `area_albers_sqkm` → land area (useful for density checks).
  - Other fields: objectid, change_flag_2021, change_label_2021, aus_code_2021, aus_name_2021, asgs_loci_uri_2021.
- Caveats:
  - The query returns 10 rows: 1 NSW, 2 Victoria, 3 Queensland, 4 South Australia, 5 Western Australia, 6 Tasmania,
    7 Northern Territory, 8 ACT, **9 Other Territories**, **Z Outside Australia** (non-spatial). Drop "Z".
  - STE 9 includes **Jervis Bay Territory**, a small enclave on the NSW south coast. If STE 9 is dropped as "offshore",
    Jervis Bay becomes a hole in NSW. Decide whether to keep it as land with state "9", or fold it into NSW for display only.
    Christmas Island, Cocos (Keeling) and Norfolk Island are also STE 9; they fall outside the map bbox.
  - Lord Howe Island is part of NSW (STE 1) and Macquarie Island is part of Tasmania (STE 6). Clip both to the map bbox.
  - Server-side simplification leaves **degenerate slivers**, e.g. a 4-point zero-area ring near 152.935, -31.446. The
    pipeline should drop rings with near-zero area or fewer than 4 distinct points.
  - Coordinates are reprojected by the server from GDA2020 (native) to EPSG:4326. The ~1.8 m GDA94/GDA2020/WGS84 gap is
    irrelevant at hex scale.
  - The response is not byte-stable if ABS re-publishes the service, so record a sha256 per fetch as the pipeline already does.
- Verified on 2026-11-30: opened `MapServer?f=json` (layers 0 STE, 1 STE_GEN, 2 STE_PT; maxRecordCount 2000; query formats
  JSON, geoJSON, PBF; copyrightText CC BY 4.0). Opened layer 1 metadata (fields listed above; extent in EPSG:3857). Ran
  an attribute-only query (10 rows, codes listed above). Ran the GeoJSON query for ACT (valid FeatureCollection, Polygon,
  properties correct) and for all states at 0.02° (FeatureCollection starting with NSW MultiPolygon, 573,877 characters).

### abs_sa2_2021  (replaces: census_boundaries [counties], for lenses in M2)
- Publisher / dataset / vintage: ABS, ASGS Edition 3, Statistical Area Level 2 (SA2) 2021, layer `SA2_GEN`.
- Direct download URL(s):
  - Metadata: `https://geo.abs.gov.au/arcgis/rest/services/ASGS2021/SA2/MapServer/1?f=json`
  - Query, paged (2,473 records > 2,000 max, so use at least two pages; 500 per page tested):
    `https://geo.abs.gov.au/arcgis/rest/services/ASGS2021/SA2/MapServer/1/query?where=1%3D1&outFields=sa2_code_2021,sa2_name_2021,sa3_code_2021,sa4_code_2021,gccsa_code_2021,state_code_2021,area_albers_sqkm&outSR=4326&maxAllowableOffset=0.005&geometryPrecision=4&orderByFields=sa2_code_2021&resultOffset={0,500,1000,...}&resultRecordCount=500&f=geojson`
  - Full-resolution fallback: `SA2_2021_AUST_SHP_GDA2020.zip` (48.33 MB) on the ABS digital boundary files page.
- Format & approx size: GeoJSON. The first 500 features at 0.005° / 4 dp came to 556,457 characters, so about **2.7 MB for
  all** (extrapolated). Use a coarser 0.01° to roughly halve this; SA2s are much smaller than a 50 km hex.
- Licence: CC BY 4.0 (ABS; see above).
- Geography level and code system: SA2, ASGS 2021. 9-digit string code.
- Fields we need → usaciv concept: `sa2_code_2021` → county `geoid`; `sa2_name_2021` → county `name`; `state_code_2021`
  → `state_fips`; `area_albers_sqkm` → `aland_km2` (it is total area, not land-only; note this in the Almanac). Also
  available: sa3/sa4/gccsa codes and names, change_flag_2021, change_label_2021, aus_code_2021, asgs_loci_uri_2021.
- Caveats: count includes **non-spatial pseudo-SA2s** with null area and null geometry: "No usual address (<state>)"
  (codes ending 9499), "Migratory - Offshore - Shipping (<state>)" (9799), and "ZZZZZZZZZ Outside Australia". Drop rows
  with null geometry. STE 9 SA2s: Christmas Island 901011001, Cocos (Keeling) Islands 901021002, Jervis Bay 901031003,
  Norfolk Island 901041004. Census 2021 data uses the same 2021 codes, so there is no vintage mismatch with the GCP DataPacks.
- Verified on 2026-11-30: layer list (0 SA2, 1 SA2_GEN, 2 SA2_PT); field list; `returnCountOnly` = 2473; paged attribute
  query at resultOffset=2465 (rows listed above); GeoJSON page of 500 (FeatureCollection, first feature 101021007 Braidwood, state 1).

### abs_lga_2021  (replaces: census_boundaries [counties] where a lens is LGA-only, e.g. disaster data)
- Publisher / dataset / vintage: ABS, ASGS Edition 3 non-ABS structures, Local Government Areas 2021, layer `LGA_GEN`.
- Direct download URL(s):
  - Metadata: `https://geo.abs.gov.au/arcgis/rest/services/ASGS2021/LGA/MapServer/1?f=json`
  - Query (566 records, so one request fits under 2,000):
    `https://geo.abs.gov.au/arcgis/rest/services/ASGS2021/LGA/MapServer/1/query?where=1%3D1&outFields=lga_code_2021,lga_name_2021,state_code_2021,area_albers_sqkm&outSR=4326&maxAllowableOffset=0.01&geometryPrecision=4&orderByFields=lga_code_2021&f=geojson`
  - Full-resolution fallback: `LGA_2021_AUST_GDA2020_SHP.zip` (38.01 MB). Annual LGA updates (2022–2025) exist only as
    shapefiles on the ABS page (2025: `LGA_2025_AUST_GDA2020.zip`, 38.84 MB).
- Format & approx size: GeoJSON. Full-set size **UNVERIFIED**; expected about 1–2 MB at 0.01° (by analogy with SA2).
- Licence: CC BY 4.0 (ABS; see above).
- Geography level and code system: LGA, ASGS 2021 (5-digit codes, the first digit is the state).
- Fields → concept: `lga_code_2021` → county `geoid` for LGA-only lenses; `lga_name_2021` → name; `state_code_2021` →
  `state_fips`; `area_albers_sqkm`.
- Caveats: the REST service holds **2021 LGAs only** (all fields suffixed `_2021`). Later lens data (e.g. DRFA disaster
  activations) may use 2023–2025 LGA names and codes after council amalgamations or renames, so a concordance would be needed.
  The ABS notes that the 2025 LGA files moved Cocos (Keeling) Islands from WA to Other Territories. Count of 566 includes
  "No usual address" / "Migratory" / unincorporated pseudo-areas (**UNVERIFIED** which exactly). Small degenerate rings
  seen (Ballina has a 3-point hole ring); filter as for STE.
- Verified on 2026-11-30: layer list (0 LGA, 1 LGA_GEN, 2 LGA_PT); fields; `returnCountOnly` = 566; GeoJSON query with
  resultRecordCount=5 (Albury 10050, Armidale Regional 10180, Ballina 10250, Balranald 10300, Bathurst Regional 10470;
  `exceededTransferLimit: true`, as expected when paging).

### etopo_au  (replaces: etopo)
- Publisher / dataset / vintage: NOAA NCEI ETOPO1 (1 arc-minute) global relief, served by NOAA CoastWatch ERDDAP
  dataset `etopo180`. This is the same dataset and endpoint as usaciv; only the window changes.
- Direct download URL(s):
  - Production (lat −46…−8, lon 108…158, stride 5 ≈ 9 km, same stride as the US build):
    `https://coastwatch.pfeg.noaa.gov/erddap/griddap/etopo180.csv?altitude%5B(-46):5:(-8)%5D%5B(108):5:(158)%5D`
    In `etopo.py` terms: `LAT, LON = (-46, -8), (108, 158)`, `STRIDE = 5`. Latitude must be given low→high (ascending axis).
- Format & approx size: CSV with a header row `latitude,longitude,altitude` and a units row `degrees_north,degrees_east,m`,
  so the existing parser (skip 2 rows) works unchanged. Expected 457 lat × 601 lon = **274,657 rows, about 7 MB**
  (estimate from the row count; the US window is about 350k rows).
- Licence: Public domain (U.S. Government work); keep the existing NOAA citation. No attribution legally required; credit
  NOAA NCEI in the Almanac as usaciv does.
- Geography level: raster (1′ grid, sampled every 5th point), WGS84 lon/lat.
- Fields → concept: identical to the US source (`lat`, `lon`, `alt` in metres; negative = sea depth).
- Caveats: ETOPO1 is superseded by ETOPO 2022 at NCEI; ERDDAP `etopo180` still serves ETOPO1, consistent with usaciv.
  The window covers PNG's south coast, Timor and the Indonesian islands, and New Zealand's western edge is outside
  (NZ starts about 166°E), which is fine because the map extent is about 112–154°E. Australia has no "peaks" class by US thresholds
  (Kosciuszko is 2,228 m), so expect mostly flat/hills; this is a builder tuning issue, not a source issue.
- Verified on 2026-11-30: fetched `etopo180.csv?altitude[(-44):60:(-10)][(112):60:(154)]`, which returned header
  `latitude,longitude,altitude` / units `degrees_north,degrees_east,m`, first row `-44.0,112.0,-4179`, 1,505 data rows
  (35 × 43). Also fetched the exact production bbox at stride 300, `[(-46):300:(-8)][(108):300:(158)]`: 88 points
  (8 lat × 11 lon), with altitudes from −5,725 m to +550 m (26°S, 133°E). The full stride-5 file was not downloaded.

### dea_land_cover  (replaces: nlcd)
- Publisher / dataset / vintage: Geoscience Australia, **DEA Land Cover Collection 3 (Landsat), calendar-year**, 30 m,
  annual 1988–2025 (2025 added 30 Apr 2026). OWS coverage id `ga_ls_landcover_c3`. DOI 10.26186/149976.
- Direct download URL(s): DEA OGC Web Services (no key, Fees NONE, AccessConstraints NONE):
  - Capabilities: `https://ows.dea.ga.gov.au/?service=WCS&version=1.0.0&request=GetCapabilities`
  - Describe: `https://ows.dea.ga.gov.au/?service=WCS&version=1.0.0&request=DescribeCoverage&coverage=ga_ls_landcover_c3`
  - GetCoverage, **one 3°×3° tile** (works), 150×150 px ≈ 2 km:
    `https://ows.dea.ga.gov.au/?service=WCS&version=1.0.0&request=GetCoverage&coverage=ga_ls_landcover_c3&crs=EPSG:4326&bbox=146,-36,149,-33&width=150&height=150&format=GeoTIFF&time=2020-01-01&measurements=level3`
    For the biome mapping use `measurements=level4` (see below). The native CRS EPSG:3577 (Australian Albers) is also
    accepted (`crs=EPSG:3577`, bbox in metres), which would match the auciv grid directly. Tiled EPSG:3577 requests are
    **UNVERIFIED**; only the EPSG:4326 tiles were tested.
- Format & approx size: **GeoTIFF only** (also netCDF); there is **no `text/plain` output** like MRLC's. Responses are
  small and compressed (3.2 KB for 100×100, 4.2 KB for 150×150, single band). Little-endian TIFF (`II*`) with a GDAL metadata
  block. The compression codec (Deflate vs LZW) is **UNVERIFIED** because I could not inspect the bytes. Deflate decodes with stdlib `zlib`; LZW
  needs a ~40-line pure-Python decoder. Whole continent: about 14 × 12 = **168 tiles of 3°**, about 0.5–1 MB in total.
- **Extent limit:** requests of 5°×5° and 10°×10° (and a continent-wide EPSG:3577 request) returned **HTTP 400**. 2° and
  3° worked. The pipeline must tile; this is the datacube-ows dataset-count limit (exact limit **UNVERIFIED**).
- Licence: **CC BY 4.0**. Attribution: "© Commonwealth of Australia (Geoscience Australia)". Citation: Tissott, B. et al.,
  2025, *DEA Land Cover 30m*, Geoscience Australia, Canberra, https://doi.org/10.26186/149976 (full author list on the
  DEA product page).
- Geography level and code system: raster, 30 m native, resampled nearest-neighbour by the server (the only interpolation
  offered). Native grid EPSG:3577, origin (−1920027.98, −4872388.61), 30 m pixels. Nodata 255.
- Classes. Level 3: 111 Cultivated Terrestrial Vegetation, 112 (Semi-)Natural Terrestrial Vegetation, 124 Natural
  Aquatic Vegetation, 215 Artificial Surface, 216 Natural Bare Surface, 220 Water, 255 No data.
  Level 4 (codes 1–104) adds lifeform (woody/herbaceous), cover (Closed >65%, Open 40–65%, Open 15–40%, Sparse 4–15%,
  Scattered 1–4%), water seasonality (aquatic veg) and water persistence. The full list is on
  https://knowledge.dea.ga.gov.au/data/product/dea-land-cover-landsat/.
- Fields → usaciv biome groups (`auciv/pipeline/build/world.py` COVER/GROUPS). **Proposed mapping, needs a human/art decision**:

  | usaciv group (id) | DEA level 4 codes | Notes |
  |---|---|---|
  | forest (1–3) | 27, 28 (NTV woody closed / open 40–65%) | Australian forest is overwhelmingly evergreen eucalypt. usaciv's split into deciduous/conifer/mixed doesn't fit; propose collapsing to one "forest" id, or reusing ids 1–3 as closed forest / open forest / woodland. |
  | (woodland, new?) | 29 (NTV woody open 15–40%) | Savanna woodland covers much of northern Australia. Map to forest_mixed relabelled "Woodland", or to scrub. Decision needed. |
  | scrub (4) | 30, 31 (NTV woody sparse/scattered), 95, 96 (natural surface sparsely / very sparsely vegetated) | Mallee, mulga, chenopod shrublands, spinifex-dominated sparse cover. |
  | grassland (5) | 21, 32–36 (NTV herbaceous) | Tussock and hummock grasslands (Mitchell grass, spinifex). |
  | pasture (6) | **no DEA equivalent** | DEA does not separate sown pasture from native grassland. Improved pasture may appear as CTV herbaceous. Use ABARES land use (see below) or drop the pasture biome. |
  | cropland (7) | 1, 3, 4–8, 14–18 (CTV, CTV herbaceous) | Includes some improved pasture (see above). |
  | (plantation) | 2, 9–13 (CTV woody) | Orchards, vineyards and plantation forestry. Suggest cropland, or forest for large plantation areas; decision needed. |
  | wetland (8) | 55–92 (NAV) | Mangroves are NAV woody; saltmarsh is NAV herbaceous. |
  | urban (9) | 93 (Artificial Surface) | Keep the ≥30% urban threshold rule. |
  | barren (10) | 94, 97 (natural surface, bare) | Salt-lake beds (Lake Eyre) will mostly read as bare or water depending on the year. |
  | ice (11) | none | No perennial ice on the mainland or Tasmania. |
  | water (ignored like NLCD 11) | 98–104 | 100 = tidal area. |
  | nodata | 255 | |
- Caveats: one calendar year can be skewed by drought or flood (e.g. ephemeral lakes, crop vs fallow). Consider using a
  year such as 2020 or 2021 (matching Census 2021), and note it in the Almanac. Tile seams need care (pixel-centre
  alignment). Coverage is mainland + Tasmania + near islands only (extent 112.34–155.07°E, 9.40–44.34°S), so PNG,
  Indonesia and NZ have no land cover (the same as Canada/Mexico in usaciv).
- **Years in use (since 2026-12-01):** 2025 is the base year. The 2021–2024 tiles (same WCS, `time=<year>-01-01`, about
  4.4 MB more cache) are also fetched, so each pixel can be classed cultivated or natural by its 2021–2025 majority. This
  removes the 2025 flood-year "cropland" in the Channel Country. The rule is in DATA_CONTRACTS.md.
- Verified on 2026-11-30: GetCapabilities (4 land cover coverages: `ga_ls_landcover`, `ga_ls_landcover_descriptors`,
  `ga_ls_landcover_c3`, `ga_ls_landcover_c3_descriptors`; Fees NONE, AccessConstraints NONE). DescribeCoverage for
  `ga_ls_landcover_c3` (formats GeoTIFF, netCDF; CRSs incl. EPSG:4326, EPSG:3577; nearest neighbour only; bands
  level3, level4; years to 2025-01-01; nodata 255). GetCoverage: 0.2° (20×20, both bands; level4 range 10–101, level3
  111–220), 2° (100×100) and 3° (150×150) returned GeoTIFF; 5° and 10° returned HTTP 400. Class list and licence from the DEA
  Knowledge Hub product page.

### abares_land_use  (supplement to dea_land_cover for the "pasture" group; optional)
- Publisher / dataset / vintage: ABARES, *Land use of Australia 2010–11 to 2020–21* (NLUM v7 / v7.1), ~250 m
  (0.002197°) raster, ALUM classification. DOI 10.25814/n0z4-5y98 (v7.1). Per search results.
- Direct download URL(s): **UNVERIFIED**. The ABARES pages
  (https://www.agriculture.gov.au/abares/aclump/land-use/land-use-of-australia-2010-11-to-2020-21 and
  .../land-use/data-download) timed out twice, and data.gov.au
  (https://data.gov.au/data/dataset/land-use-of-australia-2010-11-to-2020-21) returned HTTP 403 to my fetcher.
- Format & approx size: GeoTIFF in ZIP packages (per search results; size **UNVERIFIED**). There is no known text/WCS
  endpoint, so it would need a bulk download plus a GeoTIFF decoder.
- Licence: CC BY 4.0 (per search results and the data.gov.au listing; **UNVERIFIED** directly).
- Geography level: raster 250 m.
- Fields → concept: ALUM "Grazing modified pastures" (class 3.2) and "Grazing native vegetation" (2.1) would supply the
  pasture/grazing split that DEA lacks.
- Caveats: this is land **use**, not land cover. It is heavier to ingest. Recommend deferring; decide whether "pasture" is needed.
- Verified on 2026-11-30: **not verified** (sites unreachable); web search only.

### natural_earth_au  (replaces: natural_earth, same files, new bbox)
- Publisher / dataset / vintage: Natural Earth, natural-earth-vector release **v5.1.2** (the same pin as usaciv).
- Direct download URL(s) (unchanged base `https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/`):
  - `ne_50m_admin_0_countries.geojson`, `ne_50m_lakes.geojson`, `ne_50m_rivers_lake_centerlines.geojson` (existing)
  - **Recommended addition:** `ne_10m_rivers_australia.geojson` (Natural Earth's regional supplement; about 905 KB)
  - Interim state fallback: `ne_50m_admin_1_states_provinces.geojson` (about 2.27 MB)
  - **In use since 2026-12-01 (salt lakes only):** `ne_10m_lakes.geojson` (about 5.0 MB; adds Amadeus, Carnegie, Carey,
    Wells, Moore, Everard, Cowan) and `ne_10m_lakes_australia.geojson` (about 0.2 MB; adds Lefroy, Macleod, Austin,
    Blanche, Callabonna). Permanent lakes still come from 1:50m. Verified by au-pipeline-engineer during the M0 build.
- Format & approx size: GeoJSON; lakes about 823 KB, rivers about 827 KB, admin-1 50m about 2.27 MB, Australia rivers 10m about 905 KB.
- Licence: Public domain (Natural Earth terms). Credit "Made with Natural Earth" in the Almanac (customary, not required).
- Geography level: vector 1:50m (1:10m for the river supplement), WGS84.
- Fields → concept / coverage found:
  - **Lakes (ne_50m_lakes):** Lake Eyre North (Alkaline Lake, scalerank 1), Lake Eyre South (5), Lake Torrens (3), Lake
    Gairdner (3), Lake Frome (3), Lake Mackay (3), Lake Disappointment (3), Lake Barlee (5), Lake Argyle (Reservoir, 0).
    **Not present:** Lake Amadeus, Lake Carnegie, Lake Alexandrina (the Murray mouth lake).
  - **Rivers (ne_50m_rivers_lake_centerlines):** Murray (River, 3; also a Lake Centerline segment, 4), Darling (3),
    Barwon (3), Weir (3), Daly (6), Katherine (6), Fitzroy (WA, 6), Mitchell (Qld, 6), Ord (6; also a Lake Centerline
    through Lake Argyle). **Not present at 50m:** Murrumbidgee, Lachlan, Cooper Creek, Diamantina, Georgina, Burdekin,
    Flinders, Gascoyne, Murchison, Warrego, Paroo. The Murray–Darling is therefore only partly drawn.
  - **ne_10m_rivers_australia** (scalerank 13; properties include `featurecla`, `scalerank`, `name`, `name_alt`): inland and
    intermittent rivers, e.g. Finke, Todd, Hale, Strzelecki Creek, Great Anabranch of Darling, Sandover, Palmer, Gilliat,
    McKinlay, Thomson. This fills the Lake Eyre basin. Whether it, or `ne_10m_rivers_lake_centerlines`, contains the
    Murrumbidgee, Lachlan, Cooper and Diamantina is **UNVERIFIED** (only the first 100 KB of the supplement was read).
  - **Admin-1 (ne_50m_admin_1_states_provinces):** contains all Australian states with `adm0_a3 = "AUS"`: Western Australia
    AU-WA (AUS-2651), Northern Territory AU-NT (AUS-2650), South Australia AU-SA (AUS-2655), Queensland AU-QLD (AUS-2657),
    Tasmania AU-TAS (AUS-2660), Victoria AU-VIC (AUS-2656), Australian Capital Territory AU-ACT (AUS-2653), Jervis Bay
    Territory AU-X02~ (AUS-1932), New South Wales AU-NSW (AUS-2654). Usable as an **interim fallback** for state outlines
    (map ISO codes to STE codes with a fixed table). The 50m file is enough, so the much larger 10m admin-1 file isn't needed.
  - **Countries (ne_50m_admin_0_countries):** the neighbours Papua New Guinea, Indonesia, Timor-Leste, New Zealand and
    the Solomon Islands are standard sovereign features of this file, but their presence was **not individually checked**
    in this pass (UNVERIFIED, low risk). The builder must exclude `ADM0_A3 == "AUS"` instead of `"USA"`, and should also
    decide on Australian external-territory features (e.g. Ashmore and Cartier Islands, Indian Ocean Territories) if
    they appear in the window (UNVERIFIED which ADM0_A3 codes are used).
- Caveats: the AU BBOX should be about (108.0, −46.0, 158.0, −8.0), matching ETOPO. Most "lakes" in Australia are
  **intermittent salt lakes** (featurecla "Alkaline Lake"). Drawing them as permanent blue water misrepresents them, so the
  builder or art direction should render them as salt pans (decision needed). The 50m rivers are too sparse for a
  Murray–Darling that reads correctly; add the 10m Australia supplement filtered by scalerank or length.
- Verified on 2026-11-30: read all of `ne_50m_lakes.geojson` (823,056 chars) and `ne_50m_rivers_lake_centerlines.geojson`
  (827,210 chars) in 100 KB pages, filtering for lon 110–155 / lat −45 to −10 (results above). Opened
  `ne_10m_rivers_australia.geojson` (exists, 904,739 chars, first 33 features read) and `ne_50m_admin_1_states_provinces.geojson`
  (2,274,386 chars; Australian features listed above are the first 9 in the file).

### abs_place_points  (replaces: census_gazetteer [cbsa, places] for M1 city locations)
- Publisher / dataset / vintage: ABS ASGS 2021 point layers. **Recommended: Urban Centres and Localities (UCL) `UCL_PT`**,
  with GCCSA_PT and SUA_PT available too.
- Direct download URL(s):
  - UCL points: `https://geo.abs.gov.au/arcgis/rest/services/ASGS2021/UCL/MapServer/2/query?where=1%3D1&outFields=*&outSR=4326&f=json`
    (page if >2,000; count **UNVERIFIED**, roughly 1,800+ UCLs given OBJECTID 1751 for Alice Springs)
  - SUA points: `https://geo.abs.gov.au/arcgis/rest/services/ASGS2021/SUA/MapServer/2/query?where=1%3D1&outFields=*&outSR=4326&f=geojson`
  - GCCSA points: `https://geo.abs.gov.au/arcgis/rest/services/ASGS2021/GCCSA/MapServer/2/query?where=1%3D1&outFields=gccsa_code_2021,gccsa_name_2021,state_code_2021&outSR=4326&f=geojson`
  - SUA / GCCSA polygons for land area: layer `1` (`_GEN`) of the same services.
- Format & approx size: GeoJSON/JSON, MultiPoint geometries; small (tens to hundreds of KB).
- Licence: CC BY 4.0 (ABS).
- Geography level and code system: GCCSA, SUA, UCL; ASGS 2021.
- Fields → concept:
  - GCCSA_PT: `gccsa_code_2021` (e.g. "1GSYD") → city `cbsa` for capitals (per the contract), plus name and state code.
  - SUA_PT: `sua_code_2021`, `sua_name_2021`, `area_albers_sqkm` → non-capital city `cbsa`, name and area.
  - UCL_PT: `UCL_CODE_2021`, `UCL_NAME_2021`, `SOS_NAME_2021` (Major Urban / Other Urban …), `SOSR_NAME_2021` (size band),
    `STATE_CODE_2021`, `AREA_ALBERS_SQKM`. This is the "principal city" location equivalent: place each GCCSA/SUA marker at
    its largest UCL's point.
- Caveats: **_PT points are area centroids, not city centres.** Greater Sydney GCCSA_PT = (150.80, −33.62), about 30 km
  WNW of the CBD, because the GCCSA includes the Blue Mountains and Hawkesbury. "Rest of <state>" GCCSAs have points in the
  middle of nowhere. The UCL "Sydney" point = (150.93, −33.85, near Parramatta) is better. The UCL "Alice Springs" point
  (133.878, −23.704) matches the gazetteer town site to about 0.005°. UCL points are still centroids, so offset from the CBD
  for very large cities; acceptable at a 50 km hex. Field-name case differs: the UCL service uses UPPERCASE, the others lowercase.
  GCCSA_PT returns 35 rows, of which the "No usual address" / "Migratory" rows have null geometry and "9OTER" Other Territories is a
  4-point MultiPoint (Christmas Island, Jervis Bay, Norfolk Island, Cocos). Drop all of these. The SUA set includes
  "Not in any Significant Urban Area (<state>)" pseudo-rows; drop them too.
- Verified on 2026-11-30: GCCSA_PT GeoJSON (all 35 rows with coordinates, e.g. 1GSYD (150.8012, −33.6192), 2GMEL
  (145.1392, −37.8372), 8ACTE (149.0810, −35.3667)). SUA_PT GeoJSON (MultiPoint; fields objectid, sua_code_2021,
  sua_name_2021, aus_code_2021, aus_name_2021, area_albers_sqkm, asgs_loci_uri_2021; first rows "Not in any Significant
  Urban Area (NSW)", "Albury - Wodonga", "Armidale"). UCL_PT query for Sydney and Alice (fields and coordinates above).

### ga_composite_gazetteer  (optional alternative for named place points; licence needs a decision)
- Publisher / dataset / vintage: Geoscience Australia on behalf of ICSM, *Composite Gazetteer of Australia* (CGA),
  eCat record f91a52b3-26f6-4f2c-bb8e-520f40864d5b, published 25 Nov 2025.
- Direct download URL(s): `https://services.ga.gov.au/gis/rest/services/Composite_Gazetteer_of_Australia/MapServer/0/query?where=...&outFields=name,feature,category,latitude,longitude,authority&f=json`
  (maxRecordCount 2000; formats JSON, geoJSON, PBF). The bulk portal https://placenames.fsdf.org.au/ was not checked (UNVERIFIED).
- Format & approx size: JSON/GeoJSON points; the full gazetteer is very large (hundreds of thousands of names; UNVERIFIED),
  so always filter by `feature` (e.g. 'TOWN SITE', 'LOCALITY') and name.
- Licence: **unclear.** The eCat record says only "Use constraints: License / Other restrictions" and
  "© Commonwealth of Australia (Geoscience Australia) 2025", and the data.gov.au listing says "Not Specified" (per search
  result). It is **not confirmed CC BY**, so do not use it without a human decision. Most GA data is CC BY 4.0, but this
  compiles state-supplied names.
- Geography level: point. Fields: objectid, id, auth_id, name, feature, category, theme, latitude, longitude, authority,
  supply_date, shape.
- Caveats: the service says point accuracy varies and is not for navigation. Names include waterholes and other features,
  so filter by `feature`.
- Verified on 2026-11-30: layer metadata (fields above); query `name='Alice Springs'` returned LOCALITY (−23.6994, 133.88),
  WATERHOLE and TOWN SITE (−23.6994, 133.8807), authority NT.

---

## M1: cities, Census yields, City View Citizens tab, state panel, top bar (checked 2026-12-01)

### M1 notes that apply to every entry below
- **Census vintage.** Census 2021 (Census night 10 August 2021) is the only full Census available. 2026 Census results are
  due from mid-2027; every Census-derived field must carry its vintage ("Census 2021") so the switch is a config change.
- **Lockdown caveat (put it in the Almanac).** Greater Sydney and Greater Melbourne were in COVID-19 lockdown on Census
  night. Method of travel to work is badly distorted: in the GCCSA pack, Greater Sydney has `Worked_home_P` = 944,501 and
  `Did_not_go_to_work_P` = 331,200 out of `Tot_P` = 2,430,704 employed. Show "worked from home" as its own row and say why.
  Whether place-of-work coding for people working at home during lockdown used the home or the usual workplace address
  is **UNVERIFIED**; it matters for the GDP apportionment below.
- **Perturbation.** All DataPack, WPP and TableBuilder-derived cells are randomly adjusted; sums differ slightly from
  totals (see `au-geography`).
- **DataPack attribution.** Each DataPack zip contains `Readme/CreativeCommons_Licensing_readme.txt`: licence CC BY 4.0;
  for derived material use "Based on Australian Bureau of Statistics data" (or "Based on ABS data") and include the
  acknowledgment "ABS data used with permission from the Australian Bureau of Statistics". Proposed Almanac line:
  `Based on ABS data: Census of Population and Housing 2021, General Community Profile and Working Population Profile DataPacks (released 2022), CC BY 4.0. ABS data used with permission from the Australian Bureau of Statistics.`
- **File naming inside zips is inconsistent** (`2021Census_W09A_POW_AUSTGCCSA.csv` in the GCCSA pack but
  `2021Census_W09A_AUST_POW_SA2.csv` in the SA2 pack). Match on the table id (`_W09A_`, `_G02_`), never on the full name.
- **Spreadsheet series:** ABS time-series workbooks (5220.0, 6202.0, 6432.0) put metadata in rows 1–10 (row 10 =
  `Series ID`), dates as Excel serials in column A, and the column letter of a series differs between state workbooks.
  Select series by `Series ID` or by the row-1 description, never by column letter.

### abs_m1_city_set  (replaces: cbsa_delineation, census_gazetteer [cbsa] for which places are cities)
- Publisher / dataset / vintage: ABS, ASGS Edition 3 (2021) allocation files, plus ABS *Regional population 2024–25*
  (ERP at 30 June 2025, released 31 March 2026) for the size threshold.
- Direct download URL(s):
  - SA2 → SUA: `https://www.abs.gov.au/statistics/standards/australian-statistical-geography-standard-asgs/edition-3-july-2021-june-2026/access-and-downloads/allocation-files/SUA_2021_AUST.xlsx`
  - SA2 → SA3/SA4/GCCSA/STE: `https://www.abs.gov.au/statistics/standards/australian-statistical-geography-standard-asgs/edition-3-july-2021-june-2026/access-and-downloads/allocation-files/SA2_2021_AUST.xlsx`
  - Threshold population: see `abs_erp_regional` below.
- Format & approx size: XLSX, 185 KB and 250 KB. One sheet each (`SA2_SUA_2021_AUST`: SA2_CODE_2021, SA2_NAME_2021,
  SUA_CODE_2021, SUA_NAME_2021, AUS_*, AREA_ALBERS_SQKM, ASGS_LOCI_URI_2021; `SA2_2021_AUST`: SA2/SA3/SA4/GCCSA/STATE
  code and name, AREA_ALBERS_SQKM, ...). 2,473 SA2 rows each. Readable with stdlib `zipfile` + `xml.etree`.
- Licence: CC BY 4.0 (ABS, see common notes).
- Geography: SA2 → SUA, SA2 → GCCSA, STE; ASGS 2021.
- **Rule (user decision):** the 8 capital-city GCCSAs (1GSYD, 2GMEL, 3GBRI, 4GADE, 5GPER, 6GHOB, 7GDAR, 8ACTE) plus every
  SUA that is not a capital-city SUA (1031 Sydney, 2011 Melbourne, 3002 Brisbane, 4001 Adelaide, 5009 Perth, 6003 Hobart,
  7002 Darwin, 8001 Canberra - Queanbeyan) and not a "Not in any Significant Urban Area" pseudo-SUA (x000, 9000), with
  **ERP at 30 June 2025 ≥ 30,000** (`32180DS0004_2001-25.xlsx`, Table 2, column `AA` = 2025).
  - Recommended threshold figure: ERP 30 June 2025, the latest year (preliminary). Freeze the resulting list in the
    pipeline config with its vintage so the March 2027 revision cannot silently add or drop a city.
  - Result: **8 GCCSAs + 43 SUAs = 51 cities**, or **50** if Central Coast is dropped (see caveat, needs a human decision).

| code | name | state(s) | ERP 2021 | ERP 2025 (prelim.) |
|---|---|---|---|---|
| 1GSYD | Greater Sydney | NSW | 5,261,801 | 5,638,830 |
| 2GMEL | Greater Melbourne | Vic. | 4,975,319 | 5,435,590 |
| 3GBRI | Greater Brisbane | Qld | 2,567,714 | 2,833,524 |
| 4GADE | Greater Adelaide | SA | 1,401,872 | 1,491,015 |
| 5GPER | Greater Perth | WA | 2,191,838 | 2,452,765 |
| 6GHOB | Greater Hobart | Tas. | 250,717 | 255,250 |
| 7GDAR | Greater Darwin | NT | 147,971 | 159,284 |
| 8ACTE | Australian Capital Territory | ACT | 452,508 | 484,630 |
| 1001 | Albury - Wodonga | NSW + Vic. | 97,730 | 102,435 |
| 1003 | Ballina | NSW | 46,097 | 48,465 |
| 1005 | Bathurst | NSW | 37,509 | 39,013 |
| 1006 | Bowral - Mittagong | NSW | 41,446 | 42,529 |
| 1010 | Central Coast (**inside Greater Sydney**) | NSW | 345,066 | 354,189 |
| 1011 | Coffs Harbour | NSW | 74,219 | 77,244 |
| 1012 | Dubbo | NSW | 41,026 | 42,452 |
| 1021 | Morisset - Cooranbong | NSW | 27,787 | 31,333 |
| 1025 | Newcastle - Maitland | NSW | 510,175 | 541,634 |
| 1026 | Nowra - Bomaderry | NSW | 38,955 | 40,264 |
| 1027 | Orange | NSW | 42,165 | 43,213 |
| 1028 | Port Macquarie | NSW | 50,140 | 53,369 |
| 1032 | Tamworth | NSW | 44,368 | 46,024 |
| 1035 | Wagga Wagga | NSW | 57,260 | 58,117 |
| 1036 | Wollongong | NSW | 305,976 | 322,343 |
| 2003 | Ballarat | Vic. | 111,724 | 120,939 |
| 2004 | Bendigo | Vic. | 102,940 | 106,493 |
| 2008 | Geelong | Vic. | 289,566 | 314,381 |
| 2012 | Mildura - Buronga | Vic. + NSW | 53,675 | 54,379 |
| 2016 | Shepparton - Mooroopna | Vic. | 53,986 | 55,332 |
| 2018 | Traralgon - Morwell | Vic. | 43,144 | 44,085 |
| 2020 | Warragul - Drouin | Vic. | 42,898 | 47,510 |
| 2021 | Warrnambool | Vic. | 35,768 | 36,689 |
| 3003 | Bundaberg | Qld | 74,413 | 79,283 |
| 3004 | Cairns | Qld | 155,574 | 164,149 |
| 3006 | Gladstone | Qld | 45,754 | 48,505 |
| 3007 | Gold Coast - Tweed Heads | Qld + NSW | 701,928 | 761,634 |
| 3009 | Hervey Bay | Qld | 58,228 | 63,312 |
| 3011 | Mackay | Qld | 85,408 | 89,761 |
| 3014 | Rockhampton | Qld | 80,216 | 83,508 |
| 3015 | Sunshine Coast | Qld | 387,472 | 424,741 |
| 3016 | Toowoomba | Qld | 143,942 | 153,781 |
| 3017 | Townsville | Qld | 181,609 | 190,551 |
| 4002 | Mount Gambier | SA | 30,270 | 30,875 |
| 4007 | Victor Harbor - Goolwa | SA | 28,856 | 30,900 |
| 5001 | Albany | WA | 36,290 | 38,287 |
| 5003 | Bunbury | WA | 79,233 | 84,332 |
| 5004 | Busselton | WA | 41,909 | 46,023 |
| 5006 | Geraldton | WA | 40,264 | 42,104 |
| 5007 | Kalgoorlie - Boulder | WA | 30,421 | 31,016 |
| 6002 | Devonport | Tas. | 32,581 | 32,938 |
| 6004 | Launceston | Tas. | 93,192 | 92,993 |
| 7001 | Alice Springs | NT | 28,483 | 30,875 |

- Caveats:
  - **Central Coast (1010) lies wholly inside Greater Sydney** (all 29 of its SA2s have GCCSA 1GSYD). Keeping it double
    counts 354k people, its Census profile and its GDP inside Sydney's whole-metro figures; usaciv metros never overlap.
    **Recommendation: drop it (50 cities)** or show it as a non-ranked sub-area of Sydney. Needs a human decision. No other
    qualifying SUA overlaps a capital GCCSA (checked: Bacchus Marsh and Gisborne SUAs are inside Greater Melbourne but
    are under 30k).
  - **Cross-border SUAs:** 1001 Albury - Wodonga (4 SA2s NSW, 3 Vic.), 2012 Mildura - Buronga (4 Vic., 1 NSW), 3007 Gold
    Coast - Tweed Heads (51 Qld, 6 NSW). The first digit of the SUA code is the "home" state; the city's `states` list
    must include both. (Echuca - Moama is also cross-border but under 30k.)
  - Canberra = GCCSA 8ACTE (all of the ACT). Queanbeyan (NSW SA2s in SUA 8001) belongs to no city under this rule.
  - Threshold sensitivity: with ERP 2021 instead of 2025, Morisset - Cooranbong, Victor Harbor - Goolwa and Alice Springs
    fall below 30k (48 cities incl. Central Coast). Mount Gambier (30,875), Victor Harbor - Goolwa (30,900), Alice Springs
    (30,875) and Kalgoorlie - Boulder (31,016) are within 3.5% of the line.
  - Marker placement: use `abs_place_points` (largest UCL point), not the SUA/GCCSA centroid.
- Verified on 2026-12-01: downloaded both allocation files (HTTP 200, sizes above), read headers and cross-tabulated
  SUA × GCCSA × state for all 2,473 SA2s; ERP values above read from the 2024–25 cubes (see next entry).

### abs_erp_regional  (replaces: pep_population)
- Publisher / dataset / vintage: ABS, *Regional population, 2024–25* (cat. 3218.0), released 31 March 2026. ERP at
  30 June, 2001–2025; 2022–2024 revised, **2025 preliminary**. Next release scheduled 25 March 2027.
- Direct download URL(s):
  - SUA (and LGA, RA, CED, SED): `https://www.abs.gov.au/statistics/people/population/regional-population/2024-25/32180DS0004_2001-25.xlsx`
  - SA2, SA3, SA4, GCCSA, STE: `https://www.abs.gov.au/statistics/people/population/regional-population/2024-25/32180DS0003_2001-25.xlsx`
  - All cubes: `https://www.abs.gov.au/statistics/people/population/regional-population/2024-25/Data-cubes-all.zip` (2.29 MB, not opened)
  - The vintage is in the path (`2024-25`), so the source must be pointed at the next release explicitly (or discovered
    from `.../regional-population/latest-release`).
- Format & approx size: XLSX, 300 KB (DS0004) and 688 KB (DS0003).
  - DS0004 sheet `Table 2` (SUA): row 5 = years 2001..2025 in columns C..AA, row 6 = `SUA code`, `SUA name`; data from
    row 7; includes "Not in any Significant Urban Area (<state>)" rows (codes x000). No area/density columns.
  - DS0003 sheet `Table 4` (GCCSA): `S/T code`, `S/T name`, `GCCSA code`, `GCCSA name`, years 2001..2025 in E..AC, then
    2024–25 change (no., %), area (km²), density. Sheet `Table 5` (STE) with a `Total Australia` row. Sheet `Table 1`
    (SA2) carries S/T, GCCSA, SA4, SA3, SA2 codes and names (2,465 rows incl. headers/footnotes).
- Licence: CC BY 4.0 (ABS).
- Geography: SUA, GCCSA, STE, SA2; ASGS 2021. (SUA and GCCSA ERP are SA2 aggregates.)
- Fields → usaciv concept: `pop` = 2025 ERP; `pop_series` = 2021..2025 (five June values, the Census-year rebase to the
  latest); `growth` = (2025 / 2021)^(1/4) − 1 annualised, or 2024→2025 one-year change, whichever usaciv's PEP growth
  used (pipeline to match `pep.py`). Top-bar population = Table 5 `Total Australia` 2025 (27,613,654; includes Other
  Territories).
- Caveats: ERP ≠ Census usual-resident count (ERP adds net undercount and residents temporarily overseas), so a city's
  ERP and its Census denominators differ by a few per cent. Preliminary 2025 values will be revised in March 2027.
- Verified on 2026-12-01: release page (reference period, release date, file list); downloaded both cubes (HTTP 200) and
  parsed every sheet header and the SUA, GCCSA and STE rows quoted in `abs_m1_city_set`.

### abs_census_gcp_2021  (replaces: acs_1yr [nation, state, cbsa])
- Publisher / dataset / vintage: ABS, 2021 Census of Population and Housing, **General Community Profile (GCP) DataPacks**,
  short-header CSV (place of usual residence), release R1+R2 (metadata `Metadata_2021_GCP_DataPack_R1_R2.xlsx`).
- Direct download URL(s) (all HTTP 200, no login):
  - GCCSA: `https://www.abs.gov.au/census/find-census-data/datapacks/download/2021_GCP_GCCSA_for_AUS_short-header.zip` (5.1 MB)
  - SUA: `https://www.abs.gov.au/census/find-census-data/datapacks/download/2021_GCP_SUA_for_AUS_short-header.zip` (6.9 MB)
  - STE: `https://www.abs.gov.au/census/find-census-data/datapacks/download/2021_GCP_STE_for_AUS_short-header.zip` (4.7 MB)
  - Australia: `https://www.abs.gov.au/census/find-census-data/datapacks/download/2021_GCP_AUS_for_AUS_short-header.zip` (4.5 MB)
  - SA2 (M2 lenses; not needed for M1): `.../2021_GCP_SA2_for_AUS_short-header.zip` (42.3 MB)
  - Pattern: `/census/find-census-data/datapacks/download/2021_<GCP|WPP|IP|TSP|PEP>_<GEO>_for_<AUS|NSW|...>_short-header.zip`.
    No long-header zips exist at this path (404).
- Format & approx size: ZIP of CSVs, one file per table part (`2021Census_G43_AUST_GCCSA.csv`, `G04A`, `G04B` …),
  first column is the geography key (`GCCSA_CODE_2021`, `SUA_CODE_2021`, presumably `STE_CODE_2021` / `AUS_CODE_2021`
  for the other packs: **UNVERIFIED**, only the zip listing was checked for STE). GCCSA pack: 34 rows (incl. Rest of
  state, No usual address x9499, Migratory x9799, Other Territories). SUA pack: 111 rows (incl. x000 pseudo-SUAs).
  `Metadata/` has the table list and cell descriptors; `Readme/` has the licence text.
- Licence: CC BY 4.0, attribution as in the M1 notes above.
- Geography: GCCSA, SUA, STE, AUS; ASGS 2021. Cities map 1:1 to a GCCSA or SUA row, so medians are taken directly
  (never averaged).
- Fields → usaciv concept (all column names checked in the GCCSA pack; `_P` = persons):

| usaciv field (ACS table) | Census 2021 table and columns |
|---|---|
| median age (B01002) | G02 `Median_age_persons` |
| median household income (B19013) | G02 `Median_tot_hhd_inc_weekly` ($/week; usaciv is $/year: label the unit, do not ×52 silently) |
| median rent (B25064) | G02 `Median_rent_weekly` ($/week) |
| mortgage (no ACS twin; housing-cost context) | G02 `Median_mortgage_repay_monthly` ($/month) |
| employed (B23025) | G43 `lfs_Emplyed_wrked_full_time_P` + `lfs_Emplyed_wrked_part_time_P` + `lfs_Employed_away_from_work_P` (= `lfs_Tot_LF_P` − `lfs_Unmplyed_lookng_for_wrk_P`; equals G54 `P_Tot_Tot` ±1) |
| unemployment rate (B23025) | G43 `Percent_Unem_loyment_P` (sic), or `lfs_Unmplyed_lookng_for_wrk_P` / `lfs_Tot_LF_P` |
| % born abroad (B05002_013) | G01 `Birthplace_Elsewhere_P` / (`Birthplace_Australia_P` + `Birthplace_Elsewhere_P`) (excludes not stated) |
| origins (B05002 detail) | G09 country of birth, persons columns `P_<Country>_Tot` across G09E–G09H (e.g. `P_England_Tot`, `P_India_Tot`, `P_China_Tot`, `P_New_Zealand_Tot`, `P_Elsewhere_Tot`, `P_COB_NS_Tot`, `P_Tot_Tot`). Ancestry (multi-response, optional): G08 `<Ancestry>_Tot_resp` |
| % bachelor's or higher, 25+ (C15003) | G49B `P_BachDeg_<band>` + `P_GradDip_and_GradCert_<band>` + `P_PGrad_Deg_<band>` for bands `25_34 … 85ov`, ÷ persons 25+ from G01 `Age_25_34_yr_P` … `Age_85ov_P`. (15+ variant: `_Total` columns ÷ G43 `P_15_yrs_over_P`.) `P_BachDeg_*` bands verified; the same band suffixes for the other two levels are inferred from `P_PGrad_Deg_35_44 …` (seen) |
| education pictogram (C15003) | G49B level totals `P_PGrad_Deg_Total`, `P_GradDip_and_GradCert_Total`, `P_BachDeg_Total`, `P_AdvDip_and_Dip_Total`, `P_Cert_III_IV_Total`, `P_Cert_I_II_Total`, `P_Cert_Levl_nfd_Total`, `P_Lev_Edu_IDes_Total`, `P_Lev_Edu_NS_Total`; "no non-school qualification" = persons 15+ − `P_Tot_Total`; school level from G16 if wanted |
| occupation (C24010) | G60B `P_Tot_Managers`, `P_Tot_Professionals`, `P_Tot_TechnicTrades_W`, `P_Tot_CommunPersnlSvc_W`, `P_Tot_ClericalAdminis_W`, `P_Tot_Sales_W`, `P_Tot_Mach_oper_drivers`, `P_Tot_Labourers`, `P_Tot_Occu_ID_NS`, `P_Tot_Tot` (ANZSCO major groups, employed 15+) |
| generations (B01001) | G04A/G04B single years `Age_yr_0_P` … `Age_yr_79_P`, then `Age_yr_80_84_P` … `Age_yr_100_yr_over_P`. At Census date (Aug 2021): Gen Alpha 0–8, Gen Z 9–24, Millennials 25–40, Gen X 41–56, Boomers 57–75, Silent+ 76+ (birth years 2013+, 1997–2012, 1981–96, 1965–80, 1946–64, ≤1945; ±1 year at each edge because birthdays are not known) |
| commute (C08301) | G62: `One_method_Car_as_driver_P`, `One_method_Car_as_passenger_P`, `One_method_Train_P`, `One_method_Bus_P`, `One_method_Ferry_P`, `One_met_Tram_or_lt_rail_P`, `One_method_Bicycle_P`, `One_method_Walked_only_P`, `One_method_Other_P` …, `Two_methods_Tot_two_methods_P`, `Three_meth_Tot_three_meth_P`, `Worked_home_P`, `Did_not_go_to_work_P`, `Method_travel_to_work_ns_P`, `Tot_P` (employed 15+) |
| industry by residence (C24030) → Food, Production, Science, Culture yields | G54C/G54D (persons totals): `P_Ag_For_Fshg_Tot` (Food); `P_Mining_Tot` + `P_Manufact_Tot` + `P_Constru_Tot` (Production); `P_Pro_scien_tec_Tot` + `P_Info_media_teleco_Tot` (Science); `P_Art_recn_Tot` (Culture). Other divisions: `P_El_Gas_Wt_Waste_Tot`, `P_WhlesaleTde_Tot`, `P_RetTde_Tot`, `P_Accom_food_Tot`, `P_Trans_post_wrehsg_Tot`, `P_Fin_Insur_Tot`, `P_RtnHir_REst_Tot`, `P_Admin_supp_Tot`, `P_Public_admin_sfty_Tot`, `P_Educ_trng_Tot`, `P_HlthCare_SocAs_Tot`, `P_Oth_scs_Tot`, `P_ID_NS_Tot`, `P_Tot_Tot` |
| tenure (B25003, if used) | G37 `O_OR_Total` (owned outright), `O_MTG_Total` (mortgage), `R_Tot_Total` (rented), `Total_Total` |

- Caveats:
  - Industry is ANZSIC 2006 divisions, not NAICS. "Information media and telecommunications" ≈ NAICS 51 Information;
    "Arts and recreation services" includes gambling and sport, like NAICS 71. ANZSIC has no "management of companies"
    division. The ACS sex-by-industry split (C24030 male/female blocks) is not needed: G54 already has `P_` totals.
  - Rent and income are weekly; mortgage is monthly. Medians are as published (perturbation-safe); do not recompute.
  - Census employment/unemployment is from self-report on one night and is not comparable with Labour Force Survey rates.
  - Lockdown distortion of G62 (see M1 notes).
- Verified on 2026-12-01: HEAD on all five URLs (HTTP 200, `application/zip`, sizes above); downloaded GCCSA and SUA
  packs to a scratch folder; read the table list from `Metadata_2021_GCP_DataPack_R1_R2.xlsx` (G01–G62) and every column
  name quoted above from the CSV headers, with the Greater Sydney row as a spot check (e.g. G02 median age 37,
  `Median_rent_weekly` 470, `Median_mortgage_repay_monthly` 2427: matching the Greater Sydney QuickStats page).
  STE zip listing (G01, G02 present) checked via an HTTP range request only.

### abs_census_wpp_2021  (replaces: bls_qcew [jobs by place of work, as input to Gold]; Workforce/Economy tabs are M3)
- Publisher / dataset / vintage: ABS, 2021 Census, **Working Population Profile (WPP) DataPacks** (place of work).
- Direct download URL(s):
  - SA2 (recommended; the basis for SUAs and cross-border splits): `https://www.abs.gov.au/census/find-census-data/datapacks/download/2021_WPP_SA2_for_AUS_short-header.zip` (26.0 MB)
  - GCCSA (cross-check for capitals): `https://www.abs.gov.au/census/find-census-data/datapacks/download/2021_WPP_GCCSA_for_AUS_short-header.zip` (4.9 MB)
  - STE: `https://www.abs.gov.au/census/find-census-data/datapacks/download/2021_WPP_STE_for_AUS_short-header.zip` (4.5 MB)
  - **There is no WPP SUA pack** (`2021_WPP_SUA_for_AUS_short-header.zip` returns 404), so SUA place-of-work counts must be
    built from SA2 via `SUA_2021_AUST.xlsx`.
- Format & approx size: ZIP of CSVs. Table **W09 "Industry of Employment by Sex"** (employed persons 15+, by place of
  work) is split into `W09A` and `W09B`; key column `POW_GCCSA_CODE_2021` in the GCCSA pack (SA2 pack key name
  **UNVERIFIED**, file `2021Census_W09A_AUST_POW_SA2.csv` confirmed by zip listing).
- Licence: CC BY 4.0, attribution as in the M1 notes.
- Geography: place-of-work SA2 / GCCSA / STE; ASGS 2021.
- Fields we need (persons, 19 ANZSIC divisions + residuals): `AgFF_Tot_P`, `Min_Tot_P`, `Mnf_Tot_P`, `EGWWS_Tot_P`,
  `Const_Tot_P`, `WST_Tot_P`, `RetT_Tot_P`, `AcFd_Tot_P`, `TPW_Tot_P`, `IMT_Tot_P`, `FinIns_Tot_P`, `RHRE_Tot_P`,
  `ProSTS_Tot_P`, `AdSup_Tot_P`, `PubAS_Tot_P`, `EdTrn_Tot_P`, `HC_SA_Tot_P`, `ArtsR_Tot_P`, `OthSvs_Tot_P`,
  `Inad_des_P`, `Industry_of_em_NS_P`, `Tot_P`. (Subdivision columns also exist, e.g. `Min_Coal_min_P`, for M3.)
- Caveats:
  - Pseudo place-of-work rows per state: `x9499` (labelled "No usual address (<state>)" in the geography file; in WPP it
    appears to hold workers with no fixed or uncodable workplace: interpretation **UNVERIFIED**) and `x9799`
    (Migratory - Offshore - Shipping). GCCSA pack `Tot_P`: 19499 = 152,632 (NSW), 29499 = 137,478, 39499 = 116,135,
    49499 = 39,629, 59499 = 60,566, 69499 = 11,753, 79499 = 3,854, 89499 = 7,892. These are 3–6% of a state's workers.
  - Lockdown: see M1 notes (home vs workplace coding **UNVERIFIED**).
- Verified on 2026-12-01: HEAD (200) for SA2, GCCSA, STE; 404 for SUA; downloaded the GCCSA pack, read the WPP table list
  (W01–W27) from `Metadata_2021_WPP_DataPack_R1_R2.xlsx` and the full W09A/W09B header and per-GCCSA totals; listed the
  SA2 zip's directory via an HTTP range request.

### abs_state_accounts  (replaces: bea_gdp)
- Publisher / dataset / vintage: ABS, *Australian National Accounts: State Accounts, 2025-26* (cat. 5220.0), released
  18 November 2026. Annual, financial year ending June (latest = 2025–26, Excel serial 46174 in column A).
- Direct download URL(s):
  - All states, GSP: `https://www.abs.gov.au/statistics/economy/national-accounts/australian-national-accounts-state-accounts/2025-26-financial-year/5220001_Annual_Gross_State_Product_All_States.xlsx`
  - Per state (industry GVA): `.../2025-26-financial-year/5220002_Annual_NSW.xlsx`, `5220003_Annual_VIC.xlsx`,
    `5220004_Annual_QLD.xlsx`, `5220005_Annual_SA.xlsx`, `5220006_Annual_WA.xlsx`, `5220007_Annual_TAS.xlsx`,
    `5220008_Annual_NT.xlsx`, `5220009_Annual_ACT.xlsx`; Australia `5220010_Annual_AUS.xlsx` (not opened).
  - Everything: `.../2025-26-financial-year/All_time_series_spreadsheets.zip` (2.74 MB).
  - Prefix for all: `https://www.abs.gov.au/statistics/economy/national-accounts/australian-national-accounts-state-accounts/`.
    The vintage is in the path; discover from `.../australian-national-accounts-state-accounts/latest-release`.
- Format & approx size: XLSX, 95 KB (5220001), ~180 KB per state. Sheets `Index`, `Data1`, `Data2`, `Enquiries`.
- Licence: CC BY 4.0 (ABS).
- Geography: STE (and Australia).
- Fields → usaciv concept:
  - State `gdp` = "<State> ; Gross state product: Current prices" in 5220001 `Data1` (series A2336320R NSW … A2336327F
    ACT; Australia GDP A2336328J). $ millions. The eight states sum exactly to the Australia figure.
  - Industry GVA, current prices, in each state workbook `Data2`: "<Industry> (A..S) ; Industry gross value added: Current
    prices" for the 19 ANZSIC divisions, plus "Ownership of dwellings", "Total all industries ; Industry gross value added"
    (= Σ industries incl. dwellings), "Taxes less subsidies on products", "Statistical Discrepancy (P)", and "Gross state
    product: Current prices". NSW check: Σ industry GVA 843,190 + taxes 62,246 + discrepancy 1,991 = GSP 907,428.
  - Top-bar Gold = Australia GDP current prices (2025–26).
- Caveats: series IDs differ per state (NSW agriculture A2714247L), so match the description text. Current prices, not
  chain volume. Latest year is revised in later releases.
- Verified on 2026-12-01: release page; downloaded 5220001 and 5220002 (HTTP 200) and read headers and the 2025–26 values
  quoted; HEAD 200 for 5220003–5220009 and the all-series zip.

### Method: city GDP estimate (Gold, ≈)  (replaces: bea_gdp county → metro sum)
Australia publishes no official city GDP, so city Gold is an **estimate, always shown with ≈**, built only from the two
official inputs above. Almanac text: "≈ City GDP: official 2025–26 Gross State Product by industry (ABS State Accounts),
shared among the state's places of work in proportion to Census 2021 jobs in each industry (ABS Working Population
Profile)."

1. For each state s and ANZSIC division i (A–S, 19 divisions): `GVA[s,i]` = industry GVA, current prices, latest year.
2. Place-of-work jobs `J[a,i]` for every SA2 a from WPP W09 (`<div>_Tot_P`). Industry mapping is one-to-one by ANZSIC
   division (AgFF→A, Min→B, Mnf→C, EGWWS→D, Const→E, WST→F, RetT→G, AcFd→H, TPW→I, IMT→J, FinIns→K, RHRE→L, ProSTS→M,
   AdSup→N, PubAS→O, EdTrn→P, HC_SA→Q, ArtsR→R, OthSvs→S). `Inad_des_P` and `Industry_of_em_NS_P` are dropped.
3. State denominator `J[s,i]` = Σ over SA2s located in state s (exclude the x9499 and x9799 pseudo rows). Dropping the
   pseudo rows and the not-stated industry spreads their output pro rata over located workers.
4. City c (all its SA2s, grouped by state for the three cross-border SUAs):
   `GVA_ind[c] = Σ_s Σ_i GVA[s,i] × J[c∩s,i] / J[s,i]`.
5. **Ownership of dwellings** (imputed rent; no jobs): share by population where people live,
   `GVA_dw[c] = Σ_s GVA_dw[s] × ERP2025[c∩s] / ERP2025[s]`, using SA2 ERP (`32180DS0003`, Table 1) aggregated to the city.
6. **Taxes less subsidies on products + statistical discrepancy**: pro rata to the city's industry + dwellings GVA,
   `GDP[c] = (GVA_ind[c] + GVA_dw[c]) × GSP[s] / Σ_i,dw GVA[s]` (per state part, then summed).
7. **Remainder outside cities**: `GSP[s] − Σ_c∈s GDP[c]` is the rest of the state (rural areas, mines, towns under 30k).
   It is not a city and is not shown on the map, but the pipeline must check that cities + remainder = GSP for every
   state (to rounding) and may show "≈ X% of <state> GSP is produced outside its cities" in the state panel. The state
   panel's own GDP is the official GSP (no ≈).
8. For capitals use the GCCSA's SA2s (same method; cross-check against the WPP GCCSA pack). ACT: 8ACTE covers the whole
   territory, so Canberra ≈ ACT GSP.
- Caveats (Almanac): assumes equal output per worker within each state-industry (so it understates high-productivity CBDs
  and mining hubs with head offices elsewhere, and overstates low-productivity areas); jobs are from August 2021 but GSP
  is 2025–26 (structure held fixed); place of work during lockdown (UNVERIFIED coding); FIFO mining output is credited to
  the mine site's SA2 (mostly outside cities), which is correct for GVA by location. Central Coast must not be summed with
  Greater Sydney if both are kept.
- Rejected alternatives: ATO/ABS personal income (measures residents' income, not output); SGS/REMPLAN-style regional
  GRP (proprietary/licensed models); employment by residence (G54) instead of place of work (misplaces commuters).

### rdh_rent_affordability  (replaces: acs_1yr rent burden [B25070-style "rent ≥30% of income"])
- Publisher / dataset / vintage: Regional Data Hub, Department of Infrastructure, Transport, Regional Development,
  Communications, Sport and the Arts, *Census Mortgage and Rent Affordability Indicators for LGAs and SA2s*, resource
  "2021 MAID & RAID by HIED" (ABS Census 2021 data extracted from TableBuilder; last updated 13 Oct 2023).
- Direct download URL(s): `https://aueprod01ckanstg.blob.core.windows.net/public-catalogue/0d55c321-e301-457f-aac0-19a04edf7fff/2021%20MAID%20RAID%20x%20HIED.csv`
  (dataset page: `https://catalogue.data.infrastructure.gov.au/dataset/rdh-census-housing-affordability-data-for-lgas-and-sa2s-mortgage-and-rent-affordability-indicators`).
  The host is an Azure blob behind a CKAN catalogue; the URL may change if the catalogue is rebuilt.
- Format & approx size: CSV, 6.4 MB, 36,348 rows. **Line 1 is a free-text perturbation note; the header is line 2.**
  Columns: `CENSUS_YEAR`, `GEOGRAPHY_LEVEL` (`SA2 2021` 29,556 rows, `LGA 2021`, `STATE 2021`, `AUS 2021`),
  `GEOGRAPHY_CODE_2021`, `GEOGRAPHY_NAME_2021`, `Affordability_Indicator` (MAID / RAID),
  `Affordability_Indicator_Category`, household-income bands …, `Total`.
- Licence: "Creative Commons Attribution" (version not stated on the page; **UNVERIFIED** whether 4.0). Author listed as
  "Australian Bureau of Statistics (ABS) and Regional Data Hub". Proposed attribution: `Based on ABS Census 2021 data, via the Regional Data Hub (Department of Infrastructure, Transport, Regional Development, Communications, Sport and the Arts), CC BY.`
- Geography: SA2 2021, LGA 2021, STE, AUS. **Not** GCCSA/SUA: aggregate SA2 counts with the ASGS allocation files.
- Fields → concept: rent burden = Σ `Total` for category "Households where rent payments are more than 30% of household
  income" ÷ Σ `Total` for "Total renting households" (or ÷ (≤30% + >30%) to exclude "Unable to determine (RAID)"; pick
  one and say which: QuickStats uses all renting households as the base).
- Caveats: ABS RAID is **> 30%**, not ≥ 30% as in the US measure; it uses imputed household income and ABS says it may
  overstate stress. Aggregating perturbed SA2 cells adds small noise.
- Verified on 2026-12-01: HEAD 200 (`text/csv`, 6,409,235 bytes, Last-Modified 27 Sep 2023); downloaded and parsed; the
  Greater Sydney SA2 aggregate gives 232,050 renting households > 30% and 657,496 renting households, vs QuickStats
  1GSYD 231,957 (35.3%) of 657,321 → agrees within perturbation.
- Fallback: QuickStats HTML (`https://abs.gov.au/census/find-census-data/quickstats/2021/<code>`, e.g. `1GSYD`) shows
  the same RAID/MAID lines but has no CSV; scraping it is fragile.

### abs_labour_force  (replaces: acs_1yr unemployment for the top bar and states)
- Publisher / dataset / vintage: ABS, *Labour Force, Australia*, October 2026 (cat. 6202.0), released 19 Nov 2026. Monthly.
- Direct download URL(s):
  - Table 1 (Australia): `https://www.abs.gov.au/statistics/labour/employment-and-unemployment/labour-force-australia/oct-2026/62020001.xlsx` (775 KB)
  - Table 10 (states and territories): `https://www.abs.gov.au/statistics/labour/employment-and-unemployment/labour-force-australia/oct-2026/62020010.xlsx` (4.9 MB)
  - Month is in the path; discover from `.../labour-force-australia/latest-release`.
- Licence: CC BY 4.0 (ABS).
- Fields: "Unemployment rate ; Persons" Seasonally Adjusted, Australia `A84423050A` (Oct 2026 = 4.86%); states in Table 10
  `Data2` (NSW `A84423270C`, Vic `A84423354L`, Qld `A84423284T`, SA `A84423368A`, WA `A84423326C`, Tas `A84423298F`).
  **NT and ACT have no seasonally adjusted series**, only Trend (NT `A84424012F`, ACT `A84423984F`) and Original.
- **Recommendation:**
  - Top bar: Labour Force, seasonally adjusted Australia rate, labelled with its month ("Unemployment 4.9% · LFS Oct 2026").
    It is current, official and is the measure Australians know; Census 2021 is five years old and taken in lockdown.
  - State panel: Labour Force **Trend** for all eight (one consistent series type, since NT/ACT have no seasonally adjusted
    series), labelled with the month.
  - City panels: Census 2021 G43 (Labour Force has no SUA estimates), compared with the Census 2021 Australia figure from
    the AUS GCP pack, never with the LFS rate. usaciv likewise compares like-for-like ACS figures.
- Caveats: LFS is a sample survey; Census and LFS rates differ in method and must not be mixed in one comparison.
- Verified on 2026-12-01: release page; downloaded both tables (HTTP 200) and read the series above.

### abs_dwelling_prices  (replaces: acs_1yr / acs_5yr home value B25077)
- What exists free: the Census has **no home value question** (only mortgage repayments, G02/G38, and rent). Free,
  official price data exist only for states and capital city vs rest of state:
  ABS *Total Value of Dwellings*, September Quarter 2026 (cat. 6432.0), released 1 Dec 2026 (estimates preliminary).
- Direct download URL(s):
  - Table 1 (mean price, states): `https://www.abs.gov.au/statistics/economy/price-indexes-and-inflation/total-value-dwellings/sep-quarter-2026/643201.xlsx`
  - Table 2 (median price and transfers, capital city / rest of state): `https://www.abs.gov.au/statistics/economy/price-indexes-and-inflation/total-value-dwellings/sep-quarter-2026/643202.xlsx`
- Licence: CC BY 4.0 (ABS).
- Fields: Table 1 "Mean price of residential dwellings ; <State>" ($'000; e.g. NSW `A83728607L`, Australia `A83728647F`).
  Table 2 "Median Price of Established House Transfers (Unstratified) ; <Sydney|Rest of NSW|Melbourne|…|Canberra>"
  ($'000; e.g. Sydney `A83728545T`) and "Median Price of Attached Dwelling Transfers (Unstratified) ; …".
- **Recommended policy (real data only):**
  - Capitals (GCCSA): `home_value` = Table 2 median established-house transfer price, labelled exactly that, with its
    quarter. Official, not ≈.
  - States: Table 1 mean dwelling price, labelled "mean" (not median).
  - Non-capital SUAs: `home_value = null` ("no official figure"). Do not use the "Rest of <state>" median for a city, and do
    not derive a value from mortgage repayments.
  - Show Census `Median_mortgage_repay_monthly` as its own housing line everywhere, never as "home value".
  - State Valuer-General sales data could fill SUAs later but differ by state in format and licence (not checked).
- Caveats: Table 2's latest quarter may lag or be revised. Census 2021 (rent, mortgage) and 2026 prices are different
  vintages; label both.
- Verified on 2026-12-01: release page; downloaded both tables (HTTP 200) and read the series descriptions and IDs above.

### M1 field → source summary

| M1 field | City (GCCSA / SUA) | State | Top bar (Australia) |
|---|---|---|---|
| population, pop_series, growth | `abs_erp_regional` (DS0003 T4 / DS0004 T2) | DS0003 T5 | DS0003 T5 Total Australia |
| median age, % degree (25+), % born abroad | GCP G02, G49B+G01, G01 | GCP STE pack | GCP AUS pack (comparison bars) |
| occupation, generations, commute, education, origins | G60B, G04A/B, G62, G49B, G09 (+G08) | same, STE | same, AUS (comparison) |
| employed | G43 | G43 (STE) | — |
| unemployment | G43 `Percent_Unem_loyment_P` (vs Census AUS) | LFS Table 10 Trend | LFS Table 1 SA |
| median household income, median rent, mortgage | G02 | G02 (STE) | — |
| rent burden | `rdh_rent_affordability` (SA2 → city) | same, STATE rows | — |
| home value | capitals: 6432.0 T2 median house; SUAs: null | 6432.0 T1 mean | — |
| Food / Production / Science / Culture | G54 by residence | G54 (STE) | G54 (AUS) |
| Gold | ≈ city GDP method | 5220.0 GSP (official) | 5220.0 Australia GDP |

---

## M2: SA2 lenses, hex tooltips, City View member-SA2 table, Almanac Lenses/Sources (checked 2026-12-01)

Reuses, without repeating: `abs_sa2_2021`, `abs_lga_2021`, `abs_census_gcp_2021`, `abs_erp_regional`, `abs_m1_city_set`
(SA2 allocation), `dea_land_cover`, `rdh_rent_affordability`, `abs_dwelling_prices`. Everything below is SA2 2021
(ASGS Edition 3) unless it says LGA. Attribution for all `abs_*` data as in the common and M1 notes.

### M2 notes that apply to every lens
- **Vintages.** Census lenses = Census 2021 (10 Aug 2021); SEIFA = 2021 (released 27 Apr 2023, built from Census 2021);
  residents/density = ERP 30 June 2025 (preliminary); disasters = DRFA activations Sept 2017 – June 2026; land = DEA 2025
  (2021–2025 majority rule). Show each lens's vintage in its description and the Almanac.
- **SA2 rows.** The GCP SA2 pack has **2,472 rows**: 2,454 real SA2s + 18 pseudo-SA2s (`x9499` No usual address,
  `x9799` Migratory - Offshore - Shipping, one each per state/territory 1–8 plus 9). There is no `ZZZZZZZZZ` row in the
  DataPack (it is in the boundary service). ERP Table 1 has the 2,454 real SA2s only. Pseudo-SA2s have no geometry:
  drop them before any hex work. STE 9 SA2s (Christmas Is., Cocos, Norfolk) fall outside the map; Jervis Bay 901031003
  is on the map.
- **Medians of 0 mean "not available", not zero.** In G02, a median of 0 appears for SA2s with no or very few people
  (e.g. `Median_age_persons` 0 in 38 SA2s, 8 of them with ≥ 100 people; `Median_tot_hhd_inc_weekly` 58 / 9;
  `Median_rent_weekly` 80 / 11; `Median_mortgage_repay_monthly` 111 / 24). The pipeline must turn 0 into `null`.
- **Small SA2s and perturbation.** 40 SA2s have Census population 0, 77 have 1–99, 143 have < 1,000. Every cell is
  perturbed, so ratios in tiny SA2s are noise. Recommendation: an SA2's ratio lens value is `null` when its denominator
  is < 20 (persons/dwellings), and the z-score reference set for Wellbeing uses SA2s with ≥ 100 stated persons. These
  SA2s carry almost no population weight in a hex, so hex values barely move.
- **Ratios are computed per SA2 from counts; medians are taken as published** (never recomputed). Hex value = the
  population-weighted mean of the SA2 values in the hex (as usaciv does for counties); for medians this is an
  approximation and the description must say so (usaciv already does for median age).

### Method: SA2 → hex (residents, density, all SA2 lenses)
- **What `abs_sa2_2021` gives.** `SA2_GEN` polygons (GeoJSON, paged, ~2.7 MB) with `sa2_code_2021`, `state_code_2021`,
  `area_albers_sqkm`: enough for point-in-polygon at the 7 sample points of each hex (`world.py` `county_samples`).
- **What it does not give, and must be added.** Australian SA2s are tiny next to a 50 km hex: the hex is about
  1,624 km², but the median SA2 is **12 km²**, 1,676 SA2s are under 50 km² and 1,974 under 200 km² (from
  `SA2_2021_AUST.xlsx` `AREA_ALBERS_SQKM`). Most SA2s, which hold most of the population, will be hit by **no** sample
  point. usaciv's rule covers this (unsampled county → the hex holding its centre point), so the pipeline needs one
  point per SA2: **`SA2_PT`**, layer 2 of the same service,
  `https://geo.abs.gov.au/arcgis/rest/services/ASGS2021/SA2/MapServer/2/query?where=1%3D1&outFields=sa2_code_2021,sa2_name_2021,state_code_2021&outSR=4326&orderByFields=sa2_code_2021&resultOffset={0,2000}&resultRecordCount=2000&f=geojson`
  (MultiPoint; count 2,473; e.g. 117031645 Sydney (South) - Haymarket = 151.2057, −33.8771). Whether ABS `_PT` points
  are centroids (which can fall outside a crescent-shaped polygon) or label points is **UNVERIFIED**; at 50 km hexes it
  only matters for coastal SA2s whose point lands on water, which usaciv already handles (`nearest_land`).
- **Weighting.** usaciv's "area-share" weighting is really the share of an area's sample-point hits in each hex, and that
  is what we keep: an SA2 hit by k of its n total hits puts k/n of its people in that hex; an unhit SA2 puts all of
  them in the hex holding its `SA2_PT` point. No polygon clipping is needed (true area shares would need it, which is
  not stdlib-friendly). Population for this spreading: **ERP 30 June 2025** by SA2 (`abs_erp_regional`, DS0003
  `Table 1`, column `AI`), so hex residents add up to the national ERP and match M1's city and top-bar population.
- **Density (decision).** Hex lens: hex residents (ERP 2025) ÷ the hex's land area, exactly as usaciv; log scale.
  City View member-SA2 table and SA2 tooltips: ERP 2025 ÷ `area_albers_sqkm` (total area including inland water; say
  so). Not Census: Census 2021 counts usual residents on one night, four years older and below ERP (no undercount
  adjustment). Census `Tot_P_P` is used only as a denominator inside Census ratios. 34 SA2s have ERP 0 in 2025 (real
  zeros: parks, industrial, airports).
- **LGA-only lens (Disasters).** Each SA2 takes its LGA's value, then the hex value is the usual population-weighted
  mean. SA2s are not nested in LGAs; two ways to get SA2 → LGA, both on ABS files that resolve:
  - simple (recommended for v1): the LGA polygon (`abs_lga_2021` `LGA_GEN`) containing the SA2's `SA2_PT` point;
  - exact (optional): population weights from Mesh Blocks, joining `MB_2021_AUST.xlsx` (MB → SA2; 35.3 MB),
    `LGA_2021_AUST.xlsx` (MB → LGA; 20.0 MB), both under
    `https://www.abs.gov.au/statistics/standards/australian-statistical-geography-standard-asgs/edition-3-july-2021-june-2026/access-and-downloads/allocation-files/`,
    and Census MB persons from `https://www.abs.gov.au/census/guide-census-data/mesh-block-counts/2021/Mesh%20Block%20Counts%2C%202021.xlsx`
    (15.1 MB). HEAD 200 for all three; their sheet/column names are **UNVERIFIED** (not opened). The ABS publishes no
    SA2 → LGA correspondence CSV on its correspondences page (checked; only year-to-year ones).

### abs_census_gcp_2021, SA2 pack  (replaces: acs_5yr [county lenses])
Extends the M1 entry `abs_census_gcp_2021`; same licence and attribution.
- Download: `https://www.abs.gov.au/census/find-census-data/datapacks/download/2021_GCP_SA2_for_AUS_short-header.zip`.
  **One zip, 42,290,679 bytes (42.3 MB)**, 111 MB unzipped: folder `2021 Census GCP Statistical Area 2 for AUS/` with
  119 CSVs (`2021Census_<Gxx[A-H]>_AUST_SA2.csv`), plus `Metadata/Metadata_2021_GCP_DataPack_R1_R2.xlsx` and `Readme/`.
  Key column `SA2_CODE_2021` (9-digit string) in every file. **The WPP pack is not needed for M2** (commute is by
  place of residence, G62); it stays an M1/M3 input.
- Tables and columns used by M2 (all read from the SA2 CSV headers; descriptions from the metadata cell descriptors):

| Lens | Table | Numerator | Denominator | National 2021 (SA2 sum) |
|---|---|---|---|---|
| Median age | G02 | `Median_age_persons` | (median) | — |
| Born abroad | G01 | `Birthplace_Elsewhere_P` | `Birthplace_Australia_P` + `Birthplace_Elsewhere_P` (excludes not stated) | 29.3% |
| Veterans | **G22** "Australian Defence Force Service by Age by Sex" (persons 15+) | `P_Prev_ADF_Ncs_Tot` ("Previously served in the ADF, not currently serving") | `P_Tot_Tot` − `P_NS_Tot` | 2.54% |
| Income | G02 | `Median_tot_hhd_inc_weekly` ($/week) | (median) | — |
| Rent (home value proxy) | G02 | `Median_rent_weekly` ($/week) | (median) | — |
| Degrees (25+) | G49B (+ G49A for one cell) | (`P_BachDeg_Total` − `P_BachDeg_15_24`) + (`P_GradDip_and_GradCert_Total` − `P_GradDip_and_GradCert_15_24`) + (`P_PGrad_Deg_Total` − G49A `P_PGrad_Deg_15_24`) | G01 `Age_25_34_yr_P` + `Age_35_44_yr_P` + `Age_45_54_yr_P` + `Age_55_64_yr_P` + `Age_65_74_yr_P` + `Age_75_84_yr_P` + `Age_85ov_P` | — |
| Commute (public transport) | G62 | `One_method_Train_P` + `One_method_Bus_P` + `One_method_Ferry_P` + `One_met_Tram_or_lt_rail_P` + `Two_methods_Train_Tot_P` + `Two_methods_Bus_Tot_P` + `Three_meth_Tr_2_oth_meth_P` + `Three_met_Bs_2_ot_met_ex_tr_P` | `Tot_P` − `Worked_home_P` − `Did_not_go_to_work_P` − `Method_travel_to_work_ns_P` (people who travelled) | 6.7% |
| Homeowners | G37 | `O_OR_Total` + `O_MTG_Total` | `Total_Total` − `Ten_type_NS_Total` (occupied private dwellings) | 66.9% |
| Wellbeing | G19A/B/C, G20A/B | see recipe below | | |
| Faith | G14 | `Tot_P` − `SB_OSB_NRA_Tot_P` − `Religious_affiliation_ns_P` | `Tot_P` − `Religious_affiliation_ns_P` | 58.1 per 100 |
| Largest tradition | G14 | see categories below | | |

- Checks done on the SA2 pack: G62 `Tot_P` = one + two + three methods + worked at home + did not go + not stated
  (national 12,049,439 vs 12,049,100, perturbation); `Two_methods_Tot_two_methods_P` = Train_Tot + Bus_Tot +
  `Two_methds_Othr_two_methds_P` (so the PT numerator double-counts nothing; the 67,675 "other two methods" may include
  tram/ferry + car pairs and are left out: a small undercount). G22 `P_Tot_ADF_ev_ser_Tot` ≠ Regular + Reserves +
  Previously in 892 SA2s because the service categories can overlap and each cell is perturbed: use the "previously
  served" column directly, never a difference. G14 parts sum to `Tot_P` within perturbation (Haymarket 19,946 vs 19,935).
- **Veterans caveats (Almanac):** the ADF service question was new in 2021; universe is persons **15+** (US: civilians
  18+); "previously served" includes people who served briefly or in the Reserves only; current serving members are
  excluded, like the US civilian-veteran definition.
- **Degrees caveat:** G49 counts only people with a stated non-school qualification; people whose level was not stated
  are in the denominator (slight understatement, same as M1).
- **Commute (decision; not travel time).** The 2021 Census did not ask travel time. The only distance measure (DTWP,
  road distance to work) is in TableBuilder only (login), so it is not scriptable; the ABS 2016 commuting-distance data
  cubes have no 2021 edition (searched). The lens is therefore **"Commute: share of people who travelled to work using
  public transport"** (any train, bus, ferry or tram/light-rail leg), `pct`, `higher_is: neutral`. It is a fair
  "how people get to work" stand-in, not the US "mean minutes": the name/unit must say so. **Lockdown caveat (required
  note):** Census night fell in the Sydney and Melbourne lockdowns, so public transport use there is far below normal;
  the denominator excludes people who worked at home or did not go to work, but the remaining travellers skew to
  essential workers. Alternative if preferred: car share (`One_method_Car_as_driver_P` + `One_method_Car_as_passenger_P`
  over the same denominator; 84.7% nationally), which is nearly flat (≈ 90%+) outside the capitals.
- **Wellbeing recipe (proposal; replaces CDC PLACES).** Census 2021 asked, for the first time, which long-term health
  conditions a doctor or nurse had diagnosed. Two age-standardised SA2 shares, using the nine G19/G20 age bands
  `0_14, 15_24, 25_34, 35_44, 45_54, 55_64, 65_74, 75_84, 85_over` and Australian weights `w_a` = national stated
  persons in band a ÷ all stated persons:
  - `m` = Σ_a w_a × G19 `P_Mental_health_cond_<a>` ÷ (G20B `P_Tot_<a>` − G20A `P_cond_NS_<a>`) ("mental health condition
    including depression or anxiety");
  - `c` = Σ_a w_a × G20A `P_1m_cond_Tot_<a>` ÷ (same denominator) ("one or more of the selected long-term conditions").
  - Index = 100 − 10 × mean(z(m), z(c)), z against the unweighted mean ± SD of SA2s with ≥ 100 stated persons (print the
    values in `description`, as usaciv does); `float`, unit "index (100 = average SA2)", `higher_is: good`, null below 20
    stated persons. Use G20 totals as the denominator, not G19 `P_Tot_*`, because G19 counts responses (a person with
    two conditions appears twice). Test run over the 2,337 SA2s with ≥ 500 stated persons: `m` 2nd/50th/98th percentile
    4.0% / 9.7% / 16.3%; `c` 21.7% / 30.7% / 40.5%.
  - Caveats (required `note`): counts **diagnosed** conditions, self-reported, so it also reflects access to doctors;
    it is not a happiness or life-satisfaction survey. Age-standardising removes the effect of older populations.
  - Rejected alternative: PHIDU Social Health Atlas modelled estimates (psychological distress, self-assessed health),
    which are closer to PLACES but are by Population Health Area (SA2 aggregates) and licensed **CC BY-NC-SA 3.0 AU**
    (non-commercial, share-alike; per PHIDU's site via search, not opened). Needs a human licence decision; not used.
- **Faith caveats (required `note`):** self-reported religious affiliation of residents (optional question; not stated
  excluded from the base), **not** congregation adherent counts like the US Religion Census, so values never exceed 100
  and "No religion" is a real answer. Unit "affiliated per 100 residents who answered".
- **Largest tradition (categorical; decision needed between two options):**
  - **Option A (recommended; follows the user's example list):** 8 categories in this order:
    `christianity` (`Christianity_Tot_P`), `no_religion` (`SB_OSB_NRA_Tot_P`: secular beliefs, other spiritual beliefs and
    no religious affiliation), `islam` (`Islam_P`), `hinduism` (`Hinduism_P`), `buddhism` (`Buddhism_P`), `judaism`
    (`Judaism_P`), `sikhism` (`Othr_Rel_Sikhism_P`), `other_religion` (`Othr_Rel_Aust_Abor_Trad_Rel_P` +
    `Othr_Reln_Other_reln_groups_P`). Not stated is ignored. SA2 pluralities (SA2s with ≥ 100 people): Christianity 1,358,
    No religion 964, Islam 19, Hinduism 8, Judaism 3, Buddhism 3; Sikhism and Other win none at SA2 level (they are kept
    so the legend is complete; `check` allows unused categories).
  - Option B (closer to usaciv's adherents-only method, which splits Christianity): plurality among the **affiliated
    only** (No religion left to the Faith lens) with `catholic`, `anglican`, `uniting`, `orthodox` (Eastern + Oriental +
    Assyrian Apostolic), `other_christian` (rest of `Christianity_Tot_P`), then the same non-Christian categories.
    SA2 pluralities: Catholic 1,910, Anglican 225, other Christian 125, Islam 41, Hinduism 26, Buddhism 10, Uniting 10,
    Judaism 5, Orthodox 2, Sikhism 1. (A denominational split that keeps No religion as a category is not useful:
    No religion then wins 2,062 of the 2,355 SA2s with ≥ 100 people.)
  - Hex value: as usaciv, sum each category's counts over the SA2s × their share in the hex, take the largest. **Ties:**
    the first category in the order above wins (deterministic); with fractional sums ties occur only at 0, which gives
    `null` (no stated religion data). One exact tie occurred among the 2,355 SA2s with ≥ 100 people under the split-with-No-religion
    variant, none under A or B.
- Verified on 2026-12-01: downloaded the SA2 zip (HTTP 200, size above) to the session scratchpad, listed all 119
  CSVs, read every header quoted above, the table list and the cell descriptors for `P_Prev_ADF_Ncs_Tot`,
  `P_Tot_ADF_ev_ser_Tot`, `P_NS_Tot`, `SB_OSB_NRA_Tot_P`, `P_Mental_health_cond_Tot`, `P_1m_cond_Tot_Tot`,
  `P_PGrad_Deg_15_24` (G49A), `Ten_type_NS_Total`, and computed the national figures and pluralities shown.

### abs_seifa_2021_sa2  (replaces: acs_5yr poverty B17001 for the Poverty lens)
- Publisher / dataset / vintage: ABS, *Socio-Economic Indexes for Areas (SEIFA), Australia, 2021*, released 27 April
  2023, from Census 2021. Index of Relative Socio-economic Disadvantage (**IRSD**).
- Direct download URL:
  `https://www.abs.gov.au/statistics/people/people-and-communities/socio-economic-indexes-areas-seifa-australia/2021/Statistical%20Area%20Level%202%2C%20Indexes%2C%20SEIFA%202021.xlsx`
  (all geographies: `.../2021/Index-data-cubes-all.zip`, 33.1 MB, not needed).
- Format & approx size: XLSX, 1,316,059 bytes. Sheets `Contents`, `Table 1` (summary), **`Table 2` (IRSD)**, `Table 3`
  (IRSAD), `Table 4` (IER), `Table 5` (IEO), `Table 6` (excluded areas), `Explanatory Notes`.
- `Table 2` layout: header row 6, data rows 7–2359 (**2,353 scored SA2s**), footer © row. Columns:
  `A` SA2 9-digit code, `B` SA2 name, `C` usual resident population, **`D` Score**, `F` rank within Australia,
  **`G` decile within Australia** (1 = most disadvantaged), `H` percentile within Australia, `J` state abbreviation,
  `K`/`L`/`M` rank/decile/percentile within state (`NA` for Other Territories), `N`/`O` minimum/maximum SA1 score in
  the SA2, `P` % of usual residents without an SA1-level score. Score range 448.1–1,171.0 (standardised to mean 1000,
  SD 100 over SA1s).
- `Table 6`: **119 SA2s with no score** (header row 6): the 18 pseudo-SA2s plus 101 real SA2s, nearly all with ~0
  people (parks, reservoirs, industrial, ports). Exceptions with residents: Acton (ACT, ANU campus) 2,848; Hume (ACT)
  395; Brisbane Airport 125. 2,353 + 119 = 2,472 = the DataPack row count.
- Licence: CC BY 4.0 (ABS).
- Fields → concept: lens **"Disadvantage (IRSD)"** in the Poverty slot: SA2 value = `D` score; hex = population-weighted
  mean of SA2 scores (ABS note 12 allows population-weighting from SA1 scores; averaging SA2 scores is an approximation:
  say so). Format `float` (score, no unit), linear, **`higher_is: good`** (a higher score means less disadvantage), so
  the ramp must run dark = low score. City View member-SA2 table and tooltips: show the score and the national decile `G`.
- Caveats (required `note`): an **area** index, not a share of people in poverty (Australia has no official poverty
  line); it ranks areas and is not a measure of individuals; deciles are of SA2s (not population-weighted); null for the
  101 unscored real SA2s; column `P` flags SA2s whose score rests on part of the population.
- Verified on 2026-12-01: release page (file list), downloaded the SA2 cube (HTTP 200), read Contents, Table 2 header and
  first/last rows (101021007 Braidwood: pop 4,343, score 1024.29, decile 6), Table 6 and the Explanatory Notes.

### nema_drfa_activations  (replaces: openfema [disaster declarations] for the Disasters lens)
- Publisher / dataset / vintage: National Emergency Management Agency (NEMA), *DRFA Activation History by LGA*
  (data.gov.au), resource `drfa_activation_history_by_location_2026_August_11`, modified 11 Aug 2026.
- Direct download URL(s):
  - Current file: `https://data.gov.au/data/dataset/10ba7303-e3af-41b4-98b5-e04db77caea8/resource/ada7908b-afe6-48f3-966b-789aa26c1391/download/drfa_activation_history_by_location_2026_august_11.csv`
  - **The file name carries its date and changes with each update**, so the source should discover it through the CKAN
    API: `https://data.gov.au/data/api/3/action/package_show?id=drfa-activation-history-by-lga` → `result.resources[0].url`
    (checked, returns JSON with the URL above). Landing page: `https://www.data.gov.au/data/dataset/drfa-activation-history-by-lga`.
- Format & approx size: CSV, 367,919 bytes, 2,475 rows. Columns: `Location_Name`, `Location_Type` (`LGA` 2,305 rows, `SAL`
  170), `Location_code`, `STATE` (full name), `event_name`, `agrn` (Australian Government Reference Number), `cat_A`,
  `cat_B`, `cat_C`, `cat_D` (0/1), `highest_drfa_category_group` (`A/B`, `C/D`, `unknown`), `AGDRP`, `DRA` (0/1),
  `hazard_type`, `disaster_start_date` (ISO date).
- Licence: **Creative Commons Attribution 2.5 Australia (CC BY 2.5 AU)** (data.gov.au listing). Attribution: `Source:
  National Emergency Management Agency, DRFA Activation History by LGA (data.gov.au), CC BY 2.5 AU.`
- Geography: **LGA, ASGS 2021 codes**: all 443 distinct LGA codes match `abs_lga_2021` (0 missing; one spelling
  difference, 40250 Anangu Pitjantjatjara Yankunytjatjara). `SAL` rows are Victorian suburbs listed for AGDRP payments
  only; every event with SAL rows also has LGA rows, so ignore SAL rows.
- Fields → concept: per LGA, **number of distinct `agrn` activations** (no duplicate LGA×AGRN pairs found), excluding
  rows with an empty `hazard_type` (one non-natural event: AGRN 1240, Bondi terrorist attack, Dec 2025). Hazards present:
  flood 1,180 rows, storm 645, bushfire 299, cyclone 259, combinations, storm surge 22, earthquake 4, tornado 2.
  443 of 566 LGAs have ≥ 1 activation (median 4, max 21: Baw Baw; then Yarra Ranges 18, Mid-Coast, East Gippsland,
  Wellington 16); the other 123 are real zeros for the period. LGA → SA2 → hex: see "Method: SA2 → hex" above; hex value
  rounded to a whole number, `int`, `higher_is: bad`, like usaciv.
- Caveats (required `note`):
  - **Period is Sept 2017 – June 2026, not "since 2000".** Despite the description "2006 to current", the earliest
    `disaster_start_date` is 2017-09-08 (rows by year: 2017 3, 2018 21, 2019 16, 2020 107, 2021 442, 2022 584, 2023 299,
    2024 344, 2025 481, 2026 178). The DRFA replaced the NDRRA in Nov 2018; NDRRA-era (2006–2018) activations by LGA
    are not in any machine-readable public file found (see rejected list). Label the lens "DRFA activations since 2017".
  - An activation is an administrative cost-sharing decision by a state with the Commonwealth, not a measure of damage
    (same as the FEMA caveat); state practice differs (NSW, Qld and Vic. activate far more often).
  - Fewer than 9 years of events, so counts are low and lumpy (a single 2022 flood season dominates NSW/Qld).
- Verified on 2026-12-01: CKAN `package_show` (title, licence, resource), downloaded the CSV (HTTP 200, `text/csv`), parsed
  every row; matched codes against the `abs_lga_2021` attribute query (566 LGAs).

### Land lenses (Forest, Farmland, Built-up)  (replaces: nlcd land lenses)
- Source: `dea_land_cover` via the per-hex shares already in `world.json` `pct` (keys `forest`, `crop`, `grass`, `shrub`,
  `wetland`, `developed`; checked in the current `web/data/world.json` and `AU_PCT` in `pipeline/build/world.py`). No new
  download.
- Forest = `pct.forest` (DEA level 4 codes 27, 28, 29: woody cover ≥ 15%, so it **includes open savanna woodland**; say so).
  Farmland = `pct.crop` (cultivated terrestrial vegetation incl. plantations and orchards). Built-up = `pct.developed`
  (artificial surface, code 93). All `pct`, `higher_is: neutral`, vintage DEA 2025 (cultivated/natural by 2021–2025 majority).
- Caveat (required `note` on Farmland): DEA cannot see grazing on native vegetation or sown pasture, which is most of
  Australia's agricultural land, so **"Farmland" here means cropland and plantations only**; rename it "Cropland" or
  keep the name with the note. ABARES land use (`abares_land_use`, still **UNVERIFIED**) would be needed for grazing.

### M2 lens summary

| Group | Lens (id) | AU measure | Source → table/columns | Format, scale | Status |
|---|---|---|---|---|---|
| People | Population (`density`) | residents per km² | ERP 2025 SA2 (DS0003 T1 col AI) spread to hexes ÷ hex land km² | int, log | OK |
| People | Median age (`age`) | median age | GCP G02 `Median_age_persons` | years, linear | OK |
| People | Born abroad (`foreign_born`) | share born overseas | G01 `Birthplace_Elsewhere_P` / (Aus + Elsewhere) | pct | OK |
| People | Veterans (`veterans`) | share of 15+ who previously served in the ADF | G22 `P_Prev_ADF_Ncs_Tot` / (`P_Tot_Tot` − `P_NS_Tot`) | pct | OK |
| Prosperity | Income (`income`) | median household income, $/week | G02 `Median_tot_hhd_inc_weekly` | usd ($/week), linear | OK |
| Prosperity | Rent (`rent`, in the Home value slot) | median weekly rent (housing-cost proxy, not home value) | G02 `Median_rent_weekly` | usd ($/week), log | OK (proxy, labelled) |
| Prosperity | Disadvantage (`poverty`) | SEIFA 2021 IRSD score (decile in tooltips) | `abs_seifa_2021_sa2` Table 2 col D (G decile) | float, linear, higher = better | OK |
| Knowledge | Degrees (`bachelors`) | share of 25+ with bachelor or higher | G49B/G49A ÷ G01 25+ | pct | OK |
| Knowledge | Broadband | — | — | — | **dropped** |
| Daily life | Commute (`commute`) | share of travelling workers using public transport | G62 (see table) | pct | OK (not travel time; lockdown note) |
| Daily life | Homeowners (`homeownership`) | owner-occupied share | G37 (`O_OR_Total` + `O_MTG_Total`) / (`Total_Total` − `Ten_type_NS_Total`) | pct | OK |
| Daily life | Uninsured | — | — | — | **dropped** |
| Daily life | Wellbeing (`amenities`) | age-standardised diagnosed mental-health and long-term-condition index | G19, G20 (recipe above) | float index, linear | OK (recipe is a proposal) |
| Faith | Faith (`faith`) | affiliated per 100 who answered | G14 | float, linear, domain [0, 100] | OK |
| Faith | Largest tradition (`faith_tradition`) | plurality religion | G14 (Option A or B) | category | OK (option needs a pick) |
| Hazards | Disasters (`disasters`) | DRFA activations since Sept 2017 | `nema_drfa_activations` (LGA) | int, linear | OK (shorter window) |
| Land | Forest / Farmland / Built-up | DEA land-cover shares | `world.json` `pct` | pct | OK |

17 lenses. **Dropped, with reasons:**
- **Broadband:** the 2021 Census dropped the internet question (last asked 2016, ASGS 2016 SA2s, ten years old). The only
  current SA2 source found, the Department of Infrastructure's *Digital Connectivity Indicators* (ArcGIS
  `spatial.infrastructure.gov.au/.../Com_BCARR_RCI_SA2_DITRDCSA_2025/FeatureServer`, fields such as
  `nbn_fixed_line_premises_indicator`, `f5g_premises_indicator`), measures where a technology is **available**, not who
  subscribes, and is near 100% in every town, so it is not a fair equivalent of the US subscription share (its licence
  is also **UNVERIFIED**: the catalogue page returned 403). NBN Co publishes take-up by state only.
- **Uninsured:** everyone in Australia is covered by Medicare, so "no health insurance" has no Australian meaning.
  Private hospital cover is a different concept (an optional extra, correlated with income), and the only small-area
  estimates (PHIDU, modelled, by PHA) are CC BY-NC-SA. Not substituted.
- **Home value as such:** no free SA2 home value exists (see the decision below); the slot carries Rent, labelled as such.

### Decision: Home value → Rent proxy
- Census 2021 has no home value question; free official prices exist only for states and capital city vs rest of state
  (`abs_dwelling_prices`); state Valuer-General sales data differ by state in format and licence and are not national.
- Choice between the two Census proxies: **median weekly rent (G02 `Median_rent_weekly`)**, not median monthly
  mortgage repayment. Rents are reset to the market regularly, so they track local housing prices; mortgage repayments
  depend on when the loan was taken, deposit size, interest rate and refinancing (long-held homes show small
  repayments), and are 0 (not available) in more SA2s (111 vs 80).
- Presentation: id `rent` (do not reuse `home`, so nothing labelled "home value" carries rent), name "Rent", unit
  "median weekly rent, $", log scale, `higher_is: neutral`. Required note: "Census 2021 rents (August 2021), a housing-cost
  proxy, not home values. Public and community housing rents are set by income, which lowers medians in some areas
  (notably remote communities)." City panels keep the M1 policy (capitals: ABS median house transfer price).
- Changing the lens id and the Prosperity group contents is a **contract change** (DATA_CONTRACTS.md first).

### Decision: Hazards → keep, as DRFA activations since 2017
A reliable, key-free, LGA-coded national file exists (`nema_drfa_activations`), so the lens is kept, but only from Sept
2017. Older history was checked and is not usable: DisasterAssist's disaster list is filled in by an undocumented
JavaScript POST call (`/_layouts/15/api/Data.aspx/FilterDisasters`) with LGAs only on per-disaster HTML pages (not a
scriptable download; not probed further); the AGD "Disaster Events with Category Impact and Location" CSV ends in 2014
and has points, not LGAs; the AGD NDRRA expenditure datasets are marked "Other (unpublished)". If "since 2000" is
essential, the lens must be dropped instead; recommendation: keep it with the 2017 label.

## M3: wonders, resources (energy + minerals), districts, City View Districts/Economy/Workforce/Resources (checked 2026-12-01)

Scope set by the user for M3: wonders = Australia's World Heritage properties only; resources = an Australian list with
explicit thresholds and units; all four City View tabs; district labels on the map from industry location quotients.
Downloads used for checking are in the session scratchpad only (nothing under `auciv/data/`).

### M3 notes that apply to every entry below
- **Count correction: there are 21 Australian World Heritage properties, not 20.** Murujuga Cultural Landscape (WA) was
  inscribed in 2025. Both UNESCO and DCCEEW list 21. Three are off the v1 map (Lord Howe Island Group, Heard and McDonald
  Islands, Macquarie Island), so **18 are mapped**. Show the other three in the Almanac as "not on the map", the same way
  offshore territories are handled (see `au-geography`).
- **Two hosts block scripted downloads**, so neither can be a pipeline source: `whc.unesco.org` (Cloudflare "Just a
  moment…" challenge, HTTP 403, on `/en/list/xml/`, `/en/list/xls/` and `/en/syndication/`) and `aemo.com.au` (HTTP 403 on
  pages and `/-/media/` files alike). A data.qld.gov.au resource download also returned an AWS WAF challenge (HTTP 202,
  `x-amzn-waf-action: challenge`, empty body). AEMO's bulk host **nemweb.com.au is open**, and so is the UNESCO open-data
  portal **data.unesco.org**.
- **`services.ga.gov.au` blocks some clients.** Plain `curl` and Python `urllib` user agents got CloudFront HTTP 403 on
  `/gis/rest/services/...`, while a fetch tool with a browser-like client got normal ArcGIS JSON. All GA ArcGIS facts
  below were read that way. **Before relying on GA REST, the pipeline engineer must test it with the pipeline's own
  `Source.download()`.** If it is blocked, use the GA eCat CloudFront file downloads (`d28rz98at9flks.cloudfront.net`),
  which work with plain curl, or ask GA (`spatialplatforms@ga.gov.au`). Never spoof a user agent.
- **GA eCat search API works key-free and is how the dataset ids below were found:** POST an Elasticsearch query to
  `https://ecat.ga.gov.au/geonetwork/srv/api/search/records/_search` (e.g.
  `{"query":{"query_string":{"query":"resourceTitleObject.default:(operating AND mines)"}}}`).
- **GA licence (applies to every `ga_*` entry):** CC BY 4.0, "© Commonwealth of Australia (Geoscience Australia) <year>".
  Proposed Almanac line: `Geoscience Australia, <dataset> (<year>), CC BY 4.0. Points re-projected and thresholded by auciv.`

---

### dcceew_world_heritage  (replaces: nps_boundaries, nps_visits, nhl_landmarks, ipeds, herd → wonders.json)
- Publisher / dataset / vintage: Department of Climate Change, Energy, the Environment and Water (DCCEEW), **"Australia,
  World Heritage Areas"** (ArcGIS item `bd46da1431cc4250b6be4017958fc1c6`, snippet "National dataset of Australian
  properties on the World Heritage List"); copyright DCCEEW 2026; includes Murujuga (2025).
- Direct download URL(s):
  - Service: `https://gis.environment.gov.au/gispubmap/rest/services/ogc_services/World_Heritage_Areas/MapServer/0`
    (one layer, `World_Heritage_Areas_Australia`, `maxRecordCount` 10000).
  - Declared properties as GeoJSON (checked: HTTP 200, `application/geo+json`, 36 features / 21 `PLACE_ID`s, 305 KB):
    `.../MapServer/0/query?where=STATUS='Declared property'&outFields=PLACE_ID,NAME,STATE,HECTARES,NATURAL,CULTURAL,INSCRIBED&outSR=4326&maxAllowableOffset=0.01&geometryPrecision=4&f=geojson`
  - Hub download (redirect target, not checked): `https://fed.dcceew.gov.au/api/download/v1/items/bd46da1431cc4250b6be4017958fc1c6/geojson?layers=0`
    → `hub.arcgis.com/api/v3/datasets/bd46da1431cc4250b6be4017958fc1c6_0/downloads/data?format=geojson&spatialRefId=4326`.
  - The data.gov.au CKAN API for `erin-australia-world-heritage-areas` returned a redirect loop (HTTP 302) to curl; not needed.
- Format & approx size: GeoJSON polygons via ArcGIS `query`, about 0.3 MB simplified at 0.01°.
- Licence: **CC BY 4.0** (item `licenseInfo`: "users are required to acknowledge the Australian Government as the source").
  Attribution: `World Heritage Areas: Australia © Commonwealth of Australia (DCCEEW) 2026, CC BY 4.0. Simplified by auciv.`
- Geography: polygons (GDA94 service, reprojected to 4326 on request); 49 features in total: 36 "Declared property" and 13
  "Buffer zone" rows, grouped by `PLACE_ID`. Serial properties have one row per component (Australian Convict Sites 11,
  Fossil Mammal Sites 2, Gondwana split by state).
- Fields → usaciv concept: `NAME` (component name in brackets for serial sites), `PLACE_ID` (property id), `STATUS`
  (keep only `Declared property`), `STATE` (`NSW`…`EXT`), `HECTARES`, `INSCRIBED` (comma list, e.g. "1981,1987,1992,2011":
  **first value = inscription year**, later values = extensions), `NATURAL` / `CULTURAL` (criteria lists, e.g. "vii,viii"
  and "v,vi"). **Type** = natural if only `NATURAL`, cultural if only `CULTURAL`, mixed if both. This reproduces UNESCO's
  category for all 21 properties (checked). wonders.json `kind` → `natural|cultural|mixed`; `metrics` → `{inscribed,
  extended: [..], criteria, area_km2, components}`; `cells` → hexes the declared polygons cover.
- Caveats: DCCEEW criteria strings differ from UNESCO's current criteria for some properties (Kakadu: DCCEEW cultural
  "iv,vi" vs UNESCO "(i)(vii)(ix)(x)"; Convict Sites "iv,vi" vs "(iv)"; Uluru "v,vi" + "vii,viii" vs "(v)(vii)(viii)"). If
  criteria are shown, take them from `unesco_whc_list` and say so. `HECTARES` differs slightly from UNESCO's area (e.g. Kakadu
  1,911,122 vs 1,980,995 ha). Lord Howe and Heard & McDonald each appear as two polygons. Names lack diacritics: display
  **"Uluṟu-Kata Tjuṯa"** as Parks Australia writes it.
- Verified on 2026-12-01: read the ArcGIS item JSON (licence, copyright, service URL); queried all 49 attribute rows; ran
  the GeoJSON query above and parsed it.

### unesco_whc_list  (supplement to dcceew_world_heritage: official criteria, category, component points)
- Publisher / dataset / vintage: UNESCO, **"World Heritage List" (dataset `whc001`)** on the UNESCO open-data portal
  (Opendatasoft), modified 2026-11-29, 1,273 records worldwide, **21 with `iso_codes` = AU**.
- Direct download URL(s): `https://data.unesco.org/api/explore/v2.1/catalog/datasets/whc001/records?where=iso_codes%20like%20%22au%22&limit=100`
  (JSON, HTTP 200, key-free). Schema: `https://data.unesco.org/api/explore/v2.1/catalog/datasets/whc001`.
  `whc.unesco.org` itself is unusable (Cloudflare challenge, see notes).
- Format & approx size: JSON, about 200 KB for the 21 AU rows with descriptions (use `select=` to trim).
- Licence: **CC BY-SA 4.0** (dataset metadata `license`, attribution "UNESCO"). **ShareAlike: if any field from this dataset
  goes into wonders.json, that file (as an adapted database) must be offered under CC BY-SA 4.0.** Needs a human decision;
  the recommended default is to use DCCEEW for everything and UNESCO only as a cross-check, which avoids the SA obligation.
- Fields: `id_no` (UNESCO id, e.g. "447"), `name_en`, `date_inscribed`, `secondary_dates`, `category`
  (Natural/Cultural/Mixed), `criteria_txt` ("(v)(vii)(viii)"), `area_hectares`, `danger`, `components_list` (JSON string:
  each component's `name`, `ref`, `latitude`, `longitude`), `geo_point_2d` (one point), `coordinates` (MultiPoint of the
  components), `short_description_en`, `main_image_*` (image rights are separate; do not reuse images).
- Caveats: **`geo_point_2d` is the mean of component points for serial properties and can be meaningless.** Australian
  Convict Sites → -37.20, 147.83 (at sea off Gippsland); Fossil Mammal Sites → -34.48, 140.50 (between Riversleigh, Qld and
  Naracoorte, SA). Never use it for serial properties.
- Verified on 2026-12-01: catalogue search, dataset schema and licence, AU records with components (all 21 listed below).

### Method: one point per wonder
1. Take the property's declared polygons from `dcceew_world_heritage` (ignore buffer zones).
2. Choose the **largest declared polygon part** by area. The point is that part's area centroid if it lies inside the
   part. Otherwise use the UNESCO component point that falls inside that part. If there is none, use an interior point
   (e.g. the midpoint of the widest horizontal chord through the centroid's latitude).
3. `cells` = hexes overlapped by any declared polygon part (cap at the property's own footprint; the Great Barrier Reef is
   about 346,000 km², so mark it as marine and do not paint its cells as land).
4. Marine properties (Great Barrier Reef, Ningaloo, Shark Bay, Lord Howe) may have their point in water. Use the nearest
   land cell for `cell`, as infrastructure.json does, and keep the true `x`/`y`.
5. Serial properties keep their component list in `metrics.components` (name + point) for the City View/Almanac.

Results of steps 1–2 on the simplified GeoJSON (largest part, centroid; "inside" = centroid inside that part):

| # | Property (DCCEEW `NAME`) | Inscribed | Type | State | Point used | Point source |
|---|---|---|---|---|---|---|
| 1 | Great Barrier Reef | 1981 | natural | Qld | -18.575, 148.522 | largest-part centroid (marine) |
| 2 | Kakadu National Park | 1981 (ext. 1987, 1992, 2011) | mixed | NT | -13.004, 132.523 | largest-part centroid |
| 3 | Willandra Lakes Region | 1981 | mixed | NSW | -33.615, 143.103 | largest-part centroid |
| 4 | Tasmanian Wilderness | 1982 (ext. 1989, 2010, 2012, 2013) | mixed | Tas | -42.624, 146.186 | largest-part centroid |
| 5 | Lord Howe Island Group | 1982 | natural | NSW | (off map) | -31.625, 159.167 |
| 6 | Gondwana Rainforests of Australia | 1986 (ext. 1994) | natural | NSW, Qld | UNESCO component inside largest part (pipeline picks) | centroid -30.983, 152.121 falls **outside** → rule step 2 |
| 7 | Uluṟu-Kata Tjuṯa National Park | 1987 (ext. 1994) | mixed | NT | -25.322, 130.985 | largest-part centroid |
| 8 | Wet Tropics of Queensland | 1988 | natural | Qld | -17.224, 145.778 | centroid outside → UNESCO "Main component" point |
| 9 | Shark Bay, Western Australia | 1991 | natural | WA | -25.932, 113.603 | largest-part centroid |
| 10 | K'gari | 1992 | natural | Qld | -25.258, 153.143 | largest-part centroid |
| 11 | Australian Fossil Mammal Sites (Riversleigh / Naracoorte) | 1994 | natural | Qld, SA | -19.033, 138.634 (Riversleigh) | largest component (10,021 ha vs 297 ha) |
| 12 | Heard and McDonald Islands | 1997 | natural | EXT | (off map) | — |
| 13 | Macquarie Island | 1997 | natural | Tas | (off map) | — |
| 14 | Greater Blue Mountains Area | 2000 | natural | NSW | -32.930, 150.467 | largest-part centroid |
| 15 | Purnululu National Park | 2003 | natural | WA | -17.448, 128.546 | largest-part centroid |
| 16 | Royal Exhibition Building and Carlton Gardens | 2004 | cultural | Vic | -37.805, 144.971 | centroid |
| 17 | Sydney Opera House | 2007 | cultural | NSW | -33.858, 151.215 | centroid |
| 18 | Australian Convict Sites | 2010 | cultural | NSW, Tas, WA, EXT | -42.585, 148.070 (Darlington, Maria Island) by rule; **human decision** | largest component; see note |
| 19 | Ningaloo Coast | 2011 | natural | WA | -22.451, 113.810 | centroid outside → UNESCO point |
| 20 | Budj Bim Cultural Landscape | 2019 | cultural | Vic | -38.079, 141.880 (Budj Bim northern component) | largest-part centroid |
| 21 | Murujuga Cultural Landscape | 2025 | cultural | WA | -20.553, 116.642 | largest-part centroid |

- Convict Sites note: its 11 components are all small (0.5–376 ha, one on Norfolk Island). The area rule picks Darlington
  Probation Station (376 ha). If the art or story needs the best-known site, a documented override to Port Arthur Historic
  Site (-43.15, 147.85 approx., from its polygon) is honest only if written down as curated (like usaciv's `curated: true`).
  Recommendation: keep the rule and list all 11 components in the panel.
- Ranking: there is no visits figure for World Heritage properties (parks agencies publish visits only for some parks,
  in different ways). `rank` = inscription order (year, then UNESCO id). Say so in the rule text.

### First Nations cultural sensitivities for wonder art (au-art-director must read)
Six of the 21 properties are inscribed partly or wholly for Aboriginal cultural values (mixed or cultural): Kakadu,
Willandra Lakes, Tasmanian Wilderness, Uluṟu-Kata Tjuṯa, Budj Bim and Murujuga. Purnululu (Gija and Jaru country) is
inscribed for natural values only but is also culturally significant. Rules for the art, with sources:
- **Uluṟu-Kata Tjuṯa (strictest, documented):** Parks Australia's brochure "Photography" (Aug 2021,
  `https://api.parksaustralia.gov.au/sites/default/files/2022-11/document/uktnp-document-UKTNP-sensitivephotographysitesbrochure.pdf`,
  read 2026-12-01) maps sensitive areas marked **"NO FILMING, PHOTOGRAPHY OR PAINTING"**: the north-east face of Uluṟu and
  the area around Mutitjulu, Kantju Gorge, Mala Puta, Tjukatjapi Waṟayuki, Taputji, Kuniya Piti and Pulaṟi; at Kata Tjuṯa,
  the Valley of the Winds area and the road corridor. It explains: "When Tjukurpa forbids someone to see a site or an
  object, it is also wrong for this person to see an image or video of this site." Painting is named, so the rule covers
  artwork, not only photos. The park's ICIP principles (`https://uluru.gov.au/static/f168e3e8cd092760d48c75a3d86a3255/uktnp-document-ICIP-Principles-approval.pdf`)
  add "Indigenous owners have the right to protect sites and areas, including sacred sites" and require prior informed
  consent for use of ICIP. Commercial or public use of images of the park needs a media permit. **Art rule: do not draw
  Uluṟu's or Kata Tjuṯa's rock formations in detail.** Use a non-specific desert emblem (dune, desert oak, spinifex,
  night sky). If a silhouette is unavoidable, use only a distant, featureless profile as seen from the public sunset
  viewing area, and get the art director to sign off. Whether a featureless silhouette is acceptable to Aṉangu is
  **UNVERIFIED**; the safe default is the emblem.
- **Kakadu:** filming at rock-art sites must be accompanied by park staff and possibly traditional owners; commercial
  photography and artwork need a permit (Parks Australia Kakadu permits page, seen via search, not opened:
  **UNVERIFIED**). **Art rule:** never copy or imitate specific rock-art figures (Ubirr, Burrungkuy/Nourlangie,
  Nanguluwurr); use escarpment, wetland or wildlife instead.
- **Murujuga:** inscribed for its petroglyphs (rock engravings), which are the cultural property of the Ngarda-Ngarli
  (Murujuga Aboriginal Corporation). **Art rule:** no reproduction or imitation of petroglyph motifs; use the red rock
  landscape and coast. (No specific published depiction guideline was found: **UNVERIFIED**.)
- **Budj Bim (Gunditjmara):** eel-trap channels and stone huts. **Art rule:** a generic wetland and stone-channel scene is
  fine; no sacred or ceremonial depictions and no imitation of Gunditjmara designs. (No published guideline checked.)
- **Willandra Lakes:** includes ancestral remains (Mungo Lady, Mungo Man). **Art rule: never depict human remains**; use
  the lunette ("Walls of China") landscape.
- **Tasmanian Wilderness:** Aboriginal cave sites with art are restricted and their locations are not public.
  **Art rule:** no cave art; use mountain and forest landscape.
- **Purnululu:** the Bungle Bungle domes are widely published; no specific restriction found. Avoid Aboriginal motifs.
- **General guidance:** Creative Australia (formerly Australia Council), *Protocols for using First Nations Cultural and
  Intellectual Property in the Arts* (Terri Janke and Company, 2019, updated 2020;
  `https://creative.gov.au/investment-and-development/protocols-and-resources/protocols-for-using-first-nations-cultural-and-intellectual-property-in-the-arts/`;
  page found via search, PDF not opened: **UNVERIFIED** wording). Principles: respect, self-determination, consent,
  cultural integrity, attribution. **Project rule: no Aboriginal or Torres Strait Islander motifs, dot-painting styles,
  rock-art imitations or sacred places in any auciv art** unless a First Nations artist is commissioned and consents.
  Add an acknowledgement of Country line to the Almanac About page.

---

### Energy: which source for which plant type (decision)
| Candidate | Coordinates | Batteries | Current? | Licence | Scriptable | Verdict |
|---|---|---|---|---|---|---|
| GA **Major Power Stations** (`Electricity_Infrastructure` layer 1) | yes (point, lat/lon fields) | **no** | mixed: wind/solar/gas attributes to 2026, coal/hydro attributes 2012–2016; **closed coal still "Operational"** | CC BY 4.0 | yes (see GA note) | **coordinates + type** |
| GA **Battery Storage Facilities** | yes | NEM only | AEMO inventory **July 2024** | CC BY 4.0 | yes | **battery coordinates** |
| AEMO **NEMWEB MMSDM** registration tables | **no** | yes (`BIDIRECTIONAL`) | **monthly (Oct 2026 archive)** | AEMO copyright permission (see entry) | yes | **NEM status + capacity** |
| AEMO *NEM Generation Information* xlsx | no lat/lon (from memory: **UNVERIFIED**) | yes | quarterly | AEMO | **no (403)** | rejected |
| Open Electricity facilities API | yes | yes | live | **CC BY-NC 4.0**; **API key required** | key | rejected (key + non-commercial) |
| CER accredited power stations CSV | postcode only | no | recent accreditations only (2025–26) | not checked | yes | rejected as primary |
| GA Offshore Oil and Gas Platforms CSV | yes | — | **2014** | CC BY 4.0 | yes | rejected (stale) |

So: **GA points for location, NEMWEB for whether a NEM plant still runs and its registered capacity, and GA batteries
joined to NEMWEB for battery MW.** WA (WEM), NT and off-grid plants come from GA only, with GA's status and capacity.

### ga_major_power_stations  (replaces: eia_860m [power plants])
- Publisher / dataset / vintage: Geoscience Australia, *Electricity Infrastructure: Major Power Stations*,
  © GA 2026 (`attribute_source_date` ranges 2005 → 2026-03-27).
- Direct download URL(s): `https://services.ga.gov.au/gis/rest/services/Electricity_Infrastructure/MapServer/1/query?where=1%3D1&outFields=*&outSR=4326&f=geojson`
  (`maxRecordCount` 2000; formats JSON, geoJSON, PBF). Older names `National_Electricity_Infrastructure` and
  `Foundation_Electricity_Infrastructure` also exist; use `Electricity_Infrastructure`.
- Format & approx size: GeoJSON points, about 430 features, a few hundred KB.
- Licence: CC BY 4.0 (`iteminfo` licenseInfo: "This material is released under the Creative Commons Attribution 4.0
  International Licence"); not a substitute for Dial Before You Dig (disclaimer).
- Geography: points (`latitude`, `longitude` fields and geometry), `state`.
- Fields: `feature_name`, `status` (Operational 412, Decommissioned 10, Non-Operational 5, Under Construction 3),
  `owner`, `primary_fuel_type` (Fossil, Water, Wind, Solar, Biomass Or Waste, Wind/solar), `primary_fuel_type_descriptor`
  ("Coal - Black Coal", "Coal - Brown Coal", "Natural Gas", "Natural Gas - Coal Seam Gas", "Oil - Distillate", …),
  `technology_type` ("Turbine - Hydropower - Dam", "Turbine - Hydropower - Pumped Storage", "Turbine - Ocgt", "Solar
  Photovoltaic", "Turbine - Wind", …), `generation_capacity_mw`, `number_of_units`, `locality`, `attribute_source`,
  `attribute_source_date`, `spatial_confidence`.
  Type mapping: coal = descriptor starts "Coal"; gas = "Natural Gas*"; hydro = technology "Hydropower - Dam" or "Run Of
  River"; pumped hydro = "Pumped Storage" **or** a NEMWEB station with a hydro `LOAD` DUID (Tumut 3/Snowy, Wivenhoe,
  Shoalhaven; GA codes Tumut 3 as "Dam"); wind; solar.
- Operational totals (2026-12-01): Fossil 168 stations / 47,196 MW; Water 62 / 8,487 MW (3 pumped storage, 900 MW);
  Wind 83 / 7,365 MW (largest 453 MW); Solar 64 / 7,301 MW (largest 500 MW); Biomass 33 / 686 MW. **No batteries.**
- Caveats (these matter):
  - **Stale status.** Liddell (closed 2023), Wallerawang C (closed 2014) and Torrens Island A (closed 2021–22) are still
    "Operational". Fix with NEMWEB (below). WA's Muja C (listed 400 MW) is **UNVERIFIED** as closed; no open WA source with
    status was found.
  - **Incomplete for new wind and solar.** NEMWEB lists about 14.4 GW of wind and 11.8 GW of solar `MAXCAPACITY` on current
    DUIDs, against GA's 7.4 GW and 7.3 GW (GA's totals also include WA). Big new farms are missing or split.
    Unmatched NEM stations have no official coordinates (see "Open issues").
  - **Errors seen:** "Tomago Aluminium Smelter" is listed as an 810 MW natural-gas station (it is a load); Mount Stuart is
    kerosene. Keep a small, documented exclusion list in the pipeline.
- Verified on 2026-12-01: layer JSON (25 fields), `iteminfo` (licence), grouped statistics by fuel/status and by
  descriptor/technology, and the list of all operational Fossil/Water stations ≥ 250 MW (names quoted above).

### ga_battery_storage  (replaces: eia_860m [batteries])
- Publisher / dataset / vintage: Geoscience Australia, *Battery Storage Facilities*, © GA 2024; attributes from AEMO's
  "National Generation Inventory" July 2024; locations checked against imagery (layer description).
- Direct download URL(s): `https://services.ga.gov.au/gis/rest/services/BatteryStorageFacilities/MapServer/0/query?where=1%3D1&outFields=*&outSR=4326&f=geojson`
- Format & approx size: 40 points, a few KB.
- Licence: CC BY 4.0 (layer copyright text).
- Geography: NEM only (QLD1, NSW1, VIC1, SA1). **No WA** (e.g. Collie batteries) **and no NT.**
- Fields: `Site_Name`, `DUID`, `Owner`, `NameplateCapacity_MW`, `StorageCapacity_MWh`, `UnitStatus` (In Service 25 =
  2,152 MW; Committed / Committed* 15), `FullCommercialUseDate`, `Latitude`, `Longitude`, `Region`.
- Caveats: 2024 snapshot. Hazelwood BESS has `Latitude` 0.0 (two duplicate rows). Hornsdale Power Reserve appears twice
  (100 and 50 MW). Many committed rows have blank `DUID`, and DUIDs differ from NEMWEB (GA "WARATAH" vs NEMWEB `WTAHB1`),
  so match by name and distance, not DUID alone.
- Verified on 2026-12-01: layer JSON (22 fields), grouped statistics, full 40-row listing.

### nemweb_registration  (new; status and capacity for NEM generators and batteries)
- Publisher / dataset / vintage: AEMO, **MMSDM monthly archive**, participant registration tables, October 2026 archive
  (files dated 2026-11-09).
- Direct download URL(s) (all HTTP 200, plain curl): base
  `https://nemweb.com.au/Data_Archive/Wholesale_Electricity/MMSDM/2026/MMSDM_2026_10/MMSDM_Historical_Data_SQLLoader/DATA/`
  + `PUBLIC_ARCHIVE%23<TABLE>%23FILE01%23202610010000.zip` for `<TABLE>` = `DUDETAILSUMMARY` (380 KB), `DUDETAIL` (81 KB),
  `GENUNITS` (15 KB), `DUALLOC` (26 KB), `STATION` (24 KB), `STATIONOPERATINGSTATUS` (19 KB). The newest month is the last
  `MMSDM_YYYY_MM` folder under `.../MMSDM/<year>/`.
- Format: ZIP → one CSV in AEMO "C/I/D" format (row type in column 1; `I` rows are headers, `D` rows data; columns start at
  position 5).
- Licence: AEMO copyright. AEMO's copyright permissions are reported to allow use for any purpose with accurate attribution,
  but the page could not be opened (aemo.com.au returns 403): **UNVERIFIED; needs a human check before publishing.**
  Proposed attribution: `Source: AEMO, MMSDM participant registration data (October 2026).`
- Geography: none (station name, address, postcode of the registered office; **no coordinates**).
- Fields: `DUDETAILSUMMARY` (`DUID`, `START_DATE`, `END_DATE`, `DISPATCHTYPE` GENERATOR/LOAD/BIDIRECTIONAL, `REGIONID`,
  `STATIONID`); `DUDETAIL` (`REGISTEREDCAPACITY`, `MAXCAPACITY`, `MAXSTORAGECAPACITY`, latest `EFFECTIVEDATE`/`VERSIONNO`);
  `GENUNITS` (`CO2E_ENERGY_SOURCE`: "Black coal", "Brown coal", "Natural Gas (Pipeline)", "Hydro", "Wind", "Solar",
  "Battery Storage", …; join DUID→GENSETID via `DUALLOC`); `STATION` (`STATIONNAME`, `POSTCODE`).
  **Current = `END_DATE` ≥ archive month** (758 DUIDs: 562 GENERATOR, 126 LOAD, 70 BIDIRECTIONAL).
- Checks: Liddell `LD01` ends 2023-05-01; Wallerawang `WW7` 2014-06-20; Torrens A `TORRA1` 2021-09-30; Eraring, Yallourn,
  Loy Yang A, Bayswater, Mt Piper, Vales Point, Callide B/C current. Batteries: 70 BIDIRECTIONAL DUIDs, 11.0 GW
  `MAXCAPACITY` (largest Waratah `WTAHB1` 850 MW, Liddell `LDBESS1` 500, Eraring `ERB01` 460 + `ERB02` 240, Orana 415).
  **`STATIONOPERATINGSTATUS` is not maintained** (Liddell still "COMMISSIONED"): use DUID end dates only.
- Caveats: `REGISTEREDCAPACITY` for batteries exceeds `MAXCAPACITY` (e.g. 1,095 vs 850 MW); use `MAXCAPACITY`. 74 current
  DUIDs have a blank `CO2E_ENERGY_SOURCE` via a direct DUID=GENSETID join; use `DUALLOC`. NEM only.
- Verified on 2026-12-01: listed the archive folders, downloaded the six tables, parsed them and ran the checks above.

### Resources: energy types, thresholds and units (proposal)
usaciv's thresholds are for a grid about 15 times larger. These are scaled so that each type shows a readable number
of icons, and so that WA's coal and gas still appear. All values are MW of generating capacity (batteries: MW of discharge
power, with MWh in `detail`). "Per hex" = sum of qualifying stations whose point falls in the hex, as usaciv does.

| type id | name | source | inclusion threshold | unit | expected sites (≈) |
|---|---|---|---|---|---|
| coal | Coal power station | GA + NEMWEB status | station ≥ **400 MW**, operating | MW | ≈ 17–18 (15 NEM incl. Tarong North, Callide B and C counted separately; WA Muja D, Bluewaters, and Muja C if still running) |
| gas | Gas power station | GA + NEMWEB status | station ≥ **300 MW**, operating | MW | ≈ 22 |
| hydro | Hydro power station | GA | station ≥ **250 MW** (same as usaciv), not pumped | MW | ≈ 7 (Snowy: Murray 1–2, Tumut 1–2; Gordon; Bogong; …) |
| pumped_hydro | Pumped hydro | GA + NEMWEB hydro LOAD DUIDs | every operating scheme | MW | 3 (Tumut 3, Wivenhoe, Shoalhaven); Kidston and Snowy 2.0 when registered |
| wind | Wind farms | GA (+ gap fill, see open issues) | ≥ **400 MW per hex** | MW | ≈ 8–12 hexes (not computed; **UNVERIFIED**) |
| solar | Solar farms | GA (+ gap fill) | ≥ **300 MW per hex** | MW | ≈ 6–10 hexes (not computed; **UNVERIFIED**) |
| battery | Grid batteries | GA batteries + NEMWEB MW | ≥ **250 MW per hex**, in service | MW (MWh in detail) | ≈ 6–8 hexes (Waratah, Eraring, Liddell (needs coordinates), Melbourne Renewable Energy Hub, Victorian Big Battery, Torrens Island, Western Downs) |
| lng | LNG export plant | curated list (see `lng_plants`) | every operating plant | Mtpa nameplate | 10 |
| uranium/oil/geothermal/nuclear | — | — | Australia has no nuclear or geothermal power plants; oil-fired plants are small | — | dropped |

### lng_plants  (replaces: none in usaciv; new AU type)
- No open national dataset of LNG plants with coordinates was found. GA services checked: `ProcessingPlants` (aluminium,
  cement, steel only), `Oil_Gas_Pipelines` (pipelines only), Liquid Fuel Refineries (refineries only); GA *Australia's
  Energy Commodity Resources 2026* names the projects but has no plant table.
- Proposal: a **curated** list of the 10 operating plants (Karratha/North West Shelf, Pluto, Gorgon (Barrow Island),
  Wheatstone (Onslow), Prelude FLNG (offshore Browse Basin), Ichthys (Bladin Point, Darwin), Darwin LNG (Wickham Point),
  QCLNG, APLNG and GLNG (Curtis Island)), marked `curated: true` like usaciv's landmarks.
  - Capacity: WA projects from the WA Government "Western Australia LNG profile" (July 2026,
    `https://www.wa.gov.au/system/files/2026-08/walngprofilejuly2026.docx`, HTTP 200; has a "Capacity (Mtpa)" table per
    project; WA total "around 47 million tonnes a year"; NWS Train 2 isolated from Jan 2025; Pluto Train 2 expected 2026).
    NT and Queensland plants: from company reports or the Resources and Energy Quarterly (**UNVERIFIED**; not opened).
  - Location: the plant's industrial site, hand-placed from the gazetteer locality (≈; say so).
  - Licence of the WA profile: **UNVERIFIED** (wa.gov.au content is generally CC BY 4.0).
- **Offshore gas fields: dropped for M3.** GA's offshore platforms file is from 2014 (59 rows, CC BY 4.0,
  `https://d28rz98at9flks.cloudfront.net/82609/OilGasPlatforms_v1.csv`), with no Prelude, Ichthys or Scarborough. GA
  publishes no gas-field points (only basin reserve tables), and NOPTA's title data was not checked (**UNVERIFIED**). A
  later option is gas-producing basins as polygons, like usaciv's shale plays.

### ga_operating_mines_2025  (replaces: msha_mines [site list and status])
- Publisher / dataset / vintage: Geoscience Australia, **Australian Operating Mines Map 2025** (27th edition, January
  2026), eCat 150821, DOI `10.26186/150821`.
- Direct download URL(s): `https://d28rz98at9flks.cloudfront.net/150821/150821_01_0.xlsx` (HTTP 200, 117 KB, plain curl).
  Earlier editions: 2024 `150112/150112_01_0.xlsx`, 2023 `149157/149157_01_1.xlsx`.
- Format: XLSX; sheet `Australian Operating Mines 2025`, header on row 3 (`Name`, `State`, `Latitude`, `Longitude`,
  `Status`, `Commodity Group`), 539 sites; sheet `About` has licence and counts.
- Licence: CC BY 4.0 (About sheet).
- Fields: `Status` (Operating mine 347, Care and maintenance 136, Developing mine 56 incl. one "Developing Mine" typo);
  `Commodity Group` (Precious metals - Au, Ag 157; Coal 114; Iron ore 73; Base metals - Cu (…) 49; Battery/alloy metals -
  Ni (…) 27; Base metals - Zn, Pb (…) 22; Heavy mineral sands 16+6; Battery/alloy metals - Li, Ta 10; Bauxite 9;
  Rare earth elements 5; Uranium 4; …). Operating by group: coal 99, gold 96, iron ore 60, Cu 20, Zn-Pb 13, bauxite 9,
  Li-Ta 6, **Ni 2** (20 in care and maintenance after the 2024 nickel downturn), uranium 2, REE 1.
- Caveats: **no operator, no production, no size.** One point per mine; commodity group, not a single commodity.
- Verified on 2026-12-01: downloaded and parsed both sheets (counts above).

### ga_aimr_2025  (replaces: msha_mines [size for thresholds])
- Publisher / dataset / vintage: Geoscience Australia, **Australia's Identified Mineral Resources 2025** dataset (March
  2026), eCat 150676; deposit status and sizes "2024".
- Direct download URL(s): `https://d28rz98at9flks.cloudfront.net/150676/150676_02_0.XLSX` (HTTP 200, 524 KB).
- Format: XLSX, one sheet per commodity map ("Figure 9 Black Coal", "Figure 15 Gold", "Figure 18 Iron Ore",
  "Fig20Lithium Tantalum & Niobium", …). Header row starts with `ENO` (GA OZMIN entity number), then `Entity ID` (= name),
  `State`, coordinates, status, commodity, units, `Range`. **Column order differs per sheet** (Uranium has `Latitude`
  before `Longitude`; Nickel puts status in column H; Iron Ore adds `Deposit Type`). Match header names, not letters.
- Licence: CC BY 4.0 (Contents sheet).
- Fields → concept: `Range` = deposit size class from "total resource estimates in all categories (Economic Demonstrated
  Resources + Subeconomic Demonstrated Resources + Inferred Resources)" (Contents sheet note), in the sheet's units (Mt
  coal, t Au, Mt Cu metal, kt Li, …). **This is a resource size, not annual production.**
- Producing sites by size class (2024 status): black coal 92 (`<500` 62, `500-1000` 20, `1000-2500` 7, `2500-5000` 2,
  `>5000` 1); brown coal 3; gold 110 (`100-500` 20, `>500` 3); copper 27 (`1-3` 4, `3-10` 3, `>50` 1); lead-zinc 14 (≥1 Mt
  11); iron ore 30; lithium 8; nickel 12; bauxite 7; uranium 3; REE 2; mineral sands 12; manganese 3.
- Caveats: status is 2024 (nickel especially is out of date); names may differ from the Operating Mines file; there is no
  operator. **Per-mine production is not published nationally**: Queensland publishes saleable coal by mine (CC BY 4.0,
  `coal-production-data-fy2010-fy2026.xlsx` on data.qld.gov.au), but the download sits behind an AWS WAF challenge
  (unscriptable), and NSW has no open per-mine figures (not found). So usaciv's "coal mines ≥ 2 Mt/yr" cannot be reproduced.
- Verified on 2026-12-01: downloaded and parsed all sheets; counts above computed from the file.

### Resources: mineral types, thresholds and units (proposal)
Site list = AIMR 2025 "Producing mine" rows **that are also "Operating mine" in Operating Mines 2025** (match by name, then
by distance ≤ 20 km; drop when Operating Mines says care and maintenance). `value` = lower bound of the AIMR size class in
its unit, `detail` = the class string (e.g. "Gold resources 100–500 t"). Because size classes are not additive, every
mineral type has `summary.value: null` (as usaciv does for oil/gas plays).

| type id | name | threshold (AIMR total resources) | unit | expected sites (≈) |
|---|---|---|---|---|
| iron | Iron ore mine | every operating mine | Mt ore (class) | ≈ 30 |
| coal_mine | Coal mine | black coal ≥ 500 Mt class; brown coal ≥ 1,000 Mt | Mt coal (class) | ≈ 30 + 2 |
| gold | Gold mine | ≥ 100 t Au class | t Au (class) | ≈ 23 |
| copper | Copper mine | ≥ 1 Mt Cu class | Mt Cu (class) | ≈ 8 (Olympic Dam > 50 Mt) |
| lead_zinc | Lead-zinc mine | ≥ 1 Mt Zn+Pb class | Mt (class) | ≈ 11 |
| lithium | Lithium mine | every operating mine | kt Li (class) | ≈ 6–8 |
| nickel | Nickel mine | every operating mine | Mt Ni (class) | ≈ 2 (after the 2024 shutdowns) |
| bauxite | Bauxite mine | every operating mine | Mt bauxite (class) | ≈ 7–9 |
| uranium | Uranium mine | every operating mine | kt U₃O₈ (class) | 2–3 |
| rare_earth | Rare earth mine | every operating mine | kt REO (class) | 1–2 |
| alumina | Alumina refinery | not in M3: GA `ProcessingPlants` layer 0 is 2019 data (lists Kwinana, closed 2024) | — | dropped |

Silver, PGM and molybdenum (usaciv types) are by-products in Australia and are dropped. Mineral sands and manganese are optional.

---

### City View tabs: Workforce, Districts, Economy, Resources

#### abs_census_wpp_2021 (M3 use; entry above under M1)  → Workforce tab, district LQs, district jobs
- **Subdivision columns confirmed.** W09A+W09B (persons `_P`) have **127 persons columns**: the 19 division totals
  (`<DIV>_Tot_P`), each division's subdivisions (e.g. `Min_Coal_min_P`, `Min_Oil_gas_extrac_P`, `Min_Metal_ore_min_P`,
  `Mnf_Pri_met_and_met_pr_mnf_P`, `TPW_WaterTspt_P`, `TPW_Air_space_tspt_P`, `IMT_MotionP_SR_Act_P`,
  `IMT_Brdcast_ex_Inet_P`, `FinIns_Finance_P`, `FinIns_Ins_and_super_funds_P`, `ProSTS_CSD_RS_P` (computer system design),
  `ProSTS_ProSTS_ex_CSD_RS_P`, `PubAS_PubAdm_P`, `PubAS_Defen_P`, `PubAS_PO_S_and_R_Svs_P`, `EdTrn_Tertiary_ed_P`,
  `HC_SA_Hospitals_P`, `ArtsR_Heritage_ac_P`, `ArtsR_Creative_PAA_P`, `ArtsR_Sports_rec_ac_P`, `ArtsR_Gambling_ac_P`,
  `AcFd_Accomm_P`, `EGWWS_ElecSup_P`, `EGWWS_WatSup_SDS_P` …), and `<DIV>_<DIV>_nfd_P` ("not further defined") columns, plus
  `Inad_des_P`, `Industry_of_em_NS_P`, `Tot_P`. Professional services and retail are split into groups rather than all
  subdivisions (ANZSIC 2006 has 86 subdivisions).
- **SA2 pack key confirmed: `POW_SA2_CODE_2021`**, 2,472 rows (2,454 SA2s plus pseudo rows `x97979799` migratory/offshore and
  `x99999499` no usual workplace address). Σ `Tot_P` = 12,049,503 = GCCSA pack Σ 12,049,415 (perturbation). ACT check:
  Σ SA2s starting "8" = 274,387 = 8ACTE 266,483 + 89499 7,892 (±12).
- **City level:** there is no SUA WPP pack (M1). Sum SA2 rows by the M1 city SA2 lists for both GCCSAs and SUAs. Pseudo
  rows are excluded from cities and kept in the state denominators (M1 rule).
- Australia row for "×AU": Σ of all rows (or the WPP STE pack summed).
- Verified on 2026-12-01: downloaded the GCCSA and SA2 packs, read the full W09A/W09B headers and the totals above.

#### abs_jobs_in_australia  (new; district pay and 1-year change)
- Publisher / dataset / vintage: ABS, **Jobs in Australia, 2023-24** (Linked Employer-Employee Database, from personal
  income tax data), released 27 Nov 2026. The previous release, 2022-23, has the same tables.
- Direct download URL(s):
  - 2023-24 Table 3: `https://www.abs.gov.au/statistics/labour/jobs/jobs-australia/2023-24/Table%203%20-%20Employee%20jobs%20and%20income%2C%20by%20industry%20and%20geography%2C%202023-24.xlsx` (HTTP 200, 1.2 MB)
  - 2022-23 Table 3: `https://www.abs.gov.au/statistics/labour/jobs/jobs-australia/2022-23/Table%203%20-%20Employee%20jobs%20and%20income%2C%20by%20industry%20and%20geography%2C%202022-23.xlsx` (HTTP 200, 1.16 MB)
  - All tables: `.../jobs-australia/2023-24/Datacubes-all.zip` (28.4 MB, not opened); release page `.../jobs-australia/latest-release`.
- Format: XLSX. **Table 3.1**: SA4 × 86 ANZSIC subdivisions + total ("Agriculture - Aquaculture", "Public Administration and
  Safety - Defence", "Education and Training - Tertiary Education", "Arts and Recreation Services - Gambling Activities", …),
  each with "Number of jobs ('000)" and "Median employee income per job ($)"; 102 rows (Australia, states, SA4s).
  **Table 3.2**: SA3 × 19 divisions. **Table 3.3**: SA2 × 19 divisions, 2,450 SA2s (ASGS Edition 3). Header rows 5–6.
- Licence: CC BY 4.0 (ABS).
- Fields → concept: district `avg_pay` → **median employee income per job** (annual $, gross wages incl. allowances, fringe
  benefits and employer super contributions; all jobs including part-time); `oty_pct` → change in "Number of jobs" between
  the 2022-23 and 2023-24 tables.
- **Caveats (decisive):**
  - **Geography is the job holder's home address**, not the workplace: "All geographic variables are based on a person's
    home address as reported on their ITR form" (Jobs in Australia methodology 2023-24). Sydney Airport SA2 shows 12 jobs
    and Port Botany Industrial 11. So JiA cannot place pay at the workplace the way QCEW does. At whole-city scale this is a
    small difference (most people live and work in the same city); at SA2 or district-hex scale it is wrong.
  - **Medians only**: there are no totals or means, so city values cannot be added up. A city figure has to be a
    jobs-weighted mean of SA4 (or SA2) medians, which is not a true median (≈).
  - 4,248 `np` cells in Table 3.3 (confidentiality); suppression is heavy in small SA2s.
  - Employee jobs only (no owner-managers of unincorporated businesses); a person with two jobs counts twice.
  - Year: 2023-24 vs Census jobs 2021. The job counts are not comparable with WPP.
- Verified on 2026-12-01: release page (title, date, file list); downloaded both Table 3 workbooks, read the headers, row
  counts and `np` count; read the methodology page (geography, income, industry assignment, no cross-year revision).

#### Decision: Districts tab measures
| usaciv field | AU source | Status |
|---|---|---|
| jobs, LQ, share, strength, specialities (`sub`, `sub_lq`) | WPP W09 by place of work, SA2 → city; LQ vs Australia | **available** (Census 2021) |
| `avg_pay` (district) | JiA Table 3.1: jobs-weighted mean of SA4 subdivision medians over the SA4s overlapping the city (weights = WPP jobs of that subdivision per SA4) | **≈, by residence; recommended with label "≈ median pay per job, residents"** |
| `avg_pay` (city) | JiA Table 3.3 total median, same weighting | ≈ |
| `oty_pct` (1-yr change) | JiA 2022-23 → 2023-24 jobs, SA4 × subdivision | **available, by residence; human decision** (alternative: null for every row) |
| `top` (most specialised industries) | WPP W09 subdivision columns, LQ vs Australia, ≥ 1,000 jobs | available |
| `lower_bound`, `suppressed` | not applicable (Census cells are perturbed, never withheld); always 0/false | — |
Recommendation: keep `avg_pay` and `oty_pct` from JiA with the ≈ mark and the "where residents live" note. If the
mixed basis is unacceptable (Census 2021 place-of-work jobs next to JiA 2024 residence pay), set both to null; that is the
honest fallback.

#### Mapping ANZSIC to usaciv districts (WPP W09 columns)
All ten usaciv district ids can be filled from W09 subdivisions. Columns are summed per district (persons `_P`):

| district id | W09 columns summed | specialities (`sub`) | note |
|---|---|---|---|
| campus | `EdTrn_Tertiary_ed`, `ProSTS_CSD_RS`, `IMT_ISP_WSP_DP_svce`, `IMT_PubExc_InetMusP` | universities, computer services, data processing, publishing (incl. software) | ANZSIC 691 scientific research is inside `ProSTS_ProSTS_ex_CSD_RS` and cannot be separated at this level; left out |
| commercial_hub | `FinIns_Tot` | `FinIns_Finance`, `FinIns_Ins_and_super_funds`, `FinIns_Aux_FinIns_Svs` | whole division K |
| industrial_zone | `Mnf_Tot`, `Min_Oil_gas_extrac`, `Min_Coal_min`, `Min_Metal_ore_min` | food, primary metals, petroleum & coal products, transport equipment, coal, oil & gas, metal ore | "Mining town" nickname when a mining speciality leads |
| harbor | `TPW_WaterTspt` | water transport | port operations (ANZSIC 5211) sit inside `TPW_Tspt_supt_Svs` with airport operations, so they are left out; keep usaciv's water test |
| theater_square | `ArtsR_Creative_PAA`, `ArtsR_Heritage_ac`, `IMT_MotionP_SR_Act`, `IMT_Brdcast_ex_Inet` | performing arts, museums & heritage, film, broadcasting | |
| entertainment_complex | `ArtsR_Gambling_ac`, `ArtsR_Sports_rec_ac`, `AcFd_Accomm` | casinos & gambling, sport & recreation, hotels | |
| aerodrome | `TPW_Air_space_tspt` | air transport | aerospace manufacturing is not separable (`Mnf_Transpt_equip` mixes cars, ships and aircraft) |
| government_plaza | `PubAS_PubAdm`, `PubAS_PO_S_and_R_Svs` | public administration, public order and safety | Canberra: "Capital city" |
| encampment | `PubAS_Defen` | defence | **includes uniformed ADF members** (Census counts everyone employed), unlike QCEW; military.json is not needed for this |
| aqueduct | `EGWWS_ElecSup`, `EGWWS_GasSup`, `EGWWS_WatSup_SDS`, `EGWWS_WasteCTDS` | power, gas, water, waste | whole division D |
usaciv's rule (LQ ≥ 1.25 and ≥ 1,000 jobs or ≥ 1% of city jobs; speciality LQ ≥ 3) can be kept unchanged. "×2.0"-style map
labels = the district `lq` rounded to one decimal. The "College town" IPEDS fallback has no AU need: Census cells are never
withheld. `counties` (per-SA2 districts) can use the same columns on the SA2 pack.

#### Economy tab (≈ GDP by industry)
- The M1 method (`Method: city GDP estimate`) already gives **GVA by ANZSIC division per city** (`GVA_ind[c,i]`), plus
  ownership of dwellings and taxes, from 5220.0 State Accounts 2025-26 × WPP jobs shares. **That is enough for the
  Economy tab**: GDP, rank, share of national GDP, and GDP by industry with ×AU.
- ×AU denominator: Australia's industry GVA from the State Accounts Australia workbook
  `.../2025-26-financial-year/5220010_Annual_AUS.xlsx` (HEAD 200, 157 KB, 2026-12-01), or Σ of the eight states (equal by
  construction).
- Caveats for the Almanac: (1) inside a state, a city's industry mix of GVA is its jobs mix weighted by the state's output
  per worker, so **the Economy ×AU is close to the Workforce ×AU** and adds little new information; say so rather than
  present it as an independent measure. (2) Every figure is ≈. (3) Dwellings GVA follows population, not jobs. (4) Mining
  output in a city reflects head-office jobs only if they are coded to mining (they often are not).

#### Resources tab
Nothing new is needed. Every site in the resource types above has coordinates (power stations, batteries, mines from GA;
LNG hand-placed ≈). The tab lists items whose `cbsa` is the city (resources.json rule: the city whose member SA2 holds the
cell centre). Exception: NEM wind, solar and battery plants with no GA point cannot be listed (open issue 1).

### M3 summary: what is dropped and why
- **Coal mines by annual production (≥ 2 Mt/yr):** no national per-mine production (Qld file unscriptable, NSW not open)
  → replaced by an AIMR resource-size threshold.
- **Mine operator:** in neither GA file → `detail` has no operator.
- **Offshore gas fields:** no current official point or field dataset → dropped (platforms file is from 2014).
- **Nuclear, geothermal, oil plays, silver, PGM, molybdenum:** none in Australia, or by-products only.
- **Alumina refineries:** only 2019 GA data → dropped for M3.
- **WA/NT batteries:** GA battery layer is NEM-only → not mapped.
- **Wonder visitor numbers and ranking:** no national World Heritage visits data → rank by inscription order.

### M3 open issues (need a human decision or more work)
1. **New wind, solar and battery plants have no official coordinates.** GA covers about half of current NEM wind and
   about 60% of solar capacity. Options: (a) map GA only and say "as mapped by Geoscience Australia" (honest, understated);
   (b) OpenStreetMap power plants via Overpass (ODbL: attribution and share-alike for the derived database);
   (c) Open Electricity (API key, CC BY-NC 4.0: only if auciv is non-commercial); (d) CER REC Registry power-station list
   by postcode → ABS POA centroid (not opened; **UNVERIFIED**). Recommendation: (a) for M3, (b) as a follow-up if the
   licence is accepted.
2. **UNESCO CC BY-SA 4.0**: use it for criteria and descriptions (SA obligation on wonders.json) or stay with DCCEEW only
   (recommended).
3. **AEMO licence wording** for NEMWEB: confirm the "any purpose with attribution" permission by hand (site blocks fetches).
4. **GA REST access from the pipeline** (CloudFront 403 for curl/urllib user agents): test, then fall back to eCat
   downloads or contact GA.
5. **Districts pay and 1-yr change** from JiA are by residence and 2023-24: accept with ≈, or set to null.
6. **Convict Sites point**: area rule (Darlington) vs curated (Port Arthur).
7. **Uluṟu-Kata Tjuṯa art**: emblem only (recommended) vs distant silhouette; art director to decide.
8. **Thresholds** above are proposals; the pipeline should print counts per type so they can be tuned once.

## M4: commerce (ports, airports, freight), defence bases, advisor data (checked 2026-12-01)

Scope set by the user for M4: ports, airports and freight from official data with usaciv-style thresholds; Defence =
only major bases named on Defence's own websites, one generic site per base with its service branch (no units,
capabilities or headcounts); and any advisor data not yet vetted in M0–M3. Downloads used for checking are in the
session scratchpad only.

### M4 notes that apply to every entry below
- **Three Commonwealth hosts refuse scripted clients**, so none of them can be a pipeline source, and the pipeline must
  not work around them:
  - `www.bitre.gov.au` and `www.infrastructure.gov.au` (Akamai): plain `curl`, `curl --http1.1` and Python `urllib`
    get a reset HTTP/2 stream (curl exit 92) or a hang, even for `robots.txt`; the fetch tool times out too.
  - `www.defence.gov.au`, `www.army.gov.au`, `www.navy.gov.au`, `www.airforce.gov.au`: the same behaviour (`www1.` and
    the bare domain only 301-redirect to `www.`).
  - `catalogue.data.infrastructure.gov.au` (the National Freight Data catalogue): Azure Front Door WAF HTTP 403 for curl
    and the fetch tool. `datahub.freightaustralia.gov.au` does not answer either.
  What *does* work key-free with an honest user agent: **data.gov.au** (CKAN API and BITRE's own mirrored CSVs),
  **spatial.infrastructure.gov.au** (the Department's ArcGIS server), **geo.abs.gov.au**, **data.api.abs.gov.au**, and
  GA's eCat API and CloudFront downloads (`d28rz98at9flks.cloudfront.net`). Everything below uses only these.
- **BITRE licence:** BITRE's data.gov.au datasets are **CC BY 3.0 AU** (`license_id` `cc-by`, title "Creative Commons
  Attribution 3.0 Australia"). Proposed Almanac line: `Bureau of Infrastructure and Transport Research Economics (BITRE),
  <dataset> (data.gov.au), CC BY 3.0 AU.` The exact attribution wording BITRE asks for is on its copyright page, which
  is unreachable: **UNVERIFIED**.
- **Department of Infrastructure licence (Key Freight Routes):** **CC BY 4.0** on every `key-freight-route-*`
  data.gov.au listing. The ArcGIS service's `copyrightText` is "Department of Infrastructure, Transport, Regional
  Development and Communications". Proposed line: `Department of Infrastructure, Transport, Regional Development,
  Communications, Sport and the Arts, National Key Freight Routes Map (2022), CC BY 4.0.`

---

### bitre_airport_traffic  (replaces: faa_airports [enplanements], in transport_hubs.py)
- Publisher / dataset / vintage: BITRE, *Airport traffic data* (data.gov.au `airport-traffic-data`, modified
  20 Oct 2026). Annual files by **year ended June 1986–2024** (latest = **FY2023-24**; the resources were last replaced
  7 Nov 2024). BITRE's own site has a newer annual workbook (to 2024-25, per search results) but is unreachable to scripts.
  The monthly files run to **June 2026** but cover only 21 airports.
- Direct download URL(s) (prefix `https://data.gov.au/data/dataset/cc5d888f-5850-47f3-815d-08289b22f5a8/resource/`):
  - Passengers, years ended June: `b90f4957-1fc7-405e-92ba-8183e7395089/download/yej_pax_web.csv`
  - Aircraft movements, years ended June: `ffeb5841-82c9-4518-aed4-622d100a1bfd/download/yej_acm_web.csv`
  - Monthly passengers, 20 major airports + "All Australian Airports": `38bdc971-cb22-4894-b19a-814afc4e8164/download/mon_pax_web.csv`
  - Notes: `0b22c80c-b05b-41f1-b6e5-4cd81eb5f1bf/download/annualnotes.txt`
  - Discover through CKAN: `https://data.gov.au/data/api/3/action/package_show?id=airport-traffic-data`.
  - Years-ended-December files exist too but stop at 2020; do not use.
- Format & approx size: CSV, 236 KB (pax) and 204 KB (movements). Header `AIRPORT,Year_Ended_June,Rank,Dom_Pax_In,
  Dom_Pax_Out,Dom_Pax_Total,Int_Pax_In,Int_Pax_Out,Int_Pax_Total,Pax_In,Pax_Out,Pax_Total` (movements: `..._Acm_...`).
  `AIRPORT` is an upper-case name ("SYDNEY", "AYERS ROCK"); there is no airport code. First rows are "TOTAL AUSTRALIA".
- Licence: CC BY 3.0 AU (see notes).
- Geography: point (airport), named only. Placed with `ga_major_aviation_terminals` (below).
- Fields → usaciv concept: `Pax_Total` (passenger movements, arrivals + departures, revenue passengers on scheduled
  services) → `enplanements` slot. **Not the same measure as FAA enplanements**: a domestic passenger counts twice
  (once at each end), an international passenger once. Label it "passenger movements" in the UI; keep the key name.
  `Int_Pax_Total` → share international. `Acm_Total` → aircraft movements (new optional field). Prior year (FY2022-23)
  → `enplanements_prev`.
- Caveats: scheduled (RPT) services only; **Avalon is excluded** "for commercial-in-confidence reasons" (BITRE notes);
  "figures may include estimates"; ranks shown only for airports ≥ 50,000 passenger movements (the latest year has
  `Rank` = "-", so compute the rank). FY2023-24 vs the M1–M3 vintages: say so in the Almanac.
- Verified on 2026-12-01: CKAN `package_show`; downloaded all four CSVs (HTTP 200, `text/csv`) and the notes; parsed the
  annual pax file: 101 airports in FY2023-24; counts ≥ 1 M = 14, ≥ 250 k = 29, ≥ 100 k = 47, ≥ 50 k = 63. Top: Sydney
  40,567,873 (15,847,476 international), Melbourne 34,842,260, Brisbane 22,234,133, Perth 12,786,968, Adelaide 8,248,761.

### bitre_intl_city_pairs  (replaces: faa_airports [all-cargo landed weight])
- Publisher / dataset / vintage: BITRE, *International Airlines – Traffic by city pairs* (data.gov.au
  `international-airlines-traffic-by-city-pairs`), monthly Jan 1985 – **June 2026** (resource modified 30 Sep 2026).
- Direct download URL: `https://data.gov.au/data/dataset/d9fbffaa-836f-4f52-80e8-324249ff269f/resource/ebcafd83-9514-4f72-a995-fe7ee90cb9da/download/city_pairs.csv`
- Format & approx size: CSV, 7.8 MB. Columns `Month, AustralianPort, ForeignPort, Country, Passengers_In,
  Freight_In_(tonnes), Mail_In_(tonnes), Passengers_Out, Freight_Out_(tonnes), Mail_Out_(tonnes), Passengers_Total,
  Freight_Total_(tonnes), Mail_Total_(tonnes), Year, Month_num`. `Month` changes format over time ("Jan-85", later an
  Excel serial such as 46174), so use `Year` + `Month_num`.
- Licence: CC BY 3.0 AU.
- Fields → concept: Σ `Freight_Total_(tonnes)` over the financial year by `AustralianPort` → airport `cargo_t`
  (**international** air freight, tonnes, in + out; new key, since FAA's `cargo_lbs` is landed weight). FY2023-24:
  Sydney 520,440 t, Melbourne 313,190, Brisbane 94,219, Perth 85,141, Adelaide 15,375, Cairns 2,304, Toowoomba Wellcamp
  1,678, Gold Coast 719, Darwin 254; the rest < 25 t. 14 Australian ports in total (incl. Norfolk Island, off map).
- Caveats: international scheduled services only; freight carried on a flight number between two foreign ports is not
  included. Domestic air freight by airport is published only for the five largest cities (`dom_cargo_web.csv` in
  `domestic-airlines-top-routes-and-totals`: monthly tonnes for Adelaide, Brisbane, Melbourne, Perth, Sydney since 2010),
  so a national "all cargo" figure per airport does not exist. Recommend `cargo_t` = international only, labelled so.
- Verified on 2026-12-01: downloaded (HTTP 200) and summed FY2023-24 and FY2025-26 by Australian port.

### ga_major_aviation_terminals  (replaces: faa_airports [NASR airport positions])
- Publisher / dataset / vintage: Geoscience Australia, *Major Aviation Terminals* (eCat
  `cc365600-2952-597d-e044-00144fdd4fa6`), digitised 2012 (`REVISED` = 20120919 on every row).
- Direct download URL: `https://d28rz98at9flks.cloudfront.net/74775/MajorAviationTerminals_v1.csv` (also `.kml`, `.xls`,
  `.gdb.zip`; metadata `MajorAviationTerminalsMetadata_v1.pdf`). Plain curl works (CloudFront).
- Format & approx size: CSV, 21 KB, 113 rows, latin-1. Fields `NAME, CLASS (Domestic | International | Domestic and
  International), AIRPORTCODE (IATA), SUBURB, STATE (full name), SPATIALCONFIDENCE (2–5), LATITUDE, LONGITUDE`.
- Licence: **CC BY 4.0** (the metadata PDF links creativecommons.org/licenses/by/4.0; the data.gov.au/AURIN mirror
  `au-govt-ga-national-major-aviation-terminals-2012-na` says CC-BY-4.0). Attribution as for every `ga_*` entry (M3 notes).
- Fields → concept: one point per IATA code (several terminals share one: take the mean, or the first). Name match to
  BITRE's `AIRPORT`: 45 of the 47 airports ≥ 100 k match by name, with two aliases (**NEWCASTLE → "Williamtown" NTL**,
  **THURSDAY ISLAND → "Horn Island" HID**: BITRE names the town served, GA the airport). **Moranbah and Olympic Dam are
  missing** → use the ABS SAL point of that locality (`abs_sal_points`, below), marked ≈.
- Caveats: terminal buildings, not runway reference points (fine at hex scale). 2012 vintage: airports built since (e.g.
  Toowoomba Wellcamp, 2014; Western Sydney, opening 2026) are absent. Wellcamp is in `kfr_points` (below).
- Verified on 2026-12-01: eCat API record (links listed above); downloaded the CSV (HTTP 200) and metadata PDF; ran the
  name match against BITRE FY2023-24.

### kfr_points  (replaces: usace_ports [port list and positions]; supplements airports)
- Publisher / dataset / vintage: Department of Infrastructure, Transport, Regional Development, Communications, Sport and
  the Arts, *National Key Freight Routes Map*: point layers Major Seaport, Major Airport, Intermodal Terminal (2022; the
  data.gov.au resources are dated 10 Feb 2022, the seaport file re-uploaded 12 Feb 2025).
- Direct download URL(s) (key-free; plain curl works):
  - Service: `https://spatial.infrastructure.gov.au/server/rest/services/KeyFreightRoutes/Key_Freight_Routes/MapServer?f=json`
    (layers 0 Major Airport, 1 Major Seaport, 2 Intermodal Terminal, 3 Road Train Assembly Area, 4 Secondary Freight Route –
    road, 5 Key Freight Route – road, 6 Key Freight Route – rail, 7 NLTN 2020 Road; `maxRecordCount` 10000; formats JSON,
    geoJSON, PBF).
  - Seaports: `.../MapServer/1/query?where=1%3D1&outFields=*&outSR=4326&f=geojson`
  - Airports: `.../MapServer/0/query?...` (same parameters); intermodal terminals: `.../MapServer/2/query?...`
  - Shapefile fallback (Web Mercator): data.gov.au `key-freight-route-seaports` →
    `https://data.gov.au/data/dataset/070adadb-e0be-4585-9748-4c0f1822d782/resource/7260f104-167d-47e1-aab6-c0635274b604/download/major_seaport.zip`
- Format & approx size: GeoJSON points, 8 KB (seaports), 2.6 KB (airports). Fields `OBJECTID, state, name` only.
- Licence: CC BY 4.0 (see notes).
- Counts: **47 seaports** (WA 21, Qld 8, SA 5, Vic 4, Tas 4, NSW 3, NT 2 incl. Amrun, which is in Qld but filed NT),
  14 airports, 40 intermodal terminals.
- Fields → concept: seaport `name`, `state` (upper-case abbreviations; Amrun's state is wrong), point → infrastructure.json
  `ports[]` with `type` "coastal" for all.
- Caveats: the list is a policy map of "nationally significant" freight places, not a throughput ranking. It includes
  offshore oil and gas island terminals (Barrow, Varanus, Airlie, Thevenard Island; Koolan and Cockatoo Island iron ore)
  that may have no land hex within 2 rings; Port Pirie, Eden, Cairns, Lucinda, Karumba and Gove are not in it. No
  update since 2022.
- Verified on 2026-12-01: service JSON (layer list above), `returnCountOnly` for layers 0, 1, 2, 4, 5, 6, field lists,
  GeoJSON queries for layers 0 and 1; downloaded and parsed the three shapefile zips (same names and counts).

### Port throughput: no scriptable official source (decision needed)
usaciv ranks ports by tonnage. The Australian equivalents all exist but none is reachable by a script:
- **BITRE *Australian Sea Freight 2023-24*** (Aug 2025; international 2014-15 to 2023-24, coastal only to 2020-21; per
  search results it has chapter table ZIPs and a "principal ports" figure) is on `bitre.gov.au` (blocked).
- **ABS international trade by Australian port with tonnes** is offered only through the National Freight Data catalogue
  ("ABS data for International Merchandise Trade", licence "not specified" per search results) (blocked). The ABS Data
  API's `MERCH_EXP`/`MERCH_IMP` dataflows have no port dimension (checked: `COMMODITY_SITC, COUNTRY_DEST, STATE_ORIGIN, FREQ`).
- **Ports Australia** trade statistics: the old page 404s; `/state-of-trade` has only national headline figures (1.6 bn t,
  $650 bn) and PDF reports; terms not open.
- State sources (Qld TMR, WA DoT, Pilbara Ports, NSW Ports) are partial, in different formats, and Qld/TMR returned 403/WAF.
**Recommendation:** M4 ports = the 47 `kfr_points` seaports with `tons: null` and `rank: null`, labelled "Key freight
port (National Key Freight Routes Map, 2022)", drawn with one icon size. Then ask BITRE (bitre@infrastructure.gov.au) for
a scriptable copy of the ASF port tables. A hand-copied table vendored into the repo would break the "every download
through `Source.download()`" rule, so it needs the user's explicit OK.

### kfr_routes  (replaces: faf5 [trade routes] as drawn lines; natural_earth_roads stays the base road/rail art)
- Publisher / dataset / vintage: same service as `kfr_points`; layers **5 Key Freight Route – road** (357 features),
  **6 Key Freight Route – rail** (426), 4 Secondary Freight Route – road (12). 2022.
- Direct download URL(s): `.../MapServer/5/query?where=1%3D1&outFields=*&outSR=4326&maxAllowableOffset=0.01&geometryPrecision=3&f=geojson`
  (543,666 bytes, all 357 features, no `exceededTransferLimit`); layer 6 the same (317,021 bytes, 426 features).
  Shapefile fallbacks: `key_freight_route_road.zip` (7.8 MB), `key_freight_route_rail.zip` (4.5 MB) on data.gov.au.
- Format: GeoJSON MultiLineString. Road fields `state, name, RouteNumbe, Manager, Shape_Length`
  ("Great Eastern Highway", "M1", "Main Roads Western Australia"); rail fields `state, Shape_Length` only (no line names;
  41 rail features have an empty `state`; road `state` mixes "Qld"/"QLD").
- Licence: CC BY 4.0.
- Fields → concept: rasterise to hex links exactly as infrastructure.json does for roads/rail (new road class / rail tier
  "Key freight route", or a separate `freight` link list). **No volumes, values or origin–destination pairs.**
- Verified on 2026-12-01: queries and counts above; parsed the shapefile DBFs (field values above).

### Freight flows (trade.json): dropped
There is **no official, open, scriptable origin–destination freight table** for Australia:
- ABS *Survey of Motor Vehicle Use* (last 2020, ceased) and *Road Freight Movements* (2014) O-D data are TableBuilder only
  (application/login).
- BITRE *Freightline*, interstate corridor tables and the *Australian aggregate freight forecasts* are PDFs/XLSX on
  `bitre.gov.au` (blocked); the forecasts are national totals by mode anyway.
- The National Freight Data Hub catalogue and data hub are blocked; its data.gov.au organisation has only rest areas,
  roadworks, traffic counts and the forecasts PDF.
So **trade.json (FAF-style valued flows between zones) is dropped for M4**; the Commerce advisor's "trade routes" are
the Key Freight Routes lines (no volumes) plus, optionally, air passenger routes:

### bitre_domestic_city_pairs  (optional; air passenger routes, not freight)
- Publisher / dataset / vintage: BITRE, *Domestic Airlines – Top Routes and Totals* (data.gov.au
  `domestic-airlines-top-routes-and-totals`), monthly Jan 1984 – **July 2026** (modified 15 Oct 2026).
- Direct download URL: `https://data.gov.au/data/dataset/c5029f2a-39b3-4aef-8ae1-73e7962f6170/resource/677d307f-6a1f-4de4-9b85-5e1aa7074423/download/dom_citypairs_web.csv`
  (2.2 MB). Same package: `dom_cargo_web.csv` (domestic air cargo, five cities, monthly tonnes from 2010).
- Fields: `City1, City2, Month, Passenger_Trips, Aircraft_Trips, Passenger_Load_Factor, Distance_GC_(km), RPKs, ASKs,
  Seats, Year, Month_num`. City names match `bitre_airport_traffic` `AIRPORT`.
- Licence: CC BY 3.0 AU.
- Counts: FY2023-24 has 78 city pairs (BITRE publishes "top routes" only); 40 have ≥ 250,000 passengers a year, 28 ≥
  500,000. FY2025-26: 80 pairs (Melbourne–Sydney 8,080,486; Brisbane–Sydney 4,429,241; Brisbane–Melbourne 3,696,255).
- Use (proposal): Commerce advisor "Air routes" layer: pairs ≥ 250,000 passengers/yr, drawn as great-circle arcs with width
  by passengers, in the same year as the airport file. It must be labelled "air passengers", never "freight".
- Verified on 2026-12-01: CKAN `package_show`; downloaded and aggregated.

### Commerce: thresholds and expected counts (proposal)
| Layer | Source | Measure (unit) | Year | Inclusion rule | Expected count |
|---|---|---|---|---|---|
| Airports | `bitre_airport_traffic` + `ga_major_aviation_terminals` (+ SAL ≈ for 2) | passenger movements (count); aircraft movements; international freight (t) | FY2023-24 | **≥ 100,000 passenger movements**, plus any airport with **≥ 1,000 t international freight** (adds Toowoomba Wellcamp, placed from `kfr_points`) | **48** |
| Airport tiers (`hub`) | same | passenger movements | FY2023-24 | L ≥ 10 M (4: Syd, Mel, Bne, Per); M 1–10 M (10); S 250 k–1 M (15); N 100–250 k (18); Wellcamp `null` | — |
| Ports | `kfr_points` | none (tonnes null) | 2022 list | every Major Seaport whose point has a land cell within 2 hexes | ≈ 41–47 |
| Freight routes | `kfr_routes` | none | 2022 | all key freight road + rail lines, rasterised to hex links | 357 road + 426 rail features |
| Air routes (optional) | `bitre_domestic_city_pairs` | passengers/yr | FY2023-24 | ≥ 250,000 | 40 |
| Freight flows | — | — | — | dropped (no open O-D data) | 0 |

usaciv's primary-airport cut (10,000 enplanements) on a grid 15× larger gives about 380 airports; ≥ 100,000 movements
(≈ 50,000 passengers) keeps every regional hub people would recognise without filling the outback with mine strips.

---

### Defence bases (military.json `installations`)

#### Inclusion rule (proposal)
**One site per entry in Defence's "Base induction" directory** (`https://www.defence.gov.au/about/locations-property/base-induction`),
which is Defence's own public list of its bases (the directory reports "1 - 12 of **64** bases", per a 2026 search
snippet; an older snippet says 65). Branch from the base's name or Defence page: "RAAF Base/RAAF …" → `air_force`,
"HMAS …" → `navy`, "… Barracks", "… Military Area", "Lavarack/Gallipoli/…" → `army`, multi-service precincts (e.g.
"Edinburgh Defence Precinct", "Metropolitan Adelaide and Regional Sites", "Metropolitan Perth and Regional Sites",
"Tasmania") → `joint` with the name Defence uses. Drop entries that are not bases (the "National base induction" form)
and overseas entries (the directory has an "International" filter). Expected **≈ 55–64 sites**, i.e. tens, not hundreds.
Show nothing but name, branch, state and point; no `tier`, `area_km2`, `ranges` or personnel per base.
- Cross-check lists, same publisher: Defence Annual Report web table **D.7 "Major Defence establishments and bases"**
  (by state and federal electorate; 2022-23 edition at `.../sites/default/files/2023-11/Defence-Annual-Report-2022-23-web-table-D7.pdf`),
  Defence's **"Air bases"** page (`.../about/locations-property/aircraft-noise/air-bases`, grouped as main operating,
  forward operating and training bases), and Defence's statement (2026-27 estate document, per search) that the estate
  has "70 major bases".
- **The list could not be read in this pass**: every defence.gov.au/army/navy/airforce page refuses scripted clients and
  the fetch tool (see M4 notes). Individual Base induction pages are indexed (seen in search results: Edinburgh Defence
  Precinct, Gallipoli Barracks, Kokoda Barracks, RAAF Darwin, RAAF Tindal, HMAS Cairns, Singleton Military Area,
  Puckapunyal Military Area, Albury Wodonga Military Area, Metropolitan Adelaide and Regional Sites, Metropolitan Perth
  and Regional Sites, Tasmania). The full list must be copied by a person from the directory into a frozen, cited
  pipeline config (like `lng_plants`), with the date read. **Count UNVERIFIED.**
- Defence Estate Audit / "Delivering the Future Estate" divestments (2026) may remove bases: freeze the list with its date.

#### Licence of the Defence websites
defence.gov.au's copyright page (per search results; page unreachable, **UNVERIFIED** by direct reading): material is
© Commonwealth, **all rights reserved** beyond the Copyright Act; unaltered reproduction for personal, non-commercial use
only; no use implying Defence endorsement; imagery licences via imagery.copyright@defence.gov.au. **No Creative Commons
licence.** The airpower.airforce.gov.au and dst.defence.gov.au copyright pages are similar. Base names, branches and
towns are **facts**, which this does not restrict, so the list itself is usable; do not copy page text, crests, badges,
photos or descriptions. Almanac: "Base names from the Department of Defence Base induction directory (read <date>);
positions are locality centroids (ABS), not base boundaries."

#### abs_sal_points  (coordinates for bases, ≈; also the 2 airports GA lacks)
- Publisher / dataset / vintage: ABS, ASGS 2021 **Suburbs and Localities (SAL)**, point layer `SAL_PT`.
- Direct download URL: `https://geo.abs.gov.au/arcgis/rest/services/ASGS2021/SAL/MapServer/2/query?where=sal_name_2021%20IN%20(...)&outFields=sal_code_2021,sal_name_2021,state_code_2021&outSR=4326&f=json`
  (15,353 SAL points; query by name, never all at once).
- Licence: CC BY 4.0 (`copyrightText`; ABS notes at the top of this file).
- Method: each base → the SAL named in its Defence page title or street address (several bases are SALs themselves:
  "Singleton Military Area", "Holsworthy", "Puckapunyal", "Kapooka", "Bandiana", "Enoggera", "Amberley", "Tindal",
  "Edinburgh", "Garden Island (WA)", "Nowra Hill", "Crib Point", "Campbell" (Duntroon/ADFA), "Russell" (Defence HQ)).
  Mark every point ≈ (`estimates: ["point"]`) and set `point_basis: "locality"`. Disambiguate duplicates by state (SAL
  names carry a "(WA)" style suffix).
- Caveats: a SAL point is the locality's area centroid; for large SALs (Singleton Military Area, Puckapunyal) it is inside
  the training area, which is right; for town SALs the base may be several km away (fine at 50 km hexes).
- Verified on 2026-12-01: service JSON (layers 0 SAL, 1 SAL_GEN, 2 SAL_PT; copyright CC BY 4.0), field list, count, and a
  name query returning the 15 SALs above with points (e.g. Singleton Military Area 151.180, −32.705; Tindal 132.380, −14.526).

#### Official Defence spatial data found (airfields only; cross-check, not the primary source)
- **Defence Airfields – Australian Noise Exposure Forecast (ANEF)**, Department of Defence, data.gov.au
  `defence-airfields-australian-noise-exposure-forecast-anef`, KML 5.0 MB (2021),
  `https://data.gov.au/data/dataset/ed102748-0701-4d38-b2eb-a8b1d009ee9f/resource/08c1fe7b-b3b3-4da7-b098-724c51cb77e1/download/australian-defence-airfields-anef-anec.kml`,
  **CC BY 3.0 AU**. 190 contour placemarks for 14 airfields (RAAF Amberley, Darwin, East Sale, Edinburgh, Gingin, Pearce,
  Point Cook, Richmond, Scherger, Tindal, Townsville, Williamtown; HMAS Albatross; Oakey Army Aviation Centre). Some
  placemarks are mislabelled (the "Amberley" and "Townsville" contour bounding boxes centre near −30.1° and −23.4°), so
  it is **not safe** as a coordinate source without checking each contour.
- **Defence Aviation Area Regulations** (data.gov.au `defence-aviation-area-regulations`, KML 3.1 MB, May 2021, CC BY 3.0
  AU): height-limit zones; placemark names are rule text ("All Structures higher than 45m require approval"), not bases.
- No public Defence estate point or boundary dataset (a MIRTA equivalent) was found on data.gov.au or GA eCat; GA's
  Composite Gazetteer licence is still unresolved (see M0 `ga_composite_gazetteer`), so SAL points are recommended.

#### military.json state and national figures: reuse Census G22
- `abs_census_gcp_2021` (already vetted), table **G22** "Australian Defence Force service by age by sex":
  `P_Current_ADF_Regular_Tot`, `P_Current_ADF_Reserves_Tot`, `P_Prev_ADF_Ncs_Tot`, `P_Tot_Tot` (checked in the GCCSA pack:
  Greater Sydney 9,985 regular, 3,207 reserves of 4,267,941 aged 15+). Also on the ABS Data API as `C21_G22_SA2` (+ LGA,
  SUA, UCL …), dimension `ADFP` codes 1 Regular, 2 Reserves, 3 Previously served.
- Use: `states[*].personnel` → **serving ADF members by place of residence, Census 2021** (regular / reserves / total),
  replacing DMDC; city Encampment test (b) uses the same columns (the ACS `B23025_006` equivalent). Mark the vintage.
- **Dropped:** per-base personnel (never published, and out of scope by user decision), Defence civilian workforce by
  state and Defence spending by state (the Annual Report has workforce tables, but defence.gov.au is unreachable, and
  there is no OLDCC-style spending-by-state dataset), `ranges`, `tier` by area.

---

### Advisor data needs beyond M1–M3
| Advisor | Needs | Source | Status |
|---|---|---|---|
| Economy | GSP growth over time per state | `abs_state_accounts` 5220001 `Data1`: "<State> ; Gross state product: Chain volume measures ;" and "... - Percentage changes ;" (also per capita and real gross state income), FY1989-90 to 2025-26 (column A serials 33025 → 46174, 37 years) | **covered by the M1 file**; no new download |
| Economy | metro growth vs output | `abs_erp_regional` (2001–2025) + the ≈ city GDP | covered |
| Prosperity & Housing | rent, income, dwelling prices | M1/M2 sources | covered |
| Commerce | ports, airports, freight | this section | new (above) |
| Energy & Resources | sites by state | resources.json (M3) | covered |
| People | growth, density, age, born abroad | `abs_erp_regional`, GCP | covered |
| Knowledge | degrees | GCP G49 | covered (broadband dropped in M2) |
| Culture | wonders, faith, wellbeing | M2/M3 | covered |
| Culture | disasters by year and type (usaciv: FEMA + NOAA $1B events) | `nema_drfa_activations`: `disaster_start_date`, `hazard_type`, `STATE`, `agrn` give activations per year and hazard per state since Sept 2017 | **covered by the M2 file**; NOAA-style **costs dropped** (ICA catastrophe list is not openly licensed; terms in its website disclaimer, **UNVERIFIED**) |
| Land | land cover shares | world.json | covered |
| Military | bases, serving members | this section (G22 reused) | new list (manual), data reused |
| Explorer | any field above | — | covered |

No new statistical dataset is needed beyond the commerce and defence entries above.

### M4 summary: what is dropped and why
- **Port tonnage / TEU and port rank:** BITRE, the freight data catalogue and Ports Australia are not scriptable → ports
  shown without throughput (null) unless the user approves a vendored table or BITRE provides access.
- **Freight flows with volumes (trade.json):** no open O-D data → dropped; key freight routes drawn without volumes.
- **Domestic air cargo by airport:** published for five cities only → airport cargo = international freight only.
- **FY2024-25 airport figures:** only on bitre.gov.au (blocked) → FY2023-24 from data.gov.au.
- **Per-base anything beyond name, branch, place:** out of scope (user decision); Defence spending/civilians by state:
  no reachable source.
- **Disaster costs (NOAA equivalent):** no openly licensed national dataset.

### M4 open issues (need a human decision or more work)
1. **Defence base list:** a person must copy the Base induction directory (≈ 64 entries) into a dated pipeline config;
   decide how to treat multi-site entries (one point at the principal base vs one per named site; recommended: one).
2. **Ports without tonnage** (recommended for M4) vs a hand-vendored BITRE *Australian Sea Freight* table (needs explicit
   OK) vs contacting BITRE.
3. **Airport vintage:** FY2023-24 for all 48 (recommended, one year) vs FY2025-26 for the 21 monthly airports only.
4. **Air passenger routes** as a Commerce layer: include (labelled, not freight) or leave out.
5. **Contract changes for au-pipeline-engineer / UI:** airports `enplanements` holds passenger movements (two per domestic
   trip), + `cargo_t` (international freight, t) replacing `cargo_lbs`, + `movements`; ports `tons` null; trade.json not
   written; military.json without `ranges`/`tier`/spending, + `point_basis` / `estimates`. All need DATA_CONTRACTS.md first.
6. **BITRE/Defence licence pages** could not be read directly (attribution wording UNVERIFIED).

## Rejected or unusable for M4 (checked 2026-12-01)
- **bitre.gov.au** (airport traffic workbook, Australian Sea Freight, Yearbook tables, Freightline): host resets or hangs
  for scripted clients and the fetch tool.
- **defence.gov.au, army.gov.au, navy.gov.au, airforce.gov.au:** same; usable only for a person to read.
- **catalogue.data.infrastructure.gov.au** (ABS trade by port with tonnes, ASF data): Azure WAF HTTP 403.
- **datahub.freightaustralia.gov.au:** no response.
- **Ports Australia trade statistics:** old page 404; current pages have national headline numbers only.
- **ABS Data API MERCH_EXP / MERCH_IMP:** no port dimension.
- **ABS SMVU / Road Freight Movements O-D:** TableBuilder only (login), last 2020 / 2014.
- **Airport traffic "years ended December" files:** stop at 2020.
- **Domestic Aviation Activity – Cities and Regions** (data.gov.au): ends 2020-21, ASGS 2016 region classes only.
- **ICA catastrophe list:** not openly licensed.
- **Defence ANEF KML as a coordinate source:** mislabelled contours (see above); cross-check only.

## Rejected or unusable for M3 (checked 2026-12-01)
- **whc.unesco.org list XML/XLS/syndication:** Cloudflare JavaScript challenge (HTTP 403) → use data.unesco.org `whc001`.
- **AEMO website files (Generation Information xlsx, ESOO PDFs, copyright page):** HTTP 403 to scripts.
- **Open Electricity API v4 `/facilities/`:** HTTP 401 "Not authenticated" without a key; data licence CC BY-NC 4.0.
  Legacy `data.opennem.org.au/v3/geo/au_facilities.json` redirects (301) and was not followed further.
- **GA Offshore Oil and Gas Platforms (2014):** stale.
- **GA ProcessingPlants (2019):** aluminium, cement and steel only; no LNG; stale.
- **Queensland coal production by mine (data.qld.gov.au):** CC BY 4.0 and current (FY2010–FY2026), but the file download
  returns an AWS WAF challenge. The CKAN API (`/api/3/action/package_show?id=27fefb68-dc98-4300-85b6-465f0df233a8`) works.
- **CER "power stations and projects – accredited" CSV:** only accreditations from 2025–26 (177 rows), postcode not
  coordinates; committed/probable lists have no location.
- **Census income by industry:** WPP has income by occupation (W15–W19) and status in employment (W06), but **no industry ×
  income table**. GCP has none either. TableBuilder needs a login.
- **AEMO `STATIONOPERATINGSTATUS`:** not maintained (Liddell still "COMMISSIONED"); use DUID end dates.


## Rejected or unusable for M2 (checked 2026-12-01)
- **Census commuting distance / travel time 2021:** travel time not asked; DTWP distance is TableBuilder-only (login).
- **DisasterAssist disaster list:** JavaScript-driven SharePoint endpoint, no download; LGAs on HTML pages only.
- **AEMKH "Disaster Events with Category Impact and Location" (data.gov.au):** ends 2014, point locations, CC BY 3.0 AU.
- **PHIDU Social Health Atlas:** CC BY-NC-SA 3.0 AU, PHA geography; not used for Wellbeing or Uninsured.
- **Digital Connectivity Indicators (SA2):** availability, not subscription; not a Broadband equivalent.
- **ERP SA2 area/density columns:** DS0003 Table 1 has none (GCCSA Table 4 does); use `area_albers_sqkm` from ASGS.

---

## Rejected or unusable for M0 (checked 2026-11-30)
- **ABS boundary KML/GeoJSON downloads:** none exist for ASGS 2021 (Shapefile and GeoPackage only).
- **NASA NEO MODIS land cover CSV:** `neo.gsfc.nasa.gov/view.php?datasetId=MCD12C1_T1` now 301-redirects to a generic
  NASA page; the CSV service appears retired.
- **MODIS MCD12C1 via LP DAAC:** needs an Earthdata login, which breaks the key-free rule.
- **ESA WorldCover (Terrascope WMS/WCS, `services.terrascope.be`):** connection reset on three attempts, so unverified. As
  a global 10 m product it would also need GeoTIFF decoding and tiling. CC BY 4.0 per ESA (UNVERIFIED); keep as a last-resort fallback.

## Rejected or unusable for M1 (checked 2026-12-01)
- **WPP DataPack at SUA level:** does not exist (404); build SUAs from the SA2 pack.
- **Long-header DataPacks** at the same download path: 404; the short-header packs plus `Metadata/` descriptors suffice.
- **Rent ≥30% of income in the GCP DataPacks:** not present (no G table carries RAID); use `rdh_rent_affordability`.
- **Census home values:** no such question; see `abs_dwelling_prices` for the null-or-official policy.
- **Labour Force for cities:** no SUA estimates (GCCSA/SA4 only in the detailed release, not checked); cities use Census.
- **Commercial home-value and regional GDP data** (CoreLogic, Domain, SGS, REMPLAN/.id): licensed, not open; not used.
