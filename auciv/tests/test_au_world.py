"""Australia, M0: the stdlib GeoTIFF reader, the DEA mosaic, ABS STE parsing, the AU cover rules (incl. salt_pan),
the region flag, and `pipeline check` on a tiny AU dataset."""

import json
import os
import subprocess
import sys
import tempfile
import unittest
from collections import Counter
from pathlib import Path

from pipeline import check
from pipeline.build import _discover, region_sources
from pipeline.build.world import SALT_PAN_ID, au_cover, dominant_cover, in_salt_lake, salt_pan_candidate, AU_SPEC
from pipeline.core import region as regions
from pipeline.core.tiff import lzw_decode, read_tiff, write_tiff
from pipeline.sources.abs_asgs import parse_ste
from pipeline.sources.dea_land_cover import LAT1, LON0, STEP, decode_rows, mosaic, persist_cultivated

ROOT = Path(__file__).resolve().parents[1]


def lzw_encode(data: bytes) -> bytes:
    """TIFF LZW encoder (MSB-first, early change), for testing the decoder on data it did not write itself."""
    out, acc, nacc = bytearray(), 0, 0
    width = 9

    def emit(code):
        nonlocal acc, nacc
        acc = (acc << width) | code
        nacc += width
        while nacc >= 8:
            nacc -= 8
            out.append((acc >> nacc) & 0xFF)

    table = {bytes([i]): i for i in range(256)}
    nxt = 258
    emit(256)
    w = b""
    for b in data:
        wc = w + bytes([b])
        if wc in table:
            w = wc
            continue
        emit(table[w])
        table[wc] = nxt
        nxt += 1
        if nxt >= (1 << width) and width < 12:  # the decoder, one entry behind, switches at 2^w - 1
            width += 1
        if nxt >= 4093:  # keep below the 12-bit limit: clear and restart
            emit(256)
            table = {bytes([i]): i for i in range(256)}
            nxt, width = 258, 9
        w = bytes([b])
    if w:
        emit(table[w])
    emit(257)
    if nacc:
        out.append((acc << (8 - nacc)) & 0xFF)
    return bytes(out)


class TiffReaderTest(unittest.TestCase):
    VALUES = [(r * 7 + c * 3) % 105 for r in range(5) for c in range(6)]

    def test_uncompressed_strip_with_geo_tags(self):
        b = write_tiff(6, 5, self.VALUES, pixel_scale=(0.02, 0.02), tiepoint=(146.0, -33.0), nodata=255)
        r = read_tiff(b)
        self.assertEqual((r.width, r.height, r.compression, r.nodata), (6, 5, 1, 255))
        self.assertEqual(r.data, self.VALUES)
        self.assertEqual(r.value(2, 1), self.VALUES[1 * 6 + 2])
        self.assertEqual(r.tiepoint, (146.0, -33.0))
        x, y = r.pixel_centre(0, 0)
        self.assertAlmostEqual(x, 146.01)
        self.assertAlmostEqual(y, -33.01)

    def test_deflate_tiles_predictor_and_big_endian(self):
        for big in (False, True):
            for pred in (1, 2):
                with self.subTest(big_endian=big, predictor=pred):
                    b = write_tiff(6, 5, self.VALUES, compression=8, tile=4, predictor=pred, big_endian=big)
                    r = read_tiff(b)
                    self.assertEqual(r.data, self.VALUES)
                    self.assertEqual(r.compression, 8)

    def test_lzw_round_trip(self):
        for data in (b"", b"A", b"ABABABABABAB", bytes(range(256)) * 3, bytes((i * i) % 7 for i in range(20000))):
            with self.subTest(n=len(data)):
                self.assertEqual(lzw_decode(lzw_encode(data)), data)

    def test_lzw_strip_inside_a_tiff(self):
        """Swap an LZW-compressed strip into a TIFF (compression tag 5) and read it back."""
        raw = bytes(self.VALUES)
        b = bytearray(write_tiff(6, 5, self.VALUES))  # uncompressed: the strip is the last len(raw) bytes
        self.assertEqual(bytes(b[-len(raw):]), raw)
        enc = lzw_encode(raw)
        body = bytes(b[:-len(raw)]) + enc
        # Patch compression (259) to 5 and StripByteCounts (279) to the new length.
        import struct
        (n,) = struct.unpack_from("<H", body, 8)
        out = bytearray(body)
        for k in range(n):
            off = 10 + 12 * k
            tag, typ, cnt = struct.unpack_from("<HHI", out, off)
            if tag == 259:
                struct.pack_into("<H", out, off + 8, 5)
            if tag == 279:
                struct.pack_into("<I", out, off + 8, len(enc))
        r = read_tiff(bytes(out))
        self.assertEqual((r.compression, r.data), (5, self.VALUES))

    def test_rejects_non_tiff(self):
        with self.assertRaises(ValueError):
            read_tiff(b"GIF89a....")


class DeaMosaicTest(unittest.TestCase):
    def test_tiles_land_on_the_mosaic_grid(self):
        class R:  # a 2×2 tile at the mosaic's top-left corner and one 3° further east
            def __init__(self, x0, vals):
                self.width = self.height = 2
                self.data, self.nodata = vals, 255
                self.pixel_scale, self.tiepoint = (STEP, STEP), (x0, LAT1)

        out = mosaic([(LON0, LAT1 - 3, R(LON0, [27, 28, 255, 93])), (LON0 + 3, LAT1 - 3, R(LON0 + 3, [98, 98, 94, 97]))])
        rows = decode_rows(out)
        self.assertEqual(list(rows[0][:2]), [27, 28])
        self.assertEqual(list(rows[1][:2]), [255, 93])  # nodata stays nodata
        c = round(3 / STEP)
        self.assertEqual(list(rows[1][c:c + 2]), [94, 97])
        self.assertAlmostEqual(out["x0"], LON0 + STEP / 2)
        self.assertLess(out["dy"], 0)

    def test_off_grid_tile_is_rejected(self):
        class R:
            width = height = 1
            data, nodata = [1], 255
            pixel_scale, tiepoint = (STEP, STEP), (LON0 + STEP / 3, LAT1)

        with self.assertRaises(ValueError):
            mosaic([(LON0, LAT1 - 3, R())])


def ring(x, y, d=1.0):
    return [[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]]


class SteParseTest(unittest.TestCase):
    def feature(self, code, name, rings):
        geom = None if rings is None else {"type": "MultiPolygon", "coordinates": [[r] for r in rings]}
        return {"properties": {"state_code_2021": code, "state_name_2021": name, "area_albers_sqkm": 1.0}, "geometry": geom}

    def test_states_jervis_bay_and_pseudo_areas(self):
        feats = [self.feature(str(c), f"S{c}", [ring(140 + c, -30)]) for c in range(8, 0, -1)]
        sliver = [[152.935, -31.446], [152.935, -31.446], [152.936, -31.446], [152.935, -31.446]]
        feats[-1]["geometry"]["coordinates"].append([sliver])  # state 1 gets a degenerate ring
        jbt = ring(150.6, -35.15, 0.1)
        christmas = ring(105.6, -10.5, 0.1)
        feats += [self.feature("9", "Other Territories", [jbt, christmas]), self.feature("Z", "Outside Australia", None)]
        states, stats = parse_ste(feats)
        self.assertEqual([s["fips"] for s in states], [str(c) for c in range(1, 9)])
        self.assertEqual([s["abbr"] for s in states], ["NSW", "VIC", "QLD", "SA", "WA", "TAS", "NT", "ACT"])
        nsw = states[0]
        self.assertEqual(len(nsw["rings"]), 2)  # its own ring + Jervis Bay; the sliver is gone
        self.assertIn([tuple(p) for p in jbt], nsw["rings"])
        self.assertEqual(stats["dropped_rings"], 1)
        self.assertEqual(stats["jervis_bay_rings"], 1)
        self.assertTrue(any(r.startswith("Z") for r in stats["dropped_rows"]))

    def test_missing_state_raises(self):
        with self.assertRaises(ValueError):
            parse_ste([self.feature("1", "NSW", [ring(150, -33)])])


class CultivationPersistenceTest(unittest.TestCase):
    """dea_land_cover.persist_cultivated: cultivated vs natural by the 2021–2025 majority, lifeform/cover from 2025."""

    def test_one_year_flood_cultivation_reverts_to_natural(self):
        # Channel Country: 17 (cultivated herbaceous sparse) in 2025 only, natural herbaceous sparse (35) or bare before
        out, flips = persist_cultivated(bytes([17, 16, 11]), [bytes([35, 96, 29]), bytes([35, 97, 29]),
                                                               bytes([36, 96, 30]), bytes([17, 96, 29])])
        self.assertEqual(list(out), [35, 34, 29])  # the natural twin (+18) of the 2025 class, not the older class
        self.assertEqual(flips["to_natural"], 3)

    def test_persistent_cropland_stays_and_fallow_year_returns(self):
        # Wheat belt: cultivated in 3+ of 5 years stays; a natural-looking 2025 (drought) pixel with a cultivated
        # majority becomes cultivated again (35 → 17); 3 of 5 is enough.
        hist = [bytes([17, 17, 15, 34]), bytes([18, 16, 15, 34]), bytes([17, 15, 34, 34]), bytes([16, 35, 34, 34])]
        out, flips = persist_cultivated(bytes([17, 35, 15, 34]), hist)
        self.assertEqual(list(out), [17, 17, 15, 34])
        self.assertEqual((flips["to_natural"], flips["to_cultivated"]), (0, 1))

    def test_only_terrestrial_vegetation_flips_and_nodata_years_do_not_vote(self):
        out, _ = persist_cultivated(bytes([94, 93, 101, 60, 255]), [bytes([17] * 5)] * 4)
        self.assertEqual(list(out), [94, 93, 101, 60, 255])  # bare, urban, water, aquatic, nodata: unchanged
        # Only 2025 and one other year have data: 1 of 2 is a tie, which keeps 2025's status.
        out, _ = persist_cultivated(bytes([17, 35]), [bytes([35, 17]), bytes([255, 255]), bytes([255, 255]),
                                                      bytes([255, 255])])
        self.assertEqual(list(out), [17, 35])

    def test_twins_line_up(self):
        from pipeline.sources.dea_land_cover import CULTIVATED, NATURAL, TWIN

        self.assertEqual([c + TWIN for c in CULTIVATED], list(NATURAL))  # 14–18 herbaceous ↔ 32–36, 9–13 woody ↔ 27–31


class AuCoverTest(unittest.TestCase):
    def test_dominant_groups(self):
        self.assertEqual(dominant_cover(Counter({27: 10, 28: 30, 29: 5, 33: 40}), 85, AU_SPEC), 2)  # forest 45 > grass 40
        self.assertEqual(dominant_cover(Counter({29: 50, 31: 10}), 60, AU_SPEC), 3)  # woodland
        self.assertEqual(dominant_cover(Counter({2: 30, 10: 30, 34: 20}), 80, AU_SPEC), 7)  # plantations → cropland
        self.assertEqual(dominant_cover(Counter({95: 30, 30: 10, 34: 35}), 75, AU_SPEC), 4)  # scrub 40 > grass 35
        self.assertEqual(dominant_cover(Counter({93: 30, 27: 70}), 100, AU_SPEC), 9)  # urban at 30%
        self.assertEqual(dominant_cover(Counter({93: 29, 27: 71}), 100, AU_SPEC), 1)
        self.assertEqual(dominant_cover(Counter({60: 50, 97: 10}), 60, AU_SPEC), 8)  # mangroves
        self.assertEqual(dominant_cover(Counter({94: 50, 96: 10}), 60, AU_SPEC), 10)
        self.assertEqual(dominant_cover(Counter(), 0, AU_SPEC), 0)

    def test_cover_table_keys_and_palette(self):
        """The AU table the renderer keys off: ids, keys and colours exactly as in the contract."""
        from pipeline.build.world import AU_COVER

        want = {1: ("forest_closed", "#30573a"), 2: ("forest_open", "#5f7d45"), 3: ("woodland", "#88924a"),
                4: ("scrub", "#a8805a"), 5: ("grassland", "#cc8d4c"), 6: ("salt_pan", "#ece6dc"),
                7: ("cropland", "#e0c870"), 8: ("wetland", "#4f7f68"), 9: ("urban", "#8c8780"),
                10: ("barren", "#b9562f"), 11: ("ice", "#e8eef2")}
        self.assertEqual({cid: (key, color) for cid, key, _, color, _, _ in AU_COVER}, want)
        self.assertEqual([k for _, k, *_ in AU_COVER], check.AU_COVER_KEYS[1:])

    def test_au_relief_thresholds(self):
        """AU relief: hills from a 50 m spread (worn ranges at ~9 km sampling), plateaus stay flat; US unchanged."""
        from pipeline.build.world import FLAT, HILLS, MOUNTAINS, RELIEF_THRESHOLDS, classify_relief, relief_table

        au, us = RELIEF_THRESHOLDS["au"], RELIEF_THRESHOLDS["us"]
        self.assertEqual((au["hills_std"], au["mountains_std"], au["mountains_mean"]), (50, 200, 1000))
        self.assertEqual((us["hills_std"], us["mountains_std"], us["mountains_mean"]), (85, 260, 2300))
        # Per-hex (mean, std) samples from the 2026-12-01 build.
        self.assertEqual(classify_relief(587, 104, au), HILLS)   # Hamersley, 117.6°E 22.1°S
        self.assertEqual(classify_relief(645, 61, au), HILLS)    # Hamersley, 117.4°E 22.4°S (flat under 85 m)
        self.assertEqual(classify_relief(633, 67, au), HILLS)    # MacDonnell median
        self.assertEqual(classify_relief(138, 8, au), FLAT)      # Nullarbor median
        self.assertEqual(classify_relief(239, 33, au), FLAT)     # Barkly 90th percentile
        self.assertEqual(classify_relief(422, 15, au), FLAT)     # Fortescue Marsh
        self.assertEqual(classify_relief(738, 253, au), MOUNTAINS)  # New England 90th percentile
        self.assertEqual(classify_relief(1050, 30, au), MOUNTAINS)  # high plateau by mean
        self.assertEqual(classify_relief(645, 61, us), FLAT)     # the US rule is untouched
        self.assertIn("≥ 50 m", relief_table(au, au=True)[1]["rule"])

    def test_cover_palette_separation(self):
        """STYLE_AU T4: every pair of used AU cover colours (ice is reserved) is at least CIE76 ΔE 14 apart."""
        from pipeline.build.world import AU_COVER

        def lab(hexcol):
            rgb = [int(hexcol[k:k + 2], 16) / 255 for k in (1, 3, 5)]
            r, g, b = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in rgb]
            xyz = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047, 0.2126 * r + 0.7152 * g + 0.0722 * b, \
                (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883
            f = [t ** (1 / 3) if t > 0.008856 else 7.787 * t + 16 / 116 for t in xyz]
            return 116 * f[1] - 16, 500 * (f[0] - f[1]), 200 * (f[1] - f[2])

        used = [(key, lab(color)) for _, key, _, color, _, _ in AU_COVER if key != "ice"]
        for i, (ka, a) in enumerate(used):
            for kb, b in used[i + 1:]:
                de = sum((x - y) ** 2 for x, y in zip(a, b)) ** 0.5
                self.assertGreaterEqual(de, 14, f"{ka} vs {kb}: ΔE {de:.1f}")

    def test_salt_pan_rule(self):
        bare = Counter({94: 300, 97: 50, 95: 100})
        flooded = Counter({98: 400, 99: 20, 34: 30})  # Lake Eyre with water in it: no land samples at all but grass
        grassy = Counter({33: 300, 94: 100, 98: 50})
        inside = [True] + [False] * 6  # centre in the lake
        most = [False] + [True] * 4 + [False] * 2  # 4 of 7 points
        edge = [False, True, True, True, False, False, False]  # 3 of 7, centre outside
        self.assertTrue(in_salt_lake(inside))
        self.assertTrue(in_salt_lake(most))
        self.assertFalse(in_salt_lake(edge))
        self.assertFalse(in_salt_lake([]))
        self.assertTrue(salt_pan_candidate(bare))
        self.assertTrue(salt_pan_candidate(flooded))
        self.assertFalse(salt_pan_candidate(grassy))
        # A dry salt-lake bed as DEA 2025 classes it (Lake Torrens): mostly 95/96, which count as bare here only.
        torrens = Counter({95: 306, 96: 72, 97: 29, 36: 1})
        self.assertTrue(salt_pan_candidate(torrens))
        self.assertEqual(au_cover(torrens, True)[0], SALT_PAN_ID)
        self.assertEqual(au_cover(torrens, False)[0], 4)  # outside a salt lake 95/96 stay scrub
        woody = Counter({30: 200, 31: 50, 95: 150, 96: 50})  # woody scrub outweighs the bare ground
        self.assertFalse(salt_pan_candidate(woody))
        lake_edge = Counter({35: 186, 95: 89, 30: 62, 96: 35, 97: 22})  # Lake Barlee's hex: grassland wins
        self.assertFalse(salt_pan_candidate(lake_edge))
        self.assertEqual(au_cover(bare, True), (SALT_PAN_ID, 450))
        self.assertEqual(au_cover(flooded, True)[0], SALT_PAN_ID)
        self.assertEqual(au_cover(bare, False), (10, 450))  # bare ground outside a salt lake is barren
        self.assertEqual(au_cover(flooded, False), (5, 30))  # the water is ignored for ordinary cover
        self.assertEqual(au_cover(grassy, True)[0], 5)  # vegetated: not a salt pan even inside the outline
        self.assertEqual(au_cover(Counter({255: 10}), True), (0, 0))  # no data

    def test_salt_test_uses_in_lake_points(self):
        """Lake Barlee (DEA 2025): the whole hex is shoreline grass, its points inside the lake are bare bed."""
        whole = Counter({35: 186, 95: 89, 30: 62, 96: 35, 97: 22, 27: 2, 1: 11})
        in_lake = Counter({95: 78, 96: 9, 35: 5, 97: 5, 36: 1})
        self.assertEqual(au_cover(whole, True)[0], 4)  # the old whole-hex test: not salt (ordinary cover scrub)
        self.assertEqual(au_cover(whole, True, in_lake), (SALT_PAN_ID, 407))  # land count is still the whole hex
        self.assertEqual(au_cover(whole, True, Counter())[0], 4)  # no in-lake points: falls back to the whole hex
        self.assertEqual(au_cover(whole, False, in_lake)[0], 4)  # outside the 7-point test: never salt
        self.assertEqual(au_cover(whole, True, Counter({35: 50, 95: 10}))[0], 4)  # vegetated lake bed: not salt

    def test_big_salt_lake_claims_a_hex(self):
        """Lake Amadeus (~1,070 km²) straddles three hexes, 2 of 7 points each; it takes the one with most points."""
        from pipeline.build.world import SALT_CLAIM_MIN_KM2, claim_salt_lakes

        bed = Counter({95: 40, 96: 20, 97: 10})
        cover = [4, 4, 4, 5, SALT_PAN_ID, 4]
        per_lake = [
            {0: Counter({95: 30}), 1: bed, 2: Counter({95: 20, 96: 5})},  # Amadeus-like: no salt hex yet
            {3: bed},                                                      # too small to claim
            {4: bed, 5: bed},                                              # already has a salt hex
            {5: Counter({35: 80, 95: 10})},                                # vegetated: DEA test fails
        ]
        areas = [1067, SALT_CLAIM_MIN_KM2 - 1, 5000, 2000]
        self.assertEqual(claim_salt_lakes(cover, per_lake, areas), [(0, 1)])
        self.assertEqual(cover, [4, SALT_PAN_ID, 4, 5, SALT_PAN_ID, 4])

    def test_shape_area_even_odd(self):
        from pipeline.build.world import shape_area

        sq = lambda x, y, s: [(x, y), (x + s, y), (x + s, y + s), (x, y + s)]
        self.assertAlmostEqual(shape_area([sq(0, 0, 10)]), 100)
        self.assertAlmostEqual(shape_area([sq(0, 0, 10), sq(2, 2, 2)]), 96)  # hole
        self.assertAlmostEqual(shape_area([sq(0, 0, 10), sq(20, 0, 5)]), 125)  # two parts

    def test_natural_earth_salt_lakes(self):
        """Salt lakes from the 1:10m files: only 'Alkaline Lake' features with a ring in the window."""
        from pipeline.sources.natural_earth import AU_BBOX, salt_lakes

        def lake(name, cla, lon, lat):
            ring = [[lon, lat], [lon + 0.5, lat], [lon + 0.5, lat + 0.3], [lon, lat]]
            return {"properties": {"name": name, "featurecla": cla, "scalerank": 7},
                    "geometry": {"type": "Polygon", "coordinates": [ring]}}

        ten = [lake("Lake Amadeus", "Alkaline Lake", 130.4, -25.0), lake("Lake Argyle", "Reservoir", 128.5, -16.8),
               lake("Great Salt Lake", "Alkaline Lake", -112.9, 40.7)]
        supplement = [lake("Lake Lefroy", "Alkaline Lake", 121.6, -31.5), {"properties": {"featurecla": "Alkaline Lake"},
                                                                            "geometry": None}]
        out = salt_lakes([ten, supplement], AU_BBOX)
        self.assertEqual([l["name"] for l in out], ["Lake Amadeus", "Lake Lefroy"])
        self.assertTrue(all(l["featurecla"] == "Alkaline Lake" and l["rings"] for l in out))


class SmallTerritoryTest(unittest.TestCase):
    def test_act_takes_its_best_hex(self):
        from pipeline.build.world import claim_small_states

        owner = [0, 0, 0, -1, 1]  # NSW owns 0-2, cell 3 sea, VIC 4; state 2 (ACT) owns nothing
        water = [0, 0, 0, 1, 0]
        pts = [Counter({0: 7, 1: 5, 2: 4}), Counter({4: 7}), Counter({1: 3, 2: 3, 3: 2})]
        self.assertEqual(claim_small_states(owner, water, pts), [(2, 1)])  # most points; tie → lower cell
        self.assertEqual(owner, [0, 2, 0, -1, 1])
        # Never a water hex, and never a state's only hex.
        owner, pts = [0, -1, 1], [Counter({0: 7}), Counter({2: 7}), Counter({1: 6, 2: 5})]
        self.assertEqual(claim_small_states(owner, [0, 1, 0], pts), [])
        self.assertEqual(owner, [0, -1, 1])


class RegionFlagTest(unittest.TestCase):
    def tearDown(self):
        regions.select(None)

    def test_argv_parsing(self):
        regions.select_from_argv(["build", "world", "--region", "us"])
        self.assertEqual(regions.active().key, "us")
        regions.select_from_argv(["list", "--region=au"])
        self.assertEqual(regions.active().key, "au")
        with self.assertRaises(ValueError):
            regions.select_from_argv(["--region", "nz"])

    def test_default_key_from_pyproject(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "pyproject.toml"
            p.write_text('[tool.auciv]\nregion = "us"\n')
            self.assertEqual(regions.default_key(p), "us")
            p.write_text("[project]\nname = 'x'\n")
            self.assertEqual(regions.default_key(p), "us")  # no setting → us
            self.assertEqual(regions.default_key(Path(tmp) / "missing.toml"), "us")
        self.assertEqual(regions.default_key(), "au")  # the committed default

    def test_builders_follow_the_region(self):
        au, us = _discover("au"), _discover("us")
        self.assertIn("au_placeholders", au)
        self.assertNotIn("cities", au)
        self.assertNotIn("au_placeholders", us)
        self.assertIn("cities", us)
        if regions.active().key == "au":  # world.REQUIRES is fixed when the module is imported
            self.assertEqual(region_sources(au), [
                "abs_census_gcp_2021", "abs_census_wpp_2021", "abs_dwelling_prices", "abs_erp_regional",
                "abs_jobs_in_australia", "abs_labour_force", "abs_lga_2021", "abs_m1_city_set", "abs_place_points",
                "abs_sa2_2021", "abs_sal_points", "abs_seifa_2021_sa2", "abs_state_accounts", "abs_ste_2021",
                "airport_point_overrides", "bitre_airport_traffic", "bitre_domestic_city_pairs", "bitre_intl_city_pairs",
                "dcceew_world_heritage", "dea_land_cover", "defence_bases", "etopo_au", "ga_aimr_2025",
                "ga_battery_storage", "ga_major_aviation_terminals", "ga_major_power_stations",
                "ga_operating_mines_2025", "kfr_points", "kfr_routes", "lng_plants", "natural_earth_au",
                "nema_drfa_activations", "nemweb_registration", "rdh_rent_affordability", "wem_facilities"])
            for name in ("au_resources", "au_wonders", "au_districts", "au_infrastructure", "au_trade", "au_military"):
                self.assertIn(name, au)
            self.assertIn("au_m1", au)
            self.assertIn("au_lenses", au)
            self.assertNotIn("lenses.json", au["au_placeholders"].PRODUCES)

    def test_cli_flag(self):
        """`pipeline list` in a fresh process: AU by default, US with --region us (builders and their sources)."""
        env = {k: v for k, v in os.environ.items() if k != "AUCIV_REGION"}
        cases = (([], "au", "au_placeholders", ["dea_land_cover", "abs_ste_2021"], ["nlcd", "acs_1yr"]),
                 (["--region", "us"], "us", "cities", ["nlcd", "acs_1yr"], ["dea_land_cover", "abs_ste_2021"]))
        for flag, expect, builder, used, unused in cases:
            with self.subTest(flag=flag):
                out = subprocess.run([sys.executable, "-m", "pipeline", "list", *flag], cwd=ROOT, env=env,
                                     capture_output=True, text=True, check=True).stdout
                self.assertIn(f"region: {expect}", out)
                self.assertIn(f"  {builder} ", out)
                for sid in used:
                    self.assertRegex(out, rf"\* {sid}\b")
                for sid in unused:
                    self.assertNotRegex(out, rf"\* {sid}\b")


def au_dataset():
    """A 3×2 AU grid: cells 0, 1, 3 NSW (0), 4 TAS (1); 2 ocean; 5 Papua New Guinea."""
    owner = [0, 0, -1, 0, 1, -2]
    pct = {k: [40 if k == "forest" and o >= 0 else 0 for o in owner] for k in check.AU_PCT_KEYS}
    world = {
        "version": 2, "region": "au", "grid": {"radius": 25.0, "cols": 3, "rows": 2}, "width": 120.0, "height": 60.0,
        "margin": 0, "owner": owner, "county": [-1] * 6, "elev": [10, 20, -50, 30, 40, 100],
        "water": [0, 0, 1, 0, 0, 0], "relief": [0, 1, 0, 2, 0, 1], "cover": [1, 6, 0, 3, 5, 0], "pct": pct,
        "tables": {
            "water": [{"id": i, "name": n} for i, n in enumerate(["Land", "Ocean", "Coast", "Lake"])],
            "relief": [{"id": i, "name": n} for i, n in enumerate(["Flat", "Hills", "Mountains", "Peaks"])],
            "cover": [{"id": 0, "key": "none", "name": "None"}]
            + [{"id": i, "key": k, "name": k, "color": "#123456", "dea": []} for i, k in enumerate(check.AU_COVER_KEYS) if i],
        },
        "states": [{"fips": "1", "abbr": "NSW", "name": "New South Wales"}, {"fips": "6", "abbr": "TAS", "name": "Tasmania"}],
        "counties": [], "rivers": [{"name": "Murray", "rank": 3, "pts": [1.0, 1.0, 50.0, 30.0]}],
    }
    from pipeline.build.au_placeholders import nation_doc, null_economy
    from pipeline.build.yields import YIELDS

    states = [{"fips": s["fips"], "abbr": s["abbr"], "name": s["name"], **null_economy(),
               "ranks": {y["key"]: None for y in YIELDS}, "label": None,
               "land": {k: (0.4 if k == "forest" else 0.0) for k in check.AU_PCT_KEYS}, "energy": None}
              for s in world["states"]]
    return {
        "world.json": world, "cities.json": [], "states.json": states, "nation.json": nation_doc(),
        "lenses.json": {"vintage": "none yet", "groups": [], "lenses": []},
        "resources.json": {"types": [], "items": [], "summary": {"note": "none", "national": {}, "states": {}}},
        "sources.json": [{"id": "abs_ste_2021", "title": "t", "publisher": "p", "homepage": "h", "license": "l",
                          "description": "d", "used_for": [], "vintage": "v",
                          "files": [{"file": "f", "url": "u", "retrieved": "r", "sha256": "s", "bytes": 1}]}],
    }


class AuCheckTest(unittest.TestCase):
    def run_check(self, web):
        with tempfile.TemporaryDirectory() as tmp:
            d = Path(tmp)
            for name, doc in web.items():
                (d / name).write_text(json.dumps(doc))
            return check.run(d, d / "interim", quiet=True, builder_checks_=[])

    def test_au_placeholder_dataset_passes(self):
        rep = self.run_check(au_dataset())
        self.assertEqual(rep.count("FAIL"), 0)

    def test_au_rules(self):
        cases = {
            "US cover key in AU": lambda w: w["world.json"]["tables"]["cover"][6].__setitem__("key", "pasture"),
            "pasture land share": lambda w: w["states.json"][0]["land"].__setitem__("pasture", 0.1),
            "ice used": lambda w: w["world.json"]["cover"].__setitem__(0, 11),
            "county leftover": lambda w: w["world.json"]["county"].__setitem__(0, 3),
            "state without hexes": lambda w: w["world.json"]["owner"].__setitem__(4, 0),
            "unknown region": lambda w: w["world.json"].__setitem__("region", "nz"),
        }
        for name, mutate in cases.items():
            with self.subTest(name):
                web = au_dataset()
                mutate(web)
                self.assertGreater(self.run_check(web).count("FAIL"), 0)

    def test_empty_cities_fail_in_the_us(self):
        web = au_dataset()
        del web["world.json"]["region"]
        self.assertGreater(self.run_check(web).count("FAIL"), 0)


if __name__ == "__main__":
    unittest.main()
