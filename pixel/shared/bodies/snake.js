import { clamp, half, look, beside, around, islands, areas, spanOf, realSize, times, shrunk, blownUp, boxOf, pictureOf, assemble, restMatch } from "../cut.js";
import { poseTools as T, BAND_PILE as PILE } from "../rig.js";
import { kind } from "./kind.js";

const FRONT = 8, BACK = 6, list = (n, f) => Array.from({ length: n }, (_, i) => f(i + 1));
/** the segments from the head to the tail end; as many are used as the body is long, front1 and back1 next to body, the last one is always the tail */
const LINE = [...list(FRONT, i => `front${i}`).reverse(), "body", ...list(BACK, i => `back${i}`), "tail"];
const FRONTS = ["#ae3ec9", "#e599f7", "#7048e8", "#b197fc", "#1c7ed6", "#a5d8ff", "#0ca678", "#96f2d7"], BACKS = ["#a9e34b", "#5c940d", "#d9480f", "#ffc078", "#846358", "#dcc5a8"];
/** z: the body lies behind its head, every segment a little in front of the next one; a pile is PILE */
const PARTS = [
  { id: "head", name: "头", color: "#ffd43b", parent: "front8", z: 6 },
  { id: "jaw", name: "下巴", color: "#f76707", parent: "head", z: 5.5 },
  { id: "tongue", name: "舌头", color: "#e03131", parent: "head", z: 5.2 },
  { id: "eyes", name: "眼睛", color: "#22b8cf", parent: "head", z: 6.5 },
  { id: "body", name: "中间", color: "#2f9e44", parent: null, z: 4 },
  ...list(FRONT, i => ({ id: `front${i}`, name: `前段 ${i}`, color: FRONTS[i - 1], parent: i > 1 ? `front${i - 1}` : "body", z: 4 + i / 10 })),
  ...list(BACK, i => ({ id: `back${i}`, name: `后段 ${i}`, color: BACKS[i - 1], parent: i > 1 ? `back${i - 1}` : "body", z: 4 - i / 10 })),
  { id: "tail", name: "尾巴", color: "#e64980", parent: `back${BACK}`, z: 3.2 }
];
const JOINTS = [
  { id: "neck", name: "脖子", part: "head", at: "脖子" },
  { id: "jaw", name: "嘴角", part: "jaw", at: "嘴角" },
  { id: "base", name: "中间", part: "body", at: "中间这段的关节" },
  ...list(FRONT, i => ({ id: `front${i}`, name: `前段 ${i}`, part: `front${i}`, at: "靠中间的那头" })),
  ...list(BACK, i => ({ id: `back${i}`, name: `后段 ${i}`, part: `back${i}`, at: "靠中间的那头" })),
  { id: "tail", name: "尾巴", part: "tail", at: "尾巴根" }
];
const L = Object.fromEntries(PARTS.map((p, i) => [p.id, i + 1]));
const lum = k => 0.3 * ((k >> 16) & 255) + 0.59 * ((k >> 8) & 255) + 0.11 * (k & 255), middle = l => l.slice().sort((a, b) => a - b)[l.length >> 1];
const apart = (a, b) => Math.hypot(((a >> 16) & 255) - ((b >> 16) & 255), ((a >> 8) & 255) - ((b >> 8) & 255), (a & 255) - (b & 255));

// ─── the line of the body ──────────────────────────────────────────────────────

/** how far every pixel of a mask is from the outside (its edge pixels: 0.5); exact */
function depthOf(on, w, h) {
  const W = w + 2, H = h + 2, big = 1e9, f = new Float64Array(W * H);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (on[y * w + x]) f[(y + 1) * W + x + 1] = big;
  const n = Math.max(W, H), v = new Int32Array(n), z = new Float64Array(n + 1), g = new Float64Array(n), run = (len, at) => {
    for (let q = 0; q < len; q++) g[q] = f[at(q)];
    let k = 0; v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
    for (let q = 1; q < len; q++) { let s; do { const p = v[k]; s = (g[q] + q * q - g[p] - p * p) / (2 * q - 2 * p); } while (s <= z[k] && --k >= 0); k++; v[k] = q; z[k] = s; z[k + 1] = Infinity; }
    for (let q = 0, j = 0; q < len; q++) { while (z[j + 1] < q) j++; f[at(q)] = (q - v[j]) ** 2 + g[v[j]]; }
  };
  for (let x = 0; x < W; x++) run(H, y => y * W + x);
  for (let y = 0; y < H; y++) run(W, x => y * W + x);
  const d = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const a = f[(y + 1) * W + x + 1]; d[y * w + x] = a > 0 ? Math.sqrt(a) - 0.5 : 0; }
  return d;
}

/** cheapest ways from some pixels over `on`: cost(i) per pixel of way → { d: how far, from: the pixel before, of: which start } */
function ways(w, h, on, starts, cost, most = Infinity) {
  const n = w * h, d = new Float64Array(n).fill(Infinity), from = new Int32Array(n).fill(-1), of = new Int32Array(n).fill(-1), heap = [], key = [];
  const push = (i, v) => { let k = heap.length; heap.push(i); key.push(v); while (k) { const p = (k - 1) >> 1; if (key[p] <= v) break; heap[k] = heap[p]; key[k] = key[p]; k = p; } heap[k] = i; key[k] = v; };
  const pop = () => { const i = heap[0], a = heap.pop(), v = key.pop(), m = heap.length; if (m) { let k = 0; for (;;) { let c = 2 * k + 1; if (c >= m) break; if (c + 1 < m && key[c + 1] < key[c]) c++; if (key[c] >= v) break; heap[k] = heap[c]; key[k] = key[c]; k = c; } heap[k] = a; key[k] = v; } return i; };
  starts.forEach((i, k) => { if (d[i]) { d[i] = 0; of[i] = k; push(i, 0); } });
  while (heap.length) {
    const k = key[0], i = pop();
    if (k > d[i]) continue;
    if (k > most) break;
    const x = i % w, y = (i / w) | 0, ci = cost(i);
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      if ((!a && !b) || x + a < 0 || x + a >= w || y + b < 0 || y + b >= h) continue;
      const j = i + b * w + a;
      if (!on[j]) continue;
      const v = d[i] + (a && b ? Math.SQRT2 : 1) * 0.5 * (ci + cost(j));
      if (v < d[j] - 1e-6) { d[j] = v; from[j] = i; of[j] = of[i]; push(j, v); }
    }
  }
  return { d, from, of };
}

/** points evenly `step` apart along a way */
function even(p, step) {
  const out = [p[0]];
  let left = step;
  for (let i = 1; i < p.length; i++) { let a = p[i - 1], l = Math.hypot(p[i].x - a.x, p[i].y - a.y); while (l >= left && l > 0) { const k = left / l; a = { x: a.x + (p[i].x - a.x) * k, y: a.y + (p[i].y - a.y) * k }; out.push(a); l -= left; left = step; } left -= l; }
  return out;
}
/** a way without its small steps: every point the mean of the ones around it (`by` points each way, less near the ends) */
function smooth(p, by) {
  return p.map((_, i) => { const r = Math.min(by, i, p.length - 1 - i); let x = 0, y = 0, n = 0; for (let k = -r; k <= r; k++) { const g = r + 1 - Math.abs(k); x += g * p[i + k].x; y += g * p[i + k].y; n += g; } return { x: x / n, y: y / n }; });
}
const dirAt = (p, i, far) => { const a = p[Math.max(0, i - far)], b = p[Math.min(p.length - 1, i + far)], l = Math.hypot(b.x - a.x, b.y - a.y) || 1; return { x: (b.x - a.x) / l, y: (b.y - a.y) / l }; };
/** value of a map between the pixels */
function valueAt(D, w, h, x, y) {
  const X = clamp(x - 0.5, 0, w - 1.001), Y = clamp(y - 0.5, 0, h - 1.001), a = Math.floor(X), b = Math.floor(Y), u = X - a, v = Y - b, i = b * w + a, r = w > 1 ? 1 : 0, d = h > 1 ? w : 0;
  return (D[i] * (1 - u) + D[i + r] * u) * (1 - v) + (D[i + d] * (1 - u) + D[i + d + r] * u) * v;
}

/**
 * The line through the middle of the body, from the snout to the end of the tail. Colours don't help (pattern and belly run along the body), the
 * silhouette does: without thin things (legs, tongue, spikes) the two ends farthest from each other, and the way between them that keeps to the
 * middle. Outlines inside cost a lot, so where loops lie against each other with a line between them it goes the long way round.
 * → null (nothing like a line) or { p: [{ x, y, r }] one pixel apart, at: for every pixel its place on the line, head: up to which place … }
 */
export function follow(P, given = 0, filled = null) {
  const { w, h, n, op, key } = P, on = new Uint8Array(n), rim = i => { const x = i % w, y = (i / w) | 0; return !x || !y || x === w - 1 || y === h - 1; };
  on.set(op);
  if (filled) for (const i of filled.px) on[i] = 1;
  let area = 0;
  for (let i = 0; i < n; i++) area += op[i];
  // holes of a few pixels are dirt, not a way around something
  for (const px of areas(P, i => !op[i])) if (px.length < 0.012 * area && !px.some(rim)) for (const i of px) on[i] = 1;
  // a body so thin that its tongue is as thick: what is red (and nothing else is) at an end of it is the tongue
  {
    const red = k => { const r = (k >> 16) & 255, g = (k >> 8) & 255, b = k & 255; return r > 110 && r > 1.8 * g && r > 1.4 * b; }, spots = islands(P, Int8Array.from({ length: n }, (_, i) => (op[i] && red(key[i]) ? 0 : -1))).map(a => a.px), all = spots.reduce((t, q) => t + q.length, 0);
    const tip = spots.filter(q => q.length >= 2 && q.length <= 0.07 * area + 2 && q.length > 0.75 * all).find(q => { const b = spanOf(P, q), H = b.y1 - b.y0 + 1; return H <= 5 && b.x1 - b.x0 + 1 >= 0.8 * H && q.every(i => { const x = i % w; return x === w - 1 || !op[i + 1] || q.includes(i + 1); }); });
    if (tip) for (const i of tip) on[i] = 0;
  }
  const D = depthOf(on, w, h), ridge = [];
  for (let i = 0; i < n; i++) if (on[i] && !around(P, i, 1).some(j => D[j] > D[i] + 0.3)) ridge.push(D[i]);
  ridge.sort((a, b) => a - b);
  const R = given || Math.max(0.8, ridge[Math.floor(0.6 * ridge.length)] || 0);
  if (area < 12) return null;
  // (a big pile: the body is as thick as what comes up out of it)
  if (!given) {
    const top = []; let y0 = h, y1 = 0; for (let i = 0; i < n; i++) if (on[i]) { const y = (i / w) | 0; y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    for (let i = 0; i < n; i++) if (on[i] && ((i / w) | 0) < y0 + 0.42 * (y1 - y0) && D[i] > 0.18 * R && !around(P, i, 1).some(j => D[j] > D[i] + 0.3)) top.push(D[i]);
    top.sort((a, b) => a - b); const r = top[Math.floor(0.6 * top.length)] || 0;
    if (top.length > 2.5 * r + 3 && r > 1 && r < 0.55 * R) return follow(P, 1.1 * r);
  }

  // ── without legs, tongue, horns ──
  const thin = R < 1.8 ? 0 : 0.42 * R, open = opened(P, on, D, thin), main = islands(P, Int8Array.from(open, v => v - 1)).map(a => a.px).sort((a, b) => b.length - a.length)[0];
  open.fill(0);
  for (const i of main) open[i] = 1;
  // ── a loop it goes round and over itself: which way on is nobody's guess, so the whole loop is one lump (see() makes the pile of it) ──
  if (!filled) {
    const inner = areas(P, i => !open[i]).filter(px => px.length > 1.5 * R * R && px.length > 8 && !px.some(rim));
    if (inner.length) { const m = new Uint8Array(n), hole = inner.filter(px => { m.fill(0); for (const i of px) m[i] = 1; const d = depthOf(m, w, h); return px.some(i => d[i] > Math.max(1.2, 0.7 * R)); }); if (hole.length) return follow(P, R, { px: hole.flat(), wide: 2.6 * Math.max(R, ridge[Math.floor(0.9 * ridge.length)]) + 1 }); }
  }

  // ── the two ends and the way between them ──
  const wall = P.hasLines ? i => (P.dark[i] && D[i] > 1.25 * R + 0.5 ? 5 : 0) : () => 0, easy = i => 1 + 0.5 * (R / (D[i] + R)) + wall(i), cost = i => 0.15 + (R / (D[i] + 0.25 * R)) ** 2 + wall(i);
  let s = main[0];
  for (const i of main) if (D[i] > D[s]) s = i;
  const inside = q => q.x >= 0 && q.y >= 0 && q.x < w && q.y < h && on[Math.floor(q.y) * w + Math.floor(q.x)] === 1, radius = q => valueAt(D, w, h, q.x, q.y);
  const side = (q, dx, dy, most) => { let k = 0; while (k < most && inside({ x: q.x + dx * (k + 0.5), y: q.y + dy * (k + 0.5) })) k += 0.5; return k; };
  /** the end of a way runs into a corner: take that off, go straight on */
  const straight = q => {
    const off = Math.min(Math.round(1.15 * radius(q[Math.min(q.length - 1, Math.round(1.3 * R))])), Math.floor(q.length / 3)), t = q.slice(off), e = t[0], far = t[Math.min(t.length - 1, Math.max(2, Math.round(1.6 * R)))], l = Math.hypot(e.x - far.x, e.y - far.y) || 1, d = { x: (e.x - far.x) / l, y: (e.y - far.y) / l }, more = [];
    for (let k = 1; k < 6 * R + 8; k++) { const v = { x: e.x + k * d.x, y: e.y + k * d.y }; if (!inside(v) || !open[Math.floor(v.y) * w + Math.floor(v.x)]) break; more.unshift(v); }
    return [...more, ...t];
  };
  const pixels = (from, to) => { const back = ways(w, h, open, [to], cost), q = []; for (let i = from; i >= 0; i = back.from[i]) q.push(i); return q; };
  const line = raw => {
    let p = smooth(even(raw.map(i => ({ x: i % w + 0.5, y: ((i / w) | 0) + 0.5 })), 1), Math.max(1, Math.round(0.7 * R)));
    // into the middle between the two sides
    for (let round = 0; round < 2; round++) p = smooth(p.map((q, i) => { const d = dirAt(p, i, Math.max(2, Math.round(0.6 * R))), m = 1.7 * R + 1, u = side(q, -d.y, d.x, m), v = side(q, d.y, -d.x, m); if (u >= m || v >= m) return q; const k = clamp((u - v) / 2, -0.5 * R, 0.5 * R); return { x: q.x - d.y * k, y: q.y + d.x * k }; }), Math.max(1, Math.round(0.5 * R)));
    return straight(straight(even(p, 1)).reverse()).reverse();
  };
  // (the top of a loop is no end)
  const loop = new Uint8Array(n); if (filled) { const { d } = ways(w, h, new Uint8Array(n).fill(1), filled.px, () => 1, filled.wide + 1); for (let i = 0; i < n; i++) if (d[i] < filled.wide) loop[i] = 1; }
  const last = r => main.reduce((b, i) => (r.d[i] < Infinity && !loop[i] && (r.d[i] > r.d[b] || loop[b]) ? i : b), s), a = last(ways(w, h, open, [s], easy)), b = last(ways(w, h, open, [a], easy)), raw = pixels(a, b);
  if (raw.length < 3) return null;
  const tips = [{ i: a, p: line(raw) }];
  tips.push({ i: b, p: tips[0].p.slice().reverse() });
  // (a coil can be wider than its neck is long: then the head is a third end)
  const rest = ways(w, h, open, raw, () => 1), c = main.reduce((t, i) => (rest.d[i] < Infinity && !loop[i] && rest.d[i] - 1.2 * D[raw[rest.of[i]]] > rest.d[t] - 1.2 * D[raw[rest.of[t]]] ? i : t), a);
  if (rest.d[c] - 1.2 * D[raw[rest.of[c]]] > 2.2 * Math.max(0.8, ridge[Math.floor(0.25 * ridge.length)]) + 1) { const q = [a, b].map(e => pixels(c, e)).sort((u, v) => v.length - u.length)[0]; tips.push({ i: c, p: line(q) }); }

  // ── which end is the head: it is blunt, further right and higher, looks right, and has an eye ──
  for (const t of tips) {
    const q = t.p, k = Math.min(q.length - 1, Math.round(1.4 * R)), m = Math.min(q.length - 1, Math.round(3.5 * R)), rr = q.slice(Math.min(k, 2), m + 1).map(radius), d = dirAt(q, k, Math.round(1.2 * R)), fat = rr.reduce((s, v) => s + v, 0) / rr.length / R;
    Object.assign(t, { x: q[0].x / w, y: q[0].y / h, fat: fat > 1.9 ? 0.8 : Math.min(1.1, fat), right: -d.x, eye: eyeAt(P, D, q[k], 2.3 * R).v });
  }
  const score = (e, o) => 1.1 * (e.fat - o.fat) + 1.2 * (e.x - o.x) + 2 * (o.y - e.y) * h / Math.max(h, 0.5 * w) + 0.12 * clamp((o.y - e.y) * h / R - 2, 0, 6) + 0.45 * (e.right - o.right) + 0.5 * (e.eye - o.eye) + (Math.min(e.fat, o.fat) > 0.62 ? 1.6 * (o.y - e.y) * h / Math.max(h, 0.7 * w) : 0);
  for (const t of tips) t.v = Math.min(...tips.filter(o => o !== t).map(o => score(t, o)));
  tips.sort((u, v) => v.v - u.v);
  // (nearly all of it a pile: the body is thinner than most of the picture)
  const band = ridge.filter(v => v > 0.3 * R), slim = 1.1 * (band[Math.floor(0.3 * band.length)] || 0);
  if (!given && slim < 0.8 * R && tips[0].p.length < 11 * R) return follow(P, Math.max(0.8, slim));
  return { p: tips[0].p.map(q => ({ x: q.x, y: q.y, r: radius(q) })), D, R, on, open, area, sure: tips[0].v, ends: tips };
}

/** a small spot in clearly another colour, not at the edge, near a point → { px, v: how clear it is (0 … 1) } */
function eyeAt(P, D, c, far) {
  const { w, h, key, op } = P, here = [];
  for (let y = Math.max(0, Math.floor(c.y - far)); y <= Math.min(h - 1, c.y + far); y++) for (let x = Math.max(0, Math.floor(c.x - far)); x <= Math.min(w - 1, c.x + far); x++) if (op[y * w + x] && Math.hypot(x + 0.5 - c.x, y + 0.5 - c.y) <= far) here.push(y * w + x);
  const deep = here.filter(i => D[i] > 1.2), set = new Set(deep);
  if (deep.length < 4) return { px: [], v: 0 };
  // what differs from the colours around it
  const ring = i => { const x = i % w, y = (i / w) | 0, q = Math.max(2, Math.round(0.45 * far)), l = []; for (const [a, b] of [[-q, 0], [q, 0], [0, -q], [0, q]]) { const j = (y + b) * w + x + a; if (x + a >= 0 && x + a < w && y + b >= 0 && y + b < h && op[j] && (!P.dark[j] || D[j] > 2.2)) l.push(key[j]); } return l; };
  const odd = new Map();
  for (const i of deep) { const l = ring(i); if (l.length >= 2) { const v = Math.min(...l.map(k => apart(k, key[i]))); if (v > 60) odd.set(i, v); } }
  let best = { px: [], v: 0 };
  const done = new Set();
  for (const i of odd.keys()) if (!done.has(i)) {
    const px = [i]; done.add(i);
    for (let a = 0; a < px.length; a++) for (const j of around(P, px[a], 1)) if (odd.has(j) && !done.has(j)) { done.add(j); px.push(j); }
    const b = spanOf(P, px), size = Math.max(b.x1 - b.x0, b.y1 - b.y0) + 1, long = size / (Math.min(b.x1 - b.x0, b.y1 - b.y0) + 1);
    if (size > 0.36 * far + 1.2 || long > 2.6) continue;
    const v = clamp((px.reduce((t, j) => t + odd.get(j), 0) / px.length - 50) / 120, 0, 1) * (px.length >= 2 ? 1 : 0.7);
    if (v > best.v) best = { px, v };
  }
  return best;
}

/** holes and slits between the rings of a coil closed */
function closed(P, on, by) {
  if (by < 0.6) return Uint8Array.from(on);
  const { w, h, n } = P, W = w + 2 * Math.ceil(by) + 2, o = Math.ceil(by) + 1, H = h + 2 * o, big = new Uint8Array(W * H).fill(1);
  for (let i = 0; i < n; i++) if (on[i]) big[(((i / w) | 0) + o) * W + i % w + o] = 0;
  const d = depthOf(big, W, H), wide = Uint8Array.from(d, v => (v + 0.5 <= by ? 1 : 0)), e = depthOf(wide, W, H), out = new Uint8Array(n);
  for (let i = 0; i < n; i++) out[i] = on[i] || e[(((i / w) | 0) + o) * W + i % w + o] + 0.5 > by ? 1 : 0;
  return out;
}

/**
 * Everything the cut needs: { P, p: the line from the snout (one pixel apart, with r), neck: where the head ends on it, pile: [from, to] where the
 * body lies on itself and nobody can follow it (null = nowhere; p goes on with the tail), at: the place of every pixel on the line, jaw, tongue, eyes }
 */
export function see(P, given = 0) {
  const F = follow(P, given);
  if (!F) return { P, p: null, doubts: [] };
  const { w, h, n } = P, { D, R, on } = F, doubts = [], px = q => clamp(Math.floor(q.y), 0, h - 1) * w + clamp(Math.floor(q.x), 0, w - 1), wall = P.hasLines ? i => (P.dark[i] && D[i] > 1.25 * R + 0.5 ? 3 : 1) : () => 1;
  let p = F.p;
  const snout = p[0], back = p[Math.min(p.length - 1, Math.max(2, Math.round(2.6 * R)))], hl = Math.hypot(snout.x - back.x, snout.y - back.y) || 1, hd = { x: (snout.x - back.x) / hl, y: (snout.y - back.y) / hl };
  const tongue = tongueOf(P, F, snout, hd), bare = Uint8Array.from(on, (v, i) => (v && !tongue[i] ? 1 : 0)), seenMouth = mouthOf(P, bare, snout, hd, R), corner = seenMouth.n ? p.slice(0, Math.max(1, Math.ceil(9 * R))).reduce((b, q, i, l) => (Math.hypot(q.x - seenMouth.hinge.x, q.y - seenMouth.hinge.y) < Math.hypot(l[b].x - seenMouth.hinge.x, l[b].y - seenMouth.hinge.y) ? i : b), 0) : 0;
  // (no mouth goes back farther than about its head is thick: that is the room under a chin)
  const mouth = corner > 3 * Math.max(...p.slice(0, corner + Math.ceil(1.3 * R) + 1).map(q => q.r)) + 2.5 ? { n: 0, gap: new Uint8Array(n), hinge: null } : seenMouth;
  // (an open mouth counts as closed when the head is measured)
  const full = closed(P, F.open, 0.45 * R), E = depthOf(full, w, h), thick = q => valueAt(E, w, h, q.x, q.y), whole = mouth.n ? depthOf(Uint8Array.from(bare, (v, i) => v | mouth.gap[i]), w, h) : null, eye = eyeAt(P, D, p[Math.min(p.length - 1, Math.round(1.5 * R))], 2.6 * R);
  const seen = eye.v > 0.35 ? spanOf(P, eye.px) : null, neck = neckOf(p, p.map(q => (whole ? valueAt(whole, w, h, q.x, q.y) : q.r)), R, seen);
  // (the mouth ends inside the head)
  if (mouth.n) { let m = 0; for (let i = 0; i < Math.min(p.length, 7 * R); i++) if (Math.hypot(p[i].x - mouth.hinge.x, p[i].y - mouth.hinge.y) < Math.hypot(p[m].x - mouth.hinge.x, p[m].y - mouth.hinge.y)) m = i; neck.at = clamp(Math.max(neck.at, Math.round(m + 0.9 * Math.min(R, p[m].r + 1))), 1, Math.max(1, p.length >> 1)); }

  // ── where it lies on itself ──
  const r = p.map(q => q.r), rc = p.map(thick), body = r.slice(neck.at, Math.max(neck.at + 1, Math.round(0.85 * p.length))).sort((a, b) => a - b), Rn = Math.max(1, Math.min(body[Math.floor(0.35 * body.length)], 1.3 * middle(r.slice(neck.at, neck.at + Math.max(3, Math.round(4 * R)))))), far = Math.max(3, Math.round(3.2 * R)), floor = P.y1 + 1;
  let pile = null;
  const add = (a, b) => { pile = pile ? [Math.min(a, pile[0]), Math.max(b, pile[1])] : [a, b]; };
  // all at once much thicker, down on the ground
  for (let i = neck.at + 1; i < p.length; i++) {
    let m = Infinity; for (let k = Math.max(neck.at, i - far); k <= i; k++) m = Math.min(m, rc[k]);
    if (rc[i] < 1.42 * m + 0.6 || p[i].y + rc[i] < floor - 2.4 * Rn) continue;
    let a = i, b = i; while (a > neck.at && rc[a - 1] < rc[a] + 0.4 && rc[a] > 1.15 * m) a--;
    while (b < p.length - 1 && rc[b + 1] > 1.3 * m) b++;
    const most = Math.max(...rc.slice(a, b + 1)); if (b - a < 9 * most && 2 * most > 3 * m + 0.8 && most > Math.max(2.4, 1.3 * Rn)) add(a, b);
    i = b;
  }
  // or a good piece of it is farther from the line than it is thick
  const seeds = p.map(px), near = ways(w, h, on, seeds, () => 1), beyond = Int8Array.from({ length: n }, (_, i) => { const k = near.of[i]; return on[i] && k > neck.at && near.d[i] > 1.35 * Math.min(r[k], 1.25 * Rn) + 0.7 ? 0 : -1; }), deep = depthOf(Uint8Array.from(beyond, v => v + 1), w, h);
  let off = 0;
  for (const { px: q } of islands(P, beyond)) if (q.some(i => deep[i] >= Math.max(1.4, 0.6 * Rn + 0.3)) && q.length > Math.max(12, 2 * Rn * Rn) && Math.max(...q.map(i => (i / w) | 0)) >= floor - 3.4 * R) { const k = q.map(i => near.of[i]).sort((a, b) => a - b); off += q.length; add(k[Math.floor(0.05 * k.length)], k[Math.floor(0.95 * k.length)]); }
  // (a big pile made the body look thicker than it is: once more with what was seen at the neck)
  if (!given && Rn < 0.68 * F.R) return see(P, 1.1 * Rn);
  if (pile) pile[0] = Math.max(neck.at, pile[0]);

  // ── on to the end of the tail, which is thinner than what was looked at ──
  const draw = (q, t, v) => { for (let y = Math.max(0, Math.floor(q.y - t)); y <= Math.min(h - 1, q.y + t); y++) for (let x = Math.max(0, Math.floor(q.x - t)); x <= Math.min(w - 1, q.x + t); x++) if (Math.hypot(x + 0.5 - q.x, y + 0.5 - q.y) <= t) v[y * w + x] = 1; };
  const taken = new Uint8Array(n), lump = new Uint8Array(n);
  let tail = null;
  const onward = (from, free) => {
    // the farthest point and the way there
    const go = ways(w, h, free, from, i => 1 + 0.4 * (R / (D[i] + 0.5 * R)));
    let tip = -1; for (let i = 0; i < n; i++) if (go.d[i] < Infinity && (tip < 0 || go.d[i] > go.d[tip])) tip = i;
    const q = []; for (let i = tip; i >= 0; i = go.from[i]) q.unshift({ x: i % w + 0.5, y: ((i / w) | 0) + 0.5 });
    return q;
  };
  if (!pile) {
    const e = Math.max(neck.at + 1, p.length - 1 - Math.round(1.2 * p.at(-1).r + 1.5 * R));
    for (const q of p.slice(0, Math.max(1, e - Math.ceil(p[e].r + 1.5)))) draw(q, q.r + 1.2, taken);
    const free = Uint8Array.from(on, (v, i) => (v && !taken[i] ? 1 : 0)), s0 = px(p[Math.min(e, p.length - 1)]);
    free[s0] = 1;
    const q = onward([s0], free), more = q.length - 1 - (p.length - 1 - e);
    // (a leg at the end of a blunt body is not its tail)
    if (q.length > 2 && more > 0.35 * R + 1) p = [...p.slice(0, e), ...q.slice(1)];
  } else {
    // everything wide where it lies on itself is one lump; what is long and thin and leaves it at the ground is the tail
    const solid = opened(P, full, E, 1.22 * Rn), part = islands(P, Int8Array.from(solid, v => v - 1)).map(a => a.px), mid = p.slice(pile[0], pile[1] + 1).map(px);
    for (const a of part) { const in0 = new Set(a); if (mid.some(i => in0.has(i)) || a.some(i => near.of[i] >= pile[0] && near.of[i] <= pile[1])) for (const i of a) lump[i] = 1; }
    for (const i of mid) lump[i] = 1;
    for (const q of p.slice(0, pile[0])) draw(q, q.r + 1.2, taken);
    const free = Uint8Array.from(on, (v, i) => (v && !lump[i] && !taken[i] ? 1 : 0)), edge = [];
    for (let i = 0; i < n; i++) if (lump[i] && on[i] && ((i / w) | 0) > floor - 3.2 * Rn && beside(P, i).some(j => free[j])) { edge.push(i); }
    for (const i of edge) free[i] = 1;
    const q = edge.length ? onward(edge, free) : [];
    if (q.length > 2.3 * Rn + 1) tail = q;
  }
  const tidy = q => { const e = smooth(even(q, 1), Math.max(1, Math.round(0.6 * R))); return e.map(v => ({ x: v.x, y: v.y, r: Math.max(0.5, valueAt(D, w, h, v.x, v.y)) })); };
  const front = tidy(pile ? p.slice(0, pile[0] + 1) : p), rear = tail ? tidy(tail) : [];

  // ── every pixel to the nearest place of the line; lumps stay lumps ──
  const seedsOf = [...front, ...rear].map(px), heap = pile ? [...Array(n).keys()].filter(i => lump[i] && on[i] && !taken[i]) : [], all = ways(w, h, on, [...seedsOf, ...heap], wall), at = new Int32Array(n).fill(-1);
  for (let i = 0; i < n; i++) if (P.op[i] && all.of[i] >= 0) at[i] = all.of[i];
  return { P, F, R, Rn, D, on, p, front, rear, neck: Math.min(neck.at, front.length - 1), round: neck.round, pile: Boolean(pile), at, lump: seedsOf.length, eye, tongue, mouth, hd, doubts, range: pile };
}
/** a mask without what is thinner than 2 × by */
function opened(P, mask, depth, by) {
  // (with room around it: the edge of the picture isn't something to be near to)
  const { w, h, n } = P, o = Math.ceil(by) + 2, W = w + 2 * o, at = i => (((i / w) | 0) + o) * W + i % w + o, m = new Uint8Array(W * (h + 2 * o)).fill(1);
  for (let i = 0; i < n; i++) if (mask[i] && depth[i] >= by) m[at(i)] = 0;
  const far = depthOf(m, W, h + 2 * o);
  return Uint8Array.from({ length: n }, (_, i) => (mask[i] && (depth[i] >= by || far[at(i)] + 0.5 <= by + 0.75) ? 1 : 0));
}

/** where the head ends: from the snout it gets thicker, then thinner again. t = how thick the line is, eye = where it was seen */
function neckOf(p, t, R, eye) {
  const half = Math.max(1, Math.floor(p.length / 2)), limit = v => clamp(Math.round(v), 1, half);
  // (behind the snout it stays even for a bit before it gets wider again: a head before a hood)
  const a0 = Math.min(p.length - 1, Math.round(1.6 * R)), even0 = t[a0] > 0.4 * R && t[Math.min(p.length - 1, Math.round(a0 + R))] < 1.6 * t[a0];
  let top = 0, hood = false;
  for (let i = 1; i < p.length && i < 0.65 * p.length && i < 8 * R; i++) {
    if (t[i] > t[top]) top = i;
    if (t[i] >= 0.88 * t[top] - 0.2 || t[top] < 0.72 * R) continue;
    if (top > 2.3 * t[top] + 1.5 || top > 4.5 * (even0 ? R : Math.max(R, 0.62 * t[top]))) { hood = t[top] > 1.3 * R && top < 8 * R; break; }   // that is the hood of a cobra or the belly
    let low = i, from = t.findIndex(v => v >= 0.93 * t[top]), to = i; while (to > top && t[to] < 0.93 * t[top]) to--;
    if (to - from > 1.6 * t[top] + 1) break;   // a long even piece isn't a head
    for (let k = i; k < Math.min(p.length, top + 4 * t[top]); k++) { if (t[k] < t[low]) low = k; if (t[k] > 1.12 * t[low] + 0.3) break; }
    let at = top; while (at < low && t[at] > (t[top] + t[low]) / 2) at++;
    return { at: limit(at), round: false };
  }
  const nearEye = () => { let e = 0; for (let i = 0; i < p.length && i < 5 * R; i++) if (Math.hypot(p[i].x - eye.cx, p[i].y - eye.cy) < Math.hypot(p[e].x - eye.cx, p[e].y - eye.cy)) e = i; return e; };
  if (!hood && even0 && t[top] > 1.45 * t[a0] + 0.3 && top > 3 * R && top < 8 * R) hood = true;
  if (hood) {
    // from the head into the hood it only gets wider: where that is slowest
    const g = Math.max(1, Math.round(0.45 * R)), from = Math.max(g, Math.round(eye ? Math.min(nearEye() + 0.5 * R, 1.9 * R) : 1.3 * R)); let at = from;
    for (let i = from; i < Math.min(top - g, from + 3.2 * R); i++) if (t[i + g] - t[i - g] + 0.12 * (i - from) < t[at + g] - t[at - g] + 0.12 * (at - from) - 0.01) at = i;
    return { at: limit(at), round: true };
  }
  // no neck to be seen: about as long as it is wide, counted from where it is as thick as it gets; an eye has a bit of head behind it
  const body = middle(t.slice(Math.round(1.2 * R), Math.round(5 * R) + 2)) || R, k = Math.max(1, t.findIndex(v => v >= 0.88 * body));
  return { at: limit(Math.max(k + 0.9 * body, eye ? Math.min(nearEye() + 1.3 * body, k + 2 * body + 1) : 0)), round: true };
}

/** the tongue: thin, in front of the snout, in another colour than the head → mask */
function tongueOf(P, F, snout, hd) {
  const { w, n, op, key } = P, { D, R, open } = F, out = new Uint8Array(n), f = i => (i % w + 0.5 - snout.x) * hd.x + (((i / w) | 0) + 0.5 - snout.y) * hd.y, d = i => Math.abs(-(i % w + 0.5 - snout.x) * hd.y + (((i / w) | 0) + 0.5 - snout.y) * hd.x);
  const thin = i => op[i] && D[i] <= Math.max(1.05, 0.34 * R) && (R < 1.8 || !open[i] || D[i] < 0.75), red = k => { const r = (k >> 16) & 255, g = (k >> 8) & 255, b = k & 255; return r > 90 && r > 1.7 * g && r > 1.35 * b; };
  // the colours of the head
  const skin = [];
  for (let i = 0; i < n; i++) if (op[i] && open[i] && D[i] > 1 && Math.abs(f(i)) < 4 * R && d(i) < 2 * R && f(i) < -0.3 * R) skin.push(key[i]);
  const own = new Map(); for (const k of skin) own.set(k, (own.get(k) || 0) + 1);
  const main = [...own].sort((a, b) => b[1] - a[1]).slice(0, 8).map(e => e[0]), other = i => red(key[i]) ? main.filter(k => apart(k, key[i]) < 40).length < 2 : main.length > 0 && main.every(k => apart(k, key[i]) > 55);
  for (const { px } of islands(P, Int8Array.from({ length: n }, (_, i) => (thin(i) && f(i) > -1.6 * R && f(i) < 8 * R + 6 && d(i) < 3.2 * R && other(i) ? 0 : -1)))) {
    const far = Math.max(...px.map(f));
    if (px.length < 2 || far < 1.2 || far < 0.3 * R || px.length > 2.2 * R * R + 12) continue;
    for (const i of px) out[i] = 1;
  }
  // (its darker edge)
  for (let i = 0; i < n; i++) if (op[i] && !out[i] && f(i) > 1 && d(i) < 3 * R && thin(i) && around(P, i, 1).some(j => out[j] === 1)) out[i] = 2;
  return out;
}

/** an open mouth: empty, with something above, below and behind it but nothing in front → { n, gap: mask, hinge: how far back it goes } */
function mouthOf(P, on, snout, hd, R) {
  const { w, h, n } = P, gap = new Uint8Array(n), at = (x, y) => x >= 0 && y >= 0 && x < w && y < h && on[Math.floor(y) * w + Math.floor(x)] === 1, hit = (x, y, dx, dy, most) => { for (let k = 1; k <= most; k++) if (at(x + k * dx, y + k * dy)) return k; return 0; };
  // (a tooth across it doesn't close it)
  const tooth = Math.max(2, 0.5 * R), ahead = (x, y) => { for (let k = 1, run = 0; k <= 4 * R; k++) { run = at(x + k * hd.x, y + k * hd.y) ? run + 1 : 0; if (run > tooth) return true; } return false; };
  const px = [], f = i => (i % w + 0.5 - snout.x) * hd.x + (((i / w) | 0) + 0.5 - snout.y) * hd.y;   // (what is open under the chin, before the neck, isn't the mouth: the mouth opens at the snout)
  for (let y = Math.max(0, Math.floor(snout.y - 4 * R)); y < Math.min(h, snout.y + 5 * R); y++) for (let x = Math.max(0, Math.floor(snout.x - 5 * R)); x < Math.min(w, snout.x + 2.5 * R + 1); x++) {
    const i = y * w + x, X = x + 0.5, Y = y + 0.5;
    if (on[i] || !hit(X, Y, -hd.x, -hd.y, 4.5 * R) || ahead(X, Y)) continue;
    // (and the jaw under it is thin: a coil or the ground under the chin isn't one)
    const down = hit(X, Y, -hd.y, hd.x, 2 * R + 1);
    if (!down || !hit(X, Y, hd.y, -hd.x, 2 * R + 1)) continue;
    let k = down; while (k < down + 1.5 * R + 2 && at(X - k * hd.y, Y + k * hd.x)) k++;
    if (k < down + 1.5 * R + 2) px.push(i);
  }
  const best = islands(P, (m => { for (const i of px) m[i] = 0; return m; })(new Int8Array(n).fill(-1))).map(a => a.px).filter(q => q.some(i => f(i) > -1.3 * R)).sort((a, b) => b.length - a.length)[0] || [];
  if (best.length < Math.max(3, 0.3 * R * R)) return { n: 0, gap, hinge: null };
  for (const i of best) gap[i] = 1;
  const d = i => -(i % w + 0.5 - snout.x) * hd.y + (((i / w) | 0) + 0.5 - snout.y) * hd.x, low = Math.min(...best.map(f)), deep = best.filter(i => f(i) < low + 1), c = spanOf(P, deep), mid = new Map();
  // the jaw: what is under the gap, from where it begins
  for (const i of best) { const k = Math.round(f(i)), m = mid.get(k) || [0, 0]; m[0] += d(i); m[1]++; mid.set(k, m); }
  const under = k => { for (let q = 0; q < 6 * R + 9; q++) for (const j of [k - q, k + q]) if (mid.has(j)) return mid.get(j)[0] / mid.get(j)[1]; return 0; }, jaw = new Uint8Array(n), may = i => { const k = f(i), v = d(i) - under(Math.round(k)); return on[i] && P.op[i] && k >= low - 0.35 * R && k < 2.5 * R && v > 0 && v < 3 * R; }, todo = best.flatMap(i => around(P, i, 1)).filter(may);
  for (const i of todo) jaw[i] = 1;
  while (todo.length) for (const j of beside(P, todo.pop())) if (!jaw[j] && may(j)) { jaw[j] = 1; todo.push(j); }
  // (it hangs on the head at its hinge only: what is stuck to the body farther on is the body itself, bent in front of the chin)
  let stuck = 0; for (let i = 0; i < n; i++) if (jaw[i] && Math.hypot(i % w + 0.5 - c.cx, ((i / w) | 0) + 0.5 - c.cy) > 1.45 * R + 0.7 && beside(P, i).some(j => on[j] && !jaw[j])) stuck++;
  if (stuck > 0.7 * R + 1) return { n: 0, gap: new Uint8Array(n), hinge: null };
  return { n: best.length, gap, jaw, hinge: { x: c.cx, y: c.cy } };
}

// ─── the cut ───────────────────────────────────────────────────────────────────

const known = new WeakMap();
/** everything found in a picture (kept, the page asks again and again), null = nothing there */
function found(frame) {
  let m = known.get(frame.rgba);
  if (!m || m.w !== frame.w || m.h !== frame.h) { const P = look(frame); m = { w: frame.w, h: frame.h, m: P.x1 < 0 ? null : divided(see(P)) }; known.set(frame.rgba, m); }
  return m.m;
}

/** the line in equal segments: M.cuts = [{ id, from, to }] places on front (or rear), from the head to the tail */
function divided(M) {
  if (!M.p) return { ...M, cuts: [] };
  const { P, front, rear, neck, Rn } = M, wide = Math.max(3, 2.1 * Rn), floor = P.y1 + 1, cuts = [];
  const pieces = (len, most) => clamp(Math.round(len / wide), 1, Math.min(most, Math.max(1, Math.floor(len / 2.5)))), split = (from, to, ids) => ids.forEach((id, i) => cuts.push({ id, from: from + (to - from) * i / ids.length, to: from + (to - from) * (i + 1) / ids.length }));
  const ahead = n => list(n, i => `front${n + 1 - i}`), behind = n => list(n, i => (i === n ? "tail" : `back${i}`));
  if (M.pile) {
    const len = front.length - 1 - neck, f = len < 0.6 * wide ? 0 : pieces(len, FRONT);
    split(neck, front.length - 1, ahead(f));
    cuts.push({ id: "body", from: null, to: null });
    if (rear.length) split(front.length, front.length + rear.length - 1, behind(pieces(rear.length, 4)));
    return { ...M, cuts };
  }
  const len = front.length - 1 - neck, n = pieces(len, FRONT + BACK - 1);
  // the middle of what lies on the ground carries the rest
  let up = neck; while (up < front.length - 1 && front[up].y + front[up].r < floor - Math.max(1.3 * M.R, 0.1 * P.H)) up++;
  const stands = front.length - 1 - up < 1.6 * wide, root = stands ? n - 1 : clamp(Math.floor(((up + front.length - 1) / 2 - neck) / len * n), 0, n - 1), f = clamp(root, Math.max(0, n - 2 - BACK), Math.min(FRONT, n - 1));
  split(neck, front.length - 1, [...ahead(f), "body", ...behind(n - 1 - f)]);
  return { ...M, cuts, up, stands };
}

const dot = q => ({ x: half(q.x), y: half(q.y) });
const inPicture = (P, q) => ({ x: clamp(q.x, 0.5, P.w - 0.5), y: clamp(q.y, 0.5, P.h - 0.5) });

/** his joints on the line: where he put them is where a segment ends (one far away from the line can't be meant) */
function movedCuts(M, joints) {
  if (!M || !M.p || !joints) return M;
  const all = [...M.front, ...M.rear], own = jointsOf(M), cuts = M.cuts.map(c => ({ ...c }));
  const place = id => {
    const j = joints[id], was = own[id];
    if (!j || !was || !Number.isFinite(+j.x) || !Number.isFinite(+j.y) || (Math.abs(j.x - was.x) < 0.01 && Math.abs(j.y - was.y) < 0.01)) return null;
    let b = 0; all.forEach((q, i) => { if (Math.hypot(q.x - j.x, q.y - j.y) < Math.hypot(all[b].x - j.x, all[b].y - j.y)) b = i; });
    return Math.hypot(all[b].x - j.x, all[b].y - j.y) < 2.5 * M.R + 1 ? b : null;
  };
  let neck = place("neck"), changed = neck !== null;
  if (neck === null) neck = M.neck; else neck = clamp(neck, 1, Math.max(1, M.front.length - 2));
  if (cuts[0] && cuts[0].from !== null) cuts[0].from = Math.max(neck, cuts[0].from === M.neck ? neck : cuts[0].from);
  cuts.forEach((c, i) => {
    const ahead = c.id.startsWith("front"), v = c.id === "body" ? null : place(c.id);
    if (v === null) return;
    changed = true;
    if (ahead) { c.to = v; if (cuts[i + 1] && cuts[i + 1].from !== null) cuts[i + 1].from = v; } else { c.from = v; if (cuts[i - 1] && cuts[i - 1].to !== null) cuts[i - 1].to = v; }
  });
  if (!changed) return M;
  // (in their order, each with something left)
  let last = neck; for (const c of cuts) if (c.from !== null) { c.from = Math.max(c.from, last); c.to = Math.max(c.to, c.from + 1); last = c.to; }
  return { ...M, neck, cuts };
}

function jointsOf(M) {
  const J = Object.fromEntries(JOINTS.map(j => [j.id, null]));
  if (!M) return J;
  const { P } = M, box = { x: half((P.x0 + P.x1 + 1) / 2), y: P.y1 + 0.5 };
  if (!M.p) return { ...J, base: box };
  const all = [...M.front, ...M.rear], on = i => dot(inPicture(P, all[clamp(Math.round(i), 0, all.length - 1)]));
  J.neck = on(M.neck);
  if (M.mouth.n) J.jaw = dot(inPicture(P, M.mouth.hinge));
  for (const c of M.cuts) {
    if (c.id !== "body") { J[c.id] = on(c.id.startsWith("front") ? c.to : c.from); continue; }
    if (c.from !== null) { J.base = M.stands ? on(c.to) : on((c.from + c.to) / 2); continue; }
    const px = []; for (let i = 0; i < P.n; i++) if (M.at[i] >= M.lump) px.push(i);
    const b = px.length ? spanOf(P, px) : { x0: P.x0, x1: P.x1, y1: P.y1 };
    J.base = { x: half((b.x0 + b.x1 + 1) / 2), y: b.y1 + 0.5 };
  }
  return J;
}
function guessJoints(frame) {
  const real = realSize(frame);
  return real.k > 1 ? times(jointsOf(found(real.frame)), v => v * real.k) : jointsOf(found(frame));
}

function labelsOf(M) {
  const { P, cuts, at, neck, front } = M, lab = new Uint8Array(P.n), ids = new Uint8Array(M.lump + 1).fill(L.body);
  for (let i = 0; i < M.lump; i++) { if (i < neck) { ids[i] = L.head; continue; } const c = cuts.filter(q => q.from !== null && (i < front.length) === (q.from < front.length) && i >= q.from - 0.5).at(-1); ids[i] = c ? L[c.id] : L.body; }
  for (let i = 0; i < P.n; i++) if (P.op[i]) lab[i] = M.tongue[i] ? L.tongue : M.mouth.n && M.mouth.jaw[i] ? L.jaw : at[i] < 0 ? L.body : ids[Math.min(at[i], M.lump)];
  // (a thin edge of the pile that goes up beside the neck belongs to the neck)
  if (M.pile && cuts[0] && cuts[0].from !== null) {
    const heap = Uint8Array.from(lab, v => (v === L.body ? 1 : 0)), keep = opened(P, heap, depthOf(heap, P.w, P.h), clamp(0.4 * M.Rn, 1.3, 3));
    for (let round = 0; round < 4; round++) { const to = []; for (let i = 0; i < P.n; i++) if (lab[i] === L.body && !keep[i]) { const j = around(P, i, 1).find(q => PARTS[lab[q] - 1]?.id.startsWith("front")); if (j !== undefined) to.push([i, lab[j]]); } for (const [i, v] of to) lab[i] = v; }
  }
  // what came loose from its segment joins what is around it
  const seen = new Map();
  for (const a of islands(P, Int16Array.from(lab, v => (v ? v : -1)))) { const b = seen.get(a.v); if (!b || a.px.length > b.length) seen.set(a.v, a.px); }
  for (const a of islands(P, Int16Array.from(lab, v => (v ? v : -1)))) if (a.v !== L.tongue && a.px[0] !== seen.get(a.v)[0]) { const c = new Map(); for (const i of a.px) for (const j of around(P, i, 1)) if (lab[j] && lab[j] !== a.v) c.set(lab[j], (c.get(lab[j]) || 0) + 1); const to = [...c].sort((p, q) => q[1] - p[1])[0]; if (to) for (const i of a.px) lab[i] = to[0]; }
  if (M.eye.v > 0.6 && M.eye.px.every(i => lab[i] === L.head)) for (const i of M.eye.px) lab[i] = L.eyes;
  return lab;
}
function guessLabels(frame, joints = null) {
  const real = realSize(frame);
  if (real.k > 1) { const l = guessLabels(real.frame, joints && times(joints, v => v / real.k)); return Uint8Array.from({ length: frame.w * frame.h }, (_, i) => l[Math.floor(((i / frame.w) | 0) / real.k) * real.frame.w + Math.floor(i % frame.w / real.k)]); }
  const M = found(frame);
  if (!M) return new Uint8Array(frame.w * frame.h);
  return M.p ? labelsOf(movedCuts(M, joints)) : Uint8Array.from(M.P.op, v => (v ? L.body : 0));
}

/** the places the guess wasn't sure about, as long as they are still as it made them */
function checkCut(frame, labels, joints = null) {
  const real = realSize(frame);
  if (real.k > 1) return checkCut(real.frame, shrunk(frame, labels, real.k, real.frame), joints && times(joints, v => v / real.k)).map(u => ({ ...u, px: blownUp(frame, u.px, real.k, real.frame) }));
  const M = found(frame), all = [], out = [];
  if (!M) return [];
  for (let i = 0; i < M.P.n; i++) if (M.P.op[i]) all.push(i);
  if (!M.p) return all.every(i => labels[i] === L.body) ? [{ text: "看不出身体是怎么弯的，整个当成了一块，动起来不会扭", px: all }] : [];
  const own = M.lab ||= labelsOf(M), add = (text, px) => { if (px.length && px.every(i => labels[i] === own[i])) out.push({ text, px }); }, head = all.filter(i => own[i] === L.head), n = M.front[clamp(M.neck, 0, M.front.length - 1)];
  if (M.F.sure < 0.8) add("两头长得差不多，现在把这头当成头；反了的话请把站立图左右翻一下再切", head);
  else if (M.round && M.eye.v <= 0.35) add("头和身体一样粗，脖子在哪里是估的，看看头是不是切得太长或太短", head.filter(i => Math.hypot(i % M.P.w + 0.5 - n.x, ((i / M.P.w) | 0) + 0.5 - n.y) < 1.3 * M.R + 1));
  if (M.pile) add("这里身体盘在一起，分不出一圈一圈，当成一整块：会压扁、会往前拱，但不会散开，能弯的是伸出来的脖子和尾巴", all.filter(i => own[i] === L.body));
  return out;
}

// ─── rig ───────────────────────────────────────────────────────────────────────

const isLine = new Set(LINE);
function rigFromLabels(frame, labels, joints) {
  const P = look(frame), { w, n, H } = P;
  if (P.x1 < 0) return { rig: null, report: { match: 0, warnings: ["站立图是空的"] } };
  const lab = snake.cleanLabels(frame, labels, joints), masks = {}, size = {}, pics = {}, joint = {}, warnings = [], own = guessJoints(frame), real = realSize(frame), M = found(real.frame), k = real.k;
  for (let i = 0; i < n; i++) if (lab[i]) { const id = PARTS[lab[i] - 1].id; (masks[id] ||= new Uint8Array(n))[i] = 1; size[id] = (size[id] || 0) + 1; }
  const is = id => Boolean(masks[id]), ahead = list(FRONT, i => `front${i}`).filter(is), behind = [...list(BACK, i => `back${i}`), "tail"].filter(is), neckOn = ahead.at(-1) || "body";
  const parentOf = id => (id === "body" ? null : id === "head" ? neckOn : ["jaw", "tongue", "eyes"].includes(id) ? (is("head") ? "head" : neckOn) : ahead.includes(id) ? ahead[ahead.indexOf(id) - 1] || "body" : behind[behind.indexOf(id) - 1] || "body");
  // ── joints: his, else the guessed ones, else where the part touches what it hangs on ──
  const good = j => j && Number.isFinite(+j.x) && Number.isFinite(+j.y), mid = m => { const b = boxOf(P, m); return { x: half((b.x0 + b.x1 + 1) / 2), y: half((b.y0 + b.y1 + 1) / 2) }; };
  const touch = id => {
    const p = parentOf(id), b = p && is(p) ? mid(masks[p]) : null;
    if (!b) return mid(masks[id]);
    let s = [0, 0, 0], near = -1, nd = Infinity;
    for (let i = 0; i < n; i++) if (masks[id][i]) { if (around(P, i, 1).some(j => masks[p][j])) { s[0] += i % w + 0.5; s[1] += ((i / w) | 0) + 0.5; s[2]++; } const d = Math.hypot(i % w + 0.5 - b.x, ((i / w) | 0) + 0.5 - b.y); if (d < nd) { nd = d; near = i; } }
    return s[2] ? { x: half(s[0] / s[2]), y: half(s[1] / s[2]) } : { x: near % w + 0.5, y: ((near / w) | 0) + 0.5 };
  };
  for (const id of Object.keys(masks)) { const j = snake.jointOf[id], g = j && joints && joints[j]; joint[id] = id === "eyes" ? mid(masks.eyes) : good(g) ? { x: +g.x, y: +g.y } : j && own[j] ? own[j] : touch(id); }
  if (!is("body")) { const g = joints && joints.base; joint.body = good(g) ? { x: +g.x, y: +g.y } : own.base || { x: half((P.x0 + P.x1 + 1) / 2), y: P.y1 + 0.5 }; warnings.push("没有给中间那段留像素：别的部件没有地方挂"); }
  // does the middle one lie on itself (then it is a lump, not a piece of the line)?
  const R = (M && M.Rn ? M.Rn : Math.max(1, 0.2 * H / k)) * k, pile = Boolean(M && M.pile && is("body") && size.body > 10 * R * R);

  // ── what is hidden ──
  const disc = (c, r, ok) => { const m = new Uint8Array(n); if (c) for (let y = Math.max(0, Math.floor(c.y - r)); y <= Math.min(P.h - 1, c.y + r); y++) for (let x = Math.max(0, Math.floor(c.x - r)); x <= Math.min(w - 1, c.x + r); x++) if (Math.hypot(x + 0.5 - c.x, y + 0.5 - c.y) <= r && ok(y * w + x)) m[y * w + x] = 1; return m; };
  const isHead = new Set(["head", "jaw", "tongue", "eyes"].filter(is).map(id => L[id])), line = P.hasLines ? P.line : null, none = () => new Uint8Array(n);
  for (const id of Object.keys(masks)) {
    let add = none(), opts = { share: 0.03, line };
    // the neck goes on a bit under the head, the jaw under the cheek, the head under its eye
    if (id === neckOn && is("head") && !(id === "body" && pile)) { const q = M && M.front ? M.front[clamp(M.neck + 1, 0, M.front.length - 1)] : null; add = disc(joint.head, Math.max(1, 0.92 * (q ? q.r * k : R)), i => isHead.has(lab[i])); }
    if (id === "jaw" && is("head")) add = disc(joint.jaw, 0.6 * R + 0.5, i => lab[i] === L.head);
    if (id === "head") { for (let i = 0; i < n; i++) if (lab[i] === L.eyes) add[i] = 1; opts.line = null; }
    // the pile goes on behind what comes out of it
    if (id === "body" && pile) for (let y = 0; y < P.h; y++) { let a = w, e = -1; for (let x = 0; x < w; x++) if (masks.body[y * w + x]) { a = Math.min(a, x); e = x; } for (let x = a + 1; x < e; x++) if (lab[y * w + x] && !masks.body[y * w + x] && PARTS[lab[y * w + x] - 1].z > PILE) add[y * w + x] = 1; }
    // (and at its edge, so that no slit opens between them)
    if (id === "body" && pile) for (let i = 0; i < n; i++) if (lab[i] && !add[i] && PARTS[lab[i] - 1].id.startsWith("front") && around(P, i, 1).some(j => masks.body[j])) add[i] = 1;
    pics[id] = pictureOf(P, masks[id], add, opts);
  }
  const order = PARTS.filter(p => pics[p.id]).map(p => p.id);
  if (!pics.body) { pics.body = null; order.unshift("body"); }
  const { parts } = assemble(P, { order, pics, joint, root: "body", parentOf, zOf: id => (id === "body" && pile ? PILE : PARTS[L[id] - 1].z) });
  const rig = { version: 1, view: "right", height: H, parts, weaponZ: 8.5, grip: null, body: "snake" }, unsure = checkCut(frame, lab, joints);
  for (const u of unsure) warnings.push(u.text);
  return { rig, report: { match: restMatch(P, rig), warnings, unsure } };
}

// ─── the four actions ──────────────────────────────────────────────────────────

const RAD = Math.PI / 180, wrap = a => ((a + 540) % 360 + 360) % 360 - 180, r1 = v => Math.round(v * 10) / 10 || 0, mix = (a, b, k) => a + (b - a) * k, ease = k => { k = clamp(k, 0, 1); return k * k * (3 - 2 * k); };

/**
 * A pose of a long body is which way every segment goes (degrees, from the tail to the head, 0 = forward, −90 = up); the segments keep their length.
 * This reads a rig as that: segs = [{ id, dir (as it stands), len, r (half its width) }] from the tail to the head, the ground, which of them stand up.
 */
function bodyOf(rig) {
  const { byId, has } = T.chain(rig);
  if (!has("body")) return null;
  const rest = T.placements(rig, {}), m = rest.map, J = id => m.get(id).P, box = T.boxOf(rest.list), ground = box ? box.y1 : J("body").y, pile = Math.abs(byId.get("body").z - PILE) < 1e-6, ids = LINE.filter(has).reverse();
  const far = (id, from) => { const q = m.get(id); let best = J(id), bv = -1; for (let i = 0; i < q.spr.w * q.spr.h; i++) if (q.spr.rgba[i * 4 + 3] >= 128) { const x = q.x + i % q.spr.w + 0.5, y = q.y + ((i / q.spr.w) | 0) + 0.5, d = Math.hypot(x - from.x, y - from.y); if (d > bv) { bv = d; best = { x, y }; } } return best; };
  const area = id => { const q = m.get(id); let n = 0; for (let i = 3; i < q.spr.rgba.length; i += 4) if (q.spr.rgba[i] >= 128) n++; return n; }, head = has("head") ? "head" : null, front = ids.filter(id => id.startsWith("front")), rear = ids.filter(id => id.startsWith("back") || id === "tail");
  const child = id => ids.find(c => byId.get(c).parent === id && c.startsWith("front")) || (head && byId.get("head").parent === id ? "head" : null), after = id => rear.find(c => byId.get(c).parent === id) || null;
  const segs = ids.filter(id => !(pile && id === "body")).map(id => {
    let a, b;
    if (front.includes(id)) { a = J(id); b = child(id) ? J(child(id)) : far(id, a); }
    else if (id === "body") { b = child(id) ? J(child(id)) : null; a = after(id) ? J(after(id)) : null; if (!a && !b) { a = far(id, J(id)); b = far(id, a); if (a.x > b.x) [a, b] = [b, a]; } else if (!a) { const e = far(id, b); a = Math.hypot(J(id).x - b.x, J(id).y - b.y) > 0.5 * Math.hypot(e.x - b.x, e.y - b.y) ? J(id) : e; } else if (!b) b = far(id, a); }
    else { b = J(id); a = after(id) ? J(after(id)) : far(id, b); }
    const len = Math.max(0.5, Math.hypot(b.x - a.x, b.y - a.y));
    return { id, a, b, len, dir: Math.atan2(b.y - a.y, b.x - a.x) / RAD, r: clamp(area(id) / len / 2, 0.5, 0.5 * (box ? box.y1 - box.y0 : 2)) };
  });
  // (directions go on from one to the next, without a jump from 180 to −180)
  segs.forEach((s, i) => { if (i) s.dir = segs[i - 1].dir + wrap(s.dir - segs[i - 1].dir); });
  let d = 0; for (const s of segs) { s.from = d; d += s.len; s.mid = (s.from + d) / 2; }
  const sorted = segs.map(s => s.r).sort((u, v) => u - v), R = sorted.length ? sorted[Math.floor(0.6 * sorted.length)] : Math.max(1, 0.2 * (box ? box.y1 - box.y0 : 5)), all = { byId, has, m, box, ground, pile, ids, segs, len: d, R, W: 2 * R, head, front, rear, H: box ? box.y1 - box.y0 : 1, jaw: has("jaw"), tongue: has("tongue"), eyes: has("eyes"), root: J("body"), J };
  // ── what stands up: everything in front of the last place that lies on the ground ──
  const low = s => Math.max(s.a.y, s.b.y) + s.r, lying = s => low(s) > ground - Math.max(1.5, 0.9 * R) - all.legs && Math.abs(Math.sin(s.dir * RAD)) < 0.8;
  all.legs = 0;
  if (segs.length) { const g = segs.filter(s => Math.abs(Math.sin(s.dir * RAD)) < 0.5).map(s => ground - low(s)).sort((u, v) => u - v); all.legs = g.length > 2 && g[0] > 0.3 * R + 0.8 ? g[0] : 0; }
  let up = 0; segs.forEach((s, i) => { if (lying(s)) up = i + 1; });
  all.up = pile ? segs.filter(s => rear.includes(s.id)).length : up;
  const tall = segs.slice(all.up).reduce((t, s) => t + s.len, 0), mid = segs[segs.length >> 1], last = segs[0], gap = segs.map(s => ground - (s.a.y + s.b.y) / 2 - s.r - all.legs), top = gap.indexOf(Math.max(...gap)), feet = segs.length > 3 && up === segs.length && gap[top] > 0.9 * all.W && top > 0 && top < segs.length - 1 && gap[0] < 0.5 * gap[top] && gap.at(-1) < 0.5 * gap[top] && gap.every((v, i) => !i || (i <= top ? v > gap[i - 1] - 0.25 * all.W : v < gap[i - 1] + 0.25 * all.W));
  // which way of moving: lump = it lies on itself; rooted = it comes out of the ground; worm = short and thick, or drawn as an arch; else it winds
  all.way = pile ? "lump" : !segs.length ? "lump" : up === 0 || (segs.length && Math.abs(Math.sin(segs[0].dir * RAD)) > 0.8 && tall > 0.7 * d) ? "rooted" : feet || (up === segs.length && d < 8.5 * all.W && last.r > 0.55 * R) ? "worm" : "winds";
  all.arch = feet && all.way === "worm"; all.lie = segs.length ? sideOf(all, Math.max(1, all.up)) : 0;
  if (all.way === "rooted") all.up = 0;
  return all;
}

/**
 * dirs: which way every segment goes (like B.segs) → the pose. hold = { at: a place on the line (0 = tail end … B.segs.length = neck), x: where it is
 * to be }. The head keeps its direction + nod. Everything ends up standing on the ground.
 */
function posed(rig, B, dirs, hold, { nod = 0, jaw = 0, tongue = true, shut = false, size = null, x = null, flip = 0, thin = 1 } = {}) {
  const turn = new Map([["body", 0]]), rot = {}, pose = { x: 0, y: 0, rot };
  B.segs.forEach((s, i) => { const t = r1(dirs[i] - s.dir); turn.set(s.id, Math.abs(t) < 1 ? 0 : t); });
  if (B.head) turn.set("head", Math.round(flip + nod));
  for (const [id, t] of turn) { const p = B.byId.get(id).parent, v = r1(t - (p ? turn.get(p) || 0 : 0)); if (v) rot[id] = v; }
  if (B.jaw && jaw && B.byId.get("jaw").w > 5) rot.jaw = jaw;   // (three pixels can't be turned)
  const sizes = {};
  if (size && (size.w || size.h)) sizes.body = { w: size.w || 0, h: size.h || 0 };
  if (thin < 1) for (const id of [...B.segs.map(s => s.id), ...(B.head ? ["head"] : [])]) { const h = -Math.round((1 - thin) * B.byId.get(id).h); if (h && (id === "head" || Math.abs(Math.sin(B.segs.find(s => s.id === id).dir * RAD)) < 0.5)) sizes[id] = { h }; }
  if (B.tongue && !tongue) sizes.tongue = { shut: 2 };
  if (B.eyes && shut) sizes.eyes = { shut: 1 };
  if (Object.keys(sizes).length) pose.size = sizes;
  if (x !== null) pose.x = Math.round(x);
  else if (hold) { const q = pointsOf(B, dirs), k = clamp(hold.at, 0, q.length - 1), i = Math.min(q.length - 2, Math.floor(k)), f = k - i; if (q.length > 1) pose.x = Math.round(hold.x - mix(q[i].x, q[i + 1].x, f)); }
  return standing(rig, B, pose);
}
/** the joints from the tail end to the neck for these directions, the middle part's joint where it stands */
function pointsOf(B, dirs) {
  const q = [{ x: 0, y: 0 }];
  B.segs.forEach((s, i) => q.push({ x: q[i].x + s.len * Math.cos(dirs[i] * RAD), y: q[i].y + s.len * Math.sin(dirs[i] * RAD) }));
  const k = B.segs.findIndex(s => s.id === "body");
  if (k < 0) { const u = B.up, o = u < B.segs.length ? B.segs[u].a : B.segs.at(-1).b, b = q[u]; return q.map(p => ({ x: p.x - b.x + o.x, y: p.y - b.y + o.y })); }
  // (its joint isn't an end of it: turned with it)
  const s = B.segs[k], t = (dirs[k] - s.dir) * RAD, vx = s.a.x - B.root.x, vy = s.a.y - B.root.y, ax = B.root.x + vx * Math.cos(t) - vy * Math.sin(t), ay = B.root.y + vx * Math.sin(t) + vy * Math.cos(t), b = q[k];
  return q.map(p => ({ x: p.x - b.x + ax, y: p.y - b.y + ay }));
}
/** up or down until its lowest pixel is on the ground */
function standing(rig, B, pose) { const b = T.boxOf(T.placements(rig, pose).list); return b ? { ...pose, y: Math.round(pose.y + B.ground - b.y1) } : pose; }
/** directions where no segment bends more than `most` against the one before it (from the tail, or from the segment `from` on) */
function supple(dirs, most, from = 0) { const q = dirs.slice(); for (let i = Math.max(1, from); i < q.length; i++) q[i] = q[i - 1] + clamp(q[i] - q[i - 1], -most, most); return q; }
const still = () => ({ x: 0, y: 0, rot: {} });

/** flat on the ground, every segment with its belly on it and the head on its chin; base: 0 = towards the right, ±180 = towards the left (on its back) */
function flat(B, base, chin = 0) {
  const S = B.segs, N = S.length, e = S.map(s => s.r + (Math.cos(base * RAD) * Math.cos(B.lie * RAD) > 0 ? B.legs : 0)), up = S.map((_, j) => (j ? (e[j - 1] + e[j]) / 2 : 0.6 * e[0])), out = [];
  up.push(Math.max(e[N - 1], chin)); for (let j = N - 1; j > 0; j--) up[j] = Math.max(up[j], up[j + 1] - 0.45 * S[j].len);
  S.forEach((s, j) => out.push(base + (Math.cos(base * RAD) > 0 ? 1 : -1) * Math.asin(clamp((up[j] - up[j + 1]) / s.len, -0.6, 0.6)) / RAD));
  return out;
}
/** how far something of the head is under its neck */
function under(B, ids) {
  let v = 0;
  if (!B.head) return 0;
  for (const id of ids) { const q = B.m.get(id); if (!q || !q.spr.w) continue; for (let i = q.spr.w * q.spr.h - 1; i >= 0; i--) if (q.spr.rgba[i * 4 + 3] >= 128) { v = Math.max(v, q.y + Math.floor(i / q.spr.w) + 1 - B.J("head").y); break; } }
  return v;
}

/** how it winds as it is drawn: the length of one wave, how much it turns, where it is in the wave */
function windingOf(B, upto) {
  const s = B.segs.slice(0, upto), total = s.reduce((t, q) => t + q.len, 0), mean = s.reduce((t, q) => t + q.dir * q.len, 0) / Math.max(1e-6, total); let best = { amp: 0, phase: 0, len: 5.5 * B.W };
  for (let l = 3.4 * B.W; l <= Math.min(11 * B.W, 1.3 * total); l += 0.25 * B.W) { let c = 0, d = 0; for (const q of s) { const f = 2 * Math.PI * q.mid / l; c += (q.dir - mean) * q.len * Math.cos(f); d += (q.dir - mean) * q.len * Math.sin(f); } c *= 2 / total; d *= 2 / total; const amp = Math.hypot(c, d); if (amp > best.amp) best = { amp, phase: Math.atan2(-d, c), len: l }; }
  return best;
}

const TEMPLATES = {
  /** breathes, the head sways, the tongue comes and goes; the first frame is the picture itself */
  idle(rig, B) {
    const n = 8, up = B.up < B.segs.length - 1 ? B.up : Math.max(0, B.segs.length - Math.max(2, Math.round(0.35 * B.segs.length))), k = B.segs.length - up, raised = B.up < B.segs.length - 1;
    // an S that goes back a bit and comes forward again: the lower half leans, the upper half against it
    const lean = i => { const q = (i - up + 0.5) / k; return i < up || (B.way === "rooted" && !i && B.segs.length > 1) ? 0 : raised ? Math.cos(Math.PI * q) : -Math.sin(Math.PI * q) * (q < 0.5 ? 1 : 0.6); }, dirs = a => B.segs.map((s, i) => s.dir + a * lean(i)), shift = a => { const p = pointsOf(B, dirs(a)).at(-1), o = pointsOf(B, dirs(0)).at(-1); return Math.hypot(p.x - o.x, p.y - o.y); };
    let amp = 0; const want = Math.max(1.2, (raised ? 0.028 * B.H + 0.5 : 0.022 * B.len + 0.4)); while (k && B.segs.length && amp < 16 && shift(amp) < want) amp += 0.5;
    return { fps: 6, loop: true, frames: Array.from({ length: n }, (_, i) => {
      const t = i / n, a = amp * Math.sin(2 * Math.PI * t);
      if (!i) return still();
      const size = B.way === "lump" && B.pile ? { h: -Math.round(Math.max(1, 0.03 * B.H) * Math.max(0, Math.sin(2 * Math.PI * t))), w: 0 } : null;
      return posed(rig, B, dirs(raised ? a : Math.max(0, a)), null, { x: 0, tongue: ![2, 3, 6, 7].includes(i), size: size && size.h ? { h: size.h, w: -size.h } : null });
    }) };
  },
  walk(rig, B) { return { fps: 10, loop: true, frames: (B.way === "worm" ? inch : B.way === "lump" ? slide : B.way === "rooted" ? sway : wind)(rig, B) }; },
  /** draws back into an S, strikes, hits (frame 7), stays a moment, goes back */
  swing(rig, B) { const K = [[0, 0], [0.45, 0], [0.85, 0], [1, 0], [0.5, 0.55], [0, 0.95], [0, 1], [0, 0.94], [0.1, 0.6], [0.12, 0.25], [0.04, 0.06]]; return { fps: 14, loop: false, frames: strike(rig, B, K) }; },
  death(rig, B) { return { fps: 10, loop: false, frames: fall(rig, B) }; }
};

/**
 * The lying part with humps: high(place, in widths of the line from the tail) → how far it is off the ground there. Its belly touches the ground where
 * that is 0. base: 0 = it lies towards the right, ±180 = towards the left. keep: 0 = there it is as high as it was drawn.
 */
function humps(B, upto, base, high, keep = () => 1) {
  const S = B.segs, e = S.map(s => s.r + B.legs), own = j => B.ground - (j < S.length ? S[j].a.y : S[j - 1].b.y), at = j => { const v = j < S.length ? S[j].from : B.len; return mix(own(j), (j === 0 ? 0.6 * e[0] : j < S.length ? (e[j - 1] + e[j]) / 2 : e[j - 1]) + high(v), keep(v)); }, out = [];
  for (let j = 0; j < upto; j++) out.push(base + (Math.cos(base * RAD) > 0 ? 1 : -1) * Math.asin(clamp((at(j) - at(j + 1)) / S[j].len, -0.94, 0.94)) / RAD);
  return out;
}
const sideOf = (B, upto) => { const S = B.segs.slice(0, upto), t = S.reduce((v, s) => v + s.len, 0), mean = S.reduce((v, s) => v + s.dir * s.len, 0) / Math.max(1e-6, t); return Math.cos(mean * RAD) < 0 ? 180 * Math.sign(Math.round(mean / 180) || 1) * Math.abs(Math.round(mean / 180) || 1) : 360 * Math.round(mean / 360); };

/** a wave runs from the head to the tail: in a game that moves it on evenly the humps stay where they are on the ground and the body glides along them */
function wind(rig, B) {
  // (a front that is only a little up is a part of the wave)
  const n = 8, S = B.segs, up = S.length && B.ground - S.at(-1).b.y < 2.6 * B.W && S.every(s => Math.abs(wrap(s.dir - B.lie)) < 75) ? S.length : B.up, long = up < S.length ? S[up].from : B.len, own = windingOf(B, up), base = sideOf(B, up), raised = up < S.length, drawn = own.amp > 14;
  const l = drawn ? own.len : clamp(long / Math.max(1, Math.round(long / (5.6 * B.W))), 3.6 * B.W, 8 * B.W), tall = B.legs ? Math.max(1, 0.2 * B.W) : clamp(drawn ? own.amp * RAD * l / Math.PI : 0, Math.max(2, 0.62 * B.W), 1.7 * B.W) * clamp(long / (5 * B.W), 0.55, 1), phase = drawn ? own.phase - Math.PI / 2 : 0;
  const calm = v => (raised ? ease((long - v) / (1.9 * B.W)) : mix(0.35, 1, ease((long - v) / (2.6 * B.W)))), middle = S.reduce((t, s) => t + (s.a.x + s.b.x) / 2 * s.len, 0) / Math.max(1e-6, B.len);
  // (the wave always runs backwards: one whose tail lies in front of it, too)
  const way = Math.cos(base * RAD) < 0 ? -1 : 1;
  return Array.from({ length: n }, (_, f) => {
    const t = way * f / n, low = humps(B, up, base, v => tall * 0.5 * (1 - Math.cos(2 * Math.PI * (v / l + t) + phase)) * calm(v), raised ? v => ease((long - v) / (2.4 * B.W)) : undefined), k = S.length - up;
    // what stands up stays up and nods a little against it
    const dirs = S.map((s, i) => (i < up ? low[i] : s.dir + 3.5 * Math.sin(2 * Math.PI * t + 1.2) * Math.cos(Math.PI * (i - up + 0.5) / k))), q = pointsOf(B, dirs), mid = S.reduce((v, s, i) => v + (q[i].x + q[i + 1].x) / 2 * s.len, 0) / Math.max(1e-6, B.len);
    return posed(rig, B, dirs, raised ? { at: up, x: S[up].a.x } : null, { x: raised ? null : middle - mid, tongue: ![3, 4, 5].includes(f) });
  });
}

/** the tail end comes up behind it and it makes an arch, then the front goes on and it is long and flat again; the end that stands doesn't slide */
function inch(rig, B) {
  const n = 8, S = B.segs, N = S.length, m = B.arch ? 0 : 0.1, top = B.arch ? 1 : clamp(62 - 3 * B.len / B.W, 34, 52), arch = B.arch ? S.map(s => s.dir) : S.map(s => { const q = clamp((s.mid / B.len - m) / (1 - 2 * m), 0, 1); return -top * Math.sin(2 * Math.PI * q); });
  const q = [0.1, 0.16, 0.42, 0.78, 1, 0.88, 0.56, 0.24], flatDirs = flat(B, 0), dirs = q.map(k => S.map((s, i) => mix(flatDirs[i], arch[i], k))), wide = dirs.map(d => { const p = pointsOf(B, d); return p.at(-1).x - p[0].x; });
  // frames 1 … 4: the front stands, the tail is pulled up; 4 … 0: the tail stands, the front goes on
  const gain = Math.max(...wide) - Math.min(...wide), d = Math.max(1, Math.round(gain / n)), tail = [0];
  for (let i = 1; i < n; i++) tail.push(i <= 4 ? tail[i - 1] + (wide[i - 1] - wide[i]) - d : tail[i - 1] - d);
  const mean = tail.reduce((t, v, i) => t + v + wide[i] / 2, 0) / n, own = (S[0].a.x + S.at(-1).b.x) / 2;
  return dirs.map((v, i) => posed(rig, B, v, { at: 0, x: own + tail[i] - mean }));
}

/** a coil pushes itself on: longer and flatter with its back end where it is, then the back end comes after it; the neck a bit late */
function slide(rig, B) {
  const n = 8, p = B.byId.get("body"), e = Math.max(2, 2 * Math.round(0.07 * p.w)), d = e / (n / 2), S = B.segs, k = S.length - B.up;
  return Array.from({ length: n }, (_, f) => {
    const w = Math.round(e / 2 * (1 - Math.cos(2 * Math.PI * f / n))), late = Math.sin(2 * Math.PI * (f - 1.3) / n), x = Math.round((f <= n / 2 ? w / 2 : e - w / 2) - e * f / n), h = -Math.round(Math.min(0.8 * w * p.h / p.w, p.h / 16));
    const dirs = S.map((s, i) => (i < B.up ? s.dir : s.dir + 5 * late * Math.cos(Math.PI * (i - B.up + 0.5) / Math.max(1, k))));
    return posed(rig, B, dirs, null, { x, size: w || h ? { w, h } : null, tongue: ![3, 4, 5].includes(f) });
  });
}

/** out of the ground it can only lean forward and wind */
function sway(rig, B) {
  const n = 8, S = B.segs, N = S.length;
  return Array.from({ length: n }, (_, f) => posed(rig, B, S.map((s, i) => { const q = (i + 0.5) / N; return i ? s.dir + 5 * ease(1.6 * q) + 13 * ease(1.6 * q) * Math.cos(2 * Math.PI * (f / n - 0.7 * q)) : s.dir; }), { at: 0, x: S[0].a.x }, { tongue: ![3, 4, 5].includes(f) }));
}

/** K: [[how far drawn back, how far out], …] */
function strike(rig, B, K) {
  const S = B.segs, N = S.length;
  if (N <= B.up && B.pile) return K.map(([b, o]) => (b || o ? posed(rig, B, S.map(s => s.dir), null, { x: (0.4 * o - 0.12 * b) * B.H }) : still()));
  // what strikes: what stands up, at least a good part of it; the rest lies where it is
  let from = B.way === "worm" ? N : B.way === "rooted" && N > 1 ? 1 : B.up; const want = B.pile || B.way === "rooted" ? 0 : 0.42 * B.len, stays = B.way === "rooted" && N > 1; while (from > 1 && S.slice(from).reduce((t, s) => t + s.len, 0) < want) from--;
  const k = N - from, near = v => v + 360 * Math.round((S.at(-1).dir - v) / 360), raised = B.up < N || B.way === "rooted", most = clamp(50 * S[N >> 1].len / B.W, 30, 64);
  const back = S.map((s, i) => { if (i < from) return s.dir; const q = (i - from + 0.5) / k; return near(q < 0.28 ? mix(-76, -138, q / 0.28) : q < 0.68 ? mix(-138, -108, (q - 0.28) / 0.4) : mix(-108, 12, (q - 0.68) / 0.32)); });
  const out = S.map((s, i) => { if (i < from) return s.dir; const q = (i - from + 0.5) / k, low = raised ? -44 : -30; return near(q < 0.5 ? mix(low, -14, q / 0.5) : mix(-14, 10, (q - 0.5) / 0.5)); });
  // (a neck comes out of a coil or out of the ground where it does; what lies behind it bends along)
  const bound = v => { if (B.pile) v[from] = S[from].dir + clamp(v[from] - S[from].dir, -most, most); return supple(v, stays ? Math.max(most, 40) : most, B.pile ? from + 1 : Math.max(1, from)); }, B1 = bound(back), O1 = bound(out), lump = B.pile ? B.byId.get("body") : null, lies = flat(B, B.lie);
  // (what lies stretched out can't get any longer: it throws itself forward)
  const far = pointsOf(B, O1), was = S.at(-1).b.x - S[0].a.x, lunge = B.way === "rooted" ? 0 : Math.round(clamp(Math.max(0.12 * B.len, 1.8 * B.W) - Math.max(0, far.at(-1).x - far[0].x - was), 0, 0.3 * B.len));
  return K.map(([b, o], f) => {
    if (!b && !o) return still();
    const dirs = S.map((s, i) => { const v = s.dir + b * (B1[i] - s.dir) + o * (O1[i] - s.dir); return i < from && !B.pile && B.way !== "rooted" ? mix(v, lies[i], B.arch ? Math.max(b, o) : 0.35 * o) : v; });
    return posed(rig, B, dirs, lump ? null : { at: 0, x: S[0].a.x + lunge * o }, { x: lump ? (0.14 * o - 0.05 * b) * lump.w : null, size: lump ? { w: Math.round(0.08 * o * lump.w), h: -Math.round(0.07 * (o + b) * lump.h) } : null, tongue: o < 0.2 && b < 0.3, jaw: B.jaw ? (o > 0.9 ? 16 : b > 0.5 ? 6 : f > 7 ? -10 : 0) : 0 });
  });
}

/** a loop one can see through stands up and has farther to fall than rings that lie on each other */
function hollow(p) {
  const { w, h, rgba } = p, on = i => rgba[i * 4 + 3] >= 128, out = new Uint8Array(w * h), todo = [];
  for (let i = 0; i < w * h; i++) if (!on(i) && (i % w === 0 || i % w === w - 1 || i < w || i >= w * (h - 1))) { out[i] = 1; todo.push(i); }
  while (todo.length) { const i = todo.pop(), x = i % w; for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < w * h && !out[j] && !on(j)) { out[j] = 1; todo.push(j); } }
  let n = 0; for (let i = 0; i < w * h; i++) if (!on(i) && !out[i]) n++;
  return n > 0.07 * w * h;
}

/** how steep the head goes up from its neck, when the last bend of the body was drawn into it (else 0) */
function headTilt(B) {
  if (!B.head) return 0;
  const q = B.m.get("head"), b = { x: q.x + q.spr.w / 2, y: q.y + q.spr.h / 2 }, o = B.J("head"), a = Math.atan2(b.y - o.y, b.x - o.x) / RAD;
  return Math.abs(a) > 28 && Math.abs(a) < 100 ? a : 0;
}

/** struck, rears up once more, then nothing holds it: what stood up falls, and all of it lies on the ground */
function fall(rig, B) {
  const S = B.segs, N = S.length, lump = B.pile ? B.byId.get("body") : null;
  if (!N) return [0.1, 0.25, 0.15, 0.4, 0.5, 0.55, 0.55].map((k, i) => posed(rig, B, [], null, { x: 0, size: { h: -Math.round(k * B.byId.get("body").h), w: Math.round(k * 0.6 * B.byId.get("body").w) }, shut: i > 2 }));
  if (B.way === "worm" || (B.legs && B.up === N)) return rollOver(rig, B);
  // which way it falls: forward, or over backwards when its tail is in front
  const behind = !lump && B.way !== "rooted" && Math.cos(B.lie * RAD) < 0, base = behind ? B.lie : 360 * Math.round(S.at(-1).dir / 360), chin = B.head && !behind ? under(B, ["head", "jaw"]) : 0, end = lump ? overEdge(B, lump) : flat(B, base, chin), up = B.up, k = Math.max(1, N - up), lay = up === N;
  const jerk = S.map((s, i) => (i < up ? s.dir + (lump ? 0 : i % 2 ? 10 : -10) : s.dir - 16 + 10 * (i - up + 0.5) / k)), rear = S.map((s, i) => (i >= up ? s.dir - 22 * Math.cos(Math.PI * (i - up + 0.5) / k) : lump ? s.dir : s.dir + (lay ? 1 : 0.4) * (i >= N / 2 ? -34 : 20) * Math.sin(Math.PI * (i + 0.5) / N)));
  // [jerk, rear, how far it has fallen]: the top first, faster and faster
  const K = [[1, 0, 0], [0.3, 0.8, 0], [0, 1, 0.06], [0, 0.6, 0.3], [0, 0.2, 0.68], [0, 0, 1], [0, 0, 0.93], [0, 0, 1], [0, 0, 1]], turn = behind ? wrap(base - S.at(-1).dir) : 0, tilt = B.way === "rooted" ? headTilt(B) : 0, sink = lump && hollow(lump) ? 0.55 : 0.22, licks = !B.tongue || under(B, ["tongue"]) <= Math.max(chin, S.at(-1).r) + 0.5;
  return K.map(([j, r, d], f) => {
    const dirs = S.map((s, i) => { const v = s.dir + j * (jerk[i] - s.dir) + r * (rear[i] - s.dir), q = (i + 0.5) / N; return mix(v, end[i], d >= 1 ? 1 : clamp(d * (0.75 + 0.5 * q), 0, 1)); });
    const size = lump ? { h: -Math.round(sink * d * lump.h), w: Math.round(0.45 * sink * d * lump.w) } : null;
    // (one that lay there flat before has to look limp at least)
    return posed(rig, B, dirs, lump ? null : { at: 0, x: S[0].a.x }, { x: lump ? 0 : null, shut: d > 0.5, tongue: d < 0.3 || (f > 4 && licks && !lump), size: size && (size.h || size.w) ? size : null, flip: behind ? Math.round(turn * clamp(d, 0, 1) / 90) * 90 : -5 * Math.round(tilt * ease(d) / 5), jaw: B.jaw ? Math.round(-6 * d) : 0, thin: lay ? 1 - 0.22 * clamp(1.6 * d - 0.6, 0, 1) : 1 });
  });
}

/** worms and whatever has many legs: curls up, rolls over and lies on its back */
function rollOver(rig, B) {
  const S = B.segs, o = S.map(s => s.dir), back = flat(B, B.lie - 180), curl = (a, b) => S.map(s => B.lie + a + b * s.mid / B.len), bow = v => S.map((s, i) => o[i] + v * Math.sin(2 * Math.PI * s.mid / B.len)), ends = v => S.map((s, i) => back[i] + v * Math.cos(Math.PI * s.mid / B.len)), half = (a, b) => a.map((v, i) => (v + b[i]) / 2), cx = (S[0].a.x + S.at(-1).b.x) / 2;
  const K = [[bow(-13)], [half(o, curl(12, -90))], [curl(14, -165)], [curl(-38, -170)], [curl(-100, -110), 1], [ends(16), 1], [ends(0), 1], [ends(7), 1], [back, 1], [back, 1]];
  return K.map(([dirs, shut]) => {
    const q = pointsOf(B, dirs), mid = S.reduce((t, s, i) => t + (q[i].x + q[i + 1].x) / 2 * s.len, 0) / B.len, w = dirs.at(-1) - o.at(-1);
    return posed(rig, B, dirs, null, { x: cx - mid, shut: Boolean(shut), flip: -45 * Math.round(clamp(-w, 0, 180) / 45), tongue: true });
  });
}
/** a neck that comes out of a coil: down over its edge and on along the ground */
function overEdge(B, lump) {
  if (B.up >= B.segs.length) return B.segs.map(s => s.dir);   // (nothing stands up out of it)
  const S = B.segs, out = S.map(s => s.dir), o = B.segs[B.up].a, b = B.m.get("body"), edge = b.x + b.spr.w, h = 0.78;
  let x = o.x, y = B.ground - (B.ground - o.y) * h, v = 360 * Math.round(S.at(-1).dir / 360);
  const turns = v;
  for (let i = B.up; i < S.length; i++) {
    const s = S[i], low = B.ground - s.r - 0.5, over = x > edge - 0.3 * B.W, want = y >= low - 0.5 ? 0 : over ? Math.min(75, Math.asin(clamp((low - y) / s.len, 0, 1)) / RAD) : clamp(6 + 0.4 * (i - B.up), 0, 12);
    v = turns + want; out[i] = v; x += s.len * Math.cos(want * RAD); y += s.len * Math.sin(want * RAD);
  }
  return out;
}

function animationFor(rig, id) {
  if (!Object.hasOwn(TEMPLATES, id)) return null;
  const B = bodyOf(rig);
  return B ? { id, ...TEMPLATES[id](rig, B) } : { id, fps: 8, loop: id === "walk" || id === "idle", frames: Array.from({ length: 4 }, still) };
}

// ─── is it one ─────────────────────────────────────────────────────────────────

/** how much of the colours of the front half comes again in the back half, and the other way round */
function colours(M) {
  const { P, D, at, front } = M, g = [[], []];
  for (let i = 0; i < P.n; i++) if (P.op[i] && at[i] >= 0 && at[i] < front.length && D[i] > 1 && !P.dark[i]) { const u = at[i] / front.length; if (u > 0.1 && u < 0.45) g[0].push(P.key[i]); else if (u > 0.55 && u < 0.92) g[1].push(P.key[i]); }
  const main = l => { const m = new Map(); for (const k of l) { const b = (k >> 21 & 7) << 6 | (k >> 13 & 7) << 3 | (k >> 5 & 7), q = m.get(b) || [0, 0, 0, 0]; q[0] += k >> 16 & 255; q[1] += k >> 8 & 255; q[2] += k & 255; q[3]++; m.set(b, q); } return [...m.values()].filter(q => q[3] > 0.04 * l.length).map(q => (Math.round(q[0] / q[3]) << 16) | (Math.round(q[1] / q[3]) << 8) | Math.round(q[2] / q[3])); };
  const like = (l, o) => { const m = main(o); return l.filter(k => m.some(q => apart(k, q) < 45)).length / l.length; };
  return g[0].length < 4 || g[1].length < 4 ? 0.6 : (like(g[0], g[1]) + like(g[1], g[0])) / 2;
}

/** one long band of nearly the same width with nothing beside it, or such a band that comes up out of a pile of itself */
function looksLike(P) {
  const M = see(P), no = { score: 0, why: "" };
  if (!M.p || M.front.length < 6) return no;
  const { w } = P, part = (v, a, b) => clamp((v - a) / (b - a), 0, 1), all = [...M.front, ...M.rear], R = Math.max(1, M.Rn), r = M.front.slice(M.neck).map(q => q.r), ratio = (M.front.length - 1) / (2 * R), W = P.x1 - P.x0 + 1, H = P.y1 - P.y0 + 1;
  let off = 0, lump = 0, rough = 0, x0 = w, x1 = -1; const tops = [];
  for (let i = 0; i < P.n; i++) if (P.op[i]) { if (M.at[i] >= M.lump) { lump++; x0 = Math.min(x0, i % w); x1 = Math.max(x1, i % w); tops.push((i / w) | 0); continue; } const q = M.at[i] < 0 ? null : all[M.at[i]]; if (!q || Math.hypot(i % w + 0.5 - q.x, ((i / w) | 0) + 0.5 - q.y) > 1.3 * q.r + 1) off++; }
  off /= M.F.area; lump /= M.F.area;
  for (let i = 1; i < r.length; i++) rough += Math.abs(r[i] - r[i - 1]) / Math.max(1, r.length);
  const head = Math.max(...M.front.slice(0, M.neck + 1).map(q => q.r)) / R, upright = W < 1.05 * H;
  if (M.pile) {
    const y0 = tops.length ? tops[Math.floor(0.04 * tops.length)] : P.y1;
    // (the head is outside of the pile; the pile is of the same body, so it has room for some rings but not for fifty)
    const c = M.front[Math.round(M.neck / 2)], out = Math.max(y0 - c.y, c.x - x1, x0 - c.x) / R, rings = lump * M.F.area / (4 * R * R);
    const v = { out: part(out, 0.4, 1.4), rings: Math.min(part(rings, 7, 9.5), part(-rings, -75, -50)), long: part(ratio, 2.8, 3.8), smooth: part(-rough, -0.25, -0.18), pile: part(lump, 0.42, 0.54), flat: part((x1 - x0 + 1) / (P.y1 - y0 + 1), 0.95, 1.25), wide: part(W / H, 0.66, 0.84), over: part((x1 - x0 + 1) / (2 * R), 2.4, 3.4), head: part(-head, -2.5, -1.9), beside: part(-off, -0.12, -0.06) };
    return { score: Math.min(...Object.values(v)), why: "一长条，下面盘成一堆，头从里面伸出来", v };
  }
  // how far the belly is off the ground (on legs), how much it winds (a staff doesn't), how much thinner the tail gets
  const belly = Math.max(...M.front.slice(M.neck).map(q => q.y + q.r)), lift = (P.y1 + 1 - belly) / R, last = r.slice(Math.floor(0.82 * r.length), Math.max(1, Math.floor(0.93 * r.length))), taper = last.reduce((t, q) => t + q, 0) / last.length / R;
  // on two to four sturdy legs: another animal (grubs have stubs, centipedes many thin ones)
  let legs = 0, feet = 0, runs = 0; if (lift > 0.45 && lift * R >= 1.5) { const y = clamp(Math.round(P.y1 - 0.4 * lift * R), 0, P.h - 1); for (let x = 0, run = 0; x <= w; x++) { if (x < w && P.op[y * w + x]) { run++; feet++; continue; } if (run) runs++; if (run >= Math.max(2, 0.42 * R)) legs++; run = 0; } }
  const trunk = M.front.slice(M.neck + Math.round(0.2 * r.length), M.neck + Math.round(0.75 * r.length)).map(q => q.y), level = trunk.length ? (Math.max(...trunk) - Math.min(...trunk)) / R : 9;
  const beast = lift > 0.45 && level < 2 && legs >= 2 && runs <= 4 && feet < 0.6 * W ? part(lift, 0.45, 0.75) : 0;
  // what stands upright and is narrow is a person as a rule: then the same colours have to come again along it, clothes don't
  const same = colours(M), narrow = part(0.78 - W / H, 0, 0.12), short = part(-ratio, -9, -6.5), a = M.front[0], b = M.front.at(-1), chord = Math.hypot(a.x - b.x, a.y - b.y) / (M.front.length - 1), winds = part(1 - chord, 0.004, 0.02), ends = part(1 - taper, 0.06, 0.16), lies = part(W / H, 1.6, 2.6);
  // (and even then it is only perhaps one: a worm that comes out of the ground and a slim person have the same outline)
  const v = { person: 1 - 0.45 * narrow, same: upright ? part(same, 0.5 + 0.28 * narrow, 0.7 + 0.22 * narrow) : part(same, mix(0.4, 0.6, short), mix(0.55, 0.8, short)), long: upright ? part(ratio, 3.3, 4.6) : part(ratio, 2.9, 3.7), smooth: upright ? part(-rough, mix(-0.27, -0.2, narrow), mix(-0.2, -0.155, narrow)) : part(-rough, mix(-0.3, -0.22, short), mix(-0.23, -0.16, short)), beside: upright ? part(-off, -0.09, -0.045) : part(-off, mix(-0.2, -0.1, short), mix(-0.12, -0.05, short)), legs: Math.min(part(-lift, -2.2, -1.3), 1 - beast), head: part(-head, -2.5, -2), staff: ratio < 9 && lies > 0 ? 1 : Math.max(winds, Math.min(ends, lies)) };
  return { score: Math.min(...Object.values(v)), why: "一长条，从头到尾差不多一样粗，旁边没有手脚", v };
}

export const snake = kind({
  certain: 0.95,   // (0 of 800 made-up slimes, 800 flyers and 800 people get that; a few long beasts do, and the beast is asked first)
  id: "snake", name: "长条的", about: "蛇、虫子、毛毛虫、鳗鱼、蜈蚣这类一长条的", pieces: "头、一段一段的身体、尾巴，画了舌头、下巴的也分开",
  root: "body", parts: PARTS, joints: JOINTS, line: LINE, hands: false,
  templates: [["walk", "爬"], ["idle", "待机"], ["swing", "扑咬"], ["death", "倒下"]],
  fields: { ...Object.fromEntries(LINE.map(id => [id, ["size"]])), head: ["size"], eyes: ["shut"], tongue: ["shut"] },
  version: 1, templateVersion: 1,
  guessJoints, guessLabels, rigFromLabels, checkCut, animationFor, looksLike
});
