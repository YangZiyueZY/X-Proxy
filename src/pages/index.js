/**
 * src/pages/index.js
 * 页面层汇总导出：首页 / 帖子详情 / 用户主页 / 搜索 / 错误页。
 * 全部为服务端渲染，返回完整 HTML 字符串。
 */

import {
  escapeAttr,
  escapeHtml,
  formatCount,
  formatMonthYear,
  renderLayout,
  searchHref,
  userHref,
} from "./layout.js";
import { linkify, renderTweet, renderTweetList } from "./tweet.js";

export { renderLayout } from "./layout.js";
export { renderTweet, renderTweetList, renderMedia, renderQuoted, renderAvatar } from "./tweet.js";
export { renderDocsPage } from "./docs.js";

/* ============================== 内部工具 ============================== */
const ARROW_LEFT_SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M7.414 13l5.043 5.04-1.414 1.42L3.586 12l7.457-7.46 1.414 1.42L7.414 11H21v2H7.414z"/></svg>';

const SEARCH_SVG =
  '<svg class="search-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M10.25 3.75a6.5 6.5 0 1 0 4.06 11.58l4.06 4.05 1.41-1.41-4.05-4.06a6.5 6.5 0 0 0-5.48-10.16zm0 2a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9z"/></svg>';

const ARROW_DOWN_SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 15.586L5.707 9.293l1.414-1.414L12 12.758l4.879-4.879 1.414 1.414z"/></svg>';

const PIN_SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z"/></svg>';

const LINK_SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M18.36 5.64c-1.95-1.96-5.11-1.96-7.07 0L9.88 7.05 8.46 5.64l1.42-1.42c2.73-2.73 7.16-2.73 9.9 0 2.73 2.74 2.73 7.17 0 9.9l-1.42 1.42-1.41-1.42 1.41-1.41c1.96-1.96 1.96-5.12 0-7.07zM8.46 18.36c1.95 1.96 5.11 1.96 7.07 0l1.41-1.41 1.42 1.41-1.42 1.42c-2.73 2.73-7.16 2.73-9.9 0-2.73-2.74-2.73-7.17 0-9.9l1.42-1.42 1.41 1.42-1.41 1.41c-1.96 1.96-1.96 5.12 0 7.07zm1.41-6.36l5-5 1.41 1.41-5 5-1.41-1.41z"/></svg>';

const WARNING_SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 2L1 21h22L12 2zm1 15h-2v-2h2v2zm0-4h-2V9h2v4z"/></svg>';

const INFO_SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z"/></svg>';

const CALENDAR_SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M7 4V3h2v1h6V3h2v1h1.5C19.88 4 21 5.12 21 6.5v12c0 1.38-1.12 2.5-2.5 2.5h-13C4.12 21 3 19.88 3 18.5v-12C3 5.12 4.12 4 5.5 4H7zm-2 5v9.5c0 .28.22.5.5.5h13c.28 0 .5-.22.5-.5V9H5zm2-3v2h10V6H7z"/></svg>';

function firstText() {
  for (let i = 0; i < arguments.length; i += 1) {
    const value = arguments[i];
    if (value === null || value === undefined) continue;
    const text = String(value).trim();
    if (text) return text;
  }
  return "";
}

function snippet(text, maxLength) {
  const limit = maxLength || 110;
  const clean = String(text === null || text === undefined ? "" : text).replace(/\s+/g, " ").trim();
  if (!clean) return "";
  return clean.length > limit ? clean.slice(0, limit) + "…" : clean;
}

function safeExternalUrl(value) {
  const url = firstText(value);
  if (!url) return "";
  return /^https?:\/\//i.test(url) ? url : "";
}

function safeImageUrl(value) {
  const url = firstText(value);
  if (!url) return "";
  if (url.charAt(0) === "/" && url.charAt(1) !== "/") return url;
  return /^https?:\/\//i.test(url) ? url : "";
}

function renderEmpty(title, text) {
  return (
    '<div class="empty"><p class="empty-title">' + escapeHtml(title) + "</p>" +
    '<p class="empty-text">' + escapeHtml(text) + "</p></div>"
  );
}

/**
 * 搜索页可选提示卡（如“搜索需要登录 Cookie”）。
 * 支持三种入参：
 *   - 纯文本字符串：自动转义
 *   - 以 "<" 开头的字符串：视为可信 HTML（由 Worker 侧生成，勿放用户输入）
 *   - { html?, text?, tone? } 对象：html 原样插入，text 转义
 * tone: 'warning'（默认） | 'info'
 */
function renderNotice(notice, tone) {
  if (notice === null || notice === undefined) return "";
  let html = "";
  let kind = tone === "info" ? "info" : "warning";

  if (typeof notice === "string") {
    const text = notice.trim();
    if (!text) return "";
    html = text.charAt(0) === "<" ? text : "<p>" + escapeHtml(text) + "</p>";
  } else if (typeof notice === "object") {
    const rawHtml = firstText(notice.html);
    const text = firstText(notice.text);
    if (rawHtml) html = rawHtml;
    else if (text) html = "<p>" + escapeHtml(text) + "</p>";
    else return "";
    if (notice.tone === "info" || notice.tone === "warning") kind = notice.tone;
  } else {
    return "";
  }

  return (
    '<div class="notice notice--' + kind + '" role="status">' +
    '<span class="notice-icon">' + (kind === "info" ? INFO_SVG : WARNING_SVG) + "</span>" +
    '<div class="notice-body">' + html + "</div></div>"
  );
}

function backLink(href, label, withBack) {
  return (
    '<div class="page-top"><a class="back-link" href="' + escapeAttr(href) + '"' +
    (withBack ? " data-back" : "") + ">" +
    ARROW_LEFT_SVG + escapeHtml(label || "首页") + "</a></div>"
  );
}

/** from 只允许站内路径，防止被当开放重定向 */
function safeFrom(value) {
  const v = typeof value === "string" ? value : "";
  return v.startsWith("/") && !v.startsWith("//") ? v : "";
}

/** 根据来源生成返回链接（标题 + 目标） */
function backTarget(from) {
  if (!from) return { href: "/", label: "首页", withBack: false };
  if (from.startsWith("/search")) return { href: from, label: "搜索结果", withBack: true };
  if (from.startsWith("/u/")) return { href: from, label: "用户主页", withBack: true };
  if (from.startsWith("/status/")) return { href: from, label: "原帖", withBack: true };
  return { href: from, label: "返回上一页", withBack: true };
}

/* ============================== 帖子详情页 ============================== */
/**
 * @param {{tweet: object, replies: object[]}} page
 * @returns {string} HTML
 */
export function renderStatusPage(page) {
  const data = page && typeof page === "object" ? page : {};
  const tweet = data.tweet && typeof data.tweet === "object" ? data.tweet : null;
  if (!tweet) {
    return renderErrorPage(404, "没有找到这条帖子。", "<p>它可能已被删除、设为私密，或者链接中的 ID 不正确。</p>");
  }
  const replies = (Array.isArray(data.replies) ? data.replies : []).filter(Boolean);
  const from = safeFrom(data.from);
  const back = backTarget(from);
  const author = tweet.author && typeof tweet.author === "object" ? tweet.author : {};
  const authorName = firstText(author.name, author.screenName, "未知用户");
  const description = snippet(tweet.text) || "来自 @" + firstText(author.screenName, "用户") + " 的帖子";
  const countHtml = replies.length
    ? '<span class="section-count">' + replies.length + "</span>"
    : "";
  const selfHref = "/status/" + (tweet.id || "");
  const repliesCursor = typeof data.repliesCursor === "string" ? data.repliesCursor : "";
  const moreRepliesHtml = repliesCursor
    ? '<div class="load-more"><a href="' + escapeAttr(selfHref) +
      "?r=" + encodeURIComponent(repliesCursor) + '">加载更多回复' + ARROW_DOWN_SVG + "</a></div>"
    : "";
  const repliesHtml = replies.length
    ? renderTweetList(replies, { variant: "reply", from: selfHref })
    : renderEmpty("暂无回复", "这条帖子下没有可显示的回复。");

  const body = `
    ${backLink(back.href, back.label, back.withBack)}
    <h1 class="sr-only">${escapeHtml(authorName)} 的帖子</h1>
    <div class="card">
      ${renderTweet(tweet, { variant: "detail" })}
    </div>
    <section aria-labelledby="replies-heading">
      <h2 class="section-head" id="replies-heading">回复${countHtml}</h2>
      <div class="card">
        ${repliesHtml}
      </div>
      ${moreRepliesHtml}
    </section>
  `;

  return renderLayout({
    title: authorName + " 的帖子",
    description: description,
    body: body,
  });
}

/* ============================== 用户主页 ============================== */
/**
 * @param {{user: object, tweets: object[]}} page
 * @returns {string} HTML
 */
export function renderUserPage(page) {
  const data = page && typeof page === "object" ? page : {};
  const user = data.user && typeof data.user === "object" ? data.user : null;
  if (!user) {
    return renderErrorPage(404, "没有找到这个用户。", "<p>账号可能不存在，或用户名拼写有误。</p>");
  }
  const tweets = (Array.isArray(data.tweets) ? data.tweets : []).filter(Boolean);
  const name = firstText(user.name, user.screenName, "未知用户");
  const screenName = firstText(user.screenName);
  const bio = firstText(user.bio);
  const description = snippet(bio, 140) || "@" + (screenName || name) + " 在 X 上的主页";

  const avatarSrc = safeImageUrl(user.avatar);
  const avatarHtml = avatarSrc
    ? '<img class="profile-avatar" src="' + escapeAttr(avatarSrc) +
      '" alt="" width="78" height="78" loading="lazy" decoding="async">'
    : '<span class="profile-avatar-fallback" aria-hidden="true">' +
      escapeHtml(Array.from(name)[0] || "?") + "</span>";
  const bannerSrc = safeImageUrl(user.banner);
  const bannerHtml = bannerSrc
    ? '<div class="profile-banner"><img src="' + escapeAttr(bannerSrc) +
      '" alt="" loading="lazy" decoding="async"></div>'
    : '<div class="profile-banner" role="img" aria-label="默认封面"></div>';

  const verified = user.verified
    ? '<svg class="badge" viewBox="0 0 24 24" role="img" aria-label="已认证" focusable="false"><path fill="#1d9bf0" d="M22.25 12c0-1.43-.88-2.67-2.19-3.34.46-1.39.2-2.9-.81-3.91s-2.52-1.27-3.91-.81c-.67-1.31-1.91-2.19-3.34-2.19s-2.67.88-3.34 2.19c-1.39-.46-2.9-.2-3.91.81s-1.27 2.52-.81 3.91c-1.31.67-2.19 1.91-2.19 3.34s.88 2.67 2.19 3.34c-.46 1.39-.2 2.9.81 3.91s2.52 1.27 3.91.81c.67 1.31 1.91 2.19 3.34 2.19s2.67-.88 3.34-2.19c1.39.46 2.9.2 3.91-.81s1.27-2.52.81-3.91c1.31-.67 2.19-1.91 2.19-3.34zm-11.71 4.2L6.8 12.46l1.41-1.42 2.26 2.26 4.8-5.23 1.47 1.36-6.2 6.77z"/></svg>'
    : "";

  const metaItems = [];
  const location = firstText(user.location);
  if (location) metaItems.push("<li>" + PIN_SVG + escapeHtml(location) + "</li>");
  const website = safeExternalUrl(user.website);
  if (website) {
    const display = website.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
    metaItems.push(
      "<li>" + LINK_SVG + '<a href="' + escapeAttr(website) +
      '" target="_blank" rel="nofollow noopener">' + escapeHtml(display) + "</a></li>"
    );
  }
  const joined = formatMonthYear(user.joinedAt);
  if (joined) metaItems.push("<li>" + CALENDAR_SVG + "加入于 " + escapeHtml(joined) + "</li>");
  const metaHtml = metaItems.length ? '<ul class="profile-meta">' + metaItems.join("") + "</ul>" : "";

  const following = formatCount(user.following);
  const followers = formatCount(user.followers);
  const statItems = [];
  if (following !== null) statItems.push("<span><b>" + escapeHtml(following) + "</b> 关注</span>");
  if (followers !== null) statItems.push("<span><b>" + escapeHtml(followers) + "</b> 粉丝</span>");
  const statsHtml = statItems.length ? '<p class="profile-stats">' + statItems.join("") + "</p>" : "";

  const bioHtml = bio ? '<p class="profile-bio">' + linkify(bio) + "</p>" : "";
  const from = safeFrom(data.from);
  const tweetsHtml = tweets.length
    ? renderTweetList(tweets, { variant: "list", from })
    : renderEmpty("暂无帖子", "这个账号近期没有可显示的帖子。");
  const tweetsCount = tweets.length ? '<span class="section-count">本页 ' + tweets.length + " 条</span>" : "";

  const userCursor = firstText(data.cursor);
  const moreHref = userCursor && screenName
    ? userHref(screenName) + "?cursor=" + encodeURIComponent(userCursor)
    : "";
  const moreHtml = moreHref
    ? '<div class="load-more"><a href="' + escapeAttr(moreHref) + '">加载更多' + ARROW_DOWN_SVG + "</a></div>"
    : "";

  const body = `
    ${backLink("/", "首页")}
    <section class="profile" aria-labelledby="profile-name">
      ${bannerHtml}
      <div class="profile-body">
        ${avatarHtml}
        <h1 class="profile-name" id="profile-name">${escapeHtml(name)}${verified}</h1>
        ${screenName ? '<p class="profile-handle">@' + escapeHtml(screenName) + "</p>" : ""}
        ${bioHtml}
        ${metaHtml}
        ${statsHtml}
      </div>
    </section>
    <section aria-labelledby="user-tweets-heading">
      <h2 class="section-head" id="user-tweets-heading">最近帖子${tweetsCount}</h2>
      <div class="card">
        ${tweetsHtml}
      </div>
      ${moreHtml}
    </section>
  `;

  return renderLayout({
    title: (screenName ? "@" + screenName : name) + " 的主页",
    description: description,
    body: body,
  });
}

/* ============================== 搜索页 ============================== */
/**
 * @param {{query: string, product: 'Latest'|'Top', tweets: object[], cursor: string|null}} page
 * @returns {string} HTML
 */
export function renderSearchPage(page) {
  const data = page && typeof page === "object" ? page : {};
  const query = typeof data.query === "string" ? data.query : firstText(data.query);
  const product = String(data.product || "").toLowerCase() === "top" ? "Top" : "Latest";
  const tweets = (Array.isArray(data.tweets) ? data.tweets : []).filter(Boolean);
  const cursor = firstText(data.cursor);
  const noticeHtml = renderNotice(data.notice, data.noticeTone);

  const latestHref = searchHref(query, "Latest");
  const topHref = searchHref(query, "Top");
  const activeLatest = product === "Latest" ? " is-active" : "";
  const activeTop = product === "Top" ? " is-active" : "";

  const formHtml = `
    <form class="search-form" action="/search" method="get" role="search">
      ${SEARCH_SVG}
      <label class="sr-only" for="q">搜索关键词</label>
      <input class="input" id="q" name="q" type="search" value="${escapeAttr(query)}"
        placeholder="搜索帖子、用户或关键词" autocomplete="off" spellcheck="false">
      <input type="hidden" name="f" value="${product.toLowerCase()}">
      <button class="btn btn-primary" type="submit">搜索</button>
    </form>
  `;

  let mainHtml;
  if (!query) {
    mainHtml = `
      <div class="card">
        ${renderEmpty("输入关键词开始搜索", "可以搜索关键词、@用户名，或带 # 的话题。")}
      </div>
    `;
  } else {
    const tabsHtml = `
      <nav class="tabs" aria-label="搜索结果排序">
        <a class="tab${activeLatest}" href="${escapeAttr(latestHref)}"${product === "Latest" ? ' aria-current="page"' : ""}>Latest</a>
        <a class="tab${activeTop}" href="${escapeAttr(topHref)}"${product === "Top" ? ' aria-current="page"' : ""}>Top</a>
      </nav>
    `;
    const metaText = "关于 “" + query + "” 的 " + product + " 结果 · 本页 " + tweets.length + " 条";
    const listHtml = tweets.length
      ? renderTweetList(tweets, { variant: "list", from: safeFrom(data.from) })
      : renderEmpty("没有找到相关帖子", "换个关键词，或切换到 Top 试试。");
    const loadMore = cursor
      ? `
        <div class="load-more">
          <a href="${escapeAttr(searchHref(query, product, cursor))}">加载更多${ARROW_DOWN_SVG}</a>
        </div>
      `
      : "";
    mainHtml = `
      ${tabsHtml}
      <p class="result-meta">${escapeHtml(metaText)}</p>
      <div class="card">
        ${listHtml}
      </div>
      ${loadMore}
    `;
  }

  const body = `
    ${backLink("/", "首页")}
    <h1 class="sr-only">搜索${query ? "：" + escapeHtml(query) : ""}</h1>
    <div class="search-box">${formHtml}</div>
    ${noticeHtml}
    ${mainHtml}
  `;

  return renderLayout({
    title: query ? "搜索 “" + query + "”" : "搜索",
    description: query
      ? "在 X 上搜索 “" + query + "” 的 " + product + " 结果。"
      : "输入关键词，通过 X Proxy 搜索 X（Twitter）上的帖子。",
    nav: "search",
    body: body,
  });
}

/* ============================== 首页 ============================== */
const HOME_SCRIPT = `
<script>
(function () {
  var form = document.querySelector('[data-status-form]');
  if (!form) return;
  var input = form.querySelector('input[name="url"]');
  var hint = form.querySelector('[data-status-hint]');
  form.addEventListener('submit', function (event) {
    var value = (input && input.value ? input.value : '').trim();
    var match = value.match(/status(?:es)?[/]([0-9]{5,})/) || value.match(/^([0-9]{5,})$/);
    event.preventDefault();
    if (!match) {
      if (input) {
        input.setAttribute('aria-invalid', 'true');
        input.focus();
      }
      if (hint) {
        hint.textContent = '没识别到帖子 ID，请粘贴完整链接，例如 https://x.com/user/status/1234567890';
      }
      return;
    }
    window.location.assign('/status/' + match[1]);
  });
  if (input) {
    input.addEventListener('input', function () {
      input.removeAttribute('aria-invalid');
    });
  }
})();
</script>
`;

/** 首页：搜索框 + 帖子链接直达。 */
export function renderHomePage() {
  const topics = ["OpenAI", "设计", "开源", "摄影"];
  const chips = topics.map(function (topic) {
    return '<li><a class="chip" href="' + escapeAttr(searchHref(topic, "Latest")) + '">' + escapeHtml(topic) + "</a></li>";
  }).join("");

  const body = `
    <div class="home">
      <section class="hero">
        <p class="hero-eyebrow">
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 1.75l2.7 7.05 7.55.27-5.94 4.63 2.09 7.27L12 16.6l-6.4 4.37 2.09-7.27L1.75 9.07l7.55-.27L12 1.75z"/></svg>
          只读 · 无广告 · 服务端渲染
        </p>
        <h1>在轻量界面里浏览 X</h1>
        <p class="hero-lead">搜索关键词，或粘贴一条帖子链接直接打开。内容由 Cloudflare Workers 代理抓取，页面不加载任何外部脚本与字体。</p>
        <form class="search-form" action="/search" method="get" role="search">
          ${SEARCH_SVG}
          <label class="sr-only" for="home-q">搜索关键词</label>
          <input class="input" id="home-q" name="q" type="search" placeholder="搜索帖子、用户或关键词" autocomplete="off" required>
          <button class="btn btn-primary" type="submit">搜索</button>
        </form>
        <form class="hero-form" action="/status" method="get" data-status-form>
          <div>
            <label class="field-label" for="status-url">或者粘贴帖子链接 / 帖子 ID</label>
            <div class="form-row">
              <input class="input" id="status-url" name="url" type="text" inputmode="url"
                placeholder="https://x.com/user/status/1234567890" autocomplete="off" spellcheck="false">
              <button class="btn btn-ghost" type="submit">打开</button>
            </div>
            <p class="field-hint" data-status-hint>支持 x.com / twitter.com 链接，或纯数字 ID。</p>
          </div>
        </form>
      </section>

      <section class="home-card" aria-labelledby="home-try">
        <h2 class="section-head" id="home-try">试试这些</h2>
        <ul class="chips">${chips}</ul>
      </section>

      <section class="home-card" aria-labelledby="home-about">
        <h2 class="section-head" id="home-about">关于这个代理</h2>
        <ul class="home-points">
          <li class="home-point">
            <span class="home-point-icon"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z"/></svg></span>
            <span><b>只读浏览</b>不登录、不写入，也不回传你的账号信息。</span>
          </li>
          <li class="home-point">
            <span class="home-point-icon"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M18.36 5.64c-1.95-1.96-5.11-1.96-7.07 0L9.88 7.05 8.46 5.64l1.42-1.42c2.73-2.73 7.16-2.73 9.9 0 2.73 2.74 2.73 7.17 0 9.9l-1.42 1.42-1.41-1.42 1.41-1.41c1.96-1.96 1.96-5.12 0-7.07zM8.46 18.36c1.95 1.96 5.11 1.96 7.07 0l1.41-1.41 1.42 1.41-1.42 1.42c-2.73 2.73-7.16 2.73-9.9 0-2.73-2.74-2.73-7.17 0-9.9l1.42-1.42 1.41 1.42-1.41 1.41c-1.96 1.96-1.96 5.12 0 7.07zm1.41-6.36l5-5 1.41 1.41-5 5-1.41-1.41z"/></svg></span>
            <span><b>链接直达</b>贴一条 x.com/status/… 即可打开详情、媒体与原帖回复。</span>
          </li>
          <li class="home-point">
            <span class="home-point-icon"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 3a9 9 0 1 0 9 9 9 9 0 0 0-9-9zm0 16a7 7 0 1 1 7-7 7 7 0 0 1-7 7zm1-11h-2v5l4.25 2.52 1-1.64-3.25-1.92V8z"/></svg></span>
            <span><b>跟随系统深浅色</b>移动优先布局，图片懒加载，媒体走代理域名。</span>
          </li>
        </ul>
      </section>
    </div>
  `;

  return renderLayout({
    title: "",
    description: "通过 Cloudflare Workers 代理浏览 X（Twitter）帖子、用户主页与搜索结果：只读、轻量、服务端渲染。",
    nav: "home",
    body: body,
    scripts: HOME_SCRIPT,
  });
}

/* ============================== 错误页 ============================== */
const ERROR_TITLES = {
  400: "请求有误",
  401: "需要授权",
  403: "无法访问",
  404: "页面走丢了",
  410: "内容不可用",
  429: "请求过于频繁",
  500: "服务暂时不可用",
  502: "上游响应异常",
  503: "服务暂时不可用",
  504: "上游超时",
};

/**
 * @param {number|string} status HTTP 状态码
 * @param {string} message 面向用户的说明
 * @param {string} [extraHtml] 额外的、已确认安全的 HTML 片段
 */
export function renderErrorPage(status, message, extraHtml = "") {
  const numeric = Number(status);
  const code = Number.isFinite(numeric) && numeric > 0 ? String(numeric) : "错误";
  const heading = ERROR_TITLES[numeric] || "出现了一点问题";
  const detail = message || "请稍后重试。";
  const extra = extraHtml ? '<div class="error-extra">' + extraHtml + "</div>" : "";

  const body = `
    <div class="error-page">
      <p class="error-code" aria-hidden="true">${code}</p>
      <h1 class="error-title">${escapeHtml(heading)}</h1>
      <p class="error-message">${escapeHtml(detail)}</p>
      ${extra}
      <div class="error-actions">
        <a class="btn btn-primary" href="/">返回首页</a>
        <a class="btn btn-ghost" href="/search">去搜索</a>
      </div>
    </div>
  `;

  return renderLayout({
    title: code + " " + heading,
    description: detail,
    body: body,
  });
}

/* 供 Worker 直接命名空间导入时使用 */
export const pages = {
  renderStatusPage,
  renderUserPage,
  renderSearchPage,
  renderHomePage,
  renderErrorPage,
  renderLayout,
};
