/* =========================================================================
 * js/calendar.js — 日历
 *
 * 两层，和参考实现对齐但按 iOS 的实际情况落地：
 *   1. 小手机自己的日程本 —— 本文件全部逻辑。我和每个角色各一本，按周存。
 *   2. 系统日历 —— iOS 上网页没有读写权限，只能导出 .ics 让用户自己导进去。
 *      没有 AndroidShell 那套原生桥，所以「读真实日程」这件事在 iOS 上做不了。
 *
 * 存储：miya.calendar.plans.v1 / miya.calendar.config.v1
 *   plans = { 'user:me': { '2026-12-01': { items: [...] } }, 'character:c1': {...} }
 *   item  = { id, date, start, end, title, place, source, ts }
 *
 * AI 生成只对角色开放，走 Miya.askAI + Miya.World.buildMessages，
 * 顺带把 chat.js 里存的长期记忆拼进上下文。
 * ========================================================================= */
(function () {
  'use strict';

  var Miya = window.Miya;
  if (!Miya || !Miya.register) return;

  var esc = Miya.esc || function (s) { return String(s == null ? '' : s); };
  var pad = Miya.pad || function (n) { return String(n).padStart(2, '0'); };
  var WD = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  /* 名字跟着「设置 → 我的身份」走，别在这里写死 */
  function meName() {
    return (Miya && Miya.Identity) ? Miya.Identity.name() : '(^_^)';
  }

  /* ======================= 图标 ======================= */
  function svg(d, w) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (w || 1.6) +
      '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
  }
  var IC = {
    back: svg('<path d="M15 5 8 12l7 7"/>', 1.9),
    left: svg('<path d="M14.6 6.2 8.8 12l5.8 5.8"/>', 1.7),
    right: svg('<path d="M9.4 6.2 15.2 12l-5.8 5.8"/>', 1.7),
    plus: svg('<path d="M12 5.2v13.6M5.2 12h13.6"/>', 1.9),
    close: svg('<path d="M6 6l12 12M18 6 6 18"/>', 1.8),
    spark: svg('<path d="M12 3.8l1.8 5.1 5.1 1.8-5.1 1.8L12 17.6l-1.8-5.1-5.1-1.8 5.1-1.8z"/>'),
    clock: svg('<circle cx="12" cy="12" r="7.6"/><path d="M12 8.2V12l2.8 1.8"/>'),
    pin: svg('<path d="M12 20.4s5.4-4.8 5.4-8.6A5.4 5.4 0 0 0 6.6 11.8c0 3.8 5.4 8.6 5.4 8.6z"/><circle cx="12" cy="11.6" r="1.9"/>'),
    trash: svg('<path d="M4.8 6.8h14.4"/><path d="M9.4 6.8V5a1.2 1.2 0 0 1 1.2-1.2h2.8A1.2 1.2 0 0 1 14.6 5v1.8"/><path d="M6.8 6.8 7.6 19a1.6 1.6 0 0 0 1.6 1.5h5.6a1.6 1.6 0 0 0 1.6-1.5l.8-12.2"/>'),
    more: svg('<path d="M4.6 7.4h14.8M4.6 12h14.8M4.6 16.6h14.8"/>', 1.7),
    down: svg('<path d="M12 4.6v11.2"/><path d="M7.6 11.6 12 16l4.4-4.4"/><path d="M5 19.4h14"/>', 1.7)
  };

  /* ======================= 日期与时间 ======================= */
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parseYmd(s) {
    var a = String(s || '').split('-');
    return new Date(Number(a[0]) || 1970, (Number(a[1]) || 1) - 1, Number(a[2]) || 1);
  }
  function addDays(s, n) {
    var d = parseYmd(s);
    d.setDate(d.getDate() + n);
    return ymd(d);
  }
  function mondayOf(s) {
    var d = parseYmd(s);
    var w = (d.getDay() + 6) % 7;
    d.setDate(d.getDate() - w);
    return ymd(d);
  }
  function wdName(s) { return WD[parseYmd(s).getDay()]; }
  function toMin(t) {
    var a = String(t || '').split(':');
    return (Number(a[0]) || 0) * 60 + (Number(a[1]) || 0);
  }
  function hhmmOf(t) { return String(t || '').slice(0, 5); }
  function nowStr() {
    var d = new Date();
    return pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function todayStr() { return ymd(new Date()); }
  function isTime(v) { return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v || '')); }
  function isDate(v) { return /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')); }

  /* 月历网格：6 行 × 7 列，从周一开始 */
  function monthMatrix(y, m) {
    var first = new Date(y, m, 1);
    var start = new Date(y, m, 1 - ((first.getDay() + 6) % 7));
    var cells = [];
    for (var i = 0; i < 42; i++) {
      var d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      cells.push({ date: ymd(d), day: d.getDate(), out: d.getMonth() !== m });
    }
    /* 最后一行整行都不属于本月就砍掉 */
    if (cells[41].out && cells[34].out) cells = cells.slice(0, 35);
    return cells;
  }

  /* ======================= 存储 ======================= */
  var PLANS_KEY = 'calendar.plans.v1';
  var CFG_KEY = 'calendar.config.v1';
  var PLANS = {};
  var CFG = { daysPerPage: 3, autoGenerate: false };

  function loadAll() {
    var p = Miya.store.get(PLANS_KEY, null);
    PLANS = (p && typeof p === 'object' && !Array.isArray(p)) ? p : {};
    var c = Miya.store.get(CFG_KEY, null);
    CFG = Object.assign({ daysPerPage: 3, autoGenerate: false }, (c && typeof c === 'object') ? c : {});
  }
  function savePlans() { Miya.store.set(PLANS_KEY, PLANS); }
  function saveCfg() { Miya.store.set(CFG_KEY, CFG); }

  function ownerPlans(owner) {
    if (!PLANS[owner] || typeof PLANS[owner] !== 'object') PLANS[owner] = {};
    return PLANS[owner];
  }
  function weekItems(owner, ws) {
    var o = PLANS[owner];
    return (o && o[ws] && Array.isArray(o[ws].items)) ? o[ws].items : [];
  }
  function setWeekItems(owner, ws, items) {
    ownerPlans(owner)[ws] = { items: items, ts: Date.now() };
  }

  function byTime(a, b) {
    return (toMin(a.start) - toMin(b.start)) || String(a.title || '').localeCompare(String(b.title || ''));
  }
  function itemsOn(owner, date) {
    return weekItems(owner, mondayOf(date))
      .filter(function (it) { return it && it.date === date; })
      .sort(byTime);
  }
  function monthIndex(owner, y, m) {
    var idx = {};
    var o = PLANS[owner] || {};
    Object.keys(o).forEach(function (ws) {
      var items = (o[ws] && Array.isArray(o[ws].items)) ? o[ws].items : [];
      items.forEach(function (it) {
        if (!it || !isDate(it.date)) return;
        var d = parseYmd(it.date);
        if (d.getFullYear() !== y || d.getMonth() !== m) return;
        if (!idx[it.date]) idx[it.date] = [];
        idx[it.date].push(it);
      });
    });
    return idx;
  }

  function newId() { return 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5); }

  function upsertItem(owner, item) {
    var ws = mondayOf(item.date);
    var items = weekItems(owner, ws).slice();
    var hit = -1;
    for (var i = 0; i < items.length; i++) if (items[i].id === item.id) { hit = i; break; }
    if (hit >= 0) items[hit] = item; else items.push(item);
    items.sort(byTime);
    setWeekItems(owner, ws, items);
    savePlans();
  }

  function removeItem(owner, id) {
    var o = ownerPlans(owner);
    Object.keys(o).forEach(function (ws) {
      var items = (o[ws] && Array.isArray(o[ws].items)) ? o[ws].items : [];
      var keep = items.filter(function (x) { return x && x.id !== id; });
      if (keep.length !== items.length) o[ws].items = keep;
    });
    savePlans();
  }

  function clearGenerated(owner, ws) {
    var items = weekItems(owner, ws);
    var dropped = items.filter(function (x) { return x && x.source === 'generated'; });
    setWeekItems(owner, ws, items.filter(function (x) { return x && x.source !== 'generated'; }));
    savePlans();
    return dropped;
  }

  /* ======================= 主人 ======================= */
  function ownerOptions() {
    var list = [{ key: 'user:me', name: '我' }];
    try {
      (Miya.ChatPeek ? Miya.ChatPeek.list() : []).forEach(function (c) {
        if (c && c.id) list.push({ key: 'character:' + c.id, name: c.name || '未命名' });
      });
    } catch (e) { /* 聊天模块没起来也不影响自己那本 */ }
    return list;
  }
  function ownerName(key) {
    var arr = ownerOptions();
    for (var i = 0; i < arr.length; i++) if (arr[i].key === key) return arr[i].name;
    return '我';
  }
  function charIdOf(owner) {
    return owner.indexOf('character:') === 0 ? owner.slice(10) : '';
  }

  /* ======================= 状态 ======================= */
  var S = {
    page: 'home',      /* home | day | edit */
    owner: 'user:me',
    y: 0,
    m: 0,
    day: '',
    draft: null,
    busy: '',
    editFrom: 'home',
    sheet: ''          /* 浮层：more */
  };
  var hostEl = null;
  var autoTried = {};

  /* ======================= 片段 ======================= */
  function itemsFmt(it) {
    return hhmmOf(it.start) + ' – ' + hhmmOf(it.end);
  }

  function chipHTML(o) {
    var on = o.key === S.owner;
    return '<button class="cal-chip' + (on ? ' is-on' : '') + '" type="button" data-owner="' + esc(o.key) + '">' +
      esc(o.name) + '</button>';
  }

  function rowHTML(it, day) {
    var anniv = it.kind === 'anniv';
    var tag = anniv
      ? '<em class="cal-ai is-anniv">' + (it.show === false ? '纪念日 · 不上主屏' : '纪念日') + '</em>'
      : (it.source === 'generated' ? '<em class="cal-ai">TA 排的</em>' : '');
    return [
      '<button class="cal-row' + (anniv ? ' is-anniv' : '') + '" type="button" data-edit="' + esc(it.id) + '" data-day="' + esc(day) + '">',
      '  <span class="cal-row-time">' + (anniv
        ? '<b>纪念</b><i>全天</i>'
        : '<b>' + esc(hhmmOf(it.start)) + '</b><i>' + esc(hhmmOf(it.end)) + '</i>') + '</span>',
      '  <span class="cal-row-main">',
      '    <span class="cal-row-title">' + esc(it.title || '未命名') + tag + '</span>',
      it.place ? '    <span class="cal-row-sub">' + IC.pin + esc(it.place) + '</span>' : '',
      '  </span>',
      '</button>'
    ].join('');
  }

  /* 两件事之间的空档，避免一天只有两条时整页空掉 */
  function gapHTML(minutes) {
    var h = Math.floor(minutes / 60);
    var m = minutes % 60;
    var t = (h ? h + ' 小时' : '') + (m ? m + ' 分' : '');
    return '<div class=\"cal-gap\"><i></i><span>空 ' + t + '</span></div>';
  }

  function emptyHint(text, sub) {
    return '<div class="cal-empty"><span>' + esc(text) + '</span>' + (sub ? '<i>' + esc(sub) + '</i>' : '') + '</div>';
  }

  /* ======================= 首页 ======================= */
  function homeHTML() {
    var today = todayStr();
    var idx = monthIndex(S.owner, S.y, S.m);
    var cells = monthMatrix(S.y, S.m).map(function (c) {
      var has = idx[c.date] && idx[c.date].length;
      return '<button class="cal-cell' + (c.out ? ' is-out' : '') + (c.date === today ? ' is-today' : '') +
        (has ? ' has' : '') + '" type="button" data-jump="' + c.date + '">' +
        '<b>' + c.day + '</b>' +
        '<span class="cal-dots">' + (has ? '<i></i>'.repeat(Math.min(3, has)) : '') + '</span>' +
        '</button>';
    }).join('');

    var week = [];
    for (var i = 0; i < 7; i++) {
      var d = addDays(today, i);
      var its = itemsOn(S.owner, d);
      week.push([
        '<div class="cal-dayblock">',
        '  <div class="cal-dayhead"><b>' + (i === 0 ? '今天' : i === 1 ? '明天' : wdName(d)) + '</b>' +
        '<span>' + (parseYmd(d).getMonth() + 1) + ' 月 ' + parseYmd(d).getDate() + ' 日</span></div>',
        its.length
          ? its.map(function (it) { return rowHTML(it, d); }).join('')
          : '<div class="cal-dayempty">没有安排</div>',
        '</div>'
      ].join(''));
    }

    var isChar = !!charIdOf(S.owner);
    var o = ownerOptions();
    var multi = o.length > 1;

    return [
      '<div class="cal-app">',
      '  <div class="cal-scroll">',
      '    <div class="cal-hero">',
      '      <h1>今天</h1>',
      '      <p>' + (parseYmd(today).getMonth() + 1) + ' 月 ' + parseYmd(today).getDate() + ' 日 ' +
        wdName(today) + ' · ' + (itemsOn(S.owner, today).length ? itemsOn(S.owner, today).length + ' 件事' : '没有安排') + '</p>',
      '    </div>',

      multi ? '    <div class="cal-owners">' + o.map(chipHTML).join('') + '</div>' : '',

      '    <div class="cal-card">',
      '      <div class="cal-mhead">',
      '        <button class="cal-mbtn" type="button" data-mv="-1" aria-label="上个月">' + IC.left + '</button>',
      '        <button class="cal-mtitle" type="button" data-mv="0">' + S.y + ' 年 ' + (S.m + 1) + ' 月</button>',
      '        <button class="cal-mbtn" type="button" data-mv="1" aria-label="下个月">' + IC.right + '</button>',
      '      </div>',
      '      <div class="cal-weekrow">' + ['一', '二', '三', '四', '五', '六', '日'].map(function (w) {
        return '<span>' + w + '</span>';
      }).join('') + '</div>',
      '      <div class="cal-mgrid">' + cells + '</div>',
      '    </div>',

      isChar ? [
        '    <button class="cal-ai-btn" type="button" data-act="gen">',
        IC.spark,
        '      <span><b>让' + esc(ownerName(S.owner)) + '自己排这一周</b><i>按人设和你们的约定来，重排会保留你手动加的</i></span>',
        '    </button>'
      ].join('') : '',

      '    <div class="cal-sec"><span>接下来七天</span></div>',
      '    <div class="cal-week">' + week.join('') + '</div>',
      '  </div>',
      '  <button class="cal-fab" type="button" data-act="new" aria-label="新增日程">' + IC.plus + '</button>',
      '</div>'
    ].join('');
  }

  /* ======================= 某一天 ======================= */
  function dayHTML() {
    var d = S.day;
    var its = itemsOn(S.owner, d);
    var dd = parseYmd(d);
    return [
      '<div class="cal-app is-page">',
      '  <header class="cal-nav">',
      '    <button class="cal-nav-btn" type="button" data-back aria-label="返回">' + IC.back + '</button>',
      '    <div class="cal-nav-mid"><b>' + (dd.getMonth() + 1) + ' 月 ' + dd.getDate() + ' 日</b>' +
      '<span>' + wdName(d) + ' · ' + esc(ownerName(S.owner)) + '</span></div>',
      '  </header>',
      '  <div class="cal-body">',
      its.length ? timelineHTML(its, d) : emptyHint('这一天空着', '想加点什么就直接写'),
      '    <button class="cal-addmore" type="button" data-act="new-day">' + IC.plus + '再加一条</button>',
      '  </div>',
      '</div>'
    ].join('');
  }

  function timelineHTML(its, d) {
    var out = [];
    var prev = 7 * 60;
    var END = 23 * 60;
    its.forEach(function (it) {
      var s = toMin(it.start);
      if (s - prev >= 120) out.push(gapHTML(s - prev));
      out.push(rowHTML(it, d));
      prev = Math.max(prev, toMin(it.end));
    });
    if (END - prev >= 120) out.push(gapHTML(END - prev));
    return '    <div class=\"cal-tl\">' + out.join('') + '</div>';
  }

  /* ======================= 编辑 ======================= */
  function editHTML() {
    var dft = S.draft || {};
    var isAnniv = dft.kind === 'anniv';
    var title = dft.id ? (isAnniv ? '改纪念日' : '改日程') : (isAnniv ? '新的纪念日' : '新的日程');
    return [
      '<div class="cal-app is-page">',
      '  <header class="cal-nav">',
      '    <button class="cal-nav-btn" type="button" data-back aria-label="返回">' + IC.back + '</button>',
      '    <div class="cal-nav-mid"><b>' + title + '</b>' +
      '<span>' + esc(ownerName(S.owner)) + '</span></div>',
      '    <button class="cal-nav-btn is-text" type="button" data-save>保存</button>',
      '  </header>',
      '  <div class="cal-body">',
      '    <div class="cal-kind">',
      '      <button class="cal-kind-btn' + (isAnniv ? '' : ' is-on') + '" type="button" data-kind="plan">日程</button>',
      '      <button class="cal-kind-btn' + (isAnniv ? ' is-on' : '') + '" type="button" data-kind="anniv">纪念日</button>',
      '    </div>',
      '    <div class="cal-form">',
      '      <label class="cal-field"><span>' + (isAnniv ? '纪念什么' : '做什么') + '</span>' +
      '<input type="text" data-f="title" maxlength="40" placeholder="' + (isAnniv ? '比如 在一起' : '比如 一起看电影') + '" value="' + esc(dft.title || '') + '"></label>',
      '      <label class="cal-field"><span>哪天</span>' +
      '<input type="date" data-f="date" value="' + esc(dft.date || todayStr()) + '"></label>',
      isAnniv
        ? '      <label class="cal-srow cal-srow-inline"><span>显示在主屏幕</span>' +
          '<input type="checkbox" data-f="show"' + (dft.show === false ? '' : ' checked') + '><i class="cal-sw"></i></label>'
        : [
          '      <div class="cal-tworow">',
          '        <label class="cal-field"><span>开始</span>' +
          '<input type="time" data-f="start" value="' + esc(dft.start || '19:00') + '"></label>',
          '        <label class="cal-field"><span>结束</span>' +
          '<input type="time" data-f="end" value="' + esc(dft.end || '20:00') + '"></label>',
          '      </div>',
          '      <label class="cal-field"><span>在哪儿</span>' +
          '<input type="text" data-f="place" maxlength="30" placeholder="可以不填" value="' + esc(dft.place || '') + '"></label>'
        ].join(''),
      '    </div>',
      isAnniv ? '    <p class="cal-hint cal-hint-form">勾上「显示在主屏幕」，主屏幕上那张卡片的「Days Together」就会从这一天开始数。</p>' : '',
      dft.id ? '    <button class="cal-trash" type="button" data-del="' + esc(dft.id) + '">' + IC.trash + '删掉这条</button>' : '',
      '  </div>',
      '</div>'
    ].join('');
  }

  /* ======================= 浮层：更多 ======================= */
  function sheetHTML() {
    var isChar = !!charIdOf(S.owner);
    return [
      '<div class="cal-sheet">',
      '  <div class="cal-sheet-card">',
      '    <div class="cal-sheet-top"><b>日历设置</b>' +
      '<button class="cal-sheet-x" type="button" data-sheet="close" aria-label="关闭">' + IC.close + '</button></div>',
      '    <label class="cal-srow"><span>角色每周自动排</span>' +
      '<input type="checkbox" data-cfg="autoGenerate"' + (CFG.autoGenerate ? ' checked' : '') + '><i class="cal-sw"></i></label>',
      '    <p class="cal-hint">打开后，切到某个角色的日历、这周还是空的，就自动让 TA 排一次，一周只试一次。你自己的日程永远只能手动加。</p>',
      '    <button class="cal-sheet-btn" type="button" data-act="ics">' + IC.down + '导出到系统日历（.ics）</button>',
      '    <p class="cal-hint">iPhone 不允许网页直接读写系统日历，所以这里是导出一个 .ics 文件：下载后在「文件」里点开，就能一次性加进日历。</p>',
      '  </div>',
      '</div>'
    ].join('');
  }

  /* ======================= 绘制 ======================= */
  function paint() {
    if (!hostEl) return;
    hostEl.classList.toggle('is-full', S.page !== 'home');
    var body = S.page === 'day' ? dayHTML() : S.page === 'edit' ? editHTML() : homeHTML();
    hostEl.innerHTML = body +
      (S.sheet ? sheetHTML() : '') +
      (S.busy ? '<div class="cal-busy"><span class="cal-spin"></span><p>' + esc(S.busy) + '</p></div>' : '');
    syncShell();
    syncSub();
  }

  function syncSub() {
    var sub = document.getElementById('app-view-sub');
    if (sub && S.page === 'home') {
      sub.textContent = S.y + ' 年 ' + (S.m + 1) + ' 月';
    }
  }

  function go(page) { S.page = page; paint(); }

  function openEdit(day, id) {
    S.editFrom = S.page === 'day' ? 'day' : 'home';
    var found = null;
    if (id) {
      var arr = itemsOn(S.owner, day);
      for (var i = 0; i < arr.length; i++) if (arr[i].id === id) { found = arr[i]; break; }
    }
    S.draft = found ? Object.assign({}, found) : { date: day || todayStr(), start: '19:00', end: '20:00' };
    go('edit');
  }

  /* ======================= AI：让角色排一周 ======================= */
  function weekListText(ws) {
    var out = [];
    for (var i = 0; i < 7; i++) {
      var d = addDays(ws, i);
      out.push(d + ' ' + wdName(d));
    }
    return out.join('\n');
  }

  function triggerText(ws, name) {
    return [
      '【任务】给「' + name + '」排下面这一周的日程。',
      '只输出日程行，一行一条，不要解释、不要代码块、不要空行。',
      '格式：日期|开始时间|结束时间|地点|事项',
      '',
      '本周日期：',
      weekListText(ws),
      '',
      '要求：',
      '1. 每天最多 5 条，宁缺毋滥；没安排的日子可以不写任何一行。',
      '2. 时间和地点要具体；先看角色人设：如果写的是数字存在、没有身体、住在小手机里，就只写数字居所里的活动（整理相册/日记/日程、读资料、听歌、维护自己的小项目），不写通勤、上班、吃饭、运动、见朋友、卧室；其他角色才按真人日常写。',
      '3. 允许早起、夜跑、加班、通宵，不要卡在 8 点到 23 点之间。',
      '4. 安排之间不许重叠。',
      '5. 至少留一条跟「' + meName() + '」有关的安排（聊天、见面、等 TA 下班都行）。',
      '6. 日期必须是上面列出来的这七天之一。'
    ].join('\n');
  }

  function parseLines(text, ws, ownerNameText) {
    var we = addDays(ws, 6);
    var raw = String(text || '').replace(/```[a-zA-Z]*\n?/g, '').replace(/```/g, '');
    var lines = raw.split(/\r?\n/);
    var out = [];
    lines.forEach(function (line) {
      var s = String(line).trim();
      if (!s) return;
      /* 只去掉真的列表符号，别把 2026-12-05 的年份当编号吃掉 */
      s = s.replace(/^(?:[-*•]\s+|\d{1,2}[.、)]\s*)/, '');
      var seg = s.split('|').map(function (x) { return x.trim(); });
      if (seg.length < 4) return;
      var date = seg[0];
      if (!isDate(date) || date < ws || date > we) return;
      if (!isTime(seg[1]) || !isTime(seg[2])) return;
      if (toMin(seg[2]) <= toMin(seg[1])) return;
      /* 五段是 日期|开始|结束|地点|事项；四段直接当 日期|开始|结束|事项 */
      var four = seg.length === 4;
      var place = four ? '' : (seg[3] === '无' || seg[3] === '-' ? '' : (seg[3] || ''));
      var title = four ? seg[3] : (seg[4] || '');
      if (!title || title === '无') return;
      out.push({
        id: newId(),
        date: date,
        start: seg[1],
        end: seg[2],
        title: String(title).slice(0, 40),
        place: String(place).slice(0, 30),
        source: 'generated',
        ts: Date.now()
      });
    });
    return out;
  }

  function genWeek() {
    var cid = charIdOf(S.owner);
    if (!cid) { Miya.toast('自己的日程得自己排'); return; }
    if (S.busy) return;
    var c = null;
    try { c = Miya.ChatPeek ? Miya.ChatPeek.get(cid) : null; } catch (e) { c = null; }
    if (!c) { Miya.toast('找不到这个人'); return; }

    var ws = mondayOf(todayStr());
    S.busy = '在排这一周…';
    paint();

    var messages;
    try {
      var history = Miya.ChatPeek ? Miya.ChatPeek.history(cid, 12) : [];
      messages = (Miya.World && Miya.World.buildMessages)
        ? Miya.World.buildMessages(c, history, meName())
        : [{ role: 'system', content: '你正在扮演「' + (c.name || '一个人') + '」。' }];
      if (c.memo && c.memo.text && messages[0] && messages[0].role === 'system') {
        messages[0] = {
          role: 'system',
          content: messages[0].content + '\n\n【长期记忆】\n' + c.memo.text
        };
      }
    } catch (e) {
      messages = [{ role: 'system', content: '你正在扮演「' + (c.name || '一个人') + '」。' }];
    }
    messages.push({ role: 'user', content: triggerText(ws, c.name || 'TA') });

    var sampling = (Miya.World && Miya.World.sampling) ? Miya.World.sampling() : null;
    var opts = Object.assign({ maxTokens: 1200 }, sampling || {});

    Miya.askAI(messages, opts).then(function (r) {
      S.busy = '';
      if (!r || !r.reply) {
        paint();
        Miya.toast(!r ? '接口没通' : r.error === 'timeout' ? '想太久了，再试一次' : '没排出来');
        return;
      }
      var items = parseLines(r.reply, ws, c.name);
      if (!items.length) {
        paint();
        Miya.toast('这次没按格式回，再试一次');
        return;
      }
      clearGenerated(S.owner, ws);
      var manual = weekItems(S.owner, ws).slice();
      /* 同一时间、同名的手动项不重复塞 */
      items.forEach(function (it) {
        var dup = manual.some(function (m) {
          return m && m.date === it.date && m.start === it.start && m.title === it.title;
        });
        if (!dup) manual.push(it);
      });
      manual.sort(byTime);
      setWeekItems(S.owner, ws, manual);
      savePlans();
      paint();
      Miya.toast('排好了 ' + items.length + ' 条');
    }).catch(function () {
      S.busy = '';
      paint();
      Miya.toast('排的时候出错了');
    });
  }

  /* ======================= 导出 .ics ======================= */
  function icsEscape(s) {
    return String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  }
  function icsStamp(d) {
    return d.getUTCFullYear() + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate()) + 'T' +
      pad(d.getUTCHours()) + pad(d.getUTCMinutes()) + pad(d.getUTCSeconds()) + 'Z';
  }
  function icsFold(line) {
    if (line.length <= 72) return line;
    var out = [line.slice(0, 72)];
    var rest = line.slice(72);
    while (rest.length) {
      out.push(' ' + rest.slice(0, 71));
      rest = rest.slice(71);
    }
    return out.join('\r\n');
  }

  function exportIcs() {
    var owner = S.owner;
    var y = S.y, m = S.m;
    var idx = monthIndex(owner, y, m);
    var all = [];
    Object.keys(idx).forEach(function (d) { all = all.concat(idx[d]); });
    if (!all.length) { Miya.toast('这个月还没有安排'); return; }

    var lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//XiaoShouJi//Calendar//CN',
      'CALSCALE:GREGORIAN',
      'X-WR-CALNAME:' + icsEscape(ownerName(owner) + ' · ' + y + '年' + (m + 1) + '月')
    ];
    all.sort(function (a, b) { return (a.date + a.start).localeCompare(b.date + b.start); });
    all.forEach(function (it) {
      var dt = String(it.date).replace(/-/g, '');
      lines.push('BEGIN:VEVENT');
      lines.push('UID:' + it.id + '@xiaoshouji');
      lines.push('DTSTAMP:' + icsStamp(new Date()));
      lines.push('DTSTART:' + dt + 'T' + String(it.start).replace(':', '') + '00');
      lines.push('DTEND:' + dt + 'T' + String(it.end).replace(':', '') + '00');
      lines.push('SUMMARY:' + icsEscape(it.title || '日程'));
      if (it.place) lines.push('LOCATION:' + icsEscape(it.place));
      lines.push('DESCRIPTION:' + icsEscape('来自小手机 · ' + ownerName(owner) + '的日程'));
      lines.push('END:VEVENT');
    });
    lines.push('END:VCALENDAR');

    var text = lines.map(icsFold).join('\r\n');
    var blob = new Blob([text], { type: 'text/calendar;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = '日历-' + ownerName(owner) + '-' + y + pad(m + 1) + '.ics';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 3000);
    Miya.toast('导出了 ' + all.length + ' 条，去「文件」里点开就能加进日历');
  }

  /* ======================= 交互 ======================= */
  function onSave() {
    var get = function (k) {
      var el = hostEl.querySelector('[data-f="' + k + '"]');
      return el ? String(el.value || '').trim() : '';
    };
    var dft = S.draft || {};
    var kind = dft.kind === 'anniv' ? 'anniv' : 'plan';
    var title = get('title');
    var date = get('date');

    if (!title) { Miya.toast(kind === 'anniv' ? '写一下纪念什么' : '写一下要做什么'); return; }
    if (!isDate(date)) { Miya.toast('日期不对'); return; }

    var item;
    if (kind === 'anniv') {
      var showEl = hostEl.querySelector('[data-f="show"]');
      item = {
        id: dft.id || newId(),
        date: date,
        start: '00:00',
        end: '23:59',
        title: title.slice(0, 40),
        place: '',
        kind: 'anniv',
        show: !!(showEl && showEl.checked),
        source: 'manual',
        ts: Date.now()
      };
    } else {
      var start = get('start');
      var end = get('end');
      if (!isTime(start) || !isTime(end)) { Miya.toast('时间得是 HH:MM'); return; }
      if (toMin(end) <= toMin(start)) { Miya.toast('结束要晚于开始'); return; }
      item = {
        id: dft.id || newId(),
        date: date,
        start: start,
        end: end,
        title: title.slice(0, 40),
        place: get('place').slice(0, 30),
        source: dft.source === 'generated' ? 'generated' : 'manual',
        ts: Date.now()
      };
    }

    upsertItem(S.owner, item);
    S.draft = null;
    S.day = date;
    var dd = parseYmd(date);
    S.y = dd.getFullYear();
    S.m = dd.getMonth();
    S.page = 'day';
    paint();
    if (kind === 'anniv') {
      try { window.dispatchEvent(new Event('miya:anniv-updated')); } catch (e) { /* 老浏览器不管 */ }
    }
    Miya.toast(kind === 'anniv' ? '纪念日存好了' : '存好了');
  }

  function onDel(id) {
    removeItem(S.owner, id);
    S.draft = null;
    S.page = 'day';
    paint();
    Miya.toast('删掉了');
  }

  function bind() {
    hostEl.addEventListener('click', function (e) {
      var t = e.target;
      var el;

      if ((el = t.closest('[data-owner]'))) {
        S.owner = el.getAttribute('data-owner');
        S.page = 'home';
        paint();
        maybeAuto();
        return;
      }
      if ((el = t.closest('[data-mv]'))) {
        var step = Number(el.getAttribute('data-mv'));
        if (step === 0) {
          var n = new Date();
          S.y = n.getFullYear(); S.m = n.getMonth();
        } else {
          S.m += step;
          if (S.m > 11) { S.m = 0; S.y++; }
          if (S.m < 0) { S.m = 11; S.y--; }
        }
        paint();
        return;
      }
      if ((el = t.closest('[data-jump]'))) {
        S.day = el.getAttribute('data-jump');
        go('day');
        return;
      }
      if ((el = t.closest('[data-back]'))) {
        if (S.page === 'edit') {
          S.draft = null;
          S.page = S.editFrom || 'home';
          paint();
          return;
        }
        S.page = 'home';
        paint();
        return;
      }
      if ((el = t.closest('[data-edit]'))) {
        openEdit(el.getAttribute('data-day'), el.getAttribute('data-edit'));
        return;
      }
      if ((el = t.closest('[data-save]'))) { onSave(); return; }
      if ((el = t.closest('[data-kind]'))) {
        var kind = el.getAttribute('data-kind') === 'anniv' ? 'anniv' : 'plan';
        var cur = Object.assign({}, S.draft || {});
        /* 先收一遍手上已经填的，切类型的时候别把输入清空 */
        ['title', 'date', 'start', 'end', 'place'].forEach(function (k) {
          var f = hostEl.querySelector('[data-f="' + k + '"]');
          if (f) cur[k] = String(f.value || '').trim();
        });
        var sw = hostEl.querySelector('[data-f="show"]');
        if (sw) cur.show = !!sw.checked;
        if ((cur.kind === 'anniv' ? 'anniv' : 'plan') !== kind) {
          cur.kind = kind;
          S.draft = cur;
          paint();
        }
        return;
      }
      if ((el = t.closest('[data-del]'))) { onDel(el.getAttribute('data-del')); return; }

      if ((el = t.closest('[data-sheet]'))) {
        S.sheet = '';
        paint();
        return;
      }
      if ((el = t.closest('[data-act]'))) {
        var act = el.getAttribute('data-act');
        if (act === 'new') {
          openEdit(todayStr(), null);
          return;
        }
        if (act === 'new-day') { openEdit(S.day, null); return; }
        if (act === 'gen') { genWeek(); return; }
        if (act === 'ics') { exportIcs(); return; }
        return;
      }
    });

    hostEl.addEventListener('change', function (e) {
      var el = e.target.closest('[data-cfg]');
      if (!el) return;
      var k = el.getAttribute('data-cfg');
      CFG[k] = !!el.checked;
      saveCfg();
      Miya.toast(CFG[k] ? '开着，进角色的日历会自动排' : '已经关掉');
      if (CFG[k]) maybeAuto();
    });
  }

  /* 角色 + 自动排 + 本周为空 + 本周没试过 → 排一次 */
  function maybeAuto() {
    if (!CFG.autoGenerate) return;
    var cid = charIdOf(S.owner);
    if (!cid) return;
    var ws = mondayOf(todayStr());
    if (weekItems(S.owner, ws).length) return;
    var tag = S.owner + '@' + ws;
    if (autoTried[tag]) return;
    autoTried[tag] = true;
    genWeek();
  }

  /* ======================= 外壳 ======================= */
  function syncShell() {
    var shell = document.getElementById('app-view-container');
    if (!shell) return;
    var app = shell.querySelector('.cal-app');
    /* 已经离开日历页就别再碰外壳的 class，免得把别的 App 的全屏状态抹掉 */
    if (!app) return;
    var host = app.parentElement;
    var full = !!host && host.classList.contains('is-full');
    shell.classList.toggle('is-full', full);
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
  loadAll();

  Miya.register({
    id: 'calendar',
    name: '日历',
    icon: 'calendar',
    subtitle: '我的日程和 TA 的',
    render: function (host) {
      hostEl = host;
      host.classList.add('cal-host');
      var n = new Date();
      S.page = 'home';
      S.y = n.getFullYear();
      S.m = n.getMonth();
      S.day = todayStr();
      S.draft = null;
      S.busy = '';
      S.sheet = '';
      loadAll();
      /* 上次看的角色被删了，就退回「我」 */
      var keys = ownerOptions().map(function (o) { return o.key; });
      if (keys.indexOf(S.owner) < 0) S.owner = 'user:me';
      bind();
      paint();
      watchShell();

      /* 顶栏右侧：设置浮层 + 让 TA 排一周 */
      var actions = document.getElementById('app-view-actions');
      if (actions) {
        actions.innerHTML = '<button class="cal-top-btn" type="button" data-act="sheet" aria-label="日历设置">' + IC.more + '</button>';
        actions.querySelector('[data-act="sheet"]').addEventListener('click', function () {
          S.sheet = S.sheet ? '' : 'more';
          paint();
        });
      }

      setTimeout(maybeAuto, 400);
    }
  });
})();
