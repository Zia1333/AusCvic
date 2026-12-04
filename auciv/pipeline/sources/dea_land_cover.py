"""DEA Land Cover (Landsat Collection 3), calendar year 2025, level 4, from the DEA web coverage service, with
cultivated-versus-natural status taken from the 2021–2025 majority.

The WCS refuses large requests (5° boxes return HTTP 400), so the continent comes down as 3° × 3° GeoTIFF tiles of
150 × 150 pixels (0.02°, about 2 km; nearest neighbour from the 30 m product), each cached with provenance, and is
mosaicked here into one lon/lat raster per year. See docs/AU_SOURCES.md "dea_land_cover".

Persistence rule (see persist_cultivated): one year can mislabel floodplains as cultivated (in 2025, after the
Channel Country floods, about 17% of the Cooper Creek and Diamantina country read as cultivated, against 0–6% in
2018–2024). So a 2025 pixel keeps DEA's lifeform and cover, but whether its vegetation is cultivated (1–18) or
natural (19–36) follows the majority of the years 2021–2025 that have data there. DEA's level-4 codes put each
natural class exactly 18 after its cultivated twin (17 cultivated herbaceous sparse ↔ 35 natural herbaceous sparse).
"""

from __future__ import annotations

import base64
import urllib.error
from collections import Counter

from ..core.source import Source, SourceInfo
from ..core.tiff import read_tiff

YEAR = 2025  # the base year: lifeform, cover, water, bare and urban come from this year
HISTORY = (2021, 2022, 2023, 2024)  # with YEAR, the vote on cultivated vs natural
CULTIVATED = range(1, 19)  # DEA level 4 cultivated terrestrial vegetation
NATURAL = range(19, 37)  # natural terrestrial vegetation, in the same order (natural = cultivated + 18)
TWIN = 18
COVERAGE = "ga_ls_landcover_c3"
TILE_DEG = 3
PIXELS = 150  # per tile side → 0.02°
STEP = TILE_DEG / PIXELS
# Mosaic window: DEA covers 112.34–155.07°E, 9.40–44.34°S; whole 3° tiles from 112°E / 45°S.
LON0, LON1, LAT0, LAT1 = 112, 157, -45, -9
NODATA = 255

CLASSES = {  # DEA level 4 code groups used by auciv (docs/AU_SOURCES.md; full list on the DEA Knowledge Hub)
    "1-18": "Cultivated terrestrial vegetation (2, 9-13 woody: plantations, orchards)",
    "21, 32-36": "Natural terrestrial vegetation, herbaceous (by cover)",
    "27-31": "Natural terrestrial vegetation, woody (closed >65%, open 40-65%, open 15-40%, sparse, scattered)",
    "55-92": "Natural aquatic vegetation (mangroves, saltmarsh, wetlands)",
    "93": "Artificial surface", "94, 97": "Natural bare surface", "95, 96": "Natural surface, (very) sparsely vegetated",
    "98-104": "Water (by persistence; 100 tidal)", "255": "No data",
}


MIN_TILE_DEG = 0.75  # a tile the server refuses ("too many datasets", HTTP 400) is split in four, down to this


def tile_url(lon: float, lat: float, deg: float = TILE_DEG, year: int = YEAR) -> str:
    px = round(deg / STEP)
    return (
        "https://ows.dea.ga.gov.au/?service=WCS&version=1.0.0&request=GetCoverage"
        f"&coverage={COVERAGE}&crs=EPSG:4326&bbox={lon:g},{lat:g},{lon + deg:g},{lat + deg:g}"
        f"&width={px}&height={px}&format=GeoTIFF&time={year}-01-01&measurements=level4"
    )


def tile_file(lon: float, lat: float, deg: float = TILE_DEG, year: int = YEAR) -> str:
    return f"{year}/level4_{lon:g}_{lat:g}.tif" if deg == TILE_DEG else f"{year}/level4_{lon:g}_{lat:g}_{deg:g}deg.tif"


def tiles() -> list[tuple[int, int]]:
    """(lon, lat) of the south-west corner of every 3° tile, west → east, south → north."""
    return [(lon, lat) for lat in range(LAT0, LAT1, TILE_DEG) for lon in range(LON0, LON1, TILE_DEG)]


def quarters(lon: float, lat: float, deg: float) -> list[tuple[float, float, float]]:
    h = deg / 2
    return [(lon, lat, h), (lon + h, lat, h), (lon, lat + h, h), (lon + h, lat + h, h)]


def mosaic(tile_rasters: list[tuple[int, int, object]]) -> dict:
    """Place decoded tiles into one raster. Rows run north → south; returns the interim dict (rows base64)."""
    cols, rows = round((LON1 - LON0) / STEP), round((LAT1 - LAT0) / STEP)
    grid = [bytearray([NODATA]) * cols for _ in range(rows)]
    for lon, lat, r in tile_rasters:
        (dx, dy), (x0, y0) = r.pixel_scale, r.tiepoint
        if abs(dx - STEP) > 1e-9 or abs(dy - STEP) > 1e-9:
            raise ValueError(f"tile {lon},{lat}: pixel size {dx}×{dy}, expected {STEP}")
        c0, r0 = (x0 - LON0) / STEP, (LAT1 - y0) / STEP
        if abs(c0 - round(c0)) > 1e-6 or abs(r0 - round(r0)) > 1e-6:
            raise ValueError(f"tile {lon},{lat}: corner ({x0}, {y0}) is off the {STEP}° mosaic grid")
        c0, r0 = round(c0), round(r0)
        nd = r.nodata if r.nodata is not None else NODATA
        for rr in range(r.height):
            if not 0 <= r0 + rr < rows:
                continue
            line = grid[r0 + rr]
            for cc in range(r.width):
                v = r.data[rr * r.width + cc]
                if 0 <= c0 + cc < cols and v != nd and 0 <= v < NODATA:  # out-of-range = nodata
                    line[c0 + cc] = v
    return {
        "crs": "EPSG:4326",
        # Pixel CENTRE of column 0 / row 0 and the pixel size in degrees (dy negative: rows go south).
        "x0": LON0 + STEP / 2, "dx": STEP, "y0": LAT1 - STEP / 2, "dy": -STEP,
        "cols": cols, "rows_n": rows, "nodata": NODATA,
        "rows": [base64.b64encode(bytes(line)).decode("ascii") for line in grid],
    }


def decode_rows(interim: dict) -> list[bytes]:
    return [base64.b64decode(r) for r in interim["rows"]]


class DeaLandCover(Source):
    info = SourceInfo(
        id="dea_land_cover",
        title=f"DEA Land Cover (Landsat Collection 3), calendar year {YEAR}, cultivation by the {HISTORY[0]}–{YEAR} majority",
        publisher="Geoscience Australia (Digital Earth Australia)",
        homepage="https://knowledge.dea.ga.gov.au/data/product/dea-land-cover-landsat/",
        license="CC BY 4.0. © Commonwealth of Australia (Geoscience Australia) 2026. Tissott, B. et al., 2025, DEA Land "
        "Cover 30m, Geoscience Australia, Canberra, https://doi.org/10.26186/149976",
        description=f"Land cover for calendar year {YEAR} (DEA Land Cover level 4, time={YEAR}-01-01), resampled by "
        "the DEA web coverage service (nearest neighbour) from 30 m to 0.02° (~2 km) and downloaded as 3° × 3° "
        f"GeoTIFF tiles. Whether a pixel's vegetation counts as cultivated or natural follows the majority of the years "
        f"{HISTORY[0]}–{YEAR} (the same tiles fetched for each year), because a single year can mislabel flooded "
        "country as cultivated: in 2025 the Channel Country floodplains of Cooper Creek and the Diamantina read as "
        "cultivated. Each hex's biome (closed and open forest, savanna woodland, scrub & mallee, grassland & spinifex, "
        "cropland, wetland & mangrove, urban, bare ground, salt lake) and its land-cover shares come from about 400 "
        "points sampled inside it. One calendar year can still be skewed by drought or flood (ephemeral lakes, bare "
        "fallow); DEA does not separate sown pasture from native grassland, and plantations count as cropland.",
        used_for=["Hex land cover (biomes)", "Forest / cropland / developed shares", "Salt lakes (with Natural Earth)",
                  "Lenses: Forest, Cropland, Built-up"],
    )

    def _fetch_box(self, lon: float, lat: float, deg: float, force: bool, year: int = YEAR) -> None:
        """One tile; if the server refuses it (HTTP 400: too many source datasets) or, offline, only its quarters are
        cached, fetch the four quarters instead."""
        f = tile_file(lon, lat, deg, year)
        q0 = quarters(lon, lat, deg)[0]
        cached_quarters = not (self.raw_dir / f).exists() and (self.raw_dir / tile_file(*q0, year)).exists()
        if not cached_quarters or force:
            try:
                self.download(tile_url(lon, lat, deg, year), f, force=force, expect_binary=True)
                return
            except urllib.error.HTTPError as exc:
                if exc.code != 400 or deg / 2 < MIN_TILE_DEG:
                    raise
                print(f"      {year} {deg:g}° tile at {lon:g},{lat:g} refused (HTTP 400); fetching its quarters")
        for q in quarters(lon, lat, deg):
            self._fetch_box(*q, force=force, year=year)

    def fetch(self, force=False):
        for year in (*HISTORY, YEAR):
            for lon, lat in tiles():
                self._fetch_box(lon, lat, TILE_DEG, force, year)

    def _boxes(self, lon: float, lat: float, deg: float, year: int = YEAR) -> list[tuple[float, float, float]]:
        """The cached tiles covering a box: itself, else its quarters (recursively)."""
        if (self.raw_dir / tile_file(lon, lat, deg, year)).exists() or deg / 2 < MIN_TILE_DEG:
            return [(lon, lat, deg)]
        return [b for q in quarters(lon, lat, deg) for b in self._boxes(*q, year)]

    def _mosaic(self, year: int, files: list[str], comps: Counter) -> dict:
        decoded = []
        for lon, lat in tiles():
            for box in self._boxes(lon, lat, TILE_DEG, year):
                f = tile_file(*box, year)
                r = read_tiff((self.raw_dir / f).read_bytes())
                comps[r.compression] += 1
                decoded.append((box[0], box[1], r))
                files.append(f)
        return mosaic(decoded)

    def process(self):
        files, comps = [], Counter()
        out = self._mosaic(YEAR, files, comps)
        base = decode_rows(out)
        history = [decode_rows(self._mosaic(y, files, comps)) for y in HISTORY]
        base_hist, hist, flips = Counter(), Counter(), Counter()
        rows = []
        for r, line in enumerate(base):
            base_hist.update(line)
            new, f = persist_cultivated(line, [h[r] for h in history])
            flips.update(f)
            hist.update(new)
            rows.append(base64.b64encode(new).decode("ascii"))
        out["rows"] = rows
        print(f"    {len(files)} tiles over {len(HISTORY) + 1} years (compression {dict(comps)}); mosaic "
              f"{out['cols']}×{out['rows_n']}; {sum(n for v, n in hist.items() if v != NODATA):,} pixels with data")
        print(f"    {YEAR} cultivated pixels {sum(base_hist[c] for c in CULTIVATED):,} → "
              f"{sum(hist[c] for c in CULTIVATED):,} after the {HISTORY[0]}–{YEAR} majority "
              f"({flips['to_natural']:,} to natural, {flips['to_cultivated']:,} to cultivated)")
        return {
            "vintage": f"DEA Land Cover C3, calendar year {YEAR}, level 4, cultivated vs natural by the "
                       f"{HISTORY[0]}–{YEAR} majority, resampled to 0.02°",
            "_files": files,
            "year": YEAR,
            "cultivation_years": [*HISTORY, YEAR],
            **out,
            "histogram": {str(k): v for k, v in sorted(hist.items())},
            "histogram_base_year": {str(k): v for k, v in sorted(base_hist.items())},
            "flips": {"to_natural": flips["to_natural"], "to_cultivated": flips["to_cultivated"]},
            "classes": CLASSES,
        }


def persist_cultivated(base: bytes, history: list[bytes]) -> tuple[bytes, Counter]:
    """One mosaic row: the base year's codes, with each terrestrial-vegetation pixel's cultivated/natural status set by
    the majority of the years that have data there (the base year plus `history`; a tie keeps the base year's status).
    A flipped pixel takes its twin code (natural = cultivated + 18), so lifeform and cover stay the base year's.
    Every other code (aquatic vegetation, urban, bare, water, no data) is unchanged."""
    out = bytearray(base)
    flips = Counter()
    for c, v in enumerate(base):
        cult = v in CULTIVATED
        if not cult and v not in NATURAL:
            continue
        votes = [cult] + [h[c] in CULTIVATED for h in history if h[c] != NODATA]
        yes = sum(votes)
        if cult and 2 * yes < len(votes):
            out[c] = v + TWIN
            flips["to_natural"] += 1
        elif not cult and 2 * yes > len(votes):
            out[c] = v - TWIN
            flips["to_cultivated"] += 1
    return bytes(out), flips
