/**
 * 一团的: slimes, jelly, blobs. No bones to speak of: one body that gets flatter and wider or higher and narrower with the same volume
 * (pose.size, rig-spec.md), and things on and in it that move along a little late: eyes, mouth, a core or bones, highlights, a crown.
 * What a kind of body has to give: docs/体型-接口约定.md.
 *
 * The cut is plain geometry and colour, no net: the body is the one big area of one hue (with its shades); whatever has another colour is a
 * thing, and what it is follows from where it is (a pair at one height = eyes, under them the mouth, sticking out at the top = 头上的东西).
 */
import { clamp, half, look, beside, around, islands, areas, spanOf, realSize, times, shrunk, blownUp, outlines, hullOf, inHull, boxOf, pictureOf, assemble, restMatch } from "../cut.js";
import { poseTools as T } from "../rig.js";
import { kind } from "./kind.js";

const PARTS = [
  { id: "body", name: "身体", color: "#2f9e44", parent: null, z: 5 },
  { id: "core", name: "里面的东西", color: "#f06595", parent: "body", z: 5.5 },
  { id: "eyes", name: "眼睛", color: "#ffd43b", parent: "body", z: 6.5 },
  { id: "mouth", name: "嘴", color: "#e0524a", parent: "body", z: 6 },
  { id: "shine", name: "高光", color: "#7fd7ff", parent: "body", z: 5.8 },
  { id: "top", name: "头上的东西", color: "#f76707", parent: "body", z: 7 }
];
const JOINTS = [{ id: "base", name: "贴地的中间", part: "body", at: "贴地的地方" }];
const L = Object.fromEntries(PARTS.map((p, i) => [p.id, i + 1])), Z = [-1, ...PARTS.map(p => p.z)];

// ─── what is where ─────────────────────────────────────────────────────────────

const lum = k => 0.3 * ((k >> 16) & 255) + 0.59 * ((k >> 8) & 255) + 0.11 * (k & 255);
function hsv(k) {
  const r = (k >> 16) & 255, g = (k >> 8) & 255, b = k & 255, M = Math.max(r, g, b), c = M - Math.min(r, g, b);
  return { h: c ? ((M === r ? (g - b) / c : M === g ? (b - r) / c + 2 : (r - g) / c + 4) * 60 + 360) % 360 : 0, s: M ? c / M : 0, l: lum(k) };
}
const turnOf = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
const middle = l => l.sort((a, b) => a - b)[l.length >> 1];

/**
 * The last row of what stands on the body, −1 = nothing: going down, a crown, a leaf or a feeler gets narrower again (or stays as wide) before the
 * body begins, which is much wider. The point of a drop only gets wider.
 */
function neckOf(P) {
  const { w, op, y0, y1, H } = P, wide = [];
  for (let y = y0; y <= y1; y++) { let a = w, e = -1; for (let x = 0; x < w; x++) if (op[y * w + x]) { a = Math.min(a, x); e = x; } wide.push(e - a + 1); }
  let most = 0, since = 0, neck = -1;
  for (let k = 0; k < 0.5 * H; k++) {
    if (wide[k] > most) { most = wide[k]; since = k; }
    if (k < 2 || (wide[k] > 0.9 * most && k - since < 0.08 * H + 1)) continue;
    // the body: within a few rows much wider than anything above
    const soon = Math.max(...wide.slice(k + 1, k + 2 + Math.ceil(0.1 * H)));
    if (soon >= 1.5 * most + 1 && Math.max(...wide) >= 1.7 * most) neck = y0 + k;
  }
  return neck;
}

const known = new WeakMap();
/** everything found in a picture (kept, the page asks again and again): { P, lab, doubts } or null */
function found(frame) {
  let m = known.get(frame.rgba);
  if (!m || m.w !== frame.w || m.h !== frame.h) { const P = look(frame); m = { w: frame.w, h: frame.h, m: P.x1 < 0 ? null : see(P) }; known.set(frame.rgba, m); }
  return m.m;
}

function see(P) {
  const { w, h, n, op, key, H } = P, W = P.x1 - P.x0 + 1, lab = new Uint8Array(n), doubts = [];
  // the outline around the figure: ink that hangs together with the outside, not deeper than the outline is thick
  const edge = new Uint8Array(n), outside = (x, y) => x < 0 || y < 0 || x >= w || y >= h || !op[y * w + x];
  if (P.hasLines) {
    let ring = [];
    for (let i = 0; i < n; i++) if (op[i] && P.dark[i]) { const x = i % w, y = (i / w) | 0; if (outside(x - 1, y) || outside(x + 1, y) || outside(x, y - 1) || outside(x, y + 1) || outside(x - 1, y - 1) || outside(x + 1, y - 1) || outside(x - 1, y + 1) || outside(x + 1, y + 1)) { edge[i] = 1; ring.push(i); } }
    for (let k = 2; k <= 3; k++) {
      const next = new Set();
      let all = 0;
      for (const i of ring) for (const j of beside(P, i)) if (op[j] && !edge[j]) { all++; if (P.dark[j]) next.add(j); }
      if (!all || next.size < 0.6 * new Set(ring.flatMap(i => beside(P, i).filter(j => op[j] && !edge[j]))).size) break;
      for (const j of next) edge[j] = 1;
      ring = [...next];
    }
  }
  // the colour of the body: the one in the middle of all; its shades have its hue, or no hue if it has none
  const free = [];
  for (let i = 0; i < n; i++) if (op[i] && !edge[i]) free.push(i);
  if (!free.length) { for (let i = 0; i < n; i++) if (op[i]) lab[i] = L.body; return { P, lab, doubts, same: 0 }; }
  const mid = (middle(free.map(i => (key[i] >> 16) & 255)) << 16) | (middle(free.map(i => (key[i] >> 8) & 255)) << 8) | middle(free.map(i => key[i] & 255)), B = hsv(mid);
  const memo = new Map(), shade = k => {
    if (memo.has(k)) return memo.get(k);
    const c = hsv(k), far = Math.hypot(((k >> 16) & 255) - ((mid >> 16) & 255), ((k >> 8) & 255) - ((mid >> 8) & 255), (k & 255) - (mid & 255)), r = (c.l + 4) / (B.l + 4);
    const v = far < 34 || (r > 0.38 && r < 2 && (B.s < 0.2 ? c.s < 0.32 && r > 0.5 && c.l < B.l + Math.max(60, 0.8 * B.l) && (c.l < 238 || B.l > 190) : c.s > 0.35 * B.s && turnOf(c.h, B.h) < 42 && (c.l > 34 || B.l < 70)));
    memo.set(k, v);
    return v;
  };
  const part = new Int8Array(n).fill(-1);   // −1 outside and outline, 0 body colours, 1 something else
  const inky = P.hasLines && Math.hypot(((P.line >> 16) & 255) - ((mid >> 16) & 255), ((P.line >> 8) & 255) - ((mid >> 8) & 255), (P.line & 255) - (mid & 255)) > 30;
  for (const i of free) part[i] = shade(key[i]) && !(inky && P.dark[i]) ? 0 : 1;
  const open = i => around(P, i, 1).some(j => edge[j]) || [-1, 1, -w, w].some(d => i + d < 0 || i + d >= n || !op[i + d]);
  // a dark shade of the body at its edge is still the body
  for (const { v, px } of islands(P, part)) if (v === 1 && px.length > 0.035 * free.length) {
    const c = px.map(i => hsv(key[i])), same = c.filter(q => (B.s < 0.2 ? q.s < 0.3 : (q.s > 0.3 * B.s && turnOf(q.h, B.h) < 46) || q.l < 45) && q.l < B.l).length;
    if (same > 0.9 * px.length && px.filter(open).length > 0.35 * Math.sqrt(px.length)) for (const i of px) part[i] = 0;
  }
  // a closed spot inside, clearly darker or of another hue, is a thing although it is near the body's colour (a blue core in light blue)
  const tone = islands(P, Int32Array.from(part, (v, i) => (v === 0 ? key[i] & 0xffffff : -1)));
  if (tone.length < 60) for (const { v, px } of tone) {
    if (px.length < 0.008 * free.length || px.length > 0.13 * free.length || px.some(open)) continue;
    const on = new Set(px), next = px.flatMap(i => beside(P, i)).filter(j => !on.has(j) && part[j] === 0).map(j => key[j]), c = hsv(v);
    if (next.length < 0.7 * px.flatMap(i => beside(P, i)).filter(j => !on.has(j)).length) continue;
    const o = hsv(next.sort((a, b) => a - b)[next.length >> 1]);
    if (c.l < 0.8 * o.l || (Math.min(c.s, o.s) > 0.2 && turnOf(c.h, o.h) > 24)) for (const i of px) part[i] = 1;
  }
  // a speck of body colour in a thing belongs to the thing
  for (const px of areas(P, i => part[i] === 0)) if (px.length <= 0.14 * free.length) { const on = new Set(px), rim = [...new Set(px.flatMap(i => beside(P, i)))].filter(j => !on.has(j)); if (rim.filter(j => part[j] === 1).length >= (px.length > 0.01 * free.length ? 0.95 : 0.7) * rim.length) for (const i of px) part[i] = 1; }

  // what sticks out at the top: a thing on a neck, with everything of its colour
  const knob = new Uint8Array(n), neck = neckOf(P);
  if (neck >= 0) {
    for (let i = 0; i < (neck + 1) * w; i++) if (op[i]) knob[i] = 1;
    const below = new Map();
    for (let i = (neck + 1) * w; i < n; i++) if (op[i] && !edge[i]) below.set(key[i], (below.get(key[i]) || 0) + 1);
    for (const { px } of islands(P, Int32Array.from(key, (k, i) => (op[i] && !edge[i] ? k & 0xffffff : -1)))) if (px.some(i => knob[i]) || (px.length < 0.02 * free.length && spanOf(P, px).y0 <= neck + 2)) {
      const here = px.filter(i => !knob[i]).length;
      if (here && px.length - here + 3 >= here / 3 && px.length < 0.06 * free.length && here > 0.8 * below.get(key[px[0]])) for (const i of px) knob[i] = 1;
    }
  }
  for (const { px } of islands(P, part.map(v => (v === 1 ? 1 : -1)))) if (px.filter(i => knob[i]).length > 0.3 * px.length) for (const i of px) knob[i] = 1;
  const own = [];
  for (const i of free) if (part[i] === 0 && !knob[i]) own.push(i);
  const big = own.length ? Math.max(...islands(P, part.map((v, i) => (v === 0 && !knob[i] ? 0 : -1))).map(a => a.px.length)) : 0, rest = [];
  for (const a of islands(P, part.map((v, i) => (v === 0 && !knob[i] ? 0 : -1)))) if (a.px.length >= 0.05 * big) for (const i of a.px) rest.push([i % w + 0.5, ((i / w) | 0) + 0.5]);
  const hull = hullOf(rest), slack = P.hasLines ? 1 : 0, inBody = i => { const x = i % w + 0.5, y = ((i / w) | 0) + 0.5; return inHull(hull, x, y) || (slack && inHull(hull, x, y + 1.2)); };
  for (let i = 0; i < n; i++) if (op[i] && (!edge[i] || knob[i])) lab[i] = knob[i] ? L.top : L.body;   // (a stalk may be nothing but outline)

  // the things, one after the other
  const things = islands(P, part.map((v, i) => (v === 1 && !knob[i] ? 1 : -1))).map(({ px }) => {
    const c = px.map(i => hsv(key[i])), dim = c.filter((q, k) => (q.l < 0.5 * B.l && q.l < 90) || P.dark[px[k]] || q.l < 34).length / px.length, pale = c.filter(q => q.s < 0.25 && q.l > 1.15 * B.l).length / px.length;
    return { px, ...spanOf(P, px), dim, pale, out: px.filter(i => !inBody(i)).length / px.length, open: px.some(open) };
  });
  const low = P.y1 + 1, boxTop = rest.length ? Math.min(...rest.map(q => q[1])) - 0.5 : P.y0, tall = low - boxTop, share = t => t.n / free.length, at = t => (t.cy - boxTop) / tall, give = (t, id) => { t.id = id; for (const i of t.px) lab[i] = L[id]; };
  // a big area along the edge is a shade of the body that isn't near enough to its colour
  for (const t of things) if (share(t) > 0.06 && t.px.filter(open).length > 1.2 * Math.sqrt(t.n)) { t.id = "body"; for (const i of t.px) part[i] = 0; }
  for (const t of things) if (!t.id && t.open && t.cy < boxTop + 0.35 * tall && (t.out > 0.4 || t.y0 + slack < boxTop - 0.03 * H)) give(t, "top");
  // a knob next to a thing on top: stalk and flower
  const cap = new Set();
  for (let i = 0; i < n; i++) if (lab[i] === L.top) for (let d = -1; d <= 1; d++) cap.add(i % w + d);
  if (cap.size) for (const t of things) if (!t.id && t.open && t.cy < boxTop + 0.2 * tall && t.px.every(i => cap.has(i % w)) && t.px.some(i => around(P, i, 2).some(j => lab[j] === L.top))) give(t, "top");
  const speck = t => t.n <= Math.max(1, 0.0012 * free.length) && H > 24;
  for (const t of things) if (!t.id && speck(t)) t.id = "body";
  const left = () => things.filter(t => !t.id), alike = (a, b) => Math.min(a.n, b.n) / Math.max(a.n, b.n);
  // eyes: two at one height that look the same; else the highest dark thing
  let pair = null;
  for (const a of left()) for (const b of left()) if (a !== b && a.cx < b.cx && Math.abs(a.cy - b.cy) <= Math.max(1.3, 0.06 * tall) && alike(a, b) > 0.35 && at(a) > 0.15 && at(a) < 0.85 && b.cx - a.cx < 0.65 * W && (a.dim + b.dim > 0.15 ? Math.abs(a.dim - b.dim) < 0.45 : a.pale > 0.6 && b.pale > 0.6 && alike(a, b) > 0.6 && at(a) > 0.3) && share(a) < 0.12) {
    const v = alike(a, b) + 0.5 * Math.min(1, a.dim + b.dim) - at(a) - (Math.abs(a.x1 - a.x0 - b.x1 + b.x0) > 0.06 * W + 1 ? 0.4 : 0);
    if (!pair || v > pair.v) pair = { a, b, v };
  }
  if (pair) { give(pair.a, "eyes"); give(pair.b, "eyes"); }
  else { const t = left().filter(q => q.dim > 0.3 && at(q) > 0.15 && at(q) < 0.68 && share(q) < 0.14).sort((a, b) => a.cy - b.cy)[0]; if (t) { give(t, "eyes"); if (share(t) > 0.05) doubts.push({ px: t.px, text: "只找到一只眼睛，也可能是别的东西，看看对不对" }); } }
  const eyes = things.filter(t => t.id === "eyes"), ex = eyes.length ? eyes.reduce((s, t) => s + t.cx, 0) / eyes.length : null, ey = eyes.length ? Math.max(...eyes.map(t => t.y1)) : null;
  // the mouth: under the eyes, between them
  if (eyes.length) { const t = left().filter(q => q.cy > ey && q.cy - ey < 0.4 * tall && Math.abs(q.cx - ex) < 0.16 * W + 1 && q.pale < 0.6 && share(q) < 0.12 && q.x1 - q.x0 + 2 >= q.y1 - q.y0).sort((a, b) => a.cy - b.cy)[0]; if (t) { give(t, "mouth"); for (const q of left()) if (q.y0 >= t.y0 - 1 && q.y1 <= t.y1 + 1 && q.x0 >= t.x0 - 1 && q.x1 <= t.x1 + 1) give(q, "mouth"); } }
  // light on it: small, pale, in the upper half; the rest is inside it
  for (const t of left()) if (t.pale > 0.85 && share(t) < 0.07 && at(t) < 0.45) give(t, "shine");
  for (const t of left()) if (t.pale > 0.85 && share(t) < 0.012 && at(t) < 0.62 && things.some(q => q.id === "shine" && Math.hypot(q.cx - t.cx, q.cy - t.cy) < 0.25 * H)) give(t, "shine");
  for (const t of left()) { give(t, "core"); if (t.open || share(t) > 0.2) doubts.push({ px: t.px, text: "有一块颜色和身体不一样，先算「里面的东西」，看看对不对" }); }
  // how much of it (without what is on top) has the colour of the body
  const here = free.filter(i => lab[i] !== L.top), same = here.filter(i => part[i] === 0).length / Math.max(1, here.length);
  // outlines: to what they go around
  outlines(P, lab, Z, () => L.body, () => 0, L.body);
  // (the edge of the body next to a thing inside it stays with the body)
  for (let i = 0; i < n; i++) if (edge[i] && lab[i] !== L.top) lab[i] = L.body;
  return { P, lab, doubts, same };
}

function guessJoints(frame) {
  const real = realSize(frame);
  if (real.k > 1) { const J = guessJoints(real.frame); return times(J, v => v * real.k); }
  const M = found(frame);
  if (!M) return { base: null };
  const px = [];
  for (let i = 0; i < M.P.n; i++) if (M.lab[i] === L.body) px.push(i);
  const b = spanOf(M.P, px);
  return { base: { x: half((b.x0 + b.x1 + 1) / 2), y: M.P.y1 + 0.5 } };
}

function guessLabels(frame) {
  const real = realSize(frame);
  if (real.k > 1) { const l = guessLabels(real.frame); return Uint8Array.from({ length: frame.w * frame.h }, (_, i) => l[Math.floor(((i / frame.w) | 0) / real.k) * real.frame.w + Math.floor(i % frame.w / real.k)]); }
  const M = found(frame);
  return M ? M.lab.slice() : new Uint8Array(frame.w * frame.h);
}

/** the places the guess wasn't sure about, as long as they are still as it made them */
function checkCut(frame, labels) {
  const real = realSize(frame);
  if (real.k > 1) return checkCut(real.frame, shrunk(frame, labels, real.k, real.frame)).map(u => ({ ...u, px: blownUp(frame, u.px, real.k, real.frame) }));
  const M = found(frame);
  return M ? M.doubts.filter(u => u.px.every(i => labels[i] === M.lab[i])) : [];
}

// ─── rig ───────────────────────────────────────────────────────────────────────

function rigFromLabels(frame, labels, joints) {
  const P = look(frame), { w, n, H } = P;
  if (P.x1 < 0) return { rig: null, report: { match: 0, warnings: ["站立图是空的"] } };
  const lab = slime.cleanLabels(frame, labels, joints), masks = {}, pics = {}, joint = {}, warnings = [];
  for (const p of PARTS) { const m = new Uint8Array(n); let c = 0; for (let i = 0; i < n; i++) if (lab[i] === L[p.id]) { m[i] = 1; c++; } if (c) masks[p.id] = m; }
  const j = joints && joints.base, given = j && Number.isFinite(+j.x) && Number.isFinite(+j.y);
  joint.body = given ? { x: +j.x, y: +j.y } : guessJoints(frame).base;
  // things turn around their middle, what is on top around where it stands on the body
  for (const id of Object.keys(masks)) if (id !== "body") { const b = boxOf(P, masks[id]); joint[id] = { x: half((b.x0 + b.x1 + 1) / 2), y: id === "top" ? b.y1 + 0.5 : half((b.y0 + b.y1 + 1) / 2) }; }
  if (masks.body) {
    // the body goes on behind everything inside it, and a bit under what is on top
    const pts = [];
    for (let i = 0; i < n; i++) if (masks.body[i]) { const x = i % w, y = (i / w) | 0; pts.push([x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]); }
    const hull = hullOf(pts), add = new Uint8Array(n);
    for (let i = 0; i < n; i++) if (lab[i] && !masks.body[i] && (lab[i] !== L.top || inHull(hull, i % w + 0.5, ((i / w) | 0) + 0.5))) add[i] = 1;
    pics.body = pictureOf(P, masks.body, add, { flow: [1, 0], share: 0.03, line: P.hasLines ? P.line : null });
  } else warnings.push("没有给身体留像素：别的部件没有地方挂");
  for (const id of Object.keys(masks)) if (id !== "body") pics[id] = pictureOf(P, masks[id], new Uint8Array(n));
  const order = PARTS.filter(p => pics[p.id]).map(p => p.id);
  if (!pics.body) { pics.body = null; order.unshift("body"); }
  const { parts } = assemble(P, { order, pics, joint, root: "body", parentOf: id => (id === "body" ? null : "body"), zOf: id => PARTS[L[id] - 1].z });
  const rig = { version: 1, view: "right", height: H, parts, weaponZ: 8.5, grip: null, body: "slime" }, unsure = checkCut(frame, lab);
  for (const u of unsure) warnings.push(u.text);
  return { rig, report: { match: restMatch(P, rig), warnings, unsure } };
}

// ─── the four actions ──────────────────────────────────────────────────────────

/**
 * What the templates know about a rig: the size of its body and the things on it. They write down for every frame: q = how high the body is
 * (1 = as it stands; the width follows so that the volume stays, `keep` = how much of it is still there), lean = its top forward, x, up.
 */
function bodyOf(rig) {
  const { byId, has } = T.chain(rig), p = byId.get("body");
  if (!p || !has("body")) return null;
  const pv = T.pivotOf(p), things = rig.parts.filter(q => q.id !== "body" && has(q.id)).map(q => ({ id: q.id, p: q, above: pv.y - T.atOf(q).y, aside: T.atOf(q).x - pv.x }));
  // how many pixels of its edge lie on the outline as it stands (a thing at the edge may)
  const rest = T.placements(rig, {}).map, b = rest.get("body"), e = b.spr.w ? T.edgeOf(b.spr.rgba, b.spr.w, b.spr.h) : null;
  for (const t of things) {
    const m = rest.get(t.id);
    t.touches = 0;
    t.gap = t.id === "eyes" ? gapOf(t.p) : 0;
    if (t.id === "top") { t.sunk = roofAt(b, m) === null ? 0 : m.y + m.spr.h - roofAt(b, m); continue; }
    if (e) for (const [X, Y] of rimOf(m)) { const x = X - b.x, y = Y - b.y; if (x < 0 || y < 0 || x >= b.spr.w || y >= b.spr.h || e.d[y * b.spr.w + x] <= e.wide) t.touches++; }
  }
  return { p, W: p.w, H: p.h, line: e ? e.wide : 0, things, ground: T.boxOf([...rest.values()]).y1 - 1 };
}
/** the pixels at the edge of a placed part */
function rimOf({ spr: { rgba, w, h }, x: X, y: Y }) {
  const on = (x, y) => x >= 0 && y >= 0 && x < w && y < h && rgba[(y * w + x) * 4 + 3] >= 128, out = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (on(x, y) && !(on(x - 1, y) && on(x + 1, y) && on(x, y - 1) && on(x, y + 1))) out.push([X + x, Y + y]);
  return out;
}
/** how many empty columns there are between the pieces of a part */
function gapOf({ rgba, w, h }) {
  let n = 0;
  for (let x = 0; x < w; x++) { let any = false; for (let y = 0; y < h && !any; y++) any = rgba[(y * w + x) * 4 + 3] >= 128; if (!any) n++; }
  return n;
}
/** the row of the body's surface under a thing on top: the highest one below the middle half of it; null = there is no body under it */
function roofAt(b, m) {
  let top = Infinity;
  for (let x = m.x + Math.floor(m.spr.w / 4); x < m.x + Math.ceil(0.75 * m.spr.w); x++) for (let y = 0; x >= b.x && x < b.x + b.spr.w && y < b.spr.h; y++) if (b.spr.rgba[(y * b.spr.w + x - b.x) * 4 + 3] >= 128) { top = Math.min(top, b.y + y); break; }
  return top < Infinity ? top : null;
}
/** the body's size for q: whole pixels, the width in steps of two so that it doesn't shake sideways */
function sizeFor(B, { q, lean = 0, keep = 1, round = 0 }) {
  const least = Math.min(B.H, 4), h = Math.max(least, Math.round(B.H * q)) - B.H, w = 2 * Math.round((B.W * B.H * keep / (B.H + h) - B.W) / 2);
  return { w, h, lean: Math.round(lean), round: Math.round(round * (B.H + h)) };
}
const trim = o => { const q = Object.entries(o).filter(([, v]) => v); return q.length ? Object.fromEntries(q) : null; };
const trimAll = o => { const q = Object.entries(o).map(([k, v]) => [k, trim(v)]).filter(([, v]) => v); return q.length ? Object.fromEntries(q) : null; };

/**
 * K: [{ q, x, up, lean, keep, round, shut, flat }] (x, up, lean in pixels; shut: eyes and mouth closed, or gone; flat: what is inside gets flatter too) → poses. The things inside go where the body takes them and a bit late: the face hardly,
 * a core more, what is on top is thrown up when the body drops away under it. loop: the frame before the first one is the last.
 */
function posesOf(rig, B, K, loop) {
  const s = K.map(k => sizeFor(B, k)), high = i => (B.H + s[i].h) / B.H;
  return K.map((k, i) => {
    const before = i ? i - 1 : loop ? K.length - 1 : 0, shift = {}, size = { body: s[i] };
    for (const t of B.things) {
      const late = t.id === "core" ? 0.5 : t.id === "shine" ? 0 : t.id === "top" ? 0.6 : 0.34;
      // how far the place it belongs to rose (+) or sank (−) since the last frame, the hop counted less
      const rose = t.above * (high(i) - high(before)) + 0.35 * ((k.up || 0) - (K[before].up || 0)), drift = (k.x - K[before].x) + (s[i].lean - s[before].lean) * t.above / B.H;
      let y = Math.round(late * rose), x = -Math.round(0.5 * late * drift);
      if (t.id === "top") { y = Math.min(0, Math.max(-Math.ceil(0.08 * B.H), y)); x = 0; }
      shift[t.id] = { x, y };
      // the eyes go apart and together with the body (they themselves stay as they are)
      if (t.gap > 1) size[t.id] = { w: clamp(2 * Math.round(0.4 * t.gap * (s[i].w / B.W)), 1 - t.gap, t.gap) };
      // (in a puddle of a few pixels there is no room for a face any more: it has sunk)
      if (k.shut && (t.id === "eyes" || t.id === "mouth")) size[t.id] = B.H + s[i].h - 2 * B.line < 5 ? { shut: 2 } : { ...size[t.id], shut: 1 };
      else if (k.flat) { const f = Math.max(0.25, Math.min(1, high(i) * 1.15)); if (t.id !== "top") size[t.id] = { ...size[t.id], h: Math.max(1, Math.round(t.p.h * f)) - t.p.h }; }
    }
    const pose = { x: Math.round(k.x), y: -Math.round(k.up || 0), rot: {} }, sh = trimAll(shift), sz = trimAll(size);
    if (sh) pose.shift = sh;
    if (sz) pose.size = sz;
    return inside(rig, B, pose);
  });
}

/** the things stay in the body: one that would lie on its outline or stick out is moved back, as little as that takes (what is on top may stick out) */
function inside(rig, B, pose) {
  const { map } = T.placements(rig, pose), b = map.get("body");
  if (!b || !b.spr.w) return pose;
  // (a turned body is another picture than the one that was drawn in another size)
  const { rgba, w, h } = b.spr, edge = b.form && !b.angle && b.form.w === w && b.form.h === h ? b.form.edge : T.edgeOf(rgba, w, h), here = (X, Y) => { const x = X - b.x, y = Y - b.y; return x >= 0 && y >= 0 && x < w && y < h && rgba[(y * w + x) * 4 + 3] >= 128; }, deep = (X, Y) => here(X, Y) && edge.d[(Y - b.y) * w + X - b.x] > edge.wide;
  const moved = (id, x, y) => {
    if (!x && !y) return;
    const { [id]: s = {}, ...o } = pose.shift || {}, { shift: _, ...p } = pose, v = { x: (s.x || 0) + x, y: (s.y || 0) + y };
    if (v.x || v.y) o[id] = v;
    pose = Object.keys(o).length ? { ...p, shift: o } : p;
  };
  for (const t of B.things) {
    const m = map.get(t.id);
    if (!m || !m.spr.w) continue;
    // what is on top sits as deep in the body as it is drawn, thrown up by what the pose says
    if (t.id === "top") { const roof = roofAt(b, m), thrown = (pose.shift && pose.shift.top && pose.shift.top.y) || 0; if (roof !== null) moved("top", 0, roof + Math.min(t.sunk, Math.max(1, b.spr.h - 1)) + thrown - m.y - m.spr.h); continue; }
    const px = rimOf(m);
    const was = t.touches, off = (dx, dy, most) => { let s = 0; for (const [x, y] of px) { if (!deep(x + dx, y + dy)) s += here(x + dx, y + dy) ? 1 : px.length; if (s > most) break; } return s; };
    let best = { dx: 0, dy: 0, v: 4 * Math.max(0, off(0, 0, Infinity) - was) };
    // (the nearest places first: as soon as going on costs more than the best one, that's it)
    for (let far = 1; far <= 0.4 * B.H + 4 && far < best.v; far++) for (let k = -far; k <= far; k++) for (const dx of k === far || k === -far ? [0] : [far - Math.abs(k), Math.abs(k) - far]) { const v = 4 * Math.max(0, off(dx, k, was + best.v / 4) - was) + far; if (v < best.v) best = { dx, dy: k, v }; }
    moved(t.id, best.dx, best.dy);
  }
  // nothing below the ground, however he painted it
  for (const m of T.placements(rig, pose).list) if (m.id !== "body" && m.spr.w) moved(m.id, 0, Math.min(0, B.ground - (m.y + m.spr.h - 1)));
  return pose;
}

const still = () => ({ x: 0, y: 0, rot: {} });
const TEMPLATES = {
  /** breathes: down and wide, up and narrow */
  idle(rig, B) {
    const a = Math.max(1, Math.round(0.055 * B.H));
    return { fps: 7, loop: true, frames: posesOf(rig, B, Array.from({ length: 8 }, (_, i) => ({ q: 1 - Math.round(a * Math.sin(Math.PI * i / 4)) / B.H, x: 0 })), false) };
  },
  /**
   * hops: standing, crouching, stretched at take-off, three frames in the air, landing flat, springing back. On the ground it goes back by d every
   * frame and in the air forward by as much: in a game that moves it on evenly by d it stays where it is while it touches the ground.
   */
  walk(rig, B) {
    const d = Math.max(1, Math.round(0.07 * B.W)), J = Math.max(3, 0.4 * B.H), l = 0.1 * B.H;
    const K = [{ q: 1, x: 0 }, { q: 0.76, x: -1, lean: -0.4 }, { q: 1.2, x: -2, lean: 1.2, round: 0.1 }, { q: 1.14, x: -1, up: 0.62, lean: 0.8, round: 0.32 }, { q: 1, x: 0, up: 1, round: 0.36 }, { q: 1.1, x: 1, up: 0.55, lean: -0.6, round: 0.3 }, { q: 0.72, x: 2, lean: 0.5 }, { q: 1.08, x: 1, lean: -0.3 }];
    return { fps: 11, loop: true, frames: posesOf(rig, B, K.map(k => ({ ...k, x: k.x * d, up: (k.up || 0) * J, lean: (k.lean || 0) * l })), true) };
  },
  /** gathers itself, lunges forward along the ground, hits (frame 7), stays a moment, slides back */
  swing(rig, B) {
    const w = B.W, l = B.H, K = [
      { q: 1, x: 0 }, { q: 0.86, x: -0.05, lean: -0.08 }, { q: 0.7, x: -0.11, lean: -0.16 }, { q: 0.68, x: -0.13, lean: -0.18 },
      { q: 1.06, x: 0.1, lean: 0.3 }, { q: 0.84, x: 0.42, lean: 0.26 }, { q: 0.9, x: 0.58, lean: 0.34 }, { q: 1.04, x: 0.56, lean: 0.14 },
      { q: 0.9, x: 0.4, lean: -0.06 }, { q: 1.06, x: 0.16, lean: -0.08 }, { q: 0.97, x: 0.03, lean: 0 }
    ];
    return { fps: 14, loop: false, frames: posesOf(rig, B, K.map(k => ({ ...k, x: k.x * w, lean: (k.lean || 0) * l })), false) };
  },
  /** struck, rears up once more, then it can't hold itself together: sinks into a puddle */
  death(rig, B) {
    const w = B.W, l = B.H, K = [
      { q: 0.84, x: -0.05, lean: -0.14 }, { q: 1.12, x: -0.07, lean: -0.1 }, { q: 0.9, x: -0.07, lean: 0.06 }, { q: 0.66, x: -0.07, keep: 0.94, shut: 1 }, { q: 0.47, x: -0.07, keep: 0.78, flat: 1, shut: 1 },
      { q: 0.33, x: -0.07, keep: 0.58, flat: 1, shut: 1 }, { q: 0.25, x: -0.07, keep: 0.45, flat: 1, shut: 1 }, { q: 0.2, x: -0.07, keep: 0.37, flat: 1, shut: 1 }, { q: 0.2, x: -0.07, keep: 0.38, flat: 1, shut: 1 }
    ];
    return { fps: 10, loop: false, frames: posesOf(rig, B, K.map(k => ({ ...k, x: k.x * w, lean: (k.lean || 0) * l })), false) };
  }
};
function animationFor(rig, id) {
  if (!Object.hasOwn(TEMPLATES, id)) return null;
  const B = bodyOf(rig);
  return B ? { id, ...TEMPLATES[id](rig, B) } : { id, fps: 8, loop: id === "walk" || id === "idle", frames: [still()] };
}

// ─── does a picture look like one? ─────────────────────────────────────────────

/**
 * One round lump without a neck, arms or legs, about as wide as high or wider, nearly all of it one colour. Every one of these has to be there
 * (the score is the worst of them): a stout figure in a round coat has some of them, and people must never be taken for a slime.
 */
function looksLike(P) {
  const { w, op } = P, neck = neckOf(P), y0 = neck < 0 ? P.y0 : neck + 1, H = P.y1 - y0 + 1, rows = [], pts = [], part = (v, a, b) => clamp((v - a) / (b - a), 0, 1);
  if (H < 6) return { score: 0, why: "" };
  let area = 0;
  for (let y = y0; y <= P.y1; y++) {
    let a = w, e = -1, n = 0;
    for (let x = 0; x < w; x++) if (op[y * w + x]) { a = Math.min(a, x); e = x; n++; }
    rows.push({ a, e, n, wide: e - a + 1 }); area += e < a ? 0 : e - a + 1;
    if (e >= a) pts.push([a, y], [e + 1, y], [a, y + 1], [e + 1, y + 1]);
  }
  const hull = hullOf(pts), W = Math.max(...rows.map(r => r.wide)), full = hull.reduce((s, p, i) => s + p[0] * hull[(i + 1) % hull.length][1] - p[1] * hull[(i + 1) % hull.length][0], 0) / 2;
  // going down it gets wider and wider (until it curves in again at the ground)
  let most = 0, back = 0;
  for (const r of rows.slice(0, Math.ceil(0.62 * H))) { most = Math.max(most, r.wide); back = Math.max(back, (most - r.wide) / W); }
  // (what stands on it is small: a head and shoulders aren't a crown)
  let cap = 0;
  for (let i = 0; i < y0 * w; i++) cap += op[i];
  const gaps = rows.slice(0, Math.ceil(0.8 * H)).filter(r => r.n < 0.6 * r.wide).length / H, M = see(P), one = M.same;
  // little is drawn on it: how often the colour jumps between neighbours, the outline left out (clothes, belts and a face are far more)
  const { key } = P, deep = new Uint8Array(w * P.h), rim = Math.max(1, Math.round(P.H / 30)) + 1;
  let jumps = 0, n = 0;
  for (let y = P.y0; y <= P.y1; y++) for (let x = P.x0; x <= P.x1; x++) if (op[y * w + x]) { n++; let ok = 1; for (let d = -rim; d <= rim && ok; d++) { const r = rim - Math.abs(d); for (let e = -r; e <= r; e++) if (x + e < 0 || x + e >= w || y + d < 0 || y + d >= P.h || !op[(y + d) * w + x + e]) { ok = 0; break; } } deep[y * w + x] = ok; }
  for (let i = 0; i < w * P.h; i++) if (deep[i]) for (const j of [i + 1, i + w]) if (deep[j]) { const a = key[i], b = key[j]; if (Math.hypot(((a >> 16) & 255) - ((b >> 16) & 255), ((a >> 8) & 255) - ((b >> 8) & 255), (a & 255) - (b & 255)) > 45) jumps++; }
  const v = {
    plain: part(-jumps / Math.sqrt(n), -9.5, -7.5), lump: part(Math.abs(area / full), 0.74, 0.88), wide: part(W / H, 0.72, 0.92), neck: part(-back, -0.14, -0.04), gaps: part(-gaps, -0.12, -0.02), colour: part(one, 0.62, 0.8),
    cap: part(-cap / (cap + area), -0.2, -0.13), foot: part(Math.max(...rows.slice(Math.floor(0.6 * H)).map(r => r.wide)) / W, 0.7, 0.9)
  };
  return { score: Math.min(...Object.values(v)), why: "整个是圆圆的一团，没有脖子和手脚，差不多只有一种颜色", v };
}

export const slime = kind({
  id: "slime", name: "一团的", about: "史莱姆、果冻这类没有手脚的", pieces: "身体、眼睛、嘴、里面的东西、高光、头上的东西",
  root: "body", parts: PARTS, joints: JOINTS, hands: false,
  templates: [["walk", "跳着走"], ["idle", "待机（一鼓一鼓）"], ["swing", "扑过去"], ["death", "化成一滩"]],
  fields: { body: ["size"], core: ["size"], eyes: ["size", "shut"], mouth: ["size", "shut"], shine: ["size"], top: ["size"] }, drag: { body: "size" },
  version: 1, templateVersion: 1,
  guessJoints, guessLabels, rigFromLabels, checkCut, animationFor, looksLike,
  inAir: (id, i) => id === "walk" && i >= 3 && i <= 5
});
