"""pipeline serve: every response says Cache-Control: no-cache and keeps Last-Modified (cheap 304 revalidation)."""

import functools
import http.server
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path

from pipeline.__main__ import NoCacheHandler


class ServeHeadersTest(unittest.TestCase):
    def test_no_cache_and_last_modified(self):
        with tempfile.TemporaryDirectory() as tmp:
            Path(tmp, "a.js").write_text("export const x = 1;\n")
            handler = functools.partial(NoCacheHandler, directory=tmp)
            handler.log_message = lambda *a: None
            srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
            threading.Thread(target=srv.serve_forever, daemon=True).start()
            try:
                url = f"http://127.0.0.1:{srv.server_address[1]}/a.js"
                with urllib.request.urlopen(url) as r:
                    self.assertEqual(r.headers["Cache-Control"], "no-cache")
                    last = r.headers["Last-Modified"]
                    self.assertTrue(last)
                req = urllib.request.Request(url, headers={"If-Modified-Since": last})
                with self.assertRaises(urllib.error.HTTPError) as cm:
                    urllib.request.urlopen(req)
                self.assertEqual(cm.exception.code, 304)
                self.assertEqual(cm.exception.headers["Cache-Control"], "no-cache")
            finally:
                srv.shutdown()
                srv.server_close()


if __name__ == "__main__":
    unittest.main()
