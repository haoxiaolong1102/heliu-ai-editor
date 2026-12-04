import copy
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import importlib.util
import json
from pathlib import Path
import tempfile
import threading
import unittest


spec = importlib.util.spec_from_file_location("library_import", Path(__file__).with_name("import-mengyang-library.py"))
library = importlib.util.module_from_spec(spec)
spec.loader.exec_module(library)


class ImportLibraryTests(unittest.TestCase):
    def test_url_boundary_rejects_credentials_external_hosts_and_paths(self):
        for url in ("http://localhost:1234/api", "https://127.0.0.1:1234/api",
                    "http://127.0.0.1:1234/api?token=test", "http://x@127.0.0.1:1234/api",
                    "http://127.0.0.1:1234/api/../other", "http://example.com/api"):
            with self.subTest(url=url), self.assertRaises(library.ImportFailure):
                library.parse_base_url(url)
        self.assertEqual(library.parse_base_url("http://127.0.0.1:1234/api"), 1234)

    def test_unreviewed_manifest_is_rejected_before_files_are_read(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "manifest.json"
            path.write_text('{"assets": []}')
            with self.assertRaisesRegex(library.ImportFailure, "manifest_not_reviewed_whitelist"):
                library.load_manifest(path)

    def test_real_api_contract_retry_preserves_name_license_and_user_changes(self):
        state = {"uploads": 0, "writes": 0, "asset": None, "retry": True}
        content = b"test-only-media"
        digest = hashlib.sha256(content).hexdigest()
        entry = {"id": "test-whitelist-entry", "sha256": digest, "kind": "audio",
                 "originalName": "Original Name", "source": "Original Provider", "license": "Original Terms",
                 "mimeType": "audio/mpeg", "bytes": len(content), "durationMs": 2000,
                 "absolutePath": str(library.SOURCE_ROOT / "data/bundled-audio/test.mp3")}
        resource = {"id": "test-resource", "kind": "audio", "status": "ready", "size": len(content),
                    "mimeType": "audio/mpeg", "durationMs": 2000}
        token = "test-private-launch-token"

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def respond(self, status, data):
                encoded = json.dumps({"code": 0 if status == 200 else status, "data": data}).encode()
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(encoded)))
                self.end_headers()
                self.wfile.write(encoded)

            def do_GET(self):
                if self.headers.get("X-Desktop-Token") != token:
                    return self.respond(403, {})
                if self.path.startswith("/api/assets/"):
                    return self.respond(200, {"asset": state["asset"]}) if state["asset"] else self.respond(404, {})
                if self.path == "/api/resources/test-resource":
                    return self.respond(200, {"resource": resource})
                self.respond(404, {})

            def do_POST(self):
                self.rfile.read(int(self.headers["Content-Length"]))
                if self.headers.get("X-Desktop-Token") != token:
                    return self.respond(403, {})
                if self.headers.get("X-Idempotency-Key") != "mengyang-library:" + digest:
                    return self.respond(400, {})
                state["uploads"] += 1
                self.respond(200, {"resource": resource})

            def do_PUT(self):
                raw = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                if self.headers.get("X-Desktop-Token") != token:
                    return self.respond(403, {})
                state["writes"] += 1
                if state["retry"]:
                    state["retry"] = False
                    return self.respond(500, {})
                state["asset"] = raw["asset"]
                self.respond(200, {"asset": {"id": state["asset"]["id"]}})

        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            api = library.LocalAPI(f"http://127.0.0.1:{server.server_port}/api", token)
            with self.assertRaises(library.ImportFailure):
                library.import_asset(api, entry, Path("test.mp3"), content)
            self.assertEqual(library.import_asset(api, entry, Path("test.mp3"), content)[0], "created")
            self.assertEqual(state["asset"]["title"], "Original Name")
            self.assertEqual(state["asset"]["metadata"]["license"], "Original Terms")
            self.assertEqual(state["asset"]["source"], "Original Provider")
            state["asset"]["title"] = "User renamed it"
            before = copy.deepcopy(state)
            self.assertEqual(library.import_asset(api, entry, Path("test.mp3"), content)[0], "reused")
            self.assertEqual(state, before)
            self.assertNotIn(token, json.dumps(state["asset"]))
        finally:
            server.shutdown()
            server.server_close()
            thread.join()

    def test_redirect_does_not_forward_authorization(self):
        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_GET(self):
                self.send_response(302)
                self.send_header("Location", "http://example.com/steal")
                self.end_headers()

        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            api = library.LocalAPI(f"http://127.0.0.1:{server.server_port}/api", "test-token")
            with self.assertRaisesRegex(library.ImportFailure, "redirect_rejected"):
                api.request("GET", "/assets/test")
        finally:
            server.shutdown()
            server.server_close()
            thread.join()


if __name__ == "__main__":
    unittest.main()
