/**
 * Pictures for an AI that can't open the pages (mcp-routes.mjs): the frames of an action side by side, numbered, on the ground line, enlarged so that it can see
 * something, never bigger than what models look at without shrinking it.
 *   sheetOf({ frames, w, h, cx, base, hits, fx, t }) → { png (Buffer), w, h, scale, shown: [frame numbers] }
 *   pixelView(im, { panels, marks, texts, max }) → { png, scale }: one small picture enlarged, with a ruler (every 10 pixels) so that places in it can be named
 *   fx: { back: (dst, W, H, at, i) …, front … } draws the effects of frame i on a canvas whose anchor is at { cx, base }; box: how far they reach
 */
import { encodePng } from "./png.mjs";

const SIDE = 1560, BG = [58, 64, 78, 255], LINE = [120, 200, 140, 255], HIT = [255, 110, 90, 255], TEXT = [235, 238, 245, 255], EDGE = [44, 49, 60, 255];
const FONT = { 0: "111101101101111", 1: "010110010010111", 2: "111001111100111", 3: "111001111001111", 4: "101101111001001", 5: "111100111001111", 6: "111100111101111", 7: "111001001010010", 8: "111101111101111", 9: "111101111001111" };

function write(dst, W, H, x, y, text, k, c) {
  for (const ch of String(text)) { const f = FONT[ch]; for (let i = 0; i < 15; i++) if (f[i] === "1") for (let b = 0; b < k; b++) for (let a = 0; a < k; a++) { const X = x + (i % 3) * k + a, Y = y + Math.floor(i / 3) * k + b; if (X >= 0 && Y >= 0 && X < W && Y < H) dst.set(c, (Y * W + X) * 4); } x += 4 * k; }
}

/** first: the number of the first frame; hits: numbers too */
export function sheetOf({ frames, w, h, cx, base, hits = [], effects = null, first = 1 }) {
  // what is really there: the figure and the effects of all frames
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = base;
  for (const f of frames) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (f[(y * w + x) * 4 + 3]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (!Number.isFinite(x0)) { x0 = cx - 10; x1 = cx + 10; y0 = base - 20; }
  // (columns and rows counted from the anchor; an effect that fills the screen is cut off at three figures)
  const high = base - y0 + 1, wide = 3 * Math.max(high, x1 - x0);
  let B = { x0: x0 - cx, y0: y0 - base, x1: x1 - cx, y1: y1 - base };
  if (effects) B = { x0: Math.max(-wide, Math.min(B.x0, effects.box.x0)), y0: Math.max(-wide, Math.min(B.y0, effects.box.y0)), x1: Math.min(wide, Math.max(B.x1, effects.box.x1)), y1: Math.min(high, Math.max(B.y1, effects.box.y1)) };
  const pad = 3, cw = Math.round(B.x1 - B.x0) + 1 + 2 * pad, ch = Math.round(B.y1 - B.y0) + 1 + 2 * pad, at = { cx: pad - Math.round(B.x0), base: pad - Math.round(B.y0) };
  const cell = i => {
    const out = new Uint8ClampedArray(cw * ch * 4);
    for (let p = 0; p < out.length; p += 4) out.set(BG, p);
    for (let x = 0; x < cw; x++) if (at.base + 1 < ch) out.set(hits.includes(i + first) ? HIT : LINE, ((at.base + 1) * cw + x) * 4);
    effects?.back(out, cw, ch, at, i);
    const f = frames[i], ox = at.cx - cx, oy = at.base - base;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const s = (y * w + x) * 4, X = x + ox, Y = y + oy; if (f[s + 3] && X >= 0 && Y >= 0 && X < cw && Y < ch) out.set([f[s], f[s + 1], f[s + 2], 255], (Y * cw + X) * 4); }
    effects?.front(out, cw, ch, at, i);
    return out;
  };
  // as big as fits; too many frames: every second, every third …
  let K = Math.max(1, Math.min(6, Math.floor(200 / Math.max(1, high)))), step = 1, cols = 1, rows = 1, less = 1;
  for (;; ) {
    const n = Math.ceil(frames.length / step), W = Math.ceil(cw * K / less), H = Math.ceil(ch * K / less);
    cols = Math.min(n, Math.max(1, Math.floor(SIDE / W))); rows = Math.ceil(n / cols);
    if (W <= SIDE && rows * H <= SIDE) break;
    if (K > 1) K--; else if (step < 4 && n > 6) step++; else less++;
  }
  const shown = frames.map((_, i) => i).filter(i => i % step === 0 || hits.includes(i + first)).slice(0, cols * rows), CW = Math.ceil(cw * K / less), CH = Math.ceil(ch * K / less), W = cols * CW, H = Math.ceil(shown.length / cols) * CH, big = new Uint8ClampedArray(W * H * 4);
  for (let p = 0; p < big.length; p += 4) big.set(EDGE, p);
  shown.forEach((i, q) => {
    const c = cell(i), X0 = (q % cols) * CW, Y0 = Math.floor(q / cols) * CH;
    for (let y = 0; y < CH - 1; y++) for (let x = 0; x < CW - 1; x++) { const s = (Math.min(ch - 1, Math.floor(y * less / K)) * cw + Math.min(cw - 1, Math.floor(x * less / K))) * 4; big.set(c.subarray(s, s + 4), ((Y0 + y) * W + X0 + x) * 4); }
    write(big, W, H, X0 + 5, Y0 + 5, i + first, 3, hits.includes(i + first) ? HIT : TEXT);
  });
  return { png: encodePng(W, H, big), w: W, h: H, scale: K / less, shown: shown.map(i => i + first) };
}

/** panels: [{ rgba }] of the same size beside it; marks: [{ x, y, n }] (joints) and texts: [{ x, y, n }] (numbers of parts) are drawn on the last panel */
export function pixelView(im, { panels = [], marks = [], texts = [], max = 1100 } = {}) {
  const all = [im, ...panels], { w, h } = im, M = 26, K = Math.max(1, Math.min(16, Math.floor(Math.min((max - M * all.length) / all.length / w, (max - M) / h)))), less = Math.max(1, Math.ceil(Math.max(w * all.length, h) / (max - M))), k = less > 1 ? 1 / less : K, pw = Math.ceil(w * k), ph = Math.ceil(h * k), W = all.length * (pw + M), H = ph + M, out = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < out.length; i += 4) out.set(EDGE, i);
  all.forEach((p, q) => {
    const X0 = q * (pw + M) + M, Y0 = M;
    for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) { const sx = Math.min(w - 1, Math.floor(x / k)), sy = Math.min(h - 1, Math.floor(y / k)), s = (sy * w + sx) * 4, o = ((Y0 + y) * W + X0 + x) * 4; if (p.rgba[s + 3] >= 128) out.set([p.rgba[s], p.rgba[s + 1], p.rgba[s + 2], 255], o); else out.set((Math.floor(sx / 10) + Math.floor(sy / 10)) & 1 ? BG : [66, 73, 89, 255], o); }
    const step = k * 10 >= 22 ? 10 : k * 20 >= 22 ? 20 : 50;
    for (let v = 0; v < w; v += step) write(out, W, H, X0 + Math.round(v * k), 8, v, 2, TEXT);
    for (let v = 0; v < h; v += step) write(out, W, H, X0 - M + 1, Y0 + Math.round(v * k), v, 2, TEXT);
  });
  const X0 = (all.length - 1) * (pw + M) + M, dot = (x, y, r, c) => { for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { const X = X0 + Math.round(x * k) + i, Y = M + Math.round(y * k) + j; if (i * i + j * j <= r * r + 1 && X >= 0 && Y >= 0 && X < W && Y < H) out.set(c, (Y * W + X) * 4); } };
  for (const m of marks) { dot(m.x, m.y, 4, [0, 0, 0, 255]); dot(m.x, m.y, 3, [255, 255, 255, 255]); }
  for (const t of texts) { const n = String(t.n).length, x = X0 + Math.round(t.x * k) - n * 4, y = M + Math.round(t.y * k) - 5; for (const [a, b] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) write(out, W, H, x + a, y + b, t.n, 2, [0, 0, 0, 255]); write(out, W, H, x, y, t.n, 2, [255, 255, 255, 255]); }
  return { png: encodePng(W, H, out), scale: k };
}
