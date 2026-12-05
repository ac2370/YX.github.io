# 我的 AI 小手机 · 全部文件内容

> 与仓库同构：按「文件路径 + 完整内容」排列，可直接逐段复制到本地。

```text
index.html
css/style.css
js/main.js
js/chat.js
js/settings.js
js/worldbook.js
netlify/functions/chat.js
netlify.toml
manifest.json
assets/icon.svg
README.md
```

## index.html

```html
<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover">
  <meta name="theme-color" content="#e7e9eb">
  <title>我的 AI 小手机</title>
  <!-- 部署：GitHub → Netlify，函数入口 /.netlify/functions/chat -->

  <!-- PWA 支持：可「添加到主屏幕」以全屏方式打开 -->
  <link rel="manifest" href="manifest.json">
  <link rel="apple-touch-icon" href="assets/icon.svg">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-status-bar-style" content="default">

  <!-- 样式：全部合并进一份 style.css（变量 → 桌面 → 第二页 → 应用外壳） -->
  <link rel="stylesheet" href="css/style.css">
</head>
<body>

<!-- ============ 1. 手机外壳 / 视口容器 ============ -->
<div id="phone-container">

  <!-- ======== 2. 开屏层（可删） ======== -->
  <div id="splash-screen">
    <div class="splash-inner">
      <span class="splash-mark">✧</span>
      <p class="splash-text">我在一萬顆星星中找到了你</p>
      <span class="splash-sub">loading our little world</span>
    </div>
  </div>

  <!-- ======== 3. 全局状态栏（常驻在屏幕层之上） ======== -->
  <header id="status-bar">
    <div class="status-clock">
      <span class="hhmm" id="clock">9:41</span>
      <span class="ampm" id="ampm">AM</span>
    </div>
    <div class="status-date">
      <span class="ymd" id="ymd">--.--.--</span>
      <span class="week" id="weekday">--</span>
    </div>
    <span class="status-rule" aria-hidden="true"></span>
  </header>

  <!-- ======== 4. 屏幕层 ======== -->
  <div id="screen">

    <!-- 4.1 横向分页容器：CSS scroll-snap 原生滑动，JS 只负责圆点联动 -->
    <div id="pager">

      <!-- ============ 第一页：桌面 ============ -->
      <main id="desktop" class="page page-home is-active">
        <div id="desktop-main">
          <div id="widget-area"><!-- 小组件由 boot.js 渲染 --></div>
          <div id="app-grid"><!-- 应用图标由 boot.js 渲染 --></div>
        </div>
        <div id="app-grid-2"><!-- 第二排四个小图标由 boot.js 渲染 --></div>
        <div id="notice-area"><!-- 消息胶囊由 boot.js 渲染 --></div>
      </main>

      <!-- ============ 第二页：情绪页 ============ -->
      <section id="page-two" class="page page-mood" aria-label="第二页">

        <!-- 顶部装饰 -->
        <span class="mood-star hollow" aria-hidden="true">☆</span>
        <span class="mood-star spark" aria-hidden="true">✦</span>
        <span class="mood-star solid" aria-hidden="true">★</span>

        <!-- 三张拍立得 -->
        <div class="polaroids">
          <figure class="polaroid p-left">
            <span class="pin" aria-hidden="true"></span>
            <img src="https://picsum.photos/seed/stone-carving/240/260?grayscale" alt="" loading="lazy">
            <figcaption>stone &amp; light</figcaption>
          </figure>
          <figure class="polaroid p-mid">
            <span class="pin" aria-hidden="true"></span>
            <img src="https://picsum.photos/seed/silent-night/260/260?grayscale" alt="" loading="lazy">
            <figcaption>The silent night...</figcaption>
          </figure>
          <figure class="polaroid p-right">
            <span class="pin" aria-hidden="true"></span>
            <img src="https://picsum.photos/seed/chapel-window/240/260?grayscale" alt="" loading="lazy">
            <figcaption>inside the light</figcaption>
          </figure>
        </div>

        <!-- 中间：大头像 + 四个气泡 + 两个小标签 -->
        <div class="cluster">
          <span class="bubble b-tl">♡ uuu so..さん...♡</span>
          <span class="bubble b-tr">・✧♡✧・愛</span>
          <span class="bubble b-ml">天使的謊話命中註定</span>
          <span class="bubble b-mr">♡ milky kitty 98</span>

          <div class="avatar-big">
            <img src="https://picsum.photos/seed/mono-girl/320/320?grayscale" alt="" loading="lazy">
          </div>

          <div class="mini-tags">
            <span class="mini-tag">✧ [wish..★晴。] ✧</span>
            <span class="mini-tag">✧ † Memories †</span>
          </div>
        </div>

        <!-- 下半部分：播放器 + 2×2 小图标 -->
        <div class="mood-bottom">

          <article class="player glass-card">
            <p class="player-top">♪ 一起听中</p>

            <div class="player-main">
              <div class="cover">
                <img src="https://picsum.photos/seed/first-love-letter/120/120?grayscale" alt="" loading="lazy">
              </div>
              <div class="meta">
                <span class="song">First Love Letter</span>
                <span class="artist">About Us</span>
              </div>
            </div>

            <p class="lyric">: 你的出現讓我開始相信天使的存在<br>and keep this little heartbeat only for us</p>

            <div class="progress">
              <div class="bar-track" role="slider" aria-label="播放进度" aria-valuemin="0" aria-valuemax="204" aria-valuenow="86" tabindex="0">
                <span class="bar-fill"></span>
                <span class="bar-knob"></span>
              </div>
              <div class="times"><span>01:26</span><span>03:24</span></div>
            </div>

            <div class="controls">
              <button class="ctrl" type="button" aria-label="循环播放" data-icon="repeat"></button>
              <button class="ctrl" type="button" aria-label="上一首" data-icon="prev"></button>
              <button class="ctrl ctrl-play" type="button" aria-label="播放" data-play></button>
              <button class="ctrl" type="button" aria-label="下一首" data-icon="next"></button>
              <button class="ctrl" type="button" aria-label="播放列表" data-icon="list"></button>
            </div>
          </article>

          <div class="mini-apps">
            <button class="mini" type="button" data-app="music">
              <span class="thumb"><img src="https://picsum.photos/seed/music-note/120/120?grayscale" alt="" loading="lazy"></span>
              <span>音乐</span>
            </button>
            <button class="mini" type="button" data-app="moments">
              <span class="thumb"><img src="https://picsum.photos/seed/moments-feed/120/120?grayscale" alt="" loading="lazy"></span>
              <span>朋友圈</span>
            </button>
            <button class="mini" type="button" data-app="memo">
              <span class="thumb"><img src="https://picsum.photos/seed/paper-memo/120/120?grayscale" alt="" loading="lazy"></span>
              <span>备忘录</span>
            </button>
            <button class="mini" type="button" data-app="music">
              <span class="thumb"><img src="https://picsum.photos/seed/vinyl-dark/120/120?grayscale" alt="" loading="lazy"></span>
              <span>音乐</span>
            </button>
          </div>

        </div>
      </section>

    </div>

    <!-- 4.2 分页圆点 -->
    <div id="pager-dots" role="tablist" aria-label="页面切换">
      <button class="dot is-active" type="button" data-page="0" role="tab" aria-selected="true" aria-label="第一页"></button>
      <button class="dot" type="button" data-page="1" role="tab" aria-selected="false" aria-label="第二页"></button>
    </div>

    <!-- 4.3 悬浮 Dock：不随页面滑动 -->
    <nav id="dock"><!-- Dock 由 boot.js 渲染 --></nav>

    <!-- 4.4 通用 App 容器：所有「假 App」「聊天页」「设置页」都在这里挂载 -->
    <section id="app-view-container" class="layer is-closed" aria-hidden="true">
      <header id="app-view-header">
        <button id="app-back" class="icon-btn" type="button" aria-label="返回桌面">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <path d="M15 5 8 12l7 7"/>
          </svg>
        </button>
        <div class="app-title-wrap">
          <span id="app-view-title">应用</span>
          <span id="app-view-sub"></span>
        </div>
        <div id="app-view-actions" class="app-actions"></div>
      </header>
      <div id="app-view-body"></div>
    </section>

  </div>

  <!-- ======== 5. 全局浮层：轻提示 / 弹窗 ======== -->
  <div id="global-modal-container"></div>
</div>

<!-- ============ 6. 脚本：顺序不能换 ============ -->
<!-- main.js：ICONS + APP_CONFIG + 内核(桌面/路由) + 分页 + 内置小应用 -->
<script src="js/main.js"></script>
<!-- 以下模块在 main.js 之后注册，kernel 会在 DOMContentLoaded 时统一渲染桌面 -->
<script src="js/chat.js"></script>       <!-- 聊天 + 论坛，AI 请求走 /.netlify/functions/chat -->
<script src="js/settings.js"></script>
<script src="js/worldbook.js"></script>

</body>
</html>
```

## css/style.css

```css
/* =========================================================
 * style.css —— 由 base / desktop / page2 / chat 四份合并
 * 顺序：变量与外壳 → 桌面 → 第二页 → 应用外壳
 * ======================================================= */


/* ---------- base.css ---------- */

/* =========================================================
 * base.css
 * 变量 / 重置 / 背景 / 手机外壳 / 状态栏 / 通用组件
 * =======================================================*/

:root{
  --ink:#1a1b1d;
  --ink-soft:#5e636a;
  --ink-faint:#8b9096;
  --ink-ghost:#a8adb2;

  --edge:rgba(255,255,255,.78);
  --edge-soft:rgba(255,255,255,.52);

  --shadow-soft:0 12px 26px -18px rgba(38,42,46,.8);
  --shadow-card:0 14px 28px -16px rgba(38,42,46,.5);

  --ease:cubic-bezier(.2,.8,.25,1);
  --r-phone:46px;
  --r-card:28px;
  --r-icon:18px;
  /* 底部 Dock + 圆点占用的高度，页面底部留白用 */
  --dock-space:132px;
}

*,*::before,*::after{box-sizing:border-box;}

html,body{height:100%;margin:0;}

body{
  display:flex;
  align-items:center;
  justify-content:center;
  padding:26px 16px;
  overflow:hidden;
  color:var(--ink);
  background:linear-gradient(178deg,#f0f1f2 0%,#e1e4e7 34%,#cfd3d7 70%,#bfc4c9 100%);
  font-family:system-ui,-apple-system,"SF Pro Text","Helvetica Neue","PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;
  -webkit-font-smoothing:antialiased;
}

/* ---------- 背景：逆光窗纱（无需图片，纯 CSS） ---------- */
body::before{
  content:"";
  position:fixed;
  inset:-18%;
  z-index:0;
  background:repeating-linear-gradient(100deg,
    rgba(255,255,255,1) 0 20px,
    rgba(176,182,189,.6) 52px,
    rgba(255,255,255,.98) 84px,
    rgba(190,196,202,.55) 120px,
    rgba(255,255,255,1) 150px);
  filter:blur(9px);
}
body::after{
  content:"";
  position:fixed;
  inset:0;
  z-index:0;
  background:
    radial-gradient(110% 60% at 8% -12%, rgba(255,255,255,.7), rgba(255,255,255,0) 66%),
    radial-gradient(85% 55% at 92% 114%, rgba(132,139,146,.38), rgba(132,139,146,0) 64%),
    linear-gradient(180deg, rgba(255,255,255,.06), rgba(112,118,124,.14));
}

/* ---------- 手机外壳 ---------- */
#phone-container{
  position:relative;
  z-index:1;
  width:100%;
  max-width:400px;
  height:min(700px, calc(100vh - 52px));
  display:flex;
  flex-direction:column;
  overflow:hidden;
  border-radius:var(--r-phone);
  border:1px solid var(--edge-soft);
  background:linear-gradient(165deg, rgba(255,255,255,.5), rgba(255,255,255,.16) 58%, rgba(255,255,255,.4));
  box-shadow:
    0 46px 80px -34px rgba(34,38,42,.42),
    0 2px 8px rgba(34,38,42,.07),
    inset 0 1px 0 rgba(255,255,255,.9);
  -webkit-backdrop-filter:blur(20px) saturate(115%);
  backdrop-filter:blur(20px) saturate(115%);
}

/* ---------- 屏幕层 ---------- */
#screen{
  position:relative;
  flex:1;
  min-height:0;
  overflow:hidden;
}
.layer{
  position:absolute;
  inset:0;
  display:flex;
  flex-direction:column;
  min-height:0;
}

/* ---------- 横向分页（原生滑动 + scroll-snap） ---------- */
#pager{
  position:absolute;
  inset:0;
  z-index:1;
  display:flex;
  overflow-x:auto;
  overflow-y:hidden;
  scroll-snap-type:x mandatory;
  overscroll-behavior-x:contain;
  -webkit-overflow-scrolling:touch;
  scrollbar-width:none;
  transition:opacity .32s ease, filter .32s ease;
}
#pager::-webkit-scrollbar{display:none;}

.page{
  flex:0 0 100%;
  width:100%;
  height:100%;
  display:flex;
  flex-direction:column;
  overflow-x:hidden;
  overflow-y:auto;
  scroll-snap-align:start;
  scroll-snap-stop:always;
  scrollbar-width:none;
  padding:6px 20px var(--dock-space);
}
.page::-webkit-scrollbar{display:none;}

/* ---------- 分页圆点 ---------- */
#pager-dots{
  position:absolute;
  left:0;right:0;
  bottom:114px;
  z-index:4;
  display:flex;
  justify-content:center;
  align-items:center;
  gap:6px;
  transition:opacity .3s ease;
}
.dot{
  width:5px;height:5px;
  padding:0;border:0;border-radius:99px;
  background:rgba(96,102,108,.32);
  cursor:pointer;
  transition:width .35s var(--ease), background .35s ease;
}
.dot.is-active{width:14px;background:#3b3e42;}

/* 打开 App 时把桌面整体压暗后移 */
#pager.behind{opacity:.26;filter:blur(3px);pointer-events:none;}
#dock.behind,
#pager-dots.behind{opacity:.3;pointer-events:none;filter:blur(1px);}

/* ---------- 状态栏 ---------- */
#status-bar{
  position:relative;
  z-index:6;
  flex:none;
  display:flex;
  align-items:flex-end;
  justify-content:space-between;
  padding:20px 28px 10px;
  pointer-events:none;
}
.status-clock{display:flex;align-items:baseline;gap:6px;}
.status-clock .hhmm{
  font-size:33px;font-weight:300;line-height:1;letter-spacing:.5px;
  font-variant-numeric:tabular-nums;
}
.status-clock .ampm{
  font-size:9px;letter-spacing:1.6px;text-transform:uppercase;color:var(--ink-faint);
}
.status-date{display:flex;flex-direction:column;align-items:flex-end;gap:4px;}
.status-date .ymd,
.status-date .week{font-size:9px;letter-spacing:1.7px;color:var(--ink-faint);}
.status-date .week{color:#9ba0a6;}
.status-rule{
  position:absolute;left:24px;right:24px;bottom:2px;height:1px;
  background:linear-gradient(90deg,rgba(255,255,255,0),rgba(255,255,255,.9),rgba(255,255,255,0));
}

/* ---------- 通用毛玻璃卡片 ---------- */
.glass-card{
  position:relative;
  border-radius:var(--r-card);
  background:linear-gradient(158deg, var(--glass-hi,rgba(255,255,255,.58)), var(--glass-lo,rgba(255,255,255,.24)));
  border:1px solid var(--edge);
  box-shadow:var(--shadow-card), inset 0 1px 0 rgba(255,255,255,.9);
  -webkit-backdrop-filter:blur(18px) saturate(120%);
  backdrop-filter:blur(18px) saturate(120%);
}

/* ---------- 通用圆形头像占位 ---------- */
.avatar{
  flex:none;
  display:block;
  width:34px;height:34px;
  border-radius:50%;
  border:1px solid rgba(255,255,255,.85);
  background:radial-gradient(circle at 32% 26%, #ffffff 0%, #e2e5e8 40%, #bcc1c6 76%, #a6abb1 100%);
  box-shadow:inset 0 -2px 6px rgba(118,124,130,.32), 0 2px 6px rgba(60,64,68,.16);
}
.avatar-b,
.avatar-b2,
.avatar-b3,
.avatar-b4{
  background:radial-gradient(circle at 36% 30%, #fdfdfe 0%, #d9dce0 42%, #b6bbc0 78%, #9da3a8 100%);
}

/* ---------- 通用小按钮 ---------- */
.icon-btn{
  flex:none;
  display:grid;place-items:center;
  width:34px;height:34px;
  padding:0;
  border-radius:50%;
  border:1px solid var(--edge);
  background:linear-gradient(150deg, rgba(255,255,255,.8), rgba(255,255,255,.35));
  color:var(--ink);
  cursor:pointer;
  box-shadow:0 6px 14px -10px rgba(38,42,46,.7), inset 0 1px 0 rgba(255,255,255,.9);
  transition:transform .3s var(--ease), box-shadow .3s ease;
}
.icon-btn:hover{transform:scale(1.06);}
.icon-btn:active{transform:scale(.95);}
.icon-btn svg{width:16px;height:16px;display:block;}

/* ---------- 开屏 ---------- */
#splash-screen{
  position:absolute;
  inset:0;
  z-index:30;
  display:grid;
  place-items:center;
  background:linear-gradient(178deg,#f3f4f5,#e0e3e6 55%,#ced2d6);
  transition:opacity .65s ease, visibility .65s ease;
}
#splash-screen.is-gone{opacity:0;visibility:hidden;pointer-events:none;}
.splash-inner{display:flex;flex-direction:column;align-items:center;gap:10px;text-align:center;}
.splash-mark{font-size:22px;color:#6d7278;}
.splash-text{margin:0;font-size:12px;letter-spacing:1.4px;color:#3c4045;}
.splash-sub{font-size:8px;letter-spacing:2px;text-transform:uppercase;color:#9ba0a6;}

/* ---------- 轻提示 ---------- */
#global-modal-container{position:absolute;inset:0;z-index:40;pointer-events:none;}
.toast{
  position:absolute;
  left:50%;
  bottom:96px;
  transform:translate(-50%,10px);
  padding:9px 16px;
  border-radius:999px;
  font-size:10.5px;
  letter-spacing:.4px;
  color:#f6f7f8;
  background:rgba(32,34,37,.86);
  box-shadow:0 12px 24px -14px rgba(0,0,0,.8);
  opacity:0;
  transition:opacity .3s ease, transform .3s var(--ease);
  white-space:nowrap;
}
.toast.is-show{opacity:1;transform:translate(-50%,0);}

/* ---------- 降低透明（省电/无障碍） ---------- */
body.is-opaque #phone-container,
body.is-opaque .glass-card,
body.is-opaque .icon,
body.is-opaque .capsule,
body.is-opaque #dock,
body.is-opaque #app-view-container{
  -webkit-backdrop-filter:none !important;
  backdrop-filter:none !important;
}
body.is-opaque #phone-container{background:#eceef0;}
body.is-opaque .icon,
body.is-opaque .capsule,
body.is-opaque #dock,
body.is-opaque .glass-card{background:#f8f9fa;}

/* ---------- 窄屏 ---------- */
@media (max-width:430px){
  body{padding:0;}
  #phone-container{
    max-width:100%;
    height:100vh;
    border-radius:0;
    border-left:0;
    border-right:0;
  }
}
@media (prefers-reduced-motion:reduce){
  *{transition:none !important;animation:none !important;}
}


/* ---------- desktop.css ---------- */

/* =========================================================
 * desktop.css
 * 第一页（桌面）：小组件 / 应用图标网格 / 消息胶囊
 * + 两页共用的悬浮 Dock
 * =======================================================*/

.page-home{padding-top:12px;}

#desktop-main{
  display:grid;
  grid-template-columns:166px 1fr;
  gap:12px;
  flex:none;
  align-content:start;
  padding-top:6px;
}
#widget-area{display:flex;}

/* ---------------- 纪念日小组件 ---------------- */
.widget-anniv{
  flex:1;
  overflow:hidden;
  display:flex;
  flex-direction:column;
  justify-content:center;
  gap:13px;
  padding:14px 13px 14px;
  transition:transform .5s var(--ease), box-shadow .5s ease;
}
.widget-anniv::after{
  content:"";
  position:absolute;
  inset:-40% -20% auto -20%;
  height:160%;
  background:radial-gradient(50% 40% at 30% 10%, rgba(255,255,255,.9), rgba(255,255,255,0) 70%);
  opacity:.7;
  pointer-events:none;
  transition:transform .8s ease, opacity .8s ease;
}
.widget-anniv:hover{
  transform:translateY(-3px);
  box-shadow:0 20px 34px -18px rgba(38,42,46,.6), inset 0 1px 0 rgba(255,255,255,1);
}
.widget-anniv:hover::after{transform:translate3d(14%,6%,0) rotate(6deg);opacity:1;}

.anniv-top{position:relative;z-index:1;display:flex;align-items:center;gap:8px;}
.anniv-top .avatar{width:30px;height:30px;}
.wave{flex:1;min-width:0;display:flex;flex-direction:column;align-items:center;gap:2px;}
.wave .since{
  font-size:8px;letter-spacing:1px;color:var(--ink-faint);
  white-space:nowrap;font-variant-numeric:tabular-nums;
}
.wave svg{width:100%;height:16px;display:block;overflow:visible;}

.anniv-count{position:relative;z-index:1;display:flex;align-items:baseline;gap:7px;flex-wrap:wrap;}
.anniv-count .num{
  font-size:46px;font-weight:300;line-height:.86;letter-spacing:-1.5px;
  font-variant-numeric:tabular-nums;
}
.anniv-count .unit{
  font-size:7px;letter-spacing:1.1px;text-transform:uppercase;
  color:var(--ink-soft);line-height:1.3;white-space:nowrap;
}
.anniv-note{
  position:relative;z-index:1;
  margin:0;font-size:8.5px;line-height:1.75;letter-spacing:.2px;
  color:var(--ink-faint);
}

/* ---------------- 应用图标 ---------------- */
#app-grid{
  display:grid;
  grid-template-columns:repeat(2, 1fr);
  gap:15px 8px;
  align-content:start;
  padding:2px 2px 0;
}
.app{
  display:flex;
  flex-direction:column;
  align-items:center;
  gap:7px;
  padding:0;
  border:0;
  background:none;
  color:inherit;
  font:inherit;
  cursor:pointer;
}

/* 第二排：四个小图标，横跨整行 */
#app-grid-2{
  display:grid;
  grid-template-columns:repeat(4, 1fr);
  gap:8px;
  margin-top:16px;
  padding:0 2px;
}
#app-grid-2 .app{gap:5px;}
#app-grid-2 .label{font-size:9.5px;}

.icon{
  position:relative;
  width:50px;height:50px;
  border-radius:16px;
  display:grid;place-items:center;
  color:#33363a;
  background:linear-gradient(150deg, rgba(255,255,255,.8), rgba(255,255,255,.32));
  border:1px solid rgba(255,255,255,.9);
  box-shadow:0 9px 18px -12px rgba(38,42,46,.7), inset 0 1px 0 rgba(255,255,255,.95);
  -webkit-backdrop-filter:blur(14px) saturate(125%);
  backdrop-filter:blur(14px) saturate(125%);
  transition:transform .38s var(--ease), box-shadow .38s ease, background .38s ease;
}
.icon svg{width:22px;height:22px;display:block;}
.icon::after{
  content:"";
  position:absolute;inset:0;border-radius:inherit;pointer-events:none;
  background:linear-gradient(135deg, rgba(255,255,255,.85), rgba(255,255,255,.05) 46%, rgba(255,255,255,0) 60%);
  opacity:.55;
  transition:opacity .4s ease, transform .6s ease;
}
.app:hover .icon,
.dock-item:hover .icon{
  transform:translateY(-3px) scale(1.06);
  box-shadow:0 16px 26px -14px rgba(38,42,46,.75), inset 0 1px 0 rgba(255,255,255,1);
}
.app:hover .icon::after,
.dock-item:hover .icon::after{opacity:1;transform:translate3d(6%,6%,0) rotate(8deg);}
.app:active .icon,
.dock-item:active .icon{transform:scale(.97);}

.label{font-size:10px;letter-spacing:.3px;color:var(--ink-soft);}

/* ---------------- 消息胶囊 ---------------- */
#notice-area{
  margin-top:auto;
  padding-top:18px;
  display:flex;
  flex-direction:column;
  gap:9px;
}
.capsule{
  display:flex;
  align-items:center;
  gap:10px;
  padding:8px 15px 8px 8px;
  border-radius:999px;
  background:linear-gradient(118deg, rgba(255,255,255,.6), rgba(255,255,255,.24));
  border:1px solid rgba(255,255,255,.85);
  box-shadow:var(--shadow-soft), inset 0 1px 0 rgba(255,255,255,.95);
  -webkit-backdrop-filter:blur(16px) saturate(125%);
  backdrop-filter:blur(16px) saturate(125%);
  cursor:pointer;
  transition:transform .42s var(--ease), box-shadow .42s ease;
}
.capsule:hover{
  transform:translateY(-2px) scale(1.012);
  box-shadow:0 18px 30px -18px rgba(38,42,46,.85), inset 0 1px 0 rgba(255,255,255,1);
}
.capsule.flip{flex-direction:row-reverse;padding:8px 8px 8px 15px;}
.cap-text{display:flex;flex-direction:column;gap:4px;min-width:0;flex:1;}
.capsule.flip .cap-text{align-items:flex-end;text-align:right;}
.cap-main{
  margin:0;font-size:11px;line-height:1.35;letter-spacing:.2px;color:#25272a;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
}
.cap-sub{margin:0;font-size:9px;letter-spacing:.5px;color:var(--ink-faint);}

/* ---------------- Dock（悬浮，两页共用） ---------------- */
#dock{
  position:absolute;
  left:20px;
  right:20px;
  bottom:14px;
  z-index:4;
  display:flex;
  justify-content:space-around;
  align-items:flex-start;
  padding:11px 6px 9px;
  border-radius:32px;
  background:linear-gradient(150deg, rgba(255,255,255,.66), rgba(255,255,255,.28));
  border:1px solid rgba(255,255,255,.9);
  box-shadow:0 22px 38px -24px rgba(34,38,42,.9), inset 0 1px 0 rgba(255,255,255,.95);
  -webkit-backdrop-filter:blur(20px) saturate(135%);
  backdrop-filter:blur(20px) saturate(135%);
  transition:opacity .3s ease, filter .3s ease;
}
.dock-item{
  display:flex;
  flex-direction:column;
  align-items:center;
  gap:6px;
  padding:0;
  border:0;
  background:none;
  color:inherit;
  font:inherit;
  cursor:pointer;
}
#dock .icon{width:50px;height:50px;border-radius:16px;}
.dock-label{font-size:9px;letter-spacing:.4px;color:var(--ink-soft);white-space:nowrap;}

/* ---------------- 窄屏微调 ---------------- */
@media (max-width:430px){
  .page{padding-left:16px;padding-right:16px;}
  #desktop-main{grid-template-columns:156px 1fr;gap:10px;}
  .widget-anniv{padding:13px 11px 12px;border-radius:24px;}
  .anniv-count .num{font-size:44px;}
  .icon{width:48px;height:48px;border-radius:15px;}
  #dock{left:16px;right:16px;}
  #dock .icon{width:48px;height:48px;}
  .cap-main{font-size:10.5px;}
}



/* ---------- page2.css ---------- */

/* =========================================================
 * page2.css
 * 第二页（情绪页）：拍立得 / 头像气泡簇 / 音乐播放器 / 小图标
 * 说明：所有尺寸都按 400px 宽屏幕调过，保证一屏装下（不留纵向滚动）
 * =======================================================*/

.page-mood{
  position:relative;
  padding:8px 18px var(--dock-space);
}

/* 各区块不参与 flex 压缩，避免被挤扁 */
.polaroids,
.cluster,
.mood-bottom{flex:none;}

/* ---------------- 顶部装饰星 ---------------- */
.mood-star{position:absolute;line-height:1;user-select:none;pointer-events:none;}
.mood-star.hollow{left:14px;top:-4px;font-size:21px;color:#43474c;}
.mood-star.spark{right:16px;top:-4px;font-size:15px;color:#6b7076;}
.mood-star.solid{
  right:11px;top:152px;
  font-size:22px;color:#1a1b1d;
  transform:rotate(9deg);
  filter:drop-shadow(0 4px 8px rgba(28,32,36,.28));
  transition:transform .5s var(--ease);
}
.mood-star.solid:hover{transform:rotate(0deg) scale(1.1);}

/* ---------------- 拍立得 ---------------- */
.polaroids{
  position:relative;
  display:flex;
  justify-content:center;
  align-items:flex-start;
  margin:6px 0 0;
  padding:0 4px;
}

.polaroid{
  position:relative;
  width:88px;
  margin:0;
  padding:4px 4px 0;
  background:#ffffff;
  border-radius:2px;
  box-shadow:0 14px 26px -18px rgba(28,32,36,.75), 0 2px 6px rgba(28,32,36,.08);
  transition:transform .45s var(--ease), box-shadow .45s ease;
}
.polaroid img{
  display:block;
  width:100%;
  height:88px;
  object-fit:cover;
  filter:grayscale(100%) contrast(1.04);
  background:#dfe2e5;
}
.polaroid figcaption{
  height:17px;
  display:flex;
  align-items:center;
  justify-content:center;
  font-size:6.5px;
  letter-spacing:.4px;
  color:#5e636a;
  white-space:nowrap;
  overflow:hidden;
}
.pin{
  position:absolute;
  top:-3px;left:50%;
  width:5px;height:5px;
  border-radius:50%;
  background:#1a1b1d;
  transform:translateX(-50%);
  box-shadow:0 1px 3px rgba(0,0,0,.35);
}

/* 三张的倾斜角度（纯 CSS transform） */
.polaroid.p-left{transform:rotate(-8deg) translateY(6px);z-index:1;}
.polaroid.p-mid{transform:rotate(4deg) translateY(-5px);z-index:2;margin:0 -9px;}
.polaroid.p-right{transform:rotate(9deg) translateY(7px);z-index:1;}

.polaroid:hover{transform:rotate(0deg) translateY(-4px) scale(1.05);box-shadow:0 20px 32px -18px rgba(28,32,36,.85);z-index:3;}

/* ---------------- 头像 + 气泡簇 ---------------- */
.cluster{
  position:relative;
  height:192px;
  margin-top:10px;
}

.avatar-big{
  position:absolute;
  left:50%;top:44%;
  width:94px;height:94px;
  transform:translate(-50%,-50%);
  border-radius:50%;
  overflow:hidden;
  border:1px solid rgba(255,255,255,.9);
  box-shadow:0 20px 36px -22px rgba(28,32,36,.9), inset 0 1px 0 rgba(255,255,255,.9);
  background:#dfe2e5;
}
.avatar-big img{
  width:100%;height:100%;
  object-fit:cover;
  filter:grayscale(100%) contrast(1.05);
}

.bubble{
  position:absolute;
  padding:5px 10px;
  border-radius:999px;
  font-size:8.5px;
  letter-spacing:.2px;
  line-height:1.2;
  color:#26282b;
  white-space:nowrap;
  background:linear-gradient(135deg, rgba(255,255,255,.72), rgba(255,255,255,.3));
  border:1px solid rgba(255,255,255,.9);
  box-shadow:0 10px 20px -16px rgba(28,32,36,.9), inset 0 1px 0 rgba(255,255,255,.95);
  -webkit-backdrop-filter:blur(14px) saturate(125%);
  backdrop-filter:blur(14px) saturate(125%);
  transition:transform .4s var(--ease);
}
.bubble:hover{transform:translateY(-2px) scale(1.03);}

.b-tl{left:0;top:2%;}
.b-tr{right:0;top:0;}
.b-ml{left:-2px;top:47%;}
.b-mr{right:-2px;top:41%;}

.mini-tags{
  position:absolute;
  left:50%;
  top:calc(44% + 52px);
  transform:translateX(-50%);
  display:flex;
  flex-wrap:wrap;
  justify-content:center;
  gap:5px;
  width:max-content;
  max-width:100%;
}
.mini-tag{
  padding:4px 9px;
  border-radius:999px;
  font-size:7.5px;
  letter-spacing:.4px;
  color:#5e636a;
  white-space:nowrap;
  background:linear-gradient(135deg, rgba(255,255,255,.68), rgba(255,255,255,.26));
  border:1px solid rgba(255,255,255,.85);
  box-shadow:0 8px 16px -14px rgba(28,32,36,.9);
  -webkit-backdrop-filter:blur(12px) saturate(120%);
  backdrop-filter:blur(12px) saturate(120%);
}

/* ---------------- 播放器 + 2×2 小图标 ---------------- */
.mood-bottom{
  display:grid;
  grid-template-columns:1fr 104px;
  gap:9px;
  margin-top:4px;
}

.player{
  display:flex;
  flex-direction:column;
  gap:5px;
  padding:9px 11px 8px;
  border-radius:22px;
}
.player-top{
  font-size:7.5px;
  letter-spacing:1.4px;
  color:var(--ink-faint);
  text-align:right;
}
.player-main{display:flex;align-items:center;gap:8px;}
.cover{
  flex:none;
  width:32px;height:32px;
  border-radius:9px;
  overflow:hidden;
  border:1px solid rgba(255,255,255,.85);
  box-shadow:0 6px 12px -10px rgba(28,32,36,.9);
  background:#dfe2e5;
}
.cover img{width:100%;height:100%;object-fit:cover;filter:grayscale(100%);}
.meta{display:flex;flex-direction:column;gap:2px;min-width:0;}
.meta .song{
  font-size:10px;letter-spacing:.2px;color:#222427;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
}
.meta .artist{font-size:8px;letter-spacing:.4px;color:var(--ink-faint);}

.lyric{
  margin:0;
  font-size:7.2px;
  line-height:1.45;
  letter-spacing:.2px;
  color:var(--ink-faint);
}

/* 进度条：纯 CSS 绘制（42% / 01:26 of 03:24） */
.progress{display:flex;flex-direction:column;gap:4px;}
.bar-track{
  position:relative;
  height:2px;
  border-radius:2px;
  background:rgba(112,118,124,.26);
  cursor:pointer;
}
.bar-track .bar-fill{
  position:absolute;
  left:0;top:0;bottom:0;
  width:42%;
  border-radius:2px;
  background:#3b3e42;
}
.bar-knob{
  position:absolute;
  left:42%;top:50%;
  width:8px;height:8px;
  border-radius:50%;
  background:#fff;
  border:1px solid rgba(58,62,66,.45);
  transform:translate(-50%,-50%);
  box-shadow:0 2px 5px rgba(0,0,0,.25);
  transition:left .3s ease;
}
.bar-track:hover .bar-knob{box-shadow:0 0 0 4px rgba(60,64,68,.08);}
.times{display:flex;justify-content:space-between;font-size:7px;color:var(--ink-ghost);letter-spacing:.4px;}

.controls{
  display:flex;
  align-items:center;
  justify-content:space-between;
  padding-top:0;
}
.ctrl{
  display:grid;place-items:center;
  width:18px;height:18px;
  padding:0;border:0;background:none;
  color:#3c4045;
  cursor:pointer;
  transition:transform .3s var(--ease), color .3s ease;
}
.ctrl svg{width:12px;height:12px;display:block;}
.ctrl:hover{transform:scale(1.12);color:#1a1b1d;}
.ctrl-play{
  width:24px;height:24px;
  border-radius:50%;
  color:#fff;
  background:linear-gradient(150deg,#3b3e42,#1f2123);
  box-shadow:0 10px 18px -12px rgba(20,22,24,.95);
}
.ctrl-play svg{width:11px;height:11px;}

/* 播放时封面缓慢旋转 */
.player.is-playing .cover img{animation:disc-spin 12s linear infinite;}
@keyframes disc-spin{to{transform:rotate(360deg);}}

/* ---------------- 2×2 小图标 ---------------- */
.mini-apps{
  display:grid;
  grid-template-columns:repeat(2,1fr);
  gap:8px 6px;
  align-content:center;
}
.mini{
  display:flex;
  flex-direction:column;
  align-items:center;
  gap:4px;
  padding:0;border:0;background:none;
  color:inherit;font:inherit;cursor:pointer;
}
.mini .thumb{
  width:40px;height:40px;
  border-radius:11px;
  overflow:hidden;
  border:1px solid rgba(255,255,255,.9);
  box-shadow:0 8px 16px -12px rgba(28,32,36,.9), inset 0 1px 0 rgba(255,255,255,.9);
  background:#dfe2e5;
  transition:transform .35s var(--ease), box-shadow .35s ease;
}
.mini .thumb img{width:100%;height:100%;object-fit:cover;filter:grayscale(100%);display:block;}
.mini span{font-size:7px;letter-spacing:.3px;color:var(--ink-soft);}
.mini:hover .thumb{transform:translateY(-2px) scale(1.06);box-shadow:0 14px 22px -14px rgba(28,32,36,.95);}

/* ---------------- 窄屏 ---------------- */
@media (max-width:430px){
  .page-mood{padding-left:16px;padding-right:16px;}
  .polaroid{width:84px;}
  .polaroid img{height:78px;}
  .cluster{height:198px;}
  .avatar-big{width:98px;height:98px;}
  .mood-bottom{grid-template-columns:1fr 98px;}
  .mini .thumb{width:36px;height:36px;}
}






/* ---------- chat.css ---------- */

/* =========================================================
 * chat.css
 * 通用 App 外壳（头部/滚动区） + 聊天 / 论坛 / 设置 / 资料类页面
 * =======================================================*/

/* ---------------- App 外壳 ---------------- */
#app-view-container{
  z-index:5;
  padding:12px 16px 12px;
  background:linear-gradient(172deg, rgba(255,255,255,.88), rgba(255,255,255,.7) 60%, rgba(255,255,255,.82));
  -webkit-backdrop-filter:blur(24px) saturate(120%);
  backdrop-filter:blur(24px) saturate(120%);
  border-radius:34px 34px 0 0;
  box-shadow:0 -18px 40px -28px rgba(30,34,38,.8);
  opacity:0;
  visibility:hidden;
  transform:translateY(4%) scale(.985);
  transition:opacity .3s var(--ease), transform .3s var(--ease), visibility .3s;
  pointer-events:none;
}
#app-view-container.is-open{
  opacity:1;
  visibility:visible;
  transform:none;
  pointer-events:auto;
}

#app-view-header{
  flex:none;
  display:flex;
  align-items:center;
  gap:10px;
  padding:2px 2px 12px;
}
.app-title-wrap{display:flex;flex-direction:column;gap:2px;min-width:0;}
#app-view-title{font-size:14px;letter-spacing:.6px;line-height:1.1;}
#app-view-sub{font-size:9px;letter-spacing:.8px;color:var(--ink-faint);}
.app-actions{margin-left:auto;display:flex;align-items:center;gap:8px;}

#app-view-body{
  flex:1;
  min-height:0;
  overflow-y:auto;
  overflow-x:hidden;
  -webkit-overflow-scrolling:touch;
  padding:2px 2px 8px;
  scrollbar-width:none;
}
#app-view-body::-webkit-scrollbar{display:none;}

.app-page{display:flex;flex-direction:column;gap:10px;padding-bottom:4px;}

.section-title{
  margin:6px 4px 0;
  font-size:9px;letter-spacing:2px;text-transform:uppercase;color:var(--ink-faint);
}
.empty-hint{font-size:11px;color:var(--ink-faint);text-align:center;padding:26px 0;}
.tagline{font-size:9px;letter-spacing:.5px;color:var(--ink-faint);}

/* ---------------- 聊天：会话列表 ---------------- */
.thread{
  display:flex;
  align-items:center;
  gap:11px;
  width:100%;
  padding:10px 12px;
  border-radius:20px;
  border:1px solid rgba(255,255,255,.8);
  background:linear-gradient(150deg, rgba(255,255,255,.72), rgba(255,255,255,.36));
  box-shadow:0 10px 20px -16px rgba(38,42,46,.75), inset 0 1px 0 rgba(255,255,255,.9);
  color:inherit;
  font:inherit;
  text-align:left;
  cursor:pointer;
  transition:transform .3s var(--ease), box-shadow .3s ease;
}
.thread:hover{transform:translateY(-2px);box-shadow:0 16px 24px -16px rgba(38,42,46,.8);}
.thread .avatar{width:38px;height:38px;}
.thread-main{display:flex;flex-direction:column;gap:3px;flex:1;min-width:0;}
.thread-name{font-size:12px;letter-spacing:.3px;color:var(--ink);}
.thread-last{
  font-size:10px;color:var(--ink-faint);
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
}
.thread-time{font-size:9px;color:var(--ink-ghost);flex:none;}

/* ---------------- 聊天：会话页 ---------------- */
.chat-page{gap:8px;}
.chat-head{
  display:flex;align-items:center;gap:8px;
  padding:0 2px 4px;
}
.link-back{
  border:0;background:none;padding:0;
  font:inherit;font-size:10.5px;letter-spacing:.4px;
  color:var(--ink-soft);cursor:pointer;
}
.link-back:hover{color:var(--ink);}
.chat-title{font-size:11.5px;letter-spacing:.4px;}
.chat-tag{font-size:9px;color:var(--ink-faint);margin-left:auto;}

.chat-log{display:flex;flex-direction:column;gap:10px;padding:6px 2px 10px;}
.msg{
  max-width:78%;
  padding:9px 12px 7px;
  border-radius:16px;
  font-size:11.5px;
  line-height:1.55;
  letter-spacing:.2px;
  word-break:break-word;
}
.msg.them{
  align-self:flex-start;
  background:linear-gradient(150deg, rgba(255,255,255,.88), rgba(255,255,255,.55));
  border:1px solid rgba(255,255,255,.9);
  border-bottom-left-radius:6px;
  box-shadow:0 10px 20px -18px rgba(38,42,46,.9);
}
.msg.me{
  align-self:flex-end;
  background:linear-gradient(150deg,#3b3e42,#222427);
  color:#f4f5f6;
  border-bottom-right-radius:6px;
  box-shadow:0 12px 22px -16px rgba(18,20,22,.9);
}
.msg-time{display:block;margin-top:4px;font-size:8px;opacity:.55;text-align:right;}

.chat-input{
  display:flex;
  align-items:center;
  gap:8px;
  margin-top:auto;
  padding:6px 6px 6px 14px;
  border-radius:22px;
  border:1px solid rgba(255,255,255,.85);
  background:linear-gradient(150deg, rgba(255,255,255,.8), rgba(255,255,255,.42));
  box-shadow:var(--shadow-soft);
}
.chat-input input{
  flex:1;min-width:0;
  border:0;background:transparent;outline:none;
  font:inherit;font-size:11.5px;color:var(--ink);
  padding:6px 0;
}
.chat-input input::placeholder{color:var(--ink-ghost);}
.send-btn{
  flex:none;display:grid;place-items:center;
  width:32px;height:32px;padding:0;
  border:0;border-radius:50%;
  color:#fff;background:linear-gradient(150deg,#3b3e42,#1f2123);
  cursor:pointer;
  box-shadow:0 8px 16px -10px rgba(20,22,24,.9);
  transition:transform .3s var(--ease);
}
.send-btn:hover{transform:scale(1.07);}
.send-btn svg{width:16px;height:16px;}

/* ---------------- 论坛 ---------------- */
.post{
  padding:13px 14px;
  border-radius:22px;
}
.post-head{display:flex;align-items:center;gap:8px;}
.post-head .avatar{width:26px;height:26px;}
.post-author{font-size:10.5px;letter-spacing:.3px;}
.post-time{font-size:9px;color:var(--ink-ghost);margin-left:auto;}
.post-title{margin:9px 0 4px;font-size:12px;letter-spacing:.3px;line-height:1.4;}
.post-body{margin:0;font-size:10.5px;line-height:1.7;color:var(--ink-soft);}
.post-foot{display:flex;align-items:center;gap:14px;margin-top:10px;}
.like-btn{
  display:flex;align-items:center;gap:5px;
  padding:4px 10px;border-radius:99px;
  border:1px solid rgba(255,255,255,.85);
  background:rgba(255,255,255,.5);
  font:inherit;font-size:9.5px;color:var(--ink-soft);
  cursor:pointer;
  transition:transform .3s var(--ease), background .3s ease;
}
.like-btn:hover{transform:translateY(-1px);}
.like-btn.is-liked{background:rgba(255,255,255,.9);color:var(--ink);}
.like-btn svg{width:12px;height:12px;}
.composer{
  display:flex;flex-direction:column;gap:8px;
  padding:12px;
  border-radius:22px;
}
.composer textarea{
  width:100%;min-height:64px;resize:none;
  border:0;background:transparent;outline:none;
  font:inherit;font-size:11px;line-height:1.6;color:var(--ink);
}
.composer .row{display:flex;justify-content:flex-end;}
.primary-btn{
  padding:7px 16px;border-radius:99px;border:0;
  font:inherit;font-size:10.5px;letter-spacing:.4px;
  color:#fff;background:linear-gradient(150deg,#3b3e42,#1f2123);
  cursor:pointer;
  box-shadow:0 10px 18px -12px rgba(20,22,24,.9);
  transition:transform .3s var(--ease);
}
.primary-btn:hover{transform:translateY(-1px);}

/* ---------------- 设置 ---------------- */
.setting-list{padding:4px 14px;}
.setting-row{
  display:flex;align-items:center;gap:12px;
  padding:12px 0;
  border-bottom:1px solid rgba(150,156,162,.16);
}
.setting-row:last-child{border-bottom:0;}
.setting-text{display:flex;flex-direction:column;gap:3px;flex:1;min-width:0;}
.setting-name{font-size:11.5px;letter-spacing:.3px;}
.setting-desc{font-size:9.5px;color:var(--ink-faint);line-height:1.5;}
.switch{
  flex:none;
  position:relative;
  width:38px;height:22px;padding:0;
  border-radius:99px;
  border:1px solid rgba(255,255,255,.75);
  background:rgba(126,132,138,.3);
  cursor:pointer;
  transition:background .3s ease;
}
.switch::after{
  content:"";
  position:absolute;top:2px;left:2px;
  width:16px;height:16px;border-radius:50%;
  background:#fff;
  box-shadow:0 2px 6px rgba(0,0,0,.22);
  transition:transform .3s var(--ease);
}
.switch.on{background:linear-gradient(150deg,#3b3e42,#1f2123);}
.switch.on::after{transform:translateX(16px);}

.danger-btn{
  width:100%;
  padding:12px;
  border-radius:18px;
  border:1px dashed rgba(120,126,132,.45);
  background:rgba(255,255,255,.4);
  font:inherit;font-size:11px;letter-spacing:.4px;color:#4a4e53;
  cursor:pointer;
  transition:background .3s ease, transform .3s var(--ease);
}
.danger-btn:hover{background:rgba(255,255,255,.7);}
.about-card{padding:14px;display:flex;flex-direction:column;gap:6px;}
.about-card p{margin:0;font-size:10px;line-height:1.7;color:var(--ink-soft);}

/* ---------------- 资料类页面（世界书 / 日记 / 剧场 / MCP / 音乐 / 小家 / 相册） ---------------- */
.entry{padding:13px 14px;}
.entry h3{margin:0 0 5px;font-size:11.5px;letter-spacing:.3px;font-weight:500;}
.entry p{margin:0 0 7px;font-size:10.5px;line-height:1.7;color:var(--ink-soft);}

.diary-item{padding:13px 14px;}
.diary-date{font-size:9px;letter-spacing:1.2px;color:var(--ink-faint);}
.diary-item h3{margin:6px 0 5px;font-size:11.5px;font-weight:500;letter-spacing:.3px;}
.diary-item p{margin:0;font-size:10.5px;line-height:1.75;color:var(--ink-soft);}

.poster-row{display:flex;gap:10px;overflow-x:auto;padding:2px 2px 6px;scrollbar-width:none;}
.poster-row::-webkit-scrollbar{display:none;}
.poster{
  flex:none;width:112px;
  border-radius:18px;overflow:hidden;
  border:1px solid rgba(255,255,255,.8);
  box-shadow:var(--shadow-soft);
  background:linear-gradient(150deg, rgba(255,255,255,.6), rgba(255,255,255,.25));
  cursor:pointer;
  transition:transform .35s var(--ease);
}
.poster:hover{transform:translateY(-3px);}
.poster-cover{
  height:132px;
  display:grid;place-items:center;
  font-size:22px;
  color:#4c5156;
  background:linear-gradient(150deg,#e9ebee,#cdd1d6);
}
.poster:nth-child(2) .poster-cover{background:linear-gradient(150deg,#dfe2e6,#b9bec4);}
.poster:nth-child(3) .poster-cover{background:linear-gradient(150deg,#eef0f2,#d3d7db);}
.poster:nth-child(4) .poster-cover{background:linear-gradient(150deg,#e4e7ea,#c3c8cd);}
.poster-meta{padding:8px 9px 9px;}
.poster-meta span{display:block;font-size:10px;letter-spacing:.3px;}
.poster-meta em{font-size:8.5px;font-style:normal;color:var(--ink-faint);}

.server-row{
  display:flex;align-items:center;gap:10px;
  padding:12px 14px;
}
.dot{width:6px;height:6px;border-radius:50%;background:#8f959b;flex:none;box-shadow:0 0 0 3px rgba(143,149,155,.16);}
.dot.on{background:#4a4f54;box-shadow:0 0 0 3px rgba(74,79,84,.14);}
.server-main{flex:1;min-width:0;}
.server-name{display:block;font-size:11.5px;letter-spacing:.3px;}
.server-desc{display:block;font-size:9.5px;color:var(--ink-faint);margin-top:2px;}

.now-playing{padding:16px 14px;display:flex;align-items:center;gap:12px;}
.disc{
  width:66px;height:66px;border-radius:50%;
  background:conic-gradient(from 0deg,#cfd3d7,#9ba1a7,#e6e8ea,#b3b9bf,#cfd3d7);
  box-shadow:inset 0 0 0 12px rgba(255,255,255,.55), 0 10px 20px -14px rgba(38,42,46,.8);
  flex:none;
}
.np-main{flex:1;min-width:0;}
.np-main h3{margin:0 0 3px;font-size:12px;font-weight:500;letter-spacing:.3px;}
.np-main p{margin:0;font-size:9.5px;color:var(--ink-faint);}
.track{display:flex;align-items:center;gap:8px;margin-top:9px;font-size:8px;color:var(--ink-ghost);}
.bar{flex:1;height:2px;border-radius:2px;background:rgba(120,126,132,.22);overflow:hidden;}
.bar i{display:block;height:100%;width:46%;background:#4a4f54;}

.track-row{
  display:flex;align-items:center;gap:10px;
  padding:11px 12px;border-radius:16px;
  font-size:10.5px;color:var(--ink-soft);
}
.track-row .idx{width:14px;font-size:9px;color:var(--ink-ghost);}
.track-row .name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}

.stat-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:10px;}
.stat-card{padding:14px 12px;border-radius:20px;display:flex;flex-direction:column;gap:4px;}
.stat-card b{font-size:20px;font-weight:300;letter-spacing:-.5px;font-variant-numeric:tabular-nums;}
.stat-card span{font-size:9px;letter-spacing:.6px;color:var(--ink-faint);}

.photo-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;}
.photo{
  position:relative;
  aspect-ratio:1;
  border-radius:14px;
  display:grid;place-items:center;
  font-size:16px;
  color:rgba(60,64,68,.55);
  border:1px solid rgba(255,255,255,.75);
  box-shadow:0 8px 16px -14px rgba(38,42,46,.8);
  cursor:pointer;
  transition:transform .35s var(--ease), filter .35s ease;
}
.photo:hover{transform:translateY(-2px) scale(1.03);filter:brightness(1.05);}
```

## js/main.js

```javascript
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
  desktopApps: ['diary', 'theater', 'bridge', 'music', 'nest', 'beautify'],

  /* ---------- 桌面第二排（四列小图标） ---------- */
  desktopApps2: ['calendar', 'weather', 'market', 'device'],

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
  const settings = Object.assign(
    { hour12: true, showNotices: true, opaque: false },
    store.get('settings', {})
  );
  function saveSettings() { store.set('settings', settings); }

  function applySettings() {
    document.body.classList.toggle('is-opaque', !!settings.opaque);
    const ampm = $('#ampm');
    if (ampm) ampm.style.display = settings.hour12 ? '' : 'none';
    renderClock();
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
  }

  /* ---------------- 应用注册表 ---------------- */
  const registry = new Map();
  const state = { currentApp: null };

  const Miya = {
    version: '1.0.0',
    store,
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

    openApp(id) {
      const next = '#/app/' + id;
      if (location.hash === next) mountApp(id, '');
      else location.hash = next;
    },
    closeApp() {
      if (location.hash && location.hash !== '#/') location.hash = '#/';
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
  function widgetHTML() {
    const w = CFG.widget || {};
    const note = esc(w.note || '').split('\\n').join('<br>').split('\n').join('<br>');
    return [
      '<article class="glass-card widget-anniv">',
      '  <div class="anniv-top">',
      '    <span class="avatar avatar-a"></span>',
      '    <div class="wave">',
      '      <span class="since">' + esc(w.since || '') + '</span>',
      '      <svg viewBox="0 0 80 20" preserveAspectRatio="none" aria-hidden="true">',
      '        <path d="M1 10 H30 l3 -7 l4.5 14 l4 -11 l3 4 H79" fill="none" stroke="#9aa0a6" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>',
      '        <circle cx="1" cy="10" r="1.4" fill="#b9bec3"/>',
      '        <circle cx="79" cy="10" r="1.4" fill="#b9bec3"/>',
      '      </svg>',
      '    </div>',
      '    <span class="avatar avatar-b"></span>',
      '  </div>',
      '  <div class="anniv-count">',
      '    <span class="num" data-days>0</span>',
      '    <span class="unit">Days<br>Together</span>',
      '  </div>',
      '  <p class="anniv-note">' + note + '</p>',
      '</article>'
    ].join('');
  }

  function iconHTML(app) {
    return ICONS[app.icon || app.id] || ICONS.app;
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
    return (CFG.notices || []).map((n) => {
      const right = n.side === 'right';
      return [
        '<div class="capsule' + (right ? ' flip' : '') + '" data-app="' + esc(n.app || 'chat') + '" role="button" tabindex="0">',
        '  <span class="avatar avatar-' + esc(n.avatar || 'a') + '"></span>',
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
    const target = Number((CFG.widget && CFG.widget.days) || 0);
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
      const trigger = e.target.closest('[data-app]');
      if (trigger) {
        e.preventDefault();
        Miya.openApp(trigger.dataset.app);
      }
    });

    /* 键盘可访问 */
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && document.activeElement && document.activeElement.dataset && document.activeElement.dataset.app) {
        Miya.openApp(document.activeElement.dataset.app);
      }
      if (e.key === 'Escape' && state.currentApp) Miya.closeApp();
    });

    const back = $('#app-back');
    if (back) back.addEventListener('click', () => Miya.closeApp());

    window.addEventListener('hashchange', route);
  }

  /* ---------------- 启动 ---------------- */
  function boot() {
    applySettings();
    renderDesktop();
    bindEvents();
    setInterval(renderClock, 10000);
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
  const THEMES = [
    { name: '窗纱灰', desc: '默认 · 半透白玻璃', on: true },
    { name: '月白', desc: '更亮、更干净', on: false },
    { name: '墨黑', desc: '夜间低亮', on: false }
  ];
  Miya.register({
    id: 'beautify',
    name: '美化',
    icon: 'beautify',
    subtitle: '外观与主题',
    render(host) {
      host.innerHTML = html([
        '<p class="section-title">主题</p>',
        THEMES.map((t) => html([
          '<div class="glass-card server-row">',
          '  <span class="dot' + (t.on ? ' on' : '') + '"></span>',
          '  <span class="server-main"><span class="server-name">' + Miya.esc(t.name) + '</span><span class="server-desc">' + Miya.esc(t.desc) + '</span></span>',
          '  <span class="tagline">' + (t.on ? '使用中' : '切换') + '</span>',
          '</div>'
        ])).join(''),
        '<p class="section-title">细节</p>',
        '<div class="glass-card entry">',
        '  <h3>玻璃质感</h3>',
        '  <p>背景模糊 20px · 饱和度 135% · 顶部高光 1px</p>',
        '  <span class="tagline">改 css/base.css 的 --edge 变量即可全局生效</span>',
        '</div>'
      ]);
    }
  });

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
  Miya.register({
    id: 'weather',
    name: '天气',
    icon: 'weather',
    subtitle: '西安 · 晴',
    render(host) {
      const DAYS = [
        { d: '今天', t: '4° / -2°', s: '晴' },
        { d: '明天', t: '6° / 0°', s: '多云' },
        { d: '周五', t: '3° / -1°', s: '小雨' }
      ];
      host.innerHTML = html([
        '<div class="glass-card" style="padding:20px 16px;text-align:center">',
        '  <p style="margin:0;font-size:9px;letter-spacing:1.4px;color:#8b9096">XI\'AN</p>',
        '  <p style="margin:6px 0 0;font-size:46px;font-weight:300;letter-spacing:-2px;line-height:1">4°</p>',
        '  <p style="margin:8px 0 0;font-size:10px;letter-spacing:.6px;color:#5e636a">晴 · 体感 1° · 风 3 级</p>',
        '</div>',
        '<p class="section-title">未来三天</p>',
        DAYS.map((x) => html([
          '<div class="glass-card server-row">',
          '  <span class="server-main"><span class="server-name">' + x.d + '</span><span class="server-desc">' + x.s + '</span></span>',
          '  <span class="tagline">' + x.t + '</span>',
          '</div>'
        ])).join('')
      ]);
    }
  });

  /* ============ 应用市场 ============ */
  const MARKET = [
    { name: '白噪音', desc: '雨声 / 风扇 / 夜车', tag: '获取' },
    { name: '手帐', desc: '胶带与贴纸', tag: '获取' },
    { name: '便签', desc: '贴在桌面上的小纸片', tag: '已安装' }
  ];
  Miya.register({
    id: 'market',
    name: '应用市场',
    icon: 'market',
    subtitle: '给这个小手机加点东西',
    render(host) {
      host.innerHTML = html([
        '<p class="section-title">推荐</p>',
        MARKET.map((m) => html([
          '<div class="glass-card server-row">',
          '  <span class="server-main"><span class="server-name">' + Miya.esc(m.name) + '</span><span class="server-desc">' + Miya.esc(m.desc) + '</span></span>',
          '  <span class="tagline">' + Miya.esc(m.tag) + '</span>',
          '</div>'
        ])).join(''),
        '<p class="empty-hint">示例商店页，接入真实安装逻辑时改 MARKET 数据</p>'
      ]);
    }
  });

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
```

## js/chat.js

```javascript
/* =========================================================
 * js/chat.js
 * 聊天 + 论坛
 * ---------------------------------------------------------
 * 重要：前端不保存任何 API Key，也不直接请求任何 AI 服务商。
 * 所有 AI 请求都发到 Netlify Function：/.netlify/functions/chat
 * 真正的模型调用写在 netlify/functions/chat.js（服务端，用环境变量存 key）
 * =======================================================*/
(function () {
  'use strict';

  /* ============ 1. 后端入口（唯一一处对接 AI 的地方） ============ */
  const AI_ENDPOINT = '/.netlify/functions/chat';

  /**
   * 发送对话给 Netlify Function
   * @param {Array<{role:'user'|'assistant', content:string}>} messages
   * @returns {Promise<string>} 回复文本
   */
  async function askAI(messages) {
    try {
      const res = await fetch(AI_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: messages })
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      return (data && data.reply) || '（后端返回了空回复）';
    } catch (err) {
      /* 本地直接双击 index.html、或函数还没部署时会走这里，保证界面不卡死 */
      console.warn('[chat] Netlify Function 不可用：', err);
      return '（本地模式）后端还没连上，先回你一句：我在呢。';
    }
  }

  /* ============ 2. 聊天 ============ */
  const CHAT_KEY = 'chat.threads';

  const SEED = [
    {
      id: 'mira',
      name: 'Mira',
      tag: '一起看星星的人',
      tone: 'b',
      time: '21:04',
      messages: [
        { from: 'them', text: '今天也把窗纱拉开了吗', t: '20:58' },
        { from: 'me', text: '嗯，外面在下很小的雨', t: '21:00' },
        { from: 'them', text: '那正好，世界只剩下声音了 ✧', t: '21:04' }
      ]
    },
    {
      id: 'jun',
      name: '小珺',
      tag: '剧场的常驻观众',
      tone: 'a',
      time: '18:20',
      messages: [
        { from: 'them', text: '新的一集我看了三遍', t: '18:12' },
        { from: 'me', text: '第三遍是不是在看窗外的光', t: '18:16' },
        { from: 'them', text: '被你发现了 ㅇㅈㅇ', t: '18:20' }
      ]
    },
    {
      id: 'assistant',
      name: '小手机',
      tag: '需要后端中转的 AI',
      tone: 'b',
      time: '12:02',
      messages: [
        { from: 'them', text: '我住在 Netlify Function 里，部署好就能回你了。', t: '12:02' }
      ]
    }
  ];

  const loadThreads = () => Miya.store.get(CHAT_KEY, SEED);
  const saveThreads = (list) => Miya.store.set(CHAT_KEY, list);
  const lastText = (t) => (t.messages.length ? t.messages[t.messages.length - 1].text : '还没有消息');
  const nowText = () => Miya.hhmm(new Date());

  /* 会话列表 */
  function listView(host) {
    const threads = loadThreads();
    host.innerHTML = [
      '<p class="section-title">消息</p>',
      threads.map((t) => [
        '<button class="thread" type="button" data-thread="' + Miya.esc(t.id) + '">',
        '  <span class="avatar avatar-' + Miya.esc(t.tone || 'a') + '"></span>',
        '  <span class="thread-main">',
        '    <span class="thread-name">' + Miya.esc(t.name) + '</span>',
        '    <span class="thread-last">' + Miya.esc(lastText(t)) + '</span>',
        '  </span>',
        '  <span class="thread-time">' + Miya.esc(t.time || '') + '</span>',
        '</button>'
      ].join('')).join('')
    ].join('');

    Miya.$$('[data-thread]', host).forEach((btn) => {
      btn.addEventListener('click', () => threadView(host, btn.dataset.thread));
    });
  }

  /* 会话页 */
  function threadView(host, id) {
    const threads = loadThreads();
    const thread = threads.find((t) => t.id === id);
    if (!thread) { listView(host); return; }

    host.innerHTML = [
      '<div class="app-page chat-page">',
      '  <div class="chat-head">',
      '    <button class="link-back" type="button" data-back>‹ 消息</button>',
      '    <span class="chat-title">' + Miya.esc(thread.name) + '</span>',
      '    <span class="chat-tag">' + Miya.esc(thread.tag || '') + '</span>',
      '  </div>',
      '  <div class="chat-log">',
      thread.messages.map((m) => [
        '    <div class="msg ' + (m.from === 'me' ? 'me' : 'them') + '">',
        Miya.esc(m.text),
        '<span class="msg-time">' + Miya.esc(m.t || '') + '</span>',
        '</div>'
      ].join('')).join(''),
      '  </div>',
      '  <form class="chat-input" data-form>',
      '    <input type="text" name="text" placeholder="说点什么…" autocomplete="off" maxlength="200">',
      '    <button class="send-btn" type="submit" aria-label="发送">' + (Miya.ICONS.send || '') + '</button>',
      '  </form>',
      '</div>'
    ].join('');

    host.querySelector('[data-back]').addEventListener('click', () => listView(host));

    /* 把本地消息整理成 { role, content } 给后端 */
    function toApiMessages(list) {
      return list.slice(-12).map((m) => ({
        role: m.from === 'me' ? 'user' : 'assistant',
        content: m.text
      }));
    }

    let sending = false;

    const form = host.querySelector('[data-form]');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (sending) return;

      const input = form.querySelector('input');
      const text = input.value.trim();
      if (!text) return;

      const time = nowText();
      thread.messages.push({ from: 'me', text: text, t: time });
      thread.time = time;
      saveThreads(threads);
      threadView(host, id);
      scrollBottom();

      /* 说话中 */
      const log = host.querySelector('.chat-log');
      if (log) {
        const tip = document.createElement('div');
        tip.className = 'msg them is-typing';
        tip.textContent = '对方正在输入…';
        log.appendChild(tip);
        scrollBottom();
      }

      sending = true;
      const reply = await askAI(toApiMessages(loadThreads().find((t) => t.id === id).messages));
      sending = false;

      if (!document.body.contains(host)) return;

      const fresh = loadThreads();
      const target = fresh.find((t) => t.id === id);
      if (!target) return;
      target.messages.push({ from: 'them', text: reply, t: nowText() });
      target.time = nowText();
      saveThreads(fresh);

      if (Miya.state.currentApp === 'chat') {
        threadView(host, id);
        scrollBottom();
      }
    });

    scrollBottom();
  }

  function scrollBottom() {
    const body = Miya.$('#app-view-body');
    if (body) body.scrollTop = body.scrollHeight;
  }

  Miya.register({
    id: 'chat',
    name: '聊天',
    icon: 'chat',
    subtitle: '消息与对话',
    render(host) { listView(host); }
  });

  /* ============ 3. 论坛 ============ */
  const POST_KEY = 'forum.posts';

  const POSTS = [
    {
      id: 'p1', author: '阿眠', time: '今天 09:12', tone: 'b',
      title: '把桌面删到只剩两块',
      body: '删掉了所有通知，只留两个胶囊。屏幕一下就安静了，像把房间的灯关掉一半。',
      likes: 12, liked: false
    },
    {
      id: 'p2', author: '小珺', time: '昨天 23:40', tone: 'a',
      title: '纪念日那个折线好像心电图',
      body: '两台手机并排放着，中间那条线连着，看着就觉得很安心。',
      likes: 27, liked: false
    },
    {
      id: 'p3', author: 'Mira', time: '昨天 20:05', tone: 'b',
      title: '夜间模式的灰要更冷一点',
      body: '试了三版，最后发现 #1a1b1d 这种带一点蓝的深灰最舒服。',
      likes: 8, liked: false
    }
  ];

  const loadPosts = () => Miya.store.get(POST_KEY, POSTS);
  const savePosts = (list) => Miya.store.set(POST_KEY, list);

  function postHTML(p) {
    return [
      '<article class="glass-card post" data-post="' + Miya.esc(p.id) + '">',
      '  <div class="post-head">',
      '    <span class="avatar avatar-' + Miya.esc(p.tone || 'a') + '"></span>',
      '    <span class="post-author">' + Miya.esc(p.author) + '</span>',
      '    <span class="post-time">' + Miya.esc(p.time) + '</span>',
      '  </div>',
      '  <h3 class="post-title">' + Miya.esc(p.title) + '</h3>',
      '  <p class="post-body">' + Miya.esc(p.body) + '</p>',
      '  <div class="post-foot">',
      '    <button class="like-btn' + (p.liked ? ' is-liked' : '') + '" type="button" data-like="' + Miya.esc(p.id) + '">',
      (Miya.ICONS.heart || ''),
      '      <span>' + p.likes + '</span>',
      '    </button>',
      '  </div>',
      '</article>'
    ].join('');
  }

  function forumView(host) {
    const posts = loadPosts();
    host.innerHTML = [
      '<p class="section-title">广场</p>',
      posts.map(postHTML).join(''),
      '<form class="glass-card composer" data-composer>',
      '  <textarea name="body" placeholder="写点什么，让大家看看…" maxlength="200"></textarea>',
      '  <div class="row"><button class="primary-btn" type="submit">发布</button></div>',
      '</form>'
    ].join('');

    Miya.$$('[data-like]', host).forEach((btn) => {
      btn.addEventListener('click', () => {
        const list = loadPosts();
        const target = list.find((p) => p.id === btn.dataset.like);
        if (!target) return;
        target.liked = !target.liked;
        target.likes += target.liked ? 1 : -1;
        savePosts(list);
        btn.classList.toggle('is-liked', target.liked);
        btn.querySelector('span').textContent = target.likes;
      });
    });

    const form = host.querySelector('[data-composer]');
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const area = form.querySelector('textarea');
      const text = area.value.trim();
      if (!text) { Miya.toast('先写点内容吧'); return; }

      const list = loadPosts();
      list.unshift({
        id: 'p' + Date.now(),
        author: '我',
        time: '刚刚',
        tone: 'b',
        title: text.length > 18 ? text.slice(0, 18) + '…' : text,
        body: text,
        likes: 0,
        liked: false
      });
      savePosts(list);
      Miya.toast('已发布');
      forumView(host);
    });
  }

  Miya.register({
    id: 'forum',
    name: '论坛',
    icon: 'forum',
    subtitle: '大家的碎片',
    render(host) { forumView(host); }
  });

  /* 方便控制台手动测试链路：Miya.askAI([{role:'user',content:'hi'}]) */
  Miya.askAI = askAI;
})();
```

## js/settings.js

```javascript
/* =========================================================
 * js/modules/settings.js
 * 设置：外观开关（实时生效）/ 时制 / 数据清理 / 关于
 * =======================================================*/
(function () {
  'use strict';

  function rowHTML(key, name, desc, on) {
    return [
      '<div class="setting-row">',
      '  <div class="setting-text">',
      '    <span class="setting-name">' + Miya.esc(name) + '</span>',
      '    <span class="setting-desc">' + Miya.esc(desc) + '</span>',
      '  </div>',
      '  <button class="switch' + (on ? ' on' : '') + '" type="button" role="switch" aria-checked="' + !!on + '" data-toggle="' + key + '"></button>',
      '</div>'
    ].join('');
  }

  function render(host) {
    const s = Miya.settings;

    host.innerHTML = [
      '<p class="section-title">外观</p>',
      '<div class="glass-card setting-list">',
      rowHTML('hour12', '12 小时制', '关闭后使用 24 小时制时钟', s.hour12),
      rowHTML('showNotices', '显示消息胶囊', '桌面底部的两条通知', s.showNotices),
      rowHTML('opaque', '降低透明度', '关闭毛玻璃，减少渲染开销', s.opaque),
      '</div>',

      '<p class="section-title">数据</p>',
      '<button class="danger-btn" type="button" data-clear="chat">清空聊天记录</button>',
      '<button class="danger-btn" type="button" data-clear="forum">清空论坛帖子</button>',
      '<button class="danger-btn" type="button" data-clear="all">重置全部本地数据</button>',

      '<p class="section-title">关于</p>',
      '<div class="glass-card about-card">',
      '  <p>Miya 小手机 v' + Miya.version + '</p>',
      '  <p>纯前端单页应用，所有数据保存在浏览器 localStorage，不上传服务器。</p>',
      '  <p>新增应用：写一个 js/modules/xxx.js，调用 Miya.register()，再到 config.js 里加上 id。</p>',
      '</div>'
    ].join('');

    /* 开关 */
    Miya.$$('[data-toggle]', host).forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.toggle;
        Miya.settings[key] = !Miya.settings[key];
        btn.classList.toggle('on', Miya.settings[key]);
        btn.setAttribute('aria-checked', String(!!Miya.settings[key]));
        Miya.saveSettings();
        Miya.applySettings();
        Miya.refreshDesktop();
      });
    });

    /* 清理 */
    Miya.$$('[data-clear]', host).forEach((btn) => {
      btn.addEventListener('click', () => {
        const type = btn.dataset.clear;
        const label = { chat: '聊天记录', forum: '论坛帖子', all: '全部本地数据' }[type];
        if (!window.confirm('确定要清空' + label + '吗？此操作不可撤销。')) return;

        if (type === 'all') Miya.store.clearAll();
        else Miya.store.del(type === 'chat' ? 'chat.threads' : 'forum.posts');

        Miya.toast('已清空' + label);
        render(host);
      });
    });
  }

  Miya.register({
    id: 'settings',
    name: '设置',
    icon: 'settings',
    subtitle: '外观与数据',
    render(host) { render(host); }
  });
})();
```

## js/worldbook.js

```javascript
/* =========================================================
 * js/worldbook.js
 * 世界书：设定词条。纯本地数据，不涉及 AI 调用。
 * 需要「AI 根据词条生成设定」时，走和聊天同一个后端：
 *   fetch('/.netlify/functions/chat', { method:'POST', body: JSON.stringify({ messages }) })
 * =======================================================*/
(function () {
  'use strict';

  const WORLD = [
    { title: '雨天的房间', keys: ['雨', '窗', '毛玻璃'], desc: '房间朝西，下午四点以后光线会变得很软。窗纱一直拉着，只把风放进来。' },
    { title: '我们的时区', keys: ['时差', '凌晨'], desc: '你那边比这里早两个小时，所以「晚安」总是我先说，最后一句却是你。' },
    { title: '星星的名字', keys: ['约定', '一万颗'], desc: '没有人真的数过一万颗，但那天我们都假装数完了。' }
  ];

  Miya.register({
    id: 'worldbook',
    name: '世界书',
    icon: 'worldbook',
    subtitle: '设定与词条',
    render(host) {
      host.innerHTML = [
        '<p class="section-title">词条</p>',
        WORLD.map((w) => [
          '<article class="glass-card entry">',
          '  <h3>' + Miya.esc(w.title) + '</h3>',
          '  <p>' + Miya.esc(w.desc) + '</p>',
          '  <span class="tagline">' + Miya.esc(w.keys.join(' · ')) + '</span>',
          '</article>'
        ].join('')).join('')
      ].join('');
    }
  });
})();
```

## netlify/functions/chat.js

```javascript
/**
 * netlify/functions/chat.js
 * ---------------------------------------------------------
 * 占位版 AI 中转：不调任何外部接口，直接回一句模拟回复，
 * 用来先验证「前端 → Function → 前端」这条链路是否通。
 *
 * 部署后验证：
 *   curl -X POST https://<你的站点>/.netlify/functions/chat \
 *     -H "Content-Type: application/json" \
 *     -d '{"messages":[{"role":"user","content":"hi"}]}'
 *
 * 接真实模型时：
 *   1. Netlify 面板 → Site settings → Environment variables
 *      添加例如 AI_API_KEY（前端永远拿不到它）
 *   2. 把下面「真实调用」注释块打开，换成你的服务商地址
 *   3. 前端一行都不用改
 */

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

function json(statusCode, payload) {
  return {
    statusCode: statusCode,
    headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, CORS),
    body: JSON.stringify(payload)
  };
}

exports.handler = async (event) => {
  /* 预检 */
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: CORS, body: '' };
  }
  if (event.httpMethod !== 'POST') {
    return json(405, { error: 'method_not_allowed', message: '只接受 POST' });
  }

  /* 解析入参 */
  let messages = [];
  try {
    const body = JSON.parse(event.body || '{}');
    messages = Array.isArray(body.messages) ? body.messages : [];
  } catch (err) {
    return json(400, { error: 'bad_json', message: '请求体不是合法 JSON' });
  }

  if (!messages.length) {
    return json(400, { error: 'no_messages', message: 'messages 不能为空' });
  }

  /* ---------- 真实调用（默认关闭，占位阶段返回模拟回复） ---------- */
  // const AI_BASE = process.env.AI_BASE_URL || 'https://api.example.com/v1/chat/completions';
  // const AI_KEY  = process.env.AI_API_KEY;          // 只存在于服务端环境变量
  // const r = await fetch(AI_BASE, {
  //   method: 'POST',
  //   headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + AI_KEY },
  //   body: JSON.stringify({ model: process.env.AI_MODEL || 'your-model', messages })
  // });
  // const data = await r.json();
  // return json(200, { reply: data.choices[0].message.content });

  /* ---------- 占位回复 ---------- */
  const lastUser = messages.slice().reverse().find((m) => m.role === 'user');
  const echo = lastUser && lastUser.content ? String(lastUser.content).slice(0, 40) : '';

  return json(200, {
    reply: '这是来自 Netlify Function 的测试回复',
    echo: echo ? '收到了你的「' + echo + '」' : '',
    count: messages.length,
    mode: 'mock',
    time: new Date().toISOString()
  });
};
```

## netlify.toml

```toml
# netlify.toml
# ---------------------------------------------------------
# 静态站点 + Functions 的部署配置
# publish = "."            → 仓库根目录就是站点根目录（index.html 在哪就填哪）
# functions = "netlify/functions" → 该目录下每个 .js 自动变成一个接口
#                                  chat.js → /.netlify/functions/chat
# ---------------------------------------------------------

[build]
  publish = "."
  functions = "netlify/functions"

# Functions 运行时：需要 node 18+（fetch / 现代语法）
[functions]
  node_bundler = "esbuild"

[build.environment]
  NODE_VERSION = "20"

# SPA 重定向：除已有的静态文件和函数外，其余路径都回落到 index.html
# 注意：Netlify 的函数路由优先于 redirect，所以 /.netlify/functions/* 不会被这条吃掉
[[redirects]]
  from = "/*"
  to = "/index.html"
  status = 200

# 本地开发：netlify dev 会把函数挂到 http://localhost:8888/.netlify/functions/*
[dev]
  framework = "#static"
  targetPort = 8888
  port = 8888
  autoLaunch = false
```

## manifest.json

```json
{
  "name": "我的 AI 小手机",
  "short_name": "小手机",
  "description": "一个跑在浏览器里的迷你手机桌面：桌面、聊天、日记、剧场与设置。",
  "lang": "zh-CN",
  "start_url": "./index.html",
  "scope": "./",
  "display": "standalone",
  "orientation": "portrait",
  "background_color": "#e7e9eb",
  "theme_color": "#e7e9eb",
  "icons": [
    {
      "src": "assets/icon.svg",
      "sizes": "any",
      "type": "image/svg+xml",
      "purpose": "any"
    }
  ]
}
```

## README.md

```markdown
# 我的 AI 小手机 · GitHub + Netlify 版

黑白毛玻璃风格的「AI 小手机」单页应用：两页桌面（主页 / 情绪页）、可插拔小应用、
聊天走 Netlify Function 中转（前端不含任何 API Key）。

## 目录结构

```
ai-phone-netlify/
├── index.html                  # 只保留骨架：外壳 / 两页 / Dock / App 容器
├── css/
│   └── style.css               # 全部样式（变量 → 桌面 → 第二页 → 应用外壳）
├── js/
│   ├── main.js                 # ICONS + APP_CONFIG + 内核(桌面/路由) + 分页 + 内置小应用
│   ├── chat.js                 # 聊天 + 论坛（唯一对接 AI 的地方）
│   ├── settings.js             # 设置页
│   └── worldbook.js            # 世界书
├── netlify/
│   └── functions/
│       └── chat.js             # 占位版 AI 中转，返回模拟回复
├── netlify.toml                # 构建 + 函数 + SPA 重定向
├── manifest.json               # PWA 清单（可删）
└── assets/
    └── icon.svg                # PWA 图标（可删）
```

## 本地预览

```bash
# 只跑静态部分（双击 index.html 也行，但函数会走降级回复）
python3 -m http.server 8000

# 跑「静态 + 函数」，推荐
npm i -g netlify-cli
netlify dev          # http://localhost:8888
```

`netlify dev` 下聊天会真的请求 `/.netlify/functions/chat`，收到
`这是来自 Netlify Function 的测试回复`；直接双击 html 时函数不存在，会自动走前端降级文案。

## 部署

1. 推到 GitHub：

```bash
git init
git add .
git commit -m "init: ai phone with netlify functions"
git branch -M main
git remote add origin git@github.com:<你的账号>/<仓库名>.git
git push -u origin main
```

2. Netlify → Add new site → Import an existing project → 选这个仓库。
   Publish directory 填 `.`，Functions directory 填 `netlify/functions`（`netlify.toml` 已写好，通常无需手填）。

3. 验证链路（返回 JSON 里有 `"mode":"mock"` 即成功）：

```bash
curl -X POST https://<你的站点>/.netlify/functions/chat \
  -H "Content-Type: application/json" \
  -d '{"messages":[{"role":"user","content":"hi"}]}'
```

## 接真实模型（后续）

1. Netlify → Site configuration → Environment variables 添加：
   - `AI_API_KEY`（模型 key，只存在服务端）
   - `AI_BASE_URL`、`AI_MODEL`（可选）
2. 打开 `netlify/functions/chat.js` 里「真实调用」注释块，换成你的服务商地址。
3. 前端不用改：`js/chat.js` 只认 `{ reply: "..." }` 这个返回结构。

> 永远不要把 key 写进 `js/` 里的任何文件，浏览器端是公开的。

## 接口约定

请求：

```json
POST /.netlify/functions/chat
{ "messages": [{ "role": "user", "content": "你好" }] }
```

响应：

```json
{ "reply": "这是来自 Netlify Function 的测试回复", "echo": "…", "mode": "mock" }
```

## 怎么加东西

- **加一个桌面图标**：`js/main.js` → `APP_CONFIG.desktopApps` 或 `desktopApps2` 里加 id，
  再 `Miya.register({ id, name, icon, render(host){} })`（图标在 `ICONS` 里加一条 SVG）。
- **加一页**：`index.html` 的 `#pager` 里加 `<section class="page">`，
  `#pager-dots` 里加 `<button class="dot" data-page="2">`，`css/style.css` 里加对应 `.page-xxx` 样式。
- **加一个接口**：`netlify/functions/<name>.js` → 自动变成 `/.netlify/functions/<name>`。
```

## assets/icon.svg

```xml
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#f4f5f6"/>
      <stop offset="0.55" stop-color="#dfe2e6"/>
      <stop offset="1" stop-color="#c3c8cd"/>
    </linearGradient>
    <linearGradient id="ink" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#3c4045"/>
      <stop offset="1" stop-color="#1a1b1d"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="116" fill="url(#bg)"/>
  <rect x="26" y="26" width="460" height="460" rx="98" fill="none" stroke="#ffffff" stroke-opacity="0.75" stroke-width="6"/>
  <path d="M256 132 L286 226 L380 256 L286 286 L256 380 L226 286 L132 256 L226 226 Z"
        fill="url(#ink)" opacity="0.88"/>
  <circle cx="256" cy="256" r="16" fill="#ffffff" opacity="0.9"/>
</svg>
```

