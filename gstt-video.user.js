// ==UserScript==
// @name         GSTT Video • Tải và gửi
// @namespace    tuan.gstt.video
// @version      0.1.2
// @description  Nút DL riêng cho Firefox. Tải xong video rồi gửi tệp tới GSTT, xem phụ đề và lưu SRT.
// @homepageURL  https://github.com/manhtuan07081998/uc-swipe-seek
// @updateURL    https://raw.githubusercontent.com/manhtuan07081998/uc-swipe-seek/main/gstt-video.user.js
// @downloadURL  https://raw.githubusercontent.com/manhtuan07081998/uc-swipe-seek/main/gstt-video.user.js
// @match        *://*/*
// @run-at       document-idle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        GM_xmlhttpRequest
// @grant        GM_download
// @connect      *
// ==/UserScript==
(() => {
  'use strict';
  const MB = 1024 * 1024, MAX = 4096 * MB;
  const AUTO = (/Android/i.test(navigator.userAgent) ? 128 : 512) * MB;
  const TOO_BIG = 'Vượt giới hạn tải tạm ' + AUTO/MB + ' MiB. Chọn Tải xuống thiết bị rồi chọn tệp đã tải.';
  const wait = ms => new Promise(r => setTimeout(r,ms));
  const srcOf = v => v.currentSrc || v.src || '';
  const defaults = {server:'',key:'',lang:'ja',target:'vi'};
  function readConfig(name) {
    const raw=GM_getValue(name,null);
    try {
      // Accept the object saved by versions 0.1.0 and 0.1.1 as well as JSON.
      const value=typeof raw==='string'?JSON.parse(raw):raw;
      if(value && typeof value==='object') return {...defaults,...value};
    } catch {}
    return null;
  }
  const cfg=()=>readConfig('video_config')||{...defaults};
  function storeConfig(name,value) {
    const text=JSON.stringify(value);
    GM_setValue(name,text);
    if(GM_getValue(name,null)!==text) throw Error('Tampermonkey chưa lưu được cấu hình. Kiểm tra quyền lưu của tiện ích.');
  }
  function normalize(input) {
    const next={...input};
    const address=next.server.trim();
    let url;
    try { url=new URL(address.includes('://')?address:'http://'+address); } catch {}
    if(!url || !/^https?:$/.test(url.protocol)||url.username||url.password||url.search||url.hash||url.pathname!=='/'||!next.key)
      throw Error('Kiểm tra địa chỉ và khóa.');
    next.server=url.origin;
    if(![next.lang,next.target].every(s=>/^[a-zA-Z0-9-]{1,16}$/.test(s))) throw Error('Kiểm tra mã ngôn ngữ.');
    return next;
  }
  const label = 'GSTT Video';
  const states = new WeakMap();
  let busy = null, view = null, panel, button, lastPlayed;
  const cached = new Set();
  const message = err => err?.message || 'Không thể xử lý tệp.';
  function check(x) {
    if (x.stop || srcOf(x.video)!==x.src) throw Error('Đã hủy hoặc video đã đổi.');
  }
  function discard(x) { x.saved=null;cached.delete(x); }
  function progress(x,text) {
    x.status=text;
    if (view===x && x.notice) x.notice.textContent=text;
  }
  function api(c,path,data) {
    return new Promise((resolve,reject)=>{
      GM_xmlhttpRequest({
        url:c.server+path,method:data===undefined?'GET':'POST',anonymous:true,redirect:'error',
        headers:{'X-Key':c.key,'Content-Type':data instanceof Blob?'application/octet-stream':'application/json'},
        data:data instanceof Blob?data:JSON.stringify(data), timeout:60000,
        onload:r=>{
          let value;
          try {value=JSON.parse(r.responseText);} catch {reject(Error('Server trả dữ liệu không hợp lệ.'));return;}
          if(r.status>=200 && r.status<300) resolve(value);
          else reject(Error(value.error || 'GSTT HTTP '+r.status));
        },
        ontimeout:()=>reject(Error('GSTT trả lời quá chậm.')),
        onerror:()=>reject(Error('Không kết nối được GSTT. Kiểm tra Wi-Fi, địa chỉ và cổng.'))
      });
    });
  }
  function candidates(v) {
    const found=new Set();
    function add(s) {
      if(!s) return;
      try {
        const u=new URL(s,location.href);
        if(/^https?:$/.test(u.protocol) && !u.username && !u.password && !/\.mpd$/i.test(u.pathname)) found.add(u.href);
      } catch {}
    }
    add(srcOf(v));
    for(const e of v.querySelectorAll('source[src]')) add(e.src);
    for(const e of performance.getEntriesByType('resource').reverse()){
      if(/\.(mp4|webm|m4v|mov|mkv|m3u8)(?:[?#]|$)/i.test(e.name)) add(e.name);
    }
    return [...found].slice(0,15);
  }
  function mediaExt(a) {
    if(a.length>=12 && String.fromCharCode(...a.slice(4,8))==='ftyp') return 'mp4';
    if(a[0]===26 && a[1]===69 && a[2]===223 && a[3]===163) return 'webm';
    throw Error('Nguồn không phải MP4/WebM hoàn chỉnh. Chọn nguồn khác hoặc tệp đã tải.');
  }
  // No GSTT headers or login cookies on media downloads.
  function getBytes(x,url,limit,part='') {
    check(x);
    return new Promise((resolve,reject)=>{
      const bad = why => reject(Error(why));
      let req;
      req=GM_xmlhttpRequest({
        method:'GET',url,anonymous:true,responseType:'arraybuffer',timeout:240000,
        onprogress:e=>{
          if(e.total>limit || e.loaded>limit){bad(TOO_BIG);req?.abort();return;}
          if(!part) progress(x,'Đang tải · '+(e.loaded/MB).toFixed(1)+' MiB'+(e.total?' / '+(e.total/MB).toFixed(1):''));
        },
        onload:r=>{
          if(r.status!==200) return bad('Nguồn trả HTTP '+r.status+'. Cần tệp đầy đủ.');
          if(!r.response?.byteLength) return bad('Nguồn không có dữ liệu.');
          if(r.response.byteLength>limit) return bad(TOO_BIG);
          const h=r.responseHeaders||'';
          const size=Number(/^content-length:\s*(\d+)/im.exec(h)?.[1]);
          if(size && !/^content-encoding:/im.test(h) && size!==r.response.byteLength) return bad('Tệp tải chưa đủ.');
          if(/^content-type:\s*(text\/html|application\/json)/im.test(h)) return bad('Nguồn trả trang web. Chọn URL video khác.');
          resolve({bytes:new Uint8Array(r.response),url:r.finalUrl||url});
        },
        ontimeout:()=>bad('Hết thời gian tải video.'),
        onerror:()=>bad('Không tải được nguồn. Kiểm tra quyền tải, thử nguồn khác hoặc chọn tệp.'),
        onabort:()=>bad('Đã hủy tải.')
      });
      x.abort=()=>{bad('Đã hủy tải.');req?.abort();};
    });
  }
  async function download(x,url) {
    if(x.video.mediaKeys) throw Error('Không hỗ trợ video được bảo vệ.');
    const first=await getBytes(x,url,AUTO);
    check(x);
    const hls=new TextDecoder().decode(first.bytes.slice(0,16)).trimStart().startsWith('#EXTM3U');
    if(!hls){
      const ext=mediaExt(first.bytes);
      return {blob:new Blob([first.bytes],{type:'video/'+ext}),ext};
    }
    // Only VOD with one fMP4 initialization segment and self-contained fragments.
    if(first.bytes.length>2*MB) throw Error('Playlist quá lớn.');
    const lines=new TextDecoder().decode(first.bytes).split(/\r?\n/).map(l=>l.trim()).filter(Boolean);
    const maps=lines.filter(l=>l.startsWith('#EXT-X-MAP:'));
    const init=/URI="([^"]+)"/.exec(maps[0]||'')?.[1];
    if(lines.some(l=>/^#EXT-X-(?:KEY|SESSION-KEY|DISCONTINUITY|BYTERANGE|GAP|STREAM-INF|MEDIA:)/.test(l)) ||
       !lines.includes('#EXT-X-ENDLIST') || maps.length!==1 || !init || maps[0].includes('BYTERANGE'))
      throw Error('Chỉ hỗ trợ HLS đã kết thúc, fMP4 có tiếng, không mã hóa. Chọn tệp MP4/WebM nếu có.');
    const pieces=[init,...lines.filter(l=>!l.startsWith('#'))];
    if(pieces.length<2 || pieces.length>3000) throw Error('Số đoạn video ngoài giới hạn.');
    const buffers=[];
    let size=0;
    for(const [i,p] of pieces.entries()){
      const u=new URL(p,first.url);
      if(u.origin!==new URL(first.url).origin || u.username || u.password) throw Error('Không hỗ trợ đoạn HLS khác máy chủ.');
      progress(x,'Tải HLS · '+(i+1)+' / '+pieces.length);
      const {bytes}=await getBytes(x,u.href,AUTO-size,'hls');
      if(!i) mediaExt(bytes);
      else if(!['styp','moof','sidx','emsg'].includes(String.fromCharCode(...bytes.slice(4,8)))) throw Error('Đoạn HLS không phải fMP4.');
      size+=bytes.length;buffers.push(bytes);
    }
    return {blob:new Blob(buffers,{type:'video/mp4'}),ext:'mp4'};
  }
  async function upload(x,c,file) {
    if(!file.size || file.size>MAX) throw Error('Chọn tệp không rỗng, tối đa 4 GiB.');
    check(x);
    const {token}=await api(c,'/upload/start',{});
    let complete=false;
    try {
      let offset=0;
      while(offset<file.size) {
        check(x);
        const chunk=file.slice(offset,offset+MB);
        const ack=await api(c,'/upload/'+token+'?offset='+offset,chunk);
        offset+=chunk.size;
        if(ack.offset!==offset) throw Error('Server chưa nhận đúng số byte.');
        progress(x,'Đang gửi · '+Math.floor(offset*100/file.size)+'%');
      }
      check(x);
      const job=await api(c,'/job',{upload:token,size:offset,position:x.video.currentTime,lang:c.lang,target:c.target});
      complete=true;
      return job;
    } finally {
      if(!complete) await api(c,'/upload/'+token+'?cancel',{}).catch(()=>{});
    }
  }
  function attach(x,cues) {
    check(x);
    const v=x.video;
    const t=[...v.textTracks].find(a=>a.label===label)||v.addTextTrack('subtitles',label,x.target);
    t.mode='showing';
    for(const cue of [...(t.cues||[])]) t.removeCue(cue);
    for(const a of cues) if(a.e>a.s && (a.t||a.o)) t.addCue(new VTTCue(a.s,a.e,a.t||a.o));
    x.track=t;x.cues=cues;
  }
  async function run(x,input) {
    if(busy) return;
    const c=cfg();
    if(!c.server||!c.key) return settings(x);
    busy=x;x.stop=false;x.target=c.target;
    progress(x,'Kiểm tra GSTT…');redraw(x);
    try {
      if(!(await api(c,'/ping')).upload) throw Error('Cần GSTT Server v0.6 trở lên.');
      check(x);
      if(typeof input==='string') {
        for (const old of cached) discard(old);
        progress(x,'Đang tải toàn bộ video…');
        const result=await download(x,input);
        check(x);
        x.saved=result;cached.add(x);input=result.blob;
      }
      x.abort=null;
      progress(x,'Tải xong · chuẩn bị gửi '+(input.size/MB).toFixed(1)+' MiB');
      let job=await upload(x,c,input);
      x.job=job.id;
      let count=0;
      while(job.status!=='done'){
        check(x);
        if(['error','cancelled'].includes(job.status)) throw Error(job.error||'Đã hủy');
        if(job.available && job.available!==count) {
          const partial=await api(c,'/cues/'+job.id);
          attach(x,partial.cues);count=partial.cues.length;
        }
        progress(x,({queued:'Chờ xử lý',downloading:'Tách âm thanh',transcribing:'Nhận dạng',translating:'Dịch'})[job.status]+' · '+(job.progress||0)+'% · '+count+' câu');
        await wait(1000);
        job=await api(c,'/job/'+job.id);
      }
      const doc=await api(c,'/cues/'+job.id);
      attach(x,doc.cues);
      progress(x,'Hoàn tất · '+doc.cues.length+' câu. '+(job.warn||''));
    } catch(e) {
      if(x.job && (x.stop || srcOf(x.video)!==x.src)) await api(c,'/cancel/'+x.job,{}).catch(()=>{});
      progress(x,message(e));
    } finally {
      busy=null;x.abort=null;x.job=null;redraw(x);
    }
  }
  function save(blob,name) {
    const a=document.createElement('a');
    a.href=URL.createObjectURL(blob);a.download=name;
    a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
  }
  function srt(cues) {
    function ts(s) {
      const n=Math.round(s*1000),pad=(v,k=2)=>String(Math.floor(v)).padStart(k,'0');
      return pad(n/3600000)+':'+pad(n/60000%60)+':'+pad(n/1000%60)+','+pad(n%1000,3);
    }
    return '\ufeff'+cues.map((a,i)=>(i+1)+'\n'+ts(a.s)+' --> '+ts(a.e)+'\n'+(a.t||a.o)+'\n\n').join('');
  }
  function nativeDownload(x,url) {
    if(busy || x.video.mediaKeys) return;
    if(/\.m3u8([?#]|$)/i.test(url)) return progress(x,'Dùng Tải và gửi cho playlist fMP4.');
    const ext=/\.(mp4|webm|mkv|m4v|mov)(?:[?#]|$)/i.exec(url)?.[1]||'mp4';
    busy=x;x.stop=false;progress(x,'Đang tải xuống thiết bị…');redraw(x);
    const finish=text=>{
      if(busy!==x) return;
      busy=null;x.abort=null;progress(x,text);redraw(x);
    };
    try {
      const task=GM_download({
        url,name:'GSTT-'+Date.now()+'.'+ext,anonymous:true,saveAs:true,conflictAction:'uniquify',
        onload:()=>finish('Đã tải. Bấm Chọn tệp đã tải để gửi.'),
        onprogress:e=>progress(x,'Đang tải xuống · '+Math.floor(e.loaded/MB)+' MiB'),
        onerror:e=>finish('Không tải được ('+(e.error||'lỗi')+'). Kiểm tra quyền tải của Tampermonkey.'),
        ontimeout:()=>finish('Hết thời gian tải.')
      });
      if(busy===x) x.abort=()=>{task?.abort?.();finish('Đã dừng tải.');};
    } catch {finish('Tampermonkey không hỗ trợ tải xuống trên thiết bị này.');}
  }
  function el(parent,tag,text,css='') {
    const n=document.createElement(tag);n.textContent=text;n.style.cssText=css;parent.appendChild(n);return n;
  }
  function action(box,title,fn,primary=false) {
    const b=el(box,'button',title,primary?'background:#006d62;color:white':'');
    b.type='button';b.onclick=e=>{if(e.isTrusted)fn();};return b;
  }
  function host() {
    const f=document.fullscreenElement;
    return f && !['VIDEO','IFRAME'].includes(f.tagName)?f:document.documentElement;
  }
  function close() {panel?.remove();panel=null;view=null;}
  function card(x,title) {
    close();view=x;
    panel=el(host(),'div','','all:initial;position:fixed;inset:0;z-index:2147483647;background:#08142199;display:grid;place-items:center');
    const root=panel.attachShadow({mode:'closed'});
    el(root,'style','section{font:15px/1.4 system-ui,sans-serif;color:#142c38;background:white;padding:16px;border-radius:16px;box-sizing:border-box;width:min(430px,94vw);max-height:90vh;overflow:auto;box-shadow:0 14px 42px #0004}button,input,select{box-sizing:border-box;width:100%;display:block;min-height:44px;border:1px solid #cbd9dc;border-radius:10px;margin:7px 0;background:#f1f6f7;color:#163640;font:inherit;padding:9px;cursor:pointer}input,select{background:white}h3{margin:2px 0 12px;font-size:18px}p{margin:8px 0;font-size:14px;overflow-wrap:anywhere}');
    const box=el(root,'section','');
    action(box,'Đóng',close).style.cssText='float:right;width:auto;margin:0 0 6px 8px;min-height:34px;padding:5px 10px';
    el(box,'h3',title);
    x.notice=el(box,'p',x.status||'','clear:both;background:#edf6f4;color:#125248;padding:9px;border-radius:9px');
    x.notice.setAttribute('role','status');
    for(const type of ['click','dblclick','touchstart','touchend','keydown','keyup']) panel.addEventListener(type,e=>e.stopPropagation());
    return box;
  }
  function settings(x) {
    const box=card(x,'GSTT Video · Cài đặt');
    const draft=readConfig('video_draft');
    const c=draft||cfg(),fields={};
    const read=()=>Object.fromEntries(Object.entries(fields).map(([k,n])=>[k,n.value.trim()]));
    function remember() {
      try {
        storeConfig('video_draft',read());
        progress(x,'Đã nhớ bản nháp trên thiết bị. Bấm Lưu để sử dụng.');
      } catch(e) {progress(x,message(e));}
    }
    progress(x,draft?'Đã khôi phục thông tin vừa nhập.':'Cài đặt lưu riêng trong Tampermonkey trên thiết bị này.');
    for(const [k,title] of [['server','Địa chỉ server và cổng'],['key','Khóa GSTT'],['lang','Ngôn ngữ nguồn'],['target','Dịch sang']]) {
      const field=el(box,'label',title);
      const input=fields[k]=el(field,'input','');
      input.type=k==='key'?'password':'text';input.autocomplete='off';
      input.value=c[k]||'';
      input.autocapitalize='none';input.spellcheck=false;
      input.addEventListener('input',remember);
      if(k==='server') input.placeholder='192.168.1.5:8765';
    }
    function save() {
      const next=normalize(read());
      storeConfig('video_config',next);
      GM_setValue('video_draft','');
      fields.server.value=next.server;
      return next;
    }
    action(box,'Lưu và mở DL',()=>{
      try {
        save();
        progress(x,'Đã lưu trên thiết bị.');
        if(x.video) show(x);
      } catch(e) {progress(x,message(e));}
    },true);
    action(box,'Lưu và kiểm tra kết nối',async()=>{
      try {
        const next=save();
        progress(x,'Đã lưu. Đang kiểm tra kết nối…');
        if(!(await api(next,'/ping')).upload) throw Error('Cần GSTT Server v0.6 trở lên.');
        const {token}=await api(next,'/upload/start',{});
        await api(next,'/upload/'+token+'?cancel',{});
        if(x.notice?.parentNode===box){progress(x,'Đã lưu. Kết nối thành công.');if(x.video) show(x);}
      } catch(e) {if(x.notice?.parentNode===box) progress(x,message(e));}
    });
    if(cfg().key) action(box,'Khôi phục thông tin đã lưu',()=>{
      GM_setValue('video_draft','');settings(x);
    });
  }
  function redraw(x) {if(view===x) show(x);}
  function show(x) {
    const box=card(x,'GSTT Video · DL');
    if(busy){
      if(busy===x) action(box,'Hủy tác vụ',()=>{x.stop=true;x.abort?.();});
      else progress(x,'Đang xử lý video khác.');
      return;
    }
    if(x.track) {
      action(box,x.track.mode==='showing'?'Ẩn phụ đề':'Hiện phụ đề',()=>{
        x.track.mode=x.track.mode==='showing'?'hidden':'showing';redraw(x);
      });
      action(box,'Lưu phụ đề SRT',()=>save(new Blob([srt(x.cues)],{type:'application/x-subrip'}),'GSTT-video.srt'));
    }
    if(x.saved) {
      action(box,'Lưu bản video đã tải',()=>save(x.saved.blob,'GSTT-'+Date.now()+'.'+x.saved.ext));
      action(box,'Gửi lại bản đã tải',()=>run(x,x.saved.blob));
      action(box,'Bỏ bản tạm khỏi bộ nhớ',()=>{discard(x);redraw(x);});
    }
    const list=candidates(x.video);
    el(box,'p','Tải và gửi sẽ chuyển cả video tới '+(cfg().server||'server GSTT')+'. Nếu bật dịch, Google nhận văn bản. Chỉ dùng cho nội dung được phép tải.');
    if(list.length && !x.video.mediaKeys) {
      const select=el(box,'select','');
      for(const [i,u] of list.entries()){
        const a=new URL(u);
        el(select,'option',(i+1)+'. '+(u===x.src?'Đang phát · ':'')+a.host+a.pathname.slice(-40)).value=String(i);
      }
      const pick=()=>list[Number(select.value)];
      action(box,'Tải và gửi toàn bộ',()=>run(x,pick()),true);
      el(box,'p','Tải tạm tối đa '+AUTO/MB+' MiB. Với tệp lớn, tải xuống rồi chọn lại tệp.');
      action(box,'Tải xuống thiết bị',()=>nativeDownload(x,pick()));
    } else el(box,'p','Không có URL trực tiếp khả dụng. Có thể chọn tệp trên máy.');
    action(box,'Chọn tệp đã tải để gửi · tối đa 4 GiB',()=>{
      const f=document.createElement('input');f.type='file';f.accept='.mp4,.webm,.mov,.m4v,.mkv,.mp3,.m4a,.wav,.ogg';
      f.onchange=()=>{if(f.files[0] && srcOf(x.video)===x.src) run(x,f.files[0]);};
      f.click();
    });
    action(box,'Cài đặt GSTT Video',()=>settings(x));
  }
  function openVideo(v) {
    let x=states.get(v);
    if(!x || x.src!==srcOf(v)){
      x={video:v,src:srcOf(v),status:'Chọn đúng nguồn video trước khi tải.'};
      states.set(v,x);
    }
    if(!cfg().key) settings(x); else show(x);
  }
  let anchor;
  function position(r) {
    const cc=document.getElementById('gstt2-btn');
    if(cc!==anchor){
      follow.disconnect();
      anchor=cc;
      if(cc) follow.observe(cc,{attributes:true,attributeFilter:['style','class']});
    }
    const rect=cc?.getBoundingClientRect();
    const visible=rect?.width>0 && rect.height>0;
    const left=visible ? rect.left+(rect.width-44)/2 : Math.min(innerWidth,r.right)-52;
    const top=visible ? rect.top : Math.max(4,r.top+r.height*.28-22);
    const below=(visible ? rect.bottom : top+44)+8;
    // Only flip above CC when there is no room below it in the viewport.
    const y=visible && below+42>innerHeight-4 ? top-50 : below;
    button.style.left=Math.max(4,Math.min(innerWidth-48,left))+'px';
    button.style.top=Math.max(4,Math.min(innerHeight-46,y))+'px';
  }
  const follow=new MutationObserver(tick);
  function tick(){
    for (const x of cached) if(!x.video.isConnected || srcOf(x.video)!==x.src) discard(x);
    const videos=[...document.querySelectorAll('video')].map(v=>({v,r:v.getBoundingClientRect()}))
      .filter(({r})=>r.width>=180 && r.height>=90 && r.bottom>0 && r.right>0 && r.left<innerWidth && r.top<innerHeight);
    const score=({v,r})=>r.width*r.height*(v.paused?1:4)*(v===lastPlayed?2:1);
    const item=videos.sort((a,b)=>score(b)-score(a))[0];
    if(!item){button?.remove();return;}
    const {v,r}=item;
    const prev=states.get(v);
    if(prev && prev.src!==srcOf(v)){
      prev.stop=true;prev.abort?.();discard(prev);
      if(prev.track) prev.track.mode='disabled';
      if(view===prev) close();
      states.delete(v);
    }
    if(!button) {
      button=document.createElement('button');
      button.type='button';button.title='GSTT Video · Tải và gửi';
      button.style.cssText='all:initial;position:fixed;z-index:2147483645;background:#00584fe8;color:white;font:bold 15px/42px system-ui;text-align:center;border-radius:12px;width:44px;height:42px;cursor:pointer;box-shadow:0 2px 8px #0004';
    }
    button.textContent=busy?'…':'DL';
    button.onclick=e=>{e.stopPropagation();e.preventDefault();if(e.isTrusted) openVideo(busy?.video||v);};
    position(r);
    if(button.parentNode!==host()) host().appendChild(button);
  }
  document.addEventListener('play',e=>{if(e.target.tagName==='VIDEO')lastPlayed=e.target;},true);
  if(window.top===window) GM_registerMenuCommand('GSTT Video · Cài đặt',()=>settings({}));
  window.addEventListener('resize',tick);
  document.addEventListener('fullscreenchange',tick);
  setInterval(tick,700);
})();
