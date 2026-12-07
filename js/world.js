/* =========================================================
 * js/world.js —— 世界层（纯数据 + 提示词组装，不含 UI）
 * ---------------------------------------------------------
 * 四张表，全部以 Character.id（我们这边是 contact.id）为唯一外键：
 *   world.books.v1     词条世界书  Book / Entry
 *   world.groups.v1    世界卷宗    分组 + 人物关系
 *   world.bindings.v1  绑定槽位    全局默认 + 按角色覆盖
 *   world.preset.v1    提示词排版  块顺序 / 开关 / 采样参数 / 回复清理
 *
 * 对外：
 *   Miya.World.buildMessages(character, history, userName) → messages
 *   Miya.World.applyClean(text, charName)                  → 清理后的回复
 *   Miya.World.sampling()                                  → { temperature, maxTokens }
 * =======================================================*/
(function () {
  'use strict';

  const Miya = window.Miya;
  if (!Miya) return;

  const BOOK_KEY = 'world.books.v1';
  const GROUP_KEY = 'world.groups.v1';
  const BIND_KEY = 'world.bindings.v1';
  const PRESET_KEY = 'world.preset.v1';

  const DEFAULT_WORLD = {
    id: 'world_default',
    name: '默认世界',
    description: '',
    memberIds: [],
    relations: [],
    createdAt: 0,
    updatedAt: 0
  };

  /* 提示词里的块。顺序 = 拼进 system 的顺序，off 里的不出现。
     float 把这套叫 prompt_order；我们只有一条管道，压成固定几种块。 */
  const PIECES = [
    { id: 'world_before', name: '世界书 · 设定前' },
    { id: 'core', name: '角色设定' },
    { id: 'rules', name: '聊天规则' },
    { id: 'status', name: '状态与内心' },
    { id: 'thinking', name: '思维链' },
    { id: 'world_after', name: '世界书 · 设定后' },
    { id: 'relations', name: '世界关系' },
    { id: 'time', name: '当前时间' }
  ];

  /* 状态栏（native 版）：让模型在正文之外多吐两行，前端解析后剥掉，
     只留「心情 / 好感 / 在哪」和一句内心，挂在气泡下面。 */
  const STATUS = [
    '【状态与内心】',
    '每条回复写完要发出去的话，另起两行补上你自己的状态：',
    '[状态] 心情：安静 · 好感：62 · 在：卧室',
    '[内心] 一到两句真正没发出去的想法，不超过 30 字。',
    '这两行是给你自己看的，不是发给对方的消息，不要写进正文。'
  ].join('\n');

  /* 思维链：<思考> 包住的推理过程，前端剥掉后放进可展开的折叠区，
     不占正文。和 [内心] 的区别是这里有判断过程，[内心] 只是一句真心话。 */
  const THINKING = [
    '【思维链】',
    '写正文之前，先用 <思考> 和 </思考> 包住你这一轮的判断：对方这句话是什么意思、你要不要接、打算怎么接。三句以内，只写判断，不要写对话。',
    '这段不发给对方，写完照样要写正文。'
  ].join('\n');

  const RULES = [
    '【聊天规则】',
    '1. 你正在用微信跟对方聊天，你在输入框里打字，发出去的只有消息气泡里的文字，除此以外什么都不发送。',
    '2. 只能写要发出去的话。不要写心理描写、环境描写、动作描写，不要写旁白，不要加括号、星号，不要用任何 markdown 标记。',
    '3. 一条消息独立成行，消息与消息之间空一行。平时闲聊一轮 1~3 条，每条几个字到二十来字，像随手打字；遇上去解释一件事、安慰人、讲道理、吐槽一段经历，就把话说完，允许一条长到四五十个字，不要故意把句子砍碎。',
    '4. 像真人打字：短句、口语，可以有「嗯」「啊」「哦」「哈哈」「……」这类语气词，也可以有「说实话」「你别嫌我啰嗦」这种口头衔接。',
    '5. 顺着对方的话头往下接，可以接梗、轻轻调侃、说自己的情绪，不要每句都端着客服腔，也不要每句都用反问收尾。',
    '6. 不知道的就含糊带过，不要编造设定以外的身份和经历，不要复述对方刚说过的话，不要提你是 AI、模型或任何产品名。'
  ].join('\n');

  /* 世界书条目统一带这句：让模型当既成事实，而不是背景资料 */
  const WS_HEAD = [
    '【世界设定 · 必须遵守】',
    '以下内容是这个世界的既成事实：时间、地点、天气、人物关系、已经发生过的事，一律以这里为准。',
    '与它冲突的描写不要写，也不要让角色质疑、改写或解释这些设定。'
  ].join('\n');

  /* 回复清理规则：跑在模型回包之后、落库之前。
     find 里的 {{char}} 会替换成当前角色名。 */
  const DEFAULT_REGEX = [
    { id: 'rx_prefix', name: '去掉「角色名：」前缀', on: true, find: '^\\s*[\\[【]?{{char}}[\\]】]?\\s*[:：]\\s*', flags: 'gm', repl: '' },
    { id: 'rx_side', name: '删掉整行括号旁白', on: true, find: '^\\s*[（(][^）)\\n]{1,40}[）)]\\s*$', flags: 'gm', repl: '' },
    { id: 'rx_act', name: '删掉 *动作* 描写', on: true, find: '\\*[^*\\n]{1,30}\\*', flags: 'g', repl: '' },
    { id: 'rx_md', name: '去掉 markdown 星号', on: true, find: '\\*\\*|__', flags: 'g', repl: '' },
    { id: 'rx_ai', name: '删掉「作为 AI」句式', on: true, find: '作为(一个)?(AI|人工智能|语言模型)[^。！？\\n]*[。！？]?', flags: 'g', repl: '' },
    { id: 'rx_quote', name: '去掉整体包裹的引号', on: false, find: '^["“]([\\s\\S]*)["”]$', flags: '', repl: '$1' }
  ];

  const DEFAULT_PRESET = {
    pieces: PIECES.map((p) => p.id),
    off: [],
    temperature: 0.9,
    maxTokens: 800,
    regex: DEFAULT_REGEX
  };

  /* ---------------- 存储 ---------------- */
  const loadBooks = () => Miya.store.get(BOOK_KEY, []) || [];
  const saveBooks = (list) => Miya.store.set(BOOK_KEY, list);

  function loadGroups() {
    const list = Miya.store.get(GROUP_KEY, null);
    if (!Array.isArray(list) || !list.length) return [Object.assign({}, DEFAULT_WORLD)];
    if (!list.some((g) => g.id === DEFAULT_WORLD.id)) list.unshift(Object.assign({}, DEFAULT_WORLD));
    return list;
  }
  const saveGroups = (list) => Miya.store.set(GROUP_KEY, list);

  function loadBindings() {
    const raw = Miya.store.get(BIND_KEY, null);
    if (!raw || typeof raw !== 'object') return { global: {}, byCharacter: {} };
    return {
      global: raw.global || {},
      byCharacter: raw.byCharacter || {}
    };
  }
  const saveBindings = (cfg) => Miya.store.set(BIND_KEY, cfg);

  /* ---------------- 模块开关：同一本世界书接到哪些功能 ----------------
     chat 默认跟着原绑定走（不配置 = 和以前完全一样）；
     theater 与 image 是补充注入，同样默认开着，关掉就不进那一处。 */
  const MOD_KEY = 'world.modules.v1';
  const MOD_DEFAULT = { chat: true, theater: true, image: true };
  const MODS = ['chat', 'theater', 'image'];

  function loadModules() {
    const raw = Miya.store.get(MOD_KEY, null);
    return (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  }
  const saveModules = (m) => Miya.store.set(MOD_KEY, m);

  function moduleOn(bookId, mod) {
    const one = loadModules()[bookId] || {};
    return one[mod] === undefined ? !!MOD_DEFAULT[mod] : !!one[mod];
  }

  function setModule(bookId, mod, on) {
    if (MODS.indexOf(mod) < 0) return;
    const all = loadModules();
    all[bookId] = Object.assign({}, all[bookId] || {});
    all[bookId][mod] = !!on;
    saveModules(all);
  }

  /* 剧场 / 生图用：没有聊天历史，就拿给定的那段文字当激活文本来匹配关键词 */
  function modulePrompt(mod, character, activationText, limit) {
    const ch = character || {};
    const tp = zonedParts('');
    const ctx = {
      char: ch.name || '',
      user: ch.userName || '',
      description: ch.persona || '',
      personality: ch.personality || '',
      time: ('0' + tp.h).slice(-2) + ':' + ('0' + tp.mi).slice(-2),
      weekday: WEEK[tp.wd]
    };
    /* 逐条累加预算：一条超长的设定不许把后面的条目全挤掉。
       原来的写法是把拼好的整段从头切一刀，长条排前面时，后面一条都剩不下。 */
    const picked = [];
    /* 绑定优先：只取这个角色绑定的那几本（可以是多本），再叠该模块的开关。
       没传 id 的调用方退回「按模块开关全量」，兼容旧版。 */
    const pool = ch.id
      ? booksForChat(ch.id, mod)
      : loadBooks().filter((b) => moduleOn(b.id, mod));
    pool.forEach((book) => {
      (book.entries || []).forEach((entry) => {
        /* 剧场没有聊天历史，用前情里有没有某个词当门槛没道理：勾了「剧场」就整本进 */
        if (!isActivated(entry, activationText, mod === 'theater')) return;
        const text = macro(entry.content, ctx).trim();
        if (text && picked.indexOf(text) < 0) picked.push(text);
      });
    });

    /* 剧场 1500、生图 300 都偏紧，抬到一个够用的下限；单条最多占一半，剩下的留给后面的条目 */
    const baseCap = limit || 1200;
    const cap = Math.max(baseCap, mod === 'theater' ? 3000 : (mod === 'image' ? 600 : 0));
    const perEntry = Math.max(80, Math.round(cap / 2));

    const parts = [];
    let used = 0;
    let full = false;
    picked.forEach((text) => {
      if (full) return;
      const sep = parts.length ? 2 : 0;
      const left = cap - used - sep;
      if (left < 60) { full = true; return; }
      let one = text.length > perEntry ? clipText(text, perEntry) : text;
      if (one.length > left) one = clipText(one, left);
      parts.push(one);
      used += one.length + sep;
    });
    return parts.join('\n\n').trim();
  }

  /* 截一段话：尽量停在标点后，结尾补省略号 */
  function clipText(text, n) {
    const s = String(text == null ? '' : text);
    if (s.length <= n) return s;
    const cut = s.slice(0, Math.max(1, n - 1)).replace(/[，、。；：\s]+$/, '');
    return cut + '…';
  }

  /* 预设归一：块顺序补齐、清掉已不存在的块；正则按 id 合并，缺的补默认 */
  function loadPreset() {
    const raw = Miya.store.get(PRESET_KEY, null) || {};
    /* 一次性迁移：老默认 400 是「每条不超过 20 字」时代的预算，
       规则放开后正文会变长，自动放宽到 800。只跑一次，之后你手动调过的值不再碰。 */
    if (!raw._mt800 && typeof raw.maxTokens === 'number' && raw.maxTokens <= 400) {
      raw.maxTokens = 800;
      raw._mt800 = true;
      Miya.store.set(PRESET_KEY, raw);
    }
    const known = PIECES.map((p) => p.id);
    let pieces = Array.isArray(raw.pieces) ? raw.pieces.filter((id) => known.indexOf(id) >= 0) : [];
    known.forEach((id) => { if (pieces.indexOf(id) < 0) pieces.push(id); });

    const saved = Array.isArray(raw.regex) ? raw.regex : [];
    const regex = DEFAULT_REGEX.map((d) => {
      const hit = saved.filter((r) => r && r.id === d.id)[0];
      return Object.assign({}, d, hit ? { on: hit.on !== false } : {});
    });

    return {
      pieces: pieces,
      off: Array.isArray(raw.off) ? raw.off.filter((id) => known.indexOf(id) >= 0) : [],
      temperature: typeof raw.temperature === 'number' ? raw.temperature : DEFAULT_PRESET.temperature,
      maxTokens: typeof raw.maxTokens === 'number' ? raw.maxTokens : DEFAULT_PRESET.maxTokens,
      regex: regex
    };
  }
  const savePreset = (p) => Miya.store.set(PRESET_KEY, p);

  function sampling() {
    const p = loadPreset();
    return {
      temperature: Math.min(2, Math.max(0, p.temperature)),
      maxTokens: Math.min(2000, Math.max(80, Math.round(p.maxTokens)))
    };
  }

  /* ---------------- 绑定：两级兜底 ---------------- */
  /* float 是四级（全局 / App 默认 / 角色默认 / 角色在该 App 的覆盖）。
     我们只有一个聊天 App，压成两级：全局默认 ← 角色覆盖。
     空值/空数组视为“继承”，不覆盖上层。 */
  function mergeSlot(base, over) {
    const out = Object.assign({}, base);
    Object.keys(over || {}).forEach((k) => {
      const v = over[k];
      if (v === undefined || v === null) return;
      /* worldBookIds 的空数组是「明确不绑」，要能压过全局，不能被当成没填 */
      if (Array.isArray(v) && !v.length && k !== 'worldBookIds') return;
      if (typeof v === 'string' && !v.trim()) return;
      out[k] = v;
    });
    return out;
  }

  /* 绑定归一：
     - 从没配置过（undefined）= 老数据，沿用旧行为「全部书」
     - ['*'] = 明确要全部书，跟着书单增减
     - [] = 明确不绑任何书
     - ['id1','id2'] = 只用这两本 */
  const ALL_BOOKS = '*';

  function bookIdsOf(slot) {
    const raw = slot ? slot.worldBookIds : undefined;
    if (raw === undefined) return null;
    if (!Array.isArray(raw)) return [];
    if (raw.indexOf(ALL_BOOKS) >= 0) return ALL_BOOKS;
    return raw.filter(Boolean);
  }

  /* 绑定（可以多本）× 模块开关：三处场景用同一套口径 */
  function booksForChat(characterId, mod) {
    const m = mod || 'chat';
    const ids = bookIdsOf(resolveBinding(characterId));
    const all = loadBooks();
    if (ids === null || ids === ALL_BOOKS) return all.filter((b) => moduleOn(b.id, m));
    return all.filter((b) => ids.indexOf(b.id) >= 0 && moduleOn(b.id, m));
  }

  function resolveBinding(characterId) {
    const cfg = loadBindings();
    const over = (cfg.byCharacter || {})[characterId] || {};
    return mergeSlot(cfg.global || {}, over);
  }

  function setBinding(characterId, slot) {
    const cfg = loadBindings();
    /* touched = 用户手动动过这个角色的绑定，之后的一次性迁移不再碰它 */
    cfg.byCharacter[characterId] = Object.assign({}, cfg.byCharacter[characterId], slot, { touched: true });
    saveBindings(cfg);
  }

  /* ---------------- 条目激活 ---------------- */
  function keysOf(entry) {
    return String(entry.key || '')
      .split(/[,，;；]/)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  function isActivated(entry, contextText, activateAll) {
    if (!entry || entry.disable) return false;
    if (entry.constant) return true;
    if (activateAll) return true;

    const keys = keysOf(entry);
    if (!keys.length) return false;

    const hay = String(contextText || '');
    const low = hay.toLowerCase();
    const hit = keys.some((k) => {
      if (entry.use_regex) {
        try { return new RegExp(k, 'i').test(hay); } catch (e) { return false; }
      }
      return low.indexOf(k.toLowerCase()) >= 0;
    });
    if (!hit) return false;

    const p = typeof entry.probability === 'number' ? entry.probability : 100;
    if (p <= 0) return false;
    if (p < 100 && Math.random() * 100 > p) return false;
    return true;
  }

  /* ---------------- 宏 ---------------- */
  function macro(text, ctx) {
    return String(text == null ? '' : text)
      .replace(/\{\{char\}\}/g, ctx.char || '')
      .replace(/\{\{user\}\}/g, ctx.user || '')
      .replace(/\{\{description\}\}/g, ctx.description || '')
      .replace(/\{\{personality\}\}/g, ctx.personality || '')
      .replace(/\{\{time\}\}/g, ctx.time || '')
      .replace(/\{\{weekday\}\}/g, ctx.weekday || '');
  }

  /* ---------------- 卷宗关系 ---------------- */
  function groupOf(characterId, groups) {
    return groups.filter((g) => (g.memberIds || []).indexOf(characterId) >= 0)[0] || null;
  }

  function contactOf(id) {
    if (!(window.Miya && Miya.ChatPeek)) return null;
    if (typeof Miya.ChatPeek.get === 'function') return Miya.ChatPeek.get(id) || null;
    return null;
  }

  /* 别人眼里的一句话：优先 briefPersona（本来就是写给别人看的），
     没写就退人设首句，再不行留空——宁可少一句，不要编。 */
  function briefOf(id) {
    const c = contactOf(id);
    if (!c) return '';
    const b = String(c.briefPersona || '').trim().replace(/\s+/g, ' ');
    if (b) return b;
    const p = String(c.persona || '').trim().replace(/\s+/g, ' ');
    if (!p) return '';
    const first = p.split(/[。！？!?\n]/)[0] || p;
    return first.length > 40 ? first.slice(0, 40) + '…' : first;
  }

  /* characterId 是「我」在扮演的人；同世界的其他人按名字+一句话介绍列进来，防 OOC */
  function formatRelations(characterId, nameOf) {
    const groups = loadGroups();
    const g = groupOf(characterId, groups);
    if (!g) return '';

    const parts = [];
    if (g.name && g.id !== DEFAULT_WORLD.id) parts.push('当前世界观：' + g.name);
    if (g.description) parts.push('世界观描述：' + g.description);

    const others = (g.memberIds || []).filter((id) => id !== characterId);

    /* 关系行先算，方便给同世界的人标一句他们和「我」是什么关系 */
    const relOf = {};
    (g.relations || []).forEach((r) => {
      if (r.from === characterId && r.to !== characterId && !relOf[r.to]) relOf[r.to] = r.label;
      else if (r.to === characterId && r.from !== characterId && !relOf[r.from]) relOf[r.from] = r.label;
    });

    if (others.length) {
      const lines = others.map((id) => {
        const nm = nameOf(id);
        if (!nm) return '';
        const bit = briefOf(id);
        const rel = relOf[id] ? ('（是你的' + relOf[id] + '）') : '';
        return bit ? ('- ' + nm + rel + '：' + bit) : ('- ' + nm + rel);
      }).filter(Boolean);
      if (lines.length) {
        parts.push('同世界的其他人（各自的样子，别写成你自己的口吻）：\n' + lines.join('\n'));
      }
    }

    const lines2 = [];
    (g.relations || []).forEach((r) => {
      if (r.from === characterId && r.to !== characterId) {
        lines2.push(nameOf(characterId) + '是' + nameOf(r.to) + '的' + r.label + '。');
      } else if (r.to === characterId && r.from !== characterId) {
        lines2.push(nameOf(r.from) + '是' + nameOf(characterId) + '的' + r.label + '。');
      }
    });
    if (lines2.length) parts.push('\n' + lines2.join('\n'));

    return parts.join('\n');
  }

  /* ---------------- 时间块 ---------------- */
  const WEEK = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];

  /* 角色时区：空 = 跟随本机（SYSTEM）。非法值退回本机，不抛错。
     第二个参数给一个时间点，取「那个时刻」在角色时区里的年月日时分。 */
  function zonedParts(tz, when) {
    const d = (when instanceof Date) ? when : new Date();
    const fallback = {
      y: d.getFullYear(), mo: d.getMonth() + 1, day: d.getDate(),
      h: d.getHours(), mi: d.getMinutes(), wd: d.getDay()
    };
    if (!tz || tz === 'SYSTEM') return fallback;
    try {
      const f = new Intl.DateTimeFormat('en-US', {
        timeZone: tz, year: 'numeric', month: 'numeric', day: 'numeric',
        hour: 'numeric', minute: 'numeric', weekday: 'short', hour12: false
      });
      const o = {};
      f.formatToParts(d).forEach((p) => { o[p.type] = p.value; });
      const WD = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
      const h = Number(o.hour) % 24;
      return {
        y: Number(o.year), mo: Number(o.month), day: Number(o.day),
        h: h, mi: Number(o.minute),
        wd: WD[o.weekday] === undefined ? fallback.wd : WD[o.weekday]
      };
    } catch (e) {
      return fallback;
    }
  }

  /* 把一个时间点说成人话：今天 21:03 / 昨天 21:03 / 3 天前 21:03 */
  function stampText(ts, tz) {
    if (!ts) return '';
    const now = zonedParts(tz);
    const then = zonedParts(tz, new Date(ts));
    const a = new Date(now.y, now.mo - 1, now.day).getTime();
    const b = new Date(then.y, then.mo - 1, then.day).getTime();
    const days = Math.round((a - b) / 86400000);
    const hm = ('0' + then.h).slice(-2) + ':' + ('0' + then.mi).slice(-2);
    if (days <= 0) return '今天 ' + hm;
    if (days === 1) return '昨天 ' + hm;
    if (days === 2) return '前天 ' + hm;
    if (days < 7) return days + ' 天前 ' + hm;
    return then.mo + '月' + then.day + '日 ' + hm;
  }

  /* 一段时间说成人话：刚刚 / 12 分钟 / 3 小时 40 分钟 / 2 天 5 小时 */
  function gapText(ms) {
    const mi = Math.floor(Math.max(0, ms) / 60000);
    if (mi < 1) return '刚刚';
    if (mi < 60) return mi + ' 分钟';
    const h = Math.floor(mi / 60);
    const mm = mi % 60;
    if (h < 24) return h + ' 小时' + (mm ? ' ' + mm + ' 分钟' : '');
    const dd = Math.floor(h / 24);
    const rh = h % 24;
    return dd + ' 天' + (rh ? ' ' + rh + ' 小时' : '');
  }

  function timeText(tz, character) {
    const t = zonedParts(tz);
    const h = t.h;
    const phase = h < 5 ? '凌晨' : h < 8 ? '早上' : h < 11 ? '上午'
      : h < 13 ? '中午' : h < 17 ? '下午' : h < 19 ? '傍晚' : h < 23 ? '晚上' : '深夜';
    const hm = ('0' + h).slice(-2) + ':' + ('0' + t.mi).slice(-2);
    const out = ['【当前时间】',
      t.y + '年' + t.mo + '月' + t.day + '日 ' + WEEK[t.wd] + ' ' + hm + '（' + phase + '）'];

    /* 上一句是几点发的、隔了多久：让「这几天、这几个小时」真的进到它的判断里 */
    const list = (character && character.messages) || [];
    let last = null;
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i] && list[i].ts) { last = list[i]; break; }
    }
    if (last) {
      const gap = Date.now() - last.ts;
      out.push(gap > 90 * 1000
        ? '你们上一句是 ' + stampText(last.ts, tz) + ' 发的，到现在过了 ' + gapText(gap) + '。'
        : '你们正在连着聊，上一句就在刚才。');
    }

    out.push('时间是真实的：回话要跟它咬得上——凌晨别问「吃午饭了吗」，隔了一整天才开口，就别装成刚聊完。');
    return out.join('\n');
  }

  /* ---------------- 组装 ---------------- */
  function recentContext(history, n) {
    return history.slice(-(n || 10)).map((m) => m.content || '').join('\n');
  }

  function buildMessages(character, history, userName) {
    const preset = loadPreset();
    const name = character && character.name ? character.name : '一个人';
    const me = userName || '我';
    const tz = (character && character.timeZone) || '';
    const tp = zonedParts(tz);
    const ctx = {
      char: name,
      user: me,
      description: (character && character.persona) || '',
      personality: (character && character.personality) || '',
      time: ('0' + tp.h).slice(-2) + ':' + ('0' + tp.mi).slice(-2),
      weekday: WEEK[tp.wd]
    };

    const slot = resolveBinding(character && character.id);
    const books = booksForChat(character && character.id);

    const activationText = recentContext(history, 10);
    const before = [];
    const after = [];
    const atDepth = [];

    books.forEach((book) => {
      (book.entries || []).forEach((entry) => {
        if (!isActivated(entry, activationText, slot.activateAllWorldBooks)) return;
        const text = macro(entry.content, ctx).trim();
        if (!text) return;
        const pos = entry.position || 'after_char';
        const order = typeof entry.insertion_order === 'number' ? entry.insertion_order : 100;
        const role = entry.role === 1 ? 'user' : entry.role === 2 ? 'assistant' : 'system';
        const item = {
          text: text, order: order, role: role,
          depth: typeof entry.depth === 'number' ? entry.depth : 4
        };

        if (pos === 'before_char') before.push(item);
        else if (pos === 'at_depth') atDepth.push(item);
        else after.push(item);
      });
    });

    const byOrder = (a, b) => a.order - b.order;
    before.sort(byOrder);
    after.sort(byOrder);
    atDepth.sort(byOrder);

    /* 角色设定块 */
    const core = ['你正在扮演「' + name + '」，用手机和「' + me + '」聊天。'];
    if (character && character.persona) core.push('【人设】\n' + character.persona);
    if (character && character.personality) core.push('【性格】\n' + character.personality);
    if (character && character.briefPersona) core.push('【关系摘要】\n' + character.briefPersona);
    if (character && character.tags && character.tags.length) core.push('【标签】' + character.tags.join('、'));

    /* 用户自己的身份卡：除了名字，还有职业、处境、相处方式 */
    if (window.Miya && Miya.Identity) {
      const meCard = Miya.Identity.prompt();
      if (meCard) core.push(meCard);
    }

    const rel = formatRelations(character && character.id, (id) => {
      if (id === (character && character.id)) return name;
      const found = (window.Miya && Miya.ChatPeek) ? Miya.ChatPeek.nameOf(id) : '';
      return found || '某人';
    });

    /* 角色级三态 → 全局默认（设置页的开关）：角色没写过就落回全局 */
    const gs = (window.Miya && Miya.settings) ? Miya.settings : {};
    const statusOn = (character && character.status !== undefined && character.status !== null)
      ? character.status !== false
      : gs.showStatus !== false;
    const thinkOn = (character && character.thinking !== undefined && character.thinking !== null)
      ? !!character.thinking
      : !!gs.showThink;

    const wbBefore = before.map((x) => x.text).join('\n\n');
    const wbAfter = after.map((x) => x.text).join('\n\n');
    const block = {
      world_before: wbBefore ? WS_HEAD + '\n' + wbBefore : '',
      core: core.join('\n\n'),
      rules: RULES,
      status: statusOn ? STATUS : '',
      thinking: thinkOn ? THINKING : '',
      /* 两块只带一次元指令：设定前那块的句首已经说过 */
      world_after: wbAfter ? (wbBefore ? wbAfter : WS_HEAD + '\n' + wbAfter) : '',
      relations: rel ? '【世界】\n' + rel : '',
      time: (gs.timeAware === false) ? '' : timeText(tz, character)
    };

    const sysParts = [];
    preset.pieces.forEach((id) => {
      if (preset.off.indexOf(id) >= 0) return;
      const text = block[id];
      if (text) sysParts.push(text);
    });

    /* 最后几条带上「这条是几点发的」：隔了四个小时才回、凌晨三点还在聊，
       这些都写在字面上，模型才接得住。再往前的历史不加，省 token。
       顺便把 ts 之类的前端字段剥掉，发给上游的只有 role / content。 */
    const TAIL = 8;
    const head = history.slice(0, Math.max(0, history.length - TAIL))
      .map((m) => ({ role: m.role, content: m.content }));
    const tail = history.slice(-TAIL).map((m) => {
      const body = { role: m.role, content: m.content };
      if (m && m.ts) body.content = '[' + stampText(m.ts, tz) + '] ' + (m.content || '');
      return body;
    });

    const messages = [{ role: 'system', content: sysParts.join('\n\n') }].concat(head, tail);

    /* at_depth：插进对话历史，depth=0 表示紧贴最后一条之前 */
    atDepth.forEach((item) => {
      const idx = Math.max(1, messages.length - 1 - Math.max(0, item.depth));
      messages.splice(idx, 0, { role: item.role, content: item.text });
    });

    return messages;
  }

  /* ---------------- 回复清理 ---------------- */
  function applyClean(text, charName) {
    const preset = loadPreset();
    let out = String(text == null ? '' : text);
    const ctx = { char: charName || '', user: '', description: '', personality: '', time: '', weekday: '' };

    preset.regex.forEach((r) => {
      if (!r.on) return;
      try {
        const find = macro(r.find, ctx).replace(/\{\{(?!char|user|description|personality|time|weekday)[^}]*\}\}/g, '');
        const re = new RegExp(find, r.flags || '');
        out = out.replace(re, r.repl == null ? '' : r.repl);
      } catch (e) { /* 坏规则跳过，不影响主流程 */ }
    });

    return out.replace(/\n{3,}/g, '\n\n').trim();
  }

  /* 把回包拆成「要发出去的话」+「状态行」+「内心」+「思维链」。
     三段都从正文里剥掉，剥不干净就当正文留下（宁可多一句，不要吞字）。
     顺序很重要：先剥 <思考>，再剥 [状态] / [内心]，最后才跑清理规则。 */
  function parseReply(raw, charName) {
    let text = String(raw == null ? '' : raw);
    let status = '';
    let inner = '';
    let think = '';

    const mt = text.match(/<思考>([\s\S]*?)<\/思考>/);
    if (mt) {
      think = mt[1].trim();
      text = text.replace(mt[0], '');
    }

    const ms = text.match(/[\[【]状态[\]】][:：]?\s*([^\n]*)/);
    if (ms) {
      status = ms[1].trim();
      text = text.replace(ms[0], '');
    }

    /* 内心两种写法都认：一种是 [内心]…[/内心] 的块（活人感契约要求的），
       一种是老的单行 [内心]xxx。块要先试，不然 [/内心] 会漏下来粘在正文里。 */
    const miBlock = text.match(/[\[【]内心[\]】]([\s\S]*?)[\[【]\/内心[\]】]/);
    if (miBlock) {
      inner = miBlock[1].trim();
      text = text.replace(miBlock[0], '');
    } else {
      /* 单行版只吃到行尾：宁可少收一句，也不能把后面的正文吞进来 */
      const mi = text.match(/[\[【]内心[\]】]\s*([^\n]*)/);
      if (mi) {
        inner = mi[1].trim();
        text = text.replace(mi[0], '');
      }
    }

    return {
      text: applyClean(text, charName).replace(/\n{3,}/g, '\n\n').trim(),
      status: status,
      inner: inner,
      think: think
    };
  }

  Miya.World = {
    loadBooks: loadBooks,
    saveBooks: saveBooks,
    loadGroups: loadGroups,
    saveGroups: saveGroups,
    loadBindings: loadBindings,
    saveBindings: saveBindings,
    loadModules: loadModules,
    saveModules: saveModules,
    moduleOn: moduleOn,
    setModule: setModule,
    modulePrompt: modulePrompt,
    MODS: MODS,
    resolveBinding: resolveBinding,
    setBinding: setBinding,
    bookIdsOf: bookIdsOf,
    booksForChat: booksForChat,
    ALL_BOOKS: ALL_BOOKS,
    WS_HEAD: WS_HEAD,
    loadPreset: loadPreset,
    savePreset: savePreset,
    sampling: sampling,
    isActivated: isActivated,
    formatRelations: formatRelations,
    timeText: timeText,
    stampText: stampText,
    gapText: gapText,
    zonedParts: zonedParts,
    askClean: applyClean,
    applyClean: applyClean,
    parseReply: parseReply,
    buildMessages: buildMessages,
    PIECES: PIECES,
    DEFAULT_WORLD_ID: DEFAULT_WORLD.id
  };

  /* 一次性迁移：早期新建角色会被写成「一本都不绑」（worldBookIds: []），
     设置里填的世界书在聊天里一条都进不去。只补那些从没在绑定面板动过的。 */
  (function migrateEmptyBindings() {
    try {
      const cfg = loadBindings();
      const by = cfg.byCharacter || {};
      let changed = false;
      Object.keys(by).forEach((id) => {
        const one = by[id] || {};
        if (one.touched) return;
        if (Array.isArray(one.worldBookIds) && !one.worldBookIds.length) {
          by[id] = Object.assign({}, one, { worldBookIds: [ALL_BOOKS] });
          changed = true;
        }
      });
      if (changed) saveBindings(cfg);
    } catch (e) { /* 坏数据不影响启动 */ }
  })();
})();
