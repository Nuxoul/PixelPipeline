/**
 * 整理面板：AI 原图 → 真像素图（调参数实时看结果）→ 可手改 → 交给 onSave。
 *   const c = await createCleanup({ src, rawFile, preset, params, saveLabel, onSave })  → { el, getResult() }
 * onSave({ rgba, w, h, params, palette, rawFile })
 */
import { h, toast } from "./util.js";
import { loadRgba, drawScaled, fitScale } from "./imageio.js";
import { icon } from "./icons.js";
import { pixelize } from "/shared/pixelize.js";
import { cleanupFor } from "/shared/gen-prompt.js";
import { BUILTIN_PALETTES, parseHexList } from "/shared/palettes.js";

export async function createCleanup({ src, rawFile = null, preset = {}, params = null, saveLabel = "存进素材库", onSave, extraFields = null }) {
  const raw = await loadRgba(src);
  const p = cleanupFor(preset, params), { fallbackWidth } = cleanupFor(preset);
  let result = null, edited = false, timer = 0;

  const out = h("canvas", { class: "px" });
  const rawImg = h("img", { src, class: "raw-img" });
  const infoLine = h("div", { class: "cleanup-metrics" });
  const warnText = h("span", {});
  const warnLine = h("div", { class: "callout warn hidden" }, icon("warn", 15), warnText);
  const num = (v, min, max, step = 1) => h("input", { class: "inp", type: "number", min, max, step, value: v });

  const autoPx = h("input", { type: "checkbox", checked: p.pixelSize === "auto" });
  const pxSize = num(p.pixelSize === "auto" ? "" : p.pixelSize, 1, 256, 0.1);
  const colors = num(p.colors, 0, 256);
  const merge = h("input", { type: "range", min: 0, max: 80, value: p.merge ?? 24 });
  const mergeVal = h("span", { class: "range-val" }, String(p.merge ?? 24));
  const palSel = h("select", { class: "inp" },
    h("option", { value: "auto" }, "自动挑颜色"),
    ...BUILTIN_PALETTES.map(b => h("option", { value: b.id }, b.name)),
    h("option", { value: "custom" }, "自定义（贴颜色代码）"));
  palSel.value = p.paletteId;
  const customPal = h("textarea", { class: "inp mono", rows: 2, placeholder: "#1a1c2c #5d275d …（任意分隔）" }, p.customPalette || "");
  const bg = h("select", { class: "inp" }, h("option", { value: "auto" }, "去掉（从四周往里找）"), h("option", { value: "none" }, "不去"));
  bg.value = p.bg;
  const tol = h("input", { type: "range", min: 5, max: 120, value: p.bgTolerance });
  const tolVal = h("span", { class: "range-val" }, String(p.bgTolerance));
  const orphans = h("input", { type: "checkbox", checked: p.orphans });
  const outline = h("input", { type: "checkbox", checked: p.outline === "add" });
  const outlineColor = h("input", { type: "color", value: p.outlineColor && p.outlineColor !== "auto" ? "#" + p.outlineColor : "#1a1a1a" });
  const outlineAuto = h("input", { type: "checkbox", checked: !p.outlineColor || p.outlineColor === "auto" });
  const trim = h("input", { type: "checkbox", checked: p.trim });
  const useCanvas = h("input", { type: "checkbox", checked: Array.isArray(p.canvas) });
  const cw = num(p.canvas?.[0] ?? preset.size?.[0] ?? 32, 1, 1024), ch = num(p.canvas?.[1] ?? preset.size?.[1] ?? 32, 1, 1024);
  const align = h("select", { class: "inp" }, h("option", { value: "center" }, "居中"), h("option", { value: "bottom" }, "脚底贴底边"));
  align.value = p.align;
  let zoom = "fit";
  const zoomSel = h("div", { class: "seg", role: "group", "aria-label": "缩放倍数" }, ["fit", 1, 2, 4, 8, 16].map(z => h("button", { type: "button", class: z === zoom ? "on" : "", "data-seg": `zoom:${z}`, onclick: e => { zoom = z; for (const b of zoomSel.children) b.classList.toggle("on", b === e.currentTarget); show(); } }, z === "fit" ? "适合" : `${z}×`)));
  // the ground behind both pictures: a light rim or a dark line is only seen on one of them
  const GROUND = { checker: "格子", "flat-light": "浅底", "flat-dark": "深底" }, ground = localStorage.getItem("pp.cleanupGround") in GROUND ? localStorage.getItem("pp.cleanupGround") : "checker", boxes = () => el.querySelectorAll(".cleanup-view .pic-box");
  const onGround = g => { for (const b of boxes()) { b.classList.remove(...Object.keys(GROUND)); b.classList.add(g); } for (const b of groundSel.children) b.classList.toggle("on", b.dataset.seg === `ground:${g}`); };
  const groundSel = h("div", { class: "seg", role: "group", "aria-label": "底色" }, Object.entries(GROUND).map(([g, t]) => h("button", { type: "button", "data-seg": `ground:${g}`, onclick: () => { localStorage.setItem("pp.cleanupGround", g); onGround(g); } }, t)));
  const editedNote = h("div", { class: "callout warn hidden" }, icon("warn", 15), h("span", {}, "手改过。再调左边参数会重新整理，手改的内容会丢。"));
  const resultDimTag = h("span", { class: "tag blue" }, "—");

  function readParams() {
    const custom = parseHexList(customPal.value);
    const pal = palSel.value === "auto" ? null : palSel.value === "custom" ? (custom.length ? custom : null) : BUILTIN_PALETTES.find(b => b.id === palSel.value)?.colors || null;
    return {
      pixelSize: autoPx.checked || !(+pxSize.value > 0) ? "auto" : +pxSize.value,
      fallbackWidth,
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
    const z = zoom === "fit" ? fitScale(result.w, result.h, (box?.clientWidth || 420) - 24, 420) : zoom;
    drawScaled(out, result.rgba, result.w, result.h, z, { checker: false });
  }

  function run() {
    clearTimeout(timer); timer = 0;
    const params = readParams();
    mergeVal.textContent = String(params.merge);
    tolVal.textContent = String(params.bgTolerance);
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
    resultDimTag.textContent = `${r.w}×${r.h} · ${r.palette.length} 色`;
    infoLine.textContent = `像素大小 ${r.grid.pitchX ? r.grid.pitchX.toFixed(2) : "?"}${params.pixelSize === "auto" ? "（自动）" : "（手填）"} → ${r.w}×${r.h}，${r.palette.length} 色；去背景 ${r.info.backgroundRemoved} 格${r.info.backgroundColor ? `（#${r.info.backgroundColor}）` : ""}；清杂点 ${r.info.orphansFixed} 个；${Math.round(performance.now() - t0)} ms`;
    const warnMsg = r.grid.found === false && params.pixelSize === "auto"
      ? `没找到明显的像素格子，先按横向 ${params.fallbackWidth} 格切的。可以取消「自动」手填像素大小（原图里一个像素多宽）。`
      : (r.w > 256 || r.h > 256 ? "结果很大，可能像素大小找错了：试试手填。" : "");
    warnText.textContent = warnMsg;
    warnLine.classList.toggle("hidden", !warnMsg);
    show();
  }
  const schedule = () => { clearTimeout(timer); timer = setTimeout(run, 120); };
  /** changed a moment ago and not worked out yet: now (before the result is used) */
  const flush = () => { if (timer) run(); };
  // a number is worked out when he is done with it (Enter, a click somewhere else, the little arrows), not at every digit: "1" on the way to "10" takes seconds
  const typing = () => { infoLine.textContent = "输完按回车，或者点一下别处，就重新整理。"; };

  const el = h("div", { class: "cleanup" },
    h("div", { class: "cleanup-controls" },
      h("div", { class: "cleanup-section" },
        h("div", { class: "cleanup-section-title" }, "像素格子"),
        h("div", { class: "field" },
          h("span", {}, "像素大小（原图里一格多宽）"),
          h("div", { class: "row center nowrap" }, h("label", { class: "check" }, autoPx, "自动"), pxSize))),

      h("div", { class: "cleanup-section" },
        h("div", { class: "cleanup-section-title" }, "颜色与色板"),
        h("div", { class: "grid2" },
          h("label", { class: "field" }, h("span", {}, "色板"), palSel),
          h("label", { class: "field" }, h("span", {}, "颜色数（0=不压）"), colors)),
        customPal,
        h("label", { class: "field" },
          h("span", {}, h("span", {}, "合并相近颜色（0=不合）"), mergeVal),
          merge)),

      h("div", { class: "cleanup-section" },
        h("div", { class: "cleanup-section-title" }, "去背景与修边"),
        h("label", { class: "field" }, h("span", {}, "背景处理"), bg),
        h("label", { class: "field" },
          h("span", {}, h("span", {}, "背景容差"), tolVal),
          tol),
        h("div", { class: "row center" },
          h("label", { class: "check" }, orphans, "清零散单点"),
          h("label", { class: "check" }, trim, "裁四周空白")),
        h("div", { class: "row center" },
          h("label", { class: "check" }, outline, "加描边"),
          outlineColor,
          h("label", { class: "check" }, outlineAuto, "最深色"))),

      h("div", { class: "cleanup-section" },
        h("div", { class: "cleanup-section-title" }, "固定画布"),
        h("div", { class: "row center nowrap" },
          h("label", { class: "check" }, useCanvas, "固定尺寸"),
          cw, h("span", { class: "muted" }, "×"), ch),
        h("label", { class: "field" }, h("span", {}, "放置位置"), align)),

      extraFields ? h("div", { class: "cleanup-section" }, h("div", { class: "cleanup-section-title" }, "素材信息"), extraFields) : "",

      h("div", { class: "cleanup-actions" },
        h("button", { class: "btn", onclick: async () => {
          flush();
          if (!result) return;
          const { openEditor } = await import("./editor.js");
          const r = await openEditor({ rgba: result.rgba, w: result.w, h: result.h, palette: result.palette, title: "手改像素" });
          if (!r) return;
          result = { ...result, rgba: r.rgba, w: r.w, h: r.h };
          edited = true;
          resultDimTag.textContent = `${result.w}×${result.h} · 已手改`;
          editedNote.classList.remove("hidden");
          show();
        } }, icon("brush", 14), "手改像素"),
        h("span", { class: "grow" }),
        h("button", { class: "btn primary", onclick: async e => {
          const b = e.currentTarget;
          flush();
          if (!result) return;
          b.disabled = true;
          try { await onSave?.({ rgba: result.rgba, w: result.w, h: result.h, params: { ...result.params, edited }, palette: result.palette, rawFile }); }
          catch (err) { toast(err.message, "err"); }
          finally { b.disabled = false; }
        } }, icon("check", 14), saveLabel)),
      editedNote),

    h("div", { class: "cleanup-right" },
      h("div", { class: "cleanup-view" },
        h("div", { class: "cleanup-pane" },
          h("div", { class: "cleanup-pane-head" },
            h("span", { class: "section-title", style: { margin: 0 } }, "AI 原图"),
            h("span", { class: "tag mono" }, `${raw.w}×${raw.h}`), h("span", { class: "grow" }), groundSel),
          h("div", { class: "checker pic-box" }, rawImg)),
        h("div", { class: "cleanup-pane" },
          h("div", { class: "cleanup-pane-head" },
            h("span", { class: "section-title", style: { margin: 0 } }, "整理后", resultDimTag),
            zoomSel),
          h("div", { class: "checker pic-box" }, out))),
      infoLine,
      warnLine));

  for (const c of el.querySelectorAll(".cleanup-controls input, .cleanup-controls select, .cleanup-controls textarea")) {
    if (extraFields && extraFields.contains(c)) continue;
    c.addEventListener("input", c.type === "number" || c.tagName === "TEXTAREA" ? typing : schedule);
    c.addEventListener("change", schedule);
  }
  onGround(ground);
  run();
  return { el, getResult: () => { flush(); return result; } };
}
