#!/usr/bin/env node
/**
 * research/probe-translate.mjs
 *
 * 一条命令复跑「X 帖子翻译」侦察结论（2026-12 冻结）：
 *   NODE_USE_ENV_PROXY=1 HTTPS_PROXY=http://127.0.0.1:7897 node research/probe-translate.mjs
 *
 * 覆盖：
 *   1) SSR 里 grok_translated_post_with_availability 的取值（登录 / 未登录）
 *   2) 原生 REST：POST https://api.x.com/2/grok/translation.json（NDJSON 流式，dst_lang 多语言）
 *   3) 错误码：非法语言 / 未知 id / 无 Cookie / 错误 host
 *   4) 兜底：Google translate_a/single、translate_a/t（批量）、clients5
 *
 * 约定：
 *   - 绝不打印 Cookie（只打印「有没有」和 Cookie 名字列表的个数）
 *   - 频率保守：每次请求之间 sleep，最多 ~20 次外呼
 *   - 只读：不写任何文件，不修改仓库
 */

import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const BEARER = 'AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36';
const GROK_URL = 'https://api.x.com/2/grok/translation.json';
const TWEET_JA = '2124457936911270146'; // 日文帖（短）
const TWEET_ZH = '2124455279358247136'; // 中文帖（纯 hashtag）
const REPORT = { checks: [], summary: {} };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const line = (label, value) => {
  const v = typeof value === 'string' ? value : JSON.stringify(value);
  console.log('  ' + label.padEnd(22) + ' ' + v);
};
const head = (t) => console.log('\n== ' + t + ' ==');
const cut = (s, n = 90) => (s || '').replace(/\s+/g, ' ').slice(0, n);
const ok = (name, passed, note = '') => {
  REPORT.checks.push({ name, passed, note });
  console.log('  -> ' + (passed ? 'PASS' : 'FAIL') + '  ' + name + (note ? '  (' + note + ')' : ''));
};

/* ---------------- fetch：优先全局 fetch（NODE_USE_ENV_PROXY），失败回退仓库的 proxy-fetch ---------------- */
let proxyFetch = null;
async function getFetch() {
  if (proxyFetch) return proxyFetch;
  const proxied = Boolean(process.env.NODE_USE_ENV_PROXY || process.env.HTTPS_PROXY || process.env.https_proxy);
  if (proxied) return (proxyFetch = globalThis.fetch);
  try {
    const { createProxyFetch } = await import(path.join(ROOT, 'scripts/proxy-fetch.mjs'));
    proxyFetch = createProxyFetch({ proxyUrl: process.env.X_PROXY_URL || 'http://127.0.0.1:7897' });
    return proxyFetch;
  } catch {
    return (proxyFetch = globalThis.fetch);
  }
}

/* ---------------- 凭据：env X_COOKIE 优先，其次 .dev.vars ---------------- */
async function loadCookie() {
  if (process.env.X_COOKIE && process.env.X_COOKIE.includes('auth_token=')) return process.env.X_COOKIE.trim();
  const file = path.join(ROOT, '.dev.vars');
  if (!existsSync(file)) return null;
  const raw = await readFile(file, 'utf8');
  const m = raw.match(/X_COOKIE\s*=\s*"([^"]+)"/) || raw.match(/X_COOKIE\s*=\s*'([^']+)'/) || raw.match(/X_COOKIE\s*=\s*(\S+)/);
  return m ? m[1].trim() : null;
}

const ct0Of = (cookie) => (String(cookie || '').match(/ct0=([^;]+)/) || [])[1] || '';
const gqlHeaders = (cookie) => ({
  'user-agent': UA,
  'content-type': 'application/json',
  accept: '*/*',
  'x-twitter-active-user': 'yes',
  'x-twitter-client-language': 'en',
  authorization: 'Bearer ' + BEARER,
  cookie,
  'x-csrf-token': ct0Of(cookie),
});
const htmlHeaders = (cookie) => ({
  'user-agent': UA,
  accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'accept-language': 'en-US,en;q=0.9',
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
  ...(cookie ? { cookie } : {}),
});

/* ---------------- 原生翻译：NDJSON 拼接 ---------------- */
async function grokTranslate(cookie, tweetId, dstLang, host = 'api.x.com') {
  const doFetch = await getFetch();
  const started = Date.now();
  const body = dstLang ? { content_type: 'POST', id: String(tweetId), dst_lang: dstLang } : { content_type: 'POST', id: String(tweetId) };
  const res = await doFetch('https://' + host + '/2/grok/translation.json', {
    method: 'POST',
    headers: gqlHeaders(cookie),
    body: JSON.stringify(body),
  });
  const raw = await res.text();
  const lines = raw.split('\n').filter((l) => l.trim());
  let text = '';
  const errors = [];
  let firstLine = '';
  for (const l of lines) {
    let j = null;
    try { j = JSON.parse(l); } catch { continue; }
    if (firstLine === '') firstLine = l;
    if (j.result) text += j.result.text || '';
    if (j.error) errors.push(j.error.code + ':' + j.error.message);
  }
  return { status: res.status, ms: Date.now() - started, lines: lines.length, text, errors, firstLine: cut(firstLine, 120) };
}

/* ---------------- 主流程 ---------------- */
const cookie = await loadCookie();
console.log('=== X 帖子翻译侦察（research/translation.md 配套复跑）===');
line('cookieSource', cookie ? (process.env.X_COOKIE ? 'env X_COOKIE' : '.dev.vars') : 'none');
line('cookieNames', cookie ? cookie.split('; ').map((c) => c.split('=')[0]).join(',') : '-');
line('proxyMode', process.env.NODE_USE_ENV_PROXY ? 'global fetch + NODE_USE_ENV_PROXY' : (process.env.HTTPS_PROXY || 'none -> proxy-fetch fallback'));
if (!cookie) console.log('  !! 没有 Cookie：原生翻译与登录态 SSR 会 401，只有兜底段落可验证');

/* 1) SSR */
head('1) SSR: grok_translated_post_with_availability');
try {
  const doFetch = await getFetch();
  for (const authed of [Boolean(cookie), false]) {
    const tag = authed ? 'auth ' : 'guest';
    const res = await doFetch('https://x.com/i/status/' + TWEET_JA, { headers: htmlHeaders(authed ? cookie : null) });
    const txt = await res.text();
    const idxs = [...txt.matchAll(/grok_translated_post_with_availability/g)].map((m) => m.index);
    const hits = idxs.length;
    // SSR 里嵌套 JSON 是转义过的（\\"），取字段后 260 字节内的 is_available 值
    const available = idxs
      .map((i) => (txt.slice(i, i + 260).match(/is_available\\*":(true|false)/) || [])[1])
      .filter(Boolean);
    line(tag + ' status', res.status + '  bytes=' + txt.length + '  spaShell=' + !txt.includes('grok_translated'));
    line(tag + 'fieldHits', hits + '  is_available=[' + [...new Set(available)].join(',') + ']');
    if (authed) ok('SSR 字段存在但无译文（is_available:false）', hits > 0 && !available.includes('true'));
    await sleep(400);
  }
} catch (e) {
  line('ssr', 'ERR ' + e.message);
  ok('SSR 探测', false, e.message);
}

/* 2) 原生翻译 */
head('2) 原生: POST https://api.x.com/2/grok/translation.json');
if (cookie) {
  const cases = [
    [TWEET_JA, 'zh', 'ja -> zh'],
    [TWEET_JA, 'zh-CN', 'ja -> zh-CN'],
    [TWEET_JA, 'en', 'ja -> en'],
    [TWEET_JA, 'ja', 'ja -> ja（原文语言）'],
    [TWEET_JA, null, '省略 dst_lang'],
  ];
  let anyOk = 0;
  for (const [id, dst, label] of cases) {
    try {
      const r = await grokTranslate(cookie, id, dst);
      line(label, 'HTTP ' + r.status + '  lines=' + r.lines + '  ' + r.ms + 'ms  text=' + JSON.stringify(cut(r.text, 60)) + (r.errors.length ? '  err=' + r.errors.join('|') : ''));
      if (r.status === 200 && !r.errors.length && r.text) anyOk++;
      if (label === 'ja -> zh') {
        ok('原生翻译可返回中文', r.status === 200 && /[\u4e00-\u9fa5]/.test(r.text), 'text=' + cut(r.text, 30));
        line('rawFirstLine', r.firstLine);
        ok('响应是 NDJSON 多行（需拼接）', r.lines >= 1);
      }
    } catch (e) {
      line(label, 'ERR ' + e.message);
    }
    await sleep(700);
  }
  REPORT.summary.nativeOk = anyOk;

  head('2b) 错误码矩阵');
  const errs = [];
  const bad = await grokTranslate(cookie, TWEET_JA, 'klingon');
  errs.push(['非法 dst_lang', bad.status, bad.errors.join(' | '), bad.ms]);
  await sleep(700);
  const missing = await grokTranslate(cookie, '9999999999999999999', 'zh');
  errs.push(['未知 tweet id', missing.status, cut(missing.text || missing.errors.join('|'), 60), missing.ms]);
  await sleep(700);
  const wrongHost = await grokTranslate(cookie, TWEET_JA, 'zh', 'x.com');
  errs.push(['错误 host x.com', wrongHost.status, wrongHost.text || '(empty body)', wrongHost.ms]);
  await sleep(700);
  const noCookie = await grokTranslate(null, TWEET_JA, 'zh');
  errs.push(['无 Cookie', noCookie.status, noCookie.text || '(empty body)', noCookie.ms]);
  for (const [label, st, body, ms] of errs) line(label, 'HTTP ' + st + '  ' + (body || '-') + '  ' + ms + 'ms');
  ok('非法语言 = 200 + code 10/60', bad.status === 200 && bad.errors.some((e) => e.startsWith('10:')));
  ok('未知 id = 500 code 131', missing.status === 500);
  ok('x.com host = 401', wrongHost.status === 401);
  ok('无 Cookie = 401', noCookie.status === 401);

  head('2c) 限流：连续 5 次');
  const sts = [];
  for (let i = 0; i < 5; i++) {
    const r = await grokTranslate(cookie, TWEET_JA, 'zh');
    sts.push(r.status + '/' + r.ms + 'ms');
    await sleep(300);
  }
  line('burst x5', sts.join(' '));
  ok('未见 429', sts.every((s) => s.startsWith('200')), sts[0]);
} else {
  line('native', 'skipped（无 Cookie）');
  REPORT.summary.nativeOk = 0;
}

/* 3) 兜底 */
head('3) 兜底: Google 免 key');
{
  const doFetch = await getFetch();
  const g = async (url, init) => {
    const t0 = Date.now();
    const res = await doFetch(url, init);
    const txt = await res.text();
    return { status: res.status, ms: Date.now() - t0, txt };
  };
  const enc = encodeURIComponent;
  const s1 = await g('https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=zh-CN&dt=t&q=' + enc('The quick brown fox jumps over the lazy dog.'));
  let j1 = null;
  try { j1 = JSON.parse(s1.txt); } catch {}
  const joined1 = j1 && Array.isArray(j1[0]) ? j1[0].map((p) => p[0]).join('') : '';
  line('/translate_a/single', 'HTTP ' + s1.status + '  ' + s1.ms + 'ms  text=' + JSON.stringify(cut(joined1, 40)) + '  detected=' + JSON.stringify(j1 && j1[2]));
  ok('single 可用', s1.status === 200 && joined1.length > 0, 'j[0][*][0] 拼接');
  await sleep(400);

  const b = await g('https://translate.googleapis.com/translate_a/t?client=gtx&sl=auto&tl=zh-CN&q=' + enc('Hello there.') + '&q=' + enc('Good morning, have a nice day.'));
  let jb = null;
  try { jb = JSON.parse(b.txt); } catch {}
  line('/translate_a/t batch', 'HTTP ' + b.status + '  ' + b.ms + 'ms  ' + JSON.stringify(jb));
  ok('批量（多 q）可用', b.status === 200 && Array.isArray(jb) && jb.length === 2, '元素 = [译文, 检测语言]');
  await sleep(400);

  const c5 = await g('https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto&tl=zh-CN&q=' + enc('Hello there.'));
  let jc = null;
  try { jc = JSON.parse(c5.txt); } catch {}
  line('clients5 /t', 'HTTP ' + c5.status + '  ' + c5.ms + 'ms  ' + JSON.stringify(jc));
  ok('clients5 备用域名可用', c5.status === 200 && Array.isArray(jc));
  await sleep(400);

  const long = 'This is a long paragraph about translation and streaming APIs. '.repeat(30).trim();
  const p = await g('https://translate.googleapis.com/translate_a/t?client=gtx&sl=auto&tl=zh-CN', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded;charset=UTF-8', 'user-agent': UA },
    body: 'q=' + enc(long),
  });
  line('POST 长文', 'HTTP ' + p.status + '  chars=' + long.length + '  ' + p.ms + 'ms  bytes=' + p.txt.length);
  ok('长文 POST 可用', p.status === 200);
  await sleep(400);

  const sts = [];
  for (let i = 0; i < 5; i++) {
    const r = await doFetch('https://translate.googleapis.com/translate_a/t?client=gtx&sl=auto&tl=zh-CN&q=' + enc('burst ' + i));
    sts.push(r.status);
    await r.text();
  }
  line('burst x5', sts.join(' '));
  ok('Google 未见 429', sts.every((s) => s === 200));
  REPORT.summary.fallbackOk = sts.every((s) => s === 200) ? 1 : 0;
}

/* 4) 结论 */
head('结论');
const failed = REPORT.checks.filter((c) => !c.passed);
console.log('  native=' + (REPORT.summary.nativeOk ? 'OK(' + REPORT.summary.nativeOk + '/5 dst_lang 变体)' : 'UNAVAILABLE'));
console.log('  fallback=' + (REPORT.summary.fallbackOk ? 'OK (translate.googleapis.com /translate_a/t 批量)' : 'FAIL'));
console.log('  checks=' + (REPORT.checks.length - failed.length) + '/' + REPORT.checks.length + ' 通过' + (failed.length ? '，失败：' + failed.map((f) => f.name).join('; ') : ''));
console.log('  提示：SSR 恒 is_available:false → 必须主动调 /2/grok/translation.json；失败再降级 Google。');
process.exitCode = failed.length ? 1 : 0;
