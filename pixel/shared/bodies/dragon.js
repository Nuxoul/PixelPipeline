/**
 * 龙: dragons, wyverns, griffins, winged horses: what has legs AND wings, seen from the side, looking right. What a kind of body has to give: docs/体型-接口约定.md.
 *
 * Parts: the trunk in two halves (body is the root and turns at the hips, chest bends in the back), a neck of two pieces, head with everything that grows on it, jaw, a tail of three pieces, four legs
 * of two pieces, two wings of two pieces: wing_* = the arm from the shoulder to the bend, wing_*_tip = the fingers and all of the membrane (or the long feathers), which turns at the bend.
 * `_front` = the near side, `_back` = the far side. Any part may be missing: a wyvern has no fore legs, a winged horse no jaw.
 *
 * The actions are in dragon-moves.js.
 */
import { clamp, pt, look, beside, around, islands, spanOf, segDist, outlines, tidy, realSize, times, shrunk, blownUp, hullOf, inHull, boxOf, limbRadius, pictureOf, turnedCopy, assemble, restMatch } from "../cut.js";
import { seerOf } from "../seer.js";
import { poseTools as T } from "../rig.js";
import { kind } from "./kind.js";
import { outlineOf } from "./beast.js";
import { outlineOf as roughly, likeness } from "./flyer.js";
import { animationFor, inAir, templates, fields } from "./dragon-moves.js";

// ─── parts and joints ──────────────────────────────────────────────────────────

// (labels are stored as numbers: new parts only at the end)
const PARTS = [
  { id: "body", name: "身子后半", color: "#e0524a", parent: null, z: 5 },
  { id: "chest", name: "前胸", color: "#b5651d", parent: "body", z: 5.2 },
  { id: "neck", name: "脖子下段", color: "#f06595", parent: "chest", z: 5.6 },
  { id: "neck_top", name: "脖子上段", color: "#ffa8c5", parent: "neck", z: 5.7 },
  { id: "head", name: "头", color: "#ffd43b", parent: "neck_top", z: 9 },
  { id: "jaw", name: "下巴", color: "#a61e4d", parent: "head", z: 8.8 },
  { id: "tail", name: "尾巴根", color: "#3b5bdb", parent: "body", z: 4 },
  { id: "tail_mid", name: "尾巴中段", color: "#7c9cff", parent: "tail", z: 3.9 },
  { id: "tail_tip", name: "尾巴尖", color: "#c5d5ff", parent: "tail_mid", z: 3.8 },
  { id: "fore_upper_front", name: "近侧前大腿", color: "#f76707", parent: "chest", z: 6.6 },
  { id: "fore_lower_front", name: "近侧前小腿", color: "#ffc078", parent: "fore_upper_front", z: 6.4 },
  { id: "fore_upper_back", name: "远侧前大腿", color: "#1f9e89", parent: "chest", z: 1.5 },
  { id: "fore_lower_back", name: "远侧前小腿", color: "#7fe0c8", parent: "fore_upper_back", z: 1.4 },
  { id: "hind_upper_front", name: "近侧后大腿", color: "#2f9e44", parent: "body", z: 6.2 },
  { id: "hind_lower_front", name: "近侧后小腿", color: "#b2f2bb", parent: "hind_upper_front", z: 6 },
  { id: "hind_upper_back", name: "远侧后大腿", color: "#7a4fd0", parent: "body", z: 2.5 },
  { id: "hind_lower_back", name: "远侧后小腿", color: "#c9a6ff", parent: "hind_upper_back", z: 2.4 },
  { id: "wing_front", name: "近侧翅膀", color: "#0c8599", parent: "chest", z: 7.2 },
  { id: "wing_front_tip", name: "近侧翅膀尖", color: "#66d9e8", parent: "wing_front", z: 7.1 },
  { id: "wing_back", name: "远侧翅膀", color: "#5c636a", parent: "chest", z: 0.7 },
  { id: "wing_back_tip", name: "远侧翅膀尖", color: "#b8bfc6", parent: "wing_back", z: 0.6 }
];
const SIDES = [["front", "近侧"], ["back", "远侧"]];
const JOINTS = [
  { id: "rump", name: "胯（全身的根）", part: "body", at: "胯（全身的根）" }, { id: "back", name: "腰背", part: "chest", at: "腰背" },
  { id: "neck", name: "脖子根", part: "neck", at: "脖子根" }, { id: "neck_top", name: "脖子中间", part: "neck_top", at: "脖子中间" }, { id: "head", name: "后脑", part: "head", at: has => (has("neck_top") || has("neck") ? "后脑" : "脖子") }, { id: "jaw", name: "嘴角", part: "jaw", at: "嘴角" },
  { id: "tail", name: "尾巴根", part: "tail", at: "尾巴根" }, { id: "tail_mid", name: "尾巴前段和中段之间", part: "tail_mid", at: "尾巴弯的地方" }, { id: "tail_tip", name: "尾巴中段和尖之间", part: "tail_tip", at: "尾巴尖的根" },
  ...SIDES.flatMap(([s, n]) => [
    { id: `shoulder_${s}`, name: `${n}肩`, part: `fore_upper_${s}`, at: "肩" }, { id: `knee_${s}`, name: `${n}前膝`, part: `fore_lower_${s}`, at: "前膝" },
    { id: `hip_${s}`, name: `${n}胯`, part: `hind_upper_${s}`, at: "胯" }, { id: `hock_${s}`, name: `${n}后脚跟`, part: `hind_lower_${s}`, at: "后脚跟" }
  ]),
  ...SIDES.flatMap(([s, n]) => [{ id: `wing_${s}`, name: `${n}翅根`, part: `wing_${s}`, at: "翅根" }, { id: `wing_${s}_tip`, name: `${n}翅膀折的地方`, part: `wing_${s}_tip`, at: "翅膀折的地方" }])
];
const N = PARTS.length, L = Object.fromEntries(PARTS.map((p, i) => [p.id, i + 1])), Z = [-1, ...PARTS.map(p => p.z)], NONE = Object.freeze(Object.fromEntries(JOINTS.map(j => [j.id, null])));
/** the four legs: their parts, and their joints from top to bottom (the foot isn't a joint of the rig, only the net says where it is) */
const LEGS = ["fore", "hind"].flatMap(p => SIDES.map(([s]) => ({ id: `${p}_${s}`, pair: p, side: s, up: `${p}_upper_${s}`, lo: `${p}_lower_${s}`, top: `${p === "fore" ? "shoulder" : "hip"}_${s}`, mid: `${p === "fore" ? "knee" : "hock"}_${s}`, foot: `${p === "fore" ? "hand" : "foot"}_${s}` })));
/** what the net finds: the joints of the rig that can't be measured on the parts, and the feet */
const net = seerOf({ type: "dragon", parts: PARTS.map(p => p.id), joints: ["rump", "back", "neck", "neck_top", "head", "jaw", "tail", ...SIDES.flatMap(([s]) => ["shoulder", "knee", "hand", "hip", "hock", "foot"].map(j => `${j}_${s}`)), ...SIDES.flatMap(([s]) => [`wing_${s}`, `wing_${s}_tip`])], fit: "all", file: new URL("./dragon-weights.js", import.meta.url).href });
let loading = null, blind = false;
const ready = file => (loading ||= net.wake(file).catch(err => { console.error("龙：自动分部件的数据没加载上：", err?.message || err); blind = true; }));
const mean = l => l.reduce((a, b) => a + b, 0) / Math.max(1, l.length), mid = l => l.slice().sort((a, b) => a - b)[l.length >> 1], far = (a, b) => (a && b ? Math.hypot(a.x - b.x, a.y - b.y) : a || b ? Infinity : 0);

// ─── what is where ─────────────────────────────────────────────────────────────

/** what the net is asked about: where trunk, neck and tail are cut is measured afterwards, and so are the knees */
const GROUPS = [["body", "chest"], ["neck", "neck_top"], ["head"], ["jaw"], ["tail", "tail_mid", "tail_tip"], ...LEGS.map(l => [l.up, l.lo]), ["wing_front"], ["wing_front_tip"], ["wing_back"], ["wing_back_tip"]].map(g => g.map(id => L[id] - 1));
const TRUNK = 0, NECK = 1, HEAD = 2, JAW = 3, TAIL = 4, LEG = 5, ARM = 9, SKIN = 10, ARM2 = 11, SKIN2 = 12, G = GROUPS.length;
const LOW = 0.5, GROUP_OF = new Int8Array(N + 1);
GROUPS.forEach((ids, g) => ids.forEach(c => { GROUP_OF[c + 1] = g; }));

const known = new WeakMap();
/** everything found in a picture (kept, the page asks again and again) or null: { M, x, y }: the figure without empty margins and where it lies in the picture */
function found(frame) {
  let m = known.get(frame.rgba);
  if (!m || m.w !== frame.w || m.h !== frame.h || m.blind !== blind) {
    const P = look(frame); m = { w: frame.w, h: frame.h, blind, M: null, x: 0, y: 0 };
    if (P.x1 >= 0) {
      let f = frame; const w = P.x1 - P.x0 + 1, h = P.y1 - P.y0 + 1;
      if (w < frame.w || h < frame.h) { f = { w, h, rgba: new Uint8ClampedArray(w * h * 4) }; for (let y = 0; y < h; y++) f.rgba.set(frame.rgba.subarray(((y + P.y0) * frame.w + P.x0) * 4, ((y + P.y0) * frame.w + P.x1 + 1) * 4), y * w * 4); m.x = P.x0; m.y = P.y0; }
      m.M = see(f === frame ? P : look(f));
    }
    known.set(frame.rgba, m);
  }
  return m.M ? m : null;
}
/**
 * One answer of the net depends a little on where the picture lies on its 64 places and how light it is, more so for a picture drawn in another way than what it learned from. So it looks twice, the second time with some empty
 * margin around the figure, and the mean counts (more looks were hardly better, other light not at all). VIEWS: [margin as a share of the longer side, exponent of the light]
 */
const VIEWS = [[0, 1], [0.04, 1]];
function looked(P) {
  const p = new Float32Array(P.n * N), sum = Object.fromEntries(net.joints.map(id => [id, { x: 0, y: 0, w: 0, sure: 0 }])), long = Math.max(P.w, P.h);
  for (const [margin, light] of VIEWS) {
    const d = Math.round(margin * long), w = P.w + 2 * d, h = P.h + d, rgba = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < P.n; i++) { const o = ((((i / P.w) | 0) + d) * w + d + i % P.w) * 4, q = i * 4; for (let k = 0; k < 3; k++) rgba[o + k] = light === 1 ? P.rgba[q + k] : 255 * (P.rgba[q + k] / 255) ** light; rgba[o + 3] = P.rgba[q + 3]; }
    const V = look({ w, h, rgba }); V.dark = new Uint8Array(w * h); for (let i = 0; i < P.n; i++) if (P.dark[i]) V.dark[(((i / P.w) | 0) + d) * w + d + i % P.w] = 1;
    const a = net.lookAt(V);
    for (let i = 0; i < P.n; i++) if (P.op[i]) { const o = ((((i / P.w) | 0) + d) * w + d + i % P.w) * N; for (let c = 0; c < N; c++) p[i * N + c] += a.p[o + c] / VIEWS.length; }
    for (const id of net.joints) { const j = a.joints[id], s = sum[id], g = j.sure + 0.01; s.x += g * (j.x - d); s.y += g * (j.y - d); s.w += g; s.sure += j.sure / VIEWS.length; }
  }
  return { p, joints: Object.fromEntries(net.joints.map(id => [id, { x: sum[id].x / sum[id].w, y: sum[id].y / sum[id].w, sure: sum[id].sure }])) };
}
function see(P) {
  const seen = blind ? measured(P) : looked(P), { n } = P, g = new Float32Array(n * G);
  for (let i = 0; i < n; i++) if (P.op[i]) GROUPS.forEach((ids, k) => { for (const c of ids) g[i * G + k] += seen.p[i * N + c]; });
  const M = { P, seen, g, ground: P.y1 + 1 }, at = Object.fromEntries(net.joints.map(id => [id, { x: clamp(seen.joints[id].x, P.x0, P.x1 + 1), y: clamp(seen.joints[id].y, P.y0, P.y1 + 1) }]));
  M.q = agreed(P, g); M.of = grouped(M, M.q); armsOut(M, M.of, at); neckDown(M, M.of, at); tailUp(M, M.of, at);
  M.at = at; M.J = {};
  M.lab = labelled(M, M.of, at, null, M.J);
  return M;
}

/**
 * The net says for every pixel by itself how likely each part is. Most of a dragon has one colour, so what is likely must not flow over the same colour without end (settle() of cut.js, for people in clothes): here every
 * pixel keeps what the net said about it and its neighbours vote, the ones of the same colour more than the ones behind a line. So the border between two parts is short, and goes along a line of the drawing if there is one near.
 */
function agreed(P, p) {
  const { w, n, op, dark, rgba } = P, u = new Float32Array(n * G), right = new Float32Array(n), down = new Float32Array(n);
  const pull = (i, j) => {
    if (!op[i] || !op[j]) return 0;
    if (dark[i] !== dark[j]) return 0.15;
    const d = Math.hypot(rgba[i * 4] - rgba[j * 4], rgba[i * 4 + 1] - rgba[j * 4 + 1], rgba[i * 4 + 2] - rgba[j * 4 + 2]);
    return 0.3 + 1.5 * Math.exp(-((d / 40) ** 2));
  };
  for (let i = 0; i < n; i++) { if (i % w < w - 1) right[i] = pull(i, i + 1); if (i + w < n) down[i] = pull(i, i + w); if (op[i]) for (let k = 0; k < G; k++) u[i * G + k] = Math.log(p[i * G + k] + 1e-4); }
  let a = p.slice(), b = new Float32Array(n * G);
  for (let round = 0; round < 14; round++) {
    for (let i = 0; i < n; i++) if (op[i]) {
      const l = i % w ? right[i - 1] : 0, r = right[i], t = i >= w ? down[i - w] : 0, d = down[i], o = i * G;
      let top = -Infinity, s = 0;
      for (let k = 0; k < G; k++) { let v = u[o + k]; if (l) v += l * a[o - G + k]; if (r) v += r * a[o + G + k]; if (t) v += t * a[o - w * G + k]; if (d) v += d * a[o + w * G + k]; b[o + k] = v; if (v > top) top = v; }
      for (let k = 0; k < G; k++) s += b[o + k] = Math.exp(b[o + k] - top);
      for (let k = 0; k < G; k++) b[o + k] /= s;
    }
    [a, b] = [b, a];
  }
  return a;
}

/** which group every pixel belongs to: the most likely one, but every group is one piece with something to show for itself */
function grouped(M, q) {
  const { P } = M, { n } = P, of = new Int8Array(n).fill(-1), off = new Set(), like = (i, g) => q[i * G + g];
  const best = i => { let b = 0, bv = -1; for (let g = 0; g < G; g++) if (!off.has(g) && like(i, g) > bv) { bv = like(i, g); b = g; } return b; };
  let all = 0;
  const size = new Array(G).fill(0);
  for (let i = 0; i < n; i++) if (P.op[i]) { of[i] = best(i); size[of[i]]++; all++; }
  const least = [0, 0.006, 0, 0.0025, 0.003, 0.004, 0.004, 0.004, 0.004, 0.006, 0.006, 0.003, 0.003].map(v => Math.max(2, v * all));
  size.forEach((s, g) => { if (s && g !== TRUNK && s < least[g]) off.add(g); });
  // (an arm without its skin is a far wing seen from its edge; a near wing without an arm is all skin)
  if (off.size) for (let i = 0; i < n; i++) if (of[i] >= 0 && off.has(of[i])) of[i] = best(i);
  // a piece away from the rest of its group goes to what it touches. (What is far away behind others may look out in several places)
  const loose = g => (g === TRUNK ? 0.12 : g === ARM2 || g === SKIN2 ? 0.12 : 0.4);
  for (let round = 0; round < 4; round++) {
    const list = islands(P, of), most = new Map();
    for (const a of list) most.set(a.v, Math.max(most.get(a.v) || 0, a.px.length));
    let moved = false;
    for (const a of list) {
      if (a.px.length === most.get(a.v) || a.px.length > loose(a.v) * most.get(a.v)) continue;
      const near = new Map();
      for (const i of a.px) for (const j of around(P, i, 1)) if (of[j] >= 0 && of[j] !== a.v) near.set(of[j], (near.get(of[j]) || 0) + 1);
      if (!near.size) continue;
      const to = [...near].map(([g, c]) => [g, mean(a.px.map(i => M.g[i * G + g])) + 0.3 * c / a.px.length]).sort((x, y) => y[1] - x[1])[0][0];
      for (const i of a.px) of[i] = to;
      moved = true;
    }
    if (!moved) break;
  }
  return of;
}

/**
 * The arm of a wing goes from the shoulder to the bend, and the net often sees only the thick half of it. Where it ends before the bend it goes on along the cheapest way there: over pixels of its colour, not over
 * lines, as wide as it is, up to the lines at its sides.
 */
function armsOut(M, of, at) {
  const { P } = M, { w, n, rgba, dark } = P;
  for (const [a, b, id] of [[ARM, SKIN, "wing_front"], [ARM2, SKIN2, "wing_back"]]) {
    const arm = [], skin = []; for (let i = 0; i < n; i++) if (of[i] === a) arm.push(i); else if (of[i] === b) skin.push(i);
    const bend = at[`${id}_tip`], long = far(at[id], bend), off = (i, p) => Math.hypot(i % w + 0.5 - p.x, ((i / w) | 0) + 0.5 - p.y);
    // (a near wing always has one: if none is seen, it starts where the skin comes next to the shoulder)
    if (a === ARM && arm.length < 4 && skin.length >= 8 && long >= 6) { const first = Math.min(...skin.map(i => off(i, at[id]))), r = first + Math.max(1.5, 0.03 * P.H); for (const i of skin) if (off(i, at[id]) <= r) arm.push(i); for (const i of arm) of[i] = a; const left = skin.filter(i => of[i] === b); skin.length = 0; for (const i of left) skin.push(i); }
    if (arm.length < 4 || skin.length < 8 || long < 6) continue;
    const gap = Math.min(...arm.map(i => off(i, bend)));
    if (gap < 0.1 * long + 1.5) continue;
    const lit = arm.filter(i => !dark[i]), col = [0, 1, 2].map(k => mid((lit.length > 3 ? lit : arm).map(i => rgba[i * 4 + k]))), unlike = i => Math.hypot(...[0, 1, 2].map(k => rgba[i * 4 + k] - col[k]));
    const thick = clamp(arm.length / Math.max(4, 2 * Math.max(...arm.map(i => off(i, at[id])))), 0.8, 0.06 * P.H + 1), goal = skin.reduce((m, i) => (off(i, bend) < off(m, bend) ? i : m));
    // the cheapest way (buckets, a step costs whole tenths)
    const cost = new Map(arm.map(i => [i, 0])), last = new Map(), bins = [arm.slice()], price = i => Math.round(3 + 14 * (1 - M.g[i * G + a] / (M.g[i * G + a] + M.g[i * G + b] + 1e-6)) + 0.35 * Math.min(60, unlike(i)) + (P.hasLines && dark[i] ? 22 : 0));
    for (let k = 0; k < bins.length && !(cost.get(goal) <= k); k++) for (const i of bins[k] || []) if (cost.get(i) === k) for (const j of around(P, i, 1)) if (of[j] === b) { const c = k + Math.round(price(j) * (Math.abs(i - j) === 1 || Math.abs(i - j) === w ? 1 : 1.4)); if (!(cost.get(j) <= c)) { cost.set(j, c); last.set(j, i); (bins[c] ||= []).push(j); } }
    if (!cost.has(goal)) continue;
    const way = []; for (let q = goal; last.has(q); q = last.get(q)) way.push(q);
    if (way.length > 2.2 * gap + 4) continue;
    // as wide as it is, up to the lines
    const grown = new Map(way.map(i => [i, 0])); let edge = way.filter(i => !(P.hasLines && dark[i]));
    for (let k = 1; k <= Math.ceil(1.2 * thick); k++) { const more = []; for (const i of edge) for (const j of beside(P, i)) if (of[j] === b && !grown.has(j)) { const line = P.hasLines && dark[j]; if (!line && unlike(j) > 45) continue; grown.set(j, k); if (!line) more.push(j); } edge = more; }
    for (const i of grown.keys()) of[i] = a;
  }
}

/**
 * Where the neck begins is a matter of taste for the net, and it likes it high; but a short stump of a neck can't reach out or lie down. So the neck is followed on from there down into the trunk, as wide as it is, along its front,
 * until the figure gets clearly wider there. Moves the joints `neck` and `neck_top` (the middle of the neck) with it.
 */
function neckDown(M, of, at) {
  const { P } = M, { w, h, n } = P, a = at.neck, m = at.neck_top, e = at.head, l1 = far(a, m), long = l1 + far(m, e);
  if (l1 < 3 || !of.includes(NECK)) return;
  const u = { x: (a.x - m.x) / l1, y: (a.y - m.y) / l1 }, v = { x: u.y, y: -u.x }, like = i => of[i] === NECK || of[i] === TRUNK || of[i] === LEG, spot = (t, s) => { const x = Math.floor(a.x + t * u.x + s * v.x), y = Math.floor(a.y + t * u.y + s * v.y); return x < 0 || y < 0 || x >= w || y >= h ? -1 : y * w + x; };
  /** from where to where the figure goes across at t, around s */
  const across2 = (t, s) => { let i = spot(t, s); if (i < 0 || !like(i)) return null; let lo = s, hi = s; while ((i = spot(t, hi + 0.5)) >= 0 && like(i)) hi += 0.5; while ((i = spot(t, lo - 0.5)) >= 0 && like(i)) lo -= 0.5; return { lo, hi, wide: hi - lo + 0.5 }; };
  const was = []; for (let t = -0.8 * l1; t <= -1; t += 1) { const q = across2(t, 0); if (q) was.push(q.wide); }
  if (was.length < 3) return;
  const wide = mid(was), runs = []; let s = 0;
  for (let t = 0; t <= Math.min(0.35 * long, 0.2 * P.H + 2); t += 0.5) { const q = across2(t, s); if (!q || q.wide > 1.2 * wide + 1) break; runs.push({ t, ...q }); s = q.hi - 0.5 * wide; }
  if (runs.length < 4) return;
  const stop = runs.at(-1), c = stop.hi - 0.5 * wide;
  for (let i = 0; i < n; i++) if (of[i] === TRUNK) { const x = i % w + 0.5 - a.x, y = ((i / w) | 0) + 0.5 - a.y, t = x * u.x + y * u.y, q = x * v.x + y * v.y, r = t < -0.25 * wide ? null : runs[clamp(Math.round(2 * t), 0, runs.length - 1)]; if (r && t <= stop.t && q <= r.hi + 1 && q >= r.hi - wide - 0.5) of[i] = NECK; }
  at.neck = { x: a.x + stop.t * u.x + c * v.x, y: a.y + stop.t * u.y + c * v.y };
  // the middle of the neck, along head, old middle, new base
  const l0 = far(e, m), l2 = far(m, at.neck), half = (l0 + l2) / 2, [p, q, k] = half <= l0 ? [e, m, half / (l0 || 1)] : [m, at.neck, (half - l0) / (l2 || 1)];
  at.neck_top = { x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k };
}

/** What of the trunk lies behind the root of the tail, as wide as the tail comes out there, is tail, if the net gives that any chance */
function tailUp(M, of, at) {
  const { P } = M, { w, n } = P, a = at.tail, px = []; for (let i = 0; i < n; i++) if (of[i] === TAIL) px.push(i);
  if (px.length < 12) return;
  const off = i => Math.hypot(i % w + 0.5 - a.x, ((i / w) | 0) + 0.5 - a.y), reach = Math.min(0.12 * P.H + 3, 0.4 * Math.max(...px.map(off))), near = px.filter(i => off(i) < 2 * reach), c = { x: mean(near.map(i => i % w + 0.5)), y: mean(near.map(i => ((i / w) | 0) + 0.5)) }, l = far(a, c);
  if (near.length < 8 || l < 2) return;
  const ux = (c.x - a.x) / l, uy = (c.y - a.y) / l, at2 = i => { const x = i % w + 0.5 - a.x, y = ((i / w) | 0) + 0.5 - a.y; return [x * ux + y * uy, y * ux - x * uy]; }, sides = near.map(i => at2(i)).filter(([t]) => t > 0).map(q => q[1]).sort((p, q) => p - q);
  if (sides.length < 8) return;
  const lo = sides[Math.floor(0.03 * sides.length)] - 1, hi = sides[Math.floor(0.97 * (sides.length - 1))] + 1;
  for (let i = 0; i < n; i++) if (of[i] === TRUNK && M.g[i * G + TAIL] > 0.1) { const [t, q] = at2(i); if (t > 0.5 && t < 2 * reach && q >= lo && q <= hi) of[i] = TAIL; }
}

/** Where a leg is cut at its knee: across the bones, not further from the joint than a third of the shorter half, where the net tells the halves apart best. → { x, y, nx, ny }: the point and the direction to the lower half */
function bendOf(M, px, leg, a, e, b) {
  const { P } = M, { w } = P, p = M.seen.p, u = Math.hypot(e.x - a.x, e.y - a.y) || 1, v = Math.hypot(b.x - e.x, b.y - e.y) || 1, up = L[leg.up] - 1, lo = L[leg.lo] - 1;
  let nx = (e.x - a.x) / u + (b.x - e.x) / v, ny = (e.y - a.y) / u + (b.y - e.y) / v;
  const l = Math.hypot(nx, ny) || 1;
  nx /= l; ny /= l;
  if (ny < 0.35) { nx = 0; ny = 1; }
  const at = i => (i % w + 0.5 - e.x) * nx + (((i / w) | 0) + 0.5 - e.y) * ny, reach = 0.3 * Math.min(u, v) + 0.6, s = px.map(i => ({ t: at(i), d: p[i * N + up] - p[i * N + lo] }));
  let best = 0, bv = Infinity;
  for (let t = -reach; t <= reach; t += 0.5) { let c = 0.6 * t * t / reach; for (const o of s) c += o.t < t ? Math.max(0, -o.d) : Math.max(0, o.d); if (c < bv) { bv = c; best = t; } }
  return { x: e.x + best * nx, y: e.y + best * ny, nx, ny };
}

/** Near and far leg of a pair (as for the beast). A near leg has nothing in front of it: where rows of it are missing between the belly and its foot, what is drawn there as the far one is part of the near one. And where only one leg can be seen, that is the near one */
function paired(M, was, at) {
  const { P } = M, { w, h, n } = P, of = was.slice(), single = [], pairs = [];
  for (const k of [0, 2]) {
    const l = LEGS[k], under = depthAt(P, of, at[l.top].x, 0.08 * (P.x1 - P.x0) + 1), rows = Array.from({ length: h }, () => [[], []]), a = LEG + k;
    for (let i = 0; i < n; i++) if (of[i] === a || of[i] === a + 1) rows[(i / w) | 0][of[i] - a].push(i);
    pairs.push({ a, l, rows, from: under ? under.low + 1 : 0 });
    // rows in which a leg stands by itself
    for (let y = under ? under.low + 2 : 0; y < h - 2; y++) for (const s of [0, 1]) { const r = rows[y][s], o = rows[y][1 - s]; if (r.length && r.at(-1) - r[0] === r.length - 1 && !o.some(i => Math.abs(i - r[0]) <= 1 || Math.abs(i - r.at(-1)) <= 1)) single.push(r.length); }
  }
  const thick = single.length > 5 ? mid(single) : 0;
  for (const { a, l, rows, from } of pairs) {
    const swap = r => { for (const i of r) of[i] = a; }, seen = rows.slice(from).filter(r => r[0].length || r[1].length), both = rows.filter(r => r[0].length && r[1].length).length, any = rows.filter(r => r[1].length).length, low = rows.findLastIndex(r => r[0].length), holes = rows.filter((r, y) => y >= from && y <= low && !r[0].length).length;
    if (!any) continue;
    if (both < 0.3 * any || (thick > 1 && holes > 0.12 * (low - from) && seen.filter(r => r[0].length + r[1].length > 1.34 * thick).length <= 0.12 * seen.length)) { for (const r of rows) swap(r[1]); continue; }
    if (!holes) continue;
    const t = mid(rows.slice(from, low + 1).map(r => r[0].length).filter(Boolean)) || 2;
    for (let y = from; y <= low; y++) if (!rows[y][0].length && rows[y][1].length) { const d = i => Math.min(segDist(i % w + 0.5, y + 0.5, at[l.top], at[l.mid]), segDist(i % w + 0.5, y + 0.5, at[l.mid], at[l.foot])), m = Math.min(...rows[y][1].map(d)); swap(rows[y][1].filter(i => d(i) <= m + 0.75 * t)); }
  }
  return of;
}

/** the lowest and highest row of the trunk around a column */
function depthAt(P, of, x, wide) {
  const { w, h } = P, tops = [], lows = [];
  for (let X = Math.max(0, Math.floor(x - wide)); X <= Math.min(w - 1, Math.floor(x + wide)); X++) { let a = -1, b = -1; for (let y = 0; y < h; y++) if (of[y * w + X] === TRUNK) { if (a < 0) a = y; b = y; } if (a >= 0) { tops.push(a); lows.push(b); } }
  return tops.length ? { top: mid(tops), low: mid(lows) } : null;
}

/** Groups → the part of every pixel. at: the joints as seen (or as they were moved by hand); own: the joints he moved, taken as they are; J: gets the joints as the parts have them */
function labelled(M, of, at, own, J) {
  const { P } = M, { n, w, H } = P, out = new Uint8Array(n); of = paired(M, of, at);
  const px = Array.from({ length: G }, () => []), here = id => own && id in own ? own[id] : undefined;
  for (let i = 0; i < n; i++) if (of[i] >= 0) px[of[i]].push(i);
  Object.assign(J, NONE);
  const put = (id, x, y) => { J[id] = here(id) !== undefined ? here(id) : pt(clamp(x, 0, P.w - 1), clamp(y, 0, P.h - 1)); return J[id]; };
  /** a point, moved onto the nearest of some pixels if it lies outside of them */
  const onto = (p, l) => { let b = p, bv = Infinity; for (const i of l) { const d = Math.hypot(i % w + 0.5 - p.x, ((i / w) | 0) + 0.5 - p.y); if (d < bv) { bv = d; b = { x: i % w + 0.5, y: ((i / w) | 0) + 0.5 }; } } return bv <= 1 ? p : b; };
  // ── the trunk: cut between hips and shoulders, rather behind the shoulders ──
  const fore = px[LEG].length + px[LEG + 1].length > 0, hi = at.hip_front, sh = fore ? at.shoulder_front : { x: Math.max(at.neck.x, at.back.x), y: at.back.y }, len = Math.max(4, sh.x - hi.x), ts = px[TRUNK].length ? spanOf(P, px[TRUNK]) : { x0: P.x0, x1: P.x1 };
  const seam = here("back") ? here("back").x : clamp(0.5 * (hi.x + 0.56 * len) + 0.5 * at.back.x, ts.x0 + 0.25 * (ts.x1 - ts.x0), ts.x0 + 0.75 * (ts.x1 - ts.x0)), deep = depthAt(P, of, seam, 0.1 * len + 1) || { top: P.y0, low: P.y1 }, D = Math.max(3, deep.low - deep.top + 1);
  M.D = Math.max(D, 0.1 * H); M.len = len;
  for (const i of px[TRUNK]) out[i] = i % w + 0.5 < seam ? L.body : L.chest;
  put("rump", at.rump.x, at.rump.y);
  put("back", seam, deep.top + 0.45 * D);
  for (const [g, id] of [[HEAD, "head"], [JAW, "jaw"], [ARM, "wing_front"], [SKIN, "wing_front_tip"], [ARM2, "wing_back"], [SKIN2, "wing_back_tip"]]) for (const i of px[g]) out[i] = L[id];
  if (px[HEAD].length) put("head", at.head.x, at.head.y);
  if (px[JAW].length) { const c = onto(at.jaw, px[JAW]); put("jaw", c.x, c.y); }
  // ── the neck: a long one in two pieces, cut straight across its middle line ──
  if (px[NECK].length) {
    const a = put("neck", at.neck.x, at.neck.y), e = px[HEAD].length ? at.head : null, long = e ? far(a, e) : 0, m = here("neck_top"), two = m || (m === undefined && long > Math.max(5, 0.07 * H));
    let c = null;
    if (two) { const q = m || onto(at.neck_top, px[NECK]), t = e || at.neck_top, u = { x: (t.x - q.x) / (far(t, q) || 1) + (q.x - a.x) / (far(q, a) || 1), y: (t.y - q.y) / (far(t, q) || 1) + (q.y - a.y) / (far(q, a) || 1) }, l = Math.hypot(u.x, u.y) || 1; c = { ...q, nx: u.x / l, ny: u.y / l }; put("neck_top", q.x, q.y); }
    for (const i of px[NECK]) out[i] = c && (i % w + 0.5 - c.x) * c.nx + (((i / w) | 0) + 0.5 - c.y) * c.ny > 0 ? L.neck_top : L.neck;
  }
  // ── the tail: three pieces of the same length, a short one two or one ──
  if (px[TAIL].length) {
    const root = put("tail", at.tail.x, at.tail.y), t = alongTail(P, px[TAIL], root), pieces = own ? 1 + (own.tail_mid !== null) + (own.tail_tip !== null) : t.long > Math.max(15, 0.3 * H) ? 3 : t.long > Math.max(7, 0.14 * H) ? 2 : 1, ids = ["tail_mid", "tail_tip"].slice(0, pieces - 1), cuts = ids.map((id, k) => (here(id) ? t.at(here(id)) : t.long * (k + 1) / pieces));
    px[TAIL].forEach((i, k) => { const p = cuts.filter(c => t.d[k] > c).length; out[i] = p ? L[ids[p - 1]] : L.tail; });
    ids.forEach((id, k) => { const c = px[TAIL].filter((i, q) => Math.abs(t.d[q] - cuts[k]) <= 1.5), s = spanOf(P, c.length ? c : px[TAIL]); put(id, s.cx, s.cy); });
  }
  // ── the wings: the arm turns at the shoulder, the rest at the bend. A far wing that can't be seen is behind the near one ──
  for (const [s, a, b] of [["front", ARM, SKIN], ["back", ARM2, SKIN2]]) {
    const id = `wing_${s}`, tip = `${id}_tip`;
    // (of some only the skin can be seen: it still hangs on the shoulder)
    // and an arm turns at its own end: a joint beside it would tear it off
    if (px[a].length || px[b].length) { const c = s === "front" && px[a].length ? onto(at[id], px[a].filter(i => !P.dark[i] || !P.hasLines)) : s === "back" && J.wing_front ? { x: clamp(at[id].x, J.wing_front.x - 0.03 * H, J.wing_front.x + 0.1 * H), y: clamp(at[id].y, J.wing_front.y - 0.12 * H, J.wing_front.y - 0.02 * H) } : at[id]; put(id, c.x, c.y); }
    if (px[b].length) put(tip, at[tip].x, at[tip].y);
  }
  if (J.wing_front && !J.wing_back && here("wing_back") === undefined) { const d = { x: clamp(at.wing_back.x - J.wing_front.x, 0, 0.12 * H), y: clamp(at.wing_back.y - J.wing_front.y, -0.06 * H, 0) }; put("wing_back", J.wing_front.x + d.x, J.wing_front.y + d.y); if (J.wing_front_tip) put("wing_back_tip", J.wing_front_tip.x + d.x, J.wing_front_tip.y + d.y); }
  else if (J.wing_back && !J.wing_back_tip && J.wing_front && J.wing_front_tip && here("wing_back_tip") === undefined) put("wing_back_tip", at.wing_back_tip.x, at.wing_back_tip.y);
  // ── the legs: upper and lower half. Very short ones are one piece ──
  const legs = LEGS.map((l, k) => ({ ...l, px: px[LEG + k], a: at[l.top], e: at[l.mid], b: at[l.foot] })), seen = legs.filter(l => l.px.length);
  for (const l of legs) { l.low = l.px.length ? spanOf(P, l.px) : null; if (l.low) { const rows = l.px.filter(i => ((i / w) | 0) >= l.low.y1 - 1); l.b = { x: clamp(l.b.x, Math.min(...rows.map(i => i % w)), Math.max(...rows.map(i => i % w)) + 1), y: l.low.y1 + 0.5 }; } }
  // The lower half is at least LOW of the height of a leg: with a paw on the ground the heel is low, and a foot alone is no half to walk with. The knee is then in the middle of the leg at that height
  for (const l of legs) if (l.px.length && l.e && here(l.mid) === undefined && l.b.y - l.e.y < LOW * (l.b.y - l.a.y)) { const y = l.b.y - LOW * (l.b.y - l.a.y), row = l.px.filter(i => Math.abs(((i / w) | 0) + 0.5 - y) <= 1); if (row.length) { const q = spanOf(P, row); l.e = { x: q.cx, y }; l.low2 = true; } }
  const free = seen.length ? Math.min(...seen.map(l => l.b.y - Math.min(l.b.y - 1, (depthAt(P, of, l.a.x, 0.15 * len + 1) || deep).low))) : 0, short = own ? legs.every(l => own[l.mid] === null) : free < Math.max(6, 0.3 * D) || mid(seen.map(l => l.b.y - l.e.y)) < Math.max(3, 0.17 * mid(seen.map(l => l.b.y - l.a.y)));
  for (const l of legs) if (l.px.length) {
    l.half = l.side === "back" && !short && l.e && here(l.mid) === undefined && l.low.y1 + 1 < l.e.y;   // only the thigh looks out
    if (!short && !l.half && l.e && here(l.mid) !== null) { l.c = here(l.mid) ? { ...here(l.mid), ...across(l.a, here(l.mid), l.b) } : l.low2 ? { ...l.e, ...across(l.a, l.e, l.b) } : bendOf(M, l.px, l, l.a, l.e, l.b); for (const i of l.px) out[i] = (i % w + 0.5 - l.c.x) * l.c.nx + (((i / w) | 0) + 0.5 - l.c.y) * l.c.ny < 0 ? L[l.up] : L[l.lo]; } else for (const i of l.px) out[i] = L[l.up];
    put(l.top, l.a.x, l.a.y);
    // (nothing hides the knee of a near leg: it lies inside the leg)
    if (l.c && l.side === "front" && !here(l.mid)) { const s = spanOf(P, l.px.filter(i => Math.abs(((i / w) | 0) + 0.5 - l.c.y) <= 1.5)); if (s && Number.isFinite(s.x0)) l.c.x = clamp(l.c.x, s.x0 + 0.3 * (s.x1 - s.x0 + 1), s.x0 + 0.7 * (s.x1 - s.x0 + 1)); }
    if (l.c) put(l.mid, l.c.x, l.c.y);
    if (l.side === "front") rounded(M, out, l, J[l.top] || l.a, D, seam);   // (taken out by hand: the leg is still there)
  }
  // What can't be seen of a far leg is behind the near one: its joints are there too, as far aside as it looks out from behind it
  for (const l of legs) if (l.side === "back") {
    const f = legs.find(q => q.pair === l.pair && q.side === "front"), both = [L[l.up], L[l.lo], L[f.up], L[f.lo]], rows = {};
    if (!f.px.length) continue;
    const free = [0, 0, 0, 0];
    for (const i of [...l.px, ...f.px]) { const y = (i / w) | 0, k = both.indexOf(out[i]); if (k < 0) continue; if (k % 2 || y > deep.low) { free[k]++; const r = (rows[y] ||= {}), x = i % w, q = (r[k] ||= [x, x]); q[0] = Math.min(q[0], x); q[1] = Math.max(q[1], x); } }
    // (a raised near paw that lies apart from the far leg is the near one's)
    if (J[f.mid] && free[3] < 0.5 * free[1]) { const all = islands(P, Int32Array.from(out, v => (v === L[l.up] || v === L[l.lo] ? 1 : -1))).filter(q => q.v === 1).sort((x, y) => y.px.length - x.px.length); for (const q of all.slice(1)) if (q.px.some(i => around(P, i, 1).some(j => out[j] === L[f.lo]))) for (const i of q.px) { if (out[i] === L[l.lo]) free[1]--; out[i] = L[f.lo]; free[3]++; } }
    // (a few stray pixels are no lower leg)
    if (free[1] && free[1] < 0.1 * free[3]) { for (const i of l.px) if (out[i] === L[l.lo]) out[i] = J[f.mid] && ((i / w) | 0) + 0.5 < J[f.mid].y ? L[l.up] : L[f.lo]; free[1] = 0; }
    const aside = k => { const d = Object.values(rows).filter(r => r[k] && r[k + 2]).map(r => Math.min(0, r[k][0] - r[k + 2][0]) + Math.max(0, r[k][1] - r[k + 2][1])); return d.length > 2 ? mid(d) : 0; };
    const hidden = { top: free[0] < 0.3 * free[2] || !l.px.length, mid: !l.px.length || l.half || (J[f.mid] && free[1] < 0.35 * free[3] && Math.abs(l.b.x - f.b.x) < 0.2 * D + 1) };
    for (const [k, v] of [["top", 0], ["mid", 1]]) if (hidden[k] && here(l[k]) === undefined) J[l[k]] = J[f[k]] && pt(clamp(J[f[k]].x + (l.px.length ? aside(v) : 0), 0, P.w - 1), J[f[k]].y);
  }
  // ── outlines: to the part in front; a dark area (a black leg) is no outline ──
  if (P.hasLines) {
    const was = out.slice();
    for (let i = 0; i < n; i++) if (P.dark[i] && around(P, i, 1).some(j => P.op[j] && !P.dark[j])) out[i] = 0;
    const price = (i, l) => 3 * (1 - M.q[i * G + GROUP_OF[l]]), fits = (i, l) => M.q[i * G + GROUP_OF[l]] + M.g[i * G + GROUP_OF[l]] > 0.04, owner = [];
    for (let i = 0; i < n; i++) if (P.op[i] && !out[i]) { let l = 0; for (const j of beside(P, i)) if (out[j] && !P.dark[j] && Z[out[j]] > Z[l] && fits(i, out[j])) l = out[j]; if (l) owner.push([i, l]); }
    for (const [i, l] of owner) out[i] = l;
    outlines(P, out, Z, i => was[i], price, L.body);
  }
  tidy(P, out, 3);
  knit(M, out);
  return out;
}
/** every part in one piece again after the outlines were given away (bits of a far wing may stay apart) */
function knit(M, out) {
  const { P } = M;
  for (let round = 0; round < 3; round++) {
    const list = islands(P, Int32Array.from(out, v => v || -1)).filter(a => a.v > 0), most = new Map();
    for (const a of list) most.set(a.v, Math.max(most.get(a.v) || 0, a.px.length));
    let moved = false;
    for (const a of list) {
      if (a.px.length === most.get(a.v) || (a.v >= L.wing_back && a.px.length > 0.12 * most.get(a.v)) || a.px.length > 0.5 * most.get(a.v)) continue;
      const near = new Map(); for (const i of a.px) for (const j of around(P, i, 1)) if (out[j] && out[j] !== a.v) near.set(out[j], (near.get(out[j]) || 0) + 1);
      if (!near.size) continue;
      const to = [...near].map(([l, c]) => [l, mean(a.px.map(i => M.g[i * G + GROUP_OF[l]])) + 0.5 * c / a.px.length]).sort((x, y) => y[1] - x[1])[0][0];
      for (const i of a.px) out[i] = to; moved = true;
    }
    if (!moved) return;
  }
}
const across = (a, e, b) => { const u = Math.hypot(e.x - a.x, e.y - a.y) || 1, v = Math.hypot(b.x - e.x, b.y - e.y) || 1, x = (e.x - a.x) / u + (b.x - e.x) / v, y = (e.y - a.y) / u + (b.y - e.y) / v, l = Math.hypot(x, y); return l > 0.2 && y / l > 0.35 ? { nx: x / l, ny: y / l } : { nx: 0, ny: 1 }; };

/** how far along the tail every pixel of it is, walking inside it from the root: { d: [steps], long, at(point) } */
function alongTail(P, px, root) {
  const { w } = P, d = new Map(px.map(i => [i, Infinity])), near = px.map(i => [Math.hypot(i % w + 0.5 - root.x, ((i / w) | 0) + 0.5 - root.y), i]).sort((a, b) => a[0] - b[0]);
  const bins = [[]];
  for (const [v, i] of near) if (v <= near[0][0] + 1.2) { d.set(i, 0); bins[0].push(i); }
  for (let k = 0; k < bins.length; k++) for (const i of bins[k] || []) if (d.get(i) === k) for (const j of around(P, i, 1)) if (d.has(j)) { const s = k + (Math.abs(i - j) === 1 || Math.abs(i - j) === w ? 2 : 3); if (s < d.get(j)) { d.set(j, s); (bins[s] ||= []).push(j); } }
  const l = px.map(i => (d.get(i) === Infinity ? 0 : d.get(i) / 2)), q = l.slice().sort((a, b) => a - b);
  return { d: l, long: q[Math.floor(0.97 * (q.length - 1))], at: p => { let b = 0, bv = Infinity; px.forEach((i, k) => { const v = Math.hypot(i % w + 0.5 - p.x, ((i / w) | 0) + 0.5 - p.y); if (v < bv) { bv = v; b = k; } }); return l[b]; } };
}

/** The top of a near leg lies on the body and has the same colour: it goes up to its joint as wide as it comes out of the body, with a round end around the joint, so that nothing shows when it turns there */
function rounded(M, out, l, top, D, seam) {
  const { P } = M, { w, n } = P, e = l.c || { x: l.b.x, y: l.b.y - 1 }, line = (x, y) => segDist(x, y, top, e), up = L[l.up];
  const r = clamp(limbRadius(P, Uint8Array.from(out, v => (v === up ? 1 : 0)), top, e, 0.12 * D), 1, 0.3 * D);
  for (let i = 0; i < n; i++) if (out[i] === L.body || out[i] === L.chest) { const x = i % w + 0.5, y = ((i / w) | 0) + 0.5; if (y < e.y && line(x, y) <= r * 0.9 + 0.2) out[i] = up; }
}

// ─── without the net ───────────────────────────────────────────────────────────

/** The answer of the net made up from plain measuring: feet and the belly above them, what is in front of it is neck and head, behind it tail, above it the near wing. Every pixel is surely something, the joints are where they usually are */
function measured(P) {
  const { w, n, op } = P, o = outlineOf(P), ground = P.y1 + 1, span = Math.max(4, o.to - o.from), belly = clamp(Math.round(o.under), P.y0 + 2, P.y1 - 1), D = clamp(0.5 * span, 3, Math.max(3, belly - P.y0)), top = belly - D, gap = (o.hole[0] + o.hole[1]) / 2, sx = Math.max(gap + 1, o.to - 0.2 * span), hx = Math.min(gap - 1, o.from + 0.2 * span), free = ground - belly, p = new Float32Array(n * N);
  const say = (i, id) => { p.fill(0.1 / N, i * N, i * N + N); p[i * N + L[id] - 1] = 0.9; };
  let hy = 0, hn = 0; const front = o.to + 0.05 * span;
  for (let i = 0; i < n; i++) if (op[i] && i % w > front + 0.4 * (P.x1 - front)) { hy += (i / w) | 0; hn++; }
  const headY = hn ? hy / hn : top, headX = front + 0.35 * (P.x1 - front);
  for (let i = 0; i < n; i++) if (op[i]) {
    const x = i % w + 0.5, y = ((i / w) | 0) + 0.5;
    if (y > belly && x > o.from - 1 && x < o.to + 2) { const f = x > gap; say(i, `${f ? "fore" : "hind"}_${y < ground - 0.45 * free ? "upper" : "lower"}_front`); }
    else if (x > headX && y < headY + 0.5 * D) say(i, "head");
    else if (x > sx && y < belly - 0.6 * D) say(i, "neck");
    else if (y < top) say(i, "wing_front");
    else if (x < o.from - 0.05 * span) say(i, "tail");
    else say(i, "body");
  }
  const at = (x, y) => ({ x, y, sure: 0.5 }), my = top + 0.5 * D, joints = Object.fromEntries(net.joints.map(id => [id, at((sx + hx) / 2, my)]));
  Object.assign(joints, { rump: at(hx, my), back: at(gap, my), neck: at(sx + 0.1 * span, top + 0.3 * D), neck_top: at((sx + headX) / 2, (top + headY) / 2), head: at(headX, headY), jaw: at(headX + 0.2 * D, headY + 0.2 * D), tail: at(o.from, my), wing_front: at(sx - 0.2 * span, top + 0.25 * D), wing_back: at(sx - 0.1 * span, top + 0.2 * D), wing_front_tip: at(gap, P.y0 + 0.3 * (top - P.y0)), wing_back_tip: at(gap + 0.1 * span, P.y0 + 0.3 * (top - P.y0)) });
  for (const l of LEGS) { const x = l.pair === "fore" ? sx : hx; joints[l.top] = at(x, my); joints[l.mid] = at(x, ground - 0.45 * free); joints[l.foot] = at(x, ground - 1); }
  return { p, joints };
}

const moveBy = (J, x, y) => Object.fromEntries(Object.entries(J).map(([k, p]) => [k, p && { x: p.x + x, y: p.y + y }]));
function guessJoints(frame) {
  const real = realSize(frame);
  if (real.k > 1) return times(guessJoints(real.frame), v => v * real.k);
  const F = found(frame);
  return F ? moveBy(F.M.J, F.x, F.y) : { ...NONE };
}
function guessLabels(frame, joints) {
  const real = realSize(frame);
  if (real.k > 1) {
    const l = guessLabels(real.frame, joints && times(joints, v => v / real.k));
    return Uint8Array.from({ length: frame.w * frame.h }, (_, i) => l[Math.floor(((i / frame.w) | 0) / real.k) * real.frame.w + Math.floor(i % frame.w / real.k)]);
  }
  const F = found(frame), out = new Uint8Array(frame.w * frame.h);
  if (!F) return out;
  const l = joints ? withJoints(F.M, moveBy(joints, -F.x, -F.y)) : F.M.lab, { w, n } = F.M.P;
  for (let i = 0; i < n; i++) out[(F.y + ((i / w) | 0)) * frame.w + F.x + i % w] = l[i];
  return out;
}

/** the labels for joints that were moved by hand: a leg or a wing goes where its bones are now, without a joint there is no such part */
function withJoints(M, joints) {
  const { P } = M, { n, w } = P, J = Object.fromEntries(JOINTS.map(({ id }) => { const p = joints[id]; return [id, p && Number.isFinite(+p.x) && Number.isFinite(+p.y) ? { x: +p.x, y: +p.y } : null]; })), moved = id => far(J[id], M.J[id]) > 0.03 * M.D + 0.6;
  if (!JOINTS.some(j => moved(j.id)) || JOINTS.every(j => !J[j.id])) return M.lab.slice();
  const g = M.g.slice(), at = { ...M.at }, own = {}, weigh = (k, f) => { for (let i = 0; i < n; i++) if (P.op[i]) g[i * G + k] *= f(i); };
  const near = (i, list) => { let d = Infinity; for (let k = 1; k < list.length; k++) d = Math.min(d, segDist(i % w + 0.5, ((i / w) | 0) + 0.5, list[k - 1], list[k])); return Math.exp(-((d / (0.22 * M.D + 1)) ** 2)) + 0.02; };
  for (const j of JOINTS) if (moved(j.id)) { own[j.id] = J[j.id]; if (J[j.id]) at[j.id] = J[j.id]; }
  LEGS.forEach((l, k) => {
    if (!moved(l.top) && !moved(l.mid)) return;
    if (!J[l.top] && !J[l.mid]) return weigh(LEG + k, () => 0);
    const line = q => [q[l.top], q[l.mid], { x: (q[l.mid] || q[l.top] || M.at[l.foot]).x, y: M.ground - 1 }].filter(Boolean), now = line(J), was = line(M.J[l.top] ? M.J : M.at);
    weigh(LEG + k, i => (near(i, now) / near(i, was)) ** 2.5);
  });
  for (const [k, id] of [[NECK, "neck"], [HEAD, "head"], [JAW, "jaw"], [TAIL, "tail"], [ARM, "wing_front"], [SKIN, "wing_front"], [ARM2, "wing_back"], [SKIN2, "wing_back"]]) if (!J[id] && M.J[id]) weigh(k, () => 0);
  const of = grouped(M, agreed(P, g)); armsOut(M, of, at); if (!moved("neck") && !moved("neck_top")) neckDown(M, of, at); tailUp(M, of, at);
  return labelled(M, of, at, own, {});
}

// ─── looking over a cut ────────────────────────────────────────────────────────

const SAY = ["身子", "脖子", "头", "下巴", "尾巴", "近侧前腿", "远侧前腿", "近侧后腿", "远侧后腿", "近侧翅膀", "近侧翅膀尖", "远侧翅膀", "远侧翅膀尖"];
/**
 * Where a cut looks wrong, however it was made: areas that look like another part than the one they are given to, and legs of which the net can't say which is the near one. Where the trunk ends and a thigh, the neck, the tail or a wing
 * begins is a matter of taste and no mistake. → [{ text (中文), px }]
 */
function checkCut(frame, labels, joints) {
  const real = realSize(frame);
  if (real.k > 1) return checkCut(real.frame, shrunk(frame, labels, real.k, real.frame), joints && times(joints, v => v / real.k)).map(u => ({ ...u, px: blownUp(frame, u.px, real.k, real.frame) }));
  const F = found(frame), out = [];
  if (!F || blind) return out;
  const { P, g } = F.M, { n, w } = P, put = i => (F.y + ((i / w) | 0)) * frame.w + F.x + i % w, like = (i, k) => g[i * G + k], mark = new Int32Array(n).fill(-1), all = P.op.reduce((a, b) => a + b, 0), lab = Uint8Array.from({ length: n }, (_, i) => labels[put(i)]);
  const taste = (a, b) => ([a, b].includes(TRUNK) && [NECK, LEG, LEG + 2, HEAD, TAIL, ARM].some(k => k === a || k === b)) || (Math.min(a, b) === ARM && Math.max(a, b) === SKIN) || (Math.min(a, b) === ARM2 && Math.max(a, b) === SKIN2) || (Math.min(a, b) === NECK && Math.max(a, b) === HEAD), twins = (a, b) => a >= LEG && a < ARM && b >= LEG && b < ARM && (a - LEG) >> 1 === (b - LEG) >> 1, there = new Set(Array.from(lab, l => (l ? GROUP_OF[l] : -1)));
  for (let i = 0; i < n; i++) {
    if (!lab[i]) continue;
    const mine = GROUP_OF[lab[i]], v = like(i, mine);
    let b = -1, bv = 0;
    for (let k = 0; k < G; k++) if (k !== mine && !taste(k, mine) && !(twins(k, mine) && (mine - LEG) % 2 === 0 && !there.has(k)) && like(i, k) > bv) { bv = like(i, k); b = k; }
    if (b >= 0 && bv > 0.6 && v < 0.2) mark[i] = mine * 16 + b; else if (b >= 0 && twins(mine, b) && v < 0.68 && bv > 0.32) mark[i] = 1000 + (Math.min(mine, b) - LEG);
  }
  for (const { v, px } of islands(P, mark)) {
    if (px.length < Math.max(4, (v < 1000 ? 0.006 : 0.015) * all)) continue;
    if (v < 1000) out.push({ text: twins(v >> 4, v & 15) ? `${SAY[v >> 4]}和${SAY[v & 15]}可能反了，或者分错了一块` : `「${SAY[v >> 4]}」里有一块更像「${SAY[v & 15]}」，看看是不是分错了`, px: px.map(put) });
    else out.push({ text: `这条${v === 1000 ? "前" : "后"}腿是近的还是远的，看不准`, px: px.map(put) });
  }
  return out.sort((a, b) => b.px.length - a.px.length).slice(0, 5);
}

// ─── does a picture look like one? ─────────────────────────────────────────────

/** The outline tells, small and rough, as for the flyer (flyer.js): two sets of sums over it, the lower answer counts. Fitted to the made-up figures of every kind by tools/seer/kinds/dragon-outline.mjs (run it again when a kind comes new) */
const LIKE = [{ n: 32, m: 0.0235388, top: 0.0181267, d: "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" }, { n: 24, m: 0.0260743, top: 0.0223613, d: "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" }];
function looksLike(P) {
  if (!LIKE.length || P.x1 < 0 || P.y1 - P.y0 < 11) return { score: 0, why: "" };
  const score = likeness(roughly(P), LIKE);
  return { score, why: score >= 0.35 ? "有腿站着，背上还有翅膀" : "" };
}

// ─── rig ───────────────────────────────────────────────────────────────────────

const FRONT_OF = Object.fromEntries(LEGS.filter(l => l.side === "back").flatMap(l => [[l.up, l.up.replace("_back", "_front")], [l.lo, l.lo.replace("_back", "_front")]]));
const parentsOf = id => { const q = []; for (let p = PARTS[L[id] - 1].parent; p; p = PARTS[L[p] - 1].parent) q.push(p); return q; };
/**
 * A loose bit of a part, away from the rest of it: nothing to worry about if something in front hides what is between them (bridged() puts pixels there), else it goes to the part it touches.
 * A bit that stayed would fly along beside the figure as soon as the part moves.
 */
function joined(P, lab) {
  const out = lab.slice(), list = islands(P, Int32Array.from(out, v => v || -1)).filter(a => a.v > 0), most = new Map();
  for (const a of list) if (!most.has(a.v) || a.px.length > most.get(a.v).px.length) most.set(a.v, a);
  for (const a of list) {
    if (a === most.get(a.v) || wayTo(P, a.px, new Set(most.get(a.v).px), i => lab[i] === a.v || (lab[i] && Z[lab[i]] > Z[a.v]))) continue;
    const near = new Map();
    for (const i of a.px) for (const j of around(P, i, 1)) if (lab[j] && lab[j] !== a.v) near.set(lab[j], (near.get(lab[j]) || 0) + 1);
    if (near.size) { const to = [...near].sort((x, y) => y[1] - x[1])[0][0]; for (const i of a.px) out[i] = to; }
  }
  return out;
}
/** the shortest way from some pixels to others over pixels where may(i) → the pixels of it, or null */
function wayTo(P, from, to, may) {
  const last = new Map(from.map(i => [i, -1]));
  let edge = from;
  while (edge.length) {
    const next = [];
    for (const i of edge) for (const j of around(P, i, 1)) if (!last.has(j)) { if (to.has(j)) { const way = []; for (let q = i; q >= 0; q = last.get(q)) way.push(q); return way; } if (may(j)) { last.set(j, i); next.push(j); } }
    edge = next;
  }
  return null;
}
/** a part's picture in one piece: loose invented bits go away, loose bits that can be seen are joined to the rest behind what hides it */
function bridged(P, pic, m, may) {
  const list = islands(P, Int32Array.from(pic, v => (v ? 1 : -1))).filter(a => a.v === 1), seen = a => (m ? a.px.reduce((s, i) => s + m[i], 0) : a.px.length);
  if (list.length < 2) return pic;
  list.sort((a, b) => seen(b) - seen(a) || b.px.length - a.px.length);
  const all = new Set(list[0].px);
  for (const a of list.slice(1)) {
    const way = seen(a) && m && wayTo(P, a.px, all, i => may(i));
    if (!seen(a) || !m) { for (const i of a.px) pic[i] = 0; continue; }
    for (const i of a.px) all.add(i);
    if (way) for (const i of way) for (const j of [i, ...beside(P, i)]) if (!pic[j] && may(j)) { pic[j] = pic[a.px.reduce((b, q) => (Math.hypot(q % P.w - j % P.w, ((q / P.w) | 0) - ((j / P.w) | 0)) < Math.hypot(b % P.w - j % P.w, ((b / P.w) | 0) - ((j / P.w) | 0)) ? q : b))]; all.add(j); }
  }
  return pic;
}

/** a thin tail goes on a little inside the body, so that it doesn't come off when it turns */
function tailShape(a, b, r, D) { const t = clamp(0.3 * D, r, 2 * r) / Math.max(1, far(a, b)), c = { x: a.x + (a.x - b.x) * t, y: a.y + (a.y - b.y) * t }; return (x, y) => segDist(x, y, c, b) <= r; }

function rigFromLabels(frame, labels, joints) {
  const P = look(frame), { w, h, n, H } = P, warnings = [];
  if (P.x1 < 0) return { rig: null, report: { match: 0, warnings: ["站立图是空的"], unsure: [] } };
  const J = { ...NONE, ...(joints || {}) }, lab = joined(P, dragon.cleanLabels(frame, labels, joints)), masks = {}, count = {};
  for (let i = 0; i < n; i++) if (lab[i]) { const id = PARTS[lab[i] - 1].id; (masks[id] ||= new Uint8Array(n))[i] = 1; count[id] = (count[id] || 0) + 1; }
  const at = i => [i % w + 0.5, ((i / w) | 0) + 0.5], dist = (i, p) => Math.hypot(i % w + 0.5 - p.x, ((i / w) | 0) + 0.5 - p.y), both = (...ids) => { const l = ids.filter(id => masks[id]); if (!l.length) return null; const m = new Uint8Array(n); for (const id of l) for (let i = 0; i < n; i++) if (masks[id][i]) m[i] = 1; return m; };
  // ── where everything turns: the joints; a part without one turns where it touches what it hangs on ──
  const joint = {}, given = id => { const j = J[dragon.jointOf[id]]; return j && Number.isFinite(+j.x) && Number.isFinite(+j.y) ? { x: +j.x, y: +j.y } : null; };
  const touching = id => { const m = masks[id], on = parentsOf(id).find(p => masks[p]), px = [], b = boxOf(P, m); if (on) for (let i = 0; i < n; i++) if (m[i] && around(P, i, 1).some(j => masks[on][j])) px.push(i); if (px.length) { const s = spanOf(P, px); return pt(s.cx, s.cy); } return pt((b.x0 + b.x1 + 1) / 2, b.y0 + 0.5); };
  for (const p of PARTS) joint[p.id] = given(p.id) || (p.id !== "body" && masks[p.id] ? touching(p.id) : null);
  if (!joint.body) { const b = masks.body && boxOf(P, masks.body); joint.body = b ? pt(b.x0 + 0.4 * (b.x1 - b.x0 + 1), (b.y0 + b.y1 + 1) / 2) : pt((P.x0 + P.x1 + 1) / 2, P.y0 + 0.5 * H); }
  // a wing of which only the skin or the feathers can be seen turns at the shoulder
  if (masks.wing_front_tip && !masks.wing_front && given("wing_front")) joint.wing_front_tip = given("wing_front");
  // a tail that is nearly all behind something (a wing that hangs down): the line it goes along, from its root over what can be seen of it
  const tailLine = hiddenTail();
  function hiddenTail() {
    const ids = ["tail", "tail_mid", "tail_tip"].filter(id => masks[id]), m = both(...ids), a = joint.tail || given("tail");
    if (!m || !a) return null;
    const px = []; for (let i = 0; i < n; i++) if (m[i]) px.push(i);
    const bins = new Map(), reach = Math.max(...px.map(i => dist(i, a))), k = Math.max(2, reach / 4); for (const i of px) { const b = Math.round(dist(i, a) / k); (bins.get(b) || bins.set(b, []).get(b)).push(i); }
    const line = [a, ...[...bins].sort((p, q) => p[0] - q[0]).filter(([b]) => b > 0).map(([, l]) => { const c = spanOf(P, l); return { x: c.cx, y: c.cy }; })];
    if (line.length < 2) return null;
    const len = line.slice(1).map((q, i) => far(line[i], q)), all = len.reduce((x, y) => x + y, 0), spot = t => { let s = t * all, i = 0; while (i < len.length - 1 && s > len[i]) s -= len[i++]; const u = len[i] ? clamp(s / len[i], 0, 1) : 0; return { x: line[i].x + (line[i + 1].x - line[i].x) * u, y: line[i].y + (line[i + 1].y - line[i].y) * u }; };
    // how much of the way can't be seen although it is inside the figure
    let gone = 0; for (let t = 0.02; t < 1; t += 0.04) { const q = spot(t), i = clamp(Math.floor(q.y), 0, h - 1) * w + clamp(Math.floor(q.x), 0, w - 1); if (!m[i] && lab[i] && Z[lab[i]] > Z[L.tail]) gone++; }
    const trunkPx = (count.body || 0) + (count.chest || 0), r0 = clamp(0.3 * Math.sqrt(trunkPx), 1.5, 0.09 * H + 1);
    if (gone < 12 || all < 4) return null;
    ids.forEach((id, i) => { if (i && !given(id)) joint[id] = pt(spot(i / ids.length).x, spot(i / ids.length).y); });
    return { at: (x, y) => { let b = null, bv = Infinity, s = 0; len.forEach((l, i) => { const p = line[i], q = line[i + 1], u = l ? clamp(((x - p.x) * (q.x - p.x) + (y - p.y) * (q.y - p.y)) / (l * l), 0, 1) : 0, d = Math.hypot(x - p.x - u * (q.x - p.x), y - p.y - u * (q.y - p.y)); if (d < bv) { bv = d; b = (s + u * l) / all; } s += l; }); return { t: b, in: bv <= r0 + (0.8 - r0) * b }; }, piece: t => ids[Math.min(ids.length - 1, Math.floor(t * ids.length))] };
  }
  // ── what is in front of what: a neck that can be seen in the middle of the near wing is in front of it ──
  const zs = Z.slice(), hullOfMask = (m, more = []) => { const q = []; if (m) for (let i = 0; i < n; i++) if (m[i]) { const x = i % w, y = (i / w) | 0; q.push([x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]); } return hullOf([...q, ...more]); };
  const nearWing = both("wing_front", "wing_front_tip"), throat = both("neck", "neck_top");
  if (nearWing && throat) { const q = hullOfMask(nearWing); let a = 0, b = 0; for (let i = 0; i < n; i++) if (throat[i]) { b++; if (inHull(q, ...at(i))) a++; } if (a > 0.35 * b) { zs[L.wing_front] = 5.5; zs[L.wing_front_tip] = 5.45; } }
  const zOf = id => zs[L[id]], covered = (i, id) => lab[i] && zs[lab[i]] > zOf(id);
  // ── the trunk: what of it the near legs, the near wing and the neck hide ──
  const pts = [], trunk = i => lab[i] === L.body || lab[i] === L.chest;
  for (let i = 0; i < n; i++) if (trunk(i)) { const x = i % w, y = (i / w) | 0; pts.push([x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]); }
  const hull = hullOf(pts), tb = pts.length ? { x0: Math.min(...pts.map(p => p[0])), x1: Math.max(...pts.map(p => p[0])) } : { x0: 0, x1: w };
  const seam = joint.chest || joint.body, D = (() => { const x = clamp(Math.floor(seam.x), 0, w - 1); let a = -1, b = -1; for (let y = 0; y < h; y++) if (trunk(y * w + x)) { if (a < 0) a = y; b = y; } return clamp(a < 0 ? 0.3 * H : b - a + 1, 3, 0.6 * H); })();
  /** round the top of a thigh and of the near wing: the body goes on behind it as far as the silhouette allows */
  const open = (p, dx, dy, most) => { let r = 0; while (r < most) { const X = Math.floor(p.x + dx * r), Y = Math.floor(p.y + dy * r); if (X < 0 || Y < 0 || X >= w || Y >= h || !lab[Y * w + X]) break; r++; } return r; };
  const bulge = LEGS.filter(l => l.side === "front" && masks[l.up] && joint[l.up]).map(l => ({ ...joint[l.up], r: Math.min(open(joint[l.up], 0, -1, 0.5 * D), open(joint[l.up], 0, 1, 0.5 * D)) }));
  if (throat) { const p = joint.neck || joint.neck_top; bulge.push({ ...p, r: Math.min(open(p, -0.65, -0.75, 0.5 * D), open(p, 0.8, 0.3, 0.5 * D)) - 0.5 }); }
  if (masks.wing_front) { const p = joint.wing_front; bulge.push({ ...p, r: Math.min(open(p, -0.7, 0.7, 0.35 * D), open(p, 0.7, 0.7, 0.35 * D), open(p, 0, -1, 0.35 * D)) }); }
  const inTrunk = (x, y) => inHull(hull, x, y) || bulge.some(b => Math.hypot(x - b.x, y - b.y) <= b.r), over = Math.max(2, 0.04 * H, 0.14 * (tb.x1 - tb.x0));
  const farthest = (m, p) => { const px = []; for (let i = 0; i < n; i++) if (m[i]) px.push(i); const most = Math.max(...px.map(i => dist(i, p))), s = spanOf(P, px.filter(i => dist(i, p) > most - 1.5)); return { x: s.cx, y: s.cy }; };
  const NEXT = { neck: "neck_top", neck_top: "head", tail: "tail_mid", tail_mid: "tail_tip", wing_front: "wing_front_tip", wing_back: "wing_back_tip" };
  const end = id => {
    const l = LEGS.find(q => q.up === id), next = l ? l.lo : NEXT[id], m = masks[id] || masks[FRONT_OF[id]];
    if (next && joint[next] && (l || masks[next])) return joint[next];
    return m ? farthest(m, joint[id]) : joint[id];
  };
  const CHAINS = [["neck", "neck_top"], ["tail", "tail_mid", "tail_tip"]], chainParts = CHAINS.flat(), rad = {}, shape = {};
  for (const id of [...LEGS.flatMap(l => [l.up, l.lo]), ...chainParts, "wing_front"]) if (masks[id]) rad[id] = clamp(limbRadius(P, masks[id], joint[id], end(id), 0.1 * D), 0.8, 0.5 * D);
  for (const [b, f] of Object.entries(FRONT_OF)) if (joint[b]) rad[b] = masks[b] ? Math.max(rad[b], 0.85 * (rad[f] || 0)) : rad[f] || 0.1 * D;
  for (const l of LEGS) for (const id of [l.up, l.lo]) if (masks[id]) { const a = joint[id], b = end(id), r = rad[id]; shape[id] = (x, y) => segDist(x, y, a, b) <= r || Math.hypot(x - a.x, y - a.y) <= 1.5; }
  if (masks.head) { const hh = hullOfMask(masks.head); shape.head = (x, y) => inHull(hh, x, y); }
  // ── pictures ──
  const coat = i => trunk(i) || (lab[i] >= L.neck && lab[i] <= L.neck_top) || (lab[i] >= L.fore_upper_front && lab[i] <= L.hind_lower_back), light = (...ids) => { let t = 0, c = 0; for (const id of ids) if (masks[id]) for (let i = 0; i < n; i++) if (masks[id][i]) { t += 0.3 * P.rgba[i * 4] + 0.59 * P.rgba[i * 4 + 1] + 0.11 * P.rgba[i * 4 + 2]; c++; } return c > 7 ? t / c : 0; }, pics = {}, line = P.hasLines ? P.line : null, rim = nearEdge(P, 2), thick = outlineWidth(P);
  const flowOf = (a, b) => { const l = Math.hypot(b.x - a.x, b.y - a.y); return l ? [(b.x - a.x) / l, (b.y - a.y) / l] : [1, 0]; };
  const picture = (id, like = null) => {
    const m = masks[id], add = new Uint8Array(n), f = shape[id];
    for (let i = 0; i < n; i++) if (!m[i] && covered(i, id) && ((like && like[i]) || (like && !like.foot ? dist(i, joint[id]) <= Math.max(rad[id], 1.5) : f && f(...at(i))))) add[i] = 1;
    const whole = like && add.slice(), pic = pictureOf(P, m, add, { flow: flowOf(joint[id], id === "head" ? { x: joint[id].x + 1, y: joint[id].y } : end(id)), share: 0.04, line: null });
    if (!like) return bridged(P, inked(P, m, add, pic, line, rim), m, i => covered(i, id));
    for (let i = 0; i < n; i++) if (whole[i] && like[i]) pic[i] = like[i];
    return bridged(P, pic, m, i => covered(i, id));
  };
  /** how much darker a far leg is than the near one, measured if enough of it can be seen */
  const shades = new Map(), shadeOf = id => { const l = LEGS.find(q => q.up === id || q.lo === id), a = [l.up, l.lo]; if (!shades.has(l.id)) { const v = light(...a), u = light(...a.map(q => FRONT_OF[q])); shades.set(l.id, dimmed(P, coat, v && u ? clamp(v / u, 0.25, 1) : 0.72)); } return shades.get(l.id); };
  /** a far foot that is half hidden: the near foot again, where it fits what can be seen of the far one and nothing of it would look out */
  const footOf = (id, f) => {
    const m = masks[id], g = masks[f], a = m && boxOf(P, m), b = g && boxOf(P, g);
    if (!a || !b || a.y1 < b.y1 - 0.16 * H || count[id] > 0.8 * count[f]) return null;
    const top = b.y1 - 0.45 * (b.y1 - b.y0), dy = a.y1 - b.y1, px = [], shade = shadeOf(id); for (let i = 0; i < n; i++) if (g[i] && ((i / w) | 0) >= top) px.push(i);
    const spot = (i, dx) => { const x = i % w + dx, y = ((i / w) | 0) + dy; return x < 0 || x >= w || y < 0 || y >= h ? -1 : y * w + x; };
    let best = null, bv = 0;
    for (let dx = a.x0 - b.x1; dx <= a.x1 - b.x0; dx++) { let v = -0.15 * Math.abs(a.x0 - b.x0 - dx); for (const i of px) { const j = spot(i, dx); v += j >= 0 && m[j] ? 2 : j < 0 || !covered(j, id) ? -2 : 0; } if (v > bv) { bv = v; best = dx; } }
    if (best === null) return null;
    const out = new Uint32Array(n); for (const i of px) { const j = spot(i, best); if (j >= 0 && covered(j, id)) out[j] = P.key[i] === P.line ? P.line : shade(P.key[i]); }
    return out;
  };
  /** the near half of a leg again, darker, turned like the far one, at the far one's joint */
  const copyOf = (id, f) => {
    const dir = q => { const a = joint[q], e = end(q); return Math.atan2(e.y - a.y, e.x - a.x) * 180 / Math.PI; };
    // (where a lower half points can only be seen if most of it can be seen)
    const upper = LEGS.some(l => l.up === id), shows = masks[id] && end(id).y > end(f).y - 0.25 * far(joint[f], end(f));
    const known = upper && (shows || LEGS.some(l => l.up === id && joint[l.lo])) ? far(joint[id], joint[f]) > 1 || far(end(id), end(f)) > 1 : (count[id] || 0) >= 0.7 * count[f];
    return turnedCopy(P, pics[f], { from: joint[f], to: joint[id], angle: known ? Math.round(clamp(T.wrapDeg(dir(id) - dir(f)), -60, 60)) : 0, shade: shadeOf(id), may: i => lab[i] && zs[lab[i]] > zOf(id) });
  };
  // body and chest: the whole trunk once, with what is hidden of it; each half takes its side of it and goes on a little on the other one
  const both2 = both("body", "chest");
  if (both2) {
    const add = new Uint8Array(n), low = Math.min(zOf("body"), zOf("chest")), nj = throat && (joint.neck || joint.neck_top), ne = throat && (masks.neck ? end("neck") : end("neck_top")), nl = throat ? Math.max(1, far(nj, ne)) : 1, nw = throat ? Math.max(2, rad.neck || rad.neck_top || 2) : 0, stub = i => { const [x, y] = at(i); return ((x - nj.x) * (ne.x - nj.x) + (y - nj.y) * (ne.y - nj.y)) / nl <= nw; };
    for (let i = 0; i < n; i++) if (lab[i] && !both2[i] && zs[lab[i]] > low && inTrunk(...at(i)) && (!(throat && throat[i]) || stub(i))) add[i] = 1;
    // what nods a little in front of it never shows a gap
    let edge = []; for (let i = 0; i < n; i++) if (masks.chest && masks.chest[i]) edge.push(i);
    for (let k = 0; k < Math.max(2, Math.round(0.035 * H)); k++) { const more = []; for (const i of edge) for (const j of beside(P, i)) if (!both2[j] && [L.neck, L.neck_top, L.head].includes(lab[j]) && !add[j] && (!(throat && throat[j]) || stub(j))) { add[j] = 1; more.push(j); } edge = more; }
    // Colours: what the neck hides looks like the neck's own base; the rest like the flank, never like the light plates of the belly or the lights on a muscle. An outline goes along belly and withers
    const lumOf = i => 0.3 * P.rgba[i * 4] + 0.59 * P.rgba[i * 4 + 1] + 0.11 * P.rgba[i * 4 + 2], coats = []; for (let i = 0; i < n; i++) if ((both2[i] || lab[i] === L.hind_upper_front || lab[i] === L.fore_upper_front) && !P.dark[i]) coats.push(lumOf(i));
    const most = coats.length ? 1.2 * mid(coats) + 4 : 255, from = new Uint8Array(n); let any = 0; for (let i = 0; i < n; i++) if (both2[i] && !P.dark[i] && lumOf(i) <= most) { from[i] = 1; any++; }
    const fill = pictureOf(P, any > 5 ? from : both2, Uint8Array.from(add, (v, i) => (v || (both2[i] && !from[i]) ? 1 : 0)), { flow: [1, 0], share: 0.03, line: null }), all = new Uint32Array(n), one = !masks.body || !masks.chest, on = i => both2[i] || add[i];
    for (let i = 0; i < n; i++) if (both2[i]) all[i] = P.key[i]; else if (add[i]) all[i] = throat && throat[i] ? P.key[i] : fill[i] || P.line;
    if (line !== null) for (let i = 0; i < n; i++) if (add[i]) { const y = (i / w) | 0, x = i % w, out = (a, b) => x + a < 0 || x + a >= w || y + b < 0 || y + b >= h || !on(i + b * w + a); if (out(0, 1) || out(0, -1) || out(-1, 0) || out(1, 0) || (thick > 1 && (out(0, 2) || out(0, -2)))) all[i] = line; }
    for (const id of ["body", "chest"]) if (masks[id]) { const q = new Uint32Array(n); for (let i = 0; i < n; i++) if (all[i] && (one || masks[id][i] || (!both2[i] ? (id === "body" ? i % w <= seam.x + over : i % w >= seam.x - 2) : id === "body" ? i % w <= seam.x + over : i % w >= seam.x - 2))) q[i] = all[i]; pics[id] = bridged(P, q, masks[id], i => covered(i, id)); }
  }
  // neck and tail: the same, along the line through their joints. Every piece goes on over the next one by half its width, with the pixels that are there
  for (const ids of CHAINS) {
    const on = ids.filter(id => masks[id]), m = both(...ids);
    if (!m) continue;
    const add = new Uint8Array(n), neck = ids[0] === "neck", segs = on.map(id => ({ id, a: joint[id], b: end(id), r: rad[id] })), low = Math.min(...on.map(zOf));
    const root = segs[0], into = tailShape(root.a, root.b, 0.85 * root.r, D);
    for (let i = 0; i < n; i++) if (lab[i] && !m[i] && zs[lab[i]] > low) { const [x, y] = at(i); if (!neck && tailLine ? tailLine.at(x, y).in : segs.some(s => segDist(x, y, s.a, s.b) <= 0.85 * s.r) || into(x, y) || (neck && masks.head && Math.hypot(x - joint.head.x, y - joint.head.y) <= 0.85 * segs.at(-1).r)) add[i] = 1; }
    // under the head
    if (neck) { let edge = []; for (let i = 0; i < n; i++) if (m[i]) edge.push(i); for (let k = 0; k < Math.max(2, Math.round(0.04 * H)); k++) { const more = []; for (const i of edge) for (const j of beside(P, i)) if (!m[j] && (lab[j] === L.head || lab[j] === L.jaw) && !add[j]) { add[j] = 1; more.push(j); } edge = more; } }
    const all = inked(P, m, add, pictureOf(P, m, add, { flow: flowOf(root.a, segs.at(-1).b), share: 0.04, line: null }), line, rim);
    // (the throat and the nape go on under the head with their outline, the end there is open)
    if (neck && line !== null) { const s = segs.at(-1), lx = s.b.x - s.a.x, ly = s.b.y - s.a.y, l = Math.hypot(lx, ly) || 1; for (let i = 0; i < n; i++) if (add[i] && (lab[i] === L.head || lab[i] === L.jaw)) { const [x, y] = at(i), u = ((x - s.a.x) * lx + (y - s.a.y) * ly) / l, v = Math.abs((x - s.a.x) * ly - (y - s.a.y) * lx) / l; if (v > 0.6 * s.r && u < l + 0.3 * s.r && beside(P, i).some(j => !m[j] && !add[j])) all[i] = line; } }
    if (!neck && tailLine && line !== null) for (let i = 0; i < n; i++) if (add[i] && beside(P, i).some(j => !m[j] && !add[j])) all[i] = line;
    const near = i => { if (!neck && tailLine) return tailLine.piece(tailLine.at(...at(i)).t); let b = null, bv = Infinity; for (const s of segs) { const v = segDist(...at(i), s.a, s.b) / Math.max(0.5, s.r); if (v < bv) { bv = v; b = s.id; } } return b; };
    const own = new Array(n); for (let i = 0; i < n; i++) if (all[i]) own[i] = m[i] ? PARTS[lab[i] - 1].id : near(i);
    segs.forEach((s, k) => {
      const q = new Uint32Array(n), next = segs[k + 1], last = segs[k - 1];
      for (let i = 0; i < n; i++) if (all[i] && (own[i] === s.id || (next && own[i] === next.id && dist(i, next.a) <= 0.9 * next.r + 1) || (last && own[i] === last.id && dist(i, s.a) <= 0.9 * s.r + 1)) && (m[i] || zs[lab[i]] > zOf(s.id))) q[i] = all[i];
      // (into the chest, with the pixels that are there)
      if (neck && !k) for (let i = 0; i < n; i++) if (!q[i] && trunk(i) && dist(i, s.a) <= 0.8 * s.r && !rim[i]) q[i] = P.key[i];
      pics[s.id] = bridged(P, q, masks[s.id], i => covered(i, s.id));
    });
  }
  if (masks.head) pics.head = picture("head");
  if (masks.jaw) pics.jaw = jawOf(P, lab, masks, joint);
  for (const l of LEGS) if (l.side === "front") for (const id of [l.up, l.lo]) if (masks[id]) pics[id] = picture(id);
  for (const [id, f] of Object.entries(FRONT_OF)) {
    // hardly anything of it can be seen: what is hidden looks like the near one
    const foot = masks[id] && /_lower_/.test(id) && footOf(id, f); if (foot) foot.foot = true;
    if (masks[id]) pics[id] = picture(id, foot || (pics[f] && joint[f] && count[id] < 0.8 * (count[f] || 0) ? copyOf(id, f) : null));
    else if (given(id) && pics[f]) { const c = copyOf(id, f); if (c.some(v => v)) pics[id] = c; }   // can't be seen at all
  }
  // ── wings ──
  const skin = (id, arm, r, extra = null) => {
    // the membrane goes on under the arm
    const m = masks[id], add = new Uint8Array(n), hullM = hullOfMask(m, joint[id] ? [[joint[id].x, joint[id].y]] : []);
    let edge = []; for (let i = 0; i < n; i++) if (m[i]) edge.push(i);
    for (let k = 0; k < r; k++) { const more = []; for (const i of edge) for (const j of beside(P, i)) if (!m[j] && !add[j] && lab[j] === L[arm] && (!rim[j] || beside(P, j).every(q => lab[q]))) { add[j] = 1; more.push(j); } edge = more; }
    for (let i = 0; i < n; i++) if (!m[i] && !add[i] && covered(i, id) && lab[i] !== L[arm] && (extra ? extra(i) : inHull(hullM, ...at(i)))) add[i] = 1;
    return pictureOf(P, m, add, { flow: joint[arm] && joint[id] ? flowOf(joint[arm], joint[id]) : [1, 0], share: 0.05, line: null });
  };
  if (masks.wing_front) {
    const a = joint.wing_front, r = clamp(masks.wing_front_tip ? rad.wing_front : 0.5 * rad.wing_front, 1.5, 0.45 * D), m = masks.wing_front, q = picture("wing_front");
    // a round end in the shoulder, with the pixels that are there
    for (let i = 0; i < n; i++) if (!m[i] && !q[i] && trunk(i) && dist(i, a) <= 0.9 * r && !rim[i]) q[i] = P.key[i];
    pics.wing_front = bridged(P, q, m, i => covered(i, "wing_front"));
  }
  if (masks.wing_front_tip) pics.wing_front_tip = skin("wing_front_tip", "wing_front", Math.ceil(2.2 * (rad.wing_front || 1)) + 1);
  farWing();
  /** the far wing: what can be seen of it, and behind everything the near one once more, turned, as big and as dark as the far one is */
  function farWing() {
    const ids = ["wing_back", "wing_back_tip"], vis = both(...ids), a = joint.wing_front, A = given("wing_back") || joint.wing_back, b = joint.wing_front_tip, B = joint.wing_back_tip;
    if (!vis && !(A && nearWing)) return;
    const px = m => { let s = 0, c = 0; for (let i = 0; i < n; i++) if (m[i]) { s += 0.3 * P.rgba[i * 4] + 0.59 * P.rgba[i * 4 + 1] + 0.11 * P.rgba[i * 4 + 2]; c++; } return c ? s / c : 0; };
    const copy = new Uint32Array(n), part = new Uint8Array(n);
    if (nearWing && a && A) {
      const two = b && B && far(a, b) > 3 && far(A, B) > 1, k = two ? clamp(far(A, B) / far(a, b), 0.5, 1.3) : 1, turn = two ? Math.atan2(B.y - A.y, B.x - A.x) - Math.atan2(b.y - a.y, b.x - a.x) : 0, c = Math.cos(turn) / k, s = Math.sin(turn) / k;
      const shade = dimmed(P, i => nearWing[i] || (vis && vis[i]), vis ? clamp(px(vis) / Math.max(1, px(nearWing)), 0.5, 1) : 0.72), deep = Math.min(zOf("wing_back"), zOf("wing_back_tip"));
      for (let i = 0; i < n; i++) if (lab[i] && !(vis && vis[i]) && zs[lab[i]] > deep) { const x = i % w + 0.5 - A.x, y = ((i / w) | 0) + 0.5 - A.y, X = Math.floor(a.x + c * x + s * y), Y = Math.floor(a.y - s * x + c * y), j = Y * w + X; if (X >= 0 && Y >= 0 && X < w && Y < h && nearWing[j]) { copy[i] = P.key[j] === P.line ? P.line : shade(P.key[j]); part[i] = lab[j] === L.wing_front_tip ? L.wing_back_tip : L.wing_back; } }
    }
    const out = { wing_back: new Uint32Array(n), wing_back_tip: new Uint32Array(n) };
    for (let i = 0; i < n; i++) if (vis && vis[i]) { copy[i] = P.key[i]; part[i] = lab[i]; }
    // small gaps between the two
    if (vis) for (let k = 0; k < Math.max(2, Math.round(0.03 * H)); k++) { const more = []; for (let i = 0; i < n; i++) if (lab[i] && !copy[i] && beside(P, i).some(j => vis[j] || (k && copy[j] && part[j] >= 100)) && zs[lab[i]] > zOf("wing_back")) { const j = beside(P, i).find(q => copy[q]); more.push([i, copy[j], part[j]]); } for (const [i, c, p] of more) { copy[i] = c; part[i] = p; } }
    for (let i = 0; i < n; i++) if (copy[i]) (part[i] === L.wing_back_tip ? out.wing_back_tip : out.wing_back)[i] = copy[i];
    // the arm lies on the membrane: that goes on under it
    if (out.wing_back_tip.some(v => v) && out.wing_back.some(v => v)) {
      const r = Math.ceil(2 * (rad.wing_front || 2)); let edge = []; for (let i = 0; i < n; i++) if (out.wing_back_tip[i] && copy[i] !== P.line && !(P.dark[i] && part[i] === lab[i])) edge.push(i);
      for (let k = 0; k < r; k++) { const more = []; for (const i of edge) for (const j of beside(P, i)) if (out.wing_back[j] && !out.wing_back_tip[j]) { out.wing_back_tip[j] = out.wing_back_tip[i]; more.push(j); } edge = more; }
    }
    if (!out.wing_back.some(v => v) && A) joint.wing_back_tip = A;
    for (const id of ids) if (out[id].some(v => v)) { pics[id] = out[id]; joint[id] ||= joint.wing_back || joint[id.replace("_back", "_front")]; }
  }
  const order = PARTS.filter(p => pics[p.id]).map(p => p.id);
  if (!pics.body) { pics.body = null; order.unshift("body"); warnings.push("没有给身子后半留像素：别的部件都挂在胯上"); }
  const { parts } = assemble(P, { order, pics, joint, root: "body", zOf, parentOf: (id, made) => parentsOf(id).find(p => p in made) || null });
  const rig = { version: 1, view: "right", height: H, parts, weaponZ: 8.5, grip: null, body: "dragon" };
  for (const id of ["head", "hind_upper_front", "wing_front"]) if (!pics[id]) warnings.push(`没有${PARTS[L[id] - 1].name}`);
  const unsure = checkCut(frame, lab, J);
  for (const u of unsure) warnings.push(u.text);
  return { rig, report: { match: restMatch(P, rig), warnings, unsure } };
}

/** for far limbs: a colour of the picture about k times as bright and of the same tint, taken only from the parts `of` (darker() of cut.js takes any: the red of an eye for a brown leg) */
function dimmed(P, of, k) {
  const pal = new Set(), memo = new Map(), rgb = c => [(c >> 16) & 255, (c >> 8) & 255, c & 255], tint = ([r, g, b]) => { const m = (r + g + b) / 3 || 1; return [r / m, g / m, b / m]; };
  for (let i = 0; i < P.n; i++) if (P.op[i] && of(i)) pal.add(P.key[i]);
  const list = [...pal].map(c => ({ c, q: rgb(c), t: tint(rgb(c)) }));
  return c => {
    if (memo.has(c)) return memo.get(c);
    const q = rgb(c), t = tint(q), light = (q[0] + q[1] + q[2]) / 3;
    let best = c, bd = Infinity;
    for (const o of list) { const d = Math.hypot(o.q[0] - k * q[0], 1.2 * (o.q[1] - k * q[1]), o.q[2] - k * q[2]) + 0.5 * light * Math.hypot(o.t[0] - t[0], o.t[1] - t[1], o.t[2] - t[2]); if (d < bd) { bd = d; best = o.c; } }
    memo.set(c, best);
    return best;
  };
}
/** how many pixels the outline is wide, about */
function outlineWidth(P) {
  const { w, h, op, dark } = P, runs = [];
  if (P.hasLines) for (let x = 0; x < w; x++) { let y = 0; while (y < h && !op[y * w + x]) y++; let c = 0; while (y < h && dark[y * w + x]) { c++; y++; } if (c && y < h && op[y * w + x]) runs.push(c); }
  return runs.length ? clamp(mid(runs), 1, 3) : 1;
}
/** pixels not more than d away from the outside of the figure */
function nearEdge(P, d) {
  const { w, h, n, op } = P, out = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (op[i]) { const x = i % w, y = (i / w) | 0; for (let b = -d; b <= d && !out[i]; b++) for (let a = -d; a <= d; a++) if (Math.abs(a) + Math.abs(b) <= d && (x + a < 0 || x + a >= w || y + b < 0 || y + b >= h || !op[i + b * w + a])) { out[i] = 1; break; } }
  return out;
}
/** the outline of an invented piece, but only where it lies at the edge of the figure: deep inside, under a head or a thigh, a dark line would show as soon as that moves by a pixel */
function inked(P, m, add, pic, line, rim) {
  const { w, h, n } = P, on = (x, y) => x >= 0 && y >= 0 && x < w && y < h && (m[y * w + x] || add[y * w + x]);
  if (line !== null) for (let i = 0; i < n; i++) if (add[i] && rim[i]) { const x = i % w, y = (i / w) | 0; if (!on(x - 1, y) || !on(x + 1, y) || !on(x, y - 1) || !on(x, y + 1)) pic[i] = line; }
  return pic;
}
/** the lower jaw, and above it, hidden as long as the mouth is shut, the inside of the mouth: the darkest red of the picture, or its darkest colour */
function jawOf(P, lab, masks, joint) {
  const { w, n } = P, m = masks.jaw, b = boxOf(P, m), a = joint.jaw, reach = b.x1 + 1 - a.x, add = new Uint8Array(n), px = [];
  for (let i = 0; i < n; i++) if (m[i]) px.push(i);
  // the upper edge of the jaw in every column
  const top = new Map();
  for (const i of px) { const x = i % w; if (!top.has(x)) top.set(x, (i / w) | 0); }
  for (let i = 0; i < n; i++) if (lab[i] === L.head) { const x = i % w, y = (i / w) | 0, t = top.get(x) ?? (x < b.x0 ? top.get(b.x0) : undefined), k = (x + 0.5 - a.x) / Math.max(1, reach); if (t !== undefined && y < t && k > -0.15 && (k < 0.72 ? t - y <= 1 + Math.max(0, k) * reach * 0.42 : y === t - 1)) add[i] = 1; }
  let best = P.line, bv = -Infinity;
  for (const k of new Set(P.key)) if (k) { const r = (k >> 16) & 255, g = (k >> 8) & 255, c = k & 255, v = (r > 1.6 * Math.max(g, c) && r > 60 && r < 190 ? 60 : 0) - (0.3 * r + 0.59 * g + 0.11 * c); if (v > bv) { bv = v; best = k; } }
  return pictureOf(P, m, add, { like: new Uint32Array(n).fill(best), line: null });
}

export const dragon = kind({
  certain: 0.45,   // (of 3000 made-up people, half of them with wings, capes or spears, nobody gets that, nor any of 500 beasts, 250 spiders and 500 slimes; 1 of 500 flyers and 2 of 250 snakes do)
  id: "dragon", name: "龙", about: "龙、狮鹫、飞马这类有腿又有翅膀的", pieces: "身子（前后两段）、脖子（两段）、头、下巴、尾巴（三段）、四条腿、两只翅膀（各两段）",
  root: "body", parts: PARTS, joints: JOINTS, hands: false, first: "head",
  stays: { text: "只转身子，后腿不跟着转", title: "勾着：后腿站着不动，前身抬起来、压下去；不勾：连后腿一起整个转", parts: rig => rig.parts.filter(q => q.parent === "body" && /^hind_/.test(q.id)).map(q => q.id) },
  templates, fields, version: 2, templateVersion: 1, net, ready,
  note: () => (blind ? "认部件用的数据（dragon-weights.js）没加载上或者坏了，这次只按外形分，翅膀和远近两条腿容易分错，请自己检查一遍" : null),
  cutVersion: () => (blind ? 1 : 2),
  guessJoints, guessLabels, rigFromLabels, checkCut, animationFor, looksLike, inAir
});
