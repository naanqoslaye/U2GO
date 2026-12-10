// U2GO Frontend Runtime Configuration
//
// Leave `apiBase` empty ("") for same-origin requests:
//   - Local Python server: http://127.0.0.1:8765 (or custom HOST/PORT)
//   - Render hosting:      https://<your-service>.onrender.com
//   - Cloudflare Worker:   https://<worker>.workers.dev
//
// Set `apiBase` only if hosting static files separately from your backend
// (no trailing slash, e.g. "https://u2go.onrender.com").
window.U2GO_CONFIG = {
  apiBase: '',
  localFallbackApiBase: 'http://127.0.0.1:8765'
};
