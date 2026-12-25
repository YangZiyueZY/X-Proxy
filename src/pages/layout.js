/**
 * src/pages/layout.js
 * 页面外壳、设计令牌（CSS 变量）与通用格式化工具。
 * 纯 ESM，无运行时依赖；返回字符串。
 */

import { normalizeSourceLang, normalizeTrLang, normalizeUiLang, t } from "./i18n.js";
import { i18nConfigScript, renderPlayerScript, renderTranslateScript } from "./client.js";

export const SITE_NAME = "X Proxy";
export const SITE_TAGLINE = "轻量 X/Twitter 只读代理";

/* ============================== 设计系统 ============================== */
export const CSS_TOKENS = `:root{
  color-scheme:light dark;
  --font-sans:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Hiragino Sans GB','Microsoft YaHei',Roboto,Helvetica,Arial,sans-serif;
  --font-mono:ui-monospace,SFMono-Regular,'SF Mono',Menlo,Consolas,'Liberation Mono',monospace;
  --maxw:680px;
  --bg:#f5f7f8;
  --surface:#ffffff;
  --surface-2:#eef1f3;
  --surface-3:#e3e8eb;
  --border:#e2e6e9;
  --border-strong:#cbd3d8;
  --fg:#0f1419;
  --fg-muted:#54626c;
  --fg-faint:#7a8892;
  --accent:#1d9bf0;
  --accent-strong:#1683cc;
  --accent-soft:rgba(29,155,240,.10);
  --accent-border:rgba(29,155,240,.38);
  --danger:#e0245e;
  --banner-a:#d3e8fa;
  --banner-b:#eef3f7;
  --radius:16px;
  --header-bg:rgba(245,247,248,.86);
}
@media (prefers-color-scheme:dark){
  :root{
    --bg:#08090a;
    --surface:#0f1214;
    --surface-2:#171b1f;
    --surface-3:#20262b;
    --border:#232a30;
    --border-strong:#33404a;
    --fg:#e7ebee;
    --fg-muted:#9aa7b1;
    --fg-faint:#76838d;
    --accent:#1d9bf0;
    --accent-strong:#57b6f7;
    --accent-soft:rgba(29,155,240,.14);
    --accent-border:rgba(29,155,240,.46);
    --banner-a:#0f2f3f;
    --banner-b:#101619;
    --header-bg:rgba(8,9,10,.82);
  }
}`;

export const CSS = `*,*::before,*::after{box-sizing:border-box}
html{-webkit-text-size-adjust:100%;text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--font-sans);font-size:15px;line-height:1.5;-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;display:flex;flex-direction:column;min-height:100vh;min-height:100svh}
img{max-width:100%}
a{color:var(--accent);text-decoration:none}
a:hover{text-decoration:underline}
button{font:inherit}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px;border-radius:8px}
::selection{background:var(--accent-soft)}
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}
.skip-link{position:absolute;left:-9999px;top:10px;z-index:100;padding:9px 16px;border-radius:999px;background:var(--surface);border:1px solid var(--border-strong);color:var(--fg);font-size:13px;font-weight:600}
.skip-link:focus{left:16px}
/* ---------- header / footer ---------- */
.site-header{position:sticky;top:0;z-index:30;background:var(--header-bg);-webkit-backdrop-filter:saturate(150%) blur(14px);backdrop-filter:saturate(150%) blur(14px);border-bottom:1px solid var(--border)}
.header-inner{max-width:var(--maxw);margin:0 auto;padding:0 16px;height:54px;display:flex;align-items:center;justify-content:space-between;gap:12px}
.brand{display:inline-flex;align-items:center;gap:9px;color:var(--fg);font-weight:650;letter-spacing:-.012em}
.brand:hover{text-decoration:none;opacity:.82}
.brand-mark{display:grid;place-items:center;width:26px;height:26px;border-radius:8px;background:var(--fg);color:var(--bg);font-family:Georgia,'Times New Roman',serif;font-size:16px;font-weight:700;line-height:1;padding-bottom:1px}
.brand-name{font-size:15px}
.site-nav{display:flex;align-items:center;gap:2px}
.site-nav a{display:inline-flex;align-items:center;gap:6px;height:34px;padding:0 12px;border-radius:999px;color:var(--fg-muted);font-size:13.5px;font-weight:550;transition:background-color .15s,color .15s}
.site-nav a:hover{background:var(--surface-2);color:var(--fg);text-decoration:none}
.site-nav a[aria-current="page"]{color:var(--fg);background:var(--surface-2)}
.site-nav svg{width:16px;height:16px;fill:currentColor}
.site-main{flex:1 0 auto;width:100%;max-width:var(--maxw);margin:0 auto;padding:16px 16px 64px}
.site-footer{border-top:1px solid var(--border);margin-top:auto}
.footer-inner{max-width:var(--maxw);margin:0 auto;padding:18px 16px 36px;display:flex;flex-wrap:wrap;gap:6px 18px;align-items:center;justify-content:space-between;color:var(--fg-faint);font-size:12.5px}
.footer-inner p{margin:0}
.footer-inner a{color:var(--fg-muted)}
/* ---------- primitives ---------- */
.card{background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);overflow:hidden}
.card--pad{padding:18px}
.page-top{display:flex;align-items:center;gap:10px;margin:0 0 12px}
.back-link{display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 12px 0 10px;border-radius:999px;border:1px solid var(--border);background:var(--surface);color:var(--fg-muted);font-size:13px;font-weight:550}
.back-link:hover{background:var(--surface-2);color:var(--fg);text-decoration:none}
.back-link svg{width:14px;height:14px;fill:currentColor}
.section-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:24px 4px 10px;font-size:14px;font-weight:650;color:var(--fg);letter-spacing:-.005em}
.section-count{color:var(--fg-faint);font-weight:500;font-size:13px;font-variant-numeric:tabular-nums}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;height:42px;padding:0 18px;border-radius:999px;border:1px solid transparent;font-size:14px;font-weight:600;cursor:pointer;white-space:nowrap;transition:background-color .16s,border-color .16s,color .16s,opacity .16s}
.btn-primary{background:var(--accent);color:#fff}
.btn-primary:hover{background:var(--accent-strong);text-decoration:none}
.btn-ghost{background:transparent;color:var(--fg);border-color:var(--border-strong)}
.btn-ghost:hover{background:var(--surface-2);text-decoration:none}
.input{flex:1;min-width:0;height:46px;padding:0 16px;border-radius:999px;border:1px solid var(--border-strong);background:var(--surface);color:var(--fg);font-family:inherit;font-size:15px;transition:border-color .16s,box-shadow .16s}
.input::placeholder{color:var(--fg-faint)}
.input:focus{outline:none;border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-soft)}
.input[aria-invalid="true"]{border-color:var(--danger)}
.form-row{display:flex;gap:8px;align-items:center}
.form-row .btn,.search-form .btn{height:46px}
.field-label{display:block;margin:0 0 8px;font-size:12.5px;font-weight:600;color:var(--fg-muted);letter-spacing:.01em}
.field-hint{margin:8px 0 0;font-size:12px;line-height:1.5;color:var(--fg-faint)}
.empty{padding:38px 20px;text-align:center;color:var(--fg-muted)}
.empty-title{margin:0 0 4px;font-weight:600;color:var(--fg);font-size:14.5px}
.empty-text{margin:0;font-size:13.5px;line-height:1.55}
/* ---------- home ---------- */
.home{max-width:560px;margin:0 auto}
.hero{text-align:center;padding:34px 2px 0}
.hero-eyebrow{display:inline-flex;align-items:center;gap:7px;padding:5px 13px;border:1px solid var(--border);border-radius:999px;background:var(--surface);color:var(--fg-muted);font-size:12px;letter-spacing:.01em}
.hero-eyebrow svg{width:13px;height:13px;fill:var(--accent)}
.hero h1{margin:18px 0 10px;font-size:clamp(27px,6.6vw,35px);line-height:1.18;letter-spacing:-.025em;font-weight:700}
.hero-lead{margin:0 auto;max-width:44ch;color:var(--fg-muted);font-size:14.5px;line-height:1.6}
.hero-form{margin-top:26px;display:flex;flex-direction:column;gap:10px;text-align:left}
.home-card{margin-top:24px;background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);padding:18px}
.home-card .section-head{margin:0 0 12px}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin:0;padding:0;list-style:none}
.chip{display:inline-flex;align-items:center;height:32px;padding:0 13px;border-radius:999px;border:1px solid var(--border);background:var(--surface);color:var(--fg-muted);font-size:13px}
.chip:hover{border-color:var(--accent-border);color:var(--accent);background:var(--accent-soft);text-decoration:none}
.home-points{display:grid;gap:12px;margin:0;padding:0;list-style:none}
.home-point{display:flex;gap:11px;align-items:flex-start;font-size:13.5px;line-height:1.55;color:var(--fg-muted)}
.home-point b{display:block;color:var(--fg);font-weight:600}
.home-point-icon{flex:0 0 auto;display:grid;place-items:center;width:28px;height:28px;border-radius:9px;background:var(--accent-soft);color:var(--accent)}
.home-point-icon svg{width:15px;height:15px;fill:currentColor}
/* ---------- home settings ---------- */
.settings-form{display:block}
.settings-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.settings-field{min-width:0}
.select{width:100%;height:46px;padding:0 12px;border-radius:12px;border:1px solid var(--border-strong);background:var(--surface);color:var(--fg);font-family:inherit;font-size:14.5px;cursor:pointer;transition:border-color .16s,box-shadow .16s}
.select:focus{outline:none;border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-soft)}
.settings-actions{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-top:14px}
.settings-actions .btn{height:42px}
.settings-hint{margin:10px 0 0;font-size:12px;line-height:1.55;color:var(--fg-faint)}
@media (max-width:720px){.settings-grid{grid-template-columns:1fr 1fr}}
@media (max-width:420px){.settings-grid{grid-template-columns:1fr}}

/* ---------- tweet card ---------- */
.tweet{position:relative;padding:15px 16px;background:var(--surface);transition:background-color .15s}
.tweet + .tweet{border-top:1px solid var(--border)}
.tweet-inner{display:flex;gap:12px;align-items:flex-start}
.tweet-avatar{flex:0 0 auto;display:block;line-height:0;border-radius:50%}
.avatar{display:block;border-radius:50%;object-fit:cover;background:var(--surface-3);width:44px;height:44px}
.avatar--sm{width:36px;height:36px}
.avatar--xs{width:22px;height:22px}
.avatar--lg{width:54px;height:54px}
.avatar-fallback{display:grid;place-items:center;border-radius:50%;background:var(--accent-soft);color:var(--accent);font-weight:700;font-size:17px;line-height:1;text-transform:uppercase;width:44px;height:44px}
.avatar-fallback.avatar--sm{font-size:14px}
.avatar-fallback.avatar--xs{font-size:11px;font-weight:700}
.avatar-fallback.avatar--lg{font-size:21px}
.tweet-main{flex:1;min-width:0}
.tweet-head{display:flex;align-items:center;flex-wrap:wrap;gap:4px;font-size:14.5px;line-height:1.3;min-height:20px}
.tweet-name{font-weight:650;color:var(--fg);max-width:12em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tweet-name:hover{text-decoration:underline}
.tweet-handle{color:var(--fg-faint);font-size:13.5px}
.tweet-handle:hover{text-decoration:underline}
.tweet-dot{color:var(--fg-faint);font-size:13px}
.tweet-time{color:var(--fg-faint);font-size:13.5px}
.tweet-time:hover{text-decoration:underline;color:var(--fg-muted)}
.badge{width:16px;height:16px;flex:0 0 auto;margin-left:1px;display:block}
.badge svg{width:16px;height:16px;display:block}
.tweet-replyto{margin:3px 0 0;font-size:13px;color:var(--fg-faint)}
.tweet-replyto a{color:var(--accent);font-weight:500}
.tweet-text{margin:3px 0 0;font-size:15px;line-height:1.55;white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word}
.tweet-text a{color:var(--accent);word-break:break-all}
.tweet-text a:hover{text-decoration:underline}
.tweet--detail{padding:18px 18px 16px}
.tweet--detail .tweet-text{font-size:18px;line-height:1.58;margin-top:7px;letter-spacing:-.005em}
.tweet--reply{padding:13px 16px}
.tweet--reply .tweet-text{font-size:14.5px}
.tweet-timestamp{margin:12px 0 0;color:var(--fg-faint);font-size:13px}
.tweet-timestamp time{font-variant-numeric:tabular-nums}
/* stats */
.tweet-stats{display:flex;flex-wrap:wrap;gap:6px 20px;margin-top:11px;color:var(--fg-faint);font-size:12.5px}
.stat{display:inline-flex;align-items:center;gap:5px;min-width:0}
.stat svg{width:15px;height:15px;flex:0 0 auto;fill:currentColor;opacity:.95}
.stat-num{font-variant-numeric:tabular-nums;font-weight:550}
.tweet--detail .tweet-stats{border-top:1px solid var(--border);margin-top:16px;padding-top:13px;gap:6px 16px;font-size:13px;color:var(--fg-muted)}
.tweet--detail .stat svg{width:14px;height:14px}
.tweet--detail .stat{gap:6px}
.stat-label{color:var(--fg-faint);font-weight:500}
/* media */
.tweet-media{margin-top:12px}
.media{display:grid;gap:2px;border-radius:14px;overflow:hidden;border:1px solid var(--border);background:var(--surface-2);position:relative}
.media--single{display:block}
.media--single img{display:block;width:100%;height:auto;aspect-ratio:var(--ar,1.6);max-height:500px;object-fit:cover;background:var(--surface-3)}
video.media--single,.media--single video{display:block;width:100%;height:auto;aspect-ratio:var(--ar,1.6);max-height:min(72vh,620px);object-fit:contain;background:#000;border-radius:inherit}
.media--2{grid-template-columns:1fr 1fr;aspect-ratio:16/9}
.media--3{grid-template-columns:1fr 1fr;grid-template-rows:1fr 1fr;aspect-ratio:16/10}
.media--3 .media-cell:first-child{grid-row:span 2}
.media--4{grid-template-columns:1fr 1fr;grid-template-rows:1fr 1fr;aspect-ratio:1/1}
.media-cell{position:relative;display:block;overflow:hidden;min-height:0}
.media-cell img{display:block;width:100%;height:100%;object-fit:cover;background:var(--surface-3)}
.media-cell:hover img{opacity:.93}
.media-placeholder{display:grid;place-items:center;gap:6px;height:100%;min-height:130px;background:var(--surface-3);color:var(--fg-muted);font-size:12.5px}
.media--single .media-placeholder{width:100%;min-height:0;aspect-ratio:var(--ar,1.6)}
.media-placeholder svg{width:26px;height:26px;fill:currentColor;opacity:.6}
.play-badge{position:absolute;inset:0;display:grid;place-items:center;pointer-events:none}
.play-badge svg{width:46px;height:46px;filter:drop-shadow(0 2px 8px rgba(0,0,0,.35))}
.media-tag{position:absolute;left:10px;top:10px;padding:2px 7px;border-radius:6px;background:rgba(0,0,0,.62);color:#fff;font-size:11px;font-weight:600;letter-spacing:.02em;pointer-events:none}
/* custom video player: fixed 4:5 stage, lazy media, phone/desktop controls */
.xp-player{position:relative;z-index:2;display:block;width:100%;max-width:calc(72vh * .8);aspect-ratio:4/5;margin:10px auto 0;border-radius:14px;overflow:hidden;border:1px solid var(--border);background:#000;box-sizing:border-box;isolation:isolate;cursor:pointer;user-select:none;-webkit-tap-highlight-color:transparent}
.xp-player-stage{position:absolute;inset:0}
.xp-player-poster{position:absolute;inset:0;z-index:0;display:block;width:100%;height:100%;object-fit:cover;background:var(--surface-3);pointer-events:none;user-select:none}
.xp-player-poster--empty{display:grid;place-items:center;background:radial-gradient(circle at 50% 35%,#2a3138,#0b0f12 75%);color:rgba(255,255,255,.58)}
.xp-player-poster--empty svg{width:56px;height:56px;fill:currentColor}
.xp-player-video{position:absolute;inset:0;z-index:1;display:block;width:100%;height:100%;object-fit:contain;background:#000;opacity:0;transition:opacity .2s ease;pointer-events:none}
.xp-player.is-ready .xp-player-video{opacity:1}
.xp-player-shade{position:absolute;left:0;right:0;bottom:0;z-index:2;height:104px;background:linear-gradient(to top,rgba(0,0,0,.78),rgba(0,0,0,.36) 50%,rgba(0,0,0,0));pointer-events:none;opacity:0;transition:opacity .18s ease}
.xp-player:hover .xp-player-shade,.xp-player:focus-within .xp-player-shade,.xp-player.is-paused .xp-player-shade,.xp-player.is-loading .xp-player-shade,.xp-player.is-error .xp-player-shade{opacity:1}
.xp-player-tag{position:absolute;left:10px;top:10px;z-index:3;padding:3px 8px;border-radius:6px;background:rgba(0,0,0,.58);color:#fff;font-size:11px;font-weight:600;letter-spacing:.03em;pointer-events:none;backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px)}
.xp-player-big{position:absolute;left:50%;top:50%;z-index:4;display:grid;place-items:center;width:64px;height:64px;padding:0;border-radius:50%;border:1.5px solid rgba(255,255,255,.9);background:rgba(0,0,0,.5);color:#fff;cursor:pointer;transform:translate(-50%,-50%);transition:transform .15s ease,opacity .18s ease,background .15s ease,visibility .18s ease;backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px)}
.xp-player-big:hover{background:rgba(0,0,0,.68);transform:translate(-50%,-50%) scale(1.06)}
.xp-player-big:focus-visible{outline:2px solid #7cc7ff;outline-offset:2px}
.xp-player-big svg{display:block;width:30px;height:30px;fill:currentColor}
.xp-player.is-playing .xp-player-big,.xp-player.is-loading .xp-player-big{opacity:0;visibility:hidden;pointer-events:none;transform:translate(-50%,-50%) scale(.9)}
.xp-player.is-error .xp-player-big{display:none}
.xp-player.is-ended .xp-player-big .xp-icon-play{display:none}
.xp-player.is-ended .xp-player-big .xp-icon-replay{display:inline-grid}
.xp-player-spinner{position:absolute;left:50%;top:50%;z-index:5;display:none;width:36px;height:36px;margin:-18px 0 0 -18px;border-radius:50%;border:3px solid rgba(255,255,255,.25);border-top-color:#fff;animation:xp-player-spin .8s linear infinite;pointer-events:none}
.xp-player.is-loading .xp-player-spinner{display:block}
@keyframes xp-player-spin{to{transform:rotate(360deg)}}
.xp-player-controls{position:absolute;left:0;right:0;bottom:0;z-index:6;display:flex;align-items:center;gap:5px;padding:8px 10px 10px;color:#fff;opacity:0;transition:opacity .18s ease;pointer-events:none}
.xp-player:hover .xp-player-controls,.xp-player:focus-within .xp-player-controls,.xp-player.is-paused .xp-player-controls,.xp-player.is-loading .xp-player-controls,.xp-player.is-error .xp-player-controls{opacity:1;pointer-events:auto}
@media (hover:none){.xp-player-controls{opacity:1;pointer-events:auto}.xp-player-shade{opacity:1}}
.xp-player-btn{flex:0 0 auto;display:inline-grid;place-items:center;width:32px;height:32px;padding:0;border:0;border-radius:8px;background:transparent;color:#fff;cursor:pointer;text-decoration:none}
.xp-player-btn:hover{background:rgba(255,255,255,.16)}
.xp-player-btn:focus-visible,.xp-player-retry:focus-visible{outline:2px solid #7cc7ff;outline-offset:2px}
.xp-player-btn svg{display:block;width:18px;height:18px;fill:currentColor}
.xp-player-icon{display:inline-grid;place-items:center;line-height:0}
.xp-icon-pause,.xp-icon-muted,.xp-icon-replay,.xp-icon-collapse{display:none}
.xp-player.is-playing .xp-player-toggle .xp-icon-play{display:none}
.xp-player.is-playing .xp-player-toggle .xp-icon-pause{display:inline-grid}
.xp-player.is-muted [data-xp-mute] .xp-icon-volume{display:none}
.xp-player.is-muted [data-xp-mute] .xp-icon-muted{display:inline-grid}
.xp-player.is-fullscreen [data-xp-full] .xp-icon-expand{display:none}
.xp-player.is-fullscreen [data-xp-full] .xp-icon-collapse{display:inline-grid}
.xp-player-seek{flex:1 1 auto;min-width:0;height:22px;margin:0;padding:0;border:0;background:transparent;cursor:pointer;--xp-seek:0%;-webkit-appearance:none;appearance:none}
.xp-player-seek:disabled{cursor:default;opacity:.55}
.xp-player-seek::-webkit-slider-runnable-track{height:4px;border-radius:999px;background:linear-gradient(to right,var(--accent) 0,var(--accent) var(--xp-seek),rgba(255,255,255,.34) var(--xp-seek),rgba(255,255,255,.34) 100%)}
.xp-player-seek::-moz-range-track{height:4px;border-radius:999px;background:rgba(255,255,255,.34)}
.xp-player-seek::-moz-range-progress{height:4px;border-radius:999px;background:var(--accent)}
.xp-player-seek::-webkit-slider-thumb{-webkit-appearance:none;width:12px;height:12px;margin-top:-4px;border-radius:50%;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.4)}
.xp-player-seek::-moz-range-thumb{width:12px;height:12px;border:0;border-radius:50%;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.4)}
.xp-player-seek:focus-visible{outline:2px solid #7cc7ff;outline-offset:2px;border-radius:6px}
.xp-player-time{flex:0 0 auto;min-width:76px;text-align:right;font-size:11.5px;line-height:1;font-variant-numeric:tabular-nums;color:rgba(255,255,255,.92);white-space:nowrap;pointer-events:none}
.xp-player-error{position:absolute;inset:0;z-index:8;display:none;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:18px;background:rgba(0,0,0,.78);color:#fff;text-align:center;font-size:13px;line-height:1.5}
.xp-player.is-error .xp-player-error{display:flex}
.xp-player-error-text{font-weight:600}
.xp-player-error-actions{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:10px}
.xp-player-retry{display:inline-flex;align-items:center;justify-content:center;height:34px;padding:0 14px;border-radius:999px;border:1px solid rgba(255,255,255,.45);background:rgba(255,255,255,.08);color:#fff;font-family:inherit;font-size:12.5px;font-weight:600;cursor:pointer;text-decoration:none}
.xp-player-retry:hover{background:rgba(255,255,255,.18);text-decoration:none}
.xp-player-noscript{position:absolute;left:50%;bottom:18px;z-index:9;transform:translateX(-50%);padding:8px 14px;border-radius:999px;background:#fff;color:#0f1419;font-size:12px;font-weight:600;text-decoration:none}
body.xp-player-locked{overflow:hidden}
.tweet-quoted .xp-player{max-width:min(100%,320px);margin-top:10px}
.xp-player:fullscreen,.xp-player:-webkit-full-screen,.xp-player.is-fullscreen{position:fixed;inset:0;z-index:9999;width:100vw;height:100vh;max-width:none;aspect-ratio:auto;margin:0;border:0;border-radius:0;background:#000}
.xp-player:fullscreen .xp-player-stage,.xp-player:-webkit-full-screen .xp-player-stage,.xp-player.is-fullscreen .xp-player-stage{position:absolute;inset:0}
@media (max-width:420px){.xp-player-open{display:none}.xp-player-time{min-width:64px;font-size:11px}.xp-player-controls{gap:3px;padding:7px 8px 8px}.xp-player-btn{width:30px;height:30px}}
.tweet-quoted{margin-top:12px;border:1px solid var(--border);border-radius:12px;padding:12px 13px;background:var(--surface)}
.quoted-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:13.5px;line-height:1.3}
.quoted-name{font-weight:650;color:var(--fg)}
.quoted-handle{color:var(--fg-faint)}
.quoted-time{color:var(--fg-faint);font-size:12.5px}
.quoted-text{margin-top:6px;font-size:14px;line-height:1.5;white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word}
.quoted-text a{color:var(--accent)}
.tweet-quoted .media{margin-top:10px}
.tweet-quoted .media--single img{max-height:300px}
/* sensitive content filtering */
.tweet-content{position:relative}
.sensitive-badge{display:inline-flex;align-items:center;height:20px;padding:0 7px;border-radius:999px;border:1px solid rgba(255,173,31,.42);background:rgba(255,173,31,.12);color:#8a5a00;font-size:11px;font-weight:600;letter-spacing:.02em;white-space:nowrap}
@media (prefers-color-scheme:dark){.sensitive-badge{border-color:rgba(255,173,31,.38);background:rgba(255,173,31,.14);color:#ffcf70}}
.sensitive-filter{display:flex;flex-direction:column;align-items:flex-start;gap:8px;padding:14px;border:1px dashed var(--border-strong);border-radius:12px;background:var(--surface-2)}
.sensitive-filter-title{margin:0;font-size:14px;font-weight:650;color:var(--fg);letter-spacing:-.01em}
.sensitive-filter-desc{margin:0;font-size:13px;line-height:1.55;color:var(--fg-muted)}
.sensitive-filter-link{font-size:13px}
.sensitive-filter-link.btn{height:36px;padding:0 14px}
.tweet-quoted--filtered{display:flex;flex-direction:column;align-items:flex-start;gap:8px;padding:11px;border:1px dashed var(--border-strong);border-radius:10px;background:var(--surface-2)}
.tweet-quoted--filtered .sensitive-filter-link{color:var(--accent);font-weight:600;text-decoration:none}
.tweet-quoted--filtered .sensitive-filter-link:hover{text-decoration:underline}
/* ---------- 译文 meta（由内联脚本插入） ---------- */
.tweet-tr-meta{position:relative;z-index:2;display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;margin-top:7px;font-size:12.5px;line-height:1.5;color:var(--fg-faint)}
.tweet-tr-meta .tweet-tr-sep{color:var(--fg-faint)}
.tweet-tr-toggle{display:inline-flex;align-items:center;height:24px;padding:0 9px;border-radius:999px;border:1px solid var(--border);background:var(--surface);color:var(--fg-muted);font-family:inherit;font-size:12px;font-weight:550;cursor:pointer;position:relative;z-index:2;white-space:nowrap}
.tweet-tr-toggle:hover{border-color:var(--accent-border);color:var(--accent);background:var(--accent-soft)}
.tweet-tr-meta--loading .tweet-tr-label{color:var(--fg-faint)}
.tweet-tr-meta--error .tweet-tr-error-text{color:#9a6700}
.tweet-tr-meta--error .tweet-tr-retry{border-color:rgba(255,173,31,.48);color:#9a6700}
.tweet-tr-meta--error .tweet-tr-retry:hover{border-color:rgba(255,173,31,.72);color:#7a5200;background:rgba(255,173,31,.10)}
@media (prefers-color-scheme:dark){.tweet-tr-meta--error .tweet-tr-error-text{color:#ffcf70}.tweet-tr-meta--error .tweet-tr-retry{border-color:rgba(255,173,31,.4);color:#ffcf70}}

/* ---------- profile ---------- */
.profile{background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);overflow:hidden}
.profile-banner{display:block;height:148px;background:linear-gradient(125deg,var(--banner-a),var(--banner-b) 62%,var(--surface-2))}
.profile-banner img{display:block;width:100%;height:100%;object-fit:cover}
.profile-body{padding:0 18px 18px}
.profile-avatar{display:block;width:78px;height:78px;border-radius:50%;border:4px solid var(--surface);background:var(--surface-3);object-fit:cover;margin-top:-40px;position:relative}
.profile-avatar-fallback{display:grid;place-items:center;width:78px;height:78px;border-radius:50%;border:4px solid var(--surface);background:var(--accent-soft);color:var(--accent);font-size:28px;font-weight:700;margin-top:-40px;text-transform:uppercase;position:relative}
.profile-name{margin:11px 0 0;font-size:20px;font-weight:700;letter-spacing:-.012em;display:flex;align-items:center;gap:5px;flex-wrap:wrap;line-height:1.3}
.profile-handle{margin:2px 0 0;color:var(--fg-faint);font-size:14px}
.profile-bio{margin:12px 0 0;font-size:14.5px;line-height:1.56;white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word}
.profile-bio a{color:var(--accent)}
.profile-meta{display:flex;flex-wrap:wrap;gap:6px 14px;margin:12px 0 0;padding:0;list-style:none;color:var(--fg-muted);font-size:13.5px}
.profile-meta li{display:inline-flex;align-items:center;gap:5px;min-width:0}
.profile-meta svg{width:15px;height:15px;fill:currentColor;opacity:.75;flex:0 0 auto}
.profile-meta a{color:var(--accent)}
.profile-stats{display:flex;flex-wrap:wrap;gap:4px 18px;margin:13px 0 0;font-size:13.5px;color:var(--fg-muted)}
.profile-stats b{color:var(--fg);font-weight:650;font-variant-numeric:tabular-nums}
.profile-empty{margin-top:20px}
/* ---------- search ---------- */
.search-form{display:flex;gap:8px;align-items:center;position:relative}
.search-form .input{padding-left:40px}
.search-icon{position:absolute;left:15px;top:50%;transform:translateY(-50%);width:17px;height:17px;fill:var(--fg-faint);pointer-events:none}
.search-box{margin:0 0 4px}
.tabs{display:flex;gap:4px;margin:14px 0 12px;border-bottom:1px solid var(--border)}
.tab{padding:10px 14px;font-size:13.5px;font-weight:600;color:var(--fg-faint);border-bottom:2px solid transparent;margin-bottom:-1px;border-radius:8px 8px 0 0;letter-spacing:.01em}
.tab:hover{color:var(--fg);background:var(--surface-2);text-decoration:none}
.tab.is-active{color:var(--fg);border-bottom-color:var(--accent)}
.result-meta{margin:0 4px 10px;color:var(--fg-faint);font-size:12.5px;line-height:1.5}
.notice{display:flex;gap:10px;align-items:flex-start;margin:12px 0 4px;padding:12px 14px;border-radius:12px;border:1px solid var(--border);background:var(--surface);font-size:13.5px;line-height:1.55;color:var(--fg-muted)}
.notice p{margin:0}
.notice p + p{margin-top:6px}
.notice code{padding:1px 5px;border-radius:5px;background:var(--surface-2);border:1px solid var(--border);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12.5px;color:var(--fg)}
.notice-icon{flex:0 0 auto;display:grid;place-items:center;width:20px;height:20px;margin-top:1px}
.notice-icon svg{width:16px;height:16px;fill:currentColor}
.notice--warning{border-color:rgba(255,173,31,.38);background:rgba(255,173,31,.08);color:var(--fg)}
.notice--warning .notice-icon{color:#b26a00}
.notice--info{border-color:var(--accent-border);background:var(--accent-soft);color:var(--fg)}
.notice--info .notice-icon{color:var(--accent)}
.notice a{color:var(--accent)}
@media (prefers-color-scheme:dark){.notice--warning{border-color:rgba(255,173,31,.30);background:rgba(255,173,31,.10)}.notice--warning .notice-icon{color:#ffcf70}}
.result-meta b{color:var(--fg-muted);font-weight:600}
.load-more{display:flex;justify-content:center;margin:18px 0 0}
.load-more a{display:inline-flex;align-items:center;gap:6px;height:40px;padding:0 20px;border-radius:999px;border:1px solid var(--border-strong);background:var(--surface);color:var(--fg);font-size:13.5px;font-weight:600}
.load-more a:hover{background:var(--surface-2);text-decoration:none}
.load-more svg{width:14px;height:14px;fill:currentColor;opacity:.7}
/* ---------- error ---------- */
.error-page{display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;min-height:50vh;padding:44px 6px}
.error-code{margin:0;font-size:clamp(56px,16vw,88px);font-weight:750;letter-spacing:-.045em;line-height:1;color:var(--fg);font-variant-numeric:tabular-nums}
.error-title{margin:16px 0 0;font-size:18px;font-weight:650;letter-spacing:-.01em}
.error-message{margin:8px 0 0;color:var(--fg-muted);font-size:14.5px;line-height:1.6;max-width:42ch;overflow-wrap:anywhere}
.error-extra{margin-top:16px;font-size:13.5px;color:var(--fg-muted)}
.error-actions{display:flex;flex-wrap:wrap;gap:10px;justify-content:center;margin-top:24px}
/* ---------- 卡片整卡可点（list / reply） ---------- */
.tweet a.tweet-hit{position:absolute;inset:0;z-index:1;display:block;border-radius:inherit}
.tweet a.tweet-hit:focus-visible{outline:2px solid var(--accent);outline-offset:-3px}
.tweet a:not(.tweet-hit),.tweet button,.tweet video,.tweet .media,.tweet .tweet-stats{position:relative;z-index:2}
.tweet--list:hover,.tweet--reply:hover{background:var(--surface-2)}
.tweet--list,.tweet--reply{content-visibility:auto;contain-intrinsic-size:auto 280px}
.tweet-hit{text-decoration:none}
.stat-link{color:inherit}
.stat-link:hover{color:var(--accent);text-decoration:none}
/* ---------- API 文档页 ---------- */
.docs-hero{max-width:60ch;margin:2px 0 0;color:var(--fg-muted);font-size:14.5px;line-height:1.65}
.docs-hero code{font-family:var(--font-mono);font-size:13px}
.docs-section{margin-top:24px}
.docs-section h2{margin:0 0 4px;font-size:15.5px;font-weight:650;letter-spacing:-.01em}
.docs-section .section-desc{margin:0 0 12px;color:var(--fg-faint);font-size:13px;line-height:1.6}
.docs-table{width:100%;border-collapse:collapse;font-size:13px}
.docs-table th,.docs-table td{text-align:left;padding:9px 10px;border-bottom:1px solid var(--border);vertical-align:top}
.docs-table th{font-size:12px;font-weight:600;color:var(--fg-faint);letter-spacing:.04em;text-transform:uppercase}
.docs-table td:first-child{white-space:nowrap}
.docs-table code,.docs-pill{font-family:var(--font-mono);font-size:12.5px}
.docs-table code{color:var(--fg)}
.docs-pill{display:inline-block;padding:1px 7px;border-radius:6px;background:var(--accent-soft);color:var(--accent);font-size:11.5px;font-weight:600;letter-spacing:.02em}
.docs-params{margin:10px 0 0;padding:0;list-style:none;font-size:13px;line-height:1.65;color:var(--fg-muted)}
.docs-params li{padding:3px 0}
.docs-params code{font-family:var(--font-mono);color:var(--fg);font-size:12.5px}
.docs-code{margin:10px 0 0;padding:12px 14px;border-radius:10px;background:var(--surface-2);border:1px solid var(--border);overflow-x:auto;font-family:var(--font-mono);font-size:12.5px;line-height:1.65;color:var(--fg);tab-size:2}
.docs-code:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.docs-note{margin:10px 0 0;padding:10px 12px;border-left:2px solid var(--accent-border);background:var(--accent-soft);border-radius:0 8px 8px 0;font-size:13px;line-height:1.6;color:var(--fg-muted)}
/* ---------- 响应式：平板 / 手机 ---------- */
@media (max-width:720px){
  .site-main{padding:12px 12px 56px}
  .header-inner{padding:0 12px;height:52px}
  .footer-inner{padding-bottom:calc(30px + env(safe-area-inset-bottom))}
  .card{border-radius:14px}
  .tweet{padding:13px 12px}
  .tweet--detail{padding:15px 13px 14px}
  .tweet--detail .tweet-text{font-size:16.5px}
  .tweet-head{font-size:14px}
  .media,.media--single{border-radius:12px}
  .media--single img,video.media--single,.media--single video{max-height:78vh}
  .input{font-size:16px}
  .btn{height:44px}
  .profile-banner{height:118px}
  .profile-avatar,.profile-avatar-fallback{width:68px;height:68px;margin-top:-34px}
  .profile-body{padding:0 15px 16px}
  .stat{gap:5px}
  .docs-table th,.docs-table td{padding:8px 6px}
  .docs-table td:first-child{white-space:normal}
  .docs-code{font-size:11.5px;white-space:pre-wrap;overflow-wrap:anywhere}
  .docs-hero{font-size:13.5px}
}
@media (max-width:420px){
  .site-main{padding:10px 8px 52px}
  .header-inner{padding:0 10px}
  .site-nav a{padding:0 10px;height:34px}
  .tweet--detail .tweet-stats{gap:8px 12px}
  .stat-label{display:none}
  .tweet-name{max-width:9.5em}
  .hero h1{font-size:clamp(24px,7.4vw,30px)}
  .media--2,.media--3,.media--4{aspect-ratio:auto;grid-auto-rows:1fr}
  .media--2 .media-cell,.media--3 .media-cell,.media--4 .media-cell{aspect-ratio:1/1}
}
/* 触屏：悬停效果无意义，扩大点击热区 */
@media (hover:none){
  .tweet-inner{gap:10px}
  .site-nav a{height:38px}
  .back-link{height:36px}
}
/* ---------- misc ---------- */
@media (min-width:720px){.site-main{padding:26px 0 76px}.header-inner{padding:0 2px}.footer-inner{padding:20px 2px 44px}}
@media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important;scroll-behavior:auto!important}}
@media print{.site-header,.site-footer,.site-nav,.back-link,.search-box,.load-more{display:none}.site-main{max-width:none;padding:0}body{background:#fff;color:#000}}`;

/* ============================== 转义 ============================== */
/** 把任意值转成安全的 HTML 文本。 */
export function escapeHtml(value) {
  if (value === null || value === undefined) return "";
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** 属性值转义（与文本转义同规则）。 */
export const escapeAttr = escapeHtml;

/** 仅在值非空时输出属性，避免 undefined / null 泄漏到 HTML。 */
export function attr(name, value) {
  if (value === null || value === undefined || value === "") return "";
  return " " + name + '="' + escapeAttr(value) + '"';
}

/* ============================== 数字/时间格式化 ============================== */
const numberFmt = new Intl.NumberFormat("en-US");

const RELATIVE_FMT = {
  zh: new Intl.RelativeTimeFormat("zh-CN", { numeric: "auto" }),
  en: new Intl.RelativeTimeFormat("en", { numeric: "auto" }),
};
const DATE_TIME_FMT = {
  zh: new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Asia/Shanghai",
  }),
  en: new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Asia/Shanghai",
  }),
};
const DATE_FMT = {
  zh: new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "Asia/Shanghai",
  }),
  en: new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "Asia/Shanghai",
  }),
};
const MONTH_FMT = {
  zh: new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "long", timeZone: "Asia/Shanghai" }),
  en: new Intl.DateTimeFormat("en-US", { year: "numeric", month: "long", timeZone: "Asia/Shanghai" }),
};

function trimZero(n) {
  return n.toFixed(1).replace(/\.0$/, "");
}

/**
 * 数量格式化：
 *   zh: 999 -> "999"，2150 -> "2,150"，12345 -> "1.2万"，1.2e8 -> "1.2亿"
 *   en: 999 -> "999"，2150 -> "2,150"，12345 -> "12.3K"，1.2e6 -> "1.2M"，1.2e9 -> "1.2B"
 * 字符串原样保留（例如接口已给的 "12.3K"）；null/空 返回 null（调用方据此隐藏）。
 */
export function formatCount(value, lang = "zh") {
  const l = normalizeUiLang(lang);
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "string") {
    const text = value.trim();
    if (!text) return null;
    if (/^\d+$/.test(text)) return formatCount(Number(text), l);
    return text;
  }
  const num = Number(value);
  if (!Number.isFinite(num)) return null;
  if (num < 0) return "0";
  if (l === "en") {
    if (num >= 1e9) return trimZero(num / 1e9) + "B";
    if (num >= 1e6) return trimZero(num / 1e6) + "M";
    if (num >= 1e4) return trimZero(num / 1e3) + "K";
    return numberFmt.format(num);
  }
  if (num >= 1e8) return trimZero(num / 1e8) + "亿";
  if (num >= 1e4) return trimZero(num / 1e4) + "万";
  return numberFmt.format(num);
}

/** 固定格式的绝对日期时间（按界面语言；Asia/Shanghai）。 */
export function formatDateTime(iso, lang = "zh") {
  const date = toDate(iso);
  if (!date) return "";
  return DATE_TIME_FMT[normalizeUiLang(lang)].format(date);
}

/** 固定格式的绝对日期。 */
export function formatDate(iso, lang = "zh") {
  const date = toDate(iso);
  if (!date) return "";
  return DATE_FMT[normalizeUiLang(lang)].format(date);
}

/** 年月（"加入于 2024年1月" / "Joined January 2024" 里的日期部分）。 */
export function formatMonthYear(iso, lang = "zh") {
  const date = toDate(iso);
  if (!date) return "";
  return MONTH_FMT[normalizeUiLang(lang)].format(date);
}

/** ISO 时间字符串（用于 <time datetime>）。 */
export function isoString(iso) {
  const date = toDate(iso);
  return date ? date.toISOString() : "";
}

/**
 * 相对时间：
 *   zh: 刚刚 / 3分钟前 / 5小时前 / 昨天 / 3天前
 *   en: just now / 3 minutes ago / 5 hours ago / yesterday / 3 days ago
 * 超过 8 天回落到绝对日期。第二参为界面语言，第三参可传 now（测试用）。
 */
export function formatRelativeTime(iso, lang = "zh", now = Date.now()) {
  const l = normalizeUiLang(lang);
  const date = toDate(iso);
  if (!date) return "";
  const diff = date.getTime() - (now instanceof Date ? now.getTime() : Number(now));
  const abs = Math.abs(diff);
  const MINUTE = 60 * 1000;
  const HOUR = 60 * MINUTE;
  const DAY = 24 * HOUR;
  if (abs < 45 * 1000) return l === "en" ? "just now" : "刚刚";
  if (abs < HOUR) return RELATIVE_FMT[l].format(Math.round(diff / MINUTE), "minute");
  if (abs < DAY) return RELATIVE_FMT[l].format(Math.round(diff / HOUR), "hour");
  if (abs < 8 * DAY) return RELATIVE_FMT[l].format(Math.round(diff / DAY), "day");
  return DATE_FMT[l].format(date);
}

function toDate(value) {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/* ============================== URL 辅助 ============================== */
export function userHref(screenName) {
  const name = screenName === null || screenName === undefined ? "" : String(screenName).trim();
  return name ? "/u/" + encodeURIComponent(name) : "/";
}

export function statusHref(id, from) {
  const value = id === null || id === undefined ? "" : String(id).trim();
  if (!value) return "/";
  const base = "/status/" + encodeURIComponent(value);
  // from 只接受站内相对路径，避免被当成开放重定向
  if (typeof from === "string" && from.startsWith("/") && !from.startsWith("//")) {
    return base + "?from=" + encodeURIComponent(from);
  }
  return base;
}

export function searchHref(query, product, cursor) {
  const params = new URLSearchParams();
  if (query !== null && query !== undefined && String(query) !== "") params.set("q", String(query));
  if (product) params.set("f", String(product).toLowerCase() === "top" ? "top" : "latest");
  if (cursor) params.set("cursor", String(cursor));
  const qs = params.toString();
  return "/search" + (qs ? "?" + qs : "");
}

/* ============================== 隐藏敏感内容的兜底脚本 ============================== */
const BACK_SCRIPT =
  "<script>(function(){document.addEventListener('click',function(event){" +
  "var link=event.target.closest('[data-back]');" +
  "if(!link)return;" +
  "try{var ref=document.referrer;" +
  // 同站来源才用 history.back()（保留列表滚动位置），否则走 href 里的 from
  "if(ref&&ref.indexOf(location.origin)===0){event.preventDefault();history.back();}" +
  "}catch(e){}" +
  "});})();</script>";

/* ============================== 页面外壳 ============================== */
/**
 * 渲染完整 HTML 文档。
 * @param {{title?: string, description?: string, body?: string, nav?: 'home'|'search'|'docs'|'',
 *          lang?: 'zh'|'en', tr?: string, bodyClass?: string, scripts?: string, head?: string,
 *          translate?: boolean}} options
 *   - lang: 界面语言（默认 zh），决定 <html lang> 与全部 UI 文案
 *   - tr:   翻译目标语言（默认 zh），注入 window.__XP_I18N__，供译文脚本使用
 *   - translate: 是否输出译文懒加载脚本；缺省按 body 是否含 data-tr-text 自动判断（只输出一次）
 */
export function renderLayout(options = {}) {
  const lang = normalizeUiLang(options.lang);
  const tr = normalizeTrLang(options.tr);
  const title = options.title || "";
  const body = options.body || "";
  const nav = options.nav || "";
  const description = options.description || t(lang, "layout.description");
  const documentTitle = title ? title + " · " + SITE_NAME : SITE_NAME + " · " + t(lang, "site.tagline");
  const htmlLang = lang === "en" ? "en" : "zh-CN";
  const ogLocale = lang === "en" ? "en_US" : "zh_CN";
  const current = function (key) {
    return nav === key ? ' aria-current="page"' : "";
  };
  // 译文脚本只在含帖子正文的页面输出一次；不支持 IO 的环境会退化为全部排队
  const needsTranslate =
    options.translate === undefined ? body.indexOf("data-tr-text") !== -1 : Boolean(options.translate);
  const translateScript = needsTranslate ? renderTranslateScript(lang) : "";
  const needsPlayer =
    options.player === undefined ? body.indexOf("data-xp-player") !== -1 : Boolean(options.player);
  const playerScript = needsPlayer ? renderPlayerScript(lang) : "";

  return `<!DOCTYPE html>
<html lang="${htmlLang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${escapeHtml(documentTitle)}</title>
<meta name="description" content="${escapeAttr(description)}">
<meta name="color-scheme" content="light dark">
<meta name="theme-color" media="(prefers-color-scheme: light)" content="#f5f7f8">
<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#08090a">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${escapeAttr(SITE_NAME)}">
<meta property="og:locale" content="${ogLocale}">
<meta property="og:title" content="${escapeAttr(documentTitle)}">
<meta property="og:description" content="${escapeAttr(description)}">
<meta name="twitter:card" content="summary">
<meta name="robots" content="noindex, nofollow">
<style>
${CSS_TOKENS}
${CSS}
</style>
${options.head || ""}
${i18nConfigScript(lang, tr)}
</head>
<body${attr("class", options.bodyClass || "")}>
<a class="skip-link" href="#main">${escapeHtml(t(lang, "layout.skip"))}</a>
<header class="site-header">
  <div class="header-inner">
    <a class="brand" href="/" aria-label="${escapeAttr(t(lang, "layout.brandAria", { site: SITE_NAME }))}">
      <span class="brand-mark" aria-hidden="true">X</span>
      <span class="brand-name">Proxy</span>
    </a>
    <nav class="site-nav" aria-label="${escapeAttr(t(lang, "layout.navAria"))}">
      <a href="/"${current("home")}>${escapeHtml(t(lang, "nav.home"))}</a>
      <a href="/search"${current("search")}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10.25 3.75a6.5 6.5 0 1 0 4.06 11.58l4.06 4.05 1.41-1.41-4.05-4.06a6.5 6.5 0 0 0-5.48-10.16zm0 2a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9z"/></svg>${escapeHtml(t(lang, "nav.search"))}</a>
      <a href="/docs"${current("docs")}>${escapeHtml(t(lang, "nav.docs"))}</a>
    </nav>
  </div>
</header>
<main id="main" class="site-main">
${body}
</main>
<footer class="site-footer">
  <div class="footer-inner">
    <p>${escapeHtml(t(lang, "layout.footerNote", { site: SITE_NAME }))}</p>
    <p><a href="/">${escapeHtml(t(lang, "nav.home"))}</a> · <a href="/search">${escapeHtml(t(lang, "nav.search"))}</a> · <a href="/docs">${escapeHtml(t(lang, "nav.apiDocs"))}</a> · <a href="/health">${escapeHtml(t(lang, "nav.status"))}</a></p>
  </div>
</footer>
${BACK_SCRIPT}
${playerScript}
${translateScript}
${options.scripts || ""}
</body>
</html>`;
}
