"""Load budgets for the web front end (docs/PERFORMANCE.md). Static checks only: there is no JS test runner.

* The data main.js awaits before the first map frame stays under a byte budget (raw and gzip).
* index.html preloads exactly that data and every module main.js imports statically (plus render/snapshot.js, which
  main.js awaits before the first frame), so a new import or data file cannot silently fall back to the waterfall.
"""
import gzip
import re
import unittest
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent / "web"
MAIN = WEB / "js" / "main.js"

# Budgets (docs/PERFORMANCE.md "Budgets"). Raw = served uncompressed; gzip = what a static host sends.
FIRST_FRAME_DATA_RAW = 3_000_000
FIRST_FRAME_DATA_GZIP = 350_000
AFTER_FIRST_FRAME_DATA_RAW = 300_000  # EAGER_DATA: the map-layer files fetched right after the first frame
FIRST_FRAME_JS_RAW = 900_000
FIRST_FRAME_JS_GZIP = 300_000

IMPORT = re.compile(r"""^\s*(?:import|export)\s+(?:[^"';]*?\sfrom\s+)?["']([^"']+)["']""", re.M)


def static_closure(*entries):
    seen = set()

    def walk(p):
        if p in seen:
            return
        seen.add(p)
        for m in IMPORT.finditer(p.read_text(encoding="utf-8")):
            spec = m.group(1)
            if spec.startswith("."):
                walk((p.parent / spec).resolve())

    for e in entries:
        walk(e.resolve())
    return {p.relative_to(WEB.resolve()).as_posix() for p in seen}


def first_frame_data():
    """The data files main() awaits before drawing: the loadJSON("name") calls in its first Promise.all."""
    src = MAIN.read_text(encoding="utf-8")
    m = re.search(r"await Promise\.all\(\[(.*?)\]\)", src, re.S)
    assert m, "main.js: the first Promise.all of loadJSON calls moved; update tests/test_web_perf.py"
    return re.findall(r'loadJSON\("([a-z0-9_-]+)"', m.group(1))


def eager_after_first_frame():
    m = re.search(r"const EAGER_DATA = \[(.*?)\]", MAIN.read_text(encoding="utf-8"), re.S)
    assert m, "main.js: EAGER_DATA moved; update tests/test_web_perf.py"
    return re.findall(r'"([a-z0-9_-]+)"', m.group(1))


def sizes(paths):
    raw = gz = 0
    for p in paths:
        b = p.read_bytes()
        raw += len(b)
        gz += len(gzip.compress(b, 6))
    return raw, gz


class LoadBudgetTest(unittest.TestCase):
    def test_first_frame_data_under_budget(self):
        names = first_frame_data()
        self.assertIn("world", names)
        files = [WEB / "data" / f"{n}.json" for n in names]
        raw, gz = sizes([f for f in files if f.exists()])
        self.assertLessEqual(raw, FIRST_FRAME_DATA_RAW, f"first-frame data {raw:,} B raw ({', '.join(names)})")
        self.assertLessEqual(gz, FIRST_FRAME_DATA_GZIP, f"first-frame data {gz:,} B gzip ({', '.join(names)})")

    def test_eager_layer_data_under_budget(self):
        files = [WEB / "data" / f"{n}.json" for n in eager_after_first_frame()]
        raw, _ = sizes([f for f in files if f.exists()])
        self.assertLessEqual(raw, AFTER_FIRST_FRAME_DATA_RAW, f"EAGER_DATA {raw:,} B raw")

    def test_first_frame_js_under_budget(self):
        mods = static_closure(MAIN, WEB / "js" / "render" / "snapshot.js")
        raw, gz = sizes([WEB / m for m in mods])
        self.assertLessEqual(raw, FIRST_FRAME_JS_RAW, f"{len(mods)} modules before the first frame: {raw:,} B raw")
        self.assertLessEqual(gz, FIRST_FRAME_JS_GZIP, f"{len(mods)} modules before the first frame: {gz:,} B gzip")


class PreloadTest(unittest.TestCase):
    def setUp(self):
        self.html = (WEB / "index.html").read_text(encoding="utf-8")

    def test_modulepreload_matches_static_imports(self):
        listed = set(re.findall(r'<link rel="modulepreload" href="([^"]+)">', self.html))
        want = static_closure(MAIN, WEB / "js" / "render" / "snapshot.js")
        self.assertEqual(sorted(want - listed), [], "modules main.js imports that index.html does not modulepreload")
        self.assertEqual(sorted(listed - want), [], "modulepreloads in index.html that main.js no longer imports")

    def test_data_preload_matches_first_frame_data(self):
        listed = re.findall(r'<link rel="preload" href="data/([a-z0-9_-]+)\.json" as="fetch" crossorigin>', self.html)
        self.assertEqual(sorted(listed), sorted(first_frame_data()))


if __name__ == "__main__":
    unittest.main()
