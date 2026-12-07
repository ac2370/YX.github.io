/* ==========================================================================
   画像：给「我」和每个角色存一张参考照片 + 一句外貌描述，出图时用来锁脸
   - 存 IndexedDB（miya_face_v1 / faces），一张 640px 的 webp，几十 KB
   - 生图优先走 /images/edits（带图），失败或没有参考图就退 /images/generations（纯文字）
   - NAI 这类不吃参考图的模型，只发文字描述
   ========================================================================== */
(function () {
  'use strict';

  const Miya = window.Miya;
  if (!Miya || !Miya.store) { console.warn('[face] Miya 还没就绪'); return; }

  const DB_NAME = 'miya_face_v1';
  const DB_VER = 1;
  const STORE = 'faces';
  const FALLBACK = 'miya.face.fallback';
  const CONTACTS_KEY = 'chat.contacts.v5';

  /* map: { me: {k,img,note,t}, [contactId]: {...} } */
  const S = { ready: false, loading: null, map: Object.create(null), err: '' };

  /* ========================= 本地库 ========================= */
  let dbp = null;

  function openDB() {
    if (dbp) return dbp;
    dbp = new Promise(function (res, rej) {
      if (!window.indexedDB) { rej(new Error('这台设备不支持 IndexedDB')); return; }
      const req = indexedDB.open(DB_NAME, DB_VER);
      req.onupgradeneeded = function () {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'k' });
      };
      req.onsuccess = function () { res(req.result); };
      req.onerror = function () { rej(req.error || new Error('打不开本地库')); };
    });
    return dbp;
  }

  function withStore(mode, fn) {
    return openDB().then(function (db) {
      const st = db.transaction(STORE, mode).objectStore(STORE);
      return new Promise(function (res, rej) {
        const r = fn(st);
        r.onsuccess = function () { res(r.result); };
        r.onerror = function () { rej(r.error); };
      });
    });
  }

  function readAll() { return withStore('readonly', function (st) { return st.getAll(); }); }
  function writeOne(rec) { return withStore('readwrite', function (st) { return st.put(rec); }); }
  function removeOne(k) { return withStore('readwrite', function (st) { return st.delete(k); }); }

  /* IndexedDB 用不了时退到 localStorage（存不了几张，聊胜于无） */
  function readFallback() {
    try {
      const raw = localStorage.getItem(FALLBACK);
      if (!raw) return [];
      const arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }
  function writeFallback(list) {
    try { localStorage.setItem(FALLBACK, JSON.stringify(list)); } catch (e) { }
  }

  /* ========================= 读取全部 ========================= */
  function loadAll(force) {
    if (S.ready && !force) return Promise.resolve(S.map);
    if (S.loading) return S.loading;

    S.loading = readAll()
      .then(function (list) {
        S.map = Object.create(null);
        (list || []).forEach(function (rec) {
          if (rec && rec.k) S.map[rec.k] = rec;
        });
        S.err = '';
      })
      .catch(function (e) {
        S.err = String((e && e.message) || e);
        console.warn('[face] 读取失败，退到 localStorage', e);
        S.map = Object.create(null);
        readFallback().forEach(function (rec) {
          if (rec && rec.k) S.map[rec.k] = rec;
        });
      })
      .then(function () {
        S.ready = true;
        S.loading = null;
        return S.map;
      });

    return S.loading;
  }

  /* ========================= 写入 / 删除 ========================= */
  function setFace(k, patch) {
    if (!k) return Promise.reject(new Error('缺少 key'));
    const old = S.map[k] || {};
    const rec = {
      k: k,
      img: patch && patch.img != null ? patch.img : (old.img || ''),
      note: patch && patch.note != null ? patch.note : (old.note || ''),
      t: Date.now()
    };

    const done = function () {
      S.map[k] = rec;
      S.ready = true;
      return rec;
    };

    return writeOne(rec).then(done).catch(function (e) {
      /* 存不进 IDB 就退到 localStorage */
      const list = readFallback().filter(function (x) { return x && x.k !== k; });
      list.push(rec);
      writeFallback(list);
      console.warn('[face] IDB 写入失败，已退到 localStorage', e);
      return done();
    });
  }

  function delFace(k) {
    if (!k) return Promise.resolve();
    delete S.map[k];
    return removeOne(k).catch(function () {
      writeFallback(readFallback().filter(function (x) { return x && x.k !== k; }));
    });
  }

  /* ========================= 图片压缩 ========================= */
  function readFile(file) {
    return new Promise(function (res, rej) {
      if (!file) { rej(new Error('没有文件')); return; }
      const fr = new FileReader();
      fr.onload = function () { res(String(fr.result || '')); };
      fr.onerror = function () { rej(new Error('读不出这张图')); };
      fr.readAsDataURL(file);
    });
  }

  function shrink(src, maxSide, q) {
    return new Promise(function (res, rej) {
      const img = new Image();
      img.onload = function () {
        const w0 = img.naturalWidth || img.width;
        const h0 = img.naturalHeight || img.height;
        if (!w0 || !h0) { rej(new Error('这张图打不开')); return; }
        const sc = Math.min(1, maxSide / Math.max(w0, h0));
        const w = Math.max(1, Math.round(w0 * sc));
        const h = Math.max(1, Math.round(h0 * sc));
        const cv = document.createElement('canvas');
        cv.width = w;
        cv.height = h;
        const g = cv.getContext('2d');
        g.fillStyle = '#fff';
        g.fillRect(0, 0, w, h);
        g.drawImage(img, 0, 0, w, h);
        let out = '';
        try { out = cv.toDataURL('image/webp', q); } catch (e) { out = ''; }
        if (!out || out.indexOf('data:image/webp') !== 0) {
          out = cv.toDataURL('image/jpeg', q);
        }
        res(out);
      };
      img.onerror = function () { rej(new Error('这张图打不开')); };
      img.src = src;
    });
  }

  /* 用户选一张照片 → 压到 640 长边，返回 dataURL */
  function pickFile(file) {
    return readFile(file)
      .then(function (src) { return shrink(src, 640, 0.86); })
      .then(function (out) {
        if (out.length > 260000) return shrink(out, 480, 0.78);
        return out;
      });
  }

  /* ========================= 联系人 ========================= */
  function contacts() {
    const arr = Miya.store.get(CONTACTS_KEY, []);
    return Array.isArray(arr) ? arr : [];
  }

  function findContact(cid) {
    const arr = contacts();
    for (let i = 0; i < arr.length; i++) {
      if (arr[i] && arr[i].id === cid) return arr[i];
    }
    return null;
  }

  function myName() {
    try {
      return (Miya.Identity && Miya.Identity.name && Miya.Identity.name()) || '我';
    } catch (e) { return '我'; }
  }

  function labelOf(k) {
    if (k === 'me') return myName();
    const c = findContact(k);
    return (c && (c.note || c.name)) || 'TA';
  }

  /* ========================= 提示词 ========================= */
  const STYLE = '真实手机随手拍的照片，非插画，非 3D 渲染，非二次元，轻微噪点，自然光，生活感';

  const TAIL = '只要一张照片，不要拼图、不要边框、不要文字水印、不要多余的手指，五官自然';

  function shut(kind, o) {
    o = o || {};
    const cName = o.cName || '对方';
    const meName = o.meName || '我';
    const place = String(o.place || '').trim();

    if (kind === 'you') {
      return cName + '用手机后置镜头偷偷拍下的一张' + meName + '的照片，' +
        meName + '在画面中间，' + (place ? place + '，' : '') + '没摆姿势，很自然的一瞬间';
    }
    if (kind === 'both') {
      return cName + '和' + meName + '的合照，两个人靠得很近，' +
        (place ? '在' + place + '，' : '') + '一起看镜头，笑得松，手机自拍的距离';
    }
    return cName + '举着手机自拍，前置镜头，脸离得很近，' +
      (place ? place + '，' : '') + '随手拍的样子，没有滤镜感';
  }

  function noteOf(k) {
    const f = S.map[k];
    return f ? String(f.note || '').trim() : '';
  }

  /* 世界书：勾了「生图」的书，按场景文字命中关键词的条目才进提示词（截短，别把画面带跑） */
  function worldBit(o) {
    const W = Miya.World;
    if (!W || typeof W.modulePrompt !== 'function') return '';
    const who = o.otherName || (o.otherKey ? labelOf(o.otherKey) : '') || '';
    const txt = W.modulePrompt('image', {
      /* 把角色 id 传进去：生图也按这个角色绑定的那几本世界书来 */
      id: o.otherKey || '',
      name: who,
      persona: o.otherKey ? (noteOf(o.otherKey) || '') : (noteOf('me') || '')
    }, [String(o.scene || ''), who].join(' '), 300);
    return txt ? ('画面所处的世界设定：' + txt) : '';
  }

  function buildPrompt(o, refsText) {
    const cfg = imageCfg();
    const bits = [STYLE];

    if (cfg.style) bits.push(cfg.style);

    if (o.scene) bits.push(String(o.scene));

    const people = [];
    if (o.meKey !== false) {
      people.push('画面里的「' + (o.meName || myName()) + '」：' + (noteOf('me') || '普通的中国年轻人，自然的样子'));
    }
    if (o.otherKey) {
      people.push('画面里的「' + (o.otherName || labelOf(o.otherKey)) + '」：' +
        (noteOf(o.otherKey) || '按他的人设想象出来的样子'));
    }
    if (people.length) bits.push(people.join('；'));

    if (refsText) bits.push(refsText);

    const wp = worldBit(o);
    if (wp) bits.push(wp);

    bits.push(TAIL);
    return bits.join('。').replace(/。。+/g, '。');
  }

  /* 参考图声明：告诉模型第几张是谁的什么 */
  function refsLine(list) {
    if (!list.length) return '';
    if (list.length === 1) {
      return '参考图里是「' + list[0].name + '」的真实长相，请严格沿用这张脸：脸型、五官比例、眼型、鼻子、发型、肤色都要一致，不要换脸、不要美化';
    }
    return '参考图按顺序：' + list.map(function (it, i) {
      return '第' + (i + 1) + '张是「' + it.name + '」';
    }).join('，') + '。请严格沿用这两张脸各自的长相，脸型、五官、发型、肤色都要一致，不要换脸、不要美化';
  }

  /* ========================= 接口 ========================= */
  function imageCfg() {
    const c = Miya.api.get('image') || {};
    return {
      base: String(c.baseUrl || '').trim().replace(/\/+$/, ''),
      key: String(c.apiKey || '').trim(),
      model: String(c.model || '').trim(),
      size: c.size || '1024x1024',
      style: String(c.prompt || '').trim(),
      negative: String(c.negative || '').trim(),
      seed: Number(c.seed) || 0
    };
  }

  /* NAI 这类只吃文字的模型：不试 edits，直接文字 */
  function isTextOnly(cfg) {
    return /novelai|^nai(?:[-_]|$)|nai-diffusion/i.test(cfg.model);
  }

  function pickSrc(d) {
    const item = d && d.data && d.data[0];
    if (!item) return '';
    if (item.b64_json) return 'data:image/png;base64,' + item.b64_json;
    return item.url || (item.image_url ? String(item.image_url) : '');
  }

  function errText(status, d) {
    if (status === 401) return '密钥无效或没有权限';
    if (status === 403) return '这个密钥没有调用该模型的权限';
    if (status === 404) return '地址不对，找不到接口';
    if (status === 429) return '触发限流或额度用完了';
    const m = d && d.error ? (d.error.message || JSON.stringify(d.error)) : '';
    return '服务商返回 ' + status + (m ? '：' + String(m).slice(0, 160) : '');
  }

  /* 带状态码的错误，方便上层判断要不要换个接口再试 */
  function upstream(status, d) {
    const e = new Error(errText(status, d));
    e.status = status;
    return e;
  }

  function netTip(msg) {
    if (/failed to fetch|networkerror|load failed|aborted/i.test(msg)) {
      return '浏览器把请求拦下了，多半是服务商没开跨域。换个支持浏览器直连的地址试试。';
    }
    return msg;
  }

  /* 把远端 url 抓成 dataURL，抓不到就原样用 url */
  function normalize(src) {
    if (!src || src.indexOf('http') !== 0) return Promise.resolve(src);
    return fetch(src)
      .then(function (r) { return r.blob(); })
      .then(function (b) {
        return new Promise(function (res) {
          const fr = new FileReader();
          fr.onload = function () { res(String(fr.result || src)); };
          fr.onerror = function () { res(src); };
          fr.readAsDataURL(b);
        });
      })
      .catch(function () { return src; });
  }

  function toBlob(dataUrl) {
    return fetch(dataUrl).then(function (r) { return r.blob(); });
  }

  /* ---------- /images/edits（带参考图） ---------- */
  function callEdits(cfg, prompt, refs, log) {
    const url = cfg.base + '/images/edits';
    log('正在把参考图一起发过去…');

    return Promise.all(refs.map(function (it, i) {
      return toBlob(it.img).then(function (b) {
        return new File([b], 'ref' + (i + 1) + '.png', { type: b.type || 'image/png' });
      });
    })).then(function (files) {
      const fd = new FormData();
      fd.append('prompt', prompt);
      fd.append('n', '1');
      fd.append('size', cfg.size);
      if (cfg.model) fd.append('model', cfg.model);
      /* 反向词在带参考图这条路上以前会丢，这里补上；网关不认也无害 */
      if (cfg.negative) fd.append('negative_prompt', cfg.negative);
      if (files.length === 1) {
        fd.append('image', files[0]);
      } else {
        files.forEach(function (f) { fd.append('image[]', f); });
      }

      return fetch(url, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + cfg.key },
        body: fd
      });
    }).then(function (r) {
      return r.json().catch(function () { return null; }).then(function (d) {
        if (!r.ok) throw upstream(r.status, d);
        const src = pickSrc(d);
        if (!src) throw new Error('返回里没有图片');
        return src;
      });
    });
  }

  /* ---------- /images/generations（纯文字） ---------- */
  function callGen(cfg, prompt, log) {
    const url = cfg.base + '/images/generations';
    log('正在出图…');

    const payload = { prompt: prompt, n: 1, size: cfg.size };
    if (cfg.model) payload.model = cfg.model;
    if (cfg.seed > 0) payload.seed = cfg.seed;
    if (cfg.negative) payload.negative_prompt = cfg.negative;

    return fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + cfg.key
      },
      body: JSON.stringify(payload)
    }).then(function (r) {
      return r.json().catch(function () { return null; }).then(function (d) {
        if (!r.ok) throw upstream(r.status, d);
        const src = pickSrc(d);
        if (!src) throw new Error('返回里没有图片');
        return src;
      });
    });
  }

  /* ========================= 出图主入口 =========================
     o = { refs:['me', cid], meKey, otherKey, meName, otherName, scene, size, log }
     返回 Promise<dataURL>
     ============================================================ */
  function make(o) {
    o = o || {};
    const cfg = imageCfg();
    const log = typeof o.log === 'function' ? o.log : function () { };

    if (!cfg.base || !cfg.key) {
      return Promise.reject(new Error('还没填生图接口，去设置 → 生图模型里填'));
    }

    const refs = [];
    (o.refs || []).forEach(function (k) {
      const f = S.map[k];
      if (f && f.img) refs.push({ k: k, img: f.img, name: labelOf(k) });
    });

    const prompt = buildPrompt(o, refsLine(refs));
    const size = o.size || cfg.size;

    const plain = function () {
      return callGen(Object.assign({}, cfg, { size: size }), prompt, log)
        .then(normalize)
        .catch(function (e) { throw new Error(netTip(String((e && e.message) || e))); });
    };

    if (!refs.length || isTextOnly(cfg)) {
      return plain();
    }

    return callEdits(Object.assign({}, cfg, { size: size }), prompt, refs, log)
      .then(normalize)
      .catch(function (e) {
        const msg = String((e && e.message) || e);
        const st = (e && e.status) || 0;
        /* 网关不认 edits、地址不对、CORS —— 这些换纯文字还有救 */
        const soft = /failed to fetch|networkerror|load failed/i.test(msg) ||
          st === 400 || st === 404 || st === 405 || st === 415 || st === 422 || st === 501;
        if (soft) {
          log('带图失败，改用文字描述重试…');
          return plain();
        }
        throw e;
      });
  }

  /* ========================= 对外 ========================= */
  Miya.Face = {
    load: loadAll,
    ready: function () { return S.ready; },
    all: function () { return S.map; },
    get: function (k) { return S.map[k] || null; },
    has: function (k) { const f = S.map[k]; return !!(f && f.img); },
    count: function () {
      return Object.keys(S.map).filter(function (k) { return !!S.map[k].img; }).length;
    },
    set: setFace,
    del: delFace,
    pick: pickFile,
    make: make,
    shut: shut,
    label: labelOf,
    myName: myName,
    contacts: contacts,
    findContact: findContact,
    prompt: function (kind, o) {
      const cfg = imageCfg();
      if (!cfg.base) return '';
      return buildPrompt(Object.assign({ scene: shut(kind, o) }, o || {}), '');
    }
  };

  /* 先把库里已有的读进内存，出图时同步取得到 */
  loadAll();

  Miya.Face.readyNow = function () { return loadAll(); };
})();
