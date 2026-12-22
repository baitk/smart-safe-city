// Smart Safe City — Core Application Architecture & Controller
// File: src/app.js

(function () {
  'use strict';

  // Global State
  const state = {
    db: null,
    currentTab: 'dashboard',
    currentRole: 'dispatcher', // admin, dispatcher, operator, analyst, citizen
    currentUser: null,
    currentLang: 'ru',
    theme: 'dark',
    searchQuery: '',
    selectedIncidentId: null,
    selectedCameraId: null,
    selectedSensorId: null,
    activeMapCategory: 'all',
    activeMapDistrict: 'all',
    mapLayers: {
      incidents: true,
      cameras: true,
      sensors: true,
      emergency: true,
      traffic: true,
      lighting: false,
      heatmap: false
    },
    notificationsDropdownOpen: false,
    aiChatHistory: [
      {
        id: 'msg-init-1',
        role: 'assistant',
        text: 'Здравствуйте! Я интеллектуальный помощник Ситуационного центра «Умный город». Могу предоставить аналитическую справку по текущей обстановке, критическим событиям, статусу камер, датчиков и распределению оперативных служб. Задайте мне вопрос.',
        citations: ['База данных г. Бишкек'],
        timestamp: new Date().toISOString()
      }
    ],
    videoMaskEnabled: false,
    map: null,
    mapMarkers: []
  };

  // Sound effects generator via Web Audio API (zero external files required)
  function playAlertSound(type = 'critical') {
    try {
      const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.connect(gain);
      gain.connect(audioCtx.destination);

      if (type === 'critical') {
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(880, audioCtx.currentTime); // A5
        osc.frequency.setValueAtTime(440, audioCtx.currentTime + 0.15); // A4
        gain.gain.setValueAtTime(0.3, audioCtx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.4);
        osc.start();
        osc.stop(audioCtx.currentTime + 0.4);
      } else {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(587.33, audioCtx.currentTime); // D5
        gain.gain.setValueAtTime(0.2, audioCtx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.25);
        osc.start();
        osc.stop(audioCtx.currentTime + 0.25);
      }
    } catch (e) {
      console.warn('AudioContext not available or blocked by user gesture:', e);
    }
  }

  // Toast Notification System
  function showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const toast = document.createElement('div');
    const colors = {
      critical: 'bg-red-600 border-red-500 text-white',
      warning: 'bg-yellow-600 border-yellow-500 text-white',
      success: 'bg-emerald-600 border-emerald-500 text-white',
      info: 'bg-blue-600 border-blue-500 text-white'
    };
    toast.className = `flex items-center gap-3 px-4 py-3 rounded-lg shadow-xl border text-sm font-medium transition-all transform duration-300 opacity-0 translate-y-2 ${colors[type] || colors.info}`;
    toast.innerHTML = `
      <span class="text-base">${type === 'critical' ? '🚨' : type === 'warning' ? '⚠️' : type === 'success' ? '✅' : 'ℹ️'}</span>
      <div class="flex-1">${message}</div>
      <button class="text-white/80 hover:text-white font-bold ml-2" onclick="this.parentElement.remove()">✕</button>
    `;
    container.appendChild(toast);
    setTimeout(() => {
      toast.classList.remove('opacity-0', 'translate-y-2');
    }, 10);
    setTimeout(() => {
      toast.classList.add('opacity-0', 'translate-y-2');
      setTimeout(() => toast.remove(), 300);
    }, 4500);
  }

  // =========================================================================
  // LIVE CAMERAS (Кыргызтелеком, HLS). 
  // =========================================================================
  function makeLiveCamera(num, name) {
    return {
      id: 'KT-CAM-' + num,
      name: name || ('Кыргызтелеком — онлайн-камера ' + num),
      district: 'Кыргызтелеком (прямой эфир)',
      status: 'online',
      statusLabel: 'Онлайн',
      resolution: 'HLS • прямой эфир',
      fps: '—',
      bitrate: 'HLS',
      streamType: 'HLS / Кыргызтелеком',
      ptz: false,
      fov: 90,
      angle: 0,
      privacyMaskEnabled: false,
      firmware: '—',
      uptime: '—',
      liveUrl: 'https://stream.kt.kg:5443/live/camera' + num + '.m3u8',
      liveSource: 'Кыргызтелеком',
      sourcePage: 'https://online.kt.kg'
    };
  }

  // Название можно заменить вторым аргументом, например makeLiveCamera(24, 'Название камеры')
  const LIVE_CAMERAS = [
    makeLiveCamera(24),
    makeLiveCamera(25),
    makeLiveCamera(27),
    makeLiveCamera(35)
  ];

  function ensureLiveCameras() {
    if (!state.db) return;
    if (!Array.isArray(state.db.cameras)) state.db.cameras = [];
    const ids = new Set(LIVE_CAMERAS.map(c => c.id));
    const fresh = LIVE_CAMERAS.map(c => ({ ...c, lastPing: new Date().toISOString() }));
    state.db.cameras = fresh.concat(state.db.cameras.filter(c => !ids.has(c.id)));
  }

  const liveStreams = {};
  let liveWatchdog = null;

  function stopLiveStream(videoId) {
    const e = liveStreams[videoId];
    if (!e) return;
    clearTimeout(e.timer);
    try { e.hls && e.hls.destroy(); } catch (err) {}
    delete liveStreams[videoId];
  }

  function setLiveMsg(videoId, text) {
    const el = document.getElementById('live-msg-' + videoId);
    if (!el) return;
    el.textContent = text || '';
    el.classList.toggle('hidden', !text);
    el.classList.toggle('flex', !!text);
  }

  function startLiveStream(videoId, url) {
    const video = document.getElementById(videoId);
    if (!video) return;
    stopLiveStream(videoId);
    const entry = { hls: null, timer: null };
    liveStreams[videoId] = entry;

    if (!liveWatchdog) {
      // Останавливаем потоки, чьи <video> уже убраны со страницы
      liveWatchdog = setInterval(() => {
        Object.keys(liveStreams).forEach(id => { if (!document.getElementById(id)) stopLiveStream(id); });
      }, 3000);
    }

    const fail = () => {
      if (liveStreams[videoId] !== entry) return;
      clearTimeout(entry.timer);
      if (entry.hls) { try { entry.hls.destroy(); } catch (err) {} entry.hls = null; }
      setLiveMsg(videoId, 'Нет сигнала. Повторное подключение через 10 с…');
      entry.timer = setTimeout(connect, 10000);
    };

    function connect() {
      if (liveStreams[videoId] !== entry) return;
      if (!document.getElementById(videoId)) { stopLiveStream(videoId); return; }
      setLiveMsg(videoId, 'Подключение к камере…');
      if (window.Hls && window.Hls.isSupported()) {
        const hls = new window.Hls({ lowLatencyMode: true, liveSyncDurationCount: 3 });
        entry.hls = hls;
        hls.on(window.Hls.Events.ERROR, (_, data) => { if (data && data.fatal) fail(); });
        hls.loadSource(url);
        hls.attachMedia(video);
      } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = url;
      } else {
        setLiveMsg(videoId, window.Hls ? 'Браузер не поддерживает HLS-видео' : 'Не загрузилась библиотека hls.js (проверьте интернет)');
        return;
      }
      const p = video.play();
      if (p && p.catch) p.catch(() => {});
    }

    video.addEventListener('playing', () => setLiveMsg(videoId, ''));
    video.addEventListener('error', fail);
    connect();
  }


  // =========================================================================
  // GEMINI AI (Google). Ключ вводится в интерфейсе и хранится в localStorage браузера.
  // =========================================================================
  const GEMINI_DEFAULT_MODEL = 'gemini-3.6-flash';

  function getGeminiConfig() {
    let key = '', model = GEMINI_DEFAULT_MODEL;
    try {
      key = localStorage.getItem('smart_city_gemini_key') || '';
      model = localStorage.getItem('smart_city_gemini_model') || GEMINI_DEFAULT_MODEL;
    } catch (e) {}
    return { key, model };
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  // Безопасное форматирование ответа модели: экранируем HTML, затем **жирный**, списки и переносы строк
  function formatAIText(raw) {
    return escapeHtml(raw)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/^[ \t]*[*\-][ \t]+/gm, '• ')
      .replace(/\n/g, '<br>');
  }

  function buildCityContext() {
    const db = state.db || {};
    const inc = (db.incidents || []).filter(i => !['closed', 'cancelled'].includes(i.status));
    const byDistrict = {};
    (db.incidents || []).forEach(i => { byDistrict[i.district] = (byDistrict[i.district] || 0) + 1; });
    const cams = db.cameras || [];
    const unitsByStatus = {};
    (db.emergencyUnits || []).forEach(u => { unitsByStatus[u.status] = (unitsByStatus[u.status] || 0) + 1; });
    const ctx = {
      now: new Date().toISOString(),
      city: 'Бишкек',
      activeIncidents: inc.slice(0, 30).map(i => ({
        id: i.id, title: i.title, severity: i.severity, status: i.statusLabel || i.status,
        category: i.categoryLabel, district: i.district, address: i.address,
        createdAt: i.createdAt, unit: i.assignedUnitName || null
      })),
      totalIncidents: (db.incidents || []).length,
      incidentsByDistrict: byDistrict,
      cameras: {
        total: cams.length,
        online: cams.filter(c => c.status === 'online').length,
        offline: cams.filter(c => c.status !== 'online').map(c => `${c.id} ${c.name}`),
        liveKyrgyztelecom: cams.filter(c => c.liveUrl).map(c => c.id)
      },
      sensorsNeedingAttention: (db.sensors || []).filter(x => x.status !== 'normal').map(x => ({
        id: x.id, name: x.name, type: x.typeLabel, value: x.currentValue, unit: x.unit, status: x.statusLabel || x.status, district: x.district
      })),
      emergencyUnitsByStatus: unitsByStatus,
      heavyTraffic: (db.trafficSegments || []).filter(t => t.congestionScore >= 6).map(t => ({
        name: t.name, congestion: t.congestionScore, speedKmH: t.speedKmH, notes: t.notes
      })),
      streetlightFaults: (db.streetlights || []).filter(l => l.faultLamps > 0 || l.status === 'fault').map(l => ({
        street: l.street, faultLamps: l.faultLamps, totalLamps: l.totalLamps, status: l.statusLabel || l.status
      })),
      citizenReportsPending: (db.citizenReports || []).filter(r => r.status === 'pending_review').length
    };
    return JSON.stringify(ctx);
  }

  async function geminiGenerate({ key, model, system, contents }) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const body = { contents };
    if (system) body.systemInstruction = { parts: [{ text: system }] };
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(body)
    });
    if (!res.ok) {
      let detail = '';
      try { const j = await res.json(); detail = (j.error && j.error.message) || ''; } catch (e) {}
      throw new Error(`HTTP ${res.status}${detail ? ': ' + detail : ''}`);
    }
    const data = await res.json();
    const cand = data.candidates && data.candidates[0];
    const text = ((cand && cand.content && cand.content.parts) || []).map(x => x.text || '').join('').trim();
    if (!text) {
      const reason = (data.promptFeedback && data.promptFeedback.blockReason) || (cand && cand.finishReason) || 'пустой ответ';
      throw new Error(`Gemini не вернул текст (${reason})`);
    }
    return text;
  }

  async function askGemini() {
    const { key, model } = getGeminiConfig();
    const system =
      'Ты — ИИ-помощник диспетчера Ситуационного центра «Умный город» (г. Бишкек). ' +
      'Отвечай на языке вопроса (по умолчанию по-русски), кратко и по делу. ' +
      'Опирайся ТОЛЬКО на данные ниже; если данных для ответа нет — так и скажи, ничего не выдумывай. ' +
      'Называй ID инцидентов и датчиков, когда это уместно. Можно использовать **жирный** текст и списки через «-», без таблиц. ' +
      'Данные демонстрационные. Не давай команд экстренным службам от своего имени — только рекомендации диспетчеру.\n\n' +
      'ТЕКУЩИЕ ДАННЫЕ (JSON):\n' + buildCityContext();

    let msgs = state.aiChatHistory
      .filter(m => !m.pending && !m.isError && (m.raw || m.text))
      .slice(-10);
    while (msgs.length && msgs[0].role !== 'user') msgs.shift();
    const contents = msgs.map(m => ({
      role: m.role === 'user' ? 'user' : 'model',
      parts: [{ text: String(m.raw || m.text) }]
    }));
    const raw = await geminiGenerate({ key, model, system, contents });
    return { raw, model };
  }

  window.openGeminiSettings = function () {
    const { key, model } = getGeminiConfig();
    const modal = document.getElementById('global-modal');
    const content = document.getElementById('modal-content');
    if (!modal || !content) return;
    content.innerHTML = `
      <div class="p-6 space-y-4 text-xs text-gray-200">
        <div class="flex items-center justify-between border-b border-gray-700 pb-3">
          <div class="font-bold text-base text-white">✨ Подключение Gemini</div>
          <button onclick="closeModal()" class="text-gray-400 hover:text-white font-bold text-base">✕</button>
        </div>
        <div>
          <label class="block text-gray-400 mb-1">API-ключ Gemini</label>
          <input id="gemini-key-input" type="password" autocomplete="off" placeholder="${key ? 'Ключ сохранён (оставьте пустым, чтобы не менять)' : 'Вставьте ключ, например AIza…'}"
            class="w-full bg-gray-950 border border-gray-700 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-purple-500">
          <p class="mt-1 text-gray-500">Ключ можно получить бесплатно на aistudio.google.com/apikey</p>
        </div>
        <div>
          <label class="block text-gray-400 mb-1">Модель</label>
          <input id="gemini-model-input" type="text" value="${escapeHtml(model)}"
            class="w-full bg-gray-950 border border-gray-700 rounded-lg px-3 py-2 text-white font-mono focus:outline-none focus:border-purple-500">
          <p class="mt-1 text-gray-500">По умолчанию ${GEMINI_DEFAULT_MODEL}. Можно указать другую, например gemini-3.7-flash.</p>
        </div>
        <div class="p-3 rounded-lg bg-amber-950/30 border border-amber-500/30 text-amber-200 leading-relaxed">
          Ключ хранится только в этом браузере (localStorage). Вопросы и сводка по текущим данным города отправляются в Google.
          Для боевой системы ключ лучше держать на сервере, а не в браузере.
        </div>
        <div class="flex items-center justify-between pt-1">
          <button onclick="clearGeminiKey()" class="px-3 py-2 bg-gray-700 hover:bg-gray-600 text-white rounded-lg font-semibold">Удалить ключ</button>
          <div class="flex gap-2">
            <button onclick="closeModal()" class="px-3 py-2 bg-gray-700 hover:bg-gray-600 text-white rounded-lg font-semibold">Отмена</button>
            <button onclick="saveGeminiSettings()" class="px-4 py-2 bg-purple-600 hover:bg-purple-500 text-white rounded-lg font-bold">Сохранить и проверить</button>
          </div>
        </div>
      </div>
    `;
    modal.classList.remove('hidden');
  };

  window.saveGeminiSettings = async function () {
    const keyEl = document.getElementById('gemini-key-input');
    const modelEl = document.getElementById('gemini-model-input');
    const prev = getGeminiConfig();
    const key = (keyEl && keyEl.value.trim()) || prev.key;
    const model = (modelEl && modelEl.value.trim()) || GEMINI_DEFAULT_MODEL;
    if (!key) { showToast('Введите API-ключ Gemini', 'warning'); return; }
    try {
      localStorage.setItem('smart_city_gemini_key', key);
      localStorage.setItem('smart_city_gemini_model', model);
    } catch (e) {}
    closeModal();
    showToast('Проверяю подключение к Gemini…', 'info');
    try {
      await geminiGenerate({ key, model, contents: [{ role: 'user', parts: [{ text: 'Ответь одним словом: ок' }] }] });
      showToast(`Gemini подключён (${escapeHtml(model)})`, 'success');
    } catch (e) {
      showToast('Gemini не отвечает: ' + escapeHtml(e.message), 'warning');
    }
    if (state.currentTab === 'ai') renderAIView(document.getElementById('main-content'));
  };

  window.clearGeminiKey = function () {
    try { localStorage.removeItem('smart_city_gemini_key'); } catch (e) {}
    closeModal();
    showToast('Ключ Gemini удалён, работает локальный помощник', 'info');
    if (state.currentTab === 'ai') renderAIView(document.getElementById('main-content'));
  };

  // Database Access & Persistence
  async function loadDatabase() {
    window.state = state;

    // 1. First priority: if cached in localStorage, load it
    const cached = localStorage.getItem('smart_city_db_cache');
    if (cached) {
      try {
        state.db = JSON.parse(cached);
        console.log('[Store] Loaded database from localStorage cache');
      } catch (e) {}
    }

    // 2. Second priority: if no state.db yet, load from bundled window.DEFAULT_DATABASE
    if (!state.db && window.DEFAULT_DATABASE) {
      state.db = JSON.parse(JSON.stringify(window.DEFAULT_DATABASE));
      console.log('[Store] Loaded database from bundled window.DEFAULT_DATABASE');
    }

    // Initialize UI immediately so the user never sees a blank screen
    if (state.db) {
      initAfterLoad();
    }

    // 3. Background server sync: if local REST API server is running, fetch updates
    try {
      const res = await fetch('/api/db');
      if (res.ok) {
        state.db = await res.json();
        localStorage.setItem('smart_city_db_cache', JSON.stringify(state.db));
        console.log('[Store] Updated database from local REST API');
        initAfterLoad();
        return;
      }
    } catch (e) {
      console.log('[Store] Running in direct browser mode (standalone)');
    }

    // 4. Fallback if both cached and bundled were somehow missing
    if (!state.db) {
      try {
        const res = await fetch('data/database.json');
        if (res.ok) {
          state.db = await res.json();
          localStorage.setItem('smart_city_db_cache', JSON.stringify(state.db));
          initAfterLoad();
          return;
        }
      } catch (e) {}

      // Minimal safe fallback
      state.db = {
        settings: { cityName: 'Бишкек (Демо-режим)', isDemoMode: true },
        incidents: [],
        cameras: [],
        sensors: [],
        emergencyUnits: [],
        trafficSegments: [],
        trafficEvents: [],
        streetlights: [],
        citizenReports: [],
        notifications: [],
        users: [
          {
            id: 'usr-2',
            name: 'Айгуль Бакирова',
            role: 'dispatcher',
            roleLabel: 'Диспетчер',
            email: 'dispatcher@smartcity.gov.kg',
            department: 'Центр оперативного реагирования (112)',
            avatar: 'АБ'
          }
        ],
        integrations: [],
        auditLogs: []
      };
      initAfterLoad();
    }
  }

  function saveDatabase() {
    if (!state.db) return;
    localStorage.setItem('smart_city_db_cache', JSON.stringify(state.db));

    // Try background sync with server
    fetch('/api/incidents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(state.db.incidents[0] || {})
    }).catch(() => {});
  }

  function initAfterLoad() {
    window.state = state;
    ensureLiveCameras();
    const fallbackUser = {
      id: 'usr-2',
      name: 'Айгуль Бакирова',
      role: 'dispatcher',
      roleLabel: 'Диспетчер',
      email: 'dispatcher@smartcity.gov.kg',
      department: 'Центр оперативного реагирования (112)',
      avatar: 'АБ'
    };

    // Set default user safely
    if (state.db && Array.isArray(state.db.users) && state.db.users.length > 0) {
      state.currentUser = state.db.users.find(u => u.role === state.currentRole) || state.db.users[0];
    } else {
      state.currentUser = fallbackUser;
    }
    
    // Setup Topbar Clocks & Listeners
    initClock();
    initTheme();
    renderTopBar();
    renderNav();
    switchTab(state.currentTab);
    initGlobalEvents();
  }

  // Realtime Clock
  function initClock() {
    const clockEl = document.getElementById('realtime-clock');
    if (!clockEl) return;
    function update() {
      const now = new Date();
      const timeStr = now.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      const dateStr = now.toLocaleDateString('ru-RU', { day: '2-digit', month: 'short', year: 'numeric' });
      clockEl.innerText = `${timeStr} • ${dateStr}`;
    }
    update();
    setInterval(update, 1000);
  }

  // Theme Management
  function initTheme() {
    const savedTheme = localStorage.getItem('smart_city_theme') || 'dark';
    setTheme(savedTheme);
  }

  function setTheme(t) {
    state.theme = t;
    localStorage.setItem('smart_city_theme', t);
    const body = document.body;
    if (t === 'light') {
      body.classList.remove('theme-dark', 'bg-[#0b0f19]', 'text-gray-100');
      body.classList.add('theme-light', 'bg-gray-50', 'text-gray-900');
    } else {
      body.classList.remove('theme-light', 'bg-gray-50', 'text-gray-900');
      body.classList.add('theme-dark', 'bg-[#0b0f19]', 'text-gray-100');
    }
    renderTopBar();
  }

  // Navigation & Tab Switching
  window.switchTab = function (tabName) {
    state.currentTab = tabName;
    renderNav();
    renderActiveView();

    // Scroll to top
    const main = document.getElementById('main-content');
    if (main) main.scrollTop = 0;
  };

  window.switchRole = function (newRole) {
    state.currentRole = newRole;
    state.currentUser = state.db.users.find(u => u.role === newRole) || state.db.users[0];
    renderTopBar();
    renderNav();
    showToast(`Переключена роль: ${state.currentUser.roleLabel} (${state.currentUser.name})`, 'info');
    renderActiveView();
  };

  window.setLanguage = function (lang) {
    state.currentLang = lang;
    renderTopBar();
    renderNav();
    renderActiveView();
    showToast(`Язык изменен: ${lang.toUpperCase()}`, 'info');
  };

  window.toggleTheme = function () {
    const nextTheme = state.theme === 'dark' ? 'light' : 'dark';
    setTheme(nextTheme);
  };

  window.resetDatabaseAction = async function () {
    if (confirm('Сбросить базу данных к начальным демонстрационным данным? Все тестовые изменения будут возвращены к эталону.')) {
      localStorage.removeItem('smart_city_db_cache');
      try {
        await fetch('/api/db/reset', { method: 'POST' });
      } catch (e) {}
      await loadDatabase();
      showToast('База данных успешно сброшена к эталонному демо-состоянию', 'success');
      switchTab('dashboard');
    }
  };

  // Top Bar Rendering
  function renderTopBar() {
    const unreadCount = state.db.notifications.filter(n => !n.read).length;
    const badgeEl = document.getElementById('notif-badge');
    if (badgeEl) {
      badgeEl.innerText = unreadCount > 0 ? unreadCount : '';
      badgeEl.className = unreadCount > 0 ? 'inline-flex items-center justify-center px-1.5 py-0.5 text-xs font-bold leading-none text-white bg-red-600 rounded-full' : 'hidden';
    }

    const roleSelector = document.getElementById('role-selector');
    if (roleSelector) {
      roleSelector.innerHTML = `
        <div class="flex items-center gap-2">
          <div class="w-8 h-8 rounded-full bg-blue-600 flex items-center justify-center font-bold text-xs text-white shadow">
            ${state.currentUser.avatar || 'УП'}
          </div>
          <div class="hidden md:block text-left">
            <div class="text-xs font-semibold leading-tight text-white">${state.currentUser.name}</div>
            <div class="text-[10px] text-blue-400 font-medium">${state.currentUser.roleLabel}</div>
          </div>
          <select onchange="switchRole(this.value)" class="bg-gray-800 border border-gray-700 text-xs rounded px-2 py-1 text-gray-200 outline-none hover:border-blue-500 cursor-pointer">
            <option value="admin" ${state.currentRole === 'admin' ? 'selected' : ''}>Администратор</option>
            <option value="dispatcher" ${state.currentRole === 'dispatcher' ? 'selected' : ''}>Диспетчер (112)</option>
            <option value="operator" ${state.currentRole === 'operator' ? 'selected' : ''}>Оператор видеонаблюдения</option>
            <option value="analyst" ${state.currentRole === 'analyst' ? 'selected' : ''}>Аналитик</option>
            <option value="citizen" ${state.currentRole === 'citizen' ? 'selected' : ''}>Гражданин (Портал)</option>
          </select>
        </div>
      `;
    }
  }

  // Sidebar Navigation Rendering
  function renderNav() {
    const navItems = [
      { id: 'dashboard', label: 'Главная панель', icon: '📊', count: null },
      { id: 'map', label: 'Интерактивная карта', icon: '🗺️', count: null },
      { id: 'incidents', label: 'Инциденты и ЧС', icon: '🚨', count: state.db.incidents.filter(i => i.status !== 'closed' && i.status !== 'resolved').length },
      { id: 'cameras', label: 'Видеонаблюдение', icon: '📹', count: state.db.cameras.length },
      { id: 'sensors', label: 'IoT Датчики', icon: '📡', count: state.db.sensors.filter(s => s.status !== 'normal').length },
      { id: 'traffic', label: 'Дорожная обстановка', icon: '🚦', count: state.db.trafficEvents.length },
      { id: 'lighting', label: 'Умное освещение', icon: '💡', count: state.db.streetlights.filter(l => l.status === 'fault').length },
      { id: 'ai', label: 'ИИ Аналитика', icon: '🤖', count: 'ИИ' },
      { id: 'emergency', label: 'Службы реагирования', icon: '🚑', count: state.db.emergencyUnits.length },
      { id: 'citizens', label: 'Портал граждан', icon: '👥', count: state.db.citizenReports.filter(r => r.status === 'pending_review').length },
      { id: 'notifications', label: 'Уведомления', icon: '🔔', count: state.db.notifications.filter(n => !n.read).length },
      { id: 'reports', label: 'Отчеты и аналитика', icon: '📈', count: null },
      { id: 'users', label: 'Пользователи и роли', icon: '🛡️', count: null },
      { id: 'settings', label: 'Настройки и интеграции', icon: '⚙️', count: null }
    ];

    const navContainer = document.getElementById('nav-menu');
    if (!navContainer) return;

    navContainer.innerHTML = navItems.map(item => {
      const active = state.currentTab === item.id;
      return `
        <button onclick="switchTab('${item.id}')" class="w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-all ${
          active 
            ? 'bg-blue-600/20 text-blue-400 border border-blue-500/30 shadow-inner' 
            : 'text-gray-300 hover:bg-gray-800/60 hover:text-white'
        }">
          <div class="flex items-center gap-3">
            <span class="text-lg">${item.icon}</span>
            <span>${item.label}</span>
          </div>
          ${item.count !== null ? `
            <span class="px-2 py-0.5 text-xs rounded-full ${
              active ? 'bg-blue-600 text-white' : item.count === 'ИИ' ? 'bg-purple-600/30 text-purple-300' : 'bg-gray-800 text-gray-400'
            }">${item.count}</span>
          ` : ''}
        </button>
      `;
    }).join('');
  }

  // Active View Router
  function renderActiveView() {
    const main = document.getElementById('main-content');
    if (!main) return;

    // RBAC check: Citizen can only view citizen portal, public map or limited views
    if (state.currentRole === 'citizen' && !['citizens', 'map', 'dashboard'].includes(state.currentTab)) {
      main.innerHTML = `
        <div class="p-8 text-center max-w-lg mx-auto">
          <div class="text-5xl mb-4">🔒</div>
          <h2 class="text-xl font-bold mb-2">Ограниченный доступ</h2>
          <p class="text-sm text-gray-400 mb-6">Раздел «${state.currentTab}» доступен только сотрудникам Ситуационного центра (Диспетчер, Оператор, Администратор, Аналитик). Граждане могут подать обращение или отследить его статус через «Портал граждан».</p>
          <div class="flex justify-center gap-3">
            <button onclick="switchTab('citizens')" class="px-4 py-2 bg-blue-600 hover:bg-blue-500 rounded text-sm font-medium">Перейти в Портал граждан</button>
            <button onclick="switchRole('dispatcher')" class="px-4 py-2 bg-gray-700 hover:bg-gray-600 rounded text-sm font-medium">Переключить роль на Диспетчера</button>
          </div>
        </div>
      `;
      return;
    }

    switch (state.currentTab) {
      case 'dashboard':
        renderDashboardView(main);
        break;
      case 'map':
        renderMapView(main);
        break;
      case 'incidents':
        renderIncidentsView(main);
        break;
      case 'cameras':
        renderCamerasView(main);
        break;
      case 'sensors':
        renderSensorsView(main);
        break;
      case 'traffic':
        renderTrafficView(main);
        break;
      case 'lighting':
        renderLightingView(main);
        break;
      case 'ai':
        renderAIView(main);
        break;
      case 'emergency':
        renderEmergencyView(main);
        break;
      case 'citizens':
        renderCitizensView(main);
        break;
      case 'notifications':
        renderNotificationsView(main);
        break;
      case 'reports':
        renderReportsView(main);
        break;
      case 'users':
        renderUsersView(main);
        break;
      case 'settings':
        renderSettingsView(main);
        break;
      default:
        renderDashboardView(main);
    }
  }

  // =========================================================================
  // 1. DASHBOARD VIEW
  // =========================================================================
  function renderDashboardView(container) {
    const incidents = state.db.incidents;
    const activeIncidents = incidents.filter(i => i.status !== 'closed' && i.status !== 'resolved');
    const criticalIncidents = incidents.filter(i => i.severity === 'critical' && i.status !== 'closed');
    const onlineCameras = state.db.cameras.filter(c => c.status === 'online');
    const normalSensors = state.db.sensors.filter(s => s.status === 'normal');
    const totalStreetlights = state.db.streetlights.reduce((acc, l) => acc + l.totalLamps, 0);
    const activeStreetlights = state.db.streetlights.reduce((acc, l) => acc + l.activeLamps, 0);
    const lightingRate = Math.round((activeStreetlights / totalStreetlights) * 100);

    container.innerHTML = `
      <div class="space-y-6">
        <!-- Top Banner / Summary -->
        <div class="bg-gradient-to-r from-blue-900/40 via-gray-900 to-indigo-950/40 border border-blue-500/20 rounded-xl p-5 shadow-lg flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div class="flex items-center gap-4">
            <div class="w-12 h-12 rounded-xl bg-blue-600/20 border border-blue-500/30 flex items-center justify-center text-2xl shadow">
              🏙️
            </div>
            <div>
              <div class="flex items-center gap-2">
                <h1 class="text-xl font-bold text-white tracking-wide">Ситуационный Центр «Умный город»</h1>
                <span class="px-2 py-0.5 text-[10px] uppercase font-bold tracking-wider rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">Демо-данные</span>
              </div>
              <p class="text-xs text-gray-400 mt-0.5">Единый мониторинг оперативной обстановки г. Бишкек • Подсистемы активны • Синхронизация 100%</p>
            </div>
          </div>
          <div class="flex items-center gap-2">
            <button onclick="switchTab('map')" class="px-3.5 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-semibold shadow flex items-center gap-2 transition">
              <span>🗺️</span> Открыть карту города
            </button>
            <button onclick="openCreateIncidentModal()" class="px-3.5 py-2 bg-red-600 hover:bg-red-500 text-white rounded-lg text-xs font-semibold shadow flex items-center gap-2 transition">
              <span>🚨</span> Зарегистрировать инцидент
            </button>
          </div>
        </div>

        <!-- KPI Grid -->
        <div class="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div onclick="switchTab('incidents')" class="bg-gray-800/70 hover:bg-gray-800 border border-gray-700/60 rounded-xl p-4 cursor-pointer transition shadow">
            <div class="flex items-center justify-between text-gray-400 mb-2">
              <span class="text-xs font-medium uppercase tracking-wider">Активные инциденты</span>
              <span class="text-red-400 text-sm">🚨</span>
            </div>
            <div class="flex items-baseline gap-2">
              <div class="text-2xl font-bold text-white">${activeIncidents.length}</div>
              <div class="text-xs text-red-400 font-semibold">(${criticalIncidents.length} критич.)</div>
            </div>
            <div class="text-[11px] text-gray-400 mt-1">Всего зарегистрировано: ${incidents.length}</div>
          </div>

          <div onclick="switchTab('cameras')" class="bg-gray-800/70 hover:bg-gray-800 border border-gray-700/60 rounded-xl p-4 cursor-pointer transition shadow">
            <div class="flex items-center justify-between text-gray-400 mb-2">
              <span class="text-xs font-medium uppercase tracking-wider">Камеры видеонаблюдения</span>
              <span class="text-blue-400 text-sm">📹</span>
            </div>
            <div class="flex items-baseline gap-2">
              <div class="text-2xl font-bold text-emerald-400">${onlineCameras.length}</div>
              <div class="text-xs text-gray-400">из ${state.db.cameras.length} онлайн</div>
            </div>
            <div class="text-[11px] text-emerald-400 mt-1">Доступность потоков: 99.4%</div>
          </div>

          <div onclick="switchTab('sensors')" class="bg-gray-800/70 hover:bg-gray-800 border border-gray-700/60 rounded-xl p-4 cursor-pointer transition shadow">
            <div class="flex items-center justify-between text-gray-400 mb-2">
              <span class="text-xs font-medium uppercase tracking-wider">IoT Сенсоры и Экология</span>
              <span class="text-purple-400 text-sm">📡</span>
            </div>
            <div class="flex items-baseline gap-2">
              <div class="text-2xl font-bold text-white">${normalSensors.length} / ${state.db.sensors.length}</div>
              <div class="text-xs text-amber-400 font-semibold">${state.db.sensors.length - normalSensors.length} трев.</div>
            </div>
            <div class="text-[11px] text-gray-400 mt-1">AQI Центр: 45 (Норма)</div>
          </div>

          <div onclick="switchTab('traffic')" class="bg-gray-800/70 hover:bg-gray-800 border border-gray-700/60 rounded-xl p-4 cursor-pointer transition shadow">
            <div class="flex items-center justify-between text-gray-400 mb-2">
              <span class="text-xs font-medium uppercase tracking-wider">Дорожный трафик</span>
              <span class="text-amber-400 text-sm">🚦</span>
            </div>
            <div class="flex items-baseline gap-2">
              <div class="text-2xl font-bold text-amber-400">6.2</div>
              <div class="text-xs text-gray-400">из 10 баллов</div>
            </div>
            <div class="text-[11px] text-gray-400 mt-1">Ср. скорость: 22 км/ч</div>
          </div>
        </div>

        <!-- Subsystems Status Grid -->
        <div class="bg-gray-800/40 border border-gray-700/60 rounded-xl p-4 shadow">
          <div class="text-xs font-semibold uppercase tracking-wider text-gray-400 mb-3 flex items-center justify-between">
            <span>Состояние городских подсистем</span>
            <span class="text-emerald-400 flex items-center gap-1.5"><span class="w-2 h-2 rounded-full bg-emerald-400 pulse-green"></span> Штатный режим</span>
          </div>
          <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div class="bg-gray-900/60 border border-gray-800 rounded-lg p-2.5 text-center">
              <div class="text-[11px] text-gray-400">АСУДД (Светофоры)</div>
              <div class="text-xs font-bold text-emerald-400 mt-1">98% в норме</div>
            </div>
            <div class="bg-gray-900/60 border border-gray-800 rounded-lg p-2.5 text-center">
              <div class="text-[11px] text-gray-400">ЕДДС-112 CAD</div>
              <div class="text-xs font-bold text-emerald-400 mt-1">Шлюз активен</div>
            </div>
            <div class="bg-gray-900/60 border border-gray-800 rounded-lg p-2.5 text-center">
              <div class="text-[11px] text-gray-400">МЧС Пожарный надзор</div>
              <div class="text-xs font-bold text-amber-400 mt-1">1 активный вызов</div>
            </div>
            <div class="bg-gray-900/60 border border-gray-800 rounded-lg p-2.5 text-center">
              <div class="text-[11px] text-gray-400">Уличное освещение</div>
              <div class="text-xs font-bold text-emerald-400 mt-1">${lightingRate}% исправно</div>
            </div>
            <div class="bg-gray-900/60 border border-gray-800 rounded-lg p-2.5 text-center">
              <div class="text-[11px] text-gray-400">Эко-мониторинг</div>
              <div class="text-xs font-bold text-amber-400 mt-1">1 очаг смога</div>
            </div>
            <div class="bg-gray-900/60 border border-gray-800 rounded-lg p-2.5 text-center">
              <div class="text-[11px] text-gray-400">ИИ Детектор аномалий</div>
              <div class="text-xs font-bold text-purple-400 mt-1">Активен (z-score)</div>
            </div>
          </div>
        </div>

        <!-- Two Columns: Mini Map & Recent Incidents -->
        <div class="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <!-- Recent Incidents Table (7 cols) -->
          <div class="lg:col-span-7 bg-gray-800/50 border border-gray-700/60 rounded-xl p-5 shadow flex flex-col justify-between">
            <div>
              <div class="flex items-center justify-between mb-4">
                <div class="flex items-center gap-2">
                  <h2 class="text-sm font-bold uppercase tracking-wider text-white">Последние происшествия</h2>
                  <span class="px-2 py-0.5 rounded text-[11px] font-bold bg-blue-600/30 text-blue-400">${incidents.length}</span>
                </div>
                <button onclick="switchTab('incidents')" class="text-xs text-blue-400 hover:text-blue-300 font-medium">Все инциденты →</button>
              </div>

              <div class="overflow-x-auto">
                <table class="w-full text-left text-xs">
                  <thead class="text-gray-400 border-b border-gray-700/60">
                    <tr>
                      <th class="pb-2.5">Номер</th>
                      <th class="pb-2.5">Категория / Название</th>
                      <th class="pb-2.5">Район</th>
                      <th class="pb-2.5">Статус</th>
                      <th class="pb-2.5 text-right">Действие</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-gray-800">
                    ${incidents.slice(0, 5).map(inc => `
                      <tr class="hover:bg-gray-800/40 transition">
                        <td class="py-3 font-mono font-bold text-gray-300">
                          <span class="cursor-pointer hover:text-blue-400" onclick="openIncidentDetails('${inc.id}')">${inc.id}</span>
                        </td>
                        <td class="py-3 pr-2">
                          <div class="font-semibold text-white truncate max-w-xs">${inc.title}</div>
                          <div class="text-[11px] text-gray-400">${inc.categoryLabel}</div>
                        </td>
                        <td class="py-3 text-gray-300">${inc.district}</td>
                        <td class="py-3">
                          <span class="px-2 py-0.5 rounded text-[10px] font-bold ${getStatusBadgeClass(inc.status)}">
                            ${inc.statusLabel}
                          </span>
                        </td>
                        <td class="py-3 text-right">
                          <button onclick="openIncidentDetails('${inc.id}')" class="px-2.5 py-1 bg-gray-700 hover:bg-blue-600 text-white rounded text-[11px] font-medium transition">
                            Открыть
                          </button>
                        </td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>
            </div>
            
            <div class="pt-4 border-t border-gray-700/40 flex items-center justify-between text-xs text-gray-400">
              <span>Ср. время реакции: <strong class="text-emerald-400">5.8 мин</strong></span>
              <span>Ср. время ликвидации: <strong class="text-blue-400">34 мин</strong></span>
            </div>
          </div>

          <!-- Dynamic Charts & Analytics Widget (5 cols) -->
          <div class="lg:col-span-5 bg-gray-800/50 border border-gray-700/60 rounded-xl p-5 shadow flex flex-col justify-between">
            <div>
              <div class="flex items-center justify-between mb-4">
                <h2 class="text-sm font-bold uppercase tracking-wider text-white">Распределение по районам</h2>
                <span class="text-xs text-gray-400">г. Бишкек</span>
              </div>

              <!-- Bar breakdown -->
              <div class="space-y-3">
                ${['Первомайский', 'Ленинский', 'Свердловский', 'Октябрьский'].map(district => {
                  const count = incidents.filter(i => i.district === district).length;
                  const pct = Math.round((count / (incidents.length || 1)) * 100);
                  return `
                    <div>
                      <div class="flex justify-between text-xs mb-1">
                        <span class="text-gray-300">${district}</span>
                        <span class="font-bold text-white">${count} (${pct}%)</span>
                      </div>
                      <div class="w-full bg-gray-900 rounded-full h-2 overflow-hidden">
                        <div class="bg-blue-500 h-2 rounded-full" style="width: ${pct}%"></div>
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>

              <!-- AI Advisory Quick Box -->
              <div class="mt-6 p-3.5 bg-purple-950/30 border border-purple-500/30 rounded-lg">
                <div class="flex items-center gap-2 text-purple-300 text-xs font-bold mb-1">
                  <span>🤖</span> ИИ Сводка обстановки
                </div>
                <p class="text-xs text-gray-300 leading-relaxed">
                  Повышенная концентрация инцидентов в районе Свердловский (пожар на складе стройматериалов) и Ленинский (прорыв водопровода). Рекомендуется перераспределить дежурные экипажи УПСМ для регулирования движения.
                </p>
                <button onclick="switchTab('ai')" class="mt-2 text-[11px] text-purple-400 hover:text-purple-300 font-semibold">
                  Спросить ИИ-помощника диспетчера →
                </button>
              </div>
            </div>

            <div class="pt-4 border-t border-gray-700/40 flex justify-end">
              <button onclick="switchTab('reports')" class="text-xs text-blue-400 hover:text-blue-300 font-medium">Полная аналитика и печать отчета →</button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  // =========================================================================
  // 2. INTERACTIVE CITY MAP VIEW (Leaflet + OpenStreetMap of Bishkek)
  // =========================================================================
  function renderMapView(container) {
    container.innerHTML = `
      <div class="relative w-full flex flex-col rounded-xl overflow-hidden border border-gray-700/60 shadow-xl bg-gray-900" style="min-height: calc(100vh - 130px);">
        <!-- Map Controls Header -->
        <div class="bg-gray-800/95 backdrop-blur border-b border-gray-700/60 p-3 flex flex-col gap-2.5 z-10">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="flex items-center gap-3">
              <span class="text-sm font-bold text-white flex items-center gap-2">
                <span>🗺️</span> Карта г. Бишкек (Кыргызстан)
              </span>
              <span class="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">Активна</span>
            </div>

            <!-- Quick District Jump Bar -->
            <div class="flex items-center gap-1.5 overflow-x-auto text-xs">
              <span class="text-gray-400 text-[11px] hidden lg:inline">Районы:</span>
              <button onclick="flyToBishkek('all')" class="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-medium text-[11px] transition">
                📍 Весь Бишкек
              </button>
              <button onclick="flyToBishkek('pervomay')" class="px-2.5 py-1 rounded-lg bg-gray-700 hover:bg-gray-600 text-gray-200 font-medium text-[11px] transition">
                🏛️ Первомайский (Центр)
              </button>
              <button onclick="flyToBishkek('lenin')" class="px-2.5 py-1 rounded-lg bg-gray-700 hover:bg-gray-600 text-gray-200 font-medium text-[11px] transition">
                🏪 Ленинский (Ошский базар)
              </button>
              <button onclick="flyToBishkek('sverdlov')" class="px-2.5 py-1 rounded-lg bg-gray-700 hover:bg-gray-600 text-gray-200 font-medium text-[11px] transition">
                🏬 Свердловский (ЦУМ)
              </button>
              <button onclick="flyToBishkek('oktyabr')" class="px-2.5 py-1 rounded-lg bg-gray-700 hover:bg-gray-600 text-gray-200 font-medium text-[11px] transition">
                🌲 Октябрьский (Южные ворота)
              </button>
            </div>
          </div>

          <!-- Layer toggles -->
          <div class="flex items-center gap-2 overflow-x-auto text-xs pt-1 border-t border-gray-700/40">
            <span class="text-gray-400 text-[11px]">Слои карты:</span>
            <label class="flex items-center gap-1.5 px-2 py-1 rounded bg-gray-900/80 border border-gray-700 cursor-pointer text-gray-300 hover:text-white">
              <input type="checkbox" id="layer-incidents" ${state.mapLayers.incidents ? 'checked' : ''} onchange="toggleMapLayer('incidents', this.checked)">
              <span class="text-red-400 font-bold">🚨</span> Инциденты
            </label>
            <label class="flex items-center gap-1.5 px-2 py-1 rounded bg-gray-900/80 border border-gray-700 cursor-pointer text-gray-300 hover:text-white">
              <input type="checkbox" id="layer-cameras" ${state.mapLayers.cameras ? 'checked' : ''} onchange="toggleMapLayer('cameras', this.checked)">
              <span class="text-blue-400 font-bold">📹</span> Камеры
            </label>
            <label class="flex items-center gap-1.5 px-2 py-1 rounded bg-gray-900/80 border border-gray-700 cursor-pointer text-gray-300 hover:text-white">
              <input type="checkbox" id="layer-sensors" ${state.mapLayers.sensors ? 'checked' : ''} onchange="toggleMapLayer('sensors', this.checked)">
              <span class="text-purple-400 font-bold">📡</span> Датчики
            </label>
            <label class="flex items-center gap-1.5 px-2 py-1 rounded bg-gray-900/80 border border-gray-700 cursor-pointer text-gray-300 hover:text-white">
              <input type="checkbox" id="layer-emergency" ${state.mapLayers.emergency ? 'checked' : ''} onchange="toggleMapLayer('emergency', this.checked)">
              <span class="text-emerald-400 font-bold">🚑</span> Службы 112
            </label>
            <label class="flex items-center gap-1.5 px-2 py-1 rounded bg-gray-900/80 border border-gray-700 cursor-pointer text-gray-300 hover:text-white">
              <input type="checkbox" id="layer-traffic" ${state.mapLayers.traffic ? 'checked' : ''} onchange="toggleMapLayer('traffic', this.checked)">
              <span class="text-amber-400 font-bold">🚦</span> Дороги
            </label>
          </div>
        </div>

        <!-- Map Canvas with Guaranteed Minimum Height -->
        <div id="city-leaflet-map" class="w-full flex-1" style="min-height: 560px; height: calc(100vh - 190px); width: 100%;"></div>

        <!-- Map Object Quick Inspector Drawer (hidden by default) -->
        <div id="map-inspector" class="hidden absolute bottom-4 left-4 right-4 md:right-auto md:w-96 bg-gray-900/95 backdrop-blur border border-gray-700 rounded-xl p-4 shadow-2xl z-20">
          <div class="flex items-start justify-between">
            <div id="inspector-content"></div>
            <button onclick="closeMapInspector()" class="text-gray-400 hover:text-white text-sm font-bold">✕</button>
          </div>
        </div>
      </div>
    `;

    setTimeout(() => {
      initLeafletMap();
    }, 80);
  }

  function initLeafletMap() {
    const mapEl = document.getElementById('city-leaflet-map');
    if (!mapEl) return;

    if (typeof L === 'undefined') {
      renderBishkekVectorMapFallback(mapEl);
      return;
    }

    if (state.map) {
      try { state.map.remove(); } catch (e) {}
      state.map = null;
    }

    const map = window.createBishkekMap(mapEl, {
      center: [42.8746, 74.5698],
      zoom: 13
    });
    state.map = map;
    renderMapObjects();
  }

  function renderBishkekVectorMapFallback(container) {
    container.innerHTML = `
      <iframe
        title="Интерактивная карта Бишкека OpenStreetMap"
        src="https://www.openstreetmap.org/export/embed.html?bbox=74.50%2C42.80%2C74.66%2C42.94&amp;layer=mapnik&amp;marker=42.8746%2C74.5698"
        class="w-full h-full min-h-[560px] border-0"
        loading="lazy"
        referrerpolicy="no-referrer">
      </iframe>
    `;
  }

  window.flyToBishkek = function (districtKey) {
    if (!state.map) return;
    const targets = {
      all: { coords: [42.8746, 74.5698], zoom: 13 },
      pervomay: { coords: [42.8763, 74.5985], zoom: 14 }, // Центр / Ала-Тоо
      lenin: { coords: [42.8720, 74.5680], zoom: 14 },    // Ошский базар
      sverdlov: { coords: [42.8800, 74.6200], zoom: 14 }, // ЦУМ / Восток-5
      oktyabr: { coords: [42.8300, 74.6150], zoom: 14 }   // Южные ворота
    };
    const t = targets[districtKey] || targets.all;
    state.map.flyTo(t.coords, t.zoom, { duration: 1.2 });
  };

  function renderMapObjects() {
    if (!state.map) return;

    // Clear existing markers
    state.mapMarkers.forEach(m => state.map.removeLayer(m));
    state.mapMarkers = [];

    // 1. Incidents Layer
    if (state.mapLayers.incidents) {
      state.db.incidents.forEach(inc => {
        const isCritical = inc.severity === 'critical';
        const color = isCritical ? '#ef4444' : inc.severity === 'high' ? '#f97316' : '#eab308';
        const iconHtml = `
          <div style="background-color: ${color}; width: 28px; height: 28px;" class="custom-map-pin ${isCritical ? 'pulse-red' : ''}">
            🚨
          </div>
        `;
        const icon = L.divIcon({
          html: iconHtml,
          className: '',
          iconSize: [28, 28],
          iconAnchor: [14, 14]
        });

        const marker = L.marker(inc.coords, { icon }).addTo(state.map);
        marker.on('click', () => {
          showInspectorForIncident(inc);
        });
        marker.bindPopup(`
          <div class="p-2 text-xs">
            <div class="font-bold text-sm mb-1">${inc.title}</div>
            <div class="text-gray-600 mb-1">${inc.address} (${inc.district})</div>
            <div class="flex items-center gap-2 mb-2">
              <span class="px-1.5 py-0.5 rounded font-bold ${getStatusBadgeClass(inc.status)}">${inc.statusLabel}</span>
              <span class="font-semibold text-red-600">${inc.severityLabel}</span>
            </div>
            <button onclick="openIncidentDetails('${inc.id}')" class="w-full px-2 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded font-medium">
              Карточка происшествия →
            </button>
          </div>
        `);
        state.mapMarkers.push(marker);
      });
    }

    // 2. Cameras Layer
    if (state.mapLayers.cameras) {
      state.db.cameras.forEach(cam => {
        if (!Array.isArray(cam.coords)) return; // живые камеры без координат на карте не показываем
        const isOnline = cam.status === 'online';
        const iconHtml = `
          <div style="background-color: ${isOnline ? '#2563eb' : '#4b5563'}; width: 24px; height: 24px;" class="custom-map-pin">
            📹
          </div>
        `;
        const icon = L.divIcon({
          html: iconHtml,
          className: '',
          iconSize: [24, 24],
          iconAnchor: [12, 12]
        });

        const marker = L.marker(cam.coords, { icon }).addTo(state.map);
        marker.bindPopup(`
          <div class="p-2 text-xs">
            <div class="font-bold text-sm mb-1">${cam.name}</div>
            <div class="text-gray-600 mb-1">${cam.district} • ${cam.resolution}</div>
            <div class="mb-2">Статус: <strong class="${isOnline ? 'text-green-600' : 'text-red-600'}">${cam.statusLabel}</strong></div>
            <button onclick="openCameraModal('${cam.id}')" class="w-full px-2 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded font-medium">
              Смотреть видеопоток
            </button>
          </div>
        `);
        state.mapMarkers.push(marker);
      });
    }

    // 3. IoT Sensors Layer
    if (state.mapLayers.sensors) {
      state.db.sensors.forEach(sensor => {
        const isCrit = sensor.status === 'critical';
        const isWarn = sensor.status === 'warning';
        const color = isCrit ? '#dc2626' : isWarn ? '#d97706' : '#7c3aed';
        const iconHtml = `
          <div style="background-color: ${color}; width: 24px; height: 24px;" class="custom-map-pin ${isCrit ? 'pulse-red' : ''}">
            📡
          </div>
        `;
        const icon = L.divIcon({
          html: iconHtml,
          className: '',
          iconSize: [24, 24],
          iconAnchor: [12, 12]
        });

        const marker = L.marker(sensor.coords, { icon }).addTo(state.map);
        marker.bindPopup(`
          <div class="p-2 text-xs">
            <div class="font-bold text-sm mb-1">${sensor.name}</div>
            <div class="text-gray-600 mb-1">${sensor.typeLabel}</div>
            <div class="text-base font-bold my-1">${sensor.currentValue} ${sensor.unit}</div>
            <div class="mb-2 font-semibold ${isCrit ? 'text-red-600' : isWarn ? 'text-amber-600' : 'text-emerald-600'}">
              Статус: ${sensor.statusLabel}
            </div>
            <button onclick="switchTab('sensors')" class="w-full px-2 py-1 bg-purple-600 hover:bg-purple-700 text-white rounded font-medium">
              График телеметрии →
            </button>
          </div>
        `);
        state.mapMarkers.push(marker);
      });
    }

    // 4. Emergency Units Layer & Routing
    if (state.mapLayers.emergency) {
      state.db.emergencyUnits.forEach(unit => {
        const iconHtml = `
          <div style="background-color: #059669; width: 26px; height: 26px;" class="custom-map-pin">
            🚑
          </div>
        `;
        const icon = L.divIcon({
          html: iconHtml,
          className: '',
          iconSize: [26, 26],
          iconAnchor: [13, 13]
        });

        const marker = L.marker(unit.coords, { icon }).addTo(state.map);
        marker.bindPopup(`
          <div class="p-2 text-xs">
            <div class="font-bold text-sm mb-1">${unit.name}</div>
            <div class="text-gray-600 mb-1">${unit.serviceLabel}</div>
            <div class="text-gray-600">Командир: ${unit.crewLeader}</div>
            <div class="text-gray-600 mb-2">Телефон: ${unit.phone}</div>
            <div class="font-bold text-emerald-600 mb-2">Статус: ${unit.status === 'en_route' ? 'На выезде к месту' : unit.status === 'on_scene' ? 'На месте происшествия' : 'На базе (готов)'}</div>
            ${unit.assignedIncidentId ? `
              <button onclick="openIncidentDetails('${unit.assignedIncidentId}')" class="w-full px-2 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded font-medium">
                Связанный инцидент (${unit.assignedIncidentId})
              </button>
            ` : ''}
          </div>
        `);
        state.mapMarkers.push(marker);

        // Draw response route line if unit is en route to incident
        if (unit.assignedIncidentId) {
          const inc = state.db.incidents.find(i => i.id === unit.assignedIncidentId);
          if (inc) {
            const routeLine = L.polyline([unit.coords, inc.coords], {
              color: '#3b82f6',
              weight: 4,
              opacity: 0.8,
              dashArray: '8, 8'
            }).addTo(state.map);
            state.mapMarkers.push(routeLine);
          }
        }
      });
    }

    // 5. Traffic Segments Polyline
    if (state.mapLayers.traffic) {
      state.db.trafficSegments.forEach(seg => {
        const color = seg.congestionScore >= 8 ? '#ef4444' : seg.congestionScore >= 6 ? '#f97316' : '#10b981';
        const polyline = L.polyline(seg.coords, {
          color,
          weight: 6,
          opacity: 0.75
        }).addTo(state.map);
        polyline.bindPopup(`
          <div class="p-2 text-xs">
            <div class="font-bold text-sm mb-1">${seg.name}</div>
            <div>Загруженность: <strong style="color: ${color}">${seg.congestionScore}/10 (${seg.statusLabel})</strong></div>
            <div>Ср. скорость потока: <strong>${seg.speedKmH} км/ч</strong></div>
            <div class="text-gray-500 mt-1">${seg.notes}</div>
          </div>
        `);
        state.mapMarkers.push(polyline);
      });
    }
  }

  window.toggleMapLayer = function (layerKey, enabled) {
    state.mapLayers[layerKey] = enabled;
    renderMapObjects();
  };

  window.resetMapView = function () {
    if (state.map) {
      state.map.setView([42.8746, 74.5698], 13);
    }
  };

  function showInspectorForIncident(inc) {
    const el = document.getElementById('map-inspector');
    const content = document.getElementById('inspector-content');
    if (!el || !content) return;
    content.innerHTML = `
      <div class="text-xs">
        <div class="flex items-center gap-2 mb-1">
          <span class="font-mono font-bold text-blue-400">${inc.id}</span>
          <span class="px-1.5 py-0.5 rounded text-[10px] font-bold ${getStatusBadgeClass(inc.status)}">${inc.statusLabel}</span>
        </div>
        <div class="font-bold text-white text-sm mb-1">${inc.title}</div>
        <div class="text-gray-400 mb-2">${inc.address}</div>
        <div class="flex items-center gap-2 mt-2">
          <button onclick="openIncidentDetails('${inc.id}')" class="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded text-xs font-semibold">
            Открыть карточку
          </button>
          <button onclick="assignServiceModal('${inc.id}')" class="px-3 py-1.5 bg-gray-700 hover:bg-gray-600 text-white rounded text-xs font-semibold">
            Назначить службу
          </button>
        </div>
      </div>
    `;
    el.classList.remove('hidden');
  }

  window.closeMapInspector = function () {
    const el = document.getElementById('map-inspector');
    if (el) el.classList.add('hidden');
  };

  // =========================================================================
  // 3. INCIDENT MANAGEMENT VIEW
  // =========================================================================
  function renderIncidentsView(container) {
    const incidents = state.db.incidents;

    container.innerHTML = `
      <div class="space-y-6">
        <!-- Actions & Filter Bar -->
        <div class="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-gray-800/60 border border-gray-700/60 rounded-xl p-4 shadow">
          <div class="flex flex-wrap items-center gap-3">
            <div class="relative">
              <input type="text" id="incident-search-input" placeholder="Поиск по номеру, адресу..." oninput="filterIncidentsTable()" 
                class="bg-gray-900 border border-gray-700 text-xs rounded-lg pl-8 pr-3 py-2 text-white placeholder-gray-500 focus:outline-none focus:border-blue-500 w-64">
              <span class="absolute left-2.5 top-2.5 text-gray-400 text-xs">🔍</span>
            </div>
            <select id="incident-filter-status" onchange="filterIncidentsTable()" class="bg-gray-900 border border-gray-700 text-xs rounded-lg px-3 py-2 text-gray-200 outline-none">
              <option value="all">Все статусы</option>
              <option value="new">Новое</option>
              <option value="confirmed">Подтверждено</option>
              <option value="assigned">Назначена служба</option>
              <option value="in_progress">В работе</option>
              <option value="checking">Ожидает проверки</option>
              <option value="resolved">Решено</option>
              <option value="closed">Закрыто</option>
            </select>
            <select id="incident-filter-severity" onchange="filterIncidentsTable()" class="bg-gray-900 border border-gray-700 text-xs rounded-lg px-3 py-2 text-gray-200 outline-none">
              <option value="all">Все приоритеты</option>
              <option value="critical">Критический</option>
              <option value="high">Высокий</option>
              <option value="medium">Средний</option>
              <option value="low">Низкий</option>
            </select>
            <select id="incident-filter-district" onchange="filterIncidentsTable()" class="bg-gray-900 border border-gray-700 text-xs rounded-lg px-3 py-2 text-gray-200 outline-none">
              <option value="all">Все районы</option>
              <option value="Первомайский">Первомайский</option>
              <option value="Ленинский">Ленинский</option>
              <option value="Свердловский">Свердловский</option>
              <option value="Октябрьский">Октябрьский</option>
            </select>
          </div>

          <div class="flex items-center gap-2">
            <button onclick="exportIncidentsCSV()" class="px-3 py-2 bg-gray-700 hover:bg-gray-600 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 shadow transition">
              <span>📥</span> Экспорт CSV
            </button>
            <button onclick="openCreateIncidentModal()" class="px-3.5 py-2 bg-red-600 hover:bg-red-500 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 shadow transition">
              <span>➕</span> Зарегистрировать инцидент
            </button>
          </div>
        </div>

        <!-- Incidents Table -->
        <div class="bg-gray-800/50 border border-gray-700/60 rounded-xl overflow-hidden shadow">
          <div class="overflow-x-auto">
            <table class="w-full text-left text-xs" id="incidents-main-table">
              <thead class="bg-gray-900/80 text-gray-400 border-b border-gray-700/60 uppercase text-[10px] tracking-wider font-semibold">
                <tr>
                  <th class="py-3 px-4">Номер / Дата</th>
                  <th class="py-3 px-4">Категория / Заголовок</th>
                  <th class="py-3 px-4">Приоритет</th>
                  <th class="py-3 px-4">Район / Адрес</th>
                  <th class="py-3 px-4">Статус</th>
                  <th class="py-3 px-4">Назначенная служба</th>
                  <th class="py-3 px-4 text-right">Действия</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-800/80" id="incidents-table-body">
                ${renderIncidentsTableRows(incidents)}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;
  }

  function renderIncidentsTableRows(items) {
    if (!items.length) {
      return `<tr><td colspan="7" class="py-8 text-center text-gray-400">Инциденты не найдены</td></tr>`;
    }
    return items.map(inc => `
      <tr class="hover:bg-gray-800/40 transition">
        <td class="py-3 px-4">
          <div class="font-mono font-bold text-blue-400 cursor-pointer hover:underline" onclick="openIncidentDetails('${inc.id}')">${inc.id}</div>
          <div class="text-[10px] text-gray-400">${new Date(inc.createdAt).toLocaleTimeString('ru-RU', {hour: '2-digit', minute: '2-digit'})} • ${new Date(inc.createdAt).toLocaleDateString('ru-RU')}</div>
        </td>
        <td class="py-3 px-4 max-w-xs">
          <div class="font-semibold text-white truncate">${inc.title}</div>
          <div class="text-[11px] text-gray-400">${inc.categoryLabel}</div>
        </td>
        <td class="py-3 px-4">
          <span class="px-2 py-0.5 rounded text-[10px] font-bold ${getSeverityBadgeClass(inc.severity)}">
            ${inc.severityLabel}
          </span>
        </td>
        <td class="py-3 px-4">
          <div class="text-white">${inc.district}</div>
          <div class="text-[11px] text-gray-400 truncate max-w-[200px]">${inc.address}</div>
        </td>
        <td class="py-3 px-4">
          <span class="px-2 py-0.5 rounded text-[10px] font-bold ${getStatusBadgeClass(inc.status)}">
            ${inc.statusLabel}
          </span>
        </td>
        <td class="py-3 px-4">
          ${inc.assignedUnitName ? `
            <span class="text-emerald-400 font-medium">${inc.assignedUnitName}</span>
          ` : `
            <button onclick="assignServiceModal('${inc.id}')" class="text-xs text-blue-400 hover:underline">Назначить...</button>
          `}
        </td>
        <td class="py-3 px-4 text-right">
          <button onclick="openIncidentDetails('${inc.id}')" class="px-2.5 py-1 bg-blue-600 hover:bg-blue-500 text-white rounded text-[11px] font-semibold transition">
            Карточка
          </button>
        </td>
      </tr>
    `).join('');
  }

  window.filterIncidentsTable = function () {
    const q = (document.getElementById('incident-search-input')?.value || '').toLowerCase();
    const status = document.getElementById('incident-filter-status')?.value || 'all';
    const severity = document.getElementById('incident-filter-severity')?.value || 'all';
    const district = document.getElementById('incident-filter-district')?.value || 'all';

    const filtered = state.db.incidents.filter(inc => {
      const matchQ = inc.id.toLowerCase().includes(q) || inc.title.toLowerCase().includes(q) || inc.address.toLowerCase().includes(q);
      const matchStatus = status === 'all' || inc.status === status;
      const matchSeverity = severity === 'all' || inc.severity === severity;
      const matchDistrict = district === 'all' || inc.district === district;
      return matchQ && matchStatus && matchSeverity && matchDistrict;
    });

    const tbody = document.getElementById('incidents-table-body');
    if (tbody) {
      tbody.innerHTML = renderIncidentsTableRows(filtered);
    }
  };

  // =========================================================================
  // 4. CCTV SURVEILLANCE CENTER VIEW
  // =========================================================================
  function renderCamerasView(container) {
    const cameras = state.db.cameras;

    container.innerHTML = `
      <div class="space-y-6">
        <!-- Surveillance Header -->
        <div class="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-gray-800/60 border border-gray-700/60 rounded-xl p-4 shadow">
          <div>
            <h1 class="text-base font-bold text-white flex items-center gap-2">
              <span>📹</span> Центр видеонаблюдения и видеоаналитики
            </h1>
            <p class="text-xs text-gray-400 mt-0.5">Всего видеокамер: ${cameras.length} • Онлайн: ${cameras.filter(c => c.status === 'online').length} • Прямой эфир (Кыргызтелеком): ${cameras.filter(c => c.liveUrl).length} • Остальные — демонстрационные потоки перекрестков</p>
          </div>

          <div class="flex items-center gap-3">
            <button onclick="togglePrivacyMaskGlobal()" class="px-3 py-1.5 rounded text-xs font-semibold border ${
              state.videoMaskEnabled ? 'bg-indigo-600 text-white border-indigo-500' : 'bg-gray-700 text-gray-200 border-gray-600'
            }">
              🛡️ Маскирование приватности: ${state.videoMaskEnabled ? 'ВКЛ' : 'ВЫКЛ'}
            </button>
            <button onclick="switchTab('map')" class="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded text-xs font-semibold">
              Камеры на карте
            </button>
          </div>
        </div>

        <!-- Video Wall Grid (2x2 / 4 cameras preview) -->
        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          ${getWallCameras(cameras).map(cam => renderCameraVideoTile(cam)).join('')}
        </div>

        <!-- Full Camera Registry Table -->
        <div class="bg-gray-800/50 border border-gray-700/60 rounded-xl p-4 shadow">
          <h2 class="text-xs font-bold uppercase tracking-wider text-gray-400 mb-3">Реестр всех городских камер</h2>
          <div class="overflow-x-auto">
            <table class="w-full text-left text-xs">
              <thead class="text-gray-400 border-b border-gray-700/60">
                <tr>
                  <th class="pb-2">Идентификатор</th>
                  <th class="pb-2">Зона наблюдения</th>
                  <th class="pb-2">Район</th>
                  <th class="pb-2">Разрешение</th>
                  <th class="pb-2">Битрейт / FPS</th>
                  <th class="pb-2">Статус</th>
                  <th class="pb-2 text-right">Действие</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-800">
                ${cameras.map(cam => `
                  <tr class="hover:bg-gray-800/40 transition">
                    <td class="py-2.5 font-mono font-bold text-gray-300">${cam.id}</td>
                    <td class="py-2.5 font-semibold text-white">${cam.name}</td>
                    <td class="py-2.5 text-gray-300">${cam.district}</td>
                    <td class="py-2.5 text-gray-400">${cam.resolution}</td>
                    <td class="py-2.5 text-gray-400">${cam.bitrate} / ${cam.fps} fps</td>
                    <td class="py-2.5">
                      <span class="px-2 py-0.5 rounded text-[10px] font-bold ${cam.status === 'online' ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' : 'bg-red-500/20 text-red-400 border border-red-500/30'}">
                        ${cam.statusLabel}
                      </span>
                    </td>
                    <td class="py-2.5 text-right">
                      <button onclick="openCameraModal('${cam.id}')" class="px-2.5 py-1 bg-blue-600 hover:bg-blue-500 text-white rounded text-[11px] font-semibold transition">
                        Видео
                      </button>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    // Start video tile simulations
    setTimeout(() => {
      getWallCameras(cameras).forEach(cam => {
        if (cam.liveUrl) startLiveStream(`video-${cam.id}`, cam.liveUrl);
        else startCameraCanvasSimulation(`canvas-${cam.id}`);
      });
    }, 100);
  }

  // Видеостена: все живые камеры + 2 демонстрационные
  function getWallCameras(cameras) {
    return cameras.filter(c => c.liveUrl).concat(cameras.filter(c => !c.liveUrl).slice(0, 2));
  }

  function renderCameraVideoTile(cam) {
    return `
      <div class="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden shadow-lg flex flex-col">
        <!-- Tile Header -->
        <div class="bg-gray-800/80 px-3 py-2 flex items-center justify-between text-xs border-b border-gray-800">
          <div class="flex items-center gap-2">
            <span class="w-2 h-2 rounded-full ${cam.status === 'online' ? 'bg-emerald-400 pulse-green' : 'bg-red-500'}"></span>
            <span class="font-bold text-white">${cam.name}</span>
          </div>
          <span class="font-mono text-gray-400 text-[10px]">${cam.id}</span>
        </div>

        <!-- Video Canvas with Overlays -->
        <div class="relative bg-black w-full h-56 flex items-center justify-center overflow-hidden">
          ${cam.liveUrl ? `
            <video id="video-${cam.id}" class="w-full h-full object-contain bg-black" muted autoplay playsinline></video>
            <div id="live-msg-video-${cam.id}" class="absolute inset-0 bg-black/70 text-gray-200 text-xs text-center p-4 items-center justify-center flex">Подключение к камере…</div>
            <div class="absolute top-2 left-2 px-2 py-0.5 rounded bg-red-600/90 text-white text-[10px] font-bold">
              LIVE • ${cam.liveSource}
            </div>
          ` : `
          <canvas id="canvas-${cam.id}" width="480" height="270" class="w-full h-full object-cover"></canvas>

          <!-- Watermarks -->
          <div class="absolute top-2 left-2 px-2 py-0.5 rounded bg-black/70 text-[10px] font-mono text-emerald-400 border border-emerald-500/30">
            REC • LIVE • ${cam.fps} FPS
          </div>
          <div class="absolute top-2 right-2 px-2 py-0.5 rounded bg-amber-500/80 text-black text-[10px] font-bold">
            ДЕМОНСТРАЦИОННЫЙ ПОТОК
          </div>
          <div class="absolute bottom-2 left-2 text-[10px] font-mono text-white/80 bg-black/60 px-1.5 py-0.5 rounded">
            ${cam.id} • ${cam.resolution}
          </div>
          `}

          <!-- Privacy Blur Overlay if enabled -->
          <div class="${state.videoMaskEnabled ? 'block' : 'hidden'} absolute inset-0 backdrop-blur-md bg-black/30 pointer-events-none flex items-center justify-center">
            <span class="px-3 py-1 bg-black/80 text-xs font-mono text-yellow-300 rounded border border-yellow-500/40">
              🛡️ ЗОНА ПРИВАТНОСТИ АКТИВНА (МАСКИРОВАНИЕ ПЕРСОНАЛЬНЫХ ДАННЫХ)
            </span>
          </div>
        </div>

        <!-- Tile Footer -->
        <div class="p-2.5 bg-gray-900/90 flex items-center justify-between text-xs border-t border-gray-800">
          <span class="text-gray-400 text-[11px]">${cam.liveUrl ? 'Источник: ' + cam.liveSource : cam.district + ' • Uptime: ' + cam.uptime}</span>
          <div class="flex items-center gap-2">
            <button onclick="createIncidentFromCamera('${cam.id}')" class="px-2 py-1 bg-red-600/80 hover:bg-red-600 text-white rounded text-[10px] font-semibold">
              Создать инцидент
            </button>
            <button onclick="openCameraModal('${cam.id}')" class="px-2 py-1 bg-gray-700 hover:bg-gray-600 text-white rounded text-[10px] font-semibold">
              Развернуть 🔍
            </button>
          </div>
        </div>
      </div>
    `;
  }

  function startCameraCanvasSimulation(canvasId) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    let frame = 0;

    function draw() {
      if (!document.getElementById(canvasId)) return; // Stopped if unmounted
      frame++;
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Draw simulated road perspective
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(canvas.width * 0.4, 0);
      ctx.lineTo(0, canvas.height);
      ctx.moveTo(canvas.width * 0.6, 0);
      ctx.lineTo(canvas.width, canvas.height);
      ctx.stroke();

      // Dashed lane divider
      ctx.setLineDash([15, 15]);
      ctx.strokeStyle = '#64748b';
      ctx.beginPath();
      ctx.moveTo(canvas.width * 0.5, 0);
      ctx.lineTo(canvas.width * 0.5, canvas.height);
      ctx.stroke();
      ctx.setLineDash([]);

      // Animated moving vehicles simulation
      const y1 = (frame * 2.5) % canvas.height;
      const y2 = (frame * 1.8 + 120) % canvas.height;

      // Vehicle 1
      ctx.fillStyle = '#3b82f6';
      ctx.fillRect(canvas.width * 0.35, y1, 35, 20);
      // Vehicle 2
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(canvas.width * 0.55, y2, 38, 22);

      // AI Bounding Box detection simulation
      ctx.strokeStyle = '#10b981';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(canvas.width * 0.35 - 3, y1 - 3, 41, 26);
      ctx.fillStyle = '#10b981';
      ctx.font = '9px monospace';
      ctx.fillText('VEHICLE 98%', canvas.width * 0.35 - 3, y1 - 6);

      requestAnimationFrame(draw);
    }
    requestAnimationFrame(draw);
  }

  window.togglePrivacyMaskGlobal = function () {
    state.videoMaskEnabled = !state.videoMaskEnabled;
    renderActiveView();
    showToast(`Маскирование приватных зон: ${state.videoMaskEnabled ? 'ВКЛЮЧЕНО' : 'ОТКЛЮЧЕНО'}`, 'info');
  };

  // =========================================================================
  // 5. SMART SENSORS & IOT VIEW
  // =========================================================================
  function renderSensorsView(container) {
    const sensors = state.db.sensors;

    container.innerHTML = `
      <div class="space-y-6">
        <!-- Sensors Header -->
        <div class="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-gray-800/60 border border-gray-700/60 rounded-xl p-4 shadow">
          <div>
            <h1 class="text-base font-bold text-white flex items-center gap-2">
              <span>📡</span> IoT Мониторинг городской среды и инфраструктуры
            </h1>
            <p class="text-xs text-gray-400 mt-0.5">Всего датчиков: ${sensors.length} • Предупреждений: ${sensors.filter(s => s.status !== 'normal').length} • Протокол: MQTT / HTTP Telemetry</p>
          </div>

          <div class="flex items-center gap-2">
            <button onclick="triggerSensorAnomaly()" class="px-3.5 py-2 bg-red-600/90 hover:bg-red-600 text-white rounded-lg text-xs font-semibold shadow transition">
              ⚡ Вызвать аномалию (Тест ЧС)
            </button>
            <button onclick="simulateSensorTick()" class="px-3.5 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-semibold shadow transition">
              🔄 Симуляция показаний
            </button>
          </div>
        </div>

        <!-- Sensor Cards Grid -->
        <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          ${sensors.map(s => renderSensorCard(s)).join('')}
        </div>
      </div>
    `;
  }

  function renderSensorCard(s) {
    const isCrit = s.status === 'critical';
    const isWarn = s.status === 'warning';
    const pct = Math.min(100, Math.round((s.currentValue / (s.criticalThreshold * 1.2)) * 100));

    return `
      <div class="bg-gray-800/70 border ${isCrit ? 'border-red-500/60 bg-red-950/10' : isWarn ? 'border-amber-500/60' : 'border-gray-700/60'} rounded-xl p-4 shadow flex flex-col justify-between">
        <div>
          <div class="flex items-start justify-between gap-2 mb-2">
            <div>
              <span class="font-mono text-[10px] text-gray-400">${s.id}</span>
              <h3 class="text-sm font-bold text-white">${s.name}</h3>
              <div class="text-[11px] text-gray-400">${s.typeLabel} • ${s.district}</div>
            </div>
            <span class="px-2 py-0.5 rounded text-[10px] font-bold ${
              isCrit ? 'bg-red-500/20 text-red-400 border border-red-500/40 pulse-red' : isWarn ? 'bg-amber-500/20 text-amber-400 border border-amber-500/40' : 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
            }">
              ${s.statusLabel}
            </span>
          </div>

          <!-- Value display -->
          <div class="my-3">
            <div class="text-2xl font-bold text-white">${s.currentValue} <span class="text-xs font-normal text-gray-400">${s.unit}</span></div>
            <div class="w-full bg-gray-900 rounded-full h-2 mt-2 overflow-hidden">
              <div class="h-2 rounded-full ${isCrit ? 'bg-red-500' : isWarn ? 'bg-amber-500' : 'bg-emerald-500'}" style="width: ${pct}%"></div>
            </div>
            <div class="flex justify-between text-[10px] text-gray-400 mt-1">
              <span>Норма: < ${s.warningThreshold}</span>
              <span>Порог тревоги: > ${s.criticalThreshold}</span>
            </div>
          </div>

          <!-- History Sparkline -->
          <div class="text-[10px] text-gray-400 mb-1">Динамика последних измерений:</div>
          <div class="h-8 flex items-end gap-1 bg-gray-900/50 p-1 rounded">
            ${s.history.map(v => {
              const hPct = Math.min(100, Math.max(15, Math.round((v / (s.criticalThreshold * 1.2)) * 100)));
              return `<div class="flex-1 bg-blue-500/60 hover:bg-blue-400 rounded-t" style="height: ${hPct}%" title="${v}"></div>`;
            }).join('')}
          </div>
        </div>

        <div class="pt-3 border-t border-gray-700/40 flex items-center justify-between text-[11px] text-gray-400 mt-3">
          <span>${s.batteryLevel}</span>
          <button onclick="openThresholdModal('${s.id}')" class="text-blue-400 hover:text-blue-300 font-medium">Настроить порог</button>
        </div>
      </div>
    `;
  }

  window.simulateSensorTick = function () {
    state.db.sensors.forEach(s => {
      // Small random fluctuation
      const delta = (Math.random() - 0.45) * 4;
      s.currentValue = Math.max(0, Math.round((s.currentValue + delta) * 10) / 10);
      s.history.push(s.currentValue);
      if (s.history.length > 10) s.history.shift();

      if (s.currentValue >= s.criticalThreshold) {
        s.status = 'critical';
        s.statusLabel = 'Критично';
      } else if (s.currentValue >= s.warningThreshold) {
        s.status = 'warning';
        s.statusLabel = 'Предупреждение';
      } else {
        s.status = 'normal';
        s.statusLabel = 'Норма';
      }
    });
    saveDatabase();
    renderActiveView();
    showToast('Телеметрия обновлена (генерация демонстрационных показаний)', 'info');
  };

  window.triggerSensorAnomaly = function () {
    const s = state.db.sensors.find(item => item.id === 'IoT-SMK-04');
    if (s) {
      s.currentValue = 240;
      s.status = 'critical';
      s.statusLabel = 'Критично';
      s.history.push(240);
      playAlertSound('critical');

      // Add notification
      state.db.notifications.unshift({
        id: `notif-${Date.now()}`,
        title: 'ЧРЕЗВЫЧАЙНАЯ СИТУАЦИЯ: Датчик дыма IoT-SMK-04 зафиксировал критический выброс',
        message: 'Показание: 240 ppm CO (порог: 100). Район Свердловский, складская зона.',
        severity: 'critical',
        timestamp: new Date().toISOString(),
        read: false,
        linkModule: 'sensors',
        linkId: s.id
      });
      saveDatabase();
      renderTopBar();
      renderActiveView();
      showToast('Сгенерирована критическая аномалия датчика! Создано уведомление в системе.', 'critical');
    }
  };

  // =========================================================================
  // 6. TRAFFIC & TRANSIT VIEW
  // =========================================================================
  function renderTrafficView(container) {
    const segments = state.db.trafficSegments;
    const events = state.db.trafficEvents;

    container.innerHTML = `
      <div class="space-y-6">
        <!-- Traffic Header -->
        <div class="bg-gray-800/60 border border-gray-700/60 rounded-xl p-4 shadow flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 class="text-base font-bold text-white flex items-center gap-2">
              <span>🚦</span> Мониторинг дорожного движения и АСУДД
            </h1>
            <p class="text-xs text-gray-400 mt-0.5">Средняя загруженность магистралей: 6.2 / 10 • Участков ремонта: ${events.length} • Демонстрационная модель</p>
          </div>

          <div class="flex items-center gap-2">
            <button onclick="openAddTrafficEventModal()" class="px-3.5 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-semibold shadow transition">
              ➕ Зарегистрировать перекрытие / ремонт
            </button>
            <button onclick="switchTab('map')" class="px-3 py-2 bg-gray-700 hover:bg-gray-600 text-white rounded-lg text-xs font-semibold shadow transition">
              Слой на карте
            </button>
          </div>
        </div>

        <!-- Arterials Grid -->
        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          ${segments.map(seg => `
            <div class="bg-gray-800/70 border border-gray-700/60 rounded-xl p-4 shadow">
              <div class="flex items-center justify-between mb-2">
                <span class="font-bold text-white text-sm">${seg.name}</span>
                <span class="text-xs font-bold px-2 py-0.5 rounded ${
                  seg.congestionScore >= 8 ? 'bg-red-500/20 text-red-400' : seg.congestionScore >= 6 ? 'bg-amber-500/20 text-amber-400' : 'bg-emerald-500/20 text-emerald-400'
                }">
                  ${seg.congestionScore} / 10 (${seg.statusLabel})
                </span>
              </div>
              <div class="text-xs text-gray-400 mb-2">${seg.district} • Длина участка: ${seg.lengthKm} км</div>
              <div class="w-full bg-gray-900 rounded-full h-2 mb-2 overflow-hidden">
                <div class="h-2 rounded-full ${seg.congestionScore >= 8 ? 'bg-red-500' : seg.congestionScore >= 6 ? 'bg-amber-500' : 'bg-emerald-500'}" style="width: ${seg.congestionScore * 10}%"></div>
              </div>
              <div class="flex justify-between text-xs text-gray-300">
                <span>Ср. скорость: <strong class="text-white">${seg.speedKmH} км/ч</strong></span>
                <span class="text-gray-400 truncate max-w-xs">${seg.notes}</span>
              </div>
            </div>
          `).join('')}
        </div>

        <!-- Active Road Events Table -->
        <div class="bg-gray-800/50 border border-gray-700/60 rounded-xl p-4 shadow">
          <h2 class="text-xs font-bold uppercase tracking-wider text-gray-400 mb-3">Ремонтные работы и временные перекрытия</h2>
          <div class="space-y-3">
            ${events.map(ev => `
              <div class="p-3 bg-gray-900/60 border border-gray-800 rounded-lg flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
                <div>
                  <div class="font-bold text-white text-sm flex items-center gap-2">
                    <span>🚧</span> ${ev.title}
                  </div>
                  <div class="text-gray-400 mt-0.5">${ev.address} (${ev.district}) • Сроки: ${ev.startDate} — ${ev.expectedEndDate}</div>
                  <div class="text-amber-400 mt-1">Рекомендация: ${ev.detourAdvice}</div>
                </div>
                <span class="px-2.5 py-1 rounded font-bold text-[10px] self-start md:self-center ${ev.impact === 'high' ? 'bg-red-500/20 text-red-400' : 'bg-amber-500/20 text-amber-400'}">
                  ${ev.impactLabel}
                </span>
              </div>
            `).join('')}
          </div>
        </div>
      </div>
    `;
  }

  // =========================================================================
  // 7. SMART LIGHTING VIEW
  // =========================================================================
  function renderLightingView(container) {
    const lights = state.db.streetlights;
    const total = lights.reduce((a, b) => a + b.totalLamps, 0);
    const active = lights.reduce((a, b) => a + b.activeLamps, 0);
    const fault = lights.reduce((a, b) => a + b.faultLamps, 0);
    const saved = lights.reduce((a, b) => a + b.energySavedKwh, 0);

    container.innerHTML = `
      <div class="space-y-6">
        <!-- Lighting Header -->
        <div class="bg-gray-800/60 border border-gray-700/60 rounded-xl p-4 shadow flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 class="text-base font-bold text-white flex items-center gap-2">
              <span>💡</span> Интеллектуальное городское освещение (Smart Lighting)
            </h1>
            <p class="text-xs text-gray-400 mt-0.5">Всего опор: ${total} • Активно: ${active} • Неисправностей: ${fault} • Экономия: ${saved.toFixed(1)} кВт·ч / сут.</p>
          </div>
          <div class="px-3 py-1.5 bg-amber-500/20 text-amber-300 border border-amber-500/30 rounded text-xs font-bold">
            Демонстрационное управление
          </div>
        </div>

        <!-- Streetlight Clusters -->
        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          ${lights.map(l => `
            <div class="bg-gray-800/70 border ${l.status === 'fault' ? 'border-amber-500/60' : 'border-gray-700/60'} rounded-xl p-4 shadow">
              <div class="flex items-start justify-between mb-2">
                <div>
                  <span class="font-mono text-[10px] text-gray-400">${l.id}</span>
                  <h3 class="text-sm font-bold text-white">${l.street}</h3>
                  <div class="text-[11px] text-gray-400">${l.district}</div>
                </div>
                <span class="px-2 py-0.5 rounded text-[10px] font-bold ${
                  l.status === 'fault' ? 'bg-red-500/20 text-red-400' : 'bg-emerald-500/20 text-emerald-400'
                }">
                  ${l.statusLabel}
                </span>
              </div>

              <div class="my-3 space-y-1.5 text-xs text-gray-300">
                <div class="flex justify-between">
                  <span>Фонарей на линии:</span>
                  <strong class="text-white">${l.totalLamps} (Исправно: ${l.activeLamps}, Неисправно: ${l.faultLamps})</strong>
                </div>
                <div class="flex justify-between">
                  <span>Потребляемая мощность:</span>
                  <strong class="text-white">${l.powerKwh} кВт</strong>
                </div>
                <div class="flex justify-between">
                  <span>Экономия (ночной график):</span>
                  <strong class="text-emerald-400">${l.energySavedKwh} кВт·ч</strong>
                </div>
              </div>

              <!-- Controls -->
              <div class="pt-3 border-t border-gray-700/40 flex items-center justify-between gap-3">
                <div class="flex items-center gap-2 text-xs">
                  <span>Яркость:</span>
                  <input type="range" min="0" max="100" value="${l.dimmingLevel}" onchange="changeLightingDimming('${l.id}', this.value)" class="w-24 accent-blue-500 cursor-pointer">
                  <span class="font-bold text-white">${l.dimmingLevel}%</span>
                </div>
                <button onclick="toggleLightSwitch('${l.id}')" class="px-2.5 py-1 rounded text-xs font-semibold ${
                  l.status === 'on' ? 'bg-red-600/80 hover:bg-red-600 text-white' : 'bg-emerald-600/80 hover:bg-emerald-600 text-white'
                }">
                  ${l.status === 'on' ? 'Выключить' : 'Включить'}
                </button>
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  window.changeLightingDimming = function (id, val) {
    const l = state.db.streetlights.find(item => item.id === id);
    if (l) {
      l.dimmingLevel = parseInt(val, 10);
      l.status = l.dimmingLevel === 0 ? 'off' : l.dimmingLevel === 100 ? 'on' : 'dimmed';
      l.statusLabel = l.dimmingLevel === 0 ? 'Выключен' : l.dimmingLevel === 100 ? 'Включен (100%)' : `Диммирование (${l.dimmingLevel}%)`;
      saveDatabase();
      renderActiveView();
      showToast(`Шкаф ${id}: уровень освещения установлен на ${val}%`, 'info');
    }
  };

  window.toggleLightSwitch = function (id) {
    const l = state.db.streetlights.find(item => item.id === id);
    if (l) {
      if (l.status === 'on') {
        l.status = 'off';
        l.statusLabel = 'Выключен';
        l.dimmingLevel = 0;
      } else {
        l.status = 'on';
        l.statusLabel = 'Включен (100%)';
        l.dimmingLevel = 100;
      }
      saveDatabase();
      renderActiveView();
      showToast(`Шкаф ${id}: состояние изменено на ${l.statusLabel}`, 'info');
    }
  };

  // =========================================================================
  // 8. AI INTELLIGENCE MODULE & CHAT ASSISTANT
  // =========================================================================
  function renderAIView(container) {
    const gem = getGeminiConfig();
    container.innerHTML = `
      <div class="space-y-6">
        <!-- AI Header -->
        <div class="bg-gradient-to-r from-purple-950/60 to-gray-900 border border-purple-500/30 rounded-xl p-4 shadow flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div class="flex items-center gap-3">
            <div class="w-10 h-10 rounded-xl bg-purple-600/20 border border-purple-500/40 flex items-center justify-center text-xl shadow">
              🤖
            </div>
            <div>
              <h1 class="text-base font-bold text-white flex items-center gap-2">
                ИИ Ситуационного Анализа и Чат-помощник диспетчера
              </h1>
              <p class="text-xs text-gray-400 mt-0.5">Эвристический анализ рисков • Детекция дубликатов • Запросы к оперативной базе</p>
            </div>
          </div>
          <div class="flex items-center gap-2">
            <span class="px-2.5 py-1 rounded text-xs font-bold bg-purple-500/20 text-purple-300 border border-purple-500/30">
              ${gem.key ? '✨ Gemini активен • ' + escapeHtml(gem.model) : 'Локальный ИИ активен'}
            </span>
            <button onclick="openGeminiSettings()" class="px-2.5 py-1 rounded text-xs font-semibold bg-gray-800 hover:bg-gray-700 text-gray-200 border border-gray-600">
              ⚙️ ${gem.key ? 'Настройки Gemini' : 'Подключить Gemini'}
            </button>
          </div>
        </div>

        <!-- Two Columns: Chat on Left, AI Anomaly & Triage on Right -->
        <div class="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <!-- Chat Assistant (7 cols) -->
          <div class="lg:col-span-7 bg-gray-800/60 border border-gray-700/60 rounded-xl flex flex-col h-[520px] shadow">
            <div class="px-4 py-3 border-b border-gray-700/60 flex items-center justify-between">
              <span class="text-xs font-bold uppercase tracking-wider text-purple-300 flex items-center gap-2">
                <span>💬</span> Диалог с помощником диспетчера
              </span>
              <span class="text-[10px] text-gray-400">Источник: БД г. Бишкек</span>
            </div>

            <!-- Messages Stream -->
            <div id="ai-chat-messages" class="flex-1 overflow-y-auto p-4 space-y-3">
              ${state.aiChatHistory.map(msg => `
                <div class="flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}">
                  <div class="max-w-[85%] rounded-xl px-4 py-2.5 text-xs ${
                    msg.role === 'user' 
                      ? 'bg-blue-600 text-white rounded-br-none shadow' 
                      : 'bg-gray-900 border border-gray-800 text-gray-200 rounded-bl-none shadow'
                  }">
                    <p class="leading-relaxed">${msg.text}</p>
                    ${msg.citations && msg.citations.length ? `
                      <div class="mt-2 pt-1.5 border-t border-gray-800 text-[10px] text-purple-400 font-mono">
                        Источники: ${msg.citations.join(', ')}
                      </div>
                    ` : ''}
                  </div>
                  <span class="text-[9px] text-gray-500 mt-1 px-1">
                    ${new Date(msg.timestamp).toLocaleTimeString('ru-RU', {hour: '2-digit', minute: '2-digit'})}
                  </span>
                </div>
              `).join('')}
            </div>

            <!-- Input Bar -->
            <div class="p-3 border-t border-gray-700/60 bg-gray-900/60 flex gap-2">
              <input type="text" id="ai-chat-input" onkeydown="if(event.key === 'Enter') sendAIChatMessage()" placeholder="Спросите ИИ (например: Какие инциденты критические? Где больше аварий?)..." 
                class="flex-1 bg-gray-950 border border-gray-700 text-xs rounded-lg px-3 py-2.5 text-white placeholder-gray-500 focus:outline-none focus:border-purple-500">
              <button onclick="sendAIChatMessage()" class="px-4 py-2.5 bg-purple-600 hover:bg-purple-500 text-white rounded-lg text-xs font-bold transition shadow">
                Отправить
              </button>
            </div>
          </div>

          <!-- AI Triage & Anomalies (5 cols) -->
          <div class="lg:col-span-5 space-y-4">
            <!-- Anomaly Alerts Box -->
            <div class="bg-gray-800/60 border border-gray-700/60 rounded-xl p-4 shadow">
              <h2 class="text-xs font-bold uppercase tracking-wider text-white mb-3 flex items-center gap-2">
                <span>⚠️</span> Обнаруженные аномалии
              </h2>
              <div class="space-y-2.5 text-xs">
                <div class="p-2.5 bg-red-950/20 border border-red-500/30 rounded-lg">
                  <div class="flex items-center justify-between text-red-400 font-bold mb-1">
                    <span>Выброс задымления PM2.5</span>
                    <span>+290% к норме</span>
                  </div>
                  <p class="text-gray-300 text-[11px]">Датчик IoT-AQI-03 (ж/м Кара-Жыгач). Резкий скачок показаний за 15 минут. Рекомендуется направить патруль экологической инспекции.</p>
                </div>
                <div class="p-2.5 bg-amber-950/20 border border-amber-500/30 rounded-lg">
                  <div class="flex items-center justify-between text-amber-400 font-bold mb-1">
                    <span>Потеря фазы L2 (ШУНО-07)</span>
                    <span>Сбой сети</span>
                  </div>
                  <p class="text-gray-300 text-[11px]">Отключение уличного освещения на бульваре Эркиндик. 14 фонарей не отвечают.</p>
                </div>
              </div>
            </div>

            <!-- Duplicate Detector Box -->
            <div class="bg-gray-800/60 border border-gray-700/60 rounded-xl p-4 shadow">
              <h2 class="text-xs font-bold uppercase tracking-wider text-white mb-2 flex items-center gap-2">
                <span>🔍</span> Контроль дубликатов обращений
              </h2>
              <p class="text-xs text-gray-400 mb-3">ИИ сравнивает текст, координаты и время сообщений для исключения повторной отправки бригад.</p>
              <div class="p-2.5 bg-gray-900 border border-gray-800 rounded-lg text-xs">
                <div class="flex justify-between font-bold text-white mb-1">
                  <span>INC-2026-1046 ↔ CIT-2026-8819</span>
                  <span class="text-emerald-400">Совпадение 94%</span>
                </div>
                <p class="text-gray-400 text-[11px]">«Упавшее дерево по ул. Абдрахманова 137». Обращение гражданина успешно привязано к инциденту.</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    // Auto-scroll chat
    const msgContainer = document.getElementById('ai-chat-messages');
    if (msgContainer) msgContainer.scrollTop = msgContainer.scrollHeight;
  }

  window.sendAIChatMessage = async function () {
    const input = document.getElementById('ai-chat-input');
    if (!input || !input.value.trim()) return;
    const text = input.value.trim();
    input.value = '';

    // Add user message
    state.aiChatHistory.push({
      id: `usr-msg-${Date.now()}`,
      role: 'user',
      text,
      timestamp: new Date().toISOString()
    });
    renderAIView(document.getElementById('main-content'));

    // Gemini (если подключён ключ)
    if (getGeminiConfig().key) {
      const rerender = () => { if (state.currentTab === 'ai') renderAIView(document.getElementById('main-content')); };
      const pendingId = `ai-pending-${Date.now()}`;
      state.aiChatHistory.push({
        id: pendingId, role: 'assistant', pending: true,
        text: '⏳ Gemini анализирует данные…', timestamp: new Date().toISOString()
      });
      rerender();
      try {
        const { raw, model } = await askGemini();
        state.aiChatHistory = state.aiChatHistory.filter(m => m.id !== pendingId);
        state.aiChatHistory.push({
          id: `ai-msg-${Date.now()}`, role: 'assistant', raw,
          text: formatAIText(raw),
          citations: [`Gemini ${model}`, 'БД г. Бишкек'],
          timestamp: new Date().toISOString()
        });
        rerender();
        return;
      } catch (e) {
        state.aiChatHistory = state.aiChatHistory.filter(m => m.id !== pendingId);
        state.aiChatHistory.push({
          id: `ai-err-${Date.now()}`, role: 'assistant', isError: true,
          text: `⚠️ Gemini недоступен: ${escapeHtml(e.message)}. Отвечаю локальным помощником.`,
          timestamp: new Date().toISOString()
        });
        rerender();
      }
    }

    // Request from server or local logic
    try {
      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: text })
      });
      if (res.ok) {
        const aiResp = await res.json();
        state.aiChatHistory.push(aiResp);
        renderAIView(document.getElementById('main-content'));
        return;
      }
    } catch (e) {}

    // Fallback local heuristic chat answer
    setTimeout(() => {
      let reply = 'По данным Ситуационного центра: ';
      let citations = ['Локальный реестр БД'];
      const q = text.toLowerCase();

      if (q.includes('критическ') || q.includes('пожар')) {
        const crits = state.db.incidents.filter(i => i.severity === 'critical' && i.status !== 'closed');
        reply = `В настоящий момент активных критических происшествий: ${crits.length}. `;
        crits.forEach(c => {
          reply += `[${c.id}] ${c.title} (${c.address}); `;
          citations.push(c.id);
        });
      } else if (q.includes('камер')) {
        const online = state.db.cameras.filter(c => c.status === 'online').length;
        reply = `В системе зарегистрировано ${state.db.cameras.length} камер. Из них ${online} онлайн, 1 камера офлайн (CAM-SVD-07, ул. Жибек Жолу / Лермонтова).`;
        citations.push('CAM-SVD-07');
      } else if (q.includes('район') || q.includes('статистик')) {
        reply = 'Наибольшее число происшествий зафиксировано в Первомайском и Свердловском районах (по 3 инцидента).';
        citations.push('Сводка по районам');
      } else {
        reply = `Система работает штатно. Активных инцидентов: ${state.db.incidents.length}, среднее время реакции оперативных служб: 5.8 минут.`;
      }

      state.aiChatHistory.push({
        id: `ai-msg-${Date.now()}`,
        role: 'assistant',
        text: reply,
        citations,
        timestamp: new Date().toISOString()
      });
      renderAIView(document.getElementById('main-content'));
    }, 400);
  };

  // =========================================================================
  // 9. EMERGENCY RESPONSE SERVICES VIEW
  // =========================================================================
  function renderEmergencyView(container) {
    const units = state.db.emergencyUnits;

    container.innerHTML = `
      <div class="space-y-6">
        <!-- Emergency Header -->
        <div class="bg-gray-800/60 border border-gray-700/60 rounded-xl p-4 shadow flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 class="text-base font-bold text-white flex items-center gap-2">
              <span>🚑</span> Экстренные оперативные службы и диспетчеризация
            </h1>
            <p class="text-xs text-gray-400 mt-0.5">Всего экипажей: ${units.length} • МЧС 101, УПСМ 102, Скорая 103, Муниципальные аварийные службы</p>
          </div>
          <button onclick="switchTab('map')" class="px-3.5 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-semibold shadow">
            Дислокация на карте
          </button>
        </div>

        <!-- Emergency Units Grid -->
        <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          ${units.map(u => `
            <div class="bg-gray-800/70 border border-gray-700/60 rounded-xl p-4 shadow flex flex-col justify-between">
              <div>
                <div class="flex items-start justify-between gap-2 mb-2">
                  <div>
                    <span class="font-mono text-[10px] text-gray-400">${u.id}</span>
                    <h3 class="text-sm font-bold text-white">${u.name}</h3>
                    <div class="text-[11px] text-gray-400">${u.serviceLabel}</div>
                  </div>
                  <span class="px-2 py-0.5 rounded text-[10px] font-bold ${
                    u.status === 'ready' ? 'bg-emerald-500/20 text-emerald-400' : u.status === 'en_route' ? 'bg-blue-500/20 text-blue-400 pulse-green' : 'bg-purple-500/20 text-purple-400'
                  }">
                    ${u.status === 'ready' ? 'Готов к выезду' : u.status === 'en_route' ? 'На выезде' : 'На месте'}
                  </span>
                </div>

                <div class="space-y-1 text-xs text-gray-300 my-3">
                  <div>Район базирования: <strong class="text-white">${u.district}</strong></div>
                  <div>Гос. номер ТС: <strong class="font-mono text-white">${u.vehicleNumber}</strong></div>
                  <div>Старший экипажа: <strong class="text-white">${u.crewLeader}</strong></div>
                  <div>Связь: <strong class="text-blue-400">${u.phone}</strong></div>
                </div>

                ${u.assignedIncidentId ? `
                  <div class="p-2.5 bg-blue-950/30 border border-blue-500/30 rounded-lg text-xs my-2">
                    <span class="text-gray-400">Назначен на вызов:</span>
                    <div class="font-mono font-bold text-blue-400 cursor-pointer hover:underline" onclick="openIncidentDetails('${u.assignedIncidentId}')">
                      ${u.assignedIncidentId}
                    </div>
                  </div>
                ` : ''}
              </div>

              <div class="pt-3 border-t border-gray-700/40 flex justify-end">
                <button onclick="openAssignUnitToIncidentModal('${u.id}')" class="px-3 py-1.5 bg-gray-700 hover:bg-blue-600 text-white rounded text-xs font-semibold transition">
                  Назначить на инцидент
                </button>
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  // =========================================================================
  // 10. CITIZEN PORTAL VIEW
  // =========================================================================
  function renderCitizensView(container) {
    const reports = state.db.citizenReports;

    container.innerHTML = `
      <div class="max-w-4xl mx-auto space-y-6">
        <!-- Citizen Portal Banner -->
        <div class="bg-gradient-to-r from-blue-900/40 to-emerald-950/40 border border-emerald-500/30 rounded-xl p-5 shadow">
          <div class="flex items-center gap-3 mb-2">
            <span class="text-3xl">👥</span>
            <div>
              <h1 class="text-lg font-bold text-white">Портал обращений граждан г. Бишкек</h1>
              <p class="text-xs text-gray-300">Сообщите о городской проблеме: ямы на дорогах, открытые люки, несанкционированные свалки, неработающие фонари</p>
            </div>
          </div>
          <div class="mt-3 p-2.5 bg-emerald-950/40 border border-emerald-500/20 rounded text-[11px] text-emerald-300">
            🔒 Персональные данные заявителей защищены и не раскрываются публично.
          </div>
        </div>

        <!-- Submit Report Card -->
        <div class="bg-gray-800/70 border border-gray-700/60 rounded-xl p-5 shadow">
          <h2 class="text-sm font-bold uppercase tracking-wider text-white mb-4">Подать новое обращение</h2>
          <form onsubmit="handleCitizenSubmit(event)" class="space-y-4 text-xs">
            <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label class="block text-gray-400 mb-1 font-medium">Категория проблемы</label>
                <select id="cit-cat" required class="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-white outline-none">
                  <option value="infrastructure">Благоустройство / Открытые люки / Деревья</option>
                  <option value="traffic">Дороги / Ямы / Светофоры</option>
                  <option value="lighting">Уличное освещение</option>
                  <option value="ecology">Экология / Мусор / Смог</option>
                  <option value="flooding">Затопление / Водопровод</option>
                </select>
              </div>

              <div>
                <label class="block text-gray-400 mb-1 font-medium">Район города</label>
                <select id="cit-district" required class="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-white outline-none">
                  <option value="Первомайский">Первомайский район</option>
                  <option value="Ленинский">Ленинский район</option>
                  <option value="Свердловский">Свердловский район</option>
                  <option value="Октябрьский">Октябрьский район</option>
                </select>
              </div>
            </div>

            <div>
              <label class="block text-gray-400 mb-1 font-medium">Точный адрес или ориентир</label>
              <input type="text" id="cit-address" required placeholder="Например: ул. Токтогула, 125 возле аптеки" class="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-white outline-none">
            </div>

            <div>
              <label class="block text-gray-400 mb-1 font-medium">Описание проблемы</label>
              <textarea id="cit-desc" rows="3" required placeholder="Подробно опишите, что произошло и какая помощь требуется..." class="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-white outline-none"></textarea>
            </div>

            <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label class="block text-gray-400 mb-1 font-medium">Ваше имя (ФИО)</label>
                <input type="text" id="cit-name" required placeholder="Асанов Нурлан" class="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-white outline-none">
              </div>
              <div>
                <label class="block text-gray-400 mb-1 font-medium">Номер телефона для SMS-уведомлений</label>
                <input type="tel" id="cit-phone" required placeholder="+996 (770) 12-34-56" class="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-white outline-none">
              </div>
            </div>

            <button type="submit" class="w-full py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg font-bold text-sm shadow transition">
              Отправить обращение в городские службы
            </button>
          </form>
        </div>

        <!-- Check Status / History Box -->
        <div class="bg-gray-800/70 border border-gray-700/60 rounded-xl p-5 shadow">
          <div class="flex items-center justify-between mb-4">
            <h2 class="text-sm font-bold uppercase tracking-wider text-white">Проверить статус обращения по номеру</h2>
          </div>
          <div class="flex gap-2 mb-4">
            <input type="text" id="cit-search-code" placeholder="Введите номер обращения, например: CIT-2026-8819" class="flex-1 bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-xs text-white outline-none">
            <button onclick="checkCitizenStatusAction()" class="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-bold">
              Найти
            </button>
          </div>
          <div id="cit-status-result"></div>

          <!-- Public Reports List -->
          <div class="mt-6 border-t border-gray-700/40 pt-4">
            <h3 class="text-xs font-bold text-gray-400 uppercase tracking-wider mb-3">Недавние публичные обращения</h3>
            <div class="space-y-3">
              ${reports.map(r => `
                <div class="p-3 bg-gray-900/60 border border-gray-800 rounded-lg text-xs flex flex-col md:flex-row md:items-center justify-between gap-2">
                  <div>
                    <div class="flex items-center gap-2 mb-1">
                      <span class="font-mono font-bold text-blue-400">${r.id}</span>
                      <span class="px-2 py-0.5 rounded text-[10px] font-bold ${r.status === 'resolved' ? 'bg-emerald-500/20 text-emerald-400' : 'bg-blue-500/20 text-blue-400'}">${r.statusLabel}</span>
                    </div>
                    <div class="font-semibold text-white">${r.title}</div>
                    <div class="text-gray-400">${r.address} • ${r.assignedToService || 'На рассмотрении'}</div>
                  </div>
                  <div class="text-[11px] text-gray-400 text-right">
                    ${new Date(r.submissionDate).toLocaleDateString('ru-RU')}
                  </div>
                </div>
              `).join('')}
            </div>
          </div>
        </div>
      </div>
    `;
  }

  window.handleCitizenSubmit = function (e) {
    e.preventDefault();
    const cat = document.getElementById('cit-cat').value;
    const district = document.getElementById('cit-district').value;
    const address = document.getElementById('cit-address').value;
    const desc = document.getElementById('cit-desc').value;
    const name = document.getElementById('cit-name').value;
    const phone = document.getElementById('cit-phone').value;

    const rnd = Math.floor(1000 + Math.random() * 9000);
    const code = `CIT-2026-${rnd}`;

    const newReport = {
      id: code,
      title: desc.slice(0, 50) + '...',
      category: cat,
      categoryLabel: cat === 'infrastructure' ? 'Благоустройство' : 'Городская проблема',
      district,
      address,
      coords: [42.8746 + (Math.random() - 0.5) * 0.04, 74.5698 + (Math.random() - 0.5) * 0.04],
      description: desc,
      applicantName: name,
      applicantPhone: phone.slice(0, 8) + '*** (Скрыто)',
      submissionDate: new Date().toISOString(),
      status: 'pending_review',
      statusLabel: 'На рассмотрении',
      assignedToService: 'Муниципальная инспекция мэрии г. Бишкек',
      resolutionNotes: 'Заявка принята в работу автоматической системой',
      linkedIncidentId: null
    };

    state.db.citizenReports.unshift(newReport);

    // Also notify dispatcher
    state.db.notifications.unshift({
      id: `notif-${Date.now()}`,
      title: `Новое обращение гражданина: ${code}`,
      message: `${address} (${district}) — ${desc.slice(0, 60)}`,
      severity: 'info',
      timestamp: new Date().toISOString(),
      read: false,
      linkModule: 'citizens',
      linkId: code
    });

    saveDatabase();
    renderTopBar();
    showToast(`Обращение ${code} успешно принято в обработку! Сохраните номер для отслеживания.`, 'success');
    renderCitizensView(document.getElementById('main-content'));
  };

  window.checkCitizenStatusAction = function () {
    const code = (document.getElementById('cit-search-code')?.value || '').trim();
    const resultBox = document.getElementById('cit-status-result');
    if (!resultBox) return;

    const item = state.db.citizenReports.find(r => r.id.toLowerCase() === code.toLowerCase());
    if (item) {
      resultBox.innerHTML = `
        <div class="p-4 bg-gray-900 border border-blue-500/40 rounded-lg text-xs space-y-2 mt-2">
          <div class="flex items-center justify-between">
            <span class="font-mono font-bold text-blue-400 text-sm">${item.id}</span>
            <span class="px-2 py-0.5 rounded text-[10px] font-bold bg-blue-500/20 text-blue-300">${item.statusLabel}</span>
          </div>
          <div class="font-bold text-white text-sm">${item.title}</div>
          <div class="text-gray-300">Адрес: ${item.address} (${item.district})</div>
          <div class="text-gray-300">Ответственная служба: <strong class="text-white">${item.assignedToService || 'Не назначена'}</strong></div>
          <div class="p-2.5 bg-gray-950 rounded text-emerald-400 mt-2">
            Официальный ответ: ${item.resolutionNotes || 'Обращение зарегистрировано и передано специалистам участка.'}
          </div>
        </div>
      `;
    } else {
      resultBox.innerHTML = `
        <div class="p-3 bg-red-950/20 border border-red-500/30 rounded text-xs text-red-300 mt-2">
          Обращение с номером «${code}» не найдено в базе данных. Проверьте правильность ввода.
        </div>
      `;
    }
  };

  // =========================================================================
  // 11. NOTIFICATIONS CENTER VIEW
  // =========================================================================
  function renderNotificationsView(container) {
    const notifs = state.db.notifications;

    container.innerHTML = `
      <div class="max-w-4xl mx-auto space-y-6">
        <div class="flex items-center justify-between bg-gray-800/60 border border-gray-700/60 rounded-xl p-4 shadow">
          <div>
            <h1 class="text-base font-bold text-white flex items-center gap-2">
              <span>🔔</span> Центр системных оповещений и тревог
            </h1>
            <p class="text-xs text-gray-400 mt-0.5">Всего уведомлений: ${notifs.length} • Непрочитанных: ${notifs.filter(n => !n.read).length}</p>
          </div>
          <button onclick="markAllNotificationsAsRead()" class="px-3 py-1.5 bg-gray-700 hover:bg-gray-600 text-white rounded text-xs font-semibold">
            Отметить все как прочитанные
          </button>
        </div>

        <div class="space-y-3">
          ${notifs.map(n => `
            <div class="p-4 rounded-xl border ${
              !n.read ? 'bg-gray-800/80 border-blue-500/40' : 'bg-gray-900/50 border-gray-800'
            } shadow flex items-start justify-between gap-4 text-xs transition">
              <div class="flex items-start gap-3">
                <span class="text-xl">${n.severity === 'critical' ? '🚨' : n.severity === 'warning' ? '⚠️' : 'ℹ️'}</span>
                <div>
                  <div class="flex items-center gap-2 mb-1">
                    <span class="font-bold text-white text-sm">${n.title}</span>
                    <span class="px-1.5 py-0.2 rounded text-[10px] font-bold ${getSeverityBadgeClass(n.severity)}">${n.severity}</span>
                  </div>
                  <p class="text-gray-300 leading-relaxed">${n.message}</p>
                  <div class="text-[10px] text-gray-500 mt-1">${new Date(n.timestamp).toLocaleString('ru-RU')}</div>
                </div>
              </div>
              <div class="flex flex-col items-end gap-2 shrink-0">
                ${n.linkModule ? `
                  <button onclick="switchTab('${n.linkModule}')" class="px-2.5 py-1 bg-blue-600 hover:bg-blue-500 text-white rounded text-[11px] font-semibold">
                    Перейти к объекту →
                  </button>
                ` : ''}
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  window.markAllNotificationsAsRead = function () {
    state.db.notifications.forEach(n => { n.read = true; });
    saveDatabase();
    renderTopBar();
    renderNotificationsView(document.getElementById('main-content'));
    showToast('Все уведомления отмечены как прочитанные', 'info');
  };

  // =========================================================================
  // 12. REPORTS & ANALYTICS VIEW
  // =========================================================================
  function renderReportsView(container) {
    const incidents = state.db.incidents;

    container.innerHTML = `
      <div class="space-y-6">
        <!-- Reports Header -->
        <div class="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-gray-800/60 border border-gray-700/60 rounded-xl p-4 shadow no-print">
          <div>
            <h1 class="text-base font-bold text-white flex items-center gap-2">
              <span>📈</span> Аналитические отчеты и статистика безопасности
            </h1>
            <p class="text-xs text-gray-400 mt-0.5">Служба ситуационной аналитики Ситуационного центра г. Бишкек</p>
          </div>
          <div class="flex items-center gap-2">
            <button onclick="exportIncidentsCSV()" class="px-3 py-2 bg-gray-700 hover:bg-gray-600 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 shadow">
              <span>📥</span> Экспорт CSV
            </button>
            <button onclick="window.print()" class="px-3.5 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 shadow">
              <span>🖨️</span> Печать официальной сводки
            </button>
          </div>
        </div>

        <!-- Printable Official Report Container -->
        <div class="bg-gray-800/50 border border-gray-700/60 rounded-xl p-6 shadow space-y-6 report-print-container">
          <div class="border-b border-gray-700 pb-4 flex justify-between items-start">
            <div>
              <div class="text-xs uppercase tracking-widest text-blue-400 font-bold">Мэрия г. Бишкек • Ситуационный центр</div>
              <h2 class="text-lg font-bold text-white mt-1">Официальная суточная сводка происшествий и инфраструктуры</h2>
              <div class="text-xs text-gray-400 mt-0.5">Период: за последние 24 часа • Дата формирования: ${new Date().toLocaleDateString('ru-RU')}</div>
            </div>
            <div class="text-right text-xs text-gray-400">
              <div>Документ № БГ-2026/СВ-142</div>
              <div>Гриф: Служебное пользование</div>
            </div>
          </div>

          <!-- Key SLA Summary -->
          <div class="grid grid-cols-2 md:grid-cols-4 gap-4 text-center">
            <div class="bg-gray-900/60 p-3 rounded-lg border border-gray-800">
              <div class="text-[11px] text-gray-400 uppercase">Всего происшествий</div>
              <div class="text-xl font-bold text-white mt-1">${incidents.length}</div>
            </div>
            <div class="bg-gray-900/60 p-3 rounded-lg border border-gray-800">
              <div class="text-[11px] text-gray-400 uppercase">Ср. время реакции (MTTD)</div>
              <div class="text-xl font-bold text-emerald-400 mt-1">5.8 мин</div>
            </div>
            <div class="bg-gray-900/60 p-3 rounded-lg border border-gray-800">
              <div class="text-[11px] text-gray-400 uppercase">Ср. время ликвидации (MTTR)</div>
              <div class="text-xl font-bold text-blue-400 mt-1">34.2 мин</div>
            </div>
            <div class="bg-gray-900/60 p-3 rounded-lg border border-gray-800">
              <div class="text-[11px] text-gray-400 uppercase">Доступность камер</div>
              <div class="text-xl font-bold text-emerald-400 mt-1">99.4%</div>
            </div>
          </div>

          <!-- Incidents Breakdown Table -->
          <div>
            <h3 class="text-xs font-bold uppercase tracking-wider text-gray-300 mb-2">Перечень зафиксированных событий</h3>
            <table class="w-full text-left text-xs border border-gray-700">
              <thead class="bg-gray-900 text-gray-400">
                <tr>
                  <th class="p-2 border-b border-gray-700">№</th>
                  <th class="p-2 border-b border-gray-700">Категория</th>
                  <th class="p-2 border-b border-gray-700">Адрес / Район</th>
                  <th class="p-2 border-b border-gray-700">Серьезность</th>
                  <th class="p-2 border-b border-gray-700">Статус</th>
                  <th class="p-2 border-b border-gray-700">Служба</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-800">
                ${incidents.map(i => `
                  <tr>
                    <td class="p-2 font-mono">${i.id}</td>
                    <td class="p-2">${i.categoryLabel}</td>
                    <td class="p-2">${i.address} (${i.district})</td>
                    <td class="p-2 font-bold">${i.severityLabel}</td>
                    <td class="p-2">${i.statusLabel}</td>
                    <td class="p-2">${i.assignedUnitName || '—'}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>

          <!-- Signatures block for print -->
          <div class="pt-8 border-t border-gray-700/60 grid grid-cols-2 gap-8 text-xs text-gray-400">
            <div>
              <div>Дежурный диспетчер Ситуационного центра:</div>
              <div class="mt-4 font-bold text-white">Бакирова А. А. / ______________ (Подпись)</div>
            </div>
            <div>
              <div>Руководитель дежурной смены:</div>
              <div class="mt-4 font-bold text-white">Смирнов А. В. / ______________ (Подпись)</div>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  // =========================================================================
  // 13. USERS & RBAC VIEW
  // =========================================================================
  function renderUsersView(container) {
    const users = state.db.users;
    const auditLogs = state.db.auditLogs;

    container.innerHTML = `
      <div class="space-y-6">
        <div class="bg-gray-800/60 border border-gray-700/60 rounded-xl p-4 shadow flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 class="text-base font-bold text-white flex items-center gap-2">
              <span>🛡️</span> Управление пользователями и ролевая модель доступа (RBAC)
            </h1>
            <p class="text-xs text-gray-400 mt-0.5">Разграничение полномочий • Журнал аудита действий операторов</p>
          </div>
        </div>

        <!-- Users Table -->
        <div class="bg-gray-800/50 border border-gray-700/60 rounded-xl p-4 shadow">
          <h2 class="text-xs font-bold uppercase tracking-wider text-gray-400 mb-3">Пользователи системы</h2>
          <div class="overflow-x-auto">
            <table class="w-full text-left text-xs">
              <thead class="text-gray-400 border-b border-gray-700/60">
                <tr>
                  <th class="pb-2">Сотрудник</th>
                  <th class="pb-2">Роль</th>
                  <th class="pb-2">Подразделение</th>
                  <th class="pb-2">Email</th>
                  <th class="pb-2 text-right">Тест переключения</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-800">
                ${users.map(u => `
                  <tr class="hover:bg-gray-800/40 transition">
                    <td class="py-2.5 font-bold text-white flex items-center gap-2">
                      <div class="w-6 h-6 rounded-full bg-blue-600 flex items-center justify-center text-[10px] text-white">
                        ${u.avatar}
                      </div>
                      ${u.name}
                    </td>
                    <td class="py-2.5">
                      <span class="px-2 py-0.5 rounded text-[10px] font-bold bg-blue-500/20 text-blue-300 border border-blue-500/30">
                        ${u.roleLabel}
                      </span>
                    </td>
                    <td class="py-2.5 text-gray-300">${u.department}</td>
                    <td class="py-2.5 text-gray-400 font-mono">${u.email}</td>
                    <td class="py-2.5 text-right">
                      <button onclick="switchRole('${u.role}')" class="px-2.5 py-1 bg-gray-700 hover:bg-blue-600 text-white rounded text-[11px] font-medium transition">
                        Войти как ${u.roleLabel}
                      </button>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <!-- Audit Logs Table -->
        <div class="bg-gray-800/50 border border-gray-700/60 rounded-xl p-4 shadow">
          <h2 class="text-xs font-bold uppercase tracking-wider text-gray-400 mb-3">Журнал аудита действий (Audit Log)</h2>
          <div class="overflow-x-auto">
            <table class="w-full text-left text-xs">
              <thead class="text-gray-400 border-b border-gray-700/60">
                <tr>
                  <th class="pb-2">Время</th>
                  <th class="pb-2">Пользователь</th>
                  <th class="pb-2">Действие</th>
                  <th class="pb-2">Объект</th>
                  <th class="pb-2">Детали</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-800">
                ${auditLogs.map(log => `
                  <tr class="hover:bg-gray-800/40 transition">
                    <td class="py-2 text-gray-400 font-mono text-[11px]">${new Date(log.timestamp).toLocaleTimeString('ru-RU')}</td>
                    <td class="py-2 font-semibold text-white">${log.userName}</td>
                    <td class="py-2 font-mono text-purple-400">${log.action}</td>
                    <td class="py-2 text-blue-400">${log.target}</td>
                    <td class="py-2 text-gray-300">${log.details}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;
  }

  // =========================================================================
  // 14. SETTINGS & INTEGRATIONS VIEW
  // =========================================================================
  function renderSettingsView(container) {
    const s = state.db.settings;
    const integrations = state.db.integrations;

    container.innerHTML = `
      <div class="max-w-4xl mx-auto space-y-6">
        <div class="bg-gray-800/60 border border-gray-700/60 rounded-xl p-4 shadow flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 class="text-base font-bold text-white flex items-center gap-2">
              <span>⚙️</span> Системные настройки и шлюзы интеграции
            </h1>
            <p class="text-xs text-gray-400 mt-0.5">Конфигурация города • Подключение внешних провайдеров • Сброс данных</p>
          </div>
          <button onclick="resetDatabaseAction()" class="px-3.5 py-2 bg-red-600/80 hover:bg-red-600 text-white rounded-lg text-xs font-semibold shadow">
            ⚠️ Сбросить демо-данные к эталону
          </button>
        </div>

        <!-- City Settings Card -->
        <div class="bg-gray-800/70 border border-gray-700/60 rounded-xl p-5 shadow">
          <h2 class="text-sm font-bold uppercase tracking-wider text-white mb-4">Параметры города</h2>
          <div class="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div>
              <label class="block text-gray-400 mb-1">Название города</label>
              <input type="text" value="${s.cityName}" class="w-full bg-gray-900 border border-gray-700 rounded px-3 py-2 text-white" disabled>
            </div>
            <div>
              <label class="block text-gray-400 mb-1">Часовой пояс</label>
              <input type="text" value="${s.timezone}" class="w-full bg-gray-900 border border-gray-700 rounded px-3 py-2 text-white" disabled>
            </div>
          </div>
        </div>

        <!-- Integrations Status Cards -->
        <div class="bg-gray-800/70 border border-gray-700/60 rounded-xl p-5 shadow space-y-4">
          <h2 class="text-sm font-bold uppercase tracking-wider text-white">Внешние интеграционные адаптеры</h2>
          <div class="space-y-3">
            ${integrations.map(integ => `
              <div class="p-3.5 bg-gray-900/70 border border-gray-800 rounded-lg flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
                <div>
                  <div class="flex items-center gap-2 mb-1">
                    <span class="font-bold text-white text-sm">${integ.name}</span>
                    <span class="px-2 py-0.5 rounded text-[10px] font-bold ${
                      integ.status === 'connected' ? 'bg-emerald-500/20 text-emerald-400' : integ.status === 'demo' ? 'bg-purple-500/20 text-purple-300' : 'bg-gray-700 text-gray-400'
                    }">
                      ${integ.statusLabel}
                    </span>
                  </div>
                  <div class="font-mono text-[11px] text-gray-400">${integ.protocol} • ${integ.endpoint}</div>
                  <p class="text-gray-300 text-[11px] mt-1">${integ.description}</p>
                </div>
                <div class="text-right shrink-0">
                  <span class="text-emerald-400 font-mono text-[11px]">Задержка: ${integ.pingMs} ms</span>
                </div>
              </div>
            `).join('')}
          </div>
        </div>
      </div>
    `;
  }

  // =========================================================================
  // MODALS & ACTIONS (CRUD, ASSIGN, DETAILS, EXPORT)
  // =========================================================================
  window.openIncidentDetails = function (id) {
    const inc = state.db.incidents.find(i => i.id === id);
    if (!inc) return;

    const modal = document.getElementById('global-modal');
    const content = document.getElementById('modal-content');
    if (!modal || !content) return;

    content.innerHTML = `
      <div class="p-6 space-y-5 text-xs text-gray-200">
        <!-- Modal Header -->
        <div class="flex items-start justify-between border-b border-gray-700 pb-3">
          <div>
            <div class="flex items-center gap-2">
              <span class="font-mono font-bold text-base text-blue-400">${inc.id}</span>
              <span class="px-2 py-0.5 rounded text-[10px] font-bold ${getSeverityBadgeClass(inc.severity)}">${inc.severityLabel}</span>
              <span class="px-2 py-0.5 rounded text-[10px] font-bold ${getStatusBadgeClass(inc.status)}">${inc.statusLabel}</span>
            </div>
            <h2 class="text-base font-bold text-white mt-1">${inc.title}</h2>
          </div>
          <button onclick="closeModal()" class="text-gray-400 hover:text-white font-bold text-base">✕</button>
        </div>

        <!-- Details Grid -->
        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div class="space-y-2">
            <div><span class="text-gray-400">Категория:</span> <strong class="text-white">${inc.categoryLabel}</strong></div>
            <div><span class="text-gray-400">Район:</span> <strong class="text-white">${inc.district}</strong></div>
            <div><span class="text-gray-400">Адрес:</span> <strong class="text-white">${inc.address}</strong></div>
            <div><span class="text-gray-400">Координаты:</span> <strong class="font-mono text-gray-300">${inc.coords.join(', ')}</strong></div>
            <div><span class="text-gray-400">Источник фиксации:</span> <strong class="text-white">${inc.source}</strong></div>
          </div>

          <div class="space-y-2 bg-gray-900/60 p-3 rounded-lg border border-gray-800">
            <div><span class="text-gray-400">Назначенная служба:</span> <strong class="text-emerald-400">${inc.assignedUnitName || 'Не назначена'}</strong></div>
            <div><span class="text-gray-400">Ответственный диспетчер:</span> <strong class="text-white">${inc.responsibleUserName || 'Бакирова А. (112)'}</strong></div>
            <div><span class="text-gray-400">Время регистрации:</span> <span class="font-mono">${new Date(inc.createdAt).toLocaleString('ru-RU')}</span></div>
            <div><span class="text-gray-400">Реакция:</span> <strong class="text-emerald-400">${inc.reactionTimeMinutes ? inc.reactionTimeMinutes + ' мин' : 'В процессе'}</strong></div>
          </div>
        </div>

        <!-- Description -->
        <div class="bg-gray-900/40 p-3 rounded-lg border border-gray-800">
          <div class="text-gray-400 mb-1 font-semibold">Описание ситуации:</div>
          <p class="text-gray-200 leading-relaxed">${inc.description}</p>
        </div>

        <!-- Status Change Workflow -->
        <div class="p-3 bg-gray-900/70 border border-gray-800 rounded-lg flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-2">
            <span class="font-bold text-white">Сменить статус:</span>
            <select id="modal-status-select" class="bg-gray-800 border border-gray-700 rounded px-2.5 py-1 text-white">
              <option value="new" ${inc.status === 'new' ? 'selected' : ''}>Новое</option>
              <option value="confirmed" ${inc.status === 'confirmed' ? 'selected' : ''}>Подтверждено</option>
              <option value="assigned" ${inc.status === 'assigned' ? 'selected' : ''}>Назначена служба</option>
              <option value="in_progress" ${inc.status === 'in_progress' ? 'selected' : ''}>В работе</option>
              <option value="checking" ${inc.status === 'checking' ? 'selected' : ''}>Ожидает проверки</option>
              <option value="resolved" ${inc.status === 'resolved' ? 'selected' : ''}>Решено</option>
              <option value="closed" ${inc.status === 'closed' ? 'selected' : ''}>Закрыто</option>
            </select>
            <button onclick="applyStatusChange('${inc.id}')" class="px-3 py-1 bg-blue-600 hover:bg-blue-500 text-white rounded font-bold">
              Обновить
            </button>
          </div>

          <button onclick="assignServiceModal('${inc.id}')" class="px-3 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded font-bold">
            🚑 Назначить/Сменить службу
          </button>
        </div>

        <!-- Comments Stream -->
        <div class="space-y-2">
          <div class="font-bold text-white">Внутренний журнал и комментарии диспетчеров:</div>
          <div class="max-h-36 overflow-y-auto space-y-2 pr-1">
            ${inc.comments.map(c => `
              <div class="p-2 bg-gray-900 rounded border border-gray-800 text-[11px]">
                <div class="flex justify-between font-semibold text-blue-400 mb-0.5">
                  <span>${c.author}</span>
                  <span class="text-gray-500 font-mono">${new Date(c.timestamp).toLocaleTimeString('ru-RU')}</span>
                </div>
                <div class="text-gray-200">${c.text}</div>
              </div>
            `).join('')}
          </div>
          <div class="flex gap-2 mt-2">
            <input type="text" id="new-comment-input" placeholder="Добавить комментарий диспетчера..." class="flex-1 bg-gray-900 border border-gray-700 rounded px-3 py-1.5 text-white outline-none">
            <button onclick="addCommentToIncident('${inc.id}')" class="px-3 py-1.5 bg-gray-700 hover:bg-gray-600 text-white rounded font-semibold">
              Добавить
            </button>
          </div>
        </div>
      </div>
    `;
    modal.classList.remove('hidden');
  };

  window.applyStatusChange = function (id) {
    const select = document.getElementById('modal-status-select');
    if (!select) return;
    const newStatus = select.value;
    const statusLabels = {
      new: 'Новое',
      confirmed: 'Подтверждено',
      assigned: 'Назначена служба',
      in_progress: 'В работе',
      checking: 'Ожидает проверки',
      resolved: 'Решено',
      closed: 'Закрыто'
    };

    const inc = state.db.incidents.find(i => i.id === id);
    if (inc) {
      inc.status = newStatus;
      inc.statusLabel = statusLabels[newStatus] || newStatus;
      inc.history.push({
        status: newStatus,
        statusLabel: inc.statusLabel,
        changedBy: state.currentUser.name,
        timestamp: new Date().toISOString(),
        comment: `Статус изменен на «${inc.statusLabel}»`
      });

      // Audit log
      state.db.auditLogs.unshift({
        id: `log-${Date.now()}`,
        timestamp: new Date().toISOString(),
        userName: state.currentUser.name,
        role: state.currentRole,
        action: 'UPDATE_STATUS',
        target: `Инцидент ${inc.id}`,
        details: `Статус изменен на: ${inc.statusLabel}`
      });

      saveDatabase();
      closeModal();
      renderActiveView();
      showToast(`Инцидент ${id}: статус обновлен на «${inc.statusLabel}»`, 'success');
    }
  };

  window.addCommentToIncident = function (id) {
    const input = document.getElementById('new-comment-input');
    if (!input || !input.value.trim()) return;
    const text = input.value.trim();

    const inc = state.db.incidents.find(i => i.id === id);
    if (inc) {
      inc.comments.push({
        id: `c-${Date.now()}`,
        author: `${state.currentUser.name} (${state.currentUser.roleLabel})`,
        text,
        timestamp: new Date().toISOString()
      });
      saveDatabase();
      openIncidentDetails(id);
      showToast('Комментарий добавлен', 'info');
    }
  };

  window.assignServiceModal = function (incidentId) {
    const inc = state.db.incidents.find(i => i.id === incidentId);
    if (!inc) return;

    const modal = document.getElementById('global-modal');
    const content = document.getElementById('modal-content');
    if (!modal || !content) return;

    content.innerHTML = `
      <div class="p-6 space-y-4 text-xs text-gray-200">
        <div class="flex items-center justify-between border-b border-gray-700 pb-3">
          <h2 class="text-base font-bold text-white">Назначить оперативную службу на вызов</h2>
          <button onclick="closeModal()" class="text-gray-400 hover:text-white font-bold text-base">✕</button>
        </div>
        <div>Инцидент: <strong class="text-white font-mono">${inc.id}</strong> — ${inc.title}</div>

        <div class="space-y-2 mt-4">
          <div class="font-bold text-gray-400 mb-2">Выберите дежурный расчет / экипаж:</div>
          ${state.db.emergencyUnits.map(unit => `
            <div class="p-3 bg-gray-900 border border-gray-800 rounded-lg flex items-center justify-between hover:border-blue-500 transition cursor-pointer" onclick="executeAssignUnit('${inc.id}', '${unit.id}')">
              <div>
                <div class="font-bold text-white">${unit.name}</div>
                <div class="text-[11px] text-gray-400">${unit.serviceLabel} • Район: ${unit.district} • Авто: ${unit.vehicleNumber}</div>
              </div>
              <button class="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded text-xs font-bold">
                Направить экипаж
              </button>
            </div>
          `).join('')}
        </div>
      </div>
    `;
    modal.classList.remove('hidden');
  };

  window.executeAssignUnit = function (incidentId, unitId) {
    const inc = state.db.incidents.find(i => i.id === incidentId);
    const unit = state.db.emergencyUnits.find(u => u.id === unitId);
    if (!inc || !unit) return;

    inc.assignedUnitId = unit.id;
    inc.assignedUnitName = unit.name;
    inc.status = 'assigned';
    inc.statusLabel = 'Назначена служба';
    inc.updatedAt = new Date().toISOString();

    unit.assignedIncidentId = inc.id;
    unit.status = 'en_route';
    unit.dispatchedAt = new Date().toISOString();

    state.db.auditLogs.unshift({
      id: `log-${Date.now()}`,
      timestamp: new Date().toISOString(),
      userName: state.currentUser.name,
      role: state.currentRole,
      action: 'ASSIGN_UNIT',
      target: `Инцидент ${inc.id}`,
      details: `Направлен: ${unit.name} (${unit.vehicleNumber})`
    });

    playAlertSound('warning');
    saveDatabase();
    closeModal();
    renderActiveView();
    showToast(`Экипаж «${unit.name}» направлен на инцидент ${inc.id}! Маршрут отображен на карте.`, 'success');
  };

  window.openCreateIncidentModal = function () {
    const modal = document.getElementById('global-modal');
    const content = document.getElementById('modal-content');
    if (!modal || !content) return;

    content.innerHTML = `
      <div class="p-6 space-y-4 text-xs text-gray-200">
        <div class="flex items-center justify-between border-b border-gray-700 pb-3">
          <h2 class="text-base font-bold text-white flex items-center gap-2">
            <span>🚨</span> Регистрация происшествия диспетчером
          </h2>
          <button onclick="closeModal()" class="text-gray-400 hover:text-white font-bold text-base">✕</button>
        </div>

        <form onsubmit="handleCreateIncidentSubmit(event)" class="space-y-4">
          <div>
            <label class="block text-gray-400 mb-1 font-semibold">Название инцидента</label>
            <input type="text" id="new-inc-title" required placeholder="Например: Пожар в жилом секторе / ДТП на перекрестке" class="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-white outline-none">
          </div>

          <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label class="block text-gray-400 mb-1 font-semibold">Категория</label>
              <select id="new-inc-category" required class="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-white outline-none">
                <option value="fire">Пожар и задымление</option>
                <option value="traffic">ДТП и дорожные препятствия</option>
                <option value="flooding">Затопление / Водопровод</option>
                <option value="lighting">Проблема с освещением</option>
                <option value="infrastructure">Неисправность инфраструктуры</option>
                <option value="emergency">Подозрение на ЧС</option>
                <option value="ecology">Экологическая проблема</option>
                <option value="citizen">Обращение гражданина</option>
              </select>
            </div>

            <div>
              <label class="block text-gray-400 mb-1 font-semibold">Приоритет (Серьезность)</label>
              <select id="new-inc-severity" required class="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-white outline-none">
                <option value="critical">Критический (Угроза жизни / Крупный пожар)</option>
                <option value="high">Высокий</option>
                <option value="medium" selected>Средний</option>
                <option value="low">Низкий</option>
              </select>
            </div>
          </div>

          <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label class="block text-gray-400 mb-1 font-semibold">Район города</label>
              <select id="new-inc-district" required class="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-white outline-none">
                <option value="Первомайский">Первомайский</option>
                <option value="Ленинский">Ленинский</option>
                <option value="Свердловский">Свердловский</option>
                <option value="Октябрьский">Октябрьский</option>
              </select>
            </div>

            <div>
              <label class="block text-gray-400 mb-1 font-semibold">Адрес происшествия</label>
              <input type="text" id="new-inc-address" required placeholder="ул. Ибраимова / пр. Чуй" class="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-white outline-none">
            </div>
          </div>

          <div>
            <label class="block text-gray-400 mb-1 font-semibold">Подробное описание ситуации</label>
            <textarea id="new-inc-desc" rows="3" required placeholder="Опишите обстоятельства, источник сообщения, очевидцев..." class="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-white outline-none"></textarea>
          </div>

          <button type="submit" class="w-full py-2.5 bg-red-600 hover:bg-red-500 text-white rounded-lg font-bold text-sm shadow transition">
            Создать инцидент и оповестить службы
          </button>
        </form>
      </div>
    `;
    modal.classList.remove('hidden');
  };

  window.handleCreateIncidentSubmit = function (e) {
    e.preventDefault();
    const title = document.getElementById('new-inc-title').value;
    const cat = document.getElementById('new-inc-category').value;
    const sev = document.getElementById('new-inc-severity').value;
    const dist = document.getElementById('new-inc-district').value;
    const addr = document.getElementById('new-inc-address').value;
    const desc = document.getElementById('new-inc-desc').value;

    const catLabels = {
      fire: 'Пожар и задымление',
      traffic: 'ДТП и дорожные препятствия',
      flooding: 'Затопление / Водопровод',
      lighting: 'Проблема с освещением',
      infrastructure: 'Неисправность инфраструктуры',
      emergency: 'Подозрение на ЧС',
      ecology: 'Экологическая проблема',
      citizen: 'Обращение гражданина'
    };

    const sevLabels = {
      critical: 'Критический',
      high: 'Высокий',
      medium: 'Средний',
      low: 'Низкий'
    };

    const rnd = Math.floor(1000 + Math.random() * 9000);
    const id = `INC-2026-${rnd}`;
    const now = new Date().toISOString();

    const newInc = {
      id,
      title,
      description: desc,
      category: cat,
      categoryLabel: catLabels[cat] || cat,
      severity: sev,
      severityLabel: sevLabels[sev] || sev,
      status: 'new',
      statusLabel: 'Новое',
      district: dist,
      address: addr,
      coords: [42.8746 + (Math.random() - 0.5) * 0.04, 74.5698 + (Math.random() - 0.5) * 0.04],
      source: 'Ручная регистрация диспетчером',
      reporterName: state.currentUser.name,
      reporterPhone: '—',
      assignedUnitId: null,
      assignedUnitName: null,
      responsibleUserId: state.currentUser.id,
      responsibleUserName: state.currentUser.name,
      createdAt: now,
      updatedAt: now,
      reactionTimeMinutes: null,
      resolvedAt: null,
      comments: [
        {
          id: `c-${Date.now()}`,
          author: state.currentUser.name,
          text: 'Первичная карточка создана дежурным диспетчером',
          timestamp: now
        }
      ],
      history: [
        {
          status: 'new',
          statusLabel: 'Новое',
          changedBy: state.currentUser.name,
          timestamp: now,
          comment: 'Создание инцидента'
        }
      ]
    };

    state.db.incidents.unshift(newInc);

    // Audit log
    state.db.auditLogs.unshift({
      id: `log-${Date.now()}`,
      timestamp: now,
      userName: state.currentUser.name,
      role: state.currentRole,
      action: 'CREATE_INCIDENT',
      target: `Инцидент ${id}`,
      details: title
    });

    if (sev === 'critical' || sev === 'high') {
      playAlertSound('critical');
      state.db.notifications.unshift({
        id: `notif-${Date.now()}`,
        title: `КРИТИЧЕСКИЙ ИНЦИДЕНТ: ${title}`,
        message: `${addr} (${dist})`,
        severity: sev,
        timestamp: now,
        read: false,
        linkModule: 'incidents',
        linkId: id
      });
    }

    saveDatabase();
    closeModal();
    renderTopBar();
    renderNav();
    renderActiveView();
    showToast(`Инцидент ${id} успешно зарегистрирован!`, 'success');
  };

  window.openCameraModal = function (cameraId) {
    const cam = state.db.cameras.find(c => c.id === cameraId);
    if (!cam) return;

    const modal = document.getElementById('global-modal');
    const content = document.getElementById('modal-content');
    if (!modal || !content) return;

    content.innerHTML = `
      <div class="p-6 space-y-4 text-xs text-gray-200">
        <div class="flex items-center justify-between border-b border-gray-700 pb-3">
          <div>
            <div class="font-bold text-base text-white">${cam.name} (${cam.id})</div>
            <div class="text-gray-400">${cam.liveUrl ? cam.district + ' • Прямой эфир HLS' : cam.district + ' • ' + cam.resolution + ' • ' + cam.fps + ' FPS'}</div>
          </div>
          <button onclick="closeModal()" class="text-gray-400 hover:text-white font-bold text-base">✕</button>
        </div>

        <!-- Video Player Canvas -->
        <div class="relative bg-black w-full h-80 rounded-xl overflow-hidden flex items-center justify-center">
          ${cam.liveUrl ? `
            <video id="modal-video" class="w-full h-full object-contain bg-black" muted autoplay playsinline controls></video>
            <div id="live-msg-modal-video" class="absolute inset-0 bg-black/70 text-gray-200 text-xs text-center p-4 items-center justify-center flex pointer-events-none">Подключение к камере…</div>
            <div class="absolute top-3 left-3 px-2 py-0.5 rounded bg-red-600/90 text-white text-xs font-bold pointer-events-none">
              LIVE • ${cam.liveSource}
            </div>
          ` : `
          <canvas id="modal-cam-canvas" width="640" height="360" class="w-full h-full object-cover"></canvas>
          <div class="absolute top-3 left-3 px-2 py-0.5 rounded bg-black/80 font-mono text-emerald-400 text-xs">
            LIVE • ${cam.bitrate}
          </div>
          <div class="absolute top-3 right-3 px-2 py-0.5 rounded bg-amber-500 text-black text-xs font-bold">
            ДЕМОНСТРАЦИОННЫЙ ПОТОК
          </div>
          `}
          ${state.videoMaskEnabled ? `
            <div class="absolute inset-0 backdrop-blur-md bg-black/30 flex items-center justify-center pointer-events-none">
              <span class="px-3 py-1 bg-black/80 text-yellow-300 font-mono text-xs rounded border border-yellow-500/40">
                🛡️ МАСКИРОВАНИЕ ПРИВАТНОСТИ АКТИВНО
              </span>
            </div>
          ` : ''}
        </div>

        <div class="flex items-center justify-between pt-2">
          <div class="text-gray-400">
            ${cam.liveUrl
              ? `Источник: ${cam.liveSource} • <a href="${cam.sourcePage}" target="_blank" rel="noopener" class="text-blue-400 hover:underline">${cam.sourcePage.replace('https://', '')}</a>`
              : `Угол обзора: ${cam.fov}° • Прошивка: ${cam.firmware} • Аптайм: ${cam.uptime}`}
          </div>
          <button onclick="createIncidentFromCamera('${cam.id}')" class="px-4 py-2 bg-red-600 hover:bg-red-500 text-white rounded font-bold">
            Зафиксировать инцидент по камере
          </button>
        </div>
      </div>
    `;
    modal.classList.remove('hidden');

    setTimeout(() => {
      if (cam.liveUrl) startLiveStream('modal-video', cam.liveUrl);
      else startCameraCanvasSimulation('modal-cam-canvas');
    }, 100);
  };

  window.createIncidentFromCamera = function (cameraId) {
    const cam = state.db.cameras.find(c => c.id === cameraId);
    if (!cam) return;
    closeModal();
    openCreateIncidentModal();
    setTimeout(() => {
      const titleInput = document.getElementById('new-inc-title');
      const addrInput = document.getElementById('new-inc-address');
      const distSelect = document.getElementById('new-inc-district');
      if (titleInput) titleInput.value = `Инцидент зафиксирован камерой ${cam.id}`;
      if (addrInput) addrInput.value = cam.name;
      if (distSelect) distSelect.value = cam.district;
    }, 50);
  };

  window.exportIncidentsCSV = function () {
    const headers = ['ID', 'Title', 'Category', 'Severity', 'Status', 'District', 'Address', 'AssignedUnit', 'CreatedAt'];
    const rows = state.db.incidents.map(i => [
      i.id,
      `"${i.title.replace(/"/g, '""')}"`,
      `"${i.categoryLabel}"`,
      i.severityLabel,
      i.statusLabel,
      `"${i.district}"`,
      `"${i.address.replace(/"/g, '""')}"`,
      `"${i.assignedUnitName || ''}"`,
      i.createdAt
    ]);

    const csvContent = '\uFEFF' + [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `SmartCity_Incidents_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Список инцидентов успешно экспортирован в CSV (UTF-8)', 'success');
  };

  window.closeModal = function () {
    stopLiveStream('modal-video');
    const modal = document.getElementById('global-modal');
    if (modal) modal.classList.add('hidden');
  };

  // Helper styles for badges
  function getStatusBadgeClass(status) {
    switch (status) {
      case 'new': return 'bg-blue-500/20 text-blue-300 border border-blue-500/30';
      case 'confirmed': return 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30';
      case 'assigned': return 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/30';
      case 'in_progress': return 'bg-amber-500/20 text-amber-300 border border-amber-500/30';
      case 'checking': return 'bg-purple-500/20 text-purple-300 border border-purple-500/30';
      case 'resolved': return 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30';
      case 'closed': return 'bg-gray-700 text-gray-300';
      default: return 'bg-gray-700 text-gray-300';
    }
  }

  function getSeverityBadgeClass(severity) {
    switch (severity) {
      case 'critical': return 'bg-red-500/20 text-red-400 border border-red-500/40';
      case 'high': return 'bg-orange-500/20 text-orange-400 border border-orange-500/40';
      case 'medium': return 'bg-yellow-500/20 text-yellow-300 border border-yellow-500/40';
      case 'low': return 'bg-gray-700 text-gray-300';
      default: return 'bg-gray-700 text-gray-300';
    }
  }

  // Global events & keyboard shortcuts
  function initGlobalEvents() {
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeModal();
    });
  }

  // Initial Boot
  window.addEventListener('DOMContentLoaded', () => {
    loadDatabase();
  });

})();
