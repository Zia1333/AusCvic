---
name: auciv-contracts
description: The data contract between auciv's Python pipeline and its browser front end (auciv/docs/DATA_CONTRACTS.md), and the rules for changing it. Load before reading or writing any auciv/web/data/*.json file, or before code that consumes one.
---

# auciv data contracts

`auciv/docs/DATA_CONTRACTS.md` is the single source of truth for the shape of every file in `auciv/web/data/`.
The pipeline writes these files and the browser reads them. Because the data and front-end agents work in parallel,
this document is how they coordinate.

## Core rules (from the original, keep them)
- Coordinates are **map km**: an equal-area projection with the origin at top-left and y pointing **down**. For auciv the
  projection is Australian Albers; see `au-geography`.
- Per-cell arrays have length `cols * rows`, with index `row * cols + col`. The grid is pointy-top, odd-r.
  `pipeline/core/hexgrid.py` and `web/js/hex.js` must stay identical.
- `null` = no data. Never use `0` as a stand-in for unknown. Estimates are marked (≈).
- Python is standard library only. Every download goes through `Source.download()`, so `sources.json` (the Almanac
  bibliography) stays accurate automatically.

## Australian id mapping (decided; change only via the contract doc)
| Contract field (US name) | Holds in auciv |
|---|---|
| state `fips` | ASGS 2021 STE code as a string: "1" NSW … "8" ACT, "9" Other Territories |
| county `geoid` | the small-area code used for lenses (SA2 9-digit code, or LGA code if a lens is LGA-only) |
| city `cbsa` | GCCSA code (e.g. "1GSYD") for capitals, SUA code for other cities |
| ACS line keys | ABS Census 2021 GCP/TSP DataPack column names |

Keeping the US key names avoids rewriting every reader. If a rename is truly needed, follow the process below.

## How to change a contract
1. Edit `DATA_CONTRACTS.md` first: the new or changed key, its type, null rules, and an example.
2. Add a dated line at the top of the doc under `## AU changelog`, for example `2026-12-02 cities.json: + sua_type (str)`.
3. Change the pipeline builder and the checker (`check()` in the builder module).
4. Tell the front-end owner (`au-ui-panels` or `au-map-renderer`) exactly which reader to update. Keep old keys
   until the reader is updated, so that nothing breaks mid-change.
