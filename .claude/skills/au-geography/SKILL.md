---
name: au-geography
description: Australian geography and statistics reference for auciv - ASGS 2021 hierarchy and codes, Australian Albers projection parameters, ABS Census data conventions, and how each usaciv US concept maps to an Australian one. Load whenever translating a US feature, source, or label to Australia.
---

# Australian geography for auciv

## Projection and grid
- **Australian Albers** (EPSG:3577 parameters): standard parallels −18° and −36°, latitude of origin 0°, central
  meridian 132°E, GRS80 ellipsoid. Pass these to `Albers(lat1=-18, lat2=-36, lat0=0, lon0=132)` and to `AlbersEllipsoid`
  (check that the southern-hemisphere maths gives y increasing southward after the origin flip; add a unit test).
- Extent: mainland plus Tasmania is roughly 112°E–154°E and 10°S–44°S, about 4,000 km × 3,700 km. With the original
  25 km hex radius (50 km corner to corner), that's about 95 × 100 hexes, close to the US grid size, so performance should
  be comparable.
- Offshore territories (Christmas Island, Cocos, Norfolk, Lord Howe) are not mapped in v1, the same as Alaska and Hawaii
  in the original. Say so in the Almanac.

## ASGS 2021 hierarchy (ABS)
| Level | Count (approx.) | Use in auciv | US analogue |
|---|---|---|---|
| STE (state/territory) | 8 + Other Territories | state panel, borders, ranks "of 8" | state |
| GCCSA (Greater Capital City) | 8 capitals + "Rest of" | capital-city metros | CBSA (big metros) |
| SUA (Significant Urban Area) | ~100 (10k+ people) | non-capital cities | CBSA (micro/metro) |
| SA4 / SA3 | 108 / 359 | optional coarser lens | — |
| SA2 | ~2,450 | lens unit (default) | county (finer) |
| LGA | ~550 | lens unit when data is LGA-only; disaster data | county |
Codes are strings. STE: 1 NSW, 2 Vic, 3 Qld, 4 SA, 5 WA, 6 Tas, 7 NT, 8 ACT, 9 Other Territories.

## Data conventions
- **Census 2021** is the backbone, standing in for both ACS 1-year and 5-year. The next Census was held in August 2026,
  with first results expected around mid-2027. Plan for a vintage switch.
- The Census uses TableBuilder perturbation, so small cells are randomly adjusted. Sums won't match exactly; state this
  caveat in the Almanac.
- Population growth comes from ABS Estimated Resident Population (ERP) by SA2/LGA, which is annual.
- **GDP gap.** The ABS publishes Gross State Product only; there is no official GDP for cities or SA2s. Options:
  state GSP shared out by employment or income as an estimate, marked ≈ and with the method in the Almanac; or
  "Gold" = total personal income (ATO or ABS Personal Income in Australia, by SA2/LGA). Record the choice in
  DATA_CONTRACTS and the Almanac.

## Concept mapping (US → AU)
| usaciv | auciv |
|---|---|
| ACS occupation and industry (C24010/C24030) | Census OCCP / INDP (G-pack industry and occupation tables), ANZSIC / ANZSCO |
| BLS QCEW location quotients → districts | Census INDP by place of work (DZN/SA2), aggregated to the city |
| FEMA disaster declarations | Disaster Recovery Funding Arrangements activations by LGA (DisasterAssist / NEMA) |
| CDC PLACES wellbeing | PHIDU Social Health Atlas, or AIHW, by PHA/LGA |
| Religion census | Census RELP (religious affiliation): self-reported, unlike the US adherent counts |
| Veterans | Census 2021 ADF service question (new in 2021) |
| Broadband / uninsured | Census internet questions were dropped after 2016, so use an alternative or omit; "uninsured" → private health cover (PHIDU) or omit |
| EIA power plants | AEMO generation information plus Open Electricity (NEM + WEM), Clean Energy Regulator |
| MSHA mines / shale plays | Geoscience Australia OZMIN and the Australian Operating Mines map; GA sedimentary basins |
| FAA airports / USACE ports | BITRE airport traffic data; BITRE / Ports Australia trade statistics |
| FAF freight | BITRE freightline / interstate freight (state-level) |
| NPS parks / NHL | CAPAD protected areas; World and National Heritage Lists (DCCEEW) |
| DoD MIRTA | Defence estate: little public data; hide the Military advisor in v1 unless sources are found |
| NLCD land cover | DEA Land Cover (Geoscience Australia) or ABARES Land Use of Australia |
| ETOPO1 | same ETOPO via ERDDAP with an Australian bbox, or GA bathymetry/topography |
