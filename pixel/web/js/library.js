/** 素材库：列表（改名、复制、删除、标签、排序、筛选、拖图进来）+ 回收站 + 单个素材（版本、手改、重新整理、动画预览、导出） */
import { h, api, toast, navigate, session, getPresets } from "./util.js";
import { loadRgba, drawScaled, fitScale, rgbaToDataUrl } from "./imageio.js";
import { icon } from "./icons.js";
import { follow } from "./changes.js";
import { createThings } from "./things.js";
import { renameAsset, copyAssets, removeAssets, tagAssets, kindAssets, addPictures, menuLines, kindName } from "./asset-acts.js";

const fileUrl = (a, f) => `/data/library/${a.id}/${f}?t=${encodeURIComponent(a.updatedAt)}`;
const currentVersion = a => a.versions.find(v => v.v === a.current) || a.versions.at(-1);
let timers = [], unfollow = null, closing = [];

export function leave() { timers.forEach(clearInterval); timers = []; unfollow?.(); unfollow = null; for (const f of closing) f(); closing = []; }

const SORTS = { changed: ["最近改的", (a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))], made: ["最新加的", (a, b) => String(b.createdAt).localeCompare(String(a.createdAt))], name: ["名字", (a, b) => a.name.localeCompare(b.name, "zh-CN", { numeric: true })], size: ["大小", (a, b) => currentVersion(b).w * currentVersion(b).h - currentVersion(a).w * currentVersion(a).h] };

export async function render(el, { arg }) {
  leave();
  // an AI (MCP) or another window renamed, deleted, restored something: shown at once, but not under his hands
  let typed = false, again = null;
  el.addEventListener("input", () => { typed = true; });
  unfollow = follow(c => {
    if (c.reset) return again?.();
    if (!["asset", "undo", "bake", "clear", "restore"].includes(c.what) || !c.text) return;
    if (c.by === "mcp") toast(c.what === "undo" ? c.text : `AI 刚${c.text}`, "ok");
    if (again) return again();
    if (!typed && !document.querySelector(".modal-mask") && !el.querySelector(".cleanup") && c.id === arg) navigate(location.hash);
  });
  if (arg && arg !== "bin") return detail(el, arg);
  const presets = await getPresets();
  if (arg === "bin") { const { renderBin } = await import("./bin.js"), b = await renderBin(el, presets); closing.push(b.destroy); again = () => b.reload().catch(() => {}); return; }

  const F = session.library ||= { q: "", kind: "", tag: "", rig: false, anim: false, sort: localStorage.getItem("pp.librarySort") || "changed" };
  if (!SORTS[F.sort]) F.sort = "changed";
  let all = [];
  const q = h("input", { class: "inp", placeholder: "搜名字、标签、描述…", value: F.q, "data-field": "lib-search" });
  const clearSearchBtn = h("button", { class: "search-clear hidden", type: "button", title: "清空搜索", onclick: () => { q.value = F.q = ""; draw(); q.focus(); } }, icon("close", 12));
  const countTag = h("span", { class: "tag" }, "0 个"), grid = h("div", { class: "thumbs" }), bar = h("div", { class: "pick-bar hidden" }), filters = h("div", { class: "lib-filters" });
  const pickBtn = h("button", { class: "btn", "data-act": "pick" }), binBtn = h("a", { class: "btn", href: "#/library/bin", "data-act": "bin" }, icon("trash", 14), "回收站");
  const file = h("input", { type: "file", accept: "image/*", multiple: true, style: { display: "none" }, onchange: () => { const l = [...file.files]; file.value = ""; take(l); } });
  const drop = h("div", { class: "lib-drop" }, "松开就加进素材库");

  const after = async made => { await load(); if (made?.length) { if (made.some(a => !T.items().some(x => x.id === a.id))) { Object.assign(F, { q: "", kind: "", tag: "", rig: false, anim: false }); q.value = ""; draw(); } T.focus(made[0].id); } };
  const allTags = () => [...new Set(all.flatMap(a => a.tags || []))].sort((a, b) => a.localeCompare(b, "zh-CN"));
  const take = async files => { if (!files.length) return; const made = await addPictures(files, F.kind || "prop", after, presets); if (made.length) T.pick(made.map(a => a.id)); };

  const T = createThings({
    grid, key: a => a.id, name: a => a.name,
    card: a => { const v = currentVersion(a); return [h("div", { class: "pic checker" }, h("img", { src: fileUrl(a, v.file), class: "px", draggable: "false", loading: "lazy" })),
      h("div", { class: "thumb-meta" }, h("span", { class: "tag" }, kindName(presets, a.kind)), a.skeleton ? h("span", { class: "tag ok" }, "骨骼") : null, a.moves ? h("span", { class: "tag accent" }, `${a.moves} 个动作`) : h("span", { class: "tag mono" }, `${v.w}×${v.h}`), (a.tags || []).slice(0, 2).map(t => h("span", { class: "tag" }, t)))]; },
    open: a => navigate(`#/library/${a.id}`),
    rename: (a, name) => renameAsset(a, name, load), copy: l => copyAssets(l, after), remove: l => removeAssets(l, load),
    more: l => menuLines(l, load, { presets, tags: allTags() }),
    empty: () => (all.length
      ? h("div", { class: "empty-state", style: { gridColumn: "1 / -1" } }, h("div", { class: "empty-state-ico" }, icon("search", 20)), h("div", { class: "empty-state-title" }, F.q.trim() ? `没找到「${F.q.trim()}」` : "没有这样的素材"), h("div", { class: "empty-state-desc" }, "换个词，或者把筛选去掉。"), h("button", { class: "btn sm", "data-act": "no-filter", onclick: () => { Object.assign(F, { q: "", kind: "", tag: "", rig: false, anim: false }); q.value = ""; draw(); } }, "看全部"))
      : h("div", { class: "empty-state", style: { gridColumn: "1 / -1" } }, h("div", { class: "empty-state-ico" }, icon("library", 22)), h("div", { class: "empty-state-title" }, "素材库还是空的"), h("div", { class: "empty-state-desc" }, "把图片拖进来，或者去「出图」画一张。"), h("div", { class: "row center" }, h("button", { class: "btn", onclick: () => file.click() }, icon("upload", 14), "选图片"), h("button", { class: "btn primary", onclick: () => navigate("#/generate") }, icon("sparkle", 14), "去出图")))),
    mode: on => { pickBtn.classList.toggle("primary", on); pickBtn.replaceChildren(icon(on ? "close" : "checkSquare", 14), on ? "退出多选" : "多选"); },
    picked: l => {
      bar.classList.toggle("hidden", !l.length); el.classList.toggle("has-picked", l.length > 0); el.classList.toggle("is-picking", l.length > 0);
      bar.replaceChildren(h("span", { class: "pick-count" }, `已选 ${l.length} 个`), h("button", { class: "btn sm", "data-act": "bar-all", onclick: () => T.all() }, "全选当前"), h("button", { class: "btn sm ghost", "data-act": "bar-none", onclick: () => { T.none(); T.mode(false); } }, "取消"), h("span", { class: "grow" }),
        h("button", { class: "btn sm", "data-act": "bar-tags", onclick: () => tagAssets(l, load, allTags()) }, icon("bookmark", 13), "标签"), h("button", { class: "btn sm", "data-act": "bar-kind", onclick: () => kindAssets(l, load, presets) }, "类型"), h("button", { class: "btn sm", "data-act": "bar-copy", onclick: () => copyAssets(l, after) }, icon("copy", 13), "复制"),
        h("button", { class: "btn sm", "data-act": "bar-atlas", onclick: async () => (await import("./atlas-dialog.js")).openAtlasDialog(l) }, icon("layers", 13), "合批"), h("button", { class: "btn sm danger", "data-act": "bar-remove", onclick: () => removeAssets(l, load) }, icon("trash", 13), "删除"));
    }
  });
  T.mode(false);
  closing.push(T.destroy);

  function drawFilters() {
    const kinds = new Map(); for (const a of all) kinds.set(a.kind, (kinds.get(a.kind) || 0) + 1);
    if (F.kind && !kinds.has(F.kind)) F.kind = "";
    const tags = allTags(); if (F.tag && !tags.includes(F.tag)) F.tag = "";
    const sel = (field, first, list) => h("select", { class: "inp", "data-field": `lib-${field}`, "aria-label": first, onchange: e => { F[field] = e.target.value; draw(); }, value: F[field] }, h("option", { value: "" }, first), list.map(([v, t]) => h("option", { value: v }, t)));
    const chip = (field, text) => h("button", { type: "button", class: `chip ${F[field] ? "on" : ""}`, "aria-pressed": String(F[field]), "data-act": `lib-${field}`, onclick: () => { F[field] = !F[field]; draw(); } }, text);
    filters.classList.toggle("hidden", !all.length);
    filters.replaceChildren(...[kinds.size > 1 || F.kind ? sel("kind", "全部类型", [...kinds].map(([k, n]) => [k, `${kindName(presets, k)}（${n}）`])) : null, tags.length ? sel("tag", "全部标签", tags.map(t => [t, t])) : null, chip("rig", "有骨骼"), chip("anim", "有动画"), h("span", { class: "grow" }), h("span", { class: "muted small" }, "排序"), h("select", { class: "inp", "data-field": "lib-sort", "aria-label": "排序", value: F.sort, onchange: e => { F.sort = e.target.value; localStorage.setItem("pp.librarySort", F.sort); draw(); } }, Object.entries(SORTS).map(([k, [t]]) => h("option", { value: k }, t)))].filter(Boolean));
  }
  function draw() {
    drawFilters();
    const words = F.q.toLowerCase().split(/\s+/).filter(Boolean), hay = a => `${a.name} ${(a.tags || []).join(" ")} ${a.kind} ${kindName(presets, a.kind)} ${a.prompt || ""}`.toLowerCase();
    const shown = all.filter(a => words.every(w => hay(a).includes(w)) && (!F.kind || a.kind === F.kind) && (!F.tag || (a.tags || []).includes(F.tag)) && (!F.rig || a.skeleton) && (!F.anim || a.moves)).sort(SORTS[F.sort][1]);
    countTag.textContent = shown.length === all.length ? `共 ${all.length} 个` : `${shown.length} 个，一共 ${all.length} 个`;
    clearSearchBtn.classList.toggle("hidden", !q.value);
    T.show(shown);
  }
  async function load() { const r = await api("/api/things/list"); all = r.assets; draw(); }
  again = () => { if (!document.querySelector(".name-edit, .menu")) load().catch(() => {}); };

  pickBtn.addEventListener("click", () => { const on = !T.choosing(); if (!on) T.none(); T.mode(on); });
  q.addEventListener("input", () => { F.q = q.value; draw(); });
  q.addEventListener("keydown", e => { if (e.key === "Escape" && !e.isComposing && q.value) { e.preventDefault(); q.value = F.q = ""; draw(); } else if (e.key === "ArrowDown" && T.items().length) { e.preventDefault(); T.focus(T.items()[0].id); } });

  // pictures dropped on the page, or pasted
  const on = (t, f) => { window.addEventListener(t, f); closing.push(() => window.removeEventListener(t, f)); }, isFiles = e => [...(e.dataTransfer?.types || [])].includes("Files") && !document.querySelector(".modal-mask");
  on("dragover", e => { if (!isFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = "copy"; drop.classList.add("on"); });
  on("dragleave", e => { if (!e.relatedTarget) drop.classList.remove("on"); });
  on("drop", e => { drop.classList.remove("on"); if (!isFiles(e)) return; e.preventDefault(); take([...e.dataTransfer.files]); });
  on("paste", e => { if (e.target.closest?.("input, textarea") || document.querySelector(".modal-mask")) return; const l = [...(e.clipboardData?.files || [])]; if (l.length) { e.preventDefault(); take(l); } });

  el.append(
    h("div", { class: "card" },
      h("div", { class: "lib-toolbar" },
        h("div", { class: "lib-toolbar-title" }, h("h3", {}, "素材库"), countTag),
        h("span", { class: "grow" }),
        h("div", { class: "search-wrap" }, h("span", { class: "search-ico" }, icon("search", 14)), q, clearSearchBtn),
        h("button", { class: "btn", "data-act": "add-pictures", title: "也可以直接把图片拖到页面上，或者按 Ctrl+V 粘贴", onclick: () => file.click() }, icon("upload", 14), "加图片"), pickBtn, binBtn, file),
      filters, grid),
    bar, drop);
  await load();
}

async function detail(el, id) {
  let a;
  try { a = (await api(`/api/assets/${id}`)).asset; }
  catch (e) { el.append(h("div", { class: "card" }, h("div", { class: "callout err" }, icon("warn", 15), e.message))); return; }
  const v = currentVersion(a);
  const big = h("canvas", { class: "px" });
  const zoom = h("select", { class: "inp", "aria-label": "预览缩放" }, h("option", { value: "fit" }, "适合大小"), ...[1, 2, 4, 8, 16].map(z => h("option", { value: z }, `${z} 倍`)));
  const img = await loadRgba(fileUrl(a, v.file));
  const drawBig = () => drawScaled(big, img.rgba, img.w, img.h, zoom.value === "fit" ? fitScale(img.w, img.h, 600, 440) : +zoom.value);
  zoom.addEventListener("change", drawBig);

  const presets = await getPresets(), title = h("span", { class: "breadcrumb-title" }, a.name);
  // saved as soon as he leaves the field
  const name = h("input", { class: "inp", value: a.name, "data-field": "asset-name", onchange: () => saveMeta({ name: name.value }) });
  const tags = h("input", { class: "inp", value: (a.tags || []).join(" "), placeholder: "空格分隔，如 武器 蓝色", "data-field": "asset-tags", onchange: () => saveMeta({ tags: tags.value.split(/[\s,，、]+/).filter(Boolean) }) });
  const pivot = h("select", { class: "inp", onchange: () => saveMeta({ pivot: pivot.value }) }, h("option", { value: "center" }, "中心"), h("option", { value: "bottom" }, "脚底"));
  pivot.value = a.pivot || "center";
  const kind = h("select", { class: "inp", "data-field": "asset-kind", onchange: () => saveMeta({ kind: kind.value }) }, presets.kinds.some(k => k.id === a.kind) ? null : h("option", { value: a.kind }, a.kind || "没有类型"), presets.kinds.map(k => h("option", { value: k.id }, k.name)));
  kind.value = a.kind;
  for (const i of [name, tags]) i.addEventListener("keydown", e => { if (e.key === "Enter" && !e.isComposing) i.blur(); });
  const work = h("div", { class: "stack" });

  const saveMeta = async patch => {
    if (patch.name !== undefined && !patch.name.trim()) { name.value = a.name; return; }
    try { const r = await api("/api/things/edit", { method: "POST", body: { list: [{ id: a.id, ...patch }] } }); if (r.failed.length) throw new Error(r.failed[0].error); a = r.assets[0]; title.textContent = a.name; name.value = a.name; toast("存好了", "ok"); } catch (err) { toast(`没存上：${err.message}`, "err"); }
  };
  const newVersion = async (res, note) => {
    a = (await api(`/api/assets/${a.id}/versions`, { method: "POST", body: { png: rgbaToDataUrl(res.rgba, res.w, res.h), rawFile: res.rawFile || null, params: res.params || null, palette: res.palette || [], note } })).asset;
    toast(`存成了第 ${a.current} 版`, "ok");
    navigate(`#/library/${a.id}`);
  };

  /* 横排版本时间线 */
  const versions = h("div", { class: "versions-strip" });
  for (const ver of a.versions.slice().reverse()) {
    const isCur = ver.v === a.current;
    versions.append(h("div", { class: `thumb ver-card ${isCur ? "on" : ""}`, title: ver.note || `第 ${ver.v} 版`, onclick: async () => {
      a = (await api(`/api/assets/${a.id}`, { method: "PATCH", body: { current: ver.v } })).asset;
      navigate(`#/library/${a.id}`);
    } },
      h("div", { class: "pic checker" }, h("img", { src: fileUrl(a, ver.file), class: "px" })),
      h("div", { class: "ver-top" }, h("span", {}, `第 ${ver.v} 版`), isCur ? h("span", { class: "tag blue" }, "当前") : ""),
      h("div", { class: "ver-sub mono" }, `${ver.w}×${ver.h}${ver.note ? ` · ${ver.note}` : ""}`)));
  }

  /* 右侧操作区 */
  const primaryExportBtn = h("button", { class: "btn primary lg block", onclick: async () => (await import("./export-dialog.js")).openExportDialog(a) }, icon("download", 15), "导出到引擎");
  const editPixelsBtn = h("button", { class: "btn", onclick: async () => {
    const { openEditor } = await import("./editor.js");
    const r = await openEditor({ rgba: img.rgba, w: img.w, h: img.h, palette: v.palette || [], title: `手改：${a.name}` });
    if (r) await newVersion({ ...r, params: v.params, palette: v.palette }, "手改");
  } }, icon("brush", 14), "手改像素");
  const recleanBtn = v.raw ? h("button", { class: "btn", onclick: async () => {
    work.innerHTML = "";
    const { createCleanup } = await import("./cleanup.js");
    const c = await createCleanup({ src: fileUrl(a, v.raw), rawFile: null, preset: { colors: v.params?.colors, pivot: a.pivot, size: [v.w, v.h] }, params: v.params, saveLabel: "存成新版本", onSave: res => newVersion(res, "重新整理") });
    const card = h("div", { class: "card" },
      h("div", { class: "card-head" }, h("h3", {}, "重新整理（用这一版的 AI 原图）")),
      c.el);
    work.append(card);
    card.scrollIntoView({ behavior: "smooth", block: "start" });
  } }, icon("sliders", 14), "重新整理") : "";
  const remixBtn = h("button", { class: "btn", onclick: () => { session.generateFrom = { subject: a.prompt || a.name, kind: a.kind }; navigate("#/generate"); } }, icon("sparkle", 14), "再出一张类似");
  const charBtn = h("button", { class: "btn", onclick: () => navigate(`#/character/${a.id}`) }, icon("character", 14), a.animations?.length ? "改人物动画" : "做人物动画");
  const toList = () => { if (location.hash.startsWith("#/library")) navigate("#/library"); };
  const delBtn = h("button", { class: "btn sm ghost danger", "data-act": "asset-remove", onclick: () => removeAssets([a], toList) }, icon("trash", 13), "删除");
  const copyBtn = h("button", { class: "btn sm ghost", "data-act": "asset-copy", onclick: () => copyAssets([a], made => { if (location.hash.startsWith("#/library")) navigate(made?.length ? `#/library/${made[0].id}` : `#/library/${a.id}`); }) }, icon("copy", 13), "复制一份");

  const anims = h("div", { class: "anim-grid" });
  if (a.animations?.length) {
    for (const an of a.animations) {
      const cv = h("canvas", { class: "px" });
      anims.append(h("div", { class: "anim-cell" },
        h("div", { class: "checker pic-box" }, cv),
        h("div", { class: "small" }, h("b", {}, an.name)),
        h("div", { class: "muted xs mono" }, `${an.count} 帧 · ${an.fps} 帧/秒${an.loop ? " · 循环" : ""}`)));
      loadRgba(fileUrl(a, an.file)).then(strip => {
        const fw = an.frameW, fh = an.frameH, z = fitScale(fw, fh, 120, 120);
        let i = 0;
        const step = () => {
          const fr = new Uint8ClampedArray(fw * fh * 4);
          for (let y = 0; y < fh; y++) fr.set(strip.rgba.subarray((y * strip.w + i * fw) * 4, (y * strip.w + i * fw + fw) * 4), y * fw * 4);
          drawScaled(cv, fr, fw, fh, z);
          i = i + 1 >= an.count ? (an.loop ? 0 : an.count - 1) : i + 1;
        };
        step();
        timers.push(setInterval(step, 1000 / Math.max(1, an.fps)));
      }).catch(() => {});
    }
  }

  el.append(
    h("div", { class: "breadcrumb" },
      h("a", { href: "#/library", class: "btn sm ghost" }, icon("arrowLeft", 13), "素材库"),
      h("span", { class: "muted" }, "/"),
      title,
      h("span", { class: "tag mono" }, `${img.w}×${img.h}`),
      h("span", { class: "tag" }, `${(v.palette || []).length} 色`),
      a.animations?.length ? h("span", { class: "tag accent" }, `${a.animations.length} 段动画`) : ""),

    /* 左主大图预览 + 版本时间线，右操作与信息 */
    h("div", { class: "lib-detail" },
      h("div", { class: "stack-lg" },
        h("div", { class: "card" },
          h("div", { class: "detail-stage-head" },
            h("b", {}, `第 ${a.current} 版`),
            h("span", { class: "muted small mono" }, `${img.w}×${img.h} · ${(v.palette || []).length} 色`),
            h("span", { class: "grow" }),
            zoom),
          h("div", { class: "checker pic-box big" }, big)),
        h("div", { class: "card" },
          h("div", { class: "card-head" },
            h("h3", {}, "版本历史"),
            h("span", { class: "tag" }, `${a.versions.length} 版`),
            h("span", { class: "grow" }),
            h("span", { class: "muted small" }, "点击缩略图切换当前版本")),
          versions),
        a.animations?.length ? h("div", { class: "card" },
          h("div", { class: "card-head" }, h("h3", {}, "人物动画预览"), h("span", { class: "tag accent" }, `${a.animations.length} 段`)),
          anims) : "",
        work),

      h("div", { class: "stack-lg" },
        h("div", { class: "card stack" },
          primaryExportBtn,
          h("div", { class: "detail-actions-grid" }, editPixelsBtn, recleanBtn, remixBtn, charBtn),
          h("div", { class: "detail-danger-zone" }, copyBtn, delBtn)),
        h("div", { class: "card stack" },
          h("h3", {}, "基本信息"),
          h("label", { class: "field" }, h("span", {}, "名字"), name),
          h("label", { class: "field" }, h("span", {}, "标签"), tags),
          h("label", { class: "field" }, h("span", {}, "类型"), kind),
          h("label", { class: "field" }, h("span", {}, "轴心（导出时用）"), pivot),
          h("div", { class: "muted xs" }, "改完自动保存")),
        h("div", { class: "card stack" },
          h("h3", {}, "详细记录"),
          h("dl", { class: "meta-list" },
            h("dt", {}, "描述"), h("dd", {}, a.prompt || "—"),
            a.source ? [h("dt", {}, "出图"), h("dd", {}, `${a.source.serviceName || ""} / ${a.source.model || ""}`)] : "",
            h("dt", {}, "建于"), h("dd", { class: "mono" }, new Date(a.createdAt).toLocaleString())),
          a.finalPrompt ? h("details", { class: "sub-fold" },
            h("summary", {}, h("span", { class: "sub-fold-chev" }, icon("chevronDown", 13)), "发给模型的提示词"),
            h("div", { class: "sub-fold-body mono small", style: { whiteSpace: "pre-wrap", wordBreak: "break-word" } }, a.finalPrompt)) : ""))));
  drawBig();
}
