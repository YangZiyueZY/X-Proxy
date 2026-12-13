/**
 * Cloudflare Worker 入口：X (Twitter) 只读代理
 *
 * 路由：
 *   GET /                          首页（搜索 + 帖子链接）
 *   GET /status/:id                帖子详情
 *   GET /:user/status/:id          帖子详情（兼容 X 原链接）
 *   GET /:user                     用户主页（/u/:name 的别名）
 *   GET /u/:name                   用户主页
 *   GET /search?q=&f=latest|top    搜索
 *   GET /media/:host/*             媒体代理（pbs / video / abs）
 *   GET /api/tweet/:id             JSON
 *   GET /api/user/:name            JSON
 *   GET /api/search?q=             JSON
 *   GET /health
 */

import { XError, getTweet, proxyMediaUrl, isAllowedMediaHost, fetchUpstream } from './xclient.js';
import { getUser, search } from './xgraphql.js';
import {
  renderHomePage,
  renderStatusPage,
  renderUserPage,
  renderSearchPage,
  renderErrorPage,
  renderDocsPage,
} from './pages/index.js';

const HTML_CACHE_SECONDS = 120;
const MEDIA_CACHE_SECONDS = 86400;

const SECURITY_HEADERS = {
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'SAMEORIGIN',
};

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const start = Date.now();
    let response;
    try {
      response = await route(request, url, env, ctx);
    } catch (err) {
      response = handleError(err, ctx);
    }
    try {
      response.headers.set('x-proxy-ms', String(Date.now() - start));
      for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
        if (!response.headers.has(k)) response.headers.set(k, v);
      }
    } catch {
      // 某些内置响应（如 Response.redirect）头部只读，重建一份可写的
      const headers = new Headers(response.headers);
      headers.set('x-proxy-ms', String(Date.now() - start));
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
    }
    return response;
  },
};

async function route(request, url, env, ctx) {
  // 外部调用：浏览器跨域预检
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'access-control-allow-origin': '*',
        'access-control-allow-methods': 'GET, HEAD, OPTIONS',
        'access-control-allow-headers': '*',
        'access-control-max-age': '86400',
      },
    });
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return html('405 Method Not Allowed', 405);
  }
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const xctx = { env, waitUntil: ctx && ctx.waitUntil, fetchImpl: env.FETCH_IMPL, colo: request.cf && request.cf.colo };

  if (path === '/favicon.ico') return favicon();
  if (path === '/robots.txt') {
    return new Response('User-agent: *\nDisallow: /\n', {
      headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=86400' },
    });
  }

  if (path === '/health') {
    return json({ ok: true, service: 'x-proxy', ts: new Date().toISOString() });
  }

  if (path === '/') {
    return cachedHtml(request, ctx, () => renderHomePage(), HTML_CACHE_SECONDS);
  }

  if (path === '/docs' || path === '/api/docs') {
    const searchEnabled = Boolean(env && (env.X_COOKIE || env.X_AUTH_TOKEN));
    return cachedHtml(request, ctx, () => renderDocsPage({ origin: url.origin, searchEnabled }), 300);
  }

  if (path.startsWith('/media/')) {
    return proxyMedia(request, url, env, ctx);
  }

  // /api/*
  if (path.startsWith('/api/')) {
    return api(request, url, path, xctx);
  }

  // /status?url=<带链接或纯 ID>：首页表单的降级路径（无 JS 也能用）
  if (path === '/status') {
    const raw = url.searchParams.get('url') || url.searchParams.get('u') || '';
    const hit = raw.match(/status(?:es)?\/(\d{5,})/) || raw.match(/(?:^|\D)(\d{15,25})(?:\D|$)/);
    if (hit) {
      // 不用 Response.redirect：它返回的头部是只读的，外层补 x-proxy-ms 会抛 TypeError
      return new Response(null, {
        status: 302,
        headers: { location: new URL('/status/' + hit[1], url).toString() },
      });
    }
    return html(
      renderErrorPage(400, '没识别到帖子 ID', '<p>示例：<code>https://x.com/user/status/2124455279358247136</code> 或纯数字 ID。</p>'),
      400,
    );
  }

  // /status/:id
  let m = path.match(/^\/status\/(\d+)$/);
  if (m) return statusPage(request, m[1], null, xctx, ctx);

  // /<user>/status/:id
  m = path.match(/^\/([A-Za-z0-9_]{1,15})\/status\/(\d+)$/);
  if (m) return statusPage(request, m[2], m[1], xctx, ctx);

  // /search
  if (path === '/search') {
    // 把「粘贴了帖子链接/纯 ID」直接当打开帖子处理，而不是去搜这串字符
    const q = (url.searchParams.get('q') || '').trim();
    const hit = q.match(/status(?:es)?\/(\d{5,})/) || (/^\d{15,25}$/.test(q) ? [null, q] : null);
    if (hit) {
      return new Response(null, {
        status: 302,
        headers: { location: new URL('/status/' + hit[1], url).toString() },
      });
    }
    return searchPage(request, url, xctx, ctx);
  }

  // /u/:name 或 /:name
  m = path.match(/^\/u\/([A-Za-z0-9_]{1,15})$/);
  if (m) return userPage(request, m[1], xctx, ctx);
  m = path.match(/^\/([A-Za-z0-9_]{1,15})$/);
  if (m && !RESERVED.has(m[1].toLowerCase())) return userPage(request, m[1], xctx, ctx);

  return html(renderErrorPage(404, '页面不存在', '<p><a href="/">回到首页</a></p>'), 404);
}

const RESERVED = new Set(['favicon.ico', 'robots.txt', 'status', 'search', 'media', 'api', 'health', 'u', 'docs']);

/* ------------------------------------------------------------------ *
 * 页面
 * ------------------------------------------------------------------ */

async function statusPage(request, id, screenName, xctx, ctx) {
  const cached = await readCache(request, ctx);
  if (cached) return cached;
  const reqUrl = new URL(request.url);
  const repliesCursor = reqUrl.searchParams.get('r') || null;
  let page;
  if (repliesCursor) {
    // 翻回复：复用帖子数据，只替换回复页
    const base = await getTweet(xctx, id, { screenName, replies: false });
    const { fetchTweetReplies } = await import('./xgraphql.js');
    const more = await fetchTweetReplies(xctx, id, repliesCursor);
    page = { tweet: base.tweet, replies: more.replies, repliesCursor: more.cursor, from: '/status/' + id };
  } else {
    page = await getTweet(xctx, id, { screenName });
    page.from = reqUrl.searchParams.get('from') || '';
  }
  const response = html(renderStatusPage(page), 200, HTML_CACHE_SECONDS);
  writeCache(request, ctx, response.clone(), HTML_CACHE_SECONDS);
  return response;
}

async function userPage(request, screenName, xctx, ctx) {
  const cached = await readCache(request, ctx);
  if (cached) return cached;
  const cursor = new URL(request.url).searchParams.get('cursor') || null;
  const page = await getUser(xctx, screenName, { cursor });
  page.from = new URL(request.url).pathname + new URL(request.url).search;
  const response = html(renderUserPage(page), 200, cursor ? 30 : HTML_CACHE_SECONDS);
  writeCache(request, ctx, response.clone(), cursor ? 30 : HTML_CACHE_SECONDS);
  return response;
}

async function searchPage(request, url, xctx, ctx) {
  const q = (url.searchParams.get('q') || '').trim();
  if (!q) {
    return html(renderSearchPage({ query: '', product: 'Latest', tweets: [], cursor: null }), 200);
  }
  const cached = await readCache(request, ctx);
  if (cached) return cached;
  const product = url.searchParams.get('f') === 'top' ? 'Top' : 'Latest';
  const cursor = url.searchParams.get('cursor') || null;
  const pagesParam = Math.min(5, Math.max(1, Number(url.searchParams.get('pages') || 2) || 2));
  let page;
  try {
    page = await search(xctx, q, { product, cursor, pages: pagesParam });
  } catch (err) {
    if (err.code === 'search_requires_auth') {
      return html(
        renderSearchPage({
          query: q,
          product,
          tweets: [],
          cursor: null,
          noticeTone: 'warning',
          notice: {
            html:
              '<p>X 对未登录用户关闭了搜索接口（GraphQL <code>SearchTimeline</code> 返回 404）。' +
              '在 Worker 上配置登录 Cookie 后即可搜索：</p>' +
              '<p><code>wrangler secret put X_AUTH_TOKEN</code><br><code>wrangler secret put X_CT0</code></p>' +
              '<p>登录 x.com 后在浏览器 Cookie 里复制这两项。帖子、用户主页和图片无需 Cookie。</p>',
          },
        }),
        200,
      );
    }
    throw err;
  }
  page.from = url.pathname + url.search;
  const response = html(renderSearchPage(page), 200, page.tweets && page.tweets.length ? Math.min(HTML_CACHE_SECONDS, 60) : 0);
  if (page.tweets && page.tweets.length) {
    writeCache(request, ctx, response.clone(), Math.min(HTML_CACHE_SECONDS, 60));
  }
  return response;
}

/* ------------------------------------------------------------------ *
 * API
 * ------------------------------------------------------------------ */

async function api(request, url, path, xctx) {
  const m = path.match(/^\/api\/tweet\/(\d+)$/);
  if (m) return json(await getTweet(xctx, m[1]));

  // 帖子回复翻页：/api/tweet/:id?cursor=...
  const mr = path.match(/^\/api\/tweet\/(\d+)\/replies$/);
  if (mr) {
    const cursor = url.searchParams.get('cursor') || null;
    const { fetchTweetReplies } = await import('./xgraphql.js');
    const page = await fetchTweetReplies(xctx, mr[1], cursor);
    return json({ replies: page.replies, cursor: page.cursor });
  }

  const mu = path.match(/^\/api\/user\/([A-Za-z0-9_]{1,15})$/);
  if (mu) return json(await getUser(xctx, mu[1]));

  if (path === '/api/diag/search') {
    // 诊断端点：需要 env.DIAG_KEY，未配置时视为不存在
    const key = xctx.env && xctx.env.DIAG_KEY;
    if (!key || url.searchParams.get('key') !== key) return json({ error: 'not found' }, 404);
    const q = (url.searchParams.get('q') || '原神').trim();
    const { diagSearch } = await import('./xgraphql.js');
    return json(await diagSearch(xctx, q));
  }

  if (path === '/api/search') {
    const q = (url.searchParams.get('q') || '').trim();
    if (!q) return json({ error: 'missing q' }, 400);
    const product = url.searchParams.get('f') === 'top' ? 'Top' : 'Latest';
    const pages = Math.min(5, Math.max(1, Number(url.searchParams.get('pages') || 1) || 1));
    return json(await search(xctx, q, { product, cursor: url.searchParams.get('cursor'), pages }));
  }

  return json({ error: 'not found' }, 404);
}

/* ------------------------------------------------------------------ *
 * 媒体代理
 * ------------------------------------------------------------------ */

async function proxyMedia(request, url, env, ctx) {
  const rest = url.pathname.slice('/media/'.length);
  const slash = rest.indexOf('/');
  if (slash <= 0) return new Response('bad media url', { status: 400 });
  const host = rest.slice(0, slash);
  const pathPart = rest.slice(slash);
  if (!isAllowedMediaHost(host)) return new Response('host not allowed', { status: 403 });

  const target = 'https://' + host + pathPart + url.search;
  const cacheKey = new Request(target, { method: 'GET' });
  const cache = caches.default;

  // 透传 Range：video.twimg.com 支持 206，缺了它视频无法拖动进度条。
  // 注意 Cache API 不区分 Range，命中缓存会把整段响应喂给分片请求 —— 有 Range 时跳过缓存。
  const range = request.headers.get('range');
  if (!range) {
    const hit = await cache.match(cacheKey);
    if (hit) {
      const headers = new Headers(hit.headers);
      headers.set('x-proxy-cache', 'HIT');
      return new Response(hit.body, { status: hit.status, statusText: hit.statusText, headers });
    }
  }
  const upstream = await fetchUpstream({ env }, target, {
    headers: {
      referer: 'https://x.com/',
      'user-agent': UA_SAFE,
      accept: 'image/avif,image/webp,image/*,video/*,*/*',
      ...(range ? { range } : {}),
    },
    redirect: 'follow',
    timeoutMs: 20000,
  });
  if (!upstream.ok && upstream.status !== 206) {
    return new Response('upstream ' + upstream.status, { status: upstream.status });
  }
  const headers = new Headers();
  for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'etag', 'last-modified']) {
    const v = upstream.headers.get(h);
    if (v) headers.set(h, v);
  }
  if (!headers.has('accept-ranges')) headers.set('accept-ranges', 'bytes');
  headers.set('cache-control', range ? 'no-store' : 'public, max-age=' + MEDIA_CACHE_SECONDS + ', immutable');
  headers.set('access-control-allow-origin', '*');

  const response = new Response(upstream.body, { status: upstream.status, headers });
  // 只缓存完整的成功响应（图片/短视频）；分片响应与 >20MB 的直传不缓存
  const size = Number(headers.get('content-length') || 0);
  if (!range && upstream.status === 200 && size > 0 && size < 20 * 1024 * 1024) {
    ctx.waitUntil(cache.put(cacheKey, response.clone()).catch(() => {}));
  }
  return response;
}

const UA_SAFE =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36';

/* ------------------------------------------------------------------ *
 * 工具
 * ------------------------------------------------------------------ */

function favicon() {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">' +
    '<rect width="32" height="32" rx="8" fill="#0f1419"/>' +
    '<path fill="#1d9bf0" d="M23.5 7h-3.2l-4.1 4.7L12.6 7H6.5l5.6 8.1L6 25h3.2l4.4-5.1L17.4 25h6.1l-5.9-8.5L23.5 7z"/>' +
    '</svg>';
  return new Response(svg, {
    headers: { 'content-type': 'image/svg+xml', 'cache-control': 'public, max-age=604800' },
  });
}

function html(body, status = 200, cacheSeconds = 0) {
  const headers = new Headers({ 'content-type': 'text/html; charset=utf-8' });
  if (cacheSeconds > 0) {
    headers.set('cache-control', 'public, max-age=' + cacheSeconds + ', s-maxage=' + cacheSeconds);
  } else {
    headers.set('cache-control', 'no-store');
  }
  return new Response(body, { status, headers });
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': status === 200 ? 'public, max-age=60' : 'no-store',
      'access-control-allow-origin': '*',
    },
  });
}

function handleError(err, ctx) {
  if (err instanceof XError) {
    const body = renderErrorPage(err.status, err.message, '<p><a href="/">回到首页</a></p>');
    return html(body, err.status);
  }
  const message = err && err.message ? err.message : String(err);
  const body = renderErrorPage(500, '内部错误：' + message, '<p><a href="/">回到首页</a></p>');
  return html(body, 500);
}

async function cachedHtml(request, ctx, render, seconds) {
  const hit = await readCache(request, ctx);
  if (hit) return hit;
  const response = html(render(), 200, seconds);
  writeCache(request, ctx, response.clone(), seconds);
  return response;
}

async function readCache(request, ctx) {
  try {
    const hit = await caches.default.match(request);
    // 注意：Cache API 返回的 Response 头部是只读的，必须重建一个可写的 Response，
    // 否则外层 set('x-proxy-ms', ...) 会抛 TypeError（线上表现为 error code: 1101）
    if (hit) {
      const headers = new Headers(hit.headers);
      headers.set('x-proxy-cache', 'HIT');
      return new Response(hit.body, { status: hit.status, statusText: hit.statusText, headers });
    }
  } catch {}
  return null;
}

function writeCache(request, ctx, response, seconds) {
  if (!ctx || !ctx.waitUntil) return;
  try {
    const copy = new Response(response.body, response);
    copy.headers.set('cache-control', 'public, max-age=' + seconds);
    ctx.waitUntil(caches.default.put(request, copy).catch(() => {}));
  } catch {}
}

export { proxyMediaUrl };
