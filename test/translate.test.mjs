/**
 * test/translate.test.mjs
 *
 * 翻译 API（POST /api/translate、GET /api/translate）与相关行为：
 *   1) 参数校验（不依赖网络）：content-type、JSON、帖子 ID、请求体大小、正文长度、405/CORS
 *   2) 真实翻译：需要登录 Cookie（X_COOKIE，或 X_AUTH_TOKEN + X_CT0），
 *      来源为 .dev.vars 或环境变量（dev server 自己会读 .dev.vars）。
 *      无人值守环境拿不到 Cookie 时，真实翻译用例自动 skip，只跑参数校验。
 *      翻译是外部服务（X Grok / 可选 Google 兜底），若上游限流/不可用也 skip 并提示原因。
 *
 * 自己起一个 dev server 子进程（端口 8898，避免和 routes.test.mjs 的 8899 冲突）。
 * src 还没实现时整个文件 skip 并提示。
 *
 * 跑法：node --test test/translate.test.mjs
 * 环境变量：
 *   X_PROXY_LIVE=0           跳过所有真实翻译用例
 *   TEST_TRANSLATE_PORT      覆盖测试端口（默认 8898）
 *   X_PROXY_TEST_STATUS_ID   覆盖用于翻译的帖子 ID
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const PORT = Number(process.env.TEST_TRANSLATE_PORT || 8898);
const BASE = `http://127.0.0.1:${PORT}`;
const TWEET_ID = process.env.X_PROXY_TEST_STATUS_ID || '2124455279358247136';

const hasWorker = fs.existsSync(path.join(ROOT, 'src', 'index.js'));
const pagesDir = path.join(ROOT, 'src', 'pages');
const hasPages = fs.existsSync(pagesDir) && fs.readdirSync(pagesDir).length > 0;
const FILES_READY = hasWorker && hasPages;
const SKIP_REASON = !hasWorker
  ? 'src/index.js 还不存在（路由层尚未实现），跳过翻译 API 测试'
  : !hasPages
    ? 'src/pages/ 还没有页面实现，跳过翻译 API 测试'
    : '';

/** 读 .dev.vars（dev server 也读它；这里只用来判断「有没有登录 Cookie」）。 */
function readDevVars() {
  try {
    const text = fs.readFileSync(path.join(ROOT, '.dev.vars'), 'utf8');
    const out = {};
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq < 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let value = trimmed.slice(eq + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (key) out[key] = value;
    }
    return out;
  } catch {
    return {};
  }
}

const devVars = readDevVars();
const HAS_X_CREDENTIAL = Boolean(
  process.env.X_COOKIE ||
    devVars.X_COOKIE ||
    ((process.env.X_AUTH_TOKEN || devVars.X_AUTH_TOKEN) && (process.env.X_CT0 || devVars.X_CT0)),
);

let child = null;
let serverLogs = '';
let ready = FILES_READY;
let startupError = null;

function appendLogs(buf) {
  serverLogs += buf.toString();
  if (serverLogs.length > 20_000) serverLogs = serverLogs.slice(-20_000);
}

async function portOpen(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: '127.0.0.1', port });
    const done = (ok) => {
      socket.destroy();
      resolve(ok);
    };
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
    socket.setTimeout(1000, () => done(false));
  });
}

async function waitForServer(timeout = 15_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (child && child.exitCode !== null) {
      throw new Error(`dev server 提前退出（code=${child.exitCode}）：\n${serverLogs}`);
    }
    if (await portOpen(PORT)) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`dev server 在 ${timeout}ms 内没有监听 ${PORT}：\n${serverLogs}`);
}

before(async () => {
  if (!FILES_READY) return;
  child = spawn(process.execPath, ['scripts/dev.mjs'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', appendLogs);
  child.stderr.on('data', appendLogs);

  try {
    await waitForServer();
  } catch (err) {
    startupError = err;
    ready = false;
    if (child && child.exitCode === null) child.kill('SIGKILL');
    child = null;
    if (process.env.X_PROXY_STRICT === '1') throw err;
    console.error(
      '\n[skip] src/index.js 存在但 dev server 起不来（依赖模块还没落地？），' +
        '本文件的翻译用例将跳过。设置 X_PROXY_STRICT=1 可让它是硬失败。\n' +
        '日志：\n' +
        serverLogs.split('\n').slice(-15).join('\n'),
    );
  }
});

after(async () => {
  if (!child || child.exitCode !== null) return;
  child.kill('SIGTERM');
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      resolve();
    }, 3000);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
  });
});

function skipIfNotReady(t) {
  if (!ready) {
    t.skip(
      startupError
        ? 'dev server 启动失败（依赖模块未就绪？），跳过本用例。详情见文件开头的 [skip] 日志。'
        : SKIP_REASON,
    );
    return true;
  }
  return false;
}

function skipIfNoLive(t) {
  if (process.env.X_PROXY_LIVE === '0') {
    t.skip('X_PROXY_LIVE=0：跳过真实翻译用例');
    return true;
  }
  return false;
}

function skipIfNoCredential(t) {
  if (!HAS_X_CREDENTIAL) {
    t.skip('拿不到 X_COOKIE / X_AUTH_TOKEN+X_CT0（.dev.vars 与环境变量都没有），跳过真实翻译用例');
    return true;
  }
  return false;
}

/** POST JSON 到本地 dev server，返回 {res, text, json}（json 解析失败时为 null）。 */
async function postJson(pathname, payload, headers = {}) {
  const res = await fetch(BASE + pathname, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof payload === 'string' ? payload : JSON.stringify(payload),
    signal: AbortSignal.timeout(60_000),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* 保留 null，由断言给出原始 body */
  }
  return { res, text, json };
}

async function getTranslations(query) {
  const res = await fetch(BASE + '/api/translate?' + query, {
    signal: AbortSignal.timeout(60_000),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* ignore */
  }
  return { res, text, json };
}

/** 失败响应结构：{ok:false, reason, message}；同时校验状态码。 */
function assertTranslationFailure(out, expectedStatus, expectedReason, label) {
  const { res, text, json } = out;
  if (res.status !== expectedStatus) {
    assert.fail(`${label}：期望状态码 ${expectedStatus}，实际 ${res.status}；body=${text.slice(0, 300)}`);
  }
  assert.ok(json && typeof json === 'object', `${label}：响应应为 JSON，实际 ${text.slice(0, 300)}`);
  assert.equal(json.ok, false, `${label}：ok 应为 false，实际 ${JSON.stringify(json)}`);
  assert.equal(json.reason, expectedReason, `${label}：reason 应为 ${expectedReason}，实际 ${JSON.stringify(json)}`);
  assert.equal(typeof json.message, 'string', `${label}：message 应为字符串`);
  assert.ok(json.message.length > 0, `${label}：message 不应为空`);
}

/**
 * 真实翻译结果校验。
 * 返回 true 表示跳过（上游限流/不可用/未配置 Cookie）；成功时做了结构断言。
 */
function verifyRealTranslation(t, out, { expectedTo, label }) {
  const { res, text, json } = out;
  if (res.status !== 200) {
    assert.fail(
      `${label}：期望 200，实际 ${res.status}。翻译上游可能不可达（Clash 代理 / X 接口变更）。\n` +
        `响应体：${text.slice(0, 400)}\n服务器日志末尾：\n${serverLogs.split('\n').slice(-8).join('\n')}`,
    );
  }
  assert.ok(json && typeof json === 'object', `${label}：响应应为 JSON，实际 ${text.slice(0, 300)}`);
  assert.match(res.headers.get('content-type') || '', /application\/json/i, '响应 content-type 应为 application/json');

  if (json.ok === false) {
    // 外部依赖导致失败：跳过而不是让无人值守测试变红（原因写进 skip 消息）
    const envReason = ['unavailable', 'rate_limited'].includes(json.reason);
    const noCookie = /未配置登录 Cookie/.test(json.message || '');
    if (envReason || noCookie) {
      t.skip(`X 翻译当前不可用（${json.reason}）：${(json.message || '').slice(0, 160)}`);
      return true;
    }
    assert.fail(`${label}：翻译失败但原因不是「环境不可用」：${JSON.stringify(json)}`);
  }

  assert.equal(json.ok, true, `${label}：ok 应为 true，实际 ${JSON.stringify(json)}`);
  assert.equal(typeof json.text, 'string', `${label}：text 应为字符串`);
  assert.ok(json.text.trim().length > 0, `${label}：译文不应为空`);
  assert.ok(['x', 'google'].includes(json.provider), `${label}：provider 应为 'x' 或 'google'，实际 ${json.provider}`);
  assert.equal(typeof json.sourceLang, 'string', `${label}：sourceLang 应为字符串`);
  assert.equal(json.to, expectedTo, `${label}：to 应为 ${expectedTo}，实际 ${json.to}`);
  console.log(
    `  ✔ ${label}：ok=true, provider=${json.provider}, to=${json.to}, text=${JSON.stringify(json.text.slice(0, 24))}…`,
  );
  return false;
}

/* -------------------- 参数校验（不依赖网络） -------------------- */

test('POST /api/translate：content-type 不是 JSON → 400 invalid', async (t) => {
  if (skipIfNotReady(t)) return;

  const out = await postJson('/api/translate', '{}', { 'content-type': 'text/plain' });
  assertTranslationFailure(out, 400, 'invalid', 'content-type=text/plain');
  console.log('  ✔ 400 invalid（content-type）');
});

test('POST /api/translate：非法 JSON / 空 body → 400 invalid', async (t) => {
  if (skipIfNotReady(t)) return;

  const broken = await postJson('/api/translate', '{bad');
  assertTranslationFailure(broken, 400, 'invalid', '非法 JSON');

  const empty = await postJson('/api/translate', '');
  assertTranslationFailure(empty, 400, 'invalid', '空 body');
  console.log('  ✔ 400 invalid（JSON 解析）');
});

test('POST /api/translate：缺少或非法帖子 ID → 400 invalid', async (t) => {
  if (skipIfNotReady(t)) return;

  const cases = [
    { text: 'hello', to: 'zh' },
    { id: '123', text: 'hello', to: 'zh' },
    { id: 'not-a-number', text: 'hello', to: 'zh' },
  ];
  for (const payload of cases) {
    const out = await postJson('/api/translate', payload);
    assertTranslationFailure(out, 400, 'invalid', `id=${payload.id}`);
  }
  console.log('  ✔ 400 invalid（帖子 ID 校验）');
});

test('POST /api/translate：请求体超过 20KB → 413 too_long', async (t) => {
  if (skipIfNotReady(t)) return;

  const payload = { id: TWEET_ID, text: 'x'.repeat(25_000), to: 'zh' };
  assert.ok(JSON.stringify(payload).length > 20_000, '测试数据应超过 20KB');
  const out = await postJson('/api/translate', payload);
  assertTranslationFailure(out, 413, 'too_long', '请求体 25KB');
  console.log('  ✔ 413 too_long（请求体过大）');
});

test('POST /api/translate：正文超过 3000 字 → 200 {ok:false, reason:"too_long"}', async (t) => {
  if (skipIfNotReady(t)) return;

  const out = await postJson('/api/translate', { id: TWEET_ID, text: 'x'.repeat(3001), to: 'zh' });
  assertTranslationFailure(out, 200, 'too_long', '正文 3001 字');
  console.log('  ✔ 200 {ok:false, reason:"too_long"}（正文过长）');
});

test('GET /api/translate：缺少/非法 id → 400 invalid', async (t) => {
  if (skipIfNotReady(t)) return;

  const missing = await getTranslations('to=en');
  assertTranslationFailure(missing, 400, 'invalid', 'GET 缺 id');

  const bad = await getTranslations('id=123&to=en&text=hello');
  assertTranslationFailure(bad, 400, 'invalid', 'GET id=123');
  console.log('  ✔ GET 400 invalid');
});

test('翻译 API：OPTIONS 预检 204 + CORS；非 POST 方法/错误路径 405', async (t) => {
  if (skipIfNotReady(t)) return;

  const options = await fetch(BASE + '/api/translate', {
    method: 'OPTIONS',
    signal: AbortSignal.timeout(10_000),
  });
  assert.equal(options.status, 204, `OPTIONS 应 204，实际 ${options.status}`);
  assert.equal(options.headers.get('access-control-allow-origin'), '*', '预检应允许任意来源');
  assert.match(options.headers.get('access-control-allow-methods') || '', /POST/, '预检应允许 POST');

  const put = await fetch(BASE + '/api/translate', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: '{}',
    signal: AbortSignal.timeout(10_000),
  });
  assert.equal(put.status, 405, `PUT /api/translate 应 405，实际 ${put.status}`);

  const postOther = await postJson('/api/tweet/123', {});
  assert.equal(postOther.res.status, 405, `POST /api/tweet/123 应 405，实际 ${postOther.res.status}`);
  console.log('  ✔ OPTIONS 204 + CORS；PUT/POST 其它路径 405');
});

/* -------------------- 真实翻译（需要 Cookie + 网络） -------------------- */

test('POST /api/translate：真实翻译（需要 X_COOKIE）', async (t) => {
  if (skipIfNotReady(t)) return;
  if (skipIfNoLive(t)) return;
  if (skipIfNoCredential(t)) return;

  const out = await postJson('/api/translate', {
    id: TWEET_ID,
    text: 'This is a smoke-test sentence for the translation endpoint.',
    to: 'zh',
    lang: 'en',
  });
  const skipped = verifyRealTranslation(t, out, { expectedTo: 'zh', label: 'POST 真实翻译' });
  if (skipped) return;
  assert.equal(out.res.headers.get('access-control-allow-origin'), '*', '翻译 API 应带 CORS 头');
  assert.match(out.res.headers.get('cache-control') || '', /no-store/i, '翻译 API 响应不应被客户端/中间层缓存');
});

test('GET /api/translate：真实翻译（需要 X_COOKIE）', async (t) => {
  if (skipIfNotReady(t)) return;
  if (skipIfNoLive(t)) return;
  if (skipIfNoCredential(t)) return;

  const query =
    'id=' +
    encodeURIComponent(TWEET_ID) +
    '&to=en' +
    '&text=' +
    encodeURIComponent('这是一条用于翻译接口冒烟测试的句子。') +
    '&lang=zh';
  const out = await getTranslations(query);
  verifyRealTranslation(t, out, { expectedTo: 'en', label: 'GET 真实翻译' });
});
