# U2GO — Video & Audio Downloader

Responsive frontend UI and Python backend powered by `yt-dlp` and `FFmpeg`. Works identically both locally (`http://127.0.0.1:8765`) and when hosted on a live domain.

## Requirements

- Python 3.10+
- [FFmpeg](https://ffmpeg.org/) (for MP3 conversion and high-resolution MP4 video+audio merging)
- `yt-dlp` (installed via `requirements.txt`)

## 1. Run Locally

```bash
pip install -r requirements.txt
python server.py
```

Open **http://127.0.0.1:8765/** in your browser.

To run on a custom host or port, set `HOST` and `PORT`:

```bash
# PowerShell
$env:HOST="127.0.0.1"; $env:PORT="9000"; python server.py

# Linux / macOS
HOST=127.0.0.1 PORT=9000 python server.py
```

## 2. Host on Your Live Domain

### Option A — Single-origin full-stack deployment (Recommended)
Deploy this repository using the included `Dockerfile` (or `render.yaml`) on **Render**, **Railway**, **Fly.io**, or a **VPS**, then attach your custom domain (e.g. `https://u2go.example.com`).

- `server.py` serves both the frontend UI and `/api/*` on the same domain.
- When a cloud platform injects `PORT` without `HOST`, `server.py` automatically binds `0.0.0.0:$PORT`.
- Leave `apiBase: ''` in `config.js` so all API requests automatically go to your live domain.

```bash
docker build -t u2go .
docker run -p 8765:8765 -e HOST=0.0.0.0 -e PORT=8765 u2go
```

### Option B — Split hosting (Static frontend + separate Python backend)
If you host the static files (`index.html`, `styles.css`, `config.js`, `app.js`, `assets/`) on GitHub Pages, Netlify, Vercel, or Cloudflare Pages and host `server.py` on a separate backend domain:

1. Edit `config.js` and set `apiBase` to your backend URL (no trailing slash):
   ```js
   window.U2GO_CONFIG = {
     apiBase: 'https://api.yourdomain.com',
     localFallbackApiBase: 'http://127.0.0.1:8765'
   };
   ```
2. On your backend host, optionally restrict CORS to your live domain:
   ```bash
   ALLOWED_ORIGINS=https://yourdomain.com,https://www.yourdomain.com
   ```

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `HOST` | `127.0.0.1` (or `0.0.0.0` when `PORT` is set) | Server bind address |
| `PORT` | `8765` | Server listening port |
| `ALLOWED_ORIGINS` | `*` | Comma-separated allowed CORS origins for split hosting |

## API Endpoints

- `GET /api/health` (and `HEAD /api/health`) — Server status, Python version, `yt-dlp` version, and FFmpeg availability.
- `GET /api/search?q=<keyword>` — Searches videos and returns titles, thumbnails, durations, and URLs.
- `GET /api/info?url=<video_url>` — Extracts metadata and available `Video (MP4)`, `MP3`, and `Audio` formats.
- `GET /api/download?url=<video_url>&type=<video|mp3|audio>&quality=<...>&format_id=<...>` — Converts/merges and streams the requested file as an attachment.
