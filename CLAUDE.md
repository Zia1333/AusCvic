# auciv: Australia as a strategy game, built from real data

Goal: an Australian equivalent of https://karpathy.ai/usaciv/ with matching specs. The front end should look and work
like the original (see `REFERENCE_usaciv.md` and the `usaciv-parity` skill).

## Layout
- `auciv/`: the working project, forked from usaciv (MIT; keep its LICENSE and credit). It currently still holds the
  US sources and data; agents replace them step by step.
- `reference/usaciv-source/usaciv/`: the untouched original. Read-only; use it for comparison.
- `REFERENCE_usaciv.md`: a teardown of the live app (features, data, UX).
- `docs/AU_SOURCES.md`: vetted Australian data sources (owned by au-data-researcher).
- `docs/STYLE_AU.md`: the visual style guide (owned by au-art-director).
- `auciv/docs/DATA_CONTRACTS.md`: the JSON contract between the pipeline and the browser. It is the coordination point.

## Team (.claude/agents)
| Agent | Owns |
|---|---|
| au-data-researcher | finding and vetting Australian sources → docs/AU_SOURCES.md |
| au-pipeline-engineer | auciv/pipeline (sources, builders, checks, tests) |
| au-map-renderer | canvas map engine and tile art (web/js render/, camera, hex, minimap, dev/art.html) |
| au-ui-panels | DOM UI: top bar, City View, state panel, lenses, advisors, Almanac, CSS |
| au-art-director | look and feel review; docs/STYLE_AU.md |
| au-fact-checker | checking published numbers (read-only) |
| au-qa-verifier | end-to-end parity and regression tests in Chrome |
| au-legal-reviewer | licences, attribution, IP, disclaimers, privacy, ICIP and Defence rules; fixes wording only |

Skills: `auciv-contracts`, `auciv-run`, `au-geography`, `usaciv-parity`.

## Workflow (data and front end in parallel)
1. Agree the contract first. Any change to a JSON shape goes into DATA_CONTRACTS.md (with an AU changelog line) before code.
2. Data track: researcher → pipeline-engineer → fact-checker.
3. Front-end track: map-renderer and ui-panels work against the contract. Until the AU data exists they may use
   a small hand-made AU fixture in `auciv/tests/fixtures/`, never invented numbers in `web/data/`.
4. The art director reviews the visuals; QA runs the parity checklist at the end of each milestone.
5. **Legal gate:** au-legal-reviewer must report "No BLOCKERs" before any `uat` → `master` promotion, and must review
   every new data source, artwork, or text about real places, people or organisations before it merges into `dev`.

## Milestones
- M0: Australian Albers grid, world.json (terrain, land cover, states), map renders with no US leftovers.
- M1: cities (GCCSA + SUA) with Census yields; City View Citizens tab; state panel; top bar.
- M2: lenses (SA2) and the Almanac/Sources section.
- M3: resources (mines, power), districts, wonders.
- M4: advisors and commerce (ports, airports, freight); polish; phone layout.

## Git
Promotion flow: **feature branch → `dev` → `uat` → `master`**
| Branch | Purpose | Who merges in |
|---|---|---|
| `dev` | integration: all agent work lands here first and is reviewed | agents (after their own checks pass) |
| `uat` | user acceptance: the user inspects it in the browser | only when the user approves dev |
| `master` | **live**: what gets published | only when the user approves uat |

- Feature branches are cut from `dev` and merge back into `dev`. Never commit directly to `dev`, `uat` or `master`.
- Promote only by merging upward: `dev` → `uat` → `master`, never sideways or backwards. Hotfixes still go through `dev`.
- Agents never merge into `uat` or `master`; that needs the user's explicit OK each time.
- Every promoted branch must serve and pass `pipeline check` and the unit tests.
- One branch per task: `<agent-short-name>/<milestone>-<topic>`, e.g. `pipeline/m0-albers-grid`, `ui/m1-state-panel`.
- Agents running in parallel use separate git worktrees (Agent tool `isolation: "worktree"`), so they never edit the same checkout.
- Commit small and often. Prefix the message with the area: `pipeline:`, `map:`, `ui:`, `art:`, `docs:`, `contract:`, `qa:`.
- A change to the contract (DATA_CONTRACTS.md) goes in its own `contract:` commit, merged before the code that depends on it.
- Merge a feature branch into `dev` only after QA or the fact-checker has checked it. Merge order: contract → pipeline → front end.
- Never commit `auciv/data/raw/`, `auciv/data/interim/`, `reference/`, secrets, or `.claude/settings.local.json`.

## Rules
- Python is standard library only; the web side is plain ES modules and Canvas 2D, with no npm and no build step.
- Real data only: null means unknown, estimates are marked ≈, and every figure is cited in the Almanac.
- Original art only. No commercial game names, assets or branding.
- Keep the in-app notices (Almanac → About and Sources, Help): data adapted from the listed sources, not endorsed by
  any publisher, agency, game publisher or Andrej Karpathy, provided as is and not advice.
