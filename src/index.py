"""
Cloudflare Python Worker entrypoint for U2GO (*.workers.dev, optionally proxying media routes to *.onrender.com).

RUNTIME COMPATIBILITY NOTE (yt_dlp & ffmpeg):
Cloudflare Python Workers execute inside Pyodide (WebAssembly) in V8 isolates:
  - No OS shell or `subprocess` support (cannot invoke ffmpeg / ffprobe).
  - No local filesystem search (`find_ffmpeg()`, `shutil.which()`, WinGet/Program Files paths).
  - No raw TCP sockets or native media transcoding required by `yt_dlp` + `ffmpeg`.

Keep heavy media extraction/transcoding on your local or containerized `server.py`
and point `UPSTREAM_API_BASE` in Wrangler vars/secrets at that backend URL.
All API routes and unknown paths return structured JSON instead of raw plain-text "Not Found".
"""

from __future__ import annotations

import json
from urllib.parse import parse_qs, urlparse

from workers import Response, WorkerEntrypoint, fetch


RUNTIME_LIMITATION_NOTE = (
    "Cloudflare Python Workers run in Pyodide/WASM without subprocesses, local filesystem binaries, "
    "or raw sockets, so find_ffmpeg(), FFmpeg transcoding, and yt_dlp cannot run directly inside the Worker. "
    "Keep media processing on server.py (local or Docker/VPS) and set UPSTREAM_API_BASE in Wrangler."
)


def _cors_headers(request, allowed_origins_raw: str) -> dict[str, str]:
    allowed = [
        o.strip().rstrip("/")
        for o in (allowed_origins_raw or "*").split(",")
        if o.strip()
    ]
    req_origin = (request.headers.get("Origin") or "").strip().rstrip("/")

    headers: dict[str, str] = {
        "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Accept",
        "Access-Control-Expose-Headers": "Content-Disposition, Content-Length",
    }
    if "*" in allowed:
        headers["Access-Control-Allow-Origin"] = "*"
    elif req_origin and req_origin in allowed:
        headers["Access-Control-Allow-Origin"] = req_origin
        headers["Vary"] = "Origin"
    return headers


def _json_response(
    payload: dict,
    request,
    allowed_origins_raw: str,
    status: int = 200,
    head_only: bool = False,
) -> Response:
    headers = _cors_headers(request, allowed_origins_raw)
    headers["Content-Type"] = "application/json; charset=utf-8"
    headers["Cache-Control"] = "no-store"
    body = "" if head_only else json.dumps(payload, ensure_ascii=False)
    return Response(body, status=status, headers=headers)


async def _proxy_json_route(
    upstream_base: str,
    path: str,
    query: str,
    request,
    allowed_origins_raw: str,
) -> Response:
    target_url = f"{upstream_base}{path}"
    if query:
        target_url = f"{target_url}?{query}"

    try:
        upstream_resp = await fetch(
            target_url,
            method="GET",
            headers={"Accept": "application/json"},
        )
    except Exception as exc:
        return _json_response(
            {
                "error": f"Failed to reach UPSTREAM_API_BASE ({upstream_base}): {exc}",
                "status": 502,
            },
            request,
            allowed_origins_raw,
            status=502,
        )

    status = int(upstream_resp.status)
    raw_text = await upstream_resp.text()
    parsed = None
    if raw_text:
        try:
            parsed = json.loads(raw_text)
        except ValueError:
            parsed = None

    if not (200 <= status < 300):
        err_msg = (
            parsed.get("error")
            if isinstance(parsed, dict) and parsed.get("error")
            else (raw_text.strip()[:200] or f"Upstream returned HTTP {status}")
        )
        return _json_response(
            {
                "error": err_msg,
                "upstream_status": status,
                "status": status,
            },
            request,
            allowed_origins_raw,
            status=status,
        )

    if not isinstance(parsed, dict):
        return _json_response(
            {
                "error": f"Upstream returned non-JSON payload for {path}",
                "upstream_status": status,
                "status": 502,
            },
            request,
            allowed_origins_raw,
            status=502,
        )

    return _json_response(parsed, request, allowed_origins_raw, status=status)


async def _proxy_download_route(
    upstream_base: str,
    query: str,
    request,
    allowed_origins_raw: str,
) -> Response:
    target_url = f"{upstream_base}/api/download"
    if query:
        target_url = f"{target_url}?{query}"

    try:
        upstream_resp = await fetch(target_url, method="GET")
    except Exception as exc:
        return _json_response(
            {
                "error": f"Failed to reach UPSTREAM_API_BASE ({upstream_base}): {exc}",
                "status": 502,
            },
            request,
            allowed_origins_raw,
            status=502,
        )

    status = int(upstream_resp.status)
    if not (200 <= status < 300):
        raw_text = await upstream_resp.text()
        err_msg = raw_text.strip()[:200] or f"Upstream download failed with HTTP {status}"
        try:
            parsed = json.loads(raw_text)
            if isinstance(parsed, dict) and parsed.get("error"):
                err_msg = str(parsed["error"])
        except ValueError:
            pass
        return _json_response(
            {"error": err_msg, "upstream_status": status, "status": status},
            request,
            allowed_origins_raw,
            status=status,
        )

    headers = _cors_headers(request, allowed_origins_raw)
    headers["Content-Type"] = upstream_resp.headers.get("Content-Type") or "application/octet-stream"
    headers["Cache-Control"] = "no-store"
    disposition = upstream_resp.headers.get("Content-Disposition")
    if disposition:
        headers["Content-Disposition"] = disposition
    content_length = upstream_resp.headers.get("Content-Length")
    if content_length:
        headers["Content-Length"] = content_length

    return Response(upstream_resp.body, status=status, headers=headers)


class Default(WorkerEntrypoint):
    async def fetch(self, request):
        allowed_origins = str(getattr(self.env, "ALLOWED_ORIGINS", "*") or "*")
        upstream_base = str(getattr(self.env, "UPSTREAM_API_BASE", "") or "").strip().rstrip("/")

        method = (request.method or "GET").upper()
        if method == "OPTIONS":
            headers = _cors_headers(request, allowed_origins)
            headers["Access-Control-Max-Age"] = "86400"
            return Response("", status=204, headers=headers)

        parsed_url = urlparse(request.url)
        raw_path = parsed_url.path or "/"
        path = raw_path.rstrip("/") if raw_path.startswith("/api/") else raw_path
        query = parsed_url.query or ""
        params = parse_qs(query)

        # 1. Health endpoint (works on *.workers.dev with or without an *.onrender.com upstream)
        if path == "/api/health" and method in ("GET", "HEAD"):
            payload = {
                "ok": True,
                "runtime": "cloudflare-python-worker",
                "host": parsed_url.netloc,
                "ytdlp": False,
                "ffmpeg": False,
                "upstream_configured": bool(upstream_base),
                "runtime_note": RUNTIME_LIMITATION_NOTE,
            }
            if upstream_base and method == "GET":
                try:
                    up_resp = await fetch(f"{upstream_base}/api/health", method="GET")
                    up_status = int(up_resp.status)
                    payload["upstream_status"] = up_status
                    if 200 <= up_status < 300:
                        up_text = await up_resp.text()
                        try:
                            up_json = json.loads(up_text)
                            if isinstance(up_json, dict):
                                payload["ytdlp"] = bool(up_json.get("ytdlp"))
                                payload["ffmpeg"] = bool(up_json.get("ffmpeg"))
                                payload["upstream_health"] = up_json
                        except ValueError:
                            payload["upstream_error"] = "Upstream /api/health returned non-JSON."
                except Exception as exc:
                    payload["upstream_error"] = str(exc)

            return _json_response(
                payload,
                request,
                allowed_origins,
                status=200,
                head_only=(method == "HEAD"),
            )

        # 2. Media API routes defined in README.md
        if path in ("/api/search", "/api/info", "/api/download"):
            if method != "GET":
                return _json_response(
                    {"error": f"Method {method} not allowed for {path}", "status": 405},
                    request,
                    allowed_origins,
                    status=405,
                )

            if path == "/api/search" and not (params.get("q") or [""])[0].strip():
                return _json_response(
                    {"error": "Missing search query parameter 'q'.", "status": 400},
                    request,
                    allowed_origins,
                    status=400,
                )

            if path in ("/api/info", "/api/download") and not (params.get("url") or [""])[0].strip():
                return _json_response(
                    {"error": "Missing 'url' parameter.", "status": 400},
                    request,
                    allowed_origins,
                    status=400,
                )

            if not upstream_base:
                return _json_response(
                    {
                        "error": (
                            f"{path} requires yt_dlp and FFmpeg on the Python container/local server (server.py). "
                            "Set UPSTREAM_API_BASE in wrangler.toml or via `wrangler secret put UPSTREAM_API_BASE`."
                        ),
                        "runtime": "cloudflare-python-worker",
                        "runtime_note": RUNTIME_LIMITATION_NOTE,
                        "status": 501,
                    },
                    request,
                    allowed_origins,
                    status=501,
                )

            if path == "/api/download":
                return await _proxy_download_route(upstream_base, query, request, allowed_origins)
            return await _proxy_json_route(upstream_base, path, query, request, allowed_origins)

        # 3. Unknown /api/* route -> always structured JSON 404 (never plain-text "Not Found")
        if raw_path.startswith("/api/") or raw_path == "/api":
            return _json_response(
                {"error": "Not Found", "path": raw_path, "status": 404},
                request,
                allowed_origins,
                status=404,
            )

        # 4. Serve static frontend assets via Workers Static Assets binding
        assets_binding = getattr(self.env, "ASSETS", None)
        if assets_binding is not None:
            asset_resp = await assets_binding.fetch(request)
            if int(asset_resp.status) != 404:
                return asset_resp

        # 5. Any unknown non-asset route -> structured JSON 404
        return _json_response(
            {"error": "Not Found", "path": raw_path, "status": 404},
            request,
            allowed_origins,
            status=404,
        )
