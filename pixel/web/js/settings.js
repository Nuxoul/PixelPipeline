/** 设置：左边分页 AI 服务 / 风格模板 / 我的预设 / 数据与外部 AI（#/settings?tab=styles | presets | data） */
import { h, api, toast, esc, getPresets } from "./util.js";
import { renderStyleManager } from "./styles.js";
import { createThings, done } from "./things.js";
import { icon } from "./icons.js";

const KIND_RULES = [
  { kind: "出图", re: /(gpt-image|dall-?e|imagen|flux|banana|midjourney|\bmj[-_]|stable-?diffusion|sdxl|\bsd3|seedream|seededit|kolors|recraft|ideogram|cogview|wanx|qwen-image|jimeng|playground|[-_/]image|image[-_]?gen)/i },
  { kind: "视频", re: /(sora|veo|kling|hailuo|seedance|vidu|wan2|video)/i },
  { kind: "语音", re: /(tts|whisper|audio|speech|voice|transcri|realtime)/i },
  { kind: "向量", re: /(embed|bge-|m3e|rerank)/i }
];
const kindOf = id => KIND_RULES.find(r => r.re.test(id))?.kind || "";

let services = [];
let info = null;

export async function render(el, { query } = {}) {
  info = await api("/api/info");
  services = (await api("/api/services")).services;

  const svcCountTag = h("span", { class: "tag" }, String(services.length)), styleCount = h("span", { class: "tag" }), kindCount = h("span", { class: "tag" });
  const servicesPane = h("div", { class: "set-two" }), styleBox = h("div", { class: "stack-lg" }), dataPane = h("div", { class: "stack-lg" }), kindPane = await presetsPane(kindCount);
  const PANES = { services: ["AI 服务", "sliders", servicesPane, svcCountTag], styles: ["风格模板", "palette", styleBox, styleCount], presets: ["我的预设", "bookmark", kindPane, kindCount], data: ["数据与外部 AI", "folder", dataPane, null] };
  const buttons = Object.fromEntries(Object.entries(PANES).map(([k, [t, ico, , n]]) => [k, h("button", { class: "tab-btn", type: "button", role: "tab", "data-tab": k, onclick: () => switchTab(k, true) }, icon(ico, 14), t, n)]));
  function switchTab(tab, syncUrl = false) {
    const on = PANES[tab] ? tab : "services";
    for (const [k, [, , pane]] of Object.entries(PANES)) { pane.classList.toggle("hidden", k !== on); buttons[k].classList.toggle("on", k === on); buttons[k].setAttribute("aria-selected", String(k === on)); }
    const target = on === "services" ? "#/settings" : `#/settings?tab=${on}`;
    if (syncUrl && location.hash !== target) history.replaceState(null, "", target);
  }

  const list = h("div", { class: "svc-list" });
  const editor = h("div", { class: "svc-editor" });
  servicesPane.append(
    h("div", { class: "card" },
      h("div", { class: "card-head" }, h("h3", {}, "AI 服务"), h("span", { class: "grow" }), h("button", { class: "btn sm primary", "data-act": "new-service", onclick: () => edit(null) }, icon("plus", 13), "添加服务")),
      list),
    editor);
  dataPane.append(
    h("div", { class: "card stack" },
      h("h3", {}, "数据放在哪"),
      h("div", { class: "data-path mono" }, info.dataDir),
      h("div", { class: "row center" }, h("button", { class: "btn", onclick: () => api("/api/open-folder", { method: "POST", body: { relDir: "library" } }).catch(e => toast(e.message, "err")) }, icon("folder", 13), "打开素材库文件夹"),
        h("button", { class: "btn", "data-act": "open-exports", onclick: () => api("/api/open-folder", { method: "POST", body: { relDir: "exports" } }).catch(e => toast(e.message, "err")) }, icon("folder", 13), "打开导出文件夹"),
        h("span", { class: "muted small" }, "密钥、生成的原图、素材库、导出都在这里，不进 git。"))),
    await otherAisCard() || "");

  let shown = null;   // the one in the editor
  /** keys never come to the page: the server keeps the one of a service by its id, also of one that was deleted (in memory, until the program ends) */
  const put = async f => { services = (await api("/api/services")).services; services = (await api("/api/services", { method: "PUT", body: { services: f(services).map(s => ({ ...s, apiKey: "" })) } })).services; };
  const tryTo = async f => { try { await f(); return true; } catch (e) { toast(`没做成：${e.message}`, "err"); return false; } };
  const again = id => { const s = services.find(x => x.id === id); shown = null; if (s) edit(s); else { editor.innerHTML = ""; drawList(); } };
  const T = createThings({
    grid: list, local: true, line: "y", key: s => s.id, name: s => s.name,
    make: s => h("div", { class: `svc-item ${s.id === shown ? "on" : ""}`, title: "双击改名 · 拖动换顺序 · 右键更多" },
      h("div", { class: "svc-item-top" }, h("b", { class: "grow name" }, s.name), s.hasKey ? h("span", { class: "tag ok" }, "已配密钥") : h("span", { class: "tag accent" }, "没填密钥"), h("span", { class: "dots" })),
      h("div", { class: "muted mono small" }, s.baseUrl),
      h("div", { class: "muted small" }, `${s.format === "openai-chat" ? "Chat Completions" : s.format === "openai-responses" ? "Responses" : "Images"} · ${s.models.length} 个模型`)),
    open: s => edit(s),
    rename: async (s, name) => { const was = s.name, to = n => tryTo(() => put(l => l.map(x => (x.id === s.id ? { ...x, name: n } : x)))); if (!(await to(name))) return false; again(shown); done(`改名叫「${name}」了`, async () => { await to(was); again(shown); }); return true; },
    copy: async l => { const had = new Set(services.map(s => s.id)); if (!(await tryTo(() => put(m => m.flatMap(s => (l.some(x => x.id === s.id) ? [s, { ...s, id: "", copyOf: s.id, name: `${s.name.replace(/ 副本$/, "")} 副本` }] : [s])))))) return; const made = services.filter(s => !had.has(s.id)).map(s => s.id); again(made[0]); done("复制好了，密钥也带着", async () => { await put(m => m.filter(s => !made.includes(s.id))); again(services[0]?.id); }); },
    remove: async l => { const ids = l.map(s => s.id), order = services.map(s => s.id), gone = l.map(s => structuredClone(s)); if (!(await tryTo(() => put(m => m.filter(s => !ids.includes(s.id)))))) return; again(ids.includes(shown) ? services[0]?.id : shown); done(gone.length > 1 ? `删掉了 ${gone.length} 个服务` : `删掉了服务「${gone[0].name}」`, async () => { await put(m => [...m, ...gone.filter(g => !m.some(s => s.id === g.id))].sort((a, b) => (order.indexOf(a.id) + 1 || 1e6) - (order.indexOf(b.id) + 1 || 1e6))); again(ids[0]); return services.find(s => s.id === ids[0])?.hasKey || !gone[0].hasKey ? "撤销好了" : "回来了，但密钥要再填一次"; }); },
    sort: async ids => { const was = services.map(s => s.id), to = o => tryTo(() => put(m => [...m].sort((a, b) => o.indexOf(a.id) - o.indexOf(b.id)))); if (await to(ids)) { drawList(); done("换了顺序", async () => { await to(was); drawList(); }); } },
    empty: () => h("div", { class: "empty-state compact" }, h("div", { class: "empty-state-title" }, "还没有 AI 服务"), h("div", { class: "empty-state-desc" }, "点右上角「添加服务」，填入接口地址和密钥即可开始出图。"))
  });
  function drawList() { svcCountTag.textContent = String(services.length); T.show(services); }

  function edit(svc) {
    const isNew = !svc;
    const s = svc ? structuredClone(svc) : { id: "", name: "", baseUrl: "", format: "openai-images", models: [], extra: {}, hasKey: false };
    if (shown !== (s.id || null) || T.items() !== services) { shown = s.id || null; if (T.items() !== services) drawList(); else for (const el of list.children) el.classList.toggle("on", el.dataset.id === shown); }
    editor.innerHTML = "";
    let fetched = [];
    const name = h("input", { class: "inp", value: s.name, placeholder: "随便起，比如 lowseek 出图" });
    const url = h("input", { class: "inp mono", value: s.baseUrl, placeholder: "https://api.example.com/v1" });
    const key = h("input", { class: "inp mono", type: "password", value: "", placeholder: s.hasKey ? "已保存（留空就不改）" : "sk-..." });
    const eye = h("button", { class: "btn ghost", type: "button", onclick: () => {
      const show = key.type === "password";
      key.type = show ? "text" : "password";
      eye.textContent = show ? "隐藏" : "显示";
    } }, "显示");
    const format = h("select", { class: "inp" }, ...info.formats.map(f => h("option", { value: f.id, selected: f.id === s.format }, f.name)));
    const extra = h("textarea", { class: "inp mono", rows: 4, placeholder: '{ "quality": "high", "background": "transparent" }' }, Object.keys(s.extra || {}).length ? JSON.stringify(s.extra, null, 2) : "");
    const advanced = h("div", { class: "hidden stack", style: { marginTop: "10px", padding: "12px", borderRadius: "var(--radius)", background: "var(--bg-subtle)", border: "1px solid var(--border)" } },
      h("label", { class: "field" }, h("span", {}, "每次请求额外带的参数（JSON，可空）"), extra),
      h("div", { class: "muted small" }, "比如 gpt-image 可以加 quality、background、output_format；Chat 格式的出图模型有时要加 modalities: [\"image\",\"text\"]。"));
    const search = h("input", { class: "inp", placeholder: "搜索模型 ID…" });
    const avail = h("div", { class: "model-list" }, h("div", { class: "muted pad small" }, "填好地址和密钥，点「获取列表」。"));
    const chosen = h("div", { class: "model-list" });
    const custom = h("input", { class: "inp mono", placeholder: "输入模型 ID，如 my-model-v2" });
    const fetchBtn = h("button", { class: "btn sm" }, icon("refresh", 13), "获取列表");
    const count = h("span", { class: "tag blue" }, "0");

    const drawChosen = () => {
      count.textContent = String(s.models.length);
      chosen.innerHTML = "";
      if (!s.models.length) chosen.append(h("div", { class: "muted pad small" }, "还没选模型。在左边勾，或在下面手填。"));
      for (const m of s.models) chosen.append(h("div", { class: "model-row" },
        h("span", { class: "mono grow" }, m),
        kindOf(m) ? h("span", { class: "tag accent" }, kindOf(m)) : "",
        h("button", { class: "btn xs ghost danger", onclick: () => { s.models = s.models.filter(x => x !== m); drawChosen(); drawAvail(); } }, "移除")));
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
          h("span", { class: "mono grow" }, m.id),
          kindOf(m.id) ? h("span", { class: "tag accent" }, kindOf(m.id)) : "",
          m.owner ? h("span", { class: "muted xs" }, m.owner) : ""));
      }
      if (!shown.length) avail.append(h("div", { class: "muted pad small" }, "没有匹配的模型"));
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
        avail.append(h("div", { class: "err pad small" }, `获取失败：${e.message}`));
      } finally {
        fetchBtn.disabled = false;
        fetchBtn.innerHTML = "";
        fetchBtn.append(icon("refresh", 13), "获取列表");
      }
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
    editor.append(h("div", { class: "card svc-card" },
      h("div", { class: "card-head" },
        h("h3", {}, isNew ? "添加 AI 服务" : `编辑 AI 服务：${s.name}`),
        h("span", { class: "grow" }),
        h("button", { class: "btn sm ghost", onclick: () => advanced.classList.toggle("hidden") }, icon("sliders", 13), "高级设置"),
        isNew ? "" : h("button", { class: "btn sm danger", onclick: () => T.remove([svc]) }, icon("trash", 13), "删除"),
        h("button", { class: "btn sm primary", onclick: save }, icon("check", 13), "保存服务")),
      h("div", { class: "grid2" },
        h("label", { class: "field" }, h("span", {}, "名称"), name),
        h("label", { class: "field" }, h("span", {}, "接口地址"), url)),
      h("div", { class: "grid2", style: { marginTop: "10px" } },
        h("div", { class: "field" }, h("span", {}, "API 密钥"), h("div", { class: "row center nowrap" }, key, eye)),
        h("label", { class: "field" }, h("span", {}, "接口格式"), format)),
      advanced,
      h("div", { class: "callout", style: { marginTop: "12px" } },
        icon("info", 14),
        h("span", {}, "Images：gpt-image、dall-e 这类走 /images/generations（带参考图时走 /images/edits）。Chat Completions：在聊天回复里带图的模型（比如一些 Gemini 出图模型的中转）。Responses：站点关了 /chat/completions、只收 /responses 时用（带 image_generation 工具出图）。不确定就都试试。")),
      h("div", { class: "models-two" },
        h("div", { class: "models-pane" },
          h("div", { class: "row center" }, h("b", {}, "该服务的模型"), h("span", { class: "grow" }), fetchBtn),
          search, avail),
        h("div", { class: "models-pane" },
          h("div", { class: "row center" }, h("b", {}, "已选模型"), count),
          chosen,
          h("div", { class: "field" }, h("span", {}, "手动添加模型"), h("div", { class: "row center nowrap" }, custom, h("button", { class: "btn", onclick: addCustom }, icon("plus", 13), "添加")))))));
    drawChosen();
  }

  drawList();
  if (services.length) edit(services[0]); else edit(null);

  el.append(h("div", { class: "set-page" }, h("div", { class: "card set-nav", role: "tablist", "aria-label": "设置" }, Object.values(buttons)), h("div", { class: "grow" }, Object.values(PANES).map(x => x[2]))));
  switchTab(query?.tab || "services");
  await renderStyleManager(styleBox, n => { styleCount.textContent = String(n); });
}

/** 我的预设: the list at the left, the one he clicked at the right */
async function presetsPane(count) {
  const p = await getPresets(true);
  const body = h("div", { class: "stack-sm" }), side = h("div", { class: "card hidden", "data-screen": "kind" }), box = h("div", { class: "set-two" }, h("div", { class: "card" }, h("div", { class: "card-head" }, h("h3", {}, "我的预设"), h("span", { class: "grow" }), h("a", { class: "btn sm", href: "#/generate", title: "在「出图」设好尺寸、颜色数，点「存为我的预设」" }, icon("plus", 13), "去出图存一个")), body), side);
  let shown = null;
  // (as it is now: an AI may have added one since)
  const put = async f => { p.myKinds = f((await getPresets(true)).myKinds); Object.assign(p, await api("/api/presets/mine", { method: "PUT", body: { kinds: p.myKinds } })); draw(); };
  const tryTo = async f => { try { await f(); return true; } catch (e) { toast(`没做成：${e.message}`, "err"); return false; } };
  /** one change, and the list as it was */
  const change = async (text, f) => { let was, now; if (!(await tryTo(() => put(l => { was = structuredClone(l); const next = f(l); now = new Set(next.map(k => k.id)); return next; })))) return false; done(text, () => put(l => [...was, ...l.filter(k => !now.has(k.id) && !was.some(w => w.id === k.id))])); return true; };
  const T = createThings({
    grid: body, local: true, still: true, line: "y", key: k => k.id, name: k => k.name,
    make: k => h("div", { class: `preset-row row center ${k.id === shown ? "on" : ""}`, title: "双击改名 · 拖动换顺序 · 右键更多" }, h("b", { class: "name" }, k.name), h("span", { class: "muted xs mono grow" }, `${k.size?.join("×")} · ${k.colors} 色`), h("span", { class: "dots" })),
    open: k => editKind(k), rename: (k, name) => change(`改名叫「${name}」了`, l => l.map(x => (x.id === k.id ? { ...x, name } : x))),
    copy: l => change("复制好了", m => m.flatMap(k => (l.some(x => x.id === k.id) ? [k, { ...structuredClone(k), id: `my_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, name: `${k.name.replace(/ 副本$/, "")} 副本` }] : [k]))),
    remove: l => change(l.length > 1 ? `删掉了 ${l.length} 个预设` : `删掉了预设「${l[0].name}」`, m => m.filter(k => !l.some(x => x.id === k.id))),
    sort: ids => change("换了顺序", m => [...m].sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id))),
    empty: () => h("div", { class: "muted small" }, "在「出图」页设好尺寸、颜色数这些，点「存为我的预设」就会出现在这里。团队共用的预设在 pixel/presets/presets.json，改了提交 git 大家都有。")
  });
  function editKind(k) {
    shown = k.id;
    for (const el of body.children) el.classList.toggle("on", el.dataset.id === shown);
    const num = (v, min, max) => h("input", { class: "inp", type: "number", min, max, value: v }), w = num(k.size?.[0] || 32, 4, 512), hh = num(k.size?.[1] || 32, 4, 512), c = num(k.colors || 16, 2, 64), line = h("input", { type: "checkbox", checked: k.outline !== false }), view = h("select", { class: "inp", value: k.view || "front" }, p.views.map(v => h("option", { value: v.id }, v.name))), hint = h("textarea", { class: "inp", rows: 4 }, k.hint || ""), name = h("input", { class: "inp", value: k.name, maxlength: "60" });
    const lim = (i, a, b) => Math.max(a, Math.min(b, Math.round(+i.value) || a)), f = (t, e) => h("label", { class: "field" }, h("span", {}, t), e);
    side.classList.remove("hidden");
    side.replaceChildren(h("div", { class: "card-head" }, h("h3", {}, "改预设"), h("span", { class: "grow" }), h("button", { class: "btn sm", onclick: () => T.copy([k]) }, icon("copy", 13), "复制一份"), h("button", { class: "btn sm danger", onclick: () => T.remove([k]) }, icon("trash", 13), "删除")),
      h("div", { class: "stack" }, f("名字", name), h("div", { class: "grid3" }, f("宽", w), f("高", hh), f("颜色数", c)), f("视角", view), h("label", { class: "check" }, line, "要 1 像素深色描边"), f("给模型的说明（英文更好）", hint),
        h("div", {}, h("button", { class: "btn primary", "data-act": "kind-save", onclick: () => change(`「${name.value.trim() || k.name}」改好了`, l => l.map(x => (x.id === k.id ? { ...x, name: name.value.trim() || x.name, size: [lim(w, 4, 512), lim(hh, 4, 512)], colors: lim(c, 2, 64), outline: line.checked, view: view.value, hint: hint.value.trim() } : x))) }, icon("check", 13), "保存预设"))));
  }
  function draw() { count.textContent = String(p.myKinds.length); T.show(p.myKinds); const k = p.myKinds.find(x => x.id === shown) || p.myKinds[0]; if (k) editKind(k); else { shown = null; side.classList.add("hidden"); } }
  draw();
  return box;
}

export { esc };

// ─── 让别的 AI 来用 (mcp/server.mjs) ───────────────────────────────────────────

/** how Claude Code, Codex and others are told about the workbench: texts to copy, with the real place on this computer */
async function otherAisCard() {
  if (!info.mcp) return null;
  const file = info.mcp, quoted = f => (/[\s()&]/.test(f) ? `"${f}"` : f), node = info.node || "node", q = `${quoted(node)} ${quoted(file)}`, chars = (await api("/api/assets").catch(() => ({ assets: [] }))).assets.filter(a => a.kind === "character");
  const who = chars[0]?.name || "鸣人";
  const copyBox = (id, title, where, text) => {
    const pre = h("pre", { class: "mcp-text mono", tabindex: "0" }, text);
    const b = h("button", { class: "btn sm", type: "button", "data-act": `mcp-copy-${id}` }, icon("copy", 13), "复制");
    b.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(text); } catch { const r = document.createRange(); r.selectNodeContents(pre); const s = getSelection(); s.removeAllRanges(); s.addRange(r); if (!document.execCommand("copy")) { toast("没复制上，选中那段按 Ctrl+C", "err"); return; } }
      b.replaceChildren(icon("check", 13), "复制好了");
      setTimeout(() => b.replaceChildren(icon("copy", 13), "复制"), 2000);
    });
    return h("div", { class: "mcp-one", "data-mcp": id }, h("div", { class: "row center nowrap" }, h("b", { class: "grow" }, title), b), h("div", { class: "muted small" }, where), pre);
  };
  return h("div", { class: "card stack", id: "other-ais" },
    h("h3", {}, "让别的 AI 来用"),
    h("div", { class: "text-2" }, "Claude Code、Codex、Cursor 这些 AI 可以直接操作这个工作台：看人物、做动作、加特效、烘动画、导出。装一次就行，用哪个就复制哪一段。"),
    h("div", { class: "mcp-grid" },
      copyBox("claude", "Claude Code", "打开命令行窗口，粘贴，回车", `claude mcp add --scope user pixel-workbench -- ${q}`),
      copyBox("codex", "Codex", "打开命令行窗口，粘贴，回车", `codex mcp add pixel-workbench -- ${q}`),
      copyBox("other", "Cursor 和其他", "粘贴到它的 MCP 设置里（Cursor：设置 → MCP → 新增）", JSON.stringify({ mcpServers: { "pixel-workbench": { command: node, args: [file] } } }, null, 2))),
    h("div", { class: "callout" }, icon("sparkle", 15), h("div", {}, "装好以后重新打开那个 AI，就可以这样说：", h("b", {}, `「给${who}做一个后空翻踢腿」`))),
    h("div", { class: "muted small" }, "它改了什么，这里马上会提示，能撤回；你没保存的改动不会被盖掉。它出图用的是你在「AI 服务」里填的服务，会花你的钱；它看不到密钥；它删的东西在回收站里能拿回来。"));
}
