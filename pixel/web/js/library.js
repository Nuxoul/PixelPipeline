/** 素材库：列表 + 单个素材（版本、手改、重新整理、动画预览、导出） */
import { h, api, toast, navigate, session } from "./util.js";
import { loadRgba, drawScaled, fitScale, rgbaToDataUrl } from "./imageio.js";

const fileUrl = (a, f) => `/data/library/${a.id}/${f}?t=${encodeURIComponent(a.updatedAt)}`;
const currentVersion = a => a.versions.find(v => v.v === a.current) || a.versions.at(-1);
let timers = [];

export function leave() { timers.forEach(clearInterval); timers = []; }

export async function render(el, { arg }) {
  leave();
  if (arg) return detail(el, arg);
  const q = h("input", { class: "inp", placeholder: "搜名字、标签、描述…", value: session.libraryQuery || "" });
  const grid = h("div", { class: "thumbs" });
  const load = async () => {
    session.libraryQuery = q.value;
    const { assets } = await api(`/api/assets?q=${encodeURIComponent(q.value)}`);
    grid.innerHTML = "";
    if (!assets.length) grid.append(h("div", { class: "muted" }, q.value ? "没找到。" : "素材库还是空的。去「出图」生成一张，整理好点「存进素材库」。"));
    for (const a of assets) {
      const v = currentVersion(a);
      grid.append(h("div", { class: "thumb", onclick: () => navigate(`#/library/${a.id}`) },
        h("div", { class: "pic checker" }, h("img", { src: fileUrl(a, v.file), class: "px" })),
        h("div", { class: "name" }, a.name),
        h("div", { class: "row small" },
          a.animations?.length ? h("span", { class: "tag accent" }, `${a.animations.length} 段动画`) : h("span", { class: "tag" }, `${v.w}×${v.h}`),
          ...(a.tags || []).slice(0, 2).map(t => h("span", { class: "tag" }, t)))));
    }
  };
  let t = 0;
  q.addEventListener("input", () => { clearTimeout(t); t = setTimeout(load, 200); });
  el.append(h("div", { class: "card" }, h("div", { class: "row", style: { alignItems: "center", marginBottom: "12px" } }, h("h3", { style: { margin: 0 } }, "素材库"), h("span", { class: "grow" }), q), grid));
  await load();
}

async function detail(el, id) {
  let a;
  try { a = (await api(`/api/assets/${id}`)).asset; } catch (e) { el.append(h("div", { class: "card err" }, e.message)); return; }
  const v = currentVersion(a);
  const big = h("canvas", { class: "px" });
  const zoom = h("select", { class: "inp", style: { width: "auto" } }, h("option", { value: "fit" }, "适合大小"), ...[1, 2, 4, 8, 16].map(z => h("option", { value: z }, `${z} 倍`)));
  const img = await loadRgba(fileUrl(a, v.file));
  const drawBig = () => drawScaled(big, img.rgba, img.w, img.h, zoom.value === "fit" ? fitScale(img.w, img.h, 520, 420) : +zoom.value);
  zoom.addEventListener("change", drawBig);

  const name = h("input", { class: "inp", value: a.name });
  const tags = h("input", { class: "inp", value: (a.tags || []).join(" ") });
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

  const versions = h("div", { class: "versions" });
  for (const ver of a.versions.slice().reverse()) {
    versions.append(h("div", { class: `thumb small-thumb ${ver.v === a.current ? "on" : ""}`, title: ver.note || "", onclick: async () => {
      a = (await api(`/api/assets/${a.id}`, { method: "PATCH", body: { current: ver.v } })).asset;
      navigate(`#/library/${a.id}`);
    } }, h("div", { class: "pic checker" }, h("img", { src: fileUrl(a, ver.file), class: "px" })), h("div", { class: "name small" }, `第 ${ver.v} 版 · ${ver.w}×${ver.h}`)));
  }

  const actions = h("div", { class: "row" },
    h("button", { class: "btn primary", onclick: async () => (await import("./export-dialog.js")).openExportDialog(a) }, "导出"),
    h("button", { class: "btn", onclick: async () => {
      const { openEditor } = await import("./editor.js");
      const r = await openEditor({ rgba: img.rgba, w: img.w, h: img.h, palette: v.palette || [], title: `手改：${a.name}` });
      if (r) await newVersion({ ...r, params: v.params, palette: v.palette }, "手改");
    } }, "手改像素"),
    v.raw ? h("button", { class: "btn", onclick: async () => {
      work.innerHTML = "";
      const { createCleanup } = await import("./cleanup.js");
      const c = await createCleanup({ src: fileUrl(a, v.raw), rawFile: null, preset: { colors: v.params?.colors, pivot: a.pivot, size: [v.w, v.h] }, params: v.params, saveLabel: "存成新版本", onSave: res => newVersion(res, "重新整理") });
      work.append(h("div", { class: "card" }, h("h3", {}, "重新整理（用这一版的 AI 原图）"), c.el));
    } }, "重新整理") : "",
    h("button", { class: "btn", onclick: () => { session.generateFrom = { subject: a.prompt || a.name, kind: a.kind }; navigate("#/generate"); } }, "再出一张类似的"),
    h("button", { class: "btn", onclick: () => navigate(`#/character/${a.id}`) }, a.animations?.length ? "改人物动画" : "做人物动画"),
    h("span", { class: "grow" }),
    h("button", { class: "btn danger", onclick: async () => {
      if (!confirm(`删除「${a.name}」？（会挪到数据文件夹的 trash 里）`)) return;
      await api(`/api/assets/${a.id}`, { method: "DELETE" });
      toast("已删除");
      navigate("#/library");
    } }, "删除"));

  const anims = h("div", { class: "anim-grid" });
  if (a.animations?.length) {
    for (const an of a.animations) {
      const cv = h("canvas", { class: "px" });
      anims.append(h("div", { class: "anim-cell" }, h("div", { class: "checker pic-box" }, cv), h("div", { class: "small" }, `${an.name} · ${an.count} 帧 · ${an.fps} 帧/秒${an.loop ? " · 循环" : ""}`)));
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
    h("div", { class: "row", style: { marginBottom: "10px", alignItems: "center" } }, h("a", { href: "#/library" }, "← 素材库"), h("span", { class: "muted" }, ` / ${a.name}`)),
    h("div", { class: "split lib-detail" },
      h("div", { class: "stack" },
        h("div", { class: "card stack" },
          h("label", { class: "field" }, h("span", {}, "名字"), name),
          h("label", { class: "field" }, h("span", {}, "标签"), tags),
          h("label", { class: "field" }, h("span", {}, "轴心（导出时用）"), pivot),
          h("button", { class: "btn sm", onclick: saveMeta }, "保存名字和标签")),
        h("div", { class: "card small stack" },
          h("div", {}, h("span", { class: "muted" }, "类型 "), a.kind || "—"),
          h("div", {}, h("span", { class: "muted" }, "描述 "), a.prompt || "—"),
          a.source ? h("div", {}, h("span", { class: "muted" }, "出图 "), `${a.source.serviceName || ""} / ${a.source.model || ""}`) : "",
          h("div", {}, h("span", { class: "muted" }, "建于 "), new Date(a.createdAt).toLocaleString()),
          a.finalPrompt ? h("details", {}, h("summary", { class: "muted" }, "发给模型的提示词"), h("div", { class: "mono small", style: { whiteSpace: "pre-wrap" } }, a.finalPrompt)) : "")),
      h("div", { class: "stack" },
        h("div", { class: "card" },
          h("div", { class: "row", style: { alignItems: "center", marginBottom: "8px" } }, h("b", { class: "grow" }, `第 ${a.current} 版 · ${img.w}×${img.h} · ${(v.palette || []).length} 色`), zoom),
          h("div", { class: "checker pic-box big" }, big),
          h("div", { style: { marginTop: "10px" } }, actions)),
        a.animations?.length ? h("div", { class: "card" }, h("h3", {}, "动画"), anims) : "",
        h("div", { class: "card" }, h("h3", {}, `版本（${a.versions.length}）`), versions),
        work)));
  drawBig();
}
