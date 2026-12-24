/* =======================================================
 * js/chat-plus.js — 在线聊天增强（一个文件管四件事）
 * -------------------------------------------------------
 *   1. 图片/文件规则：单独一块，不覆盖 world.js 的聊天规则
 *   2. 一条消息一颗气泡：多行回包在落库前拆开
 *   3. 看图：发图片时把图真的带给模型（多模态），模型不支持就自动退回纯文字
 *   4. 发文件：TA 用【文件】块写文档时，落成可下载的文件气泡
 *   5. 右上角「TA 的人设」：点开改头像和人设
 * 不改 chat.js / world.js 里的任何一行；小剧场（线下）不受影响。
 * 加载顺序：必须在 chat.js、world.js 之后。
 * ======================================================= */
(function () {
  'use strict';

  var KEY = 'chat.contacts.v5';

  /* 联系人统一读取：优先 D1Sync 缓存，回退 localStorage */
  function d1List() {
    if (window.Miya && Miya.D1Sync) return Miya.D1Sync.readContacts();
    try { return Miya.store.get(KEY, []) || []; } catch (e) { return []; }
  }

  /* ---------------- 一、图片与文件规则 ---------------- */
  var RULES = [
    '【图片与文件】',
    '1. 对方发来的图片，只有这次请求里真的带了图，你才看得到；带了就自然提到图里的东西，不要说「我看不到图片」。没带图、图没传成功、或模型不支持时，就直说这次没看到，不要假装看过。',
    '2. 对方让你写文档、写文件、导出内容时，用下面这个块把文件直接发出去，块外面最多带一句「给你写好了」：',
    '【文件】文件名.txt',
    '文件的正文……',
    '【/文件】',
    '3. 你可以主动发一张照片：想发的时候，在回复最后单独一行写 [图片:画面描述]，系统会按这个画面生成你的照片发出去。一轮最多一张，只在真的想发或对方要看时用，不要每轮都发。画面描述只写场景、动作和光线，不要写“我发给你”“这是照片”这种说明。',
    '4. 想发表情包时，单独一行写 [表情:名字]，名字必须从【表情包】里选；发完可以再跟一句很短的话，也可以只发一张。'
  ].join('\n');

  function patchBuild() {
    var W = window.Miya && window.Miya.World;
    if (!W || typeof W.buildMessages !== 'function' || W.__plusRules) return;
    var orig = W.buildMessages;
    W.buildMessages = function () {
      var out = orig.apply(this, arguments);
      try {
        var sys = out && out[0];
        if (sys && sys.role === 'system') {
          var blocks = String(sys.content || '').split(/\n{2,}/)
            .filter(function (b) { return b.indexOf('【聊天规则】') < 0; });
          blocks.push(RULES);
          sys.content = blocks.join('\n\n');
        }
      } catch (e) { /* 拼装出错就按原样走 */ }
      return out;
    };
    W.__plusRules = true;
  }

  /* ---------------- 二、落库：文件块 + 多气泡 ---------------- */
  function clone(m) {
    var o = {};
    for (var k in m) { if (Object.prototype.hasOwnProperty.call(m, k)) o[k] = m[k]; }
    return o;
  }

  function safeName(raw) {
    var n = String(raw || '').replace(/[\\/:*?"<>|\n\r]/g, '').trim().slice(0, 60);
    if (!n) n = '文件.txt';
    if (n.indexOf('.') < 0) n += '.txt';
    return n;
  }

  function fileMessage(tpl, name, body) {
    var o = clone(tpl);
    o.type = 'file';
    o.name = name;
    o.size = new Blob([body]).size;
    o.data = 'data:text/plain;charset=utf-8,' + encodeURIComponent(body);
    delete o.text;
    delete o.st; delete o.inner; delete o.think;
    return o;
  }

  /* 把「【文件】名字 / 正文 / 【/文件】」展开成 文本气泡 + 文件气泡 */
  function expandFiles(list) {
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      if (!m || m.from !== 'them' || m.type !== 'text' || typeof m.text !== 'string' ||
          m.text.indexOf('【文件】') < 0) { out.push(m); continue; }

      var re = /【文件】[ \t]*([^\n【]{1,80})\n([\s\S]*?)【\/文件】/g;
      var last = 0, hit, any = false;
      while ((hit = re.exec(m.text))) {
        any = true;
        var before = m.text.slice(last, hit.index).trim();
        if (before) {
          var t1 = clone(m); t1.text = before; t1.ts = (Number(m.ts) || Date.now()) + out.length;
          out.push(t1);
        }
        var fm = fileMessage(m, safeName(hit[1]), hit[2].replace(/^\n+|\n+$/g, ''));
        fm.ts = (Number(m.ts) || Date.now()) + out.length;
        out.push(fm);
        last = re.lastIndex;
      }
      if (!any) { out.push(m); continue; }
      var tail = m.text.slice(last).trim();
      if (tail) {
        var t2 = clone(m); t2.text = tail; t2.ts = (Number(m.ts) || Date.now()) + out.length;
        out.push(t2);
      }
    }
    return out;
  }

  function splitBubbles(text) {
    var raw = String(text == null ? '' : text).replace(/\r/g, '').trim();
    if (!raw) return [];
    return raw.split(/\n+/).map(function (s) { return s.trim(); }).filter(Boolean);
  }

  /* 一条多行文本 → 几颗独立气泡 */
  function explodeBubbles(list) {
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      if (!m || m.from !== 'them' || m.type !== 'text') { out.push(m); continue; }
      if (typeof m.text !== 'string' || m.text.indexOf('\n') < 0) { out.push(m); continue; }
      var parts = splitBubbles(m.text);
      if (parts.length < 2) { out.push(m); continue; }
      for (var k = 0; k < parts.length; k++) {
        var c = clone(m);
        c.text = parts[k];
        c.ts = (Number(m.ts) || Date.now()) + k;
        if (k < parts.length - 1) { c.st = ''; c.inner = ''; c.think = ''; delete c.active; }
        out.push(c);
      }
    }
    return out;
  }

  function tidy(list) {
    var arr = explodeBubbles(expandFiles(list));
    list.splice.apply(list, [0, list.length].concat(arr));
  }

  function patchStore() {
    var st = window.Miya && window.Miya.store;
    if (!st || typeof st.set !== 'function' || st.__plusStore) return;
    var origSet = st.set;
    st.set = function (key, value) {
      if (key === KEY && Array.isArray(value)) {
        try {
          value.forEach(function (c) {
            if (c && Array.isArray(c.messages) && c.messages.length) tidy(c.messages);
          });
        } catch (e) { /* 拆不动就原样存 */ }
      }
      return origSet.call(st, key, value);
    };
    st.__plusStore = true;
  }

  /* ---------------- 三、看图：请求里带上图片 ---------------- */
  function shrink(dataUrl, max, q) {
    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () {
        try {
          var w = img.naturalWidth || img.width;
          var h = img.naturalHeight || img.height;
          var s = Math.min(1, max / Math.max(w, h));
          var cv = document.createElement('canvas');
          cv.width = Math.max(1, Math.round(w * s));
          cv.height = Math.max(1, Math.round(h * s));
          cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
          resolve(cv.toDataURL('image/jpeg', q || 0.82));
        } catch (e) { resolve(dataUrl); }
      };
      img.onerror = function () { resolve(''); };
      img.src = dataUrl;
    });
  }

  /* 找到最近一张我发的图，且是最近 15 分钟内的 */
  function latestImage() {
    var list = [];
    try { list = d1List(); } catch (e) { return null; }
    var best = null;
    list.forEach(function (c) {
      (c.messages || []).forEach(function (m) {
        if (!m || m.type !== 'image' || !m.img) return;
        if (!best || (m.ts || 0) > (best.ts || 0)) best = { ts: m.ts || 0, img: m.img };
      });
    });
    if (!best) return null;
    if (Date.now() - best.ts > 15 * 60 * 1000) return null;
    return best;
  }

  var PLACEHOLDER = '（发了一条图片）';

  /* 图片没传成功时，把占位文字改成明确提示；模型才不会按“你看得到图”编内容 */
  function withoutVisionBody(body) {
    var copy = JSON.parse(JSON.stringify(body));
    for (var i = copy.messages.length - 1; i >= 0; i--) {
      var m = copy.messages[i];
      if (!m || m.role !== 'user') continue;
      /* chat.js 已经先把图塞进去时，content 是数组；上游不认图要把它拆回文字，
         只留文字部分，否则重试仍然带图，会继续 400。 */
      if (Array.isArray(m.content)) {
        var texts = [];
        for (var j = 0; j < m.content.length; j++) {
          var part = m.content[j];
          if (part && part.type === 'text' && part.text) texts.push(String(part.text));
        }
        m.content = (texts.join('\n') || '（我发了一张图片）') +
          '\n（这张图没有成功传给模型，你看不到图；不要假装看过，按文字回。）';
        break;
      }
      if (typeof m.content === 'string' && m.content.trim() === PLACEHOLDER) {
        m.content = PLACEHOLDER + '\n（这张图没有成功传给模型，你看不到图；不要假装看过，按文字回。）';
        break;
      }
    }
    return copy;
  }

  async function withVision(body) {
    if (!body || !Array.isArray(body.messages)) return null;
    var idx = -1;
    for (var i = body.messages.length - 1; i >= 0; i--) {
      var m = body.messages[i];
      if (m && m.role === 'user' && typeof m.content === 'string' && m.content.trim() === PLACEHOLDER) { idx = i; break; }
    }
    if (idx < 0) return null;
    var shot = latestImage();
    if (!shot) return null;
    var small = await shrink(shot.img, 1024, 0.82);
    if (!small) return null;

    var copy = JSON.parse(JSON.stringify(body));
    copy.messages[idx] = {
      role: 'user',
      content: [
        { type: 'text', text: '（我发了一张图片给你，你看一下）' },
        { type: 'image_url', image_url: { url: small } }
      ]
    };
    return copy;
  }

  function patchFetch() {
    if (window.__plusFetch || typeof window.fetch !== 'function') return;
    var orig = window.fetch;

    window.fetch = function (input, init) {
      var url = '';
      try { url = typeof input === 'string' ? input : (input && input.url) || ''; } catch (e) { url = ''; }
      if (url.indexOf('functions/chat') < 0 || !init || typeof init.body !== 'string') {
        return orig.apply(window, arguments);
      }
      var body = null;
      try { body = JSON.parse(init.body); } catch (e) { body = null; }
      if (!body) return orig.apply(window, arguments);

      return withVision(body).then(function (next) {
        if (!next) return orig.call(window, input, init);
        return orig.call(window, input, {
          method: init.method, headers: init.headers, body: JSON.stringify(next)
        }).then(function (res) {
          /* 模型不支持看图：退回纯文字再来一次，但要明确告诉它这次没看到图，
             否则它会顺着“你看得到”的规则编图里的内容。 */
          if (res && res.status >= 400) {
            return orig.call(window, input, {
              method: init.method, headers: init.headers,
              body: JSON.stringify(withoutVisionBody(body))
            });
          }
          return res;
        });
      }).catch(function () {
        return orig.call(window, input, {
          method: init.method, headers: init.headers,
          body: JSON.stringify(withoutVisionBody(body))
        });
      });
    };
    window.__plusFetch = true;
  }

  /* ---------------- 四、右上角：TA 的人设 ---------------- */
  var CSS = [
    '.mpc-mask{position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.28);display:flex;align-items:flex-end;justify-content:center;}',
    '.mpc-sheet{width:100%;max-width:430px;max-height:86vh;overflow-y:auto;background:rgba(255,255,255,.98);',
    '  backdrop-filter:blur(24px) saturate(1.2);-webkit-backdrop-filter:blur(24px) saturate(1.2);',
    '  border-radius:22px 22px 0 0;padding:14px 18px calc(16px + env(safe-area-inset-bottom,0px));',
    '  box-shadow:0 -10px 40px rgba(0,0,0,.16);font-family:-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;color:#111;}',
    '.mpc-grab{width:36px;height:4px;border-radius:2px;background:#d9dbe0;margin:0 auto 14px;}',
    '.mpc-top{display:flex;align-items:center;gap:14px;margin-bottom:16px;}',
    '.mpc-face{width:64px;height:64px;border-radius:20px;overflow:hidden;flex:none;background:#f1f2f4;',
    '  display:grid;place-items:center;font-size:calc(var(--font-scale) * 22px);font-weight:600;color:#5c6168;border:1px solid rgba(0,0,0,.06);}',
    '.mpc-face img{width:100%;height:100%;object-fit:cover;display:block;}',
    '.mpc-face:active{opacity:.7;}',
    '.mpc-hd b{display:block;font-size:calc(var(--font-scale) * 17px);font-weight:600;margin-bottom:4px;}',
    '.mpc-hd span{font-size:calc(var(--font-scale) * 12px);color:#8b8f96;}',
    '.mpc-lab{display:block;font-size:calc(var(--font-scale) * 12.5px);color:#8b8f96;margin:14px 0 6px;}',
    '.mpc-ta,.mpc-in{width:100%;box-sizing:border-box;border:1px solid #e6e8ec;border-radius:12px;',
    '  padding:11px 12px;font-size:calc(var(--font-scale) * 14.5px);line-height:1.55;background:#fafbfc;color:#111;font-family:inherit;resize:vertical;}',
    '.mpc-ta{min-height:132px;}',
    '.mpc-ta:focus,.mpc-in:focus{outline:none;border-color:#c9cdd4;background:#fff;}',
    '.mpc-btns{display:flex;gap:10px;margin-top:18px;}',
    '.mpc-btns button{flex:1;height:46px;border:0;border-radius:14px;font-size:calc(var(--font-scale) * 15.5px);font-weight:600;cursor:pointer;}',
    '.mpc-btns .mpc-cancel{background:#f2f3f5;color:#4a4f57;}',
    '.mpc-btns .mpc-ok{background:#0b0c0e;color:#fff;}',
    '.mpc-btns .mpc-ok:active{transform:scale(.985);}'
  ].join('');

  function injectCSS() {
    if (document.getElementById('mpc-css')) return;
    var st = document.createElement('style');
    st.id = 'mpc-css';
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  function readContact(id) {
    var list = [];
    try { list = d1List(); } catch (e) { return null; }
    for (var i = 0; i < list.length; i++) { if (list[i] && list[i].id === id) return list[i]; }
    return null;
  }

  function saveContact(id, patch) {
    var list = [];
    try { list = d1List(); } catch (e) { return false; }
    var hit = null;
    list.forEach(function (c) { if (c && c.id === id) hit = c; });
    if (!hit) return false;
    for (var k in patch) { if (Object.prototype.hasOwnProperty.call(patch, k)) hit[k] = patch[k]; }
    hit.updatedAt = Date.now();
    if (window.Miya && Miya.D1Sync) { Miya.D1Sync.saveContacts(list); }
    else { Miya.store.set(KEY, list); }
    return true;
  }

  function openPersona(id) {
    var c = readContact(id);
    if (!c) return;
    injectCSS();

    var pending = c.avatar || '';
    var mask = document.createElement('div');
    mask.className = 'mpc-mask';
    mask.innerHTML = [
      '<div class="mpc-sheet">',
      '  <div class="mpc-grab"></div>',
      '  <div class="mpc-top">',
      '    <div class="mpc-face" data-face>' + (pending ? '<img src="' + esc(pending) + '" alt="">' : esc((c.name || '?').slice(0, 1))) + '</div>',
      '    <div class="mpc-hd"><b>' + esc(c.note || c.name || 'TA') + '</b><span>点头像换一张</span></div>',
      '  </div>',
      '  <label class="mpc-lab">人设（TA 是什么人、怎么说话、和你的关系）</label>',
      '  <textarea class="mpc-ta" data-persona placeholder="例：28 岁，做设计，话不多，喜欢反问，嘴硬心软。">' + esc(c.persona || '') + '</textarea>',
      '  <label class="mpc-lab">性格（一行，选填）</label>',
      '  <input class="mpc-in" data-personality placeholder="冷淡 / 温柔 / 毒舌……" value="' + esc(c.personality || '') + '">',
      '  <div class="mpc-btns">',
      '    <button type="button" class="mpc-cancel" data-cancel>取消</button>',
      '    <button type="button" class="mpc-ok" data-ok>保存</button>',
      '  </div>',
      '</div>'
    ].join('');
    document.body.appendChild(mask);

    var faceEl = mask.querySelector('[data-face]');
    var picker = document.createElement('input');
    picker.type = 'file';
    picker.accept = 'image/*';
    picker.hidden = true;
    document.body.appendChild(picker);

    faceEl.addEventListener('click', function () { picker.click(); });
    picker.addEventListener('change', function () {
      var f = picker.files && picker.files[0];
      picker.value = '';
      if (!f) return;
      var fr = new FileReader();
      fr.onload = function () {
        shrink(String(fr.result || ''), 480, 0.86).then(function (small) {
          if (!small) { Miya.toast && Miya.toast('这张图读不出来'); return; }
          pending = small;
          faceEl.innerHTML = '<img src="' + esc(small) + '" alt="">';
        });
      };
      fr.readAsDataURL(f);
    });

    function close() {
      if (mask.parentNode) mask.parentNode.removeChild(mask);
      if (picker.parentNode) picker.parentNode.removeChild(picker);
    }
    mask.querySelector('[data-cancel]').addEventListener('click', close);
    mask.addEventListener('click', function (e) { if (e.target === mask) close(); });

    mask.querySelector('[data-ok]').addEventListener('click', function () {
      var persona = String(mask.querySelector('[data-persona]').value || '').trim();
      var personality = String(mask.querySelector('[data-personality]').value || '').trim();
      var ok = saveContact(id, { avatar: pending, persona: persona, personality: personality });
      close();
      if (!ok) { Miya.toast && Miya.toast('没找到这个角色'); return; }
      if (window.Miya && typeof Miya.refreshThread === 'function') { try { Miya.refreshThread(); } catch (e) {} }
      Miya.toast && Miya.toast('已保存');
    });
  }

  var PERSON_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" ' +
    'stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="3.6"/>' +
    '<path d="M4.8 20c.6-3.6 3.6-5.6 7.2-5.6s6.6 2 7.2 5.6"/></svg>';

  function threadId() {
    var m = /^#\/app\/chat\/([^/?#]+)/.exec(location.hash || '');
    if (!m) return '';
    var id = m[1];
    if (id === 'new' || id === 'requests' || id === 'post' || id === 'char' || id === 'info') return '';
    return id;
  }

  function injectButton() {
    var id = threadId();
    if (!id) return;
    var end = document.querySelector('.oq-nav-end');
    if (!end || end.querySelector('[data-mpc-persona]')) return;
    var btn = document.createElement('button');
    btn.className = 'oq-nav-btn';
    btn.type = 'button';
    btn.setAttribute('data-mpc-persona', '1');
    btn.setAttribute('aria-label', 'TA 的人设');
    btn.setAttribute('title', 'TA 的人设');
    btn.innerHTML = PERSON_ICON;
    btn.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      openPersona(id);
    });
    var menu = end.querySelector('[data-menu]');
    end.insertBefore(btn, menu || null);
  }

  function watchThread() {
    injectButton();
    if (window.__plusWatch) return;
    window.__plusWatch = true;
    var timer = 0;
    var obs = new MutationObserver(function () {
      if (timer) return;
      timer = setTimeout(function () { timer = 0; injectButton(); }, 120);
    });
    obs.observe(document.body, { childList: true, subtree: true });
    window.addEventListener('hashchange', function () { setTimeout(injectButton, 60); });
  }

  /* ---------------- 启动 ---------------- */
  function boot() {
    /* 顶栏只剩通话了，人设入口挪进底栏加号面板，用这个钩子叫起来 */
    try { window.MiyaChatPlus = { openPersona: openPersona }; } catch (e) {}
    patchBuild();
    patchStore();
    patchFetch();
    watchThread();
  }

  boot();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else setTimeout(boot, 0);
})();
