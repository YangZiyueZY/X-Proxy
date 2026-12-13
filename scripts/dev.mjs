#!/usr/bin/env node
/**
 * scripts/dev.mjs —— 本地开发服务器
 *
 * 把 Cloudflare Worker（src/index.js 的 default.fetch）包进一个 node:http 服务器：
 *   - 默认监听 0.0.0.0:8787（PORT / HOST 可覆盖）
 *   - 在调用 worker 之前把 globalThis.fetch 换成走本机代理的实现（scripts/proxy-fetch.mjs），
 *     这样 workerd 里不认 HTTP_PROXY 的问题在本地就不存在了
 *   - env: { UPSTREAM_RELAY: '' }，另可通过 DEV_PROXY_DISABLE 注入 env.DEV_PROXY_DISABLE
 *   - 每个请求打印一行日志： [12:34:56] GET /status/123 -> 200 412ms
 *
 * 用法：
 *   npm run dev
 *   PORT=8787 X_PROXY_URL=http://127.0.0.1:7897 node scripts/dev.mjs
 *   X_PROXY_DISABLE=1 node scripts/dev.mjs   # 用 Node 原生 fetch（直连）做对照
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import { createProxyFetch } from './proxy-fetch.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '0.0.0.0';
const PROXY_URL = process.env.X_PROXY_URL || 'http://127.0.0.1:7897';

const stamp = () => new Date().toTimeString().slice(0, 8);
const log = (...args) => console.log(`[${stamp()}]`, ...args);
const logError = (...args) => console.error(`[${stamp()}]`, ...args);

/* ------------------------------------------------------------------ */
/* 加载 worker                                                         */
/* ------------------------------------------------------------------ */

const workerPath = path.join(ROOT, 'src', 'index.js');
if (!fs.existsSync(workerPath)) {
  logError('找不到 src/index.js —— 路由 / 页面层还在实现中，本地服务器暂不可用。');
  logError('等 src/index.js 落地后再运行：npm run dev');
  process.exit(1);
}

let worker;
try {
  const mod = await import(pathToFileURL(workerPath).href);
  worker = mod.default;
} catch (err) {
  logError('加载 src/index.js 失败：');
  logError(err && err.stack ? err.stack : String(err));
  process.exit(1);
}
if (!worker || typeof worker.fetch !== 'function') {
  logError('src/index.js 必须 export default { async fetch(request, env, ctx) { ... } }');
  process.exit(1);
}

/* ------------------------------------------------------------------ */
/* 出站代理：替换 globalThis.fetch                                      */
/* ------------------------------------------------------------------ */

const proxyFetch = createProxyFetch({ proxyUrl: PROXY_URL });
globalThis.fetch = proxyFetch;

/*
 * Cloudflare Cache API 的本地最小实现（进程内 Map，仅开发用）。
 * worker 里 `caches.default.match/put` 是 Cloudflare 专有全局量，Node 下没有；
 * 没有垫片时 getTweet 的读缓存会抛 ReferenceError、媒体代理会直接 500。
 */
function installMemoryCaches() {
  if (globalThis.caches) return false;

  class MemoryCache {
    constructor() {
      this.store = new Map();
    }

    static keyOf(request) {
      const url = typeof request === 'string' ? request : request && request.url;
      return String(url);
    }

    async match(request) {
      const entry = this.store.get(MemoryCache.keyOf(request));
      if (!entry) return undefined;
      return new Response(entry.body.slice(), {
        status: entry.status,
        statusText: entry.statusText,
        headers: new Headers(entry.headers),
      });
    }

    async put(request, response) {
      const body = Buffer.from(await response.arrayBuffer());
      this.store.set(MemoryCache.keyOf(request), {
        status: response.status,
        statusText: response.statusText,
        headers: [...response.headers.entries()],
        body,
      });
    }

    async delete(request) {
      return this.store.delete(MemoryCache.keyOf(request));
    }

    async add(request) {
      const res = await fetch(request);
      if (!res.ok) throw new TypeError('caches.add: 上游返回非 2xx');
      await this.put(request, res);
    }

    async matchAll(request) {
      if (!request) return [...this.store.entries()].map(([url, e]) => new Response(e.body.slice(), { status: e.status, headers: new Headers(e.headers) }));
      const hit = await this.match(request);
      return hit ? [hit] : [];
    }

    async keys() {
      return [...this.store.keys()].map((url) => new Request(url));
    }
  }

  globalThis.caches = {
    default: new MemoryCache(),
    open: async () => new MemoryCache(),
    delete: async () => false,
    has: async () => false,
  };
  return true;
}

const cachesInstalled = installMemoryCaches();

// 本地密钥优先从 .dev.vars 读取（已被 .gitignore 忽略），其次读环境变量。
// 云上永远不要写进代码/配置：用 `npx wrangler secret put`。
function loadDevVars() {
  const file = new URL('../.dev.vars', import.meta.url);
  try {
    const text = fs.readFileSync(file, 'utf8');
    const out = {};
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq < 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let value = trimmed.slice(eq + 1).trim();
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      if (key) out[key] = value;
    }
    return out;
  } catch {
    return {};
  }
}

const devVars = loadDevVars();
const env = { UPSTREAM_RELAY: process.env.UPSTREAM_RELAY || devVars.UPSTREAM_RELAY || '' };
// 登录 Cookie：本地放 .dev.vars，云上用 wrangler secret，绝不写进源码
for (const key of ['X_AUTH_TOKEN', 'X_CT0', 'X_COOKIE']) {
  const value = devVars[key] || process.env[key];
  if (value) env[key] = value;
}
if (env.X_COOKIE) console.log('  auth:  使用 .dev.vars / 环境变量中的 X_COOKIE（搜索已启用）');
else if (env.X_AUTH_TOKEN) console.log('  auth:  使用 X_AUTH_TOKEN + X_CT0（搜索已启用）');
if (process.env.DEV_PROXY_DISABLE != null && process.env.DEV_PROXY_DISABLE !== '') {
  env.DEV_PROXY_DISABLE = process.env.DEV_PROXY_DISABLE;
}

/* ------------------------------------------------------------------ */
/* HTTP 服务器                                                         */
/* ------------------------------------------------------------------ */

// 逐跳头部：不透传
const REQUEST_SKIP_HEADERS = new Set([
  'connection', 'keep-alive', 'proxy-connection', 'proxy-authorization',
  'te', 'trailer', 'transfer-encoding', 'upgrade', 'host', 'content-length',
]);
const RESPONSE_SKIP_HEADERS = new Set([
  'connection', 'keep-alive', 'proxy-connection', 'proxy-authenticate',
  'te', 'trailer', 'transfer-encoding', 'upgrade',
]);

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(chunks.length ? Buffer.concat(chunks) : undefined));
    req.on('error', reject);
  });
}

function buildRequestHeaders(req) {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value == null) continue;
    const lower = name.toLowerCase();
    if (REQUEST_SKIP_HEADERS.has(lower)) continue;
    if (Array.isArray(value)) for (const v of value) headers.append(name, v);
    else headers.set(name, String(value));
  }
  return headers;
}

async function handle(req, res) {
  const started = Date.now();
  let status = 500;

  try {
    const headers = buildRequestHeaders(req);
    const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
    const body = hasBody ? await readBody(req) : undefined;

    // Worker 看到的是本地 URL；路由只关心 path + query
    const url = `http://localhost:${PORT}${req.url || '/'}`;
    const requestInit = {
      method: req.method,
      headers,
      ...(body ? { body, duplex: 'half' } : {}),
    };
    let request;
    try {
      request = new Request(url, requestInit);
    } catch (err) {
      res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
      res.end(`Bad Request: ${err.message}\n`);
      status = 400;
      return;
    }

    // Cloudflare Worker ctx 的最小替身：waitUntil 只保证不会 unhandledRejection
    const pending = [];
    const ctx = {
      waitUntil(promise) {
        pending.push(
          Promise.resolve(promise).catch((err) => logError('waitUntil 中的任务失败：', err && err.stack ? err.stack : err)),
        );
      },
      passThroughOnException() {},
    };

    const response = await worker.fetch(request, env, ctx);

    if (!(response instanceof Response)) {
      throw new Error(`worker.fetch 返回值不是 Response（实际是 ${Object.prototype.toString.call(response)}）`);
    }

    status = response.status;

    const rawHeaders = [];
    for (const [name, value] of response.headers) {
      if (RESPONSE_SKIP_HEADERS.has(name.toLowerCase())) continue;
      rawHeaders.push(name, value);
    }
    if (response.statusText) res.writeHead(response.status, response.statusText, rawHeaders);
    else res.writeHead(response.status, rawHeaders);

    if (req.method === 'HEAD' || response.body == null || response.status === 204 || response.status === 304) {
      if (response.body) response.body.cancel().catch(() => {});
      res.end();
    } else {
      const stream = Readable.fromWeb(response.body);
      stream.on('error', (err) => {
        logError('响应流错误：', err && err.stack ? err.stack : err);
        res.destroy();
      });
      stream.pipe(res);
      await new Promise((resolve) => {
        res.on('finish', resolve);
        res.on('close', resolve);
      });
    }

    // waitUntil 的后台任务不阻塞响应，但保留引用避免被提前回收
    pending.length = 0;
  } catch (err) {
    status = 500;
    logError(`处理 ${req.method} ${req.url} 时出错：`);
    logError(err && err.stack ? err.stack : String(err));
    if (!res.headersSent) {
      res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
      res.end(`500 Internal Server Error\n\n${err && err.stack ? err.stack : String(err)}\n`);
    } else {
      res.destroy();
    }
  } finally {
    log(`${req.method} ${req.url} -> ${status} ${Date.now() - started}ms`);
  }
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((err) => {
    logError('未捕获的请求处理异常：', err && err.stack ? err.stack : String(err));
    try {
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('500 Internal Server Error\n');
    } catch {
      res.destroy();
    }
  });
});

server.on('clientError', (err, socket) => {
  logError('客户端连接错误：', err.message);
  if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
});

server.on('error', (err) => {
  if (err && err.code === 'EADDRINUSE') {
    logError(`端口 ${PORT} 已被占用；换一个端口再试：PORT=${PORT + 1} npm run dev`);
  } else {
    logError('服务器错误：', err && err.stack ? err.stack : String(err));
  }
  process.exitCode = 1;
});

server.listen(PORT, HOST, () => {
  console.log(`[${stamp()}] X-Proxy dev server`);
  console.log(`  local:  http://localhost:${PORT}/`);
  console.log(`  bind:   ${HOST}:${PORT}`);
  console.log(`  worker: src/index.js`);
  console.log(
    process.env.X_PROXY_DISABLE === '1'
      ? '  fetch:  原生 fetch（X_PROXY_DISABLE=1，直连，不走代理）'
      : `  fetch:  代理 ${PROXY_URL}（X_PROXY_DISABLE=1 可关闭）`,
  );
  if (cachesInstalled) console.log('  cache:  内存版 caches 垫片（Cloudflare Cache API 的本地替身）');
  console.log(`  listen: listening on ${HOST}:${PORT}`);
});

/* 优雅退出 */
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    log(`收到 ${sig}，正在关闭...`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1000).unref();
  });
}

/* 不因为未捕获异常就退出：保持开发服务器活着 */
process.on('uncaughtException', (err) => {
  logError('未捕获异常（服务器继续运行）：');
  logError(err && err.stack ? err.stack : String(err));
});
process.on('unhandledRejection', (err) => {
  logError('未处理的 Promise 拒绝（服务器继续运行）：');
  logError(err && err.stack ? err.stack : String(err));
});
