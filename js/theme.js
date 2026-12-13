/* =========================================================
 * js/theme.js
 * 全局主题：暗夜模式 + 自定义字体
 * ---------------------------------------------------------
 * 暗夜：
 *   · 状态只有一个 —— <html class="is-night">
 *   · 配色写在 style.css 末尾「暗夜模式」那一段
 *   · 三种取值：light / dark / auto（跟随系统）
 *   · index.html <head> 里有 8 行预置脚本，开机前先把 class 定好，避免白闪
 *
 * 字体：
 *   · 字体文件存 IndexedDB（miya-font），不进 localStorage
 *     —— localStorage 只有 5MB，一个中文字体就 3～10MB，塞进去会把聊天记录挤掉
 *   · 开机读出文件 → new FontFace → document.fonts.add
 *   · 成功就加 <html class="has-font">，CSS 用 --miya-font 覆盖全局字族
 *   · 名称和大小另外存一份在 localStorage（miya.font.meta），设置页不用等异步
 *
 * 对外：MiyaTheme.mode() / resolved() / setMode() / applyFont()
 *       MiyaTheme.setFont(file) / clearFont() / meta()
 * =======================================================*/
(function () {
  'use strict';

  const root = document.documentElement;
  const DB_NAME = 'miya-font';
  const DB_STORE = 'files';
  const DB_KEY = 'current';
  const META_KEY = 'miya.font.meta';

  const MODES = ['light', 'dark', 'auto'];
  const STACK = '"MiyaUserFont",-apple-system,"SF Pro Text","PingFang SC","Helvetica Neue","Microsoft YaHei",sans-serif';

  const mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  /* ---------------- 存 / 取（走 Miya.settings，免得两份真相） ---------------- */
  function getSetting(k) {
    try {
      if (window.Miya && Miya.settings) return Miya.settings[k];
      const raw = JSON.parse(localStorage.getItem('miya.settings') || '{}');
      return raw[k];
    } catch (e) { return undefined; }
  }
  function setSetting(k, v) {
    try {
      if (window.Miya && Miya.settings && typeof Miya.saveSettings === 'function') {
        Miya.settings[k] = v;
        Miya.saveSettings();
        return;
      }
      const raw = JSON.parse(localStorage.getItem('miya.settings') || '{}');
      raw[k] = v;
      localStorage.setItem('miya.settings', JSON.stringify(raw));
    } catch (e) { /* 隐私模式写不进去就算了，本次会话仍然生效 */ }
  }

  /* 主题额外存一份很小、独立的记录。
     聊天记录把 localStorage 塞满时，miya.settings 会写失败，
     刷新后主题就退回浅色；cookie 不受 5MB 配额影响。 */
  function cookieMode() {
    try {
      const m = String(document.cookie || '').match(/(?:^|;\s*)miya_theme=([^;]+)/);
      return m ? decodeURIComponent(m[1]) : '';
    } catch (e) { return ''; }
  }
  function rememberMode(m) {
    try { localStorage.setItem('miya.theme', m); } catch (e) {}
    try {
      document.cookie = 'miya_theme=' + encodeURIComponent(m) +
        '; path=/; max-age=31536000; SameSite=Lax';
    } catch (e) {}
  }

  /* ---------------- 暗夜 ---------------- */
  function mode() {
    const m = cookieMode();
    if (MODES.indexOf(m) >= 0) return m;
    try {
      const local = localStorage.getItem('miya.theme') || '';
      if (MODES.indexOf(local) >= 0) return local;
    } catch (e) {}
    const s = getSetting('theme');
    return MODES.indexOf(s) >= 0 ? s : 'light';
  }
  function resolved() {
    const m = mode();
    if (m === 'auto') return (mq && mq.matches) ? 'dark' : 'light';
    return m;
  }
  function paint() {
    const dark = resolved() === 'dark';
    root.classList.toggle('is-night', dark);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#0b0b0d' : '#e7e9eb');
  }
  function setMode(m) {
    if (MODES.indexOf(m) < 0) return;
    setSetting('theme', m);
    rememberMode(m);
    paint();
  }

  if (mq) {
    const on = mq.addEventListener ? 'addEventListener' : 'addListener';
    try { mq[on]('change', () => { if (mode() === 'auto') paint(); }); } catch (e) {}
  }

  /* ---------------- 字体：IndexedDB ---------------- */
  function openDB() {
    return new Promise((res, rej) => {
      if (!window.indexedDB) { rej(new Error('这台设备不支持 IndexedDB')); return; }
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE, { keyPath: 'id' });
      };
      req.onsuccess = () => res(req.result);
      req.onerror = () => rej(req.error || new Error('打不开字体库'));
    });
  }
  function dbGet() {
    return openDB().then((db) => new Promise((res, rej) => {
      const r = db.transaction(DB_STORE, 'readonly').objectStore(DB_STORE).get(DB_KEY);
      r.onsuccess = () => res(r.result || null);
      r.onerror = () => rej(r.error);
    }));
  }
  function dbPut(rec) {
    return openDB().then((db) => new Promise((res, rej) => {
      const r = db.transaction(DB_STORE, 'readwrite').objectStore(DB_STORE).put(rec);
      r.onsuccess = () => res(true);
      r.onerror = () => rej(r.error);
    }));
  }
  function dbDel() {
    return openDB().then((db) => new Promise((res) => {
      const r = db.transaction(DB_STORE, 'readwrite').objectStore(DB_STORE).delete(DB_KEY);
      r.onsuccess = () => res(true);
      r.onerror = () => res(false);
    }));
  }

  let face = null;

  function meta() {
    try { return JSON.parse(localStorage.getItem(META_KEY) || 'null') || {}; } catch (e) { return {}; }
  }
  function saveMeta(v) {
    try {
      if (v) localStorage.setItem(META_KEY, JSON.stringify(v));
      else localStorage.removeItem(META_KEY);
    } catch (e) {}
  }

  function offFont() {
    if (face) {
      try { document.fonts.delete(face); } catch (e) {}
      face = null;
    }
    root.classList.remove('has-font');
    root.style.removeProperty('--miya-font');
  }

  function applyFont() {
    return dbGet().catch(() => null).then((rec) => {
      if (!rec || !rec.buf || !rec.buf.byteLength) { offFont(); return false; }
      offFont();
      try {
        face = new FontFace('MiyaUserFont', rec.buf);
      } catch (e) {
        return false;
      }
      return face.load().then(() => {
        document.fonts.add(face);
        root.style.setProperty('--miya-font', STACK);
        root.classList.add('has-font');
        return true;
      }).catch(() => false);
    });
  }

  function setFont(file) {
    return Promise.resolve().then(() => {
      if (!file) throw new Error('没有选中文件');
      const name = file.name || '自定义字体';
      if (!/\.(ttf|otf|woff2?|ttc)$/i.test(name)) throw new Error('只支持 ttf / otf / woff / woff2');
      if (file.size > 8 * 1024 * 1024) throw new Error('字体超过 8MB，浏览器加载会很慢');
      return file.arrayBuffer().then((buf) => dbPut({
        id: DB_KEY,
        name: name,
        size: file.size,
        type: file.type || '',
        buf: buf,
        ts: Date.now()
      })).then(() => applyFont()).then((ok) => {
        if (!ok) throw new Error('这个字体文件浏览器读不了');
        saveMeta({ name: name, size: file.size });
        return { name: name, size: file.size };
      });
    });
  }

  function clearFont() {
    return dbDel().then(() => {
      offFont();
      saveMeta(null);
      return true;
    });
  }

  /* ---------------- 开机 ---------------- */
  paint();
  applyFont();

  window.MiyaTheme = {
    mode: mode,
    resolved: resolved,
    setMode: setMode,
    paint: paint,
    meta: meta,
    applyFont: applyFont,
    setFont: setFont,
    clearFont: clearFont
  };
})();
