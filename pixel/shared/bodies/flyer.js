/**
 * 会飞的: bats, birds, wasps, butterflies, flying eyes (wings beat), and ghosts, jellyfish (no wings: the body sways, what hangs from it trails).
 * What a kind of body has to give: docs/体型-接口约定.md.
 *
 * The cut: a small net (seer.js, flyer-weights.js) that learned from the made-up ones of test/bodies/flyer-figures.mjs says for every pixel how likely
 * each part is and where the joints are; then the pixels of one piece between outlines agree on one part, as with people (slice.js). Without the net
 * (file missing) plain geometry guesses, which is a good deal worse (plain).
 *
 * In the air: 待机 hovers, 移动 flies, 攻击 swoops. A game puts the picture where the figure's lowest pixel as it was drawn is the ground line; these actions
 * keep to that height (the standing picture is frame 1 of 待机) and only go up from it, so nothing jumps between two actions. How high above the
 * floor it really flies is for the game to say. One that is drawn standing on its feet with folded wings stays standing in 待机 and opens them in 移动.
 */
import { clamp, half, pt, look, beside, around, islands, spanOf, settle, outlines, tidy, realSize, times, shrunk, blownUp, hullOf, inHull, boxOf, darker, pictureOf, turnedCopy, assemble, restMatch } from "../cut.js";
import { poseTools as T } from "../rig.js";
import { seerOf } from "../seer.js";
import { kind } from "./kind.js";

// (labels are stored as numbers: new parts only at the end)
const PARTS = [
  { id: "body", name: "身体", color: "#2f9e44", parent: null, z: 5 },
  { id: "head", name: "头", color: "#ffd43b", parent: "body", z: 6 },
  { id: "wing_front", name: "近侧翅膀", color: "#1c7ed6", parent: "body", z: 8 },
  { id: "wing_front_tip", name: "近侧翅尖", color: "#74c0fc", parent: "wing_front", z: 7.8 },
  { id: "wing_back", name: "远侧翅膀", color: "#9c36b5", parent: "body", z: 1 },
  { id: "wing_back_tip", name: "远侧翅尖", color: "#e599f7", parent: "wing_back", z: 0.8 },
  { id: "tail", name: "尾巴", color: "#f76707", parent: "body", z: 4 },
  { id: "legs", name: "腿 / 爪子", color: "#e0524a", parent: "body", z: 3 },
  { id: "trail", name: "下摆 / 触手", color: "#12b886", parent: "body", z: 4.5 },
  { id: "trail_tip", name: "下摆的末端", color: "#96f2d7", parent: "trail", z: 4.4 },
  { id: "eyes", name: "眼睛", color: "#f783ac", parent: "head", z: 7 }
];
const JOINTS = [
  { id: "body", name: "身体中间", part: "body", at: "身体中间" },
  { id: "neck", name: "脖子", part: "head", at: "脖子" },
  { id: "wing_front", name: "近侧翅根", part: "wing_front", at: "翅根" },
  { id: "wing_front_tip", name: "近侧翅膀折的地方", part: "wing_front_tip", at: "翅膀折的地方" },
  { id: "wing_back", name: "远侧翅根", part: "wing_back", at: "翅根" },
  { id: "wing_back_tip", name: "远侧翅膀折的地方", part: "wing_back_tip", at: "翅膀折的地方" },
  { id: "tail", name: "尾巴根", part: "tail", at: "尾巴根" },
  { id: "legs", name: "腿根", part: "legs", at: "腿根" },
  { id: "trail", name: "下摆 / 触手的根", part: "trail", at: "从哪里开始飘" },
  { id: "trail_tip", name: "下摆中间", part: "trail_tip", at: "中间" }
];
const N = PARTS.length, L = Object.fromEntries(PARTS.map((p, i) => [p.id, i + 1])), Z = [-1, ...PARTS.map(p => p.z)], NAME = Object.fromEntries(PARTS.map(p => [p.id, p.name]));
const net = seerOf({ type: "flyer", parts: PARTS.map(p => p.id), joints: ["body", "neck", "wing_front", "wing_front_tip", "wing_back", "wing_back_tip", "tail", "legs", "trail"], fit: "all", file: new URL("./flyer-weights.js", import.meta.url).href });
let broken = false, loading = null;
const ready = file => (loading ||= net.wake(file).catch(err => { broken = true; console.error("会飞的：自动分部件的数据没加载上：", err?.message || err); }));

// ─── what is where ─────────────────────────────────────────────────────────────

/** what the net tells apart; the halves of a wing and of a tail of cloth are cut afterwards */
const GROUPS = [["body"], ["head"], ["wing_front", "wing_front_tip"], ["wing_back", "wing_back_tip"], ["tail"], ["legs"], ["trail", "trail_tip"], ["eyes"]], G = Object.fromEntries(GROUPS.map((g, i) => [g[0], i]));
const CHANNELS = GROUPS.map(g => g.map(id => L[id] - 1)), FIRST = GROUPS.map(g => L[g[0]]), GROUP = [-1, ...PARTS.map(p => GROUPS.findIndex(g => g.includes(p.id)))];

/** which group every pixel belongs to; outlines (−1) come later */
function grouped(P, like) {
  const { n } = P, of = new Int8Array(n).fill(-1), off = new Set(), choose = i => { let b = 0, bv = -1; for (let g = 0; g < GROUPS.length; g++) if (!off.has(g)) { const v = like(i, g); if (v > bv) { bv = v; b = g; } } return b; };
  const inked = i => P.hasLines && P.dark[i], all = P.op.reduce((s, v) => s + v, 0);
  // (a leg or a feeler may be nothing but ink: what isn't the outline of something counts like colour)
  const free = i => P.op[i] && (!inked(i) || !around(P, i, 1).some(j => P.op[j] && !inked(j)));
  for (let i = 0; i < n; i++) if (free(i)) of[i] = choose(i);
  const size = new Array(GROUPS.length).fill(0);
  for (let i = 0; i < n; i++) if (of[i] >= 0) size[of[i]]++;
  GROUPS.forEach((_, g) => { if (g && size[g] && g !== G.eyes && size[g] < Math.max(3, 0.004 * all)) off.add(g); });
  if (!size[0] && size[G.head]) { for (let i = 0; i < n; i++) if (of[i] === G.head) of[i] = 0; } else if (off.size) for (let i = 0; i < n; i++) if (of[i] >= 0 && off.has(of[i])) of[i] = choose(i);
  // small areas away from the rest of their part go to what they touch
  for (let round = 0; round < 3; round++) {
    const wide = of.slice();
    for (let i = 0; i < n; i++) if (P.op[i] && of[i] < 0) { let b = -1, bv = -1; for (const j of around(P, i, 1)) if (of[j] >= 0) { const v = like(i, of[j]); if (v > bv) { bv = v; b = of[j]; } } wide[i] = b; }
    const list = islands(P, wide), most = new Map();
    for (const a of list) most.set(a.v, Math.max(most.get(a.v) || 0, a.px.length));
    let moved = false;
    for (const a of list) {
      const px = a.px.filter(i => of[i] >= 0), many = a.v === G.legs || a.v === G.trail || a.v === G.eyes;
      if (!px.length || a.px.length === most.get(a.v) || a.px.length > (many ? 0.12 : 0.3) * most.get(a.v)) continue;
      const near = new Map();
      for (const i of a.px) for (const j of around(P, i, 1)) if (wide[j] >= 0 && wide[j] !== a.v) near.set(wide[j], (near.get(wide[j]) || 0) + 1);
      if (!near.size) continue;
      const mean = g => px.reduce((s, i) => s + like(i, g), 0) / px.length, to = [...near].map(([g, c]) => [g, mean(g) + 0.3 * c / a.px.length]).sort((x, y) => y[1] - x[1])[0][0];
      if (many && mean(a.v) > 0.6) continue;
      for (const i of px) of[i] = to;
      moved = true;
    }
    if (!moved) break;
  }
  return of;
}

const known = new WeakMap();
/** everything found in a picture (kept, the page asks again and again): { P, like, lab (halves not cut), J } or null */
function found(frame) {
  let m = known.get(frame.rgba);
  if (!m || m.w !== frame.w || m.h !== frame.h || m.net !== net.awake()) { const P = look(frame); m = { w: frame.w, h: frame.h, net: net.awake(), m: P.x1 < 0 ? null : see(P) }; known.set(frame.rgba, m); }
  return m.m;
}

function see(P) {
  const { n, w } = P;
  let like, seen = null, of;
  if (net.awake()) {
    const s = net.lookAt(P), q = settle(P, s.p, N);
    like = (i, g) => { let v = 0; for (const c of CHANNELS[g]) v += q[i * N + c]; return v; };
    seen = s.joints; of = grouped(P, like);
  } else { of = plain(P); like = (i, g) => (of[i] === g ? 0.7 : 0.04); }
  const lab = new Uint8Array(n), z = Z.slice();
  for (let i = 0; i < n; i++) if (of[i] >= 0) lab[i] = FIRST[of[i]];
  outlines(P, lab, z, () => L.body, (i, l) => 1 - like(i, GROUP[l]), L.body);
  // (on a black bird everything around the eye is ink: only what looks like eye belongs to it)
  if (seen) for (let i = 0; i < n; i++) if (lab[i] === L.eyes && of[i] < 0 && like(i, G.eyes) < 0.3) lab[i] = like(i, G.head) > like(i, G.body) ? L.head : L.body;
  tidy(P, lab, Math.max(2, Math.round(0.0006 * n)));
  // (eyes are small and alone)
  if (seen) for (const { v, px } of islands(P, Int8Array.from(of, v => (v === G.eyes ? 1 : -1)))) if (v === 1 && px.every(i => !lab[i] || lab[i] !== L.eyes)) for (const i of px) lab[i] = L.eyes;
  // everything has a body, if only the bit of it between big wings
  if (!lab.includes(L.body)) { const all = []; for (let i = 0; i < n; i++) if (lab[i]) all.push(i); const c = seen ? seen.body : spanOf(P, all), at = seen ? c : { x: c.cx, y: c.cy }, d = i => Math.hypot(i % w + 0.5 - at.x, ((i / w) | 0) + 0.5 - at.y); for (const i of all.sort((a, b) => d(a) - d(b)).slice(0, Math.max(1, Math.round(0.04 * all.length)))) lab[i] = L.body; }
  return { P, like, lab, J: jointsOf(P, lab, seen) };
}

// ── joints ──

const pixels = (lab, ...ids) => { const s = new Set(ids.map(id => L[id])), out = []; for (let i = 0; i < lab.length; i++) if (s.has(lab[i])) out.push(i); return out; };
/** the middle of where some pixels touch others (on(label)), null = nowhere */
function touching(P, lab, px, on) {
  let x = 0, y = 0, c = 0;
  for (let r = 1; r <= 2 && !c; r++) for (const i of px) for (const j of around(P, i, r)) if (lab[j] && on(lab[j])) { x += (i % P.w + j % P.w) / 2 + 0.5; y += (((i / P.w) | 0) + ((j / P.w) | 0)) / 2 + 0.5; c++; }
  return c ? { x: x / c, y: y / c } : null;
}
/** a point brought to the nearest of some pixels if it is further than `far` from all of them */
function onto(P, px, p, far = 1) {
  let best = null, bv = Infinity;
  for (const i of px) { const d = Math.hypot(i % P.w + 0.5 - p.x, ((i / P.w) | 0) + 0.5 - p.y); if (d < bv) { bv = d; best = i; } }
  return best === null || bv <= far ? p : { x: best % P.w + 0.5, y: ((best / P.w) | 0) + 0.5 };
}
/** the far end of something that starts at a, and how long it is: the middle of its furthest pixels */
function endOf(P, px, a) {
  const d = px.map(i => ({ x: i % P.w + 0.5, y: ((i / P.w) | 0) + 0.5 })).map(q => ({ ...q, d: Math.hypot(q.x - a.x, q.y - a.y) })).sort((p, q) => q.d - p.d), m = d.slice(0, Math.max(1, Math.ceil(0.1 * d.length)));
  const x = m.reduce((s, q) => s + q.x, 0) / m.length, y = m.reduce((s, q) => s + q.y, 0) / m.length;
  return { x, y, len: Math.hypot(x - a.x, y - a.y) };
}
/** from this length on (pixels) a wing or a tail of cloth has two halves */
const LONG = 13;

function jointsOf(P, lab, seen) {
  const J = Object.fromEntries(JOINTS.map(j => [j.id, null])), put = p => pt(clamp(p.x, 0, P.w - 1), clamp(p.y, 0, P.h - 1)), body = pixels(lab, "body"), b = spanOf(P, body.length ? body : pixels(lab, "head"));
  J.body = put(b.n ? { x: b.cx, y: b.cy } : { x: P.w / 2, y: P.h / 2 });
  const root = l => l === L.body || l === L.head || l === L.eyes, trunk = pixels(lab, "body", "head", "wing_front");
  for (const [id, part] of [["neck", "head"], ["tail", "tail"], ["legs", "legs"], ["trail", "trail"], ["wing_front", "wing_front"], ["wing_back", "wing_back"]]) {
    const px = pixels(lab, part);
    if (!px.length) continue;
    const c = touching(P, lab, px, part === "head" ? l => l === L.body : root), s = seen?.[id];
    // (a folded wing touches the body all around: where it starts only the net can say)
    let p = !s ? (part === "wing_front" ? shoulder(P, px, c) : c) : part === "wing_front" ? onto(P, px, s, 2) : c && part !== "wing_back" ? { x: 0.5 * (s.x + c.x), y: 0.5 * (s.y + c.y) } : onto(P, [...px, ...trunk], s, 1);
    p ||= { x: spanOf(P, px).cx, y: spanOf(P, px).y0 + 0.5 };
    if (part === "trail" && c) p = c;
    J[id] = put(p);
  }
  // a wing that can't be seen is behind the near one
  if (J.wing_front && !J.wing_back) J.wing_back = { ...J.wing_front };
  for (const id of ["wing_front", "wing_back", "trail"]) {
    const px = pixels(lab, id), a = J[id], tip = `${id}_tip`;
    if (!a) continue;
    if (!px.length) { J[tip] = J.wing_front_tip && { ...J.wing_front_tip }; continue; }
    const e = endOf(P, px, a), s = id === "trail" ? null : seen?.[tip];
    if (e.len < LONG) continue;
    // where it bends: where the net sees it, as long as that is somewhere in the middle
    let k = s ? clamp(((s.x - a.x) * (e.x - a.x) + (s.y - a.y) * (e.y - a.y)) / (e.len * e.len), 0.34, 0.6) : 0.5;
    J[tip] = put(middleAt(P, px, a, e, k));
  }
  return J;
}
/** the near shoulder without a net: the front end of where it touches the body */
const shoulder = (P, px, c) => { const s = spanOf(P, px); return c && Math.abs(c.x - s.cx) + Math.abs(c.y - s.cy) > 0.25 * (s.x1 - s.x0 + s.y1 - s.y0) ? c : { x: s.x1 - 0.15 * (s.x1 - s.x0), y: s.y0 + 0.35 * (s.y1 - s.y0) }; };
/** the middle of a thing across its length, k of the way from a to its end e */
function middleAt(P, px, a, e, k) {
  const ux = (e.x - a.x) / e.len, uy = (e.y - a.y) / e.len, o = [];
  for (const i of px) { const x = i % P.w + 0.5 - a.x, y = ((i / P.w) | 0) + 0.5 - a.y; if (Math.abs(x * ux + y * uy - k * e.len) < 1) o.push(y * ux - x * uy); }
  const m = o.length ? (Math.min(...o) + Math.max(...o)) / 2 : 0;
  return { x: a.x + ux * k * e.len - uy * m, y: a.y + uy * k * e.len + ux * m };
}
/**
 * the direction in which a wing is cut across at its bend: straight up, down, left or right when it nearly points there (then bending it leaves clean rows),
 * and always for cloth and tentacles: they sway row by row, strands that are cut in different rows would come apart
 */
function across(a, e, cloth) {
  const l = Math.hypot(e.x - a.x, e.y - a.y) || 1, x = (e.x - a.x) / l, y = (e.y - a.y) / l;
  if (cloth) return Math.abs(y) >= 0.6 ? { x: 0, y: Math.sign(y) } : { x: Math.sign(x), y: 0 };
  return Math.abs(y) > 0.8 ? { x: 0, y: Math.sign(y) } : Math.abs(x) > 0.8 ? { x: Math.sign(x), y: 0 } : { x, y };
}
/** wings and tails of cloth cut into halves at the joints */
function halves(P, lab, J) {
  const out = lab.slice();
  for (const id of ["wing_front", "wing_back", "trail"]) {
    const a = J[id], b = J[`${id}_tip`], px = pixels(lab, id);
    if (!a || !b || !px.length) continue;
    const d = across(a, endOf(P, px, a), id === "trail");
    for (const i of px) if ((i % P.w + 0.5 - b.x) * d.x + (((i / P.w) | 0) + 0.5 - b.y) * d.y > 0) out[i] = L[`${id}_tip`];
  }
  return out;
}

// ── without the net ──

/** what sticks out of the biggest lump, named after where it is. Only for when the numbers of the net are missing */
function plain(P) {
  const { w, h, n, op, x0, x1, y0, y1 } = P, H = y1 - y0 + 1, W = x1 - x0 + 1, d = new Float32Array(n), of = new Int8Array(n).fill(-1), at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : d[y * w + x]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (op[y * w + x]) d[y * w + x] = Math.min(at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + 1.4, at(x + 1, y - 1) + 1.4);
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) if (op[y * w + x]) d[y * w + x] = Math.min(d[y * w + x], at(x + 1, y) + 1, at(x, y + 1) + 1, at(x + 1, y + 1) + 1.4, at(x - 1, y + 1) + 1.4);
  // the body: the thickest place, rather low and in front (wings are above and behind)
  let c = 0, cv = -1;
  for (let i = 0; i < n; i++) if (op[i]) { const v = d[i] * (0.7 + 0.3 * (((i / w) | 0) - y0) / H) * (0.8 + 0.2 * (i % w - x0) / W); if (v > cv) { cv = v; c = i; } }
  const R = d[c], cx = c % w, cy = (c / w) | 0, core = new Uint8Array(n);
  // everything a ball of two thirds of its size can reach from there
  const mid = islands(P, Int8Array.from(d, v => (v >= 0.62 * R ? 1 : -1))).find(a => a.v === 1 && a.px.includes(c));
  for (const i of mid ? mid.px : [c]) { const r = d[i] + 0.5, x = i % w, y = (i / w) | 0; for (let b = Math.max(0, Math.ceil(y - r)); b <= Math.min(h - 1, y + r); b++) for (let a = Math.max(0, Math.ceil(x - r)); a <= Math.min(w - 1, x + r); a++) if (op[b * w + a] && Math.hypot(a - x, b - y) <= r) core[b * w + a] = 1; }
  const rest = islands(P, Int8Array.from(op, (v, i) => (v && !core[i] ? 1 : -1))).filter(a => a.v === 1).map(a => ({ px: a.px, ...spanOf(P, a.px) })), all = op.reduce((s, v) => s + v, 0), big = rest.filter(a => a.n > 0.03 * all);
  for (let i = 0; i < n; i++) if (op[i]) of[i] = G.body;
  const winged = big.some(a => a.cy < cy - 0.2 * R && a.y0 < cy - 1.1 * R && a.n > 0.12 * all);
  for (const a of big.sort((p, q) => q.n - p.n)) {
    const dx = (a.cx - cx) / R, dy = (a.cy - cy) / R, thin = a.n < 0.1 * all;
    const g = winged && dy < -0.3 && a.n > 0.06 * all ? (dx < 0.35 ? G.wing_front : G.wing_back) : !winged && dy > 0.5 ? (thin && dy > 0.8 && Math.abs(dx) < 1 && a.n < 0.05 * all ? G.legs : G.trail) : dy > 0.7 && Math.abs(dx) < 1.2 ? G.legs : dx < -0.4 ? G.tail : dx > 0.4 ? G.head : G.body;
    for (const i of a.px) of[i] = g;
  }
  // a ghost: one lump with nothing sticking out, its lower half trails
  if (!big.length && H > 1.1 * W) for (let i = 0; i < n; i++) if (op[i] && ((i / w) | 0) > y0 + 0.6 * H) of[i] = G.trail;
  return of;
}

// ── what the page asks ──

const none = () => Object.fromEntries(JOINTS.map(j => [j.id, null]));
function guessJoints(frame) {
  const real = realSize(frame);
  if (real.k > 1) return times(guessJoints(real.frame), v => v * real.k);
  const M = found(frame);
  return M ? times(M.J, v => v) : none();
}
function guessLabels(frame, joints) {
  const real = realSize(frame);
  if (real.k > 1) { const l = guessLabels(real.frame, joints && times(joints, v => v / real.k)); return Uint8Array.from({ length: frame.w * frame.h }, (_, i) => l[Math.floor(((i / frame.w) | 0) / real.k) * real.frame.w + Math.floor(i % frame.w / real.k)]); }
  const M = found(frame);
  if (!M) return new Uint8Array(frame.w * frame.h);
  const good = id => joints && joints[id] && Number.isFinite(+joints[id].x) && Number.isFinite(+joints[id].y), J = { ...M.J };
  for (const j of JOINTS) if (good(j.id)) J[j.id] = joints[j.id];
  return halves(M.P, M.lab, J);
}

/** places where the net itself wasn't sure, or where he painted something else than it sees */
function checkCut(frame, labels) {
  const real = realSize(frame);
  if (real.k > 1) return checkCut(real.frame, shrunk(frame, labels, real.k, real.frame)).map(u => ({ ...u, px: blownUp(frame, u.px, real.k, real.frame) }));
  const M = found(frame);
  if (!M || !net.awake()) return [];
  // (where two parts meet it is never sure to the pixel: only what is further away from there counts)
  const { P, like } = M, { n } = P, seam = Math.max(1, Math.round(P.H / 24)), mark = new Int32Array(n).fill(-1), all = P.op.reduce((s, v) => s + v, 0);
  for (let i = 0; i < n; i++) {
    if (!labels[i] || (P.hasLines && P.dark[i])) continue;
    const mine = GROUP[labels[i]], v = like(i, mine);
    let b = -1, bv = 0;
    for (let g = 0; g < GROUPS.length; g++) if (g !== mine) { const k = like(i, g); if (k > bv) { bv = k; b = g; } }
    if (v < 0.2 && bv > 0.55) mark[i] = mine * 16 + b; else if (v < 0.6 && b >= 0 && !around(P, i, seam).some(j => labels[j] && GROUP[labels[j]] === b)) mark[i] = 1000 + mine * 16 + b;
  }
  const name = g => NAME[GROUPS[g][0]], out = [];
  for (const { v, px } of islands(P, mark)) {
    const mine = (v % 1000) >> 4, b = v % 1000 & 15;
    if (px.length < Math.max(5, (v < 1000 ? 0.012 : 0.02) * all)) continue;
    out.push({ px, text: v < 1000 ? `「${name(mine)}」里有一块更像「${name(b)}」，看看是不是分错了` : `有一块拿不准：现在算「${name(mine)}」，也可能是「${name(b)}」` });
  }
  return out.sort((a, b) => b.px.length - a.px.length).slice(0, 6);
}

// ─── rig ───────────────────────────────────────────────────────────────────────

const dirOf = (a, b) => Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI, wrap = a => ((a % 360) + 540) % 360 - 180;
const meanLum = (P, px) => px.reduce((s, i) => s + 0.3 * P.rgba[i * 4] + 0.59 * P.rgba[i * 4 + 1] + 0.11 * P.rgba[i * 4 + 2], 0) / Math.max(1, px.length);

function rigFromLabels(frame, labels, joints) {
  const P = look(frame), { w, h, n, H } = P, warnings = [];
  if (P.x1 < 0) return { rig: null, report: { match: 0, warnings: ["站立图是空的"], unsure: [] } };
  const lab = flyer.cleanLabels(frame, labels, joints), whole = lab.map(v => (v === L.wing_front_tip ? L.wing_front : v === L.wing_back_tip ? L.wing_back : v === L.trail_tip ? L.trail : v)), own = jointsOf(P, whole, null), J = {}, masks = {}, px = {};
  for (const j of JOINTS) { const g = joints && joints[j.id]; J[j.id] = g && Number.isFinite(+g.x) && Number.isFinite(+g.y) ? { x: +g.x, y: +g.y } : own[j.id]; }
  for (const p of PARTS) { px[p.id] = pixels(lab, p.id); if (px[p.id].length) { masks[p.id] = new Uint8Array(n); for (const i of px[p.id]) masks[p.id][i] = 1; } }
  const joint = {}, mid = id => { const b = spanOf(P, px[id]); return pt(b.cx, b.cy); };
  for (const p of PARTS) { const j = flyer.jointOf[p.id]; if (j && J[j]) joint[p.id] = J[j]; else if (px[p.id].length) joint[p.id] = mid(p.id); }
  joint.body ||= pt((P.x0 + P.x1 + 1) / 2, P.y0 + 0.5 * H);

  // how the wings are held: both to the sides (seen from the front) or both on one side, over each other
  const wing = side => [...px[`wing_${side}`], ...px[`wing_${side}_tip`]], near = wing("front"), far = wing("back"), zs = Z.slice(), zOf = id => zs[L[id]];
  const heading = (all, a) => (all.length && a ? dirOf(a, endOf(P, all, a)) : null), nd = heading(near, joint.wing_front), fd = heading(far, joint.wing_back), aside = d => Math.cos(d * Math.PI / 180);
  const spread = nd !== null && fd !== null && aside(nd) < -0.45 && aside(fd) > 0.45;
  const hullAround = (ids, more = []) => hullOf([...ids.flatMap(id => px[id].map(i => [i % w + 0.5, ((i / w) | 0) + 0.5])), ...more]), within = (hull, i) => inHull(hull, i % w + 0.5, ((i / w) | 0) + 0.5);
  // (a folded wing may hide nearly all of the body: it goes on at least to where tail and legs start)
  const ball = (p, r) => Array.from({ length: 8 }, (_, k) => [p.x + r * Math.cos(k * Math.PI / 4), p.y + r * Math.sin(k * Math.PI / 4)]), roots = ["tail", "legs"].filter(id => masks[id] && masks.body).flatMap(id => ball(joint[id], 0.08 * H + 0.5));
  const trunk = hullAround(["body"], roots), lump = masks.body ? hiddenLump(P, px.body, i => !lab[i] || Z[lab[i]] < Z[L.body], trunk, masks.head && joint.head, masks.tail ? joint.tail : masks.head && endOf(P, px.body, joint.head), Math.max(masks.legs ? joint.legs.y + 0.05 * H : 0, masks.tail ? joint.tail.y : 0)) : () => false, inBody = i => within(trunk, i) || lump(i % w + 0.5, ((i / w) | 0) + 0.5);
  // seen from the front the body may hide where the near wing starts: then that wing is behind it
  if (spread && near.filter(inBody).length < 0.06 * px.body.length) { zs[L.wing_front] = 4.8; zs[L.wing_front_tip] = 4.7; }

  // a tail (or legs) that can be seen in the middle of the near wing is drawn in front of it
  if (near.length) { const hull = hullAround(["wing_front", "wing_front_tip"]); for (const id of ["tail", "legs"]) if (px[id].length && px[id].filter(i => within(hull, i)).length > 0.35 * px[id].length) zs[L[id]] = zs[L.wing_front] + 0.1; }

  const pics = {}, line = P.hasLines ? P.line : null, hidden = (i, id) => lab[i] && lab[i] !== L[id] && zs[lab[i]] > zOf(id);
  /** the pixels of a part and what may(pixel) says of it where something in front hides it */
  const picture = (id, may, opts = {}) => { const add = new Uint8Array(n); for (let i = 0; i < n; i++) if (hidden(i, id) && may(i)) add[i] = 1; return pictureOf({ ...P, dark: rimOf(P, masks[id]) }, masks[id], add, { line, ...opts }); };
  const dist = (i, p) => Math.hypot(i % w + 0.5 - p.x, ((i / w) | 0) + 0.5 - p.y);
  /** how wide a part is where it starts */
  const rootWide = id => { let a = Infinity, b = -Infinity; const p = joint[id], e = endOf(P, px[id], p), ux = (e.x - p.x) / (e.len || 1), uy = (e.y - p.y) / (e.len || 1); for (const i of px[id]) { const x = i % w + 0.5 - p.x, y = ((i / w) | 0) + 0.5 - p.y; if (x * ux + y * uy < 0.3 * e.len + 1) { const o = y * ux - x * uy; a = Math.min(a, o); b = Math.max(b, o); } } return b > a ? b - a + 1 : 1; };

  if (masks.body) {
    const neck = masks.head && joint.head, r = neck ? clamp(0.4 * rootWide("head"), 1.5, 0.12 * H + 1) : 0;
    pics.body = picture("body", i => inBody(i) || (neck && dist(i, neck) <= r));
  } else warnings.push("没有给身体留像素：别的部件没有地方挂");
  if (masks.head) { const hull = hullAround(["head"]); pics.head = picture("head", i => within(hull, i)); }
  if (masks.eyes) pics.eyes = pictureOf(P, masks.eyes, new Uint8Array(n));
  // things behind the body go on under it as far as their joint, and behind a wing as far as the body
  const reach = (p, r) => { let best = null, bv = Infinity; if (pics.body) for (let i = 0; i < n; i++) if (pics.body[i]) { const d = dist(i, p); if (d < bv) { bv = d; best = i; } } return best === null || bv < 0.8 ? [] : ball(pt(best % w, (best / w) | 0), r); };
  for (const id of ["tail", "legs"]) if (masks[id]) { const r = clamp(0.35 * rootWide(id), 0.8, 0.1 * H + 1), hull = hullAround([id], [...ball(joint[id], r), ...reach(joint[id], 0.7 * r + 0.5)]); pics[id] = picture(id, i => within(hull, i)); }
  /** the outer half goes on under the inner one, as it is there: bending leaves no gap. Same for cloth under the body */
  const lapped = (id, over, reach, inset = 0) => {
    const b = joint[id], from = new Set(px[id]), e = px[over].length ? endOf(P, px[id], b) : null, d = e && across(b, e, /^trail/.test(id));
    if (!d) return pictureOf(P, masks[id], new Uint8Array(n), { line });
    const add = new Uint8Array(n), run = (i, d) => { let c = 0; for (let j = i + d; c < 5 && j >= 0 && j < n && P.op[j] && (Math.abs(d) > 1 || Math.floor(j / w) === Math.floor(i / w)); j += d) c++; return c; };
    // (its outline stays out of it, but a thin strand is nothing else)
    const edge = i => (beside(P, i).length < 4 || beside(P, i).some(j => !P.op[j])) && run(i, -1) + run(i, 1) > 4 && run(i, -w) + run(i, w) > 4;
    // what hides it: a wing in front of the cloth, a tail in front of the wing
    const hull = hullAround([id], ball(b, 1)), front = /^trail/.test(id) ? [L.wing_front, L.wing_front_tip] : [L.tail, L.legs];
    for (let i = 0; i < n; i++) if (front.includes(lab[i]) && hidden(i, id) && within(hull, i)) add[i] = 2;
    for (const i of px[over]) { const t = (i % w + 0.5 - b.x) * d.x + (((i / w) | 0) + 0.5 - b.y) * d.y; if (t > -reach && !(inset && edge(i))) add[i] = 1; }
    if (!from.size) return null;
    const own = add.map(v => (v === 2 ? 1 : 0)), like = P.key.slice();
    if (own.some(v => v)) pictureOf(P, masks[id], own, { line }).forEach((v, i) => { if (v) like[i] = v; });
    return pictureOf(P, masks[id], add, { like, line: null });
  };
  if (masks.trail) pics.trail = masks.body ? lapped("trail", "body", 0.08 * H + 1.5, 1) : pictureOf(P, masks.trail, new Uint8Array(n));
  if (masks.trail_tip) pics.trail_tip = lapped("trail_tip", "trail", 0.06 * H + 1.5, 1);
  const lap = id => 0.3 * rootWide(id) + 2;
  for (const side of ["front", "back"]) {
    const id = `wing_${side}`, tip = `${id}_tip`;
    if (masks[id]) { const hull = hullAround([id], ball(joint[id], clamp(0.3 * rootWide(id), 1, 0.12 * H + 1))); pics[id] = picture(id, i => lab[i] !== L[tip] && within(hull, i)); }
    if (masks[tip]) pics[tip] = masks[id] ? lapped(tip, id, lap(tip)) : pictureOf(P, masks[tip], new Uint8Array(n));
  }
  // a far wing that can hardly be seen, or not at all: the near one once more, darker
  if (near.length && !spread && joint.wing_front && far.length < 0.55 * near.length) {
    const full = new Uint32Array(n), dim = !far.length || meanLum(P, far) < 0.9 * meanLum(P, near) ? darker(P, 0.72) : c => c, a = joint.wing_front, b = (joint.wing_back ||= { ...a }), z = Z[L.wing_back_tip];
    for (const i of near) full[i] = P.key[i];
    const c = turnedCopy(P, full, { from: a, to: b, angle: fd === null ? 0 : Math.round(wrap(fd - nd)), shade: dim, may: i => lab[i] && zs[lab[i]] > Z[L.wing_back] });
    if (far.length) { const m = new Uint8Array(n), add = new Uint8Array(n), hull = hullAround(["wing_back", "wing_back_tip"], ball(b, 1.5)); for (const i of far) m[i] = 1; for (let i = 0; i < n; i++) if (!m[i] && lab[i] && zs[lab[i]] > Z[L.wing_back] && within(hull, i)) add[i] = 1; pictureOf(P, m, add, { line: null }).forEach((v, i) => { if (v) c[i] = v; }); }
    const bend = J.wing_back_tip || (masks.wing_front_tip && (joint.wing_back_tip = turnedPoint(joint.wing_front_tip, a, b, fd === null ? 0 : fd - nd))), on = []; for (let i = 0; i < n; i++) if (c[i]) on.push(i);
    if (on.length) {
      const two = bend && masks.wing_front_tip && z, d = two && across(b, endOf(P, on, b)), outer = i => lab[i] === L.wing_back_tip || (lab[i] !== L.wing_back && two && (i % w + 0.5 - bend.x) * d.x + (((i / w) | 0) + 0.5 - bend.y) * d.y > 0), A = new Uint32Array(n), B = new Uint32Array(n), r = two ? lap("wing_front_tip") : 0;
      for (const i of on) if (outer(i)) B[i] = c[i]; else { A[i] = c[i]; if (two && (i % w + 0.5 - bend.x) * d.x + (((i / w) | 0) + 0.5 - bend.y) * d.y > -r) B[i] = c[i]; }
      // (where it isn't hidden the outer half may not cover what can be seen of the inner one: same pixels there)
      if (A.some(v => v)) pics.wing_back = A; if (two && B.some(v => v)) { pics.wing_back_tip = B; joint.wing_back_tip = bend; } else if (B.some(v => v)) pics.wing_back = c;
    }
  }
  const order = PARTS.filter(p => pics[p.id]).map(p => p.id);
  if (!pics.body) { pics.body = null; order.unshift("body"); }
  const faceIn = id => masks[id] && px.eyes.filter(i => around(P, i, 1).some(j => lab[j] === L[id])).length;
  const { parts } = assemble(P, {
    order, pics, joint, root: "body", zOf,
    parentOf: (id, at) => (id === "body" ? null : id === "eyes" ? ((faceIn("head") || 0) >= (faceIn("body") || 0) && at.head ? "head" : "body") : PARTS[L[id] - 1].parent in at ? PARTS[L[id] - 1].parent : "body")
  });
  const rig = { version: 1, view: "right", height: H, parts, weaponZ: 8.5, grip: null, body: "flyer" }, unsure = checkCut(frame, lab);
  if (!P.hasLines) warnings.push("这张图没有深色描边，部件的边界比较容易分错，看一下要不要涂一下");
  for (const u of unsure) warnings.push(u.text);
  return { rig, report: { match: restMatch(P, rig), warnings, unsure } };
}

/** the outline of a part, also one that is only a darker shade of its colour, or a light one: no colour for what is hidden of it */
function rimOf(P, m) {
  const { w, h, n } = P, deep = Math.max(1, Math.round(P.H / 50)), lum = i => 0.3 * P.rgba[i * 4] + 0.59 * P.rgba[i * 4 + 1] + 0.11 * P.rgba[i * 4 + 2], rim = new Uint8Array(n), core = [], out = P.dark.slice();
  for (let i = 0; i < n; i++) if (m[i]) { const x = i % w, y = (i / w) | 0; rim[i] = x < deep || y < deep || x >= w - deep || y >= h - deep || around(P, i, deep).some(j => !m[j]) ? 1 : 0; if (!rim[i] && !P.dark[i]) core.push(lum(i)); }
  // (a black one: its own colour is the colour of the outline, and what isn't black is a collar or an eye)
  let ink = 0;
  for (let i = 0; i < n; i++) if (m[i] && !rim[i] && P.dark[i]) ink++;
  if (ink > 1.2 * core.length && ink > 5) { for (let i = 0; i < n; i++) if (m[i]) out[i] = rim[i]; return out; }
  if (core.length < 6) return out;
  const mid = core.sort((a, b) => a - b)[core.length >> 1];
  for (let i = 0; i < n; i++) if (rim[i] && (lum(i) < 0.75 * mid || lum(i) > 1.35 * mid + 10)) out[i] = 1;
  return out;
}

/**
 * What a wing in front hides of the body. past(i): nothing hides it at this pixel, a, b: neck and root of the tail or null, deep: it reaches down to there. Two guesses: the oval that
 * goes through the edge as far as it can be seen (horns and ears left out), if it fits well and isn't much bigger than what is there; and between neck and
 * tail it is as thick on the hidden side as on the other one. → (x, y) → inside?
 */
function hiddenLump(P, px, past, hull, a, b, deep) {
  const on = new Set(px), s = spanOf(P, px), k = 2 / Math.max(s.x1 - s.x0 + 1, s.y1 - s.y0 + 1, 4), tests = [];
  let edge = [];
  for (const i of px) if ([-1, 1, -P.w, P.w].some(d => !on.has(i + d) && (i + d < 0 || i + d >= P.n || (Math.abs(d) === 1 && Math.floor(i / P.w) !== Math.floor((i + d) / P.w)) || past(i + d)))) edge.push([(i % P.w + 0.5 - s.cx) * k, (((i / P.w) | 0) + 0.5 - s.cy) * k]);
  const was = Math.abs(hull.reduce((t, p, i) => t + p[0] * hull[(i + 1) % hull.length][1] - p[1] * hull[(i + 1) % hull.length][0], 0) / 2) * k * k;
  for (let round = 0; round < 4 && edge.length >= 8; round++) {
    const o = ovalThrough(edge);
    if (!o) break;
    const off = edge.map(q => [Math.abs(o.far(q[0], q[1]) - 1), q]).sort((p, q) => p[0] - q[0]);
    if (off.reduce((t, q) => t + q[0], 0) / off.length < 0.055) { if (o.area < 2.2 * was) tests.push((x, y) => o.far((x - s.cx) * k, (y - s.cy) * k) <= 1); break; }
    edge = off.slice(0, Math.ceil(0.82 * off.length)).map(q => q[1]);
  }
  // (only its back can be seen: an oval as long as that)
  if (!tests.length) { const rx = (s.x1 - s.x0 + 1) / 2, ry = Math.min(0.55 * rx, s.y1 - s.y0 + 1), cx = s.x0 + rx; tests.push((x, y) => ((x - cx) / rx) ** 2 + ((y - s.y0 - ry) / ry) ** 2 <= 1); }
  if (a && b && Math.hypot(a.x - b.x, a.y - b.y) > 6) {
    const l = Math.hypot(b.x - a.x, b.y - a.y), ux = (b.x - a.x) / l, uy = (b.y - a.y) / l, half = new Float32Array(Math.ceil(l) + 1), at = (x, y) => [(x - a.x) * ux + (y - a.y) * uy, (y - a.y) * ux - (x - a.x) * uy];
    for (const i of px) { const [t, o] = at(i % P.w + 0.5, ((i / P.w) | 0) + 0.5), q = Math.round(t); if (q >= 0 && q < half.length) half[q] = Math.max(half[q], Math.abs(o)); }
    tests.push((x, y) => { const [t, o] = at(x, y), q = Math.round(t); return q >= 0 && q < half.length && Math.abs(o) <= half[q]; });
  }
  // (behind a wing that hangs down there is no body as long as the wing, but it reaches to the legs and the tail)
  const low = Math.max(s.y1 + 1 + 0.3 * (s.y1 - s.y0 + 1), deep);
  return (x, y) => y <= low && tests.some(f => f(x, y));
}
/** A x² + B x y + C y² + D x + E y = 1, the one that fits the points best, if that is an oval: { area, far(x, y): 1 = on it } */
function ovalThrough(points) {
  const M = Array.from({ length: 5 }, () => new Array(6).fill(0));
  for (const [x, y] of points) { const v = [x * x, x * y, y * y, x, y]; for (let a = 0; a < 5; a++) { for (let c = 0; c < 5; c++) M[a][c] += v[a] * v[c]; M[a][5] += v[a]; } }
  for (let a = 0; a < 5; a++) { M[a][a] += 1e-6 * points.length; let m = a; for (let c = a + 1; c < 5; c++) if (Math.abs(M[c][a]) > Math.abs(M[m][a])) m = c; [M[a], M[m]] = [M[m], M[a]]; if (Math.abs(M[a][a]) < 1e-9) return null; for (let c = 0; c < 5; c++) if (c !== a) { const f = M[c][a] / M[a][a]; for (let q = a; q < 6; q++) M[c][q] -= f * M[a][q]; } }
  const [A, B, C, D, E] = M.map((r, a) => r[5] / r[a]), det = 4 * A * C - B * B;
  if (!(det > 1e-6) || A + C <= 0) return null;
  const cx = (B * E - 2 * C * D) / det, cy = (B * D - 2 * A * E) / det, F = 1 + A * cx * cx + B * cx * cy + C * cy * cy;
  return F > 0 ? { area: 2 * Math.PI * F / Math.sqrt(det), far: (x, y) => Math.sqrt(Math.max(0, (A * (x - cx) ** 2 + B * (x - cx) * (y - cy) + C * (y - cy) ** 2) / F)) } : null;
}
const turnedPoint = (p, a, b, deg) => { const [x, y] = T.turn(p.x - a.x, p.y - a.y, deg); return pt(b.x + x, b.y + y); };

// ─── does a picture look like one? ─────────────────────────────────────────────

const GRID = 12, COARSE = 6;
/**
 * The figure small and rough: how full each of 12 × 12 fields is (all of it is seen, standing on the lower edge, in the middle), how often the colour changes
 * in each of 6 × 6, how wide it is for its height.
 */
function roughly(P) {
  const { w, op, key, x0, x1, y0, y1 } = P, W = x1 - x0 + 1, H = y1 - y0 + 1, S = Math.max(W, H) / GRID, left = (GRID - W / S) / 2, top = GRID - H / S, out = new Float32Array(GRID * GRID + COARSE * COARSE + 2), n = new Float32Array(COARSE * COARSE);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const i = y * w + x;
    if (!op[i]) continue;
    // (a pixel bigger than a field fills several)
    const ax = (x - x0) / S + left, bx = ax + 1 / S, ay = (y - y0) / S + top, by = ay + 1 / S;
    for (let Y = Math.floor(ay); Y < Math.min(GRID, by - 1e-6); Y++) for (let X = Math.floor(ax); X < Math.min(GRID, bx - 1e-6); X++) out[Y * GRID + X] += (Math.min(bx, X + 1) - Math.max(ax, X)) * (Math.min(by, Y + 1) - Math.max(ay, Y));
    const c = Math.min(COARSE - 1, Math.floor((ay + by) / 2 * COARSE / GRID)) * COARSE + Math.min(COARSE - 1, Math.floor((ax + bx) / 2 * COARSE / GRID));
    n[c]++;
    for (const j of [x < x1 ? i + 1 : -1, y < y1 ? i + w : -1]) if (j >= 0 && op[j] && Math.hypot(((key[i] >> 16) & 255) - ((key[j] >> 16) & 255), ((key[i] >> 8) & 255) - ((key[j] >> 8) & 255), (key[i] & 255) - (key[j] & 255)) > 45) out[GRID * GRID + c]++;
  }
  for (let c = 0; c < n.length; c++) out[GRID * GRID + c] = n[c] ? Math.min(2, out[GRID * GRID + c] / n[c]) * Math.min(1, H / 48) : 0;
  out[out.length - 2] = clamp(Math.log(W / H), -1.5, 1.5); out[out.length - 1] = Math.min(1, H / 64);
  return out;
}
/**
 * Its outline tells, not any one thing on it (a person with wings has wings too): 14 small sums over that, learned from made-up flyers, people (with capes, gowns,
 * wings on the back, staffs: a wrong guess there counted four times), slimes and rough animals. The numbers: whole ones, one byte each.
 */
const LIKE = { n: 14, m: 0.0158460, top: 0.0211854, d: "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" };
let sums = null;
function looksLike(P) {
  if (P.x1 < 0 || P.y1 - P.y0 < 7) return { score: 0, why: "" };
  sums ||= Int8Array.from(atob(LIKE.d), c => c.charCodeAt(0));
  const v = roughly(P), k = v.length, n = LIKE.n;
  let z = sums[sums.length - 1] * LIKE.top;
  for (let h = 0; h < n; h++) { let a = sums[n * k + h] * LIKE.top; for (let i = 0; i < k; i++) a += sums[h * k + i] * LIKE.m * v[i]; z += sums[n * k + n + h] * LIKE.top * Math.tanh(a); }
  const score = clamp(0.25 + 0.1 * z, 0, 0.95);
  return { score, why: score >= 0.35 ? "整个轮廓像会飞的：有翅膀，或者飘着、没有站着的脚" : "" };
}

// ─── the four actions ──────────────────────────────────────────────────────────

const RAD = Math.PI / 180, unit = (x, y) => { const l = Math.hypot(x, y) || 1; return { x: x / l, y: y / l }; };
/** [a, b, c, d] · (x, y) = (a x + b y, c x + d y) */
const times2 = ([a, b, c, d], [e, f, g, h]) => [a * e + b * g, a * f + b * h, c * e + d * g, c * f + d * h], spin = deg => { const c = Math.cos(deg * RAD), s = Math.sin(deg * RAD); return [c, -s, s, c]; };

/**
 * A wing that only turns around its root looks like a board on a pin. What a beating wing looks like from the side is the picture squeezed, slanted and
 * turned: any 2 × 2 matrix without a mirror in it. Here such a matrix becomes what a pose can say: `size` (wider, higher, slanted), then a turn.
 * Standing upright it needs no turn at all, or exactly half of one, so the pixels stay clean. → { angle (world), size }
 */
function shaped(p, [a, b, c, d]) {
  const kx = Math.hypot(a, c) || 1e-6, ky = (a * d - b * c) / kx, s = (a * b + c * d) / kx;
  let angle = Math.atan2(c, a) / RAD;
  const right = 90 * Math.round(angle / 90);
  angle = Math.abs(angle - right) < 5 ? right : Math.round(angle);
  const W = Math.max(1, Math.round(p.w * kx)), H = Math.max(1, Math.round(p.h * Math.max(0.02, ky))), lean = Math.round(-s / Math.max(0.1, ky) * (H - 1));
  return { angle, size: trim({ w: W - p.w, h: H - p.h, lean: clamp(lean, -2 * H, 2 * H) }) };
}
const trim = o => { const q = Object.entries(o).filter(([, v]) => v); return q.length ? Object.fromEntries(q) : null; };

/** what the templates know about a rig: where things are as it was drawn (world pixels) */
function figureOf(rig) {
  const { byId, has } = T.chain(rig);
  if (!has("body")) return null;
  const { map, list } = T.placements(rig, {}), box = T.boxOf(list);
  if (!box) return null;
  const F = { rig, byId, has, map, ground: box.y1 - 1, W: box.x1 - box.x0, H: box.y1 - box.y0, box, px: T.pxOf(rig) };
  const dots = id => { const m = map.get(id), o = []; if (m) for (let i = 0; i < m.spr.w * m.spr.h; i++) if (m.spr.rgba[i * 4 + 3] >= 128) o.push({ x: m.x + i % m.spr.w + 0.5, y: m.y + ((i / m.spr.w) | 0) + 0.5 }); return o; };
  const on = id => { const m = map.get(id); return m ? p => { const x = Math.floor(p.x) - m.x, y = Math.floor(p.y) - m.y; return x >= 0 && y >= 0 && x < m.spr.w && y < m.spr.h && m.spr.rgba[(y * m.spr.w + x) * 4 + 3] >= 128; } : () => false; };
  const furthest = (all, a) => { const d = all.map(q => ({ ...q, d: Math.hypot(q.x - a.x, q.y - a.y) })).sort((p, q) => q.d - p.d).slice(0, Math.max(1, Math.ceil(0.1 * all.length))); return { x: d.reduce((s, q) => s + q.x, 0) / d.length, y: d.reduce((s, q) => s + q.y, 0) / d.length }; };
  const limb = (id, tip = null) => {
    const all = [...dots(id), ...(tip ? dots(tip) : [])];
    if (!has(id) || !all.length) return null;
    const a = map.get(id).P, e = furthest(all, a), len = Math.max(1, Math.hypot(e.x - a.x, e.y - a.y)), u = unit(e.x - a.x, e.y - a.y), off = all.map(q => (q.y - a.y) * u.x - (q.x - a.x) * u.y).sort((p, q) => p - q);
    const hull = q => hullOf(dots(q).map(d => [d.x, d.y])), half = tip && has(tip) ? { b: map.get(tip).P, hull: hull(tip) } : null;
    return { id, tip: tip && has(tip) ? tip : null, hull: hull(id), half, a, e, len, u, dir: Math.atan2(u.y, u.x) / RAD, wide: off[Math.floor(0.95 * off.length)] - off[Math.floor(0.05 * off.length)] + 1, n: all.length, all, foot: footOf(all, a, len) };
  };
  const P0 = map.get("body").P;   // (he may have painted everything as something else)
  F.body = limb("body") || { id: "body", a: P0, e: P0, len: 1, n: 1, all: [P0] }; F.head = limb("head"); F.tail = limb("tail"); F.legs = limb("legs"); F.trail = limb("trail", "trail_tip"); F.eyes = limb("eyes"); F.low = Math.max(...F.body.all.map(p => p.y)) + 0.5; 
  F.near = limb("wing_front", "wing_front_tip") || limb("wing_front_tip"); F.far = limb("wing_back", "wing_back_tip") || limb("wing_back_tip");
  if (F.near || F.far) {
    const { near, far } = F, trunk = [on("body"), on("head")], over = near ? near.all.filter(p => trunk.some(f => f(p))).length / near.n : 0;
    F.twin = Boolean(near && far && Math.hypot(near.a.x - far.a.x, near.a.y - far.a.y) < 2 && Math.hypot(near.e.x - far.e.x, near.e.y - far.e.y) < 0.12 * near.len + 2);   // the far one is a copy behind the near one
    const stands = F.legs && Math.max(...F.legs.all.map(p => p.y)) > F.ground, small = (near?.n || 0) + (F.twin ? 0 : far?.n || 0) < (F.trail ? 0.3 : 0.08) * F.body.n;
    // (little arms of a ghost aren't wings)
    F.hold = small ? null : near && (F.twin || !far) && near.u.y > -0.5 && over > (stands ? 0.25 : 0.5) ? "folded" : near && far && near.u.x < -0.45 && far.u.x > 0.45 ? "spread" : (near || far).u.y < -0.64 || (near || far).u.y > 0.85 ? "hinge" : "turn";
    for (const w of [near, far]) if (w) { w.held = !apart(map, w.id); w.bends = w.tip && !apart(map, w.tip, [w.id]); }
  } else F.hold = null;
  return F;
}
/** the middle of the base of something that stands up or hangs down, from its joint (pixels forward) */
const footOf = (all, a, len) => { const x = all.filter(p => Math.abs(p.y - a.y) < 0.14 * len + 1).map(p => p.x - a.x); return x.length ? (Math.min(...x) + Math.max(...x)) / 2 : 0; };

/** how far (pixels) a wing is from body and head in a pose (or its tip from the wing), null: it touches them */
function apart(map, id, hold = ["body", "head"]) {
  const m = map.get(id), on = hold.map(q => map.get(q)).filter(q => q && q.spr.w), at = (q, x, y) => x >= q.x && y >= q.y && x < q.x + q.spr.w && y < q.y + q.spr.h && q.spr.rgba[((y - q.y) * q.spr.w + x - q.x) * 4 + 3] >= 128, rim = q => { const o = []; for (let y = q.y; y < q.y + q.spr.h; y++) for (let x = q.x; x < q.x + q.spr.w; x++) if (at(q, x, y) && !(at(q, x - 1, y) && at(q, x + 1, y) && at(q, x, y - 1) && at(q, x, y + 1))) o.push([x, y]); return o; };
  if (!m || !m.spr.w || !on.length) return null;
  const own = rim(m);
  if (!own.length || own.some(([x, y]) => on.some(q => at(q, x, y) || at(q, x - 1, y) || at(q, x + 1, y) || at(q, x, y - 1) || at(q, x, y + 1)))) return null;
  let best = null, bv = Infinity;
  for (const [a, b] of on.flatMap(rim)) for (const [x, y] of own) { const d = (a - x) ** 2 + (b - y) ** 2; if (d < bv) { bv = d; best = { x: a - x, y: b - y }; } }
  return best;
}
/** how far a part is turned in a pose, with everything it hangs on */
const angleOf = (F, pose, id) => { let a = 0; for (let p = F.byId.get(id); p; p = F.byId.get(p.parent)) a += (pose.rot && pose.rot[p.id]) || 0; return a; };
/** pose + a part drawn through a matrix (world directions); its parent's angle is taken off */
function shape(F, pose, id, M) {
  if (!F.has(id)) return pose;
  const p = F.byId.get(id), s = shaped(p, M), par = angleOf(F, pose, p.parent), r = wrap(s.angle - par), { [id]: _, ...rot } = pose.rot || {}, { [id]: __, ...size } = pose.size || {}, { size: ___, ...out } = pose;
  out.rot = r ? { ...rot, [id]: r } : rot;
  if (s.size) size[id] = s.size;
  if (Object.keys(size).length) out.size = size;
  return out;
}

// ── wings ──

/**
 * One beat of a wing that stands up (or hangs down) as it is drawn, seen from the side: its base stays along the back, the rest gets lower, slants back, comes
 * out below and folds on the way up. i, t: the inner and the outer half: how far up (−) or down (+), how far back it slants, both in lengths of the
 * wing as drawn; k: how broad
 */
const BEAT = [
  { i: [-1, 0], t: [-1, 0], k: 1 },                 // up
  { i: [-0.82, 0.16], t: [-0.96, 0.22], k: 1 },     // coming down, the tip is late
  { i: [-0.38, 0.24], t: [-0.55, 0.42], k: 1 },     // level
  { i: [0.46, 0.2], t: [0.24, 0.42], k: 0.95 },     // through
  { i: [0.8, 0.02], t: [0.74, 0.1], k: 0.95 },      // down
  { i: [0.46, 0.12], t: [0.74, 0], k: 0.85 },       // going up again, the tip hangs
  { i: [-0.34, 0.24], t: [-0.2, 0.5], k: 0.72 },    // folded
  { i: [-0.8, 0.08], t: [-0.55, 0.36], k: 0.86 }    // opening
];
const STILL = [1, 0, 0, 1];
/** a wing from above: it lies along dir (degrees, screen), long and broad times as big as drawn */
const laid = (w, dir, long, broad) => times2(spin(dir), times2([long, 0, 0, broad], spin(-w.dir)));

/**
 * the wings in state f (0 … 8, 8 = 0 again) of a beat. amp: how far down it goes; as: every wing as it was drawn. Where it is in the beat as it was drawn:
 * F.from (frames later it is there again)
 */
function wingsAt(F, pose, f, { amp = 1, lag = 1, low = null } = {}) {
  // low: only how far down they go, without drawing anything (low(y) is told)
  const on = (M, p, a) => [a.x + M[0] * (p[0] - a.x) + M[1] * (p[1] - a.y), a.y + M[2] * (p[0] - a.x) + M[3] * (p[1] - a.y)];
  const put = (w, inner, outer) => { if (low) { const M = w.tip ? inner : mean2(inner, outer); for (const q of w.hull) low(on(M, q, w.a)[1]); if (w.half) { const [, y] = on(inner, [w.half.b.x, w.half.b.y], w.a); for (const q of w.half.hull) low(y + outer[2] * (q[0] - w.half.b.x) + outer[3] * (q[1] - w.half.b.y)); } return; } pose = shape(F, pose, w.id, w.tip ? inner : mean2(inner, outer)); if (w.tip) pose = shape(F, pose, w.tip, outer); };
  for (const w of [F.far, F.near]) {
    if (!w) continue;
    const back = w === F.far, twin = back && F.twin, side = w.u.x > 0.2 && F.hold === "spread" ? 1 : -1;
    if (F.hold === "hinge") {
      const at = BEAT[((Math.round(f) % 8) + 8) % 8], ry = Math.abs(w.u.y) < 0.3 ? 0.3 * Math.sign(w.u.y || -1) : w.u.y;
      // (half a turn makes a wing that slants back slant forward, over the face: pushed back again, as far as that doesn't tear it)
      const m = ([v, slant]) => { const y = v > 0 ? v * amp : v, d = F.from ? y / BEAT[4].i[0] : -y; return [at.k * Math.sign(d), ((twin ? 0.2 : 0) - slant - (d < 0 ? clamp(-1.1 * w.u.x, 0, 0.45) * Math.min(1, Math.abs(d) * 1.2) : 0)) / ry, 0, d]; };
      put(w, m(at.i), m(at.t));
      // half a turn puts its base on the other side of the joint: back to where it was
      if (!low && m(at.i)[3] < 0) pose = moved(pose, w.id, 2 * w.foot, 0);
    } else {
      const phi = f * Math.PI / 4, { mid, A } = F.swing, e = mid + A * Math.cos(phi) * (Math.cos(phi) < 0 ? amp : 1), late = 26 * lag * Math.sin(phi), up = Math.sin(phi) < 0 ? -Math.sin(phi) : 0, open = F.hold === "folded", l = (open ? 1.3 : 1) * (1 - 0.2 * up) * (F.hold === "spread" ? 1 - 0.1 * Math.abs(Math.sin(phi)) : 0.86 + 0.14 * Math.abs(Math.cos(phi))), b = (open ? 1.25 : 1) * (1 - 0.15 * up), dir = v => (side < 0 ? 180 + v : -v), more = twin ? 14 : 0;
      put(w, laid(w, dir(e + more), l, b), laid(w, dir(e + more + late), l, b));
    }
  }
  if (low) return pose;
  // squeezed and slanted far enough a wing may lose its hold
  return together(F, pose);
}
const mean2 = (a, b) => a.map((v, i) => (v + b[i]) / 2);

/** how it beats: where in the beat it was drawn, how fast, how far down it can go without touching the ground */
function beating(F) {
  const w = F.near || F.far;
  if (!w) return F;
  if (F.hold === "hinge") F.from = w.u.y < 0 ? 0 : 4;
  else {
    const e = F.hold === "spread" ? Math.asin(clamp(-w.u.y, -1, 1)) / RAD : wrap(w.dir - 180), lo = F.hold === "spread" ? -42 : F.hold === "folded" ? -38 : -34, hi = F.hold === "spread" ? 46 : 74, a = F.hold === "folded" ? lo : Math.min(lo, e), b = F.hold === "folded" ? hi : Math.max(hi, e);
    F.swing = { mid: (a + b) / 2, A: (b - a) / 2 };
    F.from = Math.round(Math.acos(clamp((e - F.swing.mid) / F.swing.A, -1, 1)) / (Math.PI / 4));
    // a bit higher or lower, so that it was drawn in a whole state: then all actions go through the same eight, and pictures that were turned once are kept
    if (F.hold !== "folded") F.swing.mid = e - F.swing.A * Math.cos(F.from * Math.PI / 4);
  }
  // thin wings of insects whirr
  F.fast = w.wide < 0.45 * w.len && F.hold !== "folded" ? 3 : 1;
  return F;
}

const lowestOf = (rig, pose) => { const b = T.boxOf(T.placements(rig, pose).list); return b ? b.y1 - 1 : -Infinity; };
const lifted = (pose, up) => ({ ...pose, y: (pose.y || 0) - Math.round(up) });
const turned = (pose, id, deg) => { const r = Math.round(deg), { [id]: was = 0, ...rot } = pose.rot || {}; return { ...pose, rot: was + r ? { ...rot, [id]: was + r } : rot }; };
const moved = (pose, id, x, y) => { x = Math.round(x); y = Math.round(y); const { [id]: s = {}, ...o } = pose.shift || {}, v = { x: (s.x || 0) + x, y: (s.y || 0) + y }, { shift: _, ...p } = pose; if (v.x || v.y) o[id] = v; return Object.keys(o).length ? { ...p, shift: o } : p; };
/** the same in directions of the picture: a shift is turned along with what the part hangs on */
const movedIn = (F, pose, id, v) => { const [x, y] = T.turn(v.x, v.y, -angleOf(F, pose, F.byId.get(id).parent)); return moved(pose, id, x, y); };
/** wings that lost the body (or their own other half) in a pose: back to it */
function together(F, pose) {
  const { map } = T.placements(F.rig, pose);
  for (const w of [F.far, F.near]) {
    if (!w) continue;
    const gap = w.held && apart(map, w.id), bent = w.bends && apart(map, w.tip, [w.id]);
    if (gap) pose = movedIn(F, pose, w.id, gap);
    if (bent) pose = movedIn(F, pose, w.tip, bent);
  }
  return pose;
}
const still = () => ({ x: 0, y: 0, rot: {} });

/**
 * n frames of beating, the first one as drawn when `home`; up: how far it bobs; more(pose, i): the rest of the body. Everything stays above the ground:
 * hovering it rises as much as the wings need, flying all frames are equally higher.
 */
function flying(F, { n = 8, up, home, more = p => p }) {
  const { from } = F, at = i => from + i * F.fast * 8 / n, slow = i => from + i * 8 / n, want = Array.from({ length: n }, (_, i) => up * (Math.cos(from * Math.PI / 4) - Math.cos(slow(i) * Math.PI / 4)));
  const heights = need => { const high = home ? 0 : Math.max(0, ...need.map((v, i) => v - want[i])), y = want.map((v, i) => Math.max(v + high, need[i])); return { y, jump: home ? Math.max(...y.map((v, i) => v - Math.max(0, want[i]))) : high }; };
  // as far down as it can without having to rise much for it
  let amp = 1;
  for (; amp > 0.4; amp -= 0.15) { const { jump } = heights(want.map((_, i) => { let l = -Infinity; if (i || !home) wingsAt(F, still(), at(i), { amp, low: y => { l = Math.max(l, y); } }); return Math.max(0, Math.ceil(l) - 1 - F.ground); })); if (jump <= (home ? 0.05 : 0.14) * F.H + 1) break; }
  const poses = want.map((_, i) => (home && !i ? still() : more(wingsAt(F, still(), at(i), { amp }), i, slow(i) * Math.PI / 4))), { y } = heights(poses.map(p => lowestOf(F.rig, p) - F.ground));
  return poses.map((p, i) => (home && !i ? p : lifted(p, y[i])));
}

/** head, tail and legs go along a bit late. go: 0 = hovering, 1 = flying forward */
function dangling(F, pose, phi, go) {
  const big = F.H >= 36, late = Math.sin(phi - 0.8);
  if (F.legs) pose = turned(pose, "legs", go * clamp(140 - F.legs.dir, 0, 55) + (big ? 5 * late : 0));
  if (F.tail && F.tail.len > 6) pose = turned(pose, "tail", (big ? 6 : 4) * late);
  if (F.head && late > 0.5) pose = moved(pose, "head", 0, 1);
  return pose;
}
/** the pose as high as it should be, and higher if something would be below the ground */
const above = (F, pose, up) => lifted(pose, Math.max(Math.round(up), lowestOf(F.rig, pose) - F.ground));

const winged = {
  idle(F) {
    if (F.hold === "folded") return { fps: 6, loop: true, frames: perched(F) };
    return { fps: 10, loop: true, frames: flying(F, { up: Math.max(1, 0.03 * F.H), home: true, more: (p, i, phi) => dangling(F, p, phi, 0) }) };
  },
  walk(F) { return { fps: 12, loop: true, frames: flying(F, { up: Math.max(1, 0.04 * F.H), home: false, more: (p, i, phi) => dangling(F, p, phi, 1) }) }; },
  /** back and up, wings high; down at it with the wings swept back, claws and beak or sting in front (hit: frame 7); up and back again */
  swing(F) {
    const far = 0.5 * Math.min(F.W, 1.5 * F.H), high = 0.26 * F.H, big = F.H >= 40, bite = clamp(0.05 * F.H, 1, 5);
    const K = [null, [-0.06, 0.35, 7, 0, 0], [-0.17, 0.8, 0, -6, -0.6], [-0.2, 1, 0, -9, -1], [0.12, 0.8, 1, 8, 0.4], [0.58, 0.3, 2, 14, 1], [1, 0.02, 1, 12, 1.4], [1.02, 0.04, 0, 4, 1.2], [0.74, 0.3, 4, 0, 0], [0.36, 0.42, 6, 0, 0], [0.09, 0.2, 7, 0, 0]];
    return { fps: 14, loop: false, frames: K.map((k, i) => {
      if (!k) return still();
      const [x, up, f, tilt, reach] = k;
      let p = wingsAt(F, big && tilt ? turned(still(), "body", tilt) : still(), f, {});
      p.x = Math.round(x * far);
      if (F.head) p = moved(p, "head", reach * bite, reach > 0 ? 0.4 * reach * bite : 0);
      // claws forward, a sting that hangs down too
      if (F.legs) p = turned(p, "legs", i >= 4 && i <= 7 ? -Math.max(0, Math.min(50, F.legs.dir - 35)) : i > 7 ? 25 : 0);
      if (F.tail) p = turned(p, "tail", F.tail.dir > 55 && F.tail.dir < 150 ? (i >= 5 && i <= 7 ? -0.6 * (F.tail.dir - 15) : i === 4 ? -15 : i === 2 || i === 3 ? 14 : 0) : i >= 4 && i <= 6 ? -8 : 0);
      return above(F, p, up * high);
    }) };
  },
  /** thrown back, the wings give way, it turns over while it falls, hits the ground, bounces once and lies on its back with the wings flat on the floor */
  death(F) {
    const end = lying(F), high = 0.2 * F.H, back = -0.12 * Math.min(F.W, 1.5 * F.H);
    // how far it turned, x, height, how much the wings lie flat, ground
    const K = [[0.04, 0.3, 0.5, 0], [0.14, 0.6, 0.95, 0], [0.34, 0.8, 1, 0], [0.6, 0.95, 0.7, 0], [0.85, 1, 0.25, 0], [1, 1, 0, 0.2], [1, 1.04, 0.22, 0.4], [1, 1.08, 0, 0.75], [1, 1.08, 0, 1], [1, 1.08, 0, 1]];
    return { fps: 11, loop: false, frames: K.map(([t, x, up, flat], i) => {
      const a = big90(end * t, F.H >= 30 ? 1 : 15), down = i === 5 || i >= 7;
      let p = turned(still(), "body", a);
      p.x = Math.round(x * back);
      if (F.eyes && i >= 4) p.size = { eyes: closed(F, 1) };
      if (F.legs) p = turned(p, "legs", i < 5 ? 18 * t : -20);
      if (i >= 5) for (const id of ["tail", "head"]) if (F[id]) p = limp(F, p, id, down ? 1 : 0.6);
      p = fallen(F, p, flat);
      // the body itself lies on the ground, not on a wing: a wing that would be under it is moved up
      const low = Math.max(...["body", "head", "tail", "legs"].map(id => lowOf(F, p, id))), floor = F.ground - low, sink = [0, 0.05, 0.2, 0.5, 0.82][i] ?? 1, y = down ? floor : Math.min(floor, Math.round((1 - sink) * -up * high + sink * (floor - up * high)));
      p = { ...p, y: p.y + y };
      for (const w of [F.near, F.far]) if (w) { const under = Math.max(lowOf(F, p, w.id), w.tip ? lowOf(F, p, w.tip) : -Infinity) - F.ground; if (under > 0) p = movedOn(F, p, w.id, 0, -under); else if (flat > 0.6 && under < 0) p = movedOn(F, p, w.id, 0, Math.min(-under, Math.round(0.2 * F.H))); }
      return T.notUnder(F.rig, together(F, p));
    }) };
  }
};
/** how far it has to turn over backwards to lie on its back along the ground: its long side, from the tail to the head, ends pointing back */
function lying(F) {
  const all = [...F.body.all, ...(F.head ? F.head.all : []), ...(F.tail && F.tail.n > 0.4 * F.body.n ? F.tail.all : [])], n = all.length, mx = all.reduce((s, p) => s + p.x, 0) / n, my = all.reduce((s, p) => s + p.y, 0) / n;
  let xx = 0, yy = 0, xy = 0;
  for (const p of all) { xx += (p.x - mx) ** 2; yy += (p.y - my) ** 2; xy += (p.x - mx) * (p.y - my); }
  const d = Math.hypot(xx - yy, 2 * xy), long = (xx + yy + d) / Math.max(1e-6, xx + yy - d);
  if (long < 1.5) return -90;   // (a ball)
  let a = Math.atan2(2 * xy, xx - yy) / 2 / RAD;   // … of the long side, −90 … 90: forward or up is where the head is
  if (F.head && (F.head.e.x - F.body.a.x) * Math.cos(a * RAD) + (F.head.e.y - F.body.a.y) * Math.sin(a * RAD) < 0) a = wrap(a + 180);
  let end = -180 - a;
  while (end <= -270) end += 360;
  while (end > -45) end -= 360;
  if (end < -270) end = -90;
  for (const q of [-90, -180]) if (Math.abs(end - q) < 12) end = q;
  return Math.round(end);
}
const big90 = (a, step) => Math.round(a / step) * step;
const lowOf = (F, pose, id) => { const m = F.has(id) && T.placements(F.rig, pose).map.get(id); return m && m.spr.w ? m.y + m.spr.h - 1 : -Infinity; };
/** a part moved in directions of the screen, whatever its parent is turned by */
function movedOn(F, pose, id, x, y) { const [a, b] = T.turn(x, y, -angleOf(F, pose, F.byId.get(id).parent)); const { [id]: s = {}, ...o } = pose.shift || {}; return { ...pose, shift: { ...o, [id]: { x: Math.round(1000 * ((s.x || 0) + a)) / 1000, y: Math.round(1000 * ((s.y || 0) + b)) / 1000 } } }; }
/** tail or head of one that lies there: sinks towards the ground (its far end down to it, at most a quarter turn) */
function limp(F, pose, id, k) {
  const w = F[id], now = wrap(w.dir + angleOf(F, pose, "body")), to = Math.abs(now) > 90 ? 180 - 12 : 12, d = clamp(wrap(to - now), id === "head" ? -24 : -60, id === "head" ? 24 : 60);
  return turned(pose, id, Math.abs(d) < 4 ? 0 : k * d);
}
/** wings of one that falls or lies: first the air holds them up, then (flat → 1) they sink to both sides and lie on the floor */
function fallen(F, pose, flat) {
  for (const w of [F.far, F.near]) {
    if (!w) continue;
    const left = w === F.far, up = left ? -112 : -70, side = left ? -180 : 0, dir = up + (side + (left ? -8 : 8) - up) * flat, l = 0.95 - 0.12 * flat, b = 0.85 - 0.55 * flat, inner = laid(w, dir, l, b), outer = laid(w, dir + (left ? 1 : -1) * 18 * (1 - 2 * flat) * (flat < 1 ? 1 : 0.4), l, b);
    pose = shape(F, pose, w.id, w.tip ? inner : mean2(inner, outer));
    if (w.tip) pose = shape(F, pose, w.tip, outer);
  }
  return pose;
}

/** eyes shut; the lid of a big eye that goes as far as the edge of the body is shorter than the eye, or it would stick out */
const closed = (F, shut) => { const e = F.byId.get("eyes"), cut = e.w > 0.4 * F.byId.get(F.has("head") && F.head ? "head" : "body").w ? Math.round(0.35 * e.w) : 0; return shut === 1 && cut ? { shut, w: -cut } : { shut }; };

/** standing on its feet with folded wings: it breathes, the head looks up, the tail twitches */
function perched(F) {
  const a = F.H >= 70 ? 2 : 1, rests = F.tail && Math.max(...F.tail.all.map(q => q.y)) > F.ground - a;   // the tail touches the ground too
  return [0, 1, 1, 1, 0, 0, 0, 0].map((v, i) => {
    let p = still();
    if (!i) return p;
    // body and everything on it one pixel down, the legs stay
    if (v && F.legs) { p.y = a; p = moved(p, "legs", 0, -a); if (rests) p = moved(p, "tail", 0, -a); }
    if (F.head) p = moved(p, "head", i === 5 || i === 6 ? 1 : 0, i === 4 ? a : 0);
    if (F.tail && F.tail.len > 5 && !rests) p = turned(p, "tail", i === 5 ? 7 : i === 6 ? -5 : 0);
    if (F.near && F.H >= 30 && (i === 2 || i === 3)) p = moved(p, "wing_front", 0, 1);
    return above(F, p, 0);
  });
}

// ── without wings: ghosts, jellyfish, floating eyes ──

/**
 * x, up, lean (its top forward), back, tip (what trails goes back: its upper half, its end), wave, waveTip (the same for something that streams straight back,
 * where it can only go up and down) in pixels, w, h, long (times as wide, as high, what trails as long as drawn), shut: the eyes; up null: lies on the ground, or is still lift pixels above it
 */
function floats(F, { x = 0, up = 0, w = 1, h = 1, lean = 0, back = 0, tip = back, long = 1, shut = 0, wave = back, waveTip = tip, lift = 0 }) {
  const size = {}, B = F.byId.get("body"), part = (id, kx, ky, l) => { const p = F.byId.get(id), s = trim({ w: 2 * Math.round(p.w * (kx - 1) / 2), h: Math.max(1, Math.round(p.h * ky)) - p.h, lean: Math.round(l) }); if (s) size[id] = s; };
  part("body", w, h, lean);
  // (the joint of a trail is at its top: leaning its top forward = its end back)
  const c = F.trail && unit(F.trail.all.reduce((t, q) => t + q.x - F.trail.a.x, 0), F.trail.all.reduce((t, q) => t + q.y - F.trail.a.y, 0)), midX = l => l.reduce((t, q) => t + q.x, 0) / l.length, level = c && Math.abs(c.y) < 0.6 && Math.abs(midX(F.trail.all) - midX(F.body.all)) > 0.35 * B.w;
  if (level) { const thin = 1 + (F.trail.wide > 6 ? 0.7 : 0) * (long - 1); part("trail", 1, thin, 0); if (F.trail.tip) part("trail_tip", 1, thin, 0); }
  else if (F.trail) { const two = F.trail.tip; part("trail", 1 + 0.8 * (w - 1), long, two ? 0.45 * back : back); if (two) part("trail_tip", 1 + 0.8 * (w - 1), long, 0.55 * tip); }
  if (F.eyes && shut) size.eyes = closed(F, shut);
  /** what trails lies beside the body, not under it */
  const beside = q => { const under = F.trail ? Math.max(lowOf(F, q, "trail"), lowOf(F, q, "trail_tip")) - F.ground : 0; return under > 0 || (under && !lift && !level) ? moved(q, "trail", 0, -under) : q; };
  let p = { x: Math.round(x), y: 0, rot: {} };
  // (shorter: a bit further under what it hangs on, or rounding leaves a gap)
  if (F.trail && !level && long < 0.95) { const u = long < 0.5 ? -2 : -1; p = moved(p, "trail", 0, u); if (F.trail.tip) p = moved(p, "trail_tip", 0, u); }
  if (Object.keys(size).length) p.size = size;
  // one that streams behind already: it goes up and down, and sinks when the body lies there
  if (level) {
    const s = Math.sign(c.x) || -1, l = F.trail.len, deg = v => clamp(Math.atan2(v, l) / RAD, -35, 35);
    if (up === null) { const q = { ...p, y: p.y + F.ground - lowOf(F, p, "body") - Math.round(lift) }, high = F.ground - T.placements(F.rig, q).map.get("trail").P.y - 1 - 0.3 * F.trail.wide, now = Math.asin(clamp(c.y, -1, 1)) / RAD, to = Math.asin(clamp(high / l, -0.2, 0.8)) / RAD; p = beside({ ...turned(p, "trail", s * (to - now)), y: q.y }); return T.notUnder(F.rig, p); }
    p = turned(p, "trail", -s * deg(0.45 * wave)); if (F.trail.tip) p = turned(p, "trail_tip", -s * deg(0.8 * (2 * waveTip - wave)));
  }
  if (up !== null) return above(F, p, up);
  // the body itself lies on the ground, and what hung from it is under and beside it, not a stand
  p = { ...p, y: F.ground - lowOf(F, p, "body") - Math.round(lift) };
  return T.notUnder(F.rig, beside(p));
}
const floating = {
  idle(F) {
    const a = Math.max(1, 0.035 * F.H), s = clamp(0.03 * F.H, 1, 4), n = 8;
    return { fps: 8, loop: true, frames: Array.from({ length: n }, (_, i) => { const t = 2 * Math.PI * i / n, w = late => Math.sin(t - late) + Math.sin(late); return i ? floats(F, { up: a * (1 - Math.cos(t)), lean: 0.7 * s * Math.sin(t), back: s * 1.1 * w(0.7), tip: s * 1.6 * w(1.3), h: 1 + 0.03 * Math.sin(t), long: 1 + 0.05 * Math.sin(t - 0.6) }) : still(); }) };
  },
  walk(F) {
    const a = Math.max(1, 0.04 * F.H), s = clamp(0.04 * F.H, 1, 5), l = F.trail ? F.trail.len : 0, n = 8;
    return { fps: 10, loop: true, frames: Array.from({ length: n }, (_, i) => { const t = 2 * Math.PI * i / n; return floats(F, { up: a * (1 - Math.cos(t)), lean: 0.1 * F.H + 0.5 * s * Math.sin(t), back: 0.3 * l + s * Math.sin(t - 0.7), tip: 0.4 * l + 1.5 * s * Math.sin(t - 1.5), wave: 1.6 * s * Math.sin(t - 0.7), waveTip: 2.4 * s * Math.sin(t - 1.5), long: 1 + 0.05 * Math.sin(t - 0.6) }); }) };
  },
  /** draws itself together and back, then rushes forward in one go (hit: frame 7), what hangs from it streaming behind */
  swing(F) {
    const far = 0.75 * Math.max(F.W, 0.5 * F.H), L = F.H, l = F.trail ? F.trail.len : 0;
    const K = [{}, { x: -0.06, up: 0.04, h: 0.96, lean: -0.04, back: -0.05 }, { x: -0.15, up: 0.1, h: 1.06, w: 0.95, lean: -0.12, back: -0.2 }, { x: -0.18, up: 0.12, h: 1.1, w: 0.92, lean: -0.15, back: -0.15 }, { x: 0.15, up: 0.1, h: 0.95, w: 1.08, lean: 0.12, back: 0.5 }, { x: 0.65, up: 0.05, h: 0.9, w: 1.14, lean: 0.22, back: 0.9 }, { x: 1, up: 0.03, h: 0.94, w: 1.1, lean: 0.2, back: 0.75 }, { x: 1.02, up: 0.03, h: 1.04, w: 1, lean: 0.06, back: 0.2, tip: 0.5 }, { x: 0.8, up: 0.06, h: 1.02, lean: -0.04, back: -0.2, tip: 0 }, { x: 0.42, up: 0.07, lean: -0.05, back: -0.3 }, { x: 0.12, up: 0.03, lean: -0.02, back: -0.12 }];
    return { fps: 14, loop: false, frames: K.map((k, i) => (i ? floats(F, { ...k, x: k.x * far, up: k.up * L, lean: k.lean * L, back: k.back * l, tip: (k.tip ?? k.back * 1.2) * l }) : still())) };
  },
  /** struck, then the air goes out of it: sinks to the ground and gets flat */
  death(F) {
    const b = F.byId.get("body"), tail = v => (F.trail ? F.trail.len : 0) * v;
    // an eyeball is firmer: it drops, bounces once, and only gives way a little
    const e = F.eyes && F.byId.get("eyes"), hem = F.byId.get("trail"), cloth = F.trail && F.trail.u.y > 0.6 && hem.w > 0.6 * b.w && F.trail.all.length > 0.7 * hem.w * hem.h * (F.trail.tip ? 1.6 : 1);
    if (e && !cloth && ((e.h > 0.22 * b.h && e.w < 1.4 * e.h) || (e.h > 0.3 * b.h && e.w > 0.4 * b.w)) && Math.abs(Math.log(b.w / b.h)) < 0.25) return { fps: 11, loop: false, frames: [[0.06, 1, 1], [0.1, 1.04, 0.97], [0.06, 1.04, 0.97], [0.02, 1, 1], [0, 1.06, 0.95], [null, 0.76, 1.16], [0.05, 1.04, 0.98], [null, 0.84, 1.1], [null, 0.7, 1.15], [null, 0.7, 1.15]].map(([up, h, w], i) => floats(F, { up: up === null ? null : i === 6 ? up * F.H - Math.max(0, F.ground + 1 - F.low) : i > 2 ? up * F.H - (i - 2) / 3 * Math.max(0, F.ground + 1 - F.low) : up * F.H, h, w, x: -0.04 * F.W * Math.min(3, i + 1), long: i === 6 ? 0.5 : i > 4 ? 0.3 : i > 2 ? 0.8 : 1, back: tail([-0.2, -0.1, 0.1, 0.2, 0.2][i] || 0), shut: i > 1 ? 1 : 0 })) };
    const K = [{ x: -0.05, up: 0.05, h: 1.04, lean: -0.1, back: -0.15 }, { x: -0.09, up: 0.07, h: 1.06, lean: -0.13, back: 0.1, shut: 1 }, { x: -0.1, up: 0.02, h: 0.98, long: 0.85, lean: -0.05, back: 0.2, shut: 1 }, { h: 0.9, w: 1.04, long: 0.6, back: 0.1 }, { h: 0.72, w: 1.1, long: 0.38, lean: 0.05 }, { h: 0.5, w: 1.18, long: 0.25, lean: 0.03 }, { h: 0.33, w: 1.26, long: 0.18 }, { h: 0.24, w: 1.32, long: 0.14 }, { h: 0.2, w: 1.34, long: 0.12 }, { h: 0.2, w: 1.34, long: 0.12 }];
    return { fps: 10, loop: false, frames: K.map((k, i) => floats(F, { ...k, x: (k.x ?? -0.1) * F.W, up: i < 3 ? k.up * F.H : null, lift: ([0, 0, 0, 0.6, 0.22][i] || 0) * Math.max(0, F.ground + 1 - F.low), lean: (k.lean || 0) * F.H, back: (k.back || 0) * (F.trail ? F.trail.len : 0), shut: i < 3 ? k.shut : F.byId.get("body").h * k.h < 7 ? 2 : 1 })) };
  }
};

const TEMPLATES = ["walk", "idle", "swing", "death"];
function animationFor(rig, id) {
  if (!TEMPLATES.includes(id)) return null;
  const F = figureOf(rig);
  return F ? { id, ...(F.hold ? winged : floating)[id](beating(F)) } : { id, fps: 8, loop: id === "walk" || id === "idle", frames: [still(), still(), still(), still()] };
}
/** everything but the falling and the lying is in the air (one that stands on its feet stays there in 待机, which is allowed) */
const inAir = (id, i) => id !== "death" || i < 5 || i === 6;

export const flyer = kind({
  id: "flyer", name: "会飞的", about: "蝙蝠、鸟、虫子、会飞的眼睛（有翅膀），幽灵、水母（没翅膀、飘着的）", pieces: "身体、头、翅膀、尾巴、腿 / 爪子、下摆 / 触手、眼睛",
  root: "body", parts: PARTS, joints: JOINTS, hands: false, net,
  ready, note: () => (broken ? "认部件用的数据（flyer-weights.js）没加载上或者坏了，这次是按简单的办法分的，容易分错，请自己检查一遍" : null), cutVersion: () => (broken ? 1 : 2),
  templates: [["walk", "往前飞"], ["idle", "待机（停在空中）"], ["swing", "扑过去"], ["death", "掉下来"]],
  fields: { body: ["size"], wing_front: ["size"], wing_front_tip: ["size"], wing_back: ["size"], wing_back_tip: ["size"], tail: ["size"], trail: ["size"], trail_tip: ["size"], eyes: ["size", "shut"] },
  version: 2, templateVersion: 1,
  guessJoints, guessLabels, rigFromLabels, checkCut, animationFor, looksLike, inAir
});
