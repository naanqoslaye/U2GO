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

  // Extract YouTube video ID if a URL was pasted
  function extractYouTubeId(input) {
    const patterns = [
      /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/shorts\/|youtube\.com\/embed\/)([A-Za-z0-9_-]{8,15})/,
      /^[A-Za-z0-9_-]{11}$/
    ];
    for (let i = 0; i < patterns.length; i++) {
      const match = input.match(patterns[i]);
      if (match) return match[1] || match[0];
    }
    return null;
  }

  // Generate crisp SVG thumbnail data URI so offline demo thumbnails always render cleanly
  function createThumbDataUri(label, accent) {
    const safeLabel = label.replace(/[<>&"]/g, '').slice(0, 34);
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
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // Render the U2GO single-video conversion panel (Video / mp3 / Audio tabs)
  function renderConvertResult(video) {
    const thumbSrc = video.thumb || createThumbDataUri(video.title, '#c10841');
    converterOutput.classList.remove('d-none');
    converterOutput.innerHTML =
      '<div id="search_result">' +
        '<div class="convert-result">' +
          '<div class="col-md-5 video_data">' +
            '<div class="thumb_img">' +
              '<img src="' + thumbSrc + '" alt="' + escapeHtml(video.title) + '">' +
            '</div>' +
            '<div class="img-title">' +
              '<h3>' + escapeHtml(video.title) + '</h3>' +
              '<div class="video-meta">Duration: ' + escapeHtml(video.duration) + ' &bull; Source: ' + escapeHtml(video.source) + '</div>' +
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
                  '<tbody>' +
                    buildFormatRow('1080p (.mp4)', 'Full HD', '48.2 MB', video.title, 'MP4 1080p') +
                    buildFormatRow('720p (.mp4)', 'HD', '26.7 MB', video.title, 'MP4 720p') +
                    buildFormatRow('480p (.mp4)', '', '15.4 MB', video.title, 'MP4 480p') +
                    buildFormatRow('360p (.mp4)', '', '8.9 MB', video.title, 'MP4 360p') +
                  '</tbody>' +
                '</table>' +
              '</div>' +
              '<div class="tab-panel" id="tab-mp3">' +
                '<table class="table-detail">' +
                  '<thead><tr><th>File type</th><th>FileSize</th><th>Action</th></tr></thead>' +
                  '<tbody>' +
                    buildFormatRow('MP3 - 320kbps', 'HQ', '7.8 MB', video.title, 'MP3 320kbps') +
                    buildFormatRow('MP3 - 256kbps', '', '6.1 MB', video.title, 'MP3 256kbps') +
                    buildFormatRow('MP3 - 192kbps', '', '4.6 MB', video.title, 'MP3 192kbps') +
                    buildFormatRow('MP3 - 128kbps', '', '3.2 MB', video.title, 'MP3 128kbps') +
                  '</tbody>' +
                '</table>' +
              '</div>' +
              '<div class="tab-panel" id="tab-audio">' +
                '<table class="table-detail">' +
                  '<thead><tr><th>File type</th><th>FileSize</th><th>Action</th></tr></thead>' +
                  '<tbody>' +
                    buildFormatRow('M4A - 128kbps', '', '3.4 MB', video.title, 'M4A 128kbps') +
                    buildFormatRow('WEBM - 160kbps', '', '3.9 MB', video.title, 'WEBM 160kbps') +
                    buildFormatRow('MP3 - 64kbps', '', '1.7 MB', video.title, 'MP3 64kbps') +
                  '</tbody>' +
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

    // Bind download buttons
    converterOutput.querySelectorAll('.inn-button').forEach(function (btn) {
      btn.addEventListener('click', function () {
        openConversionModal(btn.getAttribute('data-title'), btn.getAttribute('data-format'));
      });
    });
  }

  function buildFormatRow(label, badge, size, title, format) {
    const badgeHtml = badge ? '<span class="quality-badge">' + escapeHtml(badge) + '</span>' : '';
    return (
      '<tr>' +
        '<td>' + escapeHtml(label) + badgeHtml + '</td>' +
        '<td>' + escapeHtml(size) + '</td>' +
        '<td>' +
          '<button type="button" class="inn-button" data-title="' + escapeHtml(title) + '" data-format="' + escapeHtml(format) + '">' +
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

  // Render 4-column search results grid for keyword queries
  function renderSearchGrid(keyword) {
    const items = [
      { title: keyword + ' - Official HD Video', duration: '03:45', source: 'YouTube', accent: '#c10841' },
      { title: keyword + ' (Full 4K 60fps Version)', duration: '05:12', source: 'YouTube', accent: '#ff0068' },
      { title: keyword + ' - High Quality Audio Mix', duration: '04:08', source: 'YouTube', accent: '#4267b2' },
      { title: keyword + ' - Live Acoustic Session', duration: '06:24', source: 'YouTube', accent: '#293a46' }
    ];

    converterOutput.classList.remove('d-none');
    converterOutput.innerHTML =
      '<div id="SearchResultsDiv">' +
        items
          .map(function (item, idx) {
            const thumb = createThumbDataUri(item.title, item.accent);
            return (
              '<div class="col-md-3">' +
                '<div class="yt-mate-thumb" data-idx="' + idx + '">' +
                  '<img class="vi_thumimage" src="' + thumb + '" alt="' + escapeHtml(item.title) + '">' +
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
        const selected = items[idx];
        renderConvertResult({
          title: selected.title,
          duration: selected.duration,
          source: selected.source,
          thumb: createThumbDataUri(selected.title, selected.accent)
        });
      });
    });
  }

  function handleSearchOrConvert(rawQuery) {
    const q = (rawQuery || '').trim();
    suggestionBox.innerHTML = '';

    if (!q) {
      converterOutput.classList.remove('d-none');
      converterOutput.innerHTML =
        '<div class="block_error"><p>Please enter a YouTube video URL or search keyword to start.</p></div>';
      return;
    }

    converterOutput.classList.remove('d-none');
    converterOutput.innerHTML =
      '<div class="spinner"><div class="spinner-ring"></div><span>Searching &amp; preparing formats...</span></div>';

    window.setTimeout(function () {
      const ytId = extractYouTubeId(q);
      const isUrl = /^https?:\/\//i.test(q);
      if (ytId) {
        renderConvertResult({
          title: 'YouTube Video (' + ytId + ')',
          duration: '04:18',
          source: 'youtube.com',
          thumb: createThumbDataUri('youtube.com/watch?v=' + ytId, '#c10841')
        });
      } else if (isUrl) {
        renderConvertResult({
          title: 'Video from ' + q.replace(/^https?:\/\//i, '').slice(0, 42),
          duration: '02:54',
          source: 'Direct Link',
          thumb: createThumbDataUri('Media Ready to Convert', '#4267b2')
        });
      } else {
        renderSearchGrid(q);
      }
    }, 350);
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
      html: '<p>Install the U2GO browser extension to add a quick one-click Download button directly beneath videos while browsing in Chrome.</p><p style="color:#666;font-size:13px;">Frontend UI preview — connect your Chrome Web Store listing URL here when publishing.</p>'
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

  function openConversionModal(title, format) {
    openModal(
      'Converting ' + format,
      '<p><strong>' + escapeHtml(title) + '</strong></p>' +
      '<div class="y2m-progress-wrap"><div class="y2m-progress-bar" id="y2mProgressBar"></div></div>' +
      '<p id="y2mProgressText">Preparing ' + escapeHtml(format) + ' file...</p>'
    );

    const bar = document.getElementById('y2mProgressBar');
    const txt = document.getElementById('y2mProgressText');
    let pct = 15;
    bar.style.width = pct + '%';

    const timer = window.setInterval(function () {
      pct = Math.min(100, pct + 28);
      bar.style.width = pct + '%';
      if (pct >= 100) {
        window.clearInterval(timer);
        txt.innerHTML =
          'Conversion complete! <strong>' + escapeHtml(format) + '</strong> is ready.<br>' +
          '<span style="color:#666;font-size:12px;">(Frontend UI demo — connect a backend media API to serve live file streams.)</span>';
      }
    }, 220);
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
