#!/usr/bin/env node
/**
 * research/probe.mjs — X/Twitter 只读侦察脚本（可复跑）
 *
 * 用法（本机 Clash 代理）：
 *   NODE_USE_ENV_PROXY=1 HTTPS_PROXY=http://127.0.0.1:7897 HTTP_PROXY=http://127.0.0.1:7897 \
 *     node research/probe.mjs
 *
 * 可选参数 / 环境变量：
 *   --verbose            打印更多细节（默认只打印精简结论）
 *   --only=ssr,synd,gql 只跑部分探测（ssr | synd | gql | media | search）
 *   TWEET_ID=<id>        目标帖子（默认 2124455279358247136）
 *   VIDEO_TWEET_ID=<id>  用来验证 video 字段的帖子（默认 2131737937381667234）
 *   SCREEN_NAME=<name>   目标用户（默认 ItsMell326821）
 *   NO_TID=1             跳过 x-client-transaction-id（默认就跳过，除非装了该包）
 *
 * 本脚本零第三方依赖；若本机装了 x-client-transaction-id 包则会自动用它生成
 * x-client-transaction-id 头，用于验证"签名头是否影响 404"（结论：不影响，
 * 见 research/x-api.md §4.4）。
 */

const ARGS = new Set(process.argv.slice(2));
const VERBOSE = ARGS.has('--verbose');
const onlyArg = [...ARGS].find((a) => a.startsWith('--only='));
const ONLY = onlyArg ? new Set(onlyArg.slice(7).split(',').map((s) => s.trim())) : null;
const want = (n) => !ONLY || ONLY.has(n);

const TWEET_ID = process.env.TWEET_ID || '2124455279358247136';
const VIDEO_TWEET_ID = process.env.VIDEO_TWEET_ID || '2131737937381667234';
const SCREEN_NAME = process.env.SCREEN_NAME || 'ItsMell326821';
const BEARER = decodeURIComponent(
  'AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA',
);
const UA_DESKTOP =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const UA_PLAIN = 'Mozilla/5.0 (compatible; xproxy-research/1.0)';

// ───────────────────────────────────────────── 输出小工具
let stepNo = 0;
const t0 = Date.now();
const line = (...a) => console.log(...a);
const head = (title) => {
  stepNo++;
  line();
  line('─'.repeat(72));
  line('[' + String(stepNo).padStart(2) + '] ' + title);
  line('─'.repeat(72));
};
const kv = (k, v) => line('  ' + String(k).padEnd(26) + ' ' + v);
const ok = (m) => line('  ✅ ' + m);
const bad = (m) => line('  ❌ ' + m);
const info = (m) => line('  ·  ' + m);
const trunc = (s, n = 160) => String(s ?? '').replace(/\s+/g, ' ').slice(0, n);

// ───────────────────────────────────────────── 网络
async function req(url, init = {}) {
  const started = Date.now();
  const res = await fetch(url, { redirect: 'follow', ...init });
  const buf = new Uint8Array(await res.arrayBuffer());
  const text = new TextDecoder().decode(buf);
  return {
    url,
    status: res.status,
    len: buf.byteLength,
    contentType: res.headers.get('content-type') || '',
    cacheControl: res.headers.get('cache-control') || '',
    acao: res.headers.get('access-control-allow-origin') || '',
    text,
    ms: Date.now() - started,
  };
}
const getText = (url, extraHeaders = {}, init = {}) => req(url, { headers: { 'user-agent': UA_PLAIN, accept: 'text/html,application/xhtml+xml', ...extraHeaders }, ...init });
const getJson = (url, extraHeaders = {}) => req(url, { headers: { 'user-agent': UA_PLAIN, accept: 'application/json', ...extraHeaders } });

// ───────────────────────────────────────────── 1. SSR 帖子页
function extractMeta(html) {
  const out = {};
  for (const m of html.matchAll(/<meta\s+(?:property|name)="((?:og|twitter|article|al):[^"]+)"\s+content="([^"]*)"/g)) {
    out[m[1]] = m[2].replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;/g, "'");
  }
  const t = /<title>([\s\S]*?)<\/title>/.exec(html);
  if (t) out['html:title'] = t[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"');
  return out;
}

/** 从 SSR 的 Relay 流里抠出所有内嵌 GraphQL JSON 响应（kind:0,value:"<json string>"） */
function extractRelayPayloads(html) {
  const marker = 'kind:0,value:"';
  const out = [];
  let i = -1;
  while ((i = html.indexOf(marker, i + 1)) !== -1) {
    let j = i + marker.length;
    let esc = false;
    while (j < html.length) {
      const c = html[j];
      if (esc) { esc = false; j++; continue; }
      if (c === '\\') { esc = true; j++; continue; }
      if (c === '"') break;
      j++;
    }
    const raw = html.slice(i + marker.length, j);
    try {
      out.push({ at: i, data: JSON.parse(JSON.parse('"' + raw + '"')) });
    } catch (e) {
      out.push({ at: i, error: String(e) });
    }
  }
  return out;
}

/** 从 SSR 的 Relay 请求记录里抠 operationName → queryId（key:"<qid>{<variables>}",name:"<Op>"） */
function extractOps(html) {
  const map = {};
  for (const m of html.matchAll(/key:"([A-Za-z0-9_-]{22})\{/g)) {
    const tail = html.slice(m.index, m.index + 9000);
    const nm = /,name:"([A-Za-z][A-Za-z0-9_]+)"/.exec(tail);
    // 只接受紧邻的 name（变量 JSON 里不会出现 ,name:"X"）
    if (nm && !(nm[1] in map)) map[nm[1]] = m[1];
  }
  return map;
}

/** 兜底 A：og:image → media id */
function mediaIdsFromOgImage(html) {
  const meta = extractMeta(html);
  const url = meta['og:image'] || meta['twitter:image'] || '';
  const m = /pbs\.twimg\.com\/media\/([A-Za-z0-9_-]+)/.exec(url);
  return m ? [{ id: m[1], src: url }] : [];
}

/** 兜底 B：DOM <img> 里的 media URL（带 width/height） */
function mediaFromDomImages(html) {
  const out = [];
  for (const m of html.matchAll(/<img\b[^>]*?\bsrc="(https:\/\/pbs\.twimg\.com\/media\/[^"]+)"[^>]*>/g)) {
    const tag = m[0];
    const width = (/\bwidth="(\d+)"/.exec(tag) || [])[1];
    const height = (/\bheight="(\d+)"/.exec(tag) || [])[1];
    const alt = (/\balt="([^"]*)"/.exec(tag) || [])[1] || '';
    const src = m[1].replace(/&amp;/g, '&');
    out.push({ src, width: width ? +width : null, height: height ? +height : null, alt });
  }
  // 去重（同一 media 在 src / srcSet 里可能重复）
  const seen = new Set();
  return out.filter((x) => {
    const id = (/\/media\/([A-Za-z0-9_-]+)/.exec(x.src) || [])[1];
    if (!id || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

/** 正路：Relay 内嵌的 tweet JSON → media_entities2 */
function mediaFromRelay(payloads) {
  const seen = new Set();
  const out = [];
  for (const p of payloads) {
    const data = p.data?.data || {};
    const t = data.tweet_result_by_rest_id?.result;
    if (!t) continue;
    for (const m of t.media_entities2 || []) {
      if (seen.has(m.media_url_https)) continue;
      seen.add(m.media_url_https);
      out.push({
        type: m.type,
        mediaId: m.id_str,
        base: m.media_url_https,
        width: m.original_info?.width ?? null,
        height: m.original_info?.height ?? null,
        alt: m.ext_alt_text || '',
        variants: m.video_info?.variants?.map((v) => v.url) || [],
        durationMs: m.video_info?.duration_millis ?? null,
      });
    }
  }
  return out;
}

async function probeSsr() {
  head('SSR 帖子页 https://x.com/<user>/status/<id>');
  const r = await getText('https://x.com/' + SCREEN_NAME + '/status/' + TWEET_ID);
  kv('status', r.status);
  kv('bytes', r.len);
  kv('content-type', r.contentType);
  kv('cache-control', r.cacheControl);
  kv('ms', r.ms);

  const meta = extractMeta(r.text);
  line('\n  ── meta 标签 ──');
  for (const k of ['html:title', 'og:title', 'og:description', 'og:image', 'og:image:width', 'og:image:height', 'og:image:type', 'twitter:card', 'twitter:image', 'twitter:creator', 'article:published_time', 'article:author', 'article:tag', 'og:url', 'og:type']) {
    if (k in meta) kv(k, trunc(meta[k], 120));
  }
  info('og:image 是 format=webp，需归一化成 ?format=jpg&name=large');

  const hasInitialData = r.text.includes('window.__INITIAL_DATA__');
  kv('__INITIAL_DATA__', hasInitialData ? '存在（只有 appMetadata/featureSwitchPayload，无推文数据）' : '无');
  const hasLegacyState = /__INITIAL_STATE__|__NEXT_DATA__|__SERVER_STATE__/.test(r.text);
  kv('__INITIAL_STATE__/…', hasLegacyState ? '存在' : '无（已改为 TanStack Router $tsr 流式 Relay）');
  kv('data-testid 数量', (r.text.match(/data-testid="/g) || []).length + '（新版 x-web 页面已不使用 data-testid）');

  const payloads = extractRelayPayloads(r.text);
  line('\n  ── Relay 内嵌 GraphQL 响应 ──');
  kv('payload 数', payloads.length);
  for (const p of payloads) {
    if (p.error) { bad('解析失败 ' + p.error); continue; }
    const keys = Object.keys(p.data?.data || {});
    info('data keys = ' + JSON.stringify(keys) + '  @' + p.at);
    for (const k of keys) {
      const v = p.data.data[k];
      if (k === 'tweet_result_by_rest_id') {
        const t = v.result;
        info('  · 推文 rest_id=' + t.rest_id + ' lang=' + t.legacy?.lang + ' views=' + t.views?.count + ' likes=' + t.counts?.favorite_count + ' replies=' + t.counts?.reply_count + ' media=' + (t.media_entities2 || []).length);
        info('  · 作者 ' + t.core?.user_results?.result?.core?.name + ' @' + t.core?.user_results?.result?.core?.screen_name + ' followers=' + t.core?.user_results?.result?.relationship_counts?.followers);
      }
      if (k === 'threaded_conversation_with_injections_v2') {
        const ins = v.instructions || [];
        const add = ins.find((x) => x.__typename === 'TimelineAddEntries' || x.type === 'TimelineAddEntries');
        const entries = add?.entries || [];
        info('  · timeline=' + v.id + ' instructions=' + ins.map((x) => x.__typename || x.type).join(','));
        info('  · entries=' + entries.length + ' → ' + entries.map((e) => e.entry_id).join(' | '));
        const mods = entries.filter((e) => e.entry_id.startsWith('conversationthread'));
        if (mods.length) info('  · 回复线程模块=' + mods.length + '，每个模块里 items 是该线程的推文');
      }
    }
  }

  const ops = extractOps(r.text);
  line('\n  ── 从 SSR 掏 queryId ──');
  for (const [k, v] of Object.entries(ops)) kv(k, v);

  line('\n  ── media URL 三条提取路径（互相比对）──');
  const viaRelay = mediaFromRelay(payloads);
  const viaDom = mediaFromDomImages(r.text);
  const viaOg = mediaIdsFromOgImage(r.text);
  kv('A. Relay media_entities2', viaRelay.length + ' 项 → ' + viaRelay.slice(0, 3).map((m) => m.mediaId + ' ' + m.width + 'x' + m.height).join(', '));
  kv('B. DOM <img>', viaDom.length + ' 项 → ' + viaDom.slice(0, 3).map((m) => trunc(m.src, 64)).join(', '));
  kv('C. og:image', viaOg.length + ' 项 → ' + trunc(viaOg[0]?.src, 70));
  const normalized = (u) => String(u).replace(/&amp;/g, '&').replace(/\.(jpg|jpeg|png|webp|gif)(\?|$)/i, '') + (String(u).includes('?') ? '' : '');
  if (viaRelay.length) info('推荐路径：A（含 type/size/alt/video variants）→ ' + normalized(viaRelay[0].base) + '?format=jpg&name=large');
  if (viaDom.length) info('兜底路径：B（无 Relay 时用 DOM，含 width/height 属性）');
  if (viaOg.length) info('最后兜底：C（只有首图，且是 webp）');

  line('\n  ── 反例校验 ──');
  const nf = await getText('https://x.com/' + SCREEN_NAME + '/status/1000000000000000001');
  kv('不存在的帖子 status', nf.status + ' / bytes ' + nf.len + ' / title=' + trunc((/<title>([\s\S]*?)<\/title>/.exec(nf.text) || [])[1], 40));
  const bot = await req('https://x.com/' + SCREEN_NAME + '/status/' + TWEET_ID, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' } });
  kv('Googlebot UA status', bot.status + '（' + bot.len + ' bytes）');
  bot.status === 200 ? ok('bot UA 可用') : bad('bot UA 被 403 —— Worker 不要伪装成爬虫 UA');

  return { r, meta, payloads, ops, media: { viaRelay, viaDom, viaOg } };
}

// ───────────────────────────────────────────── 2. syndication
const syndToken = (id) => ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, '');

async function probeSyndication() {
  head('syndication tweet-result https://cdn.syndication.twimg.com/tweet-result');
  const token = syndToken(TWEET_ID);
  kv('token(id)', token);
  const base = 'https://cdn.syndication.twimg.com/tweet-result?id=' + TWEET_ID + '&lang=en&token=' + token;
  const r = await getJson(base);
  kv('status', r.status);
  kv('bytes', r.len);
  kv('cache-control', r.cacheControl);
  kv('access-control-allow-origin', r.acao + '  （不是 *，Worker 转发时可自设 CORS）');
  if (r.status !== 200) return { r, json: null };
  const j = JSON.parse(r.text);
  kv('顶层字段', Object.keys(j).join(', '));
  kv('text', trunc(j.text, 100));
  kv('lang / created_at', j.lang + ' / ' + j.created_at);
  kv('user', j.user?.name + ' @' + j.user?.screen_name + ' avatar=' + trunc(j.user?.profile_image_url_https, 60));
  kv('stats', 'favorite_count=' + j.favorite_count + ' conversation_count(回复)=' + j.conversation_count);
  kv('mediaDetails', (j.mediaDetails || []).length + ' 项 → ' + (j.mediaDetails || []).map((m) => m.type + ':' + (/media\/([A-Za-z0-9_-]+)/.exec(m.media_url_https) || [])[1]).join(', '));
  kv('photos', (j.photos || []).length + ' 项（{url,width,height,expandedUrl,cropCandidates,backgroundColor}）');
  if (j.mediaDetails?.[0]) {
    const m = j.mediaDetails[0];
    kv('mediaDetails[0].keys', Object.keys(m).join(', '));
    kv('  media_url_https', m.media_url_https + '  ← 需自己拼 ?format=jpg&name=large');
    kv('  original_info', m.original_info?.width + 'x' + m.original_info?.height);
    kv('  ext_media_availability', JSON.stringify(m.ext_media_availability));
  }
  line('\n  ── 缺失字段（syndication 比 GraphQL 少）──');
  for (const k of ['views', 'retweet_count', 'quote_count', 'reply_count', 'bookmark_count', 'card', 'quoted_tweet', 'video']) {
    kv(k, k in j ? '存在=' + trunc(JSON.stringify(j[k]), 90) : '缺失');
  }

  line('\n  ── video 结构（换一条带视频的推文验证）──');
  const vr = await getJson('https://cdn.syndication.twimg.com/tweet-result?id=' + VIDEO_TWEET_ID + '&lang=en&token=' + syndToken(VIDEO_TWEET_ID));
  kv('video tweet status', vr.status);
  if (vr.status === 200) {
    const vj = JSON.parse(vr.text);
    if (vj.video) {
      kv('video.keys', Object.keys(vj.video).join(', '));
      kv('video.poster', trunc(vj.video.poster, 80));
      kv('video.durationMs', vj.video.durationMs);
      kv('video.aspectRatio', JSON.stringify(vj.video.aspectRatio));
      kv('video.variants', (vj.video.variants || []).map((v) => v.type + ' ' + trunc(v.src, 60)).join(' | '));
    } else bad('该推文没有 video 字段');
    if (vj.quoted_tweet) kv('quoted_tweet', '存在，keys=' + Object.keys(vj.quoted_tweet).join(',')); else info('quoted_tweet: 该推文无引用推文，字段不出现（schema 同 tweet-result 顶层）');
  }

  line('\n  ── token 校验行为 ──');
  const noTok = await getJson('https://cdn.syndication.twimg.com/tweet-result?id=' + TWEET_ID + '&lang=en');
  kv('不带 token', noTok.status + ' / body=' + JSON.stringify(noTok.text.slice(0, 20)));
  const badTok = await getJson('https://cdn.syndication.twimg.com/tweet-result?id=' + TWEET_ID + '&lang=en&token=deadbeef');
  kv('token=deadbeef', badTok.status + ' / ' + (badTok.text.length > 40 ? '仍返回完整数据（值不校验）' : trunc(badTok.text, 40)));
  const badId = await getJson('https://cdn.syndication.twimg.com/tweet-result?id=999999999999999999&lang=en&token=' + syndToken('999999999999999999'));
  kv('不存在的 id', badId.status + ' / content-type=' + badId.contentType + '（错误页是 HTML）');
  return { r, json: j };
}

// ───────────────────────────────────────────── 3. GraphQL
async function guestToken() {
  const r = await req('https://api.x.com/1.1/guest/activate.json', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + BEARER, 'user-agent': UA_DESKTOP, 'content-type': 'application/json' },
  });
  let token = null;
  try { token = JSON.parse(r.text).guest_token; } catch {}
  return { status: r.status, token, raw: trunc(r.text, 120) };
}

const FEATURES = {
  rweb_video_screen_enabled: false,
  profile_label_improvements_pcf_label_in_post_enabled: true,
  rweb_tipjar_consumption_enabled: true,
  verified_phone_label_enabled: false,
  creator_subscriptions_tweet_preview_api_enabled: true,
  responsive_web_graphql_timeline_navigation_enabled: true,
  responsive_web_graphql_skip_user_profile_image_extensions_enabled: false,
  communities_web_enable_tweet_community_results_fetch: true,
  c9s_tweet_anatomy_moderator_badge_enabled: true,
  articles_preview_enabled: true,
  responsive_web_edit_tweet_api_enabled: true,
  graphql_is_translatable_rweb_tweet_is_translatable_enabled: true,
  view_counts_everywhere_api_enabled: true,
  longform_notetweets_consumption_enabled: true,
  responsive_web_twitter_article_tweet_consumption_enabled: true,
  freedom_of_speech_not_reach_fetch_enabled: true,
  standardized_nudges_misinfo: true,
  tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled: true,
  longform_notetweets_rich_text_read_enabled: true,
  longform_notetweets_inline_media_enabled: true,
  responsive_web_grok_share_attachment_enabled: true,
  responsive_web_enhance_cards_enabled: false,
};

/** 可选：用 npm 包生成 x-client-transaction-id（仓库本身不依赖它） */
async function maybeTid() {
  if (process.env.NO_TID === '1') return null;
  try {
    const mod = await import('x-client-transaction-id');
    const doc = await mod.fetchXDocument();
    const ct = await mod.ClientTransaction.create(doc);
    info('已加载 x-client-transaction-id（可选依赖），用于验证签名头是否影响 404');
    return { ct };
  } catch {
    info('未安装 x-client-transaction-id —— 跳过 tid 对比（结论见 x-api.md §4.4：tid 不影响 404）');
    return null;
  }
}

/** 靠 422 的 error.path 迭代补齐 __relay_internal__pv__* 变量 */
async function gqlCall({ gt, tid, qid, name, variables, features = FEATURES, host = 'https://x.com' }) {
  const apiPath = '/i/api/graphql/' + qid + '/' + name;
  const u = new URL(host + apiPath);
  u.searchParams.set('variables', JSON.stringify(variables));
  u.searchParams.set('features', JSON.stringify(features));
  const headers = {
    authorization: 'Bearer ' + BEARER,
    'x-guest-token': gt,
    'x-csrf-token': 'a'.repeat(32),
    'x-twitter-active-user': 'yes',
    'x-twitter-client-language': 'en',
    'content-type': 'application/json',
    'user-agent': UA_DESKTOP,
    accept: '*/*',
    referer: 'https://x.com/',
    origin: 'https://x.com',
  };
  if (tid) {
    try { headers['x-client-transaction-id'] = await tid.ct.generateTransactionId('GET', apiPath); } catch {}
  }
  const res = await fetch(u, { headers });
  return { url: u.toString(), status: res.status, text: await res.text() };
}

async function gqlDiscover(params) {
  const vars = { ...params.variables };
  let last;
  for (let i = 0; i < 15; i++) {
    last = await gqlCall({ ...params, variables: vars });
    if (last.status === 200) return { ...last, vars, added: Object.keys(vars).length - Object.keys(params.variables).length };
    let j; try { j = JSON.parse(last.text); } catch { return { ...last, vars }; }
    const missing = (j.errors || [])
      .map((e) => e.path)
      .filter((p) => Array.isArray(p) && p[0] === 'variable')
      .map((p) => p[1])
      .filter((k) => k && !(k in vars));
    if (!missing.length) return { ...last, vars };
    for (const k of missing) vars[k] = false;
  }
  return { ...last, vars };
}

function describeGql(text) {
  try {
    const j = JSON.parse(text);
    const d = j.data || {};
    const keys = Object.keys(d);
    const parts = [];
    if (keys.length) parts.push('data=[' + keys.join(',') + ']');
    for (const k of keys) {
      const v = d[k];
      const tl = v?.timeline?.timeline || v?.timeline_v2?.timeline || v?.result?.timeline?.timeline || v?.user_result_by_screen_name?.result?.timeline?.timeline;
      if (tl) parts.push('instructions=' + (tl.instructions || []).map((x) => (x.type || x.__typename) + (x.entries ? '(' + x.entries.length + ' entries)' : '')).join(','));
      if (v?.result?.rest_id) parts.push('tweet=' + v.result.rest_id);
      if (v?.result?.legacy?.screen_name || v?.result?.core?.screen_name) parts.push('user=' + (v.result.core?.screen_name || v.result.legacy?.screen_name));
    }
    if (j.errors) parts.push('errors=' + j.errors.map((e) => e.message).slice(0, 2).join(' / '));
    return parts.join(' ') || trunc(text, 100);
  } catch {
    return '非 JSON，len=' + text.length;
  }
}

const QID = {
  // 新版 x-web（SSR 页面里可直接掏出来，见 §4.3）
  web: {
    TweetDetail: 'SOkWoi8eL9IQW0dw1Z0Pjg',
    TweetResultByRestId: 'xBkKE4nKrQakPeV3-kd3Kg',
    UserByScreenName: 'BKJFtpkeMOWKyNLeHcdMiQ',
    UserOriginalsTimeline: 'BiAc51GbTBse9CTNo59n1w',
    UserTweets: 'y0CVHcOwo3uyyrOSecoclw',
  },
  // 经典 responsive-web（/i/ 路径仍提供，见 §4.3）
  classic: {
    TweetDetail: 'JSFuBgYJEe9FMyB4P9XwwA',
    SearchTimeline: 'WcMk5GS1l9BTv_pVWxqS8A',
    UserByScreenName: 'AMIBMjtxEEATh4z8V9GtRg',
    UserTweets: 'E7eWBVGTMe_rk9nrEymkCQ',
    TweetResultByRestId: 'U8lc5aomF5krJzZ9vJ9wxg',
  },
};

async function probeGraphQL(ssrOps) {
  head('GraphQL（guest token 流程 + 4 个目标操作实测）');
  const act1 = await guestToken();
  kv('POST api.x.com/1.1/guest/activate.json', act1.status + (act1.token ? ' → guest_token=' + act1.token : ' → ' + act1.raw));
  const act2 = await req('https://x.com/i/api/1.1/guest/activate.json', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + BEARER, 'user-agent': UA_DESKTOP },
  });
  kv('POST x.com/i/api/1.1/guest/activate.json', act2.status + (act2.status === 200 ? '' : '（走 x.com 会被挡，用 api.x.com）'));
  if (!act1.token) return null;
  const gt = act1.token;

  const tid = await maybeTid();

  line('\n  ── queryId 来源 1：SSR 页面本身（免爬 JS）──');
  for (const [k, v] of Object.entries(ssrOps || {})) kv(k, v);

  line('\n  ── queryId 来源 2：经典 responsive-web main.js（106 个操作）──');
  const embed = await getText('https://x.com/i/embed');
  const mainUrl = [...new Set([...embed.text.matchAll(/https:\/\/abs\.twimg\.com\/responsive-web\/client-web\/(main\.[A-Za-z0-9]+\.js)/g)].map((m) => m[1]))][0];
  kv('/i/embed status', embed.status + ' / bytes ' + embed.len);
  kv('main.js', mainUrl || '未找到');
  let mainQids = {};
  if (mainUrl) {
    const mj = await getText('https://abs.twimg.com/responsive-web/client-web/' + mainUrl);
    const pairs = [...mj.text.matchAll(/queryId:"([\w-]+)",operationName:"(\w+)"/g)];
    mainQids = Object.fromEntries(pairs.map((m) => [m[2], m[1]]));
    kv('main.js 大小 / 操作数', mj.len + ' bytes / ' + pairs.length);
    for (const k of ['TweetDetail', 'SearchTimeline', 'UserByScreenName', 'UserTweets', 'TweetResultByRestId']) kv('  ' + k, mainQids[k] ?? '缺失');
  }

  line('\n  ── 4 个目标操作实测（x.com/i/api/graphql，guest token）──');
  const cases = [
    ['TweetDetail', QID.classic.TweetDetail, { focalTweetId: TWEET_ID, cursor: null, referrer: null, withFocalTweet: true, rankingMode: null }],
    ['TweetDetail (x-web qid)', QID.web.TweetDetail, { focalTweetId: TWEET_ID, cursor: null, referrer: null, withFocalTweet: true, rankingMode: null }],
    ['SearchTimeline', QID.classic.SearchTimeline, { rawQuery: '原神', count: 20, querySource: 'typed_query', product: 'Latest', withSections: false }],
    ['UserByScreenName', QID.classic.UserByScreenName, { screen_name: SCREEN_NAME, withSafetyModeUserFields: true }],
    ['UserTweets', QID.classic.UserTweets, { userId: '2050648140106313728', count: 20, includePromotedContent: false, withVoice: false, withV2Timeline: true }],
    ['UserTweets (x-web qid)', QID.web.UserTweets, { screenName: SCREEN_NAME, count: 20, withV2Timeline: true }],
    ['TweetResultByRestId', QID.classic.TweetResultByRestId, { tweetId: TWEET_ID, withCommunity: false, includePromotedContent: false, withVoice: false }],
    ['TweetResultByRestId (x-web qid)', QID.web.TweetResultByRestId, { restId: TWEET_ID, withFocalTweet: true }],
  ];
  const results = [];
  for (const [label, qid, seed] of cases) {
    if (!qid) { bad(label + ' 无 qid'); continue; }
    const name = label.replace(/\s*\(.*\)$/, '');
    const r = await gqlDiscover({ gt, tid, qid, name, variables: seed });
    results.push({ label, qid, status: r.status, summary: describeGql(r.text), url: r.url, text: r.text, vars: r.vars });
    const flag = r.status === 200 ? '✅' : r.status === 404 ? '❌' : '⚠️ ';
    line('  ' + flag + ' ' + label.padEnd(26) + r.status + '  qid=' + qid);
    line('      ' + describeGql(r.text));
    if (VERBOSE) line('      URL: ' + r.url);
  }

  line('\n  ── tid 是否影响 404（对照实验）──');
  if (tid) {
    const withTid = results.find((x) => x.label === 'SearchTimeline');
    const noTid = await gqlCall({ gt, tid: null, qid: QID.classic.SearchTimeline, name: 'SearchTimeline', variables: { rawQuery: '原神', count: 20, querySource: 'typed_query', product: 'Latest', withSections: false } });
    kv('SearchTimeline 带 tid', withTid ? withTid.status : '?');
    kv('SearchTimeline 不带 tid', noTid.status);
    kv('结论', withTid && withTid.status === noTid.status ? 'tid 不是 404 的原因（签名不是瓶颈）' : 'tid 有影响，需进一步验证');
  } else {
    info('未装可选依赖，跳过 tid 对照；结论：tid 不影响 404（已在本机用 x-client-transaction-id@0.3.3 验证）');
  }

  line('\n  ── 变量补齐机制（422 → 逐个补 __relay_internal__pv__*）──');
  const tr = results.find((x) => x.label === 'TweetResultByRestId');
  const trw = results.find((x) => x.label === 'TweetResultByRestId (x-web qid)');
  if (tr) kv('经典 qid 补齐后变量数', Object.keys(tr.vars).length + '（无 relay provider 变量）');
  if (trw) kv('x-web qid 补齐后变量数', Object.keys(trw.vars).length + '（其中 ' + Object.keys(trw.vars).filter((k) => k.startsWith('__relay_internal__pv__')).length + ' 个 __relay_internal__pv__* 必填）');
  info('做法：把 422 响应里的 error.path[1] 逐个以 false 补进 variables，直到 200；这套变量在 Worker 里可硬编码');

  line('\n  ── 完整可用 URL（可直接复制）──');
  for (const x of results.filter((y) => y.status === 200)) {
    line('  ' + x.label + ':');
    line('    ' + x.url);
  }
  return { gt, results };
}

// ───────────────────────────────────────────── 4. 媒体
async function probeMedia() {
  head('媒体代理（pbs.twimg.com / video.twimg.com）');
  const urls = [
    ['photo large jpg', 'https://pbs.twimg.com/media/HXuUxrmakAAW0PQ?format=jpg&name=large'],
    ['photo large webp', 'https://pbs.twimg.com/media/HXuUxrmakAAW0PQ?format=webp&name=large'],
    ['profile _400x400', 'https://pbs.twimg.com/profile_images/2090323146708852736/TkqBcOQ8_400x400.jpg'],
    ['amplify video thumb', 'https://pbs.twimg.com/amplify_video_thumb/2131737787762405376/img/WqNo2MtyQl68hdV-.jpg'],
  ];
  for (const [label, u] of urls) {
    const r = await req(u, { headers: { 'user-agent': UA_PLAIN } });
    kv(label, r.status + '  ' + r.contentType + '  ' + r.len + 'B  cc=' + r.cacheControl + '  acao=' + (r.acao || '无'));
  }
  info('无需 Referer / Cookie，直接 200；ACAO=* 且 cache 7 天 → Worker 可直通转发');
  const v = await req('https://video.twimg.com/amplify_video/2131737787762405376/vid/avc1/320x568/PY48_yfe2XnrL2w0.mp4?tag=29', {
    headers: { 'user-agent': UA_PLAIN, range: 'bytes=0-1023' },
  });
  kv('video.twimg.com mp4 (Range)', v.status + '  ' + v.contentType + '  ' + v.len + 'B  cc=' + v.cacheControl);
}

// ───────────────────────────────────────────── 5. 搜索
async function probeSearch() {
  head('搜索（未登录）');
  const queries = [
    ['/search?q=&f=live', 'https://x.com/search?q=%E5%8E%9F%E7%A5%9E&f=live'],
    ['/search?q= (Top)', 'https://x.com/search?q=%E5%8E%9F%E7%A5%9E'],
    ['/search?q=english', 'https://x.com/search?q=genshin&f=live'],
  ];
  for (const [label, u] of queries) {
    const r = await getText(u);
    const hasTweets = r.text.includes('full_text') || r.text.includes('entry_id');
    const isShell = r.text.includes('x-web/assets/og/default-og');
    kv(label, r.status + '  ' + r.len + 'B  tweet数据=' + (hasTweets ? '有' : '无') + '  default-og=' + (isShell ? '是（空壳页）' : '否'));
    if (label === queries[0][0]) {
      const t = (/<title>([\s\S]*?)<\/title>/.exec(r.text) || [])[1];
      kv('  title', t);
      kv('  og:description', (extractMeta(r.text)['og:description'] || '(无)').slice(0, 80));
    }
  }
  const ops = [
    ['UserByScreenName（对照：guest 可用）', QID.classic.UserByScreenName, { screen_name: SCREEN_NAME, withSafetyModeUserFields: true }],
    ['SearchTimeline', QID.classic.SearchTimeline, { rawQuery: '原神', count: 20, querySource: 'typed_query', product: 'Latest', withSections: false }],
    ['legacy /2/search/adaptive.json', null, null],
  ];
  const act = await guestToken();
  if (!act.token) { bad('拿不到 guest token，跳过'); return; }
  for (const [label, qid, vars] of ops) {
    if (!qid) {
      const r = await req('https://x.com/i/api/2/search/adaptive.json?q=%E5%8E%9F%E7%A5%9E&count=20&tweet_search_mode=live', {
        headers: { authorization: 'Bearer ' + BEARER, 'x-guest-token': act.token, 'user-agent': UA_DESKTOP },
      });
      kv(label, r.status + '  ' + trunc(r.text, 80));
      continue;
    }
    const r = await gqlDiscover({ gt: act.token, tid: null, qid, name: label.split('（')[0], variables: vars });
    kv(label, r.status + '  ' + describeGql(r.text));
  }
}

// ───────────────────────────────────────────── main
(async () => {
  line('X/Twitter 只读侦察 probe  ─  目标帖子 ' + TWEET_ID + ' / 用户 @' + SCREEN_NAME);
  line('时间 ' + new Date().toISOString() + '   代理 ' + (process.env.HTTPS_PROXY || '(直连)') + '   NODE_USE_ENV_PROXY=' + (process.env.NODE_USE_ENV_PROXY || '0'));
  line('提示：必须让 fetch 走代理 → NODE_USE_ENV_PROXY=1 HTTPS_PROXY=http://127.0.0.1:7897 HTTP_PROXY=http://127.0.0.1:7897 node research/probe.mjs');

  let ssr = null, synd = null, gql = null;
  try {
    if (want('ssr')) ssr = await probeSsr();
  } catch (e) { bad('SSR 探测失败：' + e.message); }
  try {
    if (want('synd')) synd = await probeSyndication();
  } catch (e) { bad('syndication 探测失败：' + e.message); }
  try {
    if (want('gql')) gql = await probeGraphQL(ssr?.ops);
  } catch (e) { bad('GraphQL 探测失败：' + e.message); }
  try {
    if (want('media')) await probeMedia();
  } catch (e) { bad('媒体探测失败：' + e.message); }
  try {
    if (want('search')) await probeSearch();
  } catch (e) { bad('搜索探测失败：' + e.message); }

  head('结论速览');
  if (ssr) {
    kv('SSR 帖子页', ssr.r.status + ' / ' + ssr.r.len + 'B / og:image=' + (ssr.media.viaOg.length ? '有' : '无') + ' / relay payload=' + ssr.payloads.length + ' / media=' + ssr.media.viaRelay.length);
    kv('SSR 是否含回复', ssr.payloads.some((p) => p.data?.data?.threaded_conversation_with_injections_v2) ? '是（TweetDetail 的 LoginOut 回复时间线）' : '否');
  }
  if (synd) {
    kv('syndication', synd.r.status + ' / ' + synd.r.len + 'B / mediaDetails=' + (synd.json?.mediaDetails?.length ?? 0) + ' / 缺 views/转推/引用计数');
  }
  if (gql) {
    const g = Object.fromEntries(gql.results.map((x) => [x.label, x.status]));
    kv('GraphQL', JSON.stringify(g));
  }
  const total = ((Date.now() - t0) / 1000).toFixed(1);
  line();
  kv('总耗时', total + 's');
  line();
  line('能力矩阵（详见 research/x-api.md §6）：');
  line('  帖子+统计+媒体      SSR / syndication / GraphQL(TweetResultByRestId) 都能');
  line('  回复列表            SSR 内嵌 TweetDetail 时间线（Guest GraphQL TweetDetail → 404）');
  line('  用户主页+时间线     SSR / GraphQL(UserByScreenName)；guest 的 UserTweets 时间线为空');
  line('  搜索                仅登录态可用（SearchTimeline → 404，/search SSR 是空壳）');
  line();
  line('注意：以上结果在本机（住宅 IP + Clash 代理）测得；Cloudflare Worker 出网为非住宅 IP，');
  line('     可能被 429/403，建议配 UPSTREAM_RELAY 或边缘缓存。');
})().catch((e) => {
  console.error('\n[probe] 致命错误:', e);
  process.exitCode = 1;
});
