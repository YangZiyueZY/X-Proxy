/**
 * 用户偏好：界面语言（默认中文）、翻译目标语言（默认中文）与敏感内容显示（默认隐藏），
 * 存 Cookie xp_ui / xp_tr / xp_sensitive。
 */

export const UI_LANGS = ['zh', 'en'];
export const TR_LANGS = ['zh', 'zh-TW', 'en', 'ja', 'ko'];
export const SENSITIVE_MODES = ['hide', 'show'];

export function normalizeUiLang(value) {
  const s = String(value || '').trim().toLowerCase();
  return s === 'en' ? 'en' : 'zh';
}

export function normalizeTrLang(value) {
  const s = String(value || '').trim();
  if (TR_LANGS.includes(s)) return s;
  const low = s.toLowerCase();
  if (low === 'zh-tw' || low === 'zh-hant') return 'zh-TW';
  if (low === 'zh-cn' || low === 'zh-hans' || low === 'zh') return 'zh';
  if (low === 'en' || low === 'ja' || low === 'ko') return low;
  return 'zh';
}

/**
 * 归一化敏感内容偏好：show=展示，hide=隐藏（默认）。
 * 兼容 1/0、true/false、on/off，非法值回退到 fallback。
 */
export function normalizeSensitiveMode(value, fallback = 'hide') {
  const s = String(value === null || value === undefined ? '' : value).trim().toLowerCase();
  if (s === 'show' || s === 'on' || s === 'true' || s === 'yes' || s === '1' || s === 'reveal') return 'show';
  if (s === 'hide' || s === 'off' || s === 'false' || s === 'no' || s === '0' || s === 'filter') return 'hide';
  return fallback === 'show' ? 'show' : 'hide';
}

export function readPrefs(request) {
  const cookie = (request && request.headers && request.headers.get('cookie')) || '';
  const map = {};
  for (const part of cookie.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const name = part.slice(0, eq).trim();
    const raw = part.slice(eq + 1).trim();
    try {
      map[name] = decodeURIComponent(raw);
    } catch {
      map[name] = raw;
    }
  }
  const hasSensitive = Object.prototype.hasOwnProperty.call(map, 'xp_sensitive');
  return {
    ui: normalizeUiLang(map.xp_ui),
    tr: normalizeTrLang(map.xp_tr),
    sensitive: normalizeSensitiveMode(map.xp_sensitive, 'hide'),
    // API 需要区分「用户明确设置过」与「使用默认值」：未设置时 API 默认完整返回。
    sensitiveSet: hasSensitive,
  };
}

/** 只允许站内相对路径，防止开放重定向 */
export function safeBackPath(value) {
  const s = String(value || '');
  return s.startsWith('/') && !s.startsWith('//') ? s : '/';
}
