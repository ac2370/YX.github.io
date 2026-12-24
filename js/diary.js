/* =========================================================================
 * js/diary.js — 日记 / 手记
 * 列表（按月分组）→ 阅读 → 编辑，另有一条「让 TA 写」的 AI 生成链路
 * 数据存在 IndexedDB（miya_diary_v1.entries），不进 localStorage
 * 正文是纯文本：空行分段、「> 」引用、「- [ ] 」待办，够用且不会锁死结构
 * ========================================================================= */
(function () {
  'use strict';

  var Miya = window.Miya;
  if (!Miya || !Miya.register) return;

  var esc = Miya.esc || function (s) { return String(s == null ? '' : s); };
  var WD = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  var MOODS = ['平静', '开心', '想念', '难过', '疲惫', '期待', '烦躁'];
  var CONTACT_KEY = 'chat.contacts.v5';

  /* ======================= 图标（细线 SVG） ======================= */
  function svg(d, w) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (w || 1.6) +
      '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
  }
  var IC = {
    back: svg('<path d="M15 5 8 12l7 7"/>', 2),
    more: svg('<circle cx="5.6" cy="12" r="1.35" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.35" fill="currentColor" stroke="none"/><circle cx="18.4" cy="12" r="1.35" fill="currentColor" stroke="none"/>'),
    pen: svg('<path d="M4.8 19.2h3.4l9.3-9.3-3.4-3.4-9.3 9.3z"/><path d="M13.9 6.9l3.4 3.4"/><path d="M16.1 4.7l1.5-1.5a1.9 1.9 0 0 1 2.7 0l.6.6a1.9 1.9 0 0 1 0 2.7l-1.5 1.5"/>'),
    heart: svg('<path d="M12 20.1c-1.6-.95-7.3-4.8-7.3-9.2A4.15 4.15 0 0 1 12 8.4a4.15 4.15 0 0 1 7.3 2.5c0 4.4-5.7 8.25-7.3 9.2z"/>'),
    heartFill: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 20.1c-1.6-.95-7.3-4.8-7.3-9.2A4.15 4.15 0 0 1 12 8.4a4.15 4.15 0 0 1 7.3 2.5c0 4.4-5.7 8.25-7.3 9.2z"/></svg>',
    trash: svg('<path d="M4.6 6.8h14.8"/><path d="M9.4 6.8V4.9a1.2 1.2 0 0 1 1.2-1.2h2.8a1.2 1.2 0 0 1 1.2 1.2v1.9"/><path d="M6.6 6.8 7.5 19a1.6 1.6 0 0 0 1.6 1.5h5.8a1.6 1.6 0 0 0 1.6-1.5l.9-12.2"/>'),
    share: svg('<path d="M12 15.4V3.9"/><path d="M8.2 7.4 12 3.6l3.8 3.8"/><path d="M5.4 12.6v6a2.2 2.2 0 0 0 2.2 2.2h8.8a2.2 2.2 0 0 0 2.2-2.2v-6"/>'),
    sparkle: svg('<path d="M12 3.6l1.9 5.3 5.3 1.9-5.3 1.9L12 18l-1.9-5.3-5.3-1.9 5.3-1.9z"/>'),
    user: svg('<circle cx="12" cy="8.4" r="3.6"/><path d="M4.9 20.2a7.1 7.1 0 0 1 14.2 0"/>'),
    close: svg('<path d="M6 6l12 12M18 6 6 18"/>', 1.9)
  };

  /* ======================= 时间 ======================= */
  function pad(n) { return String(n).padStart(2, '0'); }
  function dateOf(t) { return new Date(t || Date.now()); }
  function ymd(t) { var d = dateOf(t); return d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日'; }
  function monthLabel(t) { var d = dateOf(t); return d.getFullYear() + '年' + (d.getMonth() + 1) + '月'; }
  function shortDate(t) { var d = dateOf(t); return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + WD[d.getDay()]; }
  function hm(t) { var d = dateOf(t); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }

  /* ======================= 存储（IndexedDB） ======================= */
  var DB_NAME = 'miya_diary_v1';
  var STORE = 'entries';
  var dbP = null;

  function openDB() {
    if (dbP) return dbP;
    dbP = new Promise(function (res, rej) {
      if (!window.indexedDB) { rej(new Error('浏览器不支持本地日记')); return; }
      var req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = function (e) {
        var d = e.target.result;
        if (!d.objectStoreNames.contains(STORE)) {
          var s = d.createObjectStore(STORE, { keyPath: 'id' });
          s.createIndex('t', 't', { unique: false });
        }
      };
      req.onsuccess = function () { res(req.result); };
      req.onerror = function () { rej(req.error || new Error('打开日记失败')); };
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
    return 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  /* ======================= 联系人 ======================= */
  function contacts() {
    var list = (Miya.D1Sync && Miya.D1Sync.readContacts)
      ? Miya.D1Sync.readContacts()
      : (Miya.store.get(CONTACT_KEY, []) || []);
    return list.map(function (c) {
      return {
        id: c.id,
        name: c.name || '未命名',
        avatar: c.avatar || c.photo || '',
        persona: c.briefPersona || c.persona || '',
        messages: c.messages || []
      };
    });
  }

  /* ======================= 正文解析 ======================= */
  /* 空行分段；「> 」引用；「- [ ] / - [x]」待办；「---」分隔线 */
  function parseBody(text) {
    var blocks = [];
    var lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
    var buf = [];
    function flush() {
      if (!buf.length) return;
      var s = buf.join('\n').trim();
      if (s) blocks.push({ type: 'p', text: s });
      buf = [];
    }
    for (var i = 0; i < lines.length; i++) {
      var ln = lines[i];
      var t = ln.trim();
      if (!t) { flush(); continue; }
      if (/^---+$/.test(t)) { flush(); blocks.push({ type: 'hr' }); continue; }
      var mq = t.match(/^>\s?(.*)$/);
      if (mq) { flush(); blocks.push({ type: 'quote', text: mq[1] }); continue; }
      var mt = t.match(/^[-*]\s*\[( |x|X)\]\s*(.*)$/);
      if (mt) { flush(); blocks.push({ type: 'todo', done: mt[1].toLowerCase() === 'x', text: mt[2] }); continue; }
      buf.push(ln);
    }
    flush();
    return blocks;
  }

  function blocksHTML(blocks) {
    if (!blocks.length) return '<p class="dy-empty-line">（这一篇还没有正文）</p>';
    return blocks.map(function (b) {
      if (b.type === 'hr') return '<div class="dy-hr"></div>';
      if (b.type === 'quote') return '<blockquote>' + esc(b.text) + '</blockquote>';
      if (b.type === 'todo') {
        return '<div class="dy-todo' + (b.done ? ' is-done' : '') + '">' +
          '<span class="dy-tick">' + (b.done ? '✓' : '') + '</span>' +
          '<span>' + esc(b.text) + '</span></div>';
      }
      return '<p>' + esc(b.text).replace(/\n/g, '<br>') + '</p>';
    }).join('');
  }

  function excerptOf(text, n) {
    var s = String(text || '').replace(/^>\s?/gm, '').replace(/^[-*]\s*\[[ xX]\]\s*/gm, '').replace(/---+/g, '');
    s = s.replace(/\s+/g, ' ').trim();
    return s.length > (n || 64) ? s.slice(0, n || 64) + '…' : s;
  }

  /* ======================= 状态 ======================= */
  var DAILY_KEY = 'diary.daily.v1';   // 老标记：{ charId: 'YYYY-MM-DD' } 今天已经写过记忆的人（留着兼容）
  var LAST_KEY = 'diary.lastday.v1';  // { charId: 'YYYY-MM-DD' } 已经总结到哪一天

  function todayKey() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function dailyMarks() {
    var m = Miya.store.get(DAILY_KEY, {});
    return (m && typeof m === 'object') ? m : {};
  }
  function markDay(charId) {
    var m = dailyMarks();
    m[charId] = todayKey();
    Miya.store.set(DAILY_KEY, m);
  }

  function keyOf(t) {
    var d = new Date(t);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function dayRange(key) {
    var p = String(key || '').split('-');
    var s = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]), 0, 0, 0, 0).getTime();
    return { start: s, end: s + 24 * 3600 * 1000 };
  }
  /* 那一天角色在各 App 里做过的事（来自记忆中枢的行为日志） */
  function dayEvents(key) {
    if (!window.Miya || !Miya.Memory || !Miya.Memory.events) return [];
    var r = dayRange(key);
    return Miya.Memory.events.recent().filter(function (x) {
      return x && x.text && x.t >= r.start && x.t < r.end;
    });
  }
  function lastDone(charId) {
    var m = Miya.store.get(LAST_KEY, {});
    return (m && m[charId]) || '';
  }
  function markLastDay(charId, key) {
    var m = Miya.store.get(LAST_KEY, {});
    if (!m || typeof m !== 'object') m = {};
    m[charId] = key;
    Miya.store.set(LAST_KEY, m);
  }

  function textCount(c) {
    return (c.messages || []).filter(function (m) { return m.type === 'text' && m.text && !m.retracted; }).length;
  }

  /* 还有哪一天没总结：从昨天往回找 8 天，取最近一个有内容的日子。
     零点后跑，总结的是「刚过完的那一天」；关掉 App 好几天再回来，一天一篇补，
     不会只补最后一篇。 */
  function pendingDay(c) {
    var done = lastDone(c.id);
    /* 从最早的一天往回补，保证断掉的那几天按顺序补齐；已经总结过的（<=done）跳过 */
    for (var back = 8; back >= 1; back--) {
      var key = keyOf(Date.now() - back * 24 * 3600 * 1000);
      if (done && key <= done) continue;
      var r = dayRange(key);
      var msgs = (c.messages || []).filter(function (m) {
        return m && m.ts && m.type === 'text' && m.text && m.ts >= r.start && m.ts < r.end;
      }).length;
      var evs = dayEvents(key).length;
      if (msgs + evs >= 2) return key;
    }
    return '';
  }

  function pendingChars() {
    return contacts().filter(function (c) { return !!pendingDay(c); });
  }

  var S = {
    page: 'list',      // list / read / edit
    filter: 'all',     // all / fav / <charId>
    id: null,
    draft: null,       // 编辑中的草稿
    fresh: false,      // 草稿是否是新写的（保存后要新建）
    entries: [],
    chars: [],
    ov: '',            // '' / new / menu / rmenu / ask
    ask: null,         // { text, ok, onOk }
    busy: '',
    err: ''
  };

  function findEntry(id) {
    for (var i = 0; i < S.entries.length; i++) if (S.entries[i].id === id) return S.entries[i];
    return null;
  }

  /* ======================= 渲染：列表 ======================= */
  function listData() {
    var list = S.entries.slice().sort(function (a, b) { return b.t - a.t; });
    if (S.filter === 'fav') list = list.filter(function (e) { return !!e.fav; });
    else if (S.filter !== 'all') list = list.filter(function (e) { return e.charId === S.filter; });
    return list;
  }

  function cardHTML(e) {
    var blocks = parseBody(e.body);
    var text = '';
    for (var i = 0; i < blocks.length; i++) {
      if (blocks[i].type === 'p') { text = blocks[i].text; break; }
      if (blocks[i].type === 'quote') { text = blocks[i].text; break; }
      if (blocks[i].type === 'todo') { text = blocks[i].text; break; }
    }
    var bits = [];
    if (e.mood) bits.push(e.mood);
    if (e.weather) bits.push(e.weather);
    if (e.charName) bits.push(e.charName);
    return [
      '<article class="dy-card" data-dy-open="' + esc(e.id) + '" role="button" tabindex="0">',
      '  <div class="dy-ctop">',
      '    <span class="dy-cdate">' + esc(shortDate(e.t)) +
        (e.kind === 'theater' ? '<em class="dy-auto is-play">剧场</em>'
          : (e.auto ? '<em class="dy-auto">记忆</em>' : '')) + '</span>',
      e.fav ? '    <span class="dy-cfav">' + IC.heartFill + '</span>' : '',
      '  </div>',
      '  <h3>' + esc(e.title || '无题') + '</h3>',
      text ? '  <p class="dy-cx">' + esc(excerptOf(text, 60)) + '</p>' : '',
      '  <div class="dy-cfoot">',
      '    <span>' + esc(hm(e.t)) + '</span>',
      bits.length ? '    <span class="dy-cdot">·</span><span>' + esc(bits.join(' · ')) + '</span>' : '',
      '  </div>',
      '</article>'
    ].join('');
  }

  function listHTML() {
    var list = listData();
    var chips = ['<button class="dy-chip' + (S.filter === 'all' ? ' is-on' : '') + '" type="button" data-dy-filter="all">全部</button>',
      '<button class="dy-chip' + (S.filter === 'fav' ? ' is-on' : '') + '" type="button" data-dy-filter="fav">珍藏</button>'];
    S.chars.forEach(function (c) {
      chips.push('<button class="dy-chip' + (S.filter === c.id ? ' is-on' : '') + '" type="button" data-dy-filter="' +
        esc(c.id) + '">' + esc(c.name) + '</button>');
    });

    var body;
    if (!S.entries.length) {
      body = '<div class="dy-empty"><p>还没有日记</p><span>点右上角的笔，写第一篇</span></div>';
    } else if (!list.length) {
      body = '<div class="dy-empty"><p>这里还是空的</p><span>换个筛选看看</span></div>';
    } else {
      var html = '', curMonth = '';
      list.forEach(function (e) {
        var mo = monthLabel(e.t);
        if (mo !== curMonth) { curMonth = mo; html += '<div class="dy-sec">' + esc(mo) + '</div>'; }
        html += cardHTML(e);
      });
      body = '<div class="dy-list">' + html + '</div>';
    }

    return [
      '<div class="dy-head">',
      '  <div class="dy-htext"><h1>日记</h1><span class="dy-sub">' +
        (S.entries.length ? '共 ' + S.entries.length + ' 篇' : '空白的开始') + '</span></div>',
      '  <div class="dy-hbtns">',
      '    <button class="dy-icon" type="button" data-dy="new" aria-label="写一篇">' + IC.pen + '</button>',
      '    <button class="dy-icon" type="button" data-dy="menu" aria-label="更多">' + IC.more + '</button>',
      '  </div>',
      '</div>',
      '<div class="dy-chips">' + chips.join('') + '</div>',
      '<div class="dy-scroll">' + body + '</div>'
    ].join('');
  }

  /* ======================= 渲染：阅读 ======================= */
  function readHTML() {
    var e = findEntry(S.id);
    if (!e) return '<div class="dy-empty"><p>这篇不见了</p><span>可能已经被删掉了</span></div>';
    var meta = [];
    if (e.mood) meta.push(e.mood);
    if (e.weather) meta.push(e.weather);
    if (e.charName) meta.push(e.charName + ' 写的');
    meta.push(ymd(e.t) + ' ' + hm(e.t));

    return [
      '<div class="dy-rhead">',
      '  <button class="dy-icon" type="button" data-dy="back" aria-label="返回">' + IC.back + '</button>',
      '  <div class="dy-rtitle"><b>' + esc(shortDate(e.t)) + '</b><i>' + esc(hm(e.t)) + '</i></div>',
      '  <button class="dy-icon" type="button" data-dy="rmenu" aria-label="更多">' + IC.more + '</button>',
      '</div>',
      '<div class="dy-rscroll">',
      '  <h1 class="dy-rt">' + esc(e.title || '无题') + '</h1>',
      '  <div class="dy-rmeta">' + esc(meta.join(' · ')) + '</div>',
      '  <div class="dy-body">' + blocksHTML(parseBody(e.body)) + '</div>',
      e.tags && e.tags.length
        ? '  <div class="dy-tags">' + e.tags.map(function (t) { return '<span>#' + esc(t) + '</span>'; }).join('') + '</div>'
        : '',
      '</div>'
    ].join('');
  }

  /* ======================= 渲染：编辑 ======================= */
  function editHTML() {
    var d = S.draft || {};
    var moodChips = MOODS.map(function (m) {
      return '<button class="dy-mchip' + (d.mood === m ? ' is-on' : '') + '" type="button" data-dy-mood="' + m + '">' + m + '</button>';
    }).join('');

    return [
      '<div class="dy-rhead">',
      '  <button class="dy-icon" type="button" data-dy="cancel" aria-label="返回">' + IC.back + '</button>',
      '  <div class="dy-rtitle"><b>' + (S.fresh ? '新的一篇' : '编辑') + '</b></div>',
      '  <button class="dy-save" type="button" data-dy="save">保存</button>',
      '</div>',
      '<div class="dy-escroll">',
      '  <input class="dy-in-title" type="text" data-dy-f="title" placeholder="标题" maxlength="40" value="' + esc(d.title || '') + '">',
      '  <div class="dy-mrow"><span class="dy-mlabel">心情</span><div class="dy-mchips">' + moodChips + '</div></div>',
      '  <div class="dy-mrow"><span class="dy-mlabel">天气</span>' +
        '<input class="dy-in-mini" type="text" data-dy-f="weather" placeholder="晴 / 小雨 / 阴" maxlength="12" value="' + esc(d.weather || '') + '"></div>',
      '  <textarea class="dy-in-body" data-dy-f="body" placeholder="今天……">' + esc(d.body || '') + '</textarea>',
      '  <p class="dy-tip">空行分段 · 以「&gt; 」开头是引用 · 「- [ ] 」是待办</p>',
      '</div>'
    ].join('');
  }

  /* ======================= 覆盖层 ======================= */
  function ovHTML() {
    if (!S.ov) return '';
    if (S.ov === 'new') {
      var chars = contacts();
      var rows = [
        '<button class="fs-row" type="button" data-dy-make="self"><span class="fs-ic">' + IC.pen + '</span>' +
        '<span class="fs-tt">自己写<em>打开一张空白纸</em></span></button>'
      ];
      chars.forEach(function (c, i) {
        rows.push('<button class="fs-row" type="button" data-dy-make="' + esc(c.id) + '">' +
          '<span class="fs-ic">' + IC.sparkle + '</span>' +
          '<span class="fs-tt">让 ' + esc(c.name) + ' 写<em>' +
          (i === 0 ? '会参考最近几篇的语气' : '按 TA 的性格写今天') + '</em></span></button>');
      });
      if (!chars.length) {
        rows.push('<p class="fs-note">还没有联系人。先去聊天里加一个人，才能让 TA 写。</p>');
      }
      return [
        '<div class="fs-dim" data-dy-close></div>',
        '<div class="fs-sheet">',
        '  <div class="fs-grab"></div>',
        '  <p class="fs-head">写一篇</p>',
        rows.join(''),
        '  <button class="fs-cancel" type="button" data-dy-close>取消</button>',
        '</div>'
      ].join('');
    }

    if (S.ov === 'menu') {
      return [
        '<div class="fs-dim" data-dy-close></div>',
        '<div class="fs-sheet">',
        '  <div class="fs-grab"></div>',
        '  <button class="fs-row" type="button" data-dy-act="daily"><span class="fs-ic">' + IC.sparkle + '</span>' +
        '    <span class="fs-tt">补写今天的记忆<em>没写完的，现在补上</em></span></button>',
        '  <button class="fs-row" type="button" data-dy-act="all"><span class="fs-ic">' + IC.pen + '</span>' +
        '    <span class="fs-tt">全部日记<em>' + S.entries.length + ' 篇</em></span></button>',
        '  <button class="fs-row" type="button" data-dy-act="export"><span class="fs-ic">' + IC.share + '</span>' +
        '    <span class="fs-tt">导出全部<em>存成一份 txt</em></span></button>',
        '  <button class="fs-row" type="button" data-dy-act="about"><span class="fs-ic">' + IC.heart + '</span>' +
        '    <span class="fs-tt">关于<em>本地存储 · 清空全部</em></span></button>',
        '  <button class="fs-cancel" type="button" data-dy-close>取消</button>',
        '</div>'
      ].join('');
    }

    if (S.ov === 'rmenu') {
      var e = findEntry(S.id);
      if (!e) return '';
      return [
        '<div class="fs-dim" data-dy-close></div>',
        '<div class="fs-sheet">',
        '  <div class="fs-grab"></div>',
        '  <button class="fs-row" type="button" data-dy-act="edit"><span class="fs-ic">' + IC.pen + '</span>' +
        '    <span class="fs-tt">编辑<em>改完保存会留一版旧稿</em></span></button>',
        '  <button class="fs-row" type="button" data-dy-act="fav"><span class="fs-ic">' + (e.fav ? IC.heartFill : IC.heart) + '</span>' +
        '    <span class="fs-tt">' + (e.fav ? '取消珍藏' : '珍藏') + '<em>' + (e.fav ? '从珍藏里拿出去' : '收进珍藏') + '</em></span></button>',
        '  <button class="fs-row" type="button" data-dy-act="txt"><span class="fs-ic">' + IC.share + '</span>' +
        '    <span class="fs-tt">导出这一篇<em>txt 文件</em></span></button>',
        '  <button class="fs-row is-danger" type="button" data-dy-act="del"><span class="fs-ic">' + IC.trash + '</span>' +
        '    <span class="fs-tt">删除<em>不能恢复</em></span></button>',
        '  <button class="fs-cancel" type="button" data-dy-close>取消</button>',
        '</div>'
      ].join('');
    }

    if (S.ov === 'ask') {
      var a = S.ask || {};
      return [
        '<div class="fs-dim" data-dy-close></div>',
        '<div class="fs-ask">',
        '  <p>' + esc(a.text || '确定吗？') + '</p>',
        '  <div class="fs-askbtns">',
        '    <button type="button" class="is-plain" data-dy-close>取消</button>',
        '    <button type="button" class="is-danger" data-dy-ask-ok>确定</button>',
        '  </div>',
        '</div>'
      ].join('');
    }

    return '';
  }

  /* ======================= 主绘制 ======================= */
  var hostEl = null;

  function paint() {
    if (!hostEl) return;
    /* 列表页和备忘录一样留外壳（返回箭头 + 标题）；阅读/编辑页才铺满 */
    var full = S.page !== 'list';
    hostEl.classList.toggle('is-full', full);

    var page = S.page === 'read' ? readHTML() : (S.page === 'edit' ? editHTML() : listHTML());
    hostEl.innerHTML = '<div class="dy-app">' + page +
      (S.busy ? '<div class="dy-busy"><span class="dy-spin"></span><p>' + esc(S.busy) + '</p></div>' : '') +
      '<div class="dy-ov' + (S.ov ? ' is-on' : '') + '">' + ovHTML() + '</div>' +
      '</div>';
    syncShell();
  }

  /* ======================= 动作 ======================= */
  function openOv(kind) { S.ov = kind; paint(); }
  function closeOv() { S.ov = ''; S.ask = null; paint(); }

  function ask(text, onOk) {
    S.ask = { text: text, onOk: onOk };
    openOv('ask');
  }

  function loadAll() {
    return allRec().then(function (rows) {
      S.entries = rows || [];
      S.chars = [];
      var seen = {};
      S.entries.forEach(function (e) {
        if (e.charId && !seen[e.charId]) { seen[e.charId] = 1; S.chars.push({ id: e.charId, name: e.charName || 'TA' }); }
      });
    });
  }

  function saveDraft() {
    var d = S.draft || {};
    var title = String(d.title || '').trim();
    var body = String(d.body || '').trim();
    if (!title && !body) { Miya.toast('写点什么再保存吧'); return; }

    var old = S.fresh ? null : findEntry(S.id);
    var rec = {
      id: old ? old.id : newId(),
      t: old ? old.t : Date.now(),
      u: Date.now(),
      title: title || '无题',
      mood: String(d.mood || '').trim(),
      weather: String(d.weather || '').trim(),
      tags: (d.tags || []).slice(),
      body: body,
      charId: d.charId || '',
      charName: d.charName || '',
      fav: old ? !!old.fav : false,
      rev: old ? (old.rev || []).slice(-19).concat([{ t: old.u || old.t, title: old.title, body: old.body }]) : []
    };

    putRec(rec).then(function () {
      return loadAll();
    }).then(function () {
      var mem = d.memory;
      if (mem && rec.charId && Miya.Memory && Miya.Memory.writeDay) {
        return Miya.Memory.writeDay({
          contactId: rec.charId,
          day: keyOf(rec.t),
          daily: mem.daily || '',
          core: mem.core || [],
          openLoops: mem.openLoops || [],
          diaryId: rec.id,
          source: 'diary-manual'
        }).catch(function () {});
      }
    }).then(function () {
      S.id = rec.id;
      S.page = 'read';
      S.draft = null;
      S.fresh = false;
      paint();
      Miya.toast('存好了');
    }).catch(function (err) {
      Miya.toast('保存失败：' + (err && err.message ? err.message : '未知错误'));
    });
  }

  function download(name, text) {
    try {
      var blob = new Blob(['\ufeff' + text], { type: 'text/plain;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      setTimeout(function () {
        URL.revokeObjectURL(url);
        a.remove();
      }, 800);
    } catch (e) {
      Miya.toast('导出失败');
    }
  }

  function entryText(e) {
    var head = [e.title || '无题', ymd(e.t) + ' ' + hm(e.t) + (e.mood ? ' · ' + e.mood : '') + (e.weather ? ' · ' + e.weather : '')];
    return head.join('\n') + '\n' + '————————————\n' + (e.body || '') + '\n';
  }

  /* ======================= AI 生成 ======================= */
  function chatCfg() { return Miya.api.get('chat'); }

  function callModel(messages, timeout) {
    var c = chatCfg();
    if (!String(c.baseUrl || '').trim() || !String(c.apiKey || '').trim()) {
      return Promise.reject(new Error('NO_API'));
    }
    var base = String(c.baseUrl).replace(/\/+$/, '');
    var url = /\/chat\/completions$/.test(base) ? base : base + '/chat/completions';

    var ctl = window.AbortController ? new AbortController() : null;
    var tm = setTimeout(function () { if (ctl) { try { ctl.abort(); } catch (e) {} } }, timeout || 60000);

    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + c.apiKey },
      body: JSON.stringify({
        model: String(c.model || '').trim() || 'gpt-4o-mini',
        messages: messages,
        temperature: 0.9
      }),
      signal: ctl ? ctl.signal : undefined
    }).then(function (r) {
      if (!r.ok) {
        return r.text().then(function (t) {
          clearTimeout(tm);
          throw new Error('HTTP ' + r.status + '：' + String(t || '').slice(0, 140));
        });
      }
      return r.json().then(function (d) { clearTimeout(tm); return d; });
    }).then(function (d) {
      var msg = d && d.choices && d.choices[0] && d.choices[0].message;
      var text = msg ? (msg.content || '') : '';
      if (typeof text !== 'string' || !text.trim()) throw new Error('模型没有返回内容');
      return text;
    });
  }

  function stripFence(s) {
    return String(s || '').replace(/^```[a-zA-Z]*\s*/,'').replace(/```\s*$/,'').trim();
  }

  function parseDraft(text) {
    var raw = stripFence(text);
    var a = raw.indexOf('{'), b = raw.lastIndexOf('}');
    if (a >= 0 && b > a) {
      try {
        var o = JSON.parse(raw.slice(a, b + 1));
        var mem = (o.memory && typeof o.memory === 'object') ? o.memory : {};
        return {
          title: String(o.title || '').trim().slice(0, 40),
          mood: String(o.mood || '').trim().slice(0, 8),
          weather: String(o.weather || '').trim().slice(0, 12),
          tags: Array.isArray(o.tags) ? o.tags.slice(0, 4).map(function (x) { return String(x).slice(0, 12); }) : [],
          body: String(o.body || '').trim(),
          memory: {
            daily: String(mem.daily || '').trim().slice(0, 120),
            core: Array.isArray(mem.core) ? mem.core.slice(0, 8).map(function (x) {
              return {
                key: String((x && (x.key || x.k)) || '').trim().slice(0, 20),
                value: String((x && (x.value || x.v || x.text)) || '').trim().slice(0, 80),
                importance: Number(x && x.importance) || 3
              };
            }).filter(function (x) { return x.key && x.value; }) : [],
            openLoops: Array.isArray(mem.openLoops) ? mem.openLoops.slice(0, 6).map(function (x) {
              return {
                text: String((x && (x.text || x.value || x.v)) || '').trim().slice(0, 100),
                expiresInDays: Number(x && x.expiresInDays) || 5
              };
            }).filter(function (x) { return !!x.text; }) : []
          }
        };
      } catch (e) { /* 落到下面的兜底 */ }
    }
    var lines = raw.split('\n');
    return {
      title: (lines[0] || '今天').replace(/^#+\s*/, '').slice(0, 40),
      mood: '', weather: '', tags: [],
      body: raw,
      memory: { daily: '', core: [], openLoops: [] }
    };
  }

  function generate(charId, opts) {
    opts = opts || {};
    var auto = !!opts.auto;
    /* 自动日结总结的是「刚过完的那一天」，不是新一天 */
    var day = String(opts.day || '') || keyOf(Date.now() - 24 * 3600 * 1000);

    var chars = contacts();
    var ch = null;
    for (var i = 0; i < chars.length; i++) if (chars[i].id === charId) ch = chars[i];
    if (!ch) { if (!auto) Miya.toast('找不到这个人'); return Promise.resolve(false); }

    var now = new Date();
    var dr = dayRange(day);
    var dayDate = new Date(dr.start + 12 * 3600 * 1000);
    var th = threadOf(ch, { dayKey: auto ? day : '' });
    var evs = auto ? dayEvents(day) : [];
    var mem = memories(charId, 5);

    var sys = [
      '你在替一个角色写他/她自己的私人日记。',
      ch.persona ? '角色设定：' + ch.persona : '角色名：' + ch.name,
      /* 「对方」是谁：性别、职业、设定，写日记提到 TA 时指代才不会乱 */
      (Miya.Identity && Miya.Identity.prompt) ? Miya.Identity.prompt() : '',
      '写作要求：',
      '1. 第一人称，像睡前随手写下的，口语、具体，不要文艺腔和总结句',
      '2. 全文 300~600 字，分 3~6 段，每段之间空一行',
      '3. 写今天真正记住的事：对方说过什么、你答应过什么、你注意到的小事，不要空泛抒情',
      '4. 允许有一两处以「> 」开头的引用（对方说过的话）',
      '5. 不要写标题党，不要出现「作为 AI」之类',
      '6. 同时替自己整理三条记忆：daily 是一句话的当天摘要；core 只放以后还可能用到的稳定事实、喜好、雷区、约定，最多 4 条；openLoops 只放还没说完、还没结果的事，最多 3 条。没有就留空数组，不要硬编。',
      '只输出一个 JSON 对象，不要任何解释、不要代码块：',
      '{"title":"8字以内的标题","mood":"平静/开心/想念/难过/疲惫/期待/烦躁 里选一个","weather":"晴或阴或小雨这类两个字的天气","tags":["两个短标签"],"body":"正文，用\\n\\n分段","memory":{"daily":"一句话概括今天","core":[{"key":"稳定事实的短标题","value":"具体内容","importance":1到5}],"openLoops":[{"text":"还没说完的事","expiresInDays":5}]}}'
    ].filter(function (x) { return !!x; }).join('\n');

    var parts = [];
    if (mem.length) {
      parts.push('你之前写下的记忆（用来延续语气，不要重复内容）：\n' + mem.map(function (x) {
        return '【' + shortDate(x.t) + '】' + excerptOf(x.body, 110);
      }).join('\n'));
    }
    if (th.text) {
      parts.push('这一天和对方的全部对话，共 ' + th.count + ' 条' +
        (th.omitted ? '（更早的日子没放进来）' : '') + '：\n' + th.text);
    } else {
      parts.push('这一天没怎么说话，就写写你在做什么、想到什么。');
    }
    if (evs.length) {
      parts.push('这一天你自己还做过这些事（你的记忆，不是对方告诉你的）：\n' +
        evs.slice(-8).map(function (x) { return '· ' + String(x.text).slice(0, 40); }).join('\n'));
    }
    parts.push('这一天是 ' + ymd(dayDate.getTime()) + ' ' + WD[dayDate.getDay()] + '。');
    parts.push('把这一天真正记住的东西写成一篇，情绪和判断都可以有，别写成流水账。');

    if (!auto) { S.busy = '正在落笔…'; paint(); }

    return callModel([{ role: 'system', content: sys }, { role: 'user', content: parts.join('\n\n') }], 75000)
      .then(function (text) {
        var d = parseDraft(text);
        var mood = MOODS.indexOf(d.mood) >= 0 ? d.mood : '平静';

        /* 零点自动写的：直接落库，不进编辑页 */
        if (auto) {
          var rec = {
            id: newId(),
            /* 记在「那一天」的晚上，不是记在第二天凌晨：日记列表、记忆页的日期才对得上 */
            t: dr.end - 3600 * 1000,
            u: Date.now(),
            title: d.title || (monthLabel(Date.now()) + '的记忆'),
            mood: mood,
            weather: d.weather,
            tags: d.tags || [],
            body: d.body,
            charId: ch.id,
            charName: ch.name,
            fav: false,
            rev: [],
            auto: true,
            day: day
          };
          markLastDay(ch.id, day);
          return putRec(rec).then(function () {
            var mem = d.memory || {};
            if (Miya.Memory && Miya.Memory.writeDay) {
              return Miya.Memory.writeDay({
                contactId: ch.id,
                day: day,
                daily: mem.daily || '',
                core: mem.core || [],
                openLoops: mem.openLoops || [],
                diaryId: rec.id,
                source: 'diary'
              }).catch(function () { /* 记忆库写失败不影响日记落库 */ });
            }
          }).then(loadAll).then(function () {
            if (hostEl) paint();
            return true;
          });
        }

        S.busy = '';
        S.draft = {
          title: d.title,
          mood: mood,
          weather: d.weather,
          tags: d.tags,
          body: d.body,
          memory: d.memory,
          charId: ch.id,
          charName: ch.name
        };
        S.fresh = true;
        S.page = 'edit';
        paint();
        return true;
      })
      .catch(function (err) {
        if (!auto) {
          S.busy = '';
          paint();
        }
        var m = err && err.message ? err.message : '';
        if (m === 'NO_API') { if (!auto) Miya.toast('还没配对话接口，先去设置里填'); return false; }
        if (!auto) {
          if (m.indexOf('abort') >= 0 || m.indexOf('Abort') >= 0) Miya.toast('等太久了，先自己写吧');
          else Miya.toast('没写出来：' + m.slice(0, 48));
        }
        return false;
      });
  }

  /* 对话 → 纯文本，给生成用。
     不按固定条数截，改成从最近一条往前捞，直到跨过一天或字数到顶，
     这样聊得再多也能把当天整段读进去。 */
  function toMin(t) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '').trim());
    if (!m) return null;
    return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
  }

  function threadOf(c, opts) {
    opts = opts || {};
    var maxMsgs = opts.maxMsgs || 300;
    var maxChars = opts.maxChars || 14000;

    var all = (c.messages || []).filter(function (m) {
      return m.type === 'text' && m.text && !m.retracted;
    });

    var picked = [], chars = 0, span = 0, prevMin = null, cut = 0;

    /* 有 ts 的消息按真正的零点切，没有的退回"时间差累计"估。
       指定 dayKey 时只看那一天：比它晚的跳过，比它早的切开。 */
    var midnight = new Date();
    midnight.setHours(0, 0, 0, 0);
    var range = opts.dayKey ? dayRange(opts.dayKey) : null;
    var dayStart = range ? range.start : midnight.getTime();
    var dayEnd = range ? range.end : 0;

    for (var i = all.length - 1; i >= 0; i--) {
      var m = all[i];
      if (m.ts && dayEnd && Number(m.ts) >= dayEnd) continue;
      if (m.ts && picked.length >= 1 && Number(m.ts) < dayStart) { cut = i + 1; break; }

      var txt = String(m.text).replace(/\s+/g, ' ').slice(0, 300);
      var min = toMin(m.t);

      if (prevMin !== null && min !== null) {
        var d = prevMin - min;
        if (d < 0) d += 1440;                       /* 跨过零点 */
        if (picked.length >= 6 && span + d > 1440) { cut = i + 1; break; }
        span += d;
      }
      if (chars + txt.length > maxChars && picked.length >= 12) { cut = i + 1; break; }
      chars += txt.length;
      picked.push(m);
      prevMin = min;
      if (picked.length >= maxMsgs) { cut = i; break; }
    }
    picked.reverse();

    return {
      text: picked.map(function (m) {
        return (m.from === 'me' ? '我' : (c.name || 'TA')) + '：' +
          String(m.text).replace(/\s+/g, ' ').slice(0, 300);
      }).join('\n'),
      count: picked.length,
      total: all.length,
      omitted: Math.max(0, cut)
    };
  }

  /* 某个角色已经写下的记忆（= 他的日记），按时间倒序 */
  function memories(charId, n) {
    return S.entries
      .filter(function (e) { return !charId || e.charId === charId; })
      .sort(function (a, b) { return b.t - a.t; })
      .slice(0, n || 5);
  }

  /* 每天零点后补写：一次一个，串行，避免同时打好几个请求 */
  var dailyRunning = false;
  function ensureDaily() {
    if (dailyRunning) return;
    var list = pendingChars();
    if (!list.length) return;
    if (!String(chatCfg().baseUrl || '').trim() || !String(chatCfg().apiKey || '').trim()) return;

    dailyRunning = true;
    /* 一次最多补 6 天：关掉 App 好几天再回来，一天一篇按顺序补完，不用等下一次定时 */
    var budget = 6;
    function next() {
      if (budget <= 0) { dailyRunning = false; return; }
      var list2 = pendingChars();
      if (!list2.length) { dailyRunning = false; return; }
      var c = list2[0];
      var day = pendingDay(c);
      if (!day) { dailyRunning = false; return; }
      budget--;
      Promise.resolve(generate(c.id, { auto: true, day: day })).then(function (ok) {
        if (ok === false) { dailyRunning = false; return; }
        setTimeout(next, 1200);
      }).catch(function () {
        dailyRunning = false;
      });
    }
    next();
  }

  var schedOn = false;
  function scheduleDaily() {
    if (schedOn) return;
    schedOn = true;
    setTimeout(ensureDaily, 6000);
    setInterval(ensureDaily, 10 * 60 * 1000);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) ensureDaily();
    });
  }

  /* ======================= 事件 ======================= */
  function bind() {
    if (!hostEl) return;

    hostEl.addEventListener('click', function (e) {
      var t = e.target;

      if (t.closest('[data-dy-close]')) { closeOv(); return; }

      var okBtn = t.closest('[data-dy-ask-ok]');
      if (okBtn) {
        var fn = S.ask && S.ask.onOk;
        S.ov = ''; S.ask = null; paint();
        if (fn) fn();
        return;
      }

      var open = t.closest('[data-dy-open]');
      if (open) {
        S.id = open.getAttribute('data-dy-open');
        S.page = 'read';
        paint();
        return;
      }

      var filter = t.closest('[data-dy-filter]');
      if (filter) {
        S.filter = filter.getAttribute('data-dy-filter');
        paint();
        return;
      }

      var make = t.closest('[data-dy-make]');
      if (make) {
        var who = make.getAttribute('data-dy-make');
        S.ov = '';
        if (who === 'self') {
          S.draft = { title: '', mood: '平静', weather: '', tags: [], body: '', charId: S.filter !== 'all' && S.filter !== 'fav' ? S.filter : '', charName: '' };
          if (S.draft.charId) {
            S.chars.forEach(function (c) { if (c.id === S.draft.charId) S.draft.charName = c.name; });
          }
          S.fresh = true;
          S.page = 'edit';
          paint();
        } else {
          generate(who);
        }
        return;
      }

      var mood = t.closest('[data-dy-mood]');
      if (mood) {
        S.draft = S.draft || {};
        S.draft.mood = mood.getAttribute('data-dy-mood');
        paint();
        return;
      }

      var act = t.closest('[data-dy-act]');
      if (act) {
        var a = act.getAttribute('data-dy-act');
        if (a === 'all') { S.ov = ''; S.filter = 'all'; S.page = 'list'; paint(); return; }
        if (a === 'daily') {
          S.ov = '';
          paint();
          var pend = pendingChars();
          if (!pend.length) { Miya.toast('今天的记忆都写完了'); return; }
          if (!String(chatCfg().baseUrl || '').trim() || !String(chatCfg().apiKey || '').trim()) {
            Miya.toast('还没配对话接口，先去设置里填');
            return;
          }
          Miya.toast('正在补写 ' + pend.length + ' 篇记忆');
          ensureDaily();
          return;
        }
        if (a === 'export') {
          var all = S.entries.slice().sort(function (x, y) { return x.t - y.t; });
          if (!all.length) { Miya.toast('还没有日记'); return; }
          download('日记-' + ymd(Date.now()) + '.txt', all.map(entryText).join('\n\n'));
          S.ov = ''; paint();
          Miya.toast('已导出 ' + all.length + ' 篇');
          return;
        }
        if (a === 'about') {
          S.ov = '';
          var bytes = 0;
          S.entries.forEach(function (x) { bytes += (String(x.title || '').length + String(x.body || '').length) * 2; });
          ask('日记存在本机索引库里，共 ' + S.entries.length + ' 篇、约 ' +
            (bytes > 1048576 ? (bytes / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(bytes / 1024)) + ' KB') +
            '。清空后不可恢复，确定清空全部吗？', function () {
            var ids = S.entries.map(function (x) { return x.id; });
            Promise.all(ids.map(function (id) { return delRec(id); }))
              .then(loadAll)
              .then(function () { S.page = 'list'; S.id = null; paint(); Miya.toast('已清空'); })
              .catch(function () { Miya.toast('清空失败'); });
          });
          return;
        }
        if (a === 'edit') {
          var cur = findEntry(S.id);
          if (!cur) return;
          S.draft = {
            title: cur.title, mood: cur.mood || '平静', weather: cur.weather || '',
            tags: (cur.tags || []).slice(), body: cur.body || '',
            charId: cur.charId || '', charName: cur.charName || ''
          };
          S.fresh = false;
          S.page = 'edit';
          S.ov = '';
          paint();
          return;
        }
        if (a === 'fav') {
          var cur2 = findEntry(S.id);
          if (!cur2) return;
          cur2.fav = !cur2.fav;
          putRec(cur2).then(function () {
            S.ov = '';
            paint();
            Miya.toast(cur2.fav ? '已珍藏' : '已取消珍藏');
          });
          return;
        }
        if (a === 'txt') {
          var cur3 = findEntry(S.id);
          if (!cur3) return;
          download((cur3.title || '日记') + '.txt', entryText(cur3));
          S.ov = ''; paint();
          Miya.toast('已导出');
          return;
        }
        if (a === 'del') {
          var id = S.id;
          ask('删除这一篇？删掉就找不回来了。', function () {
            delRec(id).then(loadAll).then(function () {
              S.page = 'list'; S.id = null; paint();
              Miya.toast('已删除');
            }).catch(function () { Miya.toast('删除失败'); });
          });
          return;
        }
      }

      var cmd = t.closest('[data-dy]');
      if (cmd) {
        var c = cmd.getAttribute('data-dy');
        if (c === 'new') { openOv('new'); return; }
        if (c === 'close') { Miya.closeApp(); return; }
        if (c === 'menu') { openOv('menu'); return; }
        if (c === 'rmenu') { openOv('rmenu'); return; }
        if (c === 'back') { S.page = 'list'; S.id = null; paint(); return; }
        if (c === 'cancel') {
          if (S.fresh) { S.page = 'list'; S.draft = null; S.fresh = false; paint(); }
          else { S.page = 'read'; S.draft = null; paint(); }
          return;
        }
        if (c === 'save') { saveDraft(); return; }
      }
    });

    /* 输入：只写进草稿，不重绘，避免光标丢失 */
    hostEl.addEventListener('input', function (e) {
      var f = e.target.getAttribute && e.target.getAttribute('data-dy-f');
      if (!f) return;
      S.draft = S.draft || {};
      S.draft[f] = e.target.value;
    });
  }

  /* ======================= 外壳接管 ======================= */
  function syncShell() {
    var shell = document.getElementById('app-view-container');
    if (!shell) return;
    /* 三个全屏 App 共用一套外壳：谁的页面自己标了 is-full，外壳才铺满。
       这里统一查三种页面，是为了让三个模块不管谁最后跑，结论都一样。 */
    var app = shell.querySelector('.dy-app, .mm-app, .th-app');
    var host = app ? app.parentElement : null;
    var full = !!host && host.classList.contains('is-full');
    shell.classList.toggle('is-full', full);
    shell.classList.toggle('is-diary', !!shell.querySelector('.dy-app'));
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
    id: 'diary',
    name: '日记',
    icon: 'diary',
    subtitle: '写下来的那几天',
    render: function (host) {
      hostEl = host;
      host.classList.add('dy-host');
      S.page = 'list';
      S.id = null;
      S.ov = '';
      S.draft = null;
      S.busy = '';
      paint();
      bind();

      loadAll().then(function () {
        paint();
      }).catch(function (err) {
        host.innerHTML = '<div class="dy-app"><div class="dy-empty"><p>日记没打开</p><span>' +
          esc(err && err.message ? err.message : '未知错误') + '</span></div></div>';
      });

      watchShell();
      syncShell();

      /* 每天零点之后的第一时间写一篇记忆 */
      scheduleDaily();
    }
  });

  /* 给设置页 / 聊天页 / 备忘录留一个统一入口 */
  Miya.Diary = {
    open: function () { Miya.openApp('diary'); },
    count: function () { return S.entries.length; },
    /* 某个角色已经写下的记忆，按时间倒序，返回 [{t,title,body}] */
    memories: function (charId, n) {
      return memories(charId, n || 6).map(function (e) {
        /* kind / tags 一起带出去：聊天侧要据此把「剧场收场」那类挡掉 */
        return {
          t: e.t, title: e.title || '', body: e.body || '',
          kind: e.kind || '', tags: (e.tags || []).slice(),
          charId: e.charId || '', mood: e.mood || ''
        };
      });
    },
    /* 今天还没写记忆的角色 */
    pending: function () { return pendingChars().map(function (c) { return { id: c.id, name: c.name }; }); },

    /* 别的模块往日记里落一篇（剧场收场时用） */
    add: function (opt) {
      opt = opt || {};
      var now = Date.now();
      var rec = {
        id: newId(),
        t: opt.t || now,
        u: now,
        title: String(opt.title || '无题').slice(0, 40),
        mood: String(opt.mood || ''),
        weather: String(opt.weather || ''),
        tags: (opt.tags || []).slice(0, 3),
        body: String(opt.body || ''),
        charId: opt.charId || '',
        charName: opt.charName || '',
        fav: false,
        rev: [],
        kind: opt.kind || ''
      };
      return putRec(rec).then(function () {
        return loadAll();
      }).then(function () {
        if (hostEl) paint();
        return rec.id;
      });
    },
    /* 某个角色最近这一天多的聊天原文，给备忘录之类的地方共用 */
    thread: function (charId, opts) {
      var list = contacts();
      for (var i = 0; i < list.length; i++) {
        if (list[i].id === charId) return threadOf(list[i], opts);
      }
      return { text: '', count: 0, total: 0, omitted: 0 };
    },
    /* 立刻检查一遍，该补的补上 */
    refreshDaily: function () { ensureDaily(); }
  };

  /* 模块一加载就把日记读进内存，这样别的 App（备忘录）也能读到记忆 */
  loadAll().catch(function () {});
  scheduleDaily();
})();
