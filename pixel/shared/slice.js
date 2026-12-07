/**
 * Standing picture → rig: the parts are CUT FROM THE PICTURE (side view, facing right), no AI. Every opaque pixel
 * belongs to exactly one part, so the rest pose is the standing picture, pixel for pixel. What another part hides
 * (the thigh under the tabard, the chest behind the near arm, a far leg that can't be seen at all) is filled in from
 * the part's own colours, only under parts that are drawn in front of it. Pure functions on RGBA arrays
 * (browser + Node, no node: modules); nothing here changes its inputs. Rig format: rig-spec.md.
 *
 *   await ready()                        first, before anything that guesses (loads the net; cutNote() = what to tell him when that failed)
 *   SLICE_PARTS                          the parts; label i + 1 = SLICE_PARTS[i]
 *   guessJoints(frame)                   → { neck, waist, shoulder_front, … } in frame pixels, null = no such limb
 *   guessLabels(frame, joints)           → Uint8Array(w · h), 0 = empty
 *   cleanLabels(frame, labels, joints)   labels from outside made usable: every opaque pixel has a part, the rest none
 *   rigFromLabels(frame, labels, joints) → { rig, report: { match, warnings, unsure: [{ text, px }] } }
 *   checkCut(frame, labels, joints)      → [{ text, px }]: the places where a cut looks wrong
 *   pieceAt(frame, labels, i, to)        → the pixels of the thing at pixel i with its outline (one click of 填充)
 *   handOf(frame, labels, joints, side)  → the hand joint for a forearm as it is painted
 *
 * frame = { rgba, w, h } (the standing picture cropped to its content, e.g. frameFromRegion of character.js). The
 * rig's world = the same pixels: every part turns around exactly the point `joints` says.
 *
 * How the guess works: a small neural net (seer.js) that has seen some ten thousand made-up people says for every pixel how likely
 * each part is, and where the joints are. It sees what is where but not the fine lines of the drawing, so then the pixels of one
 * piece between outlines agree on one part (settle), scattered bits join what they touch (grouped), limbs are cut across at the elbow
 * and the knee, along a line of the drawing if there is one (bendOf), and outlines go to the part in front. There are no rules about
 * where a cape or a hand must be: to teach it something new, draw it in test/cast-figures.mjs and train again (tools/seer).
 *
 * Things to know about the result:
 *   held        a staff, sword, shield … drawn in a hand is one part hanging on that hand.
 *   a robe      / gown / coat down to the shoes is one part (`skirt`) hanging from the waist, there are no thighs (hip_* = null), the
 *               lower legs are just the shoes (knee_* = the ankle, under the hem).
 *   long hair   that falls over the shoulders swings like a cape and is that part, when there is no real cape (letHairDown).
 */
import { PART_SPEC, FRONT_OF } from "./parts.js";
import { lookAt, wake, SEER_JOINTS } from "./seer.js";
import { clamp, pt, look, spanOf, beside, around, axisOf, segDist, settle, islands, outlines, tidy, realSize, times, shrunk, blownUp, cleanedLabels, pieceAt as pieceIn, inHull, hullOf, fillColors, darker, limbRadius, boxOf, pictureOf, turnedCopy, assemble, restMatch } from "./cut.js";
export { look };

// ─── parts ─────────────────────────────────────────────────────────────────────

/**
 * Drawing order of a cut rig: thighs go up UNDER the belt and the tabard, shins go up under the thighs (the knee
 * stays covered when it bends), the far limbs behind all that. (An AI parts sheet has complete thighs and draws
 * them over the body: PART_SPEC.)
 */
const Z = {
  cape: 0, arm_back_upper: 1, arm_back_lower: 2, leg_back_lower: 3, leg_back_upper: 3.5,
  leg_front_lower: 4, leg_front_upper: 4.5, skirt: 4.8, torso: 5, head: 8, arm_front_upper: 9, arm_front_lower: 10
};
/** the thing in the hand is drawn behind the fingers that hold it: far hand, near hand (then in front of the body) */
const HELD_Z = { back: 1.5, front: 8.4 };
const COLORS = {
  cape: "#5b7cff", arm_back_upper: "#1f9e89", arm_back_lower: "#7fe0c8", leg_back_upper: "#7a4fd0", leg_back_lower: "#c9a6ff",
  torso: "#e0524a", leg_front_upper: "#2f9e44", leg_front_lower: "#b2f2bb", head: "#ffd43b",
  arm_front_upper: "#f76707", arm_front_lower: "#ffc078", skirt: "#f06595", held: "#15aabf"
};
export const SLICE_PARTS = Object.freeze([
  ...Object.entries(PART_SPEC).map(([id, s]) => ({ id, name: id === "cape" ? "披风 / 长发" : s.name, color: COLORS[id], parent: s.parent, z: Z[id] })),
  // (labels are stored as numbers: new parts only at the end)
  { id: "skirt", name: "裙摆", color: COLORS.skirt, parent: "torso", z: Z.skirt },
  { id: "held", name: "手里的东西", color: COLORS.held, parent: "arm_back_lower", z: HELD_Z.back }
].map(Object.freeze));
/** goes up when the automatic cut gets better: a saved cut knows which one made it (rig.json slice.v) */
export const CUT_VERSION = 3;
/**
 * Before guessJoints, guessLabels, checkCut, rigFromLabels: loads the net, once. When that fails the old rules (slice-rules.js) guess
 * instead, and cutNote() says so. Safe to call again and again.
 */
let rules = null, loading = null;
export const ready = file => (loading ||= wake(file).catch(async err => { console.error("自动分部件的数据没加载上：", err?.message || err); rules = await import("./slice-rules.js"); }));
/** what to tell him about the automatic cut itself (中文), or null */
export const cutNote = () => (rules ? "认部件用的数据（seer-weights.js）没加载上或者坏了，这次是按老办法分的，容易分错，请自己检查一遍" : null);
/** which automatic cut the one made now is */
export const cutVersion = () => (rules ? 2 : CUT_VERSION);

/** joints in the order the editor shows them: name, and the part that turns there (hand_front = where the weapon is held) */
export const SLICE_JOINTS = Object.freeze([
  ["neck", "脖子", "head"], ["waist", "腰", "torso"],
  ["shoulder_front", "近侧肩", "arm_front_upper"], ["elbow_front", "近侧肘", "arm_front_lower"], ["hand_front", "近侧手", null],
  ["shoulder_back", "远侧肩", "arm_back_upper"], ["elbow_back", "远侧肘", "arm_back_lower"], ["hand_back", "远侧手", null],
  ["hip_front", "近侧胯", "leg_front_upper"], ["knee_front", "近侧膝", "leg_front_lower"],
  ["hip_back", "远侧胯", "leg_back_upper"], ["knee_back", "远侧膝", "leg_back_lower"], ["cape", "披风 / 长发", "cape"],
  ["held", "手里的东西握的地方", "held"]
].map(([id, name, part]) => Object.freeze({ id, name, part })));

const L = Object.fromEntries(SLICE_PARTS.map((p, i) => [p.id, i + 1]));          // id → label
const ZL = [-1, ...SLICE_PARTS.map(p => p.z)];                                   // label → z
const JOINT_OF = Object.fromEntries(SLICE_JOINTS.filter(j => j.part).map(j => [j.part, j.id]));
const WEAPON_Z = 8.5;

// ─── what is where ─────────────────────────────────────────────────────────────

const N = SLICE_PARTS.length, LIMBS = ["arm_front", "arm_back", "leg_front", "leg_back"];

/** near limbs are what they are; the halves of a limb are told apart afterwards */
const GROUPS = [["head"], ["torso"], ["cape"], ["skirt"], ["held"], ...LIMBS.map(l => [`${l}_upper`, `${l}_lower`])].map(ids => ids.map(id => L[id] - 1));

/** which group every coloured pixel belongs to; outlines (−1) come later */
function grouped(P, q) {
  const { n, H } = P, of = new Int8Array(n).fill(-1), like = (i, g) => { let s = 0; for (const c of GROUPS[g]) s += q[i * N + c]; return s; }, off = new Set();
  const choose = i => { let b = 0, bv = -1; for (let g = 0; g < GROUPS.length; g++) if (!off.has(g)) { const v = like(i, g); if (v > bv) { bv = v; b = g; } } return b; };
  const free = i => P.op[i] && (!P.dark[i] || !P.hasLines);
  for (let i = 0; i < n; i++) if (free(i)) of[i] = choose(i);
  // a part must have something to show for itself
  const size = new Array(GROUPS.length).fill(0), ink = new Array(GROUPS.length).fill(0);
  for (let i = 0; i < n; i++) if (of[i] >= 0) size[of[i]]++; else if (P.op[i]) { const g = choose(i); if (like(i, g) > 0.6) ink[g]++; }
  // (a shoe under a hem is nearly all outline)
  GROUPS.forEach((_, g) => { if (g > 1 && size[g] && size[g] < (g === 4 ? 0.008 : g === 2 ? 0.005 : 0.001) * H * H && (g < 5 || size[g] + ink[g] < 0.003 * H * H)) off.add(g); });
  if (off.size) for (let i = 0; i < n; i++) if (of[i] >= 0 && off.has(of[i])) of[i] = choose(i);
  // small areas away from the rest of their part go to what they touch, if that is at all likely
  for (let round = 0; round < 3; round++) {
    // (areas hang together across an outline)
    const wide = of.slice();
    for (let i = 0; i < n; i++) if (P.op[i] && of[i] < 0) { let b = -1, bv = -1; for (const j of around(P, i, 1)) if (of[j] >= 0) { const v = like(i, of[j]); if (v > bv) { bv = v; b = of[j]; } } wide[i] = b; }
    const all = islands(P, wide), most = new Map();
    for (const a of all) most.set(a.v, Math.max(most.get(a.v) || 0, a.px.length));
    let moved = false;
    for (const a of all) {
      const px = a.px.filter(i => of[i] >= 0);
      if (!px.length || a.px.length === most.get(a.v) || a.px.length > (GROUPS[a.v].length > 1 || a.v < 2 ? 0.25 : 0.12) * most.get(a.v)) continue;
      const near = new Map();
      for (const i of a.px) for (const j of around(P, i, 1)) if (wide[j] >= 0 && wide[j] !== a.v) near.set(wide[j], (near.get(wide[j]) || 0) + 1);
      if (!near.size) continue;
      const to = [...near].map(([g, c]) => [g, px.reduce((s, i) => s + like(i, g), 0) / px.length + 0.15 * c / a.px.length]).sort((x, y) => y[1] - x[1])[0][0];
      for (const i of px) of[i] = to;
      moved = true;
    }
    if (!moved) break;
  }
  return of;
}

/**
 * The body ends at the belt: when most of what hangs below it is skirt, all of it is, and above the belt nothing is.
 * (A tabard in front of the hips is narrow and leaves the hips to the body.)
 */
function belt(P, of, y) {
  const { n, w, H } = P, low = [], T = 1, S = 3;
  let s = 0;
  for (let i = 0; i < n; i++) if ((of[i] === T || of[i] === S) && ((i / w) | 0) + 0.5 > y + 0.045 * H) { low.push(i); if (of[i] === S) s++; }
  if (s > 0.45 * low.length) for (const i of low) of[i] = S;
  if (s) for (let i = 0; i < n; i++) if (of[i] === S && ((i / w) | 0) + 0.5 < y - 0.045 * H) of[i] = T;
}

/**
 * Where a limb is cut at its elbow or knee: across the bones, not further from the joint than a tenth of the limb is long … where the
 * halves are told apart best and, if there is one, along a line of the drawing. → { x, y, nx, ny }: the point and the direction to the lower half
 */
function bendOf(P, q, px, limb, a, e, b) {
  const { w } = P, u = Math.hypot(e.x - a.x, e.y - a.y) || 1, v = Math.hypot(b.x - e.x, b.y - e.y) || 1;
  let nx = (e.x - a.x) / u + (b.x - e.x) / v, ny = (e.y - a.y) / u + (b.y - e.y) / v;
  const l = Math.hypot(nx, ny) || 1;
  nx /= l; ny /= l;
  const up = L[`${limb}_upper`] - 1, lo = L[`${limb}_lower`] - 1, at = i => (i % w + 0.5 - e.x) * nx + (((i / w) | 0) + 0.5 - e.y) * ny, reach = 0.3 * Math.min(u, v) + 1;
  let best = 0, bv = Infinity;
  const s = px.map(i => ({ t: at(i), d: q[i * N + up] - q[i * N + lo], ink: 0 })), ink = [];
  for (let i = 0; i < P.n; i++) if (P.dark[i] && Math.abs(at(i)) <= reach + 1 && around(P, i, 1).some(j => P.op[j] && !P.dark[j] && q[j * N + up] + q[j * N + lo] > 0.5)) ink.push(at(i));
  for (let t = -reach; t <= reach; t += 0.5) {
    let c = 0.6 * t * t / reach;
    for (const o of s) c += o.t < t ? Math.max(0, -o.d) : Math.max(0, o.d);
    c -= 0.5 * ink.filter(k => Math.abs(k - t) <= 0.75).length;
    if (c < bv) { bv = c; best = t; }
  }
  return { x: e.x + best * nx, y: e.y + best * ny, nx, ny };
}

const ENDS = { arm_front: ["shoulder_front", "elbow_front", "hand_front"], arm_back: ["shoulder_back", "elbow_back", "hand_back"], leg_front: ["hip_front", "knee_front"], leg_back: ["hip_back", "knee_back"] };
const far = (a, b) => (a && b ? Math.hypot(a.x - b.x, a.y - b.y) : a || b ? Infinity : 0);

const known = new WeakMap();
/** everything found in a picture (kept, the page asks again and again): { P, see, q, of, lab, J, … } or null */
export function bodyOf(frame) {
  let m = known.get(frame.rgba);
  if (!m || m.w !== frame.w || m.h !== frame.h) { const P = look(frame); m = { w: frame.w, h: frame.h, m: P.x1 < 0 ? null : found(P) }; known.set(frame.rgba, m); }
  return m.m;
}
function found(P) {
  const see = lookAt(P), q = settle(P, see.p, N), M = { P, see, q, of: grouped(P, q), ground: P.y1 + 1 };
  M.robe = false;
  belt(P, M.of, see.joints.waist.y);
  const J = Object.fromEntries(SEER_JOINTS.map(id => [id, { x: clamp(see.joints[id].x, 0, P.w - 1), y: clamp(see.joints[id].y, 0, P.h - 1) }]));
  M.lab = labelled(M, J, true);
  M.hair = letHairDown(P, M.lab, J);
  M.J = jointsOf(M, J);
  return M;
}

/** groups → parts of every pixel. J: the joints; move: they may be moved to where the limb is really cut */
function labelled(M, J, move = false) {
  const { P, q, of } = M, { n, w, H } = P, out = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (of[i] >= 0 && of[i] < 5) out[i] = GROUPS[of[i]][0] + 1;
  const cuts = LIMBS.map((limb, k) => {
    const px = [], [a, e, b] = ENDS[limb].map(id => J[id]);
    for (let i = 0; i < n; i++) if (of[i] === 5 + k) px.push(i);
    return { px, a, e, up: L[`${limb}_upper`], lo: L[`${limb}_lower`], c: px.length && a && e ? bendOf(P, q, px, limb, a, e, b || { x: e.x, y: M.ground - 0.04 * H }) : null };
  });
  // both legs are as long as each other: knees and hips on one height (a step isn't even otherwise)
  if (move) {
    const [f, r] = cuts.slice(2), mean = (a, b) => (a + b) / 2;
    if (f.c && r.c && Math.abs(f.c.y - r.c.y) < 0.09 * H) f.c.y = r.c.y = mean(f.c.y, r.c.y);
    if (Math.abs(f.a.y - r.a.y) < 0.09 * H) f.a.y = r.a.y = mean(f.a.y, r.a.y);
  }
  for (const { px, a, e, up, lo, c } of cuts) {
    if (!c) { for (const i of px) out[i] = a ? up : e ? lo : q[i * N + up - 1] > q[i * N + lo - 1] ? up : lo; continue; }
    for (const i of px) out[i] = (i % w + 0.5 - c.x) * c.nx + (((i / w) | 0) + 0.5 - c.y) * c.ny < 0 ? up : lo;
    if (move) { e.x = c.x; e.y = c.y; }
  }
  outlines(P, out, ZL, i => { let b = 0; for (let c = 1; c < N; c++) if (q[i * N + c] > q[i * N + b]) b = c; return b + 1; }, (i, l) => 4 * (1 - q[i * N + l - 1]), L.torso);
  tidy(P, out, Math.max(4, Math.round(0.0015 * H * H)));
  return out;
}

/**
 * Long hair hangs down the back and swings: below the head it is the part that a cape would be (when there is no real cape; then it stays with
 * the head). It parts from the head along a line of the drawing (under the brim of a hat), else half way between the crown and the shoulders.
 * → is there any? (changes lab)
 */
export function letHairDown(P, lab, J) {
  const { w, n, H, y0, dark } = P, head = L.head, B = P.y1 + 1 - J.neck.y, low = J.neck.y + 0.1 * B, high = y0 + 0.62 * (J.neck.y - y0);
  if (lab.includes(L.cape)) return false;
  const cost = new Float32Array(n).fill(Infinity), tail = new Uint8Array(n), heap = [], px = [];
  let down = 0;
  for (let i = 0; i < n; i++) if (lab[i] === head) { const y = ((i / w) | 0) + 0.5, x = i % w + 0.5; if (y > low && x < J.neck.x) { if (y > low + 0.04 * B) down++; tail[i] = 1; cost[i] = 0; heap.push(i); } else if (y < high || (x > J.neck.x && y < J.neck.y)) { cost[i] = 0; heap.push(i); } }
  if (down < 0.008 * H * H) return false;
  // (few and even steps: rounds over a list are fast enough)
  const ink = 0.07 * H;
  for (let a = heap; a.length;) {
    const next = [];
    for (const i of a) for (const j of around(P, i, 1)) if (lab[j] === head) { const c = cost[i] + (dark[j] && !dark[i] ? ink : 1) * (i % w === j % w || Math.abs(i - j) === 1 ? 1 : 1.4); if (c < cost[j] - 1e-4) { cost[j] = c; tail[j] = tail[i]; next.push(j); } }
    a = next;
  }
  for (let i = 0; i < n; i++) if (lab[i] === head && tail[i] && cost[i] < Infinity) px.push(i);
  for (const i of px) lab[i] = L.cape;
  return true;
}

/** the joints as the parts have them */
function jointsOf(M, J) {
  const { P, lab } = M, { w, H, n } = P, box = id => { const l = L[id], px = []; for (let i = 0; i < n; i++) if (lab[i] === l) px.push(i); return px.length ? { px, ...spanOf(P, px) } : null; };
  const out = { ...EMPTY_JOINTS }, held = box("held"), skirt = box("skirt");
  for (const id of SEER_JOINTS) out[id] = pt(J[id].x, J[id].y);
  for (const s of ["front", "back"]) { const h = box(`arm_${s}_lower`) && handIn(M, lab, out[`elbow_${s}`], s); if (h) out[`hand_${s}`] = h; }
  // a far arm that can't be seen is behind the body, a far leg behind the near one
  if (!box("arm_back_upper") && !box("arm_back_lower")) for (const id of ENDS.arm_back) { const p = out[id], y = clamp(Math.floor(p.y), 0, P.h - 1), inside = x => P.op[y * w + clamp(Math.floor(x + 0.045 * H), 0, w - 1)] && P.op[y * w + clamp(Math.floor(x), 0, w - 1)]; while (p.x > out.neck.x && !inside(p.x)) p.x--; }
  if (!box("leg_back_upper") && !box("leg_back_lower") && out.hip_front) { out.hip_back = { ...out.hip_front }; out.knee_back = { ...out.knee_front }; }
  M.robe = Boolean(skirt && skirt.y1 >= P.y1 - 0.09 * H && !box("leg_front_upper") && !box("leg_back_upper"));
  if (M.robe) {
    // no thighs; the ankles under the hem, over the heels. (A second shoe that can't be seen is behind the first, no shoe at all: no feet)
    const shoes = ["front", "back"].map(s => box(`leg_${s}_lower`)), ankle = b => b && pt(b.x0 + Math.min(b.x1 - b.x0 + 1, 0.12 * H) / 2, Math.min(skirt.y1, b.y1 - 1) - 0.03 * H);
    out.hip_front = out.hip_back = null; out.knee_front = ankle(shoes[0] || shoes[1]); out.knee_back = ankle(shoes[1] || shoes[0]);
  }
  if (box("cape")) out.cape = pt((J.neck.x + J.shoulder_front.x) / 2, J.neck.y + 0.06 * (M.ground - J.neck.y));
  if (held) {
    const d = s => Math.min(...held.px.map(i => Math.hypot(i % w + 0.5 - J[`hand_${s}`].x, ((i / w) | 0) + 0.5 - J[`hand_${s}`].y))), side = d("front") + 0.04 * H < d("back") ? "front" : "back", h = out[`hand_${side}`];
    M.held = { side, px: held.px }; out.held = { ...h };
  }
  return out;
}
function handIn(M, lab, elbow, side) {
  const { P } = M, { w, H, n } = P, l = L[`arm_${side}_lower`], px = [], see = M.see.joints[`hand_${side}`];
  for (let i = 0; i < n; i++) if (lab[i] === l && !P.dark[i]) px.push(i);
  if (!px.length) return null;
  const all = spanOf(P, px), dx = all.cx - elbow.x, dy = all.cy - elbow.y, k = Math.hypot(dx, dy) || 1, s = (x, y) => ((x - elbow.x) * dx + (y - elbow.y) * dy) / k, end = Math.max(...px.map(i => s(i % w + 0.5, ((i / w) | 0) + 0.5)));
  if (end - s(see.x, see.y) < 0.11 * H && px.some(i => Math.hypot(i % w + 0.5 - see.x, ((i / w) | 0) + 0.5 - see.y) < 1.2)) return pt(see.x, see.y);
  const q = spanOf(P, px.filter(i => s(i % w + 0.5, ((i / w) | 0) + 0.5) > end - 0.07 * H));
  return pt(q.cx, q.cy);
}

const EMPTY_JOINTS = Object.freeze(Object.fromEntries(SLICE_JOINTS.map(j => [j.id, null])));

export function guessJoints(frame) {
  if (rules) return rules.guessJoints(frame);
  const real = realSize(frame);
  if (real.k > 1) return times(guessJoints(real.frame), v => v * real.k);
  const M = bodyOf(frame);
  return M ? Object.fromEntries(Object.entries(M.J).map(([k, p]) => [k, p && { ...p }])) : { ...EMPTY_JOINTS };
}

export function guessLabels(frame, joints) {
  if (rules) return rules.guessLabels(frame, joints);
  const real = realSize(frame);
  if (real.k > 1) {
    const l = guessLabels(real.frame, joints && times(joints, v => v / real.k)), out = new Uint8Array(frame.w * frame.h);
    for (let i = 0; i < out.length; i++) out[i] = l[Math.floor(((i / frame.w) | 0) / real.k) * real.frame.w + Math.floor(i % frame.w / real.k)];
    return out;
  }
  const M = bodyOf(frame);
  if (!M) return new Uint8Array(frame.w * frame.h);
  return joints ? withJoints(M, joints) : M.lab.slice();
}

/** the labels for joints that were moved by hand: a limb goes where its bones are now, without a joint there is no such part */
function withJoints(M, joints) {
  const { P } = M, { n, w, H } = P, J = { ...EMPTY_JOINTS, ...joints }, moved = id => far(J[id], M.J[id]) > 0.02 * H;
  if (!SLICE_JOINTS.some(j => moved(j.id))) return M.lab.slice();
  const q = M.q.slice(), gone = (ids, f) => { for (const id of ids) for (let i = 0; i < n; i++) q[i * N + L[id] - 1] *= f(i); };
  const near = (i, list) => { let d = Infinity; for (let k = 1; k < list.length; k++) d = Math.min(d, segDist(i % w + 0.5, ((i / w) | 0) + 0.5, list[k - 1], list[k])); return Math.exp(-((d / (0.08 * H)) ** 2)) + 0.02; };
  for (const limb of LIMBS) {
    const ids = ENDS[limb], parts = [`${limb}_upper`, `${limb}_lower`], foot = b => (limb.startsWith("leg") ? [...b, { x: b.at(-1).x, y: M.ground - 1 }] : b);
    if (!ids.some(moved)) continue;
    const a = ids.map(id => J[id]).filter(Boolean), b = ids.map(id => M.J[id]).filter(Boolean);
    if (!a.length) gone(parts, () => 0); else if (b.length) { const now = foot(a), was = foot(b); gone(parts, i => near(i, now) / near(i, was)); }
  }
  for (const id of ["cape", "held"]) if (!J[id] && M.J[id]) gone([id], () => 0);
  const of = grouped(P, q);
  // the line between head and body, between body and skirt goes up or down with its joint
  for (const [id, up, low] of [["neck", 0, 1], ["waist", 1, 3]]) if (J[id] && M.J[id] && moved(id)) {
    const a = Math.min(J[id].y, M.J[id].y), b = Math.max(J[id].y, M.J[id].y), to = J[id].y > M.J[id].y ? up : low, from = to === up ? low : up;
    if (of.includes(to)) for (let i = 0; i < n; i++) { const y = ((i / w) | 0) + 0.5; if (of[i] === from && y >= a && y <= b) of[i] = to; }
  }
  const out = labelled({ ...M, q, of }, J);
  if (M.hair && J.cape && J.neck) letHairDown(P, out, J);
  return out;
}

export const cleanLabels = (frame, labels, joints = null) => cleanedLabels(frame, labels, SLICE_PARTS.length, () => guessLabels(frame, joints));

// ─── looking over a cut ────────────────────────────────────────────────────────

/**
 * Where a cut looks wrong, however it was made: areas that look like another part than the one they are given to, and areas
 * the guess itself isn't sure about. → [{ text (中文, names the place), px: pixels }]
 */
export function checkCut(frame, labels, joints) {
  if (rules) return rules.checkCut(frame, labels, joints);
  const real = realSize(frame);
  if (real.k > 1) return checkCut(real.frame, shrunk(frame, labels, real.k, real.frame), joints && times(joints, v => v / real.k)).map(u => ({ ...u, px: blownUp(frame, u.px, real.k, real.frame) }));
  const M = bodyOf(frame), out = [];
  if (!M || !M.P.hasLines) return out;
  const { P, q } = M, { w, H, n } = P, NAME = ["头", "躯干", "披风", "裙摆", "手里的东西", "近侧胳膊", "远侧胳膊", "近侧腿", "远侧腿"], groupOf = new Int8Array(N + 1);
  GROUPS.forEach((ids, g) => ids.forEach(c => { groupOf[c + 1] = g; }));
  const like = (i, g) => GROUPS[g].reduce((s, c) => s + q[i * N + c], 0), mark = new Int32Array(n).fill(-1);
  let open = 0;
  for (let i = 0; i < n; i++) {
    if (!labels[i] || P.dark[i]) continue;
    const mine = groupOf[labels[i]], v = like(i, mine);
    let b = -1, bv = 0;
    for (let g = 0; g < GROUPS.length; g++) if (g !== mine) { const k = like(i, g); if (k > bv) { bv = k; b = g; } }
    if (v < 0.2 && bv > 0.55) mark[i] = mine * 16 + b; else if (v < 0.5 && b >= 0) { mark[i] = 1000 + mine * 16 + b; open++; }
  }
  // (pieces of one thing hang together across its inner lines)
  const ink = mark.slice();
  for (let i = 0; i < n; i++) if (P.dark[i]) for (const j of beside(P, i)) if (mark[j] >= 0) { ink[i] = mark[j]; break; }
  for (const { v, px: all } of islands(P, ink)) {
    const px = all.filter(i => mark[i] === v), wrong = v < 1000, mine = (v % 1000) >> 4, b = v % 1000 & 15;
    if (px.length < Math.max(4, 0.0025 * H * H) || (!wrong && open < 0.007 * H * H)) continue;   // (a doubtful pixel here and there is nothing)
    const c = spanOf(P, px), side = b === 5 ? "front" : b === 6 ? "back" : null, hand = side && M.J[`hand_${side}`] && Math.hypot(M.J[`hand_${side}`].x - c.cx, M.J[`hand_${side}`].y - c.cy) < 0.07 * H;
    if (wrong) out.push({ text: hand ? `${side === "front" ? "近侧" : "远侧"}的手可能没分对：这一块现在算「${NAME[mine]}」，更像${side === "front" ? "近侧" : "远侧"}前臂` : `「${NAME[mine]}」里有一块更像「${NAME[b]}」，看看是不是分错了`, px });
    else out.push({ text: `有一块拿不准：现在算「${NAME[mine]}」，也可能是「${NAME[b]}」`, px });
  }
  return out.sort((a, b) => b.px.length - a.px.length).slice(0, 6);
}

/** the thing at a pixel, for a fill (cut.js) */
export const pieceAt = (frame, labels, at, to) => pieceIn(frame, labels, at, to, ZL);

/** the hand in a forearm as it is painted: where the guess sees one, if that is in it, else its end away from the elbow. side "front" | "back" → { x, y } or null */
export function handOf(frame, labels, joints, side) {
  const real = realSize(frame);
  if (real.k > 1) { const h = handOf(real.frame, shrunk(frame, labels, real.k, real.frame), joints && times(joints, v => v / real.k), side); return h && { x: h.x * real.k, y: h.y * real.k }; }
  const M = bodyOf(frame), elbow = joints?.[`elbow_${side}`];
  return M && elbow ? handIn(M, labels, elbow, side) : null;
}

// ─── rig ───────────────────────────────────────────────────────────────────────

export function rigFromLabels(frame, labels, joints) {
  const P = look(frame), { w, h, n, H } = P, warnings = [];
  const J = { ...EMPTY_JOINTS, ...(joints || {}) };
  const lab = cleanLabels(frame, labels, joints);
  const count = new Array(SLICE_PARTS.length + 1).fill(0);
  for (let i = 0; i < n; i++) count[lab[i]]++;
  if (P.x1 < 0) return { rig: null, report: { match: 0, warnings: ["站立图是空的"] } };
  const vis = id => { const l = L[id], m = new Uint8Array(n); for (let i = 0; i < n; i++) if (lab[i] === l) m[i] = 1; return m; };
  const masks = {}, has = id => count[L[id]] > 0;
  for (const p of SLICE_PARTS) if (has(p.id)) masks[p.id] = vis(p.id);
  // cloth to the ground, no thighs: a robe (a kilt ends higher, and there are hips under it)
  const robe = Boolean(masks.skirt && !masks.leg_front_upper && !masks.leg_back_upper && boxOf(P, masks.skirt).y1 >= P.y1 - (J.hip_front || J.hip_back ? 0.09 : 0.15) * H);

  // joints of parts that have pixels but no joint: the middle of the top edge (torso: lower middle, head: bottom)
  const top = (m, k = 0.1) => {
    const b = boxOf(P, m), yy = Math.round(b.y0 + k * (b.y1 - b.y0));
    let s = 0, c = 0;
    for (let x = b.x0; x <= b.x1; x++) for (let y = Math.max(b.y0, yy - 1); y <= Math.min(b.y1, yy + 1); y++) if (m[y * w + x]) { s += x + 0.5; c++; }
    return pt(c ? s / c : (b.x0 + b.x1 + 1) / 2, yy + 0.5);
  };
  const joint = {};
  for (const p of SLICE_PARTS) {
    const j = JOINT_OF[p.id] && J[JOINT_OF[p.id]];
    if (j && Number.isFinite(+j.x) && Number.isFinite(+j.y)) joint[p.id] = { x: +j.x, y: +j.y };
    else if (masks[p.id]) joint[p.id] = top(masks[p.id], p.id === "torso" ? 0.85 : p.id === "head" ? 0.97 : 0.1);
  }
  if (!joint.torso) joint.torso = pt((P.x0 + P.x1 + 1) / 2, P.y0 + 0.55 * H);
  if (robe) joint.skirt = { ...joint.torso };   // a robe hangs from the waist
  // the thing in the hand: where the joint says, else where it comes closest to a hand; it goes with that hand
  let side = "back";
  const zs = ZL.slice();
  if (masks.held) {
    const hands = { back: J.hand_back, front: J.hand_front }, near = q => {
      let d = Infinity;
      for (let i = 0; i < n; i++) if (masks.held[i]) d = Math.min(d, Math.hypot(i % w + 0.5 - q.x, ((i / w) | 0) + 0.5 - q.y));
      return d;
    };
    const free = ["back", "front"].filter(s => hands[s] && (pickArm(s) || J[`elbow_${s}`]));
    const off = s => (J.held ? Math.hypot(hands[s].x - J.held.x, hands[s].y - J.held.y) : near(hands[s]));
    if (free.length) side = free.reduce((a, b) => (off(b) < off(a) ? b : a));
    if (!J.held && hands[side]) joint.held = { x: +hands[side].x, y: +hands[side].y };
    zs[L.held] = HELD_Z[side];
  }
  function pickArm(s) { return masks[`arm_${s}_lower`] || masks[`arm_${s}_upper`]; }
  const zOf = id => zs[L[id]];
  const ground = P.y1 + 1;
  const endOf = id => {
    const next = { arm_front_upper: "arm_front_lower", arm_back_upper: "arm_back_lower", leg_front_upper: "leg_front_lower", leg_back_upper: "leg_back_lower" }[id];
    if (next && joint[next]) return joint[next];
    if (id === "arm_front_lower" && J.hand_front) return J.hand_front;
    if (id === "arm_back_lower" && J.hand_back) return J.hand_back;
    if (id.startsWith("leg")) return { x: joint[id].x, y: ground - 0.06 * H };
    const b = masks[id] && boxOf(P, masks[id]);
    return b ? { x: (b.x0 + b.x1 + 1) / 2, y: b.y1 + 0.5 } : joint[id];
  };
  const rad = {};
  for (const id of ["arm_front_upper", "arm_front_lower", "leg_front_upper", "leg_front_lower"]) if (masks[id]) rad[id] = clamp(limbRadius(P, masks[id], joint[id], endOf(id), 0.06 * H), 0.03 * H, 0.1 * H);
  for (const [b, f] of Object.entries(FRONT_OF)) if (masks[b] || joint[b]) {
    const own = masks[b] ? limbRadius(P, masks[b], joint[b], endOf(b), 0) : 0, nr = rad[f] || 0.06 * H;
    rad[b] = clamp(Math.max(own, nr * 0.85), 0.03 * H, 0.1 * H);
  }

  // what a part may look like where other parts hide it
  const shape = {};
  const capsule = (id, k = 1) => { const a = joint[id], b = endOf(id), r = rad[id] * k; return (x, y) => segDist(x, y, a, b) <= r; };
  for (const id of Object.keys(rad)) if (masks[id]) shape[id] = capsule(id);
  if (masks.torso) {
    const t = boxOf(P, masks.torso), nk = joint.head || { x: joint.torso.x, y: t.y0 }, sh = joint.arm_front_upper || nk;
    const front = t.x1 + 1, hw = Math.max(0.07 * H, front - joint.torso.x - 1), y0 = nk.y, y1 = joint.torso.y + 0.03 * H;
    const back0 = Math.min(sh.x - 0.02 * H, nk.x - 0.04 * H), back1 = joint.torso.x - hw;
    shape.torso = (x, y) => {
      if (Math.hypot(x - nk.x, y - nk.y) <= 0.06 * H) return true;    // the neck goes up into the head
      if (y < y0 || y > y1) return false;
      const k = clamp((y - y0) / Math.max(1, y1 - y0), 0, 1), round = y < y0 + 2 ? (y0 + 2 - y) * 1.2 : 0;
      return x >= back0 + (back1 - back0) * k + round && x <= front;
    };
  }
  if (masks.cape) {
    const c = joint.cape, pts = [[c.x - 0.05 * H, c.y - 1], [c.x + 0.06 * H, c.y - 1]];
    for (let i = 0; i < n; i++) if (masks.cape[i]) pts.push([i % w + 0.5, ((i / w) | 0) + 0.5]);
    const hull = hullOf(pts);
    shape.cape = (x, y) => inHull(hull, x, y);
  }
  if (robe) {
    // the whole bell: behind the near sleeve, and up under the belt
    const up = 0.06 * H, a = joint.torso, pts = [[a.x - 0.1 * H, a.y - up], [a.x + 0.08 * H, a.y - up]];
    for (let i = 0; i < n; i++) if (masks.skirt[i]) pts.push([i % w + 0.5, ((i / w) | 0) + 0.5]);
    const hull = hullOf(pts);
    shape.skirt = (x, y) => y >= a.y - up && inHull(hull, x, y);
  } else if (masks.skirt) {
    const s = boxOf(P, masks.skirt), j = joint.skirt, up = 0.06 * H;
    shape.skirt = (x, y) => (x >= s.x0 && x <= s.x1 + 1 && y >= s.y0 - up && y <= j.y + 2) || false;
  }
  if (masks.head && !robe) { const b = boxOf(P, masks.head); shape.head = (x, y) => y <= b.y1 + 1 && Math.hypot(x - joint.head.x, y - joint.head.y) <= 0.08 * H; }

  if (masks.held) shape.held = heldShape(P, masks.held);
  // the far hand sticks out of a robe: its sleeve goes on a bit behind the robe
  if (robe && masks.arm_back_lower) {
    const m = masks.arm_back_lower, reach = Math.round(0.12 * H);
    shape.arm_back_lower = (x, y) => { const i = Math.floor(y) * w + Math.floor(x); for (let k = 1; k <= reach && Math.floor(x) + k < w; k++) if (m[i + k] && !P.dark[i + k]) return true; return false; };
  }

  const dark = darker(P, 0.72), pics = {};
  const picture = (m, id, like = null) => {
    const z = zOf(id), add = new Uint8Array(n), f = shape[id];
    if (like) for (let i = 0; i < n; i++) add[i] = !m[i] && like[i] ? 1 : 0;
    else if (f) for (let i = 0; i < n; i++) if (lab[i] && !m[i] && zs[lab[i]] > z && f(i % w + 0.5, ((i / w) | 0) + 0.5)) add[i] = 1;
    const a = joint[id], b = endOf(id), l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const flow = id === "held" ? shape.held.along : id === "torso" || id === "head" ? [1, 0] : id === "cape" || id === "skirt" ? [0, 1] : [(b.x - a.x) / l, (b.y - a.y) / l];
    return pictureOf(P, m, add, { flow, like, share: id === "cape" ? 0.12 : id === "torso" ? 0.05 : 0.03, shade: id === "torso" ? dark : null });
  };
  /** the near limb again, darker, turned like the far one, at the far one's joint */
  const copyOf = (id, f) => {
    const dir = q => { const a = joint[q], e = endOf(q); return Math.atan2(e.y - a.y, e.x - a.x) * 180 / Math.PI; };
    return turnedCopy(P, pics[f], { from: joint[f], to: joint[id], angle: masks[id] ? Math.round(dir(id) - dir(f)) : 0, shade: dark, may: i => lab[i] && zs[lab[i]] > zOf(id) });
  };
  for (const p of SLICE_PARTS) if (masks[p.id] && !FRONT_OF[p.id]) pics[p.id] = picture(masks[p.id], p.id);
  // a kilt down to the knee: the thigh can't be seen, but it must be there when the leg swings
  if (masks.skirt && !robe && !masks.leg_front_upper && masks.leg_front_lower && J.hip_front && J.knee_front) {
    const id = "leg_front_upper", r = (rad[id] = Math.max(rad.leg_front_lower, 0.045 * H)), a = joint[id], b = endOf(id), add = new Uint8Array(n), l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    for (let i = 0; i < n; i++) if (lab[i] && zs[lab[i]] > zOf(id) && segDist(i % w + 0.5, ((i / w) | 0) + 0.5, a, b) <= r) add[i] = 1;
    const col = fillColors(P, masks.leg_front_lower, add, [(b.x - a.x) / l, (b.y - a.y) / l], 0.12), pic = new Uint32Array(n), on = (x, y) => x >= 0 && y >= 0 && x < w && y < h && add[y * w + x];
    for (let i = 0; i < n; i++) if (add[i]) { const x = i % w, y = (i / w) | 0; pic[i] = on(x - 1, y) && on(x + 1, y) && on(x, y - 1) ? col[i] || P.line : P.line; }
    if (add.some(v => v)) pics[id] = pic;
  }
  for (const [id, f] of Object.entries(FRONT_OF)) {
    if (masks[id]) {
      // hardly anything of it can be seen: what is hidden looks like the near one
      const few = pics[f] && joint[f] && count[L[id]] < 0.5 * count[L[f]];
      pics[id] = picture(masks[id], id, few ? copyOf(id, f) : null);
    } else if (J[JOINT_OF[id]] && pics[f]) {
      const c = copyOf(id, f);   // can't be seen at all
      if (c.some(v => v)) pics[id] = c;
    }
  }

  // parts
  const order = SLICE_PARTS.filter(p => pics[p.id]).map(p => p.id);
  if (!pics.torso) { pics.torso = null; order.unshift("torso"); warnings.push("没有给躯干留像素：别的部件都挂在腰上"); }
  const { parts, corner } = assemble(P, {
    order, pics, joint, zOf, root: "torso",
    // no upper arm painted: the forearm hangs on the body
    parentOf: (id, at) => { let parent = id === "held" ? `arm_${side}_lower` : SLICE_PARTS[L[id] - 1].parent; while (parent && !(parent in at)) parent = PART_SPEC[parent].parent; return parent; }
  });
  const hp = ["arm_front_lower", "arm_front_upper"].find(id => pics[id]), hand = hp && (J.hand_front || endOf(hp));
  const rig = {
    version: 1, view: "right", height: H, parts, weaponZ: WEAPON_Z,
    grip: hp ? { part: hp, x: hand.x - corner[hp].x0, y: hand.y - corner[hp].y0 } : null
  };
  const NAME = Object.fromEntries(SLICE_PARTS.map(p => [p.id, p.name]));
  for (const id of ["head", "arm_front_upper", "arm_front_lower", ...(robe ? [] : ["leg_front_upper", "leg_front_lower"])]) if (!pics[id]) warnings.push(`没有${NAME[id]}`);
  if (!P.hasLines) warnings.push("这张图没有深色描边，自动分的部件边界多半不准，自己看一下、涂一下");
  // places to look at again
  const unsure = checkCut(frame, lab, J);
  for (const u of unsure) warnings.push(u.text);
  return { rig, report: { match: restMatch(P, rig), warnings, unsure } };
}

/**
 * What of a thing in the hand the fingers and the body hide: the piece between its visible ends, as wide as it is next to
 * the gap, and the outline it shares with what is in front of it. (.along: its direction)
 */
function heldShape(P, m) {
  const { w, n } = P, on = [];
  for (let i = 0; i < n; i++) if (m[i]) on.push(i);
  const { pts: px, mx, my, ux, uy } = axisOf(P, on), rows = new Map();
  for (const [x, y] of px) {
    const s = Math.round((x - mx) * ux + (y - my) * uy), o = (y - my) * ux - (x - mx) * uy, e = rows.get(s);
    rows.set(s, e ? [Math.min(e[0], o), Math.max(e[1], o)] : [o, o]);
  }
  const keys = [...rows.keys()].sort((p, q) => p - q), f = (x, y) => {
    const i = Math.floor(y) * w + Math.floor(x);
    if (P.dark[i] && beside(P, i).some(j => m[j] && !P.dark[j])) return true;
    const s = Math.round((x - mx) * ux + (y - my) * uy), o = (y - my) * ux - (x - mx) * uy;
    if (rows.has(s)) return false;
    const u = keys.findLast(k => k < s), v = keys.find(k => k > s);
    if (u === undefined || v === undefined) return false;
    // (a slanted thing: both edges go on in a straight line)
    const p = rows.get(u), q = rows.get(v), k = (s - u) / (v - u), mid = ((p[0] + p[1]) * (1 - k) + (q[0] + q[1]) * k) / 2, r = Math.min(p[1] - p[0], q[1] - q[0]) / 2;
    return Math.abs(o - mid) <= Math.max(r, 1) + 0.3;
  };
  f.along = [ux, uy];
  return f;
}
