"""The deploy package carries the auciv names: auciv.zip → auciv/ → auciv-source.zip (whose files sit in auciv/)."""

import io
import tempfile
import unittest
import zipfile
from contextlib import redirect_stdout
from pathlib import Path
from unittest import mock

from pipeline import package


class PackageNamesTest(unittest.TestCase):
    def test_names(self):
        self.assertEqual(package.NAME, "auciv")
        self.assertEqual(package.SOURCE_ZIP, "auciv-source.zip")
        self.assertEqual(package.SITE.name, "auciv")

    def test_package_layout(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            web = root / "web"
            for rel in ("index.html", "data/world.json", "data/cities.json", "js/app.js", "dev/art.html"):
                (web / rel).parent.mkdir(parents=True, exist_ok=True)
                (web / rel).write_text("x")
            (root / "README.md").write_text("readme")
            (root / "CREDITS.md").write_text("credits")
            (root / "LICENSE").write_text("licence")
            (root / "pipeline").mkdir()
            (root / "pipeline" / "x.py").write_text("pass")
            (root / "usaciv.zip").write_bytes(b"stale")  # an old-name output is cleared away
            dist = root / "dist"
            with mock.patch.multiple(package, ROOT=root, WEB=web, DIST=dist, SITE=dist / "auciv"), \
                    redirect_stdout(io.StringIO()):
                package.cmd_package()
            self.assertFalse((root / "usaciv.zip").exists())
            with zipfile.ZipFile(root / "auciv.zip") as z:
                names = z.namelist()
                self.assertTrue(all(n.startswith("auciv/") for n in names), names)
                self.assertIn("auciv/index.html", names)
                self.assertIn("auciv/auciv-source.zip", names)
                # the licence and the data credits are served at the site root, next to index.html
                self.assertEqual(z.read("auciv/LICENSE"), b"licence")
                self.assertEqual(z.read("auciv/CREDITS.md"), b"credits")
                self.assertNotIn("auciv/dev/art.html", names)  # dev pages stay out of the site
                src = zipfile.ZipFile(io.BytesIO(z.read("auciv/auciv-source.zip"))).namelist()
            self.assertIn("auciv/README.md", src)
            self.assertIn("auciv/CREDITS.md", src)  # data attribution ships with the source
            self.assertIn("auciv/LICENSE", src)
            self.assertTrue((dist / "auciv" / "LICENSE").is_file() and (dist / "auciv" / "CREDITS.md").is_file())
            self.assertIn("auciv/web/dev/art.html", src)
            self.assertFalse(any("usaciv" in n for n in names + src))

    def test_package_needs_licence_and_credits(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            web = root / "web"
            for rel in ("index.html", "data/world.json", "data/cities.json"):
                (web / rel).parent.mkdir(parents=True, exist_ok=True)
                (web / rel).write_text("x")
            (root / "LICENSE").write_text("licence")  # CREDITS.md missing
            dist = root / "dist"
            with mock.patch.multiple(package, ROOT=root, WEB=web, DIST=dist, SITE=dist / "auciv"), \
                    redirect_stdout(io.StringIO()), self.assertRaises(SystemExit):
                package.cmd_package()


if __name__ == "__main__":
    unittest.main()
