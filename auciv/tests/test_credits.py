"""CREDITS.md must match what `pipeline credits` generates from the current web/data/sources.json."""

import copy
import unittest

from pipeline import credits


class CreditsUpToDateTest(unittest.TestCase):
    def test_credits_md_matches_sources_json(self):
        text = credits.CREDITS.read_text(encoding="utf-8")
        sources = credits.load_sources()
        self.assertEqual(text, credits.render(text, sources),
                         "CREDITS.md is out of date: run `uv run python -m pipeline credits`")

    def test_every_source_is_credited(self):
        text = credits.CREDITS.read_text(encoding="utf-8")
        for s in credits.load_sources():
            self.assertIn(f"(`{s['id']}`)", text)
            self.assertIn(s["license"], text)


class CreditsRenderTest(unittest.TestCase):
    SRC = [{"id": "abs_x", "title": "X", "publisher": "Australian Bureau of Statistics", "homepage": "https://abs.gov.au",
            "license": "CC BY 4.0. Source: Australian Bureau of Statistics.", "vintage": "2021"}]

    def test_blocks_replaced_and_prose_kept(self):
        tmpl = "intro\n<!-- credits:begin {0} -->\nstale\n<!-- credits:end {0} -->\nend\n"
        text = "".join(tmpl.format(n) for n in ("count", "licences", "datasets", "attribution", "unverified"))
        out = credits.render(text, self.SRC)
        self.assertNotIn("stale", out)
        self.assertIn("**1 datasets**: 1 from 1 publishers", out)
        self.assertEqual(out, credits.render(out, self.SRC))

    def test_missing_block_fails(self):
        with self.assertRaises(ValueError):
            credits.render("no blocks here", self.SRC)

    def test_unknown_publisher_or_licence_fails(self):
        s = copy.deepcopy(self.SRC)
        s[0]["publisher"] = "Somebody new"
        with self.assertRaises(ValueError):
            credits.blocks(s)
        s = copy.deepcopy(self.SRC)
        s[0]["license"] = "CC BY-SA 4.0"
        with self.assertRaises(ValueError):
            credits.blocks(s)


if __name__ == "__main__":
    unittest.main()
