/** API 文档页（服务端渲染，可直接分享给外部调用方） */

import { renderLayout, escapeHtml, escapeAttr } from "./layout.js";

function code(text) {
  return "<pre class=\"docs-code\" tabindex=\"0\"><code>" + escapeHtml(text) + "</code></pre>";
}

function params(items) {
  return (
    '<ul class="docs-params">' +
    items
      .map(
        (it) =>
          "<li><code>" + escapeHtml(it.name) + "</code>" +
          (it.required ? ' <span class="docs-pill">必需</span>' : "") +
          " — " + escapeHtml(it.desc) + "</li>",
      )
      .join("") +
    "</ul>"
  );
}

/**
 * @param {{origin?: string, searchEnabled?: boolean}} [options]
 */
export function renderDocsPage(options = {}) {
  const origin = (options.origin || "").replace(/\/$/, "");
  const base = origin || "https://<你的域名>";

  const body = `
    <div class="page-top"><a class="back-link" href="/">← 首页</a></div>

    <div class="card card--pad">
      <h1 style="margin:0;font-size:22px;letter-spacing:-.02em">X Proxy API</h1>
      <p class="docs-hero">
        只读的 X（Twitter）数据接口：帖子、回复串、用户主页、搜索、媒体代理。
        全部 <code>GET</code>，返回 <code>application/json</code>（媒体代理除外），支持任意来源浏览器调用（CORS <code>*</code>）。
        本页所有示例都基于 <code>${escapeHtml(base)}</code>。
      </p>
    </div>

    <section class="docs-section">
      <h2>端点总览</h2>
      <div class="card">
        <table class="docs-table">
          <thead><tr><th>端点</th><th>说明</th></tr></thead>
          <tbody>
            <tr><td><code>GET /api/tweet/:id</code></td><td>单条帖子 + 首页回复（约 36 条）</td></tr>
            <tr><td><code>GET /api/tweet/:id/replies?cursor=</code></td><td>回复翻页（cursor 来自上一页）</td></tr>
            <tr><td><code>GET /api/user/:screenName</code></td><td>用户资料 + 最近帖子</td></tr>
            <tr><td><code>GET /api/search?q=</code></td><td>搜索 Latest / Top，支持 cursor 翻页</td></tr>
            <tr><td><code>GET /media/:host/:path</code></td><td>媒体代理（pbs / video / abs），支持 Range</td></tr>
            <tr><td><code>GET /health</code></td><td>健康检查</td></tr>
          </tbody>
        </table>
      </div>
    </section>

    <section class="docs-section">
      <h2>1 · 单条帖子</h2>
      <p class="section-desc"><code>GET /api/tweet/:id</code> — id 为 15~25 位数字。</p>
      ${code(
        "curl '" + base + "/api/tweet/2124455279358247136'",
      )}
      ${code(
        "fetch('" + base + "/api/tweet/2124455279358247136')\n" +
          "  .then(r => r.json())\n" +
          "  .then(({ tweet, replies }) => {\n" +
          "    console.log(tweet.author.screenName, tweet.text);\n" +
          "    tweet.media.forEach(m => console.log(m.type, m.src));\n" +
          "    console.log('回复', replies.length);\n" +
          "  });",
      )}
      ${code(
        "{\n" +
          '  "tweet": {\n' +
          '    "id": "2124455279358247136",\n' +
          '    "url": "https://x.com/ItsMell326821/status/2124455279358247136",\n' +
          '    "createdAt": "2026-11-22T10:49:43.000Z",\n' +
          '    "text": "#二次元 #cosplay #原神 #茜特菈莉",\n' +
          '    "author": { "name": "Douyin cos", "screenName": "ItsMell326821", "avatar": "/media/...", "verified": false },\n' +
          '    "stats": { "replies": 8, "reposts": 43, "likes": 2150, "quotes": 0, "views": "50.2K" },\n' +
          '    "media": [{ "type": "photo", "src": "/media/pbs.twimg.com/media/...?format=jpg&name=large", "width": 1080, "height": 1935 }]\n' +
          "  },\n" +
          '  "replies": [ /* 同 Tweet 结构 */ ],\n' +
          '  "source": "ssr"\n' +
          "}",
      )}
      <p class="docs-note">媒体字段 <code>src</code>/<code>poster</code> 是站内相对路径，外部调用请自行拼接站点域名。</p>
      <p class="section-desc" style="margin-top:14px">
        <strong>回复翻页</strong>：<code>repliesCursor</code> 非空时，用它请求
        <code>/api/tweet/:id/replies?cursor=…</code> 拿下一页（X 每页约 36 条，可连续翻）。
      </p>
      ${code(
        "curl '" + base + "/api/tweet/2118553962706055661/replies'\n" +
          "# => { \"replies\": [...], \"cursor\": \"DAAKCgAB...\" }\n" +
          "curl '" + base + "/api/tweet/2118553962706055661/replies?cursor=DAAKCgAB...'",
      )}
    </section>

    <section class="docs-section">
      <h2>2 · 用户主页</h2>
      <p class="section-desc"><code>GET /api/user/:screenName</code> — 不带 @。登录态下每页 20 条，支持 <code>cursor</code> 翻页。</p>
      ${params([
        { name: "cursor", desc: "上一页返回的 cursor，用于加载更早的帖子" },
      ])}
      ${code(
        "curl '" + base + "/api/user/ItsMell326821'",
      )}
      ${code(
        "{\n" +
          '  "user": { "id": "2050648140106313728", "name": "Douyin cos", "screenName": "ItsMell326821",\n' +
          '            "followers": 31172, "following": 3, "tweets": 441, "joinedAt": "2026-05-01T00:00:00.000Z" },\n' +
          '  "tweets": [ /* Tweet[] */ ],\n' +
          '  "source": "ssr"\n' +
          "}",
      )}
    </section>

    <section class="docs-section">
      <h2>3 · 搜索</h2>
      <p class="section-desc">
        <code>GET /api/search</code> — 返回结构与 <code>/api/tweet</code> 里的 Tweet 一致。
        ${options.searchEnabled === false
          ? "当前实例未配置登录 Cookie，搜索会返回 <code>401 search_requires_auth</code>。"
          : "当前实例已配置登录 Cookie，可直接使用。"}
      </p>
      ${params([
        { name: "q", required: true, desc: "关键词，支持 #话题、@用户、from:user 等 X 搜索语法" },
        { name: "f", desc: "latest（默认）| top" },
        { name: "cursor", desc: "上一页返回的 cursor，用于翻页" },
        { name: "pages", desc: "一次抓几页（1–5，默认 2），单页固定 20 条，X 不支持更大 count" },
      ])}
      ${code(
        "curl '" + base + "/api/search?q=%E5%8E%9F%E7%A5%9E&f=latest'",
      )}
      ${code(
        "{\n" +
          '  "query": "原神", "product": "Latest",\n' +
          '  "tweets": [ /* Tweet[] */ ],\n' +
          '  "cursor": "DAADDAABCgAB...",\n' +
          '  "source": "graphql"\n' +
          "}",
      )}
      <p class="docs-note">
        单页固定 20 条（X 服务端限制，<code>count</code> 传更大也无效）。默认一次合并 2 页约 40 条，
        需要更多就用 <code>cursor</code> 继续翻：<code>/api/search?q=原神&amp;cursor=...</code>。
      </p>
    </section>

    <section class="docs-section">
      <h2>4 · 媒体代理</h2>
      <p class="section-desc">
        <code>GET /media/:host/:path</code> — 只允许 <code>pbs.twimg.com</code>、<code>video.twimg.com</code>、<code>abs.twimg.com</code>。
        透传图片/视频字节、<code>Content-Type</code> 与 <code>Range</code>（视频可拖动、可分段下载）。
      </p>
      ${code(
        "curl -o cover.jpg '" + base + "/media/pbs.twimg.com/media/HXuUxrmakAAW0PQ?format=jpg&name=large'\n" +
          "# 视频分段（返回 206 + Content-Range）\n" +
          "curl -r 0-1048575 -o part.mp4 '" + base + "/media/video.twimg.com/amplify_video/.../vid/avc1/720x1280/xxx.mp4?tag=29'",
      )}
      ${params([
        { name: "host", required: true, desc: "白名单域名" },
        { name: "path", required: true, desc: "原始路径（含 query），与 X 上的 URL 一致" },
      ])}
      <p class="docs-note">图片默认缓存 1 天（<code>Cache-Control: public, max-age=86400, immutable</code>）；带 <code>Range</code> 的请求不缓存。</p>
    </section>

    <section class="docs-section">
      <h2>5 · 错误与状态码</h2>
      <div class="card">
        <table class="docs-table">
          <thead><tr><th>HTTP</th><th>code</th><th>含义</th></tr></thead>
          <tbody>
            <tr><td>400</td><td><code>bad_id</code> / <code>bad_query</code></td><td>参数不合法（ID 非数字、q 为空）</td></tr>
            <tr><td>401</td><td><code>search_requires_auth</code></td><td>本实例未配置搜索用 Cookie</td></tr>
            <tr><td>404</td><td><code>not_found</code></td><td>帖子/用户不存在或不可见</td></tr>
            <tr><td>429</td><td><code>rate_limited</code></td><td>上游 X 限流，稍后重试</td></tr>
            <tr><td>502</td><td><code>all_channel_failed</code></td><td>SSR 与 syndication 均失败</td></tr>
            <tr><td>504</td><td><code>network</code></td><td>连接上游超时</td></tr>
          </tbody>
        </table>
      </div>
      ${code(
        "{\n" +
          '  "status": 404,\n' +
          '  "error": "not_found",\n' +
          '  "message": "帖子不存在或不可见"\n' +
          "}",
      )}
    </section>

    <section class="docs-section">
      <h2>6 · 缓存与调用建议</h2>
      <ul class="docs-params">
        <li><code>Cache-Control</code>：JSON 60s、HTML 120s、媒体 86400s；同一 URL 命中时会带 <code>x-proxy-cache: HIT</code>。</li>
        <li>请自带缓存/去重，避免对同一帖子高频轮询；本代理会透传上游 <code>429</code>。</li>
        <li>对外分享时建议只暴露域名根路径，接口本身不区分来源（CORS 全开）。</li>
      </ul>
    </section>

    <section class="docs-section">
      <h2>7 · 一句话开始</h2>
      ${code(
        "<script type=\"module\">\n" +
          "  const res = await fetch('" + base + "/api/search?q=原神');\n" +
          "  const data = await res.json();\n" +
          "  document.body.textContent = data.tweets.map(t => t.text).join('\\n');\n" +
          "</script>",
      )}
    </section>
  `;

  return renderLayout({
    title: "API 文档",
    description: "X Proxy 的只读 JSON API：帖子、回复、用户、搜索与媒体代理的调用说明。",
    nav: "docs",
    body,
  });
}
