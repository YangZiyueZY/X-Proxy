/**
 * X (Twitter) 数据层
 *
 * 通道优先级：
 *  1. SSR（x.com 服务端渲染页，内联完整 GraphQL 等价数据）—— 免登录、含回复/浏览数/视频变体
 *  2. syndication（cdn.syndication.twimg.com/tweet-result）—— 免登录兜底
 *  3. GraphQL（api.x.com/i/api/graphql）—— 需要 guest token 或登录 Cookie，用于搜索
 */

import { proxyMediaUrl, sizedPhotoUrl, isAllowedMediaHost, formatCount } from './media.js';
import { extractInlineData, parseStatusData, parseProfileData, parseProfileMarkup, normalizeTweet } from './ssr.js';

export { proxyMediaUrl, sizedPhotoUrl, isAllowedMediaHost, formatCount };

export const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36';

export const BEARER =
  'AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA';

const TWEET_ID_RE = /^\d{1,25}$/;
const SCREEN_NAME_RE = /^[A-Za-z0-9_]{1,15}$/;

export class XError extends Error {
  constructor(message, status = 502, code = 'upstream_error') {
    super(message);
    this.name = 'XError';
    this.status = status;
    this.code = code;
  }
}

export function resolveFetch(ctx) {
  return (ctx && ctx.fetchImpl) || globalThis.fetch;
}

/** 统一出站请求：注入 UA、超时、可选中继（env.UPSTREAM_RELAY） */
export async function fetchUpstream(ctx, url, init = {}) {
  const f = resolveFetch(ctx);
  const headers = new Headers(init.headers || {});
  if (!headers.has('user-agent')) headers.set('user-agent', UA);
  if (!headers.has('accept')) headers.set('accept', '*/*');

  let target = url;
  const relay = ctx && ctx.env && ctx.env.UPSTREAM_RELAY;
  if (relay) target = relay + (relay.includes('?') ? '&' : '?') + 'u=' + encodeURIComponent(url);

  const timeout = init.timeoutMs || 15000;
  const signal = init.signal || AbortSignal.timeout(timeout);
  let res;
  try {
    res = await f(target, { ...init, headers, signal });
  } catch (err) {
    throw new XError('无法连接上游: ' + (err && err.message ? err.message : String(err)), 504, 'network');
  }
  if (res.status === 429) throw new XError('上游限流（429），请稍后重试', 429, 'rate_limited');
  return res;
}

async function fetchJson(ctx, url, init) {
  const res = await fetchUpstream(ctx, url, init);
  const text = await res.text();
  if (!res.ok) {
    throw new XError('上游返回 ' + res.status, res.status === 404 ? 404 : 502, 'upstream_status');
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new XError('上游返回了非 JSON 内容', 502, 'bad_upstream');
  }
}

export async function fetchText(ctx, url, init) {
  const res = await fetchUpstream(ctx, url, init);
  const text = await res.text();
  return { res, text };
}

/* ------------------------------------------------------------------ *
 * syndication 兜底
 * ------------------------------------------------------------------ */

export function syndicationToken(tweetId) {
  return ((Number(tweetId) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, '');
}

export async function fetchSyndicationTweet(ctx, tweetId) {
  const url =
    'https://cdn.syndication.twimg.com/tweet-result?id=' +
    encodeURIComponent(tweetId) +
    '&lang=en&token=' +
    syndicationToken(tweetId);
  const json = await fetchJson(ctx, url, { headers: { referer: 'https://x.com/' } });
  if (!json || !json.id_str) throw new XError('syndication 未返回推文', 404, 'not_found');
  return normalizeSyndicationTweet(json);
}

function pickVideoVariant(videoInfo) {
  const variants = (videoInfo && videoInfo.variants) || [];
  const mp4 = variants.filter((v) => v.content_type === 'video/mp4' && v.url);
  if (!mp4.length) return null;
  mp4.sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
  return mp4[0].url;
}

export function normalizeSyndicationTweet(src) {
  const media = [];
  for (const m of src.mediaDetails || src.photos || []) {
    const type = m.type === 'video' || m.type === 'animated_gif' ? m.type : 'photo';
    const info = m.original_info || {};
    const base = m.media_url_https || m.url || '';
    if (type === 'photo') {
      media.push({
        type: 'photo',
        src: proxyMediaUrl(sizedPhotoUrl(base, 'large', 'jpg')),
        poster: null,
        original: proxyMediaUrl(sizedPhotoUrl(base, '4096x4096', 'jpg')),
        width: info.width || null,
        height: info.height || null,
        alt: m.ext_alt_text || '',
      });
    } else {
      const videoUrl = pickVideoVariant(m.video_info);
      if (!videoUrl) continue;
      media.push({
        type: type === 'animated_gif' ? 'gif' : 'video',
        src: proxyMediaUrl(videoUrl),
        poster: proxyMediaUrl(sizedPhotoUrl(base, 'large', 'jpg')),
        original: proxyMediaUrl(videoUrl),
        width: info.width || null,
        height: info.height || null,
        durationMs: m.video_info && m.video_info.duration_millis ? m.video_info.duration_millis : null,
        alt: m.ext_alt_text || '',
      });
    }
  }

  const user = src.user || {};
  const createdAt = src.created_at ? new Date(src.created_at).toISOString() : null;
  return {
    id: src.id_str,
    url: 'https://x.com/' + (user.screen_name || 'i') + '/status/' + src.id_str,
    createdAt,
    text: src.text || '',
    lang: src.lang || '',
    author: {
      name: user.name || '',
      screenName: user.screen_name || '',
      avatar: proxyMediaUrl((user.profile_image_url_https || '').replace(/_normal\.(jpg|jpeg|png|gif)$/i, '_400x400.$1')),
      verified: Boolean(user.verified || user.is_blue_verified),
    },
    stats: {
      replies: src.conversation_count ?? null,
      reposts: src.retweet_count ?? null,
      likes: src.favorite_count ?? null,
      quotes: src.quote_count ?? null,
      bookmarks: null,
      views: null,
    },
    media,
    quoted: src.quoted_tweet ? normalizeSyndicationTweet(src.quoted_tweet) : null,
    replyTo: src.in_reply_to_screen_name
      ? { screenName: src.in_reply_to_screen_name, id: src.in_reply_to_status_id_str || '' }
      : null,
    sensitive: Boolean(src.possibly_sensitive),
  };
}

/* ------------------------------------------------------------------ *
 * SSR：帖子页
 * ------------------------------------------------------------------ */

export async function fetchStatusSSR(ctx, tweetId, screenName) {
  const path = screenName ? '/' + screenName + '/status/' + tweetId : '/i/status/' + tweetId;
  const { res, text } = await fetchText(ctx, 'https://x.com' + path, {
    headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml' },
  });
  if (res.status === 404) throw new XError('帖子不存在或不可见', 404, 'not_found');
  if (!res.ok) throw new XError('帖子页返回 ' + res.status, 502, 'upstream_status');

  const { data } = extractInlineData(text);
  const parsed = parseStatusData(data, tweetId);
  if (parsed.tweet) return parsed;
  return { tweet: parseStatusHtmlFallback(text, tweetId), replies: [] };
}

/** og: 兜底（SSR JSON 结构变化时仍能显示文本与图片） */
export function parseStatusHtmlFallback(html, tweetId) {
  const meta = (prop) => {
    const re = new RegExp('<meta[^>]+(?:property|name)="' + prop + '"[^>]*>', 'i');
    const tag = html.match(re);
    if (!tag) return null;
    const c = tag[0].match(/content="([^"]*)"/i);
    return c ? decodeEntities(c[1]) : null;
  };
  const title = meta('og:title') || '';
  const handle = title.match(/\(@([A-Za-z0-9_]+)\)/);
  const name = title.match(/^(.*?) \(@/);
  const description = meta('og:description') || '';

  const mediaIds = new Map();
  const mediaRe = /https:\/\/pbs\.twimg\.com\/media\/([A-Za-z0-9_-]+)(?:\?format=(\w+)(?:&amp;|&)name=(\w+))?/g;
  for (const m of html.matchAll(mediaRe)) {
    const id = m[1];
    const size = m[3] || 'medium';
    const rank = { large: 3, medium: 2, small: 1, thumb: 0 }[size] ?? 0;
    const prev = mediaIds.get(id);
    if (!prev || rank > prev.rank) mediaIds.set(id, { rank });
  }
  const media = [...mediaIds.keys()].map((id) => ({
    type: 'photo',
    src: proxyMediaUrl('https://pbs.twimg.com/media/' + id + '?format=jpg&name=large'),
    poster: null,
    original: proxyMediaUrl('https://pbs.twimg.com/media/' + id + '?format=jpg&name=4096x4096'),
    width: null,
    height: null,
    alt: '',
  }));

  if (!description && !media.length) throw new XError('无法解析帖子页', 502, 'parse_failed');
  return {
    id: tweetId,
    url: 'https://x.com/' + (handle ? handle[1] : 'i') + '/status/' + tweetId,
    createdAt: null,
    text: description,
    lang: '',
    author: {
      name: name ? name[1].trim() : '',
      screenName: handle ? handle[1] : '',
      avatar: '',
      verified: false,
    },
    stats: { replies: null, reposts: null, likes: null, quotes: null, bookmarks: null, views: null },
    media,
    quoted: null,
    replyTo: null,
    sensitive: false,
  };
}

export function decodeEntities(s) {
  return String(s || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)));
}

/* ------------------------------------------------------------------ *
 * SSR：用户主页
 * ------------------------------------------------------------------ */

export async function fetchUserSSR(ctx, screenName) {
  const { res, text } = await fetchText(ctx, 'https://x.com/' + screenName, {
    headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml' },
  });
  if (res.status === 404) throw new XError('用户不存在', 404, 'not_found');
  if (!res.ok) throw new XError('用户主页返回 ' + res.status, 502, 'upstream_status');

  const { data } = extractInlineData(text);
  const parsed = parseProfileData(data, screenName);
  const user = parseProfileMarkup(text, parsed.user);
  if (!user) throw new XError('无法解析用户主页', 502, 'parse_failed');
  return { user, tweets: parsed.tweets, source: 'ssr' };
}

/* ------------------------------------------------------------------ *
 * 对外接口
 * ------------------------------------------------------------------ */

export async function getTweet(ctx, tweetId, opts = {}) {
  if (!TWEET_ID_RE.test(String(tweetId))) throw new XError('推文 ID 不合法', 400, 'bad_id');
  const errors = [];

  if (!opts.skipSSR) {
    try {
      const parsed = await fetchStatusSSR(ctx, tweetId, opts.screenName);
      let replies = opts.replies === false ? [] : parsed.replies || [];
      let repliesCursor = parsed.repliesCursor || null;
      // 登录态下用 TweetDetail 取第一页回复：SSR 会话往往只内联几条且没有游标
      if (opts.replies !== false) {
        const extra = await safeReplies(ctx, parsed.tweet, opts.screenName);
        if (extra.replies.length) {
          replies = extra.replies;
          repliesCursor = extra.cursor;
        }
      }
      const tweet = await fillVideoVariants(ctx, parsed.tweet);
      return { tweet, replies, repliesCursor, source: 'ssr' };
    } catch (err) {
      errors.push('ssr: ' + err.message);
      if (err.status === 404) throw err;
    }
  }

  try {
    const tweet = await fetchSyndicationTweet(ctx, tweetId);
    return { tweet, replies: [], source: 'syndication' };
  } catch (err) {
    errors.push('syndication: ' + err.message);
  }

  // 2026-12 起 X 的帖子页 SSR 常解析失败、syndication 返回 403；用登录态 GraphQL 兜底（也用于补视频直链）
  try {
    const detail = await loadTweetDetailViaGraphQL(ctx, tweetId);
    const tweet = await fillVideoVariants(ctx, detail.tweet);
    return {
      tweet,
      replies: opts.replies === false ? [] : detail.replies || [],
      repliesCursor: detail.cursor || null,
      source: 'graphql',
    };
  } catch (err) {
    errors.push('graphql: ' + (err && err.message ? err.message : String(err)));
  }

  throw new XError('获取推文失败（' + errors.join('；') + '）', 502, 'all_channel_failed');
}

/** 延迟加载 xgraphql，避免与 xgraphql 的静态导入形成循环依赖 */
async function loadTweetDetailViaGraphQL(ctx, tweetId) {
  const { fetchTweetDetailViaGraphQL } = await import('./xgraphql.js');
  return fetchTweetDetailViaGraphQL(ctx, tweetId);
}

/**
 * 帖子详情页的 SSR 数据里，视频只有缩略图、没有 mp4 变体。
 * 优先 syndication 补视频直链；X 对 syndication 返回 403 时改用 GraphQL 详情。
 */
export async function fillVideoVariants(ctx, tweet) {
  const media = (tweet && tweet.media) || [];
  if (!media.some((m) => m && m.needsVariants)) return tweet;
  let source = null;
  try {
    source = await fetchSyndicationTweet(ctx, tweet.id);
  } catch {
    try {
      const detail = await loadTweetDetailViaGraphQL(ctx, tweet.id);
      source = detail.tweet;
    } catch {
      return tweet;
    }
  }
  const videos = ((source && source.media) || []).filter((m) => m.type !== 'photo' && m.src);
  if (!videos.length) return tweet;
  let vi = 0;
  const merged = media.map((m) => {
    if (!m.needsVariants) return m;
    const replacement = videos[vi++];
    return replacement ? { ...replacement, width: m.width || replacement.width, height: m.height || replacement.height } : m;
  });
  return { ...tweet, media: merged };
}

/** SSR 页面通常已含回复；若为空且有 Cookie，则用 GraphQL TweetDetail 补 */
async function safeReplies(ctx, tweet, screenName) {
  // 没有登录凭据时 TweetDetail 不可用，直接跳过，省一次上游往返
  const env = (ctx && ctx.env) || {};
  if (!(env.X_COOKIE || (env.X_AUTH_TOKEN && env.X_CT0))) return { replies: [], cursor: null };
  try {
    const { fetchTweetReplies } = await import('./xgraphql.js');
    return await fetchTweetReplies(ctx, tweet.id);
  } catch {
    return { replies: [], cursor: null };
  }
}

export function normalizeScreenName(name) {
  return String(name || '').replace(/^@/, '').trim();
}

export function assertScreenName(name) {
  const n = normalizeScreenName(name);
  if (!SCREEN_NAME_RE.test(n)) throw new XError('用户名不合法', 400, 'bad_screen_name');
  return n;
}

export function isTweetId(s) {
  return TWEET_ID_RE.test(String(s));
}
