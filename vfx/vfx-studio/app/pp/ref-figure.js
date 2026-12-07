/**
 * PixelPipeline: reference character for the game preview (not part of upstream anormal-vfx-pix).
 * A plain pixel hero of a chosen height (default 54 px, the team's game character), drawn at the
 * effect's own pixel scale so you can see at a glance whether an effect is 2x taller than the hero.
 * Preview only: stage-panel.js draws it on the preview canvas; exports never use that canvas.
 */

const STORE_KEY = "pp.refFigure.v1";
export const REF_DEFAULTS = Object.freeze({ show: true, height: 54 });
export const REF_MIN_H = 16;
export const REF_MAX_H = 160;

export function loadRefSettings() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY) || "{}");
    return {
      show: typeof s.show === "boolean" ? s.show : REF_DEFAULTS.show,
      height: clampH(s.height ?? REF_DEFAULTS.height)
    };
  } catch {
    return { ...REF_DEFAULTS };
  }
}

export function saveRefSettings(s) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify({ show: !!s.show, height: clampH(s.height) })); } catch { /* private mode */ }
}

export function clampH(v) {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(REF_MIN_H, Math.min(REF_MAX_H, n)) : REF_DEFAULTS.height;
}

const COL = {
  outline: [20, 22, 30], dark: [70, 80, 102], mid: [112, 125, 152], light: [160, 173, 199],
  skin: [214, 186, 160], visor: [236, 242, 255], belt: [150, 118, 70]
};
const WHITE = [255, 255, 255];

// @section sprite | 按高度画一个朝右的像素小人（1 像素 = 1 特效像素），带 1px 描边；结果缓存
const cache = new Map();
function buildSprite(h, flash) {
  const key = `${h}|${flash ? 1 : 0}`;
  if (cache.has(key)) return cache.get(key);
  const headH = Math.max(4, Math.round(h * 0.24)), headW = Math.max(4, Math.round(h * 0.22));
  const torsoH = Math.max(4, Math.round(h * 0.30)), torsoW = Math.max(4, Math.round(h * 0.26));
  const legH = Math.max(3, h - 2 - headH - torsoH);       // 2 px of outline (top + bottom) are part of the height
  const legW = Math.max(2, Math.round(h * 0.09)), gap = Math.max(1, Math.round(h * 0.03));
  const armW = Math.max(1, Math.round(h * 0.075)), armH = Math.round(torsoH * 0.9);
  const W = torsoW + 2 * armW + 4, H = h;
  const cx = Math.floor(W / 2);
  const cell = new Array(W * H).fill(null);
  const rect = (x, y, w, hh, c) => {
    for (let yy = Math.max(0, y); yy < Math.min(H, y + hh); yy++)
      for (let xx = Math.max(0, x); xx < Math.min(W, x + w); xx++) cell[yy * W + xx] = c;
  };
  const top = 1;
  const neckY = top + headH, hipY = neckY + torsoH, feetY = H - 1;  // feetY = last row is outline
  // legs (back leg darker), feet stick out to the front
  const lx = cx - gap - legW + 1, rx = cx + Math.ceil(gap / 2);
  rect(lx, hipY, legW, feetY - hipY, COL.dark);
  rect(rx, hipY, legW, feetY - hipY, COL.mid);
  rect(lx, feetY - 1, legW + 1, 1, COL.dark);
  rect(rx, feetY - 1, legW + 1, 1, COL.mid);
  // back arm, torso, belt, front arm
  const tx = cx - Math.floor(torsoW / 2);
  rect(tx - armW, neckY + 1, armW, armH, COL.dark);
  rect(tx, neckY, torsoW, torsoH, COL.mid);
  rect(tx + torsoW - Math.max(1, Math.round(torsoW * 0.3)), neckY + 1, Math.max(1, Math.round(torsoW * 0.3)), torsoH - 2, COL.light);
  rect(tx, hipY - Math.max(1, Math.round(h * 0.04)), torsoW, Math.max(1, Math.round(h * 0.04)), COL.belt);
  rect(tx + torsoW, neckY + 1, armW, armH, COL.light);
  rect(tx + torsoW, neckY + armH, armW, Math.max(1, armW), COL.skin);
  // head: helmet with a visor slit on the facing side
  const hx = cx - Math.floor(headW / 2);
  rect(hx, top, headW, headH, COL.mid);
  rect(hx + 1, top, headW - 2, Math.max(1, Math.round(headH * 0.3)), COL.light);
  const vy = top + Math.round(headH * 0.45);
  rect(hx + Math.round(headW * 0.45), vy, headW - Math.round(headW * 0.45), Math.max(1, Math.round(headH * 0.18)), COL.visor);

  const img = new ImageData(W, H);
  const put = (i, c) => { const o = i * 4; img.data[o] = c[0]; img.data[o + 1] = c[1]; img.data[o + 2] = c[2]; img.data[o + 3] = 255; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (cell[i]) { put(i, flash ? WHITE : cell[i]); continue; }
    const nb = (x > 0 && cell[i - 1]) || (x < W - 1 && cell[i + 1]) || (y > 0 && cell[i - W]) || (y < H - 1 && cell[i + W]);
    if (nb) put(i, flash ? WHITE : COL.outline);
  }
  const cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  cv.getContext("2d").putImageData(img, 0, 0);
  const out = { canvas: cv, w: W, h: H };
  if (cache.size > 24) cache.delete(cache.keys().next().value);
  cache.set(key, out);
  return out;
}

/**
 * @section draw | 在 canvas 上画参考人物
 * @param ctx     preview 2D context (canvas pixels)
 * @param cx      centre x in canvas px; feetY = ground line in canvas px
 * @param px      canvas px per effect pixel (the effect's zoom)
 * @param h       height in effect pixels
 * @param o       { facing: 1 | -1, flash: bool, recoil: effect px, label: bool }
 */
export function drawRefFigure(ctx, cx, feetY, px, h, o = {}) {
  const sp = buildSprite(clampH(h), !!o.flash);
  const facing = o.facing === -1 ? -1 : 1;
  const dw = sp.w * px, dh = sp.h * px;
  const x = Math.round(cx - dw / 2 + (o.recoil || 0) * px * -facing);
  const y = Math.round(feetY - dh);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  // soft ground shadow
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.fillRect(Math.round(cx - dw * 0.45), Math.round(feetY - px), Math.round(dw * 0.9), Math.max(1, Math.round(px * 2)));
  if (facing === -1) {
    ctx.translate(x + dw, y);
    ctx.scale(-1, 1);
    ctx.drawImage(sp.canvas, 0, 0, dw, dh);
  } else {
    ctx.drawImage(sp.canvas, x, y, dw, dh);
  }
  ctx.restore();
  if (o.label) {
    // height ruler on the back side of the figure
    const rx = Math.round(facing === 1 ? x - 4 : x + dw + 3);
    ctx.save();
    ctx.fillStyle = "rgba(255, 216, 102, 0.75)";
    ctx.fillRect(rx, y, 1, dh);
    ctx.fillRect(rx - 2, y, 5, 1);
    ctx.fillRect(rx - 2, y + dh - 1, 5, 1);
    ctx.font = "9px ui-monospace, monospace";
    ctx.textBaseline = "bottom";
    ctx.textAlign = facing === 1 ? "right" : "left";
    ctx.fillText(`${clampH(h)}px`, facing === 1 ? rx - 3 : rx + 4, y + 9);
    ctx.restore();
  }
}

/**
 * @section ui | 在预览设置里加一行「参考人物 [显示] 高 [54] px」，改动存 localStorage
 */
export function mountRefControls(secEl, afterEl, onChange) {
  if (!document.querySelector('link[data-pp="ref-figure"]')) {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = new URL("./ref-figure.css", import.meta.url).href;
    link.dataset.pp = "ref-figure";
    document.head.appendChild(link);
  }
  const s = loadRefSettings();
  const row = document.createElement("div");
  row.className = "sp-row pp-ref-row";
  row.innerHTML = `
    <span class="sp-lbl" title="按游戏里的人物身高画一个参考小人，只在预览里显示，不会导出">参考人物</span>
    <span class="pp-ref-ctl">
      <label><input type="checkbox" id="pp-ref-show" ${s.show ? "checked" : ""}/> 显示</label>
      <label title="参考人物身高（特效像素）"><input type="number" id="pp-ref-h" min="${REF_MIN_H}" max="${REF_MAX_H}" step="1" value="${s.height}"/>px</label>
    </span>`;
  if (afterEl?.parentNode === secEl) afterEl.after(row);
  else secEl.appendChild(row);
  const showEl = row.querySelector("#pp-ref-show"), hEl = row.querySelector("#pp-ref-h");
  const apply = () => {
    const next = { show: showEl.checked, height: clampH(hEl.value) };
    saveRefSettings(next);
    onChange?.(next);
  };
  showEl.addEventListener("change", apply);
  hEl.addEventListener("change", () => { hEl.value = String(clampH(hEl.value)); apply(); });
  hEl.addEventListener("input", () => { if (hEl.value !== "" && Number(hEl.value) >= REF_MIN_H) apply(); });
  return { row, settings: s };
}
