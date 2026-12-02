"""Builders, discovered automatically and run in dependency order.

A builder is any module in this package that defines:

    REQUIRES: list[str]   # interim names it reads (sources, or "_name" interims made by other builders)
    PRODUCES: list[str]   # "_name" interims and/or web/data file names it writes
    def build() -> None

Optionally RUN_LAST = True (e.g. the catalog, which describes everything else), and
REGIONS = {"us"} / {"au"}: the map regions the builder runs in (default: every region). A builder
outside the active region (core/region.py) is left out of BUILDERS entirely, so it neither runs nor
asks for its sources. Modules without a `build` function (e.g. yields.py) are helpers, not builders.
"""

from __future__ import annotations

import importlib
import pkgutil
from types import ModuleType

from ..core import region as regions


def web_region(web_dir) -> str:
    """The region of the world.json in web_dir ("us" when absent, unreadable or unmarked), for builder checks."""
    import json
    from pathlib import Path

    try:
        return json.loads((Path(web_dir) / "world.json").read_text()).get("region") or "us"
    except (OSError, ValueError, AttributeError):
        return "us"


def runs_in(mod: ModuleType, region_key: str) -> bool:
    return region_key in getattr(mod, "REGIONS", (region_key,))


def _discover(region_key: str | None = None) -> dict[str, ModuleType]:
    region_key = region_key or regions.active().key
    mods = {}
    for m in pkgutil.iter_modules(__path__):
        mod = importlib.import_module(f"{__name__}.{m.name}")
        if callable(getattr(mod, "build", None)) and hasattr(mod, "PRODUCES") and runs_in(mod, region_key):
            mods[m.name] = mod
    return mods


def _order(mods: dict[str, ModuleType]) -> list[str]:
    producer = {out: name for name, mod in mods.items() for out in mod.PRODUCES}
    deps = {name: {producer[r] for r in getattr(mod, "REQUIRES", []) if r in producer and producer[r] != name} for name, mod in mods.items()}
    ordered, seen, active = [], set(), set()

    def visit(n):
        if n in seen:
            return
        if n in active:
            raise RuntimeError(f"builder dependency cycle at {n}")
        active.add(n)
        for d in sorted(deps[n]):
            visit(d)
        active.discard(n)
        seen.add(n)
        ordered.append(n)

    for n in sorted(mods, key=lambda n: (getattr(mods[n], "RUN_LAST", False), n)):
        visit(n)
    last = [n for n in ordered if getattr(mods[n], "RUN_LAST", False)]
    return [n for n in ordered if n not in last] + last


_MODS = _discover()
BUILDERS = {name: _MODS[name] for name in _order(_MODS)}


def producers_of(outputs) -> list[str]:
    """Builder names producing any of the given interim/web names."""
    return [n for n, m in BUILDERS.items() if set(m.PRODUCES) & set(outputs)]


def region_sources(builders: dict[str, ModuleType] | None = None) -> list[str]:
    """Source ids the given builders (default: the active region's) read, in name order."""
    from ..sources import BY_ID

    builders = BUILDERS if builders is None else builders
    return sorted({r for m in builders.values() for r in getattr(m, "REQUIRES", []) if r in BY_ID})
