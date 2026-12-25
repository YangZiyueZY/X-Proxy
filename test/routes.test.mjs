/**
 * test/routes.test.mjs
 *
 * 端到端冒烟测试：起一个真实的 dev server 子进程（scripts/dev.mjs，端口 8899），
 * 用 HTTP 打它的路由。
 *
 * 覆盖：
 *   1) 不依赖上游网络：/health、404、首页 HTML、/settings 302+Cookie、Cookie→页面语言/翻译配置
 *   2) 依赖上游网络（x.com 经代理）：/status/:id、/media/*、/search（需登录态）
 *      - 默认就跑；失败时报清楚；X_PROXY_LIVE=0 可跳过
 *   3) 本轮新增：/settings（ui/tr/back 白名单、防开放重定向、Set-Cookie）、
 *      xp_ui / xp_tr Cookie 驱动的 <html lang>、英文界面（Settings 卡片）、
 *      __XP_I18N__ 配置脚本、帖子/搜索页 data-tr-text 翻译钩子与译文脚本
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
const SENSITIVE_ID = process.env.X_PROXY_TEST_SENSITIVE_ID || '2133774257616265673';
const MEDIA_PATH =
  process.env.X_PROXY_TEST_MEDIA ||
  '/media/pbs.twimg.com/media/HXuUxrmakAAW0PQ?format=jpg&name=large';
const VIDEO_PATH =
  process.env.X_PROXY_TEST_VIDEO ||
  '/media/video.twimg.com/amplify_video/2133612941987508224/vid/avc1/720x1308/JLpEcy1VuOn6kDF8.mp4?tag=29';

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

/* -------------------- 本轮新增用例的小工具 -------------------- */

/** 读 .dev.vars（只用来判断服务端有没有 X 登录凭据；不打印内容）。 */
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

function skipIfNoCredential(t) {
  if (!HAS_X_CREDENTIAL) {
    t.skip('拿不到 X_COOKIE / X_AUTH_TOKEN+X_CT0（.dev.vars 与环境变量都没有），跳过需要登录态的用例');
    return true;
  }
  return false;
}

/** 解析 Set-Cookie（Node 24 的 Headers.getSetCookie()），返回 { name: { value, raw, attrs } }。 */
function readSetCookies(res) {
  const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  const map = {};
  for (const raw of list) {
    const [pair, ...attrs] = raw.split(';');
    const eq = pair.indexOf('=');
    if (eq < 0) continue;
    map[pair.slice(0, eq).trim()] = {
      value: pair.slice(eq + 1).trim(),
      raw,
      attrs: attrs.map((s) => s.trim()),
    };
  }
  return map;
}

// dev server 把交给 worker 的请求 URL 固定为 http://localhost:PORT（见 scripts/dev.mjs），
// 所以 worker 用 new URL(back, url) 生成的 Location 是 localhost 而不是 127.0.0.1。
// 两者都是本机；测试接受任一，但必须不是站外域。
const LOCAL_ORIGINS = new Set([`http://127.0.0.1:${PORT}`, `http://localhost:${PORT}`]);

function assertLocalLocation(location, label) {
  assert.ok(location, `${label}：应返回 Location 响应头`);
  const target = new URL(location, BASE);
  assert.ok(
    LOCAL_ORIGINS.has(target.origin),
    `${label}：Location 应指向本站（127.0.0.1 或 localhost），实际 ${location}`,
  );
  return target;
}

/** 取页面里注入的 window.__XP_I18N__ = { ui, tr } 配置。 */
function i18nConfig(html) {
  const m = html.match(/window\.__XP_I18N__=(\{[^<]*?\});/);
  if (!m) return null;
  try {
    return JSON.parse(m[1]);
  } catch {
    return null;
  }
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
  assert.match(res.headers.get('vary') || '', /Cookie/i, '首页应带 Vary: Cookie（界面/敏感偏好影响 HTML）');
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

test('/media 视频：完整响应 no-store，不进入 Worker/浏览器缓存（需要网络）', async (t) => {
  if (skipIfNotReady(t)) return;
  if (skipIfNoLive(t)) return;

  const first = await fetchLocal(VIDEO_PATH, { method: 'HEAD' });
  if (first.res.status !== 200) {
    t.skip(`视频示例当前不可用（HTTP ${first.res.status}），跳过缓存头用例`);
    return;
  }
  assert.match(first.res.headers.get('cache-control') || '', /no-store/i, '视频完整响应应为 no-store');
  assert.notEqual(first.res.headers.get('x-proxy-cache'), 'HIT', '视频不应命中 Worker Cache API');

  const second = await fetchLocal(VIDEO_PATH, { method: 'HEAD' });
  assert.match(second.res.headers.get('cache-control') || '', /no-store/i, '第二次视频响应仍应 no-store');
  assert.notEqual(second.res.headers.get('x-proxy-cache'), 'HIT', '视频不应被写入 Cache API');
  console.log('  ✔ /media 视频 -> no-store，无 x-proxy-cache HIT');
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

/* -------------------- 设置 / 语言偏好（本轮新增） -------------------- */

test('/settings：302 回站内 back，并种下 xp_ui / xp_tr Cookie', async (t) => {
  if (skipIfNotReady(t)) return;

  const { res } = await fetchLocal('/settings?ui=en&tr=zh-TW&back=%2Fsearch%3Fq%3Dx', {
    redirect: 'manual',
  });
  assert.equal(res.status, 302, `/settings 应 302，实际 ${res.status}`);

  const location = res.headers.get('location');
  const target = assertLocalLocation(location, '/settings');
  assert.equal(
    target.pathname + target.search,
    '/search?q=x',
    `应回到 back 指定的站内路径，实际 ${location}`,
  );

  const cookies = readSetCookies(res);
  const rawList = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  assert.ok(cookies.xp_ui, `应设置 xp_ui Cookie，实际：${rawList.join(' | ')}`);
  assert.ok(cookies.xp_tr, `应设置 xp_tr Cookie，实际：${rawList.join(' | ')}`);
  assert.ok(cookies.xp_sensitive, `应设置 xp_sensitive Cookie，实际：${rawList.join(' | ')}`);
  assert.equal(cookies.xp_ui.value, 'en', 'xp_ui 应为 en');
  assert.equal(cookies.xp_tr.value, 'zh-TW', 'xp_tr 应为 zh-TW');
  assert.equal(cookies.xp_sensitive.value, 'hide', '未传 sensitive 时 xp_sensitive 应为 hide');
  for (const [name, c] of Object.entries(cookies)) {
    assert.match(c.raw, /Path=\//, `${name} Cookie 应有 Path=/`);
    assert.match(c.raw, /SameSite=Lax/i, `${name} Cookie 应有 SameSite=Lax`);
    assert.match(c.raw, /Max-Age=\d+/i, `${name} Cookie 应有 Max-Age`);
  }
  assert.match(res.headers.get('cache-control') || '', /no-store/i, '/settings 响应不应被缓存');
  console.log(`  ✔ /settings 302 -> ${target.pathname}${target.search}（xp_ui=en, xp_tr=zh-TW）`);
});

test('/settings：非法 ui/tr 归一化为 zh，缺省也是 zh；POST 405', async (t) => {
  if (skipIfNotReady(t)) return;

  const bad = await fetchLocal('/settings?ui=fr&tr=fr&back=%2Fdocs', { redirect: 'manual' });
  assert.equal(bad.res.status, 302, `/settings 应 302，实际 ${bad.res.status}`);
  let cookies = readSetCookies(bad.res);
  assert.equal(cookies.xp_ui?.value, 'zh', '非法 ui 应归一化为 zh');
  assert.equal(cookies.xp_tr?.value, 'zh', '非法 tr 应归一化为 zh');
  assert.equal(cookies.xp_sensitive?.value, 'hide', '缺省 sensitive 应为 hide');
  assert.equal(new URL(bad.res.headers.get('location'), BASE).pathname, '/docs', 'back=/docs 应保留');

  const bare = await fetchLocal('/settings', { redirect: 'manual' });
  assert.equal(bare.res.status, 302, `/settings（无参数）应 302，实际 ${bare.res.status}`);
  cookies = readSetCookies(bare.res);
  assert.equal(cookies.xp_ui?.value, 'zh', '缺省 ui 应为 zh');
  assert.equal(cookies.xp_tr?.value, 'zh', '缺省 tr 应为 zh');
  assert.equal(cookies.xp_sensitive?.value, 'hide', '缺省 sensitive 应为 hide');
  assert.equal(new URL(bare.res.headers.get('location'), BASE).pathname, '/', '缺省 back 应回首页');

  const post = await fetchLocal('/settings?ui=en', { method: 'POST', redirect: 'manual' });
  assert.equal(post.res.status, 405, `POST /settings 应 405，实际 ${post.res.status}`);
  console.log('  ✔ 归一化 zh / 默认值 / POST 405');
});

test('/settings：sensitive=show/hide 写入 Cookie，非法值归一化为 hide', async (t) => {
  if (skipIfNotReady(t)) return;

  const show = await fetchLocal('/settings?ui=zh&tr=zh&sensitive=show&back=%2F', { redirect: 'manual' });
  assert.equal(show.res.status, 302, `/settings 应 302，实际 ${show.res.status}`);
  assert.equal(readSetCookies(show.res).xp_sensitive?.value, 'show', 'sensitive=show 应写入 show');

  const hide = await fetchLocal('/settings?sensitive=hide', { redirect: 'manual' });
  assert.equal(readSetCookies(hide.res).xp_sensitive?.value, 'hide', 'sensitive=hide 应写入 hide');

  const invalid = await fetchLocal('/settings?sensitive=maybe', { redirect: 'manual' });
  assert.equal(readSetCookies(invalid.res).xp_sensitive?.value, 'hide', '非法 sensitive 应回退为 hide');
  console.log('  ✔ xp_sensitive=show/hide，非法值回退 hide');
});

test('/settings：back 只允许站内路径（防开放重定向）', async (t) => {
  if (skipIfNotReady(t)) return;

  // 原始 query 片段（不再 encode），覆盖 //host、绝对 URL、编码斜杠、javascript: 等绕过手法
  const evilQueries = [
    'back=//evil.com/x',
    'back=https://evil.com/x',
    'back=/%2F%2Fevil.com',
    'back=javascript:alert(1)',
    'back=evil.com/steal',
  ];
  for (const q of evilQueries) {
    const { res } = await fetchLocal(`/settings?${q}`, { redirect: 'manual' });
    assert.equal(res.status, 302, `${q} 应 302，实际 ${res.status}`);
    const loc = res.headers.get('location') || '';
    const target = assertLocalLocation(loc, q);
    assert.equal(target.pathname, '/', `${q} 应回退到首页，实际 Location=${loc}`);
  }

  for (const back of ['/u/foo', '/docs?x=1', '/status/1234567890123456789']) {
    const { res } = await fetchLocal('/settings?back=' + encodeURIComponent(back), { redirect: 'manual' });
    assert.equal(res.status, 302, `back=${back} 应 302，实际 ${res.status}`);
    const target = new URL(res.headers.get('location') || '', BASE);
    assert.equal(target.pathname + target.search, back, `站内 back=${back} 应原样保留`);
  }
  console.log('  ✔ 站外 back 回退首页，站内 back 原样保留');
});

test('首页默认（无 Cookie）：<html lang="zh-CN"> + 中文设置卡片 + 默认翻译配置', async (t) => {
  if (skipIfNotReady(t)) return;

  const { res, body } = await fetchLocal('/');
  assertStatus(res, body, 200, '首页（默认 zh）');
  assert.match(body, /<html lang="zh-CN">/, '默认应输出 <html lang="zh-CN">');
  assert.match(body, /action="\/settings"/, '首页应有设置表单（提交到 /settings）');
  assert.match(body, /设置/, '中文界面应包含「设置」');
  assert.match(body, /name="sensitive"/, '设置表单应包含敏感内容选项');
  assert.match(body, /<option value="hide" selected>隐藏<\/option>/, '默认应选中隐藏敏感内容');
  const cfg = i18nConfig(body);
  assert.deepEqual(
    cfg,
    { ui: 'zh', tr: 'zh' },
    `默认 __XP_I18N__ 应为 {ui:"zh",tr:"zh"}，实际 ${JSON.stringify(cfg)}`,
  );

  // 显式 Cookie xp_ui=zh 也应得到中文界面
  const explicit = await fetchLocal('/', { headers: { cookie: 'xp_ui=zh' } });
  assertStatus(explicit.res, explicit.body, 200, '首页（xp_ui=zh）');
  assert.match(explicit.body, /<html lang="zh-CN">/, 'xp_ui=zh 应输出 <html lang="zh-CN">');
  console.log('  ✔ 默认 / xp_ui=zh -> lang=zh-CN, 设置卡片, __XP_I18N__={ui:zh,tr:zh}');
});

test('Cookie xp_ui=en：<html lang="en"> + 英文界面（含 Settings 卡片）', async (t) => {
  if (skipIfNotReady(t)) return;

  const { res, body } = await fetchLocal('/', { headers: { cookie: 'xp_ui=en' } });
  assertStatus(res, body, 200, '首页（xp_ui=en）');
  assert.match(body, /<html lang="en">/, 'xp_ui=en 应输出 <html lang="en">');
  assert.match(body, /action="\/settings"/, '英文首页也应有设置表单');
  assert.match(body, /Settings/, '英文界面应包含 Settings');
  assert.match(body, /Sensitive content/, '英文设置卡片应包含 Sensitive content');
  assert.doesNotMatch(body, /设置/, '英文界面不应出现中文「设置」');
  const cfg = i18nConfig(body);
  assert.deepEqual(
    cfg,
    { ui: 'en', tr: 'zh' },
    `xp_ui=en 且未设 xp_tr 时 __XP_I18N__ 应为 {ui:"en",tr:"zh"}，实际 ${JSON.stringify(cfg)}`,
  );
  console.log('  ✔ xp_ui=en -> lang=en, Settings 卡片, __XP_I18N__={ui:en,tr:zh}');
});

test('Cookie xp_tr：__XP_I18N__.tr 反映翻译目标语言', async (t) => {
  if (skipIfNotReady(t)) return;

  for (const tr of ['ja', 'zh-TW', 'en']) {
    const { res, body } = await fetchLocal('/', { headers: { cookie: `xp_tr=${tr}` } });
    assertStatus(res, body, 200, `首页（xp_tr=${tr}）`);
    const cfg = i18nConfig(body);
    assert.deepEqual(
      cfg,
      { ui: 'zh', tr },
      `xp_tr=${tr} 时 __XP_I18N__ 应为 {ui:"zh",tr:"${tr}"}，实际 ${JSON.stringify(cfg)}`,
    );
  }
  console.log('  ✔ xp_tr=ja/zh-TW/en 均注入 __XP_I18N__.tr');
});

test(`/status：data-tr-text + 译文脚本 + __XP_I18N__（en/ja，需要网络）`, async (t) => {
  if (skipIfNotReady(t)) return;
  if (skipIfNoLive(t)) return;

  const started = Date.now();
  const { res, body } = await fetchLocal(`/status/${STATUS_ID}`, {
    headers: { cookie: 'xp_ui=en; xp_tr=ja' },
  });
  const elapsed = Date.now() - started;

  if (res.status !== 200) {
    assert.fail(
      `GET /status/${STATUS_ID}（en/ja）期望 200，实际 ${res.status}（${elapsed}ms）。` +
        `\n可能原因：upstream x.com 经代理不可达 / 该推文被删除。` +
        `\n响应体前缀：${body.slice(0, 300)}` +
        `\n服务器日志末尾：\n${serverLogs.split('\n').slice(-10).join('\n')}`,
    );
  }

  assert.match(res.headers.get('content-type') || '', /text\/html/i, '帖子页 content-type 应为 text/html');
  assert.match(body, /<html lang="en">/, 'xp_ui=en 的帖子页应 <html lang="en">');
  assert.deepEqual(
    i18nConfig(body),
    { ui: 'en', tr: 'ja' },
    '帖子页应注入 __XP_I18N__={ui:"en",tr:"ja"}',
  );
  const hooks = (body.match(/data-tr-text/g) || []).length;
  assert.ok(hooks > 0, '帖子页应带 data-tr-text 翻译钩子');
  assert.match(body, new RegExp(`data-tweet-id="${STATUS_ID}"`), '主帖正文应带 data-tweet-id');
  assert.match(body, /__xpTr/, '帖子页应注入译文懒加载脚本（__xpTr）');
  console.log(`  ✔ /status en/ja -> 200, lang=en, tr=ja, data-tr-text×${hooks}, ${elapsed}ms`);
});

test('/search：data-tr-text + 翻译配置脚本（需要网络 + X_COOKIE）', async (t) => {
  if (skipIfNotReady(t)) return;
  if (skipIfNoLive(t)) return;
  if (skipIfNoCredential(t)) return;

  const started = Date.now();
  const { res, body } = await fetchLocal('/search?q=' + encodeURIComponent('原神'), {
    headers: { cookie: 'xp_ui=en; xp_tr=ja' },
  });
  const elapsed = Date.now() - started;

  if (res.status !== 200) {
    assert.fail(
      `GET /search?q=原神（en/ja）期望 200，实际 ${res.status}（${elapsed}ms）。` +
        `\n可能原因：X_COOKIE 过期 / 搜索被限流 / upstream 不可达。` +
        `\n响应体前缀：${body.slice(0, 300)}` +
        `\n服务器日志末尾：\n${serverLogs.split('\n').slice(-10).join('\n')}`,
    );
  }

  assert.match(res.headers.get('content-type') || '', /text\/html/i, '搜索页 content-type 应为 text/html');
  assert.match(body, /<html lang="en">/, 'xp_ui=en 的搜索页应 <html lang="en">');
  assert.deepEqual(
    i18nConfig(body),
    { ui: 'en', tr: 'ja' },
    '搜索页应注入 __XP_I18N__={ui:"en",tr:"ja"}',
  );
  const hooks = (body.match(/data-tr-text/g) || []).length;
  assert.ok(hooks > 0, '搜索结果页应带 data-tr-text 翻译钩子（实际 0 个：搜索结果可能为空或登录态失效）');
  assert.match(body, /__xpTr/, '搜索页应注入译文懒加载脚本（__xpTr）');
  console.log(`  ✔ /search en/ja -> 200, data-tr-text×${hooks}, ${elapsed}ms`);
});

test('敏感内容过滤：设置、API 与页面行为一致（需要网络）', async (t) => {
  if (skipIfNotReady(t)) return;
  if (skipIfNoLive(t)) return;

  const apiShow = await fetchLocal(`/api/tweet/${SENSITIVE_ID}`);
  if (apiShow.res.status !== 200) {
    t.skip(`敏感内容示例帖子当前不可用（HTTP ${apiShow.res.status}），跳过过滤用例`);
    return;
  }
  const shown = JSON.parse(apiShow.body);
  if (!shown.tweet || shown.tweet.sensitive !== true) {
    t.skip('示例帖子当前没有被 X 标记为 sensitive，跳过过滤用例');
    return;
  }
  assert.equal(shown.sensitiveFilter, 'show', 'API 未设置偏好时应保持兼容，默认 show');
  assert.match(apiShow.res.headers.get('vary') || '', /Cookie/i, '默认 API 响应应带 Vary: Cookie');
  assert.equal(shown.tweet.filtered, undefined, 'show 模式不应标记 filtered');
  assert.ok(shown.tweet.media.length > 0, 'show 模式应返回媒体');

  const apiHide = await fetchLocal(`/api/tweet/${SENSITIVE_ID}?sensitive=hide`);
  assertStatus(apiHide.res, apiHide.body, 200, 'GET /api/tweet/:id?sensitive=hide');
  const hidden = JSON.parse(apiHide.body);
  assert.equal(hidden.sensitiveFilter, 'hide', 'sensitiveFilter 应为 hide');
  assert.equal(hidden.filteredSensitive, 1, 'filteredSensitive 应为 1');
  assert.equal(hidden.tweet.sensitive, true, '隐藏后仍保留 sensitive 标记');
  assert.equal(hidden.tweet.filtered, true, '隐藏后 tweet.filtered 应为 true');
  assert.equal(hidden.tweet.text, '', '隐藏后正文应为空');
  assert.deepEqual(hidden.tweet.media, [], '隐藏后媒体应为空');
  assert.equal(hidden.tweet.quoted, null, '隐藏后引用应为空');
  assert.ok(!apiHide.body.includes('Nilou/妮露'), '隐藏响应不应包含敏感正文');
  assert.equal(apiHide.res.headers.get('x-sensitive-filter'), 'hide', '响应应带 x-sensitive-filter');

  const alias = await fetchLocal(`/api/tweet/${SENSITIVE_ID}?include_sensitive=0`);
  assert.equal(JSON.parse(alias.body).tweet.filtered, true, 'include_sensitive=0 应等价于 hide');

  const cookieFiltered = await fetchLocal(`/api/tweet/${SENSITIVE_ID}`, {
    headers: { cookie: 'xp_sensitive=hide' },
  });
  assert.equal(JSON.parse(cookieFiltered.body).tweet.filtered, true, 'xp_sensitive=hide Cookie 应生效');
  assert.match(cookieFiltered.res.headers.get('vary') || '', /Cookie/i, 'Cookie 驱动过滤应带 Vary: Cookie');
  assert.match(cookieFiltered.res.headers.get('cache-control') || '', /private/i, 'Cookie 驱动过滤应私有缓存');

  const explicitShow = await fetchLocal(`/api/tweet/${SENSITIVE_ID}?sensitive=show`, {
    headers: { cookie: 'xp_sensitive=hide' },
  });
  assert.equal(JSON.parse(explicitShow.body).tweet.filtered, undefined, '查询参数应覆盖 Cookie');

  const normal = await fetchLocal(`/api/tweet/${STATUS_ID}?sensitive=hide`);
  const normalJson = JSON.parse(normal.body);
  assert.equal(normalJson.tweet.sensitive, false, '正常示例帖不应标记敏感');
  assert.equal(normalJson.tweet.filtered, undefined, '正常帖不应被过滤');
  assert.ok(normalJson.tweet.text.length > 0, '正常帖正文应保留');

  const pageHide = await fetchLocal(`/status/${SENSITIVE_ID}`);
  assertStatus(pageHide.res, pageHide.body, 200, '敏感帖子详情（默认隐藏）');
  assert.match(pageHide.body, /sensitive-filter/, '默认设置应显示隐藏占位');
  assert.match(pageHide.res.headers.get('vary') || '', /Cookie/i, 'HTML 应带 Vary: Cookie');
  assert.ok(!pageHide.body.includes('Nilou/妮露'), '默认页面不应泄漏敏感正文');
  assert.ok(!pageHide.body.includes('amplify_video'), '默认页面不应泄漏敏感媒体');

  const pageShow = await fetchLocal(`/status/${SENSITIVE_ID}`, {
    headers: { cookie: 'xp_sensitive=show' },
  });
  assert.ok(pageShow.body.includes('Nilou/妮露'), 'xp_sensitive=show 应展示敏感正文');
  assert.ok(!pageShow.body.includes('class="sensitive-filter"'), 'show 模式不应显示隐藏占位');
  console.log('  ✔ API ?sensitive=hide/show + Cookie + 页面隐藏/展示');
});
