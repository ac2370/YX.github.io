/**
 * netlify/functions/chat.js
 * ---------------------------------------------------------
 * AI 中转。默认用服务端环境变量，也可以由前端在「设置 → 对话模型」里
 * 传一套 baseUrl / apiKey / model 覆盖掉（存在浏览器本机，服务端不落盘）。
 *
 * 环境变量（Netlify → Site configuration → Environment variables）：
 *   AI_BASE_URL   例：https://ark.cn-beijing.volces.com/api/v3
 *   AI_API_KEY    服务商给的 key
 *   AI_MODEL      模型名 / 接入点 ID
 *
 * 三个请求动作：
 *   { messages, temperature, maxTokens, api? }  → 对话
 *   { action: 'models', api }                   → 拉模型列表
 *   { action: 'ping', api }                     → 只测连通
 */

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

const MAX_TURNS = 40;
const MAX_CHARS = 6000;
const MAX_SYSTEM_CHARS = 16000;
const TIMEOUT_MS = 24000;

function json(statusCode, payload) {
  return {
    statusCode: statusCode,
    headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, CORS),
    body: JSON.stringify(payload)
  };
}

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
function resolveApi(body) {
  const ov = (body && body.api && typeof body.api === 'object') ? body.api : {};
  const pick = (v, env) => {
    const s = String(v == null ? '' : v).trim();
    return s || String(env || '');
  };
  return {
    base: pick(ov.baseUrl, process.env.AI_BASE_URL).replace(/\/+$/, ''),
    key: pick(ov.apiKey, process.env.AI_API_KEY),
    model: pick(ov.model, process.env.AI_MODEL),
    custom: !!(ov && (ov.baseUrl || ov.apiKey || ov.model))
  };
}

/* 拉模型：GET {base}/models */
async function listModels(base, key) {
  const url = /\/models$/.test(base) ? base : base + '/models';
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);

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
   和对话共用同一套 API 地址 / 密钥，只是模型换成 embedding 模型。
   失败时返回明确错误，前端自动退回词面召回。 */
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
  const timeout = Math.round(Math.min(25000, Math.max(5000, Number(body.timeoutMs) || 18000)));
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

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: CORS, body: '' };
  }
  if (event.httpMethod !== 'POST') {
    return json(405, { error: 'method_not_allowed', message: '只接受 POST' });
  }

  let body = {};
  try {
    body = JSON.parse(event.body || '{}');
  } catch (err) {
    return json(400, { error: 'bad_json', message: '请求体不是合法 JSON' });
  }

  const api = resolveApi(body);

  /* ---- 向量 ---- */
  if (body.action === 'embed') return handleEmbed(body, api);

  /* ---- 拉模型 ---- */
  if (body.action === 'models') {
    if (!api.base || !api.key) {
      return json(200, {
        error: 'not_configured',
        mode: 'unconfigured',
        message: '先填 API 地址和密钥，或者配服务端环境变量'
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
        message: '先填 API 地址和密钥，或者配服务端环境变量'
      });
    }
    const r = await listModels(api.base, api.key);
    if (r.statusCode !== 200) return r;
    const d = JSON.parse(r.body);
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
      message: '还没有可用的接口：去「设置 → 对话模型」填，或者配服务端环境变量'
    });
  }

  const url = /\/chat\/completions$/.test(api.base) ? api.base : api.base + '/chat/completions';

  /* 采样参数由前端「设置 → 对话模型」或「排版」页控制，这里只做取值与夹逼 */
  const clamp = (v, lo, hi, def) => (typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : def);
  const temperature = clamp(body.temperature, 0, 2, 0.9);
  const maxTokens = Math.round(clamp(
    typeof body.maxTokens === 'number' ? body.maxTokens : body.max_tokens,
    80, 2000, 900
  ));

  const payload = {
    model: api.model,
    messages: messages,
    temperature: temperature,
    max_tokens: maxTokens
  };

  /* Netlify 的函数是「跑完一次性返回」，最长也撑不到百来秒；
     超时默认 24 秒，前端传 timeoutMs 就按它的来，但封顶 25 秒。 */
  const chatTimeout = Math.round(clamp(
    typeof body.timeoutMs === 'number' ? body.timeoutMs : body.timeout_ms,
    5000, 25000, TIMEOUT_MS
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
    /* 先读文本再解析：上游报错时经常回 HTML，直接 json() 会把 body 吃掉，
       最后只剩一句「未知」 */
    rawText = await res.text().catch(() => '');
    try { data = rawText ? JSON.parse(rawText) : null; } catch (e) { data = null; }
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
    let detail = '';
    const bodyText = String(rawText || '').trim();
    if (data && data.error) detail = data.error.message || JSON.stringify(data.error);
    else if (bodyText) detail = /^</.test(bodyText) ? '上游返回了 HTML（多半是网关或中转站出错）' : bodyText;
    detail = String(detail || '上游没给原因').replace(/\s+/g, ' ').slice(0, 240);
    return json(502, {
      error: 'upstream_error',
      status: res.status,
      message: 'HTTP ' + res.status + ' · ' + detail
    });
  }

  /* 前端要流式，这个函数没法真流（Netlify 是整段返回）。
     直接回一整段 JSON，前端已经认得这种「不认流式」的回包了。 */

  const choice = data && data.choices && data.choices[0];
  const reply = choice && choice.message ? String(choice.message.content || '') : '';
  if (!reply.trim()) {
    return json(502, { error: 'empty_reply', message: '模型返回了空内容' });
  }

  return json(200, {
    reply: reply.trim(),
    /* 把「为什么停」带回去：length = 撞了 max_tokens 被切断，
       前端（尤其剧场这种长文）可以据此自动续写。 */
    finish: String((choice && choice.finish_reason) || ''),
    mode: api.custom ? 'custom' : 'live',
    model: api.model
  });
};
