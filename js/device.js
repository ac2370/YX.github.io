/* =========================================================================
 * js/device.js — 查手机
 *
 * 一台只读的仿真手机：桌面上装了什么由模型定，每个 App 里有什么也由模型现编。
 * 你只是「翻」，翻不出这台手机之外的东西。
 *
 * 三层：
 *   1. 档案台 —— 挑一台手机（每个聊天角色一台）
 *   2. 桌面   —— dock 4 + 固定 4 + 可选 8，共 12 个图标
 *   3. App 页 —— 一个 App 一份快照，点刷新才生成，生成过就一直留着
 *
 * 存储：miya.checkphone.manifest.v1 / snaps.v1 / unread.v1 / peeks.v1
 * 生成：Miya.askAI + Miya.World.buildMessages（人设 / 世界书 / 用户身份）
 * 投影：每次生成成功记一条「你翻了 TA 的某 App」，chat.js 聊天时会读到
 * ========================================================================= */
(function () {
  'use strict';

  var Miya = window.Miya;
  if (!Miya || !Miya.register) return;

  var esc = Miya.esc || function (s) { return String(s == null ? '' : s); };
  var pad = Miya.pad || function (n) { return String(n).padStart(2, '0'); };
  /* 名字跟着「设置 → 我的身份」走，别在这里写死 */
  function meName() {
    return (Miya && Miya.Identity) ? Miya.Identity.name() : '(^_^)';
  }
  var MAX_BLOCKS = 8;

  /* ======================= 图标 ======================= */
  function svg(d, w) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (w || 1.5) +
      '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
  }

  var IC = {
    back: svg('<path d="M15 5 8 12l7 7"/>', 1.9),
    close: svg('<path d="M6 6l12 12M18 6 6 18"/>', 1.8),
    more: svg('<circle cx="5.4" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18.6" cy="12" r="1.3"/>', 1.4),
    refresh: svg('<path d="M19.2 12a7.2 7.2 0 1 1-2.2-5.1"/><path d="M19.4 4.6v4.2h-4.2"/>', 1.6),
    trash: svg('<path d="M4.8 6.8h14.4"/><path d="M9.4 6.8V5a1.2 1.2 0 0 1 1.2-1.2h2.8A1.2 1.2 0 0 1 14.6 5v1.8"/><path d="M6.8 6.8 7.6 19a1.6 1.6 0 0 0 1.6 1.5h5.6a1.6 1.6 0 0 0 1.6-1.5l.8-12.2"/>', 1.5),
    phone: svg('<path d="M7.4 3.6h9.2a2 2 0 0 1 2 2v12.8a2 2 0 0 1-2 2H7.4a2 2 0 0 1-2-2V5.6a2 2 0 0 1 2-2z"/><path d="M8.6 7.2h6.8M9.4 10.4h4.2"/>', 1.4),
    signal: svg('<path d="M4.6 18.4v-3.2"/><path d="M9 18.4v-6.6"/><path d="M13.4 18.4v-9.8"/><path d="M17.8 18.4V5.6"/>', 1.8),
    wifi: svg('<path d="M4 9.4a11.4 11.4 0 0 1 16 0"/><path d="M7 12.6a7.2 7.2 0 0 1 10 0"/><path d="M10 15.8a3.2 3.2 0 0 1 4 0"/><circle cx="12" cy="18.6" r=".9" fill="currentColor" stroke="none"/>', 1.6),
    batt: svg('<rect x="2.8" y="7.6" width="16" height="8.8" rx="2.4"/><path d="M21 10.6v2.8"/><rect x="4.8" y="9.6" width="9.2" height="4.8" rx="1.2" fill="currentColor" stroke="none"/>', 1.5)
  };

  /* 23 个 App 的图标 */
  IC.a_phone = svg('<path d="M8.2 3.8 9.6 7l-1.9 1.6a11 11 0 0 0 5.7 5.7L15 12.4l3.2 1.4v3.1a1.8 1.8 0 0 1-2 1.8A15.4 15.4 0 0 1 5.1 6.8a1.8 1.8 0 0 1 1.8-2z"/>', 1.5);
  IC.a_messages = svg('<path d="M4.2 7.4a2.2 2.2 0 0 1 2.2-2.2h11.2a2.2 2.2 0 0 1 2.2 2.2v7a2.2 2.2 0 0 1-2.2 2.2H9.6l-4 3.2V7.4z"/><path d="M8.2 9.6h7.6M8.2 12.6h4.8"/>', 1.4);
  IC.a_browser = svg('<circle cx="12" cy="12" r="8.2"/><path d="M4.4 9.4h15.2M4.4 14.6h15.2"/><path d="M12 3.8c2.4 2.4 2.4 14 0 16.4M12 3.8c-2.4 2.4-2.4 14 0 16.4"/>', 1.3);
  IC.a_photos = svg('<rect x="3.6" y="4.6" width="16.8" height="14.8" rx="2.6"/><circle cx="8.8" cy="9.6" r="1.6"/><path d="M4.4 17.2 9.8 12l3 2.8 2.8-2.6 4.2 4"/>', 1.4);
  IC.a_chat = svg('<path d="M3.8 8a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H8l-3.4 2.8V8z"/><path d="M8.2 15.6v.6a2 2 0 0 0 2 2h6.4l3.2 2.4V11a2 2 0 0 0-2-2h-1"/>', 1.4);
  IC.a_shop = svg('<path d="M5.4 8.2h13.2l-1 11.2a1.6 1.6 0 0 1-1.6 1.5H8a1.6 1.6 0 0 1-1.6-1.5L5.4 8.2z"/><path d="M9 8.2V6.4a3 3 0 0 1 6 0v1.8"/>', 1.4);
  IC.a_assets = svg('<rect x="3.4" y="6" width="17.2" height="12.4" rx="2.6"/><path d="M3.4 10.4h17.2"/><path d="M7 14.6h3.4"/>', 1.4);
  IC.a_memo = svg('<rect x="4.6" y="3.8" width="14.8" height="16.4" rx="2.4"/><path d="M8.2 8.4h7.6M8.2 12h7.6M8.2 15.6h4.6"/>', 1.4);
  IC.a_music = svg('<path d="M9.4 17.2V6.4l8-1.8v10.4"/><circle cx="7.2" cy="17.4" r="2.2"/><circle cx="15.2" cy="15.4" r="2.2"/>', 1.4);
  IC.a_reading = svg('<path d="M4 5.2c3-.8 5.6-.4 8 1.2 2.4-1.6 5-2 8-1.2v13c-3-.8-5.6-.4-8 1.2-2.4-1.6-5-2-8-1.2v-13z"/><path d="M12 6.4v12.6"/>', 1.3);
  IC.a_weibo = svg('<path d="M12 19.4c4.2 0 7.2-2.4 7.2-5.4 0-3-3-5.4-7.2-5.4s-7.2 2.4-7.2 5.4c0 3 3 5.4 7.2 5.4z"/><circle cx="10.2" cy="13.6" r="1.5"/><path d="M15.4 4.6c2.2 0 3.8 1.6 3.8 3.6"/>', 1.3);
  IC.a_xhs = svg('<rect x="3.6" y="4.6" width="16.8" height="14.8" rx="2.6"/><path d="M8 9.2h8M8 12.6h5.4"/><circle cx="16.4" cy="15.4" r="1.5"/>', 1.4);
  IC.a_mail = svg('<rect x="3.4" y="5.6" width="17.2" height="12.8" rx="2.4"/><path d="m4.4 7.6 7.6 5.6 7.6-5.6"/>', 1.4);
  IC.a_takeout = svg('<path d="M4.4 11.4h15.2a7.6 7.6 0 0 1-15.2 0z"/><path d="M9 11.4c0-2.6 1.2-4.4 3-4.4s3 1.8 3 4.4"/><path d="M6.6 19.4h10.8"/>', 1.4);
  IC.a_telegram = svg('<path d="M20.4 4.6 3.6 11.2l4.8 1.6 1.8 5.4 2.8-3.2 4.4 3.2 3-13.6z"/><path d="m8.4 12.8 8.2-5.6-5.4 6.6"/>', 1.3);
  IC.a_steam = svg('<path d="M6.6 15.4a3.4 3.4 0 1 0 3.4-3.4"/><path d="M10 12 17 7.6"/><circle cx="17.4" cy="7" r="2.2"/><path d="M4.4 12.6 6.6 15.4"/>', 1.4);
  IC.a_x = svg('<path d="M5 4.8 19 19.2"/><path d="M19 4.8 5 19.2"/>', 1.7);
  IC.a_reddit = svg('<circle cx="12" cy="13.2" r="6.8"/><circle cx="9.4" cy="12.6" r="1"/><circle cx="14.6" cy="12.6" r="1"/><path d="M9.4 15.8c1.6 1.2 3.6 1.2 5.2 0"/><path d="M12 6.4V3.8l3.4-.6"/>', 1.3);
  IC.a_youtube = svg('<rect x="2.8" y="6" width="18.4" height="12" rx="3.4"/><path d="m10.4 9.6 5 2.6-5 2.6v-5.2z"/>', 1.3);
  IC.a_insta = svg('<rect x="3.8" y="3.8" width="16.4" height="16.4" rx="4.6"/><circle cx="12" cy="12" r="4.2"/><circle cx="17" cy="7" r="1.1" fill="currentColor" stroke="none"/>', 1.4);
  IC.a_bili = svg('<rect x="2.8" y="7" width="18.4" height="12" rx="3.2"/><path d="m7.6 3.8 2.4 3.2M16.4 3.8 14 7"/><path d="M8.6 11.6v2.8M15.4 11.6v2.8"/>', 1.3);
  IC.a_douban = svg('<rect x="3.6" y="4.4" width="16.8" height="15.2" rx="2.4"/><path d="M7.4 8.6h9.2M12 8.6v6.8"/><path d="M7.4 15.4h9.2"/>', 1.4);
  IC.a_douyin = svg('<path d="M14.6 4.2v9.4a3.6 3.6 0 1 1-3.6-3.6"/><path d="M14.6 4.2c.4 2.4 2 3.8 4.4 4"/>', 1.5);

  /* ======================= App 定义 ======================= */
  /* kind: list 卡片 / chat 会话 / grid 网格 / stat 数字 / player 播放 */
  /* hint 是写给模型的「这里面该有什么」，越具体生成得越好 */
  var APPS = {
    phone: {
      name: '电话', kind: 'list', icon: 'a_phone',
      hint: '最近通话记录，按时间倒序。写清楚是谁、几点、通了多久、接没接。' +
        '要混着来：外卖快递的陌生号、家里人的未接、一个反复打来的号码、公司同事的短通话。' +
        '让同一个号码出现两次，能看出{P}在躲谁或者舍不得接。'
    },
    messages: {
      name: '信息', kind: 'chat', icon: 'a_messages',
      hint: '短信会话列表。必须有：验证码、银行或支付通知、快递取件、一个家人的日常问候、一个不熟的人发的客套话。' +
        '家人的那条要短、要生活化，别写成段落。发信人写机构名或称呼（妈妈、房东、1069），不要用编号。'
    },
    browser: {
      name: '浏览器', kind: 'list', icon: 'a_browser',
      hint: '浏览历史，要像真的被翻过的。搜索词写具体（「三宅一生 褶皱 真假」「失眠 要不要吃药」「租房 违约金 怎么算」），' +
        '网页标题写成真网页的样子，停留时间能看出{P}在犹豫。不要全是一个主题，也不要每条都很正经。'
    },
    photos: {
      name: '相册', kind: 'grid', icon: 'a_photos',
      hint: '相簿和照片。每条写清拍的是什么、什么时候、什么光线或在哪。' +
        '要有：随手拍的日常（窗、没收拾的桌子、路边）、一张没发出去的合影、一张截图式的照片。最多 6 条，宁少不凑。'
    },
    chat: {
      name: '聊天', kind: 'chat', icon: 'a_chat',
      hint: '{P}和其他人的会话列表（不是你）。名字用真实称呼：同事、同学、妈妈、房东、一个只在深夜说话的人。' +
        '最后一条要能看出这段关系的温度——对方只回了一个「嗯」，或者{P}发了一长段对方没回。'
    },
    shop: {
      name: '购物', kind: 'list', icon: 'a_shop',
      hint: '购物车、收藏、待收货混着。商品名具体到品牌和款式，带价格。' +
        '要有：买了还没拆的、反复加购没下单的（说明在犹豫）、一样明显是买给别人的。'
    },
    assets: {
      name: '资产', kind: 'stat', icon: 'a_assets',
      hint: '第一条写总资产（就一个数字），第二条起写账户和流水。银行名、卡的性质（工资卡、信用卡）、余额、最近几笔收支。' +
        '至少有一笔支出和{P}的处境对得上（房租、医药费、给家里寄的钱），不要全是正数。'
    },
    memo: {
      name: '备忘录', kind: 'list', icon: 'a_memo',
      hint: '{P}自己写的便签，不给人看的。要有：一句没发出去的话、一个待办清单、一个记不住的密码提示、一条跟钱有关的提醒。' +
        '短句，不完整也行，允许有错别字和没说完的半句。越私密越对。'
    },
    music: {
      name: '音乐', kind: 'player', icon: 'a_music',
      hint: '第一条是此刻在听的那首，后面是最近播放和收藏。歌名歌手要具体、要对得上{P}的年纪和情绪，别全是大热歌。' +
        '要有一首被{P}反复循环的，能从歌词看出这几天{P}不太好。'
    },
    reading: {
      name: '阅读', kind: 'list', icon: 'a_reading',
      hint: '在读的书、进度、划线。第一条写在读的那本和读到哪了（百分比）。' +
        '书要符合{P}的职业和兴趣，划线写成真的被划过的句子，后面可以带{P}自己的想法。允许有一本读到一半放下的。'
    },
    weibo: {
      name: '微博', kind: 'list', icon: 'a_weibo',
      hint: '{P}自己发的、转发的、点赞的。语气是{P}本人，短，带情绪。' +
        '要有：一条没人点赞的深夜碎碎念、一条转发的行业内容、一条只写了几个字的。'
    },
    xhs: {
      name: '小红书', kind: 'list', icon: 'a_xhs',
      hint: '{P}发的笔记、收藏、私信。笔记标题像真人写的（带具体数字或场景），收藏能看出{P}最近在琢磨什么（装修、减肥、送礼、怎么跟人开口）。' +
        '私信里留一条{P}没回的。'
    },
    mail: {
      name: '邮件', kind: 'list', icon: 'a_mail',
      hint: '收件箱。发件人、主题、一句话摘要。要有：一封工作邮件（改稿、报价、会议）、一封平台营销邮件、' +
        '一封很久没联系的人发来的私人邮件、一封{P}还没点开的重要邮件。'
    },
    takeout: {
      name: '外卖', kind: 'list', icon: 'a_takeout',
      hint: '订单记录和常点的店。店名、点了什么、备注。备注最能说明状态：「不要香菜」「放门口」「多给一双筷子」。' +
        '要有一单是深夜下的，要有一单明显是两个人吃的。'
    },
    telegram: {
      name: 'Telegram', kind: 'chat', icon: 'a_telegram',
      hint: '会话列表。可以是陌生人、频道、群。名字用英文或化名。最后一条要暧昧或者有信息量，别写成正常闲聊。'
    },
    steam: {
      name: 'Steam', kind: 'list', icon: 'a_steam',
      hint: '最近在玩的、总时长、愿望单。游戏名要真、要符合{P}的性格。要有一款玩了几百小时的老游戏，一款买了没开过的。'
    },
    x: {
      name: 'X', kind: 'list', icon: 'a_x',
      hint: '推文、转发、关注的人。可以是小号语气：刻薄、直接、不说人话。' +
        '要有：一条只有几个字的、一条长一点的抱怨、一条转发的新闻或梗。'
    },
    reddit: {
      name: 'Reddit', kind: 'list', icon: 'a_reddit',
      hint: '发过的帖和评论。匿名所以说得很直。标题写成真 Reddit 帖的样子（带 [ ] 标签），内容具体到细节，' +
        '要有一个被删掉或者没人回的帖。'
    },
    youtube: {
      name: 'YouTube', kind: 'list', icon: 'a_youtube',
      hint: '观看历史和收藏。标题像真视频标题（带数字、带情绪词），能看出{P}的兴趣和这几天的状态。' +
        '要有一条深夜看的、一条反复看的（助眠、白噪音、某个人的 vlog）。'
    },
    insta: {
      name: 'Instagram', kind: 'grid', icon: 'a_insta',
      hint: '{P}发的照片和配文。配文短，可以只有一个词或一个表情，别写成朋友圈长文。' +
        '要有：一张很久以前的、一张刚发的、一张只发了限时动态的。最多 6 条。'
    },
    bili: {
      name: 'B站', kind: 'list', icon: 'a_bili',
      hint: '看的视频、收藏夹、追的 UP 主。标题像 B 站的真实标题（有梗），收藏夹的名字能说明{P}的爱好。' +
        '要有一条学习类、一条纯消遣。'
    },
    douban: {
      name: '豆瓣', kind: 'list', icon: 'a_douban',
      hint: '标记的书影音、短评、小组发言。短评要像真的豆瓣短评（口语、有观点、两三句）。' +
        '小组发言能暴露{P}的处境，比如在某个组里问一个问题。'
    },
    douyin: {
      name: '抖音', kind: 'list', icon: 'a_douyin',
      hint: '点赞和收藏的视频。标题式短句，带情绪或反差。要有一条让{P}停下来的、一条纯搞笑、一条教程类。别全是同一个博主。'
    }
  };

  var DOCK = ['phone', 'messages', 'browser', 'photos'];
  var FIXED = ['chat', 'shop', 'assets', 'memo'];
  var POOL = ['xhs', 'weibo', 'douyin', 'takeout', 'mail', 'music', 'x', 'reddit',
    'youtube', 'bili', 'insta', 'telegram', 'steam', 'douban', 'reading'];
  var NEED_OPTIONAL = 8;

  function appMeta(id) {
    return APPS[id] || { name: id, kind: 'list', icon: 'a_memo', hint: '' };
  }

  /* ======================= 时间 ======================= */
  function nowHM() {
    var d = new Date();
    return pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function dayLabel(ts) {
    if (!ts) return '';
    var d = new Date(ts);
    var n = new Date();
    var same = d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
    var hm = pad(d.getHours()) + ':' + pad(d.getMinutes());
    if (same) return '今天 ' + hm;
    return (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日 ' + hm;
  }

  /* ======================= 存储 ======================= */
  var K_MANIFEST = 'checkphone.manifest.v1';
  var K_SNAPS = 'checkphone.snaps.v1';
  var K_UNREAD = 'checkphone.unread.v1';
  var K_PEEKS = 'checkphone.peeks.v1';
  var K_SET = 'checkphone.settings.v1';
  var HIT_DEFAULT = 0.3;

  function readObj(key) {
    var v = Miya.store.get(key, null);
    return (v && typeof v === 'object' && !Array.isArray(v)) ? v : {};
  }
  function writeObj(key, v) { Miya.store.set(key, v); }

  /* ======================= 性别 ======================= */
  /* 人设卡里怎么写就用哪个代词；拿不准就用 TA，别硬猜成「她」 */
  var K_SEX = 'checkphone.sex.v1';
  var FEM_WORDS = ['她', '女生', '女孩', '姑娘', '女人', '女性', '妈妈', '母亲', '女儿',
    '姐姐', '妹妹', '闺蜜', '妻子', '太太', '女友', '女朋友', '老婆', '女士', '小姐', '姐', '妹'];
  var MALE_WORDS = ['他', '男生', '男孩', '男人', '男性', '爸爸', '父亲', '儿子',
    '哥哥', '弟弟', '兄弟', '丈夫', '男友', '男朋友', '老公', '先生', '小伙', '哥', '弟'];

  function countWords(text, words) {
    var n = 0;
    for (var i = 0; i < words.length; i++) {
      var w = words[i];
      var at = 0;
      while (true) {
        var k = text.indexOf(w, at);
        if (k < 0) break;
        n++;
        at = k + w.length;
      }
    }
    return n;
  }

  /* 只看人设卡本身，不看聊天记录——聊天里「他」太杂，会污染判断 */
  function guessSex(c) {
    var text = [c.name, c.persona, c.personality, c.briefPersona, c.brief]
      .filter(Boolean).join('\n');
    if (!text) return 'ta';
    var fem = countWords(text, FEM_WORDS);
    var maleText = text.replace(/其他|他们|他人|他处|他日|他乡|他国|他方/g, '');
    var male = countWords(maleText, MALE_WORDS);
    if (fem > male) return 'she';
    if (male > fem) return 'he';
    return 'ta';
  }

  function sexOf(c) {
    if (!c || !c.id) return 'ta';
    var all = readObj(K_SEX);
    var set = all[c.id];
    if (set === 'she' || set === 'he' || set === 'ta') return set;
    /* 档案台拿到的只有 id/name/avatar，人设得回原表里取 */
    var full = (c.persona || c.personality) ? c : (charById(c.id) || c);
    return guessSex(full);
  }

  /* 提示词里写 {P}，出网之前换成人设卡对应的那个字 */
  function sexLabel(c) {
    var s = sexOf(c);
    return s === 'she' ? '她' : s === 'he' ? '他' : 'TA';
  }
  function fill(text, c) {
    return String(text == null ? '' : text).replace(/\{P\}/g, function () { return sexLabel(c); });
  }

  /* 档案台上点一下代词：她 → 他 → TA → 她 */
  function cycleSex(cid) {
    var c = charById(cid) || { id: cid };
    var order = ['she', 'he', 'ta'];
    var next = order[(order.indexOf(sexOf(c)) + 1) % 3];
    var all = readObj(K_SEX);
    all[cid] = next;
    writeObj(K_SEX, all);
    return next;
  }

  function getManifest(cid) {
    var all = readObj(K_MANIFEST);
    return all[cid] || null;
  }
  function setManifest(cid, m) {
    var all = readObj(K_MANIFEST);
    all[cid] = m;
    writeObj(K_MANIFEST, all);
  }
  function delManifest(cid) {
    var all = readObj(K_MANIFEST);
    delete all[cid];
    writeObj(K_MANIFEST, all);
  }
  function getSnap(cid, appId) {
    var all = readObj(K_SNAPS);
    return all[cid + ':' + appId] || null;
  }
  function setSnap(cid, appId, snap) {
    var all = readObj(K_SNAPS);
    all[cid + ':' + appId] = snap;
    writeObj(K_SNAPS, all);
  }
  function delSnap(cid, appId) {
    var all = readObj(K_SNAPS);
    delete all[cid + ':' + appId];
    writeObj(K_SNAPS, all);
  }
  function delSnapsOf(cid) {
    var all = readObj(K_SNAPS);
    Object.keys(all).forEach(function (k) {
      if (k.indexOf(cid + ':') === 0) delete all[k];
    });
    writeObj(K_SNAPS, all);
  }
  function getUnread(cid) {
    var all = readObj(K_UNREAD);
    return Array.isArray(all[cid]) ? all[cid] : [];
  }
  function setUnread(cid, list) {
    var all = readObj(K_UNREAD);
    all[cid] = list;
    writeObj(K_UNREAD, all);
  }
  function markUnread(cid, appId) {
    var list = getUnread(cid);
    if (list.indexOf(appId) < 0) list.push(appId);
    setUnread(cid, list);
  }
  function clearUnread(cid, appId) {
    var list = getUnread(cid).filter(function (x) { return x !== appId; });
    setUnread(cid, list);
  }
  function getPeeks(cid) {
    var all = readObj(K_PEEKS);
    return Array.isArray(all[cid]) ? all[cid] : [];
  }
  function addPeek(cid, appId, n) {
    var all = readObj(K_PEEKS);
    var list = Array.isArray(all[cid]) ? all[cid] : [];
    var item = { app: appId, ts: Date.now() };
    if (n) item.n = n;
    list.push(item);
    all[cid] = list.slice(-40);
    writeObj(K_PEEKS, all);
    return item.ts;
  }
  function getSettings() {
    var o = readObj(K_SET);
    var p = typeof o.discover === 'number' ? o.discover : HIT_DEFAULT;
    return { discover: Math.max(0, Math.min(1, p)) };
  }
  function setDiscover(v) {
    var o = readObj(K_SET);
    o.discover = Math.max(0, Math.min(1, v));
    writeObj(K_SET, o);
  }
  /* 看得越久越容易露：基础概率上最多再加 35%，十分钟封顶 */
  function hitChance(sec) {
    var base = getSettings().discover;
    if (base <= 0) return 0;
    if (base >= 1) return 1;
    var bonus = Math.min(0.35, (sec / 600) * 0.35);
    return Math.min(0.97, base + bonus);
  }

  /* 补上「停了多少秒」，顺手掷一次：这次到底有没有被发现 */
  function stampPeek(cid, ts, dur) {
    if (!ts) return;
    var all = readObj(K_PEEKS);
    var list = Array.isArray(all[cid]) ? all[cid] : [];
    for (var i = list.length - 1; i >= 0; i--) {
      if (list[i].ts === ts && list[i].dur == null) {
        var sec = Math.max(4, Math.round(dur));
        list[i].dur = sec;
        if (list[i].hit == null) list[i].hit = Math.random() < hitChance(sec);
        break;
      }
    }
    all[cid] = list;
    writeObj(K_PEEKS, all);
  }
  function clearPeeks(cid) {
    var all = readObj(K_PEEKS);
    delete all[cid];
    writeObj(K_PEEKS, all);
  }

  /* ======================= 清单 ======================= */
  function hashOf(s) {
    var h = 0;
    for (var i = 0; i < String(s).length; i++) h = (h * 31 + String(s).charCodeAt(i)) >>> 0;
    return h;
  }
  function fallbackOptional(cid) {
    var seed = hashOf(cid || 'x');
    var pool = POOL.slice();
    var out = [];
    for (var i = 0; i < NEED_OPTIONAL && pool.length; i++) {
      var idx = (seed + i * 7) % pool.length;
      out.push(pool.splice(idx, 1)[0]);
    }
    return out;
  }
  function buildManifest(cid, optional) {
    var opt = (optional || []).filter(function (id) { return POOL.indexOf(id) >= 0; });
    var seen = {};
    opt = opt.filter(function (id) {
      if (seen[id]) return false;
      seen[id] = 1;
      return true;
    });
    var fix = fallbackOptional(cid);
    while (opt.length < NEED_OPTIONAL) {
      var add = null;
      for (var i = 0; i < fix.length; i++) {
        if (opt.indexOf(fix[i]) < 0) { add = fix[i]; break; }
      }
      if (!add) {
        for (var j = 0; j < POOL.length; j++) {
          if (opt.indexOf(POOL[j]) < 0) { add = POOL[j]; break; }
        }
      }
      if (!add) break;
      opt.push(add);
    }
    opt = opt.slice(0, NEED_OPTIONAL);

    /* 桌面前 12 个：固定 4 + 可选 8，交错排，别一眼看出是拼的 */
    var desktop = [];
    for (var k = 0; k < NEED_OPTIONAL; k++) {
      if (k < FIXED.length) desktop.push(FIXED[k]);
      desktop.push(opt[k]);
    }
    FIXED.slice(NEED_OPTIONAL).forEach(function (f) { desktop.push(f); });
    desktop = desktop.filter(function (id, i, arr) { return arr.indexOf(id) === i; }).slice(0, 12);
    FIXED.forEach(function (f) {
      if (desktop.length < 12 && desktop.indexOf(f) < 0) desktop.push(f);
    });

    return {
      cid: cid,
      optional: opt,
      desktop: desktop,
      dock: DOCK.slice(),
      genAt: Date.now(),
      upAt: Date.now()
    };
  }
  function ensureManifest(cid) {
    var m = getManifest(cid);
    if (m && Array.isArray(m.desktop) && m.desktop.length) return m;
    m = buildManifest(cid, null);
    setManifest(cid, m);
    return m;
  }

  /* ======================= 文本块解析 ======================= */
  function stripFence(raw) {
    return String(raw || '')
      .replace(/^\s*```[a-zA-Z]*\s*$/gm, '')
      .replace(/```/g, '');
  }

  function parseBlocks(raw) {
    var text = stripFence(raw);
    var lines = text.split(/\r?\n/);
    var out = [];
    var cur = null;

    function close() {
      if (cur && (cur.title || cur.body)) out.push(cur);
      cur = null;
    }

    lines.forEach(function (line) {
      var s = String(line).trim();
      if (!s) return;
      var h = s.match(/^#{1,3}\s*(.+)$/);
      if (h) {
        close();
        cur = { title: '', sub: '', body: '', time: '' };
        var inner = h[1].trim().replace(/[:：]\s*$/, '');
        /* “# 记录3”这种纯编号不算标题 */
        if (!/^(记录|条目|第?\s*\d+\s*条?|概况|概要|正在听|在听|当前)$/.test(inner) && !/^\d+$/.test(inner)) {
          cur.title = inner;
        }
        return;
      }
      if (!cur) return;
      var m = s.match(/^(标题|名字|名称|副标题|副|正文|内容|时间|备注|歌手|价格|地点)\s*[:：]\s*(.*)$/);
      if (!m) {
        if (cur.body) cur.body += ' ';
        cur.body += s;
        return;
      }
      var k = m[1];
      var v = m[2].trim();
      if (k === '标题' || k === '名字' || k === '名称') cur.title = v;
      else if (k === '副标题' || k === '副') cur.sub = v;
      else if (k === '时间') cur.time = v;
      else if (k === '歌手') cur.sub = cur.sub ? cur.sub : v;
      else if (k === '价格') cur.sub = cur.sub ? cur.sub : v;
      else if (k === '备注' || k === '地点') cur.body = (cur.body ? cur.body + ' ' : '') + v;
      else cur.body = v;
    });
    close();

    return out
      .map(function (b) {
        return {
          title: String(b.title || '').slice(0, 44),
          sub: String(b.sub || '').slice(0, 32),
          body: String(b.body || '').slice(0, 160),
          time: String(b.time || '').slice(0, 16)
        };
      })
      .filter(function (b) { return b.title || b.body; })
      .slice(0, MAX_BLOCKS);
  }

  function summaryOf(blocks) {
    return blocks.slice(0, 6).map(function (b) {
      var head = b.title || b.body.slice(0, 12);
      var tail = b.body && b.body !== head ? '：' + b.body.slice(0, 46) : (b.sub ? '：' + b.sub : '');
      return head + tail;
    }).join('\n');
  }

  /* ======================= 生成 ======================= */
  function baseSystem(c) {
    var name = (c && c.name) || '一个人';
    var lines = ['你正在扮演「' + name + '」。现在不做对话，只把这台手机里留下的痕迹写出来。'];
    if (c && c.persona) lines.push('【人设】\n' + c.persona);
    if (c && c.personality) lines.push('【性格】\n' + c.personality);
    if (c && c.briefPersona) lines.push('【关系摘要】\n' + c.briefPersona);

    /* 用户自己的身份卡，和聊天那头用同一份 */
    var meCard = (Miya.Identity && Miya.Identity.prompt) ? Miya.Identity.prompt() : '';
    if (meCard) lines.push(meCard);

    /* 世界书：和聊天用同一套订阅，只取激活条目 */
    try {
      var W = Miya.World;
      if (W && W.loadBooks) {
        var slot = W.resolveBinding ? (W.resolveBinding(c.id) || {}) : {};
        var wantIds = Array.isArray(slot.worldBookIds) ? slot.worldBookIds : [];
        var books = W.loadBooks().filter(function (b) {
          return !wantIds.length || wantIds.indexOf(b.id) >= 0;
        });
        var picked = [];
        books.forEach(function (b) {
          (b.entries || []).forEach(function (e) {
            var text = String(e.content || '').trim();
            if (!text || picked.indexOf(text) >= 0) return;
            if (W.isActivated && !W.isActivated(e, name + ' ' + (c.persona || ''), slot.activateAllWorldBooks)) return;
            picked.push(text);
          });
        });
        if (picked.length) lines.push('【世界设定】\n' + picked.slice(0, 6).join('\n'));
      }
    } catch (e) { /* 世界书坏了不影响生成 */ }

    if (Miya.World && Miya.World.timeText) {
      try { lines.push(Miya.World.timeText()); } catch (e) {}
    }

    /* 她记得的事 */
    var memoText = String((c && c.memo && c.memo.text) || '').trim();
    if (memoText) lines.push('【{P}记得的关于「' + meName() + '」的事】\n' + memoText);

    /* 你们最近说过的话 */
    try {
      var raw = (Miya.ChatPeek && Miya.ChatPeek.get) ? (Miya.ChatPeek.get(c.id) || {}) : {};
      var msgs = Array.isArray(raw.messages) ? raw.messages : [];
      var talk = msgs.filter(function (m) {
        return m && m.type !== 'system' && m.text;
      }).slice(-8).map(function (m) {
        return (m.from === 'me' ? meName() : name) + '：' + String(m.text).replace(/\s+/g, ' ').slice(0, 60);
      });
      if (talk.length) {
        lines.push('【你们最近说过的话】\n' + talk.join('\n'));
      }
    } catch (e) { /* 没有聊天记录就不加 */ }

    lines.push([
      '要求：',
      '1. 写的是这个人自己留下的东西，不要写成小说旁白，也不要解释你在做什么。',
      '2. 内容要跟上面的处境对得上：{P}最近在忙什么、和谁有来往、有没有钱上的压力，' +
        '都该在某个 App 里露出一点痕迹，前后别打架。',
      '3. 但别把所有 App 都写成关于「' + meName() + '」的——大部分是{P}自己的生活，' +
        '你只是刚好翻到了。'
    ].join('\n'));

    return fill(lines.join('\n\n'), c);
  }

  function manifestMessages(c) {
    return [
      {
        role: 'system',
        content: '你是一个只输出 JSON 的助手，不写任何解释文字。'
      },
      {
        role: 'user',
        content: [
          '「' + (c.name || '这个人') + '」的手机主屏上，除了固定的几个，还装了哪些 App？',
          '',
          '从下面这些里挑 8 个，最符合这个人的：',
          POOL.map(function (id) { return id + '（' + appMeta(id).name + '）'; }).join('、'),
          '',
          '只输出一行 JSON，不要代码块：',
          '{"apps":["id1","id2","id3","id4","id5","id6","id7","id8"]}',
          '',
          '人物：' + (c.persona || '') + (c.personality ? '；' + c.personality : '')
        ].join('\n')
      }
    ];
  }

  function parseManifestJson(raw) {
    var t = stripFence(raw).trim();
    var i = t.indexOf('{');
    var j = t.lastIndexOf('}');
    if (i < 0 || j <= i) return null;
    try {
      var obj = JSON.parse(t.slice(i, j + 1));
      var arr = obj.apps || obj.list || obj.optional || null;
      if (!Array.isArray(arr)) return null;
      return arr.map(function (x) { return String(x).trim(); });
    } catch (e) { return null; }
  }

  function appMessages(c, appId, prev) {
    var meta = appMeta(appId);
    var lines = [
      '现在把你手机里「' + meta.name + '」这个 App 的内容写出来。',
      '',
      '【这个 App 该有什么】' + meta.hint,
      '',
      '【输出格式】只输出下面这样的块，最多 ' + MAX_BLOCKS + ' 条，不要解释、不要代码块、不要额外的文字：',
      '# 记录1',
      '标题：不超过 14 个字',
      '副：可省略，一行补充信息',
      '正文：一到两句话，具体到细节',
      '时间：比如 昨天 22:41 或 12月3日',
      '',
      '要求：',
      '1. 这是「' + (c.name || '这个人') + '」的手机，内容要像{P}本人会留下的痕迹，别写成通用模板。',
      '2. 不要出现「用户」「玩家」「角色」这类词，也不要解说这是生成的内容。',
      '3. 不要提到我的名字' + (meName() ? '（' + meName() + '）' : '') + '，除非内容本身就是写给我的。',
      '4. 宁可少写几条，也不要凑数；能看出具体时间和地点的那条，比五条泛泛而谈的有用。'
    ];
    if (prev && prev.summary) {
      lines.push('');
      lines.push('【上一次翻到的】');
      lines.push(prev.summary);
      lines.push('这次接着往下长，别整段重写；可以新增、可以变旧，但整体要是同一个人的生活。');
    }
    return [
      { role: 'system', content: baseSystem(c) },
      { role: 'user', content: fill(lines.join('\n'), c) }
    ];
  }

  /* ======================= 状态 ======================= */
  var S = {
    page: 'home',     /* home | desk | app */
    cid: '',
    app: '',
    busy: '',
    menu: false,
    err: '',
    enterAt: 0,       /* 进这个 App 的时间，用来算她「看」了多久 */
    peekTs: 0,        /* 本次生成对应的那条记录 */
    shooting: null    /* 正在显影的相册条目下标 */
  };
  var hostEl = null;
  var bootCid = '';

  function charById(cid) {
    try {
      return Miya.ChatPeek ? Miya.ChatPeek.get(cid) : null;
    } catch (e) { return null; }
  }
  function charList() {
    try {
      return Miya.ChatPeek ? Miya.ChatPeek.list() : [];
    } catch (e) { return []; }
  }

  /* ======================= 片段 ======================= */
  function avatarHTML(c, cls) {
    var ch = String((c && c.name) || '?').slice(0, 1);
    if (c && c.avatar) {
      return '<span class="' + cls + '"><img src="' + esc(c.avatar) + '" alt=""></span>';
    }
    return '<span class="' + cls + '"><b>' + esc(ch) + '</b></span>';
  }

  function personHTML(c) {
    var unread = getUnread(c.id).length;
    var m = getManifest(c.id);
    var n = m ? m.desktop.length : 12;
    var last = getPeeks(c.id);
    var sub = 'iPhone · ' + n + ' 个应用';
    if (last.length) sub += ' · 上次翻 ' + dayLabel(last[last.length - 1].ts);
    return [
      '<button class="dv-person" type="button" data-dvcid="' + esc(c.id) + '">',
      avatarHTML(c, 'dv-pav'),
      '  <span class="dv-pmain">',
      '    <span class="dv-prow"><b>' + esc(c.name || '未命名') + '</b>' +
        '<em class="dv-psex" data-dvsex="' + esc(c.id) + '">' + sexLabel(c) + '</em></span>',
      '    <i>' + esc(sub) + '</i>',
      '  </span>',
      unread ? '<span class="dv-pdot">' + unread + '</span>' : '',
      '</button>'
    ].join('');
  }

  function homeHTML() {
    var list = charList();
    return [
      '<div class="dv-app">',
      '  <div class="dv-scroll">',
      list.length
        ? '    <div class="dv-people">' + list.map(personHTML).join('') + '</div>'
        : '<div class="dv-empty"><span>先去聊天里有个说话的人</span><i>有了联系人，这里就会出现各自的手机</i></div>',
      list.length ? '    <p class="dv-note">桌面上的东西是 TA 自己留下的。App 里的内容要点刷新才会出现，翻过一次就一直在。</p>' : '',
      '  </div>',
      '</div>'
    ].join('');
  }

  function statusBarHTML() {
    return [
      '<div class="dv-status">',
      '  <span class="dv-status-l">' + nowHM() + '</span>',
      '  <span class="dv-status-r">' + IC.signal + IC.wifi + IC.batt + '</span>',
      '</div>'
    ].join('');
  }

  function deskIconHTML(appId, unread) {
    var meta = appMeta(appId);
    return [
      '<button class="dv-icon" type="button" data-dvapp="' + esc(appId) + '">',
      '  <span class="dv-ic">' + (IC[meta.icon] || IC.a_memo) + '</span>',
      '  <span class="dv-iname">' + esc(meta.name) + '</span>',
      unread.indexOf(appId) >= 0 ? '<i class="dv-badge"></i>' : '',
      '</button>'
    ].join('');
  }

  function deskHTML() {
    var c = charById(S.cid);
    if (!c) return '<div class="dv-app is-dark"><div class="dv-empty"><span>这台手机不在了</span></div></div>';
    var m = ensureManifest(S.cid);
    var unread = getUnread(S.cid);
    var icons = m.desktop.map(function (id) { return deskIconHTML(id, unread); }).join('');
    var dock = m.dock.map(function (id) { return deskIconHTML(id, unread); }).join('');
    return [
      '<div class="dv-app is-dark">',
      '  <div class="dv-desk">',
      statusBarHTML(),
      '    <div class="dv-topbar">',
      '      <button class="dv-round" type="button" data-dvback aria-label="返回">' + IC.back + '</button>',
      '      <span class="dv-who">' + esc(c.name || '') + '</span>',
      '      <button class="dv-round" type="button" data-dvmenu aria-label="菜单">' + IC.more + '</button>',
      '    </div>',
      '    <div class="dv-wall">',
      '      <div class="dv-grid">' + icons + '</div>',
      '      <div class="dv-dockwrap"><div class="dv-dock">' + dock + '</div></div>',
      '    </div>',
      '    <p class="dv-tip">点开一个，再点右上角刷新，才看得见里面有什么</p>',
      '  </div>',
      S.menu ? menuHTML() : '',
      S.busy ? '<div class="dv-veil"><span class="dv-spin"></span><p>' + esc(S.busy) + '</p></div>' : '',
      '</div>'
    ].join('');
  }

  function peekTime(ts) {
    if (!ts) return '';
    var d = new Date(ts);
    var n = new Date();
    var same = d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
    if (same) return pad(d.getHours()) + ':' + pad(d.getMinutes());
    return (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日';
  }

  /* 停留时长 → 一句人话 */
  function durText(sec) {
    if (!sec || sec < 1) return '';
    if (sec < 6) return '扫了一眼';
    if (sec < 60) return '停了 ' + sec + ' 秒';
    if (sec < 3600) {
      var m = Math.floor(sec / 60);
      var s = sec % 60;
      return '停了 ' + m + ' 分' + (s ? ' ' + s + ' 秒' : '');
    }
    return '翻了很久';
  }

  function menuHTML() {
    var c = charById(S.cid);
    var who = sexLabel(c || { id: S.cid });
    var pct = getSettings().discover;
    var peeks = getPeeks(S.cid).slice(-5).reverse();
    var levels = [{ v: 0, t: '从不' }, { v: 0.3, t: '偶尔' }, { v: 0.6, t: '常常' }, { v: 1, t: '总是' }];
    return [
      '<div class="dv-sheet" data-dvclose>',
      '  <div class="dv-sheet-card">',
      '    <div class="dv-sheet-top"><b>这台手机</b>' +
      '<button class="dv-sheet-x" type="button" data-dvclose aria-label="关闭">' + IC.close + '</button></div>',
      '    <button class="dv-srow" type="button" data-dvact="regen-desk">' + IC.refresh + '<span>重新摆一次桌面</span></button>',
      '    <button class="dv-srow" type="button" data-dvact="clear-phone">' + IC.trash + '<span>清空这台手机</span></button>',
      '    <p class="dv-hint">清空会删掉桌面和所有 App 里翻到过的内容，聊天里' + who + '的记忆不受影响。</p>',
      '    <p class="dv-sheet-cap">被发现</p>',
      '    <div class="dv-seg">' + levels.map(function (o) {
        return '<button class="dv-segbtn' + (Math.abs(pct - o.v) < 0.001 ? ' is-on' : '') +
          '" type="button" data-dvprob="' + o.v + '">' + o.t + '</button>';
      }).join('') + '</div>',
      '    <p class="dv-hint">每次离开一个 App 都会掷一次，翻得越久越容易露。命中的那几次，聊天里' + who + '会知道你看过什么。</p>',
      peeks.length
        ? '    <p class="dv-sheet-cap">最近翻过</p>' +
          peeks.map(function (p) {
            return '<div class="dv-peek' + (p.hit === false ? ' is-silent' : '') + '"><span>' +
              esc(appMeta(p.app).name) + (p.n ? ' · ' + p.n + ' 条' : '') + '</span><i>' +
              peekTime(p.ts) + (p.hit === false ? ' · 没被发现' : '') + '</i></div>';
          }).join('')
        : '    <p class="dv-sheet-cap">还没翻过</p>',
      '  </div>',
      '</div>'
    ].join('');
  }

  /* 单个 App */
  function blockHTML(b, kind, idx) {
    if (kind === 'chat') {
      var ch = String(b.title || '?').slice(0, 1);
      return [
        '<div class="dv-msg">',
        '  <span class="dv-mav"><b>' + esc(ch) + '</b></span>',
        '  <span class="dv-mmain">',
        '    <span class="dv-mtop"><b>' + esc(b.title || '未知') + '</b><i>' + esc(b.time || '') + '</i></span>',
        '    <span class="dv-mtext">' + esc(b.body || b.sub || '') + '</span>',
        '  </span>',
        '</div>'
      ].join('');
    }
    if (kind === 'grid') {
      var shooting = S.shooting != null && S.shooting === idx;
      var cap = b.img ? (b.body || b.sub || '') : (shooting ? '在显影…' : (b.body || b.sub || ''));
      return [
        '<div class="dv-tile' + (b.img ? ' has-img' : '') + (shooting ? ' is-wait' : '') + '"' +
          (b.img ? '' : ' data-dvshoot="' + idx + '"') + '>',
        b.img
          ? '  <span class="dv-tileph is-img"><img src="' + esc(b.img) + '" alt=""></span>'
          : '  <span class="dv-tileph">' + IC.a_photos + '</span>',
        '  <b>' + esc(b.title || '') + '</b>',
        '  <i>' + esc(cap) + '</i>',
        '</div>'
      ].join('');
    }
    return [
      '<div class="dv-card">',
      '  <div class="dv-ctop"><b>' + esc(b.title || '') + '</b>' + (b.time ? '<i>' + esc(b.time) + '</i>' : '') + '</div>',
      b.sub ? '  <div class="dv-csub">' + esc(b.sub) + '</div>' : '',
      b.body ? '  <p class="dv-cbody">' + esc(b.body) + '</p>' : '',
      '</div>'
    ].join('');
  }

  function appBodyHTML(blocks, kind, snap) {
    if (kind === 'stat') {
      var head = blocks[0];
      var rest = blocks.slice(1);
      return [
        head
          ? '<div class="dv-stat"><span>' + esc(head.title || '总资产') + '</span>' +
            '<b>' + esc(head.body || '—') + '</b>' +
            (head.sub ? '<i>' + esc(head.sub) + '</i>' : '') + '</div>'
          : '',
        '<div class="dv-cards">' + rest.map(function (b) { return blockHTML(b, 'list'); }).join('') + '</div>'
      ].join('');
    }
    if (kind === 'player') {
      var now = blocks[0];
      var later = blocks.slice(1);
      return [
        now
          ? '<div class="dv-now"><span class="dv-nlabel">正在听</span>' +
            '<b>' + esc(now.title || '—') + '</b>' +
            '<i>' + esc(now.sub || '') + '</i>' +
            (now.body ? '<p>' + esc(now.body) + '</p>' : '') + '</div>'
          : '',
        later.length ? '<p class="dv-cap">最近</p>' : '',
        '<div class="dv-cards">' + later.map(function (b) { return blockHTML(b, 'list'); }).join('') + '</div>'
      ].join('');
    }
    if (kind === 'grid') {
      var anyBlank = blocks.some(function (b) { return !b.img; });
      return (anyBlank
        ? '<p class="dv-tip">点一张还没显影的，按 TA 的样子把它拍出来</p>'
        : '') +
        '<div class="dv-tiles">' + blocks.map(function (b, i) { return blockHTML(b, 'grid', i); }).join('') + '</div>';
    }
    if (kind === 'chat') {
      return '<div class="dv-msgs">' + blocks.map(function (b) { return blockHTML(b, 'chat'); }).join('') + '</div>';
    }
    return '<div class="dv-cards">' + blocks.map(function (b) { return blockHTML(b, 'list'); }).join('') + '</div>';
  }

  function appHTML() {
    var c = charById(S.cid);
    var meta = appMeta(S.app);
    var snap = getSnap(S.cid, S.app);
    var blocks = snap && Array.isArray(snap.blocks) ? snap.blocks : [];
    var inner;

    if (S.busy) {
      inner = [
        '<div class="dv-skel">',
        '  <span></span><span></span><span></span><span></span>',
        '</div>'
      ].join('');
    } else if (!blocks.length) {
      inner = [
        '<div class="dv-empty">',
        '  <span>还没有内容</span>',
        '  <i>点右上角翻一下，看看' + esc((c && c.name) || 'TA') + '这里存了什么</i>',
        '</div>'
      ].join('');
    } else {
      inner = appBodyHTML(blocks, meta.kind, snap);
    }

    return [
      '<div class="dv-app">',
      '  <header class="dv-nav">',
      '    <button class="dv-nav-btn" type="button" data-dvback aria-label="返回">' + IC.back + '</button>',
      '    <div class="dv-nav-mid"><b>' + esc(meta.name) + '</b>' +
      '<span>' + (snap ? dayLabel(snap.upAt) + ' 看过' : '还没翻过') + '</span></div>',
      '    <button class="dv-nav-btn is-text" type="button" data-dvact="gen">' +
      (blocks.length ? '刷新' : '翻一下') + '</button>',
      '  </header>',
      '  <div class="dv-body">' + inner + '</div>',
      blocks.length && !S.busy
        ? '  <div class="dv-foot"><button type="button" class="dv-clear" data-dvact="clear-app">' +
          IC.trash + '清空这个应用</button></div>'
        : '',
      S.menu ? menuHTML() : '',
      '</div>'
    ].join('');
  }

  /* ======================= 绘制 ======================= */
  function paint() {
    if (!hostEl) return;
    hostEl.classList.toggle('is-full', S.page !== 'home');
    var body = S.page === 'desk' ? deskHTML() : S.page === 'app' ? appHTML() : homeHTML();
    hostEl.innerHTML = body;
    syncShell();
  }

  function syncShell() {
    var shell = document.getElementById('app-view-container');
    if (!shell) return;
    var app = shell.querySelector('.dv-app');
    if (!app) return;
    var host = app.parentElement;
    shell.classList.toggle('is-full', !!host && host.classList.contains('is-full'));
  }

  var watched = false;
  function watchShell() {
    if (watched) return;
    var body = document.getElementById('app-view-body');
    if (!body || !window.MutationObserver) return;
    watched = true;
    new MutationObserver(syncShell).observe(body, { childList: true });
    window.addEventListener('hashchange', function () { setTimeout(syncShell, 60); });
  }

  /* ======================= 生成动作 ======================= */
  function genDesk(cid) {
    var c = charById(cid);
    if (!c || S.busy) return;
    S.busy = '在看' + sexLabel(c) + '装了什么…';
    paint();

    Miya.askAI(manifestMessages(c), { maxTokens: 260 }).then(function (r) {
      S.busy = '';
      var ids = r && r.reply ? parseManifestJson(r.reply) : null;
      var m = buildManifest(cid, ids || null);
      m.genAt = Date.now();
      m.upAt = Date.now();
      setManifest(cid, m);
      paint();
      Miya.toast(ids ? '桌面摆好了' : '按' + sexLabel(c) + '的性子先这么摆');
    }).catch(function () {
      S.busy = '';
      var m = buildManifest(cid, null);
      setManifest(cid, m);
      paint();
      Miya.toast('没连上，先按默认摆');
    });
  }

  function genApp() {
    var cid = S.cid;
    var appId = S.app;
    var c = charById(cid);
    if (!c || S.busy) return;

    /* 同一个页面再刷一次：先把上一条的停留时长结算掉，重新计时 */
    if (S.peekTs && S.enterAt) {
      stampPeek(cid, S.peekTs, (Date.now() - S.enterAt) / 1000);
      S.peekTs = 0;
      S.enterAt = Date.now();
    }

    var prev = getSnap(cid, appId);
    S.busy = '正在翻「' + appMeta(appId).name + '」…';
    paint();

    Miya.askAI(appMessages(c, appId, prev), { maxTokens: 1400 }).then(function (r) {
      S.busy = '';
      if (!r || !r.reply) {
        paint();
        Miya.toast(r && r.error === 'timeout' ? '翻得太久了，再试一次' : '没翻出来，再试一下');
        return;
      }
      var blocks = parseBlocks(r.reply);
      if (!blocks.length) {
        paint();
        Miya.toast('这次没按格式回，再试一次');
        return;
      }
      var now = Date.now();
      setSnap(cid, appId, {
        blocks: blocks,
        summary: summaryOf(blocks),
        genAt: prev ? prev.genAt : now,
        upAt: now
      });
      markUnread(cid, appId);
      S.peekTs = addPeek(cid, appId, blocks.length);
      paint();
      Miya.toast('翻到了 ' + blocks.length + ' 条');
    }).catch(function () {
      S.busy = '';
      paint();
      Miya.toast('翻的时候出错了');
    });
  }

  /* 离开 App 页：把停留时长补进那条记录 */
  function leaveApp() {
    if (S.peekTs && S.enterAt) {
      stampPeek(S.cid, S.peekTs, (Date.now() - S.enterAt) / 1000);
    }
    S.peekTs = 0;
    S.enterAt = 0;
  }

  function clearApp() {
    delSnap(S.cid, S.app);
    clearUnread(S.cid, S.app);
    paint();
    Miya.toast('清掉了');
  }

  function clearPhone() {
    delSnapsOf(S.cid);
    delManifest(S.cid);
    setUnread(S.cid, []);
    clearPeeks(S.cid);
    S.menu = false;
    S.page = 'desk';
    ensureManifest(S.cid);
    paint();
    Miya.toast('恢复成一台新手机');
  }

  /* ======================= 交互 ======================= */
  function openDesk(cid) {
    S.cid = cid;
    S.page = 'desk';
    S.menu = false;
    S.app = '';
    ensureManifest(cid);
    paint();
  }

  function openApp(appId) {
    S.app = appId;
    S.page = 'app';
    S.menu = false;
    S.enterAt = Date.now();
    S.peekTs = 0;
    clearUnread(S.cid, appId);
    paint();
  }

  /* 相册里的一张：按 TA 的画像把照片「显影」出来，存回这一页的存档 */
  function shootTile(idx) {
    if (S.shooting != null) return;
    if (!window.Miya || !Miya.Face) { Miya.toast('画像模块还没加载'); return; }
    if (!Miya.api.ready('image')) { Miya.toast('先去「设置 → 生图模型」里填接口'); return; }

    var snap = getSnap(S.cid, S.app);
    var blocks = snap && Array.isArray(snap.blocks) ? snap.blocks : [];
    var b = blocks[idx];
    if (!b) return;

    var c = charById(S.cid);
    var cName = (c && (c.note || c.name)) || 'TA';

    S.shooting = idx;
    paint();

    Miya.Face.make({
      refs: [S.cid],
      meKey: false,
      otherKey: S.cid,
      otherName: cName,
      scene: '手机相册里的一张旧照片：' + (b.title || '') + '，' + (b.body || b.sub || '') +
        '，是' + cName + '自己拿手机拍的',
      size: '1024x1024',
      log: function () {}
    }).then(function (src) {
      S.shooting = null;
      var s2 = getSnap(S.cid, S.app) || snap || {};
      var list = Array.isArray(s2.blocks) ? s2.blocks : [];
      if (list[idx]) list[idx].img = src;
      s2.blocks = list;
      if (!s2.upAt) s2.upAt = Date.now();
      setSnap(S.cid, S.app, s2);
      paint();
      /* 生成的图统一进相册 */
      if (window.Miya.Photos) {
        Miya.Photos.save(src, { name: b.title || '相册', kind: 'ai' }).catch(function () { });
      }
    }).catch(function (err) {
      S.shooting = null;
      paint();
      Miya.toast(String((err && err.message) || err).slice(0, 40));
    });
  }

  function bind() {
    hostEl.addEventListener('click', function (e) {
      var t = e.target;
      var el;

      if (t.closest('[data-dvclose]')) {
        if (t.classList.contains('dv-sheet') || t.closest('.dv-sheet-x')) {
          S.menu = false;
          paint();
          return;
        }
      }

      /* 代词是卡片里的一个小标签，得抢在外面那个 data-dvcid 前面处理 */
      if ((el = t.closest('[data-dvsex]'))) {
        cycleSex(el.getAttribute('data-dvsex'));
        paint();
        return;
      }
      if ((el = t.closest('[data-dvprob]'))) {
        setDiscover(parseFloat(el.getAttribute('data-dvprob')) || 0);
        paint();
        return;
      }
      if ((el = t.closest('[data-dvcid]'))) {
        openDesk(el.getAttribute('data-dvcid'));
        return;
      }
      if ((el = t.closest('[data-dvapp]'))) {
        openApp(el.getAttribute('data-dvapp'));
        return;
      }
      if ((el = t.closest('[data-dvshoot]'))) {
        shootTile(parseInt(el.getAttribute('data-dvshoot'), 10));
        return;
      }
      if ((el = t.closest('[data-dvback]'))) {
        if (S.page === 'app') {
          leaveApp();
          S.page = 'desk';
          S.app = '';
          paint();
          return;
        }
        S.page = 'home';
        S.menu = false;
        paint();
        return;
      }
      if (t.closest('[data-dvmenu]')) {
        S.menu = !S.menu;
        paint();
        return;
      }
      if ((el = t.closest('[data-dvact]'))) {
        var act = el.getAttribute('data-dvact');
        if (act === 'gen') { genApp(); return; }
        if (act === 'clear-app') { clearApp(); return; }
        if (act === 'regen-desk') { S.menu = false; genDesk(S.cid); return; }
        if (act === 'clear-phone') { clearPhone(); return; }
      }
    });
  }

  /* ======================= 注册 ======================= */
  Miya.register({
    id: 'device',
    name: '查手机',
    icon: 'device',
    subtitle: '翻翻 TA 的手机',
    render: function (host, ctx) {
      hostEl = host;
      host.classList.add('dv-host');
      S.page = 'home';
      S.cid = '';
      S.app = '';
      S.busy = '';
      S.menu = false;

      var param = (ctx && ctx.param) ? String(ctx.param) : '';
      bind();
      if (param && charById(param)) {
        openDesk(param);
      } else {
        paint();
      }
      watchShell();
      bootCid = param;
    }
  });

  /* 给聊天用：这段是塞进角色的 system 里的，「你」指的是她自己，
     所以要说「谁翻了你的什么」，不能说她翻了谁。 */
  var PEEK_TTL = 24 * 3600 * 1000;
  function freshPeeks(cid) {
    var now = Date.now();
    return getPeeks(cid).filter(function (p) { return now - p.ts < PEEK_TTL; });
  }

  Miya.CheckPhonePeek = {
    textFor: function (cid, who) {
      /* 只有离开 App 时掷中过的才算「被发现」；没结算的不算 */
      var list = freshPeeks(cid).filter(function (p) { return p.hit === true; });
      if (!list.length) return '';
      var me = String(who || '有人').trim() || '有人';
      /* 同一个 App 翻十次也只算一次，从最近往前挑，最多三个 */
      var picked = [];
      var seen = {};
      for (var i = list.length - 1; i >= 0 && picked.length < 3; i--) {
        if (seen[list[i].app]) continue;
        seen[list[i].app] = 1;
        picked.push(list[i]);
      }
      return picked.map(function (p) {
        var bits = [];
        if (p.n) bits.push(p.n + ' 条');
        var d = durText(p.dur);
        if (d) bits.push(d);
        return '- ' + peekTime(p.ts) + '，' + me + '翻了你的「' + appMeta(p.app).name + '」' +
          (bits.length ? '（' + bits.join('，') + '）' : '');
      }).join('\n');
    },
    has: function (cid) {
      return freshPeeks(cid).filter(function (p) { return p.hit === true; }).length > 0;
    },
    clear: function (cid) {
      clearPeeks(cid);
    }
  };
})();