// U2GO Frontend Runtime Configuration
//
// Leave `apiBase` empty ("") when the frontend and Python backend are served
// from the same origin (e.g. http://127.0.0.1:8765 locally, or https://yourdomain.com
// when deployed together with server.py).
//
// If you host the static frontend on one domain (e.g. GitHub Pages / Netlify)
// and host server.py on a separate backend URL, set `apiBase` to your backend
// origin without a trailing slash, e.g. "https://api.yourdomain.com".
window.U2GO_CONFIG = {
  apiBase: '',
  localFallbackApiBase: 'http://127.0.0.1:8765'
};
