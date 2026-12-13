/**
 * test/proxy-fetch.test.mjs
 *
 * 直接测 scripts/proxy-fetch.mjs（不经过 dev server / worker）。
 * 需要本机代理 http://127.0.0.1:7897 和上游 x.com / pbs.twimg.com 网络。
 *
 * 环境变量：
 *   X_PROXY_URL    覆盖代理地址（默认 http://127.0.0.1:7897）
 *   X_PROXY_LIVE   设为 0 可跳过所有需要网络的用例
 *
 * 跑法：node --test test/proxy-fetch.test.mjs
 */

import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import http from 'node:http';
import { createProxyFetch } from '../scripts/proxy-fetch.mjs';

const PROXY_URL = process.env.X_PROXY_URL || 'http://127.0.0.1:7897';
const MEDIA_URL =
  process.env.X_PROXY_IMAGE ||
  'https://pbs.twimg.com/media/HXuUxrmakAAW0PQ?format=jpg&name=large';

const proxyFetch = createProxyFetch({ proxyUrl: PROXY_URL });

function proxyHostPort() {
  try {
    const u = new URL(PROXY_URL);
    return { host: u.hostname, port: Number(u.port || 80) };
  } catch {
    return { host: '127.0.0.1', port: 7897 };
  }
}

async function canReachProxy() {
  const { host, port } = proxyHostPort();
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    const done = (ok) => {
      socket.destroy();
      resolve(ok);
    };
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
    socket.setTimeout(2000, () => done(false));
  });
}

let proxyUp = false;
before(async () => {
  proxyUp = await canReachProxy();
});

/** 网络不可用/被显式关闭时返回 true，并把用例标记为 skip（而不是硬失败）。 */
function skipIfOffline(t) {
  if (process.env.X_PROXY_LIVE === '0') {
    t.skip('X_PROXY_LIVE=0：跳过需要上游网络的用例');
    return true;
  }
  if (!proxyUp) {
    t.skip(`本机代理 ${PROXY_URL} 不可用（Clash 没启动？），跳过需要网络的用例`);
    return true;
  }
  return false;
}

test('GET https://x.com/ 返回 200 + HTML（经代理隧道）', async (t) => {
  if (skipIfOffline(t)) return;

  const started = Date.now();
  const res = await proxyFetch('https://x.com/');
  const elapsed = Date.now() - started;
  const body = await res.text();

  assert.equal(res.status, 200, `x.com 应返回 200，实际 ${res.status}（${elapsed}ms）`);
  assert.match(res.headers.get('content-type') || '', /text\/html/i, 'content-type 应为 text/html');
  assert.ok(body.length > 5000, `x.com 首页 HTML 过短：${body.length} 字节`);
  assert.match(body, /<html/i, '响应体应包含 <html');
  // 解压后不应再带 content-encoding（否则 body 是压缩字节）
  assert.equal(res.headers.get('content-encoding'), null, '解压后不应保留 content-encoding');
  assert.equal(res.headers.get('transfer-encoding'), null, '不应保留 transfer-encoding');
  console.log(`  ✔ x.com 200, ${body.length} 字节, ${elapsed}ms`);
});

test('GET pbs.twimg.com 大图：content-type 正确、二进制完整（>1000 字节）', async (t) => {
  if (skipIfOffline(t)) return;

  const started = Date.now();
  const res = await proxyFetch(MEDIA_URL);
  const elapsed = Date.now() - started;
  const bytes = Buffer.from(await res.arrayBuffer());

  assert.equal(res.status, 200, `图片应返回 200，实际 ${res.status}（${elapsed}ms）`);
  assert.match(res.headers.get('content-type') || '', /^image\//i, 'content-type 应为 image/*');
  assert.ok(bytes.length > 1000, `图片字节数应 > 1000，实际 ${bytes.length}`);
  // 防止「二进制被当成 utf8 字符串」的经典 bug：JPEG 魔数必须原样保留
  if (/jpe?g/i.test(MEDIA_URL)) {
    assert.deepEqual(
      [...bytes.subarray(0, 3)],
      [0xff, 0xd8, 0xff],
      'JPEG 魔数被破坏，二进制没有原样透传',
    );
  }
  console.log(`  ✔ pbs 图片 ${res.status}, ${bytes.length} 字节, ${res.headers.get('content-type')}, ${elapsed}ms`);
});

test('HEAD pbs.twimg.com 图片：无 body、保留 content-length', async (t) => {
  if (skipIfOffline(t)) return;

  const res = await proxyFetch(MEDIA_URL, { method: 'HEAD' });
  assert.equal(res.status, 200, `HEAD 应返回 200，实际 ${res.status}`);
  assert.equal(res.body, null, 'HEAD 响应不应有 body');
  const length = Number(res.headers.get('content-length'));
  assert.ok(Number.isFinite(length) && length > 1000, `content-length 应 > 1000，实际 ${res.headers.get('content-length')}`);
  console.log(`  ✔ HEAD ${res.status}, content-length=${length}`);
});

test('重定向：follow 跟随到最终地址，manual 原样返回 3xx + location', async (t) => {
  if (skipIfOffline(t)) return;

  const followed = await proxyFetch('https://httpbingo.org/redirect/1', { redirect: 'follow' });
  assert.equal(followed.status, 200, `跟随重定向后应 200，实际 ${followed.status}`);
  assert.match(followed.url, /\/get$/, `跟随后的 url 应指向 /get，实际 ${followed.url}`);
  await followed.text();

  const manual = await proxyFetch('https://httpbingo.org/redirect/1', { redirect: 'manual' });
  assert.equal(manual.status, 302, `manual 模式应原样返回 302，实际 ${manual.status}`);
  assert.ok(manual.headers.get('location'), 'manual 模式应保留 location 响应头');
  console.log(`  ✔ redirect: follow -> ${followed.url}; manual -> 302 ${manual.headers.get('location')}`);
});

test('自定义 headers 与 POST body（字符串）能透传到上游', async (t) => {
  if (skipIfOffline(t)) return;

  const res = await proxyFetch('https://httpbingo.org/post', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-proxy-test': 'yes' },
    body: JSON.stringify({ hello: 'world', n: 42 }),
  });
  assert.equal(res.status, 200, `POST 应返回 200，实际 ${res.status}`);
  const json = await res.json();
  assert.deepEqual(json.json, { hello: 'world', n: 42 }, '上游收到的 JSON body 不一致');
  const echoed = json.headers['X-Proxy-Test'];
  assert.deepEqual(
    Array.isArray(echoed) ? echoed : [echoed],
    ['yes'],
    '自定义 header 没有透传',
  );
  console.log('  ✔ POST body + 自定义 header 均正确透传');
});

test('X_PROXY_DISABLE=1 时退化为原生 fetch（用本地 http 服务验证）', async () => {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('native-fetch-ok');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  process.env.X_PROXY_DISABLE = '1';
  try {
    const res = await proxyFetch(`http://127.0.0.1:${port}/ping`);
    assert.equal(res.status, 200);
    assert.equal(await res.text(), 'native-fetch-ok');
    console.log('  ✔ X_PROXY_DISABLE=1 -> 原生 fetch 生效');
  } finally {
    delete process.env.X_PROXY_DISABLE;
    await new Promise((resolve) => server.close(resolve));
  }
});

test('createProxyFetch({ proxyUrl: "" }) 表示不启用代理', () => {
  const f = createProxyFetch({ proxyUrl: '' });
  assert.equal(f.proxyUrl, null);
  console.log('  ✔ 空 proxyUrl -> proxyUrl=null（回退原生 fetch）');
});
