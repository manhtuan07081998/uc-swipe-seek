// ==UserScript==
// @name         Phụ đề GSTT 2 (song ngữ, lưu .srt)
// @namespace    tuan.gstt2
// @homepageURL  https://github.com/manhtuan07081998/uc-swipe-seek
// @updateURL    https://raw.githubusercontent.com/manhtuan07081998/uc-swipe-seek/main/gstt-subtitle2.user.js
// @downloadURL  https://raw.githubusercontent.com/manhtuan07081998/uc-swipe-seek/main/gstt-subtitle2.user.js
// @version      0.1
// @description  Bản độc lập: nút CC cố định bên phải video, chọn chữ Việt / song ngữ / gốc, lưu file .srt. Dùng chung server GSTT nhưng có cài đặt riêng
// @match        *://*/*
// @run-at       document-idle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        GM_xmlhttpRequest
// @connect      *
// ==/UserScript==
(function () {
  'use strict';
  const DEF = { server: '', key: '', lang: 'ja', target: 'vi', size: 18, mode: 'vi' };
  const P = 'g2_';
  const FIELDS = [
    ['server', 'Địa chỉ server (ví dụ http://192.168.1.5:8765)', 'text'],
    ['key', 'Khoá (key) trong file config.json của server', 'text'],
    ['lang', 'Ngôn ngữ trong video (ja, en, zh, ko...)', 'text'],
    ['target', 'Dịch sang (vi, en...)', 'text'],
    ['size', 'Cỡ chữ phụ đề (px, thường 14 – 28)', 'number'],
  ];
  const cfg = () => { const c = {}; for (const k in DEF) c[k] = GM_getValue(P + k, DEF[k]); return c; };
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  const el = (tag, css, text, parent) => {
    const n = document.createElement(tag);
    n.style.cssText = css;
    if (text) n.textContent = text;
    if (parent) parent.appendChild(n);
    return n;
  };
  function host() {
    const f = document.fullscreenElement;
    return f && f.tagName !== 'VIDEO' && f.tagName !== 'IFRAME' ? f : document.documentElement;
  }

  // ---------- thông báo nhỏ ----------
  let toastBox = null, toastTimer = 0;
  function toast(text, ms) {
    if (!toastBox) toastBox = el('div', 'position:fixed;left:50%;top:18%;transform:translateX(-50%);max-width:86vw;' +
      'background:rgba(0,0,0,.8);color:#fff;font:600 16px sans-serif;padding:10px 16px;border-radius:10px;' +
      'z-index:2147483647;pointer-events:none;text-align:center');
    toastBox.id = 'gstt2-toast';
    toastBox.textContent = text;
    host().appendChild(toastBox);
    clearTimeout(toastTimer);
    if (ms) toastTimer = setTimeout(() => toastBox.remove(), ms);
  }

  // ---------- bảng (cài đặt / chọn nguồn) ----------
  let panel = null;
  const closePanel = () => { if (panel) panel.remove(); panel = null; };
  function openPanel(title, build) {
    closePanel();
    panel = el('div', 'position:fixed;left:0;top:0;right:0;bottom:0;z-index:2147483647', '', null);
    panel.id = 'gstt2-panel';
    const root = panel.attachShadow({ mode: 'open' });
    const back = el('div', 'position:absolute;inset:0;overflow:auto;background:rgba(0,0,0,.7);font:16px sans-serif', '', root);
    const card = el('div', 'max-width:440px;margin:16px auto;padding:16px;background:#fff;color:#111;border-radius:12px', '', back);
    el('div', 'font-weight:700;font-size:18px;margin-bottom:8px', title, card);
    const b = el('button', 'width:100%;font-size:16px;padding:10px;border:0;border-radius:8px;background:#ddd;color:#111;margin-bottom:6px', 'Đóng', card);
    b.addEventListener('click', closePanel);
    for (const type of ['click', 'dblclick', 'touchstart', 'touchend']) panel.addEventListener(type, e => e.stopPropagation());
    build(card, el);
    if (document.fullscreenElement && document.fullscreenElement.tagName === 'VIDEO') document.exitFullscreen();
    host().appendChild(panel);
  }

  function settings() {
    openPanel('Cài đặt phụ đề GSTT 2', (card, mk) => {
      const now = cfg();
      for (const [key, label, type] of FIELDS) {
        mk('div', 'margin:10px 0 4px', label, card);
        const i = mk('input', 'width:100%;box-sizing:border-box;font-size:17px;padding:8px;border:1px solid #888;border-radius:6px;background:#fff;color:#111', '', card);
        i.type = 'text'; if (type === 'number') i.inputMode = 'decimal';
        i.value = now[key];
        i.addEventListener('input', () => {
          const v = i.value.trim();
          if (type === 'number') { const n = Number(v.replace(',', '.')); if (n >= 8 && n <= 80) GM_setValue(P + key, n); }
          else GM_setValue(P + key, v);
        });
      }
    });
  }
  if (window.self === window.top) GM_registerMenuCommand('Cài đặt phụ đề GSTT 2', settings);

  // ---------- gọi server ----------
  function api(method, path, body) {
    return new Promise((res, rej) => {
      const c = cfg();
      if (!c.server || !c.key) return rej(new Error('Chưa cài địa chỉ server và khoá'));
      GM_xmlhttpRequest({
        method, url: c.server.replace(/\/$/, '') + path + (path.includes('?') ? '&' : '?') + 'key=' + encodeURIComponent(c.key),
        headers: { 'Content-Type': 'application/json' }, data: body ? JSON.stringify(body) : undefined, timeout: 30000,
        onload: r => {
          let j = null; try { j = JSON.parse(r.responseText); } catch (e) { /* bỏ qua */ }
          if (r.status >= 200 && r.status < 300) res(j); else rej(new Error((j && j.error) || 'Lỗi ' + r.status));
        },
        onerror: () => rej(new Error('Không nối được tới server')),
        ontimeout: () => rej(new Error('Server không trả lời')),
      });
    });
  }

  // ---------- tìm nguồn video ----------
  function candidates(v) {
    const list = [];
    const add = u => { if (/^https?:/i.test(u) && !list.includes(u)) list.push(u); };
    add(v.currentSrc || v.src || '');
    const res = performance.getEntriesByType('resource').map(e => e.name);
    for (const u of res) if (/\.m3u8(\?|#|$)/i.test(u)) add(u);
    for (const u of res) if (/\.(mp4|webm|m4v|mkv)(\?|#|$)/i.test(u)) add(u);
    return list.slice(0, 6);
  }
  const short = u => { try { const x = new URL(u); return x.host + x.pathname.slice(-40); } catch (e) { return u.slice(-50); } };

  // ---------- gắn phụ đề ----------
  const CUES = new WeakMap();
  const MODES = { vi: 'Chữ Việt', both: 'Song ngữ', orig: 'Chữ gốc' };
  function cueText(c) {
    const o = (c.o || '').trim(), t = (c.t || '').trim(), m = cfg().mode;
    if (m === 'orig') return o || t;
    if (m === 'both') return o && t && o !== t ? o + '\n' + t : (t || o);
    return t || o;
  }
  function attach(v, cues) {
    CUES.set(v, cues);
    let t = [...v.textTracks].find(x => x.label === 'Phụ đề GSTT 2');
    let fresh = false;
    if (!t) { t = v.addTextTrack('subtitles', 'Phụ đề GSTT 2', cfg().target || 'vi'); fresh = true; }
    if (t.cues) for (const c of [...t.cues]) t.removeCue(c);
    for (const c of cues) {
      const text = cueText(c);
      if (!text) continue;
      try { t.addCue(new VTTCue(c.s, Math.max(c.e, c.s + 0.5), text)); } catch (e) { /* bỏ qua cue lỗi */ }
    }
    if (fresh || t.mode !== 'hidden') t.mode = 'showing';
    let st = document.getElementById('gstt2-style');
    if (!st) { st = document.createElement('style'); st.id = 'gstt2-style'; document.documentElement.appendChild(st); }
    st.textContent = 'video::cue{font-size:' + (Number(cfg().size) || 18) + 'px;color:#fff;background:rgba(0,0,0,.7)}';
    return t;
  }
  // ---------- lưu .srt ----------
  const ts = x => {
    const ms = Math.round(x * 1000), p = (n, w) => String(n).padStart(w, '0');
    return p(Math.floor(ms / 3600000), 2) + ':' + p(Math.floor(ms / 60000) % 60, 2) + ':' + p(Math.floor(ms / 1000) % 60, 2) + ',' + p(ms % 1000, 3);
  };
  function saveSrt(v) {
    const cues = CUES.get(v) || [];
    let n = 0, out = '';
    for (const c of cues) {
      const text = cueText(c);
      if (!text) continue;
      out += (++n) + '\n' + ts(c.s) + ' --> ' + ts(Math.max(c.e, c.s + 0.5)) + '\n' + text + '\n\n';
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + out], { type: 'application/x-subrip' }));
    a.download = 'phu-de-' + (cfg().mode) + '.srt';
    a.style.display = 'none';
    document.documentElement.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
    toast('Đã lưu ' + n + ' câu vào file .srt', 2500);
  }
  const trackOf = v => [...v.textTracks].find(t => t.label === 'Phụ đề GSTT 2');

  const LABEL = { queued: 'Đang chờ tới lượt…', downloading: 'Đang tải âm thanh…', transcribing: 'Nhận dạng giọng nói', translating: 'Đang dịch' };
  async function make(v, src) {
    const c = cfg();
    toast('Đang gửi tới server…', 0);
    try {
      let j = await api('POST', '/job', { url: src, referer: location.href, ua: navigator.userAgent, lang: c.lang, target: c.target });
      const id = j.id;
      while (j.status !== 'done') {
        if (j.status === 'error') throw new Error(j.error || 'Server báo lỗi');
        toast((LABEL[j.status] || j.status) + (j.status === 'transcribing' || j.status === 'translating' ? ' ' + j.progress + '%' : ''), 0);
        await sleep(2000);
        j = await api('GET', '/job/' + id);
      }
      const doc = await api('GET', '/cues/' + id);
      attach(v, doc.cues);
      toast('Đã có phụ đề (' + doc.cues.length + ' câu)' + (j.warn ? ' - ' + j.warn : ''), 4000);
    } catch (e) {
      toast('Lỗi: ' + e.message, 7000);
    }
  }

  function menu(v, t) {
    openPanel('Phụ đề GSTT 2', (card, mk) => {
      const btn = (text, fn, on) => {
        const b = mk('button', 'width:100%;font-size:16px;padding:10px;border:1px solid #888;border-radius:8px;margin:4px 0;color:#111;background:' + (on ? '#bfe3ff' : '#f4f4f4'), text, card);
        b.addEventListener('click', fn);
      };
      btn(t.mode === 'showing' ? 'Ẩn phụ đề' : 'Hiện phụ đề', () => { t.mode = t.mode === 'showing' ? 'hidden' : 'showing'; closePanel(); });
      for (const m in MODES) btn(MODES[m], () => { GM_setValue(P + 'mode', m); attach(v, CUES.get(v) || []); closePanel(); }, cfg().mode === m);
      btn('Lưu file .srt', () => { closePanel(); saveSrt(v); });
      btn('Cài đặt server', () => { closePanel(); settings(); });
    });
  }
  function onCC(v) {
    const c = cfg();
    if (!c.server || !c.key) { settings(); return; }
    const t = trackOf(v);
    if (t) { menu(v, t); return; }
    const list = candidates(v);
    if (!list.length) { toast('Không tìm thấy địa chỉ nguồn video (có thể trang dùng DRM hoặc nguồn ẩn)', 6000); return; }
    if (list.length === 1) { make(v, list[0]); return; }
    openPanel('Chọn nguồn video để tạo phụ đề', (card, mk) => {
      mk('div', 'color:#555;font-size:14px;margin-bottom:8px', 'Thường chọn dòng đầu. Nếu phụ đề không khớp thì thử nguồn khác.', card);
      list.forEach((u, i) => {
        const b = mk('button', 'width:100%;text-align:left;font-size:14px;padding:10px;border:1px solid #888;border-radius:8px;background:#f4f4f4;color:#111;margin:4px 0;word-break:break-all', (i + 1) + '. ' + short(u), card);
        b.addEventListener('click', () => { closePanel(); make(v, u); });
      });
    });
  }

  // ---------- nút CC cố định bên phải video ----------
  let btn = null, cur = null;
  function bigVideo() {
    let best = null, area = 0;
    for (const v of document.querySelectorAll('video')) {
      const r = v.getBoundingClientRect();
      if (r.width < innerWidth * 0.5 || r.bottom < 0 || r.top > innerHeight) continue;
      if (r.width * r.height > area) { area = r.width * r.height; best = v; }
    }
    return best;
  }
  function tick() {
    if (panel) return;
    const v = bigVideo();
    if (!v) { if (btn) btn.remove(); return; }
    if (!btn) {
      btn = el('button', 'position:fixed;z-index:2147483647;width:44px;height:44px;margin:0;padding:0;border:0;border-radius:22px;' +
        'background:rgba(0,0,0,.55);color:#fff;font:700 15px/44px sans-serif', 'CC', null);
      btn.id = 'gstt2-btn';
      btn.addEventListener('click', ev => { ev.preventDefault(); ev.stopPropagation(); if (cur) onCC(cur); });
    }
    cur = v;
    const r = v.getBoundingClientRect();
    btn.style.left = Math.min(innerWidth - 52, r.right - 52) + 'px';
    btn.style.top = Math.max(4, r.top + r.height * 0.28 - 22) + 'px';
    btn.style.opacity = trackOf(v) ? '1' : '.75';
    const h = host();
    if (btn.parentNode !== h) h.appendChild(btn);
  }
  setInterval(tick, 700);
})();
