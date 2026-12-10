(function () {
  'use strict';

  const mobileMenuToggle = document.getElementById('mobileMenuToggle');
  const headerMenu = document.getElementById('headerMenu');
  const langSwitcher = document.getElementById('langSwitcher');
  const langToggle = document.getElementById('langToggle');
  const langDropdown = document.getElementById('langDropdown');
  const currentLangLabel = document.getElementById('currentLangLabel');
  const heroTitle = document.getElementById('heroTitle');
  const queryInput = document.getElementById('queryInput');
  const converterForm = document.getElementById('converterForm');
  const suggestionBox = document.getElementById('suggestionBox');
  const converterOutput = document.getElementById('converterOutput');

  const modal = document.getElementById('y2mModal');
  const modalTitle = document.getElementById('y2mModalTitle');
  const modalBody = document.getElementById('y2mModalBody');
  const modalClose = document.getElementById('y2mModalClose');

  // Resolve API base URL for both local server (HOST/PORT) and live domain hosting
  function resolveApiBase() {
    const cfg = window.U2GO_CONFIG || {};
    const metaTag = document.querySelector('meta[name="u2go-api-base"]');
    const metaBase = metaTag ? (metaTag.getAttribute('content') || '').trim() : '';
    const configured = (cfg.apiBase || metaBase || '').trim().replace(/\/+$/, '');
    if (configured) return configured;

    // When opened directly via file://, point at the local Python server
    if (window.location.protocol === 'file:') {
      return (cfg.localFallbackApiBase || 'http://127.0.0.1:8765').replace(/\/+$/, '');
    }

    // Same-origin by default (works on http://127.0.0.1:8765, custom HOST/PORT, and live domain)
    return '';
  }

  const API_BASE = resolveApiBase();

  function apiUrl(path) {
    return API_BASE + path;
  }

  // Always check HTTP status and response text before calling JSON.parse so a
  // 404 plain-text "Not Found" response never throws an unguarded JSON error.
  async function fetchJsonSafely(url) {
    const resp = await fetch(url, {
      headers: { Accept: 'application/json' }
    });
    const rawText = await resp.text();
    let data = null;

    if (rawText) {
      try {
        data = JSON.parse(rawText);
      } catch (_) {
        data = null;
      }
    }

    if (!resp.ok) {
      const serverMsg =
        (data && typeof data.error === 'string' && data.error) ||
        (rawText && rawText.trim().slice(0, 180)) ||
        resp.statusText ||
        'Request failed';
      throw new Error('HTTP ' + resp.status + ': ' + serverMsg);
    }

    if (!data || typeof data !== 'object') {
      throw new Error('Server returned an unexpected non-JSON response (HTTP ' + resp.status + ').');
    }

    return data;
  }

  // Mode configs matching the header navigation and supported service pills
  const MODES = {
    youtube: {
      title: 'U2GO - Youtube Downloader',
      placeholder: 'Search or paste link here...'
    },
    mp4: {
      title: 'YouTube to MP4 Converter',
      placeholder: 'Search or paste YouTube link here...'
    },
    facebook: {
      title: 'Facebook Video Downloader',
      placeholder: 'Paste Facebook video link here...'
    },
    shorts: {
      title: 'YouTube Shorts Downloader',
      placeholder: 'Paste YouTube Shorts link here...'
    }
  };

  // Sample autocomplete suggestions for keyword queries
  const SAMPLE_SUGGESTIONS = [
    'lofi hip hop radio beats to relax/study to',
    '4K HDR nature documentary wildlife',
    'chill synthwave music mix',
    'acoustic guitar instrumental playlist',
    'javascript crash course full tutorial',
    'official music video 4K'
  ];

  // Mobile Menu Toggle
  if (mobileMenuToggle && headerMenu) {
    mobileMenuToggle.addEventListener('click', function () {
      const isOpen = headerMenu.classList.toggle('collapse');
      mobileMenuToggle.setAttribute('aria-expanded', String(isOpen));
    });
  }

  // Language Selector Dropdown
  if (langToggle && langDropdown) {
    langToggle.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      const isOpen = langDropdown.classList.toggle('open');
      langSwitcher.classList.toggle('open-trigger', isOpen);
      langToggle.setAttribute('aria-expanded', String(isOpen));
    });

    langDropdown.querySelectorAll('a[data-lang]').forEach(function (item) {
      item.addEventListener('click', function (e) {
        e.preventDefault();
        currentLangLabel.textContent = item.textContent.trim();
        langDropdown.classList.remove('open');
        langSwitcher.classList.remove('open-trigger');
        langToggle.setAttribute('aria-expanded', 'false');
        headerMenu.classList.remove('collapse');
      });
    });

    document.addEventListener('click', function (e) {
      if (!langSwitcher.contains(e.target)) {
        langDropdown.classList.remove('open');
        langSwitcher.classList.remove('open-trigger');
        langToggle.setAttribute('aria-expanded', 'false');
      }
      if (suggestionBox && !converterForm.contains(e.target)) {
        suggestionBox.innerHTML = '';
      }
    });
  }

  // Mode Switchers (Navbar links & Supported Service cards)
  document.querySelectorAll('[data-mode]').forEach(function (link) {
    link.addEventListener('click', function (e) {
      e.preventDefault();
      const modeKey = link.getAttribute('data-mode');
      const cfg = MODES[modeKey] || MODES.youtube;
      heroTitle.textContent = cfg.title;
      queryInput.placeholder = cfg.placeholder;
      headerMenu.classList.remove('collapse');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      queryInput.focus();
    });
  });

  // Autocomplete Suggestions
  let activeSuggestionIdx = -1;

  function renderSuggestions(val) {
    const trimmed = val.trim().toLowerCase();
    if (!trimmed || /^https?:\/\//i.test(trimmed)) {
      suggestionBox.innerHTML = '';
      activeSuggestionIdx = -1;
      return;
    }

    const matches = SAMPLE_SUGGESTIONS.filter(function (s) {
      return s.toLowerCase().includes(trimmed);
    });

    const list = matches.length > 0
      ? matches.slice(0, 5)
      : [
          val.trim(),
          val.trim() + ' full HD 1080p',
          val.trim() + ' mp3 audio',
          val.trim() + ' official video'
        ];

    activeSuggestionIdx = -1;
    const ul = document.createElement('ul');
    ul.className = 'result_box';
    list.forEach(function (text) {
      const li = document.createElement('li');
      li.className = 'search_result';
      li.textContent = text;
      li.addEventListener('mousedown', function (e) {
        e.preventDefault();
        queryInput.value = text;
        suggestionBox.innerHTML = '';
        handleSearchOrConvert(text);
      });
      ul.appendChild(li);
    });
    suggestionBox.innerHTML = '';
    suggestionBox.appendChild(ul);
  }

  queryInput.addEventListener('input', function () {
    renderSuggestions(queryInput.value);
  });

  queryInput.addEventListener('keydown', function (e) {
    const items = suggestionBox.querySelectorAll('li.search_result');
    if (!items.length) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      activeSuggestionIdx = (activeSuggestionIdx + 1) % items.length;
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      activeSuggestionIdx = (activeSuggestionIdx - 1 + items.length) % items.length;
    } else if (e.key === 'Escape') {
      suggestionBox.innerHTML = '';
      return;
    } else if (e.key === 'Enter' && activeSuggestionIdx >= 0) {
      e.preventDefault();
      queryInput.value = items[activeSuggestionIdx].textContent;
      suggestionBox.innerHTML = '';
      handleSearchOrConvert(queryInput.value);
      return;
    } else {
      return;
    }

    items.forEach(function (el, idx) {
      el.classList.toggle('selected', idx === activeSuggestionIdx);
    });
  });

  function isLikelyUrl(input) {
    return /^https?:\/\//i.test(input) || /^(www\.)?(youtube\.com|youtu\.be|facebook\.com|fb\.watch|instagram\.com|tiktok\.com|vimeo\.com)/i.test(input);
  }

  function normalizeUrl(input) {
    return /^https?:\/\//i.test(input) ? input : 'https://' + input;
  }

  // Fallback SVG thumbnail if a video has no thumbnail URL
  function createThumbDataUri(label, accent) {
    const safeLabel = (label || 'U2GO').replace(/[<>&"]/g, '').slice(0, 34);
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180">' +
      '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
      '<stop offset="0%" stop-color="#1e293b"/>' +
      '<stop offset="100%" stop-color="' + accent + '"/>' +
      '</linearGradient></defs>' +
      '<rect width="320" height="180" fill="url(#g)"/>' +
      '<circle cx="160" cy="82" r="24" fill="rgba(255,255,255,0.2)"/>' +
      '<polygon points="153,70 175,82 153,94" fill="#ffffff"/>' +
      '<rect x="14" y="138" width="292" height="28" rx="4" fill="rgba(0,0,0,0.45)"/>' +
      '<text x="160" y="157" text-anchor="middle" fill="#ffffff" font-family="sans-serif" font-size="13" font-weight="600">' +
      safeLabel +
      '</text></svg>';
    return 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(svg);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function showError(message) {
    converterOutput.classList.remove('d-none');
    converterOutput.innerHTML =
      '<div class="block_error"><p>' + escapeHtml(message) + '</p></div>';
  }

  function showSpinner(text) {
    converterOutput.classList.remove('d-none');
    converterOutput.innerHTML =
      '<div class="spinner"><div class="spinner-ring"></div><span>' + escapeHtml(text) + '</span></div>';
  }

  function buildFormatRow(item, mediaType, video) {
    const badgeHtml = item.badge ? '<span class="quality-badge">' + escapeHtml(item.badge) + '</span>' : '';
    const disabledAttr = item.available === false ? ' disabled style="opacity:0.55;cursor:not-allowed;"' : '';
    const qualityVal = mediaType === 'video' ? String(item.height || '') : String(item.quality || '');
    const formatIdVal = String(item.format_id || '');

    return (
      '<tr>' +
        '<td>' + escapeHtml(item.label) + badgeHtml + '</td>' +
        '<td>' + escapeHtml(item.size || 'Auto') + '</td>' +
        '<td>' +
          '<button type="button" class="inn-button"' + disabledAttr +
            ' data-url="' + escapeHtml(video.url) + '"' +
            ' data-title="' + escapeHtml(video.title) + '"' +
            ' data-type="' + escapeHtml(mediaType) + '"' +
            ' data-quality="' + escapeHtml(qualityVal) + '"' +
            ' data-format-id="' + escapeHtml(formatIdVal) + '"' +
            ' data-format-label="' + escapeHtml(item.label) + '">' +
            '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true">' +
              '<path d="M.5 9.9a.5.5 0 0 1 .5.5v2.5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-2.5a.5.5 0 0 1 1 0v2.5a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2v-2.5a.5.5 0 0 1 .5-.5"/>' +
              '<path d="M7.646 11.854a.5.5 0 0 0 .708 0l3-3a.5.5 0 0 0-.708-.708L8.5 10.293V1.5a.5.5 0 0 0-1 0v8.793L5.354 8.146a.5.5 0 1 0-.708.708z"/>' +
            '</svg>' +
            '<span>Download</span>' +
          '</button>' +
        '</td>' +
      '</tr>'
    );
  }

  // Render the U2GO single-video conversion panel (Video / mp3 / Audio tabs)
  function renderConvertResult(video) {
    const thumbSrc = video.thumbnail || createThumbDataUri(video.title, '#c10841');
    const videoRows = (video.formats && video.formats.video || [])
      .map(function (item) { return buildFormatRow(item, 'video', video); })
      .join('');
    const mp3Rows = (video.formats && video.formats.mp3 || [])
      .map(function (item) { return buildFormatRow(item, 'mp3', video); })
      .join('');
    const audioRows = (video.formats && video.formats.audio || [])
      .map(function (item) { return buildFormatRow(item, 'audio', video); })
      .join('');

    const metaParts = ['Duration: ' + (video.duration || '00:00')];
    if (video.channel) metaParts.push(video.channel);
    else if (video.source) metaParts.push('Source: ' + video.source);

    converterOutput.classList.remove('d-none');
    converterOutput.innerHTML =
      '<div id="search_result">' +
        '<div class="convert-result">' +
          '<div class="col-md-5 video_data">' +
            '<div class="thumb_img">' +
              '<img src="' + escapeHtml(thumbSrc) + '" alt="' + escapeHtml(video.title) + '">' +
            '</div>' +
            '<div class="img-title">' +
              '<h3>' + escapeHtml(video.title) + '</h3>' +
              '<div class="video-meta">' + escapeHtml(metaParts.join(' • ')) + '</div>' +
            '</div>' +
          '</div>' +
          '<div class="col-md-7 nav-tabsection">' +
            '<ul class="nav-tab" role="tablist">' +
              '<li class="active"><button type="button" data-tab="tab-video">Video</button></li>' +
              '<li><button type="button" data-tab="tab-mp3">mp3</button></li>' +
              '<li><button type="button" data-tab="tab-audio">Audio</button></li>' +
            '</ul>' +
            '<div class="tab-content">' +
              '<div class="tab-panel active" id="tab-video">' +
                '<table class="table-detail">' +
                  '<thead><tr><th>Resolution</th><th>FileSize</th><th>Download</th></tr></thead>' +
                  '<tbody>' + videoRows + '</tbody>' +
                '</table>' +
              '</div>' +
              '<div class="tab-panel" id="tab-mp3">' +
                '<table class="table-detail">' +
                  '<thead><tr><th>File type</th><th>FileSize</th><th>Action</th></tr></thead>' +
                  '<tbody>' + mp3Rows + '</tbody>' +
                '</table>' +
              '</div>' +
              '<div class="tab-panel" id="tab-audio">' +
                '<table class="table-detail">' +
                  '<thead><tr><th>File type</th><th>FileSize</th><th>Action</th></tr></thead>' +
                  '<tbody>' + audioRows + '</tbody>' +
                '</table>' +
              '</div>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>';

    // Bind tabs
    const tabs = converterOutput.querySelectorAll('.nav-tab > li');
    const panels = converterOutput.querySelectorAll('.tab-panel');
    tabs.forEach(function (li) {
      li.querySelector('button').addEventListener('click', function () {
        const targetId = this.getAttribute('data-tab');
        tabs.forEach(function (t) { t.classList.remove('active'); });
        panels.forEach(function (p) { p.classList.remove('active'); });
        li.classList.add('active');
        const panel = converterOutput.querySelector('#' + targetId);
        if (panel) panel.classList.add('active');
      });
    });

    // Bind real download buttons
    converterOutput.querySelectorAll('.inn-button:not([disabled])').forEach(function (btn) {
      btn.addEventListener('click', function () {
        startRealDownload({
          url: btn.getAttribute('data-url'),
          title: btn.getAttribute('data-title'),
          type: btn.getAttribute('data-type'),
          quality: btn.getAttribute('data-quality'),
          formatId: btn.getAttribute('data-format-id'),
          label: btn.getAttribute('data-format-label')
        });
      });
    });
  }

  // Render 4-column search results grid for keyword queries
  function renderSearchGrid(results) {
    if (!results || !results.length) {
      showError('No videos found for that search query. Try another keyword or paste a direct video link.');
      return;
    }

    converterOutput.classList.remove('d-none');
    converterOutput.innerHTML =
      '<div id="SearchResultsDiv">' +
        results
          .map(function (item, idx) {
            const thumb = item.thumbnail || createThumbDataUri(item.title, '#c10841');
            return (
              '<div class="col-md-3">' +
                '<div class="yt-mate-thumb" data-idx="' + idx + '">' +
                  '<img class="vi_thumimage" src="' + escapeHtml(thumb) + '" alt="' + escapeHtml(item.title) + '">' +
                  '<div class="search-info"><h3>' + escapeHtml(item.title) + '</h3></div>' +
                  '<button type="button" class="downloaded-convert">Download</button>' +
                '</div>' +
              '</div>'
            );
          })
          .join('') +
      '</div>';

    converterOutput.querySelectorAll('.yt-mate-thumb').forEach(function (card) {
      card.addEventListener('click', function () {
        const idx = Number(card.getAttribute('data-idx'));
        const selected = results[idx];
        if (selected && selected.url) {
          queryInput.value = selected.url;
          fetchVideoInfo(selected.url);
        }
      });
    });
  }

  async function fetchVideoInfo(url) {
    showSpinner('Fetching available video & audio formats...');
    try {
      const data = await fetchJsonSafely(apiUrl('/api/info?url=' + encodeURIComponent(url)));
      if (data.error) {
        throw new Error(data.error);
      }
      renderConvertResult(data);
    } catch (err) {
      showError(err.message || 'Failed to connect to the U2GO backend server.');
    }
  }

  async function fetchSearchResults(keyword) {
    showSpinner('Searching videos for "' + keyword + '"...');
    try {
      const data = await fetchJsonSafely(apiUrl('/api/search?q=' + encodeURIComponent(keyword)));
      if (data.error) {
        throw new Error(data.error);
      }
      renderSearchGrid(data.results || []);
    } catch (err) {
      showError(err.message || 'Failed to connect to the U2GO backend server.');
    }
  }

  function handleSearchOrConvert(rawQuery) {
    const q = (rawQuery || '').trim();
    suggestionBox.innerHTML = '';

    if (!q) {
      showError('Please enter a YouTube video URL or search keyword to start.');
      return;
    }

    if (isLikelyUrl(q)) {
      fetchVideoInfo(normalizeUrl(q));
    } else {
      fetchSearchResults(q);
    }
  }

  converterForm.addEventListener('submit', function (e) {
    e.preventDefault();
    handleSearchOrConvert(queryInput.value);
  });

  // Modal helpers
  const MODAL_CONTENT = {
    about: {
      title: 'About U2GO',
      html: '<p>U2GO is a fast, free, browser-based video and audio converter supporting MP4, MP3, WEBM, and M4A formats across desktop, mobile, and tablet devices.</p>'
    },
    contact: {
      title: 'Contact Us',
      html: '<p>Have feedback or need help using U2GO? Reach out to the <strong>U2GO</strong> support team and we will respond as soon as possible.</p>'
    },
    terms: {
      title: 'Terms of Use',
      html: '<p>By using U2GO, you agree to use this tool strictly for personal, non-commercial purposes and to respect all applicable copyright laws and content creator rights.</p>'
    },
    privacy: {
      title: 'Privacy Policy',
      html: '<p>U2GO requires no account registration or login. We do not collect personal information or store your converted media files on our servers.</p>'
    },
    extension: {
      title: 'U2GO Chrome Extension',
      html: '<p>Install the U2GO browser extension to add a quick one-click Download button directly beneath videos while browsing in Chrome.</p>'
    }
  };

  function openModal(title, html) {
    modalTitle.textContent = title;
    modalBody.innerHTML = html;
    modal.classList.remove('d-none');
  }

  function closeModal() {
    modal.classList.add('d-none');
  }

  function parseFilenameFromHeader(disposition, fallbackName) {
    if (!disposition) return fallbackName;
    const utf8Match = disposition.match(/filename\*=UTF-8''([^;]+)/i);
    if (utf8Match && utf8Match[1]) {
      try {
        return decodeURIComponent(utf8Match[1]);
      } catch (_) {}
    }
    const asciiMatch = disposition.match(/filename="([^"]+)"/i);
    return (asciiMatch && asciiMatch[1]) || fallbackName;
  }

  async function startRealDownload(opts) {
    openModal(
      'Converting ' + opts.label,
      '<p><strong>' + escapeHtml(opts.title) + '</strong></p>' +
      '<div class="y2m-progress-wrap"><div class="y2m-progress-bar" id="y2mProgressBar"></div></div>' +
      '<p id="y2mProgressText">Downloading and converting <strong>' + escapeHtml(opts.label) + '</strong> on the U2GO server... Please wait.</p>'
    );

    const bar = document.getElementById('y2mProgressBar');
    const txt = document.getElementById('y2mProgressText');
    let pct = 12;
    bar.style.width = pct + '%';

    const ticker = window.setInterval(function () {
      pct = Math.min(88, pct + 6);
      if (bar) bar.style.width = pct + '%';
    }, 500);

    try {
      const qs = new URLSearchParams({
        url: opts.url,
        type: opts.type || 'video',
        quality: opts.quality || '',
        format_id: opts.formatId || ''
      });

      const resp = await fetch(apiUrl('/api/download?' + qs.toString()));
      window.clearInterval(ticker);

      if (!resp.ok) {
        const errText = await resp.text();
        let errMsg = '';
        if (errText) {
          try {
            const errJson = JSON.parse(errText);
            if (errJson && errJson.error) errMsg = errJson.error;
          } catch (_) {
            errMsg = errText.trim().slice(0, 180);
          }
        }
        throw new Error('HTTP ' + resp.status + ': ' + (errMsg || resp.statusText || 'Download failed on the server.'));
      }

      const blob = await resp.blob();
      const ext = opts.type === 'mp3' ? '.mp3' : (opts.type === 'audio' ? '.m4a' : '.mp4');
      const filename = parseFilenameFromHeader(
        resp.headers.get('Content-Disposition'),
        (opts.title || 'u2go_download') + ext
      );

      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(function () { URL.revokeObjectURL(blobUrl); }, 10000);

      if (bar) bar.style.width = '100%';
      if (txt) {
        txt.innerHTML =
          'Download ready! Saved <strong>' + escapeHtml(filename) + '</strong>.<br>' +
          '<button type="button" class="y2m-modal-btn" id="y2mModalDoneBtn">Done</button>';
        const doneBtn = document.getElementById('y2mModalDoneBtn');
        if (doneBtn) doneBtn.addEventListener('click', closeModal);
      }
    } catch (err) {
      window.clearInterval(ticker);
      if (bar) {
        bar.style.width = '100%';
        bar.style.background = '#c10841';
      }
      if (txt) {
        txt.innerHTML =
          '<span style="color:#a94442;">' + escapeHtml(err.message || 'Conversion failed.') + '</span>';
      }
    }
  }

  document.querySelectorAll('[data-modal]').forEach(function (trigger) {
    trigger.addEventListener('click', function (e) {
      e.preventDefault();
      const key = trigger.getAttribute('data-modal');
      const info = MODAL_CONTENT[key];
      if (info) openModal(info.title, info.html);
    });
  });

  if (modalClose) {
    modalClose.addEventListener('click', closeModal);
  }

  if (modal) {
    modal.addEventListener('click', function (e) {
      if (e.target === modal) closeModal();
    });
  }

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !modal.classList.contains('d-none')) {
      closeModal();
    }
  });
})();
