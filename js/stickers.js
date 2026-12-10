/* =========================================================================
 * js/stickers.js — 内置表情包索引
 * 三套图：咪咪动图 / 乱七八糟表情包 / 呆猫八条
 * 每条都有名字；名字就是它在聊天里的意思。聊天模块用它做面板、理解上下文、
 * 以及把模型回复里的 [表情:名字] 还原成表情气泡。
 * ========================================================================= */
(function () {
  'use strict';
  var Miya = window.Miya;
  if (!Miya) return;

  var PACKS = [
  {
    "id": "mimi",
    "name": "咪咪",
    "items": [
      {
        "name": "咪以食为天",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/a525a66e96b14ed5b77276887a68cdc5~tplv-b829550vbb-image.gif"
      },
      {
        "name": "咪可以亲亲你嘛",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/6dd4f785d2a84d2ab0a2a58dc59c8952~tplv-b829550vbb-image.gif"
      },
      {
        "name": "嘶溜嘶溜火鸡面",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/18ccd2fa73c741af8087f544aa1b5f7a~tplv-b829550vbb-image.gif"
      },
      {
        "name": "人…你终于回来啦",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/b37ed54f50ef468885b6b6541f4d15b7~tplv-b829550vbb-image.gif"
      },
      {
        "name": "咪尊嘟肥嘟嘟的嘛",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/86fac3eabef0429ea21c623dbd25eb37~tplv-b829550vbb-image.gif"
      },
      {
        "name": "早上坏不想上早八",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/bddbc5bc95cc4b3ba48edec74851d821~tplv-b829550vbb-image.gif"
      },
      {
        "name": "我好想你呀",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/6a8867be2e3e432ca659e2740e72c6a7~tplv-b829550vbb-image.gif"
      },
      {
        "name": "我素咪咪呀",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/069b5e7f2e4749668d1c910f913e538c~tplv-b829550vbb-image.gif"
      },
      {
        "name": "晚安宝宝",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/e9c35067cc904ee2b24ed8fb28a046fb~tplv-b829550vbb-image.gif"
      },
      {
        "name": "能不能多喜欢咪一点",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/e6e31969ceae405d85aa5c91c7e1a520~tplv-b829550vbb-image.gif"
      },
      {
        "name": "我有点听不懂",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/1f669a5f200e44eda59d4d1f6964c352~tplv-b829550vbb-image.gif"
      },
      {
        "name": "咪想你了呀（哭哭）",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/07a0d916e415438ba1acc60c2329bfb8~tplv-b829550vbb-image.gif"
      },
      {
        "name": "人…你身上香香的",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/a3014d69cc6647edb4e3d42111a16d9b~tplv-b829550vbb-image.gif"
      },
      {
        "name": "学…学不会",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/3dafae2514814340b33e6b7152be6bcf~tplv-b829550vbb-image.gif"
      },
      {
        "name": "我不是闲人呀，我要玩手机",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/52239efe7fb742848da38ea260bf1806~tplv-b829550vbb-image.gif"
      },
      {
        "name": "你的世界有我一个人就够了",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/efe0d88b03f947ad96a94c1c1fd1312f~tplv-b829550vbb-image.gif"
      },
      {
        "name": "在干嘛…有没有想我",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/399244d5eb7c44939d2a98f1a86ea26b~tplv-b829550vbb-image.gif"
      },
      {
        "name": "小薯片…好吃好吃",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/425d0dac469b46b2bd63dadca902d556~tplv-b829550vbb-image.gif"
      },
      {
        "name": "我不是闲咪",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/6317387b6d0e46b1ab36fc9b4ae10c11~tplv-b829550vbb-image.gif"
      },
      {
        "name": "我是过来面试的",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/2b9a107865c844e2919bab2093fcc291~tplv-b829550vbb-image.gif"
      },
      {
        "name": "来和咪一起碎觉",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/17eefd8f1fb54e4892c86c5e8475b70a~tplv-b829550vbb-image.gif"
      },
      {
        "name": "能和咪成为朋友嘛",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/fa1ec96f179c41f8ab1d938c0062db86~tplv-b829550vbb-image.gif"
      },
      {
        "name": "记得多喝热水",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/921a8c3586724014b5a9f1cc3a14c29d~tplv-b829550vbb-image.gif"
      },
      {
        "name": "你在干嘛…我好想你",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/bafd997264244e0fa815a8daad7f428f~tplv-b829550vbb-image.gif"
      },
      {
        "name": "我嘟嘟逼人？",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/be4793b21c2c4961af5f64f650347a15~tplv-b829550vbb-image.gif"
      },
      {
        "name": "我肘了",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/c3351b5509954e02a03b3352add6d56b~tplv-b829550vbb-image.gif"
      },
      {
        "name": "咪开飞机，撞泥",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/2cacce9f643a4cb787737c1de7c999ae~tplv-b829550vbb-image.gif"
      },
      {
        "name": "咪的世界",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/7f288740e6d34d65bcc19032592dac64~tplv-b829550vbb-image.gif"
      },
      {
        "name": "窝想一个人",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/c00dc7d009ae4c0a9c6ddf1096526ebf~tplv-b829550vbb-image.gif"
      },
      {
        "name": "我不和你好了",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/9dd8270d2f614c5ab958e65246d279b6~tplv-b829550vbb-image.gif"
      },
      {
        "name": "不要嘲笑咪的成绩",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/2af7801cc2f04cddb34a5bf45b63955d~tplv-b829550vbb-image.gif"
      },
      {
        "name": "他们说啥捏",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/8e7aa8126fe747e18ba0761ad44a7310~tplv-b829550vbb-image.gif"
      },
      {
        "name": "让咪再喝一口",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/4a0d1188ad57443faa196971542313a9~tplv-b829550vbb-image.gif"
      },
      {
        "name": "我素花生呀",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/2acee98534db47ec86f484da4c2109ac~tplv-b829550vbb-image.gif"
      },
      {
        "name": "我是苹果咪",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/dca2bbfd0c0c4654b80244b5d39fbd6d~tplv-b829550vbb-image.gif"
      },
      {
        "name": "天气好冷..都怪我冷脸萌",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/9a946667d2384958b24d6ff01850d7c4~tplv-b829550vbb-image.gif"
      },
      {
        "name": "我被生活压的扁扁的",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/c61564aa06384c4582db8957a0a17322~tplv-b829550vbb-image.gif"
      },
      {
        "name": "你啥意思",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/bb25ee855ebf4146962f76616b05c5a7~tplv-b829550vbb-image.gif"
      },
      {
        "name": "一碰到辈子就晕了",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/84265241985d4ce4ae94c2df369666c7~tplv-b829550vbb-image.gif"
      },
      {
        "name": "让咪亲一口",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/7249a75a8da94a89ae5a4e3ff4203d9b~tplv-b829550vbb-image.gif"
      },
      {
        "name": "爱你一杯纸",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/52f77c206df64f42ba04172ca1dce972~tplv-b829550vbb-image.gif"
      },
      {
        "name": "咪要吃麻辣烫",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/1fa8ebbf4ed24ef9a068bcf9c9ac52cf~tplv-b829550vbb-image.gif"
      },
      {
        "name": "终于休息了",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/e62ffe27c2c247df9bfdc650bc67b6ed~tplv-b829550vbb-image.gif"
      },
      {
        "name": "你真的爱我嘛",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/a0927b4085a140339da6933d7c9cf0af~tplv-b829550vbb-image.gif"
      },
      {
        "name": "咪感觉自己好忧郁",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/5f8dce4ac1524ae3821b97ecc10a9366~tplv-b829550vbb-image.gif"
      },
      {
        "name": "你肿么舍得",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/37c0cf661bc141ea9050dc4ac9ec868e~tplv-b829550vbb-image.gif"
      },
      {
        "name": "咪的嘴巴在下雨",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/46af55154caa47bd9d78b3002df5b0c9~tplv-b829550vbb-image.gif"
      },
      {
        "name": "咪要先离开地球了",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/aa790246f1194013ad6296a89fa88424~tplv-b829550vbb-image.gif"
      },
      {
        "name": "小被窝好酥服",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/404fdb9d7b5d4c4391e4d6f52bcf6b2d~tplv-b829550vbb-image.gif"
      },
      {
        "name": "这样发呆好酥服呀",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/84865eb5f6e44b2eac721d5a4adb717a~tplv-b829550vbb-image.gif"
      },
      {
        "name": "快点哄哄我",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/338f3ad81def4bf3a94e22d20c946d0c~tplv-b829550vbb-image.gif"
      },
      {
        "name": "你有没有想我",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/f5e2d761a0704172aff9876439beefb1~tplv-b829550vbb-image.gif"
      },
      {
        "name": "不要偷看窝洗澡",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/e637f02cff9c489db72be4c3083b673b~tplv-b829550vbb-image.gif"
      },
      {
        "name": "咪好酥服喜欢钱钱",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/88bd9a4201f14cd5bd0e2e7c1d46d50a~tplv-b829550vbb-image.gif"
      },
      {
        "name": "再也不要理你了",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/a6acc5534c7049bcb9336bbbedd71612~tplv-b829550vbb-image.gif"
      },
      {
        "name": "生活对我labubu",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/648e487c16f94c4cb7fd57d37e236079~tplv-b829550vbb-image.gif"
      },
      {
        "name": "宝宝爱你",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/dc3154bb71d9454b9974bc6d01f5fb38~tplv-b829550vbb-image.gif"
      },
      {
        "name": "感觉咪丑萌丑萌的",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/0616e18531df4f4e8ae46e2edbe79764~tplv-b829550vbb-image.gif"
      },
      {
        "name": "为什么不接电话",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/19340235640d409c80aa4225499b3b48~tplv-b829550vbb-image.gif"
      },
      {
        "name": "你居然凶我",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/241e4f504fb34ed4968e4c295f69ea7c~tplv-b829550vbb-image.gif"
      },
      {
        "name": "这就是我们呀～",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/ba622269e88844dcbda8b8ea6dd3ea9e~tplv-b829550vbb-image.gif"
      },
      {
        "name": "咪才不胖",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/b828d7f7d15849f8aea2e1f5f7cd660d~tplv-b829550vbb-image.gif"
      },
      {
        "name": "窝要把知识全吃进脑子里",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/eff67bace29d4d3caadf58af0e77c24b~tplv-b829550vbb-image.gif"
      },
      {
        "name": "不准和别人聊天",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/a98ef2808a194de6a0d655fc5996b6d8~tplv-b829550vbb-image.gif"
      },
      {
        "name": "让本天才咪看看",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/be93ae3924dc4c95a8fe9cd480a3dec4~tplv-b829550vbb-image.gif"
      },
      {
        "name": "我要洗澡澡",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/9ba673cdbe2b4fd0a57e2e91179a80a0~tplv-b829550vbb-image.gif"
      },
      {
        "name": "咪好想吃",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/46213974b3614a729afefb72569efd24~tplv-b829550vbb-image.gif"
      },
      {
        "name": "咪知豆错惹",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/524a7b97a365461e80494316cc65c830~tplv-b829550vbb-image.gif"
      },
      {
        "name": "咪碎觉惹",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/952c3a99c90249b398e3aebd93f1781d~tplv-b829550vbb-image.gif"
      },
      {
        "name": "咪在认真学习",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/adcfd2a1be144d59ad7f51974544dfd2~tplv-b829550vbb-image.gif"
      },
      {
        "name": "坏东西",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/720e8359a68c4fb3870eec01067ebec2~tplv-b829550vbb-image.gif"
      },
      {
        "name": "你又在和别人聊天",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/594d22c757874dc8a2c279984dede1db~tplv-b829550vbb-image.gif"
      },
      {
        "name": "就这样萌萌的看着你",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/180832903e574e32bdb741fde67ec71c~tplv-b829550vbb-image.gif"
      },
      {
        "name": "就是我有一点想你了呀",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/b11b57c0772448478af158cc37ec468a~tplv-b829550vbb-image.gif"
      },
      {
        "name": "你的世界需要我嘛",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/c24f8cc6dedf446cb5060b67d8c37430~tplv-b829550vbb-image.gif"
      },
      {
        "name": "又不陪我玩",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/68d179bb406f4eeb886099c81178e80c~tplv-b829550vbb-image.gif"
      },
      {
        "name": "你让咪伤心了",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/c5b9699f517f4cc0a12d5316c1d7d588~tplv-b829550vbb-image.gif"
      },
      {
        "name": "我准备睡觉了呀",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/40003ecb2742494495eed6b22ef4be6f~tplv-b829550vbb-image.gif"
      },
      {
        "name": "爱你一杯叽",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/5bd4bc2a32f9475aa22bb6f7d6571dc2~tplv-b829550vbb-image.gif"
      },
      {
        "name": "miss you",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/f7862d4dc1bd44b78bde9f4865c89690~tplv-b829550vbb-image.gif"
      },
      {
        "name": "你在干嘛呀",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/f1503fa7c05940d98217f4c911f09bb3~tplv-b829550vbb-image.gif"
      },
      {
        "name": "打王者么",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/25c1d82c71d34a179e6ecde3187b1ca9~tplv-b829550vbb-image.gif"
      },
      {
        "name": "老公公，我没有钱了",
        "src": "https://p3-luna.douyinpic.com/img/tos-cn-i-b829550vbb/23a86614e3f743afbd84c95b265249f6~tplv-b829550vbb-image.gif"
      }
    ]
  },
  {
    "id": "mess",
    "name": "乱七八糟",
    "items": [
      {
        "name": "想你惹",
        "src": "https://img.remit.ee/i/wrlkkiokSuxo"
      },
      {
        "name": "神独自忧郁",
        "src": "https://img.remit.ee/i/WyBKN676Lukr"
      },
      {
        "name": "窝稀欢泥",
        "src": "https://img.remit.ee/i/ATsj1R853eYE"
      },
      {
        "name": "怒火小烧",
        "src": "https://img.remit.ee/i/MeGUCqAx2Cxe"
      },
      {
        "name": "mua",
        "src": "https://img.remit.ee/i/X7vTaqbTjFlu"
      },
      {
        "name": "勾引",
        "src": "https://img.remit.ee/i/kO8ALoBH0z0G"
      },
      {
        "name": "坏菜了",
        "src": "https://img.remit.ee/i/69OOrskF9gbp"
      },
      {
        "name": "乖乖等亲",
        "src": "https://img.remit.ee/i/eHqgTQeuwPsT"
      },
      {
        "name": "你不要给我哇哇叫",
        "src": "https://img.remit.ee/i/ILqeGuJgtWUB"
      },
      {
        "name": "小猫流鼻涕，呆——",
        "src": "https://img.remit.ee/i/r4FdUFTZCUFo"
      },
      {
        "name": "泥想我莓！",
        "src": "https://img.remit.ee/i/J2TTLnEGPEbM"
      },
      {
        "name": "气鼓鼓抱臂",
        "src": "https://img.remit.ee/i/vbcYo9knRuE9"
      },
      {
        "name": "嚎啕大哭",
        "src": "https://img.remit.ee/i/CQVBE1jcuP66"
      },
      {
        "name": "咪叮不懂",
        "src": "https://img.remit.ee/i/XpzhFjCdx6Fp"
      },
      {
        "name": "一脸问号",
        "src": "https://img.remit.ee/i/ML5Fq0p1NJvm"
      },
      {
        "name": "呆",
        "src": "https://img.remit.ee/i/mYg7gagHhYzr"
      },
      {
        "name": "你在玩火女人",
        "src": "https://img.remit.ee/i/xq64YaiWRpil"
      },
      {
        "name": "这波还是贪了",
        "src": "https://img.remit.ee/i/M3elB2pMCVKB"
      },
      {
        "name": "拽拽托腮狗（严肃品鉴）",
        "src": "https://img.remit.ee/i/z5t7UHT4WrrY"
      }
    ]
  },
  {
    "id": "dumbcat",
    "name": "呆猫八条",
    "items": [
      {
        "name": "呜呜，你欺负我",
        "src": "https://qianqianqiu.date/file/studio/XLYLGImviDvggWBh.jpg"
      },
      {
        "name": "又被吊起来打了",
        "src": "https://qianqianqiu.date/file/studio/rEBONut2IdgY65Uk.jpg"
      },
      {
        "name": "我不服，再打",
        "src": "https://qianqianqiu.date/file/studio/OB8rqkqeP9Pd7TZE.jpg"
      },
      {
        "name": "我打完女朋友回来了",
        "src": "https://qianqianqiu.date/file/studio/DJu0kP5Oz02jneio.jpg"
      },
      {
        "name": "我去打女朋友了",
        "src": "https://qianqianqiu.date/file/studio/1TcgL674KZ5Zm68t.jpg"
      },
      {
        "name": "老婆吓唬我",
        "src": "https://qianqianqiu.date/file/studio/1FubdEtgBUv3l4lY.jpg"
      },
      {
        "name": "我是笨蛋",
        "src": "https://qianqianqiu.date/file/studio/i2gDhAoNXYcLIWDu.jpg"
      },
      {
        "name": "老婆说想我",
        "src": "https://qianqianqiu.date/file/studio/CD1fJZbPMfOv6VjF.jpg"
      },
      {
        "name": "要和老婆见面了",
        "src": "https://qianqianqiu.date/file/studio/FKsgEm49Dn4OY9nl.jpg"
      },
      {
        "name": "老婆不经意间提到别人",
        "src": "https://qianqianqiu.date/file/studio/wi6gHr72Tld1o0pc.jpg"
      },
      {
        "name": "老婆打字没有表情包也没有波浪号，是不是不爱我了",
        "src": "https://qianqianqiu.date/file/studio/SwxHF9o4XOQANC2L.jpg"
      },
      {
        "name": "老婆没说爱我，是不是不爱我了",
        "src": "https://qianqianqiu.date/file/studio/1d08CV5AHBNbQ0mb.jpg"
      },
      {
        "name": "老婆没叫我宝宝，是不是不爱我了",
        "src": "https://qianqianqiu.date/file/studio/MszKd8OwqZeRgwaW.jpg"
      },
      {
        "name": "老婆没回我",
        "src": "https://qianqianqiu.date/file/studio/K0DUtTqgTIToiHXz.jpg"
      },
      {
        "name": "给老婆发消息",
        "src": "https://qianqianqiu.date/file/studio/CNo4xVGTWxBE6VzI.jpg"
      },
      {
        "name": "最最最爱老婆了",
        "src": "https://qianqianqiu.date/file/studio/8byzFz7n3R5AvyHK.jpg"
      },
      {
        "name": "被老婆喂得圆滚滚的",
        "src": "https://qianqianqiu.date/file/studio/fLy9DU6EERT6LcB2.jpg"
      },
      {
        "name": "想老婆了，要和老婆打电话",
        "src": "https://qianqianqiu.date/file/studio/rE3DLSNgJjljcnwG.jpg"
      },
      {
        "name": "老婆不在我身边",
        "src": "https://qianqianqiu.date/file/studio/8F26HBPBn6q1ujnh.jpg"
      },
      {
        "name": "被别人欺负了，要老婆安慰",
        "src": "https://qianqianqiu.date/file/studio/5ov02lzoc8WGyqR1.jpg"
      },
      {
        "name": "干坏事被老婆发现了",
        "src": "https://qianqianqiu.date/file/studio/LVFcO7xyxIpMCFxv.jpg"
      },
      {
        "name": "老婆摸我头",
        "src": "https://qianqianqiu.date/file/studio/EoW2UCbJmuI9K38d.jpg"
      },
      {
        "name": "看见老婆给我发的消息",
        "src": "https://qianqianqiu.date/file/studio/Lgr9YwrL04eAE1dS.jpg"
      },
      {
        "name": "有人靠近我老婆",
        "src": "https://qianqianqiu.date/file/studio/UR0SmVplEME5IOyS.jpg"
      },
      {
        "name": "每天盯着老婆看",
        "src": "https://qianqianqiu.date/file/studio/SMUGDP47J3MGkm6E.jpg"
      },
      {
        "name": "开吃",
        "src": "https://qianqianqiu.date/file/studio/CbOzZ5BwKDn2SiuG.jpg"
      },
      {
        "name": "人家错了嘛",
        "src": "https://qianqianqiu.date/file/studio/XeePFnJf57KnnvNq.jpg"
      },
      {
        "name": "窝在被窝里玩手机",
        "src": "https://qianqianqiu.date/file/studio/DPxkUEnhrKjutQJu.jpg"
      },
      {
        "name": "好无聊啊",
        "src": "https://qianqianqiu.date/file/studio/4oskXoYAjG2Busna.jpg"
      },
      {
        "name": "两眼放光",
        "src": "https://qianqianqiu.date/file/studio/jqaDylW4bB5zArIl.jpg"
      },
      {
        "name": "我是不是很可爱",
        "src": "https://qianqianqiu.date/file/studio/THIxjPfp6BH9b7ie.jpg"
      },
      {
        "name": "我是乖宝宝",
        "src": "https://qianqianqiu.date/file/studio/3K4We92UBBZc5eh7.jpg"
      },
      {
        "name": "撒娇卖萌",
        "src": "https://qianqianqiu.date/file/studio/kiDCkHH3my2xvCUh.jpg"
      },
      {
        "name": "好吃好吃",
        "src": "https://qianqianqiu.date/file/studio/zKD6ji7qcp6Dk7rv.jpg"
      }
    ]
  }
];

  var ALL = [];
  PACKS.forEach(function (p) {
    p.items.forEach(function (it, i) {
      ALL.push({
        id: p.id + '-' + i,
        packId: p.id,
        pack: p.name,
        name: it.name,
        src: it.src,
        meaning: it.meaning || it.name
      });
    });
  });

  function norm(s) {
    return String(s == null ? '' : s)
      .replace(/^[\[［【（(]+|[\]］】）)]+$/g, '')
      .replace(/\s+/g, '')
      .replace(/[，,。.！!？?、:：;；"'“”‘’]/g, '')
      .toLowerCase();
  }

  /* 主人自己上传的表情：存在聊天模块的同一个 key 里。
     旧版是 dataURL 字符串，新版是 {img,name,meaning}；这里都兼容。 */
  function customItems() {
    var raw = (window.Miya && Miya.store) ? Miya.store.get('chat.stickers.v1', []) : [];
    if (!Array.isArray(raw)) return [];
    return raw.map(function (it, i) {
      if (typeof it === 'string') {
        return { id: 'custom-' + i, packId: 'custom', pack: '我的', name: '我的表情', src: it, meaning: '我的表情' };
      }
      if (!it || !it.img) return null;
      var name = String(it.name || '我的表情').slice(0, 16);
      return {
        id: 'custom-' + i, packId: 'custom', pack: '我的',
        name: name, src: it.img,
        meaning: String(it.meaning || name).slice(0, 40)
      };
    }).filter(Boolean);
  }

  function find(q) {
    var key = norm(q);
    if (!key) return null;
    var i, st;
    /* 带「我的:」前缀时只在主人自己的表情里找，避免和内置重名 */
    var mine = /^(我的|我的表情)[:：]/.test(String(q || '').replace(/^\s+|\s+$/g, ''));
    var bag = mine ? customItems() : ALL.concat(customItems());
    for (i = 0; i < bag.length; i++) {
      st = bag[i];
      if (norm(st.id) === key || norm(st.name) === key) return st;
    }
    for (i = 0; i < bag.length; i++) {
      st = bag[i];
      if (norm(st.name).indexOf(key) >= 0 || key.indexOf(norm(st.name)) >= 0) return st;
    }
    return null;
  }

  /* 把一行回复拆成文字段和表情段。模型写 [表情:名字] / [表情包:名字] /
     [sticker:名字]，名字必须能在索引里找到；找不到就把那段丢掉，不让
     原始标记漏进聊天。 */
  var TOKEN = /\[(?:表情|表情包|sticker)\s*[:：]\s*([^\]\n]{1,32})\]/gi;
  function split(text) {
    var raw = String(text == null ? '' : text);
    var out = [], last = 0, m;
    TOKEN.lastIndex = 0;
    while ((m = TOKEN.exec(raw))) {
      var before = raw.slice(last, m.index).trim();
      if (before) out.push({ type: 'text', text: before });
      var st = find(m[1]);
      if (st) out.push({ type: 'sticker', sticker: st });
      last = TOKEN.lastIndex;
    }
    var tail = raw.slice(last).trim();
    if (tail) out.push({ type: 'text', text: tail });
    if (!out.length && raw.trim() && !TOKEN.test(raw)) out.push({ type: 'text', text: raw.trim() });
    return out;
  }

  function namesLine(p) {
    return p.items.map(function (it) {
      return it.meaning && it.meaning !== it.name ? (it.name + '（' + it.meaning + '）') : it.name;
    }).join('、');
  }
  function systemPrompt() {
    var lines = [
      '【表情包】',
      '你可以发内置表情包：在一条消息里只写 [表情:名字] 就会变成一张表情图，名字必须从下面选，不能编。',
      '收到对方的表情包时，名字就是它表达的意思，按这个意思接话，不要问“这是什么表情”。',
      '表情不是每条都要发；一轮最多一张，发完可以再跟一句很短的话，也可以只发一张。'
    ];
    PACKS.forEach(function (p) { lines.push('· ' + p.name + '：' + namesLine(p)); });
    var mine = customItems();
    if (mine.length) {
      lines.push('· 我的（主人自己传的，用 [表情:我的:名字] 指定）：' + mine.map(function (it) {
        return it.meaning && it.meaning !== it.name ? (it.name + '（' + it.meaning + '）') : it.name;
      }).join('、'));
    }
    return lines.join('\n');
  }

  Miya.Stickers = {
    packs: PACKS.map(function (p) {
      return { id: p.id, name: p.name, items: ALL.filter(function (st) { return st.packId === p.id; }) };
    }),
    all: ALL,
    find: find,
    split: split,
    custom: customItems,
    systemPrompt: systemPrompt,
    describe: function (st) {
      return st ? ('表情「' + st.name + '」' + (st.meaning && st.meaning !== st.name ? '（' + st.meaning + '）' : '')) : '表情';
    }
  };
})();
