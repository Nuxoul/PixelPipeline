/** 出图：描述 + 预设 → AI 出图 → 挑一张 → 整理成像素 → 存进素材库 */
import { h, api, toast, navigate, session, getPresets, generateImages } from "./util.js";
import { servicePicker, refDropZone } from "./widgets.js";
import { createCleanup } from "./cleanup.js";
import { stylePicker, styleRefsAsDataUrls } from "./styles.js";
import { icon } from "./icons.js";
import { createThings, askName, done } from "./things.js";
import { isCharacterKind, formFor, genPrompt } from "/shared/gen-prompt.js";

const LS = "pp.generateForm.v1";
const SS = "pp.generateResults.v1";
const state = { picked: null };
/** what was asked for, of pictures from before it was written down (data/raw.json) */
const asked = new Map((() => { try { return JSON.parse(sessionStorage.getItem(SS)) || []; } catch { return []; } })().map(r => [r.file, r.meta]));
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

  const resultsCount = h("span", { class: "tag" }, "0 张");
  const results = h("div", { class: "thumbs gen-gallery" });
  const work = h("div", { class: "stack" });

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
  const T = things = createThings({
    grid: results, local: true, key: r => r.file, name: r => r.name || asked.get(r.file)?.subject || "没写描述的图",
    card: r => { const m = r.meta || asked.get(r.file), on = state.picked === r.file; return [h("div", { class: "pic checker" }, h("img", { src: r.url, loading: "lazy", draggable: "false" }), on ? h("span", { class: "thumb-badge gen-now" }, "正在整理") : ""), h("div", { class: "thumb-meta" }, m?.w ? h("span", { class: "tag mono" }, `${m.w}×${m.h}`) : null, h("span", { class: "muted xs" }, when(r.at)))]; },
    open: r => open(r),
    rename: async (r, name) => { const was = (await post("raw", { do: "name", file: r.file, name })).before; r.name = name; done(`改名叫「${name}」了`, async () => { await post("raw", { do: "name", file: r.file, name: was }); await load(); }); return true; },
    remove: async l => {
      const keys = [], used = new Set();
      try { for (const r of l) { const x = await post("raw", { do: "remove", file: r.file }); keys.push(x.key); for (const u of x.used) used.add(u); if (state.picked === r.file) { state.picked = null; work.innerHTML = ""; } } } catch (e) { toast(`没删掉：${e.message}`, "err"); }
      await load();
      if (keys.length) done(`删掉了 ${keys.length} 张图${used.size ? `。「${[...used].slice(0, 3).join("」「")}」重新切的时候要用它` : ""}`, async () => { const b = await post("restore", { keys }); await load(); if (b.failed.length) throw new Error(b.failed[0].error); });
    },
    more: l => [...(l.length === 1 ? [{ label: "整理成像素", icon: "sliders", act: "raw-open", run: () => open(l[0]) }, { label: "照这个再出一张", icon: "sparkle", act: "raw-again", run: () => { const m = metaOf(l[0]); session.generateFrom = m; navigate("#/generate"); } }] : []),
      { label: l.length > 1 ? `自动整理，${l.length} 张都存进素材库` : "自动整理，存进素材库", icon: "library", act: "raw-keep", run: () => keep(l) }, { label: l.length > 1 ? `下载 ${l.length} 张原图` : "下载原图", icon: "download", act: "raw-save", run: () => { for (const r of l) h("a", { href: r.url, download: r.file }).click(); } }],
    empty: () => h("div", { class: "empty-state compact", style: { gridColumn: "1 / -1" } }, h("div", { class: "empty-state-ico" }, icon("image", 20)), h("div", { class: "empty-state-title" }, find.value.trim() ? "没找到" : "还没有生成的图"), h("div", { class: "empty-state-desc" }, find.value.trim() ? "换个词试试。以前的图没有记下描述，搜不到。" : "在左边填好描述，点「生成像素图」，出的图都在这里，以后也找得到。"))
  });
  async function load(count = 24) {
    try { const r = await api(`/api/things/raws?n=${Math.min(200, count)}&q=${encodeURIComponent(find.value.trim())}`); if (things !== T) return; resultsCount.textContent = `${r.total} 张`; T.show(r.items); moreBtn.classList.toggle("hidden", r.items.length >= r.total || r.items.length >= 200); } catch (e) { toast(`画过的图读不出来：${e.message}`, "err"); }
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
          isCharacterKind(presets, a.kind) ? h("button", { class: "btn sm primary", onclick: () => navigate(`#/character/${a.id}`) }, icon("character", 13), "去做人物动画") : "",
          h("button", { class: "btn sm", onclick: () => navigate(`#/library/${a.id}`) }, "在素材库里看 →")));
      }
    });
    work.append(h("div", { class: "card" },
      h("div", { class: "card-head" },
        h("h3", {}, "整理成真像素"),
        h("span", { class: "muted small" }, "左侧调参数，右侧实时看效果")),
      c.el));
  }

  const groupHead = (num, title, extra = null) => h("div", { class: "gen-group-head" },
    h("span", { class: "step-num" }, num),
    h("span", { class: "gen-group-title" }, title),
    h("span", { class: "grow" }),
    extra);

  el.append(h("div", { class: "split gen" },
    h("div", { class: "card gen-panel" },
      /* 1. 选服务和风格 */
      h("div", { class: "gen-group" },
        groupHead("1", "服务与风格"),
        picker.el,
        style.el),

      /* 2. 画什么 */
      h("div", { class: "gen-group" },
        groupHead("2", "画什么"),
        h("label", { class: "field" }, h("span", {}, "素材类型"), kindSel),
        h("label", { class: "field" }, h("span", {}, "画面描述（中文就行）"), subject)),

      /* 3. 尺寸与颜色（次要参数收起） */
      h("div", { class: "gen-group" },
        groupHead("3", "尺寸与颜色"),
        h("div", { class: "grid3" },
          h("label", { class: "field" }, h("span", {}, "宽（像素）"), w),
          h("label", { class: "field" }, h("span", {}, "高（像素）"), hh),
          h("label", { class: "field" }, h("span", {}, "颜色数"), colors)),
        h("label", { class: "check" }, outline, "要 1 像素深色描边"),
        h("details", { class: "sub-fold" },
          h("summary", {},
            h("span", { class: "sub-fold-chev" }, icon("chevronDown", 13)),
            h("span", {}, "更多画面设置"),
            moreSummary),
          h("div", { class: "sub-fold-body" },
            h("div", { class: "grid2" },
              h("label", { class: "field" }, h("span", {}, "视角"), view),
              h("label", { class: "field" }, h("span", {}, "背景"), bgSel)),
            h("div", { class: "grid2" },
              h("label", { class: "field" }, h("span", {}, "轴心"), pivot),
              h("label", { class: "field" }, h("span", {}, "模型出图尺寸"), size))))),

      /* 4. 参考图 */
      h("div", { class: "gen-group" },
        groupHead("4", "参考图", h("span", { class: "muted xs" }, "可选")),
        refs.el),

      /* 5. 提示词 */
      h("div", { class: "gen-group" },
        groupHead("5", "最终提示词", dirtyBadge),
        h("details", { class: "sub-fold prompt-box" },
          h("summary", {},
            h("span", { class: "sub-fold-chev" }, icon("chevronDown", 13)),
            h("span", {}, "查看 / 手动修改发给模型的原文")),
          h("div", { class: "sub-fold-body" }, prompt, resetBtn))),

      /* 突出生成主按钮与进度区 */
      h("div", { class: "gen-footer" },
        h("div", { class: "gen-cta-row" },
          h("label", { class: "gen-count-field", title: "一次出几张" }, h("span", {}, "张数"), n),
          genBtn),
        statusBox,
        h("button", { class: "btn sm ghost block", onclick: saveAsPreset }, icon("bookmark", 13), "把这些设置存为我的预设"))),

    h("div", { class: "stack-lg" },
      h("div", { class: "card" },
        h("div", { class: "card-head" },
          h("h3", {}, "出的图"),
          resultsCount,
          h("span", { class: "grow" }),
          h("div", { class: "search-wrap gen-find" }, h("span", { class: "search-ico" }, icon("search", 14)), find)),
        results, h("div", { class: "row center gen-more" }, moreBtn)),
      work)));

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
