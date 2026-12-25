/**
 * src/pages/i18n.js
 * 页面层国际化：界面语言（zh | en）+ 翻译目标语言（zh | zh-TW | en | ja | ko）。
 *
 * 用法：
 *   import { t, normalizeUiLang, normalizeTrLang, langName } from "./i18n.js";
 *   t("en", "nav.home")                  // "Home"
 *   t("zh", "user.onPage", { count: 40 }) // "本页 40 条"
 *   langName("ja", "en")                 // "Japanese"
 *
 * 约定：
 *   - 除 docs.* 外，字典值一律是纯文本（调用方负责 escapeHtml）。
 *   - docs.* 的值是可信的静态 HTML 片段（含 <code> 等内联标签），由 docs.js 直接拼进页面；
 *     其中的 {base} 等变量在传入前已转义。不要在这些值里放外部输入。
 *   - 未知 key 回退中文，再回退 key 本身，避免漏翻导致页面出现 undefined。
 */

export const UI_LANGS = ["zh", "en"];
export const TR_LANGS = ["zh", "zh-TW", "en", "ja", "ko"];

/** 界面语言归一化：只认 en，其余一律中文（默认中文）。 */
export function normalizeUiLang(value) {
  const s = String(value === null || value === undefined ? "" : value).trim().toLowerCase();
  return s === "en" ? "en" : "zh";
}

/** 翻译目标语言归一化：只认 5 个 code，其余回退 zh。 */
export function normalizeTrLang(value) {
  const s = String(value === null || value === undefined ? "" : value).trim();
  if (TR_LANGS.indexOf(s) !== -1) return s;
  const low = s.toLowerCase();
  if (low === "zh-tw" || low === "zh-hant" || low === "zh_hant") return "zh-TW";
  if (low === "zh-cn" || low === "zh-hans" || low === "zh") return "zh";
  if (low === "en" || low === "ja" || low === "ko") return low;
  return "zh";
}

/**
 * 帖子语言归一化（与 src/translate.js 的 langBase 保持一致）：
 *   - 空 / und / zxx / qme / qht / qst → ""（视为未知，不跳过翻译）
 *   - zh-tw / zh-hant → "zh-TW"，zh-cn / zh-hans / zh → "zh"
 *   - 其它：小写并去掉地区/书写系统后缀（en-US → en、zh_Hant 已在上方处理）
 * 与 normalizeTrLang 的结果比较，相等才跳过翻译。
 */
export function normalizeSourceLang(value) {
  const s = String(value === null || value === undefined ? "" : value).trim().toLowerCase();
  if (!s || s === "und" || s === "zxx" || s === "qme" || s === "qht" || s === "qst") return "";
  if (s === "zh-tw" || s === "zh-hant" || s === "zh_hant") return "zh-TW";
  if (s === "zh-cn" || s === "zh-hans" || s === "zh_hans" || s === "zh") return "zh";
  return s.split(/[-_]/)[0];
}

/** 别名：与 translate.js 的 langBase 同名，方便测试和脚本对照。 */
export const langBase = normalizeSourceLang;

/* ============================== 语言名称 ============================== */
const LANG_LABELS = {
  zh: {
    zh: "中文",
    "zh-TW": "繁體中文",
    en: "英语",
    ja: "日语",
    ko: "韩语",
    fr: "法语",
    de: "德语",
    es: "西班牙语",
    pt: "葡萄牙语",
    it: "意大利语",
    ru: "俄语",
    ar: "阿拉伯语",
    hi: "印地语",
    th: "泰语",
    vi: "越南语",
    id: "印尼语",
    ms: "马来语",
    tr: "土耳其语",
    nl: "荷兰语",
    pl: "波兰语",
    uk: "乌克兰语",
    sv: "瑞典语",
    fa: "波斯语",
    he: "希伯来语",
    bn: "孟加拉语",
    ta: "泰米尔语",
    fil: "菲律宾语",
    cs: "捷克语",
    el: "希腊语",
    ro: "罗马尼亚语",
    hu: "匈牙利语",
    da: "丹麦语",
    fi: "芬兰语",
    no: "挪威语",
    sk: "斯洛伐克语",
    bg: "保加利亚语",
    sr: "塞尔维亚语",
    hr: "克罗地亚语",
    ca: "加泰罗尼亚语",
    sw: "斯瓦希里语",
    ur: "乌尔都语",
    my: "缅甸语",
    km: "高棉语",
    lo: "老挝语",
    ne: "尼泊尔语",
    si: "僧伽罗语",
    am: "阿姆哈拉语",
    af: "南非荷兰语",
    sq: "阿尔巴尼亚语",
    hy: "亚美尼亚语",
    az: "阿塞拜疆语",
    ka: "格鲁吉亚语",
    kk: "哈萨克语",
    uz: "乌兹别克语",
    mn: "蒙古语",
  },
  en: {
    zh: "Chinese",
    "zh-TW": "Traditional Chinese",
    en: "English",
    ja: "Japanese",
    ko: "Korean",
    fr: "French",
    de: "German",
    es: "Spanish",
    pt: "Portuguese",
    it: "Italian",
    ru: "Russian",
    ar: "Arabic",
    hi: "Hindi",
    th: "Thai",
    vi: "Vietnamese",
    id: "Indonesian",
    ms: "Malay",
    tr: "Turkish",
    nl: "Dutch",
    pl: "Polish",
    uk: "Ukrainian",
    sv: "Swedish",
    fa: "Persian",
    he: "Hebrew",
    bn: "Bengali",
    ta: "Tamil",
    fil: "Filipino",
    cs: "Czech",
    el: "Greek",
    ro: "Romanian",
    hu: "Hungarian",
    da: "Danish",
    fi: "Finnish",
    no: "Norwegian",
    sk: "Slovak",
    bg: "Bulgarian",
    sr: "Serbian",
    hr: "Croatian",
    ca: "Catalan",
    sw: "Swahili",
    ur: "Urdu",
    my: "Burmese",
    km: "Khmer",
    lo: "Lao",
    ne: "Nepali",
    si: "Sinhala",
    am: "Amharic",
    af: "Afrikaans",
    sq: "Albanian",
    hy: "Armenian",
    az: "Azerbaijani",
    ka: "Georgian",
    kk: "Kazakh",
    uz: "Uzbek",
    mn: "Mongolian",
  },
};

/**
 * 语言显示名（用于「译自 xx」/ 语言列表）。
 * 空、und、qme 等未知值返回 ""（调用方只显示「显示原文」）；
 * 未收录的 code 原样返回，避免显示空标签。
 */
export function langName(code, ui) {
  const c = normalizeSourceLang(code);
  if (!c) return "";
  const table = LANG_LABELS[normalizeUiLang(ui)];
  if (table && table[c]) return table[c];
  const raw = String(code === null || code === undefined ? "" : code).trim();
  return raw || "";
}

/** 供浏览器端注入的语言名称表（已归一化 key）。 */
export function getLangNames(ui) {
  const table = LANG_LABELS[normalizeUiLang(ui)] || LANG_LABELS.zh;
  return Object.assign({}, table);
}

/* ============================== 字典 ============================== */
const MESSAGES = {
  zh: {
    /* ---- 站点外壳 ---- */
    "site.tagline": "轻量 X/Twitter 只读代理",
    "layout.description":
      "通过 Cloudflare Workers 代理浏览 X（Twitter）帖子、用户主页与搜索结果：只读、轻量、服务端渲染。",
    "layout.skip": "跳到主要内容",
    "layout.brandAria": "{site} 首页",
    "layout.navAria": "主导航",
    "layout.footerNote": "{site} · Cloudflare Workers 服务端渲染 · 只读浏览 X 公开内容",
    "nav.home": "首页",
    "nav.search": "搜索",
    "nav.docs": "API",
    "nav.apiDocs": "API 文档",
    "nav.status": "状态",

    /* ---- 通用 ---- */
    "common.unknownUser": "未知用户",
    "common.verified": "已认证",
    "common.loadMore": "加载更多",

    /* ---- 错误页 ---- */
    "error.title.400": "请求有误",
    "error.title.401": "需要授权",
    "error.title.403": "无法访问",
    "error.title.404": "页面走丢了",
    "error.title.410": "内容不可用",
    "error.title.429": "请求过于频繁",
    "error.title.500": "服务暂时不可用",
    "error.title.502": "上游响应异常",
    "error.title.503": "服务暂时不可用",
    "error.title.504": "上游超时",
    "error.generic": "出现了一点问题",
    "error.code": "错误",
    "error.fallback": "请稍后重试。",
    "error.home": "返回首页",
    "error.search": "去搜索",

    /* ---- 帖子详情页 ---- */
    "status.heading": "{name} 的帖子",
    "status.missing": "没有找到这条帖子。",
    "status.missingHint": "它可能已被删除、设为私密，或者链接中的 ID 不正确。",
    "status.from": "来自 @{name} 的帖子",
    "status.replies": "回复",
    "status.loadMoreReplies": "加载更多回复",
    "status.noReplies": "暂无回复",
    "status.noRepliesHint": "这条帖子下没有可显示的回复。",
    "back.searchResults": "搜索结果",
    "back.profile": "用户主页",
    "back.originalPost": "原帖",
    "back.previous": "返回上一页",

    /* ---- 用户主页 ---- */
    "user.missing": "没有找到这个用户。",
    "user.missingHint": "账号可能不存在，或用户名拼写有误。",
    "user.description": "@{name} 在 X 上的主页",
    "user.defaultBanner": "默认封面",
    "user.joined": "加入于 {date}",
    "user.following": "关注",
    "user.followers": "粉丝",
    "user.noTweets": "暂无帖子",
    "user.noTweetsHint": "这个账号近期没有可显示的帖子。",
    "user.recent": "最近帖子",
    "user.onPage": "本页 {count} 条",
    "user.title": "{handle} 的主页",

    /* ---- 搜索页 ---- */
    "search.label": "搜索关键词",
    "search.placeholder": "搜索帖子、用户或关键词",
    "search.button": "搜索",
    "search.orderAria": "搜索结果排序",
    "search.meta": "关于 “{query}” 的 {product} 结果 · 本页 {count} 条",
    "search.emptyTitle": "输入关键词开始搜索",
    "search.emptyHint": "可以搜索关键词、@用户名，或带 # 的话题。",
    "search.noneTitle": "没有找到相关帖子",
    "search.noneHint": "换个关键词，或切换到 Top 试试。",
    "search.title": "搜索",
    "search.titleQuery": "搜索 “{query}”",
    "search.desc": "输入关键词，通过 X Proxy 搜索 X（Twitter）上的帖子。",
    "search.descQuery": "在 X 上搜索 “{query}” 的 {product} 结果。",
    "search.heading": "搜索：{query}",
    "search.headingPlain": "搜索",

    /* ---- 帖子卡片 ---- */
    "tweet.replyTo": "回复",
    "tweet.openPost": "打开帖子：{snippet}",
    "stat.replies": "回复",
    "stat.reposts": "转推",
    "stat.likes": "喜欢",
    "stat.views": "浏览",
    "stat.viewPost": "查看帖子和回复",
    "media.video": "视频",
    "media.gif": "GIF",
    "media.photo": "图片",
    "media.sourceUnavailable": "（源不可用）",
    "media.download": "下载{label}",
    "media.aria": "{label}：{alt}",
    "player.aria": "{label}播放器：{alt}",
    "player.play": "播放",
    "player.pause": "暂停",
    "player.replay": "重播",
    "player.mute": "静音",
    "player.unmute": "取消静音",
    "player.fullscreen": "全屏",
    "player.exitFullscreen": "退出全屏",
    "player.seek": "播放进度",
    "player.error": "视频加载失败",
    "player.retry": "重试",
    "player.openOriginal": "打开原视频",
    "sensitive.label": "敏感内容",
    "sensitive.show": "显示",
    "sensitive.modeHide": "隐藏",
    "sensitive.modeShow": "显示",
    "sensitive.filteredTitle": "敏感内容已隐藏",
    "sensitive.filteredDesc": "当前设置不展示敏感内容。你可以在设置中开启「显示敏感内容」。",
    "sensitive.openSettings": "在设置中显示",
    "sensitive.showAll": "显示敏感内容",
    "sensitive.hiddenNotice": "已隐藏 {count} 条敏感内容",

    /* ---- 首页 ---- */
    "home.eyebrow": "只读 · 无广告 · 服务端渲染",
    "home.title": "在轻量界面里浏览 X",
    "home.lead":
      "搜索关键词，或粘贴一条帖子链接直接打开。内容由 Cloudflare Workers 代理抓取，页面不加载任何外部脚本与字体。",
    "home.linkLabel": "或者粘贴帖子链接 / 帖子 ID",
    "home.linkButton": "打开",
    "home.linkHint": "支持 x.com / twitter.com 链接，或纯数字 ID。",
    "home.try": "试试这些",
    "home.about": "关于这个代理",
    "home.point1.title": "只读浏览",
    "home.point1.desc": "不登录、不写入，也不回传你的账号信息。",
    "home.point2.title": "链接直达",
    "home.point2.desc": "贴一条 x.com/status/… 即可打开详情、媒体与原帖回复。",
    "home.point3.title": "跟随系统深浅色",
    "home.point3.desc": "移动优先布局，图片懒加载，媒体走代理域名。",
    "home.settings": "设置",
    "home.settingsUi": "界面语言",
    "home.settingsTr": "翻译语言",
    "home.settingsSensitive": "敏感内容",
    "home.settingsSensitiveHelp": "选择隐藏时，列表会移除敏感帖子，帖子详情只显示隐藏提示。",
    "home.settingsSave": "保存设置",
    "home.settingsHelp": "帖子翻译由 X 原生翻译提供；失败时保留原文并给出提示。",
    "home.settingsHint": "保存后会写入本浏览器的 Cookie，下次打开自动生效。",
    "home.scriptHint": "没识别到帖子 ID，请粘贴完整链接，例如 https://x.com/user/status/1234567890",
    "ui.zh": "中文",
    "ui.en": "English",
    "tr.zh": "中文",
    "tr.zh-TW": "繁體中文",
    "tr.en": "English",
    "tr.ja": "日本語",
    "tr.ko": "한국어",

    /* ---- 译文前端脚本（内联注入浏览器） ---- */
    "tr.loading": "翻译中…",
    "tr.from": "译自 {lang}",
    "tr.showOriginal": "显示原文",
    "tr.showTranslation": "显示译文",
    "tr.failed": "翻译暂不可用，已显示原文",
    "tr.failedRate": "X 翻译限流，已显示原文",
    "tr.retry": "重试",

    /* ---- API 文档页（值可含静态 HTML） ---- */
    "docs.title": "API 文档",
    "docs.description": "X Proxy 的只读 JSON API：帖子、回复、用户、搜索与媒体代理的调用说明。",
    "docs.basePlaceholder": "https://<你的域名>",
    "docs.hero.body":
      "只读的 X（Twitter）数据接口：帖子、回复串、用户主页、搜索、媒体代理。全部 <code>GET</code>，返回 <code>application/json</code>（媒体代理除外），支持任意来源浏览器调用（CORS <code>*</code>）。本页所有示例都基于 <code>{base}</code>。",
    "docs.overview": "端点总览",
    "docs.th.endpoint": "端点",
    "docs.th.description": "说明",
    "docs.ep.tweet": "单条帖子 + 首页回复（约 36 条），支持敏感过滤",
    "docs.ep.replies": "回复翻页（cursor 来自上一页），支持敏感过滤",
    "docs.ep.user": "用户资料 + 最近帖子，支持敏感过滤",
    "docs.ep.search": "搜索 Latest / Top，支持 cursor 翻页与敏感过滤",
    "docs.ep.media": "媒体代理（pbs / video / abs），支持 Range；视频 no-store",
    "docs.ep.health": "健康检查",
    "docs.ep.translate": "帖子翻译（X 原生 Grok 翻译；失败返回原因，不改原文）",
    "docs.ep.settings": "保存界面语言 / 翻译语言 / 敏感内容偏好（写 Cookie 后 302 返回）",
    "docs.s1.title": "1 · 单条帖子",
    "docs.s1.desc": "<code>GET /api/tweet/:id</code> — id 为 15~25 位数字。",
    "docs.s1.mediaDesc":
      "<strong>media 字段</strong>：<code>type</code>（photo / video / gif）、<code>src</code>（页面与播放器使用的代理地址）、<code>poster</code>（视频封面，可能为 null）、<code>original</code>（原图或最高码率视频）、<code>width</code>/<code>height</code>、<code>alt</code>；视频还有 <code>durationMs</code>。视频 <code>src</code> 默认是 720p 级别（≤2.5 Mbps）变体，<code>original</code> 保留最高码率。",
    "docs.code.replies": "回复",
    "docs.code.rangeComment": "视频分段（返回 206 + Content-Range）",
    "docs.sample.sameTweet": "同 Tweet 结构",
    "docs.s1.note":
      "媒体字段 <code>src</code>/<code>poster</code> 是站内相对路径，外部调用请自行拼接站点域名。",
    "docs.s1.repliesDesc":
      "<strong>回复翻页</strong>：<code>repliesCursor</code> 非空时，用它请求 <code>/api/tweet/:id/replies?cursor=…</code> 拿下一页（X 每页约 36 条，可连续翻）。",
    "docs.s2.title": "2 · 用户主页",
    "docs.s2.desc":
      "<code>GET /api/user/:screenName</code> — 不带 @。登录态下每页 20 条，支持 <code>cursor</code> 翻页。",
    "docs.param.sensitiveApi": "API 敏感内容过滤：hide | show；也支持 include_sensitive=0|1",
    "docs.param.includeSensitive": "include_sensitive=0|1，?sensitive 的别名",
    "docs.s2.note": "返回的 tweets 同样应用敏感过滤；响应附带 sensitiveFilter 与 filteredSensitive。",
    "docs.param.cursor": "上一页返回的 cursor，用于加载更早的帖子",
    "docs.s3.title": "3 · 搜索",
    "docs.s3.desc": "<code>GET /api/search</code> — 返回结构与 <code>/api/tweet</code> 里的 Tweet 一致。",
    "docs.s3.authOff": "当前实例未配置登录 Cookie，搜索会返回 <code>401 search_requires_auth</code>。",
    "docs.s3.authOn": "当前实例已配置登录 Cookie，可直接使用。",
    "docs.param.q": "关键词，支持 #话题、@用户、from:user 等 X 搜索语法",
    "docs.param.f": "latest（默认）| top",
    "docs.param.pages": "一次抓几页（1–5，默认 2），单页固定 20 条，X 不支持更大 count",
    "docs.s3.note":
      "单页固定 20 条（X 服务端限制，<code>count</code> 传更大也无效）。默认一次合并 2 页约 40 条，需要更多就用 <code>cursor</code> 继续翻：<code>/api/search?q=原神&amp;cursor=...</code>。结果同样附带 <code>sensitiveFilter</code> / <code>filteredSensitive</code>。",
    "docs.s4.title": "4 · 媒体代理",
    "docs.s4.desc":
      "<code>GET /media/:host/:path</code> — 只允许 <code>pbs.twimg.com</code>、<code>video.twimg.com</code>、<code>abs.twimg.com</code>。透传图片/视频字节、<code>Content-Type</code> 与 <code>Range</code>（视频可拖动、可分段下载）。",
    "docs.param.host": "白名单域名",
    "docs.param.path": "原始路径（含 query），与 X 上的 URL 一致",
    "docs.s4.note":
      "图片默认缓存 1 天（<code>Cache-Control: public, max-age=86400, immutable</code>）；带 <code>Range</code> 的请求不缓存。视频响应（包括完整 GET）统一 <code>Cache-Control: no-store</code>，不会写入 Worker 或浏览器磁盘缓存。",
    "docs.s5.title": "5 · 错误与状态码",
    "docs.th.http": "HTTP",
    "docs.th.code": "code",
    "docs.th.meaning": "含义",
    "docs.err.badRequest": "参数不合法（ID 非数字、q 为空）",
    "docs.err.auth": "本实例未配置搜索用 Cookie",
    "docs.err.notFound": "帖子/用户不存在或不可见",
    "docs.err.rateLimited": "上游 X 限流，稍后重试",
    "docs.err.allFailed": "SSR 与 syndication 均失败",
    "docs.err.network": "连接上游超时",
    "docs.sample.notFound": "帖子不存在或不可见",
    "docs.s6.title": "6 · 缓存与调用建议",
    "docs.s6.cache":
      "<code>Cache-Control</code>：JSON 60s、HTML 120s、图片 86400s；视频统一 <code>no-store</code>；同一 URL 命中图片缓存时会带 <code>x-proxy-cache: HIT</code>。",
    "docs.s6.headers":
      "响应头：<code>x-proxy-cache: HIT</code> 表示命中 HTML/图片缓存；<code>x-sensitive-filter</code> 为本次生效的敏感过滤模式；Cookie 驱动过滤时带 <code>Vary: Cookie</code>，JSON 使用私有缓存；<code>x-proxy-ms</code> 为 Worker 处理耗时。",
    "docs.s6.rate": "请自带缓存/去重，避免对同一帖子高频轮询；本代理会透传上游 <code>429</code>。",
    "docs.s6.share": "对外分享时建议只暴露域名根路径，接口本身不区分来源（CORS 全开）。",
    "docs.s7.title": "7 · 一句话开始",
    "docs.s8.title": "8 · 翻译与设置",
    "docs.s8.desc":
      "<code>POST /api/translate</code> 用 X 原生 Grok 翻译一条帖子；<code>GET /settings</code> 写入界面语言、翻译语言与敏感内容偏好（Cookie）。",
    "docs.param.to": "目标语言：zh（默认）| zh-TW | en | ja | ko",
    "docs.param.lang": "帖子原语言（如 ja），用于成功时显示「译自 xx」",
    "docs.param.id": "帖子 ID",
    "docs.param.text": "正文纯文本（开启 Google 兜底时才用；原生翻译按 id 取文本）",
    "docs.param.ui": "界面语言：zh（默认）| en",
    "docs.param.tr": "翻译语言：zh（默认）| zh-TW | en | ja | ko",
    "docs.param.sensitive": "敏感内容：hide（默认，隐藏）| show（展示）",
    "docs.param.back": "保存后 302 返回的站内路径（默认 /）",
    "docs.s8.ok":
      "成功返回 <code>{ok:true, text, sourceLang, provider, to}</code>；失败返回 <code>{ok:false, reason, message}</code>（HTTP 200，reason：rate_limited / unavailable / not_found / unsupported / too_long / invalid）。原生翻译失败时页面保留原文并提示；默认不自动走 Google，配置 <code>TRANSLATE_FALLBACK=google</code> 可启用兜底。",
    "docs.s8.note":
      "原生接口：<code>POST https://api.x.com/2/grok/translation.json</code>，body <code>{content_type:\"POST\", id, dst_lang}</code>，响应是 NDJSON，按行拼接 <code>result.text</code>，需要登录 Cookie。<code>/settings</code> 会设置 <code>xp_ui</code> / <code>xp_tr</code> / <code>xp_sensitive</code> 三个 Cookie（1 年，SameSite=Lax）。",
    "docs.s9.title": "9 · 敏感内容过滤",
    "docs.s9.desc":
      "每条 Tweet 都带有 <code>sensitive</code> 布尔值（来源 X 的 <code>possibly_sensitive</code>）。页面与 API 使用同一判断。",
    "docs.s9.ui":
      "界面：首页「设置」中的「敏感内容」可选 <code>hide</code>（默认）或 <code>show</code>。隐藏时，列表会移除敏感帖子并提示隐藏数量；帖子详情只显示作者信息与隐藏提示，正文、媒体和引用内容均不下发。展示时敏感帖子正常渲染，不模糊。设置保存在 <code>xp_sensitive</code> Cookie（1 年，SameSite=Lax）。",
    "docs.s9.api":
      "API：<code>/api/tweet/:id</code>、<code>/api/tweet/:id/replies</code>、<code>/api/user/:name</code>、<code>/api/search</code> 都支持 <code>?sensitive=hide|show</code>（也支持 <code>include_sensitive=0|1</code>）。未传参时优先使用请求里的 <code>xp_sensitive</code> Cookie；没有 Cookie 则默认 <code>show</code>（保持既有行为）。响应新增 <code>sensitiveFilter</code> 与 <code>filteredSensitive</code>：前者为本次生效的模式，后者为被移除或清空内容的顶层帖子数，并带 <code>x-sensitive-filter</code> 响应头。单帖被隐藏时返回 200，<code>tweet.filtered=true</code> 且正文/媒体/引用为空；列表中被隐藏的帖子不会出现在数组里。",
    "docs.s9.note":
      "示例：<code>curl '/api/tweet/2133774257616265673?sensitive=hide'</code> 返回 <code>filtered:true</code> 且不包含正文与媒体；同一帖子 <code>?sensitive=show</code> 返回完整内容。",
    "docs.required": "必需",
  },

  en: {
    /* ---- shell ---- */
    "site.tagline": "Lightweight read-only X/Twitter proxy",
    "layout.description":
      "Browse X (Twitter) posts, profiles and search results through a Cloudflare Workers proxy: read-only, lightweight, server-rendered.",
    "layout.skip": "Skip to main content",
    "layout.brandAria": "{site} home",
    "layout.navAria": "Main navigation",
    "layout.footerNote": "{site} · server-rendered on Cloudflare Workers · read-only view of public X content",
    "nav.home": "Home",
    "nav.search": "Search",
    "nav.docs": "API",
    "nav.apiDocs": "API docs",
    "nav.status": "Status",

    /* ---- common ---- */
    "common.unknownUser": "Unknown user",
    "common.verified": "Verified",
    "common.loadMore": "Load more",

    /* ---- errors ---- */
    "error.title.400": "Bad request",
    "error.title.401": "Authorization required",
    "error.title.403": "Forbidden",
    "error.title.404": "Page not found",
    "error.title.410": "Content unavailable",
    "error.title.429": "Too many requests",
    "error.title.500": "Service temporarily unavailable",
    "error.title.502": "Upstream response error",
    "error.title.503": "Service temporarily unavailable",
    "error.title.504": "Upstream timeout",
    "error.generic": "Something went wrong",
    "error.code": "Error",
    "error.fallback": "Please try again later.",
    "error.home": "Back to home",
    "error.search": "Search",

    /* ---- status page ---- */
    "status.heading": "Post by {name}",
    "status.missing": "Post not found.",
    "status.missingHint": "It may have been deleted, made private, or the post ID in the link is wrong.",
    "status.from": "Post from @{name}",
    "status.replies": "Replies",
    "status.loadMoreReplies": "Load more replies",
    "status.noReplies": "No replies yet",
    "status.noRepliesHint": "There are no replies to show for this post.",
    "back.searchResults": "Search results",
    "back.profile": "Profile",
    "back.originalPost": "Original post",
    "back.previous": "Back",

    /* ---- profile ---- */
    "user.missing": "User not found.",
    "user.missingHint": "The account may not exist, or the username may be misspelled.",
    "user.description": "@{name} on X",
    "user.defaultBanner": "Default banner",
    "user.joined": "Joined {date}",
    "user.following": "Following",
    "user.followers": "Followers",
    "user.noTweets": "No posts yet",
    "user.noTweetsHint": "This account has no recent posts to show.",
    "user.recent": "Recent posts",
    "user.onPage": "{count} on this page",
    "user.title": "{handle} on X",

    /* ---- search ---- */
    "search.label": "Search keywords",
    "search.placeholder": "Search posts, users or keywords",
    "search.button": "Search",
    "search.orderAria": "Search result order",
    "search.meta": "{product} results for “{query}” · {count} on this page",
    "search.emptyTitle": "Enter a keyword to start searching",
    "search.emptyHint": "Search keywords, @usernames, or #hashtags.",
    "search.noneTitle": "No matching posts",
    "search.noneHint": "Try another keyword, or switch to Top.",
    "search.title": "Search",
    "search.titleQuery": "Search “{query}”",
    "search.desc": "Search X (Twitter) posts through X Proxy.",
    "search.descQuery": "{product} results for “{query}” on X.",
    "search.heading": "Search: {query}",
    "search.headingPlain": "Search",

    /* ---- tweet card ---- */
    "tweet.replyTo": "Replying to",
    "tweet.openPost": "Open post: {snippet}",
    "stat.replies": "Replies",
    "stat.reposts": "Reposts",
    "stat.likes": "Likes",
    "stat.views": "Views",
    "stat.viewPost": "View post and replies",
    "media.video": "Video",
    "media.gif": "GIF",
    "media.photo": "Photo",
    "media.sourceUnavailable": " (source unavailable)",
    "media.download": "Download {label}",
    "media.aria": "{label}: {alt}",
    "player.aria": "{label} player: {alt}",
    "player.play": "Play",
    "player.pause": "Pause",
    "player.replay": "Replay",
    "player.mute": "Mute",
    "player.unmute": "Unmute",
    "player.fullscreen": "Fullscreen",
    "player.exitFullscreen": "Exit fullscreen",
    "player.seek": "Playback position",
    "player.error": "Video failed to load",
    "player.retry": "Retry",
    "player.openOriginal": "Open original video",
    "sensitive.label": "Sensitive content",
    "sensitive.show": "Show",
    "sensitive.modeHide": "Hide",
    "sensitive.modeShow": "Show",
    "sensitive.filteredTitle": "Sensitive content hidden",
    "sensitive.filteredDesc": "Your current setting hides sensitive content. You can enable “Show sensitive content” in Settings.",
    "sensitive.openSettings": "Show in settings",
    "sensitive.showAll": "Show sensitive content",
    "sensitive.hiddenNotice": "{count} sensitive post(s) hidden",

    /* ---- home ---- */
    "home.eyebrow": "Read-only · No ads · Server-rendered",
    "home.title": "Browse X in a lightweight interface",
    "home.lead":
      "Search by keyword, or paste a post link to open it directly. Content is fetched through a Cloudflare Workers proxy; the page loads no external scripts or fonts.",
    "home.linkLabel": "Or paste a post link / post ID",
    "home.linkButton": "Open",
    "home.linkHint": "Supports x.com / twitter.com links or a numeric ID.",
    "home.try": "Try these",
    "home.about": "About this proxy",
    "home.point1.title": "Read-only browsing",
    "home.point1.desc": "No login, no writes, and no account details sent back.",
    "home.point2.title": "Jump straight to a post",
    "home.point2.desc": "Paste an x.com/status/… link to open the post, its media and its replies.",
    "home.point3.title": "Follows your system theme",
    "home.point3.desc": "Mobile-first layout, lazy-loaded images, proxied media.",
    "home.settings": "Settings",
    "home.settingsUi": "Interface language",
    "home.settingsTr": "Translation language",
    "home.settingsSensitive": "Sensitive content",
    "home.settingsSensitiveHelp": "When hidden, sensitive posts are removed from lists and their detail pages show only a notice.",
    "home.settingsSave": "Save settings",
    "home.settingsHelp": "Post translations come from X's native translation; if it fails, the original text stays with a notice.",
    "home.settingsHint": "Saved in a cookie in this browser and applied automatically next time.",
    "home.scriptHint": "No post ID found. Paste a full link, e.g. https://x.com/user/status/1234567890",
    "ui.zh": "中文",
    "ui.en": "English",
    "tr.zh": "Chinese",
    "tr.zh-TW": "Traditional Chinese",
    "tr.en": "English",
    "tr.ja": "Japanese",
    "tr.ko": "Korean",

    /* ---- in-browser translation script ---- */
    "tr.loading": "Translating…",
    "tr.from": "Translated from {lang}",
    "tr.showOriginal": "Show original",
    "tr.showTranslation": "Show translation",
    "tr.failed": "Translation unavailable — showing the original",
    "tr.failedRate": "X translation is rate-limited — showing the original",
    "tr.retry": "Retry",

    /* ---- API docs (values may contain static HTML) ---- */
    "docs.title": "API docs",
    "docs.description": "X Proxy's read-only JSON API: how to call posts, replies, users, search and the media proxy.",
    "docs.basePlaceholder": "https://<your-domain>",
    "docs.hero.body":
      "A read-only API for X (Twitter) data: posts, reply threads, profiles, search and media proxying. Every endpoint is <code>GET</code> and returns <code>application/json</code> (except the media proxy); browsers on any origin can call it (CORS <code>*</code>). All examples on this page use <code>{base}</code>.",
    "docs.overview": "Endpoint overview",
    "docs.th.endpoint": "Endpoint",
    "docs.th.description": "Description",
    "docs.ep.tweet": "A single post plus the first page of replies (~36), with sensitive filtering",
    "docs.ep.replies": "Reply pagination (cursor from the previous page), with sensitive filtering",
    "docs.ep.user": "Profile + recent posts, with sensitive filtering",
    "docs.ep.search": "Search Latest / Top, with cursor pagination and sensitive filtering",
    "docs.ep.media": "Media proxy (pbs / video / abs) with Range support; video is no-store",
    "docs.ep.health": "Health check",
    "docs.ep.translate": "Translate a post (X native Grok translation; failures return a reason and keep the original)",
    "docs.ep.settings": "Save UI language / translation language / sensitive content preferences (sets cookies, then 302)",
    "docs.s1.title": "1 · Single post",
    "docs.s1.desc": "<code>GET /api/tweet/:id</code> — id is a 15–25 digit number.",
    "docs.s1.mediaDesc":
      "<strong>media fields</strong>: <code>type</code> (photo / video / gif), <code>src</code> (proxied URL used by pages and the player), <code>poster</code> (video poster, may be null), <code>original</code> (original photo or highest-bitrate video), <code>width</code>/<code>height</code>, <code>alt</code>; videos also include <code>durationMs</code>. Video <code>src</code> defaults to a 720p-level (≤2.5 Mbps) variant, while <code>original</code> keeps the highest bitrate.",
    "docs.code.replies": "replies",
    "docs.code.rangeComment": "video range (returns 206 + Content-Range)",
    "docs.sample.sameTweet": "same Tweet shape",
    "docs.s1.note":
      "The media fields <code>src</code>/<code>poster</code> are site-relative paths; external callers should prepend the site origin.",
    "docs.s1.repliesDesc":
      "<strong>Reply pagination</strong>: when <code>repliesCursor</code> is non-empty, request <code>/api/tweet/:id/replies?cursor=…</code> for the next page (X returns about 36 per page; keep going with the new cursor).",
    "docs.s2.title": "2 · Profile",
    "docs.s2.desc":
      "<code>GET /api/user/:screenName</code> — without the @. With a login cookie X returns 20 posts per page; use <code>cursor</code> to paginate.",
    "docs.param.sensitiveApi": "API sensitive-content filter: hide | show; include_sensitive=0|1 is also accepted",
    "docs.param.includeSensitive": "include_sensitive=0|1, alias of ?sensitive",
    "docs.s2.note": "The returned tweets also honor sensitive filtering; the response includes sensitiveFilter and filteredSensitive.",
    "docs.param.cursor": "Cursor from the previous page, used to load older posts",
    "docs.s3.title": "3 · Search",
    "docs.s3.desc": "<code>GET /api/search</code> — returns the same Tweet shape as <code>/api/tweet</code>.",
    "docs.s3.authOff": "This instance has no login cookie, so search returns <code>401 search_requires_auth</code>.",
    "docs.s3.authOn": "This instance has a login cookie and can search directly.",
    "docs.param.q": "Keyword; supports #hashtags, @users, from:user and other X search operators",
    "docs.param.f": "latest (default) | top",
    "docs.param.pages": "Pages to fetch per call (1–5, default 2); each page is fixed at 20 posts, X ignores larger counts",
    "docs.s3.note":
      "Each page is fixed at 20 posts (an X server limit; larger <code>count</code> values are ignored). By default two pages are merged (~40 posts); use <code>cursor</code> for more: <code>/api/search?q=原神&amp;cursor=...</code>. Results also include <code>sensitiveFilter</code> / <code>filteredSensitive</code>.",
    "docs.s4.title": "4 · Media proxy",
    "docs.s4.desc":
      "<code>GET /media/:host/:path</code> — only <code>pbs.twimg.com</code>, <code>video.twimg.com</code> and <code>abs.twimg.com</code> are allowed. Streams image/video bytes through with <code>Content-Type</code> and <code>Range</code> (videos are seekable and downloadable in parts).",
    "docs.param.host": "Allow-listed hostname",
    "docs.param.path": "Original path (including query), same as the X URL",
    "docs.s4.note":
      "Images are cached for one day (<code>Cache-Control: public, max-age=86400, immutable</code>); requests with <code>Range</code> are not cached. Video responses (including full GETs) are always <code>Cache-Control: no-store</code> and are never written to Worker or browser disk cache.",
    "docs.s5.title": "5 · Errors and status codes",
    "docs.th.http": "HTTP",
    "docs.th.code": "code",
    "docs.th.meaning": "Meaning",
    "docs.err.badRequest": "Invalid parameters (non-numeric ID, empty q)",
    "docs.err.auth": "This instance has no search cookie configured",
    "docs.err.notFound": "Post or user does not exist or is not visible",
    "docs.err.rateLimited": "Upstream X rate limit; retry later",
    "docs.err.allFailed": "Both SSR and syndication failed",
    "docs.err.network": "Timed out connecting to upstream",
    "docs.sample.notFound": "Post not found or unavailable",
    "docs.s6.title": "6 · Caching and tips",
    "docs.s6.cache":
      "<code>Cache-Control</code>: JSON 60s, HTML 120s, images 86400s; videos are <code>no-store</code>; an image cache hit adds <code>x-proxy-cache: HIT</code>.",
    "docs.s6.headers":
      "Response headers: <code>x-proxy-cache: HIT</code> marks HTML/image cache hits; <code>x-sensitive-filter</code> reports the active sensitive filter; cookie-driven filtering adds <code>Vary: Cookie</code> and private JSON caching; <code>x-proxy-ms</code> is Worker processing time.",
    "docs.s6.rate": "Cache and deduplicate on your side to avoid polling the same post; this proxy passes upstream <code>429</code> through.",
    "docs.s6.share": "When sharing, expose only the site root if possible; the API itself does not restrict origins (CORS is open).",
    "docs.s7.title": "7 · Quick start",
    "docs.s8.title": "8 · Translation and settings",
    "docs.s8.desc":
      "<code>POST /api/translate</code> translates one post with X native Grok translation; <code>GET /settings</code> stores the UI language, translation language and sensitive content preferences as cookies.",
    "docs.param.to": "Target language: zh (default) | zh-TW | en | ja | ko",
    "docs.param.lang": "Original post language (e.g. ja), used to show “Translated from …” on success",
    "docs.param.id": "Post ID",
    "docs.param.text": "Plain post text (only used by the optional Google fallback; native translation fetches text by id)",
    "docs.param.ui": "UI language: zh (default) | en",
    "docs.param.tr": "Translation language: zh (default) | zh-TW | en | ja | ko",
    "docs.param.sensitive": "Sensitive content: hide (default, hidden) | show (displayed)",
    "docs.param.back": "In-site path to 302 to after saving (default /)",
    "docs.s8.ok":
      "Success: <code>{ok:true, text, sourceLang, provider, to}</code>. Failure: <code>{ok:false, reason, message}</code> (HTTP 200; reason: rate_limited / unavailable / not_found / unsupported / too_long / invalid). When native translation fails the page keeps the original text and shows a notice; Google is not used automatically unless <code>TRANSLATE_FALLBACK=google</code> is set.",
    "docs.s8.note":
      "Native endpoint: <code>POST https://api.x.com/2/grok/translation.json</code> with body <code>{content_type:\"POST\", id, dst_lang}</code>; the response is NDJSON and <code>result.text</code> chunks are concatenated in order. Requires a login cookie. <code>/settings</code> sets the <code>xp_ui</code> / <code>xp_tr</code> / <code>xp_sensitive</code> cookies (1 year, SameSite=Lax).",
    "docs.s9.title": "9 · Sensitive content filtering",
    "docs.s9.desc":
      "Every Tweet carries a boolean <code>sensitive</code> flag (from X's <code>possibly_sensitive</code>). Pages and APIs use the same predicate.",
    "docs.s9.ui":
      "UI: the “Sensitive content” setting on the home page accepts <code>hide</code> (default) or <code>show</code>. When hidden, sensitive posts are removed from lists (with a hidden count notice); a sensitive post's detail page shows only the author metadata and a notice — text, media and quoted content are not sent. When shown, sensitive posts render normally without blur. The preference is stored in the <code>xp_sensitive</code> cookie (1 year, SameSite=Lax).",
    "docs.s9.api":
      "API: <code>/api/tweet/:id</code>, <code>/api/tweet/:id/replies</code>, <code>/api/user/:name</code> and <code>/api/search</code> all accept <code>?sensitive=hide|show</code> (or <code>include_sensitive=0|1</code>). Without the parameter, an <code>xp_sensitive</code> request cookie is honored; with neither, the default is <code>show</code> (backwards compatible). Responses add <code>sensitiveFilter</code> and <code>filteredSensitive</code>: the active mode and the number of top-level posts removed or redacted, plus an <code>x-sensitive-filter</code> header. A hidden single post still returns 200 with <code>tweet.filtered=true</code> and empty text/media/quoted; hidden list items are absent from the array.",
    "docs.s9.note":
      "Example: <code>curl '/api/tweet/2133774257616265673?sensitive=hide'</code> returns <code>filtered:true</code> without text or media; the same post with <code>?sensitive=show</code> returns the full content.",
    "docs.required": "required",
  },
};

/* ============================== 取词 ============================== */
/**
 * 取界面文案。找不到英文 key 时回退中文；再找不到返回 key 本身。
 * @param {'zh'|'en'|string} lang
 * @param {string} key
 * @param {Record<string, string|number>} [vars] 替换 {name} 占位符（不转义，调用方负责）
 */
export function t(lang, key, vars) {
  const table = MESSAGES[normalizeUiLang(lang)] || MESSAGES.zh;
  let text = table[key];
  if (text === undefined) text = MESSAGES.zh[key];
  if (text === undefined) return key;
  if (vars) {
    text = text.replace(/\{(\w+)\}/g, function (match, name) {
      const value = vars[name];
      return value === undefined || value === null ? match : String(value);
    });
  }
  return text;
}

/** 字典 keys（zh 为准）。测试与排查漏翻用。 */
export function messageKeys() {
  return Object.keys(MESSAGES.zh);
}

/** 两种语言的字典规模，便于自测/报告。 */
export function dictionaryStats() {
  const zhKeys = Object.keys(MESSAGES.zh);
  const enKeys = Object.keys(MESSAGES.en);
  const missingInEn = zhKeys.filter(function (key) {
    return MESSAGES.en[key] === undefined;
  });
  const extraInEn = enKeys.filter(function (key) {
    return MESSAGES.zh[key] === undefined;
  });
  return {
    zh: zhKeys.length,
    en: enKeys.length,
    missingInEn: missingInEn,
    extraInEn: extraInEn,
  };
}
