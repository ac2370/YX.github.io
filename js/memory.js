/* =========================================================================
 * js/memory.js — 记忆中枢（纯前端）
 *
 * 只管「取出来、拼成一块」和「往里写」，不负责发请求，也不改聊天链路。
 * 聊天侧只需要调用 Miya.Memory.block(contactId) 拿一段文字，塞进 system。
 *
 * 五个来源：
 *   · 目录      —— 最近的日期 + 每月一行标题，常驻，最便宜
 *   · 近几天日记 —— 3 天，来自 js/diary.js 的 IndexedDB（只取不建）
 *   · 不该忘的   —— 联系人身上的 mem.facts + mem.impression
 *   · 月归档     —— mem.archive['2026-11']
 *   · 行为日志   —— chat.events.v1，最近几条，十几字一条
 *
 * 两条硬规矩：
 *   1. 剧场的日记（kind = 'theater'）只存不读，永远不进聊天上下文
 *   2. 任何一块都有字数上限，整块不超过 760 字
 * ========================================================================= */
(function () {
  'use strict';

  var Miya = window.Miya;
  if (!Miya || !Miya.register) return;

  var EVT_KEY = 'chat.events.v1';
  var DAY = 86400000;

  /* 字数预算（按字符算，中文一个字算一个） */
  var LIM = {
    catChars: 220,     /* 目录 */
    dayChars: 260,     /* 近三天日记 */
    impChars: 110,     /* 印象 */
    factChars: 200,    /* 事实 */
    evtChars: 70,      /* 行为日志 */
    totalChars: 760,   /* 整块 */
    factMax: 8,        /* 最多留几条事实 */
    evtMax: 3,
    evtKeepDays: 7,
    evtKeep: 20
  };

  /* ========================= 小工具 ========================= */
  function pad(n) { return String(n).padStart(2, '0'); }
  function ymd(t) { var d = new Date(t); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function md(t) { var d = new Date(t); return pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function ym(t) { var d = new Date(t); return d.getFullYear() + '-' + pad(d.getMonth() + 1); }
  function daysAgoKey(n) { return ymd(Date.now() - (n || 0) * DAY); }
  function monthLabel(k) {
    var p = String(k || '').split('-');
    return p.length > 1 ? (p[0] + '年' + Number(p[1]) + '月') : String(k || '');
  }
  function clip(s, n) {
    s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    return s.length > n ? s.slice(0, n) + '…' : s;
  }
  function firstLine(body, n) {
    var s = String(body || '')
      .replace(/^>\s?/gm, '')
      .replace(/^[-*]\s*\[[ xX]\]\s*/gm, '')
      .split(/\n+/)
      .map(function (x) { return x.trim(); })
      .filter(Boolean)[0] || '';
    return clip(s, n || 46);
  }

  /* ========================= 联系人身上的 mem ========================= */
  function memOf(c) {
    if (!c) return { impression: '', facts: [], archive: {} };
    if (!c.mem || typeof c.mem !== 'object') c.mem = {};
    var m = c.mem;
    if (typeof m.impression !== 'string') m.impression = '';
    if (!Array.isArray(m.facts)) m.facts = [];
    if (!m.archive || typeof m.archive !== 'object' || Array.isArray(m.archive)) m.archive = {};
    return m;
  }

  function readMem(id) {
    var c = (Miya.ChatPeek && Miya.ChatPeek.get) ? Miya.ChatPeek.get(id) : null;
    return c ? memOf(c) : null;
  }

  function writeMem(id, fn) {
    if (!Miya.ChatPeek || !Miya.ChatPeek.patch) return null;
    return Miya.ChatPeek.patch(id, function (c) { fn(memOf(c)); });
  }

  /* ========================= 日记（只读） ========================= */
  /* 剧场的收场日记只存在日记里，聊天这边一律不读 */
  function isStagePlay(e) {
    if (!e) return false;
    if (e.kind === 'theater') return true;
    return Array.isArray(e.tags) && e.tags.indexOf('剧场') >= 0;
  }

  function diaryAll(id) {
    if (!Miya.Diary || typeof Miya.Diary.memories !== 'function') return [];
    var list = [];
    try { list = Miya.Diary.memories(id, 400) || []; } catch (e) { list = []; }
    return list.filter(function (e) {
      return e && e.t && !isStagePlay(e) && (e.title || e.body);
    }).sort(function (a, b) { return b.t - a.t; });
  }

  /* 按天归组：[{key:'2026-12-06', list:[...]}]，从天到旧 */
  function byDay(list) {
    var map = {};
    list.forEach(function (e) {
      var k = ymd(e.t);
      (map[k] = map[k] || []).push(e);
    });
    return Object.keys(map).sort().reverse().map(function (k) {
      return { key: k, list: map[k].sort(function (a, b) { return b.t - a.t; }) };
    });
  }

  function byMonth(list) {
    var map = {};
    list.forEach(function (e) {
      var k = ym(e.t);
      (map[k] = map[k] || []).push(e);
    });
    return Object.keys(map).sort().reverse().map(function (k) {
      return { key: k, list: map[k].sort(function (a, b) { return b.t - a.t; }) };
    });
  }

  /* ========================= 目录 ========================= */
  /* 只放日期和标题：最近三天 + 更早的四个月，每项一行 */
  function catalog(id) {
    var list = diaryAll(id);
    if (!list.length) return '';
    var mem = readMem(id) || { archive: {} };
    var out = ['【你记得的】'];

    var days = byDay(list).slice(0, 3).map(function (g) {
      var head = g.list[0];
      return md(head.t) + '「' + clip(head.title || firstLine(head.body, 14), 14) + '」';
    });
    if (days.length) out.push('最近：' + days.join('｜'));

    /* 更早：优先用月归档的标题句子，没有归档就退回落月里最后一篇的标题 */
    var months = byMonth(list).slice(0, 5).filter(function (g) {
      /* 本月且已经在「最近」里列过的月份不重复占位 */
      return !days.length || g.key !== ym(Date.now());
    }).slice(0, 4).map(function (g) {
      var arch = String((mem.archive || {})[g.key] || '').trim();
      var tail = arch ? firstLine(arch, 18) : ('「' + clip(g.list[0].title || firstLine(g.list[0].body, 14), 14) + '」');
      return Number(g.key.split('-')[1]) + '月' + (arch ? '：' + tail : tail);
    });
    if (months.length) out.push('更早：' + months.join('｜'));

    var text = out.join('\n');
    return text.length > LIM.catChars ? text.slice(0, LIM.catChars) : text;
  }

  /* ========================= 近三天日记 ========================= */
  function recentDiary(id, n) {
    var list = diaryAll(id);
    if (!list.length) return '';
    var days = byDay(list).slice(0, n || 3);
    var pick = days.filter(function (g) {
      /* 只要最近三天：今天、昨天、前天 */
      var k = g.key;
      return k === daysAgoKey(0) || k === daysAgoKey(1) || k === daysAgoKey(2);
    });
    if (!pick.length) return '';
    var lines = ['【这几天】'];
    pick.reverse().forEach(function (g) {
      var head = g.list[0];
      var title = clip(head.title || '无题', 16);
      var body = firstLine(head.body, 60);
      lines.push(md(head.t) + '「' + title + '」' + (body ? ' ' + body : ''));
    });
    var text = lines.join('\n');
    return text.length > LIM.dayChars ? text.slice(0, LIM.dayChars) : text;
  }

  /* ========================= 不该忘的 ========================= */
  function factsText(id) {
    var mem = readMem(id);
    if (!mem) return '';
    var facts = (mem.facts || []).slice(0, LIM.factMax);
    var imp = String(mem.impression || '').trim();
    if (!facts.length && !imp) return '';
    var lines = ['【不该忘的】'];
    facts.forEach(function (f) {
      if (!f || !f.k) return;
      lines.push('· ' + String(f.k) + '：' + clip(f.v, 26));
    });
    if (imp) lines.push('他对你的印象：' + clip(imp, LIM.impChars));
    var text = lines.join('\n');
    return text.length > (LIM.factChars + LIM.impChars) ? text.slice(0, LIM.factChars + LIM.impChars) : text;
  }

  /* ========================= 行为日志 ========================= */
  function readEvents() {
    var v = Miya.store.get(EVT_KEY, []);
    return Array.isArray(v) ? v : [];
  }

  function logEvent(text, app) {
    text = String(text || '').trim();
    if (!text) return;
    var list = readEvents();
    var last = list[list.length - 1];
    if (last && last.text === text && (Date.now() - (last.t || 0)) < 60000) return; /* 一分钟内同一条不重复记 */
    list.push({ t: Date.now(), text: clip(text, 40), app: String(app || '') });
    list = list.filter(function (x) { return x && x.t && (Date.now() - x.t) < LIM.evtKeepDays * DAY; });
    if (list.length > LIM.evtKeep) list = list.slice(-LIM.evtKeep);
    Miya.store.set(EVT_KEY, list);
  }

  function eventsText(id) {
    var list = readEvents().filter(function (x) {
      /* 剧场相关的行为一律不进聊天：用户要求剧场只在日记里留档 */
      if (x && x.app === 'theater') return false;
      return x && x.text && (Date.now() - (x.t || 0)) < 2 * DAY;
    }).slice(-LIM.evtMax);
    if (!list.length) return '';
    var body = list.map(function (x) { return clip(x.text, 22); }).join('；');
    return clip('【你刚刚做过什么】\n' + body, LIM.evtChars + 12);
  }

  /* ========================= 拼装整块 ========================= */
  function block(id) {
    var parts = [catalog(id), recentDiary(id, 3), factsText(id), eventsText(id)]
      .filter(function (x) { return !!String(x || '').trim(); });
    if (!parts.length) return '';
    var text = parts.join('\n\n');
    if (text.length > LIM.totalChars) text = text.slice(0, LIM.totalChars);
    return text;
  }

  /* ========================= 主动回忆 ========================= */
  /* 模型可以在第一行写 [回忆 12-06] / 【回忆 11月】 / [回忆 2026-11-03] */
  var RECALL_LINE = /^[ \t]*[\[【（(]\s*回忆\s*[:：]?\s*([0-9]{4}-[0-9]{1,2}(?:-[0-9]{1,2})?|[0-9]{1,2}-[0-9]{1,2}|[0-9]{1,2}\s*月)\s*[\]】）)][ \t]*$/m;

  function parseRecall(text) {
    var m = String(text || '').match(RECALL_LINE);
    if (!m) return null;
    var raw = String(m[1] || '').replace(/\s+/g, '');
    if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(raw)) return { type: 'day', key: raw };
    if (/^\d{4}-\d{1,2}$/.test(raw)) return { type: 'month', key: raw };
    if (/^\d{1,2}-\d{1,2}$/.test(raw)) return { type: 'day', key: raw };
    if (/^\d{1,2}月$/.test(raw)) return { type: 'month', key: raw.replace('月', '') };
    return null;
  }

  /* 把标记整行删掉，剩下的才是要发出去的话 */
  function stripRecall(text) {
    return String(text || '').replace(RECALL_LINE, '').replace(/\n{3,}/g, '\n\n').trim();
  }

  function matchMonth(list, want) {
    /* want 可能是 '11' 或 '2026-11' */
    if (want.indexOf('-') > 0) {
      return list.filter(function (e) { return ym(e.t) === want; });
    }
    var nowY = new Date().getFullYear();
    var key = nowY + '-' + pad(Number(want));
    var hit = list.filter(function (e) { return ym(e.t) === key; });
    if (!hit.length) {
      /* 跨年：退到去年同月 */
      hit = list.filter(function (e) { return ym(e.t) === (nowY - 1) + '-' + pad(Number(want)); });
    }
    return hit;
  }

  function matchDay(list, want) {
    var wantK;
    if (want.indexOf('-') > 0 && want.split('-').length === 2) {
      /* '12-06'：取今年，今年没有再取去年 */
      var nowY = new Date().getFullYear();
      var p = want.split('-');
      wantK = nowY + '-' + pad(Number(p[0])) + '-' + pad(Number(p[1]));
      var hit = list.filter(function (e) { return ymd(e.t) === wantK; });
      if (!hit.length) {
        wantK = (nowY - 1) + '-' + pad(Number(p[0])) + '-' + pad(Number(p[1]));
        hit = list.filter(function (e) { return ymd(e.t) === wantK; });
      }
      return hit;
    }
    return list.filter(function (e) { return ymd(e.t) === want; });
  }

  /* 翻出某一天/某一个月的日记，给那一轮补发用 */
  function diaryFor(id, spec, maxChars) {
    var list = diaryAll(id);
    if (!list.length || !spec) return '';
    var hit = spec.type === 'month' ? matchMonth(list, spec.key) : matchDay(list, spec.key);
    if (!hit.length) return '';
    var cap = maxChars || 320;
    var lines = [];
    hit.slice(0, 6).forEach(function (e) {
      var head = (e.title ? '「' + clip(e.title, 18) + '」' : '');
      var body = clip(e.body, 90);
      lines.push(md(e.t) + ' ' + head + ' ' + body);
    });
    var head = spec.type === 'month'
      ? '【你翻到 ' + monthLabel(spec.key) + ' 的记录】'
      : '【你翻到 ' + spec.key + ' 的记录】';
    var text = head + '\n' + lines.join('\n');
    return text.length > cap ? text.slice(0, cap) : text;
  }

  /* ========================= 对外 ========================= */
  Miya.Memory = {
    version: 1,
    LIM: LIM,

    /* 联系人身上的记忆体 */
    get: function (id) { return readMem(id); },
    ensure: function (id) { return writeMem(id, function () {}); },

    /* 事实：会过期的别进来，只放生日/雷区/约定/称呼这类 */
    facts: {
      list: function (id) { var m = readMem(id); return (m && m.facts) ? m.facts.slice() : []; },
      add: function (id, k, v, permanent) {
        k = String(k || '').trim();
        v = String(v || '').trim();
        if (!k || !v) return null;
        writeMem(id, function (m) {
          var i = -1;
          for (var n = 0; n < m.facts.length; n++) {
            if (String(m.facts[n].k || '').trim() === k) { i = n; break; }
          }
          var rec = { k: k, v: v, permanent: permanent !== false, lastAt: Date.now() };
          if (i >= 0) m.facts[i] = rec;
          else m.facts.unshift(rec);
          if (m.facts.length > LIM.factMax) m.facts = m.facts.slice(0, LIM.factMax);
        });
        return { k: k, v: v };
      },
      del: function (id, k) {
        writeMem(id, function (m) {
          m.facts = m.facts.filter(function (f) { return String(f.k || '').trim() !== String(k || '').trim(); });
        });
      },
      touch: function (id, k) {
        writeMem(id, function (m) {
          m.facts.forEach(function (f) { if (f.k === k) f.lastAt = Date.now(); });
        });
      }
    },

    /* 角色对「你」的长期印象 */
    impression: {
      get: function (id) { var m = readMem(id); return (m && m.impression) || ''; },
      set: function (id, text) {
        var t = String(text || '').trim();
        writeMem(id, function (m) { m.impression = t; });
        return t;
      }
    },

    /* 月度归档 */
    archive: {
      get: function (id, monthKey) { var m = readMem(id); return (m && m.archive && m.archive[monthKey]) || ''; },
      set: function (id, monthKey, text) {
        writeMem(id, function (m) { m.archive[monthKey] = String(text || '').trim(); });
      },
      list: function (id) { var m = readMem(id); return (m && m.archive) ? m.archive : {}; }
    },

    /* 行为日志 */
    events: {
      log: logEvent,
      recent: function () { return readEvents(); },
      clear: function () { Miya.store.set(EVT_KEY, []); }
    },

    /* 供聊天侧拼 system 用 */
    catalog: catalog,
    recentDiary: function (id, n) { return recentDiary(id, n || 3); },
    factsText: factsText,
    eventsText: eventsText,
    block: block,

    /* 主动回忆 */
    parseRecall: parseRecall,
    stripRecall: stripRecall,
    diaryFor: diaryFor
  };
})();
