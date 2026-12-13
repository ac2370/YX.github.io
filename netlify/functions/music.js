/**
 * netlify/functions/music.js
 * ---------------------------------------------------------
 * 网易云音乐代理：让「AI 小手机」直接读你自己的网易云账号，而不是让用户
 * 去找一个 NeteaseCloudMusicApi 实例来填。
 *
 *   1) 扫码登录：action=qr 拿 unikey → 手机网易云 App 扫 → action=qrcheck 轮询
 *      803 时把 MUSIC_U 存进 Netlify Blobs，之后所有请求都带这个 Cookie
 *   2) 也可以手动贴 Cookie（action=cookie），PC 网页版 F12 复制即可
 *   3) 只有第一个带 key 的请求能成为 owner，后续必须同一个 key，防止别人蹭你的账号
 *
 * 用法：GET /.netlify/functions/music?action=xxx[&...]
 *      请求头 x-miya-key: <前端生成并保存的 32 位 hex>
 *
 * 数据：Netlify Blobs 仓库「miya-music」，键 owner / cookie / uid
 */

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type, x-miya-key',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'
};

const API = 'https://music.163.com';
const STORE = 'miya-music';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';
const KEY_RE = /^[A-Za-z0-9_-]{16,80}$/;

function json(statusCode, payload) {
  return {
    statusCode: statusCode,
    headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, CORS),
    body: JSON.stringify(payload)
  };
}

function getStore() {
  const { getStore: create } = require('@netlify/blobs');
  return create({ name: STORE, consistency: 'strong' });
}

function readKey(event) {
  const h = event.headers || {};
  let k = h['x-miya-key'] || h['X-Miya-Key'] || '';
  if (!k && event.queryStringParameters) k = event.queryStringParameters.k || '';
  return String(k || '').trim();
}

/* 一次网易云请求：统一带 UA / Referer，并把 Set-Cookie 抓出来 */
async function nc(path, cookie, opts) {
  const init = {
    method: (opts && opts.method) || 'GET',
    headers: {
      'User-Agent': UA,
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

  const res = await fetch(API + path, init);
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch (e) {
    data = { code: res.status, raw: String(text || '').slice(0, 300) };
  }
  const cookies = typeof res.headers.getSetCookie === 'function'
    ? res.headers.getSetCookie()
    : [];
  return { data: data, cookies: cookies, status: res.status };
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
  s.split(';').forEach(function (part) {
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

function hasLogin(raw) {
  return /MUSIC_U=[^;\s]{8,}/.test(String(raw || ''));
}

async function whoami(cookie) {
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

exports.handler = async function (event) {
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: CORS, body: '' };
  }

  const q = event.queryStringParameters || {};
  const action = String(q.action || 'status');

  let body = {};
  if (event.body) {
    try { body = JSON.parse(event.body); } catch (e) { body = {}; }
  }

  const key = readKey(event);
  const store = getStore();

  /* ---- 归属校验：第一个带 key 的请求当 owner ---- */
  let owner = '';
  try { owner = (await store.get('owner')) || ''; } catch (e) { owner = ''; }
  if (!owner) {
    if (!key || !KEY_RE.test(key)) return json(401, { error: 'need_key' });
    await store.set('owner', key);
    owner = key;
  }
  if (key !== owner) return json(403, { error: 'bad_key' });

  let cookie = '';
  try { cookie = (await store.get('cookie')) || ''; } catch (e) { cookie = ''; }

  try {
    /* ---------------- 登录状态 ---------------- */
    if (action === 'status') {
      if (!hasLogin(cookie)) return json(200, { loggedIn: false, need: 'login' });
      const me = await whoami(cookie);
      if (!me) {
        await store.delete('cookie').catch(function () {});
        return json(200, { loggedIn: false, need: 'login', note: 'cookie 失效了' });
      }
      await store.set('uid', String(me.uid)).catch(function () {});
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
      let svg = '';
      try {
        const QR = require('qrcode');
        svg = await QR.toString(target, {
          type: 'svg',
          margin: 0,
          width: 200,
          errorCorrectionLevel: 'M',
          color: { dark: '#1c1c1e', light: '#0000' }
        });
      } catch (e) {
        svg = '';
      }
      return json(200, { key: d.unikey, url: target, svg: svg });
    }

    if (action === 'qrcheck') {
      const k = String(q.key || '');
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
        await store.set('cookie', next);
        const me = await whoami(next);
        if (me) await store.set('uid', String(me.uid)).catch(function () {});
        return json(200, { code: 803, loggedIn: !!me, me: me });
      }

      return json(200, { code: code });   /* 800 过期 / 801 等待扫 / 802 已扫待确认 */
    }

    /* ---------------- 手动贴 Cookie ---------------- */
    if (action === 'cookie') {
      const raw = cleanCookie(body.cookie || q.cookie || '');
      if (!hasLogin(raw)) return json(400, { error: 'bad_cookie', note: '里面没有 MUSIC_U' });
      const me = await whoami(raw);
      if (!me) return json(400, { error: 'cookie_invalid', note: '这个 Cookie 不认，可能过期了' });
      await store.set('cookie', raw);
      await store.set('uid', String(me.uid)).catch(function () {});
      return json(200, { loggedIn: true, me: me });
    }

    if (action === 'logout') {
      await store.delete('cookie').catch(function () {});
      await store.delete('uid').catch(function () {});
      return json(200, { loggedIn: false });
    }

    /* ---------------- 以下都要登录 ---------------- */
    if (!hasLogin(cookie)) return json(401, { error: 'not_logged_in' });

    if (action === 'playlists') {
      let uid = '';
      try { uid = (await store.get('uid')) || ''; } catch (e) { uid = ''; }
      if (!uid) {
        const me = await whoami(cookie);
        if (!me) return json(401, { error: 'not_logged_in' });
        uid = String(me.uid);
        await store.set('uid', uid).catch(function () {});
      }
      const r = await nc('/api/user/playlist?uid=' + encodeURIComponent(uid) + '&limit=200&offset=0', cookie);
      const d = r.data || {};
      if (d.code !== 200) return json(502, { error: 'playlist_fail', detail: d });
      const list = (d.playlist || []).map(function (p) {
        return {
          id: p.id,
          name: p.name || '未命名歌单',
          coverUrl: p.coverImgUrl || '',
          count: p.trackCount || 0
        };
      });
      return json(200, { list: list, uid: uid });
    }

    if (action === 'playlist') {
      const id = String(q.id || '');
      if (!id) return json(400, { error: 'no_id' });
      const r = await nc('/api/v6/playlist/detail?id=' + encodeURIComponent(id) + '&n=1000&s=8', cookie);
      const d = r.data || {};
      if (d.code !== 200 || !d.playlist) return json(502, { error: 'detail_fail', detail: d });
      const p = d.playlist;
      const tracks = (p.tracks || []).map(function (s) {
        const ar = (s.ar || s.artists || []).map(function (a) { return a.name; }).filter(Boolean).join(' / ');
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
      });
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
      const id = String(q.id || '').replace(/^nc_/, '');
      if (!id) return json(400, { error: 'no_id' });
      const ids = encodeURIComponent('[' + id + ']');
      const r = await nc('/api/song/enhance/player/url?ids=' + ids + '&br=320000', cookie);
      const d = r.data || {};
      const one = (d.data || [])[0] || null;
      if (d.code !== 200) {
        return json(502, { error: 'url_fail', code: d.code, msg: d.msg || d.message || '' });
      }
      if (!one) return json(200, { url: '', reason: '这首没返回数据' });
      const url = String(one.url || '').replace(/^http:\/\//, 'https://');
      return json(200, {
        url: url,
        br: one.br || 0,
        size: one.size || 0,
        fee: one.fee,
        reason: url ? '' : '这首拿不到地址（版权或会员限制）'
      });
    }

    if (action === 'lyric') {
      const id = String(q.id || '').replace(/^nc_/, '');
      if (!id) return json(400, { error: 'no_id' });
      const r = await nc('/api/song/lyric?id=' + encodeURIComponent(id) + '&lv=-1&kv=-1&tv=-1', cookie);
      const d = r.data || {};
      return json(200, { lyric: (d.lrc && d.lrc.lyric) || '' });
    }

    if (action === 'search') {
      const w = String(q.q || '').trim();
      if (!w) return json(200, { songs: [] });
      const r = await nc(
        '/api/search/get/web?s=' + encodeURIComponent(w) + '&type=1&limit=24&offset=0',
        cookie
      );
      const d = r.data || {};
      const songs = (d.result && d.result.songs) || [];
      return json(200, {
        songs: songs.map(function (s) {
          const ar = (s.ar || s.artists || []).map(function (a) { return a.name; }).filter(Boolean).join(' / ');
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
        })
      });
    }

    return json(400, { error: 'unknown_action', action: action });
  } catch (err) {
    return json(500, { error: 'proxy_error', message: String((err && err.message) || err) });
  }
};
