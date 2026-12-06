/* =========================================================================
 * js/photos.js — 相册（iOS 相册式）
 * 四个页签：图库 / 为你推荐 / 相簿 / 搜索，外加单张查看器
 * 图片存在 IndexedDB（miya_photos_v1.items），不进 localStorage（5MB 会立刻爆）
 * 对外接口：Miya.Photos.save(src, {name, kind}) —— 生成图、外链图都能进相册
 * ========================================================================= */
(function () {
  'use strict';

  var Miya = window.Miya;
  if (!Miya || !Miya.register) return;

  var esc = Miya.esc || function (s) { return String(s == null ? '' : s); };

  /* ======================= 图标（细线，不用 emoji） ======================= */
  function svg(d, w) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (w || 1.6) +
      '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
  }
  var IC = {
    lib: svg('<rect x="3.1" y="4.3" width="17.8" height="15.4" rx="3.2"/><circle cx="8.5" cy="9.3" r="1.55"/><path d="M3.6 17.4l4.9-4.6 3.5 3.3 3.1-2.9 4.6 4.2"/>'),
    foryou: svg('<path d="M12 20.3c-1.6-1-7.5-5-7.5-9.6A4.3 4.3 0 0 1 12 8.2a4.3 4.3 0 0 1 7.5 2.5c0 4.6-5.9 8.6-7.5 9.6z"/>'),
    album: svg('<rect x="3.2" y="6.5" width="12.6" height="12.6" rx="3"/><path d="M7.3 4.4h9.4a3 3 0 0 1 3 3v9.4"/>'),
    search: svg('<circle cx="10.9" cy="10.9" r="6.1"/><path d="M15.4 15.4 20.2 20.2"/>'),
    plus: svg('<path d="M12 5.2v13.6M5.2 12h13.6"/>'),
    more: svg('<circle cx="5.6" cy="12" r="1.35" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.35" fill="currentColor" stroke="none"/><circle cx="18.4" cy="12" r="1.35" fill="currentColor" stroke="none"/>'),
    back: svg('<path d="M15 5 8 12l7 7"/>', 2),
    share: svg('<path d="M12 15.4V3.9"/><path d="M8.2 7.4 12 3.6l3.8 3.8"/><path d="M5.4 12.6v6a2.2 2.2 0 0 0 2.2 2.2h8.8a2.2 2.2 0 0 0 2.2-2.2v-6"/>'),
    heart: svg('<path d="M12 20.1c-1.6-.95-7.3-4.8-7.3-9.2A4.15 4.15 0 0 1 12 8.4a4.15 4.15 0 0 1 7.3 2.5c0 4.4-5.7 8.25-7.3 9.2z"/>'),
    heartFill: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 20.1c-1.6-.95-7.3-4.8-7.3-9.2A4.15 4.15 0 0 1 12 8.4a4.15 4.15 0 0 1 7.3 2.5c0 4.4-5.7 8.25-7.3 9.2z"/></svg>',
    info: svg('<circle cx="12" cy="12" r="8.6"/><path d="M12 11v5.4"/><circle cx="12" cy="7.9" r=".95" fill="currentColor" stroke="none"/>'),
    trash: svg('<path d="M4.6 6.8h14.8"/><path d="M9.4 6.8V4.9a1.2 1.2 0 0 1 1.2-1.2h2.8a1.2 1.2 0 0 1 1.2 1.2v1.9"/><path d="M6.6 6.8 7.5 19a1.6 1.6 0 0 0 1.6 1.5h5.8a1.6 1.6 0 0 0 1.6-1.5l.9-12.2"/><path d="M10.3 10.5v6.2M13.7 10.5v6.2"/>'),
    upload: svg('<path d="M12 16.6V4.4"/><path d="M7.8 8.6 12 4.4l4.2 4.2"/><path d="M4.6 15.4v3.1a2.2 2.2 0 0 0 2.2 2.2h10.4a2.2 2.2 0 0 0 2.2-2.2v-3.1"/>'),
    check: svg('<path d="M4.8 12.6 9.6 17.3 19.2 6.9"/>', 2.2),
    sparkle: svg('<path d="M12 3.6l1.9 5.3 5.3 1.9-5.3 1.9L12 18l-1.9-5.3-5.3-1.9 5.3-1.9z"/>')
  };

  /* ======================= 存储（IndexedDB） ======================= */
  var DB_NAME = 'miya_photos_v1';
  var STORE = 'items';
  var dbP = null;

  function openDB() {
    if (dbP) return dbP;
    dbP = new Promise(function (res, rej) {
      if (!window.indexedDB) { rej(new Error('浏览器不支持本地相册')); return; }
      var req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = function (e) {
        var d = e.target.result;
        if (!d.objectStoreNames.contains(STORE)) {
          var s = d.createObjectStore(STORE, { keyPath: 'id' });
          s.createIndex('t', 't', { unique: false });
        }
      };
      req.onsuccess = function () { res(req.result); };
      req.onerror = function () { rej(req.error || new Error('打开相册失败')); };
    });
    return dbP;
  }

  function allRec() {
    return openDB().then(function (d) {
      return new Promise(function (res, rej) {
        var t = d.transaction(STORE, 'readonly');
        var r = t.objectStore(STORE).getAll();
        r.onsuccess = function () { res(r.result || []); };
        r.onerror = function () { rej(r.error); };
      });
    });
  }
  function putRec(rec) {
    return openDB().then(function (d) {
      return new Promise(function (res, rej) {
        var t = d.transaction(STORE, 'readwrite');
        var req = t.objectStore(STORE).put(rec);
        req.onsuccess = function () { res(rec); };
        req.onerror = function () { rej(req.error); };
        t.onerror = function () { rej(t.error); };
      });
    });
  }
  function delRec(id) {
    return openDB().then(function (d) {
      return new Promise(function (res, rej) {
        var t = d.transaction(STORE, 'readwrite');
        var req = t.objectStore(STORE).delete(id);
        req.onsuccess = function () { res(); };
        req.onerror = function () { rej(req.error); };
        t.onerror = function () { rej(t.error); };
      });
    });
  }

  /* ======================= 图片处理 ======================= */
  function loadImg(src) {
    return new Promise(function (res, rej) {
      var im = new Image();
      var tm = setTimeout(function () { im.src = ''; rej(new Error('图片加载超时')); }, 12000);
      im.crossOrigin = 'anonymous';
      im.onload = function () { clearTimeout(tm); res(im); };
      im.onerror = function () { clearTimeout(tm); rej(new Error('图片读取失败')); };
      im.src = src;
    });
  }

  /* 不带 CORS 的加载：拿不到像素但至少能显示（用于没开跨域的外链图） */
  function loadImgLoose(src) {
    return new Promise(function (res, rej) {
      var im = new Image();
      var tm = setTimeout(function () { im.src = ''; rej(new Error('图片加载超时')); }, 12000);
      im.onload = function () { clearTimeout(tm); res(im); };
      im.onerror = function () { clearTimeout(tm); rej(new Error('图片读取失败')); };
      im.src = src;
    });
  }

  /* 等比缩到 maxSide 以内，编码成 WebP（不支持就退 JPEG） */
  function encodeAt(img, maxSide, q) {
    var iw = img.naturalWidth || img.width;
    var ih = img.naturalHeight || img.height;
    if (!iw || !ih) throw new Error('图片尺寸异常');
    var k = Math.min(1, maxSide / Math.max(iw, ih));
    var w = Math.max(1, Math.round(iw * k));
    var h = Math.max(1, Math.round(ih * k));
    var cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    var cx = cv.getContext('2d');
    cx.imageSmoothingEnabled = true;
    cx.imageSmoothingQuality = 'high';
    cx.drawImage(img, 0, 0, w, h);
    var url = cv.toDataURL('image/webp', q);
    if (url.indexOf('data:image/webp') !== 0) url = cv.toDataURL('image/jpeg', q);
    return { url: url, w: w, h: h };
  }

  function newId() {
    return 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  /* 一张图 → 一条相册记录（thumb 440 / full 1600） */
  function makeRecord(src, opts) {
    opts = opts || {};
    return loadImg(src).catch(function () {
      if (!/^https?:/i.test(src)) throw new Error('图片读取失败');
      return loadImgLoose(src);
    }).then(function (img) {
      var rec = {
        id: newId(),
        t: opts.t || Date.now(),
        name: opts.name || '',
        kind: opts.kind || 'upload',
        fav: false
      };
      try {
        var big = encodeAt(img, 1600, 0.86);
        var small = encodeAt(img, 440, 0.72);
        rec.thumb = small.url;
        rec.full = big.url;
        rec.w = big.w;
        rec.h = big.h;
        rec.size = Math.round(big.url.length * 0.75);
      } catch (e) {
        /* 跨域图读不出像素：不压缩，直接记远程地址（下次加载仍能显示） */
        if (!/^https?:/i.test(src)) throw e;
        rec.thumb = src;
        rec.full = src;
        rec.w = img.naturalWidth || 0;
        rec.h = img.naturalHeight || 0;
        rec.size = 0;
        rec.remote = true;
        rec.src = src;
      }
      return rec;
    });
  }

  /* ======================= 工具函数 ======================= */
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function dOf(t) { return new Date(t); }
  function ymd(t) {
    var d = dOf(t);
    return d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日';
  }
  function hm(t) { var d = dOf(t); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
  function mkey(t) {
    var d = dOf(t);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1);
  }
  function mlabel(k) {
    var p = k.split('-');
    return p[0] + '年' + parseInt(p[1], 10) + '月';
  }
  function kb(n) {
    if (!n) return '—';
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(0) + ' KB';
    return (n / 1024 / 1024).toFixed(1) + ' MB';
  }

  /* ======================= 运行状态 ======================= */
  var S = {
    tab: 'library',
    items: [],
    seg: 'all',
    sort: 'new',
    sel: false,
    picked: {},
    album: null,
    q: '',
    filter: 'all',
    scroll: {},
    openId: null,
    openList: [],
    ready: false,
    err: ''
  };
  var root = null;      /* .ph-app */
  var fileInput = null;

  function baseList() {
    var a = S.items.slice();
    a.sort(function (x, y) { return S.sort === 'old' ? x.t - y.t : y.t - x.t; });
    return a;
  }

  function albumItems(id) {
    var a = baseList();
    if (!id || id === 'all') return a;
    if (id === 'fav') return a.filter(function (i) { return i.fav; });
    if (id === 'up') return a.filter(function (i) { return i.kind !== 'ai'; });
    if (id === 'ai') return a.filter(function (i) { return i.kind === 'ai'; });
    if (id.indexOf('m:') === 0) {
      var k = id.slice(2);
      return a.filter(function (i) { return mkey(i.t) === k; });
    }
    return a;
  }

  function searchItems() {
    var q = String(S.q || '').trim();
    var a = baseList();
    if (S.filter === 'fav') a = a.filter(function (i) { return i.fav; });
    if (S.filter === 'ai') a = a.filter(function (i) { return i.kind === 'ai'; });
    if (S.filter === 'up') a = a.filter(function (i) { return i.kind !== 'ai'; });
    if (!q) return a;
    return a.filter(function (i) {
      var s = ymd(i.t) + ' ' + (i.name || '') + ' ' + dOf(i.t).getFullYear() + ' ' + (i.kind === 'ai' ? '生成 ai' : '上传');
      return s.indexOf(q) !== -1;
    });
  }

  function currentList() {
    if (S.tab === 'albums' && S.album) return albumItems(S.album.id);
    if (S.tab === 'search') return searchItems();
    return baseList();
  }

  /* ======================= 用聊天生图 ======================= */
  function genTime(ts) {
    if (!ts) return '还没聊过';
    var d = new Date(ts);
    var p = function (n) { return ('0' + n).slice(-2); };
    return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function genTargets() {
    if (!(window.Miya && Miya.ChatPeek && Miya.ChatPeek.list)) return [];
    return (Miya.ChatPeek.list() || []).map(function (c) {
      var full = Miya.ChatPeek.get(c.id) || {};
      var msgs = (full.messages || []).filter(function (m) { return m.type !== 'system'; });
      var last = 0;
      for (var i = msgs.length - 1; i >= 0; i--) { if (msgs[i].ts) { last = msgs[i].ts; break; } }
      return { id: c.id, name: c.name || '未命名', last: last };
    }).sort(function (a, b) { return b.last - a.last; });
  }

  function genReady() {
    if (!(window.Miya && Miya.Face)) { Miya.toast('画像模块还没加载'); return false; }
    if (!Miya.api.ready('image')) { Miya.toast('还没填生图接口，去设置 → 生图模型'); return false; }
    return true;
  }

  function openGenSheet() {
    if (!genReady()) return;
    var list = genTargets();
    if (!list.length) { Miya.toast('还没有联系人，先去聊天里加一个'); return; }
    openSheet('用最近的聊天画一张', list.slice(0, 8).map(function (c) {
      return {
        label: c.name,
        val: genTime(c.last),
        act: function () { genFromChat(c.id); }
      };
    }));
  }

  /* 相册这张图怎么来的：最近 10 条对话 + 角色的长期记忆；
     正向/反向词和画像由 face.js 的 buildPrompt 照旧带上 */
  function genFromChat(id) {
    if (!genReady()) return;
    var full = Miya.ChatPeek.get(id) || {};
    var name = full.name || 'TA';
    var memo = (full.memo && full.memo.text) ? String(full.memo.text).replace(/\s+/g, ' ') : '';
    var msgs = (full.messages || []).filter(function (m) { return m.type !== 'system'; });
    var tail = msgs.slice(-10).map(function (m) {
      var who = m.from === 'me' ? '我' : name;
      var txt = (m.type === 'image' || m.img) ? '（发了一张照片）' : String(m.text || '').replace(/\s+/g, ' ');
      return txt ? (who + '：' + txt) : '';
    }).filter(Boolean).join('；');

    var hasMe = Miya.Face.has('me');
    var hasTa = Miya.Face.has(id);
    var both = hasMe && hasTa;

    var scene = [
      '画一张正在发生的照片：' + name + (both ? '和我' : '') + '在这一刻的样子',
      tail ? ('刚刚的对话：' + tail.slice(0, 320)) : '',
      memo ? ('他们之间的背景：' + memo.slice(0, 160)) : '',
      '画面里不要出现文字、水印、对话框和手机界面'
    ].filter(Boolean).map(function (x) { return x.replace(/[。；;，,]+$/, ''); }).join('。');

    var el = ov();
    el.innerHTML = '<div class="ph-dim"></div>' +
      '<div class="ph-askbox"><b>正在画一张</b><p>' + esc(name) + ' · 按最近 ' +
      Math.min(10, msgs.length) + ' 条对话' + (memo ? '和 TA 的长期记忆' : '') + '来画</p></div>';
    el.className = 'ph-ov is-on';

    Miya.Face.make({
      refs: both ? ['me', id] : (hasTa ? [id] : []),
      meKey: both,
      otherKey: id,
      meName: Miya.Face.myName(),
      otherName: name,
      scene: scene,
      log: function () { }
    }).then(function (src) {
      return Miya.Photos.save(src, { name: name + ' · 聊天里画的', kind: 'ai' }).then(function (rec) {
        closeOv();
        S.tab = 'albums';
        S.album = null;
        paint();
        if (rec && rec.id) openViewer(rec.id, baseList());
      });
    }).catch(function (err) {
      closeOv();
      Miya.toast('没画成：' + String((err && err.message) || err).slice(0, 40));
    });
  }

  /* ======================= 渲染：单元格 ======================= */
  function cellHTML(it) {
    var on = !!S.picked[it.id];
    return '<button class="ph-cell' + (on ? ' is-picked' : '') + '" type="button" data-cell="' + esc(it.id) + '" aria-label="照片">' +
      '<img src="' + it.thumb + '" alt="" loading="lazy" draggable="false">' +
      (it.fav ? '<span class="ph-badge">' + IC.heartFill + '</span>' : '') +
      (S.sel ? '<span class="ph-tick">' + IC.check + '</span>' : '') +
      '</button>';
  }

  function gridHTML(list) {
    if (!list.length) return '';
    return '<div class="ph-grid">' + list.map(cellHTML).join('') + '</div>';
  }

  function emptyHTML(title, sub) {
    return '<div class="ph-empty">' +
      '<div class="ph-empty-ic">' + IC.lib + '</div>' +
      '<b>' + esc(title || '还没有照片') + '</b>' +
      '<p>' + esc(sub || '点右上角「＋」导入图片，聊天里生成的图也能存进来') + '</p>' +
      '<button class="ph-empty-btn" type="button" data-up>选择照片</button>' +
      '</div>';
  }

  /* ======================= 页面：图库 ======================= */
  function viewLibrary() {
    var list = baseList();
    var head =
      '<div class="ph-top">' +
        '<h1 class="ph-h1">' + (S.album ? esc(S.album.name) : '图库') + '</h1>' +
        '<div class="ph-top-r">' +
          (S.sel
            ? '<button class="ph-txt" type="button" data-sel>取消</button>'
            : (list.length ? '<button class="ph-txt" type="button" data-sel>选择</button>' : '')) +
          '<button class="ph-icobtn" type="button" data-more aria-label="更多">' + IC.more + '</button>' +
        '</div>' +
      '</div>';

    if (S.album) {
      head = '<div class="ph-nav">' +
        '<button class="ph-nav-back" type="button" data-alb-back aria-label="返回">' + IC.back + '</button>' +
        '<span>' + esc(S.album.name) + '</span><span class="ph-nav-n">' + list.length + ' 张</span>' +
        '</div>';
    }

    if (!list.length) {
      return head + (S.album
        ? '<div class="ph-empty"><b>这里还是空的</b><p>去图库上传或收藏几张照片</p></div>'
        : emptyHTML());
    }

    var body;
    if (S.seg === 'all' || S.album) {
      body = gridHTML(list);
    } else {
      var groups = [];
      list.forEach(function (it) {
        var d = dOf(it.t);
        var k, label;
        if (S.seg === 'year') { k = '' + d.getFullYear(); label = d.getFullYear() + '年'; }
        else if (S.seg === 'day') { k = mkey(it.t) + '-' + pad2(d.getDate()); label = ymd(it.t); }
        else { k = mkey(it.t); label = mlabel(k); }
        var g = groups[groups.length - 1];
        if (!g || g.k !== k) { g = { k: k, label: label, items: [] }; groups.push(g); }
        g.items.push(it);
      });
      body = groups.map(function (g) {
        return '<div class="ph-sec"><div class="ph-sec-h">' + esc(g.label) +
          '<i>' + g.items.length + '</i></div>' + gridHTML(g.items) + '</div>';
      }).join('');
    }
    return head + body;
  }

  /* ======================= 页面：为你推荐 ======================= */
  function viewForyou() {
    var list = baseList();
    var head = '<div class="ph-top"><h1 class="ph-h1">为你推荐</h1>' +
      '<div class="ph-top-r"><button class="ph-icobtn" type="button" data-more aria-label="更多">' + IC.more + '</button></div></div>';

    if (list.length < 2) {
      return head + '<div class="ph-empty"><div class="ph-empty-ic">' + IC.foryou + '</div>' +
        '<b>还不够生成回忆</b><p>至少放进两张照片，这里会把同一天的照片收成一张卡片</p>' +
        '<button class="ph-empty-btn" type="button" data-up>选择照片</button></div>';
    }

    /* 回忆：按「日」聚类，取照片最多的几组 */
    var byDay = {};
    list.forEach(function (it) {
      var d = dOf(it.t);
      var k = mkey(it.t) + '-' + pad2(d.getDate());
      (byDay[k] = byDay[k] || []).push(it);
    });
    var mems = Object.keys(byDay).map(function (k) {
      return { k: k, items: byDay[k] };
    }).filter(function (g) { return g.items.length >= 2; })
      .sort(function (a, b) { return b.items.length - a.items.length || b.items[0].t - a.items[0].t; })
      .slice(0, 6);

    var memHTML = mems.length
      ? '<div class="ph-rail">' + mems.map(function (g) {
          var cover = g.items[0];
          return '<button class="ph-mem" type="button" data-mem="' + esc(g.k) + '" style="background-image:url(' + cover.thumb + ')">' +
            '<span class="ph-mem-grad"></span>' +
            '<span class="ph-mem-txt"><b>' + esc(ymd(cover.t)) + '</b><i>' + g.items.length + ' 张照片</i></span>' +
            '</button>';
        }).join('') + '</div>'
      : '<p class="ph-hint">同一天有两张以上照片时，会自动生成回忆卡片</p>';

    /* 精选：最近 10 张，横滑 */
    var feat = list.slice(0, 10);
    var featHTML = '<div class="ph-rail ph-rail-feat">' + feat.map(function (it) {
      return '<button class="ph-feat" type="button" data-cell="' + esc(it.id) + '">' +
        '<img src="' + it.thumb + '" alt="" loading="lazy" draggable="false"></button>';
    }).join('') + '</div>';

    return head +
      '<div class="ph-sech"><b>回忆</b><span>' + mems.length + ' 组</span></div>' + memHTML +
      '<div class="ph-sech"><b>精选照片</b><span>' + feat.length + ' 张</span></div>' + featHTML;
  }

  /* ======================= 页面：相簿 ======================= */
  function viewAlbums() {
    if (S.album) return viewLibrary();

    var list = baseList();
    var head = '<div class="ph-top"><h1 class="ph-h1">相簿</h1>' +
      '<div class="ph-top-r"><button class="ph-icobtn" type="button" data-gen aria-label="用聊天画一张">' + IC.plus + '</button></div></div>';

    if (!list.length) return head + emptyHTML('相簿是空的', '照片进来之后，这里会自动分成收藏、上传、生成和按月四个相簿');

    var months = [];
    list.forEach(function (it) {
      var k = mkey(it.t);
      if (months.indexOf(k) === -1) months.push(k);
    });

    var cards = [
      { id: 'all', name: '最近项目', items: list },
      { id: 'fav', name: '收藏', items: albumItems('fav') },
      { id: 'up', name: '我上传的', items: albumItems('up') },
      { id: 'ai', name: '生成的照片', items: albumItems('ai') }
    ];

    var cardsHTML = '<div class="ph-albs">' + cards.map(function (c) {
      var cover = c.items[0];
      return '<button class="ph-alb" type="button" data-alb="' + esc(c.id) + '">' +
        '<span class="ph-alb-cv"' + (cover ? ' style="background-image:url(' + cover.thumb + ')"' : '') + '>' +
        (cover ? '' : '<i class="ph-alb-no">' + IC.album + '</i>') + '</span>' +
        '<span class="ph-alb-n">' + esc(c.name) + '</span>' +
        '<span class="ph-alb-c">' + c.items.length + '</span>' +
        '</button>';
    }).join('') + '</div>';

    var monthHTML = '<div class="ph-albs">' + months.map(function (k) {
      var items = albumItems('m:' + k);
      return '<button class="ph-alb" type="button" data-alb="m:' + esc(k) + '">' +
        '<span class="ph-alb-cv" style="background-image:url(' + items[0].thumb + ')"></span>' +
        '<span class="ph-alb-n">' + esc(mlabel(k)) + '</span>' +
        '<span class="ph-alb-c">' + items.length + '</span>' +
        '</button>';
    }).join('') + '</div>';

    return head +
      '<div class="ph-sech"><b>我的相簿</b><span>' + cards.length + ' 个</span></div>' + cardsHTML +
      '<div class="ph-sech"><b>按月</b><span>' + months.length + ' 个</span></div>' + monthHTML;
  }

  /* ======================= 页面：搜索 ======================= */
  function viewSearch() {
    var list = searchItems();
    var chips = [
      { k: 'all', n: '全部' },
      { k: 'fav', n: '收藏' },
      { k: 'up', n: '上传' },
      { k: 'ai', n: '生成' }
    ];
    var head = '<div class="ph-top"><h1 class="ph-h1">搜索</h1></div>' +
      '<div class="ph-sbox"><label>' + IC.search +
        '<input type="search" data-q placeholder="日期、月份或名称" value="' + esc(S.q) + '"></label></div>' +
      '<div class="ph-chips">' + chips.map(function (c) {
        return '<button class="ph-chip' + (S.filter === c.k ? ' is-on' : '') + '" type="button" data-chip="' + c.k + '">' + c.n + '</button>';
      }).join('') + '</div>';

    if (!S.items.length) return head + '<div class="ph-res">' + emptyHTML('还没有照片', '相册里放进照片之后才能搜索') + '</div>';

    var body = list.length
      ? '<div class="ph-sech"><b>' + (S.q ? '找到 ' + list.length + ' 张' : '共 ' + list.length + ' 张') + '</b></div>' + gridHTML(list)
      : '<div class="ph-empty"><b>没有匹配的照片</b><p>换个年份或月份试试，比如「2026」或「12月」</p></div>';
    return head + '<div class="ph-res">' + body + '</div>';
  }

  /* ======================= 骨架 / 底栏 ======================= */
  function tabsHTML() {
    var items = [
      { k: 'library', n: '图库', ic: IC.lib },
      { k: 'foryou', n: '为你推荐', ic: IC.foryou },
      { k: 'albums', n: '相簿', ic: IC.album },
      { k: 'search', n: '搜索', ic: IC.search }
    ];
    return items.map(function (t) {
      return '<button class="ph-tab' + (S.tab === t.k ? ' is-on' : '') + '" type="button" data-tab="' + t.k + '">' +
        '<i>' + t.ic + '</i><span>' + t.n + '</span></button>';
    }).join('');
  }

  function selbarHTML() {
    var n = Object.keys(S.picked).length;
    var total = currentList().length;
    var all = total > 0 && n === total;
    return '<div class="ph-selbar">' +
      '<button type="button" data-sel-fav' + (n ? '' : ' disabled') + '>' + IC.heart + '<span>收藏</span></button>' +
      '<button type="button" class="danger" data-sel-del' + (n ? '' : ' disabled') + '>' + IC.trash + '<span>删除</span></button>' +
      '<button type="button" data-sel-all>' + IC.check + '<span>' + (all ? '取消全选' : '全选') + '</span></button>' +
      '</div>';
  }

  function segHTML() {
    var segs = [
      { k: 'year', n: '年' },
      { k: 'month', n: '月' },
      { k: 'day', n: '日' },
      { k: 'all', n: '所有照片' }
    ];
    return '<div class="ph-segbar">' + segs.map(function (s) {
      return '<button class="' + (S.seg === s.k ? 'is-on' : '') + '" type="button" data-seg="' + s.k + '">' + s.n + '</button>';
    }).join('') + '</div>';
  }

  function paint(keepScroll) {
    if (!root) return;
    var sc = root.querySelector('[data-scroll]');
    var top = keepScroll ? sc.scrollTop : 0;

    var html;
    if (S.tab === 'foryou') html = viewForyou();
    else if (S.tab === 'albums') html = viewAlbums();
    else if (S.tab === 'search') html = viewSearch();
    else html = viewLibrary();
    sc.innerHTML = html;

    var tabsEl = root.querySelector('[data-tabs]');
    tabsEl.innerHTML = S.sel ? selbarHTML() : tabsHTML();
    tabsEl.className = 'ph-tabs' + (S.sel ? ' is-sel' : '');

    var segEl = root.querySelector('[data-segwrap]');
    var showSeg = (S.tab === 'library' || (S.tab === 'albums' && S.album)) && !S.sel && !S.album;
    segEl.innerHTML = showSeg ? segHTML() : '';
    segEl.className = 'ph-seg' + (showSeg ? ' is-on' : '');

    sc.scrollTop = top;
  }

  /* ======================= 覆盖层（查看器 / 菜单 / 确认） ======================= */
  function ov() { return root.querySelector('[data-ov]'); }
  function closeOv() {
    var el = ov();
    if (!el) return;
    var back = S.sheetBack;
    S.sheetBack = null;
    el.className = 'ph-ov';
    el.innerHTML = '';
    if (back) {
      var list = S.openList.slice();
      openViewer(back, list);
      return;
    }
    S.openId = null;
    S.openList = [];
  }

  var sheetRows = [];

  function openSheet(title, rows) {
    sheetRows = rows || [];
    var el = ov();
    el.innerHTML = '<div class="ph-dim" data-ovclose></div>' +
      '<div class="ph-sheet">' +
      '<div class="ph-sheet-h">' + esc(title) + '</div>' +
      sheetRows.map(function (r, i) {
        return '<button class="ph-row' + (r.danger ? ' danger' : '') + '" type="button" data-row="' + i + '">' +
          '<span class="ph-row-l">' + (r.icon || '') + esc(r.label) + '</span>' +
          (r.val ? '<i>' + esc(r.val) + '</i>' : '') + '</button>';
      }).join('') +
      '<button class="ph-row ph-row-cancel" type="button" data-ovclose>取消</button>' +
      '</div>';
    el.className = 'ph-ov is-on';
  }

  var askYes = null;
  function ask(title, desc, onYes) {
    askYes = onYes;
    var el = ov();
    el.innerHTML = '<div class="ph-dim" data-ovclose></div>' +
      '<div class="ph-askbox"><b>' + esc(title) + '</b>' +
      (desc ? '<p>' + esc(desc) + '</p>' : '') +
      '<div class="ph-askbtns"><button type="button" data-ask="0">取消</button>' +
      '<button type="button" class="danger" data-ask="1">删除</button></div></div>';
    el.className = 'ph-ov is-on';
  }

  function openViewer(id, list) {
    S.openList = (list && list.length ? list : currentList()).slice();
    var i = -1;
    for (var k = 0; k < S.openList.length; k++) if (S.openList[k].id === id) { i = k; break; }
    if (i < 0) return;
    S.openId = id;
    var el = ov();
    el.innerHTML =
      '<div class="ph-vw">' +
        '<div class="ph-vhead">' +
          '<button type="button" data-vclose aria-label="返回">' + IC.back + '</button>' +
          '<div class="ph-vtitle"><b data-vdate></b><i data-vtime></i></div>' +
          '<button type="button" data-vmore aria-label="更多">' + IC.more + '</button>' +
        '</div>' +
        '<div class="ph-vstage" data-vstage><img data-vimg alt="" draggable="false"></div>' +
        '<div class="ph-vstrip" data-vstrip></div>' +
        '<div class="ph-vtools">' +
          '<button type="button" data-vtool="save">' + IC.share + '<span>存储到本地</span></button>' +
          '<button type="button" data-vtool="fav"><i data-vheart>' + IC.heart + '</i><span>收藏</span></button>' +
          '<button type="button" data-vtool="info">' + IC.info + '<span>信息</span></button>' +
          '<button type="button" data-vtool="del">' + IC.trash + '<span>删除</span></button>' +
        '</div>' +
      '</div>';
    el.className = 'ph-ov is-on';
    paintViewer();

    /* 左右滑动切图 */
    var stage = el.querySelector('[data-vstage]');
    var x0 = null, y0 = null;
    stage.addEventListener('touchstart', function (e) {
      if (!e.touches || !e.touches.length) return;
      x0 = e.touches[0].clientX; y0 = e.touches[0].clientY;
    }, { passive: true });
    stage.addEventListener('touchend', function (e) {
      if (x0 === null) return;
      var t = e.changedTouches && e.changedTouches[0];
      if (!t) return;
      var dx = t.clientX - x0, dy = t.clientY - y0;
      x0 = null;
      if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.4) step(dx > 0 ? -1 : 1);
    }, { passive: true });
  }

  function openIndex() {
    for (var i = 0; i < S.openList.length; i++) if (S.openList[i].id === S.openId) return i;
    return -1;
  }

  function paintViewer() {
    var el = ov();
    if (!el || !S.openId) return;
    var i = openIndex();
    if (i < 0) { closeOv(); return; }
    var it = S.openList[i];

    var img = el.querySelector('[data-vimg]');
    if (img.getAttribute('src') !== it.full) img.setAttribute('src', it.full);
    el.querySelector('[data-vdate]').textContent = ymd(it.t);
    el.querySelector('[data-vtime]').textContent = hm(it.t) + (it.kind === 'ai' ? ' · 生成' : '');

    var hb = el.querySelector('[data-vheart]');
    hb.innerHTML = it.fav ? IC.heartFill : IC.heart;
    hb.classList.toggle('is-fav', !!it.fav);

    var strip = el.querySelector('[data-vstrip]');
    strip.innerHTML = S.openList.map(function (x, k) {
      return '<button type="button" data-vthumb="' + k + '" class="' + (k === i ? 'is-on' : '') + '">' +
        '<img src="' + x.thumb + '" alt="" draggable="false"></button>';
    }).join('');
    var on = strip.querySelector('.is-on');
    if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest', inline: 'center' });
  }

  function step(dir) {
    var i = openIndex();
    if (i < 0) return;
    var n = i + dir;
    if (n < 0 || n >= S.openList.length) return;
    S.openId = S.openList[n].id;
    paintViewer();
  }

  /* ======================= 数据动作 ======================= */
  function refresh() {
    var ids = Object.keys(S.picked);
    var alive = {};
    ids.forEach(function (id) {
      for (var i = 0; i < S.items.length; i++) if (S.items[i].id === id) { alive[id] = 1; break; }
    });
    S.picked = alive;
    if (!Object.keys(S.picked).length && S.sel && S.tab === 'library') S.sel = false;
    paint(true);
  }

  function toggleFav(id) {
    for (var i = 0; i < S.items.length; i++) {
      if (S.items[i].id === id) {
        S.items[i].fav = !S.items[i].fav;
        var rec = S.items[i];
        putRec(rec).catch(function () { Miya.toast('没存上，再试一次'); });
        return rec.fav;
      }
    }
    return false;
  }

  function removeIds(ids) {
    if (!ids.length) return Promise.resolve();
    return Promise.all(ids.map(function (id) { return delRec(id).catch(function () { }); })).then(function () {
      S.items = S.items.filter(function (i) { return ids.indexOf(i.id) === -1; });
      ids.forEach(function (id) { delete S.picked[id]; });
    });
  }

  function saveLocal(it) {
    var a = document.createElement('a');
    var ext = /^data:image\/jpe?g/.test(it.full) ? 'jpg' : (/^data:image\/webp/.test(it.full) ? 'webp' : 'png');
    a.href = it.full;
    a.download = (it.name ? it.name.replace(/[\\/:*?"<>|]/g, '_') : 'miya-' + ymd(it.t).replace(/[年月]/g, '-').replace('日', '')) + '.' + ext;
    document.body.appendChild(a);
    a.click();
    a.remove();
    Miya.toast('已保存到下载目录');
  }

  /* ======================= 导入 ======================= */
  function addFiles(files) {
    var arr = [].slice.call(files).filter(function (f) { return /^image\//.test(f.type); });
    if (!arr.length) { Miya.toast('选的是图片才行'); return; }

    var done = 0, fail = 0;
    var now = Date.now();

    arr.reduce(function (p, f, i) {
      return p.then(function () {
        Miya.toast('正在导入 ' + (i + 1) + ' / ' + arr.length);
        var url = URL.createObjectURL(f);
        return makeRecord(url, {
          t: now + i,
          name: String(f.name || '').replace(/\.[^.]+$/, ''),
          kind: 'upload'
        }).then(function (rec) {
          return putRec(rec).then(function () {
            S.items.unshift(rec);
            done++;
          });
        }).then(function () {
          URL.revokeObjectURL(url);
        }).catch(function (e) {
          fail++;
          console.warn('[photos] 导入失败', e);
          try { URL.revokeObjectURL(url); } catch (x) { }
        });
      });
    }, Promise.resolve()).then(function () {
      Miya.toast(done + ' 张已存进相册' + (fail ? '，' + fail + ' 张失败' : ''));
      paint(S.tab === 'library');
    });
  }

  /* 外部调用：把一张图存进相册（生成图 / 远程图都行） */
  function save(src, opts) {
    if (!src) return Promise.reject(new Error('没有图片'));
    var p = S.ready ? Promise.resolve() : loadAll();
    return p.then(function () {
      return makeRecord(src, opts || {});
    }).then(function (rec) {
      return putRec(rec).then(function () {
        S.items.unshift(rec);
        if (root) paint(true);
        Miya.toast('已存入相册');
        return rec;
      });
    });
  }

  Miya.Photos = {
    save: save,
    count: function () { return S.items.length; },
    open: function () { Miya.openApp('photos'); }
  };

  /* ======================= 数据加载 ======================= */
  function loadAll() {
    return allRec().then(function (list) {
      S.items = list.sort(function (a, b) { return b.t - a.t; });
      S.ready = true;
      S.err = '';
    }).catch(function (e) {
      S.items = [];
      S.ready = true;
      S.err = String((e && e.message) || e);
      console.warn('[photos] 读取失败', e);
      return loadFallback();
    });
  }

  /* IndexedDB 用不了时退到 localStorage（容量小，聊胜于无） */
  function loadFallback() {
    try {
      var raw = localStorage.getItem('miya.photos.fallback');
      if (!raw) return;
      var arr = JSON.parse(raw);
      if (Array.isArray(arr)) S.items = arr;
    } catch (e) { }
  }

  /* ======================= 事件 ======================= */
  function onCell(id) {
    if (S.sel) {
      if (S.picked[id]) delete S.picked[id]; else S.picked[id] = 1;
      paint(true);
      return;
    }
    openViewer(id, currentList());
  }

  function onClick(e) {
    var t = e.target;

    /* 页签 */
    var tab = t.closest('[data-tab]');
    if (tab) {
      var k = tab.getAttribute('data-tab');
      var sc = root.querySelector('[data-scroll]');
      S.scroll[S.tab] = sc.scrollTop;
      if (S.tab === k) { sc.scrollTo({ top: 0, behavior: 'smooth' }); return; }
      S.tab = k; S.album = null; S.sel = false; S.picked = {};
      paint();
      sc.scrollTop = S.scroll[k] || 0;
      return;
    }

    /* 分组粒度 */
    var seg = t.closest('[data-seg]');
    if (seg) {
      S.seg = seg.getAttribute('data-seg');
      root.querySelector('[data-scroll]').scrollTop = 0;
      paint();
      return;
    }

    /* 相簿右上角的加号：用最近的聊天画一张 */
    if (t.closest('[data-gen]')) { openGenSheet(); return; }

    /* 上传 */
    if (t.closest('[data-up]')) {
      if (fileInput) fileInput.click();
      return;
    }

    /* 选择模式 */
    if (t.closest('[data-sel]')) {
      S.sel = !S.sel; S.picked = {};
      paint(true);
      return;
    }
    if (t.closest('[data-sel-cancel]')) { S.sel = false; S.picked = {}; paint(true); return; }

    if (t.closest('[data-sel-all]')) {
      var allList = currentList();
      var isAll = allList.length > 0 && Object.keys(S.picked).length === allList.length;
      S.picked = {};
      if (!isAll) allList.forEach(function (x) { S.picked[x.id] = 1; });
      paint(true);
      return;
    }

    if (t.closest('[data-sel-fav]')) {
      var ids = Object.keys(S.picked);
      if (!ids.length) return;
      ids.forEach(function (id) {
        for (var i = 0; i < S.items.length; i++) {
          if (S.items[i].id === id) {
            S.items[i].fav = true;
            putRec(S.items[i]).catch(function () { });
            break;
          }
        }
      });
      Miya.toast(ids.length + ' 张已收藏');
      S.sel = false; S.picked = {};
      paint(true);
      return;
    }

    if (t.closest('[data-sel-del]')) {
      var delIds = Object.keys(S.picked);
      if (!delIds.length) return;
      ask('删除 ' + delIds.length + ' 张照片？', '删除后不能恢复。', function () {
        removeIds(delIds).then(function () {
          S.sel = false; S.picked = {};
          Miya.toast('已删除');
          paint(true);
        });
      });
      return;
    }

    /* 更多菜单 */
    if (t.closest('[data-more]')) {
      openSheet('相册', [
        { label: '用聊天画一张', icon: IC.plus, act: function () { openGenSheet(); } },
        { label: '上传照片', icon: IC.upload, act: function () { if (fileInput) fileInput.click(); } },
        {
          label: '拍照', icon: IC.share, act: function () {
            if (fileInput) { fileInput.setAttribute('capture', 'environment'); fileInput.click(); }
          }
        },
        {
          label: '排序方式', val: S.sort === 'new' ? '最新在前' : '最早在前', icon: IC.list || IC.lib,
          act: function () {
            S.sort = S.sort === 'new' ? 'old' : 'new';
            Miya.toast('已切换为' + (S.sort === 'new' ? '最新在前' : '最早在前'));
            paint(true);
          }
        },
        {
          label: '关于相册', val: S.items.length + ' 张 · ' + kb(S.items.reduce(function (a, i) { return a + (i.size || 0); }, 0)),
          icon: IC.info, act: function () { showAbout(); }
        }
      ]);
      return;
    }

    /* 相簿卡片 */
    var alb = t.closest('[data-alb]');
    if (alb) {
      var id = alb.getAttribute('data-alb');
      var name = alb.querySelector('.ph-alb-n');
      S.album = { id: id, name: name ? name.textContent : '相簿' };
      root.querySelector('[data-scroll]').scrollTop = 0;
      paint();
      return;
    }
    if (t.closest('[data-alb-back]')) {
      S.album = null; S.seg = 'all';
      paint();
      return;
    }

    /* 回忆卡 */
    var mem = t.closest('[data-mem]');
    if (mem) {
      var key = mem.getAttribute('data-mem');
      var group = baseList().filter(function (i) {
        var d = dOf(i.t);
        return mkey(i.t) + '-' + pad2(d.getDate()) === key;
      });
      if (group.length) openViewer(group[0].id, group);
      return;
    }

    /* 单元格 / 精选 */
    var cell = t.closest('[data-cell]');
    if (cell) { onCell(cell.getAttribute('data-cell')); return; }

    /* 搜索筛选 */
    var chip = t.closest('[data-chip]');
    if (chip) {
      S.filter = chip.getAttribute('data-chip');
      paint(true);
      return;
    }

    /* ---------- 覆盖层 ---------- */
    if (t.closest('[data-ovclose]')) { closeOv(); askYes = null; return; }
    if (t.closest('[data-vclose]')) { closeOv(); return; }

    var vthumb = t.closest('[data-vthumb]');
    if (vthumb) {
      var idx = parseInt(vthumb.getAttribute('data-vthumb'), 10);
      if (S.openList[idx]) { S.openId = S.openList[idx].id; paintViewer(); }
      return;
    }

    if (t.closest('[data-vmore]')) {
      var cur = S.openList[openIndex()];
      if (!cur) return;
      S.sheetBack = cur.id;
      openSheet('照片', [
        { label: '存储到本地', icon: IC.share, act: function () { saveLocal(cur); } },
        {
          label: cur.fav ? '取消收藏' : '收藏这张', icon: IC.heart,
          act: function () { toggleFav(cur.id); paintViewer(); paint(true); }
        },
        { label: '照片信息', icon: IC.info, act: function () { showInfo(cur); } }
      ]);
      return;
    }

    var vtool = t.closest('[data-vtool]');
    if (vtool) {
      var act = vtool.getAttribute('data-vtool');
      var it = S.openList[openIndex()];
      if (!it) return;
      if (act === 'save') { saveLocal(it); return; }
      if (act === 'fav') {
        toggleFav(it.id);
        paintViewer();
        paint(true);
        return;
      }
      if (act === 'info') { showInfo(it); return; }
      if (act === 'del') {
        ask('删除这张照片？', ymd(it.t) + ' ' + hm(it.t) + ' · 删除后不能恢复', function () {
          var at = openIndex();
          removeIds([it.id]).then(function () {
            var rest = S.openList.filter(function (x) { return x.id !== it.id; });
            S.openList = rest;
            if (!rest.length) { closeOv(); }
            else {
              var n = Math.min(at, rest.length - 1);
              S.openId = rest[n].id;
              paintViewer();
            }
            Miya.toast('已删除');
            paint(true);
          });
        });
        return;
      }
    }

    var row = t.closest('[data-row]');
    if (row) {
      var r = sheetRows[parseInt(row.getAttribute('data-row'), 10)];
      if (r && r.act) { closeOv(); setTimeout(r.act, 60); }
      return;
    }

    var ans = t.closest('[data-ask]');
    if (ans) {
      var yes = ans.getAttribute('data-ask') === '1';
      var fn = askYes;
      closeOv();
      askYes = null;
      if (yes && fn) setTimeout(fn, 60);
      return;
    }
  }

  function onInput(e) {
    var q = e.target.closest('[data-q]');
    if (!q) return;
    S.q = q.value;

    var sc = root.querySelector('[data-scroll]');
    var res = sc.querySelector('.ph-res');
    if (!res) return;

    var list = searchItems();
    res.innerHTML = list.length
      ? '<div class="ph-sech"><b>' + (S.q ? '找到 ' + list.length + ' 张' : '共 ' + list.length + ' 张') + '</b></div>' + gridHTML(list)
      : '<div class="ph-empty"><b>没有匹配的照片</b><p>换个年份或月份试试，比如「2026」或「12月」</p></div>';
  }

  function onKey(e) {
    if (!S.openId) return;
    if (e.key === 'ArrowLeft') step(-1);
    if (e.key === 'ArrowRight') step(1);
    if (e.key === 'Escape') closeOv();
  }

  /* 信息表 */
  function showInfo(it) {
    S.sheetBack = it.id;
    var rows = [
      ['日期', ymd(it.t) + ' ' + hm(it.t)],
      ['尺寸', (it.w || '?') + ' × ' + (it.h || '?')],
      ['来源', it.kind === 'ai' ? '生成' : '上传'],
      ['占用', it.remote ? '外链，未压缩' : kb(it.size)],
      ['名称', it.name || '未命名']
    ];
    if (it.note) rows.push(['说明', it.note]);
    var el = ov();
    el.innerHTML = '<div class="ph-dim" data-ovclose></div>' +
      '<div class="ph-infobox"><div class="ph-infoimg"><img src="' + it.thumb + '" alt=""></div>' +
      '<div class="ph-inforows">' + rows.map(function (r) {
        return '<div class="ph-inforow"><span>' + esc(r[0]) + '</span><b>' + esc(r[1]) + '</b></div>';
      }).join('') + '</div>' +
      '<button class="ph-row ph-row-cancel" type="button" data-ovclose>完成</button></div>';
    el.className = 'ph-ov is-on';
  }

  function showAbout() {
    var n = S.items.length;
    var total = S.items.reduce(function (a, i) { return a + (i.size || 0); }, 0);
    openSheet('关于相册', [
      { label: '照片总数', val: n + ' 张', icon: IC.lib },
      { label: '占用空间', val: kb(total), icon: IC.album },
      { label: '存储位置', val: '本机浏览器', icon: IC.info },
      {
        label: '清空相册', icon: IC.trash, danger: true, val: '不可恢复',
        act: function () {
          ask('清空整个相册？', '共 ' + n + ' 张，删掉就找不回来了。', function () {
            removeIds(S.items.map(function (i) { return i.id; })).then(function () {
              S.items = []; S.picked = {}; S.sel = false;
              Miya.toast('相册已清空');
              paint();
            });
          });
        }
      }
    ]);
  }

  /* 相册要接管整个外壳（去掉内边距、收起外壳标题栏）
   不用 :has()，直接给容器挂 class，兼容性更稳 */
  function syncShell() {
    var shell = document.getElementById('app-view-container');
    if (!shell) return;
    shell.classList.toggle('is-photos', !!shell.querySelector('.ph-app'));
  }

  var shellWatched = false;
  function watchShell() {
    if (shellWatched) return;
    var body = document.getElementById('app-view-body');
    if (!body || !window.MutationObserver) return;
    shellWatched = true;
    new MutationObserver(syncShell).observe(body, { childList: true });
    window.addEventListener('hashchange', function () { setTimeout(syncShell, 60); });
  }

  /* ======================= 注册 ======================= */
  Miya.register({
    id: 'photos',
    name: '相册',
    icon: 'photos',
    subtitle: '本机照片',
    render: function (host) {
      host.classList.add('ph-host');
      host.innerHTML =
        '<div class="ph-app">' +
          '<div class="ph-scroll" data-scroll><div class="ph-loading">正在打开相册…</div></div>' +
          '<div class="ph-seg" data-segwrap></div>' +
          '<nav class="ph-tabs" data-tabs></nav>' +
          '<div class="ph-ov" data-ov></div>' +
        '</div>';

      root = host.querySelector('.ph-app');
      S.tab = 'library'; S.seg = 'all'; S.album = null; S.sel = false; S.picked = {};
      S.q = ''; S.filter = 'all';

      fileInput = document.createElement('input');
      fileInput.type = 'file';
      fileInput.accept = 'image/*';
      fileInput.multiple = true;
      fileInput.style.display = 'none';
      root.appendChild(fileInput);
      fileInput.addEventListener('change', function () {
        if (this.files && this.files.length) addFiles(this.files);
        this.value = '';
        this.removeAttribute('capture');
      });

      root.addEventListener('click', onClick);
      root.addEventListener('input', onInput);
      root.addEventListener('keydown', onKey);

      loadAll().then(function () {
        paint();
        if (S.err) setTimeout(function () { Miya.toast('相册没打开：' + S.err); }, 300);
      });

      watchShell();
      syncShell();
    }
  });

  /* 把 photos 图标下的副标题改成真实张数 */
  var oldRefresh = Miya.refreshDesktop;
  if (typeof oldRefresh === 'function') {
    Miya.refreshDesktop = function () {
      var r = oldRefresh.apply(Miya, arguments);
      var app = Miya.getApp && Miya.getApp('photos');
      if (app) app.subtitle = S.items.length ? S.items.length + ' 张照片' : '本机照片';
      return r;
    };
  }
})();
