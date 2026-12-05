/**
 * netlify/functions/weather.js
 * ---------------------------------------------------------
 * 和风天气代理。前端的第一次尝试是浏览器直连（本地也能用），
 * 如果被跨域拦了，就退回到这里走服务端。
 *
 *   GET /.netlify/functions/weather?c=西安&k=KEY&h=devapi.qweather.com
 *
 * 环境变量（可省，省了前端就必须把 k 传上来）：
 *   QWEATHER_KEY    和风天气的 Key
 *   QWEATHER_HOST   新版专属 Host；旧版不用设，默认 devapi.qweather.com
 *
 * 返回干净的 JSON，前端自己映射图标：
 *   { ok:true, name:'西安', now:{...}, daily:[{fxDate,tempMax,tempMin,textDay,iconDay}] }
 *   { ok:false, error:'nokey' | 'city 404' | '401' | 'network' }
 */

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Allow-Methods': 'GET, OPTIONS'
};

const TIMEOUT_MS = 8000;

function json(code, payload) {
  return {
    statusCode: code,
    headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, CORS),
    body: JSON.stringify(payload)
  };
}

async function getJSON(url) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(url, { signal: ac.signal, headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error(String(r.status));
    return await r.json();
  } finally {
    clearTimeout(t);
  }
}

function bareHost(v) {
  return String(v || '')
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '')
    .trim();
}

/* 只允许和风自己的域名，别让这个函数变成随便发请求的中转 */
const HOST_OK = /^[a-z0-9.-]+\.(qweather\.com|qweatherapi\.com)$/i;

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: CORS, body: '' };

  const q = event.queryStringParameters || {};
  const key = String(q.k || process.env.QWEATHER_KEY || '').trim();
  const asked = bareHost(q.h || process.env.QWEATHER_HOST || 'devapi.qweather.com');
  const host = HOST_OK.test(asked) ? asked : 'devapi.qweather.com';
  const city = String(q.c || '西安').trim();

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
};