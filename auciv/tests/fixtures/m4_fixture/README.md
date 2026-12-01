# FIXTURE: fake AU M4 data (not real statistics)

Hand-made files in the AU M4 shape of `docs/DATA_CONTRACTS.md` ("AU M4"). Front-end agents can use them to build the
Commerce and Military advisors, the airports, ports, key-freight-route, air-route and forts layers, and the new
`census` / `gdp_volume` / `disasters` panels before the real M4 data exists. **Every figure is invented**: passenger
and aircraft movements, freight, route volumes, Census shares, GDP series and disaster counts are made up, and every
port, airport and base name starts with "FIXTURE". Real parts: the AU grid, land and water cells, the city ids, cells
and footprints (committed `web/data/world.json` and `cities.json`), and approximate positions of a few real places.
Each file carries a top-level `_fixture` marker. Never copy these files into `web/data/`.

- `infrastructure.json`: 4 listed ports (no tonnage: `rank` and throughput fields null, sorted by state and name),
  6 airports covering the classes L, M, S, N and a freight-only airport with `hub` null, one `locality` (≈) point,
  null `passengers_intl` / `movements` / `freight_t` where "not published"; a fake key freight road (class 0), a
  secondary freight road (class 1) and a rail line as hex links.
- `trade.json`: 3 "Major air passenger routes" between airport zones, unit `passengers`, paths of 2 cells (arcs).
- `military.json`: 4 bases (army, navy, air force, joint) with ≈ locality points and the closed key lists.
- `blocks.json`: `census` for Sydney (1GSYD) and Townsville (3017), `census` + `gdp_volume` + `disasters` for NSW,
  QLD and the nation. Merge them onto the M1 fixture rows by `id` / `abbr`.
- `sources_m4.json`: a FAKE slice of sources.json entries (same shape) for the ids the fixture cites, with
  "Commerce:" / "Military:" `used_for` lines (trade.json's names "major air passenger routes (trade.json)").

Regenerate with `uv run python tests/make_m4_fixture.py`. `tests/test_m4_fixture.py` checks the files against the
contract (`pipeline/check.py` `check_au_m4`, `check_au_m4_blocks`).
