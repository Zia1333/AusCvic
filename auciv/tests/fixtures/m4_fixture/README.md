# FIXTURE: fake AU M4 data (not real statistics)

Hand-made files in the AU M4 shape of `docs/DATA_CONTRACTS.md` ("AU M4"). Front-end agents can use them to build the
Commerce and Military advisors and the ports, airports, freight-route and forts layers before the real M4 data
exists. **Every figure is invented**: throughputs, containers, passengers, movements, air freight and route volumes
are round made-up numbers, and every port, airport and base name starts with "FIXTURE". Real parts: the AU grid,
land and water cells, the city ids, cells and footprints (committed `web/data/world.json` and `cities.json`), and
approximate positions of a few real places so the sites land in sensible hexes. Each file carries a top-level
`_fixture` marker. Never copy these files into `web/data/`.

- `infrastructure.json`: 4 ports (one container port pair with `teu`, one gazetteer ≈ point, Port Hedland outside
  every city footprint so `cbsa` is null) and 5 airports covering the passenger classes L, M and S, with null
  `movements` / `freight_t` where "not published". `roads` and `rail` are `[]` (allowed until decided).
- `trade.json`: 3 routes in `kt`: NSW–VIC and NSW–QLD (road and rail, state zones anchored at the capitals, land
  paths) and Melbourne–Newcastle ports (coastal shipping, a sea path with short land legs at the ends).
  The real file exists only if a freight source is vetted; otherwise it is absent.
- `military.json`: 3 bases (navy with an official point; army and air force with ≈ gazetteer points), the closed
  key lists, and no capability, unit or personnel fields.
- `sources_m4.json`: a FAKE slice of sources.json entries (same shape) for the ids the fixture cites, with
  "Commerce:" / "Military:" `used_for`.

Regenerate with `uv run python tests/make_m4_fixture.py`. `tests/test_m4_fixture.py` checks the files against the
contract (`pipeline/check.py` `check_au_m4`).
