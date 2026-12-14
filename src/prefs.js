/** 用户偏好：界面语言（默认中文）与翻译目标语言（默认中文），存 Cookie xp_ui / xp_tr */

export const UI_LANGS = ['zh', 'en'];
export const TR_LANGS = ['zh', 'zh-TW', 'en', 'ja', 'ko'];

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
  return {
    ui: normalizeUiLang(map.xp_ui),
    tr: normalizeTrLang(map.xp_tr),
  };
}

/** 只允许站内相对路径，防止开放重定向 */
export function safeBackPath(value) {
  const s = String(value || '');
  return s.startsWith('/') && !s.startsWith('//') ? s : '/';
}
