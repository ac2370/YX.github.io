/* =========================================================================
 * js/bridge.js — 现实桥（iOS）
 * iPhone 上没有原生壳，只能靠「快捷指令」把现实里的动静推上来：
 *   入站：快捷指令 POST 一条信号 → Netlify Function 存进信箱 → 这里每 20 秒拉一次
 *   出站：这里配好快捷动作 → 点一下跳 shortcuts:// 让 iPhone 去跑
 * 信箱落在 Netlify Blobs，令牌由本机生成，存在 localStorage（bridge.v1）
 * ========================================================================= */
(function () {
  'use strict';
  var Miya = window.Miya;
  if (!Miya || !Miya.register) return;

  var esc = Miya.esc || function (s) { return String(s == null ? '' : s); };
  var KEY = 'bridge.v1';
  var POLL_MS = 20000;
  var FN = '/.netlify/functions/bridge';

  /* ======================= 图标 ======================= */
  function svg(d, w) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (w || 1.6) +
      '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
  }
  var IC = {
    back: svg('<path d="M15 5 8 12l7 7"/>', 2),
    arrow: svg('<path d="M9.5 5 16 12l-6.5 7"/>'),
    plus: svg('<path d="M12 5.2v13.6M5.2 12h13.6"/>', 1.9),
    link: svg('<path d="M10.4 13.6a4 4 0 0 0 5.7 0l2.6-2.6a4 4 0 0 0-5.7-5.7l-1.5 1.5"/><path d="M13.6 10.4a4 4 0 0 0-5.7 0l-2.6 2.6a4 4 0 0 0 5.7 5.7l1.5-1.5"/>'),
    bolt: svg('<path d="M13.4 3.2 5.6 13.4h5.2l-.6 7.4 7.8-10.2h-5.2z"/>'),
    play: svg('<path d="M8.6 5.4v13.2L19 12z"/>'),
    copy: svg('<rect x="8.4" y="8.4" width="11.6" height="11.6" rx="2.4"/><path d="M15.6 5.6H6.4a2 2 0 0 0-2 2v9.2"/>'),
    trash: svg('<path d="M4.6 6.8h14.8"/><path d="M9.4 6.8V4.9a1.2 1.2 0 0 1 1.2-1.2h2.8a1.2 1.2 0 0 1 1.2 1.2v1.9"/><path d="M6.6 6.8 7.5 19a1.6 1.6 0 0 0 1.6 1.5h5.8a1.6 1.6 0 0 0 1.6-1.5l.9-12.2"/>'),
    phone: svg('<rect x="6.4" y="2.8" width="11.2" height="18.4" rx="2.6"/><path d="M10.6 5.2h2.8"/>'),
    bell: svg('<path d="M6.6 10.2a5.4 5.4 0 0 1 10.8 0c0 3.2.9 4.6 1.9 5.6H4.7c1-1 1.9-2.4 1.9-5.6z"/><path d="M10.2 19a2 2 0 0 0 3.6 0"/>'),
    check: svg('<path d="M4.8 12.6 9.6 17.4 19.2 7.2"/>', 1.9),
    signal: svg('<path d="M4.6 18.4v-5.2M9.8 18.4V9.2M15 18.4v-8M20.2 18.4V5.6"/>')
  };

  /* VAPID 公钥（可以公开，私钥在 Netlify 环境变量里） */
  var VAPID_PUBLIC = 'BAYNTx5iPpceE1xP9u5GavB0EsJvny4dhiPLk3h3GoraJxsH7OV_pOPMJbCBczsWdLPBcAGi9a6xv-k7G9VYSHw';

  /* ======================= 状态 ======================= */
  var S = {
    host: null,
    data: null,
    ov: '',          // '' | guide | event | act | push
    cur: null,       // 当前看的信号 / 动作
    draft: null,
    busy: '',
    note: '',
    online: null,
    push: 'unknown', // unknown | on | off | unsupported
    chans: [],
    pickChar: ''
  };
  var timer = null;

  function blank() {
    return { token: '', events: [], actions: [], cmds: {}, lastPull: 0, seen: 0 };
  }

  function load() {
    var d = Miya.store.get(KEY, null);
    if (!d || typeof d !== 'object') d = blank();
    if (!Array.isArray(d.events)) d.events = [];
    if (!Array.isArray(d.actions)) d.actions = [];
    if (!d.cmds || typeof d.cmds !== 'object') d.cmds = {};
    d.actions.forEach(function (a) {
      if (typeof a.desc !== 'string') a.desc = String(a.input || '');
      if (typeof a.params !== 'string') a.params = '';
      if (!a.result) a.result = 'text';
      a.timeout = Math.max(15, Math.min(900, Number(a.timeout) || 60));
      if (!a.trigger) a.trigger = 'notice';
    });
    if (!d.token) d.token = genToken();
    return d;
  }

  function save() {
    Miya.store.set(KEY, S.data);
  }

  function genToken() {
    var a = new Uint8Array(16);
    if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(a);
    else for (var i = 0; i < a.length; i++) a[i] = (Math.random() * 256) | 0;
    return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }

  function fnUrl() {
    var o = location.origin;
    if (!o || o === 'null' || location.protocol === 'file:') return '';
    return o + FN;
  }

  /* ======================= 时间 ======================= */
  function pad(n) { return String(n).padStart(2, '0'); }
  function hm(t) { var d = new Date(t || Date.now()); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function when(t) {
    var d = new Date(t), n = new Date();
    var same = d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
    if (same) return '今天 ' + hm(t);
    var y = new Date(Date.now() - 864e5);
    if (d.getFullYear() === y.getFullYear() && d.getMonth() === y.getMonth() && d.getDate() === y.getDate()) {
      return '昨天 ' + hm(t);
    }
    return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + hm(t);
  }

  /* ======================= 网络 ======================= */
  function pull(silent) {
    var base = fnUrl();
    if (!base) { S.online = false; S.note = '本地打开的文件读不到接口'; paint(); return Promise.resolve(); }
    if (S.busy) return Promise.resolve();

    S.busy = 'pull';
    if (!silent) paint();

    return fetch(base, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'pull', token: S.data.token })
    })
      .then(function (r) { return r.json().catch(function () { return null; }); })
      .then(function (d) {
        S.busy = '';
        if (!d || !d.ok) {
          S.online = false;
          S.note = d && d.message ? String(d.message).slice(0, 60) : '接口没回应';
          paint();
          return;
        }
        S.online = true;
        S.note = '';
        var have = {};
        S.data.events.forEach(function (e) { have[e.id] = 1; });
        var add = 0;
        (d.items || []).forEach(function (e) {
          if (!e || !e.id || have[e.id]) return;
          have[e.id] = 1;
          S.data.events.push(e);
          add++;
        });
        S.data.events.sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
        S.data.events = S.data.events.slice(0, 60);
        S.data.lastPull = Date.now();
        if (add) {
          S.data.seen = (S.data.seen || 0) + add;
          ack(d.items || []);
          Miya.toast('收到 ' + add + ' 条信号');
        }
        save();
        paint();
      })
      .catch(function () {
        S.busy = '';
        S.online = false;
        S.note = '连不上接口，检查部署';
        paint();
      });
  }

  function ack(items) {
    var ids = (items || []).map(function (e) { return e.id; }).filter(Boolean);
    if (!ids.length) return;
    fetch(fnUrl(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'ack', token: S.data.token, ids: ids })
    }).catch(function () {});
  }

  function clearAll() {
    S.data.events = [];
    save();
    if (fnUrl()) {
      fetch(fnUrl(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'clear', token: S.data.token })
      }).catch(function () {});
    }
    paint();
  }

  function ensurePoll() {
    if (timer) return;
    timer = setInterval(function () {
      if (!S.host || !document.contains(S.host)) { clearInterval(timer); timer = null; return; }
      if (document.hidden) return;
      pull(true);
    }, POLL_MS);
  }

  /* ======================= 复制 ======================= */
  function copy(text, tip) {
    var done = function () { Miya.toast(tip || '复制好了'); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(function () { fallbackCopy(text, done); });
      return;
    }
    fallbackCopy(text, done);
  }

  function fallbackCopy(text, done) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;left:-9999px;top:0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); done(); } catch (e) { Miya.toast('复制失败，手动选一下'); }
    document.body.removeChild(ta);
  }

  /* ======================= Web Push ======================= */
  function b64uToU8(s) {
    var pad = new Array(((4 - (s.length % 4)) % 4) + 1).join('=');
    var b = atob((s + pad).replace(/-/g, '+').replace(/_/g, '/'));
    var out = new Uint8Array(b.length);
    for (var i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
    return out;
  }

  function pushSupported() {
    return !!window.isSecureContext && ('serviceWorker' in navigator) &&
      ('PushManager' in window) && ('Notification' in window);
  }

  function isStandalone() {
    if (window.navigator.standalone === true) return true;
    return !!(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
  }

  function regSW() {
    return navigator.serviceWorker.register('./sw.js', { scope: './' });
  }

  function checkPush() {
    if (!pushSupported()) { S.push = 'unsupported'; return Promise.resolve(); }
    return regSW()
      .then(function (reg) { return reg.pushManager.getSubscription(); })
      .then(function (sub) { S.push = sub ? 'on' : 'off'; })
      .catch(function () { S.push = 'unsupported'; });
  }

  function enablePush() {
    if (!pushSupported()) {
      Miya.toast('这个浏览器不支持通知，先加到主屏再试');
      return;
    }
    if (!isStandalone()) {
      Miya.toast('先把网页加到主屏，再从主屏图标打开');
    }

    S.busy = 'push';
    paint();

    Notification.requestPermission()
      .then(function (perm) {
        if (perm !== 'granted') {
          S.busy = '';
          paint();
          Miya.toast('没给通知权限');
          return null;
        }
        return regSW()
          .then(function (reg) {
            return navigator.serviceWorker.ready.then(function () {
              return reg.pushManager.getSubscription();
            });
          })
          .then(function (sub) {
            if (sub) return sub;
            return navigator.serviceWorker.ready.then(function (reg) {
              return reg.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: b64uToU8(VAPID_PUBLIC)
              });
            });
          })
          .then(function (sub) {
            return fetch(fnUrl(), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ action: 'subscribe', token: S.data.token, subscription: sub.toJSON() })
            }).then(function (r) { return r.json().catch(function () { return null; }); });
          })
          .then(function (d) {
            S.busy = '';
            if (!d || d.error) {
              S.push = 'off';
              paint();
              Miya.toast((d && d.message) || '订阅没存上');
              return;
            }
            S.push = 'on';
            paint();
            Miya.toast('通知开好了');
          });
      })
      .catch(function () {
        S.busy = '';
        S.push = 'off';
        paint();
        Miya.toast('开启失败，检查是不是从主屏打开');
      });
  }

  function disablePush() {
    if (!pushSupported()) return;
    S.busy = 'push';
    paint();

    regSW()
      .then(function (reg) { return reg.pushManager.getSubscription(); })
      .then(function (sub) {
        if (sub) return sub.unsubscribe();
      })
      .then(function () {
        return fetch(fnUrl(), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'unsubscribe', token: S.data.token })
        }).catch(function () {});
      })
      .then(function () {
        S.busy = '';
        S.push = 'off';
        paint();
        Miya.toast('通知关了');
      })
      .catch(function () {
        S.busy = '';
        paint();
        Miya.toast('关掉失败');
      });
  }

  function loadChars() {
    try {
      if (Miya.ChatPeek && Miya.ChatPeek.list) return Miya.ChatPeek.list();
    } catch (e) {}
    return [];
  }

  /* 把这个角色的人设 + 最近几句同步上去，服务端才知道该怎么说话 */
  function syncPersona() {
    var id = S.pickChar;
    if (!id) { Miya.toast('先选一个角色'); return; }
    if (!Miya.ChatPeek || !Miya.ChatPeek.get) { Miya.toast('聊天模块还没准备好'); return; }

    var c = Miya.ChatPeek.get(id);
    if (!c) { Miya.toast('找不到这个角色'); return; }

    var bits = [c.persona, c.personality, c.briefPersona, c.brief].filter(function (x) {
      return !!String(x || '').trim();
    });
    var persona = bits.join('\n').slice(0, 1800);

    if (!persona) { Miya.toast('这个角色还没写人设'); return; }

    var his = [];
    try {
      his = Miya.ChatPeek.history(id, 8) || [];
    } catch (e) {}

    var lines = his.map(function (m) {
      return (m.from === 'char' ? c.name + '：' : '我：') + String(m.text || '').slice(0, 80);
    }).filter(function (x) { return x.length > 2; }).join('\n');

    var snap = {
      charId: c.id,
      charName: c.name,
      persona: persona + (lines ? '\n最近聊过：\n' + lines.slice(0, 600) : '')
    };

    S.busy = 'snap';
    paint();

    fetch(fnUrl(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'snapshot', token: S.data.token, snapshot: snap })
    })
      .then(function (r) { return r.json().catch(function () { return null; }); })
      .then(function (d) {
        S.busy = '';
        if (!d || d.error) {
          paint();
          Miya.toast((d && d.message) || '同步失败');
          return;
        }
        S.data.cloudChar = c.name;
        save();
        paint();
        Miya.toast('同步好了，云端会用「' + c.name + '」说话');
      })
      .catch(function () {
        S.busy = '';
        paint();
        Miya.toast('连不上接口');
      });
  }

  /* ======================= 页面：主界面 ======================= */
  function heroHTML() {
    var on = S.online === true;
    var off = S.online === false;
    var sub = on
      ? '已连上 · 收到 ' + S.data.events.length + ' 条信号'
      : off ? (S.note || '没连上')
        : '还没拉过 · 进入时自动拉一次';
    return [
      '<div class="br-hero">',
      '  <span class="br-dot' + (on ? ' on' : (off ? ' off' : '')) + '"></span>',
      '  <div class="br-hero-main">',
      '    <b>iPhone 快捷指令</b>',
      '    <span>' + esc(sub) + '</span>',
      '  </div>',
      '  <button class="br-mini" type="button" data-pull' + (S.busy ? ' disabled' : '') + '>' +
        (S.busy ? '拉取中' : '拉一次') + '</button>',
      '</div>'
    ].join('');
  }

  function eventListHTML() {
    if (!S.data.events.length) {
      return [
        '<div class="br-empty">',
        '  <p>还没有信号</p>',
        '  <span>在 iPhone 上跑一次快捷指令，这里就会出现</span>',
        '</div>'
      ].join('');
    }
    return '<div class="br-events">' + S.data.events.map(function (e) {
      var text = String(e.payload || '').replace(/\s+/g, ' ').slice(0, 46);
      return [
        '<button class="br-ev" type="button" data-ev="' + esc(e.id) + '">',
        '  <span class="br-ev-type">' + esc(e.type || 'signal') + '</span>',
        '  <span class="br-ev-main">',
        '    <b>' + esc(text || '（空）') + '</b>',
        '    <em>' + esc(when(e.at)) + '</em>',
        '  </span>',
        '  <span class="br-arrow">' + IC.arrow + '</span>',
        '</button>'
      ].join('');
    }).join('') + '</div>';
  }

  function actListHTML() {
    var list = S.data.actions.length
      ? S.data.actions.map(function (a) {
        return [
          '<div class="br-act">',
          '  <span class="br-act-ic">' + IC.bolt + '</span>',
          '  <span class="br-act-main">',
          '    <b>' + esc(a.name || '未命名工具') + '</b>',
          '    <em>' + esc(a.desc || a.shortcut || '没写用途，角色不会主动用它') + '</em>',
          '  </span>',
          '  <button class="br-mini" type="button" data-run="' + esc(a.id) + '">运行</button>',
          '  <button class="br-act-more" type="button" data-act="' + esc(a.id) + '" aria-label="设置">⋯</button>',
          '</div>'
        ].join('');
      }).join('')
      : '<div class="br-empty is-sm"><span>还没有工具。建一个，角色聊天时就能让你 iPhone 去做事；点「运行」也可以自己先试。</span></div>';

    return list + '<button class="br-new" type="button" data-newact>' + IC.plus + '新建一个工具</button>';
  }

  function pushDesc() {
    if (S.push === 'unsupported') return '这个浏览器不支持，先加到主屏';
    if (S.push === 'on') {
      return '已开' + (S.data.cloudChar ? ' · 云端用「' + S.data.cloudChar + '」说话' : ' · 还差一步同步角色');
    }
    if (S.push === 'off') return '没开 · 关着 App 也能收到消息';
    return '检查中';
  }

  function homeHTML() {
    return [
      '<div class="br-app">',
      '<div class="br-scroll">',
      heroHTML(),
      '<div class="br-sec">接线</div>',
      '<button class="br-row" type="button" data-guide>',
      '  <span class="br-row-ic">' + IC.link + '</span>',
      '  <span class="br-row-main"><b>接入向导</b><em>上传地址 · 令牌 · 四步装好</em></span>',
      '  <span class="br-arrow">' + IC.arrow + '</span>',
      '</button>',
      '<button class="br-row" type="button" data-push>',
      '  <span class="br-row-ic">' + IC.bell + '</span>',
      '  <span class="br-row-main"><b>通知</b><em>' + esc(pushDesc()) + '</em></span>',
      '  <span class="br-arrow">' + IC.arrow + '</span>',
      '</button>',
      '<div class="br-sec">信号' + (S.data.events.length ? '<i>' + S.data.events.length + '</i>' : '') + '</div>',
      eventListHTML(),
      '<div class="br-sec">工具（让角色动手）</div>',
      actListHTML(),
      '<p class="br-foot">iPhone 只能推、不能读。信号由快捷指令主动上传，小手机每 20 秒来取一次。</p>',
      '</div>',
      overlayHTML(),
      '</div>'
    ].join('');
  }

  /* ======================= 浮层 ======================= */
  function sheetHead(title) {
    return [
      '<header class="br-sheet-head">',
      '  <button class="br-sheet-back" type="button" data-close aria-label="返回">' + IC.back + '</button>',
      '  <span>' + esc(title) + '</span>',
      '  <span class="br-sheet-gap"></span>',
      '</header>'
    ].join('');
  }

  function guideHTML() {
    var url = fnUrl() || '（部署到 Netlify 之后才有）';
    var steps = [
      ['新建自动化', '快捷指令 → 自动化 → 新建，选触发条件：收到含某个词的短信、开始充电、每天几点。'],
      ['加一个 GET/POST', '动作里搜「获取 URL 内容」，方法选 POST，地址填下面那个。'],
      ['带上令牌', '请求头加一条 Authorization，值填 Bearer 加上令牌。'],
      ['填两个字段', '请求体选 JSON，两个文本字段：type（信号名）和 payload（正文，可插入短信正文等变量）。'],
      ['顺手叫一声', '再加一个 GET 到同一地址加 ?action=wake&token=…，小手机下次轮询会立刻来取。']
    ];

    return [
      '<div class="br-app">',
      sheetHead('接入向导'),
      '<div class="br-scroll">',
      '<div class="br-copycard">',
      '  <span class="br-copy-label">上传地址</span>',
      '  <code class="br-code">' + esc(url) + '</code>',
      '  <button class="br-mini" type="button" data-copy="' + esc(url) + '">复制</button>',
      '</div>',
      '<div class="br-copycard">',
      '  <span class="br-copy-label">桥令牌</span>',
      '  <code class="br-code">' + esc(S.data.token) + '</code>',
      '  <button class="br-mini" type="button" data-copy="' + esc(S.data.token) + '">复制</button>',
      '</div>',
      '<div class="br-steps">',
      steps.map(function (s, i) {
        return '<div class="br-step"><i>' + (i + 1) + '</i><div><b>' + esc(s[0]) + '</b><p>' + esc(s[1]) + '</p></div></div>';
      }).join(''),
      '</div>',
      '<p class="br-foot">这一页只在真机上生效：浏览器里点不开 shortcuts://，要装到 iPhone 主屏以后才会跳。</p>',
      '</div>',
      '</div>'
    ].join('');
  }

  function eventHTML() {
    var e = S.cur;
    if (!e) return homeHTML();
    return [
      '<div class="br-app">',
      sheetHead(e.type || 'signal'),
      '<div class="br-scroll">',
      '<div class="br-ev-meta">' + esc(when(e.at)) + '</div>',
      '<div class="br-ev-body"><pre>' + esc(String(e.payload || '（空）')) + '</pre></div>',
      '<div class="br-btns">',
      '  <button class="br-btn" type="button" data-copy="' + esc(String(e.payload || '')) + '">复制正文</button>',
      '  <button class="br-btn is-danger" type="button" data-delev>删掉这条</button>',
      '</div>',
      '<p class="br-foot">想让它接着做点什么，就在下面挂一个工具，点运行会跳到 iPhone。</p>',
      actListHTML(),
      '</div>',
      '</div>'
    ].join('');
  }

  function actHTML() {
    var a = S.draft || { name: '', shortcut: '', desc: '', params: '', timeout: 60, result: 'text', trigger: 'notice' };
    var tos = [30, 60, 120, 300, 600];
    return [
      '<div class="br-app">',
      sheetHead(a.id ? '改工具' : '新建工具'),
      '<div class="br-scroll">',
      '<label class="br-field"><span>工具名（角色看到的名字）</span>',
      '  <input type="text" data-f="name" maxlength="24" value="' + esc(a.name) + '" placeholder="比如：读剪贴板">',
      '</label>',
      '<label class="br-field"><span>快捷指令名（要一字不差）</span>',
      '  <input type="text" data-f="shortcut" maxlength="40" value="' + esc(a.shortcut) + '" placeholder="iPhone 上那条快捷指令的名字">',
      '</label>',
      '<label class="br-field"><span>用途说明（角色判断的唯一依据）</span>',
      '  <input type="text" data-f="desc" maxlength="160" value="' + esc(a.desc) + '" placeholder="比如：读取当前剪贴板里的文字。主人让你看复制了什么时用。">',
      '</label>',
      '<label class="br-field"><span>参数名（可留空，多个用逗号隔开）</span>',
      '  <input type="text" data-f="params" maxlength="80" value="' + esc(a.params) + '" placeholder="比如 text，或 text,title">',
      '</label>',
      '<label class="br-field"><span>会回什么</span>',
      '  <select data-f="result">',
      '    <option value="text"' + (a.result !== 'image' ? ' selected' : '') + '>文字</option>',
      '    <option value="image"' + (a.result === 'image' ? ' selected' : '') + '>图片（截图）</option>',
      '  </select>',
      '</label>',
      '<label class="br-field"><span>等回传</span>',
      '  <select data-f="timeout">',
      tos.map(function (t) {
        return '<option value="' + t + '"' + (Number(a.timeout) === t ? ' selected' : '') + '>' +
          (t < 60 ? t + ' 秒' : t / 60 + ' 分钟') + '</option>';
      }).join(''),
      '  </select>',
      '</label>',
      '<div class="br-hint">触发方式：系统通知 —— 角色调用后推一条通知，你点一下才运行。</div>',
      '<div class="br-hint">角色会这样调用：第一行输出 [[tool:工具名]] {"参数":"值"}；跑完把结果 POST 回小手机，再接着聊天。</div>',
      '<div class="br-hint">文字结果：POST 到 resultUrl，JSON 体 {action:"result", id:cmd, token:token, text:结果}。</div>',
      '<div class="br-hint">截图结果：在捷径里「截屏 → 调整图像大小（宽 900）→ 转换为 JPEG → Base64 编码」，把编码文本放进 image 字段；text 写一句「截好了」。图片会直接出现在聊天里，角色也能看到。</div>',
      '<div class="br-btns">',
      '  <button class="br-btn is-main" type="button" data-saveact>保存</button>',
      a.id ? '  <button class="br-btn is-danger" type="button" data-delact>删掉</button>' : '',
      '</div>',
      '</div>',
      '</div>'
    ].join('');
  }

  function pushHTML() {
    var chars = (S.chans && S.chans.length) ? S.chans : loadChars();
    var rows = chars.length
      ? chars.map(function (c) {
        return '<button class="br-chip' + (S.pickChar === c.id ? ' on' : '') + '" type="button" data-pick="' +
          esc(c.id) + '">' + esc(c.name) + '</button>';
      }).join('')
      : '<span class="br-hint">还没有联系人，先去聊天里加一个</span>';

    var state = S.push === 'on' ? '已开启' : (S.push === 'unsupported' ? '这台不支持' : '没开启');

    return [
      '<div class="br-app">',
      sheetHead('通知'),
      '<div class="br-scroll">',
      '<div class="br-state">',
      '  <span class="br-dot' + (S.push === 'on' ? ' on' : '') + '"></span>',
      '  <div><b>' + esc(state) + '</b><span>' + esc(isStandalone() ? '从主屏打开的' : '在浏览器标签页里，先加到主屏') + '</span></div>',
      '</div>',
      '<p class="br-hint">iOS 16.4 以后才支持网页推送，而且必须把这份网页加到主屏、从主屏图标打开，通知才收得到。</p>',
      S.push === 'on'
        ? '<div class="br-btns"><button class="br-btn" type="button" data-offpush>关掉通知</button></div>'
        : '<div class="br-btns"><button class="br-btn is-main" type="button" data-onpush>' +
          (S.busy === 'push' ? '开启中' : '开启通知') + '</button></div>',
      '<div class="br-sec">让云端替 TA 说话</div>',
      '<p class="br-hint">选一个角色，把人设和最近几句同步上去。快捷指令叫醒时，云端照这个样子写一句再推回来。</p>',
      '<div class="br-chips">' + rows + '</div>',
      '<div class="br-btns"><button class="br-btn is-main" type="button" data-sync>' +
        (S.busy === 'snap' ? '同步中' : '同步这个角色') + '</button></div>',
      '</div>',
      '</div>'
    ].join('');
  }

  function overlayHTML() {
    if (!S.ov) return '';
    var inner = S.ov === 'guide' ? guideHTML()
      : S.ov === 'event' ? eventHTML()
        : S.ov === 'push' ? pushHTML()
          : actHTML();
    return '<div class="br-ov">' + inner + '</div>';
  }

  /* ======================= 渲染 ======================= */
  function paint() {
    if (!S.host) return;
    S.host.innerHTML = homeHTML();
    bind();
  }

  function openOv(kind) { S.ov = kind; paint(); }
  function closeOv() { S.ov = ''; S.cur = null; S.draft = null; paint(); }

  function findEv(id) {
    for (var i = 0; i < S.data.events.length; i++) if (S.data.events[i].id === id) return S.data.events[i];
    return null;
  }
  function findAct(id) {
    for (var i = 0; i < S.data.actions.length; i++) if (S.data.actions[i].id === id) return S.data.actions[i];
    return null;
  }

  function runAct(a) {
    if (!a || !a.shortcut) { Miya.toast('这个工具还没填快捷指令名'); return; }
    /* 自己试跑也走一次命令：这样 resultUrl / token / cmd 都在输入里，
       快捷指令末尾的回传 POST 能直接落库，不会 404 */
    post('cmd', {
      tool: a.name, shortcut: a.shortcut, args: {}, nopush: true,
      timeout: Number(a.timeout) || 60
    }).then(function (d) {
      if (!d || !d.ok) throw new Error((d && d.message) || '命令没建上');
      pendPut(d.id, { tool: a.name, shortcut: a.shortcut, args: {} });
      return runCmd(d.id);
    }).catch(function (e) {
      Miya.toast(e && e.message ? e.message : '运行失败');
    });
  }

  /* ======================= 现实桥工具：命令 / 运行 / 等回传 ======================= */
  function post(action, extra) {
    var base = fnUrl();
    if (!base) return Promise.reject(new Error('本地文件读不到接口'));
    var body = Object.assign({ action: action, token: load().token }, extra || {});
    return fetch(base, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }).then(function (r) { return r.json().catch(function () { return null; }); });
  }

  function tools() {
    return load().actions.filter(function (a) { return a && a.name && a.shortcut; });
  }

  function toolByName(name) {
    var list = tools();
    for (var i = 0; i < list.length; i++) if (list[i].name === name) return list[i];
    return null;
  }

  function paramKeys(t) {
    return String(t.params || '').split(/[,，\s]+/).map(function (x) { return x.trim(); }).filter(Boolean);
  }

  function pendGet(id) {
    var d = load();
    var r = d.cmds && d.cmds[id];
    if (!r) return null;
    if (Date.now() - Number(r.at || 0) > 900000) return null;
    return r;
  }

  function pendPut(id, rec) {
    var d = load();
    if (!d.cmds || typeof d.cmds !== 'object') d.cmds = {};
    var now = Date.now();
    Object.keys(d.cmds).forEach(function (k) {
      if (now - Number(d.cmds[k] && d.cmds[k].at || 0) > 900000) delete d.cmds[k];
    });
    d.cmds[id] = Object.assign({ at: now }, rec || {});
    Miya.store.set(KEY, d);
  }

  function pendDel(id) {
    var d = load();
    if (d.cmds && d.cmds[id]) { delete d.cmds[id]; Miya.store.set(KEY, d); }
  }

  /* 点通知后：先问服务端这条命令该怎么跑（App 重启过也认） */
  function fireShortcut(id, rec) {
    var input = {
      cmd: id,
      tool: String(rec.tool || ''),
      args: rec.args || {},
      token: load().token,
      resultUrl: fnUrl() + '?action=result'
    };
    var url = 'shortcuts://run-shortcut?name=' + encodeURIComponent(rec.shortcut) +
      '&input=text&text=' + encodeURIComponent(JSON.stringify(input));
    try { location.href = url; } catch (e) { }
    Miya.toast('去 iPhone 跑「' + (rec.tool || rec.shortcut) + '」');
  }

  function runCmd(id) {
    if (!id) return Promise.resolve();
    var rec = pendGet(id);
    if (rec && rec.shortcut) {
      fireShortcut(id, rec);
      return Promise.resolve(rec);
    }
    return post('cmdpoll', { id: id }).then(function (d) {
      if (!d || !d.ok) throw new Error('查不到这条命令');
      if (d.status !== 'pending') return d;
      if (!d.shortcut) throw new Error('命令还在同步，稍等两秒再点一次');
      var rec2 = { tool: d.tool || '', shortcut: d.shortcut, args: d.args || {} };
      pendPut(id, rec2);
      fireShortcut(id, rec2);
      return d;
    }).catch(function (e) {
      Miya.toast(e && e.message ? e.message : '运行失败');
      throw e;
    });
  }

  /* 角色调用：建命令 → 等通知被点 → 轮询回传 */
  function call(name, args, opt) {
    opt = opt || {};
    var t = toolByName(name);
    if (!t) return Promise.reject(new Error('没有这个工具：' + name));
    var waitMs = Math.max(15000, Math.min(900000, (Number(t.timeout) || 60) * 1000));
    var started = Date.now();
    return post('cmd', {
      tool: t.name,
      shortcut: t.shortcut,
      args: args && typeof args === 'object' ? args : {},
      timeout: Number(t.timeout) || 60
    }).then(function (d) {
      if (!d || !d.ok) throw new Error((d && d.message) || '命令没存上');
      if (!d.push) {
        throw new Error(d.why === 'no_vapid' ? '服务端还没配推送密钥（VAPID）'
          : d.why === 'no_subscription' ? '通知没开或没订上，先在现实桥里开通知'
            : '通知没推出去，检查通知设置');
      }
      pendPut(d.id, { tool: t.name, shortcut: t.shortcut, args: args || {} });
      if (opt.onStatus) opt.onStatus('已发通知，点它运行「' + t.name + '」');
      return new Promise(function (resolve, reject) {
        var timer = setInterval(function () {
          if (Date.now() - started > waitMs) {
            clearInterval(timer);
            pendDel(d.id);
            reject(new Error('等了 ' + Math.round(waitMs / 1000) + ' 秒，iPhone 没有回传'));
            return;
          }
          post('cmdpoll', { id: d.id }).then(function (r) {
            if (!r || !r.ok) return;
            if (r.status === 'done') {
              clearInterval(timer);
              pendDel(d.id);
              resolve({
                text: String(r.text || ''),
                image: String(r.image || ''),
                id: d.id
              });
            } else if (r.status === 'expired') {
              clearInterval(timer);
              pendDel(d.id);
              reject(new Error('这条命令过期了'));
            }
          }).catch(function () { });
        }, 2000);
      });
    });
  }

  /* ======================= 事件 ======================= */
  function bind() {
    var root = S.host;
    if (!root) return;

    root.onclick = function (e) {
      var el = e.target.closest('[data-pull],[data-guide],[data-push],[data-onpush],[data-offpush],[data-pick],[data-sync],[data-ev],[data-newact],[data-act],[data-run],[data-close],[data-copy],[data-delev],[data-saveact],[data-delact]');
      if (!el) return;

      if (el.matches('[data-pull]')) { pull(false); return; }
      if (el.matches('[data-guide]')) { openOv('guide'); return; }
      if (el.matches('[data-close]')) { closeOv(); return; }

      if (el.matches('[data-push]')) {
        S.chans = loadChars();
        if (!S.pickChar && S.chans.length) S.pickChar = S.chans[0].id;
        openOv('push');
        return;
      }
      if (el.matches('[data-onpush]')) { enablePush(); return; }
      if (el.matches('[data-offpush]')) { disablePush(); return; }
      if (el.matches('[data-pick]')) { S.pickChar = el.dataset.pick; paint(); return; }
      if (el.matches('[data-sync]')) { syncPersona(); return; }

      if (el.matches('[data-ev]')) {
        S.cur = findEv(el.dataset.ev);
        if (S.cur) openOv('event');
        return;
      }

      if (el.matches('[data-newact]')) {
        S.draft = { id: '', name: '', shortcut: '', input: '', mode: 'text', desc: '', params: '', timeout: 60, result: 'text', trigger: 'notice' };
        openOv('act');
        return;
      }

      if (el.matches('[data-act]')) {
        var a0 = findAct(el.dataset.act);
        if (!a0) return;
        S.draft = {
          id: a0.id, name: a0.name || '', shortcut: a0.shortcut || '', input: a0.input || '',
          mode: a0.mode || 'text', desc: a0.desc || '', params: a0.params || '',
          timeout: Number(a0.timeout) || 60, result: a0.result || 'text', trigger: 'notice'
        };
        openOv('act');
        return;
      }

      if (el.matches('[data-run]')) {
        runAct(findAct(el.dataset.run));
        return;
      }

      if (el.matches('[data-copy]')) {
        copy(el.dataset.copy || '', '复制好了');
        return;
      }

      if (el.matches('[data-delev]')) {
        if (!S.cur) return;
        var id = S.cur.id;
        S.data.events = S.data.events.filter(function (x) { return x.id !== id; });
        save();
        closeOv();
        Miya.toast('删掉了');
        return;
      }

      if (el.matches('[data-saveact]')) {
        if (!S.draft) return;
        var name = String(S.draft.name || '').trim();
        var sc = String(S.draft.shortcut || '').trim();
        if (!name || !sc) { Miya.toast('名字和快捷指令名都要填'); return; }
        var patch = {
          name: name, shortcut: sc,
          desc: String(S.draft.desc || '').trim(),
          params: String(S.draft.params || '').trim(),
          timeout: Math.max(15, Math.min(900, Number(S.draft.timeout) || 60)),
          result: S.draft.result === 'image' ? 'image' : 'text', trigger: 'notice'
        };
        if (S.draft.id) {
          var t = findAct(S.draft.id);
          if (t) { for (var k in patch) t[k] = patch[k]; }
        } else {
          S.data.actions.push(Object.assign({ id: 'act_' + Date.now().toString(36), input: '', mode: 'text' }, patch));
        }
        save();
        closeOv();
        Miya.toast('存好了');
        return;
      }

      if (el.matches('[data-delact]')) {
        if (!S.draft || !S.draft.id) return;
        var aid = S.draft.id;
        S.data.actions = S.data.actions.filter(function (x) { return x.id !== aid; });
        save();
        closeOv();
        Miya.toast('删掉了');
        return;
      }
    };

    root.onchange = function (e) {
      var el = e.target;
      if (!el.matches('[data-f]') || !S.draft) return;
      S.draft[el.dataset.f] = el.value;
    };

    root.oninput = function (e) {
      var el = e.target;
      if (!el.matches('[data-f]') || !S.draft) return;
      S.draft[el.dataset.f] = el.value;
    };
  }

  /* ======================= 注册 ======================= */
  Miya.register({
    id: 'bridge',
    name: '现实桥',
    icon: 'bridge',
    subtitle: 'iPhone 快捷指令',
    render: function (host) {
      S.host = host;
      S.data = load();
      S.ov = '';
      S.cur = null;
      S.draft = null;
      S.busy = '';
      S.note = '';
      S.online = null;
      host.classList.add('br-host');
      S.chans = loadChars();
      if (!S.pickChar && S.chans.length) S.pickChar = S.chans[0].id;
      paint();
      save();
      checkPush().then(paint);
      pull(true);
      ensurePoll();
    }
  });

  Miya.Bridge = {
    token: function () { return load().token; },
    count: function () { return load().events.length; },
    pull: function () { pull(false); },
    tools: tools,
    toolByName: toolByName,
    paramKeys: paramKeys,
    run: runCmd,
    call: call
  };

  /* 通知点开：Service Worker 把命令 id 递进来，当前页面直接跑，聊天现场不重开 */
  if (navigator.serviceWorker && navigator.serviceWorker.addEventListener) {
    navigator.serviceWorker.addEventListener('message', function (e) {
      var d = e.data || {};
      if (d.type === 'bridge-run' && d.cmd) runCmd(d.cmd);
    });
  }

  /* 冷启动兜底：通知把页面重新打开时，URL 上带着 bridge_cmd */
  try {
    var qm = location.search.match(/[?&]bridge_cmd=([^&]+)/);
    if (qm) setTimeout(function () { runCmd(decodeURIComponent(qm[1])); }, 800);
  } catch (e) { }
})();
