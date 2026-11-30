"""Albers projections and map regions: southern-hemisphere maths for the Australian (EPSG:3577) configuration,
published known values, and the US configuration staying exactly as it was."""

import math
import os
import unittest
from unittest import mock

from pipeline.core import region as regions
from pipeline.core.geo import R_EARTH_KM, Albers, AlbersEllipsoid, MapProjection
from pipeline.core.hexgrid import HexGrid
from pipeline.core.region import AU, US

# lon, lat
PLACES = {
    "Sydney": (151.2093, -33.8688),
    "Perth": (115.8605, -31.9505),
    "Darwin": (130.8456, -12.4634),
    "Hobart": (147.3272, -42.8821),
    "Cape York": (142.5310, -10.6870),  # the tip of the peninsula
    "Uluru": (131.0369, -25.3444),
    "Lord Howe": (159.0770, -31.5540),  # outside the bbox: projection still round-trips
}


def shoelace(pts):
    return abs(sum(x0 * y1 - x1 * y0 for (x0, y0), (x1, y1) in zip(pts, pts[1:] + pts[:1]))) / 2


def cell_outline(lon, lat, step=1.0, n=40):
    """A lon/lat cell's boundary, densified (its parallels are arcs once projected)."""
    edge = [k / n * step for k in range(n)]
    return ([(lon + t, lat) for t in edge] + [(lon + step, lat + t) for t in edge]
            + [(lon + step - t, lat + step) for t in edge] + [(lon, lat + step - t) for t in edge])


class AustralianAlbersTest(unittest.TestCase):
    proj, width, height = AU.fit_bbox()

    def test_round_trip_map_km(self):
        for name, (lon, lat) in PLACES.items():
            with self.subTest(name):
                lon2, lat2 = self.proj.inverse(*self.proj(lon, lat))
                self.assertAlmostEqual(lon2, lon, places=9)
                self.assertAlmostEqual(lat2, lat, places=9)

    def test_round_trip_spherical_and_ellipsoidal(self):
        sph, ell = Albers(**AU.albers), AlbersEllipsoid(**AU.ellipsoid)
        for name, (lon, lat) in PLACES.items():
            with self.subTest(name):
                for p in (sph, ell):
                    lon2, lat2 = p.inverse(*p(lon, lat))
                    self.assertAlmostEqual(lon2, lon, places=9)
                    self.assertAlmostEqual(lat2, lat, places=9)

    def test_cone_constant_is_negative(self):
        self.assertLess(Albers(**AU.albers).n, 0)
        self.assertLess(AlbersEllipsoid(**AU.ellipsoid).n, 0)

    def test_north_is_up(self):
        p = self.proj
        self.assertLess(p(*PLACES["Darwin"])[1], p(*PLACES["Hobart"])[1])  # map y grows southward
        self.assertLess(p(*PLACES["Cape York"])[1], p(*PLACES["Sydney"])[1])
        # Raw Albers y grows northward (before the origin flip).
        a = Albers(**AU.albers)
        self.assertGreater(a(*PLACES["Darwin"])[1], a(*PLACES["Hobart"])[1])

    def test_west_is_left(self):
        p = self.proj
        self.assertLess(p(*PLACES["Perth"])[0], p(*PLACES["Sydney"])[0])
        self.assertLess(p(*PLACES["Darwin"])[0], p(*PLACES["Cape York"])[0])

    def test_central_meridian_is_vertical(self):
        a = Albers(**AU.albers)
        for lat in (-10, -25, -44):
            self.assertAlmostEqual(a(132.0, lat)[0], 0.0, places=9)

    def test_equal_area(self):
        """Two 1°×1° cells far apart keep the ratio of their true areas, and the true area itself."""
        sph = Albers(**AU.albers)
        ell = AlbersEllipsoid(**AU.ellipsoid)
        # True areas: sphere R²·Δλ·(sin φ2 − sin φ1); ellipsoid (a²/2)·Δλ·(q2 − q1) (Snyder eq. 3-12 for q).
        cells = [(130.0, -13.0), (146.0, -44.0), (115.0, -32.0)]
        dl = math.radians(1)

        def true_sphere(lat):
            return R_EARTH_KM**2 * dl * (math.sin(math.radians(lat + 1)) - math.sin(math.radians(lat)))

        def true_ellipsoid(lat):
            return ell.a**2 / 2 * dl * abs(ell._q(math.radians(lat + 1)) - ell._q(math.radians(lat)))

        for proj, true in ((sph, true_sphere), (ell, true_ellipsoid)):
            areas = [shoelace([proj(*p) for p in cell_outline(lon, lat)]) for lon, lat in cells]
            for (lon, lat), got in zip(cells, areas):
                self.assertAlmostEqual(got / true(lat), 1.0, delta=2e-6)
            ratio = areas[0] / areas[1]
            self.assertAlmostEqual(ratio, true(cells[0][1]) / true(cells[1][1]), delta=1e-5)
            self.assertGreater(ratio, 1.3)  # tropical cells really are bigger: the check has teeth

    def test_epsg3577_known_values(self):
        """EPSG:3577 (GDA94 / Australian Albers), GRS80, lat1 -18, lat2 -36, lat0 0, lon0 132, x0 = y0 = 0.

        * The false origin (132°E, 0°) is (0, 0) by definition.
        * epsg.io/3577 (fetched 2026-11-30) publishes the CRS's WGS84 bounds 93.41, -60.55 / 173.34, -8.47 and
          "center coordinates" 125755.52, -3768251.73: the projection of the bounds' centre (133.375°E, 34.51°S).
        """
        ell = AlbersEllipsoid(**AU.ellipsoid)
        self.assertEqual(ell(132.0, 0.0), (0.0, 0.0))
        x, y = ell((93.41 + 173.34) / 2, (-60.55 + -8.47) / 2)
        self.assertAlmostEqual(x, 125755.52, delta=0.01)
        self.assertAlmostEqual(y, -3768251.73, delta=0.01)
        lon, lat = ell.inverse(125755.52, -3768251.73)
        self.assertAlmostEqual(lon, 133.375, places=6)
        self.assertAlmostEqual(lat, -34.51, places=6)

    def test_snyder_worked_examples(self):
        """Snyder (1987), USGS PP 1395, pp. 291-293: Albers numerical examples, φ1 29.5°, φ2 45.5°, φ0 23°, λ0 96°W,
        point 35°N 75°W. Sphere R = 1: x = 0.2952720, y = 0.2416774. Clarke 1866 ellipsoid: x = 1,885,472.7 m,
        y = 1,535,925.0 m."""
        sph = Albers(29.5, 45.5, 23.0, -96.0)
        x, y = sph(-75.0, 35.0)
        self.assertAlmostEqual(x / R_EARTH_KM, 0.2952720, places=7)
        self.assertAlmostEqual(y / R_EARTH_KM, 0.2416774, places=7)
        clarke = AlbersEllipsoid(29.5, 45.5, 23.0, -96.0, a=6378206.4, inv_f=294.9786982)
        x, y = clarke(-75.0, 35.0)
        self.assertAlmostEqual(x, 1885472.7, delta=0.1)
        self.assertAlmostEqual(y, 1535925.0, delta=0.1)
        lon, lat = clarke.inverse(1885472.7, 1535925.0)
        self.assertAlmostEqual(lon, -75.0, places=5)
        self.assertAlmostEqual(lat, 35.0, places=5)

    def test_grid_covers_bbox(self):
        grid = HexGrid.covering(self.width, self.height, AU.hex_radius_km)
        self.assertEqual((grid.cols, grid.rows), (120, 121))
        self.assertEqual(self.proj.margin, 200.0)
        for lon, lat in AU.bbox_outline():
            x, y = self.proj(lon, lat)
            self.assertGreaterEqual(min(x, y), self.proj.margin - 1e-6)
            self.assertLessEqual(x, self.width - self.proj.margin + 1e-6)
            self.assertLessEqual(y, self.height - self.proj.margin + 1e-6)
        for name in ("Sydney", "Perth", "Darwin", "Hobart", "Cape York", "Uluru"):
            with self.subTest(name):
                self.assertGreaterEqual(grid.cell_at(*self.proj(*PLACES[name])), 0)

    def test_projection_dict_round_trips(self):
        d = self.proj.to_dict()
        self.assertEqual(MapProjection(**d), self.proj)
        j = AU.projection_json(self.proj)
        self.assertEqual(j["crs"], "EPSG:3577")
        self.assertEqual((j["lat1"], j["lat2"], j["lat0"], j["lon0"]), (-18.0, -36.0, 0.0, 132.0))


class USRegionUnchangedTest(unittest.TestCase):
    def test_region_selection_order(self):
        """--region (select) beats env AUCIV_REGION, which beats the committed pyproject default (now AU)."""
        self.addCleanup(regions.select, None)
        with mock.patch.dict(os.environ, {}, clear=False):
            os.environ.pop("AUCIV_REGION", None)
            self.assertEqual(regions.default_key(), "au")
            self.assertIs(regions.active(), AU)
            regions.select("us")
            self.assertIs(regions.active(), US)
            regions.select(None)
        with mock.patch.dict(os.environ, {"AUCIV_REGION": "US"}):
            self.assertIs(regions.active(), US)
            regions.select("au")
            self.assertIs(regions.active(), AU)
            regions.select(None)
        with self.assertRaises(ValueError):
            regions.select("nz")
        with mock.patch.dict(os.environ, {"AUCIV_REGION": "nz"}):
            with self.assertRaises(ValueError):
                regions.active()

    def test_old_world_interim_loads_as_us(self):
        """A `_world` interim written before the region change ({min_x, max_y, margin}) is still the US projection."""
        old = MapProjection(-2350.109311515341, 1559.2228881834299, 200)
        new = MapProjection(-2350.109311515341, 1559.2228881834299, 200, **US.albers)
        for lon, lat in ((-122.4, 37.8), (-74.0, 40.7), (-80.2, 25.8)):
            self.assertEqual(old(lon, lat), new(lon, lat))
            self.assertEqual(old.inverse(*old(lon, lat)), new.inverse(*new(lon, lat)))

    def test_us_fit_matches_shipped_world(self):
        """The US fit is the same maths as before: fitting a box reproduces the old probe-based origin."""
        old = Albers()
        pts = [(-124.7, 48.4), (-67.0, 44.8), (-97.4, 25.8), (-80.0, 25.0), (-95.2, 49.4)]
        proj, w, h = US.fit(pts)
        xs, ys = zip(*(old(*p) for p in pts))
        self.assertEqual((proj.min_x, proj.max_y), (min(xs), max(ys)))
        self.assertEqual(w, max(xs) - min(xs) + 400)
        self.assertEqual(US.ellipsoid["lat0"], 23.0)  # EPSG:5070 for NLCD

    def test_us_inverse_round_trip(self):
        a = Albers()
        for lon, lat in ((-122.4, 37.8), (-70.0, 47.0), (-97.0, 26.0)):
            lon2, lat2 = a.inverse(*a(lon, lat))
            self.assertAlmostEqual(lon2, lon, places=9)
            self.assertAlmostEqual(lat2, lat, places=9)


if __name__ == "__main__":
    unittest.main()
