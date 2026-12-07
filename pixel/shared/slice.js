/**
 * Standing picture → rig: the parts are CUT FROM THE PICTURE (side view, facing right), no AI. Every opaque pixel
 * belongs to exactly one part, so the rest pose is the standing picture, pixel for pixel. What another part hides
 * (the thigh under the tabard, the chest behind the near arm, a far leg that can't be seen at all) is filled in from
 * the part's own colours, only under parts that are drawn in front of it. Pure functions on RGBA arrays
 * (browser + Node, no node: modules); nothing here changes its inputs. Rig format: rig-spec.md.
 *
 *   SLICE_PARTS                          the parts; label i + 1 = SLICE_PARTS[i]
 *   guessJoints(frame)                   → { neck, waist, shoulder_front, … } in frame pixels, null = no such limb
 *   guessLabels(frame, joints)           → Uint8Array(w · h), 0 = empty
 *   cleanLabels(frame, labels, joints)   labels from outside made usable: every opaque pixel has a part, the rest none
 *   rigFromLabels(frame, labels, joints) → { rig, report: { match, warnings } }
 *
 * frame = { rgba, w, h } (the standing picture cropped to its content, e.g. frameFromRegion of character.js). The
 * rig's world = the same pixels: every part turns around exactly the point `joints` says.
 *
 * How the guess works: the picture is split along its dark outlines into patches; the neck, the feet and the near
 * arm are looked for in the picture, the other joints are placed between them; whole patches then go to the part
 * whose bone they lie on (cape and skirt by colour and place), and outlines go to the part in front.
 *
 * Two things are looked for before that, and a figure that has neither is cut as if they didn't exist:
 *   heldThing   a staff, sword, banner … drawn in a hand: what comes off the figure when that hand is taken away, and its
 *               other end on the far side of the hand. It is one part (`held`) hanging on that hand, and the rest of the
 *               figure is measured as if it weren't there (a staff beside the head is not a wide head).
 *   robeOf      a robe / gown / coat down to the shoes. It is one part (`skirt`) hanging from the waist, there are no
 *               thighs (hip_* = null), the lower legs are just the shoes (knee_* = the ankle, under the hem).
 */
import { PART_SPEC, FRONT_OF } from "./parts.js";
import { rotateSprite, placeSprite } from "./rig.js";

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
  ...Object.entries(PART_SPEC).map(([id, s]) => ({ id, name: s.name, color: COLORS[id], parent: s.parent, z: Z[id] })),
  // (labels are stored as numbers: new parts only at the end)
  { id: "skirt", name: "裙摆", color: COLORS.skirt, parent: "torso", z: Z.skirt },
  { id: "held", name: "手里的东西", color: COLORS.held, parent: "arm_back_lower", z: HELD_Z.back }
].map(Object.freeze));
/** joints in the order the editor shows them: name, and the part that turns there (hand_front = where the weapon is held) */
export const SLICE_JOINTS = Object.freeze([
  ["neck", "脖子", "head"], ["waist", "腰", "torso"],
  ["shoulder_front", "近侧肩", "arm_front_upper"], ["elbow_front", "近侧肘", "arm_front_lower"], ["hand_front", "近侧手", null],
  ["shoulder_back", "远侧肩", "arm_back_upper"], ["elbow_back", "远侧肘", "arm_back_lower"], ["hand_back", "远侧手", null],
  ["hip_front", "近侧胯", "leg_front_upper"], ["knee_front", "近侧膝", "leg_front_lower"],
  ["hip_back", "远侧胯", "leg_back_upper"], ["knee_back", "远侧膝", "leg_back_lower"], ["cape", "披风", "cape"],
  ["held", "手里的东西握的地方", "held"]
].map(([id, name, part]) => Object.freeze({ id, name, part })));

const L = Object.fromEntries(SLICE_PARTS.map((p, i) => [p.id, i + 1]));          // id → label
const ZL = [-1, ...SLICE_PARTS.map(p => p.z)];                                   // label → z
const JOINT_OF = Object.fromEntries(SLICE_JOINTS.filter(j => j.part).map(j => [j.part, j.id]));
const WEAPON_Z = 8.5;

// ─── the picture ───────────────────────────────────────────────────────────────

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const half = v => Math.floor(v) + 0.5;
const pt = (x, y) => ({ x: half(x), y: half(y) });
const lum = (r, g, b) => 0.3 * r + 0.59 * g + 0.11 * b;

/** what the steps below need to know about a picture: opaque, outline-dark, colour key, silhouette box */
function look(frame) {
  const { rgba, w, h } = frame, n = w * h;
  const op = new Uint8Array(n), dark = new Uint8Array(n), key = new Uint32Array(n);
  let x0 = w, x1 = -1, y0 = h, y1 = -1;
  const edge = new Map();
  for (let i = 0; i < n; i++) {
    if (rgba[i * 4 + 3] < 128) continue;
    op[i] = 1;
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
  return { rgba, w, h, n, op, dark, key, line, hasLines: dark.some(v => v), x0, x1, y0, y1, H: y1 - y0 + 1 };
}

const cool = (P, i) => P.rgba[i * 4 + 2] > P.rgba[i * 4] + 12;

/**
 * Patches: areas between outlines. Bluish and other colours never share a patch, and areas that only touch through
 * a gap of one pixel are separate. → { id: Int16Array (−1 = none), list: [{ n, cx, cy, x0, x1, y0, y1, cool, px }] }
 */
function patches(P) {
  const { w, n, op, dark } = P;
  const inside = i => op[i] && !dark[i];
  // cores: 2 × 2 blocks of one kind
  const core = new Uint8Array(n);
  for (let y = 0; y < P.h - 1; y++) for (let x = 0; x < w - 1; x++) {
    const i = y * w + x, q = [i, i + 1, i + w, i + w + 1];
    if (q.every(inside) && q.every(j => cool(P, j) === cool(P, i))) for (const j of q) core[j] = 1;
  }
  const id = new Int16Array(n).fill(-1), list = [];
  const grow = (s, ok, linked) => {
    const k = list.length, px = [s];
    id[s] = k;
    for (let a = 0; a < px.length; a++) {
      const i = px[a], x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j < 0 || j >= n || id[j] >= 0 || !inside(j) || !ok(j) || cool(P, i) !== cool(P, j)) continue;
        if (!linked(i, j)) continue;
        id[j] = k; px.push(j);
      }
    }
    list.push({ px });
  };
  // two core pixels belong together when a 2 × 2 block holds both
  const block = (i, j) => {
    const full = a => a >= 0 && a + w + 1 < n && a % w < w - 1 && [a, a + 1, a + w, a + w + 1].every(q => inside(q) && cool(P, q) === cool(P, a));
    const a = Math.min(i, j);
    return Math.abs(i - j) === 1 ? full(a) || full(a - w) : full(a) || (a % w > 0 && full(a - 1));
  };
  for (let s = 0; s < n; s++) if (core[s] && id[s] < 0) grow(s, j => core[j], block);
  const cores = list.length;
  for (let s = 0; s < n; s++) if (inside(s) && id[s] < 0) grow(s, j => !core[j], () => true);
  for (let k = 0; k < list.length; k++) {
    const p = list[k];
    let sx = 0, sy = 0, c = 0;
    Object.assign(p, { n: p.px.length, core: k < cores, x0: w, x1: -1, y0: P.h, y1: -1 });
    for (const i of p.px) {
      const x = i % w, y = (i / w) | 0;
      sx += x + 0.5; sy += y + 0.5; c += cool(P, i) ? 1 : 0;
      p.x0 = Math.min(p.x0, x); p.x1 = Math.max(p.x1, x); p.y0 = Math.min(p.y0, y); p.y1 = Math.max(p.y1, y);
    }
    p.cx = sx / p.n; p.cy = sy / p.n; p.cool = c > p.n / 2;
    // patches it touches without an outline in between: patch → how many pixel edges
    p.touch = new Map();
    for (const i of p.px) {
      const x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < n && id[j] >= 0 && id[j] !== k) p.touch.set(id[j], (p.touch.get(id[j]) || 0) + 1);
    }
  }
  return { id, list };
}

/** patches plus the ones painted onto them (a cross on a pauldron, the trim of a tabard): they touch the group more than any bigger patch */
function withDetails(pat, seeds, ok) {
  const set = new Set(seeds);
  for (let more = true; more;) {
    more = false;
    for (const p of pat.list) {
      if (set.has(p) || !p.touch.size || !ok(p)) continue;
      let a = 0, b = 0;
      for (const [k, c] of p.touch) if (set.has(pat.list[k])) a += c; else if (pat.list[k].n > p.n && pat.list[k].n > 6) b += c;
      if (a > b) { set.add(p); more = true; }
    }
  }
  return [...set];
}
/** middle and size of several patches as one */
function together(list) {
  const px = list.flatMap(p => p.px), n = px.length;
  return {
    px, n, cx: list.reduce((s, p) => s + p.cx * p.n, 0) / n, cy: list.reduce((s, p) => s + p.cy * p.n, 0) / n,
    x0: Math.min(...list.map(p => p.x0)), x1: Math.max(...list.map(p => p.x1)), y0: Math.min(...list.map(p => p.y0)), y1: Math.max(...list.map(p => p.y1)), list
  };
}

/** silhouette runs of a row: [[x0, x1], …] */
function runs(P, y) {
  const out = [];
  if (y < 0 || y >= P.h) return out;
  for (let x = 0, s = -1; x <= P.w; x++) {
    const o = x < P.w && P.op[y * P.w + x];
    if (o && s < 0) s = x;
    if (!o && s >= 0) { out.push([s, x - 1]); s = -1; }
  }
  return out;
}

// ─── joints ────────────────────────────────────────────────────────────────────

/** everything measured on the picture for the guess (shared by guessJoints and guessLabels) */
function measure(P) {
  const { w, H, y0, y1 } = P;
  if (P.x1 < 0) return null;
  const pat = patches(P);

  // neck: below the widest part of the head the figure gets narrower and / or a dark line crosses it (chin, collar)
  let neckY = y0 + 0.32 * H, nb = -Infinity, wide = 0;
  for (let y = y0; y < y0 + 0.5 * H; y++) {
    const rs = runs(P, y);
    if (!rs.length) continue;
    const a = rs[0][0], b = rs.at(-1)[1], wd = b - a + 1;
    wide = Math.max(wide, wd);
    const f = (y + 0.5 - y0) / H;
    if (f < 0.1) continue;
    let d = 0;
    for (let x = a; x <= b; x++) d += P.dark[y * w + x];
    const s = (1 - wd / wide) + d / wd - 2.2 * ((f - 0.31) / 0.2) ** 2;
    if (s > nb) { nb = s; neckY = y + 0.5; }
  }
  const nr = runs(P, Math.floor(neckY)), hr = [];
  const ground = y1 + 1, B = ground - neckY;   // B: neck to soles
  const row = t => neckY + t * B;
  for (let y = y0; y < neckY; y++) for (const r of runs(P, y)) hr.push((r[0] + r[1] + 1) / 2);
  const headX = hr.reduce((a, b) => a + b, 0) / Math.max(1, hr.length);
  const neckX = nr.length ? ((nr[0][0] + nr.at(-1)[1] + 1) / 2 * 2 + headX) / 3 : headX;

  // feet: what stands on the ground line; the near one is further left (the body turns a little toward the viewer)
  const occ = new Uint8Array(w), low = Math.max(2, Math.round(0.05 * H));
  for (let y = y1 - low + 1; y <= y1; y++) for (let x = 0; x < w; x++) if (P.op[y * w + x]) occ[x] = 1;
  let feet = [];
  for (let x = 0, s = -1; x <= w; x++) {
    if (x < w && occ[x]) { if (s < 0) s = x; } else if (s >= 0) { feet.push([s, x - 1]); s = -1; }
  }
  feet = feet.filter(f => f[1] - f[0] + 1 >= Math.max(2, 0.05 * H)).sort((a, b) => (b[1] - b[0]) - (a[1] - a[0])).slice(0, 2).sort((a, b) => a[0] - b[0]);
  if (!feet.length) feet = [[Math.floor(neckX - 0.08 * H), Math.floor(neckX + 0.08 * H)]];
  const t = y => (y - neckY) / B;
  const ankles = feet.map(([a, b]) => {
    // the shin just above the foot: the toes stick out to the right, so the ankle sits over the heel
    const heel = a + Math.min(b - a + 1, 0.18 * H) / 2 + 0.5;
    let s = 0, c = 0;
    for (const p of pat.list) if (t(p.y0) > 0.6 && p.cx > a - 1 && p.cx < heel + 0.1 * H) for (const i of p.px) {
      const y = t(((i / w) | 0) + 0.5);
      if (y > 0.76 && y < 0.9) { s += i % w + 0.5; c++; }
    }
    return { x: c >= 4 ? (2 * s / c + heel) / 3 : heel, y: ground - 0.06 * H };
  });

  // near arm: the biggest patch at shoulder height on the near side, and the forearm patch below it
  const near = (want, dx) => {
    let best = null;
    for (const p of pat.list) {
      if (!p.core || p.cy < neckY) continue;
      const s = want(p);
      if (s > 0 && (!best || p.n * s > best.s)) best = { p, s: p.n * s };
    }
    return best && best.p;
  };
  const g = (v, m, s) => Math.exp(-(((v - m) / s) ** 2));
  const sh0 = near(p => (t(p.cy) > 0.02 && t(p.cy) < 0.3 && p.y0 >= neckY - 0.06 * H && p.cx < neckX + 0.02 * H && p.x1 < neckX + 0.07 * H && p.y1 < row(0.36) ? g(p.cx, neckX - 0.09 * H, 0.1 * H) : 0));
  const sh = sh0 && together(withDetails(pat, [sh0], p => p.y0 >= neckY - 0.03 * H && p.cx < neckX && t(p.cy) < 0.24));
  const shoulder = sh && sh.n >= 0.004 * H * H ? { x: (sh.cx * 2 + (sh.x0 + sh.x1 + 1) / 2) / 3, y: Math.min(sh.cy, row(0.16)) } : { x: neckX - 0.05 * H, y: row(0.1) };
  const fa0 = near(p => (!p.cool && t(p.cy) > 0.24 && t(p.cy) < 0.56 && p.y1 - p.y0 < 0.45 * B && p !== sh0 ? g(p.cx, shoulder.x, 0.07 * H) * g(t(p.cy), 0.38, 0.2) : 0));
  const fa = fa0 && together(withDetails(pat, [fa0], p => p.n < fa0.n && p.y1 - fa0.y1 < 3 && p.y0 >= fa0.y0 && Math.abs(p.cx - fa0.cx) < 0.09 * H));
  let elbow, hand;
  if (fa && fa.n >= 0.004 * H * H) {
    const end = y => { let s = 0, c = 0; for (const i of fa.px) if (((i / w) | 0) === y) { s += i % w + 0.5; c++; } return c ? s / c : fa.cx; };
    elbow = { x: (end(fa.y0) + end(fa.y0 + 1) + shoulder.x) / 3, y: fa.y0 - 0.01 * H };
    hand = { x: (end(fa.y1 - 2) + fa.cx) / 2, y: fa.y1 - 0.02 * H };
  } else {
    elbow = { x: shoulder.x, y: row(0.28) };
    hand = { x: shoulder.x + 0.02 * H, y: row(0.47) };
  }
  return { P, pat, row, t, B, neckX, neckY, ground, feet, ankles, shoulder, elbow, hand, sh, fa };
}

/** areas of `on` pixels that touch: [[pixel, …], …] */
function areas(P, on) {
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
const beside = (P, i) => { const x = i % P.w; return [x > 0 ? i - 1 : -1, x < P.w - 1 ? i + 1 : -1, i - P.w, i + P.w].filter(j => j >= 0 && j < P.n); };

/** the long axis of some pixels: their middle and the direction */
function axisOf(P, px) {
  const pts = px.map(i => [i % P.w + 0.5, ((i / P.w) | 0) + 0.5]), n = pts.length, mx = pts.reduce((s, q) => s + q[0], 0) / n, my = pts.reduce((s, q) => s + q[1], 0) / n;
  let xx = 0, yy = 0, xy = 0;
  for (const [x, y] of pts) { xx += (x - mx) ** 2; yy += (y - my) ** 2; xy += (x - mx) * (y - my); }
  const a = Math.atan2(2 * xy, xx - yy) / 2;
  return { pts, mx, my, ux: Math.cos(a), uy: Math.sin(a) };
}

/**
 * A long thing held in a hand, drawn in the picture itself: take a hand-sized patch away and something thin and long comes
 * off the figure; what lies in line with it on the other side of the hand belongs to it too (the lower half of a staff,
 * against the robe). → { px: pixels, grip: { x, y }, side: "front" | "back" } or null.
 */
function heldThing(M) {
  const { P, pat, t } = M, { w, H, n, op, dark, rgba } = P;
  let best = null;
  if (!P.hasLines) return null;
  for (const p of pat.list) {
    if (p.n < 0.0012 * H * H || p.n > 0.02 * H * H || t(p.cy) < 0.02 || t(p.cy) > 0.65 || p.y1 - p.y0 > 0.2 * H || p.x1 - p.x0 > 0.2 * H) continue;
    const zone = new Set(p.px);
    for (const i of p.px) for (const j of around(P, i, 1)) if (op[j]) zone.add(j);
    const parts = areas(P, i => op[i] && !zone.has(i)).sort((a, b) => b.length - a.length), off = [];
    for (const px of parts.slice(1)) {
      let far = 0, ground = false;
      for (const i of px) { far = Math.max(far, Math.hypot(i % w + 0.5 - p.cx, ((i / w) | 0) + 0.5 - p.cy)); if (((i / w) | 0) >= P.y1 - 1) ground = true; }
      // (a leg comes off too when the thigh is taken away: it stands on the ground and is all there is below)
      if (far >= 0.25 * H && px.length >= 0.004 * H * H && px.length <= 0.2 * H * far && !(ground && t(p.cy) > 0.4)) off.push({ px, far });
    }
    for (const o of off) if (!best || o.far > best.far) best = { p, zone, far: o.far, off: off.map(q => q.px).flat() };
  }
  if (!best) return null;
  const { p, zone } = best, mine = new Set(best.off), hand = new Set(p.px);
  const mx = best.off.reduce((s, i) => s + i % w + 0.5, 0) / best.off.length, my = best.off.reduce((s, i) => s + ((i / w) | 0) + 0.5, 0) / best.off.length;
  const l = Math.hypot(p.cx - mx, p.cy - my) || 1, ux = (p.cx - mx) / l, uy = (p.cy - my) / l;
  const along = i => (i % w + 0.5 - p.cx) * ux + (((i / w) | 0) + 0.5 - p.cy) * uy, across = i => (i % w + 0.5 - p.cx) * -uy + (((i / w) | 0) + 0.5 - p.cy) * ux;
  // colours of the part that sticks out
  const cols = [...new Set(best.off.filter(i => !dark[i]).map(i => P.key[i]))].map(k => [(k >> 16) & 255, (k >> 8) & 255, k & 255]);
  const known = i => cols.some(c => Math.hypot(c[0] - rgba[i * 4], c[1] - rgba[i * 4 + 1], c[2] - rgba[i * 4 + 2]) < 40);
  const line = [];
  for (const q of pat.list) {
    if (q === p || q.px.some(i => mine.has(i))) continue;
    const s = q.px.map(along), a = Math.min(...s), b = Math.max(...s), off = q.px.reduce((v, i) => v + Math.abs(across(i)), 0) / q.n;
    if (a < 0 || q.n > 3.2 * (b - a + 1) + 2 || q.px.filter(known).length < 0.6 * q.n) continue;
    if (q.px.filter(i => Math.abs(across(i)) <= 0.05 * H + 1 + 0.06 * along(i)).length >= 0.85 * q.n) line.push({ q, a, b, off });
  }
  const taken = [];
  for (const e of line.sort((a, b) => a.off - b.off)) if (!taken.some(o => Math.min(e.b, o.b) - Math.max(e.a, o.a) > 0.3 * Math.min(e.b - e.a, o.b - o.a))) taken.push(e);
  let end = 0.04 * H;
  for (const e of taken.sort((a, b) => a.a - b.a)) if (e.a - end <= 0.1 * H) { end = Math.max(end, e.b); for (const i of e.q.px) mine.add(i); }
  // between the hand and the thing: what has the hand's colour is hand
  const skin = i => p.px.some(j => Math.hypot(rgba[i * 4] - rgba[j * 4], rgba[i * 4 + 1] - rgba[j * 4 + 1], rgba[i * 4 + 2] - rgba[j * 4 + 2]) < 45);
  for (const i of zone) if (!dark[i] && !hand.has(i) && pat.list[pat.id[i]]?.n < 0.004 * H * H && !skin(i) && around(P, i, 1).some(j => mine.has(j))) mine.add(i);
  // which hand: the near one when it is the forearm that was found, else the far one
  const side = Math.hypot(p.cx - M.hand.x, p.cy - M.hand.y) < 0.12 * H && p.cx < M.neckX + 0.1 * H ? "front" : "back";
  // its outline: what isn't the outline of something else too (in front of the body it keeps that as well)
  const body = i => op[i] && !dark[i] && !mine.has(i), rim = [];
  for (const i of mine) if (!dark[i]) for (const j of around(P, i, 1)) if (op[j] && dark[j] && !mine.has(j) && (side === "front" ? !beside(P, j).some(k => hand.has(k)) : !beside(P, j).some(body))) rim.push(j);
  for (const j of rim) mine.add(j);
  // the grip: the point of its axis in the middle of the hand
  const { mx: ax, my: ay, ux: vx, uy: vy } = axisOf(P, [...mine]), k = (p.cx - ax) * vx + (p.cy - ay) * vy, q = { x: ax + k * vx, y: ay + k * vy };
  return { px: [...mine], grip: Math.hypot(q.x - p.cx, q.y - p.cy) < 0.08 * H ? q : { x: p.cx, y: p.cy }, side };
}

/**
 * Cloth down to the shoes: one wide closed shape from the hips to just above the ground, and no boot or trouser leg standing
 * on the ground. → { hem: its lowest row } or null.
 */
function robeOf(M) {
  const { P, t, ground } = M, { H } = P;
  const span = y => { const r = runs(P, y), w = r.length ? r.at(-1)[1] - r[0][0] + 1 : 0; return { w, full: r.reduce((s, q) => s + q[1] - q[0] + 1, 0) / Math.max(1, w) }; };
  let least = Infinity, low = 0;
  for (let y = Math.ceil(M.row(0.68)); y <= M.row(0.86); y++) {
    const s = span(y);
    if (s.full < 0.9 || s.w < 0.3 * H) return null;
    least = Math.min(least, s.w); low = s.w;
  }
  if (!low) return null;
  let hem = P.y1;
  while (hem > M.row(0.86) && (span(hem).full < 0.9 || span(hem).w < 0.75 * low)) hem--;
  if (P.y1 - hem > 0.1 * H) return null;
  if (M.pat.list.some(p => p.y1 >= ground - 3 && p.y0 <= hem - 0.05 * H && p.y1 > hem && p.x1 - p.x0 < 0.25 * H)) return null;
  return { hem };
}

const seen = new WeakMap();
function measureAll(frame) {
  const full = look(frame);
  let M = full.x1 < 0 ? null : measure(full);
  if (!M) return null;
  const held = heldThing(M);
  if (held) {
    const rgba = frame.rgba.slice();
    for (const i of held.px) rgba[i * 4 + 3] = 0;
    M = measure(look({ ...frame, rgba }));
    M.held = held;
  }
  M.robe = robeOf(M);
  return M;
}
const measured = frame => {
  let m = seen.get(frame.rgba);
  if (!m || m.w !== frame.w || m.h !== frame.h) { m = { w: frame.w, h: frame.h, m: measureAll(frame) }; seen.set(frame.rgba, m); }
  return m.m;
};

const EMPTY_JOINTS = Object.freeze(Object.fromEntries(SLICE_JOINTS.map(j => [j.id, null])));

export function guessJoints(frame) {
  const M = measured(frame);
  if (!M) return { ...EMPTY_JOINTS };
  const { P, row, neckX, neckY, ankles, shoulder, elbow, hand } = M, { H } = P;
  const mid = ankles.reduce((s, a) => s + a.x, 0) / ankles.length;
  const waistX = (2 * neckX + mid) / 3 + 0.02 * H, waistY = row(0.36);
  const an = ankles[0], af = ankles.at(-1);
  const along = (a, k) => waistX + (a.x - waistX) * k;
  // the knee: on the line to the ankle, pulled to what is drawn there
  const cloth = new Set([...capePatches(M), ...skirtPatches(M, capePatches(M))]);
  const kneeX = (a, lo, hi) => {
    const x0 = along(a, 0.8);
    let s = 0, c = 0;
    for (const p of M.pat.list) if (!cloth.has(p)) for (const i of p.px) {
      const x = i % P.w + 0.5, y = M.t(((i / P.w) | 0) + 0.5);
      if (y > 0.62 && y < 0.78 && x > lo && x < hi && Math.abs(x - x0) < 0.09 * H) { s += x; c++; }
    }
    return c >= 6 ? (x0 + 2 * s / c) / 3 : x0;
  };
  const split = ankles.length > 1 ? (an.x + af.x) / 2 : null;
  const far = farPatches(M, waistX);
  if (M.robe) far.shoulder = null;   // (a collar, not a shoulder)
  const sb = far.shoulder || { x: neckX + 0.06 * H, y: row(0.1) };
  const hb = far.hand || { x: sb.x + 0.01 * H, y: row(0.47) };
  const eb = { x: (sb.x + hb.x) / 2, y: row(0.28) };
  const cape = capePatches(M).length > 0;
  const own = M.held && { [`hand_${M.held.side}`]: pt(M.held.grip.x, M.held.grip.y) };
  const robe = M.robe && robeFeet(M);
  return {
    neck: pt(neckX, neckY), waist: pt(waistX, waistY),
    shoulder_front: pt(shoulder.x, shoulder.y), elbow_front: pt(elbow.x, elbow.y), hand_front: pt(hand.x, hand.y),
    shoulder_back: pt(sb.x, sb.y), elbow_back: pt(eb.x, eb.y), hand_back: pt(hb.x, hb.y),
    hip_front: pt(along(an, 0.2), row(0.43)), knee_front: pt(kneeX(an, -1, split ?? P.w), row(0.72)),
    hip_back: pt(along(af, 0.2), row(0.43)), knee_back: pt(kneeX(af, split ?? -1, P.w), row(0.72)),
    cape: cape ? pt((neckX + shoulder.x) / 2, row(0.06)) : null,
    held: M.held ? pt(M.held.grip.x, M.held.grip.y) : null,
    ...own, ...robe
  };
}

/** the ankles under the hem of a robe (a second shoe that can't be seen is behind the first; no shoe at all: no feet) */
function robeFeet(M) {
  const { P, robe, ground } = M, occ = new Uint8Array(P.w), out = { hip_front: null, hip_back: null, knee_front: null, knee_back: null };
  for (let y = robe.hem + 1; y < ground; y++) for (let x = 0; x < P.w; x++) if (P.op[y * P.w + x] && (y === P.y1 || !P.dark[y * P.w + x])) occ[x] = 1;
  const feet = [];
  for (let x = 0, s = -1; x <= P.w; x++) if (x < P.w && occ[x]) { if (s < 0) s = x; } else if (s >= 0) { if (x - s >= Math.max(2, 0.05 * P.H)) feet.push([s, x - 1]); s = -1; }
  if (!feet.length) return out;
  const two = feet.sort((a, b) => b[1] - b[0] - a[1] + a[0]).slice(0, 2).sort((a, b) => a[0] - b[0]);
  // over the heel: the toes point forward
  const ankle = ([a, b]) => pt(a + Math.min(b - a + 1, 0.12 * P.H) / 2, robe.hem - 0.03 * P.H);
  return { ...out, knee_front: ankle(two[0]), knee_back: ankle(two.at(-1)) };
}

/** patches on the front rim: the far shoulder and the far hand */
function farPatches(M, waistX) {
  const { P, pat, t, neckX, neckY } = M, out = { shoulder: null, hand: null, sh: [], ha: [] };
  for (const p of pat.list) {
    if (p.cy < neckY || p.n < 3) continue;
    const rim = p.px.some(i => { const y = (i / P.w) | 0, r = runs(P, y).at(-1); return r && r[1] - (i % P.w) <= 2; });
    if (!rim) continue;
    if (t(p.cy) < 0.24 && p.cx > neckX + 0.07 * P.H && p.x1 - p.x0 < 0.14 * P.H) out.sh.push(p);
    else if (t(p.cy) > 0.26 && t(p.cy) < 0.6 && p.cx > waistX + 0.08 * P.H && !(p.cool && p.y1 - p.y0 > 0.12 * P.H)) out.ha.push(p);
  }
  const c = l => { const n = l.reduce((s, p) => s + p.n, 0); return n ? { x: l.reduce((s, p) => s + p.cx * p.n, 0) / n, y: l.reduce((s, p) => s + p.cy * p.n, 0) / n } : null; };
  out.shoulder = c(out.sh); out.hand = c(out.ha);
  return out;
}

/** patches of a cape: cloth hanging behind the body (left of the near arm and leg), and the same cloth seen between the legs */
function capePatches(M) {
  if (M.cape) return M.cape;
  const { P, pat, t, hand, ankles, feet } = M, out = [];
  const back = Math.min(hand.x, ankles[0].x);
  for (const p of pat.list) if (t(p.cy) > 0.3 && p.x1 < back + 0.04 * P.H && p.cx < back - 0.03 * P.H && p.y1 < M.ground - 0.03 * P.H && !(M.fa && M.fa.list.includes(p))) out.push(p);
  const n = out.reduce((s, p) => s + p.n, 0);
  if (n < 0.012 * P.H * P.H) return (M.cape = []);
  const col = new Map();
  for (const p of out) for (const i of p.px) col.set(P.key[i], (col.get(P.key[i]) || 0) + 1);
  const main = new Set([...col].filter(([, c]) => c >= 0.08 * n).map(([k]) => k));
  const skirt = skirtPatches(M, out);
  if (feet.length > 1) for (const p of pat.list) {
    if (out.includes(p) || skirt.includes(p) || t(p.cy) < 0.6 || p.cx < ankles[0].x || p.cx > ankles[1].x) continue;
    if (t(p.y0) > 0.55 && p.px.filter(i => main.has(P.key[i])).length > 0.5 * p.n) out.push(p);
  }
  return (M.cape = out);
}

/** skirt / tabard / coat tails: cloth hanging from the belt in front of the near thigh, in colours the lower legs don't have */
function skirtPatches(M, cape) {
  const { P, pat, t, fa, sh } = M, { w, H } = P, legs = new Map();
  let ln = 0;
  for (let y = Math.floor(M.row(0.66)); y <= P.y1; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (P.op[i] && !P.dark[i] && !cape.includes(pat.list[pat.id[i]])) { legs.set(P.key[i], (legs.get(P.key[i]) || 0) + 1); ln++; }
  }
  const taken = p => cape.includes(p) || (fa && fa.list.includes(p)) || (sh && sh.list.includes(p));
  const x0 = Math.min(M.neckX, M.hand.x + 0.05 * H);
  const seeds = pat.list.filter(p => {
    if (taken(p) || p.n < 0.0015 * H * H || t(p.cy) < 0.42 || t(p.y0) > 0.64 || t(p.y1) > 0.86 || p.cx < x0) return false;
    const own = new Map();
    for (const i of p.px) if (t((i / w) | 0) >= 0.66) own.set(P.key[i], (own.get(P.key[i]) || 0) + 1);
    return p.px.reduce((s, i) => s + ((legs.get(P.key[i]) || 0) - (own.get(P.key[i]) || 0) > 0.04 * ln ? 1 : 0), 0) / p.n < 0.5;
  });
  if (!seeds.length) return [];
  const s = together(seeds), ids = new Set(seeds.map(p => pat.list.indexOf(p)));
  const beside = p => [...p.touch].reduce((a, [k, c]) => a + (ids.has(k) ? c : 0), 0) >= 0.5 * (p.y1 - p.y0 + 1);   // a trim along its edge
  return withDetails(pat, seeds, p => !taken(p) && t(p.cy) > 0.4 && p.n < Math.max(0.4 * s.n, 0.0035 * H * H) && p.x0 >= s.x0 - 2 && (p.x1 <= s.x1 + 1 || (p.x1 <= s.x1 + 3 && p.y0 <= s.y1 && beside(p))) && p.y1 < s.y1 + 0.16 * H);
}

// ─── labels ────────────────────────────────────────────────────────────────────

const segDist = (x, y, a, b) => {
  const vx = b.x - a.x, vy = b.y - a.y, l = vx * vx + vy * vy;
  const k = l ? clamp(((x - a.x) * vx + (y - a.y) * vy) / l, 0, 1) : 0;
  return Math.hypot(x - a.x - k * vx, y - a.y - k * vy);
};

/** bones used for "which part does this pixel lie on": label, segment, usual half width */
function bones(P, J, ground) {
  const H = P.H, out = [];
  const add = (id, a, b, r) => { if (a && b) out.push({ l: L[id], a, b, r: Math.max(1, r * H) }); };
  const foot = (k, a) => k && { x: k.x + (k.x - (a || k).x) * 0.3, y: ground - 0.04 * H };
  if (J.neck) add("head", { x: J.neck.x, y: P.y0 + 0.1 * H }, { x: J.neck.x, y: Math.max(P.y0, J.neck.y - 0.12 * H) }, 0.14);
  if (J.waist) add("torso", J.neck ? { x: J.neck.x + 0.02 * H, y: J.neck.y + 0.07 * H } : J.waist, { x: J.waist.x, y: J.waist.y + 0.01 * H }, 0.1);
  add("arm_front_upper", J.shoulder_front, J.elbow_front, 0.07);
  add("arm_front_lower", J.elbow_front, J.hand_front, 0.06);
  add("arm_back_upper", J.shoulder_back, J.elbow_back, 0.045);
  add("arm_back_lower", J.elbow_back, J.hand_back, 0.05);
  add("leg_front_upper", J.hip_front, J.knee_front, 0.075);
  add("leg_front_lower", J.knee_front && { x: J.knee_front.x, y: J.knee_front.y + 0.05 * H }, foot(J.knee_front, J.hip_front), 0.07);
  add("leg_back_upper", J.hip_back, J.knee_back, 0.065);
  add("leg_back_lower", J.knee_back && { x: J.knee_back.x, y: J.knee_back.y + 0.05 * H }, foot(J.knee_back, J.hip_back), 0.07);
  return out;
}

export function guessLabels(frame, joints) {
  const M = measured(frame), out = new Uint8Array(frame.w * frame.h);
  if (!M) return out;
  const J = { ...EMPTY_JOINTS, ...(joints || guessJoints(frame)) };
  const { P, pat } = M, { w, n, H } = P;
  let bs = bones(P, J, M.ground);
  if (!bs.length) bs = [{ l: L.torso, a: { x: w / 2, y: 0 }, b: { x: w / 2, y: P.h }, r: w }];
  // one foot only: the far leg hides behind the near one
  const oneLeg = M.feet.length < 2 || (J.hip_back && J.hip_front && J.knee_back && J.knee_front && Math.hypot(J.knee_back.x - J.knee_front.x, J.knee_back.y - J.knee_front.y) < 0.05 * H);
  if (oneLeg) bs = bs.filter(b => b.l !== L.leg_back_upper && b.l !== L.leg_back_lower);
  // a robe hides the arm on the far side: only what is found as its hand and sleeve is arm
  if (M.robe) bs = bs.filter(b => ![L.arm_back_upper, L.arm_back_lower, L.leg_front_lower, L.leg_back_lower].includes(b.l));
  const cost = (b, i) => segDist(i % w + 0.5, ((i / w) | 0) + 0.5, b.a, b.b) / b.r;
  const nearest = (i, only) => {
    let best = 0, bc = Infinity;
    for (const b of bs) { if (only && !only.has(b.l)) continue; const c = cost(b, i); if (c < bc) { bc = c; best = b.l; } }
    return best;
  };
  const give = (p, l) => { for (const i of p.px) out[i] = l; p.l = l; };
  const list = pat.list.map(p => ({ ...p, l: 0 }));
  const of = p => list[pat.list.indexOf(p)];

  // cape, then the patches the joints were measured on
  if (J.cape) for (const p of capePatches(M)) give(of(p), L.cape);
  const hits = (p, q) => p && q && q.x >= p.x0 - 1 && q.x <= p.x1 + 2 && q.y >= p.y0 - 2 && q.y <= p.y1 + 3;
  if (M.sh && hits(M.sh, J.shoulder_front)) for (const p of M.sh.list) give(of(p), L.arm_front_upper);
  if (M.fa && hits(M.fa, J.hand_front) && J.elbow_front) for (const p of M.fa.list) give(of(p), L.arm_front_lower);
  const far = farPatches(M, J.waist ? J.waist.x : M.neckX);
  if (J.shoulder_back && !M.robe) for (const p of far.sh) if (!of(p).l) give(of(p), L.arm_back_upper);
  if (M.robe) sleeveOf(M, far.ha);
  if (J.elbow_back) for (const p of far.ha) if (!of(p).l) give(of(p), L.arm_back_lower);

  if (J.waist) for (const p of skirtPatches(M, capePatches(M))) if (!of(p).l) give(of(p), L.skirt);

  if (M.robe) robeLabels(M, J, list, give, out);

  // the other patches: whole when most of it lies on one bone, else pixel by pixel
  for (const p of list) {
    if (p.l || !p.core) continue;
    const c = new Map();
    for (const i of p.px) { const l = nearest(i); out[i] = l; c.set(l, (c.get(l) || 0) + 1); }
    const [l, k] = [...c].sort((a, b) => b[1] - a[1])[0];
    if (k >= 0.55 * p.n || (P.hasLines && p.n < 0.01 * H * H)) give(p, l); else p.l = -1;
  }
  // thin bits (trims, single pixels) go with the patch they touch most, else to the nearest bone
  const contact = p => {
    const c = new Map();
    for (const i of p.px) {
      const x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j < 0 || j >= n || !out[j] || P.dark[j] || pat.id[j] === pat.id[i]) continue;
        c.set(out[j], (c.get(out[j]) || 0) + 1);
      }
    }
    const top = [...c].sort((a, b) => b[1] - a[1])[0];
    return top && top[1] >= 0.3 * p.n ? top : null;
  };
  const vote = (p, f) => {
    const c = new Map();
    for (const i of p.px) { const l = f(i); c.set(l, (c.get(l) || 0) + 1); }
    return [...c].sort((a, b) => b[1] - a[1])[0][0];
  };
  let todo = list.filter(p => !p.l);
  for (let pass = 0; pass < 4 && todo.length; pass++) {
    const set = todo.map(p => [p, contact(p)]).filter(e => e[1]);
    if (!set.length) break;
    for (const [p, c] of set) {
      // above / below the elbow or knee the bone decides, not what the bit happens to touch
      const at = SLICE_PARTS[c[0] - 1].id, limb = /^(arm|leg)_/.test(at) ? at.replace(/_(upper|lower)$/, "") : null;
      const pair = limb && new Set([L[`${limb}_upper`], L[`${limb}_lower`]]);
      give(p, pair ? vote(p, i => nearest(i, pair)) || c[0] : c[0]);
    }
    todo = todo.filter(p => !p.l);
  }
  for (const p of todo) give(p, vote(p, i => nearest(i)));
  if (M.robe) farSleeve(P, out);
  // outlines: to the part in front; thick dark areas: to the nearest bone among the parts around
  outlines(P, out, nearest, (i, l) => { const b = bs.filter(q => q.l === l); return b.length ? Math.min(...b.map(q => cost(q, i))) : 1; });
  tidy(P, out, Math.max(5, Math.round(0.0015 * H * H)));
  if (M.robe) {
    // the outline between the body and the far sleeve is the body's: the sleeve moves, the body is in front of it
    const sleeve = i => out[i] === L.arm_back_lower;
    for (let y = 0; y < P.h; y++) for (let x = 0, cloth = !Array.from({ length: w }, (_, k) => y * w + k).some(i => sleeve(i) && !P.dark[i]); x < w; x++) {
      const i = y * w + x;
      if (!sleeve(i)) continue;
      if (!P.dark[i]) { cloth = true; continue; }
      const next = around(P, i, 1), l = next.filter(j => out[j] && !sleeve(j)).map(j => out[j]);
      if (l.length && (!next.some(j => sleeve(j) && !P.dark[j]) || (!cloth && x > 0 && out[i - 1] && !sleeve(i - 1)))) out[i] = out[i - 1] && !sleeve(i - 1) ? out[i - 1] : l[0];
    }
    // the soles: the outline below the shoes is theirs, not the hem's
    const feet = ["front", "back"].filter(s => J[`knee_${s}`]).map(s => ({ l: L[`leg_${s}_lower`], x: J[`knee_${s}`].x + 0.03 * H }));
    const short = i => { let a = i, b = i; while (a % w > 0 && out[a - 1] === L.skirt) a--; while (b % w < w - 1 && out[b + 1] === L.skirt) b++; return b - a < 2; };
    if (feet.length) for (let i = (M.robe.hem + 1) * w; i < Math.min(n, (M.robe.hem + 2) * w); i++) if (P.dark[i] && out[i] === L.skirt && ((i + w < n && P.op[i + w] && !feet.some(f => out[i + 1] === f.l || out[i - 1] === f.l)) || short(i))) out[i] = feet.reduce((a, b) => (Math.abs(b.x - i % w) < Math.abs(a.x - i % w) ? b : a)).l;
    if (feet.length) for (let i = (M.robe.hem + 2) * w; i < n; i++) if (out[i] === L.skirt) out[i] = feet.reduce((a, b) => (Math.abs(b.x - i % w) < Math.abs(a.x - i % w) ? b : a)).l;
  }
  if (M.held) for (const i of M.held.px) out[i] = L.held;
  return out;
}

/** the rest of a wide sleeve hanging from the far hand (patches next to the ones found, on the same height) */
function sleeveOf(M, ha) {
  const { H } = M.P, waistX = M.neckX + 0.02 * H;
  for (let more = ha.length > 0; more;) {
    more = false;
    const x0 = Math.min(...ha.map(p => p.x0)), y0 = Math.min(...ha.map(p => p.y0)), y1 = Math.max(...ha.map(p => p.y1));
    for (const p of M.pat.list) if (!ha.includes(p) && p.core && p.n < 0.03 * H * H && p.y0 >= y0 - 2 && p.y1 <= y1 + 1 && p.x0 > waistX + 0.1 * H && p.x1 >= x0 - 3 && p.x1 - p.x0 < 0.16 * H) { ha.push(p); more = true; }
  }
}

/** the far sleeve is striped cloth: what lies in a row between two pixels of it belongs to it */
function farSleeve(P, out) {
  for (let y = 0; y < P.h; y++) {
    let a = P.w, b = -1;
    for (let x = 0; x < P.w; x++) if (out[y * P.w + x] === L.arm_back_lower) { a = Math.min(a, x); b = Math.max(b, x); }
    for (let x = a + 1; x < b; x++) if (P.op[y * P.w + x]) out[y * P.w + x] = L.arm_back_lower;
  }
  // and bits beside it that only hang on it, not on the robe
  const b = { x0: P.w, y0: P.h, y1: -1 }, arm = i => out[i] === L.arm_back_lower && !P.dark[i];
  for (let i = 0; i < P.n; i++) if (arm(i)) { b.x0 = Math.min(b.x0, i % P.w); b.y0 = Math.min(b.y0, (i / P.w) | 0); b.y1 = Math.max(b.y1, (i / P.w) | 0); }
  for (let more = true; more;) {
    more = false;
    for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x < P.w; x++) {
      const i = y * P.w + x;
      if (!P.op[i] || P.dark[i] || arm(i) || (out[i] && out[i] !== L.skirt && out[i] !== L.torso)) continue;
      if (beside(P, i).some(arm) && !(x > 0 && P.op[i - 1] && !P.dark[i - 1] && !arm(i - 1) && x === b.x0)) { out[i] = L.arm_back_lower; more = true; }
    }
  }
}

/** a robe: everything below the waist that isn't an arm is the robe, what looks out under the hem is a shoe */
function robeLabels(M, J, list, give, out) {
  const { P, robe, t } = M, waist = Math.floor(J.waist ? J.waist.y : M.row(0.36));
  const shoes = ["front", "back"].filter(s => J[`knee_${s}`]).map(s => ({ l: L[`leg_${s}_lower`], x: J[`knee_${s}`].x + 0.03 * P.H }));
  for (const p of list) {
    // a beard hangs from the face over the chest
    if (!p.l && J.neck && p.y1 < waist && p.cx > J.neck.x && p.px.filter(i => ((i / P.w) | 0) < J.neck.y).length > 0.2 * p.n) { give(p, L.head); continue; }
    if (p.l && p.l !== L.skirt) continue;
    if (p.y0 > robe.hem) { if (shoes.length) give(p, shoes.reduce((a, b) => (Math.abs(b.x - p.cx) < Math.abs(a.x - p.cx) ? b : a)).l); else give(p, L.skirt); continue; }
    if (p.y0 >= waist - 1 || (p.cy > waist && p.y0 > waist - 0.06 * P.H)) give(p, L.skirt);
    else if (p.y1 > waist + 0.05 * P.H && t(p.cy) > 0.2) { for (const i of p.px) out[i] = ((i / P.w) | 0) > waist ? L.skirt : L.torso; p.l = -1; }
  }
}

const around = (P, i, r) => {
  const x = i % P.w, y = (i / P.w) | 0, q = [];
  for (let b = Math.max(0, y - r); b <= Math.min(P.h - 1, y + r); b++) for (let a = Math.max(0, x - r); a <= Math.min(P.w - 1, x + r); a++) if (a !== x || b !== y) q.push(b * P.w + a);
  return q;
};

function outlines(P, out, nearest, price) {
  const first = [];
  for (let i = 0; i < P.n; i++) {
    if (!P.op[i] || out[i]) continue;
    const x = i % P.w;
    let l = 0;
    for (const j of [x > 0 ? i - 1 : -1, x < P.w - 1 ? i + 1 : -1, i - P.w, i + P.w]) if (j >= 0 && j < P.n && out[j] && ZL[out[j]] > ZL[l]) l = out[j];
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
    if (!next.length) { for (let i = 0; i < P.n; i++) if (P.op[i] && !out[i]) out[i] = nearest(i) || L.torso; return; }
    for (const [i, l] of next) out[i] = l;
  }
}

/** islands smaller than `min` pixels join the part around them */
function tidy(P, out, min) {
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

export function cleanLabels(frame, labels, joints = null) {
  const n = frame.w * frame.h, out = new Uint8Array(n), todo = [];
  for (let i = 0; i < n; i++) {
    if (frame.rgba[i * 4 + 3] < 128) continue;
    const v = labels ? labels[i] : 0;
    if (Number.isInteger(v) && v >= 1 && v <= SLICE_PARTS.length) out[i] = v; else todo.push(i);
  }
  if (todo.length) { const g = guessLabels(frame, joints); for (const i of todo) out[i] = g[i]; }
  return out;
}

// ─── hidden pixels ─────────────────────────────────────────────────────────────

/** is (x, y) inside the convex polygon? */
const inHull = (hull, x, y) => {
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i], b = hull[(i + 1) % hull.length];
    if ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) < -1e-6) return false;
  }
  return hull.length > 2;
};
function hullOf(points) {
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
function fillColors(P, vis, add, flow, share = 0, shade = null) {
  const { w, h, n, key } = P, out = new Uint32Array(n);
  const src = new Int32Array(n).fill(-1), dist = new Float32Array(n).fill(1e9);
  let any = false;
  for (let i = 0; i < n; i++) if (vis[i] && !P.dark[i]) { src[i] = i; dist[i] = 0; any = true; }
  // odd colours (a hem, a buckle) are not carried on into the hidden area
  if (any && share) {
    const c = new Map();
    let all = 0;
    for (let i = 0; i < n; i++) if (src[i] >= 0) { c.set(key[i], (c.get(key[i]) || 0) + 1); all++; }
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
function darker(P, k) {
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
function limbRadius(P, vis, a, b, fallback) {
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

// ─── rig ───────────────────────────────────────────────────────────────────────

export function rigFromLabels(frame, labels, joints) {
  const P = look(frame), { w, h, n, H } = P, warnings = [];
  const J = { ...EMPTY_JOINTS, ...(joints || {}) };
  const lab = cleanLabels(frame, labels, joints);
  const count = new Array(SLICE_PARTS.length + 1).fill(0);
  for (let i = 0; i < n; i++) count[lab[i]]++;
  if (P.x1 < 0) return { rig: null, report: { match: 0, warnings: ["站立图是空的"] } };
  const vis = id => { const l = L[id], m = new Uint8Array(n); for (let i = 0; i < n; i++) if (lab[i] === l) m[i] = 1; return m; };
  const boxOf = m => {
    let x0 = w, x1 = -1, y0 = h, y1 = -1;
    for (let i = 0; i < n; i++) if (m[i]) { const x = i % w, y = (i / w) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    return x1 < 0 ? null : { x0, x1, y0, y1 };
  };
  const masks = {}, has = id => count[L[id]] > 0;
  for (const p of SLICE_PARTS) if (has(p.id)) masks[p.id] = vis(p.id);
  // cloth to the ground, no thighs: a robe
  const robe = Boolean(masks.skirt && !masks.leg_front_upper && !masks.leg_back_upper && boxOf(masks.skirt).y1 >= P.y1 - 0.15 * H);

  // joints of parts that have pixels but no joint: the middle of the top edge (torso: lower middle, head: bottom)
  const top = (m, k = 0.1) => {
    const b = boxOf(m), yy = Math.round(b.y0 + k * (b.y1 - b.y0));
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
    const b = masks[id] && boxOf(masks[id]);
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
    const t = boxOf(masks.torso), nk = joint.head || { x: joint.torso.x, y: t.y0 }, sh = joint.arm_front_upper || nk;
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
    const s = boxOf(masks.skirt), j = joint.skirt, up = 0.06 * H;
    shape.skirt = (x, y) => (x >= s.x0 && x <= s.x1 + 1 && y >= s.y0 - up && y <= j.y + 2) || false;
  }
  if (masks.head && !robe) { const b = boxOf(masks.head); shape.head = (x, y) => y <= b.y1 + 1 && Math.hypot(x - joint.head.x, y - joint.head.y) <= 0.08 * H; }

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
    keepJoined(P, m, add);
    const a = joint[id], b = endOf(id), l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const flow = id === "held" ? shape.held.along : id === "torso" || id === "head" ? [1, 0] : id === "cape" || id === "skirt" ? [0, 1] : [(b.x - a.x) / l, (b.y - a.y) / l];
    const col = like || fillColors(P, m, add, flow, id === "cape" ? 0.12 : id === "torso" ? 0.05 : 0.03, id === "torso" ? dark : null), out = new Uint32Array(n);
    for (let i = 0; i < n; i++) if (m[i]) out[i] = P.key[i]; else if (add[i]) out[i] = col[i] || P.line;
    // the rim of the invented area
    for (let i = 0; i < n; i++) if (add[i]) {
      const x = i % w, y = (i / w) | 0;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1 || !(m[i - 1] || add[i - 1]) || !(m[i + 1] || add[i + 1]) || !(m[i - w] || add[i - w]) || !(m[i + w] || add[i + w])) out[i] = P.line;
    }
    return out;
  };
  /** the near limb again, darker, turned like the far one, at the far one's joint */
  const copyOf = (id, f) => {
    const b = boxOf(pics[f]), cw = b.x1 - b.x0 + 1, ch = b.y1 - b.y0 + 1, px = new Uint8ClampedArray(cw * ch * 4), out = new Uint32Array(n);
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
      const k = pics[f][(y + b.y0) * w + x + b.x0];
      if (k) px.set([(k >> 16) & 255, (k >> 8) & 255, k & 255, 255], (y * cw + x) * 4);
    }
    const dir = q => { const a = joint[q], e = endOf(q); return Math.atan2(e.y - a.y, e.x - a.x) * 180 / Math.PI; };
    const turned = masks[id] ? Math.round(dir(id) - dir(f)) : 0;
    const r = rotateSprite(px, cw, ch, turned, { x: joint[f].x - b.x0, y: joint[f].y - b.y0 }), o = placeSprite(r, joint[id]);
    for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
      const s = (y * r.w + x) * 4, X = o.x + x, Y = o.y + y, i = Y * w + X;
      if (r.rgba[s + 3] < 128 || X < 0 || Y < 0 || X >= w || Y >= h || !lab[i] || zs[lab[i]] <= zOf(id)) continue;
      const k = ((r.rgba[s] << 16) | (r.rgba[s + 1] << 8) | r.rgba[s + 2]) + 0x1000000;
      out[i] = k === P.line ? k : dark(k);
    }
    return out;
  };
  for (const p of SLICE_PARTS) if (masks[p.id] && !FRONT_OF[p.id]) pics[p.id] = picture(masks[p.id], p.id);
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
  const order = SLICE_PARTS.filter(p => pics[p.id]);
  if (!pics.torso) { pics.torso = null; order.unshift(SLICE_PARTS[L.torso - 1]); warnings.push("没有给躯干留像素：别的部件都挂在腰上"); }
  const corner = {};
  for (const p of order) {
    const b = pics[p.id] && boxOf(pics[p.id]);
    corner[p.id] = b || { x0: Math.floor(joint.torso.x), x1: Math.floor(joint.torso.x), y0: Math.floor(joint.torso.y), y1: Math.floor(joint.torso.y) };
  }
  const parts = order.map(p => {
    const c = corner[p.id], pw = c.x1 - c.x0 + 1, ph = c.y1 - c.y0 + 1, rgba = new Uint8ClampedArray(pw * ph * 4), pic = pics[p.id];
    if (pic) for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) {
      const k = pic[(y + c.y0) * w + x + c.x0];
      if (k) rgba.set([(k >> 16) & 255, (k >> 8) & 255, k & 255, 255], (y * pw + x) * 4);
    }
    // no upper arm painted: the forearm hangs on the body
    let parent = p.id === "held" ? `arm_${side}_lower` : p.parent;
    while (parent && !(parent in corner)) parent = PART_SPEC[parent].parent;
    const j = joint[p.id], o = parent ? corner[parent] : { x0: 0, y0: 0 };
    return { id: p.id, rgba, w: pw, h: ph, pivot: { x: j.x - c.x0, y: j.y - c.y0 }, parent, at: { x: j.x - o.x0, y: j.y - o.y0 }, z: zOf(p.id) };
  });
  const hp = ["arm_front_lower", "arm_front_upper"].find(id => pics[id]), hand = hp && (J.hand_front || endOf(hp));
  const rig = {
    version: 1, view: "right", height: H, parts, weaponZ: WEAPON_Z,
    grip: hp ? { part: hp, x: hand.x - corner[hp].x0, y: hand.y - corner[hp].y0 } : null
  };
  const NAME = Object.fromEntries(SLICE_PARTS.map(p => [p.id, p.name]));
  for (const id of ["head", "arm_front_upper", "arm_front_lower", ...(robe ? [] : ["leg_front_upper", "leg_front_lower"])]) if (!pics[id]) warnings.push(`没有${NAME[id]}`);
  if (!P.hasLines) warnings.push("这张图没有深色描边，自动分的部件边界多半不准，自己看一下、涂一下");
  return { rig, report: { match: restMatch(P, rig), warnings } };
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

/** keep only invented pixels that hang together with the visible ones */
function keepJoined(P, m, add) {
  const ok = new Uint8Array(P.n), st = [];
  for (let i = 0; i < P.n; i++) if (m[i]) st.push(i);
  while (st.length) {
    const i = st.pop(), x = i % P.w;
    for (const j of [x > 0 ? i - 1 : -1, x < P.w - 1 ? i + 1 : -1, i - P.w, i + P.w]) if (j >= 0 && j < P.n && add[j] && !ok[j]) { ok[j] = 1; st.push(j); }
  }
  for (let i = 0; i < P.n; i++) if (!ok[i]) add[i] = 0;
}

/** share of the standing picture's pixels the rest pose draws exactly (1 by construction, checked all the same) */
function restMatch(P, rig) {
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
