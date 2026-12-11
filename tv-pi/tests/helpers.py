"""Shared bits for the tests: the repo's published art folder and a tiny local web server."""
import http.server
import os
import threading
from typing import Dict

HERE = os.path.dirname(os.path.abspath(__file__))
ART_DIR = os.environ.get("TVPI_TEST_ART") or os.path.join(os.path.dirname(os.path.dirname(HERE)), "public", "tv-pi")


class Served:
    """A local HTTP server over a dict {path: bytes}; counts requests per path."""

    def __init__(self, files: Dict[str, bytes], statuses: Dict[str, int] = None, etags: Dict[str, str] = None, redirects: Dict[str, str] = None):
        self.files = files
        self.statuses = statuses or {}
        self.etags = etags or {}  # path -> ETag; a matching If-None-Match gets 304
        self.redirects = redirects or {}  # path -> Location (302)
        self.hits: Dict[str, int] = {}
        outer = self

        class Handler(http.server.BaseHTTPRequestHandler):
            def do_GET(self):  # noqa: N802
                outer.hits[self.path] = outer.hits.get(self.path, 0) + 1
                outer.last_headers = dict(self.headers)
                location = outer.redirects.get(self.path)
                if location:
                    self.send_response(302)
                    self.send_header("Location", location)
                    self.end_headers()
                    return
                etag = outer.etags.get(self.path)
                if etag and self.headers.get("If-None-Match") == etag:
                    self.send_response(304)
                    self.end_headers()
                    return
                status = outer.statuses.get(self.path)
                if status:
                    self.send_response(status)
                    self.end_headers()
                    return
                body = outer.files.get(self.path)
                if body is None:
                    self.send_response(404)
                    self.end_headers()
                    return
                self.send_response(200)
                if etag:
                    self.send_header("ETag", etag)
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, *args):
                pass

        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}"
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.last_headers: Dict[str, str] = {}

    def __enter__(self):
        self.thread.start()
        return self

    def __exit__(self, *exc):
        self.server.shutdown()
        self.server.server_close()
