/**
 * Pixel editor modal.
 *   const r = await openEditor({ rgba, w, h, palette: ["aabbcc", ...], title })  → { rgba, w, h } | null
 * Tools: 画笔 B / 橡皮 E / 吸管 I / 油漆桶 G；右键 = 橡皮；Ctrl+Z 撤销，Ctrl+Y 重做；滚轮缩放。
 */
import { h, modal } from "./util.js";
import { rgbaToCanvas } from "./imageio.js";
import { icon } from "./icons.js";

const hex = c => "#" + c.map(v => v.toString(16).padStart(2, "0")).join("");
const parse = s => { const v = parseInt(String(s).replace("#", ""), 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; };

export function openEditor({ rgba, w, h: H, palette = [], title = "编辑像素" }) {
  return new Promise(resolve => {
    let W = w, Hh = H;
    let img = new Uint8ClampedArray(rgba);
    let tool = "pen";
    let color = [0, 0, 0, 255];
    let zoom = Math.max(1, Math.min(32, Math.floor(560 / Math.max(W, Hh))));
    let grid = zoom >= 6;
    const undo = [], redo = [];
    let done = false;

    const m = modal(title, {
      wide: true,
      escClose: false,   // Esc must not throw away the drawing
      onClose: () => {
        document.removeEventListener("keydown", onKey);
        if (!done) { done = true; resolve(null); }
      }
    });
    const cv = h("canvas", { class: "px editor-canvas" });
    const wrap = h("div", { class: "editor-wrap checker" }, cv);
    const colorInp = h("input", { type: "color", value: "#000000", "aria-label": "当前颜色" });
    const colorHex = h("span", { class: "mono small text-2" }, "#000000");
    const swatches = h("div", { class: "swatches" });
    const info = h("span", { class: "tag mono" });
    const toolBtns = {};
    const toolBar = h("div", { class: "editor-tools" },
      ...[
        ["pen", "brush", "画笔", "B"],
        ["eraser", "eraser", "橡皮", "E"],
        ["picker", "pipette", "吸管", "I"],
        ["fill", "bucket", "油漆桶", "G"]
      ].map(([id, ico, label, k]) => (toolBtns[id] = h("button", { class: "btn sm", onclick: () => setTool(id) }, icon(ico, 13), label, h("span", { class: "kbd" }, k)))),
      h("span", { class: "sep" }),
      h("button", { class: "btn sm", title: "撤销 (Ctrl+Z)", onclick: () => doUndo() }, icon("undo", 13), "撤销"),
      h("button", { class: "btn sm", title: "重做 (Ctrl+Y)", onclick: () => doRedo() }, icon("redo", 13), "重做"),
      h("span", { class: "sep" }),
      h("button", { class: "btn sm", title: "缩小", onclick: () => { zoom = Math.max(1, zoom - 1); draw(); } }, icon("zoomOut", 13), "缩小"),
      h("button", { class: "btn sm", title: "放大", onclick: () => { zoom = Math.min(48, zoom + 1); draw(); } }, icon("zoomIn", 13), "放大"),
      h("label", { class: "check small" }, h("input", { type: "checkbox", checked: grid, onchange: e => { grid = e.target.checked; draw(); } }), "网格"),
      h("button", { class: "btn sm", onclick: () => trimToContent() }, icon("crop", 13), "裁掉空白"),
      h("span", { class: "grow" }),
      h("div", { class: "editor-color-box" }, colorInp, colorHex),
      info);

    m.body.append(
      h("div", { class: "editor" },
        toolBar,
        h("div", { class: "editor-main" },
          wrap,
          h("div", { class: "editor-side" },
            h("div", { class: "section-title" }, icon("palette", 13), "色板（点选）"),
            swatches,
            h("div", { class: "muted xs", style: { marginTop: "6px", lineHeight: "1.6", borderTop: "1px solid var(--border-subtle)", paddingTop: "8px" } },
              "左键绘制 · 右键直接擦除", h("br"), "滚轮缩放 · Ctrl+Z 撤销 / Ctrl+Y 重做")))),
      h("div", { class: "modal-foot" },
        h("span", { class: "grow muted small" }, "快捷键：B 画笔 · E 橡皮 · I 吸管 · G 油漆桶"),
        h("button", { class: "btn", onclick: () => m.close() }, "取消"),
        h("button", { class: "btn primary", onclick: () => { done = true; m.close(); resolve({ rgba: img, w: W, h: Hh }); } }, icon("check", 14), "完成")));

    function usedColors() {
      const set = new Set(palette.map(c => c.toLowerCase().replace("#", "")));
      for (let i = 0; i < img.length; i += 4) if (img[i + 3] >= 128) set.add(hex([img[i], img[i + 1], img[i + 2]]).slice(1));
      return [...set].slice(0, 96);
    }
    function syncActiveSwatch() {
      const cur = colorInp.value.toLowerCase();
      for (const b of swatches.children) b.classList.toggle("on", b.title.toLowerCase() === cur);
    }
    function drawSwatches() {
      swatches.innerHTML = "";
      for (const c of usedColors()) {
        swatches.append(h("button", { class: "swatch", type: "button", title: "#" + c, style: { background: "#" + c }, onclick: () => setColor(parse(c)) }));
      }
      syncActiveSwatch();
    }
    function setColor(c) {
      color = [c[0], c[1], c[2], 255];
      const v = hex(c);
      colorInp.value = v;
      colorHex.textContent = v;
      syncActiveSwatch();
    }
    function setTool(t) { tool = t; for (const [k, b] of Object.entries(toolBtns)) b.classList.toggle("primary", k === t); }
    colorInp.addEventListener("input", () => {
      color = [...parse(colorInp.value), 255];
      colorHex.textContent = colorInp.value.toLowerCase();
      syncActiveSwatch();
    });

    function draw() {
      cv.width = W * zoom; cv.height = Hh * zoom;
      const g = cv.getContext("2d");
      g.imageSmoothingEnabled = false;
      g.clearRect(0, 0, cv.width, cv.height);
      g.drawImage(rgbaToCanvas(img, W, Hh), 0, 0, cv.width, cv.height);
      if (grid && zoom >= 4) {
        g.strokeStyle = "rgba(255,255,255,0.08)";
        g.lineWidth = 1;
        g.beginPath();
        for (let x = 0; x <= W; x++) { g.moveTo(x * zoom + 0.5, 0); g.lineTo(x * zoom + 0.5, cv.height); }
        for (let y = 0; y <= Hh; y++) { g.moveTo(0, y * zoom + 0.5); g.lineTo(cv.width, y * zoom + 0.5); }
        g.stroke();
      }
      info.textContent = `${W}×${Hh} · ${zoom} 倍`;
    }
    const snapshot = () => { undo.push({ img: img.slice(), W, Hh }); if (undo.length > 60) undo.shift(); redo.length = 0; };
    const doUndo = () => { const s = undo.pop(); if (!s) return; redo.push({ img: img.slice(), W, Hh }); ({ img, W, Hh } = s); draw(); drawSwatches(); };
    const doRedo = () => { const s = redo.pop(); if (!s) return; undo.push({ img: img.slice(), W, Hh }); ({ img, W, Hh } = s); draw(); drawSwatches(); };

    function setPx(x, y, c) {
      if (x < 0 || y < 0 || x >= W || y >= Hh) return;
      const i = (y * W + x) * 4;
      img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = c[3];
    }
    function line(x0, y0, x1, y1, c) {
      const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
      let err = dx + dy;
      for (;;) {
        setPx(x0, y0, c);
        if (x0 === x1 && y0 === y1) break;
        const e2 = 2 * err;
        if (e2 >= dy) { err += dy; x0 += sx; }
        if (e2 <= dx) { err += dx; y0 += sy; }
      }
    }
    function fill(x, y, c) {
      const i0 = (y * W + x) * 4;
      const t = [img[i0], img[i0 + 1], img[i0 + 2], img[i0 + 3]];
      const same = i => (t[3] < 128 ? img[i + 3] < 128 : img[i] === t[0] && img[i + 1] === t[1] && img[i + 2] === t[2] && img[i + 3] >= 128);
      if (t[3] >= 128 && t[0] === c[0] && t[1] === c[1] && t[2] === c[2] && c[3] >= 128) return;
      const stack = [[x, y]], seen = new Uint8Array(W * Hh);
      while (stack.length) {
        const [px, py] = stack.pop();
        if (px < 0 || py < 0 || px >= W || py >= Hh) continue;
        const k = py * W + px;
        if (seen[k] || !same(k * 4)) continue;
        seen[k] = 1;
        setPx(px, py, c);
        stack.push([px + 1, py], [px - 1, py], [px, py + 1], [px, py - 1]);
      }
    }
    function trimToContent() {
      let x0 = W, y0 = Hh, x1 = -1, y1 = -1;
      for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) if (img[(y * W + x) * 4 + 3] >= 128) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      if (x1 < 0 || (x0 === 0 && y0 === 0 && x1 === W - 1 && y1 === Hh - 1)) return;
      snapshot();
      const nw = x1 - x0 + 1, nh = y1 - y0 + 1, out = new Uint8ClampedArray(nw * nh * 4);
      for (let y = 0; y < nh; y++) out.set(img.subarray(((y + y0) * W + x0) * 4, ((y + y0) * W + x0 + nw) * 4), y * nw * 4);
      img = out; W = nw; Hh = nh;
      draw();
    }

    let drawing = false, last = null, strokeColor = null;
    const at = e => { const r = cv.getBoundingClientRect(); return [Math.floor((e.clientX - r.left) / zoom), Math.floor((e.clientY - r.top) / zoom)]; };
    cv.addEventListener("contextmenu", e => e.preventDefault());
    cv.addEventListener("pointerdown", e => {
      const [x, y] = at(e);
      const t = e.button === 2 ? "eraser" : tool;
      if (t === "picker") { const i = (y * W + x) * 4; if (img[i + 3] >= 128) setColor([img[i], img[i + 1], img[i + 2]]); return; }
      snapshot();
      if (t === "fill") { fill(x, y, color); draw(); drawSwatches(); return; }
      strokeColor = t === "eraser" ? [0, 0, 0, 0] : color;
      drawing = true; last = [x, y];
      setPx(x, y, strokeColor); draw();
      cv.setPointerCapture(e.pointerId);
    });
    cv.addEventListener("pointermove", e => {
      if (!drawing) return;
      const [x, y] = at(e);
      line(last[0], last[1], x, y, strokeColor);
      last = [x, y]; draw();
    });
    cv.addEventListener("pointerup", () => { if (drawing) { drawing = false; drawSwatches(); } });
    wrap.addEventListener("wheel", e => { e.preventDefault(); zoom = Math.max(1, Math.min(48, zoom + (e.deltaY < 0 ? 1 : -1))); draw(); }, { passive: false });
    const onKey = e => {
      if (!document.body.contains(cv)) { document.removeEventListener("keydown", onKey); return; }
      if (e.target.tagName === "INPUT" && e.target.type !== "checkbox") return;
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === "z") { e.preventDefault(); doUndo(); }
      else if ((e.ctrlKey || e.metaKey) && k === "y") { e.preventDefault(); doRedo(); }
      else if (k === "b") setTool("pen"); else if (k === "e") setTool("eraser"); else if (k === "i") setTool("picker"); else if (k === "g") setTool("fill");
    };
    document.addEventListener("keydown", onKey);

    const firstOpaque = (() => { for (let i = 0; i < img.length; i += 4) if (img[i + 3] >= 128) return [img[i], img[i + 1], img[i + 2]]; return [0, 0, 0]; })();
    setColor(palette.length ? parse(palette[0]) : firstOpaque);
    setTool("pen");
    draw();
    drawSwatches();
  });
}
