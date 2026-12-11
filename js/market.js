/* =========================================================
 * js/market.js — 应用市场（自定义小程序的分发与运行）
 * ---------------------------------------------------------
 * 桌面上原来那个「美化」占位换成了这里。三条链路：
 *   发布 / 安装 —— 选一个 .html 或 .zip（manifest.json + 入口页 + 资源），
 *                  解析后整包存进本地，留在市场列表里，不占桌面图标。
 *   运行      —— sandbox iframe，没有 allow-same-origin，
 *                  拿不到本页的 localStorage / DOM / cookie，
 *                  所有能力必须 postMessage 找宿主代劳。
 *   卸载      —— 连同它自己存的数据一起清。
 *
 * 存储：
 *   miya.custom.apps.v1        已装的包（数组，入口页全文在里面）
 *   miya.custom.desktop.v1     早期版本往桌面放图标的顺序（现在启动时清掉）
 *   miya.custom.db.<appId>.*   每个 App 自己的键值（db.* 能力）
 *
 * 沙盒里能用的：
 *   AiPhone.app.getManifest / close / clearData
 *   AiPhone.user.getProfile
 *   AiPhone.chat.contacts / history / sendMessage
 *   AiPhone.db.list / get / set / remove
 *   AiPhone.ui.toast / confirm
 *   AiPhone.device.info
 * 权限声明在 manifest.permissions 或页面 meta 里，声明即授，
 * 没声明就调用会直接报「应用未声明权限：X」。
 * =======================================================*/
(function () {
  'use strict';

  var APPS_KEY = 'custom.apps.v1';
  var DESK_KEY = 'custom.desktop.v1';
  var DB_PREFIX = 'custom.db.';
  var PKG_MAX = 5 * 1024 * 1024;      /* 整包上限 5MB */
  var HTML_MAX = 5 * 1024 * 1024;     /* 入口页正文存 IndexedDB，和 5MB 包上限对齐 */
  var APP_DB = 'miya_market_v1';      /* 安装包单独存 IndexedDB，避免 localStorage 5MB 爆掉 */
  var APP_STORE = 'apps';
  var dbP = null;
  var esc = function (s) { return Miya.esc(s); };

  /* 能力 → 人话 */
  var PERM_TEXT = {
    'chat.read': '读聊天记录和联系人',
    'chat.write': '以你的身份发消息',
    'chat.style': '把气泡样式应用到聊天页',
    'user.read': '读你的身份卡（名字、头像、简介）',
    'device.read': '读时间和设备状态'
  };
  /* action → 需要的权限；表里没有的直接放行 */
  var NEED = {
    'user.getProfile': 'user.read',
    'chat.contacts': 'chat.read',
    'chat.history': 'chat.read',
    'chat.sendMessage': 'chat.write',
    'chat.setBubbleStyle': 'chat.style',
    'device.info': 'device.read'
  };

  /* ============ 0. 存储 ============ */
  var REG_ID = '__registry__';
  var memApps = null;
  function loadApps() {
    if (memApps) return memApps.slice();
    var a = Miya.store.get(APPS_KEY, []);
    return Array.isArray(a) ? a : [];
  }
  /* 应用列表也往 IndexedDB 写一份：localStorage 被聊天图片塞满时，
     应用市场仍能安装/卸载，重开页面再从 IndexedDB 恢复列表。 */
  function saveApps(list) {
    memApps = (Array.isArray(list) ? list : []).slice();
    var ok = Miya.store.set(APPS_KEY, memApps);
    putRegistry(memApps).catch(function (err) {
      console.warn('[market] 应用列表写入本地库失败', err);
    });
    return true;
  }
  function putRegistry(list) {
    return openDB().then(function (d) {
      return new Promise(function (res, rej) {
        var t = d.transaction(APP_STORE, 'readwrite');
        var req = t.objectStore(APP_STORE).put({ id: REG_ID, html: JSON.stringify(list || []) });
        req.onsuccess = function () { res(); };
        req.onerror = function () { rej(req.error || new Error('应用列表写入失败')); };
        t.onerror = function () { rej(t.error || new Error('应用列表写入失败')); };
      });
    });
  }
  function getRegistry() {
    return openDB().then(function (d) {
      return new Promise(function (res, rej) {
        var t = d.transaction(APP_STORE, 'readonly');
        var req = t.objectStore(APP_STORE).get(REG_ID);
        req.onsuccess = function () {
          var rec = req.result;
          if (!rec || typeof rec.html !== 'string') { res({ exists: false, list: [] }); return; }
          try { res({ exists: true, list: JSON.parse(rec.html) || [] }); }
          catch (e) { res({ exists: false, list: [] }); }
        };
        req.onerror = function () { rej(req.error || new Error('应用列表读取失败')); };
        t.onerror = function () { rej(t.error || new Error('应用列表读取失败')); };
      });
    });
  }
  function hydrateRegistry() {
    return getRegistry().then(function (reg) {
      if (!reg || !reg.exists) return;
      memApps = Array.isArray(reg.list) ? reg.list : [];
      registerAll();
      paint();
    }).catch(function (err) { console.warn('[market] 应用列表恢复失败', err); });
  }

  /* 安装包正文放 IndexedDB；localStorage 只留轻量元数据 */
  function openDB() {
    if (dbP) return dbP;
    dbP = new Promise(function (res, rej) {
      if (!window.indexedDB) { rej(new Error('这台设备不支持本地应用存储')); return; }
      var req = indexedDB.open(APP_DB, 1);
      req.onupgradeneeded = function (e) {
        var d = e.target.result;
        if (!d.objectStoreNames.contains(APP_STORE)) {
          d.createObjectStore(APP_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = function () { res(req.result); };
      req.onerror = function () { rej(req.error || new Error('打开本地应用库失败')); };
    });
    return dbP;
  }

  function putHtml(id, html) {
    return openDB().then(function (d) {
      return new Promise(function (res, rej) {
        var t = d.transaction(APP_STORE, 'readwrite');
        var req = t.objectStore(APP_STORE).put({ id: id, html: String(html || '') });
        req.onsuccess = function () { res(); };
        req.onerror = function () { rej(req.error || new Error('页面写入失败')); };
        t.onerror = function () { rej(t.error || new Error('页面写入失败')); };
      });
    });
  }

  function getHtml(id) {
    return openDB().then(function (d) {
      return new Promise(function (res, rej) {
        var t = d.transaction(APP_STORE, 'readonly');
        var req = t.objectStore(APP_STORE).get(id);
        req.onsuccess = function () { res(req.result && typeof req.result.html === 'string' ? req.result.html : ''); };
        req.onerror = function () { rej(req.error || new Error('页面读取失败')); };
      });
    });
  }

  function delHtml(id) {
    return openDB().then(function (d) {
      return new Promise(function (res, rej) {
        var t = d.transaction(APP_STORE, 'readwrite');
        var req = t.objectStore(APP_STORE).delete(id);
        req.onsuccess = function () { res(); };
        req.onerror = function () { rej(req.error || new Error('页面删除失败')); };
      });
    });
  }

  /* 旧版把整页塞在 localStorage 里，启动时悄悄搬到 IndexedDB，再把正文摘掉 */
  function metaOf(app) {
    var o = {};
    for (var k in app) {
      if (!Object.prototype.hasOwnProperty.call(app, k)) continue;
      if (k !== 'html') o[k] = app[k];
    }
    return o;
  }
  function migrateApps() {
    var raw = Miya.store.get(APPS_KEY, []);
    if (!Array.isArray(raw)) return;
    var olds = raw.filter(function (a) { return a && a.id && typeof a.html === 'string'; });
    if (!olds.length) return;
    Promise.all(olds.map(function (a) { return putHtml(a.id, a.html); }))
      .then(function () { saveApps(raw.map(metaOf)); })
      .catch(function (err) { console.warn('[market] 旧应用迁移失败', err); });
  }

  function findApp(id) {
    var list = loadApps();
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function dbPrefix(id) { return 'miya.' + DB_PREFIX + id + '.'; }
  function clearDb(id) {
    var prefix = dbPrefix(id);
    try {
      Object.keys(localStorage)
        .filter(function (k) { return k.indexOf(prefix) === 0; })
        .forEach(function (k) { localStorage.removeItem(k); });
    } catch (e) {}
  }
  function dbKeys(id) {
    var prefix = dbPrefix(id);
    var out = [];
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf(prefix) === 0) out.push(k.slice(prefix.length));
      }
    } catch (e) {}
    return out;
  }

  /* ============ 1. 安装 / 卸载 ============ */
  function newId(name) {
    var base = String(name || 'app').toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 10) || 'app';
    return 'c_' + base + Math.random().toString(36).slice(2, 6);
  }

  function install(draft) {
    var list = loadApps();
    var same = null;
    for (var i = 0; i < list.length; i++) if (list[i].name === draft.name) same = list[i];

    var app = {
      id: same ? same.id : newId(draft.name),
      name: draft.name,
      version: draft.version || '1.0.0',
      description: draft.description || '',
      permissions: draft.permissions || [],
      icon: draft.icon || letterIcon(draft.name),
      installedAt: same ? same.installedAt : Date.now()
    };

    var next = list.filter(function (a) { return a.id !== app.id; });
    next.unshift(app);
    if (!saveApps(next)) {
      Miya.toast('本地存储满了，先删掉一些聊天或图片再装');
      return;
    }

    putHtml(app.id, draft.html).then(function () {
      /* 只注册到内存，不往桌面数组里塞 —— 入口就在这个列表里 */
      registerOne(app);
      paint();
      Miya.toast(same ? '「' + app.name + '」更新了' : '「' + app.name + '」装好了，在下面这个列表里');
    }).catch(function (err) {
      saveApps(list);
      Miya.toast('页面没存进去：' + String((err && err.message) || err || '本地存储不可用'));
    });
  }

  function uninstall(id) {
    var app = findApp(id);
    if (!app) return;
    if (!window.confirm('卸载「' + app.name + '」？它自己存的东西会一起清掉。')) return;

    if (!saveApps(loadApps().filter(function (a) { return a.id !== id; }))) {
      Miya.toast('本地存储满了，卸载没写进去');
      return;
    }
    delHtml(id).catch(function () {});
    clearDb(id);
    if (Miya.unregister) Miya.unregister(id);

    paint();
    Miya.toast('卸载了');
  }

  function registerOne(app) {
    Miya.register({
      id: app.id,
      name: app.name,
      subtitle: app.version ? 'v' + app.version : '小程序',
      icon: app.icon || letterIcon(app.name),
      render: function (host) { runner(host, app); }
    });
  }

  function registerAll() {
    loadApps().forEach(registerOne);
  }

  /* ============ 2. 运行：sandbox iframe ============ */
  var liveFrame = {};

  function runner(host, app) {
    host.className = 'app-page mk-host';
    host.innerHTML = '<div class="mk-run"><div class="mk-loading">正在打开…</div></div>';

    function show(html) {
      host.innerHTML = [
        '<div class="mk-run">',
        '  <iframe class="mk-frame" sandbox="allow-scripts allow-downloads" allow="autoplay" referrerpolicy="no-referrer"></iframe>',
        '</div>'
      ].join('');
      var frame = host.querySelector('.mk-frame');
      liveFrame[app.id] = frame;
      frame.title = app.name || '';
      frame.srcdoc = withSdk({ id: app.id, html: html });
    }

    function fail(err) {
      host.innerHTML = '<div class="mk-empty" style="margin:20px">页面没打开：' +
        esc(String((err && err.message) || err || '找不到页面数据')) + '</div>';
    }

    if (typeof app.html === 'string' && app.html) {
      show(app.html);
      return;
    }
    getHtml(app.id).then(function (html) {
      if (!html) throw new Error('页面数据丢了，卸载后重新装一次吧');
      show(html);
    }).catch(fail);
  }

  /* 把 SDK 塞进页面的 head */
  function withSdk(app) {
    var sdk = sdkSource(app);
    var html = String(app.html || '');
    if (/<head[^>]*>/i.test(html)) {
      return html.replace(/<head[^>]*>/i, function (m) { return m + sdk; });
    }
    if (/<html[^>]*>/i.test(html)) {
      return html.replace(/<html[^>]*>/i, function (m) {
        return m + '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' + sdk + '</head>';
      });
    }
    return '<!DOCTYPE html><html><head><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width,initial-scale=1">' + sdk +
      '</head><body>' + html + '</body></html>';
  }

  function sdkSource(app) {
    return [
      '<script>',
      '(function(){',
      'var APPID=' + JSON.stringify(String(app.id)) + ';',
      'var seq=0,pending={};',
      'function request(action,payload){',
      '  var requestId=APPID+"_"+(++seq);',
      '  parent.postMessage({source:"miya-custom-app-frame",type:"request",appId:APPID,requestId:requestId,action:action,payload:payload||{}},"*");',
      '  return new Promise(function(resolve,reject){',
      '    pending[requestId]={resolve:resolve,reject:reject};',
      '    setTimeout(function(){',
      '      if(pending[requestId]){delete pending[requestId];reject(new Error("宿主没有响应："+action));}',
      '    },20000);',
      '  });',
      '}',
      'window.addEventListener("message",function(e){',
      '  var d=e.data;',
      '  if(!d||d.source!=="miya-custom-app-host"||d.appId!==APPID) return;',
      '  var h=pending[d.requestId]; if(!h) return;',
      '  delete pending[d.requestId];',
      '  if(d.ok) h.resolve(d.result); else h.reject(new Error(d.error||"调用失败"));',
      '});',
      'window.AiPhone={',
      '  app:{',
      '    getManifest:function(){return request("app.getManifest");},',
      '    close:function(){return request("app.close");},',
      '    clearData:function(){return request("app.clearData");}',
      '  },',
      '  user:{getProfile:function(){return request("user.getProfile");}},',
      '  chat:{',
      '    contacts:function(){return request("chat.contacts");},',
      '    history:function(id,limit){return request("chat.history",{id:id,limit:limit});},',
      '    sendMessage:function(id,text){return request("chat.sendMessage",{id:id,text:text});},',
      '    setBubbleStyle:function(style){return request("chat.setBubbleStyle",{style:style});}',
      '  },',
      '  db:{',
      '    list:function(){return request("db.list");},',
      '    get:function(k){return request("db.get",{key:k});},',
      '    set:function(k,v){return request("db.set",{key:k,value:v});},',
      '    remove:function(k){return request("db.remove",{key:k});}',
      '  },',
      '  ui:{',
      '    toast:function(t){return request("ui.toast",{text:t});},',
      '    confirm:function(t){return request("ui.confirm",{text:t});}',
      '  },',
      '  device:{info:function(){return request("device.info");}}',
      '};',
      '})();',
      '<\/script>'
    ].join('\n');
  }

  /* 宿主侧唯一的入口 */
  window.addEventListener('message', function (e) {
    var d = e.data;
    if (!d || d.source !== 'miya-custom-app-frame' || d.type !== 'request') return;
    var app = findApp(d.appId);
    if (!app) return;
    var frame = liveFrame[app.id];
    if (!frame || !frame.contentWindow || e.source !== frame.contentWindow) return;

    var out = { source: 'miya-custom-app-host', type: 'reply', appId: app.id, requestId: d.requestId };
    try {
      out.result = runAction(app, d.action, d.payload || {});
      out.ok = true;
    } catch (err) {
      out.ok = false;
      out.error = (err && err.message) || '调用失败';
    }
    try { frame.contentWindow.postMessage(out, '*'); } catch (err) {}
  });

  function runAction(app, action, p) {
    var need = NEED[action];
    if (need) {
      var perms = app.permissions || [];
      if (perms.indexOf(need) < 0) throw new Error('应用未声明权限：' + need);
    }
    switch (action) {
      case 'app.getManifest':
        return {
          id: app.id, name: app.name, version: app.version,
          description: app.description || '', permissions: (app.permissions || []).slice()
        };
      case 'app.close':
        Miya.closeApp();
        return true;
      case 'app.clearData':
        clearDb(app.id);
        return true;
      case 'user.getProfile':
        return profile();
      case 'chat.contacts':
        return Miya.ChatPeek ? Miya.ChatPeek.list() : [];
      case 'chat.history':
        if (!Miya.ChatPeek) return [];
        return Miya.ChatPeek.history(String(p.id || ''), Math.min(40, Number(p.limit) || 14));
      case 'chat.sendMessage':
        return sendMessage(p);
      case 'chat.setBubbleStyle':
        return setBubbleStyle(p);
      case 'db.list':
        return dbKeys(app.id);
      case 'db.get':
        return Miya.store.get(DB_PREFIX + app.id + '.' + String(p.key || ''), null);
      case 'db.set':
        Miya.store.set(DB_PREFIX + app.id + '.' + String(p.key || ''), p.value);
        return true;
      case 'db.remove':
        Miya.store.del(DB_PREFIX + app.id + '.' + String(p.key || ''));
        return true;
      case 'ui.toast':
        Miya.toast(String(p.text || ''));
        return true;
      case 'ui.confirm':
        return window.confirm(String(p.text || '确定？'));
      case 'device.info':
        return deviceInfo();
      default:
        throw new Error('不支持的能力：' + action);
    }
  }

  function setBubbleStyle(p) {
    var style = p && p.style;
    if (!style || typeof style !== 'object') throw new Error('缺少气泡参数');
    if (style.clear !== true) {
      var raw = '';
      try { raw = JSON.stringify(style); } catch (e) { throw new Error('气泡参数无法读取'); }
      if (raw.length > 2200000) throw new Error('气泡参数太大（超过 2.2MB），素材少放一点');
    }
    /* 交给聊天模块存进 IndexedDB；localStorage 满了也不影响应用。 */
    if (Miya.ChatPeek && Miya.ChatPeek.setBubbleStyle) {
      return Miya.ChatPeek.setBubbleStyle(style);
    }
    if (style.clear === true) Miya.store.del('chat.bubble.v1');
    else Miya.store.set('chat.bubble.v1', style);
    try { window.dispatchEvent(new CustomEvent('miya:bubble-style')); } catch (e) {}
    return { ok: true };
  }

  function profile() {
    var I = window.Miya && Miya.Identity;
    if (!I) return { name: '(^_^)', avatar: '', gender: '', age: '', job: '', bio: '' };
    var o = I.load() || {};
    return {
      name: I.name(),
      avatar: I.avatar() || '',
      gender: o.gender || '',
      age: o.age || '',
      job: o.job || '',
      bio: o.bio || ''
    };
  }

  function sendMessage(p) {
    var id = String(p.id || '');
    var text = String(p.text || '').trim();
    if (!id || !text) throw new Error('缺少会话或内容');
    if (!Miya.ChatPeek) throw new Error('聊天还没准备好');
    var now = Date.now();
    var c = Miya.ChatPeek.patch(id, function (t) {
      t.messages = t.messages || [];
      t.messages.push({ from: 'me', text: text, time: Miya.hhmm(new Date(now)), ts: now });
    });
    if (!c) throw new Error('找不到这个人');
    return { ok: true };
  }

  function deviceInfo() {
    var d = new Date();
    return {
      time: Miya.hhmm(d),
      date: d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(),
      battery: 86,
      online: !!navigator.onLine
    };
  }

  /* ============ 3. 解析：html / zip ============ */
  var MIME = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
    webp: 'image/webp', svg: 'image/svg+xml', ico: 'image/x-icon',
    css: 'text/css', js: 'text/javascript', json: 'application/json',
    woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', mp3: 'audio/mpeg', mp4: 'video/mp4'
  };
  function mimeOf(path) {
    var ext = String(path).split('.').pop().toLowerCase();
    return MIME[ext] || 'application/octet-stream';
  }
  function bytesToDataUrl(bytes, path) {
    var chunk = 0x8000;
    var out = '';
    for (var i = 0; i < bytes.length; i += chunk) {
      out += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return 'data:' + mimeOf(path) + ';base64,' + btoa(out);
  }

  function letterIcon(name) {
    var ch = String(name || 'A').trim().charAt(0) || 'A';
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' +
      '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
      '<stop offset="0" stop-color="#fbfcfd"/><stop offset="1" stop-color="#dfe3e8"/></linearGradient></defs>' +
      '<rect width="64" height="64" rx="15" fill="url(#g)"/>' +
      '<text x="32" y="39.5" text-anchor="middle" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif" ' +
      'font-size="22" fill="#41464d">' + ch.replace(/[<>&"]/g, '') + '</text></svg>';
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  function guessPermissions(html) {
    var m = /<meta[^>]+name=["']ai-phone-permissions["'][^>]*>/i.exec(html);
    if (m) {
      var cm = /content=["']([^"']+)["']/i.exec(m[0]);
      if (cm) return cm[1].split(/[,\s]+/).filter(Boolean);
    }
    var out = [];
    if (/AiPhone\.chat\./i.test(html)) {
      if (/chat\.(contacts|history|sendMessage)/i.test(html)) out.push('chat.read');
      if (/chat\.sendMessage/i.test(html)) out.push('chat.write');
      if (/chat\.setBubbleStyle/i.test(html)) out.push('chat.style');
    }
    if (/AiPhone\.user\./i.test(html)) out.push('user.read');
    if (/AiPhone\.device\./i.test(html)) out.push('device.read');
    return out;
  }

  function readPicked(file) {
    if (!file) return;
    if (!file.size) { Miya.toast('这个文件是空的，读不出来'); return; }
    if (file.size > PKG_MAX) { Miya.toast('包太大了，最大 5MB'); return; }
    var name = String(file.name || '');
    var type = String(file.type || '').toLowerCase();
    var isZip = /\.zip$/i.test(name) || type === 'application/zip' || type === 'application/x-zip-compressed';
    var isHtml = /\.html?$/i.test(name) || (!isZip && type === 'text/html');
    if (isZip) readZip(file);
    else if (isHtml) readHtml(file);
    else Miya.toast('只认 .html 和 .zip；这次选的是「' + (name || '没有文件名') + '」');
  }

  function readHtml(file) {
    var fr = new FileReader();
    fr.onload = function () {
      var html = String(fr.result || '');
      if (html.length > HTML_MAX) { Miya.toast('页面太长了，超过 5MB'); return; }
      var nm = /<meta[^>]+name=["']ai-phone-app-name["'][^>]*>/i.exec(html);
      var nmc = nm ? /content=["']([^"']+)["']/i.exec(nm[0]) : null;
      var name = (nmc && nmc[1]) || (file.name || '小程序').replace(/\.html?$/i, '');
      preview({
        name: name,
        version: '1.0.0',
        description: '',
        permissions: guessPermissions(html),
        html: html,
        icon: letterIcon(name)
      });
    };
    fr.onerror = function () { Miya.toast('这个文件读不出来'); };
    fr.readAsText(file);
  }

  /* 中央目录 → 文件表 */
  function unzip(buf) {
    var u8 = new Uint8Array(buf);
    var dv = new DataView(buf);
    var eocd = -1;
    var floor = Math.max(0, u8.length - 66000);
    for (var i = u8.length - 22; i >= floor; i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('这不是一个 zip 包');

    var count = dv.getUint16(eocd + 10, true);
    var p = dv.getUint32(eocd + 16, true);
    var list = [];
    for (var n = 0; n < count; n++) {
      if (pv(dv, p) !== 0x02014b50) break;
      var method = dv.getUint16(p + 10, true);
      var csize = dv.getUint32(p + 20, true);
      var nameLen = dv.getUint16(p + 28, true);
      var extraLen = dv.getUint16(p + 30, true);
      var commentLen = dv.getUint16(p + 32, true);
      var localOff = dv.getUint32(p + 42, true);
      var path = new TextDecoder('utf-8').decode(u8.subarray(p + 46, p + 46 + nameLen));
      list.push({ path: path, method: method, csize: csize, localOff: localOff });
      p += 46 + nameLen + extraLen + commentLen;
    }
    return list;
  }
  function pv(dv, p) { return dv.getUint32(p, true); }

  function inflateRaw(bytes) {
    if (typeof DecompressionStream === 'undefined') {
      return Promise.reject(new Error('这个浏览器解不了 zip，换 .html 试试'));
    }
    var stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Response(stream).arrayBuffer().then(function (b) { return new Uint8Array(b); });
  }

  function readZip(file) {
    var fr = new FileReader();
    fr.onerror = function () { Miya.toast('这个文件读不出来'); };
    fr.onload = function () {
      var buf = fr.result;
      var entries;
      try { entries = unzip(buf); }
      catch (err) { Miya.toast(err.message || '解包失败'); return; }

      var u8 = new Uint8Array(buf);
      var dv = new DataView(buf);
      var files = {};

      var chain = Promise.resolve();
      entries.forEach(function (e) {
        if (/\/$/.test(e.path)) return;
        if (/^__MACOSX\//.test(e.path) || /(^|\/)\.DS_Store$/.test(e.path)) return;
        chain = chain.then(function () {
          var lp = e.localOff;
          if (dv.getUint32(lp, true) !== 0x04034b50) return;
          var nl = dv.getUint16(lp + 26, true);
          var el = dv.getUint16(lp + 28, true);
          var start = lp + 30 + nl + el;
          var raw = u8.subarray(start, start + e.csize);
          if (e.method === 0) { files[e.path] = raw; return; }
          if (e.method !== 8) throw new Error('不支持的压缩方式：' + e.method);
          return inflateRaw(raw).then(function (out) { files[e.path] = out; });
        });
      });

      chain.then(function () {
        try { assemble(files, file.name || ''); }
        catch (err) { Miya.toast(err.message || '这个包打不开'); }
      }).catch(function (err) { Miya.toast(err.message || '解包失败'); });
    };
    fr.readAsArrayBuffer(file);
  }

  function assemble(files, fallbackName) {
    var dec = new TextDecoder('utf-8');
    var manifest = {};
    if (files['manifest.json']) {
      try { manifest = JSON.parse(dec.decode(files['manifest.json'])) || {}; } catch (e) { manifest = {}; }
    }

    var entry = manifest.entry || 'index.html';
    if (!files[entry]) {
      var keys = Object.keys(files);
      for (var i = 0; i < keys.length; i++) {
        if (/index\.html?$/i.test(keys[i])) { entry = keys[i]; break; }
      }
    }
    if (!files[entry]) throw new Error('包里没找到入口页（index.html）');

    var name = String(manifest.name || fallbackName.replace(/\.zip$/i, '') || '小程序');
    var html = dec.decode(files[entry]);
    html = inlineAssets(html, files, entry);

    var icon = '';
    if (manifest.icon && files[manifest.icon]) icon = bytesToDataUrl(files[manifest.icon], manifest.icon);
    if (!icon) icon = letterIcon(name);

    preview({
      name: name,
      version: String(manifest.version || '1.0.0'),
      description: String(manifest.description || ''),
      permissions: Array.isArray(manifest.permissions) ? manifest.permissions.slice() : guessPermissions(html),
      html: html,
      icon: icon
    });
  }

  /* 把包里的图片/字体塞成 dataURL，srcdoc 里才认得 */
  function inlineAssets(html, files, entryPath) {
    var baseDir = entryPath.indexOf('/') >= 0 ? entryPath.slice(0, entryPath.lastIndexOf('/') + 1) : '';
    function dataFor(p) {
      if (!p || /^(https?:|data:|blob:|#|\/\/|mailto:|javascript:)/i.test(p)) return null;
      var clean = String(p).replace(/^\.\//, '').replace(/^\/+/, '');
      var full = baseDir + clean;
      if (files[full]) return bytesToDataUrl(files[full], full);
      if (files[clean]) return bytesToDataUrl(files[clean], clean);
      return null;
    }
    return html
      .replace(/(\s(?:src|href)=)(["'])([^"']+)\2/gi, function (m, lead, q, p) {
        var d = dataFor(p);
        return d ? lead + q + d + q : m;
      })
      .replace(/url\(\s*(['"]?)([^)'"]+)\1\s*\)/gi, function (m, q, p) {
        var d = dataFor(p);
        return d ? 'url(' + q + d + q + ')' : m;
      });
  }

  /* ============ 4. 安装前确认（底部抽屉） ============ */
  function preview(draft) {
    var box = document.getElementById('global-modal-container');
    if (!box) return;
    var old = box.querySelector('.mk-sheet-w');
    if (old) old.remove();

    var perms = draft.permissions || [];
    var el = document.createElement('div');
    el.className = 'mk-sheet-w';
    el.innerHTML = [
      '<div class="mk-mask" data-mkclose></div>',
      '<div class="mk-sheet">',
      '  <span class="mk-grip"></span>',
      '  <div class="mk-sheet-top">',
      '    <span class="mk-icon is-lg"><img src="' + esc(draft.icon) + '" alt=""></span>',
      '    <div class="mk-sheet-meta">',
      '      <h3>' + esc(draft.name) + '</h3>',
      '      <p>v' + esc(draft.version) + (draft.description ? ' · ' + esc(draft.description) : '') + '</p>',
      '    </div>',
      '  </div>',
      perms.length
        ? [
          '  <p class="mk-sheet-label">这个应用会用到</p>',
          '  <ul class="mk-perms">',
          perms.map(function (p) {
            return '<li><i></i>' + esc(PERM_TEXT[p] || p) + '</li>';
          }).join(''),
          '  </ul>'
        ].join('')
        : '  <p class="mk-sheet-note">没有申请任何额外能力，它只能看到自己的页面。</p>',
      '  <p class="mk-sheet-note">装好之后会留在应用市场里，随时可以从列表打开或卸载。</p>',
      '  <div class="mk-sheet-foot">',
      '    <button class="mk-btn is-ghost" type="button" data-mkclose>取消</button>',
      '    <button class="mk-btn" type="button" data-mkinstall>安装</button>',
      '  </div>',
      '</div>'
    ].join('');

    el.addEventListener('click', function (e) {
      if (e.target.closest('[data-mkclose]')) { el.remove(); return; }
      if (e.target.closest('[data-mkinstall]')) {
        install(draft);
        el.remove();
      }
    });
    box.appendChild(el);
  }

  /* ============ 5. 市场页 ============ */
  var PICKS = [
    {
      key: 'rain',
      name: '雨声',
      desc: '一段现算的雨，戴上耳机',
      version: '1.0.0',
      permissions: [],
      html: [
        '<!DOCTYPE html><html><head><meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width,initial-scale=1">',
        '<style>',
        'html,body{height:100%;}',
        'body{margin:0;background:#131315;color:#eceef1;font-family:-apple-system,BlinkMacSystemFont,sans-serif;',
        'display:flex;flex-direction:column;align-items:center;justify-content:center;gap:22px;}',
        '.k{font-size:calc(var(--font-scale) * 9px);letter-spacing:5px;color:#6f747b;}',
        '#b{width:104px;height:104px;border-radius:50%;border:1px solid #34373c;background:#1b1c1f;color:#e6e8ea;',
        'font-size:calc(var(--font-scale) * 13px);letter-spacing:1px;cursor:pointer;transition:.2s;}',
        '#b:active{transform:scale(.96);}',
        '.t{font-size:calc(var(--font-scale) * 11px);color:#63686e;}',
        '</style></head><body>',
        '<div class="k">RAIN</div>',
        '<button id="b">开始</button>',
        '<div class="t" id="t">建议戴耳机</div>',
        '<script>',
        'var ctx=null,src=null,gain=null,on=false;',
        'function build(){',
        '  ctx=new (window.AudioContext||window.webkitAudioContext)();',
        '  var len=ctx.sampleRate*4,buf=ctx.createBuffer(1,len,ctx.sampleRate),d=buf.getChannelData(0),last=0;',
        '  for(var i=0;i<len;i++){var w=Math.random()*2-1;last=(last+0.02*w)/1.02;d[i]=last*3.2;}',
        '  src=ctx.createBufferSource();src.buffer=buf;src.loop=true;',
        '  var f=ctx.createBiquadFilter();f.type="lowpass";f.frequency.value=1500;',
        '  gain=ctx.createGain();gain.gain.value=0.42;',
        '  src.connect(f);f.connect(gain);gain.connect(ctx.destination);src.start();',
        '}',
        'document.getElementById("b").onclick=function(){',
        '  try{',
        '    if(!on){ if(!ctx) build(); else ctx.resume(); on=true; this.textContent="停止"; }',
        '    else { if(ctx) ctx.suspend(); on=false; this.textContent="开始"; }',
        '  }catch(e){ document.getElementById("t").textContent="这个浏览器放不出声音"; }',
        '};',
        '<\/script></body></html>'
      ].join('\n')
    },
    {
      key: 'note',
      name: '便签',
      desc: '写一行字，留在它自己那儿',
      version: '1.0.0',
      permissions: [],
      html: [
        '<!DOCTYPE html><html><head><meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width,initial-scale=1">',
        '<style>',
        'html,body{height:100%;}',
        'body{margin:0;background:#fbfbfc;color:#1c1c1e;font-family:-apple-system,BlinkMacSystemFont,sans-serif;',
        'display:flex;flex-direction:column;padding:26px 22px;box-sizing:border-box;gap:12px;}',
        'h1{margin:0;font-size:calc(var(--font-scale) * 13px);font-weight:500;letter-spacing:2px;color:#8a8f96;}',
        'textarea{flex:1;min-height:0;border:0;outline:0;resize:none;background:transparent;',
        'font:inherit;font-size:calc(var(--font-scale) * 16px);line-height:1.9;color:#1c1c1e;}',
        'textarea::placeholder{color:#c3c7cc;}',
        '#s{font-size:calc(var(--font-scale) * 10px);letter-spacing:1px;color:#a8adb4;opacity:0;transition:.3s;}',
        '</style></head><body>',
        '<h1>便签</h1>',
        '<textarea id="t" placeholder="写点什么。存在这个小程序自己那儿，卸载会一起清掉。"></textarea>',
        '<div id="s">已保存</div>',
        '<script>',
        'var t=document.getElementById("t"),s=document.getElementById("s"),timer=null;',
        'AiPhone.db.get("note").then(function(v){ if(typeof v==="string") t.value=v; }).catch(function(){});',
        't.addEventListener("input",function(){',
        '  clearTimeout(timer);',
        '  timer=setTimeout(function(){',
        '    AiPhone.db.set("note",t.value).then(function(){',
        '      s.style.opacity=1; setTimeout(function(){ s.style.opacity=0; },900);',
        '    }).catch(function(e){ s.textContent=e.message; s.style.opacity=1; });',
        '  },400);',
        '});',
        '<\/script></body></html>'
      ].join('\n')
    }
  ];

  var PLUS_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" ' +
    'stroke-width="1.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';
  var BOX_ICON = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" ' +
    'stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M4 8.2 12 4l8 4.2v7.6L12 20l-8-4.2z"/><path d="M4 8.2 12 12.4l8-4.2M12 12.4V20"/></svg>';

  function isPicked(p) {
    var list = loadApps();
    for (var i = 0; i < list.length; i++) if (list[i].name === p.name) return true;
    return false;
  }

  function picksHTML() {
    return PICKS.map(function (p) {
      var on = isPicked(p);
      return [
        '<div class="glass-card mk-row">',
        '  <span class="mk-icon"><img src="' + esc(letterIcon(p.name)) + '" alt=""></span>',
        '  <span class="mk-row-main">',
        '    <span class="mk-row-name">' + esc(p.name) + '</span>',
        '    <span class="mk-row-desc">' + esc(p.desc) + '</span>',
        '  </span>',
        '  <button class="mk-mini' + (on ? ' is-on' : '') + '" type="button" data-mkpkg="' + esc(p.key) + '">' +
          (on ? '已装' : '获取') + '</button>',
        '</div>'
      ].join('');
    }).join('');
  }

  function installedHTML() {
    var list = loadApps();
    if (!list.length) {
      return '<div class="mk-empty">还没装过东西。<br><span>上面那个按钮，选一个 .html 就行。</span></div>';
    }
    return list.map(function (a) {
      var n = (a.permissions || []).length;
      return [
        '<div class="glass-card mk-row">',
        '  <span class="mk-icon"><img src="' + esc(a.icon || letterIcon(a.name)) + '" alt=""></span>',
        '  <span class="mk-row-main">',
        '    <span class="mk-row-name">' + esc(a.name) + '</span>',
        '    <span class="mk-row-desc">v' + esc(a.version) + ' · ' + (n ? n + ' 项能力' : '不需要额外能力') + '</span>',
        '  </span>',
        '  <button class="mk-mini is-plain" type="button" data-mkopen="' + esc(a.id) + '">打开</button>',
        '  <button class="mk-mini is-plain" type="button" data-mkdel="' + esc(a.id) + '">卸载</button>',
        '</div>'
      ].join('');
    }).join('');
  }

  function page(host) {
    host.className = 'app-page mk-host';
    host.innerHTML = [
      '<div class="mk-app">',
      '  <div class="mk-scroll">',
      '    <p class="mk-lead">装一个小程序，它就留在这个列表里，不会占桌面。打开时跑在沙盒里，只能通过你声明过的能力做事。</p>',
      '    <button class="mk-import" type="button" data-mkpick>',
      '      <span class="mk-import-ico">' + PLUS_ICON + '</span>',
      '      <span class="mk-import-txt">',
      '        <b>从文件安装</b>',
      '        <em>.html 单页，或 .zip（manifest.json + 入口页 + 资源），最大 5MB</em>',
      '      </span>',
      '    </button>',
      '    <input type="file" class="mk-file" accept="*/*" hidden>',
      '    <p class="section-title">精选</p>',
      picksHTML(),
      '    <p class="section-title">已安装</p>',
      installedHTML(),
      '    <p class="mk-foot">包只存在这台设备上，不上传任何服务器。</p>',
      '  </div>',
      '</div>'
    ].join('');

    var input = host.querySelector('.mk-file');
    host.addEventListener('click', function (e) {
      var pick = e.target.closest('[data-mkpick]');
      if (pick) { if (input) input.click(); return; }

      var pkg = e.target.closest('[data-mkpkg]');
      if (pkg) {
        var p = null;
        for (var i = 0; i < PICKS.length; i++) if (PICKS[i].key === pkg.dataset.mkpkg) p = PICKS[i];
        if (!p) return;
        preview({
          name: p.name,
          version: p.version,
          description: p.desc,
          permissions: p.permissions,
          html: p.html,
          icon: letterIcon(p.name)
        });
        return;
      }

      var open = e.target.closest('[data-mkopen]');
      if (open) { Miya.openApp(open.dataset.mkopen, '#/app/market'); return; }

      var del = e.target.closest('[data-mkdel]');
      if (del) { uninstall(del.dataset.mkdel); }
    });

    if (input) {
      input.addEventListener('change', function () {
        var f = input.files && input.files[0];
        input.value = '';
        readPicked(f);
      });
    }
  }

  /* 装/卸之后，如果正停在这一页就重画 */
  function paint() {
    if (Miya.state.currentApp !== 'market') return;
    var host = document.querySelector('.mk-host');
    if (host) page(host);
  }

  /* ============ 6. 注册 ============ */
  Miya.register({
    id: 'market',
    name: '应用市场',
    icon: 'market',
    subtitle: '装点小程序，留在这里',
    render: function (host) { page(host); }
  });

  /* 启动：把已装的注册回内存（只为了让列表里的「打开」有用），然后清掉早期版本留下的桌面配置 */
  try { Miya.store.del(DESK_KEY); } catch (e) {}
  registerAll();
  hydrateRegistry();
  migrateApps();
})();
