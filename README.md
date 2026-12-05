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
