/* =========================================================
 * js/call.js —— 通话（iOS 风格）
 * ---------------------------------------------------------
 * 入口：聊天页右上角电话图标 → 底部弹层选「视频通话 / 语音通话」。
 *
 * 语音屏：深色模糊底 + 头像圆 + 名字 + 状态计时 + 字幕 + 三格圆钮。
 * 视频屏：对方画面整幅铺满（可在聊天信息里上传），右下角挂自己的
 *         小窗画面，控件浮在画面上；没有上传图时回退成头像框。
 *
 * iOS Safari 的两条硬限制决定了交互形态：
 *   1. speechSynthesis 第一次发声必须在用户手势里，所以进通话时
 *      先播一个空 utterance 解锁，之后异步合成才不会静音。
 *   2. SpeechRecognition 每次 start() 也要求手势，且播放 TTS 时
 *      麦克风会被系统抢占。所以不是"一直免提监听"，而是
 *      「点一下麦克风 → 说一句 → 自动结束 → 提交 → 播报」。
 *
 * 麦克风要用户同意：第一次点麦克风弹系统式确认，选择记在联系人上
 * （callMic），聊天信息页也能手动改。
 * 视频通话不开摄像头，画面全部来自聊天信息里上传的两张图。
 *
 * 对外：Miya.Call.pick(contactId) / start(contactId, mode) / end()
 * =======================================================*/
(function () {
  'use strict';

  const Miya = window.Miya;
  if (!Miya) return;

  const esc = (s) => Miya.esc(s == null ? '' : s);
  const mmss = (s) => ('0' + Math.floor(s / 60)).slice(-2) + ':' + ('0' + (s % 60)).slice(-2);
  const clock = () => {
    const d = new Date();
    return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
  };

  const PHASE = {
    connecting: '正在呼叫…',
    idle: '通话中',
    listen: '正在听你说…',
    thinking: '对方正在思考…',
    speaking: '对方正在说话…'
  };

  const S = (d) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>';
  const SF = (d) => '<svg viewBox="0 0 24 24" fill="currentColor">' + d + '</svg>';

  const ICON = {
    hang: '<path d="M12 7.1c-4.9 0-8.9 2-9.2 7.4a1.5 1.5 0 0 0 .5 1.3l1.7 1.3a1.5 1.5 0 0 0 1.9-.1l1.8-1.6a1.3 1.3 0 0 0 .4-1.4l-.5-1.4a12.4 12.4 0 0 1 4.8 0l-.5 1.4a1.3 1.3 0 0 0 .4 1.4l1.8 1.6a1.5 1.5 0 0 0 1.9.1l1.7-1.3a1.5 1.5 0 0 0 .5-1.3c-.3-5.4-4.3-7.4-9.2-7.4z"/>',
    mic: '<rect x="9" y="3.2" width="6" height="10.6" rx="3"/><path d="M5.6 11.2a6.4 6.4 0 0 0 12.8 0M12 17.6V21"/>',
    key: '<rect x="3" y="6.6" width="18" height="10.8" rx="2.4"/><path d="M7 10h.01M10.4 10h.01M13.8 10h.01M17 10h.01M7.6 14h8.8"/>',
    again: '<path d="M4.4 12.4a7.6 7.6 0 1 0 2.3-5.6"/><path d="M4.2 5.2v4.4h4.4"/>',
    swap: '<path d="M4.6 9.2h14.2M15.4 5.8l3.4 3.4-3.4 3.4M19.4 14.8H5.2M8.6 11.4 5.2 14.8l3.4 3.4"/>',
    video: '<rect x="3" y="6.4" width="12.4" height="11.2" rx="2.4"/><path d="m15.4 11.4 4.2-2.4a.7.7 0 0 1 1 .6v4.8a.7.7 0 0 1-1 .6l-4.2-2.4z"/>',
    phone: '<path d="M6.4 4.2h2.7l1.5 3.8-1.9 1.4a10.6 10.6 0 0 0 5.9 5.9l1.4-1.9 3.8 1.5v2.7a1.8 1.8 0 0 1-2 1.8A15.4 15.4 0 0 1 4.6 6.2a1.8 1.8 0 0 1 1.8-2z"/>'
  };

  const displayName = (c) => (c.note || c.name || '未命名');

  let call = null;
  let sheet = null;

  /* ---------------- 音色 ---------------- */
  const voices = () => (window.speechSynthesis ? (window.speechSynthesis.getVoices() || []) : []);

  function pickVoice() {
    const vs = voices();
    if (!vs.length) return null;
    return vs.filter((v) => /zh[-_]?(CN|Hans)?/i.test(v.lang) || /Chinese|中文/i.test(v.name))[0]
      || vs.filter((v) => /^zh/i.test(v.lang))[0]
      || null;
  }
  if (window.speechSynthesis) {
    window.speechSynthesis.onvoiceschanged = function () { voices(); };
  }

  /* iOS 要求第一次 speak 在用户手势里，这里播一个空串把队列解锁 */
  function unlockSpeech() {
    const s = window.speechSynthesis;
    if (!s || unlockSpeech.done) return;
    unlockSpeech.done = true;
    try {
      const u = new SpeechSynthesisUtterance(' ');
      u.volume = 0;
      s.speak(u);
    } catch (e) {}
  }

  function speak(text, done) {
    let fired = false;
    let timer = null;
    const once = () => {
      if (fired) return;
      fired = true;
      if (timer) clearTimeout(timer);
      if (done) done();
    };

    const s = window.speechSynthesis;
    if (!s) {
      timer = setTimeout(once, Math.min(6000, 800 + text.length * 120));
      return;
    }

    const u = new SpeechSynthesisUtterance(text);
    const v = pickVoice();
    if (v) { u.voice = v; if (v.lang) u.lang = v.lang; }
    else u.lang = 'zh-CN';
    u.rate = call && call.rate ? call.rate : 1;
    u.onend = once;
    u.onerror = once;

    try { s.cancel(); s.speak(u); } catch (e) { once(); }
    /* 兜底：某些 iOS 版本 onend 不来 */
    timer = setTimeout(once, 4000 + text.length * 260);
  }

  /* ---------------- 权限确认（iOS 系统弹窗样式） ---------------- */
  function showPerm(title, text, cb) {
    const mask = document.createElement('div');
    mask.className = 'cl-perm-mask';
    mask.innerHTML = [
      '<div class="cl-perm">',
      '  <p class="cl-perm-title">' + esc(title) + '</p>',
      '  <p class="cl-perm-text">' + esc(text) + '</p>',
      '  <div class="cl-perm-btns">',
      '    <button type="button" data-deny>不允许</button>',
      '    <button type="button" data-allow>允许</button>',
      '  </div>',
      '</div>'
    ].join('');
    document.body.appendChild(mask);

    mask.addEventListener('click', (e) => {
      if (e.target === mask) return;
      const deny = e.target.closest('[data-deny]');
      const allow = e.target.closest('[data-allow]');
      if (!deny && !allow) return;
      mask.remove();
      cb(!!allow);
    });
  }

  /* 未决定就弹窗，已决定直接用记下来的结果 */
  function askMic(cb) {
    if (!call) return cb(false);
    const c = Miya.ChatPeek.get(call.id) || {};
    if (c.callMic === true) return cb(true);
    if (c.callMic === false) return cb(false);
    showPerm('“小手机”想要访问麦克风', '通话时需要听你说话，才能把你的话转成文字。', (ok) => {
      if (call) Miya.ChatPeek.patch(call.id, (t) => { t.callMic = ok; });
      cb(ok);
    });
  }

  function askCam(cb) {
    if (!call) return cb(false);
    const c = Miya.ChatPeek.get(call.id) || {};
    if (c.callCam === true) return cb(true);
    if (c.callCam === false) return cb(false);
    showPerm('“小手机”想要使用摄像头', '视频通话时把你的镜头画面显示在右上角小窗里，对方不会看到。', (ok) => {
      if (call) Miya.ChatPeek.patch(call.id, (t) => { t.callCam = ok; });
      cb(ok);
    });
  }

  /* 摄像头：拿到流就挂到右下小窗，盖住上传的「我」那张图 */
  function openCam() {
    if (!call || !call.dom.pipVideo) return;
    const want = call.facing || 'user';
    const got = (s) => {
      if (!call) { s.getTracks().forEach((t) => { try { t.stop(); } catch (e) {} }); return; }
      call.stream = s;
      call.dom.pipVideo.srcObject = s;
      call.dom.pipVideo.play().catch(() => {});
      call.dom.pip.classList.add('has-live');
    };
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      Miya.toast('这个环境没法开摄像头，先用上传的画面');
      return;
    }
    navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: want }, width: { ideal: 640 }, height: { ideal: 480 } },
      audio: false
    }).then(got).catch(() => {
      navigator.mediaDevices.getUserMedia({ video: true, audio: false })
        .then(got)
        .catch(() => { Miya.toast('摄像头没打开，先用上传的画面'); });
    });
  }

  function stopCam() {
    if (!call) return;
    if (call.stream) {
      call.stream.getTracks().forEach((t) => { try { t.stop(); } catch (e) {} });
      call.stream = null;
    }
    if (call.dom.pipVideo) {
      try { call.dom.pipVideo.srcObject = null; } catch (e) {}
    }
  }

  /* ---------------- 选择弹层 ---------------- */
  function closeSheet() {
    if (!sheet) return;
    sheet.remove();
    sheet = null;
  }

  function pick(contactId) {
    const c = Miya.ChatPeek.get(contactId);
    if (!c) return;
    closeSheet();

    const mask = document.createElement('div');
    mask.className = 'cl-sheet-mask';
    mask.innerHTML = [
      '<div class="cl-sheet-group">',
      '  <button class="cl-sheet-btn" type="button" data-pick="video">' + S(ICON.video) + '<span>视频通话</span></button>',
      '  <button class="cl-sheet-btn" type="button" data-pick="voice">' + S(ICON.phone) + '<span>语音通话</span></button>',
      '</div>',
      '<div class="cl-sheet-group is-single">',
      '  <button class="cl-sheet-btn is-cancel" type="button" data-cancel><span>取消</span></button>',
      '</div>'
    ].join('');
    document.body.appendChild(mask);
    sheet = mask;
    requestAnimationFrame(() => mask.classList.add('is-in'));

    mask.addEventListener('click', (e) => {
      if (e.target === mask) return closeSheet();
      if (e.target.closest('[data-cancel]')) return closeSheet();
      const b = e.target.closest('[data-pick]');
      if (!b) return;
      const mode = b.dataset.pick;
      closeSheet();
      unlockSpeech();
      start(contactId, mode);
    });
  }

  /* ---------------- 界面 ---------------- */
  function faceHTML(c) {
    if (c.avatar) return '<img src="' + esc(c.avatar) + '" alt="">';
    return '<span class="cl-initial">' + esc((c.name || '?').slice(0, 1)) + '</span>';
  }

  function mount(c, isVideo) {
    const video = !!isVideo;
    const peer = video ? (c.callVideoPeer || '') : '';
    const self = video ? (c.callVideoSelf || '') : '';
    const fallback = video && !c.callVideoPeer;

    const third = video
      ? '<button class="cl-cell" type="button" data-swap><i>' + S(ICON.swap) + '</i><span>切换</span></button>'
      : '<button class="cl-cell" type="button" data-again><i>' + S(ICON.again) + '</i><span>再说</span></button>';

    const faceBlock = (video && !fallback)
      ? ''
      : '<div class="cl-face">' + faceHTML(c) + '</div>';

    const bgSrc = video ? peer : (c.avatar || '');

    const layer = document.createElement('div');
    layer.className = 'cl-layer'
      + (video ? ' is-video is-full' : '')
      + (fallback ? ' is-fallback' : '');
    layer.innerHTML = [
      '<div class="cl-bg"' + (bgSrc ? ' style="background-image:url(\'' + esc(bgSrc) + '\')"' : '') + '></div>',
      video ? '<div class="cl-shade"></div>' : '',
      video
        ? '<div class="cl-pip' + (self ? ' has-img' : '') + '"' +
            (self ? ' style="background-image:url(\'' + esc(self) + '\')"' : '') + '>' +
            '<video data-pip autoplay muted playsinline></video>' +
            '<span>我</span>' +
          '</div>'
        : '',
      '<div class="cl-main">',
      '  <div class="cl-head">',
      '    ' + faceBlock,
      '    <div class="cl-name">' + esc(displayName(c)) + '</div>',
      '    <div class="cl-status"><span data-phase>正在呼叫…</span><i data-time></i></div>',
      '  </div>',
      '  <div class="cl-sub" data-lines></div>',
      '  <form class="cl-typing" data-typing hidden>',
      '    <input data-input type="text" placeholder="输入要说的话" autocomplete="off">',
      '  </form>',
      '  <div class="cl-pad">',
      '    <div class="cl-row">',
      '      <button class="cl-cell" type="button" data-mic><i>' + S(ICON.mic) + '</i><span data-mic-label>说话</span></button>',
      '      <button class="cl-cell" type="button" data-key><i>' + S(ICON.key) + '</i><span>键盘</span></button>',
      third,
      '    </div>',
      '    <button class="cl-hang" type="button" data-hang aria-label="挂断"><i>' + SF(ICON.hang) + '</i></button>',
      '  </div>',
      '</div>'
    ].join('');
    document.body.appendChild(layer);
    return layer;
  }

  /* 视频画面：主画面 / 小窗按 swapped 互换，缺一张时用另一张顶上 */
  function paintVideo() {
    if (!call || call.mode !== 'video') return;
    const c = Miya.ChatPeek.get(call.id) || {};
    const A = c.callVideoPeer || '';
    const B = c.callVideoSelf || '';
    const big = call.swapped ? (B || A) : (A || B);
    const small = call.swapped ? (A || B) : (B || A);
    const url = (s) => 'url("' + s.replace(/"/g, '%22') + '")';

    if (call.dom.bg && big) call.dom.bg.style.backgroundImage = url(big);
    if (call.dom.pip) {
      if (small) call.dom.pip.style.backgroundImage = url(small);
      call.dom.pip.classList.toggle('has-img', !!small);
    }
  }

  function sync() {
    if (!call) return;
    const d = call.dom;
    d.phase.textContent = PHASE[call.phase] || '';
    const secs = call.startedAt ? Math.floor((Date.now() - call.startedAt) / 1000) : 0;
    d.time.textContent = call.startedAt ? '· ' + mmss(secs) : '';

    d.lines.innerHTML = call.lines.slice(-3).map((l) =>
      '<p class="cl-line ' + l.who + '">' + esc(l.text) + '</p>'
    ).join('');

    d.mic.classList.toggle('is-on', call.phase === 'listen');
    d.micLabel.textContent = call.phase === 'listen' ? '听着…' : '说话';
    d.mic.disabled = call.phase !== 'idle';
    if (d.again) d.again.disabled = call.phase !== 'idle';
    if (d.swap) d.swap.disabled = call.phase !== 'idle' || !call.hasImg;
  }

  function push(who, text) {
    if (!call || !text) return;
    call.lines.push({ who: who, text: text });
    if (call.lines.length > 6) call.lines.shift();
    sync();
  }

  /* ---------------- 一轮对话 ---------------- */
  async function turn(text) {
    if (!call || call.phase !== 'idle') return;
    const id = call.id;
    const c = Miya.ChatPeek.get(id);
    if (!c) return;

    clearTimeout(call.autoTimer);
    closeTyping();
    call.phase = 'thinking';
    sync();

    if (text) {
      push('me', text);
      Miya.ChatPeek.patch(id, (t) => {
        t.messages.push({ from: 'me', type: 'text', text: text, t: clock(), call: true });
      });
    }

    const history = Miya.ChatPeek.history(id, 14);
    /* 名字跟着「设置 → 我的身份」走 */
    const meName = (window.Miya && window.Miya.Identity) ? window.Miya.Identity.name() : '(^_^)';
    const messages = Miya.World
      ? Miya.World.buildMessages(c, history, meName)
      : [{ role: 'system', content: '你正在和「' + meName + '」打电话，说得口语、短，像真的在通话。' }].concat(history);

    if (!text) {
      messages.push({ role: 'user', content: '（电话那头安静了几秒，说点什么，或者问问对方还在不在）' });
    }

    const res = await Miya.askAI(messages, Miya.World ? Miya.World.sampling() : null);
    if (!call || call.id !== id) return;

    if (!res || !res.reply) {
      call.phase = 'idle';
      sync();
      schedule();
      Miya.toast(res && res.error === 'not_configured' ? '后端还没配 key' : '对方没接上话');
      return;
    }

    const parsed = Miya.World ? Miya.World.parseReply(res.reply, c.name) : { text: res.reply };
    const line = String(parsed.text || '').trim();
    if (!line) {
      call.phase = 'idle';
      sync();
      schedule();
      return;
    }

    push('them', line);
    Miya.ChatPeek.patch(id, (t) => {
      t.messages.push({ from: 'them', type: 'text', text: line, t: clock(), call: true });
    });

    call.phase = 'speaking';
    sync();
    speak(line, () => {
      if (!call || call.id !== id) return;
      call.phase = 'idle';
      sync();
      schedule();
    });
  }

  /* ---------------- 自动搭话 ---------------- */
  function schedule() {
    if (!call) return;
    clearTimeout(call.autoTimer);
    if (call.auto === false) return;
    const span = Math.max(6, call.autoMax - call.autoMin);
    const wait = (call.autoMin + Math.random() * span) * 1000;
    call.autoTimer = setTimeout(() => {
      if (!call || call.phase !== 'idle') return;
      turn(null);
    }, wait);
  }

  /* ---------------- 聆听（点一下说一句） ---------------- */
  function startRec() {
    if (!call || call.phase !== 'idle') return;

    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      Miya.toast('这个浏览器不支持语音识别，点「键盘」打字吧');
      return;
    }

    let heard = '';
    let settled = false;

    let rec = null;
    try {
      rec = new SR();
      rec.lang = 'zh-CN';
      rec.interimResults = true;
      rec.continuous = false;
    } catch (e) { Miya.toast('语音识别起不来，点「键盘」打字吧'); return; }

    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(call && call.listenTimer);
      if (!call) return;
      call.rec = null;
      call.lines = call.lines.filter((l) => !l.raw);
      const text = heard.trim();
      call.phase = 'idle';
      sync();
      if (text) turn(text);
    };

    rec.onresult = (ev) => {
      let t = '';
      for (let i = 0; i < ev.results.length; i++) t += ev.results[i][0].transcript;
      heard = t;
      if (!call) return;
      call.lines = call.lines.filter((l) => !l.raw);
      call.lines.push({ who: 'me', text: t, raw: true });
      sync();
    };
    rec.onerror = () => {};
    rec.onend = finish;

    try {
      rec.start();
      call.rec = rec;
      call.phase = 'listen';
      sync();
      call.listenTimer = setTimeout(() => { try { rec.stop(); } catch (e) {} }, 15000);
    } catch (e) {
      Miya.toast('麦克风没打开，点「键盘」打字吧');
      call.phase = 'idle';
      sync();
    }
  }

  function listen() {
    if (!call || call.phase !== 'idle') return;
    askMic((ok) => {
      if (!ok) {
        Miya.toast('麦克风没授权，可以在「聊天信息」里打开，或者打字');
        return;
      }
      startRec();
    });
  }

  function stopListen() {
    if (!call) return;
    clearTimeout(call.listenTimer);
    if (call.rec) { try { call.rec.stop(); } catch (e) {} }
  }

  /* ---------------- 键盘 ---------------- */
  function openTyping() {
    if (!call) return;
    call.dom.typing.hidden = false;
    call.dom.input.focus();
  }
  function closeTyping() {
    if (!call) return;
    call.dom.typing.hidden = true;
    call.dom.input.blur();
  }

  /* ---------------- 生命周期 ---------------- */
  function start(id, mode) {
    if (call) return;
    const c = Miya.ChatPeek.get(id);
    if (!c) return;

    const video = mode === 'video';
    unlockSpeech();

    const layer = mount(c, video);
    call = {
      id: id,
      mode: video ? 'video' : 'voice',
      phase: 'connecting',
      startedAt: 0,
      lines: [],
      rec: null,
      swapped: false,
      hasImg: !!(c.callVideoPeer || c.callVideoSelf),
      stream: null,
      facing: 'user',
      autoTimer: null,
      auto: c.callAuto !== false,
      rate: typeof c.callRate === 'number' ? c.callRate : 1,
      autoMin: typeof c.callAutoMin === 'number' ? c.callAutoMin : 18,
      autoMax: typeof c.callAutoMax === 'number' ? c.callAutoMax : 40,
      layer: layer,
      dom: {
        bg: layer.querySelector('.cl-bg'),
        pip: layer.querySelector('.cl-pip'),
        pipVideo: layer.querySelector('[data-pip]'),
        phase: layer.querySelector('[data-phase]'),
        time: layer.querySelector('[data-time]'),
        lines: layer.querySelector('[data-lines]'),
        mic: layer.querySelector('[data-mic]'),
        micLabel: layer.querySelector('[data-mic-label]'),
        key: layer.querySelector('[data-key]'),
        again: layer.querySelector('[data-again]'),
        swap: layer.querySelector('[data-swap]'),
        hang: layer.querySelector('[data-hang]'),
        typing: layer.querySelector('[data-typing]'),
        input: layer.querySelector('[data-input]')
      }
    };

    if (video) {
      paintVideo();
      /* 摄像头要单独点头，同意后才真的开 */
      askCam((ok) => { if (ok && call) openCam(); });
    }

    sync();

    call.dom.mic.addEventListener('click', () => {
      if (!call) return;
      if (call.phase === 'listen') stopListen();
      else listen();
    });

    call.dom.key.addEventListener('click', () => {
      if (!call) return;
      if (call.dom.typing.hidden) openTyping();
      else closeTyping();
    });

    if (call.dom.again) {
      call.dom.again.addEventListener('click', () => {
        if (!call || call.phase !== 'idle') return;
        turn(null);
      });
    }

    if (call.dom.swap) {
      call.dom.swap.addEventListener('click', () => {
        if (!call || !call.hasImg) return;
        call.swapped = !call.swapped;
        call.dom.swap.classList.toggle('is-on', call.swapped);
        paintVideo();
      });
    }

    call.dom.hang.addEventListener('click', () => hangup());

    call.dom.typing.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!call) return;
      const v = call.dom.input.value.trim();
      if (!v) return;
      call.dom.input.value = '';
      turn(v);
    });

    call.tick = setInterval(sync, 500);

    call.ring = setTimeout(() => {
      if (!call) return;
      call.phase = 'idle';
      call.startedAt = Date.now();
      sync();
      call.first = setTimeout(() => {
        if (call && call.phase === 'idle' && !call.lines.length) turn(null);
      }, 4000);
    }, 1600);
  }

  function hangup() {
    if (!call) return;
    const c = call;
    clearTimeout(c.autoTimer);
    clearTimeout(c.ring);
    clearTimeout(c.first);
    clearTimeout(c.listenTimer);
    clearInterval(c.tick);

    if (window.speechSynthesis) { try { window.speechSynthesis.cancel(); } catch (e) {} }
    if (c.rec) { try { c.rec.abort(); } catch (e) {} }
    stopCam();
    c.layer.remove();

    if (c.startedAt) {
      const secs = Math.floor((Date.now() - c.startedAt) / 1000);
      const tag = c.mode === 'video' ? '视频通话' : '语音通话';
      Miya.ChatPeek.patch(c.id, (t) => {
        t.messages.push({ type: 'system', text: tag + '结束 · ' + mmss(secs), t: clock(), call: true });
      });
    }

    call = null;
    if (Miya.refreshThread) Miya.refreshThread();
  }

  Miya.Call = {
    pick: pick,
    start: start,
    end: hangup,
    active: () => !!call
  };
})();