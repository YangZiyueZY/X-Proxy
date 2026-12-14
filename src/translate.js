/**
 * 帖子翻译
 *
 * 主通道：X 原生 Grok 翻译（REST）
 *   POST https://api.x.com/2/grok/translation.json
 *   body { content_type: "POST", id: <tweetId>, dst_lang: "zh-CN" | "zh-TW" | "en" | "ja" | "ko" }
 *   响应为 NDJSON 流（每行一个 JSON），把每行 result.text 按顺序拼接。
 *   需要登录 Cookie（auth_token + ct0）；guest 返回 401；限流 429。
 *
 * 兜底（可选，env.TRANSLATE_FALLBACK === "google" 时才启用）：
 *   https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto&tl=...&q=<text>
 *   返回 [[译文, 源语言]]。默认关闭：用户要求原生失败时直接提示并显示原文。
 */

import { fetchUpstream, UA } from './xclient.js';

export const TR_TARGETS = ['zh', 'zh-TW', 'en', 'ja', 'ko'];
const TARGET_TO_X = { zh: 'zh-CN', 'zh-TW': 'zh-TW', en: 'en', ja: 'ja', ko: 'ko' };
const TARGET_TO_G = { zh: 'zh-CN', 'zh-TW': 'zh-TW', en: 'en', ja: 'ja', ko: 'ko' };
const MAX_TEXT = 3000;
const CACHE_SECONDS = 86400;

export function normalizeTarget(value) {
  const s = String(value || '').trim();
  if (TR_TARGETS.includes(s)) return s;
  const low = s.toLowerCase();
  if (low === 'zh-tw' || low === 'zh-hant' || low === 'zh_hant') return 'zh-TW';
  if (low === 'zh-cn' || low === 'zh-hans' || low === 'zh' || low === 'zh_cn') return 'zh';
  if (low === 'en' || low === 'ja' || low === 'ko') return low;
  return 'zh';
}

/** 归一化帖子语言，用于判断「是否已经是目标语言」 */
export function langBase(lang) {
  const s = String(lang || '').trim().toLowerCase();
  if (!s || s === 'und' || s === 'zxx' || s === 'qme' || s === 'qht' || s === 'qst') return '';
  if (s === 'zh-tw' || s === 'zh-hant' || s === 'zh_hant') return 'zh-TW';
  if (s === 'zh-cn' || s === 'zh-hans' || s === 'zh') return 'zh';
  return s.split(/[-_]/)[0];
}

/* ------------------------------------------------------------------ *
 * X 原生翻译
 * ------------------------------------------------------------------ */

function parseNdjson(raw) {
  const parts = [];
  let errorMessage = '';
  let errorCode = null;
  for (const line of String(raw || '').split(/\r?\n/)) {
    const s = line.trim();
    if (!s) continue;
    let obj;
    try {
      obj = JSON.parse(s);
    } catch {
      continue;
    }
    if (obj && obj.error) {
      errorMessage = obj.error.message || errorMessage;
      errorCode = obj.error.code ?? errorCode;
      continue;
    }
    if (obj && Array.isArray(obj.errors) && obj.errors.length) {
      errorMessage = obj.errors[0].message || errorMessage;
      continue;
    }
    const text = obj && obj.result && typeof obj.result.text === 'string' ? obj.result.text : '';
    if (text) parts.push(text);
  }
  return { text: parts.join(''), errorMessage, errorCode };
}

async function translateViaX(ctx, { id, to }) {
  const env = (ctx && ctx.env) || {};
  if (!(env.X_COOKIE || (env.X_AUTH_TOKEN && env.X_CT0))) {
    return { ok: false, reason: 'unavailable', message: '未配置登录 Cookie，X 原生翻译不可用' };
  }
  const { authHeaders } = await import('./xgraphql.js');
  const headers = await authHeaders(ctx);
  headers['content-type'] = 'application/json';
  headers.accept = '*/*';

  let res;
  try {
    res = await fetchUpstream(ctx, 'https://api.x.com/2/grok/translation.json', {
      method: 'POST',
      headers,
      body: JSON.stringify({ content_type: 'POST', id: String(id), dst_lang: TARGET_TO_X[to] || 'zh-CN' }),
      timeoutMs: 12000,
    });
  } catch (err) {
    return { ok: false, reason: 'unavailable', message: 'X 原生翻译请求失败：' + (err && err.message ? err.message : err) };
  }

  if (res.status === 429) return { ok: false, reason: 'rate_limited', message: 'X 原生翻译限流（429）' };
  if (res.status === 401 || res.status === 403) {
    return { ok: false, reason: 'unavailable', message: 'X 原生翻译不可用（登录态无效或已过期）' };
  }
  const raw = await res.text().catch(() => '');
  if (!res.ok) {
    return { ok: false, reason: 'unavailable', message: 'X 原生翻译返回 ' + res.status };
  }

  const parsed = parseNdjson(raw);
  if (parsed.text) {
    return { ok: true, text: parsed.text, provider: 'x' };
  }
  if (parsed.errorCode === 10 || /language/i.test(parsed.errorMessage || '')) {
    return { ok: false, reason: 'unsupported', message: parsed.errorMessage || '不支持的目标语言' };
  }
  if (res.status === 500 && /Internal error/i.test(raw)) {
    return { ok: false, reason: 'not_found', message: '帖子不存在或不可翻译（X 返回 131）' };
  }
  return { ok: false, reason: 'unavailable', message: parsed.errorMessage || 'X 原生翻译没有返回译文' };
}

/* ------------------------------------------------------------------ *
 * Google 兜底（可选）
 * ------------------------------------------------------------------ */

async function googleAttempt(ctx, url, init) {
  let res;
  try {
    res = await fetchUpstream(ctx, url, {
      headers: { 'user-agent': UA, accept: '*/*', ...(init && init.headers ? init.headers : {}) },
      method: (init && init.method) || 'GET',
      body: init && init.body,
      timeoutMs: 12000,
    });
  } catch (err) {
    return { ok: false, reason: 'unavailable', message: 'Google 翻译请求失败' };
  }
  if (res.status === 429) return { ok: false, reason: 'rate_limited', message: 'Google 翻译限流（429）' };
  if (!res.ok) return { ok: false, reason: 'unavailable', message: 'Google 翻译返回 ' + res.status };
  let data;
  try {
    data = await res.json();
  } catch {
    return { ok: false, reason: 'unavailable', message: 'Google 翻译响应异常' };
  }
  let out = null;
  let sourceLang = '';
  if (Array.isArray(data) && Array.isArray(data[0])) {
    out = data[0][0];
    sourceLang = data[0][1] || '';
  } else if (Array.isArray(data) && typeof data[0] === 'string') {
    out = data[0];
    sourceLang = data[1] || '';
  }
  if (!out || typeof out !== 'string') return { ok: false, reason: 'unavailable', message: 'Google 翻译结果为空' };
  return { ok: true, text: out, sourceLang, provider: 'google' };
}

async function translateViaGoogle(ctx, { text, to }) {
  const q = String(text || '').trim();
  if (!q) return { ok: false, reason: 'invalid', message: '缺少待翻译文本' };
  const tl = encodeURIComponent(TARGET_TO_G[to] || 'zh-CN');
  // 端点 1：translate.googleapis.com（支持多 q，长文用 POST 表单）
  let first;
  if (q.length > 400) {
    first = await googleAttempt(ctx, 'https://translate.googleapis.com/translate_a/t?client=gtx&sl=auto&tl=' + tl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body: 'q=' + encodeURIComponent(q),
    });
  } else {
    first = await googleAttempt(ctx, 'https://translate.googleapis.com/translate_a/t?client=gtx&sl=auto&tl=' + tl + '&q=' + encodeURIComponent(q));
  }
  if (first.ok) return first;
  // 端点 2：clients5 备用域名
  const second = await googleAttempt(ctx, 'https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto&tl=' + tl + '&q=' + encodeURIComponent(q));
  return second.ok ? second : first;
}

/* ------------------------------------------------------------------ *
 * 缓存 + 对外入口
 * ------------------------------------------------------------------ */

async function shortHash(input) {
  try {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
    return [...new Uint8Array(buf)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    // 极简兜底（不含加密强度要求，仅作缓存 key）
    let h = 0;
    for (let i = 0; i < input.length; i++) h = (h * 31 + input.charCodeAt(i)) | 0;
    return (h >>> 0).toString(16);
  }
}

function cacheEnabled() {
  return typeof caches !== 'undefined' && caches && caches.default;
}

async function readTranslationCache(key) {
  if (!cacheEnabled()) return null;
  try {
    const hit = await caches.default.match(key);
    if (!hit) return null;
    const data = await hit.json();
    return data && typeof data === 'object' ? data : null;
  } catch {
    return null;
  }
}

function writeTranslationCache(ctx, key, result) {
  if (!cacheEnabled() || !ctx || !ctx.waitUntil) return;
  try {
    const response = new Response(JSON.stringify(result), {
      status: 200,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=' + CACHE_SECONDS },
    });
    ctx.waitUntil(caches.default.put(key, response).catch(() => {}));
  } catch {}
}

/**
 * 翻译一条帖子正文。
 * @param {{env: object, waitUntil?: Function, fetchImpl?: Function}} ctx
 * @param {{id: string, text?: string, to: string, lang?: string}} params
 * @returns {Promise<{ok: boolean, text?: string, sourceLang?: string, provider?: string, reason?: string, message?: string}>}
 */
export async function translateTweet(ctx, params) {
  const id = String((params && params.id) || '').trim();
  const to = normalizeTarget(params && params.to);
  const text = String((params && params.text) || '');
  const tweetLang = String((params && params.lang) || '');

  if (!/^\d{5,25}$/.test(id)) return { ok: false, reason: 'invalid', message: '缺少合法的帖子 ID' };
  if (text.length > MAX_TEXT) return { ok: false, reason: 'too_long', message: '正文过长，不支持翻译' };

  const hash = await shortHash(id + '|' + to + '|' + text.slice(0, 300));
  const cacheKeyUrl = 'https://x-proxy.internal/__translate?to=' + encodeURIComponent(to) + '&k=' + hash;
  let key = null;
  if (cacheEnabled()) {
    try {
      key = new Request(cacheKeyUrl, { method: 'GET' });
    } catch {
      key = null;
    }
  }
  if (key) {
    const cached = await readTranslationCache(key);
    if (cached && cached.ok) return cached;
  }

  const failures = [];
  const native = await translateViaX(ctx, { id, to });
  if (native.ok) {
    const result = { ok: true, text: native.text, sourceLang: tweetLang, provider: 'x', to };
    if (key) writeTranslationCache(ctx, key, result);
    return result;
  }
  failures.push(native.message || native.reason);

  const env = (ctx && ctx.env) || {};
  if (env.TRANSLATE_FALLBACK === 'google') {
    const g = await translateViaGoogle(ctx, { text, to });
    if (g.ok) {
      const result = {
        ok: true,
        text: g.text,
        sourceLang: g.sourceLang || tweetLang,
        provider: 'google',
        to,
      };
      if (key) writeTranslationCache(ctx, key, result);
      return result;
    }
    failures.push(g.message || g.reason);
  }

  return {
    ok: false,
    reason: native.reason || 'unavailable',
    message: failures.filter(Boolean).join('；') || '翻译暂不可用',
    to,
  };
}
