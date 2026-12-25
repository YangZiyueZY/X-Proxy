/**
 * src/pages/index.js
 * 页面层汇总导出：首页 / 帖子详情 / 用户主页 / 搜索 / 错误页（+ docs 重导出）。
 * 全部为服务端渲染，返回完整 HTML 字符串。
 *
 * 国际化：
 *   - 每个页面函数从参数对象读取 lang（'zh'|'en'，默认 zh）与 tr（翻译目标语言，默认 zh）
 *   - renderHomePage({lang, tr})，零参 = 中文/中文
 *   - renderErrorPage(status, message, extraHtml, lang)，第 4 参默认 zh
 *   - 所有界面文案走 i18n.js；X 内容（正文/昵称/简介）保持原样，不翻译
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
import { linkify, renderTweet, renderTweetList, verifiedBadge } from "./tweet.js";
import { TR_LANGS, UI_LANGS, normalizeTrLang, normalizeUiLang, t } from "./i18n.js";
import { renderHomeScript } from "./client.js";
import { renderDocsPage } from "./docs.js";
import { filterTweets } from "../sensitive.js";

export { renderLayout } from "./layout.js";
export { renderTweet, renderTweetList, renderMedia, renderQuoted, renderAvatar } from "./tweet.js";
export { renderDocsPage };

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
 * 注意：notice 文案由 Worker 传入（目前为中文），页面层不做翻译。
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
    ARROW_LEFT_SVG + escapeHtml(label || t("zh", "nav.home")) + "</a></div>"
  );
}

/** from 只允许站内路径，防止被当开放重定向 */
function safeFrom(value) {
  const v = typeof value === "string" ? value : "";
  return v.startsWith("/") && !v.startsWith("//") ? v : "";
}

/** `/settings` 快捷链接：保留当前界面/翻译语言，写入选中的敏感内容模式后回到当前页。 */
function sensitiveSettingsHref(back, mode, lang, tr) {
  const params = new URLSearchParams();
  params.set("ui", normalizeUiLang(lang));
  params.set("tr", normalizeTrLang(tr));
  params.set("sensitive", mode === "show" ? "show" : "hide");
  params.set("back", safeFrom(back) || "/");
  return "/settings?" + params.toString();
}

function hiddenSensitiveNotice(count, lang, href) {
  if (!count) return "";
  return renderNotice(
    {
      html:
        "<p>" + escapeHtml(t(lang, "sensitive.hiddenNotice", { count: count })) +
        (href
          ? ' <a href="' + escapeAttr(href) + '">' +
            escapeHtml(t(lang, "sensitive.showAll")) + "</a>"
          : "") +
        "</p>",
    },
    "info"
  );
}

/** 根据来源生成返回链接（已本地化的标题 + 目标） */
function backTarget(from, lang) {
  if (!from) return { href: "/", label: t(lang, "nav.home"), withBack: false };
  if (from.startsWith("/search")) return { href: from, label: t(lang, "back.searchResults"), withBack: true };
  if (from.startsWith("/u/")) return { href: from, label: t(lang, "back.profile"), withBack: true };
  if (from.startsWith("/status/")) return { href: from, label: t(lang, "back.originalPost"), withBack: true };
  return { href: from, label: t(lang, "back.previous"), withBack: true };
}

/* ============================== 帖子详情页 ============================== */
/**
 * @param {{tweet: object, replies: object[], repliesCursor?: string, from?: string,
 *          lang?: 'zh'|'en', tr?: string}} page
 * @returns {string} HTML
 */
export function renderStatusPage(page) {
  const data = page && typeof page === "object" ? page : {};
  const lang = normalizeUiLang(data.lang);
  const tr = normalizeTrLang(data.tr);
  const showSensitive = data.showSensitive === true;
  const tweet = data.tweet && typeof data.tweet === "object" ? data.tweet : null;
  if (!tweet) {
    return renderErrorPage(
      404,
      t(lang, "status.missing"),
      "<p>" + escapeHtml(t(lang, "status.missingHint")) + "</p>",
      lang
    );
  }
  const replies = (Array.isArray(data.replies) ? data.replies : []).filter(Boolean);
  const from = safeFrom(data.from);
  const selfPath = safeFrom(data.selfPath) || (tweet.id ? "/status/" + tweet.id : "/");
  const showSensitiveHref = sensitiveSettingsHref(selfPath, "show", lang, tr);
  const filteredReplies = filterTweets(replies, showSensitive);
  const back = backTarget(from, lang);
  const author = tweet.author && typeof tweet.author === "object" ? tweet.author : {};
  const authorName = firstText(author.name, author.screenName, t(lang, "common.unknownUser"));
  const focalHidden = tweet.sensitive === true && !showSensitive;
  const description = focalHidden
    ? t(lang, "sensitive.filteredDesc")
    : snippet(tweet.text) ||
    t(lang, "status.from", { name: firstText(author.screenName, t(lang, "common.unknownUser")) });
  const countHtml = filteredReplies.tweets.length
    ? '<span class="section-count">' + filteredReplies.tweets.length + "</span>"
    : "";
  const selfHref = "/status/" + (tweet.id || "");
  const repliesCursor = typeof data.repliesCursor === "string" ? data.repliesCursor : "";
  const moreRepliesHtml = repliesCursor
    ? '<div class="load-more"><a href="' + escapeAttr(selfHref) +
      "?r=" + encodeURIComponent(repliesCursor) + '">' +
      escapeHtml(t(lang, "status.loadMoreReplies")) + ARROW_DOWN_SVG + "</a></div>"
    : "";
  const repliesHtml = filteredReplies.tweets.length
    ? renderTweetList(filteredReplies.tweets, { variant: "reply", from: selfHref, lang: lang, showSensitive: showSensitive })
    : replies.length
      ? ""
      : renderEmpty(t(lang, "status.noReplies"), t(lang, "status.noRepliesHint"));
  const hiddenRepliesNotice = hiddenSensitiveNotice(filteredReplies.hidden, lang, showSensitiveHref);

  const body = `
    ${backLink(back.href, back.label, back.withBack)}
    <h1 class="sr-only">${escapeHtml(t(lang, "status.heading", { name: authorName }))}</h1>
    <div class="card">
      ${renderTweet(tweet, { variant: "detail", lang: lang, showSensitive: showSensitive, settingsHref: showSensitiveHref })}
    </div>
    <section aria-labelledby="replies-heading">
      <h2 class="section-head" id="replies-heading">${escapeHtml(t(lang, "status.replies"))}${countHtml}</h2>
      ${hiddenRepliesNotice}
      ${repliesHtml || !replies.length ? `<div class="card">${repliesHtml}</div>` : ""}
      ${moreRepliesHtml}
    </section>
  `;

  return renderLayout({
    title: t(lang, "status.heading", { name: authorName }),
    description: description,
    body: body,
    lang: lang,
    tr: tr,
  });
}

/* ============================== 用户主页 ============================== */
/**
 * @param {{user: object, tweets: object[], cursor?: string, from?: string,
 *          lang?: 'zh'|'en', tr?: string}} page
 * @returns {string} HTML
 */
export function renderUserPage(page) {
  const data = page && typeof page === "object" ? page : {};
  const lang = normalizeUiLang(data.lang);
  const tr = normalizeTrLang(data.tr);
  const showSensitive = data.showSensitive === true;
  const user = data.user && typeof data.user === "object" ? data.user : null;
  if (!user) {
    return renderErrorPage(
      404,
      t(lang, "user.missing"),
      "<p>" + escapeHtml(t(lang, "user.missingHint")) + "</p>",
      lang
    );
  }
  const rawTweets = (Array.isArray(data.tweets) ? data.tweets : []).filter(Boolean);
  const filtered = filterTweets(rawTweets, showSensitive);
  const tweets = filtered.tweets;
  const name = firstText(user.name, user.screenName, t(lang, "common.unknownUser"));
  const screenName = firstText(user.screenName);
  const bio = firstText(user.bio);
  const description =
    snippet(bio, 140) || t(lang, "user.description", { name: screenName || name });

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
    : '<div class="profile-banner" role="img" aria-label="' +
      escapeAttr(t(lang, "user.defaultBanner")) + '"></div>';

  const verified = user.verified ? verifiedBadge(lang) : "";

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
  const joined = formatMonthYear(user.joinedAt, lang);
  if (joined) {
    metaItems.push("<li>" + CALENDAR_SVG + escapeHtml(t(lang, "user.joined", { date: joined })) + "</li>");
  }
  const metaHtml = metaItems.length ? '<ul class="profile-meta">' + metaItems.join("") + "</ul>" : "";

  const following = formatCount(user.following, lang);
  const followers = formatCount(user.followers, lang);
  const statItems = [];
  if (following !== null) {
    statItems.push(
      "<span><b>" + escapeHtml(following) + "</b> " + escapeHtml(t(lang, "user.following")) + "</span>"
    );
  }
  if (followers !== null) {
    statItems.push(
      "<span><b>" + escapeHtml(followers) + "</b> " + escapeHtml(t(lang, "user.followers")) + "</span>"
    );
  }
  const statsHtml = statItems.length ? '<p class="profile-stats">' + statItems.join("") + "</p>" : "";

  const bioHtml = bio ? '<p class="profile-bio">' + linkify(bio) + "</p>" : "";
  const from = safeFrom(data.from);
  const selfPath = safeFrom(data.selfPath) || userHref(screenName);
  const showSensitiveHref = sensitiveSettingsHref(selfPath, "show", lang, tr);
  const hiddenNotice = hiddenSensitiveNotice(filtered.hidden, lang, showSensitiveHref);
  const tweetsHtml = tweets.length
    ? renderTweetList(tweets, { variant: "list", from: from, lang: lang, showSensitive: showSensitive })
    : rawTweets.length
      ? ""
      : renderEmpty(t(lang, "user.noTweets"), t(lang, "user.noTweetsHint"));
  const tweetsCount = tweets.length
    ? '<span class="section-count">' +
      escapeHtml(t(lang, "user.onPage", { count: tweets.length })) + "</span>"
    : "";

  const userCursor = firstText(data.cursor);
  const moreHref = userCursor && screenName
    ? userHref(screenName) + "?cursor=" + encodeURIComponent(userCursor)
    : "";
  const moreHtml = moreHref
    ? '<div class="load-more"><a href="' + escapeAttr(moreHref) + '">' +
      escapeHtml(t(lang, "common.loadMore")) + ARROW_DOWN_SVG + "</a></div>"
    : "";

  const handle = screenName ? "@" + screenName : name;

  const body = `
    ${backLink("/", t(lang, "nav.home"))}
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
      <h2 class="section-head" id="user-tweets-heading">${escapeHtml(t(lang, "user.recent"))}${tweetsCount}</h2>
      ${hiddenNotice}
      ${tweetsHtml || !rawTweets.length ? `<div class="card">${tweetsHtml}</div>` : ""}
      ${moreHtml}
    </section>
  `;

  return renderLayout({
    title: t(lang, "user.title", { handle: handle }),
    description: description,
    body: body,
    lang: lang,
    tr: tr,
  });
}

/* ============================== 搜索页 ============================== */
/**
 * @param {{query: string, product: 'Latest'|'Top', tweets: object[], cursor: string|null,
 *          notice?: string|object, noticeTone?: 'warning'|'info', from?: string,
 *          lang?: 'zh'|'en', tr?: string}} page
 * @returns {string} HTML
 */
export function renderSearchPage(page) {
  const data = page && typeof page === "object" ? page : {};
  const lang = normalizeUiLang(data.lang);
  const tr = normalizeTrLang(data.tr);
  const showSensitive = data.showSensitive === true;
  const query = typeof data.query === "string" ? data.query : firstText(data.query);
  const product = String(data.product || "").toLowerCase() === "top" ? "Top" : "Latest";
  const rawTweets = (Array.isArray(data.tweets) ? data.tweets : []).filter(Boolean);
  const filtered = filterTweets(rawTweets, showSensitive);
  const tweets = filtered.tweets;
  const cursor = firstText(data.cursor);
  const noticeHtml = renderNotice(data.notice, data.noticeTone);
  const selfPath = safeFrom(data.selfPath) || "/search" + (query ? "?q=" + encodeURIComponent(query) : "");
  const showSensitiveHref = sensitiveSettingsHref(selfPath, "show", lang, tr);
  const hiddenNotice = hiddenSensitiveNotice(filtered.hidden, lang, showSensitiveHref);

  const latestHref = searchHref(query, "Latest");
  const topHref = searchHref(query, "Top");
  const activeLatest = product === "Latest" ? " is-active" : "";
  const activeTop = product === "Top" ? " is-active" : "";

  const formHtml = `
    <form class="search-form" action="/search" method="get" role="search">
      ${SEARCH_SVG}
      <label class="sr-only" for="q">${escapeHtml(t(lang, "search.label"))}</label>
      <input class="input" id="q" name="q" type="search" value="${escapeAttr(query)}"
        placeholder="${escapeAttr(t(lang, "search.placeholder"))}" autocomplete="off" spellcheck="false">
      <input type="hidden" name="f" value="${product.toLowerCase()}">
      <button class="btn btn-primary" type="submit">${escapeHtml(t(lang, "search.button"))}</button>
    </form>
  `;

  let mainHtml;
  if (!query) {
    mainHtml = `
      <div class="card">
        ${renderEmpty(t(lang, "search.emptyTitle"), t(lang, "search.emptyHint"))}
      </div>
    `;
  } else {
    const tabsHtml = `
      <nav class="tabs" aria-label="${escapeAttr(t(lang, "search.orderAria"))}">
        <a class="tab${activeLatest}" href="${escapeAttr(latestHref)}"${product === "Latest" ? ' aria-current="page"' : ""}>Latest</a>
        <a class="tab${activeTop}" href="${escapeAttr(topHref)}"${product === "Top" ? ' aria-current="page"' : ""}>Top</a>
      </nav>
    `;
    const metaText = t(lang, "search.meta", { query: query, product: product, count: tweets.length });
    const listHtml = tweets.length
      ? renderTweetList(tweets, { variant: "list", from: safeFrom(data.from), lang: lang, showSensitive: showSensitive })
      : rawTweets.length
        ? ""
        : renderEmpty(t(lang, "search.noneTitle"), t(lang, "search.noneHint"));
    const loadMore = cursor
      ? `
        <div class="load-more">
          <a href="${escapeAttr(searchHref(query, product, cursor))}">${escapeHtml(t(lang, "common.loadMore"))}${ARROW_DOWN_SVG}</a>
        </div>
      `
      : "";
    mainHtml = `
      ${tabsHtml}
      <p class="result-meta">${escapeHtml(metaText)}</p>
      ${hiddenNotice}
      ${listHtml || !rawTweets.length ? `<div class="card">${listHtml}</div>` : ""}
      ${loadMore}
    `;
  }

  const body = `
    ${backLink("/", t(lang, "nav.home"))}
    <h1 class="sr-only">${escapeHtml(query ? t(lang, "search.heading", { query: query }) : t(lang, "search.headingPlain"))}</h1>
    <div class="search-box">${formHtml}</div>
    ${noticeHtml}
    ${mainHtml}
  `;

  return renderLayout({
    title: query ? t(lang, "search.titleQuery", { query: query }) : t(lang, "search.title"),
    description: query
      ? t(lang, "search.descQuery", { query: query, product: product })
      : t(lang, "search.desc"),
    nav: "search",
    body: body,
    lang: lang,
    tr: tr,
  });
}

/* ============================== 首页 ============================== */
/** 翻译语言下拉项：zh / zh-TW / en / ja / ko，label 随界面语言切换。 */
function trSelectOptions(lang, selected) {
  return TR_LANGS.map(function (code) {
    return (
      '<option value="' + escapeAttr(code) + '"' +
      (code === selected ? " selected" : "") + ">" +
      escapeHtml(t(lang, "tr." + code)) + "</option>"
    );
  }).join("");
}

/** 敏感内容下拉项：hide（默认，隐藏）/ show（显示）。 */
function sensitiveSelectOptions(lang, selected) {
  const labels = { hide: "sensitive.modeHide", show: "sensitive.modeShow" };
  return ["hide", "show"]
    .map(function (code) {
      return (
        '<option value="' + code + '"' + (code === selected ? " selected" : "") + ">" +
        escapeHtml(t(lang, labels[code])) + "</option>"
      );
    })
    .join("");
}

/** 界面语言下拉项：zh / en。 */
function uiSelectOptions(lang, selected) {
  return UI_LANGS.map(function (code) {
    return (
      '<option value="' + escapeAttr(code) + '"' +
      (code === selected ? " selected" : "") + ">" +
      escapeHtml(t(lang, "ui." + code)) + "</option>"
    );
  }).join("");
}

/**
 * 首页：搜索框 + 帖子链接直达 + 设置卡片（界面语言 / 翻译语言）。
 * @param {{lang?: 'zh'|'en', tr?: 'zh'|'zh-TW'|'en'|'ja'|'ko'}} [options] 零参 = 中文界面 + 翻译为中文
 */
export function renderHomePage(options) {
  const opts = options && typeof options === "object" ? options : {};
  const lang = normalizeUiLang(opts.lang);
  const tr = normalizeTrLang(opts.tr);
  const sensitive = opts.sensitive === "show" ? "show" : "hide";

  const topics = lang === "en"
    ? ["OpenAI", "Design", "Open source", "Photography"]
    : ["OpenAI", "设计", "开源", "摄影"];
  const chips = topics.map(function (topic) {
    return (
      '<li><a class="chip" href="' + escapeAttr(searchHref(topic, "Latest")) + '">' +
      escapeHtml(topic) + "</a></li>"
    );
  }).join("");

  const body = `
    <div class="home">
      <section class="hero">
        <p class="hero-eyebrow">
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 1.75l2.7 7.05 7.55.27-5.94 4.63 2.09 7.27L12 16.6l-6.4 4.37 2.09-7.27L1.75 9.07l7.55-.27L12 1.75z"/></svg>
          ${escapeHtml(t(lang, "home.eyebrow"))}
        </p>
        <h1>${escapeHtml(t(lang, "home.title"))}</h1>
        <p class="hero-lead">${escapeHtml(t(lang, "home.lead"))}</p>
        <form class="search-form" action="/search" method="get" role="search">
          ${SEARCH_SVG}
          <label class="sr-only" for="home-q">${escapeHtml(t(lang, "search.label"))}</label>
          <input class="input" id="home-q" name="q" type="search" placeholder="${escapeAttr(t(lang, "search.placeholder"))}" autocomplete="off" required>
          <button class="btn btn-primary" type="submit">${escapeHtml(t(lang, "search.button"))}</button>
        </form>
        <form class="hero-form" action="/status" method="get" data-status-form>
          <div>
            <label class="field-label" for="status-url">${escapeHtml(t(lang, "home.linkLabel"))}</label>
            <div class="form-row">
              <input class="input" id="status-url" name="url" type="text" inputmode="url"
                placeholder="https://x.com/user/status/1234567890" autocomplete="off" spellcheck="false">
              <button class="btn btn-ghost" type="submit">${escapeHtml(t(lang, "home.linkButton"))}</button>
            </div>
            <p class="field-hint" data-status-hint data-default="${escapeAttr(t(lang, "home.linkHint"))}">${escapeHtml(t(lang, "home.linkHint"))}</p>
          </div>
        </form>
      </section>

      <section class="home-card" aria-labelledby="home-settings">
        <h2 class="section-head" id="home-settings">${escapeHtml(t(lang, "home.settings"))}</h2>
        <form class="settings-form" action="/settings" method="get">
          <input type="hidden" name="back" value="/">
          <div class="settings-grid">
            <div class="settings-field">
              <label class="field-label" for="set-ui">${escapeHtml(t(lang, "home.settingsUi"))}</label>
              <select class="select" id="set-ui" name="ui">${uiSelectOptions(lang, lang)}</select>
            </div>
            <div class="settings-field">
              <label class="field-label" for="set-tr">${escapeHtml(t(lang, "home.settingsTr"))}</label>
              <select class="select" id="set-tr" name="tr">${trSelectOptions(lang, tr)}</select>
            </div>
            <div class="settings-field">
              <label class="field-label" for="set-sensitive">${escapeHtml(t(lang, "home.settingsSensitive"))}</label>
              <select class="select" id="set-sensitive" name="sensitive">${sensitiveSelectOptions(lang, sensitive)}</select>
            </div>
          </div>
          <div class="settings-actions">
            <button class="btn btn-primary" type="submit">${escapeHtml(t(lang, "home.settingsSave"))}</button>
          </div>
          <p class="settings-hint">${escapeHtml(t(lang, "home.settingsHelp"))}<br>${escapeHtml(t(lang, "home.settingsSensitiveHelp"))}<br>${escapeHtml(t(lang, "home.settingsHint"))}</p>
        </form>
      </section>

      <section class="home-card" aria-labelledby="home-try">
        <h2 class="section-head" id="home-try">${escapeHtml(t(lang, "home.try"))}</h2>
        <ul class="chips">${chips}</ul>
      </section>

      <section class="home-card" aria-labelledby="home-about">
        <h2 class="section-head" id="home-about">${escapeHtml(t(lang, "home.about"))}</h2>
        <ul class="home-points">
          <li class="home-point">
            <span class="home-point-icon"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z"/></svg></span>
            <span><b>${escapeHtml(t(lang, "home.point1.title"))}</b>${escapeHtml(t(lang, "home.point1.desc"))}</span>
          </li>
          <li class="home-point">
            <span class="home-point-icon"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M18.36 5.64c-1.95-1.96-5.11-1.96-7.07 0L9.88 7.05 8.46 5.64l1.42-1.42c2.73-2.73 7.16-2.73 9.9 0 2.73 2.74 2.73 7.17 0 9.9l-1.42 1.42-1.41-1.42 1.41-1.41c1.96-1.96 1.96-5.12 0-7.07zM8.46 18.36c1.95 1.96 5.11 1.96 7.07 0l1.41-1.41 1.42 1.41-1.42 1.42c-2.73 2.73-7.16 2.73-9.9 0-2.73-2.74-2.73-7.17 0-9.9l1.42-1.42 1.41 1.42-1.41 1.41c-1.96 1.96-1.96 5.12 0 7.07zm1.41-6.36l5-5 1.41 1.41-5 5-1.41-1.41z"/></svg></span>
            <span><b>${escapeHtml(t(lang, "home.point2.title"))}</b>${escapeHtml(t(lang, "home.point2.desc"))}</span>
          </li>
          <li class="home-point">
            <span class="home-point-icon"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 3a9 9 0 1 0 9 9 9 9 0 0 0-9-9zm0 16a7 7 0 1 1 7-7 7 7 0 0 1-7 7zm1-11h-2v5l4.25 2.52 1-1.64-3.25-1.92V8z"/></svg></span>
            <span><b>${escapeHtml(t(lang, "home.point3.title"))}</b>${escapeHtml(t(lang, "home.point3.desc"))}</span>
          </li>
        </ul>
      </section>
    </div>
  `;

  return renderLayout({
    title: "",
    nav: "home",
    body: body,
    lang: lang,
    tr: tr,
    scripts: renderHomeScript(lang),
  });
}

/* ============================== 错误页 ============================== */
const ERROR_CODES = [400, 401, 403, 404, 410, 429, 500, 502, 503, 504];

/**
 * @param {number|string} status HTTP 状态码
 * @param {string} message 面向用户的说明（由调用方传入，页面原样转义；不随 lang 自动翻译）
 * @param {string} [extraHtml] 额外的、已确认安全的 HTML 片段
 * @param {'zh'|'en'} [lang] 界面语言（默认 zh）
 */
export function renderErrorPage(status, message, extraHtml = "", lang = "zh") {
  const l = normalizeUiLang(lang);
  const numeric = Number(status);
  const known = Number.isFinite(numeric) && ERROR_CODES.indexOf(numeric) !== -1;
  const code = Number.isFinite(numeric) && numeric > 0 ? String(numeric) : t(l, "error.code");
  const heading = known ? t(l, "error.title." + numeric) : t(l, "error.generic");
  const detail = message || t(l, "error.fallback");
  const extra = extraHtml ? '<div class="error-extra">' + extraHtml + "</div>" : "";

  const body = `
    <div class="error-page">
      <p class="error-code" aria-hidden="true">${escapeHtml(code)}</p>
      <h1 class="error-title">${escapeHtml(heading)}</h1>
      <p class="error-message">${escapeHtml(detail)}</p>
      ${extra}
      <div class="error-actions">
        <a class="btn btn-primary" href="/">${escapeHtml(t(l, "error.home"))}</a>
        <a class="btn btn-ghost" href="/search">${escapeHtml(t(l, "error.search"))}</a>
      </div>
    </div>
  `;

  return renderLayout({
    title: code + " " + heading,
    description: detail,
    body: body,
    lang: l,
  });
}

/* 供 Worker 直接命名空间导入时使用 */
export const pages = {
  renderStatusPage,
  renderUserPage,
  renderSearchPage,
  renderHomePage,
  renderErrorPage,
  renderDocsPage,
  renderLayout,
};
