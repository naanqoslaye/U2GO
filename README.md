# U2GO — Video & Audio Downloader

Responsive frontend UI and Python backend powered by `yt-dlp` and `FFmpeg`.

## Requirements

- Python 3.10+
- [FFmpeg](https://ffmpeg.org/) (for MP3 conversion and high-resolution MP4 video+audio merging)
- `yt-dlp` (installed via `requirements.txt`)

## Quick Start

```bash
pip install -r requirements.txt
python server.py
```

Open **http://127.0.0.1:8765/** in your browser.

## API Endpoints

- `GET /api/health` — Returns server status, Python version, `yt-dlp` version, and FFmpeg availability.
- `GET /api/search?q=<keyword>` — Searches videos and returns titles, thumbnails, durations, and URLs.
- `GET /api/info?url=<video_url>` — Extracts metadata and available `Video (MP4)`, `MP3`, and `Audio` formats.
- `GET /api/download?url=<video_url>&type=<video|mp3|audio>&quality=<...>&format_id=<...>` — Converts/merges and streams the requested file as an attachment.

## Environment Variables

- `HOST` — Bind address (default: `127.0.0.1`)
- `PORT` — Server port (default: `8765`)
