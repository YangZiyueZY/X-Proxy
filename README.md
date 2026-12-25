# X Proxy · Cloudflare Worker 版 X（Twitter）只读代理

**线上地址：<https://x.ailian.kdns.fr>**

> 搜索走 x-web GraphQL `SearchByRawQuery`（需要登录 Cookie）；帖子/用户主页免登录即可查看。
> 列表卡片点击后进入帖子详情，页头「返回」会回到来路（搜索结果 / 用户主页 / 原帖），并优先使用浏览器历史。

把自己的 Cloudflare Worker 变成一个轻量的 X 阅读器：**帖子详情、原帖图片/视频、用户主页与最近时间线、搜索**，
全部服务端渲染（无客户端框架、无外部字体/CDN），媒体统一走 Worker 自己的 `/media/` 代理，墙内也能直接看图。

> 只读设计：不登录、不发帖、不点赞、不保存任何账号信息。可选配置你自己的 Cookie 解锁搜索。

---

## 1. 能力矩阵

| 能力 | 免登录（默认） | 配置登录 Cookie 后 | 数据来源 |
|---|---|---|---|
| 单条帖子（正文/作者/互动数/浏览数/图片视频/引用） | ✅ | ✅ | `x.com/<user>/status/<id>` SSR 内联数据 |
| 帖子回复串 | ✅（SSR 自带） | ✅ | 同上，`threaded_conversation_with_injections_v2` |
| 用户主页（头像/简介/粉丝/加入时间）+ 最近帖子 | ✅ | ✅ | `x.com/<screen_name>` SSR 内联数据 |
| 图片 / 视频 / 头像代理 | ✅ | ✅ | `pbs.twimg.com` / `video.twimg.com` |
| 搜索（Latest / Top / 翻页） | ❌（X 已对未登录关闭） | ✅ | x-web GraphQL `SearchByRawQuery`（主）/ 登录态搜索页 SSR（兜底） |
| JSON API（`/api/*`） | ✅ | ✅ | 同上 |
| 帖子翻译（自动展示译文 + 显示原文切换） | ❌（X 原生翻译需登录） | ✅ | `POST api.x.com/2/grok/translation.json`（NDJSON）；可选 Google 兜底 |
| 界面语言（中文 / English）与翻译语言偏好 | ✅ | ✅ | Cookie `xp_ui` / `xp_tr`，`/settings` 写入 |
| 敏感内容过滤（设置开关 / API 参数） | ✅ | ✅ | X 的 `possibly_sensitive`；Cookie `xp_sensitive`，`/settings` 写入 |
| 自研视频播放器（统一画幅 / 懒加载 / 离屏释放） | ✅ | ✅ | `src/pages/tweet.js` + `src/pages/client.js`；`/media` 取流 |

**为什么搜索必须登录，而且为什么不能只靠 SSR？** 带登录 Cookie 时 `x.com/search?q=&f=live|top` 会内联 20 条结果
（支持 `&cursor=` 翻页），但 **X 是否给 SSR 取决于边缘节点**：实测同一次部署，
`SIN`（新加坡）拿到 250 KB 带数据的 SSR 页面，`SEA`（西雅图）只拿到 318 KB 的 SPA 空壳（`isSpaShell`）。
所以搜索主通道改成 x-web 的 GraphQL `SearchByRawQuery`（JSON，和 colo 无关），SSR 仅作兜底：

```
POST/GET https://x.com/i/api/graphql/9gE3mcwUMBahNHFklwCUDA/SearchByRawQuery
variables: { rawQuery, product: "Latest"|"Top", querySource: "typed_query", count: 20, cursor,
             withMediaGridTweet, __relay_internal__pv__xclientsfeatures...（共 15 个） }
headers  : authorization Bearer + cookie(auth_token/ct0/twid/...) + x-csrf-token
```

缺失变量时接口返回 `422 GRAPHQL_VALIDATION_FAILED`，`path: ["variable", "<名字>"]`，
`searchViaGraphQL()` 会按这个路径自动补齐再重试（最多 8 轮），所以 X 以后再加开关也不会直接挂。
另外 `SearchTimeline` 与 `TweetDetail` 的 GraphQL 接口在 guest token 下返回 **404 空响应**，
即使附带合法的 `x-client-transaction-id` 签名头也一样；`UserTweets` 返回 200 但 timeline 只有
`TimelineClearCache` + `TimelineTerminateTimeline`。X 只对登录会话开放时间线类接口。
而**帖子页与用户主页的 SSR 响应里内联了与 GraphQL 等价的数据**，所以免登录也能完整浏览帖子。

---

## 2. 架构

```
浏览器 ──► Worker（src/index.js）
              │
              ├─ /                      首页（搜索框 + 帖子链接直达）
              ├─ /status/:id            SSR 页面 → src/ssr.js 解析内联 JSON → src/pages 渲染
              ├─ /:user/status/:id      同上（兼容 X 原链接）
              ├─ /u/:name 或 /:name     用户主页（SSR 内联 timeline）
              ├─ /search?q=&f=          GraphQL SearchTimeline（需 Cookie）
              ├─ /media/<host>/<path>   pbs/video/abs 二进制代理 + Cache API
              └─ /api/{tweet,user,search}  JSON
```

数据通道（`src/xclient.js`）：

1. **SSR（首选，免登录）** — x.com 用 TanStack Start 流式渲染，页面里 `self.$R["tsr"].push(...)` 内联了
   与 GraphQL 完全一致的响应体。`src/ssr.js` 扫描 `<script>` 里的字符串字面量 → `JSON.parse` → 合并 `data`。
2. **syndication（兜底）** — `cdn.syndication.twimg.com/tweet-result?id=&token=`，token 由推文 ID 计算
   `((id/1e15)*PI).toString(36)` 去掉 0 和小数点；SSR 被 Cloudflare 拦或结构变动时用。
3. **og:`<meta>` 兜底** — 最后仍能拿到标题、正文、封面图。
4. **GraphQL** — `x.com/i/api/graphql/<queryId>/<Op>`；queryId 在运行时从
   旧版 responsive-web bundle（`https://x.com/i/embed` 页面引用的 `main.<hash>.js`）里自动发现并缓存 1 小时，
   失败时回退到内置常数。搜索使用 GraphQL；**2026-12-24 起帖子详情在 SSR 解析失败、syndication 返回 403 时，
   也用登录态 GraphQL 兜底：优先 `TweetDetail`（焦点推文 + 回复），会话无焦点推文时再试 `TweetResultByRestId`**。

---

## 3. 凭据放哪里

- **云端**：登录 Cookie 只作为 Worker secret 存在，代码里没有任何密钥：
  ```bash
  npx wrangler secret put X_COOKIE     # 推荐：整串 Cookie
  npx wrangler secret put X_AUTH_TOKEN # 或只给这两项
  npx wrangler secret put X_CT0
  npx wrangler secret list             # 确认
  ```
- **本地**：放 `.dev.vars`（已 gitignore，模板见 `.dev.vars.example`），dev server 启动时自动读取。
- 仓库里不含任何账号、Cookie、邮箱等个人信息；生产配置走 `wrangler secret`。

## 4. 本地运行

本机只有走代理（Clash `127.0.0.1:7897`）才能访问 x.com，因此本地开发用 Node 起一个 dev server，
把 Worker 的 `fetch` 处理器包起来，并注入一个会走 HTTP 代理的 `fetch`（workerd 不认 `HTTPS_PROXY`）。

```bash
cp .dev.vars.example .dev.vars   # 填入你的 Cookie（本地用，已被 gitignore）
npm install          # 只装 wrangler（devDependency）
npm run dev          # http://localhost:8787  （worker 内部 fetch 走 127.0.0.1:7897）
PORT=8791 npm run dev            # 换端口
X_PROXY_DISABLE=1 npm run dev    # 不走代理（直连对照，本机直连 x.com 会失败）
npm test                         # 代理通道 + 真实路由 + 播放器/敏感过滤测试
```

dev server 额外提供内存版 `caches` 垫片（`caches.default` 是 workerd 专有），所以 `/media` 在本地也能缓存。

---

## 5. 部署到 Cloudflare

```bash
npx wrangler login          # 浏览器授权
npx wrangler deploy         # 首次会创建 x-proxy.<你的子域>.workers.dev
```

可选：解锁搜索（用你自己的 X 会话，只读用途）

```bash
# 浏览器登录 x.com → DevTools → Application → Cookies → https://x.com
npx wrangler secret put X_AUTH_TOKEN   # auth_token 的值
npx wrangler secret put X_CT0          # ct0 的值
npx wrangler deploy
```

可选：自定义域名（`wrangler.toml`）

```toml
routes = [
  { pattern = "x.example.com/*", zone_name = "example.com" }
]
```

> 本仓库当前线上域名 `x.ailian.kdns.fr` 是通过外部 CNAME（`b6c175a8.3e1460.alidns.io`）接入的，
> DNS 由外部平台管理，因此 `wrangler.toml` 里**不要**配置 `custom_domain = true`；否则
> `wrangler deploy` 会因同名 DNS 记录已存在而报 `100117` 并把构建标记为失败（Worker 本身仍会更新成功）。
> 如果要让 Worker 直接托管域名，需先在 DNS 中删除该主机名的记录，再配置 `custom_domain` 并重新部署。

### 如果 Cloudflare 出网被 X 拦（403/429）

机房 IP 被 X 风控时，可以让 Worker 通过你自己的中继取数据：任意一台机器上跑一个
`GET /fetch?u=<encodeURIComponent(目标URL)>` 的转发服务（要求：原样透传状态码/Content-Type/二进制），
然后：

```bash
npx wrangler secret put UPSTREAM_RELAY    # 例如 https://relay.example.com/fetch
```

`src/xclient.js:fetchUpstream()` 会自动给所有上游请求加上 `?u=` 转发参数。

---

## 6. 路由一览

| 路径 | 说明 |
|---|---|
| `/` | 首页：搜索框 + 粘贴帖子链接/ID 直达 |
| `/status/:id` | 帖子详情（正文、媒体、统计、回复串） |
| `/:user/status/:id` | 同上，兼容 X 原链接 |
| `/u/:name`、`/:name` | 用户主页 + 最近帖子 |
| `/search?q=&f=latest\|top&cursor=` | 搜索（需 Cookie） |
| `/media/pbs.twimg.com/media/XXX?format=jpg&name=large` | 媒体代理（白名单：pbs / video / abs） |
| `/api/tweet/:id`、`/api/user/:name`、`/api/search?q=` | JSON（CORS `*`，支持 `OPTIONS` 预检） |
| `/docs` | 可分享的 API 文档页（端点/参数/示例/错误码，中/英） |
| `/settings?ui=zh\|en&tr=zh\|zh-TW\|en\|ja\|ko&sensitive=hide\|show&back=/` | 保存界面语言/翻译语言/敏感内容偏好 Cookie 后 302 |
| `POST /api/translate`（也支持 GET `?id=&to=&text=&lang=`） | 翻译一条帖子（X 原生优先；失败返回 `{ok:false,reason,message}`） |
| `/health` | 健康检查 |

缓存策略：HTML 120s（Cache API + `s-maxage`）、图片 86400s `immutable`、视频 `no-store`、JSON 60s；
HTML 缓存 key 会带上界面语言、翻译语言与 `xp_sensitive`（`__ui` / `__tr` / `__sensitive`），避免隐藏与展示两种页面互相污染。
`429` 直接以 429 返回，避免把限流放大。视频使用自研播放器（统一 4:5 舞台、默认不加载、自研控制条）；
`/media/*` 透传 `Range` 并返回 206（带 Range 的请求跳过 Cache API，否则命中整段缓存会破坏拖动）；
视频响应（含完整 GET）统一 `Cache-Control: no-store`，不写入 Worker 或浏览器缓存。
视频默认选择 720p 级别（≤2.5 Mbps）的 MP4 变体，避免 10 Mbps+ 竖屏视频在移动端/代理链路上卡死；
`media[].original` 仍保留最高码率地址。

回复：帖子页只内联几条，登录态下改用 `TweetDetail` 取第一页（约 36 条），
页脚「加载更多回复」用 `ShowMoreThreads` 游标继续翻（`/status/:id?r=…`，API 为 `/api/tweet/:id/replies`）。

分页：X 端单页固定 20 条（`count` 传更大无效），搜索默认合并 2 页约 40 条并保留 `cursor` 继续翻；
用户主页走 `UserOriginalsTimeline` 每页 20 条 + 「加载更多」。视频直链优先由 `syndication` 补全；
syndication 返回 403 时改用 GraphQL 详情补（2026-12-24 起），`/media` 透传 `Range`，播放器使用自研控件。

前端：列表/搜索结果整卡可点（内部 @、#、媒体链接仍各自可点）、720px / 420px 两级响应式断点、
触屏与安全区适配、视频使用统一 4:5 舞台的自研播放器（播放/暂停/进度/静音/全屏/重试；配合 `/media` 的 Range 可拖动进度条）。
API 文档页在 [`/docs`](https://x.ailian.kdns.fr/docs)，JSON 接口支持任意来源 CORS（含 `OPTIONS` 预检）。
文档覆盖 `media` 对象字段、`sensitive` / `include_sensitive`、过滤响应头与媒体缓存策略。

### 翻译与语言设置

- **自动翻译**：帖子（搜索结果、用户主页、详情/回复、引用帖）渲染原文后，页面内联脚本按可见性懒加载
  `POST /api/translate`（并发 3、IntersectionObserver），成功则把正文替换为译文，下面出现
  「译自 日本語 · 显示原文」可来回切换；与翻译语言相同（或 `und`/空以外的正常同语种）的帖子不请求。
- **失败处理**：X 原生翻译限流/登录态失效时**不替换原文**，而是显示小提示「翻译暂不可用，已显示原文」+「重试」。
  默认不自动走第三方兜底；需要时设置 `wrangler secret put TRANSLATE_FALLBACK` 为 `google` 可启用 Google 兜底
  （`translate.googleapis.com/translate_a/t`，失败再试 `clients5.google.com`）。
- **X 原生翻译**（REST，非 GraphQL）：`POST https://api.x.com/2/grok/translation.json`，
  body `{"content_type":"POST","id":"<tweetId>","dst_lang":"zh-CN|zh-TW|en|ja|ko"}`，headers 同 GraphQL
  （Bearer + Cookie + `x-csrf-token`）；响应是 NDJSON，按行拼接 `result.text`。需登录 Cookie，guest → 401。
 - **设置**：主页「设置」卡片选「默认语言」（界面语言：中文 / English，默认中文）、「翻译语言」
   （中文 / 繁體中文 / English / 日本語 / 한국어，默认中文）和「敏感内容」（隐藏 / 显示，默认隐藏），
   提交 `GET /settings` 写 Cookie（1 年）后 302 回原页；
  界面语言影响全部页面文案（中/英，含 `/docs`），HTML 缓存 key 也按语言偏好隔离。
- 翻译接口说明与示例见 `/docs`，侦察细节见 [`research/translation.md`](research/translation.md)，
  复跑：`NODE_USE_ENV_PROXY=1 HTTPS_PROXY=http://127.0.0.1:7897 node research/probe-translate.mjs`。

> 接口细节（SSR 内联 JSON 的字段路径、syndication 全字段表、GraphQL 现状与 404 归因、queryId 来源、
> Cloudflare 出网注意事项）见 [`research/x-api.md`](research/x-api.md)，
> 复跑脚本：`NODE_USE_ENV_PROXY=1 HTTPS_PROXY=http://127.0.0.1:7897 node research/probe.mjs`。

### 敏感内容过滤

- **判定来源**：直接使用 X 的 `possibly_sensitive` 标记，映射为每条 Tweet 的 `sensitive: true|false`。
  例：正常帖子 `2124455279358247136` 为 `sensitive:false`，敏感示例 `2133774257616265673` 为 `sensitive:true`。
  代理不做图像识别，也不会猜测敏感内容；X 没标记的帖子不会被误删。
- **设置页**：首页「设置」新增「敏感内容」下拉：`hide`（隐藏，默认）或 `show`（显示），保存后写入
  `xp_sensitive` Cookie（1 年，SameSite=Lax）。
- **隐藏模式**：用户主页、搜索结果、回复列表等列表页直接移除敏感帖子；有隐藏时显示
  「已隐藏 N 条敏感内容」提示和「显示敏感内容」快捷链接。帖子详情页只保留作者/时间/统计，
  正文、媒体、引用内容与页面 meta 描述全部不下发，改为「敏感内容已隐藏」占位与设置入口。
- **显示模式**：敏感帖子正常渲染并带一个「敏感内容」小标签，不做模糊或二次遮挡。
- **API**：`/api/tweet/:id`、`/api/tweet/:id/replies`、`/api/user/:name`、`/api/search` 均支持
  `?sensitive=hide|show`（也兼容 `?include_sensitive=0|1`）；未传参时读取请求中的 `xp_sensitive` Cookie，
  没有 Cookie 时默认 `show`，保持既有 API 行为。响应新增 `sensitiveFilter`（生效模式）和
  `filteredSensitive`（被移除/清空的顶层帖子数）。隐藏的单帖返回 HTTP 200，`tweet.filtered:true`，
  正文、媒体、引用为空；隐藏的列表项不会出现在数组里。Cookie 驱动的过滤响应带 `Vary: Cookie` 且不公共缓存。
  示例：`curl '/api/tweet/2133774257616265673?sensitive=hide'`。

### 视频播放器与设备缓存

- **自研播放器**：不再使用浏览器原生 controls；播放/暂停、进度条、静音、全屏、重试和原视频入口全部由页面内联脚本实现，无外部依赖。
- **统一画幅**：所有单视频/GIF 都使用固定 **4:5** 舞台，视频用 `object-fit: contain` 完整显示（横屏上下留黑，竖屏左右留黑），不再因分辨率不同把页面撑成各种高度。
  播放器最大宽度同时受 `72vh` 限制，桌面和手机都能稳定展示。
- **视频懒加载**：`<video>` 初始没有 `src`、`preload="none"`，封面用懒加载图片；只有点击播放才取流。页面打开时不会为每条视频加载元数据或解码器。
- **内存与设备负载控制**：
  - 同一时间只播放一个视频；
  - 最多保留 2 个已加载视频源，超出时释放最久未使用且已暂停的源；
  - 离开视口 15 秒自动暂停并释放视频源，再次播放从上次位置继续；
  - 标签页隐藏时暂停并释放已加载视频；
  - 列表卡片使用 `content-visibility: auto`，离屏内容跳过布局/绘制；
  - 视频响应不写入 Worker/浏览器缓存，避免长期积累大量视频数据。
- **API 字段**：视频对象里的 `src` 是默认播放地址（720p 级 / ≤2.5 Mbps），`original` 是最高码率地址，供下载或外部客户端使用；
  详情见 `/docs` 的 `media` 字段说明。

---

## 7. 目录结构

```
src/index.js      Worker 入口：路由、媒体代理、缓存、错误页
src/xclient.js    数据层：SSR / syndication / 限流与超时 / 对外 getTweet、getUser
src/ssr.js        SSR 内联 JSON 提取 + Tweet/User 反序列化（兼容新旧两套 schema）
src/xgraphql.js   GraphQL：queryId 运行时发现、guest token、Cookie 鉴权、搜索/回复
src/media.js      媒体 URL、计数格式化（无依赖）
src/prefs.js      偏好 Cookie（xp_ui / xp_tr / xp_sensitive）读写与校验
src/translate.js  帖子翻译：X 原生 Grok 翻译（NDJSON）+ 可选 Google 兜底 + Cache API
src/sensitive.js  敏感内容过滤规则：列表过滤、单帖/引用帖脱敏（页面与 API 共用）
src/pages/        服务端渲染页面（layout / tweet / 各页面，内联 CSS，深浅色自适应）
src/pages/i18n.js  中/英字典与语言归一化
src/pages/client.js 页面内联脚本（i18n 配置、首页链接表单、译文懒加载、自研视频播放器）
scripts/dev.mjs   本地 dev server（注入走代理的 fetch + caches 垫片）
scripts/proxy-fetch.mjs  手写 CONNECT 隧道 + HTTP/1.1 解析的 fetch 兼容实现
test/             node:test 用例（代理通道、真实路由冒烟）
test/sensitive.test.mjs  敏感内容偏好、过滤规则与页面渲染单元测试
test/media.test.mjs      视频变体选择（720p 默认播放 / 原画保留）单元测试
test/player.test.mjs     自研播放器标记、画幅、懒加载与释放逻辑单元测试
research/         接口侦察记录（SSR 内联数据结构、GraphQL 现状、复跑脚本）
```

---

## 8. 运维笔记（踩过的坑）

- **Cache API 返回的 Response 头部是只读的**：命中缓存后直接 `return hit` 再 `set('x-proxy-ms')` 会抛
  `TypeError`，线上表现为 `error code: 1101`（本地 Node 的 caches 垫片不会复现）。现在统一重建
  `new Response(hit.body, { status, headers: new Headers(hit.headers) })`。
- **登录态请求 HTML 页面时不能带 `Authorization: Bearer`**：Cookie + Bearer 同时出现会被 X 的机器人防护直接 403。
  `authHeaders(ctx, { html: true })` 已处理；GraphQL（JSON）请求仍带 Bearer。
- Cookie 失效时 `/search` 会返回"需要授权"提示页（200），而不是空白或 500。
- **旧版 `SearchTimeline` 的 queryId 已失效**（登录态也 404）；新的 op 是 x-web 的 `SearchByRawQuery`，
  queryId 从 SSR 页的 relay 记录（`searchQuery:{id:"...",name:"SearchByRawQuery",variables:{...}}`）里能直接抄到。
- **Cookie 建议整串配置**：`wrangler secret put X_COOKIE`（`auth_token=...; ct0=...; twid=...; guest_id=...; __cuid=...; personalization_id=...`），
  只配 `auth_token`+`ct0` 在部分 colo/接口上会被当成半登录态。
- 搜索页 HTML 只缓存"有结果"的响应，避免把一次失败（0 条）缓存 2 分钟。
- **页面内联 JS 里的正则需要用 `[/]` 而不是 `\/`**：源码写在模板字符串里时 `\/` 会被吃掉，
  渲染出的 `/status(?:es)?/(…)/` 直接语法错误（整个脚本不执行），首页表单就会退化成 GET `/status?url=…`。
- **`Response.redirect()` 的头部是只读的**：外层补 `x-proxy-ms` 会抛 `TypeError: immutable`（线上 = `error code: 1101`），
  自定义 302 请用 `new Response(null, { status: 302, headers: { location } })`，或在写头处兜底重建 Response。
- 首页两个输入框都支持直接粘贴链接：`/status?url=<链接>` 与 `/search?q=<链接>` 都会 302 到帖子详情（无 JS 也能用）。
- 部署命令：`CLOUDFLARE_API_TOKEN=... npx wrangler deploy`；secret 用 `npx wrangler secret put X_AUTH_TOKEN`（stdin 传值）。

## 9. 已知限制

- 搜索/时间线依赖登录 Cookie；Cookie 失效会退回"未授权"提示页。
- X 的 SSR 数据结构随时会变：所有解析都有 `syndication` 与 `og:` 两级兜底；解析失败返回明确错误页而不是白屏。
- 敏感内容过滤完全依赖 X 的 `sensitive` 标记；如果账号没有给帖子打标，代理会按正常内容展示。
- Worker 免费版单请求 CPU 10ms 级别不适用于超大视频；`/media` 只缓存 < 20MB 的图片，视频一律 `no-store` 流式透传。
- 仅供个人阅读使用，请遵守 X 的服务条款；不要用于批量抓取或再分发内容。

## 10. 开源协议

本项目采用 [GNU Affero General Public License v3.0 (AGPL-3.0-only)](LICENSE) 开源。

你可以自由使用、修改和分发本项目，但若你修改后通过网络向他人提供服务，也必须以相同协议公开修改后的源代码。
