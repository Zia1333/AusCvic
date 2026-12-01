# FIXTURE: fake AU M2 data (not real statistics)

Hand-made files in the AU M2 shape of `docs/DATA_CONTRACTS.md` ("AU M2"), for front-end work on the lens dock,
legend, hex tooltip, Almanac Lenses page and the City View member-SA2 table before the real SA2 data exists.
**Every statistic is invented**: hex values are a made-up function of the distance to the nearest city plus a fixed
wobble; SA2 people and incomes are round numbers. Only the AU grid and land cells, city cells, and the 10 SA2 codes,
names and ABS areas are real. Both files carry a top-level `_fixture` marker and every description starts with
"FIXTURE (fake values)". Never copy these files into `web/data/`.

- `lenses.json`: 4 lenses, one per kind: `density` (int, log, `estimate: true`), `irsd` (index, with `deciles`), `bachelors` (pct),
  `faith_tradition` (category, the 9 AU categories), plus `method`, `national` per lens and `residents` per hex.
  Values cover every AU land cell of the committed world.json grid.
- `counties.json`: 10 SA2 rows (the 9 AU M2 columns + the optional `irsd`, `irsd_decile`) for 2 cities: Townsville (3017) and Canberra (8ACTE). It is a
  partial file: the real one has every mapped SA2 (about 2,450) and world.json `counties` lists them.

Regenerate with `uv run python tests/make_m2_fixture.py`; `tests/test_m2_fixture.py` checks the files against the
contract (with `pipeline/check.py` `check_lenses`, `check_counties`, `check_au_m2_lenses`, `check_au_m2_counties`).
