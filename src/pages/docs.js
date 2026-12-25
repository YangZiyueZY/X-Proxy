/**
 * src/pages/docs.js
 * API 文档页（服务端渲染，可直接分享给外部调用方）。
 * 中/英双语：正文、表头、说明、代码注释、title/description 全部走 i18n；
 * 代码示例里的站点域名来自 options.origin（已转义）。
 *
 * 说明：docs.* 字典值是可信 HTML（含 <code>/<strong>），由本文件直接拼进页面；
 * {base} 在传入前已 escapeHtml。不要把这些 key 用在用户输入上。
 */

import { escapeAttr, escapeHtml, renderLayout } from "./layout.js";
import { normalizeUiLang, t } from "./i18n.js";

function code(text) {
  return '<pre class="docs-code" tabindex="0"><code>' + escapeHtml(text) + "</code></pre>";
}

function params(items, lang) {
  return (
    '<ul class="docs-params">' +
    items
      .map(
        (it) =>
          "<li><code>" + escapeHtml(it.name) + "</code>" +
          (it.required
            ? ' <span class="docs-pill">' + escapeHtml(t(lang, "docs.required")) + "</span>"
            : "") +
          " — " + escapeHtml(it.desc) + "</li>"
      )
      .join("") +
    "</ul>"
  );
}

/**
 * @param {{origin?: string, searchEnabled?: boolean, lang?: 'zh'|'en'}} [options]
 */
export function renderDocsPage(options = {}) {
  const lang = normalizeUiLang(options.lang);
  const origin = (options.origin || "").replace(/\/$/, "");
  const base = origin || t(lang, "docs.basePlaceholder");
  const baseEsc = escapeHtml(base);
  const t0 = function (key, vars) {
    return t(lang, key, vars);
  };

  const body = `
    <div class="page-top"><a class="back-link" href="/">← ${escapeHtml(t0("nav.home"))}</a></div>

    <div class="card card--pad">
      <h1 style="margin:0;font-size:22px;letter-spacing:-.02em">X Proxy API</h1>
      <p class="docs-hero">${t0("docs.hero.body", { base: baseEsc })}</p>
    </div>

    <section class="docs-section">
      <h2>${escapeHtml(t0("docs.overview"))}</h2>
      <div class="card">
        <table class="docs-table">
          <thead><tr><th>${escapeHtml(t0("docs.th.endpoint"))}</th><th>${escapeHtml(t0("docs.th.description"))}</th></tr></thead>
          <tbody>
            <tr><td><code>GET /api/tweet/:id</code></td><td>${escapeHtml(t0("docs.ep.tweet"))}</td></tr>
            <tr><td><code>GET /api/tweet/:id/replies?cursor=</code></td><td>${escapeHtml(t0("docs.ep.replies"))}</td></tr>
            <tr><td><code>GET /api/user/:screenName</code></td><td>${escapeHtml(t0("docs.ep.user"))}</td></tr>
            <tr><td><code>GET /api/search?q=</code></td><td>${escapeHtml(t0("docs.ep.search"))}</td></tr>
            <tr><td><code>GET /media/:host/:path</code></td><td>${escapeHtml(t0("docs.ep.media"))}</td></tr>
            <tr><td><code>GET /health</code></td><td>${escapeHtml(t0("docs.ep.health"))}</td></tr>
            <tr><td><code>POST /api/translate</code></td><td>${escapeHtml(t0("docs.ep.translate"))}</td></tr>
            <tr><td><code>GET /settings</code></td><td>${escapeHtml(t0("docs.ep.settings"))}</td></tr>
          </tbody>
        </table>
      </div>
    </section>

    <section class="docs-section">
      <h2>${escapeHtml(t0("docs.s1.title"))}</h2>
      <p class="section-desc">${t0("docs.s1.desc")}</p>
      ${params([
        { name: "sensitive", desc: t0("docs.param.sensitiveApi") },
        { name: "include_sensitive", desc: t0("docs.param.includeSensitive") },
      ], lang)}
      ${code("curl '" + base + "/api/tweet/2124455279358247136'")}
      ${code(
        "fetch('" + base + "/api/tweet/2124455279358247136')\n" +
          "  .then(r => r.json())\n" +
          "  .then(({ tweet, replies }) => {\n" +
          "    console.log(tweet.author.screenName, tweet.text);\n" +
          "    tweet.media.forEach(m => console.log(m.type, m.src));\n" +
          "    console.log('" + t0("docs.code.replies") + "', replies.length);\n" +
          "  });"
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
          '    "media": [{ "type": "photo", "src": "/media/pbs.twimg.com/media/...?format=jpg&name=large",\n' +
          '                "poster": null, "original": "/media/pbs.twimg.com/media/...?format=jpg&name=4096x4096",\n' +
          '                "width": 1080, "height": 1935, "alt": "" }],\n' +
          '    "sensitive": false\n' +
          "  },\n" +
          '  "replies": [ /* ' + t0("docs.sample.sameTweet") + " */ ],\n" +
          '  "source": "ssr",\n' +
          '  "sensitiveFilter": "show",\n' +
          '  "filteredSensitive": 0\n' +
          "}"
      )}
      <p class="docs-note">${t0("docs.s1.note")}</p>
      <p class="section-desc" style="margin-top:14px">${t0("docs.s1.mediaDesc")}</p>
      ${code(
        "{\n" +
          '  "type": "video",\n' +
          '  "src": "/media/video.twimg.com/amplify_video/.../vid/avc1/720x1308/xxx.mp4?tag=29",\n' +
          '  "poster": "/media/pbs.twimg.com/amplify_video_thumb/...?format=jpg&name=large",\n' +
          '  "original": "/media/video.twimg.com/amplify_video/.../vid/avc1/1408x2560/xxx.mp4?tag=29",\n' +
          '  "width": 1408, "height": 2560, "alt": "", "durationMs": 12833\n' +
          "}"
      )}
      <p class="section-desc" style="margin-top:14px">${t0("docs.s1.repliesDesc")}</p>
      ${params([
        { name: "cursor", desc: t0("docs.param.cursor") },
        { name: "sensitive", desc: t0("docs.param.sensitiveApi") },
        { name: "include_sensitive", desc: t0("docs.param.includeSensitive") },
      ], lang)}
      ${code(
        "curl '" + base + "/api/tweet/2118553962706055661/replies'\n" +
          "# => { \"replies\": [...], \"cursor\": \"DAAKCgAB...\", \"sensitiveFilter\": \"show\", \"filteredSensitive\": 0 }\n" +
          "curl '" + base + "/api/tweet/2118553962706055661/replies?cursor=DAAKCgAB...'"
      )}
    </section>

    <section class="docs-section">
      <h2>${escapeHtml(t0("docs.s2.title"))}</h2>
      <p class="section-desc">${t0("docs.s2.desc")}</p>
      ${params([
        { name: "cursor", desc: t0("docs.param.cursor") },
        { name: "sensitive", desc: t0("docs.param.sensitiveApi") },
        { name: "include_sensitive", desc: t0("docs.param.includeSensitive") },
      ], lang)}
      ${code("curl '" + base + "/api/user/ItsMell326821'")}
      ${code(
        "{\n" +
          '  "user": { "id": "2050648140106313728", "name": "Douyin cos", "screenName": "ItsMell326821",\n' +
          '            "followers": 31172, "following": 3, "tweets": 441, "joinedAt": "2026-05-01T00:00:00.000Z" },\n' +
          '  "tweets": [ /* Tweet[] */ ],\n' +
          '  "source": "ssr",\n' +
          '  "sensitiveFilter": "show", "filteredSensitive": 0\n' +
          "}"
      )}
      <p class="docs-note">${t0("docs.s2.note")}</p>
    </section>

    <section class="docs-section">
      <h2>${escapeHtml(t0("docs.s3.title"))}</h2>
      <p class="section-desc">
        ${t0("docs.s3.desc")}
        ${options.searchEnabled === false ? t0("docs.s3.authOff") : t0("docs.s3.authOn")}
      </p>
      ${params([
        { name: "q", required: true, desc: t0("docs.param.q") },
        { name: "f", desc: t0("docs.param.f") },
        { name: "cursor", desc: t0("docs.param.cursor") },
        { name: "pages", desc: t0("docs.param.pages") },
        { name: "sensitive", desc: t0("docs.param.sensitiveApi") },
        { name: "include_sensitive", desc: t0("docs.param.includeSensitive") },
      ], lang)}
      ${code("curl '" + base + "/api/search?q=%E5%8E%9F%E7%A5%9E&f=latest'")}
      ${code(
        "{\n" +
          '  "query": "原神", "product": "Latest",\n' +
          '  "tweets": [ /* Tweet[] */ ],\n' +
          '  "cursor": "DAADDAABCgAB...",\n' +
          '  "source": "graphql",\n' +
          '  "sensitiveFilter": "show", "filteredSensitive": 0\n' +
          "}"
      )}
      <p class="docs-note">${t0("docs.s3.note")}</p>
    </section>

    <section class="docs-section">
      <h2>${escapeHtml(t0("docs.s4.title"))}</h2>
      <p class="section-desc">${t0("docs.s4.desc")}</p>
      ${code(
        "curl -o cover.jpg '" + base + "/media/pbs.twimg.com/media/HXuUxrmakAAW0PQ?format=jpg&name=large'\n" +
          "# " + t0("docs.code.rangeComment") + "\n" +
          "curl -r 0-1048575 -o part.mp4 '" + base + "/media/video.twimg.com/amplify_video/.../vid/avc1/720x1280/xxx.mp4?tag=29'"
      )}
      ${params([
        { name: "host", required: true, desc: t0("docs.param.host") },
        { name: "path", required: true, desc: t0("docs.param.path") },
      ], lang)}
      <p class="docs-note">${t0("docs.s4.note")}</p>
    </section>

    <section class="docs-section">
      <h2>${escapeHtml(t0("docs.s5.title"))}</h2>
      <div class="card">
        <table class="docs-table">
          <thead><tr><th>${escapeHtml(t0("docs.th.http"))}</th><th>${escapeHtml(t0("docs.th.code"))}</th><th>${escapeHtml(t0("docs.th.meaning"))}</th></tr></thead>
          <tbody>
            <tr><td>400</td><td><code>bad_id</code> / <code>bad_query</code></td><td>${escapeHtml(t0("docs.err.badRequest"))}</td></tr>
            <tr><td>401</td><td><code>search_requires_auth</code></td><td>${escapeHtml(t0("docs.err.auth"))}</td></tr>
            <tr><td>404</td><td><code>not_found</code></td><td>${escapeHtml(t0("docs.err.notFound"))}</td></tr>
            <tr><td>429</td><td><code>rate_limited</code></td><td>${escapeHtml(t0("docs.err.rateLimited"))}</td></tr>
            <tr><td>502</td><td><code>all_channel_failed</code></td><td>${escapeHtml(t0("docs.err.allFailed"))}</td></tr>
            <tr><td>504</td><td><code>network</code></td><td>${escapeHtml(t0("docs.err.network"))}</td></tr>
          </tbody>
        </table>
      </div>
      ${code(
        "{\n" +
          '  "status": 404,\n' +
          '  "error": "not_found",\n' +
          '  "message": "' + t0("docs.sample.notFound") + '"\n' +
          "}"
      )}
    </section>

    <section class="docs-section">
      <h2>${escapeHtml(t0("docs.s6.title"))}</h2>
      <ul class="docs-params">
        <li>${t0("docs.s6.cache")}</li>
        <li>${t0("docs.s6.headers")}</li>
        <li>${t0("docs.s6.rate")}</li>
        <li>${t0("docs.s6.share")}</li>
      </ul>
    </section>

    <section class="docs-section">
      <h2>${escapeHtml(t0("docs.s8.title"))}</h2>
      <p class="section-desc">${t0("docs.s8.desc")}</p>
      ${code(
        "curl -X POST '" + base + "/api/translate' \\\n" +
          "  -H 'content-type: application/json' \\\n" +
          "  -d '{\"id\":\"2118553962706055661\",\"text\":\"\",\"to\":\"zh\",\"lang\":\"ja\"}'\n" +
          "# => { \"ok\": true, \"text\": \"【角色介绍】…\", \"sourceLang\": \"ja\", \"provider\": \"x\", \"to\": \"zh\" }\n" +
          "# 失败（限流/登录态失效）：{ \"ok\": false, \"reason\": \"rate_limited\", \"message\": \"…\" }"
      )}
      ${params([
        { name: "id", required: true, desc: t0("docs.param.id") },
        { name: "to", required: true, desc: t0("docs.param.to") },
        { name: "text", desc: t0("docs.param.text") },
        { name: "lang", desc: t0("docs.param.lang") },
      ], lang)}
      ${code(
        "curl -i '" + base + "/settings?ui=en&tr=ja&sensitive=show&back=/'\n" +
          "# 302 Location: " + base + "/   Set-Cookie: xp_ui=en; xp_tr=ja; xp_sensitive=show"
      )}
      ${params([
        { name: "ui", desc: t0("docs.param.ui") },
        { name: "tr", desc: t0("docs.param.tr") },
        { name: "sensitive", desc: t0("docs.param.sensitive") },
        { name: "back", desc: t0("docs.param.back") },
      ], lang)}
      <p class="docs-note">${t0("docs.s8.ok")}</p>
      <p class="docs-note">${t0("docs.s8.note")}</p>
    </section>

    <section class="docs-section">
      <h2>${escapeHtml(t0("docs.s9.title"))}</h2>
      <p class="section-desc">${t0("docs.s9.desc")}</p>
      <p class="section-desc">${t0("docs.s9.ui")}</p>
      <p class="section-desc">${t0("docs.s9.api")}</p>
      ${code(
        "curl '" + base + "/api/tweet/2133774257616265673?sensitive=hide'\n" +
          "# => { \"sensitiveFilter\": \"hide\", \"filteredSensitive\": 1,\n" +
          "#      \"tweet\": { \"sensitive\": true, \"filtered\": true, \"text\": \"\", \"media\": [], ... } }\n" +
          "curl '" + base + "/api/user/DyDycosplay?sensitive=hide'\n" +
          "# => { \"tweets\": [ /* sensitive posts removed */ ], \"filteredSensitive\": 2, ... }"
      )}
      <p class="docs-note">${t0("docs.s9.note")}</p>
    </section>

    <section class="docs-section">
      <h2>${escapeHtml(t0("docs.s7.title"))}</h2>
      ${code(
        "<script type=\"module\">\n" +
          "  const res = await fetch('" + base + "/api/search?q=原神');\n" +
          "  const data = await res.json();\n" +
          "  document.body.textContent = data.tweets.map(t => t.text).join('\\n');\n" +
          "</script>"
      )}
    </section>
  `;

  return renderLayout({
    title: t0("docs.title"),
    description: t0("docs.description"),
    nav: "docs",
    body: body,
    lang: lang,
  });
}
