"""Static checks on the web front end's user-facing text (there is no JS test runner; see docs/MANUAL_CHECKS.md)."""
import re
import unittest
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent / "web"
# Commercial game names that must not appear in the shipped front end (CLAUDE.md: no game branding).
GAME_NAMES = re.compile(r"\bCivilization\b|\bCiv\b|Sid Meier|Firaxis|SimCity|Age of Empires|Polytopia|Humankind")


def front_end_files():
    for pattern in ("*.js", "*.html", "*.css"):
        for p in WEB.rglob(pattern):
            rel = p.relative_to(WEB)
            if "data" in rel.parts:
                continue
            yield p, rel.as_posix()


class WebTextTest(unittest.TestCase):
    def test_no_game_brand_names(self):
        hits = []
        for p, rel in front_end_files():
            for n, line in enumerate(p.read_text(encoding="utf-8").splitlines(), 1):
                if not GAME_NAMES.search(line):
                    continue
                hits.append(f"{rel}:{n}: {line.strip()[:100]}")
        self.assertEqual(hits, [], "game brand names in web/:\n" + "\n".join(hits))

    def test_help_links_auciv_source_zip(self):
        help_js = (WEB / "js" / "app" / "help.js").read_text(encoding="utf-8")
        self.assertIn('"auciv-source.zip"', help_js)
        self.assertNotIn("usaciv-source.zip", help_js)
        self.assertIn("karpathy.ai/usaciv", help_js)  # the MIT credit stays


    def test_city_view_canvases_are_watched_for_loss(self):
        # A canvas kept or shown by the City View must be watched (render/canvasLoss.js watchCanvas / newCanvas), or a
        # GPU reset leaves it blank for good (the Citizens figures did, M1 QA). The 1x1 text-measuring probe in
        # bannerFocus.js holds no pixels anyone sees, so it is exempt.
        hits = []
        for p in (WEB / "js" / "ext" / "cityView").glob("*.js"):
            for n, line in enumerate(p.read_text(encoding="utf-8").splitlines(), 1):
                if 'createElement("canvas")' in line and "watchCanvas(" not in line and "probe" not in line:
                    hits.append(f"{p.name}:{n}: {line.strip()[:100]}")
        self.assertEqual(hits, [], "unwatched canvases in ext/cityView:\n" + "\n".join(hits))


if __name__ == "__main__":
    unittest.main()
