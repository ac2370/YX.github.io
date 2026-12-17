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

  /* 保留换行的截断：briefing 是多行块，不能用 clip 把换行压成空格 */
  function clipBlock(s, n) {
    var t = String(s == null ? '' : s).replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
    return t.length > n ? t.slice(0, n) + '…' : t;
  }

  /* ========================= 记忆单元（IndexedDB） =========================
     daily：一天一句
     core：稳定事实 / 喜好 / 雷区 / 承诺
     openLoop：没说完、还没结果的事
     聊天流水仍然归聊天模块，这里只存“提炼后的记忆”。 */
  var DAY_MS = 86400000;

  function store() {
    return (window.Miya && Miya.MemoryStore) ? Miya.MemoryStore : null;
  }

  /* ============ 向量：和对话共用地址/密钥，模型单独填 ============ */
  function embedCfg() {
    var chat = (Miya.api && Miya.api.get) ? (Miya.api.get('chat') || {}) : {};
    var emb = (Miya.api && Miya.api.get) ? (Miya.api.get('embed') || {}) : {};
    var base = String(emb.baseUrl || chat.baseUrl || '').replace(/\/+$/, '').trim();
    var key = String(emb.apiKey || chat.apiKey || '').trim();
    var model = String(emb.model || '').trim();
    return { base: base, key: key, model: model, on: !!(base && key && model) };
  }

  function cosine(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b) || !a.length || a.length !== b.length) return 0;
    var dot = 0, na = 0, nb = 0;
    for (var i = 0; i < a.length; i++) {
      var x = Number(a[i]) || 0, y = Number(b[i]) || 0;
      dot += x * y; na += x * x; nb += y * y;
    }
    if (!na || !nb) return 0;
    return dot / (Math.sqrt(na) * Math.sqrt(nb));
  }

  /* 文本 → 向量。失败/超时返回 null，调用方一律回退词面召回。 */
  function embedTexts(texts, timeoutMs) {
    var cfg = embedCfg();
    if (!cfg.on) return Promise.resolve(null);
    var list = (Array.isArray(texts) ? texts : [texts]).map(function (x) {
      return String(x == null ? '' : x).trim().slice(0, 2000);
    });
    if (!list.length || list.some(function (x) { return !x; })) return Promise.resolve(null);

    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, timeoutMs || 12000);
    return fetch('/.netlify/functions/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'embed',
        input: list,
        api: { baseUrl: cfg.base, apiKey: cfg.key, model: cfg.model }
      }),
      signal: ctrl.signal
    }).then(function (r) { return r.json(); }).then(function (j) {
      clearTimeout(timer);
      if (!j || j.error || !Array.isArray(j.vectors) || j.vectors.length !== list.length) return null;
      return j.vectors;
    }).catch(function () {
      clearTimeout(timer);
      return null;
    });
  }

  function roundVec(v) {
    var out = [];
    for (var i = 0; i < v.length; i++) out.push(Math.round((Number(v[i]) || 0) * 10000) / 10000);
    return out;
  }

  /* 把还没有向量的记忆补上。ids 为空就补这个联系人所有缺向量的单元。
     这是后台任务，失败静默；下次聊天/日结还会再试。 */
  function vectorize(contactId, ids) {
    var S = store();
    var cfg = embedCfg();
    if (!S || !cfg.on) return Promise.resolve(false);
    return S.list(contactId, {}).then(function (all) {
      var pick = (all || []).filter(function (u) {
        if (!u || !u.text) return false;
        if (ids && ids.indexOf(u.id) < 0) return false;
        return !Array.isArray(u.vec) || u.vec.length === 0 || u.vecModel !== cfg.model;
      }).slice(0, 24);
      if (!pick.length) return false;
      return embedTexts(pick.map(function (u) { return u.text; }), 20000).then(function (vecs) {
        if (!vecs) return false;
        var fresh = Object.create(null);
        pick.forEach(function (u, i) { if (vecs[i] && vecs[i].length) fresh[u.id] = roundVec(vecs[i]); });
        if (!Object.keys(fresh).length) return false;
        return S.list(contactId, {}).then(function (latest) {
          var updates = [];
          (latest || []).forEach(function (u) {
            if (!fresh[u.id]) return;
            u.vec = fresh[u.id];
            u.vecModel = cfg.model;
            updates.push(u);
          });
          return updates.length ? S.bulkPut(updates).then(function () { return true; }) : false;
        });
      });
    }).catch(function () { return false; });
  }


  function hash32(s) {
    var h = 2166136261;
    s = String(s || '');
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  }

  function normKey(s) {
    return String(s == null ? '' : s).toLowerCase()
      .replace(/[，。！？、；：,.!?;:"'“”‘’（）()\[\]【】]/g, '')
      .replace(/\s+/g, ' ').trim().slice(0, 80);
  }

  function unitId(contactId, kind, key) {
    return kind + ':' + contactId + ':' + hash32(normKey(key));
  }

  function clampImportance(n) {
    n = Number(n);
    if (!isFinite(n)) n = 3;
    return Math.max(1, Math.min(5, Math.round(n)));
  }

  /* 中文没有空格，用二字切分 + 英文单词，足够做第一版相关性判断。
     二期接 embedding 时，只替换 tokens/score 这一层，不动数据结构。 */
  function tokens(text) {
    var s = String(text || '').toLowerCase();
    var out = Object.create(null);
    (s.match(/[a-z0-9_]{2,}/g) || []).forEach(function (w) { out[w] = 1; });
    var han = s.replace(/[^\u4e00-\u9fa5]/g, ' ');
    han.split(/\s+/).forEach(function (seg) {
      if (!seg) return;
      if (seg.length === 1) { out[seg] = 1; return; }
      for (var i = 0; i < seg.length - 1; i++) out[seg.slice(i, i + 2)] = 1;
    });
    return Object.keys(out);
  }

  function overlapScore(a, b) {
    var A = tokens(a), B = tokens(b);
    if (!A.length || !B.length) return 0;
    var set = Object.create(null);
    A.forEach(function (x) { set[x] = 1; });
    var hit = 0;
    B.forEach(function (x) { if (set[x]) hit++; });
    /* Dice：短查询不会因为词少被压得太低 */
    return (2 * hit) / (A.length + B.length);
  }

  function dayOf(t) {
    return ymd(t || Date.now());
  }

  function daysBetween(a, b) {
    var pa = String(a || '').split('-'), pb = String(b || '').split('-');
    if (pa.length < 3 || pb.length < 3) return 99;
    var ta = new Date(Number(pa[0]), Number(pa[1]) - 1, Number(pa[2])).getTime();
    var tb = new Date(Number(pb[0]), Number(pb[1]) - 1, Number(pb[2])).getTime();
    return Math.abs(tb - ta) / DAY_MS;
  }

  function uniqLinks(list) {
    var seen = Object.create(null), out = [];
    (list || []).forEach(function (x) {
      if (!x || seen[x]) return;
      seen[x] = 1;
      out.push(x);
    });
    return out;
  }

  /* 新记忆写入时，和旧记忆做一次词面关联。二期的 embedding 也接在这里：
     只要把 overlapScore 换成余弦相似度，links 结构不用改。 */
  function linkUnits(contactId, units) {
    var S = store();
    if (!S || !units || units.length < 1) return Promise.resolve(false);
    return S.list(contactId, {}).then(function (all) {
      var byId = Object.create(null);
      all.forEach(function (u) { byId[u.id] = u; });
      var dirty = Object.create(null);
      units.forEach(function (n) {
        all.forEach(function (o) {
          if (!o || o.id === n.id) return;
          if (o.kind === 'core' && n.kind === 'core' && o.key && n.key && o.key === n.key) return;
          var sim = overlapScore(n.text, o.text);
          if (sim < 0.5) return;
          n.links = uniqLinks((n.links || []).concat(o.id)).slice(-8);
          o.links = uniqLinks((o.links || []).concat(n.id)).slice(-8);
          dirty[n.id] = n;
          dirty[o.id] = o;
        });
      });
      var list = Object.keys(dirty).map(function (k) { return dirty[k]; });
      return list.length ? S.bulkPut(list) : false;
    });
  }

  /* 把结构化 core 同步到联系人身上的 mem.facts，旧「记忆」页不用改也能看到 */
  function syncFactsToContact(contactId, cores) {
    if (!cores || !cores.length || !Miya.ChatPeek || !Miya.ChatPeek.patch) return;
    try {
      Miya.ChatPeek.patch(contactId, function (c) {
        if (!c.mem || typeof c.mem !== 'object') c.mem = {};
        var m = c.mem;
        if (!Array.isArray(m.facts)) m.facts = [];
        cores.forEach(function (x) {
          var k = String(x.key || x.k || '').trim();
          var v = String(x.value || x.v || x.text || '').trim();
          if (!k || !v) return;
          var hit = -1;
          for (var i = 0; i < m.facts.length; i++) {
            if (String(m.facts[i].k || '').trim() === k) { hit = i; break; }
          }
          var rec = { k: k, v: v, permanent: clampImportance(x.importance) >= 4, lastAt: Date.now() };
          if (hit >= 0) m.facts[hit] = rec;
          else m.facts.unshift(rec);
        });
        if (m.facts.length > LIM.factMax) m.facts = m.facts.slice(0, LIM.factMax);
      });
    } catch (e) { /* 同步 UI 只是顺手，失败不影响记忆库 */ }
  }

  /* 日结写入：一天一次，可重复调用，按 id upsert */
  function writeDay(payload) {
    var S = store();
    if (!S || !payload) return Promise.resolve(false);
    var contactId = String(payload.contactId || payload.id || '').trim();
    if (!contactId) return Promise.resolve(false);
    var day = String(payload.day || dayOf(Date.now() - DAY_MS));
    var now = Date.now();
    var dailyText = String(payload.daily || payload.summary || '').trim();
    var cores = Array.isArray(payload.core) ? payload.core : [];
    var loops = Array.isArray(payload.openLoops) ? payload.openLoops : (Array.isArray(payload.loops) ? payload.loops : []);

    return S.list(contactId, {}).then(function (existing) {
      var map = Object.create(null);
      existing.forEach(function (u) { map[u.id] = u; });
      var writes = [];
      if (dailyText) {
        var did = unitId(contactId, 'daily', day);
        var old = map[did] || {};
        writes.push(Object.assign({}, old, {
          id: did, contactId: contactId, kind: 'daily', day: day,
          text: clip(dailyText, 120),
          importance: clampImportance(payload.importance || old.importance || 3),
          source: payload.source || 'daily',
          diaryId: payload.diaryId || old.diaryId || '',
          vec: old.vec || null, vecModel: old.vecModel || '',
          createdAt: old.createdAt || now, updatedAt: now
        }));
      }
      var cleanCores = [];
      cores.forEach(function (x) {
        if (!x) return;
        var k = String(x.key || x.k || x.name || '').trim();
        var v = String(x.value || x.v || x.text || '').trim();
        if (!k || !v) return;
        var id = unitId(contactId, 'core', k);
        var old2 = map[id] || {};
        cleanCores.push({ key: k, value: v, importance: clampImportance(x.importance || old2.importance || 3) });
        writes.push(Object.assign({}, old2, {
          id: id, contactId: contactId, kind: 'core', day: day, key: k,
          text: k + '：' + v,
          importance: clampImportance(x.importance || old2.importance || 3),
          source: payload.source || 'daily',
          createdAt: old2.createdAt || now, updatedAt: now, lastSeen: now,
          vec: old2.vec || null, vecModel: old2.vecModel || '',
          seen: (old2.seen || 0) + 1
        }));
      });
      loops.forEach(function (x) {
        if (!x) return;
        var text = String(x.text || x.value || x.v || '').trim();
        if (!text) return;
        var days = Math.max(1, Math.min(14, Number(x.expiresInDays) || 5));
        var id = unitId(contactId, 'openLoop', text);
        var old3 = map[id] || {};
        writes.push(Object.assign({}, old3, {
          id: id, contactId: contactId, kind: 'openLoop', day: day,
          text: clip(text, 100),
          importance: clampImportance(x.importance || old3.importance || 4),
          expiresAt: now + days * DAY_MS,
          source: payload.source || 'daily',
          vec: old3.vec || null, vecModel: old3.vecModel || '',
          createdAt: old3.createdAt || now, updatedAt: now
        }));
      });
      if (!writes.length) return false;
      return S.bulkPut(writes).then(function () {
        return linkUnits(contactId, writes);
      }).then(function () {
        syncFactsToContact(contactId, cleanCores);
        return S.metaSet('lastDay:' + contactId, day);
      }).then(function () {
        /* 向量放后台补，不拖慢日记落库；失败下次再试 */
        try {
          setTimeout(function () { vectorize(contactId, writes.map(function (u) { return u.id; })); }, 1200);
        } catch (e) {}
        return true;
      });
    });
  }

  /* 第二天第一次开窗时用：最近 3 个有记录的 daily + 有效 openLoop；core 由 block() 的 facts 带出 */
  function briefing(contactId, opts) {
    opts = opts || {};
    var S = store();
    if (!S) return Promise.resolve('');
    var today = dayOf(Date.now());
    return S.metaGet('briefingDay:' + contactId).then(function (last) {
      if (!opts.force && last === today) return '';
      return S.list(contactId, { kinds: ['daily', 'core', 'openLoop'] }).then(function (all) {
        var now = Date.now();
        var daily = (all || []).filter(function (u) {
          return u.kind === 'daily' && u.day && u.day < today;
        }).sort(function (a, b) { return String(b.day).localeCompare(String(a.day)); }).slice(0, 3).reverse();
        var loops = (all || []).filter(function (u) {
          return u.kind === 'openLoop' && (!u.expiresAt || u.expiresAt > now);
        }).sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); }).slice(0, 5);
        var lines = [];
        if (daily.length) {
          lines.push('【这几天你还记得】');
          daily.forEach(function (u) {
            lines.push('· ' + String(u.day || '').slice(5).replace('-', '月') + '日：' + clip(u.text, 70));
          });
        }
        if (loops.length) {
          lines.push('【还没说完的】');
          loops.forEach(function (u) { lines.push('· ' + clip(u.text, 60)); });
        }
        if (!lines.length) {
          /* 还没跑过新日结：退回现有日记，至少让第二天有连续性 */
          var old = recentDiary(contactId, 3);
          if (!old) return '';
          return S.metaSet('briefingDay:' + contactId, today).then(function () { return clipBlock(old, 360); });
        }
        var text = clipBlock(lines.join('\n'), 560);
        return S.metaSet('briefingDay:' + contactId, today).then(function () { return text; });
      });
    });
  }

  /* 聊天中途的联想：优先向量余弦，失败就用词面 Dice；再顺着 links 扩散一跳。 */
  function recall(contactId, query, opts) {
    opts = opts || {};
    var S = store();
    var q = String(query || '').trim();
    if (!S || !q) return Promise.resolve('');

    return S.list(contactId, { kinds: ['daily', 'core', 'openLoop'] }).then(function (all) {
      var now = Date.now();
      var byId = Object.create(null);
      (all || []).forEach(function (u) { if (u && u.id) byId[u.id] = u; });

      function rank(qvec, vmodel) {
        var scored = [];
        (all || []).forEach(function (u) {
          if (!u || !u.text) return;
          if (u.kind === 'openLoop' && u.expiresAt && u.expiresAt < now) return;
          var lex = overlapScore(q, u.text);
          var sim = lex;
          if (qvec && Array.isArray(u.vec) && u.vec.length && (!vmodel || u.vecModel === vmodel)) {
            var cos = cosine(qvec, u.vec);
            if (cos > 0) sim = cos * 0.65 + lex * 0.35;
          }
          if (sim <= 0) return;
          var age = u.day ? daysBetween(u.day, dayOf(now)) : 7;
          var rec = Math.max(0, 1 - age / 30);
          var imp = clampImportance(u.importance) / 5;
          var score = sim * 0.7 + rec * 0.15 + imp * 0.15;
          scored.push({ u: u, score: score, direct: true });
        });
        scored.sort(function (a, b) { return b.score - a.score; });

        var seed = scored.slice(0, 3);
        var picked = seed.slice();
        var seen = Object.create(null);
        picked.forEach(function (x) { seen[x.u.id] = 1; });
        seed.forEach(function (x) {
          (x.u.links || []).slice(0, 3).forEach(function (lid) {
            if (seen[lid] || !byId[lid]) return;
            seen[lid] = 1;
            picked.push({ u: byId[lid], score: x.score * 0.55, direct: false });
          });
        });
        picked = picked.filter(function (x) { return x.score >= (opts.minScore || 0.12); })
          .sort(function (a, b) { return b.score - a.score; }).slice(0, opts.limit || 3);
        if (!picked.length) return '';
        var lines = ['【可能相关的记忆】'];
        picked.forEach(function (x) { lines.push('· ' + clip(x.u.text, 80)); });
        lines.push('（只是背景，不要主动复述；不相关就忽略。）');
        return lines.join('\n');
      }

      var lexical = rank(null);
      var vcfg = embedCfg();
      if (!vcfg.on) return lexical;
      return embedTexts([q], 900).then(function (qv) {
        if (!qv || !qv[0]) return lexical;
        return rank(qv[0], vcfg.model);
      }).catch(function () { return lexical; });
    });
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
    /* 已经有结构化 daily 时，不再重复塞一遍近三天日记；
       结构化 daily 由 briefing 每天只注入一次。 */
    var hasDaily = false;
    try {
      hasDaily = !!(window.Miya && Miya.MemoryStore && Miya.MemoryStore.cached &&
        Miya.MemoryStore.cached(id, 'daily').length);
    } catch (e) { hasDaily = false; }
    var parts = [catalog(id), hasDaily ? '' : recentDiary(id, 3), factsText(id), eventsText(id)]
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
    version: 2,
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

    /* 日结 / 开窗 / 中途联想（IndexedDB 记忆单元） */
    writeDay: writeDay,
    briefing: briefing,
    recall: recall,
    vectorize: vectorize,
    embedCfg: embedCfg,
    units: function (id, opts) {
      var S = store();
      return S ? S.list(id, opts || {}) : Promise.resolve([]);
    },

    /* 主动回忆 */
    parseRecall: parseRecall,
    stripRecall: stripRecall,
    diaryFor: diaryFor
  };

  /* 预热记忆库缓存：block() 是同步的，需要知道有没有结构化 daily */
  try {
    if (Miya.MemoryStore && Miya.MemoryStore.all) Miya.MemoryStore.all().catch(function () {});
  } catch (e) {}
})();
