/**
 * worker.js — Cloudflare Workers 兼容层
 * ---------------------------------------------------------
 * 让原来跑在 Netlify Functions 的两个接口，在 Cloudflare 上用同一个路径继续工作，
 * 前端 JS 一行都不用改：
 *
 *   POST /netlify/functions/chat        对话 / 拉模型 / 测连通
 *   GET  /netlify/functions/weather     和风天气代理
 *
 * 其余请求原样交给静态资源（env.ASSETS）。
 *
 * Worker 变量（Workers & Pages → 设定 → 变量和机密）：
 *   AI_BASE_URL    例：https://ark.cn-beijing.volces.com/api/v3
 *   AI_API_KEY     服务商给的 key（建议设成 Secret）
 *   AI_MODEL       模型名 / 接入点 ID
 *   QWEATHER_KEY   和风天气的 Key（可选，前端也会把它带上来）
 *   QWEATHER_HOST  新版专属 Host（可选，默认 devapi.qweather.com）
 */

/* ======================= 公共 ======================= */

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'
};

function json(status, payload) {
  return new Response(JSON.stringify(payload), {
    status: status,
    headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, CORS)
  });
}

function preflight() {
  return new Response(null, { status: 204, headers: CORS });
}

/* ======================= 对话 ======================= */

const MAX_TURNS = 40;
const MAX_CHARS = 6000;
const CHAT_TIMEOUT_MS = 24000;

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

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), CHAT_TIMEOUT_MS);

  let res;
  let data = null;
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
      : (typeof data === 'string' ? data : '');
    return json(502, {
      error: 'upstream_error',
      status: res.status,
      message: String(detail).slice(0, 300)
    });
  }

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

/* ======================= 入口 ======================= */

export default {
  async fetch(request, env) {
    const raw = new URL(request.url).pathname.replace(/\/+$/, '') || '/';
    /* 前端用的是 Netlify 的 /.netlify/functions/x，这里也认 /netlify/functions/x。
       两种写法都进同一个处理函数，前端一行不用改。 */
    const path = raw.replace(/^\/\.netlify\//, '/netlify/');

    if (path === '/netlify/functions/chat') return handleChat(request, env);
    if (path === '/netlify/functions/weather') return handleWeather(request, env);

    /* 其余交给静态资源；没有绑定时退一个 404 */
    if (env && env.ASSETS) return env.ASSETS.fetch(request);
    return new Response('Not Found', { status: 404 });
  }
};