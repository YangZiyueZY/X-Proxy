/**
 * X GraphQL 客户端
 *
 * - queryId 运行时从 x.com 旧版（responsive-web）bundle 里自动发现并缓存
 * - 无凭据时用 guest token；搜索等受限操作需要登录 Cookie（env.X_AUTH_TOKEN + env.X_CT0）
 * - 所有请求走 fetchUpstream()，支持 env.UPSTREAM_RELAY 中继
 */

import { XError, fetchUpstream, fetchText, UA, BEARER, fetchUserSSR } from './xclient.js';
import { extractInlineData, parseStatusData, normalizeTweet, normalizeUser, tweetsFromEntry, dedupeTweets, collectConversationTweets, conversationCursor } from './ssr.js';

/* ------------------------------------------------------------------ *
 * 默认 features（X web 客户端请求时携带的开关，缺失时会返回空 timeline）
 * ------------------------------------------------------------------ */
export const DEFAULT_FEATURES = {
  "articles_preview_enabled": true,
  "c9s_tweet_anatomy_moderator_badge_enabled": true,
  "communities_web_enable_tweet_community_results_fetch": true,
  "creator_subscriptions_quote_tweet_preview_enabled": false,
  "creator_subscriptions_tweet_preview_api_enabled": true,
  "freedom_of_speech_not_reach_fetch_enabled": true,
  "graphql_is_translatable_rweb_tweet_is_translatable_enabled": true,
  "longform_notetweets_consumption_enabled": true,
  "longform_notetweets_inline_media_enabled": true,
  "longform_notetweets_rich_text_read_enabled": true,
  "responsive_web_edit_tweet_api_enabled": true,
  "responsive_web_enhance_cards_enabled": false,
  "responsive_web_graphql_exclude_directive_enabled": true,
  "responsive_web_graphql_skip_user_profile_image_extensions_enabled": false,
  "responsive_web_grok_community_note_auto_translation_is_enabled": false,
  "responsive_web_graphql_timeline_navigation_enabled": true,
  "responsive_web_grok_imagine_annotation_enabled": false,
  "responsive_web_media_download_video_enabled": false,
  "responsive_web_profile_redirect_enabled": true,
  "responsive_web_twitter_article_tweet_consumption_enabled": true,
  "rweb_tipjar_consumption_enabled": true,
  "rweb_video_timestamps_enabled": true,
  "standardized_nudges_misinfo": true,
  "tweet_awards_web_tipping_enabled": false,
  "tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled": true,
  "tweet_with_visibility_results_prefer_gql_media_interstitial_enabled": false,
  "tweetypie_unmention_optimization_enabled": true,
  "verified_phone_label_enabled": false,
  "view_counts_everywhere_api_enabled": true,
  "responsive_web_grok_analyze_button_fetch_trends_enabled": false,
  "premium_content_api_read_enabled": false,
  "profile_label_improvements_pcf_label_in_post_enabled": false,
  "responsive_web_grok_share_attachment_enabled": false,
  "responsive_web_grok_analyze_post_followups_enabled": false,
  "responsive_web_grok_image_annotation_enabled": false,
  "responsive_web_grok_analysis_button_from_backend": false,
  "responsive_web_jetfuel_frame": false,
  "rweb_video_screen_enabled": true,
  "responsive_web_grok_show_grok_translated_post": true,
};

/**
 * 搜索用的 x-web 操作（2026-12 实测可用）。
 * 旧版 SearchTimeline 的 queryId 已失效（登录态也 404），新 op 用 relay 里的 id + 一组 __relay_internal__pv__ 变量。
 * 变量若被 X 追加，运行时会根据 422 的 error.path 自动补齐并缓存。
 */
export const SEARCH_OP = { name: 'SearchByRawQuery', queryId: '9gE3mcwUMBahNHFklwCUDA' };

/** 用户主页「原创帖」时间线（x-web），支持 cursor 翻页，每页 20 条 */
export const PROFILE_OP = { name: 'UserOriginalsTimeline', queryId: 'BiAc51GbTBse9CTNo59n1w' };

export const PROFILE_BASE_VARS = {
  count: 20,
  cursor: null,
  screenName: '',
  sortByMostLiked: null,
  __relay_internal__pv__composerv2enabledrelayprovider: false,
  __relay_internal__pv__replydownvoteenabledrelayprovider: false,
  __relay_internal__pv__timelineuserbioautotranslationrelayprovider: true,
  __relay_internal__pv__xclientsfeaturesappviewerisloggedinrelayprovider: true,
  __relay_internal__pv__xclientsfeaturestranslationgroktranslatedpostenabledrelayprovider: true,
  __relay_internal__pv__xclientsfeaturestranslationnoteautotranslationenabledrelayprovider: true,
  __relay_internal__pv__xclientsfeaturestweetcomponentsgrokanalyzepostrelayprovider: true,
  __relay_internal__pv__xclientsfeaturestweetcomponentspostctapostctafetchenabledrelayprovider: false,
  __relay_internal__pv__xclientsfeaturestweetliveeventpostcontextliveeventpostcontextenabledrelayprovider: true,
  __relay_internal__pv__xclientsfeaturestweetsportspostcontextenabledrelayprovider: true,
};

export const SEARCH_BASE_VARS = {
  rawQuery: '',
  product: 'Latest',
  querySource: 'typed_query',
  count: 20,
  cursor: null,
  withMediaGridTweet: false,
  __relay_internal__pv__xclientsfeaturesappviewerisloggedinrelayprovider: true,
  __relay_internal__pv__xclientsfeaturestweetliveeventpostcontextliveeventpostcontextenabledrelayprovider: false,
  __relay_internal__pv__xclientsfeaturestweetcomponentspostctapostctafetchenabledrelayprovider: true,
  __relay_internal__pv__xclientsfeaturestweetsportspostcontextenabledrelayprovider: false,
  __relay_internal__pv__replydownvoteenabledrelayprovider: false,
  __relay_internal__pv__xclientsfeaturestweetcomponentsgrokanalyzepostrelayprovider: false,
  __relay_internal__pv__xclientsfeaturestranslationnoteautotranslationenabledrelayprovider: false,
  __relay_internal__pv__xclientsfeaturestranslationgroktranslatedpostenabledrelayprovider: false,
  __relay_internal__pv__timelineuserbioautotranslationrelayprovider: false,
};

function guessVarDefault(name) {
  if (/isloggedin|loggedin/i.test(name)) return true;
  if (/count|first|size/i.test(name)) return 20;
  if (/cursor/i.test(name)) return null;
  return false;
}

/** 兜底 queryId（2026-12 抓取；运行时发现失败时使用） */
const FALLBACK_OPS = {
  SearchTimeline: 'WcMk5GS1l9BTv_pVWxqS8A',
  TweetDetail: 'JSFuBgYJEe9FMyB4P9XwwA',
  UserByScreenName: 'AMIBMjtxEEATh4z8V9GtRg',
  UserTweets: 'E7eWBVGTMe_rk9nrEymkCQ',
  TweetResultByRestId: 'U8lc5aomF5krJzZ9vJ9wxg',
};

const GQL_ORIGIN = 'https://x.com';

/* ------------------------------------------------------------------ *
 * queryId 发现
 * ------------------------------------------------------------------ */

let opsCache = { at: 0, ops: null, error: null };
const OPS_TTL = 60 * 60 * 1000;

export function parseOpsFromBundle(js) {
  const ops = {};
  for (const m of js.matchAll(/queryId:"([\w-]+)",operationName:"(\w+)"/g)) ops[m[2]] = m[1];
  for (const m of js.matchAll(/operationName:"(\w+)",queryId:"([\w-]+)"/g)) ops[m[1]] = m[2];
  return ops;
}

export async function resolveOps(ctx, force = false) {
  const now = Date.now();
  if (!force && opsCache.ops && now - opsCache.at < OPS_TTL) return opsCache.ops;
  try {
    // 旧版 web 应用仍挂在任意未知 /i/ 路径上，bundle 内嵌 queryId 表
    const { text } = await fetchText(ctx, 'https://x.com/i/embed', {
      headers: { 'user-agent': UA, accept: 'text/html' },
      timeoutMs: 12000,
    });
    const m = text.match(/\/client-web\/main\.([\w.]+)\.js/);
    let ops = {};
    if (m) {
      const bundleUrl = 'https://abs.twimg.com/responsive-web/client-web/main.' + m[1] + '.js';
      const bundle = await fetchText(ctx, bundleUrl, { timeoutMs: 20000 });
      ops = parseOpsFromBundle(bundle.text);
    }
    if (!Object.keys(ops).length) throw new Error('bundle 中未找到 queryId');
    opsCache = { at: now, ops, error: null };
    return ops;
  } catch (err) {
    opsCache = { at: now, ops: opsCache.ops || null, error: String(err && err.message) };
    return opsCache.ops || FALLBACK_OPS;
  }
}

/* ------------------------------------------------------------------ *
 * 凭据
 * ------------------------------------------------------------------ */

const guestCache = { token: null, at: 0 };
const GUEST_TTL = 30 * 60 * 1000;

export async function getGuestToken(ctx, force = false) {
  const now = Date.now();
  if (!force && guestCache.token && now - guestCache.at < GUEST_TTL) return guestCache.token;
  const res = await fetchUpstream(ctx, 'https://api.x.com/1.1/guest/activate.json', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + BEARER, 'user-agent': UA },
    timeoutMs: 12000,
  });
  if (!res.ok) throw new XError('激活 guest token 失败：' + res.status, 502, 'guest_failed');
  const json = await res.json();
  if (!json.guest_token) throw new XError('guest token 响应异常', 502, 'guest_failed');
  guestCache.token = json.guest_token;
  guestCache.at = now;
  return json.guest_token;
}

export function hasAuthCookies(env) {
  if (!env) return false;
  if (env.X_COOKIE && String(env.X_COOKIE).includes('auth_token=')) return true;
  return Boolean(env.X_AUTH_TOKEN && env.X_CT0);
}

/** 组装 Cookie 头：优先用 X_COOKIE 整串（含 twid 等辅助 Cookie），否则用 auth_token+ct0 */
export function cookieString(env) {
  if (env && env.X_COOKIE && String(env.X_COOKIE).includes('auth_token=')) {
    return String(env.X_COOKIE).trim();
  }
  const parts = ['auth_token=' + env.X_AUTH_TOKEN, 'ct0=' + env.X_CT0];
  if (env && env.X_TWID) parts.push('twid=u%3D' + env.X_TWID);
  return parts.join('; ');
}

/**
 * 浏览器化请求头：X 会根据这些头决定「服务端渲染完整数据」还是「只发空壳 SPA」。
 * 缺 sec-ch-ua / sec-fetch-* / accept-language 时，某些 colo 返回的是上没有数据的 SPA 壳。
 */
export function browserHtmlHeaders() {
  return {
    accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
    'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8',
    'sec-ch-ua': '"Chromium";v="138", "Not A(Brand";v="24", "Google Chrome";v="138"',
    'sec-ch-ua-mobile': '?0',
    'sec-ch-ua-platform': '"Windows"',
    'sec-fetch-dest': 'document',
    'sec-fetch-mode': 'navigate',
    'sec-fetch-site': 'none',
    'sec-fetch-user': '?1',
    'upgrade-insecure-requests': '1',
    referer: 'https://x.com/',
    priority: 'u=0, i',
  };
}

/** 诊断：登录态搜索页到底拿到了什么（只回布尔/状态，不含 Cookie） */
export async function diagSearch(ctx, query) {
  const headers = { ...(await authHeaders(ctx, { html: true })), ...browserHtmlHeaders() };
  const url = 'https://x.com/search?q=' + encodeURIComponent(query) + '&f=live&src=typed_query';
  const res = await fetchUpstream(ctx, url, { headers, timeoutMs: 20000, redirect: 'follow' });
  const buf = await res.arrayBuffer();
  const bytes = new Uint8Array(buf);
  const magic = Array.from(bytes.slice(0, 4)).map((b) => b.toString(16).padStart(2, '0')).join(' ');
  const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  return {
    status: res.status,
    finalUrl: res.url,
    contentType: res.headers.get('content-type'),
    contentEncoding: res.headers.get('content-encoding'),
    magicBytes: magic,
    colo: (ctx && ctx.colo) || null,
    head: text.slice(0, 120).replace(/[\x00-\x1f]/g, '?'),
    bytes: text.length,
    redirectedToLogin: /\/i\/flow\/login|\/i\/jf\/onboarding/.test(res.url || '') || res.url.includes('redirect_after_login'),
    hasSearchByRawQuery: text.includes('search_by_raw_query'),
    hasLoginWall: text.includes('Log in or sign up for X'),
    isSpaShell: !text.includes('search_by_raw_query') && /entry-client-logged-out|client-web\//.test(text),
    title: (text.match(/<title>([^<]*)<\/title>/) || [, ''])[1],
    cookieNames: headers.cookie.split('; ').map((c) => c.split('=')[0]),
    region: (ctx && ctx.env && ctx.env.CF_REGION) || null,
  };
}

export async function authHeaders(ctx, opts = {}) {
  const env = (ctx && ctx.env) || {};
  const headers = { 'user-agent': UA, 'x-twitter-active-user': 'yes', 'x-twitter-client-language': 'en' };
  if (hasAuthCookies(env)) {
    headers.cookie = cookieString(env);
    headers['x-csrf-token'] = env.X_CT0 || (headers.cookie.match(/ct0=([^;]+)/) || [, ''])[1];
    // 带会话 Cookie 请求 HTML 页面时若同时带 Bearer，X 的机器人防护会直接 403（实测）
    if (!opts.html) headers.authorization = 'Bearer ' + BEARER;
    return headers;
  }
  headers.authorization = 'Bearer ' + BEARER;
  headers['x-guest-token'] = await getGuestToken(ctx);
  return headers;
}

/* ------------------------------------------------------------------ *
 * 通用 GraphQL 调用
 * ------------------------------------------------------------------ */

export async function graphql(ctx, op, variables, opts = {}) {
  const ops = await resolveOps(ctx);
  const queryId = ops[op] || FALLBACK_OPS[op];
  if (!queryId) throw new XError('未知操作：' + op, 500, 'unknown_op');

  const params = new URLSearchParams({
    variables: JSON.stringify(variables),
    features: JSON.stringify(opts.features || DEFAULT_FEATURES),
  });
  if (opts.fieldToggles) params.set('fieldToggles', JSON.stringify(opts.fieldToggles));

  const url = GQL_ORIGIN + '/i/api/graphql/' + queryId + '/' + op + '?' + params.toString();
  const res = await fetchUpstream(ctx, url, { headers: await authHeaders(ctx), timeoutMs: 15000 });
  if (!res.ok) {
    const code = res.status === 404 ? 'not_available' : res.status === 429 ? 'rate_limited' : 'upstream_status';
    throw new XError('GraphQL ' + op + ' 返回 ' + res.status, res.status, code);
  }
  const json = await res.json();
  if (json.errors && json.errors.length) {
    throw new XError('GraphQL ' + op + ' 报错：' + json.errors[0].message, 502, 'graphql_error');
  }
  return json;
}

/* ------------------------------------------------------------------ *
 * 搜索
 * ------------------------------------------------------------------ */

export async function search(ctx, query, opts = {}) {
  const q = String(query || '').trim();
  if (!q) throw new XError('搜索词不能为空', 400, 'bad_query');
  const product = opts.product === 'Top' ? 'Top' : 'Latest';
  const cursor = opts.cursor || null;

  // 登录态：优先走 x-web GraphQL（任何 colo 都可用），SSR 作为兜底
  if (hasAuthCookies(ctx && ctx.env)) {
    const failures = [];
    try {
      return await searchViaGraphQL(ctx, q, product, cursor, Math.max(1, Math.min(5, opts.pages || 1)));
    } catch (err) {
      failures.push('graphql: ' + err.message);
    }
    try {
      return await searchViaSSR(ctx, q, product, cursor);
    } catch (err) {
      failures.push('ssr: ' + err.message);
    }
    throw new XError(
      '搜索失败（' + failures.join('；') + '）。若持续失败，可能是登录 Cookie 已失效。',
      502,
      'search_failed',
    );
  }

  const variables = { rawQuery: q, count: 20, querySource: 'typed_query', product };
  if (cursor) variables.cursor = cursor;

  let json;
  try {
    json = await graphql(ctx, 'SearchTimeline', variables, {
      fieldToggles: { withArticleRichContentState: false },
    });
  } catch (err) {
    if (err.code === 'not_available' && !hasAuthCookies(ctx && ctx.env)) {
      throw new XError(
        '搜索需要登录 Cookie：X 对未登录用户关闭了搜索接口。请在 Worker 环境变量中配置 X_AUTH_TOKEN 与 X_CT0 后重试。',
        401,
        'search_requires_auth',
      );
    }
    throw err;
  }

  const tl = json.data && json.data.search_by_raw_query && json.data.search_by_raw_query.search_timeline;
  return readTimeline(tl, { query: q, product });
}

/**
 * 登录态搜索：x-web 的 SearchByRawQuery（JSON，不受 colo 的 SSR/CSR 差异影响）。
 * 变量缺失时按 422 的 error.path 自动补齐，最多 8 轮。
 */
export async function searchViaGraphQL(ctx, query, product, cursor, pages = 1) {
  const headers = await authHeaders(ctx);
  const url = (queryId) =>
    'https://x.com/i/api/graphql/' + queryId + '/' + SEARCH_OP.name +
    '?variables=' + encodeURIComponent(JSON.stringify(vars())) +
    '&features=' + encodeURIComponent('{}');

  let extra = {};
  let pageCursor = cursor || null;
  const vars = () => ({
    ...SEARCH_BASE_VARS,
    ...extra,
    rawQuery: query,
    product: product === 'Top' ? 'Top' : 'Latest',
    querySource: 'typed_query',
    count: 20,
    cursor: pageCursor,
  });

  for (let attempt = 0; attempt < 8; attempt++) {
    const res = await fetchUpstream(ctx, url(SEARCH_OP.queryId), { headers, timeoutMs: 15000 });
    if (res.ok) {
      const json = await res.json();
      if (json.errors && json.errors.length) {
        throw new XError('搜索接口报错：' + json.errors[0].message, 502, 'graphql_error');
      }
      const tl = json.data && json.data.search_by_raw_query && json.data.search_by_raw_query.search_timeline;
      if (!tl) throw new XError('搜索接口没有返回 timeline', 502, 'empty_timeline');
      const page = readTimeline(tl, { query, product });
      if (!page.tweets.length && !page.cursor) {
        // 可能是变量不全导致空结果，交给 SSR 兜底
        throw new XError('搜索接口返回空结果', 502, 'empty_result');
      }
      // 需要多页时，用上一页的 cursor 顺序再抓（X 单页上限固定 20 条）
      if (pages > 1 && page.cursor) {
        const all = [...page.tweets];
        let next = page.cursor;
        for (let i = 1; i < pages && next; i++) {
          pageCursor = next;
          let more = null;
          for (let a = 0; a < 2; a++) {
            const r2 = await fetchUpstream(ctx, url(SEARCH_OP.queryId), { headers, timeoutMs: 15000 });
            if (!r2.ok) break;
            const j2 = await r2.json();
            const tl2 = j2.data && j2.data.search_by_raw_query && j2.data.search_by_raw_query.search_timeline;
            if (!tl2) break;
            more = readTimeline(tl2, { query, product });
            break;
          }
          if (!more) break;
          all.push(...more.tweets);
          next = more.cursor;
        }
        return { ...page, tweets: dedupeTweets(all), cursor: next, source: 'graphql' };
      }
      return { ...page, source: 'graphql' };
    }
    if (res.status === 422) {
      let body = null;
      try {
        body = await res.json();
      } catch {}
      const name = body && body.errors && body.errors[0] && body.errors[0].path && body.errors[0].path[1];
      if (name && body.errors[0].extensions && body.errors[0].extensions.code === 'GRAPHQL_VALIDATION_FAILED') {
        extra = { ...extra, [name]: guessVarDefault(name) };
        continue;
      }
    }
    throw new XError('搜索接口返回 ' + res.status, res.status === 404 ? 404 : 502, 'upstream_status');
  }
  throw new XError('搜索变量补齐失败', 502, 'vars_resolution_failed');
}

/** 登录态搜索页 SSR：x.com/search?q=&f=live|top[&cursor=] 内联完整结果 */
export async function searchViaSSR(ctx, query, product, cursor) {
  const f = product === 'Top' ? 'top' : 'live';
  let url = 'https://x.com/search?q=' + encodeURIComponent(query) + '&f=' + f + '&src=typed_query';
  if (cursor) url += '&cursor=' + encodeURIComponent(cursor);

  const headers = { ...(await authHeaders(ctx, { html: true })), ...browserHtmlHeaders() };
  const { res, text } = await fetchText(ctx, url, { headers, timeoutMs: 20000 });
  if (!res.ok) throw new XError('搜索页返回 ' + res.status, res.status, 'upstream_status');

  const { data } = extractInlineData(text);
  const sbrq = data && data.search_by_raw_query;
  if (!sbrq || !sbrq.search_timeline) {
    throw new XError('搜索页没有返回结果（登录 Cookie 可能已失效）', 401, 'search_requires_auth');
  }
  const page = readTimeline(sbrq.search_timeline.timeline, { query, product });
  return { ...page, source: 'ssr' };
}

export function readTimeline(tl, extra = {}) {
  const instr = (tl && ((tl.timeline && tl.timeline.instructions) || tl.instructions)) || [];
  let tweets = [];
  let cursor = null;
  for (const ins of instr) {
    // 翻页时 X 会返回 TimelineReplaceEntry（entry 是单个对象，不是数组）
    const list = ins.entries || (ins.entry ? [ins.entry] : []);
    for (const entry of list) {
      tweets.push(...tweetsFromEntry(entry));
      const c = entry.content || {};
      // 新版：TimelineTimelineCursor{ cursor_type: 'Top'|'Bottom', value }
      if (c.__typename === 'TimelineTimelineCursor' && (c.cursor_type === 'Bottom' || c.cursor_type === 'ShowMore')) {
        cursor = c.value;
      }
      // 旧版：entry.content.cursor / cursorType / itemContent.cursor
      if (c.cursor && /^(Bottom|ShowMore|ShowMoreThreads)$/.test(c.cursor.cursorType || '')) cursor = c.cursor.value;
      if (/^(Bottom|ShowMore|ShowMoreThreads)$/.test(c.cursorType || '')) cursor = c.value;
      if (c.itemContent && c.itemContent.cursor) cursor = c.itemContent.cursor.value;
    }
  }
  tweets = dedupeTweets(tweets);
  return { ...extra, tweets, cursor };
}

/* ------------------------------------------------------------------ *
 * 会话 / 帖子详情（TweetDetail / TweetResultByRestId）
 * ------------------------------------------------------------------ */

/** 通过 TweetDetail 取一页会话：返回焦点推文（可能为 null）、回复与游标 */
export async function fetchTweetConversation(ctx, tweetId, cursor) {
  const variables = {
    focalTweetId: String(tweetId),
    with_rux_injections: false,
    includePromotedContent: true,
    withCommunity: true,
    withBirdwatchNotes: true,
    withVoice: true,
    withV2Timeline: true,
  };
  if (cursor) variables.cursor = String(cursor);
  const json = await graphql(ctx, 'TweetDetail', variables, {
    fieldToggles: {
      withArticleRichContentState: false,
      withArticlePlainText: false,
      withArticleSummaryText: true,
      withArticleVoiceOver: true,
      withGrokAnalyze: false,
      withDisallowedReplyControls: false,
    },
  });
  const data = (json && json.data) || {};
  const conv = data.threaded_conversation_with_injections_v2;
  const all = collectConversationTweets(conv);
  const tweet = all.find((t) => t.id === String(tweetId)) || null;
  const replies = all.filter((t) => t.id !== String(tweetId));
  return { tweet, replies, cursor: conversationCursor(conv) };
}

/** 帖子回复的一页：无 cursor 时取第一页，有 cursor 时翻页 */
export async function fetchTweetReplies(ctx, tweetId, cursor) {
  const page = await fetchTweetConversation(ctx, tweetId, cursor);
  return { replies: page.replies, cursor: page.cursor };
}

/**
 * 帖子详情（GraphQL 兜底）：SSR 页面解析失败、syndication 返回 403 时使用。
 * 优先 TweetDetail（含焦点推文与回复）；会话里没有焦点推文时再试 TweetResultByRestId。
 */
export async function fetchTweetDetailViaGraphQL(ctx, tweetId) {
  const id = String(tweetId);
  const failures = [];
  try {
    const page = await fetchTweetConversation(ctx, id, null);
    if (page.tweet) return page;
    failures.push('TweetDetail: 未返回焦点推文');
  } catch (err) {
    failures.push('TweetDetail: ' + (err && err.message ? err.message : String(err)));
  }
  try {
    const json = await graphql(ctx, 'TweetResultByRestId', {
      tweetId: id,
      withArticleRichContentState: false,
      withArticlePlainText: false,
      withGrokAnalyze: false,
      withDisallowedReplyControls: false,
    }, {
      fieldToggles: {
        withArticleRichContentState: false,
        withArticlePlainText: false,
        withArticleSummaryText: true,
        withArticleVoiceOver: true,
        withGrokAnalyze: false,
        withDisallowedReplyControls: false,
      },
    });
    const data = (json && json.data) || {};
    const raw =
      (data.tweetResult && data.tweetResult.result) ||
      (data.tweet_result_by_rest_id && data.tweet_result_by_rest_id.result) ||
      null;
    const tweet = raw ? normalizeTweet(raw) : null;
    if (tweet && tweet.id) return { tweet, replies: [], cursor: null };
    failures.push('TweetResultByRestId: 未返回推文');
  } catch (err) {
    failures.push('TweetResultByRestId: ' + (err && err.message ? err.message : String(err)));
  }
  throw new XError('GraphQL 帖子详情失败（' + failures.join('；') + '）', 502, 'all_channel_failed');
}

/* ------------------------------------------------------------------ *
 * 用户主页
 * ------------------------------------------------------------------ */

export async function getUser(ctx, screenName, opts = {}) {
  const cursor = opts.cursor || null;

  // 登录态下用 GraphQL 时间线：每页 20 条且支持 cursor（SSR 只内联固定 5 条）
  if (hasAuthCookies(ctx && ctx.env)) {
    try {
      const page = await userTimelineViaGraphQL(ctx, screenName, cursor);
      if (page.user) return page;
    } catch (err) {
      if (err.status === 404) throw err;
      if (cursor) throw err; // 翻页失败时不要悄悄回到第一页
    }
  }

  if (cursor) {
    throw new XError('翻页需要配置登录 Cookie', 401, 'cursor_requires_auth');
  }

  // 免登录：SSR 页面（含 5 条帖子、资料最全）
  try {
    return await fetchUserSSR(ctx, screenName);
  } catch (err) {
    if (err.status === 404) throw err;
  }
  return getUserViaGraphQL(ctx, screenName);
}

/** 用户原创帖时间线（GraphQL，cursor 翻页） */
export async function userTimelineViaGraphQL(ctx, screenName, cursor) {
  const variables = { ...PROFILE_BASE_VARS, screenName, cursor: cursor || null };
  const url =
    'https://x.com/i/api/graphql/' + PROFILE_OP.queryId + '/' + PROFILE_OP.name +
    '?variables=' + encodeURIComponent(JSON.stringify(variables)) +
    '&features=' + encodeURIComponent('{}');

  const res = await fetchUpstream(ctx, url, { headers: await authHeaders(ctx), timeoutMs: 15000 });
  if (!res.ok) throw new XError('用户时间线返回 ' + res.status, res.status, 'upstream_status');
  const json = await res.json();
  if (json.errors && json.errors.length) {
    throw new XError('用户时间线报错：' + json.errors[0].message, 502, 'graphql_error');
  }
  const root = json.data && json.data.user_result_by_screen_name && json.data.user_result_by_screen_name.result;
  if (!root) throw new XError('用户不存在', 404, 'not_found');

  const tl = root.profile_user_originals_timeline || root.timeline_v2 || root.timeline;
  const page = readTimeline(tl && tl.timeline ? tl.timeline : tl, {});

  // 这个 op 的 user 节点只有 __typename/id，资料要从推文作者或 SSR 页面补
  let user = null;
  try {
    const parsed = parseProfileData(json.data, screenName);
    user = parsed.user;
  } catch {}
  if (!user || user.followers == null || !user.banner) {
    try {
      const ssr = await fetchUserSSR(ctx, screenName);
      user = mergeUser(ssr.user, user);
    } catch {}
  }
  if (!user) user = normalizeUser(root);

  return {
    user,
    tweets: page.tweets,
    cursor: page.cursor,
    source: 'graphql',
  };
}

/** 合并资料：SSR 的字段更全（banner/bio/joinedAt），GraphQL 的数字更新 */
function mergeUser(base, extra) {
  if (!base) return extra || null;
  if (!extra) return base;
  const out = { ...base };
  for (const key of Object.keys(extra)) {
    const value = extra[key];
    if (value === null || value === undefined || value === '' || value === 0) continue;
    if (Array.isArray(value) ? value.length : true) out[key] = value;
  }
  return out;
}

export async function getUserViaGraphQL(ctx, screenName) {
  const json = await graphql(ctx, 'UserByScreenName', { screen_name: screenName }, {
    fieldToggles: { withAuxiliaryUserLabels: true },
  });
  const result = json.data && json.data.user && json.data.user.result;
  if (!result) throw new XError('用户不存在', 404, 'not_found');
  const core = result.core || {};
  const rel = result.relationship_counts || {};
  const tweetsJson = await graphql(ctx, 'UserTweets', {
    userId: result.rest_id,
    count: 20,
    includePromotedContent: true,
    withQuickPromoteEligibilityTweetFields: true,
    withVoice: true,
    withV2Timeline: true,
  });
  const tl = tweetsJson.data && tweetsJson.data.user && tweetsJson.data.user.result && tweetsJson.data.user.result.timeline;
  const { tweets } = readTimeline(tl);
  return {
    user: {
      id: result.rest_id || '',
      name: core.name || '',
      screenName: core.screen_name || screenName,
      avatar: (result.avatar && result.avatar.image_url) || '',
      banner: (result.banner && result.banner.image_url) || '',
      bio: (result.profile_bio && result.profile_bio.description) || '',
      location: (result.location && result.location.location) || '',
      website: '',
      followers: rel.followers ?? null,
      following: rel.following ?? null,
      tweets: (result.tweet_counts && result.tweet_counts.tweets) ?? null,
      verified: Boolean(result.verification && result.verification.is_blue_verified),
      joinedAt: null,
    },
    tweets,
    source: 'graphql',
  };
}

export { normalizeTweet };
