/**
 * PixelPipeline: "获取模型列表" for the upstream AI 通道配置 dialog (not part of upstream anormal-vfx-pix).
 * Adds a button + searchable list under the OpenAI / Anthropic "Model" inputs, tags non-text models,
 * and adds a plain-language hint when a connection test fails because the model can't chat.
 * When the site only takes /responses, offers a one-click switch of 接口类型 to Responses (then tests again).
 */

const KIND_RULES = [
  { kind: "出图", re: /(gpt-image|dall-?e|imagen|flux|banana|midjourney|\bmj[-_]|stable-?diffusion|sdxl|\bsd3|seedream|seededit|kolors|recraft|ideogram|cogview|wanx|qwen-image|jimeng|playground|[-_/]image|image[-_]?gen)/i },
  { kind: "视频", re: /(sora|veo|kling|hailuo|seedance|vidu|wan2|video)/i },
  { kind: "语音", re: /(tts|whisper|audio|speech|voice|transcri|realtime)/i },
  { kind: "向量", re: /(embed|bge-|m3e|rerank)/i },
  { kind: "审核", re: /moderation/i }
];

function kindOf(id) {
  for (const r of KIND_RULES) if (r.re.test(id)) return r.kind;
  return "";
}

const PANES = [
  { provider: "openai", model: "#aic-oai-model", url: "#aic-oai-url", key: "#aic-oai-key" },
  { provider: "anthropic", model: "#aic-ant-model", url: "#aic-ant-url", key: "#aic-ant-key", ver: "#aic-ant-ver" }
];

const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function warnFor(id) {
  const k = kindOf(id || "");
  if (!k) return "";
  return `「${esc(id)}」看起来是${k}模型。这里是让 AI 写特效代码用的，要选文字聊天模型（gpt、claude、deepseek、qwen、glm、gemini 之类）。出图模型以后在像素工作台里用。`;
}

function enhance(root, cfg) {
  const input = root.querySelector(cfg.model);
  if (!input || input.dataset.ppModels) return;
  input.dataset.ppModels = "1";
  const field = input.closest(".aic-field") || input.parentElement;

  const row = document.createElement("div");
  row.className = "pp-model-row";
  input.replaceWith(row);
  row.appendChild(input);
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "tbtn sm pp-model-btn";
  btn.textContent = "获取模型列表";
  row.appendChild(btn);

  const panel = document.createElement("div");
  panel.className = "pp-model-panel hidden";
  panel.innerHTML = `<div class="pp-model-top"><input class="aic-inp pp-model-search" placeholder="搜索模型…" /><span class="pp-model-count"></span></div><div class="pp-model-list"></div>`;
  field.appendChild(panel);
  const warn = document.createElement("div");
  warn.className = "pp-model-warn hidden";
  field.appendChild(warn);

  let models = [];
  const search = panel.querySelector(".pp-model-search");
  const list = panel.querySelector(".pp-model-list");
  const count = panel.querySelector(".pp-model-count");

  const updateWarn = () => {
    const w = warnFor(input.value.trim());
    warn.innerHTML = w;
    warn.classList.toggle("hidden", !w);
  };
  input.addEventListener("input", updateWarn);
  input.addEventListener("change", updateWarn);
  setTimeout(updateWarn, 0);

  const draw = () => {
    const q = search.value.trim().toLowerCase();
    const shown = models.filter(m => !q || m.id.toLowerCase().includes(q) || (m.owner || "").toLowerCase().includes(q));
    count.textContent = `${shown.length} / ${models.length}`;
    list.innerHTML = shown.map(m => {
      const k = kindOf(m.id);
      return `<button type="button" class="pp-model-item${m.id === input.value.trim() ? " on" : ""}" data-id="${esc(m.id)}"><span class="pp-model-id">${esc(m.id)}</span>${k ? `<span class="pp-model-tag">${k}</span>` : ""}${m.owner ? `<span class="pp-model-owner">${esc(m.owner)}</span>` : ""}</button>`;
    }).join("") || `<div class="pp-model-empty">没有匹配的模型</div>`;
  };
  search.addEventListener("input", draw);
  list.addEventListener("click", e => {
    const it = e.target.closest(".pp-model-item");
    if (!it) return;
    input.value = it.dataset.id;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    panel.classList.add("hidden");
  });

  btn.addEventListener("click", async () => {
    if (!panel.classList.contains("hidden") && models.length) { panel.classList.add("hidden"); return; }
    btn.disabled = true;
    btn.textContent = "获取中…";
    try {
      const body = {
        provider: cfg.provider,
        baseUrl: root.querySelector(cfg.url)?.value.trim() || "",
        apiKey: root.querySelector(cfg.key)?.value.trim() || "",
        anthropicVersion: cfg.ver ? root.querySelector(cfg.ver)?.value.trim() : undefined
      };
      const r = await fetch("/api/pp/models", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await r.json();
      if (!data.ok) throw new Error(data.error || `HTTP ${r.status}`);
      const rank = m => (kindOf(m.id) ? 1 : 0);
      models = data.models.sort((a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id));
      search.value = "";
      draw();
      panel.classList.remove("hidden");
      search.focus();
    } catch (err) {
      models = [];
      list.innerHTML = `<div class="pp-model-empty pp-model-err">获取失败：${esc(err.message)}</div>`;
      count.textContent = "";
      panel.classList.remove("hidden");
    } finally {
      btn.disabled = false;
      btn.textContent = "获取模型列表";
    }
  });
}

// plain-language hint under a failed connection test
function enhanceProbe(root) {
  const probe = root.querySelector("#aic-probe");
  if (!probe || probe.dataset.ppHint) return;
  probe.dataset.ppHint = "1";
  const hint = document.createElement("div");
  hint.className = "pp-model-warn hidden";
  probe.after(hint);
  // site turned /chat/completions off and only takes /responses → one click to switch the 接口类型 and test again
  const sw = document.createElement("div");
  sw.className = "pp-model-warn pp-api-switch hidden";
  sw.innerHTML = `<button type="button" class="tbtn sm primary" title="这个站只支持 Responses：把接口类型换成 Responses">换成 Responses 再测一次</button>`;
  hint.after(sw);
  sw.querySelector("button").addEventListener("click", () => {
    const sel = root.querySelector("#aic-oai-api");
    if (!sel) return;
    sel.value = "responses";
    sel.dispatchEvent(new Event("change", { bubbles: true }));
    sw.classList.add("hidden");
    root.querySelector("#aic-btn-test")?.click();
  });
  const check = () => {
    const text = probe.textContent || "";
    const failed = !probe.classList.contains("hidden") && /失败|error|HTTP 4\d\d/i.test(text);
    const sel = root.querySelector("#aic-oai-api");
    const wantsResponses = failed && sel && sel.value !== "responses" && !root.querySelector("#aic-pane-openai")?.classList.contains("hidden")
      && /\/responses\b|responses\s*api/i.test(text);
    sw.classList.toggle("hidden", !wantsResponses);
    let msg = "";
    if (wantsResponses) {
      msg = "";
    } else if (failed && /仅支持编程客户端|只支持编程客户端|第三方.*客户端.*不支持|only (available|supported|allowed).*(codex|claude code)/i.test(text)) {
      msg = "这个站只让 Codex、Claude Code 这类编程客户端用，别的程序直接连会被拒绝，换密钥也没用。要用它：先在你的 Codex 里配好这个站，再到上面的「本机 CLI」选 Codex CLI。";
    } else if (failed && /not supported on the chat completions|not a chat model|unsupported.*(chat|endpoint)|does not support chat|不支持.*(对话|chat)/i.test(text)) {
      msg = "这个模型不能用来聊天，所以写不了特效代码（多半是出图 / 语音 / 向量模型）。点「获取模型列表」换一个文字聊天模型。";
    } else if (failed && /HTTP 401|unauthori|invalid.*key|无效.*(令牌|密钥|key)/i.test(text)) {
      msg = "密钥不对或过期了。";
    } else if (failed && /HTTP 404/i.test(text)) {
      msg = "地址可能不对：OpenAI 兼容的地址一般以 /v1 结尾，例如 https://api.example.com/v1。";
    }
    hint.textContent = msg;
    hint.classList.toggle("hidden", !msg);
  };
  new MutationObserver(check).observe(probe, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["class"] });
}

function scan() {
  const root = document.querySelector(".aic-dialog");
  if (!root) return;
  for (const cfg of PANES) enhance(root, cfg);
  enhanceProbe(root);
}

new MutationObserver(scan).observe(document.documentElement, { childList: true, subtree: true });
scan();
