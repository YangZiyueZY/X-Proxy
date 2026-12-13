# X/Twitter 只读接口侦察报告（SSR / syndication / GraphQL）

> 目标：为 Cloudflare Worker 版 X 代理（纯 ESM、零运行时依赖）确定**帖子、媒体、用户主页、搜索**四类能力的可行数据来源。
> 基于 2026-12 在本机（住宅 IP + Clash `http://127.0.0.1:7897`）的实测；样本帖
> `https://x.com/ItsMell326821/status/2124455279358247136`（4 张图，media id `HXuUxrmakAAW0PQ`）。
> 全部结论可用 `research/probe.mjs` 一键复跑（约 25s）。

---

## 0. TL;DR（先看这张表）

| 能力 | 纯 SSR | syndication | GraphQL(guest) | 建议 |
|---|---|---|---|---|
| 帖子正文/时间/语言 | ✅ 有 | ✅ 有 | ✅ TweetResultByRestId | **SSR 或 syndication** |
| 点赞/回复/转推/引用计数 | ✅ 全有（含 quote/bookmark） | ⚠️ 只有 favorite_count + conversation_count | ✅ 全有 | SSR（解析 relay JSON） |
| 浏览量 views | ✅ 有 | ❌ **没有** | ✅ 有 | SSR / GraphQL |
| 图片/视频/GIF | ✅ 全有（含 mp4 variants、宽高） | ✅ 全有 | ✅ 全有 | SSR 或 syndication |
| 作者资料 | ✅ 有 | ✅ 有（无粉丝数） | ✅ UserByScreenName | SSR 或 GraphQL |
| **回复列表** | ✅ **有**（内嵌 TweetDetail 时间线，3 条线程） | ❌ 无 | ❌ **404** | **只有 SSR** |
| 用户主页资料 | ✅ 有 | ❌ 无 | ✅ UserByScreenName | SSR / GraphQL |
| 用户时间线 | ✅ 有（SSR 内嵌 5 条） | ❌ 无 | ⚠️ 200 但**空时间线** | **只有 SSR** |
| **搜索** | ❌ 空壳页 | ❌ 无 | ❌ **404**（legacy 接口也 404） | **不可行，需登录 Cookie** |

**一句话**：帖子/媒体/用户主页只靠 SSR 就够（比 syndication 更全，还带回复串）；
guest 的 GraphQL 只有 UserByScreenName + TweetResultByRestId 可用；
TweetDetail / SearchTimeline 对 guest 一律 404 —— **搜索必须 auth_token + ct0 登录 Cookie**。

---

## 1. 环境与复跑

```bash
NODE_USE_ENV_PROXY=1 HTTPS_PROXY=http://127.0.0.1:7897 HTTP_PROXY=http://127.0.0.1:7897 \
  node research/probe.mjs                 # 全量（约 25s）
node research/probe.mjs --only=ssr,gql    # 只跑部分：ssr | synd | gql | media | search
```

- 零第三方依赖；若本机装了 `x-client-transaction-id`，脚本会自动启用签名头对照实验（结论见 §5.5）。
- `TWEET_ID` / `SCREEN_NAME` / `VIDEO_TWEET_ID` 可换样本，`--verbose` 打印更多细节。

---

## 2. 三个来源对比

| 来源 | 端点 | 认证 | 体积 | 延迟 | 稳定性 |
|---|---|---|---|---|---|
| **SSR HTML** | `GET https://x.com/<user>/status/<id>` | 无 | 139 KB | ~1.1s | 高（结构随前端发版变） |
| **syndication** | `GET https://cdn.syndication.twimg.com/tweet-result?id=&token=` | 无需（token 只占位） | 5.5 KB | ~0.3s | 高 |
| **GraphQL** | `https://x.com/i/api/graphql/<qid>/<Op>` | guest token | 3–10 KB | ~0.6s | 中（qid 会轮换） |

---

## 3. SSR 帖子页（`/status/:id`）

### 3.1 响应特征

```
HTTP/2 200
content-type: text/html; charset=UTF-8
content-length: ~139 KB (实测 139,780)
cache-control: no-cache, no-store, max-age=0
x-server: x-web                      ← 新版 x-web（TanStack Start / Relay 流式 SSR）
set-cookie: guest_id=...; gt=<guest token>; personalization_id=...
```

- 不带 UA、带 `curl/8.5.0` 都是 **200 完整页面**；
- **带 Googlebot UA → 403（0 字节）**（实测 `Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)`）
  → Worker 出站用普通桌面 UA 或不带 UA，**不要伪装爬虫**。
- 不存在的帖子：`404` + 57 KB 错误页，`<title>Post Not Found - X | 404 Error</title>`，无 `full_text`。

### 3.2 `<head>` 里的 meta

| meta | 实测值 |
|---|---|
| `<title>` | Douyin cos on X: "#二次元 #cosplay #原神 #茜特菈莉" / X |
| `og:title` | Douyin cos (@ItsMell326821) on X |
| `og:description` | #二次元 #cosplay #原神 #茜特菈莉（正文纯文本） |
| `og:image` | https://pbs.twimg.com/media/HXuUxrmakAAW0PQ?format=webp&name=large（**只给首图，且 webp**） |
| `og:image:width` / height | 1080 / 1935 |
| `og:image:type` | image/webp |
| `twitter:card` | summary_large_image |
| `twitter:image` | 同 og:image |
| `twitter:creator` | @ItsMell326821 |
| `article:published_time` | 2026-11-22T10:49:43.000Z |
| `article:author` | https://x.com/ItsMell326821 |
| `article:tag` | #二次元 #cosplay #原神 #茜特菈莉 |
| `al:ios:url` | twitter://status?id=2124455279358247136 |

### 3.3 没有 `__INITIAL_STATE__`

- `__INITIAL_STATE__` / `__NEXT_DATA__` / `__SERVER_STATE__`：**都不存在**（实测计数 0）。
- 只有 `window.__INITIAL_DATA__`，**不含推文**：

```json
{"appMetadata":{"appEnvironment":"prod","appVersion":"f7e4f76ed2bf...","country":"SG"},
 "featureSwitchPayload":{"features":{...},"impressions":{},"settingsVersion":"..."}}
```

- 推文数据在 **TanStack Start 流式记录**里（`<script data-tsr-stream-part>`）：

```
$R[24]={kind:1,requestId:0,key:"xBkKE4nKrQakPeV3-kd3Kg{<variables JSON>}",result:$R[25]={kind:0,value:"<转义 JSON 字符串>"}}
```

页面共 **2 个** `kind:0,value:"…"`：

| # | `data` 的 key | 内容 |
|---|---|---|
| 1 | `tweet_result_by_rest_id` | 焦点推文（TweetResultByRestId 响应） |
| 2 | `threaded_conversation_with_injections_v2` + `tweet_result_by_rest_id` | **TweetDetail 响应**：`id="LoggedOutRepliesProduct-Timeline"`，4 个 entry = 焦点推文 + **3 条回复线程** |

### 3.4 正路：抠 Relay JSON ★ 推荐

```js
/** 抽出 SSR 内嵌的全部 GraphQL JSON 响应（字符串字面量 → unescape → JSON.parse） */
export function extractRelayPayloads(html) {
  const marker = 'kind:0,value:"';
  const out = [];
  let i = -1;
  while ((i = html.indexOf(marker, i + 1)) !== -1) {
    let j = i + marker.length, esc = false;
    while (j < html.length) {
      const c = html[j];
      if (esc) { esc = false; j++; continue; }
      if (c === '\\') { esc = true; j++; continue; }
      if (c === '"') break;
      j++;
    }
    const raw = html.slice(i + marker.length, j);
    try { out.push(JSON.parse(JSON.parse('"' + raw + '"'))); } catch { /* ignore */ }
  }
  return out;
}
```

正则版（一行，粗糙但够用）：

```js
const payloads = [...html.matchAll(/kind:0,value:"((?:[^"\\]|\\.)*)"/g)]
  .map(m => { try { return JSON.parse(JSON.parse('"' + m[1] + '"')); } catch { return null; } })
  .filter(Boolean);
```

> Lead 的 `src/ssr.js` 解析 `self.$R["tsr"].push(...)` 的是同一批字符串，等价。

### 3.5 顺手白嫖 queryId（免爬大 JS）

```js
export function extractOps(html) {
  const map = {};
  for (const m of html.matchAll(/key:"([A-Za-z0-9_-]{22})\{/g)) {
    const nm = /,name:"([A-Za-z][A-Za-z0-9_]+)"/.exec(html.slice(m.index, m.index + 9000));
    if (nm && !(nm[1] in map)) map[nm[1]] = m[1];
  }
  return map;
}
```

实测：status 页 → `TweetResultByRestId` = `xBkKE4nKrQakPeV3-kd3Kg`、`TweetDetail` = `SOkWoi8eL9IQW0dw1Z0Pjg`；
用户页 → `UserByScreenName` = `BKJFtpkeMOWKyNLeHcdMiQ`、`UserOriginalsTimeline` = `BiAc51GbTBse9CTNo59n1w`。
→ **qid 可运行时自愈，不必硬编码**。

### 3.6 内嵌 GraphQL 字段路径（新版 x-web schema）

`data.tweet_result_by_rest_id.result`（`__typename:"Tweet"`）：

| 字段 | 说明 / 样本 |
|---|---|
| `rest_id` | "2124455279358247136" |
| `core.user_results.result.core.{name,screen_name}` | "Douyin cos" / "ItsMell326821" |
| `core.user_results.result.avatar.image_url` | ..._normal.jpg（可换 _400x400.jpg） |
| `core.user_results.result.relationship_counts.{followers,following}` | 31172 / 3 |
| `core.user_results.result.verification.is_blue_verified` | false |
| `core.user_results.result.profile_bio.description` | "" |
| `counts.{favorite_count,reply_count,retweet_count,quote_count,bookmark_count}` | 2150 / 8 / 43 / 0 / 339 |
| `views.count` | "50220"（**字符串**；syndication 没有） |
| `details.full_text` | 正文（末尾带 t.co） |
| `details.created_at_ms` | 1795344583000 |
| `details.hashtag_entities[]{indices,text}` | 4 个话题 |
| `details.display_text_range` | [0,23] |
| `legacy.lang` | qme |
| `legacy.possibly_sensitive` | false |
| `media_entities2[]` | type/id_str/media_url_https/original_info/ext_alt_text/video_info.variants/ext_media_availability |
| `edit_control.edit_tweet_ids[]` | 编辑版本 |
| `is_translatable` | false |

`data.threaded_conversation_with_injections_v2`：

| 路径 | 说明 |
|---|---|
| `id` | `LoggedOutRepliesProduct-Timeline` |
| `instructions[].__typename` | TimelineClearCache / TimelineAddEntries / TimelineTerminateTimeline ×2 |
| `instructions[TimelineAddEntries].entries[].entry_id` | `tweet-<id>`（焦点）或 `conversationthread-<id>`（回复线程） |
| `entries[].content.content.tweet_results.result` | 单条推文（结构同上） |
| `entries[conversationthread].content.items[]` | 线程内多条（`item.item.content.tweet_results.result`） |
| `...content.metadata.conversation_metadata.all_tweet_ids` | 线程包含的 id |

> ⚠️ 实测 `TimelineTerminateTimeline` 出现 2 次且**无 bottom cursor** → SSR 只给首屏回复，**不能翻页**。

### 3.7 media URL 三条提取路径（按可靠性排序）

| 路径 | 位置 | 优点 | 缺点 |
|---|---|---|---|
| **A. Relay `media_entities2`** ★ | `kind:0,value` JSON | 全量、type/宽高/alt/视频 variants | 依赖 §3.4 解析成功 |
| **B. DOM `<img src=…pbs.twimg.com/media/…>`** | 正文 HTML | 一定有，带 width/height/alt | 只有图；视频只有 poster |
| **C. `og:image`** | `<head>` | 永远存在 | **只有首图**，且 format=webp |

DOM 实测 HTML：

```html
<img fetchpriority="high" height="1935" width="1080" alt="Image" decoding="async" loading="eager"
     src="https://pbs.twimg.com/media/HXuUxrmakAAW0PQ?format=jpg&amp;name=large"
     srcset="…?format=jpg&amp;name=small 680w, …?format=jpg&amp;name=medium 1200w, …?format=jpg&amp;name=large 2048w"/>
```

```js
// 路径 B：DOM 兜底
export function mediaFromDom(html) {
  const seen = new Set(), out = [];
  for (const m of html.matchAll(/<img\b[^>]*?\bsrc="(https:\/\/pbs\.twimg\.com\/media\/[^"]+)"[^>]*>/g)) {
    const tag = m[0];
    const id = (/\/media\/([A-Za-z0-9_-]+)/.exec(m[1]) || [])[1];
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({
      src: m[1].replace(/&amp;/g, '&'),
      width: +((/\bwidth="(\d+)"/.exec(tag) || [])[1] || 0) || null,
      height: +((/\bheight="(\d+)"/.exec(tag) || [])[1] || 0) || null,
      alt: (/\balt="([^"]*)"/.exec(tag) || [])[1] || '',
    });
  }
  return out;
}

// 路径 C：og:image 兜底（把 format 换回 jpg）
const ogImage = /<meta property="og:image" content="([^"]+)"/.exec(html)?.[1]
  ?.replace(/&amp;/g, '&').replace(/[?&]format=\w+/, '?format=jpg');
```

**归一化规则（重要）**：目标统一为 `https://pbs.twimg.com/media/<id>?format=jpg&name=large`

- GraphQL/syndication 的 `media_url_https` 形如 `…/HXuUxrmakAAW0PQ.jpg` → **先去掉 .jpg 后缀**再拼 query；
- `og:image` 是 `?format=webp&name=large` → 把 `format=webp` 换成 `format=jpg`；
- 视频：`media_url_https` 是 `amplify_video_thumb/…/img/xxx.jpg`（poster），真流在 `video_info.variants[]`（m3u8 + 320x568/480x852/720x1280 三档 mp4，带 `?tag=29`）。

### 3.8 flight 数据（可选，不必解析）

RSC flight 里也有 `{alt,height,isContent,preloadUrl,url:"…?format=webp&name=large",width}` 与 `<link rel="preload" as="image" imageSrcSet="…">`，但都是 webp 且无 type，只作最后兜底。

---

## 4. syndication ★ 最省流量

### 4.1 请求

```bash
curl 'https://cdn.syndication.twimg.com/tweet-result?id=2124455279358247136&lang=en&token=55e68c3134w'
```

token 算法（只占位，**值不校验**）：

```js
const token = id => ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, '');
```

响应头：`application/json` · `cache-control: must-revalidate, max-age=60` · `access-control-allow-origin: https://platform.twitter.com`（**不是 \* **）。

### 4.2 完整字段表（实测 5,559 B / 5,023 B 视频帖）

| 字段 | 说明 |
|---|---|
| `__typename` | "Tweet" |
| `id_str` | 推文 id |
| `text` | 正文（末尾带 https://t.co/ZP6mBI5WW1） |
| `display_text_range` | [0,23]，用来裁 t.co |
| `lang` / `created_at` | qme / 2026-11-22T10:49:43.000Z |
| `possibly_sensitive` | false |
| `favorite_count` | 2150（**唯一的互动计数**） |
| `conversation_count` | 8（≈ reply_count） |
| `user` | {id_str,name,screen_name,is_blue_verified,verified,profile_image_shape,profile_image_url_https} |
| `entities` | {hashtags[{indices,text}], media[{display_url,expanded_url,indices,url}], urls?, user_mentions?, symbols?} |
| `mediaDetails[]` | {display_url,expanded_url,ext_media_availability,indices,media_url_https,original_info{width,height,focus_rects},sizes{large,medium,small,thumb},type,url} |
| `photos[]` | 图片版：{url,width,height,expandedUrl,cropCandidates[],backgroundColor:{red,green,blue}} |
| `video` | 仅视频：见下方 JSON |
| `quoted_tweet` | 仅引用推文：结构与顶层 tweet-result **完全一致**（可递归） |
| `edit_control` | {edit_tweet_ids,editable_until_msecs,edits_remaining,is_edit_eligible} |
| `isEdited` / `isStaleEdit` | bool |
| `news_action_type` | "conversation" |

实测 `video`（另一条推文 2131737937381667234）：

```json
{"aspectRatio":[9,16],"contentType":"media_entity","durationMs":7594,
 "mediaAvailability":{"status":"available"},
 "poster":"https://pbs.twimg.com/amplify_video_thumb/2131737787762405376/img/WqNo2MtyQl68hdV-.jpg",
 "variants":[{"type":"application/x-mpegURL","src":"https://video.twimg.com/amplify_video/2131737787762405376/pl/xxsDauiPxom-Bi4g.m3u8"},
             {"type":"video/mp4","src":"https://video.twimg.com/amplify_video/2131737787762405376/vid/avc1/720x1280/Z6SMougOfbN6PrlM.mp4"}],
 "videoId":{"type":"tweet","id":"2131737937381667234"},"viewCount":0}
```

### 4.3 缺失字段（关键）

`views`、`retweet_count`、`quote_count`、`reply_count`（只有 `conversation_count`）、`bookmark_count`、`card`、`ext_alt_text`（图描述）—— **都没有**。
→ 页面要显示"转推/引用/浏览"就必须走 SSR relay JSON（或 GraphQL）。

### 4.4 坑

| 现象 | 结论 |
|---|---|
| 不传 `token` | `200` + **`{}`**（2 字节空对象），不报错 → 容易误判"帖子不存在" |
| `token=deadbeef` | `200` + 完整数据 → **token 值不校验，只需存在** |
| 不存在的 id | `404` + **HTML 错误页**（`text/html`，不是 JSON）→ 按 status 判断 |
| 已删/受保护帖 | 同上 404 或 `{}` |
| 缓存 | `max-age=60`，Cloudflare 边缘可 `caches.default` 缓存更久 |

---

## 5. GraphQL

### 5.1 guest token

```bash
curl -s -X POST 'https://api.x.com/1.1/guest/activate.json' \
  -H 'authorization: Bearer AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA' \
  -H 'user-agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
# → 200 {"guest_token":"2131953521641861234"}
```

| 端点 | 结果 |
|---|---|
| `POST https://api.x.com/1.1/guest/activate.json` | **200** ✅ |
| `POST https://x.com/i/api/1.1/guest/activate.json` | **403** ❌（走 x.com 的 /i/api 会被挡） |

> Bearer 里的 `%3D` 是 `=` 的 URL 编码，解码后用（`…puTs=1Zv7…`）；编码/解码两种都能通，统一用解码后原串。

### 5.2 必需请求头

```js
{
  authorization: 'Bearer <公共 web bearer>',
  'x-guest-token': guestToken,
  'x-csrf-token': 'a'.repeat(32),        // 任意 32 位即可
  'x-twitter-active-user': 'yes',
  'x-twitter-client-language': 'en',
  'content-type': 'application/json',
  'user-agent': '<桌面 UA>',
  referer: 'https://x.com/',
  origin: 'https://x.com',
}
```

（`x-client-transaction-id` **不是必需**，见 §5.5。）

### 5.3 queryId 的两个来源

**来源 1（推荐，免爬大 JS）**：从 SSR 页面 Relay 记录里掏（§3.5）。status 页给 TweetDetail / TweetResultByRestId；用户页给 UserByScreenName / UserOriginalsTimeline。

**来源 2：经典 responsive-web 的 `main.<hash>.js`**（`/i/` 路径仍在发旧版应用）：

```bash
curl -s 'https://x.com/i/embed' | grep -o 'https://abs.twimg.com/responsive-web/client-web/main\.[a-z0-9]*\.js' | head -1
# → https://abs.twimg.com/responsive-web/client-web/main.5c6896a7263f0d9ba.js   (1.27 MB, 106 个操作)
```

```js
const mj = await (await fetch('https://abs.twimg.com/responsive-web/client-web/main.5c6896a7263f0d9ba.js')).text();
const pairs = [...mj.matchAll(/queryId:"([\w-]+)",operationName:"(\w+)"/g)];
const QID = Object.fromEntries(pairs.map(m => [m[2], m[1]]));
```

经典 qid 快照（2026-12）：

| Operation | queryId |
|---|---|
| `TweetDetail` | `JSFuBgYJEe9FMyB4P9XwwA` |
| `SearchTimeline` | `WcMk5GS1l9BTv_pVWxqS8A` |
| `UserByScreenName` | `AMIBMjtxEEATh4z8V9GtRg` |
| `UserTweets` | `E7eWBVGTMe_rk9nrEymkCQ` |
| `UserTweetsAndReplies` | `aQXjvQsOTuExO1EsFvyIaQ` |
| `TweetResultByRestId` | `U8lc5aomF5krJzZ9vJ9wxg` |

新版 x-web 的 qid（爬 `abs.twimg.com/x-web/x-web/assets/*.js` 的 Relay 编译产物，共 1835 个 chunk / 833 个操作）：

| Operation | queryId | 变量名风格 |
|---|---|---|
| `TweetDetail` | `SOkWoi8eL9IQW0dw1Z0Pjg` | focalTweetId + 9 个 `__relay_internal__pv__*` |
| `TweetResultByRestId` | `xBkKE4nKrQakPeV3-kd3Kg` | restId + 9 个 pv 变量 |
| `UserByScreenName` | `BKJFtpkeMOWKyNLeHcdMiQ` | **screenName**（不是 screen_name） |
| `UserTweets` | `y0CVHcOwo3uyyrOSecoclw` | screenName（不是 userId） |
| `UserOriginalsTimeline` | `BiAc51GbTBse9CTNo59n1w` | screenName |

### 5.4 四个目标操作实测 ★

条件：`https://x.com/i/api/graphql/<qid>/<Op>?variables=…&features=…` + guest token，经典 qid 与 x-web qid 都试。

| 操作 | 状态 | 结论 |
|---|---|---|
| **`UserByScreenName`**（经典 qid） | **200** ✅ | 可用：`{"screen_name":"…","withSafetyModeUserFields":true}` |
| UserByScreenName（x-web qid） | 200 ✅ | 可用：`{"screenName":"…"}`（新 schema） |
| **`TweetResultByRestId`**（经典 qid） | **200** ✅ | 可用：`{"tweetId":"…","withCommunity":false,"includePromotedContent":false,"withVoice":false}` |
| TweetResultByRestId（x-web qid） | 200 ✅ | 可用，但**必须补 9 个 `__relay_internal__pv__*` 变量** |
| **`TweetDetail`**（经典 `JSFuBg…`） | **404** ❌ | body 空、0 字节 |
| TweetDetail（x-web `SOkWoi…`） | **404** ❌ | 同上（qid+name 都在客户端 bundle 里验证过） |
| **`SearchTimeline`**（经典 `WcMk5…`） | **404** ❌ | 同上 |
| `UserTweets`（经典） | **200** ⚠️ | `instructions=[TimelineClearCache,TimelineTerminateTimeline]`，**时间线为空** |
| UserTweets（x-web，补 12 变量后 200） | 200 ⚠️ | 只回 `{"profile_with_replies_timeline_v2":{"id":"VGltZWxpbmU6…"}}`，**零 entry** |
| `UserOriginalsTimeline`（x-web） | 404 ❌ | — |
| legacy `/i/api/2/search/adaptive.json`、`/1.1/search/typeahead.json` | 404 ❌ | `{"message":"Sorry, that page does not exist","code":34}`（已下线） |

**404 语义辨析**：`<qid>/<Name>` 必须成对匹配。
- 有效 qid + 乱写 name（`xBkKE4…/FooBarBaz`）→ 404；
- 未知 qid → 404；
- qid 存在但契约不符 → 422 `GRAPHQL_VALIDATION_FAILED`（会明确报缺哪个变量）。

→ TweetDetail / SearchTimeline 的 404 = **对 guest 不可用（登录态专属）**，不是参数问题。

### 5.5 `x-client-transaction-id` 不是瓶颈（已实测排除）

用官方 npm 包 `x-client-transaction-id@0.3.3`（`fetchXDocument()` + `ClientTransaction.create()` +
`generateTransactionId('GET','/i/api/graphql/<qid>/<Op>')`，安装时 `npm config set proxy http://127.0.0.1:7897`）
生成**真实合法** tid（94 字符，源自 main.js + ondemand.s.<hash>.js 的 SVG 动画 bezier 取值，与 Lead 的结论一致）：

| 请求 | 带合法 tid | 不带 tid |
|---|---|---|
| `SearchTimeline` | 404 | 404 |
| `TweetDetail` | 404 | 404 |
| `UserByScreenName` / `TweetResultByRestId` | 200 | 200 |

→ **404 与签名头无关**，是权限层面（guest vs 登录）。给 Worker 移植 tid 只会白烧 CPU（isolate 里跑 bezier 解析很贵），**不建议**。

### 5.6 变量必须靠 422 逐个补（可复现技巧）

新 schema 把"功能开关"声明成 **LocalArgument**，必须放进 `variables`（不是 `features`）：

```js
// 反复读 422 的 errors[].path = ["variable","<name>"]，补进 variables 直到 200
for (let i = 0; i < 15; i++) {
  const r = await call(qid, name, vars);
  if (r.status === 200) break;
  const j = JSON.parse(r.text);
  const missing = (j.errors || []).map(e => e.path)
    .filter(p => Array.isArray(p) && p[0] === 'variable').map(p => p[1]);
  if (!missing.length) break;
  for (const k of missing) vars[k] = false;   // 这些开关给 false 即可
}
```

实测 `TweetResultByRestId`(x-web) 需 9 个 `__relay_internal__pv__*`；`UserTweets`(x-web) 需 12 个。**可硬编码**。

### 5.7 可直接复制的 curl（两个可用操作）

```bash
BEARER='AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs=1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA'
GT=$(curl -s -X POST 'https://api.x.com/1.1/guest/activate.json' -H "authorization: Bearer $BEARER" | sed 's/.*"guest_token":"\([0-9]*\)".*/\1/')

# 1) 用户资料
curl -s "https://x.com/i/api/graphql/AMIBMjtxEEATh4z8V9GtRg/UserByScreenName?variables=%7B%22screen_name%22%3A%22ItsMell326821%22%2C%22withSafetyModeUserFields%22%3Atrue%7D&features=%7B%22responsive_web_graphql_timeline_navigation_enabled%22%3Atrue%7D" \
  -H "authorization: Bearer $BEARER" -H "x-guest-token: $GT" -H 'x-twitter-active-user: yes' \
  -H 'x-twitter-client-language: en' -H 'content-type: application/json' | head -c 600

# 2) 单条推文（含 views / counts / media_entities2）
curl -s "https://x.com/i/api/graphql/U8lc5aomF5krJzZ9vJ9wxg/TweetResultByRestId?variables=%7B%22tweetId%22%3A%222124455279358247136%22%2C%22withCommunity%22%3Afalse%2C%22includePromotedContent%22%3Afalse%2C%22withVoice%22%3Afalse%7D&features=%7B%22view_counts_everywhere_api_enabled%22%3Atrue%7D" \
  -H "authorization: Bearer $BEARER" -H "x-guest-token: $GT" -H 'x-twitter-active-user: yes' \
  -H 'content-type: application/json' | head -c 600
```

---

## 6. 用户主页（`/u/:screenName`）

### 6.1 SSR 可用 ★

`GET https://x.com/ItsMell326821` → `200` / **170 KB**，时间线**就渲染在 HTML 里**：
`full_text` ×5、`entry_id` ×5、`pbs.twimg.com/media/` ×25。

| meta | 值 |
|---|---|
| `og:title` | Douyin cos (@ItsMell326821) on X |
| `og:description` | 31,172 followers · 3 following. Joined May 2026. See the latest conversations with @ItsMell326821 |
| `og:type` | profile |

→ 粉丝/关注/注册时间可从 `og:description` 正则抠：
```js
const m = /([\d,]+) followers · ([\d,]+) following · Joined (\w+ \d{4})/.exec(desc);
```
头像/banner 从 `pbs.twimg.com/profile_images/…`、`profile_banners/…` 取。

时间线结构：`entries[]` 每条是 `{entry_id:"tweet-<id>", content:{content:{tweet_results:{result:{…同 §3.6…}}}}}`。
Lead 版实现读的是 `data.user_result_by_screen_name.result.profile_user_originals_timeline.instructions`（pinned + 4 条），两者是同一批数据的不同挂载点，均可用。
⚠️ SSR 只给首屏（实测 5 条），**无 bottom cursor**。

### 6.2 GraphQL 用户资料可用 ✅

经典 schema：`data.user.result.{rest_id, legacy.{name,screen_name,description,location,url,created_at,followers_count,friends_count,profile_image_url_https,profile_banner_url,verified}, is_blue_verified}`；
x-web 新 schema：`core.{name,screen_name}` / `relationship_counts.{followers,following}` / `profile_bio.description` / `avatar.image_url` / `banner`。

### 6.3 用户时间线 GraphQL **不可用** ❌

`UserTweets` 200 但时间线空（§5.4）→ `/u/:name` 的推文列表**只能用 SSR**。

---

## 7. 搜索：未登录完全不可行

三重验证全失败：

1. **SSR**：`GET https://x.com/search?q=原神&f=live` → `200` 但只有 **32,049 B 空壳页**
   （`<title>X - The Everything App / X</title>`、`og:image` = `x-web/assets/og/default-og.*.jpg`），
   **零推文**（无 `full_text`、无 `entry_id`）。Top / Latest / 英文查询结果都一样。
2. **GraphQL**：`SearchTimeline`（`WcMk5GS1l9BTv_pVWxqS8A`）→ **404**，带不带合法 tid 都一样。
   新 x-web 的搜索操作（`SearchByRawQuery`、`GlobalTrendingSearchPostsLoggedOut`、
   `GlobalTrendingSearchTimelineLoggedOut`、`globalSearchTypeaheadQuery`、`recentSearchesUsersQuery`）逐个实测：
   全部 404；唯二 200 的 `GlobalTrendingSearchTimelineLoggedOut` / `GlobalTrendingTimelineLoggedOut`
   只回 `{"id":"VGltZWxpbmU6DADIAAA="}` + `Internal server error (…timeline.count)`，**零推文**。
3. **legacy**：`/i/api/2/search/adaptive.json`、`/1.1/search/typeahead.json` 均 `404 code:34`（已下线）。

→ **结论：SearchTimeline 必须登录 Cookie（`auth_token` + `ct0`）。纯 guest/SSR 方案做不了搜索。**
`/search` 路由建议：
- 方案 1（推荐）：页面保留搜索框，查询跳转 `https://x.com/search?q=<q>` 外链，本服务不做服务端搜索（或返回 501 + 说明）；
- 方案 2：只支持"按 id / 按用户"能力（syndication + SSR），不做关键词搜索；
- 方案 3（需 Lead 决策）：读 `.dev.vars` 的 `X_AUTH_TOKEN` + `X_CT0` 用登录态调 `SearchTimeline` —— 与"零依赖、不存凭证"定位冲突。

---

## 8. 对 CONTRACT 的映射建议（`src/xclient.js`）

主路径：**SSR relay JSON 为主 → syndication 降级 → GraphQL 只做补充**。

| CONTRACT 字段 | 首选来源 | 备注 |
|---|---|---|
| `Tweet.id` | relay `result.rest_id` | |
| `Tweet.createdAt` | `details.created_at_ms` → ISO | syndication: `created_at` 已是 ISO |
| `Tweet.text` | `details.full_text` + `display_text_range` 裁 t.co | |
| `Tweet.lang` | `legacy.lang` | qme |
| `author.name/screenName` | `core.user_results.result.core` | |
| `author.avatar` | `avatar.image_url` → `_normal.jpg` 换 `_400x400.jpg` | |
| `author.verified` | `verification.is_blue_verified` | |
| `stats.likes` | `counts.favorite_count` | synd: `favorite_count` |
| `stats.reposts` | `counts.retweet_count` | **synd 没有** |
| `stats.replies` | `counts.reply_count` | synd: `conversation_count` |
| `stats.views` | `views.count`（字符串 → 12.3K 缩写） | **synd 没有** |
| `media[].type` | `media_entities2[].type` | photo / video / animated_gif |
| `media[].src` | `media_url_https` 去扩展名 + `?format=jpg&name=large` | 视频取最大 bitrate mp4 |
| `media[].poster` | 视频：`media_url_https`（amplify_video_thumb） | |
| `media[].width/height` | `original_info` | |
| `media[].alt` | `ext_alt_text` | 常缺省 → "" |
| `quoted` | synd `quoted_tweet` / GraphQL `quoted_status_result` | |
| `replyTo` | `legacy.in_reply_to_screen_name` + `in_reply_to_status_id_str` | |
| `sensitive` | `legacy.possibly_sensitive` | |
| `TweetPage.replies` | relay `threaded_conversation_with_injections_v2` 的 `conversationthread-*` items | 只首屏 3 条线程，**无翻页** |
| `UserPage.user` | SSR `og:description` 正则 或 GraphQL `UserByScreenName` | |
| `UserPage.tweets` | SSR 用户页 `TimelineAddEntries.entries[]` | 首屏 5 条，无翻页 |
| `SearchPage` | **不可实现** → 501 / 外链 | 见 §7 |

媒体 URL 归一化（`proxyMediaUrl` 的输入都先过这层）：

```js
export function normalizeMediaUrl(raw, { format = 'jpg', name = 'large' } = {}) {
  const u = String(raw).replace(/&amp;/g, '&');
  const m = /^https?:\/\/pbs\.twimg\.com\/(media|amplify_video_thumb|profile_images|profile_banners|ext_tw_video_thumb)\/([^?]+?)(\.\w+)?(\?.*)?$/.exec(u);
  if (!m) return u;
  const [, seg, path, , query] = m;
  if (seg === 'media') return 'https://pbs.twimg.com/media/' + path + '?format=' + format + '&name=' + name;
  return 'https://pbs.twimg.com/' + seg + '/' + path + (query || '');
}
```

---

## 9. Cloudflare Worker 出网的坑（按已知规律，本机未验证）

| 风险 | 对策 |
|---|---|
| **IP 信誉** | Worker 出网是 Cloudflare 共享机房 IP，X 对机房 IP 的匿名 SSR 可能 403/429（本机住宅 IP + 代理稳定 200）→ 预留 `env.UPSTREAM_RELAY`，出问题切自建 relay |
| **爬虫 UA** | **403**（已实测）→ 用桌面 Chrome UA 或不带 UA |
| **set-cookie / guest token** | SSR 会下发 `guest_id`/`gt`；Worker 默认拿不到 set-cookie（需 `redirect:'manual'` 自解析）。SSR 无 cookie 也能 200，可忽略 |
| **CPU 上限** | SSR 页面 139 KB，`extractRelayPayloads` 是线性两遍扫描，CPU 可控；避免对 139 KB 跑回溯型重正则。免费版 50ms 建议把取数+解析放 `waitUntil` 暖缓存 |
| **Cache API** | SSR 是 `no-store` → 必须自己 `caches.default.put`（status 页 60–120s，媒体 7d） |
| **Range 请求** | `video.twimg.com` 支持 `Range`（实测 206）→ `/media/*` 要透传 `Range`/`Content-Range`，否则视频不能拖动 |
| **CORS** | syndication 上游只给 `https://platform.twitter.com` → Worker 自己写 `Access-Control-Allow-Origin` |
| **qid 轮换** | GraphQL qid 随发版变 → 运行时从 SSR 自愈（§3.5）比硬编码稳 |

---

## 10. 附录：本次实测关键数字

| 项目 | 值 |
|---|---|
| SSR status 页 | 139,780 B / 1.1 s / `no-store` |
| SSR 内嵌 payload | 2 个（焦点推文 + TweetDetail 回复时间线） |
| SSR 回复线程 | 3 个 `conversationthread-*` 模块 |
| SSR 用户页 | 170,025 B / 5 条推文 / 无 cursor |
| SSR search 页 | 32,049 B / **0 条推文** |
| syndication | 5,559 B / 4 个 mediaDetails / 60 s 缓存 |
| guest token | `api.x.com` 200 · `x.com/i/api` 403 |
| GraphQL 可用 | UserByScreenName ✅ · TweetResultByRestId ✅ |
| GraphQL 不可用 | TweetDetail 404 · SearchTimeline 404 · UserTweets 空时间线 |
| pbs.twimg.com | 无需 cookie · ACAO `*` · 7 d 缓存 · video.twimg.com Range 206 |
| probe 全量耗时 | ~25 s |

---

*本报告为只读侦察产物：仅写入 `research/x-api.md` 与 `research/probe.mjs`，未改动仓库其他文件。*
