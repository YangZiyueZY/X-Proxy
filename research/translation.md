# X 帖子翻译侦察：原生（Grok）与兜底

> 目标：给 Worker 增加「搜索/帖子详情自动显示译文」。侦察时间 2026-12-15，全部实测经本机代理
> `http://127.0.0.1:7897`，登录态 Cookie 取自 `.dev.vars`（本文与脚本都不含 Cookie 值）。
> 复跑：`NODE_USE_ENV_PROXY=1 HTTPS_PROXY=http://127.0.0.1:7897 node research/probe-translate.mjs`

## TL;DR

1. **X 原生翻译可用，而且不是 GraphQL，是一条 REST 接口**（没有 operationName / queryId / variables）：

   ```
   POST https://api.x.com/2/grok/translation.json
   content-type: application/json
   body: {"content_type":"POST","id":"<tweetId>","dst_lang":"zh"}
   ```

   - **必须是 `api.x.com`**：同路径 `https://x.com/2/grok/translation.json` 返回 **401 空 body**（实测）。
   - 鉴权与 GraphQL 相同：`authorization: Bearer <public web token>` + `cookie`（`X_COOKIE` 整串，
     或退化的 `auth_token=..; ct0=..` 也能用，已实测 200）+ `x-csrf-token: <ct0>` +
     `x-twitter-active-user: yes` + `x-twitter-client-language: en`。不需要 `x-client-transaction-id`，不需要 guest token。
   - **响应是 NDJSON 流**（`content-type` 为空）：每行一个 JSON，
     `{"result":{"content_type":"POST","text":"<增量片段>","entities":{...}}}`，
     失败行是 `{"error":{"code":10,"message":"..."}}`。**译文 = 按顺序拼接所有行的 `result.text`**：短文本常只有 1 行
      （`{"result":{"content_type":"POST","text":"极品","entities":{}}}`），稍长会分片（同一日文帖曾返回「极」+
      「品」两行，长文 3–6 行），实体（hashtags/urls/mentions）的 `indices` 指向拼接后的译文。
   - 目标语言：`dst_lang` 用 BCP-47 风格短码，实测 `zh` / `zh-CN` / `zh-Hans` / `en` / `ja` 全部 200 且译文正确；
     非法码返回 `{"error":{"code":10,...}}` + `{"error":{"code":60,"message":"No text found in the response"}}`。
     **不传 `dst_lang` 会按「查看者语言」翻**（实测同一日文帖无参数返回英文），所以一定要显式传。
   - 限流：8 连发（约 350 ms/次）全部 200，未见 429；单次 0.35–1.6 s（流式分片）。
   - 其它 content_type（同一接口）：`"BIO"`（id=userId，翻译个人简介，实测 200）、`"COMMUNITY_NOTE"`（id=noteId，不传 dst_lang）。
   - 未知 tweet id → **500** `{"errors":[{"message":"Internal error","code":131}]}`；无 Cookie/guest → **401 空 body**。

2. **SSR 预取拿不到译文**：`grok_translated_post_with_availability` 在登录与未登录页面里**恒为**
   `{"__typename":"ApiGrokTranslateResponse","is_available":false}`（连 `is_translatable:true` 的帖子也一样），
   relay feature `__relay_internal__pv__xclientsfeaturestranslationgroktranslatedpostenabledrelayprovider` 虽然是
   `true`，但 SSR 不内联 `data` 字段 → **没有「让 SSR 直接返回译文」的开关**，只能主动调接口。

3. **兜底用 Google 免 key 端点，实测全部可用**（无需 headers，10 连发 200）：
   - 单条：`GET https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=zh-CN&dt=t&q=...`
     → `[[["译文","原文",...]],null,"en",...]`，译文在 `json[0][*][0]`（可能被切成多段，需拼接）。
   - **多条批量（推荐）**：`GET/POST https://translate.googleapis.com/translate_a/t?client=gtx&sl=auto&tl=zh-CN&q=a&q=b`
     → `[["译文A","en"],["译文B","en"]]`，一条 q 时也是数组套一个元素 `[["译文","en"]]`。
   - 长文可 POST 表单 `content-type: application/x-www-form-urlencoded;charset=UTF-8` + `q=<encodeURIComponent(text)>`
     （实测 2219 字符 GET/POST 都 200，GET URL 过长时用 POST）。
   - `https://clients5.google.com/translate_a/t?client=dict-chrome-ex` 与上面返回结构完全一致，可作备用域名。

---

## 1. 侦察过程（怎么找到的）

x-web 登录态入口 `https://abs.twimg.com/x-web/x-web/entry-client-2W4vCR-E.js`，chunk 在
`https://abs.twimg.com/x-web/x-web/assets/<hash>.js`。**递归爬完**（先从入口的 `__vite__mapDeps` 数组 + `from"./assets/x.js"`
+ `import("./x.js")` 抽依赖，再 BFS，并发 12）共落盘 **1858 个 chunk**（缓存 `/tmp/tr-chunks-all/`），
其中 204 个含 `translat`、29 个含 `grok_translat`。

命中链条：

1. 大量 chunk 里是 **Relay 规范化 fragment**（渲染层），形如
   `{condition:"__relay_internal__pv__xclientsfeaturestranslationgroktranslatedpostenabledrelayprovider",
   kind:"Condition",passingValue:!0,selections:[{concreteType:"ApiGrokTranslateResponse",
   name:"grok_translated_post_with_availability",selections:[{name:"is_available"},{concreteType:"ApiGrokTranslateData",name:"data",...}]}]}`
   —— 只有字段结构，**没有任何 operationName/queryId**（说明不是 GraphQL op，而是普通字段 + 一条 REST 调用）。
2. `assets/DbiUcTMA.js` 里是真正的实现（唯一含 `/2/grok/translation.json` 的 chunk）：

   ```js
   // 请求体构造
   function De(e){switch(e.kind){
     case $.Post: return {content_type:"POST", id:e.postId, dst_lang:e.dstLang};
     case $.Note: return {content_type:"COMMUNITY_NOTE", id:e.noteId};
     case $.Bio:  return {content_type:"BIO",  id:e.userId, dst_lang:e.dstLang};
   }}
   // 调用
   let t = pe("/2/grok/translation.json",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(De(e))},Se);
   ```

   `Se = oneOf([{result: <POST|POLL|BIO|COMMUNITY_NOTE 联合>},{error:{code,message}}])`，
   result 的字段是 `{content_type, text, entities:{hashtags,symbols,timestamps,urls,user_mentions}}`（POLL 额外有 index），
   COMMUNITY_NOTE 额外有 `rich_text_entities`。响应按行解析（`ue()` 里按 `\n` 切行、单行上限 1 MiB、
   首 token 超时 10 s、片间超时 5 s），确认是 **JSON Lines 流**。
3. 旁证：UI 文案 `Show translation` / `Show original` / `Retry` / `Unable to fetch translation` /
   `Translated from {language}` / `Translating` 都在这个 chunk 里；`source_language` 走 Relay InlineData fragment
   `sourceLanguageName_translation`（只用于显示「Translated from X」，不参与请求）。

## 2. 原生翻译：完整配方

### 2.1 curl

```bash
curl -sS -x http://127.0.0.1:7897 'https://api.x.com/2/grok/translation.json' \
  -H "authorization: Bearer $BEARER" \
  -H "cookie: $X_COOKIE" \
  -H "x-csrf-token: $CT0" \
  -H 'x-twitter-active-user: yes' \
  -H 'x-twitter-client-language: en' \
  -H 'content-type: application/json' \
  --data '{"content_type":"POST","id":"2124457936911270146","dst_lang":"zh"}'
```

返回（原文日文「極品」，NDJSON 两行）：

```json
{"result":{"content_type":"POST","text":"极"}}
{"result":{"content_type":"POST","text":"品"}}
```

### 2.2 JS（Worker 里照抄即可）

```js
async function grokTranslate(ctx, tweetId, dstLang = 'zh') {
  const res = await fetch('https://api.x.com/2/grok/translation.json', {
    method: 'POST',
    headers: await authHeaders(ctx),            // 已有：Bearer + cookie + ct0 + x-twitter-*
    body: JSON.stringify({ content_type: 'POST', id: String(tweetId), dst_lang: dstLang }),
  });
  if (res.status === 401) throw new Error('translate_requires_auth');
  if (!res.ok) throw new Error('translate_upstream_' + res.status);
  let text = '', sourceLang = null;
  const reader = res.body.getReader();          // 也可以 await res.text() 再按 \n 切
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split('\n'); buf = lines.pop();
    for (const line of lines) {
      if (!line.trim()) continue;
      const j = JSON.parse(line);
      if (j.error) throw new Error('grok_error_' + j.error.code + ':' + j.error.message);
      if (j.result) { text += j.result.text || ''; sourceLang = j.result.source_language ?? sourceLang; }
    }
  }
  return { text, sourceLang };
}
```

> 实测 Worker 侧注意：`authHeaders(ctx)` 里已经有 `content-type` 之外的头部，**无需**再补 `authorization`
> 若用 `X_AUTH_TOKEN+X_CT0` 两个 secret 也要带上完整 `cookie`。`res.text()` 一次读完最省 CPU，
> 但它是流式分片响应，**必须处理分片拼接**（不要只取第一行，第一行常常只有 1–2 个字）。
> Worker 单请求 CPU 预算友好：分片总字节 < 10 KB（实测 227–700 B），耗时由上游决定。

### 2.3 字段路径 / 错误码

| 项 | 路径 / 值 |
|---|---|
| 译文 | 每行 `result.text`，按行序 `+` 拼接 |
| 内容类型回显 | `result.content_type`（`POST`/`POLL`/`BIO`/`COMMUNITY_NOTE`） |
| 实体 | `result.entities.{hashtags,symbols,timestamps,urls,user_mentions}[].indices`（对应译文下标） |
| 语言非法/缺失 | `{"error":{"content_type":"POST","code":10,"message":"Destination language not specified or invalid"}}` |
| 无文本可翻 | `{"error":{"code":60,"message":"No text found in the response"}}` |
| id 不存在 | HTTP **500** `{"errors":[{"message":"Internal error","code":131}]}` |
| 未登录/无 Cookie | HTTP **401**，body 为空 |
| 错误的 host | `x.com/2/grok/translation.json` → **401 空 body**（换成 `api.x.com` 即 200） |

实测语言矩阵（同一日文帖 → 不同目标语言）：

| dst_lang | 结果 |
|---|---|
| `zh` | 极品 |
| `zh-CN` | 极品 |
| `zh-Hans` | 极品 |
| `en` | Top-tier |
| `ja`（原文语言） | 極品（返回原文） |
| `klingon` | code 10 + code 60 |
| 省略 | 按查看者语言（返回英文） |

## 3. SSR 证据（为什么不能靠 SSR 预取）

`GET https://x.com/i/status/2124455279358247136`（带 Cookie，不带 Bearer，HTML 头）：

- 登录态：200，217 KB，内联数据里 `grok_translated_post_with_availability` 出现 4+ 次，**全部**
  `{"__typename":"ApiGrokTranslateResponse","is_available":false}`，其中一条所在推文 `is_translatable:true`。
- 未登录：200，138 KB，同样的 `is_available:false`。
- 页面里的 relay features 确实带 `__relay_internal__pv__xclientsfeaturestranslationgroktranslatedpostenabledrelayprovider:true`
  与 `...noteautotranslationenabled...:true`、`__relay_internal__pv__timelineuserbioautotranslationrelayprovider`
  —— 但它们只影响「是否请求这个字段」，字段本身仍要客户端再调一次接口（`is_available` 只是预告可用性，
  实测该账号/地区即便 `is_available:false`，直接打 REST 仍成功）。
- 结论：**SSR 只能告诉我们「这条能不能翻」，不能给出译文**；要译文必须打 `/2/grok/translation.json`。
- 附带发现：SSR 推文节点有 `is_translatable` 布尔（登录态更完整），可用来决定是否显示「翻译」按钮；
  未登录 SSR 也有该字段，但值更保守。

## 4. 兜底方案对比（全部经 7897 实测）

| 方案 | URL | 需 key | 返回值 | 批量 | 实测 |
|---|---|---|---|---|---|
| Google gtx single | `GET translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=zh-CN&dt=t&q=...` | 否 | `[[["译文","原文",null,null,10]],null,"en",...]`，译文 `j[0][i][0]` 拼接 | 否 | 200，1.1 s（首次）、0.4 s |
| **Google gtx /t** | `GET translate.googleapis.com/translate_a/t?client=gtx&sl=auto&tl=zh-CN&q=a&q=b` | 否 | `[["译文A","en"],["译文B","en"]]`（单条也是数组） | **是（多 q）** | 200，0.13–0.24 s |
| Google clients5 /t | `GET clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto&tl=zh-CN&q=...` | 否 | 同上 | 是 | 200，0.24 s |
| Google POST 表单 | 同上 URL（去掉 q），body `q=<encodeURIComponent(text)>`，`content-type: application/x-www-form-urlencoded;charset=UTF-8` | 否 | 同上 | 是 | 2219 字符 200 |
| Bing / DeepL | `api-edge.cognitive.microsofttranslator.com` / `api-free.deepl.com` | **需要 key** | — | — | 未实测（无 key，不做推荐） |

- 10 连发 Google `/t` 全部 200，未见 429；**不带 UA 也 200**（其中一个用例故意没带 UA）。
- 从 Cloudflare 出口调用：无法在本机模拟，但 `translate.googleapis.com` / `clients5.google.com` 都是 Google 全球
  anycast，Worker 直连通常可用；如遇区域性问题可把该请求也走 `env.UPSTREAM_RELAY`（`fetchUpstream` 已支持）。
- 长度：单次 q 建议 ≤ 2 KB（GET）；长 note-tweet 用 POST 表单。多帖时把每条帖子作为独立 `q`
  一次请求拿全部译文，比逐条请求省 CPU/配额。

## 5. 建议的实现策略（给 Lead）

1. 主路径：帖子详情/搜索结果里对「语言 != 界面语言」的帖子调用原生 Grok 翻译（`dst_lang` 由用户偏好决定，默认 `zh`）。
   服务端渲染时直接带上译文，或提供 `/api/translate?tweet=<id>&to=zh` 供前端按需点击。
2. 判定是否翻译：优先用 SSR `legacy.lang`（或 GraphQL `legacy.lang`）与目标语言比较；`is_translatable`
   可作为附加信号（为 false 时仍可翻，实测能成功，别据此阻止）。
3. 失败/限流时：捕获 401/429/500 与 `code!=0`，**回退 Google `/translate_a/t` 批量**；再失败就显示原文 +
   一行提示（「翻译暂不可用，已显示原文」），符合用户要求「不准/限流时告知用户并显示原文」。
4. 缓存：译文结果按 `tweetId + dst_lang` 缓存（Cache API 或内存 LRU）60–300 s；同一页面多条帖子合并成一次
   Google 批量请求（原生接口只能一次一条，8 条帖子 = 8 次调用，注意 CPU/时延，并发 4–6 即可）。
5. 不要对同一条帖子高频重试；原生接口 8 连发正常但未测更高频，建议每页最多翻 10 条、串行 + 小并发。

## 6. 坑

- `x.com/2/grok/translation.json` **不通**（401），只有 `api.x.com` 的这条路由转发到 Grok 后端。
- 响应是**分片流**：只取第一行会得到「极」这种半截译文；必须拼接到底。`res.json()` 会直接抛错（多行 JSON）。
- `content-type` 响应头为空，别用 `content-type` 判成功，用 `res.ok`。
- 不传 `dst_lang` 不报错但按查看者语言翻（不可控），务必显式传。
- 非法 `dst_lang` 是 **HTTP 200 + error 行**，别只看状态码；`code:60`（No text found）常与 `code:10` 成对出现。
- 未知 id 是 **500** 而不是 404。
- 帖文纯 hashtag/emoji 时译文 == 原文（`code:60` 或原样返回），属正常，不要当失败重试。
- 侦察 chunk 时注意：资产名可能以 `-` 开头（如 `-qai9Qg3.js`），shell 里 `grep ... *.js` 会被当成选项，
  要用 `./*.js`；`grep -i` 才能命中 `ApiGrokTranslateResponse` 这类驼峰。
- Relay fragment 里有 `preview_translation` / `localized_source_language` / `translation` 字段名，
  **但 SSR 里 `is_available:false` 时整个 `data` 缺失**，别指望从 SSR 直接读译文。