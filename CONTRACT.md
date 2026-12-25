# 接口契约（Lead 冻结版 v1）

技术约束：纯 ESM JavaScript，无构建步骤，无第三方运行时依赖（Cloudflare Workers 原生 API + Node 内置模块）。
不要用 TypeScript，不要引入 npm 依赖。

## 数据层 `src/xclient.js`（Lead 负责实现）

```js
export async function getTweet(ctx, tweetId)        // -> TweetPage
export async function getUser(ctx, screenName)      // -> UserPage
export async function search(ctx, query, opts)      // -> SearchPage  opts: {product:'Latest'|'Top', cursor?}
export function proxyMediaUrl(absUrl)               // -> '/media/pbs.twimg.com/media/XXX?format=jpg&name=large'
```

`ctx` = `{ env, fetchImpl, waitUntil }`；`env` 是 Worker env（含 `UPSTREAM_RELAY`）。

### 数据结构

```js
// Tweet
{
  id: "2124455279358247136",
  url: "https://x.com/ItsMell326821/status/2124455279358247136",
  createdAt: "2026-11-22T10:49:43.000Z",
  text: "正文（纯文本）",
  lang: "qme",
  author: { name: "Douyin cos", screenName: "ItsMell326821",
            avatar: "/media/pbs.twimg.com/profile_images/.../TkqBcOQ8_400x400.jpg",  // 已过代理
            verified: false },
  stats: { replies: 3, reposts: 12, likes: 2150, views: "12.3K" },  // 数字或 null
  media: [ // 已过代理的 URL
    { type: "photo"|"video"|"gif", src: "/media/pbs.twimg.com/media/HXuUxrmakAAW0PQ?format=jpg&name=large",
      poster: "/media/...jpg"|null, original: "/media/...",
      width: 1200, height: 1600, alt: "图片描述或空串", durationMs: 12833 /* 仅视频 */ }
  ],
  quoted: Tweet|null,
  replyTo: { screenName: "foo", id: "123" }|null,
  sensitive: false
}

// TweetPage
{ tweet: Tweet, replies: Tweet[] }

// UserPage
{ user: { id, name, screenName, avatar: "/media/...", banner: "/media/..."|null,
          bio: "", location: "", website: "", followers: 12345, following: 678,
          verified: false, joinedAt: "2024-01-01T00:00:00.000Z" },
  tweets: Tweet[] }

// SearchPage
{ query: "原神", product: "Latest", tweets: Tweet[], cursor: null|string }
```

敏感内容过滤（v1.1 追加）：`Tweet.sensitive` 是唯一判定来源。页面函数支持 `showSensitive: boolean`
（默认隐藏），隐藏时列表移除敏感帖子，详情页只渲染占位且不得在正文/媒体/meta 中泄漏内容。
API `/api/tweet/:id`、`/api/tweet/:id/replies`、`/api/user/:name`、`/api/search` 接受
`?sensitive=hide|show`（兼容 `?include_sensitive=0|1`）；无查询参数时读 `xp_sensitive` Cookie，
仍无则默认 `show`。响应追加 `sensitiveFilter: 'hide'|'show'` 与 `filteredSensitive: number`；
被隐藏的单帖返回 HTTP 200，`tweet.filtered=true`，`text/media/quoted` 为空。

媒体播放（v1.2 追加）：视频 `src` 选择 ≤2.5 Mbps 的 720p 级 MP4 变体，`original` 保留最高码率；
页面使用自研播放器（无原生 controls、默认不加载、离屏释放），`/media` 对视频统一 `Cache-Control: no-store`。

## 页面层 `src/pages/`（子代理 B 负责）

导出（全部返回 HTML 字符串，服务端渲染，无客户端框架）：

```js
export function renderStatusPage(page)   // page = TweetPage
export function renderUserPage(page)     // page = UserPage
export function renderSearchPage(page)   // page = SearchPage
export function renderHomePage()
export function renderErrorPage(status, message, extraHtml = "")
export function renderLayout({ title, description, body })  // 内部使用，也可导出
```

要求：移动优先、深色+浅色跟随系统（`prefers-color-scheme`）、内联 `<style>`、无外部字体/CDN、
图片 `loading="lazy"`、`<a>` 指向站内路由（`/u/:name`、`/status/:id`、`/search?q=`）。
负面/敏感内容（sensitive=true）默认隐藏（由 Cookie `xp_sensitive` 控制），展示时不模糊；设置页可切换。

## Worker 入口 `src/index.js`（Lead 负责）

```js
export default { async fetch(request, env, ctx) { ... } }
```

路由：
| 路径 | 说明 |
|---|---|
| `/` | 首页（搜索框 + 帖子链接输入） |
| `/status/:id` | 帖子详情页 |
| `/u/:screenName` | 用户主页 + 时间线 |
| `/search?q=&f=latest|top` | 搜索页 |
| `/media/*` | 媒体代理（白名单 pbs.twimg.com / video.twimg.com / abs.twimg.com） |
| `/api/tweet/:id`, `/api/user/:name`, `/api/search?q=` | JSON |
| `/settings?ui=&tr=&sensitive=hide|show&back=` | 保存偏好 Cookie 后 302（含 `xp_sensitive`） |
| `/health` | 健康检查 |

## 本地开发 `scripts/dev.mjs`（子代理 C 负责）

- 用 `node:http` 起一个本地服务器（默认 8787），把 Worker 的 `fetch` 处理器包进去：
  `const worker = (await import('../src/index.js')).default`
  `worker.fetch(new Request(url, req), env, { waitUntil: p => pending.push(p) })`
- 出站请求必须走本机代理 `http://127.0.0.1:7897`（Clash），通过注入 `globalThis.fetch` 包装或
  `NODE_USE_ENV_PROXY=1`（Node 24 内置）。优先实现一个显式的 proxy fetch（`node:https` + CONNECT），
  成功后用它替换 `globalThis.fetch`，并可通过 `X_PROXY_DISABLE=1` 关闭。
- 输出请求日志：方法、路径、状态、耗时。
- 另建 `test/*.test.mjs`（node:test）做冒烟测试（可对本地服务器或用注入 fetch 直接调 handler）。
