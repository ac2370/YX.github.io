/* =========================================================================
 * js/theater.js — 剧场
 * 自己写前情提要 → 存成一部戏 → 选一个人来演，或者让它自己往下写
 * 剧本存 localStorage（theater.plays.v1），每一场单独存 IndexedDB
 * （miya_theater_v1.sessions），不写进聊天记录
 * ========================================================================= */
(function () {
  'use strict';
  var Miya = window.Miya;
  if (!Miya || !Miya.register) return;

  var esc = Miya.esc || function (s) { return String(s == null ? '' : s); };
  var CONTACT_KEY = 'chat.contacts.v5';
  var PLAYS_KEY = 'theater.plays.v1';

  /* ======================= 图标 ======================= */
  function svg(d, w) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (w || 1.6) +
      '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
  }
  var IC = {
    back: svg('<path d="M15 5 8 12l7 7"/>', 2),
    more: svg('<circle cx="5.6" cy="12" r="1.35" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.35" fill="currentColor" stroke="none"/><circle cx="18.4" cy="12" r="1.35" fill="currentColor" stroke="none"/>'),
    send: svg('<path d="M5 12h13M12.5 6.5 18.5 12l-6 5.5"/>', 1.9),
    play: svg('<path d="M8.6 5.4v13.2L19 12z"/>'),
    close: svg('<path d="M6 6l12 12M18 6 6 18"/>', 1.9),
    restart: svg('<path d="M4.8 9.6A8 8 0 1 1 12 20a7.9 7.9 0 0 1-5.9-2.6"/><path d="M4.4 4.8v5h5"/>'),
    flag: svg('<path d="M6.4 20V4.6"/><path d="M6.4 5.4h10.8l-1.9 3.5 1.9 3.5H6.4"/>'),
    book: svg('<path d="M4.6 5.4A1.8 1.8 0 0 1 6.4 3.6H19v16.8H6.4a1.8 1.8 0 0 0-1.8 1.8z"/><path d="M4.6 17.4h14.4"/>'),
    arrow: svg('<path d="M9.5 5 16 12l-6.5 7"/>'),
    pen: svg('<path d="M4.8 19.2h3.4l9.3-9.3-3.4-3.4-9.3 9.3z"/><path d="M13.9 6.9l3.4 3.4"/>'),
    plus: svg('<path d="M12 5.2v13.6M5.2 12h13.6"/>', 1.9),
    trash: svg('<path d="M4.6 6.8h14.8"/><path d="M9.4 6.8V4.9a1.2 1.2 0 0 1 1.2-1.2h2.8a1.2 1.2 0 0 1 1.2 1.2v1.9"/><path d="M6.6 6.8 7.5 19a1.6 1.6 0 0 0 1.6 1.5h5.8a1.6 1.6 0 0 0 1.6-1.5l.9-12.2"/>'),
    mask: svg('<path d="M4.2 5.6h15.6v5.2a7.8 7.8 0 0 1-7.8 7.8 7.8 7.8 0 0 1-7.8-7.8z"/><path d="M8.6 9.4h1.4M14 9.4h1.4"/>'),
    quill: svg('<path d="M4.8 19.2c0-6 4.2-11.4 14.4-14.4-1.2 9.6-6 13.8-12 14.4"/><path d="M4.8 19.2 9 15"/>'),
    undo: svg('<path d="M9.6 14.4 4.8 9.6l4.8-4.8"/><path d="M4.8 9.6h9.6a5.4 5.4 0 0 1 0 10.8H9.2"/>', 1.7)
  };

  /* ======================= 时间 ======================= */
  function pad(n) { return String(n).padStart(2, '0'); }
  function dt(t) { return new Date(t || Date.now()); }
  function hm(t) { var d = dt(t); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function dayLabel(t) {
    var now = Date.now();
    var d = dt(t), n = dt(now);
    var same = d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
    if (same) return '今天 ' + hm(t);
    var y = new Date(now); y.setDate(y.getDate() - 1);
    if (d.getFullYear() === y.getFullYear() && d.getMonth() === y.getMonth() && d.getDate() === y.getDate()) {
      return '昨天 ' + hm(t);
    }
    return (d.getMonth() + 1) + '月' + d.getDate() + '日';
  }

  /* ======================= 存储：场次 ======================= */
  var DB_NAME = 'miya_theater_v1';
  var STORE = 'sessions';
  var dbP = null;
  function openDB() {
    if (dbP) return dbP;
    dbP = new Promise(function (res, rej) {
      if (!window.indexedDB) { rej(new Error('浏览器不支持本地剧场')); return; }
      var req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = function (e) {
        var d = e.target.result;
        if (!d.objectStoreNames.contains(STORE)) {
          var s = d.createObjectStore(STORE, { keyPath: 'id' });
          s.createIndex('u', 'u', { unique: false });
        }
      };
      req.onsuccess = function () { res(req.result); };
      req.onerror = function () { rej(req.error || new Error('打开剧场失败')); };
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
      });
    });
  }
  function newId() {
    return 'th' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  /* ======================= 存储：剧本 ======================= */
  function loadPlays() {
    var raw = Miya.store.get(PLAYS_KEY, []);
    return Array.isArray(raw) ? raw : [];
  }
  function savePlays(list) {
    S.plays = list;
    Miya.store.set(PLAYS_KEY, list);
  }
  function playById(id) {
    for (var i = 0; i < S.plays.length; i++) if (S.plays[i].id === id) return S.plays[i];
    return null;
  }

  /* ======================= 联系人 ======================= */
  function contacts() {
    return (Miya.store.get(CONTACT_KEY, []) || []).map(function (c) {
      return {
        id: c.id,
        name: c.name || '未命名',
        persona: (c.persona || '') + (c.personality ? '\n' + c.personality : ''),
        /* 原始人设单独留一份：persona 上面这段把性格拼进去了，剧场再用会重复一次 */
        rawPersona: c.persona || '',
        /* 单独留一份性格和标签：剧场要的是「人物底子」，身份另由前情定 */
        personality: c.personality || '',
        tags: Array.isArray(c.tags) ? c.tags : [],
        avatar: c.avatar || ''
      };
    });
  }
  function charOf(id) {
    var all = contacts();
    for (var i = 0; i < all.length; i++) if (all[i].id === id) return all[i];
    return null;
  }
  function meName() {
    /* 先认「设置 → 我的身份」那张卡；settings 里的旧 name 只是上一版的遗留，
       以前只读它，导致身份卡改了名字剧场还叫「我」 */
    if (Miya.Identity && Miya.Identity.name) {
      var nm = Miya.Identity.name();
      if (nm && nm !== '(^_^)') return nm;
    }
    var m = Miya.settings && Miya.settings.get ? Miya.settings.get() : null;
    if (m && m.name) return m.name;
    try {
      var s = Miya.store.get('settings.v1', null) || {};
      if (s.name) return s.name;
    } catch (e) { /* 忽略 */ }
    return '我';
  }

  /* ======================= 状态 ======================= */
  var S = {
    page: 'home',        // home | edit | brief | scene | story
    plays: [],
    sessions: [],
    session: null,
    draft: null,         // 编辑中的剧本 {id?, title, premise}
    curPlay: null,       // brief 页看的那部
    archiveSession: null,// 正在看的已落幕场次
    restartFrom: null,   // 从哪一场已落幕的戏重开
    input: '',
    busy: '',
    ov: '',              // '' | 'pick' | 'menu' | 'ask' | 'pmenu' | 'restart'
    pickPlay: null,
    pickMode: 'act',
    pmenuPlay: null,
    ask: null
  };

  var hostEl = null;

  function loadAll() {
    return allRec().then(function (rows) {
      S.sessions = (rows || []).sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); });
    });
  }

  function liveSessions() {
    return S.sessions.filter(function (s) { return s.status === 'active'; });
  }
  function sessionById(id) {
    for (var i = 0; i < S.sessions.length; i++) if (S.sessions[i].id === id) return S.sessions[i];
    return null;
  }
  function liveOf(playId) {
    for (var i = 0; i < S.sessions.length; i++) {
      var s = S.sessions[i];
      if (s.playId === playId && s.status === 'active') return s;
    }
    return null;
  }

  /* 一部戏可以落幕很多次：每次结束都是一场独立的「完结剧目」，
     重开时新建一场，旧的那场留在档案里，不覆盖。 */
  function endedSessions() {
    return S.sessions.filter(function (s) { return s.status === 'ended'; })
      .sort(function (a, b) { return (b.endedAt || b.updatedAt || 0) - (a.endedAt || a.updatedAt || 0); });
  }
  function endedOf(playId) {
    return S.sessions.filter(function (s) {
      return s.playId === playId && s.status === 'ended';
    });
  }
  function lastEndedOf(playId) {
    var list = endedOf(playId).slice().sort(function (a, b) {
      return (b.endedAt || b.updatedAt || 0) - (a.endedAt || a.updatedAt || 0);
    });
    return list[0] || null;
  }
  function playTitleOf(s) {
    var p = playById(s && s.playId);
    return (p && p.title) || (s && s.playTitle) || (s && s.title) || '无题';
  }
  function roundNoOf(s) {
    if (!s) return 1;
    var n = Number(s.roundNo);
    if (n > 0) return n;
    var list = endedOf(s.playId).slice().sort(function (a, b) {
      return (a.startedAt || a.endedAt || 0) - (b.startedAt || b.endedAt || 0);
    });
    var i = list.indexOf(s);
    return i >= 0 ? i + 1 : 1;
  }
  function roundNameOf(s) {
    return '第 ' + roundNoOf(s) + ' 轮';
  }

  /* ======================= 渲染工具 ======================= */
  function rich(text) {
    var s = esc(String(text || ''));
    s = s.replace(/\*([^*\n]{1,80})\*/g, '<em class="th-act">$1</em>');
    s = s.replace(/\n/g, '<br>');
    return s;
  }
  function avatarOf(name) {
    return esc(String(name || '?').trim().slice(0, 1) || '?');
  }
  function turnsOf(s) {
    return s.msgs.filter(function (m) { return m.role === 'char'; }).length;
  }
  function partsOf(s) {
    return s.msgs.filter(function (m) { return m.role === 'story'; }).length;
  }
  function leadOf(title) {
    return String(title || '戏').trim().slice(0, 1) || '戏';
  }
  function oneLine(text, n) {
    var s = String(text || '').replace(/\s+/g, ' ').trim();
    var max = n || 34;
    return s.length > max ? s.slice(0, max) + '…' : s;
  }

  /* ======================= 首页 ======================= */
  function homeHTML() {
    var live = liveSessions();
    var endedCount = endedSessions().length;
    var head = [
      '<header class="th-head">',
      '  <div class="th-head-l">',
      '    <h1>剧场</h1>',
      '    <p>' + (S.plays.length ? S.plays.length + ' 部戏' : '先写一个前情提要') + '</p>',
      '  </div>',
      '  <button class="th-head-arch" type="button" data-archive-home aria-label="完结剧目">',
      '    <span class="th-head-arch-ic">' + IC.book + '</span>',
      '    <span>完结</span>',
      '    <i>' + endedCount + '</i>',
      '  </button>',
      '</header>'
    ].join('');

    var liveHTML = '';
    if (live.length) {
      liveHTML = [
        '<div class="th-sec">正在演</div>',
        live.slice(0, 4).map(function (s) {
          var isStory = s.mode === 'story';
          return [
            '<button class="th-live" type="button" data-continue="' + esc(s.id) + '">',
            '  <span class="th-live-bar"></span>',
            '  <span class="th-live-main">',
            '    <span class="th-live-top">',
            '      <b>《' + esc(s.title || '无题') + '》</b>',
            '      <i>' + (isStory ? '写到第 ' + (partsOf(s) + 1) + ' 段' : '已聊 ' + turnsOf(s) + ' 句') + '</i>',
            '    </span>',
            '    <span class="th-live-sub">' + esc(s.charName) + ' · ' + esc(dayLabel(s.updatedAt)) + '</span>',
            '  </span>',
            '  <span class="th-live-go">' + IC.arrow + '</span>',
            '</button>'
          ].join('');
        }).join('')
      ].join('');
    }

    var archiveEntry = endedCount
      ? [
        '<button class="th-arch-entry" type="button" data-archive-home>',
        '  <span class="th-arch-entry-ic">' + IC.book + '</span>',
        '  <span class="th-arch-entry-main">',
        '    <b>完结剧目</b>',
        '    <em>' + endedCount + ' 场落幕 · 点开看每一轮的结尾</em>',
        '  </span>',
        '  <span class="th-arch-entry-go">' + IC.arrow + '</span>',
        '</button>'
      ].join('')
      : '';

    var listHTML;
    if (!S.plays.length) {
      listHTML = [
        '<div class="th-empty">',
        '  <p>还没有戏</p>',
        '  <span>写一段前情提要，交代谁在哪、发生了什么</span>',
        '</div>'
      ].join('');
    } else {
      listHTML = [
        '<div class="th-sec">我的戏</div>',
        '<div class="th-plays">',
        S.plays.map(function (p) {
          var last = liveOf(p.id);
          var done = endedOf(p.id);
          var latestEnd = lastEndedOf(p.id);
          var meta = last
            ? '和 ' + last.charName + ' · ' + (last.mode === 'story' ? '写到第 ' + (partsOf(last) + 1) + ' 段' : '已聊 ' + turnsOf(last) + ' 句')
            : (done.length
              ? '已落幕 ' + done.length + ' 轮 · 最近《' + (latestEnd && latestEnd.title || p.title) + '》'
              : '还没开演');
          return [
            '<div class="th-item">',
            '  <button class="th-play" type="button" data-brief="' + esc(p.id) + '">',
            '    <span class="th-cover"><span>' + esc(leadOf(p.title)) + '</span></span>',
            '    <span class="th-play-main">',
            '      <b>' + esc(p.title) + '</b>',
            '      <em>' + esc(oneLine(p.premise, 40)) + '</em>',
            '      <span class="th-tags"><i>' + esc(meta) + '</i></span>',
            '    </span>',
            '  </button>',
            '  <button class="th-item-more" type="button" data-pmenu="' + esc(p.id) + '" aria-label="更多">' + IC.more + '</button>',
            '</div>'
          ].join('');
        }).join(''),
        '</div>'
      ].join('');
    }

    return [
      '<div class="th-app">',
      head,
      '<div class="th-scroll">',
      liveHTML,
      archiveEntry,
      listHTML,
      '<div class="th-new-wrap"><button class="th-new" type="button" data-newplay><span class="th-new-ic">' + IC.plus + '</span>写一个前情提要</button></div>',
      '<div class="th-foot">每一场单独存，只收进「完结剧目」，不写进日记和聊天记录。</div>',
      '</div>',
      S.ov ? overlayHTML() : '',
      '</div>'
    ].join('');
  }

  /* ======================= 写前情提要 ======================= */
  function editHTML() {
    var d = S.draft || {};
    return [
      '<div class="th-app th-form">',
      '  <header class="th-top">',
      '    <button class="th-top-btn" type="button" data-edit-cancel aria-label="返回">' + IC.back + '</button>',
      '    <div class="th-top-mid"><b>' + (d.id ? '改前情提要' : '新的戏') + '</b></div>',
      '    <button class="th-top-save" type="button" data-edit-save>保存</button>',
      '  </header>',
      '  <div class="th-fscroll">',
      '    <input class="th-in-title" type="text" data-f="title" maxlength="24" placeholder="标题（不填就用第一句）" value="' + esc(d.title || '') + '">',
      '    <textarea class="th-in-body" data-f="premise" placeholder="写清楚：谁在哪里、发生了什么、现在停在哪一步。&#10;&#10;比如：她是我大学同学，毕业后五年没见。今天下午在旧书店撞上了，两个人都愣了一下，她手里还抱着那本我们当年一起买的书。&#10;&#10;后面想怎么走，可以不写——剩下的交给它。">' + esc(d.premise || '') + '</textarea>',
      '    <p class="th-tip">保存之后：可以选一个人来演，也可以让它自己往下写。</p>',
      '  </div>',
      '</div>'
    ].join('');
  }

  /* ======================= 一部戏 ======================= */
  function briefHTML() {
    var p = S.curPlay;
    if (!p) { S.page = 'home'; return homeHTML(); }
    var live = liveOf(p.id);
    var done = endedOf(p.id);
    var latestEnd = lastEndedOf(p.id);
    var acts = p.premise ? (p.premise.length / 300).toFixed(0) : 1;
    return [
      '<div class="th-app th-brief">',
      '  <header class="th-top">',
      '    <button class="th-top-btn" type="button" data-brief-back aria-label="返回">' + IC.back + '</button>',
      '    <div class="th-top-mid"><b>《' + esc(p.title) + '》</b><em>' + esc(p.premise.replace(/\s/g, '').length) + ' 字前情</em></div>',
      '    <button class="th-top-btn" type="button" data-pmenu="' + esc(p.id) + '" aria-label="更多">' + IC.more + '</button>',
      '  </header>',
      '  <div class="th-bscroll">',
      '    <div class="th-bsec">前情提要</div>',
      '    <div class="th-bbrief">' + rich(p.premise) + '</div>',
      live
        ? '    <div class="th-bnote">有一场还没收：' + esc(live.charName) + ' · ' +
          (live.mode === 'story' ? '写到第 ' + (partsOf(live) + 1) + ' 段' : '已聊 ' + turnsOf(live) + ' 句') + '</div>'
        : (done.length
          ? '    <div class="th-bnote">已落幕 ' + done.length + ' 轮 · 最近《' + esc(latestEnd && latestEnd.title || p.title) + '》</div>'
          : ''),
      '  </div>',
      '  <div class="th-acts">',
      live
        ? '    <button class="th-act-btn is-main" type="button" data-continue="' + esc(live.id) + '">继续' + (live.mode === 'story' ? '往下写' : '演这场') + '</button>'
        : [
          '    <button class="th-act-btn" type="button" data-go="act"><span class="th-act-ic">' + IC.mask + '</span>选人来演</button>',
          '    <button class="th-act-btn" type="button" data-go="story"><span class="th-act-ic">' + IC.quill + '</span>往下写</button>',
          done.length
            ? '    <button class="th-act-btn" type="button" data-brief-restart>重新开始</button>'
            : ''
        ].join(''),
      '  </div>',
      S.ov ? overlayHTML() : '',
      '</div>'
    ].join('');
  }

  /* ======================= 完结剧目 ======================= */
  function archivePeek(s) {
    var list = (s && s.msgs) || [];
    for (var i = list.length - 1; i >= 0; i--) {
      var m = list[i];
      if (m && m.role !== 'system' && String(m.text || '').trim()) return String(m.text);
    }
    return '';
  }

  function archiveHTML() {
    var list = endedSessions();
    var cards = list.length
      ? list.map(function (s) {
        var play = playTitleOf(s);
        return [
          '<div class="th-arch-row">',
          '  <button class="th-arch-card" type="button" data-archive="' + esc(s.id) + '">',
          '    <span class="th-arch-badge">落幕</span>',
          '    <span class="th-arch-main">',
          '      <b>《' + esc(s.title || play) + '》</b>',
          '      <em>' + esc(play) + ' · ' + esc(s.charName || '') + ' · ' + roundNameOf(s) + '</em>',
          '      <span>' + esc(oneLine(s.summary || archivePeek(s), 72)) + '</span>',
          '      <i>' + esc(dayLabel(s.endedAt || s.updatedAt)) + '</i>',
          '    </span>',
          '  </button>',
          '  <button class="th-arch-del" type="button" data-arch-del="' + esc(s.id) + '" aria-label="删除这一轮">' + IC.trash + '</button>',
          '</div>'
        ].join('');
      }).join('')
      : [
        '<div class="th-empty">',
        '  <p>还没有落幕的戏</p>',
        '  <span>在场景里点「结束这场」，这一轮就会收在这里</span>',
        '</div>'
      ].join('');

    return [
      '<div class="th-app th-archive">',
      '  <header class="th-top">',
      '    <button class="th-top-btn" type="button" data-archive-home-back aria-label="返回">' + IC.back + '</button>',
      '    <div class="th-top-mid"><b>完结剧目</b><em>' + list.length + ' 场落幕</em></div>',
      '    <span class="th-top-sp"></span>',
      '  </header>',
      '  <div class="th-bscroll">',
      cards,
      '  </div>',
      '  <div class="th-foot">每一轮单独存档；重开不会覆盖上一轮。</div>',
      S.ov ? overlayHTML() : '',
      '</div>'
    ].join('');
  }

  function archiveViewHTML() {
    var s = S.archiveSession;
    if (!s) return archiveHTML();
    var play = playTitleOf(s);
    var body = [];
    body.push('<div class="th-bsec">前情提要</div>');
    body.push('<div class="th-abrief">' + rich(s.premise) + '</div>');
    /* 剧情模式的 summary 就是全文，下面会逐段展开，别重复显示 */
    if (s.summary && s.mode !== 'story') {
      body.push('<div class="th-bsec">落幕回忆</div>');
      body.push('<div class="th-abrief">' + rich(s.summary) + '</div>');
    }

    if (s.mode === 'story') {
      var parts = (s.msgs || []).filter(function (m) { return m.role === 'story'; });
      parts.forEach(function (m) {
        body.push('<p class="th-story-p">' + rich(m.text) + '</p>');
      });
    } else {
      (s.msgs || []).forEach(function (m) {
        if (!m || m.role === 'system') return;
        if (m.role === 'me') {
          body.push('<div class="th-line is-me"><div class="th-bub">' + rich(m.text) + '</div></div>');
        } else {
          body.push('<div class="th-line is-char"><span class="th-face">' + avatarOf(s.charName) +
            '</span><div class="th-bub">' + rich(m.text) + '</div></div>');
        }
      });
    }

    return [
      '<div class="th-app th-archive-view">',
      '  <header class="th-top">',
      '    <button class="th-top-btn" type="button" data-archive-list aria-label="返回">' + IC.back + '</button>',
      '    <div class="th-top-mid">',
      '      <b>《' + esc(s.title || play) + '》</b>',
      '      <em>' + esc(play) + ' · ' + esc(s.charName || '') + ' · ' + roundNameOf(s) + '</em>',
      '    </div>',
      '    <span class="th-top-sp"></span>',
      '  </header>',
      '  <div class="th-astage" data-stage>',
      body.join(''),
      '  </div>',
      '  <div class="th-acts">',
      '    <button class="th-act-btn is-main" type="button" data-archive-restart>重新开始这一部</button>',
      '    <button class="th-act-btn is-danger" type="button" data-arch-del="' + esc(s.id) + '">删除这一轮</button>',
      '  </div>',
      S.ov ? overlayHTML() : '',
      '</div>'
    ].join('');
  }

  function restartTitleOf(s) {
    var play = playTitleOf(s);
    var n = endedOf(s && s.playId).length + 1;
    return play + ' · 第' + n + '轮';
  }

  /* ======================= 选角色层 ======================= */
  function overlayHTML() {
    if (S.ov === 'pick') {
      var p = S.pickPlay || { title: '这场戏' };
      var isStory = S.pickMode === 'story';
      var cs = contacts();
      var rows = cs.length
        ? cs.map(function (c) {
          return [
            '<button class="th-pick-row" type="button" data-cast="' + esc(c.id) + '">',
            '  <span class="th-pick-face">' + avatarOf(c.name) + '</span>',
            '  <span class="th-pick-txt">',
            '    <b>' + esc(c.name) + '</b>',
            '    <em>' + (c.persona ? (isStory ? '按 TA 的性子往下写' : '有人设，可以直接入戏') : (isStory ? '没写人设，也能写' : '还没写人设，也能演')) + '</em>',
            '  </span>',
            '</button>'
          ].join('');
        }).join('')
        : '<p class="th-pick-empty">还没有联系人。先在聊天里建一个人，再回来。</p>';

      return [
        '<div class="th-dim" data-close-ov></div>',
        '<div class="th-sheet">',
        '  <div class="th-grab"></div>',
        '  <div class="th-sheet-head">',
        '    <b>' + (isStory ? '谁来往下写《' + esc(p.title) + '》' : '谁演《' + esc(p.title) + '》') + '</b>',
        '    <em>' + (isStory ? '选一个人，按 TA 的性格把剧情往前推' : '选一个人，TA 会带着自己的人设入戏') + '</em>',
        '  </div>',
        '  <div class="th-pick-list">' + rows + '</div>',
        '  <button class="th-sheet-cancel" type="button" data-close-ov>取消</button>',
        '</div>'
      ].join('');
    }

    if (S.ov === 'pmenu') {
      var pp = S.pmenuPlay || {};
      return [
        '<div class="th-dim" data-close-ov></div>',
        '<div class="th-sheet">',
        '  <div class="th-grab"></div>',
        '  <button class="th-row" type="button" data-pact="edit"><span class="th-row-ic">' + IC.pen + '</span><span class="th-row-tt">改前情提要<em>已经开演的场次不受影响</em></span></button>',
        '  <button class="th-row is-danger" type="button" data-pact="del"><span class="th-row-ic">' + IC.trash + '</span><span class="th-row-tt">删掉这部戏<em>连它的场次一起删</em></span></button>',
        '  <button class="th-sheet-cancel" type="button" data-close-ov>取消</button>',
        '</div>'
      ].join('');
    }

    if (S.ov === 'menu') {
      var s = S.session;
      var story = s && s.mode === 'story';
      return [
        '<div class="th-dim" data-close-ov></div>',
        '<div class="th-sheet">',
        '  <div class="th-grab"></div>',
        '  <button class="th-row" type="button" data-act="undo"><span class="th-row-ic">' + IC.undo + '</span><span class="th-row-tt">撤回<em>退回到上一次生成之前，' + (story ? '删掉最后那一段' : '你那一句也会退回来') + '</em></span></button>',
        '  <button class="th-row" type="button" data-act="end"><span class="th-row-ic">' + IC.flag + '</span><span class="th-row-tt">' + (story ? '收场并完结' : '结束这场') + '<em>' + (story ? '把写完的剧情收进「完结剧目」' : '收成一段回忆，收进「完结剧目」') + '</em></span></button>',
        '  <button class="th-row" type="button" data-act="restart"><span class="th-row-ic">' + IC.restart + '</span><span class="th-row-tt">重新开始<em>保留「完结剧目」里的旧轮，这场从头来</em></span></button>',
        '  <button class="th-row" type="button" data-act="leave"><span class="th-row-ic">' + IC.book + '</span><span class="th-row-tt">先放着<em>回到剧场，下次接着' + (story ? '写' : '演') + '</em></span></button>',
        '  <button class="th-sheet-cancel" type="button" data-close-ov>取消</button>',
        '</div>'
      ].join('');
    }

    if (S.ov === 'restart') {
      var from = S.restartFrom || {};
      return [
        '<div class="th-dim" data-close-ov></div>',
        '<div class="th-sheet th-restart-sheet">',
        '  <div class="th-grab"></div>',
        '  <div class="th-sheet-head">',
        '    <b>重开《' + esc(from.title || playTitleOf(from)) + '》</b>',
        '    <em>这一轮会留在完结剧目里；新一轮可以换个名字</em>',
        '  </div>',
        '  <label class="th-restart-field">',
        '    <span>新一轮的名字</span>',
        '    <input class="th-in-title" type="text" data-restart-title maxlength="30" value="' + esc(restartTitleOf(from)) + '">',
        '  </label>',
        '  <div class="th-ask-btns">',
        '    <button type="button" data-restart-go>开演</button>',
        '    <button type="button" class="is-danger" data-close-ov>取消</button>',
        '  </div>',
        '</div>'
      ].join('');
    }

    if (S.ov === 'ask') {
      var a = S.ask || {};
      return [
        '<div class="th-dim"></div>',
        '<div class="th-ask">',
        '  <p>' + esc(a.text || '') + '</p>',
        '  <div class="th-ask-btns">',
        '    <button type="button" data-ask-no>再说</button>',
        '    <button type="button" class="is-danger" data-ask-yes>' + esc(a.ok || '确定') + '</button>',
        '  </div>',
        '</div>'
      ].join('');
    }

    return '';
  }

  /* ======================= 演：场景 ======================= */
  function sceneHTML() {
    var s = S.session;
    var turns = turnsOf(s);

    var msgs = s.msgs.map(function (m) {
      if (m.role === 'system') {
        return '<div class="th-open">' + rich(m.text) + '</div>';
      }
      if (m.role === 'me') {
        return [
          '<div class="th-line is-me">',
          '  <div class="th-bub">' + rich(m.text) + '</div>',
          '</div>'
        ].join('');
      }
      return [
        '<div class="th-line is-char">',
        '  <span class="th-face">' + avatarOf(s.charName) + '</span>',
        '  <div class="th-bub">' + rich(m.text) + '</div>',
        '</div>'
      ].join('');
    }).join('');

    var busy = S.busy
      ? '<div class="th-line is-char"><span class="th-face">' + avatarOf(s.charName) + '</span><div class="th-bub is-typing"><i></i><i></i><i></i></div></div>'
      : '';

    return [
      '<div class="th-app th-scene">',
      '  <header class="th-top">',
      '    <button class="th-top-btn" type="button" data-back aria-label="返回">' + IC.back + '</button>',
      '    <div class="th-top-mid">',
      '      <b>《' + esc(s.title) + '》</b>',
      '      <em>' + esc(s.charName) + ' · 已聊 ' + turns + ' 句</em>',
      '    </div>',
      '    <button class="th-top-btn" type="button" data-menu aria-label="更多">' + IC.more + '</button>',
      '  </header>',
      '  <div class="th-stage" data-stage>',
      msgs,
      busy,
      '  </div>',
      '  <div class="th-bar">',
      '    <textarea class="th-input" data-input rows="1" placeholder="写下你这一步做什么…">' + esc(S.input) + '</textarea>',
      '    <button class="th-send" type="button" data-send' + (S.input.trim() && !S.busy ? '' : ' disabled') + '>' + IC.send + '</button>',
      '  </div>',
      S.ov ? overlayHTML() : '',
      '</div>'
    ].join('');
  }

  /* ======================= 写：剧情 ======================= */
  function storyHTML() {
    var s = S.session;
    var parts = s.msgs.filter(function (m) { return m.role === 'story'; });
    var body = parts.map(function (m) {
      return '<p class="th-story-p">' + rich(m.text) + '</p>';
    }).join('');

    var busy = S.busy
      ? '<p class="th-story-busy"><i></i><i></i><i></i></p>'
      : '';

    return [
      '<div class="th-app th-story">',
      '  <header class="th-top">',
      '    <button class="th-top-btn" type="button" data-back aria-label="返回">' + IC.back + '</button>',
      '    <div class="th-top-mid">',
      '      <b>《' + esc(s.title) + '》</b>',
      '      <em>' + esc(s.charName) + ' · 已写 ' + (parts.length + (S.busy ? 1 : 0)) + ' 段</em>',
      '    </div>',
      '    <button class="th-top-btn" type="button" data-menu aria-label="更多">' + IC.more + '</button>',
      '  </header>',
      '  <div class="th-astage" data-stage>',
      '    <div class="th-bsec">前情提要</div>',
      '    <div class="th-abrief">' + rich(s.premise) + '</div>',
      body,
      busy,
      '  </div>',
      '  <div class="th-wbar">',
      '    <button class="th-write" type="button" data-next' + (S.busy ? ' disabled' : '') + '>' + (parts.length ? '接着往下写' : '往下写') + '</button>',
      '  </div>',
      S.ov ? overlayHTML() : '',
      '</div>'
    ].join('');
  }

  function paint() {
    if (!hostEl) return;
    /* 首页走外壳那条返回栏（和日记 / 备忘录一致），其余页面自己撑满 */
    hostEl.classList.toggle('is-full', S.page !== 'home');
    var html;
    if (S.page === 'scene') html = sceneHTML();
    else if (S.page === 'story') html = storyHTML();
    else if (S.page === 'edit') html = editHTML();
    else if (S.page === 'brief') html = briefHTML();
    else if (S.page === 'archive') html = archiveHTML();
    else if (S.page === 'archiveView') html = archiveViewHTML();
    else html = homeHTML();
    hostEl.innerHTML = html;
    bind();
    syncShell();

    if (S.page === 'scene' || S.page === 'story') {
      var stage = hostEl.querySelector('[data-stage]');
      if (stage) stage.scrollTop = stage.scrollHeight;
    }
    if (S.page === 'scene') {
      var ta = hostEl.querySelector('[data-input]');
      if (ta && !S.busy) {
        var n = ta.value.length;
        try { ta.setSelectionRange(n, n); } catch (e) { /* 忽略 */ }
      }
    }
  }

  /* ======================= 模型 ======================= */
  function errText(r) {
    var e = (r && r.error) || '';
    if (e === 'not_configured') return '还没配对话接口，先去设置里填';
    if (e === 'timeout' || e === 'http_504') return '想太久了，再来一次';
    if (e === 'upstream_unreachable' || e === 'offline') return '连不上接口，检查一下网络';
    if (e === 'empty_reply') return '模型这次没写出东西，重试也空，多半是输出额度太小';
    if (e === 'no_body' || e === 'not_stream') return '中转站这次没回内容，再点一次试试';
    if (r && r.message) return String(r.message).replace(/\s+/g, ' ').slice(0, 160);
    return '没接上，再试一次';
  }

  function askRaw(messages, opts) {
    if (typeof Miya.askAI !== 'function') {
      return Promise.reject(new Error('NO_CHAT'));
    }
    return Miya.askAI(messages, opts || {}).then(function (r) {
      if (!r || r.error) throw new Error(errText(r));
      var t = String(r.reply || '').trim();
      if (!t) throw new Error('模型没说话');
      return { text: t, finish: String((r && r.finish) || '') };
    });
  }

  function askOnce(messages, opts) {
    return askRaw(messages, opts).then(function (x) { return x.text; });
  }

  /* 单轮最多攒这么多字（含标点）。模型一次写不到这么多，
     撞上输出上限就自动接着往下要，直到它自己写完（stop）或者攒够这个数。 */
  var LONG_MAX = 15000;
  var LONG_TRIES = 20;

  /* 不同中转站对「被 max_tokens 截断」的写法不一样：
     OpenAI 用 length，Anthropic / 部分中转用 max_tokens、MAX_TOKENS。
     只认 length 会把截断误当成正常收尾，剧场就不会接着写。 */
  function isCut(finish) {
    var s = String(finish || '').trim();
    return /^(length|max[_ ]?tokens?|max[_ ]?output[_ ]?tokens?|max[_ ]?completion[_ ]?tokens?)$/i.test(s)
      || /token.{0,12}limit/i.test(s);
  }

  function looksLikeTokenError(msg) {
    return /token|上下文|context|max[_ ]?tokens?|length|上限|截断|too long/i.test(String(msg || ''));
  }

  /* 不是所有中转站都肯吃 1000 的输出额度：有的模型单次上限只有 1024，
     有的把 max_tokens 和上下文一起算。一次只降到 700 不够，直接按档往下退。 */
  var TOKEN_LADDER = [1000, 800, 600, 450, 320, 220];

  function nextTokenBudget(n) {
    for (var i = 0; i < TOKEN_LADDER.length; i++) {
      if (TOKEN_LADDER[i] < n) return TOKEN_LADDER[i];
    }
    return 0;
  }

  function askLong(messages, opts) {
    var acc = '';
    var tries = 0;
    var base = opts || {};
    var budget = Math.max(220, Math.round(Number(base.maxTokens) || 1000));

    function send(sending) {
      var one = Object.assign({}, base, { maxTokens: budget });
      return askRaw(sending, one).catch(function (e) {
        /* 有些站子把 max_tokens 和上下文总量算在一起：额度不够时
           逐级降档重试，降到能跑为止，别让整段直接断在这里。 */
        if (!looksLikeTokenError(e && e.message)) throw e;
        var next = nextTokenBudget(budget);
        if (!next) throw e;
        console.warn('[theater] 输出额度 ' + budget + ' 被接口拒绝，降到 ' + next + ' 再试');
        budget = next;
        return send(sending);
      });
    }

    function step() {
      tries += 1;
      /* 续写时只带 system + 刚写到的收尾，别把前文和历史整段再塞一遍：
         上下文一轮一轮滚大，正是后半段回 400 的常见原因。 */
      var sending = messages;
      if (acc) {
        var sys = [];
        for (var i = 0; i < messages.length; i++) {
          if (messages[i] && messages[i].role === 'system') sys.push(messages[i]);
        }
        sending = sys.concat([
          { role: 'assistant', content: acc.slice(-1000) },
          { role: 'user', content: '（上面是你刚写到的收尾。接着往下写，不要重复已经写过的内容，也不要重新开头。）' }
        ]);
      }
      return send(sending).then(function (a) {
        var glue = acc && /[。！？…"”』」]$/.test(acc) ? '\n\n' : '';
        acc = (acc + glue + a.text).trim();
        /* 它自己写完了，或者已经攒够上限，就收 */
        if (!isCut(a.finish)) return acc;
        if (acc.length >= LONG_MAX) return acc;
        if (tries >= LONG_TRIES) return acc;
        return step();
      }).catch(function (e) {
        if (acc) {
          console.warn('[theater] 续写中断，保留已写内容：', e && e.message);
          try { Miya.toast('续写被接口中断，先保留已经写出来的部分'); } catch (_) {}
          return acc;  /* 续写断了也把已经写出来的留住 */
        }
        throw e;
      });
    }

    return step();
  }

  function personaOf(s) {
    var c = charOf(s.charId);
    return c && c.persona ? c.persona : '';
  }

  /* 人物底子：人设、性格、标签都带进来；年龄、职业、来历、关系交给前情提要。
     同一个人在不同戏里才能是不同身份，但长相、习惯、说话方式还是他。 */
  function profileOf(s) {
    var c = charOf(s.charId) || {};
    var bits = [];
    if (c.rawPersona || c.persona) bits.push(String(c.rawPersona || c.persona).trim());
    if (c.personality) bits.push(String(c.personality).trim());
    if (c.tags && c.tags.length) bits.push('【标签】' + c.tags.join('、'));
    return bits.join('\n\n');
  }

  var PROFILE_NOTE = '以上是这个人的长相、习惯、说话方式、脾气。这场戏里的身份、职业、来历、和对方的关系，一律以前情提要为准；两者冲突时，不要用这里写的内容，也不要提它。';

  /* 前情提要里既然已经写了 user / char 的身份，设定卡就只做补充。
     不写这条优先级，开场补的 user 消息、身份卡和人物底子容易互相抢设定。 */
  var IDENTITY_NOTE = '【身份优先级】\n前情提要里写的 user 和 char 身份、称呼、职业、关系是唯一准绳。人物底子和「关于我」只补充长相、习惯、语气；两边冲突时按前情提要，不要提设定卡。';

  /* 我在剧场里只给「名字 + 性别 + 代词 + 自定义」。
     年龄、职业、简介都不进——那等于把身份写死，跟前情提要打架。 */
  function meBrief() {
    var o = null;
    try { o = Miya.store.get('user.identity.v1', null); } catch (e) { o = null; }
    if (!o) return '';
    var out = [];
    var nm = String(o.name || '').trim();
    var g = String(o.gender || '保密').trim();
    var bio = String(o.bio || '').trim();
    var custom = String(o.custom || '').trim();
    var who = (nm && nm !== '(^_^)') ? '「' + nm + '」' : '对方';
    if (nm && nm !== '(^_^)') out.push('名字：' + nm);
    if (g && g !== '保密') {
      out.push('性别：' + g);
      if (g === '女' || g === '男') out.push('提到' + who + '的时候，第三人称一律用「' + (g === '女' ? '她' : '他') + '」，别用另一个。');
      else if (g === '其他') out.push('提到' + who + '的时候用「TA」，别猜成他或她。');
    }
    /* 年龄、职业属于身份，交给前情；简介和自定义通常写的是性格与相处方式，留着 */
    if (bio) out.push('简介：' + bio);
    if (custom) out.push(custom);
    return out.length ? '【关于' + who + '】\n' + out.join('\n') : '';
  }

  /* 世界书：勾了「剧场」的书，按书名/条目关键词命中这段前情与角色名才进提示词 */
  function worldBit(s) {
    var W = Miya.World;
    if (!W || typeof W.modulePrompt !== 'function') return '';
    var c = charOf(s.charId) || {};
    var txt = W.modulePrompt('theater', {
      id: s.charId,
      name: s.charName || c.name || '',
      userName: s.userName || '',
      persona: c.persona || '',
      personality: c.personality || ''
    }, [s.charName || '', s.userName || '', s.premise || ''].join(' '), 1500);
    /* 勾了「剧场」的书整本进；元指令在这里挂一次，别再叠一个【世界设定】标题 */
    return txt ? (W.WS_HEAD || '【世界设定】') + '\n' + txt : '';
  }

  /* 扮演：每一轮接着演 */
  function sceneSystem(s) {
    var bits = [];
    bits.push('你在扮演「' + s.charName + '」，和「' + s.userName + '」一起演一场戏。这不是聊天，是演。');
    var pf = profileOf(s);
    if (pf) bits.push('【人物底子】\n' + pf + '\n\n' + PROFILE_NOTE);
    bits.push('【前情提要】\n' + s.premise);
    /* 「我」是谁：名字、性别、职业、设定。以前只给前情，写的时候容易把「我」写成他 */
    var mePrev = meBrief();
    if (mePrev) bits.push(mePrev);
    var wb1 = worldBit(s);
    if (wb1) bits.push(wb1);
    bits.push(IDENTITY_NOTE);
    bits.push([
      '【输出契约】',
      '每次 150~400 字；需要铺开的时候（重要的转折、大段的环境和神态）可以写长，一轮最多写 15000 字。',
      '用 *星号* 包住动作、神态、环境，例如：*她把伞收起来靠在门边*。',
      '人物对话直接写，不加额外标记。',
      '只写这一轮发生的事：不要总结，不要替对方说话、替对方做决定，不要问「你想怎么做」。',
      '每一轮都从上一轮的最后一句往后接，不要重新开头，也不要把已经演过的内容再复述一遍。'
    ].join('\n'));
    return bits.join('\n\n');
  }

  function sceneMessages(s) {
    var out = [{ role: 'system', content: sceneSystem(s) }];
    var real = s.msgs.filter(function (m) { return m.role !== 'system'; });
    /* 按字数取而不是按条数：一条长文就能把上下文顶爆；
       最后一条永远完整给，不然接不上半句话 */
    var BUDGET = 3000;
    var picked = [];
    var used = 0;
    for (var i = real.length - 1; i >= 0; i--) {
      var len = String(real[i].text || '').length;
      if (picked.length && used + len > BUDGET) break;
      picked.unshift(real[i]);
      used += len;
    }
    picked.forEach(function (m) {
      out.push({ role: m.role === 'char' ? 'assistant' : 'user', content: m.text });
    });
    if (out.length === 1) {
      /* 开场时 msgs 里只有前情，没有 user；有些接口会以「缺少 user」回 400 */
      out.push({ role: 'user', content: '（开始演这场戏。人物身份、称呼和关系以上面的前情提要为准，不要改写。）' });
    } else if (out[out.length - 1].role === 'assistant') {
      out.push({ role: 'user', content: '（继续演，接着往下走。）' });
    }
    return out;
  }

  function askScene(s) {
    /* 单次给 1000 token，给多数中小模型留出上下文余量；不够由 askLong 接着要，
       一轮最多攒 15000 字。 */
    return askLong(sceneMessages(s), { temperature: 0.85, maxTokens: 1000 });
  }

  /* 写：第三人称往前推剧情 */
  function storySystem(s) {
    var bits = [];
    bits.push('你在写一部戏的后续。戏里的主角是「' + s.charName + '」，读的人是「' + s.userName + '」。');
    var pf2 = profileOf(s);
    if (pf2) bits.push('【' + s.charName + ' 的人物底子】\n' + pf2 + '\n\n' + PROFILE_NOTE);
    bits.push('【前情提要】\n' + s.premise);
    /* 同上：写的人得知道「读的人」是男是女，不然第三人称默认写「他」 */
    var mePrev2 = meBrief();
    if (mePrev2) bits.push(mePrev2);
    var wb2 = worldBit(s);
    if (wb2) bits.push(wb2);
    bits.push(IDENTITY_NOTE);
    bits.push([
      '【输出契约】',
      '接着往下写一段，300~500 字；需要展开的时候可以一直往下写，一段最多 15000 字。',
      '用第三人称叙述，写清楚发生了什么、' + s.charName + ' 做了什么、说了什么、场面怎么变化。',
      '对话直接写；*星号* 里放动作、神态和环境。',
      '不要总结全文，不要写「未完待续」，不要解释你在做什么，也不要跳出故事跟读者说话。',
      '每一段都从上一段的最后一句往后接：不要重新开头，不要把上一段再讲一遍。'
    ].join('\n'));
    return bits.join('\n\n');
  }

  function storyMessages(s) {
    var out = [{ role: 'system', content: storySystem(s) }];
    var parts = s.msgs.filter(function (m) { return m.role === 'story'; });
    if (parts.length) {
      /* 只给上一段的结尾：整段可能上万字，模型拿到整段更容易重讲一遍，而不是接着写 */
      var last = String(parts[parts.length - 1].text || '');
      var tail = last.length > 600 ? '…' + last.slice(-600) : last;
      out.push({
        role: 'user',
        content: '这是你已经写到的结尾。从最后一个字后面接着写，不要重写这一段，不要总结，不要换场景：\n\n' + tail + '\n\n接着往下写。'
      });
    } else {
      out.push({ role: 'user', content: '从前情提要停下的地方开始，往下写第一段。' });
    }
    return out;
  }

  function askStory(s) {
    /* 同上：单次 1000 token，一轮最多攒 15000 字 */
    return askLong(storyMessages(s), { temperature: 0.92, maxTokens: 1000 });
  }

  /* ======================= 开场 ======================= */
  function startSession(playId, charId, mode, opts) {
    opts = opts || {};
    var p = playById(playId);
    var c = charOf(charId);
    if (!p || !c) { Miya.toast('找不到这部戏或这个人'); return; }

    /* 同一部戏、同一个角色已经有一场没演完：直接接着，别开第二场 */
    for (var i = 0; i < S.sessions.length; i++) {
      var x = S.sessions[i];
      if (x.playId === p.id && x.charId === c.id && x.status === 'active' && x.mode === mode) {
        if (opts.forceNew) { Miya.toast('这部戏现在还有一场在演，先结束它再重开'); return; }
        resume(x.id);
        return;
      }
    }

    var now = Date.now();
    var endedN = endedOf(p.id).length;
    var roundNo = Number(opts.roundNo) || (endedN + 1);
    /* 第一轮用剧本名；后面每一轮默认带轮次，用户重开时还能自己改 */
    var title = String(opts.title || '').trim() ||
      (endedN ? p.title + ' · 第' + roundNo + '轮' : p.title);
    var s = {
      id: newId(),
      playId: p.id,
      playTitle: p.title,
      title: title,
      premise: p.premise,
      charId: c.id,
      charName: c.name,
      userName: meName(),
      mode: mode || 'act',
      status: 'active',
      roundNo: roundNo,
      msgs: [],
      summary: '',
      startedAt: now,
      updatedAt: now,
      endedAt: 0
    };

    S.session = s;
    S.archiveSession = null;
    S.ov = '';
    S.input = '';
    S.busy = '';

    if (s.mode === 'story') {
      S.page = 'story';
      paint();
      putRec(s).then(function () {
        S.sessions.unshift(s);
        nextPart(s);
      }).catch(function () {
        S.sessions.unshift(s);
        nextPart(s);
      });
      return;
    }

    s.msgs = [{ role: 'system', text: p.premise, ts: now }];
    S.page = 'scene';
    paint();

    putRec(s).then(function () {
      S.sessions.unshift(s);
      runTurn(s);
    }).catch(function () {
      S.sessions.unshift(s);
      Miya.toast('存档失败，这场可能留不住');
      runTurn(s);
    });
  }

  /* ======================= 一轮对话 ======================= */
  function runTurn(s) {
    S.busy = '正在入戏…';
    paint();

    askScene(s).then(function (text) {
      s.msgs.push({ role: 'char', text: text, ts: Date.now() });
      s.updatedAt = Date.now();
      S.busy = '';
      paint();
      return putRec(s);
    }).catch(function (err) {
      S.busy = '';
      paint();
      if (err && err.message === 'NO_CHAT') { Miya.toast('聊天模块没加载，剧场用不了'); return; }
      Miya.toast(err && err.message ? err.message : '没接上，再试一次');
    });
  }

  function sendAction() {
    var s = S.session;
    if (!s || S.busy) return;
    var t = String(S.input || '').trim();
    if (!t) { Miya.toast('先写下你要做什么'); return; }

    s.msgs.push({ role: 'me', text: t, ts: Date.now() });
    s.updatedAt = Date.now();
    S.input = '';
    S.busy = s.charName + ' 正在想…';
    paint();

    putRec(s).then(function () {
      return askScene(s);
    }).then(function (text) {
      s.msgs.push({ role: 'char', text: text, ts: Date.now() });
      s.updatedAt = Date.now();
      S.busy = '';
      paint();
      return putRec(s);
    }).catch(function (err) {
      /* 没接上就把这一句退回去，别留半场 */
      var last = s.msgs[s.msgs.length - 1];
      if (last && last.role === 'me') s.msgs.pop();
      S.input = t;
      S.busy = '';
      paint();
      Miya.toast(err && err.message ? err.message : '没接上，再试一次');
    });
  }

  /* ======================= 写下一段 ======================= */
  function nextPart(s) {
    s = s || S.session;
    if (!s || S.busy) return;
    S.busy = '正在往下写…';
    paint();

    askStory(s).then(function (text) {
      s.msgs.push({ role: 'story', text: text, ts: Date.now() });
      s.updatedAt = Date.now();
      S.busy = '';
      paint();
      return putRec(s);
    }).catch(function (err) {
      S.busy = '';
      paint();
      if (err && err.message === 'NO_CHAT') { Miya.toast('聊天模块没加载，剧场用不了'); return; }
      Miya.toast(err && err.message ? err.message : '没写出来，再试一次');
    });
  }

  /* ======================= 撤回 ======================= */
  /* 退回到上一次生成之前：演的时候连「你那句 + TA 回的一段」一起退，
     你那句会写回输入框，方便改一改重发；写的时候退掉最后一段。
     可以连着点，一直退回到开场。 */
  function undoLast() {
    var s = S.session;
    if (!s) return;
    S.ov = '';
    if (S.busy) { Miya.toast('等它写完再撤回'); paint(); return; }

    if (s.mode === 'story') {
      var i = s.msgs.length - 1;
      while (i > 0 && s.msgs[i].role !== 'story') i -= 1;
      if (i <= 0) { Miya.toast('已经退到最开头了'); paint(); return; }
      s.msgs = s.msgs.slice(0, i);
    } else {
      var n = s.msgs.length - 1;
      if (n < 1 || s.msgs[n].role !== 'char') { Miya.toast('已经退到最开头了'); paint(); return; }
      s.msgs.pop();
      if (s.msgs.length > 1 && s.msgs[s.msgs.length - 1].role === 'me') {
        S.input = s.msgs[s.msgs.length - 1].text;
        s.msgs.pop();
      }
    }

    s.updatedAt = Date.now();
    paint();
    putRec(s).catch(function () { Miya.toast('存档没跟上，这场可能留不住'); });
    Miya.toast('退回了一步');
  }

  /* ======================= 删除完结 ======================= */
  function removeArchive(s) {
    if (!s) return;
    var title = s.title || playTitleOf(s);
    ask('删除这一轮《' + title + '》？只会从「完结剧目」里移除，删掉后不能恢复。', '删除', function () {
      delRec(s.id).then(function () {
        if (S.archiveSession && S.archiveSession.id === s.id) S.archiveSession = null;
        S.page = 'archive';
        return loadAll();
      }).then(function () {
        paint();
        Miya.toast('已从「完结剧目」删除');
      }).catch(function () {
        Miya.toast('删除没成功，再试一次');
      });
    });
  }

  /* ======================= 结束 ======================= */
  function ask(text, okText, onOk) {
    S.ask = { text: text, ok: okText, onOk: onOk };
    S.ov = 'ask';
    paint();
  }

  function endScene() {
    var s = S.session;
    if (!s || S.busy) return;

    if (s.mode === 'story') {
      var parts = s.msgs.filter(function (m) { return m.role === 'story'; });
      if (!parts.length) { Miya.toast('还没写，先点一下往下写'); return; }
      S.ov = '';
      s.status = 'ended';
      s.summary = parts.map(function (m) { return m.text; }).join('\n\n');
      s.endedAt = Date.now();
      s.updatedAt = Date.now();
      putRec(s).then(function () {
        S.page = 'archive';
        S.session = null;
        S.archiveSession = null;
        return loadAll().then(function () {
          paint();
          Miya.toast('这一轮落幕了，已收进「完结剧目」');
        });
      }).catch(function () {
        Miya.toast('收场没成功，再试一次');
      });
      return;
    }

    var body = s.msgs.filter(function (m) { return m.role !== 'system'; });
    if (!body.length) { Miya.toast('还没演，先写一句吧'); return; }

    S.ov = '';
    S.busy = '正在收场…';
    paint();

    var transcript = body.map(function (m) {
      return (m.role === 'me' ? s.userName : s.charName) + '：' + m.text;
    }).join('\n');

    var ps = personaOf(s);
    var msgs = [
      {
        role: 'system',
        content: '你在扮演「' + s.charName + '」。' + (ps ? '你的人设：' + ps + '\n' : '') +
          '刚才你和「' + s.userName + '」演完了一场叫《' + s.title + '》的戏。\n' +
          '把这一场收成一段回忆，150 字以内，第一人称，只写你记住的那几个瞬间。\n只输出正文，不要标题，不要引号。'
      },
      { role: 'user', content: '这是刚才那一场：\n\n' + transcript + '\n\n现在写这段回忆。' }
    ];

    askOnce(msgs, { temperature: 0.35, maxTokens: 600 }).then(function (text) {
      s.summary = text;
      s.status = 'ended';
      s.endedAt = Date.now();
      s.updatedAt = Date.now();
      return putRec(s);
    }).then(function () {
      S.busy = '';
      S.page = 'archive';
      S.session = null;
      S.archiveSession = null;
      return loadAll().then(function () {
        paint();
        Miya.toast('这一轮落幕了，已收进「完结剧目」');
      });
    }).catch(function (err) {
      S.busy = '';
      paint();
      Miya.toast(err && err.message ? err.message : '收场没成功，再试一次');
    });
  }

  /* ======================= 交互 ======================= */
  function openPick(playId, mode) {
    S.pickPlay = playById(playId);
    S.pickMode = mode || 'act';
    S.ov = 'pick';
    paint();
  }

  function openRestart(s) {
    if (!s) return;
    S.restartFrom = s;
    S.ov = 'restart';
    paint();
  }

  /* 从一轮已经落幕的戏重开：新建一轮，旧轮留在完结剧目里，标题可以改 */
  function restartArchived() {
    var from = S.restartFrom;
    if (!from) return;
    var p = playById(from.playId);
    if (!p) { Miya.toast('这部戏已经不在了'); S.ov = ''; S.restartFrom = null; paint(); return; }
    for (var i = 0; i < S.sessions.length; i++) {
      var x = S.sessions[i];
      if (x.playId === from.playId && x.charId === from.charId &&
          x.status === 'active' && x.mode === from.mode) {
        Miya.toast('这一部现在还有一场在演，先结束它再重开');
        S.ov = '';
        S.restartFrom = null;
        paint();
        return;
      }
    }
    var input = hostEl.querySelector('[data-restart-title]');
    var title = String(input && input.value || '').trim() || restartTitleOf(from);
    var roundNo = endedOf(from.playId).length + 1;
    S.ov = '';
    S.restartFrom = null;
    startSession(from.playId, from.charId, from.mode, {
      title: title, roundNo: roundNo, forceNew: true
    });
  }

  function resume(id) {
    var s = sessionById(id);
    if (!s) { Miya.toast('这场找不到了'); return; }
    S.session = s;
    S.page = s.mode === 'story' ? 'story' : 'scene';
    S.input = '';
    S.ov = '';
    S.busy = '';
    paint();
    if (s.mode === 'story') {
      if (!partsOf(s)) nextPart(s);
      return;
    }
    var hasLine = s.msgs.some(function (m) { return m.role !== 'system'; });
    if (!hasLine) runTurn(s);
  }

  function restart() {
    var s = S.session;
    if (!s) return;
    var now = Date.now();
    S.ov = '';
    s.status = 'active';
    s.summary = '';
    s.endedAt = 0;
    s.updatedAt = now;
    S.input = '';
    if (s.mode === 'story') {
      s.msgs = [];
      S.page = 'story';
      paint();
      putRec(s).then(function () { nextPart(s); });
      return;
    }
    s.msgs = [{ role: 'system', text: s.premise, ts: now }];
    S.page = 'scene';
    paint();
    putRec(s).then(function () { runTurn(s); });
  }

  function savePlay() {
    var d = S.draft || {};
    var premise = String(d.premise || '').trim();
    if (!premise) { Miya.toast('先写点前情提要'); return; }
    var title = String(d.title || '').trim();
    if (!title) {
      title = premise.replace(/\s+/g, '').slice(0, 10);
      if (premise.replace(/\s+/g, '').length > 10) title += '…';
    }
    var list = S.plays.slice();
    var now = Date.now();
    if (d.id) {
      for (var i = 0; i < list.length; i++) {
        if (list[i].id === d.id) {
          list[i] = Object.assign({}, list[i], { title: title, premise: premise, updatedAt: now });
          break;
        }
      }
    } else {
      list.unshift({ id: newId(), title: title, premise: premise, createdAt: now, updatedAt: now });
    }
    savePlays(list);
    S.draft = null;
    S.page = 'home';
    paint();
    Miya.toast('存好了');
  }

  function deletePlay(id) {
    var list = S.plays.filter(function (p) { return p.id !== id; });
    savePlays(list);
    var gone = S.sessions.filter(function (s) { return s.playId === id; });
    Promise.all(gone.map(function (s) { return delRec(s.id).catch(function () {}); })).then(function () {
      return loadAll();
    }).then(function () {
      S.page = 'home';
      S.curPlay = null;
      paint();
      Miya.toast('删掉了');
    });
  }

  function bind() {
    var root = hostEl;
    if (!root) return;

    /* 回桌面 */
    var quit = root.querySelector('[data-quit]');
    if (quit) quit.addEventListener('click', function () { Miya.closeApp(); });

    /* 打开一部戏 */
    Miya.$$('[data-brief]', root).forEach(function (b) {
      b.addEventListener('click', function () {
        S.curPlay = playById(b.dataset.brief);
        S.page = 'brief';
        paint();
      });
    });

    /* 完结剧目入口 */
    Miya.$$('[data-archive-home]', root).forEach(function (b) {
      b.addEventListener('click', function () {
        S.page = 'archive';
        S.archiveSession = null;
        S.ov = '';
        S.restartFrom = null;
        paint();
      });
    });
    var archBack = root.querySelector('[data-archive-home-back]');
    if (archBack) archBack.addEventListener('click', function () {
      S.page = 'home';
      S.ov = '';
      paint();
    });
    var archList = root.querySelector('[data-archive-list]');
    if (archList) archList.addEventListener('click', function () {
      S.page = 'archive';
      S.archiveSession = null;
      S.ov = '';
      paint();
    });

    /* 删除完结：挂一次委托，列表卡片和详情页共用 */
    if (!root.__archDelBound) {
      root.__archDelBound = true;
      root.addEventListener('click', function (ev) {
        var b = ev.target && ev.target.closest ? ev.target.closest('[data-arch-del]') : null;
        if (!b || !root.contains(b)) return;
        ev.stopPropagation();
        var s = sessionById(b.dataset.archDel) || S.archiveSession;
        removeArchive(s);
      });
    }

    /* 点开某一轮已落幕的戏 */
    Miya.$$('[data-archive]', root).forEach(function (b) {
      b.addEventListener('click', function () {
        var s = sessionById(b.dataset.archive);
        if (!s || s.status !== 'ended') { Miya.toast('这一轮找不到了'); return; }
        S.archiveSession = s;
        S.page = 'archiveView';
        S.ov = '';
        paint();
      });
    });

    var briefRestart = root.querySelector('[data-brief-restart]');
    if (briefRestart) {
      briefRestart.addEventListener('click', function () {
        if (!S.curPlay) return;
        var last = lastEndedOf(S.curPlay.id);
        if (last) openRestart(last);
      });
    }

    var archRestart = root.querySelector('[data-archive-restart]');
    if (archRestart) archRestart.addEventListener('click', function () {
      openRestart(S.archiveSession);
    });
    var restartGo = root.querySelector('[data-restart-go]');
    if (restartGo) restartGo.addEventListener('click', restartArchived);

    /* 剧本更多菜单 */
    Miya.$$('[data-pmenu]', root).forEach(function (b) {
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        S.pmenuPlay = playById(b.dataset.pmenu);
        S.ov = 'pmenu';
        paint();
      });
    });

    /* 新建 */
    var nw = root.querySelector('[data-newplay]');
    if (nw) nw.addEventListener('click', function () {
      S.draft = { title: '', premise: '' };
      S.page = 'edit';
      S.ov = '';
      paint();
    });

    /* 编辑页 */
    var ec = root.querySelector('[data-edit-cancel]');
    if (ec) ec.addEventListener('click', function () {
      S.draft = null;
      S.page = S.curPlay ? 'brief' : 'home';
      paint();
    });
    var es = root.querySelector('[data-edit-save]');
    if (es) es.addEventListener('click', savePlay);

    var taPremise = root.querySelector('[data-f="premise"]');
    if (taPremise) {
      taPremise.addEventListener('input', function () {
        S.draft = S.draft || {};
        S.draft.premise = taPremise.value;
      });
      taPremise.style.height = 'auto';
      taPremise.style.height = Math.max(220, taPremise.scrollHeight) + 'px';
      taPremise.addEventListener('input', function () {
        taPremise.style.height = 'auto';
        taPremise.style.height = Math.max(220, taPremise.scrollHeight) + 'px';
      });
    }
    var inTitle = root.querySelector('[data-f="title"]');
    if (inTitle) inTitle.addEventListener('input', function () {
      S.draft = S.draft || {};
      S.draft.title = inTitle.value;
    });

    /* 详情页返回 */
    var bb = root.querySelector('[data-brief-back]');
    if (bb) bb.addEventListener('click', function () {
      S.page = 'home';
      S.curPlay = null;
      paint();
    });

    /* 详情页两个动作 */
    Miya.$$('[data-go]', root).forEach(function (b) {
      b.addEventListener('click', function () {
        if (!S.curPlay) return;
        openPick(S.curPlay.id, b.dataset.go);
      });
    });

    /* 继续一场 */
    Miya.$$('[data-continue]', root).forEach(function (b) {
      b.addEventListener('click', function () { resume(b.dataset.continue); });
    });

    /* 选角色 → 开场 */
    Miya.$$('[data-cast]', root).forEach(function (b) {
      b.addEventListener('click', function () {
        if (!S.pickPlay) return;
        startSession(S.pickPlay.id, b.dataset.cast, S.pickMode);
      });
    });

    /* 剧本菜单动作 */
    Miya.$$('[data-pact]', root).forEach(function (b) {
      b.addEventListener('click', function () {
        var a = b.dataset.pact;
        var p = S.pmenuPlay;
        if (!p) return;
        if (a === 'edit') {
          S.draft = { id: p.id, title: p.title, premise: p.premise };
          S.ov = '';
          S.page = 'edit';
          paint();
          return;
        }
        if (a === 'del') {
          S.ov = '';
          ask('删掉《' + p.title + '》？连着它的场次一起删，删了就找不回来了。', '删掉', function () { deletePlay(p.id); });
        }
      });
    });

    /* 关层 */
    Miya.$$('[data-close-ov]', root).forEach(function (b) {
      b.addEventListener('click', function () {
        S.ov = '';
        S.ask = null;
        S.restartFrom = null;
        paint();
      });
    });

    /* 顶栏返回 */
    var back = root.querySelector('[data-back]');
    if (back) back.addEventListener('click', function () {
      var s = S.session;
      S.page = 'home';
      if (s) {
        S.curPlay = playById(s.playId) || S.curPlay;
      }
      S.session = null;
      S.ov = '';
      loadAll().then(paint);
    });

    var menu = root.querySelector('[data-menu]');
    if (menu) menu.addEventListener('click', function () { S.ov = 'menu'; paint(); });

    /* 写下一段 */
    var next = root.querySelector('[data-next]');
    if (next) next.addEventListener('click', function () { nextPart(); });

    /* 菜单动作 */
    Miya.$$('[data-act]', root).forEach(function (b) {
      b.addEventListener('click', function () {
        var a = b.dataset.act;
        var s = S.session;
        if (a === 'undo') { undoLast(); return; }
        if (a === 'end') {
          S.ov = '';
          if (!s) return;
          if (s.mode === 'story') {
            ask('收场？写完的剧情只会收进「完结剧目」，不会写进日记。', '收场', endScene);
          } else {
            ask('结束这一场？只会收进「完结剧目」，不会写进日记。', '结束', endScene);
          }
        }
        if (a === 'restart') {
          S.ov = '';
          ask('重新开始？这一场已经写好的内容会清掉，已经收进「完结剧目」的旧轮不动。', '重来', restart);
        }
        if (a === 'leave') {
          S.page = 'home';
          S.session = null;
          S.ov = '';
          loadAll().then(paint);
        }
      });
    });

    /* 确认层 */
    var yes = root.querySelector('[data-ask-yes]');
    if (yes) yes.addEventListener('click', function () {
      var fn = S.ask && S.ask.onOk;
      S.ov = '';
      S.ask = null;
      paint();
      if (fn) fn();
    });
    var no = root.querySelector('[data-ask-no]');
    if (no) no.addEventListener('click', function () { S.ov = ''; S.ask = null; paint(); });

    /* 输入 */
    var ta = root.querySelector('[data-input]');
    var sendBtn = root.querySelector('[data-send]');
    if (ta) {
      ta.addEventListener('input', function () {
        S.input = ta.value;
        ta.style.height = 'auto';
        ta.style.height = Math.min(120, ta.scrollHeight) + 'px';
        if (sendBtn) sendBtn.disabled = !S.input.trim() || !!S.busy;
      });
      ta.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
          e.preventDefault();
          sendAction();
        }
      });
      ta.style.height = 'auto';
      ta.style.height = Math.min(120, Math.max(24, ta.scrollHeight)) + 'px';
    }
    if (sendBtn) sendBtn.addEventListener('click', sendAction);
  }

  /* ======================= 外壳 ======================= */
  function syncShell() {
    var shell = document.getElementById('app-view-container');
    if (!shell) return;
    /* 三个全屏 App 共用一套外壳：谁的页面自己标了 is-full，外壳才铺满。
       这里统一查三种页面，是为了让三个模块不管谁最后跑，结论都一样。 */
    var app = shell.querySelector('.dy-app, .mm-app, .th-app');
    var host = app ? app.parentElement : null;
    var full = !!host && host.classList.contains('is-full');
    shell.classList.toggle('is-full', full);
    shell.classList.toggle('is-theater', !!shell.querySelector('.th-app'));
  }

  var watched = false;
  function watchShell() {
    if (watched) return;
    var body = document.getElementById('app-view-body');
    if (!body || !window.MutationObserver) return;
    watched = true;
    new MutationObserver(syncShell).observe(body, { childList: true });
    window.addEventListener('hashchange', function () { setTimeout(syncShell, 60); });
  }

  /* ======================= 注册 ======================= */
  Miya.register({
    id: 'theater',
    name: '剧场',
    icon: 'theater',
    subtitle: '写一段前情，找人演',
    render: function (host) {
      hostEl = host;
      host.classList.add('th-host');
      S.plays = loadPlays();
      S.page = 'home';
      S.session = null;
      S.curPlay = null;
      S.archiveSession = null;
      S.restartFrom = null;
      S.draft = null;
      S.ov = '';
      S.busy = '';
      S.input = '';
      paint();

      loadAll().then(function () {
        paint();
      }).catch(function (err) {
        host.innerHTML = '<div class="th-app"><div class="th-empty"><p>剧场没打开</p><span>' +
          esc(err && err.message ? err.message : '未知错误') + '</span></div></div>';
      });

      watchShell();
      syncShell();
    }
  });

  Miya.Theater = {
    open: function () { Miya.openApp('theater'); },
    count: function () { return S.plays.length; },
    playing: function () { return liveSessions().length; }
  };
})();
