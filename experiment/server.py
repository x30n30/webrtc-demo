"""
Offline experiment server — loopback only (127.0.0.1:7373).
Serves static files from experiment/app/ and provides
JSON API endpoints for saving session data to experiment/exports/.

Usage:  python server.py [port]
"""

import datetime
import hashlib
import re
import json
import mimetypes
import os
import pathlib
import sys
import urllib.parse
from http.server import BaseHTTPRequestHandler, HTTPServer

PORT = 7373
HERE = pathlib.Path(__file__).parent
APP_DIR = HERE / "app"
DATA_DIR = HERE / "data"
EXPORTS_DIR = HERE / "exports"
EXPORTS_DIR.mkdir(exist_ok=True)

mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("text/css", ".css")
mimetypes.add_type("audio/wav", ".wav")
mimetypes.add_type("application/json", ".json")
mimetypes.add_type("application/wasm", ".wasm")


class ExperimentHandler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        ts = datetime.datetime.now().strftime("%H:%M:%S")
        print(f"[{ts}] {fmt % args}")

    def _send_json(self, status, data):
        body = json.dumps(data).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "null")
        self.end_headers()
        self.wfile.write(body)

    def _serve_static(self, root: pathlib.Path, url_path: str):
        if url_path in ("", "/"):
            url_path = "/index.html"
        try:
            file_path = (root / url_path.lstrip("/")).resolve()
            file_path.relative_to(root)   # path traversal guard
        except (ValueError, Exception):
            self.send_response(403)
            self.end_headers()
            return
        if not file_path.exists() or not file_path.is_file():
            self.send_response(404)
            self.end_headers()
            return
        body = file_path.read_bytes()
        mime = mimetypes.guess_type(str(file_path))[0] or "application/octet-stream"
        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(200)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        if path == "/api/status":
            self._send_json(200, {"status": "ok", "version": "M4",
                                  "exports_dir": str(EXPORTS_DIR)})
            return

        if path == "/api/list-exports":
            try:
                files = sorted(str(p.name) for p in EXPORTS_DIR.glob("*.json"))
                self._send_json(200, {"files": files})
            except Exception as e:
                self._send_json(500, {"error": str(e)})
            return

        if path.startswith("/data/"):
            self._serve_static(DATA_DIR, path[len("/data"):])
            return

        self._serve_static(APP_DIR, path)

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        length = int(self.headers.get("Content-Length", 0))
        body = self.rfile.read(length) if length else b""

        if path == "/api/save":
            try:
                data = json.loads(body)
                p_code = str(data.get("participant_code", "unknown")).replace("/", "_").replace("..", "_")
                p_code = re.sub(r"[^A-Za-z0-9_-]", "_", p_code)[:64]
                session_id = str(data.get("session_id", ""))
                s_id = hashlib.sha256(session_id.encode()).hexdigest()[:24] if session_id else None
                ts     = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
                # Separate consent records
                is_consent = data.get("record_type") == "consent"
                prefix = "consent_" if is_consent else ""
                filename = f"{prefix}{p_code}_{s_id or ts}.json"
                out_path = EXPORTS_DIR / filename
                temp = out_path.with_suffix(".tmp")
                with open(temp, "w", encoding="utf-8") as f:
                    json.dump(data, f, indent=2, ensure_ascii=False)
                temp.replace(out_path)
                self._send_json(200, {"saved": filename, "path": str(out_path)})
            except Exception as e:
                self._send_json(500, {"error": str(e)})
            return

        if path == "/api/list-exports":
            try:
                files = sorted(str(p.name) for p in EXPORTS_DIR.glob("*.json"))
                self._send_json(200, {"files": files})
            except Exception as e:
                self._send_json(500, {"error": str(e)})
            return

        if path == "/api/load":
            try:
                data = json.loads(body)
                filename = data.get("filename", "")
                file_path = (EXPORTS_DIR / filename).resolve()
                file_path.relative_to(EXPORTS_DIR)   # traversal guard
                if file_path.exists():
                    content = json.loads(file_path.read_text(encoding="utf-8"))
                    self._send_json(200, content)
                else:
                    self._send_json(404, {"error": "not found"})
            except Exception as e:
                self._send_json(500, {"error": str(e)})
            return

        self._send_json(404, {"error": "unknown endpoint"})


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else PORT
    server = HTTPServer(("127.0.0.1", port), ExperimentHandler)
    print("=" * 60)
    print(f" Spatial Audio Experiment Server")
    print(f" Participant : http://127.0.0.1:{port}")
    print(f" Facilitator : http://127.0.0.1:{port}/facilitator.html")
    print(f" Exports     : {EXPORTS_DIR}")
    print("=" * 60)
    print("Ctrl+C to stop\n")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nServer stopped.")


if __name__ == "__main__":
    main()
