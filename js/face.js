/* ==========================================================================
   画像：给「我」和每个角色存一张参考照片 + 一句外貌描述，出图时用来锁脸
   - 存 IndexedDB（miya_face_v1 / faces），一张 640px 的 webp，几十 KB
   - 生图优先走 /images/generations + image 字段（参考长相、自由构图），不认再退 /images/edits（底图编辑），最后纯文字
   - 自动判断露脸/不露脸：纯生活场景（食物/风景/桌面/背影等）不发参考图、不出正脸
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
    if (window.Miya && Miya.D1Sync) return Miya.D1Sync.readContacts();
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

  const TAIL = '只要一张照片，不要拼图、不要边框、不要文字水印、不要多余的手指，五官自然，面部对称，五官不畸形';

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

  function buildPrompt(o, refsText, noFace) {
    const cfg = imageCfg();
    const bits = [STYLE];

    if (cfg.style) bits.push(cfg.style);

    if (o.scene) bits.push(String(o.scene));

    const people = [];
    if (!noFace) {
      if (o.meKey !== false) {
        people.push('画面里的「' + (o.meName || myName()) + '」：' + (noteOf('me') || '普通的中国年轻人，自然的样子'));
      }
      if (o.otherKey) {
        people.push('画面里的「' + (o.otherName || labelOf(o.otherKey)) + '」：' +
          (noteOf(o.otherKey) || '按他的人设想象出来的样子'));
      }
    }
    if (people.length) bits.push(people.join('；'));

    if (refsText) bits.push(refsText);

    const wp = worldBit(o);
    if (wp) bits.push(wp);

    bits.push(TAIL);
    return bits.join('。').replace(/。。+/g, '。');
  }

  /* 参考图声明：告诉模型第几张是谁的什么（参考长相，不照搬姿态） */
  function refsLine(list) {
    if (!list.length) return '';
    if (list.length === 1) {
      return '参考图里是「' + list[0].name + '」的长相，仅作为面部特征参考：保留其脸型、五官、发型、肤色的大致特征；姿势、角度、构图、背景按场景重新生成，不要照搬参考图的姿态和拍摄角度';
    }
    return '参考图按顺序：' + list.map(function (it, i) {
      return '第' + (i + 1) + '张是「' + it.name + '」';
    }).join('，') + '。分别参考这两张脸的面部特征，保留各自脸型、五官、发型、肤色；姿势、角度、构图按场景重新生成，不要照搬参考图的姿态和拍摄角度';
  }

  /* 不露脸（纯生活场景）声明：不发参考图、不出正脸 */
  function noFaceLine() {
    return '画面不出现人物正脸；可只拍景物、食物、环境、手部、背影或局部，不要人脸特写';
  }

  /* 自动判断：场景描述里是有人脸出镜，还是纯生活场景 */
  const FACE_WORDS = ['自拍', '合照', '合影', '看镜头', '人脸', '正脸', '侧脸', '出镜', '人物', '两个人', '拍我', '拍一张我', '露脸'];
  const NOFACE_WORDS = ['饭', '菜', '食物', '吃的', '饮料', '咖啡', '奶茶', '水果', '早餐', '午餐', '晚餐', '零食', '外卖', '桌面', '桌子', '房间', '卧室', '窗', '风景', '天空', '街景', '街道', '夜景', '背影', '杯子', '书', '花', '猫', '狗', '宠物', '晚霞', '夕阳', '景色', '汤', '面条', '盖饭', '水杯', '电脑屏幕', '手机屏幕'];

  function judgeFace(scene) {
    const s = String(scene || '');
    if (!s) return 'face';
    for (let i = 0; i < FACE_WORDS.length; i++) if (s.indexOf(FACE_WORDS[i]) >= 0) return 'face';
    for (let j = 0; j < NOFACE_WORDS.length; j++) if (s.indexOf(NOFACE_WORDS[j]) >= 0) return 'noface';
    return 'face';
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
      seed: Number(c.seed) || 0,
      /* 锁脸对象：auto 跟场景 / me 只锁我 / other 只锁对方 / both 两个人 */
      faceMode: String(c.faceMode || 'auto'),
      faceContact: String(c.faceContact || '')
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

  /* 统一转成 PNG：有的服务商只认 png/jpg，webp 会直接 400 */
  function toPngBlob(dataUrl) {
    return new Promise(function (res, rej) {
      var img = new Image();
      img.onload = function () {
        var cv = document.createElement('canvas');
        cv.width = img.naturalWidth || img.width;
        cv.height = img.naturalHeight || img.height;
        cv.getContext('2d').drawImage(img, 0, 0);
        cv.toBlob(function (b) {
          if (b) res(b); else rej(new Error('参考图转 PNG 失败'));
        }, 'image/png');
      };
      img.onerror = function () { rej(new Error('参考图打不开')); };
      img.src = dataUrl;
    });
  }

  /* 只收一张参考图的服务商：把两张脸拼成左右一格，至少都带上 */
  function composeTwo(refs) {
    return new Promise(function (res) {
      var W = 512, H = 640, done = 0, total = Math.min(2, refs.length);
      var cv = document.createElement('canvas');
      cv.width = W * total; cv.height = H;
      var g = cv.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
      function finish() {
        if (++done === total) res(cv.toDataURL('image/jpeg', 0.9));
      }
      refs.slice(0, 2).forEach(function (r, i) {
        var img = new Image();
        img.onload = function () {
          var sc = Math.min(W / img.width, H / img.height);
          var w = img.width * sc, h = img.height * sc;
          g.drawImage(img, i * W + (W - w) / 2, (H - h) / 2, w, h);
          finish();
        };
        img.onerror = finish;
        img.src = r.img;
      });
    });
  }

  /* ---------- /images/edits（带参考图） ---------- */
  function callEdits(cfg, prompt, refs, log) {
    const url = cfg.base + '/images/edits';
    log('正在把参考图一起发过去…');

    return Promise.all(refs.map(function (it, i) {
      return toPngBlob(it.img).then(function (b) {
        return new File([b], 'ref' + (i + 1) + '.png', { type: 'image/png' });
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

  /* ---------- /images/generations 带参考图（Seedream / 部分网关走这条） ---------- */
  function callGenRefs(cfg, prompt, refs, log, mode) {
    const url = cfg.base + '/images/generations';
    log('正在带着参考图重试…');

    const payload = { prompt: prompt, n: 1, size: cfg.size };
    if (cfg.model) payload.model = cfg.model;
    if (cfg.seed > 0) payload.seed = cfg.seed;
    if (cfg.negative) payload.negative_prompt = cfg.negative;
    payload.image = mode === 'array' ? refs.map(function (r) { return r.img; }) : refs[0].img;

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

  function softFail(e) {
    const msg = String((e && e.message) || e);
    const st = (e && e.status) || 0;
    /* 网关不认 edits、地址不对、CORS、参数不认 —— 这些换别的通道还有救 */
    return /failed to fetch|networkerror|load failed/i.test(msg) ||
      st === 400 || st === 404 || st === 405 || st === 415 || st === 422 || st === 501;
  }

  /* ========================= 出图主入口 =========================
     o = { refs:['me', cid], meKey, otherKey, meName, otherName, scene, size, log, warn }
     返回 Promise<{src, path}>；path = edits | image-ref | text
     - edits：OpenAI /images/edits（multipart，带图）
     - image-ref：/images/generations + image 字段（Seedream 这类）
     - text：纯文字（没锁脸）
     ============================================================ */
  /* 按「锁脸对象」设置挑参考图 key；auto 就用调用方给的 */
  function keysForMode(list, mode, contactId) {
    if (!mode || mode === 'auto') return null;
    const withImg = function (k) { const f = S.map[k]; return !!(f && f.img); };
    const others = contacts().filter(function (c) { return c && c.id && withImg(c.id); });
    const pickOther = function () {
      if (contactId && withImg(contactId)) return contactId;
      return (others[0] && others[0].id) || '';
    };
    if (mode === 'me') {
      return withImg('me') ? ['me'] : (list || []).slice();
    }
    if (mode === 'other') {
      const k = pickOther();
      return k ? [k] : (list || []).slice();
    }
    if (mode === 'both') {
      const k = pickOther();
      if (withImg('me') && k) return ['me', k];
      if (withImg('me')) return ['me'];
      return k ? [k] : (list || []).slice();
    }
    return null;
  }

  function run(o) {
    o = o || {};
    const cfg = imageCfg();
    const log = typeof o.log === 'function' ? o.log : function () { };

    if (!cfg.base || !cfg.key) {
      return Promise.reject(new Error('还没填生图接口，去设置 → 生图模型里填'));
    }

    /* 冷启动时 IndexedDB 还没读完，先等画像就位，否则会误判“没有参考图” */
    return (S.ready ? Promise.resolve() : loadAll()).then(function () {
      const forced = keysForMode(o.refs || [], cfg.faceMode, cfg.faceContact);
      const wanted = forced || o.refs || [];
      const refs = [];
      wanted.forEach(function (k) {
        const f = S.map[k];
        if (f && f.img) refs.push({ k: k, img: f.img, name: labelOf(k) });
      });

      /* 自动判断露脸/不露脸：纯生活场景不发参考图、不出正脸 */
      const noFace = judgeFace(o.scene) === 'noface';
      const finalRefs = noFace ? [] : refs;
      const refsText = noFace ? noFaceLine() : refsLine(finalRefs);

      const prompt = buildPrompt(o, refsText, noFace);
      const size = o.size || cfg.size;

      let warned = false;
      function warnFlat() {
        if (o.warn === false || warned) return;
        warned = true;
        try { Miya.toast('参考图没被服务商接受，这张是纯文字画的，脸可能不像', 2800); } catch (e) { }
      }

      function plain() {
        return callGen(Object.assign({}, cfg, { size: size }), prompt, log)
          .then(normalize)
          .then(function (src) { return { src: src, path: 'text' }; })
          .catch(function (e) { throw new Error(netTip(String((e && e.message) || e))); });
      }

      if (!finalRefs.length || isTextOnly(cfg)) {
        return plain();
      }

      const fullCfg = Object.assign({}, cfg, { size: size });

      /* 优先：generations + image 字段（参考长相、自由构图） */
      return callGenRefs(fullCfg, prompt, finalRefs, log, 'array')
        .then(normalize)
        .then(function (src) { return { src: src, path: 'image-ref' }; })
        .catch(function (e) {
          if (!softFail(e)) throw e;
          log('generations 带图没走通（' + String((e && e.message) || e).slice(0, 40) + '），退 edits 底图编辑…');

          /* 兜底：edits multipart（底图编辑，会保留部分构图） */
          return callEdits(fullCfg, prompt, finalRefs, log)
            .then(normalize)
            .then(function (src) { return { src: src, path: 'edits' }; })
            .catch(function (e2) {
              if (!softFail(e2)) throw e2;

              if (finalRefs.length === 1) {
                return callGenRefs(fullCfg, prompt, finalRefs, log, 'string')
                  .then(normalize)
                  .then(function (src) { return { src: src, path: 'image-ref' }; });
              }

              /* 只收一张图的服务商：把两张脸拼成左右一格再发 */
              return composeTwo(finalRefs).then(function (cmp) {
                const p2 = prompt + '。参考图是一张左右并排的对照图：左格是「' +
                  finalRefs[0].name + '」，右格是「' + finalRefs[1].name + '」，请分别沿用这两张脸，不要混在一起';
                return callGenRefs(fullCfg, prompt, [{ img: cmp, name: '对照图' }], log, 'string')
                  .then(normalize)
                  .then(function (src) { return { src: src, path: 'image-ref' }; });
              });
            })
            .catch(function (e3) {
              if (!softFail(e3)) throw e3;
              log('参考图没被接受，这次退回纯文字');
              warnFlat();
              return plain();
            });
        });
    });
  }

  function make(o) {
    return run(o).then(function (r) { return r.src; });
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
    makeDetailed: run,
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
