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
