# auciv: vetted Australian data sources

Owned by au-data-researcher. One entry per source; each lists the usaciv source id(s) in
`auciv/pipeline/sources/` that it replaces. Anything not opened and checked is marked **UNVERIFIED**.

Milestone coverage so far: **M0 base map** (boundaries, elevation, land cover, Natural Earth, place points).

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

## Rejected or unusable for M0 (checked 2026-11-30)
- **ABS boundary KML/GeoJSON downloads:** none exist for ASGS 2021 (Shapefile and GeoPackage only).
- **NASA NEO MODIS land cover CSV:** `neo.gsfc.nasa.gov/view.php?datasetId=MCD12C1_T1` now 301-redirects to a generic
  NASA page; the CSV service appears retired.
- **MODIS MCD12C1 via LP DAAC:** needs an Earthdata login, which breaks the key-free rule.
- **ESA WorldCover (Terrascope WMS/WCS, `services.terrascope.be`):** connection reset on three attempts, so unverified. As
  a global 10 m product it would also need GeoTIFF decoding and tiling. CC BY 4.0 per ESA (UNVERIFIED); keep as a last-resort fallback.
