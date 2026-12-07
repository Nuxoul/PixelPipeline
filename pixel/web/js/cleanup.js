/**
 * 整理面板：AI 原图 → 真像素图（调参数实时看结果）→ 可手改 → 交给 onSave。
 *   const c = await createCleanup({ src, rawFile, preset, params, saveLabel, onSave })  → { el, getResult() }
 * onSave({ rgba, w, h, params, palette, rawFile })
 */
import { h, toast } from "./util.js";
import { loadRgba, drawScaled, fitScale } from "./imageio.js";
import { pixelize, DEFAULT_PIXELIZE } from "/shared/pixelize.js";
import { BUILTIN_PALETTES, parseHexList } from "/shared/palettes.js";

export async function createCleanup({ src, rawFile = null, preset = {}, params = null, saveLabel = "存进素材库", onSave, extraFields = null }) {
  const raw = await loadRgba(src);
  const p = {
    ...DEFAULT_PIXELIZE,
    colors: preset.colors ?? 16,
    outline: "none",
    canvas: null,
    align: preset.pivot === "bottom" ? "bottom" : "center",
    paletteId: "auto",
    customPalette: "",
    ...(params || {})
  };
  let result = null, edited = false, timer = 0;

  const out = h("canvas", { class: "px" });
  const rawImg = h("img", { src, class: "raw-img" });
  const infoLine = h("div", { class: "small muted" });
  const warnLine = h("div", { class: "small warn" });
  const num = (v, min, max, step = 1) => h("input", { class: "inp", type: "number", min, max, step, value: v });

  const autoPx = h("input", { type: "checkbox", checked: p.pixelSize === "auto" });
  const pxSize = num(p.pixelSize === "auto" ? "" : p.pixelSize, 1, 256, 0.1);
  const colors = num(p.colors, 0, 256);
  const merge = h("input", { type: "range", min: 0, max: 80, value: p.merge ?? 24 });
  const palSel = h("select", { class: "inp" },
    h("option", { value: "auto" }, "自动挑颜色"),
    ...BUILTIN_PALETTES.map(b => h("option", { value: b.id }, b.name)),
    h("option", { value: "custom" }, "自定义（贴颜色代码）"));
  palSel.value = p.paletteId;
  const customPal = h("textarea", { class: "inp mono", rows: 2, placeholder: "#1a1c2c #5d275d …（任意分隔）" }, p.customPalette || "");
  const bg = h("select", { class: "inp" }, h("option", { value: "auto" }, "去掉（从四周往里找）"), h("option", { value: "none" }, "不去"));
  bg.value = p.bg;
  const tol = h("input", { type: "range", min: 5, max: 120, value: p.bgTolerance });
  const orphans = h("input", { type: "checkbox", checked: p.orphans });
  const outline = h("input", { type: "checkbox", checked: p.outline === "add" });
  const outlineColor = h("input", { type: "color", value: p.outlineColor && p.outlineColor !== "auto" ? "#" + p.outlineColor : "#1a1a1a" });
  const outlineAuto = h("input", { type: "checkbox", checked: !p.outlineColor || p.outlineColor === "auto" });
  const trim = h("input", { type: "checkbox", checked: p.trim });
  const useCanvas = h("input", { type: "checkbox", checked: Array.isArray(p.canvas) });
  const cw = num(p.canvas?.[0] ?? preset.size?.[0] ?? 32, 1, 1024), ch = num(p.canvas?.[1] ?? preset.size?.[1] ?? 32, 1, 1024);
  const align = h("select", { class: "inp" }, h("option", { value: "center" }, "居中"), h("option", { value: "bottom" }, "脚底贴底边"));
  align.value = p.align;
  const zoomSel = h("select", { class: "inp" }, h("option", { value: "fit" }, "适合大小"), ...[1, 2, 4, 8, 12, 16].map(z => h("option", { value: z }, `${z} 倍`)));
  const editedNote = h("div", { class: "small warn hidden" }, "手改过。再调左边参数会重新整理，手改的内容会丢。");

  function readParams() {
    const custom = parseHexList(customPal.value);
    const pal = palSel.value === "auto" ? null : palSel.value === "custom" ? (custom.length ? custom : null) : BUILTIN_PALETTES.find(b => b.id === palSel.value)?.colors || null;
    return {
      pixelSize: autoPx.checked || !(+pxSize.value > 0) ? "auto" : +pxSize.value,
      fallbackWidth: preset.size?.[0] ? Math.max(preset.size[0], 16) * 2 : 64,
      bg: bg.value, bgTolerance: +tol.value,
      colors: +colors.value || 0, merge: +merge.value, palette: pal, paletteId: palSel.value, customPalette: customPal.value,
      orphans: orphans.checked,
      outline: outline.checked ? "add" : "none",
      outlineColor: outlineAuto.checked ? "auto" : outlineColor.value.replace("#", ""),
      trim: trim.checked,
      canvas: useCanvas.checked ? [+cw.value || 32, +ch.value || 32] : null,
      align: align.value
    };
  }

  function show() {
    if (!result) return;
    const box = out.parentElement;
    const z = zoomSel.value === "fit" ? fitScale(result.w, result.h, (box?.clientWidth || 420) - 24, 420) : +zoomSel.value;
    drawScaled(out, result.rgba, result.w, result.h, z, { checker: false });
  }

  function run() {
    const params = readParams();
    customPal.classList.toggle("hidden", palSel.value !== "custom");
    colors.disabled = palSel.value !== "auto";
    merge.disabled = palSel.value !== "auto";
    pxSize.disabled = autoPx.checked;
    outlineColor.disabled = outlineAuto.checked;
    const t0 = performance.now();
    const r = pixelize(raw.rgba, raw.w, raw.h, params);
    result = { rgba: r.rgba, w: r.w, h: r.h, params, palette: r.palette, grid: r.grid };
    edited = false;
    editedNote.classList.add("hidden");
    if (autoPx.checked) pxSize.value = r.grid.pitchX ? r.grid.pitchX.toFixed(2) : "";
    infoLine.textContent = `像素大小 ${r.grid.pitchX ? r.grid.pitchX.toFixed(2) : "?"}${params.pixelSize === "auto" ? "（自动）" : "（手填）"} → ${r.w}×${r.h}，${r.palette.length} 色；去背景 ${r.info.backgroundRemoved} 格${r.info.backgroundColor ? `（#${r.info.backgroundColor}）` : ""}；清杂点 ${r.info.orphansFixed} 个；${Math.round(performance.now() - t0)} ms`;
    warnLine.textContent = r.grid.found === false && params.pixelSize === "auto"
      ? `没找到明显的像素格子，先按横向 ${params.fallbackWidth} 格切的。可以取消「自动」手填像素大小（原图里一个像素多宽）。`
      : (r.w > 256 || r.h > 256 ? "结果很大，可能像素大小找错了：试试手填。" : "");
    show();
  }
  const schedule = () => { clearTimeout(timer); timer = setTimeout(run, 120); };

  const el = h("div", { class: "cleanup" },
    h("div", { class: "cleanup-controls" },
      h("div", { class: "field" }, h("span", {}, "像素大小（原图里一个像素多宽）"), h("div", { class: "row", style: { flexWrap: "nowrap", alignItems: "center" } }, h("label", { class: "check" }, autoPx, "自动"), pxSize)),
      h("div", { class: "grid2" },
        h("label", { class: "field" }, h("span", {}, "色板"), palSel),
        h("label", { class: "field" }, h("span", {}, "颜色数（0 = 不压）"), colors)),
      customPal,
      h("label", { class: "field" }, h("span", {}, "合并差不多的颜色（往右合得越多，0 = 不合）"), merge),
      h("div", { class: "grid2" },
        h("label", { class: "field" }, h("span", {}, "背景"), bg),
        h("label", { class: "field" }, h("span", {}, "背景容差"), tol)),
      h("div", { class: "row" }, h("label", { class: "check" }, orphans, "清掉零散单点"), h("label", { class: "check" }, trim, "裁掉四周空白")),
      h("div", { class: "row", style: { alignItems: "center" } }, h("label", { class: "check" }, outline, "加一圈描边"), outlineColor, h("label", { class: "check" }, outlineAuto, "用最深的颜色")),
      h("div", { class: "row", style: { alignItems: "center" } }, h("label", { class: "check" }, useCanvas, "放到固定画布"), cw, h("span", {}, "×"), ch),
      h("label", { class: "field" }, h("span", {}, "放置"), align),
      extraFields || "",
      h("div", { class: "row" },
        h("button", { class: "btn", onclick: async () => {
          if (!result) return;
          const { openEditor } = await import("./editor.js");
          const r = await openEditor({ rgba: result.rgba, w: result.w, h: result.h, palette: result.palette, title: "手改像素" });
          if (!r) return;
          result = { ...result, rgba: r.rgba, w: r.w, h: r.h };
          edited = true;
          editedNote.classList.remove("hidden");
          show();
        } }, "手改像素"),
        h("span", { class: "grow" }),
        h("button", { class: "btn primary", onclick: async e => {
          if (!result) return;
          const b = e.currentTarget;
          b.disabled = true;
          try { await onSave?.({ rgba: result.rgba, w: result.w, h: result.h, params: { ...result.params, edited }, palette: result.palette, rawFile }); }
          catch (err) { toast(err.message, "err"); }
          finally { b.disabled = false; }
        } }, saveLabel)),
      editedNote),
    h("div", { class: "cleanup-view" },
      h("div", { class: "cleanup-pane" }, h("div", { class: "section-title" }, `AI 原图 ${raw.w}×${raw.h}`), h("div", { class: "checker pic-box" }, rawImg)),
      h("div", { class: "cleanup-pane" }, h("div", { class: "row", style: { alignItems: "center" } }, h("div", { class: "section-title grow" }, "整理后"), zoomSel), h("div", { class: "checker pic-box" }, out), infoLine, warnLine)));

  for (const c of el.querySelectorAll(".cleanup-controls input, .cleanup-controls select, .cleanup-controls textarea")) {
    if (extraFields && extraFields.contains(c)) continue;
    c.addEventListener("input", schedule);
    c.addEventListener("change", schedule);
  }
  zoomSel.addEventListener("change", show);
  run();
  return { el, getResult: () => result };
}
