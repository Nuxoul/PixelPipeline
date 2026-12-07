/** 设置：AI 服务（照「添加 AI 服务」的样子）+ 我的预设 + 数据文件夹 */
import { h, api, toast, esc, getPresets } from "./util.js";

const KIND_RULES = [
  { kind: "出图", re: /(gpt-image|dall-?e|imagen|flux|banana|midjourney|\bmj[-_]|stable-?diffusion|sdxl|\bsd3|seedream|seededit|kolors|recraft|ideogram|cogview|wanx|qwen-image|jimeng|playground|[-_/]image|image[-_]?gen)/i },
  { kind: "视频", re: /(sora|veo|kling|hailuo|seedance|vidu|wan2|video)/i },
  { kind: "语音", re: /(tts|whisper|audio|speech|voice|transcri|realtime)/i },
  { kind: "向量", re: /(embed|bge-|m3e|rerank)/i }
];
const kindOf = id => KIND_RULES.find(r => r.re.test(id))?.kind || "";

let services = [];
let info = null;

export async function render(el) {
  info = await api("/api/info");
  services = (await api("/api/services")).services;
  const list = h("div", { class: "svc-list" });
  const editor = h("div", { class: "svc-editor" });
  el.append(
    h("div", { class: "split" },
      h("div", { class: "stack" },
        h("div", { class: "card" },
          h("div", { class: "row", style: { alignItems: "center", marginBottom: "8px" } }, h("h3", { style: { margin: 0 } }, "AI 服务"), h("span", { class: "grow" }), h("button", { class: "btn sm primary", onclick: () => edit(null) }, "+ 添加服务")),
          list),
        await presetsCard(),
        h("div", { class: "card" },
          h("h3", {}, "数据放在哪"),
          h("div", { class: "muted mono", style: { wordBreak: "break-all" } }, info.dataDir),
          h("div", { class: "muted", style: { marginTop: "6px" } }, "密钥、生成的原图、素材库、导出都在这个文件夹，不进 git。"),
          h("button", { class: "btn sm", style: { marginTop: "8px" }, onclick: () => api("/api/open-folder", { method: "POST", body: { relDir: "library" } }).catch(e => toast(e.message, "err")) }, "打开素材库文件夹"))),
      editor));

  function drawList(activeId) {
    list.innerHTML = "";
    if (!services.length) list.append(h("div", { class: "muted" }, "还没有服务。点「+ 添加服务」，填接口地址和密钥。"));
    for (const s of services) {
      list.append(h("div", { class: `svc-item ${s.id === activeId ? "on" : ""}`, onclick: () => edit(s) },
        h("div", {}, h("b", {}, s.name), s.hasKey ? "" : h("span", { class: "tag accent", style: { marginLeft: "6px" } }, "没填密钥")),
        h("div", { class: "muted mono small" }, s.baseUrl),
        h("div", { class: "muted small" }, `${s.format === "openai-chat" ? "Chat Completions" : "Images"} · ${s.models.length} 个模型`)));
    }
  }

  function edit(svc) {
    const isNew = !svc;
    const s = svc ? structuredClone(svc) : { id: "", name: "", baseUrl: "", format: "openai-images", models: [], extra: {}, hasKey: false };
    drawList(s.id);
    editor.innerHTML = "";
    let fetched = [];
    const name = h("input", { class: "inp", value: s.name, placeholder: "随便起，比如 lowseek 出图" });
    const url = h("input", { class: "inp mono", value: s.baseUrl, placeholder: "https://api.example.com/v1" });
    const key = h("input", { class: "inp mono", type: "password", value: "", placeholder: s.hasKey ? "已保存（留空就不改）" : "sk-..." });
    const eye = h("button", { class: "btn sm ghost", onclick: () => { key.type = key.type === "password" ? "text" : "password"; } }, "显示");
    const format = h("select", { class: "inp" }, ...info.formats.map(f => h("option", { value: f.id, selected: f.id === s.format }, f.name)));
    const extra = h("textarea", { class: "inp mono", rows: 4, placeholder: '{ "quality": "high", "background": "transparent" }' }, Object.keys(s.extra || {}).length ? JSON.stringify(s.extra, null, 2) : "");
    const advanced = h("div", { class: "hidden stack" },
      h("label", { class: "field" }, h("span", {}, "每次请求额外带的参数（JSON，可空）"), extra),
      h("div", { class: "muted small" }, "比如 gpt-image 可以加 quality、background、output_format；Chat 格式的出图模型有时要加 modalities: [\"image\",\"text\"]。"));
    const search = h("input", { class: "inp", placeholder: "搜索模型 ID…" });
    const avail = h("div", { class: "model-list" }, h("div", { class: "muted pad" }, "填好地址和密钥，点「获取列表」。"));
    const chosen = h("div", { class: "model-list" });
    const custom = h("input", { class: "inp mono", placeholder: "输入模型 ID，如 my-model-v2" });
    const fetchBtn = h("button", { class: "btn sm" }, "获取列表");
    const count = h("span", { class: "tag" }, "0");

    const drawChosen = () => {
      count.textContent = String(s.models.length);
      chosen.innerHTML = "";
      if (!s.models.length) chosen.append(h("div", { class: "muted pad" }, "还没选模型。在左边勾，或在下面手填。"));
      for (const m of s.models) chosen.append(h("div", { class: "model-row" }, h("span", { class: "mono grow" }, m), kindOf(m) ? h("span", { class: "tag accent" }, kindOf(m)) : "", h("button", { class: "btn sm ghost", onclick: () => { s.models = s.models.filter(x => x !== m); drawChosen(); drawAvail(); } }, "移除")));
    };
    const drawAvail = () => {
      if (!fetched.length) return;
      const q = search.value.trim().toLowerCase();
      avail.innerHTML = "";
      const shown = fetched.filter(m => !q || m.id.toLowerCase().includes(q));
      for (const m of shown) {
        const on = s.models.includes(m.id);
        avail.append(h("label", { class: `model-row ${on ? "on" : ""}` },
          h("input", { type: "checkbox", checked: on, onchange: e => { s.models = e.target.checked ? [...s.models, m.id] : s.models.filter(x => x !== m.id); drawChosen(); drawAvail(); } }),
          h("span", { class: "mono grow" }, m.id), kindOf(m.id) ? h("span", { class: "tag accent" }, kindOf(m.id)) : "", m.owner ? h("span", { class: "muted small" }, m.owner) : ""));
      }
      if (!shown.length) avail.append(h("div", { class: "muted pad" }, "没有匹配的模型"));
    };
    search.addEventListener("input", drawAvail);
    fetchBtn.addEventListener("click", async () => {
      fetchBtn.disabled = true; fetchBtn.textContent = "获取中…";
      try {
        const r = await api("/api/services/models", { method: "POST", body: { id: s.id, baseUrl: url.value.trim(), apiKey: key.value.trim() } });
        fetched = r.models.sort((a, b) => (kindOf(a.id) === "出图" ? 0 : 1) - (kindOf(b.id) === "出图" ? 0 : 1) || a.id.localeCompare(b.id));
        drawAvail();
        toast(`取到 ${fetched.length} 个模型（出图模型排在前面）`, "ok");
      } catch (e) {
        avail.innerHTML = "";
        avail.append(h("div", { class: "err pad" }, `获取失败：${e.message}`));
      } finally { fetchBtn.disabled = false; fetchBtn.textContent = "获取列表"; }
    });
    const addCustom = () => { const v = custom.value.trim(); if (v && !s.models.includes(v)) { s.models.push(v); custom.value = ""; drawChosen(); drawAvail(); } };
    custom.addEventListener("keydown", e => { if (e.key === "Enter") addCustom(); });

    async function save() {
      let extraObj = {};
      if (extra.value.trim()) {
        try { extraObj = JSON.parse(extra.value); if (typeof extraObj !== "object" || Array.isArray(extraObj)) throw new Error(); }
        catch { return toast("「额外参数」要是 JSON 对象，比如 {\"quality\": \"high\"}", "err"); }
      }
      if (!url.value.trim()) return toast("接口地址没填", "err");
      const me = { id: s.id, name: name.value.trim() || "未命名服务", baseUrl: url.value.trim(), apiKey: key.value.trim(), format: format.value, models: s.models, extra: extraObj };
      const all = services.map(x => (x.id === s.id ? me : { ...x, apiKey: "" }));
      if (isNew) all.push(me);
      try {
        services = (await api("/api/services", { method: "PUT", body: { services: all } })).services;
        toast("已保存", "ok");
        const saved = isNew ? services.at(-1) : services.find(x => x.id === s.id);
        edit(saved);
      } catch (e) { toast(`保存失败：${e.message}`, "err"); }
    }
    async function remove() {
      if (!confirm(`删除服务「${s.name}」？`)) return;
      services = (await api("/api/services", { method: "PUT", body: { services: services.filter(x => x.id !== s.id).map(x => ({ ...x, apiKey: "" })) } })).services;
      editor.innerHTML = ""; drawList();
      toast("已删除");
    }

    editor.append(h("div", { class: "card svc-card" },
      h("div", { class: "row", style: { alignItems: "center", marginBottom: "10px" } },
        h("h3", { style: { margin: 0 } }, isNew ? "添加 AI 服务" : "编辑 AI 服务"), h("span", { class: "grow" }),
        h("button", { class: "btn sm ghost", onclick: () => advanced.classList.toggle("hidden") }, "高级设置"),
        isNew ? "" : h("button", { class: "btn sm danger", onclick: remove }, "删除"),
        h("button", { class: "btn sm primary", onclick: save }, "保存服务")),
      h("div", { class: "grid2" },
        h("label", { class: "field" }, h("span", {}, "名称"), name),
        h("label", { class: "field" }, h("span", {}, "接口地址"), url)),
      h("div", { class: "grid2", style: { marginTop: "10px" } },
        h("div", { class: "field" }, h("span", {}, "API 密钥"), h("div", { class: "row", style: { flexWrap: "nowrap" } }, key, eye)),
        h("label", { class: "field" }, h("span", {}, "接口格式"), format)),
      advanced,
      h("div", { class: "muted small", style: { margin: "8px 0" } }, "Images：gpt-image、dall-e 这类走 /images/generations（带参考图时走 /images/edits）。Chat Completions：在聊天回复里带图的模型（比如一些 Gemini 出图模型的中转）。不确定就两个都试试。"),
      h("div", { class: "models-two" },
        h("div", { class: "models-pane" },
          h("div", { class: "row", style: { alignItems: "center" } }, h("b", {}, "该服务的模型"), fetchBtn, h("span", { class: "grow" })),
          search, avail),
        h("div", { class: "models-pane" },
          h("div", { class: "row", style: { alignItems: "center" } }, h("b", {}, "模型设置"), count),
          chosen,
          h("div", { class: "field" }, h("span", {}, "自定义"), h("div", { class: "row", style: { flexWrap: "nowrap" } }, custom, h("button", { class: "btn sm", onclick: addCustom }, "+ 添加自定义模型")))))));
    drawChosen();
  }

  drawList();
  if (services.length) edit(services[0]); else edit(null);
}

async function presetsCard() {
  const p = await getPresets(true);
  const box = h("div", { class: "card" }, h("h3", {}, "我的预设"));
  const draw = () => {
    box.querySelectorAll(".preset-row, .muted").forEach(n => n.remove());
    if (!p.myKinds.length) box.append(h("div", { class: "muted" }, "在「出图」页设好尺寸、颜色数这些，点「存为我的预设」就会出现在这里。团队共用的预设在 pixel/presets/presets.json，改了提交 git 大家都有。"));
    for (const k of p.myKinds) box.append(h("div", { class: "preset-row row", style: { alignItems: "center" } },
      h("span", { class: "grow" }, `${k.name}  `, h("span", { class: "muted small" }, `${k.size?.join("×")} · ${k.colors} 色`)),
      h("button", { class: "btn sm ghost danger", onclick: async () => {
        p.myKinds = p.myKinds.filter(x => x !== k);
        Object.assign(p, await api("/api/presets/mine", { method: "PUT", body: { kinds: p.myKinds } }));
        draw();
      } }, "删除")));
  };
  draw();
  return box;
}

export { esc };
