/**
 * netlify/functions/bridge.js
 * ---------------------------------------------------------
 * iOS 现实桥中继。iPhone 上没有原生壳，只能靠「快捷指令」主动推、主动拉。
 *
 *   入站：POST { type, payload } + Authorization: Bearer <bridge_token>
 *   出站：GET  ?action=wake&token=...  标记一次唤醒，顺便用云端快照生成一句，
 *         再通过 Web Push 推回 iPhone（没配订阅时就只返回文本）
 *
 * 环境变量（Netlify → Site configuration → Environment variables）：
 *   VAPID_PUBLIC / VAPID_PRIVATE / VAPID_SUBJECT   Web Push 用的密钥对
 *   AI_BASE_URL / AI_API_KEY / AI_MODEL            生成回话用的接口（可复用 chat 那套）
 *
 * 数据落在 Netlify Blobs，一个令牌一份信箱。
 */

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'
};

const MAX_EVENTS = 120;
const MAX_PAYLOAD = 4000;
const TOKEN_RE = /^[A-Za-z0-9_-]{16,80}$/;
const GEN_TIMEOUT = 14000;

function json(statusCode, payload) {
  return {
    statusCode: statusCode,
    headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, CORS),
    body: JSON.stringify(payload)
  };
}

function plain(statusCode, body) {
  return {
    statusCode: statusCode,
    headers: Object.assign({ 'Content-Type': 'text/plain; charset=utf-8' }, CORS),
    body: body
  };
}

function getStore() {
  const { getStore: create } = require('@netlify/blobs');
  return create({ name: 'reality-bridge', consistency: 'strong' });
}

function readToken(event, body) {
  const h = event.headers || {};
  const auth = h.authorization || h.Authorization || '';
  let t = '';
  if (/^Bearer\s+/i.test(String(auth))) t = String(auth).replace(/^Bearer\s+/i, '').trim();
  if (!t && body && body.token) t = String(body.token);
  if (!t && event.queryStringParameters && event.queryStringParameters.token) {
    t = String(event.queryStringParameters.token);
  }
  return t.trim();
}

function makeId() {
  return 'ev_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

async function loadInbox(store, token) {
  const d = await store.get('inbox/' + token, { type: 'json' });
  if (d && Array.isArray(d.items)) {
    return { items: d.items, wakeAt: Number(d.wakeAt) || 0 };
  }
  return { items: [], wakeAt: 0 };
}

async function saveInbox(store, token, data) {
  await store.setJSON('inbox/' + token, {
    items: data.items.slice(-MAX_EVENTS),
    wakeAt: Number(data.wakeAt) || 0,
    updatedAt: Date.now()
  });
}

/* ---------- 生成一句：用前端同步上来的角色快照 ---------- */
async function composeReply(snapshot, eventText) {
  const base = String(process.env.AI_BASE_URL || '').replace(/\/+$/, '');
  const key = String(process.env.AI_API_KEY || '');
  const model = String(process.env.AI_MODEL || '');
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
  const timer = setTimeout(function () { ctrl.abort(); }, GEN_TIMEOUT);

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
    const data = await res.json().catch(function () { return null; });
    const c = data && data.choices && data.choices[0];
    const text = c && c.message ? String(c.message.content || '') : '';
    return text.replace(/^["“”']|["“”']$/g, '').trim().slice(0, 200);
  } catch (err) {
    clearTimeout(timer);
    return '';
  }
}

/* ---------- 推一条通知 ---------- */
async function sendPush(subscription, payload) {
  const pub = String(process.env.VAPID_PUBLIC || '');
  const priv = String(process.env.VAPID_PRIVATE || '');
  const subject = String(process.env.VAPID_SUBJECT || 'mailto:hello@example.com');
  if (!pub || !priv) return { ok: false, reason: 'no_vapid' };

  let webpush;
  try {
    webpush = require('web-push');
  } catch (err) {
    return { ok: false, reason: 'no_lib' };
  }

  webpush.setVapidDetails(subject, pub, priv);

  try {
    await webpush.sendNotification(subscription, JSON.stringify(payload));
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: String(err && err.statusCode || err && err.message || err).slice(0, 80) };
  }
}

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: CORS, body: '' };
  }

  const q = event.queryStringParameters || {};
  let store;
  try {
    store = getStore();
  } catch (err) {
    return json(503, {
      error: 'store_unavailable',
      message: '这台的 Netlify 还没开 Blobs，重新部署一次站点再试'
    });
  }

  /* ==================== POST ==================== */
  if (event.httpMethod === 'POST') {
    let body = {};
    try {
      body = JSON.parse(event.body || '{}');
    } catch (err) {
      return json(400, { error: 'bad_json', message: '请求体不是合法 JSON' });
    }

    const token = readToken(event, body);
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
        await store.setJSON('push/' + token, { subscription: sub, at: Date.now() });
        return json(200, { ok: true });
      } catch (err) {
        return json(502, { error: 'store_write_failed', message: String(err && err.message || err).slice(0, 200) });
      }
    }

    if (action === 'unsubscribe') {
      try {
        await store.delete('push/' + token);
        return json(200, { ok: true });
      } catch (err) {
        return json(502, { error: 'store_write_failed', message: String(err && err.message || err).slice(0, 200) });
      }
    }

    /* 存角色快照：让服务端在没有小手机时也知道该怎么说话 */
    if (action === 'snapshot') {
      const snap = body.snapshot || {};
      try {
        await store.setJSON('persona/' + token, {
          charId: String(snap.charId || '').slice(0, 60),
          charName: String(snap.charName || '').slice(0, 40),
          persona: String(snap.persona || '').slice(0, 2000),
          at: Date.now()
        });
        return json(200, { ok: true });
      } catch (err) {
        return json(502, { error: 'store_write_failed', message: String(err && err.message || err).slice(0, 200) });
      }
    }

    if (action === 'pull') {
      try {
        const box = await loadInbox(store, token);
        return json(200, {
          ok: true,
          items: box.items.slice(0, 60),
          total: box.items.length,
          wakeAt: box.wakeAt,
          serverTime: Date.now()
        });
      } catch (err) {
        return json(502, { error: 'store_read_failed', message: String(err && err.message || err).slice(0, 200) });
      }
    }

    if (action === 'ack') {
      const ids = Array.isArray(body.ids) ? body.ids.map(String) : [];
      try {
        const box = await loadInbox(store, token);
        const kill = new Set(ids);
        box.items = box.items.filter(function (x) { return !kill.has(String(x.id)); });
        await saveInbox(store, token, box);
        return json(200, { ok: true, total: box.items.length });
      } catch (err) {
        return json(502, { error: 'store_write_failed', message: String(err && err.message || err).slice(0, 200) });
      }
    }

    if (action === 'clear') {
      try {
        await saveInbox(store, token, { items: [], wakeAt: 0 });
        return json(200, { ok: true, total: 0 });
      } catch (err) {
        return json(502, { error: 'store_write_failed', message: String(err && err.message || err).slice(0, 200) });
      }
    }

    /* 默认：收一条信号 */
    const raw = body.payload;
    let payload = '';
    if (typeof raw === 'string') payload = raw;
    else if (raw && typeof raw === 'object') payload = JSON.stringify(raw);
    payload = payload.slice(0, MAX_PAYLOAD);

    const item = {
      id: makeId(),
      type: String(body.type || 'signal').slice(0, 40),
      payload: payload,
      at: Date.now()
    };

    try {
      const box = await loadInbox(store, token);
      box.items.push(item);
      await saveInbox(store, token, box);
      return json(200, { ok: true, id: item.id, total: box.items.length });
    } catch (err) {
      return json(502, { error: 'store_write_failed', message: String(err && err.message || err).slice(0, 200) });
    }
  }

  /* ==================== GET ==================== */
  if (event.httpMethod === 'GET') {
    const token = readToken(event, null);
    if (!TOKEN_RE.test(token)) return plain(401, 'bad token');

    const action = String(q.action || 'wake');

    if (action !== 'wake') return plain(404, 'unknown action');

    let box;
    try {
      box = await loadInbox(store, token);
      box.wakeAt = Date.now();
      await saveInbox(store, token, box);
    } catch (err) {
      return plain(502, 'store failed');
    }

    /* 有新订阅就顺手生成一句推回去 */
    let pushed = false;
    let reply = '';

    try {
      const saved = await store.get('push/' + token, { type: 'json' });
      const snap = await store.get('persona/' + token, { type: 'json' });

      if (saved && saved.subscription) {
        const last = box.items.length ? box.items[box.items.length - 1] : null;
        const eventText = last ? String(last.payload || '') : '';

        reply = await composeReply(snap || {}, eventText);

        if (reply) {
          const r = await sendPush(saved.subscription, {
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
};