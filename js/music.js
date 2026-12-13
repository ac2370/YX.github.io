/* =========================================================================
 * js/music.js — 音乐
 *
 * 两条来源：
 *   本地曲库：IndexedDB（miya_music_v1：tracks 元数据 + blobs 音频）
 *   在线：走自己的 Netlify 函数 /.netlify/functions/music 代理网易云，
 *        扫码登录后直接读这个账号的歌单（VIP 也能拿 320k）
 * 播放器是模块级单例 <audio>，切页面不断；桌面第二页的小播放器共用它
 * ========================================================================= */
(function () {
  'use strict';
  var Miya = window.Miya;
  if (!Miya || !Miya.register) return;

  var esc = Miya.esc || function (s) { return String(s == null ? '' : s); };
  var DB_NAME = 'miya_music_v1';
  var KEY_KEY = 'music.key';
  var FN = '/.netlify/functions/music';

  /* ======================= 图标 ======================= */
  function svg(d, w) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (w || 1.6) +
      '" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>';
  }
  var IC = {
    search: svg('<circle cx="11" cy="11" r="6.4"/><path d="M15.8 15.8 20 20"/>'),
    play: svg('<path d="M8.4 6.4v11.2L18 12z"/>', 1.5),
    pause: svg('<path d="M9 6.6v10.8M15 6.6v10.8"/>', 1.9),
    prev: svg('<path d="M18 6.4v11.2L9 12z"/><path d="M5.4 6.2v11.6"/>'),
    next: svg('<path d="M6 6.4v11.2L15 12z"/><path d="M18.6 6.2v11.6"/>'),
    plus: svg('<path d="M12 5.2v13.6M5.2 12h13.6"/>', 1.9),
    trash: svg('<path d="M4.6 6.8h14.8"/><path d="M9.4 6.8V4.9a1.2 1.2 0 0 1 1.2-1.2h2.8a1.2 1.2 0 0 1 1.2 1.2v1.9"/><path d="M6.6 6.8 7.5 19a1.6 1.6 0 0 0 1.6 1.5h5.8a1.6 1.6 0 0 0 1.6-1.5l.9-12.2"/>'),
    note: svg('<path d="M9 18.4V6.2l9-2v12"/><circle cx="6.6" cy="18.6" r="2.4"/><circle cx="15.6" cy="16.6" r="2.4"/>'),
    back: svg('<path d="M14.4 5.6 8 12l6.4 6.4"/>', 1.8),
    loop: svg('<path d="M4.6 10.2a5 5 0 0 1 5-4.6h6.2"/><path d="M19.4 13.8a5 5 0 0 1-5 4.6H8.2"/><path d="M13.6 3.4 16 5.6l-2.4 2.2"/><path d="M10.4 20.6 8 18.4l2.4-2.2"/>'),
    gear: svg('<path d="M4 9.2h9"/><path d="M18 9.2h2"/><circle cx="16" cy="9.2" r="2.1"/><path d="M4 14.8h4"/><path d="M13 14.8h7"/><circle cx="11" cy="14.8" r="2.1"/>', 1.7),
    cloud: svg('<path d="M8.4 18.4h8.2a3.2 3.2 0 0 0 .3-6.4 4.4 4.4 0 0 0-8.1-1.2 3.3 3.3 0 0 0-.4 7.6z"/>'),
    exit: svg('<path d="M14.6 8.2V6.4a1.8 1.8 0 0 0-1.8-1.8H6.4a1.8 1.8 0 0 0-1.8 1.8v11.2a1.8 1.8 0 0 0 1.8 1.8h6.4a1.8 1.8 0 0 0 1.8-1.8v-1.8"/><path d="M10 12h9.4"/><path d="M17 9.4 19.6 12 17 14.6"/>')
  };

  /* ======================= 状态 ======================= */
  var S = {
    host: null,
    page: 'home',
    tracks: [],
    online: [],
    results: [],
    playlists: [],
    list: null,
    nc: null,
    qr: null,
    qrState: '',
    qrTimer: 0,
    draftCookie: '',
    q: '',
    busy: '',
    err: '',
    cur: null,
    queue: [],
    qi: 0,
    playing: false,
    time: 0,
    dur: 0,
    mode: 'sequence',
    lyric: '',
    connected: true
  };

  var audio = new Audio();
  audio.preload = 'metadata';
  audio.style.display = 'none';
  document.body.appendChild(audio);
  var blobUrl = '';

  /* ======================= IndexedDB ======================= */
  var dbP = null;
  function openDB() {
    if (dbP) return dbP;
    dbP = new Promise(function (res, rej) {
      if (!window.indexedDB) { rej(new Error('这台不支持本地曲库')); return; }
      var req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = function (e) {
        var d = e.target.result;
        if (!d.objectStoreNames.contains('tracks')) d.createObjectStore('tracks', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('blobs')) d.createObjectStore('blobs');
      };
      req.onsuccess = function () { res(req.result); };
      req.onerror = function () { rej(req.error || new Error('打开曲库失败')); };
    });
    return dbP;
  }

  function allTracks() {
    return openDB().then(function (d) {
      return new Promise(function (res, rej) {
        var r = d.transaction('tracks', 'readonly').objectStore('tracks').getAll();
        r.onsuccess = function () {
          var list = r.result || [];
          list.forEach(function (x) { if (!x.source) x.source = 'local'; });
          list.sort(function (a, b) { return (b.addedAt || 0) - (a.addedAt || 0); });
          res(list);
        };
        r.onerror = function () { rej(r.error); };
      });
    });
  }

  function putTrack(meta, blob) {
    return openDB().then(function (d) {
      return new Promise(function (res, rej) {
        var t = d.transaction(['tracks', 'blobs'], 'readwrite');
        t.objectStore('tracks').put(meta);
        if (blob) t.objectStore('blobs').put(blob, meta.id);
        t.oncomplete = function () { res(true); };
        t.onerror = function () { rej(t.error); };
      });
    });
  }

  function delTrack(id) {
    return openDB().then(function (d) {
      return new Promise(function (res, rej) {
        var t = d.transaction(['tracks', 'blobs'], 'readwrite');
        t.objectStore('tracks').delete(id);
        t.objectStore('blobs').delete(id);
        t.oncomplete = function () { res(true); };
        t.onerror = function () { rej(t.error); };
      });
    });
  }

  function getBlob(id) {
    return openDB().then(function (d) {
      return new Promise(function (res, rej) {
        var r = d.transaction('blobs', 'readonly').objectStore('blobs').get(id);
        r.onsuccess = function () { res(r.result || null); };
        r.onerror = function () { rej(r.error); };
      });
    });
  }

  function patchMeta(id, patch) {
    return openDB().then(function (d) {
      return new Promise(function (res) {
        var st = d.transaction('tracks', 'readwrite').objectStore('tracks');
        var g = st.get(id);
        g.onsuccess = function () {
          var m = g.result;
          if (!m) { res(null); return; }
          Object.keys(patch).forEach(function (k) { m[k] = patch[k]; });
          st.put(m);
          res(m);
        };
        g.onerror = function () { res(null); };
      });
    });
  }

  /* ======================= 网易云代理 ======================= */
  function muKey() {
    var k = Miya.store.get(KEY_KEY, '');
    if (k && /^[A-Za-z0-9_-]{16,80}$/.test(k)) return k;
    var a = new Uint8Array(16);
    if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(a);
    else for (var i = 0; i < 16; i++) a[i] = Math.floor(Math.random() * 256);
    k = Array.prototype.map.call(a, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
    Miya.store.set(KEY_KEY, k);
    return k;
  }

  function errText(d) {
    var map = {
      need_key: '这台还没跟后端连上',
      bad_key: '这台设备的钥匙对不上，清一下本站数据再试',
      not_logged_in: '还没登录网易云',
      qr_fail: '网易云没给二维码，一会儿再试',
      no_key: '二维码过期了，刷新一下',
      bad_cookie: '贴的内容里没有 MUSIC_U',
      cookie_invalid: '这个 Cookie 不认，可能过期了',
      playlist_fail: '歌单没拉到',
      detail_fail: '歌单详情没拉到',
      url_fail: '拿不到播放地址',
      proxy_error: '代理出错了'
    };
    if (!d) return '接口没通';
    return map[d.error] || d.note || d.message || d.error || '出错了';
  }

  function fn(action, params, post) {
    var qs = 'action=' + encodeURIComponent(action);
    Object.keys(params || {}).forEach(function (k) {
      if (params[k] != null && params[k] !== '') qs += '&' + k + '=' + encodeURIComponent(params[k]);
    });
    var init = { headers: { 'x-miya-key': muKey() } };
    if (post) {
      init.method = 'POST';
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(post);
    }
    return fetch(FN + '?' + qs, init).then(function (r) {
      return r.json().catch(function () { return null; });
    }).then(function (d) {
      if (!d) {
        S.connected = false;
        throw new Error('接口没通，要先把这个包部署到 Netlify');
      }
      S.connected = true;
      if (d.error) throw new Error(errText(d));
      return d;
    });
  }

  /* ======================= 播放 ======================= */
  function fmt(t) {
    t = Math.max(0, Math.floor(t || 0));
    return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0');
  }

  function stopAudio() {
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    if (blobUrl) { URL.revokeObjectURL(blobUrl); blobUrl = ''; }
  }

  function playUrlOf(track) {
    if (!track || !track.nid) return Promise.resolve('');
    return fn('url', { id: track.nid }).then(function (d) {
      return d && d.url ? d.url : '';
    });
  }

  function lyricOf(track) {
    if (!track || !track.nid) return Promise.resolve('');
    return fn('lyric', { id: track.nid }).then(function (d) {
      return (d && d.lyric) || '';
    }).catch(function () { return ''; });
  }

  function playTrack(track) {
    if (!track) return;
    S.cur = track;
    S.err = '';
    S.time = 0;
    S.dur = track.duration || 0;
    if (track.lyrics) S.lyric = track.lyrics;

    stopAudio();
    S.playing = false;
    paint();

    var go = function (url) {
      if (!url) {
        S.err = '这首拿不到播放地址，可能要会员';
        S.playing = false;
        paint();
        return;
      }
      audio.src = url;
      var p = audio.play();
      if (p && p.catch) {
        p.catch(function () {
          S.playing = false;
          S.err = '浏览器拦了自动播放，点一下播放键';
          paint();
        });
      }
      S.playing = true;
      paint();
    };

    if (track.source !== 'online') {
      getBlob(track.id).then(function (b) {
        if (!b) { S.err = '这个文件不在了'; paint(); return; }
        blobUrl = URL.createObjectURL(b);
        go(blobUrl);
        patchMeta(track.id, { lastPlayedAt: Date.now() });
      }).catch(function () { S.err = '读不到本地文件'; paint(); });
      return;
    }

    playUrlOf(track).then(go).catch(function (e) {
      S.err = e && e.message ? e.message : '在线地址不通';
      paint();
    });
  }

  function togglePlay() {
    if (!S.cur) {
      if (S.tracks.length) playTrack(S.tracks[0]);
      return;
    }
    if (audio.paused) {
      audio.play().then(function () { S.playing = true; paint(); }).catch(function () {});
    } else {
      audio.pause();
      S.playing = false;
      paint();
    }
  }

  function step(dir) {
    var q = S.queue && S.queue.length ? S.queue : S.tracks;
    if (!q.length) return;
    var i = S.qi >= 0 && S.qi < q.length ? S.qi : 0;
    if (S.mode === 'shuffle') i = Math.floor(Math.random() * q.length);
    else {
      i = i + dir;
      if (i >= q.length) i = 0;
      if (i < 0) i = q.length - 1;
    }
    S.qi = i;
    var t = q[i];
    S.lyric = '';
    playTrack(t);
    if (t.source === 'online') lyricOf(t).then(function (l) { S.lyric = l; if (S.page === 'player') paint(); });
  }

  audio.addEventListener('timeupdate', function () {
    S.time = audio.currentTime || 0;
    if (S.page === 'player' && S.host) {
      var bar = S.host.querySelector('[data-prog]');
      var cur = S.host.querySelector('[data-ctime]');
      if (bar && S.dur) bar.style.width = Math.min(100, (S.time / S.dur) * 100) + '%';
      if (cur) cur.textContent = fmt(S.time);
    }
    paintHome();
  });

  audio.addEventListener('loadedmetadata', function () {
    if (audio.duration && isFinite(audio.duration)) {
      S.dur = audio.duration;
      var d = S.host && S.host.querySelector('[data-dtime]');
      if (d) d.textContent = fmt(S.dur);
      paintHome();
    }
  });

  audio.addEventListener('ended', function () {
    if (S.mode === 'one') {
      audio.currentTime = 0;
      audio.play().catch(function () {});
      return;
    }
    step(1);
  });

  audio.addEventListener('pause', function () {
    S.playing = false;
    if (S.page === 'player') paint();
    paintHome();
  });

  audio.addEventListener('play', function () {
    S.playing = true;
    if (S.page === 'player') paint();
    paintHome();
  });

  /* ======================= 导入 ======================= */
  function parseName(name) {
    var base = String(name || '').replace(/\.[^.]+$/, '');
    var parts = base.split(/\s*[-–—]\s*/);
    if (parts.length >= 2) return { artist: parts[0].trim(), title: parts.slice(1).join(' - ').trim() };
    return { title: base.trim(), artist: '未知' };
  }

  function readDuration(file) {
    return new Promise(function (res) {
      var u = URL.createObjectURL(file);
      var a = new Audio();
      a.preload = 'metadata';
      var done = function (v) { URL.revokeObjectURL(u); res(v || 0); };
      a.onloadedmetadata = function () { done(a.duration); };
      a.onerror = function () { done(0); };
      setTimeout(function () { done(a.duration || 0); }, 4000);
      a.src = u;
    });
  }

  function importFiles(files) {
    var list = Array.prototype.slice.call(files || []);
    if (!list.length) return;

    S.busy = '正在读 ' + list.length + ' 个文件';
    paint();

    var i = 0;
    var stepOne = function () {
      if (i >= list.length) {
        S.busy = '';
        reload();
        Miya.toast('放进去 ' + list.length + ' 首');
        return;
      }
      var f = list[i++];
      var info = parseName(f.name);
      readDuration(f).then(function (sec) {
        return putTrack({
          id: 'l_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
          title: info.title || f.name,
          artist: info.artist,
          album: '',
          duration: Math.round(sec || 0),
          coverUrl: '',
          liked: false,
          addedAt: Date.now(),
          size: f.size || 0
        }, f);
      }).then(stepOne).catch(stepOne);
    };
    stepOne();
  }

  function reload() {
    return allTracks().then(function (list) {
      S.tracks = list;
      paint();
    }).catch(function (e) {
      S.err = e && e.message ? e.message : '读曲库失败';
      paint();
    });
  }

  /* ======================= 账号 ======================= */
  function ncStatus() {
    return fn('status').then(function (d) {
      S.nc = d;
      paint();
      if (d.loggedIn) loadPlaylists();
      return d;
    }).catch(function (e) {
      S.nc = { loggedIn: false, note: e.message };
      paint();
      return S.nc;
    });
  }

  function loadPlaylists() {
    return fn('playlists').then(function (d) {
      S.playlists = d.list || [];
      paint();
    }).catch(function (e) {
      S.err = e.message;
      paint();
    });
  }

  function startQr() {
    clearInterval(S.qrTimer);
    S.qr = null;
    S.qrState = '正在要二维码';
    paint();

    fn('qr').then(function (d) {
      S.qr = { key: d.key, url: d.url, svg: d.svg || '' };
      S.qrState = '等手机网易云扫这个码';
      paint();
      S.qrTimer = setInterval(function () { pollQr(d.key); }, 2000);
    }).catch(function (e) {
      S.qrState = e.message;
      paint();
    });
  }

  function pollQr(key) {
    fn('qrcheck', { key: key }).then(function (d) {
      var code = Number(d.code || 0);
      if (code === 803) {
        clearInterval(S.qrTimer);
        S.qr = null;
        if (d.loggedIn) {
          S.nc = { loggedIn: true, me: d.me };
          S.page = 'home';
          paint();
          Miya.toast('登录上了');
          loadPlaylists();
        } else {
          S.qrState = '扫上了但没拿到凭据，换一个码再试';
          paint();
        }
        return;
      }
      if (code === 802) { S.qrState = '扫到了，在手机上点确认'; paint(); return; }
      if (code === 800) {
        clearInterval(S.qrTimer);
        S.qrState = '二维码过期了，点一下换一个';
        S.qr = null;
        paint();
      }
    }).catch(function () {});
  }

  /* 用户经常整行复制请求头，会带上「Cookie:」前缀；也有人只复制了 MUSIC_U
     的值。这里先归一化，后端再按标准 Cookie 校验，少让人白试一遍。 */
  function normalizeCookie(raw) {
    var v = String(raw || '').trim();
    v = v.replace(/^(?:cookie|set-cookie)\s*:\s*/i, '');
    v = v.replace(/\r?\n+/g, '; ');
    if (!/MUSIC_U\s*=/i.test(v) && /^[A-Za-z0-9_\-%+/=.]{20,}$/.test(v)) v = 'MUSIC_U=' + v;
    return v;
  }

  function saveCookie() {
    var v = normalizeCookie(S.draftCookie);
    if (!v) { Miya.toast('先把 Cookie 贴上'); return; }
    if (!/MUSIC_U\s*=/.test(v)) {
      S.err = '要贴整条 Cookie（里面要有 MUSIC_U=...），不是只贴字段名';
      paint();
      return;
    }
    S.busy = '正在认这个 Cookie';
    paint();
    fn('cookie', null, { cookie: v }).then(function (d) {
      S.busy = '';
      S.nc = { loggedIn: true, me: d.me };
      S.draftCookie = '';
      S.page = 'home';
      paint();
      Miya.toast('登录上了');
      loadPlaylists();
    }).catch(function (e) {
      S.busy = '';
      S.err = e.message;
      paint();
    });
  }

  function logout() {
    fn('logout').then(function () {
      S.nc = { loggedIn: false };
      S.playlists = [];
      S.list = null;
      paint();
      Miya.toast('退出了');
    }).catch(function () {});
  }

  function openList(id) {
    S.page = 'list';
    S.list = { id: id, name: '', tracks: [], busy: true };
    paint();
    fn('playlist', { id: id }).then(function (d) {
      S.list = {
        id: d.id, name: d.name, coverUrl: d.coverUrl, count: d.count,
        tracks: d.tracks || [], busy: false
      };
      paint();
    }).catch(function (e) {
      S.list = { id: id, name: '', tracks: [], busy: false, err: e.message };
      paint();
    });
  }

  function doSearch() {
    var q = S.q;
    if (!q) return;

    S.results = S.tracks.filter(function (t) {
      return (t.title + ' ' + (t.artist || '')).toLowerCase().indexOf(q.toLowerCase()) >= 0;
    });
    var online = S.nc && S.nc.loggedIn;
    S.busy = online ? '正在搜「' + q + '」' : '';
    paint();

    if (!online) return;

    fn('search', { q: q }).then(function (d) {
      S.busy = '';
      S.online = d.songs || [];
      paint();
    }).catch(function (e) {
      S.busy = '';
      S.err = e.message;
      S.online = [];
      paint();
    });
  }

  /* ======================= 页面 ======================= */
  function thumb(url, text) {
    if (url) return '<img src="' + esc(url) + '" alt="" loading="lazy">';
    return '<i>' + esc(String(text || '♪').slice(0, 1)) + '</i>';
  }

  function trackRow(t) {
    var on = S.cur && S.cur.id === t.id;
    return [
      '<button class="mu-item' + (on ? ' is-on' : '') + '" type="button" data-play="' + esc(t.id) + '">',
      '  <span class="mu-item-cover">' + thumb(t.coverUrl, t.title) + '</span>',
      '  <span class="mu-item-main">',
      '    <b>' + esc(t.title) + '</b>',
      '    <em>' + esc(t.artist || '未知') + (t.duration ? ' · ' + fmt(t.duration) : '') + '</em>',
      '  </span>',
      t.source === 'online' ? '<span class="mu-tag">云</span>' : '',
      t.source === 'local'
        ? '<span class="mu-item-more" data-del="' + esc(t.id) + '" data-role="del">' + IC.trash + '</span>'
        : '',
      '</button>'
    ].join('');
  }

  function ncCardHTML() {
    var nc = S.nc;
    if (nc === null) {
      return '<div class="mu-nc"><div class="mu-nc-hd"><span class="mu-nc-txt"><b>网易云</b><em>正在连接…</em></span></div></div>';
    }
    if (!nc.loggedIn) {
      return [
        '<button class="mu-nc" type="button" data-nclogin>',
        '  <span class="mu-nc-ic">' + IC.cloud + '</span>',
        '  <span class="mu-nc-txt"><b>登录网易云</b><em>' + esc(nc.note || '扫码后就能听自己的歌单，VIP 也可以') + '</em></span>',
        '  <span class="mu-nc-go">登录</span>',
        '</button>'
      ].join('');
    }

    var me = nc.me || {};
    return [
      '<div class="mu-nc is-in">',
      '  <div class="mu-nc-hd">',
      '    <span class="mu-nc-av">' + thumb(me.avatar, me.nickname) + '</span>',
      '    <span class="mu-nc-txt"><b>' + esc(me.nickname || '已登录') + '</b>',
      '      <em>' + (me.vip ? '黑胶 VIP' : '普通账号') + '</em></span>',
      '    <button class="mu-nc-exit" type="button" data-nclogout aria-label="退出登录">' + IC.exit + '</button>',
      '  </div>',
      S.playlists.length
        ? '<div class="mu-pl">' + S.playlists.slice(0, 8).map(function (p) {
          return '<button class="mu-pl-one" type="button" data-nclist="' + esc(p.id) + '">' +
            '<span class="mu-pl-cover">' + thumb(p.coverUrl, p.name) + '</span>' +
            '<span class="mu-pl-name">' + esc(p.name) + '</span>' +
            '<span class="mu-pl-n">' + (p.count || '') + '</span></button>';
        }).join('') + '</div>'
        : '<p class="mu-nc-hint">还没拉到歌单</p>',
      '</div>'
    ].join('');
  }

  function homeHTML() {
    var q = S.q;
    var hits = q ? S.results.concat(S.online) : [];

    var body;
    if (q) {
      body = (S.busy ? '<div class="mu-busy"><span class="dy-spin"></span>' + esc(S.busy) + '</div>' : '')
        + (hits.length
          ? '<div class="mu-sec">搜索结果<i>' + hits.length + '</i></div>' + hits.map(trackRow).join('')
          : (S.busy ? '' : '<div class="mu-sec">搜索结果</div><div class="mu-empty is-sm"><span>没搜到，换个词试试。</span></div>'));
    } else {
      body = '<div class="mu-sec">我的音乐<i>' + (S.tracks.length || '') + '</i></div>'
        + (S.tracks.length
          ? S.tracks.map(trackRow).join('')
          : '<div class="mu-empty is-sm"><span>还没有歌。点下面的「导入」把手机里的 mp3 放进来，或者登录网易云听自己的歌单。</span></div>')
        + '<button class="mu-import" type="button" data-import>' + IC.plus + '导入本地文件</button>'
        + '<input type="file" accept="audio/*" multiple data-file hidden>'
        + '<p class="mu-foot">本地文件只存在这台设备的浏览器里，不会上传。</p>';
    }

    return [
      '<div class="mu-app">',
      '<div class="mu-scroll">',
      '<div class="mu-search">',
      '  <span class="mu-search-ic">' + IC.search + '</span>',
      '  <input type="search" data-q value="' + esc(q) + '" placeholder="搜歌名、歌手">',
      '</div>',

      S.err ? '<div class="mu-err">' + esc(S.err) + '</div>' : '',
      ncCardHTML(),
      body,
      '</div>',
      miniHTML(),
      '</div>'
    ].join('');
  }

  function listHTML() {
    var L = S.list || { tracks: [], busy: true };
    return [
      '<div class="mu-app mu-sub">',
      '<header class="mu-phead">',
      '  <button class="mu-pbtn" type="button" data-ncback aria-label="返回">' + IC.back + '</button>',
      '  <span>' + esc(L.name || '歌单') + '</span><span class="mu-gap"></span>',
      '</header>',
      '<div class="mu-scroll">',
      L.err ? '<div class="mu-err">' + esc(L.err) + '</div>' : '',
      L.busy ? '<div class="mu-busy"><span class="dy-spin"></span>正在拉歌单</div>' : '',
      L.tracks && L.tracks.length
        ? L.tracks.map(trackRow).join('')
        : (L.busy || L.err ? '' : '<div class="mu-empty"><p>这个歌单是空的</p></div>'),
      '</div>',
      miniHTML(),
      '</div>'
    ].join('');
  }

  function loginHTML() {
    var qr = S.qr;
    return [
      '<div class="mu-app mu-sub">',
      '<header class="mu-phead">',
      '  <button class="mu-pbtn" type="button" data-ncback aria-label="返回">' + IC.back + '</button>',
      '  <span>登录网易云</span><span class="mu-gap"></span>',
      '</header>',
      '<div class="mu-scroll">',

      '<div class="mu-qrbox">',
      qr
        ? (qr.svg
          ? '<img class="mu-qr" src="data:image/svg+xml;charset=utf-8,' + encodeURIComponent(qr.svg) + '" alt="网易云登录二维码">'
          : '<img class="mu-qr" src="https://api.qrserver.com/v1/create-qr-code/?size=200x200&margin=0&data=' +
            encodeURIComponent(qr.url) + '" alt="网易云登录二维码">')
        : '<div class="mu-qr mu-qr-ph"><span>二维码</span></div>',
      '  <p class="mu-qr-tip">' + esc(S.qrState || '点下面的按钮要一个码') + '</p>',
      '  <button class="mu-btn" type="button" data-qrrefresh>' + (qr ? '换一个码' : '生成二维码') + '</button>',
      '</div>',

      '<p class="mu-hint">手机网易云音乐 → 左上角扫一扫 → 确认登录。登录态存在服务器上，只有这台设备能取。</p>',

      '<div class="mu-sec">或者贴 Cookie</div>',
      '<label class="mu-field"><span>完整 Cookie</span>',
      '  <textarea class="mu-ta" data-cookieinput rows="3" placeholder="MUSIC_U=...; __csrf=...">' + esc(S.draftCookie) + '</textarea>',
      '</label>',
      '<p class="mu-hint">电脑打开 music.163.com 登录 → F12 → Network → 点一个请求 → 复制请求头里的整行 Cookie（带 Cookie: 也行）。至少要包含 MUSIC_U=...，有 __csrf=... 一起贴更稳。</p>',
      '<div class="mu-btns"><button class="mu-btn is-main" type="button" data-cookiesave>用这个 Cookie</button></div>',
      S.busy ? '<div class="mu-busy"><span class="dy-spin"></span>' + esc(S.busy) + '</div>' : '',
      '</div>',
      miniHTML(),
      '</div>'
    ].join('');
  }

  function miniHTML() {
    if (!S.cur) return '';
    return [
      '<div class="mu-mini">',
      '  <button class="mu-mini-main" type="button" data-openplayer>',
      '    <span class="mu-mini-cover">' + thumb(S.cur.coverUrl, S.cur.title) + '</span>',
      '    <span class="mu-mini-txt"><b>' + esc(S.cur.title) + '</b><em>' + esc(S.cur.artist || '未知') + '</em></span>',
      '  </button>',
      '  <button class="mu-mini-btn" type="button" data-toggle aria-label="播放">' + (S.playing ? IC.pause : IC.play) + '</button>',
      '  <button class="mu-mini-btn" type="button" data-next aria-label="下一首">' + IC.next + '</button>',
      '</div>'
    ].join('');
  }

  function stripLrc(s) {
    return String(s || '').split(/\r?\n/)
      .map(function (x) { return x.replace(/\[[^\]]*\]/g, '').trim(); })
      .filter(function (x) { return !!x; })
      .slice(0, 16).join('\n');
  }

  function playerHTML() {
    var t = S.cur;
    if (!t) return '';
    var lyric = stripLrc(S.lyric || '');
    return [
      '<div class="mu-app mu-player' + (lyric ? ' has-lyric' : '') + '">',
      '<header class="mu-phead">',
      '  <button class="mu-pbtn" type="button" data-closep aria-label="收起">' + IC.back + '</button>',
      '  <span>正在播放</span>',
      '  <span class="mu-gap"></span>',
      '</header>',
      '<div class="mu-flex"></div>',
      '<div class="mu-cover">' + thumb(t.coverUrl, t.title) + '</div>',
      '<div class="mu-ptitle"><b>' + esc(t.title) + '</b><span>' + esc(t.artist || '未知') + '</span></div>',

      lyric ? '<div class="mu-lyric"><pre>' + esc(lyric.slice(0, 700)) + '</pre></div>' : '',
      '<div class="mu-flex mu-flexb"></div>',

      S.err ? '<div class="mu-err">' + esc(S.err) + '</div>' : '',

      '<div class="mu-prog"><div class="mu-prog-bar"><i data-prog style="width:0%"></i></div>',
      '  <div class="mu-prog-t"><span data-ctime>0:00</span><span data-dtime>' + fmt(S.dur) + '</span></div>',
      '</div>',

      '<div class="mu-ctrl">',
      '  <button class="mu-cbtn" type="button" data-prev aria-label="上一首">' + IC.prev + '</button>',
      '  <button class="mu-cbtn is-main" type="button" data-toggle aria-label="播放">' + (S.playing ? IC.pause : IC.play) + '</button>',
      '  <button class="mu-cbtn" type="button" data-next aria-label="下一首">' + IC.next + '</button>',
      '</div>',
      '<button class="mu-mode" type="button" data-mode>' + IC.loop + modeText() + '</button>',
      '</div>'
    ].join('');
  }

  function modeText() {
    if (S.mode === 'shuffle') return '随机';
    if (S.mode === 'one') return '单曲';
    return '顺序';
  }

  /* ======================= 渲染 ======================= */
  function paint() {
    if (!S.host) return;
    var inner = S.page === 'player' ? playerHTML()
      : S.page === 'list' ? listHTML()
        : S.page === 'login' ? loginHTML()
          : homeHTML();
    S.host.innerHTML = '<div class="mu-host">' + inner + '</div>';
    bind();
    syncShell();
    paintHome();
  }

  /* 播放器 / 歌单 / 登录都是覆盖式详情页：隐藏外壳那条导航，只留自绘顶栏 */
  function syncShell() {
    var shell = document.getElementById('app-view-container');
    if (!shell) return;
    shell.classList.toggle('is-full', S.page !== 'home');
  }

  function bind() {
    var root = S.host;
    if (!root) return;

    root.oninput = function (e) {
      if (e.target.matches('[data-q]')) {
        S.q = e.target.value.trim();
        clearTimeout(root._qt);
        if (!S.q) { S.results = []; S.online = []; S.busy = ''; paint(); return; }
        root._qt = setTimeout(doSearch, 420);
      }
      if (e.target.matches('[data-cookieinput]')) S.draftCookie = e.target.value;
    };

    root.onchange = function (e) {
      if (e.target.matches('[data-file]')) {
        importFiles(e.target.files);
        e.target.value = '';
      }
    };

    root.onclick = function (e) {
      var del = e.target.closest('[data-role="del"]');
      if (del) {
        e.stopPropagation();
        var id = del.dataset.del;
        delTrack(id).then(function () {
          if (S.cur && S.cur.id === id) { stopAudio(); S.cur = null; S.playing = false; }
          reload();
          Miya.toast('删掉了');
        });
        return;
      }

      var el = e.target.closest('[data-play],[data-toggle],[data-next],[data-prev],[data-mode],[data-openplayer],[data-closep],[data-import],[data-nclogin],[data-ncback],[data-nclist],[data-nclogout],[data-qrrefresh],[data-cookiesave]');
      if (!el) return;

      if (el.matches('[data-import]')) {
        var f = root.querySelector('[data-file]');
        if (f) f.click();
        return;
      }

      if (el.matches('[data-play]')) {
        var tid = el.dataset.play;
        var t = null;
        var pool;

        if (S.page === 'list' && S.list) {
          pool = S.list.tracks || [];
          S.queue = pool.slice();
        } else if (S.page === 'home' && S.q) {
          pool = S.results.concat(S.online);
          S.queue = pool.slice();
        } else {
          pool = S.tracks;
          S.queue = S.tracks.slice();
        }

        for (var i = 0; i < pool.length; i++) if (pool[i].id === tid) { t = pool[i]; S.qi = i; break; }
        if (!t) return;

        S.lyric = t.lyrics || '';
        playTrack(t);
        if (t.source === 'online') {
          lyricOf(t).then(function (l) { S.lyric = l; if (S.page === 'player') paint(); });
        }
        return;
      }

      if (el.matches('[data-toggle]')) { togglePlay(); return; }
      if (el.matches('[data-next]')) { step(1); return; }
      if (el.matches('[data-prev]')) {
        if (audio.currentTime > 3) { audio.currentTime = 0; return; }
        step(-1);
        return;
      }
      if (el.matches('[data-mode]')) {
        S.mode = S.mode === 'sequence' ? 'shuffle' : S.mode === 'shuffle' ? 'one' : 'sequence';
        paint();
        Miya.toast(modeText() + '播放');
        return;
      }
      if (el.matches('[data-openplayer]')) { S.page = 'player'; paint(); return; }
      if (el.matches('[data-closep]')) { S.page = 'home'; paint(); return; }

      if (el.matches('[data-nclogin]')) { S.page = 'login'; S.draftCookie = ''; S.qrState = ''; paint(); startQr(); return; }
      if (el.matches('[data-ncback]')) { clearInterval(S.qrTimer); S.page = 'home'; paint(); return; }
      if (el.matches('[data-nclist]')) { openList(el.dataset.nclist); return; }
      if (el.matches('[data-nclogout]')) { logout(); return; }
      if (el.matches('[data-qrrefresh]')) { startQr(); return; }
      if (el.matches('[data-cookiesave]')) { saveCookie(); return; }
    };
  }

  /* ======================= 注册 ======================= */
  Miya.register({
    id: 'music',
    name: '音乐',
    icon: 'music',
    subtitle: '本地曲库 · 网易云歌单',
    render: function (host) {
      S.host = host;
      S.page = 'home';
      S.q = '';
      S.results = [];
      S.online = [];
      S.busy = '';
      S.err = '';
      host.classList.add('mu-hostpage');
      paint();
      reload();
      ncStatus();
    }
  });

  /* 离开音乐 App 就停，免得关不掉 */
  window.addEventListener('hashchange', function () {
    var h = String(location.hash || '');
    if (h.indexOf('#/app/music') !== 0) {
      clearInterval(S.qrTimer);
      if (!audio.paused) {
        audio.pause();
        S.playing = false;
      }
    }
  });

  /* ======================= 桌面第二页播放器 ======================= */
  var homeEl = null;

  function plainLyric(s) {
    return String(s || '').split(/\r?\n/)
      .map(function (x) { return x.replace(/\[[^\]]*\]/g, '').trim(); })
      .filter(function (x) { return !!x; })
      .slice(0, 2).join('\n');
  }

  function homeToggle() {
    if (!S.cur) {
      if (S.tracks && S.tracks.length) { playTrack(S.tracks[0]); return; }
      Miya.toast('先去音乐里放一首');
      Miya.openApp('music');
      return;
    }
    togglePlay();
  }

  function paintHome() {
    if (!homeEl) homeEl = document.querySelector('#page-two .player');
    if (!homeEl) return;
    if (!homeEl.__mu) bindHome();

    var t = S.cur;

    var song = homeEl.querySelector('.song');
    var title = t ? (t.title || '无题') : '还没放歌';
    if (song && song.textContent !== title) song.textContent = title;

    var artist = homeEl.querySelector('.artist');
    var sub = t ? (t.artist || '未知') : '点这里去音乐里选一首';
    if (artist && artist.textContent !== sub) artist.textContent = sub;

    var top = homeEl.querySelector('.player-top');
    var topTxt = t ? (S.playing ? '♪ 正在播放' : '♪ 已暂停') : '♪ 一起听中';
    if (top && top.textContent !== topTxt) top.textContent = topTxt;

    var lyric = homeEl.querySelector('.lyric');
    if (lyric) {
      var lyr = t ? plainLyric(S.lyric || '') : '';
      var ltxt = lyr || (t ? '这首没有歌词' : '♪ 今天想听点什么');
      if (lyric.textContent !== ltxt) lyric.textContent = ltxt;
    }

    var cover = homeEl.querySelector('.cover');
    var cid = t ? String(t.id) : '__none__';
    if (cover && cover.dataset.for !== cid) {
      cover.dataset.for = cid;
      cover.innerHTML = t && t.coverUrl
        ? '<img src="' + esc(t.coverUrl) + '" alt="">'
        : '<i class="mu-ph">' + esc(t ? String(t.title || '♪').slice(0, 1) : '♪') + '</i>';
    }

    homeEl.classList.toggle('is-playing', !!S.playing);

    var main = homeEl.querySelector('.ctrl-play');
    if (main) {
      var key = S.playing ? 'pause' : 'play';
      if (main.dataset.state !== key) {
        main.dataset.state = key;
        main.innerHTML = (S.playing ? IC.pause : IC.play);
        main.setAttribute('aria-label', S.playing ? '暂停' : '播放');
      }
    }

    var rep = homeEl.querySelector('[data-icon="repeat"]');
    if (rep) {
      rep.classList.toggle('is-on', S.mode !== 'sequence');
      rep.setAttribute('title', modeText() + '播放');
      rep.setAttribute('aria-label', modeText() + '播放');
    }

    var fill = homeEl.querySelector('.bar-fill');
    var knob = homeEl.querySelector('.bar-knob');
    var pct = S.dur ? Math.min(100, (S.time / S.dur) * 100) : 0;
    if (fill) fill.style.width = pct + '%';
    if (knob) knob.style.left = pct + '%';
    var times = homeEl.querySelectorAll('.times span');
    if (times.length === 2) {
      times[0].textContent = fmt(S.time || 0);
      times[1].textContent = fmt(S.dur || 0);
    }
  }

  function bindHome() {
    if (!homeEl || homeEl.__mu) return;
    homeEl.__mu = true;
    homeEl.addEventListener('click', function (e) {
      var bar = e.target.closest('.bar-track');
      if (bar) {
        if (!S.cur || !S.dur) return;
        var r = bar.getBoundingClientRect();
        var ratio = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
        audio.currentTime = ratio * S.dur;
        S.time = audio.currentTime;
        paintHome();
        return;
      }
      var btn = e.target.closest('button');
      if (!btn) return;
      if (btn.classList.contains('ctrl-play') || btn.hasAttribute('data-play')) { homeToggle(); return; }
      var ic = btn.getAttribute('data-icon');
      if (!ic) return;
      if (ic === 'prev') {
        if (S.cur && audio.currentTime > 3) { audio.currentTime = 0; S.time = 0; paintHome(); return; }
        step(-1);
        return;
      }
      if (ic === 'next') { step(1); return; }
      if (ic === 'repeat') {
        S.mode = S.mode === 'sequence' ? 'shuffle' : S.mode === 'shuffle' ? 'one' : 'sequence';
        paintHome();
        Miya.toast(modeText() + '播放');
        return;
      }
      if (ic === 'list') { Miya.openApp('music'); return; }
    });
  }

  function bootHome() {
    var el = document.querySelector('#page-two .player');
    if (!el) return;
    /* main.js 给这块绑了演示用的假播放，换成新节点把旧监听一起丢掉 */
    var fresh = el.cloneNode(true);
    fresh.__mu = false;
    el.parentNode.replaceChild(fresh, el);
    homeEl = fresh;
    bindHome();
    paintHome();
    reload();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootHome);
  } else {
    bootHome();
  }
})();
