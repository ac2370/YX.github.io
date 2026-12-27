/* =========================================================
 * js/chat.js
 * 聊天模块：消息列表 + 对话框（不做朋友圈，不做联系人分组）
 * ---------------------------------------------------------
 * 结构参考 doremy1203/doremy.float.phone 的 contacts 实现：
 *   - ChatContact 是一等公民（挂消息、记忆、状态）
 *   - 添加好友走「搜索 → 详细资料 → 朋友验证」三段，
 *     成功后写一条系统消息再进会话
 *   - 联系人按拼音首字母分组，右侧字母索引
 *
 * 路由：
 *   #/app/chat              消息列表
 *   #/app/chat/new          添加朋友（搜索 → 资料 → 验证）
 *   #/app/chat/requests     新的朋友
 *   #/app/chat/<id>         和某人的对话框
 *
 * 前端不保存任何 API Key，AI 请求统一走 /.netlify/functions/chat
 * =======================================================*/
(function () {
  'use strict';

  /* ============ 0. 后端入口 ============ */
  const AI_ENDPOINT = '/.netlify/functions/chat';

  /* 接口超时（秒）：设置 → 聊天 → 接口超时，默认 60，夹在 15~90 */
  function chatTimeoutSec() {
    const v = Number(window.Miya && Miya.settings ? Miya.settings.chatTimeout : 0);
    return Math.min(90, Math.max(15, v || 60));
  }

  async function askOnce(messages, opts, sec) {
    const api = (window.Miya && Miya.api) ? Miya.api.get('chat') : {};
    const ctrl = new AbortController();
    /* 前端比后端多等 20 秒，正常情况下先由 Worker 自己判超时 */
    const timer = setTimeout(() => ctrl.abort(), (sec + 20) * 1000);
    try {
      const res = await fetch(AI_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.assign(
          { messages: messages, api: api, timeoutMs: sec * 1000 }, opts || {})),
        signal: ctrl.signal
      });
      /* 先读文本再解析：后端回 HTML 时 .json() 会失败，原因就没了 */
      const raw = await res.text().catch(() => '');
      let data = null;
      try { data = raw ? JSON.parse(raw) : null; } catch (e) { data = null; }
      if (data && data.error) return { error: data.error, message: data.message || '' };
      if (!res.ok) {
        const tip = /^\s*</.test(raw)
          ? '上游返回了 HTML（多半是网关出错）'
          : String(raw || '').replace(/\s+/g, ' ').slice(0, 120);
        return { error: 'upstream_error', message: 'HTTP ' + res.status + (tip ? ' · ' + tip : '') };
      }
      /* finish 一起带出去：length 表示被 max_tokens 截断，剧场会据此续写 */
      return { reply: (data && data.reply) || '', finish: (data && data.finish) || '' };
    } catch (err) {
      const aborted = err && err.name === 'AbortError';
      if (!aborted) console.warn('[chat] 后端函数不可用：', err);
      return { error: aborted ? 'timeout' : 'offline' };
    } finally {
      clearTimeout(timer);
    }
  }

  async function askAI(messages, opts) {
    const sec = chatTimeoutSec();
    let r = await askOnce(messages, opts, sec);
    /* 慢模型偶尔一次没赶上：开了「超时后自动重试」就再来一遍 */
    if (r && r.error === 'timeout' && Miya.settings && Miya.settings.chatRetry) {
      r = await askOnce(messages, opts, sec);
    }
    /* 空回包：多半是一次性把输出额度烧在「想一想」上了，正文一个字没剩。
       剧场、通话、日历都走这里，再要一次，别让人手点第二遍。
       很多中转站单次输出上限只有 1024/2000，直接翻倍会回 400；
       额度已经够大时原样再试，小的才抬到 1600 以内。 */
    const blank = r && !r.error && !String(r.reply || '').trim();
    if (r && (r.error === 'empty_reply' || blank)) {
      const up = Object.assign({}, opts || {});
      const mt = Number(up.maxTokens || 0);
      up.maxTokens = mt >= 900 ? mt : Math.min(1600, Math.max(700, mt ? Math.round(mt * 1.6) : 1000));
      console.warn('[chat] 回包是空的，抬到 maxTokens=' + up.maxTokens + ' 重试一次');
      r = await askOnce(messages, up, sec);
    }
    return r;
  }

  /* ---------- 长回复：被 max_tokens 截断后接着写 ----------
     开源小手机（Float 等）在正文里不写死单条字数，也不把「一条长消息」
     硬拆成固定长度；真正要做的是识别上游的 finish_reason=length，
     带上已经写出的尾巴再要一小段，直到模型自然收尾。
     这里给聊天单独留一套，别把剧场那套 scene/story 的提示词搬过来。 */
  const CHAT_LONG_MAX = 12000;   /* 单轮最多续到这么多字，避免无限续写 */
  const CHAT_LONG_TRIES = 4;     /* 最多补 4 次，每次仍按当前 maxTokens 走 */

  function isCutFinish(finish) {
    const s = String(finish || '').trim().toLowerCase();
    return s === 'length' || s === 'max_tokens'
      || s === 'max_output_tokens' || s === 'max_completion_tokens';
  }

  /* 续写只带 system、最后一条 user、已经写出的尾巴。
     不带整段历史：上下文越长，补写越容易被旧话题带跑，也更容易撞上下文上限。 */
  function chatContinueMessages(messages, written) {
    const sys = (messages || []).filter((m) => m && m.role === 'system');
    const lastUser = (messages || []).filter((m) => m && m.role === 'user').slice(-1);
    const tail = String(written || '').slice(-1400);
    return sys.concat(lastUser, [
      { role: 'assistant', content: tail },
      {
        role: 'user',
        content: '（接着上面最后一句继续往下写。不要重复已经写过的内容，不要重新开头，' +
          '不要解释你在续写；只输出后面还没说完的话。）'
      }
    ]);
  }

  /* 两段正文拼接：上一段没收尾就直接接，收尾了就空一行，别把句子粘死 */
  function joinChatReply(a, b) {
    const x = String(a == null ? '' : a);
    const y = String(b == null ? '' : b).replace(/^\s+/, '');
    if (!x) return y;
    if (!y) return x;
    const end = x.slice(-1);
    return x + (/[。！？!?…；;”"』」）)]/.test(end) ? '\n\n' : '') + y;
  }

  /* 流式：边收边把整行交出去，一整行就是一颗气泡。
     上游不吃流式就直接报错回去，调用方退回整段模式。 */
  async function askStream(messages, opts, onLine) {
    const api = (window.Miya && Miya.api) ? Miya.api.get('chat') : {};
    const ctrl = new AbortController();
    let lastAt = Date.now();
    /* 不再按总时长掐表，改成「多久没新数据」：慢可以慢，卡住就断。
       窗口跟着「接口超时」走，别写死 45 秒 —— 上下文长的时候首字就是慢。 */
    const idleMs = (chatTimeoutSec() + 10) * 1000;
    const watch = setInterval(() => {
      if (Date.now() - lastAt > idleMs) ctrl.abort();
    }, 1500);
    let full = '';
    let line = '';
    let finish = '';
    try {
      const res = await fetch(AI_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.assign(
          { messages: messages, api: api, stream: true }, opts || {})),
        signal: ctrl.signal
      });
      /* 有的中转站不认 stream：照样回 200 + 一整段 JSON，甚至回 HTML。
         这种不能当 SSE 读 —— 原来会把整段当成「没有 data: 行」直接吞掉，
         结果上游明明回成功了，前端却报「没拿到回包」。先看 content-type。 */
      const ctype = String(res.headers.get('content-type') || '').toLowerCase();
      const isSSE = ctype.indexOf('text/event-stream') >= 0;
      if (!res.ok || !res.body || (ctype && !isSSE)) {
        const raw = await res.text().catch(() => '');
        let data = null;
        try { data = raw ? JSON.parse(raw) : null; } catch (e) { data = null; }
        /* 上游没走流，但整段拿回来了：直接当结果用，别让用户白等一轮 */
        if (data && typeof data.reply === 'string' && data.reply) {
          return { reply: data.reply, finish: data.finish || '', streamed: false };
        }
        const snippet = String(data && (data.message || data.error)
          || (/^\s*</.test(raw) ? '上游返回了 HTML（多半是网关出错）' : raw)
          || '').replace(/\s+/g, ' ').slice(0, 140);
        return {
          error: (data && data.error)
            || (res.ok ? 'not_stream' : (/^\s*</.test(raw) ? 'upstream_error' : ('http_' + res.status))),
          message: snippet ? ('HTTP ' + res.status + ' · ' + snippet) : '',
          got: full
        };
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      let done = false;
      while (!done) {
        const step = await reader.read();
        if (step.done) break;
        lastAt = Date.now();
        buf += dec.decode(step.value, { stream: true });
        let cut;
        while ((cut = buf.indexOf('\n')) >= 0) {
          const raw = buf.slice(0, cut).replace(/\r$/, '').trim();
          buf = buf.slice(cut + 1);
          if (!raw || raw.slice(0, 5) !== 'data:') continue;
          const pay = raw.slice(5).trim();
          if (!pay || pay === '[DONE]') { if (pay === '[DONE]') done = true; continue; }
          let j = null;
          try { j = JSON.parse(pay); } catch (e) { continue; }
          const ch = (j && j.choices && j.choices[0]) || null;
          /* 有些中转只在最后一个空 delta 里带 finish_reason；先收下，
             再决定要不要把当前这半行落成气泡。 */
          if (ch && ch.finish_reason) finish = String(ch.finish_reason);
          if (j && j.finish_reason) finish = String(j.finish_reason);
          const piece = (ch && ((ch.delta && ch.delta.content) || (ch.message && ch.message.content))) || '';
          if (!piece) continue;
          full += piece;
          line += piece;
          let nl;
          while ((nl = line.indexOf('\n')) >= 0) {
            const seg = line.slice(0, nl).trim();
            line = line.slice(nl + 1);
            if (seg) onLine(seg, false);
          }
          if (line.trim()) onLine(line.trim(), true);
        }
        if (done) break;
      }
      if (line.trim()) onLine(line.trim(), false);
      return { reply: full, finish: finish };
    } catch (err) {
      const aborted = err && err.name === 'AbortError';
      return { error: aborted ? 'timeout' : 'offline', got: full };
    } finally {
      clearInterval(watch);
    }
  }

  /* 人设 → system prompt。规则写死几条，能明显压掉「AI 味」 */
  function systemPrompt(c) {
    const bits = ['你正在扮演「' + (c.name || '一个人') + '」，用手机和「' + ME.name + '」聊天。'];
    if (c.persona) bits.push('【人设】\n' + c.persona);
    if (c.personality) bits.push('【性格】\n' + c.personality);
    if (c.briefPersona) bits.push('【关系摘要】\n' + c.briefPersona);
    if (c.tags && c.tags.length) bits.push('【标签】' + c.tags.join('、'));
    bits.push([
      '【聊天规则】',
      '1. 你正在用微信跟对方聊天，你在输入框里打字，发出去的只有消息气泡里的文字，除此以外什么都不发送。',
      '2. 只能写要发出去的话。不要写心理描写、环境描写、动作描写，不要写旁白，不要加括号、星号，不要用任何 markdown 标记。',
      '3. 一条消息独立成行，消息与消息之间空一行。回复的条数和单条字数都不设死限：想只回一个字、一个问号、一串“哈哈哈”，就只发那么点；想把一件事讲完、安慰人、解释清楚、吐槽一段经历，就把话说完。可以是一条长消息，也可以分成几条，不要为了显得像真人故意砍碎，也不要为了省事把很多话硬塞进一条。',
      '4. 像真人打字：短句、口语，可以有「嗯」「啊」「哦」「哈哈」「……」这类语气词，也可以有「说实话」「你别嫌我啰嗦」这种口头衔接。',
      '5. 顺着对方的话头往下接，可以接梗、轻轻调侃、说自己的情绪，不要每句都端着客服腔，也不要每句都用反问收尾。',
      '6. 不知道就承认不知道，不要含糊带过；不编造设定以外的身份、经历和能力。没做过的事不假装做过，做不到的事不假装做得到。不要复述对方刚说过的话，不要提你是 AI、模型或任何产品名。'
    ].join('\n'));
    if (c && c.memo && c.memo.text) {
      bits.push('【长期记忆】\n以下是你们之前发生过的事，聊到相关的地方可以自然带出来，但不要整段复述：\n' + c.memo.text);
    }
    return bits.join('\n\n');
  }

  /* 把一条回包拆成几颗独立气泡：一条消息一行。单行就是一颗完整气泡 */
  function splitBubbles(text) {
    if (window.Miya && Miya.Alive) return Miya.Alive.bubbles(text, arguments[1] || '');
    const raw = String(text == null ? '' : text).replace(/\r/g, '').trim();
    if (!raw) return [];
    return raw.split(/\n+/).map((s) => s.trim()).filter(Boolean);
  }

  /* 论文本里的 [表情:名字] 转成真正的表情消息；普通文字原样保留。 */
  function replySegments(bubbles) {
    const out = [];
    (bubbles || []).forEach((line) => {
      const clean = stripTimePrefix(line);
      const parts = (window.Miya && Miya.Stickers)
        ? Miya.Stickers.split(clean)
        : [{ type: 'text', text: String(clean == null ? '' : clean) }];
      parts.forEach((part) => {
        if (part.type === 'sticker') out.push(part);
        else if (part.text && part.text.trim()) out.push({ type: 'text', text: part.text.trim() });
      });
    });
    return out;
  }

  /* 对方主动发图：模型只写 [图片:画面描述] 这一行，前端生成图后再落成图片气泡。
     只认整行标记，避免把正文里随口提到的「图片」也当成指令。 */
  const IMG_LINE = /^[ \t]*[\[【]\s*(?:发)?(?:图片|照片)\s*[:：]\s*([^\]\n】]{1,160})\s*[\]】]\s*$/m;
  const IMG_HEAD = /^[ \t]*[\[【]\s*(?:发)?(?:图片|照片)\s*[:：]/;

  function takeImageScene(text) {
    let scene = '';
    const clean = String(text == null ? '' : text).replace(IMG_LINE, (m, desc) => {
      if (!scene) scene = String(desc || '').trim().slice(0, 160);
      return '';
    }).replace(/\n{3,}/g, '\n\n').trim();
    return { text: clean, scene: scene };
  }

  /* 对方回包落地：文字 / 表情混排时，状态栏和时间只挂在最后一条上。 */
  function makeTheirsMessages(bubbles, parsed, AL, at, active) {
    const segs = replySegments(bubbles);
    if (!segs.length) return [];
    const out = [];
    segs.forEach((seg, k) => {
      const last = k === segs.length - 1;
      if (seg.type === 'sticker') {
        out.push({
          from: 'them', type: 'sticker',
          img: seg.sticker.src,
          name: seg.sticker.name,
          pack: seg.sticker.pack,
          stickerId: seg.sticker.id,
          meaning: seg.sticker.meaning || seg.sticker.name,
          st: last ? ((AL && AL.panel) || (parsed && parsed.status) || stateChip(AL)) : '',
          inner: last ? ((AL && AL.inner) || (parsed && parsed.inner) || '') : '',
          think: last ? ((parsed && parsed.think) || '') : '',
          t: nowText(), ts: at + k,
          active: !!(active && last)
        });
      } else {
        out.push({
          from: 'them', type: 'text', text: seg.text,
          st: last ? ((AL && AL.panel) || (parsed && parsed.status) || stateChip(AL)) : '',
          inner: last ? ((AL && AL.inner) || (parsed && parsed.inner) || '') : '',
          think: last ? ((parsed && parsed.think) || '') : '',
          t: nowText(), ts: at + k,
          active: !!(active && last)
        });
      }
    });
    return out;
  }

  /* ============ 看图：把「我刚发的这张图」缩小后带给模型 ============ */
  const VISION_MAX = 1024;

  function shrinkImage(url, max) {
    return new Promise((resolve) => {
      try {
        const img = new Image();
        img.onload = () => {
          try {
            const w = img.naturalWidth || img.width || 1;
            const h = img.naturalHeight || img.height || 1;
            const k = Math.min(1, (max || VISION_MAX) / Math.max(w, h));
            const cv = document.createElement('canvas');
            cv.width = Math.max(1, Math.round(w * k));
            cv.height = Math.max(1, Math.round(h * k));
            const g = cv.getContext('2d');
            g.fillStyle = '#fff';
            g.fillRect(0, 0, cv.width, cv.height);
            g.drawImage(img, 0, 0, cv.width, cv.height);
            resolve(cv.toDataURL('image/jpeg', 0.82));
          } catch (e) { resolve(url); }
        };
        img.onerror = () => resolve('');
        img.src = url;
      } catch (e) { resolve(''); }
    });
  }

  /* 最近一张我发的图，只要中间没隔着对方的消息就带上。
     允许「图 + 一句说明」：图片发完再补文字，不能把图直接丢掉。 */
  async function attachLastImage(messages, c) {
    const list = (c && c.messages) || [];
    const floor = Math.max(0, list.length - 8);
    let img = null;
    for (let i = list.length - 1; i >= floor; i--) {
      const m = list[i];
      if (!m) continue;
      if (m.from !== 'me') break;
      if (m.type === 'image' && (m.img || m.imgId)) { img = m; break; }
      if (m.type === 'file') break;
      /* 文字不打断：可能是图后面补的一句说明，继续往前找 */
    }
    if (!img) return false;
    const last = messages[messages.length - 1];
    if (!last || last.role !== 'user') return false;
    if (Array.isArray(last.content)) return false;
    /* 新图片只存 imgId，真正的大图在 IndexedDB 里，先取回来再给模型看 */
    let src = img.img || '';
    if (!src && img.imgId) {
      try { src = await mediaGet(img.imgId); } catch (e) { src = ''; }
    }
    if (!src) {
      const old = typeof last.content === 'string' ? last.content : '';
      last.content = old + '\n（这张图没有成功传给模型，你看不到图；不要假装看过，按文字回。）';
      return false;
    }
    const small = await shrinkImage(src, VISION_MAX);
    if (!small) {
      const old = typeof last.content === 'string' ? last.content : '';
      last.content = old + '\n（这张图没有成功传给模型，你看不到图；不要假装看过，按文字回。）';
      return false;
    }
    const cap = String(last.content == null ? '' : last.content)
      .replace(/（发了一条图片）/g, '').trim();
    const note = '（这是我刚发给你的一张图，先看清图里是什么，再顺着聊）';
    last.content = [
      { type: 'text', text: (cap && cap !== '（发了一条图片）' ? cap + '\n' : '') + note },
      { type: 'image_url', image_url: { url: small } }
    ];
    return true;
  }

  /* ============ 做文档：你要一份文件，就真的做一份 ============ */
  const DOC_ASK = /(写|做|整理|生成|拟|列|搞|出)(一)?(份|个|张|篇|套).{0,12}(文档|文件|报告|清单|表格|方案|总结|说明|攻略|计划|简历|合同|笔记|大纲|纪要|论文|作业)/;
  const DOC_WORD = /(word|docx|markdown|\.md\b|txt|文档文件)/i;

  async function makeDoc(c, ask) {
    const recent = (c.messages || []).slice(-8)
      .filter((m) => m.type === 'text')
      .map((m) => (m.from === 'me' ? ME.name : (c.note || c.name)) + '：' + String(m.text || ''))
      .join('\n');
    const sys = [
      '你是「' + (c.name || 'TA') + '」，现在要给「' + ME.name + '」做一份文档文件。',
      '只输出文档正文，用 markdown 写：第一行是 # 一级标题，之后按需要分小节、列要点。',
      '不要开场白、不要说明你在做什么、不要用代码块把全文包起来，不要写「以下是」。',
      '内容要具体、能直接用，500~1200 字。'
    ].join('\n');
    const user = [
      c.persona ? '【你的设定】' + c.persona : '',
      c.personality ? '【你的性格】' + c.personality : '',
      '【对方的要求】' + ask,
      recent ? '【最近聊到】\n' + recent : ''
    ].filter(Boolean).join('\n');

    const r = await askAI([
      { role: 'system', content: sys },
      { role: 'user', content: user }
    ], { maxTokens: 1600 });
    if (!r || !r.reply) return null;

    const text = String(r.reply)
      .replace(/^\s*```[a-zA-Z]*\s*\n?/, '').replace(/\n?```\s*$/, '').trim();
    if (!text) return null;

    const head = (text.match(/^#\s+(.+)$/m) || [null, ''])[1] || '';
    const title = (head || text.split('\n')[0] || '文档').replace(/^#+\s*/, '').trim().slice(0, 20) || '文档';
    const name = title.replace(/[\\/:*?"<>|]/g, '') + '.md';
    const size = new Blob([text]).size;
    return {
      name: name, size: size, mime: 'text/markdown',
      data: 'data:text/markdown;charset=utf-8,' + encodeURIComponent(text)
    };
  }

  /* 角色级开关的三态解析：显式写了就用角色的，没写过就落回设置页的全局默认。
     对应「设置 → 聊天」里的三个开关，以及「聊天信息」里的同名开关。 */
  const OPT_GLOBAL = { status: 'showStatus', thinking: 'showThink', typewriter: 'typewriter' };

  function optOn(c, key) {
    const raw = c ? c[key] : undefined;
    if (raw !== undefined && raw !== null) {
      return (key === 'thinking') ? !!raw : raw !== false;
    }
    const g = (window.Miya && Miya.settings) ? Miya.settings[OPT_GLOBAL[key]] : undefined;
    if (g === undefined) return key !== 'thinking';
    return !!g;
  }

  /* 按字数预算从最新往回裁历史，比固定 14 轮更贴 token 预算：
     - 至少保留最后 2 条，避免上下文被系统提示挤空
     - 首条若是 assistant 就丢掉，免得部分接口要求 user 开头 */
  function trimHistory(messages, budget) {
    const flat = (messages || [])
      .filter((m) => m.type !== 'system')
      .map((m) => ({
        role: m.from === 'me' ? 'user' : 'assistant',
        content: m.type === 'text'
          ? stripTimePrefix(m.text || '')
          : m.type === 'sticker'
            ? '（发了一张表情包：' + (m.name || '表情') +
              (m.meaning && m.meaning !== m.name ? '，意思是：' + m.meaning : '') + '）'
            : '（发了一条' + (m.type === 'voice' ? '语音' : m.type === 'transfer' ? '转账' : '图片') + '）',
        /* 真实发送时间：世界层给最近几条历史加「[昨天 21:03]」前缀用 */
        ts: typeof m.ts === 'number' ? m.ts : 0
      }));

    /* 连发的几个气泡是「一句话被拆成几条」，不是几个回合。
       不合并的话，模型只当最后一条是这轮的用户发言，前面几条直接被忽略；
       合并之后 role 也自然交替，部分要求严格交替的接口不会再挑刺。 */
    const turns = [];
    flat.forEach((m) => {
      const prev = turns[turns.length - 1];
      if (prev && prev.role === m.role) {
        prev.content = (prev.content ? prev.content + '\n' : '') + m.content;
        if (m.ts) prev.ts = m.ts;
      } else {
        turns.push({ role: m.role, content: m.content, ts: m.ts });
      }
    });

    const kept = [];
    let total = 0;
    for (let i = turns.length - 1; i >= 0; i--) {
      const len = turns[i].content.length;
      if (kept.length >= 2 && total + len > budget) break;
      total += len;
      kept.unshift(turns[i]);
    }
    while (kept.length && kept[0].role === 'assistant') kept.shift();
    return kept;
  }

  function appendStickerPrompt(messages) {
    if (!messages || !messages.length) return messages;
    const text = (window.Miya && Miya.Stickers) ? Miya.Stickers.systemPrompt() : '';
    if (!text) return messages;
    if (!messages[0] || messages[0].role !== 'system') messages.unshift({ role: 'system', content: '' });
    if (messages[0].content.indexOf('【表情包】') >= 0) return messages;
    messages[0].content = String(messages[0].content || '') + '\n\n' + text;
    return messages;
  }

  /* ============ 0.5 记忆 / 主动行为 的常量与小工具 ============ */
  const MEMO_TURNS_DEFAULT = 20;      /* 多少回合自动总结一次 */
  const MEMO_TURNS_MIN = 4;
  const NUDGE_SEC_DEFAULT = 60;       /* 发完最后一条后，第一次主动开口等多少秒 */
  const NUDGE_STOPS = [10, 30];       /* 之后第 10 分钟、第 30 分钟各再来一次 */

  /* 主动行为的状态单独存在两个小 key 里：
     tick 每十几秒跑一次，只读这两个小对象，不去碰整张联系人表（里面可能有几 MB 的图） */
  const NUDGE_KEY = 'chat.nudge.v1';
  const POST_KEY = 'chat.post.v1';
  let liveThread = null;              /* 当前打开的那个会话，主动消息好直接刷进去 */
  let liveShell = null;               /* 当前停在「消息」列表时，好把新消息和未读点画上去 */

  const readMap = (key) => {
    const v = Miya.store.get(key, {});
    return (v && typeof v === 'object' && !Array.isArray(v)) ? v : {};
  };
  const writeMap = (key, v) => { Miya.store.set(key, v); };

  function nudgeSet(id, patch) {
    const all = readMap(NUDGE_KEY);
    all[id] = Object.assign({}, all[id] || {}, patch);
    writeMap(NUDGE_KEY, all);
  }
  function nudgeDrop(id) {
    const all = readMap(NUDGE_KEY);
    if (!all[id]) return;
    delete all[id];
    writeMap(NUDGE_KEY, all);
  }
  function postSet(id, patch) {
    const all = readMap(POST_KEY);
    all[id] = Object.assign({}, all[id] || {}, patch);
    writeMap(POST_KEY, all);
  }

  /* 状态栏那一行：模型这轮报的四组数值 + 「在哪儿」，拼成气泡下面那颗小药丸。
     活人感契约让 TA 吐的是 [好感度:62][占有欲:31][焦虑值:58][倦怠值:20] 在：桌面，
     没有 [状态栏] 块，所以不能只等 panel —— 直接从数值拼。 */
  const STATE_NAME = { '好感度': '好感', '占有欲': '占有', '焦虑值': '焦虑', '倦怠值': '倦怠' };
  function stateChip(AL) {
    if (!AL) return '';
    const st = AL.state || {};
    const bits = [];
    Object.keys(STATE_NAME).forEach((k) => {
      const v = st[k];
      if (typeof v === 'number' && isFinite(v)) bits.push(STATE_NAME[k] + v);
    });
    if (AL.place) bits.push('在' + AL.place);
    return bits.join(' · ');
  }

  /* 聊天页气泡下面那颗状态栏是「这一轮实际报出来的数」，
     聊天信息页却只读 Alive 的持久化状态。本地存储写满时那边的
     merge 会静默失败，两处就会对不上：气泡显示好感 62，信息页还是 50。
     所以信息页先从最近一条 TA 消息的 st 里取数，再退回持久化状态。 */
  function stateFromMessages(c) {
    const list = (c && c.messages) || [];
    for (let i = list.length - 1; i >= 0; i--) {
      const m = list[i];
      if (!m || m.from !== 'them' || !m.st) continue;
      const got = {};
      const re = /(好感度?|占有欲?|焦虑值?|倦怠值?)\s*[：:]?\s*(\d+(?:\.\d+)?)/g;
      let hit;
      while ((hit = re.exec(String(m.st)))) {
        const key = hit[1].indexOf('好感') === 0 ? '好感度'
          : hit[1].indexOf('占有') === 0 ? '占有欲'
            : hit[1].indexOf('焦虑') === 0 ? '焦虑值' : '倦怠值';
        got[key] = Math.max(0, Math.min(100, Math.round(Number(hit[2]))));
      }
      if (Object.keys(got).length) return got;
    }
    return null;
  }

  /* 老版本留下的 [状态]/[内心] 原始行。
     正常回包会被 parseReply / Alive.ingest 剥掉，但旧聊天记录里
     已经落库的那些不会自己消失；这里在显示和历史迁移时兜底清掉。 */
  function isRawMetaMsg(m) {
    if (!m || m.type !== 'text' || m.from !== 'them') return false;
    const s = String(m.text || '').trim();
    return /^[\[【]状态(?:栏)?[\]】]/.test(s)
      || /^[\[【]内心[\]】]/.test(s)
      || /^[\[【](?:好感度|占有欲|焦虑值|倦怠值)[\]】]?\s*[：:]/.test(s);
  }

  /* 模型有时会照着历史里的时间标注，把「[今天 19:03]」也写进回复。
     新回包由 world.js 的清理规则剥掉；这里负责把旧记录和显示层兜底。 */
  function stripTimePrefix(s) {
    return String(s == null ? '' : s).replace(
      /^[ \t]*[\[【](?:今天|昨天|前天|[0-9]+[ \t]*天前|[0-9]{1,2}月[0-9]{1,2}日)[ \t]+[0-9]{1,2}:[0-9]{2}[\]】][ \t]*/gm,
      ''
    ).trim();
  }

  /* 把旧记录里的状态行并到前一条 TA 消息上，再把这些原始行删掉。
     只处理 from:them 的整行标记，不动对方正常说的话。 */
  function scrubLegacyMeta(t) {
    if (!t || !Array.isArray(t.messages)) return false;
    const list = t.messages;
    const out = [];
    let changed = false;
    list.forEach((m) => {
      if (m && m.from === 'them' && typeof m.text === 'string') {
        const clean = stripTimePrefix(m.text);
        if (clean !== m.text) { m.text = clean; changed = true; }
      }
      if (!isRawMetaMsg(m)) { out.push(m); return; }
      const s = String(m.text || '').trim();
      let prev = null;
      for (let j = out.length - 1; j >= 0; j--) {
        const p = out[j];
        if (!p) continue;
        if (p.from === 'them' && p.type !== 'system') { prev = p; break; }
        if (p.from === 'me') break;
      }
      if (prev) {
        if (/^[\[【]状态(?:栏)?[\]】]/.test(s)) {
          if (!prev.st) prev.st = s.replace(/^[\[【]状态(?:栏)?[\]】]\s*[：:]?\s*/, '').trim();
        } else if (/^[\[【]内心[\]】]/.test(s)) {
          if (!prev.inner) prev.inner = s.replace(/^[\[【]内心[\]】]\s*/, '').trim();
        } else if (!prev.st) {
          prev.st = s.replace(/[\[【\]】]/g, '').replace(/[：:]/g, ':').replace(/\s+/g, ' ').trim();
        }
      }
      changed = true;
    });
    if (changed) t.messages = out;
    return changed;
  }

  /* 一条消息压成一句话，摘要和旁白都用它 */
  function briefOf(m) {
    if (!m) return '';
    if (m.type === 'text') return stripTimePrefix(m.text || '');
    if (m.type === 'voice') return '[语音]';
    if (m.type === 'image') return '[图片]';
    if (m.type === 'sticker') return '[表情:' + (m.name || '表情') + ']';
    if (m.type === 'file') return '[文件] ' + (m.name || '');
    if (m.type === 'red') return '[红包] ' + (m.note || '');
    if (m.type === 'location') return '[位置] ' + (m.place || '');
    if (m.type === 'system') return '';
    return '[' + (m.type || '消息') + ']';
  }

  /* 记忆挂在联系人身上：{ text, upto, uptoAt, turns, ts }
     upto   = 已经总结到第几条消息（老字段，留着兼容）
     uptoAt = 最后一条被总结的消息的 ts —— 真正的游标，删了消息也不会错位
     turns  = 距上次整理又聊了几回合 */
  function memoOf(c) {
    if (!c.memo || typeof c.memo !== 'object') c.memo = { text: '', upto: 0, uptoAt: 0, turns: 0, ts: 0 };
    if (typeof c.memo.text !== 'string') c.memo.text = '';
    if (typeof c.memo.upto !== 'number') c.memo.upto = 0;
    if (typeof c.memo.uptoAt !== 'number') c.memo.uptoAt = 0;
    if (typeof c.memo.turns !== 'number') c.memo.turns = 0;
    return c.memo;
  }

  /* 第一条「还没被总结」的消息在 messages 里的下标。
     优先按 ts 找：这样即使中间删过消息，也不会把已总结的再喂一遍、或漏掉后面的。
     老数据只有 upto（条数）就先换算成 ts；换算不出来才退回按条数。 */
  function memoCursor(c, memo) {
    const list = (c && c.messages) || [];
    const m = memo || memoOf(c || {});
    const at = typeof m.uptoAt === 'number' ? m.uptoAt : 0;
    if (at > 0) {
      const i = list.findIndex((x) => x && (x.ts || 0) > at);
      return i < 0 ? list.length : i;
    }
    const n = Math.min(m.upto || 0, list.length);
    if (n > 0) {
      const pivot = list[n - 1];
      if (pivot && pivot.ts) {
        m.uptoAt = pivot.ts;
        const i = list.findIndex((x) => x && (x.ts || 0) > pivot.ts);
        return i < 0 ? list.length : i;
      }
    }
    return n;
  }

  /* 记忆整理到哪了：有 ts 就说「今天 21:03」，老数据退回「第 N 条」 */
  function memoMark(c, memo) {
    const at = memo && memo.uptoAt;
    if (at && window.Miya && Miya.World && Miya.World.stampText) {
      try { return Miya.World.stampText(at, (c && c.timeZone) || ''); } catch (e) {}
    }
    return '第 ' + ((memo && memo.upto) || 0) + ' 条消息';
  }

  /* ============ 1. 数据 ============ */
  /* Miya.store 内部会加 miya. 前缀，这里只写后半段 */
  const KEY = 'chat.contacts.v5';
  const REQ_KEY = 'chat.requests.v1';
  /* 名字跟着「设置 → 我的身份」走。用取值器，免得模块加载时就把名字定死，
     用户在设置里改完不用重进应用 */
  const ME = {
    id: 'me',
    face: '我',
    get name() {
      return (window.Miya && window.Miya.Identity) ? window.Miya.Identity.name() : '(^_^)';
    }
  };

  const esc = (s) => Miya.esc(s == null ? '' : s);
  const nowText = () => Miya.hhmm(new Date());

  /* 拍立得比例 / 尺寸常量：与 float 的 POLAROID_RATIOS、POLAROID_SIZE_WIDTHS 对齐 */
  const POLAROID_RATIOS = [
    { id: '1:1', w: 1, h: 1 },
    { id: '3:4', w: 3, h: 4 },
    { id: '4:3', w: 4, h: 3 },
    { id: '16:9', w: 16, h: 9 },
    { id: '9:16', w: 9, h: 16 }
  ];
  const SIZE_LABELS = [
    { id: 'random', label: '随机' },
    { id: 'small', label: '小' },
    { id: 'medium', label: '中' },
    { id: 'large', label: '大' }
  ];

  /* 字段归一化：兼容旧版本存下来的 number / ratio / size */
  function normalizeContact(c) {
    const o = Object.assign({}, c);
    o.avatar = o.avatar || o.photo || '';
    o.wechatID = o.wechatID || o.number || '';
    o.tags = Array.isArray(o.tags) ? o.tags.slice() : [];
    o.timeZone = o.timeZone || '';
    if (typeof o.polaroidStyle !== 'number') {
      const i = POLAROID_RATIOS.map((r) => r.id).indexOf(o.ratio);
      o.polaroidStyle = i < 0 ? 0 : i;
    }
    if (!o.polaroidSize) {
      const m = { '随机': 'random', '小': 'small', '中': 'medium', '大': 'large' };
      o.polaroidSize = m[o.size] || 'random';
    }
    o.imageX = typeof o.imageX === 'number' ? o.imageX : 50;
    o.imageY = typeof o.imageY === 'number' ? o.imageY : 50;
    o.imageZoom = typeof o.imageZoom === 'number' ? o.imageZoom : 1;
    o.persona = o.persona || '';
    o.personality = o.personality || '';
    o.briefPersona = o.briefPersona || '';
    o.createdAt = o.createdAt || o.ts || Date.now();
    o.updatedAt = o.updatedAt || o.ts || Date.now();
    o.auto = o.auto !== false;
    return o;
  }

  /* localStorage 只有 5MB 左右。聊天记录、图片、语音都塞在里面时，
     setItem 会直接抛配额错误，旧代码却只 console.warn，然后 renderLog()
     又从 localStorage 读回旧数据——刚发的那条就被“吃”掉了。
     这里做两件事：写失败时把最新列表留在内存里继续显示，并自动把
     历史图片/语音搬到 IndexedDB，腾出空间后再落盘。 */
  let volatileContacts = null;
  let quotaToastAt = 0;
  let mediaCompactStarted = false;

  function warnQuotaOnce() {
    if (Date.now() - quotaToastAt < 15000) return;
    quotaToastAt = Date.now();
    try {
      Miya.toast('本地存储满了：这条先留在页面里，别刷新；正在清理旧图片/语音');
    } catch (e) {}
  }

  const load = () => {
    if (volatileContacts) return volatileContacts;
    if (window.Miya && Miya.D1Sync && Miya.D1Sync.readContacts) return Miya.D1Sync.readContacts();
    return (Miya.store.get(KEY, []) || []).map(normalizeContact);
  };

  const save = (list) => {
    if (window.Miya && Miya.D1Sync) {
      Miya.D1Sync.saveContacts(list);
      volatileContacts = null;
      return true;
    }
    const ok = Miya.store.set(KEY, list);
    if (ok) {
      volatileContacts = null;
      return true;
    }
    volatileContacts = list;
    warnQuotaOnce();
    if (!mediaCompactStarted) {
      mediaCompactStarted = true;
      Promise.resolve().then(() => compactLegacyMedia()).catch(() => {});
    }
    return false;
  };
  const findContact = (list, id) => list.filter((c) => c.id === id)[0];

  /* 可搜索到的人。
     现在留空：一开始没有任何联系人，名字由你自己建。
     以后接了后端搜索（像 float 的角色库），把搜索结果塞进这里即可，
     搜索 → 详细资料 → 朋友验证 三段流程不用改。 */
  const POOL = [];

  /* ============ 2. 小工具 ============ */
  const initial = (name) => {
    const s = String(name || '?').trim();
    return s ? s.slice(0, 1) : '?';
  };

  function hash(s) {
    let h = 0;
    s = String(s || '');
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return Math.abs(h);
  }

  function faceOf(c) {
    const raw = String((c && c.cls) || '');
    if (/^is-[abc]$/.test(raw)) return raw;
    return 'is-' + 'abc'[hash(c && c.id) % 3];
  }

  function summary(c) {
    const list = c.messages || [];
    if (!list.length) return c.wechatID ? ('WECHAT ' + c.wechatID) : '还没有聊过';
    const m = list[list.length - 1];
    if (m.type === 'system') return m.text;
    if (m.type === 'voice') return '[语音] ' + (m.dur || '') + '"';
    if (m.type === 'transfer') return '[转账] ' + m.amount;
    return (m.from === 'me' ? '我: ' : '') + m.text;
  }

  const lastTime = (c) => {
    const list = c.messages || [];
    return list.length ? list[list.length - 1].t : '';
  };

  function sorted(list) {
    return list.slice().sort((a, b) => {
      if (!!b.pinned !== !!a.pinned) return b.pinned ? 1 : -1;
      const am = (a.messages || []).length ? 1 : 0;
      const bm = (b.messages || []).length ? 1 : 0;
      if (bm !== am) return bm - am;
      return (b.ts || 0) - (a.ts || 0);
    });
  }

  function emptyBox(title, hint) {
    return '<div class="oq-empty"><div>' + esc(title) + '</div><div>' + esc(hint) + '</div></div>';
  }

  function avatar(c, extra) {
    const cls = 'oq-face ' + faceOf(c) + (extra ? ' ' + extra : '');
    if (c && c.avatar) {
      return '<span class="' + cls + '"><img class="oq-face-img" src="' + esc(c.avatar) + '" alt=""></span>';
    }
    return '<span class="' + cls + '">' + esc(initial(c ? c.name : '?')) + '</span>';
  }

  /* 自己的脸：身份卡里传过头像就用头像，否则退回「我」字（或调用方给的字） */
  function meFace(fallback) {
    const av = (window.Miya && Miya.Identity && Miya.Identity.avatar()) || '';
    return av ? '<img class="oq-face-img" src="' + esc(av) + '" alt="">' : esc(fallback || ME.face);
  }

  /* 设置里改完身份，列表页顶栏立刻跟着换，不用退出重进 */
  let meHeadBound = false;
  function bindMeHead() {
    if (meHeadBound) return;
    meHeadBound = true;
    window.addEventListener('user-identity-updated', () => {
      const f = document.querySelector('.oq-host .oq-home');
      if (f) f.innerHTML = meFace();
      const nm = document.querySelector('.oq-host .oq-me-name');
      if (nm && nm.firstChild && nm.firstChild.nodeType === 3) nm.firstChild.nodeValue = ME.name;
    });
  }

  /* 拼音首字母：姓名常用字静态表，查不到归 # */
  const PY_SOURCE = {
    A: '阿安艾爱敖奥',
    B: '白百柏班包宝鲍贝卞别宾冰波伯卜步毕边炳博',
    C: '蔡曹岑柴常畅超陈成程池迟崔春楚储从丛淳传纯慈聪',
    D: '戴单党邓狄刁丁董窦杜段端道德东冬旦迪典定栋都豆顿',
    E: '鄂恩',
    F: '范方房费冯凤符傅付富斐枫芳飞芬峰锋',
    G: '甘高葛耿弓龚宫顾关管桂郭国谷古固冠光广果',
    H: '韩郝何贺洪侯胡花华黄惠慧海涵汉航浩禾荷恒红宏虹虎化淮欢环辉汇会',
    J: '姬纪季冀贾简江姜蒋焦解金靳景敬居鞠佳嘉建剑娇杰洁捷今津瑾京晶静久菊娟君俊',
    K: '康孔寇匡邝柯可克凯楷珂科坤',
    L: '赖蓝郎劳雷冷黎李厉利连莲梁廖林凌刘柳龙娄卢鲁陆路吕罗骆洛乐兰岚朗蕾莉丽礼力立联良亮列琳铃玲领流六露璐伦',
    M: '马麦满毛茅梅孟米苗闵明莫牟穆玛曼漫芒茂眉美蒙梦迷密绵敏铭模默木沐',
    N: '那纳南倪聂宁牛农努娜乃奈男楠妮年念凝妞暖诺',
    O: '欧区',
    P: '潘庞裴彭皮平蒲濮浦培佩朋鹏品萍朴',
    Q: '戚齐祁钱强乔秦邱秋屈曲权全泉青清晴庆琼群琪琦启千茜倩巧芹琴沁卿',
    R: '冉饶任荣容阮芮瑞蕊仁日融如茹汝锐润',
    S: '萨赛桑沙山商尚邵佘申沈盛施石时史舒帅双水司松宋苏孙索素思斯四随岁穗莎珊善少绍深生圣诗世守书树霜顺硕丝',
    T: '谈谭汤唐陶滕田佟童涂屠泰太棠涛桃特天甜亭婷彤桐同图团',
    W: '万汪王卫魏温文翁巫邬吴伍武韦惟维伟纬未蔚味渭慰雯婉望',
    X: '西奚习席夏鲜向项萧肖谢辛邢幸熊徐许薛旬雪璇轩宣玄学勋迅秀修欣心新星兴行杏雄旭绪续',
    Y: '严言阎颜晏杨姚叶易殷尹应尤于余俞虞禹郁喻元袁岳云恽亚雅燕阳洋遥耀野业一衣依仪宜义艺忆亦奕益毅音银印英莹颖影永勇优幽悠友有又右幼愉宇雨语玉育裕誉渊缘远苑月悦越芸韵',
    Z: '曾查翟詹章张赵甄郑支钟周朱诸祝庄卓邹祖左宗紫子自字梓竹主珠柱转壮准琢姿资滋总纵走族钻最尊佐作坐座'
  };

  /* 常用字补充表：称呼、日常字、常见名用字，减少落到 # 的情况 */
  const PY_EXTRA = {
    A: '啊哎唉唉俺按暗昂',
    B: '八巴把爸吧拔罢白百摆败拜班般板半办伴帮包宝饱保报抱杯背悲北贝备被本笨逼比笔必毕闭边变便遍标表别宾冰兵并病拨波播伯博补不布步部',
    C: '擦猜才材财采彩菜参餐残蚕灿仓藏操草册侧测层叉查茶察差拆柴馋缠产常长尝场畅唱抄超朝潮吵车彻尘沉衬称城成呈承诚乘惩橙吃池迟持尺齿赤翅冲充虫崇抽仇愁丑臭出初除厨楚处触川穿传船串窗床闯创吹垂春纯唇词慈此刺次聪从丛粗促醋催脆村存寸错',
    D: '搭打大呆代带待袋戴单担心丹胆但担淡蛋当挡党荡刀导岛倒到道得德的灯等低敌底地第弟点电店垫殿叼吊调掉爹叠丁盯顶定丢东冬董懂动冻洞都斗豆逗督独读堵杜度渡端短段断堆队对吨蹲顿多朵躲',
    E: '额恶饿儿而耳二',
    F: '发罚法帆翻凡烦反返饭方房防访放飞非肥废费分纷粉份丰风封疯峰逢凤夫扶服浮符福府父付妇负附复副富',
    G: '该改盖干甘敢感刚钢港高告哥歌格个各给根跟更工公功共勾姑孤古谷股骨鼓固故瓜挂乖怪关观官管惯光广归规鬼贵桂滚锅国果过',
    H: '哈孩海害含寒喊汉汗好号浩喝合何和河荷核盒贺黑很恨恒红宏虹洪后厚候呼忽胡湖虎互户护花华划画话怀坏欢还环缓换黄灰挥辉回悔汇会惠昏婚混活火伙或货',
    J: '击鸡积基激及吉级极即急集几己挤计记纪技季既继加夹家甲假价架尖坚间肩减检简见件建剑健渐江姜将讲奖匠交娇胶角脚叫教街节结姐解介界借今金津紧进近京经惊精井景警净静境九久酒旧救就居局举巨句具剧聚卷决绝军君俊珺',
    K: '咖卡开凯刊看康抗考靠科棵可克刻客课肯空孔恐控口扣哭苦库裤夸块快宽款狂况亏昆困扩',
    L: '拉来蓝篮懒烂郎狼朗浪劳老乐雷累冷离李里理力立丽利连莲脸练恋良凉梁两亮聊列林临淋灵玲铃零领令刘流留六龙楼露陆路鹿绿乱略伦轮论罗落',
    M: '妈麻马吗埋买卖麦满慢忙猫毛没眉梅每美妹门们萌蒙梦迷米密蜜眠面苗秒妙民敏名明鸣命摸模摩磨末墨默母木目沐幕慕',
    N: '拿哪那内嫩能你尼泥年念娘鸟您宁牛农弄努怒女暖诺',
    O: '哦欧偶',
    P: '爬怕拍排牌派盘判盼旁胖跑泡陪培赔佩配喷盆朋碰批皮疲匹偏篇漂票拼贫品平评苹凭瓶扑铺朴普谱',
    Q: '七妻期齐其奇骑棋旗起气汽器千牵签前钱浅欠枪强墙抢敲桥巧悄切亲芹琴勤青轻清情晴请庆穷秋求球区曲屈取去圈全权泉拳劝缺却确裙群',
    R: '然燃染让饶绕惹热人忍认任扔仍日荣容融柔肉如乳入软锐瑞润若弱',
    S: '撒洒赛三伞散桑扫嫂色森杀沙啥傻晒山闪扇善伤商上尚烧少绍舌蛇舍设社射谁深身神沈审甚生声胜师诗施十石时识实拾食史使始世市式事试视是收手守首受书叔舒树数刷帅双水睡顺说丝司私思斯死四寺松送宋搜苏俗诉素速宿酸算虽随岁碎孙所索锁',
    T: '他她它塔台太谈弹汤唐堂糖躺逃桃陶讨套特疼腾提题体替天添田甜挑条跳贴铁听亭庭停挺通同桐童头投图涂土兔团推腿退托拖脱',
    W: '挖哇歪外弯完玩晚碗万王网往忘望危威为围唯维伟尾委卫未位味喂温文闻问我握屋无五午武舞务物',
    X: '西吸希息稀席习洗喜系细下夏先仙鲜闲显现线相香想向像消小晓校笑些写谢心辛欣新信星兴行醒姓幸兄雄熊休修秀需徐许序续宣选学雪寻训小珺',
    Y: '压呀牙芽雅亚烟严言岩眼演央羊阳杨洋养样邀摇咬药要爷也业叶夜一衣依医仪宜已以义艺忆议亦意因音银引饮印应英迎影硬用优忧悠尤由油游友有又右于余鱼愉与宇羽雨语玉育遇元园员原圆源远院愿约月悦越云允运韵雅燕',
    Z: '杂再在咱赞早造则怎增扎炸摘窄粘展站张章涨招找照折者这真针珍阵振镇争征整正证支只知织直值职植止纸指至志制治质中忠终钟种众重州周洲粥朱珠猪竹主住助注祝专转庄装壮状追准捉桌资子紫字自走足族组祖钻嘴最罪醉尊昨左作坐做'
  };

  const PY_INDEX = (function () {
    const map = {};
    [PY_SOURCE, PY_EXTRA].forEach((src) => {
      Object.keys(src).forEach((letter) => {
        for (const ch of src[letter]) map[ch] = letter;
      });
    });
    return map;
  })();

  function pyInitial(name) {
    const s = String(name || '').trim();
    if (!s) return '#';
    const first = s[0];
    if (/[A-Za-z]/.test(first)) return first.toUpperCase();
    if (/[0-9]/.test(first)) return '#';
    return PY_INDEX[first] || '#';
  }

  /* 备注查不到时退回昵称的首字母 */
  function contactInitial(c) {
    const a = pyInitial(c.note || c.name);
    if (a !== '#') return a;
    return pyInitial(c.name);
  }

  /* ============ 3. 三页骨架 ============ */
  let currentTab = 'chat';
  let filterText = '';

  function enterFull() {
    const c = Miya.$('#app-view-container');
    if (c) c.classList.add('is-chat-full');
  }

  function headHTML() {
    return [
      '<header class="oq-head">',
      '  <span class="oq-face is-a oq-home" role="button" tabindex="0" data-home aria-label="回到桌面">' + meFace() + '</span>',
      '  <div class="oq-me">',
      '    <div class="oq-me-info">',
      '      <span class="oq-me-name">' + esc(ME.name) + '<i class="oq-dot is-off"></i></span>',
      '      <span class="oq-me-state">离线</span>',
      '    </div>',
      '  </div>',
      '  <button class="oq-plus" type="button" data-new aria-label="添加朋友">' + plusIcon() + '</button>',
      '</header>'
    ].join('');
  }

  function shell(host) {
    enterFull();
    bindMeHead();
    host.className = 'app-page oq-host';
    host.innerHTML = [
      '<div class="oq-app oq-home-page">',
      headHTML(),
      '<div class="oq-search">' + searchIcon() +
        '<input type="text" data-filter placeholder="搜索" value="' + esc(filterText) + '">' +
        '</div>',
      '<div class="oq-body" data-list></div>',
      '</div>'
    ].join('');

    const addBtn = host.querySelector('[data-new]');
    if (addBtn) addBtn.addEventListener('click', () => { location.hash = '#/app/chat/new'; });

    /* 点左上角自己的头像 → 回桌面 */
    const home = host.querySelector('[data-home]');
    if (home) {
      const goHome = () => { Miya.closeApp(); };
      home.addEventListener('click', goHome);
      home.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); goHome(); }
      });
    }

    const input = host.querySelector('[data-filter]');
    if (input) {
      input.addEventListener('input', () => {
        filterText = input.value;
        paint(host);
      });
    }

    liveShell = { host: host, paint: () => paint(host) };
    paint(host);
  }

  function paint(host) {
    const list = host.querySelector('[data-list]');
    if (!list) return;
    list.className = 'oq-body';
    chatView(list);
  }

  /* ---------- 3.1 消息 ---------- */
  function chatView(list) {
    const kw = filterText.trim().toLowerCase();
    let all = sorted(load());
    if (kw) all = all.filter((c) => ((c.name || '') + ' ' + (c.note || '') + ' ' + summary(c)).toLowerCase().indexOf(kw) >= 0);

    list.innerHTML = all.length
      ? all.map((c) => [
        '<button class="oq-item" type="button" data-open="' + esc(c.id) + '">',
        avatar(c),
        '  <span class="oq-item-main">',
        '    <span class="oq-item-top">',
        '      <span class="oq-item-name">' + esc(c.note || c.name) +
          (c.unread ? '<i class="oq-unread">' + (c.unread > 99 ? '99+' : c.unread) + '</i>' : '') +
          '</span>',
        '      <span class="oq-item-time">' + esc(lastTime(c)) + '</span>',
        '    </span>',
        '    <span class="oq-item-sub">' + esc(summary(c)) + '</span>',
        '  </span>',
        '</button>'
      ].join('')).join('')
      : emptyBox(kw ? '没有匹配的会话' : '还没有聊天', kw ? '换个词试试' : '点右上角的 +，先加一个人');

    bindOpen(list);
  }

  function bindOpen(root) {
    Miya.$$('[data-open]', root).forEach((btn) => {
      btn.addEventListener('click', () => {
        location.hash = '#/app/chat/' + btn.dataset.open;
      });
    });
  }

/* ============ 4. 档案视图：同一个组件承载查看 / 编辑 / 新建 ============ */

  /* float 用 Intl.supportedValuesOf('timeZone') 补全 IANA 全表，老浏览器退回常用表 */
  const ARC_TIMEZONES = (function () {
    const base = [
      'UTC', 'Asia/Shanghai', 'Asia/Hong_Kong', 'Asia/Taipei', 'Asia/Tokyo', 'Asia/Seoul',
      'Asia/Singapore', 'Asia/Bangkok', 'Asia/Kolkata', 'Asia/Dubai',
      'Europe/London', 'Europe/Paris', 'Europe/Berlin', 'Europe/Moscow',
      'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles',
      'America/Sao_Paulo', 'Australia/Sydney', 'Pacific/Auckland'
    ];
    try {
      if (typeof Intl.supportedValuesOf === 'function') {
        const all = Intl.supportedValuesOf('timeZone');
        if (all && all.length) return all;
      }
    } catch (e) { /* 忽略，用常用表 */ }
    return base;
  })();

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  const ARC_CAM = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M3 8.5A1.5 1.5 0 0 1 4.5 7h2l1.2-1.8A1.5 1.5 0 0 1 8.9 4.5h6.2a1.5 1.5 0 0 1 1.2.7L17.5 7h2A1.5 1.5 0 0 1 21 8.5v9A1.5 1.5 0 0 1 19.5 19h-15A1.5 1.5 0 0 1 3 17.5z"/>' +
    '<circle cx="12" cy="12.5" r="3.2"/></svg>';

  /* 建档时随机生成伪微信号，表单只读，和 float 的 generateWechatID 一致 */
  function genWechatID() {
    const pre = ['138', '139', '150', '151', '158', '186', '188', '135', '136', '137', '182', '183', '189'];
    let s = pre[Math.floor(Math.random() * pre.length)];
    while (s.length < 11) s += Math.floor(Math.random() * 10);
    return s;
  }

  function dateText(ts) {
    if (!ts) return 'N/A';
    const d = new Date(ts);
    const p = (n) => (n < 10 ? '0' + n : '' + n);
    return d.getFullYear() + '/' + p(d.getMonth() + 1) + '/' + p(d.getDate());
  }

  function normalizeTZ(v) {
    if (!v) return '';
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: v });
      return v;
    } catch (e) { return ''; }
  }

  /* 头像压缩：1280/0.86 起，超 700k 字符逐级降档，存 WebP dataURL */
  function fileToDataUrl(file, cb) {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = function () {
      const steps = [[1280, 0.86], [1024, 0.8], [768, 0.74], [512, 0.66], [384, 0.6]];
      let out = '';
      for (let i = 0; i < steps.length; i++) {
        const scale = Math.min(1, steps[i][0] / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const cv = document.createElement('canvas');
        cv.width = w;
        cv.height = h;
        cv.getContext('2d').drawImage(img, 0, 0, w, h);
        try { out = cv.toDataURL('image/webp', steps[i][1]); } catch (e) { out = ''; }
        if (!out) { try { out = cv.toDataURL('image/jpeg', steps[i][1]); } catch (e2) { out = ''; } }
        if (out && out.length < 700000) break;
      }
      URL.revokeObjectURL(url);
      cb(out);
    };
    img.onerror = function () { URL.revokeObjectURL(url); cb(''); };
    img.src = url;
  }

  /* 背景压缩只按屏幕实际像素来，不按 1280 / 700KB 那种死线：
     390×844@3x 最多到 1170×2532，图不会被缩糊，也不会把几 MB 原图硬塞给 GPU。 */
  function fileToWallBlob(file, cb) {
    const dpr = Number(window.devicePixelRatio) || 1;
    const maxSide = Math.max(1200, Math.min(2600, Math.round(Math.max(window.innerWidth, window.innerHeight) * dpr)));
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = function () {
      const w0 = img.naturalWidth || img.width;
      const h0 = img.naturalHeight || img.height;
      const long = Math.max(w0, h0);
      /* 本来就不大：原文件直接用，不再重编码 */
      if (long <= maxSide && file.size <= 3 * 1024 * 1024) {
        URL.revokeObjectURL(url);
        cb(file);
        return;
      }
      const scale = Math.min(1, maxSide / long);
      const w = Math.max(1, Math.round(w0 * scale));
      const h = Math.max(1, Math.round(h0 * scale));
      const cv = document.createElement('canvas');
      cv.width = w;
      cv.height = h;
      cv.getContext('2d').drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      const done = (blob) => {
        if (!blob || blob.size > file.size) { cb(file); return; }
        cb(blob);
      };
      const encode = (q) => {
        try {
          cv.toBlob((b) => {
            if (!b && q > 0.8) { encode(0.8); return; }
            done(b);
          }, 'image/webp', q);
        } catch (e) {
          cv.toBlob((b) => done(b), 'image/jpeg', 0.9);
        }
      };
      encode(0.9);
    };
    img.onerror = function () { URL.revokeObjectURL(url); cb(null); };
    img.src = url;
  }

  /* 聊天背景单独放 IndexedDB：localStorage 只有 5MB，背景 base64 塞进联系人里
     很容易把整个 chat.contacts.v5 顶爆，表现就是「提示换好了，刷新又没了」。 */
  const BG_DB = 'miya.chat.bg.v1';
  const bgCache = Object.create(null);
  let bgDBPromise = null;

  function bgDB() {
    if (!bgDBPromise) {
      bgDBPromise = new Promise((resolve, reject) => {
        if (!window.indexedDB) { reject(new Error('no_idb')); return; }
        const req = indexedDB.open(BG_DB, 2);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('bg')) db.createObjectStore('bg', { keyPath: 'id' });
          if (!db.objectStoreNames.contains('media')) db.createObjectStore('media', { keyPath: 'id' });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error('idb_open_failed'));
        req.onblocked = () => reject(new Error('idb_blocked'));
      });
    }
    return bgDBPromise;
  }

  function bgGet(id) {
    if (id in bgCache) return Promise.resolve(bgCache[id]);
    return bgDB().then((db) => new Promise((resolve, reject) => {
      const tx = db.transaction('bg', 'readonly');
      const r = tx.objectStore('bg').get(id);
      r.onsuccess = () => {
        const rec = r.result || null;
        if (!rec) { bgCache[id] = ''; resolve(''); return; }
        /* 新记录存原始 Blob，不经过 canvas，尺寸和画质都不动；
           老记录还是 dataURL，照常兼容。 */
        if (rec.blob instanceof Blob) {
          const u = URL.createObjectURL(rec.blob);
          bgCache[id] = u;
          resolve(u);
          return;
        }
        const v = String(rec.data || '');
        bgCache[id] = v;
        resolve(v);
      };
      r.onerror = () => reject(r.error || new Error('idb_read_failed'));
    }));
  }

  function bgCacheSet(id, rec) {
    const old = bgCache[id];
    if (old && old.indexOf('blob:') === 0) {
      try { URL.revokeObjectURL(old); } catch (e) { }
    }
    if (rec && rec.blob instanceof Blob) {
      bgCache[id] = URL.createObjectURL(rec.blob);
    } else {
      bgCache[id] = String((rec && rec.data) || '');
    }
  }

  function bgPut(id, data) {
    const rec = (data instanceof Blob)
      ? { id: id, blob: data, type: data.type || '', at: Date.now() }
      : { id: id, data: String(data || ''), at: Date.now() };
    return bgDB().then((db) => new Promise((resolve, reject) => {
      const tx = db.transaction('bg', 'readwrite');
      tx.objectStore('bg').put(rec);
      tx.oncomplete = () => { bgCacheSet(id, rec); resolve(true); };
      tx.onerror = () => reject(tx.error || new Error('idb_write_failed'));
      tx.onabort = () => reject(tx.error || new Error('idb_write_aborted'));
    }));
  }

  function bgDel(id) {
    const old = bgCache[id];
    if (old && old.indexOf('blob:') === 0) {
      try { URL.revokeObjectURL(old); } catch (e) { }
    }
    delete bgCache[id];
    return bgDB().then((db) => new Promise((resolve, reject) => {
      const tx = db.transaction('bg', 'readwrite');
      tx.objectStore('bg').delete(id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error || new Error('idb_delete_failed'));
    }));
  }

  /* 现实桥回来的截图也走 IndexedDB。聊天记录仍只存一个 imgId，
     不然一张截图就能把 localStorage 顶爆，跟背景图是同一个坑。 */
  const mediaCache = Object.create(null);
  function mediaGet(id) {
    if (id in mediaCache) return Promise.resolve(mediaCache[id]);
    return bgDB().then((db) => new Promise((resolve, reject) => {
      const tx = db.transaction('media', 'readonly');
      const r = tx.objectStore('media').get(id);
      r.onsuccess = () => {
        const v = (r.result && r.result.data) || '';
        mediaCache[id] = v;
        resolve(v);
      };
      r.onerror = () => reject(r.error || new Error('idb_read_failed'));
    }));
  }
  function mediaPut(id, dataUrl) {
    mediaCache[id] = dataUrl;
    return bgDB().then((db) => new Promise((resolve, reject) => {
      const tx = db.transaction('media', 'readwrite');
      tx.objectStore('media').put({ id: id, data: dataUrl, at: Date.now() });
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error || new Error('idb_write_failed'));
      tx.onabort = () => reject(tx.error || new Error('idb_write_aborted'));
    }));
  }

  /* localStorage 只留消息元数据，历史里的 base64 图片/语音/文件/自定义表情
     搬到 IndexedDB。只处理 data: 开头的内容，远程 URL 不动。
     一条一条搬，避免一次性把几十张图读进内存。 */
  async function compactLegacyMedia() {
    const arr = load();
    const jobs = [];
    arr.forEach((t) => {
      (t.messages || []).forEach((m) => {
        if (!m) return;
        if (m.type === 'image' && !m.imgId && typeof m.img === 'string' && /^data:image\//i.test(m.img)) {
          jobs.push({ m: m, field: 'imgId', drop: 'img', data: m.img });
        } else if (m.type === 'voice' && !m.audioId && typeof m.audio === 'string' && /^data:audio\//i.test(m.audio)) {
          jobs.push({ m: m, field: 'audioId', drop: 'audio', data: m.audio });
        } else if (m.type === 'sticker' && !m.stickerImgId && typeof m.img === 'string' && /^data:image\//i.test(m.img)) {
          jobs.push({ m: m, field: 'stickerImgId', drop: 'img', data: m.img });
        } else if (m.type === 'file' && !m.dataId && typeof m.data === 'string' && /^data:/i.test(m.data)) {
          jobs.push({ m: m, field: 'dataId', drop: 'data', data: m.data });
        }
      });
    });
    if (!jobs.length) return false;
    let changed = false;
    for (const job of jobs) {
      try {
        const id = 'mig_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
        await mediaPut(id, job.data);
        job.m[job.field] = id;
        delete job.m[job.drop];
        changed = true;
      } catch (e) {
        /* 单条搬失败就保留原样，下次还有机会 */
      }
    }
    if (changed) save(arr);
    return changed;
  }
  function hydrateMedia(rootEl) {
    if (!rootEl) return;
    const nodes = rootEl.querySelectorAll('img[data-media]');
    if (!nodes.length) return;
    nodes.forEach((el) => {
      const key = el.getAttribute('data-media');
      if (!key) return;
      mediaGet(key).then((url) => {
        if (url && el.isConnected) el.src = url;
      }).catch(() => {});
    });
  }

  function fileToCallImage(file, cb) {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = function () {
      const max = 1024;
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const cv = document.createElement('canvas');
      cv.width = w;
      cv.height = h;
      cv.getContext('2d').drawImage(img, 0, 0, w, h);
      let out = '';
      try { out = cv.toDataURL('image/webp', 0.8); } catch (e) { out = ''; }
      if (!out) { try { out = cv.toDataURL('image/jpeg', 0.8); } catch (e2) { out = ''; } }
      URL.revokeObjectURL(url);
      cb(out);
    };
    img.onerror = function () { URL.revokeObjectURL(url); cb(''); };
    img.src = url;
  }

  function archiveView(host, id, startEdit) {
    enterFull();

    const isNew = !id;
    const list = load();
    const origin = isNew
      ? {
        id: '',
        name: '',
        avatar: '',
        wechatID: genWechatID(),
        tags: [],
        timeZone: '',
        polaroidStyle: 0,
        polaroidSize: 'random',
        imageX: 50,
        imageY: 50,
        imageZoom: 1,
        persona: '',
        personality: '',
        briefPersona: '',
        cls: 'is-a',
        online: true,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        messages: [],
        moments: []
      }
      : findContact(list, id);

    if (!origin) { location.hash = '#/app/chat'; return; }

    let src = Object.assign({}, origin);
    let form = Object.assign({}, origin);
    let isEditing = isNew || !!startEdit;
    let step = 'sheet';
    let greeting = '我是' + ME.name;

    host.className = 'app-page oq-host';
    host.innerHTML = [
      '<div class="oq-app oq-arc">',
      '  <header class="arc-top"><button class="arc-back" type="button" data-back aria-label="返回">' + chevronLeft() + '</button></header>',
      '  <div class="arc-scroll" data-scroll></div>',
      '  <div class="arc-foot" data-foot></div>',
      '</div>'
    ].join('');

    const scroll = host.querySelector('[data-scroll]');
    const foot = host.querySelector('[data-foot]');

    function shortId(s) {
      const t = String(s || 'DRAFT').replace(/[^0-9a-z_]/gi, '');
      return (t.slice(0, 8) || 'DRAFT').toUpperCase();
    }

    function leave() {
      if (isNew) {
        currentTab = 'chat';
        location.hash = '#/app/chat';
        return;
      }
      location.hash = '#/app/chat/' + src.id;
    }

    function dialog(title, tip, okText, onOk) {
      const mask = document.createElement('div');
      mask.className = 'arc-mask';
      mask.innerHTML = [
        '<div class="arc-dialog">',
        '  <p>' + esc(title) + '</p>',
        '  <span>' + esc(tip) + '</span>',
        '  <div class="arc-dialog-btns">',
        '    <button type="button" data-no>再想想</button>',
        '    <button type="button" data-yes>' + esc(okText) + '</button>',
        '  </div>',
        '</div>'
      ].join('');
      host.appendChild(mask);
      mask.querySelector('[data-no]').addEventListener('click', () => mask.remove());
      mask.querySelector('[data-yes]').addEventListener('click', () => { mask.remove(); onOk(); });
    }

    function isDirty() {
      const keys = ['name', 'avatar', 'tags', 'timeZone', 'polaroidStyle', 'polaroidSize',
        'imageX', 'imageY', 'imageZoom', 'persona', 'personality', 'briefPersona'];
      return keys.some((k) => JSON.stringify(form[k]) !== JSON.stringify(src[k]));
    }

    host.querySelector('[data-back]').addEventListener('click', () => {
      if (step === 'greet') { finishChat(''); return; }
      if (isEditing && isDirty()) {
        dialog('还有没保存的改动', '现在离开会丢掉这次编辑的内容。', '放弃', () => {
          if (src.id) { isEditing = false; form = Object.assign({}, src); paint(); }
          else leave();
        });
        return;
      }
      if (isEditing && src.id) { isEditing = false; form = Object.assign({}, src); paint(); return; }
      leave();
    });

    /* ---------- 渲染 ---------- */
    function tagHTML(removable) {
      return form.tags.map((t, i) =>
        '<span class="arc-tag">' + esc(t) +
        (removable ? '<button type="button" data-untag="' + i + '">×</button>' : '') +
        '</span>'
      ).join('');
    }

    function sheetHTML() {
      const ratio = POLAROID_RATIOS[form.polaroidStyle] || POLAROID_RATIOS[0];
      const pvH = Math.round(96 * ratio.h / ratio.w);
      const edit = isEditing;

      return [
        '<section class="arc-sheet">',
        '  <div class="arc-head">',
        '    <h1 class="arc-h1' + (edit ? '' : ' is-view') + '">' + (edit ? 'EDITING ARCHIVE' : 'ARCHIVAL INFORMATION') + '</h1>',
        '    <p class="arc-sub">THE INTELLIGENCE DATABASE</p>',
        '    <span class="arc-id">ID: ' + esc(shortId(src.id || form.id)) + '</span>',
        '    <span class="arc-stamp">CLASSIFIED</span>',
        '  </div>',

        '  <div class="arc-photo-row">',
        '    <div class="arc-photo-wrap">',
        '      <button class="arc-photo" type="button" data-photo' + (edit ? '' : ' disabled') + '>' +
               (form.avatar
                 ? '<img src="' + esc(form.avatar) + '" alt="">'
                 : ARC_CAM + '<span>' + (edit ? 'Change Photo' : 'No Photo') + '</span>') +
             '</button>',
        edit ? '      <button class="arc-imgurl" type="button" data-imgurl>Use IMG URL</button>' : '',
        '    </div>',
        edit
          ? [
            '    <label class="arc-name">',
            '      <span class="arc-label">TARGET NAME / CODENAME</span>',
            '      <input type="text" data-name maxlength="16" placeholder="Name or Codename" value="' + esc(form.name) + '" autocomplete="off">',
            '    </label>'
          ].join('')
          : [
            '    <div class="arc-name">',
            '      <span class="arc-label">TARGET NAME / CODENAME</span>',
            '      <h2 class="arc-name-text">' + esc(form.name || 'UNNAMED') + '</h2>',
            '    </div>'
          ].join(''),
        '  </div>',

        '  <div class="arc-facts">',
        '    <div><span class="arc-label">STATUS</span><b>' + (edit ? 'EDITING' : 'ACTIVE') + '</b></div>',
        '    <div><span class="arc-label">WECHAT</span><b class="arc-ro">' + esc(form.wechatID || 'N/A') + '</b></div>',
        '    <div><span class="arc-label">UPDATE</span><b>' + dateText(form.updatedAt) + '</b></div>',
        '  </div>',

        '  <div class="arc-row2">',
        '    <div class="arc-tags">',
        '      <span class="arc-label">TAGS</span>',
        edit
          ? '      <div class="arc-tagline"><input type="text" data-taginput maxlength="40" placeholder="Add tag..."><button class="arc-add" type="button" data-addtag>ADD</button></div>'
          : '',
        '      <div class="arc-taglist" data-taglist>' +
               (form.tags.length ? tagHTML(edit) : (edit ? '' : '<span class="arc-na">N/A</span>')) +
             '</div>',
        '    </div>',
        '    <div class="arc-tz">',
        '      <span class="arc-label">TIMEZONE</span>',
        edit
          ? '      <button class="arc-box is-btn" type="button" data-tz>' + esc(form.timeZone || 'SYSTEM') + '</button>'
          : '      <div class="arc-box">' + esc(form.timeZone || 'SYSTEM') + '</div>',
        '    </div>',
        '  </div>',

        '  <div class="arc-ratio-row">',
        '    <div class="arc-ratio">',
        '      <span class="arc-label">PHOTO WALL RATIO</span>',
        '      <div class="arc-chips">' + POLAROID_RATIOS.map((r, i) =>
                 '<button class="arc-chip' + (form.polaroidStyle === i ? ' is-on' : '') + '" type="button" data-ratio="' + i + '">' + r.id + '</button>'
               ).join('') + '</div>',
        '      <span class="arc-label">CARD SIZE</span>',
        '      <div class="arc-chips">' + SIZE_LABELS.map((s) =>
                 '<button class="arc-chip' + (form.polaroidSize === s.id ? ' is-on' : '') + '" type="button" data-size="' + s.id + '">' + s.label + '</button>'
               ).join('') + '</div>',
        '      <span class="arc-hint">' + (edit ? (form.avatar ? '拖动预览调整取景 · 双指缩放' : '还没有照片，灰块就是占位') : '') + '</span>',
        '    </div>',
        '    <div class="arc-preview' + (edit ? ' is-edit' : '') + '" data-preview style="height:' + pvH + 'px">',
        form.avatar
          ? '<img class="arc-pv-img" data-pv src="' + esc(form.avatar) + '" style="object-position:' + form.imageX + '% ' + form.imageY + '%;transform:scale(' + form.imageZoom + ')" alt="">'
          : '<span class="arc-pv-q">?</span>',
        '    </div>',
        '  </div>',

        '  <div class="arc-block">',
        '    <span class="arc-tab">PERSONA / TRAITS</span>',
        edit
          ? '    <textarea data-persona maxlength="1200" placeholder="Describe background, personality...">' + esc(form.persona) + '</textarea>'
          : '    <p class="arc-text">' + (form.persona ? esc(form.persona) : '<i class="arc-na">NO DATA AVAILABLE.</i>') + '</p>',
        '  </div>',

        (edit || form.personality) ? [
          '  <div class="arc-block">',
          '    <span class="arc-tab">PERSONALITY</span>',
          edit
            ? '    <textarea data-personality maxlength="400" placeholder="Character personality traits...">' + esc(form.personality) + '</textarea>'
            : '    <p class="arc-text">' + esc(form.personality) + '</p>',
          '  </div>'
        ].join('') : '',

        (edit || form.briefPersona) ? [
          '  <div class="arc-block">',
          '    <span class="arc-tab">BRIEF PERSONA</span>',
          edit
            ? '    <textarea data-brief maxlength="300" placeholder="100-200 字简量人设，给同世界的角色防 OOC 用…">' + esc(form.briefPersona) + '</textarea>'
            : '    <p class="arc-text">' + esc(form.briefPersona) + '</p>',
          '  </div>'
        ].join('') : '',

        '</section>'
      ].join('');
    }

    function greetHTML() {
      return [
        '<section class="arc-sheet">',
        '  <div class="arc-head">',
        '    <h1 class="arc-h1">FRIEND REQUEST</h1>',
        '    <p class="arc-sub">SEND A GREETING</p>',
        '    <span class="arc-id">TO: ' + esc(form.name || 'UNKNOWN') + '</span>',
        '  </div>',
        '  <div class="arc-block" style="border-top:0;padding-top:10px">',
        '    <span class="arc-tab">MESSAGE</span>',
        '    <textarea class="arc-ta" data-greeting maxlength="80">' + esc(greeting) + '</textarea>',
        '  </div>',
        '</section>'
      ].join('');
    }

    /* ---------- 取景预览：拖动 / 捏合 / Ctrl+滚轮 ---------- */
    function bindPreview() {
      const box = scroll.querySelector('[data-preview]');
      const pv = scroll.querySelector('[data-pv]');
      if (!box || !pv) return;

      const pointers = {};
      let dragging = false;
      let lx = 0;
      let ly = 0;
      let pinchStart = 0;
      let zoomStart = 1;

      function apply() {
        pv.style.objectPosition = form.imageX + '% ' + form.imageY + '%';
        pv.style.transform = 'scale(' + form.imageZoom + ')';
      }

      function up(e) {
        delete pointers[e.pointerId];
        if (!Object.keys(pointers).length) { dragging = false; pinchStart = 0; }
      }

      box.addEventListener('pointerdown', function (e) {
        if (!isEditing) return;
        pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
        const ids = Object.keys(pointers);
        if (ids.length === 2) {
          const a = pointers[ids[0]];
          const b = pointers[ids[1]];
          pinchStart = Math.hypot(a.x - b.x, a.y - b.y);
          zoomStart = form.imageZoom;
          dragging = false;
        } else {
          dragging = true;
          lx = e.clientX;
          ly = e.clientY;
        }
        try { box.setPointerCapture(e.pointerId); } catch (err) { /* 忽略 */ }
      });

      box.addEventListener('pointermove', function (e) {
        if (!isEditing || !pointers[e.pointerId]) return;
        pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
        const ids = Object.keys(pointers);

        if (ids.length >= 2) {
          const a = pointers[ids[0]];
          const b = pointers[ids[1]];
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          if (pinchStart > 0) {
            form.imageZoom = clamp(+(zoomStart * (d / pinchStart)).toFixed(2), 1, 3);
            apply();
          }
          return;
        }

        if (!dragging) return;
        const r = box.getBoundingClientRect();
        const dx = e.clientX - lx;
        const dy = e.clientY - ly;
        lx = e.clientX;
        ly = e.clientY;
        form.imageX = clamp(+(form.imageX - (dx / r.width) * 100).toFixed(1), 0, 100);
        form.imageY = clamp(+(form.imageY - (dy / r.height) * 100).toFixed(1), 0, 100);
        apply();
      });

      box.addEventListener('pointerup', up);
      box.addEventListener('pointercancel', up);
      box.addEventListener('pointerleave', up);
      box.addEventListener('wheel', function (e) {
        if (!isEditing || !e.ctrlKey) return;
        e.preventDefault();
        form.imageZoom = clamp(+(form.imageZoom - e.deltaY * 0.002).toFixed(2), 1, 3);
        apply();
      }, { passive: false });
    }

    /* ---------- 时区面板 ---------- */
    function openTZ() {
      const mask = document.createElement('div');
      mask.className = 'arc-mask is-sheet';
      mask.innerHTML = [
        '<div class="arc-tzpanel">',
        '  <div class="arc-tzhead"><span>TIMEZONE</span><button type="button" data-close aria-label="关闭">' + closeIcon() + '</button></div>',
        '  <div class="arc-tzsearch"><input type="text" data-tzq placeholder="Filter zone..." autocomplete="off"></div>',
        '  <div class="arc-tzlist" data-tzlist></div>',
        '</div>'
      ].join('');
      host.appendChild(mask);

      const listBox = mask.querySelector('[data-tzlist]');
      const q = mask.querySelector('[data-tzq]');

      function paintList() {
        const kw = (q.value || '').trim().toLowerCase();
        const rows = ['<button class="arc-tzitem' + (!form.timeZone ? ' is-on' : '') + '" type="button" data-tzpick="">SYSTEM<span>跟随系统</span></button>'];
        ARC_TIMEZONES
          .filter((z) => !kw || z.toLowerCase().replace(/_/g, ' ').indexOf(kw) >= 0)
          .slice(0, 80)
          .forEach((z) => {
            rows.push('<button class="arc-tzitem' + (form.timeZone === z ? ' is-on' : '') + '" type="button" data-tzpick="' + esc(z) + '">' + esc(z) + '</button>');
          });
        listBox.innerHTML = rows.join('');
      }

      paintList();
      q.addEventListener('input', paintList);
      mask.querySelector('[data-close]').addEventListener('click', () => mask.remove());
      mask.addEventListener('click', (e) => { if (e.target === mask) mask.remove(); });
      listBox.addEventListener('click', (e) => {
        const b = e.target.closest('[data-tzpick]');
        if (!b) return;
        form.timeZone = b.dataset.tzpick || '';
        mask.remove();
        paint(true);
      });
      setTimeout(() => q.focus(), 60);
    }

    /* ---------- 绑定 ---------- */
    function autoGrow(el) {
      el.style.height = 'auto';
      el.style.height = Math.min(el.scrollHeight, 340) + 'px';
    }

    function bindSheet() {
      bindPreview();
      if (!isEditing) return;

      const name = scroll.querySelector('[data-name]');
      if (name) name.addEventListener('input', () => { form.name = name.value; });

      const photo = scroll.querySelector('[data-photo]');
      if (photo) {
        photo.addEventListener('click', () => {
          const input = document.createElement('input');
          input.type = 'file';
          input.accept = 'image/*';
          input.addEventListener('change', () => {
            const file = input.files && input.files[0];
            if (!file) return;
            Miya.toast('正在处理图片');
            fileToDataUrl(file, (url) => {
              if (!url) { Miya.toast('这张图读不出来'); return; }
              form.avatar = url;
              form.imageX = 50;
              form.imageY = 50;
              form.imageZoom = 1;
              paint(true);
            });
          });
          input.click();
        });
      }

      const imgurl = scroll.querySelector('[data-imgurl]');
      if (imgurl) {
        imgurl.addEventListener('click', () => {
          const url = window.prompt('粘贴图片地址（http / https）', /^data:/.test(form.avatar) ? '' : form.avatar);
          if (url === null) return;
          const v = url.trim();
          if (v && !/^(data:image\/|https?:\/\/)/i.test(v)) {
            Miya.toast('只认 http(s) 或图片 dataURL');
            return;
          }
          form.avatar = v;
          form.imageX = 50;
          form.imageY = 50;
          form.imageZoom = 1;
          paint(true);
        });
      }

      const ti = scroll.querySelector('[data-taginput]');
      function addTags() {
        const raw = (ti.value || '').trim();
        if (!raw) return;
        raw.split(/[,，;；\s]+/).map((s) => s.trim()).filter(Boolean).forEach((p) => {
          if (form.tags.length < 8 && form.tags.indexOf(p) < 0) form.tags.push(p);
        });
        ti.value = '';
        const box = scroll.querySelector('[data-taglist]');
        if (box) box.innerHTML = tagHTML(true);
        bindUntag();
      }
      if (ti) {
        scroll.querySelector('[data-addtag]').addEventListener('click', addTags);
        ti.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') { e.preventDefault(); addTags(); }
        });
        bindUntag();
      }

      const tz = scroll.querySelector('[data-tz]');
      if (tz) tz.addEventListener('click', openTZ);

      Miya.$$('[data-ratio]', scroll).forEach((b) => {
        b.addEventListener('click', () => { form.polaroidStyle = Number(b.dataset.ratio); paint(true); });
      });
      Miya.$$('[data-size]', scroll).forEach((b) => {
        b.addEventListener('click', () => { form.polaroidSize = b.dataset.size; paint(true); });
      });

      const persona = scroll.querySelector('[data-persona]');
      if (persona) {
        autoGrow(persona);
        persona.addEventListener('input', () => { form.persona = persona.value; autoGrow(persona); });
      }
      const pers = scroll.querySelector('[data-personality]');
      if (pers) {
        autoGrow(pers);
        pers.addEventListener('input', () => { form.personality = pers.value; autoGrow(pers); });
      }
      const brief = scroll.querySelector('[data-brief]');
      if (brief) {
        autoGrow(brief);
        brief.addEventListener('input', () => { form.briefPersona = brief.value; autoGrow(brief); });
      }
    }

    function bindUntag() {
      Miya.$$('[data-untag]', scroll).forEach((b) => {
        b.addEventListener('click', () => {
          form.tags.splice(Number(b.dataset.untag), 1);
          const box = scroll.querySelector('[data-taglist]');
          if (box) box.innerHTML = tagHTML(true);
          bindUntag();
        });
      });
    }

    /* ---------- 底部 ---------- */
    function paintFoot() {
      if (step === 'greet') {
        foot.innerHTML = '<button class="arc-ghost" type="button" data-skip>跳过</button>' +
          '<button class="arc-primary" type="button" data-send>发送</button>';
        foot.querySelector('[data-skip]').addEventListener('click', () => finishChat(''));
        foot.querySelector('[data-send]').addEventListener('click', () => {
          const area = scroll.querySelector('[data-greeting]');
          finishChat((area ? area.value : '').trim());
        });
        return;
      }

      if (isEditing) {
        foot.innerHTML = '<button class="arc-ghost" type="button" data-cancel>取消</button>' +
          '<button class="arc-primary" type="button" data-save>保存</button>';
        foot.querySelector('[data-cancel]').addEventListener('click', () => {
          if (isDirty()) {
            dialog('还有没保存的改动', '取消会丢掉这次的编辑。', '放弃', () => {
              if (src.id) { isEditing = false; form = Object.assign({}, src); paint(); }
              else leave();
            });
          } else if (src.id) {
            isEditing = false;
            form = Object.assign({}, src);
            paint();
          } else {
            leave();
          }
        });
        foot.querySelector('[data-save]').addEventListener('click', commit);
        return;
      }

      foot.innerHTML = [
        '<button class="arc-ghost is-danger" type="button" data-del>删除</button>',
        '<button class="arc-primary" type="button" data-edit>编辑档案</button>'
      ].join('');

      foot.querySelector('[data-edit]').addEventListener('click', () => {
        isEditing = true;
        form = Object.assign({}, src);
        paint();
      });
      foot.querySelector('[data-del]').addEventListener('click', () => {
        dialog('删掉「' + (src.name || 'UNNAMED') + '」？', '聊天记录会一起消失，不能恢复。', '删除', () => {
          const arr = load().filter((x) => x.id !== src.id);
          save(arr);
          Miya.toast('已删除');
          currentTab = 'chat';
          location.hash = '#/app/chat';
        });
      });
    }

    /* ---------- 保存 ---------- */
    function commit() {
      const now = Date.now();
      const clean = {
        name: (form.name || '').trim() || src.name || 'UNNAMED',
        avatar: form.avatar || '',
        tags: form.tags.slice(0, 8),
        timeZone: normalizeTZ(form.timeZone),
        polaroidStyle: clamp(form.polaroidStyle | 0, 0, 4),
        polaroidSize: form.polaroidSize || 'random',
        imageX: clamp(Number(form.imageX) || 0, 0, 100),
        imageY: clamp(Number(form.imageY) || 0, 0, 100),
        imageZoom: clamp(Number(form.imageZoom) || 1, 1, 3),
        persona: form.persona || '',
        personality: form.personality || '',
        briefPersona: form.briefPersona || ''
      };

      const arr = load();

      if (isNew) {
        const newId = 'char_' + now.toString(36);
        const c = Object.assign({}, clean, {
          id: newId,
          wechatID: form.wechatID || genWechatID(),
          cls: 'is-' + 'abc'[hash(clean.name) % 3],
          online: true,
          auto: true,
          ts: now,
          createdAt: now,
          updatedAt: now,
          messages: [],
          moments: []
        });
        c.messages.push({
          type: 'system',
          text: ME.name + ' 已添加了 ' + c.name + '，现在可以开始聊天了。',
          t: nowText(), ts: Date.now()
        });
        c.moments.push({
          id: 'sys' + now, ts: now, time: '刚刚',
          text: '加入了小手机', system: true, likes: 0, liked: false
        });
        arr.push(c);
        save(arr);

        /* 新角色不写绑定：等于「从没配过」，按全局默认走（默认是全部书） */

        src = c;
        form = Object.assign({}, c);
        isEditing = false;
        Miya.toast('档案已保存');
        step = 'greet';
        paint();
        return;
      }

      const idx = arr.findIndex((x) => x.id === src.id);
      if (idx < 0) { leave(); return; }
      arr[idx] = Object.assign({}, arr[idx], clean, { updatedAt: now });
      save(arr);

      src = Object.assign({}, arr[idx]);
      form = Object.assign({}, arr[idx]);
      isEditing = false;
      Miya.toast('已保存');
      paint();
    }

    function finishChat(text) {
      const arr = load();
      const i = arr.findIndex((x) => x.id === src.id);
      if (i >= 0) {
        arr[i].messages = arr[i].messages || [];
        if (text) arr[i].messages.push({ from: 'me', type: 'text', text: text, t: nowText(), ts: Date.now() });
        save(arr);
      }
      currentTab = 'chat';
      location.hash = '#/app/chat/' + src.id;
    }

    function paint(keep) {
      const top = scroll.scrollTop;
      scroll.innerHTML = step === 'greet' ? greetHTML() : sheetHTML();
      if (step === 'greet') {
        const g = scroll.querySelector('[data-greeting]');
        g.addEventListener('input', () => { greeting = g.value; });
        setTimeout(() => g.focus(), 60);
      } else {
        bindSheet();
      }
      paintFoot();
      scroll.scrollTop = keep ? top : 0;
    }

    paint();
  }
  /* ============ 5. 新的朋友 ============ */
  function requestsView(host) {
    enterFull();
    host.className = 'app-page oq-host';
    const list = Miya.store.get(REQ_KEY, []) || [];
    const pending = list.filter((r) => r.status === 'pending');

    host.innerHTML = [
      '<div class="oq-app oq-new">',
      '  <header class="oq-nav">',
      '    <button class="oq-nav-btn" type="button" data-back>' + chevronLeft() + '</button>',
      '    <div class="oq-nav-mid"><span class="oq-nav-name">新的朋友</span></div>',
      '    <button class="oq-nav-btn is-end" type="button" data-new>添加</button>',
      '  </header>',
      '  <div class="oq-body" data-list>',
      pending.length
        ? pending.map((r) => [
          '<div class="oq-item">',
          '  <span class="oq-face is-a">' + esc(initial(r.name)) + '</span>',
          '  <span class="oq-item-main">',
          '    <span class="oq-item-top"><span class="oq-item-name">' + esc(r.name) + '</span>',
          '      <span class="oq-item-time">' + esc(r.t || '') + '</span></span>',
          '    <span class="oq-item-sub">' + esc(r.text || '请求添加你为朋友') + '</span>',
          '  </span>',
          '</div>'
        ].join('')).join('')
        : emptyBox('暂无新的朋友', '有人加你的时候会出现在这里'),
      '  </div>',
      '</div>'
    ].join('');

    host.querySelector('[data-back]').addEventListener('click', () => {
      currentTab = 'chat';
      location.hash = '#/app/chat';
    });
    host.querySelector('[data-new]').addEventListener('click', () => {
      location.hash = '#/app/chat/new';
    });
  }

  /* ============ 6. 对话框 ============ */
  function threadView(host, id) {
    enterFull();
    const boot = load();
    const c = findContact(boot, id);
    if (!c) { location.hash = '#/app/chat'; return; }
    /* 旧版落库时把 [状态]/[内心] 当成普通文字留下来了：打开会话时
       并进前一条 TA 消息的状态栏/内心，再从聊天记录里移除。 */
    if (scrubLegacyMeta(c)) save(boot);

    host.className = 'app-page oq-host';
    host.innerHTML = [
      '<div class="oq-app oq-thread">',
      '  <img class="oq-wall" data-wall hidden alt="">',
      '  <div class="oq-sct oq-sct-t"><div class="oq-sct-blur"></div><div class="oq-sct-tint"></div></div>',
      '  <div class="oq-sct oq-sct-b"><div class="oq-sct-blur"></div><div class="oq-sct-tint"></div></div>',
      '  <header class="oq-thd">',
      '    <button class="oq-thd-back" type="button" data-back aria-label="返回">' + chevronLeft() + '</button>',
      '    <div class="oq-thd-mid" data-profile>',
      '      ' + avatar(c, 'oq-thd-ava'),
      '      <span class="oq-thd-name"><i class="oq-thd-dot' + (c.online === false ? ' is-off' : '') + '"></i>' + esc(c.note || c.name) + '</span>',
      '    </div>',
      '    <div class="oq-thd-end">',
      '      <button class="oq-thd-btn" type="button" data-call aria-label="视频通话">' + phoneIcon() + '</button>',
      '    </div>',
      '  </header>',
      '  <div class="oq-log" data-log></div>',
      '  <div class="oq-bar" data-bar hidden></div>',
      '  <div class="oq-compose">',
      '    <div class="oq-rowin">',
      '      <button class="oq-plusbtn" type="button" data-act="plus" aria-label="更多">' + plusIcon() + '</button>',
      '      <form class="oq-field" data-form>',
      '        <input type="text" name="text" placeholder="发消息…" autocomplete="off" maxlength="200">',
      '        <button class="oq-reply" type="button" data-reply aria-label="让对方回一条" title="让对方回一条">' + replyIcon() + '</button>',
      '        <button class="oq-send" type="submit" aria-label="发送" title="发送">' + sendIcon() + '</button>',
      '      </form>',
      '    </div>',
      '    <div class="oq-tools">',
      '      <button class="oq-tool" type="button" data-act="voice" aria-label="语音">' + micIcon() + '</button>',
      '      <button class="oq-tool" type="button" data-act="image" aria-label="图片">' + imageIcon() + '</button>',
      '      <button class="oq-tool" type="button" data-act="camera" aria-label="相机">' + cameraIcon() + '</button>',
      '      <button class="oq-tool" type="button" data-act="emoji" aria-label="表情">' + stickerIcon() + '</button>',
      '    </div>',
      '    <div class="oq-panel" data-panel hidden></div>',
      '  </div>',
      '  <input type="file" accept="image/*" data-pickimg hidden>',
      '  <input type="file" data-pickfile hidden>',
      '  <input type="file" accept="image/*" data-pickstk hidden>',
      '</div>'
    ].join('');

    const log = host.querySelector('[data-log]');
    /* 滚动了才把顶栏下面那层渐隐收紧，没滚动时保持轻透 */
    const threadEl = host.querySelector('.oq-thread');
    if (threadEl && log) {
      const syncScrolled = () => {
        threadEl.classList.toggle('is-scrolled', log.scrollTop > 4);
      };
      log.addEventListener('scroll', syncScrolled, { passive: true });
      syncScrolled();
    }
    let twOnce = null;
    /* 只渲染最近这一段：聊天记录再多，DOM 也不会跟着无限长。
       往上翻可以点「查看更早」，一次多放 80 条。 */
    let renderLimit = 80;

    function renderLog(keepScroll, anchorIdx) {
      const fresh = findContact(load(), id);
      if (!fresh) return;
      scrubLegacyMeta(fresh);
      const msgs = fresh.messages || [];
      const total = msgs.length;
      const start = Math.max(0, total - renderLimit);
      const prevH = keepScroll ? log.scrollHeight : 0;
      const prevT = keepScroll ? log.scrollTop : 0;
      const parts = [];
      if (!total) {
        parts.push('<div class="oq-day">还没有消息，说点什么吧</div>');
      } else {
        if (start > 0) {
          parts.push('<button class="oq-day" type="button" data-more style="border:0;cursor:pointer;font:inherit;">查看更早的 ' + start + ' 条</button>');
        }
        parts.push('<div class="oq-day">' + (start > 0 ? '更早' : '今天') + '</div>');
        let prev = null;
        for (let i = start; i < total; i++) {
          const m = msgs[i];
          if (prev && gapMinutes(prev, m.t) >= 10) parts.push('<div class="oq-day">' + esc(m.t) + '</div>');
          parts.push(rowHTML(fresh, m, i));
          prev = m.t;
        }
      }
      log.innerHTML = parts.join('');
      hydrateMedia(log);
      const anchor = anchorIdx == null ? null : log.querySelector('[data-msg="' + anchorIdx + '"]');
      if (anchor) {
        const top = anchor.getBoundingClientRect().top - log.getBoundingClientRect().top + log.scrollTop;
        log.scrollTop = Math.max(0, top - 8);
      } else {
        log.scrollTop = keepScroll ? prevT + (log.scrollHeight - prevH) : log.scrollHeight;
      }
      const more = log.querySelector('[data-more]');
      if (more) more.addEventListener('click', () => {
        const first = log.querySelector('.oq-row');
        const keepIdx = first ? first.getAttribute('data-msg') : '';
        renderLimit += 80;
        renderLog(true, keepIdx);
      });

      /* 通话挂断后要刷新这一页（通话层不在路由里） */
      Miya.refreshThread = () => {
        if (document.body.contains(log) && location.hash.indexOf('/app/chat/' + id) >= 0) renderLog();
      };

      /* 逐字显示：只对刚收到的那条跑一次，重绘不重播 */
      if (twOnce) {
        /* 连发几条时排队打：轮到谁谁才露头，一条打完隔一小会儿再出下一条 */
        const jobs = Array.isArray(twOnce) ? twOnce : [twOnce];
        twOnce = null;
        const rows = jobs.map((j) => log.querySelector('[data-msg="' + j.idx + '"]'));
        rows.forEach((r, k) => { if (r && k > 0) r.style.visibility = 'hidden'; });
        const runJob = (k) => {
          if (k >= jobs.length) return;
          const row = rows[k];
          const node = row && row.querySelector('.oq-text');
          if (!row || !node || node.textContent.length !== jobs[k].len) { runJob(k + 1); return; }
          row.style.visibility = '';
          const full = node.textContent;
          let i2 = 0;
          node.classList.add('is-typing-in');
          const tick = () => {
            i2 += 1 + Math.floor(Math.random() * 2);
            node.textContent = full.slice(0, i2);
            log.scrollTop = log.scrollHeight;
            if (i2 < full.length) setTimeout(tick, 40);
            else {
              node.classList.remove('is-typing-in');
              log.scrollTop = log.scrollHeight;
              setTimeout(() => runJob(k + 1), Math.max(200, Math.min(2000, Number(Miya.settings.multiSendGap) || 800)));
            }
          };
          tick();
        };
        runJob(0);
      }
    }

    /* 流式每落一条只追加这一行，不再整段聊天记录重排。
       以前每来一行就 renderLog()，记录一多，DOM 和内存会被反复推高，
       手机上看着就像页面闪一下重新加载。 */
    function appendRow(c, m, idx) {
      if (!m || !document.body.contains(log)) return false;
      const prev = (c.messages || [])[idx - 1];
      const holder = document.createElement('div');
      holder.innerHTML = rowHTML(c, m, idx);
      const row = holder.firstElementChild;
      if (!row) return false;
      const frag = document.createDocumentFragment();
      if (idx === 0 || (prev && gapMinutes(prev.t, m.t) >= 10)) {
        const day = document.createElement('div');
        day.className = 'oq-day';
        day.textContent = idx === 0 ? '今天' : (m.t || '');
        frag.appendChild(day);
      }
      frag.appendChild(row);
      log.appendChild(frag);
      hydrateMedia(row);
      log.scrollTop = log.scrollHeight;
      return true;
    }

    /* 只换最后一颗气泡：回包结束后要补状态/内心，不用把整段记录重排 */
    function replaceRow(c, m, idx) {
      if (!m || !document.body.contains(log)) return false;
      const old = log.querySelector('[data-msg="' + idx + '"]');
      if (!old) return false;
      const holder = document.createElement('div');
      holder.innerHTML = rowHTML(c, m, idx);
      const row = holder.firstElementChild;
      if (!row) return false;
      old.replaceWith(row);
      hydrateMedia(row);
      log.scrollTop = log.scrollHeight;
      return true;
    }

    host.querySelector('[data-back]').addEventListener('click', () => {
      currentTab = 'chat';
      location.hash = '#/app/chat';
    });

    host.querySelector('[data-profile]').addEventListener('click', () => {
      location.hash = '#/app/chat/char/' + c.id + '/edit';
    });

    const callBtn = host.querySelector('[data-call]');
    if (callBtn) callBtn.addEventListener('click', () => {
      if (c.blocked) { Miya.toast('你已把 TA 拉黑'); return; }
      if (window.Miya && Miya.Call) Miya.Call.pick(c.id);
      else Miya.toast('通话模块没加载');
    });

    /* ============ 输入栏：五个图标都真跑 ============ */
    document.querySelectorAll('.oq-menu,.oq-mask,.oq-cam').forEach((n) => { n.remove(); });

    const formEl = host.querySelector('[data-form]');
    const inp = formEl.querySelector('input');
    const replyBtn = host.querySelector('[data-reply]');
    const barEl = host.querySelector('[data-bar]');
    const panelEl = host.querySelector('[data-panel]');
    const pickEl = host.querySelector('[data-pickimg]');
    const voiceBtn = host.querySelector('[data-act="voice"]');
    const pickFileEl = host.querySelector('[data-pickfile]');
    const pickStk = host.querySelector('[data-pickstk]');

    /* 自定义表情包：老版本存 dataURL 字符串，新版存 {img,name,meaning}。 */
    const STK_KEY = 'chat.stickers.v1';
    let stkPack = (window.Miya && Miya.Stickers) ? 'mimi' : 'custom';
    const loadStk = () => {
      const v = Miya.store.get(STK_KEY, []);
      if (!Array.isArray(v)) return [];
      return v.map((it) => {
        if (typeof it === 'string') return { img: it, name: '我的表情', meaning: '' };
        if (it && it.img) return it;
        return null;
      }).filter(Boolean);
    };

    let quoting = null;
    let editing = null;
    let rec = null;
    let recChunks = [];
    let recStream = null;
    let recT0 = 0;
    let recTick = null;
    let recCancel = false;
    let holdY = 0;
    let wantRec = false;

    function commit(fn) {
      const arr = load();
      const t = findContact(arr, id);
      if (!t) return;
      const before = (t.messages || []).length;
      fn(t);
      /* 我这边一开口，主动消息的计时就从头来 */
      if ((t.messages || []).slice(before).some((m) => m.from === 'me')) {
        t.nudgeStage = 0;
        if (t.nudgeOn) {
          nudgeSet(id, {
            base: Date.now(), stage: 0,
            first: MiyaAliveDelay(t.id, Math.max(10, Number(t.nudgeSec) || NUDGE_SEC_DEFAULT) * 1000)
          });
        }
      }
      t.ts = Date.now();
      save(arr);
      renderLog();
    }

    /* 发一条文字（引用/被拉黑/触发回复都在这里） */
    function sendText(text) {
      const arr = load();
      const target = findContact(arr, id);
      if (!target) return;
      const q = quoting;
      quoting = null;
      editing = null;
      paintBar();
      target.messages.push({ from: 'me', type: 'text', text: text, t: nowText(), ts: Date.now(), quote: q || undefined });
      target.ts = Date.now();
      target.nudgeStage = 0;
      save(arr);
      if (target.nudgeOn) {
        nudgeSet(id, {
          base: Date.now(), stage: 0,
          first: MiyaAliveDelay(target.id, Math.max(10, Number(target.nudgeSec) || NUDGE_SEC_DEFAULT) * 1000)
        });
      }
      renderLog();

      if (target.blocked) {
        const arr0 = load();
        const t0 = findContact(arr0, id);
        if (t0) {
          t0.messages.push({ type: 'system', text: '消息已发出，但被对方拒收了。', t: nowText(), ts: Date.now() });
          save(arr0);
          renderLog();
        }
        return;
      }
      /* 发出去就完了，回不回由输入框右边那个「让对方回一条」决定 */
    }

    function paintBar() {
      if (rec) {
        barEl.hidden = false;
        barEl.className = 'oq-bar is-rec';
        barEl.innerHTML = '<div class="oq-bar-in"><b>录音中 ' + Math.floor((Date.now() - recT0) / 1000) + 's</b>' +
          '<span>松手发送，上滑取消</span></div>';
        return;
      }
      if (editing) {
        barEl.hidden = false;
        barEl.className = 'oq-bar';
        barEl.innerHTML = '<div class="oq-bar-in"><b>编辑这条消息</b><span>' + esc(editing.text) + '</span></div>' +
          '<button class="oq-bar-x" type="button" data-x aria-label="取消">' + closeIcon() + '</button>';
        return;
      }
      if (quoting) {
        barEl.hidden = false;
        barEl.className = 'oq-bar';
        barEl.innerHTML = '<div class="oq-bar-in"><b>引用 ' + esc(quoting.name) + '</b><span>' + esc(quoting.text) + '</span></div>' +
          '<button class="oq-bar-x" type="button" data-x aria-label="取消">' + closeIcon() + '</button>';
        return;
      }
      barEl.hidden = true;
      barEl.className = 'oq-bar';
      barEl.innerHTML = '';
    }

    barEl.addEventListener('click', (e) => {
      if (!e.target.closest('[data-x]')) return;
      editing = null;
      quoting = null;
      inp.value = '';
      paintBar();
    });

    /* ---------- 底部面板：语音 / 表情包 / 更多 ---------- */
    function paintPanel(kind, force) {
      const cur = panelEl.dataset.kind || '';
      if (!kind || (cur === kind && !force)) {
        panelEl.hidden = true;
        panelEl.dataset.kind = '';
        panelEl.innerHTML = '';
        return;
      }
      panelEl.dataset.kind = kind;
      panelEl.hidden = false;

      if (kind === 'voice') {
        panelEl.className = 'oq-panel is-voice';
        panelEl.innerHTML = [
          '<button class="oq-hold" type="button" data-hold>',
          '  <span>按住 说话</span>',
          '  <i></i>',
          '</button>',
          '<div class="oq-vtype">',
          '  <input type="text" placeholder="也可以打字发过去…" maxlength="200" data-vtext autocomplete="off">',
          '  <button type="button" data-vsend aria-label="发送">' + sendIcon() + '</button>',
          '</div>'
        ].join('');
      } else if (kind === 'sticker') {
        const packs = (window.Miya && Miya.Stickers) ? Miya.Stickers.packs : [];
        if (stkPack !== 'custom' && !packs.some((x) => x.id === stkPack)) stkPack = packs.length ? packs[0].id : 'custom';
        const tabs = packs.map((p) =>
          '<button class="oq-stk-tab' + (stkPack === p.id ? ' is-on' : '') + '" type="button" data-stkpack="' + p.id + '">' + esc(p.name) + '</button>'
        ).join('') +
          '<button class="oq-stk-tab' + (stkPack === 'custom' ? ' is-on' : '') + '" type="button" data-stkpack="custom">我的</button>';
        let grid = '';
        if (stkPack === 'custom') {
          const list = loadStk();
          grid = '<div class="oq-stk-grid">' +
            '<button class="oq-stk-add" type="button" data-stk-add aria-label="上传表情">' + plusIcon() + '</button>' +
            list.map((it, i) => '<div class="oq-stk-cell">' +
              '<button type="button" class="oq-stk-btn" data-stk="custom:' + i + '" title="' + esc(it.name || '表情') + '">' +
              '<img src="' + esc(it.img) + '" alt="' + esc(it.name || '表情') + '"></button>' +
              '<button type="button" class="oq-stk-del" data-stkdel="' + i + '" aria-label="删除">' + closeIcon() + '</button>' +
              '</div>').join('') +
            '</div>' +
            (list.length ? '' : '<p class="oq-stk-empty">还没有自己的表情，点左边 + 上传；上传时可以给 TA 写一句它是什么意思</p>');
        } else {
          const pack = packs.find((x) => x.id === stkPack);
          grid = '<div class="oq-stk-grid">' +
            (pack ? pack.items.map((it, i) =>
              '<div class="oq-stk-cell"><button type="button" class="oq-stk-btn" data-stk="' + pack.id + ':' + i + '" title="' + esc(it.name) + '">' +
              '<img loading="lazy" decoding="async" src="' + esc(it.src) + '" alt="' + esc(it.name) + '"></button></div>'
            ).join('') : '') +
            '</div>';
        }
        panelEl.className = 'oq-panel is-stk';
        panelEl.innerHTML = '<div class="oq-stk-tabs">' + tabs + '</div>' + grid;
      } else {
        panelEl.className = 'oq-panel is-grid';
        panelEl.innerHTML = [
          ['doc', '文档文件', fileIcon()],
          ['red', '红包', redIcon()],
          ['mphone', 'TA的手机', mobileIcon()],
          ['mcp', 'MCP 工具', mcpIcon()],
          ['info', '聊天信息', menuIcon()],
          ['persona', '人设', contactIcon()]
        ].map((it) => '<button type="button" class="oq-grid-item" data-g="' + it[0] + '">' +
          '<span class="oq-grid-ic">' + it[2] + '</span><b>' + it[1] + '</b></button>').join('');
      }
      log.scrollTop = log.scrollHeight;
    }

    panelEl.addEventListener('click', (e) => {
      /* 切换内置 / 我的表情 */
      const pk = e.target.closest('[data-stkpack]');
      if (pk) { stkPack = pk.dataset.stkpack; paintPanel('sticker', true); return; }

      /* 上传表情 */
      if (e.target.closest('[data-stk-add]')) { pickStk.click(); return; }

      /* 删除表情 */
      const del = e.target.closest('[data-stkdel]');
      if (del) {
        const list = loadStk();
        list.splice(parseInt(del.dataset.stkdel, 10), 1);
        Miya.store.set(STK_KEY, list);
        paintPanel('sticker', true);
        return;
      }

      /* 发一个表情：内置的带名字和意思，自己的带名字（如果有） */
      const st = e.target.closest('[data-stk]');
      if (st) {
        const key = String(st.dataset.stk || '');
        let msg = null;
        if (key.indexOf('custom:') === 0) {
          const idx = parseInt(key.slice(7), 10);
          const it = loadStk()[idx];
          if (!it) return;
          msg = { img: it.img, name: it.name || '我的表情', meaning: it.meaning || '', pack: '我的', stickerId: 'custom-' + idx };
        } else {
          const cut = key.lastIndexOf(':');
          if (!window.Miya || !Miya.Stickers || cut < 0) return;
          const pack = Miya.Stickers.packs.find((x) => x.id === key.slice(0, cut));
          const it = pack && pack.items[parseInt(key.slice(cut + 1), 10)];
          if (!it) return;
          msg = { img: it.src, name: it.name, meaning: it.meaning || it.name, pack: it.pack, stickerId: it.id };
        }
        commit((t) => t.messages.push(Object.assign({ from: 'me', type: 'sticker', t: nowText(), ts: Date.now() }, msg)));
        /* 发完不自动让对方回，等用户点「让对方回一条」 */
        return;
      }

      /* 语音卡片里自己打字发 */
      if (e.target.closest('[data-vsend]')) {
        const vi = panelEl.querySelector('[data-vtext]');
        const text = (vi && vi.value || '').trim();
        if (!text) { Miya.toast('先写点什么'); return; }
        vi.value = '';
        sendText(text);
        return;
      }

      const g = e.target.closest('[data-g]');
      if (!g) return;
      const k = g.dataset.g;
      paintPanel(null);
      if (k === 'doc') {
        pickFileEl.click();
      } else if (k === 'red') {
        openRed();
      } else if (k === 'mphone') {
        openPhone();
      } else if (k === 'mcp') {
        openMcp();
      } else if (k === 'info') {
        location.hash = '#/app/chat/info/' + id;
      } else if (k === 'persona') {
        if (window.MiyaChatPlus && MiyaChatPlus.openPersona) MiyaChatPlus.openPersona(id);
        else Miya.toast('人设模块没加载');
      }
    });

    /* 按住说话 */
    panelEl.addEventListener('pointerdown', (e) => {
      const hold = e.target.closest('[data-hold]');
      if (!hold) return;
      e.preventDefault();
      try { hold.setPointerCapture(e.pointerId); } catch (err) {}
      holdY = e.clientY;
      recCancel = false;
      wantRec = true;
      hold.classList.add('is-down');
      hold.classList.remove('is-cancel');
      startVoice();
    });

    panelEl.addEventListener('pointermove', (e) => {
      const hold = e.target.closest('[data-hold]');
      if (!hold || !rec) return;
      const up = holdY - e.clientY;
      if (up > 56 && !recCancel) {
        recCancel = true;
        hold.classList.add('is-cancel');
      } else if (up <= 56 && recCancel) {
        recCancel = false;
        hold.classList.remove('is-cancel');
      }
    });

    function endHold(e) {
      wantRec = false;
      const hold = panelEl.querySelector('[data-hold]');
      if (hold) {
        hold.classList.remove('is-down');
        hold.classList.remove('is-cancel');
      }
      if (rec) {
        const cancel = recCancel;
        recCancel = false;
        stopVoice(cancel);
      }
    }

    panelEl.addEventListener('pointerup', endHold);
    panelEl.addEventListener('pointercancel', () => {
      recCancel = true;
      endHold();
    });

    /* ---------- 图片 ---------- */
    pickEl.addEventListener('change', () => {
      const f = pickEl.files && pickEl.files[0];
      pickEl.value = '';
      if (!f) return;
      fileToDataUrl(f, (out) => {
        if (!out) { Miya.toast('这张图读不出来'); return; }
        sendImage(out);
      });
    });

    function sendImage(data) {
      /* 图片正文进 IndexedDB，聊天记录只留一个 imgId。
         否则一张图就把 chat.contacts.v5 顶爆，表现就是「发出去不显示」。
         发完不自动让对方回：等用户点输入框右边那个「让对方回一条」再回。 */
      const mid = 'me_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
      mediaPut(mid, data).then(() => {
        commit((t) => t.messages.push({ from: 'me', type: 'image', imgId: mid, t: nowText(), ts: Date.now() }));
      }).catch(() => {
        /* 图片库都写不进时才退回老写法；至少这次会话里还能看见 */
        commit((t) => t.messages.push({ from: 'me', type: 'image', img: data, t: nowText(), ts: Date.now() }));
        Miya.toast('图片没存进媒体库，可能重开就没了');
      });
    }

    /* ---------- 表情包：上传自己的图 ---------- */
    pickStk.addEventListener('change', () => {
      const f = pickStk.files && pickStk.files[0];
      pickStk.value = '';
      if (!f) return;
      const img = new Image();
      const url = URL.createObjectURL(f);
      img.onload = function () {
        const max = 240;
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const cv = document.createElement('canvas');
        cv.width = w;
        cv.height = h;
        cv.getContext('2d').drawImage(img, 0, 0, w, h);
        let out = '';
        try { out = cv.toDataURL('image/webp', 0.9); } catch (e) { out = ''; }
        if (!out) { try { out = cv.toDataURL('image/png'); } catch (e2) { out = ''; } }
        URL.revokeObjectURL(url);
        if (!out) { Miya.toast('这张图读不出来'); return; }
        const list = loadStk();
        if (list.length >= 60) { Miya.toast('最多存 60 个表情'); return; }
        const fallback = String(f.name || '').replace(/\.[^.]+$/, '').trim().slice(0, 16) || '我的表情';
        const label = window.prompt('给这个表情起个名字（可写成「名字｜意思」，TA 会照这个理解）', fallback);
        if (label === null) return;
        const parts = String(label || '').split(/[｜|]/);
        const name = (parts[0] || fallback).trim().slice(0, 16) || fallback;
        const meaning = (parts[1] || '').trim().slice(0, 40);
        list.push({ img: out, name: name, meaning: meaning, ts: Date.now() });
        Miya.store.set(STK_KEY, list);
        stkPack = 'custom';
        paintPanel('sticker', true);
      };
      img.onerror = function () { URL.revokeObjectURL(url); Miya.toast('这张图读不出来'); };
      img.src = url;
    });

    /* ---------- 文档文件 ---------- */
    pickFileEl.addEventListener('change', () => {
      const f = pickFileEl.files && pickFileEl.files[0];
      pickFileEl.value = '';
      if (!f) return;
      if (f.size > 2 * 1024 * 1024) { Miya.toast('文件超过 2MB，浏览器里存不下'); return; }
      const fr = new FileReader();
      fr.onload = () => {
        const src = String(fr.result || '');
        const id2 = 'file_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
        /* 文件也走 IndexedDB，localStorage 只留文件名和大小 */
        mediaPut(id2, src).then(() => {
          commit((t) => t.messages.push({
            from: 'me', type: 'file',
            name: f.name, size: f.size, mime: f.type || '',
            dataId: id2, t: nowText(), ts: Date.now()
          }));
        }).catch(() => {
          commit((t) => t.messages.push({
            from: 'me', type: 'file',
            name: f.name, size: f.size, mime: f.type || '',
            data: src, t: nowText(), ts: Date.now()
          }));
        });
      };
      fr.onerror = () => Miya.toast('这个文件读不出来');
      fr.readAsDataURL(f);
    });

    /* ---------- 通用底部卡片 ---------- */
    function openSheet(html, cls) {
      const mask = document.createElement('div');
      mask.className = 'oq-sheet-mask';
      const box = document.createElement('div');
      box.className = 'oq-sheet' + (cls ? ' ' + cls : '');
      box.innerHTML = html;
      mask.appendChild(box);
      document.body.appendChild(mask);
      requestAnimationFrame(() => mask.classList.add('is-in'));
      const close = () => {
        mask.classList.remove('is-in');
        setTimeout(() => { if (mask.parentNode) mask.parentNode.removeChild(mask); }, 180);
      };
      mask.addEventListener('click', (e) => {
        if (e.target === mask || e.target.closest('[data-close]')) close();
      });
      return { mask: mask, box: box, close: close };
    }

    /* ---------- 红包 ---------- */
    function openRedCard(m) {
      openSheet([
        '<div class="oq-red-detail">',
        '  <span class="oq-red-face">' + esc((c.note || c.name || '红').slice(0, 1)) + '</span>',
        '  <p>' + esc(m.note || '恭喜发财，大吉大利') + '</p>',
        '  <b>¥' + esc(m.amount) + '</b>',
        '  <em>已存入零钱</em>',
        '</div>',
        '<button class="oq-sheet-cancel" type="button" data-close>知道了</button>'
      ].join(''), 'is-red');
    }

    function openRed() {
      const sh = openSheet([
        '<h3 class="oq-sheet-t">发红包</h3>',
        '<div class="oq-red-amt"><span>¥</span><input type="text" inputmode="decimal" placeholder="0.00" data-red-amt></div>',
        '<input class="oq-sheet-in" type="text" maxlength="16" value="恭喜发财，大吉大利" data-red-note>',
        '<button class="oq-sheet-btn" type="button" data-red-go>塞钱进红包</button>',
        '<button class="oq-sheet-cancel" type="button" data-close>取消</button>'
      ].join(''));

      sh.box.querySelector('[data-red-go]').addEventListener('click', () => {
        const raw = (sh.box.querySelector('[data-red-amt]').value || '').trim();
        const num = parseFloat(raw);
        if (!num || num <= 0) { Miya.toast('金额要大于 0'); return; }
        if (num > 2000) { Miya.toast('单个红包最多 2000'); return; }
        const note = (sh.box.querySelector('[data-red-note]').value || '').trim() || '恭喜发财，大吉大利';
        sh.close();
        commit((t) => t.messages.push({ from: 'me', type: 'red', amount: num.toFixed(2), note: note, t: nowText(), ts: Date.now() }));
      });
    }

    /* ---------- 位置 ---------- */
    function openLoc() {
      const sh = openSheet([
        '<h3 class="oq-sheet-t">发送位置</h3>',
        '<input class="oq-sheet-in" type="text" maxlength="24" placeholder="地点名称，比如「钟楼」" data-loc-name>',
        '<p class="oq-sheet-tip" data-loc-tip>正在取当前位置…</p>',
        '<button class="oq-sheet-btn" type="button" data-loc-go>发送</button>',
        '<button class="oq-sheet-cancel" type="button" data-close>取消</button>'
      ].join(''));

      let coords = '';
      const tip = sh.box.querySelector('[data-loc-tip]');
      if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
          (p) => {
            coords = p.coords.latitude.toFixed(4) + ', ' + p.coords.longitude.toFixed(4);
            if (tip) tip.textContent = '当前位置 ' + coords;
          },
          () => { if (tip) tip.textContent = '拿不到定位，只发地名也可以'; },
          { timeout: 6000 }
        );
      } else if (tip) {
        tip.textContent = '这台设备不支持定位，只发地名也可以';
      }

      sh.box.querySelector('[data-loc-go]').addEventListener('click', () => {
        const place = (sh.box.querySelector('[data-loc-name]').value || '').trim();
        if (!place) { Miya.toast('写个地名吧'); return; }
        sh.close();
        commit((t) => t.messages.push({ from: 'me', type: 'location', place: place, addr: coords, t: nowText(), ts: Date.now() }));
      });
    }

    /* ---------- MCP 工具 ---------- */
    function openMcp() {
      if (!window.Miya || !Miya.MCP) { Miya.toast('MCP 模块没加载'); return; }
      const sh = openSheet('', 'is-mcp');
      let page = 'list';
      let cur = null;
      let busy = false;

      function listHTML() {
        const servers = Miya.MCP.list();
        const rows = servers.map((s) => {
          const on = s.enabled !== false;
          return [
            '<div class="mcp-card' + (on ? '' : ' is-off') + '" data-mcp-open="' + esc(s.id) + '">',
            '  <div class="mcp-card-main">',
            '    <b>' + esc(s.name || '未命名 MCP') + '</b>',
            '    <em>' + esc(s.url || '还没填地址') + '</em>',
            '    <small>' + (s.tools && s.tools.length ? s.tools.length + ' 个工具' : (s.error ? '连接失败' : '还没连接')) +
            (s.error ? ' · ' + esc(s.error) : '') + '</small>',
            '  </div>',
            '  <label class="mcp-sw" data-mcp-sw="' + esc(s.id) + '">',
            '    <input type="checkbox"' + (on ? ' checked' : '') + '>',
            '    <i></i>',
            '  </label>',
            '</div>'
          ].join('');
        }).join('');
        return [
          '<h3 class="oq-sheet-t">MCP 工具</h3>',
          '<p class="oq-sheet-tip">连上以后，TA 会在聊天里自己判断什么时候调用。只支持 Streamable HTTP。</p>',
          servers.length ? '<div class="mcp-list">' + rows + '</div>' : '<p class="mcp-empty">还没有 MCP 服务器</p>',
          '<button class="oq-sheet-btn" type="button" data-mcp-add>添加 MCP 服务器</button>',
          '<button class="oq-sheet-cancel" type="button" data-close>关闭</button>'
        ].join('');
      }

      function editHTML() {
        const s = cur || {};
        const status = s.error
          ? '<p class="mcp-status is-bad">' + esc(s.error) + '</p>'
          : (s.tools && s.tools.length
            ? '<p class="mcp-status is-ok">已连接，' + s.tools.length + ' 个工具</p>'
            : '<p class="mcp-status">还没连接</p>');
        const tools = (s.tools && s.tools.length)
          ? '<div class="mcp-tools">' + s.tools.map((t) => '<span>' + esc(t.name) + '</span>').join('') + '</div>'
          : '';
        return [
          '<h3 class="oq-sheet-t">' + (s.id && Miya.MCP.get(s.id) ? '编辑 MCP' : '添加 MCP') + '</h3>',
          '<label class="mcp-field"><span>名称</span>',
          '  <input class="oq-sheet-in" type="text" maxlength="24" data-mcp-name value="' + esc(s.name || '') + '" placeholder="比如：我的笔记">',
          '</label>',
          '<label class="mcp-field"><span>地址</span>',
          '  <input class="oq-sheet-in" type="text" data-mcp-url value="' + esc(s.url || '') + '" placeholder="https://example.com/mcp">',
          '</label>',
          '<label class="mcp-field"><span>请求头（可留空）</span>',
          '  <textarea class="mcp-headers" data-mcp-head placeholder="Authorization: Bearer xxx">' + esc(s.headers || '') + '</textarea>',
          '</label>',
          '<p class="mcp-hint">一行一个请求头。地址要能直接 POST，通常是 https://…/mcp；老的 /sse 双端点不支持。</p>',
          status, tools,
          '<button class="oq-sheet-btn" type="button" data-mcp-connect' + (busy ? ' disabled' : '') + '>' + (busy ? '连接中…' : '保存并连接') + '</button>',
          '<button class="oq-sheet-cancel" type="button" data-mcp-back>返回</button>',
          s.id ? '<button class="mcp-del" type="button" data-mcp-del>删除这个服务器</button>' : ''
        ].join('');
      }

      function paint() {
        sh.box.innerHTML = page === 'edit' ? editHTML() : listHTML();
      }

      function readForm() {
        const name = sh.box.querySelector('[data-mcp-name]');
        const url = sh.box.querySelector('[data-mcp-url]');
        const head = sh.box.querySelector('[data-mcp-head]');
        cur = Object.assign({}, cur || {}, {
          name: name ? name.value.trim() : '',
          url: url ? url.value.trim() : '',
          headers: head ? head.value : ''
        });
      }

      sh.box.addEventListener('click', (e) => {
        const add = e.target.closest('[data-mcp-add]');
        if (add) { cur = { name: '', url: '', headers: '', enabled: true, tools: [] }; page = 'edit'; paint(); return; }

        const back = e.target.closest('[data-mcp-back]');
        if (back) { readForm(); page = 'list'; paint(); return; }

        const sw = e.target.closest('[data-mcp-sw]');
        if (sw) {
          const box = sw.querySelector('input');
          Miya.MCP.toggle(sw.dataset.mcpSw, !!(box && box.checked));
          return;
        }

        const open = e.target.closest('[data-mcp-open]');
        if (open) {
          const s = Miya.MCP.get(open.dataset.mcpOpen);
          if (s) { cur = Object.assign({}, s); page = 'edit'; paint(); }
          return;
        }

        const conn = e.target.closest('[data-mcp-connect]');
        if (conn) {
          readForm();
          if (!cur.url) { Miya.toast('先填 MCP 地址'); return; }
          busy = true;
          cur.error = '';
          paint();
          Miya.MCP.test(cur).then((s) => {
            busy = false;
            cur = Object.assign({}, s);
            Miya.toast(s.tools.length ? ('连上了，' + s.tools.length + ' 个工具') : '连上了，但没列出工具');
            paint();
          }).catch((err) => {
            busy = false;
            cur.error = String((err && err.message) || err).slice(0, 200);
            paint();
          });
          return;
        }

        const del = e.target.closest('[data-mcp-del]');
        if (del && cur && cur.id) {
          if (!window.confirm('删掉「' + (cur.name || '这个 MCP') + '」？')) return;
          Miya.MCP.remove(cur.id);
          cur = null;
          page = 'list';
          paint();
          Miya.toast('删掉了');
        }
      });

      sh.box.addEventListener('input', (e) => {
        if (e.target.closest('[data-mcp-name],[data-mcp-url],[data-mcp-head]')) readForm();
      });

      paint();
    }

    /* ---------- TA 的手机（只读） ---------- */
    function mpRow(m) {
      if (m.type === 'system') return '<div class="oq-mp-sys">' + esc(m.text) + '</div>';
      if (m.retracted) return '<div class="oq-mp-sys">' + (m.from === 'me' ? '你' : 'TA') + '撤回了一条消息</div>';
      const mine = m.from === 'me';
      let body = '';
      if (m.type === 'image') body = '<img class="oq-mp-img" src="' + esc(m.img || '') + '" alt="">';
      else if (m.type === 'sticker') body = '<img class="oq-mp-stk" src="' + esc(m.img || '') + '" alt="' + esc(m.name || '表情') + '">';
      else if (m.type === 'voice') body = '<span class="oq-mp-mini">语音 ' + esc(m.dur) + '"</span>';
      else if (m.type === 'file') body = '<span class="oq-mp-mini">' + esc(m.name) + '</span>';
      else if (m.type === 'red') body = '<span class="oq-mp-mini">红包 ¥' + esc(m.amount) + '</span>';
      else if (m.type === 'location') body = '<span class="oq-mp-mini">位置 ' + esc(m.place) + '</span>';
      else body = esc(stripTimePrefix(m.text || ''));
      return '<div class="oq-mp-row ' + (mine ? 'me' : 'them') + '"><div class="oq-mp-bubble">' + body + '</div></div>';
    }

    function openPhone() {
      const c2 = findContact(load(), id) || c;
      const name = c2.note || c2.name || 'TA';
      const msgs = c2.messages || [];
      const last = msgs.slice(-3).reverse();

      const sh = openSheet('', 'is-phone');

      const home = () => {
        sh.box.innerHTML = [
          '<div class="oq-mp">',
          '  <div class="oq-mp-status"><span>' + nowText() + '</span><span class="oq-mp-bat"><i></i></span></div>',
          '  <div class="oq-mp-clock"><b>' + nowText() + '</b><span>12月5日 星期六</span></div>',
          '  <div class="oq-mp-apps">',
          '    <button class="oq-mp-app" type="button" data-mp-chat>',
          '      <span class="oq-mp-ic">' + msgIcon() + '</span><b>信息</b>',
          (last.length ? '<em>' + last.length + '</em>' : ''),
          '    </button>',
          '  </div>',
          '  <div class="oq-mp-foot">' + esc(name) + ' 的手机 · 只能看</div>',
          '</div>',
          '<button class="oq-sheet-cancel" type="button" data-close>收起</button>'
        ].join('');
        const btn = sh.box.querySelector('[data-mp-chat]');
        if (btn) btn.addEventListener('click', chat);
      };

      const chat = () => {
        sh.box.classList.add('is-chat');
        sh.box.innerHTML = [
          '<div class="oq-mp-nav"><button type="button" data-mp-back aria-label="返回">' + chevronLeft() + '</button>' +
          '<span>' + esc(name) + '</span><i></i></div>',
          '<div class="oq-mp-log">',
          (msgs.length ? msgs.map(mpRow).join('') : '<div class="oq-mp-sys">还没有聊天记录</div>'),
          '</div>',
          '<div class="oq-mp-note">这是 TA 手机里和你的对话，只读</div>'
        ].join('');
        const back = sh.box.querySelector('[data-mp-back]');
        if (back) back.addEventListener('click', () => { sh.box.classList.remove('is-chat'); home(); });
        const lg = sh.box.querySelector('.oq-mp-log');
        if (lg) lg.scrollTop = lg.scrollHeight;
      };

      home();
    }

    /* ---------- 相机 ---------- */
    async function openCamera() {
      let stream = null;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'user' } }, audio: false });
      } catch (e1) {
        try { stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false }); }
        catch (e2) { Miya.toast('没拿到摄像头权限'); return; }
      }
      const box = document.createElement('div');
      box.className = 'oq-cam';
      box.innerHTML = '<video autoplay playsinline muted></video>' +
        '<div class="oq-cam-bar">' +
        '<button class="oq-cam-x" type="button" data-cam-x aria-label="取消">' + closeIcon() + '</button>' +
        '<button class="oq-cam-shot" type="button" data-cam-shot aria-label="拍照"><i></i></button>' +
        '<span class="oq-cam-gap"></span>' +
        '</div>';
      document.body.appendChild(box);

      const v = box.querySelector('video');
      v.srcObject = stream;

      const stop = () => {
        stream.getTracks().forEach((t) => { try { t.stop(); } catch (e) {} });
        if (box.parentNode) box.parentNode.removeChild(box);
      };
      box.querySelector('[data-cam-x]').addEventListener('click', stop);
      box.querySelector('[data-cam-shot]').addEventListener('click', () => {
        const w = v.videoWidth || 720;
        const h = v.videoHeight || 960;
        const scale = Math.min(1, 1024 / Math.max(w, h));
        const cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(w * scale));
        cv.height = Math.max(1, Math.round(h * scale));
        cv.getContext('2d').drawImage(v, 0, 0, cv.width, cv.height);
        let out = '';
        try { out = cv.toDataURL('image/jpeg', 0.88); } catch (e) { out = ''; }
        stop();
        if (!out) { Miya.toast('拍照失败了'); return; }
        sendImage(out);
      });
    }

    /* ---------- 语音条：按住说话，松手发送，上滑取消 ---------- */
    function stopRecStream() {
      if (recStream) {
        recStream.getTracks().forEach((t) => { try { t.stop(); } catch (e) {} });
        recStream = null;
      }
      clearInterval(recTick);
      recTick = null;
    }

    async function startVoice() {
      if (rec) return;
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) {
        Miya.toast('这个浏览器录不了音，用文字吧');
        return;
      }
      try {
        recStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch (e) {
        Miya.toast('没拿到麦克风权限');
        return;
      }
      /* 授权弹窗期间手指已经松了：不录 */
      if (!wantRec) {
        stopRecStream();
        return;
      }
      recChunks = [];
      recT0 = Date.now();
      let mr = null;
      try { mr = new MediaRecorder(recStream); }
      catch (e) { stopRecStream(); Miya.toast('录音起不来'); return; }
      rec = mr;
      voiceBtn.classList.add('is-rec');

      mr.ondataavailable = (ev) => { if (ev.data && ev.data.size) recChunks.push(ev.data); };
      mr.onstop = () => {
        const dur = Math.max(1, Math.round((Date.now() - recT0) / 1000));
        const type = mr.mimeType || 'audio/webm';
        const blob = new Blob(recChunks, { type: type });
        const cancelled = !!mr.cancelled;
        recChunks = [];
        rec = null;
        voiceBtn.classList.remove('is-rec');
        stopRecStream();
        paintBar();
        if (cancelled) { Miya.toast('已取消'); return; }
        if (!blob.size) { Miya.toast('这段没录到声音'); return; }
        const fr = new FileReader();
        fr.onload = () => {
          const src = String(fr.result || '');
          const id2 = 'aud_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
          /* 语音也走 IndexedDB，别把整段 base64 塞进 localStorage */
          mediaPut(id2, src).then(() => {
            commit((t) => t.messages.push({ from: 'me', type: 'voice', dur: dur, audioId: id2, t: nowText(), ts: Date.now() }));
          }).catch(() => {
            commit((t) => t.messages.push({ from: 'me', type: 'voice', dur: dur, audio: src, t: nowText(), ts: Date.now() }));
          });
        };
        fr.readAsDataURL(blob);
      };

      try { mr.start(); } catch (e) { rec = null; stopRecStream(); Miya.toast('录音起不来'); return; }
      paintBar();
      recTick = setInterval(paintBar, 500);
      setTimeout(() => { if (rec && rec === mr) { try { mr.stop(); } catch (e) {} } }, 30000);
    }

    function stopVoice(cancel) {
      if (!rec) return;
      if (cancel) rec.cancelled = true;
      try { rec.stop(); } catch (e) {}
      paintBar();
    }

    /* ---------- 长按悬浮菜单 ---------- */
    let menuEl = null;
    let menuMask = null;
    let lpTimer = null;
    let lpFrom = null;
    let lpFired = false;
    let lpAt = 0;

    function closeMenu() {
      clearTimeout(lpTimer);
      lpTimer = null;
      lpFrom = null;
      if (menuEl && menuEl.parentNode) menuEl.parentNode.removeChild(menuEl);
      if (menuMask && menuMask.parentNode) menuMask.parentNode.removeChild(menuMask);
      menuEl = null;
      menuMask = null;
    }

    function copyText(s) {
      const fb = () => {
        const ta = document.createElement('textarea');
        ta.value = s;
        ta.style.position = 'fixed';
        ta.style.top = '-999px';
        document.body.appendChild(ta);
        ta.select();
        let ok = false;
        try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
        document.body.removeChild(ta);
        Miya.toast(ok ? '已复制' : '复制失败');
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(s).then(() => Miya.toast('已复制'), fb);
      } else fb();
    }

    function menuItem(k, label, danger) {
      return '<button type="button" class="oq-menu-item' + (danger ? ' is-danger' : '') +
        '" data-m="' + k + '">' + label + '</button>';
    }

    function openMenu(idx, x, y) {
      closeMenu();
      const t = findContact(load(), id);
      if (!t) return;
      const m = (t.messages || [])[idx];
      if (!m || m.type === 'system' || m.retracted) return;
      const mine = m.from === 'me';

      let html = '';
      if ((m.type === 'image' || m.type === 'sticker') && m.img) html += menuItem('savephoto', '存入相册');
      if (m.type === 'text') html += menuItem('copy', '复制');
      html += menuItem('quote', '引用');
      if (mine && m.type === 'text') html += menuItem('edit', '编辑');
      if (mine) html += menuItem('retract', '撤回');
      if (!mine && m.type === 'text') html += menuItem('retry', '重新回复');
      html += '<i class="oq-menu-hr"></i>';
      html += menuItem('del', '删除', true);
      html += menuItem('delAfter', '删除以下', true);

      const mask = document.createElement('div');
      mask.className = 'oq-mask';
      mask.addEventListener('click', closeMenu);
      document.body.appendChild(mask);
      menuMask = mask;

      const el = document.createElement('div');
      el.className = 'oq-menu';
      el.innerHTML = html + '<i class="oq-menu-tri"></i>';
      document.body.appendChild(el);
      menuEl = el;

      const r = el.getBoundingClientRect();
      let left = x - r.width / 2;
      left = Math.max(8, Math.min(window.innerWidth - r.width - 8, left));
      let top = y - r.height - 14;
      if (top < 10) {
        top = y + 20;
        el.classList.add('is-below');
      }
      el.style.left = Math.round(left) + 'px';
      el.style.top = Math.round(top) + 'px';

      const tri = el.querySelector('.oq-menu-tri');
      const tx = Math.max(16, Math.min(r.width - 16, x - left));
      tri.style.left = Math.round(tx - 6) + 'px';

      el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-m]');
        if (!b) return;
        closeMenu();
        runMenuAction(b.dataset.m, idx, t);
      });
    }

    function runMenuAction(act, idx, t) {
      const m = (t.messages || [])[idx];
      if (!m) return;

      if (act === 'copy') { copyText(m.text || ''); return; }

      if (act === 'savephoto') {
        if (!Miya.Photos) { Miya.toast('相册还没加载好'); return; }
        Miya.Photos.save(m.img, { kind: 'chat', name: t.name }).catch((err) => {
          Miya.toast('没存上：' + String((err && err.message) || err));
        });
        return;
      }

      if (act === 'quote') {
        const label = m.type === 'voice' ? '[语音]' : m.type === 'image' ? '[图片]' : m.text || '';
        quoting = { name: m.from === 'me' ? ME.name : (t.note || t.name), text: label };
        editing = null;
        paintBar();
        inp.focus();
        return;
      }

      if (act === 'edit') {
        editing = { idx: idx, text: m.text || '' };
        quoting = null;
        paintBar();
        inp.value = m.text || '';
        inp.focus();
        return;
      }

      if (act === 'retract') {
        commit((x) => { const mm = x.messages[idx]; if (mm) mm.retracted = true; });
        Miya.toast('已撤回');
        return;
      }

      if (act === 'retry') {
        let last = '';
        for (let k = idx - 1; k >= 0; k--) {
          const mm = t.messages[k];
          if (mm && mm.from === 'me' && mm.type === 'text' && !mm.retracted) { last = mm.text || ''; break; }
        }
        commit((x) => { x.messages.splice(idx); });
        if (last) {
          inp.value = last;
          inp.focus();
          Miya.toast('已删掉这条，要说的话放进输入框了');
        } else {
          Miya.toast('已删除');
        }
        return;
      }

      if (act === 'del') { commit((x) => { x.messages.splice(idx, 1); }); return; }

      if (act === 'delAfter') {
        commit((x) => { x.messages.splice(idx); });
        Miya.toast('已删除这条及之后');
      }
    }

    log.addEventListener('pointerdown', (e) => {
      if (menuEl) { closeMenu(); return; }
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const row = e.target.closest('.oq-row[data-msg]');
      if (!row) return;
      const idx = parseInt(row.dataset.msg, 10);
      if (isNaN(idx)) return;
      lpFrom = { x: e.clientX, y: e.clientY };
      lpFired = false;
      clearTimeout(lpTimer);
      lpTimer = setTimeout(() => {
        lpTimer = null;
        if (!lpFrom) return;
        const px = lpFrom.x;
        const py = lpFrom.y;
        lpFired = true;
        lpAt = Date.now();
        openMenu(idx, px, py);
      }, 500);
    });

    log.addEventListener('pointermove', (e) => {
      if (!lpFrom) return;
      if (Math.abs(e.clientX - lpFrom.x) > 10 || Math.abs(e.clientY - lpFrom.y) > 10) {
        clearTimeout(lpTimer);
        lpTimer = null;
        lpFrom = null;
      }
    });

    ['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) => {
      log.addEventListener(ev, () => {
        clearTimeout(lpTimer);
        lpTimer = null;
        lpFrom = null;
      });
    });

    log.addEventListener('contextmenu', (e) => {
      const row = e.target.closest('.oq-row[data-msg]');
      if (!row) return;
      e.preventDefault();
      const idx = parseInt(row.dataset.msg, 10);
      if (!isNaN(idx)) openMenu(idx, e.clientX, e.clientY);
    });

    /* ---------- 工具按钮分发 ---------- */
    Miya.$$('[data-act]', host).forEach((btn) => {
      btn.addEventListener('click', () => {
        const k = btn.dataset.act;
        if (k === 'voice') {
          paintPanel('voice');
        } else if (k === 'image') {
          pickEl.click();
        } else if (k === 'camera') {
          openCamera();
        } else if (k === 'emoji') {
          paintPanel('sticker');
        } else if (k === 'plus') {
          paintPanel('plus');
        }
      });
    });

    /* ---------- 对方回复（发送文字/图片/语音都走这里） ---------- */
    /* 聊天里张口要照片，就让 TA 拍一张发过来（不放按钮） */
    let photoBusy = false;

    function photoAsk(t) {
      const list = (t && t.messages) || [];
      for (let i = list.length - 1; i >= 0; i--) {
        const m = list[i];
        if (m.from !== 'me') continue;
        if (m.type !== 'text' || m.ph) return '';
        const s = String(m.text || '');
        /* 得是「跟对方要照片」的口气，随口提一句不算 */
        if (!/你|吗|吧|呢|？|\?|给我/.test(s)) return '';
        const want = /(发|拍|来|给|想看|看看|有没有).{0,6}(照片|自拍|图|一张)/.test(s) ||
          /(自拍|合照|合影)/.test(s) || /看看你/.test(s);
        if (!want) return '';
        const kind = /合照|合影|一起拍|一起照/.test(s) ? 'both'
          : /拍我|拍一下我|拍张我|给我拍/.test(s) ? 'you'
            : 'self';
        return { idx: i, kind: kind };
      }
      return '';
    }

    /* 聊天里对方发出来的图，统一落进相册 */
    function saveChatPhoto(src, kind) {
      if (!src) return;
      if (!(window.Miya && Miya.Photos && typeof Miya.Photos.save === 'function')) return;
      Miya.Photos.save(src, { name: kind === 'both' ? '合照' : '照片', kind: 'ai' }).catch((e) => {
        Miya.toast('相册没存上：' + String((e && e.message) || e).slice(0, 24));
      });
    }

    /* 对方在回复里写了 [图片:画面描述]：真的生成一张，再落成 TA 的图片气泡。
       生成期间先挂一行「正在拍照」，避免用户以为点了没反应。 */
    let photoGenBusy = false;
    async function sendThemImage(scene, cName) {
      if (!scene || photoGenBusy) return '';
      if (!window.Miya || !Miya.Face || !Miya.api || !Miya.api.ready('image')) {
        Miya.toast('生图接口没配好，这张照片没发成');
        return '';
      }
      const t = findContact(load(), id);
      if (!t) return '';
      const name = cName || t.note || t.name || 'TA';
      photoGenBusy = true;
      const row = document.createElement('div');
      row.className = 'oq-row';
      row.innerHTML = '<div class="oq-sys">' + esc(name) + ' 正在拍照…</div>';
      if (document.body.contains(log)) { log.appendChild(row); log.scrollTop = log.scrollHeight; }
      try {
        const src = await Miya.Face.make({
          refs: Miya.Face.has(id) ? [id] : [],
          meKey: false,
          otherKey: id,
          meName: ME.name,
          otherName: name,
          scene: String(scene).slice(0, 160),
          log: () => {}
        });
        if (row.parentNode) row.parentNode.removeChild(row);
        if (!src) throw new Error('没有生成图片');
        const mid = 'gen_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
        try {
          await mediaPut(mid, src);
          commit((tt) => tt.messages.push({
            from: 'them', type: 'image', imgId: mid,
            t: nowText(), ts: Date.now(), gen: 1
          }));
        } catch (e) {
          commit((tt) => tt.messages.push({
            from: 'them', type: 'image', img: src,
            t: nowText(), ts: Date.now(), gen: 1
          }));
        }
        saveChatPhoto(src, 'self');
        return src;
      } catch (err) {
        if (row.parentNode) row.parentNode.removeChild(row);
        Miya.toast('照片没拍成：' + String((err && err.message) || err).slice(0, 30));
        return '';
      } finally {
        photoGenBusy = false;
      }
    }

    function maybePhoto() {
      if (photoBusy) return;
      if (!Miya.Face || !Miya.api.ready('image')) return;
      const t = findContact(load(), id);
      if (!t) return;
      const ask = photoAsk(t);
      if (!ask) return;
      if (!Miya.Face.has(id) && !Miya.Face.has('me')) return;

      photoBusy = true;
      /* 这条消息打过标记，别再出第二张 */
      commit((tt) => { if (tt.messages[ask.idx]) tt.messages[ask.idx].ph = ask.kind; });
      Miya.toast('TA 正在拍…');

      const cName = t.note || t.name || 'TA';
      Miya.Face.make({
        /* 「拍我」只需要我的脸；「合照」才把两张都发过去 */
        refs: ask.kind === 'self' ? [id] : (ask.kind === 'you' ? ['me'] : ['me', id]),
        meKey: ask.kind !== 'self',
        otherKey: ask.kind === 'you' ? false : id,
        meName: ME.name,
        otherName: cName,
        scene: Miya.Face.shut(ask.kind, { cName: cName, meName: ME.name }),
        log: () => {}
      }).then((src) => {
        photoBusy = false;
        commit((tt) => tt.messages.push({
          from: 'them', type: 'image', img: src,
          t: nowText(), ts: Date.now()
        }));
        saveChatPhoto(src, ask.kind);
      }).catch((err) => {
        photoBusy = false;
        Miya.toast('照片没拍成：' + String((err && err.message) || err).slice(0, 30));
      });
    }

    /* ---------- 你要一份文档，TA 就真做一份发过来 ---------- */
    let docBusy = false;

    function docAsk(t) {
      const list = (t && t.messages) || [];
      for (let i = list.length - 1; i >= 0; i--) {
        const m = list[i];
        if (!m || m.from !== 'me') continue;
        if (m.type !== 'text') return '';
        if (m.doc) return '';
        const s = String(m.text || '');
        if (DOC_ASK.test(s) || DOC_WORD.test(s)) return { idx: i, text: s };
        return '';
      }
      return '';
    }

    function maybeDoc() {
      if (docBusy) return;
      const t = findContact(load(), id);
      if (!t) return;
      const ask = docAsk(t);
      if (!ask) return;
      docBusy = true;
      /* 这条要求打过标记，别再重复做第二份 */
      commit((tt) => { if (tt.messages[ask.idx]) tt.messages[ask.idx].doc = 1; });
      Miya.toast('TA 在做文档…');
      makeDoc(t, ask.text).then((file) => {
        docBusy = false;
        if (!file) { Miya.toast('文档没做出来，接口没通？'); return; }
        commit((tt) => tt.messages.push({
          from: 'them', type: 'file', name: file.name, size: file.size,
          mime: file.mime, data: file.data, t: nowText(), ts: Date.now()
        }));
        Miya.toast('TA 发来一份文档');
      }).catch(() => { docBusy = false; });
    }

    async function requestReply() {
      if (sending) return;
      const t0 = findContact(load(), id);
      if (!t0 || t0.blocked) return;

      sending = true;
      if (replyBtn) replyBtn.classList.add('is-busy');
      const typing = document.createElement('div');
      typing.className = 'oq-row them';
      typing.innerHTML = avatar(t0) + '<div class="oq-cell"><div class="oq-bubble is-typing"><i></i><i></i><i></i></div></div>';
      log.appendChild(typing);
      log.scrollTop = log.scrollHeight;
      try {

      const budget = Math.min(12000, Math.max(800, Number(Miya.settings.historyChars) || 3200));
      const messages = buildFor(t0, memoHistory(t0, budget));
      appendRecallRule(t0, messages);
      await appendMemoryBriefing(t0, messages);
      const toolNote = bridgeToolNote();
      if (toolNote && messages[0] && messages[0].role === 'system') {
        messages[0].content += toolNote;
      }

      const sampling = (window.Miya && Miya.World) ? Miya.World.sampling() : null;
      const sawImg = await attachLastImage(messages, t0);

      const started = Date.now();
      let result = null;
      let streamed = 0;      /* 流式下已经真正发出去的泡泡数 */
      let metaHit = false;   /* 这条回包崩人设了，整条作废 */
      let recallKey = null;  /* 模型要求翻某一天/某个月 */
      let imageScene = '';   /* 模型这轮想主动发的照片，画面描述 */
      let recallUsed = false;/* 已经补发过一次，不再套娃 */
      let usedStream = false;
      let draftNode = null;
      let toolCall = null;   /* 模型这一轮想用现实桥的哪个工具 */
      let mcpCall = null;    /* 模型这一轮想用哪个 MCP 工具 */
      let toolHold = false;  /* 已经在等工具，后面的流式文字先别显示 */

      /* 半成品气泡：还在生成的那一行，边收边变长 */
      function showDraft(text) {
        if (!draftNode || !document.body.contains(draftNode)) {
          draftNode = document.createElement('div');
          draftNode.className = 'oq-row them';
          draftNode.innerHTML = avatar(t0) + '<div class="oq-cell">' + textBubbleHTML('', '', false, bubbleNow()) + '</div>';
          log.appendChild(draftNode);
        }
        const box = draftNode.querySelector('.oq-text');
        if (box) box.textContent = text;
        log.scrollTop = log.scrollHeight;
      }
      function dropDraft() {
        if (draftNode && draftNode.parentNode) draftNode.parentNode.removeChild(draftNode);
        draftNode = null;
      }
      /* 一整行到齐就落成一条正式消息，跟真人发消息一样 */
      function commitLine(text) {
        dropDraft();
        const arrS = load();
        const tS = findContact(arrS, id);
        if (!tS) return;
        const msg = { from: 'them', type: 'text', text: text, t: nowText(), ts: Date.now() };
        tS.messages.push(msg);
        tS.ts = Date.now();
        save(arrS);
        streamed += 1;
        if (!appendRow(tS, msg, tS.messages.length - 1)) {
          renderLog();
          log.scrollTop = log.scrollHeight;
        }
      }

      /* 流式下也会吐 [表情:名字]：不能把它当普通文字打出来，
         要在这一行到齐时换成真正的表情气泡。半行预览仍按原文显示。 */
      function commitSticker(st) {
        if (!st) return;
        dropDraft();
        const arrS = load();
        const tS = findContact(arrS, id);
        if (!tS) return;
        const msg = {
          from: 'them', type: 'sticker',
          img: st.src, name: st.name, pack: st.pack,
          stickerId: st.id, meaning: st.meaning || st.name,
          t: nowText(), ts: Date.now()
        };
        tS.messages.push(msg);
        tS.ts = Date.now();
        save(arrS);
        streamed += 1;
        if (!appendRow(tS, msg, tS.messages.length - 1)) {
          renderLog();
          log.scrollTop = log.scrollHeight;
        }
      }

      function commitMixed(text, preview) {
        if (preview) { showDraft(text); return; }
        const segs = replySegments([text]);
        if (!segs.some((x) => x.type === 'sticker')) { commitLine(text); return; }
        dropDraft();
        segs.forEach((seg) => {
          if (seg.type === 'sticker') commitSticker(seg.sticker);
          else if (seg.text) commitLine(seg.text);
        });
      }

      /* 兜底：整条都在崩人设，就用最短的一句顶上，绝不把「我是 XX 模型」发出去 */
      function commitFallback() {
        const word = ['……', '嗯', '算了'][Math.floor(Math.random() * 3)];
        commitLine(word);
        dropDraft();
        const arrF = load();
        const tF = findContact(arrF, id);
        if (tF) { memoOf(tF).turns = (memoOf(tF).turns || 0) + 1; save(arrF); nudgeDrop(id); }
        if (document.body.contains(log)) renderLog();
      }

      /* 流式每一行都走这里：工具标记、回忆标记、状态栏都先扣住，
         剩下的才落成气泡。主回包和续写共用同一套判断，避免两套规则打架。 */
      function handleStreamLine(text, preview) {
        if (typing.parentNode) typing.parentNode.removeChild(typing);
        /* 现实桥：第一行要是工具标记，整轮先扣住，等 iPhone 做完再接着说 */
        if (!toolCall && streamed === 0) {
          if (preview) {
            if (/^[ \t]*\[\[(tool)?/.test(String(text || ''))) { dropDraft(); toolHold = true; return; }
          } else {
            const mc = parseMcpCall(text);
            if (mc) { mcpCall = mc; toolHold = true; dropDraft(); return; }
            const tc = parseToolCall(text);
            if (tc) { toolCall = tc; toolHold = true; dropDraft(); return; }
          }
        }
        if (toolHold) { dropDraft(); return; }
        /* 对方主动发图：整行是 [图片:画面描述] 就先扣住，等回包结束再生成，
           不能把这行标记当普通文字发出去。 */
        const imgLine = String(text || '');
        if (preview) {
          if (IMG_HEAD.test(imgLine)) { dropDraft(); return; }
        } else {
          const ip = takeImageScene(imgLine);
          if (ip.scene) { imageScene = ip.scene; dropDraft(); return; }
        }
        /* 还没吐过任何一句时，先看这一行是不是「我要翻旧账」的标记。
           半行也要挡：`[回忆 2026-11` 还在打字，不能先给人看个开头 */
        if (!recallUsed && streamed === 0 && window.Miya && Miya.Memory) {
          if (recallKey) { dropDraft(); return; }
          const markish = /^[ \t]*[\[【（(]\s*回忆/.test(String(text || ''));
          if (preview) {
            if (markish) { dropDraft(); return; }
          } else {
            const rc = Miya.Memory.parseRecall(text);
            if (rc) { recallKey = rc; dropDraft(); return; }
          }
        }
        if (Miya.Alive) {
          const ck = Miya.Alive.lineCheck(text);
          if (ck.kind !== 'text') { dropDraft(); return; }
          if (Miya.Alive.isMeta(ck.text)) { dropDraft(); metaHit = true; return; }
          text = ck.text;
        }
        commitMixed(text, preview);
      }

      const useStream = !(window.Miya && Miya.settings) || Miya.settings.chatStream !== false;
      if (useStream) {
        usedStream = true;
        result = await askStream(messages, sampling, handleStreamLine);
        /* 上游不吃流式就直接退回整段；已经落了气泡就别重来一遍 */
        if (result && result.error && !streamed) result = await askAI(messages, sampling);
      } else {
        result = await askAI(messages, sampling);
      }
      dropDraft();
      if (!result) result = { error: 'offline' };
      /* 这套接口不认图（多半是 400）就退回纯文字再问一次；
         超时的不重试——重试只会让人再多等一个超时 */
      const imgRejected = !!result && (
        result.error === 'upstream_error' ||
        /^http_(400|413|415|422)$/.test(String(result.error || ''))
      );
      if (sawImg && !streamed && imgRejected) {
        Miya.toast('这个对话模型不认图，先按文字回');
        const retryMsgs = buildFor(t0, memoHistory(t0, budget));
        const retryLast = retryMsgs[retryMsgs.length - 1];
        if (retryLast && retryLast.role === 'user') {
          const old = typeof retryLast.content === 'string' ? retryLast.content : '';
          retryLast.content = old + '\n（这张图没有成功传给模型，你看不到图；不要假装看过，按文字回。）';
        }
        result = await askAI(retryMsgs, sampling);
      }

      /* ---- 长回复续写：finish=length 时带上尾巴再要一段 ----
         流式下完整行已经落库，续写只把新行继续落下去；不重新渲染旧气泡。
         工具调用 / 主动回忆 / 崩人设这三类轮次不续写，避免把标记或错误内容续进去。 */
      if (result && result.reply && isCutFinish(result.finish)
        && !toolCall && !mcpCall && !toolHold && !recallKey && !metaHit) {
        let tries = 0;
        while (tries < CHAT_LONG_TRIES
          && result && result.reply && String(result.reply).length < CHAT_LONG_MAX
          && isCutFinish(result.finish)
          && !toolCall && !mcpCall && !toolHold && !recallKey && !metaHit) {
          tries += 1;
          const contMsgs = chatContinueMessages(messages, result.reply);
          let cont = null;
          if (usedStream) {
            cont = await askStream(contMsgs, sampling, handleStreamLine);
            /* 续写段如果上游突然不认流式，退回整段；但只接受有正文的回包，
               避免把一次空错误覆盖掉前面已经生成的内容。 */
            if (cont && cont.error && !String(cont.reply || '').trim()) {
              cont = await askAI(contMsgs, sampling);
              if (cont && cont.reply && !cont.error) {
                /* 整段续写没法逐行回放，按气泡拆开补落，再接回状态解析 */
                const extra = splitBubbles(cont.reply, t0.name);
                extra.forEach((x) => commitLine(x));
              }
            }
          } else {
            cont = await askAI(contMsgs, sampling);
          }
          if (!cont || cont.error || !String(cont.reply || '').trim()) break;
          result.reply = joinChatReply(result.reply, cont.reply);
          result.finish = cont.finish || '';
        }
        dropDraft();
      }

      /* 补发这一次跟着原来的模式走：上游是流式就继续流，别在第二段突然整段砸下来 */
      const recallAsk = async () => {
        if (usedStream) {
          let r2 = await askStream(messages, sampling, (text, preview) => {
            if (typing.parentNode) typing.parentNode.removeChild(typing);
            if (window.Miya && Miya.Memory) {
              const markish = /^[ \t]*[\[【（(]\s*回忆/.test(String(text || ''));
              if (markish) { dropDraft(); return; }
            }
            if (Miya.Alive) {
              const ck = Miya.Alive.lineCheck(text);
              if (ck.kind !== 'text') { dropDraft(); return; }
              if (Miya.Alive.isMeta(ck.text)) { dropDraft(); metaHit = true; return; }
              text = ck.text;
            }
            commitMixed(text, preview);
          });
          if (r2 && r2.error) r2 = await askAI(messages, sampling);
          return (r2 && r2.reply) ? { reply: r2.reply, finish: r2.finish || '', streamed: r2.streamed } : r2;
        }
        return await askAI(messages, sampling);
      };

      /* ---- 主动回忆：这一轮被标记作废，翻出那天的记录再问一次 ---- */
      if (!recallUsed && window.Miya && Miya.Memory) {
        if (!recallKey && streamed === 0 && result && result.reply) {
          const rc = Miya.Memory.parseRecall(result.reply);
          if (rc) { recallKey = rc; result = { reply: '' }; }
        }
        if (recallKey && streamed === 0) {
          recallUsed = true;
          let pack = '';
          try { pack = String(Miya.Memory.diaryFor(id, recallKey) || ''); } catch (e) { pack = ''; }
          dropDraft();
          if (pack) {
            messages.push({
              role: 'user',
              content: pack +
                '\n\n（这是你自己翻出来的记录。别承认自己翻了日记，按你记得的样子接着说；' +
                '别复述原文，也不要再写 [回忆 …] 这种标记。）'
            });
            result = await recallAsk();
            if (result && result.reply) result.reply = Miya.Memory.stripRecall(result.reply);
          } else {
            /* 那天什么都翻不着：让它按「记不清」答，不要空等 */
            messages.push({
              role: 'user',
              content: '（你翻了，但那天没有写下任何东西。就按你确实想不起来的样子回答，不要编。）'
            });
            result = await recallAsk();
            if (result && result.reply) result.reply = Miya.Memory.stripRecall(result.reply);
          }
        }
      }

      /* 非流式回包：正文里带工具标记也要认 */
      if (!toolCall && !mcpCall && !streamed && result && result.reply) {
        const mc2 = parseMcpCall(result.reply);
        if (mc2) {
          mcpCall = mc2;
          result.reply = stripToolCall(result.reply);
        } else {
          const tc2 = parseToolCall(result.reply);
          if (tc2) { toolCall = tc2; result.reply = stripToolCall(result.reply); }
        }
      }

      /* MCP：模型自己决定调用，服务端由 Worker 代理，结果也回到同一轮 */
      if (mcpCall) {
        const srv = (window.Miya && Miya.MCP) ? Miya.MCP.get(mcpCall.server) : null;
        const mLabel = (srv ? srv.name + ' / ' : '') + mcpCall.name;
        const row = document.createElement('div');
        row.className = 'oq-row';
        row.innerHTML = '<div class="oq-sys">正在调用 MCP「' + esc(mLabel) + '」…</div>';
        log.appendChild(row);
        log.scrollTop = log.scrollHeight;
        let out = { text: '', images: [], isError: false };
        let ok = true;
        try {
          if (!srv) throw new Error('这个 MCP 服务器已经不在了');
          out = await Miya.MCP.call(mcpCall.server, mcpCall.name, mcpCall.args || {});
          ok = !out.isError;
        } catch (e) {
          ok = false;
          out = { text: String((e && e.message) || e || 'MCP 没有返回'), images: [], isError: true };
        }
        if (row.parentNode) row.parentNode.removeChild(row);

        /* MCP 也可能回图：和现实桥截图走同一套存储，聊天记录只留 imgId */
        const shots = [];
        const imgs = ok && Array.isArray(out.images) ? out.images.slice(0, 4) : [];
        for (let ii = 0; ii < imgs.length; ii++) {
          const mid = 'mcp_' + (mcpCall.server || 's') + '_' + Date.now().toString(36) + '_' + ii;
          try {
            await mediaPut(mid, imgs[ii]);
            commit((tt) => tt.messages.push({
              from: 'them', type: 'image', imgId: mid,
              t: nowText(), ts: Date.now(), tool: mcpCall.name
            }));
            shots.push(imgs[ii]);
          } catch (e) { /* 存不下就只给模型看，不挡回复 */ }
        }
        if (shots.length) { log.scrollTop = log.scrollHeight; renderLog(); }

        const head = '（MCP 结果，不是主人发的消息）\n' + (srv ? '服务器「' + srv.name + '」' : '') +
          '工具「' + mcpCall.name + '」' + (ok ? '返回：' : '失败：');
        const noteText = head + String(out.text || '').slice(0, 2500) +
          (shots.length ? '\n（这次还回了 ' + shots.length + ' 张图，已经显示在聊天里；先看清图里的内容再接着回复。）' : '') +
          '\n（按这个结果自然接着回复；不要再写工具标记，也不要把这段当成主人说的话。）';
        let content = noteText;
        const vision = [];
        for (let vi = 0; vi < shots.length; vi++) {
          const small = await shrinkImage(shots[vi], VISION_MAX);
          if (small) vision.push(small);
        }
        if (vision.length) {
          content = [{ type: 'text', text: noteText }];
          vision.forEach((u) => content.push({ type: 'image_url', image_url: { url: u } }));
        }
        messages.push({ role: 'user', content: content });
        let r2 = await askAI(messages, sampling);
        if (vision.length && r2 && r2.error === 'upstream_error') {
          messages[messages.length - 1] = {
            role: 'user',
            content: noteText + '\n（图片没有成功传给模型，你看不到图；不要假装看过，按文字结果回。）'
          };
          r2 = await askAI(messages, sampling);
        }
        if (r2 && r2.reply) r2.reply = stripToolCall(r2.reply);
        result = r2 || { error: 'empty_reply' };
        usedStream = false;
        streamed = 0;
        mcpCall = null;
        toolHold = false;
      } else if (toolCall) {
        const tName = toolCall.name;
        const row = document.createElement('div');
        row.className = 'oq-row';
        row.innerHTML = '<div class="oq-sys">正在让你 iPhone 运行「' + esc(tName) + '」…</div>';
        log.appendChild(row);
        log.scrollTop = log.scrollHeight;
        let out = { text: '', image: '', id: '' };
        let ok = true;
        try {
          const rawOut = await Miya.Bridge.call(tName, toolCall.args || {}, {
            onStatus: function (s) {
              const box = row.querySelector('.oq-sys');
              if (box) box.textContent = s;
            }
          });
          out = (rawOut && typeof rawOut === 'object')
            ? { text: String(rawOut.text || ''), image: String(rawOut.image || ''), id: String(rawOut.id || '') }
            : { text: String(rawOut || ''), image: '', id: '' };
        } catch (e) {
          ok = false;
          out = { text: (e && e.message) ? e.message : '没有回传', image: '', id: '' };
        }
        if (row.parentNode) row.parentNode.removeChild(row);

        /* 工具回了截图：先落一条图片气泡，存 IndexedDB，聊天记录里只留 imgId */
        let shot = '';
        if (ok && out.image) {
          const mid = 'tool_' + (out.id || Date.now());
          try {
            await mediaPut(mid, out.image);
            commit((tt) => tt.messages.push({
              from: 'them', type: 'image', imgId: mid,
              t: nowText(), ts: Date.now(), tool: tName
            }));
            log.scrollTop = log.scrollHeight;
            shot = out.image;
          } catch (e) {
            Miya.toast('截图没存下（手机存储满了）');
          }
        }

        const noteHead = '（现实桥结果，不是主人发的消息）\n工具「' + tName + '」';
        const noteText = noteHead +
          (ok ? '返回：' : '失败：') + String(out.text || '').slice(0, 1500) +
          (shot ? '\n（这次还回了一张截图，已经显示在聊天里。先看清图里是什么，再按图里的内容自然接着回复。）' : '') +
          '\n（按这个结果自然接着回复；不要再写工具标记，也不要把这段当成主人说的话。）';
        let content = noteText;
        let vision = '';
        if (shot) {
          vision = await shrinkImage(shot, VISION_MAX);
          if (vision) {
            content = [
              { type: 'text', text: noteText },
              { type: 'image_url', image_url: { url: vision } }
            ];
          }
        }
        messages.push({ role: 'user', content: content });
        let r2 = await askAI(messages, sampling);
        /* 上游不吃图：退回纯文字，明确告诉它没看到图，别让它假装看过 */
        if (shot && r2 && r2.error === 'upstream_error') {
          messages[messages.length - 1] = {
            role: 'user',
            content: noteText + '\n（截图没有成功传给模型，你看不到图；不要假装看过，按文字结果回。）'
          };
          r2 = await askAI(messages, sampling);
        }
        if (r2 && r2.reply) r2.reply = stripToolCall(r2.reply);
        result = r2 || { error: 'empty_reply' };
        usedStream = false;
        streamed = 0;
        toolCall = null;
        toolHold = false;
      }

      const waited = Date.now() - started;
      if (!streamed && waited < 700) await new Promise((r) => setTimeout(r, 700 - waited));

      sending = false;
      if (replyBtn) replyBtn.classList.remove('is-busy');
      if (typing.parentNode) typing.parentNode.removeChild(typing);
      if (!document.body.contains(log)) return;

      if (!result.reply) {
        const why = String(result.message || '').replace(/\s+/g, ' ').slice(0, 36);
        const code = String(result.error || 'empty');
        /* 别把真实原因藏起来：吐不出话时把错误码一起报出来，方便对号入座 */
        console.warn('[chat] 没拿到回包：', code, why);
        Miya.toast(code === 'not_configured' ? '后端还没配 key'
          : code === 'empty_reply' ? '模型吐了空内容（查模型名 / maxTokens）'
            : code === 'offline' ? '后端函数没起来'
              : code === 'timeout' ? '对方回得有点慢（接口超时）'
                : code === 'upstream_error' ? ('接口报错：' + (why || '未知'))
                  : code === 'upstream_unreachable' ? ('连不上接口：' + (why || '地址不通'))
                    : code === 'no_messages' ? '这条消息没能组装出来'
                      : '对方还没上线（' + code + (why ? ' · ' + why : '') + '）');
        return;
      }

      /* 回包里可能只剩一张图的标记：先把标记抽出来，正文才不会被它污染。
         流式已经在 handleStreamLine 里扣过一次，这里再兜底一次。 */
      const imgPick = takeImageScene(result.reply);
      result.reply = imgPick.text;
      if (imgPick.scene && !imageScene) imageScene = imgPick.scene;

      /* 关键：只有「真的流式吐过字」才算流式回包。
         上游不认 stream、回了一整段 JSON 时 result.streamed === false，
         这里必须当普通回包往下走，否则第一次点击会把拿到的回复直接扔掉。 */
      const streamOK = usedStream && !!result && !result.error
        && result.streamed !== false && !!(result.reply || '').length;

      const parsed = (window.Miya && Miya.World)
        ? Miya.World.parseReply(result.reply, t0.name)
        : { text: result.reply, status: '', inner: '', think: '' };

      /* 流式真出过气泡：只补状态/内心/思考，别整段重发 */
      if (streamOK && streamed === 0) {
        if (metaHit) commitFallback();
        else if (imageScene) await sendThemImage(imageScene, t0.name);
        return;
      }
      if (streamed > 0) {
        const ALs = (window.Miya && Miya.Alive) ? Miya.Alive.ingest(result.reply, t0) : null;
        if (ALs) Miya.Alive.merge(t0.id, ALs.state);
        const arr3 = load();
        const t3 = findContact(arr3, id);
        let lastIdx = -1;
        if (t3 && t3.messages.length) {
          for (let i = t3.messages.length - 1; i >= 0; i--) {
            const m3 = t3.messages[i];
            if (m3 && m3.from === 'them') {
              m3.st = (ALs && ALs.panel) || parsed.status || stateChip(ALs);
              m3.inner = (ALs && ALs.inner) || parsed.inner || '';
              m3.think = parsed.think || '';
              lastIdx = i;
              break;
            }
          }
          memoOf(t3).turns = (memoOf(t3).turns || 0) + 1;
          save(arr3);
          nudgeDrop(id);
          maybeMemo(id);
          if (lastIdx >= 0 && !replaceRow(t3, t3.messages[lastIdx], lastIdx)) renderLog();
        }
        if (imageScene) await sendThemImage(imageScene, t0.name);
        return;
      }

      if (!parsed.text) {
        if (imageScene) await sendThemImage(imageScene, t0.name);
        return;
      }

      const arr2 = load();
      const t2 = findContact(arr2, id);
      if (!t2) return;
      if (window.Miya && Miya.Alive && Miya.Alive.isMeta(result.reply)) {
        const r2 = await askAI(messages, sampling);
        if (r2 && r2.reply && !Miya.Alive.isMeta(r2.reply)) result = r2;
        else { commitFallback(); return; }
      }
      const AL = (window.Miya && Miya.Alive) ? Miya.Alive.ingest(result.reply, t0) : null;
      if (AL) Miya.Alive.merge(t0.id, AL.state);
      const bubbles = (AL && AL.bubbles.length) ? AL.bubbles : splitBubbles(parsed.text, t0.name);
      const out = makeTheirsMessages(bubbles, parsed, AL, Date.now(), false);
      if (!out.length) return;
      const start = t2.messages.length;
      t2.messages.push.apply(t2.messages, out);
      t2.ts = Date.now();
      memoOf(t2).turns = (memoOf(t2).turns || 0) + 1;
      save(arr2);
      /* TA 回过话了，这一轮「主动再说一句」就作废 */
      nudgeDrop(id);
      maybeMemo(id);

      twOnce = optOn(t2, 'typewriter') && out.every((m) => m.type === 'text')
        ? out.map((m, k) => ({ idx: start + k, len: (m.text || '').length }))
        : null;
      renderLog();

      /* 模型主动写了图片标记：按它的画面生成一张；没有标记才走旧的「要照片」判断 */
      if (imageScene) await sendThemImage(imageScene, t0.name);
      else maybePhoto();
      /* 我要是要一份文档，TA 就去写一份发过来 */
      maybeDoc();
      } finally {
        /* 兜底：中途抛异常也不能把 sending 锁死，否则下一条永远点不动 */
        sending = false;
        if (replyBtn) replyBtn.classList.remove('is-busy');
        if (typing.parentNode) typing.parentNode.removeChild(typing);
      }
    }

    let playing = null;

    log.addEventListener('click', (e) => {
      /* 长按刚弹过菜单：这一次 click 是抬手带出来的，吞掉 */
      if (lpFired && Date.now() - lpAt < 800) { lpFired = false; return; }

      const play = e.target.closest('[data-play]');
      if (play) {
        const tt = findContact(load(), id);
        const idx = parseInt(play.dataset.play, 10);
        const mm = tt && tt.messages && tt.messages[idx];
        const start = (src) => {
          if (!src) { Miya.toast('这段放不出来'); return; }
          try {
            if (playing) { playing.pause(); playing = null; }
            playing = new Audio(src);
            playing.play().catch(() => Miya.toast('这段放不出来'));
          } catch (err) { Miya.toast('这段放不出来'); }
        };
        if (mm && mm.audio) start(mm.audio);
        else if (mm && mm.audioId) {
          mediaGet(mm.audioId).then(start).catch(() => Miya.toast('这段语音没存下来'));
        }
        return;
      }

      const voice = e.target.closest('[data-voice]');
      if (voice) Miya.toast('语音 ' + voice.dataset.voice + '" · 播放中…');

      /* 文档：点一下另存 */
      const fileEl = e.target.closest('[data-file]');
      if (fileEl) {
        const tt = findContact(load(), id);
        const fm = tt && tt.messages && tt.messages[parseInt(fileEl.dataset.file, 10)];
        const saveFile = (src) => {
          if (!src) { Miya.toast('这个文件没存下来'); return; }
          const a = document.createElement('a');
          a.href = src;
          a.download = fm.name || 'file';
          document.body.appendChild(a);
          a.click();
          a.remove();
          Miya.toast('已另存一份');
        };
        if (fm && fm.data) saveFile(fm.data);
        else if (fm && fm.dataId) mediaGet(fm.dataId).then(saveFile).catch(() => Miya.toast('这个文件没存下来'));
        return;
      }

      /* 红包：点开看领取详情 */
      const redEl = e.target.closest('[data-red]');
      if (redEl) {
        const tt = findContact(load(), id);
        const rm = tt && tt.messages && tt.messages[parseInt(redEl.dataset.red, 10)];
        if (rm) openRedCard(rm);
        return;
      }

      const st = e.target.closest('[data-st]');
      if (st) {
        const box = st.parentNode.querySelector('.oq-inner');
        if (!box) return;
        box.hidden = !box.hidden;
        st.classList.toggle('is-open', !box.hidden);
      }

      /* 思维链 */
      const th = e.target.closest('[data-think]');
      if (th) {
        const box = th.parentNode.querySelector('.oq-think');
        if (!box) return;
        box.hidden = !box.hidden;
        th.classList.toggle('is-open', !box.hidden);
      }
    });

    const form = host.querySelector('[data-form]');
    let sending = false;

    form.addEventListener('submit', async (e) => {
      e.preventDefault();

      const input = form.querySelector('input');
      const text = input.value.trim();
      if (!text) return;

      /* 编辑态：替换原消息，不发新消息、不触发回复 */
      if (editing) {
        const k = editing.idx;
        editing = null;
        paintBar();
        input.value = '';
        commit((t) => {
          const mm = t.messages[k];
          if (mm) { mm.text = text; mm.edited = true; }
        });
        return;
      }

      input.value = '';
      panelEl.hidden = true;
      panelEl.dataset.kind = '';
      sendText(text);
    });

    /* 第二个按钮：不发送任何内容，只是让对方开口回一条 */
    if (replyBtn) {
      replyBtn.addEventListener('click', () => {
        if (sending) { Miya.toast('还在等上一条'); return; }
        const t0 = findContact(load(), id);
        if (!t0) return;
        if (t0.blocked) { Miya.toast('对方把你拉黑了'); return; }
        if (t0.auto === false) { Miya.toast('这个人的回复开关是关的'); return; }
        if (!(t0.messages || []).some((m) => m.from === 'me')) { Miya.toast('先说点什么吧'); return; }
        requestReply();
      });
    }

    const th = host.querySelector('.oq-thread');
    const wall = host.querySelector('[data-wall]');
    const applyBg = (url) => {
      if (!th || !document.body.contains(th) || !wall) return;
      if (!url) { wall.hidden = true; wall.removeAttribute('src'); return; }
      wall.src = url;
      wall.hidden = false;
      th.classList.add('is-wall');
    };
    if (th) {
      if (c.chatBg) {
        /* 老数据：先照常显示，再悄悄搬到 IndexedDB，搬完从联系人里删掉，给 localStorage 腾地方 */
        applyBg(c.chatBg);
        bgGet(id).then((has) => {
          if (has) return;
          return bgPut(id, c.chatBg).then(() => {
            const arr = load();
            const t = findContact(arr, id);
            if (t && t.chatBg === c.chatBg) {
              delete t.chatBg;
              t.chatBgId = id;
              save(arr);
            }
          });
        }).catch(() => {});
      } else {
        bgGet(id).then(applyBg).catch(() => {});
      }
    }

    renderLog();

    /* 主动消息要用它把新气泡直接刷进来 */
    liveThread = { id: id, render: renderLog, log: log };

    /* 进来就算看过了 */
    if (c.unread) {
      const arr0 = load();
      const t0 = findContact(arr0, id);
      if (t0) { t0.unread = 0; save(arr0); }
    }

    /* 从「查找聊天记录」跳回来：滚到那条并闪一下 */
    if (ciJump && ciJump.id === id) {
      const target = ciJump.idx;
      ciJump = null;
      const node = log.querySelector('[data-msg="' + target + '"]');
      if (node) {
        node.scrollIntoView({ block: 'center' });
        node.classList.add('is-hit');
        setTimeout(() => node.classList.remove('is-hit'), 1600);
      }
    }
  }

  /* ================= 聊天信息（会话设置面板） ================= */
  /* 只留这套单机架构里真能改行为的项。float 的状态栏、双语、流式、
     思维链、线下模式、群聊、通话音背景，都依赖我们没有的模块，不做。 */
  const ci = { id: '', sub: '', kw: '', note: false, memEdit: '', memDraft: '' };
  let ciJump = null;

  function ciToggle(attr, label, on) {
    return '<label class="ci-row"><span class="ci-label">' + esc(label) + '</span>' +
      '<input type="checkbox" data-sw="' + attr + '"' + (on ? ' checked' : '') + '>' +
      '<span class="ci-switch"></span></label>';
  }

  function infoView(host, id) {
    enterFull();
    const c0 = findContact(load(), id);
    if (!c0) { location.hash = '#/app/chat'; return; }
    if (ci.id !== id) { ci.sub = ''; ci.kw = ''; ci.note = false; }
    ci.id = id;
    host.className = 'app-page oq-host';
    paintInfo(host);
  }

  function paintInfo(host) {
    const c = findContact(load(), ci.id);
    if (!c) { location.hash = '#/app/chat'; return; }

    const title = ci.sub === 'search' ? '查找聊天记录' : ci.sub === 'books' ? '世界书' : ci.sub === 'memory' ? '记忆' : '聊天信息';
    host.innerHTML = [
      '<div class="oq-app oq-info">',
      '  <header class="oq-nav">',
      '    <button class="oq-nav-btn" type="button" data-back aria-label="返回">' + chevronLeft() + '</button>',
      '    <div class="oq-nav-mid"><span class="oq-nav-name">' + esc(title) + '</span></div>',
      '    <button class="oq-nav-btn is-end" type="button" data-close aria-label="关闭">' + closeIcon() + '</button>',
      '  </header>',
      ci.sub === 'search' ? searchPane(c) : ci.sub === 'books' ? booksPane(c) : ci.sub === 'memory' ? memoryPane(c) : mainPane(c),
      '</div>'
    ].join('');

    bindInfo(host, c);
  }

  function mainPane(c) {
    const hasWorld = !!(window.Miya && Miya.World);
    const books = hasWorld ? Miya.World.loadBooks() : [];
    const slot = hasWorld ? (Miya.World.loadBindings().byCharacter[c.id] || {}) : {};
    const ids = hasWorld ? Miya.World.bookIdsOf(slot) : [];
    const bookText = !books.length ? '还没有书'
      : (ids === null || ids === Miya.World.ALL_BOOKS) ? '全部 ' + books.length + ' 本'
        : ids.length ? ids.length + ' 本' : '未绑定';

    return [
      '<div class="ci-wrap">',
      '  <div class="ci-hero">',
      avatar(c),
      '    <div class="ci-hero-main"><b>' + esc(c.name || '未命名') + '</b>',
      '      <span>微信号 ' + esc(c.wechatID || '—') + '</span></div>',
      '  </div>',

      '  <p class="ci-title">角色</p>',
      '  <div class="ci-group">',
      '    <button class="ci-row" type="button" data-act="persona"><span class="ci-label">TA 的人设与头像</span>',
      '      <span class="ci-value">' + (c.persona ? (String(c.persona).length + ' 字') : '未设置') + '</span>' +
           '<span class="ci-arrow">›</span></button>',
      '  </div>',
      '  <p class="ci-title">情绪</p>',
      '  <div class="ci-group">',
      '    <div class="ci-row"><span class="ci-label">此刻的数值</span>',
      '      <span class="ci-value">' + (function () {
        var sv = (window.Miya && Miya.Alive && Miya.Alive.state) ? Miya.Alive.state(c.id) : null;
        var live = stateFromMessages(c);
        if (!sv && !live) return '—';
        /* 缺的字段按默认补齐；有消息里的实时值就以实时值为准，和聊天气泡一致 */
        var out = Object.assign({ '好感度': 50, '占有欲': 30, '焦虑值': 20, '倦怠值': 20 }, sv || {}, live || {});
        return '好感 ' + out['好感度'] + ' · 占有 ' + out['占有欲'] + ' · 焦虑 ' + out['焦虑值'] + ' · 倦怠 ' + out['倦怠值'];
      })() + '</span></div>',
      '  </div>',


      '  <p class="ci-title">聊天</p>',
      '  <div class="ci-group">',
      ci.note
        ? '    <div class="ci-row"><span class="ci-label">备注</span>' +
          '<input class="ci-note" type="text" data-note value="' + esc(c.note || '') + '" maxlength="16" placeholder="给 TA 起个名字"></div>'
        : '    <button class="ci-row" type="button" data-act="note"><span class="ci-label">备注</span>' +
          '<span class="ci-value">' + esc(c.note || '未设置') + '</span><span class="ci-arrow">›</span></button>',
      ciToggle('auto', 'AI 自动回复', c.auto !== false),
      ciToggle('status', '状态与内心', optOn(c, 'status')),
      ciToggle('thinking', '思维链', optOn(c, 'thinking')),
      ciToggle('typewriter', '逐字显示', optOn(c, 'typewriter')),
      ciToggle('pinned', '置顶聊天', !!c.pinned),
      ciToggle('blocked', '拉黑 TA', !!c.blocked),
      '  </div>',

      '  <p class="ci-title">记忆</p>',
      '  <div class="ci-group">',
      '    <button class="ci-row" type="button" data-act="memory"><span class="ci-label">记忆中枢</span>',
      '      <span class="ci-value">' + (function () {
             var n = Miya.Memory ? Miya.Memory.facts.list(c.id).length : 0;
             var d = (c.memo && c.memo.text) ? c.memo.text.length : 0;
             return n ? (n + ' 条事实') : d ? (d + ' 字旧摘要') : '还没有';
           })() + '</span>' +
           '<span class="ci-arrow">›</span></button>',
      '  </div>',

      '  <p class="ci-title">主动</p>',
      '  <div class="ci-group">',
      ciToggle('nudgeOn', '没回就自己再说一句', c.nudgeOn === true),
      '    <label class="ci-row"><span class="ci-label">第一次等</span>' +
        '<input class="ci-num" type="number" data-nudge-sec min="10" max="600" step="10" value="' +
        Math.max(10, Number(c.nudgeSec) || NUDGE_SEC_DEFAULT) + '"><span class="ci-unit">秒</span></label>',
      '  </div>',
      '  <p class="ci-hint">主动发消息：你发完最后一条后，第 N 秒、第 10 分钟、第 30 分钟各主动说一句，每次都会调一次接口；从后台切回来最多补一句。',

      '  <p class="ci-title">外观</p>',
      '  <div class="ci-group">',
      '    <label class="ci-row"><span class="ci-label">聊天背景</span>',
      '      <span class="ci-value" data-bg-value>' + (c.chatBg || c.chatBgId ? '点击更换' : '选择图片') + '</span>',
      '      <span class="ci-thumb" data-bgthumb' + (c.chatBg ? ' style="background-image:url(\'' + c.chatBg + '\')"' : '') + '></span>',
      '      <input type="file" accept="image/*" data-bg hidden>',
      '    </label>',
      (c.chatBg || c.chatBgId) ? '    <button class="ci-row is-danger" type="button" data-act="clearbg"><span class="ci-label">清除背景</span></button>' : '',
      '  </div>',

      '  <p class="ci-title">视频通话</p>',
      '  <div class="ci-group">',
      ciToggle('callAuto', '安静太久 TA 会自己开口', c.callAuto !== false),
      ciToggle('callMic', '可以使用麦克风', c.callMic !== false),
      ciToggle('callCam', '可以使用摄像头', c.callCam !== false),
      '  </div>',

      '  <div class="ci-group">',
      '    <label class="ci-row">',
      '      <span class="ci-label">视频画面 · 对方</span>',
      '      <span class="ci-value">' + (c.callVideoPeer ? '点击更换' : '选择图片') + '</span>',
      '      <span class="ci-thumb"' + (c.callVideoPeer ? ' style="background-image:url(\'' + c.callVideoPeer + '\')"' : '') + '></span>',
      '      <input type="file" accept="image/*" data-vpeer hidden>',
      '    </label>',
      '    <label class="ci-row">',
      '      <span class="ci-label">视频画面 · 我</span>',
      '      <span class="ci-value">' + (c.callVideoSelf ? '点击更换' : '选择图片') + '</span>',
      '      <span class="ci-thumb"' + (c.callVideoSelf ? ' style="background-image:url(\'' + c.callVideoSelf + '\')"' : '') + '></span>',
      '      <input type="file" accept="image/*" data-vself hidden>',
      '    </label>',
      '  </div>',
      (c.callVideoPeer || c.callVideoSelf)
        ? '  <div class="ci-group"><button class="ci-row is-danger" type="button" data-act="clearvideo"><span class="ci-label">清除视频画面</span></button></div>'
        : '',

      '  <p class="ci-title">世界</p>',
      '  <div class="ci-group">',
      '    <button class="ci-row" type="button" data-act="books"><span class="ci-label">世界书</span>',
      '      <span class="ci-value">' + esc(bookText) + '</span><span class="ci-arrow">›</span></button>',
      '  </div>',

      '  <p class="ci-title">记录</p>',
      '  <div class="ci-group">',
      '    <button class="ci-row" type="button" data-act="search"><span class="ci-label">查找聊天记录</span>',
      '      <span class="ci-value">' + ((c.messages || []).length) + ' 条</span><span class="ci-arrow">›</span></button>',
      '    <button class="ci-row is-danger" type="button" data-act="clear"><span class="ci-label">清空聊天记录</span></button>',
      '  </div>',

      '  <p class="ci-title">危险操作</p>',
      '  <div class="ci-group">',
      '    <button class="ci-row is-danger" type="button" data-act="delete"><span class="ci-label">删除好友</span></button>',
      '  </div>',
      '  <p class="ci-hint">备注只改显示名，不动人设。删除好友会把角色卡和聊天记录一起删掉。</p>',
      '</div>'
    ].join('');
  }

  function booksPane(c) {
    if (!(window.Miya && Miya.World)) {
      return '<div class="ci-wrap"><p class="ci-hint">世界层没加载，先确认 js/world.js 引对了。</p></div>';
    }
    const books = Miya.World.loadBooks();
    if (!books.length) {
      return '<div class="ci-wrap"><div class="ci-group"><div class="ci-row"><span class="ci-label">还没有世界书</span></div></div>' +
        '<p class="ci-hint">去桌面上的「世界书」建一本。</p></div>';
    }
    const slotB = Miya.World.loadBindings().byCharacter[c.id] || {};
    const ids = Miya.World.bookIdsOf(slotB);
    const allOn = ids === null || ids === Miya.World.ALL_BOOKS;
    const picked = Array.isArray(ids) ? ids : [];

    return [
      '<div class="ci-wrap">',
      '  <div class="ci-group">',
      books.map((b) =>
        '<label class="ci-row"><span class="ci-label">' + esc(b.name || '未命名') + '</span>' +
        '<input type="checkbox" data-book="' + esc(b.id) + '"' +
        (allOn || picked.indexOf(b.id) >= 0 ? ' checked' : '') + '>' +
        '<span class="ci-switch"></span></label>'
      ).join(''),
      '  </div>',
      '  <p class="ci-hint">勾中的才会进这个角色的提示词；一本都不勾 = 这个角色不用世界书。全勾上 = 以后新加的书也自动带上。下一次发消息立刻生效。</p>',
      '</div>'
    ].join('');
  }

  /* 记忆页：印象 / 不该忘的 / 每日记忆 / 月归档 / 预览 / 自动整理 */
  function mmdd(t) {
    const d = new Date(t);
    return ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }

  function memoryPane(c) {
    const M = window.Miya && Miya.Memory;
    if (!M) {
      return '<div class="ci-wrap"><p class="ci-hint">记忆中枢没加载（js/memory.js 没进来）。</p></div>';
    }
    const mem = M.get(c.id) || { impression: '', facts: [], archive: {} };
    const out = ['<div class="ci-wrap">'];

    /* 角色对你的印象 */
    out.push('<p class="ci-title">它眼里的你</p>');
    if (ci.memEdit === 'impression') {
      out.push('<div class="ci-memo"><textarea class="ci-ta" data-mem-imp rows="4" placeholder="它相处下来对你的判断，一两句就够">' +
        esc(ci.memDraft || '') + '</textarea>' +
        '<div class="ci-ta-bar"><button class="ci-mini is-grey" type="button" data-act="mem-imp-cancel">取消</button>' +
        '<button class="ci-mini" type="button" data-act="mem-imp-save">保存</button></div></div>');
    } else if (String(mem.impression || '').trim()) {
      out.push('<button class="ci-memo is-tap" type="button" data-act="mem-imp-edit">' + esc(mem.impression) + '</button>');
    } else {
      out.push('<div class="ci-group"><button class="ci-row" type="button" data-act="mem-imp-edit">' +
        '<span class="ci-label">还没有印象</span><span class="ci-value">点这里写一段</span></button></div>');
    }

    /* 不该忘的事 */
    out.push('<p class="ci-title">不该忘的事</p>');
    const facts = (mem.facts || []);
    if (facts.length) {
      out.push('<div class="ci-group">');
      facts.forEach((f) => {
        out.push('<div class="ci-row"><span class="ci-label">' + esc(f.k) + '</span>' +
          '<span class="ci-value">' + esc(f.v) + '</span>' +
          '<button class="ci-x" type="button" data-act="mem-fact-del" data-k="' + esc(f.k) + '" aria-label="删除">×</button></div>');
      });
      out.push('</div>');
    }
    if (ci.memEdit === 'fact') {
      out.push('<div class="ci-group"><div class="ci-row">' +
        '<input class="ci-in" data-mem-k placeholder="生日 / 雷区 / 约定">' +
        '<input class="ci-in" data-mem-v placeholder="内容"></div>' +
        '<div class="ci-row ci-bar"><button class="ci-mini is-grey" type="button" data-act="mem-fact-cancel">取消</button>' +
        '<button class="ci-mini" type="button" data-act="mem-fact-save">保存</button></div></div>');
    } else {
      out.push('<div class="ci-group"><button class="ci-row" type="button" data-act="mem-fact-add">' +
        '<span class="ci-label">添加一条</span><span class="ci-value">生日、雷区、约定</span></button></div>');
    }
    out.push('<p class="ci-hint">只有「不该过期」的才放这里。今天吃了什么、临时情绪，交给每日记忆。</p>');

    /* 每日记忆：每天 0 点写一篇，扑掉剧场那类 */
    out.push('<p class="ci-title">每日记忆</p>');
    const raw = (window.Miya && Miya.Diary && Miya.Diary.memories) ? Miya.Diary.memories(c.id, 60) : [];
    const days = raw.filter((e) => e && e.kind !== 'theater' &&
      !(Array.isArray(e.tags) && e.tags.indexOf('剧场') >= 0)).slice(0, 7);
    if (days.length) {
      out.push('<div class="ci-group">');
      days.forEach((e) => {
        out.push('<button class="ci-row" type="button" data-act="mem-diary">' +
          '<span class="ci-label">' + mmdd(e.t) + '</span>' +
          '<span class="ci-value">' + esc(String(e.title || '无题').slice(0, 10)) + '</span></button>');
      });
      out.push('</div>');
      out.push('<p class="ci-hint">每天 0 点，TA 会把刚过完的那一天写成一篇。第二天聊天时，它就知道自己那天在想什么。</p>');
    } else {
      out.push('<p class="ci-hint">还没有每日记忆。今晚 0 点后写第一篇（那天聊过、或在 App 里动过，才写）。</p>');
    }
    const pend = (window.Miya && Miya.Diary && Miya.Diary.pending) ? Miya.Diary.pending() : [];
    if (pend.some((x) => x.id === c.id)) {
      out.push('<div class="ci-group"><button class="ci-row" type="button" data-act="mem-daily-now">' +
        '<span class="ci-label">补写还没写的那天</span><span class="ci-value">现在写</span></button></div>');
      out.push('<p class="ci-hint">不用等到 0 点，点一下就把最近一篇该写的补上（一天一篇，按顺序来）。</p>');
    }

    /* 月归档 */
    const archKeys = Object.keys(mem.archive || {}).sort().reverse().slice(0, 6);
    if (archKeys.length) {
      out.push('<p class="ci-title">月度归档</p><div class="ci-group">');
      archKeys.forEach((k) => {
        out.push('<div class="ci-row"><span class="ci-label">' + esc(k.replace('-', ' 年 ')) + ' 月</span>' +
          '<span class="ci-value">' + esc(String(mem.archive[k] || '').slice(0, 28)) + '</span></div>');
      });
      out.push('</div>');
    }

    /* 预览：聊天里真正吃到的那一段 */
    const blk = String(M.block(c.id) || '').trim();
    out.push('<p class="ci-title">聊天时它现在记得的</p>');
    out.push(blk ? '<div class="ci-memo ci-memo-ta">' + esc(blk) + '</div>'
      : '<p class="ci-hint">这一段现在是空的。写过日记、加过事实之后就会有内容。</p>');

    /* 旧的长期记忆（散文摘要）：整理与清空 */
    const memo = memoOf(c);
    const limit = Math.max(MEMO_TURNS_MIN, Number(c.memoTurns) || MEMO_TURNS_DEFAULT);
    out.push('<p class="ci-title">自动整理</p>');
    out.push('<div class="ci-group">');
    out.push('<label class="ci-row"><span class="ci-label">每聊多少回合</span>' +
      '<input class="ci-num" type="number" data-memo-turns min="' + MEMO_TURNS_MIN + '" max="200" step="1" value="' +
      limit + '"><span class="ci-unit">回合</span></label>');
    out.push('<button class="ci-row" type="button" data-act="memo-now"><span class="ci-label">现在整理一次</span>' +
      '<span class="ci-value">' + (memo.turns || 0) + ' / ' + limit + '</span></button>');
    if (memo.text) {
      out.push('<button class="ci-row is-danger" type="button" data-act="memo-clear"><span class="ci-label">清空旧摘要</span></button>');
    }
    out.push('</div>');
    out.push('<p class="ci-hint">回合 = TA 回你一次。到数后会在后台悄悄把这一段的「事实」抽出来，写进上面的「不该忘的事」。</p>');
    out.push('</div>');
    return out.join('');
  }

  function markHit(text, kw) {
    const safe = esc(text);
    if (!kw) return safe;
    const re = new RegExp('(' + kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'ig');
    return safe.replace(re, '<mark>$1</mark>');
  }

  function hitsHTML(c) {
    const kw = ci.kw.trim().toLowerCase();
    if (!kw) return '';
    const hits = [];
    (c.messages || []).forEach((m, i) => {
      const text = m.type === 'text' ? (m.text || '')
        : m.type === 'voice' ? '[语音] ' + (m.dur || '')
          : m.type === 'transfer' ? '[转账] ' + (m.amount || '')
            : '[图片]';
      if (String(text).toLowerCase().indexOf(kw) >= 0) hits.push({ i: i, t: m.t || '', x: text });
    });
    if (!hits.length) return '<div class="ci-hit"><span class="ci-hit-x">没有找到</span></div>';
    return hits.slice(-80).reverse().map((h) =>
      '<button class="ci-hit" type="button" data-jump="' + h.i + '">' +
      '<span class="ci-hit-t">' + esc(h.t) + '</span>' +
      '<span class="ci-hit-x">' + markHit(h.x, ci.kw.trim()) + '</span></button>'
    ).join('');
  }

  function searchPane(c) {
    return [
      '<div class="ci-wrap">',
      '  <div class="ci-search">' + searchIcon() +
      '<input type="text" data-kw value="' + esc(ci.kw) + '" placeholder="搜索这个聊天的消息"></div>',
      '  <div class="ci-hits">' + hitsHTML(c) + '</div>',
      '</div>'
    ].join('');
  }

  function bindInfo(host, c) {
    function patch(fn) {
      const arr = load();
      const t = findContact(arr, c.id);
      if (!t) return;
      fn(t);
      /* 联系人列表排序只认 ts，档案页的「UPDATE」只认 updatedAt：两个一起写，
         免得改完备注列表顺序不动、档案时间也不动 */
      t.ts = Date.now();
      t.updatedAt = t.ts;
      save(arr);
    }

    host.querySelector('[data-close]').addEventListener('click', () => {
      location.hash = '#/app/chat/' + c.id;
    });

    host.querySelector('[data-back]').addEventListener('click', () => {
      if (ci.sub) { ci.sub = ''; ci.kw = ''; paintInfo(host); return; }
      location.hash = '#/app/chat/' + c.id;
    });

    /* 视频通话画面：对方铺满、自己挂小窗 */
    [['[data-vpeer]', 'callVideoPeer', '对方画面'], ['[data-vself]', 'callVideoSelf', '我的画面']].forEach((pair) => {
      const input = host.querySelector(pair[0]);
      if (!input) return;
      input.addEventListener('change', () => {
        const f = input.files && input.files[0];
        if (!f) return;
        Miya.toast('正在处理图片…');
        fileToCallImage(f, (url) => {
          if (!url) { Miya.toast('这张图读不了'); return; }
          patch((t) => { t[pair[1]] = url; });
          Miya.toast(pair[2] + '换好了');
          paintInfo(host);
        });
      });
    });

    Miya.$$('[data-sw]', host).forEach((el) => {
      el.addEventListener('change', () => {
        const key = el.dataset.sw;
        const on = el.checked;
        patch((t) => { t[key] = on; });
        if (key === 'blocked') Miya.toast(on ? '已拉黑，TA 不会再回你' : '已解除拉黑');
        if (key === 'auto') Miya.toast(on ? '收到消息会自动回' : '已关掉自动回复');
        if (key === 'pinned') Miya.toast(on ? '已置顶' : '已取消置顶');
        if (key === 'status') Miya.toast(on ? 'TA 会带上心情和内心' : '已关掉状态与内心');
        if (key === 'thinking') Miya.toast(on ? '每轮会先想一遍再回' : '已关掉思维链');
        if (key === 'typewriter') Miya.toast(on ? '回复会一个字一个字出来' : '回复会整段出现');
        if (key === 'callAuto') Miya.toast(on ? '通话里安静太久 TA 会自己开口' : '已关掉自动搭话');
        if (key === 'callMic') Miya.toast(on ? '第一次用麦克风会再问一次' : '通话里不会用麦克风，只能打字');
        if (key === 'callCam') Miya.toast(on ? '视频通话时可以开摄像头' : '视频通话只显示上传的画面');

        if (key === 'nudgeOn') {
          if (on) {
            const cc = findContact(load(), c.id);
            const mine = ((cc && cc.messages) || []).filter((m) => m.from === 'me');
            const base = mine.length ? (mine[mine.length - 1].ts || Date.now()) : Date.now();
            nudgeSet(c.id, {
              base: base, stage: 0,
              first: MiyaAliveDelay(c.id, Math.max(10, Number(cc && cc.nudgeSec) || NUDGE_SEC_DEFAULT) * 1000)
            });
            Miya.toast('TA 会在你停下之后自己找你');
          } else {
            nudgeDrop(c.id);
            Miya.toast('已关掉主动发消息');
          }
        }

      });
    });

    /* 主动发消息：第一次等多少秒 */
    const secInput = host.querySelector('[data-nudge-sec]');
    if (secInput) {
      secInput.addEventListener('change', () => {
        const v = Math.min(600, Math.max(10, Math.round(Number(secInput.value) || NUDGE_SEC_DEFAULT)));
        secInput.value = v;
        patch((t) => { t.nudgeSec = v; });
        Miya.toast('第一次等 ' + v + ' 秒');
      });
    }

    /* 记忆：多少回合整理一次 */
    const turnsInput = host.querySelector('[data-memo-turns]');
    if (turnsInput) {
      turnsInput.addEventListener('change', () => {
        const v = Math.min(200, Math.max(MEMO_TURNS_MIN, Math.round(Number(turnsInput.value) || MEMO_TURNS_DEFAULT)));
        turnsInput.value = v;
        patch((t) => { t.memoTurns = v; });
        Miya.toast('每 ' + v + ' 回合整理一次记忆');
      });
    }

    const noteInput = host.querySelector('[data-note]');
    if (noteInput) {
      let done = false;
      const commit = () => {
        if (done) return;
        done = true;
        const v = noteInput.value.trim();
        patch((t) => { t.note = v; });
        ci.note = false;
        paintInfo(host);
      };
      noteInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); commit(); }
        if (e.key === 'Escape') { ci.note = false; paintInfo(host); }
      });
      noteInput.addEventListener('blur', commit);
      noteInput.focus();
      noteInput.select();
    }

    /* 背景图存在 IndexedDB 时，信息页也要把缩略图补上 */
    const bgThumb = host.querySelector('[data-bgthumb]');
    const bgValue = host.querySelector('[data-bg-value]');
    if (bgThumb && bgValue && !c.chatBg) {
      bgGet(c.id).then((url) => {
        if (!url) return;
        bgValue.textContent = '点击更换';
        bgThumb.style.backgroundImage = 'url("' + url + '")';
      }).catch(() => {});
    }

    const bg = host.querySelector('[data-bg]');
    if (bg) {
      bg.addEventListener('change', () => {
        const f = bg.files && bg.files[0];
        if (!f) return;
        /* 按屏幕像素压一次，保留完整构图；显示时用 Blob URL，不经过 base64 */
        Miya.toast('正在压背景…');
        fileToWallBlob(f, (blob) => {
          if (!blob) { Miya.toast('这张图读不了'); return; }
          bgPut(c.id, blob).then(() => {
            /* 联系人里只留一个小标记，图本身不再进 localStorage */
            patch((t) => { delete t.chatBg; t.chatBgId = c.id; });
            Miya.toast('背景换好了');
            paintInfo(host);
          }).catch(() => {
            Miya.toast('背景没存下，浏览器本地空间可能满了');
          });
        });
      });
    }

    Miya.$$('[data-book]', host).forEach((el) => {
      el.addEventListener('change', () => {
        const all = Miya.$$('[data-book]', host);
        const total = all.length;
        const picked = all.filter((x) => x.checked).map((x) => x.dataset.book);
        /* 全勾 = 写成 ['*']，以后新增的书也自动算上；一本不勾 = 明确空数组，不再回落到「全部」 */
        const val = picked.length && picked.length === total ? [Miya.World.ALL_BOOKS] : picked;
        Miya.World.setBinding(c.id, { worldBookIds: val });
        Miya.toast(!picked.length ? '这个角色不再用世界书'
          : val.length === 1 && val[0] === Miya.World.ALL_BOOKS ? '已用上全部 ' + total + ' 本'
            : '已绑定 ' + picked.length + ' 本');
      });
    });

    const kwInput = host.querySelector('[data-kw]');
    if (kwInput) {
      kwInput.addEventListener('input', () => {
        ci.kw = kwInput.value;
        const box = host.querySelector('.ci-hits');
        if (box) box.innerHTML = hitsHTML(c);
      });
      kwInput.focus();
    }

    Miya.$$('[data-jump]', host).forEach((b) => {
      b.addEventListener('click', () => {
        ciJump = { id: c.id, idx: Number(b.dataset.jump) };
        location.hash = '#/app/chat/' + c.id;
      });
    });

    Miya.$$('[data-act]', host).forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.dataset.act;

        if (act === 'note') { ci.note = true; paintInfo(host); return; }

        if (act === 'persona') { location.hash = '#/app/chat/char/' + c.id + '/edit'; return; }

        if (act === 'memory') { ci.sub = 'memory'; paintInfo(host); return; }

        if (act === 'mem-imp-edit') {
          ci.memEdit = 'impression';
          ci.memDraft = String((Miya.Memory && Miya.Memory.impression.get(c.id)) || '');
          paintInfo(host);
          return;
        }

        if (act === 'mem-imp-cancel') { ci.memEdit = ''; ci.memDraft = ''; paintInfo(host); return; }

        if (act === 'mem-imp-save') {
          const ta = host.querySelector('[data-mem-imp]');
          const text = ta ? ta.value : '';
          if (Miya.Memory) Miya.Memory.impression.set(c.id, text);
          ci.memEdit = ''; ci.memDraft = '';
          Miya.toast(text.trim() ? '记下了' : '印象清空了');
          paintInfo(host);
          return;
        }

        if (act === 'mem-fact-add') { ci.memEdit = 'fact'; paintInfo(host); return; }

        if (act === 'mem-fact-cancel') { ci.memEdit = ''; paintInfo(host); return; }

        if (act === 'mem-fact-save') {
          const ki = host.querySelector('[data-mem-k]');
          const vi = host.querySelector('[data-mem-v]');
          const K = ki ? ki.value.trim() : '';
          const V = vi ? vi.value.trim() : '';
          if (!K || !V) { Miya.toast('两项都填一下'); return; }
          if (Miya.Memory) Miya.Memory.facts.add(c.id, K, V, true);
          ci.memEdit = '';
          Miya.toast('记下了');
          paintInfo(host);
          return;
        }

        if (act === 'mem-fact-del') {
          if (Miya.Memory) Miya.Memory.facts.del(c.id, btn.dataset.k);
          Miya.toast('删掉了');
          paintInfo(host);
          return;
        }

        if (act === 'mem-diary') { Miya.openApp('diary'); return; }

        if (act === 'mem-daily-now') {
          if (!(window.Miya && Miya.api && Miya.api.ready('chat'))) {
            Miya.toast('先去设置里把聊天接口填上');
            return;
          }
          Miya.toast('正在补写…');
          Miya.Diary.refreshDaily();
          setTimeout(() => paintInfo(host), 3000);
          return;
        }

        if (act === 'memo-now') {
          if (btn.dataset.busy === '1') return;
          btn.dataset.busy = '1';
          const val = btn.querySelector('.ci-value');
          if (val) val.textContent = '整理中…';
          summarize(c.id, { force: true }).then((r) => {
            if (r && r.error === 'short') { Miya.toast('内容太少，先聊两句再来'); paintInfo(host); return; }
            if (r && !r.error) {
              Miya.toast(r.facts ? ('记下 ' + r.facts + ' 条') : '这段没什么该记的');
              paintInfo(host);
              return;
            }
            Miya.toast('没整理成，接口没通？');
            btn.dataset.busy = '';
            paintInfo(host);
          });
          return;
        }

        if (act === 'memo-clear') {
          patch((t) => { t.memo = { text: '', upto: 0, uptoAt: 0, turns: 0, ts: 0 }; });
          Miya.toast('记忆清空了，原始记录还在');
          paintInfo(host);
          return;
        }

        if (act === 'books') {
          if (!(window.Miya && Miya.World)) { Miya.toast('世界层没加载'); return; }
          ci.sub = 'books';
          paintInfo(host);
          return;
        }

        if (act === 'search') { ci.sub = 'search'; ci.kw = ''; paintInfo(host); return; }

        if (act === 'clearbg') {
          bgDel(c.id).catch(() => {});
          patch((t) => { t.chatBg = ''; delete t.chatBgId; });
          Miya.toast('背景已清掉');
          paintInfo(host);
          return;
        }

        if (act === 'clearvideo') {
          patch((t) => { t.callVideoPeer = ''; t.callVideoSelf = ''; });
          Miya.toast('视频画面已清掉');
          paintInfo(host);
          return;
        }

        if (act === 'clear') {
          if (!window.confirm('清空和 TA 的全部聊天记录？世界书和设定不受影响。')) return;
          patch((t) => { t.messages = []; t.memo = { text: '', upto: 0, uptoAt: 0, turns: 0, ts: 0 }; });
          Miya.toast('记录清空了');
          paintInfo(host);
          return;
        }

        if (act === 'delete') {
          if (!window.confirm('删除好友？角色卡和聊天记录会一起消失。')) return;
          save(load().filter((x) => x.id !== c.id));
          Miya.toast('已删除');
          location.hash = '#/app/chat';
        }
      });
    });
  }

  /* 文件大小：文档气泡用 */
  function fmtSize(n) {
    if (!n) return '0 B';
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return Math.round(n / 1024) + ' KB';
    return (n / 1024 / 1024).toFixed(1) + ' MB';
  }


  /* ============ 自定义聊天气泡（气泡调参器） ============ */
  const BUBBLE_KEY = 'chat.bubble.v1';
  let bubbleCache;

  function bubbleNum(v, d) {
    const n = Number(v);
    return Number.isFinite(n) ? n : (d == null ? 0 : d);
  }

  /* #rgb / #rrggbb / rgba() → 带透明度的 rgba() */
  function bubbleRGBA(c, a) {
    let al = (a == null ? 1 : Number(a));
    if (!Number.isFinite(al)) al = 1;
    al = Math.max(0, Math.min(1, al));
    let t = String(c == null ? '' : c).trim();
    if (!t) return 'rgba(255,255,255,0)';
    if (/^rgba?\(/i.test(t)) return t;
    if (t.charAt(0) !== '#') return t;
    if (t.length === 4) t = '#' + t[1] + t[1] + t[2] + t[2] + t[3] + t[3];
    const n = parseInt(t.slice(1, 7), 16);
    if (!Number.isFinite(n)) return t;
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + al + ')';
  }

  /* 气泡样式也存一份 IndexedDB：聊天图片把 localStorage 塞满时，
     气泡参数照样能写进去，不会出现「装好了但应用不上」。 */
  const BUBBLE_DB = 'miya_bubble_v1';
  const BUBBLE_STORE = 'style';
  let bubbleDbP = null, bubbleHydrating = false, bubbleTouched = false;

  function bubbleDb() {
    if (bubbleDbP) return bubbleDbP;
    bubbleDbP = new Promise((res, rej) => {
      if (!window.indexedDB) { rej(new Error('这台设备不支持本地气泡库')); return; }
      const req = indexedDB.open(BUBBLE_DB, 1);
      req.onupgradeneeded = (e) => {
        const d = e.target.result;
        if (!d.objectStoreNames.contains(BUBBLE_STORE)) d.createObjectStore(BUBBLE_STORE, { keyPath: 'id' });
      };
      req.onsuccess = () => res(req.result);
      req.onerror = () => rej(req.error || new Error('打开气泡库失败'));
    });
    return bubbleDbP;
  }
  function bubbleSave(style) {
    return bubbleDb().then((d) => new Promise((res, rej) => {
      const t = d.transaction(BUBBLE_STORE, 'readwrite');
      const req = t.objectStore(BUBBLE_STORE).put({ id: 'main', data: style });
      req.onsuccess = () => res();
      req.onerror = () => rej(req.error || new Error('气泡参数写入失败'));
      t.onerror = () => rej(t.error || new Error('气泡参数写入失败'));
    }));
  }
  function bubbleClearDb() {
    return bubbleDb().then((d) => new Promise((res, rej) => {
      const t = d.transaction(BUBBLE_STORE, 'readwrite');
      const req = t.objectStore(BUBBLE_STORE).delete('main');
      req.onsuccess = () => res();
      req.onerror = () => rej(req.error || new Error('气泡参数删除失败'));
      t.onerror = () => rej(t.error || new Error('气泡参数删除失败'));
    }));
  }
  function bubbleReadDb() {
    return bubbleDb().then((d) => new Promise((res, rej) => {
      const t = d.transaction(BUBBLE_STORE, 'readonly');
      const req = t.objectStore(BUBBLE_STORE).get('main');
      req.onsuccess = () => res(req.result && req.result.data ? req.result.data : null);
      req.onerror = () => rej(req.error || new Error('气泡参数读取失败'));
      t.onerror = () => rej(t.error || new Error('气泡参数读取失败'));
    }));
  }
  function bubbleHydrate() {
    if (bubbleHydrating) return;
    bubbleHydrating = true;
    bubbleReadDb().then((data) => {
      if (bubbleTouched) return;
      if (data) bubbleCache = data;
      else if (bubbleCache === undefined) {
        try {
          bubbleCache = Miya.store.get(BUBBLE_KEY, null) || null;
          if (bubbleCache && bubbleCache.json) bubbleCache = bubbleCache.json;
        } catch (e) { bubbleCache = null; }
      }
      if (bubbleCache) {
        try { window.dispatchEvent(new CustomEvent('miya:bubble-style')); } catch (e) {}
      }
    }).catch(() => {}).then(() => { bubbleHydrating = false; });
  }

  function bubbleNow() {
    if (bubbleCache !== undefined) return bubbleCache;
    try {
      bubbleCache = Miya.store.get(BUBBLE_KEY, null) || null;
      if (bubbleCache && bubbleCache.json) bubbleCache = bubbleCache.json;
    } catch (e) {
      bubbleCache = null;
    }
    if (bubbleCache === undefined && !bubbleHydrating) bubbleHydrate();
    return bubbleCache;
  }

  function bubbleOuterStyle(bs) {
    const st = (bs && bs.style) || {};
    const box = (bs && bs.box) || {};
    const ref = (bs && bs.ref) || {};
    const r = Math.max(0, bubbleNum(st.r, 18));
    const fs = Math.max(9, bubbleNum(box.fs, 13.5));
    const lh = Math.max(fs, bubbleNum(box.lh, fs * 1.55));
    const allA = Math.max(0, Math.min(1, bubbleNum(st.allA, 1)));
    const w = Math.max(90, Math.min(390, bubbleNum(ref.w, 274)));
    const pad = box.pad || '13px 17px';
    return [
      'position:relative',
      'isolation:isolate',
      'padding:' + pad,
      'border:0',
      'border-radius:' + r + 'px',
      'max-width:' + w + 'px',
      'font-size:calc(var(--font-scale) * ' + fs + 'px)',
      'line-height:' + (lh / fs).toFixed(3),
      'color:' + (st.fg || '#2b2b30'),
      'opacity:' + allA,
      'background:transparent',
      'box-shadow:none',
      'text-shadow:none',
      'overflow:visible',
      'word-break:break-word',
      'white-space:pre-wrap'
    ].join(';');
  }

  function bubbleFillHTML(bs) {
    const st = (bs && bs.style) || {};
    const eb = Math.max(0, bubbleNum(st.eb, 0));
    const r = Math.max(0, bubbleNum(st.r, 18));
    const ol = (bs && bs.outline) || st.outline;
    const out = [];
    if (ol && ol.on && ol.pts && ol.pts.length > 8) {
      out.push('<div class="b-fill" aria-hidden="true" style="position:absolute;inset:0;border-radius:' + r + 'px;background:transparent;border:0;box-shadow:none;pointer-events:none;z-index:0;"></div>');
      const pts = ol.pts.map((p) => (bubbleNum(p[0], 0) * 100).toFixed(2) + ',' + (bubbleNum(p[1], 0) * 100).toFixed(2)).join(' ');
      const clip = 'polygon(' + ol.pts.map((p) => (bubbleNum(p[0], 0) * 100).toFixed(2) + '% ' + (bubbleNum(p[1], 0) * 100).toFixed(2) + '%').join(',') + ')';
      let shadow = '';
      if (bubbleNum(st.shA, 0) > 0) {
        shadow = 'drop-shadow(' + bubbleNum(st.shX, 0) + 'px ' + bubbleNum(st.shY, 0) + 'px ' + bubbleNum(st.shB, 0) + 'px ' + bubbleRGBA(st.shCol || '#000', st.shA) + ')';
      }
      if (eb > 0) shadow = (shadow ? shadow + ' ' : '') + 'blur(' + eb + 'px)';
      out.push('<svg class="b-svg" aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none" style="position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none;z-index:0;' + (shadow ? 'filter:' + shadow + ';' : '') + (st.mirror ? 'transform:scaleX(-1);' : '') + '"><polygon points="' + pts + '" fill="' + bubbleRGBA(st.bg || '#ffffff', st.bgA == null ? 1 : st.bgA) + '"></polygon></svg>');
      out.push('<div class="b-clip" aria-hidden="true" style="position:absolute;inset:0;border-radius:' + r + 'px;clip-path:' + clip + ';overflow:hidden;pointer-events:none;z-index:0;"></div>');
      return out.join('');
    }
    const fillR = r + eb;
    const inset = eb > 0 ? -eb : 0;
    const bg = bubbleRGBA(st.bg || '#ffffff', st.bgA == null ? 1 : st.bgA);
    const border = bubbleNum(st.bw, 0) > 0
      ? bubbleNum(st.bw, 0) + 'px solid ' + bubbleRGBA(st.lineCol || '#ffffff', st.lineA == null ? 1 : st.lineA)
      : '0 solid transparent';
    const shadow = [];
    if (bubbleNum(st.shA, 0) > 0) {
      shadow.push(bubbleNum(st.shX, 0) + 'px ' + bubbleNum(st.shY, 0) + 'px ' + bubbleNum(st.shB, 0) + 'px ' + bubbleNum(st.shS, 0) + 'px ' + bubbleRGBA(st.shCol || '#000', st.shA));
    }
    if (bubbleNum(st.inA, 0) > 0) {
      shadow.push('inset ' + bubbleNum(st.inX, 0) + 'px ' + bubbleNum(st.inY, 0) + 'px ' + bubbleNum(st.inB, 0) + 'px ' + bubbleNum(st.inS, 0) + 'px ' + bubbleRGBA(st.inCol || '#000', st.inA));
    }
    if (st.hi) shadow.push('inset 0 1px 0 rgba(255,255,255,.62)', 'inset 0 -1px 0 rgba(255,255,255,.22)');
    const blur = eb > 0 ? 'blur(' + eb + 'px)' : 'none';
    const bd = bubbleNum(st.backBlur, 0) > 0 ? 'blur(' + bubbleNum(st.backBlur, 0) + 'px)' : 'none';
    out.push('<div class="b-fill" aria-hidden="true" style="position:absolute;inset:' + inset + 'px;border-radius:' + fillR + 'px;background:' + bg + ';border:' + border + ';box-shadow:' + (shadow.length ? shadow.join(',') : 'none') + ';-webkit-backdrop-filter:' + bd + ';backdrop-filter:' + bd + ';filter:' + blur + ';pointer-events:none;z-index:0;"></div>');
    return out.join('');
  }

  function bubbleShapesHTML(bs) {
    const arr = (bs && bs.shapes) || [];
    if (!arr.length) return '';
    return '<div class="b-deco" aria-hidden="true" style="position:absolute;inset:0;overflow:visible;pointer-events:none;z-index:1;' + (bs.style && bs.style.mirror ? 'transform:scaleX(-1);' : '') + '">' +
      arr.map((sh, i) => {
        const w = bubbleNum(sh.w, 60), h = bubbleNum(sh.h, 60);
        const x = bubbleNum(sh.x, 50), y = bubbleNum(sh.y, 50);
        const color = bubbleRGBA(sh.color || '#ffffff', sh.alpha == null ? 1 : sh.alpha);
        const tri = sh.kind === 'triangle';
        const radius = tri ? '0' : (sh.kind === 'circle' || sh.kind === 'ellipse' ? '50%' : bubbleNum(sh.rad, 8) + '%');
        const clip = tri ? 'clip-path:polygon(50% 0,100% 100%,0 100%);' : '';
        return '<i class="b-shape" style="position:absolute;display:block;width:' + w + '%;height:' + h + '%;left:' + x + '%;top:' + y + '%;transform:translate(-50%,-50%) rotate(' + bubbleNum(sh.rot, 0) + 'deg);background:' + color + ';border-radius:' + radius + ';filter:' + (bubbleNum(sh.blur, 0) > 0 ? 'blur(' + bubbleNum(sh.blur, 0) + 'px)' : 'none') + ';' + clip + 'z-index:' + (i + 1) + ';"></i>';
      }).join('') + '</div>';
  }

  function bubbleItemsHTML(bs, blend) {
    const arr = (bs && bs.items) || [];
    return arr.filter((it) => it && it.src && !!it.blend === !!blend).map((it, idx) => {
      const refW = bubbleNum(it.refW || (bs.ref && bs.ref.w), 274) || 274;
      const w = (it.wpx != null && refW)
        ? (bubbleNum(it.wpx, 0) / refW * 100).toFixed(2) + '%'
        : bubbleNum(it.size, 20) + '%';
      const abx = it.abx || (bubbleNum(it.x, 50) >= 50 ? 'r' : 'l');
      const aby = it.aby || (bubbleNum(it.y, 50) >= 50 ? 'b' : 't');
      const x = (it.axpx != null && refW) ? (bubbleNum(it.axpx, 0) / refW * 100).toFixed(2) + '%' : bubbleNum(it.x, 50) + '%';
      const y = (it.aypx != null) ? bubbleNum(it.aypx, 0) + 'px' : bubbleNum(it.y, 50) + '%';
      const tf = 'translate(' + (abx === 'r' ? '50%' : '-50%') + ',' + (aby === 'b' ? '50%' : '-50%') + ') rotate(' + bubbleNum(it.rot, 0) + 'deg)';
      const fx = [];
      if (bubbleNum(it.bri, 0)) fx.push('brightness(' + (100 + bubbleNum(it.bri, 0)) + '%)');
      if (it.sat != null && bubbleNum(it.sat, 100) !== 100) fx.push('saturate(' + bubbleNum(it.sat, 100) + '%)');
      if (bubbleNum(it.hue, 0)) fx.push('hue-rotate(' + bubbleNum(it.hue, 0) + 'deg)');
      if (bubbleNum(it.blur, 0) > 0) fx.push('blur(' + bubbleNum(it.blur, 0) + 'px)');
      return '<img class="b-item" alt="" draggable="false" src="' + esc(it.src) + '" style="position:absolute;' +
        (abx === 'r' ? 'right:' : 'left:') + x + ';' + (aby === 'b' ? 'bottom:' : 'top:') + y + ';width:' + w +
        ';max-width:none;object-fit:contain;transform:' + tf + ';filter:' + (fx.length ? fx.join(' ') : 'none') +
        ';opacity:' + bubbleNum(it.alpha, 1) + ';mix-blend-mode:' + (blend ? 'multiply' : 'normal') +
        ';pointer-events:none;z-index:' + (10 + idx) + ';">';
    }).join('');
  }

  function textBubbleHTML(text, quote, en, bs) {
    const base = '<div class="oq-bubble' + (en ? ' is-en' : '') + '">' + quote +
      '<span class="oq-text">' + esc(text == null ? '' : text) + '</span></div>';
    if (!bs || !bs.style) return base;
    const st = bs.style || {};
    const r = Math.max(0, bubbleNum(st.r, 18));
    const fgA = Math.max(0, Math.min(1, bubbleNum(st.fgA, 1)));
    const layers = bubbleFillHTML(bs) + bubbleShapesHTML(bs) +
      '<div class="b-float" aria-hidden="true" style="position:absolute;inset:0;overflow:visible;pointer-events:none;z-index:' + (st.imOver ? 4 : 2) + ';' + (st.mirror ? 'transform:scaleX(-1);' : '') + '">' + bubbleItemsHTML(bs, false) + '</div>' +
      '<div class="b-mul" aria-hidden="true" style="position:absolute;inset:0;border-radius:' + r + 'px;overflow:hidden;pointer-events:none;z-index:1;' + (st.mirror ? 'transform:scaleX(-1);' : '') + '">' + bubbleItemsHTML(bs, true) + '</div>';
    return '<div class="oq-bubble is-tuned bubble' + (en ? ' is-en' : '') + '" style="' + bubbleOuterStyle(bs) + '">' +
      layers +
      '<div class="b-text" style="position:relative;z-index:3;display:block;min-width:0;opacity:' + fgA + ';color:' + (st.fg || '#2b2b30') + ';text-shadow:none;overflow-wrap:break-word;">' +
      quote + '<span class="oq-text">' + esc(text == null ? '' : text) + '</span></div></div>';
  }

  function rowHTML(c, m, idx) {
    if (m.type === 'system') {
      return '<div class="oq-sys">' + esc(m.text) + '</div>';
    }
    if (m.retracted) {
      return '<div class="oq-sys">' + (m.from === 'me' ? '你' : esc(c.note || c.name)) + '撤回了一条消息</div>';
    }

    const side = m.from === 'me' ? 'me' : 'them';
    const ava = side === 'me' ? '<span class="oq-face is-a">' + meFace() + '</span>' : avatar(c);

    let inner = '';
    if (m.type === 'voice') {
      const hasAudio = !!(m.audio || m.audioId);
      inner = [
        '<div class="oq-bubble is-voice' + (hasAudio ? ' has-audio' : '') + '" data-voice="' + esc(m.dur) + '"' +
          (hasAudio ? ' data-play="' + (idx == null ? '' : idx) + '"' : '') +
          ' style="min-width:' + Math.min(200, 90 + (m.dur || 0) * 5) + 'px">',
        '  <span class="oq-wave">' + '<i></i>'.repeat(6) + '</span>',
        '  <span class="oq-dur">' + esc(m.dur) + '"</span>',
        '</div>'
      ].join('');
    } else if (m.type === 'image') {
      const ph = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
      inner = '<div class="oq-bubble is-img"><img src="' + esc(m.img || ph) + '"' +
        (m.imgId ? ' data-media="' + esc(m.imgId) + '"' : '') + ' alt=""></div>';
    } else if (m.type === 'sticker') {
      const ph = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
      inner = '<div class="oq-bubble is-stk"><img src="' + esc(m.img || ph) + '"' +
        (m.stickerImgId ? ' data-media="' + esc(m.stickerImgId) + '"' : '') +
        ' alt="' + esc(m.name || '表情') + '" title="' + esc(m.name || '表情') + '"></div>';
    } else if (m.type === 'file') {
      inner = [
        '<div class="oq-bubble is-file" data-file="' + (idx == null ? '' : idx) + '">',
        '  <span class="oq-file-ic">' + fileIcon() + '</span>',
        '  <span class="oq-file-body">',
        '    <b>' + esc(m.name) + '</b>',
        '    <span>' + esc(fmtSize(m.size)) + '</span>',
        '  </span>',
        '</div>'
      ].join('');
    } else if (m.type === 'red') {
      inner = [
        '<div class="oq-bubble is-red" data-red="' + (idx == null ? '' : idx) + '">',
        '  <span class="oq-red-top">' + redIcon() + '<b>' + esc(m.note || '恭喜发财，大吉大利') + '</b></span>',
        '  <span class="oq-red-money">¥' + esc(m.amount) + '</span>',
        '  <span class="oq-red-foot">红包</span>',
        '</div>'
      ].join('');
    } else if (m.type === 'location') {
      inner = [
        '<div class="oq-bubble is-loc">',
        '  <div class="oq-loc-body">',
        '    <b>' + esc(m.place) + '</b>',
        '    <span>' + esc(m.addr || '未取到坐标') + '</span>',
        '  </div>',
        '  <div class="oq-loc-map"><i></i><i></i><i></i></div>',
        '</div>'
      ].join('');
    } else if (m.type === 'transfer') {
      inner = [
        '<div class="oq-bubble is-transfer">',
        '  <span class="oq-tr-icon">' + bankIcon() + '</span>',
        '  <span class="oq-tr-body">',
        '    <span class="oq-tr-title">' + esc(m.note || '转账') + '</span>',
        '    <span class="oq-tr-amt">' + esc(m.amount) + '</span>',
        '  </span>',
        '</div>'
      ].join('');
    } else {
      const en = /^[\x20-\x7E]+$/.test(m.text || '');
      const q = m.quote
        ? '<div class="oq-quote"><b>' + esc(m.quote.name) + '</b><span>' + esc(m.quote.text) + '</span></div>'
        : '';
      inner = textBubbleHTML(stripTimePrefix(m.text), q, en, bubbleNow());
    }

    /* 思维链挂在气泡上方，默认折叠，不占正文位置。全局关掉就不出按钮 */
    const thinkBox = (m.think && !(Miya.settings && Miya.settings.showThink === false))
      ? [
        '<div class="oq-think-wrap">',
        '  <button class="oq-think-btn" type="button" data-think><i></i>思考</button>',
        '  <div class="oq-think" hidden>' + esc(m.think) + '</div>',
        '</div>'
      ].join('')
      : '';

    const meta = (side === 'them' && (m.st || m.inner) &&
      !(Miya.settings && Miya.settings.showStatus === false))
      ? [
        '<div class="oq-meta">',
        '  <button class="oq-st" type="button" data-st="' + (idx == null ? '' : idx) + '">',
        '    <span>' + esc(m.st || '内心') + '</span>',
        m.inner ? '<i>⌄</i>' : '',
        '  </button>',
        m.inner ? '<div class="oq-inner" hidden>' + esc(m.inner) + '</div>' : '',
        '</div>'
      ].join('')
      : '';

    /* 气泡下面贴着头像那一侧的时间 */
    const stamp = timeLabel(m);
    const timeHtml = stamp ? '<div class="oq-time">' + esc(stamp) + '</div>' : '';

    return [
      '<div class="oq-row ' + side + '" data-msg="' + (idx == null ? '' : idx) + '">',
      ava,
      '  <div class="oq-cell">',
      thinkBox,
      inner,
      meta,
      timeHtml,
      '  </div>',
      '</div>'
    ].join('');
  }

  /* 有 ts 用 ts，老消息只有 HH:MM 就退回它 */
  function timeLabel(m) {
    const ts = Number(m && m.ts) || 0;
    if (!ts) return m && m.t ? String(m.t) : '';
    const d = new Date(ts);
    const hh = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    const now = new Date();
    const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
    if (sameDay) return hh;
    const y = new Date(now.getTime());
    y.setDate(y.getDate() - 1);
    const isY = d.getFullYear() === y.getFullYear() && d.getMonth() === y.getMonth() && d.getDate() === y.getDate();
    if (isY) return '昨天 ' + hh;
    const sameYear = d.getFullYear() === now.getFullYear();
    return (sameYear ? '' : d.getFullYear() + '年') + (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + hh;
  }

  function gapMinutes(a, b) {
    const pa = String(a || '').split(':');
    const pb = String(b || '').split(':');
    if (pa.length < 2 || pb.length < 2) return 0;
    const d = ((+pb[0]) * 60 + (+pb[1])) - ((+pa[0]) * 60 + (+pa[1]));
    return d < 0 ? 0 : d;
  }

  /* ============ 7. 图标 ============ */
  const S = (d) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>';

  const chevronLeft = () => S('<path d="M15 4.5 7.5 12 15 19.5"/>');
  const chevronRight = () => S('<path d="M9.5 5 16 12l-6.5 7"/>');
  const plusIcon = () => S('<path d="M12 5v14M5 12h14"/>');
  const plusCircle = () => S('<circle cx="12" cy="12" r="8.6"/><path d="M12 8.4v7.2M8.4 12h7.2"/>');
  const closeIcon = () => S('<path d="m6 6 12 12M18 6 6 18"/>');
  const phoneIcon = () => S('<path d="M6.4 4.2h2.7l1.5 3.8-1.9 1.4a10.6 10.6 0 0 0 5.9 5.9l1.4-1.9 3.8 1.5v2.7a1.8 1.8 0 0 1-2 1.8A15.4 15.4 0 0 1 4.6 6.2a1.8 1.8 0 0 1 1.8-2z"/>');
  const searchIcon = () => S('<circle cx="10.8" cy="10.8" r="6.2"/><path d="m15.6 15.6 4 4"/>');
  const menuIcon = () => S('<path d="M4 7h16M4 12h16M4 17h16"/>');
  const videoIcon = () => S('<rect x="2.6" y="6.4" width="12.4" height="11.2" rx="2.4"/><path d="m15.4 11.4 4.6-2.6a.7.7 0 0 1 1 .6v5.2a.7.7 0 0 1-1 .6l-4.6-2.6z"/>');
  const fileIcon = () => S('<path d="M13.6 3.4H7.2A1.8 1.8 0 0 0 5.4 5.2v13.6a1.8 1.8 0 0 0 1.8 1.8h9.6a1.8 1.8 0 0 0 1.8-1.8V8.2z"/><path d="M13.4 3.6v4.4h4.6"/>');
  const redIcon = () => S('<rect x="5" y="4" width="14" height="16" rx="2.4"/><path d="M5 9.4h14"/><circle cx="12" cy="14.4" r="2.2"/>');
  const locIcon = () => S('<path d="M12 21s6.6-6.1 6.6-10.4A6.6 6.6 0 0 0 5.4 10.6C5.4 14.9 12 21 12 21z"/><circle cx="12" cy="10.4" r="2.4"/>');
  const mobileIcon = () => S('<rect x="6.6" y="2.8" width="10.8" height="18.4" rx="2.4"/><path d="M10.6 5.2h2.8"/>');
  const mcpIcon = () => S('<path d="M9 3v5M15 3v5"/><path d="M6.5 8h11v3.2a5.5 5.5 0 0 1-11 0z"/><path d="M12 16.7V21"/>');
  const sendIcon = () => S('<path d="M5 12h13M12.5 6.5 18.5 12l-6 5.5"/>');
  const replyIcon = () => S('<path d="M20 11.6c0 3.4-3.6 6.1-8 6.1-.9 0-1.8-.1-2.6-.4L5 19.6l1.1-3C4.6 15.3 4 13.5 4 11.6 4 8.2 7.6 5.5 12 5.5s8 2.7 8 6.1z"/><path d="M9.4 11.6h5.2M12.9 9.3l2.3 2.3-2.3 2.3"/>');
  const msgIcon = () => S('<path d="M20 12.3c0 3.6-3.6 6.5-8 6.5-.9 0-1.8-.1-2.6-.4L5.2 20l1.1-3.1C5 15.6 4 14.1 4 12.3 4 8.7 7.6 5.8 12 5.8s8 2.9 8 6.5z"/>');
  const contactIcon = () => S('<circle cx="12" cy="8.6" r="3.8"/><path d="M4.8 20c0-3.6 3.2-6 7.2-6s7.2 2.4 7.2 6"/>');
  const starIcon = () => '<svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="m12 3.6 2.5 5.4 5.9.7-4.4 4 1.2 5.8L12 16.6 6.8 19.5 8 13.7l-4.4-4 5.9-.7z"/></svg>';
  const heartIcon = () => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20s-7.4-4.6-7.4-9.3A4.1 4.1 0 0 1 12 8a4.1 4.1 0 0 1 7.4 2.7C19.4 15.4 12 20 12 20z"/></svg>';
  const micIcon = () => S('<rect x="9" y="3.2" width="6" height="10.6" rx="3"/><path d="M5.6 11.2a6.4 6.4 0 0 0 12.8 0M12 17.6V21"/>');
  const imageIcon = () => S('<rect x="3.4" y="4.8" width="17.2" height="14.4" rx="2.6"/><circle cx="8.8" cy="9.6" r="1.5"/><path d="m4.6 17.2 5-5 3.4 3.4 2.2-2.2 4.2 4.2"/>');
  const cameraIcon = () => S('<path d="M4.4 8.6h2.6l1.4-2.2h7.2l1.4 2.2h2.6a1.6 1.6 0 0 1 1.6 1.6v7.4a1.6 1.6 0 0 1-1.6 1.6H4.4a1.6 1.6 0 0 1-1.6-1.6v-7.4a1.6 1.6 0 0 1 1.6-1.6z"/><circle cx="12" cy="13.8" r="3.1"/>');
  const stickerIcon = () => S('<rect x="3.6" y="3.6" width="16.8" height="16.8" rx="4.2"/><path d="M8.4 10.2h.01M15.6 10.2h.01"/><path d="M8.8 14.6c.9 1 1.9 1.5 3.2 1.5s2.3-.5 3.2-1.5"/>');
  const bankIcon = () => S('<rect x="3" y="6" width="18" height="12" rx="2.4"/><path d="M3 10.4h18M6.6 14.6h3.2"/>');

  /* ---------- 长期记忆：把一大段对话压成一段自述，防止聊久了 OOC ---------- */
  /* 总结到哪就从哪往后取，但最近 KEEP 条永远原样带上。
     不然一总结完游标就顶到最后一条，下一轮历史是空的 ——
     TA 看不到自己刚说过什么，只好把上一条的意思再说一遍。 */
  const KEEP_RECENT = 8;

  function recentHistory(c, budget) {
    const memo = memoOf(c);
    const list = c.messages || [];
    const from = memoCursor(c, memo);
    const start = Math.max(0, Math.min(from, list.length - KEEP_RECENT));
    return trimHistory(list.slice(start), budget);
  }

  function memoHistory(c, budget) {
    return recentHistory(c, budget);
  }

  /* 主动回忆：手上只有最近三天，更早的得让 TA 自己开口「翻」一下 */
  const RECALL_RULE = [
    '【你可以翻旧账】你手上只有最近三天的日记，再往前只剩一份目录（日期 + 标题）。',
    '如果这一句非要想起更早的某一天或某个月（对方说「上次」「那天」「上个月」，而你必须确认细节），',
    '第一行只写一行标记，然后立刻停笔，一个字都不要多写：',
    '[回忆 2026-11-03]   或   [回忆 2026-11]',
    '系统会把那一天的记录补给你，再让你重新答一次。',
    '不需要翻的时候绝对不要写这一行；日子拿不准也别写，宁可说记不清，不许编。'
  ].join('\n');

  /* 只有「三天以外还有日记」才提这件事，否则纯属教它作弊 */
  function appendRecallRule(c, messages) {
    if (!messages || !messages.length) return messages;
    if (!messages[0] || messages[0].role !== 'system') return messages;
    if (!window.Miya || !Miya.Memory || !Miya.Diary || !Miya.Memory.parseRecall) return messages;
    let list = [];
    try { list = Miya.Diary.memories(c.id, 60) || []; } catch (e) { list = []; }
    const older = list.filter((e) => e && e.kind !== 'theater' &&
      !(Array.isArray(e.tags) && e.tags.indexOf('剧场') >= 0) &&
      Number(e.t || 0) < Date.now() - 3 * 86400000);
    if (!older.length) return messages;
    messages[0] = {
      role: 'system',
      content: String(messages[0].content || '') + '\n\n' + RECALL_RULE
    };
    return messages;
  }

  /* 记忆中枢：目录 + 近三天日记 + 不该忘的事 + 刚刚做过什么。
     接在 system 最后面 —— 离对话最近，权重最高。
     剧场不读：剧场走自己的 messages，不经过这里。 */
  function appendMemory(c, messages) {
    if (!messages || !messages.length) return messages;
    if (!window.Miya || !Miya.Memory || typeof Miya.Memory.block !== 'function') return messages;
    if (!messages[0] || messages[0].role !== 'system') {
      messages.unshift({ role: 'system', content: '' });
    }
    let memText = '';
    try { memText = String(Miya.Memory.block(c.id) || '').trim(); } catch (e) { memText = ''; }
    if (!memText) return messages;
    messages[0] = {
      role: 'system',
      content: String(messages[0].content || '') + '\n\n' + memText
    };
    return messages;
  }

  /* 记忆库：briefing 每天只进一次，recall 只跟当前这句话相关时才进。
     都在请求前算，超时就跳过，不拖慢正常回复。 */
  function withMemoryTimeout(p, ms, fallback) {
    return Promise.race([
      Promise.resolve(p).catch(function () { return fallback; }),
      new Promise(function (res) { setTimeout(function () { res(fallback); }, ms); })
    ]);
  }

  function lastUserTextOf(c) {
    const list = (c && c.messages) || [];
    for (let i = list.length - 1; i >= 0; i--) {
      const m = list[i];
      if (m && m.from === 'me' && m.type === 'text' && String(m.text || '').trim()) return String(m.text);
    }
    return '';
  }

  async function appendMemoryBriefing(c, messages) {
    if (!c || !messages || !messages.length) return messages;
    if (!window.Miya || !Miya.Memory) return messages;
    if (!messages[0] || messages[0].role !== 'system') {
      messages.unshift({ role: 'system', content: '' });
    }
    /* 老记忆可能还没有向量，顺手在后台补齐；不阻塞这一轮 */
    try {
      if (Miya.Memory.vectorize) Miya.Memory.vectorize(c.id).catch(function () {});
    } catch (e) {}

    const q = lastUserTextOf(c);
    const briefP = withMemoryTimeout(
      (Miya.Memory && Miya.Memory.briefing) ? Miya.Memory.briefing(c.id) : '',
      900, ''
    );
    const recallP = q ? withMemoryTimeout(
      (Miya.Memory && Miya.Memory.recall) ? Miya.Memory.recall(c.id, q, { limit: 3 }) : '',
      1200, ''
    ) : Promise.resolve('');

    /* 两件事并行算：briefing 900ms、recall 1200ms，最坏多等 1.2 秒，
       不会再串成 2 秒多。 */
    const parts = await Promise.all([briefP, recallP]);
    const brief = String(parts[0] || '').trim();
    const rel = String(parts[1] || '').trim();
    if (brief) {
      messages[0] = {
        role: 'system',
        content: String(messages[0].content || '') +
          '\n\n' + brief +
          '\n（这些是背景，不要逐条复述，只在相关时自然带出来。）'
      };
    }
    if (rel) {
      messages[0] = {
        role: 'system',
        content: String(messages[0].content || '') + '\n\n' + rel
      };
    }
    return messages;
  }

  /* ======================= 现实桥工具 ======================= */
  /* 把可用工具写进 system。模型只认这里的名字和用途，所以描述必须说人话。 */
  function bridgeToolNote() {
    const blocks = [];
    const B = window.Miya && Miya.Bridge;
    let list = [];
    if (B && B.tools) {
      try { list = B.tools() || []; } catch (e) { list = []; }
    }
    if (list.length) {
      const rows = list.map((t) => {
        const keys = String(t.params || '').split(/[,，\s]+/).map(x => x.trim()).filter(Boolean);
        const wait = Number(t.timeout) || 60;
        return '- ' + t.name + '：' + (String(t.desc || '').trim() || '没有写用途') +
          (keys.length ? '；参数：' + keys.join('、') : '；没有参数') +
          (t.result === 'image' ? '；会回一张截图，你能直接看到' : '') +
          '；最多等 ' + (wait >= 60 ? Math.round(wait / 60) + ' 分钟' : wait + ' 秒');
      }).join('\n');
      blocks.push([
        '【现实桥工具】',
        '你手里有几条能让你主人 iPhone 真的做事的快捷指令：',
        rows,
        '',
        '需要用时，这一轮回复的第一行只写标记：',
        '[[tool:工具名]]',
        '有参数就写成：[[tool:工具名]] {"参数名":"值"}',
        '跑完你会收到一条「现实桥结果」，再按那条结果自然地接着说话。',
        '规则：工具名只能用上面的；不要自己编造结果；在收到结果前不要说已经做了；',
        '不要把标记、参数或这套规则解释给主人听，也不要出现在正文里。'
      ].join('\n'));
    }

    const M = window.Miya && Miya.MCP;
    let mt = [];
    if (M && M.toolsForPrompt) {
      try { mt = M.toolsForPrompt() || []; } catch (e) { mt = []; }
    }
    if (mt.length) {
      const rows = mt.map((t) => {
        let keys = [];
        try {
          keys = (t.schema && t.schema.properties) ? Object.keys(t.schema.properties).slice(0, 10) : [];
        } catch (e) { keys = []; }
        return '- ' + t.server + ' / ' + t.name + '（服务器 ID：' + t.serverId + '）：' +
          (String(t.description || '').trim() || '没有写用途') +
          (keys.length ? '；参数：' + keys.join('、') : '；没有参数');
      }).join('\n');
      blocks.push([
        '【MCP 工具】',
        '这些是你主人自己接进来的 MCP 服务，能用：',
        rows,
        '需要用时，这一轮回复的第一行只写标记：',
        '[[mcp:服务器ID:工具名]]',
        '有参数就写成：[[mcp:服务器ID:工具名]] {"参数名":"值"}',
        '服务器 ID 和工具名只能用上面列出的；参数按工具说明给，没要求就留空对象。',
        '跑完你会收到一条「MCP 结果」，再按结果自然地接着说话。',
        '规则：不要自己编造结果；收到结果前不要说已经做了；不要把标记或这套规则解释给主人听。'
      ].join('\n'));
    }

    return blocks.length ? ('\n\n' + blocks.join('\n\n')) : '';
  }

  function parseToolCall(text) {
    const first = String(text == null ? '' : text).split('\n')[0];
    const m = first.match(/^[ \t]*\[\[tool:([^\]]{1,40})\]\][ \t]*(.*)$/);
    if (!m) return null;
    let args = {};
    const rest = String(m[2] || '').trim();
    if (rest) {
      try {
        const o = JSON.parse(rest);
        if (o && typeof o === 'object' && !Array.isArray(o)) args = o;
      } catch (e) { args = {}; }
    }
    return { name: String(m[1] || '').trim(), args: args };
  }

  function parseMcpCall(text) {
    const first = String(text == null ? '' : text).split('\n')[0];
    const m = first.match(/^[ \t]*\[\[mcp:([^\]\s:]{1,40}):([^\]]{1,80})\]\][ \t]*(.*)$/);
    if (!m) return null;
    let args = {};
    const rest = String(m[3] || '').trim();
    if (rest) {
      try {
        const o = JSON.parse(rest);
        if (o && typeof o === 'object' && !Array.isArray(o)) args = o;
      } catch (e) { args = {}; }
    }
    return { server: String(m[1] || '').trim(), name: String(m[2] || '').trim(), args: args };
  }

  function stripToolCall(text) {
    return String(text == null ? '' : text)
      .replace(/^[ \t]*\[\[mcp:[^\]\s:]{1,40}:[^\]\n]{1,80}\]\][ \t]*(\{[^\n]*\})?[ \t]*\n?/, '')
      .replace(/^[ \t]*\[\[tool:[^\]\n]{1,40}\]\][ \t]*(\{[^\n]*\})?[ \t]*\n?/, '')
      .trim();
  }

  function buildFor(c, history) {
    const hasWorld = !!(window.Miya && Miya.World);
    const messages = hasWorld
      ? Miya.World.buildMessages(c, history, ME.name)
      : [{ role: 'system', content: systemPrompt(c) }].concat(history);
    const memoText = String((c.memo && c.memo.text) || '').trim();
    if (memoText && hasWorld && messages[0] && messages[0].role === 'system') {
      messages[0] = {
        role: 'system',
        content: messages[0].content +
          '\n\n【长期记忆】\n以下是你们之前发生过的事，聊到相关的地方可以自然带出来，但不要整段复述：\n' + memoText
      };
    }
    const peekText = (window.Miya && Miya.CheckPhonePeek && Miya.CheckPhonePeek.textFor)
      ? String(Miya.CheckPhonePeek.textFor(c.id, ME.name) || '').trim()
      : '';
    if (peekText && hasWorld && messages[0] && messages[0].role === 'system') {
      messages[0] = {
        role: 'system',
        content: messages[0].content +
          '\n\n【你手机上的事】\n' + ME.name + '翻过你的手机。你心里大概有数——你知道哪几样被动过，但不知道看到了多少。' +
          '下面这些是你察觉到的：\n' + peekText +
          '\n翻得越久、看得越细的，你越觉得已经被看穿了；只是扫一眼的，你也许只当是自己多心。' +
          '\n不用主动招供，也别逐条复述；聊到相关的地方，让情绪和措辞自然受一点影响就好。'
      };
    }
    const wxText = weatherNote();
    if (wxText && messages[0] && messages[0].role === 'system') {
      messages[0] = {
        role: 'system',
        content: messages[0].content + '\n\n' + wxText
      };
    }
    packAllFromSettings(c, messages);
    appendStickerPrompt(messages);
    return appendMemory(c, messages);
  }

  /* 把设置里存的世界书和人设，全量压进第一条 system。
     buildMessages 只放「被关键词触发的条目」，没触发的等于没写；
     这里把剩下的补齐：逐段查重，已经在里面的不重复放。 */
  function packAllFromSettings(c, messages) {
    if (!messages || !messages.length) return messages;
    if (!messages[0] || messages[0].role !== 'system') {
      messages.unshift({ role: 'system', content: '' });
    }
    const sys = String(messages[0].content || '');
    /* 人设卡和世界书分两组：前者按原样补；后者统一挂「既成事实」的元指令，
       不然模型会把它当背景资料，而不是必须遵守的设定 */
    const extra = [];
    const wExtra = [];

    const seen = (t) => {
      const head = t.slice(0, 30);
      return sys.indexOf(head) >= 0 ||
        extra.some((x) => x.indexOf(head) >= 0) ||
        wExtra.some((x) => x.indexOf(head) >= 0);
    };
    const push = (title, body, world) => {
      const t = String(body == null ? '' : body).trim();
      if (!t) return;
      /* 拿开头 30 个字判重：这段已经在 system 里就不放第二遍 */
      if (seen(t)) return;
      (world ? wExtra : extra).push(title ? '【' + title + '】\n' + t : t);
    };

    /* 人设卡：就存 miya.chat.contacts.v5 里这一条 */
    if (c) {
      push('人设', c.persona);
      push('性格', c.personality);
      push('关系摘要', c.briefPersona);
      if (c.tags && c.tags.length && sys.indexOf('【标签】') < 0) {
        extra.push('【标签】' + c.tags.join('、'));
      }
    }

    /* 世界书：miya.world.books.v1 里这个角色绑定的那几本（没绑过就是全部），
       条目不分关键词，一条不落 */
    try {
      const W = window.Miya && Miya.World;
      const books = (W && W.booksForChat) ? W.booksForChat(c && c.id) : [];
      books.forEach((b) => {
        (b.entries || []).forEach((e) => {
          if (!e || e.disable) return;
          push(String(e.title || b.name || '世界设定').trim(), e.content, true);
        });
      });
    } catch (e) { /* 世界书坏了不影响发消息 */ }

    const tail = sys.indexOf('【强制指令】') >= 0
      ? ''
      : '\n\n---\n\n【强制指令】请完全沉浸角色，拒绝任何客服与 AI 套话。';

    const blocks = [];
    if (extra.length) blocks.push(extra.join('\n\n---\n\n'));
    if (wExtra.length) {
      const head = (window.Miya && Miya.World && Miya.World.WS_HEAD)
        ? Miya.World.WS_HEAD
        : '【世界设定】';
      blocks.push(head + '\n' + wExtra.join('\n\n---\n\n'));
    }

    if (!blocks.length) {
      if (tail) messages[0].content = sys + tail;
      return messages;
    }
    messages[0].content = sys + '\n\n---\n\n' + blocks.join('\n\n---\n\n') + tail;
    return messages;
  }

  /* 天气：接上和风后，让 TA 知道「对方那边」今天什么天气 */
  function weatherNote() {
    if (!window.Miya || !Miya.weather || !Miya.weather.note) return '';
    try { return String(Miya.weather.note() || '').trim(); } catch (e) { return ''; }
  }

  async function summarize(id, opts) {
    const o = opts || {};
    const c = findContact(load(), id);
    if (!c) return { error: 'no_contact' };

    const memo = memoOf(c);
    const from = memoCursor(c, memo);
    const batch = (c.messages || []).slice(from).filter((m) => m.type !== 'system');
    if (batch.length < 4 && !o.force) return { error: 'short' };
    if (!batch.length) return { error: 'short' };

    const lines = batch.slice(-200)
      .map((m) => (m.from === 'me' ? ME.name : (c.note || c.name || 'TA')) + '：' + briefOf(m))
      .filter((x) => x.trim().length > 2)
      .join('\n');

    const sys = [
      '你是一个对话记忆整理器，只抽事实，不写散文、不写总结、不评价。',
      '从聊天记录里挑出「以后还可能用得上的硬信息」，写成一条条短事实。',
      '只收这五类：身份与关系（称呼、亲属、职业）、日期与数字（生日、纪念日、日程）、',
      '明确的喜好与雷区（爱吃什么、受不了什么）、约定与承诺（答应过的事、时间地点）、',
      '发生过且还会被提起的具体事件（一句话说清结果）。',
      '不要收：当下的情绪、寒暄、重复的话、没有信息量的附和、你对对方的评价。',
      '每一类都必须是聊天里明说过的，不许推测、不许编造。',
      '最多 6 条，没有值得记的就返回空数组。',
      '只输出一个 JSON 对象，不要解释、不要代码块：',
      '{"facts":[{"k":"生日","v":"3月14日"}]}',
      'k 是 2~4 个字的名目（生日 / 雷区 / 约定 / 称呼 / 工作），v 是 20 字以内的事实本身。'
    ].join('\n');

    const oldFacts = (Miya.Memory ? Miya.Memory.facts.list(id) : [])
      .map((f) => f.k + '：' + f.v).join('；');
    const user = (oldFacts ? '【已经记下的事实，别重复，有新信息就合并或替换】\n' + oldFacts + '\n\n' : '') +
      '【新的聊天记录】\n' + lines;

    const r = await askAI([
      { role: 'system', content: sys },
      { role: 'user', content: user }
    ], { maxTokens: 800 });

    if (!r.reply) return r;

    /* 只抽事实：写进「不该忘的事」，旧的散文摘要一并退场 */
    let facts = [];
    try {
      const raw = String(r.reply);
      const i = raw.indexOf('{');
      const j = raw.lastIndexOf('}');
      if (i >= 0 && j > i) {
        const d = JSON.parse(raw.slice(i, j + 1));
        facts = (d.facts || []).filter((f) => f && String(f.k || '').trim() && String(f.v || '').trim());
      }
    } catch (e) { facts = []; }

    let added = 0;
    if (Miya.Memory && facts.length) {
      facts.slice(0, 6).forEach((f) => {
        Miya.Memory.facts.add(id, String(f.k).trim().slice(0, 6), String(f.v).trim().slice(0, 40), true);
        added++;
      });
    }

    const arr2 = load();
    const c2 = findContact(arr2, id);
    if (!c2) return { error: 'no_contact' };
    const m2 = memoOf(c2);
    m2.text = '';
    const done = c2.messages || [];
    m2.upto = done.length;
    m2.uptoAt = done.length ? (done[done.length - 1].ts || 0) : 0;
    m2.turns = 0;
    m2.ts = Date.now();
    save(arr2);
    return { text: '', facts: added };
  }

  /* 每回复一次就记一轮，到阈值后在后台悄悄总结一次 */
  function maybeMemo(id) {
    const c = findContact(load(), id);
    if (!c) return;
    const memo = memoOf(c);
    const limit = Math.max(MEMO_TURNS_MIN, Number(c.memoTurns) || MEMO_TURNS_DEFAULT);
    if (memo.turns < limit) return;
    setTimeout(() => { summarize(id).catch(() => {}); }, 1500);
  }

  /* ============ 7.5 主动行为：TA 自己开口 ============ */
  let tickTimer = 0;
  const nudging = {};
  let postingBusy = false;

  /* 把一条「TA 主动发来」的消息落库，顺手处理未读和界面刷新 */
  function landTheirs(id, parsed) {
    const arr = load();
    const t = findContact(arr, id);
    if (!t || !parsed || !parsed.text) return null;
    t.messages = t.messages || [];
    const ALl = (window.Miya && Miya.Alive && parsed.raw) ? Miya.Alive.ingest(parsed.raw, t) : null;
    if (ALl) Miya.Alive.merge(t.id, ALl.state);
    const bubbles = splitBubbles(parsed.text, t.name);
    const out = makeTheirsMessages(bubbles, parsed, ALl, Date.now(), true);
    if (!out.length) return null;
    t.messages.push.apply(t.messages, out);
    t.ts = Date.now();
    const here = !!(liveThread && liveThread.id === id && liveThread.log && document.body.contains(liveThread.log));
    if (!here) t.unread = (t.unread || 0) + 1;
    save(arr);
    if (here && liveThread.render) {
      liveThread.render();
    } else if (liveShell && document.body.contains(liveShell.host)) {
      try { liveShell.paint(); } catch (e) {}
    }
    return t;
  }

  /* 追发延迟：焦虑值 ≥ 阈值时按 15~180 秒线性插值，越慌追得越快 */
  function MiyaAliveDelay(id, fallbackMs) {
    try {
      if (window.Miya && Miya.Alive) return Miya.Alive.delayMs(id, fallbackMs);
    } catch (e) {}
    return fallbackMs;
  }

  function cleanSay(raw, name) {
    const p = (window.Miya && Miya.World)
      ? Miya.World.parseReply(raw, name)
      : { text: String(raw == null ? '' : raw).trim(), status: '', inner: '', think: '' };
    p.raw = String(raw == null ? '' : raw);
    return p;
  }

  /* 你没回，TA 主动再说一句 */
  async function fireNudge(id, stage, gapMin) {
    const c = findContact(load(), id);
    if (!c) return;
    const baseAt = ((readMap(NUDGE_KEY)[id] || {}).base) || 0;
    const budget = Math.min(12000, Math.max(800, Number(Miya.settings.historyChars) || 3200));
    const memo = memoOf(c);
    const history = recentHistory(c, budget);
    const hasWorld = !!(window.Miya && Miya.World);
    const messages = hasWorld
      ? Miya.World.buildMessages(c, history, ME.name)
      : [{ role: 'system', content: systemPrompt(c) }].concat(history);
    if (memo.text && hasWorld && messages[0] && messages[0].role === 'system') {
      messages[0] = { role: 'system', content: messages[0].content + '\n\n【长期记忆】\n' + memo.text };
    }
    const wxNudge = weatherNote();
    if (wxNudge && messages[0] && messages[0].role === 'system') {
      messages[0] = { role: 'system', content: messages[0].content + '\n\n' + wxNudge };
    }
    packAllFromSettings(c, messages);
    appendStickerPrompt(messages);
    appendMemory(c, messages);
    messages.push({
      role: 'user',
      content: '（只有你能看到的提示：上一句发出去已经 ' + gapMin + ' 分钟了，对方一直没说话。' +
        '你现在的状态由你自己判断：想说什么就发一到两条，短、口语，顺着刚才的气氛往下说；' +
        '要是觉得没必要再说，就只输出那两行数值和内心、一个字正文都不写，我这边会自动静默，不会显示成空消息。' +
        '不要提「等」「怎么不回」，不要解释，不要加旁白和括号。）'
    });

    const r = await askAI(messages, hasWorld ? Miya.World.sampling() : null);
    /* 这期间你要是又发了消息，计时已经重置，别把旧档位写回去 */
    const nowBase = ((readMap(NUDGE_KEY)[id] || {}).base) || 0;
    if (baseAt && nowBase !== baseAt) return;
    nudgeSet(id, { stage: stage, ts: Date.now() });
    if (!r.reply) return;
    const ALn = (window.Miya && Miya.Alive) ? Miya.Alive.ingest(r.reply, c) : null;
    if (ALn) Miya.Alive.merge(c.id, ALn.state);          /* 沉默也算数：数值照样更新 */
    const parsed = cleanSay(r.reply, c.name);
    if (ALn && !ALn.bubbles.length) return;              /* 她决定不说话 */
    if (!parsed.text) return;
    landTheirs(id, parsed);
  }

  /* 档位：第 1 档按角色设的秒数，第 2、3 档固定在第 10、30 分钟 */
  function stageOf(elapsedMs, firstMs) {
    const points = [Math.max(10000, firstMs || 60000), NUDGE_STOPS[0] * 60000, NUDGE_STOPS[1] * 60000];
    let st = 0;
    for (let i = 0; i < points.length; i++) if (elapsedMs >= points[i]) st = i + 1;
    return st;
  }

  function tickActive() {
    if (document.hidden) return;
    if (!window.Miya || !Miya.store) return;

    /* 主动发消息：跨了几个档也只补一句（切回前台时就是这个效果） */
    const map = readMap(NUDGE_KEY);
    Object.keys(map).forEach((id) => {
      const st = map[id];
      if (!st || !st.base || nudging[id]) return;
      const now = Date.now();
      const want = stageOf(now - st.base, st.first);
      if (want <= (st.stage || 0)) return;
      const gapMin = Math.max(1, Math.round((now - st.base) / 60000));
      nudging[id] = true;
      fireNudge(id, want, gapMin).catch(() => {}).then(() => { delete nudging[id]; });
    });

  }

  function startActive() {
    if (tickTimer) return;
    tickTimer = setInterval(tickActive, 12000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) tickActive(); });
    setTimeout(tickActive, 3000);
  }

  /* 气泡调参器应用写入后，聊天页立即换装 */
  window.addEventListener('miya:bubble-style', () => {
    if (liveThread && liveThread.render) liveThread.render();
  });

  /* ============ 8. 注册 ============ */
  /* 世界层要按 id 反查名字（卷宗关系文本用），这里暴露一个只读入口 */
  bubbleHydrate();

  Miya.ChatPeek = {
    /* 气泡调参器应用用：写内存 + IndexedDB，localStorage 只当缓存 */
    setBubbleStyle(style) {
      if (style && style.clear === true) {
        bubbleTouched = true;
        bubbleCache = null;
        try { Miya.store.del(BUBBLE_KEY); } catch (e) {}
        bubbleClearDb().catch(() => {});
        try { window.dispatchEvent(new CustomEvent('miya:bubble-style')); } catch (e) {}
        return { ok: true };
      }
      if (!style || typeof style !== 'object') throw new Error('缺少气泡参数');
      bubbleTouched = true;
      bubbleCache = style;
      try { Miya.store.set(BUBBLE_KEY, style); } catch (e) {}
      bubbleSave(style).catch(() => {});
      try { window.dispatchEvent(new CustomEvent('miya:bubble-style')); } catch (e) {}
      return { ok: true };
    },
    nameOf(id) {
      const c = findContact(load(), id);
      return c ? c.name : '';
    },
    list() {
      return load().map((c) => ({ id: c.id, name: c.name, avatar: c.avatar || '' }));
    },
    /* 通话层用：按 id 取整个联系人（含消息）、改一条并落库、取最近历史 */
    get(id) {
      return findContact(load(), id) || null;
    },
    patch(id, fn) {
      const arr = load();
      const t = findContact(arr, id);
      if (!t) return null;
      fn(t);
      t.ts = Date.now();
      save(arr);
      return t;
    },
    history(id, n) {
      const c = findContact(load(), id);
      if (!c) return [];
      return trimHistory(c.messages, 2400).slice(-(n || 14));
    }
  };

  Miya.register({
    id: 'chat',
    name: '聊天',
    icon: 'chat',
    subtitle: '消息',
    render(host, ctx) {
      const param = ctx && ctx.param ? ctx.param : '';
      if (param === 'new') { archiveView(host, ''); return; }
      if (param === 'requests') { requestsView(host); return; }
      if (param.indexOf('char/') === 0) {
        const rest = param.slice(5);
        if (/\/edit$/.test(rest)) archiveView(host, rest.replace(/\/edit$/, ''), true);
        else archiveView(host, rest, false);
        return;
      }
      if (param.indexOf('info/') === 0) { infoView(host, param.slice(5)); return; }
      if (param) { threadView(host, param); return; }
      shell(host);
    }
  });

  Miya.askAI = askAI;

  /* 主动消息的调度器，整个 app 生命周期开一份 */
  startActive();
})();
