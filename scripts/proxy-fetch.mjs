/**
 * scripts/proxy-fetch.mjs
 *
 * 一个与 fetch 签名兼容的 fetch 实现，用于本机开发时穿透 HTTP 代理（默认 Clash：
 * http://127.0.0.1:7897）访问 x.com / pbs.twimg.com 等目标。
 *
 * 为什么不用 node:https.Agent / undici：
 *   workerd 不认 HTTP_PROXY，而 Node 的 https.Agent 不支持 CONNECT 隧道；本文件因此
 *   自己实现最小可用的 HTTP/1.1 客户端：
 *     http.request({ method: 'CONNECT', path: 'host:443' }) 拿到裸 socket
 *     -> tls.connect({ socket, servername, ALPNProtocols: ['http/1.1'] })
 *     -> 在 TLS socket 上手写请求行 + 头部
 *     -> 增量解析响应（Content-Length / chunked / 直到连接关闭），并解压 gzip/deflate/br/zstd
 *     -> new Response(body, { status, headers })（二进制原样保留为 Buffer）
 *
 * 用法：
 *   import { createProxyFetch } from './proxy-fetch.mjs';
 *   const proxyFetch = createProxyFetch({ proxyUrl: 'http://127.0.0.1:7897' });
 *   const res = await proxyFetch('https://x.com/');
 *
 * 环境变量：
 *   X_PROXY_DISABLE=1  退化为 Node 原生 fetch（便于对比/排障）
 *   X_PROXY_URL        覆盖默认代理地址
 */

import http from 'node:http';
import net from 'node:net';
import tls from 'node:tls';
import zlib from 'node:zlib';

const DEFAULT_PROXY_URL = 'http://127.0.0.1:7897';
const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_REDIRECTS = 10;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const HEAD_END = Buffer.from('\r\n\r\n', 'latin1');

// 原生 fetch 在模块加载时捕获，避免 dev.mjs 替换 globalThis.fetch 后递归调用自己
const nativeFetch = typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null;

// 逐跳头部：请求里不转发（由本模块自己生成），响应里也不交给调用方
const REQUEST_SKIP_HEADERS = new Set([
  'host', 'connection', 'keep-alive', 'proxy-connection', 'proxy-authorization',
  'te', 'trailer', 'transfer-encoding', 'upgrade', 'content-length',
]);
const RESPONSE_SKIP_HEADERS = new Set([
  'connection', 'keep-alive', 'proxy-connection', 'proxy-authenticate',
  'te', 'trailer', 'transfer-encoding', 'upgrade',
]);
// content-length 在解压后必须丢弃（见 decodeResponseBody），未解压时原样保留

const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) ' +
  'Chrome/126.0.0.0 Safari/537.36';

/**
 * 创建走代理的 fetch。
 * @param {{ proxyUrl?: string, timeout?: number }} [options]
 * @returns {((input: any, init?: any) => Promise<Response>) & { proxyUrl: string | null }}
 */
export function createProxyFetch({ proxyUrl = DEFAULT_PROXY_URL, timeout = DEFAULT_TIMEOUT_MS } = {}) {
  const proxy = parseProxyUrl(proxyUrl);
  const effectiveTimeout = Number.isFinite(timeout) && timeout > 0 ? timeout : DEFAULT_TIMEOUT_MS;

  const proxyFetch = async function proxyFetchImpl(input, init = {}) {
    if (process.env.X_PROXY_DISABLE === '1') {
      if (!nativeFetch) throw new Error('proxy-fetch: X_PROXY_DISABLE=1 但当前运行时没有原生 fetch');
      return nativeFetch(input, init);
    }
    if (!proxy) {
      if (!nativeFetch) throw new Error('proxy-fetch: 未配置代理且当前运行时没有原生 fetch');
      return nativeFetch(input, init);
    }
    return fetchViaProxy(input, init, { proxy, timeout: effectiveTimeout });
  };

  proxyFetch.proxyUrl = proxy ? proxy.href : null;
  proxyFetch.timeout = effectiveTimeout;
  return proxyFetch;
}

/** 解析代理 URL；非法/空字符串时返回 null（表示直接使用原生 fetch）。 */
function parseProxyUrl(proxyUrl) {
  if (!proxyUrl) return null;
  let url;
  try {
    url = new URL(proxyUrl);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  const port = Number(url.port || (url.protocol === 'https:' ? 443 : 80));
  return {
    href: url.href,
    protocol: url.protocol,
    hostname: stripBrackets(url.hostname),
    port,
    // URL 里带的用户名密码转成 Proxy-Authorization（本地 Clash 一般没有）
    auth: url.username
      ? 'Basic ' + Buffer.from(`${decodeURIComponent(url.username)}:${decodeURIComponent(url.password)}`).toString('base64')
      : null,
  };
}

/* ------------------------------------------------------------------ */
/* 请求归一化                                                          */
/* ------------------------------------------------------------------ */

async function normalizeRequest(input, init = {}) {
  const isRequest = typeof Request !== 'undefined' && input instanceof Request;
  const url = isRequest ? input.url : String(input);

  const method = String(init.method || (isRequest ? input.method : 'GET') || 'GET').toUpperCase();
  const baseHeaders = init.headers != null ? init.headers : isRequest ? input.headers : undefined;
  const headers = new Headers(baseHeaders || undefined);

  let body = init.body;

  if (body === undefined && isRequest && method !== 'GET' && method !== 'HEAD' && input.body) {
    // Request 已经带 body：clone 后读成 Buffer（避免消费原 Request）
    body = await input.clone().arrayBuffer();
  }

  let bodyBuf = await toBuffer(body);
  if (body instanceof URLSearchParams && !headers.has('content-type')) {
    headers.set('content-type', 'application/x-www-form-urlencoded;charset=UTF-8');
  }

  const redirect = init.redirect || (isRequest ? input.redirect : 'follow') || 'follow';
  const signal = init.signal || (isRequest ? input.signal : undefined) || null;

  if (!headers.has('user-agent')) headers.set('user-agent', DEFAULT_USER_AGENT);
  if (!headers.has('accept')) headers.set('accept', '*/*');
  if (!headers.has('accept-encoding')) headers.set('accept-encoding', 'gzip, deflate, br');

  return {
    url: new URL(url).href,
    method,
    headers,
    body: bodyBuf,
    redirect: redirect === 'error' || redirect === 'manual' ? redirect : 'follow',
    signal: signal || null,
  };
}

async function toBuffer(body) {
  if (body == null) return null;
  if (typeof body === 'string') return Buffer.from(body, 'utf8');
  if (Buffer.isBuffer(body)) return body;
  if (body instanceof ArrayBuffer) return Buffer.from(body);
  if (ArrayBuffer.isView(body)) return Buffer.from(body.buffer, body.byteOffset, body.byteLength);
  if (body instanceof URLSearchParams) return Buffer.from(body.toString(), 'utf8');
  if (typeof ReadableStream !== 'undefined' && body instanceof ReadableStream) {
    const reader = body.getReader();
    const chunks = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks);
  }
  if (typeof FormData !== 'undefined' && body instanceof FormData) {
    throw new TypeError('proxy-fetch: 暂不支持 FormData body（请先自行序列化）');
  }
  throw new TypeError(`proxy-fetch: 不支持的 body 类型: ${Object.prototype.toString.call(body)}`);
}

/* ------------------------------------------------------------------ */
/* 主流程：重定向 + 单次请求                                            */
/* ------------------------------------------------------------------ */

async function fetchViaProxy(input, init, { proxy, timeout }) {
  const req = await normalizeRequest(input, init);
  let current = req;
  let redirects = 0;

  for (;;) {
    const result = await performRequest(current, proxy, timeout);

    if (result.status >= 300 && result.status < 400 && REDIRECT_STATUSES.has(result.status)) {
      if (req.redirect === 'error') {
        throw new TypeError(`proxy-fetch: 收到重定向响应 ${result.status}（redirect: 'error'）`);
      }
      const location = req.redirect === 'follow' ? headerValue(result.headers, 'location') : null;
      if (location) {
        redirects += 1;
        if (redirects > MAX_REDIRECTS) {
          throw new TypeError(`proxy-fetch: 重定向次数超过 ${MAX_REDIRECTS} 次（${current.url}）`);
        }
        const nextUrl = new URL(location, current.url).href;
        let method = current.method;
        let body = current.body;
        const headers = new Headers(current.headers);
        if (
          result.status === 303 ||
          ((result.status === 301 || result.status === 302) && method !== 'GET' && method !== 'HEAD')
        ) {
          method = 'GET';
          body = null;
          headers.delete('content-type');
        }
        current = {
          ...current,
          url: nextUrl,
          method,
          body,
          headers,
          // 注意：跨域时 fetch 规范会剥离 Authorization；这里保持简单，只在本机开发使用
        };
        continue;
      }
    }

    return buildResponse(result, current.url);
  }
}

async function performRequest(req, proxy, timeout) {
  const u = new URL(req.url);
  if (u.protocol !== 'https:' && u.protocol !== 'http:') {
    throw new TypeError(`proxy-fetch: 不支持的协议 ${u.protocol}`);
  }
  if (req.signal?.aborted) throw abortError();

  const isTls = u.protocol === 'https:';
  const socket = await openConnection({ u, isTls, proxy, timeout, signal: req.signal });

  try {
    const viaAbsoluteUri = !isTls && Boolean(proxy);
    const target = viaAbsoluteUri
      ? `${u.protocol}//${u.host}${u.pathname || '/'}${u.search}`
      : `${u.pathname || '/'}${u.search}`;

    const headText = formatRequestHead(req.method, target, buildRequestHeaders(u, req.headers, req.body));
    await writeAll(socket, Buffer.from(headText, 'latin1'));
    if (req.body && req.body.length) await writeAll(socket, req.body);

    const raw = await readResponse(socket, { method: req.method, timeout, signal: req.signal });
    return decodeResponseBody(raw);
  } catch (err) {
    socket.destroy();
    throw err;
  }
}

function buildRequestHeaders(u, headers, body) {
  const pairs = [];
  for (const [name, value] of headers.entries()) {
    const lower = name.toLowerCase();
    if (REQUEST_SKIP_HEADERS.has(lower)) continue;
    pairs.push([name, sanitizeHeaderValue(value)]);
  }
  // Host 必须由目标 URL 决定（经代理时尤其重要）
  pairs.unshift(['Host', u.host]);
  pairs.push(['Connection', 'close']);
  if (body && body.length) pairs.push(['Content-Length', String(body.length)]);
  return pairs;
}

function formatRequestHead(method, target, pairs) {
  let head = `${method} ${target} HTTP/1.1\r\n`;
  for (const [name, value] of pairs) head += `${name}: ${value}\r\n`;
  return head + '\r\n';
}

function sanitizeHeaderValue(value) {
  return String(value).replace(/[\r\n]+/g, ' ').trim();
}

/* ------------------------------------------------------------------ */
/* 连接：CONNECT 隧道 + TLS / 非 TLS 直连                              */
/* ------------------------------------------------------------------ */

async function openConnection({ u, isTls, proxy, timeout, signal }) {
  const host = stripBrackets(u.hostname);
  const port = Number(u.port || (isTls ? 443 : 80));

  if (!proxy) {
    return isTls
      ? await tlsConnect({ host, port, timeout, signal })
      : await netConnect({ host, port, timeout, signal });
  }

  if (!isTls) {
    // http:// 目标经代理：连到代理，用绝对 URI 请求
    return await netConnect({ host: proxy.hostname, port: proxy.port, timeout, signal });
  }

  const rawSocket = await connectTunnel(proxy, host, port, timeout, signal);
  try {
    return await tlsConnect({ socket: rawSocket, host, timeout, signal });
  } catch (err) {
    rawSocket.destroy();
    throw err;
  }
}

function connectTunnel(proxy, host, port, timeout, signal) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer = null;

    const cleanup = () => {
      if (timer) clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
    };
    const settle = (err, socket) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (err) reject(err);
      else resolve(socket);
    };
    const onAbort = () => {
      req.destroy();
      settle(abortError());
    };

    const req = http.request({
      host: proxy.hostname,
      port: proxy.port,
      method: 'CONNECT',
      path: `${host}:${port}`,
      agent: false,
      headers: {
        Host: `${host}:${port}`,
        ...(proxy.auth ? { 'Proxy-Authorization': proxy.auth } : {}),
      },
    });

    if (signal?.aborted) {
      req.destroy();
      settle(abortError());
      return;
    }
    if (signal) signal.addEventListener('abort', onAbort, { once: true });

    timer = setTimeout(() => {
      req.destroy();
      settle(new Error(`proxy-fetch: 代理 CONNECT ${host}:${port} 超时（${timeout}ms，代理 ${proxy.href}）`));
    }, timeout);

    req.once('connect', (res, socket) => {
      if (res.statusCode !== 200) {
        socket.destroy();
        settle(new Error(`proxy-fetch: 代理 CONNECT ${host}:${port} 失败: ${res.statusCode} ${res.statusMessage || ''}`));
        return;
      }
      socket.setTimeout(0);
      socket.setNoDelay(true);
      settle(null, socket);
    });
    req.once('error', (err) => {
      settle(new Error(`proxy-fetch: 无法连接代理 ${proxy.href}（${err.message}）`));
    });
    req.end();
  });
}

function netConnect({ host, port, timeout, signal }) {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host, port });
    let settled = false;
    let timer = null;
    const settle = (err) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
      if (err) {
        socket.destroy();
        reject(err);
      } else {
        resolve(socket);
      }
    };
    const onAbort = () => settle(abortError());
    if (signal?.aborted) return settle(abortError());
    if (signal) signal.addEventListener('abort', onAbort, { once: true });

    timer = setTimeout(() => settle(new Error(`proxy-fetch: 连接 ${host}:${port} 超时（${timeout}ms）`)), timeout);
    socket.once('connect', () => {
      socket.setNoDelay(true);
      settle(null);
    });
    socket.once('error', (err) => settle(err));
  });
}

function tlsConnect({ socket, host, port, timeout, signal }) {
  return new Promise((resolve, reject) => {
    const options = {
      ALPNProtocols: ['http/1.1'],
      rejectUnauthorized: true, // 正常校验证书
    };
    if (socket) options.socket = socket;
    else {
      options.host = host;
      options.port = port;
    }
    // IP 目标不能作为 SNI/证书名下发
    if (net.isIP(host) === 0) options.servername = host;

    const tlsSocket = tls.connect(options);
    let settled = false;
    let timer = null;
    const settle = (err) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
      if (err) {
        tlsSocket.destroy();
        reject(err);
      } else {
        resolve(tlsSocket);
      }
    };
    const onAbort = () => settle(abortError());
    if (signal?.aborted) return settle(abortError());
    if (signal) signal.addEventListener('abort', onAbort, { once: true });

    timer = setTimeout(
      () => settle(new Error(`proxy-fetch: TLS 握手 ${host} 超时（${timeout}ms）`)),
      timeout,
    );
    tlsSocket.once('secureConnect', () => {
      tlsSocket.setNoDelay(true);
      settle(null);
    });
    tlsSocket.once('error', (err) => settle(err));
  });
}

function writeAll(socket, buf) {
  return new Promise((resolve, reject) => {
    const onError = (err) => {
      socket.removeListener('error', onError);
      reject(err);
    };
    socket.once('error', onError);
    socket.write(buf, (err) => {
      socket.removeListener('error', onError);
      if (err) reject(err);
      else resolve();
    });
  });
}

/* ------------------------------------------------------------------ */
/* 响应解析：状态行 / 头部 / Content-Length / chunked / EOF              */
/* ------------------------------------------------------------------ */

function readResponse(socket, { method, timeout, signal }) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let headBuf = Buffer.alloc(0);
    let head = null;
    let framing = null; // 'none' | 'length' | 'chunked' | 'eof'
    let decoder = null;
    const bodyChunks = [];
    let bodyLength = 0;
    let expected = -1;
    let timer = null;

    const cleanup = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      socket.removeListener('data', onData);
      socket.removeListener('end', onEnd);
      socket.removeListener('close', onClose);
      socket.removeListener('error', onError);
      socket.removeListener('timeout', onTimeout);
      if (signal) signal.removeEventListener('abort', onAbort);
    };

    const settle = (err, value) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (err) {
        socket.destroy();
        reject(err);
      } else {
        // 只发了一个请求，响应结束即关闭连接
        socket.end();
        resolve(value);
      }
    };

    const onAbort = () => settle(abortError());
    const onTimeout = () =>
      settle(new Error(`proxy-fetch: 读取响应超时（${timeout}ms）`));
    const onError = (err) => settle(err);

    const parseAndFrame = () => {
      const idx = headBuf.indexOf(HEAD_END);
      if (idx === -1) {
        if (headBuf.length > 128 * 1024) settle(new Error('proxy-fetch: 响应头部过大（>128KB）'));
        return;
      }
      try {
        head = parseResponseHead(headBuf.subarray(0, idx));
      } catch (err) {
        settle(err);
        return;
      }
      const rest = headBuf.subarray(idx + HEAD_END.length);
      headBuf = Buffer.alloc(0);

      const isBodyless =
        method === 'HEAD' ||
        head.status === 204 ||
        head.status === 205 ||
        head.status === 304 ||
        (head.status >= 100 && head.status < 200);

      const te = headerValue(head.headers, 'transfer-encoding');
      const cl = headerValue(head.headers, 'content-length');

      if (isBodyless) framing = 'none';
      else if (te && /chunked/i.test(te)) {
        framing = 'chunked';
        decoder = new ChunkedDecoder();
      } else if (cl != null && cl !== '') {
        const n = Number(cl);
        if (!Number.isFinite(n) || n < 0) {
          settle(new Error(`proxy-fetch: 非法 Content-Length: ${cl}`));
          return;
        }
        framing = 'length';
        expected = n;
      } else {
        // 没有长度信息：服务端应因 Connection: close 在响应后关闭连接
        framing = 'eof';
      }

      if (rest.length) consume(rest);
      maybeFinish();
    };

    const consume = (chunk) => {
      if (framing === 'none') return;
      if (framing === 'chunked') {
        try {
          decoder.feed(chunk);
        } catch (err) {
          settle(err);
        }
        return;
      }
      bodyChunks.push(chunk);
      bodyLength += chunk.length;
    };

    const collectBody = () => {
      if (framing === 'none') return null;
      if (framing === 'chunked') return Buffer.concat(decoder.chunks);
      const buf = Buffer.concat(bodyChunks);
      if (framing === 'length') return buf.subarray(0, expected);
      return buf;
    };

    const maybeFinish = () => {
      if (!head) return;
      if (framing === 'none') {
        settle(null, { status: head.status, statusText: head.statusText, headers: head.headers, body: null });
        return;
      }
      if (framing === 'length' && bodyLength >= expected) {
        settle(null, {
          status: head.status,
          statusText: head.statusText,
          headers: head.headers,
          body: collectBody(),
        });
        return;
      }
      if (framing === 'chunked' && decoder.done) {
        settle(null, {
          status: head.status,
          statusText: head.statusText,
          headers: head.headers,
          body: collectBody(),
        });
      }
    };

    const onData = (chunk) => {
      if (settled) return;
      if (!head) {
        headBuf = headBuf.length ? Buffer.concat([headBuf, chunk]) : chunk;
        parseAndFrame();
        return;
      }
      consume(chunk);
      maybeFinish();
    };

    const onEnd = () => {
      if (settled) return;
      if (!head) {
        settle(new Error('proxy-fetch: 连接在响应头之前就关闭了（上游可能拒绝该请求）'));
        return;
      }
      if (framing === 'eof') {
        settle(null, {
          status: head.status,
          statusText: head.statusText,
          headers: head.headers,
          body: Buffer.concat(bodyChunks),
        });
        return;
      }
      if (framing === 'length' && bodyLength >= expected) {
        maybeFinish();
        return;
      }
      if (framing === 'chunked' && decoder.done) {
        maybeFinish();
        return;
      }
      settle(
        new Error(
          `proxy-fetch: 响应体不完整（${framing === 'length' ? `收到 ${bodyLength}/${expected} 字节` : framing === 'chunked' ? 'chunked 未结束' : '异常结束'}）`,
        ),
      );
    };

    const onClose = () => {
      if (settled) return;
      if (framing === 'none') return maybeFinish();
      onEnd();
    };

    if (signal?.aborted) {
      settle(abortError());
      return;
    }
    if (signal) signal.addEventListener('abort', onAbort, { once: true });

    socket.setTimeout(timeout);
    socket.once('timeout', onTimeout);
    socket.on('data', onData);
    socket.once('end', onEnd);
    socket.once('close', onClose);
    socket.once('error', onError);

    timer = setTimeout(() => settle(new Error(`proxy-fetch: 请求超时（${timeout}ms）`)), timeout);
  });
}

function parseResponseHead(buf) {
  const text = buf.toString('latin1');
  const lines = text.split('\r\n');
  const statusLine = lines.shift() || '';
  const m = /^HTTP\/(\d)\.(\d)\s+(\d{3})(?:\s+(.*))?$/.exec(statusLine.trim());
  if (!m) {
    throw new Error(`proxy-fetch: 非法响应状态行: ${JSON.stringify(statusLine)}`);
  }
  const headers = [];
  for (const line of lines) {
    if (!line) continue;
    if (/^[ \t]/.test(line) && headers.length) {
      // obs-fold 续行（已废弃，但少量服务器仍会发）
      headers[headers.length - 1][1] += ' ' + line.trim();
      continue;
    }
    const colon = line.indexOf(':');
    if (colon <= 0) throw new Error(`proxy-fetch: 非法响应头: ${JSON.stringify(line)}`);
    const name = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (name) headers.push([name, value]);
  }
  return { status: Number(m[3]), statusText: m[4] || '', headers };
}

function headerValue(headers, name) {
  const target = name.toLowerCase();
  let found = null;
  for (const [k, v] of headers) {
    if (k !== target) continue;
    found = found == null ? v : `${found}, ${v}`;
  }
  return found;
}

/** 增量 chunked 解码器，避免对几 MB 图片做 O(n^2) 拼接。 */
class ChunkedDecoder {
  constructor() {
    this.state = 'size';
    this.remaining = 0;
    this.rest = Buffer.alloc(0);
    this.chunks = [];
    this.done = false;
  }

  feed(chunk) {
    this.rest = this.rest.length ? Buffer.concat([this.rest, chunk]) : chunk;
    this.pump();
  }

  pump() {
    while (!this.done) {
      if (this.state === 'size') {
        const i = this.rest.indexOf('\r\n');
        if (i < 0) return;
        const line = this.rest.subarray(0, i).toString('latin1').split(';')[0].trim();
        const size = parseInt(line, 16);
        if (!Number.isFinite(size) || size < 0) throw new Error(`proxy-fetch: 非法 chunk 长度: ${JSON.stringify(line)}`);
        this.rest = this.rest.subarray(i + 2);
        if (size === 0) {
          this.state = 'trailer';
          continue;
        }
        this.remaining = size;
        this.state = 'data';
        continue;
      }

      if (this.state === 'data') {
        if (this.rest.length === 0) return;
        const take = Math.min(this.remaining, this.rest.length);
        this.chunks.push(this.rest.subarray(0, take));
        this.rest = this.rest.subarray(take);
        this.remaining -= take;
        if (this.remaining > 0) return;
        this.state = 'data-crlf';
        continue;
      }

      if (this.state === 'data-crlf') {
        if (this.rest.length < 2) return;
        this.rest = this.rest.subarray(2); // 丢弃 chunk 之后的 CRLF
        this.state = 'size';
        continue;
      }

      if (this.state === 'trailer') {
        const i = this.rest.indexOf('\r\n');
        if (i < 0) return;
        const line = this.rest.subarray(0, i);
        this.rest = this.rest.subarray(i + 2);
        if (line.length === 0) this.done = true; // 空行 = trailer 结束
        continue;
      }

      return;
    }
  }
}

/* ------------------------------------------------------------------ */
/* 解压 + 构造 Response                                                */
/* ------------------------------------------------------------------ */

function decodeResponseBody(raw) {
  const body = raw.body;
  if (!body || body.length === 0) return raw;

  const encoding = (headerValue(raw.headers, 'content-encoding') || '').toLowerCase().trim();
  if (!encoding || encoding === 'identity') return raw;

  let decoded;
  try {
    decoded = decompress(body, encoding);
  } catch {
    // 解压失败：保留原始字节与原始 content-encoding，让调用方自行处理
    return raw;
  }
  if (decoded === body) return raw;

  const headers = raw.headers.filter(
    ([name]) => name !== 'content-encoding' && name !== 'content-length',
  );
  return { ...raw, headers, body: decoded };
}

function decompress(buf, encoding) {
  switch (encoding) {
    case 'gzip':
    case 'x-gzip':
      return zlib.gunzipSync(buf);
    case 'deflate':
      try {
        return zlib.inflateSync(buf);
      } catch {
        return zlib.inflateRawSync(buf);
      }
    case 'br':
      return zlib.brotliDecompressSync(buf);
    case 'zstd':
      return zlib.zstdDecompressSync ? zlib.zstdDecompressSync(buf) : buf;
    default:
      return buf;
  }
}

function buildResponse(raw, finalUrl) {
  const headers = new Headers();
  for (const [name, value] of raw.headers) {
    if (RESPONSE_SKIP_HEADERS.has(name)) continue;
    if (name === 'set-cookie') headers.append(name, value);
    else if (!headers.has(name)) headers.set(name, value);
    else headers.append(name, value);
  }

  const noBody =
    raw.body == null ||
    raw.status === 204 ||
    raw.status === 205 ||
    raw.status === 304 ||
    (raw.status >= 100 && raw.status < 200);

  const response = new Response(noBody ? null : raw.body, {
    status: raw.status,
    statusText: raw.statusText || undefined,
    headers,
  });
  try {
    Object.defineProperty(response, 'url', { value: finalUrl, configurable: true });
  } catch {
    // Node 的 Response.url 可能不可覆盖，忽略即可
  }
  return response;
}

function stripBrackets(hostname) {
  return hostname.replace(/^\[/, '').replace(/\]$/, '');
}

function abortError() {
  const err = new Error('proxy-fetch: 请求被 AbortSignal 取消');
  err.name = 'AbortError';
  return err;
}
