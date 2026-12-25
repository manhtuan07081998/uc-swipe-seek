// ==UserScript==
// @name         Vuốt tua video kiểu UC
// @namespace    tuan.uc.seek
// @version      2.4
// @homepageURL  https://github.com/manhtuan07081998/uc-swipe-seek
// @updateURL    https://raw.githubusercontent.com/manhtuan07081998/uc-swipe-seek/main/uc-swipe-seek.user.js
// @downloadURL  https://raw.githubusercontent.com/manhtuan07081998/uc-swipe-seek/main/uc-swipe-seek.user.js
// @description  Nút dừng/phát trên video; nhấn giữ chạy nhanh; vuốt ngang để tua; vuốt dọc nửa trái chỉnh sáng, nửa phải chỉnh âm lượng
// @match        *://*/*
// @run-at       document-start
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// ==/UserScript==
(function () {
  'use strict';
  // Các số này chỉnh trong menu Violentmonkey > "Cài đặt tốc độ tua", không cần sửa code
  const FIELDS = [
    ['slow', 'Tua chậm: vuốt hết bề ngang được (giây)', 60, 1, 36000],
    ['step', 'Tua nhanh: mỗi nấc bằng (% độ dài video)', 10, 1, 50],
    ['notch', 'Tua nhanh: mỗi nấc cần kéo (% bề ngang màn hình)', 10, 3, 50],
    ['half', 'Vuốt nửa màn hình trong bao nhiêu giây là "nhanh"', 0.5, 0.1, 3],
    ['rate', 'Nhấn giữ video: tốc độ phát (lần)', 2, 1.25, 4],
    ['guard', 'Chạm nhầm vào video không làm dừng, chỉ nút ⏸ mới dừng (1 = bật, 0 = tắt)', 1, 0, 1],
    ['dbl', 'Chạm 2 lần vào video để dừng/phát (1 = bật, 0 = tắt)', 0, 0, 1],
  ];
  function cfg() {
    const c = {};
    for (const [key, , def, lo, hi] of FIELDS) {
      const n = Number(GM_getValue(key, def));
      c[key] = isFinite(n) ? Math.min(hi, Math.max(lo, n)) : def;
    }
    return c;
  }

  const THRESHOLD = 12;     // px, tránh nhầm với chạm
  const EDGE = 24;          // px, chừa mép cho cử chỉ Back của Android

  let g = null, box = null, panel = null;

  function closePanel() { if (panel) panel.remove(); panel = null; }

  function openPanel() {
    closePanel();
    panel = document.createElement('div');
    panel.id = 'uc-seek-panel';
    panel.style.cssText = 'position:fixed;left:0;top:0;right:0;bottom:0;z-index:2147483647';
    const root = panel.attachShadow({ mode: 'open' });
    const el = (tag, css, text, parent) => {
      const n = document.createElement(tag);
      n.style.cssText = css;
      if (text) n.textContent = text;
      parent.appendChild(n);
      return n;
    };
    const back = el('div', 'position:absolute;left:0;top:0;right:0;bottom:0;overflow:auto;background:rgba(0,0,0,.7);' +
      'font:16px sans-serif;text-align:left', '', root);
    const card = el('div', 'max-width:420px;margin:16px auto;padding:16px;background:#fff;color:#111;border-radius:12px', '', back);
    el('div', 'font-weight:700;font-size:18px', 'Cài đặt tốc độ tua', card);
    el('div', 'margin:4px 0 10px;color:#060;font-size:14px', 'Gõ số là tự lưu, xong bấm Đóng', card);
    const row = el('div', 'display:flex;gap:8px', '', card); // nút ở trên cùng để bàn phím không che
    const btn = (id, text, fn) => {
      const b = el('button', 'flex:1;font-size:16px;padding:10px;border:0;border-radius:8px;background:#ddd;color:#111', text, row);
      b.id = id;
      b.addEventListener('click', fn);
    };
    const inputs = {}, now = cfg();
    const save = key => {
      const n = Number(inputs[key].value.replace(',', '.'));
      if (inputs[key].value && n >= 0 && isFinite(n)) GM_setValue(key, n);
    };
    btn('close', 'Đóng', closePanel);
    btn('reset', 'Mặc định', () => { for (const [key, , def] of FIELDS) { inputs[key].value = def; save(key); } });
    for (const [key, label, , lo, hi] of FIELDS) {
      el('div', 'margin:10px 0 4px', label + ' [' + lo + ' – ' + hi + ']', card);
      const i = el('input', 'width:100%;box-sizing:border-box;font-size:18px;padding:8px;' +
        'border:1px solid #888;border-radius:6px;background:#fff;color:#111', '', card);
      // ô chữ + bàn phím số: ô type=number trên điện thoại hay nuốt số và dấu phẩy
      i.type = 'text'; i.inputMode = 'decimal'; i.value = now[key];
      inputs[key] = i;
      i.addEventListener('input', () => save(key));
      i.addEventListener('change', () => { i.value = cfg()[key]; }); // hiện đúng số đang dùng
    }
    // không cho trình phát của trang nhận cú chạm trong bảng
    for (const type of ['click', 'dblclick', 'touchstart', 'touchend']) panel.addEventListener(type, e => e.stopPropagation());
    // nếu chính thẻ <video> đang fullscreen thì phải thoát ra mới hiện được bảng
    if (document.fullscreenElement && document.fullscreenElement.tagName === 'VIDEO') document.exitFullscreen();
    host().appendChild(panel);
  }

  // Nhiều trang phim bắt phím số làm phím tắt: chặn lại khi đang gõ trong bảng cài đặt
  for (const type of ['keydown', 'keypress', 'keyup']) {
    addEventListener(type, e => {
      if (!panel || e.target !== panel) return;
      e.stopImmediatePropagation();
      const i = e.composedPath()[0];
      if (type === 'keydown' && e.key === 'Enter' && i.blur) i.blur(); // Enter thì cất bàn phím
    }, true);
  }

  if (window.self === window.top) GM_registerMenuCommand('Cài đặt tốc độ tua', openPanel);

  const fmt = s => {
    s = Math.max(0, Math.floor(s));
    const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60;
    const p = n => String(n).padStart(2, '0');
    return (h ? h + ':' : '') + p(m) + ':' + p(x);
  };

  function videoAt(x, y) {
    for (const v of document.querySelectorAll('video')) {
      const r = v.getBoundingClientRect();
      if (r.width && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return v;
    }
    return null;
  }

  // Chỉ bật khi đang xem lớn, để không phá thao tác cuộn trang
  function isBig(v) {
    if (document.fullscreenElement || document.webkitFullscreenElement) return true;
    return innerWidth > innerHeight && v.getBoundingClientRect().width >= innerWidth * 0.9;
  }

  // nơi gắn lớp phủ: khi fullscreen chỉ phần tử con của khung fullscreen mới hiện
  function host() {
    const f = document.fullscreenElement;
    return f && f.tagName !== 'VIDEO' && f.tagName !== 'IFRAME' ? f : document.documentElement;
  }

  // đang xem toàn màn hình (kể cả trình phát nằm trong iframe được phóng to)
  const isFull = () => !!document.fullscreenElement ||
    (window.self !== window.top && innerWidth >= screen.width * 0.9 && innerHeight >= screen.height * 0.7);

  // Chống dừng nhầm: video đang phát, người dùng chỉ chạm vào video mà nó dừng ngay thì cho chạy tiếp
  let ownPause = 0, tapV = null, tapT = 0;
  const mine = () => { ownPause = Date.now(); };
  addEventListener('pause', e => {
    const v = e.target;
    if (v !== tapV || v.ended || Date.now() - tapT > 800 || Date.now() - ownPause < 1000) return;
    tapV = null;
    v.play().catch(() => {});
  }, true);

  let gear = null, pbtn = null, gearTimer = 0, curV = null;
  const hideGear = () => { if (gear) gear.remove(); if (pbtn && !(curV && curV.paused)) pbtn.remove(); };

  function mkBtn(id, onTap) {
    const b = document.createElement('button');
    b.id = id;
    b.style.cssText = 'position:fixed;z-index:2147483647;width:44px;height:44px;margin:0;padding:0;border:0;' +
      'border-radius:22px;background:rgba(0,0,0,.55);color:#fff;font:22px/44px sans-serif';
    b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); onTap(); });
    return b;
  }

  function syncPause() { if (pbtn && curV) pbtn.textContent = curV.paused ? '▶' : '⏸'; }

  function showGear(v) {
    curV = v;
    if (!gear) gear = mkBtn('uc-seek-gear', () => { hideGear(); openPanel(); });
    gear.textContent = '⚙';
    if (!pbtn) pbtn = mkBtn('uc-seek-pause', () => {
      mine();
      if (curV.paused) curV.play().catch(() => {}); else curV.pause();
      setTimeout(syncPause, 50);
      clearTimeout(gearTimer);
      gearTimer = setTimeout(hideGear, 3000);
    });
    const r = v.getBoundingClientRect(); // đặt ở mép trái, tránh các nút của trình phát
    const left = Math.max(0, r.left) + 8 + 'px', top = Math.max(0, r.top + r.height * 0.28 - 22);
    const place = (b, y) => { b.style.left = left; b.style.top = y + 'px'; host().appendChild(b); };
    syncPause();
    place(pbtn, top);
    if (document.fullscreenElement !== v) place(gear, top + 52);
    clearTimeout(gearTimer);
    gearTimer = setTimeout(hideGear, 3000);
  }
  addEventListener('scroll', hideGear, true);

  function show(text) {
    const parent = host();
    if (!box) {
      box = document.createElement('div');
      box.id = 'uc-seek-box';
      box.style.cssText = 'position:fixed;left:50%;top:40%;transform:translate(-50%,-50%);' +
        'background:rgba(0,0,0,.75);color:#fff;font:600 18px sans-serif;padding:10px 18px;' +
        'border-radius:10px;z-index:2147483647;pointer-events:none;white-space:nowrap;text-align:center';
    }
    if (box.parentNode !== parent) parent.appendChild(box);
    box.textContent = text;
    box.style.display = 'block';
  }

  const hide = () => { if (box) box.style.display = 'none'; };

  let holdTimer = 0;

  // kết thúc / huỷ cử chỉ, trả lại tốc độ phát nếu đang nhấn giữ
  function drop() {
    clearTimeout(holdTimer);
    if (g && g.mode === 'hold') g.v.playbackRate = g.rate;
    g = null;
    hide();
  }

  function hold() {
    if (!g || g.active || g.v.paused) return;
    g.mode = 'hold';
    g.active = true;
    g.rate = g.v.playbackRate;
    g.v.playbackRate = g.c.rate;
    show('⏩ ' + g.c.rate + 'x');
  }

  // nhấn giữ trên video thì không hiện menu của Firefox
  addEventListener('contextmenu', e => { if (g) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);

  // pointerdown đến trước touchstart: đánh dấu sớm cho các trình phát dừng ngay lúc chạm xuống
  addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' || e.target === gear || e.target === pbtn || !cfg().guard) return;
    const v = videoAt(e.clientX, e.clientY);
    if (v && !v.paused && v.getBoundingClientRect().width >= innerWidth * 0.5) { tapV = v; tapT = Date.now(); }
  }, { capture: true, passive: true });

  addEventListener('touchstart', e => {
    drop();
    if (e.target === gear || e.target === pbtn) return;
    if (panel || e.touches.length !== 1) return;
    const t = e.touches[0];
    if (t.clientX < EDGE || t.clientX > innerWidth - EDGE || t.clientY < EDGE) return;
    const v = videoAt(t.clientX, t.clientY);
    // bỏ qua video nhỏ (ảnh xem trước, quảng cáo góc màn hình)
    if (!v || v.getBoundingClientRect().width < innerWidth * 0.5) return;
    showGear(v);
    g = { v, big: isBig(v), paused: v.paused, c: cfg(), x: t.clientX, y: t.clientY, start: v.currentTime, target: v.currentTime, active: false,
          lx: t.clientX, lt: e.timeStamp, speed: null, t0: e.timeStamp, dx: 0, n: 0, fast: false,
          mode: null, vol: v.muted ? 0 : v.volume, bright: Number(v.dataset.ucBright || 1) };
    holdTimer = setTimeout(hold, 500);
    if (g.c.guard && !g.paused) { tapV = v; tapT = Date.now(); } // trình phát có thể dừng ngay lúc chạm xuống
  }, { capture: true, passive: true });

  addEventListener('touchmove', e => {
    if (!g) return;
    if (e.touches.length !== 1) { drop(); return; }
    const dx = e.touches[0].clientX - g.x, dy = e.touches[0].clientY - g.y;
    if (!g.active) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < THRESHOLD) {
        // giữ cử chỉ ngang lại sớm, kẻo trình duyệt coi là cuộn trang
        if (Math.abs(dx) > Math.abs(dy) * 1.5 && e.cancelable) e.preventDefault();
        return;
      }
      clearTimeout(holdTimer);
      if (Math.abs(dx) > Math.abs(dy)) {
        if (!isFinite(g.v.duration)) { drop(); return; } // livestream không tua
        g.mode = 'seek';
      } else {
        // vuốt dọc chỉ khi toàn màn hình, để không phá cuộn trang
        if (!isFull()) { drop(); return; }
        g.mode = g.x < innerWidth / 2 ? 'bright' : 'vol';
      }
      g.active = true;
    }
    e.preventDefault();
    e.stopImmediatePropagation();
    if (g.mode === 'hold') return;
    if (g.mode !== 'seek') {
      const delta = -dy / innerHeight * 1.2; // vuốt lên là tăng
      if (g.mode === 'vol') {
        const vol = Math.min(1, Math.max(0, g.vol + delta));
        g.v.muted = vol === 0;
        g.v.volume = vol;
        show('🔊 Âm lượng ' + Math.round(vol * 100) + '%');
      } else {
        const b = Math.min(1, Math.max(0.2, g.bright + delta)) // tối đa 100% = hình gốc, cao hơn bị loá;
        g.v.dataset.ucBright = b;
        g.v.style.filter = b < 1 ? 'brightness(' + b.toFixed(2) + ')' : '';
        show('☀ Độ sáng video ' + Math.round(b * 100) + '%');
      }
      return;
    }
    const x = e.touches[0].clientX;
    const inst = Math.abs(x - g.lx) / innerWidth * 1000 / Math.max(8, e.timeStamp - g.lt);
    g.speed = g.speed === null ? inst : 0.6 * g.speed + 0.4 * inst; // làm mượt
    g.lx = x;
    g.lt = e.timeStamp;
    g.dx = dx;
    // đã vuốt nhanh một lần thì giữ chế độ nhảy nấc, kéo chậm tiếp để chọn nấc
    if (++g.n > 1 && g.speed >= fastSpeed()) g.fast = true;
    preview();
  }, { capture: true, passive: false });

  // tốc độ ngón tay tính bằng "số bề ngang màn hình / giây"
  const fastSpeed = () => 0.475 / g.c.half;

  function preview() {
    const d = g.v.duration;
    let jump = g.dx / innerWidth * g.c.slow, tag = '';
    if (g.fast) {
      const far = Math.abs(g.dx);
      // kéo về chỗ cũ thì huỷ
      const n = far < THRESHOLD ? 0 : Math.max(1, Math.round(far / innerWidth * 100 / g.c.notch));
      const pct = Math.min(100, n * g.c.step);
      jump = Math.sign(g.dx) * d * pct / 100;
      tag = pct + '%  ';
    }
    g.target = Math.min(d, Math.max(0, g.start + jump));
    const diff = g.target - g.start;
    show((diff >= 0 ? '⏩ ' : '⏪ ') + tag + (diff >= 0 ? '+' : '-') + fmt(Math.abs(diff)) +
      '   ' + fmt(g.target) + ' / ' + fmt(d));
    // Nếu chính thẻ <video> đang fullscreen thì không vẽ chồng được: tua trực tiếp để thấy hình
    if (document.fullscreenElement === g.v) g.v.currentTime = g.target;
  }

  let lastTap = null;

  // Chạm 2 lần: dừng / phát
  function tap(e) {
    if (!g.big || !g.c.dbl) return;
    const onButton = e.target.closest && e.target.closest('button,a,input,select,[role=button],[role=slider]');
    if (onButton || e.timeStamp - g.t0 > 300) { lastTap = null; return; }
    const last = lastTap;
    if (!last || last.v !== g.v || e.timeStamp - last.t > 350 || Math.hypot(g.x - last.x, g.y - last.y) > 60) {
      lastTap = { v: g.v, t: e.timeStamp, x: g.x, y: g.y, paused: g.paused };
      return;
    }
    lastTap = null;
    e.stopImmediatePropagation();
    if (e.cancelable) e.preventDefault();
    // lấy trạng thái trước cú chạm đầu, phòng khi trình phát đã tự dừng/phát ở cú đó
    mine();
    if (last.paused) g.v.play().catch(() => {}); else g.v.pause();
    show(last.paused ? '▶ Phát' : '⏸ Tạm dừng');
    setTimeout(hide, 600);
  }

  function end(e) {
    if (g && !g.active && e.type === 'touchend') {
      clearTimeout(holdTimer);
      if (g.c.guard && !g.paused) { tapV = g.v; tapT = Date.now(); }
      tap(e); g = null; return;
    }
    if (g && g.active) {
      if (e.type === 'touchend' && g.mode === 'seek') {
        // cú giật rất ngắn có thể chưa đủ mẫu: xét thêm tốc độ trung bình cả lần vuốt
        const avg = Math.abs(g.dx) / innerWidth * 1000 / Math.max(8, e.timeStamp - g.t0);
        if (!g.fast && avg >= fastSpeed()) { g.fast = true; preview(); }
        g.v.currentTime = g.target;
      }
      e.stopImmediatePropagation();
      if (e.cancelable) e.preventDefault();
    }
    drop();
  }
  addEventListener('touchend', end, { capture: true, passive: false });
  addEventListener('touchcancel', end, { capture: true, passive: false });
})();
