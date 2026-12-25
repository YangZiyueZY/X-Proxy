/** 媒体 URL 与计数格式化（无依赖，供 ssr.js / xclient.js / pages 共用） */

export const ALLOWED_MEDIA_HOSTS = ['pbs.twimg.com', 'video.twimg.com', 'abs.twimg.com'];

/** 网页默认播放的 MP4 码率上限：优先选 720p 级别，避免高码率竖屏视频在移动端/代理链路上卡死。 */
export const DEFAULT_VIDEO_MAX_BITRATE = 2500000;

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

/**
 * 从 X 的 video variants 中选择网页播放变体和原画变体。
 * - playback：最高不超过 2.5 Mbps 的 MP4；没有则退回最高码率
 * - original：最高码率 MP4，供下载/外部客户端使用
 * 仅接受 video/mp4，忽略 HLS（需要额外代理 m3u8/切片，当前不做）。
 */
export function pickVideoVariants(variants) {
  const list = (Array.isArray(variants) ? variants : []).filter(
    (v) => v && v.content_type === 'video/mp4' && v.url,
  );
  if (!list.length) return { playback: null, original: null };
  const sorted = list.slice().sort((a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0));
  const playback =
    sorted.find((v) => {
      const bitrate = Number(v.bitrate) || 0;
      return bitrate > 0 && bitrate <= DEFAULT_VIDEO_MAX_BITRATE;
    }) || sorted[0];
  return { playback, original: sorted[0] };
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
