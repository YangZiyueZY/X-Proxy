/**
 * src/pages/client.js
 * 页面内联脚本（无外链）：
 *   - i18nConfigScript(lang, tr)  → window.__XP_I18N__ = {ui, tr}
 *   - renderHomeScript(lang)      → 首页「粘贴帖子链接」表单
 *   - renderTranslateScript(lang) → 帖子译文懒加载（IntersectionObserver + POST /api/translate）
 *
 * 翻译脚本设计：
 *   - 目标节点：[data-tr-text]（普通正文 .tweet-text 与引用正文 .quoted-text 都带）
 *   - 跳过条件：tweet.lang 归一化后与 tr 相等；lang 为空 / und / qme 等不跳过
 *   - 懒加载：IntersectionObserver（提前 240px），并发上限 3；不支持 IO 时退化为全部排队
 *   - 成功：正文替换为译文纯文本，节点下方插入 meta（译自 xx · 显示原文），可来回切换
 *   - 失败：保留原文，插入琥珀色提示 + 重试
 *   - 请求超时 15s；网络错误 / 非 JSON / ok:false 都按失败处理
 *   - 原文 HTML（含链接）保存在内存里，切换回原文时恢复 innerHTML
 */

import { getLangNames, normalizeTrLang, normalizeUiLang, t } from "./i18n.js";

/** 安全嵌入 <script> 的 JSON：转义 < 防止 </script> 提前闭合。 */
function jsonForScript(value) {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

/** 页面配置：window.__XP_I18N__ = { ui, tr }（每个页面都注入，翻译脚本读取它）。 */
export function i18nConfigScript(lang, tr) {
  const config = {
    ui: normalizeUiLang(lang),
    tr: normalizeTrLang(tr),
  };
  return "<script>window.__XP_I18N__=" + jsonForScript(config) + ";</script>";
}

/** 首页：粘贴帖子链接 / ID → 抽取 ID 跳转；失败时显示本地化提示。 */
export function renderHomeScript(lang) {
  const hint = t(lang, "home.scriptHint");
  return `
<script>
(function () {
  var form = document.querySelector('[data-status-form]');
  if (!form) return;
  var input = form.querySelector('input[name="url"]');
  var hint = form.querySelector('[data-status-hint]');
  var errorHint = ${jsonForScript(hint)};
  form.addEventListener('submit', function (event) {
    var value = (input && input.value ? input.value : '').trim();
    var match = value.match(/status(?:es)?[/]([0-9]{5,})/) || value.match(/^([0-9]{5,})$/);
    event.preventDefault();
    if (!match) {
      if (input) {
        input.setAttribute('aria-invalid', 'true');
        input.focus();
      }
      if (hint) hint.textContent = errorHint;
      return;
    }
    window.location.assign('/status/' + match[1]);
  });
  if (input) {
    input.addEventListener('input', function () {
      input.removeAttribute('aria-invalid');
      if (hint) hint.textContent = hint.getAttribute('data-default') || hint.textContent;
    });
  }
})();
</script>
`;
}

/**
 * 自研视频播放器脚本（每个含 [data-xp-player] 的页面输出一次）。
 * 目标：统一 4:5 舞台、播放/暂停/进度/静音/全屏/重试，并且不在首屏预加载视频。
 * 设备侧缓存控制：
 *   - video 初始无 src，点击播放才取流；
 *   - 同时最多保留 MAX_LOADED 个已加载视频，超过则释放最久未用且已暂停的源；
 *   - 离开视口 15s 后暂停并释放源，再次播放时从上次位置继续；
 *   - 同一时间只允许一个视频播放。
 */
export function renderPlayerScript(lang) {
  const l = normalizeUiLang(lang);
  const conf = {
    play: t(l, "player.play"),
    pause: t(l, "player.pause"),
    replay: t(l, "player.replay"),
    mute: t(l, "player.mute"),
    unmute: t(l, "player.unmute"),
    fullscreen: t(l, "player.fullscreen"),
    exitFullscreen: t(l, "player.exitFullscreen"),
  };
  return `
<script>
(function () {
  "use strict";
  var CONF = ${jsonForScript(conf)};
  var MAX_LOADED = 2;
  var RELEASE_DELAY = 15000;
  var players = [];
  var loaded = [];
  var observer = null;

  function fmtTime(value) {
    var s = Math.max(0, Math.floor(Number(value) || 0));
    var h = Math.floor(s / 3600);
    var m = Math.floor((s % 3600) / 60);
    var sec = s % 60;
    var mm = m < 10 ? "0" + m : String(m);
    var ss = sec < 10 ? "0" + sec : String(sec);
    return h > 0 ? h + ":" + mm + ":" + ss : m + ":" + ss;
  }

  function setLabel(node, text) {
    if (!node) return;
    node.setAttribute("aria-label", text);
    node.setAttribute("title", text);
  }

  function removeLoaded(player) {
    for (var i = 0; i < loaded.length; i += 1) {
      if (loaded[i] === player) {
        loaded.splice(i, 1);
        return;
      }
    }
  }

  function pauseOthers(except) {
    for (var i = 0; i < players.length; i += 1) {
      var p = players[i];
      if (p !== except && !p.video.paused) p.video.pause();
    }
  }

  function updatePlayLabels(p) {
    var playing = !p.video.paused && !p.video.ended;
    setLabel(p.big, p.video.ended ? CONF.replay : CONF.play);
    setLabel(p.toggle, playing ? CONF.pause : CONF.play);
    if (p.mute) setLabel(p.mute, p.video.muted ? CONF.unmute : CONF.mute);
  }

  function updateTime(p) {
    if (!p.time || !p.seek) return;
    var v = p.video;
    var d = isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
    var c = isFinite(v.currentTime) ? v.currentTime : 0;
    p.time.textContent = fmtTime(c) + " / " + fmtTime(d);
    if (!p.dragging && d > 0) {
      var ratio = Math.max(0, Math.min(1, c / d));
      p.seek.value = String(Math.round(ratio * 1000));
      p.seek.style.setProperty("--xp-seek", (ratio * 100).toFixed(2) + "%");
      p.seek.setAttribute("aria-valuetext", fmtTime(c) + " / " + fmtTime(d));
    }
  }

  function releasePlayer(p, keepResume) {
    if (!p.loaded) return;
    if (keepResume !== false) {
      try {
        var d = p.video.duration;
        var t = p.video.currentTime || 0;
        p.resume = isFinite(d) && d > 0 && t > 0.2 && t < d - 0.25 ? t : 0;
      } catch (e) {
        p.resume = 0;
      }
    } else {
      p.resume = 0;
    }
    try { p.video.pause(); } catch (e) {}
    p.video.removeAttribute("src");
    try { p.video.load(); } catch (e) {}
    p.video.preload = "none";
    p.loaded = false;
    p.pendingResume = 0;
    p.root.classList.remove("is-ready", "is-playing", "is-loading", "is-error");
    p.root.classList.add("is-paused");
    if (p.seek) p.seek.disabled = true;
    removeLoaded(p);
    updatePlayLabels(p);
    updateTime(p);
  }

  function trimLoaded(keep) {
    while (loaded.length > MAX_LOADED) {
      loaded.sort(function (a, b) { return a.loadedAt - b.loadedAt; });
      var victim = null;
      for (var i = 0; i < loaded.length; i += 1) {
        var p = loaded[i];
        if (p === keep || !p.video.paused) continue;
        victim = p;
        break;
      }
      if (!victim) break;
      releasePlayer(victim, true);
    }
  }

  function loadSource(p) {
    if (p.loaded) {
      p.loadedAt = Date.now();
      return;
    }
    p.video.preload = "auto";
    p.video.src = p.src;
    p.loaded = true;
    p.loadedAt = Date.now();
    loaded.push(p);
    trimLoaded(p);
  }

  function playPlayer(p) {
    if (!p.loaded) loadSource(p);
    pauseOthers(p);
    p.loadedAt = Date.now();
    if (p.resume > 0.2) p.pendingResume = p.resume;
    p.root.classList.remove("is-ended", "is-error");
    p.root.classList.add("is-loading");
    var ret = p.video.play();
    if (ret && typeof ret.catch === "function") {
      ret.catch(function (err) {
        if (!err || err.name === "AbortError") return;
        p.root.classList.remove("is-loading");
        if (!p.video.error) p.root.classList.add("is-paused");
      });
    }
  }

  function togglePlay(p) {
    if (p.video.paused || p.video.ended) {
      if (p.video.ended) {
        p.resume = 0;
        try { p.video.currentTime = 0; } catch (e) {}
      }
      playPlayer(p);
    } else {
      p.video.pause();
    }
  }

  function seekBy(p, delta) {
    var d = p.video.duration;
    if (!isFinite(d) || d <= 0) return;
    var next = Math.max(0, Math.min(d, (p.video.currentTime || 0) + delta));
    try { p.video.currentTime = next; } catch (e) {}
    updateTime(p);
  }

  function toggleMute(p) {
    if (!p.mute) return;
    p.video.muted = !p.video.muted;
    p.root.classList.toggle("is-muted", p.video.muted);
    updatePlayLabels(p);
  }

  function nativeFullscreen() {
    return document.fullscreenElement || document.webkitFullscreenElement || null;
  }

  function updateFullscreenUI() {
    var fauxCount = 0;
    for (var i = 0; i < players.length; i += 1) {
      var p = players[i];
      var faux = p.root.classList.contains("is-faux-fullscreen");
      if (faux) fauxCount += 1;
      var on = nativeFullscreen() === p.root || faux;
      p.root.classList.toggle("is-fullscreen", on);
      setLabel(p.full, on ? CONF.exitFullscreen : CONF.fullscreen);
    }
    document.body.classList.toggle("xp-player-locked", fauxCount > 0);
  }

  function toggleFullscreen(p) {
    if (p.root.classList.contains("is-faux-fullscreen")) {
      p.root.classList.remove("is-faux-fullscreen");
      updateFullscreenUI();
      return;
    }
    if (nativeFullscreen() === p.root) {
      if (document.exitFullscreen) document.exitFullscreen();
      else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
      return;
    }
    if (p.root.requestFullscreen) {
      var ret = p.root.requestFullscreen();
      if (ret && typeof ret.catch === "function") {
        ret.catch(function () {
          p.root.classList.add("is-faux-fullscreen");
          updateFullscreenUI();
        });
      }
      return;
    }
    if (p.root.webkitRequestFullscreen) {
      p.root.webkitRequestFullscreen();
      return;
    }
    p.root.classList.add("is-faux-fullscreen");
    updateFullscreenUI();
  }

  function cancelRelease(p) {
    if (p.releaseTimer) {
      clearTimeout(p.releaseTimer);
      p.releaseTimer = null;
    }
  }

  function scheduleRelease(p) {
    if (!p.loaded || p.releaseTimer) return;
    p.releaseTimer = setTimeout(function () {
      p.releaseTimer = null;
      if (!p.visible) releasePlayer(p, true);
    }, RELEASE_DELAY);
  }

  function makePlayer(root) {
    var video = root.querySelector("[data-xp-video]");
    var src = root.getAttribute("data-src") || "";
    if (!video || !src) return null;
    var p = {
      root: root,
      video: video,
      big: root.querySelector("[data-xp-big]"),
      toggle: root.querySelector("[data-xp-toggle]"),
      seek: root.querySelector("[data-xp-seek]"),
      time: root.querySelector("[data-xp-time]"),
      mute: root.querySelector("[data-xp-mute]"),
      full: root.querySelector("[data-xp-full]"),
      retry: root.querySelector("[data-xp-retry]"),
      src: src,
      loop: root.getAttribute("data-loop") === "1",
      loaded: false,
      loadedAt: 0,
      resume: 0,
      pendingResume: 0,
      dragging: false,
      visible: true,
      releaseTimer: null
    };
    video.preload = "none";
    if (p.loop) {
      video.loop = true;
      video.muted = true;
      root.classList.add("is-muted");
    }

    video.addEventListener("loadedmetadata", function () {
      if (p.seek) p.seek.disabled = false;
      if (p.pendingResume > 0) {
        var d = video.duration;
        var target = p.pendingResume;
        p.pendingResume = 0;
        if (isFinite(d) && target > 0 && target < d - 0.25) {
          try { video.currentTime = target; } catch (e) {}
        }
      }
      p.resume = 0;
      updateTime(p);
    });
    video.addEventListener("play", function () {
      pauseOthers(p);
      root.classList.add("is-playing");
      root.classList.remove("is-paused", "is-ended", "is-error");
      updatePlayLabels(p);
    });
    video.addEventListener("playing", function () {
      root.classList.remove("is-loading");
      root.classList.add("is-ready", "is-playing");
      updatePlayLabels(p);
    });
    video.addEventListener("pause", function () {
      if (video.ended) return;
      root.classList.remove("is-playing", "is-loading");
      root.classList.add("is-paused");
      updatePlayLabels(p);
    });
    video.addEventListener("ended", function () {
      root.classList.remove("is-playing", "is-loading");
      root.classList.add("is-ended", "is-paused");
      p.resume = 0;
      updatePlayLabels(p);
      updateTime(p);
    });
    video.addEventListener("waiting", function () {
      if (!video.paused && !video.ended) root.classList.add("is-loading");
    });
    video.addEventListener("stalled", function () {
      if (!video.paused && !video.ended) root.classList.add("is-loading");
    });
    video.addEventListener("canplay", function () {
      root.classList.remove("is-loading");
    });
    video.addEventListener("error", function () {
      if (!video.getAttribute("src")) return;
      root.classList.remove("is-loading", "is-playing");
      root.classList.add("is-error");
      if (p.seek) p.seek.disabled = true;
      updatePlayLabels(p);
    });
    video.addEventListener("timeupdate", function () { updateTime(p); });
    video.addEventListener("durationchange", function () { updateTime(p); });
    video.addEventListener("volumechange", function () {
      root.classList.toggle("is-muted", video.muted);
      updatePlayLabels(p);
    });

    if (p.big) {
      p.big.addEventListener("click", function (event) {
        event.preventDefault();
        event.stopPropagation();
        togglePlay(p);
      });
    }
    if (p.toggle) {
      p.toggle.addEventListener("click", function (event) {
        event.preventDefault();
        event.stopPropagation();
        togglePlay(p);
      });
    }
    if (p.mute) {
      p.mute.addEventListener("click", function (event) {
        event.preventDefault();
        event.stopPropagation();
        toggleMute(p);
      });
    }
    if (p.full) {
      p.full.addEventListener("click", function (event) {
        event.preventDefault();
        event.stopPropagation();
        toggleFullscreen(p);
      });
    }
    if (p.retry) {
      p.retry.addEventListener("click", function (event) {
        event.preventDefault();
        event.stopPropagation();
        root.classList.remove("is-error", "is-ended");
        if (p.loaded) releasePlayer(p, false);
        playPlayer(p);
      });
    }
    if (p.seek) {
      p.seek.addEventListener("pointerdown", function () { p.dragging = true; });
      p.seek.addEventListener("pointerup", function () { p.dragging = false; });
      p.seek.addEventListener("pointercancel", function () { p.dragging = false; });
      p.seek.addEventListener("change", function () { p.dragging = false; });
      p.seek.addEventListener("input", function () {
        var d = video.duration;
        if (!isFinite(d) || d <= 0) return;
        var ratio = Math.max(0, Math.min(1, Number(p.seek.value) / 1000));
        try { video.currentTime = ratio * d; } catch (e) {}
        p.seek.style.setProperty("--xp-seek", (ratio * 100).toFixed(2) + "%");
        if (p.time) p.time.textContent = fmtTime(ratio * d) + " / " + fmtTime(d);
      });
    }
    root.addEventListener("click", function (event) {
      var target = event.target;
      if (target && target.closest && target.closest("button,a,input")) return;
      togglePlay(p);
    });
    root.addEventListener("keydown", function (event) {
      var target = event.target;
      var tag = target && target.tagName ? target.tagName.toLowerCase() : "";
      if (tag === "input" || tag === "textarea" || tag === "select" || tag === "a") return;
      if ((event.key === " " || event.key === "Enter") && tag === "button") return;
      if (event.key === " " || event.key === "k" || event.key === "K") {
        event.preventDefault();
        togglePlay(p);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        seekBy(p, -5);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        seekBy(p, 5);
      } else if (event.key === "m" || event.key === "M") {
        event.preventDefault();
        toggleMute(p);
      } else if (event.key === "f" || event.key === "F") {
        event.preventDefault();
        toggleFullscreen(p);
      } else if (event.key === "Escape" && root.classList.contains("is-faux-fullscreen")) {
        root.classList.remove("is-faux-fullscreen");
        updateFullscreenUI();
      }
    });

    updatePlayLabels(p);
    updateTime(p);
    setLabel(p.full, CONF.fullscreen);
    return p;
  }

  function init() {
    var roots = document.querySelectorAll("[data-xp-player]");
    for (var i = 0; i < roots.length; i += 1) {
      var p = makePlayer(roots[i]);
      if (!p) continue;
      roots[i].__xpPlayer = p;
      players.push(p);
    }
    if (!players.length) return;

    document.addEventListener("fullscreenchange", updateFullscreenUI);
    document.addEventListener("webkitfullscreenchange", updateFullscreenUI);
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) return;
      for (var i = 0; i < players.length; i += 1) {
        var p = players[i];
        if (!p.video.paused) p.video.pause();
        if (p.loaded) releasePlayer(p, true);
      }
    });
    window.addEventListener("pointerup", function () {
      for (var i = 0; i < players.length; i += 1) players[i].dragging = false;
    });

    if (typeof IntersectionObserver !== "undefined") {
      observer = new IntersectionObserver(function (entries) {
        for (var j = 0; j < entries.length; j += 1) {
          var entry = entries[j];
          var p = entry.target.__xpPlayer;
          if (!p) continue;
          p.visible = entry.isIntersecting;
          if (entry.isIntersecting) {
            cancelRelease(p);
          } else {
            if (!p.video.paused) p.video.pause();
            scheduleRelease(p);
          }
        }
      }, { rootMargin: "320px 0px", threshold: 0.01 });
      for (var k = 0; k < players.length; k += 1) observer.observe(players[k].root);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
</script>
`;
}

/**
 * 帖子译文懒加载脚本。每个页面最多输出一次（layout 根据 body 是否含 data-tr-text 决定）。
 * 界面文案（加载中 / 译自 / 显示原文 / 显示译文 / 失败 / 重试）由服务端按当前界面语言注入。
 */
export function renderTranslateScript(lang) {
  const l = normalizeUiLang(lang);
  const conf = {
    loading: t(l, "tr.loading"),
    from: t(l, "tr.from"),
    showOriginal: t(l, "tr.showOriginal"),
    showTranslation: t(l, "tr.showTranslation"),
    failed: t(l, "tr.failed"),
    failedRate: t(l, "tr.failedRate"),
    retry: t(l, "tr.retry"),
    names: getLangNames(l),
  };
  return `
<script>
(function () {
  "use strict";
  var CONF = ${jsonForScript(conf)};
  var ROOT = window.__XP_I18N__ || {};
  var TR = ROOT.tr || "zh";
  var MAX_CONCURRENT = 3;
  var TIMEOUT_MS = 15000;
  var active = 0;
  var queue = [];

  /* 与 src/pages/i18n.js 的 normalizeSourceLang / src/translate.js 的 langBase 保持一致 */
  function normTag(code) {
    var s = String(code === null || code === undefined ? "" : code).trim().toLowerCase();
    if (!s || s === "und" || s === "zxx" || s === "qme" || s === "qht" || s === "qst") return "";
    if (s === "zh-tw" || s === "zh-hant" || s === "zh_hant") return "zh-TW";
    if (s === "zh-cn" || s === "zh-hans" || s === "zh_hans" || s === "zh") return "zh";
    return s.split(/[-_]/)[0];
  }

  function sourceName(code) {
    var c = normTag(code);
    if (!c) return "";
    if (CONF.names && CONF.names[c]) return CONF.names[c];
    return String(code === null || code === undefined ? "" : code).trim();
  }

  function clearNode(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function makeButton(label, className, onClick) {
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = className;
    btn.textContent = label;
    btn.addEventListener("click", onClick);
    return btn;
  }

  /* meta 插在正文之后；引用帖的正文在 .tweet-quoted 里，meta 放到引用卡之后 */
  function ensureMeta(item) {
    if (item.meta) return item.meta;
    var meta = document.createElement("div");
    meta.className = "tweet-tr-meta";
    meta.setAttribute("data-tr-meta", "");
    meta.setAttribute("role", "status");
    meta.setAttribute("aria-live", "polite");
    var host = item.el.closest ? item.el.closest(".tweet-quoted") : null;
    var target = host || item.el;
    if (target.parentNode) target.parentNode.insertBefore(meta, target.nextSibling);
    item.meta = meta;
    return meta;
  }

  function showLoading(item) {
    var meta = ensureMeta(item);
    meta.className = "tweet-tr-meta tweet-tr-meta--loading";
    clearNode(meta);
    var label = document.createElement("span");
    label.className = "tweet-tr-label";
    label.textContent = CONF.loading;
    meta.appendChild(label);
  }

  function showSuccess(item) {
    var meta = ensureMeta(item);
    meta.className = "tweet-tr-meta";
    clearNode(meta);
    var name = sourceName(item.sourceLang);
    if (name) {
      var from = document.createElement("span");
      from.className = "tweet-tr-from";
      from.textContent = CONF.from.replace("{lang}", function () { return name; });
      meta.appendChild(from);
      var sep = document.createElement("span");
      sep.className = "tweet-tr-sep";
      sep.setAttribute("aria-hidden", "true");
      sep.textContent = "·";
      meta.appendChild(sep);
    }
    var btn = makeButton(CONF.showOriginal, "tweet-tr-toggle", function () { toggle(item); });
    btn.setAttribute("aria-pressed", "false");
    meta.appendChild(btn);
  }

  function showFailure(item) {
    var meta = ensureMeta(item);
    meta.className = "tweet-tr-meta tweet-tr-meta--error";
    clearNode(meta);
    var label = document.createElement("span");
    label.className = "tweet-tr-error-text";
    label.textContent = item.reason === "rate_limited" ? CONF.failedRate : CONF.failed;
    meta.appendChild(label);
    meta.appendChild(makeButton(CONF.retry, "tweet-tr-toggle tweet-tr-retry", function () { retry(item); }));
  }

  function applyTranslation(item) {
    item.showingOriginal = false;
    item.el.textContent = item.translation;
    item.el.classList.add("is-translated");
  }

  function toggle(item) {
    if (!item.meta || !item.translation) return;
    item.showingOriginal = !item.showingOriginal;
    if (item.showingOriginal) {
      item.el.innerHTML = item.originalHtml; /* 恢复原文（含 @、# 与外链） */
      item.el.classList.remove("is-translated");
    } else {
      item.el.textContent = item.translation;
      item.el.classList.add("is-translated");
    }
    var btn = item.meta.querySelector ? item.meta.querySelector(".tweet-tr-toggle") : null;
    if (btn) {
      btn.textContent = item.showingOriginal ? CONF.showTranslation : CONF.showOriginal;
      btn.setAttribute("aria-pressed", item.showingOriginal ? "true" : "false");
    }
  }

  function retry(item) {
    if (item.state !== "failed") return;
    item.state = "idle";
    item.reason = "";
    enqueue(item);
  }

  function request(item) {
    var options = {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: item.id, text: item.text, to: TR, lang: item.lang || "" }),
    };
    var timer = null;
    if (typeof AbortController !== "undefined") {
      var controller = new AbortController();
      options.signal = controller.signal;
      timer = setTimeout(function () {
        try { controller.abort(); } catch (e) {}
      }, TIMEOUT_MS);
    }
    return fetch("/api/translate", options)
      .then(function (res) {
        return res.text().then(function (raw) {
          var data = null;
          try { data = raw ? JSON.parse(raw) : null; } catch (e) { data = null; }
          if (data && data.ok === true && typeof data.text === "string" && data.text !== "") {
            return { ok: true, text: data.text, sourceLang: data.sourceLang ? String(data.sourceLang) : "" };
          }
          var reason = data && data.reason ? String(data.reason) : (res.status === 429 ? "rate_limited" : "unavailable");
          return { ok: false, reason: reason };
        });
      })
      .catch(function () {
        return { ok: false, reason: "unavailable" };
      })
      .then(function (result) {
        if (timer) clearTimeout(timer);
        return result;
      });
  }

  function start(item) {
    item.state = "loading";
    active += 1;
    showLoading(item);
    request(item).then(function (result) {
      if (result && result.ok) {
        item.translation = result.text;
        item.sourceLang = result.sourceLang || "";
        item.state = "translated";
        applyTranslation(item);
        showSuccess(item);
      } else {
        item.state = "failed";
        item.reason = result && result.reason ? result.reason : "unavailable";
        showFailure(item);
      }
      active -= 1;
      pump();
    });
  }

  function pump() {
    while (active < MAX_CONCURRENT && queue.length) {
      var item = queue.shift();
      if (!item || item.state !== "queued") continue;
      start(item);
    }
  }

  function enqueue(item) {
    if (item.state !== "idle") return;
    item.state = "queued";
    queue.push(item);
    pump();
  }

  function collect() {
    var nodes = document.querySelectorAll ? document.querySelectorAll("[data-tr-text]") : [];
    var items = [];
    for (var i = 0; i < nodes.length; i += 1) {
      var el = nodes[i];
      if (!el || !el.getAttribute) continue;
      var id = el.getAttribute("data-tweet-id") || "";
      var text = el.textContent || "";
      if (!id || !text.trim()) continue;
      /* 纯链接/纯表情/纯标点的帖子没有翻译价值，跳过（避免出现无意义的「显示原文」） */
      var bare = text
        .replace(/https?:\\/\\/\\S+/g, "")
        .replace(/[\\s\\x21-\\x2f\\x3a-\\x40\\x5b-\\x60\\x7b-\\x7e]+/g, "");
      if (!bare) continue;
      var from = normTag(el.getAttribute("data-lang") || "");
      if (from && from === normTag(TR)) continue; /* 已经是目标语言，不翻译 */
      var item = {
        el: el,
        id: id,
        text: text,
        lang: el.getAttribute("data-lang") || "",
        state: "idle",
        translation: "",
        sourceLang: "",
        reason: "",
        meta: null,
        showingOriginal: false,
        originalHtml: el.innerHTML,
      };
      el.__xpTr = item;
      items.push(item);
    }
    return items;
  }

  function init() {
    var items = collect();
    if (!items.length) return;
    if (typeof IntersectionObserver === "undefined") {
      for (var i = 0; i < items.length; i += 1) enqueue(items[i]);
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      for (var j = 0; j < entries.length; j += 1) {
        var entry = entries[j];
        if (!entry.isIntersecting) continue;
        io.unobserve(entry.target);
        var item = entry.target.__xpTr;
        if (item) enqueue(item);
      }
    }, { rootMargin: "240px 0px", threshold: 0.01 });
    for (var k = 0; k < items.length; k += 1) io.observe(items[k].el);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
</script>
`;
}