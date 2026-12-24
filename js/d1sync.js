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
 * 本批只接 contacts / messages；memory_units / events 仍走原有 IndexedDB。
 * ========================================================================= */
(function () {
  'use strict';

  var Miya = window.Miya;
  if (!Miya) return;

  var DB_NAME = 'miya_d1_v1';
  var DB_VER = 1;
  var CONTACTS = 'contacts';
  var DMETA = 'dmeta';
  var LOCAL_KEY = 'chat.contacts.v5';
  var BASE = '/api/d1';
  var PUSH_MAX = 300;

  var dbp = null;
  var contactsCache = [];
  var listeners = [];
  var flushing = false;
  var queue = { contacts: {}, messages: {} };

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
      if (!CONTACT_OWN[k]) meta[k] = c[k];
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

  function messageId(contactId, m, index) {
    if (m && m.id) return String(m.id);
    var seed = String(contactId) + '|' + (m.ts || 0) + '|' + index + '|' + (m.text || m.type || '');
    return 'm_' + hashCode(seed) + '_' + (m.ts || Date.now());
  }

  function toMessage(contactId, m, index) {
    if (!m) return null;
    var role = m.from === 'me' ? 'user' : 'assistant';
    return {
      id: messageId(contactId, m, index),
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
        (c.messages || []).forEach(function (m, mi) { if (m && !m.id) m.id = messageId(c.id, m, mi); });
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

  function queueAll() {
    contactsCache.forEach(function (c) {
      if (!c.id) return;
      queue.contacts[String(c.id)] = toContact(c);
      (c.messages || []).forEach(function (m, i) {
        var mq = toMessage(c.id, m, i);
        if (mq) queue.messages[mq.id] = mq;
      });
    });
    state.pending = Object.keys(queue.contacts).length + Object.keys(queue.messages).length;
    scheduleFlush();
  }

  function enqueueFromSave(list) {
    contactsCache = Array.isArray(list) ? list : [];
    contactsCache.forEach(function (c) {
      if (!c.id) return;
      queue.contacts[String(c.id)] = toContact(c);
      (c.messages || []).forEach(function (m, i) {
        var mq = toMessage(c.id, m, i);
        if (mq) queue.messages[mq.id] = mq;
      });
    });
    state.pending = Object.keys(queue.contacts).length + Object.keys(queue.messages).length;
    scheduleFlush();
  }

  function batch(arr, n) {
    var out = [];
    for (var i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
    return out;
  }

  function postKind(bucket, payload) {
    var kind = bucket === 'contacts' ? 'contacts' : 'messages';
    var chunks = batch(payload, PUSH_MAX);
    return chunks.reduce(function (chain, chunk) {
      return chain.then(function () {
        return api('POST', kind, { [bucket]: chunk }).then(function () {
          chunk.forEach(function (item) { delete queue[bucket][item.id]; });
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
    if (!contacts.length && !messages.length) return;
    flushing = true;
    Promise.resolve()
      .then(function () { if (contacts.length) return postKind('contacts', contacts); })
      .then(function () { if (messages.length) return postKind('messages', messages); })
      .then(function () {
        state.online = true;
        state.lastError = '';
      })
      .catch(function (e) {
        state.online = false;
        state.lastError = String((e && e.message) || e);
      })
      .then(function () {
        flushing = false;
        state.pending = Object.keys(queue.contacts).length + Object.keys(queue.messages).length;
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
        });
        if (res.next) state.lastSync = Number(res.next);
      });
    }).then(function () {
      return api('GET', 'messages?since=' + state.lastSync);
    }).then(function (res) {
      (res.items || []).forEach(function (row) {
        var m = restoreMessage(row);
        var c = contactsCache.find(function (x) { return x.id === row.contactId; });
        if (!c) return;
        c.messages = c.messages || [];
        var i = c.messages.findIndex(function (x) { return x.id === m.id; });
        if (i >= 0) c.messages[i] = m; else c.messages.push(m);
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

  /* ---------------- 事件 ---------------- */

  function notify() { listeners.forEach(function (fn) { try { fn(state); } catch (e) {} }); }

  /* ---------------- 对外接口 ---------------- */

  Miya.D1Sync = {
    init: function () {
      return loadLocal()
        .then(migrateLegacy)
        .then(function () { return pullSince(); })
        .then(function () { state.ready = true; notify(); })
        .catch(function () { state.ready = true; notify(); });
    },
    ready: function () { return state.ready; },
    getContacts: function () { return contactsCache; },
    /* 统一读取：缓存非空用缓存；缓存空（初始化未完成/迁移未就绪）再回退 localStorage，避免把联系人读没 */
    readContacts: function () {
      if (state.ready) {
        var c = getContacts();
        if (Array.isArray(c) && c.length) return c;
      }
      try { return Miya.store.get(LOCAL_KEY, []) || []; } catch (e) { return []; }
    },
    saveContacts: function (list) {
      persistContacts();
      enqueueFromSave(list);
    },
    clearMessages: function () {
      contactsCache.forEach(function (c) { if (c) c.messages = []; });
      persistContacts();
      enqueueFromSave(contactsCache);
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
