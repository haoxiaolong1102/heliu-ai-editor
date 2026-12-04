#!/usr/bin/env python3
"""Import the reviewed legacy manifest through the normal local resource APIs.

No database access, external URLs, arbitrary file import, model calls, or original
SEAL configuration access. Runtime discovery does not contain a credential: pass
the new runtime's launch token through --token-fd (preferred) or the environment.
"""

import argparse
import hashlib
import http.client
import json
import os
from pathlib import Path
import re
import secrets
import stat
import sys
import tempfile
import time
from urllib.parse import urlsplit


MANIFEST = Path(__file__).resolve().parents[2] / "seal-codex-bridge/mengyang-legacy-library.json"
MANIFEST_SHA256 = "f2c4491b71d140205d1f6c3924f7434c8ace00424364ecdce00297dc47bafc8b"
DATA_DIR = Path.home() / "Library/Application Support/MengyangStudio"
SOURCE_ROOT = Path.home() / "Library/Application Support/local.xingjue.mengyang.editor/workbench"
IMPORTER = "mengyang-legacy-library/v1"
MAX_RESPONSE = 5 << 20
FORMATS = {
    ("audio", "audio/mpeg"): {".mp3"},
    ("audio", "audio/mp4"): {".m4a"},
    ("audio", "audio/wav"): {".wav"},
    ("image", "image/png"): {".png"},
}


class ImportFailure(Exception):
    """Only fixed, non-sensitive reasons may cross the output boundary."""

    def __init__(self, reason, status=None):
        super().__init__(reason)
        self.reason = reason
        self.status = status


def parse_base_url(value):
    try:
        parsed = urlsplit(value)
        port = parsed.port
    except ValueError:
        raise ImportFailure("invalid_local_base_url") from None
    if (parsed.scheme != "http" or parsed.hostname != "127.0.0.1"
            or parsed.netloc != f"127.0.0.1:{port}" or not port
            or parsed.path.rstrip("/") != "/api" or parsed.query or parsed.fragment):
        raise ImportFailure("invalid_local_base_url")
    return port


def load_runtime(path):
    # Discovery must never fall back to the original Seal/BeefTV workspaces.
    target = path.expanduser().resolve(strict=True)
    if target != (DATA_DIR / "runtime.json").resolve():
        raise ImportFailure("runtime_is_not_mengyang_studio")
    info = target.stat()
    if info.st_uid != os.getuid() or stat.S_IMODE(info.st_mode) & 0o077:
        raise ImportFailure("runtime_permissions_not_private")
    raw = json.loads(target.read_text())
    pid = raw.get("pid")
    if not isinstance(pid, int) or pid <= 0:
        raise ImportFailure("invalid_runtime_pid")
    try:
        os.kill(pid, 0)
    except OSError:
        raise ImportFailure("runtime_not_running") from None
    base_url = raw.get("baseUrl", "")
    parse_base_url(base_url)
    return base_url


def read_token(fd):
    if fd is not None:
        # Read only the dedicated descriptor. Never accept a token as a CLI arg.
        with os.fdopen(os.dup(fd), "rb") as stream:
            value = stream.read(4097).decode("ascii").strip()
    else:
        value = os.environ.pop("MENGYANG_DESKTOP_TOKEN", "").strip()
    if not value or len(value) > 4096 or not re.fullmatch(r"[!-~]+", value):
        raise ImportFailure("missing_or_invalid_desktop_token")
    return value


def load_manifest(path):
    raw = path.read_bytes()
    if hashlib.sha256(raw).hexdigest() != MANIFEST_SHA256:
        raise ImportFailure("manifest_not_reviewed_whitelist")
    manifest = json.loads(raw)
    if manifest.get("schemaVersion") != 1 or Path(manifest["sourceRoot"]).resolve() != SOURCE_ROOT.resolve():
        raise ImportFailure("manifest_source_mismatch")
    if len(manifest.get("assets", [])) != 305:
        raise ImportFailure("manifest_count_mismatch")
    seen = set()
    for entry in manifest["assets"]:
        if entry["id"] in seen:
            raise ImportFailure("duplicate_manifest_id")
        seen.add(entry["id"])
        if not re.fullmatch(r"[0-9a-f]{64}", entry["sha256"]):
            raise ImportFailure("invalid_manifest_hash")
        if not entry.get("originalName") or not entry.get("license"):
            raise ImportFailure("missing_original_name_or_license")
    return manifest


def read_asset(entry):
    path = Path(entry["absolutePath"]).resolve(strict=True)
    relative = path.relative_to(SOURCE_ROOT.resolve())
    allowed_root = "bundled-audio" if entry["kind"] == "audio" else "bundled-stickers"
    if relative.parts[:2] != ("data", allowed_root):
        raise ImportFailure("asset_outside_whitelist_root")
    formats = FORMATS.get((entry["kind"], entry["mimeType"]), set())
    if path.suffix.lower() not in formats:
        raise ImportFailure("unsupported_manifest_media")
    if not path.is_file() or not 0 < entry["bytes"] <= 50 << 20:
        raise ImportFailure("invalid_asset_file")
    payload = path.read_bytes()
    if len(payload) != entry["bytes"] or hashlib.sha256(payload).hexdigest() != entry["sha256"]:
        raise ImportFailure("asset_changed_since_review")
    return path, payload


class LocalAPI:
    def __init__(self, base_url, token):
        self.port = parse_base_url(base_url)
        self.token = token

    def request(self, method, route, payload=None, content_type="application/json", idempotency=None):
        if not route.startswith("/assets/") and route != "/resources" and not re.fullmatch(r"/resources/[A-Za-z0-9_-]+", route):
            raise ImportFailure("request_not_allowlisted")
        if isinstance(payload, dict):
            payload = json.dumps(payload, ensure_ascii=False).encode()
        headers = {"X-Desktop-Token": self.token, "Content-Type": content_type}
        if idempotency:
            headers["X-Idempotency-Key"] = idempotency
        # http.client ignores proxy environment variables and never redirects.
        for attempt in range(4):
            connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=90)
            try:
                connection.request(method, "/api" + route, body=payload, headers=headers)
                response = connection.getresponse()
                status = response.status
                retry_after = response.getheader("Retry-After", "1")
                raw = response.read(MAX_RESPONSE + 1)
            except (OSError, http.client.HTTPException):
                if attempt < 3:
                    time.sleep(1 + attempt)
                    continue
                raise ImportFailure("local_transport_failed") from None
            finally:
                connection.close()
            if status == 429 and attempt < 3:
                delay = min(60, max(1, int(retry_after))) if retry_after.isdigit() else 15
                time.sleep(delay)
                continue
            if 300 <= status < 400:
                raise ImportFailure("redirect_rejected", status)
            if len(raw) > MAX_RESPONSE:
                raise ImportFailure("response_too_large", status)
            if status < 200 or status >= 300:
                # Never echo an arbitrary server message or response body.
                raise ImportFailure("http_request_failed", status)
            try:
                envelope = json.loads(raw)
            except (ValueError, UnicodeError):
                raise ImportFailure("invalid_response_envelope", status) from None
            if not isinstance(envelope, dict) or envelope.get("code") != 0 or not isinstance(envelope.get("data"), dict):
                raise ImportFailure("unsuccessful_response_envelope", status)
            return envelope["data"]
        raise ImportFailure("request_retry_limit")

    def upload(self, entry, path, content):
        boundary = "mengyang-" + secrets.token_hex(16)
        chunks = []
        for key in ("kind", "width", "height", "durationMs"):
            if key in entry:
                chunks.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{key}"\r\n\r\n{entry[key]}\r\n'.encode())
        # Use a safe content-derived transport filename; original names remain
        # in the asset title and provenance. No source path is sent to upload.
        filename = entry["sha256"] + path.suffix.lower()
        chunks += [f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{filename}"\r\nContent-Type: {entry["mimeType"]}\r\n\r\n'.encode(), content, f"\r\n--{boundary}--\r\n".encode()]
        data = self.request("POST", "/resources", b"".join(chunks),
                            f"multipart/form-data; boundary={boundary}", "mengyang-library:" + entry["sha256"])
        return data.get("resource", {})


def validate_resource(resource, entry):
    resource_id = resource.get("id", "")
    if not re.fullmatch(r"[A-Za-z0-9_-]+", resource_id):
        raise ImportFailure("invalid_resource_id")
    if resource.get("kind") != entry["kind"] or resource.get("status") != "ready" or resource.get("size") != entry["bytes"]:
        raise ImportFailure("resource_not_ready_or_mismatched")
    return resource_id


def asset_id(entry):
    return "mengyang_lib_" + entry["sha256"]


def build_asset(entry, resource):
    resource_id = validate_resource(resource, entry)
    # Stable same-origin URL survives app restarts and dynamic listening ports.
    media_url = f"/api/resources/{resource_id}/file"
    data = {
        "storageKey": "resource:" + resource_id, "url": media_url,
        "dataUrl": media_url, "width": resource.get("width") or entry.get("width", 0),
        "height": resource.get("height") or entry.get("height", 0),
        "durationMs": resource.get("durationMs") or entry.get("durationMs", 0),
        "bytes": resource["size"], "mimeType": resource.get("mimeType") or entry["mimeType"],
    }
    data["duration"] = data["durationMs"] / 1000
    metadata = {key: entry[key] for key in (
        "originalName", "displayName", "source", "sourceURL", "license", "provenance",
        "namingStatus", "placement", "category") if key in entry}
    metadata.update({"importer": IMPORTER, "sha256": entry["sha256"], "legacyId": entry["id"],
                     "legacyRelativePath": str(Path(entry["absolutePath"]).relative_to(SOURCE_ROOT)),
                     "sourceFileName": Path(entry["absolutePath"]).name,
                     "legacyMetadata": entry.get("metadata", {})})
    role = entry.get("metadata", {}).get("role", "")
    tags = ["萌样素材库", entry.get("source", "")]
    tags += ["贴纸"] if entry["kind"] == "image" else (["配乐"] if role == "bgm" else ["音效"])
    return {"id": asset_id(entry), "kind": entry["kind"], "category": "material",
            "status": "confirmed", "title": entry["originalName"], "source": entry.get("source", ""),
            "tags": [value for value in tags if value], "metadata": metadata, "data": data,
            "coverUrl": media_url if entry["kind"] == "image" else ""}


def import_asset(api, entry, path, payload):
    stable_id = asset_id(entry)
    try:
        existing = api.request("GET", "/assets/" + stable_id)["asset"]
    except ImportFailure as exc:
        if exc.status != 404:
            raise
        existing = None
    if existing is not None:
        metadata = existing.get("metadata", {})
        if (existing.get("id") != stable_id or existing.get("kind") != entry["kind"]
                or metadata.get("importer") != IMPORTER or metadata.get("sha256") != entry["sha256"]):
            raise ImportFailure("existing_asset_collision")
        if existing.get("status") == "archived":
            raise ImportFailure("existing_asset_archived")
        storage_key = existing.get("data", {}).get("storageKey", "")
        if not re.fullmatch(r"resource:[A-Za-z0-9_-]+", storage_key):
            raise ImportFailure("existing_asset_resource_missing")
        resource = api.request("GET", "/resources/" + storage_key[9:])["resource"]
        validate_resource(resource, entry)
        return "reused", storage_key[9:]
    resource = api.upload(entry, path, payload)
    asset = build_asset(entry, resource)
    api.request("PUT", "/assets/" + stable_id, {"asset": asset})
    saved = api.request("GET", "/assets/" + stable_id).get("asset", {})
    if saved.get("metadata", {}).get("sha256") != entry["sha256"] or saved.get("data", {}).get("storageKey") != asset["data"]["storageKey"]:
        raise ImportFailure("saved_asset_verification_failed")
    return "created", resource["id"]


def write_report(path, report):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w", dir=path.parent, prefix=".library-import-", delete=False) as stream:
        temporary = Path(stream.name)
        try:
            json.dump(report, stream, ensure_ascii=False, indent=2)
            stream.write("\n")
            stream.flush()
            os.fsync(stream.fileno())
            os.replace(temporary, path)
        finally:
            temporary.unlink(missing_ok=True)


def run(args):
    manifest = load_manifest(args.manifest)
    selected = manifest["assets"]
    if args.asset_id:
        by_id = {entry["id"]: entry for entry in selected}
        if set(args.asset_id) - set(by_id):
            raise ImportFailure("requested_asset_not_in_whitelist")
        selected = [by_id[key] for key in dict.fromkeys(args.asset_id)]
    report = {"schemaVersion": 1, "importer": IMPORTER, "dryRun": args.dry_run,
              "manifestSHA256": MANIFEST_SHA256, "selected": len(selected),
              "expectedCopyBytes": sum({x["sha256"]: x["bytes"] for x in selected}.values()),
              "fontsDeferred": len(manifest.get("fonts", [])), "results": [], "failures": []}
    print(f"Reviewed media: {len(selected)}; at most {report['expectedCopyBytes'] / (1 << 20):.2f} MiB copied once. Fonts deferred: {report['fontsDeferred']}.")
    api = None
    if not args.dry_run:
        base_url = args.base_url or load_runtime(args.runtime)
        api = LocalAPI(base_url, read_token(args.token_fd))
    for index, entry in enumerate(selected, 1):
        item = {"legacyId": entry["id"], "assetId": asset_id(entry), "title": entry["originalName"], "sha256": entry["sha256"]}
        try:
            path, payload = read_asset(entry)
            if api is None:
                item["status"] = "validated"
            else:
                item["status"], item["resourceId"] = import_asset(api, entry, path, payload)
        except ImportFailure as exc:
            item.update(status="failed", reason=exc.reason)
            if exc.status is not None:
                item["httpStatus"] = exc.status
        except (OSError, ValueError, KeyError, TypeError):
            item.update(status="failed", reason="file_or_contract_validation_failed")
        report["results"].append(item)
        if item["status"] == "failed":
            report["failures"].append(item.copy())
        report["completed"] = index
        write_report(args.report, report)
        if index % 25 == 0 or index == len(selected):
            print(f"Processed {index}/{len(selected)}; failed {len(report['failures'])}.", flush=True)
        if item.get("httpStatus") in (401, 403):
            print("Stopped: local runtime authorization is unavailable.")
            break
    report["counts"] = {state: sum(item["status"] == state for item in report["results"])
                        for state in ("validated", "created", "reused", "failed")}
    write_report(args.report, report)
    print(json.dumps(report["counts"]))
    print(f"Report: {args.report}")
    return 1 if report["failures"] or report.get("completed", 0) != len(selected) else 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    destination = parser.add_mutually_exclusive_group()
    destination.add_argument("--runtime", type=Path, default=DATA_DIR / "runtime.json")
    destination.add_argument("--base-url", help="Temporary new Mengyang runtime: exactly http://127.0.0.1:PORT/api")
    parser.add_argument("--token-fd", type=int, help="Dedicated inherited pipe descriptor; no token is printed or saved")
    parser.add_argument("--manifest", type=Path, default=MANIFEST)
    parser.add_argument("--report", type=Path, default=MANIFEST.parent / "mengyang-library-import-report.json")
    parser.add_argument("--asset-id", action="append", help="Import only this reviewed manifest ID; repeatable")
    parser.add_argument("--dry-run", action="store_true", help="Verify all files without reading auth or contacting any app")
    args = parser.parse_args()
    try:
        return run(args)
    except ImportFailure as exc:
        print("Import stopped: " + exc.reason, file=sys.stderr)
        return 2
    except (OSError, ValueError, KeyError, TypeError):
        print("Import stopped: local_input_validation_failed", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
