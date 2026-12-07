/**
 * Tools for cutting a standing picture into parts, whatever kind of body it is (the kinds: shared/bodies.js; the human cut: slice.js).
 * Pure functions on RGBA arrays (browser + Node, no node: modules); nothing here changes its inputs.
 *
 *   look(frame)                          what the rest needs to know about a picture: { w, h, n, op, dark (outline), key (colour), line, H … }
 *   patches(P), areas(P, on), islands(P, of), spanOf(P, px), axisOf(P, px), beside(P, i), around(P, i, r)     areas and neighbours
 *   settle(P, p, N), outlines(P, out, z, …), tidy(P, out, min)     how likely each part is → whole parts (a net's answer: seer.js)
 *   realSize(frame)                      pixel art blown up 2, 3, … times → its real size
 *   pieceAt(frame, labels, i, to, z)     the pixels of the thing at pixel i with its outline (one click of 填充)
 *   pictureOf(P, m, add, opts)           the pixels of a part: the visible ones m and the invented ones `add`, outlined
 *   turnedCopy(P, pic, opts)             a limb again somewhere else, darker (a far limb behind the near one)
 *   assemble(P, opts)                    pictures + joints → the parts of a rig; restMatch(P, rig): is standing = the picture?
 *
 * labels: a number per pixel, 0 = empty, i + 1 = the i-th part of the kind. z: [-1, z of label 1, z of label 2, …].
 */
import { rotateSprite, placeSprite } from "./rig.js";

// ─── the picture ───────────────────────────────────────────────────────────────

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const half = v => Math.floor(v) + 0.5;
export const pt = (x, y) => ({ x: half(x), y: half(y) });
export const lum = (r, g, b) => 0.3 * r + 0.59 * g + 0.11 * b;

/** what the steps below need to know about a picture: opaque, outline-dark, colour key, silhouette box */
export function look(frame) {
  const { rgba, w, h } = frame, n = w * h;
  const op = new Uint8Array(n), dark = new Uint8Array(n), key = new Uint32Array(n), kind = new Uint8Array(n);
  let x0 = w, x1 = -1, y0 = h, y1 = -1;
  const edge = new Map();
  for (let i = 0; i < n; i++) {
    if (rgba[i * 4 + 3] < 128) continue;
    op[i] = 1;
    kind[i] = kindOf(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]);
    key[i] = ((rgba[i * 4] << 16) | (rgba[i * 4 + 1] << 8) | rgba[i * 4 + 2]) + 0x1000000;
    const x = i % w, y = (i / w) | 0;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  for (let i = 0; i < n; i++) {
    if (!op[i]) continue;
    const x = i % w;
    if (x === 0 || x === w - 1 || i < w || i >= n - w || !op[i - 1] || !op[i + 1] || !op[i - w] || !op[i + w]) edge.set(key[i], (edge.get(key[i]) || 0) + 1);
  }
  // the outline colour: the most common colour on the rim of the silhouette, if it is dark
  let line = 0, best = 0;
  for (const [k, c] of edge) if (c > best && lum((k >> 16) & 255, (k >> 8) & 255, k & 255) < 70) { best = c; line = k; }
  const lr = (line >> 16) & 255, lg = (line >> 8) & 255, lb = line & 255;
  // it is an outline when it goes around most of the figure (dark trousers are not)
  const near = k => Math.hypot(((k >> 16) & 255) - lr, ((k >> 8) & 255) - lg, (k & 255) - lb) < 22;
  let edges = 0, inked = 0;
  for (const [k, c] of edge) { edges += c; if (line && near(k)) inked += c; }
  if (line && inked >= edges * 0.5) { for (let i = 0; i < n; i++) if (op[i] && near(key[i])) dark[i] = 1; } else line = 0;
  if (!line) {
    // no outlines: the darkest colour of the picture draws the rims of filled-in areas
    let dl = Infinity;
    for (let i = 0; i < n; i++) if (op[i]) { const v = lum(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]); if (v < dl) { dl = v; line = key[i]; } }
  }
  return { rgba, w, h, n, op, dark, key, kind, line, hasLines: dark.some(v => v), x0, x1, y0, y1, H: y1 - y0 + 1 };
}

const hueSat = (r, g, b) => {
  const M = Math.max(r, g, b), c = M - Math.min(r, g, b);
  return [c ? ((M === r ? (g - b) / c : M === g ? (b - r) / c + 2 : (r - g) / c + 4) * 60 + 360) % 360 : 0, M ? c / M : 0];
};
const COOL = 1, RED = 2, GREEN = 3;
/**
 * The kinds of colour that never share a patch: dyed cloth in blue / violet, red, green, and 0 = everything else (metal, gold,
 * leather, white, hair, skin).
 */
function kindOf(r, g, b) {
  if (b > r + 12) return COOL;
  const [h, s] = hueSat(r, g, b);
  if (s > 0.3 && h >= 240 && h <= 335 && Math.max(r, g, b) > 60) return COOL;
  if (s > 0.6 && (h > 335 || h < 11)) return RED;
  if (s > 0.28 && h > 70 && h < 185) return GREEN;
  return 0;
}

// ─── patches (for a fill) ──────────────────────────────────────────────────────

/**
 * Patches: areas between outlines. Different kinds of colour (kindOf) never share a patch, and areas that only touch through
 * a gap of one pixel are separate. → { id: Int16Array (−1 = none), list: [{ n, cx, cy, x0, x1, y0, y1, kind, px }] }
 */
export function patches(P) {
  const { w, n, op, dark, kind } = P;
  const inside = i => op[i] && !dark[i];
  // cores: 2 × 2 blocks of one kind
  const core = new Uint8Array(n);
  for (let y = 0; y < P.h - 1; y++) for (let x = 0; x < w - 1; x++) {
    const i = y * w + x, q = [i, i + 1, i + w, i + w + 1];
    if (q.every(inside) && q.every(j => kind[j] === kind[i])) for (const j of q) core[j] = 1;
  }
  const id = new Int16Array(n).fill(-1), list = [];
  const grow = (s, ok, linked) => {
    const k = list.length, px = [s];
    id[s] = k;
    for (let a = 0; a < px.length; a++) {
      const i = px[a], x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j < 0 || j >= n || id[j] >= 0 || !inside(j) || !ok(j) || kind[i] !== kind[j]) continue;
        if (!linked(i, j)) continue;
        id[j] = k; px.push(j);
      }
    }
    list.push({ px });
  };
  // two core pixels belong together when a 2 × 2 block holds both
  const block = (i, j) => {
    const full = a => a >= 0 && a + w + 1 < n && a % w < w - 1 && [a, a + 1, a + w, a + w + 1].every(q => inside(q) && kind[q] === kind[a]);
    const a = Math.min(i, j);
    return Math.abs(i - j) === 1 ? full(a) || full(a - w) : full(a) || (a % w > 0 && full(a - 1));
  };
  for (let s = 0; s < n; s++) if (core[s] && id[s] < 0) grow(s, j => core[j], block);
  const cores = list.length;
  for (let s = 0; s < n; s++) if (inside(s) && id[s] < 0) grow(s, j => !core[j], () => true);
  for (let k = 0; k < list.length; k++) {
    const p = list[k];
    let sx = 0, sy = 0;
    Object.assign(p, { n: p.px.length, core: k < cores, x0: w, x1: -1, y0: P.h, y1: -1 });
    for (const i of p.px) {
      const x = i % w, y = (i / w) | 0;
      sx += x + 0.5; sy += y + 0.5;
      p.x0 = Math.min(p.x0, x); p.x1 = Math.max(p.x1, x); p.y0 = Math.min(p.y0, y); p.y1 = Math.max(p.y1, y);
    }
    p.cx = sx / p.n; p.cy = sy / p.n; p.kind = kind[p.px[0]];
    // patches it touches without an outline in between: patch → how many pixel edges
    p.touch = new Map();
    for (const i of p.px) {
      const x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < n && id[j] >= 0 && id[j] !== k) p.touch.set(id[j], (p.touch.get(id[j]) || 0) + 1);
    }
  }
  return { id, list };
}

/** box and middle of some pixels */
export function spanOf(P, px) {
  const b = { x0: P.w, x1: -1, y0: P.h, y1: -1, cx: 0, cy: 0, n: px.length };
  for (const i of px) { const x = i % P.w, y = (i / P.w) | 0; b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x); b.y0 = Math.min(b.y0, y); b.y1 = Math.max(b.y1, y); b.cx += (x + 0.5) / px.length; b.cy += (y + 0.5) / px.length; }
  return b;
}

/** areas of `on` pixels that touch: [[pixel, …], …] */
export function areas(P, on) {
  const done = new Uint8Array(P.n), out = [];
  for (let s = 0; s < P.n; s++) {
    if (!on(s) || done[s]) continue;
    const px = [s];
    done[s] = 1;
    for (let a = 0; a < px.length; a++) for (const j of beside(P, px[a])) if (!done[j] && on(j)) { done[j] = 1; px.push(j); }
    out.push(px);
  }
  return out;
}
/** the 4 neighbours of a pixel inside the picture */
export const beside = (P, i) => { const x = i % P.w; return [x > 0 ? i - 1 : -1, x < P.w - 1 ? i + 1 : -1, i - P.w, i + P.w].filter(j => j >= 0 && j < P.n); };
/** … and the ones up to r away, corners too */
export const around = (P, i, r) => {
  const x = i % P.w, y = (i / P.w) | 0, q = [];
  for (let b = Math.max(0, y - r); b <= Math.min(P.h - 1, y + r); b++) for (let a = Math.max(0, x - r); a <= Math.min(P.w - 1, x + r); a++) if (a !== x || b !== y) q.push(b * P.w + a);
  return q;
};

/** the long axis of some pixels: their middle and the direction */
export function axisOf(P, px) {
  const pts = px.map(i => [i % P.w + 0.5, ((i / P.w) | 0) + 0.5]), n = pts.length, mx = pts.reduce((s, q) => s + q[0], 0) / n, my = pts.reduce((s, q) => s + q[1], 0) / n;
  let xx = 0, yy = 0, xy = 0;
  for (const [x, y] of pts) { xx += (x - mx) ** 2; yy += (y - my) ** 2; xy += (x - mx) * (y - my); }
  const a = Math.atan2(2 * xy, xx - yy) / 2;
  return { pts, mx, my, ux: Math.cos(a), uy: Math.sin(a) };
}

export const segDist = (x, y, a, b) => {
  const vx = b.x - a.x, vy = b.y - a.y, l = vx * vx + vy * vy;
  const k = l ? clamp(((x - a.x) * vx + (y - a.y) * vy) / l, 0, 1) : 0;
  return Math.hypot(x - a.x - k * vx, y - a.y - k * vy);
};

// ─── how likely each part is → whole parts ──────────────────────────────────────

/**
 * The net says for every pixel by itself how likely each part is, and doesn't see the lines of the drawing sharply. Here the pixels of one
 * piece of the drawing agree with each other: what is likely flows between neighbours of the same colour and hardly across an outline.
 */
export function settle(P, p, N) {
  const { w, n, op, dark, rgba } = P, q = p.slice(), right = new Float32Array(n), down = new Float32Array(n);
  const flow = (i, j) => {
    if (!op[i] || !op[j]) return 0;
    if (dark[i] || dark[j]) return dark[i] && dark[j] ? 0.25 : 0.06;
    const d = Math.hypot(rgba[i * 4] - rgba[j * 4], rgba[i * 4 + 1] - rgba[j * 4 + 1], rgba[i * 4 + 2] - rgba[j * 4 + 2]);
    return 0.25 + 4 * Math.exp(-((d / 45) ** 2));
  };
  for (let i = 0; i < n; i++) { if (i % w < w - 1) right[i] = flow(i, i + 1); if (i + w < n) down[i] = flow(i, i + w); }
  for (let round = 0; round < 60; round++) for (let k = 0; k < n; k++) {
    const i = round % 2 ? n - 1 - k : k;
    if (!op[i]) continue;
    const own = dark[i] ? 0.3 : 0.12, a = i % w ? right[i - 1] : 0, b = right[i], c = i >= w ? down[i - w] : 0, d = down[i], s = own + a + b + c + d;
    for (let o = 0; o < N; o++) q[i * N + o] = (own * p[i * N + o] + (a && a * q[(i - 1) * N + o]) + (b && b * q[(i + 1) * N + o]) + (c && c * q[(i - w) * N + o]) + (d && d * q[(i + w) * N + o])) / s;
  }
  return q;
}

/** areas of one value of `of` that touch (8 neighbours): [{ v, px }] */
export function islands(P, of) {
  const done = new Uint8Array(P.n), out = [];
  for (let s = 0; s < P.n; s++) {
    if (done[s] || of[s] < 0) continue;
    const px = [s];
    done[s] = 1;
    for (let a = 0; a < px.length; a++) for (const j of around(P, px[a], 1)) if (!done[j] && of[j] === of[s]) { done[j] = 1; px.push(j); }
    out.push({ v: of[s], px });
  }
  return out;
}

/**
 * Pixels without a part (0 in `out`: the outlines) get one: the front-most part beside them (z), then whatever is around and costs the least.
 * price(i, label), nearest(i): the label for a pixel with nothing around, root: … and when that doesn't know either. Changes out.
 */
export function outlines(P, out, z, nearest, price, root) {
  const first = [];
  for (let i = 0; i < P.n; i++) {
    if (!P.op[i] || out[i]) continue;
    const x = i % P.w;
    let l = 0;
    for (const j of [x > 0 ? i - 1 : -1, x < P.w - 1 ? i + 1 : -1, i - P.w, i + P.w]) if (j >= 0 && j < P.n && out[j] && z[out[j]] > z[l]) l = out[j];
    if (l) first.push([i, l]);
  }
  for (const [i, l] of first) out[i] = l;
  for (let pass = 0; pass < P.w + P.h; pass++) {
    const next = [];
    let left = 0;
    for (let i = 0; i < P.n; i++) {
      if (!P.op[i] || out[i]) continue;
      left++;
      const near = new Map();
      for (const j of around(P, i, 1)) if (out[j]) near.set(out[j], (near.get(out[j]) || 0) + 1);
      if (!near.size) continue;
      let l = 0, best = -Infinity;
      for (const [k, c] of near) { const v = 0.25 * c - price(i, k); if (v > best) { best = v; l = k; } }
      next.push([i, l]);
    }
    if (!left) return;
    if (!next.length) { for (let i = 0; i < P.n; i++) if (P.op[i] && !out[i]) out[i] = nearest(i) || root; return; }
    for (const [i, l] of next) out[i] = l;
  }
}

/** islands smaller than `min` pixels join the part around them */
export function tidy(P, out, min) {
  for (let pass = 0; pass < 3; pass++) {
    const seen2 = new Uint8Array(P.n);
    let changed = false;
    for (let s = 0; s < P.n; s++) {
      if (!out[s] || seen2[s]) continue;
      const l = out[s], px = [s], c = new Map();
      seen2[s] = 1;
      for (let a = 0; a < px.length; a++) for (const j of around(P, px[a], 1)) {
        if (!out[j]) continue;
        if (out[j] === l) { if (!seen2[j]) { seen2[j] = 1; px.push(j); } } else c.set(out[j], (c.get(out[j]) || 0) + 1);
      }
      if (px.length >= min || !c.size) continue;
      const to = [...c].sort((a, b) => b[1] - a[1])[0][0];
      for (const i of px) out[i] = to;
      changed = true;
    }
    if (!changed) return;
  }
}

// ─── the size of the pixels ────────────────────────────────────────────────────

/** pixel art blown up 2, 3, … times: the picture in its real size, and how many times (the guess is made on that) */
export function realSize(frame) {
  const { rgba, w, h } = frame;
  let px = small.get(rgba);
  if (px && px.w === w && px.h === h) return px;
  const all = rgba.byteOffset % 4 ? rgba.slice() : rgba, c = new Uint32Array(all.buffer, all.byteOffset, w * h), fits = k => {
    if (w % k || h % k || h / k < 16) return false;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (c[y * w + x] !== c[(y - y % k) * w + x - x % k] && (rgba[(y * w + x) * 4 + 3] >= 128 || rgba[((y - y % k) * w + x - x % k) * 4 + 3] >= 128)) return false;
    return true;
  };
  const k = [8, 7, 6, 5, 4, 3, 2].find(fits) || 1;
  px = { w, h, k, frame };
  if (k > 1) {
    const W = w / k, H = h / k, o = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) o.set(rgba.subarray((y * k * w + x * k) * 4, (y * k * w + x * k) * 4 + 4), (y * W + x) * 4);
    px.frame = { rgba: o, w: W, h: H };
  }
  small.set(rgba, px);
  return px;
}
const small = new WeakMap();
/** joints with every number through f */
export const times = (J, f) => Object.fromEntries(Object.entries(J).map(([id, p]) => [id, p && { x: f(p.x), y: f(p.y) }]));
/** the same picture in its real size, and labels on it */
export const shrunk = (frame, labels, k, f) => Uint8Array.from({ length: f.w * f.h }, (_, i) => labels[((i / f.w) | 0) * k * frame.w + (i % f.w) * k]);
export const blownUp = (frame, px, k, f) => px.flatMap(i => Array.from({ length: k * k }, (_, q) => (((i / f.w) | 0) * k + ((q / k) | 0)) * frame.w + (i % f.w) * k + q % k));

/** labels from outside made usable: every opaque pixel has a part (1 … count, else the guessed one), the others none */
export function cleanedLabels(frame, labels, count, guess) {
  const n = frame.w * frame.h, out = new Uint8Array(n), todo = [];
  for (let i = 0; i < n; i++) {
    if (frame.rgba[i * 4 + 3] < 128) continue;
    const v = labels ? labels[i] : 0;
    if (Number.isInteger(v) && v >= 1 && v <= count) out[i] = v; else todo.push(i);
  }
  if (todo.length) { const g = guess(); for (const i of todo) out[i] = g[i]; }
  return out;
}

/**
 * The thing at a pixel, for a fill: the whole area between the outlines (of the part it is in now) and the outline around it,
 * as far as that isn't the outline of something in front of `to` (a label). → pixels
 */
export function pieceAt(frame, labels, at, to, zs) {
  const real = realSize(frame);
  if (!labels[at]) return [];
  if (real.k > 1) {
    const f = real.frame, i = Math.floor(((at / frame.w) | 0) / real.k) * f.w + Math.floor(at % frame.w / real.k);
    return blownUp(frame, pieceAt(f, shrunk(frame, labels, real.k, f), i, to, zs), real.k, f);
  }
  const P = look(frame), pat = patches(P), mine = labels[at], same = j => P.op[j] && labels[j] === mine;
  const grow = (s, ok) => { const px = [s], on = new Set(px); for (let a = 0; a < px.length; a++) for (const j of beside(P, px[a])) if (!on.has(j) && ok(j)) { on.add(j); px.push(j); } return on; };
  // on an outline: what it goes around
  let s = at;
  if (P.dark[at]) {
    const c = new Map(), id = j => pat.id[j];
    for (const j of around(P, at, 1)) if (same(j) && !P.dark[j] && id(j) >= 0) c.set(id(j), [...(c.get(id(j)) || []), j]);
    const top = [...c.values()].sort((a, b) => b.length - a.length)[0];
    if (!top) return [...grow(at, j => same(j) && P.dark[j])];
    s = top[0];
  }
  const set = pat.id[s] >= 0 ? grow(s, j => same(j) && pat.id[j] === pat.id[s]) : grow(s, j => same(j) && !P.dark[j]);
  // specks in it (an eye, a rivet) and its shading: small areas that touch nothing else
  for (const p of pat.list) if (p.n <= Math.max(3, 0.3 * set.size) && !set.has(p.px[0]) && same(p.px[0]) && p.touch.size && p.px.some(i => beside(P, i).some(j => set.has(j))) && !p.px.some(i => beside(P, i).some(j => P.op[j] && !P.dark[j] && !set.has(j) && pat.id[j] !== pat.id[i]))) for (const i of p.px) set.add(i);
  const z = zs[to] ?? zs[mine], rim = [];
  for (const i of set) for (const j of around(P, i, 1)) {
    if (!P.op[j] || !P.dark[j] || set.has(j) || labels[j] === to) continue;
    if (beside(P, j).every(k => !P.op[k] || P.dark[k] || set.has(k) || labels[k] === to || zs[labels[k]] < z)) rim.push(j);
  }
  for (const j of rim) set.add(j);
  return [...set];
}

// ─── hidden pixels ─────────────────────────────────────────────────────────────

/** is (x, y) inside the convex polygon? */
export const inHull = (hull, x, y) => {
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i], b = hull[(i + 1) % hull.length];
    if ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) < -1e-6) return false;
  }
  return hull.length > 2;
};
export function hullOf(points) {
  const p = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const side = q => { const s = []; for (const v of q) { while (s.length > 1 && cross(s.at(-2), s.at(-1), v) <= 0) s.pop(); s.push(v); } s.pop(); return s; };
  return [...side(p), ...side(p.slice().reverse())];
}

/**
 * Fill `add` (pixels to invent) of a part from its visible pixels `vis`: every pixel takes the colour of the nearest
 * visible one, distance counted cheaply along the direction `flow` (bands of a breastplate run on sideways, folds of
 * a cape upwards; only colours that make up `share` of the part), then single odd pixels are smoothed away; the rim gets the outline colour.
 */
export function fillColors(P, vis, add, flow, share = 0, shade = null) {
  const { w, h, n, key } = P, out = new Uint32Array(n);
  const src = new Int32Array(n).fill(-1), dist = new Float32Array(n).fill(1e9);
  let any = false;
  for (let i = 0; i < n; i++) if (vis[i] && !P.dark[i]) { src[i] = i; dist[i] = 0; any = true; }
  // odd colours (a hem, a buckle) are not carried on into the hidden area
  if (any && share) {
    const c = new Map();
    let all = 0;
    for (let i = 0; i < n; i++) if (src[i] >= 0) { c.set(key[i], (c.get(key[i]) || 0) + 1); all++; }
    // (a picture that wasn't reduced to a few colours has the same cloth in twenty hardly different ones: they count together)
    if (c.size > 24) { const l = [...c].map(([k, v]) => [k, (k >> 16) & 255, (k >> 8) & 255, k & 255, v]); for (const a of l) c.set(a[0], l.reduce((t, b) => t + (Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) + Math.abs(a[3] - b[3]) < 48 ? b[4] : 0), 0)); }
    if ([...c.values()].some(v => v >= share * all)) for (let i = 0; i < n; i++) if (src[i] >= 0 && c.get(key[i]) < share * all) { src[i] = -1; dist[i] = 1e9; }
  }
  if (!any) for (let i = 0; i < n; i++) if (vis[i]) { src[i] = i; dist[i] = 0; any = true; }
  if (!any) return out;
  const [fx, fy] = flow;   // unit vector of the cheap direction
  const step = (dx, dy) => { const a = Math.abs(dx * fx + dy * fy), c = Math.abs(dx * fy - dy * fx); return a + 2.2 * c; };
  const NX = [-1, 0, -1, 1], NY = [0, -1, -1, -1], NC = NX.map((dx, k) => step(dx, NY[k]));
  // only around the hidden area; when there is nothing to copy from near it, in the whole picture
  let ax = w, ay = h, bx = -1, by = -1;
  for (let i = 0; i < n; i++) if (add[i]) { const x = i % w, y = (i / w) | 0; if (x < ax) ax = x; if (x > bx) bx = x; if (y < ay) ay = y; if (y > by) by = y; }
  if (bx < 0) return out;
  const spread = (x0, y0, x1, y1) => {
    for (let round = 0, moved = true; round < 6 && moved; round++) {
      moved = false;
      for (const s of [1, -1]) for (let y = s > 0 ? y0 : y1; y >= y0 && y <= y1; y += s) for (let x = s > 0 ? x0 : x1; x >= x0 && x <= x1; x += s) {
        const i = y * w + x;
        let d = dist[i], from = -1;
        for (let k = 0; k < 4; k++) {
          const X = x + s * NX[k], Y = y + s * NY[k];
          if (X < x0 || Y < y0 || X > x1 || Y > y1) continue;
          const j = Y * w + X, v = dist[j] + NC[k];
          if (v < d - 1e-4) { d = v; from = j; }
        }
        if (from >= 0) { dist[i] = d; src[i] = src[from]; moved = true; }
      }
    }
  };
  spread(Math.max(0, ax - 6), Math.max(0, ay - 6), Math.min(w - 1, bx + 6), Math.min(h - 1, by + 6));
  for (let i = 0; i < n; i++) if (add[i] && src[i] < 0) { spread(0, 0, w - 1, h - 1); break; }
  for (let i = 0; i < n; i++) if (add[i] && src[i] >= 0) out[i] = shade && dist[i] > 3 ? shade(key[src[i]]) : key[src[i]];
  // smooth: a filled pixel whose neighbours mostly agree on another colour takes it
  const prev = out.slice();
  for (let i = 0; i < n; i++) {
    if (!add[i]) continue;
    const c = new Map();
    for (const j of around(P, i, 1)) { const k = add[j] ? prev[j] : vis[j] && !P.dark[j] ? key[j] : 0; if (k) c.set(k, (c.get(k) || 0) + 1); }
    const top = [...c].sort((a, b) => b[1] - a[1])[0];
    if (top && top[1] >= 5 && (c.get(prev[i]) || 0) < 2) out[i] = top[0];
  }
  return out;
}

/** a colour of the picture about `k` times as bright (for the far limbs) */
export function darker(P, k) {
  const pal = [...new Set(P.key)].filter(Boolean).map(c => [(c >> 16) & 255, (c >> 8) & 255, c & 255, c]);
  const memo = new Map();
  return c => {
    if (memo.has(c)) return memo.get(c);
    const r = ((c >> 16) & 255) * k, g = ((c >> 8) & 255) * k, b = (c & 255) * k;
    let best = c, bd = Infinity;
    for (const q of pal) { const d = (q[0] - r) ** 2 + 1.5 * (q[1] - g) ** 2 + (q[2] - b) ** 2; if (d < bd) { bd = d; best = q[3]; } }
    memo.set(c, best);
    return best;
  };
}

/** half width of a limb across its bone, from its visible pixels */
export function limbRadius(P, vis, a, b, fallback) {
  const vx = b.x - a.x, vy = b.y - a.y, l = Math.hypot(vx, vy);
  if (l < 1) return fallback;
  const lo = new Map();
  for (let i = 0; i < P.n; i++) if (vis[i]) {
    const x = i % P.w + 0.5 - a.x, y = ((i / P.w) | 0) + 0.5 - a.y, t = Math.round((x * vx + y * vy) / l), o = (x * -vy + y * vx) / l;
    if (t < 0 || t > l) continue;
    const e = lo.get(t) || [o, o];
    lo.set(t, [Math.min(e[0], o), Math.max(e[1], o)]);
  }
  const ws = [...lo.values()].map(e => (e[1] - e[0] + 1) / 2).sort((p, q) => p - q);
  return ws.length >= 3 ? ws[Math.floor(ws.length * 0.6)] : fallback;
}

/** keep only invented pixels that hang together with the visible ones */
export function keepJoined(P, m, add) {
  const ok = new Uint8Array(P.n), st = [];
  for (let i = 0; i < P.n; i++) if (m[i]) st.push(i);
  while (st.length) {
    const i = st.pop(), x = i % P.w;
    for (const j of [x > 0 ? i - 1 : -1, x < P.w - 1 ? i + 1 : -1, i - P.w, i + P.w]) if (j >= 0 && j < P.n && add[j] && !ok[j]) { ok[j] = 1; st.push(j); }
  }
  for (let i = 0; i < P.n; i++) if (!ok[i]) add[i] = 0;
}

/** box of the pixels that are set in a mask (or picture): { x0, x1, y0, y1 } or null */
export function boxOf(P, m) {
  const { w, h, n } = P;
  let x0 = w, x1 = -1, y0 = h, y1 = -1;
  for (let i = 0; i < n; i++) if (m[i]) { const x = i % w, y = (i / w) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  return x1 < 0 ? null : { x0, x1, y0, y1 };
}

/**
 * The pixels of a part as colour keys (0 = none): m = its visible ones, add = the ones to invent (only those that hang together with m stay).
 * flow, share, shade: see fillColors; like: colours to take instead (turnedCopy). The rim of the invented area gets the outline colour `line`
 * (null = none).
 */
export function pictureOf(P, m, add, { flow = [1, 0], share = 0.03, shade = null, like = null, line = P.line } = {}) {
  const { w, h, n } = P;
  keepJoined(P, m, add);
  const col = like || fillColors(P, m, add, flow, share, shade), out = new Uint32Array(n);
  for (let i = 0; i < n; i++) if (m[i]) out[i] = P.key[i]; else if (add[i]) out[i] = col[i] || P.line;
  if (line !== null) for (let i = 0; i < n; i++) if (add[i]) {
    const x = i % w, y = (i / w) | 0;
    if (x === 0 || y === 0 || x === w - 1 || y === h - 1 || !(m[i - 1] || add[i - 1]) || !(m[i + 1] || add[i + 1]) || !(m[i - w] || add[i - w]) || !(m[i + w] || add[i + w])) out[i] = line;
  }
  return out;
}

/** a part's picture again with its joint `from` on the point `to`, turned by `angle`, its colours through `shade`, only where may(pixel) */
export function turnedCopy(P, pic, { from, to, angle = 0, shade = c => c, may = () => true }) {
  const { w, h, n } = P, b = boxOf(P, pic), cw = b.x1 - b.x0 + 1, ch = b.y1 - b.y0 + 1, px = new Uint8ClampedArray(cw * ch * 4), out = new Uint32Array(n);
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
    const k = pic[(y + b.y0) * w + x + b.x0];
    if (k) px.set([(k >> 16) & 255, (k >> 8) & 255, k & 255, 255], (y * cw + x) * 4);
  }
  const r = rotateSprite(px, cw, ch, angle, { x: from.x - b.x0, y: from.y - b.y0 }), o = placeSprite(r, to);
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
    const s = (y * r.w + x) * 4, X = o.x + x, Y = o.y + y, i = Y * w + X;
    if (r.rgba[s + 3] < 128 || X < 0 || Y < 0 || X >= w || Y >= h || !may(i)) continue;
    const k = ((r.rgba[s] << 16) | (r.rgba[s + 1] << 8) | r.rgba[s + 2]) + 0x1000000;
    out[i] = k === P.line ? k : shade(k);
  }
  return out;
}

/**
 * Pictures of parts → the parts of a rig (rig-spec.md). order: [id, …], pics[id]: colour keys (null = an empty part), joint[id]: where it
 * turns, parentOf(id, corner): what it hangs on, zOf(id). → { parts, corner: { <id>: box in the picture } }
 */
export function assemble(P, { order, pics, joint, parentOf, zOf, root }) {
  const { w } = P, corner = {};
  for (const id of order) {
    const b = pics[id] && boxOf(P, pics[id]);
    corner[id] = b || { x0: Math.floor(joint[root].x), x1: Math.floor(joint[root].x), y0: Math.floor(joint[root].y), y1: Math.floor(joint[root].y) };
  }
  const parts = order.map(id => {
    const c = corner[id], pw = c.x1 - c.x0 + 1, ph = c.y1 - c.y0 + 1, rgba = new Uint8ClampedArray(pw * ph * 4), pic = pics[id];
    if (pic) for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) {
      const k = pic[(y + c.y0) * w + x + c.x0];
      if (k) rgba.set([(k >> 16) & 255, (k >> 8) & 255, k & 255, 255], (y * pw + x) * 4);
    }
    const parent = parentOf(id, corner), j = joint[id], o = parent ? corner[parent] : { x0: 0, y0: 0 };
    return { id, rgba, w: pw, h: ph, pivot: { x: j.x - c.x0, y: j.y - c.y0 }, parent, at: { x: j.x - o.x0, y: j.y - o.y0 }, z: zOf(id) };
  });
  return { parts, corner };
}

/** share of the standing picture's pixels the rest pose draws exactly (1 by construction, checked all the same) */
export function restMatch(P, rig) {
  const { w, h, n } = P, out = new Uint32Array(n), tl = {};
  const by = Object.fromEntries(rig.parts.map(p => [p.id, p]));
  const place = p => (tl[p.id] ||= p.parent ? { x: place(by[p.parent]).x + p.at.x - p.pivot.x, y: place(by[p.parent]).y + p.at.y - p.pivot.y } : { x: p.at.x - p.pivot.x, y: p.at.y - p.pivot.y });
  for (const p of rig.parts.slice().sort((a, b) => a.z - b.z)) {
    const t = place(p);
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
      const s = (y * p.w + x) * 4;
      if (p.rgba[s + 3] >= 128) out[(Math.round(t.y) + y) * w + Math.round(t.x) + x] = ((p.rgba[s] << 16) | (p.rgba[s + 1] << 8) | p.rgba[s + 2]) + 0x1000000;
    }
  }
  let same = 0, all = 0;
  for (let i = 0; i < n; i++) if (P.op[i] || out[i]) { all++; if (out[i] === (P.op[i] ? P.key[i] : 0)) same++; }
  return all ? same / all : 0;
}
