/**
 * Made-up slimes whose parts are known: 16 to 130 pixels high, many shapes and colours, with and without outline, face, highlights, a core,
 * bones or a hole inside, a crown, a leaf … on top. No real picture of a creature exists in the library, so this is all the cut is tried on.
 *
 *   slimeFigure(seed, want) → { f: frame, main: labels (shared/bodies/slime.js parts), ok: accepted labels as bits, what }
 *                             `want` fixes any of the choices: { H: 24, shape: "ball", line: 0, eyes: "dots", top: "crown", … }
 *   slimeScore(figure, labels) → share of the pixels with an accepted part, and per part how much of it was found
 */
import { slime } from "../../shared/bodies/slime.js";
import { frameFromRegion } from "../../shared/character.js";

const L = Object.fromEntries(slime.parts.map((p, i) => [p.id, i + 1]));
const rng = seed => { seed = (seed * 2654435761 + 12345) >>> 0; return () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const hsv = (h, s, v) => { h = ((h % 360) + 360) % 360; const f = n => { const k = (n + h / 60) % 6; return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)))); }; return [f(5), f(3), f(1)]; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const oval = (cx, cy, rx, ry = rx) => (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
const bar = (ax, ay, bx, by, r) => (x, y) => { const vx = bx - ax, vy = by - ay, k = clamp(((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy || 1), 0, 1); return Math.hypot(x - ax - k * vx, y - ay - k * vy) <= r; };
const poly = (...p) => (x, y) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };

export function slimeFigure(seed, want = {}) {
  const r = rng(seed), U = (a, b) => a + (b - a) * r(), yes = p => r() < p, pick = (...l) => l[Math.floor(r() * l.length)], o = {}, choose = (k, v) => (o[k] = k in want ? want[k] : v);
  // ── what kind of slime ──
  const H = choose("H", Math.round(yes(0.75) ? U(16, 64) : U(64, 110)));   // the body; a crown comes on top
  choose("shape", pick("dome", "dome", "dome", "ball", "drop", "flat", "cube", "drips")); choose("line", yes(0.2) ? 0 : H > 60 && yes(0.3) ? 2 : 1);
  choose("eyes", pick("none", "dots", "dots", "oval", "oval", "white", "angry")); choose("mouth", o.eyes === "none" ? "none" : pick("none", "none", "line", "open", "teeth"));
  choose("shine", pick("none", "dot", "dot", "two", "streak")); choose("core", pick("none", "none", "none", "ball", "bones", "hole")); choose("top", pick("none", "none", "none", "none", "crown", "leaf", "horn", "feeler"));
  choose("tones", pick(1, 3, 3, 4)); choose("wide", { dome: U(1.1, 1.6), ball: U(0.95, 1.15), drop: U(0.95, 1.2), flat: U(1.7, 2.4), cube: U(0.9, 1.15), drips: U(1.1, 1.5) }[o.shape]); choose("inkTint", yes(0.6));
  const W = H * o.wide, up = { crown: 0.3, leaf: 0.35, horn: 0.25, feeler: 0.4 }[o.top] * H || 0, pad = 4, w = Math.ceil(W) + 2 * pad, h = Math.ceil(H + up) + 2 * pad, cx = pad + W / 2, y1 = pad + up + H, y0 = y1 - H, cy = (y0 + y1) / 2;
  // ── colours ──
  const hue = choose("hue", U(0, 360)), sat = choose("sat", yes(0.12) ? U(0, 0.12) : U(0.35, 0.85)), val = choose("val", yes(0.15) ? U(0.35, 0.5) : U(0.6, 0.92)), turn = pick(-18, 0, 18);
  const ramp = { 1: [0], 3: [-1, 0, 1], 4: [-1.6, -0.7, 0, 1] }[o.tones].map(k => hsv(hue + turn * k, clamp(sat - 0.1 * k, 0, 1), clamp(val + 0.14 * k, 0.08, 1)));
  const ink = o.inkTint ? hsv(hue + turn, clamp(sat + 0.1, 0, 0.9), 0.16 + 0.1 * val) : [24, 20, 30], white = [250, 252, 255];
  const rgba = new Uint8ClampedArray(w * h * 4), main = new Uint8Array(w * h), ok = new Uint32Array(w * h);
  // ── the body ──
  const body = {
    dome: (x, y) => { const t = (y - y0) / H; if (t < 0 || t > 1) return false; const a = t < 0.72 ? Math.sqrt(1 - ((0.72 - t) / 0.72) ** 2) : 1 - 0.5 * ((t - 0.72) / 0.28) ** 2 * 0.35; return Math.abs(x - cx) <= W / 2 * a; },
    ball: oval(cx, cy, W / 2, H / 2),
    drop: (x, y) => { const t = (y - y0) / H; if (t < 0 || t > 1) return false; const a = t < 0.35 ? 0.62 * (t / 0.35) ** 1.5 : Math.sqrt(Math.max(0, 1 - ((t - 0.66) / 0.42) ** 2)); return Math.abs(x - cx) <= W / 2 * Math.min(1, Math.max(a, t < 0.35 ? 0 : 0.62 * (t < 0.5 ? 1 : 0))); },
    flat: (x, y) => { const t = (y - y0) / H; return t >= 0 && t <= 1 && Math.abs(x - cx) <= W / 2 * (1 - Math.abs(1 - t) ** 2.4) ** 0.6; },
    cube: (x, y) => { const c = 0.14 * H, dx = Math.max(0, Math.abs(x - cx) - W / 2 + c), dy = Math.max(0, Math.abs(y - cy) - H / 2 + c); return Math.hypot(dx, dy) <= c; },
    drips: (x, y) => { const t = (y - y0) / H; if (t < 0 || t > 1) return false; if (t < 0.8) return Math.abs(x - cx) <= W / 2 * Math.sqrt(1 - ((0.8 - t) / 0.8) ** 2); const u = (x - cx) / (W / 2); return Math.abs(u) <= 1 && t <= 0.86 + 0.14 * Math.abs(Math.cos(u * 4.2 + 0.4)) ** 0.5; }
  }[o.shape];
  const hole = o.core === "hole" ? oval(cx - 0.22 * W, cy + 0.14 * H, Math.max(1.6, 0.13 * W), Math.max(1.6, 0.14 * H)) : null, solid = (x, y) => body(x + 0.5, y + 0.5) && !(hole && hole(x + 0.5, y + 0.5));
  const rim = (f, x, y, n) => { for (let b = -n; b <= n; b++) for (let a = -n; a <= n; a++) if (Math.abs(a) + Math.abs(b) <= n && !f(x + a, y + b)) return true; return false; };
  const put = (x, y, c, id, more = []) => { if (x < 0 || y < 0 || x >= w || y >= h) return; const i = y * w + x; rgba.set([...c, 255], i * 4); main[i] = L[id]; ok[i] = 1 << L[id]; for (const m of more) ok[i] |= 1 << L[m]; };
  const lx = -0.45, ly = -0.75;   // the light comes from above, a bit from behind
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!solid(x, y)) continue;
    const u = (x + 0.5 - cx) / (W / 2), v = (y + 0.5 - cy) / (H / 2), s = 0.5 + 0.42 * (u * lx + v * ly) - 0.12 * (u * u + v * v), tone = ramp[clamp(Math.floor((s + 0.12) * ramp.length), 0, ramp.length - 1)];
    put(x, y, o.line && rim(solid, x, y, o.line) ? ink : tone, "body");
  }
  /** something on or in the body; line: with an outline of its own */
  const thing = (id, c, f, { line = null, inside = true, more = [] } = {}) => {
    const at = (x, y) => f(x + 0.5, y + 0.5) && (!inside || (solid(x, y) && !rim(solid, x, y, Math.max(1, o.line))));
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (at(x, y)) put(x, y, line && rim(at, x, y, 1) ? line : typeof c === "function" ? c(x, y) : c, id, more);
  };
  // ── inside ──
  if (o.core === "ball") { const c = hsv(hue + pick(150, 180, 40), U(0.4, 0.8), U(0.7, 0.95)), x = cx + (o.eyes === "none" ? U(-0.12, 0.05) : U(-0.28, -0.18)) * W, y = cy + (o.eyes === "none" ? 0.1 : 0.2) * H, q = Math.max(1.8, U(0.12, 0.18) * H); thing("core", c, oval(x, y, q), { line: H > 28 && yes(0.5) ? ink : null }); if (q > 3) thing("core", white, oval(x - q * 0.35, y - q * 0.35, Math.max(0.8, q * 0.22))); }
  if (o.core === "bones") { const c = [226, 222, 200], k = Math.max(0.8, 0.022 * H), bone = (ax, ay, bx, by) => thing("core", c, (x, y) => bar(ax, ay, bx, by, k)(x, y) || oval(ax, ay, k * 1.7)(x, y) || oval(bx, by, k * 1.7)(x, y)); bone(cx - 0.3 * W, cy + 0.22 * H, cx - 0.08 * W, cy + 0.12 * H); bone(cx - 0.18 * W, cy + 0.36 * H, cx + 0.05 * W, cy + 0.31 * H); if (H > 30) thing("core", c, oval(cx - 0.22 * W, cy - 0.02 * H, 0.07 * H)); }
  // ── the face, looking right ──
  const fx = cx + U(0.1, 0.2) * W, fy = y0 + U(0.42, 0.52) * H, gap = clamp(U(0.11, 0.17) * W, 2, 0.2 * W), er = Math.max(0.9, U(0.035, 0.065) * H), dark = [22, 18, 28];
  if (o.eyes !== "none") for (const s of [-1, 1]) {
    const x = fx + s * gap, e = s > 0 ? er * 0.95 : er;
    if (o.eyes === "dots") thing("eyes", dark, oval(x, fy, e, e * 1.05));
    if (o.eyes === "oval") { thing("eyes", dark, oval(x, fy, e * 1.05, e * 1.8)); if (H > 24) thing("eyes", white, oval(x - e * 0.3, fy - e * 0.8, Math.max(0.7, e * 0.35))); }
    if (o.eyes === "white") { thing("eyes", white, oval(x, fy, e * 1.6, e * 1.7), { line: H > 40 ? dark : null }); thing("eyes", dark, oval(x + e * 0.5, fy + e * 0.2, Math.max(0.8, e * 0.7))); }
    if (o.eyes === "angry") thing("eyes", dark, poly([x - e * 1.6, fy - e * (s > 0 ? -0.6 : 1.4)], [x + e * 1.6, fy - e * (s > 0 ? 1.4 : -0.6)], [x + e * 1.2, fy + e * 1.2], [x - e * 1.2, fy + e * 1.2]));
  }
  const my = fy + Math.max(2.6, er * 1.8 + 0.1 * H), mw = Math.max(1.6, gap * 0.8);
  if (o.mouth === "line") thing("mouth", dark, (x, y) => Math.abs(x - fx) <= mw && Math.abs(y - my - 0.12 * mw * (1 - ((x - fx) / mw) ** 2)) <= Math.max(0.5, 0.012 * H));
  if (o.mouth === "open" || o.mouth === "teeth") { thing("mouth", [120, 24, 40], (x, y) => y >= my - 0.5 && oval(fx, my - 0.5, mw, Math.max(1.2, 0.09 * H))(x, y), { line: H > 34 ? dark : null }); if (o.mouth === "teeth" && H > 24) for (const s of [-0.5, 0.5]) thing("mouth", white, (x, y) => Math.abs(x - fx - s * mw) <= Math.max(0.5, 0.018 * H) && y >= my - 0.5 && y <= my + 0.04 * H); }
  // ── highlights: they may just as well stay with the body ──
  const hx = cx - U(0.18, 0.26) * W, hy = y0 + U(0.2, 0.28) * H, q = Math.max(0.8, 0.05 * H);
  if (o.shine !== "none") thing("shine", white, o.shine === "streak" ? bar(hx - q, hy + 1.6 * q, hx + 1.6 * q, hy - 0.4 * q, q * 0.8) : oval(hx, hy, q * 1.3, q), { more: ["body"] });
  if (o.shine === "two") thing("shine", white, oval(hx - 1.8 * q, hy + 2.6 * q, q * 0.6, q * 0.6), { more: ["body"] });
  // ── on top ──
  const tx = cx, ty = y0 + (o.shape === "drop" ? 0.16 : o.shape === "cube" ? 0.03 : 0.07) * H, tw = Math.max(3, 0.19 * H), gold = [240, 190, 60], gold2 = [196, 134, 40], green = [86, 168, 62];
  const tl = o.line ? ink : null, out = { line: tl, inside: false };
  if (o.top === "crown") { const b = 0.28 * H, t = [[tx - tw, ty + 0.04 * H], [tx - tw * 1.15, ty - b], [tx - tw * 0.5, ty - b * 0.45], [tx, ty - b], [tx + tw * 0.5, ty - b * 0.45], [tx + tw * 1.15, ty - b], [tx + tw, ty + 0.04 * H]]; thing("top", (x, y) => (y > ty - 0.06 * H ? gold2 : gold), poly(...t), out); }
  if (o.top === "leaf") { thing("top", [110, 78, 46], bar(tx, ty + 0.03 * H, tx + 0.03 * H, ty - 0.18 * H, Math.max(0.7, 0.02 * H)), { inside: false }); thing("top", green, oval(tx + 0.17 * H, ty - 0.22 * H, Math.max(2, 0.15 * H), Math.max(1.4, 0.075 * H)), out); }
  if (o.top === "horn") thing("top", [232, 222, 196], poly([tx - 0.09 * H, ty + 0.05 * H], [tx + 0.1 * H, ty - 0.24 * H], [tx + 0.12 * H, ty + 0.05 * H]), out);
  if (o.top === "feeler") { thing("top", ink, bar(tx, ty, tx + 0.08 * H, ty - 0.26 * H, Math.max(0.6, 0.016 * H)), { inside: false }); thing("top", [236, 92, 92], oval(tx + 0.09 * H, ty - 0.3 * H, Math.max(1.4, 0.07 * H)), out); }
  const f = frameFromRegion(rgba, w, h);
  let x0 = w, yy = h;
  for (let i = 0; i < w * h; i++) if (main[i]) { x0 = Math.min(x0, i % w); yy = Math.min(yy, Math.floor(i / w)); }
  const crop = a => { const t = new a.constructor(f.w * f.h); for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) t[y * f.w + x] = a[(y + yy) * w + x + x0]; return t; };
  return { f, main: crop(main), ok: crop(ok), what: o };
}

/** outlines between two parts may belong to either */
export function slimeScore(g, lab) {
  const { f, main, ok } = g, n = f.w * f.h, parts = {};
  let all = 0, right = 0;
  for (let i = 0; i < n; i++) {
    if (!main[i]) continue;
    let may = ok[i];
    if (0.3 * f.rgba[i * 4] + 0.59 * f.rgba[i * 4 + 1] + 0.11 * f.rgba[i * 4 + 2] < 60) for (const j of [i - 1, i + 1, i - f.w, i + f.w]) if (j >= 0 && j < n) may |= ok[j];
    const good = (may >>> lab[i]) & 1;
    all++; right += good;
    const p = (parts[slime.parts[main[i] - 1].id] ||= [0, 0]);
    p[1]++; p[0] += good;
  }
  return { all: right / all, parts };
}
