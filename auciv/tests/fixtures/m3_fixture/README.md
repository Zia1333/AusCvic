# FIXTURE: fake AU M3 data (not real statistics)

Hand-made files in the AU M3 shape of `docs/DATA_CONTRACTS.md` ("AU M3"). Front-end agents can use them to build the
resources layer, the wonder tiles and the City View Districts, Economy, Workforce and Resources tabs before the real
M3 data exists. **Every statistic is invented**: capacities, tonnages, jobs, location quotients' inputs, GDP and areas
are round made-up numbers, and every site name starts with "FIXTURE". Real parts: the AU grid, land and water cells,
the city ids, cells and footprints (committed `web/data/world.json` and `cities.json`), and, for the 3 wonders, the
UNESCO names, inscription years, categories and criteria. Each file carries a top-level `_fixture` marker. Never copy
these files into `web/data/`.

- `resources.json`: 7 types across 5 groups (`coal_plant`, `wind`, `battery`, `lng`, `iron`, `gold`, `lithium`) and
  11 items: per-site, per-hex, per-class and "every operating" thresholds; capacity types (MW, Mt/yr) and resource-class
  mineral types (`value_class`, `value_text`, never summed); a curated floating LNG plant on a water cell
  (`offshore`, `estimates: ["point"]`, `value` null, score 0.5); every `score` above 0; and items inside the Sydney,
  Kalgoorlie–Boulder and Townsville footprints (`cbsa`).
- `wonders.json`: 3 World Heritage properties: the Great Barrier Reef (natural, `reef`), Uluṟu-Kata Tjuṯa (mixed, First
  Nations, the non-depictive `country` motif with a `respect_note`) and the Sydney Opera House (cultural,
  `concert_hall`, trade-mark note). The real file has all 21 properties.
- `districts.json`: the 11 AU districts (neutral ids, generic labels such as "Arts precinct"), 19 divisions and 10 subdivisions, rows for Sydney (1GSYD), Canberra (8ACTE)
  and Townsville (3017) with `divisions`, `subdivisions`, `top`, `districts` (with hex `cell`s) and badges. `pay` and
  `change` hold the Jobs in Australia basis text (`pay.text`, `pay.year` a number) with fake `median_pay` and
  `oty_pct` values. A partial file: the real one has every city.
- `economy.json`: patches for the Economy tab, `gdp_by_industry` (19 keys + `dwellings`), `gdp_estimated` and
  `estimates` for the same 3 cities and nation.json `nation`, plus the `dwellings` industry label. Merge them onto the
  M1 fixture rows (`tests/fixtures/m1_cities_fixture/`) by `id`.

Regenerate with `uv run python tests/make_m3_fixture.py`. `tests/test_m3_fixture.py` checks the files against the
contract (with `pipeline/check.py` `check_resources` and the AU M3 checks).
