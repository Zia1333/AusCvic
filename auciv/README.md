# auciv: Australia as a strategy game, built from real data

This folder is the auciv app: a turn-based, 4X strategy-style hex map of the real Australia, built only from public data. It is
an Australian port of **[usaciv](https://karpathy.ai/usaciv)** by **Andrej Karpathy** (MIT, see [LICENSE](LICENSE)).

**The project overview is in the [root README](../README.md).** It covers features by milestone, how real data is
handled, branches and respect for First Nations places. Every dataset and its required attribution is in
[CREDITS.md](CREDITS.md). This file covers working on the code.

It is a static site: plain ES modules and Canvas 2D, with no framework, no npm and no build step. The data comes from a
small Python pipeline that uses only the standard library and needs no API keys.

## Quick start

You need [uv](https://docs.astral.sh/uv/), which fetches Python 3.11+ for you. Run everything from this folder.

```bash
uv run python -m pipeline serve        # http://127.0.0.1:8765
```

The built data in `web/data/` is committed, so that is all it takes to run it. `web/` is a self-contained static site.

```bash
uv run python -m pipeline all          # download (cached) → process → build web/data/*.json → check
uv run python -m pipeline package      # → auciv.zip: web/ without dev pages, plus auciv-source.zip
```

Downloads are cached in `data/raw/`. Later runs reuse them, and `--offline` never touches the network.

## How it works

```
pipeline/
  core/       shared plumbing: cached downloads with a provenance manifest (fetch.py), the Source base class,
              projection (geo.py, Australian Albers), hex grid (hexgrid.py), atomic JSON IO (store.py)
  sources/    one module per data source: fetch() raw files, process() → data/interim/<id>.json
  build/      builders that put the sources onto the hex map → web/data/*.json
  config/     frozen, dated lists for sites that refuse scripts (Defence bases, their localities)
  check.py    validates web/data against docs/DATA_CONTRACTS.md and prints a data-quality report
tests/        unittest suite (standard library only) and hand-made fixtures
web/
  js/         main.js (app shell), camera, hex grid (mirrors pipeline/core/hexgrid.py), render/ and render/art/,
              ui/ (panels, lenses, Almanac, minimap), app/ (API, search, sharing, URL state),
              ext/ (City View, Advisors, map layers)
  data/       the generated JSON the browser loads
  dev/        the art gallery (/dev/art.html)
docs/         DATA_CONTRACTS.md: the shape of every web/data file, shared by pipeline and browser
```

The flow is always **source → interim → builder → web/data**:

- **Sources** know nothing about hexes or the UI. Any `Source` subclass with a `SourceInfo` (title, publisher,
  licence, vintage, use) is discovered automatically.
- **Builders** put data onto the shared hex grid (50 km corner to corner). They declare `REQUIRES` and
  `PRODUCES`, run in dependency order, and are skipped when they are up to date.
- **`catalog`** writes `sources.json` from the source registry and download manifests (URL, sha256, size, date).
  This is the Almanac's bibliography and the basis of [CREDITS.md](CREDITS.md).
- **`check`** is the gate. Every line is PASS, NOTE, WARN or FAIL, and any FAIL exits 1.
- The region is `au` by default (`[tool.auciv] region` in `pyproject.toml`). The original US sources are still in
  the code, and `--region us` selects them.

The City View, the Advisors and the map layers are **extensions** on a small browser API (`web/js/app/api.js`,
documented in `docs/DATA_CONTRACTS.md`): `registerStaticLayer`, `registerOverlay`, `registerMode`, `addMapToggle`,
`loadData` and `setHighlight`.

### Commands

```bash
uv run python -m pipeline list                        # sources and builders (in build order)
uv run python -m pipeline fetch [source …]            # download raw files (cached; --force re-downloads)
uv run python -m pipeline process [source …]          # raw → data/interim/<source>.json
uv run python -m pipeline build [builder …] [--deps]  # interim → web/data; up-to-date builders are skipped
uv run python -m pipeline build --force               # rebuild everything
uv run python -m pipeline check                       # validate web/data + data-quality report (exit 1 on FAIL)
uv run python -m pipeline all [--offline]             # fetch + process + build + check
uv run python -m pipeline serve [--port 8765]         # serve web/
uv run python -m pipeline package                     # auciv.zip
uv run python -m pipeline credits                     # regenerate the dataset tables in CREDITS.md from sources.json
uv run python -m unittest discover -s tests           # tests
```

### Adding a data source

1. Vet it first in `docs/AU_SOURCES.md` (at the repo root). Check the licence, and avoid share-alike, non-commercial
   or key-only sources.
2. Write `pipeline/sources/<name>.py` with a `Source` subclass and a `SourceInfo` whose `license` holds the exact
   attribution wording.
3. Agree any new JSON shape in `docs/DATA_CONTRACTS.md` before writing code. Then use the source from a builder.
4. Run `fetch`, `process`, `build --deps <builder>` and `check`. Then run `credits` to add the dataset to `CREDITS.md` (a new publisher or licence must first be added to
   `pipeline/credits.py`).

## Reading the map honestly

- **Yields are names for real figures.** Gold is GDP (State Accounts; ≈ for cities). Food, Production, Science and
  Culture are Census 2021 worker counts by industry.
- **Positions are schematic.** Each hex covers about 1,600 km². Roads and rail are generalised, and hand-placed
  points and locality centroids are marked ≈.
- **Missing data stays missing.** It is null, never 0, and estimates carry ≈.
- **Selections are rules, not opinions.** The rules for wonders, airports, ports and bases are stored in the data
  files and shown in the app.

## Licence

The code is MIT-licensed ([LICENSE](LICENSE)), and the original copyright of Andrej Karpathy is kept. The licence
covers the code, not the data; see [CREDITS.md](CREDITS.md). Every glyph, icon and texture is original and drawn
in code. The project is not affiliated with or endorsed by Andrej Karpathy, any game publisher, or any data publisher.
