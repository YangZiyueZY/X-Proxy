#!/usr/bin/env node
/**
 * src/pages/_preview.mjs
 *
 * 页面层自测脚本（不启动服务、不占端口）：
 *   1. 用 CONTRACT.md 中的数据结构造样例（1/2/4 张图、视频、引用、敏感内容、空数据）
 *   2. 渲染首页 / 帖子详情 / 用户主页 / 搜索 / 错误页
 *   3. 输出 HTML 到 /tmp/x-proxy-pages/
 *   4. 对渲染结果做关键元素断言 + 标签配对检查
 *   5. 对页面模块执行 node --check 语法校验
 *
 * 运行： node src/pages/_preview.mjs
 * 退出码：0 = 全部通过，1 = 有失败项
 */

import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  renderDocsPage,
  renderErrorPage,
  renderHomePage,
  renderSearchPage,
  renderStatusPage,
  renderUserPage,
} from "./index.js";
import {
  tweetVideoSensitive,
  tweetEdgeCase,
  statusPage,
  statusPageNoReplies,
  statusPageSensitive,
  statusPageEn,
  statusPageJa,
  userPage,
  userPageWithBanner,
  userPageEn,
  searchPage,
  searchPageTop,
  searchPageEmpty,
  searchPageEn,
} from "./_fixtures.mjs";

import { linkify } from "./tweet.js";
import { CSS, CSS_TOKENS } from "./layout.js";
import {
  TR_LANGS,
  UI_LANGS,
  dictionaryStats,
  langName,
  messageKeys,
  normalizeSourceLang,
  normalizeTrLang,
  normalizeUiLang,
  t,
} from "./i18n.js";
import { i18nConfigScript, renderHomeScript, renderTranslateScript } from "./client.js";

const HERE = import.meta.dirname;
const OUT_DIR = process.env.PREVIEW_OUT || "/tmp/x-proxy-pages";
const NOW = Date.now();
const ago = (hours) => new Date(NOW - hours * 3600 * 1000).toISOString();

/* 样例数据见 ./_fixtures.mjs（页面自测与集成测试共用） */

/* ============================== 渲染 ============================== */
const outputs = {
  "home.html": renderHomePage(),
  "status.html": renderStatusPage(statusPage),
  "status-no-replies.html": renderStatusPage(statusPageNoReplies),
  "status-sensitive.html": renderStatusPage(Object.assign({}, statusPageSensitive, { showSensitive: true })),
  "status-sensitive-hidden.html": renderStatusPage(statusPageSensitive),
  "status-edge.html": renderStatusPage({ tweet: tweetEdgeCase, replies: [] }),
  "user.html": renderUserPage(userPage),
  "user-banner.html": renderUserPage(userPageWithBanner),
  "search.html": renderSearchPage(searchPage),
  "search-top.html": renderSearchPage(searchPageTop),
  "search-empty.html": renderSearchPage(searchPageEmpty),
  "search-notice.html": renderSearchPage(
    Object.assign({}, searchPage, {
      notice: "搜索当前需要登录 Cookie，未配置时可能返回空结果或 401。",
    })
  ),
  "search-notice-html.html": renderSearchPage(
    Object.assign({}, searchPage, {
      notice: "<p>配置 <code>X_AUTH_TOKEN</code> 后即可恢复搜索结果。</p>",
      noticeTone: "info",
    })
  ),
  "error-401.html": renderErrorPage(
    401,
    "搜索需要登录 Cookie，请配置 X_AUTH_TOKEN 后重试。",
    "<p>错误码：<code>auth_required</code></p>"
  ),
  "error-404.html": renderErrorPage(
    404,
    "这条帖子不存在，或者链接里少了 <script>alert(1)</script> 这样的内容。",
    "<p>示例附加信息：<code>/status/abc</code> 不是合法的帖子 ID。</p>"
  ),
  "error-500.html": renderErrorPage(500, "上游接口暂时没有响应。"),
  "home-en.html": renderHomePage({ lang: "en", tr: "en" }),
  "home-tr-hant.html": renderHomePage({ lang: "zh", tr: "zh-TW" }),
  "status-en.html": renderStatusPage(statusPageEn),
  "status-ja.html": renderStatusPage(statusPageJa),
  "user-en.html": renderUserPage(userPageEn),
  "search-en.html": renderSearchPage(searchPageEn),
  "error-en-404.html": renderErrorPage(
    404,
    "This post does not exist.",
    "<p>Error code <code>not_found</code>.</p>",
    "en"
  ),
  "docs.html": renderDocsPage({ origin: "https://x.example", searchEnabled: true }),
  "docs-en.html": renderDocsPage({ origin: "https://x.example", searchEnabled: false, lang: "en" }),
};

/* ============================== 断言 ============================== */
const failures = [];
let checks = 0;

function check(name, condition, detail) {
  checks += 1;
  if (!condition) failures.push(name + (detail ? "（" + detail + "）" : ""));
}

function has(html, needle, label) {
  check(label, html.includes(needle), "缺少片段：" + needle);
}

function hasNot(html, needle, label) {
  check(label, !html.includes(needle), "不应出现：" + needle);
}

const BALANCE_TAGS = [
  "div", "article", "section", "span", "a", "svg", "form", "ul", "li",
  "p", "header", "footer", "nav", "main", "h1", "h2", "time", "button", "label", "code",
  "select", "option", "table", "thead", "tbody", "tr", "th", "td", "pre", "strong", "b",
];

/** 取出页面里的所有内联 <script>（不含外链，本层不应出现外链脚本）。 */
function inlineScripts(html) {
  const out = [];
  const re = /<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi;
  let match = re.exec(html);
  while (match !== null) {
    out.push(match[1]);
    match = re.exec(html);
  }
  return out;
}

function checkBalanced(html, label) {
  const stripped = html
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "");
  for (const tag of BALANCE_TAGS) {
    const open = (stripped.match(new RegExp("<" + tag + "(?=[\\s>])", "gi")) || []).length;
    const close = (stripped.match(new RegExp("</" + tag + ">", "gi")) || []).length;
    if (open !== close) {
      check(label + " 标签配对 <" + tag + ">", false, open + " 开 / " + close + " 闭");
    }
  }
}

const home = outputs["home.html"];
has(home, '<html lang="zh-CN">', "首页 lang=zh-CN");
has(home, '<meta name="viewport"', "首页 viewport");
has(home, '<form class="search-form" action="/search" method="get"', "首页搜索表单 GET /search");
has(home, 'name="q"', "首页搜索字段 q");
has(home, 'data-status-form', "首页帖子链接表单");
has(home, 'action="/status" method="get"', "首页表单 GET /status");
has(home, "window.location.assign('/status/' + match[1])", "首页内联脚本抽取帖子 ID");
has(home, 'href="/search?q=OpenAI&amp;f=latest"', "首页示例话题链接");
has(home, "<h1>在轻量界面里浏览 X</h1>", "首页大标题");
has(home, '<header class="site-header">', "首页 header");
has(home, '<main id="main" class="site-main">', "首页 main");
has(home, '<footer class="site-footer">', "首页 footer");
has(home, "<title>X Proxy · 轻量 X/Twitter 只读代理</title>", "首页 title");
has(home, 'aria-current="page"', "首页导航当前项");

const status = outputs["status.html"];
has(status, 'class="tweet tweet--detail"', "详情页主题卡片");
has(status, 'class="media media--single media--photo"', "详情页单图大图");
has(status, "--ar:0.750", "详情页单图按原始比例（1200x1600）");
has(status, 'class="tweet-quoted"', "详情页引用推文嵌套小卡片");
has(status, "回复 <a href=\"/u/nightwalk\">@nightwalk</a>", "详情页 replyTo 提示");
has(status, "tweet--reply", "详情页回复列表");
has(status, 'class="badge"', "认证徽章");
has(status, 'href="https://example.com/gallery/42?from=timeline&amp;via=share"', "正文外链转 <a> 并转义 &");
has(status, 'target="_blank" rel="nofollow noopener"', "外链 rel=nofollow noopener");
has(status, 'href="/search?q=%23%E6%91%84%E5%BD%B1&amp;f=latest"', "正文 #话题 站内链接");
has(status, 'href="/u/ItsMell326821"', "作者站内链接");
has(status, '<time datetime="', "语义化 time 元素");
has(status, "3小时前", "相对时间 3小时前");
has(status, "2,150", "点赞千分位");
has(status, "12.3K", "浏览数原样保留");
has(status, "<h2 class=\"section-head\" id=\"replies-heading\">回复", "回复区标题");
hasNot(status, 'class="media media--2"', "详情页单图无网格");
hasNot(status, "暂无回复", "有回复时不显示空态");

const noReplies = outputs["status-no-replies.html"];
has(noReplies, "暂无回复", "无回复空态文案");
has(noReplies, 'class="media media--2"', "2 张图网格");
has(noReplies, "3,204", "浏览数为数字时千分位");

const sensitive = outputs["status-sensitive.html"];
has(sensitive, 'class="tweet tweet--detail sensitive"', "敏感内容 sensitive 类");
has(sensitive, 'data-sensitive="true"', "敏感内容 data-sensitive 标记");
has(sensitive, 'sensitive-badge', "展示模式下带敏感内容标签");
hasNot(sensitive, 'class="sensitive-filter"', "展示模式不显示过滤占位");
has(sensitive, 'class="xp-player', "视频自定义播放器容器");
has(sensitive, 'data-xp-player', "视频播放器 data 标记");
has(sensitive, "<video", "视频内联播放器");
has(sensitive, "preload=\"none\"", "视频默认不预加载");
has(sensitive, 'data-xp-big', "播放器自带大播放按钮");
has(sensitive, 'class="xp-player-controls"', "播放器自带控制条");
has(sensitive, "aspect-ratio:4/5", "播放器统一 4:5 舞台");
has(sensitive, "MAX_LOADED", "页面注入播放器脚本");
check("视频未使用原生 controls 属性", !/<video[^>]*\scontrols(?:\s|>)/.test(sensitive), "仍存在 controls 属性");
has(sensitive, 'class="xp-player-poster"', "视频封面由懒加载图片承载");
has(sensitive, "88.1K", "视频帖浏览数");

const sensitiveHidden = outputs["status-sensitive-hidden.html"];
has(sensitiveHidden, 'class="tweet tweet--detail sensitive filtered"', "隐藏模式带 filtered 类");
has(sensitiveHidden, 'class="sensitive-filter"', "隐藏模式显示敏感内容占位");
has(sensitiveHidden, 'data-filtered="true"', "隐藏模式标记 data-filtered");
hasNot(sensitiveHidden, "这段 30 秒的延时", "隐藏模式不泄漏正文");
hasNot(sensitiveHidden, "/media/pbs.twimg.com/ext_tw_video_thumb", "隐藏模式不泄漏媒体");
has(sensitiveHidden, "/settings?", "隐藏模式提供设置入口");

const edge = outputs["status-edge.html"];
check("极端数据不崩溃（空作者/空正文/null stats）", typeof edge === "string" && edge.length > 500);
has(edge, "未知用户", "空作者回退为未知用户");
has(edge, "<title>未知用户 的帖子", "极端数据 title 正常");

const user = outputs["user.html"];
has(user, 'class="profile-banner" role="img" aria-label="默认封面"', "无 banner 时的渐变兜底");
has(user, 'class="profile-avatar"', "用户头像");
has(user, "1.2万", "粉丝数 12345 -> 1.2万");
has(user, "678", "关注数千分位");
has(user, "加入于 2024年1月", "加入时间");
has(user, 'href="https://example.com/portfolio" target="_blank" rel="nofollow noopener"', "个人网站外链");
has(user, "夜拍 / 胶片 / 城市观察。", "简介正文");
has(user, "最近帖子", "用户帖子区标题");
has(user, "tweet--list", "用户时间线卡片");
has(user, "media--4", "4 张图网格");

const userBanner = outputs["user-banner.html"];
has(userBanner, 'class="profile-banner"><img src="/media/pbs.twimg.com/profile_banners/', "有 banner 时渲染图片");
has(userBanner, "暂无帖子", "无帖子空态");

const search = outputs["search.html"];
has(search, 'name="f" value="latest"', "搜索表单携带排序参数");
has(search, 'class="tab is-active" href="/search?q=%E5%8E%9F%E7%A5%9E&amp;f=latest"', "Latest tab 激活");
has(search, 'aria-current="page"', "激活 tab 的 aria-current");
has(search, 'href="/search?q=%E5%8E%9F%E7%A5%9E&amp;f=latest&amp;cursor=DAABCgABGZ123%3D%3D"', "cursor 加载更多链接");
has(search, "加载更多", "加载更多文案");
has(search, "本页 2 条", "结果计数");
has(search, "关于 “原神”", "结果说明包含关键词");

const searchTop = outputs["search-top.html"];
has(searchTop, 'class="tab" href="/search?q=%E5%8E%9F%E7%A5%9E&amp;f=latest"', "Top 页 Latest 未激活");
has(searchTop, 'class="tab is-active" href="/search?q=%E5%8E%9F%E7%A5%9E&amp;f=top"', "Top tab 激活");
hasNot(searchTop, "加载更多", "无 cursor 时不显示加载更多");

const searchEmpty = outputs["search-empty.html"];
has(searchEmpty, "没有找到相关帖子", "搜索空态");
hasNot(searchEmpty, 'class="notice', "未传 notice 时不渲染提示卡");

const searchNotice = outputs["search-notice.html"];
has(searchNotice, 'class="notice notice--warning" role="status"', "notice 提示卡（warning）");
has(searchNotice, "搜索当前需要登录 Cookie", "notice 纯文本正常渲染");
has(searchNotice, '<span class="notice-icon">', "notice 带内联图标");
const boxAt = searchNotice.indexOf('<div class="search-box">');
const noticeAt = searchNotice.indexOf('<div class="notice notice--warning" role="status">');
const tabsAt = searchNotice.indexOf('<nav class="tabs"');
check(
  "notice 位于搜索框之后、结果之前",
  boxAt > 0 && noticeAt > boxAt && tabsAt > noticeAt,
  "boxAt=" + boxAt + " noticeAt=" + noticeAt + " tabsAt=" + tabsAt
);

const searchNoticeHtml = outputs["search-notice-html.html"];
has(searchNoticeHtml, 'class="notice notice--info"', "notice 支持 info 色调");
has(searchNoticeHtml, "<code>X_AUTH_TOKEN</code>", "notice 支持 HTML 片段");
check("notice HTML 模式未转义 code 标签", !searchNoticeHtml.includes("&lt;code&gt;X_AUTH_TOKEN"));

const error401 = outputs["error-401.html"];
has(error401, 'class="error-code" aria-hidden="true">401', "401 错误页状态码");
has(error401, "需要授权", "401 错误页标题");
has(error401, "搜索需要登录 Cookie", "401 错误页说明");
has(error401, "<code>auth_required</code>", "401 错误页 extraHtml");

// notice 纯文本模式必须转义尖括号内容
const noticeEscape = renderSearchPage({
  query: "x",
  product: "Latest",
  tweets: [],
  cursor: null,
  notice: "缺少 Cookie <script>alert(1)</script> 时会失败",
});
has(noticeEscape, "&lt;script&gt;alert(1)&lt;/script&gt;", "notice 纯文本被转义");
hasNot(noticeEscape, "<script>alert(1)</script>", "notice 纯文本未注入 script");

const error404 = outputs["error-404.html"];
has(error404, 'class="error-code" aria-hidden="true">404', "错误页状态码");
has(error404, "页面走丢了", "404 标题");
has(error404, "&lt;script&gt;alert(1)&lt;/script&gt;", "错误信息被转义");
hasNot(error404, "<script>alert(1)</script>", "错误信息未注入原始 script");
has(error404, "<code>/status/abc</code>", "extraHtml 原样插入");
has(error404, 'href="/"', "错误页返回首页");

const error500 = outputs["error-500.html"];
has(error500, ">500<", "500 状态码");
has(error500, "服务暂时不可用", "500 标题");

for (const [name, html] of Object.entries(outputs)) {
  check(name + " 非空", typeof html === "string" && html.length > 200);
  checkBalanced(html, name);
}

/* ---------- 正文链接识别与转义（不依赖网络） ---------- */
check("linkify 转义 <img onerror>", linkify('<img src=x onerror=alert(1)>').includes("&lt;img"));
check("linkify 不把引号带进 href", linkify('https://example.com/a"b').includes('href="https://example.com/a"'));
check("linkify 识别 @提及", linkify("@foo 你好").includes('<a href="/u/foo" rel="nofollow">@foo</a>'));
check("linkify 邮箱不被误判为提及", linkify("a@b.com").includes("<a") === false);
check("linkify 识别 #话题", linkify("#摄影 不错").includes('href="/search?q=%23'));
check("linkify 保留换行", linkify("第一行\n第二行").includes("\n"));
check("linkify 空值返回空串", linkify(null) === "" && linkify("") === "");

/* ---------- 未在样例文件中的结构：3 图网格 / 视频无 poster ---------- */
const threePhotos = {
  id: "3",
  createdAt: ago(5),
  text: "三张",
  author: { name: "三人行", screenName: "three", avatar: "", verified: false },
  stats: { replies: 1, reposts: 1, likes: 1, views: 1 },
  media: [1, 2, 3].map((n) => ({
    type: "photo",
    src: "/media/pbs.twimg.com/media/three" + n + "?format=jpg&name=large",
    poster: null,
    width: 1200,
    height: 900,
    alt: "图 " + n,
  })),
  quoted: null,
  replyTo: null,
  sensitive: false,
};
const threePhotosHtml = renderStatusPage({ tweet: threePhotos, replies: [] });
has(threePhotosHtml, 'class="media media--3"', "3 张图网格");
checkBalanced(threePhotosHtml, "3 张图页");
outputs["status-three-photos.html"] = threePhotosHtml;

const videoNoPoster = Object.assign({}, tweetVideoSensitive, {
  id: "4",
  media: [
    {
      type: "video",
      src: "/media/video.twimg.com/ext_tw_video/1700000000000/pu/vid/1280x720/noposter.mp4",
      poster: null,
      width: 1280,
      height: 720,
      alt: "无封面视频",
    },
  ],
});
const videoNoPosterHtml = renderStatusPage({ tweet: videoNoPoster, replies: [], showSensitive: true });
has(videoNoPosterHtml, "<video", "缺 poster 时仍渲染播放器");
has(videoNoPosterHtml, "xp-player-poster--empty", "缺 poster 时仍使用统一播放器占位");
has(videoNoPosterHtml, "打开原视频", "缺 poster 时有原视频兜底");
checkBalanced(videoNoPosterHtml, "无 poster 视频页");
outputs["status-video-no-poster.html"] = videoNoPosterHtml;

/* ---------- 数据层新形态：views 字符串 + bookmarks 为 null ---------- */
const statsVariants = renderStatusPage({
  tweet: Object.assign({}, statusPage.tweet, {
    id: "5",
    stats: { replies: 0, reposts: 4, likes: 56, views: "50.2K", bookmarks: null },
  }),
  replies: [],
});
has(statsVariants, "50.2K", "views 为字符串时原样展示");
has(statsVariants, 'title="浏览 50.2K"', "views 字符串用于 title");
check(
  "bookmarks=null 不影响渲染",
  statsVariants.includes("tweet-stats") &&
    !statsVariants.replace(/<script[\s\S]*?<\/script>/g, "").includes("undefined")
);

/* ---------- 设计系统令牌 ---------- */
has(CSS_TOKENS, "--accent:#1d9bf0", "主色令牌 #1d9bf0");
has(CSS_TOKENS, "prefers-color-scheme:dark", "深色模式媒体查询");
has(CSS_TOKENS, "--maxw:680px", "最大内容宽度 680px");
has(CSS, "border-radius:var(--radius)", "卡片圆角令牌");
has(CSS, "@media (prefers-reduced-motion:reduce)", "减少动效偏好");
check("无外部字体/CDN 引用", !/fonts.googleapis|cdn.|<link[^>]+href="http/i.test(CSS + outputs["home.html"]));

/* ============================== i18n 字典与工具 ============================== */
const dict = dictionaryStats();
check(
  "i18n 中英键数一致",
  dict.zh === dict.en && dict.missingInEn.length === 0 && dict.extraInEn.length === 0,
  JSON.stringify(dict)
);
check("i18n 字典规模 >= 150 键", dict.zh >= 150, "zh=" + dict.zh + " en=" + dict.en);
check("界面语言白名单 zh,en", UI_LANGS.join(",") === "zh,en");
check("翻译语言白名单 zh,zh-TW,en,ja,ko", TR_LANGS.join(",") === "zh,zh-TW,en,ja,ko");
check(
  "默认界面语言为中文",
  normalizeUiLang(undefined) === "zh" &&
    normalizeUiLang("") === "zh" &&
    normalizeUiLang("zh") === "zh" &&
    normalizeUiLang("EN") === "en" &&
    normalizeUiLang("fr") === "zh"
);
check(
  "normalizeTrLang 识别 5 个 code 与别名",
  normalizeTrLang("zh") === "zh" &&
    normalizeTrLang("zh-TW") === "zh-TW" &&
    normalizeTrLang("zh-tw") === "zh-TW" &&
    normalizeTrLang("zh-Hant") === "zh-TW" &&
    normalizeTrLang("zh-cn") === "zh" &&
    normalizeTrLang("ja") === "ja" &&
    normalizeTrLang("bogus") === "zh"
);
check(
  "normalizeSourceLang 与 translate.js 的 langBase 对齐",
  normalizeSourceLang("zh-cn") === "zh" &&
    normalizeSourceLang("zh-Hans") === "zh" &&
    normalizeSourceLang("zh-tw") === "zh-TW" &&
    normalizeSourceLang("zh-Hant") === "zh-TW" &&
    normalizeSourceLang("en-US") === "en" &&
    normalizeSourceLang("ja") === "ja" &&
    normalizeSourceLang("und") === "" &&
    normalizeSourceLang("qme") === "" &&
    normalizeSourceLang("") === ""
);
check(
  "跳过判定：同语言跳过",
  normalizeSourceLang("zh-cn") === normalizeTrLang("zh") &&
    normalizeSourceLang("zh-Hant") === normalizeTrLang("zh-TW") &&
    normalizeSourceLang("ja") === normalizeTrLang("ja") &&
    normalizeSourceLang("en") === normalizeTrLang("en")
);
check(
  "跳过判定：简↔繁互译不跳过",
  normalizeSourceLang("zh") !== normalizeTrLang("zh-TW") &&
    normalizeSourceLang("zh-TW") !== normalizeTrLang("zh")
);
check(
  "跳过判定：未知/空语言不跳过",
  normalizeSourceLang("und") === "" &&
    normalizeSourceLang("qme") === "" &&
    normalizeSourceLang("") === "" &&
    normalizeSourceLang("und") !== normalizeTrLang("zh")
);
check(
  "langName：中英名称与未知回退",
  langName("ja", "zh") === "日语" &&
    langName("ja", "en") === "Japanese" &&
    langName("zh-TW", "en") === "Traditional Chinese" &&
    langName("zh", "zh") === "中文" &&
    langName("en", "zh") === "英语" &&
    langName("", "zh") === "" &&
    langName("und", "en") === "" &&
    langName("qme", "zh") === ""
);
check(
  "t() 中文变量替换",
  t("zh", "search.meta", { query: "原神", product: "Latest", count: 40 }) ===
    "关于 “原神” 的 Latest 结果 · 本页 40 条"
);
check("t() 英文变量替换", t("en", "user.onPage", { count: 40 }) === "40 on this page");
check("t() 未知 key 回退 key", t("en", "no.such.key") === "no.such.key");
check("t() 未知语言回退中文", t("fr", "nav.home") === "首页");

// 每个 key 的中英占位符集合必须一致（避免英文丢 {vars}）
const placeholderMismatches = [];
for (const key of messageKeys()) {
  const zhVars = (t("zh", key).match(/\{(\w+)\}/g) || []).slice().sort().join(",");
  const enVars = (t("en", key).match(/\{(\w+)\}/g) || []).slice().sort().join(",");
  if (zhVars !== enVars) placeholderMismatches.push(key + "(" + zhVars + " vs " + enVars + ")");
}
check("中英占位符集合一致", placeholderMismatches.length === 0, placeholderMismatches.join(" ; "));

// 英文 UI 文案不得残留中文（docs 代码样例、语言原生名 ui.*/tr.* 除外）
const cjkUiKeys = messageKeys().filter((key) => {
  if (key.startsWith("docs.")) return false;
  if (key.startsWith("ui.") || key.startsWith("tr.")) return false;
  return /[\u4e00-\u9fff]/.test(t("en", key));
});
check("英文 UI 文案不含中文", cjkUiKeys.length === 0, cjkUiKeys.join(","));

// 动态拼接的 key（tr.zh / ui.en / error.title.404 等）必须齐全
const dynamicMissing = [];
for (const code of TR_LANGS) {
  for (const l of UI_LANGS) if (t(l, "tr." + code) === "tr." + code) dynamicMissing.push(l + ":tr." + code);
}
for (const code of UI_LANGS) {
  for (const l of UI_LANGS) if (t(l, "ui." + code) === "ui." + code) dynamicMissing.push(l + ":ui." + code);
}
for (const code of [400, 401, 403, 404, 410, 429, 500, 502, 503, 504]) {
  for (const l of UI_LANGS) {
    if (t(l, "error.title." + code) === "error.title." + code) dynamicMissing.push(l + ":error.title." + code);
  }
}
check("动态 key（tr.* / ui.* / error.title.*）齐全", dynamicMissing.length === 0, dynamicMissing.join(","));

// 源码里写死的 i18n key（t(lang, "...") / t0("...") / 硬编码 key 字面量）都必须在字典里
const sourceFiles = ["layout.js", "tweet.js", "index.js", "docs.js", "client.js"].map((file) =>
  join(HERE, file)
);
const usedKeys = new Set();
for (const file of sourceFiles) {
  const text = readFileSync(file, "utf8");
  for (const m of text.matchAll(/(?:\bt|t0)\(\s*(?:lang|l|"zh"|"en")\s*,\s*"([A-Za-z0-9_.-]+)"/g)) {
    usedKeys.add(m[1]);
  }
  for (const m of text.matchAll(
    /"((?:docs|home|search|status|user|tweet|nav|error|common|media|stat|sensitive|tr|layout|site|back|ui)\.[A-Za-z0-9.-]+)"/g
  )) {
    usedKeys.add(m[1]);
  }
}
const knownKeys = new Set(messageKeys());
const missingKeys = [...usedKeys].filter((key) => !key.endsWith(".") && !knownKeys.has(key));
check("源码引用的 i18n key 均在字典中", missingKeys.length === 0, missingKeys.join(","));

/* ============================== 首页设置卡片 ============================== */
has(home, 'class="settings-form" action="/settings" method="get"', "首页设置表单 GET /settings");
has(home, '<input type="hidden" name="back" value="/">', "设置表单 hidden back=/");
has(home, '<select class="select" id="set-ui" name="ui">', "设置：界面语言 select");
has(home, '<select class="select" id="set-tr" name="tr">', "设置：翻译语言 select");
has(home, '<select class="select" id="set-sensitive" name="sensitive">', "设置：敏感内容 select");
has(home, '<option value="hide" selected>隐藏</option>', "敏感内容默认选中隐藏");
has(home, '<option value="show">显示</option>', "敏感内容可选显示");
has(home, '<option value="zh" selected>中文</option>', "界面语言默认选中中文");
has(home, '<option value="zh-TW">繁體中文</option>', "翻译语言含繁體中文");
has(home, '<option value="en">English</option>', "翻译语言含 English");
has(home, '<option value="ja">日本語</option>', "翻译语言含日本語");
has(home, '<option value="ko">한국어</option>', "翻译语言含한국어");
has(home, "帖子翻译由 X 原生翻译提供；失败时保留原文并给出提示。", "设置卡说明（翻译来源与失败提示）");
has(home, ">保存设置</button>", "设置保存按钮");
check(
  "设置卡位于 hero 之后、试试这些之前",
  home.indexOf('id="home-settings"') > home.indexOf('class="hero"') &&
    home.indexOf('id="home-settings"') < home.indexOf('id="home-try"')
);

const homeHant = outputs["home-tr-hant.html"];
has(homeHant, '<option value="zh-TW" selected>繁體中文</option>', "tr=zh-TW 时预选繁體中文");
has(homeHant, 'window.__XP_I18N__={"ui":"zh","tr":"zh-TW"}', "tr=zh-TW 注入配置");

const homeEn = outputs["home-en.html"];
has(homeEn, '<html lang="en">', "英文首页 html lang=en");
has(homeEn, "<title>X Proxy · Lightweight read-only X/Twitter proxy</title>", "英文首页 title");
has(homeEn, "<h1>Browse X in a lightweight interface</h1>", "英文首页大标题");
has(homeEn, 'aria-label="Main navigation"', "英文导航 aria-label");
has(homeEn, "Skip to main content", "英文 skip link");
has(homeEn, 'id="home-settings">Settings</h2>', "英文设置卡片标题");
has(homeEn, ">Interface language</label>", "英文界面语言标签");
has(homeEn, ">Translation language</label>", "英文翻译语言标签");
has(homeEn, ">Save settings</button>", "英文保存按钮");
has(homeEn, '<option value="zh">Chinese</option>', "英文翻译语言 Chinese");
has(homeEn, '<option value="zh-TW">Traditional Chinese</option>', "英文翻译语言 Traditional Chinese");
has(homeEn, '<option value="ja">Japanese</option>', "英文翻译语言 Japanese");
has(homeEn, '<option value="ko">Korean</option>', "英文翻译语言 Korean");
has(homeEn, '<option value="en" selected>English</option>', "英文界面下 tr=en 预选");
has(homeEn, 'window.__XP_I18N__={"ui":"en","tr":"en"}', "英文首页注入配置");
has(homeEn, 'href="/search?q=Design&amp;f=latest"', "英文首页话题 chips 本地化");
has(homeEn, "Post translations come from X", "英文设置说明");
has(homeEn, '>API docs</a>', "英文页脚 API docs");
has(homeEn, '>Status</a>', "英文页脚 Status");
hasNot(homeEn, "在轻量界面里浏览 X", "英文首页无中文标题");
hasNot(homeEn, "保存设置", "英文首页无中文保存按钮");

/* ============================== 英文 / 日文页面 ============================== */
const statusEn = outputs["status-en.html"];
has(statusEn, '<html lang="en">', "英文详情页 html lang=en");
has(statusEn, "<title>Post by Douyin cos · X Proxy</title>", "英文详情页 title");
has(statusEn, 'Replying to <a href="/u/nightwalk">@nightwalk</a>', "英文 replyTo 提示");
has(statusEn, 'id="replies-heading">Replies', "英文回复区标题");
has(statusEn, "3 hours ago", "英文相对时间 3 hours ago");
has(statusEn, 'aria-label="Verified"', "英文认证徽章 aria");
has(statusEn, ">Likes</span>", "英文统计标签 Likes");
has(statusEn, ">Views</span>", "英文统计标签 Views");
has(statusEn, ">Replies</span>", "英文统计标签 Replies");
hasNot(statusEn, "3小时前", "英文详情页无中文相对时间");
hasNot(statusEn, '回复 <a href="/u/nightwalk">', "英文详情页无中文 replyTo");

const statusJa = outputs["status-ja.html"];
has(statusJa, 'data-tr-text data-tweet-id="2124455279358247004" data-lang="ja"', "日文帖 data-lang=ja");
has(statusJa, 'window.__XP_I18N__={"ui":"en","tr":"ja"}', "日文帖页面注入 tr=ja");
has(statusJa, 'id="replies-heading">Replies', "日文帖页界面仍为英文");

const userEn = outputs["user-en.html"];
has(userEn, "<title>@ItsMell326821 on X · X Proxy</title>", "英文用户页 title");
has(userEn, "Joined January 2024", "英文加入时间");
has(userEn, "<b>12.3K</b> Followers", "英文粉丝数 12345 -> 12.3K");
has(userEn, "<b>678</b> Following", "英文关注数");
has(userEn, 'aria-label="Default banner"', "英文默认封面 aria");
has(userEn, ">Recent posts", "英文最近帖子标题");
has(userEn, "2 on this page", "英文本页计数 2 on this page");
has(userEn, 'tweet-tr-meta', "英文用户页含译文样式");
hasNot(userEn, "最近帖子", "英文用户页无中文最近帖子");
hasNot(userEn, "加入于", "英文用户页无中文加入于");

const searchEn = outputs["search-en.html"];
has(searchEn, 'placeholder="Search posts, users or keywords"', "英文搜索 placeholder");
has(searchEn, 'aria-label="Search result order"', "英文排序 tab aria");
has(searchEn, '<label class="sr-only" for="q">Search keywords</label>', "英文搜索框 label");
has(searchEn, "Latest results for “原神” · 2 on this page", "英文结果计数");
has(searchEn, ">Load more", "英文加载更多");
has(searchEn, "<title>Search “原神” · X Proxy</title>", "英文搜索页 title");
hasNot(searchEn, "没有找到相关帖子", "英文搜索页空态不显示");

const errorEn = outputs["error-en-404.html"];
has(errorEn, '<html lang="en">', "英文错误页 html lang=en");
has(errorEn, ">Page not found<", "英文 404 标题");
has(errorEn, 'class="btn btn-primary" href="/">Back to home</a>', "英文返回首页按钮");
has(errorEn, 'class="btn btn-ghost" href="/search">Search</a>', "英文去搜索按钮");
has(errorEn, "<title>404 Page not found · X Proxy</title>", "英文错误页 title");
hasNot(errorEn, "页面走丢了", "英文错误页无中文标题");

/* ============================== 译文钩子 / 配置 / 脚本 ============================== */
const statusZh = outputs["status.html"];
has(statusZh, 'data-tr-text data-tweet-id="2124455279358247136" data-lang="zh"', "帖子正文带 data-tr-text/tweet-id/lang");
has(statusZh, 'data-tr-text data-tweet-id="2124400000000000123" data-lang="zh"', "引用帖正文带 data-tr-text");
check("详情页译文钩子 = 4（正文 + 引用 + 2 条回复）", (statusZh.match(/data-tr-text data-tweet-id=/g) || []).length === 4);
check("用户主页译文钩子 = 每条帖子正文", (outputs["user.html"].match(/data-tr-text data-tweet-id=/g) || []).length === 2);
check("搜索页译文钩子 = 3（含引用）", (outputs["search.html"].match(/data-tr-text data-tweet-id=/g) || []).length === 3);

has(statusZh, 'window.__XP_I18N__={"ui":"zh","tr":"zh"}', "注入 window.__XP_I18N__");
check(
  "译文脚本每页只输出一次",
  (statusZh.match(/\/api\/translate/g) || []).length === 1,
  "count=" + (statusZh.match(/\/api\/translate/g) || []).length
);
check("首页不输出译文脚本", !home.includes('querySelectorAll("[data-tr-text]")'));
check(
  "文档/错误页不输出译文脚本",
  !outputs["docs.html"].includes('querySelectorAll("[data-tr-text]")') &&
    !error404.includes('querySelectorAll("[data-tr-text]")')
);
has(statusZh, 'querySelectorAll("[data-tr-text]")', "脚本选择 [data-tr-text]");
has(statusZh, "MAX_CONCURRENT = 3", "并发上限 3");
has(statusZh, "TIMEOUT_MS = 15000", "请求超时 15s");
has(statusZh, "AbortController", "超时使用 AbortController");
has(statusZh, '"/api/translate"', "调用 /api/translate");
has(statusZh, 'method: "POST"', "POST 请求");
has(statusZh, "text: item.text, to: TR, lang: item.lang", "请求带 id/text/to/lang");
has(statusZh, "from && from === normTag(TR)", "同语言跳过判定");
has(statusZh, "IntersectionObserver", "IntersectionObserver 懒加载");
has(statusZh, 'setAttribute("role", "status")', "译文 meta role=status");
has(statusZh, 'setAttribute("aria-live", "polite")', "译文 meta aria-live=polite");
has(statusZh, '"loading":"翻译中…"', "中文「翻译中」文案");
has(statusZh, '"from":"译自 {lang}"', "中文「译自」文案");
has(statusZh, '"showOriginal":"显示原文"', "中文「显示原文」");
has(statusZh, '"showTranslation":"显示译文"', "中文「显示译文」");
has(statusZh, '"failed":"翻译暂不可用，已显示原文"', "中文失败提示");
has(statusZh, '"failedRate":"X 翻译限流，已显示原文"', "中文限流提示");
has(statusZh, '"retry":"重试"', "中文重试");
has(statusZh, '"ja":"日语"', "中文语言名表含日语");
has(statusZh, '"names"', "注入语言名称表");

has(statusEn, '"loading":"Translating…"', "英文「Translating」文案");
has(statusEn, '"from":"Translated from {lang}"', "英文 Translated from 文案");
has(statusEn, '"showOriginal":"Show original"', "英文 Show original");
has(statusEn, '"showTranslation":"Show translation"', "英文 Show translation");
has(statusEn, '"failed":"Translation unavailable — showing the original"', "英文失败提示");
has(statusEn, '"failedRate":"X translation is rate-limited — showing the original"', "英文限流提示");
has(statusEn, '"retry":"Retry"', "英文 Retry");
has(statusEn, '"ja":"Japanese"', "英文语言名表 Japanese");
has(statusEn, '"zh-TW":"Traditional Chinese"', "英文语言名表 Traditional Chinese");

const statusZhScripts = inlineScripts(statusZh);
check("详情页内联脚本 3 段（配置/返回/译文）", statusZhScripts.length === 3, "count=" + statusZhScripts.length);
check("首页内联脚本 3 段（配置/返回/表单）", inlineScripts(home).length === 3, "count=" + inlineScripts(home).length);

/* ============================== 文档页 ============================== */
const docsZh = outputs["docs.html"];
has(docsZh, "<title>API 文档 · X Proxy</title>", "中文文档 title");
has(docsZh, "端点总览", "中文文档端点总览");
has(docsZh, "POST /api/translate", "文档含翻译端点行");
has(docsZh, "GET /settings", "文档含设置端点行");
has(docsZh, "8 · 翻译与设置", "文档含翻译与设置小节");
has(docsZh, "9 · 敏感内容过滤", "文档含敏感内容过滤小节");
has(docsZh, "sensitive=hide", "文档含 API sensitive 参数示例");
has(docsZh, "media 字段", "文档含媒体对象字段说明");
has(docsZh, "include_sensitive", "文档含 include_sensitive 参数");
has(docsZh, "x-sensitive-filter", "文档含过滤响应头说明");
has(docsZh, "720x1308", "文档含视频变体示例");
has(docsZh, 'aria-current="page"', "文档页导航高亮");

const docsEn = outputs["docs-en.html"];
has(docsEn, '<html lang="en">', "英文文档 html lang=en");
has(docsEn, "<title>API docs · X Proxy</title>", "英文文档 title");
has(docsEn, "Endpoint overview", "英文文档端点总览");
has(docsEn, "Errors and status codes", "英文文档错误码小节");
has(docsEn, "This instance has no login cookie", "英文文档未配置 Cookie 说明");
has(docsEn, "video range (returns 206 + Content-Range)", "英文文档代码注释本地化");
has(docsEn, "Quick start", "英文文档 Quick start");
has(docsEn, "media fields", "英文文档含媒体对象字段说明");
has(docsEn, "x-sensitive-filter", "英文文档含过滤响应头说明");
hasNot(docsEn, "端点总览", "英文文档无中文端点总览");
hasNot(docsEn, "单条帖子", "英文文档无中文小节标题");
hasNot(docsEn, "本实例未配置搜索用 Cookie", "英文文档无中文 Cookie 说明");

/* ============================== 默认值 / 兼容性 ============================== */
check(
  "renderHomePage() 零参 = 中文界面 + 翻译中文",
  renderHomePage().includes('<html lang="zh-CN">') &&
    renderHomePage().includes('window.__XP_I18N__={"ui":"zh","tr":"zh"}')
);
check(
  "非法 lang/tr 回退默认",
  (() => {
    const html = renderHomePage({ lang: "fr", tr: "xx" });
    return html.includes('<html lang="zh-CN">') && html.includes('window.__XP_I18N__={"ui":"zh","tr":"zh"}');
  })()
);
check(
  "renderErrorPage 第 4 参 lang（默认中文）",
  renderErrorPage(404, "x", "", "en").includes(">Page not found<") &&
    renderErrorPage(404, "x").includes(">页面走丢了<")
);

/* ============================== 样式：设置卡 / 译文 meta ============================== */
has(CSS, ".settings-form{", "设置卡样式");
has(CSS, ".select{", "select 样式");
has(CSS, ".tweet-tr-meta{", "译文 meta 样式");
has(CSS, ".tweet-tr-toggle{", "译文按钮样式");
has(CSS, ".tweet-tr-meta--error", "译文失败提示样式");
has(CSS, ".tweet-tr-meta--loading", "译文加载样式");

/* ============================== 无漏翻 key 泄漏 ============================== */
const leakedKeys = [];
for (const key of messageKeys()) {
  for (const [name, html] of Object.entries(outputs)) {
    if (html.includes(key)) leakedKeys.push(key + "@" + name);
  }
}
check("渲染结果无 i18n key 泄漏", leakedKeys.length === 0, leakedKeys.slice(0, 12).join(", "));

/* ============================== 内联脚本语法校验（new Function） ============================== */
let inlineScriptTotal = 0;
let inlineScriptParsed = 0;
for (const [name, html] of Object.entries(outputs)) {
  const scripts = inlineScripts(html);
  inlineScriptTotal += scripts.length;
  scripts.forEach((code, index) => {
    try {
      new Function(code);
      inlineScriptParsed += 1;
    } catch (error) {
      check(name + " 内联脚本 #" + (index + 1) + " 可解析", false, String(error && error.message));
    }
  });
  check(name + " 恰好一个 __XP_I18N__ 配置脚本", (html.match(/window\.__XP_I18N__=/g) || []).length === 1);
}
check("内联脚本全部语法可解析", inlineScriptParsed === inlineScriptTotal && inlineScriptTotal > 0, inlineScriptParsed + "/" + inlineScriptTotal);

for (const [label, html] of [
  ["renderTranslateScript('zh')", renderTranslateScript("zh")],
  ["renderTranslateScript('en')", renderTranslateScript("en")],
  ["renderHomeScript('zh')", renderHomeScript("zh")],
  ["renderHomeScript('en')", renderHomeScript("en")],
  ["i18nConfigScript('en','ja')", i18nConfigScript("en", "ja")],
]) {
  try {
    new Function(inlineScripts(html)[0]);
    check(label + " 可解析", true);
  } catch (error) {
    check(label + " 可解析", false, String(error && error.message));
  }
}

/* ============================== 健壮性：不会抛异常 ============================== */
const guards = [
  ["renderStatusPage({})", () => renderStatusPage({})],
  ["renderStatusPage(null)", () => renderStatusPage(null)],
  ["renderUserPage(undefined)", () => renderUserPage(undefined)],
  ["renderUserPage({user:{}})", () => renderUserPage({ user: {} })],
  ["renderSearchPage({})", () => renderSearchPage({})],
  ["renderSearchPage({tweets:null})", () => renderSearchPage({ query: "x", tweets: null })],
  ["renderErrorPage()", () => renderErrorPage()],
  ["renderStatusPage(空 tweet)", () => renderStatusPage({ tweet: {} })],
];
for (const [label, run] of guards) {
  try {
    const html = run();
    check(label + " 返回 HTML", typeof html === "string" && html.includes("<!DOCTYPE html>"));
  } catch (error) {
    check(label + " 不应抛异常", false, String(error && error.message));
  }
}

/* ============================== 输出文件 ============================== */
mkdirSync(OUT_DIR, { recursive: true });
const written = [];
for (const [name, html] of Object.entries(outputs)) {
  const target = join(OUT_DIR, name);
  writeFileSync(target, html, "utf8");
  written.push({ name: target, bytes: statSync(target).size });
}

/* ============================== node --check 语法校验 ============================== */
const modules = [
  "layout.js",
  "tweet.js",
  "index.js",
  "docs.js",
  "i18n.js",
  "client.js",
  "_fixtures.mjs",
  "_preview.mjs",
].map((file) => join(HERE, file));
for (const file of modules) {
  const result = spawnSync(process.execPath, ["--check", file], { encoding: "utf8" });
  check("node --check " + file.split("/").pop(), result.status === 0, (result.stderr || "").trim());
}

/* ============================== 汇总 ============================== */
console.log("渲染输出目录：" + OUT_DIR);
for (const item of written) {
  console.log("  " + item.name + "  " + (item.bytes / 1024).toFixed(1) + " KB");
}
console.log("");
console.log("断言：" + (checks - failures.length) + "/" + checks + " 通过");
if (failures.length) {
  console.error("");
  console.error("失败项：");
  for (const failure of failures) console.error("  ✗ " + failure);
  process.exitCode = 1;
} else {
  console.log("全部通过 ✔");
}
