/** 媒体 URL 与计数格式化（无依赖，供 ssr.js / xclient.js / pages 共用） */

export const ALLOWED_MEDIA_HOSTS = ['pbs.twimg.com', 'video.twimg.com', 'abs.twimg.com'];

export function isAllowedMediaHost(host) {
  return ALLOWED_MEDIA_HOSTS.includes(host);
}

/** 绝对 URL -> 站内 /media/... 代理 URL（非白名单域名原样返回） */
export function proxyMediaUrl(absUrl) {
  if (!absUrl) return '';
  if (absUrl.startsWith('/')) return absUrl;
  let u;
  try {
    u = new URL(absUrl);
  } catch {
    return '';
  }
  if (!isAllowedMediaHost(u.hostname)) return absUrl;
  return '/media/' + u.hostname + u.pathname + u.search;
}

/** pbs 图片换尺寸，如 https://pbs.twimg.com/media/X.jpg -> ...?format=jpg&name=large */
export function sizedPhotoUrl(absUrl, size = 'large', format = 'jpg') {
  if (!absUrl) return '';
  const base = String(absUrl).replace(/\?.*$/, '').replace(/\.(jpg|jpeg|png|webp|gif)$/i, '');
  return base + '?format=' + format + '&name=' + size;
}

/** 数字格式化：1234 -> 1.2K，31172 -> 31.2K */
export function formatCount(n) {
  if (n === null || n === undefined || n === '') return null;
  const num = Number(n);
  if (!Number.isFinite(num)) return String(n);
  if (num < 1000) return String(num);
  if (num < 10000) return (num / 1000).toFixed(1).replace(/\.0$/, '') + 'K';
  if (num < 1e6) return (num / 1000).toFixed(1).replace(/\.0$/, '') + 'K';
  if (num < 1e8) return (num / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
  return (num / 1e8).toFixed(1).replace(/\.0$/, '') + '亿';
}

/** "31.1K" / "3,142" -> 数字 */
export function parseHumanCount(s) {
  if (s === null || s === undefined) return null;
  const m = String(s).replace(/,/g, '').replace(/\s/g, '').match(/^([\d.]+)([KMB万亿])?$/i);
  if (!m) return null;
  const n = Number(m[1]);
  const unit = m[2] ? m[2].toUpperCase() : '';
  const mult = { K: 1e3, M: 1e6, B: 1e9, 万: 1e4, 亿: 1e8 }[unit] || { 万: 1e4, 亿: 1e8 }[m[2]] || 1;
  return Math.round(n * mult);
}
