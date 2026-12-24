#!/usr/bin/env python3
"""
Local review page for skeleton candidates.

    python scripts/review_server.py        # then open http://localhost:8765

Shows every animal's contenders (original + test cutout), the suggested pick with its
reason, and rejects with theirs. Clicking a candidate overrides the pick; "Skip" drops the
animal. "Save choices" writes raw_images/review/choices.json, which apply_picks.py reads.

Only listens on localhost. Uses no third-party packages.
"""
from __future__ import annotations

import json
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CAND = ROOT / "raw_images" / "candidates"
REVIEW = ROOT / "raw_images" / "review"
PAGE = Path(__file__).resolve().parent / "review"
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8765


def read_json(path: Path, default):
    try:
        return json.loads(path.read_text())
    except (OSError, ValueError):
        return default


def review_data() -> dict:
    animals = []
    for f in sorted(CAND.glob("*/candidates.json")):
        d = read_json(f, None)
        if not d:
            continue
        # Keep the page light: drop bulky fields it doesn't show.
        for c in d["candidates"]:
            c.pop("thumb_url", None)
            c.pop("categories", None)
        animals.append(d)
    return {
        "animals": animals,
        "picks": read_json(REVIEW / "picks.json", {}),
        "choices": read_json(REVIEW / "choices.json", {}),
    }


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=str(ROOT), **kw)

    def log_message(self, *_):  # quiet
        pass

    def _json(self, obj, status=200):
        body = json.dumps(obj).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path.split("?", 1)[0] in ("/", "/index.html"):
            self.path = "/scripts/review/index.html"
        elif self.path == "/api/data":
            return self._json(review_data())
        elif not (self.path.startswith("/raw_images/candidates/") or self.path.startswith("/scripts/review/")):
            return self.send_error(404)
        return super().do_GET()

    def do_POST(self):
        if self.path != "/api/choices":
            return self.send_error(404)
        n = int(self.headers.get("Content-Length", 0))
        try:
            choices = json.loads(self.rfile.read(n) or b"{}")
        except ValueError:
            return self._json({"ok": False, "error": "bad JSON"}, 400)
        REVIEW.mkdir(parents=True, exist_ok=True)
        (REVIEW / "choices.json").write_text(json.dumps(choices, indent=2))
        return self._json({"ok": True, "saved": len(choices)})


if __name__ == "__main__":
    print(f"Review page: http://localhost:{PORT}   (Ctrl+C to stop)")
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
