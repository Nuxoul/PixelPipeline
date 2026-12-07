/** 出图：描述 + 预设 → AI 出图 → 挑一张 → 整理成像素 → 存进素材库 */
import { h, api, toast, navigate, session, getPresets, generateImages } from "./util.js";
import { servicePicker, refDropZone } from "./widgets.js";
import { createCleanup } from "./cleanup.js";

const LS = "pp.generateForm.v1";
const state = { results: [], picked: null }; // survives page switches until reload

export async function render(el) {
  const presets = await getPresets(true);
  const saved = { ...(JSON.parse(localStorage.getItem(LS) || "{}")), ...(session.generateFrom || {}) };
  delete session.generateFrom;

  const picker = await servicePicker();
  const kindSel = h("select", { class: "inp" }, ...presets.kinds.map(k => h("option", { value: k.id + (k.mine ? ":mine" : "") }, k.mine ? `★ ${k.name}` : k.name)));
  const subject = h("textarea", { class: "inp", rows: 3, placeholder: "要画什么？比如：一瓶冒泡的红色药水，玻璃瓶，木塞" }, saved.subject || "");
  const w = h("input", { class: "inp", type: "number", min: 4, max: 512 }), hh = h("input", { class: "inp", type: "number", min: 4, max: 512 });
  const view = h("select", { class: "inp" }, ...presets.views.map(v => h("option", { value: v.id }, v.name)));
  const bgSel = h("select", { class: "inp" }, ...presets.backgrounds.map(b => h("option", { value: b.id }, b.name)));
  const outline = h("input", { type: "checkbox" });
  const colors = h("input", { class: "inp", type: "number", min: 2, max: 64 });
  const pivot = h("select", { class: "inp" }, h("option", { value: "center" }, "中心"), h("option", { value: "bottom" }, "脚底"));
  const n = h("input", { class: "inp", type: "number", min: 1, max: 4, value: saved.n || 2 });
  const size = h("select", { class: "inp" }, ...presets.imageSizes.map(s => h("option", { value: s }, s || "不指定")));
  size.value = saved.size ?? "1024x1024";
  const refs = refDropZone();
  const prompt = h("textarea", { class: "inp mono", rows: 6 });
  let promptDirty = false;
  const genBtn = h("button", { class: "btn primary" }, "生成");
  const status = h("span", { class: "muted small" });
  let ac = null;

  const kind = () => {
    const [id, mine] = kindSel.value.split(":");
    return presets.kinds.find(k => k.id === id && Boolean(k.mine) === Boolean(mine)) || presets.kinds[0];
  };
  function applyKind(k, keep = {}) {
    w.value = keep.w ?? k.size?.[0] ?? 32; hh.value = keep.h ?? k.size?.[1] ?? 32;
    view.value = keep.view ?? k.view ?? "front";
    outline.checked = keep.outline ?? k.outline ?? true;
    colors.value = keep.colors ?? k.colors ?? 16;
    pivot.value = keep.pivot ?? k.pivot ?? "center";
    bgSel.value = keep.bg ?? k.bg ?? "magenta";
  }
  function buildPrompt() {
    const k = kind();
    const v = presets.views.find(x => x.id === view.value);
    const b = presets.backgrounds.find(x => x.id === bgSel.value);
    return presets.promptTemplate
      .replace("{subject}", subject.value.trim() || "(describe the subject)")
      .replace("{kindHint}", k.hint || "")
      .replace("{view}", v?.prompt || "")
      .replace("{w}", w.value).replace("{h}", hh.value)
      .replace("{colors}", colors.value)
      .replace("{outline}", outline.checked ? "1-pixel dark outline around the subject" : "No outline")
      .replace("{bg}", b?.prompt || "solid flat magenta (#FF00FF)");
  }
  const refreshPrompt = () => { if (!promptDirty) prompt.value = buildPrompt(); };
  prompt.addEventListener("input", () => { promptDirty = true; resetBtn.classList.remove("hidden"); });
  const resetBtn = h("button", { class: "btn sm ghost hidden", onclick: () => { promptDirty = false; resetBtn.classList.add("hidden"); refreshPrompt(); } }, "按上面的设置重新生成提示词");

  if (saved.kind) kindSel.value = saved.kind;
  applyKind(kind(), saved);
  refreshPrompt();
  kindSel.addEventListener("change", () => { applyKind(kind()); refreshPrompt(); });
  for (const c of [subject, w, hh, view, bgSel, outline, colors]) { c.addEventListener("input", refreshPrompt); c.addEventListener("change", refreshPrompt); }

  const results = h("div", { class: "thumbs" });
  const work = h("div", { class: "stack" });

  function formValues() {
    return { kind: kindSel.value, subject: subject.value, w: +w.value, h: +hh.value, view: view.value, bg: bgSel.value, outline: outline.checked, colors: +colors.value, pivot: pivot.value, n: +n.value, size: size.value };
  }

  genBtn.addEventListener("click", async () => {
    if (ac) { ac.abort(); return; }
    const pick = picker.get();
    if (!pick) return toast("先在「设置」里加 AI 服务并选好模型", "err");
    if (!subject.value.trim() && !promptDirty) return toast("先写要画什么", "err");
    localStorage.setItem(LS, JSON.stringify(formValues()));
    ac = new AbortController();
    genBtn.textContent = "取消";
    const t0 = Date.now();
    const tick = setInterval(() => { status.textContent = `生成中… ${Math.round((Date.now() - t0) / 1000)} 秒`; }, 500);
    try {
      const r = await generateImages({ serviceId: pick.serviceId, model: pick.model, prompt: prompt.value, n: +n.value || 1, size: size.value, refImages: refs.get(), signal: ac.signal });
      const meta = { ...formValues(), finalPrompt: prompt.value, source: { serviceId: pick.serviceId, serviceName: pick.serviceName, model: pick.model } };
      state.results.unshift(...r.images.map(im => ({ ...im, meta })));
      status.textContent = `出了 ${r.images.length} 张，用了 ${(r.ms / 1000).toFixed(1)} 秒${r.errors?.length ? `；有 ${r.errors.length} 次失败：${r.errors[0]}` : ""}`;
      drawResults();
      open(state.results[0]);
    } catch (e) {
      status.textContent = "";
      if (e.name !== "AbortError") toast(`生成失败：${e.message}`, "err");
    } finally {
      clearInterval(tick);
      ac = null;
      genBtn.textContent = "生成";
    }
  });

  function drawResults() {
    results.innerHTML = "";
    if (!state.results.length) results.append(h("div", { class: "muted" }, "生成的图会出现在这里（这次打开期间都在；原图也都存在数据文件夹的 raw 里）。"));
    for (const r of state.results) {
      results.append(h("div", { class: `thumb ${state.picked === r ? "on" : ""}`, onclick: () => open(r) },
        h("div", { class: "pic checker" }, h("img", { src: r.url })),
        h("div", { class: "name muted" }, r.meta.subject || "（无描述）")));
    }
  }

  async function open(r) {
    state.picked = r;
    drawResults();
    work.innerHTML = "";
    const name = h("input", { class: "inp", value: (r.meta.subject || "未命名").slice(0, 30) });
    const tags = h("input", { class: "inp", placeholder: "用空格分开，比如 药水 消耗品" });
    const kindObj = presets.kinds.find(k => r.meta.kind?.startsWith(k.id)) || {};
    const extraFields = h("div", { class: "grid2" }, h("label", { class: "field" }, h("span", {}, "名字"), name), h("label", { class: "field" }, h("span", {}, "标签"), tags));
    const c = await createCleanup({
      src: r.url, rawFile: r.file,
      preset: { size: [r.meta.w, r.meta.h], colors: r.meta.colors, pivot: r.meta.pivot },
      params: { canvas: kindObj.id === "tile" ? [r.meta.w, r.meta.h] : null },
      extraFields,
      onSave: async res => {
        const { rgbaToDataUrl } = await import("./imageio.js");
        const a = (await api("/api/assets", { method: "POST", body: {
          name: name.value.trim() || "未命名", tags: tags.value.split(/\s+/).filter(Boolean),
          kind: (r.meta.kind || "").split(":")[0], pivot: r.meta.pivot, prompt: r.meta.subject, finalPrompt: r.meta.finalPrompt, source: r.meta.source,
          png: rgbaToDataUrl(res.rgba, res.w, res.h), rawFile: res.rawFile, params: res.params, palette: res.palette
        } })).asset;
        toast(`已存进素材库：${a.name}`, "ok");
        work.prepend(h("div", { class: "card ok-card row", style: { alignItems: "center" } },
          h("span", { class: "grow" }, `已存：${a.name}`),
          a.kind === "character" ? h("button", { class: "btn sm primary", onclick: () => navigate(`#/character/${a.id}`) }, "去做人物动画") : "",
          h("button", { class: "btn sm", onclick: () => navigate(`#/library/${a.id}`) }, "在素材库里看")));
      }
    });
    work.append(h("div", { class: "card" }, h("h3", {}, "整理成像素"), c.el));
  }

  el.append(h("div", { class: "split gen" },
    h("div", { class: "card stack" },
      picker.el,
      h("label", { class: "field" }, h("span", {}, "类型"), kindSel),
      h("label", { class: "field" }, h("span", {}, "描述（中文就行）"), subject),
      h("div", { class: "grid3" },
        h("label", { class: "field" }, h("span", {}, "宽（像素）"), w),
        h("label", { class: "field" }, h("span", {}, "高（像素）"), hh),
        h("label", { class: "field" }, h("span", {}, "颜色数"), colors)),
      h("div", { class: "grid3" },
        h("label", { class: "field" }, h("span", {}, "视角"), view),
        h("label", { class: "field" }, h("span", {}, "背景"), bgSel),
        h("label", { class: "field" }, h("span", {}, "轴心"), pivot)),
      h("label", { class: "check" }, outline, "要描边"),
      refs.el,
      h("div", { class: "grid2" },
        h("label", { class: "field" }, h("span", {}, "一次出几张"), n),
        h("label", { class: "field" }, h("span", {}, "出图尺寸"), size)),
      h("details", { class: "prompt-box" }, h("summary", {}, "最终提示词（发给模型的原文，可以改）"), prompt, resetBtn),
      h("div", { class: "row", style: { alignItems: "center" } }, genBtn, status),
      h("button", { class: "btn sm ghost", onclick: saveAsPreset }, "把这些设置存为我的预设")),
    h("div", { class: "stack" },
      h("div", { class: "card" }, h("h3", {}, "出的图（点一张开始整理）"), results),
      work)));
  drawResults();
  if (state.picked) open(state.picked);

  async function saveAsPreset() {
    const nm = prompt_("预设叫什么？", `${kind().name.replace(/^★ /, "")} ${w.value}×${hh.value}`);
    if (!nm) return;
    const k = kind();
    const mine = (await getPresets(true)).myKinds;
    mine.push({ id: `my_${Date.now().toString(36)}`, name: nm, size: [+w.value, +hh.value], view: view.value, outline: outline.checked, colors: +colors.value, pivot: pivot.value, bg: bgSel.value, hint: k.hint || "" });
    await api("/api/presets/mine", { method: "PUT", body: { kinds: mine } });
    toast("存好了，在「类型」里能选到（带 ★）", "ok");
    navigate("#/generate");
  }
}

const prompt_ = (q, d) => window.prompt(q, d);
