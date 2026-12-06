/* =========================================================
 * main.js —— 内核 / 桌面 / 分页 / 内置小应用
 * 依次包含：ICONS · APP_CONFIG · Miya 内核 · 分页 · 内置应用注册
 * ======================================================= */


/* ================= js\core\icons.js ================= */

/* =========================================================
 * js/core/icons.js
 * 全部图标为内联 SVG 线条（单色），新增应用在这里加一条即可
 * 用法：ICONS.chat  → 返回 svg 字符串
 * =======================================================*/
(function () {
  'use strict';

  const S = (inner, sw) =>
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (sw || 1.3) +
    '" stroke-linecap="round" stroke-linejoin="round">' + inner + '</svg>';

  window.ICONS = {
    /* 桌面 / Dock 应用图标 */
    diary: S('<path d="M6 3.6h10.4a1.6 1.6 0 0 1 1.6 1.6v13.6a1.6 1.6 0 0 1-1.6 1.6H6z"/><path d="M6 3.6v17.2"/><path d="M9.6 8h4.8M9.6 11.4h4.8M9.6 14.8h3"/>'),
    theater: S('<path d="M3.6 8.4a2 2 0 0 1 2-2h12.8a2 2 0 0 1 2 2v1.1a2.6 2.6 0 0 0 0 5.1v1.1a2 2 0 0 1-2 2H5.6a2 2 0 0 1-2-2v-1.1a2.6 2.6 0 0 0 0-5.1z"/><path d="M12 8.6v9.2" stroke-dasharray="1 2.4"/>'),
    mcp: S('<circle cx="12" cy="5.2" r="2.4"/><circle cx="5.4" cy="17.6" r="2.4"/><circle cx="18.6" cy="17.6" r="2.4"/><path d="M10.9 7.4 6.6 15.3M13.1 7.4l4.3 7.9M7.9 17.6h8.2"/>'),
    music: S('<path d="M9.4 17.2V6.4l9.2-2.1v10.6"/><circle cx="6.9" cy="17.3" r="2.5"/><circle cx="16.1" cy="14.9" r="2.5"/>'),
    nest: S('<path d="M4 10.6 12 4l8 6.6v7.9a1.7 1.7 0 0 1-1.7 1.7H5.7A1.7 1.7 0 0 1 4 18.5z"/><path d="M9.8 20.2v-4.9h4.4v4.9"/>'),
    bridge: S('<path d="M3.2 15.4h17.6"/><path d="M3.2 15.4v3.2M20.8 15.4v3.2"/><path d="M4.6 15.4c0-4 3.3-7.2 7.4-7.2s7.4 3.2 7.4 7.2"/><path d="M9 15.4v-4.6M12 15.4V8.2M15 15.4v-4.6"/>'),
    beautify: S('<path d="M12 3.4l1.9 4.6 4.6 1.9-4.6 1.9L12 16.4l-1.9-4.6L5.5 9.9l4.6-1.9z"/><path d="M18.4 15.2l.8 1.9 1.9.8-1.9.8-.8 1.9-.8-1.9-1.9-.8 1.9-.8z"/>'),
    calendar: S('<rect x="3.8" y="5.4" width="16.4" height="14.4" rx="3.2"/><path d="M8 3.6v3.4M16 3.6v3.4M3.8 10.2h16.4"/><path d="M7.8 13.6h2.2M13.8 13.6h2.2M7.8 16.6h2.2"/>'),
    weather: S('<circle cx="9.6" cy="9" r="3.2"/><path d="M9.6 3.4v1.4M9.6 13.2v1.4M4 9H2.6M16.6 9h-1.4M5.6 4.9 4.6 3.9M14.6 3.9l-1 1M5.6 13.1l-1 1"/><path d="M9.4 19.6h7.2a3 3 0 0 0 .2-6 4.2 4.2 0 0 0-7.6-1.1 3.2 3.2 0 0 0 .2 7.1z"/>'),
    market: S('<path d="M4.6 8.4h14.8l-1.3 10.2a1.8 1.8 0 0 1-1.8 1.6H7.7a1.8 1.8 0 0 1-1.8-1.6z"/><path d="M8.8 8.4V6.6a3.2 3.2 0 0 1 6.4 0v1.8"/>'),
    device: S('<rect x="7.4" y="2.8" width="9.2" height="18.4" rx="2.6"/><path d="M10.6 5.4h2.8"/><path d="M11.2 18.4h1.6" stroke-width="1.9"/>'),
    moments: S('<circle cx="12" cy="12" r="8.2"/><circle cx="12" cy="12" r="3"/><path d="M12 3.8v5.2M12 15v5.2M3.8 12h5.2M15 12h5.2"/>'),
    memo: S('<rect x="5.4" y="3.6" width="13.2" height="16.8" rx="3"/><path d="M9 8.4h6M9 12h6M9 15.6h3.4"/>'),

    worldbook: S('<circle cx="12" cy="12" r="8.2"/><ellipse cx="12" cy="12" rx="3.5" ry="8.2"/><path d="M4.2 9.4h15.6M4.2 14.6h15.6"/>'),
    chat: S('<path d="M4.4 12c0-3.6 3.4-6.4 7.6-6.4S19.6 8.4 19.6 12s-3.4 6.4-7.6 6.4c-.9 0-1.7-.12-2.5-.34L5.4 19.4l.9-2.9A6.1 6.1 0 0 1 4.4 12z"/><path d="M9 12h.01M12 12h.01M15 12h.01" stroke-width="1.8"/>'),
    photos: S('<rect x="3.6" y="5" width="16.8" height="14" rx="3.4"/><circle cx="8.6" cy="9.6" r="1.4"/><path d="M4.4 16.4 9.4 12l3.9 3.4 2.6-2.2 3.7 3.2"/>'),
    settings: S('<path d="M4 7h16M4 12h16M4 17h16"/><circle cx="9" cy="7" r="2.1" fill="#f6f7f8" fill-opacity=".95"/><circle cx="15" cy="12" r="2.1" fill="#f6f7f8" fill-opacity=".95"/><circle cx="10" cy="17" r="2.1" fill="#f6f7f8" fill-opacity=".95"/>'),
    forum: S('<path d="M4 6.5h16v9.2H9.4L5.2 19v-3.3H4z"/><path d="M8 10h8M8 12.8h5"/>'),

    /* 界面用图标 */
    back: S('<path d="M15 5 8 12l7 7"/>', 1.5),
    plus: S('<path d="M12 5v14M5 12h14"/>', 1.5),
    send: S('<path d="M4.5 12 20 4.5 15.5 20 12 13.5z"/>', 1.4),
    heart: S('<path d="M12 20s-7-4.4-7-9.2A3.9 3.9 0 0 1 12 8a3.9 3.9 0 0 1 7 2.8C19 15.6 12 20 12 20z"/>'),
    search: S('<circle cx="11" cy="11" r="6.4"/><path d="M16 16l4 4"/>', 1.4),
    chevron: S('<path d="M9 6l6 6-6 6"/>', 1.4),
    star: S('<path d="M12 4.5l2.3 4.9 5.2.7-3.8 3.7.9 5.2-4.6-2.5-4.6 2.5.9-5.2L4.5 10l5.2-.7z"/>', 1.2),

    /* 播放器控制 */
    repeat: S('<path d="M6.4 8h9.8a2.4 2.4 0 0 1 2.4 2.4v1.3"/><path d="M16.2 5.4 19 8l-2.8 2.6"/><path d="M17.6 16H7.8a2.4 2.4 0 0 1-2.4-2.4v-1.3"/><path d="M7.8 18.6 5 16l2.8-2.6"/>', 1.1),
    prev: S('<path d="M17.5 6.2v11.6L9.2 12z"/><path d="M6.8 6.2v11.6"/>', 1.2),
    next: S('<path d="M6.5 6.2v11.6L14.8 12z"/><path d="M17.2 6.2v11.6"/>', 1.2),
    play: S('<path d="M8.4 5.8 18 12l-9.6 6.2z" fill="currentColor" stroke="none"/>', 1.2),
    pause: S('<path d="M9 5.8v12.4M15 5.8v12.4"/>', 1.8),
    list: S('<path d="M4 7h16M4 12h16M4 17h10"/>', 1.2),

    /* 兜底 */
    app: S('<rect x="4.5" y="4.5" width="15" height="15" rx="4"/>')
  };
})();


/* ================= js\core\config.js ================= */

/* =========================================================
 * js/core/config.js
 * 桌面数据配置：小组件内容、桌面图标顺序、Dock 顺序、消息胶囊
 * 想改桌面（换天数、换文案、调图标顺序）只动这里，不用碰结构代码
 * =======================================================*/
window.APP_CONFIG = {

  /* ---------- 纪念日小组件 ---------- */
  widget: {
    since: '2026.07.27',          // 横线上方的日期
    days: 34,                     // 大号数字；想自动算可以改成计算函数
    note: '请继续成为我生命中\n不可或缺的存在。'  // \n 会换成换行
  },

  /* ---------- 桌面图标（按 id 引用已注册的应用，顺序即显示顺序） ---------- */
  desktopApps: ['diary', 'theater', 'bridge', 'music', 'nest', 'market'],

  /* ---------- 桌面第二排（四列小图标） ---------- */
  desktopApps2: ['calendar', 'weather', 'memo', 'device'],

  /* ---------- Dock 图标 ---------- */
  dockApps: ['worldbook', 'chat', 'photos', 'settings'],

  /* ---------- 顶部/底部消息胶囊（side: left / right） ---------- */
  notices: [
    {
      side: 'left',
      avatar: 'a',
      main: '✧ ./ 我在一萬顆星星中找到了你 ✧ ./',
      sub: '✧ stay close to me'
    },
    {
      side: 'right',
      avatar: 'b',
      main: '我們的世界不應該只剩下彼此了嗎 ㅇㅈㅇ',
      sub: '✧ 我们的... 🤍🖤'
    }
  ]
};


/* ================= js\core\boot.js ================= */

/* =========================================================
 * js/core/boot.js
 * 内核：命名空间 / 本地存储 / 应用注册表 / 路由 / 桌面渲染 / 时钟
 * ---------------------------------------------------------
 * 新增一个 App 的完整流程：
 *   1. 写一个 js/modules/xxx.js
 *   2. 在里面调用 Miya.register({ id, name, icon, subtitle, render(host, ctx) })
 *   3. 在 index.html 里加一行 <script src="js/modules/xxx.js"></script>
 *   4. 想出现在桌面/Dock，就在 js/core/config.js 的数组里加上它的 id
 * =======================================================*/
(function () {
  'use strict';

  const CFG = window.APP_CONFIG || {};
  const ICONS = window.ICONS || {};
  const PREFIX = 'miya.';

  /* ---------------- 本地存储 ---------------- */
  const store = {
    get(key, fallback) {
      try {
        const raw = localStorage.getItem(PREFIX + key);
        return raw === null ? fallback : JSON.parse(raw);
      } catch (e) {
        return fallback;
      }
    },
    set(key, value) {
      try { localStorage.setItem(PREFIX + key, JSON.stringify(value)); } catch (e) {}
    },
    del(key) {
      try { localStorage.removeItem(PREFIX + key); } catch (e) {}
    },
    clearAll() {
      try {
        Object.keys(localStorage)
          .filter((k) => k.indexOf(PREFIX) === 0)
          .forEach((k) => localStorage.removeItem(k));
      } catch (e) {}
    }
  };

  /* ---------------- 小工具 ---------------- */
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.prototype.slice.call((root || document).querySelectorAll(sel));
  const pad = (n) => String(n).padStart(2, '0');
  const esc = (s) =>
    String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  const hhmm = (d) => pad(d.getHours()) + ':' + pad(d.getMinutes());

  /* ---------------- 设置项 ---------------- */
  const SETTINGS_DEFAULT = {
    hour12: true,          // 12 小时制
    showNotices: true,     // 桌面消息胶囊
    opaque: false,         // 降低透明度（关毛玻璃）
    typewriter: true,      // 回复逐字显示（角色级可覆盖）
    showStatus: true,      // 状态与内心（角色级可覆盖）
    showThink: false,      // 思维链（角色级可覆盖）
    timeAware: true,       // 把当前时间写进提示词
    historyChars: 3200,    // 每轮发给模型的前文字数上限
    chatTimeout: 60,       // 接口超时（秒），慢模型可以调到 90
    chatRetry: false,      // 超时后是否自动再发一次
    chatStream: true,      // 流式输出：边生成边发气泡
    multiSendGap: 800,     // 连发多条之间的间隔（毫秒）
    anxietyThreshold: 50,  // 焦虑值到这个数，没回就提前追
    wall: ''               // 桌面壁纸 dataURL
  };
  const settings = Object.assign({}, SETTINGS_DEFAULT, store.get('settings', {}));
  function saveSettings() { store.set('settings', settings); }

  function applySettings() {
    document.body.classList.toggle('is-opaque', !!settings.opaque);

    /* 壁纸：有就铺到外壳上，没有就还原成原来的磨砂渐变 */
    const wall = settings.wall || '';
    document.body.classList.toggle('has-wall', !!wall);
    if (wall) {
      document.body.style.setProperty('--wall-img', 'url("' + wall + '")');
      detectWallTone(wall);
    } else {
      document.body.style.removeProperty('--wall-img');
      document.body.classList.remove('wall-dark');
    }

    const ampm = $('#ampm');
    if (ampm) ampm.style.display = settings.hour12 ? '' : 'none';
    renderClock();
  }

  /* 壁纸是深是浅，决定文字用黑还是白（缩到 8×8 取平均亮度） */
  function detectWallTone(src) {
    const img = new Image();
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = 8;
        c.height = 8;
        const g = c.getContext('2d');
        g.drawImage(img, 0, 0, 8, 8);
        const d = g.getImageData(0, 0, 8, 8).data;
        let sum = 0;
        let n = 0;
        for (let i = 0; i < d.length; i += 4) {
          sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
          n++;
        }
        document.body.classList.toggle('wall-dark', n > 0 && sum / n < 142);
      } catch (e) {
        document.body.classList.remove('wall-dark');
      }
    };
    img.onerror = () => document.body.classList.remove('wall-dark');
    img.src = src;
  }

  /* ---------------- 时钟 ---------------- */
  const WEEK = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
  function renderClock() {
    const d = new Date();
    const $clock = $('#clock');
    if (!$clock) return;
    let h = d.getHours();
    let text;
    if (settings.hour12) {
      const suffix = h >= 12 ? 'PM' : 'AM';
      h = h % 12 || 12;
      $('#ampm').textContent = suffix;
      text = h + ':' + pad(d.getMinutes());
    } else {
      $('#ampm').textContent = '';
      text = pad(h) + ':' + pad(d.getMinutes());
    }
    $clock.textContent = text;
    $('#ymd').textContent = d.getFullYear() + '.' + pad(d.getMonth() + 1) + '.' + pad(d.getDate());
    $('#weekday').textContent = WEEK[d.getDay()];

    /* 桌面顶屏时钟：大号数字 + 月日星期 */
    const big = $('#hc-time');
    if (big) big.textContent = pad(d.getHours()) + ':' + pad(d.getMinutes());
    const bigDate = $('#hc-date');
    if (bigDate) {
      bigDate.textContent = (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + WEEK[d.getDay()].replace('星期', '周');
    }
  }

  /* ---------------- 接口配置（对话 / 生图 / 语音） ----------------
     存在本机 localStorage，前端可以直接改；留空就用 Netlify 环境变量那套。
     chat 的请求会把它带在 body.api 里，由后端函数覆盖环境变量。 */
  const API_KEYS = { chat: 'api.chat', image: 'api.image', voice: 'api.voice' };

  const api = {
    get(kind) {
      const d = store.get(API_KEYS[kind] || API_KEYS.chat, null);
      return (d && typeof d === 'object') ? d : {};
    },
    set(kind, val) {
      store.set(API_KEYS[kind] || API_KEYS.chat, val || {});
    },
    clear(kind) {
      store.del(API_KEYS[kind] || API_KEYS.chat);
    },
    /* 三项都填了才算一次完整配置 */
    ready(kind) {
      const c = api.get(kind);
      return !!(String(c.baseUrl || '').trim() && String(c.apiKey || '').trim());
    }
  };

  /* ---------------- 应用注册表 ---------------- */
  const registry = new Map();
  const state = { currentApp: null };

  const Miya = {
    version: '1.0.0',
    store,
    api,
    state,
    settings,
    saveSettings,
    $, $$, esc, pad, hhmm,
    ICONS,

    register(app) {
      if (!app || !app.id || typeof app.render !== 'function') {
        console.warn('[Miya] register 失败：缺少 id 或 render', app);
        return;
      }
      registry.set(app.id, app);
    },
    getApp(id) { return registry.get(id); },
    listApps() { return Array.from(registry.values()); },
    unregister(id) { registry.delete(id); },

    openApp(id, back) {
      /* back：打开后按返回键回到哪一页，例如从应用市场进小程序就回市场 */
      Miya._backTo = (typeof back === 'string' && back) ? back : '';
      const next = '#/app/' + id;
      if (location.hash === next) mountApp(id, '');
      else location.hash = next;
    },
    closeApp() {
      const back = Miya._backTo || '';
      Miya._backTo = '';
      const home = back || '#/';
      if (location.hash && location.hash !== home) location.hash = home;
      else unmountApp();
    },
    refreshDesktop() { renderDesktop(); },
    applySettings,
    toast
  };
  window.Miya = Miya;

  /* ---------------- 轻提示 ---------------- */
  let toastTimer = null;
  function toast(text, ms) {
    const box = $('#global-modal-container');
    if (!box) return;
    let node = $('.toast', box);
    if (!node) {
      node = document.createElement('div');
      node.className = 'toast';
      box.appendChild(node);
    }
    node.textContent = text;
    requestAnimationFrame(() => node.classList.add('is-show'));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => node.classList.remove('is-show'), ms || 1600);
  }

  /* ---------------- 桌面渲染 ---------------- */
  /* ---------------- 桌面卡片：本地内容 + 纪念日 ---------------- */
  const HOME_KEY = 'home.card.v1';

  function ymdOf(d) {
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function homeCard() {
    const raw = store.get(HOME_KEY, null) || {};
    const out = {
      since: typeof raw.since === 'string' ? raw.since : '',
      note: typeof raw.note === 'string' ? raw.note : '',
      line: typeof raw.line === 'string' && raw.line ? raw.line : 'Be with you',
      photoA: '',
      photoB: '',
      shot1: '',
      shot2: '',
      shot3: '',
      face: '',
      cap1: '',
      cap2: '',
      cap3: '',
      pillA: '',
      pillB: ''
    };
    ['photoA', 'photoB', 'shot1', 'shot2', 'shot3', 'face', 'cap1', 'cap2', 'cap3', 'pillA', 'pillB'].forEach((k) => {
      if (typeof raw[k] === 'string') out[k] = raw[k];
    });
    return out;
  }

  function saveHomeCard(patch) {
    const next = Object.assign(homeCard(), patch || {});
    store.set(HOME_KEY, next);
    return next;
  }

  /* 日历里勾了「显示在主屏幕」的纪念日：取离今天最近的一条过去日期，没有就取最近的将来 */
  function annivOf() {
    const all = store.get('calendar.plans.v1', null);
    if (!all || typeof all !== 'object') return null;
    const today = ymdOf(new Date());
    let past = null;
    let future = null;
    Object.keys(all).forEach((owner) => {
      const weeks = all[owner];
      if (!weeks || typeof weeks !== 'object') return;
      Object.keys(weeks).forEach((ws) => {
        const box = weeks[ws];
        const items = Array.isArray(box) ? box : (box && Array.isArray(box.items) ? box.items : null);
        if (!items) return;
        items.forEach((it) => {
          if (!it || it.kind !== 'anniv' || it.show === false || !it.date) return;
          if (it.date <= today) {
            if (!past || it.date > past.date) past = it;
          } else if (!future || it.date < future.date) future = it;
        });
      });
    });
    return past || future || null;
  }

  function daysSince(dateStr) {
    const a = new Date(String(dateStr) + 'T00:00:00');
    if (isNaN(a.getTime())) return 0;
    const b = new Date();
    b.setHours(0, 0, 0, 0);
    return Math.max(0, Math.round((b - a) / 86400000));
  }

  function annivDays() {
    const a = annivOf();
    if (a && a.date) return daysSince(a.date);
    return Number((CFG.widget && CFG.widget.days) || 0);
  }

  function widgetHTML() {
    const w = CFG.widget || {};
    const card = homeCard();
    const anniv = annivOf();
    const since = (anniv && anniv.date) ? anniv.date : (card.since || w.since || '');
    const note = esc(card.note || w.note || '').split('\\n').join('<br>').split('\n').join('<br>');
    const photoA = card.photoA ? '<img src="' + card.photoA.replace(/"/g, '&quot;') + '" alt="">' : '';
    const photoB = card.photoB ? '<img src="' + card.photoB.replace(/"/g, '&quot;') + '" alt="">' : '';
    return [
      '<article class="glass-card widget-anniv">',
      '  <div class="anniv-top">',
      '    <span class="avatar avatar-a' + (card.photoA ? ' has-photo' : '') + '" role="button" tabindex="0" data-photo="photoA" aria-label="换成你选的图片">' + photoA + '</span>',
      '    <div class="wave">',
      '      <span class="since' + (anniv ? ' is-locked' : '') + '"' + (anniv ? '' : ' data-edit="since"') + '>' + esc(since) + '</span>',
      '      <svg viewBox="0 0 80 20" preserveAspectRatio="none" aria-hidden="true">',
      '        <path d="M1 10 H30 l3 -7 l4.5 14 l4 -11 l3 4 H79" fill="none" stroke="#9aa0a6" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>',
      '        <circle cx="1" cy="10" r="1.4" fill="#b9bec3"/>',
      '        <circle cx="79" cy="10" r="1.4" fill="#b9bec3"/>',
      '      </svg>',
      '    </div>',
      '    <span class="avatar avatar-b' + (card.photoB ? ' has-photo' : '') + '" role="button" tabindex="0" data-photo="photoB" aria-label="换成你选的图片">' + photoB + '</span>',
      '  </div>',
      '  <div class="anniv-count">',
      '    <span class="num" data-days>0</span>',
      '    <span class="unit">Days<br>Together</span>',
      '  </div>',
      '  <p class="anniv-note" data-edit="note">' + note + '</p>',
      '</article>'
    ].join('');
  }

  function iconHTML(app) {
    const key = app.icon || app.id;
    /* 自定义 App 的图标是 dataURL（装的时候从包里取或生成的），直接当图片用 */
    if (typeof key === 'string' && key.indexOf('data:') === 0) {
      return '<img class="icon-img" src="' + String(key).replace(/"/g, '&quot;') + '" alt="">';
    }
    return ICONS[key] || ICONS.app;
  }

  function appButtonHTML(app, variant) {
    const cls = variant === 'dock' ? 'dock-item' : 'app';
    const labelCls = variant === 'dock' ? 'dock-label' : 'label';
    return [
      '<button class="' + cls + '" type="button" data-app="' + esc(app.id) + '" aria-label="' + esc(app.name) + '">',
      '  <span class="icon">' + iconHTML(app) + '</span>',
      '  <span class="' + labelCls + '">' + esc(app.name) + '</span>',
      '</button>'
    ].join('');
  }

  function collectApps(ids) {
    return (ids || [])
      .map((id) => registry.get(id))
      .filter(Boolean);
  }

  function noticesHTML() {
    const card = homeCard();
    return (CFG.notices || []).map((n, i) => {
      const right = n.side === 'right';
      /* 上下两个胶囊按位置取图：pillA / pillB */
      const key = i ? 'pillB' : 'pillA';
      const val = card[key] || '';
      return [
        '<div class="capsule' + (right ? ' flip' : '') + '" data-app="' + esc(n.app || 'chat') + '" role="button" tabindex="0">',
        '  <span class="avatar avatar-' + esc(n.avatar || 'a') + (val ? ' has-photo' : '') +
          '" role="button" tabindex="0" data-photo="' + key + '" aria-label="换成你选的图片">' +
          (val ? '<img src="' + String(val).replace(/"/g, '&quot;') + '" alt="">' : '') + '</span>',
        '  <span class="cap-text">',
        '    <span class="cap-main">' + esc(n.main) + '</span>',
        '    <span class="cap-sub">' + esc(n.sub) + '</span>',
        '  </span>',
        '</div>'
      ].join('');
    }).join('');
  }

  function renderDesktop() {
    const widgetArea = $('#widget-area');
    const grid = $('#app-grid');
    const dock = $('#dock');
    const noticeArea = $('#notice-area');
    if (!grid || !dock) return;

    if (widgetArea) widgetArea.innerHTML = widgetHTML();
    const line = $('#hc-line');
    if (line && !line.isContentEditable) line.textContent = homeCard().line;
    grid.innerHTML = collectApps(CFG.desktopApps).map((a) => appButtonHTML(a, 'app')).join('');
    const grid2 = $('#app-grid-2');
    if (grid2) grid2.innerHTML = collectApps(CFG.desktopApps2).map((a) => appButtonHTML(a, 'app')).join('');
    dock.innerHTML = collectApps(CFG.dockApps).map((a) => appButtonHTML(a, 'dock')).join('');
    if (noticeArea) {
      noticeArea.innerHTML = settings.showNotices ? noticesHTML() : '';
    }

    animateDays();
  }

  /* 数字从 0 滚到目标值 */
  function animateDays() {
    const node = $('[data-days]');
    if (!node) return;
    const target = annivDays();
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      node.textContent = target;
      return;
    }
    let startTime = null;
    function frame(t) {
      if (startTime === null) startTime = t;
      const p = Math.min(1, (t - startTime) / 1100);
      const eased = 1 - Math.pow(1 - p, 3);
      node.textContent = Math.round(target * eased);
      if (p < 1) requestAnimationFrame(frame);
      else node.textContent = target;
    }
    requestAnimationFrame(frame);
  }

  /* ---------------- App 挂载 / 卸载 ---------------- */
  /* 打开 App 时把「分页 + Dock + 圆点」整体压暗后移 */
  function setShellBehind(on) {
    ['#pager', '#dock', '#pager-dots'].forEach(function (sel) {
      const node = $(sel);
      if (node) node.classList.toggle('behind', on);
    });
  }

  function mountApp(id, param) {
    const app = registry.get(id);
    if (!app) {
      toast('这个应用还没安装');
      return;
    }
    state.currentApp = id;

    /* 切到别的 App 时，把「聊天整屏接管」的状态清掉 */
    const appShell = $('#app-view-container');
    if (appShell) appShell.classList.remove('is-chat-full');

    $('#app-view-title').textContent = app.name || id;
    $('#app-view-sub').textContent = app.subtitle || '';
    $('#app-view-actions').innerHTML = '';

    const body = $('#app-view-body');
    body.innerHTML = '';
    body.scrollTop = 0;

    const host = document.createElement('div');
    host.className = 'app-page';
    body.appendChild(host);

    try {
      app.render(host, { param: param || '', app: app, body: body });
    } catch (err) {
      console.error('[Miya] 应用渲染出错：' + id, err);
      host.innerHTML = '<p class="empty-hint">页面加载失败了…</p>';
    }

    const container = $('#app-view-container');
    container.classList.add('is-open');
    container.setAttribute('aria-hidden', 'false');
    setShellBehind(true);
  }

  function unmountApp() {
    state.currentApp = null;
    const container = $('#app-view-container');
    container.classList.remove('is-open');
    container.setAttribute('aria-hidden', 'true');
    setShellBehind(false);
    setTimeout(() => {
      if (!state.currentApp) $('#app-view-body').innerHTML = '';
    }, 340);
  }

  /* ---------------- 路由：#/ ←→ #/app/<id> ---------------- */
  function route() {
    const hash = location.hash || '#/';
    const m = hash.match(/^#\/app\/([A-Za-z0-9_-]+)(?:\/(.*))?$/);
    if (m) mountApp(m[1], decodeURIComponent(m[2] || ''));
    else unmountApp();
  }

  function bindEvents() {
    /* 图标 / 胶囊点击（事件委托，无需给每个按钮绑定） */
    document.addEventListener('click', (e) => {
      /* 图片是头像的话只管换图，不进 app */
      if (e.target.closest && e.target.closest('[data-photo]')) return;
      const trigger = e.target.closest('[data-app]');
      if (trigger) {
        e.preventDefault();
        Miya.openApp(trigger.dataset.app);
      }
    });

    /* 键盘可访问 */
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && document.activeElement && document.activeElement.dataset &&
        document.activeElement.dataset.app && !document.activeElement.dataset.photo) {
        Miya.openApp(document.activeElement.dataset.app);
      }
      if (e.key === 'Escape' && state.currentApp) Miya.closeApp();
    });

    const back = $('#app-back');
    if (back) back.addEventListener('click', () => Miya.closeApp());

    bindHomeEditing();
    window.addEventListener('hashchange', route);
  }

  /* ---------------- 桌面卡片：换图 / 长按改字 ---------------- */
  /* 图片压到 320px 正方形，存成 dataURL，避免把 localStorage 占满 */
  function shrinkImage(file, size) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onerror = reject;
      fr.onload = () => {
        const img = new Image();
        img.onerror = reject;
        img.onload = () => {
          const c = document.createElement('canvas');
          c.width = size;
          c.height = size;
          const g = c.getContext('2d');
          const side = Math.min(img.width, img.height);
          const sx = (img.width - side) / 2;
          const sy = (img.height - side) / 2;
          g.drawImage(img, sx, sy, side, side, 0, 0, size, size);
          try {
            resolve(c.toDataURL('image/jpeg', 0.86));
          } catch (err) {
            reject(err);
          }
        };
        img.src = String(fr.result);
      };
      fr.readAsDataURL(file);
    });
  }

  function pickPhoto(key) {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.addEventListener('change', () => {
      const f = input.files && input.files[0];
      if (!f) return;
      const big = key === 'shot1' || key === 'shot2' || key === 'shot3' || key === 'face';
      shrinkImage(f, big ? 640 : 320).then((data) => {
        const patch = {};
        patch[key] = data;
        saveHomeCard(patch);
        refreshHome();
        toast('换好了');
      }).catch(() => toast('这张图读不出来'));
    });
    input.click();
  }

  /* 第二页的图（拍立得 / 大头像）是静态节点，换图后把 src 顶上去 */
  function applyHomePhotos() {
    const card = homeCard();
    $$('[data-photo]').forEach((el) => {
      const key = el.dataset.photo;
      if (!key || key === 'photoA' || key === 'photoB') return;
      const val = card[key];
      if (!val) return;
      let img = el.tagName === 'IMG' ? el : el.querySelector('img');
      if (!img && val) { img = document.createElement('img'); img.alt = ''; el.appendChild(img); }
      if (img) img.src = val;
      el.classList.add('has-photo');
    });
    ['cap1', 'cap2', 'cap3'].forEach((k) => {
      const el = $('[data-edit="' + k + '"]');
      if (el && card[k] && !el.isContentEditable) el.textContent = card[k];
    });
  }

  /* 改完桌面卡片只重画这一块，别整页闪 */
  function refreshHome() {
    const widgetArea = $('#widget-area');
    if (widgetArea) widgetArea.innerHTML = widgetHTML();
    const days = $('[data-days]');
    if (days) days.textContent = annivDays();
    const line = $('#hc-line');
    if (line && !line.isContentEditable) line.textContent = homeCard().line;
    applyHomePhotos();
  }

  /* 长按 480ms 进入原地编辑，回车或失焦保存 */
  function startEdit(node) {
    const field = node.dataset.edit;
    if (!field) return;
    if (node.isContentEditable) return;
    node.classList.add('is-editing');
    node.setAttribute('contenteditable', 'plaintext-only');
    node.focus();
    const range = document.createRange();
    range.selectNodeContents(node);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);

    const finish = (save) => {
      node.removeEventListener('keydown', onKey);
      node.removeEventListener('blur', onBlur);
      node.removeAttribute('contenteditable');
      node.classList.remove('is-editing');
      if (!save) { refreshHome(); return; }
      /* 短句那行有 text-transform:uppercase，innerText 会被转成大写，只有多行的 note 才用 innerText */
      const raw = field === 'note' ? (node.innerText || '') : (node.textContent || '');
      const text = raw.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
      const patch = {};
      patch[field] = text;
      if (field === 'line' && !text) patch.line = 'Be with you';
      saveHomeCard(patch);
      refreshHome();
      toast('改好了');
    };
    const onKey = (e) => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); finish(true); }
      if (e.key === 'Escape') { e.preventDefault(); finish(false); }
    };
    const onBlur = () => finish(true);
    node.addEventListener('keydown', onKey);
    node.addEventListener('blur', onBlur);
  }

  function bindHomeEditing() {
    let timer = null;
    let longPressed = false;
    const host = $('#desktop');

    document.addEventListener('pointerdown', (e) => {
      const node = e.target.closest && e.target.closest('[data-edit]');
      if (!node || node.isContentEditable) return;
      longPressed = false;
      clearTimeout(timer);
      timer = setTimeout(() => {
        longPressed = true;
        startEdit(node);
      }, 480);
    });

    document.addEventListener('pointerup', () => clearTimeout(timer));
    document.addEventListener('pointercancel', () => clearTimeout(timer));

    document.addEventListener('click', (e) => {
      if (longPressed) { longPressed = false; return; }
      const photo = e.target.closest && e.target.closest('[data-photo]');
      if (photo) { e.preventDefault(); pickPhoto(photo.dataset.photo); }
    });

    document.addEventListener('keydown', (e) => {
      const photo = e.target.closest && e.target.closest('[data-photo]');
      if (photo && e.key === 'Enter') { e.preventDefault(); pickPhoto(photo.dataset.photo); }
    });

    /* 日历那边存了新的纪念日，回到桌面要重算天数 */
    window.addEventListener('miya:anniv-updated', () => {
      if (host) renderDesktop();
    });
  }

  /* ---------------- 启动 ---------------- */
  function boot() {
    applySettings();
    renderDesktop();
    applyHomePhotos();
    bindEvents();
    setInterval(renderClock, 5000);
    route();

    const splash = $('#splash-screen');
    if (splash) {
      setTimeout(() => splash.classList.add('is-gone'), 700);
      setTimeout(() => splash.remove(), 1500);
    }

    console.log('%c Miya 小手机已启动 v' + Miya.version, 'color:#5e636a');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();


/* ================= js\core\pages.js ================= */

/* =========================================================
 * js/core/pages.js
 * 分页：横向 scroll-snap 滑动 + 圆点点击切换 + 播放器交互
 * ---------------------------------------------------------
 * 新增一页只需：
 *   1. 在 index.html 的 #pager 里加一个 <section class="page">…</section>
 *   2. 在 #pager-dots 里加一个 <button class="dot" data-page="2">
 *   3. 加一份 css/pageN.css
 * =======================================================*/
(function () {
  'use strict';

  const pager = document.getElementById('pager');
  const dots = Array.prototype.slice.call(document.querySelectorAll('.dot[data-page]'));

  if (!pager) return;

  const pageWidth = () => pager.clientWidth || 1;
  const currentIndex = () => Math.round(pager.scrollLeft / pageWidth());

  function setActive(index) {
    dots.forEach((dot, i) => {
      dot.classList.toggle('is-active', i === index);
      dot.setAttribute('aria-selected', i === index ? 'true' : 'false');
    });
  }

  function goPage(index, smooth) {
    const max = Math.max(0, dots.length - 1);
    const target = Math.min(Math.max(index, 0), max);
    const left = target * pageWidth();
    pager.scrollTo({
      left: left,
      behavior: smooth === false ? 'auto' : 'smooth'
    });
    setActive(target);

    /* 兜底：某些环境（后台标签、无动画帧）平滑滚动不生效时直接对齐 */
    setTimeout(() => {
      if (Math.abs(pager.scrollLeft - left) > 4) pager.scrollLeft = left;
    }, 480);
  }

  /* 圆点点击 */
  dots.forEach((dot, i) => {
    dot.addEventListener('click', () => goPage(i));
  });

  /* 手指 / 触控板滑动时同步圆点 */
  let raf = null;
  pager.addEventListener('scroll', () => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = null;
      setActive(currentIndex());
    });
  }, { passive: true });

  /* 键盘左右切换（焦点在页面上时） */
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const active = document.activeElement;
    if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) return;
    goPage(currentIndex() + (e.key === 'ArrowRight' ? 1 : -1));
  });

  /* 窗口尺寸变化时重新对齐当前页，避免停在半页 */
  window.addEventListener('resize', () => goPage(currentIndex(), false));

  /* ---------------- 播放器：填充图标 + 播放状态 ---------------- */
  const ICONS = window.ICONS || {};
  document.querySelectorAll('[data-icon]').forEach((node) => {
    const name = node.dataset.icon;
    if (ICONS[name]) node.innerHTML = ICONS[name];
  });

  const playBtn = document.querySelector('[data-play]');
  const player = document.querySelector('.player');
  if (playBtn && player) {
    const sync = () => {
      const playing = player.classList.contains('is-playing');
      playBtn.innerHTML = ICONS[playing ? 'pause' : 'play'] || '';
      playBtn.setAttribute('aria-label', playing ? '暂停' : '播放');
    };
    sync();
    playBtn.addEventListener('click', () => {
      player.classList.toggle('is-playing');
      sync();
    });
  }

  /* 进度条：点击轨道跳转（纯前端演示，按百分比改宽度与滑块位置） */
  const track = document.querySelector('.bar-track');
  if (track) {
    track.addEventListener('click', (e) => {
      const rect = track.getBoundingClientRect();
      const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
      const fill = track.querySelector('.bar-fill');
      const knob = track.querySelector('.bar-knob');
      if (fill) fill.style.width = ratio * 100 + '%';
      if (knob) knob.style.left = ratio * 100 + '%';
    });
  }

  /* 暴露给其他模块 / 控制台调试 */
  window.Miya = window.Miya || {};
  window.Miya.goPage = goPage;
  window.Miya.currentPage = currentIndex;
})();


/* ================= 内置小应用（相册 / 日记 / 剧场 / 现实桥 / 音乐 / 小家 / 美化 / 日历 / 天气 / 应用市场 / 查手机 / 朋友圈 / 备忘录） ================= */

/* =========================================================
 * js/modules/collections.js
 * 轻量「内容型」应用：相册 / 日记 / 剧场 / 现实桥 / 音乐 / 小家 / 美化 / 日历 / 天气 / 应用市场 / 查手机 / 朋友圈 / 备忘录
 * 每个应用结构相同：一份数据 + 一个 render，方便照着复制新的 App
 * =======================================================*/
(function () {
  'use strict';

  /* ---------------- 相册 ---------------- */
  const PHOTOS = [
    { emoji: '☾', bg: 'linear-gradient(150deg,#e9ebee,#cfd3d7)' },
    { emoji: '✧', bg: 'linear-gradient(150deg,#f1f2f4,#d6dade)' },
    { emoji: '🪟', bg: 'linear-gradient(150deg,#e3e6e9,#c2c7cc)' },
    { emoji: '☂', bg: 'linear-gradient(150deg,#dfe2e6,#c8ccd1)' },
    { emoji: '♡', bg: 'linear-gradient(150deg,#eceef0,#d2d6da)' },
    { emoji: '🌙', bg: 'linear-gradient(150deg,#e6e8eb,#bfc4c9)' },
    { emoji: '🕯', bg: 'linear-gradient(150deg,#eff0f2,#d8dcdf)' },
    { emoji: '☕', bg: 'linear-gradient(150deg,#e2e5e8,#cbd0d5)' },
    { emoji: '✿', bg: 'linear-gradient(150deg,#e8eaec,#cdd2d6)' }
  ];

  /* ---------------- 日记 ---------------- */
  const DIARY = [
    { date: '2026.12.02', title: '第 34 天', text: '今天把桌面上多余的图标都删了。剩下的每一个，都指向你。' },
    { date: '2026.11.28', title: '很轻的一场雨', text: '下班路上没有打伞，走到楼下的时候发现衣服刚好湿透一半，像被谁轻轻拍了一下。' },
    { date: '2026.11.11', title: '关于安静', text: '原来安静不是没有声音，是所有的声音都不需要回答。' }
  ];

  /* ---------------- 剧场 ---------------- */
  const SHOWS = [
    { emoji: '🎬', title: '雨落在窗纱上', meta: '第 1 集 · 24 分钟' },
    { emoji: '🎭', title: '两个人的房间', meta: '第 2 集 · 31 分钟' },
    { emoji: '🎞', title: '一万颗星星', meta: '第 3 集 · 18 分钟' },
    { emoji: '📽', title: '晚安之后', meta: '第 4 集 · 26 分钟' }
  ];

  /* ---------------- 现实桥 ---------------- */
  const BRIDGES = [
    { name: '窗边的灯', desc: '客厅 · 暖白 30%', on: true },
    { name: '卧室音箱', desc: '正在播放：First Love Letter', on: true },
    { name: '门锁', desc: '已上锁 · 22:41', on: true },
    { name: '天气传感器', desc: '室外 4°C · 有风', on: true },
    { name: '相机', desc: '等待授权', on: false }
  ];

  /* ---------------- 音乐 ---------------- */
  const TRACKS = [
    { name: '窗纱', artist: '灰色噪点' },
    { name: '第 34 天', artist: '室内乐小队' },
    { name: 'Two Hearts, One Cable', artist: 'Monochrome' },
    { name: '晚安之后', artist: '无声电影' }
  ];

  const html = (arr) => arr.join('');

  /* ============ 相册 ============ */
  Miya.register({
    id: 'photos',
    name: '相册',
    icon: 'photos',
    subtitle: '共 ' + PHOTOS.length + ' 张照片',
    render(host) {
      host.innerHTML = html([
        '<p class="section-title">全部照片</p>',
        '<div class="photo-grid">',
        PHOTOS.map((p) => '<div class="photo" style="background:' + p.bg + '">' + p.emoji + '</div>').join(''),
        '</div>',
        '<p class="empty-hint">点开可以放大（示例页暂未实现）</p>'
      ]);
    }
  });

  /* ============ 日记 ============ */
  Miya.register({
    id: 'diary',
    name: '日记',
    icon: 'diary',
    subtitle: '共 ' + DIARY.length + ' 篇',
    render(host) {
      host.innerHTML = html([
        '<p class="section-title">最近</p>',
        DIARY.map((d) => html([
          '<article class="glass-card diary-item">',
          '  <span class="diary-date">' + Miya.esc(d.date) + '</span>',
          '  <h3>' + Miya.esc(d.title) + '</h3>',
          '  <p>' + Miya.esc(d.text) + '</p>',
          '</article>'
        ])).join('')
      ]);
    }
  });

  /* ============ 剧场 ============ */
  Miya.register({
    id: 'theater',
    name: '剧场',
    icon: 'theater',
    subtitle: '在播 ' + SHOWS.length + ' 部',
    render(host) {
      host.innerHTML = html([
        '<p class="section-title">正在播放</p>',
        '<div class="poster-row">',
        SHOWS.map((s) => html([
          '<div class="poster">',
          '  <div class="poster-cover">' + s.emoji + '</div>',
          '  <div class="poster-meta"><span>' + Miya.esc(s.title) + '</span><em>' + Miya.esc(s.meta) + '</em></div>',
          '</div>'
        ])).join(''),
        '</div>',
        '<p class="section-title">继续观看</p>',
        '<div class="glass-card" style="padding:14px">',
        '  <p class="post-body" style="margin:0">上次看到《雨落在窗纱上》第 12 分钟，窗外的光刚好暗下来。</p>',
        '</div>'
      ]);
    }
  });

  /* ============ 现实桥 ============ */
  Miya.register({
    id: 'bridge',
    name: '现实桥',
    icon: 'bridge',
    subtitle: '现实里的接口',
    render(host) {
      host.innerHTML = html([
        '<p class="section-title">已连接</p>',
        BRIDGES.map((s) => html([
          '<div class="glass-card server-row">',
          '  <span class="dot' + (s.on ? ' on' : '') + '"></span>',
          '  <span class="server-main">',
          '    <span class="server-name">' + Miya.esc(s.name) + '</span>',
          '    <span class="server-desc">' + Miya.esc(s.desc) + '</span>',
          '  </span>',
          '  <span class="tagline">' + (s.on ? '已连接' : '未连接') + '</span>',
          '</div>'
        ])).join(''),
        '<p class="empty-hint">示例数据，接真实设备时替换 BRIDGES 即可</p>'
      ]);
    }
  });

  /* ============ 音乐 ============ */
  Miya.register({
    id: 'music',
    name: '音乐',
    icon: 'music',
    subtitle: '正在播放',
    render(host) {
      host.innerHTML = html([
        '<div class="glass-card now-playing">',
        '  <div class="disc"></div>',
        '  <div class="np-main">',
        '    <h3>窗纱</h3>',
        '    <p>灰色噪点 · 室内乐</p>',
        '    <div class="track"><span>01:48</span><div class="bar"><i></i></div><span>03:52</span></div>',
        '  </div>',
        '</div>',
        '<p class="section-title">播放列表</p>',
        TRACKS.map((t, i) => html([
          '<div class="glass-card track-row">',
          '  <span class="idx">' + (i + 1) + '</span>',
          '  <span class="name">' + Miya.esc(t.name) + '</span>',
          '  <span class="tagline">' + Miya.esc(t.artist) + '</span>',
          '</div>'
        ])).join('')
      ]);
    }
  });

  /* ============ 小家 ============ */
  Miya.register({
    id: 'nest',
    name: '小家',
    icon: 'nest',
    subtitle: '我们的房间',
    render(host) {
      host.innerHTML = html([
        '<div class="stat-grid">',
        '  <div class="glass-card stat-card"><b>34</b><span>一起的天数</span></div>',
        '  <div class="glass-card stat-card"><b>128</b><span>说过晚安</span></div>',
        '  <div class="glass-card stat-card"><b>9</b><span>共同照片</span></div>',
        '  <div class="glass-card stat-card"><b>1</b><span>正在听同一首</span></div>',
        '</div>',
        '<p class="section-title">房间留言</p>',
        '<div class="glass-card entry">',
        '  <h3>灯不用关</h3>',
        '  <p>留一盏就好，万一你半夜醒了，还能看见我在。</p>',
        '  <span class="tagline">✧ stay close to me</span>',
        '</div>'
      ]);
    }
  });
  /* ============ 美化 ============ */
  /* 原来这里有个只换主题名的占位页，桌面上那个位置现在换成了应用市场。
     要真的做主题，改 css 里的 --edge / --glass-* 变量，别再放一个空壳。 */

  /* ============ 日历 ============ */
  Miya.register({
    id: 'calendar',
    name: '日历',
    icon: 'calendar',
    subtitle: '2026 年 12 月',
    render(host) {
      const week = ['日', '一', '二', '三', '四', '五', '六'];
      const first = new Date(2026, 11, 1).getDay();
      const days = 31;
      let cells = '';
      for (let i = 0; i < first; i++) cells += '<span style="height:26px"></span>';
      for (let d = 1; d <= days; d++) {
        const today = d === 2;
        cells += '<span style="height:26px;display:grid;place-items:center;font-size:10px;border-radius:9px;' +
          (today ? 'background:#26282b;color:#fff;font-weight:500;' : 'color:#5e636a;') + '">' + d + '</span>';
      }
      host.innerHTML = html([
        '<div class="glass-card" style="padding:14px 12px">',
        '  <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:2px;margin-bottom:6px">',
        week.map((w) => '<span style="text-align:center;font-size:8.5px;letter-spacing:.5px;color:#a8adb2">' + w + '</span>').join(''),
        '  </div>',
        '  <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:2px">' + cells + '</div>',
        '</div>',
        '<p class="section-title">今天</p>',
        '<div class="glass-card entry">',
        '  <h3>12 月 2 日 · 星期三</h3>',
        '  <p>22:30 一起听 · 23:00 晚安</p>',
        '  <span class="tagline">还有 2 件</span>',
        '</div>'
      ]);
    }
  });

  /* ============ 天气 ============ */
  /* 真的在 js/weather.js：和风天气取数 + 第二页小组件 + 天气 App，
     这里不再放静态示例。 */

  /* ============ 应用市场 ============ */
  /* 真的在 js/market.js：从 .html / .zip 装小程序，沙盒 iframe 里跑，
     装完落到桌面。这个文件里不再放占位数据了。 */

  /* ============ 查手机 ============ */
  Miya.register({
    id: 'device',
    name: '查手机',
    icon: 'device',
    subtitle: '设备状态',
    render(host) {
      host.innerHTML = html([
        '<div class="stat-grid">',
        '  <div class="glass-card stat-card"><b>86%</b><span>电量</span></div>',
        '  <div class="glass-card stat-card"><b>41.2G</b><span>剩余空间</span></div>',
        '  <div class="glass-card stat-card"><b>3</b><span>后台应用</span></div>',
        '  <div class="glass-card stat-card"><b>28ms</b><span>网络延迟</span></div>',
        '</div>',
        '<p class="section-title">最近使用</p>',
        '<div class="glass-card entry">',
        '  <h3>音乐 · 22:41</h3>',
        '  <p>连续播放 1 小时 12 分，音量 30%。</p>',
        '  <span class="tagline">电池温度正常</span>',
        '</div>'
      ]);
    }
  });

  /* ============ 朋友圈 ============ */
  const FEED = [
    { who: '晴。', time: '2 小时前', text: '窗纱换了新的，光落下来的样子也变了。', tag: '♡ 3 · 评论 1' },
    { who: '未知', time: '昨天 23:58', text: '晚安。今天也数到了一万颗。', tag: '♡ 1' }
  ];
  Miya.register({
    id: 'moments',
    name: '朋友圈',
    icon: 'moments',
    subtitle: '只有我们两个人',
    render(host) {
      host.innerHTML = html([
        FEED.map((f) => html([
          '<article class="glass-card entry">',
          '  <h3>' + Miya.esc(f.who) + ' · ' + Miya.esc(f.time) + '</h3>',
          '  <p>' + Miya.esc(f.text) + '</p>',
          '  <span class="tagline">' + Miya.esc(f.tag) + '</span>',
          '</article>'
        ])).join(''),
        '<p class="empty-hint">示例动态，接真实数据时改 FEED</p>'
      ]);
    }
  });

  /* ============ 备忘录 ============ */
  const MEMOS = [
    { title: '买的东西', text: '窗纱夹、暖白灯泡 ×2、咖啡豆' },
    { title: '想说的话', text: '下次见面的时候，把那句没说完的说完。' },
    { title: '歌单', text: 'First Love Letter / 窗纱 / 晚安之后' }
  ];
  Miya.register({
    id: 'memo',
    name: '备忘录',
    icon: 'memo',
    subtitle: '共 ' + MEMOS.length + ' 条',
    render(host) {
      host.innerHTML = html([
        '<p class="section-title">全部</p>',
        MEMOS.map((m) => html([
          '<article class="glass-card entry">',
          '  <h3>' + Miya.esc(m.title) + '</h3>',
          '  <p>' + Miya.esc(m.text) + '</p>',
          '</article>'
        ])).join('')
      ]);
    }
  });
})();

/* 天气的实现在 js/weather.js：和风天气取数 + 第二页小组件 + 天气 App */
