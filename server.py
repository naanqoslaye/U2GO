#!/usr/bin/env python3
"""
U2GO Backend Server
Serves the U2GO frontend UI and provides real media search, info, and download APIs
powered by yt-dlp and FFmpeg.
"""

from __future__ import annotations

import ipaddress
import json
import mimetypes
import os
import re
import shutil
import socket
import sys
import tempfile
import traceback
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, quote, urlparse

try:
    import yt_dlp
except ImportError:
    yt_dlp = None  # Handled gracefully in /api/health and error responses


BASE_DIR = Path(__file__).resolve().parent
ALLOWED_STATIC_EXTENSIONS = {".html", ".css", ".js", ".svg", ".png", ".webp", ".ico", ".jpg", ".jpeg"}

# Locally defaults to 127.0.0.1:8765.
# On cloud platforms that inject PORT without HOST (Render, Railway, Fly, Heroku),
# automatically binds 0.0.0.0 unless HOST is explicitly set.
PORT = int(os.environ.get("PORT", "8765"))
HOST = os.environ.get("HOST") or ("0.0.0.0" if os.environ.get("PORT") else "127.0.0.1")

# Comma-separated allowed CORS origins for split frontend/backend hosting, or "*" (default).
ALLOWED_ORIGINS = [
    o.strip().rstrip("/")
    for o in os.environ.get("ALLOWED_ORIGINS", "*").split(",")
    if o.strip()
]


def find_ffmpeg() -> str | None:
    """Locate ffmpeg executable in PATH or common Windows WinGet / system directories.

    NOTE: Local/container Python runtime only. Cloudflare Python Workers (Pyodide/WASM)
    cannot run shutil.which(), filesystem globs, subprocesses, or FFmpeg binaries.
    """
    found = shutil.which("ffmpeg")
    if found:
        return found

    candidates: list[Path] = []
    local_app = os.environ.get("LOCALAPPDATA", "")
    if local_app:
        winget_links = Path(local_app) / "Microsoft" / "WinGet" / "Links" / "ffmpeg.exe"
        candidates.append(winget_links)
        winget_pkgs = Path(local_app) / "Microsoft" / "WinGet" / "Packages"
        if winget_pkgs.exists():
            candidates.extend(winget_pkgs.glob("Gyan.FFmpeg*/*/bin/ffmpeg.exe"))
            candidates.extend(winget_pkgs.glob("Gyan.FFmpeg*/*/*/bin/ffmpeg.exe"))
            candidates.extend(winget_pkgs.glob("*FFmpeg*/*/bin/ffmpeg.exe"))

    for base in (Path("C:/ffmpeg/bin/ffmpeg.exe"), Path("C:/Program Files/ffmpeg/bin/ffmpeg.exe")):
        candidates.append(base)

    for path in candidates:
        if path.is_file():
            return str(path)
    return None


def validate_public_url(raw_url: str) -> str:
    """Validate that a user-provided URL is http(s) and does not point to private/loopback addresses."""
    url = (raw_url or "").strip()
    if not url:
        raise ValueError("Please provide a valid URL.")

    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise ValueError("Only http:// and https:// URLs are supported.")

    hostname = (parsed.hostname or "").strip().lower()
    if not hostname or hostname in ("localhost", "127.0.0.1", "::1", "0.0.0.0"):
        raise ValueError("Local or private network URLs are not allowed.")

    try:
        ip_obj = ipaddress.ip_address(hostname)
        if ip_obj.is_private or ip_obj.is_loopback or ip_obj.is_link_local or ip_obj.is_reserved:
            raise ValueError("Private network URLs are not allowed.")
    except ValueError as exc:
        if "not allowed" in str(exc):
            raise
        # Hostname is a domain name; check resolved IPs to prevent DNS-based SSRF
        try:
            infos = socket.getaddrinfo(hostname, None)
            for info in infos:
                resolved = ipaddress.ip_address(info[4][0])
                if resolved.is_private or resolved.is_loopback or resolved.is_link_local:
                    raise ValueError("Private network URLs are not allowed.")
        except socket.gaierror:
            pass

    return url


def format_duration(seconds: int | float | None) -> str:
    if seconds is None:
        return "00:00"
    total = max(0, int(seconds))
    hrs, rem = divmod(total, 3600)
    mins, secs = divmod(rem, 60)
    if hrs > 0:
        return f"{hrs}:{mins:02d}:{secs:02d}"
    return f"{mins:02d}:{secs:02d}"


def format_bytes(size: int | float | None) -> str:
    if not size or size <= 0:
        return "Auto"
    units = ("B", "KB", "MB", "GB")
    val = float(size)
    idx = 0
    while val >= 1024.0 and idx < len(units) - 1:
        val /= 1024.0
        idx += 1
    return f"{val:.1f} {units[idx]}"


def sanitize_filename(name: str, fallback: str = "u2go_media") -> str:
    cleaned = re.sub(r'[<>:"/\\|?*\x00-\x1f]+', "_", (name or "").strip())
    cleaned = re.sub(r"\s+", " ", cleaned).strip(" .")
    return (cleaned[:120] or fallback)


def build_base_ydl_opts(ffmpeg_path: str | None) -> dict[str, Any]:
    opts: dict[str, Any] = {
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "nocheckcertificate": False,
        "socket_timeout": 20,
    }
    if ffmpeg_path:
        opts["ffmpeg_location"] = str(Path(ffmpeg_path).parent)
    return opts


def search_videos(query: str, limit: int = 8) -> list[dict[str, Any]]:
    if yt_dlp is None:
        raise RuntimeError("yt-dlp is not installed. Run: pip install -r requirements.txt")

    ffmpeg_path = find_ffmpeg()
    opts = build_base_ydl_opts(ffmpeg_path)
    opts.update({
        "extract_flat": True,
        "skip_download": True,
    })

    with yt_dlp.YoutubeDL(opts) as ydl:
        data = ydl.extract_info(f"ytsearch{limit}:{query}", download=False)

    entries = (data or {}).get("entries") or []
    results: list[dict[str, Any]] = []
    for item in entries:
        if not item:
            continue
        vid_id = item.get("id") or ""
        vid_url = item.get("url") or item.get("webpage_url") or ""
        if vid_id and not vid_url.startswith("http"):
            vid_url = f"https://www.youtube.com/watch?v={vid_id}"

        thumb = ""
        thumbs = item.get("thumbnails") or []
        if thumbs:
            thumb = thumbs[-1].get("url") or ""
        elif item.get("thumbnail"):
            thumb = item["thumbnail"]
        elif vid_id:
            thumb = f"https://i.ytimg.com/vi/{vid_id}/hqdefault.jpg"

        results.append({
            "id": vid_id,
            "title": item.get("title") or "Untitled Video",
            "url": vid_url,
            "duration": format_duration(item.get("duration")),
            "channel": item.get("channel") or item.get("uploader") or "YouTube",
            "thumbnail": thumb,
        })
    return results


def get_video_info(raw_url: str) -> dict[str, Any]:
    if yt_dlp is None:
        raise RuntimeError("yt-dlp is not installed. Run: pip install -r requirements.txt")

    url = validate_public_url(raw_url)
    ffmpeg_path = find_ffmpeg()
    has_ffmpeg = bool(ffmpeg_path)

    opts = build_base_ydl_opts(ffmpeg_path)
    opts["skip_download"] = True

    with yt_dlp.YoutubeDL(opts) as ydl:
        info = ydl.extract_info(url, download=False)

    if not info:
        raise ValueError("Could not extract media details from this URL.")

    duration = info.get("duration") or 0
    formats = info.get("formats") or []

    # Find best audio size estimate for merged video+audio formats
    best_audio_size = 0
    audio_formats_raw: list[dict[str, Any]] = []
    for f in formats:
        if f.get("vcodec") == "none" and f.get("acodec") not in (None, "none"):
            size = f.get("filesize") or f.get("filesize_approx") or 0
            if not size and duration and f.get("abr"):
                size = int(duration * (float(f["abr"]) * 1000 / 8))
            if size > best_audio_size:
                best_audio_size = size
            audio_formats_raw.append({
                "format_id": str(f.get("format_id") or ""),
                "ext": (f.get("ext") or "m4a").upper(),
                "abr": int(round(float(f.get("abr") or 0))),
                "size": size,
            })

    # Group video formats by standard heights
    video_by_height: dict[int, dict[str, Any]] = {}
    for f in formats:
        height = f.get("height")
        vcodec = f.get("vcodec")
        acodec = f.get("acodec")
        if not height or not vcodec or vcodec == "none":
            continue
        height = int(height)
        if height < 144:
            continue

        is_progressive = acodec not in (None, "none")
        if not has_ffmpeg and not is_progressive:
            continue

        ext = (f.get("ext") or "mp4").lower()
        size = f.get("filesize") or f.get("filesize_approx") or 0
        if not size and duration and f.get("tbr"):
            size = int(duration * (float(f["tbr"]) * 1000 / 8))
        total_size = size if is_progressive else (size + best_audio_size if size else 0)

        # Prefer MP4 & progressive or higher bitrate for each resolution
        score = (
            100 if ext == "mp4" else 0,
            50 if is_progressive else 0,
            float(f.get("tbr") or 0),
        )
        existing = video_by_height.get(height)
        if existing is None or score > existing["_score"]:
            badge = ""
            if height >= 2160:
                badge = "4K"
            elif height >= 1440:
                badge = "2K"
            elif height >= 1080:
                badge = "Full HD"
            elif height >= 720:
                badge = "HD"

            video_by_height[height] = {
                "height": height,
                "label": f"{height}p (.mp4)" if (has_ffmpeg or ext == "mp4") else f"{height}p (.{ext})",
                "badge": badge,
                "size": format_bytes(total_size),
                "format_id": str(f.get("format_id") or ""),
                "progressive": is_progressive,
                "_score": score,
            }

    video_list = []
    for height in sorted(video_by_height.keys(), reverse=True):
        entry = dict(video_by_height[height])
        entry.pop("_score", None)
        video_list.append(entry)

    # Fallback single "Best MP4" option if site provides an opaque single stream
    if not video_list:
        video_list.append({
            "height": 0,
            "label": "Best Quality (.mp4)",
            "badge": "Auto",
            "size": "Auto",
            "format_id": "best",
            "progressive": True,
        })

    # MP3 options (powered by FFmpeg)
    mp3_bitrates = [
        (320, "HQ"),
        (256, ""),
        (192, ""),
        (128, ""),
        (64, ""),
    ]
    mp3_list = []
    for kbps, badge in mp3_bitrates:
        est_size = int(duration * (kbps * 1000 / 8)) if duration else 0
        mp3_list.append({
            "quality": str(kbps),
            "label": f"MP3 - {kbps}kbps",
            "badge": badge if has_ffmpeg else "FFmpeg req.",
            "size": format_bytes(est_size),
            "available": has_ffmpeg,
        })

    # Deduplicated native audio options
    audio_seen: set[tuple[str, int]] = set()
    audio_list: list[dict[str, Any]] = []
    for af in sorted(audio_formats_raw, key=lambda x: (x["ext"] != "M4A", -x["abr"])):
        key = (af["ext"], af["abr"])
        if key in audio_seen or not af["format_id"]:
            continue
        audio_seen.add(key)
        kbps_text = f"{af['abr']}kbps" if af["abr"] else "Auto"
        audio_list.append({
            "format_id": af["format_id"],
            "label": f"{af['ext']} - {kbps_text}",
            "badge": "HQ" if af["abr"] >= 160 else "",
            "size": format_bytes(af["size"]),
        })
        if len(audio_list) >= 6:
            break

    if not audio_list:
        audio_list.append({
            "format_id": "bestaudio/best",
            "label": "Best Audio",
            "badge": "",
            "size": "Auto",
        })

    return {
        "id": info.get("id") or "",
        "title": info.get("title") or "Untitled Video",
        "url": info.get("webpage_url") or url,
        "duration": format_duration(duration),
        "source": info.get("extractor_key") or urlparse(url).netloc,
        "channel": info.get("uploader") or info.get("channel") or "",
        "thumbnail": info.get("thumbnail") or "",
        "ffmpeg_available": has_ffmpeg,
        "formats": {
            "video": video_list[:8],
            "mp3": mp3_list,
            "audio": audio_list,
        },
    }


def download_media_to_temp(
    raw_url: str,
    media_type: str,
    quality: str,
    format_id: str,
) -> tuple[Path, str, str]:
    """Download/convert media into a temp folder and return (file_path, download_name, temp_dir)."""
    if yt_dlp is None:
        raise RuntimeError("yt-dlp is not installed. Run: pip install -r requirements.txt")

    url = validate_public_url(raw_url)
    ffmpeg_path = find_ffmpeg()
    has_ffmpeg = bool(ffmpeg_path)
    tmp_dir = tempfile.mkdtemp(prefix="u2go_")

    opts = build_base_ydl_opts(ffmpeg_path)
    opts["outtmpl"] = os.path.join(tmp_dir, "%(title).100s.%(ext)s")

    if media_type == "mp3":
        if not has_ffmpeg:
            shutil.rmtree(tmp_dir, ignore_errors=True)
            raise RuntimeError("FFmpeg is required for MP3 conversion.")
        kbps = quality if quality in ("64", "128", "192", "256", "320") else "192"
        opts["format"] = "bestaudio/best"
        opts["postprocessors"] = [{
            "key": "FFmpegExtractAudio",
            "preferredcodec": "mp3",
            "preferredquality": kbps,
        }]
    elif media_type == "audio":
        if format_id and re.fullmatch(r"[A-Za-z0-9_+./-]+", format_id):
            opts["format"] = format_id
        else:
            opts["format"] = "bestaudio[ext=m4a]/bestaudio/best"
    else:
        # Video download
        if quality and quality.isdigit() and int(quality) > 0:
            h = int(quality)
            if has_ffmpeg:
                opts["format"] = (
                    f"bestvideo[height<={h}][ext=mp4]+bestaudio[ext=m4a]/"
                    f"bestvideo[height<={h}]+bestaudio/best[height<={h}]/best"
                )
                opts["merge_output_format"] = "mp4"
            else:
                opts["format"] = f"best[height<={h}][ext=mp4]/best[height<={h}]/best"
        elif format_id and re.fullmatch(r"[A-Za-z0-9_+./-]+", format_id):
            opts["format"] = f"{format_id}+bestaudio/best" if has_ffmpeg else format_id
            if has_ffmpeg:
                opts["merge_output_format"] = "mp4"
        else:
            opts["format"] = "bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best"
            if has_ffmpeg:
                opts["merge_output_format"] = "mp4"

    try:
        with yt_dlp.YoutubeDL(opts) as ydl:
            info = ydl.extract_info(url, download=True)
            title = (info or {}).get("title") or "u2go_download"
    except Exception:
        shutil.rmtree(tmp_dir, ignore_errors=True)
        raise

    files = [p for p in Path(tmp_dir).iterdir() if p.is_file() and not p.name.endswith(".part")]
    if not files:
        shutil.rmtree(tmp_dir, ignore_errors=True)
        raise RuntimeError("Download finished, but no output file was produced.")

    # Pick the largest file (final merged output)
    out_file = max(files, key=lambda p: p.stat().st_size)
    ext = out_file.suffix or (".mp3" if media_type == "mp3" else ".mp4")
    download_name = f"{sanitize_filename(title)}{ext}"
    return out_file, download_name, tmp_dir


class U2GORequestHandler(BaseHTTPRequestHandler):
    server_version = "U2GO/1.0"

    def log_message(self, format: str, *args: Any) -> None:
        client_ip = (self.headers.get("X-Forwarded-For") or self.address_string()).split(",")[0].strip()
        sys.stdout.write(f"[U2GO] {client_ip} - {format % args}\n")
        sys.stdout.flush()

    def send_cors_headers(self) -> None:
        origin = (self.headers.get("Origin") or "").strip().rstrip("/")
        if "*" in ALLOWED_ORIGINS:
            self.send_header("Access-Control-Allow-Origin", "*")
        elif origin and origin in ALLOWED_ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
        self.send_header("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Accept")
        self.send_header("Access-Control-Expose-Headers", "Content-Disposition, Content-Length")

    def do_OPTIONS(self) -> None:
        self.send_response(HTTPStatus.NO_CONTENT)
        self.send_cors_headers()
        self.send_header("Access-Control-Max-Age", "86400")
        self.end_headers()

    def do_HEAD(self) -> None:
        parsed = urlparse(self.path)
        raw_path = parsed.path or "/"
        path = raw_path.rstrip("/") if raw_path.startswith("/api/") else raw_path
        if path == "/api/health":
            self.send_response(HTTPStatus.OK)
            self.send_cors_headers()
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.end_headers()
            return
        if raw_path.startswith("/api/") or raw_path == "/api":
            self.send_response(HTTPStatus.NOT_FOUND)
            self.send_cors_headers()
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.end_headers()
            return
        self.serve_static(raw_path, head_only=True)

    def send_json(self, status: int, payload: dict[str, Any]) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_cors_headers()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        raw_path = parsed.path or "/"
        path = raw_path.rstrip("/") if raw_path.startswith("/api/") else raw_path
        params = parse_qs(parsed.query)

        if path == "/api/health":
            ffmpeg_path = find_ffmpeg()
            self.send_json(HTTPStatus.OK, {
                "ok": True,
                "runtime": "local-python-server",
                "python": sys.version.split()[0],
                "ytdlp": getattr(yt_dlp, "version", None).__version__ if yt_dlp else None,
                "ffmpeg": bool(ffmpeg_path),
            })
            return

        if path == "/api/search":
            query = (params.get("q") or [""])[0].strip()
            if not query:
                self.send_json(HTTPStatus.BAD_REQUEST, {"error": "Missing search query parameter 'q'."})
                return
            try:
                results = search_videos(query)
                self.send_json(HTTPStatus.OK, {"query": query, "results": results})
            except Exception as exc:
                traceback.print_exc()
                self.send_json(HTTPStatus.BAD_GATEWAY, {"error": str(exc)})
            return

        if path == "/api/info":
            url = (params.get("url") or [""])[0].strip()
            if not url:
                self.send_json(HTTPStatus.BAD_REQUEST, {"error": "Missing 'url' parameter."})
                return
            try:
                info = get_video_info(url)
                self.send_json(HTTPStatus.OK, info)
            except ValueError as exc:
                self.send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
            except Exception as exc:
                traceback.print_exc()
                self.send_json(HTTPStatus.BAD_GATEWAY, {"error": str(exc)})
            return

        if path == "/api/download":
            url = (params.get("url") or [""])[0].strip()
            media_type = (params.get("type") or ["video"])[0].strip().lower()
            quality = (params.get("quality") or [""])[0].strip()
            format_id = (params.get("format_id") or [""])[0].strip()

            if not url:
                self.send_json(HTTPStatus.BAD_REQUEST, {"error": "Missing 'url' parameter."})
                return

            tmp_dir = ""
            try:
                out_file, download_name, tmp_dir = download_media_to_temp(
                    url, media_type, quality, format_id
                )
                file_size = out_file.stat().st_size
                content_type = mimetypes.guess_type(download_name)[0] or "application/octet-stream"
                ascii_name = download_name.encode("ascii", "ignore").decode("ascii") or f"u2go{out_file.suffix}"
                utf8_name = quote(download_name)

                self.send_response(HTTPStatus.OK)
                self.send_cors_headers()
                self.send_header("Content-Type", content_type)
                self.send_header("Content-Length", str(file_size))
                self.send_header(
                    "Content-Disposition",
                    f'attachment; filename="{ascii_name}"; filename*=UTF-8\'\'{utf8_name}',
                )
                self.send_header("Cache-Control", "no-store")
                self.end_headers()

                with out_file.open("rb") as fh:
                    while True:
                        chunk = fh.read(65536)
                        if not chunk:
                            break
                        self.wfile.write(chunk)
            except ValueError as exc:
                self.send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
            except BrokenPipeError:
                pass
            except Exception as exc:
                traceback.print_exc()
                self.send_json(HTTPStatus.BAD_GATEWAY, {"error": str(exc)})
            finally:
                if tmp_dir:
                    shutil.rmtree(tmp_dir, ignore_errors=True)
            return

        # Unknown /api/* route -> structured JSON 404 (never plain-text/HTML "Not Found")
        if raw_path.startswith("/api/") or raw_path == "/api":
            self.send_json(
                HTTPStatus.NOT_FOUND,
                {"error": "Not Found", "path": raw_path, "status": 404},
            )
            return

        # Serve static frontend assets
        self.serve_static(raw_path)

    def serve_static(self, req_path: str, head_only: bool = False) -> None:
        rel = "index.html" if req_path in ("/", "") else req_path.lstrip("/")
        target = (BASE_DIR / rel).resolve()

        # Prevent directory traversal and restrict to safe static asset types
        try:
            target.relative_to(BASE_DIR)
        except ValueError:
            if head_only:
                self.send_response(HTTPStatus.FORBIDDEN)
                self.send_cors_headers()
                self.end_headers()
            else:
                self.send_json(HTTPStatus.FORBIDDEN, {"error": "Forbidden", "path": req_path, "status": 403})
            return

        if not target.is_file() or target.suffix.lower() not in ALLOWED_STATIC_EXTENSIONS:
            if head_only:
                self.send_response(HTTPStatus.NOT_FOUND)
                self.send_cors_headers()
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.end_headers()
            else:
                self.send_json(HTTPStatus.NOT_FOUND, {"error": "Not Found", "path": req_path, "status": 404})
            return

        content_type, _ = mimetypes.guess_type(str(target))
        if target.suffix.lower() == ".svg":
            content_type = "image/svg+xml"
        elif target.suffix.lower() == ".html":
            content_type = "text/html; charset=utf-8"
        elif target.suffix.lower() == ".css":
            content_type = "text/css; charset=utf-8"
        elif target.suffix.lower() == ".js":
            content_type = "application/javascript; charset=utf-8"

        data = target.read_bytes()
        self.send_response(HTTPStatus.OK)
        self.send_cors_headers()
        self.send_header("Content-Type", content_type or "application/octet-stream")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        if not head_only:
            self.wfile.write(data)


def main() -> None:
    ffmpeg_path = find_ffmpeg()
    server = ThreadingHTTPServer((HOST, PORT), U2GORequestHandler)
    print(f"U2GO server running on http://{HOST}:{PORT}/", flush=True)
    print(f"yt-dlp: {'loaded' if yt_dlp else 'NOT INSTALLED'} | FFmpeg: {ffmpeg_path or 'NOT FOUND'}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down U2GO server...", flush=True)
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
