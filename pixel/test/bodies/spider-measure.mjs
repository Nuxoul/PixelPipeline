/**
 * Two measures for the figures in spider-figures.mjs that know nothing of how shared/bodies/spider.js makes its parts: is every limb on what it hangs on, in
 * every pose, and is the outline of the trunk round where it was hidden in the picture?
 *
 *   rootsOf(R, rig, pose) → [{ id, ok, why }]: ok = the limb touches what it hangs on (a thick one with a third of its width), or something covers the place.
 *                           Not ok = background shows between the two, or only a thread joins them
 *   marked(rig, frame, labels, label) → a rig for cornersIn: pixels that were made up in another colour than the ones of the picture
 *   cornersIn(R, marked, pose) → [{ x, y, turn }]: the sharpest corner the outline of body, hind body and head makes outwards at pixels that were made up,
 *                           where no limb is in front of it, when it turns by more than LIMIT degrees there. [] = none
 * R: shared/rig.js
 */
const TRUNK = /^(body|abdomen|head)$/;
const inkOf = m => { const s = new Set(), q = m.spr; for (let y = 0; y < q.h; y++) for (let x = 0; x < q.w; x++) if (q.rgba[(y * q.w + x) * 4 + 3] >= 128) s.add((m.y + y + 4096) * 16384 + m.x + x + 4096); return s; };
const AROUND = [1, -1, 16384, -16384, 16385, 16383, -16385, -16383];
const px = k => [k % 16384 - 4096, Math.floor(k / 16384) - 4096], key = (x, y) => (y + 4096) * 16384 + x + 4096;
/** how many pixels of background lie between two things in a frame: on the shortest way from one to the other */
function air(a, b, all) {
  let best = Infinity, p = null, q = null; const A = [...a].map(px), B = [...b].map(px);
  for (const u of A) for (const v of B) { const d = (u[0] - v[0]) ** 2 + (u[1] - v[1]) ** 2; if (d < best) { best = d; p = u; q = v; } }
  const n = Math.max(Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1])); let c = 0;
  for (let t = 1; t < n; t++) if (!all.has(key(Math.round(p[0] + (q[0] - p[0]) * t / n), Math.round(p[1] + (q[1] - p[1]) * t / n)))) c++;
  return c;
}
/** every limb on what it hangs on: { id, ok, why }. ok: they touch (a thick one with a third of its width), or something else covers the place */
export function rootsOf(R, rig, pose) {
  const map = R.posePlacements(rig, pose).map, out = [], trunk = new Set(), all = new Set(), ink = new Map();
  for (const m of map.values()) { const i = inkOf(m); ink.set(m.id, i); for (const k of i) all.add(k); if (TRUNK.test(m.id)) for (const k of i) trunk.add(k); }
  // (a limb on a stray pixel of the trunk is not on the trunk)
  { const left = new Set(trunk), list = []; for (const s of trunk) { if (!left.has(s)) continue; const q = [s]; left.delete(s); for (let a = 0; a < q.length; a++) for (const d of AROUND) if (left.has(q[a] + d)) { left.delete(q[a] + d); q.push(q[a] + d); } list.push(q); } const most = Math.max(0, ...list.map(q => q.length)); for (const q of list) if (q.length < 0.1 * most) for (const k of q) trunk.delete(k); }
  for (const m of map.values()) {
    const i = ink.get(m.id), up = m.part.parent && map.get(m.part.parent);
    if (!i.size || !up || !/^(leg|arm|claw|tail|sting)/.test(m.id)) continue;
    const root = TRUNK.test(up.id), on = root ? trunk : ink.get(up.id);
    if (!on.size) continue;
    let touch = 0; for (const k of i) if (on.has(k) || AROUND.some(d => on.has(k + d))) touch++;
    const wide = i.size / Math.max(1, Math.hypot(m.spr.w, m.spr.h)), need = root && wide > 4 ? 0.33 * wide : 1;
    if (touch >= need) { out.push({ id: m.id, ok: true }); continue; }
    const gap = touch ? 1 : air(i, on, all);
    out.push({ id: m.id, ok: !gap, why: touch ? `thin ${touch} of ${need.toFixed(1)}` : `${root ? "root" : "half"} gap ${gap}` });
  }
  return out;
}
/**
 * Corners of the trunk where it was filled in, in any pose: the outline of body, hind body and head together, as far as no limb is in front of it there.
 */
export function marked(rig, f, lab, label) {
  return { ...rig, parts: rig.parts.map(p => { if (!TRUNK.test(p.id) || !p.w) return p; const o = originOf(rig, p), rgba = new Uint8ClampedArray(p.rgba.length); for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) { const k = (y * p.w + x) * 4; if (p.rgba[k + 3] < 128) continue; const X = x + o.x, Y = y + o.y, own = X >= 0 && Y >= 0 && X < f.w && Y < f.h && lab[Y * f.w + X] === label[p.id]; rgba[k] = own ? 255 : 1; rgba[k + 3] = 255; } return { ...p, rgba }; }) };
}
export function cornersIn(R, rig2, pose, limit = LIMIT) {
  const { list } = R.posePlacements(rig2, pose); let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const m of list) if (m.spr.w) { x0 = Math.min(x0, m.x); y0 = Math.min(y0, m.y); x1 = Math.max(x1, m.x + m.spr.w); y1 = Math.max(y1, m.y + m.spr.h); }
  const w = x1 - x0, h = y1 - y0, t = new Uint8Array(w * h), top = new Uint8Array(w * h);
  for (const m of list) { const tr = TRUNK.test(m.id); for (let y = 0; y < m.spr.h; y++) for (let x = 0; x < m.spr.w; x++) { const k = (y * m.spr.w + x) * 4; if (m.spr.rgba[k + 3] < 128) continue; const i = (m.y - y0 + y) * w + m.x - x0 + x; top[i] = tr ? 1 : 2; if (tr) t[i] = m.spr.rgba[k] > 128 ? 2 : 1; } }
  const E = outline((x, y) => x >= 0 && y >= 0 && x < w && y < h && t[y * w + x] > 0, w, h), n = E.length, out = [];
  if (n < 24) return out;
  const k = Math.max(3, Math.round(0.045 * n)), s = E.map((_, i) => { let x = 0, y = 0, c = 0; for (let d = -2; d <= 2; d++) { const q = E[(i + d + n) % n], v = 3 - Math.abs(d); x += v * q.x; y += v * q.y; c += v; } return { x: x / c, y: y / c }; });
  for (let i = 0; i < n; i++) {
    const a = s[(i - k + n) % n], b = s[i], c = s[(i + k) % n], turn = Math.atan2((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x), (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y)) * 180 / Math.PI;
    if (turn <= limit) continue;
    let hid = 0, seen = 0; for (let d = -k; d <= k; d++) { const q = E[(i + d + n) % n], j = q.py * w + q.px; if (t[j] === 1) hid++; if (top[j] === 1) seen++; }
    if (hid < 0.5 * (2 * k + 1) || seen < 0.6 * (2 * k + 1) || t[E[i].py * w + E[i].px] !== 1) continue;
    out.push({ x: E[i].px + x0, y: E[i].py + y0, turn: Math.round(turn) });
  }
  return out.sort((a, b) => b.turn - a.turn).slice(0, 1);
}
export const LIMIT = 90;
function originOf(rig, p) { const by = new Map(rig.parts.map(q => [q.id, q])), o = q => { if (!q.parent) return { x: q.at.x - q.pivot.x, y: q.at.y - q.pivot.y }; const a = o(by.get(q.parent)); return { x: a.x + q.at.x - q.pivot.x, y: a.y + q.at.y - q.pivot.y }; }, v = o(p); return { x: Math.round(v.x), y: Math.round(v.y) }; }
/** the outline of the biggest piece, edge by edge */
function outline(on, w, h) {
  const done = new Uint8Array(w * h); let big = [];
  for (let s = 0; s < w * h; s++) { if (done[s] || !on(s % w, (s / w) | 0)) continue; const px = [s]; done[s] = 1; for (let a = 0; a < px.length; a++) { const x = px[a] % w, y = (px[a] / w) | 0; for (const [X, Y] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) if (on(X, Y) && !done[Y * w + X]) { done[Y * w + X] = 1; px.push(Y * w + X); } } if (px.length > big.length) big = px; }
  if (!big.length) return [];
  const set = new Set(big), is = (x, y) => x >= 0 && y >= 0 && x < w && y < h && set.has(y * w + x), s = Math.min(...big), x0 = s % w, y0 = (s / w) | 0, D = [[1, 0], [0, 1], [-1, 0], [0, -1]], out = [];
  let x = x0, y = y0, d = 0;
  for (let g = 0; g < 8 * w * h + 8; g++) {
    const [dx, dy] = D[d], R = [[x, y], [x - 1, y], [x - 1, y - 1], [x, y - 1]][d];
    out.push({ x: x + dx / 2, y: y + dy / 2, px: R[0], py: R[1] }); x += dx; y += dy;
    const [l, r] = [[[x, y - 1], [x, y]], [[x, y], [x - 1, y]], [[x - 1, y], [x - 1, y - 1]], [[x - 1, y - 1], [x, y - 1]]][d];
    if (is(...l)) d = (d + 3) % 4; else if (!is(...r)) d = (d + 1) % 4;
    if (x === x0 && y === y0 && d === 0) break;
  }
  return out;
}
