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
import { mkdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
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
  userPage,
  userPageWithBanner,
  searchPage,
  searchPageTop,
  searchPageEmpty,
} from "./_fixtures.mjs";

import { linkify } from "./tweet.js";
import { CSS, CSS_TOKENS } from "./layout.js";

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
  "status-sensitive.html": renderStatusPage(statusPageSensitive),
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
];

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
has(sensitive, 'data-reveal', "敏感内容显示按钮");
has(sensitive, 'class="sensitive-mask"', "敏感内容遮罩");
has(sensitive, 'class="media media--single media--video"', "视频单媒体容器");
has(sensitive, "<video", "视频内联播放器");
has(sensitive, "controls", "视频带控制条");
has(sensitive, "poster=", "视频带封面图");
has(sensitive, "88.1K", "视频帖浏览数");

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
const videoNoPosterHtml = renderStatusPage({ tweet: videoNoPoster, replies: [] });
has(videoNoPosterHtml, "<video", "缺 poster 时仍渲染播放器");
has(videoNoPosterHtml, "下载视频", "缺 poster 时有下载兜底");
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
  statsVariants.includes("tweet-stats") && !statsVariants.includes("undefined")
);

/* ---------- 设计系统令牌 ---------- */
has(CSS_TOKENS, "--accent:#1d9bf0", "主色令牌 #1d9bf0");
has(CSS_TOKENS, "prefers-color-scheme:dark", "深色模式媒体查询");
has(CSS_TOKENS, "--maxw:680px", "最大内容宽度 680px");
has(CSS, "border-radius:var(--radius)", "卡片圆角令牌");
has(CSS, "@media (prefers-reduced-motion:reduce)", "减少动效偏好");
check("无外部字体/CDN 引用", !/fonts.googleapis|cdn.|<link[^>]+href="http/i.test(CSS + outputs["home.html"]));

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
const modules = ["layout.js", "tweet.js", "index.js", "_fixtures.mjs", "_preview.mjs"].map((file) =>
  join(HERE, file)
);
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
