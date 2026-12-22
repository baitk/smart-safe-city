/* Кыргызтелеком — живые камеры в разделе «Видеонаблюдение».
   Работает поверх app.js: следит за #main-content и вставляет блок над сеткой камер.
   Чтобы добавить камеру, допишите объект в KT_CAMERAS. */
(function () {
  const KT_CAMERAS = [
    {
      id: 'camera25',
      name: 'Кыргызтелеком — камера 25',
      url: 'https://stream.kt.kg:5443/live/camera25.m3u8',
    },
  ];
  const SOURCE_PAGE = 'https://online.kt.kg';
  const RETRY_MS = 10000;
  const players = [];

  function injectStyles() {
    if (document.getElementById('kt-live-styles')) return;
    const s = document.createElement('style');
    s.id = 'kt-live-styles';
    s.textContent = `
      #kt-live-block { margin-bottom: 1rem; }
      #kt-live-block .kt-head { display:flex; align-items:center; justify-content:space-between; gap:.75rem; margin-bottom:.75rem; flex-wrap:wrap; }
      #kt-live-block .kt-title { font-weight:700; font-size:1rem; }
      #kt-live-block .kt-sub { font-size:.75rem; opacity:.65; }
      #kt-live-block .kt-grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(320px,1fr)); gap:1rem; }
      #kt-live-block .kt-card { border:1px solid rgba(128,128,128,.3); background:rgba(128,128,128,.07); border-radius:.75rem; overflow:hidden; }
      #kt-live-block .kt-card-head { display:flex; align-items:center; gap:.5rem; padding:.6rem .8rem; font-weight:600; font-size:.9rem; }
      #kt-live-block .kt-dot { width:.6rem; height:.6rem; border-radius:50%; background:#f59e0b; flex:none; }
      #kt-live-block .kt-dot.live { background:#10b981; }
      #kt-live-block .kt-dot.off { background:#ef4444; }
      #kt-live-block .kt-stage { position:relative; aspect-ratio:16/9; background:#000; }
      #kt-live-block video { width:100%; height:100%; object-fit:contain; display:block; background:#000; }
      #kt-live-block .kt-badge { position:absolute; left:.5rem; top:.5rem; padding:.15rem .5rem; border-radius:.3rem; background:rgba(220,38,38,.9); color:#fff; font-size:.7rem; font-weight:700; }
      #kt-live-block .kt-msg { position:absolute; inset:0; display:none; align-items:center; justify-content:center; text-align:center; padding:1rem; color:#e5e7eb; background:rgba(0,0,0,.75); font-size:.85rem; }
      #kt-live-block .kt-msg.show { display:flex; }
      #kt-live-block .kt-foot { display:flex; align-items:center; justify-content:space-between; gap:.5rem; padding:.6rem .8rem; font-size:.75rem; }
      #kt-live-block .kt-btn { padding:.35rem .7rem; border-radius:.5rem; border:1px solid rgba(128,128,128,.35); background:rgba(128,128,128,.12); font-weight:600; font-size:.75rem; cursor:pointer; color:inherit; text-decoration:none; }
      #kt-live-block .kt-btn:hover { background:rgba(128,128,128,.25); }
    `;
    document.head.appendChild(s);
  }

  function destroyPlayers() {
    while (players.length) {
      const p = players.pop();
      clearTimeout(p.timer);
      try { p.hls && p.hls.destroy(); } catch (e) {}
    }
  }

  function startPlayer(cam, video, dot, msg) {
    const state = { hls: null, timer: null };
    players.push(state);

    const setStatus = (st, text) => {
      dot.className = 'kt-dot' + (st ? ' ' + st : '');
      msg.textContent = text || '';
      msg.classList.toggle('show', !!text);
    };

    function connect() {
      clearTimeout(state.timer);
      setStatus('', 'Подключение к камере…');
      if (window.Hls && window.Hls.isSupported()) {
        if (state.hls) { try { state.hls.destroy(); } catch (e) {} }
        const hls = new window.Hls({ lowLatencyMode: true, liveSyncDurationCount: 3 });
        state.hls = hls;
        hls.loadSource(cam.url);
        hls.attachMedia(video);
        hls.on(window.Hls.Events.ERROR, (_, data) => {
          if (data.fatal) {
            setStatus('off', 'Нет сигнала. Повторное подключение через 10 с…');
            try { hls.destroy(); } catch (e) {}
            state.hls = null;
            state.timer = setTimeout(connect, RETRY_MS);
          }
        });
      } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = cam.url;
        video.onerror = () => {
          setStatus('off', 'Нет сигнала. Повторное подключение через 10 с…');
          state.timer = setTimeout(connect, RETRY_MS);
        };
      } else {
        setStatus('off', 'Браузер не поддерживает HLS-видео');
        return;
      }
      video.play().catch(() => {});
    }

    video.addEventListener('playing', () => setStatus('live', ''));
    video.addEventListener('waiting', () => dot.className = 'kt-dot');
    connect();
  }

  function buildBlock() {
    const block = document.createElement('section');
    block.id = 'kt-live-block';
    block.innerHTML = `
      <div class="kt-head">
        <div>
          <div class="kt-title">Кыргызтелеком — прямой эфир</div>
          <div class="kt-sub">Реальные камеры оператора, камер: ${KT_CAMERAS.length}</div>
        </div>
        <a class="kt-btn" href="${SOURCE_PAGE}" target="_blank" rel="noopener">Все камеры на online.kt.kg</a>
      </div>
      <div class="kt-grid"></div>`;
    const grid = block.querySelector('.kt-grid');

    KT_CAMERAS.forEach((cam) => {
      const card = document.createElement('div');
      card.className = 'kt-card';
      card.innerHTML = `
        <div class="kt-card-head"><span class="kt-dot"></span><span></span></div>
        <div class="kt-stage">
          <video muted autoplay playsinline></video>
          <span class="kt-badge">LIVE • Кыргызтелеком</span>
          <div class="kt-msg"></div>
        </div>
        <div class="kt-foot">
          <span style="opacity:.65">${cam.id.toUpperCase()}</span>
          <button class="kt-btn" type="button">Развернуть</button>
        </div>`;
      card.querySelector('.kt-card-head span:last-child').textContent = cam.name;
      const video = card.querySelector('video');
      const stage = card.querySelector('.kt-stage');
      card.querySelector('button').addEventListener('click', () => {
        (stage.requestFullscreen || stage.webkitRequestFullscreen || function () {}).call(stage);
      });
      grid.appendChild(card);
      startPlayer(cam, video, card.querySelector('.kt-dot'), card.querySelector('.kt-msg'));
    });
    return block;
  }

  function sync() {
    const main = document.getElementById('main-content');
    if (!main) return;
    const present = document.getElementById('kt-live-block');
    const isVideoView = main.textContent.includes('Центр видеонаблюдения');

    if (!isVideoView) {
      if (present) { destroyPlayers(); present.remove(); }
      return;
    }
    if (present) return;

    // Находим сетку демо-камер: поднимаемся от ID камеры до контейнера с несколькими карточками
    let anchor = null;
    const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      if (walker.currentNode.nodeValue.includes('CAM-')) {
        let el = walker.currentNode.parentElement;
        while (el && el.parentElement && el.parentElement !== main && el.parentElement.children.length < 4) el = el.parentElement;
        if (el && el.parentElement) anchor = el.parentElement;
        break;
      }
    }
    injectStyles();
    const block = buildBlock();
    if (anchor && anchor.parentElement) anchor.parentElement.insertBefore(block, anchor);
    else main.prepend(block);
  }

  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; sync(); });
  }).observe(document.body, { childList: true, subtree: true });
  sync();
})();
