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
 *   footState(rig)                       → { foot_front: "forward" | "out", foot_back }: do the toes point where he walks, or at us?
 *   sideFoot(rig, partId, picture, opts) any picture of a foot that points forward → the second picture of that foot (part.side, docs/脚的朝向.md)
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
 *   held        a staff, sword, shield … drawn in a hand is one part hanging on that hand. A blade in the near hand lies across the legs, and the net cuts it to pieces: it is
 *               found from the drawing (bladeOf), painted out, and the net looks again at the figure without it. Something in both hands: the near one is held_front. What doesn't touch a hand is never held (onlyInHand).
 *   mantle      the side of a cape or a haori that lies over the near shoulder and arm. It is drawn over the arm, which goes on under it; the other sides of it are `cape`.
 *   a robe      / gown / coat down to the shoes is one part (`skirt`) hanging from the waist, there are no thighs (hip_* = null), the
 *               lower legs are just the shoes (knee_* = the ankle, under the hem).
 *   trousers    the net sometimes takes loose ones for a skirt. Whether they are is decided from the drawing (trousers): a line or a gap between the legs that goes up
 *               to the crotch, the same cloth on both sides of it, no hem. Then the hips are body down to the crotch, and the thighs turn right there.
 *   long hair   that falls over the shoulders swings like a cape and is that part, when there is no real cape (letHairDown). A ponytail in the air stays with the head (hairBack).
 */
import { PART_SPEC, FRONT_OF } from "./parts.js";
import { lookAt, wake, SEER_JOINTS, HUMAN } from "./seer.js";
import { clamp, half, pt, look, spanOf, beside, around, axisOf, segDist, settle, islands, outlines, tidy, realSize, times, shrunk, blownUp, cleanedLabels, pieceAt as pieceIn, inHull, hullOf, fillColors, darker, areas, limbRadius, boxOf, pictureOf, keepJoined, turnedCopy, assemble, restMatch } from "./cut.js";
export { look };

// ─── parts ─────────────────────────────────────────────────────────────────────

/**
 * Drawing order of a cut rig: thighs go up UNDER the belt and the tabard, shins go up under the thighs (the knee
 * stays covered when it bends), the far limbs behind all that. (An AI parts sheet has complete thighs and draws
 * them over the body: PART_SPEC.)
 */
const Z = {
  cape: 0, arm_back_upper: 1, arm_back_lower: 2, leg_back_lower: 3, leg_back_upper: 3.5,
  leg_front_lower: 4, leg_front_upper: 4.5, foot_back: 2.9, foot_front: 3.9, skirt: 4.8, torso: 5, head: 8, arm_front_upper: 9, arm_front_lower: 10, mantle: 10.5
};
/** the thing in the hand is drawn behind the fingers that hold it: far hand, near hand (then in front of the body) */
const HELD_Z = { back: 1.5, front: 8.4 };
const COLORS = {
  cape: "#5b7cff", arm_back_upper: "#1f9e89", arm_back_lower: "#7fe0c8", leg_back_upper: "#7a4fd0", leg_back_lower: "#c9a6ff",
  torso: "#e0524a", leg_front_upper: "#2f9e44", leg_front_lower: "#b2f2bb", head: "#ffd43b",
  arm_front_upper: "#f76707", arm_front_lower: "#ffc078", skirt: "#f06595", held: "#15aabf", held_front: "#66d9e8", foot_back: "#8a3b12", foot_front: "#d9480f", mantle: "#9db4ff"
};
export const SLICE_PARTS = Object.freeze([
  ...Object.entries(PART_SPEC).map(([id, s]) => ({ id, name: id === "cape" ? "披风 / 长发" : s.name, color: COLORS[id], parent: s.parent, z: Z[id] })),
  // (labels are stored as numbers: new parts only at the end)
  { id: "skirt", name: "裙摆", color: COLORS.skirt, parent: "torso", z: Z.skirt },
  { id: "held", name: "手里的东西", color: COLORS.held, parent: "arm_back_lower", z: HELD_Z.back },
  { id: "foot_back", name: "远侧脚", color: COLORS.foot_back, parent: "leg_back_lower", z: Z.foot_back },
  { id: "foot_front", name: "近侧脚", color: COLORS.foot_front, parent: "leg_front_lower", z: Z.foot_front },
  // (only when both hands hold something; one thing is `held`, whichever hand it is in)
  { id: "held_front", name: "近侧手里的东西", color: COLORS.held_front, parent: "arm_front_lower", z: HELD_Z.front },
  // (cloth that lies over the near shoulder and arm; the arm comes out from under it)
  { id: "mantle", name: "披风前片", color: COLORS.mantle, parent: "torso", z: Z.mantle }
].map(Object.freeze));
/** goes up when the automatic cut gets better: a saved cut knows which one made it (rig.json slice.v) */
export const CUT_VERSION = 8;
/**
 * How the pictures of the parts are made out of a cut: 1 = as up to 2026-12-09; 2 = the far arm is one whole limb, the back of the body behind the near arm is drawn clean,
 * a sash goes with the belt. A saved skeleton keeps its number (rig.slice.pics, none = 1) until he takes the better ones: opening it changes nothing.
 */
export const PICS = 2;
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
  ["held", "手里的东西握的地方", "held"],
  ["ankle_front", "近侧脚踝", "foot_front"], ["ankle_back", "远侧脚踝", "foot_back"],
  ["held_front", "近侧手里的东西握的地方", "held_front"], ["mantle", "披风前片搭着的地方", "mantle"]
].map(([id, name, part]) => Object.freeze({ id, name, part })));

const L = Object.fromEntries(SLICE_PARTS.map((p, i) => [p.id, i + 1]));          // id → label
const ZL = [-1, ...SLICE_PARTS.map(p => p.z)];                                   // label → z
const NEAR_OF = { ...FRONT_OF, foot_back: "foot_front" };
const JOINT_OF = Object.fromEntries(SLICE_JOINTS.filter(j => j.part).map(j => [j.part, j.id]));
const WEAPON_Z = 8.5;

// ─── what is where ─────────────────────────────────────────────────────────────

const N = SLICE_PARTS.length, LIMBS = ["arm_front", "arm_back", "leg_front", "leg_back"];

/** what the net says, a column for every part: it knows no feet (a lower leg is divided afterwards, threeParts), they stay 0 */
function askNet(P) {
  const see = lookAt(P), K = HUMAN.parts.length, to = HUMAN.parts.map(id => L[id] - 1), p = new Float32Array(P.n * N);
  for (let i = 0; i < P.n; i++) if (P.op[i]) for (let c = 0; c < K; c++) p[i * N + to[c]] = see.p[i * K + c];
  return { joints: see.joints, p };
}
/** near limbs are what they are; the halves of a limb are told apart afterwards */
const GROUPS = [["head"], ["torso"], ["cape"], ["skirt"], ["held"], ...LIMBS.map(l => [`${l}_upper`, `${l}_lower`]), ["held_front"], ["mantle"]].map(ids => ids.map(id => L[id] - 1));
const isLegs = g => g === 7 || g === 8;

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
  GROUPS.forEach((_, g) => { if (g > 1 && size[g] && size[g] < (g === 4 || g === 9 ? 0.008 : g === 2 || g === 10 ? 0.005 : 0.001) * H * H && (g < 5 || g > 8 || size[g] + ink[g] < 0.003 * H * H)) off.add(g); });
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
  const big = Math.max(1, P.H / 64);   // (areas grow faster than lines)
  const s = px.map(i => ({ t: at(i), d: q[i * N + up] - q[i * N + lo], ink: 0 })), ink = [];
  for (let i = 0; i < P.n; i++) if (P.dark[i] && Math.abs(at(i)) <= reach + 1 && around(P, i, 1).some(j => P.op[j] && !P.dark[j] && q[j * N + up] + q[j * N + lo] > 0.5)) ink.push(at(i));
  for (let t = -reach; t <= reach; t += 0.5) {
    let c = 0.6 * t * t / reach;
    for (const o of s) c += (o.t < t ? Math.max(0, -o.d) : Math.max(0, o.d)) / big;
    c -= 0.5 * ink.filter(k => Math.abs(k - t) <= 0.75).length;
    if (c < bv) { bv = c; best = t; }
  }
  return { x: e.x + best * nx, y: e.y + best * ny, nx, ny };
}

/** the same cloth, lit or in the shade? (two colours) */
function sameCloth(P, i, j) {
  const c = P.rgba, a = i * 4, b = j * 4, r = c[a], g = c[a + 1], u = c[a + 2], R = c[b], G = c[b + 1], U = c[b + 2], m = Math.max(r, g, u, 1), M = Math.max(R, G, U, 1);
  if (Math.abs(r - R) + Math.abs(g - G) + Math.abs(u - U) < 36) return true;
  return Math.abs(r / m - R / M) + Math.abs(g / m - G / M) + Math.abs(u / m - U / M) < 0.22 && m < 1.9 * M && M < 1.9 * m;
}

/**
 * The gap or the line between the two legs, from the feet up to the crotch: in every row a piece of outline or of nothing with cloth or leg on
 * both sides. It starts between the near leg and the far one (or where one can see through) and goes up as steeply as a line between legs does, so it stops
 * under the hem of a skirt. → { y: the highest row, x: where it is there, n: how many rows, at: row → x, air: the rows where one can see through } or null
 */
function crotchOf(P, of, top) {
  const { w, op, dark } = P, cloth = i => op[i] && !(dark[i] && P.hasLines) && (of[i] === 1 || of[i] === 3 || isLegs(of[i])), free = i => !op[i] || (dark[i] && P.hasLines);
  let on = [], best = null;
  for (let y = P.y1; y >= top; y--) {
    const now = [];
    for (let x = P.x0 + 1; x < P.x1; x++) {
      if (!free(y * w + x) || !cloth(y * w + x - 1)) continue;
      const a = x;
      while (x < P.x1 && free(y * w + x)) x++;
      const b = x - 1, l = of[y * w + a - 1], r = of[y * w + x];
      if (!cloth(y * w + x)) continue;
      const from = on.filter(o => o.a - 2 <= b && o.b + 2 >= a).sort((p, q) => q.n - p.n)[0];
      let see = 0;
      for (let k = a; k <= b; k++) if (!op[y * w + k]) see++;
      if (from) now.push({ y, a: Math.max(a, from.a - 2), b: Math.min(b, from.b + 2), n: from.n + 1, air: see > 0, from });
      else if ((isLegs(l) && isLegs(r) && l !== r) || (see && l !== 1 && r !== 1)) now.push({ y, a, b, n: 1, air: see > 0, from: null });
    }
    on = now;
    for (const o of on) if (!best || o.n > best.n) best = o;
  }
  if (!best || best.n < 0.03 * P.H) return null;
  const at = new Map();
  const air = new Set();
  for (let o = best; o; o = o.from) { at.set(o.y, (o.a + o.b + 1) / 2); if (o.air) air.add(o.y); }
  return { y: best.y, x: (best.a + best.b + 1) / 2, n: best.n, at, air };
}

/**
 * The pieces of cloth below the waist with skirt in them, and what the drawing says about each: is there a crotch, how far does the piece go on below it
 * (D), is the same cloth on both sides of the line (both), can one see through there (air), is another leg beside it (beyond: a tabard), does it go on into the
 * legs without a border (legs), how sure is the net (sure).
 */
function trouserFacts(P, q, of, J) {
  const { n, w, H } = P, like = (i, g) => { let s = 0; for (const c of GROUPS[g]) s += q[i * N + c]; return s; }, waist = J.waist.y, coloured = i => of[i] >= 0 && P.op[i] && !(P.dark[i] && P.hasLines);
  const mine = i => coloured(i) && (of[i] === 1 || of[i] === 3 || isLegs(of[i])) && ((i / w) | 0) + 0.5 > waist, done = new Uint8Array(n), out = [], C = crotchOf(P, of, Math.floor(waist));
  for (let s = 0; s < n; s++) {
    if (done[s] || of[s] !== 3 || !mine(s)) continue;
    const px = [s];
    done[s] = 1;
    for (let a = 0; a < px.length; a++) for (const j of beside(P, px[a])) if (!done[j] && mine(j) && sameCloth(P, px[a], j)) { done[j] = 1; px.push(j); }
    const S = px.filter(i => of[i] === 3);
    if (px.length < 0.004 * H * H) continue;
    const b = spanOf(P, px), inK = new Set(px), sure = S.reduce((t, i) => t + like(i, 3), 0) / S.length, legs = px.filter(i => isLegs(of[i])).length / px.length;
    let D = 0, both = 0, beyond = 0, rows = 0, air = 0;
    if (C) {
      D = (b.y1 + 1 - C.y) / Math.max(1, b.y1 + 1 - waist);
      for (let y = C.y; y <= b.y1; y++) {
        const c = C.at.get(y);
        if (c === undefined) continue;
        rows++;
        const k = [0, 0], same = [0, 0], other = [0, 0];
        for (let x = P.x0; x <= P.x1; x++) { const i = y * w + x, t = x + 0.5 < c ? 0 : 1; if (!coloured(i)) continue; if (inK.has(i)) k[t]++; else if (of[i] === 3 || isLegs(of[i]) || of[i] === 1) { if (sameCloth(P, i, px[px.length >> 1])) same[t]++; else other[t]++; } }
        if (k[0] + same[0] > 1 && k[1] + same[1] > 1) { both++; if (C.air.has(y)) air++; }
        const t = k[0] > k[1] ? 0 : 1; if (other[t] > 0.25 * k[t]) beyond++;
      }
    }
    out.push({ px, S, H, sure, legs, D, both: rows ? both / rows : 0, beyond: rows ? beyond / rows : 0, air: rows ? air / rows : 0, rows, low: (b.y1 - waist) / (P.y1 + 1 - waist), b, C });
  }
  return out;
}

/**
 * What the net took for a skirt and is trousers (changes of and q): above the crotch the hips go to the body, below it each leg gets its side of
 * the line between them. J: the joints as the net sees them → { line: the row where the hips end, C: the crotch }, or null when there is nothing to do
 */
function trousers(P, q, of, J) {
  if (!of.includes(3)) return null;
  const { w, H } = P, like = (i, g) => { let s = 0; for (const c of GROUPS[g]) s += q[i * N + c]; return s; }, all = trouserFacts(P, q, of, J), K = all.filter(k => trouserOdds(k) > (k.C && k.D > 0.2 && k.both > 0.3 ? 0.9 : 0.97));   // (the net knows most trousers by now: only what is quite clear)
  if (!K.length) return null;
  const C = K[0].C, set = new Set(K.flatMap(k => k.px)), real = new Set(all.filter(k => !K.includes(k)).flatMap(k => k.S));
  // bits of it in another shade, too small to judge: they go with what they touch
  for (const a of islands(P, of.map((g, i) => (g === 3 && !set.has(i) && !real.has(i) ? 1 : -1)))) {
    let t = 0, s = 0;
    for (const i of a.px) for (const j of around(P, i, 2)) if (set.has(j)) t++; else if (real.has(j)) s++;
    if (t > s) for (const i of a.px) set.add(i);
  }
  const hip = (J.hip_front.y + J.hip_back.y) / 2, ground = P.y1 + 1, most = hip + 0.12 * (ground - hip), line = Math.round(C ? Math.min(C.y, most) : hip + 0.04 * (ground - hip));
  const low = C && Math.max(...C.at.keys()), side = i => (i % w + 0.5 < (C.at.get(clamp((i / w) | 0, C.y, low)) ?? C.x) ? 0 : 1);
  let left = 0;   // is the near leg on the left of the line? (nearly always)
  if (C) for (let i = 0; i < P.n; i++) if (isLegs(of[i]) && ((i / w) | 0) >= C.y) left += (like(i, 7) - like(i, 8)) * (side(i) ? -1 : 1);
  for (const i of set) {
    const y = (i / w) | 0;
    if (y < line) { of[i] = 1; continue; }
    if (isLegs(of[i]) && like(i, of[i]) > 0.8) continue;
    of[i] = C ? ((side(i) === 0) === (left >= 0) ? 7 : 8) : like(i, 7) >= like(i, 8) ? 7 : 8;
  }
  // from now on nobody calls it a skirt (checkCut, a joint moved by hand)
  const other = i => { let b = of[i] === 3 ? -1 : of[i]; if (b < 0) for (const j of around(P, i, 1)) if (set.has(j) && (b < 0 || like(i, of[j]) > like(i, b))) b = of[j]; return b; }, k = L.skirt - 1;
  for (let i = 0; i < P.n; i++) if (set.has(i) || (P.op[i] && of[i] < 0 && around(P, i, 1).some(j => set.has(j)) && !around(P, i, 1).some(j => of[j] === 3))) {
    const g = other(i), s = q[i * N + k];
    if (g < 0) continue;
    const t = like(i, g), c = GROUPS[g];
    for (const o of c) q[i * N + o] += t > 0.02 ? s * q[i * N + o] / t : s / c.length;
    q[i * N + k] = 0;
  }
  return { line, C };
}
/** how likely that piece is trousers: weights fitted on about 1200 made-up people with skirts, gowns, tabards and every kind of trousers (castFigure, `baggy`), checked on as many others */
function trouserOdds(k) {
  const D = clamp(k.C ? k.D : 0, 0, 1), on = D > 0.2 ? 1 : 0;
  return 1 / (1 + Math.exp(-ODDS.reduce((s, c, j) => s + c * [1, k.sure, Math.max(0, k.sure - 0.85), k.legs, D, k.both * on, k.beyond, k.air * on, k.low, k.C ? 1 : 0, k.C ? k.C.n / k.H : 0, D * k.both * (1 - k.beyond)][j], 0)));
}
const ODDS = [1.3, -6.46, -6.71, 2.79, 1.13, 1.43, -1.14, 0.76, 3.87, -0.64, 0.12, 1.6];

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
  const M = seenIn(P), B = P.hasLines && bladeOf(M);
  if (!B) return M;
  const { w, n } = P, Q = seenIn(look(without(P, B))), lab = Q.lab, rest = [...Array(n).keys()].filter(i => lab[i] === L.held), also = [...Array(n).keys()].filter(i => lab[i] === L.held_front), from = h => (h && rest.length ? Math.min(...rest.map(i => Math.hypot(i % w + 0.5 - h.x, ((i / w) | 0) + 0.5 - h.y))) : Infinity);
  // the far hand holds something too: a thing of some size that begins there. Else what is still called that is a bit of something beside the blade
  const two = rest.length > 0.006 * P.H * P.H && from(Q.J.hand_back) < 0.12 * P.H && Math.max(...rest.map(i => Math.hypot(i % w + 0.5 - Q.J.hand_back.x, ((i / w) | 0) + 0.5 - Q.J.hand_back.y))) > 0.2 * P.H, id = two ? "held_front" : "held";
  const net = lab.slice();
  if (!two) for (const i of [...rest, ...also]) { let b = L.torso; for (let c = 0; c < N; c++) if (c !== L.held - 1 && c !== L.held_front - 1 && c !== L.cape - 1 && Q.q[i * N + c] > Q.q[i * N + b - 1]) b = c + 1; lab[i] = b; }
  for (let i = 0; i < n; i++) if (B.on[i]) lab[i] = L[id]; else if (P.op[i] && !lab[i]) lab[i] = around(P, i, 2).some(j => B.on[j]) || M.lab[i] === L.held ? L[id] : M.lab[i];
  const was = lab.slice();
  tidy(P, lab, Math.max(3, Math.round(0.0004 * P.H * P.H)));
  if (B.fist && Math.hypot(B.fist.x - Q.J.hand_front.x, B.fist.y - Q.J.hand_front.y) > 0.03 * P.H) { Q.J.hand_front = pt(B.fist.x, B.fist.y); for (const i of B.fist.px) lab[i] = L.arm_front_lower; }
  cleanBlade(P, lab, was, L[id], B.on); cleanArm(P, lab, Q.J, L[id]);
  const ruled = new Uint8Array(n);   // (what a rule decided against the net)
  for (let i = 0; i < n; i++) { B.on[i] = lab[i] === L[id] ? 1 : 0; ruled[i] = lab[i] !== net[i] ? 1 : 0; }
  Q.J[id] = { ...Q.J.hand_front }; Q.blade = { on: B.on, id, ruled }; Q.ground = P.y1 + 1;
  if (id === "held") Q.held = { side: "front", px: [...Array(n).keys()].filter(i => B.on[i]) };
  return Q;
}
/**
 * The forearm that holds a blade is only the arm: no ends of the sheaths at the hip, which hang down beside it (changes lab). Pieces of other things off the bone and
 * black that is no outline of the arm go to the body, a bit of the guard to the blade.
 */
export function cleanArm(P, lab, J, blade) {
  const { w, n, H, dark } = P, arm = L.arm_front_lower, a = J.elbow_front, b = J.hand_front, t = lineWidth(P), off = new Uint8Array(n);
  if (!a || !b) return;
  const bone = i => segDist(i % w + 0.5, ((i / w) | 0) + 0.5, a, b), all = [...lab.keys()].filter(i => lab[i] === arm), list = islands(P, Int16Array.from(lab, (l, i) => (l === arm && !dark[i] ? 1 : -1))).map(e => e.px);
  // the hand: the piece the hand is in, or the nearest
  const at = px => Math.min(...px.map(i => Math.hypot(i % w + 0.5 - b.x, ((i / w) | 0) + 0.5 - b.y))), main = list.sort((p, q) => at(p) - at(q) || q.length - p.length)[0];
  if (!main) return;
  for (const px of list) if (px !== main) {
    if (px.length < 0.15 * main.length && px.some(i => around(P, i, 1).some(j => lab[j] === blade && !dark[j]))) for (const i of px) lab[i] = blade;
    else if (2 * px.filter(i => bone(i) > 0.07 * H).length > px.length) for (const i of px) off[i] = 1;
  }
  // (a bit of the "grip" behind the fist that hangs on such a piece, and not on the sword, is one more end of a sheath)
  for (const { px } of islands(P, Int16Array.from(lab, l => (l === blade ? 1 : -1))).sort((p, q) => q.px.length - p.px.length).slice(1)) if (px.some(i => around(P, i, 1).some(j => off[j] && !dark[j]))) for (const i of px) off[i] = 1;
  for (const i of all) if (dark[i] && bone(i) > 0.06 * H && !around(P, i, t).some(j => lab[j] === arm && !dark[j] && !off[j])) off[i] = 1;
  if (!lab.includes(L.torso)) return;
  // (and the ends of its lines that are left over)
  for (let round = 0; round < 3; round++) for (const i of all) if (!off[i] && dark[i] && bone(i) > 0.04 * H && around(P, i, 1).some(j => off[j]) && beside(P, i).filter(j => lab[j] === arm && !off[j]).length < 2) off[i] = 1;
  for (let i = 0; i < n; i++) if (off[i]) lab[i] = L.torso;
}
/** the blade is only the blade: no specks of cloth beside it that were too small for a part (was: the labels before that), no ends of the lines it lies on (changes lab) */
function cleanBlade(P, lab, was, blade, on) {
  const { n, dark } = P, next = i => { const c = new Map(); for (const j of around(P, i, 1)) if (lab[j] && lab[j] !== blade) c.set(lab[j], (c.get(lab[j]) || 0) + 1); return [...c].sort((p, q) => q[1] - p[1])[0]?.[0]; };
  for (let i = 0; i < n; i++) if (lab[i] === blade && !on[i] && !dark[i] && was[i] && was[i] !== blade) lab[i] = next(i) || was[i];
  for (let round = 0; round < 3; round++) {
    const list = [];
    for (let i = 0; i < n; i++) if (lab[i] === blade && dark[i] && beside(P, i).filter(j => lab[j] === blade).length < 2 && beside(P, i).some(j => lab[j] && lab[j] !== blade) && !around(P, i, 1).some(j => lab[j] === L.arm_front_lower)) { const to = next(i); if (to) list.push([i, to]); }
    for (const [i, l] of list) lab[i] = l;
  }
}
/** the figure without the blade: what it lies on goes on under it, beside the figure there is nothing */
function without(P, B) {
  const { w, h, n, rgba } = P, out = new Uint8ClampedArray(rgba), reach = Math.round(0.14 * P.H);
  for (let i = 0; i < n; i++) if (B.on[i]) {
    const x = i % w, y = (i / w) | 0, hit = [1, -1].map(s => { for (let t = 1; t <= reach; t++) { const a = Math.round(x - s * t * B.uy), b = Math.round(y + s * t * B.ux), k = b * w + a; if (a < 0 || b < 0 || a >= w || b >= h || (!P.op[k] && !B.on[k])) return null; if (!B.on[k]) return { k, t }; } return null; });
    if (!hit[0] || !hit[1]) { out.fill(0, i * 4, i * 4 + 4); continue; }
    const k = (hit[0].t <= hit[1].t ? hit[0] : hit[1]).k;
    out.set(rgba.subarray(k * 4, k * 4 + 4), i * 4);
  }
  return { rgba: out, w, h };
}

/**
 * A blade in the near hand: a long narrow run of bright metal (or of one strong colour) whose line goes through the hand, slanting, over or past other parts. With its
 * guard, the end of the grip on the other side of the fist, and its outline. A belt is level, a leg is upright, a sheathed sword doesn't point at the hand.
 * → { on: its pixels, ux, uy: the way from the hand to the tip, fist: { x, y, px } if one sees its skin } or null
 */
function bladeOf({ P, lab, see, J }) {
  const { w, n, rgba, H, op, dark } = P, hand = J.hand_front || see.joints.hand_front, elbow = see.joints.elbow_front, lit = i => op[i] && !dark[i], top = i => Math.max(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]), metal = i => { const m = top(i); return m > 80 && (m - Math.min(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2])) / m < 0.24; };
  const grow = (s, done, ok) => { const px = [s]; done[s] = 1; for (let a = 0; a < px.length; a++) for (const j of around(P, px[a], 1)) if (!done[j] && lit(j) && ok(px[a], j)) { done[j] = 1; px.push(j); } return px; };
  const kind = l => (l === L.torso ? "torso" : l === L.skirt ? "skirt" : l === L.held || l === L.held_front ? "held" : /^(leg|foot)_front/.test(SLICE_PARTS[l - 1]?.id) ? "near" : /^(leg|foot)_back/.test(SLICE_PARTS[l - 1]?.id) ? "far" : "no");
  const done = new Uint8Array(n);
  let best = null;
  for (let s = 0; s < n; s++) {
    if (done[s] || !lit(s)) continue;
    const m = metal(s), px = grow(s, done, (i, j) => (m ? metal(j) : !metal(j) && sameCloth(P, i, j)));
    if (px.length < 8) continue;
    const { mx, my, ux, uy } = axisOf(P, px), bins = new Map();
    let lo = Infinity, hi = -Infinity;
    for (const i of px) { const x = i % w + 0.5 - mx, y = ((i / w) | 0) + 0.5 - my, t = x * ux + y * uy, o = y * ux - x * uy, e = bins.get(Math.round(t)) || [o, o]; lo = Math.min(lo, t); hi = Math.max(hi, t); bins.set(Math.round(t), [Math.min(e[0], o), Math.max(e[1], o)]); }
    const len = hi - lo + 1, wide = [...bins.values()].map(e => e[1] - e[0] + 1).sort((a, b) => a - b)[bins.size >> 1];
    if (len < 0.15 * H || len < 4.2 * wide || wide > Math.max(2.6, 0.06 * H)) continue;
    // from the hand to the far end
    const d = e => Math.hypot(mx + ux * e - hand.x, my + uy * e - hand.y), near = d(lo) < d(hi) ? lo : hi, f = near === lo ? 1 : -1, vx = ux * f, vy = uy * f, slant = Math.abs(Math.atan2(vy, Math.abs(vx))) * 180 / Math.PI, off = Math.abs((hand.y - my) * ux - (hand.x - mx) * uy);
    if (d(near) > 0.18 * H || off > 0.05 * H || slant < 8 || slant > 78) continue;
    const c = {};
    for (const i of px) { const k = kind(lab[i]); c[k] = (c[k] || 0) + 1 / px.length; }
    // it crosses something: pieces of it are in two parts, at least one of them a leg (or the rest of it is already in the hand)
    const parts = Object.entries(c).filter(([k, v]) => k !== "no" && v >= 0.1).map(([k]) => k);
    // (or it is so narrow and straight and points at the hand so well that it can't be anything else on one leg; nothing like it is in the far hand)
    const sure = m && len > 8 * wide && off <= 0.035 * H && slant > 14 && slant < 70, other = J.hand_back;
    if ((c.no || 0) > 0.35 || !parts.some(k => k === "near" || k === "far" || k === "held") || (parts.length < 2 && !sure)) continue;
    if (other && (c.held || 0) > 0.5 && Math.hypot(mx + ux * near - other.x, my + uy * near - other.y) < d(near) && Math.abs((other.y - my) * ux - (other.x - mx) * uy) < 0.05 * H) continue;
    const v = len * (m ? 1.2 : 1) / wide;
    if (!best || v > best.v) best = { v, m, px, len, x: mx, y: my, ux: vx, uy: vy, start: (mx + ux * near - hand.x) * vx + (my + uy * near - hand.y) * vy, wide };
  }
  if (!best) return null;
  const on = new Uint8Array(n), { ux, uy, start } = best;
  for (const i of best.px) on[i] = 1;
  // its other shades: whole pieces that lie along it
  { const seen = on.slice(), room = best.wide / 2 + Math.max(2, 0.075 * H), list = [], mid = spanOf(P, best.px), along = i => (i % w + 0.5 - mid.cx) * ux + (((i / w) | 0) + 0.5 - mid.cy) * uy, beside0 = i => Math.abs((((i / w) | 0) + 0.5 - mid.cy) * ux - (i % w + 0.5 - mid.cx) * uy);
    for (let s = 0; s < n; s++) if (!seen[s] && lit(s)) list.push(grow(s, seen, (i, j) => !on[j] && sameCloth(P, i, j)));
    // (a strong colour that the clothes have too is cloth beside the steel)
    const worn = new Map(), cloth = px => best.m && 2 * px.filter(i => !metal(i) && top(i) > 80 && worn.get(P.key[i]) > 2).length > px.length;
    for (let i = 0; i < n; i++) if (lit(i) && beside0(i) > room) worn.set(P.key[i], (worn.get(P.key[i]) || 0) + 1);
    for (let round = 0; round < 2; round++) for (const px of list) if (!on[px[0]] && px.length > 1 && !cloth(px) && px.filter(i => beside(P, i).some(j => on[j])).length >= 0.25 * px.length && px.filter(i => beside0(i) <= room && Math.abs(along(i)) <= 0.6 * best.len + 1).length >= 0.9 * px.length) for (const i of px) on[i] = 1; }
  // the guard (small things of their own where the blade begins) and the end of the grip behind the fist; not the hand itself and not the sleeve
  const skin = new Map();
  for (let i = 0; i < n; i++) if (lit(i) && !on[i] && lab[i] === L.arm_front_lower && Math.hypot(i % w + 0.5 - hand.x, ((i / w) | 0) + 0.5 - hand.y) < 0.05 * H) skin.set(P.key[i], (skin.get(P.key[i]) || 0) + 1);
  const own = [...skin].sort((a, b) => b[1] - a[1])[0], handAt = own ? P.key.indexOf(own[0]) : -1, seen = new Uint8Array(n), bare = i => { const r = rgba[i * 4], g = rgba[i * 4 + 1], b = rgba[i * 4 + 2]; return r > 150 && r > g && g > b && (r - b) / r > 0.14 && (r - b) / r < 0.46 && g / r > 0.62; };
  let fist = null;
  for (let s = 0; s < n; s++) {
    if (seen[s] || !lit(s) || on[s]) continue;
    const px = grow(s, seen, (i, j) => !on[j] && sameCloth(P, i, j));
    // skin on the line of the sword just before the blade: that is the fist, wherever the net thought the hand was
    if (px.length > 1 && px.length < 0.02 * H * H && 2 * px.filter(bare).length > px.length) { const q = spanOf(P, px), t = (q.cx - hand.x) * ux + (q.cy - hand.y) * uy - start, o = Math.abs((q.cy - best.y) * ux - (q.cx - best.x) * uy); if (o < 0.06 * H && t < 1 && t > -0.2 * H && (!fist || t > fist.t)) fist = { t, x: q.cx, y: q.cy, px }; continue; }
    if (px.length > 0.005 * H * H || (handAt >= 0 && px.some(i => sameCloth(P, i, handAt)))) continue;
    const q = spanOf(P, px), t = (q.cx - hand.x) * ux + (q.cy - hand.y) * uy, o = Math.abs((q.cy - hand.y) * ux - (q.cx - hand.x) * uy), touch = px.some(i => around(P, i, 2).some(j => on[j])), arm = segDist(q.cx, q.cy, elbow, hand);
    if (o <= 0.045 * H && ((t > 0.02 * H && t < start + 0.03 * H && touch) || (t < -0.05 * H && t > -0.2 * H && arm > 0.05 * H && [L.arm_front_lower, L.cape, L.held].includes(lab[px[0]])))) for (const i of px) on[i] = 1;
  }
  // its outline
  let edge = [...Array(n).keys()].filter(i => on[i]);
  for (let t = lineWidth(P); t > 0; t--) { const next = []; for (const i of edge) for (const j of t === lineWidth(P) ? around(P, i, 1) : beside(P, i)) if (!on[j] && op[j] && dark[j]) { on[j] = 1; next.push(j); } edge = next; }
  return { on, ux, uy, fist };
}

/** everything the net and the lines say about one picture */
function seenIn(P) {
  const see = askNet(P), q = settle(P, see.p, N), M = { P, see, q, of: grouped(P, q), ground: P.y1 + 1 };
  M.robe = false;
  M.trousers = trousers(P, q, M.of, see.joints);
  belt(P, M.of, see.joints.waist.y);
  const J = Object.fromEntries(SEER_JOINTS.map(id => [id, { x: clamp(see.joints[id].x, 0, P.w - 1), y: clamp(see.joints[id].y, 0, P.h - 1) }]));
  M.lab = labelled(M, J, true);
  M.hair = letHairDown(P, M.lab, J);
  if (hairBack(P, M.lab) && !M.lab.includes(L.cape)) M.hair = false;
  M.J = jointsOf(M, J);
  const put = onlyInHand(P, M.lab, M.J);
  M.near = oneThing(M.lab);   // (the net knows which hand it is in: a long blade comes close to the other one too)
  if (put || M.near) { M.held = undefined; M.J = jointsOf(M, J); }
  if (!M.robe) { legJoints(P, M.lab, M.J); hipCorners(P, M.lab, M.J); threeParts(P, M.lab, M.J); tidy(P, M.lab, Math.max(3, Math.round(0.0004 * P.H * P.H))); }
  return M;
}

/** groups → parts of every pixel. J: the joints; move: they may be moved to where the limb is really cut */
function labelled(M, J, move = false) {
  const { P, q, of } = M, { n, w, H } = P, out = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (of[i] >= 0 && GROUPS[of[i]].length < 2) out[i] = GROUPS[of[i]][0] + 1;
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
  thickLines(P, out);
  // (the hips end at the crotch, their outline too)
  if (M.trousers) for (let round = 0; round < 4; round++) for (let i = M.trousers.line * w; i < n; i++) if (P.dark[i] && out[i] === L.torso) { const c = new Map(); for (const j of around(P, i, 1)) if (out[j] && out[j] !== L.torso) c.set(out[j], (c.get(out[j]) || 0) + 1); const to = [...c].sort((a, b) => b[1] - a[1])[0]; if (to) out[i] = to[0]; }
  tidy(P, out, Math.max(4, Math.round(0.0015 * H * H)));
  return out;
}

/** how thick the outline is drawn (1, 2, 3 … pixels): what the rim of the picture says */
function lineWidth(P) {
  const { w, h, op, dark } = P, c = [0, 0, 0, 0, 0, 0];
  if (P.hasLines) for (let y = 0; y < h; y++) for (const s of [1, -1]) { let x = s > 0 ? P.x0 : P.x1, k = 0; while (x >= 0 && x < w && !op[y * w + x]) x += s; while (x >= 0 && x < w && dark[y * w + x]) { k++; x += s; } if (k) c[Math.min(k, 5)]++; }
  const all = c.reduce((a, b) => a + b, 0);
  let sum = 0, k = 1;
  while (k < 4 && (sum += c[k]) < 0.5 * all) k++;
  return k;
}
/** a thick line between two parts is the outline of the one in front, all of it: else a black seam shows when they come apart (changes out) */
function thickLines(P, out) {
  const t = lineWidth(P);
  if (t < 2) return;
  const inside = i => !around(P, i, t).some(j => !P.op[j]);
  for (let round = 1; round < t + 1; round++) {
    const next = [];
    for (let i = 0; i < P.n; i++) if (P.dark[i] && out[i] && inside(i)) { let l = out[i]; for (const j of beside(P, i)) if (P.dark[j] && out[j] && ZL[out[j]] > ZL[l] && around(P, i, t).some(k => out[k] === out[j] && !P.dark[k])) l = out[j]; if (l !== out[i]) next.push([i, l]); }
    if (!next.length) return;
    for (const [i, l] of next) out[i] = l;
  }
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

/**
 * A ponytail that hangs in the air is hair and goes with the head: cut off it would come apart from the rest in every quick move. It touches the head, lies against the body
 * in few of its rows, and has the colours of the hair. (Hair on the back does that in nearly all of them, so do the ends of a scarf; a cape doesn't touch the head.)
 * → has anything changed? (changes lab)
 */
function hairBack(P, lab) {
  const { w, H, dark, rgba } = P, off = [L.head, L.cape, L.held, L.held_front, 0];
  let changed = false;
  if (!lab.includes(L.cape)) return false;
  for (const { px } of islands(P, Int8Array.from(lab, l => (l === L.cape ? 1 : -1)))) {
    const rows = new Set(), at = new Set();
    let head = 0;
    for (const i of px) { let h = 0; rows.add((i / w) | 0); for (const j of around(P, i, 2)) if (lab[j] === L.head) h = 1; else if (!off.includes(lab[j])) at.add((i / w) | 0); head += h; }
    if (head < 0.03 * H || at.size > 0.35 * rows.size) continue;
    // (the colours of the head: those that are there more than once)
    const c = new Map(), rgb = i => [rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]], lit = px.filter(i => !dark[i]);
    for (let i = 0; i < P.n; i++) if (lab[i] === L.head && !dark[i]) { const k = P.key[i], q = c.get(k); if (q) q.n++; else c.set(k, { n: 1, c: rgb(i) }); }
    const pal = [...c.values()].filter(q => q.n > 1).map(q => q.c), like = lit.filter(i => { const a = rgb(i); return pal.some(b => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) < 40); }).length;
    if (like < 0.7 * lit.length) continue;
    for (const i of px) lab[i] = L.head;
    changed = true;
  }
  return changed;
}
/** one thing alone is `held`, whichever hand it is in (the net calls what the near hand holds held_front, always). → has anything changed? (changes lab) */
function oneThing(lab) {
  if (lab.includes(L.held) || !lab.includes(L.held_front)) return false;
  for (let i = 0; i < lab.length; i++) if (lab[i] === L.held_front) lab[i] = L.held;
  return true;
}
/**
 * What is held touches a hand, or it is nothing that is held: a strand of hair, the tail of a coat (changes lab). Such a piece goes to the part beside it that has its colours.
 * → has anything changed?
 */
const onlyInHand = (P, lab, J) => [L.held, L.held_front].map(l => putRight(P, lab, J, l)).some(Boolean);
function putRight(P, lab, J, held) {
  const { w, n, H, dark } = P, body = [L.head, L.torso, L.cape, L.skirt], hands = ["front", "back"].map(s => J[`hand_${s}`] && { ...J[`hand_${s}`], arm: L[`arm_${s}_lower`] }).filter(Boolean);
  let changed = false;
  if (!hands.length || !lab.includes(held)) return false;
  // (the biggest first: a small bit beside something that is held belongs to it)
  const keep = [], all = islands(P, Int16Array.from(lab, l => (l === held ? 1 : -1))).sort((a, b) => b.px.length - a.px.length);
  for (const { px } of all) {
    const on = new Set(px), from = Math.min(...hands.map(h => Math.min(...px.map(i => Math.hypot(i % w + 0.5 - h.x, ((i / w) | 0) + 0.5 - h.y))))) / H, touch = new Map();
    for (const i of px) { const seen = new Set(); for (const j of around(P, i, 2)) if (lab[j] && !on.has(j)) seen.add(lab[j]); for (const l of seen) touch.set(l, (touch.get(l) || 0) + 1); }
    // how much of it has a colour that the part beside it has, not far away
    const lit = px.filter(i => !dark[i]), box = spanOf(P, px), alike = l => { const some = []; for (let y = Math.max(0, Math.floor(box.y0 - 0.12 * H)); y <= Math.min(P.h - 1, box.y1 + 0.12 * H); y++) for (let x = Math.max(0, Math.floor(box.x0 - 0.2 * H)); x <= Math.min(w - 1, box.x1 + 0.2 * H); x++) { const i = y * w + x; if (lab[i] === l && !dark[i]) some.push(i); } const pal = [...new Map(some.map(i => [P.key[i], i])).values()]; return lit.length ? lit.filter(i => pal.some(j => sameCloth(P, i, j))).length / lit.length : 0; };
    const near = hands.some(h => touch.has(h.arm)) ? from <= 0.15 : from <= 0.05, cloth = body.filter(l => (touch.get(l) || 0) >= 0.25 * px.length && alike(l) >= 0.75);
    // a stick, a blade: narrow and straight, and its line goes through the hand
    const { pts, mx, my, ux, uy } = axisOf(P, px), t = pts.map(([x, y]) => (x - mx) * ux + (y - my) * uy), o = pts.map(([x, y]) => (y - my) * ux - (x - mx) * uy), ratio = (Math.max(...o) - Math.min(...o)) / Math.max(1, Math.max(...t) - Math.min(...t)), slim = ratio < 0.36, off = Math.min(...hands.map(h => Math.abs((h.y - my) * ux - (h.x - mx) * uy))) / H, stick = from <= 0.3 && ((slim && off <= 0.045) || (ratio < 0.5 && off <= 0.03));
    const beside0 = keep.some(q => q.length > px.length && px.some(i => around(P, i, Math.max(2, Math.round(0.05 * H))).some(j => q.has(j))));
    if (stick || beside0 || (near && (slim || !(from > 0.03 && cloth.length)))) { on.length = px.length; keep.push(on); continue; }
    const to = (near ? cloth : [...touch.keys()]).filter(l => l !== L.held && l !== L.held_front).map(l => [l, (touch.get(l) / px.length) * (0.15 + alike(l)) * (body.includes(l) ? 1 : 0.4)]).sort((a, b) => b[1] - a[1])[0];
    for (const i of px) lab[i] = to ? to[0] : L.head;
    changed = true;
  }
  return changed;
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
  if (M.trousers) for (const s of ["front", "back"]) if (out[`hip_${s}`]) out[`hip_${s}`].y = pt(0, M.trousers.line).y;   // trousers: the thigh turns where it is cut from the hips
  if (box("held_front")) out.held_front = { ...out.hand_front };
  if (box("mantle")) out.mantle = pt((J.neck.x + J.shoulder_front.x) / 2, (J.neck.y + J.shoulder_front.y) / 2);
  if (box("cape")) out.cape = pt((J.neck.x + J.shoulder_front.x) / 2, J.neck.y + 0.06 * (M.ground - J.neck.y));
  if (held) {
    const d = s => Math.min(...held.px.map(i => Math.hypot(i % w + 0.5 - J[`hand_${s}`].x, ((i / w) | 0) + 0.5 - J[`hand_${s}`].y))), side = M.near || d("front") + 0.04 * H < d("back") ? "front" : "back", h = out[`hand_${side}`];
    M.held = { side, px: held.px }; out.held = { ...h };
  }
  return out;
}
/** which pixels of a leg are in which row: { a: first, b: last, c: the middle of the leg there, w: how wide } (c, w: as it would be without what stands in front of it) */
function legRows(P, lab, side) {
  const { w, h } = P, ids = [`leg_${side}_upper`, `leg_${side}_lower`, `foot_${side}`].map(id => L[id]), rows = new Array(h).fill(null);
  for (let y = 0; y < h; y++) {
    let a = -1, b = -1;
    for (let x = 0; x < w; x++) if (ids.includes(lab[y * w + x])) { if (a < 0) a = x; b = x; }
    if (a < 0) continue;
    const z = ZL[ids[0]], over = x => x >= 0 && x < w && lab[y * w + x] && ZL[lab[y * w + x]] > z && !ids.includes(lab[y * w + x]);
    rows[y] = { a, b, c: (a + b + 1) / 2, w: b - a + 1, left: over(a - 1), right: over(b + 1) };
  }
  return rows;
}
/**
 * The three joints of every leg (changes J): the hip on the middle line of the leg, the ankle a fifth of the leg over the sole, the knee half way between them, whatever the clothes show.
 * A knee bends forward only: it is never behind the straight line from hip to ankle.
 */
function legJoints(P, lab, J) {
  const R = { front: legRows(P, lab, "front"), back: legRows(P, lab, "back") }, { H } = P;
  for (const s of ["front", "back"]) {
    const rows = R[s], hip = J[`hip_${s}`], other = R[s === "front" ? "back" : "front"], least = other.findLastIndex(Boolean);
    let sole = rows.findLastIndex(Boolean);
    if (!hip) continue;
    if (sole < 0) continue;   // (can't be seen at all: below)
    // (the foot is behind the other leg: it stands as low as that one)
    if (sole < least - 0.05 * H && rows[sole] && [rows[sole].a, rows[sole].b, (rows[sole].a + rows[sole].b) >> 1].some(x => { const l = lab[(sole + 1) * P.w + x]; return l && ZL[l] > ZL[L[`leg_${s}_upper`]]; })) sole = least;
    // partly behind something: as wide as the other leg there, the edge that can be seen is right
    const mid = r => { const q = rows[r]; if (!q) return null; const o = other[r], wide = o && !o.left && !o.right ? o.w : 0; return q.left !== q.right && wide > q.w ? (q.left ? q.b + 1 - wide / 2 : q.a + wide / 2) : q.c; };
    const some = (y0, y1) => { const q = []; for (let y = Math.max(0, Math.round(y0)); y <= Math.min(P.h - 1, Math.round(y1)); y++) { const c = mid(y); if (c !== null) q.push(c); } return q.length ? q.sort((a, b) => a - b)[q.length >> 1] : null; };
    const len = sole + 1 - hip.y, ay = Math.round(sole + 1 - Math.max(2, 0.2 * len)), near = [];
    for (let y = ay - Math.max(1, Math.round(0.06 * len)); y <= ay; y++) if (rows[y]) near.push({ y, w: rows[y].w });
    const ankle = { x: near.length ? mid(near.reduce((p, q) => (q.w < p.w ? q : p)).y) : J[`knee_${s}`]?.x ?? hip.x, y: ay }, up = [], q = [];
    for (let y = Math.round(hip.y + 0.06 * len); y <= hip.y + 0.45 * len; y++) { const c = mid(y); if (c !== null) up.push({ y: y + 0.5, c }); }
    // (the middle of the upper rows, and which way it goes; a leg that stands back starts further in front)
    if (up.length) { const my = up.reduce((t, r) => t + r.y, 0) / up.length, mc = up.reduce((t, r) => t + r.c, 0) / up.length, sl = (ankle.x - mc) / Math.max(1, ay - my); q.push(mc + clamp(sl, -0.6, 0.6) * (hip.y - my)); }
    // (inside the body, not at its edge)
    let bl = P.w, br = -1;
    const trunk = [L.torso, L.skirt, L[`leg_${s}_upper`]], in0 = 0.035 * H;
    for (let y = Math.max(0, Math.round(hip.y - 0.07 * H)); y <= hip.y; y++) for (let x = 0; x < P.w; x++) { const l = lab[y * P.w + x]; if (trunk.includes(l)) { if (x < bl) bl = x; if (x > br) br = x; } else if ((l === L.arm_front_upper || l === L.arm_front_lower) && x < bl) bl = x; }   // (the near arm hides the back of the body)
    let x0 = q.length ? clamp(q[0], hip.x - 0.07 * H, hip.x + 0.07 * H) : hip.x;
    if (br - bl > 2 * in0 + 1) x0 = clamp(x0, bl + in0, br + 1 - in0);
    const ky = Math.round((hip.y + ay) / 2 + 0.02 * len), kx = some(ky - 0.03 * len, ky + 0.03 * len);
    // a far foot that can hardly be seen is a whole one behind the near foot: the ankle where that fits best
    const front = s === "back" && J.ankle_front;
    if (front) {
      const mine = [L.leg_back_upper, L.leg_back_lower, L.foot_back], near = [], at = (x, y) => (x >= 0 && x < P.w && y < P.h ? lab[y * P.w + x] : 0);
      let seen = 0;
      for (let y = Math.floor(front.y) + 1; y < P.h; y++) for (let x = 0; x < P.w; x++) { const l = at(x, y); if (l === L.leg_front_lower || l === L.foot_front) near.push([x, y]); else if (mine.includes(l)) seen++; }
      if (seen < 0.45 * near.length) {
        const was = ankle.x;
        let best = 0, bv = -Infinity;
        for (let d = -Math.round(0.15 * H); d <= 0.15 * H; d++) { let v = 0; for (const [x, y] of near) { const l = at(x + d, y); if (l && (mine.includes(l) || ZL[l] > ZL[L.leg_back_upper])) v++; } v = v / near.length - 0.4 * Math.abs(front.x + d - was) / H; if (v > bv) { bv = v; best = d; } }
        ankle.x = front.x + best; ankle.y = front.y;
      }
    }
    const A = (J[`hip_${s}`] = pt(x0, hip.y)), E = (J[`ankle_${s}`] = pt(ankle.x, ankle.y)), K = pt(0, ky), line = A.x + (E.x - A.x) * (K.y - A.y) / Math.max(1, E.y - A.y);
    K.x = pt(Math.min(line + (rows[ky] && !rows[ky].left && !rows[ky].right ? 0.1 : 0.04) * len, Math.max(line, kx ?? line)), 0).x; if (K.x < line) K.x++;   // (half hidden: rather straight; never behind the line)
    J[`knee_${s}`] = K;
  }
  for (const [s, o] of [["back", "front"], ["front", "back"]]) if (J[`hip_${s}`] && !J[`ankle_${s}`] && J[`ankle_${o}`]) for (const j of ["hip", "knee", "ankle"]) J[`${j}_${s}`] = { ...J[`${j}_${o}`] };
}
/**
 * Hips and thighs of one cloth: what is outside of the hip joints goes with the thighs, up to the belt. Else two flat corners stay behind when the legs move (changes lab).
 */
function hipCorners(P, lab, J) {
  const { w, H } = P, A = J.hip_front, B = J.hip_back;
  if (!A || !B || B.x - A.x < 0.02 * H) return;
  for (const [s, j, out] of [["front", A, x => x < A.x], ["back", B, x => x > B.x]]) {
    const up = L[`leg_${s}_upper`], px = [], on = new Set(), top = j.y - 0.1 * H, may = i => lab[i] === L.torso && out(i % w + 0.5) && ((i / w) | 0) + 0.5 > top;
    for (let i = w; i < P.n; i++) if (lab[i] === up && !P.dark[i] && may(i - w) && !P.dark[i - w] && sameCloth(P, i, i - w)) { if (!on.has(i - w)) { on.add(i - w); px.push(i - w); } }
    if (px.length < Math.max(2, 0.015 * H)) continue;
    for (let a = 0; a < px.length; a++) for (const k of beside(P, px[a])) if (!on.has(k) && may(k) && !P.dark[k] && sameCloth(P, px[a], k)) { on.add(k); px.push(k); }
    // (a jacket of the same cloth as the trousers has no belt to stop at)
    if (px.some(i => ((i / w) | 0) - 0.5 <= top)) continue;
    // with their outline, as thick as it is
    const below = Math.min(...px.map(i => (i / w) | 0));
    let edge = px;
    for (let t = lineWidth(P); t > 0; t--) { const next = []; for (const i of edge) for (const k of around(P, i, 1)) if (!on.has(k) && P.dark[k] && may(k) && ((k / w) | 0) >= below && !beside(P, k).some(q => lab[q] === L.torso && !P.dark[q] && !on.has(q))) { on.add(k); next.push(k); } edge = next; }
    for (const i of on) lab[i] = up;
  }
}
/** divides the legs into thigh, shin and foot at their joints (changes lab) */
function threeParts(P, lab, J, sides = ["front", "back"]) {
  const { w, n } = P;
  for (const s of sides) {
    const a = J[`hip_${s}`], k = J[`knee_${s}`], e = J[`ankle_${s}`], ids = [`leg_${s}_upper`, `leg_${s}_lower`, `foot_${s}`].map(id => L[id]);
    if (!k || !e) continue;
    const ux = e.x - (a || k).x, uy = e.y - (a || k).y, vx = 0.6 * (e.x - k.x), vy = e.y - k.y;
    // how wide the shin is above the shoe: what sticks out further near the ankle is shoe
    const rows = [], from = e.y - 0.35 * (e.y - k.y);
    for (let y = Math.floor(from); y < e.y; y++) { let p = -1, q = -1; for (let x = 0; x < w; x++) if (ids.includes(lab[y * w + x])) { if (p < 0) p = x; q = x; } if (p >= 0) rows.push(q - p + 1); }
    const half = rows.length ? Math.min(...rows) / 2 + 1 : Infinity;
    // the instep: rows over the ankle that stick out in front, narrower the higher they are and never further than the toes. (A sword across the shin is no shoe)
    const front = y => { for (let x = w - 1; x >= 0; x--) if (ids.includes(lab[y * w + x])) return x + 1; return 0; };
    let tip = 0, step = Math.floor(e.y), edgeR = 0;
    for (let y = Math.floor(e.y) + 1; y < P.h; y++) tip = Math.max(tip, front(y));
    edgeR = front(step) || tip;
    if (edgeR > tip) step = Infinity; else while (step > from) { const r = front(step - 1); if (!r || r > edgeR || r > tip) break; edgeR = r; step--; }
    // a foot turned to us gets wider on both sides: at the back too all of that is foot
    const left = [], edge = y => { for (let x = 0; x < w; x++) if (ids.includes(lab[y * w + x])) return x; return null; };
    for (let y = Math.round(k.y + 0.3 * (e.y - k.y)); y <= k.y + 0.75 * (e.y - k.y); y++) { const x = edge(y); if (x !== null) left.push(x); }
    const back = left.length ? left.sort((p, q) => p - q)[left.length >> 1] : 0;
    let flare = Math.floor(e.y), low = Infinity, toe = 0, heel = w;
    for (let i = 0; i < n; i++) if (ids.includes(lab[i]) && ((i / w) | 0) > e.y) { toe = Math.max(toe, i % w + 1); heel = Math.min(heel, i % w); }
    if (toe - e.x < 1.15 * (e.x - heel)) while (flare > from) { const x = edge(flare - 1); if (x === null || x > back - 1) break; flare--; low = Math.min(low, x); }
    for (let i = 0; i < n; i++) if (ids.includes(lab[i])) { const x = i % w + 0.5, y = ((i / w) | 0) + 0.5; const d = x - (k.x + (e.x - k.x) * (y - k.y) / Math.max(1, e.y - k.y)); if ((low < Infinity && y > flare && x < back && d < 0) || (d > half && y > from + 1 && y > step) || (-d > half + 0.5 && y > e.y - Math.max(1.5, 0.14 * (e.y - k.y)))) { lab[i] = ids[2]; continue; } lab[i] = a && (x - k.x) * ux + (y - k.y) * uy <= 0 ? ids[0] : (x - e.x) * vx + (y - e.y) * vy <= 0 ? ids[1] : ids[2]; }
  }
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
  const out = bodyWith(M, joints), B = M.blade;
  if (!B) return out;
  const keep = !joints || joints[B.id] !== null;
  for (let i = 0; i < out.length; i++) if (B.on[i]) { if (keep) out[i] = L[B.id]; else if (!out[i] || out[i] === L[B.id]) out[i] = L.arm_front_lower; } else if (!out[i] && M.lab[i]) out[i] = M.lab[i];
  if (keep && joints) cleanArm(M.P, out, joints, L[B.id]);
  return out;
}
function bodyWith(M, joints) {
  const { P } = M, { n, w, H } = P, J = { ...EMPTY_JOINTS, ...joints }, moved = id => far(J[id], M.J[id]) > 0.02 * H;
  if (!SLICE_JOINTS.some(j => moved(j.id))) return M.lab.slice();
  // (knees and ankles only say where the leg is divided)
  if (!M.robe && !SLICE_JOINTS.some(j => moved(j.id) && !/^(knee|ankle)_/.test(j.id)) && ["front", "back"].every(s => J[`knee_${s}`] && J[`ankle_${s}`])) { const out = M.lab.slice(); threeParts(P, out, J, ["front", "back"].filter(s => moved(`knee_${s}`) || moved(`ankle_${s}`))); return out; }
  const q = M.q.slice(), gone = (ids, f) => { for (const id of ids) for (let i = 0; i < n; i++) q[i * N + L[id] - 1] *= f(i); };
  const near = (i, list) => { let d = Infinity; for (let k = 1; k < list.length; k++) d = Math.min(d, segDist(i % w + 0.5, ((i / w) | 0) + 0.5, list[k - 1], list[k])); return Math.exp(-((d / (0.08 * H)) ** 2)) + 0.02; };
  for (const limb of LIMBS) {
    const ids = ENDS[limb], parts = [`${limb}_upper`, `${limb}_lower`], foot = b => (limb.startsWith("leg") ? [...b, { x: b.at(-1).x, y: M.ground - 1 }] : b);
    if (!ids.some(moved)) continue;
    const a = ids.map(id => J[id]).filter(Boolean), b = ids.map(id => M.J[id]).filter(Boolean);
    if (!a.length) gone(parts, () => 0); else if (b.length) { const now = foot(a), was = foot(b); gone(parts, i => near(i, now) / near(i, was)); }
  }
  for (const id of ["cape", "held", "held_front", "mantle"]) if (!J[id] && M.J[id] && M.blade?.id !== id) gone([id], () => 0);
  const of = grouped(P, q);
  // the line between head and body, between body and skirt goes up or down with its joint
  for (const [id, up, low] of [["neck", 0, 1], ["waist", 1, 3]]) if (J[id] && M.J[id] && moved(id)) {
    const a = Math.min(J[id].y, M.J[id].y), b = Math.max(J[id].y, M.J[id].y), to = J[id].y > M.J[id].y ? up : low, from = to === up ? low : up;
    if (of.includes(to)) for (let i = 0; i < n; i++) { const y = ((i / w) | 0) + 0.5; if (of[i] === from && y >= a && y <= b) of[i] = to; }
  }
  const out = labelled({ ...M, q, of }, J);
  if (M.hair && J.cape && J.neck) letHairDown(P, out, J);
  hairBack(P, out);
  onlyInHand(P, out, J); oneThing(out);
  if (!M.robe) threeParts(P, out, J);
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
  const { P, q } = M, { w, H, n } = P, NAME = ["头", "躯干", "披风", "裙摆", "手里的东西", "近侧胳膊", "远侧胳膊", "近侧腿", "远侧腿", "近侧手里的东西", "披风前片"], groupOf = new Int8Array(SLICE_PARTS.length + 1);
  GROUPS.forEach((ids, g) => ids.forEach(c => { groupOf[c + 1] = g; }));
  groupOf[L.foot_front] = 7; groupOf[L.foot_back] = 8;
  // (one thing alone is `held`, whichever hand it is in)
  const like = (i, g) => GROUPS[g].reduce((s, c) => s + q[i * N + c], 0) + (alone && g === 4 ? q[i * N + L.held_front - 1] : 0), alone = !labels.includes(L.held_front), mark = new Int32Array(n).fill(-1);
  let open = 0;
  for (let i = 0; i < n; i++) {
    // (the net looked at the figure without the blade: it can't say anything about the blade, nor about what was put right beside it)
    if (!labels[i] || P.dark[i] || ((M.blade?.ruled[i] || M.blade?.on[i]) && groupOf[labels[i]] === groupOf[M.lab[i]])) continue;
    const mine = groupOf[labels[i]], v = like(i, mine);
    let b = -1, bv = 0;
    for (let g = 0; g < GROUPS.length; g++) if (g !== mine && !(alone && g === 9)) { const k = like(i, g); if (k > bv) { bv = k; b = g; } }
    if (v < 0.2 && bv > 0.55) mark[i] = mine * 16 + b; else if (v < 0.5 && b >= 0 && mine !== 4 && mine !== 9) {   // (what is in a hand has been looked at already, onlyInHand)
      mark[i] = 1000 + mine * 16 + b; open++; }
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

export function rigFromLabels(frame, labels, joints, { pics: made = PICS } = {}) {
  const P = look(frame), { w, h, n, H } = P, warnings = [];
  const J = { ...EMPTY_JOINTS, ...(joints || {}) };
  const lab = cleanLabels(frame, labels, joints);
  const better = made >= 2;
  if (P.x1 >= 0 && better) specks(P, lab);
  const count = new Array(SLICE_PARTS.length + 1).fill(0);
  for (let i = 0; i < n; i++) count[lab[i]]++;
  if (P.x1 < 0) return { rig: null, report: { match: 0, warnings: ["站立图是空的"] } };
  const vis = id => { const l = L[id], m = new Uint8Array(n); for (let i = 0; i < n; i++) if (lab[i] === l) m[i] = 1; return m; };
  const masks = {}, has = id => count[L[id]] > 0;
  for (const p of SLICE_PARTS) if (has(p.id)) masks[p.id] = vis(p.id);
  // cloth to the ground, no thighs: a robe (a kilt ends higher, and there are hips under it)
  const robe = Boolean(masks.skirt && !masks.leg_front_upper && !masks.leg_back_upper && boxOf(P, masks.skirt).y1 >= P.y1 - (J.hip_front || J.hip_back ? 0.09 : 0.15) * H);

  // a robe has no feet of its own, its lower legs are the shoes and turn at the ankle: feet painted below one (or a robe painted over the legs) are those shoes
  if (robe && (masks.foot_front || masks.foot_back)) {
    for (const s of ["front", "back"]) {
      const foot = `foot_${s}`, low = `leg_${s}_lower`, knee = J[`knee_${s}`];
      if (masks[foot]) { for (let i = 0; i < n; i++) if (masks[foot][i]) lab[i] = L[low]; count[L[low]] += count[L[foot]]; count[L[foot]] = 0; delete masks[foot]; masks[low] = vis(low); }
      // (a knee up in the cloth is none of a shoe's: then it turns at its top)
      J[`knee_${s}`] = J[`ankle_${s}`] || (knee && masks[low] && knee.y < boxOf(P, masks[low]).y0 - 0.1 * H ? null : knee);
    }
    warnings.push("衣摆到地、没有大腿（长袍）：涂成「脚」的地方当鞋子，和小腿是一个部件");
  }

  if (better && !robe && masks.torso) for (const s of ["back"]) hanging(P, lab, masks, `leg_${s}_upper`, `leg_${s === "back" ? "front" : "back"}_upper`, thickAt => { count[L.torso] += thickAt; count[L[`leg_${s}_upper`]] -= thickAt; });
  const feet = !robe && Boolean(masks.foot_front || masks.foot_back), whole = {};   // (a cut from before there were feet stays as it was)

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
  if (!feet) { delete joint.foot_front; delete joint.foot_back; }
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
    const next = { arm_front_upper: "arm_front_lower", arm_back_upper: "arm_back_lower", leg_front_upper: "leg_front_lower", leg_back_upper: "leg_back_lower", leg_front_lower: "foot_front", leg_back_lower: "foot_back" }[id];
    if (next && joint[next]) return joint[next];
    if (id === "arm_front_lower" && J.hand_front) return J.hand_front;
    if (id === "arm_back_lower" && J.hand_back) return J.hand_back;
    if (id.startsWith("leg")) return { x: joint[id].x, y: ground - 0.06 * H };
    const b = masks[id] && boxOf(P, masks[id]);
    return b ? { x: (b.x0 + b.x1 + 1) / 2, y: b.y1 + 0.5 } : joint[id];
  };
  const rad = {};
  for (const id of ["arm_front_upper", "arm_front_lower", "leg_front_upper", "leg_front_lower"]) if (masks[id]) rad[id] = clamp(limbRadius(P, masks[id], joint[id], endOf(id), 0.06 * H), 0.03 * H, 0.1 * H);
  for (const [b, f] of Object.entries(NEAR_OF)) if (masks[b] || joint[b]) {
    const own = masks[b] ? limbRadius(P, masks[b], joint[b], endOf(b), 0) : 0, nr = rad[f] || 0.06 * H;
    rad[b] = clamp(Math.max(own, nr * 0.85), 0.03 * H, 0.1 * H);
  }

  // what a part may look like where other parts hide it
  const shape = {}, thick = lineWidth(P), own = {};
  let hipLine = () => false;
  // the foot goes up a little under the shin
  for (const s of ["front", "back"]) if (masks[`foot_${s}`]) { const a = joint[`foot_${s}`], r = Math.max(1.2, limbRadius(P, masks[`leg_${s}_lower`] || masks[`foot_${s}`], { x: a.x, y: a.y - 0.05 * H }, a, 0.03 * H)); shape[`foot_${s}`] = (x, y) => Math.hypot(x - a.x, y - a.y) <= r; }
  const capsule = (id, k = 1) => { const a = joint[id], b = endOf(id), r = rad[id] * k; return (x, y) => segDist(x, y, a, b) <= r; };
  for (const id of Object.keys(rad)) if (masks[id] && !/^foot_/.test(id)) shape[id] = capsule(id);
  // above the knee a shin is as wide as it is at its top (an ankle in a wide trouser leg), not as wide as with the shoe
  for (const id of ["leg_front_lower", "leg_back_lower"]) if (masks[id] && shape[id]) {
    const a = joint[id], b = endOf(id), v = { x: a.x + 0.35 * (b.x - a.x), y: a.y + 0.35 * (b.y - a.y) }, r = Math.max(0.025 * H, limbRadius(P, masks[id], a, v, rad[id])), f = shape[id];
    shape[id] = (x, y) => f(x, y) && ((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y) >= 0 || Math.hypot(x - a.x, y - a.y) <= r);
  }
  // thigh and hips of one cloth, without a line between them: the top of the thigh is round and reaches every point of the cut, so there is no hole
  // and no corner when it swings
  for (const id of ["leg_front_upper", "leg_back_upper"]) if (masks[id] && masks.torso && shape[id]) {
    const a = joint[id], d = [];
    for (let i = 0; i < n; i++) if (masks[id][i] && !P.dark[i]) for (const j of beside(P, i)) if (masks.torso[j] && !P.dark[j] && sameCloth(P, i, j)) { d.push(Math.hypot(i % w + 0.5 - a.x, ((i / w) | 0) + 0.5 - a.y)); break; }
    if (d.length < 0.03 * H) continue;
    const r = Math.min(d.sort((x, y) => x - y)[Math.floor(0.95 * (d.length - 1))] + 1 + 0.015 * H, 0.13 * H), f = shape[id];
    shape[id] = (x, y) => f(x, y) || Math.hypot(x - a.x, y - a.y) <= r;
  }
  if (masks.torso) {
    const t = boxOf(P, masks.torso), nk = joint.head || { x: joint.torso.x, y: t.y0 }, sh = joint.arm_front_upper || nk;
    const front = t.x1 + 1, hw = Math.max(0.07 * H, front - joint.torso.x - 1), y0 = nk.y, y1 = joint.torso.y + 0.03 * H, low = masks.skirt || !joint.leg_front_upper ? y1 : Math.min(t.y1 + 1, joint.leg_front_upper.y);
    // (the back of the hips is where it can be seen: beside the belt or at the top of the legs)
    const left = (m, y, r) => { const q = []; for (let b = Math.max(0, Math.floor(y - r)); m && b < Math.min(h, y + r); b++) for (let a = 0; a < w; a++) if (m[b * w + a]) { q.push(a); break; } return q.length ? q.sort((a, b) => a - b)[q.length >> 1] : Infinity; };
    const seen = masks.skirt ? Infinity : Math.min(left(masks.torso, joint.torso.y, 0.04 * H), joint.leg_front_upper ? left(masks.leg_front_upper, joint.leg_front_upper.y, 0.03 * H) : Infinity);
    const back0 = Math.min(sh.x - 0.02 * H, nk.x - 0.04 * H), back1 = Math.max(joint.torso.x - hw, seen === Infinity ? -Infinity : Math.min(seen, joint.torso.x - 0.05 * H));
    // the outline of the hips behind the hand; and the chest is not wider behind the chin than just below it
    hipLine = (x, y) => { const a = Math.floor(y) * w; let k = 0; while (k < w && !masks.torso[a + k]) k++; return y > y1 && y <= low && x >= k - thick && x < k; };
    const right = [...Array(h)].map((_, y) => { for (let x = w - 1; x >= 0; x--) if (masks.torso[y * w + x]) return x + 1; return 0; }), upto = y => { const m = Math.max(...right.slice(Math.floor(y), Math.ceil(y + 0.025 * H))); return m > nk.x ? Math.min(m, front) : front; };
    shape.torso = (x, y) => {
      if (Math.hypot(x - nk.x, y - nk.y) <= 0.06 * H) return true;    // the neck goes up into the head
      if (y > y1 && y <= low) return hipLine(x, y);
      if (y < y0 || y > y1) return false;
      const k = clamp((y - y0) / Math.max(1, y1 - y0), 0, 1), round = y < y0 + 2 ? (y0 + 2 - y) * 1.2 : 0;
      return x >= back0 + (back1 - back0) * k + round && x <= (y < y0 + 0.05 * H ? upto(y) : front);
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
    // (what a hand or an arm hides of it, too)
    const s = boxOf(P, masks.skirt), j = joint.skirt, up = 0.06 * H, pts = [];
    for (let i = 0; i < n; i++) if (masks.skirt[i]) pts.push([i % w + 0.5, ((i / w) | 0) + 0.5]);
    const hull = hullOf(pts);
    // (and where it was cut from the body in the middle of the cloth it goes on a little under the body: it swings by a pixel or two)
    const seam = new Set(), d = Math.max(2, Math.round(0.035 * H));
    for (let i = 0; i < n; i++) if (masks.skirt[i] && !P.dark[i]) for (const k of beside(P, i)) if (masks.torso?.[k] && !P.dark[k] && sameCloth(P, i, k)) { const t = k - i; for (let q = k, c = 0; c < d && q >= 0 && q < n && masks.torso[q]; q += t, c++) seam.add(q); }
    for (const i of seam) own[i] = P.key[i];
    shape.skirt = (x, y) => seam.has(Math.floor(y) * w + Math.floor(x)) || inHull(hull, x, y) || (x >= s.x0 && x <= s.x1 + 1 && y >= s.y0 - up && y <= j.y + 2) || false;
  }
  if (masks.head && !robe) { const b = boxOf(P, masks.head); shape.head = (x, y) => y <= b.y1 + 1 && Math.hypot(x - joint.head.x, y - joint.head.y) <= 0.08 * H; }

  for (const id of ["held", "held_front"]) if (masks[id]) shape[id] = heldShape(P, masks[id]);
  // the far hand sticks out of a robe: its sleeve goes on a bit behind the robe
  if (robe && masks.arm_back_lower) {
    const m = masks.arm_back_lower, reach = Math.round(0.12 * H);
    shape.arm_back_lower = (x, y) => { const i = Math.floor(y) * w + Math.floor(x); for (let k = 1; k <= reach && Math.floor(x) + k < w; k++) if (m[i + k] && !P.dark[i + k]) return true; return false; };
  }

  // the far arm: where a strip of it can be seen along most of the bone, what the body hides is that strip going on sideways (sleeve, cuff and
  // hand stay where they are drawn); a copy of the near arm would put a second cuff and a second hand beside them
  const across = {};
  for (const id of ["arm_back_upper", "arm_back_lower"]) if (masks[id] && !robe) {
    const a = joint[id], b = endOf(id), l = Math.hypot(b.x - a.x, b.y - a.y), on = new Set();
    if (l < 2) continue;
    for (let i = 0; i < n; i++) if (masks[id][i] && !P.dark[i] && !nearInk(P, i)) { const t = Math.round(((i % w + 0.5 - a.x) * (b.x - a.x) + (((i / w) | 0) + 0.5 - a.y) * (b.y - a.y)) / l); if (t >= 0 && t <= l) on.add(t); }
    // (of a forearm one must see the sleeve too, and not a black one: else only the hand sticks out, and the sleeve would be skin)
    let ink = 0, all = 0;
    for (let i = 0; i < n; i++) if (masks[id][i] && !P.dark[i]) { all++; if (nearInk(P, i)) ink++; }
    if (on.size >= 0.55 * l && (id === "arm_back_upper" || (ink < 0.25 * all && [...on].filter(t => t <= 0.4 * l).length >= Math.max(3, 0.2 * l)))) across[id] = [(b.y - a.y) / l, (a.x - b.x) / l];
  }

  // the near arm goes on under the cloth that lies over it. Nothing of the upper arm can be seen: the sleeve is what one sees next to the elbow, else it is like the body
  const under = masks.mantle && joint.arm_front_upper === undefined && J.shoulder_front ? { x: +J.shoulder_front.x, y: +J.shoulder_front.y } : joint.arm_front_upper;
  let sleeve = null;
  if (masks.mantle && !masks.arm_front_upper && masks.arm_front_lower && under && joint.arm_front_lower) {
    const a = (joint.arm_front_upper = under), e = joint.arm_front_lower, r = clamp(rad.arm_front_lower || 0.05 * H, 0.035 * H, 0.06 * H), h0 = J.hand_front || endOf("arm_front_lower"), l = Math.hypot(h0.x - e.x, h0.y - e.y) || 1, src = new Uint8Array(n);
    for (let i = 0; i < n; i++) if (masks.arm_front_lower[i] && !P.dark[i] && ((i % w + 0.5 - e.x) * (h0.x - e.x) + (((i / w) | 0) + 0.5 - e.y) * (h0.y - e.y)) / l < 0.5 * l) src[i] = 1;
    const c = src.filter(v => v).length > 3 ? mainColor(P, src) : masks.torso && mainColor(P, masks.torso);
    sleeve = { a, e, r, c: c || P.line };
  }

  const dark = darker(P, 0.72), pics = {};
  const picture = (m, id, like = null) => {
    const z = zOf(id), add = new Uint8Array(n), f = shape[id];
    if (like) for (let i = 0; i < n; i++) add[i] = !m[i] && like[i] ? 1 : 0;
    else if (f) for (let i = 0; i < n; i++) if (lab[i] && !m[i] && zs[lab[i]] > z && f(i % w + 0.5, ((i / w) | 0) + 0.5)) add[i] = 1;
    const a = joint[id], b = endOf(id), l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const flow = across[id] ? across[id] : /^held/.test(id) ? shape[id].along : id === "torso" || id === "head" ? [1, 0] : id === "cape" || id === "skirt" ? [0, 1] : [(b.x - a.x) / l, (b.y - a.y) / l];
    if (!like && (across[id] || SEAM[id])) { keepJoined(P, m, add); like = hiddenColors(P, m, add, flow, masks[SEAM[id]], !across[id]); }
    const pic = pictureOf(P, m, add, { flow, like, share: id === "cape" ? 0.12 : id === "torso" ? 0.05 : 0.03, shade: id === "torso" ? dark : null });
    if (like && (across[id] || SEAM[id])) rims(P, pic, m, add, like, thick, id === "arm_back_lower" ? pics.arm_back_upper : null);
    return pic;
  };
  /** the near limb again, darker, turned like the far one, at the far one's joint */
  const copyOf = (id, f) => {
    const dir = q => { const a = joint[q], e = endOf(q); return Math.atan2(e.y - a.y, e.x - a.x) * 180 / Math.PI; };
    return turnedCopy(P, /^arm_/.test(f) ? bareArm(P, pics[f], joint[f], endOf(f), thick) : pics[f], { from: joint[f], to: joint[id], angle: masks[id] && !/^foot_/.test(id) ? Math.round(dir(id) - dir(f)) : 0, shade: dark, may: i => lab[i] && zs[lab[i]] > zOf(id) });
  };
  for (const p of SLICE_PARTS) if (masks[p.id] && !NEAR_OF[p.id] && !(feet && /^(leg|foot)_/.test(p.id))) pics[p.id] = picture(masks[p.id], p.id);
  if (sleeve) {
    const on = i => lab[i] && zs[lab[i]] > Z.arm_front_upper && segDist(i % w + 0.5, ((i / w) | 0) + 0.5, sleeve.a, sleeve.e) <= sleeve.r, pic = new Uint32Array(n);
    for (let i = 0; i < n; i++) if (on(i)) pic[i] = beside(P, i).length === 4 && beside(P, i).every(on) ? sleeve.c : P.line;
    if (pic.some(v => v)) pics.arm_front_upper = pic;
  }
  if (pics.skirt) for (const i in own) if (pics.skirt[i]) pics.skirt[i] = own[i];
  if (pics.torso) for (let i = 0; i < n; i++) if (pics.torso[i] && !masks.torso[i] && hipLine(i % w + 0.5, ((i / w) | 0) + 0.5)) pics.torso[i] = P.line;
  if (better && pics.torso && !robe) backOfBody();
  if (pics.torso && masks.head) collar(P, pics.torso, masks, Math.max(2, Math.round(0.04 * H)), better);
  /**
   * A leg with a foot: thigh and shin are drawn as one bent limb (softLegs in rig.js), so they are made as one: what can be seen, and what clothes, hands and the other leg
   * hide of it, as wide as the leg is next to that. Then it is divided at the knee. → { pics: { thigh, shin, foot }, thigh, shin: how much of each can be seen, wide } or null
   */
  function wholeLeg(s) {
    const [U, D, F] = [`leg_${s}_upper`, `leg_${s}_lower`, `foot_${s}`], A = joint[U], K = joint[D], E = joint[F], o = whole.front;
    if (!A || !K || !E) return null;
    if (!masks[U] && !masks[D] && !masks[F]) return s === "back" && o ? { pics: Object.fromEntries([U, D, F].map(id => { const f = NEAR_OF[id], c = o.pics[f] && copyOf(id, f); return [id, c && c.some(v => v) ? c : null]; })) } : null;
    const ids = [U, D, F].map(id => L[id]), z = zOf(U), over = (x, y) => { const l = x >= 0 && x < w && y >= 0 && y < h ? lab[y * w + x] : 0; return l && zs[l] > z && !ids.includes(l); };
    const y0 = Math.max(0, Math.floor(A.y)), y1 = Math.min(h - 1, Math.floor(E.y)), bone = y => (y < K.y ? A.x + (K.x - A.x) * (y - A.y) / Math.max(1, K.y - A.y) : K.x + (E.x - K.x) * (y - K.y) / Math.max(1, E.y - K.y)), rows = [], sure = [];
    for (let y = y0; y <= y1; y++) {
      let a = -1, b = -1;
      for (let x = 0; x < w; x++) if (ids.includes(lab[y * w + x])) { if (a < 0) a = x; b = x; }
      const r = { a, b, left: a >= 0 && over(a - 1, y), right: a >= 0 && over(b + 1, y) };
      rows[y] = r;
      if (a >= 0 && !r.left && !r.right) sure.push({ y, v: (b - a + 1) / 2, off: (a + b + 1) / 2 - bone(y + 0.5) });
    }
    // half the width in every row: where it can be seen that, between such rows in between; nothing to go by: the near leg, or the feet
    const base = sure.length ? null : o ? o.wide : y => Math.max(1.5, 0.04 * H), seenAt = y => { if (base) return base(y); const i = sure.findIndex(r => r.y >= y); if (i === 0) return sure[0].v * (1 + 0.2 * Math.min(1, (sure[0].y - y) / Math.max(1, K.y - A.y))); if (i < 0) return sure.at(-1).v; const p = sure[i - 1], q = sure[i]; return p.v + (q.v - p.v) * (y - p.y) / (q.y - p.y); };
    // (a hidden row is never much thinner than the near leg there: a strip of it that can be seen says nothing about the rest)
    const at = y => (sure.some(r => r.y === y) ? seenAt(y) : Math.max(seenAt(y), o ? 0.75 * o.wide(y) : 0.03 * H));
    // … and how far its middle is beside the bone (up to the hip that goes away)
    const beside0 = y => { if (!sure.length) return 0; const i = sure.findIndex(r => r.y >= y); if (i === 0) return sure[0].off * clamp((y - A.y) / Math.max(1, sure[0].y - A.y), 0, 1); if (i < 0) return sure.at(-1).off; const p = sure[i - 1], q = sure[i]; return p.off + (q.off - p.off) * (y - p.y) / (q.y - p.y); };
    const m = new Uint8Array(n), add = new Uint8Array(n), up = i => (i % w + 0.5 - K.x) * (E.x - A.x) + (((i / w) | 0) + 0.5 - K.y) * (E.y - A.y) <= 0;
    for (let i = 0; i < n; i++) if (lab[i] === ids[0] || lab[i] === ids[1]) m[i] = 1;
    const hide = i => { const l = lab[i]; return l && !ids.includes(l) && zs[l] > (up(i) ? z : zOf(D)); };
    for (let y = y0; y <= y1; y++) {
      const r = rows[y], v = at(y), c = r.a < 0 ? bone(y + 0.5) + beside0(y) : r.left && r.right ? (r.a + r.b + 1) / 2 : r.left ? Math.min(r.a + v, r.b + 1 - v) : r.right ? Math.max(r.b + 1 - v, r.a + v) : (r.a + r.b + 1) / 2;
      for (let x = Math.max(0, Math.floor(c - v)); x <= Math.min(w - 1, Math.ceil(c + v)); x++) if (Math.abs(x + 0.5 - c) <= v && !m[y * w + x] && hide(y * w + x)) add[y * w + x] = 1;
    }
    // (evened: the edge of what is invented doesn't step in and out from row to row)
    if (better) for (const dir of [-1, 1]) { const edge = []; for (let y = y0; y <= y1; y++) { let e = null; for (let x = dir < 0 ? 0 : w - 1; x >= 0 && x < w; x -= dir) if (m[y * w + x] || add[y * w + x]) { e = x; break; } edge[y] = e !== null && add[y * w + e] ? e : null; } for (let y = y0; y <= y1; y++) if (edge[y] !== null) { const q = [-2, -1, 0, 1, 2].map(k => edge[y + k]).filter(v => v !== null && v !== undefined).sort((a, b) => a - b), to = q[q.length >> 1]; for (let x = edge[y]; (to - x) * dir < 0; x -= dir) if (add[y * w + x]) add[y * w + x] = 0; else break; for (let x = edge[y]; (to - x) * dir > 0; x += dir) { const i = y * w + x + dir; if (!m[i] && hide(i)) add[i] = 1; else break; } } }
    // (above the hip: the outline behind a hand)
    for (let y = Math.max(0, Math.floor(A.y - 0.1 * H)); y < y0; y++) { let a = -1, b = -1; for (let x = 0; x < w; x++) if (m[y * w + x]) { if (a < 0) a = x; b = x; } if (a >= 0) for (let k = 1; k <= thick; k++) for (const x of [a - k, b + k]) if ((x < a ? x < A.x - 0.02 * H && s === "front" : x > A.x + 0.02 * H && s === "back") && x >= 0 && x < w && lab[y * w + x] !== L.torso && hide(y * w + x)) add[y * w + x] = 1; }
    // the top: round, so that it covers the cut however the leg turns
    const reach = [];
    for (let i = 0; i < n; i++) if (masks.torso && masks[U]?.[i] && !P.dark[i] && beside(P, i).some(j => masks.torso[j] && !P.dark[j] && sameCloth(P, i, j))) reach.push(Math.hypot(i % w + 0.5 - A.x, ((i / w) | 0) + 0.5 - A.y));
    const far1 = reach.length >= 0.03 * H ? reach.sort((a, b) => a - b)[Math.floor(0.95 * (reach.length - 1))] + 1 + 0.015 * H : 0, top = Math.min(Math.max(at(y0), Math.min(far1, 1.15 * at(y0))), 0.13 * H);
    // (not wider than the hips are drawn: what the trousers show beside the belt)
    const edge = { a: -Infinity, b: Infinity }, q0 = [];
    for (let y = Math.max(0, Math.floor(A.y - 0.1 * H)); y < y0; y++) { let a = -1, b = -1; for (let x = 0; x < w; x++) if (m[y * w + x]) { if (a < 0) a = x; b = x; } if (a >= 0) q0.push(s === "front" ? a : b); }
    if (q0.length > 1) { q0.sort((a, b) => a - b); if (s === "front") edge.a = q0[0] - thick; else edge.b = q0.at(-1) + thick + 1; }
    for (let i = 0; i < n; i++) { const x = i % w + 0.5, y = ((i / w) | 0) + 0.5; if (add[i] && y < A.y + 2 && (x < edge.a || x > edge.b)) add[i] = 0; else if (!m[i] && hide(i) && x >= edge.a && x <= edge.b && Math.hypot(x - A.x, y - A.y) <= top) add[i] = 1; }
    // (single rows that stick out)
    for (let k = 0; k < 2; k++) { const on = j => j >= 0 && j < n && (m[j] || add[j] || masks[F]?.[j]), off = []; for (let i = 0; i < n; i++) if (add[i] && !on(i - w) && !on(i + w)) off.push(i); for (const i of off) add[i] = 0; }
    // colours: thigh and shin each from what can be seen of it; hardly anything: the near leg, darker; nothing there either: from the other half
    const part = (mask, hi) => Uint8Array.from(mask, (v, i) => (v && up(i) === hi ? 1 : 0)), size = q => q.reduce((t, v) => t + v, 0), lit = q => { let t = 0; for (let i = 0; i < n; i++) if (q[i] && !P.dark[i]) t++; return t; }, col = new Uint32Array(n), seen = {}, flow = (a, b) => { const l = Math.hypot(b.x - a.x, b.y - a.y) || 1; return [(b.x - a.x) / l, (b.y - a.y) / l]; };
    for (const [name, hi] of [["thigh", true], ["shin", false]]) { const v = part(m, hi), g = part(add, hi); seen[name] = lit(v) / Math.max(1, size(v) + size(g)); }
    for (const [name, hi, id, a, b] of [["thigh", true, U, A, K], ["shin", false, D, K, E]]) {
      const v = part(m, hi), g = part(add, hi), f = flow(a, b), own = seen[name] >= 0.15 && lit(v) > 3;
      if (!size(g)) continue;
      let c = null;
      if (!own && o && o[name] >= 0.15 && pics[NEAR_OF[id]]) { const q = turnedCopy(P, pics[NEAR_OF[id]], { from: joint[NEAR_OF[id]], to: a, angle: Math.round((Math.atan2(b.y - a.y, b.x - a.x) - Math.atan2(endOf(NEAR_OF[id]).y - joint[NEAR_OF[id]].y, endOf(NEAR_OF[id]).x - joint[NEAR_OF[id]].x)) * 180 / Math.PI), shade: dark }), on = Uint8Array.from(q, (k, i) => (k && k !== P.line && g[i] ? 1 : 0)), Q = { ...P, key: q, dark: new Uint8Array(n) }; if (size(on)) { c = fillColors(Q, on, g, f, 0); for (let i = 0; i < n; i++) if (on[i]) c[i] = q[i]; } }
      if (!c) c = own ? hiddenColors(P, v, g, f, hi ? masks.torso : null, true, 0.3) : fillColors(P, lit(part(m, !hi)) ? part(m, !hi) : masks[F] || m, g, f, 0.12);
      // the round top has the main colour of the cloth there: a shadow that is right at the edge of the hips would be a patch in the middle of a thigh
      // (a sash that hangs over the far thigh: what is hidden is cloth like the near thigh's, when there is some of that beside it)
      const cloth = better && own && hi && s === "back" && masks[NEAR_OF[U]] ? mainColor(P, masks[NEAR_OF[U]]) : 0, as = (a, b) => [16, 8, 0].reduce((d, q) => d + Math.abs(((a >> q) & 255) - ((b >> q) & 255)), 0) < 90;
      let some = 0; if (cloth) { for (let i = 0; i < n; i++) if (v[i] && !P.dark[i] && as(P.key[i], cloth)) some++; if (some >= 0.12 * lit(v)) { const near = new Set(); for (let i = 0; i < n; i++) if (masks[NEAR_OF[U]][i] && !P.dark[i]) near.add(P.key[i]); for (let i = 0; i < n; i++) if (g[i] && c[i] && ![...near].some(k => as(k, c[i]))) c[i] = cloth; } else some = 0; }
      if (own && hi) { const k = some >= 0.12 * lit(v) && some ? cloth : mainColor(P, v); if (k) for (let i = 0; i < n; i++) if (g[i] && ((i / w) | 0) < A.y + 1) c[i] = k; }
      for (let i = 0; i < n; i++) if (g[i]) col[i] = c[i] || P.line;
    }
    const pic = new Uint32Array(n), foot = masks[F] || new Uint8Array(n);
    for (let i = 0; i < n; i++) if (m[i]) pic[i] = P.key[i]; else if (add[i]) pic[i] = col[i];
    // (no line towards the foot)
    { const on = Uint8Array.from(m, (v, i) => (v || foot[i] ? 1 : 0)); rims(P, pic, on, add, col, thick, null, true); }
    const out = { [U]: new Uint32Array(n), [D]: new Uint32Array(n), [F]: null }, half = at(Math.floor(K.y)), low = Math.max(1.2, 0.85 * Math.min(...[...Array(Math.max(1, Math.round(0.3 * (E.y - K.y))))].map((_, k) => at(y1 - k))));
    for (let i = 0; i < n; i++) if (pic[i]) { const hi = m[i] ? lab[i] === ids[0] : up(i); out[hi ? U : D][i] = pic[i]; if (hi && Math.hypot(i % w + 0.5 - K.x, ((i / w) | 0) + 0.5 - K.y) <= 0.9 * half && (m[i] || zs[lab[i]] > zOf(D))) out[D][i] = pic[i]; }
    // the foot goes up into the shin a little; what the near leg hides of the far foot looks like the near foot
    const q = foot.some(v => v) ? Uint32Array.from(foot, (v, i) => (v ? P.key[i] : 0)) : new Uint32Array(n), c = s === "back" && o && pics[NEAR_OF[F]] ? copyOf(F, NEAR_OF[F]) : null;
    if (c) { const g = Uint8Array.from(c, (v, i) => (v && !foot[i] && !m[i] ? 1 : 0)); keepJoined(P, Uint8Array.from(foot, (v, i) => (v || out[D][i] ? 1 : 0)), g); for (let i = 0; i < n; i++) if (g[i]) q[i] = c[i]; }
    for (let i = 0; i < n; i++) if (!q[i] && out[D][i] && Math.hypot(i % w + 0.5 - E.x, ((i / w) | 0) + 0.5 - E.y) <= low) q[i] = out[D][i];
    if (q.some(v => v)) out[F] = q;
    return { pics: Object.fromEntries(Object.entries(out).map(([id, v]) => [id, v && v.some(k => k) ? v : null])), ...seen, wide: at };
  }
  /**
   * The body behind the near arm. The line between the two is the arm's (it would stay behind as a line across the shoulder when the arm swings forward): the arm's picture gets
   * it, the body goes on under it. Its colours are the ones next to the arm in the same row, not darker; the back has one line, without steps. (changes pics)
   */
  function backOfBody() {
    const arm = ["arm_front_upper", "arm_front_lower"].filter(id => masks[id] && pics[id]), on = new Uint8Array(n), body = masks.torso, gone = new Uint8Array(n), inked = i => P.dark[i] || lumOf(P.key[i]) < lumOf(P.line) + 10;
    if (!arm.length || masks.mantle) return;
    for (const id of arm) for (let i = 0; i < n; i++) if (masks[id][i]) on[i] = arm.indexOf(id) + 1;
    for (let i = 0; i < n; i++) if (on[i]) for (const d of [1, -1, w, -w]) { const run = []; let j = i + d; while (run.length <= thick && j >= 0 && j < n && body[j] && inked(j)) { run.push(j); j += d; } if (run.length && run.length <= thick + 1 && j >= 0 && j < n && body[j] && !inked(j)) for (const k of run) gone[k] = on[i]; }
    for (let i = 0; i < n; i++) if (gone[i]) pics[arm[gone[i] - 1]][i] = P.key[i];
    const pic = pics.torso, keep = Uint8Array.from(body, (v, i) => (v && !gone[i] ? 1 : 0)), add = new Uint8Array(n), under = i => gone[i] || (lab[i] && zs[lab[i]] > zOf("torso")), low = Math.floor(joint.torso.y + 0.03 * H), nk = joint.head ? Math.ceil(joint.head.y + 0.02 * H) : boxOf(P, body).y0, lit = Uint8Array.from(keep, (v, i) => (v && !inked(i) ? 1 : 0));
    for (let i = 0; i < n; i++) if (!keep[i] && under(i) && (pic[i] || gone[i])) add[i] = 1;
    // the back: where the body can be seen behind the arm that, else a straight line from the shoulder to the hips
    const left = y => { for (let x = 0; x < w; x++) if (keep[y * w + x] || add[y * w + x]) return x; return -1; }, edge = []; for (let y = nk; y <= low; y++) edge[y] = left(y);
    for (let y = nk; y <= low; y++) if (edge[y] >= 0 && add[y * w + edge[y]]) { const q = [-3, -2, -1, 0, 1, 2, 3].map(k => edge[y + k]).filter(v => v >= 0).sort((a, b) => a - b), to = q[q.length >> 1]; for (let x = edge[y]; x < to && add[y * w + x]; x++) { add[y * w + x] = 0; if (!body[y * w + x]) pic[y * w + x] = 0; } for (let x = edge[y] - 1; x >= to; x--) { if (!under(y * w + x)) break; add[y * w + x] = 1; } }
    // (each from the nearest of the body's own colours in its row, towards the front; none there: the nearest at all)
    const part = Uint8Array.from(add, (v, i) => (v && ((i / w) | 0) >= nk ? 1 : 0)), c = new Uint32Array(n), far = Math.round(0.2 * H);
    for (let i = 0; i < n; i++) if (part[i]) { for (let k = 1; k <= far && !c[i]; k++) { const j = i + k; if (j % w && lit[j]) c[i] = P.key[j]; } }
    const rest = []; for (let i = 0; i < n; i++) if (part[i] && !c[i]) rest.push(i); if (rest.length) { const q = fillColors(P, lit, Uint8Array.from(part, (v, i) => (v && !c[i] ? 1 : 0)), [1, 0], 0); for (const i of rest) c[i] = q[i] || P.line; }
    for (let i = 0; i < n; i++) if (part[i]) pic[i] = c[i];
    rims(P, pic, Uint8Array.from(pic, (v, i) => (v && !part[i] ? 1 : 0)), part, c, thick, null, true);
    // (one line at the back, as thick as the drawing has it: the arm's old one behind the new one would make it a black stripe)
    const dk = k => k === P.line || lumOf(k) < lumOf(P.line) + 10;
    for (let y = nk; y <= low; y++) { let x = 0; while (x < w && !pic[y * w + x]) x++; let k = x; while (k < w && pic[y * w + k] && dk(pic[y * w + k])) k++; if (k - x > thick && k < w && pic[y * w + k] && (add[y * w + k - 1] || gone[y * w + k - 1] || !body[y * w + k - 1])) for (let q = x + thick; q < k; q++) if (!keep[y * w + q] || gone[y * w + q]) pic[y * w + q] = pic[y * w + k]; }
  }
  /**
   * The far arm, made as one limb: what is drawn of it stays where it is; what the body hides is as wide as the near arm and has its colours (sleeve, cuff, skin) at the same
   * place between shoulder and hand, not darker: a darker one is another colour of the picture (skin → the brown of a shoe). What can be seen of it is another arm (bandages,
   * iron): its own colours go on sideways. The line between it and the body is the body's: else it would be in the middle of the arm when that comes out. → { id: picture } or null
   */
  function wholeFarArm() {
    const [U, D] = ["arm_back_upper", "arm_back_lower"], [fU, fD] = ["arm_front_upper", "arm_front_lower"], way = s => [joint[`arm_${s}_upper`] || J[`shoulder_${s}`], joint[`arm_${s}_lower`] || J[`elbow_${s}`], J[`hand_${s}`]];
    if (!pics[fU] || !pics[fD] || masks.mantle || (!masks[U] && !masks[D] && !J.shoulder_back)) return null;
    const A = way("back"), B = way("front"), ok = q => q.every(v => v && Number.isFinite(+v.x) && Number.isFinite(+v.y)) && Math.hypot(q[0].x - q[1].x, q[0].y - q[1].y) > 2;
    if (!ok(A) || !ok(B)) return null;
    /** along an arm: where (0 shoulder, 1 hand; beyond the ends in pixels) and how far beside the bone (+ = its front side); and the way back */
    const line = ([a, e, b]) => { const l1 = Math.hypot(e.x - a.x, e.y - a.y), l2 = Math.max(0.5, Math.hypot(b.x - e.x, b.y - e.y)), l = l1 + l2, seg = [[a, e, 0, l1], [e, b, l1, l2]]; return { l, elbow: l1 / l,
      of: (x, y) => { let best = null; for (const [p, q, from, len] of seg) { const ux = (q.x - p.x) / len, uy = (q.y - p.y) / len, s = (x - p.x) * ux + (y - p.y) * uy, o = (x - p.x) * uy - (y - p.y) * ux, t = p === a ? Math.min(s, len) : Math.max(0, s), d = Math.hypot(o, s - (p === a && s < 0 ? s : q === b && s > len ? s : t)); if (!best || d < best.d) best = { d, t: from + t, o }; } return best; },
      at: (t, o) => { const [p, q, from, len] = t < l1 ? seg[0] : seg[1], ux = (q.x - p.x) / len, uy = (q.y - p.y) / len, s = t - from; return [p.x + ux * s + uy * o, p.y + uy * s - ux * o]; } }; };
    const far1 = line(A), near1 = line(B), bare = { [fU]: bareArm(P, pics[fU], joint[fU], endOf(fU), thick), [fD]: bareArm(P, pics[fD], joint[fD], endOf(fD), thick) };
    const across1 = t => (t < 0 ? t : t > far1.l ? near1.l + t - far1.l : t * near1.l / far1.l);
    /** the near arm's pixel at a place of the far one */
    const near = (t, o) => { const u = across1(t), [x, y] = near1.at(u, o), i = Math.floor(y) * w + Math.floor(x); if (x < 0 || y < 0 || x >= w || y >= h) return 0; const [p, q] = u < near1.elbow * near1.l ? [fU, fD] : [fD, fU]; return bare[p][i] || bare[q][i]; };
    const m = new Uint8Array(n), free = new Uint8Array(n), hide = i => lab[i] && zs[lab[i]] > zOf(D);
    for (let i = 0; i < n; i++) if (masks[U]?.[i] || masks[D]?.[i]) m[i] = 1;
    // the line towards what is in front of it goes to that
    const lineAt = i => P.dark[i] || nearInk(P, i), inked = i => P.dark[i] || lumOf(P.key[i]) < lumOf(P.line) + 10, step = [1, -1, w, -w];
    // (only where the arm itself is right behind it: the ends of its outline stay with it)
    for (let i = 0; i < n; i++) if (m[i]) continue; else if (hide(i)) for (const d of step) { const run = []; let j = i + d; while (run.length <= thick && j >= 0 && j < n && m[j] && inked(j)) { run.push(j); j += d; } if (run.length && run.length <= thick + 1 && j >= 0 && j < n && m[j] && !inked(j)) { const id = SLICE_PARTS[lab[i] - 1].id; if (pics[id] && /^(torso|skirt|head)$/.test(id)) for (const k of run) free[k] = lab[i]; } }
    // (a single one that sticks out of the body would be a whisker)
    for (let i = 0; i < n; i++) if (free[i] && around(P, i, 1).filter(j => lab[j] === free[i]).length < 3) free[i] = 0;
    for (let k = 0; k < 2; k++) for (let i = 0; i < n; i++) if (free[i] && around(P, i, 1).filter(j => lab[j] === free[i] || free[j] === free[i]).length < 4) free[i] = 0;
    for (let i = 0; i < n; i++) if (free[i]) pics[SLICE_PARTS[free[i] - 1].id][i] = P.key[i];
    // (a piece of line that isn't next to anything of the arm, between the hand and the thigh, belongs to what it touches)
    const loose = new Uint8Array(n), met = new Uint8Array(n);
    for (let i = 0; i < n; i++) if (m[i] && !free[i] && inked(i) && !met[i]) { const px = [i]; met[i] = 1; for (let k = 0; k < px.length; k++) for (const j of around(P, px[k], 1)) if (m[j] && !free[j] && inked(j) && !met[j]) { met[j] = 1; px.push(j); } if (!px.some(k => around(P, k, thick + 1).some(j => m[j] && !inked(j)))) for (const k of px) loose[k] = 1; }
    for (let i = 0; i < n; i++) if (loose[i]) { const q = around(P, i, 2).map(j => lab[j]).filter(l => l && l !== L[U] && l !== L[D] && zs[l] > zOf(D) && pics[SLICE_PARTS[l - 1].id]); if (q.length) { const l = q.reduce((a, b) => (q.filter(v => v === b).length > q.filter(v => v === a).length ? b : a)); free[i] = l; pics[SLICE_PARTS[l - 1].id][i] = P.key[i]; } }
    const keep = Uint8Array.from(m, (v, i) => (v && !free[i] ? 1 : 0)), where = new Array(n), spot = i => (where[i] ||= far1.of(i % w + 0.5, ((i / w) | 0) + 0.5));
    // beside the bone as far as it is drawn: its front edge is where the near arm's would be
    const offs = [], front = new Map(); for (let i = 0; i < n; i++) if (keep[i]) { const q = spot(i), t = Math.round(q.t); if (t > 0 && t < far1.l) front.set(t, Math.max(front.get(t) ?? -Infinity, q.o)); }
    for (const [t, o] of front) { let e = null; for (let k = 0.12 * H; k > -0.12 * H; k -= 0.5) if (near(t, k)) { e = k; break; } if (e !== null) offs.push(o - e); }
    const off = offs.length ? clamp(offs.sort((a, b) => a - b)[offs.length >> 1], -0.035 * H, 0.035 * H) : 0;
    // is it the same arm? the colours that can be seen against the near one's there
    const rgb = k => [(k >> 16) & 255, (k >> 8) & 255, k & 255], unlike = (a, b) => { const p = rgb(a), q = rgb(b); return Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) + Math.abs(p[2] - q[2]); }, other = {};
    for (const [id, lo] of [[U, 0], [D, 1]]) { let no = 0, all = 0; for (let i = 0; i < n; i++) if (masks[id]?.[i] && keep[i] && !lineAt(i)) { const q = spot(i); let d = Infinity; for (let a = -1; a <= 1; a++) for (let b = -2; b <= 2; b++) { const k = near(q.t + a, q.o - off + b); if (k && k !== P.line) d = Math.min(d, unlike(k, P.key[i])); } all++; if (d > 64) no++; } other[id] = all >= 0.15 * count[L[NEAR_OF[id]]] && no > 0.45 * all }
    const add = new Uint8Array(n), col = new Uint32Array(n), got = new Uint8Array(n), like = new Uint32Array(n);
    for (let i = 0; i < n; i++) if (!keep[i] && (free[i] || hide(i))) { const q = spot(i); if (q.d > 0.16 * H) continue; const k = near(q.t, q.o - off); if (k) { add[i] = 1; if (k !== P.line && lumOf(k) >= lumOf(P.line) + 12) { got[i] = 1; like[i] = k; } } }
    // the hand: as much of it as is drawn is the hand. What the body hides goes on in its own colours, only as far as a fist of that size; a second fist beside it would be a heap
    const wrist = far1.l - Math.min(0.045 * H, 0.45 * Math.hypot(A[2].x - A[1].x, A[2].y - A[1].y)), fist = []; for (let i = 0; i < n; i++) if (keep[i] && masks[D]?.[i] && !P.dark[i] && spot(i).t > wrist) fist.push(i);
    const big = fist.length >= 0.12 * (count[L[fD]] || 1) && fist.length > 5, hand = new Uint8Array(n);
    if (big) { const rows = new Map(); for (const i of fist) { const q = spot(i), t = Math.round(q.t), e = rows.get(t) || [Infinity, -Infinity]; rows.set(t, [Math.min(e[0], q.o), Math.max(e[1], q.o)]); } const wide = Math.max(...[...rows.values()].map(e => e[1] - e[0])); for (let i = 0; i < n; i++) if (add[i] && spot(i).t > wrist) { const q = spot(i), e = rows.get(Math.round(q.t)) || rows.get(Math.round(q.t) - 1) || rows.get(Math.round(q.t) + 1); if (e && q.o > e[0] - Math.max(thick + 0.6, 0.75 * wide - (e[1] - e[0])) && q.o < e[1] + thick + 0.6) hand[i] = 1; else if (!around(P, i, thick).some(j => keep[j] && !P.dark[j])) add[i] = 0; else hand[i] = 1; } }
    keepJoined(P, keep.some(v => v) ? keep : add, add);
    if (!add.some(v => v) && !keep.some(v => v)) return null;
    const flow = [(A[2].x - A[0].x) / Math.max(1, far1.l), (A[2].y - A[0].y) / Math.max(1, far1.l)], Q = { ...P, key: like, dark: new Uint8Array(n) }, rest = got.some(v => v) ? fillColors(Q, got, add, flow, 0) : null;
    for (let i = 0; i < n; i++) if (add[i]) col[i] = got[i] ? like[i] : rest?.[i] || P.line;
    for (const id of [U, D]) if (other[id]) { const part = Uint8Array.from(add, (v, i) => (v && (spot(i).t < far1.elbow * far1.l) === (id === U) ? 1 : 0)), [a, b] = id === U ? [A[0], A[1]] : [A[1], A[2]], l = Math.hypot(b.x - a.x, b.y - a.y) || 1, seen = Uint8Array.from(keep, (v, i) => (v && masks[id]?.[i] && !lineAt(i) ? 1 : 0)), c = fillColors(P, seen, part, [(b.y - a.y) / l, (a.x - b.x) / l], 0); for (let i = 0; i < n; i++) if (part[i] && c[i]) col[i] = c[i]; }
    if (big) { const own1 = Uint8Array.from(keep, (v, i) => (v && masks[D]?.[i] && !P.dark[i] && spot(i).t > wrist ? 1 : 0)), part = Uint8Array.from(add, (v, i) => (v && hand[i] ? 1 : 0)), l = Math.hypot(A[2].x - A[1].x, A[2].y - A[1].y) || 1, c = fillColors(P, own1, part, [(A[2].y - A[1].y) / l, (A[1].x - A[2].x) / l], 0.12); for (let i = 0; i < n; i++) if (part[i] && c[i]) col[i] = c[i]; }
    // (an iron forearm: the bare end of the near upper arm is iron here, too)
    if (other[D] && !other[U]) { const skin = near(far1.elbow * far1.l, 0), part = Uint8Array.from(add, (v, i) => (v && got[i] && skin && spot(i).t < far1.elbow * far1.l && spot(i).t > 0.3 * far1.l && unlike(like[i], skin) < 110 ? 1 : 0)), seen = Uint8Array.from(keep, (v, i) => (v && masks[D]?.[i] && !lineAt(i) && spot(i).t < 0.8 * far1.l ? 1 : 0)), c = fillColors(P, seen, part, flow, 0); for (let i = 0; i < n; i++) if (part[i] && c[i]) col[i] = c[i]; }
    const pic = new Uint32Array(n); for (let i = 0; i < n; i++) if (keep[i]) pic[i] = P.key[i]; else if (add[i]) pic[i] = col[i];
    rims(P, pic, keep, add, col, thick, null, true);
    // the two halves; both have the round piece at the elbow
    const out = { [U]: new Uint32Array(n), [D]: new Uint32Array(n) }, E = A[1], r = Math.max(1.5, 0.9 * (rad[U] || rad[fU] || 0.05 * H));
    for (let i = 0; i < n; i++) if (pic[i]) {
      const lower = keep[i] ? Boolean(masks[D]?.[i]) : spot(i).t >= far1.elbow * far1.l, ball = Math.hypot(i % w + 0.5 - E.x, ((i / w) | 0) + 0.5 - E.y) <= r;
      out[lower ? D : U][i] = pic[i];
      if (ball) { out[D][i] = pic[i]; out[U][i] = pic[i]; }
    }
    return Object.fromEntries(Object.entries(out).map(([id, v]) => [id, v.some(k => k) ? v : null]));
  }
  const isLeg = id => feet && /^(leg|foot)_/.test(id) && Boolean(whole[id.split("_")[1]]);
  for (const s of ["front", "back"]) if (feet) { const g = wholeLeg(s); if (g) { whole[s] = g; for (const [id, pic] of Object.entries(g.pics)) if (pic) pics[id] = pic; } }
  for (const id of ["leg_front_upper", "leg_front_lower", "foot_front"]) if (masks[id] && !isLeg(id)) pics[id] = picture(masks[id], id);   // (feet painted on one leg only)
  // a kilt down to the knee: the thigh can't be seen, but it must be there when the leg swings
  if (!isLeg("leg_front_upper") && masks.skirt && !robe && !masks.leg_front_upper && masks.leg_front_lower && J.hip_front && J.knee_front) {
    const id = "leg_front_upper", r = (rad[id] = Math.max(rad.leg_front_lower, 0.045 * H)), a = joint[id], b = endOf(id), add = new Uint8Array(n), l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    for (let i = 0; i < n; i++) if (lab[i] && zs[lab[i]] > zOf(id) && segDist(i % w + 0.5, ((i / w) | 0) + 0.5, a, b) <= r) add[i] = 1;
    const col = fillColors(P, masks.leg_front_lower, add, [(b.x - a.x) / l, (b.y - a.y) / l], 0.12), pic = new Uint32Array(n), on = (x, y) => x >= 0 && y >= 0 && x < w && y < h && add[y * w + x];
    for (let i = 0; i < n; i++) if (add[i]) { const x = i % w, y = (i / w) | 0; pic[i] = on(x - 1, y) && on(x + 1, y) && on(x, y - 1) ? col[i] || P.line : P.line; }
    if (add.some(v => v)) pics[id] = pic;
  }
  const farDone = robe || !better ? null : wholeFarArm();
  for (const [id, f] of Object.entries(NEAR_OF)) if (!isLeg(id)) {
    if (farDone && /^arm_/.test(id)) { if (farDone[id]) pics[id] = farDone[id]; continue; }
    if (masks[id]) {
      // hardly anything of it can be seen: what is hidden looks like the near one
      const few = !across[id] && pics[f] && joint[f] && count[L[id]] < 0.5 * count[L[f]];
      pics[id] = picture(masks[id], id, few ? copyOf(id, f) : null);
    } else if (J[JOINT_OF[id]] && pics[f]) {
      const c = copyOf(id, f);   // can't be seen at all
      if (c.some(v => v)) pics[id] = c;
    }
  }

  // a far foot that points forward and is partly behind the near one goes on as it is, not like the near one (that may point at us)
  const shoes = {};
  for (const s of ["back", "front"]) if (isLeg(`foot_${s}`) && masks[`foot_${s}`]) shoes[s] = shoeOf(P, lab, zs, joint, s, thick);
  if (shoes.back?.forward) { const q = pics.foot_back, own = shoes.back; for (let i = 0; i < n; i++) if (q[i] && !masks.foot_back[i] && !masks.leg_back_lower?.[i] && ((i / w) | 0) + 0.5 > joint.foot_back.y) q[i] = 0; for (let i = 0; i < n; i++) if (own.pic[i] && !masks.foot_back[i] && !masks.leg_back_lower?.[i]) q[i] = own.pic[i]; }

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
    version: 1, view: "right", height: H, parts, weaponZ: WEAPON_Z, ...(better ? { pics: made } : {}),
    grip: hp ? { part: hp, x: hand.x - corner[hp].x0, y: hand.y - corner[hp].y0 } : null
  };
  // standing a foot may be turned to us; walking it points forward: the other foot, when that one does
  if (feet) {
    const state = footState(rig);
    for (const [id, o] of [["foot_front", "back"], ["foot_back", "front"]]) if (state[id] === "out" && state[`foot_${o}`] === "forward" && shoes[o] && !shoes[o].blade) {
      const pic = shoes[o].pic, b = boxOf(P, pic);
      if (!b) continue;
      const bw = b.x1 - b.x0 + 1, bh = b.y1 - b.y0 + 1, rgba = new Uint8ClampedArray(bw * bh * 4), at = joint[`foot_${o}`];
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) { const k = pic[(y + b.y0) * w + x + b.x0]; if (k) rgba.set([(k >> 16) & 255, (k >> 8) & 255, k & 255, 255], (y * bw + x) * 4); }
      const side = fitFoot(rig, id, { rgba, w: bw, h: bh, pivot: { x: at.x - b.x0, y: at.y - b.y0 }, over: shoes[o].over });
      if (side) rig.parts.find(p => p.id === id).side = side;
    }
  }
  const NAME = Object.fromEntries(SLICE_PARTS.map(p => [p.id, p.name]));
  for (const id of ["head", "arm_front_upper", "arm_front_lower", ...(robe ? [] : ["leg_front_upper", "leg_front_lower"])]) if (!pics[id]) warnings.push(`没有${NAME[id]}`);
  if (!P.hasLines) warnings.push("这张图没有深色描边，自动分的部件边界多半不准，自己看一下、涂一下");
  // places to look at again
  const unsure = checkCut(frame, lab, J);
  for (const u of unsure) warnings.push(u.text);
  return { rig, report: { match: restMatch(P, rig), warnings, unsure } };
}

// ─── feet that point forward ───────────────────────────────────────────────────

const solid = (p, x, y) => x >= 0 && y >= 0 && x < p.w && y < p.h && p.rgba[(y * p.w + x) * 4 + 3] >= 128;
/** what a foot measures against its shin, from the pictures of a rig: { fwd, back: how far toe and heel are from the ankle, l, r: the shin beside it, below: ankle → sole } or null */
function footFacts(rig, id) {
  const p = rig.parts.find(q => q.id === id), d = p && rig.parts.find(q => q.id === p.parent);
  if (!d || !p.rgba || !d.rgba) return null;
  const row = (q, y) => { let a = -1, b = -1; for (let x = 0; x < q.w; x++) if (solid(q, x, y)) { if (a < 0) a = x; b = x + 1; } return a < 0 ? null : [a, b]; }, mid = q => q.sort((a, b) => a - b)[q.length >> 1];
  let toe = -Infinity, heel = Infinity, sole = 0;
  for (let y = Math.floor(p.pivot.y) + 1; y < p.h; y++) { const r = row(p, y); if (r) { toe = Math.max(toe, r[1]); heel = Math.min(heel, r[0]); sole = y + 1; } }
  if (toe < heel) return null;
  // (the shin above the shoe, below the knee)
  const a = [], b = [], len = p.at.y - d.pivot.y;
  for (let y = Math.round(d.pivot.y + 0.3 * len); y <= d.pivot.y + 0.8 * len; y++) { const r = row(d, y); if (r) { a.push(r[0]); b.push(r[1]); } }
  const slim = b.sort((x, y) => x - y)[b.length >> 2];   // (a sword or a hem in front of the shin makes some rows wider)
  return { fwd: toe - p.pivot.x, back: p.pivot.x - heel, l: a.length ? p.at.x - mid(a) : 1, r: b.length ? slim - p.at.x : 1, below: sole - p.pivot.y };
}
/** the toes stick out in front of the shin much further than the heel behind it */
const forward = m => (m.fwd - m.r - (m.back - m.l)) / Math.max(1, m.l + m.r) >= 0.15 || (m.fwd - m.back) / Math.max(1, m.fwd + m.back) >= 0.2;
export function footState(rig) {
  const out = {};
  for (const id of ["foot_front", "foot_back"]) { const m = footFacts(rig, id); if (m) out[id] = forward(m) ? "forward" : "out"; }
  return out;
}

/**
 * The whole shoe of a leg in the standing picture: what is below the ankle, the instep in front of the shin, the ankle itself (it is drawn over the end of the shin); the heel goes on behind the other leg.
 * → { pic: colour keys, over: how far the heel is behind the shin, forward: there is enough of it to be completed }
 */
function shoeOf(P, lab, zs, joint, s, thick) {
  const { w, h, n, key } = P, ids = [L[`leg_${s}_lower`], L[`foot_${s}`]], E = joint[`foot_${s}`], K = joint[`leg_${s}_lower`], z = zs[ids[1]], mine = i => ids.includes(lab[i]), row = y => { let a = -1, b = -1; for (let x = 0; x < w; x++) if (mine(y * w + x)) { if (a < 0) a = x; b = x + 1; } return a < 0 ? null : [a, b]; };
  const len = E.y - K.y, A = [], B = [], mid = q => q.sort((a, b) => a - b)[q.length >> 1], over = (x, y) => { const l = x >= 0 && x < w ? lab[y * w + x] : 0; return l && !ids.includes(l) && zs[l] > z; };
  for (let y = Math.max(0, Math.round(K.y + 0.3 * len)); y <= K.y + 0.8 * len; y++) { const r = row(y); if (r) { if (!over(r[0] - 1, y)) A.push(r[0]); if (!over(r[1], y)) B.push(r[1]); } }
  const right = B.length ? B.sort((a, b) => a - b)[B.length >> 2] : E.x + 0.03 * P.H, left = A.length ? mid(A) : 2 * E.x - right, half = Math.max(1, (right - left) / 2), m = new Uint8Array(n), add = new Uint8Array(n);
  // how far up the instep goes: the rows over the ankle that stick out in front
  let top = Math.floor(E.y);
  // (never higher than the foot is, and no further out than the toes: a sword in front of the shin is no shoe)
  let tip = 0, sole = 0, edge = row(Math.floor(E.y))?.[1] ?? Infinity;   // (going up it gets narrower)
  for (let y = Math.floor(E.y) + 1; y < h; y++) { const r = row(y); if (r) { tip = Math.max(tip, r[1]); sole = y + 1; } }
  while (top > Math.max(K.y + 0.4 * len, E.y - 0.8 * (sole - E.y))) { const r = row(top - 1); if (!r || r[1] < right + 1 || r[1] > tip || r[1] > edge) break; edge = r[1]; top--; }
  for (let i = 0; i < n; i++) if (mine(i)) { const x = i % w + 0.5, y = ((i / w) | 0) + 0.5; if (y > E.y || (y > top && x > (left + right) / 2) || (Math.hypot(x - (left + right) / 2, y - E.y) <= 1.15 * half + 0.5 && y > E.y - (sole - E.y))) m[i] = 1; }
  // (up to where the shoe ends: skin or a sock over it is not taken along)
  for (let y = Math.floor(E.y) - 1, was = -1; y >= 0; y--) {
    const px = []; for (let x = 0; x < w; x++) if (m[y * w + x] && !P.dark[y * w + x] && !nearInk(P, y * w + x)) px.push(y * w + x);
    const all = []; for (let x = 0; x < w; x++) if (m[y * w + x]) all.push(y * w + x);
    if (!all.length) break;
    const mid = px[px.length >> 1], below = was;
    if (px.length >= 0.4 * (right - left - 2 * thick)) { if (below >= 0 && !sameCloth(P, mid, below)) { for (let v = y + 1; v >= 0; v--) for (let x = 0; x < w; x++) if (m[v * w + x] && (v <= y || all.length)) { if (v > y && [...Array(w).keys()].some(q => m[v * w + q] && !P.dark[v * w + q] && !nearInk(P, v * w + q))) continue; m[v * w + x] = 0; } break; } was = mid; }
  }
  { const all = areas(P, i => m[i]).sort((a, b) => b.length - a.length); for (const px of all.slice(1)) for (const i of px) m[i] = 0; }
  // behind the other leg: back to just behind the shin
  let hidden = 0, seen = 0;
  for (let y = Math.floor(E.y); y < h; y++) { const r = row(y); if (!r) continue; seen++; if (!over(r[0] - 1, y)) continue; hidden++; for (let x = r[0] - 1; x >= Math.floor(left - 0.1 * half) && over(x, y); x--) add[y * w + x] = 1; }
  const pic = new Uint32Array(n);
  for (let i = 0; i < n; i++) if (m[i]) pic[i] = key[i];
  if (hidden) { const c = fillColors(P, m, add, [1, 0], 0.05); for (let i = 0; i < n; i++) if (add[i]) pic[i] = c[i] || P.line; rims(P, pic, m, add, c, thick, null, true); }
  let toe = 0, heel = w;
  for (let i = 0; i < n; i++) if (pic[i] && ((i / w) | 0) + 0.5 > E.y) { toe = Math.max(toe, i % w + 1); heel = Math.min(heel, i % w); }
  // a bright strip that goes on outside of the shoe is a blade that lies across it: rather no second picture than one with a piece of a sword
  const bright = i => { const r = P.rgba[i * 4], g = P.rgba[i * 4 + 1], b = P.rgba[i * 4 + 2], t = Math.max(r, g, b); return P.op[i] && t > 120 && (t - Math.min(r, g, b)) / t < 0.24; }, shoe = [...m.keys()].filter(i => m[i] && !P.dark[i]);
  let cuts = 0;
  for (const i of shoe) if (bright(i) && around(P, i, 1).some(j => !m[j] && bright(j))) cuts++;
  if (cuts >= 2 && shoe.filter(bright).length < 0.4 * shoe.length) return { pic, over: 0, forward: false, blade: true };
  return { pic, over: clamp(left - heel, 0, half), forward: seen > 0 && forward({ fwd: toe - E.x, back: E.x - heel, l: E.x - left, r: right - E.x }) };
}

/** the most common colour of a picture that isn't nearly as dark as its darkest one: [r, g, b, how many pixels] (like ones count together) */
function cloth({ rgba, w, h }) {
  const c = new Map();
  let low = 255;
  for (let i = 0; i < w * h; i++) if (rgba[i * 4 + 3] >= 128) { const k = (rgba[i * 4] << 16) | (rgba[i * 4 + 1] << 8) | rgba[i * 4 + 2]; c.set(k, (c.get(k) || 0) + 1); low = Math.min(low, lumOf(k)); }
  const l = [...c].filter(([k]) => lumOf(k) > low + 12).map(([k, v]) => [(k >> 16) & 255, (k >> 8) & 255, k & 255, v]);
  let best = null, bv = 0;
  for (const a of l) { let v = 0; for (const b of l) if (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) < 48) v += b[3]; if (v > bv) { bv = v; best = [a[0], a[1], a[2], v]; } }
  return best;
}

/** the shoe goes on up to the ankle, as wide as the shin is: no hole there. (A shoe may be lower than the foot it stands for.) */
function upTo(q, m) {
  const top = Math.floor(q.pivot.y) - 1, more = Math.max(0, -top), w = q.w, h = q.h + more, rgba = new Uint8ClampedArray(w * h * 4), pivot = { x: q.pivot.x, y: q.pivot.y + more };
  rgba.set(q.rgba, more * w * 4);
  const p = { rgba, w, h }, a = Math.max(0, Math.round(pivot.x - m.l)), b = Math.min(w, Math.round(pivot.x + m.r)), lum = i => 0.3 * rgba[i] + 0.59 * rgba[i + 1] + 0.11 * rgba[i + 2];
  let ink = -1, low = Infinity;
  for (let i = 0; i < w * h; i++) if (rgba[i * 4 + 3] >= 128 && lum(i * 4) < low) { low = lum(i * 4); ink = i * 4; }
  const line = ink < 0 ? null : rgba.slice(ink, ink + 4);
  for (let x = a; x < b; x++) {
    let y = Math.max(0, top + more);
    while (y < h && !solid(p, x, y)) y++;
    if (y >= h) continue;
    // (the colour under its outline; at the two edges the outline)
    let c = y;
    while (c < h - 1 && lum((c * w + x) * 4) < low + 14 && solid(p, x, c + 1)) c++;
    const from = x === a || x === b - 1 ? line : c < h - 1 ? rgba.slice((c * w + x) * 4, (c * w + x) * 4 + 4) : line;
    for (let v = Math.max(0, top + more); v < (x === a || x === b - 1 ? y : Math.min(c, Math.ceil(pivot.y) + 1)); v++) rgba.set(from, (v * w + x) * 4);
    for (let v = y; v < h - 1; v++) if (!solid(p, x, v) && solid(p, x - 1, v) && solid(p, x + 1, v)) rgba.set(from, (v * w + x) * 4);
  }
  return { rgba, w, h, pivot };
}

/** a foot (with its ankle) on the ankle of the foot `id`: the same sole, as light as that one (over: how far the heel goes behind the shin, else its pivot counts). → { rgba, w, h, pivot } */
function fitFoot(rig, id, pic) {
  const p = rig.parts.find(q => q.id === id), m = footFacts(rig, id);
  if (!p || !m) return null;
  const rgba = pic.rgba.slice(), a = cloth(p), b = cloth(pic), lum = c => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2], hue = c => { const t = Math.max(1, c[0], c[1], c[2]); return [c[0] / t, c[1] / t, c[2] / t]; }, apart = (c, d) => { const x = hue(c), y = hue(d); return Math.abs(x[0] - y[0]) + Math.abs(x[1] - y[1]) + Math.abs(x[2] - y[2]); };
  // (how light: its lighter shades. Which shade there is most of depends on how much of the shoe one sees)
  const light = q => { const l = []; for (let i = 0; i < q.w * q.h; i++) if (q.rgba[i * 4 + 3] >= 128) { const c = [q.rgba[i * 4], q.rgba[i * 4 + 1], q.rgba[i * 4 + 2]]; if (apart(c, b) < 0.3) l.push(lum(c)); } return l.sort((x, y) => x - y)[Math.floor(0.85 * (l.length - 1))] || 1; }, k = a && b ? clamp(light(p) / light(pic), 0.6, 1.6) : 1;
  // as light as the one it stands for, when it is the same kind of shoe: only with colours of these legs, each stays the colour it is
  if (a && b && a[3] >= 20 && b[3] >= 20 && apart(a, b) < 0.35 && Math.abs(k - 1) > 0.15) {
    const pal = new Map(), memo = new Map();
    for (const q of rig.parts) if (/^(leg|foot)_/.test(q.id)) for (let i = 0; i < q.w * q.h; i++) if (q.rgba[i * 4 + 3] >= 128) { const c = [q.rgba[i * 4], q.rgba[i * 4 + 1], q.rgba[i * 4 + 2]]; pal.set(c.join(), c); }
    const all = [...pal.values()], ink = Math.min(...all.map(lum)) + 12;
    for (let i = 0; i < pic.w * pic.h; i++) if (rgba[i * 4 + 3] >= 128) {
      const c = [rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]], id = c.join();
      if (lum(c) <= ink) continue;
      if (!memo.has(id)) { let best = c, bv = Infinity; for (const q of all) if (lum(q) > ink && apart(q, c) < 0.3) { const v = Math.abs(lum(q) - k * lum(c)) + 40 * apart(q, c); if (v < bv) { bv = v; best = q; } } memo.set(id, best); }
      rgba.set(memo.get(id), i * 4);
    }
  }
  // the heel is as far behind this shin as it was behind the other one (an ankle in the middle of a wide shoe would put it too far back)
  return upTo({ rgba, w: pic.w, h: pic.h, pivot: { x: half(pic.over === undefined ? pic.pivot.x : pic.over + m.l), y: pic.h - m.below } }, m);
}

/**
 * Any picture of a foot that points to the right (drawn by the AI, imported; empty around it, up to the ankle) → the second picture of the foot `id`:
 * as big as that leg needs, only a few colours, outlined like the figure. own: he chose it, cutting again leaves it alone.
 */
export function sideFoot(rig, id, { rgba, w, h }, { own = false } = {}) {
  const m = footFacts(rig, id), p = rig.parts.find(q => q.id === id), b = boxOf({ w, h, n: w * h }, Uint8Array.from({ length: w * h }, (_, i) => (rgba[i * 4 + 3] >= 128 ? 1 : 0)));
  if (!m || !b) return null;
  // from the sole up to half a shin width over the ankle; longer than a shoe ever is: by the length
  const bw = b.x1 - b.x0 + 1, bh = b.y1 - b.y0 + 1, shin = Math.max(2, m.l + m.r), high = Math.max(2, Math.round(m.below + 0.4 * shin)), most = Math.max(4, 2.8 * shin), k = Math.min(high / bh, most / bw), W = Math.max(3, Math.round(bw * k)), H = Math.max(2, Math.round(bh * k)), out = new Uint8ClampedArray(W * H * 4);
  // every new pixel is the most common of the old ones under it (like ones count together)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = new Map(), y0 = b.y0 + Math.floor(y * bh / H), y1 = Math.max(y0 + 1, b.y0 + Math.ceil((y + 1) * bh / H)), x0 = b.x0 + Math.floor(x * bw / W), x1 = Math.max(x0 + 1, b.x0 + Math.ceil((x + 1) * bw / W));
    let on = 0, all = 0;
    for (let v = y0; v < y1; v++) for (let u = x0; u < x1; u++) { const i = (v * w + u) * 4; all++; if (rgba[i + 3] < 128) continue; on++; const q = `${rgba[i] >> 4},${rgba[i + 1] >> 4},${rgba[i + 2] >> 4}`, e = c.get(q) || [0, 0, 0, 0]; e[0]++; e[1] += rgba[i]; e[2] += rgba[i + 1]; e[3] += rgba[i + 2]; c.set(q, e); }
    if (2 * on < all) continue;
    const e = [...c.values()].sort((r, s) => s[0] - r[0])[0];
    out.set([e[1] / e[0], e[2] / e[0], e[3] / e[0], 255], (y * W + x) * 4);
  }
  // the outline of the figure, as thick as at the foot it stands for
  const ink = [], lum = (q, i) => 0.3 * q[i] + 0.59 * q[i + 1] + 0.11 * q[i + 2];
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) if (solid(p, x, y) && (!solid(p, x - 1, y) || !solid(p, x + 1, y) || !solid(p, x, y + 1))) ink.push((y * p.w + x) * 4);
  const line = ink.sort((r, s) => lum(p.rgba, r) - lum(p.rgba, s))[ink.length >> 2];
  if (line !== undefined && lum(p.rgba, line) < 70) {
    const c = p.rgba.slice(line, line + 3), q = { rgba: out.slice(), w: W, h: H };
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (solid(q, x, y) && (!solid(q, x - 1, y) || !solid(q, x + 1, y) || !solid(q, x, y + 1) || (y > 0.3 * H && !solid(q, x, y - 1)))) out.set(c, (y * W + x) * 4);
  }
  // the ankle: over the middle of the top
  let x0 = W, x1 = 0;
  for (let y = 0; y < Math.max(1, Math.round(0.25 * H)); y++) for (let x = 0; x < W; x++) if (out[(y * W + x) * 4 + 3]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); }
  const pic = fitFoot(rig, id, { rgba: out, w: W, h: H, pivot: { x: (x0 + Math.min(x1, x0 + shin + 1)) / 2, y: H - m.below } });
  return pic && { ...pic, own };
}

/**
 * One to three coloured pixels on the wrong side of a line (a bit of the hand's skin at the edge of a vest): nothing like them in their own part, the next part has that colour.
 * They go there, or they would be loose dots as soon as the two move apart. Only for the pictures, the cut as it was painted stays (changes lab)
 */
function specks(P, lab) {
  const { w, n, key, dark } = P, lit = i => lab[i] && !dark[i] && lumOf(key[i]) >= lumOf(P.line) + 34, done = new Uint8Array(n), alike = (i, j) => { let d = 0; for (const s of [16, 8, 0]) d += Math.abs(((key[i] >> s) & 255) - ((key[j] >> s) & 255)); return d < 75; };
  for (let i = 0; i < n; i++) if (!done[i] && lit(i)) {
    const l = lab[i], px = [i]; done[i] = 1;
    for (let k = 0; k < px.length; k++) for (const j of around(P, px[k], 1)) if (!done[j] && lab[j] === l && lit(j) && (alike(px[k], j) || px.length < 4)) { done[j] = 1; px.push(j); }
    // (in the middle of its part it is a drawn detail, a knuckle, a button: it would leave a hole)
    if (px.length > 3 || px.every(k => beside(P, k).filter(j => lab[j] === l).length === 4) || px.some(k => around(P, k, 1).filter(j => lab[j] === l).length > 5)) continue;
    const near = new Set(px.flatMap(k => around(P, k, 3))), votes = new Map(); let own = 0;
    for (const j of near) if (lit(j) && !px.includes(j) && px.some(k => alike(k, j))) { if (lab[j] === l) own++; else votes.set(lab[j], (votes.get(lab[j]) || 0) + 1); }
    const to = [...votes].sort((a, b) => b[1] - a[1])[0];
    if (!own && to && to[1] >= 2) for (const k of px) lab[k] = to[0];
  }
}

/**
 * The end of a sash or a belt that hangs over a thigh: a piece of another colour than the cloth of the legs that goes on in the same colour over the waist. It hangs from the
 * body: on the thigh it would be torn off with every step, and what the other leg hides of it would be loose bits. (changes lab and the masks)
 */
function hanging(P, lab, masks, id, otherId, told) {
  const m = masks[id], o = masks[otherId], body = masks.torso, { n, w, key, dark } = P; if (!m || !o) return;
  const as0 = (a, b) => [16, 8, 0].reduce((d, q) => d + Math.abs(((a >> q) & 255) - ((b >> q) & 255)), 0) < 60, seen = new Map(); for (let i = 0; i < n; i++) if (o[i] && !dark[i] && lumOf(key[i]) >= lumOf(P.line) + 34) seen.set(key[i], (seen.get(key[i]) || 0) + 1);
  // (the colour that covers most of the other thigh: its cloth)
  const cloth = [...seen.keys()].reduce((b, k) => { const v = [...seen].reduce((s, [q, c]) => s + (as0(k, q) ? c : 0), 0); return v > b[1] ? [k, v] : b; }, [0, -1])[0], as = (a, b, most) => [16, 8, 0].reduce((d, q) => d + Math.abs(((a >> q) & 255) - ((b >> q) & 255)), 0) < most, lit = i => !dark[i] && lumOf(key[i]) >= lumOf(P.line) + 34, odd = i => m[i] && lit(i) && !as(key[i], cloth, 150);
  let legs = 0, all = 0; for (let i = 0; i < n; i++) if (m[i] && lit(i)) { all++; if (!odd(i)) legs++; }
  if (legs < 0.2 * all) return;   // (nothing like the other leg here: that is how this one looks)
  const done = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (odd(i) && !done[i]) {
    const px = [i]; done[i] = 1;
    for (let k = 0; k < px.length; k++) for (const j of around(P, px[k], 1)) if (odd(j) && !done[j] && as(key[px[k]], key[j], 130)) { done[j] = 1; px.push(j); }
    const from = px.filter(k => around(P, k, 2).some(j => body[j] && lit(j) && as(key[k], key[j], 60))).length, light = px.reduce((s, k) => s + lumOf(key[k]), 0) / px.length, y0 = Math.min(...px.map(k => (k / w) | 0)), y1 = Math.max(...px.map(k => (k / w) | 0));
    // (a big piece that comes out from under the belt at the top of the thigh: a strap or a buckle lower down stays on the leg)
    let top = Infinity; for (let i2 = 0; i2 < n; i2++) if (m[i2]) { top = Math.min(top, (i2 / w) | 0); }
    if (px.length < Math.max(6, 0.12 * all) || from < 4 || light < lumOf(P.line) + 100 || y1 - y0 < 3 || y0 > top + Math.max(2, 0.02 * P.H)) continue;
    const take = new Set(px); for (const k of px) for (const j of around(P, k, 1)) if (m[j] && dark[j]) take.add(j);
    for (const k of take) { lab[k] = L.torso; m[k] = 0; body[k] = 1; }
    told(take.size);
  }
}

/** a colour hardly lighter than the outline: what is left of it beside a line */
const lumOf = k => 0.3 * ((k >> 16) & 255) + 0.59 * ((k >> 8) & 255) + 0.11 * (k & 255), nearInk = (P, i) => lumOf(P.key[i]) < lumOf(P.line) + 34;
/**
 * An arm without what hangs beside it (the dark inside of a cape, hair): the pieces with colour on the bone, outlined again. A black arm stays what is near the bone.
 * pic: colour keys, a → b: the bone
 */
function bareArm(P, pic, a, b, thick) {
  const { w, n } = P, ink = lumOf(P.line) + 34, lit = i => pic[i] && pic[i] !== P.line && lumOf(pic[i]) >= ink, off = i => segDist(i % w + 0.5, ((i / w) | 0) + 0.5, a, b), keep = new Uint8Array(n);
  let core = 0, seen = 0, dim = 0;
  const wide = [];
  for (let i = 0; i < n; i++) if (pic[i]) { const d = off(i); if (d < 0.03 * P.H + 0.8) { core++; if (lit(i)) seen++; } if (lit(i)) wide.push(d); else if (d > 0.06 * P.H && pic[i] !== P.line) dim++; }
  if (!dim) return pic;   // nothing dark beside it
  if (seen < 0.35 * core || wide.length < 6) { for (let i = 0; i < n; i++) if (pic[i] && off(i) <= 0.06 * P.H) keep[i] = 1; }
  else for (const px of areas(P, lit)) if (px.length > 0.05 * wide.length && px.some(i => off(i) < 0.05 * P.H + 1)) for (const i of px) keep[i] = 1;
  // what is between them on the bone (a shadow, the line of a cuff)
  const on = keep.slice();
  for (let i = 0; i < n; i++) if (pic[i] && !keep[i] && off(i) < 0.025 * P.H + 0.5) on[i] = 1;
  const out = new Uint32Array(n);
  for (let i = 0; i < n; i++) if (on[i]) out[i] = pic[i];
  if (!on.some(v => v)) return pic;   // (its pixels are nowhere near its bone)
  for (let t = 0, edge = on; t < thick; t++) { const next = edge.slice(); for (let i = 0; i < n; i++) if (!edge[i] && beside(P, i).some(j => edge[j])) { next[i] = 1; out[i] = P.line; } edge = next; }
  return out;
}
/** the most common colour of the pixels of m that are next to the top of it (like ones count together) */
function mainColor(P, m) {
  const { w, n, key, dark } = P, c = new Map();
  let y0 = Infinity;
  for (let i = 0; i < n; i++) if (m[i] && !dark[i]) y0 = Math.min(y0, (i / w) | 0);
  const here = i => m[i] && !dark[i] && ((i / w) | 0) <= y0 + Math.max(3, 0.05 * P.H);
  let black = 0, all = 0;
  for (let i = 0; i < n; i++) if (here(i)) { all++; if (nearInk(P, i)) black++; }
  // (black cloth is hardly lighter than the outline)
  for (let i = 0; i < n; i++) if (here(i) && (black > 0.5 * all || !nearInk(P, i))) c.set(key[i], (c.get(key[i]) || 0) + 1);
  let best = 0, bv = 0;
  const l = [...c].map(([k, v]) => [k, (k >> 16) & 255, (k >> 8) & 255, k & 255, v]);
  for (const a of l) { let v = 0; for (const b of l) if (Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) + Math.abs(a[3] - b[3]) < 30) v += b[4]; v += 0.01 * a[4]; if (v > bv) { bv = v; best = a[0]; } }
  return best;
}
/** the part a leg goes up under */
const SEAM = { leg_front_upper: "torso", leg_back_upper: "torso", leg_front_lower: "leg_front_upper", leg_back_lower: "leg_back_upper" };
/**
 * Colours for the hidden pixels `add` of a limb: its own going on along `flow`, never the nearly black ones beside a line. Where it goes up under the next part and
 * both are one cloth, what is drawn there: then the joint can't be seen when it bends.
 */
function hiddenColors(P, m, add, flow, over, few, share = 0.06) {
  const { w, n, key, dark } = P, src = m.slice(), seam = [];
  let left = 0, all = 0;
  for (let i = 0; i < n; i++) if (m[i] && !dark[i]) { all++; if (nearInk(P, i)) src[i] = 0; else left++; }
  // (black cloth is nearly black everywhere)
  const col = fillColors(P, left > 0.6 * all ? src : m, add, flow, few ? 0.03 : 0);
  if (over) for (let i = 0; i < n; i++) if (m[i] && !dark[i]) for (const j of beside(P, i)) if (over[j] && !dark[j] && sameCloth(P, i, j)) { seam.push(i); break; }
  if (seam.length >= Math.max(2, 0.02 * P.H)) {
    const some = seam.filter((_, k) => k % Math.ceil(seam.length / 6) === 0), own = new Uint8Array(n), d = 1 + 0.02 * P.H;   // (a pocket or a seam further up would be there twice)
    for (let i = 0; i < n; i++) if (add[i] && over[i] && !dark[i] && some.some(j => sameCloth(P, i, j)) && seam.some(j => Math.abs(i % w - j % w) <= 1 && Math.abs(((i / w) | 0) - ((j / w) | 0)) <= d)) own[i] = 1;
    const c = fillColors(P, own, add, flow, share);
    for (let i = 0; i < n; i++) if (own[i] && share < 0.1) col[i] = key[i]; else if (add[i] && over[i] && c[i]) col[i] = c[i];
  }
  return col;
}

/** the outline of the invented pixels: as thick as the drawing has it, and none where a forearm lies on its own upper arm (changes pic) */
function rims(P, pic, m, add, col, thick, under, draw = false) {
  const { w, n } = P, on = i => m[i] || add[i];
  let edge = [];
  const far = new Int8Array(n).fill(-1);
  for (let i = 0; i < n; i++) if (add[i]) {
    const x = i % w, out = [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w < n ? i + w : -1].filter(j => j < 0 || !on(j));
    if (!out.length) continue;
    if (under && out.every(j => j >= 0 && under[j])) pic[i] = col[i] || pic[i]; else { far[i] = 1; edge.push(i); if (draw) pic[i] = P.line; }
  }
  for (let t = 2; t <= thick; t++) {
    const next = [];
    for (const i of edge) for (const j of beside(P, i)) if (add[j] && far[j] < 0 && !(under && under[j] && pic[j] === col[j] && !P.op[j])) { far[j] = t; pic[j] = P.line; next.push(j); }
    edge = next;
  }
}

/** the collar goes on behind the lower edge of the head, as wide as the two touch: it doesn't open when the head comes up a little (changes pic) */
function collar(P, pic, masks, up, lined) {
  const { w, n, key, dark } = P, own = [];
  for (let i = w; i < n; i++) {
    if (!masks.torso[i] || !masks.head[i - w]) continue;
    let c = P.line;   // (its own outline goes on as outline)
    for (let k = 0, j = i; k <= up && j < n && masks.torso[j]; k++, j += w) if (!dark[j]) { c = key[j]; break; }
    for (let k = 1, j = i - w; k <= up && j >= 0 && masks.head[j]; k++, j -= w) { pic[j] = c; own.push(j); }
  }
  // its sides are outlined: a column of colour next to nothing would be loose dots beside the neck
  const side = own.filter(j => !pic[j - 1] || !pic[j + 1]);
  if (lined) for (const j of side) pic[j] = P.line;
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
