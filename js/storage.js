/* =========================================================================
 * js/storage.js — 记忆库（IndexedDB）
 * ---------------------------------------------------------
 * localStorage 只放设置和很小的缓存；每天的 daily / core / openLoop 记忆
 * 放在这里。一条记忆一条记录，不再整包 JSON 反复读写。
 *
 * 对外只暴露 Miya.MemoryStore，不碰 UI。
 * ========================================================================= */
(function () {
  'use strict';

  var Miya = window.Miya;
  if (!Miya) return;

  var DB_NAME = 'miya_memory_v1';
  var DB_VER = 1;
  var UNIT = 'units';
  var META = 'meta';
  var dbp = null;
  var memoryCache = null;

  function openDB() {
    if (dbp) return dbp;
    dbp = new Promise(function (resolve, reject) {
      if (!window.indexedDB) {
        reject(new Error('no_indexeddb'));
        return;
      }
      var req = indexedDB.open(DB_NAME, DB_VER);
      req.onupgradeneeded = function (e) {
        var db = e.target.result;
        if (!db.objectStoreNames.contains(UNIT)) {
          var s = db.createObjectStore(UNIT, { keyPath: 'id' });
          s.createIndex('contactId', 'contactId', { unique: false });
          s.createIndex('kind', 'kind', { unique: false });
          s.createIndex('day', 'day', { unique: false });
          s.createIndex('contactDay', ['contactId', 'day'], { unique: false });
          s.createIndex('contactKind', ['contactId', 'kind'], { unique: false });
        }
        if (!db.objectStoreNames.contains(META)) {
          db.createObjectStore(META, { keyPath: 'key' });
        }
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error('memory_db_open_failed')); };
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
        tx.onerror = function () { reject(tx.error || new Error('memory_db_tx_failed')); };
        tx.onabort = function () { reject(tx.error || new Error('memory_db_tx_aborted')); };
      });
    });
  }

  function allUnits() {
    return withStore(UNIT, 'readonly', function (s) { return s.getAll(); })
      .then(function (list) {
        memoryCache = list || [];
        return memoryCache;
      });
  }

  function list(contactId, opts) {
    opts = opts || {};
    var p = memoryCache ? Promise.resolve(memoryCache) : allUnits();
    return p.then(function (all) {
      var out = (all || []).filter(function (u) {
        if (!u || !u.id) return false;
        if (contactId && u.contactId !== contactId) return false;
        if (opts.kind && u.kind !== opts.kind) return false;
        if (opts.kinds && opts.kinds.indexOf(u.kind) < 0) return false;
        if (opts.day && u.day !== opts.day) return false;
        if (opts.fromDay && String(u.day || '') < opts.fromDay) return false;
        return true;
      });
      out.sort(function (a, b) {
        if (a.kind === 'core' && b.kind !== 'core') return -1;
        if (b.kind === 'core' && a.kind !== 'core') return 1;
        return (b.day || '').localeCompare(a.day || '') || (b.updatedAt || 0) - (a.updatedAt || 0);
      });
      if (opts.limit) out = out.slice(0, opts.limit);
      return out;
    });
  }

  function put(unit) {
    if (!unit || !unit.id) return Promise.reject(new Error('memory_unit_id_required'));
    return withStore(UNIT, 'readwrite', function (s) { return s.put(unit); })
      .then(function () {
        if (memoryCache) {
          var hit = false;
          for (var i = 0; i < memoryCache.length; i++) {
            if (memoryCache[i].id === unit.id) { memoryCache[i] = unit; hit = true; break; }
          }
          if (!hit) memoryCache.push(unit);
        }
        try { if (window.Miya && window.Miya.D1Sync && typeof window.Miya.D1Sync.saveUnits === 'function') window.Miya.D1Sync.saveUnits([unit]); } catch (e) {}
        return unit;
      });
  }

  function bulkPut(list) {
    if (!list || !list.length) return Promise.resolve([]);
    return withStore(UNIT, 'readwrite', function (s) {
      list.forEach(function (u) { if (u && u.id) s.put(u); });
      return null;
    }).then(function () {
      if (memoryCache) {
        list.forEach(function (u) {
          if (!u || !u.id) return;
          var hit = false;
          for (var i = 0; i < memoryCache.length; i++) {
            if (memoryCache[i].id === u.id) { memoryCache[i] = u; hit = true; break; }
          }
          if (!hit) memoryCache.push(u);
        });
      }
      try { if (window.Miya && window.Miya.D1Sync && typeof window.Miya.D1Sync.saveUnits === 'function') window.Miya.D1Sync.saveUnits(list); } catch (e) {}
      return list;
    });
  }

  function cached(contactId, kind) {
    return (memoryCache || []).filter(function (u) {
      return u && u.contactId === contactId && (!kind || u.kind === kind);
    });
  }

  /* 由 D1 拉回的记忆单元并入本地缓存（按 id upsert）并落本地 IDB；不触发 D1 回推 */
  function seed(list) {
    var rows = Array.isArray(list) ? list : [];
    if (!memoryCache) memoryCache = [];
    rows.forEach(function (u) {
      if (!u || !u.id) return;
      var hit = false;
      for (var i = 0; i < memoryCache.length; i++) {
        if (memoryCache[i].id === u.id) { memoryCache[i] = u; hit = true; break; }
      }
      if (!hit) memoryCache.push(u);
    });
    return withStore(UNIT, 'readwrite', function (s) {
      rows.forEach(function (u) { if (u && u.id) s.put(u); });
      return null;
    }).catch(function () {});
  }

  function del(id) {
    return withStore(UNIT, 'readwrite', function (s) { return s.delete(id); })
      .then(function () {
        if (memoryCache) memoryCache = memoryCache.filter(function (u) { return u.id !== id; });
      });
  }

  function clear(contactId) {
    return list(contactId, {}).then(function (rows) {
      if (!rows.length) return 0;
      return withStore(UNIT, 'readwrite', function (s) {
        rows.forEach(function (u) { s.delete(u.id); });
        return null;
      }).then(function () {
        if (memoryCache) {
          memoryCache = contactId ? memoryCache.filter(function (u) { return u.contactId !== contactId; }) : [];
        }
        return rows.length;
      });
    });
  }

  function metaGet(key) {
    return withStore(META, 'readonly', function (s) { return s.get(key); })
      .then(function (rec) { return rec ? rec.value : null; });
  }

  function metaSet(key, value) {
    return withStore(META, 'readwrite', function (s) { return s.put({ key: key, value: value }); })
      .then(function () { return value; });
  }

  Miya.MemoryStore = {
    ready: function () { return openDB(); },
    list: list,
    put: put,
    bulkPut: bulkPut,
    del: del,
    clear: clear,
    metaGet: metaGet,
    metaSet: metaSet,
    all: function () { return allUnits(); },
    cached: cached,
    seed: seed,
    invalidate: function () { memoryCache = null; }
  };
})();
