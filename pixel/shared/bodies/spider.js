/**
 * 很多腿的: spiders, crabs, scorpions, beetles, ants. From the side or from the front (then the legs on the right count as near, the ones on the left as far).
 *
 * The cut: a small net (spider-weights.js, taught by pixel/test/bodies/spider-figures.mjs) says for every pixel how likely it is which part, and where hips,
 * knees and feet are. Then whole pieces of the drawing decide together, every leg is fitted as a line hip – knee – foot, and what doesn't lie on it goes to
 * another one. Without the net only the outline counts (plain).
 * The rig: body, hind body and head go on behind the legs in front of them, round as they are where they are seen; what lies in front of what is seen in the
 * picture. Every root lies inside both the limb and what it hangs on.
 * The actions: feet are put on exact pixels, the rest of a leg follows. The legs themselves are drawn by limbTools in rig.js: thin ones moved row by row, thick
 * ones turned and fitted between their joints, and always joined to what they hang on.
 */
import { clamp, half, look, beside, around, islands, spanOf, realSize, times, shrunk, blownUp, hullOf, inHull, pictureOf, assemble, restMatch, limbRadius, segDist, fillColors, keepJoined } from "../cut.js";
import { seerOf } from "../seer.js";
import { poseTools as T, limbTools, restInfo } from "../rig.js";
import { kind } from "./kind.js";

/** the eight legs: 1 = the foremost. From the front the ones on the right count as near (_front), the ones on the left as far (_back) */
export const LEGS = ["front", "back"].flatMap(s => [1, 2, 3, 4].map(n => ({ id: `${n}_${s}`, n, side: s, upper: `leg${n}_upper_${s}`, lower: `leg${n}_lower_${s}`, hip: `hip_${n}_${s}`, knee: `knee_${n}_${s}`, foot: `foot_${n}_${s}` })));
const NEAR = { front: "近侧", back: "远侧" }, NTH = ["", "第一条", "第二条", "第三条", "第四条"];
const LEG_COLOURS = { front: [["#f76707", "#ffb37a"], ["#e64980", "#ffadc9"], ["#be4bdb", "#e9b5f7"], ["#d9a400", "#ffe680"]], back: [["#0b7a5c", "#6ce0bd"], ["#3b5bdb", "#9db3ff"], ["#5c8f0d", "#c3ea7c"], ["#6f3fc9", "#bda5f5"]] };
export const PARTS = [
  { id: "body", name: "身体", color: "#2f9e44", parent: null, z: 5 },
  { id: "abdomen", name: "肚子", color: "#1971c2", parent: "body", z: 4.8 },
  { id: "head", name: "头", color: "#ffd43b", parent: "body", z: 6 },
  { id: "jaws", name: "嘴 / 牙", color: "#e0524a", parent: "head", z: 5.9 },
  { id: "feelers", name: "触角 / 眼柄", color: "#7fd7ff", parent: "head", z: 5.8 },
  ...LEGS.flatMap(({ n, side, upper, lower }) => [[upper, "上半", 0, "body"], [lower, "下半", 1, upper]].map(([id, half, k, parent]) => ({ id, name: `${NEAR[side]}${NTH[n]}腿${half}`, color: LEG_COLOURS[side][n - 1][k], parent, z: (side === "front" ? 7 : 3) + 0.2 * n + 0.1 * k }))),
  ...["front", "back"].flatMap(s => [["arm", "胳膊", "#a61e4d", "#7a4a4a", "body"], ["claw", "钳子", "#ff6b6b", "#a87878", `arm_${s}`], ["finger", "钳子活动的一边", "#ffd0d0", "#d8b4b4", `claw_${s}`]].map(([k, name, a, b, parent], i) => ({ id: `${k}_${s}`, name: `${NEAR[s]}${name}`, color: s === "front" ? a : b, parent, z: (s === "front" ? 9 : 1) + 0.2 * i }))),
  ...[["tail1", "尾巴根", "#495057"], ["tail2", "尾巴中间", "#868e96"], ["tail3", "尾巴前段", "#ced4da"], ["sting", "毒刺", "#fff3bf"]].map(([id, name, color], i, l) => ({ id, name, color, parent: i ? l[i - 1][0] : "body", z: 5.4 + 0.05 * i }))
];
const JOINTS = [
  { id: "middle", name: "身体中间", part: "body", at: "身体中间" }, { id: "waist", name: "肚子连着身体的地方", part: "abdomen", at: "连着身体的地方" }, { id: "neck", name: "脖子", part: "head", at: "脖子" }, { id: "jaw", name: "嘴根", part: "jaws", at: "嘴根" }, { id: "feeler", name: "触角根", part: "feelers", at: "触角根" },
  ...LEGS.flatMap(({ n, side, upper, lower, hip, knee }) => [{ id: hip, name: `${NEAR[side]}${NTH[n]}腿根`, part: upper, at: "腿根" }, { id: knee, name: `${NEAR[side]}${NTH[n]}腿膝盖`, part: lower, at: "膝盖" }]),
  ...["front", "back"].flatMap(s => [{ id: `shoulder_${s}`, name: `${NEAR[s]}胳膊根`, part: `arm_${s}`, at: "胳膊根" }, { id: `wrist_${s}`, name: `${NEAR[s]}钳子根`, part: `claw_${s}`, at: "钳子根" }, { id: `hinge_${s}`, name: `${NEAR[s]}钳子张开的地方`, part: `finger_${s}`, at: "张开的地方" }]),
  { id: "tail1", name: "尾巴根", part: "tail1", at: "尾巴根" }, { id: "tail2", name: "尾巴第二节", part: "tail2", at: "上一节的头上" }, { id: "tail3", name: "尾巴第三节", part: "tail3", at: "上一节的头上" }, { id: "sting", name: "毒刺根", part: "sting", at: "毒刺根" }
];

const net = seerOf({
  type: "spider", fit: "all", file: new URL("./spider-weights.js", import.meta.url).href, parts: PARTS.map(p => p.id),
  joints: ["middle", "waist", "neck", "jaw", "feeler", "tail1", "tail2", "tail3", "sting", "shoulder_front", "shoulder_back", "wrist_front", "wrist_back", ...LEGS.flatMap(l => [l.hip, l.knee, l.foot])]
});

const L = Object.fromEntries(PARTS.map((p, i) => [p.id, i + 1])), INFO = new Map(PARTS.map(p => [p.id, p])), JOINT_OF = Object.fromEntries(JOINTS.map(j => [j.part, j.id])), LEG_OF = new Map(LEGS.flatMap(l => [[l.upper, l], [l.lower, l]]));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y), point = (P, i) => ({ x: i % P.w + 0.5, y: ((i / P.w) | 0) + 0.5 }), given = j => Boolean(j) && Number.isFinite(+j.x) && Number.isFinite(+j.y);

// ─── what is where ─────────────────────────────────────────────────────────────

const N = PARTS.length, TRUNK = ["body", "abdomen", "head"], TRUNK_L = new Set(TRUNK.map(id => L[id])), LEG_L = new Set(LEGS.flatMap(l => [L[l.upper], L[l.lower]]));
/** the things the net's parts belong to: [name, parts]; all legs are one thing here, they are told apart afterwards */
const THINGS = [["body", ["body"]], ["abdomen", ["abdomen"]], ["head", ["head"]], ["jaws", ["jaws"]], ["feelers", ["feelers"]], ["legs", LEGS.flatMap(l => [l.upper, l.lower])], ["arm_front", ["arm_front"]], ["claw_front", ["claw_front", "finger_front"]], ["arm_back", ["arm_back"]], ["claw_back", ["claw_back", "finger_back"]], ["tail", ["tail1", "tail2", "tail3"]], ["sting", ["sting"]]];
const THING_OF = new Int8Array(N); THINGS.forEach(([, ids], t) => { for (const id of ids) THING_OF[L[id] - 1] = t; });
const LEGS_T = THINGS.findIndex(t => t[0] === "legs"), thing = name => THINGS.findIndex(t => t[0] === name);

/** a wide picture is also looked at in two halves, from nearer: [[from column, to column], …] */
export function halves(P) { const W = P.w, q = Math.round(Math.max(0.6 * W, 1.05 * P.h)); return q > 0.85 * W ? [] : [[0, q], [W - q, W]]; }
/** some columns of a picture, as look() knows it */
export function columns(P, a, b) {
  const w = b - a, n = w * P.h, Q = { ...P, w, n, op: new Uint8Array(n), dark: new Uint8Array(n), rgba: new Uint8ClampedArray(n * 4) };
  for (let y = 0; y < P.h; y++) { const s = y * P.w + a; Q.op.set(P.op.subarray(s, s + w), y * w); Q.dark.set(P.dark.subarray(s, s + w), y * w); Q.rgba.set(P.rgba.subarray(s * 4, (s + w) * 4), y * w * 4); }
  return Q;
}
/** the net's answer: the whole, and where there are halves mostly what they say: they see thin legs twice as big */
function seenBy(P) {
  const V = net.lookAt(P), list = halves(P);
  if (!list.length) return V;
  const { w, n } = P, p = new Float32Array(n * N), got = new Float32Array(n), J = V.joints, near = {};
  for (const [a, b] of list) {
    const H = net.lookAt(columns(P, a, b)), W = b - a;
    for (let y = 0; y < P.h; y++) for (let x = 0; x < W; x++) {
      const i = y * w + x + a, j = y * W + x;
      if (!P.op[i]) continue;
      // (near the edge where the other half begins it knows less)
      const edge = a ? x : W - 1 - x, f = clamp(edge / (0.35 * W), 0.02, 1);
      got[i] += f;
      for (let c = 0; c < N; c++) p[i * N + c] += f * H.p[j * N + c];
    }
    for (const id of net.joints) { const q = H.joints[id], edge = a ? q.x : W - q.x, f = clamp(edge / (0.3 * W), 0, 1) * q.sure; if (f > (near[id]?.f || 0)) near[id] = { f, x: q.x + a, y: q.y }; }
  }
  for (let i = 0; i < n; i++) if (P.op[i]) { let s = 0; for (let c = 0; c < N; c++) { const v = Math.sqrt(p[i * N + c] / got[i] + 1e-4) * Math.sqrt(p[i * N + c] / got[i] * 0.6 + V.p[i * N + c] * 0.4 + 1e-4); p[i * N + c] = v; s += v; } for (let c = 0; c < N; c++) p[i * N + c] /= s; }
  return { p, joints: Object.fromEntries(net.joints.map(id => { const a = J[id], b = near[id]; return [id, b && b.f > 0.25 ? { x: b.x, y: b.y, sure: b.f } : a]; })) };
}

const known = new WeakMap();
/** everything found in a picture (kept, the page asks again and again): { P, lab, J, V: what the net says } or null */
function found(frame) {
  let m = known.get(frame.rgba);
  if (!m || m.w !== frame.w || m.h !== frame.h || m.net !== net.awake()) { const P = look(frame); m = { w: frame.w, h: frame.h, net: net.awake(), m: P.x1 < 0 ? null : see(P) }; known.set(frame.rgba, m); }
  return m.m;
}

/**
 * Without the net: what the outline alone says, in the same form as its answer. Thick = body, hind body, head, pincers; thin and down to the ground = a leg,
 * each from its foot upwards; thin and up at the front = feelers; a chain up at the back = the tail. Legs in front of the body are not seen this way.
 */
function plain(P) {
  const { w, h, n, op, H, x0, x1, y1 } = P, W = x1 - x0 + 1, p = new Float32Array(n * N), joints = {}, set = (i, id) => { for (let c = 0; c < N; c++) p[i * N + c] = 0.01; p[i * N + L[id] - 1] = 0.9; };
  // how thick it is: distance to the outside, there and back
  const d = new Float32Array(n).fill(0), get = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : d[y * w + x]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (op[y * w + x]) d[y * w + x] = Math.min(get(x - 1, y) + 1, get(x, y - 1) + 1, get(x - 1, y - 1) + 1.4, get(x + 1, y - 1) + 1.4);
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) if (op[y * w + x]) d[y * w + x] = Math.min(d[y * w + x], get(x + 1, y) + 1, get(x, y + 1) + 1, get(x + 1, y + 1) + 1.4, get(x - 1, y + 1) + 1.4);
  const R = Math.max(...d), r = Math.max(1.5, 0.42 * R), thick = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (d[i] >= r) { const x = i % w, y = (i / w) | 0, q = Math.ceil(d[i]); for (let b = -q; b <= q; b++) for (let a = -q; a <= q; a++) if (a * a + b * b <= (d[i] - 0.3) ** 2 && x + a >= 0 && x + a < w && y + b >= 0 && y + b < h && op[(y + b) * w + x + a]) thick[(y + b) * w + x + a] = 1; }
  const lumps = islands(P, Int8Array.from(thick, v => (v ? 1 : -1))).map(a => ({ px: a.px, ...spanOf(P, a.px) })).sort((a, b) => b.n - a.n), trunk = lumps[0];
  for (let i = 0; i < n; i++) if (op[i]) set(i, "body");
  if (!trunk) return { p, joints };
  // the trunk: one, two or three lumps behind each other, divided where it is narrow
  const tall = Array.from({ length: trunk.x1 - trunk.x0 + 1 }, () => 0);
  for (const i of trunk.px) tall[i % w - trunk.x0]++;
  const cuts = [];
  for (let x = 2; x < tall.length - 2; x++) { const l = Math.max(...tall.slice(0, x)), q = Math.max(...tall.slice(x + 1)), lo = Math.min(l, q); if (tall[x] <= 0.72 * lo && tall[x] === Math.min(...tall.slice(Math.max(0, x - 3), x + 4)) && lo > 3) { if (cuts.length && x - cuts.at(-1) < 0.15 * tall.length) { if (tall[x] < tall[cuts.at(-1)]) cuts[cuts.length - 1] = x; } else cuts.push(x); } }
  const c2 = cuts.sort((a, b) => tall[a] - tall[b]).slice(0, 2).sort((a, b) => a - b).map(x => x + trunk.x0), small = c2.length === 1 && Math.max(...tall.slice(c2[0] - trunk.x0)) < 0.5 * Math.max(...tall) && trunk.x1 - c2[0] < 0.3 * tall.length, lump = x => (!c2.length ? "body" : c2.length === 1 ? (x <= c2[0] ? (small ? "body" : "abdomen") : small ? "head" : "body") : x <= c2[0] ? "abdomen" : x <= c2[1] ? "body" : "head");
  for (const i of trunk.px) set(i, lump(i % w));
  const bb = spanOf(P, trunk.px.filter(i => lump(i % w) === "body")), side = x => (x > bb.cx ? "front" : "back");
  // other lumps: pincers beside or in front, high up behind a sting
  for (const q of lumps.slice(1)) if (q.n > 3) { if (q.cx < bb.cx && q.y1 < bb.y0 && W > 1.2 * H) for (const i of q.px) set(i, "sting"); else for (const i of q.px) set(i, `claw_${side(q.cx)}`); }
  const rest = Int8Array.from(op, (v, i) => (v && !thick[i] ? 1 : -1)), legs = [];
  for (const { px } of islands(P, rest)) {
    const b = spanOf(P, px), low = b.y1 >= y1 - 0.25 * H && b.y1 > bb.cy;
    if (low) {
      // feet: pixels with nothing below them; a chain goes up from each until it meets another
      const on = new Set(px), mine = new Map(), feet = [];
      for (const i of px.slice().sort((a, c) => c - a)) {
        const from = [i + w, i + w - 1, i + w + 1, i + 1, i - 1].map(j => (on.has(j) ? mine.get(j) : undefined)).filter(v => v !== undefined);
        if (from.length) mine.set(i, from[0]); else if (((i / w) | 0) > y1 - 0.3 * H) { mine.set(i, feet.length); feet.push({ foot: i, px: [] }); } else mine.set(i, -1);
      }
      for (const i of px) { const k = mine.get(i); if (k >= 0) feet[k].px.push(i); else if (feet.length) feet[0].px.push(i); }
      const real = feet.filter(f => f.px.length >= Math.max(3, 0.06 * H));
      for (const f of feet) if (!real.includes(f) && real.length) real.reduce((a, c) => (Math.abs(a.foot % w - f.foot % w) < Math.abs(c.foot % w - f.foot % w) ? a : c)).px.push(...f.px);
      legs.push(...real);
    } else if (b.cx < bb.x0 && b.y0 < bb.y0 && px.length > 0.02 * W * H) { const root = { x: bb.x0, y: bb.cy }, far = Math.max(...px.map(i => dist(point(P, i), root))); for (const i of px) { const t = (Math.atan2(-(((i / w) | 0) - bb.cy), bb.x0 - i % w) / Math.PI + (dist(point(P, i), root) / far)) / 1.6; set(i, t < 0.4 ? "tail1" : t < 0.7 ? "tail2" : "tail3"); } }
    else if (px.some(i => beside(P, i).some(j => L.claw_front - 1 === p.subarray(j * N, j * N + N).indexOf(Math.fround(0.9)) || L.claw_back - 1 === p.subarray(j * N, j * N + N).indexOf(Math.fround(0.9))))) for (const i of px) set(i, `arm_${side(b.cx)}`);
    else if (b.y1 < bb.cy + 0.3 * H && b.cx > bb.cx - 0.2 * W && px.length > 2) for (const i of px) set(i, "feelers");
  }
  legs.sort((a, b) => b.px.length - a.px.length).splice(8);
  // from the front to the back; more than four: the ones drawn higher up are the far ones
  const high = legs.slice().sort((a, b) => b.foot - a.foot), near = new Set(legs.length > 4 ? high.slice(0, Math.max(4, Math.ceil(legs.length / 2))) : legs), count = { front: 0, back: 0 };
  for (const f of legs.sort((a, b) => b.foot % w - a.foot % w)) {
    let s = near.has(f) ? "front" : "back"; if (count[s] === 4) s = s === "front" ? "back" : "front";
    const l = LEGS.find(q => q.side === s && q.n === count[s] + 1), F = point(P, f.foot); count[s]++;
    const K = point(P, f.px.reduce((a, b) => (((a / w) | 0) <= ((b / w) | 0) ? a : b))), H2 = f.px.map(i => point(P, i)).reduce((a, b) => (dist(a, { x: bb.cx, y: bb.cy }) <= dist(b, { x: bb.cx, y: bb.cy }) ? a : b));
    joints[l.hip] = H2; joints[l.knee] = K; joints[l.foot] = F;
    for (const i of f.px) { const q = point(P, i); set(i, segDist(q.x, q.y, H2, K) < segDist(q.x, q.y, K, F) ? l.upper : l.lower); }
  }
  return { p, joints };
}

/**
 * The pieces of the drawing: areas of nearly one colour, the lines between them left out. → { id: Int32Array (−1 = a line or a speck), list: [[pixel, …], …] }
 */
function pieces(P, on) {
  const { n, w, rgba, dark } = P, id = new Int32Array(n).fill(-1), list = [], free = i => on[i] && !(P.hasLines && dark[i]);
  for (let s = 0; s < n; s++) {
    if (!free(s) || id[s] >= 0) continue;
    const px = [s], k = list.length;
    id[s] = k;
    for (let a = 0; a < px.length; a++) { const i = px[a]; for (const j of beside(P, i)) if (id[j] < 0 && free(j) && Math.abs(rgba[i * 4] - rgba[j * 4]) + Math.abs(rgba[i * 4 + 1] - rgba[j * 4 + 1]) + Math.abs(rgba[i * 4 + 2] - rgba[j * 4 + 2]) < 36) { id[j] = k; px.push(j); } }
    list.push(px);
  }
  return { id, list };
}
/**
 * Every pixel `on` gets one of K answers: e[pixel · K + k] = how likely each is. A piece of the drawing nearly all of which says the same is that; pixels of
 * other pieces decide with the ones around them; lines go to what is beside them
 */
function decided(P, on, e, K, G = pieces(P, on), sure = 0.72) {
  const { n } = P, out = new Int8Array(n).fill(-1), vote = new Float32Array(K), top = i => { let b = 0; for (let k = 1; k < K; k++) if (e[i * K + k] > e[i * K + b]) b = k; return b; };
  for (const px of G.list) {
    if (px.length < 2) continue;
    vote.fill(0);
    const sum = new Float32Array(K);
    for (const i of px) { vote[top(i)]++; for (let k = 0; k < K; k++) sum[k] += e[i * K + k]; }
    let b = 0;
    for (let k = 1; k < K; k++) if (sum[k] > sum[b]) b = k;
    if (vote[b] >= sure * px.length || (px.length < 12 && sum[b] > 0.5 * px.length)) { for (const i of px) out[i] = b; continue; }
    // not one thing: every pixel with its neighbours in the piece
    const me = G.id[px[0]];
    for (const i of px) { sum.fill(0); for (let k = 0; k < K; k++) sum[k] = 2 * e[i * K + k]; for (const j of around(P, i, 1)) if (G.id[j] === me) for (let k = 0; k < K; k++) sum[k] += 0.5 * e[j * K + k]; let q = 0; for (let k = 1; k < K; k++) if (sum[k] > sum[q]) q = k; out[i] = q; }
  }
  // a leg may be nothing but a line: what isn't beside a piece decides for itself, with the line around it
  const alone = [];
  for (let i = 0; i < n; i++) if (on[i] && out[i] < 0 && !around(P, i, 1).some(j => out[j] >= 0)) alone.push(i);
  for (const i of alone) { const sum = new Float32Array(K); for (let k = 0; k < K; k++) sum[k] = e[i * K + k]; for (const j of around(P, i, 1)) if (on[j]) for (let k = 0; k < K; k++) sum[k] += 0.5 * e[j * K + k]; let b = 0; for (let k = 1; k < K; k++) if (sum[k] > sum[b]) b = k; out[i] = b; }
  // lines and specks: the most likely of the answers around them
  for (let round = 0, left = true; left && round < P.w + P.h; round++) {
    const next = [];
    left = false;
    for (let i = 0; i < n; i++) if (on[i] && out[i] < 0) {
      left = true;
      let b = -1, bv = -1;
      const c = new Float32Array(K);
      for (const j of around(P, i, 1)) if (out[j] >= 0) c[out[j]] += Math.abs(j - i) === 1 || Math.abs(j - i) === P.w ? 1 : 0.5;
      for (let k = 0; k < K; k++) if (c[k] || e[i * K + k] > 0.55) { const v = e[i * K + k] + 0.06 * c[k]; if (v > bv) { bv = v; b = k; } }
      if (b >= 0) next.push([i, b]);
    }
    if (!next.length) { for (let i = 0; i < n; i++) if (on[i] && out[i] < 0) out[i] = top(i); break; }
    for (const [i, b] of next) out[i] = b;
  }
  return out;
}

function see(P) {
  const V = net.awake() ? seenBy(P) : plain(P), { n, w, op } = P, T0 = THINGS.length, g = new Float32Array(n * T0), lab = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (op[i]) for (let c = 0; c < N; c++) g[i * T0 + THING_OF[c]] += V.p[i * N + c];
  const G = pieces(P, op), at = decided(P, op, g, T0, G);
  loose(P, at, g);
  // a head of a few pixels is none
  const size = new Array(T0).fill(0); for (const t of at) if (t >= 0) size[t]++;
  for (const id of ["head", "abdomen"]) { const t = thing(id), all = size[thing("body")] + size[thing("abdomen")] + size[thing("head")]; if (size[t] && size[t] < 0.05 * all) for (const a of islands(P, Int8Array.from(at, v => (v === t ? 1 : -1)))) { const c = new Map(); for (const i of a.px) for (const j of around(P, i, 1)) if (at[j] >= 0 && at[j] !== t) c.set(at[j], (c.get(at[j]) || 0) + 1); const to = [...c].sort((p, q) => q[1] - p[1])[0]; if (to) for (const i of a.px) at[i] = to[0]; } }
  coloured(P, at, G);
  // everything but the legs
  for (let i = 0; i < n; i++) if (at[i] >= 0 && at[i] !== LEGS_T) { const ids = THINGS[at[i]][1]; let b = ids[0]; for (const id of ids) if (V.p[i * N + L[id] - 1] > V.p[i * N + L[b] - 1]) b = id; lab[i] = L[b]; }
  const J = legsIn(P, V, at, lab);
  inked(P, lab);
  strays(P, lab);
  for (const s of ["front", "back"]) fingerOf(P, lab, s);
  return { P, lab, J, V };
}
/** what is seen between the halves of a leg, or between two legs: a piece in a colour that only the trunk has is the trunk, one that only legs have is a leg */
function coloured(P, at, G) {
  const trunk = new Set(TRUNK.map(id => THING_OF[L[id] - 1])), side = t => (t === LEGS_T ? 0 : trunk.has(t) ? 1 : -1), all = [new Map(), new Map()], sure = [0, 0];
  for (let i = 0; i < P.n; i++) if (at[i] >= 0 && G.id[i] >= 0) { const s = side(at[i]); if (s >= 0) { all[s].set(P.key[i], (all[s].get(P.key[i]) || 0) + 1); sure[s]++; } }
  if (sure[0] < 12 || sure[1] < 12) return;
  for (const px of G.list) {
    const s = side(at[px[0]]), c = new Map();
    if (s < 0 || px.length > 0.1 * sure[s] || !px.every(i => at[i] === at[px[0]])) continue;
    for (const i of px) c.set(P.key[i], (c.get(P.key[i]) || 0) + 1);
    let here = 0, there = 0; for (const [k, m] of c) { here += Math.min(m, (all[s].get(k) || 0) - m); there += Math.min(m, (all[1 - s].get(k) || 0) / 3); }
    if (here > 0.1 * px.length || there < 0.8 * px.length) continue;
    // … the nearest one of that colour
    const q = point(P, px[px.length >> 1]); let to = -1, d = (0.35 * P.H) ** 2;
    for (let i = 0; i < P.n; i++) if (at[i] >= 0 && side(at[i]) === 1 - s && c.has(P.key[i])) { const e = (i % P.w + 0.5 - q.x) ** 2 + (((i / P.w) | 0) + 0.5 - q.y) ** 2; if (e < d) { d = e; to = at[i]; } }
    if (to >= 0) for (const i of px) at[i] = to;
  }
}
/** small pieces of the trunk away from the rest of it go to what is around them: nothing may hang on them */
function strays(P, lab) {
  for (let round = 0; round < 2; round++) for (const v of TRUNK_L) {
    const is = islands(P, Int8Array.from(lab, l => (l === v ? 1 : -1))).sort((a, b) => a.px.length - b.px.length), most = is.length ? is.at(-1).px.length : 0;
    for (const { px } of is.slice(0, -1)) {
      if (px.length > 0.15 * most) break;
      const next = new Map(); for (const i of px) for (const j of around(P, i, 1)) if (lab[j] && lab[j] !== v) next.set(lab[j], (next.get(lab[j]) || 0) + 1 + (TRUNK_L.has(lab[j]) ? 0.5 : 0));
      const to = [...next].sort((a, b) => b[1] - a[1])[0];
      if (to) for (const i of px) lab[i] = to[0];
    }
  }
}
/** the line between a leg and the trunk goes around the leg, when there is no more of the trunk's line beside it (else it stays on the body when the leg moves) */
function inked(P, lab) {
  if (!P.hasLines) return;
  const was = lab.slice();
  for (let i = 0; i < P.n; i++) {
    if (!TRUNK_L.has(was[i]) || !P.dark[i]) continue;
    const b = beside(P, i), legs = b.filter(j => LEG_L.has(was[j]) && !P.dark[j]);
    // trunk on one side, leg on the other, and no air
    if (legs.length && b.some(j => TRUNK_L.has(was[j]) && !P.dark[j]) && b.length === 4 && b.every(j => P.op[j])) lab[i] = was[legs[0]];
  }
}
/** a pincer: going away from where it hangs, it falls into two. The smaller one is the finger that moves. (Which one it is the net can't know: both are drawn alike) */
function fingerOf(P, lab, s) {
  const { n } = P, C = L[`claw_${s}`], F = L[`finger_${s}`], A = L[`arm_${s}`], px = [], d = new Int32Array(n).fill(-1);
  for (let i = 0; i < n; i++) if (lab[i] === C || lab[i] === F) { lab[i] = C; px.push(i); }
  if (px.length < 12) return;
  // steps from the arm, else from the trunk, else from its lowest pixel
  const next = ok => px.filter(i => around(P, i, 1).some(j => ok(lab[j])));
  let go = next(v => v === A); if (!go.length) go = next(v => v === L.body || v === L.head); if (!go.length) go = [px.at(-1)];
  for (const i of go) d[i] = 0;
  let far = 0;
  while (go.length) { const q = []; for (const i of go) for (const j of beside(P, i)) if (lab[j] === C && d[j] < 0) { d[j] = d[i] + 1; far = Math.max(far, d[j]); q.push(j); } go = q; }
  for (let t = Math.max(1, Math.round(0.2 * far)); t < 0.85 * far; t++) {
    const v = new Int8Array(n).fill(-1);
    for (const i of px) if (d[i] > t) v[i] = 1;
    const two = islands(P, v).map(a => a.px).filter(a => a.length >= Math.max(3, 0.07 * px.length)).sort((a, b) => b.length - a.length);
    if (two.length > 1) { for (const i of two[1]) lab[i] = F; return; }
  }
}

/** small pieces of a thing away from the rest of it belong to what is around them */
function loose(P, at, q) {
  const T0 = THINGS.length, all = new Array(T0).fill(0);
  for (const t of at) if (t >= 0) all[t]++;
  for (let round = 0; round < 2; round++) {
    const is = islands(P, at).sort((a, b) => a.px.length - b.px.length), most = new Array(T0).fill(0);
    for (const a of is) most[a.v] = Math.max(most[a.v], a.px.length);
    for (const { v, px } of is) {
      if (v === LEGS_T ? px.length > Math.max(2, 0.0015 * P.H * P.H) : px.length === most[v] && px.length > Math.max(2, 0.002 * P.H * P.H)) continue;
      if (v !== LEGS_T && px.length > 0.35 * most[v]) continue;
      const on = new Set(px), next = new Map();
      for (const i of px) for (const j of around(P, i, 1)) if (!on.has(j) && at[j] >= 0) next.set(at[j], (next.get(at[j]) || 0) + 1);
      if (!next.size) continue;
      // what it touches most, as far as the net finds that possible
      let best = -1, bv = -Infinity;
      for (const [t, c] of next) { let s = 0; for (const i of px) s += q[i * T0 + t]; const u = c / px.length + 2 * s / px.length; if (u > bv) { bv = u; best = t; } }
      for (const i of px) at[i] = best;
    }
  }
}

/**
 * The legs: every pixel of them goes to one of the eight, then to its upper or lower half. The net says how likely each is and where hips, knees and feet
 * are; pixels of one piece of the drawing agree with each other, and a leg is a chain: what lies far away from its line belongs to another one. Writes lab → joints
 */
function legsIn(P, V, at, lab) {
  const { n, w } = P, K = LEGS.length, on = Uint8Array.from(at, t => (t === LEGS_T ? 1 : 0)), px = [], J = {};
  for (let i = 0; i < n; i++) if (on[i]) px.push(i);
  if (!px.length) return J;
  const e = new Float32Array(n * K);
  for (const i of px) { let s = 0; for (let k = 0; k < K; k++) s += e[i * K + k] = V.p[i * N + L[LEGS[k].upper] - 1] + V.p[i * N + L[LEGS[k].lower] - 1]; for (let k = 0; k < K; k++) e[i * K + k] = s > 1e-6 ? e[i * K + k] / s : 1 / K; }
  let leg = decided(P, on, e, K);
  const q = e, half = (i, l) => { const u = V.p[i * N + L[l.upper] - 1], d = V.p[i * N + L[l.lower] - 1]; return u + d > 1e-6 ? u / (u + d) : 0.5; };
  const most = cost => { for (const i of px) { let b = -1, bv = Infinity; for (let k = 0; k < K; k++) { const v = cost(i, k); if (v < bv) { bv = v; b = k; } } leg[i] = b; } }, none = new Array(K).fill(false);
  const of = () => { const l = Array.from({ length: K }, () => []); for (const i of px) l[leg[i]].push(i); return l; };
  let mine = of();
  // a leg of a few pixels is none
  const big = middle(mine.map(m => m.length).filter(Boolean));
  for (let k = 0; k < K; k++) none[k] = mine[k].length < Math.max(2, 0.04 * big) || !V.joints[LEGS[k].knee];
  // … and a bit of one that looks out beside another goes along with that one (it has no hip and no knee of its own to move by)
  for (let k = 0; k < K; k++) if (!none[k] && mine[k].length < 0.15 * big) {
    const next = new Map(); for (const i of mine[k]) for (const j of beside(P, i)) if (leg[j] >= 0 && leg[j] !== k && mine[leg[j]].length > 0.4 * big) next.set(leg[j], (next.get(leg[j]) || 0) + 1);
    const to = [...next].sort((a, b) => b[1] - a[1])[0];
    if (to && to[1] >= Math.max(2, 0.35 * Math.sqrt(mine[k].length))) none[k] = true;
  }
  let line = LEGS.map((l, k) => (none[k] ? null : placed(P, mine[k], at, { H: V.joints[l.hip], K: V.joints[l.knee], F: V.joints[l.foot] })));
  for (let round = 0; round < 3; round++) {
    line = line.map((c, k) => (c && mine[k].length > 1 ? chained(P, mine[k], c, i => half(i, LEGS[k])) : null));
    most((i, k) => { if (!line[k]) return 99; const x = i % w + 0.5, y = ((i / w) | 0) + 0.5, c = line[k], d = Math.min(segDist(x, y, c.H, c.K), segDist(x, y, c.K, c.F)) / c.r; return -Math.log(q[i * K + k] + 0.02) + Math.min(6, 0.15 * d * d); });
    mine = of();
  }
  // a piece that doesn't hang on the rest of its leg and isn't on its line either goes to the leg it touches
  for (let round = 0; round < 2; round++) for (const { v, px: part } of islands(P, leg).sort((a, b) => a.px.length - b.px.length)) {
    const all = mine[v].length, c = line[v];
    if (part.length > 0.5 * all) continue;
    const on2 = new Set(part), next = new Map(), off = part.reduce((t, i) => t + Math.min(segDist(i % w + 0.5, ((i / w) | 0) + 0.5, c.H, c.K), segDist(i % w + 0.5, ((i / w) | 0) + 0.5, c.K, c.F)), 0) / part.length / c.r;
    if (off < 1.1 && part.length > 2 && !apart(P, part, mine[v], on2)) continue;
    for (const i of part) for (const j of around(P, i, 1)) if (!on2.has(j) && leg[j] >= 0) next.set(leg[j], (next.get(leg[j]) || 0) + 1);
    if (!next.size) continue;
    const to = [...next].sort((a, b) => b[1] - a[1])[0][0];
    for (const i of part) leg[i] = to;
    mine = of();
  }
  // of a leg that is seen only below its knee the line turns back on itself: all of it is the lower half
  const below = line.map((c, k) => { if (!c || !mine[k].length) return false; const a = dist(c.H, c.K) || 1, b = dist(c.K, c.F) || 1, turn = ((c.H.x - c.K.x) * (c.F.x - c.K.x) + (c.H.y - c.K.y) * (c.F.y - c.K.y)) / a / b; return turn > 0.8 && mean(mine[k].map(i => half(i, LEGS[k]))) < 0.4; });
  // (a thigh may be much thicker than the rest)
  const wide = line.map((c, k) => { if (!c) return [1, 1]; let a = 0, b = 0; for (const i of mine[k]) { const x = i % w + 0.5, y = ((i / w) | 0) + 0.5; if (segDist(x, y, c.H, c.K) < segDist(x, y, c.K, c.F)) a++; else b++; } const of2 = (m, l) => clamp(m / Math.max(1, l) / 2, 0.6 * c.r, 1.8 * c.r); return [of2(a, dist(c.H, c.K)), of2(b, dist(c.K, c.F))]; });
  for (const i of px) {
    if (below[leg[i]]) { lab[i] = L[LEGS[leg[i]].lower]; continue; }
    const l = LEGS[leg[i]], c = line[leg[i]], x = i % w + 0.5, y = ((i / w) | 0) + 0.5, [ru, rd] = wide[leg[i]], u = c ? segDist(x, y, c.H, c.K) / ru : 0, d = c ? segDist(x, y, c.K, c.F) / rd : 0;
    lab[i] = L[(c ? clamp(d * d - u * u, -4, 4) : 0) + 2 * (half(i, l) - 0.5) + (c && Math.abs(u - d) < 0.3 ? 0.5 * Math.sign(d - u) : 0) >= 0 ? l.upper : l.lower];
  }
  // what is too far from the line of its leg, and could as well be the body, is the body: how thick a leg is shows below the knee, where there is nothing behind it
  const inTrunk = new Map(), inLeg = new Map(); for (let i = 0; i < n; i++) { const m = TRUNK_L.has(lab[i]) ? inTrunk : LEG_L.has(lab[i]) ? inLeg : null; if (m) m.set(P.key[i], (m.get(P.key[i]) || 0) + 1); }
  LEGS.forEach((l, k) => {
    const c = line[k], low = c ? mine[k].filter(i => lab[i] === L[l.lower]) : [];
    if (!c || !low.length) return;
    const r = Math.max(0.5, low.length / Math.max(1, dist(c.K, c.F)) / 2), far = 1.6 * r + 0.6, off = new Int8Array(n).fill(-1), to = new Map();
    for (const i of mine[k]) {
      const x = i % w + 0.5, y = ((i / w) | 0) + 0.5, d = Math.min(segDist(x, y, c.H, c.K), segDist(x, y, c.K, c.F));
      if (d <= far) continue;
      let t = null, tv = 0; for (const id of TRUNK) { const v = V.p[i * N + L[id] - 1]; if (v > tv) { tv = v; t = id; } }
      if (tv > 0.12) { off[i] = 1; to.set(i, L[t]); }
    }
    // (a thick thigh goes on there in its own colour, and has its outline on the far side: then it is the leg all the same)
    const own = new Set(mine[k]), same = (i, j) => P.key[i] === P.key[j] && !(P.hasLines && P.dark[i]);
    for (const { px: part } of islands(P, off)) {
      let leg2 = 0, trunk = 0, rim2 = 0;
      for (const i of part) for (const j of beside(P, i)) if (P.op[j] && off[j] < 0) { const s2 = same(i, j); if (own.has(j)) leg2 += s2; else if (TRUNK_L.has(lab[j])) { trunk += s2; rim2 += P.hasLines && P.dark[i] ? 1 : 0; } }
      const hue = part.filter(i => !(P.hasLines && P.dark[i])), tr = hue.filter(i => (inTrunk.get(P.key[i]) || 0) > 2 * (inLeg.get(P.key[i]) || 0)).length;
      if (hue.length && tr < 0.1 * hue.length && leg2 > 2 * trunk && rim2 > 0) continue;
      for (const i of part) lab[i] = to.get(i);
    }
  });
  LEGS.forEach((l, k) => { const c = line[k]; if (c && mine[k].length && !below[k]) { J[l.hip] = c.H; J[l.knee] = { x: half5(c.K.x), y: half5(c.K.y) }; J[l.foot] = c.F; } });
  return J;
}
/**
 * Where the net sees the joints of a leg, as far as that is on the leg: from the front the two sides look alike, and the foot of one is easily seen at the
 * other. Else the foot is the pixel farthest along the leg from the trunk, the knee the one farthest off the straight line
 */
function placed(P, px, at, c) {
  const tol = 0.15 * P.H + 2, off = p => { let d = Infinity; if (p) for (const i of px) d = Math.min(d, dist(point(P, i), p)); return d; }, bad = { H: off(c.H) > 1.5 * tol, K: off(c.K) > tol, F: off(c.F) > tol };
  if (!bad.H && !bad.K && !bad.F) return c;
  // steps along the leg, from where it touches something else
  const on = new Set(px), d = new Map(), from = bad.H ? px.filter(i => around(P, i, 1).some(j => at[j] >= 0 && at[j] !== LEGS_T)) : [px.reduce((a, i) => (dist(point(P, i), c.H) < dist(point(P, a), c.H) ? i : a), px[0])];
  if (!from.length) from.push(px.reduce((a, i) => (i < a ? i : a), px[0]));
  let go = from, last = from[0]; for (const i of go) d.set(i, 0);
  while (go.length) { const next = []; for (const i of go) for (const j of around(P, i, 1)) if (on.has(j) && !d.has(j)) { d.set(j, d.get(i) + 1); next.push(j); } if (next.length) last = next.reduce((a, j) => (j > a ? j : a), next[0]); go = next; }
  const F = bad.F ? point(P, last) : c.F, H = bad.H ? point(P, from.reduce((a, i) => (dist(point(P, i), F) > dist(point(P, a), F) ? i : a), from[0])) : c.H;
  if (!bad.K) return { H, K: c.K, F };
  const l = dist(H, F) || 1, side = p => Math.abs((p.x - H.x) * (F.y - H.y) - (p.y - H.y) * (F.x - H.x)) / l, K = px.map(i => point(P, i)).reduce((a, p) => (side(p) > side(a) ? p : a), { x: (H.x + F.x) / 2, y: (H.y + F.y) / 2 });
  return { H, K, F };
}
/** is there nothing but air on the straight way from a piece of a leg to the rest of it? */
function apart(P, part, all, on) {
  const rest = all.filter(i => !on.has(i));
  if (!rest.length) return false;
  let d = Infinity, p = null, q = null;
  for (let a = 0; a < part.length; a += 1 + (part.length >> 6)) for (let b = 0; b < rest.length; b += 1 + (rest.length >> 7)) { const u = point(P, part[a]), v = point(P, rest[b]), e = dist(u, v); if (e < d) { d = e; p = u; q = v; } }
  let air = 0;
  for (let t = 1; t < d; t++) if (!P.op[Math.floor(p.y + (q.y - p.y) * t / d) * P.w + Math.floor(p.x + (q.x - p.x) * t / d)]) air++;
  return air > Math.max(2, 0.4 * d);
}
const half5 = v => Math.floor(v) + 0.5;
/** the line hip – knee – foot that fits the pixels of a leg best, near where the net sees them. up(pixel): how likely it is the upper half → { H, K, F, r } (r: half its width) */
function chained(P, px, c, up) {
  const pts = px.map(i => point(P, i)), long = dist(c.H, c.K) + dist(c.K, c.F) || 1;
  // the ends: the pixels farthest out that way
  const end = (from, to) => { const l = dist(from, to) || 1, ux = (to.x - from.x) / l, uy = (to.y - from.y) / l; let best = to, bv = -Infinity; for (const p of pts) { const a = (p.x - from.x) * ux + (p.y - from.y) * uy, o = Math.abs((p.x - from.x) * uy - (p.y - from.y) * ux), v = Math.min(a, l * 1.25) - 0.8 * o; if (v > bv) { bv = v; best = p; } } return best; };
  const F = end(c.K, c.F), H = end(c.K, c.H), some = pts.length > 160 ? pts.filter((_, i) => i % Math.ceil(pts.length / 160) === 0) : pts, w = pts.length > 160 ? px.filter((_, i) => i % Math.ceil(pts.length / 160) === 0).map(up) : px.map(up);
  let K = c.K, bv = Infinity;
  const tryAt = k => {
    let s = 0;
    for (let i = 0; i < some.length; i++) { const p = some[i], u = segDist(p.x, p.y, H, k), d = segDist(p.x, p.y, k, F); s += Math.min(u, d) + 0.5 * (u < d ? 1 - w[i] : w[i]); }
    const v = s / some.length + 0.06 * dist(k, c.K) / (0.02 * long + 0.5);
    if (v < bv) { bv = v; K = k; }
  };
  for (let R = 0.12 * long + 1, step = Math.max(1, R / 3); step >= 0.5; step /= 2, R = 2 * step) { const m = K; for (let y = -R; y <= R + 1e-6; y += step) for (let x = -R; x <= R + 1e-6; x += step) tryAt({ x: m.x + x, y: m.y + y }); if (step <= 0.5) break; }
  // half its width: pixels for each step of length
  const r = clamp(px.length / Math.max(1, dist(H, K) + dist(K, F)) / 2, 0.6, 0.2 * long + 0.6);
  return { H, K, F, r };
}

function guessJoints(frame) {
  const real = realSize(frame);
  if (real.k > 1) return times(guessJoints(real.frame), v => v * real.k);
  const M = found(frame), J = Object.fromEntries(JOINTS.map(j => [j.id, null]));
  if (!M) return J;
  const B = build(M.P, M.lab, {}, { ...M.V.joints, ...M.J });
  for (const j of JOINTS) if (B.px[j.part]) J[j.id] = B.J[j.part];
  return J;
}
function guessLabels(frame) {
  const real = realSize(frame);
  if (real.k > 1) { const l = guessLabels(real.frame); return Uint8Array.from({ length: frame.w * frame.h }, (_, i) => l[Math.floor(((i / frame.w) | 0) / real.k) * real.frame.w + Math.floor(i % frame.w / real.k)]); }
  const M = found(frame);
  return M ? M.lab.slice() : new Uint8Array(frame.w * frame.h);
}
/** places where a cut (his or ours) looks wrong: a leg in two pieces far from each other, a leg that belongs to the body */
function checkCut(frame, labels) {
  const real = realSize(frame);
  if (real.k > 1) return checkCut(real.frame, shrunk(frame, labels, real.k, real.frame)).map(u => ({ ...u, px: blownUp(frame, u.px, real.k, real.frame) }));
  const P = look(frame), { n, w, H, y1 } = P, out = [];
  if (P.x1 < 0 || H < 12) return out;
  const px = pixelsOf(P, labels), of = new Int8Array(n).fill(-1), name = l => `${NEAR[l.side]}${NTH[l.n]}腿`;
  LEGS.forEach((l, k) => { for (const id of [l.upper, l.lower]) for (const i of px[id] || []) of[i] = k; });
  const legs = LEGS.map(() => []);
  for (const a of islands(P, of)) legs[a.v].push(a.px);
  legs.forEach((list, k) => {
    list.sort((a, b) => b.length - a.length);
    const all = list.reduce((t, a) => t + a.length, 0);
    for (const a of list.slice(1)) {
      if (a.length < Math.max(4, 0.15 * all)) continue;
      // behind other parts it may go on; but there has to be something on the way from this piece to the big one
      const to = new Set(list[0]), far = new Int32Array(n).fill(-1);
      let go = a, d = 0, met = false;
      for (const i of a) far[i] = 0;
      for (; go.length && !met && d < 0.45 * H; d++) { const next = []; for (const i of go) for (const j of around(P, i, 1)) if (far[j] < 0 && P.op[j]) { far[j] = d + 1; next.push(j); met ||= to.has(j); } go = next; }
      if (!met) out.push({ text: `${name(LEGS[k])}分成了离得很远的两截：这一截是不是另一条腿？`, px: a });
    }
  });
  // thin things that go from the body down to the ground
  const trunk = Int8Array.from(labels, v => (v === L.body || v === L.abdomen || v === L.head ? 1 : -1)), r = Math.max(2, 0.045 * Math.max(H, 0.7 * (P.x1 - P.x0 + 1))), low = y1 - 0.12 * H, thin = new Int8Array(n).fill(-1);
  for (let y = P.y0; y <= y1; y++) for (let x = P.x0, a = -1; x <= P.x1 + 1; x++) { const on = x <= P.x1 && trunk[y * w + x] > 0; if (on && a < 0) a = x; if (!on && a >= 0) { if (x - a <= 2 * r) for (let q = a; q < x; q++) thin[y * w + q] = 1; a = -1; } }
  for (const { px: a } of islands(P, thin)) { const b = spanOf(P, a); if (b.y1 >= low && b.y1 - b.y0 + 1 >= Math.max(4, 0.16 * H) && b.y1 - b.y0 >= b.x1 - b.x0 && b.n <= 2 * r * (b.y1 - b.y0 + 1)) out.push({ text: "这里像是一条腿，现在归在身体里：是腿就涂成腿", px: a }); }
  // where our own cut was not sure and he left it as it was: the three biggest places
  const M = net.awake() ? found(frame) : null;
  if (M) {
    const weak = new Int8Array(n).fill(-1), all = P.op.reduce((t, v) => t + v, 0);
    for (let i = 0; i < n; i++) if (labels[i] && labels[i] === M.lab[i]) { let v = 0; for (const c of SAME[labels[i] - 1]) v += M.V.p[i * N + c]; if (v < 0.35) weak[i] = labels[i]; }
    const list = islands(P, weak).map(a => ({ v: a.v, px: a.px })).filter(a => a.px.length >= Math.max(8, 0.012 * all) && !out.some(u => u.px.some(i => a.px.includes(i)))).sort((a, b) => b.px.length - a.px.length).slice(0, 3);
    for (const { v, px: a } of list) { const p = PARTS[v - 1], l = LEG_OF.get(p.id); out.push({ text: l ? `这一块拿不准是不是${name(l)}的` : `这一块拿不准是不是「${p.name}」`, px: a }); }
  }
  return out;
}
/** for every part: the parts (as the net counts them) that are the same thing. Upper or lower half doesn't matter, nor which finger of a pincer */
const SAME = PARTS.map(p => { const l = LEG_OF.get(p.id), t = THINGS[THING_OF[L[p.id] - 1]][1]; return (l ? [l.upper, l.lower] : t).map(id => L[id] - 1); });

// ─── rig ───────────────────────────────────────────────────────────────────────

/** what a part hangs on when all that has(id) is there: the first one of these (legs and arms: see build) */
const HANGS = { abdomen: ["body"], head: ["body"], jaws: ["head", "body"], feelers: ["head", "body"], tail1: ["body"], tail2: ["tail1", "body"], tail3: ["tail2", "tail1", "body"], sting: ["tail3", "tail2", "tail1", "body"] };
for (const { upper, lower } of LEGS) { HANGS[upper] = ["body"]; HANGS[lower] = [upper, "body"]; }
for (const s of ["front", "back"]) { HANGS[`arm_${s}`] = ["body"]; HANGS[`claw_${s}`] = [`arm_${s}`, "body"]; HANGS[`finger_${s}`] = [`claw_${s}`, `arm_${s}`, "body"]; }
const parentIn = (id, has) => (id === "body" ? null : HANGS[id].find(has) || "body");
/** what comes after a piece of a limb */
const NEXT = { ...Object.fromEntries(LEGS.map(l => [l.upper, l.lower])), arm_front: "claw_front", arm_back: "claw_back", tail1: "tail2", tail2: "tail3", tail3: "sting" };

/** pixels of every part: { <id>: [pixel, …] } */
function pixelsOf(P, lab) { const px = {}; for (let i = 0; i < P.n; i++) if (lab[i]) (px[PARTS[lab[i] - 1].id] ||= []).push(i); return px; }
function nearestTo(P, px, q) { let best = px[0], d = Infinity; for (const i of px) { const v = dist(point(P, i), q); if (v < d) { d = v; best = i; } } return point(P, best); }
function farthestFrom(P, px, q) { let best = px[0], d = -1; for (const i of px) { const v = dist(point(P, i), q); if (v > d) { d = v; best = i; } } return point(P, best); }
const hullFor = (P, px) => hullOf((px || []).flatMap(i => { const x = i % P.w, y = (i / P.w) | 0; return [[x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]]; }));
const listed = m => { const l = []; for (let i = 0; i < m.length; i++) if (m[i]) l.push(i); return l; };

/** how far inside a mask every pixel is (1 = at its edge) */
function depthOf(P, m) {
  const { w, h, n } = P, d = new Float32Array(n), at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : d[y * w + x]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (m[y * w + x]) d[y * w + x] = Math.min(at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + 1.4, at(x + 1, y - 1) + 1.4);
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) if (m[y * w + x]) d[y * w + x] = Math.min(d[y * w + x], at(x + 1, y) + 1, at(x, y + 1) + 1, at(x + 1, y + 1) + 1.4, at(x - 1, y + 1) + 1.4);
  return d;
}

/** the outline of the biggest piece of a mask, clockwise, pixel edge by pixel edge: [{ x, y: its middle, out: the pixel outside (−1 = none) }, …] */
function rim(P, m) {
  const { w, h } = P, big = islands(P, Int8Array.from(m, v => (v ? 1 : -1))).sort((a, b) => b.px.length - a.px.length)[0];
  if (!big) return [];
  const on = new Uint8Array(P.n); for (const i of big.px) on[i] = 1;
  const is = (x, y) => x >= 0 && y >= 0 && x < w && y < h && on[y * w + x] === 1, s = Math.min(...big.px), out = [], D = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  let x = s % w, y = (s / w) | 0, d = 0;
  const x0 = x, y0 = y;
  // (corner x, y; going along D[d] the piece is on the right)
  for (let k = 0; k < 8 * P.n; k++) {
    const [dx, dy] = D[d], L2 = d === 0 ? [x, y - 1] : d === 1 ? [x, y] : d === 2 ? [x - 1, y] : [x - 1, y - 1];
    out.push({ x: x + dx / 2, y: y + dy / 2, out: L2[0] >= 0 && L2[1] >= 0 && L2[0] < w && L2[1] < h ? L2[1] * w + L2[0] : -1 });
    x += dx; y += dy;
    const ahead = { 0: [[x, y - 1], [x, y]], 1: [[x, y], [x - 1, y]], 2: [[x - 1, y], [x - 1, y - 1]], 3: [[x - 1, y - 1], [x, y - 1]] }[d];
    if (is(...ahead[0])) d = (d + 3) % 4; else if (!is(...ahead[1])) d = (d + 1) % 4;
    if (x === x0 && y === y0 && d === 0) break;
  }
  return out;
}
/**
 * A round thing goes on behind what is in front of it: where its outline disappears there, it goes on the way it was going, in one curve to where it comes
 * out again. own: its visible pixels, front(pixel): something is in front of it there → mask of what is hidden
 */
function rounded(P, own, front) {
  const { w, h, n } = P, add = new Uint8Array(n), d = depthOf(P, own), most = Math.max(...d), r = Math.min(0.28 * most, 0.04 * P.H + 1), core = new Int8Array(n).fill(-1);
  // what it is like without its thin tongues and the single pixels far away: they say nothing about its shape
  if (r > 1) { for (let i = 0; i < n; i++) if (d[i] > r) for (const j of around(P, i, Math.ceil(r))) if (own[j] && Math.hypot(j % w - i % w, ((j / w) | 0) - ((i / w) | 0)) <= r + 0.5) core[j] = 1; } else for (let i = 0; i < n; i++) if (own[i]) core[i] = 1;
  const is = islands(P, core).sort((a, b) => b.px.length - a.px.length), solid = is.filter(a => a.px.length >= 0.08 * is[0].px.length).flatMap(a => a.px), hull = hullFor(P, solid), base = new Uint8Array(n);
  for (const i of solid) base[i] = 1;
  for (let i = 0; i < n; i++) if (!base[i] && (own[i] || front(i)) && inHull(hull, i % w + 0.5, ((i / w) | 0) + 0.5)) { base[i] = 1; if (!own[i]) add[i] = 1; }
  const E = rim(P, base), N2 = E.length;
  if (N2 < 12) return add;
  const at = e => ((e % N2) + N2) % N2, cut = E.map(e => e.out >= 0 && !base[e.out] && front(e.out));
  const p = E.map((_, e) => { let x = 0, y = 0; for (let k = -2; k <= 2; k++) { const q = E[at(e + k)]; x += q.x; y += q.y; } return { x: x / 5, y: y / 5 }; });
  const runs = v => { const l = [], s0 = cut.findIndex((c, e) => c !== cut[at(e - 1)]); if (s0 < 0) return l; for (let k = 0; k < N2;) { const s = at(s0 + k); let m = 1; while (m < N2 && cut[at(s + m)] === cut[s]) m++; if (cut[s] === v) l.push([s, m]); k += m; } return l; };
  // (a few visible pixels between two legs say nothing about where the outline goes)
  for (const [s, m] of runs(false)) if (m < 4) for (let k = 0; k < m; k++) cut[at(s + k)] = true;
  const seen = cut.filter(c => !c).length;
  if (seen < 0.12 * N2) {
    // nearly all of it is hidden: an oval as big as what there is
    const l = listed(base), mx = mean(l.map(i => i % w + 0.5)), my = mean(l.map(i => ((i / w) | 0) + 0.5));
    let a = 0, b = 0, c = 0; for (const i of l) { const x = i % w + 0.5 - mx, y = ((i / w) | 0) + 0.5 - my; a += x * x; b += x * y; c += y * y; }
    a = a / l.length + 0.1; b /= l.length; c = c / l.length + 0.1; const det = a * c - b * b;
    if (det > 0) for (let i = 0; i < n; i++) if (!own[i] && front(i)) { const x = i % w + 0.5 - mx, y = ((i / w) | 0) + 0.5 - my; if ((c * x * x - 2 * b * x * y + a * y * y) / det <= 4.2) add[i] = 1; }
    return add;
  }
  const K = clamp(Math.round(0.05 * N2), 4, 16), norm = v => { const l = Math.hypot(v.x, v.y) || 1; return { x: v.x / l, y: v.y / l }; }, angle = (u, v) => Math.atan2(u.x * v.y - u.y * v.x, u.x * v.x + u.y * v.y), turn = (v, r) => ({ x: v.x * Math.cos(r) - v.y * Math.sin(r), y: v.x * Math.sin(r) + v.y * Math.cos(r) });
  for (const [s, m] of runs(true)) {
    if (m < 3) continue;
    let ka = 0, kb = 0;
    while (ka < K && !cut[at(s - 2 - ka)]) ka++;
    while (kb < K && !cut[at(s + m + 1 + kb)]) kb++;
    if (ka < 3 || kb < 3) continue;
    // where it was going, and how it was bending: the way goes on from its last pixels
    const way = (e, k, dir) => { const a = p[at(e)], b = p[at(e - dir * (k >> 1))], c = p[at(e - dir * k)], v = norm({ x: dir * (a.x - c.x), y: dir * (a.y - c.y) }), bend = angle({ x: dir * (b.x - c.x), y: dir * (b.y - c.y) }, { x: dir * (a.x - b.x), y: dir * (a.y - b.y) }); return turn(v, clamp(bend, -0.45, 0.45)); };
    const A = p[at(s - 1)], B = p[at(s + m)], tA = way(s - 1, ka, 1), tB = way(s + m, kb, -1), c = { x: B.x - A.x, y: B.y - A.y }, d = Math.hypot(c.x, c.y);
    if (d < 2) continue;
    const fa = clamp(angle(tA, c), -0.5, 2.1), fb = clamp(angle(c, tB), -0.5, 2.1);
    if (fa + fb < 0.15) continue;
    const back = Array.from({ length: m }, (_, k) => p[at(s + m - 1 - k)]);
    for (let f = 1, go = 0; go < 12; go++, f *= 0.82) {
      const ma = f * Math.min(3.2, 2 / (1 + Math.cos(fa))) * d, mb = f * Math.min(3.2, 2 / (1 + Math.cos(fb))) * d, poly = [], u = turn(norm(c), -fa), v = turn(norm(c), fb);
      for (let k = 0; k <= 32; k++) { const t = k / 32, t2 = t * t, t3 = t2 * t, a = 2 * t3 - 3 * t2 + 1, b = t3 - 2 * t2 + t, e = 3 * t2 - 2 * t3, g = t3 - t2; poly.push({ x: a * A.x + b * ma * u.x + e * B.x + g * mb * v.x, y: a * A.y + b * ma * u.y + e * B.y + g * mb * v.y }); }
      const all = [...poly, ...back], px = [];
      let bad = 0;
      for (let y = Math.max(0, Math.floor(Math.min(...all.map(q => q.y)))); y < Math.min(h, Math.max(...all.map(q => q.y))); y++) {
        const xs = [];
        for (let k = 0; k < all.length; k++) { const q = all[k], r = all[(k + 1) % all.length], Y = y + 0.5; if ((q.y <= Y) !== (r.y <= Y)) xs.push(q.x + (Y - q.y) / (r.y - q.y) * (r.x - q.x)); }
        xs.sort((q, r) => q - r);
        for (let k = 0; k + 1 < xs.length; k += 2) for (let x = Math.max(0, Math.ceil(xs[k] - 0.5)); x + 0.5 <= xs[k + 1] && x < w; x++) { const i = y * w + x; if (base[i] || own[i]) continue; if (front(i)) px.push(i); else bad++; }
      }
      // (it can't look out behind what hides it)
      if (bad > 0.02 * px.length + 1) continue;
      for (const i of px) add[i] = 1;
      break;
    }
  }
  return add;
}

/** pixels of add around a point / along a line, as far as ok(pixel) */
function capsule(P, add, a, b, r, ok) {
  for (let y = Math.max(0, Math.floor(Math.min(a.y, b.y) - r)); y <= Math.min(P.h - 1, Math.max(a.y, b.y) + r); y++) for (let x = Math.max(0, Math.floor(Math.min(a.x, b.x) - r)); x <= Math.min(P.w - 1, Math.max(a.x, b.x) + r); x++) {
    const i = y * P.w + x;
    if (segDist(x + 0.5, y + 0.5, a, b) <= r + 0.05 && ok(i)) add[i] = 1;
  }
}
/** the two nearest pixels of two lists → { a, b, d } */
function closest(P, A, B) {
  let best = { a: null, b: null, d: Infinity };
  const edge = l => { const on = new Set(l), e = l.filter(i => beside(P, i).some(j => !on.has(j)) || i % P.w === 0 || i < P.w); return e.length ? e : l; }, Q = edge(B).map(i => point(P, i));
  for (const i of edge(A)) { const p = point(P, i); for (const q of Q) { const d = (p.x - q.x) ** 2 + (p.y - q.y) ** 2; if (d < best.d) best = { a: p, b: q, d }; } }
  best.d = Math.sqrt(best.d);
  return best;
}

/**
 * How the parts hang together: which lies in front of which (z), what they are like where they are hidden (add), what each hangs on (parent) and where it
 * turns (J, as far as `joints` doesn't say). Roots lie inside both: the limb and what it hangs on, so that nothing opens there however they are turned
 */
function build(P, lab, joints = {}, hints = {}) {
  const { w, n, H } = P, px = pixelsOf(P, lab), has = id => Boolean(px[id]), z = {}, add = {}, parent = {}, J = {}, depth = {}, mask = {}, most = Math.max(0, ...TRUNK.map(id => (px[id] || []).length)), big = TRUNK.filter(id => has(id) && (id === "body" || px[id].length > 0.03 * most));
  for (const id in px) { mask[id] = new Uint8Array(n); for (const i of px[id]) mask[id][i] = 1; add[id] = new Uint8Array(n); }
  for (const p of PARTS) z[p.id] = p.z;
  // ── what is in front of what: what is seen where a round thing must be going on lies in front of it
  const hulls = Object.fromEntries(big.map(id => [id, hullFor(P, px[id])])), over = (list, id) => { let k = 0; for (const i of list) if (inHull(hulls[id], i % w + 0.5, ((i / w) | 0) + 0.5)) k++; return k > Math.max(1, 0.06 * list.length); }, own = ids => ids.filter(has).flatMap(id => px[id]);
  if (hulls.abdomen && hulls.body) z.abdomen = over(px.abdomen, "body") && !over(px.body, "abdomen") ? 5.2 : 4.2;
  if (hulls.head && hulls.body) { const inside = (a, b) => px[a].filter(i => inHull(hulls[b], i % w + 0.5, ((i / w) | 0) + 0.5)).length; if (inside("body", "head") > 1.3 * inside("head", "body") + 2) { z.head -= 1.35; z.feelers -= 1.35; z.jaws -= 1.35; } }
  // (a near leg between two of them hides that they hang together: it is in front as well)
  if (big.length > 1) hulls.all = hullFor(P, big.flatMap(id => px[id]));
  const level = (list, back, mid, front, near) => (list.length && hulls.body && over(list, "body") ? front : near && hulls.all && list.length && over(list, "all") ? front : list.length && big.some(id => id !== "body" && z[id] > 5 && over(list, id)) ? front : list.length && hulls.abdomen && over(list, "abdomen") ? mid : back);
  for (const l of LEGS) { const k = level(own([l.upper, l.lower]), l.side === "front" ? 3.1 : 2, 4.25, 7, l.side === "front") + (l.side === "front" ? 0.45 : 0) + 0.08 * (4 - l.n); z[l.upper] = k; z[l.lower] = k + 0.04; }
  for (const s of ["front", "back"]) { const ids = [`arm_${s}`, `claw_${s}`, `finger_${s}`], k = level(own(ids), s === "front" ? 4.1 : 1, 4.6, 9) + (s === "front" ? 0.2 : 0); ids.forEach((id, i) => { z[id] = k + 0.05 * i; }); }
  const Z = [-1, ...PARTS.map(p => z[p.id])], before = id => i => lab[i] > 0 && Z[lab[i]] > z[id];
  // ── the round things, whole
  const full = {};
  for (const id of big) { add[id] = rounded(P, mask[id], before(id)); full[id] = mask[id].map((v, i) => v | add[id][i]); }
  // head and hind body reach the body: behind whatever is in front of the gap
  for (const id of big) if (id !== "body" && has("body")) {
    const c = closest(P, listed(full[id]), listed(full.body)), r = Math.max(1.5, 0.3 * Math.sqrt(Math.min(px[id].length, px.body.length)));
    if (c.d > 1.5 && c.d < 0.35 * H) for (const q of [id, "body"]) { capsule(P, add[q], c.a, c.b, r, before(q)); for (let i = 0; i < n; i++) if (add[q][i]) full[q][i] = 1; }
  }
  // (limbs hang on the main piece of each)
  for (const id of big) { const is = islands(P, Int8Array.from(full[id], v => (v ? 1 : -1))).sort((a, b) => b.px.length - a.px.length); for (const a of is.slice(1)) if (a.px.length < 0.2 * is[0].px.length) for (const i of a.px) full[id][i] = 0; depth[id] = depthOf(P, full[id]); }
  // ── where head and hind body turn: deep inside both
  const given = id => { const g = joints && joints[JOINT_OF[id]]; return g && Number.isFinite(+g.x) && Number.isFinite(+g.y) ? { x: +g.x, y: +g.y } : null; };
  const mid = { x: half((P.x0 + P.x1 + 1) / 2), y: half((P.y0 + P.y1 + 1) / 2) };
  if (has("body")) { const b = spanOf(P, px.body); J.body = given("body") || { x: half((b.x0 + b.x1 + 1) / 2), y: half((b.y0 + b.y1 + 1) / 2) }; } else J.body = given("body") || mid;
  for (const id of big) if (id !== "body") {
    parent[id] = "body";
    if (given(id)) { J[id] = given(id); continue; }
    if (!has("body")) { J[id] = nearestTo(P, px[id], J.body); continue; }
    let best = -1, bv = -Infinity;
    for (let i = 0; i < n; i++) if (full[id][i] && full.body[i]) { const v = Math.min(depth[id][i], depth.body[i]); if (v > bv) { bv = v; best = i; } }
    J[id] = best >= 0 ? point(P, best) : closest(P, listed(full[id]), listed(full.body)).a;
  }
  // ── limbs and what else hangs on the trunk
  const radius = {}, axis = {}, roots = [];
  for (const id in px) {
    if (big.includes(id)) continue;
    const to = parentIn(id, has), d = depthOf(P, mask[id]);
    depth[id] = d; radius[id] = Math.max(0.5, middle(px[id].map(i => d[i]).sort((a, b) => b - a).slice(0, Math.max(1, px[id].length >> 2))) - 0.5);
    // (a lower half far away from the upper one is another leg)
    if (to === "body" || (LEG_OF.has(id) && big.length && closest(P, px[id], px[to]).d > 0.2 * H + 2 * radius[id])) roots.push(id); else parent[id] = to;
  }
  // joints between the pieces of a limb first: in the middle of it, near where it is seen
  for (const id in px) if (parent[id] && !J[id]) {
    const to = parent[id], g = given(id);
    if (g) { J[id] = g; continue; }
    const hint = hints[JOINT_OF[id]], list = big.includes(to) ? listed(full[to]) : px[to], both = big.includes(to) ? full[to] : mask[to], c = closest(P, px[id], list), q = hint && dist(hint, c.a) < 0.15 * H + 3 ? hint : c.a;
    // (a pixel where both are near, as deep inside the two together as possible)
    const m = mask[id].map((v, i) => v | both[i]), dm = depthOf(P, m), R = Math.max(2, 1.6 * radius[id] + 1);
    let best = c.a, bv = -Infinity;
    for (const i of [...px[id], ...(big.includes(to) ? [] : px[to])]) { const p = point(P, i), e = dist(p, q); if (e > R + dist(q, c.a)) continue; const v = Math.min(dm[i], radius[id] + 1) - 0.45 * e - 0.25 * dist(p, c.a); if (v > bv) { bv = v; best = p; } }
    J[id] = best;
  }
  const far = id => (NEXT[id] && has(NEXT[id]) && parent[NEXT[id]] === id ? J[NEXT[id]] : null), hangs = [];
  const root = id => {
    const q0 = given(id) || hints[JOINT_OF[id]] || null, on = before(id), r = radius[id], tip = far(id), bottom = farthestFrom(P, px[id], q0 || tip || J.body);
    let best = null;
    for (const t of big) {
      const list = listed(full[t]), c = closest(P, px[id], list), near = q0 && (dist(q0, c.a) < 0.25 * H + 3 || dist(q0, nearestTo(P, px[id], q0)) + dist(q0, nearestTo(P, list, q0)) < 2 * r + 4), from = near ? q0 : tip || LEG_OF.has(id) ? farthestFrom(P, px[id].filter(i => full[t][i]).length ? px[id].filter(i => full[t][i]) : [Math.floor(c.a.y) * w + Math.floor(c.a.x)], tip || bottom) : c.a, inFront = z[id] > z[t];
      // how it reaches this one: over it, beside it, or behind what is in front of both
      let cost = 99, at = null;
      if (c.d <= 1.5 || px[id].some(i => full[t][i])) {
        cost = t === "body" ? 0 : 1.5;
        let bv = -Infinity;
        if (inFront) { for (const i of px[id]) if (full[t][i]) { const p = point(P, i), v = Math.min(depth[id][i], r + 0.5) + 0.8 * Math.min(depth[t][i], r + 1) - 0.5 * dist(p, from) - (tip && dist(p, tip) < r + 1 ? 2 : 0); if (v > bv) { bv = v; at = p; } } cost += at ? 0 : 0.8; }
        if (!at) {
          // behind it, or only beside it: the root goes on into it
          const e = tip || bottom, l = dist(c.a, e) || 1;
          for (const i of list) { const p = point(P, i), k = dist(p, c.a); if (k > r + 4) continue; const ahead = ((p.x - c.a.x) * (c.a.x - e.x) + (p.y - c.a.y) * (c.a.y - e.y)) / l / (k || 1), v = Math.min(depth[t][i], r + 1) - 0.5 * Math.abs(k - Math.min(r + 1, 3)) + 0.6 * ahead; if (v > bv && (inFront ? k <= 1.5 : true)) { bv = v; at = p; } }
          if (!at) at = c.a;
        }
        cost += dist(at, from) / (0.1 * H + 2);
      } else {
        let k = 0, m = 0; for (let u = 1; u < c.d; u++) { const i = Math.floor(c.a.y + (c.b.y - c.a.y) * u / c.d) * w + Math.floor(c.a.x + (c.b.x - c.a.x) * u / c.d); m++; if (mask[id][i] || on(i)) k++; }
        if ((k >= 0.85 * m && c.d < 0.45 * H) || (/^leg/.test(id) && c.d < 0.25 * H) || (/^(arm|tail)/.test(id) && c.d < 0.4 * H)) { cost = 3 + c.d / (0.1 * H + 1) + (t === "body" ? 0 : 1); let bv = -Infinity; for (const i of list) { const p = point(P, i), e = dist(p, c.b); if (e > r + 2) continue; const v = Math.min(depth[t][i], r + 1) - 0.4 * e; if (v > bv && (z[id] < z[t] || lab[i] === 0 || on(i) || e < 1)) { bv = v; at = p; } } at ||= c.b; if (!(k >= 0.85 * m && c.d < 0.45 * H)) cost += 6; }
      }
      if (at && (!best || cost < best.cost)) best = { cost, t, at };
    }
    return best;
  };
  for (const id of roots) { const b = has("body") || big.length ? root(id) : null; if (b) { parent[id] = b.t; J[id] = given(id) || b.at; } else hangs.push(id); }
  // what reaches no part of the trunk goes along with what it touches
  for (const id of hangs) {
    const at = new Map(); for (const i of px[id]) for (const j of around(P, i, 1)) { const v = lab[j] && PARTS[lab[j] - 1].id; if (v && v !== id && !hangs.includes(v) && (LEG_OF.has(id) ? LEG_OF.has(v) : TRUNK.includes(v))) { let up = v; for (let k = 0; up && up !== id && k < 6; k++) up = parent[up]; if (up !== id) at.set(v, (at.get(v) || 0) + 1); } }
    const to = [...at].sort((a, b) => b[1] - a[1])[0]?.[0];
    parent[id] = to || "body"; J[id] = given(id) || (to ? closest(P, px[id], px[to]).a : nearestTo(P, px[id], J.body));
  }
  // ── what is hidden of the limbs
  for (const id in px) {
    if (big.includes(id)) continue;
    const on = before(id), a = J[id], e = far(id), r = radius[id];
    if (LEG_OF.has(id) || NEXT[id] || id === "sting") {
      const b = e || farthestFrom(P, px[id], a), m = mask[id], R = Math.max(0.5, Math.min(1.35 * r + 0.5, limbRadius(P, m, a, b, r)));
      axis[id] = { a, b }; capsule(P, add[id], a, b, R, on);
    } else capsule(P, add[id], a, a, /^claw|^finger/.test(id) ? 0.2 * Math.sqrt(px[id].length) + 1 : Math.min(3, 0.02 * H + 1), on);
    // the trunk goes on under the root: not more than the root itself covers
    const t = parent[id];
    if (big.includes(t) && z[id] > z[t] && !full[t][Math.floor(a.y) * w + Math.floor(a.x)]) { const b = nearestTo(P, listed(full[t]), a); if (dist(a, b) < 0.15 * H + 2) capsule(P, add[t], a, b, Math.max(1, Math.min(2, r)), before(t)); }
  }
  return { px, has, z, add, mask, parent, J, axis, big };
}

function rigFromLabels(frame, labels, joints) {
  const P = look(frame), { H } = P;
  if (P.x1 < 0) return { rig: null, report: { match: 0, warnings: ["站立图是空的"] } };
  const lab = spider.cleanLabels(frame, labels, joints), B = build(P, lab, joints || {}), { has, z, add, mask, axis, parent, J } = B, pics = {}, warnings = [];
  for (const id in B.px) {
    const q = axis[id], l = q ? dist(q.a, q.b) || 1 : 1, flow = q ? [(q.b.x - q.a.x) / l, (q.b.y - q.a.y) / l] : [1, 0], thin = q && B.px[id].length / l < 5;
    // (the hidden end of a thin leg has no outline of its own: it would be a black spot when the knee bends)
    // the colours for what was hidden: not from the pixels right beside what hid it, they are half of that
    const own = mask[id].slice(); let left = 0;
    if (TRUNK.includes(id)) { for (let i = 0; i < P.n; i++) if (own[i] && add[id].length && around(P, i, 1).some(j => lab[j] && lab[j] !== L[id] && z[PARTS[lab[j] - 1].id] > z[id])) own[i] = 0; else left += own[i]; keepJoined(P, mask[id], add[id]); }
    const want = add[id].map((v, i) => (v || (mask[id][i] && !own[i]) ? 1 : 0)), like = left > 0.4 * B.px[id].length ? fillColors(P, own, want, flow, 0.12, null) : null;
    pics[id] = pictureOf(P, mask[id], add[id], { like, flow, share: id === "head" || id === "body" ? 0.12 : 0.04, line: P.hasLines && !thin ? P.line : null });
  }
  if (!has("body")) { pics.body = null; warnings.push("没有给身体留像素：别的部件没有地方挂"); }
  const order = PARTS.filter(p => pics[p.id] || p.id === "body").map(p => p.id);
  const { parts } = assemble(P, { order, pics, joint: J, root: "body", parentOf: id => (id === "body" ? null : parent[id] || "body"), zOf: id => z[id] });
  const rig = { version: 1, view: "right", height: H, parts, weaponZ: 8.5, grip: null, body: "spider" }, unsure = checkCut(frame, lab, joints);
  for (const u of unsure) warnings.push(u.text);
  return { rig, report: { match: restMatch(P, rig), warnings, unsure } };
}

// ─── the four actions ──────────────────────────────────────────────────────────

const round3 = v => Math.round(v * 1000) / 1000 || 0, snap = (v, f) => Math.round(Math.round((v - f) * 1e6) / 1e6) + f, frac = v => v - Math.floor(v), dirOf = (x, y) => Math.atan2(y, x) / T.DEG, mean = l => l.reduce((a, b) => a + b, 0) / Math.max(1, l.length), middle = l => l.slice().sort((a, b) => a - b)[l.length >> 1];

/** what the actions know about a rig: its legs (hip, knee, foot as it stands, how long they are), what else there is, how big it is */
function bodyOf(rig) {
  const { order, byId, has } = T.chain(rig), root = byId.get("body");
  if (!root || !has("body")) return null;
  const B = { rig, order, byId, has, root }, rest = where(B, still()), map = T.placements(rig, {}).map, box = T.boxOf([...map.values()].filter(m => m.spr.w));
  if (!box) return null;
  Object.assign(B, { rest, map, ground: restInfo(rig).by, H: box.y1 - box.y0, W: box.x1 - box.x0, box });
  B.legs = LEGS.filter(l => has(l.lower)).map(l => {
    const lo = byId.get(l.lower), two = has(l.upper) && lo.parent === l.upper, K = rest.get(l.lower), pv = T.pivotOf(lo), end = limbTools.endOf(lo), v2 = { x: end.x - pv.x, y: end.y - pv.y }, foot = { x: K.x + v2.x, y: K.y + v2.y }, hip = two ? rest.get(l.upper) : K, v1 = { x: K.x - hip.x, y: K.y - hip.y };
    const L1 = Math.hypot(v1.x, v1.y), L2 = Math.hypot(v2.x, v2.y);
    // (sole: how far its lowest row is below the end of its line: a foot may be wider than the line)
    return { ...l, two, hip: { x: hip.x, y: hip.y }, knee: { x: K.x, y: K.y }, foot, v1, v2, L1, L2, long: L1 + L2, sole: map.get(l.lower).spr.w ? map.get(l.lower).y + map.get(l.lower).spr.h - 1 - foot.y : 0, fx: frac(pv.x), fy: frac(pv.y) };
  });
  // a bit of a leg that looks out behind another one, or one that doesn't reach down, doesn't walk by itself: it goes along with the body
  const inked = id => { const p = byId.get(id); let n = 0; if (p) for (let i = 3; i < p.rgba.length; i += 4) if (p.rgba[i] >= 128) n++; return n; };
  for (const l of B.legs) { l.ink = inked(l.lower) + (l.two ? inked(l.upper) : 0); l.least = l.two ? 2 * Math.min(inked(l.upper), inked(l.lower)) : 0; }
  B.every = B.legs; B.legs = B.legs.filter(l => l.ink >= 0.15 * Math.max(...B.every.map(q => q.ink)) && l.v2.y > 0 && l.foot.y + l.sole > B.ground - 0.4 * B.H);
  // neighbours take turns. Near and far ones of one number go opposite ways too
  const order2 = B.legs.slice().sort((a, b) => b.hip.x + 0.3 * b.foot.x - a.hip.x - 0.3 * a.foot.x);
  const near = B.legs.filter(l => l.side === "front"), far = B.legs.filter(l => l.side === "back"), mid = rest.get("body").x, frontal = near.length && far.length && near.every(l => l.foot.x > mid) && far.every(l => l.foot.x < mid);   // (seen from the front)
  B.frontal = Boolean(frontal);
  if (frontal) order2.forEach((l, i) => { l.group = i % 2; }); else for (const [k, list] of [[0, near], [1, far]]) list.sort((a, b) => b.foot.x - a.foot.x).forEach((l, i) => { l.group = (i + k) % 2; });
  B.long = B.legs.length ? middle(B.legs.map(l => l.long)) : 0.5 * B.H;
  // legs that weigh as much as the body, very thick or very long ones: they don't fold up neatly over a body on its back
  const trunk = TRUNK.reduce((a, id) => a + inked(id), 0), wide = B.legs.length ? middle(B.legs.map(l => l.ink / (l.long || 1))) : 0;
  B.heavy = B.every.reduce((a, l) => a + l.ink, 0) > 0.7 * trunk || wide > 0.15 * B.H || B.long > 1.25 * B.H;
  // what it lies on when it is dead: not a tiny head
  const size = id => { const m = map.get(id); return m ? m.spr.w * m.spr.h : 0; };
  B.lies = ["body", "abdomen", "head"].filter(id => size(id) && (id === "body" || size(id) > 0.15 * Math.max(size("body"), size("abdomen"))));
  const low = id => { const m = map.get(id); return m && m.spr.w ? m.y + m.spr.h - 1 : -Infinity; };
  const belly = Math.max(low("body"), low("abdomen"), low("head")); B.room = belly > -Infinity ? B.ground - belly : 0;   // how far the body can sink
  B.free = B.ground - Math.max(-Infinity, ...[...map.values()].filter(m => m.spr.w && !LEG_OF.has(m.id)).map(m => m.y + m.spr.h - 1));   // … with everything on it
  return B;
}
const still = () => ({ x: 0, y: 0, rot: {} });

/** where every joint is in a pose, on whole pixels like placements() of rig.js, but without drawing anything: Map(part → { x, y, angle }) */
function where({ order, byId }, pose) {
  const out = new Map(), rot = pose.rot || {}, shift = pose.shift || {};
  for (const p of order) {
    const pv = T.pivotOf(p), s = shift[p.id] || {}, par = p.parent ? out.get(p.parent) : null, angle = (par ? par.angle : 0) + T.num(rot[p.id]);
    let x, y;
    if (!par) { const a = p.at ? T.atOf(p) : pv; x = a.x + T.num(pose.x) + T.num(s.x); y = a.y + T.num(pose.y) + T.num(s.y); }
    else { const q = T.pivotOf(byId.get(p.parent)), a = T.atOf(p), [vx, vy] = T.turn(a.x + T.num(s.x) - q.x, a.y + T.num(s.y) - q.y, par.angle); x = par.x + vx; y = par.y + vy; }
    out.set(p.id, { x: snap(x, frac(pv.x)), y: snap(y, frac(pv.y)), angle });
  }
  return out;
}
const moved = (pose, id, v) => { const { [id]: _, ...o } = pose.shift || {}; if (v && (v.x || v.y)) o[id] = { x: v.x || 0, y: v.y || 0 }; const { shift: __, ...q } = pose; return Object.keys(o).length ? { ...q, shift: o } : q; };
const turned = (pose, id, a) => { const { [id]: _, ...o } = pose.rot || {}, v = round3(T.wrapDeg(a)); return { ...pose, rot: v ? { ...o, [id]: v } : o }; };

/** a leg with its foot at F (world), standing there or not. The halves keep their length; `want`: where its knee should be, else it goes along with hip and foot */
function legTo(B, pose, l, F, { want = null, stands = false } = {}) {
  let out = legAt(B, pose, l, F, want);
  // (a foot turned flat is as high as it is wide: what would be under the ground goes up)
  for (let k = 0, f = F; stands && k < 2; k++) {
    const off = lowOfLeg(B, out, l) - (F.y + l.sole);
    if (!off || Math.abs(off) > 0.1 * B.H + 2) break;
    f = { x: f.x, y: f.y - off }; out = legAt(B, pose, l, f, want);
  }
  return out;
}
/** the lowest row of the lower half of a leg in a pose */
function lowOfLeg(B, pose, l) {
  const q = where(B, pose).get(l.lower), m = { id: l.lower, part: B.byId.get(l.lower), P: { x: q.x, y: q.y }, angle: q.angle, spr: B.map.get(l.lower).spr, y: 0 };
  m.y = B.map.get(l.lower).y + q.y - l.knee.y;
  limbTools.draw(B.rig, pose, new Map([[l.lower, m]]));
  return m.y + m.spr.h - 1;
}
function legAt(B, pose, l, F, want) {
  const at = where(B, pose), lo = B.byId.get(l.lower), up = l.two ? B.byId.get(l.upper) : null, trunk = at.get((up || lo).parent);
  if (!l.two) {
    // one piece: from where it is joined to the foot
    pose = moved(pose, l.lower, null);
    const J = where(B, pose).get(l.lower), K = want || J, a = dirOf(F.x - K.x, F.y - K.y) - dirOf(l.v2.x, l.v2.y), [ex, ey] = T.turn(l.v2.x, l.v2.y, a), [sx, sy] = T.turn(Math.round(F.x - J.x - ex), Math.round(F.y - J.y - ey), -trunk.angle);
    return moved(turned(pose, l.lower, a - trunk.angle), l.lower, { x: round3(sx), y: round3(sy) });
  }
  // the knee goes along with hip and foot, and the lower half keeps its length. The upper one may get a bit shorter or longer: seen from the side
  // a leg that swings round does that too, and nothing ever flips over
  const H = at.get(l.upper), { L1, L2 } = l, q = clamp(L1 / (L1 + L2 || 1), 0.25, 0.6), near = want || { x: l.knee.x + (1 - q) * (H.x - l.hip.x) + q * (F.x - l.foot.x), y: l.knee.y + (1 - q) * (H.y - l.hip.y) + q * (F.y - l.foot.y) }, far = dist(near, F) || 0.01;
  const K = { x: F.x + (near.x - F.x) / far * L2, y: F.y + (near.y - F.y) / far * L2 };
  // (a knee that is put somewhere doesn't leave its hip: what can't be reached isn't. A foot on the ground stays where it stands)
  const long = dist(K, H), most = 1.35 * L1 + 2 + 0.03 * B.H;
  if (B.loose && want && long > most) { const x = H.x + (K.x - H.x) * most / long, y = H.y + (K.y - H.y) * most / long, d = dist({ x, y }, F) || 0.01; F = { x: snap(x + (F.x - x) / d * L2, frac(F.x)), y: snap(y + (F.y - y) / d * L2, frac(F.y)) }; K.x = x; K.y = y; }
  // whole pixels: the knee beside the place where the foot comes out exactly right
  let best = null;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const k = { x: snap(K.x, l.fx) + i, y: snap(K.y, l.fy) + j }, a = round3(T.wrapDeg(dirOf(F.x - k.x, F.y - k.y) - dirOf(l.v2.x, l.v2.y))), [ex, ey] = T.turn(l.v2.x, l.v2.y, a), off = Math.abs(Math.round(k.x + ex - F.x)) + Math.abs(Math.round(k.y + ey - F.y)), v = dist(k, K) + 3 * off + 0.3 * Math.hypot(k.x + ex - F.x, k.y + ey - F.y);
    if (!best || v < best.v - 1e-9) best = { v, k, a };
  }
  pose = turned(pose, l.upper, dirOf(best.k.x - H.x, best.k.y - H.y) - dirOf(l.v1.x, l.v1.y) - trunk.angle); pose = moved(pose, l.lower, null);
  const w1 = trunk.angle + T.num(pose.rot[l.upper]);
  pose = turned(pose, l.lower, best.a - w1);
  const k = where(B, pose).get(l.lower);
  if (k.x !== best.k.x || k.y !== best.k.y) { const [sx, sy] = T.turn(best.k.x - k.x, best.k.y - k.y, -w1); pose = moved(pose, l.lower, { x: round3(sx), y: round3(sy) }); }
  return pose;
}

/** the lowest row of everything but the legs, and of the legs */
function lowest(B, pose) {
  let low = -Infinity;
  const rest = { ...B.rig, parts: B.rig.parts.filter(p => !LEG_OF.has(p.id)) };
  for (const m of T.placements(rest, pose).list) low = Math.max(low, m.y + m.spr.h - 1);
  return { body: low, legs: Math.max(-Infinity, ...legRows(B, pose)) };
}
function legRows(B, pose, one = null) {
  const at = where(B, pose), map = new Map();
  for (const p of B.order) if (one ? p.id === one.lower || p.id === one.upper : LEG_OF.has(p.id)) { const q = at.get(p.id), r = B.map.get(p.id), z = B.rest.get(p.id); map.set(p.id, { id: p.id, part: p, P: { x: q.x, y: q.y }, angle: q.angle, spr: r.spr, x: r.x + q.x - z.x, y: r.y + q.y - z.y }); }
  limbTools.draw(B.rig, pose, map);
  return [...map.values()].filter(m => m.spr.w).map(m => m.y + m.spr.h - 1);
}
/** a leg with everything of it above the ground: pulled up, or laid along the ground when it would stick up in the air that way */
function pulledUp(B, pose, l) {
  const under = q => Math.max(...legRows(B, q, l)) - B.ground;
  if (!(under(pose) > 0)) return pose;
  const first = where(B, pose), H = first.get(l.two ? l.upper : l.lower), was = first.get(l.lower), tip = q => { const k = where(B, q).get(l.lower), [x, y] = T.turn(l.v2.x, l.v2.y, k.angle); return { k, f: { x: k.x + x, y: k.y + y } }; };
  let up = pose;
  for (let k = 0; k < 3; k++) { const off = under(up); if (!(off > 0)) break; const q = tip(up); up = legAt(B, up, l, { x: snap(q.f.x, frac(l.foot.x)), y: snap(q.f.y, frac(l.foot.y)) - off }, { x: q.k.x, y: q.k.y - off }); }
  if (!l.two || !B.dead) return up;
  // how bad: below the ground, higher above its hip than it was
  const high = q => { const t = tip(q); return Math.max(0, H.y - Math.min(t.k.y, t.f.y)); }, bad = q => 50 * Math.max(0, under(q)) + high(q), most = high(pose) + 0.08 * B.H + 1;
  let best = up, bv = bad(up);
  if (bv <= most) return up;
  const f0 = tip(pose).f, one = Math.sign(was.x - H.x) || 1, two = Math.sign(f0.x - was.x) || one;
  for (const lift of [0.02, 0.1, 0.2]) for (const [a, b] of [[one, two], [one, -two], [-one, two]]) {
    const dy = clamp(B.ground - lift * B.H - 2 - H.y, -0.95 * l.L1, 0.95 * l.L1), K = { x: H.x + a * Math.sqrt(l.L1 ** 2 - dy ** 2), y: H.y + dy }, fy = clamp(B.ground - l.sole - 1 - K.y, -0.95 * l.L2, 0.95 * l.L2), q = legAt(B, pose, l, { x: snap(K.x + b * Math.sqrt(l.L2 ** 2 - fy ** 2), frac(l.foot.x)), y: snap(K.y + fy, frac(l.foot.y)) }, K), v = bad(q) + (b !== two ? 0.03 : 0) * B.H + (a !== one ? 0.3 : 0) * B.H;
    if (v < bv) { bv = v; best = q; }
  }
  return best;
}
/** the same animal with only some of its parts (and what they hang on, without pixels) */
const only = (B, ids) => ({ ...B, order: [], rig: { ...B.rig, parts: B.rig.parts.filter(p => ids.includes(p.id) || p.id === "body") } });
/** nothing below the ground; a pose that isn't in the air stands or lies on it */
function settled(B, pose, air = false) {
  let l = lowest(B, pose);
  // (a leg that would go into the ground does not lift the whole animal: it is pulled up)
  if (l.legs > Math.max(B.ground, l.body)) { for (const q of B.every) pose = pulledUp(B, pose, q); l = lowest(B, pose); }
  const low = Math.max(l.body, l.legs);
  return low > B.ground || (!air && low < B.ground && low > -Infinity) ? { ...pose, y: pose.y + B.ground - low } : pose;
}

/**
 * One frame. x, y: the whole body in pixels, pitch: turned (− = its front up); rot, shift, size: parts; foot(leg) → { dx, up } from where it stands,
 * or { x, y } in the picture, with { kx, ky }: where the knee is; null = the foot stays where it is. air: nothing has to touch the ground
 */
function frameOf(B, { x = 0, y = 0, pitch = 0, rot = {}, shift = {}, size = null, foot = () => null, air = false }) {
  let pose = { x: Math.round(x), y: Math.round(y), rot: {} };
  if (pitch) pose.rot.body = round3(pitch);
  for (const [id, v] of Object.entries(rot)) if (v && B.has(id)) pose.rot[id] = round3(v);
  const sh = T.shifts(Object.fromEntries(Object.entries(shift).filter(([id]) => B.has(id)).map(([id, v]) => [id, { x: Math.round(v.x || 0), y: Math.round(v.y || 0) }])));
  if (sh) pose.shift = sh;
  if (size) { const s = Object.fromEntries(Object.entries(size).filter(([id, v]) => B.has(id) && Object.values(v).some(Boolean))); if (Object.keys(s).length) pose.size = s; }
  if (B.tail) pose = overGround(B, pose, B.tail);
  const quiet = !pose.x && !pose.y && !pitch;
  for (const l of B.legs) {
    const f = foot(l);
    if (!f && quiet) continue;
    const F = f && "x" in f ? { x: snap(f.x, frac(l.foot.x)), y: snap(f.y, frac(l.foot.y)) } : { x: l.foot.x + Math.round((f && f.dx) || 0), y: l.foot.y - Math.round((f && f.up) || 0) };
    if (quiet && F.x === l.foot.x && F.y === l.foot.y) continue;
    pose = legTo(B, pose, l, F, { want: f && "kx" in f ? { x: f.kx, y: f.ky } : null, stands: !f || (f.stands ?? !(f.up || "x" in f)) });
  }
  return quiet && !Object.keys(pose.rot).length && !pose.shift && !pose.size ? pose : settled(B, pose, air);
}

// ── attacks ──

const STRIKE = [0, -0.35, -0.8, -1, 0.35, 0.9, 1, 1, 0.65, 0.25, 0];   // back to gather itself, forward, the hit at frame 7 and 8, back to where it was

/** a foot that follows the body forward and back: it stands, then goes over in one lifted step */
function stepping(B, i, reach) {
  const f = [0, 0, 0, 0, 0, 0.5, 1, 1, 1, 0.5, 0][i], up = [0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0][i];
  return l => ({ dx: f * reach, up: up * l.lift });
}

/** spiders, beetles, ants: rears up with its front legs in the air, throws itself forward and down on them */
function pounce(B) {
  B = { ...B, loose: true };
  const reach = Math.round(0.14 * B.W), back = Math.round(0.04 * B.W), tilt = [0, 3, -9, -19, -15, 2, 7, 6, 2, 0, 0], high = [0, 0.1, 0.65, 1, 0.9, 0.35, 0, 0, 0, 0, 0], step = i => stepping(B, i, reach);
  // the front legs: the foremost one or two of each side, if enough of them is seen: a piece that looks out behind another leg would fly about alone
  const much = 0.4 * Math.max(0, ...B.legs.map(l => l.least)), whole = l => l.two && l.least >= much && l.L1 > 0.2 * l.long;
  const front = ["front", "back"].flatMap(s => { const l = B.legs.filter(q => B.frontal || q.side === s).sort((a, b) => b.foot.x - a.foot.x); return B.frontal ? (s === "front" ? [l[0], l[1]] : []) : l.slice(0, l.length > 3 ? 2 : 1); }).filter(l => l && whole(l));
  return STRIKE.map((v, i) => {
    const x = v < 0 ? v * back : v * reach * 1.15, pitch = B.calm * tilt[i], y = [0, 0.5, -0.4, -0.7, -0.8, 0.2, 0.9, 0.9, 0.5, 0.2, 0][i] * Math.min(B.room, 0.1 * B.H), base = { x: Math.round(x), y: Math.round(lifted(B, x, y, pitch)), rot: pitch ? { body: round3(pitch) } : {} };
    return frameOf(B, {
      x: base.x, y: base.y, pitch, rot: { jaws: [0, -6, -14, -22, -22, -10, 8, 8, 4, 0, 0][i], feelers: [0, 4, 10, 16, 4, -12, -14, -8, -4, 0, 0][i], abdomen: -0.5 * pitch, head: -0.35 * pitch },
      foot: l => {
        if (!front.includes(l)) return step(i)(l);
        // up in the air before the hit, then down on the ground ahead
        const out = [0, 0, 0.1, 0.16, 0.5, 0.95, 1.1, 1.1, 0.9, 0.4, 0][i] * reach * 1.4, up = high[i], down = { x: l.foot.x + out, y: l.foot.y };
        if (!up) return { dx: out, up: i === 9 ? l.lift : 0 };
        const h = carried(B, base, l.hip), a = -64 + 16 * (l.n - 1) + (l.side === "back" ? -8 : 0) + (i === 4 ? 14 : i === 5 ? 24 : 0), [kx, ky] = T.turn(l.L1, 0, a - 16), [fx, fy] = T.turn(l.L2, 0, a + (i < 5 ? 38 : 16)), q = 1 - (1 - up) ** 2, knee = { x: l.knee.x + base.x, y: l.knee.y + base.y }, m = (u, w) => u + (w - u) * q;
        return { x: m(down.x, h.x + kx + fx), y: m(down.y, h.y + ky + fy), kx: m(knee.x + 0.5 * out, h.x + kx), ky: m(knee.y, h.y + ky) };
      }
    });
  });
}
/** how high the body has to be so that nothing of it goes into the ground */
function lifted(B, x, y, pitch) {
  if (!pitch) return Math.min(y, Math.max(0, B.room));
  const pose = { x: 0, y: 0, rot: { body: round3(pitch), ...(B.has("abdomen") ? { abdomen: round3(-0.5 * pitch) } : {}) } }, low = Math.max(...B.lies.filter(id => id !== "head").map(id => lowOfPart(B, pose, id)));
  return low > -Infinity ? Math.min(y, B.ground - 1 - low) : y;
}
const rims = new WeakMap();
/** the lowest row of a part in a pose, from its corners: without drawing it. under: its lowest row for every two columns */
function lowOfPart(B, pose, id, under = null) {
  const p = B.byId.get(id), q = where(B, pose).get(id), pv = T.pivotOf(p);
  let h = rims.get(p.rgba);
  if (!h) { const pts = []; for (let y = 0; y < p.h; y++) { let a = -1, e = -1; for (let x = 0; x < p.w; x++) if (p.rgba[(y * p.w + x) * 4 + 3] >= 128) { if (a < 0) a = x; e = x; } if (a >= 0) pts.push([a + 0.5, y + 0.5], [e + 0.5, y + 0.5]); } h = pts; rims.set(p.rgba, h); }
  let low = -Infinity;
  for (const [x, y] of h) { const [X, Y] = T.turn(x - pv.x, y - pv.y, q.angle); low = Math.max(low, q.y + Y); if (under) { const k = Math.round((q.x + X) / 2); under.set(k, Math.max(under.get(k) ?? -Infinity, q.y + Y)); } }
  return Math.floor(low);
}

/** crabs: the claw back and open, the body after it, forward, shut */
function snap2(B) {
  const reach = Math.round(0.1 * B.W), back = Math.round(0.04 * B.W), s = B.claw, o = s === "front" ? "back" : "front", c = B.map.get(`claw_${s}`), arm = B.has(`arm_${s}`), tip = B.tips[s], rest = dirOf(tip.x - c.P.x, tip.y - c.P.y), aim = T.wrapDeg(-4 - rest), turn = clamp(aim, -95, 95), long = Math.hypot(tip.x - c.P.x, tip.y - c.P.y);
  const out = [0, -0.25, -0.5, -0.6, 0.3, 0.85, 1, 1, 0.6, 0.2, 0], a = [0, -0.1, -0.2, -0.22, 0.5, 1, 1, 1, 0.65, 0.2, 0], open = [0, 14, 26, 32, 32, 22, -2, -2, 6, 4, 0];
  return STRIKE.map((v, i) => frameOf(B, {
    x: v < 0 ? v * back : v * reach, y: [0, 0.3, 0.6, 0.7, 0.2, 0.2, 0.5, 0.5, 0.2, 0, 0][i] * Math.min(B.room, 0.06 * B.H),
    rot: { [`claw_${s}`]: (a[i] < 0 ? 0.6 : 1) * a[i] * turn, [`finger_${s}`]: B.opens[s] * open[i], [`finger_${o}`]: B.opens[o] * [0, 4, 10, 14, 14, 8, 0, 0, 0, 0, 0][i], feelers: [0, 3, 6, 8, -4, -8, -6, -4, 0, 0, 0][i] },
    shift: { [`claw_${s}`]: { x: out[i] * (arm ? 0.5 * long : 0.2 * long), y: (out[i] < 0 ? 0.25 : 0.3) * out[i] * long * (rest < -30 ? 1 : 0) }, [`claw_${o}`]: { x: -Math.max(0, v) * 0.03 * B.W, y: 0 } },
    foot: stepping(B, i, Math.round(0.7 * reach))
  }));
}

/** scorpions: the tail draws back, then comes down over the head */
function sting(B) {
  const reach = Math.round(0.13 * B.W), back = Math.round(0.03 * B.W), ids = ["tail1", "tail2", "tail3", "sting"].filter(id => B.has(id)), far = tailTo(B, ids), draw = { tail1: -14, tail2: -8, tail3: 10, sting: 12 };
  const a = [0, -0.4, -0.9, -1, 0.45, 1, 1, 0.96, 0.6, 0.25, 0];
  return STRIKE.map((v, i) => frameOf(B, {
    x: v < 0 ? v * back : v * reach, y: [0, 0.4, 0.8, 0.8, 0, -0.2, 0.3, 0.3, 0.2, 0, 0][i] * Math.min(B.room, 0.08 * B.H),
    rot: { ...Object.fromEntries(ids.map(id => [id, a[i] < 0 ? -a[i] * draw[id] : a[i] * far[id]])), finger_front: B.opens.front * [0, 6, 14, 18, 14, 4, 0, 0, 0, 0, 0][i], finger_back: B.opens.back * [0, 6, 14, 18, 14, 4, 0, 0, 0, 0, 0][i], feelers: [0, 3, 6, 8, -4, -8, -6, -4, 0, 0, 0][i] },
    shift: { claw_front: { x: 0.04 * B.W * Math.min(0, v) }, claw_back: { x: 0.04 * B.W * Math.min(0, v) } }, foot: stepping(B, i, Math.round(0.7 * reach))
  }));
}
/** the angles that bring the end of the tail to a place in front of the head */
function tailTo(B, ids) {
  const last = B.byId.get(ids.at(-1)), pv = T.pivotOf(last), end = limbTools.endOf(last), rot = Object.fromEntries(ids.map(id => [id, 0])), head = B.map.get("head") || B.map.get("body"), aim = { x: head.x + head.spr.w + 0.12 * B.W, y: head.y }, root = B.rest.get(ids[0]), long = ids.reduce((s, id, i) => s + (ids[i + 1] ? dist(B.rest.get(id), B.rest.get(ids[i + 1])) : Math.hypot(end.x - pv.x, end.y - pv.y)), 0), far = Math.min(dist(aim, root), 0.84 * long), up = Math.min(0, dirOf(aim.x - root.x, aim.y - root.y)) - (far < dist(aim, root) ? 10 : 0), goal = { x: root.x + far * Math.cos(up * T.DEG), y: root.y + far * Math.sin(up * T.DEG) }, tip = () => { const at = where(B, { x: 0, y: 0, rot }), q = at.get(last.id), [x, y] = T.turn(end.x - pv.x, end.y - pv.y, q.angle); return { at, x: q.x + x, y: q.y + y }; };
  // joint by joint from the tip, each a little (cyclic coordinate descent), the root the most
  for (let k = 0; k < 40; k++) for (let i = ids.length - 1; i >= 0; i--) {
    const t = tip(), q = t.at.get(ids[i]), a = T.wrapDeg(dirOf(goal.x - q.x, goal.y - q.y) - dirOf(t.x - q.x, t.y - q.y));
    rot[ids[i]] = clamp(rot[ids[i]] + clamp(a, -6, 6) * (i ? 0.45 : 0.8), i ? -60 : -20, i ? 40 : 80);
  }
  return rot;
}

// ── deaths ──

/** a leg folded up: seen from the body (as it stands) the knee out and down, the foot back in under the belly. c = how far, 0 … 1 → { knee, foot } as it stands */
function folded(B, l, c) {
  const o = clamp((l.foot.x - l.hip.x) / (0.6 * l.long || 1), -1, 1) || 0.2, side = Math.sign(o), a = Math.min(l.L1, 0.42 * l.long), K = { x: l.hip.x + 0.75 * a * o, y: l.hip.y + Math.sqrt(1 - (0.75 * o) ** 2) * a }, back = Math.min(0.35 * a, 0.9 * l.L2), F = { x: K.x - side * Math.sqrt(l.L2 ** 2 - back ** 2), y: K.y - back }, m = (u, v) => ({ x: u.x + (v.x - u.x) * c, y: u.y + (v.y - u.y) * c });
  return { knee: m(l.knee, K), foot: m(l.foot, F) };
}
/** a point of the standing picture, carried along by the body in a pose */
function carried(B, pose, p) { const a = B.rest.get("body"), b = where(B, pose).get("body"), [x, y] = T.turn(p.x - a.x, p.y - a.y, b.angle); return { x: b.x + x, y: b.y + y }; }

const BACK_FRAMES = 11;
/** struck, thrown over backwards, on its back, the legs fold up, one last twitch */
function onItsBack(B) {
  B = { ...B, loose: true, dead: true };
  // a head with a long horn doesn't carry the body: it is turned away
  if (B.lies.includes("head") && B.lies.length > 1) { const o = { ...B, lies: B.lies.filter(id => id !== "head") }, q = { x: 0, y: 0, rot: { body: flat(o, -180).pitch - 180 } }; if (lowOfPart(B, q, "head") - Math.max(...o.lies.map(id => lowOfPart(B, q, id))) > 0.12 * B.H) B = o; }
  const turn = [-6, -20, -58, -108, -152, -184, -176, -180, -180, -180, -180], curl = [0, 0.35, 0.8, 0.95, 0.95, 0.7, 0.8, 0.95, 1, 0.9, 1], x = [-0.02, -0.05, -0.1, -0.15, -0.19, -0.21, -0.22, -0.22, -0.22, -0.22, -0.22], up = [0.04, 0.1, 0.12, 0.1, 0.04, 0, 0.03, 0, 0, 0, 0], lie = flat(B, -180);
  return turn.map((a, i) => {
    const t = clamp((-a - 60) / 120, 0, 1), rot = { feelers: 8 * Math.sin(i), jaws: 0 }, pitch = a + lie.pitch * t, shift = Object.fromEntries(Object.entries(lie.shift).map(([id, v]) => [id, { x: v.x * (i > 4 ? 1 : 0), y: v.y * (i > 4 ? 1 : 0) }]));
    let pose = frameOf({ ...B, legs: [] }, { x: x[i] * B.W, pitch, rot, shift, air: true });
    if (i === 0) return frameOf(B, { x: x[i] * B.W, y: -up[i] * B.H, pitch, foot: () => null });
    // the body lies on the ground (or is in the air above it); horns and feelers give way
    const low = lowest(only(B, B.lies), pose).body;
    pose = { ...pose, y: pose.y + (low > -Infinity ? B.ground - low : 0) - Math.round(up[i] * B.H) };
    pose = overGround(B, pose, ["head", "jaws", "feelers"].filter(id => B.has(id) && !B.lies.includes(id)));
    for (const l of B.legs) { const c = clamp(curl[i] + (l.n % 2 ? 0.04 : -0.04) * (i < 10 ? 1 : 0), 0, 1), f = folded(B, l, c), F = carried(B, pose, f.foot), K = carried(B, pose, f.knee); pose = legTo(B, pose, l, F, { want: K }); }
    return settled(B, pose, up[i] > 0);
  });
}
/** body, hind body and head lying at an angle: turned a little so that they lie on the ground with as much as possible, and moved down if they still don't touch it → { pitch, shift } */
function flat(B, angle, most = 24) {
  const ids = B.lies;
  if (!ids.length) return { pitch: 0, shift: {} };
  let best = null;
  for (let p = -most; p <= most; p += 3) {
    const pose = { x: 0, y: 0, rot: { body: angle + p } }, under = new Map(), low = ids.map(id => lowOfPart(B, pose, id, under)), m = Math.max(...low), gaps = [...under.values()].map(y => m - y), v = mean(gaps) + 0.8 * mean(low.map(y => m - y)) + 0.02 * Math.abs(p) * B.H / 48;   // (all of them touch it, if they can)
    if (!best || v < best.v) best = { v, p, low, m };
  }
  const shift = {};
  ids.forEach((id, k) => { const gap = best.m - best.low[k]; if (gap && id !== "body") { const [x, y] = T.turn(0, Math.min(gap, 0.06 * B.H), -(angle + best.p)); shift[id] = { x, y }; } });
  return { pitch: best.p, shift };
}

/** struck, the legs give way to both sides, the body falls on its belly, then everything draws in */
function onItsBelly(B) {
  B = { ...B, loose: true, dead: true };
  const drop = [-0.15, -0.25, 0.2, 0.7, 1, 0.9, 1, 1, 1, 1], x = [-0.02, -0.05, -0.06, -0.07, -0.07, -0.07, -0.07, -0.07, -0.07, -0.07], out = [0, 0, 0.3, 0.8, 1, 1, 1, 1, 1, 1], fold = [0, 0, 0.1, 0.3, 0.5, 0.62, 0.72, 0.82, 0.9, 0.86], tilt = [-5, -9, -5, 0, 4, 2, 0, 0, 0, 0], lie = flat(B, 0, 9), room = B.lies.length ? B.ground - Math.max(...B.lies.map(id => lowOfPart(B, { x: 0, y: 0, rot: { body: lie.pitch } }, id))) : 0;
  const ids = ["tail1", "tail2", "tail3", "sting"].filter(id => B.has(id)), fall = [0, 0.05, 0.1, 0.3, 0.6, 0.9, 1, 0.94, 1, 1], laid = tailLaid(B, { x: Math.round(x.at(-1) * B.W), y: Math.round(room), rot: lie.pitch ? { body: round3(lie.pitch) } : {} }, ids);
  return drop.map((d, i) => {
    const t = clamp(d, 0, 1), pitch = tilt[i] * B.calm + lie.pitch * t, y = d < 0 ? d * 0.12 * B.H : d * room;
    let pose = frameOf({ ...B, tail: ["head", "jaws", "feelers"].filter(id => B.has(id) && !B.lies.includes(id)).concat(ids) }, {
      x: x[i] * B.W, y, pitch, rot: { ...Object.fromEntries(ids.map(id => [id, laid[id] * Math.min(1, fall[i])])), feelers: 38 * t * B.droop, finger_front: B.opens.front * [10, 16, 12, 8, 4, 8, 4, 0, 0, 0][i], finger_back: B.opens.back * [10, 16, 12, 8, 4, 8, 4, 0, 0, 0][i] },
      shift: Object.fromEntries(Object.entries(lie.shift).map(([id, v]) => [id, { x: v.x * t, y: v.y * t }])),
      foot: l => {
        // the knees sink out to the side while the feet slide apart, then the feet come in a little
        const o = Math.abs(l.foot.x - l.hip.x) > 0.1 * l.long ? Math.sign(l.foot.x - l.hip.x) : l.n % 2 ? 1 : -1, c = fold[i], gx = x[i] * B.W, dx = o * out[i] * 0.16 * l.long + gx * Math.min(1, 0.6 + c), high = Math.min(0.35 * l.L1 + 1, 0.6 * l.L2), in2 = clamp((i - 5) / 3, 0, 1) * 0.22 * l.long, fx = l.foot.x + dx - o * in2;
        if (!i) return { dx, up: 0 };
        const m = (u, v) => u + (v - u) * c, ky = m(l.knee.y + y, l.foot.y - high), side = Math.sqrt(Math.max(0, l.L2 ** 2 - (l.foot.y - ky) ** 2)), was = Math.sign(l.knee.x - l.foot.x) || -o;
        return { x: fx, y: l.foot.y, kx: m(l.knee.x + gx, fx + was * side), ky, stands: true };
      }
    });
    for (const s of ["front", "back"]) pose = clawDown(B, pose, s, fall[i]);
    return settled(B, pose);
  });
}
/** the angles at which the tail lies on the ground behind the body (lying as in `pose`): piece by piece from its root, each down to the ground and then along it */
function tailLaid(B, pose, ids) {
  const rot = {};
  ids.forEach((id, i) => {
    const p = B.byId.get(id), q = B.rest.get(id), next = ids[i + 1], e = limbTools.endOf(p), v = T.pivotOf(p), end = next ? { x: B.rest.get(next).x - q.x, y: B.rest.get(next).y - q.y } : { x: e.x - v.x, y: e.y - v.y }, at = where(B, pose).get(id), base = at.angle - T.num(pose.rot[id]), straight = 180 - dirOf(end.x, end.y);
    let best = null;
    // (backwards and down, never over its own back)
    for (let a = straight - 75; a <= straight + 60; a += 3) {
      let own = T.wrapDeg(a - base); if (own > 60) own -= 360;
      if (own < -115) continue;
      const t = turned(pose, id, own), low = lowOfPart(B, t, id), [, dy] = T.turn(end.x, end.y, a), up = B.ground - at.y - dy, c = (low >= B.ground ? 20 * (low - B.ground + 1) : 1.2 * (B.ground - 1 - low)) + 0.5 * Math.abs(up) + 0.03 * Math.abs(a - straight);
      if (!best || c < best.c) best = { c, t, own };
    }
    rot[id] = best ? best.own : -60;
    pose = best ? best.t : turned(pose, id, -60);
  });
  return rot;
}
/** parts that would go into the ground are turned away from it, the ones on them go along; what isn't enough, they are pushed up */
function overGround(B, pose, ids) {
  for (const id of ids) {
    const under = q => Math.max(0, lowOfPart(B, q, id) - B.ground + 1);
    if (!under(pose)) continue;
    let best = null;
    for (let k = 1; k <= 36; k++) for (const s of [1, -1]) { const q = turned(pose, id, T.num(pose.rot[id]) + 5 * k * s), u = under(q), c = u + 0.15 * k; if (!best || c < best.c) best = { c, u, q }; }
    pose = best.q;
    if (best.u) { const par = where(B, pose).get(B.byId.get(id).parent), [x, y] = T.turn(0, -best.u, -par.angle), had = (pose.shift && pose.shift[id]) || { x: 0, y: 0 }; pose = moved(pose, id, { x: round3(had.x + x), y: round3(had.y + y) }); }
  }
  return pose;
}
/** a claw sinks until it lies on the ground */
function clawDown(B, pose, s, t) {
  const id = `claw_${s}`;
  if (!B.has(id) || !t) return pose;
  // its length along the ground, the way that is nearer
  const tip = B.tips[s], c0 = B.map.get(id), a0 = tip ? dirOf(tip.x - c0.P.x, tip.y - c0.P.y) : 0, flat = tip ? T.wrapDeg((Math.abs(a0) > 100 ? 180 : 0) - a0) : 0;
  pose = turned(pose, id, T.num(pose.rot[id]) + 0.85 * flat * Math.min(1, t));
  const parts = { ...B.rig, parts: B.rig.parts.filter(p => !LEG_OF.has(p.id)) }, m = T.placements(parts, pose).map, c = m.get(id), f = m.get(`finger_${s}`), low = Math.max(c.y + c.spr.h - 1, f && f.spr.w ? f.y + f.spr.h - 1 : -Infinity), par = where(B, pose).get(B.byId.get(id).parent), had = (pose.shift && pose.shift[id]) || { x: 0, y: 0 }, down = d => { const [x, y] = T.turn(0, d, -par.angle); return moved(pose, id, { x: round3(had.x + x), y: round3(had.y + y) }); };
  // (as far as the arm, which goes along, stays above the ground)
  let d = Math.round(Math.min(1, t) * (B.ground - low)), out = down(d);
  for (let k = 0; k < 4 && B.has(`arm_${s}`); k++) { const a = T.placements(parts, out).map.get(`arm_${s}`), off = a && a.spr.w ? a.y + a.spr.h - 1 - B.ground : 0; if (off <= 0) break; d -= Math.max(1, off); out = down(d); }
  return out;
}

const at8 = (list, i) => list[((i % list.length) + list.length) % list.length];
const TEMPLATES = {
  walk(B) {
    const { px } = B, d = B.step;
    // one leg over the cycle: five frames on the ground, going back by d each, three in the air
    const X = [2, 1, 0, -1, -2, -1.2, 0.5, 1.8], UP = [0, 0, 0, 0, 0, 0.75, 1, 0.6], bob = [1, 1, 0, 0], b = Math.max(1, px(1)), high = B.free < b ? 1 : 0;   // (a belly on the ground can only go up)
    const frames = Array.from({ length: 8 }, (_, i) => {
      const y = b * (at8(bob, i) - high), was = b * (at8(bob, i - 1) - high), lag = was - y, s = Math.sin(Math.PI * i / 4), late = Math.sin(Math.PI * (i - 1.5) / 4);
      return frameOf(B, {
        y, rot: { feelers: 5 * late, tail2: 2.5 * late, tail3: 3 * late, sting: 3 * s },
        shift: { abdomen: { y: lag }, jaws: { y: 0 }, claw_front: { x: Math.round(0.6 * s * b), y: lag }, claw_back: { x: -Math.round(0.6 * s * b), y: lag } },
        foot: l => { const k = (i + 4 * l.group) % 8; return { dx: l.home + X[k] * d, up: UP[k] * l.lift - l.down, stands: !UP[k] }; }
      });
    });
    return { fps: 12, loop: true, frames };
  },
  idle(B) {
    const { px } = B, b = Math.max(1, px(1)), down = [0, 0, 1, 1, 1, 0, 0, 0], belly = [0, 1, 1, 1, 0, 0, 0, 0], open = [0, 0, 0, 1, 1, 0.5, 0, 0], wave = [0, 0.5, 1, 1, 0.4, -0.3, -0.5, -0.2];
    const frames = down.map((v, i) => frameOf(B, {
      y: (B.free < b ? -b : b) * v, rot: { feelers: -5 * wave[i], finger_front: B.opens.front * 14 * open[i], finger_back: B.opens.back * 14 * at8(open, i - 1), tail2: 2 * wave[i], tail3: 3 * wave[i], sting: 4 * wave[i], jaws: 5 * open[i] },
      shift: { claw_front: { y: -b * belly[i] }, claw_back: { y: -b * at8(belly, i - 1) } },
      size: B.order.some(p => p.parent === "abdomen") ? null :   // (what hangs on it would come off)
        { abdomen: { h: 2 * Math.round(B.H / 60) * belly[i] } }
    }));
    return { fps: 6, loop: true, frames };
  },
  swing(B) { return { fps: 13, loop: false, frames: B.strikes === "sting" ? sting(B) : B.strikes === "claw" ? snap2(B) : pounce(B) }; },
  death(B) { return { fps: 10, loop: false, frames: (B.strikes === "pounce" && !B.frontal && !B.heavy) ? onItsBack(B) : onItsBelly(B) }; }
};
function animationFor(rig, id) {
  if (!Object.hasOwn(TEMPLATES, id)) return null;
  const B = bodyOf(rig);
  if (!B) return { id, fps: 8, loop: id === "walk" || id === "idle", frames: Array.from({ length: 4 }, still) };
  B.px = T.pxOf(rig);
  // a step: how far the ground moves in a frame, and for every leg where the middle of its step is, so that it reaches both ends
  B.step = clamp(Math.round(0.065 * B.long), 1, Math.max(1, Math.round(0.05 * B.W)));
  for (const l of B.legs) {
    const dy = l.foot.y - l.hip.y - 1, R = Math.sqrt(Math.max(0, (0.98 * l.long) ** 2 - dy * dy)), x = l.foot.x - l.hip.x, far = 2 * B.step;
    l.home = Math.round(R > far ? clamp(x, far - R, R - far) - x : -x * 0.5); l.lift = Math.max(1, Math.min(Math.round(0.1 * l.long), Math.round(0.45 * Math.max(2, l.foot.y - l.knee.y))));
  }
  // the feet are drawn at different heights; one of each group has to reach the ground while the others are in the air
  for (const g of [0, 1]) { const q = B.legs.filter(l => l.group === g), gap = l => B.ground - l.foot.y - l.sole, l = q.sort((a, b) => gap(a) - gap(b))[0]; for (const o of q) o.down = o === l && gap(l) < 0.15 * B.H + 2 ? Math.max(0, gap(l)) : 0; }
  // two stalks far from each other can't both fall over when they are turned together
  const st0 = B.map.get("feelers"); B.droop = st0 && st0.spr.w ? clamp(1.3 * st0.spr.h / st0.spr.w - 0.3, 0, 1) : 0;
  // which way a pincer opens
  B.opens = Object.fromEntries(["front", "back"].map(s => { const f = B.map.get(`finger_${s}`), c = B.map.get(`claw_${s}`); if (!f || !c || !f.spr.w || !c.spr.w) return [s, 0]; const a = { x: f.x + f.spr.w / 2 - f.P.x, y: f.y + f.spr.h / 2 - f.P.y }, b = { x: c.x + c.spr.w / 2 - f.P.x, y: c.y + c.spr.h / 2 - f.P.y }; return [s, Math.sign(b.x * a.y - b.y * a.x) || 1]; }));
  const top = Math.min(...["body", "head", "abdomen"].filter(q => B.map.get(q) && B.map.get(q).spr.w).map(q => B.map.get(q).y)), st = B.map.get("sting") || B.map.get("tail3");
  B.tips = Object.fromEntries(["front", "back"].map(s => { const c = B.byId.get(`claw_${s}`), m = B.map.get(`claw_${s}`); if (!c || !m || !m.spr.w) return [s, null]; const e = limbTools.endOf(c), v = T.pivotOf(c); return [s, { x: m.P.x + e.x - v.x, y: m.P.y + e.y - v.y }]; }));
  B.claw = B.tips.front ? "front" : B.tips.back ? "back" : null;
  // (the tail of a scorpion is bent over its back; a lobster has one too, behind it, and doesn't sting)
  B.strikes = st && st.spr.w && B.has("tail1") && st.y + st.spr.h / 2 < top - 0.08 * B.H && st.x + st.spr.w / 2 > B.rest.get("tail1").x - 0.2 * B.W ? "sting" : B.claw ? "claw" : "pounce";
  B.calm = clamp(0.5 + 0.5 * B.room / (0.25 * B.H), 0.4, 1);   // a body near the ground can't be turned much
  return { id, ...TEMPLATES[id](B) };
}

// ─── does a picture look like one? ─────────────────────────────────────────────

/**
 * Many thin legs side by side that go up from the ground, spread wider than the rest: counted in the rows above the ground. People have two, with a staff and
 * a cape perhaps four things down there; the hem of a slime is wavy, but nothing of it is long; a beast has four legs that go straight up to a high belly.
 * The score is the worst of the judgements.
 */
function looksLike(P) {
  const { w, op, y1, H } = P, W = P.x1 - P.x0 + 1, part = (v, a, b) => clamp((v - a) / (b - a), 0, 1), zero = { score: 0, why: "" };
  if (H < 8 || W < 10) return zero;
  // chains from the ground up: every row continues the runs of the one below it
  const size = Math.max(W, 1.2 * H), thin = Math.max(2.5, 0.085 * size), rows = [];
  for (let y = y1; y >= P.y0; y--) { const r = []; for (let x = P.x0; x <= P.x1; x++) if (op[y * w + x]) { const a = x; while (x < P.x1 && op[y * w + x + 1]) x++; r.push({ a, e: x }); } rows.push(r); }
  let live = [];
  const feet = [];
  for (let k = 0; k < Math.ceil(0.75 * H); k++) {
    const next = [];
    for (const r of rows[k]) {
      const from = live.filter(c => c.r.a <= r.e + 1 && c.r.e >= r.a - 1), wide = r.e - r.a + 1;
      // (a chain ends where it gets wide or runs into another one)
      if (wide > thin || from.length > 1) { if (from.length > 1 && wide <= 2.2 * thin) for (const c of from) c.met = true; continue; }
      if (!from.length) { if (k < 0.3 * H) { const c = { r, x0: (r.a + r.e + 1) / 2, k0: k, k, sum: wide, n: 1, x: (r.a + r.e + 1) / 2 }; feet.push(c); next.push(c); } continue; }
      const c = from[0]; if (next.includes(c)) continue;
      c.r = r; c.k = k; c.n++; c.sum += wide; c.x = (r.a + r.e + 1) / 2; next.push(c);
    }
    live = next;
  }
  const long = feet.filter(c => c.n >= Math.max(2, (c.met ? 0.055 : 0.1) * H) && c.k0 < 0.3 * H).map(c => ({ x: c.x0, up: c.n / H, lean: (c.x - c.x0) / Math.max(1, c.n), wide: c.sum / c.n / size }));
  if (long.length < 3) return { ...zero, v: { legs: long.length } };
  const xs = long.map(c => c.x).sort((a, b) => a - b), spread = (xs.at(-1) - xs[0]) / W, count = long.length, up = Math.max(...long.slice().sort((a, b) => b.up - a.up).slice(2, 3).map(c => c.up)), wide = middle(long.map(c => c.wide)), mid = (xs[0] + xs.at(-1)) / 2;
  // legs of a spider lean: they come from the body to the outside
  const lean = mean(long.map(c => (Math.abs(c.x - mid) > 0.12 * W ? -Math.sign(c.x - mid) * clamp(-c.lean * -1, -1.5, 1.5) : 0.15)));
  // the belly: the lowest row where much hangs together. The one of a beast is high above the ground, on legs that go straight down; a caterpillar is far too long
  const belly = rows.findIndex(r => r.some(q => q.e - q.a + 1 > 0.3 * W)) / H, low = part(-belly, -0.38, -0.22) * (belly >= 0);
  // three or more on each side of a gap in the middle: seen from the front (a beast has two, and a tail)
  const gaps = xs.slice(1).map((x, i) => x - xs[i]), g = gaps.indexOf(Math.max(...gaps)), both = Math.min(g + 1, count - g - 1) >= 3 ? 0.4 : 0;
  const v = { beast: part(part(lean, 0.1, 0.3) + low + part(count, 5, 7) + both, 0.45, 0.9), long: part(-W / H, -4, -3.2), legs: part(count + 1.6 * part(lean, 0.06, 0.3) + 0.5 * part(W / H, 1.2, 1.8), 3.4, 4.8), shape: part(W / H, 0.72, 1), spread: part(spread, 0.35, 0.55), up: part(up, 0.04, 0.09), wide: part(-wide, -0.085, -0.06) };
  return { score: Math.min(...Object.values(v)), why: `下面有 ${count} 条细细的腿，往两边撑开`, v, count, lean };
}

let failed = false, loading = null;
/** loads the numbers of the net. Never fails: without them the cut is made by the outline alone, and note() says so */
const ready = () => (loading ||= net.wake().catch(err => { failed = true; console.error("自动分部件的数据没加载上：", err?.message || err); }));

export const spider = kind({
  certain: 0.75,   // (of 600 made-up ones each: no person, no slime, 3 beasts, 3 snakes, 8 flyers get that)
  id: "spider", name: "很多腿的", about: "蜘蛛、螃蟹、蝎子、甲虫、蚂蚁这类", pieces: "身体、肚子、头、每条腿的上下两半、钳子、尾巴、触角",
  root: "body", parts: PARTS, joints: JOINTS, hands: false, net,
  templates: [["walk", "爬"], ["idle", "待机"], ["swing", "攻击（扑 / 钳 / 蜇）"], ["death", "死亡（腿蜷起来）"]],
  fields: { abdomen: ["size"] },
  version: 2, templateVersion: 1,
  ready, note: () => (failed ? "认部件用的数据（spider-weights.js）没加载上或者坏了，这次只按外形分，身体前面的腿都分不出来，请自己检查一遍" : null), cutVersion: () => (failed ? 1 : 2),
  // turning the body: the legs keep their direction
  stays: { text: "只转身体，腿不跟着转", title: "勾着：身体、头、肚子、钳子、尾巴一起转，腿还朝原来的方向；不勾：整只一起转（比如翻过去）", parts: rig => rig.parts.filter(q => q.parent === "body" && LEG_OF.has(q.id)).map(q => q.id) },
  guessJoints, guessLabels, rigFromLabels, checkCut, animationFor, looksLike,
  // (thrown over backwards: the first frames, and once more when it bounces. On its belly, 10 frames, it never leaves the ground)
  inAir: (id, i, n) => id === "death" && n === BACK_FRAMES && (i < 5 || i === 6)
});
