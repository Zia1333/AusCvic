"""Map regions: the projection, extent and hex size of the map the pipeline builds.

A region fixes everything about the map's geometry that is not data:

* `albers`: spherical Albers parameters for map km (geo.Albers / geo.MapProjection);
* `ellipsoid`: geo.AlbersEllipsoid kwargs for the region's raster CRS (land-cover lookups);
* `bbox`: the lon/lat box the map must cover, or None to fit the map to the boundary outlines (the US behaviour);
* `margin_km` around the fitted extent (fogged neighbours) and the hex radius.

The active region is chosen, first match wins, by:

1. `select(key)`: the CLI's `--region au|us` (pipeline/__main__.py calls it before any builder is imported);
2. env `AUCIV_REGION`;
3. the committed default `[tool.auciv] region` in auciv/pyproject.toml (currently "au");
4. "us".

Builders read the region at import time (REQUIRES differ per region), so select it before importing pipeline.build.
"""

from __future__ import annotations

import os
import tomllib
from dataclasses import dataclass, field
from pathlib import Path

from .geo import R_EARTH_KM, MapProjection

GRS80 = {"a": 6378137.0, "inv_f": 298.257222101}


@dataclass(frozen=True)
class Region:
    key: str
    name: str
    crs: str  # the raster CRS whose parameters the map uses, for the Almanac
    albers: dict
    ellipsoid: dict
    bbox: tuple[float, float, float, float] | None = None  # lon_w, lat_s, lon_e, lat_n
    margin_km: float = 200.0
    hex_radius_km: float = 25.0
    note: str = field(default="", compare=False)

    def probe(self) -> MapProjection:
        """A projection with no offset: its `_albers` gives raw Albers km (y north)."""
        return MapProjection(0.0, 0.0, 0.0, **self.albers)

    def fit(self, lonlats) -> tuple[MapProjection, float, float]:
        """Projection (origin top-left, y down) and map (width, height) in km covering the points plus the margin."""
        albers = self.probe()._albers
        xs, ys = [], []
        for lon, lat in lonlats:
            x, y = albers(lon, lat)
            xs.append(x)
            ys.append(y)
        m = self.margin_km
        proj = MapProjection(min(xs), max(ys), m, **self.albers)
        return proj, max(xs) - min(xs) + 2 * m, max(ys) - min(ys) + 2 * m

    def bbox_outline(self, step: float = 0.25) -> list[tuple[float, float]]:
        """The bbox edge densified every `step` degrees (its parallels are arcs on a conic map)."""
        w, s, e, n = self.bbox
        nx, ny = max(1, round((e - w) / step)), max(1, round((n - s) / step))
        pts = []
        for k in range(nx + 1):
            lon = w + (e - w) * k / nx
            pts += [(lon, s), (lon, n)]
        for k in range(ny + 1):
            lat = s + (n - s) * k / ny
            pts += [(w, lat), (e, lat)]
        return pts

    def fit_bbox(self) -> tuple[MapProjection, float, float]:
        return self.fit(self.bbox_outline())

    def projection_json(self, proj: MapProjection) -> dict:
        """world.json `projection`: everything the browser needs to turn map km back into lon/lat."""
        return {"name": self.name, "crs": self.crs, "sphere_km": R_EARTH_KM, **proj.to_dict()}


US = Region(
    key="us",
    name="Albers equal-area (USGS lower-48 parameters)",
    crs="EPSG:5070",
    albers={"lat1": 29.5, "lat2": 45.5, "lat0": 37.5, "lon0": -96.0},
    ellipsoid={"lat1": 29.5, "lat2": 45.5, "lat0": 23.0, "lon0": -96.0, **GRS80},
    bbox=None,
    note="Fitted to the lower-48 state outlines.",
)

AU = Region(
    key="au",
    name="Australian Albers equal-area",
    crs="EPSG:3577",
    albers={"lat1": -18.0, "lat2": -36.0, "lat0": 0.0, "lon0": 132.0},
    ellipsoid={"lat1": -18.0, "lat2": -36.0, "lat0": 0.0, "lon0": 132.0, **GRS80},
    # Mainland, Tasmania and the Great Barrier Reef / Torres Strait. The 200 km margin brings in the south coast of
    # New Guinea and Timor as fogged neighbours. Offshore territories (Christmas, Cocos, Norfolk, Lord Howe) are out.
    bbox=(112.0, -44.5, 154.0, -9.0),
    note="Fixed extent 112°E–154°E, 9°S–44.5°S plus a 200 km margin.",
)

REGIONS = {r.key: r for r in (US, AU)}

PYPROJECT = Path(__file__).resolve().parents[2] / "pyproject.toml"
_selected: str | None = None  # set by select() (the CLI's --region)


def _lookup(key: str, origin: str) -> Region:
    k = key.strip().lower()
    if k not in REGIONS:
        raise ValueError(f"{origin}={key!r}: expected one of {sorted(REGIONS)}")
    return REGIONS[k]


def default_key(pyproject: Path = PYPROJECT) -> str:
    """The committed default region: `[tool.auciv] region` in pyproject.toml, else "us"."""
    try:
        with open(pyproject, "rb") as f:
            return str(tomllib.load(f).get("tool", {}).get("auciv", {}).get("region") or "us")
    except (OSError, tomllib.TOMLDecodeError):
        return "us"


def select(key: str | None) -> None:
    """Pin the active region for this process (None clears the pin)."""
    global _selected
    _selected = None if key is None else _lookup(key, "--region").key


def select_from_argv(argv: list[str]) -> None:
    """Apply `--region X` / `--region=X` from a command line, if present (before argparse runs)."""
    for k, a in enumerate(argv):
        if a == "--region" and k + 1 < len(argv):
            select(argv[k + 1])
        elif a.startswith("--region="):
            select(a.split("=", 1)[1])


def active() -> Region:
    if _selected is not None:
        return REGIONS[_selected]
    env = os.environ.get("AUCIV_REGION", "").strip()
    if env:
        return _lookup(env, "AUCIV_REGION")
    return _lookup(default_key(), "pyproject [tool.auciv] region")
