/**
 * 解析 x.com 服务端渲染页面（TanStack Start 流式 SSR）
 *
 * 页面内联了与 GraphQL 等价的响应数据（`self.$R["tsr"].push(...)` 里的 JSON 字符串），
 * 因此免登录即可拿到：正文、作者、互动数、浏览数、媒体（含视频变体）、回复串、用户时间线。
 */

import { proxyMediaUrl, sizedPhotoUrl, formatCount } from './media.js';

/* ------------------------------------------------------------------ *
 * 通用 JSON 提取
 * ------------------------------------------------------------------ */

function* stringLiterals(src) {
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c !== '"' && c !== "'") continue;
    const quote = c;
    let j = i + 1;
    let out = '';
    for (; j < src.length; j++) {
      const d = src[j];
      if (d === '\\') {
        const n = src[j + 1];
        if (n === 'n') out += '\n';
        else if (n === 't') out += '\t';
        else if (n === 'r') out += '\r';
        else if (n === 'u') {
          out += String.fromCharCode(parseInt(src.slice(j + 2, j + 6), 16));
          j += 4;
        } else out += n;
        j++;
        continue;
      }
      if (d === quote) break;
      out += d;
    }
    yield out;
    i = j;
  }
}

/** 从 HTML 中提取所有内联 JSON（只保留含 data 的对象），并合并 data 字段 */
export function extractInlineData(html) {
  const scripts = [];
  const re = /<script\b[^>]*>([\s\S]*?)<\/script>/g;
  let m;
  while ((m = re.exec(html))) scripts.push(m[1]);

  const data = {};
  let found = 0;
  for (const s of scripts) {
    if (s.length < 400) continue;
    for (const lit of stringLiterals(s)) {
      if (lit.length < 200 || lit[0] !== '{') continue;
      let obj;
      try {
        obj = JSON.parse(lit);
      } catch {
        continue;
      }
      if (obj && obj.data && typeof obj.data === 'object') {
        Object.assign(data, obj.data);
        found++;
      }
    }
  }
  return { data, blobs: found };
}

/* ------------------------------------------------------------------ *
 * 单条推文反序列化
 * ------------------------------------------------------------------ */

function pickUser(t) {
  return (
    (t && t.core && t.core.user_results && t.core.user_results.result) ||
    (t && t.quoted_tweet_results && t.quoted_tweet_results.result) ||
    null
  );
}

export function normalizeUser(u) {
  if (!u) return null;
  const core = u.core || u.legacy || {};
  const rel = u.relationship_counts || {};
  const legacy = u.legacy || {};
  const avatarRaw =
    (u.avatar && u.avatar.image_url) || legacy.profile_image_url_https || '';
  return {
    id: u.rest_id || '',
    name: core.name || '',
    screenName: core.screen_name || legacy.screen_name || '',
    avatar: proxyMediaUrl(String(avatarRaw).replace(/_normal\.(jpg|jpeg|png|gif)$/i, '_400x400.$1')),
    banner: proxyMediaUrl(
      (u.banner && u.banner.image_url) || (legacy.profile_banner_url ? legacy.profile_banner_url + '/1500x500' : ''),
    ),
    bio: (u.profile_bio && u.profile_bio.description) || legacy.description || '',
    location: (u.location && u.location.location) || legacy.location || '',
    website: '',
    followers: rel.followers ?? legacy.followers_count ?? null,
    following: rel.following ?? legacy.friends_count ?? null,
    tweets: (u.tweet_counts && u.tweet_counts.tweets) ?? legacy.statuses_count ?? null,
    verified: Boolean((u.verification && u.verification.is_blue_verified) || legacy.verified),
    joinedAt: legacy.created_at || null,
  };
}

function pickMediaList(t) {
  if (Array.isArray(t.media_entities2) && t.media_entities2.length) return t.media_entities2;
  const legacy = t.legacy || {};
  if (legacy.extended_entities && legacy.extended_entities.media) return legacy.extended_entities.media;
  if (legacy.entities && legacy.entities.media) return legacy.entities.media;
  return [];
}

function normalizeMedia(m) {
  const base = String(m.media_url_https || '');
  const info = m.original_info || {};
  const type = m.type || 'photo';
  if (type === 'photo') {
    return {
      type: 'photo',
      src: proxyMediaUrl(sizedPhotoUrl(base, 'large', 'jpg')),
      poster: null,
      original: proxyMediaUrl(sizedPhotoUrl(base, '4096x4096', 'jpg')),
      width: info.width || null,
      height: info.height || null,
      alt: m.ext_alt_text || '',
    };
  }
  const variants = ((m.video_info && m.video_info.variants) || []).filter(
    (v) => v && v.content_type === 'video/mp4' && v.url,
  );
  variants.sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
  if (!variants.length) {
    // 帖子详情页的 SSR 只给视频缩略图、没有 video_info：保留一条占位，稍后用 syndication 补全
    return {
      type: type === 'animated_gif' ? 'gif' : 'video',
      src: '',
      poster: proxyMediaUrl(sizedPhotoUrl(base, 'large', 'jpg')),
      original: '',
      width: info.width || null,
      height: info.height || null,
      durationMs: null,
      alt: m.ext_alt_text || '',
      needsVariants: true,
    };
  }
  return {
    type: type === 'animated_gif' ? 'gif' : 'video',
    src: proxyMediaUrl(variants[0].url),
    poster: proxyMediaUrl(sizedPhotoUrl(base, 'large', 'jpg')),
    original: proxyMediaUrl(variants[0].url),
    width: info.width || null,
    height: info.height || null,
    durationMs: (m.video_info && m.video_info.duration_millis) || null,
    alt: m.ext_alt_text || '',
  };
}

export function normalizeTweet(t) {
  if (!t) return null;
  if (t.__typename === 'TweetWithVisibilityResults' && t.tweet) return normalizeTweet(t.tweet);
  const user = normalizeUser(pickUser(t));
  const legacy = t.legacy || {};
  const details = t.details || {};
  const counts = t.counts || {};

  let text = details.full_text || legacy.full_text || '';
  const createdAtMs = details.created_at_ms || (legacy.created_at ? Date.parse(legacy.created_at) : null);
  const media = pickMediaList(t).map(normalizeMedia).filter(Boolean);
  // 媒体在正文末尾会附一条 t.co 短链（指向 pic.x.com），页面上直接展示媒体即可，去掉冗余短链
  if (media.length) text = text.replace(/\s*https:\/\/t\.co\/[A-Za-z0-9]+\s*$/, '').trim();

  const quotedRaw =
    (t.quoted_tweet_results && t.quoted_tweet_results.result) ||
    (legacy.quoted_status_result && legacy.quoted_status_result.result) ||
    null;

  return {
    id: t.rest_id || t.id_str || '',
    url: 'https://x.com/' + ((user && user.screenName) || 'i') + '/status/' + (t.rest_id || ''),
    createdAt: createdAtMs ? new Date(createdAtMs).toISOString() : null,
    text,
    lang: legacy.lang || details.lang || '',
    author: user
      ? { name: user.name, screenName: user.screenName, avatar: user.avatar, verified: user.verified }
      : { name: '', screenName: '', avatar: '', verified: false },
    stats: {
      replies: counts.reply_count ?? legacy.reply_count ?? null,
      reposts: counts.retweet_count ?? legacy.retweet_count ?? null,
      likes: counts.favorite_count ?? legacy.favorite_count ?? null,
      quotes: counts.quote_count ?? legacy.quote_count ?? null,
      bookmarks: counts.bookmark_count ?? legacy.bookmark_count ?? null,
      views: formatCount((t.views && t.views.count) || legacy.views_count || null),
    },
    media,
    quoted: quotedRaw ? normalizeTweet(quotedRaw) : null,
    replyTo: legacy.in_reply_to_screen_name
      ? { screenName: legacy.in_reply_to_screen_name, id: legacy.in_reply_to_status_id_str || '' }
      : null,
    sensitive: Boolean((legacy.possibly_sensitive !== undefined ? legacy.possibly_sensitive : t.possibly_sensitive)),
    pinned: Boolean(t.pinned || t.entryType === 'pin'),
  };
}

/* ------------------------------------------------------------------ *
 * 页面级解析
 * ------------------------------------------------------------------ */

function entriesOf(instructions) {
  const out = [];
  for (const ins of instructions || []) {
    if (Array.isArray(ins.entries)) out.push(...ins.entries);
    if (ins.entry) out.push(ins.entry);
  }
  return out;
}

/** 从 timeline entry 里挖出所有 tweet（支持 TimelineModule 里的多条） */
export function tweetsFromEntry(entry) {
  const found = [];
  const walk = (node, depth) => {
    if (!node || depth > 6) return;
    if (node.tweet_results && node.tweet_results.result) {
      const t = node.tweet_results.result;
      const n = normalizeTweet(t);
      if (n && n.id) found.push(n);
      return;
    }
    if (Array.isArray(node)) {
      for (const x of node) walk(x, depth + 1);
      return;
    }
    if (typeof node === 'object') {
      for (const k of Object.keys(node)) {
        if (k === '__typename' || k === 'client_event_info') continue;
        walk(node[k], depth + 1);
      }
    }
  };
  walk(entry && entry.content, 0);
  return found;
}

export function dedupeTweets(list) {
  const seen = new Set();
  const out = [];
  for (const t of list) {
    if (!t || !t.id || seen.has(t.id)) continue;
    seen.add(t.id);
    out.push(t);
  }
  return out;
}

/** 解析帖子页：返回 { tweet, replies } */
export function parseStatusData(data, tweetId) {
  let focal = null;
  if (data.tweet_result_by_rest_id && data.tweet_result_by_rest_id.result) {
    focal = normalizeTweet(data.tweet_result_by_rest_id.result);
  }

  const conv = data.threaded_conversation_with_injections_v2;
  let all = [];
  if (conv && Array.isArray(conv.instructions)) {
    for (const entry of entriesOf(conv.instructions)) all.push(...tweetsFromEntry(entry));
    all = dedupeTweets(all);
  }

  if (!focal) focal = all.find((t) => t.id === String(tweetId)) || all[0] || null;
  const replies = all.filter((t) => t.id !== (focal && focal.id));

  // 会话只内联前几条；翻页用 ShowMoreThreads/Bottom 游标走 TweetDetail
  const repliesCursor = conversationCursor(conv);

  if (!focal) return { tweet: null, replies, repliesCursor };
  return { tweet: focal, replies, repliesCursor };
}

/** 在 entry/tweet 结构里找第一个原始 user 对象 */
function findRawUser(node, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 9) return null;
  if (node.core && node.core.user_results && node.core.user_results.result) return node.core.user_results.result;
  const keys = Array.isArray(node) ? node.keys() : Object.keys(node);
  for (const k of keys) {
    const child = node[k];
    if (!child || typeof child !== 'object') continue;
    const found = findRawUser(child, depth + 1);
    if (found) return found;
  }
  return null;
}

/** 把会话 instructions 里的所有推文摊平（含 conversationthread 模块里的） */
export function collectConversationTweets(conv) {
  const all = [];
  if (!conv || !Array.isArray(conv.instructions)) return all;
  for (const entry of entriesOf(conv.instructions)) all.push(...tweetsFromEntry(entry));
  return dedupeTweets(all);
}

/** 从会话 instructions 里取「加载更多回复」的游标 */
export function conversationCursor(conv) {
  let cursor = null;
  if (!conv || !Array.isArray(conv.instructions)) return cursor;
  for (const ins of conv.instructions) {
    const list = ins.entries || (ins.entry ? [ins.entry] : []);
    for (const e of list) {
      const c = e.content || {};
      if (c.cursorType && /ShowMore|Bottom/.test(c.cursorType)) cursor = c.value;
      if (c.__typename === 'TimelineTimelineCursor' && /ShowMore|Bottom/.test(c.cursor_type || '')) cursor = c.value;
    }
  }
  return cursor;
}

/** 解析用户主页：返回 { user, tweets } */
export function parseProfileData(data, screenName) {
  const root = data.user_result_by_screen_name && data.user_result_by_screen_name.result;
  if (!root) return { user: null, tweets: [] };

  const tl = root.profile_user_originals_timeline || root.timeline_v2 || root.timeline;
  let tweets = [];
  const instructions = (tl && (tl.timeline ? tl.timeline.instructions : tl.instructions)) || [];
  for (const entry of entriesOf(instructions)) tweets.push(...tweetsFromEntry(entry));
  tweets = dedupeTweets(tweets);

  // 用户资料：优先从推文作者里取（SSR 页面里用户对象挂在每条推文的 core.user_results）
  let user = null;
  const anyUser = data.user && data.user.result;
  if (anyUser) user = normalizeUser(anyUser);
  if (!user) {
    let rawUser = null;
    for (const entry of entriesOf(instructions)) {
      const candidate = findRawUser(entry);
      const sn = candidate && candidate.core && candidate.core.screen_name;
      if (sn && sn.toLowerCase() === String(screenName).toLowerCase()) {
        rawUser = candidate;
        break;
      }
      if (!rawUser && candidate) rawUser = candidate;
    }
    if (rawUser) user = normalizeUser(rawUser);
  }
  if (!user) {
    for (const t of tweets) {
      if (t.author && t.author.screenName && t.author.screenName.toLowerCase() === String(screenName).toLowerCase()) {
        user = {
          id: '', name: t.author.name, screenName: t.author.screenName, avatar: t.author.avatar,
          banner: '', bio: '', location: '', website: '', followers: null, following: null,
          tweets: null, verified: t.author.verified, joinedAt: null,
        };
        break;
      }
    }
  }
  if (!user && tweets[0]) {
    const a = tweets[0].author;
    user = { id: '', name: a.name, screenName: a.screenName, avatar: a.avatar, banner: '', bio: '',
      location: '', website: '', followers: null, following: null, tweets: null,
      verified: a.verified, joinedAt: null };
  }
  return { user, tweets, root };
}

/** 从 HTML 标记里补资料（粉丝数、加入时间、简介兜底） */
export function parseProfileMarkup(html, user) {
  if (!user) return user;
  const txt = html;
  const followers = txt.match(/>([\d.,]+[KMB万]?)<\/span>\s*<span[^>]*>Followers</);
  const following = txt.match(/>([\d.,]+[KMB万]?)<\/span>\s*<span[^>]*>Following</);
  const joined = txt.match(/Joined\s+([A-Z][a-z]+)\s+(\d{4})/);
  if (followers && user.followers == null) user.followers = parseHumanCount(followers[1]);
  if (following && user.following == null) user.following = parseHumanCount(following[1]);
  if (joined && !user.joinedAt) {
    const months = ['January','February','March','April','May','June','July','August','September','October','November','December'];
    const mi = months.indexOf(joined[1]);
    if (mi >= 0) user.joinedAt = new Date(Date.UTC(Number(joined[2]), mi, 1)).toISOString();
  }
  const bio = txt.match(/<div[^>]*data-testid="UserDescription"[^>]*>([\s\S]*?)<\/div>/);
  if (bio && !user.bio) user.bio = bio[1].replace(/<[^>]+>/g, '').trim();
  return user;
}

export function parseHumanCount(s) {
  if (!s) return null;
  const m = String(s).replace(/,/g, '').match(/^([\d.]+)\s*([KMB万亿])?$/i);
  if (!m) return null;
  const n = Number(m[1]);
  if (!m[2]) return n;
  const mult = { K: 1e3, M: 1e6, B: 1e9, 万: 1e4, 亿: 1e8 }[m[2].toUpperCase()] || { 万: 1e4, 亿: 1e8 }[m[2]] || 1;
  return Math.round(n * mult);
}
