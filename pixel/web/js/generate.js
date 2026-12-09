/** 出图：左边写要什么（「生成」一直看得见），右边上面是图（本次出图 / 以前的图），点一张就在下面整理成像素 → 存进素材库 */
import { h, api, toast, navigate, session, getPresets, generateImages } from "./util.js";
import { servicePicker, refDropZone } from "./widgets.js";
import { createCleanup } from "./cleanup.js";
import { stylePicker, styleRefsAsDataUrls } from "./styles.js";
import { icon } from "./icons.js";
import { createThings, askName, done, fold } from "./things.js";
import { isCharacterKind, formFor, genPrompt } from "/shared/gen-prompt.js";

const LS = "pp.generateForm.v1";
const SS = "pp.generateResults.v1", NOW = "pp.generateNow";
const state = { picked: null };
/** what was asked for, of pictures from before it was written down (data/raw.json) */
const asked = new Map((() => { try { return JSON.parse(sessionStorage.getItem(SS)) || []; } catch { return []; } })().map(r => [r.file, r.meta]));
/** what was drawn since this window was opened: 本次出图 (the rest is 以前的图) */
const now = new Set((() => { try { return JSON.parse(sessionStorage.getItem(NOW)) || [...asked.keys()]; } catch { return [...asked.keys()]; } })());
const drawn = files => { for (const f of files) now.add(f); try { sessionStorage.setItem(NOW, JSON.stringify([...now].slice(-200))); } catch { /* only not after loading the page again */ } };
let things = null;
export function leave() { things?.destroy(); things = null; }

export async function render(el) {
  leave();
  const presets = await getPresets(true);
  const saved = { ...(JSON.parse(localStorage.getItem(LS) || "{}")), ...(session.generateFrom || {}) };
  delete session.generateFrom;
  if (saved.v !== 2) delete saved.bg;   // forms saved before 12-07: background default is now transparent

  const picker = await servicePicker();
  const style = await stylePicker({ onChange: st => { applyStyle(st); refreshPrompt(); } });
  // a chosen style decides colours / outline (also after switching the kind)
  function applyStyle(st) { if (st) { if (st.colors) colors.value = st.colors; outline.checked = st.outline !== false; } }
  const kindSel = h("select", { class: "inp" }, ...presets.kinds.map(k => h("option", { value: k.id + (k.mine ? ":mine" : "") }, k.mine ? `★ ${k.name}` : k.name)));
  const subject = h("textarea", { class: "inp", rows: 3, placeholder: "要画什么？比如：一瓶冒泡的红色药水，玻璃瓶，木塞" }, saved.subject || "");
  const w = h("input", { class: "inp", type: "number", min: 4, max: 512 }), hh = h("input", { class: "inp", type: "number", min: 4, max: 512 });
  const view = h("select", { class: "inp" }, ...presets.views.map(v => h("option", { value: v.id }, v.name)));
  const bgSel = h("select", { class: "inp" }, ...presets.backgrounds.map(b => h("option", { value: b.id }, b.name)));
  const outline = h("input", { type: "checkbox" });
  const colors = h("input", { class: "inp", type: "number", min: 2, max: 64 });
  const pivot = h("select", { class: "inp" }, h("option", { value: "center" }, "中心"), h("option", { value: "bottom" }, "脚底"));
  const n = h("input", { class: "inp", type: "number", min: 1, max: 4, value: saved.n || 2, "aria-label": "一次出几张" });
  const size = h("select", { class: "inp" }, ...presets.imageSizes.map(s => h("option", { value: s }, s || "不指定")));
  size.value = saved.size ?? "1024x1024";
  const refs = refDropZone();
  const prompt = h("textarea", { class: "inp mono", rows: 6 });
  let promptDirty = false;

  const genBtn = h("button", { class: "btn primary lg" }, icon("sparkle", 16), "生成像素图");
  const statusText = h("span", {});
  const progressBar = h("div", { class: "gen-progress-bar" });
  const progressSpin = h("span", { class: "spinner" });
  const statusBox = h("div", { class: "gen-progress hidden" }, progressSpin, statusText, progressBar);
  const moreSummary = h("span", { class: "sub-fold-summary" });
  const dirtyBadge = h("span", { class: "tag accent hidden" }, "已改");
  let ac = null;

  const kind = () => {
    const [id, mine] = kindSel.value.split(":");
    return presets.kinds.find(k => k.id === id && Boolean(k.mine) === Boolean(mine)) || presets.kinds[0];
  };
  function updateMoreSummary() {
    const vName = presets.views.find(x => x.id === view.value)?.name || view.value;
    const bName = presets.backgrounds.find(x => x.id === bgSel.value)?.name?.replace(/（.*）/, "") || bgSel.value;
    const pName = pivot.value === "bottom" ? "脚底" : "中心";
    moreSummary.textContent = `${vName} · ${bName} · ${pName} · ${size.value || "自动"}`;
  }
  function applyKind(k, keep = {}) {
    const f = formFor(presets, k, keep);
    w.value = f.w; hh.value = f.h; view.value = f.view; outline.checked = f.outline; colors.value = f.colors; pivot.value = f.pivot; bgSel.value = f.bg;
    updateMoreSummary();
  }
  function buildPrompt() {
    return genPrompt(presets, kind(), { view: view.value, bg: bgSel.value, w: w.value, h: hh.value, colors: colors.value, outline: outline.checked }, { subject: subject.value, style: style.get() });
  }
  const refreshPrompt = () => { if (!promptDirty) prompt.value = buildPrompt(); };
  prompt.addEventListener("input", () => {
    promptDirty = true;
    resetBtn.classList.remove("hidden");
    dirtyBadge.classList.remove("hidden");
  });
  const resetBtn = h("button", { class: "btn sm ghost hidden", onclick: () => {
    promptDirty = false;
    resetBtn.classList.add("hidden");
    dirtyBadge.classList.add("hidden");
    refreshPrompt();
  } }, icon("refresh", 13), "按上面的设置重新生成提示词");

  if (saved.kind) kindSel.value = saved.kind;
  applyKind(kind(), saved);
  refreshPrompt();
  kindSel.addEventListener("change", () => { applyKind(kind()); applyStyle(style.get()); refreshPrompt(); });
  for (const c of [subject, w, hh, view, bgSel, outline, colors]) { c.addEventListener("input", refreshPrompt); c.addEventListener("change", refreshPrompt); }
  for (const c of [view, bgSel, pivot, size]) c.addEventListener("change", updateMoreSummary);

  let show = now.size ? "now" : "old";
  const which = h("div", { class: "seg", role: "tablist" });
  const results = h("div", { class: "thumbs gen-gallery" });
  const work = h("div", { class: "stack" }), right = h("div", { class: "gen-right" });

  function formValues() {
    return { v: 2, kind: kindSel.value, subject: subject.value, w: +w.value, h: +hh.value, view: view.value, bg: bgSel.value, outline: outline.checked, colors: +colors.value, pivot: pivot.value, n: +n.value, size: size.value };
  }

  function setGenButtonIdle() {
    genBtn.className = "btn primary lg";
    genBtn.innerHTML = "";
    genBtn.append(icon("sparkle", 16), "生成像素图");
  }

  genBtn.addEventListener("click", async () => {
    if (ac) { ac.abort(); return; }
    const pick = picker.get();
    if (!pick) return toast("先在「设置」里加 AI 服务并选好模型", "err");
    if (!subject.value.trim() && !promptDirty) return toast("先写要画什么", "err");
    localStorage.setItem(LS, JSON.stringify(formValues()));
    ac = new AbortController();
    genBtn.className = "btn danger lg";
    genBtn.innerHTML = "";
    genBtn.append(icon("stop", 14), "取消生成");
    statusBox.className = "gen-progress";
    progressSpin.classList.remove("hidden");
    progressBar.classList.remove("hidden");
    statusText.textContent = "正在发给模型… 0 秒";
    const t0 = Date.now();
    const tick = setInterval(() => { statusText.textContent = `生成中… ${Math.round((Date.now() - t0) / 1000)} 秒`; }, 500);
    try {
      const st = style.get();
      const styleRefs = await styleRefsAsDataUrls(st);
      const meta = { ...formValues(), finalPrompt: prompt.value, style: st ? { id: st.id, scope: st.scope, name: st.name, palette: st.palette } : null, source: { serviceId: pick.serviceId, serviceName: pick.serviceName, model: pick.model, style: st?.name || "" } };
      const r = await generateImages({ serviceId: pick.serviceId, model: pick.model, prompt: prompt.value, n: +n.value || 1, size: size.value, refImages: [...styleRefs, ...refs.get()].slice(0, 8), note: meta,
        extra: bgSel.value === "transparent" && pick.format !== "openai-chat" ? { background: "transparent", output_format: "png" } : {}, signal: ac.signal });
      statusBox.className = "gen-progress done";
      progressSpin.classList.add("hidden");
      progressBar.classList.add("hidden");
      statusText.textContent = `出了 ${r.images.length} 张，用了 ${(r.ms / 1000).toFixed(1)} 秒${r.errors?.length ? `；有 ${r.errors.length} 次失败：${r.errors[0]}` : ""}`;
      find.value = "";
      drawn(r.images.map(i => i.file)); show = "now";
      await load();
      const first = T.items().find(x => x.file === r.images[0]?.file);
      if (first) open(first);
    } catch (e) {
      statusBox.classList.add("hidden");
      if (e.name !== "AbortError") toast(`生成失败：${e.message}`, "err");
    } finally {
      clearInterval(tick);
      ac = null;
      setGenButtonIdle();
    }
  });

  // ── every picture that was ever drawn, the newest first ──
  const find = h("input", { class: "inp", placeholder: "搜画过的图…", "data-field": "raw-search" }), moreBtn = h("button", { class: "btn sm hidden", "data-act": "raw-more", onclick: () => load(T.items().length + 48) }, "再往前看");
  const when = t => { const d = new Date(t), p2 = x => String(x).padStart(2, "0"); return `${d.getMonth() + 1}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`; }, post = (name, body) => api(`/api/things/${name}`, { method: "POST", body });
  /** (a picture nobody wrote anything down about: as the form is now) */
  const metaOf = r => r.meta || asked.get(r.file) || { ...formValues(), subject: r.name || "", finalPrompt: "", style: null, source: null };
  const bar = h("div", { class: "pick-bar hidden" }), save = l => { for (const r of l) h("a", { href: r.url, download: r.file }).click(); };
  const T = things = createThings({
    grid: results, local: true, key: r => r.file, name: r => r.name || asked.get(r.file)?.subject || "没写描述的图",
    box: right,
    card: r => { const m = r.meta || asked.get(r.file), on = state.picked === r.file; return [h("div", { class: "pic checker" }, h("img", { src: r.url, loading: "lazy", draggable: "false" }), on ? h("span", { class: "thumb-badge gen-now" }, "正在整理") : ""),
      [h("div", { class: "thumb-meta" }, m?.w ? h("span", { class: "tag mono" }, `${m.w}×${m.h}`) : null, h("span", { class: "muted xs" }, when(r.at))), h("div", { class: "thing-btns" }, h("button", { type: "button", class: "btn sm", "data-act": "card-open", title: "在下面调好再存（点图也行）", onclick: () => open(r) }, "整理"), h("button", { type: "button", class: "btn sm", "data-act": "card-keep", title: "自动整理，直接存进素材库", onclick: () => keep([r]) }, "直接存"))]]; },
    open: r => open(r),
    rename: async (r, name) => { const was = (await post("raw", { do: "name", file: r.file, name })).before; r.name = name; done(`改名叫「${name}」了`, async () => { await post("raw", { do: "name", file: r.file, name: was }); await load(); }); return true; },
    remove: async l => {
      const keys = [], used = new Set();
      try { for (const r of l) { const x = await post("raw", { do: "remove", file: r.file }); keys.push(x.key); for (const u of x.used) used.add(u); if (state.picked === r.file) { state.picked = null; work.innerHTML = ""; right.classList.remove("working"); } } } catch (e) { toast(`没删掉：${e.message}`, "err"); }
      await load();
      if (keys.length) done(`删掉了 ${keys.length} 张图${used.size ? `。「${[...used].slice(0, 3).join("」「")}」重新切的时候要用它` : ""}`, async () => { const b = await post("restore", { keys }); await load(); if (b.failed.length) throw new Error(b.failed[0].error); });
    },
    more: l => [...(l.length === 1 ? [{ label: "整理成像素", icon: "sliders", act: "raw-open", run: () => open(l[0]) }, { label: "照这个再出一张", icon: "sparkle", act: "raw-again", run: () => { const m = metaOf(l[0]); session.generateFrom = m; navigate("#/generate"); } }] : []),
      { label: l.length > 1 ? `自动整理，${l.length} 张都存进素材库` : "自动整理，存进素材库", icon: "library", act: "raw-keep", run: () => keep(l) }, { label: l.length > 1 ? `下载 ${l.length} 张原图` : "下载原图", icon: "download", act: "raw-save", run: () => save(l) }],
    picked: l => {
      bar.classList.toggle("hidden", !l.length);
      bar.replaceChildren(h("span", { class: "pick-count" }, `已选 ${l.length} 张`), h("button", { class: "btn sm ghost", onclick: () => T.none() }, "取消"), h("span", { class: "grow" }), h("button", { class: "btn sm primary", "data-act": "bar-keep", onclick: () => keep(l) }, icon("library", 13), "自动整理，都存进素材库"), h("button", { class: "btn sm", "data-act": "bar-save", onclick: () => save(l) }, icon("download", 13), "下载原图"), h("button", { class: "btn sm danger", "data-act": "bar-remove", onclick: () => T.remove(l) }, icon("trash", 13), "删除"));
    },
    empty: () => h("div", { class: "empty-state compact", style: { gridColumn: "1 / -1" } }, h("div", { class: "empty-state-ico" }, icon("image", 20)), h("div", { class: "empty-state-title" }, find.value.trim() ? "没找到" : show === "now" ? "这次还没有出图" : "还没有生成的图"), h("div", { class: "empty-state-desc" }, find.value.trim() ? "换个词试试。以前的图没有记下描述，搜不到。" : "在左边填好描述，点「生成像素图」，出的图都在这里，以后也找得到。"))
  });
  async function load(count = 24) {
    try {
      // (本次: those few; 以前的: the pages of all without them)
      const r = await api(`/api/things/raws?n=${show === "now" ? 200 : Math.min(200, count + now.size)}&q=${encodeURIComponent(find.value.trim())}`);
      if (things !== T) return;
      const mine = r.items.filter(i => now.has(i.file)), rest = r.items.filter(i => !now.has(i.file)).slice(0, count), old = Math.max(0, r.total - mine.length);
      which.replaceChildren(...[["now", "本次出图", mine.length], ["old", "以前的图", old]].map(([k, t, n]) => h("button", { type: "button", role: "tab", class: show === k ? "on" : "", "aria-selected": String(show === k), "data-seg": `gen:${k}`, onclick: () => { show = k; load(); } }, t, h("i", {}, String(n)))));
      T.show(show === "now" ? mine : rest);
      moreBtn.classList.toggle("hidden", show === "now" || rest.length >= old || r.items.length >= 200);
    } catch (e) { toast(`画过的图读不出来：${e.message}`, "err"); }
  }
  let typing = 0;
  find.addEventListener("input", () => { clearTimeout(typing); typing = setTimeout(() => load(), 250); });
  /** several at once, with what the program thinks is right; each can be cleaned up again later */
  async function keep(l) {
    const made = [], { pixelize } = await import("/shared/pixelize.js"), { loadRgba, rgbaToDataUrl } = await import("./imageio.js"), { paletteOf } = await import("/shared/character.js");
    for (const r of l) try {
      const m = metaOf(r), src = await loadRgba(r.url), p = pixelize(src.rgba, src.w, src.h, { colors: m.colors || 24 });
      made.push((await api("/api/assets", { method: "POST", body: { name: (r.name || m.subject || "图片").slice(0, 30), tags: [], kind: String(m.kind || "prop").split(":")[0], pivot: m.pivot, prompt: m.subject, finalPrompt: m.finalPrompt, source: m.source, png: rgbaToDataUrl(p.rgba, p.w, p.h), rawFile: r.file, params: { colors: m.colors || 24 }, palette: paletteOf(p.rgba).slice(0, 64) } })).asset);
    } catch (e) { toast(`有一张没存上：${e.message}`, "err"); }
    if (made.length) done(`存进素材库了：${made.length} 张`, async () => { await post("remove", { ids: made.map(a => a.id) }); return "放进回收站了"; });
  }

  async function open(r) {
    state.picked = r.file;
    r = { ...r, meta: metaOf(r) };
    for (const el of results.children) { el.querySelector(".gen-now")?.remove(); if (el.dataset.id === r.file) el.querySelector(".pic").append(h("span", { class: "thumb-badge gen-now" }, "正在整理")); }
    work.innerHTML = "";
    right.classList.add("working");
    const name = h("input", { class: "inp", value: (r.name || r.meta.subject || "未命名").slice(0, 30) });
    const tags = h("input", { class: "inp", placeholder: "空格分开，如 药水 消耗品" });
    const kindObj = presets.kinds.find(k => k.id === String(r.meta.kind || "").split(":")[0]) || {};
    const extraFields = h("div", { class: "stack-sm" },
      h("label", { class: "field" }, h("span", {}, "素材名字"), name),
      h("label", { class: "field" }, h("span", {}, "标签（空格分隔）"), tags));
    const c = await createCleanup({
      src: r.url, rawFile: r.file,
      preset: { size: [r.meta.w, r.meta.h], colors: r.meta.colors, pivot: r.meta.pivot },
      params: {
        canvas: kindObj.fill || kindObj.id === "tile" ? [r.meta.w, r.meta.h] : null,
        ...(r.meta.style?.palette?.length ? { paletteId: "custom", customPalette: r.meta.style.palette.map(c => "#" + c).join(" ") } : {})
      },
      extraFields,
      onSave: async res => {
        const { rgbaToDataUrl } = await import("./imageio.js");
        const a = (await api("/api/assets", { method: "POST", body: {
          name: name.value.trim() || "未命名", tags: tags.value.split(/\s+/).filter(Boolean),
          kind: (r.meta.kind || "").split(":")[0], pivot: r.meta.pivot, prompt: r.meta.subject, finalPrompt: r.meta.finalPrompt, source: r.meta.source,
          png: rgbaToDataUrl(res.rgba, res.w, res.h), rawFile: res.rawFile, params: res.params, palette: res.palette
        } })).asset;
        toast(`已存进素材库：${a.name}`, "ok");
        work.prepend(h("div", { class: "card ok-card row center" },
          icon("check", 16),
          h("span", { class: "grow" }, h("b", {}, `已存进素材库：${a.name}`)),
          isCharacterKind(presets, a.kind) ? h("button", { class: "btn sm", onclick: () => navigate(`#/character/${a.id}`) }, icon("character", 13), "总览与动作") : "",
          isCharacterKind(presets, a.kind) ? h("button", { class: "btn sm primary", onclick: () => navigate(`#/rig/${a.id}`) }, icon("bone", 13), "做骨骼") : "",
          h("button", { class: "btn sm", onclick: () => navigate(`#/library/${a.id}`) }, "打开素材")));
      }
    });
    work.append(h("div", { class: "card" },
      h("div", { class: "card-head" },
        icon("sliders", 14), h("h3", {}, "整理成真像素"),
        h("span", { class: "muted small grow" }, r.name || r.meta.subject || ""),
        h("button", { class: "btn ghost icon-only sm", title: "收起来", "aria-label": "收起来", "data-act": "gen-close", onclick: () => { state.picked = null; work.innerHTML = ""; right.classList.remove("working"); results.querySelector(".gen-now")?.remove(); } }, icon("close", 13))),
      c.el));
  }

  const head = (title, ...extra) => h("div", { class: "gen-group-head" }, h("span", { class: "gen-group-title" }, title), h("span", { class: "grow" }), extra);
  const f = (t, e) => h("label", { class: "field" }, h("span", {}, t), e);

  right.append(
    h("div", { class: "card" },
      h("div", { class: "card-head" }, which, h("span", { class: "grow" }), h("div", { class: "search-wrap gen-find" }, h("span", { class: "search-ico" }, icon("search", 14)), find)),
      results, h("div", { class: "row center gen-more" }, moreBtn)),
    work);
  const panel = h("div", { class: "card gen-panel" },
    h("div", { class: "gen-form" },
      h("div", { class: "gen-group" }, head("服务和风格", h("a", { class: "btn ghost sm", href: "#/settings" }, "管理服务")), picker.el, style.el),
      h("div", { class: "gen-group" },
        head("画什么", h("button", { class: "btn sm", "data-act": "save-preset", title: "把现在的尺寸、颜色数这些存下来，下次在「类型」里直接选", onclick: saveAsPreset }, icon("bookmark", 12), "存为我的预设")),
        f("类型", kindSel), h("label", { class: "field" }, h("span", {}, "画面描述（中文就行）", h("span", { class: "muted xs" }, "Ctrl+Enter 生成")), subject),
        h("div", { class: "grid3" }, f("宽（像素）", w), f("高（像素）", hh), f("颜色数", colors)),
        h("label", { class: "check" }, outline, "要 1 像素深色描边"),
        fold("gen.more", "更多画面设置", [h("div", { class: "grid2" }, f("视角", view), f("背景", bgSel)), h("div", { class: "grid2" }, f("轴心", pivot), f("模型出图尺寸", size))], { open: innerHeight >= 860, side: moreSummary })),
      h("div", { class: "gen-group" }, refs.el, fold("gen.prompt", "发给模型的提示词", [prompt, resetBtn], { side: dirtyBadge, cls: "prompt-box" }))),
    h("div", { class: "gen-footer" },
      statusBox,
      h("div", { class: "gen-cta-row" }, h("label", { class: "gen-count-field", title: "一次出几张" }, h("span", {}, "张数"), n), genBtn)));
  panel.addEventListener("keydown", e => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.isComposing && !ac) { e.preventDefault(); genBtn.click(); } });
  el.append(h("div", { class: "split gen" }, panel, right), bar);

  await load();
  { const r = state.picked && T.items().find(x => x.file === state.picked); if (r) open(r); else state.picked = null; }

  async function saveAsPreset() {
    const nm = await askName("预设叫什么？", `${kind().name.replace(/^★ /, "")} ${w.value}×${hh.value}`);
    if (!nm) return;
    const k = kind();
    const mine = (await getPresets(true)).myKinds;
    mine.push({ id: `my_${Date.now().toString(36)}`, name: nm, size: [+w.value, +hh.value], view: view.value, outline: outline.checked, colors: +colors.value, pivot: pivot.value, bg: bgSel.value, hint: k.hint || "" });
    await api("/api/presets/mine", { method: "PUT", body: { kinds: mine } });
    toast("存好了，在「素材类型」里能选到（带 ★）", "ok");
    navigate("#/generate");
  }
}

export { isCharacterKind };
