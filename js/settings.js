/* =========================================================
 * js/settings.js
 * 设置：主菜单 + 子页面
 * ---------------------------------------------------------
 * 结构照 float 的 phone-settings-app：
 *   · currentPage 状态机：主菜单 ↔ 子页，返回回主菜单
 *   · 分组菜单，每项右侧显示当前值，点进去是独立子页
 *   · 主菜单滚动位置记忆，进子页从顶部开始
 *   · 每个开关都接到真实消费者，没有占位按钮
 * 接线对照：
 *   小时制 / 胶囊 / 毛玻璃 / 壁纸 → main.js applySettings
 *   逐字 / 状态内心 / 思维链 / 上下文 → chat.js、world.js
 *   温度 / 上限 → world.preset.v1（与「排版」同一份）
 *   导出 / 导入 / 清理 → localStorage（miya. 前缀）
 * =======================================================*/
(function () {
  'use strict';

  const esc = (s) => Miya.esc(s);
  const SVG = (k) => (Miya.ICONS && Miya.ICONS[k]) || '';
  const bodyEl = () => document.getElementById('app-view-body');

  /* ---------------- 页面表 ---------------- */
  const PAGES = {
    main: { title: '设置', sub: 'SETTINGS' },
    identity: { title: '我的身份', sub: '你在这台手机里是谁' },
    general: { title: '通用', sub: '时钟与桌面' },
    worldbook: { title: '世界书', sub: '接到聊天 · 剧场 · 生图' },
    weather: { title: '天气', sub: '和风天气' },
    chat: { title: '聊天', sub: '显示与上下文' },
    look: { title: '外观', sub: '主题 · 字体 · 壁纸' },
    chatApi: { title: '对话模型', sub: '地址 · 密钥 · 模型' },
    imageApi: { title: '生图模型', sub: '锁脸 · 画幅 · 画像' },
    voiceApi: { title: '语音模型', sub: '地址 · 音色 · 试听' },
    data: { title: '数据', sub: '导出与清理' },
    about: { title: '关于', sub: 'MIYA' }
  };

  const S = { page: 'main', host: null, scroll: {} };

  /* ---------------- 小工具 ---------------- */
  function sizeOf() {
    let bytes = 0;
    let n = 0;
    try {
      Object.keys(localStorage).forEach((k) => {
        if (k.indexOf('miya.') !== 0) return;
        bytes += (k.length + (localStorage.getItem(k) || '').length) * 2;
        n += 1;
      });
    } catch (e) { /* 隐私模式读不到就当 0 */ }
    return { bytes: bytes, n: n };
  }

  function fmtBytes(b) {
    if (b < 1024) return b + ' B';
    if (b < 1048576) return (b / 1024).toFixed(1) + ' KB';
    return (b / 1048576).toFixed(2) + ' MB';
  }

  function ymd() {
    const d = new Date();
    return d.getFullYear() + ('0' + (d.getMonth() + 1)).slice(-2) + ('0' + d.getDate()).slice(-2);
  }

  /* ---------------- 组件 ---------------- */
  /* 身份页那张头像用的细线人形；ICONS 里没有，就地画一个 */
  const USER_ICON =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<circle cx="12" cy="8.4" r="3.8"/>' +
    '<path d="M4.6 20.2c0-3.9 3.3-6.6 7.4-6.6s7.4 2.7 7.4 6.6"/>' +
    '</svg>';

  function item(go, icon, name, desc, val) {
    /* 传进来的本身是 svg 就直接用，否则去 ICONS 里查 */
    const ico = String(icon || '').indexOf('<svg') === 0 ? icon : SVG(icon);
    return [
      '<button class="st-item" type="button" data-go="' + go + '">',
      '<span class="st-ico">' + ico + '</span>',
      '<span class="st-body">',
      '<span class="st-name">' + esc(name) + '</span>',
      '<span class="st-desc">' + esc(desc) + '</span>',
      '</span>',
      val ? '<span class="st-val">' + esc(val) + '</span>' : '',
      '<span class="st-chev">›</span>',
      '</button>'
    ].join('');
  }

  function row(key, name, desc, on) {
    return [
      '<div class="setting-row">',
      '  <div class="setting-text">',
      '    <span class="setting-name">' + esc(name) + '</span>',
      '    <span class="setting-desc">' + esc(desc) + '</span>',
      '  </div>',
      '  <button class="switch' + (on ? ' on' : '') + '" type="button" role="switch"',
      '    aria-checked="' + !!on + '" data-toggle="' + key + '"></button>',
      '</div>'
    ].join('');
  }

  function rangeHTML(key, name, desc, val, min, max, step, suffix, outKey) {
    return [
      '<div class="st-range">',
      '  <div class="st-range-head">',
      '    <span class="setting-name">' + esc(name) + '</span>',
      '    <b data-out="' + outKey + '">' + esc(String(val) + (suffix || '')) + '</b>',
      '  </div>',
      '  <input type="range" data-range="' + key + '" data-suffix="' + esc(suffix || '') + '"',
      '    min="' + min + '" max="' + max + '" step="' + step + '" value="' + val + '">',
      '  <span class="setting-desc">' + esc(desc) + '</span>',
      '</div>'
    ].join('');
  }

  const CFG = {
    weatherKey: { name: '和风天气 Key', desc: '和风天气控制台 → 项目管理 → 新建项目后拿到的 Key', ph: '粘贴 API Key' },
    weatherHost: { name: '接口 Host', desc: '新版和风要填专属 Host（形如 abc1234xyz.re.qweatherapi.com）；旧版留空', ph: '留空用 devapi.qweather.com' },
    city: { name: '当前城市', desc: '天气按这个城市取，写中文名或 LocationID 都行', ph: '西安' },
    syncKey: { name: 'D1 同步口令', desc: '与 Worker Secret 里的 SYNC_KEY 一致；只存本机，用于联系人/聊天上云', ph: '粘贴同步口令' }
  };

  function fieldHTML(key) {
    const c = CFG[key];
    const val = Miya.store.get('cfg.' + key, '') || '';
    return [
      '<label class="setting-field">',
      '  <span class="setting-field-head">',
      '    <span class="setting-name">' + esc(c.name) + '</span>',
      '    <span class="status-pill' + (val ? ' on' : '') + '" data-pill="' + key + '">' +
      (val ? '已填' : '未填') + '</span>',
      '  </span>',
      '  <input class="setting-input" type="text" data-cfg="' + key + '"',
      '    placeholder="' + esc(c.ph) + '" value="' + esc(val) + '"',
      '    autocomplete="off" autocapitalize="off" spellcheck="false">',
      '  <span class="setting-desc">' + esc(c.desc) + '</span>',
      '</label>'
    ].join('');
  }

  /* ---------------- 主菜单 ---------------- */
  function wbBooks() {
    const W = Miya.World;
    return (W && typeof W.loadBooks === 'function') ? (W.loadBooks() || []) : [];
  }

  function wbVal() {
    const list = wbBooks();
    return list.length ? list.length + ' 本' : '还没有';
  }

  /* 世界书那三列开关：复用 setting-row 的样式，只换 data 属性 */
  function wbRow(bookId, mod, name, desc, on) {
    return [
      '<div class="setting-row">',
      '  <div class="setting-text">',
      '    <span class="setting-name">' + esc(name) + '</span>',
      '    <span class="setting-desc">' + esc(desc) + '</span>',
      '  </div>',
      '  <button class="switch' + (on ? ' on' : '') + '" type="button" role="switch"',
      '    aria-checked="' + !!on + '" data-wb="' + esc(bookId) + '" data-mod="' + esc(mod) + '"></button>',
      '</div>'
    ].join('');
  }

  function mainHTML() {
    const s = Miya.settings;
    const sz = sizeOf();

    const chatCfg = Miya.api.get('chat');
    const imgCfg = Miya.api.get('image');
    const voiceCfg = Miya.api.get('voice');
    const chatVal = chatCfg.model || (Miya.api.ready('chat') ? '已连接' : '服务端');
    const imgVal = imgCfg.model || (Miya.api.ready('image') ? '已连接' : '未配置');
    const voiceVal = voiceCfg.model || (Miya.api.ready('voice') ? '已连接' : '未配置');
    const wxCfg = Miya.store.get('cfg.weatherKey', '') || '';
    const wxVal = wxCfg ? (Miya.store.get('cfg.city', '') || '已接入') : '未接入';

    return [
      '<p class="st-group">我</p>',
      '<div class="st-menu">',
      item('identity', USER_ICON, '我的身份', '名字 · 性别 · 简介 · 设定',
        (Miya.Identity && Miya.Identity.filled()) ? Miya.Identity.name() : '未填写'),
      '</div>',

      '<p class="st-group">设备</p>',
      '<div class="st-menu">',
      item('general', 'settings', '时钟与桌面', '小时制 · 消息胶囊 · 毛玻璃',
        s.hour12 ? '12 小时' : '24 小时'),
      item('chat', 'chat', '聊天与显示', '逐字 · 状态 · 思维链 · 上下文',
        (s.historyChars || 3200) + ' 字'),
      item('worldbook', 'worldbook', '世界书', '接到聊天 · 剧场 · 生图', wbVal()),
      item('look', 'photos', '外观', '主题 · 字体 · 壁纸', s.wall ? '已设置' : '默认'),
      item('weather', 'weather', '天气', '和风天气 · 城市', wxVal),
      '</div>',

      '<p class="st-group">接口</p>',
      '<div class="st-menu">',
      item('chatApi', 'bridge', '对话模型', '地址 · 密钥 · 拉取模型', chatVal),
      item('imageApi', 'beautify', '生图模型', '锁脸 · 画幅 · 画像', imgVal),
      item('voiceApi', 'music', '语音模型', '地址 · 音色 · 试听', voiceVal),
      '</div>',

      '<p class="st-group">本机</p>',
      '<div class="st-menu">',
      item('data', 'memo', '数据', '导出 · 导入 · 清理', fmtBytes(sz.bytes)),
      item('about', 'star', '关于', '版本与说明', 'v' + Miya.version),
      '</div>',

      '<p class="st-note">所有配置只保存在这台设备的 localStorage，不会上传服务器。</p>'
    ].join('');
  }

  /* ---------------- 子页 ---------------- */
  /* ---------------- 我的身份 ---------------- */
  function idField(key, label, desc, ph, rows) {
    const v = Miya.Identity.load()[key] || '';
    const attrs = ' data-idf="' + key + '" placeholder="' + esc(ph || '') + '"';
    if (rows) {
      return [
        '<label class="setting-field">',
        '  <span class="setting-field-head"><span class="setting-name">' + esc(label) + '</span></span>',
        '  <textarea class="setting-input st-area" rows="' + rows + '"' + attrs + '>' + esc(v) + '</textarea>',
        '  <span class="setting-desc">' + esc(desc) + '</span>',
        '</label>'
      ].join('');
    }
    return [
      '<label class="setting-field">',
      '  <span class="setting-field-head"><span class="setting-name">' + esc(label) + '</span></span>',
      '  <input class="setting-input" type="text"' + attrs + ' value="' + esc(v) + '"',
      '    autocomplete="off" spellcheck="false">',
      '  <span class="setting-desc">' + esc(desc) + '</span>',
      '</label>'
    ].join('');
  }

  function identityHTML() {
    const o = Miya.Identity.ensure();
    const hasAv = !!o.avatar;
    const genders = ['保密', '男', '女', '其他'];

    return [
      '<button class="st-crumb" type="button" data-back>' + SVG('back') + '<span>设置</span></button>',

      '<p class="st-group">头像</p>',
      '<div class="st-card">',
      '  <div class="st-av-row">',
      '    <label class="st-av">',
      hasAv ? '      <img src="' + esc(o.avatar) + '" alt="">' : '      ' + USER_ICON,
      '      <input type="file" accept="image/*" data-idavatar hidden>',
      '    </label>',
      '    <div class="st-av-side">',
      '      <span class="setting-name">点方块换头像</span>',
      '      <span class="setting-desc">裁成方形、压到 400px，只存在这台设备</span>',
      hasAv ? '      <button class="st-mini" type="button" data-idavatar-clear>移除头像</button>' : '',
      '    </div>',
      '  </div>',
      '</div>',

      '<p class="st-group">基本信息</p>',
      '<div class="st-card">',
      idField('name', '名字', '会替换掉各处写死的「(^_^)」，写短，别写成句子', '怎么称呼你'),
      '  <div class="setting-field">',
      '    <span class="setting-field-head"><span class="setting-name">性别</span></span>',
      '    <div class="st-seg">' + genders.map((g) =>
        '<button class="st-segbtn' + (o.gender === g ? ' is-on' : '') + '" type="button" data-idsex="' + g + '">' +
        esc(g) + '</button>'
      ).join('') + '</div>',
      '    <span class="setting-desc">选「保密」就不把性别写进提示词</span>',
      '  </div>',
      '  <div class="st-pair">',
      idField('age', '年龄', '', '28'),
      idField('job', '职业', '', '中学老师'),
      '  </div>',
      '</div>',

      '<p class="st-group">他们看到的你</p>',
      '<div class="st-card">',
      idField('bio', '简介', '客观背景：在做什么、处在什么处境', '住城东，教语文，最近在准备一节公开课', 3),
      idField('custom', '自定义设定',
        '相处方式：说话风格、边界、称呼习惯。这段是裸文本，AI 会更当回事',
        '别主动提我上班的事；我生气的时候会先不说话', 4),
      '</div>',
      '<p class="st-note">名字和简介会进每一轮对话的提示词；自定义设定不带标签，更像一条命令。</p>',

      '<div class="st-actions">',
      '<button class="danger-btn" type="button" data-idclear>清空身份</button>',
      '</div>',
      '<p class="st-note">清空后名字回到「(^_^)」，其他字段一并抹掉。聊天记录不受影响。</p>'
    ].join('');
  }

  /* 头像：居中裁方形 → 400px → webp */
  function pickAvatar(file) {
    if (!file) return;
    const rd = new FileReader();
    rd.onload = () => {
      const img = new Image();
      img.onload = () => {
        const SZ = 400;
        const cv = document.createElement('canvas');
        cv.width = SZ;
        cv.height = SZ;
        const side = Math.min(img.width, img.height) || 1;
        const sx = (img.width - side) / 2;
        const sy = (img.height - side) / 2;
        cv.getContext('2d').drawImage(img, sx, sy, side, side, 0, 0, SZ, SZ);

        let url = '';
        try { url = cv.toDataURL('image/webp', 0.8); } catch (e) { url = ''; }
        if (!url || url.indexOf('data:image') !== 0) {
          try { url = cv.toDataURL('image/jpeg', 0.82); } catch (e) { url = ''; }
        }
        if (!url) { Miya.toast('这张图读不出来，换一张'); return; }

        const prev = Miya.Identity.load().avatar || '';
        Miya.Identity.patch('avatar', url);

        /* localStorage 写失败是静默的，读回来确认一次 */
        if (Miya.Identity.load().avatar !== url) {
          Miya.Identity.patch('avatar', prev);
          Miya.toast('本机空间不够，换一张小一点的图');
          return;
        }
        paint(true);
        Miya.toast('头像换好了');
      };
      img.onerror = () => Miya.toast('这张图读不出来，换一张');
      img.src = rd.result;
    };
    rd.readAsDataURL(file);
  }

  function generalHTML() {
    const s = Miya.settings;
    return [
      '<button class="st-crumb" type="button" data-back>' + SVG('back') + '<span>设置</span></button>',
      '<p class="st-group">时钟</p>',
      '<div class="st-card">',
      row('hour12', '12 小时制', '关闭后桌面时钟与消息时间用 24 小时制', s.hour12 !== false),
      '</div>',
      '<p class="st-group">桌面</p>',
      '<div class="st-card">',
      row('showNotices', '显示消息胶囊', '桌面中部的两条通知', s.showNotices !== false),
      row('opaque', '降低透明度', '关掉毛玻璃，减少渲染开销', !!s.opaque),
      '</div>',
      '<p class="st-note">低配设备关掉毛玻璃会顺一些，壁纸也会更清楚。</p>'
    ].join('');
  }

  /* ---------------- 天气 ---------------- */
  function worldbookHTML() {
    const W = Miya.World;
    const books = wbBooks();
    if (!W || typeof W.moduleOn !== 'function') {
      return '<p class="st-note">世界书模块还没加载，刷新一下再进。</p>';
    }
    if (!books.length) {
      return '<p class="st-note">还没有世界书。先在桌面的「世界书」里建一本，再回来决定它接到哪里。</p>';
    }

    const out = [];
    out.push('<p class="st-group">一次全开</p>');
    out.push('<div class="st-menu">');
    out.push(wbRow('', 'chat', '全部接到聊天', '每本书都进聊天（仍然只对绑定了它的角色生效）', books.every((b) => W.moduleOn(b.id, 'chat'))));
    out.push(wbRow('', 'theater', '全部接到剧场', '每本书都进剧场', books.every((b) => W.moduleOn(b.id, 'theater'))));
    out.push(wbRow('', 'image', '全部接到生图', '每本书都进生图', books.every((b) => W.moduleOn(b.id, 'image'))));
    out.push('</div>');

    books.forEach((b) => {
      const entries = b.entries || [];
      const constN = entries.filter((e) => e && e.constant).length;
      const tail = constN ? (' · ' + constN + ' 条常驻') : '';
      out.push('<p class="st-group">' + esc(b.name || '未命名') + '（' + entries.length + ' 条' + tail + '）</p>');
      out.push('<div class="st-menu">');
      out.push(wbRow(b.id, 'chat', '聊天', '在聊天里生效：角色绑定了这本才会用', W.moduleOn(b.id, 'chat')));
      out.push(wbRow(b.id, 'theater', '剧场', '按角色名和前情里的关键词命中才注入', W.moduleOn(b.id, 'theater')));
      out.push(wbRow(b.id, 'image', '生图', '按场景文字命中，取常驻与命中的条目，最多 300 字', W.moduleOn(b.id, 'image')));
      out.push('</div>');
    });

    out.push('<p class="st-note">关掉某一处，那本书就不进那一处的提示词；聊天原有的绑定关系不变。</p>');
    return out.join('');
  }

  function weatherHTML() {
    const w = Miya.weather;
    const d = (w && w.get) ? w.get() : null;
    const err = (w && w.error) ? w.error() : '';

    const now = d
      ? '<div class="st-wx-line"><b>' + esc(d.city) + ' · ' + esc(d.desc || '') + ' ' +
        (d.temp == null ? '--' : d.temp) + '°</b>' +
        '<span>' + (d.low == null ? '' : '今天 ' + d.low + '°~' + d.high + '°') +
        (d.obs ? ' · ' + esc(d.obs) + ' 更新' : '') + '</span></div>'
      : '<div class="st-wx-line"><b>' + esc(err || '还没有数据') + '</b><span>' +
        (err ? '检查一下 Key 和城市' : '填好上面三项，回来点下面的按钮') + '</span></div>';

    return [
      '<button class="st-crumb" type="button" data-back>' + SVG('back') + '<span>设置</span></button>',
      '<div class="st-card">',
      fieldHTML('weatherKey'),
      fieldHTML('weatherHost'),
      fieldHTML('city'),
      '</div>',
      '<p class="st-note">在 dev.qweather.com 注册，新建项目就能拿到 Key。新版控制台会给你一个专属 Host，一起填进来；旧版留空走默认。Key 存在本机，不上传。</p>',
      '<p class="st-group">现在的数据</p>',
      '<div class="st-card">',
      now,
      '<button class="st-btn st-btn-wide" type="button" data-wxrefresh>重新取一次</button>',
      '</div>',
      '<p class="st-note">取到的天气会同时用在第二页的小组件、「天气」App，以及聊天时角色对你那边天气的了解。</p>'
    ].join('');
  }

  function chatHTML() {
    const s = Miya.settings;
    return [
      '<button class="st-crumb" type="button" data-back>' + SVG('back') + '<span>设置</span></button>',
      '<p class="st-group">回复</p>',
      '<div class="st-card">',
      row('typewriter', '逐字显示', '新回复一个字一个字出现', s.typewriter !== false),
      row('showStatus', '状态与内心', '气泡下方显示心情，点开看内心', s.showStatus !== false),
      row('showThink', '思维链', '让 TA 回之前先想一遍，可点开看', !!s.showThink),
      '</div>',
      '<p class="st-note">这里是全局默认值，单个联系人的「聊天信息」里可以再单独覆盖。</p>',

      '<p class="st-group">提示词</p>',
      '<div class="st-card">',
      row('timeAware', '时间感知', '每轮告诉 TA 现在几点、星期几', s.timeAware !== false),
      '</div>',
      '<p class="st-note">关掉后 TA 不知道现在的时间，容易在半夜说「早上好」。</p>',

      '<p class="st-group">上下文</p>',
      '<div class="st-card">',
      rangeHTML('historyChars', '历史长度', '每轮发给模型的前文上限，越大越连贯，也越费额度',
        s.historyChars || 3200, 800, 8000, 400, ' 字', 'historyChars'),
      '</div>',

      '<p class="st-group">请求</p>',
      '<div class="st-card">',
      rangeHTML('chatTimeout', '接口超时', '模型超过这么多秒还没回就算超时。带思维链的慢模型建议 60~90 秒',
        s.chatTimeout || 60, 15, 90, 5, ' 秒', 'chatTimeout'),
      row('chatRetry', '超时后自动重试一次', '第一次超时会再发一遍，等于最多等两倍时间，慢模型别开', !!s.chatRetry),
      rangeHTML('multiSendGap', '连发间隔', '一次回复拆成几条时，每条之间隔多久冒出来。太快像刷屏，太慢像卡了',
        s.multiSendGap || 800, 200, 2000, 100, ' 毫秒', 'multiSendGap'),
      row('chatStream', '流式输出', '边生成边发：一两秒就出第一个气泡，慢模型不用干等。极少数接口不支持时自动退回整段', s.chatStream !== false),
      '</div>',
      '<p class="st-note">Cloudflare 到 100 秒会直接断开连接，所以这里最多给到 90 秒。超时时间越长，等慢模型时越不容易空手而归，但失败时也等得更久。</p>'
    ].join('');
  }

  function lookHTML() {
    const s = Miya.settings;
    const wall = s.wall || '';
    const theme = (window.MiyaTheme && MiyaTheme.mode()) || 'light';
    const fm = (window.MiyaTheme && MiyaTheme.meta()) || {};
    const SEG = [['light', '浅色'], ['dark', '深色'], ['auto', '跟随系统']];
    return [
      '<button class="st-crumb" type="button" data-back>' + SVG('back') + '<span>设置</span></button>',

      '<p class="st-group">主题</p>',
      '<div class="st-seg is-3">' + SEG.map((p) =>
        '<button class="st-segbtn' + (theme === p[0] ? ' is-on' : '') + '" type="button" data-theme="' + p[0] + '">' +
        p[1] + '</button>').join('') + '</div>',
      '<p class="st-note">暗夜模式作用到整台手机：桌面、状态栏、聊天和各个 App。选「跟随系统」就跟着手机本身的深浅色走。</p>',

      '<p class="st-group">字体</p>',
      '<div class="st-fontbox">',
      '  <span class="st-fontname">' + (fm.name ? esc(String(fm.name).replace(/\.[a-z0-9]+$/i, '')) : '系统默认') + '</span>',
      '  <span class="st-fontsub">' + (fm.name ? fmtBytes(fm.size || 0) + ' · 已应用到全局' : '还没有上传字体文件') + '</span>',
      '</div>',
      '<div class="st-actions">',
      '<label class="st-btn">上传字体文件<input type="file" accept=".ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2" data-fontfile hidden></label>',
      fm.name ? '<button class="st-btn is-ghost" type="button" data-fontclear>恢复默认</button>' : '',
      '</div>',
      '<p class="st-note">ttf / otf / woff / woff2 都行，建议 8MB 以内。字体文件存在本机浏览器的 IndexedDB 里，不进 localStorage（那边只有 5MB，会被聊天记录挤掉），也不会上传服务器。</p>',
      '<div class="st-card" style="margin-top:10px">',
      rangeHTML('fontScale', '字体大小', '整台手机的字一起放大或缩小，100% 是原样；按钮和间距不跟着变，调太大时少数地方会换行',
        Math.min(130, Math.max(80, Number(s.fontScale) || 100)), 80, 130, 5, '%', 'fontScale'),
      '</div>',
      '<p class="st-note">立即生效，也会记在本机。80% 偏小，130% 偏大；想回到原样拖到 100%。</p>',

      '<p class="st-group">壁纸</p>',
      '<div class="st-wallwrap">',
      wall
        ? '<div class="st-wall" style="background-image:url(\'' + wall + '\')"></div>'
        : '<div class="st-wall is-empty">还没有壁纸</div>',
      '</div>',
      '<div class="st-actions">',
      '<label class="st-btn">上传壁纸<input type="file" accept="image/*" data-wall hidden></label>',
      wall ? '<button class="st-btn is-ghost" type="button" data-wallclear>恢复默认</button>' : '',
      '</div>',
      '<p class="st-note">图片压到 1080 宽再存进本机，不上传服务器。壁纸只覆盖桌面，聊天页背景在各自的「聊天信息」里设。</p>'
    ].join('');
  }

  /* ---------------- 三套接口 ---------------- */
  const API_META = {
    chat: {
      basePh: 'https://api.openai.com/v1',
      modelPh: 'gpt-4o-mini',
      baseTip: 'OpenAI 兼容地址，填到 /v1 就行，不用带 /chat/completions'
    },
    image: {
      basePh: 'https://api.openai.com/v1',
      modelPh: 'dall-e-3',
      baseTip: 'OpenAI 兼容地址，填到 /v1 就行，不用带 /images/generations'
    },
    voice: {
      basePh: 'https://api.openai.com/v1',
      modelPh: 'tts-1',
      baseTip: 'OpenAI 兼容地址，填到 /v1 就行，不用带 /audio/speech'
    }
  };

  const crumb = () =>
    '<button class="st-crumb" type="button" data-back>' + SVG('back') + '<span>设置</span></button>';

  /* 常用服务商的默认地址：点一下就把 baseUrl 填好，省得记 */
  const PROVIDERS = [
    ['OpenAI', 'https://api.openai.com/v1'],
    ['DeepSeek', 'https://api.deepseek.com/v1'],
    ['Moonshot', 'https://api.moonshot.cn/v1'],
    ['智谱', 'https://open.bigmodel.cn/api/paas/v4'],
    ['硅基流动', 'https://api.siliconflow.cn/v1'],
    ['OpenRouter', 'https://openrouter.ai/api/v1'],
    ['Groq', 'https://api.groq.com/openai/v1'],
    ['自定义', '']
  ];

  function pillRowHTML(kind) {
    const cur = String(Miya.api.get(kind).baseUrl || '').replace(/\/+$/, '');
    const hit = PROVIDERS.filter((p) => p[1] && p[1] === cur)[0];
    const onName = hit ? hit[0] : '';

    return [
      '<div class="st-pills" data-pills="' + kind + '">',
      PROVIDERS.filter((p, i, a) => a.findIndex((x) => x[0] === p[0]) === i).map((p) =>
        '<button class="st-pill' + (p[0] === onName ? ' on' : '') + '" type="button"' +
        ' data-prov="' + kind + '" data-url="' + esc(p[1]) + '">' + esc(p[0]) + '</button>'
      ).join(''),
      '</div>'
    ].join('');
  }

  function apiFieldsHTML(kind, modelTip) {
    const c = Miya.api.get(kind);
    const meta = API_META[kind];
    const on = Miya.api.ready(kind);

    return [
      '<div class="st-card">',

      '  <div class="setting-row">',
      '    <div class="setting-text">',
      '      <span class="setting-name">当前生效</span>',
      '      <span class="setting-desc">' +
        (on ? '用本机填的这套，覆盖服务端环境变量' : '没填就退回 Netlify 环境变量那套') +
        '</span>',
      '    </div>',
      '    <span class="status-pill' + (on ? ' on' : '') + '" data-pill-api="' + kind + '">' +
        (on ? '本机' : '服务端') + '</span>',
      '  </div>',

      '  <div class="setting-field">',
      '    <span class="setting-field-head"><span class="setting-name">常用地址</span></span>',
      pillRowHTML(kind),
      '    <span class="setting-desc">点一下就填好地址，填完还能自己改</span>',
      '  </div>',

      '  <div class="setting-field">',
      '    <span class="setting-field-head"><span class="setting-name">API 地址</span></span>',
      '    <input class="setting-input" type="text" data-field="' + kind + '.baseUrl"',
      '      value="' + esc(c.baseUrl || '') + '" placeholder="' + esc(meta.basePh) + '"',
      '      autocomplete="off" autocapitalize="off" spellcheck="false">',
      '    <span class="setting-desc">' + esc(meta.baseTip) + '</span>',
      '  </div>',

      '  <div class="setting-field">',
      '    <span class="setting-field-head">',
      '      <span class="setting-name">API 密钥</span>',
      '      <button class="st-mini" type="button" data-eye="' + kind + '">显示</button>',
      '    </span>',
      '    <input class="setting-input" type="password" data-field="' + kind + '.apiKey"',
      '      value="' + esc(c.apiKey || '') + '" placeholder="sk-..."',
      '      autocomplete="off" autocapitalize="off" spellcheck="false">',
      '    <span class="setting-desc">只存在这台设备的 localStorage，不会进代码仓库</span>',
      '  </div>',

      '  <div class="setting-field">',
      '    <span class="setting-field-head">',
      '      <span class="setting-name">模型</span>',
      '      <button class="st-mini" type="button" data-pull="' + kind + '">拉取模型</button>',
      '    </span>',
      '    <input class="setting-input" type="text" data-field="' + kind + '.model"',
      '      value="' + esc(c.model || '') + '" placeholder="' + esc(meta.modelPh) + '"',
      '      autocomplete="off" autocapitalize="off" spellcheck="false">',
      '    <span class="setting-desc">' + esc(modelTip) + '</span>',
      '  </div>',

      '</div>',
      '<div class="st-models" data-models="' + kind + '"></div>'
    ].join('');
  }

  function chatApiHTML() {
    const pre = (window.Miya && Miya.World) ? Miya.World.loadPreset() : { temperature: 0.9, maxTokens: 400 };
    return [
      crumb(),
      '<p class="st-group">接口</p>',
      apiFieldsHTML('chat', '拉取后点一个填进来，也可以直接手输'),
      '<p class="st-note">聊天请求经 Netlify Function 转发，密钥只随这一次请求走，不写进仓库。</p>',
      '<p class="st-note">要看图，对话模型本身必须支持图片输入（vision），比如 gpt-4o、GLM-4V、Qwen-VL；纯文本模型会自动退回文字。</p>',

      '<p class="st-group">记忆向量</p>',
      '<div class="st-card">',
      '  <div class="setting-field">',
      '    <span class="setting-field-head"><span class="setting-name">向量模型</span></span>',
      '    <input class="setting-input" type="text" data-field="embed.model"',
      '      value="' + esc((Miya.api.get('embed') || {}).model || '') + '"',
      '      placeholder="text-embedding-3-small / doubao-embedding"',
      '      autocomplete="off" autocapitalize="off" spellcheck="false">',
      '    <span class="setting-desc">填了才启用；地址和密钥沿用上面的对话接口。留空就只用词面召回，不影响聊天。</span>',
      '  </div>',
      '</div>',

      '<p class="st-group">采样</p>',
      '<div class="st-card">',
      rangeHTML('preset:temperature', '温度', '越高越活泼，越低越稳。默认 0.9',
        pre.temperature, 0, 2, 0.1, '', 'p-temperature'),
      rangeHTML('preset:maxTokens', '整轮生成上限', '一次回复最多多少 token；这是整轮的接口上限，不限制单个气泡的字数',
        pre.maxTokens, 80, 2000, 20, '', 'p-maxTokens'),
      '</div>',
      '<p class="st-note">这两项和「世界书 → 排版」里的是同一份数据，改一处两处同步。</p>',

      '<div class="st-actions">',
      '<button class="st-btn" type="button" data-testchat>测试连接</button>',
      '</div>',
      '<div class="st-result" data-result="chat"></div>'
    ].join('');
  }

  const SIZES = [
    ['1:1', '1024x1024'],
    ['3:4', '1024x1536'],
    ['4:3', '1536x1024'],
    ['9:16', '768x1365'],
    ['16:9', '1365x768']
  ];

  /* ---------------- 画像：锁脸用的参考照片 ---------------- */
  const FACE_TIP = '「我」和每个角色各传一张正脸清楚的照片。带参考图的通道会把照片一起发过去保脸型；服务商不吃参考图时（比如只支持纯文字生图的中转），就只剩下面那句长相描述。传完点「测试锁脸」，它会告诉你这次到底有没有把照片发出去。';

  function faceRowHTML(k, name, rec) {
    const img = (rec && rec.img) ? String(rec.img) : '';
    const note = (rec && rec.note) ? String(rec.note) : '';
    return [
      '<div class="st-face" data-face="' + esc(k) + '">',
      '  <button class="st-face-pic' + (img ? ' has' : '') + '" type="button" data-facepick="' + esc(k) + '" aria-label="上传参考照片">',
      img ? '    <img src="' + esc(img) + '" alt="">' : '    <span>+</span>',
      '  </button>',
      '  <div class="st-face-main">',
      '    <div class="st-face-top">',
      '      <b>' + esc(name) + '</b>',
      '      <span class="st-face-tag">' + (img ? '参考图已设' : '还没有图') + '</span>',
      img ? '      <button class="st-mini" type="button" data-faceclear="' + esc(k) + '">清除</button>' : '',
      '    </div>',
      '    <input class="setting-input" type="text" data-facenote="' + esc(k) + '"',
      '      value="' + esc(note) + '" placeholder="长相描述：短发、单眼皮、鼻梁高、偏瘦…"',
      '      autocomplete="off" spellcheck="false">',
      '  </div>',
      '</div>'
    ].join('');
  }

  /* 锁脸对象：自动 / 我 / 对方 / 两人 */
  function faceTarget() {
    const F = Miya.Face;
    if (!F) return null;
    const list = F.contacts() || [];
    const has = function (c) { return c && c.id && F.has(c.id); };
    return list.filter(has)[0] || list[0] || null;
  }

  function faceChipsHTML() {
    const c = Miya.api.get('image');
    const mode = String(c.faceMode || 'auto');
    const t = faceTarget();
    const tn = t ? String(t.note || t.name || '对方').slice(0, 5) : '对方';
    const opt = [
      ['auto', '自动', '跟场景'],
      ['me', '我', '只锁我'],
      ['other', tn, '只锁 TA'],
      ['both', '两人', '我 + TA']
    ];
    return '<div class="st-chips is-4" data-facechips>' + opt.map(function (o) {
      return '<button class="st-chip' + (mode === o[0] ? ' on' : '') + '" type="button" data-facemode="' + o[0] + '">' +
        '<b>' + esc(o[1]) + '</b><span>' + esc(o[2]) + '</span></button>';
    }).join('') + '</div>';
  }

  function faceModeNote() {
    const c = Miya.api.get('image');
    const mode = String(c.faceMode || 'auto');
    const t = faceTarget();
    const tn = t ? (t.note || t.name || '对方') : '对方';
    if (mode === 'me') return '只发「我」的参考图，对方只用文字描述。';
    if (mode === 'other') return '只发「' + tn + '」的参考图，你不用画像。';
    if (mode === 'both') return '「我」和「' + tn + '」两张一起发；只收一张图的服务商会把两张脸拼成左右一格。';
    return '自动：按聊天场景决定。TA 自拍只发 TA，拍我只发我，合照才发两张。';
  }

  function faceRowsHTML() {
    const F = Miya.Face;
    if (!F) return '<p class="st-note">画像模块没加载上，检查 js/face.js 是否在页面里。</p>';
    const list = F.contacts() || [];
    const rows = [faceRowHTML('me', '我', F.get('me'))];
    list.forEach(function (c) {
      if (!c || !c.id) return;
      rows.push(faceRowHTML(c.id, c.note || c.name || '角色', F.get(c.id)));
    });
    return rows.join('');
  }

  function refillFaces(host) {
    const box = host.querySelector('[data-faces]');
    if (box) box.innerHTML = faceRowsHTML();
  }

  let facePickEl = null;
  function pickFace(host, k) {
    if (!Miya.Face) { Miya.toast('画像模块还没加载'); return; }
    if (!facePickEl) {
      facePickEl = document.createElement('input');
      facePickEl.type = 'file';
      facePickEl.accept = 'image/*';
      facePickEl.hidden = true;
      document.body.appendChild(facePickEl);
    }
    facePickEl.value = '';
    facePickEl.onchange = function () {
      const f = facePickEl.files && facePickEl.files[0];
      if (!f) return;
      Miya.toast('正在处理这张图…');
      Miya.Face.pick(f)
        .then(function (dataUrl) { return Miya.Face.set(k, { img: dataUrl }); })
        .then(function () {
          refillFaces(host);
          Miya.toast('参考图已存');
        })
        .catch(function (err) {
          Miya.toast('没读上：' + String((err && err.message) || err));
        });
    };
    facePickEl.click();
  }

  function clearFace(host, k) {
    if (!Miya.Face) return;
    const rec = Miya.Face.get(k);
    if (!rec || !rec.img) { Miya.toast('本来就没有图'); return; }
    Miya.Face.set(k, { img: '' }).then(function () {
      refillFaces(host);
      Miya.toast('参考图已清掉');
    });
  }

  function imageApiHTML() {
    const c = Miya.api.get('image');
    const size = c.size || '1024x1024';

    return [
      crumb(),
      '<p class="st-group">接口</p>',
      apiFieldsHTML('image', '生图模型，OpenAI 兼容的 /images/generations'),

      '<p class="st-group">画幅</p>',
      '<div class="st-chips" data-chips="image">',
      SIZES.map((s) =>
        '<button class="st-chip' + (s[1] === size ? ' on' : '') + '" type="button" data-size="' + s[1] + '">' +
        '<b>' + s[0] + '</b><span>' + s[1] + '</span></button>'
      ).join(''),
      '</div>',

      '<p class="st-group">锁脸对象</p>',
      faceChipsHTML(),
      '<p class="st-note" data-facewho>' + esc(faceModeNote()) + '</p>',

      '<p class="st-group">画像</p>',
      '<p class="st-note">' + esc(FACE_TIP) + '</p>',
      '<div class="st-card st-faces" data-faces>' + faceRowsHTML() + '</div>',

      '<p class="st-group">提示词</p>',
      '<div class="st-card">',
      '  <div class="setting-field">',
      '    <span class="setting-field-head"><span class="setting-name">正向提示词</span></span>',
      '    <textarea class="setting-input st-area" rows="3" data-field="image.prompt"',
      '      placeholder="留空则用聊天里的出图指令">' + esc(c.prompt || '') + '</textarea>',
      '    <span class="setting-desc">谁、在哪、什么光线、什么镜头，写具体一点</span>',
      '  </div>',
      '  <div class="setting-field">',
      '    <span class="setting-field-head"><span class="setting-name">反向提示词</span></span>',
      '    <textarea class="setting-input st-area" rows="2" data-field="image.negative"',
      '      placeholder="不想要的东西，逗号分隔">' + esc(c.negative || '') + '</textarea>',
      '    <span class="setting-desc">按 negative_prompt 字段发；不支持的服务商会忽略</span>',
      '  </div>',
      '  <div class="setting-field">',
      '    <span class="setting-field-head">',
      '      <span class="setting-name">Seed</span>',
      '      <button class="st-mini" type="button" data-seedclear>随机</button>',
      '    </span>',
      '    <input class="setting-input" type="number" data-field="image.seed"',
      '      value="' + esc(c.seed == null ? '' : String(c.seed)) + '" placeholder="留空或 0 表示每次随机">',
      '    <span class="setting-desc">同样的 seed + 同样的提示词，出图更稳定</span>',
      '  </div>',
      '</div>',

      '<div class="st-actions">',
      '<button class="st-btn" type="button" data-testimg>测试生图</button>',
      '<button class="st-btn" type="button" data-testface>测试锁脸</button>',
      '</div>',
      '<div class="st-result" data-result="image"></div>',
      '<p class="st-note">生图由浏览器直接请求你填的地址，不走 Netlify Function，所以没有 10 秒超时。如果提示跨域失败，说明服务商不允许浏览器直连。</p>'
    ].join('');
  }

  function voiceApiHTML() {
    const c = Miya.api.get('voice');
    return [
      crumb(),
      '<p class="st-group">接口</p>',
      apiFieldsHTML('voice', '语音合成模型，OpenAI 兼容的 /audio/speech'),

      '<p class="st-group">朗读</p>',
      '<div class="st-card">',
      '  <div class="setting-field">',
      '    <span class="setting-field-head"><span class="setting-name">音色</span></span>',
      '    <input class="setting-input" type="text" data-field="voice.voice"',
      '      value="' + esc(c.voice || '') + '" placeholder="alloy / nova / shimmer…"',
      '      autocomplete="off" spellcheck="false">',
      '    <span class="setting-desc">各家音色名不一样，填服务商文档里那个</span>',
      '  </div>',
      '  <div class="setting-field">',
      '    <span class="setting-field-head"><span class="setting-name">试听文本</span></span>',
      '    <input class="setting-input" type="text" data-field="voice.sample"',
      '      value="' + esc(c.sample || '') + '" placeholder="今天下了点雨，你带伞了吗"',
      '      autocomplete="off" spellcheck="false">',
      '    <span class="setting-desc">点下面的试听，直接用这套配置合成一段</span>',
      '  </div>',
      '</div>',

      '<div class="st-actions">',
      '<button class="st-btn" type="button" data-testtts>试听</button>',
      '</div>',
      '<div class="st-result" data-result="voice"></div>',
      '<p class="st-note">同样是浏览器直连服务商，音频不会经过本站服务器。</p>'
    ].join('');
  }

  function dataHTML() {
    const sz = sizeOf();
    return [
      '<button class="st-crumb" type="button" data-back>' + SVG('back') + '<span>设置</span></button>',
      '<p class="st-group">存储</p>',
      '<div class="st-card">',
      '  <div class="setting-row">',
      '    <div class="setting-text">',
      '      <span class="setting-name">本机占用</span>',
      '      <span class="setting-desc">' + sz.n + ' 个配置项，含联系人、聊天、世界书、表情包</span>',
      '    </div>',
      '    <span class="st-num">' + fmtBytes(sz.bytes) + '</span>',
      '  </div>',
      '</div>',

      '<p class="st-group">云端同步</p>',
      '<div class="st-card">',
      fieldHTML('syncKey'),
      '<p class="st-note" data-d1status>' + d1StatusText() + '</p>',
      '</div>',

      '<p class="st-group">备份</p>',
      '<div class="st-actions">',
      '<button class="st-btn" type="button" data-export>导出全部数据</button>',
      '<label class="st-btn is-ghost">导入备份<input type="file" accept="application/json,.json" data-import hidden></label>',
      '</div>',
      '<p class="st-note">导出是一个 JSON 文件，导入会覆盖同名的本地数据。换设备时先导出再导入。</p>',

      '<p class="st-group">危险操作</p>',
      '<button class="danger-btn" type="button" data-clear="chat">清空聊天记录</button>',
      '<button class="danger-btn" type="button" data-clear="all">重置全部本地数据</button>',
      '<p class="st-note">清空聊天只删消息，联系人和档案都还在；重置会连档案一起清掉。</p>'
    ].join('');
  }

  function aboutHTML() {
    const cfg = window.APP_CONFIG || {};
    const ids = {};
    ['desktopApps', 'desktopApps2', 'dockApps'].forEach((k) => {
      (cfg[k] || []).forEach((id) => { ids[id] = 1; });
    });
    const appN = Object.keys(ids).length;

    return [
      '<button class="st-crumb" type="button" data-back>' + SVG('back') + '<span>设置</span></button>',
      '<div class="st-about">',
      '  <p class="st-about-t">Miya 小手机</p>',
      '  <p class="st-about-v">VERSION ' + esc(Miya.version) + '</p>',
      '  <p class="st-about-p">纯前端单页应用。联系人、聊天、世界书、预设全部存在浏览器的 localStorage 里，不上传服务器。</p>',
      '  <p class="st-about-p">聊天默认走 Netlify Function 转发到 OpenAI 兼容接口，密钥放在服务端环境变量里。想换成自己的接口，去「设置 → 对话模型」填一套，会覆盖服务端那套。</p>',
      '  <p class="st-about-p">新增应用：写一个 js/xxx.js，调用 Miya.register()，再到 config.js 的数组里加上它的 id。</p>',
      '</div>',
      '<p class="st-group">运行环境</p>',
      '<div class="st-card">',
      '  <div class="setting-row">',
      '    <div class="setting-text">',
      '      <span class="setting-name">版本</span>',
      '      <span class="setting-desc">静态站，Netlify 自动部署</span>',
      '    </div>',
      '    <span class="st-num">v' + esc(Miya.version) + '</span>',
      '  </div>',
      '  <div class="setting-row">',
      '    <div class="setting-text">',
      '      <span class="setting-name">已装应用</span>',
      '      <span class="setting-desc">桌面与 Dock 里排着的全部</span>',
      '    </div>',
      '    <span class="st-num">' + appN + ' 个</span>',
      '  </div>',
      '  <div class="setting-row">',
      '    <div class="setting-text">',
      '      <span class="setting-name">本机占用</span>',
      '      <span class="setting-desc">localStorage 里 miya. 前缀的数据</span>',
      '    </div>',
      '    <span class="st-num">' + fmtBytes(sizeOf().bytes) + '</span>',
      '  </div>',
      '</div>',
      '<p class="st-note">数据只在这台设备。换手机或清缓存前，先去「数据」导出备份。</p>'
    ].join('');
  }

  const CONTENT = {
    identity: identityHTML,
    general: generalHTML,
    weather: weatherHTML,
    chat: chatHTML,
    look: lookHTML,
    chatApi: chatApiHTML,
    imageApi: imageApiHTML,
    voiceApi: voiceApiHTML,
    worldbook: worldbookHTML,
    data: dataHTML,
    about: aboutHTML
  };

  /* ---------------- 渲染 ---------------- */
  function syncHeader() {
    const p = PAGES[S.page] || PAGES.main;
    const t = document.getElementById('app-view-title');
    const sub = document.getElementById('app-view-sub');
    if (t) t.textContent = p.title;
    if (sub) sub.textContent = p.sub;
  }

  function paint(keepScroll) {
    const host = S.host;
    if (!host) return;
    const box = bodyEl();
    const prev = box ? box.scrollTop : 0;

    host.innerHTML = (S.page === 'main') ? mainHTML() : CONTENT[S.page]();
    syncHeader();

    if (box) box.scrollTop = keepScroll ? prev : 0;
  }

  function go(page) {
    const box = bodyEl();
    if (box) S.scroll[S.page] = box.scrollTop;
    S.page = PAGES[page] ? page : 'main';
    paint(false);
    if (box) box.scrollTop = S.scroll[S.page] || 0;
  }

  /* ---------------- 素材 ---------------- */
  function pickWall(file) {
    if (!file) return;
    const rd = new FileReader();
    rd.onload = () => {
      const img = new Image();
      img.onload = () => {
        const max = 1080;
        const r = Math.min(1, max / Math.max(img.width, img.height));
        const cv = document.createElement('canvas');
        cv.width = Math.round(img.width * r);
        cv.height = Math.round(img.height * r);
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);

        let url = '';
        try { url = cv.toDataURL('image/webp', 0.82); } catch (e) { url = ''; }
        if (!url || url.indexOf('data:image') !== 0) url = cv.toDataURL('image/jpeg', 0.86);

        const prevWall = Miya.settings.wall || '';

        Miya.settings.wall = url;
        Miya.saveSettings();

        /* localStorage 有 5MB 上限，写失败是静默的，这里读回来确认一次 */
        const check = Miya.store.get('settings', {});
        if (!check || check.wall !== url) {
          Miya.settings.wall = prevWall;
          Miya.saveSettings();
          Miya.toast('本机空间不够，换一张小一点的图');
          return;
        }

        Miya.applySettings();
        Miya.toast('壁纸已更新');
        paint(false);
      };
      img.onerror = () => Miya.toast('这张图读不出来，换一张试试');
      img.src = rd.result;
    };
    rd.readAsDataURL(file);
  }

  function exportAll() {
    const dump = { app: 'miya', version: Miya.version, at: new Date().toISOString(), data: {} };
    try {
      Object.keys(localStorage).forEach((k) => {
        if (k.indexOf('miya.') !== 0) return;
        dump.data[k.slice(5)] = localStorage.getItem(k);
      });
    } catch (e) {
      Miya.toast('读取本地数据失败');
      return;
    }
    const keys = Object.keys(dump.data);
    if (!keys.length) { Miya.toast('这里还没有数据'); return; }

    const blob = new Blob([JSON.stringify(dump)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'miya-backup-' + ymd() + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    Miya.toast('已导出 ' + keys.length + ' 项');
  }

  function importAll(file) {
    if (!file) return;
    const rd = new FileReader();
    rd.onload = () => {
      let dump = null;
      try { dump = JSON.parse(rd.result); } catch (e) { dump = null; }
      const data = dump && dump.data ? dump.data : null;
      if (!data || typeof data !== 'object') { Miya.toast('不是 Miya 的备份文件'); return; }

      const keys = Object.keys(data);
      if (!keys.length) { Miya.toast('备份里没有数据'); return; }
      if (!window.confirm('导入会覆盖同名的 ' + keys.length + ' 项本地数据，继续吗？')) return;

      try {
        keys.forEach((k) => {
          if (typeof data[k] !== 'string') return;
          localStorage.setItem('miya.' + k, data[k]);
        });
      } catch (e) {
        Miya.toast('写入失败，可能是空间不够');
        return;
      }
      Miya.toast('已导入 ' + keys.length + ' 项，正在刷新');
      setTimeout(() => location.reload(), 800);
    };
    rd.readAsText(file);
  }

  function clearChat() {
    if (!window.confirm('确定要清空所有聊天记录吗？联系人和档案会保留，此操作不可撤销。')) return false;
    if (window.Miya && Miya.D1Sync) {
      Miya.D1Sync.clearMessages();
      return true;
    }
    const list = Miya.store.get('chat.contacts.v5', []);
    if (Array.isArray(list)) {
      list.forEach((c) => { if (c) c.messages = []; });
      Miya.store.set('chat.contacts.v5', list);
    }
    return true;
  }

  function d1StatusText() {
    if (!(window.Miya && Miya.D1Sync)) return '同步模块未加载';
    const s = Miya.D1Sync.status();
    if (!s.hasKey) return '未填同步口令';
    if (s.online) return '已连接，待同步 ' + s.pending + ' 条';
    return '离线或待联网，队列 ' + s.pending + ' 条';
  }

  /* ---------------- 接口动作 ---------------- */
  const FN = '/.netlify/functions/chat';

  function errText(d, fallback) {
    if (!d) return fallback || '接口没有返回内容';
    const map = {
      not_configured: '地址或密钥还是空的',
      upstream_unreachable: '连不上这个地址，检查一下有没有写错',
      timeout: '请求超时了',
      bad_json: '返回的不是 JSON'
    };
    if (d.error === 'upstream_error') {
      return '服务商拒绝了：' + String(d.message || '').slice(0, 160);
    }
    return map[d.error] || String(d.message || d.error || fallback || '未知错误');
  }

  /* 地址清洗：粘贴时重复两遍会拼成 a/v1https://a/v1，只留头一份 */
  function normBase(v) {
    let s = String(v == null ? '' : v).trim().replace(/\s+/g, '');
    const first = s.search(/https?:\/\//i);
    if (first < 0) return s.replace(/\/+$/, '');
    s = s.slice(first);
    return s.split(/(?=https?:\/\/)/i)[0].replace(/\/+$/, '');
  }

  /* GET {base}/models：先浏览器直连（预览里也能用），不行再走 Function 转发 */
  function pullModels(kind, btn) {
    const c = Miya.api.get(kind);
    const box = S.host ? S.host.querySelector('[data-models="' + kind + '"]') : null;
    if (!box) return;

    const base = normBase(c.baseUrl);
    const key = String(c.apiKey || '').trim();

    if (!base || !key) {
      Miya.toast('先填 API 地址和密钥');
      return;
    }

    const old = btn.textContent;
    btn.textContent = '拉取中';
    btn.disabled = true;
    box.innerHTML = '<div class="st-models-tip">正在请求 /models…</div>';

    const back = () => { btn.textContent = old; btn.disabled = false; };

    const show = (ids) => {
      back();
      box.innerHTML = ids.map((id) =>
        '<button class="st-model' + (id === c.model ? ' on' : '') + '" type="button"' +
        ' data-pick-model data-kind="' + kind + '" data-id="' + esc(id) + '">' + esc(id) + '</button>'
      ).join('');
    };

    const pickIds = (d) => {
      const list = (d && Array.isArray(d.data)) ? d.data : (Array.isArray(d) ? d : []);
      return list
        .map((x) => (typeof x === 'string' ? x : (x && (x.id || x.name)) || ''))
        .filter((x) => !!x)
        .slice(0, 400);
    };

    const viaFunction = () => {
      fetch(FN, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'models', api: c })
      })
        .then((r) => r.json().catch(() => null))
        .then((d) => {
          back();
          if (!d || d.error) {
            box.innerHTML = '<div class="st-models-tip is-err">' + esc(errText(d, '拉取失败')) + '</div>';
            return;
          }
          const list = Array.isArray(d.models) ? d.models : [];
          if (!list.length) {
            box.innerHTML = '<div class="st-models-tip is-err">接口没返回任何模型</div>';
            return;
          }
          show(list);
        })
        .catch(() => {
          back();
          box.innerHTML = '<div class="st-models-tip is-err">请求失败，检查地址和网络</div>';
        });
    };

    const direct = /\/models$/i.test(base) ? base : base + '/models';

    fetch(direct, { method: 'GET', headers: { Authorization: 'Bearer ' + key } })
      .then((r) => r.json().catch(() => null).then((d) => ({ ok: r.ok, status: r.status, d: d })))
      .then((res) => {
        if (res.ok) {
          const ids = pickIds(res.d);
          if (ids.length) { show(ids); return; }
        }
        viaFunction();
      })
      .catch(() => { viaFunction(); });
  }

  /* 对话接口连通性 */
  function runPing(host) {
    const c = Miya.api.get('chat');
    const out = host.querySelector('[data-result="chat"]');
    if (!out) return;

    out.innerHTML = '<div class="st-res is-wait">正在连接…</div>';

    fetch(FN, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'ping', api: c })
    })
      .then((r) => r.json().catch(() => null))
      .then((d) => {
        if (!d || d.error) {
          out.innerHTML = '<div class="st-res is-err">' + esc(errText(d, '连接失败')) + '</div>';
          return;
        }
        out.innerHTML = '<div class="st-res is-ok">连通 · 接口返回 ' +
          (d.count || 0) + ' 个模型 · 用的是' + (d.mode === 'custom' ? '本机这套' : '服务端环境变量') + '</div>';
      })
      .catch(() => {
        out.innerHTML = '<div class="st-res is-err">连不上本站的 Function，检查网络或部署</div>';
      });
  }

  function upstreamErr(status, d) {
    if (status === 401) return '密钥无效或没有权限';
    if (status === 403) return '这个密钥没有调用该模型的权限';
    if (status === 404) return '地址不对，找不到对应接口';
    if (status === 429) return '触发限流或额度用完了';
    const m = d && d.error ? (d.error.message || JSON.stringify(d.error)) : '';
    return '服务商返回 ' + status + (m ? '：' + String(m).slice(0, 160) : '');
  }

  const CORS_TIP = '浏览器把请求拦下了。这多半是服务商没开跨域（CORS），换个支持浏览器直连的地址试试。';

  /* 生图：浏览器直连 /images/generations，绕开 Function 的 10 秒超时 */
  function runImage(host) {
    const c = Miya.api.get('image');
    const out = host.querySelector('[data-result="image"]');
    if (!out) return;

    if (!String(c.baseUrl || '').trim() || !String(c.apiKey || '').trim()) {
      Miya.toast('先填 API 地址和密钥');
      return;
    }

    const base = String(c.baseUrl).replace(/\/+$/, '');
    const url = /\/images\/generations$/.test(base) ? base : base + '/images/generations';

    const prompt = String(c.prompt || '').trim() ||
      '一间傍晚的房间，窗帘半开，桌上放着一杯没喝完的水，暖光';

    const payload = {
      prompt: prompt,
      n: 1,
      size: c.size || '1024x1024'
    };
    if (c.model) payload.model = String(c.model).trim();
    const seed = Number(c.seed);
    if (isFinite(seed) && seed > 0) payload.seed = seed;
    if (String(c.negative || '').trim()) payload.negative_prompt = String(c.negative).trim();

    out.innerHTML = '<div class="st-res is-wait">正在生成，可能要十几秒…</div>';

    fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + c.apiKey
      },
      body: JSON.stringify(payload)
    })
      .then(async (r) => {
        const d = await r.json().catch(() => null);
        if (!r.ok) throw new Error(upstreamErr(r.status, d));

        const item = d && d.data && d.data[0];
        if (!item) throw new Error('返回里没有图片数据');
        const src = item.url || (item.b64_json ? 'data:image/png;base64,' + item.b64_json : '');
        if (!src) throw new Error('返回里没有图片地址');

        out.innerHTML = '<img class="st-res-img" src="' + src + '" alt="生图结果">' +
          '<button class="st-btn" type="button" data-saveimg>存入相册</button>';
        out._src = src;
      })
      .catch((err) => {
        const msg = String((err && err.message) || err);
        out.innerHTML = '<div class="st-res is-err">' +
          esc(/failed to fetch|networkerror|load failed/i.test(msg) ? CORS_TIP : msg) + '</div>';
      });
  }

  /* 画像锁脸自检：拿一张已传的参考图真跑一次，告诉你走了哪条通道 */
  function runFace(host) {
    const out = host.querySelector('[data-result="image"]');
    const F = Miya.Face;
    if (!out) return;
    if (!F) { Miya.toast('画像模块还没加载'); return; }

    const keys = Object.keys(F.all()).filter(function (k) { return F.has(k); });
    if (!keys.length) { Miya.toast('先在「画像」里传一张正脸照片'); return; }

    const cfg = Miya.api.get('image');
    const mode = String(cfg.faceMode || 'auto');
    const t = faceTarget();
    let key = F.has('me') ? 'me' : keys[0];
    if (mode === 'other' && t && F.has(t.id)) key = t.id;
    if (mode === 'both' && F.has('me') && t && F.has(t.id)) key = t.id;
    const c = key === 'me' ? null : F.findContact(key);
    const name = key === 'me' ? F.myName() : ((c && (c.note || c.name)) || 'TA');

    out.innerHTML = '<div class="st-res is-wait">正在用「' + esc(name) + '」的参考图试一张…</div>';

    F.makeDetailed({
      refs: [key],
      meKey: key === 'me',
      otherKey: key === 'me' ? false : key,
      meName: F.myName(),
      otherName: name,
      scene: '一张普通的室内自拍，正脸对着镜头，自然光，手机前置镜头',
      size: '1024x1024',
      warn: false
    }).then(function (r) {
      const label = r.path === 'edits'
        ? '带参考图：/images/edits（multipart）'
        : (r.path === 'image-ref'
          ? '带参考图：/images/generations + image 字段'
          : '纯文字：服务商没有接受参考图，这张锁不了脸');
      out.innerHTML = '<img class="st-res-img" src="' + r.src + '" alt="锁脸测试">' +
        '<div class="st-note">' + esc(label) + '</div>' +
        '<button class="st-btn" type="button" data-saveimg>存入相册</button>';
      out._src = r.src;
    }).catch(function (err) {
      const msg = String((err && err.message) || err);
      out.innerHTML = '<div class="st-res is-err">' +
        esc(/failed to fetch|networkerror|load failed/i.test(msg) ? CORS_TIP : msg) +
        '<br>参考图没发出去，锁脸不会生效。</div>';
    });
  }

  /* 语音：浏览器直连 /audio/speech，合成完直接播放 */
  function runTTS(host) {
    const c = Miya.api.get('voice');
    const out = host.querySelector('[data-result="voice"]');
    if (!out) return;

    if (!String(c.baseUrl || '').trim() || !String(c.apiKey || '').trim()) {
      Miya.toast('先填 API 地址和密钥');
      return;
    }

    const base = String(c.baseUrl).replace(/\/+$/, '');
    const url = /\/audio\/speech$/.test(base) ? base : base + '/audio/speech';

    const payload = {
      model: String(c.model || 'tts-1').trim(),
      input: String(c.sample || '').trim() || '今天下了点雨，你带伞了吗',
      voice: String(c.voice || 'alloy').trim()
    };

    out.innerHTML = '<div class="st-res is-wait">正在合成…</div>';

    fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + c.apiKey
      },
      body: JSON.stringify(payload)
    })
      .then(async (r) => {
        if (!r.ok) {
          const d = await r.json().catch(() => null);
          throw new Error(upstreamErr(r.status, d));
        }
        const blob = await r.blob();
        if (!blob || !blob.size) throw new Error('返回的是空音频');

        const audio = new Audio(URL.createObjectURL(blob));
        audio.play().catch(() => {});
        out.innerHTML = '<div class="st-res is-ok">合成成功 · ' +
          Math.round(blob.size / 1024) + ' KB · 正在播放</div>';
      })
      .catch((err) => {
        const msg = String((err && err.message) || err);
        out.innerHTML = '<div class="st-res is-err">' +
          esc(/failed to fetch|networkerror|load failed/i.test(msg) ? CORS_TIP : msg) + '</div>';
      });
  }

  /* ---------------- 事件 ---------------- */
  function bind(host) {
    /* 画像存在 IndexedDB 里，读出来是异步的，先补一次行 */
    if (Miya.Face && host.querySelector('[data-faces]')) {
      Miya.Face.load().then(() => refillFaces(host)).catch(() => {});
    }

    host.onclick = (e) => {
      const goBtn = e.target.closest('[data-go]');
      if (goBtn) { go(goBtn.dataset.go); return; }

      const back = e.target.closest('[data-back]');
      if (back) { go('main'); return; }

      /* 天气：手动重取一次 */
      const wxBtn = e.target.closest('[data-wxrefresh]');
      if (wxBtn) {
        if (!Miya.weather || !Miya.weather.refresh) return;
        wxBtn.disabled = true;
        wxBtn.textContent = '正在取…';
        Miya.weather.refresh().then(() => {
          paint(true);
          Miya.toast(Miya.weather.get() ? '取到了' : '没取到，看上面那行的提示');
        });
        return;
      }

      /* 身份：性别 / 移除头像 / 清空 */
      const sexBtn = e.target.closest('[data-idsex]');
      if (sexBtn) {
        Miya.Identity.patch('gender', sexBtn.dataset.idsex);
        Miya.$$('[data-idsex]', host).forEach((b) => {
          b.classList.toggle('is-on', b === sexBtn);
        });
        return;
      }
      const avClear = e.target.closest('[data-idavatar-clear]');
      if (avClear) {
        Miya.Identity.patch('avatar', '');
        paint(true);
        Miya.toast('头像已移除');
        return;
      }
      const idClear = e.target.closest('[data-idclear]');
      if (idClear) {
        if (window.confirm('清空身份？名字会回到 (^_^)，其他字段一并抹掉。')) {
          Miya.Identity.save({ name: '(^_^)' });
          paint(true);
          Miya.toast('清空了');
        }
        return;
      }

      /* 世界书三列开关 */
      const wbBtn = e.target.closest('[data-wb]');
      if (wbBtn) {
        const mod = wbBtn.dataset.mod;
        const bookId = wbBtn.dataset.wb;
        const on = !wbBtn.classList.contains('on');
        if (bookId) {
          Miya.World.setModule(bookId, mod, on);
        } else {
          wbBooks().forEach((b) => Miya.World.setModule(b.id, mod, on));
        }
        paint(true);
        return;
      }

      /* 开关 */
      const tg = e.target.closest('[data-toggle]');
      if (tg) {
        const key = tg.dataset.toggle;
        Miya.settings[key] = !Miya.settings[key];
        tg.classList.toggle('on', !!Miya.settings[key]);
        tg.setAttribute('aria-checked', String(!!Miya.settings[key]));
        Miya.saveSettings();
        Miya.applySettings();
        Miya.refreshDesktop();
        return;
      }

      /* 主题：浅色 / 深色 / 跟随系统 */
      const th = e.target.closest('[data-theme]');
      if (th) {
        if (window.MiyaTheme) MiyaTheme.setMode(th.dataset.theme);
        paint(true);
        return;
      }

      /* 字体：恢复默认 */
      if (e.target.closest('[data-fontclear]')) {
        if (!window.MiyaTheme) { Miya.toast('主题模块没加载'); return; }
        MiyaTheme.clearFont().then(() => {
          Miya.toast('已恢复系统默认字体');
          paint(true);
        });
        return;
      }

      /* 壁纸 */
      const wc = e.target.closest('[data-wallclear]');
      if (wc) {
        Miya.settings.wall = '';
        Miya.saveSettings();
        Miya.applySettings();
        Miya.toast('已恢复默认壁纸');
        paint(false);
        return;
      }

      /* 导出 */
      if (e.target.closest('[data-export]')) { exportAll(); return; }

      /* 后端自检 */
      const testBtn = e.target.closest('[data-test]');
      if (testBtn) {
        testBtn.className = 'status-pill';
        testBtn.textContent = '检测中';
        fetch('/.netlify/functions/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ messages: [{ role: 'user', content: 'ping' }] })
        })
          .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
          .then(() => { testBtn.className = 'status-pill on'; testBtn.textContent = '已连通'; })
          .catch(() => { testBtn.className = 'status-pill err'; testBtn.textContent = '未连通'; });
        return;
      }

      /* 清理 */
      const clr = e.target.closest('[data-clear]');
      if (clr) {
        const type = clr.dataset.clear;
        if (type === 'chat') {
          if (!clearChat()) return;
          Miya.toast('聊天记录已清空');
          paint(false);
        } else {
          if (!window.confirm('确定要重置全部本地数据吗？联系人、聊天、世界书、设置都会消失，此操作不可撤销。')) return;
          Miya.store.clearAll();
          Miya.toast('已重置，正在刷新');
          setTimeout(() => location.reload(), 600);
        }
        return;
      }

      /* ---- 常用服务商地址 ---- */
      const pv = e.target.closest('[data-prov]');
      if (pv) {
        const kind = pv.dataset.prov;
        const url = pv.dataset.url;
        const c = Miya.api.get(kind);
        const inp = host.querySelector('[data-field="' + kind + '.baseUrl"]');

        if (url) {
          c.baseUrl = url;
          Miya.api.set(kind, c);
          if (inp) inp.value = url;
          Miya.$$('[data-prov="' + kind + '"]', host).forEach((b) => {
            b.classList.toggle('on', b.dataset.url === url);
          });
        } else {
          /* 自定义：光标直接落到地址框里 */
          Miya.$$('[data-prov="' + kind + '"]', host).forEach((b) => {
            b.classList.toggle('on', b === pv);
          });
          if (inp) { inp.focus(); inp.select(); }
        }

        const pill = host.querySelector('[data-pill-api="' + kind + '"]');
        if (pill) {
          const on = Miya.api.ready(kind);
          pill.textContent = on ? '本机' : '服务端';
          pill.classList.toggle('on', on);
        }
        return;
      }

      /* ---- 密钥显示 / 隐藏 ---- */
      const eye = e.target.closest('[data-eye]');
      if (eye) {
        const kind = eye.dataset.eye;
        const box = (eye.closest('.st-card') || host).querySelector('[data-field="' + kind + '.apiKey"]');
        if (box) {
          const toText = box.type === 'password';
          box.type = toText ? 'text' : 'password';
          eye.textContent = toText ? '隐藏' : '显示';
        }
        return;
      }

      /* ---- 拉取模型 ---- */
      const pull = e.target.closest('[data-pull]');
      if (pull) { pullModels(pull.dataset.pull, pull); return; }

      /* ---- 选中模型 ---- */
      const mk = e.target.closest('[data-pick-model]');
      if (mk) {
        const kind = mk.dataset.kind;
        const c = Miya.api.get(kind);
        c.model = mk.dataset.id;
        Miya.api.set(kind, c);

        const inp = host.querySelector('[data-field="' + kind + '.model"]');
        if (inp) inp.value = c.model;
        const box = host.querySelector('[data-models="' + kind + '"]');
        if (box) box.innerHTML = '';
        Miya.toast('已选 ' + c.model);
        return;
      }

      /* ---- 画幅 ---- */
      const sz = e.target.closest('[data-size]');
      if (sz) {
        const val = sz.dataset.size;
        const c = Miya.api.get('image');
        c.size = val;
        Miya.api.set('image', c);
        Miya.$$('[data-size]', host).forEach((b) => {
          b.classList.toggle('on', b.dataset.size === val);
        });
        return;
      }

      /* ---- 锁脸对象 ---- */
      const fmode = e.target.closest('[data-facemode]');
      if (fmode) {
        const val = fmode.dataset.facemode;
        const c = Miya.api.get('image');
        c.faceMode = val;
        const t = faceTarget();
        if (t && (val === 'other' || val === 'both')) c.faceContact = t.id;
        Miya.api.set('image', c);
        Miya.$$('[data-facemode]', host).forEach((b) => {
          b.classList.toggle('on', b.dataset.facemode === val);
        });
        const who = host.querySelector('[data-facewho]');
        if (who) who.textContent = faceModeNote();
        const label = val === 'me' ? '只锁我的脸' : val === 'other' ? '只锁 TA 的脸' : val === 'both' ? '锁两张脸' : '按场景自动选';
        Miya.toast('出图锁脸：' + label);
        return;
      }

      /* ---- 清 seed ---- */
      if (e.target.closest('[data-seedclear]')) {
        const c = Miya.api.get('image');
        c.seed = '';
        Miya.api.set('image', c);
        const inp = host.querySelector('[data-field="image.seed"]');
        if (inp) inp.value = '';
        Miya.toast('Seed 已清空，下次随机');
        return;
      }

      /* ---- 画像：换参考图 / 清除 ---- */
      const fp = e.target.closest('[data-facepick]');
      if (fp) { pickFace(host, fp.dataset.facepick); return; }
      const fcl = e.target.closest('[data-faceclear]');
      if (fcl) { clearFace(host, fcl.dataset.faceclear); return; }

      /* ---- 三个测试按钮 ---- */
      if (e.target.closest('[data-testchat]')) { runPing(host); return; }
      if (e.target.closest('[data-testimg]')) { runImage(host); return; }
      if (e.target.closest('[data-testface]')) { runFace(host); return; }
      if (e.target.closest('[data-testtts]')) { runTTS(host); return; }

      /* ---- 生成的图存进相册 ---- */
      if (e.target.closest('[data-saveimg]')) {
        const out = host.querySelector('[data-result="image"]');
        const src = out && out._src;
        if (!src) return;
        if (!Miya.Photos) { Miya.toast('相册还没加载好'); return; }
        Miya.toast('正在存…');
        Miya.Photos.save(src, { name: '生成图片', kind: 'ai' }).catch((err) => {
          Miya.toast('没存上：' + String((err && err.message) || err));
        });
        return;
      }
    };

    /* 滑块与输入 */
    host.oninput = (e) => {
      const el = e.target;

      /* 滑块 */
      const rg = el.closest('[data-range]');
      if (rg) {
        const raw = rg.dataset.range;
        const v = Number(rg.value);
        const suffix = rg.dataset.suffix || '';

        if (raw.indexOf('preset:') === 0) {
          const k = raw.slice(7);
          if (window.Miya && Miya.World) {
            const p = Miya.World.loadPreset();
            p[k] = v;
            Miya.World.savePreset(p);
          }
          const out = host.querySelector('[data-out="p-' + k + '"]');
          if (out) out.textContent = String(v) + suffix;
        } else {
          Miya.settings[raw] = v;
          Miya.saveSettings();
          if (raw === 'fontScale') {
            const fs = Math.min(130, Math.max(80, v));
            document.documentElement.style.setProperty('--font-scale', String(fs / 100));
          }
          const out = host.querySelector('[data-out="' + raw + '"]');
          if (out) out.textContent = String(v) + suffix;
        }
        return;
      }

      /* 画像描述：边打边存，去抖 500ms */
      const fn = el.closest('[data-facenote]');
      if (fn) {
        const k = fn.dataset.facenote;
        const v = fn.value;
        clearTimeout(fn._t);
        fn._t = setTimeout(() => {
          if (Miya.Face) Miya.Face.set(k, { note: v });
        }, 500);
        return;
      }

      /* 接口字段：地址 / 密钥 / 模型 / 提示词 / seed，边打边存 */
      const fd = el.closest('[data-field]');
      if (fd) {
        const dot = fd.dataset.field.indexOf('.');
        const kind = fd.dataset.field.slice(0, dot);
        const key = fd.dataset.field.slice(dot + 1);

        const c = Miya.api.get(kind);
        c[key] = (key === 'seed') ? (fd.value === '' ? '' : Number(fd.value)) : fd.value;
        Miya.api.set(kind, c);

        /* 地址变了就重新点亮对应的服务商；顺手清掉重复粘贴 */
        if (key === 'baseUrl') {
          const clean = normBase(fd.value);
          if (clean !== fd.value) {
            fd.value = clean;
            c.baseUrl = clean;
            Miya.api.set(kind, c);
          }
          Miya.$$('[data-prov="' + kind + '"]', host).forEach((b) => {
            b.classList.toggle('on', !!clean && b.dataset.url === clean);
          });
        }

        const pill = host.querySelector('[data-pill-api="' + kind + '"]');
        if (pill) {
          const on = Miya.api.ready(kind);
          pill.textContent = on ? '本机' : '服务端';
          pill.classList.toggle('on', on);
        }
        return;
      }

      /* 身份字段：同样边打边存，去抖 400ms，没有保存按钮 */
      const idf = el.closest('[data-idf]');
      if (idf) {
        clearTimeout(idf._t);
        idf._t = setTimeout(() => {
          Miya.Identity.patch(idf.dataset.idf, idf.value);
        }, 400);
        return;
      }

      /* 文本字段：输入即存（去抖 400ms） */
      const input = el.closest('[data-cfg]');
      if (input) {
        clearTimeout(input._t);
        const key = input.dataset.cfg;
        input._t = setTimeout(() => {
          const v = input.value.trim();
          if (v) Miya.store.set('cfg.' + key, v);
          else Miya.store.del('cfg.' + key);

          if (key === 'city' || key === 'weatherHost') {
            try {
              var cfgCloud = {
                city: Miya.store.get('cfg.city', '') || '',
                weatherHost: Miya.store.get('cfg.weatherHost', '') || ''
              };
              if (Miya.D1Sync) Miya.D1Sync.saveKv('cfg', cfgCloud);
            } catch (e) {}
          }

          const pill = host.querySelector('[data-pill="' + key + '"]');
          if (pill) {
            pill.textContent = v ? '已填' : '未填';
            pill.classList.toggle('on', !!v);
          }
          if (key === 'syncKey') {
            const note = host.querySelector('[data-d1status]');
            if (note) note.textContent = d1StatusText();
            if (window.Miya && Miya.D1Sync) Miya.D1Sync.flush();
          }
          if (key === 'city' || key === 'weatherKey' || key === 'weatherHost') {
            /* 配置改了就把天气重新拉一遍：城市换了要重画，Key 换了要重取 */
            if (Miya.weather) {
              if (Miya.weather.render) Miya.weather.render();
              if (Miya.weather.refresh) Miya.weather.refresh();
            }
          }
        }, 400);
      }
    };

    host.onchange = (e) => {
      const el = e.target;
      if (el.matches('[data-fontfile]')) {
        const f = el.files && el.files[0];
        el.value = '';
        if (!f) return;
        if (!window.MiyaTheme) { Miya.toast('主题模块没加载'); return; }
        Miya.toast('正在读字体…');
        MiyaTheme.setFont(f).then((info) => {
          Miya.toast('字体已换成 ' + String(info.name).replace(/\.[a-z0-9]+$/i, ''));
          if (S.page === 'look') paint(true);
        }).catch((err) => {
          Miya.toast((err && err.message) || '这个字体文件用不了');
        });
      }
      if (el.matches('[data-wall]')) {
        pickWall(el.files && el.files[0]);
        el.value = '';
      }
      if (el.matches('[data-import]')) {
        importAll(el.files && el.files[0]);
        el.value = '';
      }
      if (el.matches('[data-idavatar]')) {
        pickAvatar(el.files && el.files[0]);
        el.value = '';
      }
    };
  }

  /* ---------------- 注册 ---------------- */
  function render(host) {
    S.host = host;
    S.page = 'main';
    S.scroll = {};
    /* 打开设置时顺手把以前粘重复的地址清一遍 */
    ['chat', 'image', 'voice'].forEach((k) => {
      const c = Miya.api.get(k);
      if (c && c.baseUrl) {
        const n = normBase(c.baseUrl);
        if (n !== c.baseUrl) { c.baseUrl = n; Miya.api.set(k, c); }
      }
    });
    paint(false);
    bind(host);
  }

  Miya.register({
    id: 'settings',
    name: '设置',
    icon: 'settings',
    subtitle: '设备 · 服务 · 数据',
    render(host) { render(host); }
  });
})();
