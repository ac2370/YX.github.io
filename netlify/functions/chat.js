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
const TIMEOUT_MS = 24000;

function json(statusCode, payload) {
  return {
    statusCode: statusCode,
    headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, CORS),
    body: JSON.stringify(payload)
  };
}

/* 入参清洗：裁轮数、裁单条长度、裁总长度，防止把上下文撑爆 */
function cleanMessages(list) {
  const out = [];
  list.slice(-MAX_TURNS).forEach((m) => {
    if (!m || typeof m !== 'object') return;
    const role = m.role === 'assistant' || m.role === 'system' ? m.role : 'user';
    const content = (typeof m.content === 'string' ? m.content : '').slice(0, 2000).trim();
    if (!content) return;
    out.push({ role: role, content: content });
  });

  let total = 0;
  const kept = [];
  for (let i = out.length - 1; i >= 0; i--) {
    total += out[i].content.length;
    if (total > MAX_CHARS) break;
    kept.unshift(out[i]);
  }
  return kept;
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
    mode: api.custom ? 'custom' : 'live',
    model: api.model
  });
};
