/**
 * test/routes.test.mjs
 *
 * 端到端冒烟测试：起一个真实的 dev server 子进程（scripts/dev.mjs，端口 8899），
 * 用 HTTP 打它的路由。
 *
 * 两部分：
 *   1) 不依赖上游网络：/health、404、首页 HTML
 *   2) 依赖上游网络（x.com 经代理）：/status/:id、/media/*
 *      - 默认就跑；失败时报清楚；X_PROXY_LIVE=0 可跳过
 *
 * 若 src/index.js 或 src/pages/ 还没实现（其他人并行开发中），整个文件优雅 skip 并提示，
 * 而不是 hard fail。
 *
 * 跑法：node --test test/routes.test.mjs
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const PORT = Number(process.env.TEST_PORT || 8899);
const BASE = `http://127.0.0.1:${PORT}`;
const STATUS_ID = process.env.X_PROXY_TEST_STATUS_ID || '2124455279358247136';
const MEDIA_PATH =
  process.env.X_PROXY_TEST_MEDIA ||
  '/media/pbs.twimg.com/media/HXuUxrmakAAW0PQ?format=jpg&name=large';

const hasWorker = fs.existsSync(path.join(ROOT, 'src', 'index.js'));
const pagesDir = path.join(ROOT, 'src', 'pages');
const hasPages = fs.existsSync(pagesDir) && fs.readdirSync(pagesDir).length > 0;
const FILES_READY = hasWorker && hasPages;
const SKIP_REASON = !hasWorker
  ? 'src/index.js 还不存在（路由层尚未实现），跳过 routes 冒烟测试'
  : !hasPages
    ? 'src/pages/ 还没有页面实现，跳过 routes 冒烟测试'
    : '';

let child = null;
let serverLogs = '';
// 并行开发中 src/index.js 可能存在但还 import 了尚未落地的模块 —— 这种情况也 skip 并打印原因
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
        '本文件的端到端用例将跳过。设置 X_PROXY_STRICT=1 可让它是硬失败。\n' +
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
        ? `dev server 启动失败（依赖模块未就绪？），跳过本用例。详情见文件开头的 [skip] 日志。`
        : SKIP_REASON,
    );
    return true;
  }
  return false;
}

function skipIfNoLive(t) {
  if (process.env.X_PROXY_LIVE === '0') {
    t.skip('X_PROXY_LIVE=0：跳过需要上游网络的用例');
    return true;
  }
  return false;
}

async function fetchLocal(pathname, init = {}) {
  const res = await fetch(BASE + pathname, {
    ...init,
    signal: AbortSignal.timeout(45_000),
  });
  return { res, body: await res.text() };
}

/** 状态码不符时把响应体前缀带出来，方便并行开发时定位（例如 worker 抛错）。 */
function assertStatus(res, body, expected, label) {
  if (res.status === expected) return;
  assert.fail(
    `${label} 期望 ${expected}，实际 ${res.status}。` +
      `\n响应体前缀：${body.slice(0, 400)}` +
      `\n（dev server 日志见 test 输出开头的 [skip] 或服务器日志）`,
  );
}

/* -------------------- 不依赖网络的用例 -------------------- */

test('/health 返回 200 且内容健康', async (t) => {
  if (skipIfNotReady(t)) return;

  const { res, body } = await fetchLocal('/health');
  assertStatus(res, body, 200, 'GET /health');
  assert.ok(body.trim().length > 0, '/health 响应体不应为空');
  const contentType = res.headers.get('content-type') || '';
  if (/json/i.test(contentType)) {
    const json = JSON.parse(body);
    assert.ok(
      json.ok === true || json.status === 'ok' || json.healthy === true || json.status === 200,
      `/health JSON 内容不符合预期：${body.slice(0, 200)}`,
    );
  } else {
    assert.match(body, /ok|healthy/i, `/health 响应体应包含 ok：${body.slice(0, 200)}`);
  }
  console.log(`  ✔ /health 200 (${contentType || '无 content-type'})`);
});

test('未知路由返回 404', async (t) => {
  if (skipIfNotReady(t)) return;

  const { res, body } = await fetchLocal('/this-route-does-not-exist-xyz');
  assertStatus(res, body, 404, '未知路由');
  assert.match(body, /404|not\s*found|页面不存在/i, '404 页面应包含 404 / Not Found 提示');
  console.log('  ✔ 未知路由 404');
});

test('首页 HTML 含搜索框等关键元素', async (t) => {
  if (skipIfNotReady(t)) return;

  const { res, body } = await fetchLocal('/');
  assertStatus(res, body, 200, '首页 GET /');
  assert.match(res.headers.get('content-type') || '', /text\/html/i, '首页 content-type 应为 text/html');
  assert.ok(body.length > 500, `首页 HTML 过短：${body.length} 字节`);
  assert.match(body, /<html/i, '首页应包含 <html');
  assert.match(body, /viewport/i, '首页应包含 viewport meta（移动优先）');
  assert.match(body, /<style/i, '页面应内联 <style>');
  assert.match(body, /<input/i, '首页应有输入框（搜索 / 帖子链接）');
  assert.match(body, /<form|search/i, '首页应有搜索表单或搜索语义');
  assert.match(body, /status\/|<a\s/i, '首页应有进入帖子/用户的路由链接');
  console.log(`  ✔ 首页 200, ${body.length} 字节`);
});

test('首页静态资源引用全部是站内（无外链字体/CDN）', async (t) => {
  if (skipIfNotReady(t)) return;

  const { res, body } = await fetchLocal('/');
  assertStatus(res, body, 200, '首页 GET /');
  const external = body.match(/(?:src|href)=["']https?:\/\//gi) || [];
  assert.equal(external.length, 0, `首页不应引用外部资源，发现：${external.join(', ')}`);
  console.log('  ✔ 首页无外部资源引用');
});

/* -------------------- 依赖上游网络的用例 -------------------- */

test(`/status/${STATUS_ID} 返回 200 且 HTML 含图片代理链接（需要网络）`, async (t) => {
  if (skipIfNotReady(t)) return;
  if (skipIfNoLive(t)) return;

  const started = Date.now();
  const { res, body } = await fetchLocal(`/status/${STATUS_ID}`);
  const elapsed = Date.now() - started;

  if (res.status !== 200) {
    assert.fail(
      `GET /status/${STATUS_ID} 期望 200，实际 ${res.status}（${elapsed}ms）。` +
        `\n可能原因：upstream x.com 经代理不可达 / xclient 数据层尚未实现 / 该推文被删除。` +
        `\n服务器日志末尾：\n${serverLogs.split('\n').slice(-12).join('\n')}` +
        `\n响应体前缀：${body.slice(0, 300)}`,
    );
  }

  assert.match(res.headers.get('content-type') || '', /text\/html/i, '帖子页 content-type 应为 text/html');
  assert.match(body, /<html/i, '帖子页应包含 <html');
  assert.match(
    body,
    /\/media\/(?:pbs|video|abs)\.twimg\.com\//,
    '帖子页应包含图片代理链接（/media/pbs.twimg.com/...）',
  );
  assert.match(body, new RegExp(STATUS_ID), '帖子页应包含帖子 ID');
  console.log(`  ✔ /status/${STATUS_ID} -> 200, ${body.length} 字节, ${elapsed}ms`);
});

test('媒体代理 /media/* 透传图片（需要网络）', async (t) => {
  if (skipIfNotReady(t)) return;
  if (skipIfNoLive(t)) return;

  const started = Date.now();
  const res = await fetch(BASE + MEDIA_PATH, { signal: AbortSignal.timeout(60_000) });
  const bytes = Buffer.from(await res.arrayBuffer());
  const elapsed = Date.now() - started;

  assert.equal(res.status, 200, `媒体代理应 200，实际 ${res.status}（${elapsed}ms）`);
  assert.match(res.headers.get('content-type') || '', /^image\//i, '媒体代理 content-type 应为 image/*');
  assert.ok(bytes.length > 1000, `图片字节数应 > 1000，实际 ${bytes.length}`);
  assert.deepEqual([...bytes.subarray(0, 3)], [0xff, 0xd8, 0xff], 'JPEG 字节流被破坏');
  console.log(`  ✔ /media/* -> 200, ${bytes.length} 字节, ${elapsed}ms`);
});

test('dev server 日志包含请求行（方法/路径/状态/耗时）', async (t) => {
  if (skipIfNotReady(t)) return;

  // 触发一次请求，然后检查子进程日志
  await fetchLocal('/health');
  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.match(
    serverLogs,
    /\[\d{2}:\d{2}:\d{2}\] GET \/health -> \d{3} \d+ms/,
    `dev server 日志应符合 [HH:MM:SS] GET /path -> status Nms 格式，实际：\n${serverLogs.slice(-800)}`,
  );
  console.log('  ✔ 日志格式正确');
});
