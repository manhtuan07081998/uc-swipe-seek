// ==UserScript==
// @name         Phụ đề GSTT 2 (song ngữ, lưu .srt)
// @namespace    tuan.gstt2
// @homepageURL  https://github.com/manhtuan07081998/uc-swipe-seek
// @updateURL    https://raw.githubusercontent.com/manhtuan07081998/uc-swipe-seek/main/gstt-subtitle2.user.js
// @downloadURL  https://raw.githubusercontent.com/manhtuan07081998/uc-swipe-seek/main/gstt-subtitle2.user.js
// @version      0.6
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
        i.type = key === 'key' ? 'password' : 'text'; if (type === 'number') i.inputMode = 'decimal';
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
        method, url: c.server.replace(/\/$/, '') + path,
        headers: { 'X-Key': c.key, 'Content-Type': body instanceof Blob ? 'application/octet-stream' : 'application/json' }, data: body instanceof Blob ? body : body ? JSON.stringify(body) : undefined, timeout: 30000,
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
    for (const n of v.querySelectorAll('source[src]')) add(n.src);
    const res = performance.getEntriesByType('resource').map(e => e.name).reverse();
    for (const u of res) if (/\.m3u8(\?|#|$)/i.test(u)) add(u);
    for (const u of res) if (/\.(m4a|aac|mp3|opus|ogg|mp4|webm|m4v|mkv)(\?|#|$)/i.test(u)) add(u);
    return list.slice(0, 16);
  }
  const short = u => { try { const x = new URL(u); return x.host + x.pathname.slice(-40); } catch (e) { return u.slice(-50); } };

  // ---------- gắn phụ đề ----------
  const CUES = new WeakMap();
  const MODES = { vi: 'Chữ Việt', both: 'Song ngữ', orig: 'Chữ gốc' };
  function cueText(c,m = cfg().mode) {
    const o = (c.o || '').trim(), t = (c.t || '').trim();
    if (m === 'orig') return o || t;
    if (m === 'both') return o && t && o !== t ? o + '\n' + t : (t || o);
    return t || o;
  }
  const offsets = new WeakMap();
  function shifted(v, c) {
    const shift = offsets.get(v) || 0;
    return [Math.max(0,c.s + shift), c.e + shift];
  }
  function attach(v, cues) {
    CUES.set(v, cues);
    let t = [...v.textTracks].find(x => x.label === 'Phụ đề GSTT 2');
    let fresh = false;
    if (!t) { t = v.addTextTrack('subtitles', 'Phụ đề GSTT 2', cfg().target || 'vi'); fresh = true; }
    if (t.mode === 'disabled') { t.mode = 'showing'; fresh = true; }
    if (t.cues) for (const c of [...t.cues]) t.removeCue(c);
    const mode = cfg().mode;
    for (const c of cues) {
      const text = cueText(c,mode);
      if (!text) continue;
      const [s,e] = shifted(v,c);
      if (e <= s) continue;
      try { t.addCue(new VTTCue(s, e, text)); } catch (e) { /* bỏ qua cue lỗi */ }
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
      const [s,e] = shifted(v,c);
      if (e <= s) continue;
      out += (++n) + '\n' + ts(s) + ' --> ' + ts(e) + '\n' + text + '\n\n';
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
  const active = new WeakMap();
  const source = v => v.currentSrc || v.src || '';
  // Explicit, user-initiated capture of the playing element only. No microphone.
  const recordings = new WeakMap();
  function capture(v) {
    if (recordings.has(v) || active.get(v)?.busy) return;
    if (v.paused || v.readyState < 2 || v.playbackRate !== 1) {
      toast('Phát video ở tốc độ 1× trước khi lấy tiếng.', 4000); return;
    }
    const captureStream = v.captureStream || v.mozCaptureStream || v.mozCaptureStreamUntilEnded;
    if (v.mediaKeys) return toast('A1 · Video được bảo vệ. Không thể thu tiếng.',6000);
    if (typeof captureStream !== 'function') return toast('A2 · Firefox không có API lấy tiếng video. Chọn nguồn URL.',6500);
    if (typeof MediaRecorder !== 'function' || typeof MediaStream !== 'function')
      return toast('A3 · Trình duyệt thiếu MediaRecorder hoặc MediaStream.',6000);
    const original = source(v);
    let stream, recorder, timer, start, cancelled = false, closed = false;
    const pieces = [];
    const cleanup = () => {
      closed = true;
      clearTimeout(timer);
      recordings.delete(v);
      for (const name of ['seeking','ratechange','emptied','waiting']) v.removeEventListener(name,abort);
      for (const name of ['pause','ended']) v.removeEventListener(name,finish);
      stream?.getTracks().forEach(t=>t.stop());
    };
    const fail = message => {
      if (closed) return;
      cleanup();
      toast(message,7000);
    };
    const finish = () => {
      if (!recorder) return fail('Đã dừng chờ tiếng. Chưa gửi dữ liệu.');
      if (recorder.state === 'recording') recorder.stop();
    };
    const abort = () => { cancelled = true; finish(); };
    let stage = 'mở luồng';
    const errorLabel = e => ['SecurityError','NotAllowedError'].includes(e?.name)
      ? 'A4 · Firefox từ chối '+stage+' ('+e.name+'). Bấm CC → Gửi qua Firefox hoặc Chọn tệp.'
      : 'A5 · Không mở được luồng tiếng ('+(e?.name || 'lỗi trình duyệt')+').';
    // Create the stream inside the trusted click. Firefox may add/unmute tracks later.
    try { stream = captureStream.call(v); }
    catch (e) { toast(errorLabel(e),7000); return; }
    if (!stream) return toast('A5 · Firefox không trả về luồng video.',6000);
    recordings.set(v,{finish,abort});
    for (const name of ['seeking','ratechange','emptied']) v.addEventListener(name,abort);
    for (const name of ['pause','ended']) v.addEventListener(name,finish);
    const deadline = Date.now()+5000;
    function ready() {
      if (closed) return;
      if (source(v)!==original || v.paused || v.playbackRate!==1) return abort();
      try {
        const tracks = stream.getAudioTracks().filter(t=>t.readyState==='live');
        const track = tracks.find(t=>!t.muted && t.enabled!==false);
        if (!track || v.readyState<2) {
          if (Date.now()>=deadline) return fail(tracks.length
            ? 'A7 · Luồng tiếng vẫn bị tắt hoặc chưa sẵn sàng sau 5 giây. Chọn nguồn URL khác.'
            : 'A6 · Không tìm thấy luồng tiếng sau 5 giây. Chọn nguồn có âm thanh.');
          timer=setTimeout(ready,100);
          return;
        }
        stage='khởi tạo ghi âm';
        const audio=new MediaStream([track]);
        let last;
        for (const mimeType of ['audio/ogg;codecs=opus','audio/webm;codecs=opus','audio/ogg','audio/webm','']) {
          try {
            if (mimeType && MediaRecorder.isTypeSupported && !MediaRecorder.isTypeSupported(mimeType)) continue;
            const candidate=new MediaRecorder(audio,mimeType ? {mimeType} : {});
            if (candidate.mimeType && !/^audio\/(ogg|webm)/i.test(candidate.mimeType)) continue;
            candidate.start();
            recorder=candidate;
            break;
          } catch(e) {
            if (['SecurityError','NotAllowedError'].includes(e?.name)) throw e;
            last=e;
          }
        }
        if (!recorder) return fail('A8 · Không ghi được Ogg/WebM ('+(last?.name || 'thiếu bộ mã hóa')+').');
        stage='ghi âm';
        start=v.currentTime;
        v.addEventListener('waiting',abort);
        recorder.ondataavailable=e=>{ if(e.data.size) pieces.push(e.data); };
        recorder.onerror=e=>fail(errorLabel(e.error || e));
        recorder.onstop=()=>{
          if (closed) return;
          cleanup();
          const blob=new Blob(pieces,{type:recorder.mimeType || pieces[0]?.type || ''});
          if (cancelled || source(v)!==original || v.currentTime-start<1 || blob.size<500) {
            toast('Đoạn thu bị gián đoạn hoặc quá ngắn. Chưa gửi dữ liệu.',4000); return;
          }
          make(v,null,false,{blob,start});
        };
        timer=setTimeout(finish,45000);
        toast('Đang lấy tiếng tối đa 45 giây. Bấm CC để dừng hoặc hủy.',4000);
      } catch(e) { fail(errorLabel(e)); }
    }
    toast('Đang chờ luồng tiếng từ Firefox…',0);
    ready();
  }

  // Read only a user-selected file or a CORS-readable media URL. Never use
  // GM_xmlhttpRequest for the source, and never send the GSTT key to that URL.
  async function uploadMedia(v, input, token, current, c) {
    const limit = 4 * 1024 ** 3, chunk = 1024 ** 2;
    const controller = new AbortController();
    token.cancel = () => { controller.abort(); reader?.cancel().catch(()=>{}); };
    let reader, session, sent=0, total=0, completed=false;
    const check = () => {
      if (!current() || controller.signal.aborted) throw new Error('Đã hủy');
    };
    try {
      if (!(await api('GET','/ping')).upload) throw new Error('Cần server GSTT 0.6');
      check();
      if (typeof input === 'string') {
        if (v.mediaKeys || !/^https?:/i.test(input)) throw new Error('Không hỗ trợ nguồn này.');
        let response;
        try {
          response = await fetch(input,{mode:'cors', credentials:'omit', referrerPolicy:'no-referrer', signal:controller.signal});
        } catch {
          check();
          throw new Error('Firefox không đọc được URL. Chọn tệp có sẵn trên thiết bị.');
        }
        if (response.status!==200 || !response.body || /html|mpegurl|json|text\//i.test(response.headers.get('content-type')||'')) {
          await response.body?.cancel();
          throw new Error('Không có tệp đầy đủ từ URL này. Hãy chọn tệp có sẵn.');
        }
        reader=response.body.getReader();
        if (!response.headers.get('content-encoding')) total=Number(response.headers.get('content-length'))||0;
      } else {
        total=input.size;
        if (!total) throw new Error('Tệp trống');
        reader=input.stream().getReader();
      }
      if (total>limit) throw new Error('Tệp vượt 4 GiB.');
      check();
      session=(await api('POST','/upload/start',{})).token;
      const buffer=new Uint8Array(chunk);
      let used=0;
      async function send() {
        check();
        if (sent+used>limit) throw new Error('Tệp vượt 4 GiB.');
        const ack=await api('POST','/upload/'+session+'?offset='+sent,new Blob([buffer.subarray(0,used)]));
        sent+=used; used=0;
        if (ack.offset!==sent) throw new Error('Sai số byte đã gửi');
        toast('Đã gửi '+(total ? Math.floor(sent*100/total)+'%' : (sent/chunk).toFixed(1)+' MiB')+' · CC để hủy',0);
      }
      while(true){
        check();
        const {done,value}=await reader.read();
        if(done) break;
        for(let i=0;i<value.length;){
          const n=Math.min(chunk-used,value.length-i);
          buffer.set(value.subarray(i,i+n),used);
          i+=n; used+=n;
          if(used===chunk) await send();
        }
      }
      if(used) await send();
      check();
      if(!sent || (total && sent!==total)) throw new Error('Tệp không đầy đủ');
      const job=await api('POST','/job',{upload:session,size:sent,lang:c.lang,target:c.target,position:v.currentTime});
      completed=true;
      if(controller.signal.aborted || !current()) {
        await api('POST','/cancel/'+job.id,{}).catch(()=>{});
        throw new Error('Đã hủy');
      }
      return job;
    } finally {
      token.cancel=null;
      if (reader) await reader.cancel().catch(()=>{});
      if (session && !completed) await api('POST','/upload/'+session+'?cancel',{}).catch(()=>{});
    }
  }

  async function make(v, src, refresh = false, clip = null, input = null) {
    const c = cfg();
    if (active.get(v)?.busy) return;
    const token = { busy: true, source: source(v), src };
    active.set(v, token);
    const current = () => active.get(v) === token && source(v) === token.source;
    const seek = () => {
      if (!clip && current() && token.id) api('POST','/seek/'+token.id,{position:v.currentTime}).catch(()=>{});
    };
    v.addEventListener('seeked',seek);
    toast('Đang gửi tới server…', 0);
    try {
      let j = input ? await uploadMedia(v,input,token,current,c) : clip ? await api('POST','/audio?lang='+encodeURIComponent(c.lang)+'&target='+encodeURIComponent(c.target),clip.blob) : await api('POST', '/job', { url: src, refresh, position: v.currentTime, referer: location.href, ua: navigator.userAgent, lang: c.lang, target: c.target });
      const id = token.id = j.id;
      let shown = 0;
      while (j.status !== 'done') {
        if (!current()) return;
        if (j.status === 'cancelled') throw new Error('Đã hủy');
        if (j.status === 'error') throw new Error(j.error || 'Server báo lỗi');
        if (j.available && j.available !== shown) {
          const part = await api('GET','/cues/'+id);
          if (!current()) return;
          attach(v,part.cues);
          shown = part.cues.length;
        }
        const detail = j.parts ? ' · ' + j.parts + (j.total ? '/' + j.total : '') + ' đoạn · ' + shown + ' câu' : '';
        const eta = j.eta ? ' · còn khoảng ' + j.eta + 's' : '';
        toast((LABEL[j.status] || j.status) + detail + eta + (!detail && j.progress ? ' ' + j.progress + '%' : ''), 0);
        await sleep(800);
        j = await api('GET', '/job/' + id);
      }
      const doc = await api('GET', '/cues/' + id);
      if (!current()) return;
      if (clip) {
        const part=doc.cues.map(x=>({...x,s:x.s+clip.start,e:x.e+clip.start}));
        const keep=(CUES.get(v)||[]).filter(x=>x.e<=part[0].s || x.s>=part[part.length-1].e);
        attach(v,keep.concat(part).sort((a,b)=>a.s-b.s));
        toast('Đã có '+part.length+' câu. Tua về giây '+Math.floor(clip.start)+' để xem.',5500);
        return;
      }
      attach(v, doc.cues);
      toast('Đã có phụ đề (' + doc.cues.length + ' câu)' + (j.warn ? ' - ' + j.warn : ''), 4000);
    } catch (e) {
      if (!current()) return;
      if (src && e.message!=='Đã hủy') {
        token.failed = true;
        toast(e.message+' Bấm CC để chọn cách khác.',6000);
      } else toast(e.message,5000);
    } finally { token.busy = false; token.id = null; v.removeEventListener('seeked',seek); }
  }

  function menu(v, t) {
    openPanel('Phụ đề GSTT 2', (card, mk) => {
      const btn = (text, fn, on) => {
        const b = mk('button', 'width:100%;font-size:16px;padding:10px;border:1px solid #888;border-radius:8px;margin:4px 0;color:#111;background:' + (on ? '#bfe3ff' : '#f4f4f4'), text, card);
        b.addEventListener('click', fn);
      };
      btn(t.mode === 'showing' ? 'Ẩn phụ đề' : 'Hiện phụ đề', () => { t.mode = t.mode === 'showing' ? 'hidden' : 'showing'; closePanel(); });
      for (const m in MODES) btn(MODES[m], () => { GM_setValue(P + 'mode', m); attach(v, CUES.get(v) || []); closePanel(); }, cfg().mode === m);
      const delay = offsets.get(v) || 0;
      const adjust = value => { offsets.set(v,value); attach(v,CUES.get(v)); menu(v,t); };
      mk('div','margin:8px 0','Độ trễ phụ đề ' + delay.toFixed(1) + ' giây',card);
      btn('Sớm hơn 0,5 giây',()=>adjust(delay-0.5));
      btn('Muộn hơn 0,5 giây',()=>adjust(delay+0.5));
      btn('Đặt lại thời gian',()=>adjust(0));
      btn(active.get(v)?.busy ? 'Lưu phần đã có (.srt)' : 'Lưu file .srt', () => { closePanel(); saveSrt(v); });
      if (active.get(v)?.src && !active.get(v)?.busy) btn('Tạo lại phụ đề, bỏ qua cache', () => {
        closePanel();
        const src = active.get(v)?.src;
        if (src) make(v,src,true);
      });
      if (!active.get(v)?.busy) btn('Chọn lại nguồn', () => { closePanel(); choose(v); });
      btn('Cài đặt server', () => { closePanel(); settings(); });
    });
  }
  function onCC(v) {
    const c = cfg();
    if (!c.server || !c.key) { settings(); return; }
    const recording=recordings.get(v);
    if (recording) {
      openPanel('Đang lấy tiếng video',(card,mk)=>{
        for (const [title,action] of [['Dừng và gửi',recording.finish],['Hủy, không gửi',recording.abort]]) {
          mk('button','width:100%;padding:12px;font-size:16px',title,card).onclick=()=>{closePanel();action();};
        }
      });
      return;
    }
    const job = active.get(v);
    if (job?.cancel) {
      openPanel('Đang gửi tệp',(card,mk)=>{
        mk('button','width:100%;padding:12px;font-size:16px','Hủy gửi tệp',card).onclick=()=>{job.cancel?.();closePanel();};
      });
      return;
    }
    if (job && job.id) {
      openPanel('Đang tạo phụ đề', (card, mk) => {
        if (CUES.has(v)) {
          const options = mk('button','width:100%;padding:12px;font-size:16px','Phụ đề đã có',card);
          options.onclick = () => menu(v,trackOf(v));
        }
        const b = mk('button','width:100%;padding:12px;font-size:16px','Hủy tác vụ trên server',card);
        b.onclick = () => { closePanel(); if (job.id) api('POST','/cancel/'+job.id,{}).catch(e=>toast(e.message,4000)); };
      });
      return;
    }
    const t = trackOf(v);
    if (t && CUES.has(v)) { menu(v, t); return; }
    choose(v);
  }
  function choose(v) {
    const list = candidates(v);
    openPanel('Chọn nguồn video để tạo phụ đề', (card, mk) => {
      mk('div','font-size:14px;margin:8px 0','A4 hoặc 10054? Gửi toàn bộ tệp tới GSTT qua mạng riêng (tối đa 4 GiB). Nếu bật dịch, Google nhận văn bản.',card);
      const style='width:100%;font-size:16px;padding:12px;margin:4px 0;background:#e0f2ec;color:#111;border:0;border-radius:8px';
      const last=active.get(v);
      const direct=[last?.failed && last.src,source(v),...list].find(u=>u && /^https?:/i.test(u) && !/\.(m3u8|mpd)([?#]|$)/i.test(u));
      if (direct && !v.mediaKeys) {
        mk('button',style,'Gửi qua Firefox · '+short(direct),card).onclick=e=>{
          if (!e.isTrusted) return;
          closePanel();make(v,null,false,null,direct);
        };
      }
      mk('button',style,'Chọn tệp âm thanh hoặc video',card).onclick=e=>{
        if (!e.isTrusted) return;
        const file=document.createElement('input');
        file.type='file';file.accept='.mp4,.m4a,.mov,.webm,.mkv,.mp3,.ogg,.opus,.wav';
        const before=source(v);
        file.onchange=()=>{
          if(file.files[0] && before===source(v)){closePanel();make(v,null,false,null,file.files[0]);}
        };
        file.click();
      };
      const captureBtn=mk('button','width:100%;font-size:16px;padding:12px;background:#d6efff;color:#111;border:0;border-radius:8px','Lấy tiếng video đang phát',card);
      captureBtn.onclick=e=>{if(e.isTrusted){closePanel();capture(v);}};
      mk('div','margin:10px 0;font-size:14px',list.length?'Hoặc xử lý toàn bộ từ URL':'Chưa tìm thấy URL video.',card);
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
    const v = bigVideo();
    if (!v) { if (btn) btn.remove(); return; }
    if (!btn) {
      btn = el('button', 'position:fixed;z-index:2147483647;width:44px;height:44px;margin:0;padding:0;border:0;border-radius:22px;' +
        'background:rgba(0,0,0,.55);color:#fff;font:700 15px/44px sans-serif', 'CC', null);
      btn.id = 'gstt2-btn';
      btn.addEventListener('click', ev => { ev.preventDefault(); ev.stopPropagation(); if (cur) onCC(cur); });
    }
    cur = v;
    const a = active.get(v);
    if (a && a.source !== source(v)) {
      a.cancel?.(); closePanel(); active.delete(v); CUES.delete(v); offsets.delete(v);
      const t = trackOf(v);
      if (t) t.mode = 'disabled';
      toast('Video đã thay đổi', 1600);
    }
    if (panel) return;
    const r = v.getBoundingClientRect();
    btn.style.left = Math.min(innerWidth - 52, r.right - 52) + 'px';
    btn.style.top = Math.max(4, r.top + r.height * 0.28 - 22) + 'px';
    btn.style.opacity = trackOf(v) ? '1' : '.75';
    const h = host();
    if (btn.parentNode !== h) h.appendChild(btn);
  }
  setInterval(tick, 700);
})();
