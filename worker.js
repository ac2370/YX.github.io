/**
 * worker.js — Cloudflare Workers 全量兼容层
 * ---------------------------------------------------------
 * 让原来跑在 Netlify Functions 的四个接口，在 Cloudflare 上用同一个路径继续工作，
 * 前端 JS 一行都不用改：
 *
 *   POST /netlify/functions/chat        对话 / 拉模型 / 测连通
 *   GET  /netlify/functions/weather     和风天气代理
 *   GET  /netlify/functions/music       网易云音乐代理（扫码登录 / 歌单 / 播放地址）
 *   GET+POST /netlify/functions/bridge  现实桥信箱（快捷指令推送 / 拉取 / 唤醒）
 *
 * 两种前缀都认：/.netlify/functions/x 和 /netlify/functions/x
 * 其余请求原样交给静态资源（env.ASSETS）。
 *
 * Worker 变量（Workers & Pages → 设置 → 变量和机密）：
 *   AI_BASE_URL     例：https://ark.cn-beijing.volces.com/api/v3
 *   AI_API_KEY      服务商给的 key（建议设成 Secret）
 *   AI_MODEL        模型名 / 接入点 ID
 *   QWEATHER_KEY    和风天气的 Key（可选，前端也会把它带上来）
 *   QWEATHER_HOST   新版专属 Host（可选，默认 devapi.qweather.com）
 *
 * KV 绑定（Storage & databases → KV → 绑定到本 Worker）：
 *   变量名必须是 MIYA_KV
 *   音乐存 owner / cookie / uid，现实桥存 inbox / persona / push
 *
 * 可选（想让「关着 App 也能收到通知」时必须配）：
 *   VAPID_PUBLIC / VAPID_PRIVATE / VAPID_SUBJECT
 *   注意：前端 js/bridge.js 里硬编码了一个 VAPID 公钥，只有私钥与之配对时推送才生效。
 */

/* ======================= 公共 ======================= */

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-miya-key',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'
};

function json(status, payload) {
  return new Response(JSON.stringify(payload), {
    status: status,
    headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, CORS)
  });
}

function plain(status, body) {
  return new Response(String(body), {
    status: status,
    headers: Object.assign({ 'Content-Type': 'text/plain; charset=utf-8' }, CORS)
  });
}

function preflight() {
  return new Response(null, { status: 204, headers: CORS });
}

/* ======================= KV 封装 =======================
   Netlify Blobs 换成 Cloudflare KV，键名统一加前缀区分业务。
   没绑定 MIYA_KV 时全部降级为「内存空值」，接口会返回明确的未配置提示，
   而不是直接 500。 */

function kvReady(env) {
  return !!(env && env.MIYA_KV && typeof env.MIYA_KV.get === 'function');
}

async function kvGet(env, key) {
  if (!kvReady(env)) return null;
  try {
    return await env.MIYA_KV.get(key);
  } catch (e) {
    return null;
  }
}

async function kvGetJSON(env, key) {
  const raw = await kvGet(env, key);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch (e) {
    return null;
  }
}

async function kvPut(env, key, value) {
  if (!kvReady(env)) throw new Error('kv_unbound');
  await env.MIYA_KV.put(key, String(value));
}

async function kvPutJSON(env, key, obj) {
  await kvPut(env, key, JSON.stringify(obj));
}

async function kvDel(env, key) {
  if (!kvReady(env)) return;
  try {
    await env.MIYA_KV.delete(key);
  } catch (e) {}
}

/* ======================= 对话 ======================= */

const MAX_TURNS = 40;
const MAX_CHARS = 6000;
const MAX_SYSTEM_CHARS = 16000;
const CHAT_TIMEOUT_MS = 55000;

/* 入参清洗：裁轮数、裁单条长度、裁总长度，防止把上下文撑爆。
   system 提示词单独放宽，并且永远保留：它被 2000 字截断后，住户说明书和
   聊天规则会一起消失，模型就只剩角色卡和历史，容易顺着旧话继续编。 */
function cleanMessages(list) {
  const systems = list.filter((m) => m && m.role === 'system');
  const rest = list.filter((m) => m && m.role !== 'system').slice(-MAX_TURNS);
  const input = systems.concat(rest);
  const out = [];
  input.forEach((m) => {
    if (!m || typeof m !== 'object') return;
    const role = m.role === 'assistant' || m.role === 'system' ? m.role : 'user';
    const maxLen = role === 'system' ? MAX_SYSTEM_CHARS : 2000;

    /* 多模态：content 可以是 [{type:'text'},{type:'image_url'}]，图片原样带给上游 */
    if (Array.isArray(m.content)) {
      const parts = [];
      m.content.forEach((p) => {
        if (!p || typeof p !== 'object') return;
        if (p.type === 'text' && typeof p.text === 'string' && p.text.trim()) {
          parts.push({ type: 'text', text: p.text.slice(0, maxLen) });
        } else if (p.type === 'image_url' && p.image_url && typeof p.image_url.url === 'string' && p.image_url.url) {
          parts.push({ type: 'image_url', image_url: { url: p.image_url.url } });
        }
      });
      if (parts.length) out.push({ role: role, content: parts });
      return;
    }

    const content = (typeof m.content === 'string' ? m.content : '').slice(0, maxLen).trim();
    if (!content) return;
    out.push({ role: role, content: content });
  });

  /* 字符预算只裁历史，system 永远保留；一张图按 1200 字算 */
  const systemItems = out.filter((m) => m.role === 'system');
  const historyItems = out.filter((m) => m.role !== 'system');
  let total = 0;
  const keptHistory = [];
  for (let i = historyItems.length - 1; i >= 0; i--) {
    const c = historyItems[i].content;
    const cost = Array.isArray(c) ? 1200 : c.length;
    if (total + cost > MAX_CHARS) break;
    total += cost;
    keptHistory.unshift(historyItems[i]);
  }
  return systemItems.concat(keptHistory);
}

/* 前端传来的接口配置：只有非空字段才覆盖环境变量 */
function resolveApi(body, env) {
  const ov = (body && body.api && typeof body.api === 'object') ? body.api : {};
  const pick = (v, e) => {
    const s = String(v == null ? '' : v).trim();
    return s || String(e || '');
  };
  return {
    base: pick(ov.baseUrl, env.AI_BASE_URL).replace(/\/+$/, ''),
    key: pick(ov.apiKey, env.AI_API_KEY),
    model: pick(ov.model, env.AI_MODEL),
    custom: !!(ov && (ov.baseUrl || ov.apiKey || ov.model))
  };
}

/* 拉模型：GET {base}/models */
async function listModels(base, key) {
  const url = /\/models$/.test(base) ? base : base + '/models';
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), CHAT_TIMEOUT_MS);

  let res;
  let data = null;
  try {
    res = await fetch(url, {
      method: 'GET',
      headers: { Authorization: 'Bearer ' + key },
      signal: ctrl.signal
    });
    data = await res.json().catch(() => null);
  } catch (err) {
    clearTimeout(timer);
    const aborted = err && err.name === 'AbortError';
    return json(504, {
      error: aborted ? 'timeout' : 'upstream_unreachable',
      message: String((err && err.message) || err).slice(0, 200)
    });
  }
  clearTimeout(timer);


  if (!res.ok) {
    const detail = data && data.error
      ? (data.error.message || JSON.stringify(data.error))
      : '';
    return json(502, {
      error: 'upstream_error',
      status: res.status,
      message: String(detail).slice(0, 300)
    });
  }

  const list = (data && Array.isArray(data.data)) ? data.data : (Array.isArray(data) ? data : []);
  const ids = list
    .map((x) => (typeof x === 'string' ? x : (x && (x.id || x.name)) || ''))
    .filter((x) => !!x)
    .slice(0, 400);

  return json(200, { models: ids, count: ids.length, mode: 'live' });
}


/* ======================= 向量 =======================
   记忆日结写入后，前端把每条 daily/core/openLoop 发过来换向量。
   和对话共用同一套 API 地址 / 密钥，只是模型换成 embedding 模型。
   失败就返回明确错误，前端会退回词面召回，不会把聊天卡住。 */
async function handleEmbed(body, api) {
  if (!api.base || !api.key || !api.model) {
    return json(200, {
      error: 'not_configured',
      mode: 'unconfigured',
      message: '先填 API 地址、密钥和向量模型'
    });
  }

  const raw = body && body.input;
  let inputs = Array.isArray(raw) ? raw.slice(0, 24) : [raw];
  inputs = inputs.map(function (x) { return String(x == null ? '' : x).trim().slice(0, 4000); })
    .filter(function (x) { return !!x; });
  if (!inputs.length) {
    return json(400, { error: 'no_input', message: 'input 不能为空' });
  }

  const url = /\/embeddings$/.test(api.base) ? api.base : api.base + '/embeddings';
  const ctrl = new AbortController();
  const timeout = Math.round(Math.min(30000, Math.max(5000, Number(body.timeoutMs) || 20000)));
  const timer = setTimeout(function () { ctrl.abort(); }, timeout);

  let res;
  let data = null;
  let rawText = '';
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + api.key
      },
      body: JSON.stringify({ model: api.model, input: inputs }),
      signal: ctrl.signal
    });
    rawText = await res.text().catch(function () { return ''; });
    try { data = rawText ? JSON.parse(rawText) : null; } catch (e) { data = null; }
  } catch (err) {
    clearTimeout(timer);
    const aborted = err && err.name === 'AbortError';
    return json(504, {
      error: aborted ? 'timeout' : 'upstream_unreachable',
      message: (aborted ? '向量接口超时' : String((err && err.message) || err)).slice(0, 200)
    });
  }
  clearTimeout(timer);

  if (!res.ok) {
    let detail = '';
    if (data && data.error) detail = data.error.message || JSON.stringify(data.error);
    else if (rawText) detail = /^</.test(rawText) ? '上游返回了 HTML（多半是网关或中转站出错）' : rawText;
    detail = String(detail || '上游没给原因').replace(/\s+/g, ' ').slice(0, 240);
    return json(502, {
      error: 'upstream_error',
      status: res.status,
      message: 'HTTP ' + res.status + ' · ' + detail
    });
  }

  const rows = (data && Array.isArray(data.data)) ? data.data.slice() : [];
  rows.sort(function (a, b) {
    return (Number(a && a.index) || 0) - (Number(b && b.index) || 0);
  });
  const vectors = rows.map(function (x) {
    if (Array.isArray(x)) return x;
    return x && Array.isArray(x.embedding) ? x.embedding : null;
  }).filter(function (v) {
    return Array.isArray(v) && v.length > 0 && v.every(function (n) { return typeof n === 'number' && isFinite(n); });
  });

  if (vectors.length !== inputs.length) {
    return json(502, {
      error: 'bad_vectors',
      message: '向量数量和输入数量对不上（' + vectors.length + '/' + inputs.length + '）'
    });
  }

  return json(200, {
    vectors: vectors,
    model: api.model,
    dims: vectors[0].length
  });
}

async function handleChat(request, env) {
  if (request.method === 'OPTIONS') return preflight();
  if (request.method !== 'POST') {
    return json(405, { error: 'method_not_allowed', message: '只接受 POST' });
  }

  let body = {};
  try {
    body = await request.json();
  } catch (err) {
    return json(400, { error: 'bad_json', message: '请求体不是合法 JSON' });
  }

  const api = resolveApi(body, env);

  /* ---- 向量 ---- */
  if (body.action === 'embed') return handleEmbed(body, api);

  /* ---- 拉模型 ---- */
  if (body.action === 'models') {
    if (!api.base || !api.key) {
      return json(200, {
        error: 'not_configured',
        mode: 'unconfigured',
        message: '先填 API 地址和密钥，或者配 Worker 变量'
      });
    }
    return listModels(api.base, api.key);
  }

  /* ---- 只测连通 ---- */
  if (body.action === 'ping') {
    if (!api.base || !api.key) {
      return json(200, {
        error: 'not_configured',
        mode: 'unconfigured',
        message: '先填 API 地址和密钥，或者配 Worker 变量'
      });
    }
    const r = await listModels(api.base, api.key);
    if (r.status !== 200) return r;
    const d = await r.json();
    return json(200, { ok: true, count: d.count || 0, mode: api.custom ? 'custom' : 'env' });
  }

  /* ---- 对话 ---- */
  const messages = cleanMessages(Array.isArray(body.messages) ? body.messages : []);
  if (!messages.length) {
    return json(400, { error: 'no_messages', message: 'messages 不能为空' });
  }

  if (!api.base || !api.key || !api.model) {
    return json(200, {
      error: 'not_configured',
      mode: 'unconfigured',
      message: '还没有可用的接口：去「设置 → 对话模型」填，或者配 Worker 变量'
    });
  }

  const url = /\/chat\/completions$/.test(api.base) ? api.base : api.base + '/chat/completions';

  /* 采样参数由前端「设置 → 对话模型」或「排版」页控制，这里只做取值与夹逼 */
  const clamp = (v, lo, hi, def) => (typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : def);
  const temperature = clamp(body.temperature, 0, 2, 0.9);
  /* 上限 32000：剧场这类长文要一趟趟续写，聊天预设也可能要设长；
     80 是下限，太小的值会把正文挤没 */
  const maxTokens = Math.round(clamp(
    typeof body.maxTokens === 'number' ? body.maxTokens : body.max_tokens,
    80, 32000, 900
  ));

  const wantStream = !!body.stream;
  const payload = {
    model: api.model,
    messages: messages,
    temperature: temperature,
    max_tokens: maxTokens
  };
  if (wantStream) payload.stream = true;

  /* 超时由前端「设置 → 聊天 → 接口超时」传过来（毫秒），夹在 5~90 秒；
     不传就退回默认。Cloudflare 到 100 秒会直接断开，所以上限卡 90。 */
  const chatTimeout = Math.round(clamp(
    typeof body.timeoutMs === 'number' ? body.timeoutMs : body.timeout_ms,
    5000, 90000, CHAT_TIMEOUT_MS
  ));

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), chatTimeout);

  let res;
  let data = null;
  let rawText = '';
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + api.key
      },
      body: JSON.stringify(payload),
      signal: ctrl.signal
    });
    /* 流式时响应体是 SSE，不能预读，否则流就被吃掉了；
       非流式先读成文本再解析 —— 上游报错时经常回 HTML，直接 json() 会
       把 body 吃掉，最后只剩一句「未知」。 */
    if (!wantStream) {
      rawText = await res.text().catch(() => '');
      try { data = rawText ? JSON.parse(rawText) : null; } catch (e) { data = null; }
    }
  } catch (err) {
    clearTimeout(timer);
    const aborted = err && err.name === 'AbortError';
    return json(504, {
      error: aborted ? 'timeout' : 'upstream_unreachable',
      message: (aborted
        ? ('等了 ' + Math.round(chatTimeout / 1000) + ' 秒，接口没给回应')
        : String((err && err.message) || err)).slice(0, 200)
    });
  }
  clearTimeout(timer);

  /* 流式：把上游的 SSE 原样交给浏览器。首字节马上到，前端边收边出气泡。
     总时长这里不再掐表，前端自己盯「多久没新数据」。 */
  if (wantStream && res.ok && res.body) {
    return new Response(res.body, {
      status: 200,
      headers: {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache, no-transform',
        'x-accel-buffering': 'no',
        'connection': 'keep-alive'
      }
    });
  }

  if (!res.ok) {
    /* 没读到过正文（流式分支或 json 解析失败）就把原文补读一遍，
       错误信息里带上 HTTP 状态和上游原话，别再只给一句「未知」 */
    if (!rawText) { try { rawText = await res.text(); } catch (e) { rawText = ''; } }
    let detail = '';
    const body = String(rawText || '').trim();
    if (body) {
      try {
        const j = JSON.parse(body);
        detail = j && j.error ? (j.error.message || JSON.stringify(j.error)) : (j && (j.message || j.msg)) || '';
      } catch (e) {
        detail = /^</.test(body) ? '上游返回了 HTML（多半是网关或中转站出错）' : body;
      }
    }
    detail = String(detail || '上游没给原因').replace(/\s+/g, ' ').slice(0, 240);
    return json(502, {
      error: 'upstream_error',
      status: res.status,
      message: 'HTTP ' + res.status + ' · ' + detail
    });
  }

  /* 说是流式，却没有响应体：明确报出来，别让它走到下面当成空回复 */
  if (wantStream && !res.body) {
    return json(502, {
      error: 'no_body',
      message: '上游答应了流式但没给响应体（中转站可能不支持 stream）'
    });
  }

  const choice = data && data.choices && data.choices[0];
  const rawReply = choice && choice.message ? choice.message.content : '';
  const reply = Array.isArray(rawReply)
    ? rawReply.map((p) => (p && typeof p === 'object' ? (p.text || '') : String(p || ''))).join('')
    : String(rawReply || '');
  if (!reply.trim()) {
    return json(502, { error: 'empty_reply', message: '模型返回了空内容' });
  }

  return json(200, {
    reply: reply.trim(),
    /* 把「为什么停」带回去：length = 撞了 max_tokens 被切断，
       前端（尤其剧场这种长文）可以据此自动续写 */
    finish: String((choice && choice.finish_reason) || ''),
    mode: api.custom ? 'custom' : 'live',
    model: api.model
  });
}

/* ======================= 天气 ======================= */

const WX_TIMEOUT_MS = 8000;

/* 只允许和风自己的域名，别让这个接口变成随便发请求的中转 */
const HOST_OK = /^[a-z0-9.-]+\.(qweather\.com|qweatherapi\.com)$/i;

function bareHost(v) {
  return String(v || '')
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '')
    .trim();
}

async function getJSON(url) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), WX_TIMEOUT_MS);
  try {
    const r = await fetch(url, { signal: ac.signal, headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error(String(r.status));
    return await r.json();
  } finally {
    clearTimeout(t);
  }
}

async function handleWeather(request, env) {
  if (request.method === 'OPTIONS') return preflight();

  const q = new URL(request.url).searchParams;
  const key = String(q.get('k') || env.QWEATHER_KEY || '').trim();
  const asked = bareHost(q.get('h') || env.QWEATHER_HOST || 'devapi.qweather.com');
  const host = HOST_OK.test(asked) ? asked : 'devapi.qweather.com';
  const city = String(q.get('c') || '西安').trim();

  if (!key) return json(200, { ok: false, error: 'nokey' });

  try {
    /* 城市：纯数字当 LocationID，否则先查 GeoAPI */
    let locId = '';
    let locName = city;
    if (/^\d{4,12}$/.test(city)) {
      locId = city;
    } else {
      const geoBase = (host === 'devapi.qweather.com')
        ? 'https://geoapi.qweather.com/v2/city/lookup'
        : 'https://' + host + '/geo/v2/city/lookup';
      const geo = await getJSON(geoBase + '?location=' + encodeURIComponent(city) +
        '&number=1&key=' + encodeURIComponent(key));
      if (String(geo.code) !== '200' || !geo.location || !geo.location.length) {
        return json(200, { ok: false, error: 'city ' + (geo.code || '404') });
      }
      locId = geo.location[0].id;
      locName = geo.location[0].name || city;
    }

    const base = 'https://' + host + '/v7/weather/';
    const qs = '?location=' + encodeURIComponent(locId) + '&key=' + encodeURIComponent(key);
    const [nowRes, dayRes] = await Promise.all([
      getJSON(base + 'now' + qs),
      getJSON(base + '3d' + qs)
    ]);

    if (String(nowRes.code) !== '200') {
      return json(200, { ok: false, error: String(nowRes.code) });
    }

    return json(200, {
      ok: true,
      name: locName,
      now: nowRes.now || {},
      daily: (dayRes && dayRes.daily) || []
    });
  } catch (e) {
    const msg = String((e && e.message) || e);
    if (/aborted|abort/i.test(msg)) return json(200, { ok: false, error: 'timeout' });
    return json(200, { ok: false, error: msg || 'network' });
  }
}

/* ======================= 音乐（网易云代理） =======================
   原 netlify/functions/music.js 用 Netlify Blobs 存 MUSIC_U，这里换成 KV。
   二维码不再本地生成 SVG（Worker 没有 qrcode 库），返回 svg:''，
   前端会自动回退到 api.qrserver.com 出图 —— 这段回退逻辑本来就在 js/music.js 里。 */

const NC_API = 'https://music.163.com';
const NC_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';
const MUSIC_KEY_RE = /^[A-Za-z0-9_-]{16,80}$/;

/* Workers 的 Headers 不一定有 getSetCookie，做两层兜底 */
function readSetCookies(headers) {
  try {
    if (typeof headers.getSetCookie === 'function') {
      const arr = headers.getSetCookie();
      if (arr && arr.length) return arr;
    }
  } catch (e) {}
  const one = headers.get('set-cookie');
  if (!one) return [];
  return one.split(/,(?=[^;,=\s]+=)/).map((s) => s.trim()).filter(Boolean);
}

async function nc(path, cookie, opts) {
  const init = {
    method: (opts && opts.method) || 'GET',
    headers: {
      'User-Agent': NC_UA,
      'Referer': 'https://music.163.com/',
      'Accept': 'application/json, text/plain, */*',
      'Accept-Language': 'zh-CN,zh;q=0.9'
    }
  };
  if (cookie) init.headers.Cookie = cookie;
  if (opts && opts.body) {
    init.method = opts.method || 'POST';
    init.headers['Content-Type'] = 'application/x-www-form-urlencoded';
    init.body = opts.body;
  }

  const res = await fetch(NC_API + path, init);
  const raw = await res.text();
  let data = null;
  try {
    data = JSON.parse(raw);
  } catch (e) {
    data = { code: res.status, raw: String(raw || '').slice(0, 300) };
  }
  return { data: data, cookies: readSetCookies(res.headers), status: res.status };
}

function pickCookie(list, name) {
  const arr = list || [];
  for (let i = 0; i < arr.length; i++) {
    const one = String(arr[i] || '');
    if (one.indexOf(name + '=') === 0) return one.split(';')[0];
  }
  return '';
}

/* 解析「MUSIC_U=xxx; __csrf=yyy」这类手贴 Cookie，只留真正需要的几个。
   兼容三种常见粘贴：整条 Cookie、带「Cookie:」前缀的请求头、只贴 MUSIC_U 的值。 */
function cleanCookie(raw) {
  let s = String(raw || '').trim();
  if (!s) return '';
  s = s.replace(/^(?:cookie|set-cookie)\s*:\s*/i, '');
  s = s.replace(/\r?\n+/g, '; ');
  if (!/MUSIC_U\s*=/i.test(s) && /^[A-Za-z0-9_\-%+/=.]{20,}$/.test(s)) s = 'MUSIC_U=' + s;
  const keep = ['MUSIC_U', '__csrf', 'MUSIC_A', 'NMTID'];
  const out = [];
  s.split(';').forEach((part) => {
    const t = part.trim();
    if (!t) return;
    const eq = t.indexOf('=');
    if (eq < 0) return;
    const name = t.slice(0, eq).trim();
    const val = t.slice(eq + 1).trim();
    if (keep.indexOf(name) >= 0) out.push(name + '=' + val);
  });
  return out.join('; ');
}

function ncHasLogin(raw) {
  return /MUSIC_U=[^;\s]{8,}/.test(String(raw || ''));
}

async function ncWhoami(cookie) {
  const r = await nc('/api/nuser/account/get?csrf_token=', cookie);
  const d = r.data || {};
  if (d.code !== 200 || !d.account) return null;
  const p = d.profile || {};
  return {
    uid: d.account.id || p.userId || 0,
    nickname: p.nickname || ('用户 ' + (d.account.id || '')),
    avatar: p.avatarUrl || '',
    vip: Number(p.vipType || 0) > 0
  };
}

function musicTrack(s) {
  const ar = (s.ar || s.artists || []).map((a) => a.name).filter(Boolean).join(' / ');
  return {
    id: 'nc_' + s.id,
    nid: s.id,
    title: s.name || '无题',
    artist: ar || '未知',
    album: (s.al || s.album || {}).name || '',
    duration: Math.round((s.dt || s.duration || 0) / 1000),
    coverUrl: (s.al || s.album || {}).picUrl || '',
    source: 'online'
  };
}

async function handleMusic(request, env) {
  if (request.method === 'OPTIONS') return preflight();

  const url = new URL(request.url);
  const q = url.searchParams;
  const action = String(q.get('action') || 'status');

  let body = {};
  if (request.method === 'POST') {
    try {
      body = await request.json();
    } catch (e) {
      body = {};
    }
  }

  const h = request.headers;
  let key = String(h.get('x-miya-key') || q.get('k') || '').trim();

  try {
    /* ---- 归属校验：第一个带 key 的请求当 owner ---- */
    let owner = String((await kvGet(env, 'music:owner')) || '');
    if (!owner) {
      if (!key || !MUSIC_KEY_RE.test(key)) {
        return json(401, {
          error: 'need_key',
          message: kvReady(env) ? '缺 x-miya-key，刷新页面重试' : 'Worker 没绑定 MIYA_KV，音乐没法存登录状态'
        });
      }
      try {
        await kvPut(env, 'music:owner', key);
        owner = key;
      } catch (e) {
        return json(503, {
          error: 'kv_unbound',
          message: 'Worker 没绑定 KV：Storage & databases → KV → 绑定到本 Worker，变量名填 MIYA_KV'
        });
      }
    }
    if (key !== owner) return json(403, { error: 'bad_key' });

    let cookie = String((await kvGet(env, 'music:cookie')) || '');

    /* ---------------- 登录状态 ---------------- */
    if (action === 'status') {
      if (!ncHasLogin(cookie)) return json(200, { loggedIn: false, need: 'login' });
      const me = await ncWhoami(cookie);
      if (!me) {
        await kvDel(env, 'music:cookie');
        return json(200, { loggedIn: false, need: 'login', note: 'cookie 失效了' });
      }
      await kvPut(env, 'music:uid', String(me.uid)).catch(() => {});
      return json(200, { loggedIn: true, me: me });
    }

    /* ---------------- 扫码登录 ---------------- */
    if (action === 'qr') {
      const r = await nc('/api/login/qrcode/unikey?type=1', '', { method: 'POST', body: 'type=1' });
      const d = r.data || {};
      if (d.code !== 200 || !d.unikey) {
        return json(502, { error: 'qr_fail', detail: d });
      }
      const target = 'https://music.163.com/login?codekey=' + encodeURIComponent(d.unikey);
      /* svg 留空，交给前端回退到 api.qrserver.com */
      return json(200, { key: d.unikey, url: target, svg: '' });
    }

    if (action === 'qrcheck') {
      const k = String(q.get('key') || '');
      if (!k) return json(400, { error: 'no_key' });
      const r = await nc(
        '/api/login/qrcode/client/login?key=' + encodeURIComponent(k) + '&type=1',
        '', { method: 'POST', body: 'type=1' }
      );
      const d = r.data || {};
      const code = Number(d.code || 0);

      if (code === 803) {
        const mu = pickCookie(r.cookies, 'MUSIC_U');
        const csrf = pickCookie(r.cookies, '__csrf');
        if (!mu) return json(200, { code: 803, loggedIn: false, note: '没拿到登录凭据' });
        const next = mu + (csrf ? '; ' + csrf : '');
        await kvPut(env, 'music:cookie', next);
        const me = await ncWhoami(next);
        if (me) await kvPut(env, 'music:uid', String(me.uid)).catch(() => {});
        return json(200, { code: 803, loggedIn: !!me, me: me });
      }

      return json(200, { code: code });   /* 800 过期 / 801 等待扫 / 802 已扫待确认 */
    }

    /* ---------------- 手动贴 Cookie ---------------- */
    if (action === 'cookie') {
      const raw = cleanCookie(body.cookie || q.get('cookie') || '');
      if (!ncHasLogin(raw)) return json(400, { error: 'bad_cookie', note: '里面没有 MUSIC_U' });
      const me = await ncWhoami(raw);
      if (!me) return json(400, { error: 'cookie_invalid', note: '这个 Cookie 不认，可能过期了' });
      await kvPut(env, 'music:cookie', raw);
      await kvPut(env, 'music:uid', String(me.uid)).catch(() => {});
      return json(200, { loggedIn: true, me: me });
    }

    if (action === 'logout') {
      await kvDel(env, 'music:cookie');
      await kvDel(env, 'music:uid');
      return json(200, { loggedIn: false });
    }

    /* ---------------- 以下都要登录 ---------------- */
    if (!ncHasLogin(cookie)) return json(401, { error: 'not_logged_in' });

    if (action === 'playlists') {
      let uid = String((await kvGet(env, 'music:uid')) || '');
      if (!uid) {
        const me = await ncWhoami(cookie);
        if (!me) return json(401, { error: 'not_logged_in' });
        uid = String(me.uid);
        await kvPut(env, 'music:uid', uid).catch(() => {});
      }
      const r = await nc('/api/user/playlist?uid=' + encodeURIComponent(uid) + '&limit=200&offset=0', cookie);
      const d = r.data || {};
      if (d.code !== 200) return json(502, { error: 'playlist_fail', detail: d });
      const list = (d.playlist || []).map((p) => ({
        id: p.id,
        name: p.name || '未命名歌单',
        coverUrl: p.coverImgUrl || '',
        count: p.trackCount || 0
      }));
      return json(200, { list: list, uid: uid });
    }

    if (action === 'playlist') {
      const id = String(q.get('id') || '');
      if (!id) return json(400, { error: 'no_id' });
      const r = await nc('/api/v6/playlist/detail?id=' + encodeURIComponent(id) + '&n=1000&s=8', cookie);
      const d = r.data || {};
      if (d.code !== 200 || !d.playlist) return json(502, { error: 'detail_fail', detail: d });
      const p = d.playlist;
      const tracks = (p.tracks || []).map(musicTrack);
      return json(200, {
        id: p.id,
        name: p.name || '',
        coverUrl: p.coverImgUrl || '',
        count: p.trackCount || tracks.length,
        tracks: tracks
      });
    }

    /* 播放地址：VIP 账号的 cookie 有效时，320k 也能拿到 */
    if (action === 'url') {
      const id = String(q.get('id') || '').replace(/^nc_/, '');
      if (!id) return json(400, { error: 'no_id' });
      const ids = encodeURIComponent('[' + id + ']');
      const r = await nc('/api/song/enhance/player/url?ids=' + ids + '&br=320000', cookie);
      const d = r.data || {};
      const one = (d.data || [])[0] || null;
      if (d.code !== 200) {
        return json(502, { error: 'url_fail', code: d.code, msg: d.msg || d.message || '' });
      }
      if (!one) return json(200, { url: '', reason: '这首没返回数据' });
      const playUrl = String(one.url || '').replace(/^http:\/\//, 'https://');
      return json(200, {
        url: playUrl,
        br: one.br || 0,
        size: one.size || 0,
        fee: one.fee,
        reason: playUrl ? '' : '这首拿不到地址（版权或会员限制）'
      });
    }

    if (action === 'lyric') {
      const id = String(q.get('id') || '').replace(/^nc_/, '');
      if (!id) return json(400, { error: 'no_id' });
      const r = await nc('/api/song/lyric?id=' + encodeURIComponent(id) + '&lv=-1&kv=-1&tv=-1', cookie);
      const d = r.data || {};
      return json(200, { lyric: (d.lrc && d.lrc.lyric) || '' });
    }

    if (action === 'search') {
      const w = String(q.get('q') || '').trim();
      if (!w) return json(200, { songs: [] });
      const r = await nc(
        '/api/search/get/web?s=' + encodeURIComponent(w) + '&type=1&limit=24&offset=0',
        cookie
      );
      const d = r.data || {};
      const songs = (d.result && d.result.songs) || [];
      return json(200, { songs: songs.map(musicTrack) });
    }

    return json(400, { error: 'unknown_action', action: action });
  } catch (err) {
    return json(500, { error: 'proxy_error', message: String((err && err.message) || err).slice(0, 300) });
  }
}

/* ======================= 现实桥 =======================
   原 netlify/functions/bridge.js 用 Netlify Blobs + web-push，
   这里换成 KV + 手写 Web Push（WebCrypto 实现 aes128gcm + VAPID）。
   没配 VAPID 私钥时自动跳过推送，邮箱功能照常。 */

const MAX_EVENTS = 120;
const MAX_PAYLOAD = 4000;
const TOKEN_RE = /^[A-Za-z0-9_-]{16,80}$/;
const GEN_TIMEOUT = 14000;

function makeEventId() {
  return 'ev_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

async function loadInbox(env, token) {
  const d = await kvGetJSON(env, 'bridge:inbox:' + token);
  if (d && Array.isArray(d.items)) {
    return { items: d.items, wakeAt: Number(d.wakeAt) || 0 };
  }
  return { items: [], wakeAt: 0 };
}

async function saveInbox(env, token, data) {
  await kvPutJSON(env, 'bridge:inbox:' + token, {
    items: data.items.slice(-MAX_EVENTS),
    wakeAt: Number(data.wakeAt) || 0,
    updatedAt: Date.now()
  });
}

function readBridgeToken(request, body) {
  const h = request.headers;
  const auth = h.get('authorization') || '';
  let t = '';
  if (/^Bearer\s+/i.test(String(auth))) t = String(auth).replace(/^Bearer\s+/i, '').trim();
  if (!t && body && body.token) t = String(body.token);
  if (!t) {
    const q = new URL(request.url).searchParams;
    if (q.get('token')) t = String(q.get('token'));
  }
  return t.trim();
}

/* ---------- 生成一句：用前端同步上来的角色快照 ---------- */
async function composeReply(env, snapshot, eventText) {
  const base = String(env.AI_BASE_URL || '').replace(/\/+$/, '');
  const key = String(env.AI_API_KEY || '');
  const model = String(env.AI_MODEL || '');
  if (!base || !key || !model) return '';

  const who = String(snapshot.charName || 'TA');
  const persona = String(snapshot.persona || '').slice(0, 1200);

  const sys = [
    '你是' + who + '，正在用小手机给手机主人发一条消息。',
    persona ? '你的人设：' + persona : '',
    '规则：用第一人称，只写这一句要说的话，60 字以内，不要旁白，不要解释，不要加引号。'
  ].filter(Boolean).join('\n');

  const usr = eventText
    ? '刚刚发生：' + String(eventText).slice(0, 600) + '\n结合这件事说一句。'
    : '没有什么特别的事，找个理由说一句。';

  const url = /\/chat\/completions$/.test(base) ? base : base + '/chat/completions';
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), GEN_TIMEOUT);

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      body: JSON.stringify({
        model: model,
        messages: [{ role: 'system', content: sys }, { role: 'user', content: usr }],
        temperature: 0.9,
        max_tokens: 200
      }),
      signal: ctrl.signal
    });
    clearTimeout(timer);
    const data = await res.json().catch(() => null);
    const c = data && data.choices && data.choices[0];
    const text = c && c.message ? String(c.message.content || '') : '';
    return text.replace(/^["“”']|["“”']$/g, '').trim().slice(0, 200);
  } catch (err) {
    clearTimeout(timer);
    return '';
  }
}

/* ---------- Web Push（WebCrypto 版） ---------- */

function b64uToBytes(s) {
  const norm = String(s).replace(/-/g, '+').replace(/_/g, '/');
  const pad = '='.repeat((4 - (norm.length % 4)) % 4);
  const bin = atob(norm + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToB64u(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (let i = 0; i < arr.length; i++) s += String.fromCharCode(arr[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function concatBytes(...arrs) {
  let len = 0;
  arrs.forEach((a) => { len += a.length; });
  const out = new Uint8Array(len);
  let off = 0;
  arrs.forEach((a) => { out.set(a, off); off += a.length; });
  return out;
}

async function hkdf(ikm, salt, info, bits) {
  const key = await crypto.subtle.importKey('raw', ikm, { name: 'HKDF' }, false, ['deriveBits']);
  const out = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: salt, info: info },
    key,
    bits
  );
  return new Uint8Array(out);
}

async function vapidJwt(env, audience, subject) {
  const pubRaw = b64uToBytes(env.VAPID_PUBLIC);
  const privRaw = b64uToBytes(env.VAPID_PRIVATE);
  if (pubRaw.length !== 65 || privRaw.length !== 32) {
    throw new Error('vapid_key_format');
  }
  const jwk = {
    kty: 'EC',
    crv: 'P-256',
    x: bytesToB64u(pubRaw.slice(1, 33)),
    y: bytesToB64u(pubRaw.slice(33, 65)),
    d: bytesToB64u(privRaw)
  };
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const enc = new TextEncoder();
  const header = bytesToB64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const now = Math.floor(Date.now() / 1000);
  const payload = bytesToB64u(enc.encode(JSON.stringify({
    aud: audience,
    exp: now + 12 * 3600,
    sub: subject
  })));
  const data = enc.encode(header + '.' + payload);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, data);
  return header + '.' + payload + '.' + bytesToB64u(new Uint8Array(sig));
}

async function sendPush(env, subscription, message) {
  const pub = String(env.VAPID_PUBLIC || '').trim();
  const priv = String(env.VAPID_PRIVATE || '').trim();
  const subject = String(env.VAPID_SUBJECT || 'mailto:hello@example.com');
  if (!pub || !priv) return { ok: false, reason: 'no_vapid' };
  if (!subscription || !subscription.endpoint || !subscription.keys) {
    return { ok: false, reason: 'bad_subscription' };
  }

  try {
    const endpoint = String(subscription.endpoint);
    const audience = new URL(endpoint).origin;
    const jwt = await vapidJwt(env, audience, subject);

    const uaPub = b64uToBytes(subscription.keys.p256dh);
    const authSecret = b64uToBytes(subscription.keys.auth);

    /* 一次性的 P-256 密钥对 */
    const as = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    const asPub = new Uint8Array(await crypto.subtle.exportKey('raw', as.publicKey));
    const uaKey = await crypto.subtle.importKey('raw', uaPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
    const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, as.privateKey, 256));

    /* RFC8291：先算 IKM，再派生 CEK 和 NONCE */
    const authInfo = concatBytes(new TextEncoder().encode('WebPush: info\x00'), uaPub, asPub);
    const ikm = await hkdf(shared, authSecret, authInfo, 256);

    const salt = crypto.getRandomValues(new Uint8Array(16));
    const cek = await hkdf(ikm, salt, new TextEncoder().encode('Content-Encoding: aes128gcm\x00'), 128);
    const nonce = await hkdf(ikm, salt, new TextEncoder().encode('Content-Encoding: nonce\x00'), 96);

    /* 明文末尾加 0x02 表示最后一条记录 */
    const bodyBytes = new TextEncoder().encode(JSON.stringify(message));
    const plaintext = concatBytes(bodyBytes, new Uint8Array([2]));

    const aesKey = await crypto.subtle.importKey('raw', cek, { name: 'AES-GCM' }, false, ['encrypt']);
    const cipher = new Uint8Array(await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: nonce, tagLength: 128 },
      aesKey,
      plaintext
    ));

    /* aes128gcm 头部：salt(16) | rs(4) | idlen(1) | keyid(65) | 密文 */
    const header = new Uint8Array(16 + 4 + 1 + 65);
    header.set(salt, 0);
    new DataView(header.buffer).setUint32(16, 4096, false);
    header[20] = 65;
    header.set(asPub, 21);

    const body = concatBytes(header, cipher);

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Authorization': 'vapid t=' + jwt + ', k=' + pub,
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        'TTL': '86400',
        'Urgency': 'normal'
      },
      body: body
    });

    if (res.status >= 200 && res.status < 300) return { ok: true };
    return { ok: false, reason: 'status ' + res.status };
  } catch (err) {
    return { ok: false, reason: String((err && err.message) || err).slice(0, 80) };
  }
}


/* ======================= MCP 代理 =======================
   浏览器直接连任意 MCP 服务会被 CORS 挡掉，这里统一代发 Streamable HTTP。
   前端只传 url / headers / session，不把 token 交给第三方页面。
   只支持 Streamable HTTP（POST + JSON/SSE），老的 /sse 双端点不接。 */
function mcpParse(text, id) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  if (raw[0] === '{' || raw[0] === '[') {
    try {
      const j = JSON.parse(raw);
      if (Array.isArray(j)) return j.find((x) => x && Number(x.id) === Number(id)) || j[0] || null;
      return j;
    } catch (e) { return null; }
  }
  let out = null;
  let data = '';
  const flush = () => {
    const t = data.trim();
    data = '';
    if (!t || t === '[DONE]') return;
    try {
      const j = JSON.parse(t);
      if (j && Number(j.id) === Number(id)) out = j;
      else if (!out && !j.id) out = j;
    } catch (e) { }
  };
  raw.split(/\r?\n/).forEach((line) => {
    if (line === '') { flush(); return; }
    if (line.indexOf('data:') === 0) data += line.slice(5).trim();
  });
  flush();
  return out;
}

async function mcpSend(url, customHeaders, payload, opt) {
  opt = opt || {};
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opt.timeout || 30000);
  const headers = Object.assign({}, customHeaders || {});
  headers['content-type'] = 'application/json';
  headers['accept'] = 'application/json, text/event-stream';
  if (opt.session) headers['mcp-session-id'] = opt.session;
  if (opt.protocol) headers['mcp-protocol-version'] = opt.protocol;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: headers,
      body: JSON.stringify(payload),
      redirect: 'follow',
      signal: ctrl.signal
    });
    const text = await res.text();
    const sid = res.headers.get('mcp-session-id') || opt.session || '';
    if (!res.ok) {
      let msg = '';
      try { const j = JSON.parse(text); msg = (j.error && (j.error.message || j.error)) || j.message || ''; } catch (e) { msg = text.slice(0, 120); }
      throw new Error('MCP HTTP ' + res.status + (msg ? ' · ' + String(msg).slice(0, 160) : ''));
    }
    return { msg: mcpParse(text, payload.id), session: sid, text: text };
  } finally {
    clearTimeout(timer);
  }
}

function mcpBadHost(host) {
  const h = String(host || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || /^\.localhost$/.test(h) || h === '::1' || h === '0.0.0.0') return true;
  if (/^127\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h)) return true;
  if (/^172\.(1[6-9]|2[0-9]|3[01])\./.test(h)) return true;
  if (/^169\.254\./.test(h) || /^100\.(6[4-9]|[7-9][0-9]|1[0-1][0-9]|12[0-7])\./.test(h)) return true;
  return false;
}

async function handleMcp(request, env) {
  if (request.method === 'OPTIONS') return preflight();
  if (request.method !== 'POST') return json(405, { error: 'method_not_allowed' });
  let body = {};
  try { body = await request.json(); } catch (e) { return json(400, { error: 'bad_json' }); }
  const rawUrl = String(body.url || '').trim();
  if (!/^https?:\/\//i.test(rawUrl)) return json(400, { error: 'bad_url', message: '地址要以 http:// 或 https:// 开头' });
  let target;
  try {
    const u = new URL(rawUrl);
    if (mcpBadHost(u.hostname)) return json(400, { error: 'bad_url', message: '这个地址是内网或本机，Worker 够不到' });
    target = u.toString();
  } catch (e) { return json(400, { error: 'bad_url' }); }
  const custom = (body.headers && typeof body.headers === 'object' && !Array.isArray(body.headers)) ? body.headers : {};
  const cleanHeaders = {};
  Object.keys(custom).forEach((k) => {
    if (!k || /^(host|content-length|connection)$/i.test(k)) return;
    const v = custom[k];
    if (v == null) return;
    cleanHeaders[String(k)] = String(v).slice(0, 2000);
  });
  const protocol = String(body.protocol || '');
  const session = String(body.session || '');

  const init = async () => {
    const r1 = await mcpSend(target, cleanHeaders, {
      jsonrpc: '2.0', id: 1, method: 'initialize',
      params: {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: { name: 'Miya', version: '1.0.0' }
      }
    }, { timeout: 30000 });
    if (!r1.msg || r1.msg.error) throw new Error((r1.msg && r1.msg.error && (r1.msg.error.message || r1.msg.error)) || 'MCP 没有返回初始化结果');
    const pv = String((r1.msg.result && r1.msg.result.protocolVersion) || '2024-11-05');
    const sid = r1.session || '';
    try {
      await mcpSend(target, cleanHeaders, { jsonrpc: '2.0', method: 'notifications/initialized' }, { session: sid, protocol: pv, timeout: 8000 });
    } catch (e) { /* 有的服务不认这条通知，不挡后面 */ }
    return { session: sid, protocol: pv };
  };

  try {
    if (body.action === 'test') {
      const ctx = await init();
      const tools = [];
      let cursor = '';
      for (let page = 0; page < 8; page++) {
        const r2 = await mcpSend(target, cleanHeaders, {
          jsonrpc: '2.0', id: 2 + page, method: 'tools/list',
          params: cursor ? { cursor: cursor } : {}
        }, { session: ctx.session, protocol: ctx.protocol, timeout: 30000 });
        if (!r2.msg || r2.msg.error) throw new Error((r2.msg && r2.msg.error && (r2.msg.error.message || r2.msg.error)) || 'tools/list 没有返回');
        const res = (r2.msg.result || {});
        ((res.tools) || []).forEach((t) => {
          const name = String(t.name || '').slice(0, 80);
          if (!name) return;
          tools.push({
            name: name,
            description: String(t.description || '').slice(0, 300),
            inputSchema: t.inputSchema || null
          });
        });
        const next = String(res.nextCursor || '');
        if (!next || next === cursor) break;
        cursor = next;
      }
      return json(200, { ok: true, session: ctx.session, protocol: ctx.protocol, tools: tools });
    }

    if (body.action === 'call') {
      const name = String(body.name || '').trim();
      if (!name) return json(400, { error: 'bad_tool', message: '缺工具名' });
      let ctx = { session: session, protocol: protocol };
      if (!ctx.session || !ctx.protocol) ctx = await init();
      const callTool = () => mcpSend(target, cleanHeaders, {
        jsonrpc: '2.0', id: 3, method: 'tools/call',
        params: { name: name, arguments: body.args && typeof body.args === 'object' ? body.args : {} }
      }, { session: ctx.session, protocol: ctx.protocol, timeout: Math.max(15000, Math.min(60000, Number(body.timeout) || 45000)) });
      let r;
      try {
        r = await callTool();
      } catch (e1) {
        /* 会话过期一般是 404：重新握手再跑一次。400 不重试，避免工具被重复执行 */
        if (ctx.session && /MCP HTTP 404/.test(String((e1 && e1.message) || e1))) {
          ctx = await init();
          r = await callTool();
        } else {
          throw e1;
        }
      }
      if (!r.msg || r.msg.error) throw new Error((r.msg && r.msg.error && (r.msg.error.message || r.msg.error)) || 'MCP 没有返回调用结果');
      const result = r.msg.result || {};
      return json(200, { ok: true, session: r.session || ctx.session, protocol: ctx.protocol, result: result });
    }

    return json(400, { error: 'bad_action', message: '只认 test / call' });
  } catch (err) {
    const msg = String((err && err.message) || err).slice(0, 240);
    return json(502, { error: 'mcp_failed', message: msg });
  }
}

async function handleBridge(request, env) {
  if (request.method === 'OPTIONS') return preflight();

  const q = new URL(request.url).searchParams;

  if (!kvReady(env)) {
    return json(503, {
      error: 'kv_unbound',
      message: 'Worker 没绑定 KV：Storage & databases → KV → 绑定到本 Worker，变量名填 MIYA_KV'
    });
  }

  /* ==================== POST ==================== */
  if (request.method === 'POST') {
    let body = {};
    try {
      body = await request.json();
    } catch (err) {
      return json(400, { error: 'bad_json', message: '请求体不是合法 JSON' });
    }

    const token = readBridgeToken(request, body);
    if (!TOKEN_RE.test(token)) {
      return json(401, {
        error: 'bad_token',
        message: '缺令牌，或者令牌格式不对（16~80 位字母数字，走 Authorization: Bearer）'
      });
    }

    const action = String(body.action || 'push');

    /* 存推送订阅 */
    if (action === 'subscribe') {
      const sub = body.subscription;
      if (!sub || !sub.endpoint) {
        return json(400, { error: 'bad_subscription', message: '订阅对象不完整' });
      }
      try {
        await kvPutJSON(env, 'bridge:push:' + token, { subscription: sub, at: Date.now() });
        return json(200, { ok: true });
      } catch (err) {
        return json(502, { error: 'store_write_failed', message: String((err && err.message) || err).slice(0, 200) });
      }
    }

    if (action === 'unsubscribe') {
      await kvDel(env, 'bridge:push:' + token);
      return json(200, { ok: true });
    }

    /* 存角色快照：让服务端在没有小手机时也知道该怎么说话 */
    if (action === 'snapshot') {
      const snap = body.snapshot || {};
      try {
        await kvPutJSON(env, 'bridge:persona:' + token, {
          charId: String(snap.charId || '').slice(0, 60),
          charName: String(snap.charName || '').slice(0, 40),
          persona: String(snap.persona || '').slice(0, 2000),
          at: Date.now()
        });
        return json(200, { ok: true });
      } catch (err) {
        return json(502, { error: 'store_write_failed', message: String((err && err.message) || err).slice(0, 200) });
      }
    }

    if (action === 'pull') {
      const box = await loadInbox(env, token);
      return json(200, {
        ok: true,
        items: box.items.slice(0, 60),
        total: box.items.length,
        wakeAt: box.wakeAt,
        serverTime: Date.now()
      });
    }

    if (action === 'ack') {
      const ids = Array.isArray(body.ids) ? body.ids.map(String) : [];
      const box = await loadInbox(env, token);
      const kill = new Set(ids);
      box.items = box.items.filter((x) => !kill.has(String(x.id)));
      await saveInbox(env, token, box);
      return json(200, { ok: true, total: box.items.length });
    }

    /* 角色要现实里做一件事：存命令，然后推一条通知让主人点 */
    if (action === 'cmd') {
      const tool = String(body.tool || '').slice(0, 40);
      if (!tool) return json(400, { error: 'bad_tool', message: '缺工具名' });
      const id = 'cmd_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const timeout = Math.max(15, Math.min(900, Number(body.timeout) || 60));
      const cmd = {
        id: id,
        tool: tool,
        shortcut: String(body.shortcut || '').slice(0, 80),
        args: body.args && typeof body.args === 'object' ? body.args : {},
        status: 'pending',
        text: '',
        at: Date.now(),
        timeout: timeout
      };
      try {
        await kvPutJSON(env, 'bridge:cmd:' + token + ':' + id, cmd);
      } catch (err) {
        return json(502, { error: 'store_write_failed', message: String((err && err.message) || err).slice(0, 200) });
      }

      let push = false;
      let why = 'no_subscription';
      if (body.nopush) {
        return json(200, { ok: true, id: id, push: false, why: 'nopush', timeout: timeout });
      }
      try {
        const saved = await kvGetJSON(env, 'bridge:push:' + token);
        if (saved && saved.subscription) {
          const r = await sendPush(env, saved.subscription, {
            title: '现实桥 · ' + tool,
            body: '点一下，让 iPhone 运行「' + tool + '」',
            url: './',
            tag: 'bridge-cmd-' + id,
            cmd: id
          });
          push = !!r.ok;
          why = r.ok ? 'ok' : (r.reason || 'push_failed');
        }
      } catch (err) {
        why = 'push_error';
      }

      return json(200, { ok: true, id: id, push: push, why: why, timeout: timeout });
    }

    if (action === 'result') {
      const id = String(body.id || '').slice(0, 40);
      if (!id) return json(400, { error: 'bad_id', message: '缺命令 id' });
      try {
        let text = String(body.text == null ? (body.payload == null ? '' : body.payload) : body.text).slice(0, 3000);
        /* 快捷指令可以把截图 Base64 后放进 image（也认 imageBase64）。
           统一补成 data URL，前端直接能塞进 <img>；不补前缀会当二进制文本显示。 */
        let image = String(body.image || body.imageBase64 || '').trim();
        if (!image && body.payload && typeof body.payload === 'object') {
          image = String(body.payload.image || body.payload.imageBase64 || '').trim();
        }
        if (image) {
          image = image.replace(/\s+/g, '');
          if (!/^data:image\//i.test(image)) image = 'data:image/jpeg;base64,' + image;
          if (image.length > 10000000) {
            return json(413, { error: 'image_too_big', message: '截图太大了，先缩到 900 宽再转 JPEG' });
          }
          if (text === '[object Object]') text = '';
        }
        /* 结果单独一个键：不跟命令记录抢同一个 key，KV 传播乱序也不会把 done 覆盖回 pending */
        await kvPutJSON(env, 'bridge:result:' + token + ':' + id, { id: id, text: text, image: image, at: Date.now() });
        return json(200, { ok: true, id: id, hasImage: !!image });
      } catch (err) {
        return json(502, { error: 'store_write_failed', message: String((err && err.message) || err).slice(0, 200) });
      }
    }

    if (action === 'cmdpoll') {
      const id = String(body.id || '').slice(0, 40);
      if (!id) return json(400, { error: 'bad_id', message: '缺命令 id' });
      try {
        const hit = await kvGetJSON(env, 'bridge:result:' + token + ':' + id);
        if (hit && (hit.text != null || hit.image)) {
          return json(200, {
            ok: true, status: 'done', tool: '', shortcut: '', args: {},
            text: String(hit.text || ''), image: String(hit.image || ''),
            age: Math.round((Date.now() - Number(hit.at || 0)) / 1000), timeout: 60
          });
        }
        const cmd = await kvGetJSON(env, 'bridge:cmd:' + token + ':' + id);
        if (!cmd) return json(200, { ok: true, status: 'pending', text: '' });
        const age = (Date.now() - Number(cmd.at || 0)) / 1000;
        let status = String(cmd.status || 'pending');
        if (status === 'pending' && age > 900) status = 'expired';
        return json(200, {
          ok: true,
          status: status,
          tool: String(cmd.tool || ''),
          shortcut: String(cmd.shortcut || ''),
          args: cmd.args || {},
          text: String(cmd.text || ''),
          age: Math.round(age),
          timeout: Number(cmd.timeout) || 60
        });
      } catch (err) {
        return json(502, { error: 'store_read_failed', message: String((err && err.message) || err).slice(0, 200) });
      }
    }

    if (action === 'clear') {
      await saveInbox(env, token, { items: [], wakeAt: 0 });
      return json(200, { ok: true, total: 0 });
    }

    /* 默认：收一条信号 */
    const rawPayload = body.payload;
    let payloadText = '';
    if (typeof rawPayload === 'string') payloadText = rawPayload;
    else if (rawPayload && typeof rawPayload === 'object') payloadText = JSON.stringify(rawPayload);
    payloadText = payloadText.slice(0, MAX_PAYLOAD);

    const item = {
      id: makeEventId(),
      type: String(body.type || 'signal').slice(0, 40),
      payload: payloadText,
      at: Date.now()
    };

    const box = await loadInbox(env, token);
    box.items.push(item);
    await saveInbox(env, token, box);
    return json(200, { ok: true, id: item.id, total: box.items.length });
  }

  /* ==================== GET ==================== */
  if (request.method === 'GET') {
    const token = readBridgeToken(request, null);
    if (!TOKEN_RE.test(token)) return plain(401, 'bad token');

    const action = String(q.get('action') || 'wake');
    if (action !== 'wake') return plain(404, 'unknown action');

    const box = await loadInbox(env, token);
    box.wakeAt = Date.now();
    await saveInbox(env, token, box);

    /* 有新订阅就顺手生成一句推回去 */
    let pushed = false;
    let reply = '';

    try {
      const saved = await kvGetJSON(env, 'bridge:push:' + token);
      const snap = await kvGetJSON(env, 'bridge:persona:' + token);

      if (saved && saved.subscription) {
        const last = box.items.length ? box.items[box.items.length - 1] : null;
        const eventText = last ? String(last.payload || '') : '';

        reply = await composeReply(env, snap || {}, eventText);

        if (reply) {
          const r = await sendPush(env, saved.subscription, {
            title: (snap && snap.charName) || '小手机',
            body: reply,
            url: './',
            tag: 'miya-bridge'
          });
          pushed = !!r.ok;
        }
      }
    } catch (err) {
      /* 推送失败不影响 wake 本身 */
    }

    if (reply) return plain(200, reply);
    return plain(200, 'ok ' + box.items.length + (pushed ? ' pushed' : ''));
  }

  return json(405, { error: 'method_not_allowed', message: '只接受 GET / POST' });
}

/* ======================= 入口 ======================= */


/* ======================= D1 同步：原话 / 联系人 / 记忆 =======================
   前端还是纯静态页面，这里只决定「东西存哪儿」。表结构照 MIRROW 的分层：
     messages      原话，一条一行（聊天记录满了也不怕）
     contacts      联系人资料 + 最后一条摘要
     memory_units  日结出来的 daily / core / openLoops
     events        事件盒（一天的原话归成几件事，暂只建表）
   所有写接口都是 upsert，按 updated_at 比新旧，谁新谁赢；删除只打标记。

   需要两个绑定（缺一个就返回 503 not_configured，不会 500）：
     D1   变量名 DB        （Storage & databases → D1 → 绑定到 Worker）
     变量 SYNC_KEY         （请求头 x-miya-key 必须与它一致）
*/

const SYNC_PUSH_MAX = 300;   /* 单次最多推 300 条 */
const SYNC_PULL_MAX = 500;   /* 单次最多拉 500 条 */

function syncGuard(request, env) {
  if (!env || !env.DB || typeof env.DB.prepare !== 'function') {
    return json(503, { error: 'not_configured', message: 'Worker 还没绑定 D1，变量名要用 DB' });
  }
  if (!env.SYNC_KEY) {
    return json(503, { error: 'not_configured', message: 'Worker 变量里还没配 SYNC_KEY' });
  }
  /* 正常走请求头；?key= 只为「在浏览器里点开就能看」的自检，日志里会留痕，验完可以不用 */
  let got = request.headers.get('x-miya-key') || '';
  if (!got) {
    try { got = new URL(request.url).searchParams.get('key') || ''; } catch (e) { got = ''; }
  }
  if (got !== String(env.SYNC_KEY)) return json(401, { error: 'unauthorized' });
  return null;
}

function sstr(v, max) {
  const s = v == null ? '' : String(v);
  return max && s.length > max ? s.slice(0, max) : s;
}
function snum(v, def) {
  /* 注意 null / '' 不能当 0：url 里没带 limit 时会被算成 limit=1 */
  if (v === null || v === undefined || v === '') return def;
  const n = Number(v);
  return Number.isFinite(n) ? n : def;
}
function sjson(v, def) {
  if (v == null) return def;
  if (typeof v === 'string') return v;
  try { return JSON.stringify(v); } catch (e) { return def; }
}
function sflag(v) { return v ? 1 : 0; }

/* ---------- 写：三种实体共用一套 upsert 骨架 ---------- */

const SQL_CONTACT = `INSERT INTO contacts (id,name,note,avatar,persona,personality,meta,updated_at,deleted)
VALUES (?,?,?,?,?,?,?,?,?)
ON CONFLICT(id) DO UPDATE SET
  name=excluded.name, note=excluded.note, avatar=excluded.avatar,
  persona=excluded.persona, personality=excluded.personality, meta=excluded.meta,
  updated_at=excluded.updated_at, deleted=excluded.deleted
WHERE excluded.updated_at >= contacts.updated_at`;

const SQL_MSG = `INSERT INTO messages (id,contact_id,role,type,body,ts,updated_at,deleted)
VALUES (?,?,?,?,?,?,?,?)
ON CONFLICT(id) DO UPDATE SET
  contact_id=excluded.contact_id, role=excluded.role, type=excluded.type,
  body=excluded.body, ts=excluded.ts, updated_at=excluded.updated_at, deleted=excluded.deleted
WHERE excluded.updated_at >= messages.updated_at`;

const SQL_MEM = `INSERT INTO memory_units (id,contact_id,kind,day,text,key,importance,expires_at,links,source,diary_id,created_at,updated_at,last_seen,seen,deleted)
VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
ON CONFLICT(id) DO UPDATE SET
  contact_id=excluded.contact_id, kind=excluded.kind, day=excluded.day, text=excluded.text,
  key=excluded.key, importance=excluded.importance, expires_at=excluded.expires_at,
  links=excluded.links, source=excluded.source, diary_id=excluded.diary_id,
  created_at=excluded.created_at, updated_at=excluded.updated_at,
  last_seen=excluded.last_seen, seen=excluded.seen, deleted=excluded.deleted
WHERE excluded.updated_at >= memory_units.updated_at`;

const SQL_EVENT = `INSERT INTO events (id,contact_id,day,title,summary,refs,created_at,updated_at,deleted)
VALUES (?,?,?,?,?,?,?,?,?)
ON CONFLICT(id) DO UPDATE SET
  contact_id=excluded.contact_id, day=excluded.day, title=excluded.title,
  summary=excluded.summary, refs=excluded.refs, created_at=excluded.created_at,
  updated_at=excluded.updated_at, deleted=excluded.deleted
WHERE excluded.updated_at >= events.updated_at`;

const SQL_KV = `INSERT INTO kv (key,value,updated_at,deleted)
VALUES (?,?,?,?)
ON CONFLICT(key) DO UPDATE SET
  value=excluded.value, updated_at=excluded.updated_at, deleted=excluded.deleted
WHERE excluded.updated_at >= kv.updated_at`;

function contactStmt(db, c) {
  if (!c || !c.id) return null;
  return db.prepare(SQL_CONTACT).bind(
    sstr(c.id, 80), sstr(c.name, 120), sstr(c.note, 120), sstr(c.avatar, 400),
    sstr(c.persona, 20000), sstr(c.personality, 20000), sjson(c.meta, '{}'),
    snum(c.updatedAt, Date.now()), sflag(c.deleted)
  );
}
function msgStmt(db, m) {
  if (!m || !m.id || !m.contactId) return null;
  return db.prepare(SQL_MSG).bind(
    sstr(m.id, 80), sstr(m.contactId, 80), sstr(m.role, 16), sstr(m.type, 24),
    sstr(m.body, 40000), snum(m.ts, Date.now()), snum(m.updatedAt, Date.now()), sflag(m.deleted)
  );
}
function memStmt(db, u) {
  if (!u || !u.id || !u.contactId) return null;
  return db.prepare(SQL_MEM).bind(
    sstr(u.id, 80), sstr(u.contactId, 80), sstr(u.kind, 24), sstr(u.day, 24),
    sstr(u.text, 8000), sstr(u.key, 400), snum(u.importance, 0), snum(u.expiresAt, 0),
    sjson(u.links, '[]'), sstr(u.source, 60), sstr(u.diaryId, 80),
    snum(u.createdAt, 0), snum(u.updatedAt, Date.now()),
    snum(u.lastSeen, 0), sflag(u.seen), sflag(u.deleted)
  );
}
function eventStmt(db, e) {
  if (!e || !e.id || !e.contactId) return null;
  return db.prepare(SQL_EVENT).bind(
    sstr(e.id, 80), sstr(e.contactId, 80), sstr(e.day, 24), sstr(e.title, 200),
    sstr(e.summary, 8000), sjson(e.refs, '[]'), snum(e.createdAt, 0),
    snum(e.updatedAt, Date.now()), sflag(e.deleted)
  );
}

function kvStmt(db, k) {
  if (!k || !k.key) return null;
  return db.prepare(SQL_KV).bind(
    sstr(k.key, 80), sstr(k.value, 80000), snum(k.updatedAt, Date.now()), sflag(k.deleted)
  );
}

/* ---------- 读：统一转成前端字段 ---------- */

function contactOut(r) {
  return { id: r.id, name: r.name, note: r.note, avatar: r.avatar, persona: r.persona,
    personality: r.personality, meta: r.meta, updatedAt: r.updated_at, deleted: r.deleted };
}
function msgOut(r) {
  return { id: r.id, contactId: r.contact_id, role: r.role, type: r.type, body: r.body,
    ts: r.ts, updatedAt: r.updated_at, deleted: r.deleted };
}
function memOut(r) {
  return { id: r.id, contactId: r.contact_id, kind: r.kind, day: r.day, text: r.text,
    key: r.key, importance: r.importance, expiresAt: r.expires_at, links: r.links,
    source: r.source, diaryId: r.diary_id, createdAt: r.created_at, updatedAt: r.updated_at,
    lastSeen: r.last_seen, seen: !!r.seen, deleted: r.deleted };
}
function kvOut(r) {
  let value = r.value;
  try { value = JSON.parse(r.value || 'null'); } catch (e) { value = r.value; }
  return { key: r.key, value: value, updatedAt: r.updated_at, deleted: r.deleted };
}

async function syncPush(request, env, kind, mapFn, sqlName) {
  let body = null;
  try { body = await request.json(); } catch (e) { body = null; }
  const list = body && Array.isArray(body[sqlName]) ? body[sqlName] : null;
  if (!list) return json(400, { error: 'bad_request', message: '要传 {' + sqlName + ': [...]}' });
  if (list.length > SYNC_PUSH_MAX) {
    return json(413, { error: 'too_many', message: '一次最多 ' + SYNC_PUSH_MAX + ' 条，请分批发' });
  }
  const stmts = [];
  for (const item of list) {
    const st = mapFn(env.DB, item);
    if (st) stmts.push(st);
  }
  if (stmts.length) await env.DB.batch(stmts);
  return json(200, { ok: true, accepted: stmts.length, skipped: list.length - stmts.length });
}

async function syncPull(env, url, table, outFn, whereExtra) {
  const since = snum(url.searchParams.get('since'), 0);
  const limit = Math.min(SYNC_PULL_MAX, Math.max(1, snum(url.searchParams.get('limit'), 200)));
  let sql = 'SELECT * FROM ' + table + ' WHERE updated_at > ?';
  const args = [since];
  const contact = url.searchParams.get('contact');
  if (contact) { sql += ' AND contact_id = ?'; args.push(contact); }
  if (whereExtra) { sql += ' AND ' + whereExtra; }
  sql += ' ORDER BY updated_at ASC LIMIT ?';
  args.push(limit);
  const stmt = env.DB.prepare(sql);
  const rs = await stmt.bind.apply(stmt, args).all();
  const rows = (rs && rs.results) || [];
  return json(200, {
    ok: true,
    items: rows.map(outFn),
    next: rows.length ? rows[rows.length - 1].updated_at : since,
    more: rows.length >= limit
  });
}

async function handleSync(request, env, path) {
  if (request.method === 'OPTIONS') return preflight();
  const denied = syncGuard(request, env);
  if (denied) return denied;
  const url = new URL(request.url);
  const sub = path.replace(/^\/api\/d1\/?/, '');
  try {
    if (!sub || sub === 'health' || sub === 'stats') {
      const t = await env.DB.prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
      ).all();
      const tables = ((t && t.results) || []).map((r) => r.name);
      const counts = {};
      for (const name of ['contacts', 'messages', 'memory_units', 'events', 'kv']) {
        if (tables.indexOf(name) < 0) continue;
        const c = await env.DB.prepare('SELECT COUNT(*) AS n FROM ' + name).first();
        counts[name] = (c && c.n) || 0;
      }
      return json(200, { ok: true, tables: tables, counts: counts });
    }
    if (sub === 'contacts') {
      if (request.method === 'GET') return await syncPull(env, url, 'contacts', contactOut);
      return await syncPush(request, env, 'contacts', contactStmt, 'contacts');
    }
    if (sub === 'messages') {
      if (request.method === 'GET') {
        /* 翻历史：带 before（ts 小于它），按 ts 倒序取一页，前端自己翻正 */
        const before = url.searchParams.get('before');
        const contact = url.searchParams.get('contact');
        if (before && contact) {
          const limit = Math.min(SYNC_PULL_MAX, Math.max(1, snum(url.searchParams.get('limit'), 100)));
          const rs = await env.DB.prepare(
            'SELECT * FROM messages WHERE contact_id = ? AND ts < ? ORDER BY ts DESC LIMIT ?'
          ).bind(contact, snum(before, Date.now()), limit).all();
          const rows = ((rs && rs.results) || []).reverse();
          return json(200, { ok: true, items: rows.map(msgOut), next: rows.length ? rows[0].ts : snum(before, 0), more: rows.length >= limit });
        }
        return await syncPull(env, url, 'messages', msgOut);
      }
      return await syncPush(request, env, 'messages', msgStmt, 'messages');
    }
    if (sub === 'memory') {
      if (request.method === 'GET') return await syncPull(env, url, 'memory_units', memOut);
      return await syncPush(request, env, 'memory', memStmt, 'units');
    }
    if (sub === 'events') {
      if (request.method === 'GET') return await syncPull(env, url, 'events', (r) => ({
        id: r.id, contactId: r.contact_id, day: r.day, title: r.title, summary: r.summary,
        refs: r.refs, createdAt: r.created_at, updatedAt: r.updated_at, deleted: r.deleted
      }));
      return await syncPush(request, env, 'events', eventStmt, 'events');
    }
    if (sub === 'kv') {
      if (request.method === 'GET') return await syncPull(env, url, 'kv', kvOut);
      return await syncPush(request, env, 'kv', kvStmt, 'kv');
    }
  } catch (e) {
    return json(500, { error: 'sync_failed', message: sstr(e && e.message || e, 240) });
  }
  return json(404, { error: 'not_found', message: '不认识的同步接口：' + sub });
}

export default {
  async fetch(request, env) {
    const raw = new URL(request.url).pathname.replace(/\/+$/, '') || '/';
    /* 前端用的是 Netlify 的 /.netlify/functions/x，这里也认 /netlify/functions/x。
       两种写法都进同一个处理函数，前端一行不用改。 */
    const path = raw.replace(/^\/\.netlify\//, '/netlify/');

    if (path === '/netlify/functions/chat') return handleChat(request, env);
    if (path === '/netlify/functions/weather') return handleWeather(request, env);
    if (path === '/netlify/functions/music') return handleMusic(request, env);
    if (path === '/netlify/functions/bridge') return handleBridge(request, env);
    if (path === '/netlify/functions/mcp') return handleMcp(request, env);

    /* 同步接口：聊天原话 / 联系人 / 记忆单元 / 事件盒 */
    if (path === '/api/d1' || path.indexOf('/api/d1/') === 0) return handleSync(request, env, path);

    /* 其余交给静态资源；没有绑定时退一个 404 */
    if (env && env.ASSETS) return env.ASSETS.fetch(request);
    return new Response('Not Found', { status: 404 });
  }
};