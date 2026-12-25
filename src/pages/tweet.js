/**
 * src/pages/tweet.js
 * 帖子卡片组件：头像、作者行、正文（链接识别）、媒体网格、互动数据、引用推文、敏感内容遮罩。
 *
 * i18n：所有 UI 文案走 i18n.js（lang 从 renderTweet options.lang 传入，默认 zh）。
 * 翻译：正文 div 带 data-tr-text / data-tweet-id / data-lang，供内联译文脚本懒加载替换；
 *       引用帖正文（.quoted-text）同样带这三个属性。服务端只渲染原文。
 */

import {
  attr,
  escapeAttr,
  escapeHtml,
  formatCount,
  formatDateTime,
  formatRelativeTime,
  isoString,
  searchHref,
  statusHref,
  userHref,
} from "./layout.js";
import { normalizeUiLang, t } from "./i18n.js";
import { filterTweets } from "../sensitive.js";

/* ============================== 内联图标（无外部资源） ============================== */
const ICON_PATHS = {
  reply:
    "M1.751 10c0-4.42 3.584-8 8.005-8h4.366c4.49 0 8.129 3.64 8.129 8.13 0 2.96-1.607 5.68-4.196 7.11l-8.054 4.46v-3.69h-.067c-4.49.1-8.183-3.51-8.183-8.01zm8.005-6c-3.317 0-6.005 2.69-6.005 6 0 3.37 2.77 6.08 6.138 6.01l.351-.01h1.761v2.3l5.087-2.81c1.951-1.08 3.163-3.13 3.163-5.36 0-3.39-2.744-6.13-6.129-6.13H9.756z",
  repost:
    "M4.5 3.88l4.432 4.14-1.364 1.46L5.5 7.55V16c0 1.1.896 2 2 2H13v2H7.5c-2.209 0-4-1.79-4-4V7.55L1.432 9.48.068 8.02 4.5 3.88zM16.5 6H11V4h5.5c2.209 0 4 1.79 4 4v8.45l2.068-1.93 1.364 1.46-4.432 4.14-4.432-4.14 1.364-1.46 2.068 1.93V8c0-1.1-.896-2-2-2z",
  like:
    "M16.697 5.5c-1.222-.06-2.679.51-3.89 2.16l-.805 1.09-.806-1.09C9.984 6.01 8.526 5.44 7.304 5.5c-1.243.07-2.349.78-2.91 1.91-.552 1.12-.633 2.78.479 4.82 1.074 1.97 3.257 4.27 7.129 6.61 3.87-2.34 6.052-4.64 7.126-6.61 1.111-2.04 1.03-3.7.477-4.82-.561-1.13-1.666-1.84-2.908-1.91zm4.187 7.69c-1.351 2.48-4.001 5.12-8.379 7.67l-.503.3-.504-.3c-4.379-2.55-7.029-5.19-8.382-7.67-1.36-2.5-1.41-4.86-.514-6.67.887-1.79 2.647-2.91 4.601-3.01 1.651-.09 3.368.56 4.798 2.01 1.429-1.45 3.146-2.1 4.796-2.01 1.954.1 3.714 1.22 4.601 3.01.896 1.81.846 4.17-.514 6.67z",
  views:
    "M8.75 21V3h2v18h-2zM18 21V8.5h2V21h-2zM4 21l.004-10h2L6 21H4zm9.248 0v-7h2v7h-2z",
  play: "M8 5.14v13.72L19 12z",
};

const PLAY_SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="10.5" fill="rgba(0,0,0,.55)" stroke="rgba(255,255,255,.92)" stroke-width="1.5"/><path d="M9.8 7.5v9l7.4-4.5z" fill="#fff"/></svg>';

/* ============================== 自研播放器图标 ============================== */
const PLAYER_ICONS = {
  play: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M8 5.14v13.72L19 12z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M7 5h3.2v14H7zM13.8 5H17v14h-3.2z"/></svg>',
  replay: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 5V1L7 6l5 5V7c3.31 0 6 2.69 6 6s-2.69 6-6 6-6-2.69-6-6H4c0 4.42 3.58 8 8 8s8-3.58 8-8-3.58-8-8-8z"/></svg>',
  volume: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"/></svg>',
  muted: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 9v6h4l5 5V4L7 9H3zm13.2 3 2.3-2.3-1.4-1.4-2.3 2.3-2.3-2.3-1.4 1.4 2.3 2.3-2.3 2.3 1.4 1.4 2.3-2.3 2.3 2.3 1.4-1.4z"/></svg>',
  expand: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z"/></svg>',
  collapse: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 16h3v3h2v-5H5v2zm3-8H5v2h5V5H8v3zm6 11h2v-3h3v-2h-5v5zm2-11V5h-2v5h5V8h-3z"/></svg>',
  open: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M14 3h7v7h-2V6.41l-9.29 9.3-1.42-1.42 9.3-9.29H14V3zM5 5h6v2H7v10h10v-4h2v6H5V5z"/></svg>',
};

const VERIFIED_PATH =
  "M22.25 12c0-1.43-.88-2.67-2.19-3.34.46-1.39.2-2.9-.81-3.91s-2.52-1.27-3.91-.81c-.67-1.31-1.91-2.19-3.34-2.19s-2.67.88-3.34 2.19c-1.39-.46-2.9-.2-3.91.81s-1.27 2.52-.81 3.91c-1.31.67-2.19 1.91-2.19 3.34s.88 2.67 2.19 3.34c-.46 1.39-.2 2.9.81 3.91s2.52 1.27 3.91.81c.67 1.31 1.91 2.19 3.34 2.19s2.67-.88 3.34-2.19c1.39.46 2.9.2 3.91-.81s1.27-2.52.81-3.91c1.31-.67 2.19-1.91 2.19-3.34zm-11.71 4.2L6.8 12.46l1.41-1.42 2.26 2.26 4.8-5.23 1.47 1.36-6.2 6.77z";

/** 认证徽章（aria-label 随界面语言变化）。 */
export function verifiedBadge(lang) {
  return (
    '<svg class="badge" viewBox="0 0 24 24" role="img" aria-label="' +
    escapeAttr(t(lang, "common.verified")) +
    '" focusable="false"><path fill="#1d9bf0" d="' + VERIFIED_PATH + '"/></svg>'
  );
}

function icon(name) {
  const path = ICON_PATHS[name];
  if (!path) return "";
  return '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="' + path + '"/></svg>';
}

/* ============================== 小工具 ============================== */
function firstText() {
  for (let i = 0; i < arguments.length; i += 1) {
    const value = arguments[i];
    if (value === null || value === undefined) continue;
    const text = String(value).trim();
    if (text) return text;
  }
  return "";
}

function firstChar(text) {
  const chars = Array.from(String(text || ""));
  return chars.length ? chars[0] : "?";
}

function aspectRatio(width, height, fallback) {
  const w = Number(width);
  const h = Number(height);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return fallback.toFixed(3);
  const ratio = Math.min(1.91, Math.max(0.62, w / h));
  return ratio.toFixed(3);
}

/** 译文脚本用的正文属性：data-tr-text + data-tweet-id + data-lang（始终输出，空值写空串）。 */
function trTextAttrs(tweet) {
  return (
    " data-tr-text data-tweet-id=\"" + escapeAttr(tweet.id || "") +
    '" data-lang="' + escapeAttr(tweet.lang || "") + '"'
  );
}

/* ============================== 正文链接识别 ============================== */
const TOKEN_RE = /https?:\/\/[^\s<>"']+|@[A-Za-z0-9_]{1,15}|#[\p{L}\p{N}_]{1,40}/gu;
const TRAILING_PUNCT_RE = /[.,!?;:)\]}"'。，！？；：、）】」』]+$/;
const WORD_CHAR_RE = /^[A-Za-z0-9_@]$/;

/**
 * 转义并把 URL / @提及 / #话题 转成链接，同时保留原有换行（CSS 负责换行）。
 * 始终先对原文分段转义，再拼 HTML，避免把 X 内容当标记注入。
 */
export function linkify(text) {
  const raw = text === null || text === undefined ? "" : String(text);
  if (!raw) return "";
  let out = "";
  let last = 0;
  TOKEN_RE.lastIndex = 0;
  let match = TOKEN_RE.exec(raw);
  while (match !== null) {
    const token = match[0];
    const start = match.index;
    const prev = start > 0 ? raw.charAt(start - 1) : "";
    out += escapeHtml(raw.slice(last, start));
    if (token.slice(0, 4).toLowerCase() === "http") {
      const trimmed = token.replace(TRAILING_PUNCT_RE, "");
      const suffix = token.slice(trimmed.length);
      out +=
        '<a href="' + escapeAttr(trimmed) + '" target="_blank" rel="nofollow noopener">' +
        escapeHtml(trimmed) + "</a>" + escapeHtml(suffix);
    } else if (token.charAt(0) === "@" && !WORD_CHAR_RE.test(prev)) {
      const name = token.slice(1);
      out +=
        '<a href="' + escapeAttr(userHref(name)) + '" rel="nofollow">@' +
        escapeHtml(name) + "</a>";
    } else if (token.charAt(0) === "#" && prev !== "#" && !WORD_CHAR_RE.test(prev)) {
      const tag = token.slice(1);
      out +=
        '<a href="' + escapeAttr(searchHref("#" + tag, "latest")) + '" rel="nofollow">#' +
        escapeHtml(tag) + "</a>";
    } else {
      out += escapeHtml(token);
    }
    last = start + token.length;
    match = TOKEN_RE.exec(raw);
  }
  out += escapeHtml(raw.slice(last));
  return out;
}

/* ============================== 头像 ============================== */
const AVATAR_SIZES = { "": 44, "avatar--sm": 36, "avatar--xs": 22, "avatar--lg": 54 };

export function renderAvatar(author, sizeClass) {
  const a = author && typeof author === "object" ? author : {};
  const src = firstText(a.avatar);
  const name = firstText(a.name, a.screenName, "?");
  const modifier = sizeClass ? " " + sizeClass : "";
  const size = AVATAR_SIZES[sizeClass || ""] || 44;
  if (src) {
    return (
      '<img class="avatar' + modifier + '" src="' + escapeAttr(src) +
      '" alt="" width="' + size + '" height="' + size +
      '" loading="lazy" decoding="async">'
    );
  }
  return (
    '<span class="avatar' + modifier + ' avatar-fallback" aria-hidden="true">' +
    escapeHtml(firstChar(name)) + "</span>"
  );
}

/* ============================== 媒体 ============================== */
function mediaLabel(media, lang) {
  if (media.type === "video") return t(lang, "media.video");
  if (media.type === "gif") return t(lang, "media.gif");
  return t(lang, "media.photo");
}

function mediaImg(media, altText, eager) {
  const isVideo = media.type === "video" || media.type === "gif";
  const imageSrc = firstText(media.poster) || (isVideo ? "" : firstText(media.src));
  if (!imageSrc) {
    return (
      '<span class="media-placeholder">' + icon("play") +
      "<span>" + escapeHtml(altText) + "</span></span>"
    );
  }
  return (
    '<img src="' + escapeAttr(imageSrc) + '" alt="' + escapeAttr(altText) +
    '" loading="' + (eager ? "eager" : "lazy") + '" decoding="async" fetchpriority="' + (eager ? "high" : "low") + '">'
  );
}

function renderVideoPlayer(media, eager, lang) {
  const src = firstText(media.src);
  const poster = firstText(media.poster);
  const original = firstText(media.original) || src;
  const label = mediaLabel(media, lang);
  const alt = firstText(media.alt, label);
  const isGif = media.type === "gif";
  const aria = t(lang, "player.aria", { label: label, alt: alt });
  const playLabel = t(lang, "player.play");
  const muteLabel = t(lang, "player.mute");
  const fullLabel = t(lang, "player.fullscreen");
  const openLabel = t(lang, "player.openOriginal");
  const posterHtml = poster
    ? '<img class="xp-player-poster" src="' + escapeAttr(poster) + '" alt="" loading="' +
      (eager ? "eager" : "lazy") + '" decoding="async" fetchpriority="' + (eager ? "high" : "low") +
      '" draggable="false">'
    : '<span class="xp-player-poster xp-player-poster--empty" aria-hidden="true">' + PLAY_SVG + "</span>";
  const muteBtn = isGif
    ? ""
    : '<button type="button" class="xp-player-btn" data-xp-mute aria-label="' + escapeAttr(muteLabel) + '">' +
      '<span class="xp-player-icon xp-icon-volume" aria-hidden="true">' + PLAYER_ICONS.volume + "</span>" +
      '<span class="xp-player-icon xp-icon-muted" aria-hidden="true">' + PLAYER_ICONS.muted + "</span>" +
      "</button>";
  return (
    '<div class="xp-player' + (isGif ? " xp-player--gif" : "") + ' is-paused" data-xp-player' +
      ' data-src="' + escapeAttr(src) + '" data-original="' + escapeAttr(original) + '"' +
      ' data-loop="' + (isGif ? "1" : "0") + '" role="group" aria-label="' + escapeAttr(aria) + '">' +
      '<div class="xp-player-stage">' +
      posterHtml +
      '<video class="xp-player-video" data-xp-video preload="none" playsinline webkit-playsinline' +
      ' aria-hidden="true" tabindex="-1"></video>' +
      '<div class="xp-player-shade" aria-hidden="true"></div>' +
      '<span class="xp-player-tag">' + escapeHtml(label) + "</span>" +
      '<button type="button" class="xp-player-big" data-xp-big aria-label="' + escapeAttr(playLabel) + '">' +
      '<span class="xp-player-icon xp-icon-play" aria-hidden="true">' + PLAYER_ICONS.play + "</span>" +
      '<span class="xp-player-icon xp-icon-replay" aria-hidden="true">' + PLAYER_ICONS.replay + "</span>" +
      "</button>" +
      '<span class="xp-player-spinner" data-xp-spinner aria-hidden="true"></span>' +
      '<div class="xp-player-error" data-xp-error role="alert">' +
      '<span class="xp-player-error-text">' + escapeHtml(t(lang, "player.error")) + "</span>" +
      '<div class="xp-player-error-actions">' +
      '<button type="button" class="xp-player-retry" data-xp-retry>' + escapeHtml(t(lang, "player.retry")) + "</button>" +
      '<a class="xp-player-retry" href="' + escapeAttr(original) + '" target="_blank" rel="nofollow noopener">' +
      escapeHtml(openLabel) + "</a>" +
      "</div></div>" +
      '<div class="xp-player-controls" data-xp-controls>' +
      '<button type="button" class="xp-player-btn xp-player-toggle" data-xp-toggle aria-label="' + escapeAttr(playLabel) + '">' +
      '<span class="xp-player-icon xp-icon-play" aria-hidden="true">' + PLAYER_ICONS.play + "</span>" +
      '<span class="xp-player-icon xp-icon-pause" aria-hidden="true">' + PLAYER_ICONS.pause + "</span>" +
      "</button>" +
      '<input class="xp-player-seek" data-xp-seek type="range" min="0" max="1000" step="1" value="0" aria-label="' +
      escapeAttr(t(lang, "player.seek")) + '" disabled>' +
      '<span class="xp-player-time" data-xp-time>0:00 / 0:00</span>' +
      muteBtn +
      '<button type="button" class="xp-player-btn" data-xp-full aria-label="' + escapeAttr(fullLabel) + '">' +
      '<span class="xp-player-icon xp-icon-expand" aria-hidden="true">' + PLAYER_ICONS.expand + "</span>" +
      '<span class="xp-player-icon xp-icon-collapse" aria-hidden="true">' + PLAYER_ICONS.collapse + "</span>" +
      "</button>" +
      '<a class="xp-player-btn xp-player-open" href="' + escapeAttr(original) + '" target="_blank" rel="nofollow noopener" aria-label="' + escapeAttr(openLabel) + '">' +
      '<span class="xp-player-icon xp-icon-open" aria-hidden="true">' + PLAYER_ICONS.open + "</span>" +
      "</a>" +
      "</div>" +
      '<noscript><a class="xp-player-noscript" href="' + escapeAttr(original) + '" target="_blank" rel="nofollow noopener">' +
      escapeHtml(openLabel) + "</a></noscript>" +
      "</div>" +
      "</div>"
  );
}

function renderSingleMedia(media, eager, lang) {
  const src = firstText(media.src);
  const label = mediaLabel(media, lang);
  const isVideoKind = media.type === "video" || media.type === "gif";
  // 视频拿不到直链时至少显示封面，而不是整块消失
  if (!src && isVideoKind) {
    const ratio = aspectRatio(media.width, media.height, 16 / 9);
    const alt = firstText(media.alt, label);
    const poster = firstText(media.poster);
    const inner = poster
      ? '<img src="' + escapeAttr(poster) + '" alt="' + escapeAttr(alt) + '" loading="lazy" decoding="async" fetchpriority="low">'
      : '<span class="media-placeholder">' + icon("play") + "<span>" + escapeHtml(alt) + "</span></span>";
    return (
      '<span class="media media--single media--video" style="--ar:' + ratio + '">' +
      inner +
      '<span class="media-tag">' +
      escapeHtml(label + t(lang, "media.sourceUnavailable")) +
      "</span>" +
      '<span class="play-badge" aria-hidden="true">' + PLAY_SVG + "</span></span>"
    );
  }
  if (!src) return "";
  const isVideo = isVideoKind;
  const ratio = aspectRatio(media.width, media.height, isVideo ? 16 / 9 : 1.6);
  const alt = firstText(media.alt, label);
  const kind = isVideo ? "media--video" : "media--photo";
  const aria = escapeAttr(t(lang, "media.aria", { label: label, alt: alt }));

  // 视频/GIF 使用自研播放器：统一 4:5 舞台、延迟取流、自定义控件
  if (isVideo) {
    return renderVideoPlayer(media, eager, lang);
  }

  return (
    '<a class="media media--single ' + kind + '" href="' + escapeAttr(src) +
    '" target="_blank" rel="nofollow noopener" style="--ar:' + ratio +
    '" aria-label="' + aria + '">' +
    mediaImg(media, alt, eager) + "</a>"
  );
}

function renderMediaCell(media, lang) {
  const src = firstText(media.src);
  if (!src) {
    return (
      '<span class="media-cell"><span class="media-placeholder">' +
      escapeHtml(t(lang, "media.photo")) + "</span></span>"
    );
  }
  const isVideo = media.type === "video" || media.type === "gif";
  const label = mediaLabel(media, lang);
  const alt = firstText(media.alt, label);
  const tag = isVideo ? '<span class="media-tag">' + escapeHtml(label) + "</span>" : "";
  const play = isVideo ? '<span class="play-badge" aria-hidden="true">' + PLAY_SVG + "</span>" : "";
  return (
    '<a class="media-cell" href="' + escapeAttr(src) +
    '" target="_blank" rel="nofollow noopener" aria-label="' +
    escapeAttr(t(lang, "media.aria", { label: label, alt: alt })) + '">' +
    mediaImg(media, alt) + tag + play + "</a>"
  );
}

/**
 * 媒体网格：1 张=大图；2/3/4 张=网格；视频/GIF 带播放图标与 poster。
 * 无媒体时返回空字符串；缺失 poster 时退化为占位块。
 */
export function renderMedia(media, options) {
  const lang = normalizeUiLang(options && options.lang);
  const list = (Array.isArray(media) ? media : []).filter(Boolean).slice(0, 4);
  if (!list.length) return "";
  if (list.length === 1) return renderSingleMedia(list[0], options && options.eager, lang);
  const compactClass = options && options.compact ? " media--compact" : "";
  return (
    '<div class="media media--' + list.length + compactClass + '">' +
    list.map(function (item) { return renderMediaCell(item, lang); }).join("") + "</div>"
  );
}

/* ============================== 引用推文 ============================== */
export function renderQuoted(tweet, options) {
  const lang = normalizeUiLang(options && options.lang);
  if (!tweet || typeof tweet !== "object") return "";
  const showSensitive = Boolean(options && options.showSensitive);
  if (tweet.sensitive === true && !showSensitive) {
    const settingsHref = options && typeof options.settingsHref === "string" ? options.settingsHref : "";
    return (
      '<div class="tweet-quoted tweet-quoted--filtered" data-sensitive="true" data-filtered="true">' +
      '<p class="sensitive-filter-title">' + escapeHtml(t(lang, "sensitive.filteredTitle")) + "</p>" +
      (settingsHref
        ? '<a class="sensitive-filter-link" href="' + escapeAttr(settingsHref) + '">' +
          escapeHtml(t(lang, "sensitive.openSettings")) + "</a>"
        : "") +
      "</div>"
    );
  }
  const author = tweet.author && typeof tweet.author === "object" ? tweet.author : {};
  const displayName = firstText(author.name, author.screenName, t(lang, "common.unknownUser"));
  const screenName = firstText(author.screenName);
  const href = screenName ? userHref(screenName) : "";
  const nameHtml = href
    ? '<a class="quoted-name" href="' + escapeAttr(href) + '">' + escapeHtml(displayName) + "</a>"
    : '<span class="quoted-name">' + escapeHtml(displayName) + "</span>";
  const handleHtml = screenName
    ? '<span class="quoted-handle">@' + escapeHtml(screenName) + "</span>"
    : "";
  const verified = author.verified ? verifiedBadge(lang) : "";
  const relative = formatRelativeTime(tweet.createdAt, lang);
  const timeHtml = relative ? '<span class="quoted-time">' + escapeHtml(relative) + "</span>" : "";
  const hasText = firstText(tweet.text) !== "";
  // 引用帖正文也带译文钩子（data-tr-text），脚本翻译后会插在整张引用卡下方
  const textHtml = hasText
    ? '<div class="quoted-text"' + trTextAttrs(tweet) + ">" + linkify(tweet.text) + "</div>"
    : "";
  const mediaHtml = renderMedia(tweet.media, { compact: true, lang: lang });
  if (!hasText && !mediaHtml) return "";
  return (
    '<div class="tweet-quoted"><div class="quoted-head">' +
    renderAvatar(author, "avatar--xs") + nameHtml + verified + handleHtml + timeHtml +
    "</div>" + textHtml + mediaHtml + "</div>"
  );
}

/* ============================== 互动数据 ============================== */
export function renderStats(stats, variant, options) {
  const lang = normalizeUiLang(options && options.lang);
  const s = stats && typeof stats === "object" ? stats : {};
  const withLabel = variant === "detail";
  const statusHrefValue = options && options.statusHref ? options.statusHref : "";
  const items = [];
  const push = function (key, value, label) {
    const formatted = formatCount(value, lang);
    if (formatted === null) return;
    items.push(
      '<span class="stat" title="' + escapeAttr(label + " " + formatted) + '">' +
      icon(key) +
      '<span class="stat-num">' + escapeHtml(formatted) + "</span>" +
      (withLabel ? '<span class="stat-label">' + escapeHtml(label) + "</span>" : "") +
      "</span>"
    );
  };
  const replyIndex = items.length;
  push("reply", s.replies, t(lang, "stat.replies"));
  if (statusHrefValue && items[replyIndex]) {
    const inner = items[replyIndex]
      .replace(/^<span class="stat"[^>]*>/, "")
      .replace(/<\/span>$/, "");
    items[replyIndex] =
      '<a class="stat stat-link" href="' + escapeAttr(statusHrefValue) +
      '" title="' + escapeAttr(t(lang, "stat.viewPost")) + '">' + inner + "</a>";
  }
  push("repost", s.reposts, t(lang, "stat.reposts"));
  push("like", s.likes, t(lang, "stat.likes"));
  push("views", s.views, t(lang, "stat.views"));
  if (!items.length) return "";
  return '<div class="tweet-stats">' + items.join("") + "</div>";
}

/* ============================== 帖子卡片 ============================== */
/**
 * 渲染一条帖子。
 * @param {object} tweet CONTRACT 中的 Tweet
 * @param {{variant?: 'list'|'detail'|'reply', from?: string, lang?: 'zh'|'en'}} [options]
 *   lang 决定卡片内全部 UI 文案（回复/转推/喜欢/浏览、媒体标签、敏感内容、相对时间等）
 */
export function renderTweet(tweet, options) {
  const lang = normalizeUiLang(options && options.lang);
  const t0 = tweet && typeof tweet === "object" ? tweet : {};
  const showSensitive = Boolean(options && options.showSensitive);
  const variant = options && options.variant === "detail"
    ? "detail"
    : options && options.variant === "reply"
      ? "reply"
      : "list";
  const sensitive = t0.sensitive === true;
  // 列表中彻底移除敏感帖子（页面会另外统计数量）；详情页保留卡片骨架 + 隐藏提示。
  if (sensitive && !showSensitive && variant !== "detail") return "";
  const author = t0.author && typeof t0.author === "object" ? t0.author : {};
  const displayName = firstText(author.name, author.screenName, t(lang, "common.unknownUser"));
  const screenName = firstText(author.screenName);
  const href = screenName ? userHref(screenName) : "";
  const verified = author.verified ? verifiedBadge(lang) : "";

  const nameHtml = href
    ? '<a class="tweet-name" href="' + escapeAttr(href) + '">' + escapeHtml(displayName) + "</a>"
    : '<span class="tweet-name">' + escapeHtml(displayName) + "</span>";
  const handleHtml = screenName
    ? '<a class="tweet-handle" href="' + escapeAttr(href) + '">@' + escapeHtml(screenName) + "</a>"
    : "";

  const createdIso = isoString(t0.createdAt);
  const relative = formatRelativeTime(t0.createdAt, lang);
  const from = options && typeof options.from === "string" ? options.from : "";
  const timeHref = t0.id ? statusHref(t0.id, from) : href;
  const absolute = formatDateTime(t0.createdAt, lang);
  const timeHtml = relative && timeHref
    ? '<a class="tweet-time" href="' + escapeAttr(timeHref) + '" title="' + escapeAttr(absolute) +
      '"><time datetime="' + escapeAttr(createdIso) + '">' + escapeHtml(relative) + "</time></a>"
    : "";
  const dot = handleHtml && timeHtml ? '<span class="tweet-dot" aria-hidden="true">·</span>' : "";

  const replyTo = t0.replyTo && typeof t0.replyTo === "object" ? t0.replyTo : null;
  const replyToName = replyTo ? firstText(replyTo.screenName) : "";
  const replyToHtml = replyToName
    ? '<p class="tweet-replyto">' + escapeHtml(t(lang, "tweet.replyTo")) +
      ' <a href="' + escapeAttr(userHref(replyToName)) + '">@' +
      escapeHtml(replyToName) + "</a></p>"
    : "";

  const settingsHref = options && typeof options.settingsHref === "string" ? options.settingsHref : "";
  const filtered = sensitive && !showSensitive;
  let contentHtml;
  if (filtered) {
    contentHtml =
      '<div class="tweet-content"><div class="sensitive-filter" role="note" data-filtered="true">' +
      '<p class="sensitive-filter-title">' + escapeHtml(t(lang, "sensitive.filteredTitle")) + "</p>" +
      '<p class="sensitive-filter-desc">' + escapeHtml(t(lang, "sensitive.filteredDesc")) + "</p>" +
      (settingsHref
        ? '<a class="btn btn-ghost sensitive-filter-link" href="' + escapeAttr(settingsHref) + '">' +
          escapeHtml(t(lang, "sensitive.openSettings")) + "</a>"
        : "") +
      "</div></div>";
  } else {
    const hasText = firstText(t0.text) !== "";
    const textHtml = hasText
      ? '<div class="tweet-text"' + trTextAttrs(t0) + ">" + linkify(t0.text) + "</div>"
      : "";
    const mediaHtml = renderMedia(t0.media, { eager: variant === "detail", lang: lang });
    const quotedHtml = t0.quoted ? renderQuoted(t0.quoted, { lang: lang, showSensitive: showSensitive, settingsHref: settingsHref }) : "";
    contentHtml = '<div class="tweet-content">' + textHtml + mediaHtml + quotedHtml + "</div>";
  }

  const statsHtml = renderStats(t0.stats, variant, {
    statusHref: variant === "list" && t0.id ? statusHref(t0.id, from) : "",
    lang: lang,
  });
  const timestampHtml = variant === "detail" && createdIso
    ? '<p class="tweet-timestamp"><time datetime="' + escapeAttr(createdIso) + '">' +
      escapeHtml(absolute) + "</time></p>"
    : "";

  const avatarHtml = renderAvatar(
    author,
    variant === "detail" ? "avatar--lg" : variant === "reply" ? "avatar--sm" : ""
  );
  const avatarWrap = href
    ? '<a class="tweet-avatar" href="' + escapeAttr(href) + '" aria-hidden="true" tabindex="-1">' +
      avatarHtml + "</a>"
    : '<span class="tweet-avatar">' + avatarHtml + "</span>";

  // 详情页把互动数据/时间戳放到 tweet-inner 之外，占满卡片宽度（避免与头像列挤在一起）
  const detailFooter = variant === "detail" ? statsHtml + timestampHtml : "";
  const mainHtml =
    '<div class="tweet-main">' +
    '<div class="tweet-head">' + nameHtml + verified + handleHtml + dot + timeHtml +
    (sensitive && showSensitive
      ? '<span class="sensitive-badge">' + escapeHtml(t(lang, "sensitive.label")) + "</span>"
      : "") +
    "</div>" +
    replyToHtml + contentHtml +
    (variant === "detail" ? "" : statsHtml) +
    "</div>";

  // 列表/回复卡片：整卡覆盖一个链接（点击正文空白处也能进帖子页），内部链接用 z-index 浮在上面
  const hitArea =
    variant !== "detail" && t0.id
      ? '<a class="tweet-hit" href="' + escapeAttr(statusHref(t0.id, from)) +
        '" aria-label="' +
        escapeAttr(t(lang, "tweet.openPost", {
          snippet: firstText(t0.text).slice(0, 40) || "@" + screenName,
        })) + '"></a>'
      : "";

  return (
    '<article class="tweet tweet--' + variant + (sensitive ? " sensitive" : "") +
    (filtered ? " filtered" : "") + '"' +
    attr("data-sensitive", sensitive ? "true" : "") +
    attr("data-filtered", filtered ? "true" : "") +
    attr("data-tweet-id", t0.id) + ">" +
    hitArea +
    '<div class="tweet-inner">' + avatarWrap + mainHtml + "</div>" +
    detailFooter + "</article>"
  );
}

/** 批量渲染；自动过滤 null/undefined 项。options.lang 透传给每张卡片。 */
export function renderTweetList(tweets, options) {
  const showSensitive = Boolean(options && options.showSensitive);
  const list = filterTweets(tweets, showSensitive).tweets;
  if (!list.length) return "";
  return list.map(function (tweet) {
    return renderTweet(tweet, options);
  }).join("\n");
}
