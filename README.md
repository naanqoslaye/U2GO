# U2GO — Video & Audio Downloader

Responsive frontend UI, local/Render Python backend (`server.py`), shared Python API client (`api_client.py`), and Cloudflare Python Worker (`src/index.py`) configured for `http://127.0.0.1:8765`, `*.onrender.com`, and `*.workers.dev`.

## Requirements

- Python 3.10+
- [FFmpeg](https://ffmpeg.org/) (for MP3 conversion and high-resolution MP4 video+audio merging on `server.py`)
- `yt-dlp` (installed via `requirements.txt`)
- [Wrangler](https://developers.cloudflare.com/workers/wrangler/) (only needed to deploy `src/index.py` to Cloudflare Workers)

## 1. Run Locally (`http://127.0.0.1:8765`)

```bash
pip install -r requirements.txt
python server.py
```

Open **http://127.0.0.1:8765/** in your browser (or check **http://127.0.0.1:8765/api/health**).

To override host/port:

```bash
# PowerShell
$env:HOST="127.0.0.1"; $env:PORT="9000"; python server.py

# Linux / macOS
HOST=127.0.0.1 PORT=9000 python server.py
```

## 2. Deploy Full Backend + Frontend on Render (`*.onrender.com`)

Connect this repository to **Render** using the included `render.yaml` and `Dockerfile`:
- Runs `server.py` inside Docker with Python 3.12, `yt-dlp`, and `FFmpeg` pre-installed.
- Automatically binds `HOST=0.0.0.0` and Render's injected `$PORT`.
- Serves both the frontend UI (`/`) and all live media APIs (`/api/health`, `/api/search`, `/api/info`, `/api/download`) on `https://<your-service>.onrender.com`.

## 3. Deploy Edge Entrypoint on Cloudflare Python Workers (`*.workers.dev`)

`wrangler.toml` configures:
- Python Worker entrypoint at `src/index.py` (`Default(WorkerEntrypoint)`) with `compatibility_flags = ["python_workers"]`
- `workers_dev = true` (serves on `https://u2go.<account>.workers.dev`)
- Workers Static Assets (`[assets]` + `.assetsignore`) with `run_worker_first = true` so `/api/*` always routes to `src/index.py` and never hits a static 404 mismatch

```bash
# Deploy Worker + static frontend assets to *.workers.dev
npx wrangler deploy

# Point the Worker at your Render deployment for /api/search, /api/info, /api/download
npx wrangler secret put UPSTREAM_API_BASE
# Enter e.g. https://u2go.onrender.com
```

### Runtime Compatibility Note (`yt_dlp` & `ffmpeg`)

| Feature | Local / Render Docker `server.py` | Cloudflare Python Worker (`src/index.py`) |
|---|---|---|
| `/api/health` & structured JSON errors | Supported | Supported |
| Static frontend serving (`/`, `assets/*`) | Supported | Supported (via `ASSETS`) |
| `find_ffmpeg()` / `shutil.which()` / local paths | Supported | **Not supported** (Pyodide/WASM sandbox, no OS binaries) |
| `ffmpeg` subprocesses (MP3 / MP4 merging) | Supported | **Not supported** (no `subprocess` in Workers) |
| `yt_dlp` native media extraction & downloads | Supported | **Not supported** (proxy to `*.onrender.com` via `UPSTREAM_API_BASE`) |

Keep heavy media downloading and FFmpeg transcoding on your local or Render Docker `server.py`, and set `UPSTREAM_API_BASE` on Cloudflare Workers to your `https://<your-service>.onrender.com` URL so `/api/search`, `/api/info`, and `/api/download` proxy cleanly. Without `UPSTREAM_API_BASE`, those Worker routes return a structured `501` JSON explanation instead of crashing.

## 4. Shared Python API Client (`api_client.py`)

`api_client.py` dynamically selects `API_BASE` (`API_BASE` env var -> config -> default `http://127.0.0.1:8765`) and always checks HTTP status before decoding JSON so 404 plain-text `"Not Found"` responses raise a clear `APIError`.

```python
from api_client import U2GOClient

# Defaults to http://127.0.0.1:8765 locally, or reads API_BASE env var
client = U2GOClient()
print(client.health())
```

### Quick Verification CLI

```bash
# 1) Local check (127.0.0.1:8765)
python api_client.py

# 2) Render (*.onrender.com) & Cloudflare Worker (*.workers.dev) check
API_BASE=https://u2go.onrender.com python api_client.py
API_BASE=https://u2go.<your-subdomain>.workers.dev python api_client.py
```

## Environment Variables

| Variable | Where | Default | Description |
|---|---|---|---|
| `HOST` | `server.py` | `127.0.0.1` (or `0.0.0.0` when `PORT` is set) | Bind address |
| `PORT` | `server.py` | `8765` | Listening port |
| `ALLOWED_ORIGINS` | `server.py` & Worker | `*` | Comma-separated CORS origins |
| `UPSTREAM_API_BASE` | Cloudflare Worker | `""` | Render/VPS `server.py` URL (e.g. `https://u2go.onrender.com`) |
| `API_BASE` | `api_client.py` | `http://127.0.0.1:8765` | Target API base URL for Python client calls |

## API Endpoints

- `GET /api/health` (and `HEAD /api/health`) — Runtime status, `yt-dlp` & FFmpeg availability.
- `GET /api/search?q=<keyword>` — Searches videos and returns titles, thumbnails, durations, and URLs.
- `GET /api/info?url=<video_url>` — Extracts metadata and available `Video (MP4)`, `MP3`, and `Audio` formats.
- `GET /api/download?url=<video_url>&type=<video|mp3|audio>&quality=<...>&format_id=<...>` — Converts/merges and streams the requested file as an attachment.
- Any unknown route (e.g. `/api/unknown`) — Returns `404` structured JSON `{"error": "Not Found", "path": "...", "status": 404}`.
