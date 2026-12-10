#!/usr/bin/env python3
"""
Shared U2GO Python API Client.

Dynamically resolves API_BASE:
  1. Explicit `api_base` argument
  2. `API_BASE` environment variable (e.g. https://u2go.onrender.com or https://<worker>.workers.dev)
  3. Optional config dict or JSON config file (`api_base` / `apiBase` / `API_BASE`)
  4. Local Python server default (`http://127.0.0.1:8765`, honoring HOST/PORT env vars)

Always validates HTTP status (`200 <= status_code < 300`) and response content
before decoding JSON, so plain-text 404/5xx responses ("Not Found") raise a
clear `APIError` instead of a JSON parse crash.
"""

from __future__ import annotations

import json
import os
import re
import sys
from pathlib import Path
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, unquote
from urllib.request import Request, urlopen


DEFAULT_LOCAL_HOST = "127.0.0.1"
DEFAULT_LOCAL_PORT = 8765


class APIError(RuntimeError):
    """Raised when an HTTP request fails or returns a non-OK / invalid JSON payload."""

    def __init__(
        self,
        message: str,
        status_code: int | None = None,
        url: str = "",
        body_preview: str = "",
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.url = url
        self.body_preview = body_preview


def _default_local_base() -> str:
    host = (os.environ.get("HOST") or DEFAULT_LOCAL_HOST).strip()
    if host in ("0.0.0.0", "::", ""):
        host = DEFAULT_LOCAL_HOST
    port = (os.environ.get("PORT") or str(DEFAULT_LOCAL_PORT)).strip()
    return f"http://{host}:{port}"


def resolve_api_base(
    api_base: str | None = None,
    config: dict[str, Any] | None = None,
    config_path: str | Path | None = None,
) -> str:
    """Resolve API_BASE for local server, .workers.dev, or .onrender.com."""
    candidates: list[str | None] = [
        api_base,
        os.environ.get("API_BASE"),
    ]

    if config:
        candidates.extend([
            config.get("API_BASE"),
            config.get("api_base"),
            config.get("apiBase"),
        ])

    if config_path:
        cfg_file = Path(config_path)
        if cfg_file.is_file():
            try:
                loaded = json.loads(cfg_file.read_text(encoding="utf-8"))
                if isinstance(loaded, dict):
                    candidates.extend([
                        loaded.get("API_BASE"),
                        loaded.get("api_base"),
                        loaded.get("apiBase"),
                    ])
            except (OSError, ValueError):
                pass

    for candidate in candidates:
        if isinstance(candidate, str) and candidate.strip():
            return candidate.strip().rstrip("/")

    return _default_local_base()


def _parse_json_or_raise(
    status_code: int,
    reason: str,
    url: str,
    content_type: str,
    raw_bytes: bytes,
) -> dict[str, Any]:
    text = raw_bytes.decode("utf-8", errors="replace").strip()
    preview = text[:200]
    is_ok = 200 <= status_code < 300

    parsed: Any = None
    if text:
        try:
            parsed = json.loads(text)
        except ValueError:
            parsed = None

    if not is_ok:
        if isinstance(parsed, dict) and parsed.get("error"):
            err_msg = str(parsed["error"])
        elif preview:
            err_msg = preview
        else:
            err_msg = reason or "Request failed"
        raise APIError(
            f"HTTP {status_code} {reason or ''} from {url}: {err_msg}".strip(),
            status_code=status_code,
            url=url,
            body_preview=preview,
        )

    if not isinstance(parsed, dict):
        raise APIError(
            f"Expected JSON object from {url} (status {status_code}, content-type '{content_type or 'unknown'}'), "
            f"got: {preview or '<empty body>'}",
            status_code=status_code,
            url=url,
            body_preview=preview,
        )

    return parsed


def _parse_filename(content_disposition: str, fallback: str) -> str:
    if not content_disposition:
        return fallback
    utf8_match = re.search(r"filename\*=UTF-8''([^;]+)", content_disposition, flags=re.IGNORECASE)
    if utf8_match:
        return unquote(utf8_match.group(1))
    ascii_match = re.search(r'filename="([^"]+)"', content_disposition, flags=re.IGNORECASE)
    if ascii_match:
        return ascii_match.group(1)
    return fallback


class U2GOClient:
    """HTTP client for U2GO local server (127.0.0.1:8765) and Cloudflare Workers / live domains."""

    def __init__(
        self,
        api_base: str | None = None,
        *,
        config: dict[str, Any] | None = None,
        config_path: str | Path | None = None,
        timeout: float = 30.0,
    ) -> None:
        self.api_base = resolve_api_base(api_base=api_base, config=config, config_path=config_path)
        self.timeout = timeout

    def _build_url(self, path: str, params: dict[str, str] | None = None) -> str:
        clean_path = "/" + path.lstrip("/")
        url = f"{self.api_base}{clean_path}"
        if params:
            filtered = {k: v for k, v in params.items() if v is not None and v != ""}
            if filtered:
                url = f"{url}?{urlencode(filtered)}"
        return url

    def request_json(
        self,
        path: str,
        params: dict[str, str] | None = None,
        method: str = "GET",
    ) -> dict[str, Any]:
        url = self._build_url(path, params)
        req = Request(
            url,
            method=method,
            headers={
                "Accept": "application/json",
                "User-Agent": "U2GOClient/1.0",
            },
        )
        try:
            with urlopen(req, timeout=self.timeout) as resp:
                status_code = getattr(resp, "status", resp.getcode())
                reason = getattr(resp, "reason", "OK")
                content_type = resp.headers.get("Content-Type", "")
                raw_bytes = resp.read()
        except HTTPError as exc:
            raw_bytes = exc.read() if exc.fp else b""
            content_type = exc.headers.get("Content-Type", "") if exc.headers else ""
            return _parse_json_or_raise(exc.code, exc.reason, url, content_type, raw_bytes)
        except URLError as exc:
            raise APIError(f"Network error contacting {url}: {exc.reason}", url=url) from exc

        return _parse_json_or_raise(status_code, reason, url, content_type, raw_bytes)

    def health(self) -> dict[str, Any]:
        return self.request_json("/api/health")

    def search(self, query: str) -> dict[str, Any]:
        return self.request_json("/api/search", {"q": query})

    def info(self, media_url: str) -> dict[str, Any]:
        return self.request_json("/api/info", {"url": media_url})

    def download(
        self,
        media_url: str,
        media_type: str = "video",
        quality: str = "",
        format_id: str = "",
    ) -> tuple[bytes, str, str]:
        url = self._build_url(
            "/api/download",
            {
                "url": media_url,
                "type": media_type,
                "quality": quality,
                "format_id": format_id,
            },
        )
        req = Request(url, headers={"User-Agent": "U2GOClient/1.0"})
        try:
            with urlopen(req, timeout=max(self.timeout, 120.0)) as resp:
                status_code = getattr(resp, "status", resp.getcode())
                reason = getattr(resp, "reason", "OK")
                content_type = resp.headers.get("Content-Type", "application/octet-stream")
                disposition = resp.headers.get("Content-Disposition", "")
                data = resp.read()
        except HTTPError as exc:
            raw_bytes = exc.read() if exc.fp else b""
            content_type = exc.headers.get("Content-Type", "") if exc.headers else ""
            _parse_json_or_raise(exc.code, exc.reason, url, content_type, raw_bytes)
            raise
        except URLError as exc:
            raise APIError(f"Network error contacting {url}: {exc.reason}", url=url) from exc

        if not (200 <= status_code < 300):
            _parse_json_or_raise(status_code, reason, url, content_type, data)

        fallback_ext = ".mp3" if media_type == "mp3" else ".mp4"
        filename = _parse_filename(disposition, f"u2go_download{fallback_ext}")
        return data, filename, content_type


if __name__ == "__main__":
    target = sys.argv[1] if len(sys.argv) > 1 else None
    client = U2GOClient(api_base=target)
    print(f"Target API_BASE: {client.api_base}")
    try:
        health_data = client.health()
        print("GET /api/health ->", json.dumps(health_data, indent=2))
    except APIError as err:
        print(f"Health check failed: {err}", file=sys.stderr)
        sys.exit(1)

    try:
        client.request_json("/api/does-not-exist")
    except APIError as err:
        print(f"GET /api/does-not-exist -> handled cleanly: {err}")
