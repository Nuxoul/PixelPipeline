/** 素材库：列表 + 单个素材（版本、手改、重新整理、动画预览、导出） */
import { h, api, toast, navigate, session } from "./util.js";
import { loadRgba, drawScaled, fitScale, rgbaToDataUrl } from "./imageio.js";
import { icon } from "./icons.js";
import { follow } from "./changes.js";

const fileUrl = (a, f) => `/data/library/${a.id}/${f}?t=${encodeURIComponent(a.updatedAt)}`;
const currentVersion = a => a.versions.find(v => v.v === a.current) || a.versions.at(-1);
let timers = [], unfollow = null;

export function leave() { timers.forEach(clearInterval); timers = []; unfollow?.(); unfollow = null; }

export async function render(el, { arg }) {
  leave();
  // an AI (MCP) renamed, deleted, restored something: shown at once, but not under his hands
  let typed = false;
  el.addEventListener("input", () => { typed = true; });
  unfollow = follow(c => {
    if (c.by !== "mcp" || !["asset", "undo", "bake"].includes(c.what) || !c.text) return;
    toast(c.what === "undo" ? c.text : `AI 刚${c.text}`, "ok");
    if (!typed && !document.querySelector(".modal-mask, .is-picking") && !el.querySelector(".cleanup") && (!arg || c.id === arg)) navigate(location.hash);
  });
  if (arg) return detail(el, arg);
  const q = h("input", { class: "inp", placeholder: "搜名字、标签、描述…", value: session.libraryQuery || "" });
  const clearSearchBtn = h("button", { class: "search-clear hidden", type: "button", title: "清空搜索", onclick: () => { q.value = ""; clearSearchBtn.classList.add("hidden"); load(); q.focus(); } }, icon("close", 12));
  const countTag = h("span", { class: "tag" }, "0 个");
  const grid = h("div", { class: "thumbs" });
  const picked = new Map();          // id → asset
  let picking = false, shown = [];
  const pickBtn = h("button", { class: "btn" }, icon("checkSquare", 14), "多选");
  const bar = h("div", { class: "pick-bar hidden" });

  const setPicking = next => {
    picking = next;
    pickBtn.classList.toggle("primary", picking);
    pickBtn.innerHTML = "";
    pickBtn.append(icon(picking ? "close" : "checkSquare", 14), picking ? "退出多选" : "多选");
    el.classList.toggle("is-picking", picking);
    if (!picking) picked.clear();
    draw();
  };

  const drawBar = () => {
    bar.innerHTML = "";
    bar.classList.toggle("hidden", !picking);
    if (!picking) return;
    bar.append(
      h("span", { class: "pick-count" }, `已选 ${picked.size} 个`),
      h("button", { class: "btn sm", onclick: () => { for (const a of shown) picked.set(a.id, a); draw(); } }, "全选当前"),
      h("button", { class: "btn sm ghost", onclick: () => { picked.clear(); draw(); } }, "清空"),
      h("span", { class: "grow" }),
      h("button", { class: "btn sm ghost", onclick: () => setPicking(false) }, "退出多选"),
      h("button", { class: "btn sm primary", disabled: picked.size < 1, onclick: async () => (await import("./atlas-dialog.js")).openAtlasDialog([...picked.values()]) }, icon("layers", 13), "合批（拼成一张大图）"));
  };

  const draw = () => {
    countTag.textContent = q.value.trim() ? `找到 ${shown.length} 个` : `共 ${shown.length} 个`;
    clearSearchBtn.classList.toggle("hidden", !q.value);
    grid.innerHTML = "";
    if (!shown.length) {
      grid.append(q.value.trim()
        ? h("div", { class: "empty-state", style: { gridColumn: "1 / -1" } },
            h("div", { class: "empty-state-ico" }, icon("search", 20)),
            h("div", { class: "empty-state-title" }, `没找到包含「${q.value.trim()}」的素材`),
            h("div", { class: "empty-state-desc" }, "试试换个关键词，或者清空搜索查看全部素材。"),
            h("button", { class: "btn sm", onclick: () => { q.value = ""; load(); } }, "清空搜索"))
        : h("div", { class: "empty-state", style: { gridColumn: "1 / -1" } },
            h("div", { class: "empty-state-ico" }, icon("library", 22)),
            h("div", { class: "empty-state-title" }, "素材库还是空的"),
            h("div", { class: "empty-state-desc" }, "去「出图」页生成一张像素图，整理好后点「存进素材库」，素材就会出现在这里。"),
            h("button", { class: "btn primary", onclick: () => navigate("#/generate") }, icon("sparkle", 14), "去出图")));
      drawBar();
      return;
    }
    for (const a of shown) {
      const v = currentVersion(a);
      const on = picked.has(a.id);
      grid.append(h("div", { class: `thumb ${on ? "on" : ""} ${picking ? "picking" : ""}`, onclick: () => {
        if (!picking) return navigate(`#/library/${a.id}`);
        on ? picked.delete(a.id) : picked.set(a.id, a);
        draw();
      } },
        picking ? h("div", { class: "pick-mark" }, on ? "✓" : "") : "",
        h("div", { class: "pic checker" }, h("img", { src: fileUrl(a, v.file), class: "px" })),
        h("div", { class: "name", title: a.name }, a.name),
        h("div", { class: "thumb-meta" },
          a.animations?.length ? h("span", { class: "tag accent" }, `${a.animations.length} 段动画`) : h("span", { class: "tag mono" }, `${v.w}×${v.h}`),
          ...(a.tags || []).slice(0, 2).map(t => h("span", { class: "tag" }, t)))));
    }
    drawBar();
  };

  const load = async () => {
    session.libraryQuery = q.value;
    shown = (await api(`/api/assets?q=${encodeURIComponent(q.value)}`)).assets;
    draw();
  };
  pickBtn.addEventListener("click", () => setPicking(!picking));
  let t = 0;
  q.addEventListener("input", () => {
    clearSearchBtn.classList.toggle("hidden", !q.value);
    clearTimeout(t);
    t = setTimeout(load, 200);
  });

  el.append(
    h("div", { class: "card" },
      h("div", { class: "lib-toolbar" },
        h("div", { class: "lib-toolbar-title" }, h("h3", {}, "素材库"), countTag),
        h("span", { class: "grow" }),
        h("div", { class: "search-wrap" }, h("span", { class: "search-ico" }, icon("search", 14)), q, clearSearchBtn),
        pickBtn),
      grid),
    bar);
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

  const name = h("input", { class: "inp", value: a.name });
  const tags = h("input", { class: "inp", value: (a.tags || []).join(" "), placeholder: "空格分隔，如 武器 蓝色" });
  const pivot = h("select", { class: "inp" }, h("option", { value: "center" }, "中心"), h("option", { value: "bottom" }, "脚底"));
  pivot.value = a.pivot || "center";
  const work = h("div", { class: "stack" });

  const saveMeta = async () => {
    a = (await api(`/api/assets/${a.id}`, { method: "PATCH", body: { name: name.value, tags: tags.value.split(/\s+/).filter(Boolean), pivot: pivot.value } })).asset;
    toast("已保存", "ok");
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
  const delBtn = h("button", { class: "btn sm ghost danger", onclick: async () => {
    if (!confirm(`删除「${a.name}」？（会挪到数据文件夹的 trash 里）`)) return;
    await api(`/api/assets/${a.id}`, { method: "DELETE" });
    toast("已删除");
    navigate("#/library");
  } }, icon("trash", 13), "删除素材");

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
      h("span", { class: "breadcrumb-title" }, a.name),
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
          h("div", { class: "detail-danger-zone" }, delBtn)),
        h("div", { class: "card stack" },
          h("h3", {}, "基本信息"),
          h("label", { class: "field" }, h("span", {}, "名字"), name),
          h("label", { class: "field" }, h("span", {}, "标签"), tags),
          h("label", { class: "field" }, h("span", {}, "轴心（导出时用）"), pivot),
          h("button", { class: "btn sm", onclick: saveMeta }, icon("check", 13), "保存名字和标签")),
        h("div", { class: "card stack" },
          h("h3", {}, "详细记录"),
          h("dl", { class: "meta-list" },
            h("dt", {}, "类型"), h("dd", {}, a.kind || "—"),
            h("dt", {}, "描述"), h("dd", {}, a.prompt || "—"),
            a.source ? [h("dt", {}, "出图"), h("dd", {}, `${a.source.serviceName || ""} / ${a.source.model || ""}`)] : "",
            h("dt", {}, "建于"), h("dd", { class: "mono" }, new Date(a.createdAt).toLocaleString())),
          a.finalPrompt ? h("details", { class: "sub-fold" },
            h("summary", {}, h("span", { class: "sub-fold-chev" }, icon("chevronDown", 13)), "发给模型的提示词"),
            h("div", { class: "sub-fold-body mono small", style: { whiteSpace: "pre-wrap", wordBreak: "break-word" } }, a.finalPrompt)) : ""))));
  drawBig();
}
