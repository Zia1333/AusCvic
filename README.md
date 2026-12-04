# auciv: Australia as a strategy game, built from real data

auciv draws the **real** Australia as a turn-based, 4X strategy-style hex map. It is a visualiser, not a game: every
tile, city, resource and number comes from public Australian data, and the in-app **Almanac** cites each one.

It is an Australian port of **[usaciv](https://karpathy.ai/usaciv)** by **Andrej Karpathy**, which does the same for
the United States. The code is forked from usaciv under the MIT licence (see [Licence](#licence-and-credits)). The
controls and look follow the original, and the data has been replaced with Australian sources.

The site is static: plain ES modules and Canvas 2D, with no framework, no npm and no build step. A small Python
pipeline (standard library only) builds the data from public downloads that need no API keys.

## Features

| Milestone | What you get |
|---|---|
| **M0: map** | Australia in Australian Albers (EPSG:3577) on a grid of 50 km hexes. Terrain comes from ETOPO1 relief and DEA Land Cover: savanna, spinifex, mallee, wheat belt, salt lakes, the Alps. It also has state and territory borders, rivers, and neighbouring countries under fog. |
| **M1: cities** | 50 cities: the Greater Capital City Statistical Areas and the larger Significant Urban Areas. Their banners show yields from the 2021 Census and the State Accounts (Gold is GDP, ≈ for cities). The **City View** Citizens tab draws people as pictogram rows by occupation, age, commute, education and origin. There is also a state panel and a national top bar. |
| **M2: lenses and Almanac** | 17 lenses on SA2 small areas, such as income, rent, degrees, SEIFA disadvantage, religion, disasters and land cover, each with a brushable histogram and its caveat. The **Almanac** has a method note for every lens and a Sources page. |
| **M3: resources, World Heritage, districts** | Power stations, batteries, mines, mineral resources and LNG plants. Wonders are Australia's 21 **World Heritage** properties (18 of them on the map). **Districts** come from Census place-of-work jobs (location quotients), and City View gains its Economy, Workforce and Resources tabs. |
| **M4: advisors, commerce, defence** | Ten **advisors** (docked dashboards linked to the map). **Commerce** covers airports (BITRE passenger and freight figures), Key Freight Route seaports, road and rail, and the busiest domestic air routes. **Defence bases** are drawn from Defence's public base directory, one glyph per service. |

**Real data, honestly shown.**
- **Missing stays missing.** An unknown or suppressed figure is null, never 0, and the app says so.
- **Estimates are marked ≈.** Examples are city GDP (each state's output shared out by place-of-work jobs), hand-placed
  points and locality centroids. The method is given next to the figure.
- **Every figure is cited.** The Almanac lists each dataset's publisher, licence, vintage, exact file URLs, retrieval
  dates and checksums. Selections (wonders, airports, ports, bases) follow published rules, which are stored in the data
  files.

## Run it

You need [uv](https://docs.astral.sh/uv/), which installs Python 3.11+ for you. Nothing else is needed.

```bash
cd auciv
uv run python -m pipeline serve        # http://127.0.0.1:8765
```

The built data in `auciv/web/data/` is committed, so that is all it takes to run the map. `auciv/web/` is a static site
you can put on any static host.

**Rebuild the data** from the original publishers:

```bash
cd auciv
uv run python -m pipeline all              # fetch (cached) → process → build web/data → check
uv run python -m pipeline all --offline    # rebuild from the local cache only
uv run python -m pipeline check            # validate web/data against the contract (any FAIL exits 1)
uv run python -m unittest discover -s tests
```

Downloads are cached in `auciv/data/raw/`. That folder and `auciv/data/interim/` are never committed. A few
publishers' sites refuse scripts, so those lists (Defence bases, LNG plants) are frozen, dated CSVs in
`auciv/pipeline/config/`. See [auciv/README.md](auciv/README.md) for every pipeline command.

## Project structure

```
auciv/                    the app (forked from usaciv)
  pipeline/               Python, standard library only
    sources/              one module per dataset: fetch → data/interim/<id>.json
    build/                builders that put sources onto the hex grid → web/data/*.json
    config/               frozen, hand-transcribed lists (dated)
    check.py              contract validation and data-quality report
  web/                    the static site: index.html, js/ (render, ui, ext/ for City View, advisors, layers), data/
  tests/                  unittest suite and small hand-made fixtures
  docs/DATA_CONTRACTS.md  the JSON contract between pipeline and browser
  LICENSE                 MIT (usaciv, plus the auciv contributors)
  CREDITS.md              every dataset, its licence and the attribution it requires
docs/AU_SOURCES.md        vetted Australian sources, licences and open questions
docs/STYLE_AU.md          visual style guide
REFERENCE_usaciv.md       teardown of the original app
LICENSE                   the same MIT licence, at the root for GitHub
```

## Branches

Work flows upward only: **feature branch → `dev` → `uat` → `master`**.

- `dev` is integration: feature branches (`<area>/<milestone>-<topic>`) merge here after review.
- `uat` is for user acceptance in the browser.
- `master` is live.

Promotion to `uat` and `master` needs the owner's explicit approval, and every promoted branch must pass
`pipeline check` and the unit tests. Hotfixes go through `dev` too.

## Respect for First Nations places

Six World Heritage properties are inscribed wholly or partly for First Nations cultural values: Uluṟu-Kata Tjuṯa,
Kakadu, Willandra Lakes Region, Tasmanian Wilderness, Budj Bim Cultural Landscape and Murujuga Cultural Landscape.
auciv handles them like this (see [docs/STYLE_AU.md §5.3](docs/STYLE_AU.md)):

- **A plain emblem, never a picture.** Each is marked with the same abstract `country` emblem at every zoom. No
  landforms, rock art, engravings, dot painting, sacred features, people or climbing routes are drawn, and no forms
  associated with Aboriginal or Torres Strait Islander visual languages are imitated. The terrain around them is
  ordinary map art.
- **Traditional Owners are named** in the tooltip and Almanac where the property's management names them (for
  example Aṉangu, Bininj/Mungguy, Gunditjmara, Ngarda-Ngarli). The text says the place is shown only as an emblem out
  of respect and links to the managing body. There is no tourism framing.
- This follows **Parks Australia's** restrictions on filming, photographing and painting sensitive sites, and the
  **Indigenous Cultural and Intellectual Property (ICIP)** principles. Any new place gets an art review, and when in
  doubt the plain emblem is used.

## Licence and credits

- **Code:** MIT, inherited from usaciv. The original copyright line, "Copyright (c) 2026 Andrej Karpathy", is kept
  in [auciv/LICENSE](auciv/LICENSE), followed by a line for the auciv contributors' own changes.
- **Data:** not covered by the MIT licence. Each dataset keeps its own licence (mostly CC BY). The full list with
  the required attribution wording is in **[auciv/CREDITS.md](auciv/CREDITS.md)**.
- **Art:** inspired by turn-based 4X strategy games, but every glyph, icon and texture is original and drawn in code.
  auciv is not affiliated with or endorsed by Andrej Karpathy, any game publisher, or any agency whose data it uses.
- **No warranty:** the data is adapted (aggregated, simplified, partly estimated), provided as is, may contain errors,
  and is not advice.
