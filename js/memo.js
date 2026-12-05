/* =========================================================================
 * js/memo.js — 备忘录 / 档案本
 * 和日记的分工：日记是「写下来的作品」，备忘录是「从聊天里攒出来的台账」。
 *
 * 两类来源（owner）：
 *   character —— TA 自己的备忘：答应过的事、要做的事、关于你的事
 *   hint      —— 给你的提示：约定、要带的东西、要回的话，会上桌面便签卡
 *   me        —— 你自己手动记的
 *
 * 数据存在 IndexedDB（miya_memo_v1.notes）；桌面 #note-card 读取 hint 渲染
 * ========================================================================= */
(function () {
  'use strict';

  var Miya = window.Miya;
  if (!Miya || !Miya.register) return;

  var esc = Miya.esc || function (s) { return String(s == null ? '' : s); };
  var WD = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  var CONTACT_KEY = 'chat.contacts.v5';

  /* ======================= 图标 ======================= */
  function svg(d, w) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (w || 1.6) +
      '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
  }
  var IC = {
    back: svg('<path d="M15 5 8 12l7 7"/>', 2),
    more: svg('<circle cx="5.6" cy="12" r="1.35" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.35" fill="currentColor" stroke="none"/><circle cx="18.4" cy="12" r="1.35" fill="currentColor" stroke="none"/>'),
    plus: svg('<path d="M12 5.2v13.6M5.2 12h13.6"/>', 1.9),
    search: svg('<circle cx="10.9" cy="10.9" r="6.1"/><path d="M15.4 15.4 20.2 20.2"/>'),
    pin: svg('<path d="M9.4 3.8h5.2l.5 6.1 3 2.4v1.9H5.9v-1.9l3-2.4z"/><path d="M12 14.2v6"/>'),
    pinFill: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M9.4 3.8h5.2l.5 6.1 3 2.4v1.9H5.9v-1.9l3-2.4z"/><path d="M12 14.2v6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
    archive: svg('<rect x="3.6" y="4.6" width="16.8" height="4.2" rx="1.5"/><path d="M5.2 8.8v8.6a1.8 1.8 0 0 0 1.8 1.8h10a1.8 1.8 0 0 0 1.8-1.8V8.8"/><path d="M9.6 12.4h4.8"/>'),
    trash: svg('<path d="M4.6 6.8h14.8"/><path d="M9.4 6.8V4.9a1.2 1.2 0 0 1 1.2-1.2h2.8a1.2 1.2 0 0 1 1.2 1.2v1.9"/><path d="M6.6 6.8 7.5 19a1.6 1.6 0 0 0 1.6 1.5h5.8a1.6 1.6 0 0 0 1.6-1.5l.9-12.2"/>'),
    restore: svg('<path d="M4.6 9.4A8 8 0 1 1 12 20a7.9 7.9 0 0 1-6-2.7"/><path d="M4.2 4.4v5h5"/>'),
    share: svg('<circle cx="17.4" cy="6.2" r="2.6"/><circle cx="6.6" cy="12" r="2.6"/><circle cx="17.4" cy="17.8" r="2.6"/><path d="M9 10.7 15 7.6M9 13.3l6 3.1"/>'),
    tag: svg('<path d="M11.4 3.9H19a1.2 1.2 0 0 1 1.2 1.2v7.6a1.7 1.7 0 0 1-.5 1.2l-6.4 6.4a1.7 1.7 0 0 1-2.4 0l-5.5-5.5a1.7 1.7 0 0 1 0-2.4l6.4-6.4a1.7 1.7 0 0 1 1.2-.5z"/><circle cx="15.6" cy="8.4" r="1.25"/>'),
    check: svg('<path d="M4.8 12.6 9.6 17.3 19.2 6.9"/>', 2.2),
    close: svg('<path d="M6 6l12 12M18 6 6 18"/>', 1.9),
    box: svg('<path d="M3.8 8.2 12 4.2l8.2 4-8.2 4z"/><path d="M3.8 8.2v7.6l8.2 4 8.2-4V8.2"/><path d="M12 12.2v7.6"/>'),
    sparkle: svg('<path d="M12 3.6l1.9 5.3 5.3 1.9-5.3 1.9L12 18l-1.9-5.3-5.3-1.9 5.3-1.9z"/>'),
    pen: svg('<path d="M4.8 19.2h3.4l9.3-9.3-3.4-3.4-9.3 9.3z"/><path d="M13.9 6.9l3.4 3.4"/>'),
    chat: svg('<path d="M4.4 12c0-3.6 3.4-6.4 7.6-6.4S19.6 8.4 19.6 12s-3.4 6.4-7.6 6.4c-.9 0-1.7-.12-2.5-.34L5.4 19.4l.9-2.9A6.1 6.1 0 0 1 4.4 12z"/>')
  };

  /* ======================= 时间 ======================= */
  function pad(n) { return String(n).padStart(2, '0'); }
  function dt(t) { return new Date(t || Date.now()); }
  function hm(t) { var d = dt(t); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function isSameDay(a, b) {
    var x = dt(a), y = dt(b);
    return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate();
  }
  function dayLabel(t) {
    var now = Date.now();
    if (isSameDay(t, now)) return '今天 ' + hm(t);
    var y = new Date(now); y.setDate(y.getDate() - 1);
    if (isSameDay(t, y.getTime())) return '昨天 ' + hm(t);
    var d = dt(t);
    var sameYear = d.getFullYear() === new Date(now).getFullYear();
    return (sameYear ? '' : d.getFullYear() + '年') + (d.getMonth() + 1) + '月' + d.getDate() + '日';
  }

  /* ======================= 存储 ======================= */
  var DB_NAME = 'miya_memo_v1';
  var STORE = 'notes';
  var dbP = null;

  function openDB() {
    if (dbP) return dbP;
    dbP = new Promise(function (res, rej) {
      if (!window.indexedDB) { rej(new Error('浏览器不支持本地备忘录')); return; }
      var req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = function (e) {
        var d = e.target.result;
        if (!d.objectStoreNames.contains(STORE)) {
          var s = d.createObjectStore(STORE, { keyPath: 'id' });
          s.createIndex('u', 'u', { unique: false });
        }
      };
      req.onsuccess = function () { res(req.result); };
      req.onerror = function () { rej(req.error || new Error('打开备忘录失败')); };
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
    return 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  function blankNote(owner) {
    var now = Date.now();
    return {
      id: newId(), t: now, u: now,
      title: '', body: '', tags: [], todos: [],
      pinned: false, archived: false, deletedAt: 0, sharedWith: [],
      owner: owner || 'me', from: '', src: 'manual', done: false, due: ''
    };
  }

  /* ======================= 联系人 ======================= */
  function contacts() {
    return (Miya.store.get(CONTACT_KEY, []) || []).map(function (c) {
      return {
        id: c.id,
        name: c.name || '未命名',
        persona: c.briefPersona || c.persona || '',
        messages: c.messages || []
      };
    });
  }
  function charName(id) {
    if (!id) return 'TA';
    var list = contacts();
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i].name;
    return 'TA';
  }

  /* ======================= 状态 ======================= */
  var S = {
    page: 'list',     // list / edit / trash / archive
    id: null,
    draft: null,
    notes: [],
    q: '',
    ov: '',
    ask: null,
    sharePick: [],
    todoInput: '',
    busy: '',
    picked: '',
    lastSync: 0
  };

  var hostEl = null;
  var saveTimer = null;
  var LAST_KEY = 'memo.lastSync.v1';

  function findNote(id) {
    for (var i = 0; i < S.notes.length; i++) if (S.notes[i].id === id) return S.notes[i];
    return null;
  }
  function alive() {
    return S.notes.filter(function (n) { return !n.deletedAt; });
  }
  function todoStat(n) {
    var t = n.todos || [];
    return { all: t.length, done: t.filter(function (x) { return x.done; }).length };
  }
  function ownerOf(n) { return n.owner === 'character' || n.owner === 'hint' ? n.owner : 'me'; }

  /* 桌面上要显示的那几条：给你的提示、没做完、没归档 */
  function hints() {
    return alive()
      .filter(function (n) { return ownerOf(n) === 'hint' && !n.done && !n.archived; })
      .sort(function (a, b) {
        if (!!b.pinned !== !!a.pinned) return b.pinned ? 1 : -1;
        return b.u - a.u;
      });
  }

  /* ======================= 桌面便签卡 ======================= */
  function renderNoteCard() {
    var card = document.getElementById('note-card');
    if (!card) return;
    var list = card.querySelector('.note-list');
    if (!list) return;

    var hs = hints().slice(0, 4);
    if (!hs.length) {
      list.innerHTML = '<li><span class="idx">·</span><span class="txt">今天没有新的提醒</span></li>';
    } else {
      list.innerHTML = hs.map(function (n, i) {
        var txt = String(n.title || n.body || '').trim();
        return '<li><span class="idx">' + (i + 1) + '</span><span class="txt">' + esc(txt) + '</span></li>';
      }).join('');
    }

    /* 点便签直接进备忘录 */
    card.setAttribute('data-app', 'memo');
    card.setAttribute('role', 'button');
    card.style.cursor = 'pointer';
  }

  /* ======================= 列表 ======================= */
  function listSource() {
    var list = alive().filter(function (n) { return !n.archived; });
    if (S.page === 'archive') list = alive().filter(function (n) { return n.archived; });

    var q = S.q.trim().toLowerCase();
    if (q) {
      list = list.filter(function (n) {
        return (String(n.title || '') + ' ' + String(n.body || '') + ' ' + (n.tags || []).join(' ')).toLowerCase().indexOf(q) >= 0;
      });
    }
    return list;
  }

  function rowHTML(n) {
    var st = todoStat(n);
    var owner = ownerOf(n);
    var preview = String(n.body || '').replace(/\s+/g, ' ').trim();
    if (!preview && st.all) preview = '待办 ' + st.done + '/' + st.all;

    var bits = [];
    if (n.due) bits.push(n.due);
    if (st.all) bits.push('待办 ' + st.done + '/' + st.all);
    if (n.sharedWith && n.sharedWith.length) bits.push('已分享');
    (n.tags || []).slice(0, 2).forEach(function (t) { bits.push('#' + t); });
    if (owner !== 'me') bits.push(n.from ? charName(n.from) : 'TA');

    var dot = owner === 'hint'
      ? '<button class="mm-hintdot" type="button" data-mm-done="' + esc(n.id) + '" aria-label="标记完成">' +
        (n.done ? IC.check : '') + '</button>'
      : '';

    return [
      '<article class="mm-row' + (n.pinned ? ' is-pin' : '') + (n.done ? ' is-done-hint' : '') +
      '" data-mm-open="' + esc(n.id) + '" role="button" tabindex="0">',
      '  <div class="mm-rowhead">',
      dot,
      '    <div class="mm-rowbody">',
      '      <div class="mm-rtop">',
      '        <b>' + esc(n.title || (preview ? preview.slice(0, 20) : '新备忘录')) + '</b>',
      '        <span>' + esc(dayLabel(n.u || n.t)) + '</span>',
      '      </div>',
      preview ? '      <p>' + esc(preview.length > 70 ? preview.slice(0, 70) + '…' : preview) + '</p>' : '',
      bits.length ? '      <div class="mm-rmeta">' + bits.map(function (b) { return '<span>' + esc(b) + '</span>'; }).join('') + '</div>' : '',
      '    </div>',
      '  </div>',
      '</article>'
    ].join('');
  }

  function headHTML(title, subtitle, actions) {
    return [
      '<div class="mm-head">',
      '  <div class="mm-htext"><h1>' + esc(title) + '</h1>' +
        (subtitle ? '<span class="mm-sub">' + esc(subtitle) + '</span>' : '') + '</div>',
      '  <div class="mm-hbtns">' + (actions || '') + '</div>',
      '</div>'
    ].join('');
  }

  function listHTML() {
    var list = listSource();
    var isArchive = S.page === 'archive';
    var hintCount = list.filter(function (n) { return ownerOf(n) === 'hint' && !n.done; }).length;

    var body;
    if (!list.length) {
      body = '<div class="mm-empty"><p>' + (S.q ? '没找到' : (isArchive ? '归档里是空的' : '还没有备忘录')) + '</p>' +
        '<span>' + (S.q ? '换个词试试' : (isArchive ? '在一条的更多里可以归档' : '点右上角的闪，让 TA 记一笔')) + '</span></div>';
    } else {
      var hinted = list.filter(function (n) { return ownerOf(n) === 'hint' && !n.done; });
      var charred = list.filter(function (n) { return ownerOf(n) === 'character' && !n.done; });
      var mine = list.filter(function (n) { return ownerOf(n) === 'me' && !n.done; });
      var doneList = list.filter(function (n) { return n.done; });

      var html = '';
      if (hinted.length) {
        html += '<div class="mm-sec">TA 提醒你的</div>' + hinted.map(rowHTML).join('');
      }
      if (charred.length) {
        html += '<div class="mm-sec">' + esc(charName(charred[0].from)) + '自己记的</div>' + charred.map(rowHTML).join('');
      }
      if (mine.length) {
        html += '<div class="mm-sec">我记的</div>' + mine.map(rowHTML).join('');
      }
      if (doneList.length) {
        html += '<div class="mm-sec">已完成</div>' + doneList.map(rowHTML).join('');
      }
      body = '<div class="mm-list">' + html + '</div>';
    }

    var acts = [
      '<button class="mm-icon" type="button" data-mm="sync" aria-label="让 TA 记一笔">' + IC.sparkle + '</button>',
      '<button class="mm-icon" type="button" data-mm="new" aria-label="新建">' + IC.plus + '</button>',
      '<button class="mm-icon" type="button" data-mm="menu" aria-label="更多">' + IC.more + '</button>'
    ].join('');

    var sub = isArchive
      ? list.length + ' 条已归档'
      : (hintCount ? hintCount + ' 条在提醒你' : alive().length + ' 条');

    return headHTML(isArchive ? '归档' : '备忘录', sub, acts) +
      '<div class="mm-sbox"><span>' + IC.search + '</span>' +
      '<input type="text" data-mm-q placeholder="搜索标题、正文、标签" value="' + esc(S.q) + '"></div>' +
      '<div class="mm-scroll">' + body + '</div>';
  }

  /* ======================= 编辑 ======================= */
  function editorHTML() {
    var n = findNote(S.id);
    if (!n) return '<div class="mm-empty"><p>这条不见了</p><span>可能已经被删掉了</span></div>';
    var d = S.draft || {};
    var st = todoStat(n);
    var owner = ownerOf(n);

    var todos = (d.todos || []).map(function (t, i) {
      return '<div class="mm-todo' + (t.done ? ' is-done' : '') + '">' +
        '<button class="mm-tick" type="button" data-mm-tick="' + i + '" aria-label="勾选">' +
        (t.done ? IC.check : '') + '</button>' +
        '<span class="mm-ttext">' + esc(t.text) + '</span>' +
        '<button class="mm-tdel" type="button" data-mm-tdel="' + i + '" aria-label="删除待办">' + IC.close + '</button>' +
        '</div>';
    }).join('');

    var tagLine = owner === 'hint'
      ? '<p class="mm-shareline">' + IC.sparkle + '<span>' + esc(charName(n.from)) + ' 留给你的提醒 · 会出现在桌面</span></p>'
      : (owner === 'character'
        ? '<p class="mm-shareline">' + IC.chat + '<span>' + esc(charName(n.from)) + ' 自己记的 · 依据记忆和对话</span></p>'
        : (n.sharedWith && n.sharedWith.length
          ? '<p class="mm-shareline">' + IC.share + '<span>已分享给 ' + esc(n.sharedWith.map(charName).join('、')) + '（只读）</span></p>'
          : ''));

    return [
      '<div class="mm-ehead">',
      '  <button class="mm-icon" type="button" data-mm="back" aria-label="返回">' + IC.back + '</button>',
      '  <div class="mm-etitle">',
      '    <b>' + esc(dayLabel(n.u || n.t)) + '</b>',
      '    <i>' + (n.pinned ? '已置顶 · ' : '') + (st.all ? '待办 ' + st.done + '/' + st.all : '正文 ' + String(d.body || '').length + ' 字') + '</i>',
      '  </div>',
      '  <button class="mm-icon" type="button" data-mm="emenu" aria-label="更多">' + IC.more + '</button>',
      '</div>',
      tagLine,
      '<div class="mm-escroll">',
      '  <input class="mm-e-title" type="text" data-mm-f="title" placeholder="标题" maxlength="60" value="' + esc(d.title || '') + '">',
      '  <textarea class="mm-e-body" data-mm-f="body" placeholder="写点什么…">' + esc(d.body || '') + '</textarea>',
      '  <div class="mm-todos">',
      todos,
      '    <div class="mm-tadd">',
      '      <span class="mm-tplus">' + IC.plus + '</span>',
      '      <input type="text" data-mm-tinput placeholder="加一条待办，回车确认" maxlength="80" value="' + esc(S.todoInput) + '">',
      '    </div>',
      '  </div>',
      '  <div class="mm-tagrow"><span>' + IC.tag + '</span>' +
        '<input type="text" data-mm-f="tags" placeholder="标签，用逗号分开" value="' + esc((d.tags || []).join(',')) + '"></div>',
      '</div>'
    ].join('');
  }

  /* ======================= 回收站 ======================= */
  function trashHTML() {
    var list = S.notes.filter(function (n) { return !!n.deletedAt; }).sort(function (a, b) { return b.deletedAt - a.deletedAt; });
    var body = list.length
      ? list.map(function (n) {
        return [
          '<article class="mm-row is-trash">',
          '  <div class="mm-rtop"><b>' + esc(n.title || '无标题') + '</b><span>' + esc(dayLabel(n.deletedAt)) + ' 删</span></div>',
          '  <div class="mm-trow">',
          '    <button class="mm-tbtn" type="button" data-mm-restore="' + esc(n.id) + '">' + IC.restore + '<span>恢复</span></button>',
          '    <button class="mm-tbtn is-danger" type="button" data-mm-wipe="' + esc(n.id) + '">' + IC.trash + '<span>彻底删除</span></button>',
          '  </div>',
          '</article>'
        ].join('');
      }).join('')
      : '<div class="mm-empty"><p>回收站是空的</p><span>删掉的备忘录会先放这里</span></div>';

    return headHTML('回收站', list.length ? list.length + ' 条' : '',
      '<button class="mm-icon" type="button" data-mm="empty">' + IC.more + '</button>') +
      '<div class="mm-scroll">' + body + '</div>';
  }

  /* ======================= 覆盖层 ======================= */
  function ovHTML() {
    if (!S.ov) return '';

    if (S.ov === 'menu') {
      var trashed = S.notes.filter(function (n) { return !!n.deletedAt; }).length;
      return [
        '<div class="fs-dim" data-mm-close></div>',
        '<div class="fs-sheet">',
        '  <div class="fs-grab"></div>',
        '  <button class="fs-row" type="button" data-mm-act="sync"><span class="fs-ic">' + IC.sparkle + '</span>' +
        '    <span class="fs-tt">让 TA 记一笔<em>按记忆和这段对话自己写</em></span></button>',
        '  <button class="fs-row" type="button" data-mm-act="new"><span class="fs-ic">' + IC.plus + '</span>' +
        '    <span class="fs-tt">自己记一条<em>空白一页</em></span></button>',
        '  <button class="fs-row" type="button" data-mm-act="archive"><span class="fs-ic">' + IC.archive + '</span>' +
        '    <span class="fs-tt">归档<em>' + alive().filter(function (n) { return n.archived; }).length + ' 条</em></span></button>',
        '  <button class="fs-row" type="button" data-mm-act="trash"><span class="fs-ic">' + IC.trash + '</span>' +
        '    <span class="fs-tt">回收站<em>' + (trashed ? trashed + ' 条待处理' : '空的') + '</em></span></button>',
        '  <button class="fs-cancel" type="button" data-mm-close>取消</button>',
        '</div>'
      ].join('');
    }

    if (S.ov === 'pick') {
      var cs = contacts();
      var rows = cs.length
        ? cs.map(function (c) {
          var n = (c.messages || []).filter(function (m) { return m.type === 'text' && m.text; }).length;
          return '<button class="fs-row' + (S.picked === c.id ? ' is-on' : '') + '" type="button" data-mm-pickchar="' + esc(c.id) + '">' +
            '<span class="fs-ic">' + (S.picked === c.id ? IC.check : IC.chat) + '</span>' +
            '<span class="fs-tt">' + esc(c.name) + '<em>' + (n ? '有 ' + n + ' 条对话可以参考' : '还没聊过，没什么可写的') + '</em></span></button>';
        }).join('')
        : '<p class="fs-note">还没有联系人。先去聊天里加一个人。</p>';

      return [
        '<div class="fs-dim" data-mm-close></div>',
        '<div class="fs-sheet">',
        '  <div class="fs-grab"></div>',
        '  <p class="fs-head">让谁写这页备忘录</p>',
        rows,
        '  <button class="fs-cancel" type="button" data-mm-act="syngook">让 TA 写</button>',
        '</div>'
      ].join('');
    }

    if (S.ov === 'emenu') {
      var n2 = findNote(S.id);
      if (!n2) return '';
      return [
        '<div class="fs-dim" data-mm-close></div>',
        '<div class="fs-sheet">',
        '  <div class="fs-grab"></div>',
        '  <button class="fs-row" type="button" data-mm-act="pin"><span class="fs-ic">' + (n2.pinned ? IC.pinFill : IC.pin) + '</span>' +
        '    <span class="fs-tt">' + (n2.pinned ? '取消置顶' : '置顶') + '<em>' + (n2.pinned ? '放回普通列表' : '钉在最上面') + '</em></span></button>',
        '  <button class="fs-row" type="button" data-mm-act="share"><span class="fs-ic">' + IC.share + '</span>' +
        '    <span class="fs-tt">分享给 TA<em>' + ((n2.sharedWith || []).length ? '已分享 ' + (n2.sharedWith || []).length + ' 人' : '对方只能看，不能改') + '</em></span></button>',
        '  <button class="fs-row" type="button" data-mm-act="archive"><span class="fs-ic">' + IC.archive + '</span>' +
        '    <span class="fs-tt">' + (n2.archived ? '取消归档' : '归档') + '<em>' + (n2.archived ? '放回主列表' : '移到归档，不再占地') + '</em></span></button>',
        '  <button class="fs-row is-danger" type="button" data-mm-act="del"><span class="fs-ic">' + IC.trash + '</span>' +
        '    <span class="fs-tt">删除<em>先进回收站，可以捞回来</em></span></button>',
        '  <button class="fs-cancel" type="button" data-mm-close>取消</button>',
        '</div>'
      ].join('');
    }

    if (S.ov === 'share') {
      var cs2 = contacts();
      var rows2 = cs2.length
        ? cs2.map(function (c) {
          var on = S.sharePick.indexOf(c.id) >= 0;
          return '<button class="fs-row' + (on ? ' is-on' : '') + '" type="button" data-mm-pickshare="' + esc(c.id) + '">' +
            '<span class="fs-ic">' + (on ? IC.check : IC.share) + '</span>' +
            '<span class="fs-tt">' + esc(c.name) + '<em>' + (on ? '已选中' : '分享给 TA 看') + '</em></span></button>';
        }).join('')
        : '<p class="fs-note">还没有联系人。先去聊天里加一个人。</p>';

      return [
        '<div class="fs-dim" data-mm-close></div>',
        '<div class="fs-sheet">',
        '  <div class="fs-grab"></div>',
        '  <p class="fs-head">分享给谁</p>',
        rows2,
        '  <button class="fs-cancel" type="button" data-mm-act="shareok">确定</button>',
        '</div>'
      ].join('');
    }

    if (S.ov === 'ask') {
      var a = S.ask || {};
      return [
        '<div class="fs-dim" data-mm-close></div>',
        '<div class="fs-ask">',
        '  <p>' + esc(a.text || '确定吗？') + '</p>',
        '  <div class="fs-askbtns">',
        '    <button type="button" class="is-plain" data-mm-close>取消</button>',
        '    <button type="button" class="is-danger" data-mm-ask-ok>确定</button>',
        '  </div>',
        '</div>'
      ].join('');
    }

    return '';
  }

  /* ======================= 绘制 ======================= */
  function paint() {
    if (!hostEl) return;
    /* 列表页留外壳那条返回栏（和日记一样），编辑 / 回收站才铺满 */
    hostEl.classList.toggle('is-full', S.page === 'edit' || S.page === 'trash');
    var page = S.page === 'edit' ? editorHTML()
      : S.page === 'trash' ? trashHTML()
        : listHTML();
    hostEl.innerHTML = '<div class="mm-app">' + page +
      (S.busy ? '<div class="mm-busy"><span class="dy-spin"></span><p>' + esc(S.busy) + '</p></div>' : '') +
      '<div class="mm-ov' + (S.ov ? ' is-on' : '') + '">' + ovHTML() + '</div>' +
      '</div>';
    syncShell();
  }

  function openOv(kind) { S.ov = kind; paint(); }
  function closeOv() { S.ov = ''; S.ask = null; paint(); }
  function ask(text, onOk) { S.ask = { text: text, onOk: onOk }; openOv('ask'); }

  /* ======================= 自动保存 ======================= */
  function syncDraftToNote() {
    var n = findNote(S.id);
    if (!n || !S.draft) return null;
    n.title = S.draft.title || '';
    n.body = S.draft.body || '';
    n.tags = (S.draft.tags || []).slice();
    n.todos = (S.draft.todos || []).slice();
    n.u = Date.now();
    return n;
  }

  function flush() {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    var n = syncDraftToNote();
    if (!n) return Promise.resolve();
    return putRec(JSON.parse(JSON.stringify(n))).then(renderNoteCard).catch(function () {});
  }

  function schedule() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      saveTimer = null;
      var n = syncDraftToNote();
      if (n) putRec(JSON.parse(JSON.stringify(n))).then(renderNoteCard).catch(function () {});
    }, 900);
  }

  function openNote(id) {
    var n = findNote(id);
    if (!n) return;
    flush();
    S.id = id;
    S.page = 'edit';
    S.ov = '';
    S.todoInput = '';
    S.draft = {
      title: n.title || '',
      body: n.body || '',
      tags: (n.tags || []).slice(),
      todos: (n.todos || []).map(function (t) { return { id: t.id, text: t.text, done: !!t.done }; })
    };
    paint();
  }

  function createNote() {
    var n = blankNote('me');
    S.notes.unshift(n);
    return putRec(JSON.parse(JSON.stringify(n))).then(function () {
      S.id = n.id;
      S.page = 'edit';
      S.ov = '';
      S.todoInput = '';
      S.draft = { title: '', body: '', tags: [], todos: [] };
      paint();
      setTimeout(function () {
        var input = hostEl && hostEl.querySelector('.mm-e-title');
        if (input) input.focus();
      }, 60);
    });
  }

  function loadAll() {
    return allRec().then(function (rows) {
      S.notes = (rows || []).map(function (n) {
        n.t = n.t || Date.now();
        n.u = n.u || n.t;
        n.tags = Array.isArray(n.tags) ? n.tags : [];
        n.todos = Array.isArray(n.todos) ? n.todos : [];
        n.sharedWith = Array.isArray(n.sharedWith) ? n.sharedWith : [];
        n.pinned = !!n.pinned;
        n.archived = !!n.archived;
        n.deletedAt = n.deletedAt || 0;
        n.owner = ownerOf(n);
        n.done = !!n.done;
        n.from = n.from || '';
        return n;
      });
      S.lastSync = Number(Miya.store.get(LAST_KEY, 0) || 0);
      renderNoteCard();
    });
  }

  /* ======================= 从聊天整理 ======================= */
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
        temperature: 0.4
      }),
      signal: ctl ? ctl.signal : undefined
    }).then(function (r) {
      if (!r.ok) {
        return r.text().then(function (t) {
          clearTimeout(tm);
          throw new Error('HTTP ' + r.status + '：' + String(t || '').slice(0, 120));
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
    return String(s || '').replace(/^```[a-zA-Z]*\s*/, '').replace(/```\s*$/, '').trim();
  }

  function parseItems(text) {
    var raw = stripFence(text);
    var a = raw.indexOf('['), b = raw.lastIndexOf(']');
    if (a < 0 || b <= a) return [];
    var arr;
    try { arr = JSON.parse(raw.slice(a, b + 1)); } catch (e) { return []; }
    if (!Array.isArray(arr)) return [];
    return arr.map(function (it) {
      return {
        owner: it && it.owner === 'character' ? 'character' : 'hint',
        title: String((it && it.title) || '').trim().slice(0, 24),
        body: String((it && it.body) || '').trim().slice(0, 160),
        due: String((it && it.due) || '').trim().slice(0, 10),
        tags: Array.isArray(it && it.tags) ? it.tags.slice(0, 3).map(function (x) { return String(x).slice(0, 10); }) : []
      };
    }).filter(function (x) { return x.title; });
  }

  function dialogueOf(c) {
    /* 日记那边有更完整的取法：从最近往前捞够一整天，聊得多也不会漏 */
    if (Miya.Diary && Miya.Diary.thread) {
      var th = Miya.Diary.thread(c.id, { maxChars: 9000 });
      if (th && th.text) return th.text;
    }

    var msgs = (c.messages || []).filter(function (m) {
      return m.type === 'text' && m.text && !m.retracted;
    }).slice(-40);

    return msgs.map(function (m) {
      var who = m.from === 'me' ? '我' : (c.name || 'TA');
      return who + '：' + String(m.text).replace(/\s+/g, ' ').slice(0, 200);
    }).join('\n');
  }

  function runSync(charId) {
    var cs = contacts();
    var c = null;
    for (var i = 0; i < cs.length; i++) if (cs[i].id === charId) c = cs[i];
    if (!c) { Miya.toast('找不到这个人'); return; }

    var dlg = dialogueOf(c);
    if (!dlg || dlg.split('\n').length < 2) {
      Miya.toast('这段对话还没聊几句，写不出东西');
      return;
    }

    S.ov = '';
    S.busy = 'TA 正在翻自己记着的事…';
    paint();

    /* 他已经记下的东西，当作他自己的记忆一起给他 */
    var mine = alive().filter(function (n) {
      return (ownerOf(n) === 'character' || ownerOf(n) === 'hint') && n.from === c.id && !n.done;
    }).slice(0, 12);
    var memoText = mine.map(function (n) {
      return '- ' + (n.title || '') + (n.body ? '：' + n.body : '');
    }).join('\n');

    /* 日记 = 他的记忆，是写备忘录时最该翻的东西 */
    var memList = (Miya.Diary && Miya.Diary.memories) ? Miya.Diary.memories(c.id, 6) : [];
    var memText = memList.map(function (e) {
      return '【' + dayLabel(e.t) + '】' + (e.title || '') + '：' + String(e.body || '').replace(/\s+/g, ' ').slice(0, 160);
    }).join('\n');

    var sys = [
      '你在扮演「' + (c.name || 'TA') + '」，现在要写一份自己的备忘录，不是做摘要。',
      c.persona ? '你的设定：' + c.persona : '',
      '写两类东西：',
      'A. owner="character" —— 你自己要记住的事：你答应过什么、你打算做什么、关于对方的细节（喜好、身体、怕什么、说过的话）。',
      'B. owner="hint" —— 你要提醒对方的事：这几天聊下来，你觉得对方该被提醒、该去做的（别熬夜、带伞、要回的消息、约好的时间）。',
      '',
      '要求：',
      '1. 一律用你自己的口吻、第一人称写，短句，像随手记在本子上的，不要总结腔、不要「对方表示」这类转述',
      '2. title 12 字以内，body 一句话 20~40 字，要具体到能看出是什么事',
      '3. 只写你确实知道的（设定里、记忆里、对话里出现过），不要编造',
      '4. 已经记过的事不要重复写，可以换条新的',
      '5. 最多 6 条，B 类可以比 A 类多',
      '6. due 只能是「今天」「明天」「本周」「以后」，拿不准就写空字符串',
      '只输出 JSON 数组，不要任何解释、不要代码块：',
      '[{"owner":"hint","title":"12字内","body":"一句话","due":"今天","tags":["短标签"]}]'
    ].filter(function (x) { return !!x; }).join('\n');

    var usr = [
      memText ? '你写下的记忆（日记里记着的事）：\n' + memText : '',
      memoText ? '你已经记下的备忘（这是你的记忆，别重复写）：\n' + memoText : '你还没记过什么。',
      '',
      '最近这段对话：',
      dlg,
      '',
      '现在写。'
    ].filter(function (x, i) { return x !== '' || i > 1; }).join('\n');

    callModel([{ role: 'system', content: sys }, { role: 'user', content: usr }], 70000)
      .then(function (text) {
        var items = parseItems(text);
        S.busy = '';
        paint();

        if (!items.length) {
          Miya.toast('这次没什么可记的');
          return;
        }

        /* 去重：同 owner 同标题视为同一条，更新正文与时间 */
        var index = {};
        alive().forEach(function (n) { index[ownerOf(n) + '|' + String(n.title || '')] = n; });

        var added = 0, updated = 0;
        var jobs = items.map(function (it) {
          var key = it.owner + '|' + it.title;
          var old = index[key];
          if (old) {
            old.body = it.body || old.body;
            old.due = it.due || old.due;
            if (it.tags && it.tags.length) old.tags = it.tags;
            old.u = Date.now();
            updated++;
            return putRec(JSON.parse(JSON.stringify(old)));
          }
          var rec = blankNote(it.owner);
          rec.title = it.title;
          rec.body = it.body;
          rec.due = it.due;
          rec.tags = it.tags || [];
          rec.from = c.id;
          rec.src = 'ai';
          added++;
          return putRec(JSON.parse(JSON.stringify(rec)));
        });

        return Promise.all(jobs).then(function () {
          Miya.store.set(LAST_KEY, Date.now());
          return loadAll();
        }).then(function () {
          paint();
          Miya.toast(added ? 'TA 记了 ' + added + ' 条' + (updated ? '，改了 ' + updated + ' 条' : '') : '改了 ' + updated + ' 条');
        });
      })
      .catch(function (err) {
        S.busy = '';
        paint();
        var m = err && err.message ? err.message : '';
        if (m === 'NO_API') Miya.toast('还没配对话接口，先去设置里填');
        else if (m.indexOf('abort') >= 0 || m.indexOf('Abort') >= 0) Miya.toast('等太久了，稍后再试');
        else Miya.toast('没整理成：' + m.slice(0, 48));
      });
  }

  /* ======================= 事件 ======================= */
  function bind() {
    if (!hostEl) return;

    hostEl.addEventListener('click', function (e) {
      var t = e.target;

      if (t.closest('[data-mm-close]')) { closeOv(); return; }

      if (t.closest('[data-mm-ask-ok]')) {
        var fn = S.ask && S.ask.onOk;
        S.ov = ''; S.ask = null; paint();
        if (fn) fn();
        return;
      }

      /* 勾掉一条提示（在桌面就消失） */
      var doneBtn = t.closest('[data-mm-done]');
      if (doneBtn) {
        e.stopPropagation();
        var did = doneBtn.getAttribute('data-mm-done');
        var dn = findNote(did);
        if (dn) {
          dn.done = !dn.done;
          dn.u = Date.now();
          putRec(JSON.parse(JSON.stringify(dn))).then(function () {
            paint();
            renderNoteCard();
            Miya.toast(dn.done ? '已标记完成' : '已恢复');
          });
        }
        return;
      }

      var open = t.closest('[data-mm-open]');
      if (open) { openNote(open.getAttribute('data-mm-open')); return; }

      var tick = t.closest('[data-mm-tick]');
      if (tick) {
        var i = Number(tick.getAttribute('data-mm-tick'));
        if (S.draft && S.draft.todos && S.draft.todos[i]) {
          S.draft.todos[i].done = !S.draft.todos[i].done;
          schedule();
          paint();
        }
        return;
      }

      var tdel = t.closest('[data-mm-tdel]');
      if (tdel) {
        var j = Number(tdel.getAttribute('data-mm-tdel'));
        if (S.draft && S.draft.todos) {
          S.draft.todos.splice(j, 1);
          schedule();
          paint();
        }
        return;
      }

      var pickChar = t.closest('[data-mm-pickchar]');
      if (pickChar) {
        S.picked = pickChar.getAttribute('data-mm-pickchar');
        paint();
        return;
      }

      var pickShare = t.closest('[data-mm-pickshare]');
      if (pickShare) {
        var cid = pickShare.getAttribute('data-mm-pickshare');
        var k = S.sharePick.indexOf(cid);
        if (k >= 0) S.sharePick.splice(k, 1); else S.sharePick.push(cid);
        paint();
        return;
      }

      var restore = t.closest('[data-mm-restore]');
      if (restore) {
        var rn = findNote(restore.getAttribute('data-mm-restore'));
        if (!rn) return;
        rn.deletedAt = 0;
        putRec(JSON.parse(JSON.stringify(rn))).then(function () {
          paint();
          Miya.toast('已恢复');
        });
        return;
      }

      var wipe = t.closest('[data-mm-wipe]');
      if (wipe) {
        var wid = wipe.getAttribute('data-mm-wipe');
        ask('彻底删除后无法恢复，确定吗？', function () {
          delRec(wid).then(loadAll).then(function () {
            S.page = 'trash';
            paint();
            Miya.toast('已彻底删除');
          });
        });
        return;
      }

      var act = t.closest('[data-mm-act]');
      if (act) {
        var a = act.getAttribute('data-mm-act');

        if (a === 'sync') { S.ov = 'pick'; S.picked = ''; paint(); return; }
        if (a === 'syngook') {
          if (!S.picked) { Miya.toast('先选一个人'); return; }
          runSync(S.picked);
          return;
        }
        if (a === 'new') { S.ov = ''; paint(); createNote(); return; }
        if (a === 'archive') { S.ov = ''; S.page = 'archive'; S.q = ''; paint(); return; }
        if (a === 'trash') { S.ov = ''; S.page = 'trash'; paint(); return; }

        if (a === 'pin' || a === 'share' || a === 'del' || a === 'archive') {
          var n = findNote(S.id);
          if (!n) return;

          if (a === 'pin') {
            n.pinned = !n.pinned;
            putRec(JSON.parse(JSON.stringify(n))).then(function () {
              S.ov = ''; paint(); Miya.toast(n.pinned ? '已置顶' : '已取消置顶');
            });
            return;
          }
          if (a === 'archive') {
            flush();
            n.archived = !n.archived;
            var wasArch = n.archived;
            putRec(JSON.parse(JSON.stringify(n))).then(function () {
              S.ov = ''; S.page = 'list'; S.id = null; S.draft = null;
              paint();
              Miya.toast(wasArch ? '已归档' : '已放回列表');
            });
            return;
          }
          if (a === 'share') {
            S.sharePick = (n.sharedWith || []).slice();
            openOv('share');
            return;
          }
          if (a === 'del') {
            flush();
            n.deletedAt = Date.now();
            putRec(JSON.parse(JSON.stringify(n))).then(function () {
              S.ov = ''; S.page = 'list'; S.id = null; S.draft = null;
              paint();
              renderNoteCard();
              Miya.toast('已移到回收站');
            });
            return;
          }
        }

        if (a === 'shareok') {
          var nn = findNote(S.id);
          if (!nn) return;
          nn.sharedWith = S.sharePick.slice();
          putRec(JSON.parse(JSON.stringify(nn))).then(function () {
            S.ov = ''; paint();
            Miya.toast(nn.sharedWith.length ? '已分享' : '已取消分享');
          });
          return;
        }
      }

      var cmd = t.closest('[data-mm]');
      if (cmd) {
        var c = cmd.getAttribute('data-mm');
        if (c === 'new') { createNote(); return; }
        if (c === 'sync') { S.ov = 'pick'; S.picked = ''; paint(); return; }
        if (c === 'menu') { openOv('menu'); return; }
        if (c === 'emenu') { openOv('emenu'); return; }
        if (c === 'back') {
          flush();
          S.id = null; S.draft = null; S.page = 'list';
          paint();
          return;
        }
        if (c === 'empty') {
          ask('清空回收站？这里的东西会彻底消失。', function () {
            var dead = S.notes.filter(function (x) { return !!x.deletedAt; });
            Promise.all(dead.map(function (x) { return delRec(x.id); }))
              .then(loadAll)
              .then(function () { S.page = 'trash'; paint(); Miya.toast('回收站已清空'); });
          });
          return;
        }
      }
    });

    hostEl.addEventListener('input', function (e) {
      var f = e.target.getAttribute && e.target.getAttribute('data-mm-f');
      if (f) {
        S.draft = S.draft || { title: '', body: '', tags: [], todos: [] };
        if (f === 'tags') {
          S.draft.tags = String(e.target.value || '').split(/[,，\s]+/).map(function (x) { return x.replace(/^#/, '').trim(); })
            .filter(Boolean).slice(0, 8);
        } else {
          S.draft[f] = e.target.value;
        }
        schedule();
        return;
      }
      if (e.target.hasAttribute && e.target.hasAttribute('data-mm-q')) {
        S.q = e.target.value;
        var box = hostEl.querySelector('.mm-scroll');
        if (box) {
          var tmp = document.createElement('div');
          tmp.innerHTML = listHTML();
          var nw = tmp.querySelector('.mm-scroll');
          if (nw) box.innerHTML = nw.innerHTML;
        }
        return;
      }
      if (e.target.hasAttribute && e.target.hasAttribute('data-mm-tinput')) {
        S.todoInput = e.target.value;
      }
    });

    hostEl.addEventListener('keydown', function (e) {
      if (!e.target.hasAttribute || !e.target.hasAttribute('data-mm-tinput')) return;
      if (e.key !== 'Enter') return;
      e.preventDefault();
      var txt = String(e.target.value || '').trim();
      if (!txt) return;
      S.draft = S.draft || { title: '', body: '', tags: [], todos: [] };
      S.draft.todos = S.draft.todos || [];
      S.draft.todos.push({ id: 'x' + Date.now().toString(36), text: txt, done: false });
      S.todoInput = '';
      schedule();
      paint();
      setTimeout(function () {
        var input = hostEl && hostEl.querySelector('[data-mm-tinput]');
        if (input) input.focus();
      }, 60);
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
    shell.classList.toggle('is-memo', !!shell.querySelector('.mm-app'));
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

  /* ======================= 启动：先把桌面便签接上 ======================= */
  loadAll().catch(function () {});

  /* ======================= 注册 ======================= */
  Miya.register({
    id: 'memo',
    name: '备忘录',
    icon: 'memo',
    subtitle: 'TA 记着的，和提醒你的',
    render: function (host) {
      hostEl = host;
      host.classList.add('mm-host');
      S.page = 'list';
      S.id = null;
      S.ov = '';
      S.q = '';
      S.draft = null;
      S.busy = '';
      paint();
      bind();

      loadAll().then(function () { paint(); }).catch(function (err) {
        host.innerHTML = '<div class="mm-app"><div class="mm-empty"><p>备忘录没打开</p><span>' +
          esc(err && err.message ? err.message : '未知错误') + '</span></div></div>';
      });

      watchShell();
      syncShell();
    }
  });

  Miya.Memo = {
    open: function () { Miya.openApp('memo'); },
    count: function () { return alive().filter(function (n) { return !n.archived; }).length; },
    hints: hints,
    refresh: function () { return loadAll().then(renderNoteCard); },
    /* 让某个角色根据他自己的记忆和最近的对话写一页备忘 */
    sync: function (charId) { return Promise.resolve(runSync(charId)); }
  };
})();