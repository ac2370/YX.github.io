/* =========================================================================
 * js/d1sync.js — 聊天联系人 / 消息上云（D1）同步层
 * ---------------------------------------------------------
 * 职责：
 *   · 本地 IndexedDB 作为离线缓存，结构与 localStorage 时代的联系人一致；
 *   · 后台把联系人 / 消息增量同步到 Worker 的 D1（/api/d1/*）；
 *   · 离线时先落本地队列，联网后补推；推送失败不丢数据；
 *   · 首次打开把旧 localStorage（miya.chat.contacts.v5）迁移到 IDB + D1。
 *
 * 对外只暴露 Miya.D1Sync，不碰 UI。
 * 本批接 contacts / messages / memory_units；events 行为日志仍走原有 localStorage。
 * 记忆单元的 vec / vecModel 向量不上云，换机后由 memory.js 的 vectorize 重算。
 * ========================================================================= */
(function () {
  'use strict';

  var Miya = window.Miya;
  if (!Miya) return;

  var DB_NAME = 'miya_d1_v1';
  var DB_VER = 2;
  var CONTACTS = 'contacts';
  var UNITS = 'units';
  var KV = 'kv';
  var DMETA = 'dmeta';
  var LOCAL_KEY = 'chat.contacts.v5';
  var BASE = '/api/d1';
  var PUSH_MAX = 300;

  /* 上云的配置键白名单；口令、第三方密钥、壁纸、模型接入配置不上云 */
  var KV_KEYS = { identity: 1, settings: 1, cfg: 1 };
  /* 单个配置值 JSON 序列化后的长度上限（头像等大图超出则不推，留本机） */
  var KV_MAX_BYTES = 60000;

  var dbp = null;
  var contactsCache = [];
  var unitsCache = [];
  var kvCache = {};
  var applying = false;
  var listeners = [];
  var flushing = false;
  var queue = { contacts: {}, messages: {}, units: {}, kv: {} };

  /* 已成功推送的快照：id → 上行记录。入队时据此 diff 出新增 / 改动 / 删除，避免历史整批重推 */
  var pushedContacts = {};
  var pushedMessages = {};
  var PUSHED_KEY = 'pushed_v1';

  var state = {
    ready: false,
    hasKey: false,
    online: false,
    lastSync: 0,
    pending: 0,
    migrated: false,
    lastError: ''
  };

  /* ---------------- 本地 IndexedDB ---------------- */

  function openDB() {
    if (dbp) return dbp;
  dbp = new Promise(function (resolve, reject) {
      if (!window.indexedDB) { reject(new Error('no_indexeddb')); return; }
      var req = indexedDB.open(DB_NAME, DB_VER);
      req.onupgradeneeded = function (e) {
        var db = e.target.result;
        if (!db.objectStoreNames.contains(CONTACTS)) {
          db.createObjectStore(CONTACTS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(UNITS)) {
          db.createObjectStore(UNITS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(KV)) {
          db.createObjectStore(KV, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(DMETA)) {
          db.createObjectStore(DMETA, { keyPath: 'key' });
        }
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error('d1_db_open_failed')); };
    });
    return dbp;
  }

  function withStore(name, mode, fn) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(name, mode);
        var store = tx.objectStore(name);
        var req;
        try { req = fn(store); } catch (e) { reject(e); return; }
        tx.oncomplete = function () { resolve(req && req.result); };
        tx.onerror = function () { reject(tx.error || new Error('d1_tx_failed')); };
        tx.onabort = function () { reject(tx.error || new Error('d1_tx_aborted')); };
      });
    });
  }

  function metaGet(key) {
    return withStore(DMETA, 'readonly', function (s) { return s.get(key); })
      .then(function (rec) { return rec ? rec.value : null; })
      .catch(function () { return null; });
  }

  function metaSet(key, value) {
    return withStore(DMETA, 'readwrite', function (s) {
      return s.put({ key: key, value: value });
    }).catch(function () {});
  }

  function loadPushed() {
    return metaGet(PUSHED_KEY).then(function (rec) {
      if (rec && rec.contacts) pushedContacts = rec.contacts;
      if (rec && rec.messages) pushedMessages = rec.messages;
    }).catch(function () {});
  }

  function savePushed() {
    return metaSet(PUSHED_KEY, { contacts: pushedContacts, messages: pushedMessages });
  }

  /* ---------------- 口令 / 请求 ---------------- */

  function syncKey() {
    return String((Miya.store && Miya.store.get('cfg.syncKey', '')) || '').trim();
  }

  function api(method, sub, body) {
    var key = syncKey();
    if (!key) return Promise.reject(new Error('no_key'));
    var headers = { 'Content-Type': 'application/json', 'x-miya-key': key };
    var opts = { method: method, headers: headers, credentials: 'same-origin' };
    if (body !== undefined) opts.body = JSON.stringify(body);
    return fetch(BASE + '/' + sub, opts).then(function (res) {
      if (!res.ok) throw new Error('sync_http_' + res.status);
      return res.json();
    });
  }

  /* ---------------- 字段映射 ---------------- */

  /* 联系人里属于 D1 表结构的字段，其余全部进 meta 保留 */
  var CONTACT_OWN = { id: 1, name: 1, note: 1, avatar: 1, persona: 1, personality: 1, meta: 1, updatedAt: 1, deleted: 1 };

  function toContact(c) {
    if (!c || !c.id) return null;
    var meta = {};
    Object.keys(c).forEach(function (k) {
      if (!CONTACT_OWN[k] && k !== 'messages' && k !== 'moments') meta[k] = c[k];
    });
    return {
      id: String(c.id),
      name: c.name || '',
      note: c.note || '',
      avatar: c.avatar || '',
      persona: c.persona || '',
      personality: c.personality || '',
      meta: meta,
      updatedAt: Number(c.updatedAt || c.createdAt || Date.now()),
      deleted: c.deleted ? 1 : 0
    };
  }

  /* 联系人摘要：messages/moments 单独 diff，不参与联系人比对 */
  function contactSig(cq) {
    var meta = Object.assign({}, cq.meta || {});
    delete meta.messages; delete meta.moments;
    return [cq.name, cq.note, cq.avatar, cq.persona, cq.personality,
      JSON.stringify(meta), cq.deleted].join('|');
  }

  /* 快照消息行还原成消息对象后算指纹 */
  function msgSig(row) {
    return msgFingerprint(restoreMessage(row));
  }

  function restoreContact(row) {
    var meta = {};
    try { meta = (typeof row.meta === 'string' ? JSON.parse(row.meta || '{}') : (row.meta || {})) || {}; } catch (e) { meta = {}; }
    var c = Object.assign({}, meta, {
      id: row.id,
      name: row.name || '',
      note: row.note || '',
      avatar: row.avatar || '',
      persona: row.persona || '',
      personality: row.personality || '',
      updatedAt: Number(row.updatedAt || 0),
      deleted: row.deleted || 0
    });
    /* 消息在 messages 拉取时按 contactId 归并回来 */
    if (!Array.isArray(c.messages)) c.messages = [];
    if (!Array.isArray(c.moments)) c.moments = [];
    return c;
  }

  function hashCode(str) {
    var h = 0;
    for (var i = 0; i < str.length; i++) { h = (h * 31 + str.charCodeAt(i)) | 0; }
    return (h >>> 0).toString(36);
  }

  /* 消息正文内容：按类型取真正承载内容的字段，避免把样式/状态字段算进指纹 */
  function msgContent(m) {
    if (!m) return '';
    return [
      m.text || '',
      m.img || '', m.imgId || '',
      m.audioId || '', m.audio || '',
      m.amount != null ? m.amount : '', m.note || '',
      m.place || '', m.addr || '',
      m.stickerId || '', m.name || '', m.pack || '', m.meaning || '',
      m.quote || ''
    ].join('|');
  }

  /* 稳定指纹：不含数组下标，保证同一条消息在本地 / 云端往返后指纹一致 */
  function msgFingerprint(m) {
    var from = (m.from === 'me' || m.from === 'user') ? 'me' : 'them';
    var type = m.type || 'text';
    var ts = Number(m.ts || 0);
    return from + '|' + type + '|' + ts + '|' + msgContent(m);
  }

  function messageId(contactId, m) {
    if (m && m.id) return String(m.id);
    var seed = String(contactId) + '|' + msgFingerprint(m);
    return 'm_' + hashCode(seed) + '_' + (Number(m.ts || 0) || Date.now());
  }

  function toMessage(contactId, m) {
    if (!m) return null;
    var role = m.from === 'me' ? 'user' : 'assistant';
    var id = messageId(contactId, m);
    /* 固化到本地消息对象：后续入队复用同一 id，不再随数组下标漂移 */
    m.id = id;
    return {
      id: id,
      contactId: String(contactId),
      role: role,
      type: m.type || 'text',
      body: JSON.stringify(m),
      ts: Number(m.ts || Date.now()),
      updatedAt: Number(m.updatedAt || m.ts || Date.now()),
      deleted: m.deleted ? 1 : 0
    };
  }

  function restoreMessage(row) {
    var m = {};
    try { m = JSON.parse(row.body || '{}') || {}; } catch (e) { m = {}; }
    m.id = row.id;
    m.from = row.role === 'user' ? 'me' : 'them';
    m.type = row.type || m.type || 'text';
    m.ts = Number(row.ts || 0);
    return m;
  }

  /* ---------------- 记忆单元（memory_units） ----------------
     只上云结构化字段；vec / vecModel 向量不上传，换机后由 memory.js 的 vectorize 重算。 */

  function parseLinks(v) {
    if (Array.isArray(v)) return v;
    try { var a = JSON.parse(v || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }

  function toUnit(u) {
    if (!u || !u.id || !u.contactId) return null;
    return {
      id: String(u.id),
      contactId: String(u.contactId),
      kind: u.kind || '',
      day: u.day || '',
      text: u.text || '',
      key: u.key || '',
      importance: Number(u.importance || 0),
      expiresAt: Number(u.expiresAt || 0),
      links: Array.isArray(u.links) ? u.links : [],
      source: u.source || '',
      diaryId: u.diaryId || '',
      createdAt: Number(u.createdAt || 0),
      updatedAt: Number(u.updatedAt || Date.now()),
      lastSeen: Number(u.lastSeen || 0),
      seen: u.seen ? 1 : 0,
      deleted: u.deleted ? 1 : 0
    };
  }

  function restoreUnit(row) {
    return {
      id: row.id,
      contactId: row.contactId,
      kind: row.kind || '',
      day: row.day || '',
      text: row.text || '',
      key: row.key || '',
      importance: Number(row.importance || 0),
      expiresAt: Number(row.expiresAt || 0),
      links: parseLinks(row.links),
      source: row.source || '',
      diaryId: row.diaryId || '',
      createdAt: Number(row.createdAt || 0),
      updatedAt: Number(row.updatedAt || 0),
      lastSeen: Number(row.lastSeen || 0),
      seen: !!row.seen,
      deleted: row.deleted || 0
    };
  }

  /* ---------------- 本地缓存持久化 ---------------- */

  function persistContacts() {
    var rows = contactsCache.map(function (c) { return { id: String(c.id), contact: c, updatedAt: Number(c.updatedAt || Date.now()) }; });
    return withStore(CONTACTS, 'readwrite', function (s) {
      rows.forEach(function (r) { s.put(r); });
      return null;
    }).catch(function () {});
  }

  function loadLocal() {
    return withStore(CONTACTS, 'readonly', function (s) { return s.getAll(); })
      .then(function (rows) {
        contactsCache = (rows || []).map(function (r) { return r.contact; }).filter(Boolean);
      })
      .catch(function () { contactsCache = []; });
  }

  /* 启动清理：按指纹去掉此前漂移产生的存量重复副本，并给旧消息补上稳定 id */
  function dedupeLocal() {
    contactsCache.forEach(function (c) {
      if (!c || !Array.isArray(c.messages)) return;
      var seen = {};
      var kept = [];
      c.messages.forEach(function (m) {
        if (!m) return;
        var fp = msgFingerprint(m);
        if (seen[fp]) {
          var prev = kept[seen[fp] - 1];
          if (prev && !prev.id && m.id) prev.id = m.id;
          return;
        }
        seen[fp] = kept.length + 1;
        if (!m.id) m.id = messageId(c.id, m);
        kept.push(m);
      });
      c.messages = kept;
    });
  }

  function persistUnits() {
    var rows = unitsCache.map(function (u) { return { id: String(u.id), unit: u, updatedAt: Number(u.updatedAt || Date.now()) }; });
    return withStore(UNITS, 'readwrite', function (s) {
      rows.forEach(function (r) { s.put(r); });
      return null;
    }).catch(function () {});
  }

  function loadUnits() {
    return withStore(UNITS, 'readonly', function (s) { return s.getAll(); })
      .then(function (rows) {
        unitsCache = (rows || []).map(function (r) { return r.unit; }).filter(Boolean);
      })
      .catch(function () { unitsCache = []; });
  }

  /* ---------------- 配置（kv）：身份 / 设置 / 天气城市 ---------------- */

  function toKv(key, value) {
    var payload = JSON.stringify(value == null ? null : value);
    if (!KV_KEYS[key] || payload.length > KV_MAX_BYTES) return null;
    return { key: String(key), value: payload, updatedAt: Date.now(), deleted: 0 };
  }

  function restoreKv(row) {
    var value = row.value;
    try { value = JSON.parse(row.value == null ? 'null' : row.value); } catch (e) { value = row.value; }
    return { key: row.key, value: value, updatedAt: Number(row.updatedAt || 0), deleted: row.deleted || 0 };
  }

  function persistKv() {
    var rows = Object.keys(kvCache).map(function (k) { return kvCache[k]; });
    return withStore(KV, 'readwrite', function (s) {
      rows.forEach(function (r) { if (r) s.put(r); });
      return null;
    }).catch(function () {});
  }

  function loadKv() {
    return withStore(KV, 'readonly', function (s) { return s.getAll(); })
      .then(function (rows) {
        kvCache = {};
        (rows || []).forEach(function (r) { if (r && r.key) kvCache[r.key] = r; });
      })
      .catch(function () { kvCache = {}; });
  }

  /* ---------------- 首次迁移旧 localStorage ---------------- */

  function migrateLegacy() {
    return metaGet('migrated').then(function (done) {
      if (done) return;
      var legacy = [];
      try { legacy = (Miya.store && Miya.store.get(LOCAL_KEY, [])) || []; } catch (e) { legacy = []; }
      if (!legacy.length) { metaSet('migrated', 1); return; }
      if (!contactsCache.length) contactsCache = legacy.map(function (c) { return Object.assign({}, c); });
      contactsCache.forEach(function (c, i) {
        if (!c.id) c.id = 'c_' + hashCode(String(c.name || '') + '|' + i) + '_' + Date.now();
        (c.messages || []).forEach(function (m) { if (m && !m.id) m.id = messageId(c.id, m); });
      });
      return persistContacts().then(function () {
        queueAll();
        /* IDB 已落一份后清掉 localStorage 大包；D1 推送在后台队列里继续补 */
        try { Miya.store.del(LOCAL_KEY); } catch (e) {}
        return metaSet('migrated', 1);
      });
    });
  }

  /* ---------------- 队列 / 推送 ---------------- */

  /* 首次迁移：无快照，整包入队推一次 */
  function queueAll() {
    contactsCache.forEach(function (c) {
      if (!c.id) return;
      queue.contacts[String(c.id)] = toContact(c);
      (c.messages || []).forEach(function (m) {
        var mq = toMessage(c.id, m);
        if (mq) queue.messages[mq.id] = mq;
      });
    });
    state.pending = Object.keys(queue.contacts).length + Object.keys(queue.messages).length;
    scheduleFlush();
  }

  /* 增量 diff：只把新增 / 改动 / 删除的条目放进队列 */
  function enqueueDiff(list) {
    contactsCache = Array.isArray(list) ? list : [];
    var localMsgIds = {};
    contactsCache.forEach(function (c) {
      if (!c.id) return;
      var cq = toContact(c);
      var prevC = pushedContacts[c.id];
      if (!prevC || contactSig(prevC) !== contactSig(cq)) {
        queue.contacts[c.id] = cq;
      }
      (c.messages || []).forEach(function (m) {
        if (!m) return;
        var prev = pushedMessages[m.id];
        if (prev && msgSig(prev) === msgFingerprint(m)) return;
        var mq = toMessage(c.id, m);
        if (mq) { queue.messages[mq.id] = mq; localMsgIds[mq.id] = true; }
      });
    });

    /* 快照有、本地已删 → 联系人标记删除 */
    Object.keys(pushedContacts).forEach(function (cid) {
      var still = contactsCache.some(function (x) { return x.id === cid; });
      if (!still) {
        var oldC = pushedContacts[cid];
        queue.contacts[cid] = Object.assign({}, oldC, { deleted: 1, updatedAt: Date.now() });
      }
    });
    /* 快照有、本地已删 → 消息标记删除（消息 id 含 contactId 种子，全局稳定） */
    contactsCache.forEach(function (c) {
      (c.messages || []).forEach(function (m) { if (m && m.id) localMsgIds[m.id] = true; });
    });
    Object.keys(pushedMessages).forEach(function (mid) {
      if (localMsgIds[mid]) return;
      var oldM = pushedMessages[mid];
      queue.messages[mid] = Object.assign({}, oldM, { deleted: 1, updatedAt: Date.now() });
    });

    state.pending = Object.keys(queue.contacts).length + Object.keys(queue.messages).length;
    scheduleFlush();
  }

  function enqueueUnits(list) {
    (Array.isArray(list) ? list : []).forEach(function (u) {
      var q = toUnit(u);
      if (q) queue.units[q.id] = q;
    });
    state.pending = Object.keys(queue.contacts).length + Object.keys(queue.messages).length + Object.keys(queue.units).length;
    scheduleFlush();
  }

  function enqueueKv(list) {
    (Array.isArray(list) ? list : []).forEach(function (k) {
      if (k && k.key) queue.kv[k.key] = k;
    });
    state.pending = Object.keys(queue.contacts).length + Object.keys(queue.messages).length +
      Object.keys(queue.units).length + Object.keys(queue.kv).length;
    scheduleFlush();
  }

  function batch(arr, n) {
    var out = [];
    for (var i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
    return out;
  }

  var POST_PATH = { contacts: 'contacts', messages: 'messages', units: 'memory', kv: 'kv' };

  function postKind(bucket, payload) {
    var chunks = batch(payload, PUSH_MAX);
    return chunks.reduce(function (chain, chunk) {
      return chain.then(function () {
        return api('POST', POST_PATH[bucket], { [bucket]: chunk }).then(function () {
          chunk.forEach(function (item) {
            delete queue[bucket][item.id || item.key];
            /* 推送成功才回写快照；删除条目从快照剔除，避免下次反推误删 */
            if (bucket === 'contacts') {
              if (item.deleted) delete pushedContacts[item.id]; else pushedContacts[item.id] = item;
            } else if (bucket === 'messages') {
              if (item.deleted) delete pushedMessages[item.id]; else pushedMessages[item.id] = item;
            }
          });
        });
      });
    }, Promise.resolve());
  }

  function flush() {
    if (flushing) return;
    state.hasKey = !!syncKey();
    if (!state.hasKey) return;
    var contacts = Object.keys(queue.contacts).map(function (k) { return queue.contacts[k]; });
    var messages = Object.keys(queue.messages).map(function (k) { return queue.messages[k]; });
    var units = Object.keys(queue.units).map(function (k) { return queue.units[k]; });
    var kv = Object.keys(queue.kv).map(function (k) { return queue.kv[k]; });
    if (!contacts.length && !messages.length && !units.length && !kv.length) return;
    flushing = true;
    Promise.resolve()
      .then(function () { if (contacts.length) return postKind('contacts', contacts); })
      .then(function () { if (messages.length) return postKind('messages', messages); })
      .then(function () { if (units.length) return postKind('units', units); })
      .then(function () { if (kv.length) return postKind('kv', kv); })
      .then(function () {
        state.online = true;
        state.lastError = '';
        return savePushed();
      })
      .catch(function (e) {
        state.online = false;
        state.lastError = String((e && e.message) || e);
      })
      .then(function () {
        flushing = false;
        state.pending = Object.keys(queue.contacts).length + Object.keys(queue.messages).length + Object.keys(queue.units).length + Object.keys(queue.kv).length;
        notify();
      });
  }

  var flushTimer = null;
  function scheduleFlush() {
    notify();
    if (flushTimer) return;
    flushTimer = setTimeout(function () {
      flushTimer = null;
      flush();
    }, 600);
  }

  /* ---------------- 拉取（增量） ---------------- */

  function pullSince() {
    return metaGet('lastSync').then(function (last) {
      state.lastSync = Number(last || 0);
      var since = state.lastSync;
      return api('GET', 'contacts?since=' + since).then(function (res) {
        (res.items || []).forEach(function (row) {
          if (row.deleted) {
            /* 云端已删：从本地缓存与快照剔除，避免复活或下次 diff 又反推删除 */
            delete pushedContacts[row.id];
            contactsCache = contactsCache.filter(function (x) { return x.id !== row.id; });
            return;
          }
          var mine = restoreContact(row);
          var idx = contactsCache.findIndex(function (x) { return x.id === mine.id; });
          var old = idx >= 0 ? contactsCache[idx] : null;
          if (old) {
            mine.messages = old.messages || [];
            mine.moments = old.moments || [];
            contactsCache[idx] = mine;
          } else {
            contactsCache.push(mine);
          }
          /* 云端为权威：回填即并入快照，避免下次本地 diff 误判为改动 / 删除 */
          pushedContacts[mine.id] = toContact(mine);
        });
        if (res.next) state.lastSync = Number(res.next);
      });
    }).then(function () {
      return api('GET', 'messages?since=' + state.lastSync);
    }).then(function (res) {
      (res.items || []).forEach(function (row) {
        if (row.deleted) {
          /* 云端已删：从本地缓存与快照剔除，避免复活或下次 diff 又反推删除 */
          delete pushedMessages[row.id];
          var dc = contactsCache.find(function (x) { return x.id === row.contactId; });
          if (dc && Array.isArray(dc.messages)) dc.messages = dc.messages.filter(function (x) { return x.id !== row.id; });
          return;
        }
        var m = restoreMessage(row);
        var c = contactsCache.find(function (x) { return x.id === row.contactId; });
        if (!c) return;
        c.messages = c.messages || [];
        var i = c.messages.findIndex(function (x) { return x.id === m.id; });
        if (i < 0) {
          /* id 对不上（老消息 / 下标漂移）：再按内容指纹兜底，避免同一条被追加成副本 */
          var fp = msgFingerprint(m);
          i = c.messages.findIndex(function (x) { return msgFingerprint(x) === fp; });
        }
        if (i >= 0) c.messages[i] = m; else c.messages.push(m);
        var mq0 = toMessage(row.contactId, m);
        if (mq0) pushedMessages[m.id] = mq0;
      });
      if (res.next) state.lastSync = Number(res.next);
      return persistContacts();
    }).then(function () {
      return metaSet('lastSync', state.lastSync);
    }).catch(function (e) {
      state.online = false;
      state.lastError = String((e && e.message) || e);
    });
  }

  function pullUnits() {
    return metaGet('lastSyncUnits').then(function (last) {
      var since = Number(last || 0);
      return api('GET', 'memory?since=' + since).then(function (res) {
        (res.items || []).forEach(function (row) {
          var u = restoreUnit(row);
          var idx = unitsCache.findIndex(function (x) { return x.id === u.id; });
          if (idx >= 0) unitsCache[idx] = u; else unitsCache.push(u);
        });
        if (res.next) return metaSet('lastSyncUnits', Number(res.next));
      });
    }).catch(function (e) {
      state.online = false;
      if (!state.lastError) state.lastError = String((e && e.message) || e);
    });
  }

  function seedMemoryStore() {
    try {
      if (Miya.MemoryStore && typeof Miya.MemoryStore.seed === 'function') {
        Miya.MemoryStore.seed(unitsCache);
      }
    } catch (e) {}
  }

  /* ---------------- 配置（kv）拉取与回填 ---------------- */

  function pullKv() {
    return metaGet('lastSyncKv').then(function (last) {
      var since = Number(last || 0);
      return api('GET', 'kv?since=' + since).then(function (res) {
        (res.items || []).forEach(function (row) {
          var k = restoreKv(row);
          kvCache[k.key] = k;
        });
        if (res.next) return metaSet('lastSyncKv', Number(res.next));
      });
    }).catch(function (e) {
      state.online = false;
      if (!state.lastError) state.lastError = String((e && e.message) || e);
    });
  }

  function applyIdentityCloud(v) {
    if (!v || typeof v !== 'object') return;
    applying = true;
    try {
      Miya.store.set('user.identity.v1', v);
      window.dispatchEvent(new CustomEvent('user-identity-updated', { detail: v }));
    } finally { applying = false; }
  }

  function applySettingsCloud(v) {
    if (!v || typeof v !== 'object' || !Miya.settings) return;
    applying = true;
    try {
      Object.keys(v).forEach(function (k) {
        if (k === 'wall' || k === 'syncKey' || k === 'weatherKey') return;
        Miya.settings[k] = v[k];
      });
      if (typeof Miya.saveSettings === 'function') Miya.saveSettings();
      if (v.theme && window.MiyaTheme && typeof MiyaTheme.setMode === 'function' && v.theme !== MiyaTheme.mode()) {
        MiyaTheme.setMode(v.theme);
      }
    } finally { applying = false; }
  }

  function applyCfgCloud(v) {
    if (!v || typeof v !== 'object') return;
    applying = true;
    try {
      ['city', 'weatherHost'].forEach(function (k) {
        var val = v[k] == null ? '' : String(v[k]);
        if (val) Miya.store.set('cfg.' + k, val); else Miya.store.del('cfg.' + k);
      });
    } finally { applying = false; }
  }

  function applyKvToLocal() {
    Object.keys(kvCache).forEach(function (key) {
      var v = kvCache[key].value;
      try {
        if (key === 'identity') applyIdentityCloud(v);
        else if (key === 'settings') applySettingsCloud(v);
        else if (key === 'cfg') applyCfgCloud(v);
      } catch (e) {}
    });
  }

  /* ---------------- 事件 ---------------- */

  function notify() { listeners.forEach(function (fn) { try { fn(state); } catch (e) {} }); }

  /* ---------------- 对外接口 ---------------- */

  Miya.D1Sync = {
    init: function () {
      return loadLocal()
        .then(loadUnits)
        .then(loadKv)
        .then(loadPushed)
        .then(function () { dedupeLocal(); })
        .then(migrateLegacy)
        .then(function () { return pullSince(); })
        .then(function () { return pullUnits(); })
        .then(function () { return pullKv(); })
        .then(function () { seedMemoryStore(); applyKvToLocal(); state.ready = true; notify(); })
        .catch(function () { state.ready = true; notify(); });
    },
    ready: function () { return state.ready; },
    getContacts: function () { return contactsCache; },
    /* 统一读取：缓存非空用缓存；缓存空（初始化未完成/迁移未就绪）再回退 localStorage，避免把联系人读没 */
    readContacts: function () {
      if (state.ready) {
        var c = contactsCache;
        if (Array.isArray(c) && c.length) return c;
      }
      try { return Miya.store.get(LOCAL_KEY, []) || []; } catch (e) { return []; }
    },
    saveContacts: function (list) {
      persistContacts();
      enqueueDiff(list);
    },
    getUnits: function () { return unitsCache; },
    saveUnits: function (list) {
      (Array.isArray(list) ? list : []).forEach(function (u) {
        if (!u || !u.id) return;
        var i = unitsCache.findIndex(function (x) { return x.id === u.id; });
        if (i >= 0) unitsCache[i] = u; else unitsCache.push(u);
      });
      persistUnits();
      enqueueUnits(list);
    },
    getKv: function () { return kvCache; },
    saveKv: function (key, value) {
      if (!KV_KEYS[key]) return;
      var rec = toKv(key, value);
      if (!rec) return;
      kvCache[key] = rec;
      persistKv();
      if (!applying) enqueueKv([rec]);
    },
    clearMessages: function () {
      contactsCache.forEach(function (c) { if (c) c.messages = []; });
      persistContacts();
      enqueueDiff(contactsCache);
    },
    status: function () { return Object.assign({}, state, { hasKey: !!syncKey() }); },
    on: function (fn) { if (typeof fn === 'function') listeners.push(fn); },
    flush: flush,
  key: syncKey
  };

  /* 启动即初始化；失败不影响本地原有流程 */
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { Miya.D1Sync.init(); });
  } else {
    Miya.D1Sync.init();
  }
})();
