---
name: auciv-run
description: How to build, test, check and serve the auciv project (Australian usaciv fork). Load before running the pipeline, unit tests, or the local web server, or before looking at the app in Chrome.
---

# Running auciv

All commands run from `auciv/` (the project root is the folder above it). Only `uv` is needed; it supplies Python 3.11+.
There is no npm and no build step.

```bash
cd auciv
uv run python -m pipeline list                     # sources and builders in build order
uv run python -m pipeline fetch <source>           # download (cached in data/raw/, with provenance)
uv run python -m pipeline process <source>         # raw → data/interim/<source>.json
uv run python -m pipeline build <builder> --deps   # → web/data/*.json
uv run python -m pipeline check                    # contract validation; any FAIL exits 1
uv run python -m pipeline all --offline            # full rebuild from cache, no network
uv run python -m unittest discover -s tests        # tests
uv run python -m pipeline serve --port 8765        # http://127.0.0.1:8765
```

## Serving for browser checks
- Start the server with Bash `run_in_background: true`, then open `http://127.0.0.1:8765/` in a **new** Chrome tab.
- `http://127.0.0.1:8765/dev/art.html` is the art gallery.
- Stop the background server when you finish.
- The reference app for comparison is https://karpathy.ai/usaciv/ (same controls).

## Notes
- This machine's `uv` rewrites `auciv/uv.lock` on every `uv run` (only the lock format revision changes). Don't commit
  that change: run `git checkout -- auciv/uv.lock` before committing.
- The first full fetch downloads a lot of data (the US original was about 500 MB). Fetch only the sources you need.
- `data/raw/` and `data/interim/` are caches; never commit them.
- The original, untouched US code is in `reference/usaciv-source/usaciv/` for comparison. Don't edit it.
