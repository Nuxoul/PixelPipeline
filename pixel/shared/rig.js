/**
 * 2D skeleton (rig) — side-view characters made of parts hung on joints. A pose is the angle of every joint;
 * the tool bakes clean pixel frames in two layers (behind the weapon / in front of it) so a held weapon sits
 * between the body and the holding hand. Data format: rig-spec.md. Pure functions on RGBA arrays
 * (browser + Node, no node: modules).
 *
 *   forwardKinematics(rig, pose)             world position of every joint (pivot) + world rotation of every part
 *   partToWorld(rig, fk, id, x, y)           a point in a part's own pixels → world
 *   rotateSprite(rgba, w, h, angle, pivot)   pixel-art rotation (Scale2x ×3 → turn → most common colour of each
 *                                            8×8 block); whole multiples of 90° are exact; cached
 *   drawSprite(dst, dw, dh, src, sw, sh, m)  draw a picture through a 2D matrix (canvas setTransform order, e.g.
 *                                            weaponMatrix from hands.js) with the same pixel-art sampling
 *   renderPose(rig, pose, { canvas, snap })  → { back, front, all, hand }
 *   handFor(rig, pose, { snap })             just the hand point of a pose
 *   canvasForAnimation(rig, poses)           one canvas (size + anchor) for a whole animation
 *   bakeAnimation(rig, anim)                 → { id, fps, loop, frames: [{ back, front, all }], hands, canvas }
 *   walk / idle / swing / death (rig, { weapon })   animation templates for the standard side-view humanoid; rigs cut from
 *                                            the standing picture (isCut) have their own: walkCut, idleCut, swingCut, deathCut,
 *                                            and the ones in a robe down to the shoes (isRobe): walkRobe, swingRobe, deathRobe.
 *                                            Every template works with any parts missing.
 *   cleanWeaponDir(dir, aim)                 nearest weapon direction whose picture turn is a multiple of 90° (or 45°)
 *   groundPose(rig, pose)                    move a pose up / down so its lowest pixel stands on the feet line
 *   poseTools                                for the templates of the other kinds of body (bodies/<kind>.js; which kind: rig.body, see bodies.js)
 *
 * A pose can also change the size of a part: size: { <part>: { w, h, lean, round, shut } }, whole pixels, drawn again with a clean outline (sized).
 * Coordinates: pixels, y down; a point (x, y) is continuous — pixel (i, j) covers i..i+1, its centre is i + 0.5.
 * Angles: degrees, clockwise on screen. World space = the standing picture: the root's joint at the root's `at`
 * (or, without one, the root drawn at its own pixel coordinates).
 */
import { normAngle, weaponAim, defaultGrip, scaleField } from "./hands.js";
import { weaponSort } from "./arms.js";

export const RIG_VERSION = 1;
export const DEFAULT_WEAPON_Z = 8.5;
/** standard parts of the side-view humanoid: parent and drawing order (see rig-spec.md) */
export const STANDARD_PARTS = {
  cape: { parent: "torso", z: 0 },
  skirt: { parent: "torso", z: 7.5 },   // tabard / skirt / coat tails (only rigs cut from the standing picture have one)
  held: { parent: "arm_back_lower", z: 1.5 },   // a staff / sword drawn in the hand in the standing picture (near hand: parent arm_front_lower, z 8.4)
  held_front: { parent: "arm_front_lower", z: 8.4 },   // … something in both hands: held is in the far one, this in the near one
  arm_back_upper: { parent: "torso", z: 1 },
  arm_back_lower: { parent: "arm_back_upper", z: 2 },
  leg_back_upper: { parent: "torso", z: 3 },
  leg_back_lower: { parent: "leg_back_upper", z: 4 },
  torso: { parent: null, z: 5 },
  leg_front_upper: { parent: "torso", z: 6 },
  leg_front_lower: { parent: "leg_front_upper", z: 7 },
  foot_back: { parent: "leg_back_lower", z: 2.9 },   // (only rigs cut from the standing picture have feet of their own: the lower leg ends at the ankle then)
  foot_front: { parent: "leg_front_lower", z: 3.9 },
  head: { parent: "torso", z: 8 },
  arm_front_upper: { parent: "torso", z: 9 },
  arm_front_lower: { parent: "arm_front_upper", z: 10 }
};
/** a limb → the part hanging at its far end (used for the limb's direction) */
const NEXT_IN_CHAIN = {
  arm_front_upper: "arm_front_lower", arm_back_upper: "arm_back_lower",
  leg_front_upper: "leg_front_lower", leg_back_upper: "leg_back_lower", leg_front_lower: "foot_front", leg_back_lower: "foot_back"
};

const DEG = Math.PI / 180;
const SS = 8;   // RotSprite upscale factor (Scale2x three times)
const num = v => (Number.isFinite(+v) ? +v : 0);
const clean = v => Math.round(v * 1e6) / 1e6;        // drop floating-point noise before rounding
const roundPx = v => Math.round(clean(v));
const round2 = v => Math.round(v * 100) / 100;
const frac = v => v - Math.floor(v);
/** degrees into (−180, 180], not rounded */
const wrapDeg = a => { let v = ((num(a) % 360) + 360) % 360; if (v > 180) v -= 360; return v; };

/** cos / sin of an angle in degrees, exact for whole multiples of 90° */
function cosSin(deg) {
  const a = clean(((deg % 360) + 360) % 360);
  if (a === 0 || a === 360) return [1, 0];
  if (a === 90) return [0, 1];
  if (a === 180) return [-1, 0];
  if (a === 270) return [0, -1];
  return [Math.cos(deg * DEG), Math.sin(deg * DEG)];
}
function turn(x, y, deg) {
  const [c, s] = cosSin(deg);
  return [c * x - s * y, s * x + c * y];
}

// ─── rig helpers ───────────────────────────────────────────────────────────────

const pivotOf = p => (p.pivot ? { x: num(p.pivot.x), y: num(p.pivot.y) } : { x: p.w / 2, y: p.h / 2 });
const atOf = p => (p.at ? { x: num(p.at.x), y: num(p.at.y) } : { x: 0, y: 0 });
/** where a root part's joint stands in the world at rest: its `at` (the joint in the standing picture), else its own pivot */
const rootAt = p => (p.at && Number.isFinite(+p.at.x) && Number.isFinite(+p.at.y) ? atOf(p) : pivotOf(p));
const zOf = p => (Number.isFinite(+p.z) ? +p.z : (STANDARD_PARTS[p.id] ? STANDARD_PARTS[p.id].z : 5));
export const weaponZOf = rig => (Number.isFinite(+rig.weaponZ) ? +rig.weaponZ : DEFAULT_WEAPON_Z);

/**
 * The parts that can be drawn, parents before children. A part whose parent is missing has nowhere to hang,
 * so it (and everything hanging on it) is left out, like a missing part.
 */
function chain(rig) {
  const parts = (rig && Array.isArray(rig.parts) ? rig.parts : [])
    .filter(p => p && p.id && p.rgba && p.w > 0 && p.h > 0);
  const byId = new Map(parts.map(p => [p.id, p]));
  const order = [], state = new Map();
  const visit = p => {
    if (state.has(p.id)) return state.get(p.id);
    state.set(p.id, false);   // a loop of parents ends here
    const ok = !p.parent || (byId.has(p.parent) && visit(byId.get(p.parent)));
    if (ok) order.push(p);
    state.set(p.id, ok);
    return ok;
  };
  parts.forEach(visit);
  const roots = order.filter(p => !p.parent);
  const main = roots.find(p => p.id === "torso") || roots[0] || null;
  return { order, byId, main, has: id => state.get(id) === true };
}

/**
 * World pivot position and world rotation of every drawable part for a pose (exact, not rounded to pixels).
 * Returns { [id]: { x, y, angle } }.
 */
export function forwardKinematics(rig, pose = {}) {
  const { order, byId } = chain(rig);
  const rot = (pose && pose.rot) || {}, shift = (pose && pose.shift) || {}, size = pose && pose.size;
  const out = {}, form = new Map();
  for (const p of order) {
    const sh = shift[p.id] || {};
    if (size && size[p.id]) form.set(p.id, stretched(p, size[p.id]));
    const r = num(rot[p.id]);
    if (!p.parent) {
      const at = rootAt(p);
      out[p.id] = { x: at.x + num(pose.x) + num(sh.x), y: at.y + num(pose.y) + num(sh.y), angle: r };
      continue;
    }
    const par = out[p.parent], g = form.get(p.parent), ppv = g ? g.pivot : pivotOf(byId.get(p.parent)), at = g ? g.at(atOf(p).x, atOf(p).y) : atOf(p);
    const [vx, vy] = turn(at.x + num(sh.x) - ppv.x, at.y + num(sh.y) - ppv.y, par.angle);
    out[p.id] = { x: par.x + vx, y: par.y + vy, angle: par.angle + r };
  }
  return out;
}

/** A point in a part's own pixels → world, with a forwardKinematics result. null when the part isn't drawn. */
export function partToWorld(rig, fk, id, x, y) {
  const t = fk[id], p = chain(rig).byId.get(id);
  if (!t || !p) return null;
  const pv = pivotOf(p), [vx, vy] = turn(x - pv.x, y - pv.y, t.angle);
  return { x: t.x + vx, y: t.y + vy };
}

// ─── pixel-art rotation ────────────────────────────────────────────────────────

/** colour keys: one uint32 per pixel, 0 = transparent (alpha < 128) */
function keysOf(rgba, n) {
  const k = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    k[i] = rgba[o + 3] >= 128 ? (rgba[o] | (rgba[o + 1] << 8) | (rgba[o + 2] << 16) | (rgba[o + 3] << 24)) >>> 0 : 0;
  }
  return k;
}
function rgbaOf(keys) {
  const out = new Uint8ClampedArray(keys.length * 4);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    if (!k) continue;
    const o = i * 4;
    out[o] = k & 255; out[o + 1] = (k >>> 8) & 255; out[o + 2] = (k >>> 16) & 255; out[o + 3] = k >>> 24;
  }
  return out;
}

/** Scale2x (EPX): doubles a picture, rounding staircase corners without making new colours. Outside = transparent. */
function scale2x(src, w, h) {
  const W = w * 2, out = new Uint32Array(W * h * 2);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const E = src[y * w + x];
    const B = y > 0 ? src[(y - 1) * w + x] : 0, H = y < h - 1 ? src[(y + 1) * w + x] : 0;
    const D = x > 0 ? src[y * w + x - 1] : 0, F = x < w - 1 ? src[y * w + x + 1] : 0;
    let e0 = E, e1 = E, e2 = E, e3 = E;
    if (B !== H && D !== F) {
      if (D === B) e0 = D;
      if (B === F) e1 = F;
      if (D === H) e2 = D;
      if (H === F) e3 = F;
    }
    const o = (y * 2) * W + x * 2;
    out[o] = e0; out[o + 1] = e1; out[o + W] = e2; out[o + W + 1] = e3;
  }
  return out;
}

const keyCache = new WeakMap(), upCache = new WeakMap();
/** colour keys of a picture, cached per RGBA array */
function keysCached(rgba, w, h) {
  let k = keyCache.get(rgba);
  if (k && k.length === w * h) return k;
  k = keysOf(rgba, w * h);
  keyCache.set(rgba, k);
  return k;
}
/** the picture ×8 (Scale2x three times), cached per RGBA array */
function upscaled(rgba, w, h) {
  let u = upCache.get(rgba);
  if (u && u.sw === w && u.sh === h) return u;
  let k = keysCached(rgba, w, h), cw = w, ch = h;
  for (let i = 0; i < 3; i++) { k = scale2x(k, cw, ch); cw *= 2; ch *= 2; }
  u = { U: k, w: cw, h: ch, sw: w, sh: h };
  upCache.set(rgba, u);
  return u;
}

/**
 * Output pixels (X0 + i, Y0 + j): 8×8 samples each, mapped through inv (output → source pixel coordinates,
 * [a, b, c, d, e, f]: x = a·qx + c·qy + e, y = b·qx + d·qy + f) into the ×8 picture; the most common colour wins
 * (transparent counts as a colour), ties go to the colour under the centre of the pixel.
 */
function majoritySample(up, inv, X0, Y0, OW, OH) {
  const { U, w: Uw, h: Uh } = up;
  const a = inv[0] * SS, b = inv[1] * SS, c = inv[2] * SS, d = inv[3] * SS, e = inv[4] * SS, f = inv[5] * SS;
  const out = new Uint32Array(OW * OH);
  const keys = new Uint32Array(SS * SS), cnt = new Uint16Array(SS * SS);
  const at = (qx, qy) => {
    const hx = Math.floor(a * qx + c * qy + e), hy = Math.floor(b * qx + d * qy + f);
    return hx >= 0 && hy >= 0 && hx < Uw && hy < Uh ? U[hy * Uw + hx] : 0;
  };
  for (let j = 0; j < OH; j++) for (let i = 0; i < OW; i++) {
    let n = 0;
    for (let t = 0; t < SS; t++) {
      const qy = Y0 + j + (t + 0.5) / SS;
      for (let s = 0; s < SS; s++) {
        const k = at(X0 + i + (s + 0.5) / SS, qy);
        let z = 0;
        while (z < n && keys[z] !== k) z++;
        if (z === n) { keys[n] = k; cnt[n++] = 1; } else cnt[z]++;
      }
    }
    if (n === 1) { out[j * OW + i] = keys[0]; continue; }
    const kc = at(X0 + i + 0.5, Y0 + j + 0.5);
    let best = 0;
    for (let z = 1; z < n; z++) if (cnt[z] > cnt[best] || (cnt[z] === cnt[best] && keys[z] === kc)) best = z;
    out[j * OW + i] = keys[best];
  }
  return out;
}

/** crop a key picture to its content: { keys, w, h, x, y } or null */
function cropKeys(keys, w, h) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (keys[y * w + x]) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0) return null;
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1, out = new Uint32Array(cw * ch);
  for (let y = 0; y < ch; y++) out.set(keys.subarray((y0 + y) * w + x0, (y0 + y) * w + x0 + cw), y * cw);
  return { keys: out, w: cw, h: ch, x: x0, y: y0 };
}

const rotCache = new WeakMap();
const angleKey = a => { const v = Math.round((((num(a) % 360) + 360) % 360) * 1000) / 1000; return v === 360 ? 0 : v; };

/**
 * Turn a pixel picture by `angle` degrees (clockwise) around `pivot` (continuous pixel coordinates), pixel-art
 * style: no blur, no new colours, transparent stays transparent; whole multiples of 90° move pixels exactly.
 * Returns { rgba, w, h, ox, oy, fx, fy } (cropped to content; w = h = 0 when nothing is left): to put the pivot
 * on the point P, the top-left pixel goes to (round(P.x − fx) + ox, round(P.y − fy) + oy). Use placeSprite().
 * Cached per (picture, angle, pivot) — don't change a picture's pixels in place after turning it.
 */
export function rotateSprite(rgba, w, h, angle, pivot = { x: w / 2, y: h / 2 }) {
  const ak = angleKey(angle), px = num(pivot.x), py = num(pivot.y);
  const key = `${ak}|${px},${py}`;
  let m = rotCache.get(rgba);
  if (!m) { m = new Map(); rotCache.set(rgba, m); }
  if (m.has(key)) return m.get(key);
  const fx = frac(px), fy = frac(py);
  let keys, W, H, X0, Y0;
  const quarter = ak / 90;
  if (Number.isInteger(quarter)) {
    // exact: every source pixel centre lands on one output pixel
    const src = keysCached(rgba, w, h);
    const pts = [];
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const k = src[y * w + x];
      if (!k) continue;
      const [vx, vy] = turn(x + 0.5 - px, y + 0.5 - py, ak);
      const X = Math.floor(clean(fx + vx) + 1e-7), Y = Math.floor(clean(fy + vy) + 1e-7);
      pts.push(X, Y, k);
      if (X < minX) minX = X; if (X > maxX) maxX = X; if (Y < minY) minY = Y; if (Y > maxY) maxY = Y;
    }
    if (!pts.length) return remember(m, key, { rgba: new Uint8ClampedArray(0), w: 0, h: 0, ox: 0, oy: 0, fx, fy });
    W = maxX - minX + 1; H = maxY - minY + 1; X0 = minX; Y0 = minY;
    keys = new Uint32Array(W * H);
    for (let i = 0; i < pts.length; i += 3) keys[(pts[i + 1] - Y0) * W + (pts[i] - X0)] = pts[i + 2];
  } else {
    // output point q (pivot at (fx, fy)) → source p = pivot + R(−angle)(q − f)
    const [c, s] = cosSin(ak);
    const inv = [c, -s, s, c, px - c * fx - s * fy, py + s * fx - c * fy];
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const [x, y] of [[0, 0], [w, 0], [0, h], [w, h]]) {
      const [vx, vy] = turn(x - px, y - py, ak), qx = fx + vx, qy = fy + vy;
      minX = Math.min(minX, qx); maxX = Math.max(maxX, qx); minY = Math.min(minY, qy); maxY = Math.max(maxY, qy);
    }
    X0 = Math.floor(minX) - 1; Y0 = Math.floor(minY) - 1;
    W = Math.ceil(maxX) + 1 - X0; H = Math.ceil(maxY) + 1 - Y0;
    keys = majoritySample(upscaled(rgba, w, h), inv, X0, Y0, W, H);
  }
  const cr = cropKeys(keys, W, H);
  if (!cr) return remember(m, key, { rgba: new Uint8ClampedArray(0), w: 0, h: 0, ox: 0, oy: 0, fx, fy });
  return remember(m, key, { rgba: rgbaOf(cr.keys), w: cr.w, h: cr.h, ox: X0 + cr.x, oy: Y0 + cr.y, fx, fy });
}
function remember(m, key, v) {
  if (m.size > 400) m.delete(m.keys().next().value);
  m.set(key, v);
  return v;
}

/** where a rotateSprite() result's top-left pixel goes so its pivot lands on P */
export function placeSprite(s, P) {
  return { x: roundPx(P.x - s.fx) + s.ox, y: roundPx(P.y - s.fy) + s.oy };
}

/**
 * Draw a picture onto dst through a 2D matrix m = [a, b, c, d, e, f] (canvas setTransform order: picture pixel
 * (x, y) → (a·x + c·y + e, b·x + d·y + f)), e.g. weaponMatrix() from hands.js. Turns of a whole multiple of 90°
 * (and mirrors) copy pixels exactly; other angles use the same pixel-art sampling as rotateSprite. Opaque pixels
 * overwrite dst.
 */
export function drawSprite(dst, dw, dh, src, sw, sh, m) {
  const [a, b, c, d, e, f] = m.map(Number);
  const one = v => Math.abs(Math.abs(v) - 1) < 1e-9, zero = v => Math.abs(v) < 1e-9;
  const put = (X, Y, k) => {
    if (!k || X < 0 || Y < 0 || X >= dw || Y >= dh) return;
    const o = (Y * dw + X) * 4;
    dst[o] = k & 255; dst[o + 1] = (k >>> 8) & 255; dst[o + 2] = (k >>> 16) & 255; dst[o + 3] = k >>> 24;
  };
  if ((zero(b) && zero(c) && one(a) && one(d)) || (zero(a) && zero(d) && one(b) && one(c))) {
    const keys = keysCached(src, sw, sh);
    for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
      const qx = a * (x + 0.5) + c * (y + 0.5) + e, qy = b * (x + 0.5) + d * (y + 0.5) + f;
      put(Math.floor(clean(qx) + 1e-7), Math.floor(clean(qy) + 1e-7), keys[y * sw + x]);
    }
    return;
  }
  // a whole number of times bigger, turned by a multiple of 90° (武器大小 2, 3): every pixel becomes an exact square
  const k = Math.round(Math.hypot(a, b)), is = (v, n) => Math.abs(Math.abs(v) - n) < 1e-9;
  if (k >= 2 && is(Math.hypot(a, b), k) && ((zero(b) && zero(c) && is(a, k) && is(d, k)) || (zero(a) && zero(d) && is(b, k) && is(c, k)))) {
    const keys = keysCached(src, sw, sh);
    for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
      const v = keys[y * sw + x];
      if (v) for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) {
        const px = x + (i + 0.5) / k, py = y + (j + 0.5) / k;
        put(Math.floor(clean(a * px + c * py + e) + 1e-7), Math.floor(clean(b * px + d * py + f) + 1e-7), v);
      }
    }
    return;
  }
  const det = a * d - b * c;
  if (Math.abs(det) < 1e-12) return;
  // inverse: picture point = M⁻¹ (q − (e, f))
  const ia = d / det, ib = -b / det, ic = -c / det, id = a / det;
  const inv = [ia, ib, ic, id, -(ia * e + ic * f), -(ib * e + id * f)];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of [[0, 0], [sw, 0], [0, sh], [sw, sh]]) {
    const qx = a * x + c * y + e, qy = b * x + d * y + f;
    minX = Math.min(minX, qx); maxX = Math.max(maxX, qx); minY = Math.min(minY, qy); maxY = Math.max(maxY, qy);
  }
  const X0 = Math.max(0, Math.floor(minX) - 1), Y0 = Math.max(0, Math.floor(minY) - 1);
  const X1 = Math.min(dw, Math.ceil(maxX) + 1), Y1 = Math.min(dh, Math.ceil(maxY) + 1);
  if (X1 <= X0 || Y1 <= Y0) return;
  const keys = majoritySample(upscaled(src, sw, sh), inv, X0, Y0, X1 - X0, Y1 - Y0);
  for (let y = 0; y < Y1 - Y0; y++) for (let x = 0; x < X1 - X0; x++) put(X0 + x, Y0 + y, keys[y * (X1 - X0) + x]);
}

// ─── posing and drawing ────────────────────────────────────────────────────────

const leanCache = new WeakMap();
/**
 * A long thin thing (the staff in the hand) turned by `angle`: up to 22° off a quarter turn it is the exact quarter turn with
 * its rows (or columns) moved along by whole pixels, so a shaft two pixels wide keeps both outlines; else as every other part.
 */
function turnThing(rgba, w, h, angle, pv) {
  const a = wrapDeg(angle), q = Math.round(a / 90) * 90, off = a - q;
  if (Math.abs(off) > 22 || Math.abs(off) < 0.5) return rotateSprite(rgba, w, h, a, pv);
  const s = rotateSprite(rgba, w, h, q, pv), key = Math.round(off * 10);
  if (!s.w) return s;
  let m = leanCache.get(s);
  if (!m) { m = new Map(); leanCache.set(s, m); }
  if (m.has(key)) return m.get(key);
  // (s.ox, s.oy): its corner, counted from the pixel of the joint
  const tall = s.h >= s.w, k = Math.tan(off * DEG), by = i => Math.round((i + (tall ? s.oy : s.ox)) * (tall ? -k : k)), ends = [by(0), by((tall ? s.h : s.w) - 1)], lo = Math.min(...ends);
  const W = s.w + (tall ? Math.abs(ends[0] - ends[1]) : 0), H = s.h + (tall ? 0 : Math.abs(ends[0] - ends[1])), out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) { const o = (y * s.w + x) * 4; if (s.rgba[o + 3] >= 128) out.set(s.rgba.subarray(o, o + 4), ((tall ? y : y + by(x) - lo) * W + (tall ? x + by(y) - lo : x)) * 4); }
  const c = cropKeys(keysOf(out, W * H), W, H);
  return remember(m, key, { ...s, rgba: rgbaOf(c.keys), w: c.w, h: c.h, ox: s.ox + (tall ? lo : 0) + c.x, oy: s.oy + (tall ? 0 : lo) + c.y });
}

const bendCache = new WeakMap();
/**
 * Hanging cloth: the picture of a part with its lower edge moved b.x pixels sideways and pulled together by b.fold pixels
 * (the back edge stays; one pleat a third from the back swallows the cloth, so the rest of the pattern stays whole); at the joint nothing moves, in between it follows evenly. Whole pixels, row by row, so the
 * pattern stays sharp. → { rgba, w, h, pivot }
 */
function bent(p, b) {
  const pv = pivotOf(p), x = Math.round(Math.max(-p.w * 2, Math.min(p.w * 2, num(b && b.x)))), fold = Math.round(Math.max(0, Math.min(p.w, num(b && b.fold))));
  if (!x && !fold) return { rgba: p.rgba, w: p.w, h: p.h, pivot: pv };
  let m = bendCache.get(p.rgba);
  if (!m) { m = new Map(); bendCache.set(p.rgba, m); }
  const key = `${x}|${fold}|${pv.y}|${p.w}`, have = m.get(key);
  if (have) return { ...have, pivot: { x: pv.x + have.left, y: pv.y } };
  let lo = p.w, hi = -1;
  for (let i = 0; i < p.w * p.h; i++) if (p.rgba[i * 4 + 3] >= 128) { const c = i % p.w; if (c < lo) lo = c; if (c > hi) hi = c; }
  const pleat = Math.round(lo + 0.35 * (hi - lo)), left = Math.max(0, -x), w = p.w + Math.abs(x), rgba = new Uint8ClampedArray(w * p.h * 4);
  for (let y = 0; y < p.h; y++) {
    const k = Math.max(0, Math.min(1, (y + 0.5 - pv.y) / Math.max(1, p.h - 1 - pv.y)));
    let a = p.w, e = -1;
    for (let i = 0; i < p.w; i++) if (p.rgba[(y * p.w + i) * 4 + 3] >= 128) { if (i < a) a = i; e = i; }
    if (e < 0) continue;
    // (front edge and back edge each move evenly: rounding them one by one would make a checkerboard)
    const n = e - a + 1, to = Math.max(Math.min(n, 3), n - Math.round(k * x) + Math.round(k * (x - fold))), dx = left + Math.round(k * x);
    const gone = n - to, cut = Math.max(1, Math.min(to - 1, pleat - a - (gone >> 1)));   // the edges (outlines) stay
    for (let j = 0; j < to; j++) {
      const s = (y * p.w + a + (j < cut ? j : j + gone)) * 4;
      rgba.set(p.rgba.subarray(s, s + 4), (y * w + a + j + dx) * 4);
    }
  }
  const made = { rgba, w, h: p.h, left };
  if (m.size > 60) m.delete(m.keys().next().value);
  m.set(key, made);
  return { ...made, pivot: { x: pv.x + left, y: pv.y } };
}

// ── another size (pose.size) ──

/**
 * What pose.size of a part makes of its box: { w, h, lean, pivot, at(x, y) → where a point of the part goes }, null = nothing. The pixel the
 * joint is in stays where it is, so a body that is joined to the ground at its lowest row stays on it. Whole pixels.
 */
function stretched(p, v) {
  const most = n => Math.max(8, 4 * n), W = Math.max(1, Math.min(most(p.w), p.w + Math.round(num(v && v.w)))), H = Math.max(1, Math.min(most(p.h), p.h + Math.round(num(v && v.h))));
  const lean = Math.max(-2 * H, Math.min(2 * H, Math.round(num(v && v.lean)))), round = Math.max(0, Math.min(H, Math.round(num(v && v.round))));
  if (W === p.w && H === p.h && !lean && !round) return null;
  const pv = pivotOf(p), kx = W / p.w, ky = H / p.h, jx = Math.floor((Math.floor(pv.x) + 0.5) * kx), jy = Math.floor((Math.floor(pv.y) + 0.5) * ky);
  const by = y => lean * (jy + 0.5 - y) / Math.max(1, H - 1), moved = Array.from({ length: H }, (_, y) => Math.round(by(y + 0.5)) || 0), left = Math.max(0, -Math.min(...moved));
  const pivot = { x: jx + frac(pv.x) + left, y: jy + frac(pv.y) };
  return { w: W, h: H, lean, round, kx, ky, moved, left, right: Math.max(0, ...moved), jy, pivot, at: (x, y) => { const Y = pivot.y + (y - pv.y) * ky; return { x: pivot.x + (x - pv.x) * kx + (lean ? by(Y) : 0), y: Y }; } };
}

/** how far every pixel of a picture is from the outside (1 = on the edge), up to `most`, then most + 1; corners: diagonal steps count */
function depths(on, w, h, corners, most = 4) {
  // (with an empty rim around it, so nobody has to ask where the picture ends)
  const W = w + 2, m = new Uint8Array(W * (h + 2)), d = new Uint8Array(w * h), next = corners ? [-1, 1, -W, W, -W - 1, 1 - W, W - 1, W + 1] : [-1, 1, -W, W];
  let todo = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (on[y * w + x]) { const i = (y + 1) * W + x + 1; m[i] = most + 1; todo.push(i); }
  for (let k = 1; k <= most && todo.length; k++) {
    const left = [];
    for (const i of todo) { let edge = false; for (let n = 0; n < next.length; n++) if (m[i + next[n]] < k) { edge = true; break; } if (edge) m[i] = k; else left.push(i); }
    todo = left;
  }
  for (let y = 0; y < h; y++) d.set(m.subarray((y + 1) * W + 1, (y + 1) * W + 1 + w), y * w);
  return d;
}

const edgeCache = new WeakMap();
/** the outline of a picture: how thick it is (wide), does it fill its corners, the depth of every pixel */
function edgeOf(rgba, w, h) {
  let e = edgeCache.get(rgba);
  if (e && e.w === w && e.h === h) return e;
  const on = keysCached(rgba, w, h), thin = depths(on, w, h, false), fat = depths(on, w, h, true), lum = k => 0.3 * (k & 255) + 0.59 * ((k >>> 8) & 255) + 0.11 * ((k >>> 16) & 255);
  // ink: much darker than the middle of the picture
  const mid = [];
  for (let i = 0; i < on.length; i++) if (thin[i] > 2) mid.push(lum(on[i]));
  mid.sort((a, b) => a - b);
  const dark = mid.length ? 0.62 * mid[mid.length >> 1] : 0, share = pick => { let n = 0, s = 0; for (let i = 0; i < on.length; i++) if (on[i] && pick(i)) { n++; if (lum(on[i]) < dark) s++; } return n ? s / n : 0; };
  const line = share(i => thin[i] === 1) > 0.6, corners = line && share(i => thin[i] > 1 && fat[i] === 1) > 0.5, d = corners ? fat : thin;
  let wide = 1;
  while (line && wide < 3 && share(i => d[i] === wide + 1 && (corners || fat[i] > wide)) > 0.6) wide++;
  e = { w, h, d, wide, corners };
  edgeCache.set(rgba, e);
  return e;
}

/**
 * n rows (or columns) → m: which old one every new one is. Spread evenly, but where taking one out or doubling one changes the least
 * (cost), so small things in the picture stay whole.
 */
function rowsFor(n, m, cost) {
  const times = new Array(n).fill(1), k = Math.abs(n - m);
  if (m > n) for (let i = 0; i < n; i++) times[i] += Math.floor(k / n);
  const left = m > n ? k % n : k;
  for (let j = 0; j < left; j++) {
    const a = Math.floor(j * n / left), b = Math.floor((j + 1) * n / left), mid = (a + b - 1) / 2;
    let best = a, bv = Infinity;
    for (let i = a; i < b; i++) { const v = cost(i, m > n) + 0.02 * Math.abs(i - mid) + (n > 2 && (i === 0 || i === n - 1) ? 1e6 : 0); if (v < bv) { bv = v; best = i; } }
    times[best] += m > n ? 1 : -1;
  }
  return times.flatMap((t, i) => new Array(t).fill(i));
}

/** a part of several pieces next to each other (two eyes) gets wider by its gaps: the pieces move apart and stay as they are. null = it can't */
function spread(p, W) {
  const { w, h } = p, src = keysCached(p.rgba, w, h), free = [], runs = [];
  for (let x = 0; x < w; x++) { let any = 0; for (let y = 0; y < h && !any; y++) any = src[y * w + x]; if (any) continue; free.push(x); if (x && runs.length && runs.at(-1).at(-1) === x - 1) runs.at(-1).push(x); else runs.push([x]); }
  if (!free.length || w - W > free.length - runs.length) return null;
  const times = new Array(w).fill(1), order = runs.flatMap(r => r.slice(1).concat(r[0])), k = Math.abs(W - w);
  if (W < w) for (let left = k, j = 0; left; j++) { const r = runs[j % runs.length].filter(x => times[x]); if (r.length > 1) { times[r[r.length >> 1]] = 0; left--; } }
  else for (let j = 0; j < k; j++) times[order[j % order.length]]++;
  const cols = times.flatMap((t, x) => new Array(t).fill(x)), out = new Uint32Array(W * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < W; x++) out[y * W + x] = src[y * w + cols[x]];
  return rgbaOf(out);
}

const sizeCache = new WeakMap();
/**
 * A part in another size: wider / narrower, higher / lower, its top leaning over, its flat base round (it let go of the ground). Clean pixels:
 * first the new silhouette, then its edge is drawn again as thick as it was, every pixel of it in the colour of the nearest old edge pixel;
 * inside, whole rows and columns are taken out or doubled. → { rgba, w, h, pivot, at }
 */
function sized(p, v) {
  if (v && v.shut === 2) return { rgba: new Uint8ClampedArray(4), w: 1, h: 1, pivot: { x: 0.5, y: 0.5 }, at: () => ({ x: 0.5, y: 0.5 }) };   // not to be seen
  if (v && v.shut) { const q = { ...p, ...shut(p) }; return sized(q, { w: v.w }) || { rgba: q.rgba, w: q.w, h: q.h, pivot: pivotOf(q), at: (x, y) => ({ x, y: y - pivotOf(p).y + pivotOf(q).y }) }; }
  const g = stretched(p, v);
  if (!g) return null;
  if (g.w !== p.w) {
    const key = `gap|${g.w}`;
    let m = sizeCache.get(p.rgba);
    if (!m) { m = new Map(); sizeCache.set(p.rgba, m); }
    if (!m.has(key)) m.set(key, spread(p, g.w));
    const rgba = m.get(key);
    if (rgba) { const q = { ...p, rgba, w: g.w, pivot: { x: g.pivot.x - g.left, y: pivotOf(p).y } }, f = sized(q, { ...v, w: 0 }) || { rgba, w: g.w, h: p.h }; return { ...f, pivot: g.pivot, at: g.at }; }
  }
  let m = sizeCache.get(p.rgba);
  if (!m) { m = new Map(); sizeCache.set(p.rgba, m); }
  const key = `${g.w}|${g.h}|${g.lean}|${g.round}|${g.jy}|${p.w}`, have = m.get(key);
  if (have) return { ...have, pivot: g.pivot, at: g.at };
  const { w, h } = p, src = keysCached(p.rgba, w, h), e = edgeOf(p.rgba, w, h), differ = (i, j) => (src[i] !== src[j] ? (!src[i] !== !src[j] ? 2 : 1) : 0);
  const costRow = (y, more) => { let s = 0; for (let x = 0; x < w; x++) { const i = y * w + x, a = y > 0 ? differ(i, i - w) : 0, b = y < h - 1 ? differ(i, i + w) : 0; s += more ? a + b : a && b ? 3 * Math.max(a, b) : 0.5 * Math.min(1, a + b); } return s; };
  const costCol = (x, more) => { let s = 0; for (let y = 0; y < h; y++) { const i = y * w + x, a = x > 0 ? differ(i, i - 1) : 0, b = x < w - 1 ? differ(i, i + 1) : 0; s += more ? a + b : a && b ? 3 * Math.max(a, b) : 0.5 * Math.min(1, a + b); } return s; };
  const rows = rowsFor(h, g.h, costRow), cols = rowsFor(w, g.w, costCol), W = g.w + g.left + g.right, H = g.h, on = new Uint8Array(W * H);
  const solid = silhouette(p, g, src, rows, cols);
  if (g.round) roundBase(solid, g);
  for (let y = 0; y < H; y++) for (let x = 0; x < g.w; x++) if (solid[y * g.w + x]) on[y * W + x + g.left + g.moved[y]] = 1;
  if (g.lean) evenSides(on, W, H);
  const d = depths(on, W, H, e.corners, e.wide), out = new Uint32Array(W * H), reach = Math.max(w, h);
  /** the old pixel nearest to (x, y) that ok() likes; distances as they are in the new picture */
  const near = (x, y, ok) => {
    const X = Math.floor(x), Y = Math.floor(y);
    let best = -1, bv = Infinity;
    for (let r = 0; r <= reach && (best < 0 || (r - 1) * Math.min(g.kx, g.ky) <= Math.sqrt(bv)); r++) for (let b = Y - r; b <= Y + r; b++) {
      if (b < 0 || b >= h) continue;
      for (let a = X - r; a <= X + r; a += b === Y - r || b === Y + r ? 1 : Math.max(1, 2 * r)) {
        if (a < 0 || a >= w || !ok(b * w + a)) continue;
        const v = ((a + 0.5 - x) * g.kx) ** 2 + ((b + 0.5 - y) * g.ky) ** 2;
        if (v < bv - 1e-9) { bv = v; best = b * w + a; }
      }
    }
    return best;
  };
  const inside = i => src[i] && e.d[i] > e.wide, some = src.some((k, i) => inside(i));
  for (let y = 0; y < H; y++) for (let x = 0; x < g.w; x++) {
    const i = y * W + x + g.left + g.moved[y];
    if (!on[i]) continue;
    const fx = (x + 0.5) / g.kx, fy = (y + 0.5) / g.ky, s = rows[y] * w + cols[x];
    const from = d[i] <= e.wide || !some ? near(fx, fy, j => src[j] && e.d[j] === Math.min(d[i], e.wide)) : inside(s) ? s : near(cols[x] + 0.5, rows[y] + 0.5, inside);
    out[i] = src[from >= 0 ? from : near(fx, fy, j => src[j])];
  }
  const made = { rgba: rgbaOf(out), w: W, h: H, edge: { d, wide: e.wide } };
  if (m.size > 120) m.delete(m.keys().next().value);
  m.set(key, made);
  return { ...made, pivot: g.pivot, at: g.at };
}

const sumCache = new WeakMap();
/** for every corner of the 4 × as big silhouette: how many of its pixels lie above and left of it */
function smoothSum(p, src) {
  let s = sumCache.get(p.rgba);
  if (s && s.length === (4 * p.w + 1) * (4 * p.h + 1)) return s;
  const W = 4 * p.w, H = 4 * p.h, on = scale2x(scale2x(Uint32Array.from(src, k => (k ? 1 : 0)), p.w, p.h), 2 * p.w, 2 * p.h);
  s = new Int32Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) for (let x = 0, row = 0; x < W; x++) { row += on[y * W + x]; s[(y + 1) * (W + 1) + x + 1] = s[y * (W + 1) + x + 1] + row; }
  sumCache.set(p.rgba, s);
  return s;
}

/** closed eyes, a closed mouth: every piece of the part is a line as wide as it, in the darkest colour the part has → { rgba, w, h, pivot } */
const shutCache = new WeakMap();
function shut(p) {
  let m = shutCache.get(p.rgba);
  if (!m) {
    const { w, h } = p, src = keysCached(p.rgba, w, h), seen = new Uint8Array(w * h), lines = [], lum = k => 0.3 * (k & 255) + 0.59 * ((k >>> 8) & 255) + 0.11 * ((k >>> 16) & 255);
    let ink = 0;
    for (const k of src) if (k && (!ink || lum(k) < lum(ink))) ink = k;
    for (let i = 0; i < src.length; i++) if (src[i] && !seen[i]) {
      const px = [i], b = { x0: w, x1: 0, y0: h, y1: 0 };
      seen[i] = 1;
      for (let n = 0; n < px.length; n++) { const x = px[n] % w, y = (px[n] / w) | 0; b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x); b.y0 = Math.min(b.y0, y); b.y1 = Math.max(b.y1, y); for (let Y = Math.max(0, y - 1); Y <= Math.min(h - 1, y + 1); Y++) for (let X = Math.max(0, x - 1); X <= Math.min(w - 1, x + 1); X++) if (src[Y * w + X] && !seen[Y * w + X]) { seen[Y * w + X] = 1; px.push(Y * w + X); } }
      lines.push({ ...b, y: (b.y0 + b.y1 + 1) >> 1 });
    }
    if (!lines.length) m = { rgba: p.rgba, w, h, up: 0 };
    else {
      // (two eyes drawn a pixel higher and lower: one height)
      const ys = lines.map(l => l.y), top = Math.min(...ys), flat = Math.max(...ys) - top <= 1, H = flat ? 1 : Math.max(...ys) - top + 1, out = new Uint32Array(w * H);
      for (const l of lines) for (let x = l.x0; x <= l.x1; x++) out[(flat ? 0 : l.y - top) * w + x] = ink;
      m = { rgba: rgbaOf(out), w, h: H, up: top };
    }
    shutCache.set(p.rgba, m);
  }
  const pv = pivotOf(p);
  return { rgba: m.rgba, w: m.w, h: m.h, pivot: { x: pv.x, y: pv.y - m.up } };
}

/** the new silhouette (g.w × g.h, 1 = there): a few rows or columns more or less are just that; more is drawn again smoothly */
function silhouette(p, g, src, rows, cols) {
  const { w } = p, out = new Uint8Array(g.w * g.h);
  if (Math.abs(g.kx - 1) <= SMOOTH_FROM && Math.abs(g.ky - 1) <= SMOOTH_FROM) {
    for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) out[y * g.w + x] = src[rows[y] * w + cols[x]] ? 1 : 0;
    return out;
  }
  // the outline four times as big without steps, and of that every new pixel that is at least half inside
  const s = smoothSum(p, src), W = 4 * w + 1, cut = (n, k, most) => Array.from({ length: n + 1 }, (_, i) => Math.min(most, Math.round(4 * i / k))), xs = cut(g.w, g.kx, 4 * w), ys = cut(g.h, g.ky, 4 * p.h);
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
    const a = xs[x], b = Math.max(a + 1, xs[x + 1]), c = ys[y], d = Math.max(c + 1, ys[y + 1]);
    if (2 * (s[d * W + b] - s[c * W + b] - s[d * W + a] + s[c * W + a]) >= (b - a) * (d - c)) out[y * g.w + x] = 1;
  }
  // (the first and last row and column must not get lost: it would hover over the ground)
  const line = (n, at, from) => { for (let i = 0; i < n; i++) if (out[at(i)]) return; for (let i = 0; i < n; i++) if (src[from(i)]) out[at(i)] = 1; };
  line(g.w, x => x, x => cols[x]); line(g.w, x => (g.h - 1) * g.w + x, x => (p.h - 1) * w + cols[x]);
  line(g.h, y => y * g.w, y => rows[y] * w); line(g.h, y => y * g.w + g.w - 1, y => rows[y] * w + w - 1);
  return out;
}
const SMOOTH_FROM = 0.12;

/** rows pushed sideways leave one or two rows sticking out of a side, or missing in it: away with them */
function evenSides(on, w, h) {
  for (const side of [0, 1]) {
    const at = (y, i) => y * w + (side ? w - 1 - i : i), x = Array.from({ length: h }, (_, y) => { for (let i = 0; i < w; i++) if (on[at(y, i)]) return i; return -1; });
    for (let y = 1; y < h - 1; y++) for (const n of [1, 2]) {
      const a = x[y - 1], b = x[y], c = x[y + n];
      if (y + n >= h || a < 0 || b < 0 || c < 0 || x[y + n - 1] !== b) continue;
      if (b < a && b < c && b + 1 < w) for (let k = 0; k < n; k++) { if (on[at(y + k, b + 1)]) { on[at(y + k, b)] = 0; x[y + k] = b + 1; } }
      else if (b > a && b > c) for (let k = 0; k < n; k++) { on[at(y + k, b - 1)] = 1; x[y + k] = b - 1; }
    }
  }
}

/** the last g.round rows get narrower towards the bottom, like the lower half of an egg */
function roundBase(on, { w, h, round: n }) {
  const ends = y => { let a = w, e = -1; for (let x = 0; x < w; x++) if (on[y * w + x]) { a = Math.min(a, x); e = x; } return [a, e]; };
  const [a, e] = ends(Math.max(0, h - 1 - n)), far = Math.min((e - a + 1) * 0.42, 2.4 * n);
  if (e < a) return;
  for (let r = 0; r < Math.min(n, h); r++) {
    const k = (n - r - 0.5) / n, cut = Math.round(far * (1 - Math.sqrt(Math.max(0, 1 - k * k)))), y = h - 1 - r;
    for (let x = 0; x < w; x++) if (x < a + cut || x > e - cut) on[y * w + x] = 0;
  }
}

/**
 * A foot may have a second picture: drawn turned to the viewer, it has one that points forward (part.side = { rgba, w, h, pivot }; pose.look = { foot_front: "side" }
 * = this frame uses it). Both have the ankle as their joint, so nothing else changes place; the forward one brings its whole ankle along and lies just over the shin. seen: the part as this look shows it (no such picture: as drawn).
 */
const FEET = ["foot_back", "foot_front"], seen = (p, look) => (p.side?.rgba && look && look[p.id] === "side" ? { ...p, rgba: p.side.rgba, w: p.side.w, h: p.side.h, pivot: p.side.pivot || p.pivot } : p);
/** the look with every foot forward that can be; null = no foot has a second picture */
export function sideLook(rig) { const l = (rig?.parts || []).filter(p => FEET.includes(p.id) && p.side?.rgba && p.side.w > 0 && p.side.h > 0).map(p => [p.id, "side"]); return l.length && !rig.body ? Object.fromEntries(l) : null; }
/** the same figure with these pictures in place of the drawn ones, to work out frames with: joints, ground line and height are those of the figure as drawn */
const facing = (rig, look) => (look ? { ...rig, parts: rig.parts.map(p => { const q = seen(p, look), up = q !== p && rig.parts.find(v => v.id === p.parent); return up ? { ...q, z: zOf(up) + 0.05 } : q; }), drawn: rig.drawn || rig } : rig);

/**
 * Which frames show the feet forward: → one look per frame, {} = as drawn. act: "walk" | "idle" | "swing" | "death", or the kind of a script ("move", "attack", "other" …).
 * Standing about: as drawn. Going: forward, all of it. Dying: the first frame as drawn. A blow and everything else: as drawn as long as he still stands as drawn at the beginning,
 * and again when he is back there at the end; in between it never changes. Feet that never leave their place never change either.
 */
export function autoLook(rig, poses, { act = "other", loop = false } = {}) {
  const side = sideLook(rig), as = v => ({ ...v }), all = v => poses.map(() => as(v));
  if (!side || act === "idle") return all({});
  if (act === "walk" || act === "move") return all(side);
  if (act === "death") return poses.map((_, i) => as(i ? side : {}));
  const base = rig.drawn || rig, rest = forwardKinematics(base, {}), ids = FEET.filter(id => rest[id]), by = restInfo(base).by, few = Math.max(1.5, 0.05 * Math.max(0, ...ids.map(id => by - (rest[id.replace("foot_", "leg_") + "_upper"]?.y ?? by))));
  const at = poses.map(p => { const fk = forwardKinematics(base, p), placed = ids.every(id => Math.hypot(fk[id].x - rest[id].x, fk[id].y - rest[id].y) < 1 && Math.abs(wrapDeg(fk[id].angle)) < 1), t = fk.torso, o = rest.torso; return { placed, stands: placed && (!t || (Math.hypot(t.x - o.x, t.y - o.y) <= few && Math.abs(wrapDeg(t.angle)) < 45)) }; });
  if (at.every(v => v.placed)) return all({});
  if (loop) return all(side);
  let a = 0, b = poses.length;
  while (a < b && at[a].stands) a++;
  while (b > a && at[b - 1].stands) b--;
  return poses.map((_, i) => as(i >= a && i < b ? side : {}));
}
/** frames worked out with the feet they show: make(rig, only) → frames; only: the numbers of the frames that are needed (none = all; the others may be null) */
export function withFeet(rig, how, make) {
  const side = sideLook(rig);
  if (!side || how.act === "idle") return make(rig);
  const front = make(facing(rig, side)), looks = autoLook(rig, front, how), still = looks.flatMap((l, i) => (Object.keys(l).length ? [] : [i])), own = still.length ? make(rig, still) : [];
  return front.map((p, i) => (Object.keys(looks[i]).length ? { ...p, look: looks[i] } : own[i]));
}

/**
 * Every drawable part for a pose, snapped to the pixel grid: a part's pivot goes to its parent's *drawn* joint,
 * so joints stay together after rounding. Returns { list (drawing order), map: id → placement, main }.
 */
function placements(rig, pose = {}) {
  const { order, byId, main } = chain(rig);
  const rot = (pose && pose.rot) || {}, shift = (pose && pose.shift) || {}, size = pose && pose.size;
  const map = new Map(), soft = rig?.body || (byId.has("foot_front") || byId.has("foot_back") ? "walker" : ""), late = LATE[soft];
  for (const drawn of order) {
    const p = pose?.look ? seen(drawn, pose.look) : drawn, pv = pivotOf(p), sh = shift[p.id] || {};
    const par = p.parent ? map.get(p.parent) : null;
    const angle = (par ? par.angle : 0) + num(rot[p.id]);
    let Wx, Wy;
    if (!par) { const at = rootAt(p); Wx = at.x + num(pose.x) + num(sh.x); Wy = at.y + num(pose.y) + num(sh.y); }
    else {
      // (a parent in another size takes along what hangs on it)
      const g = par.form, ppv = g ? g.pivot : pivotOf(byId.get(p.parent)), at = g ? g.at(atOf(p).x, atOf(p).y) : atOf(p);
      const [vx, vy] = turn(at.x + num(sh.x) - ppv.x, at.y + num(sh.y) - ppv.y, par.angle);
      Wx = par.P.x + vx; Wy = par.P.y + vy;
    }
    const fx = frac(pv.x), fy = frac(pv.y);
    const P = { x: roundPx(Wx - fx) + fx, y: roundPx(Wy - fy) + fy };
    const form = size && size[p.id] ? sized(p, size[p.id]) : null;
    const pic = form || (pose && pose.bend && pose.bend[p.id] ? bent(p, pose.bend[p.id]) : null);
    const spr = late?.has(p.id) ? NOTHING : pic ? rotateSprite(pic.rgba, pic.w, pic.h, angle, pic.pivot) : (p.id === "held" || p.id === "held_front" ? turnThing : rotateSprite)(p.rgba, p.w, p.h, angle, pv);
    const tl = placeSprite(spr, P);
    map.set(p.id, { part: p, id: p.id, z: p !== drawn && par ? par.z + 0.05 : zOf(p), angle, P, spr, x: tl.x, y: tl.y, ...(form ? { form } : {}) });
  }
  SHAPERS[soft]?.(rig, pose, map);   // people with feet, and kinds that redraw their parts in a pose (a bent band, thin legs)
  const list = [...map.values()].filter(pl => pl.spr.w > 0).map((pl, i) => ({ pl, i }))
    .sort((u, v) => u.pl.z - v.pl.z || u.i - v.i).map(u => u.pl);
  return { list, map, main };
}

function boxOf(list) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const pl of list) {
    x0 = Math.min(x0, pl.x); y0 = Math.min(y0, pl.y);
    x1 = Math.max(x1, pl.x + pl.spr.w); y1 = Math.max(y1, pl.y + pl.spr.h);
  }
  return x1 > x0 ? { x0, y0, x1, y1 } : null;
}

/**
 * The rig standing (rest pose): anchor column ax (the column of the root's joint), feet row by (lowest drawn
 * row), both in world pixels, and the standing height.
 */
export function restInfo(rig) {
  if (rig.drawn) return restInfo(rig.drawn.parts.length === rig.parts.length ? rig.drawn : { ...rig.drawn, parts: rig.drawn.parts.filter(p => rig.parts.some(q => q.id === p.id)) });
  const { list, main } = placements(rig, {});
  const b = boxOf(list);
  const ax = main ? Math.floor(clean(rootAt(main).x)) : 0;
  const by = b ? b.y1 - 1 : 0;
  return { ax, by, height: b ? b.y1 - b.y0 : 0, box: b };
}

function canvasFromBoxes(rest, boxes, margin = 1) {
  let x0 = rest.ax, y0 = rest.by, x1 = rest.ax + 1, y1 = rest.by + 1;
  for (const b of boxes) if (b) { x0 = Math.min(x0, b.x0); y0 = Math.min(y0, b.y0); x1 = Math.max(x1, b.x1); y1 = Math.max(y1, b.y1); }
  const m = Math.max(0, Math.round(num(margin)));
  x0 -= m; y0 -= m; x1 += m; y1 += m;
  const ax = rest.ax - x0, by = rest.by - y0;
  // cx / base: the same canvas in character.js terms (placeFrame / stripFromFrames / handToFrame)
  return { x0, y0, w: x1 - x0, h: y1 - y0, ax, by, cx: ax, base: by };
}

/**
 * One canvas for a whole animation (every frame the same size and anchor): { x0, y0, w, h, ax, by, cx, base }.
 * x0 / y0 = world pixel of the canvas's top-left; ax / by (= cx / base) = anchor column / feet row on the canvas.
 * poses: an array of poses or an animation { frames }.
 */
export function canvasForAnimation(rig, poses, margin = 1) {
  const list = Array.isArray(poses) ? poses : (poses && poses.frames) || [];
  return canvasFromBoxes(restInfo(rig), list.map(p => boxOf(placements(rig, p).list)), margin);
}

/** direction (degrees) from the grip part's joint to the grip point: where the weapon points when the wrist is straight */
function gripRestDir(rig) {
  const g = rig.grip, p = g && chain(rig).byId.get(g.part);
  if (!p) return 90;
  const pv = pivotOf(p), vx = num(g.x) - pv.x, vy = num(g.y) - pv.y;
  return Math.hypot(vx, vy) < 1e-6 ? 90 : Math.atan2(vy, vx) / DEG;
}

/**
 * Draw one pose. opts.canvas: from canvasForAnimation (or character.js canvasFor-style { w, h, cx, base });
 * without it the canvas fits this pose. Returns { back, front, all, hand }: three frames { rgba, w, h, ax, by }
 * of the same size and anchor (back = parts with z < weaponZ, front = the rest) and the hand point
 * { dx, dy, angle, flip: false, behind } (null when the rig has no grip part).
 * pose.weaponBehind: the weapon goes under the whole body on this frame — back is empty, every part is in front,
 * hand.behind = true (drawing back → weapon → front still works).
 * pose.weaponAt { x, y }: the weapon moved that many pixels from the hand on this frame (the grip lands there);
 * pose.weaponFlip: the weapon mirrored left–right on this frame (around its grip). rig.weaponScale: its size, every frame.
 * opts.snap (degrees, true = 12) with opts.aim (the weapon picture's aim): when the weapon's turn is that close
 * to a multiple of 45°, the hand angle snaps onto it (sharper weapon pixels); the arm itself doesn't move.
 */
const inkOf = new WeakMap(), dim = (a, i) => Math.max(a[i], a[i + 1], a[i + 2]), LINED = /^(torso|arm_|leg_|foot_)/;
/** which parts of the standing picture have a dark outline round them, and its colour */
function inkIn(rig) {
  const key = rig.parts[0]?.rgba; if (key && inkOf.has(key)) return inkOf.get(key);
  const { list } = placements(rig, {}), b = boxOf(list), W = b.x1 - b.x0 + 3, H = b.y1 - b.y0 + 3, who = new Array(W * H), px = new Uint8ClampedArray(W * H * 4), many = new Map(), seen1 = {};
  for (const m of list) for (let y = 0; y < m.spr.h; y++) for (let x = 0; x < m.spr.w; x++) { const s = (y * m.spr.w + x) * 4; if (m.spr.rgba[s + 3] < 128) continue; const i = (m.y + y - b.y0 + 1) * W + m.x + x - b.x0 + 1; who[i] = m.id; px.set(m.spr.rgba.subarray(s, s + 4), i * 4); }
  const edge = []; for (let i = W; i < W * H - W; i++) if (who[i] && [i - 1, i + 1, i - W, i + W].some(j => !who[j])) { edge.push(i); const k = (px[i * 4] << 16) | (px[i * 4 + 1] << 8) | px[i * 4 + 2]; many.set(k, (many.get(k) || 0) + 1); }
  const ink = [...many].reduce((p, q) => (q[1] > p[1] ? q : p), [0, 0])[0], rgb = [(ink >> 16) & 255, (ink >> 8) & 255, ink & 255], most = dim(rgb, 0) + 48, parts = new Set();
  for (const i of edge) { const q = (seen1[who[i]] ||= [0, 0]); q[0]++; if (dim(px, i * 4) < most) q[1]++; }
  const all = edge.filter(i => dim(px, i * 4) < most).length / Math.max(1, edge.length);
  if (dim(rgb, 0) < 70 && all > 0.85) for (const p of rig.parts) if (LINED.test(p.id) && (!seen1[p.id] || seen1[p.id][0] < 12 || seen1[p.id][1] >= 0.6 * seen1[p.id][0])) parts.add(p.id);
  const out = { rgb, most, parts }; if (key) inkOf.set(key, out);
  return out;
}
/**
 * A figure that is outlined all round stays so when it moves: where a limb, the body or a joint comes out with bare colour at the edge (it was cut there, or something lay
 * over it), that edge becomes line; loose dots beside the figure go, a hole of one pixel is closed. Standing as drawn nothing is touched. (changes all and the layers)
 */
function closeLines(rig, list, { x0, y0, W, H }, all, layers) {
  const ink = inkIn(rig); if (!ink.parts.size) return;
  const who = new Array(W * H), on = i => all[i * 4 + 3] >= 128, set = (i, c) => { for (const a of [all, ...layers]) if (a === all || a[i * 4 + 3] >= 128) { if (c) a.set(c, i * 4); else a.fill(0, i * 4, i * 4 + 4); } }, four = i => { const x = i % W; return [x ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W < W * H ? i + W : -1]; };
  for (const m of list) for (let y = 0; y < m.spr.h; y++) for (let x = 0; x < m.spr.w; x++) if (m.spr.rgba[(y * m.spr.w + x) * 4 + 3] >= 128) { const a = m.x + x - x0, b = m.y + y - y0; if (a >= 0 && b >= 0 && a < W && b < H) who[b * W + a] = m.id; }
  // loose dots
  const done = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) if (on(i) && !done[i]) { const px = [i]; done[i] = 1; for (let k = 0; k < px.length; k++) { const x = px[k] % W, y = (px[k] / W) | 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const X = x + a, Y = y + b, j = Y * W + X; if (X >= 0 && Y >= 0 && X < W && Y < H && on(j) && !done[j]) { done[j] = 1; px.push(j); } } } if (px.length <= 4 && px.every(j => ink.parts.has(who[j]))) for (const j of px) set(j, null); }
  const line = [...ink.rgb, 255], eight = i => { const x = i % W, y = (i / W) | 0, q = []; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) if ((a || b) && x + a >= 0 && x + a < W && y + b >= 0 && y + b < H) q.push(i + b * W + a); return q; }, fill = i => { all.set(line, i * 4); layers[1].set(line, i * 4); who[i] = "torso"; }, ours = q => q.filter(j => on(j) && ink.parts.has(who[j])).length;
  // small holes inside (a gap between arm and body is bigger), notches and whiskers of one pixel along the edge
  const seen1 = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) if (!on(i) && !seen1[i]) { const px = [i]; let out = false; seen1[i] = 1; for (let k = 0; k < px.length; k++) for (const j of four(px[k])) if (j < 0) out = true; else if (!on(j) && !seen1[j]) { seen1[j] = 1; px.push(j); } if (!out && px.length <= 6 && px.every(j => ours(eight(j)) >= 2)) for (const j of px) fill(j); }
  for (let t = 0; t < 5; t++) {
    const more = [], less = [];
    for (let i = 0; i < W * H; i++) { const q = eight(i), n = q.filter(on).length; if (!on(i) ? n >= 6 && ours(q) >= 4 && four(i).filter(j => j >= 0 && on(j)).length >= 3 : n <= 2 && ink.parts.has(who[i]) && dim(all, i * 4) < ink.most) (on(i) ? less : more).push(i); else if (on(i) && n <= 3 && ink.parts.has(who[i]) && dim(all, i * 4) < ink.most && four(i).filter(j => j >= 0 && on(j)).length <= 1) less.push(i); }
    if (t > 1) more.length = 0;
    for (const i of more) fill(i);
    for (const i of less) set(i, null);
  }
  // (a few pixels of cloth alone in the line at the edge, the end of a belt behind an arm: line)
  const lit = i => on(i) && dim(all, i * 4) >= ink.most, kept = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) if (lit(i) && !kept[i]) { const px = [i]; kept[i] = 1; for (let k = 0; k < px.length; k++) for (const j of eight(px[k])) if (lit(j) && !kept[j]) { kept[j] = 1; px.push(j); } if (px.length <= 4 && px.every(j => /^(torso|arm_.*_upper|leg_.*_upper)$/.test(who[j]) && ink.parts.has(who[j])) && px.some(j => eight(j).some(v => eight(v).some(q => !on(q))))) for (const j of px) set(j, line); }
  const bare = []; for (let i = 0; i < W * H; i++) if (on(i) && ink.parts.has(who[i]) && dim(all, i * 4) >= ink.most && four(i).some(j => j < 0 || !on(j))) bare.push(i);
  for (const i of bare) set(i, line);
}
export function renderPose(rig, pose = {}, opts = {}) {
  const rest = restInfo(rig);
  const { list, map } = placements(rig, pose);
  let cv = opts.canvas;
  if (!cv) cv = canvasFromBoxes(rest, [boxOf(list)], opts.margin ?? 1);
  const ax = cv.ax ?? cv.cx, by = cv.by ?? cv.base;
  const x0 = cv.x0 ?? rest.ax - ax, y0 = cv.y0 ?? rest.by - by;
  const W = cv.w, H = cv.h, wz = weaponZOf(rig), behind = Boolean(pose && pose.weaponBehind);
  const back = new Uint8ClampedArray(W * H * 4), front = new Uint8ClampedArray(W * H * 4), all = new Uint8ClampedArray(W * H * 4);
  for (const pl of list) {
    const { rgba, w, h } = pl.spr, layer = !behind && pl.z < wz ? back : front;
    for (let y = 0; y < h; y++) {
      const ty = pl.y + y - y0;
      if (ty < 0 || ty >= H) continue;
      for (let x = 0; x < w; x++) {
        const s = (y * w + x) * 4;
        if (rgba[s + 3] < 128) continue;
        const tx = pl.x + x - x0;
        if (tx < 0 || tx >= W) continue;
        const d = (ty * W + tx) * 4;
        for (let k = 0; k < 4; k++) { layer[d + k] = rgba[s + k]; all[d + k] = rgba[s + k]; }
      }
    }
  }
  if (map.has("foot_front") && !rig.body && pose && (pose.clean || rig.pics >= 2 || rig.slice?.pics >= 2) && (Object.entries(pose.rot || {}).some(([k, v]) => k !== "weapon" && Math.abs(num(v)) > 1e-6) || Object.values(pose.shift || {}).some(v => num(v?.x) || num(v?.y)))) closeLines(rig, list, { x0, y0, W, H }, all, [front, back]);
  const frame = rgba => ({ rgba, w: W, h: H, ax, by });
  return { back: frame(back), front: frame(front), all: frame(all), hand: handOf(rig, pose, map, rest, opts) };
}

/** The hand point of a pose (same as renderPose(...).hand, without drawing). opts: { snap, aim }. */
export function handFor(rig, pose = {}, opts = {}) {
  return handOf(rig, pose, placements(rig, pose).map, restInfo(rig), opts);
}

function handOf(rig, pose, map, rest, opts = {}) {
  const g = rig.grip, pl = g && map.get(g.part);
  if (!pl) return null;
  const pv = pl.form ? pl.form.pivot : pivotOf(pl.part), held = pl.form ? pl.form.at(num(g.x), num(g.y)) : { x: num(g.x), y: num(g.y) };
  const [vx, vy] = turn(held.x - pv.x, held.y - pv.y, pl.angle);
  const gx = pl.P.x + vx, gy = pl.P.y + vy;
  const wrist = num(pose && pose.rot && pose.rot.weapon);
  let angle = normAngle(clean(wrapDeg(gripRestDir(rig) + pl.angle + wrist)));
  const snap = opts.snap === true ? 12 : num(opts.snap);
  if (snap > 0) {
    const aim = num(opts.aim), t = wrapDeg(angle - aim), k = Math.round(t / 45) * 45;
    if (Math.abs(t - k) <= snap) angle = normAngle(aim + k);
  }
  // (moved, mirrored on this frame; its size for the whole figure. Without them the hand is exactly as before)
  const at = pose && pose.weaponAt, flip = Boolean(pose && pose.weaponFlip);
  return {
    dx: round2(gx + num(at && at.x) - (rest.ax + 0.5)), dy: round2(gy + num(at && at.y) - (rest.by + 1)),
    angle: flip ? normAngle(-angle) : angle, flip, behind: Boolean(pose && pose.weaponBehind), ...scaleField(rig.weaponScale)
  };
}

/**
 * Bake an animation { id, fps, loop, frames: Pose[] } on one shared canvas.
 * → { id, fps, loop, frames: [{ back, front, all }], hands: [hand | null], canvas }
 * canvas also works as a character.js canvas: stripFromFrames(frames.map(f => f.all), canvas),
 * handToFrame(hand, canvas). opts: { canvas, margin, snap, aim } (snap / aim as in renderPose).
 */
export function bakeAnimation(rig, anim, opts = {}) {
  const poses = (anim && anim.frames) || [];
  const canvas = opts.canvas || canvasForAnimation(rig, poses, opts.margin ?? 1);
  const frames = [], hands = [];
  for (const p of poses) {
    const r = renderPose(rig, p, { canvas, snap: opts.snap, aim: opts.aim });
    frames.push({ back: r.back, front: r.front, all: r.all });
    hands.push(r.hand);
  }
  return { id: anim && anim.id, fps: anim && anim.fps, loop: Boolean(anim && anim.loop), frames, hands, canvas };
}

/** The pose moved up / down (whole pixels) so its lowest drawn pixel stands on the rig's feet line. */
export function groundPose(rig, pose = {}) {
  const b = boxOf(placements(rig, pose).list);
  if (!b) return { ...pose };
  return { ...pose, y: num(pose.y) + (restInfo(rig).by - (b.y1 - 1)) };
}

// ─── animation templates ───────────────────────────────────────────────────────

/** direction (degrees) a limb points at rest: from its joint toward the next joint / the grip / its far end */
export function restDirection(rig, id) {
  const { byId, has } = chain(rig);
  const p = byId.get(id);
  if (!p) return 90;
  const pv = pivotOf(p);
  let vx = 0, vy = 0;
  const next = NEXT_IN_CHAIN[id] && byId.get(NEXT_IN_CHAIN[id]);
  if (next && has(next.id)) { const at = atOf(next); vx = at.x - pv.x; vy = at.y - pv.y; }
  else if (rig.grip && rig.grip.part === id) { vx = num(rig.grip.x) - pv.x; vy = num(rig.grip.y) - pv.y; }
  else {
    // the far end of the part's pixels
    let best = -1;
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
      if (p.rgba[(y * p.w + x) * 4 + 3] < 128) continue;
      const dx = x + 0.5 - pv.x, dy = y + 0.5 - pv.y, d = dx * dx + dy * dy;
      if (d > best) { best = d; vx = dx; vy = dy; }
    }
  }
  return Math.hypot(vx, vy) < 1e-6 ? 90 : Math.atan2(vy, vx) / DEG;
}

/**
 * A pose from world terms. world: { id: degrees turned from standing, in world terms } (a part not listed keeps
 * its parent's turn); dir: { id: direction the limb should point } (0 = forward / right, 90 = down, −90 = up);
 * weapon: direction the weapon should point (sets rot.weapon); weaponBehind: the weapon goes under the whole body;
 * ground: stand the lowest pixel on the feet line.
 */
export function poseFromWorld(rig, { x = 0, y = 0, world = {}, dir = {}, weapon = null, weaponBehind = false, shift = null, bend = null, ground = false } = {}) {
  const { order, byId, has } = chain(rig);
  const W = new Map();
  const worldOf = id => {
    if (W.has(id)) return W.get(id);
    const p = byId.get(id);
    let v;
    if (dir[id] != null && p) v = num(dir[id]) - restDirection(rig, id);
    else if (world[id] != null) v = num(world[id]);
    else v = p && p.parent ? worldOf(p.parent) : 0;
    W.set(id, v);
    return v;
  };
  const rot = {};
  for (const p of order) {
    const r = normAngle(worldOf(p.id) - (p.parent ? worldOf(p.parent) : 0));
    if (r) rot[p.id] = r;
  }
  if (weapon != null && rig.grip && has(rig.grip.part)) {
    // from the turns as stored (rounded), so the hand ends up pointing exactly along `weapon`
    let held = 0;
    for (let id = rig.grip.part; id; id = byId.get(id).parent) held += num(rot[id]);
    const r = clean(wrapDeg(num(weapon) - gripRestDir(rig) - held));
    if (r) rot.weapon = r;
  }
  let pose = { x, y, rot };
  if (weaponBehind) pose.weaponBehind = true;
  if (shift) pose.shift = shift;
  if (bend) pose.bend = bend;
  if (ground) pose = groundPose(rig, pose);
  return pose;
}

/** size factor of the templates: rig.height / 54 */
const sizeOf = rig => Math.max(0.25, (num(rig.height) || restInfo(rig).height || 54) / 54);

/**
 * The weapon direction nearest to `dir` that turns the weapon picture (aim = where it points in its own picture)
 * by a multiple of 90° — pixels stay exact — when one is within `tolerance` degrees, else by a multiple of 45°.
 */
export function cleanWeaponDir(dir, aim = -45, tolerance = 25) {
  const t = wrapDeg(num(dir) - num(aim)), k90 = Math.round(t / 90) * 90;
  return normAngle(num(aim) + (Math.abs(t - k90) <= tolerance ? k90 : Math.round(t / 45) * 45));
}

/**
 * What the templates know about the held weapon. opts.weapon: a weapon picture { rgba, w, h, grip, aim? } (its
 * exact shape keeps it off the floor) or { aim, reach } (reach = grip → far end, pixels). Default: the usual
 * diagonal icon (aim −45) about 0.6 × the standing height long.
 */
function weaponInfo(rig, opts = {}) {
  const wp = (opts && opts.weapon) || {};
  let aim = wp.aim != null && Number.isFinite(+wp.aim) ? +wp.aim : null, pts = null;
  if (wp.rgba && wp.w > 0 && wp.h > 0) {
    const g = wp.grip || defaultGrip(wp.w, wp.h);
    if (aim == null) aim = weaponAim(wp.rgba, wp.w, wp.h, g);
    pts = [];
    for (let y = 0; y < wp.h; y++) for (let x = 0; x < wp.w; x++) if (wp.rgba[(y * wp.w + x) * 4 + 3] >= 128) {
      pts.push(x - g.x, y - g.y, x + 1 - g.x, y - g.y, x - g.x, y + 1 - g.y, x + 1 - g.x, y + 1 - g.y);
    }
  }
  if (aim == null) aim = -45;
  const reach = Number.isFinite(+wp.reach) && +wp.reach > 0 ? +wp.reach : 0.6 * (num(rig.height) || restInfo(rig).height || 54);
  /** how far below the hand the weapon's lowest point is when it points along `dir` */
  const drop = dir => {
    if (!pts) return Math.max(0, reach * cosSin(dir)[1]);
    const [c, s] = cosSin(dir - aim);
    let m = -Infinity;
    for (let i = 0; i < pts.length; i += 2) m = Math.max(m, s * pts[i] + c * pts[i + 1]);
    return m;
  };
  return { aim, drop, pts };
}

/** a limb direction turned `by` degrees toward pointing up (forward limbs rise forward, backward ones backward) */
const liftDir = (d, by) => (Math.cos(d * DEG) >= 0 ? d - by : d + by);

/**
 * A frame holding the weapon: its direction cleaned (cleanWeaponDir), and kept above the feet line — first the
 * near arm is lifted 5° at a time (up to 60°), then the weapon turns 45° toward level. build(lift, dir) → pose.
 */
function holdWeapon(rig, W, wantDir, build) {
  let dir = cleanWeaponDir(wantDir, W.aim), lift = 0, pose = build(lift, dir);
  for (let i = 0; i < 60; i++) {
    const h = handFor(rig, pose);
    if (!h || h.dy + W.drop(h.angle) <= -0.5) break;
    if (lift < 60) lift += 5;
    else {
      const [c, sn] = cosSin(dir);
      if (sn <= 0) break;
      dir = normAngle(c >= 0 ? dir - 45 : dir + 45);
      lift = 0;
    }
    pose = build(lift, dir);
  }
  return pose;
}

// ── rigs cut from the standing picture (slice.js): the figure stands as drawn (legs apart, big head, short limbs). Small
// turns roughen small pictures, so these templates move by whole pixels where they can (body, shoulders, elbows, head,
// each a beat after the other) and turn only what has to turn; every foot is put on a place, the leg follows.

/** a rig cut from the standing picture: rig.slice is set, or its thighs go up under the body (slice.js) instead of lying over it */
export const isCut = rig => {
  if (rig.slice) return true;
  const { byId } = chain(rig), t = byId.get("torso"), l = byId.get("leg_front_upper") || byId.get("leg_back_upper");
  return Boolean((t && l && zOf(l) < zOf(t)) || byId.has("skirt") || byId.has("held"));
};
/** … of a figure in a robe, gown or coat down to the shoes: cloth to the ground, no thighs; the lower legs are just the shoes */
export const isRobe = rig => {
  const { has } = chain(rig);
  if (!has("skirt") || !has("torso") || has("leg_front_upper") || has("leg_back_upper")) return false;
  const rest = restInfo(rig), s = placements(rig, {}).map.get("skirt");
  return Boolean(s.spr.w) && s.y + s.spr.h - 1 >= rest.by - 0.15 * rest.height;
};

/** where the ankle is seen from the knee (at rest): the middle of the shin, half way down to the sole */
function ankleOf(p) {
  const pv = pivotOf(p), a = pv.y + (p.h - pv.y) * 0.4, b = pv.y + (p.h - pv.y) * 0.7;
  let s = 0, n = 0;
  for (let y = Math.max(0, Math.floor(a)); y < Math.min(p.h, b); y++) for (let x = 0; x < p.w; x++) if (p.rgba[(y * p.w + x) * 4 + 3] >= 128) { s += x + 0.5; n++; }
  return { x: n ? s / n - pv.x : 0, y: (p.h - pv.y) * 0.8 };
}

/** the sole of a turned lower leg, in pixels from the pixel its knee is in: lowest row, and where that row (± 1) starts and ends */
function soleOf(p, angle) {
  const s = rotateSprite(p.rgba, p.w, p.h, angle, pivotOf(p));
  let heel = Infinity, toe = -Infinity;
  for (let y = Math.max(0, s.h - 2); y < s.h; y++) for (let x = 0; x < s.w; x++) if (s.rgba[(y * s.w + x) * 4 + 3] >= 128) { heel = Math.min(heel, x); toe = Math.max(toe, x); }
  return s.w ? { heel: s.ox + heel, toe: s.ox + toe, low: s.oy + s.h - 1 } : { heel: 0, toe: 0, low: 0 };
}

/**
 * Put a foot on a place; the leg follows. side: "front" | "back"; dx: whole pixels from where the foot stands at rest;
 * up: pixels above the feet line; shin: turn of the lower leg (0 = the foot is flat). A standing foot never slides: turned
 * back (+) it rests on the toe, turned forward (−) on the heel, at the place where toe / heel are when it is flat.
 * hip: the thigh comes from that many pixels in front of its joint (the hips turn with a step). What thigh and shin are too long or too short for, the thigh is moved at the hip: the belt and the skirt cover it.
 */
const putFoot = (rig, pose, side, at) => putLeg(rig, pose, { upper: `leg_${side}_upper`, lower: `leg_${side}_lower` }, at);
/** … the same for any leg of two parts hanging on `body` */
function putLeg(rig, pose, { upper: u, lower: l, body: trunk = "torso" }, { dx = 0, up = 0, shin = 0, hip = 0 } = {}) {
  const { byId, has } = chain(rig);
  if (!has(l)) return pose;
  const whole = byId.get(l).parent === u && byId.get(u).parent === trunk, up0 = byId.get(u), lo = byId.get(l), rest = placements(rig, {}).map, by = restInfo(rig).by, K0 = rest.get(l).P;
  const flat = soleOf(lo, 0), s = soleOf(lo, shin), low = Math.floor(K0.y) + flat.low;   // low: the row this foot stands on as drawn
  // the knee: where the sole touches the ground (a lifted foot: where the ankle goes)
  let kx = K0.x + Math.round(dx);
  if (!up) kx += shin > 0 ? flat.toe - s.toe : shin < 0 ? flat.heel - s.heel : 0;
  else { const a = ankleOf(lo), [ax] = turn(a.x, a.y, shin); kx = Math.round(kx + a.x - ax - 0.5) + 0.5 + (K0.x - Math.floor(K0.x) - 0.5); }
  // (a far foot drawn a little higher, further away, stays on its own line)
  const ky = K0.y + (by - low > 0.05 * (num(rig.height) || 54) ? by - low : 0) + flat.low - s.low - Math.round(up);
  if (!whole) return putPart(rig, pose, l, { x: kx, y: ky, angle: shin });   // no thigh: the foot is just put there
  // the thigh: from the hip toward the knee
  const body = placements(rig, pose).map.get(trunk), tpv = pivotOf(byId.get(trunk)), at = atOf(up0), lat = atOf(lo), upv = pivotOf(up0);
  const [hx, hy] = turn(at.x - tpv.x, at.y - tpv.y, body.angle), bx = lat.x - upv.x, bz = lat.y - upv.y, len = Math.hypot(bx, bz);
  const vx = kx - body.P.x - hx, vy = ky - body.P.y - hy;
  const toward = Math.hypot(vx - hip, vy) > 0.4 * len ? Math.atan2(vy, vx - hip) / DEG : 60;
  const w = Math.round(toward - Math.atan2(bz, bx) / DEG), [tx, ty] = turn(bx, bz, w);
  const back = (x, y, a) => { const [X, Y] = turn(x, y, -a); return { x: clean(X), y: clean(Y) }; };
  const r3 = p => ({ x: Math.round(p.x * 1000) / 1000, y: Math.round(p.y * 1000) / 1000 });
  const set = (p, id, v) => { const { [id]: _, ...o } = p.shift || {}, n = v && (v.x || v.y) ? { ...o, [id]: v } : o; const { shift: __, ...q } = p; return Object.keys(n).length ? { ...q, shift: n } : q; };
  let out = { ...pose, rot: { ...pose.rot, [u]: normAngle(w - body.angle), [l]: normAngle(shin - w) } };
  out = set(out, u, r3(back(Math.round(vx - tx), Math.round(vy - ty), body.angle)));
  // pixels are whole: what rounding left over between thigh and shin
  const have = placements(rig, set(out, l, null)).map, k = have.get(l).P, ex = roundPx(kx - k.x), ey = roundPx(ky - k.y);
  return set(out, l, ex || ey ? r3(back(ex, ey, have.get(u).angle)) : null);
}

/** Put a part somewhere, whatever it hangs on: its joint at the world point (x, y), turned by `angle` in world terms. */
function putPart(rig, pose, id, { x, y, angle }) {
  const { byId, has } = chain(rig);
  if (!has(id)) return pose;
  const p = byId.get(id), par = p.parent ? placements(rig, pose).map.get(p.parent) : null;
  const { [id]: _, ...rot } = pose.rot || {}, { [id]: __, ...sh } = pose.shift || {}, r = normAngle(angle - (par ? par.angle : 0));
  let sx, sy;
  if (par) { const ppv = pivotOf(par.part), at = atOf(p), [vx, vy] = turn(x - par.P.x, y - par.P.y, -par.angle); sx = vx - (at.x - ppv.x); sy = vy - (at.y - ppv.y); }
  else { const at = rootAt(p); sx = x - at.x - num(pose.x); sy = y - at.y - num(pose.y); }
  sx = Math.round(sx * 1000) / 1000; sy = Math.round(sy * 1000) / 1000;
  const { shift: ___, ...out } = pose;
  out.rot = r ? { ...rot, [id]: r } : rot;
  if (sx || sy) sh[id] = { x: sx, y: sy };
  if (Object.keys(sh).length) out.shift = sh;
  return out;
}

// ── legs with a knee and an ankle (people with feet: leg_*_upper > leg_*_lower > foot_*) ──
// Bones are measured from straight down, + = forward: a thigh at 30 has the knee in front. knee = thigh - shin: 0 = straight, + = bent the way a
// knee bends. Knees are never given, they come from where hip and ankle are (two bones, one solution: the knee in front).

const SIDES = ["back", "front"], downFrom = (a, b) => Math.atan2(b.x - a.x, b.y - a.y) / DEG;

/** the legs as the figure stands: joints, lengths, the foot round its ankle. null = not both legs have all three parts */
/** level: both feet come down on the same line. Standing, the far one is often drawn a little higher; going that would be floating and limping */
function levelFeet(rig, W) {
  const m = placements(rig.drawn || rig, {}).map, by = restInfo(rig).by;
  for (const s of SIDES) { const q = m.get(`foot_${s}`), up = q ? by - (q.y + q.spr.h - 1) : 0; W[s].line = up > 0 && up <= 0.12 * (num(rig.height) || 54) ? up : 0; W[s].stand += W[s].line; }
  return W;
}
function walkerOf(rig, level = false) {
  const { byId, has } = chain(rig);
  if (!SIDES.every(s => has(`leg_${s}_upper`) && has(`leg_${s}_lower`) && has(`foot_${s}`) && byId.get(`leg_${s}_upper`).parent === "torso" && byId.get(`leg_${s}_lower`).parent === `leg_${s}_upper` && byId.get(`foot_${s}`).parent === `leg_${s}_lower`)) return null;
  const fk = forwardKinematics(rig, {}), out = {};
  for (const s of SIDES) {
    const hip = fk[`leg_${s}_upper`], knee = fk[`leg_${s}_lower`], ankle = fk[`foot_${s}`], foot = byId.get(`foot_${s}`), flat = soleOf(foot, 0), was = rig.drawn?.parts.find(p => p.id === foot.id);
    out[s] = { stand: was ? soleOf(was, 0).low : flat.low, side: s, hip, knee, ankle, foot, flat, thigh: Math.max(0.5, Math.hypot(knee.x - hip.x, knee.y - hip.y)), shin: Math.max(0.5, Math.hypot(ankle.x - knee.x, ankle.y - knee.y)), up: downFrom(hip, knee), low: downFrom(knee, ankle), long: Math.max(1, flat.toe - flat.heel + 1) };
    out[s].reach = out[s].thigh + out[s].shin;
  }
  out.L = (out.front.reach + out.back.reach) / 2;                             // hip to ankle, stretched
  out.mid = (out.front.hip.x + out.back.hip.x) / 2;
  return level ? levelFeet(rig, out) : out;
}

/** thigh, shin and knee (degrees) of both legs in a pose, null without feet. For tests and for looking at: → { front: { thigh, shin, knee }, back } */
export function legAngles(rig, pose = {}) {
  if (!walkerOf(rig)) return null;
  const fk = forwardKinematics(rig, pose);
  return Object.fromEntries(SIDES.map(s => { const thigh = downFrom(fk[`leg_${s}_upper`], fk[`leg_${s}_lower`]), shin = downFrom(fk[`leg_${s}_lower`], fk[`foot_${s}`]); return [s, { thigh, shin, knee: wrapDeg(thigh - shin), pitch: -wrapDeg(fk[`foot_${s}`].angle) }]; }));
}

/**
 * Where the ankle is for a foot: dx = whole pixels from where it stands as drawn, up = pixels its lowest point is over its line, pitch = degrees,
 * + = toe up. On the ground it rolls: toe up over the heel, heel up over the toe, and neither slides.
 */
function ankleFor(v, { dx = 0, up = 0, pitch = 0 }) {
  const s = pitch ? soleOf(v.foot, -pitch) : v.flat;
  return { x: v.ankle.x + Math.round(dx) + (pitch > 0 ? v.flat.heel - s.heel : pitch < 0 ? v.flat.toe - s.toe : 0), y: v.ankle.y + (v.stand ?? v.flat.low) - s.low - Math.round(up) };
}

/**
 * A leg between a hip and an ankle. The knee is as bent as the way between them says, at least `least` and at most `most` degrees: what that
 * leaves over the hip gives way: towards the foot at most `slack` pixels (the thigh would come out of the belt), away from it more (it goes up under the belt). → { hip, thigh, shin, knee, off: pixels the hip gave way, short: pixels that still lack }
 */
function bendLeg(v, hip, ankle, { least = 0, most = 150, slack = 0 } = {}) {
  const far = k => Math.sqrt(v.thigh ** 2 + v.shin ** 2 + 2 * v.thigh * v.shin * Math.cos(k * DEG)), dx = ankle.x - hip.x, dy = ankle.y - hip.y, is = Math.max(1e-6, Math.hypot(dx, dy)), max = far(Math.max(0, least)), min = far(most);
  const want = is > max ? max : is < min ? min : is, off = Math.max(slack && -Math.max(slack, 0.3 * v.reach), Math.min(slack, is - want)), h = { x: hip.x + dx / is * off, y: hip.y + dy / is * off }, l = Math.min(is - off, far(0)), way = Math.atan2(ankle.x - h.x, ankle.y - h.y);
  const b = Math.acos(Math.max(-1, Math.min(1, (v.thigh ** 2 + l * l - v.shin ** 2) / (2 * v.thigh * Math.max(1e-6, l))))), th = way + b, kx = h.x + v.thigh * Math.sin(th), ky = h.y + v.thigh * Math.cos(th), ax = h.x + l * Math.sin(way), ay = h.y + l * Math.cos(way), sh = Math.atan2(ax - kx, ay - ky);
  return { hip: h, thigh: th / DEG, shin: sh / DEG, knee: wrapDeg((th - sh) / DEG), off: Math.abs(off), short: Math.max(0, is - off - far(0)) };
}

/** puts a leg into a pose: hip (world), directions of thigh and shin, pitch of the foot */
function setLeg(rig, pose, v, { hip, thigh, shin, pitch = 0 }) {
  const s = v.side, { byId } = chain(rig), T = forwardKinematics(rig, { x: pose.x, y: pose.y, rot: { torso: num(pose.rot?.torso) } }).torso, u = byId.get(`leg_${s}_upper`), tpv = pivotOf(byId.get("torso")), at = atOf(u);
  const a = v.up - thigh, b = v.low - shin, [x, y] = turn(hip.x - T.x, hip.y - T.y, -T.angle), r3 = n => Math.round(n * 1000) / 1000, sx = r3(x - (at.x - tpv.x)), sy = r3(y - (at.y - tpv.y));
  const { [u.id]: _, [`leg_${s}_lower`]: __, [`foot_${s}`]: ___, ...sh } = pose.shift || {}, { shift: ____, ...out } = pose;
  // (from the turns as stored, so the foot has exactly the pitch its place was worked out for)
  const ru = normAngle(a - T.angle), rl = normAngle(b - a);
  out.rot = { ...pose.rot, [u.id]: ru, [`leg_${s}_lower`]: rl, [`foot_${s}`]: normAngle(-pitch - T.angle - ru - rl) };
  if (Math.abs(sx) > 0.001 || Math.abs(sy) > 0.001) sh[u.id] = { x: sx, y: sy };
  if (Object.keys(sh).length) out.shift = sh;
  return out;
}

/** the hip of a leg under a body that is turned and moved (the belt goes with the body, the hips stay level) */
function hipUnder(rig, pose, v) { const fk = forwardKinematics(rig, { x: pose.x, y: pose.y, rot: { torso: num(pose.rot?.torso) } }); return { x: fk[`leg_${v.side}_upper`].x, y: fk[`leg_${v.side}_upper`].y }; }

/**
 * Both legs for a body at (x, y) from where the pose has it. feet: { front, back: { dx, up, pitch, or: other pitches that are as good, on: or so many pixels further on, want: the bend the
 * knee should have, most: the bend it may have, least, upright: the shin stands upright } }, hips (side) → { x, y }: how far a hip is moved from its place, slack: how far it gives way.
 * → legsAt(x, y) → { cost, legs: { front, back } }: the dearer, the more a leg lacks, a knee is bent too far, a hip has to give way
 */
function legsUnder(rig, pose, feet, { slack = 0, hips = () => ({ x: 0, y: 0 }), level = false } = {}) {
  const W = walkerOf(rig, level), per = 1 / Math.max(1, 0.02 * W.L), sides = SIDES.map(s => { const f = feet[s], h = hipUnder(rig, pose, W[s]), by = hips(s); return { s, f, hx: h.x + by.x, hy: h.y + by.y, ways: [f.pitch || 0, ...(f.or || [])].map(Math.round).flatMap((pitch, i) => [0, ...(f.on || [])].map((on, j) => ({ pitch, i: i + 8 * j, at: ankleFor(W[s], { ...f, dx: (f.dx || 0) + on, pitch }) }))) }; });
  return (x, y) => {
    let cost = 0;
    const legs = {};
    for (const { s, f, hx, hy, ways } of sides) {
      let best = null;
      for (const { pitch, i, at } of ways) {
        const most = f.most ?? 150, q = bendLeg(W[s], { x: hx + x, y: hy + y }, at, { least: f.least || 0, most, slack }), c = 40 * q.short * per + 1.2 * q.off * per + 2 * Math.max(0, q.knee - most) + (f.want === undefined ? 0 : 0.12 * Math.abs(q.knee - f.want)) + (f.upright ? 0.3 * Math.max(0, Math.abs(q.shin) - 8) : 0) + 0.5 * i;
        if (!best || c < best.c - 1e-9) best = { c, leg: { ...q, pitch } };
      }
      cost += best.c; legs[s] = best.leg;
    }
    return { cost, legs };
  };
}
const setLegs = (rig, pose, legs) => { const W = walkerOf(rig); return SIDES.reduce((q, s) => setLeg(rig, q, W[s], legs[s]), pose); };

/** both feet where they belong, the body as near as possible to where the pose has it: it gives way by whole pixels, at most ± free.x / free.y */
function standOn(rig, pose, feet, { free = { x: 0, y: 0 }, still = 1, ...more } = {}) {
  const at = legsUnder(rig, pose, feet, more), per = 1 / Math.max(1, 0.02 * walkerOf(rig).L), fx = Math.round(free.x), fy = Math.round(free.y);
  let best = null;
  for (let x = -fx; x <= fx; x++) for (let y = -fy; y <= fy; y++) { const q = at(x, y), cost = q.cost + still * (0.3 * Math.abs(x) + 0.5 * Math.abs(y)) * per; if (!best || cost < best.cost - 1e-9) best = { cost, x, y, legs: q.legs }; }
  return setLegs(rig, { ...pose, x: num(pose.x) + best.x, y: num(pose.y) + best.y }, best.legs);
}

/** whole pixels for a figure of this size (written for one 64 high) */
const pxOf = rig => { const k = (num(rig.height) || restInfo(rig).height || 54) / 64; return v => (v ? Math.sign(v) * Math.max(Math.abs(v) < 0.5 ? 0 : 1, Math.round(Math.abs(v) * k)) : 0); };
/** { part: { x, y } } without the zeros, or null */
const shifts = o => { const q = Object.entries(o).filter(([, v]) => v && (v.x || v.y)).map(([k, v]) => [k, { x: v.x || 0, y: v.y || 0 }]); return q.length ? Object.fromEntries(q) : null; };

/** cloth that would go into the ground is turned aside (5° at a time, whichever way is shorter) */
function offGround(rig, pose, ids = ["cape", "skirt"]) {
  const by = restInfo(rig).by;
  for (const id of ids) {
    const low = q => { const m = placements(rig, q).map.get(id); return m && m.spr.w ? m.y + m.spr.h - 1 : -Infinity; };
    const turned = t => ({ ...pose, rot: { ...pose.rot, [id]: normAngle(num(pose.rot && pose.rot[id]) + t) } });
    for (let t = 0; t <= 120; t += 5) {
      const q = [turned(t), turned(-t)].find(v => low(v) <= by);
      if (q) { if (t) pose = q; break; }
    }
  }
  return pose;
}

/** whatever else is still below the ground lifts the whole figure (a pose that isn't stays exactly as it is) */
const notUnder = (rig, pose) => { const up = groundPose(rig, pose); return up.y < num(pose.y) ? up : pose; };

/** the near arm carrying a weapon: elbow bent, the fist in front of the belly, so the blade doesn't cover the face */
const GUARD = { fu: 88, fl: 38 };
/**
 * … on the way and standing: the arm hangs, the blade points down behind, clear of the face and the legs. One that would
 * touch the ground like that (spear, great sword) is held up in front as in GUARD.
 */
const LOW = { fu: 100, fl: 80, wp: 135 };
function holdOf(rig, W) {
  const h = isRobe(rig) ? null : handFor(rig, poseFromWorld(rig, { dir: { arm_front_upper: LOW.fu, arm_front_lower: LOW.fl } }));
  return h && -h.dy - W.drop(cleanWeaponDir(LOW.wp, W.aim)) >= 0.06 * legsOf(rig).L ? LOW : { ...GUARD, wp: -45 };
}
const carry = (lift, by = 0) => ({ arm_front_upper: liftDir(GUARD.fu + by, lift), arm_front_lower: liftDir(GUARD.fl, lift) });

/**
 * What the legs measure: L = from the hips to the ground. Steps, lifts and knees go by it, not by the height: a big head on short
 * legs takes small steps. at(v): v of the leg length in whole pixels, at least `least`.
 */
function legsOf(rig) {
  const rest = placements(rig, {}).map, H = num(rig.height) || restInfo(rig).height || 54, hips = ["front", "back"].map(s => rest.get(`leg_${s}_upper`)).filter(Boolean).map(m => restInfo(rig).by + 1 - m.P.y);
  const L = Math.max(0.12 * H, Math.min(0.62 * H, hips.length ? hips.reduce((a, b) => a + b, 0) / hips.length : 0.36 * H));
  return { L, H, at: (v, least = 0) => Math.sign(v) * Math.max(least, Math.round(Math.abs(v) * L)) };
}

/**
 * Walking, 8 frames: contact, down, passing, up, then the same on the other leg. One leg over the cycle: heel strike, flat and down,
 * under the body, behind it, up on the toe, then it peels off, passes low beside the standing leg and reaches out.
 * x: the foot, in d = what the ground moves per frame (a standing foot goes back by exactly d every frame); up: of the leg length.
 */
const STEP = [
  { x: 2, shin: -20 }, { x: 1 }, { x: 0 }, { x: -1 }, { x: -2, shin: 18 },
  { x: -1.3, shin: 24, up: 0.05 }, { x: 0.35, shin: 16, up: 0.14 }, { x: 1.8, shin: -12, up: 0.08 }
];

/**
 * The same with an ankle: the path of one foot over the cycle. x: in steps (4 d; 0 = under the body), up: of the leg, pitch: + = toe up; want / most:
 * how far the knee is and may be bent while it carries him. Heel first, flat and giving a little, straight under the body and behind it, up on the
 * toes; then it swings, the knee leads, the foot hangs, the toe comes up again.
 */
const GAIT = [
  { x: 0.5, pitch: 18, or: [10, 24, 30], want: 6, most: 24 }, { x: 0.25, want: 18, most: 30 }, { x: 0, want: 12, most: 30 }, { x: -0.25, want: 8, most: 26 }, { x: -0.5, pitch: -30, or: [-20, -38, -46], want: 20, most: 40 },
  { x: -0.46, up: 0.1, pitch: -46, most: 90 }, { x: 0, up: 0.2, pitch: -20, most: 90 }, { x: 0.42, up: 0.13, pitch: 10, most: 70 }
];
const LEG = /^(leg|foot)_/, withLegs = (pose, q) => { const only = o => Object.fromEntries(Object.entries(o || {}).filter(([k]) => LEG.test(k))), not = o => Object.fromEntries(Object.entries(o || {}).filter(([k]) => !LEG.test(k))), sh = { ...not(pose.shift), ...only(q.shift) }, { shift: _, ...out } = pose; return { ...out, rot: { ...not(pose.rot), ...only(q.rot) }, ...(Object.keys(sh).length ? { shift: sh } : {}) }; };

function walkPlan(rig, W) {
  const L = W.L, d = Math.max(2, Math.round(0.3 * L)), all = L + (W.front.flat.low + W.back.flat.low) / 2;
  const footOf = (s, k) => {
    const g = GAIT[k % 8], v = W[s], most = Math.asin(Math.min(1, 0.3 * all / v.long)) / DEG, steep = p => Math.max(-most, p || 0);   // (a long foot doesn't stand up as steeply)
    // (two tracks almost in one: he is seen from the side now, however he stood)
    return { ...g, dx: Math.round(W.mid + (v.hip.x - W.mid) * 0.08 - v.ankle.x) + Math.round(4 * g.x * d), up: g.up ? Math.max(g.up > 0.1 ? 2 : 1, Math.round(g.up * all)) : 0, pitch: steep(g.pitch), or: (g.or || []).map(steep), on: g.up ? [0.1, 0.2, 0.3].map(v => Math.max(1, Math.round(v * L))) : [] };
  };
  // (one leg is often drawn a little longer than the other: its hip is a little higher, or the shorter one couldn't take the same step)
  const spare = s => W[s].reach - (W[s].ankle.y + W[s].line - W[s].hip.y), even = s => { const v = (spare("front") + spare("back")) / 2 - spare(s), m = Math.max(1, 0.06 * L); return Math.max(-m, Math.min(m, v)); };
  const stand = { x: 0, y: 0, rot: {} }, at = Array.from({ length: 8 }, (_, i) => legsUnder(rig, stand, { front: footOf("front", i), back: footOf("back", i + 4) }, {
    level: true, slack: Math.max(1, 0.05 * L), hips: s => ({ x: (W.mid - W[s].hip.x) * 0.65 + (s === "front" ? 1 : -1) * 0.05 * L * Math.cos(Math.PI * i / 4), y: even(s) })
  }));
  // the body is as high as the legs say, the same on both sides: what is best for the two frames of each phase, and never a jump between phases. It sinks
  // when the foot comes down flat and rises over the standing leg: about this much (BOB), at least by two pixels, or he glides
  const amp = Math.max(1, 0.03 * L), BOB = [0, 1, -0.3, -1].map(v => v * amp), one = Math.max(1, 0.02 * L);
  const most = Math.max(2, Math.round(0.12 * L)), ys = Array.from({ length: 2 * most + 1 }, (_, i) => i - most), cost = [0, 1, 2, 3].map(i => ys.map(y => at[i](0, y).cost + at[i + 4](0, y).cost)), jump = Math.max(1, Math.round(0.05 * L));
  let best = null;
  ys.forEach((a, i) => ys.forEach((b, j) => { if (Math.abs(a - b) > jump || (best && cost[0][i] + cost[1][j] >= best.c)) return; ys.forEach((c, k) => { if (Math.abs(b - c) > jump) return; ys.forEach((e, l) => { if (Math.abs(c - e) > jump || Math.abs(e - a) > jump || Math.max(a, b, c, e) - Math.min(a, b, c, e) < 2 || Math.max(a, b, c, e) - Math.min(a, b, c, e) > Math.max(2, 0.07 * L)) return; const v = cost[0][i] + cost[1][j] + cost[2][k] + cost[3][l] + (0.1 * Math.abs(a + b + c + e) + 1.2 * (Math.abs(b - a - BOB[1]) + Math.abs(c - a - BOB[2]) + Math.abs(e - a - BOB[3]))) / one; if (!best || v < best.c - 1e-9) best = { c: v, y: [a, b, c, e] }; }); }); }));
  return { d, frames: at.map((q, i) => setLegs(rig, { ...stand, y: best.y[i % 4] }, q(0, best.y[i % 4]).legs)) };
}

/**
 * The arms of a walk: each goes as far forward as back, against its leg, close to the body; the elbow is a little bent, more in front, the forearm follows half a frame
 * later. Where they point is said, not how far they turn: how they hang in the picture (a little off the body, to the back) has nothing to do with it. Each shoulder goes a
 * little with its arm, and the far one further in: he is seen from the side now.
 */
const ARMS = { swing: 23, rest: 90, bend: 8, more: 2 };
function armsGoing(rig, i, px, lift = 0) {
  const { has } = chain(rig), wide = wideOf(rig), out = {}, far = {}, shift = {};
  for (const [s, k] of [["front", i], ["back", i + 4]]) {
    const U = `arm_${s}_upper`, D = `arm_${s}_lower`, c = Math.cos(Math.PI * k / 4), late = Math.cos(Math.PI * (k - 0.6) / 4), up = ARMS.rest + ARMS.swing * c, dir = s === "back" ? far : {};
    if (has(U)) dir[U] = liftDir(up, s === "front" ? lift : 0);
    if (has(D)) dir[D] = liftDir(ARMS.rest + ARMS.swing * late - ARMS.bend + ARMS.more * late, s === "front" ? lift : 0);
    Object.assign(out, dir);
    shift[has(U) ? U : D] = { x: Math.round((s === "front" ? 0.06 - 0.08 * c : -0.14 - 0.08 * c) * wide) };
  }
  return { dir: out, far, shift };
}
function walkCut(drawn, opts) {
  const ahead = sideLook(drawn), rig = facing(drawn, ahead);   // (going, the feet point forward: the whole walk is worked out with those)
  const feet = walkerOf(rig, true), px = pxOf(rig), { at: ofLeg, H, L } = legsOf(rig), plan = feet && walkPlan(rig, feet), d = plan ? plan.d : ofLeg(0.19, 2), b = ofLeg(0.035, 1), swings = 18;   // (the body stays upright, as it was drawn: two degrees under a head that stays level look crooked, as if the head tipped back)
  const bob = [0, 1, 0, b > 1 ? -0.5 : -1];                   // contact, down, passing, up (higher, and the leg behind doesn't reach the ground)
  const wave = [1, 1, 0, -1, -1, -1, 0, 1];                   // near leg in front … far leg in front
  const at = (list, i) => list[((i % list.length) + list.length) % list.length];
  const { byId, has } = chain(rig), rest = placements(rig, {}).map, W = weaponInfo(rig, opts), armed = Boolean(opts && opts.weapon), hold = holdFor(rig, W, opts), held = heldOf(rig), frames = [];
  const legs = ["front", "back"].filter(s => has(`leg_${s}_lower`)), hips = legs.map(s => (rest.get(`leg_${s}_upper`) || rest.get(`leg_${s}_lower`)).P.x);
  const mid = hips.reduce((a, b) => a + b, 0) / Math.max(1, hips.length);
  const home = Object.fromEntries(legs.map(s => [s, mid - rest.get(`leg_${s}_lower`).P.x - ankleOf(byId.get(`leg_${s}_lower`)).x]));
  // the foot has no ankle: a shin turned back lifts the heel, the further the longer the foot is. Never more than about a fifth of the leg
  const foot = Object.fromEntries(legs.map(s => { const q = soleOf(byId.get(`leg_${s}_lower`), 0); return [s, Math.max(1, q.toe - q.heel + 1)]; }));
  const shinOf = (side, f, up) => (f.shin > 0 ? Math.min(f.shin, Math.max(8, Math.round(Math.asin(Math.max(0, Math.min(1, (0.21 * L - up) / foot[side]))) / DEG))) : f.shin || 0);
  /**
   * The leg of one frame. The thigh may hardly be moved down or sideways at the hip (its round top only just covers the cut; up under the
   * belt nobody sees it), so the turn of the shin gives way a little until thigh and shin reach. Where the foot is and how high never changes:
   * both legs take the same step, or he limps. (The same sums as in putLeg, only what the thigh needs.)
   */
  const by = restInfo(rig).by, bones = Object.fromEntries(legs.filter(s => has(`leg_${s}_upper`) && byId.get(`leg_${s}_lower`).parent === `leg_${s}_upper`).map(s => {
    const u = byId.get(`leg_${s}_upper`), lo = byId.get(`leg_${s}_lower`), upv = pivotOf(u), lat = atOf(lo), flat = soleOf(lo, 0), K0 = rest.get(lo.id).P, bx = lat.x - upv.x, bz = lat.y - upv.y, low = Math.floor(K0.y) + flat.low;
    return [s, { u, lo, flat, K0, ankle: ankleOf(lo), bx, bz, dir: Math.atan2(bz, bx), line: by - low > 0.05 * H ? by - low : 0 }];
  }));
  const offHip = (B, body, { dx, up, shin, hip }) => {
    const s = soleOf(B.lo, shin), [ax] = turn(B.ankle.x, B.ankle.y, shin), kx = B.K0.x + dx + (up ? B.ankle.x - ax : shin > 0 ? B.flat.toe - s.toe : shin < 0 ? B.flat.heel - s.heel : 0), ky = B.K0.y + B.line + B.flat.low - s.low - up;
    const tpv = pivotOf(byId.get("torso")), at0 = atOf(B.u), [hx, hy] = turn(at0.x - tpv.x, at0.y - tpv.y, body.angle), vx = kx - body.P.x - hx, vy = ky - body.P.y - hy, [tx, ty] = turn(B.bx, B.bz, Math.round((Math.atan2(vy, vx - hip) - B.dir) / DEG));
    return { x: vx - tx, y: vy - ty };
  };
  const legAt = (side, k, body) => {
    const f = at(STEP, k), B = bones[side], up0 = f.up ? ofLeg(f.up, 1) : 0, dx0 = Math.round(home[side]) + Math.round(f.x * d), hipX = B ? (mid - rest.get(B.u.id).P.x) / 2 + 0.09 * L * Math.cos(Math.PI * k / 4) : 0;
    if (!B || !body) return { dx: dx0, up: up0, shin: shinOf(side, f, up0) };
    const small = Math.max(1, Math.round(0.03 * L)), most = 0.02 * H;
    let best = null;
    for (const a of f.shin ? [0, -4, 4, -8, 8] : [0]) for (const h of [1, 0.5, 0]) {
      const leg = { dx: dx0, up: up0, shin: shinOf(side, { shin: (f.shin || 0) + (f.shin < 0 ? Math.max(a, -4) : a) }, up0), hip: h * hipX }, v = offHip(B, body, leg), off = Math.hypot(v.x, Math.max(0, v.y), 0.3 * Math.min(0, v.y));
      const cost = (4 * Math.max(0, off - most) + 0.5 * off) / small + Math.abs(a) / 8 + (1 - h) / 2;
      if (!best || cost < best.cost - 1e-9) best = { cost, leg };
    }
    return best.leg;
  };
  for (let i = 0; i < 8; i++) {
    const s = wave[i], late = at(wave, i - 1), y = plan ? plan.frames[i].y : Math.round(b * at(bob, i)), was = plan ? at(plan.frames, i - 1).y : Math.round(b * at(bob, i - 1)), turnOf = (t, a) => a * Math.cos(Math.PI * t / 4);
    const shift = plan ? shifts({ ...armsGoing(rig, i, px).shift, cape: { y: was - y }, skirt: { x: px([1, 1, 0, -1][i % 4]), y: was - y } }) : shifts({
      // the shoulders turn against the hips, the elbows follow a frame later, the cape bobs a frame later. The head follows the
      // body a little late too, but never further off it than a pixel: the collar would open
      arm_front_upper: { x: px(-s) }, arm_back_upper: { x: px(s) },
      head: { y: Math.max(-1, Math.min(1, was - y)) }, cape: { y: was - y },
      // the thigh that comes forward pushes the skirt, then it falls back (moved, not turned: a turn breaks its pattern)
      skirt: { x: px([1, 1, 0, -1][i % 4]), y: was - y }
    });
    const body = placements(rig, poseFromWorld(rig, { y })).map.get("torso"), step = plan ? [] : [["back", i + 4], ["front", i]].filter(([side]) => legs.includes(side)).map(([side, k]) => [side, legAt(side, k % 8, body)]);
    frames.push(holdWeapon(rig, W, armed ? hold.wp : -45, (lift, wp) => {
      let pose = poseFromWorld(rig, {
        y, shift,
        world: {
          ...(plan ? {} : { ...(armed ? {} : { arm_front_upper: turnOf(i, swings) - lift, arm_front_lower: turnOf(i - 1, swings) - 12 - lift }), arm_back_upper: -turnOf(i, swings - 6), arm_back_lower: -turnOf(i - 1, swings - 6) - 6 }),
          cape: [9, 7, 4, 6][i % 4]
        },
        dir: plan && !armed ? armsGoing(rig, i, px, lift).dir : { ...(plan ? armsGoing(rig, i, px).far : {}), ...(!armed ? {} : hold === LOW ? { arm_front_upper: liftDir(hold.fu + turnOf(i, 10), lift), arm_front_lower: liftDir(hold.fl + turnOf(i - 1, 10), lift) } : hold.sort ? { arm_front_upper: liftDir(hold.fu + turnOf(i, 3), lift), arm_front_lower: liftDir(hold.fl, lift) } : carry(lift, 10 * s)) }, weapon: wp, weaponBehind: Boolean(hold.behind)
      });
      if (hold.sort) pose = support(rig, pose, hold);
      if (plan) pose = withLegs(pose, plan.frames[i]);
      for (const [side, leg] of step) pose = putFoot(rig, pose, side, leg);
      return held ? carryAll(rig, pose, h => [h.stands && !(armed && h.side === "front") ? STICK[i] : null, d]) : pose;
    }));
  }
  // (clean: version 7. Where a part comes out with bare colour at the edge, the outline is closed when it is drawn: renderPose)
  return { id: "walk", fps: 10, loop: true, frames: frames.map(p => ({ ...p, ...(ahead ? { look: { ...ahead } } : {}), ...(plan ? { clean: true } : {}) })) };
}

function idleCut(rig, opts) {
  const W = weaponInfo(rig, opts), armed = Boolean(opts && opts.weapon), hold = holdFor(rig, W, opts), held = heldOf(rig), { has } = chain(rig);
  // breathing in: the chest rises, then the shoulders, then the head, last the hand with the weapon; out in the same order
  // (a big picture rises by two pixels, one at a time: the head is never more than a pixel off the collar)
  const A = Math.max(1, Math.round((num(rig.height) || restInfo(rig).height || 54) / 100)), big = A > 1, cape = [0, 0, 0, 3, 3, 3, 3, 0];
  const chest = big ? [0, 1, 2, 2, 1, 0, 0, 0] : [0, 1, 1, 1, 0, 0, 0, 0], arms = big ? [0, 1, 2, 2, 2, 1, 0, 0] : [0, 1, 1, 1, 1, 0, 0, 0];
  const head = big ? [0, 0, 1, 2, 2, 1, 0, 0] : [0, 0, 1, 1, 1, 1, 0, 0], hand = big ? [0, 0, 0, 1, 2, 2, 1, 0] : [0, 0, 0, 1, 1, 1, 0, 0], by = v => Math.round(big ? v * Math.min(A, 3) / 2 : v);
  const frames = chest.map((c, i) => holdWeapon(rig, W, armed ? hold.wp : -45, (lift, wp) => {
    const up = -by(c), legs = { y: -up }, of = (v, par) => -by(v) - par;
    let pose = poseFromWorld(rig, {
      y: up,
      shift: shifts({
        leg_front_upper: legs, leg_back_upper: legs, skirt: legs,
        ...(has("leg_front_upper") ? {} : { leg_front_lower: legs }), ...(has("leg_back_upper") ? {} : { leg_back_lower: legs }), cape: { y: of(arms[i], up) }, head: { y: of(head[i], up) },
        arm_front_upper: { y: of(arms[i], up) }, arm_back_upper: { y: of(arms[i], up) },
        arm_front_lower: { y: by(arms[i]) - by(hand[i]) }, arm_back_lower: { y: by(arms[i]) - by(hand[i]) }
      }),
      world: { cape: cape[i], ...(lift ? { arm_front_upper: -lift, arm_front_lower: -lift } : {}) },
      dir: armed ? { arm_front_upper: liftDir(hold.fu, lift), arm_front_lower: liftDir(hold.fl, lift) } : {}, weapon: wp, weaponBehind: Boolean(hold.behind)
    });
    if (hold.sort) pose = support(rig, pose, hold);
    // (leaning on a staff: hand and staff stay where they are)
    return held ? carryAll(rig, pose, h => [h.stands && !(armed && h.side === "front") ? { x: 0 } : null]) : pose;
  }));
  return { id: "idle", fps: 5, loop: true, frames };
}

/**
 * The legs of a blow (11 frames, the hit is 7 to 9), for people with feet. The lunge is worked out from the bones: the far leg in front with its shin
 * upright, the knee over the foot and bent by 34; the near one behind, nearly straight and up on its toes, which stay where they are. From that: how far the far foot
 * steps and where the hips are. u: how much of the way the body has gone, sink: … down, step: … the far foot. leans: the turn of the body, frame by frame.
 * long: a skirt down to the ground takes a small step. → poses with x, y, the turn of the body and the legs
 */
const BLOW = [
  null, { x: -0.02, y: 0.015 }, { x: -0.07, y: 0.03, far: { step: 0.1, up: 0.04, pitch: 6 } }, { x: -0.09, y: 0.04, far: { step: 0.35, up: 0.08, pitch: 12 } },
  { u: 0.3, sink: 0.5, far: { step: 0.85, up: 0.04, pitch: 14 }, near: 0.25 }, { u: 0.8, sink: 0.9, far: { step: 1 }, near: 0.6 }, { u: 1, sink: 1, far: { step: 1 }, near: 1 }, { u: 1, sink: 1, far: { step: 1 }, near: 1 }, { u: 0.94, sink: 0.95, far: { step: 1 }, near: 0.9 },
  { u: 0.4, sink: 0.5, far: { step: 0.5, up: 0.05, pitch: 4 }, near: 0.25 }, { x: 0.02, y: 0.01 }
];
function blowLegs(rig, W, leans, long, only) {
  const L = W.L, F = W.back, N = W.front, all = L + (F.flat.low + N.flat.low) / 2, knee = long ? 12 : 34, steep = v => -Math.round(Math.min(long ? 8 : 30, Math.asin(Math.min(1, 0.36 * all / v)) / DEG));
  // (a foot that points forward is longer than one seen from the front: the ankle comes up as high as it did with that one, not as steeply, or the lunge gets longer)
  const was = rig.drawn?.parts.find(p => p.id === "foot_front"), rise = (foot, a) => soleOf(foot, -a).low - soleOf(foot, 0).low;
  let heel = steep(N.long);
  if (was && was.rgba !== N.foot.rgba) { const q = soleOf(was, 0), high = rise(was, steep(Math.max(1, q.toe - q.heel + 1))); while (heel < -18 && rise(N.foot, heel) > high) heel++; }
  // (where the lunge goes is worked out with the feet as drawn, and the forward foot is fitted into it: he steps as far as he would have)
  const D = was && was.rgba !== N.foot.rgba ? { ...N, foot: was, flat: soleOf(was, 0) } : N;
  const toe = ankleFor(D, { pitch: D === N ? heel : steep(Math.max(1, D.flat.toe - D.flat.heel + 1)) }), y = F.ankle.y - F.shin - F.thigh * Math.cos(knee * DEG) - F.hip.y, behind = Math.sqrt(N.thigh ** 2 + N.shin ** 2 + 2 * N.thigh * N.shin * Math.cos(8 * DEG)), x = toe.x + Math.sqrt(Math.max(0, behind ** 2 - (toe.y - N.hip.y - y) ** 2)) - N.hip.x;
  const far0 = Math.max(0.15 * L, Math.min(1.1 * L, F.hip.x + x + F.thigh * Math.sin(knee * DEG) - F.ankle.x)), small = Math.max(1, Math.round(0.06 * L)), free = { x: Math.max(1, 0.08 * L), y: Math.max(1, 0.1 * L) }, slack = Math.max(1, 0.04 * L);
  // (the two legs are never drawn quite alike: the step that fits both best, on whole pixels)
  let step = Math.round(far0), at = { x: Math.round(x), y: Math.round(y) }, least = Infinity;
  const rear = D === N ? 38 : 22;   // (what the rear leg may be bent in the blow)
  const needed = !only || only.some(i => BLOW[i]?.u !== undefined);
  for (let s = needed ? -4 : 5; s <= 4; s++) {
    const dx = Math.round(far0) + s * small;
    if (dx < 0.12 * L || dx > 1.15 * L) continue;
    const q = legsUnder(rig, { x: 0, y: 0, rot: leans[6] ? { torso: leans[6] } : {} }, { back: { dx, want: knee, most: 38, upright: true }, front: { pitch: heel, want: 8, most: rear } }, { slack });
    for (let u = -Math.round(free.x) - 2 * small; u <= free.x + 2 * small; u++) for (let v = -Math.round(free.y); v <= free.y; v++) { const c = q(Math.round(x) + u, Math.round(y) + v).cost + (D === N || long ? 0.1 : 1) * Math.abs(s) + 0.05 * (Math.abs(u) + Math.abs(v)) / small; if (c < least - 1e-9) { least = c; step = dx; at = { x: Math.round(x) + u, y: Math.round(y) + v }; } }
  }
  return BLOW.map((k, i) => {
    const pose = { x: 0, y: 0, rot: leans[i] ? { torso: leans[i] } : {} };
    if (!k || (only && !only.includes(i))) return pose;
    const on = k.u === 1 || k.u === 0.94;
    return standOn(rig, { ...pose, x: k.u !== undefined ? Math.round(k.u * at.x) : k.x < -0.05 ? Math.min(-1, Math.round(k.x * L)) : Math.round(k.x * L), y: Math.round(k.u === undefined ? (long ? 0 : k.y * L) : k.sink * at.y) }, {
      back: { dx: Math.round((k.far?.step || 0) * step), up: k.far?.up ? Math.max(1, Math.round(k.far.up * all)) : 0, pitch: k.far?.pitch || 0, most: k.far?.up ? 80 : 38, ...(on ? { want: knee, upright: true } : {}) },
      front: { pitch: (k.near || 0) * heel, most: on ? rear : 38, ...(on ? { want: 8 } : {}) }
    }, { free: on ? { x: 0, y: 1 } : k.u === undefined ? { x: 0, y: free.y } : free, slack, still: 0.5 });
  });
}

/** how far the near shoulder is from the far one, pixels: what it can come forward when the body turns into a blow */
const wideOf = rig => { const m = placements(rig, {}).map, f = m.get("arm_front_upper"), b = m.get("arm_back_upper"), H = num(rig.height) || 54; return Math.max(0.12 * H, Math.min(0.24 * H, f && b ? b.P.x - f.P.x : 0.18 * H)); };

// ── weapons that aren't swung: shields, bows, guns (arms.js says which) ──

/** "shield" | "bow" | "gun", or null: it is held and swung like a sword */
const sortOf = opts => { const s = opts?.weapon ? weaponSort(opts.weapon) : null; return s && s.sort !== "blade" ? s : null; };
/** how it is liked best: where the two halves of the near arm point. ready: carried; used: in the blow */
const READY = { shield: { fu: 74, fl: 22 }, bow: { fu: 44, fl: 14 }, gun: { fu: 92, fl: 24 } }, USED = { shield: { fu: 14, fl: 6 }, bow: { fu: 6, fl: 2 }, gun: { fu: 30, fl: 4 } };

/** what share of the head the weapon covers when the hand is at `at` and the weapon points to `dir` */
function overFace(rig, W, at, dir, fk) {
  const p = chain(rig).byId.get("head"), h = fk.head;
  if (!p || !h || !W.pts) return 0;
  const pv = pivotOf(p), [c, s] = cosSin(dir - W.aim), seenPx = new Set();
  for (let i = 0; i < W.pts.length; i += 8) { const x = W.pts[i] + 0.5, y = W.pts[i + 1] + 0.5, X = at.x + c * x - s * y - h.x, Y = at.y + s * x + c * y - h.y, [u, v] = turn(X, Y, -h.angle), a = Math.floor(u + pv.x), b = Math.floor(v + pv.y); if (a >= 0 && b >= 0 && a < p.w && b < p.h && p.rgba[(b * p.w + a) * 4 + 3] >= 128) seenPx.add(b * p.w + a); }
  return seenPx.size / (p.w * p.h * 0.7);
}
/** the arm that holds it as near as possible to `like` without hiding the face, without touching the ground; wp: upright or level */
function armFor(rig, W, sort, like, body = {}) {
  let best = null;
  // (a bow higher than the hand can be held: slanted, or level with the string up)
  for (const slant of sort.sort === "bow" ? [0, 45, 90] : [0]) for (let du = -50; du <= 40; du += 5) for (let dl = -60; dl <= 50; dl += 5) {
    const fu = like.fu + du, fl = like.fl + dl, wp = normAngle(W.aim + sort.turn + slant);
    if (fu - fl < 0 || fu - fl > 125 || fl < -60) continue;
    const pose = poseFromWorld(rig, { ...body, dir: { arm_front_upper: fu, arm_front_lower: fl } }), h = handFor(rig, pose);
    if (!h) return null;
    const rest = restInfo(rig), at = { x: rest.ax + 0.5 + h.dx, y: rest.by + 1 + h.dy }, low = h.dy + W.drop(wp), cost = (sort.sort === "bow" ? 0 : 14 * overFace(rig, W, at, wp, forwardKinematics(rig, pose))) + (low > -2 ? 4 + low + 2 : 0) + (Math.abs(du) + Math.abs(dl)) / 45 + slant / 9;
    if (!best || cost < best.cost - 1e-9) best = { cost, fu, fl, wp };
  }
  return best && { fu: best.fu, fl: best.fl, wp: best.wp, sort: sort.sort };
}
/** … carried: a shield and a bow upright in front, a gun level; everything else as it was */
function holdFor(rig, W, opts) {
  const s = sortOf(opts), h = s && armFor(rig, W, s, READY[s.sort]);
  // (a bow is as high as he is: it goes behind him, the fist in front of it, so that face and legs stay to be seen)
  return h ? { ...h, behind: s.sort === "bow", flat: normAngle(W.aim + s.turn + (s.sort === "gun" ? 0 : 90)), ahead: s.sort === "gun" ? aheadOf(W, h.wp) : 0, H: num(rig.height) || 54 } : holdOf(rig, W);
}
/** how far the weapon goes on in front of the hand */
const aheadOf = (W, dir) => { if (!W.pts) return 0; const [c, s] = cosSin(dir - W.aim); let m = 0; for (let i = 0; i < W.pts.length; i += 2) m = Math.max(m, c * W.pts[i] - s * W.pts[i + 1]); return m; };

/** the far hand goes to a point (the elbow hangs down); it stays where it is when it isn't there or holds something */
function farHandTo(rig, pose, to) {
  const { byId, has } = chain(rig), U = "arm_back_upper", D = "arm_back_lower";
  if (!has(U) || !has(D) || byId.get(D).parent !== U || heldAll(rig).some(h => h.side === "back")) return pose;
  const fk = forwardKinematics(rig, pose), S = fk[U], lo = byId.get(D), a = Math.max(0.5, Math.hypot(fk[D].x - S.x, fk[D].y - S.y)), b = Math.max(0.5, 0.75 * (lo.h - pivotOf(lo).y)), dx = to.x - S.x, dy = to.y - S.y, l = Math.max(Math.abs(a - b) + 0.1, Math.min(a + b - 0.1, Math.hypot(dx, dy))), way = Math.atan2(dy, dx) / DEG, u = way + Math.acos(Math.max(-1, Math.min(1, (a * a + l * l - b * b) / (2 * a * l)))) / DEG, e = { x: S.x + a * Math.cos(u * DEG), y: S.y + a * Math.sin(u * DEG) }, d = Math.atan2(S.y + l * Math.sin(way * DEG) - e.y, S.x + l * Math.cos(way * DEG) - e.x) / DEG, par = fk[byId.get(U).parent]?.angle || 0, ru = u - restDirection(rig, U), rl = d - restDirection(rig, D);
  return { ...pose, rot: { ...pose.rot, [U]: normAngle(ru - par), [D]: normAngle(rl - ru) } };
}
const handPoint = (rig, pose) => { const h = handFor(rig, pose), r = restInfo(rig); return h && { x: r.ax + 0.5 + h.dx, y: r.by + 1 + h.dy }; };
/** a long gun is held with both hands */
function support(rig, pose, hold) { const at = hold.sort === "gun" && hold.ahead > 0.4 * hold.H && handPoint(rig, pose); return at ? farHandTo(rig, pose, { x: at.x + 0.3 * hold.ahead, y: at.y + 0.01 * hold.H }) : pose; }

/**
 * The attack with one of these, 11 frames, it happens in frame 7 as in every other: a shield is drawn back and pushed out with a step; a gun comes up, aims, fires, the hand
 * jumps back; a bow comes up in front, the far hand goes to the string and draws it, lets go. u: how far the arm is from carrying (0) to using (1).
 */
const OTHER = {
  shield: { u: [0, -0.15, -0.35, -0.4, 0.2, 0.75, 1, 1, 0.95, 0.4, 0.05], lean: [0, 0, -3, -4, 0, 5, 8, 8, 7, 3, 0] },
  gun: { u: [0, 0.35, 0.75, 1, 1, 1, 1, 1, 1, 0.5, 0.1], kick: [0, 0, 0, 0, 0, 0, 1, 0.6, 0.2, 0, 0] },
  bow: { u: [0, 0.4, 0.8, 1, 1, 1, 1, 1, 1, 0.5, 0.1], draw: [null, null, 0, 0.35, 0.75, 1, 1.4, 1.3, 1, null, null], kick: [0, 0, 0, 0, 0, 0, 0.5, 0.25, 0, 0, 0] }
};
function otherBlow(rig, opts, only) {
  const W = weaponInfo(rig, opts), s = sortOf(opts), K = OTHER[s.sort], hold = holdFor(rig, W, opts), use = armFor(rig, W, s, USED[s.sort]), robe = isRobe(rig), H = num(rig.height) || 54, px = pxOf(rig), F = walkerOf(rig), leans = K.lean || Array(11).fill(0), skirt = placements(rig, {}).map.get("skirt");
  if (!use) return punchCut(rig, only);
  const steps = F && blowLegs(rig, F, leans, s.sort !== "shield" || Boolean(skirt?.spr.w && skirt.y + skirt.spr.h - 1 >= restInfo(rig).by - 0.08 * H), only), { at } = legsOf(rig), wide = wideOf(rig), mixed = (a, b, u) => a + (b - a) * u;
  const frames = K.u.map((u, i) => {
    if (only && !only.includes(i)) return null;
    const kick = K.kick?.[i] || 0, draw = K.draw?.[i], fu = mixed(hold.fu, use.fu, u) + 16 * kick, fl = mixed(hold.fl, use.fl, u) - 14 * kick, lean = robe ? 0 : leans[i];
    const pose = offGround(rig, holdWeapon(rig, W, hold.wp, (lift, wp) => {
      let q = poseFromWorld(rig, {
        x: steps ? steps[i].x - (kick ? px(kick) : 0) : at(0.12 * Math.max(0, u) * (s.sort === "shield" ? 1 : 0)), y: steps ? steps[i].y : 0,
        shift: shifts({ arm_front_upper: { x: Math.round((s.sort === "shield" ? 0.55 : s.sort === "bow" ? 0.4 : 0.3) * Math.max(-0.2, u) * wide) } }), world: { torso: lean, head: 0, skirt: 0, cape: 0 }, dir: { arm_front_upper: liftDir(fu, lift), arm_front_lower: liftDir(fl, lift) }, weapon: wp, weaponBehind: Boolean(hold.behind)
      });
      const hand = handPoint(rig, q), back = forwardKinematics(rig, q).arm_back_upper;
      if (s.sort === "gun") q = support(rig, q, hold);
      // the string: from the bow hand back to the chest, a little further when it is let go
      else if (s.sort === "bow" && draw !== null && draw !== undefined && hand && back) q = farHandTo(rig, q, { x: mixed(hand.x - 0.03 * H, back.x + 0.07 * H, draw), y: mixed(hand.y, Math.min(hand.y, back.y + 0.05 * H), Math.min(1, draw)) });
      else if (s.sort === "shield" && i && i < 10) q = farHandTo(rig, q, { x: (back?.x || 0) + 0.06 * H, y: (back?.y || 0) + 0.16 * H });
      return steps ? withLegs(q, steps[i]) : q;
    }), robe ? ["cape"] : undefined);
    const held = heldAll(rig).length ? carryAll(rig, pose) : pose;
    return notUnder(rig, robe ? robeUp(rig, held) : held);
  });
  return { id: "swing", fps: 14, loop: false, frames };
}

/**
 * Falling and lying with one of these in the hand: a shield and a bow turn over with him by quarter turns, a gun stays level as the hand sinks. The near arm goes as far up as
 * it needs so that nothing is in the ground, and not further: lying, it lies on the ground or on him.
 */
function layDown(rig, opts, an) {
  const s = sortOf(opts);
  if (!s || !rig.grip || !chain(rig).has(rig.grip.part)) return an;
  const W = weaponInfo(rig, opts), hold = holdFor(rig, W, opts), id = "arm_front_upper", lo = rig.grip.part, { byId, has } = chain(rig), two = has(id) && id !== lo;
  let before = hold.wp, up = 0;
  an.frames = an.frames.map(p => {
    const body = wrapDeg(forwardKinematics(rig, p).torso?.angle || 0), down = Math.abs(body) > 60, want = s.sort === "gun" ? hold.wp : normAngle((down ? W.aim + s.turn : hold.wp) + Math.round(body / 90) * 90);
    const aimed = (q, v) => { let sum = 0; for (let k = lo; k; k = byId.get(k).parent) sum += num(q.rot?.[k]); return { ...q, rot: { ...q.rot, weapon: normAngle(v - gripRestDir(rig) - sum) }, ...(hold.behind && !down ? { weaponBehind: true } : {}) }; };
    const ways = [], floor = restInfo(rig).by, low = q => Math.max(...placements(rig, q).list.filter(m => m.id === id || m.id === lo).map(m => m.y + m.spr.h - 1), -1e9), can = Math.max(floor, low(p));
    for (const v of s.sort === "shield" ? [want] : [want, normAngle(want + 180)]) for (let t = -30; t <= 150; t += 6) for (const k of two ? [0, 0.5, 1] : [1]) {
      const q = { ...p, rot: { ...p.rot, ...(two ? { [id]: normAngle(num(p.rot?.[id]) - t * (1 - k)) } : {}), [lo]: normAngle(num(p.rot?.[lo]) - t * k) } }, d = handFor(rig, q).dy + W.drop(v);
      const cost = 3 * Math.max(0, d + 0.5) + Math.abs(t) / 60 + Math.abs(t - up) / 90 + (v === want ? 0 : 1.5) + (Math.abs(wrapDeg(v - before)) > 100 ? 2 : 0) + (down ? Math.min(3, Math.max(0, -d - 2) / 6) : 0);
      ways.push({ cost, q, v, t });
    }
    // (the arm isn't in the ground either)
    ways.sort((a, b) => a.cost - b.cost);
    const best = ways.slice(0, 60).find(w => low(w.q) <= can) || ways[0];
    before = best.v; up = best.t;
    return aimed(best.q, best.v);
  });
  return an;
}

/**
 * Attack with bare hands: a straight punch with the near hand. The far foot steps out, the fist is drawn back beside the chest with
 * the shoulder, then the body turns in and the arm shoots out level, in front of everything, and stays there for three frames (7–9
 * are the hit, as in swingCut), the far hand in front of the chest; back to standing as drawn.
 * x, y, far, near: of the leg length; turn: how far the near shoulder comes round (of the width of the shoulders); fu / fl, bu / bl:
 * where the near and the far arm point.
 */
function punchCut(rig, only) {
  const K = [
    {},
    { x: -0.03, y: 0.03, turn: -0.1, fu: 118, fl: 50, bu: 78, bl: 30 },
    { x: -0.1, y: 0.06, lean: -4, turn: -0.2, fu: 146, fl: 14, bu: 62, bl: -14, far: { x: 0.1, up: 0.06, shin: -6 } },
    { x: -0.12, y: 0.07, lean: -6, turn: -0.25, fu: 154, fl: 8, bu: 58, bl: -20, far: { x: 0.35, up: 0.1, shin: -10 } },
    { x: 0.04, y: 0.04, lean: 0, turn: 0, fu: 112, fl: 4, bu: 64, bl: -20, far: { x: 0.85, up: 0.05, shin: -10 }, near: { shin: 6 } },
    { x: 0.2, y: 0.08, lean: 6, turn: 0.5, fu: 30, fl: 4, bu: 96, bl: -24, far: { x: 1 }, near: { shin: 16 } },
    { x: 0.28, y: 0.1, lean: 10, turn: 0.8, fu: 6, fl: 6, bu: 112, bl: -20, far: { x: 1 }, near: { shin: 24 } },
    { x: 0.28, y: 0.1, lean: 10, turn: 0.8, fu: 6, fl: 6, bu: 112, bl: -20, far: { x: 1 }, near: { shin: 24 } },
    { x: 0.25, y: 0.09, lean: 8, turn: 0.65, fu: 14, fl: 2, bu: 110, bl: -16, far: { x: 1 }, near: { shin: 20 } },
    { x: 0.12, y: 0.05, lean: 3, turn: 0.1, fu: 124, fl: 30, bu: 98, bl: 30, far: { x: 0.5, up: 0.05, shin: -4 }, near: { shin: 8 } },
    { x: 0.02, y: 0.02, turn: 0, fu: 108, fl: 82, bu: 84, bl: 76, far: { x: 0.05 } }
  ];
  const { at } = legsOf(rig), rest = placements(rig, {}).map, cloth = rest.get("skirt"), kf = rest.get("leg_back_lower"), kn = rest.get("leg_front_lower"), wide = wideOf(rig);
  // a skirt down to the ground: small steps, the body stays up, the hem comes after (also when there are legs under it)
  const robe = isRobe(rig) || Boolean(cloth && cloth.spr.w && cloth.y + cloth.spr.h - 1 >= restInfo(rig).by - 0.08 * (num(rig.height) || 54));
  // the stance: the feet most of a leg length apart, however they were drawn; at least a small step
  const step = Math.max(at(0.2), at(robe ? 0.4 : 0.95) - (kf && kn ? Math.max(0, Math.round(kf.P.x - kn.P.x)) : 0));
  const foot = f => ({ dx: Math.round((f?.x || 0) * step), up: f?.up ? at(f.up, 1) : 0, shin: robe ? 0 : f?.shin || 0 });
  const W = walkerOf(rig), legs = W && blowLegs(rig, W, K.map(k => (robe ? (k.lean || 0) / 2 : k.lean || 0)), robe, only);
  const frames = K.map((k, i) => {
    if (only && !only.includes(i)) return null;
    const was = K[Math.max(0, i - 1)], bx = legs ? legs[i].x : at(k.x || 0), dir = k.fu === undefined ? {} : { arm_front_upper: k.fu, arm_front_lower: k.fl, arm_back_upper: k.bu, arm_back_lower: k.bl };
    let pose = poseFromWorld(rig, {
      x: bx, y: legs ? legs[i].y : robe ? 0 : at(k.y || 0), shift: shifts({ arm_front_upper: { x: Math.round((k.turn || 0) * wide) } }), bend: robe && bx ? { skirt: { x: -Math.round(0.6 * bx) } } : null,
      world: { torso: robe ? (k.lean || 0) / 2 : k.lean || 0, head: 0, skirt: 0, cape: Math.max(-6, Math.min(16, 40 * ((k.x || 0) - (was.x || 0)))) }, dir
    });
    pose = legs ? withLegs(pose, legs[i]) : putFoot(rig, putFoot(rig, pose, "back", foot(k.far)), "front", foot(k.near));
    pose = offGround(rig, pose, robe ? ["cape"] : undefined);
    return notUnder(rig, robe ? robeUp(rig, pose) : pose);
  });
  return { id: "swing", fps: 14, loop: false, frames };
}

/** the far arm (u, l: where it points) and its blade in a blow with two */
const SECOND = [null, { u: 70, l: 10, wp: -30 }, { u: 45, l: -35, wp: -75 }, { u: 35, l: -50, wp: -90 }, { u: 15, l: -50, wp: -90 }, { u: 0, l: -35, wp: -75 }, { u: 0, l: -15, wp: -45 }, { u: 20, l: 15, wp: 15 }, { u: 30, l: 25, wp: 30 }, { u: 60, l: 35, wp: 15 }, null];

/** swingCut / swingHeld: which arm does what. arm: the one that strikes; a sword drawn in the far hand is swung by the far arm */
function swingCut(rig, opts, only) {
  // x, y: the body; lean: the torso; fu / fl: near arm; wp: the weapon; bu / bl: far arm; far / near: the feet (far = in front)
  const guard = { x: 0, y: 0, lean: 0, ...GUARD, wp: -45, bu: 85, bl: 80 };
  const K = [
    { ...guard },
    { x: -1, y: 0, lean: 0, fu: 132, fl: -100, wp: -90, bu: 82, bl: 72 },
    { x: -3, y: 1, lean: -8, fu: 190, fl: -110, wp: -135, behind: true, bu: 65, bl: 45, far: { dx: -1, up: 1, shin: -6 } },
    { x: -4, y: 1, lean: -10, fu: 205, fl: -120, wp: -135, behind: true, bu: 60, bl: 40, far: { dx: 0, up: 3, shin: -10 } },
    { x: 2, y: 0, lean: 2, fu: -108, fl: -92, wp: -90, bu: 90, bl: 70, far: { dx: 6, up: 4, shin: -12 }, near: { shin: 8 } },
    { x: 6, y: 2, lean: 8, turn: 0.5, fu: 4, fl: 4, wp: 0, bu: 110, bl: 100, far: { dx: 10, shin: -12 }, near: { shin: 18 } },
    { x: 8, y: 4, lean: 14, turn: 0.5, fu: 25, fl: 35, wp: 45, bu: 130, bl: 125, far: { dx: 10 }, near: { shin: 26 } },
    { x: 8, y: 4, lean: 14, turn: 0.5, fu: 30, fl: 40, wp: 45, bu: 132, bl: 130, far: { dx: 10 }, near: { shin: 26 } },
    { x: 7, y: 3, lean: 10, turn: 0.4, fu: 40, fl: 40, wp: 45, bu: 120, bl: 110, far: { dx: 10 }, near: { shin: 22 } },
    { x: 4, y: 1, lean: 5, fu: 65, fl: 25, wp: 0, bu: 100, bl: 90, far: { dx: 6, up: 2, shin: -4 }, near: { shin: 10 } },
    { x: 1, y: 0, lean: 0, fu: 84, fl: 34, wp: -45, bu: 88, bl: 82, far: { dx: 1 } }
  ];
  const px = pxOf(rig), W = weaponInfo(rig, opts), rest = placements(rig, {}).map, low0 = Boolean(opts?.weapon) && holdOf(rig, W) === LOW;
  // carried low behind: it comes up from there, and goes back down past the leg
  if (low0) {
    Object.assign(K[0], LOW);
    Object.assign(K[1], { fu: 140, fl: 170, wp: 180 });
    Object.assign(K[9], { fu: 70, fl: 60, wp: 90 });
    Object.assign(K[10], { fu: 96, fl: 76, wp: 135 });
  }
  const kf = rest.get("leg_back_lower"), kn = rest.get("leg_front_lower");
  // a sword drawn in the hand (no weapon from the library): the hand that has it strikes, with it
  const held = heldOf(rig), blade = held && !opts?.weapon ? held : null, robe = isRobe(rig), A = blade?.side === "back" ? ["back", "front"] : ["front", "back"];
  // two blades: the near one cuts down, the far one a beat after it, so the blow lands twice (frames 7 and 8)
  const both = blade && blade.side === "front" ? heldAll(rig).find(h => h.id !== blade.id && h.blade) : null;
  // a figure drawn with its feet together steps further, so the lunge has a stance too
  const wide = kf && kn ? Math.max(0, Math.round(0.3 * (num(rig.height) || 54)) - px(10) - Math.max(0, Math.round(kf.P.x - kn.P.x))) : 0;
  // short legs don't lunge as far
  const { L, H } = legsOf(rig), low = v => px(v * Math.min(1, L / (0.36 * H)));
  const foot = f => ({ dx: low(f?.dx || 0) + Math.round(wide * Math.max(0, f?.dx || 0) / 10), up: low(f?.up || 0), shin: f?.shin || 0 });
  const F = walkerOf(rig), steps = F && blowLegs(rig, F, K.map(k => k.lean), false, only);
  const frames = K.map((k, i) => {
    if (only && !only.includes(i)) return null;
    const was = K[Math.max(0, i - 1)];
    const asDrawn = blade && (i === 0 || i === K.length - 1), second = both && !asDrawn ? SECOND[i] : null;   // starts and ends the way it stands
    const stay = held && !blade && held.side === "back";   // the far arm just holds its staff
    const cloth = robe ? { bend: { skirt: { x: -Math.round(px(k.x) * 0.6) } } } : {};   // the hem comes after the body
    const pose = offGround(rig, holdWeapon(rig, W, k.wp, (lift, wp) => {
      let pose = poseFromWorld(rig, {
        x: steps ? steps[i].x : low(k.x), y: steps ? steps[i].y : low(robe ? k.y / 2 : k.y), ...cloth, shift: blade?.side === "back" ? null : shifts({ arm_front_upper: { x: Math.round((k.turn || 0) * wideOf(rig)) } }),
        world: { torso: k.lean, head: 0, skirt: 0, cape: Math.max(-6, Math.min(16, 3 * (k.x - was.x))), ...(stay ? { arm_back_upper: 0, arm_back_lower: 0 } : {}) },
        dir: asDrawn ? {} : { [`arm_${A[0]}_upper`]: liftDir(k.fu, lift), [`arm_${A[0]}_lower`]: liftDir(k.fl, lift), ...(stay ? {} : { [`arm_${A[1]}_upper`]: second ? second.u : k.bu, [`arm_${A[1]}_lower`]: second ? second.l : k.bl }) },
        weapon: wp, weaponBehind: Boolean(k.behind)
      });
      if (steps) return withLegs(pose, steps[i]);
      pose = putFoot(rig, pose, "back", foot(k.far));
      return putFoot(rig, pose, "front", foot(k.near));
    }), robe ? ["cape"] : undefined);
    return notUnder(rig, held || robe ? robeUp(rig, held ? carryAll(rig, pose, h => [null, 0, blade && !asDrawn && h.id === blade.id ? k.wp - h.dir : second && h.id === both.id ? second.wp - h.dir : 0]) : pose) : pose);
  });
  return { id: "swing", fps: 14, loop: false, frames };
}

/** the cape of a lying figure: turned under the body until it doesn't hold it up (a cape flares backwards = downwards now) */
function tuckCape(rig, build) {
  for (let more = 0; more <= 60; more += 5) {
    const pose = build(more), { list } = placements(rig, pose), cape = boxOf(list.filter(p => p.id === "cape")), body = boxOf(list.filter(p => p.id !== "cape"));
    if (!cape || !body || cape.y1 <= body.y1 + 1 || more === 60) return groundPose(rig, pose);
  }
}

/**
 * A lying figure rests on the ground with its whole length, not on whatever hangs lowest (the near arm or the cape would
 * hold it up and it floats): the body goes down to the line first, then the head, the near arm, the cape and (legs) the
 * legs are each moved onto it, up or down, a few pixels at their joint. The far leg lies behind the near one, a bit higher.
 * nod: the head is turned up by at least that much.
 */
function lieDown(rig, pose, legs, more = p => p, nod = 0) {
  const by = restInfo(rig).by, px = pxOf(rig), has = chain(rig);
  /** how far the lowest pixel of these parts is above the line */
  const gap = (p, ids) => { const m = placements(rig, p).map, l = ids.map(id => m.get(id)).filter(v => v && v.spr.w).map(v => by - (v.y + v.spr.h - 1)); return l.length ? Math.min(...l) : null; };
  /** a joint moved down (+) / up (-) on the screen: shift is in the parent's own directions */
  const move = (p, id, parent, down) => {
    const m = placements(rig, p).map.get(parent);
    if (!down || !m || !has.has(id)) return p;
    const [x, y] = turn(0, down, -m.angle), sh = (p.shift && p.shift[id]) || {};
    return { ...p, shift: { ...p.shift, [id]: { x: num(sh.x) + Math.round(x), y: num(sh.y) + Math.round(y) } } };
  };
  const clamp = (v, up, down) => Math.max(-px(up), Math.min(px(down), v));
  const g = gap(pose, ["torso"]);
  if (g === null) return groundPose(rig, pose);
  pose = { ...pose, y: num(pose.y) + g - px(1) };
  // a wide hat behind the head: the head lies on it, turned up as little as brings its edge to the line
  for (let t = nod, h = pose; t <= 55; t += 5) {
    h = t ? { ...pose, rot: { ...pose.rot, head: normAngle(num(pose.rot && pose.rot.head) + t) } } : pose;
    if ((gap(h, ["head"]) ?? 0) >= -px(7) - 1) { pose = h; break; }
    if (t === 55) pose = { ...pose, rot: { ...pose.rot, head: normAngle(num(pose.rot && pose.rot.head) + 45) } };
  }
  for (const [id, ids, up, down] of [["head", ["head"], 7, 4], ["arm_front_upper", ["arm_front_upper", "arm_front_lower"], 8, 2]]) {
    const v = gap(pose, ids);
    if (v !== null) pose = move(pose, id, "torso", clamp(v, up, down));
  }
  for (const [side, above] of legs ? [["front", 0], ["back", 2]] : [["front", 0]]) {
    const hip = `leg_${side}_upper`, knee = `leg_${side}_lower`, foot = `foot_${side}`;
    let v = gap(pose, [hip, knee, foot]);
    if (v !== null) pose = move(pose, hip, "torso", clamp(v - px(above), 5, 5));
    v = gap(pose, [knee]);
    if (v !== null && !has.has(foot)) pose = move(pose, knee, hip, clamp(v - px(above), 2, 2));
  }
  // the cape lies flat under the body: the turn (and slide towards the head, where the shoulders hide its edge) that leaves
  // the least of it standing up over the body, its edge on the line
  if (gap(pose, ["cape"]) !== null) {
    const flat = [];
    const at = (pose.shift && pose.shift.cape) || {};
    for (let t = -60; t <= 60; t += 5) for (let up = 0; up <= 16; up += 4) {
      let q = { ...pose, rot: { ...pose.rot, cape: normAngle(num(pose.rot && pose.rot.cape) + t) }, shift: { ...pose.shift, cape: { x: num(at.x), y: num(at.y) - px(up) } } };
      q = move(q, "cape", "torso", clamp(Math.min(0, gap(q, ["cape"])), 12, 0));
      if (gap(q, ["cape"]) >= 0) flat.push({ q, out: capeOver(rig, q) + Math.abs(t) / 20 + up / 8 });
    }
    // (people with feet: one that still stands up over the body is folded)
    if (has.has("foot_front") && (!flat.length || Math.min(...flat.map(v => v.out)) > 5)) {
      const wide = has.byId.get("cape").w;
      for (const k of [0.3, 0.55, 0.75]) for (let t = -40; t <= 40; t += 10) {
        let q = { ...pose, bend: { ...pose.bend, cape: { x: 0, fold: Math.round(k * wide) } }, rot: { ...pose.rot, cape: normAngle(num(pose.rot && pose.rot.cape) + t) } };
        q = move(q, "cape", "torso", clamp(Math.min(0, gap(q, ["cape"])), 12, 0));
        if (gap(q, ["cape"]) >= 0) flat.push({ q, out: capeOver(rig, q) + Math.abs(t) / 20 + 4 * k });
      }
    }
    if (flat.length) pose = flat.reduce((a, b) => (b.out < a.out ? b : a)).q;
  }
  return groundPose(rig, more(pose));
}

/** how many cape pixels stick out over the top of the body (or beside it, where there is no body at all) */
function capeOver(rig, pose) {
  const top = new Map(), { list } = placements(rig, pose), solid = (v, x, y) => v.spr.rgba[(y * v.spr.w + x) * 4 + 3] >= 128;
  for (const v of list) if (v.id !== "cape") for (let x = 0; x < v.spr.w; x++) for (let y = 0; y < v.spr.h; y++) if (solid(v, x, y)) { top.set(v.x + x, Math.min(top.get(v.x + x) ?? Infinity, v.y + y)); break; }
  let n = 0;
  for (const v of list) if (v.id === "cape") for (let x = 0; x < v.spr.w; x++) for (let y = 0; y < v.spr.h; y++) if (solid(v, x, y) && v.y + y < (top.get(v.x + x) ?? Infinity)) n++;
  return n;
}

/**
 * The legs of a fall, for people with feet (8 frames). On the feet: where the body is (x, y, of the leg) and the feet (dx, up of the leg, pitch), the knees give
 * way forward; on the back: where the thigh points (90 = straight forward, more = up) and how far the knee is bent. near / far.
 */
const DOWN = [
  { x: -0.08, y: 0.02, near: { want: 10, most: 40 }, far: { pitch: 8, want: 4, most: 40 } },
  { x: -0.28, y: 0.06, near: { dx: -0.36, pitch: -12, want: 20, most: 50 }, far: { pitch: 18, want: 6, most: 40 } },
  { x: -0.42, y: 0.26, near: { dx: -0.3, want: 70, most: 100 }, far: { dx: 0.12, pitch: 22, want: 35, most: 90 } },
  { x: -0.5, y: 0.62, near: { dx: 0.1, want: 105, most: 130 }, far: { dx: 0.4, up: 0.14, pitch: 34, want: 60, most: 120 } },
  { near: { thigh: 112, knee: 62 }, far: { thigh: 126, knee: 44 } }, { near: { thigh: 108, knee: 44 }, far: { thigh: 118, knee: 52 } },
  { near: { thigh: 92, knee: 8 }, far: { thigh: 96, knee: 14 } }, { near: { thigh: 91, knee: 3 }, far: { thigh: 92, knee: 6 } }
];
function fallen(rig, W, f, D, build, nod) {
  const L = W.L, all = L + (W.front.flat.low + W.back.flat.low) / 2;
  if (D.x !== undefined) {
    const foot = v => ({ ...v, dx: Math.round((v.dx || 0) * L), up: v.up ? Math.max(1, Math.round(v.up * all)) : 0 });
    return notUnder(rig, offGround(rig, standOn(rig, { ...build(0), x: Math.round(D.x * L), y: Math.round(D.y * all) }, { front: foot(D.near), back: foot(D.far) }, { free: { x: 0.12 * L, y: 0.1 * L }, slack: Math.max(1, 0.05 * L), still: 0.5 })));
  }
  // (a foot hangs at a right angle to the shin, the toes a little forward)
  const put = (q, s, thigh, knee) => setLeg(rig, q, W[s], { hip: hipUnder(rig, q, W[s]), thigh, shin: thigh - knee, pitch: f.lie > 1 ? 90 : Math.round(thigh - knee - 8) });
  // a leg that lies: turned as little as brings the heel down to where the thigh lies
  const flat = {};
  if (f.lie > 1) for (const s of SIDES) {
    const { thigh, knee } = s === "front" ? D.near : D.far, q = build(0), end = m => m.y + m.spr.h;
    let least = Infinity;
    for (let a = -10; a <= 4; a += 2) { const m = placements(rig, put(q, s, thigh + a, knee)).map, v = Math.abs(end(m.get(`foot_${s}`)) - Math.max(end(m.get(`leg_${s}_upper`)), end(m.get(`leg_${s}_lower`)))) + Math.abs(a) / 8; if (v < least - 1e-9) { least = v; flat[s] = a; } }
  }
  const legs = pose => SIDES.reduce((q, s) => { const { thigh, knee } = s === "front" ? D.near : D.far; return put(q, s, thigh + (flat[s] || 0), knee); }, pose);
  const pose = tuckCape(rig, more => legs(build(more)));
  if (!f.lie) return pose;
  const q = lieDown(rig, pose, f.lie > 1, undefined, nod);
  return f.lie > 1 ? armDown(rig, q) : q;
}

function deathCut(rig, only) {
  // knocked back, one foot steps back to catch the weight, the balance is gone, over backwards, down, the legs follow, still
  const px = pxOf(rig), rest = placements(rig, {}).map;
  /** turns a thigh from as it stands to straight down */
  const lean = id => (chain(rig).has(id) ? Math.max(-40, Math.min(40, wrapDeg(restDirection(rig, id) - 90))) : 0), lf = lean("leg_front_upper"), lb = lean("leg_back_upper");
  const K = [
    { x: -3, y: 0, torso: -10, head: -14, fu: -50, fl: -75, bu: -35, bl: -55, cape: 6, near: {}, far: { shin: -8 } },
    { x: -7, y: 2, torso: -18, head: -10, fu: -40, fl: -80, bu: -40, bl: -70, cape: -6, near: { dx: -7, shin: 12 }, far: { shin: -20 } },
    { x: -10, y: 5, torso: -30, head: -24, fu: -60, fl: -95, bu: -55, bl: -85, cape: -20, near: { dx: -7, shin: 10 }, far: { dx: 2, up: 5, shin: -30 } },
    { x: -12, y: 12, torso: -52, head: -46, fu: -90, fl: -115, bu: -80, bl: -105, cape: -40, near: { dx: 4, shin: -14 }, far: { dx: 7, up: 10, shin: -48 } },
    { x: -12, torso: -76, head: -70, fu: -110, fl: -130, bu: -100, bl: -125, f: [-112, -82], b: [-122, -96], cape: -70 },
    { x: -12, torso: -90, head: -90, fu: -120, fl: -135, bu: -110, bl: -130, f: [-104, -70], b: [-115, -82], cape: -90, lie: 1 },
    { x: -12, torso: -90, head: -84, fu: -90, fl: -90, bu: -94, bl: -98, f: [-90 - lf, -93], b: [-94 - lb, -96], cape: -90, lie: 2 },
    { x: -12, torso: -90, head: -90, fu: -90, fl: -90, bu: -90, bl: -90, f: [-90 - lf, -90], b: [-90 - lb, -90], cape: -90, lie: 2 }
  ];
  const foot = f => ({ dx: px(f.dx || 0), up: px(f.up || 0), shin: f.shin || 0 });
  const build = (f, more, up = 0) => poseFromWorld(rig, {
    x: px(f.x), y: px(f.y || 0),
    world: {
      torso: f.torso + up, head: f.head, cape: f.cape - (f.torso < -60 ? more : 0),
      ...(f.f ? { leg_front_upper: f.f[0], leg_front_lower: f.f[1], leg_back_upper: f.b[0], leg_back_lower: f.b[1] } : {}),
      arm_front_upper: f.fu, arm_front_lower: f.fl, arm_back_upper: f.bu + up, arm_back_lower: f.bl + up
    }
  });
  const lying = (f, tilt, nod) => { if (walkerOf(rig)) return fallen(rig, walkerOf(rig), f, DOWN[K.indexOf(f)], more => build({ ...f, f: null }, more, tilt), nod); const q = lieDown(rig, tuckCape(rig, more => build(f, more, tilt)), f.lie > 1, undefined, nod); return f.lie > 1 ? armDown(rig, q) : q; };
  // a head much thicker than the body would have to lie far above the neck: the shoulders come up with it and the head is turned up,
  // as little as brings it back to the collar
  // (how the head lies has nothing to do with legs and cape: people with feet are tried without them, drawing those takes the time)
  const bare = walkerOf(rig) && { ...rig, slice: true, parts: rig.parts.filter(p => !LEG.test(p.id) && p.id !== "cape" && p.id !== "skirt") };
  const tried = (f, tilt, nod) => (bare ? lieDown(bare, groundPose(bare, poseFromWorld(bare, { x: px(f.x), world: { torso: f.torso + tilt, head: f.head, arm_front_upper: f.fu, arm_front_lower: f.fl, arm_back_upper: f.bu + tilt, arm_back_lower: f.bl + tilt } })), false, undefined, nod) : lying(f, tilt, nod));
  const off = (tilt, nod) => { const s = tried(K[7], tilt, nod).shift?.head; return s ? Math.hypot(s.x, s.y) : 0; };
  let tilt = 0, nod = 0;
  if (rest.has("head") && (!only || only.some(i => i > 3)) && off(0, 0) > px(6)) {
    let best = Infinity;
    for (let a = 0; a <= 20; a += 4) for (let b = 0; b <= 35; b += 5) { const v = off(a, b) / px(1) + a / 8 + b / 12; if (v < best - 1e-9) { best = v; tilt = a; nod = b; } }
  }
  // sinking down on short legs the knee comes so near the hip that the thigh would stick out of the body: the foot goes further forward then
  const W = walkerOf(rig);
  if (W) return { id: "death", fps: 10, loop: false, frames: K.map((f, i) => (only && !only.includes(i) ? null : fallen(rig, W, f, DOWN[i], more => build({ ...f, f: null }, more, i < 4 ? 0 : i === 4 ? tilt / 2 : tilt), nod))) };
  const { L, H } = legsOf(rig), reach = (pose, side, at) => {
    const id = `leg_${side}_upper`, off = q => { const v = q.shift?.[id]; return v ? Math.hypot(v.x, v.y) : 0; };
    let best = putFoot(rig, pose, side, at), least = off(best);
    if (least > 0.06 * H) for (let k = 1; k <= 10; k++) for (const s of [0, -12, -24]) { const q = putFoot(rig, pose, side, { ...at, dx: at.dx + Math.round(0.1 * k * L), shin: at.shin + s }), v = off(q) + 0.004 * k * H - 0.0004 * s * H; if (v < least - 1e-9) { least = v; best = q; } }
    return best;
  };
  const frames = K.map(f => {
    if (f.f || !rest.has("leg_front_lower")) return f.lie ? lying(f, tilt, nod) : tuckCape(rig, more => build(f, more, tilt / 2));
    return notUnder(rig, offGround(rig, reach(reach(build(f, 0), "back", foot(f.far)), "front", foot(f.near))));   // (short legs: the knee)
  });
  return { id: "death", fps: 10, loop: false, frames };
}

// ── a thing drawn in the hand (slice.js: the part `held`) ──

/**
 * { side: the hand that has it; dir: where its long end points at rest (degrees); pole: held somewhere in the middle (staff,
 * spear); stands: … upright with its foot on the ground; blade: a long thing held at its end (sword, club, torch) }, null = none
 * Two things: the one that strikes (the near one, when it is a blade). heldAll: all of them.
 */
const THINGS = ["held", "held_front"], heldAll = rig => THINGS.map(id => heldOf(rig, id)).filter(Boolean);
/** everything in the hands for a finished pose; how (thing) → [at, d, angle] as for carryHeld */
const carryAll = (rig, pose, how = () => []) => heldAll(rig).reduce((q, h) => carryHeld(rig, q, h, ...how(h)), pose);
function heldOf(rig, part = null) {
  const { byId, has } = chain(rig);
  if (!part) { const all = heldAll(rig); return all.length < 2 ? all[0] || null : all.find(h => h.id === "held_front" && h.blade) || all.find(h => h.blade) || all[0]; }
  if (!has(part)) return null;
  const p = byId.get(part), pv = pivotOf(p), rest = restInfo(rig), m = placements(rig, {}).map.get(part);
  let reach = 0, dir = -90, other = 0, sx = 0, sy = 0, n = 0;
  const px = [];
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) if (p.rgba[(y * p.w + x) * 4 + 3] >= 128) {
    const vx = x + 0.5 - pv.x, vy = y + 0.5 - pv.y, d = Math.hypot(vx, vy);
    px.push([vx, vy]); sx += vx; sy += vy; n++;
    if (d > reach) reach = d;
  }
  if (!n) return null;
  // the long end: the side with more of it
  const far = px.filter(([x, y]) => Math.hypot(x, y) > 0.8 * reach), k = far.reduce((a, q) => { const s = far.filter(r => r[0] * q[0] + r[1] * q[1] > 0).length; return s > a.s ? { s, q } : a; }, { s: 0, q: far[0] }).q;
  const same = far.filter(r => r[0] * k[0] + r[1] * k[1] > 0);
  dir = Math.atan2(same.reduce((s, r) => s + r[1], 0), same.reduce((s, r) => s + r[0], 0)) / DEG;
  const [c, sn] = [Math.cos(dir * DEG), Math.sin(dir * DEG)];
  for (const [x, y] of px) other = Math.max(other, -(x * c + y * sn));
  const H = num(rig.height) || rest.height || 54, long = reach + other, lies = Math.abs(sn) <= 0.64;
  // (a long sword has a long grip: what is held at a slant and sticks out less than half as far behind the fist is a sword, not a staff)
  const pole = long >= 0.5 * H && other >= (lies ? 0.55 : 0.25) * reach;
  // (a dagger is short, but thin)
  let thick = 0; for (const [x, y] of px) thick = Math.max(thick, Math.abs(y * c - x * sn));
  const blade = !pole && (reach >= 0.25 * H ? reach > (lies ? 1.75 : 2) * other : reach >= 0.17 * H && reach > 1.75 * other && thick <= 0.4 * reach);
  return {
    id: part, reach, side: /front/.test(p.parent || "") ? "front" : "back", arm: p.parent, dir: Math.round(dir), pole, blade,
    stands: pole && Math.abs(sn) > 0.8 && rest.by - (m.y + m.spr.h - 1) <= 0.08 * H, mid: { x: sx / n, y: sy / n }, home: m.P
  };
}

/** a walking stick over the cycle of walkCut: planted while the near foot comes back (x in steps of the ground), lifted, put in front again */
const STICK = [{ x: 2 }, { x: 1 }, { x: 0 }, { x: -1 }, { x: -1, up: 1 }, { x: 0, up: 2 }, { x: 1.2, up: 2 }, { x: 2, up: 1 }];

/**
 * The thing in the hand for a finished pose: it keeps its direction (`angle` = turned by that much) whatever the arm does,
 * stays in one piece in the hand, and the hand goes up when its end would go into the ground. at { x, up }: the hand is put
 * at a place in the world (x in d pixels from where it stands): a staff on the ground stays there while the body moves.
 */
function carryHeld(rig, pose, held, at = null, d = 1, angle = 0) {
  const id = held.id;
  const rest = placements(rig, {}).map, by = restInfo(rig).by, arm = held.arm;
  if (at && arm && rest.has(arm)) {
    const a = rest.get(arm).P, x = Math.round(at.x * d), y = -Math.round(at.up || 0);
    pose = putPart(rig, pose, arm, { x: a.x + x, y: a.y + y, angle: 0 });
    // the upper arm comes half the way
    const up = arm.replace("_lower", "_upper"), sh = pose.shift?.[arm];
    if (up !== arm && rest.has(up) && sh) pose = putPart(rig, { ...pose, shift: { ...pose.shift, [up]: { x: Math.round(sh.x / 3), y: 0 } } }, arm, { x: a.x + x, y: a.y + y, angle: 0 });
  }
  const turned = q => { const m = placements(rig, q).map, par = m.get(arm), { [id]: _, ...rot } = q.rot || {}, r = normAngle(angle - (par ? par.angle : 0)); return { ...q, rot: r ? { ...rot, [id]: r } : rot }; };
  pose = turned(pose);
  const m = placements(rig, pose).map, h = m.get(id), a = m.get(arm), over = h && h.spr.w ? h.y + h.spr.h - 1 - by : 0;
  return over > 0 && a ? turned(putPart(rig, pose, arm, { x: a.P.x, y: a.P.y - over, angle: a.angle })) : pose;
}

/** a robe never goes into the ground: it is pushed up under the belt */
function robeUp(rig, pose) {
  const m = placements(rig, pose).map.get("skirt"), over = m && m.spr.w ? m.y + m.spr.h - 1 - restInfo(rig).by : 0;
  return over > 0 ? putPart(rig, pose, "skirt", { x: m.P.x, y: m.P.y - over, angle: m.angle }) : pose;
}

/**
 * Striking with a staff (or whatever else is drawn in the hand and isn't swung like a sword): drawn back and raised, thrust
 * forward and down with a step, a short hold, back. The hand moves by whole pixels, the thing turns around it.
 */
function swingHeld(rig, held, only) {
  // x, y: the body; hx, hy: the hand, from where it is at rest on the body; t: the staff's turn; far / near: the feet
  const K = [
    {},
    { x: -1, hy: -2 },
    { x: -3, y: 1, hx: -1, hy: -6, far: { dx: -1, up: 1 } },
    { x: -4, y: 1, hx: -1, hy: -8, far: { dx: 0, up: 2 } },
    { x: 1, hx: 3, hy: -7, t: 22, far: { dx: 5, up: 3 } },
    { x: 5, y: 1, hx: 6, hy: -3, t: 65, far: { dx: 8 } },
    { x: 7, y: 2, hx: 8, hy: -2, t: 90, far: { dx: 8 }, near: { shin: 14 } },
    { x: 7, y: 2, hx: 8, hy: -2, t: 90, far: { dx: 8 }, near: { shin: 14 } },
    { x: 6, y: 1, hx: 6, hy: -2, t: 90, far: { dx: 8 }, near: { shin: 10 } },
    { x: 3, hx: 4, hy: -3, t: 45, far: { dx: 4, up: 2 } },
    { x: 1, hx: 1, hy: -1, t: 10, far: { dx: 1 } }
  ];
  const px = pxOf(rig), robe = isRobe(rig), rest = placements(rig, {}).map, arm = held.arm, up = arm && arm.replace("_lower", "_upper"), other = held.side === "back" ? "front" : "back";
  const foot = f => ({ dx: px(f?.dx || 0), up: px(f?.up || 0), shin: robe ? 0 : f?.shin || 0 });
  // a staff that stands up is brought down, one that is level is thrust, a small thing is just held out
  const turnOf = held.pole ? t => (Math.abs(Math.sin(held.dir * DEG)) > 0.64 ? t : t / 6) : t => t / 3;
  const F = walkerOf(rig), steps = F && blowLegs(rig, F, K.map(() => 0), false, only);
  const frames = K.map((k, i) => {
    if (only && !only.includes(i)) return null;
    const was = K[Math.max(0, i - 1)], late = (was.x || 0) - (k.x || 0), bx = steps ? steps[i].x : px(k.x || 0), down = steps ? steps[i].y : px(k.y || 0), hx = px(k.hx || 0), hy = px(k.hy || 0);
    let pose = poseFromWorld(rig, {
      x: bx, y: down,
      // the head goes first into the blow, the other arm swings against it, the hem comes after
      shift: shifts({ head: { x: Math.sign(bx) * (Math.abs(k.x || 0) > 3 ? 1 : 0) }, [`arm_${other}_upper`]: { x: -px((k.hx || 0) / 5) }, [`arm_${other}_lower`]: { x: -px((k.hx || 0) / 5) } }),
      bend: robe && bx ? { skirt: { x: Math.round(-bx * 0.7) } } : null,
      world: { cape: Math.max(-6, Math.min(16, -3 * late)) }
    });
    if (steps) pose = withLegs(pose, steps[i]);
    else for (const [side, f] of [["back", k.far], ["front", k.near]]) pose = putFoot(rig, pose, side, foot(f));
    if (arm && rest.has(arm)) {
      const a = rest.get(arm).P, to = { x: a.x + bx + hx, y: a.y + down + hy, angle: 0 };
      if (up !== arm && rest.has(up)) pose = { ...pose, shift: { ...pose.shift, [up]: { x: Math.round(hx / 2), y: Math.round(hy / 2) } } };
      pose = putPart(rig, pose, arm, to);
    }
    return robeUp(rig, offGround(rig, carryAll(rig, pose, h => [null, 0, h.id === held.id ? turnOf(k.t || 0) : 0]), robe ? ["cape"] : undefined));
  });
  return { id: "swing", fps: 14, loop: false, frames };
}

/**
 * Dying with something in the hand: the figure falls as if it had nothing, the thing is let go after two frames, topples
 * forward and lies flat on the ground in front of the feet.
 */
function dropHeld(rig, fall) {
  const held = heldAll(rig).at(-1);
  if (!held) return fall(rig);
  const bare = { ...rig, parts: rig.parts.filter(p => p.id !== held.id) }, an = dropHeld(bare, fall), by = restInfo(rig).by, lower = by - restInfo(bare).by;
  const { byId } = chain(rig), p = byId.get(held.id), pv = pivotOf(p), px = pxOf(rig), GO = 2;
  const spr = a => turnThing(p.rgba, p.w, p.h, a, pv), low = a => { const s = spr(a); return s.oy + s.h - 1; };
  // lying: turned until both ends touch the ground (a staff with a thick head lies a little slanted)
  // (the upper end of a staff falls forward, away from him)
  const flat = (held.pole && Math.abs(Math.sin(held.dir * DEG)) > 0.64 ? (held.dir < 0 ? 0 : 180) : Math.abs(wrapDeg(held.dir)) <= 135 ? 0 : 180) - held.dir, rest = a => {
    const s = spr(a);
    let l = Infinity, r = -Infinity;
    for (let x = 0; x < s.w; x++) if (s.rgba[((s.h - 1) * s.w + x) * 4 + 3] >= 128 || (s.h > 1 && s.rgba[((s.h - 2) * s.w + x) * 4 + 3] >= 128)) { l = Math.min(l, x); r = Math.max(r, x); }
    return r - l;
  };
  let lie = flat, best = rest(flat);
  for (let t = 1; t <= 18; t++) for (const a of [flat + t, flat - t]) if (rest(a) > best + 1) { best = rest(a); lie = a; }
  const on = a => by + pv.y - Math.floor(pv.y) - low(a), path = [0.1, 0.36, 0.74, 1, 0.97, 1];
  let from = null;
  // a blade from the near hand would come to lie over his legs: it slides on until it is in front of the feet
  const end = held.blade && held.side === "front" && placements(bare, an.frames.at(-1)), feet = end ? Math.max(...[...end.map.values()].filter(v => /^(foot|leg)_/.test(v.id) && v.spr.w).map(v => v.x + v.spr.w)) : -Infinity;
  an.frames = an.frames.map((q, i) => {
    if (lower > 0 && i >= GO) q = { ...q, y: num(q.y) + lower };
    if (i > GO + 2) q = armDown(rig, q);
    if (i < GO) {
      q = carryHeld(rig, q, held, held.stands ? { x: -i, up: 0 } : null, 1, held.stands ? 0 : -8 * (i + 1));
      const m = placements(rig, q).map.get(held.id), [cx, cy] = turn(held.mid.x, held.mid.y, m.angle);
      from = { a: m.angle, x: m.P.x + cx, y: m.P.y + cy };
      return q;
    }
    const k = path[Math.min(path.length - 1, i - GO)], a = Math.round(from.a + wrapDeg(lie - from.a) * k), [cx, cy] = turn(held.mid.x, held.mid.y, a);
    const on2 = held.blade && held.side === "front" ? Math.max(px(8), Math.min(0.6 * (num(rig.height) || 54), feet + px(1) - (from.x - turn(held.mid.x, held.mid.y, lie)[0] + spr(lie).ox))) : px(8), x = Math.round(from.x + on2 * k - cx - 0.5) + 0.5, t = i - GO + 1, y = held.stands ? on(a) : Math.min(on(a), Math.round(from.y + px(2.2 * t * t) - cy));
    return putPart(rig, q, held.id, { x: x + pv.x - Math.floor(pv.x) - 0.5, y: k === 1 ? on(a) : y, angle: a });
  });
  return an;
}

// ── robes ──

function walkRobe(rig, opts) {
  // small steps: the shoes look out under the hem in turn, a lifted one goes up behind it; the robe swings after the body
  const px = pxOf(rig), H = num(rig.height) || restInfo(rig).height || 54, d = Math.max(2, Math.round(H / 20));
  const leg = [{ x: 2 }, { x: 1 }, { x: 0 }, { x: -1 }, { x: -2 }, { x: -1.4, up: 2 }, { x: 0.3, up: 2 }, { x: 1.8, up: 1 }];
  const bob = [0, 1, 0, -1], wave = [1, 1, 0, -1, -1, -1, 0, 1], sway = [0, -1, -2, -1], at = (list, i) => list[((i % list.length) + list.length) % list.length];
  const { byId, has } = chain(rig), rest = placements(rig, {}).map, W = weaponInfo(rig, opts), armed = Boolean(opts && opts.weapon), held = heldOf(rig);
  const legs = ["front", "back"].filter(s => has(`leg_${s}_lower`)), sole = s => { const q = soleOf(byId.get(`leg_${s}_lower`), 0); return Math.floor(rest.get(`leg_${s}_lower`).P.x) + (q.heel + q.toe) / 2; };
  const mid = legs.reduce((a, s) => a + sole(s), 0) / Math.max(1, legs.length);
  const hold = holdFor(rig, W, opts);
  const frames = wave.map((s, i) => {
    const late = at(wave, i - 1), y = px(at(bob, i)), was = px(at(bob, i - 1));
    return holdWeapon(rig, W, hold.sort ? hold.wp : -45, (lift, wp) => {
      let pose = poseFromWorld(rig, {
        y,
        shift: shifts({
          arm_front_upper: { x: px(-s) }, arm_front_lower: { x: px(-late) }, arm_back_upper: { x: px(s) }, arm_back_lower: { x: px(late) },
          head: { y: was - y }, cape: { y: was - y }, skirt: { y: was - y }
        }),
        bend: { skirt: { x: px(at(sway, i)) } },
        world: { cape: [9, 7, 4, 6][i % 4], ...(armed || !lift ? {} : { arm_front_upper: -lift, arm_front_lower: -lift }) },
        dir: !armed ? {} : hold.sort ? { arm_front_upper: liftDir(hold.fu, lift), arm_front_lower: liftDir(hold.fl, lift) } : carry(lift, 10 * s), weapon: wp, weaponBehind: Boolean(hold.behind)
      });
      for (const side of legs) { const f = at(leg, side === "front" ? i : i + 4); pose = putFoot(rig, pose, side, { dx: Math.round(mid - sole(side)) + Math.round(f.x * d), up: px(f.up || 0) }); }
      if (held) pose = carryAll(rig, pose, h => [h.stands && !(armed && h.side === "front") ? STICK[i] : null, d]);
      return robeUp(rig, pose);
    });
  });
  return { id: "walk", fps: 10, loop: true, frames };
}

/** the shoes stay under the hem of a robe that is turned and bent */
function shoesWith(rig, pose) {
  const rest = placements(rig, {}).map, s0 = rest.get("skirt").P, b = (pose.bend && pose.bend.skirt) || {};
  for (const side of ["front", "back"]) {
    const id = `leg_${side}_lower`, m = placements(rig, pose).map.get("skirt"), q = rest.get(id);
    if (!q) continue;
    const [x, y] = turn(q.P.x - s0.x + num(b.x) - num(b.fold) / 2, q.P.y - s0.y, m.angle);
    pose = putPart(rig, pose, id, { x: m.P.x + x, y: m.P.y + y, angle: m.angle });
  }
  return pose;
}

/**
 * The robe of a lying figure: a bell on its side would stand on its hem and hold the body up, so the hem is pulled over until
 * the lower edge is flat on the ground, and the cloth sinks together by `fold` (0 … 1). Then the shoes, and the far arm.
 */
function lieRobe(rig, pose, fold) {
  const by = restInfo(rig).by, H = num(rig.height) || 54, part = chain(rig).byId.get("skirt"), at = q => placements(rig, q).map.get("skirt");
  const front = y => { for (let x = part.w - 1; x >= 0; x--) if (part.rgba[(y * part.w + x) * 4 + 3] >= 128) return x; return 0; };
  // the cloth sinks until the hem is hardly higher than the belt
  const top = front(Math.max(0, Math.min(part.h - 1, Math.round(pivotOf(part).y)))), hem = Math.max(...[2, 3, 4].map(k => front(Math.max(0, part.h - k)))), sink = x => Math.max(0, Math.round((hem + x - top - 0.03 * H) * fold));
  let best = null;
  for (let x = -Math.round(0.1 * H); x <= 0.45 * H; x++) {
    const q = { ...pose, bend: { ...pose.bend, skirt: { x, fold: sink(x) } } }, m = at(q), low = [];
    for (let i = 0; i < m.spr.w; i++) for (let j = m.spr.h - 1; j >= 0; j--) if (m.spr.rgba[(j * m.spr.w + i) * 4 + 3] >= 128) { low.push(m.spr.h - 1 - j); break; }
    const v = low.reduce((a, b) => a + b, 0) / Math.max(1, low.length) + Math.abs(x) * 0.02;
    if (!best || v < best.v - 1e-9) best = { v, q };
  }
  pose = best.q;
  const m = at(pose);
  pose = shoesWith(rig, putPart(rig, pose, "skirt", { x: m.P.x, y: m.P.y + by - (m.y + m.spr.h - 1), angle: m.angle }));
  for (const [side, above] of [["front", 0], ["back", 2]]) {
    const s = placements(rig, pose).map.get(`leg_${side}_lower`);
    if (s && s.spr.w) pose = putPart(rig, pose, s.id, { x: s.P.x, y: s.P.y + by - above - (s.y + s.spr.h - 1), angle: s.angle });
  }
  return armDown(rig, pose);
}
/** the far arm of a lying figure doesn't stand up: its hand lies on the body, hardly higher than the chest */
function armDown(rig, pose) {
  const m = placements(rig, pose).map, a = m.get("arm_back_lower"), t = m.get("torso"), tops = [];
  if (!a || !a.spr.w || !t || !t.spr.w) return pose;
  for (let x = 0; x < t.spr.w; x++) for (let y = 0; y < t.spr.h; y++) if (t.spr.rgba[(y * t.spr.w + x) * 4 + 3] >= 128) { tops.push(t.y + y); break; }
  const chest = tops.sort((p, q) => p - q)[tops.length >> 2] - 2;
  if (a.y >= chest) return pose;
  const low = Math.max(0, restInfo(rig).by - (a.y + a.spr.h - 1));   // (but not into the ground)
  return putPart(rig, pose, a.id, { x: a.P.x, y: a.P.y + Math.min(low, chest - a.y), angle: a.angle });
}

function deathRobe(rig) {
  // struck, a step back, then over backwards like a pillar (a robe doesn't kneel), down, the cloth sinks together, still
  const K = [
    { x: -2, torso: -7, head: -10, robe: 0, hem: 2, fu: -14, fl: -24, bu: -6, far: {}, near: {} },
    { x: -6, y: 1, torso: -15, head: -12, robe: 0, hem: 5, fu: -30, fl: -50, bu: -12, far: {}, near: { dx: -5 } },
    { x: -10, torso: -32, head: -26, robe: -20, hem: 3, fu: -60, fl: -85, bu: -32 },
    { x: -14, torso: -55, head: -50, robe: -44, hem: 2, fu: -85, fl: -110, bu: -60 },
    { x: -17, torso: -78, head: -74, robe: -70, hem: 3, fu: -105, fl: -125, bu: -85 },
    { x: -18, torso: -90, head: -90, robe: -90, fu: -105, fl: -120, bu: -95, lie: 0.3 },
    { x: -18, torso: -90, head: -84, robe: -90, fu: -90, fl: -94, bu: -90, lie: 0.8 },
    { x: -18, torso: -90, head: -90, robe: -90, fu: -90, fl: -90, bu: -90, lie: 1 }
  ];
  const px = pxOf(rig), frames = K.map(f => {
    let pose = poseFromWorld(rig, {
      x: px(f.x), y: px(f.y || 0), bend: f.hem ? { skirt: { x: px(f.hem) } } : null,
      world: { torso: f.torso, head: f.head, skirt: f.robe, cape: f.torso, arm_front_upper: f.fu, arm_front_lower: f.fl, arm_back_upper: f.bu, arm_back_lower: f.bu }
    });
    if (f.lie !== undefined) return lieDown(rig, pose, false, q => lieRobe(rig, q, f.lie));
    if (f.near) return robeUp(rig, offGround(rig, ["front", "back"].reduce((q, s) => putFoot(rig, q, s, { dx: px((s === "front" ? f.near : f.far).dx || 0) }), pose), ["cape"]));
    return groundPose(rig, shoesWith(rig, pose));
  });
  return { id: "death", fps: 10, loop: false, frames };
}

/**
 * walk — 8 frames: contact, down, passing, up, then the same with the other leg. Legs swing, knees bend, arms
 * swing the other way, the body bobs (the lowest foot always stands on the feet line), the cape trails a little.
 * opts.weapon: see weaponInfo (the weapon is held up and forward, its picture turned by a multiple of 90°).
 */
export function walk(rig, opts = {}) {
  if (isCut(rig)) return isRobe(rig) ? walkRobe(rig, opts) : walkCut(rig, opts);
  // leg A over the cycle, world turn from standing (+ = backward): contact (heel strike), down (knee bends),
  // passing (leg under the body), up (pushing off the toe), then trailing, lifting, swinging forward, reaching.
  // The lower leg carries the foot (no ankle), so a lifted foot keeps its shin near upright — turning it back
  // would push the toe through the floor.
  const thigh = [-24, -24, -4, 12, 20, 24, -24, -32];
  const shin = [-20, 0, -2, 12, 4, 4, 0, -16];
  const W = weaponInfo(rig, opts);
  const frames = [];
  for (let i = 0; i < 8; i++) {
    const j = (i + 4) % 8, s = Math.cos(2 * Math.PI * i / 8);
    frames.push(holdWeapon(rig, W, -45, (lift, wp) => poseFromWorld(rig, {
      world: {
        leg_front_upper: thigh[i], leg_front_lower: shin[i],
        leg_back_upper: thigh[j], leg_back_lower: shin[j],
        // front leg forward → front arm back (+), elbows bend forward more on the forward swing
        arm_front_upper: 20 * s - lift, arm_front_lower: 20 * s - 10 - 14 * Math.max(0, -s) - lift,
        arm_back_upper: -20 * s, arm_back_lower: -20 * s - 10 - 14 * Math.max(0, s),
        // cape: trails back, swings a frame behind the bob
        cape: 6 + 4 * Math.cos(2 * Math.PI * (i - 1) / 4)
      },
      weapon: wp,
      ground: true
    })));
  }
  return { id: "walk", fps: 10, loop: true, frames };
}

/** idle — 4 frames breathing: the upper body sinks 1 px (2 px for big rigs) and comes back, feet stay put. */
export function idle(rig, opts = {}) {
  if (isCut(rig)) return idleCut(rig, opts);
  const d = Math.max(1, Math.round(sizeOf(rig))), W = weaponInfo(rig, opts);
  // (no cape sway: turning a long thin cape by 2–3° only leaves a stair-step in it)
  const frames = [0, 0, 1, 1].map(k => {
    const down = k * d, legs = { x: 0, y: -down };
    return holdWeapon(rig, W, -45, (lift, wp) => poseFromWorld(rig, {
      y: down, shift: down ? { leg_front_upper: legs, leg_back_upper: legs } : null,
      world: lift ? { arm_front_upper: -lift, arm_front_lower: -lift } : {},
      weapon: wp
    }));
  });
  return { id: "idle", fps: 4, loop: true, frames };
}

/**
 * swing — 6 frames, one-handed overhead slash: ready, wind-up (arm high behind the head, the weapon behind the
 * body), swing, impact (arm forward, blade forward-down), follow-through (blade swept on, down-back behind the
 * body), recover. The body leans back on the wind-up and forward into the hit. For the usual diagonal icon the
 * weapon's picture only turns by multiples of 90° (sharp pixels), and it never dips below the feet line
 * (opts.weapon, see weaponInfo).
 */
export function swing(rig, opts = {}) {
  if (isCut(rig)) { const h = heldOf(rig); return { id: "swing", fps: 14, loop: false, frames: withFeet(rig, { act: "swing" }, (r, only) => (sortOf(opts) ? otherBlow(r, opts, only) : opts?.weapon || h?.blade ? swingCut(r, opts, only) : h ? swingHeld(r, h, only) : punchCut(r, only)).frames) }; }
  const K = [
    // torso lean (+ = forward), front arm upper / lower direction, weapon direction, back arm, legs (thigh / shin,
    // world; the back shin stays near upright so the toe of a long foot doesn't lift the body)
    { lean: 0, fu: 80, fl: 25, wp: -45, bu: 100, bl: 80, f: [-14, -8], b: [16, 4] },
    { lean: -8, fu: -110, fl: -150, wp: -135, behind: true, bu: 55, bl: 20, f: [-10, -6], b: [18, 4] },
    { lean: 6, fu: -50, fl: -40, wp: -45, bu: 90, bl: 70, f: [-20, -8], b: [20, 4] },
    { lean: 14, fu: 10, fl: 25, wp: 45, bu: 130, bl: 115, f: [-28, -10], b: [24, 4] },
    { lean: 16, fu: 30, fl: 50, wp: 135, behind: true, bu: 135, bl: 120, f: [-28, -10], b: [24, 4] },
    { lean: 5, fu: 80, fl: 35, wp: -45, bu: 105, bl: 85, f: [-16, -8], b: [18, 4] }
  ];
  const W = weaponInfo(rig, opts);
  const frames = K.map(k => holdWeapon(rig, W, k.wp, (lift, wp) => poseFromWorld(rig, {
    world: {
      torso: k.lean, head: k.lean * 0.3, cape: k.lean + 4,
      leg_front_upper: k.f[0], leg_front_lower: k.f[1], leg_back_upper: k.b[0], leg_back_lower: k.b[1]
    },
    dir: { arm_front_upper: liftDir(k.fu, lift), arm_front_lower: liftDir(k.fl, lift), arm_back_upper: k.bu, arm_back_lower: k.bl },
    weapon: wp,
    weaponBehind: Boolean(k.behind),
    ground: true
  })));
  return { id: "swing", fps: 12, loop: false, frames };
}

/**
 * death — 6 frames: hit (thrown back), knees buckle, falling, falling, hitting the ground, lying flat on the back
 * (everything turned exactly −90°, so the last frame stays pixel-sharp). The game hides the weapon.
 */
export function death(rig, opts = {}) {
  if (isCut(rig)) return layDown(rig, opts, dropHeld(rig, bare => (isRobe(bare) ? deathRobe(bare) : { id: "death", fps: 10, loop: false, frames: withFeet(bare, { act: "death" }, (r, only) => deathCut(r, only).frames) })));
  const k = sizeOf(rig);
  // arms in world terms here (turn from hanging down), so the last frame is exactly −90° everywhere
  const K = [
    { x: 0, torso: -12, head: -22, fu: -55, fl: -80, bu: -40, bl: -60, f: [-12, -12], b: [8, 2], cape: -4 },
    { x: -1, torso: 8, head: 20, fu: 10, fl: 5, bu: 5, bl: 0, f: [-55, 0], b: [-45, 4], cape: 12 },
    { x: -3, torso: -35, head: -45, fu: -70, fl: -100, bu: -60, bl: -90, f: [-45, -20], b: [-35, -5], cape: -25 },
    { x: -5, torso: -68, head: -75, fu: -105, fl: -125, bu: -95, bl: -115, f: [-70, -55], b: [-62, -45], cape: -62 },
    { x: -6, torso: -90, head: -95, fu: -80, fl: -100, bu: -75, bl: -90, f: [-80, -100], b: [-78, -95], cape: -90 },
    { x: -6, torso: -90, head: -90, fu: -90, fl: -90, bu: -90, bl: -90, f: [-90, -90], b: [-90, -90], cape: -90 }
  ];
  const frames = K.map(f => poseFromWorld(rig, {
    x: Math.round(f.x * k),
    world: {
      torso: f.torso, head: f.head, cape: f.cape,
      leg_front_upper: f.f[0], leg_front_lower: f.f[1], leg_back_upper: f.b[0], leg_back_lower: f.b[1],
      arm_front_upper: f.fu, arm_front_lower: f.fl, arm_back_upper: f.bu, arm_back_lower: f.bl
    },
    ground: true
  }));
  return { id: "death", fps: 8, loop: false, frames };
}

export const ANIMATION_TEMPLATES = { walk, idle, swing, death };
/**
 * Goes up when the templates of a rig cut from the standing picture move differently: actions saved from an older version
 * and never changed by hand get the new motion (rig.json: anims.<action>.v / own). Versions 1 to 6 are kept in rig-old.js.
 */
export const TEMPLATE_VERSION = 7;

/**
 * The side of a cape that lies over the near shoulder (`mantle`): the action is made for the figure without it, then it comes along. It hangs from the shoulder and
 * goes with the body, a frame late and by a few degrees only (a stiff sheet that turns further leaves the shoulder), lifted a little when the arm under it goes up.
 * Lying it lies on him and never goes into the ground. make(rig without it) → { frames, loop, … }
 */
export function withMantle(rig, make) {
  if (!rig || rig.body || !rig.parts?.some(p => p.id === "mantle" && p.parent)) return make(rig);
  const bare = { ...rig, parts: rig.parts.filter(p => p.id !== "mantle") }, out = make(bare);
  if (!out?.frames) return out;
  const fk = out.frames.map(p => p && forwardKinematics(bare, p)), n = fk.length, arm = rig.parts.some(p => p.id === "arm_front_upper") ? "arm_front_upper" : null, clampTo = (v, a) => Math.max(-a, Math.min(a, v));
  const at = i => fk[out.loop ? (i + n) % n : Math.max(0, i)] || fk[i], step = (num(rig.height) || 54) < 90 ? 5 : 3;
  const frames = out.frames.map((p, i) => {
    if (!p) return p;
    const now = fk[i].torso, was = at(i - 1).torso, lean = wrapDeg(now.angle), up = arm ? Math.max(0, Math.abs(wrapDeg(fk[i][arm].angle - now.angle)) - 40) : 0, lies = Math.abs(lean) > 50;
    // (backwards = the hem swings back: + turns it that way)
    const t = lies ? 0 : clampTo(-0.35 * lean + 120 * (now.x - was.x) / (num(rig.height) || 54) + 0.08 * up, 12), r = Math.round(t / step) * step;
    const q = r ? { ...p, rot: { ...p.rot, mantle: r } } : p;
    return offGround(rig, q, ["mantle"]);
  });
  return { ...out, frames };
}

/** an animation template by id ("walk" / "idle" / "swing" / "death"), or null. opts: { weapon } */
export function animationFor(rig, id, opts = {}) {
  const t = ANIMATION_TEMPLATES[id];
  return t ? withMantle(rig, r => t(r, opts)) : null;
}

/**
 * What renderPose draws, part by part (for the editor: which part is under the mouse, outlines, joint points).
 * → { list, map }: list in drawing order, map: id → { id, z, angle, P (the joint, world), spr: { rgba, w, h }, x, y
 * (world pixel of the sprite's top-left) }. Positions are already snapped to the pixel grid.
 */
export function posePlacements(rig, pose = {}) {
  const { list, map } = placements(rig, pose);
  return { list, map };
}

/** for rig-old.js only */
export const templateTools = { chain, pivotOf, boxOf, turn, wrapDeg, num, DEG, sizeOf, weaponInfo, liftDir, holdWeapon, ankleOf, turnThing, legsUnder, setLegs, standOn };

/**
 * For the templates of the other kinds of body (shared/bodies/): the parts in order (chain), where a pose draws them (placements), a leg or a
 * part put on a place in the world (putLeg, putPart), whole pixels for a figure of this size (pxOf), nothing below the ground (notUnder) …
 */
export const poseTools = { chain, placements, pivotOf, atOf, boxOf, turn, wrapDeg, num, DEG, pxOf, shifts, putLeg, putPart, offGround, notUnder, soleOf, ankleOf, edgeOf };

// ─── kinds that redraw their parts in a pose ───────────────────────────────────

/**
 * A long body (bodies/snake.js) is a chain of segments: front8 … front1, body, back1 … back6, tail. Turned one by one like stiff cards they would show
 * corners, gaps and a broken outline. So the whole chain is drawn as one bent band: a smooth line through the joints as they stand and one through the
 * joints as they are posed; every pixel beside the posed line is the one at the same place beside the standing line. Then the edge is drawn again as
 * thick as it was, as in sized(). Whole pixels, only colours that are there. A body that lies on itself (z = BAND_PILE) is no band, only what leaves it.
 * Each segment gets its piece of the band as its picture; where the band lies over itself, z decides as always. Nothing posed = nothing touched.
 */
const BAND = ["front8", "front7", "front6", "front5", "front4", "front3", "front2", "front1", "body", "back1", "back2", "back3", "back4", "back5", "back6", "tail"];
export const BAND_PILE = 4.05;
const bandCache = new WeakMap();

function bandOf(rig, pose, map) {
  const have = BAND.filter(id => map.has(id));
  if (!have.length) return;
  // turned or moved against each other at all? (all of them by the same whole pixels: the pictures are right as they are)
  const fk = forwardKinematics(rig, pose), rest = forwardKinematics(rig, {}), by = id => [fk[id].x - rest[id].x, fk[id].y - rest[id].y], whole = v => Math.abs(v - Math.round(v)) < 1e-6;
  const sized = id => { const v = pose && pose.size && pose.size[id]; return Boolean(v && (Math.round(num(v.w)) || Math.round(num(v.h)))); };
  const still = ids => { const o = by(ids[0]); return whole(o[0]) && whole(o[1]) && ids.every(id => { const q = by(id); return !wrapDeg(fk[id].angle) && !sized(id) && Math.abs(q[0] - o[0]) < 1e-6 && Math.abs(q[1] - o[1]) < 1e-6; }); };
  const head = map.get("head"), pile = map.has("body") && Math.abs(zOf(map.get("body").part) - BAND_PILE) < 1e-6;
  // the head and what hangs on it: where the line ends, not where rounding joint after joint got to
  if (head && fk.head) {
    const pv = pivotOf(head.part), fx = frac(pv.x), fy = frac(pv.y), dx = roundPx(fk.head.x - fx) + fx - head.P.x, dy = roundPx(fk.head.y - fy) + fy - head.P.y, on = new Set(["head"]);
    if (dx || dy) { for (let k = 0; k < 3; k++) for (const m of map.values()) if (on.has(m.part.parent)) on.add(m.id); for (const id of on) { const m = map.get(id); map.set(id, { ...m, P: { x: m.P.x + dx, y: m.P.y + dy }, x: m.x + dx, y: m.y + dy }); } }
  }
  const run = (ids, root) => {
    if (!ids.length || (still(ids) && (!root || !wrapDeg(fk[root].angle)))) return;
    const B = bandRest(rig, map, ids, root, rest), X = Math.round(fk[ids[0]].x), Y = Math.round(fk[ids[0]].y), at = B.stations.map(s => stationAt(s, fk, X, Y));
    // (another size across the way it goes = thicker or thinner there; along it the joints are farther apart, forwardKinematics did that)
    const fat = ids.map((id, i) => { const v = pose && pose.size && pose.size[id], p = map.get(id).part; if (!v) return 1; const k = B.upright[i] ? (p.w + Math.round(num(v.w))) / p.w : (p.h + Math.round(num(v.h))) / p.h; return Math.max(0.3, Math.min(3, k)); });
    const key = at.map(q => `${q.x.toFixed(2)},${q.y.toFixed(2)}`).join("|") + (root ? `~${wrapDeg(fk[root].angle).toFixed(1)}` : "") + fat.join();
    let pics = B.drawn.get(key);
    if (!pics) { pics = drawBand(B, at, fat, root ? wrapDeg(fk[root].angle) : 0); if (B.drawn.size > 160) B.drawn.delete(B.drawn.keys().next().value); B.drawn.set(key, pics); }
    for (const id of ids) {
      const m = map.get(id), pv = pivotOf(m.part), s = pics.get(id), fx = frac(pv.x), fy = frac(pv.y);
      map.set(id, { ...m, P: { x: roundPx(fk[id].x - fx) + fx, y: roundPx(fk[id].y - fy) + fy }, spr: s || NOTHING, x: s ? X + s.x : m.x, y: s ? Y + s.y : m.y });
    }
  };
  if (pile) { run(have.filter(id => id.startsWith("front")), "body"); run(have.filter(id => id.startsWith("back") || id === "tail"), "body"); }
  else run(have, null);
}
const NOTHING = { rgba: new Uint8ClampedArray(0), w: 0, h: 0, ox: 0, oy: 0, fx: 0, fy: 0 };
/** a place that is fixed to a part, in a pose; counted from the pixel (X, Y) */
const stationAt = (s, fk, X, Y) => { const [x, y] = turn(s.dx, s.dy, fk[s.id].angle); return { x: fk[s.id].x + x - X, y: fk[s.id].y + y - Y }; };

/** the line through some points: samples about half a pixel apart, the same number between two points for the standing and the posed line */
function bandLine(q, counts, before, after, t0 = null) {
  const n = q.length, len = i => Math.hypot(q[i + 1].x - q[i].x, q[i + 1].y - q[i].y) || 1e-6, dir = i => { const l = len(i); return { x: (q[i + 1].x - q[i].x) / l, y: (q[i + 1].y - q[i].y) / l }; };
  // which way it goes at every point: between the two sides, more like the shorter one; at the ends as if it went on bending
  const t = q.map((_, i) => { if (!i || i === n - 1) return null; const a = dir(i - 1), b = dir(i), u = len(i - 1), v = len(i); return { x: (a.x * v + b.x * u) / (u + v), y: (a.y * v + b.y * u) / (u + v) }; });
  const end = (d, m) => (m ? { x: 1.5 * d.x - 0.5 * m.x, y: 1.5 * d.y - 0.5 * m.y } : d);
  t[n - 1] = end(dir(n - 2), n > 2 ? t[n - 2] : null); t[0] = t0 || end(dir(0), t[1] || null);
  const X = [], Y = [], A = [], put = (x, y, dx, dy) => { X.push(x); Y.push(y); A.push(Math.atan2(dy, dx)); }, unit = v => { const l = Math.hypot(v.x, v.y) || 1; return { x: v.x / l, y: v.y / l }; };
  const s = unit(t[0]), e = unit(t[n - 1]);
  for (let k = before; k > 0; k--) put(q[0].x - s.x * k / 2, q[0].y - s.y * k / 2, s.x, s.y);
  for (let i = 0; i < n - 1; i++) {
    const l = len(i), a = q[i], b = q[i + 1], u = t[i], v = t[i + 1];
    for (let k = 0; k < counts[i] + (i === n - 2 ? 1 : 0); k++) {
      const f = k / counts[i], f2 = f * f, f3 = f2 * f, h1 = 2 * f3 - 3 * f2 + 1, h2 = f3 - 2 * f2 + f, h3 = 3 * f2 - 2 * f3, h4 = f3 - f2, g1 = 6 * f2 - 6 * f, g2 = 3 * f2 - 4 * f + 1, g4 = 3 * f2 - 2 * f;
      put(h1 * a.x + h2 * l * u.x + h3 * b.x + h4 * l * v.x, h1 * a.y + h2 * l * u.y + h3 * b.y + h4 * l * v.y, g1 * (a.x - b.x) / l + g2 * u.x + g4 * v.x, g1 * (a.y - b.y) / l + g2 * u.y + g4 * v.y);
    }
  }
  for (let k = 1; k <= after; k++) put(q[n - 1].x + e.x * k / 2, q[n - 1].y + e.y * k / 2, e.x, e.y);
  return { X, Y, A, n: X.length };
}

/** what doesn't change with the pose: the line as it stands, whose pixel is where beside it (kept as long as the pictures and joints are the same ones) */
function bandRest(rig, map, ids, root, rest) {
  const all = root ? [...ids, root] : ids, parts = all.map(id => map.get(id).part), headPart = map.get("head") && map.get("head").part, first = ids[0];
  const key = parts.concat(headPart || []).map(p => { const a = pivotOf(p), b = atOf(p); return `${p.id},${p.w},${p.h},${a.x},${a.y},${b.x},${b.y},${p.parent},${zOf(p)}`; }).join(";") + `|${rest[first].x},${rest[first].y}`;
  let kept = bandCache.get(parts[0].rgba);
  if (!kept) { kept = []; bandCache.set(parts[0].rgba, kept); }
  const had = kept.find(k => k.key === key && k.pics.length === parts.length && k.pics.every((r, i) => r === parts[i].rgba));
  if (had) return had;
  // ── the pictures where they stand, counted from the first joint ──
  const X0 = Math.round(rest[first].x), Y0 = Math.round(rest[first].y), tl = parts.map(p => { const pv = pivotOf(p); return { x: Math.round(rest[p.id].x - pv.x) - X0, y: Math.round(rest[p.id].y - pv.y) - Y0 }; });
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  parts.forEach((p, i) => { x0 = Math.min(x0, tl[i].x); y0 = Math.min(y0, tl[i].y); x1 = Math.max(x1, tl[i].x + p.w); y1 = Math.max(y1, tl[i].y + p.h); });
  x0--; y0--; x1++; y1++;
  const w = x1 - x0, h = y1 - y0, layer = parts.map((p, i) => { const k = keysCached(p.rgba, p.w, p.h), m = new Uint32Array(w * h); for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) if (k[y * p.w + x]) m[(y + tl[i].y - y0) * w + x + tl[i].x - x0] = k[y * p.w + x]; return m; });
  // ── the points the line goes through: the neck, every joint, the end of the tail ──
  const up = id => id.startsWith("front"), far = (id, from) => { // the pixel of a part farthest from a point, seen from its joint
    const i = all.indexOf(id), J = rest[id]; let best = null, bv = -1;
    for (let k = 0; k < w * h; k++) if (layer[i][k]) { const x = k % w + 0.5 + x0 + X0, y = Math.floor(k / w) + 0.5 + y0 + Y0, v = (x - from.x) ** 2 + (y - from.y) ** 2; if (v > bv) { bv = v; best = { id, dx: x - J.x, dy: y - J.y }; } }
    return best || { id, dx: 0, dy: 1 };
  }, stations = [], joint = id => ({ id, dx: 0, dy: 0 }), next = id => ids[ids.indexOf(id) + 1];
  const start = ids[0], last = ids[ids.length - 1];
  if (!root || up(start)) stations.push(headPart && headPart.parent === start && rest.head ? { id: start, dx: rest.head.x - rest[start].x, dy: rest.head.y - rest[start].y, head: true } : far(start, start === "body" && next(start) ? rest[next(start)] : rest[start]));
  for (const id of ids) {
    if (id !== "body" || root) { stations.push(joint(id)); continue; }
    // the joint of the middle one counts when it is on the way
    const a = stations[stations.length - 1], A = { x: rest[a.id].x + a.dx, y: rest[a.id].y + a.dy }, b = next(id) ? rest[next(id)] : null, J = rest[id];
    if (!b) { const d = Math.hypot(J.x - A.x, J.y - A.y), e = far(id, A); stations.push(d > 0.55 * Math.hypot(J.x + e.dx - A.x, J.y + e.dy - A.y) ? joint(id) : e); continue; }
    const l = Math.hypot(b.x - A.x, b.y - A.y) || 1, t = ((J.x - A.x) * (b.x - A.x) + (J.y - A.y) * (b.y - A.y)) / (l * l), off = Math.abs((J.x - A.x) * (b.y - A.y) - (J.y - A.y) * (b.x - A.x)) / l;
    if (t > 0.25 && t < 0.75 && off < 0.3 * l) stations.push(joint(id));
  }
  if (last !== "body" && !up(last)) stations.push(far(last, rest[last]));
  // (two points on one spot say nothing about a direction)
  const R = stations.map(s => ({ x: rest[s.id].x + s.dx - X0, y: rest[s.id].y + s.dy - Y0 })), keep = R.map((q, i) => i === 0 || Math.hypot(q.x - R[i - 1].x, q.y - R[i - 1].y) > 0.75), st = stations.filter((_, i) => keep[i]), Q = R.filter((_, i) => keep[i]);
  if (Q.length < 2) { st.push({ id: st[0].id, dx: st[0].dx - 1, dy: st[0].dy }); Q.push({ x: Q[0].x - 1, y: Q[0].y }); }
  const counts = Q.slice(1).map((q, i) => Math.max(2, Math.round(2 * Math.hypot(q.x - Q[i].x, q.y - Q[i].y)))), seg = [];
  // ── which segment every sample is in, and how far out its pixels are ──
  const rim = 2 * Math.max(3, Math.min(12, Math.round(Math.max(w, h) / 8))), line = bandLine(Q, counts, rim, rim);
  { const of = i => { const s = st[i], e = st[i + 1]; return s.head ? start : up(e.id) ? e.id : up(s.id) && e.id === "body" ? (next(s.id) || "body") : up(s.id) ? (next(s.id) || s.id) : s.id === "body" || e.id === "body" ? "body" : s.id; }; for (let k = 0; k < rim; k++) seg.push(ids.indexOf(start)); counts.forEach((c, i) => { const id = of(i); for (let k = 0; k < c; k++) seg.push(Math.max(0, ids.indexOf(id))); }); while (seg.length < line.n) seg.push(seg[seg.length - 1]); }
  const place = new Int16Array(ids.length * w * h).fill(-1), reach = new Float32Array(line.n);
  ids.forEach((id, p) => {
    const m = layer[p]; let lo = line.n, hi = -1;
    for (let i = 0; i < line.n; i++) if (Math.abs(seg[i] - p) <= 1) { lo = Math.min(lo, i); hi = i; }
    if (hi < 0) { lo = 0; hi = line.n - 1; }
    for (let k = 0; k < w * h; k++) if (m[k]) {
      const x = k % w + 0.5 + x0, y = Math.floor(k / w) + 0.5 + y0; let b = lo, bv = Infinity;
      for (let i = lo; i <= hi; i++) { const v = (line.X[i] - x) ** 2 + (line.Y[i] - y) ** 2 + (seg[i] === p ? 0 : 0.5); if (v < bv) { bv = v; b = i; } }
      place[p * w * h + k] = b; reach[b] = Math.max(reach[b], Math.sqrt(bv));
    }
  });
  let wide = reach.map((_, i) => { let v = 0; for (let k = Math.max(0, i - 8); k <= Math.min(line.n - 1, i + 8); k++) v = Math.max(v, reach[k]); return v ? v + 0.9 : 0; });
  // ── how far it goes to each side, without the steps of the pixels; what sticks out farther (legs, spikes) is copied as it is ──
  const solid = (x, y, i) => { const a = Math.floor(x - x0), b = Math.floor(y - y0); if (a < 0 || b < 0 || a >= w || b >= h) return false; for (let p = Math.max(0, seg[i] - 1); p <= Math.min(ids.length - 1, seg[i] + 1); p++) if (layer[p][b * w + a]) return true; return false; };
  const sides = [-1, 1].map(s => {
    const raw = new Float32Array(line.n);
    for (let i = 0; i < line.n; i++) { const nx = -Math.sin(line.A[i]) * s, ny = Math.cos(line.A[i]) * s; let d = 0; while (d <= wide[i] && solid(line.X[i] + nx * d, line.Y[i] + ny * d, i)) d += 0.25; raw[i] = Math.max(0, d - 0.125); }
    // (legs away: the middle value of a stretch longer than one of them is wide, then the mean)
    const mid = Float32Array.from(raw, (_, i) => { const k = Math.min(5 + Math.round(0.8 * raw[i]), i, line.n - 1 - i), q = [...raw.subarray(i - k, i + k + 1)].sort((a, b) => a - b); return Math.min(q[k], raw[i] > q[k] + 0.8 ? q[k] : Infinity); });
    return Float32Array.from(mid, (_, i) => { const k = Math.min(4 + Math.round(0.6 * mid[i]), i, line.n - 1 - i); let t = 0, n = 0; for (let j = -k; j <= k; j++) { const g = k + 1 - Math.abs(j); t += g * mid[i + j]; n += g; } return t / n; });
  });
  // (a pixel of unevenness is not a spike)
  const spur = new Uint8Array(ids.length * w * h), over = new Float32Array(w * h), owner = new Uint8Array(w * h);
  ids.forEach((id, p) => { for (let k = 0; k < w * h; k++) { const i = place[p * w * h + k]; if (i < 0) continue; const x = k % w + 0.5 + x0 - line.X[i], y = Math.floor(k / w) + 0.5 + y0 - line.Y[i], b = -Math.sin(line.A[i]) * x + Math.cos(line.A[i]) * y; if (i < rim || i >= line.n - rim) { const e = i < rim ? rim : line.n - rim - 1; if (Math.abs(b) < 1.1 * wide[e] + 0.8 || Math.abs(b) < 0.45 * Math.hypot(line.X[i] - line.X[e], line.Y[i] - line.Y[e])) continue; over[k] = Math.max(0.01, Math.abs(b) - sides[b < 0 ? 0 : 1][e]); owner[k] = p + 1; continue; } over[k] = Math.max(0.01, Math.hypot(x, y) - sides[b < 0 ? 0 : 1][i]); owner[k] = p + 1; } });
  const over0 = over.slice(), spikes = [];
  for (let s = 0; s < w * h; s++) if (over[s] > 0.4 && owner[s]) {
    const px = [s]; let most = over[s]; over[s] = -1;
    for (let a = 0; a < px.length; a++) for (let d = -1; d <= 1; d++) for (let e = -1; e <= 1; e++) { const j = px[a] + d * w + e; if (over[j] > 0.4) { most = Math.max(most, over[j]); over[j] = -1; px.push(j); } }
    if (most < Math.max(1.9, 0.16 * wide[place[(owner[s] - 1) * w * h + s]]) || px.length < 3) continue;
    // a leg or a spike is moved as it is, from where it sits; a fin along the back bends with it (1 = bends, 2 = moved)
    const of = j => place[(owner[j] - 1) * w * h + j], root0 = px.reduce((a, j) => (over0[j] < over0[a] ? j : a), px[0]), i = of(root0), foot = px.filter(j => over0[j] < over0[root0] + 1.3), span = (foot.length > 1 ? foot : px).map(of), small = Math.max(...span) - Math.min(...span) <= Math.max(14, 2.4 * wide[i]);
    for (const j of px) spur[(owner[j] - 1) * w * h + j] = small ? 2 : 1;
    if (small) spikes.push({ i, px: px.map(j => ({ p: owner[j] - 1, k: j, x: j % w + 0.5 + x0 - line.X[i], y: Math.floor(j / w) + 0.5 + y0 - line.Y[i] })) });
  }
  // (how far out to look for pixels: what is moved whole doesn't count, and it must not change faster than the way to the next place, or a pixel would
  // be beside two places at once)
  reach.fill(0);
  for (let p = 0; p < ids.length; p++) for (let k = 0; k < w * h; k++) { const i = place[p * w * h + k]; if (i >= 0 && spur[p * w * h + k] < 2) reach[i] = Math.max(reach[i], Math.hypot(k % w + 0.5 + x0 - line.X[i], Math.floor(k / w) + 0.5 + y0 - line.Y[i])); }
  wide = reach.map((_, i) => { let v = 0; for (let k = Math.max(0, i - 8); k <= Math.min(line.n - 1, i + 8); k++) v = Math.max(v, reach[k]); return v ? v + 0.9 : 0; });
  for (let i = 1; i < line.n; i++) if (wide[i]) wide[i] = Math.max(wide[i], wide[i - 1] - 0.4);
  for (let i = line.n - 2; i >= 0; i--) if (wide[i]) wide[i] = Math.max(wide[i], wide[i + 1] - 0.4);
  // ── the edge of the whole band as it stands (it doesn't end where the pile begins) ──
  const sum = new Uint8ClampedArray(w * h * 4), one = new Uint32Array(w * h);
  layer.map((m, i) => [m, zOf(parts[i])]).sort((a, b) => a[1] - b[1]).forEach(([m]) => { for (let k = 0; k < w * h; k++) if (m[k]) one[k] = m[k]; });
  sum.set(new Uint8ClampedArray(rgbaOf(one)));
  const upright = ids.map((_, p) => { let x = 0, y = 0; for (let i = 0; i < line.n; i++) if (seg[i] === p) { x += Math.abs(Math.cos(line.A[i])); y += Math.abs(Math.sin(line.A[i])); } return y > x; });
  const made = { key, pics: parts.map(p => p.rgba), ids, root, upright, stations: st, line, counts, rim, seg, wide, sides, spur, spikes, place, layer, w, h, x0, y0, edge: edgeOf(sum, w, h), drawn: new Map() };
  if (kept.length > 5) kept.shift();
  kept.push(made);
  return made;
}

/** the band along another line: at = the points of B.stations in the pose → Map(id → { rgba, w, h, x, y }) */
function drawBand(B, at, fat, baseTurn) {
  const { line: R, rim, seg, place, layer, w, h, x0, y0, ids, edge } = B, N = w * h;
  // (what comes out of a pile comes out of it the way it does when it stands)
  let t0 = null, P;
  if (B.root) {
    const flip = ids[0].startsWith("front"), q = flip ? at.slice().reverse() : at, i = flip ? R.n - 1 - rim : rim, a = R.A[i] + (flip ? Math.PI : 0) + baseTurn * DEG;
    t0 = { x: Math.cos(a), y: Math.sin(a) };
    P = bandLine(q, flip ? B.counts.slice().reverse() : B.counts, rim, rim, t0);
    if (flip) { P.X.reverse(); P.Y.reverse(); P.A = P.A.reverse().map(v => v + Math.PI); }
  } else P = bandLine(at, B.counts, rim, rim);
  const n = Math.min(P.n, R.n), cos = new Float64Array(n), sin = new Float64Array(n), flat = new Uint8Array(n), thick = new Float64Array(n), len = (l, i) => { const a = Math.max(0, i - 6), b = Math.min(n - 1, i + 6); let s = 0; for (let k = a; k < b; k++) s += Math.hypot(l.X[k + 1] - l.X[k], l.Y[k + 1] - l.Y[k]); return s || 1; };
  for (let i = 0; i < n; i++) {
    let a = P.A[i] - R.A[i]; a = Math.atan2(Math.sin(a), Math.cos(a));
    cos[i] = Math.cos(a); sin[i] = Math.sin(a); flat[i] = Math.abs(a) < 0.012 ? 1 : 0;
    // pulled longer it gets thinner, pushed together thicker
    thick[i] = fat[seg[i]] * Math.max(0.72, Math.min(1.35, Math.sqrt(len(R, i) / len(P, i))));
    if (Math.abs(thick[i] - 1) < 0.06) thick[i] = 1;
  }
  let X0 = Infinity, Y0 = Infinity, X1 = -Infinity, Y1 = -Infinity;
  for (let i = 0; i < n; i++) if (B.wide[i]) { const r = B.wide[i] * thick[i] + 1; X0 = Math.min(X0, P.X[i] - r); Y0 = Math.min(Y0, P.Y[i] - r); X1 = Math.max(X1, P.X[i] + r); Y1 = Math.max(Y1, P.Y[i] + r); }
  X0 = Math.floor(X0) - 1; Y0 = Math.floor(Y0) - 1;
  const W = Math.ceil(X1) + 2 - X0, H = Math.ceil(Y1) + 2 - Y0;
  if (!(W > 0 && H > 0 && W * H < 4e6)) return new Map();
  // ── beside which place of the line is a pixel? More than one where the band lies over itself ──
  const cell = new Int32Array(W * H).fill(-1), cx = [], ci = [], cd = [], cl = [], link = [];
  for (let i = 0; i < n; i++) {
    if (!B.wide[i]) continue;
    const r = B.wide[i] * thick[i], px = P.X[i] - X0, py = P.Y[i] - Y0, r2 = r * r;
    for (let y = Math.max(0, Math.floor(py - r)); y <= Math.min(H - 1, py + r); y++) for (let x = Math.max(0, Math.floor(px - r)); x <= Math.min(W - 1, px + r); x++) {
      const d = (x + 0.5 - px) ** 2 + (y + 0.5 - py) ** 2;
      if (d > r2) continue;
      const k = y * W + x, c = cell[k];
      if (c >= 0 && i - cl[c] <= 3) { cl[c] = i; if (d < cd[c] - 1e-9) { cd[c] = d; ci[c] = i; } }
      else { cell[k] = cx.length; cx.push(k); ci.push(i); cd.push(d); cl.push(i); link.push(c); }
    }
  }
  // ── the pixel at the same place beside the standing line ──
  const m = cx.length, from = new Int32Array(m).fill(-1), who = new Uint8Array(m), X = new Float32Array(m), Y = new Float32Array(m), on = new Uint8Array(m);
  const find = (x, y, i) => { // → part * N + pixel, −1 = nothing there
    const a = Math.floor(x - x0), b = Math.floor(y - y0);
    if (a < 0 || b < 0 || a >= w || b >= h) return -1;
    const k = b * w + a, s = seg[i], slack = i < rim || i >= n - rim ? 5 : 2 * B.wide[i] + 4;
    for (const p of [s, s - 1, s + 1]) if (p >= 0 && p < ids.length && layer[p][k] && Math.abs(place[p * N + k] - i) <= slack) return p * N + k;
    return -1;
  };
  for (let c = 0; c < m; c++) {
    const i = ci[c], k = cx[c], dx = k % W + 0.5 + X0 - P.X[i], dy = Math.floor(k / W) + 0.5 + Y0 - P.Y[i], C = cos[i], S = sin[i], f = 1 / thick[i], back = (x, y) => [R.X[i] + (C * x + S * y) * f, R.Y[i] + (C * y - S * x) * f];
    const [x, y] = back(dx, dy); X[c] = x; Y[c] = y;
    from[c] = find(x, y, i);
    // not turned here: exactly the old pixels. Else inside its two sides, and what sticks out of them when at least half of the pixel is in it
    if (flat[i] && thick[i] === 1) { on[c] = from[c] >= 0 && B.spur[from[c]] < 2 ? 1 : 0; continue; }
    const t = P.A[i], off = -Math.sin(t) * dx + Math.cos(t) * dy, side = B.sides[off < 0 ? 0 : 1][i], mid = i >= rim && i < n - rim;
    // (the nearest place of a line is straight across; what isn't belongs to another place)
    if (mid && Math.abs(Math.cos(t) * dx + Math.sin(t) * dy) > 1.6) continue;
    if (mid && Math.abs(off) <= side * thick[i]) { on[c] = 1; continue; }
    let in4 = 0; for (const [a, b] of QUARTERS) { const [u, v] = back(dx + a, dy + b); const q = find(u, v, i); if (q >= 0 && (mid ? B.spur[q] === 1 : B.spur[q] < 2)) in4++; }
    on[c] = in4 > 2 || (in4 === 2 && from[c] >= 0 && (mid ? B.spur[from[c]] === 1 : B.spur[from[c]] < 2)) ? 1 : 0;
  }
  // ── neighbours in the same sheet ──
  const near = (c, k) => { for (let q = cell[k]; q >= 0; q = link[q]) if (on[q] && Math.abs(ci[q] - ci[c]) <= 5 * B.wide[ci[c]] + 8) return q; return -1; };
  const four = [-1, 1, -W, W], eight = [...four, -W - 1, 1 - W, W - 1, W + 1], step = edge.corners ? eight : four, deep = new Uint8Array(m).fill(9);
  // (one pixel sticking out of an even edge, or missing in it)
  for (const round of [0, 1]) { const flip = []; for (let c = 0; c < m; c++) { const k = cx[c]; let s = 0; for (const d of eight) if (near(c, k + d) >= 0) s++; if (on[c] ? s <= 2 && from[c] >= 0 && edge.d[from[c] % N] > 1 : s >= 7) flip.push(c); } for (const c of flip) on[c] = on[c] ? 0 : 1; if (!flip.length) break; }
  const open = B.root ? openEnd(B, P, n, rim) : null;
  for (let d = 1; d <= edge.wide; d++) for (let c = 0; c < m; c++) if (on[c] && deep[c] === 9) {
    const k = cx[c];
    if (open && open(k % W + 0.5 + X0, Math.floor(k / W) + 0.5 + Y0)) continue;
    for (const s of step) { const q = near(c, k + s); if (q < 0 ? d === 1 : deep[q] < d) { deep[c] = d; break; } }
  }
  // ── colours: edge from the edge, inside from the inside, the nearest one ──
  const pick = (c, ok) => {
    const i = ci[c], f = from[c];
    if (f >= 0 && ok(f % N)) return f;
    let best = -1, bv = Infinity;
    for (let r = 0; r <= 5 && (best < 0 || r * r < 2 * bv); r++) for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a += Math.abs(b) === r ? 1 : Math.max(1, 2 * r)) {
      const q = find(X[c] + a, Y[c] + b, i);
      if (q < 0 || !ok(q % N)) continue;
      const u = q % N, v = (u % w + 0.5 + x0 - X[c]) ** 2 + (Math.floor(u / w) + 0.5 + y0 - Y[c]) ** 2;
      if (v < bv - 1e-9) { bv = v; best = q; }
    }
    return best;
  };
  const box = ids.map(() => [Infinity, Infinity, -1, -1]), src = new Int32Array(m).fill(-1);
  for (let c = 0; c < m; c++) if (on[c]) {
    const d = deep[c]; let q = pick(c, d <= edge.wide ? k => edge.d[k] === d : k => edge.d[k] > edge.wide);
    if (q < 0) q = pick(c, () => true);
    if (q < 0) { on[c] = 0; continue; }
    src[c] = q; who[c] = Math.floor(q / N);
    const b = box[who[c]], x = cx[c] % W, y = Math.floor(cx[c] / W);
    b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y);
  }
  // ── legs and spikes: whole, upright (or a quarter turn), where nothing of the body is ──
  const legs = [];
  for (const g of B.spikes) {
    const i = g.i, q = Math.round(Math.atan2(sin[i], cos[i]) / (Math.PI / 2)), C = [1, 0, -1, 0][(q + 4) % 4], S = [0, 1, 0, -1][(q + 4) % 4], by = pushed(g, i, cos, sin, thick, C, S), sx = P.X[i] + by.dx, sy = P.Y[i] + by.dy, fx = frac(R.X[i]), fy = frac(R.Y[i]), bx = Math.round(sx - fx) + fx, bY = Math.round(sy - fy) + fy;
    const own = k => { for (let c = cell[k]; c >= 0; c = link[c]) if (on[c] && Math.abs(ci[c] - i) <= 5 * B.wide[i] + 8) return true; return false; };
    const put = g.px.map(u => [u, Math.floor(bx + C * u.x - S * u.y + 1e-6) - X0, Math.floor(bY + S * u.x + C * u.y + 1e-6) - Y0]), l = Math.hypot(by.x, by.y) || 1;
    // (rounding must not tear it off: towards the body until it touches it)
    let step = 0; const there = (x, y) => x > 0 && y > 0 && x < W - 1 && y < H - 1, touches = k => put.some(([, x, y]) => { const a = x - Math.round(k * by.x / l), b = y - Math.round(k * by.y / l); return there(a, b) && (own(b * W + a) || four.some(d => own(b * W + a + d))); });
    while (step < 5 && !touches(step)) step++;
    if (step === 5) continue;
    for (const [u, px, py] of put) {
      const x = px - Math.round(step * by.x / l), y = py - Math.round(step * by.y / l);
      if (!there(x, y) || own(y * W + x)) continue;
      legs.push([u.p, x, y, u.k]);
      const b = box[u.p]; b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y);
    }
  }
  const out = new Map(), pics = box.map(b => (b[2] < 0 ? null : new Uint32Array((b[2] - b[0] + 1) * (b[3] - b[1] + 1))));
  for (let c = 0; c < m; c++) if (src[c] >= 0 && on[c]) { const p = who[c], b = box[p]; pics[p][(Math.floor(cx[c] / W) - b[1]) * (b[2] - b[0] + 1) + cx[c] % W - b[0]] = layer[p][src[c] % N]; }
  // ── a few pixels that hang on nothing are left out ──
  { const full = new Uint8Array(W * H); for (let c = 0; c < m; c++) if (src[c] >= 0 && on[c]) full[cx[c]] = 1; for (const [, x, y] of legs) full[y * W + x] = 1;
    const loose = []; let most = 0;
    for (let k = 0; k < W * H; k++) if (full[k] === 1) { const px = [k]; full[k] = 2; for (let a = 0; a < px.length; a++) for (const d of eight) if (full[px[a] + d] === 1) { full[px[a] + d] = 2; px.push(px[a] + d); } most = Math.max(most, px.length); if (px.length < 6) loose.push(...px); }
    if (most >= 24) for (const k of loose) { const x = k % W, y = Math.floor(k / W); pics.forEach((q, p) => { const b = box[p]; if (q && x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]) q[(y - b[1]) * (b[2] - b[0] + 1) + x - b[0]] = 0; }); for (let i = legs.length - 1; i >= 0; i--) if (legs[i][1] === x && legs[i][2] === y) legs.splice(i, 1); } }
  for (const [p, x, y, k] of legs) { const b = box[p], j = (y - b[1]) * (b[2] - b[0] + 1) + x - b[0]; if (!pics[p][j]) pics[p][j] = layer[p][k]; }
  ids.forEach((id, p) => { if (pics[p]) { const b = box[p]; out.set(id, { rgba: rgbaOf(pics[p]), w: b[2] - b[0] + 1, h: b[3] - b[1] + 1, ox: 0, oy: 0, fx: 0, fy: 0, x: X0 + b[0], y: Y0 + b[1] }); } });
  return out;
}
/** how far the foot of a spike goes because the body under it turned (it itself stays upright, or turns by quarters); x, y: where the foot is, from the line */
function pushed(g, i, cos, sin, thick, C, S) {
  let f = g.px[0]; for (const u of g.px) if (u.x * u.x + u.y * u.y < f.x * f.x + f.y * f.y) f = u;
  const x = (cos[i] * f.x - sin[i] * f.y) * thick[i], y = (sin[i] * f.x + cos[i] * f.y) * thick[i];
  return { x, y, dx: x - (C * f.x - S * f.y), dy: y - (S * f.x + C * f.y) };
}
const QUARTERS = [[-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25]];
/** is a point at the end of the band that comes out of the pile? There is no edge there */
function openEnd(B, P, n, rim) {
  const flip = B.ids[0].startsWith("front"), i = flip ? n - 1 - rim : rim, s = flip ? 1 : -1, r = B.wide[i] + 1, dx = Math.cos(P.A[i]) * s, dy = Math.sin(P.A[i]) * s;
  return (x, y) => { const u = x - P.X[i], v = y - P.Y[i]; return u * dx + v * dy > -1.2 && u * u + v * v < 4 * r * r; };
}

/** rig.body → (rig, pose, map of this placements() call): may put other pictures and places into the map, never changes the rig or its sprites */
// ─── legs as thin as a line (rig.body "spider") ────────────────────────────────

const limbCache = new WeakMap();
/**
 * A limb read across its line from the joint pv to its far end: for every row (a steep one) or column (a flat one) its pixels from edge to edge and how
 * far their middle is off the line. Lines before the joint and behind the end belong to it too. null = there is no such limb
 */
function limbLines(p, pv, end) {
  let m = limbCache.get(p.rgba);
  if (!m) { m = new Map(); limbCache.set(p.rgba, m); }
  const key = `${p.w}|${pv.x},${pv.y}|${end.x},${end.y}`, have = m.get(key);
  if (have !== undefined) return have;
  const { w, h } = p, src = keysCached(p.rgba, w, h), vx = end.x - pv.x, vy = end.y - pv.y, steep = Math.abs(vy) >= Math.abs(vx), n = steep ? h : w, across = steep ? w : h, at = (l, c) => (steep ? src[l * w + c] : src[c * w + l]);
  const main = steep ? vy : vx, slope = main ? (steep ? vx : vy) / main : 0, j0 = Math.floor(steep ? pv.y : pv.x), c0 = steep ? pv.x : pv.y, lines = [];
  for (let l = 0; l < n; l++) {
    let a = across, e = -1;
    for (let c = 0; c < across; c++) if (at(l, c)) { if (c < a) a = c; e = c; }
    if (e < a) { lines.push(null); continue; }
    const px = [];
    // (a missing pixel is filled, a real gap stays one)
    for (let c = a; c <= e; c++) px.push(at(l, c) || (at(l, c - 1) && at(l, c + 1)) || 0);
    lines.push({ px, off: (a + e + 1) / 2 - (c0 + (l - j0) * slope) });
  }
  const first = lines.findIndex(Boolean);
  let out = null;
  if (first >= 0) {
    // (a row without pixels: as the one before)
    for (let l = first + 1; l < n; l++) if (!lines[l]) lines[l] = lines[l - 1];
    let last = n - 1;
    const own = l => { for (let c = 0; c < across; c++) if (at(l, c)) return true; return false; };
    while (last > first && !own(last)) last--;
    // the steps of the line it was drawn with are no shape of the limb: the offsets smooth
    const off = lines.map((q, l) => { if (!q) return 0; let s = 0, k = 0; for (let d = -3; d <= 3; d++) { const r = l + d >= first && l + d <= last ? lines[l + d] : null; if (r) { s += (4 - Math.abs(d)) * r.off; k += 4 - Math.abs(d); } } return s / k; });
    const wide = lines.slice(first, last + 1).map(q => q.px.length).sort((a, b) => a - b);
    // what lies far before the joint or far behind the end is no limb along this line: such a part is turned like any other
    const e0 = Math.min(j0, j0 + Math.round(main)), e1 = Math.max(j0, j0 + Math.round(main)), most = 0.6 * Math.abs(main) + 2 * wide[wide.length >> 1] + 2;
    if (e0 - first <= most && last - e1 <= most) out = { steep, main, len: Math.hypot(vx, vy), j0, first, last, lines, off };
  }
  if (m.size > 200) m.clear();
  m.set(key, out);
  return out;
}
/** … drawn again from the pixel of its joint to the point (ux, uy) seen from there: rows or columns moved by whole pixels → like rotateSprite() */
function limbTo(L, pv, ux, uy) {
  const steep = Math.abs(uy) >= Math.abs(ux), main = steep ? uy : ux, M = Math.abs(main), dir = main < 0 ? -1 : 1, from = L.main < 0 ? -1 : 1, slope = main ? (steep ? ux : uy) / main : 0, long = Math.hypot(ux, uy);
  // which side of the limb is left: turned from row to column (or upside down) its pixels go the other way round
  const side = (st, v) => (st ? -Math.sign(v || 1) : Math.sign(v || 1)), flip = side(L.steep, L.main) !== side(steep, main) ? -1 : 1, thick = (Math.abs(L.main) / (L.len || 1)) / (long ? M / long : 1);
  const n = Math.max(0, Math.round(M)), N = Math.abs(Math.round(L.main)), cap0 = from > 0 ? L.j0 - L.first : L.last - L.j0, end = L.j0 + from * N, cap1 = Math.max(0, from > 0 ? L.last - end : end - L.first), rows = [];
  // (it always begins at its joint, where what it hangs on is, even when it is seen only farther down)
  for (let j = -Math.max(0, cap0); j <= n + cap1; j++) {
    const s = j <= 0 ? j : j >= n ? N + j - n : Math.round(j * N / n), l = clampTo(L.j0 + from * s, L.first, L.last), q = L.lines[l];
    if (!q) continue;
    const was = q.px.length, w = Math.max(1, Math.round(was * thick)), c = 0.5 + j * dir * slope + flip * L.off[l] * thick, a = Math.round(c - w / 2), px = [];
    // (the edges stay, pixels in the middle are left out or doubled)
    for (let i = 0; i < w; i++) { const k = w === was ? i : w < was ? (i < Math.ceil(w / 2) ? i : was - (w - i)) : i < Math.ceil(was / 2) ? i : i >= w - Math.floor(was / 2) ? was - (w - i) : (was - 1) >> 1; px.push(q.px[flip < 0 ? was - 1 - k : k]); }
    // every row touches the one before
    const b = rows.at(-1);
    let x0 = a;
    if (b) { while (x0 > b.a + b.px.length) { px.unshift(px[0]); x0--; } while (x0 + px.length < b.a) px.push(px.at(-1)); }
    rows.push({ j: j * dir, a: x0, px });
  }
  if (!rows.some(r => r.px.some(Boolean))) return { rgba: new Uint8ClampedArray(0), w: 0, h: 0, ox: 0, oy: 0, fx: frac(pv.x), fy: frac(pv.y) };
  const j0 = Math.min(...rows.map(r => r.j)), j1 = Math.max(...rows.map(r => r.j)), a0 = Math.min(...rows.map(r => r.a)), a1 = Math.max(...rows.map(r => r.a + r.px.length - 1)), w = (steep ? a1 - a0 : j1 - j0) + 1, h = (steep ? j1 - j0 : a1 - a0) + 1, out = new Uint32Array(w * h);
  for (const r of rows) r.px.forEach((k, i) => { if (!k) return; const x = steep ? r.a + i - a0 : r.j - j0, y = steep ? r.j - j0 : r.a + i - a0; out[y * w + x] = k; });
  return { rgba: rgbaOf(out), w, h, ox: steep ? a0 : j0, oy: steep ? j0 : a0, fx: frac(pv.x), fy: frac(pv.y) };
}
const clampTo = (v, a, b) => Math.max(a, Math.min(b, v));

/** the far end of the lower half of a leg: the pixel farthest from its joint, in the part's own pixels */
const endCache = new WeakMap();
function endOf(p) {
  const pv = pivotOf(p), key = `${p.w}|${pv.x},${pv.y}`, had = endCache.get(p.rgba);
  if (had && had.key === key) return had.end;
  const src = keysCached(p.rgba, p.w, p.h), end = { x: pv.x, y: pv.y };
  let best = -1;
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) if (src[y * p.w + x]) { const d = (x + 0.5 - pv.x) ** 2 + (y + 0.5 - pv.y) ** 2; if (d > best) { best = d; end.x = x + frac(pv.x); end.y = y + frac(pv.y); } }
  endCache.set(p.rgba, { key, end });
  return end;
}

const thickCache = new WeakMap();
/** how wide a limb is along its line from pv to end */
function thickOf(p, pv, end) {
  let m = thickCache.get(p.rgba); if (m === undefined) { m = 0; for (const k of keysCached(p.rgba, p.w, p.h)) if (k) m++; thickCache.set(p.rgba, m); }
  return m / Math.max(1, Math.hypot(end.x - pv.x, end.y - pv.y));
}
/** a thick limb turned like any other part, and a bit longer or shorter along its line so that it ends where the next one begins */
function limbTurned(p, pv, end, ux, uy, angle, thick) {
  const vx = end.x - pv.x, vy = end.y - pv.y, lv = Math.hypot(vx, vy), lu = Math.hypot(ux, uy), f = clampTo(lu / (lv || 1), 0.7, 1.4);
  // (hip and knee nearly in one place: there is no line)
  if (lv < 0.4 * thick || lu < 1 || Math.abs(lu - lv) < 0.75) return rotateSprite(p.rgba, p.w, p.h, angle, pv);
  let m = limbCache.get(p.rgba); if (!m) { m = new Map(); limbCache.set(p.rgba, m); }
  const key = `t|${p.w}|${pv.x},${pv.y}|${end.x},${end.y}|${Math.round(ux * 8)},${Math.round(uy * 8)}`, have = m.get(key);
  if (have) return have;
  // along the limb v → u · f, across it only turned
  const ax = vx / lv, ay = vy / lv, bx = ux / lu, by = uy / lu, A = ax * bx * f + ay * by, C = ay * bx * f - ax * by, E = ax * by * f - ay * bx, F = ay * by * f + ax * bx, det = A * F - C * E, fx = frac(pv.x), fy = frac(pv.y);
  const inv = [F / det, -E / det, -C / det, A / det, 0, 0]; inv[4] = pv.x - inv[0] * fx - inv[2] * fy; inv[5] = pv.y - inv[1] * fx - inv[3] * fy;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of [[0, 0], [p.w, 0], [0, p.h], [p.w, p.h]]) { const X = fx + A * (x - pv.x) + C * (y - pv.y), Y = fy + E * (x - pv.x) + F * (y - pv.y); x0 = Math.min(x0, X); x1 = Math.max(x1, X); y0 = Math.min(y0, Y); y1 = Math.max(y1, Y); }
  const X0 = Math.floor(x0) - 1, Y0 = Math.floor(y0) - 1, cr = cropKeys(majoritySample(upscaled(p.rgba, p.w, p.h), inv, X0, Y0, Math.ceil(x1) + 1 - X0, Math.ceil(y1) + 1 - Y0), Math.ceil(x1) + 1 - X0, Math.ceil(y1) + 1 - Y0);
  const out = cr ? { rgba: rgbaOf(cr.keys), w: cr.w, h: cr.h, ox: X0 + cr.x, oy: Y0 + cr.y, fx, fy } : { rgba: new Uint8ClampedArray(0), w: 0, h: 0, ox: 0, oy: 0, fx, fy };
  if (m.size > 200) m.clear();
  m.set(key, out);
  return out;
}

const THIN = /^(leg\d_(upper|lower)|arm)_(front|back)$/;
/**
 * The legs of a spider in a pose: one or two pixels wide they fall to pieces when they are turned, so their rows are moved along the line from joint to
 * joint instead. The upper half always ends where the lower one begins, so a knee never opens. As it stands nothing is touched.
 */
function thinLegs(rig, pose, map) {
  const kid = new Map(), posed = Boolean(pose) && [pose.rot, pose.shift, pose.size, pose.bend].some(o => o && Object.keys(o).length);
  // (its own next piece: another leg may hang on it too)
  for (const m of map.values()) { const up = m.part.parent; if (up && THIN.test(up) && m.id === up.replace("upper", "lower").replace("arm", "claw") && m.id !== up) kid.set(up, m); }
  for (const m of map.values()) {
    const own = pose && ((pose.size && pose.size[m.id]) || (pose.bend && pose.bend[m.id]));
    if (own || !LIMB.test(m.id)) continue;
    const p = posed ? whole(m.part) : m.part, pv = pivotOf(p);
    if (!THIN.test(m.id)) { if (m.spr.w && /^(feelers|jaws)$/.test(m.id) && m.angle % 90 && allThin(p)) m.spr = turnedThin(p, pv, m.angle); else if (p !== m.part) m.spr = rotateSprite(p.rgba, p.w, p.h, m.angle, pv); else continue; Object.assign(m, placeSprite(m.spr, m.P)); continue; }
    const k = kid.get(m.id), end = k ? atOf(k.part) : endOf(p), [tx, ty] = turn(end.x - pv.x, end.y - pv.y, m.angle), ux = k ? k.P.x - m.P.x : tx, uy = k ? k.P.y - m.P.y : ty;
    if (Math.abs(ux - end.x + pv.x) < 0.5 && Math.abs(uy - end.y + pv.y) < 0.5) { if (m.angle || p !== m.part) { m.spr = rotateSprite(p.rgba, p.w, p.h, 0, pv); Object.assign(m, placeSprite(m.spr, m.P)); } continue; }
    const thick = thickOf(p, pv, end), L = thick < 4.5 ? limbLines(p, pv, end) : null;
    m.spr = L ? limbTo(L, pv, ux, uy) : k ? limbTurned(p, pv, end, ux, uy, m.angle, thick) : rotateSprite(p.rgba, p.w, p.h, m.angle, pv);
    Object.assign(m, placeSprite(m.spr, m.P));
  }
  if (!posed) return;
  for (const id of ["abdomen", "head"]) { const m = map.get(id), on = TRUNK.filter(q => q !== id).map(q => map.get(q)).filter(q => q && q.spr.w); if (m && m.spr.w && on.length) joinedTo(m, on); }
  const trunk = mainTrunk(TRUNK.map(id => map.get(id)).filter(m => m && m.spr.w));
  for (const m of map.values()) if (LIMB.test(m.id)) { const to = map.get(m.part.parent); if (to && to.spr.w && m.spr.w) joinedTo(m, TRUNK.includes(to.id) ? trunk : [to]); }
}
const inkAt = (q, x, y) => x >= q.x && y >= q.y && x < q.x + q.spr.w && y < q.y + q.spr.h && q.spr.rgba[((y - q.y) * q.spr.w + x - q.x) * 4 + 3] >= 128, pieceCache = new WeakMap();
/** body, hind body and head as they are drawn, without stray pieces that touch nothing else of them: no limb is joined to those */
function mainTrunk(list) {
  const of = list.map(m => { let p = pieceCache.get(m.spr.rgba); if (!p) { p = pieces8(keysOf(m.spr.rgba, m.spr.w * m.spr.h), m.spr.w, m.spr.h); pieceCache.set(m.spr.rgba, p); } return p; }), most = Math.max(0, ...of.flat().map(p => p.length));
  return list.map((m, k) => {
    const off = of[k].filter(p => p.length < 0.1 * most && !p.some(i => { const x = m.x + i % m.spr.w, y = m.y + Math.floor(i / m.spr.w); return list.some((q, n) => n !== k && [-1, 0, 1].some(j => [-1, 0, 1].some(e => inkAt(q, x + e, y + j)))); }));
    if (!off.length) return m;
    const rgba = m.spr.rgba.slice(); for (const p of off) for (const i of p) rgba[i * 4 + 3] = 0;
    return { ...m, spr: { ...m.spr, rgba } };
  });
}
/** the pieces of a picture of colour keys (corners count): [[pixel, …], …] */
function pieces8(src, w, h) {
  const done = new Uint8Array(w * h), list = [];
  for (let s = 0; s < w * h; s++) if (src[s] && !done[s]) { const px = [s]; done[s] = 1; for (let a = 0; a < px.length; a++) { const x = px[a] % w, y = (px[a] / w) | 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const X = x + i, Y = y + j, q = Y * w + X; if (X >= 0 && Y >= 0 && X < w && Y < h && src[q] && !done[q]) { done[q] = 1; px.push(q); } } } list.push(px); }
  return list;
}
const wholeCache = new WeakMap();
/** a limb in one piece: what is seen of it on both sides of something in front of it is joined, single pixels are left out → the part itself, or one like it */
function whole(p) {
  const had = wholeCache.get(p.rgba);
  if (had && had.w === p.w) return had.rgba === p.rgba ? p : { ...p, rgba: had.rgba };
  const { w, h } = p, src = keysCached(p.rgba, w, h), list = pieces8(src, w, h);
  let rgba = p.rgba;
  if (list.length > 1) {
    list.sort((a, b) => b.length - a.length);
    const out = src.slice(), all = list.reduce((a, l) => a + l.length, 0), main = list[0].slice(), r = Math.max(0.5, Math.min(2.5, 0.22 * all / Math.max(1, Math.hypot(w, h))));
    for (const px of list.slice(1)) {
      if (px.length < Math.max(3, 0.04 * all) && !/^feelers|^jaws/.test(p.id)) { for (const i of px) out[i] = 0; continue; }
      let best = Infinity, a = 0, b = 0;
      for (const i of px) for (const j of main) { const d = (i % w - j % w) ** 2 + (((i / w) | 0) - ((j / w) | 0)) ** 2; if (d < best) { best = d; a = i; b = j; } }
      const n = Math.max(1, Math.abs(a % w - b % w), Math.abs(((a / w) | 0) - ((b / w) | 0))), e = Math.ceil(r);
      if (!/^feelers|^jaws/.test(p.id)) for (let t = 0; t <= n; t++) { const x = a % w + (b % w - a % w) * t / n, y = ((a / w) | 0) + (((b / w) | 0) - ((a / w) | 0)) * t / n; for (let j = -e; j <= e; j++) for (let i = -e; i <= e; i++) { const X = Math.round(x) + i, Y = Math.round(y) + j; if (Math.hypot(i, j) <= r + 0.01 && X >= 0 && Y >= 0 && X < w && Y < h && !out[Y * w + X]) out[Y * w + X] = src[t * 2 < n ? a : b]; } }
      main.push(...px);
    }
    rgba = rgbaOf(out);
  }
  wholeCache.set(p.rgba, { rgba, w });
  return rgba === p.rgba ? p : { ...p, rgba };
}
const LIMB = /^(leg|arm|claw|finger|tail|sting|feelers|jaws)/, TRUNK = ["body", "abdomen", "head"], fineCache = new WeakMap();
/** nothing but lines: hardly a pixel with one on every side */
function allThin(p) {
  if (fineCache.has(p.rgba)) return fineCache.get(p.rgba);
  const s = keysCached(p.rgba, p.w, p.h); let n = 0, full = 0;
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) if (s[y * p.w + x]) { n++; if (x && y && x < p.w - 1 && y < p.h - 1 && s[y * p.w + x - 1] && s[y * p.w + x + 1] && s[(y - 1) * p.w + x] && s[(y + 1) * p.w + x]) full++; }
  fineCache.set(p.rgba, full < 0.12 * n);
  return full < 0.12 * n;
}
/** thin lines turned pixel by pixel: what touched goes on touching → like rotateSprite() */
function turnedThin(p, pv, angle) {
  let m = limbCache.get(p.rgba); if (!m) { m = new Map(); limbCache.set(p.rgba, m); }
  const key = `f|${p.w}|${pv.x},${pv.y}|${angleKey(angle)}`, have = m.get(key);
  if (have) return have;
  const s = keysCached(p.rgba, p.w, p.h), fx = frac(pv.x), fy = frac(pv.y), at = (x, y) => { const [vx, vy] = turn(x + 0.5 - pv.x, y + 0.5 - pv.y, angle); return [Math.floor(fx + vx + 1e-7), Math.floor(fy + vy + 1e-7)]; }, pts = [];
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
    const k = s[y * p.w + x]; if (!k) continue;
    const a = at(x, y); pts.push([...a, k]);
    for (const [i, j] of [[1, 0], [0, 1], [1, 1], [-1, 1]]) if (x + i >= 0 && x + i < p.w && y + j < p.h && s[(y + j) * p.w + x + i]) { const b = at(x + i, y + j); if (Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])) > 1) pts.push([Math.round((a[0] + b[0]) / 2), Math.round((a[1] + b[1]) / 2), k]); }
  }
  const x0 = Math.min(...pts.map(q => q[0])), y0 = Math.min(...pts.map(q => q[1])), w = Math.max(...pts.map(q => q[0])) - x0 + 1, h = Math.max(...pts.map(q => q[1])) - y0 + 1, out = new Uint32Array(w * h);
  for (const [x, y, k] of pts) out[(y - y0) * w + x - x0] = k;
  const r = { rgba: rgbaOf(out), w, h, ox: x0, oy: y0, fx, fy };
  if (m.size > 200) m.clear();
  m.set(key, r);
  return r;
}
/** a limb that came off what it hangs on when both were turned and moved by whole pixels goes on until it touches it, in its own colours */
function joinedTo(m, on) {
  const ink = inkAt, there = (x, y) => on.some(q => ink(q, x, y)), X = Math.floor(m.P.x), Y = Math.floor(m.P.y), { w, h, rgba } = m.spr;
  // (well inside both: nothing to do)
  if ([[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].every(([i, j]) => ink(m, X + i, Y + j) && there(X + i, Y + j))) return;
  let n = 0, touch = 0, a = null, b = null, best = Infinity;
  for (let y = m.y; y < m.y + h; y++) for (let x = m.x; x < m.x + w; x++) if (ink(m, x, y)) {
    n++;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (there(x + i, y + j)) { touch++; i = j = 2; }
    const d = (x - X) ** 2 + (y - Y) ** 2; if (d < best) { best = d; a = [x, y]; }
  }
  const wide = n / Math.max(1, 0.8 * Math.hypot(w, h)), need = Math.max(1, 0.45 * wide);
  if (!n || touch >= need) return;
  best = Infinity;
  for (const to of on) for (let y = to.y; y < to.y + to.spr.h; y++) for (let x = to.x; x < to.x + to.spr.w; x++) if (ink(to, x, y)) { const d = (x - a[0]) ** 2 + (y - a[1]) ** 2 + 0.2 * ((x - X) ** 2 + (y - Y) ** 2); if (d < best) { best = d; b = [x, y]; } }
  if (!b) return;
  // the pixel of the limb nearest to that one, and the colour it has most around there
  best = Infinity;
  for (let y = m.y; y < m.y + h; y++) for (let x = m.x; x < m.x + w; x++) if (ink(m, x, y)) { const d = (x - b[0]) ** 2 + (y - b[1]) ** 2; if (d < best) { best = d; a = [x, y]; } }
  const src = keysOf(rgba, w * h), c = new Map(), r = Math.max(1, Math.round(0.5 * wide));
  for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (ink(m, a[0] + x, a[1] + y)) { const k = src[(a[1] + y - m.y) * w + a[0] + x - m.x]; c.set(k, (c.get(k) || 0) + 1); }
  // (not its outline, when it has another colour: that would be a black thread)
  const all = new Map(), light = v => 0.3 * (v & 255) + 0.59 * ((v >>> 8) & 255) + 0.11 * ((v >>> 16) & 255);
  for (const v of src) if (v) all.set(v, (all.get(v) || 0) + 1);
  const dark = Math.min(...[...all.keys()].map(light)), inner = [...all].filter(([v, m]) => light(v) > dark + 12 && m >= 0.1 * n).sort((p, q) => q[1] - p[1])[0];
  let k = [...c].sort((p, q) => q[1] - p[1])[0][0];
  if (inner && light(k) <= dark + 12) k = inner[0];
  const R = need > 1 ? need / 2 : 0.5, e = Math.ceil(R), x0 = Math.min(m.x, b[0] - e), y0 = Math.min(m.y, b[1] - e), x1 = Math.max(m.x + w - 1, b[0] + e), y1 = Math.max(m.y + h - 1, b[1] + e), W = x1 - x0 + 1, H = y1 - y0 + 1, out = new Uint32Array(W * H);
  const steps = Math.max(1, Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]));
  for (let t = 0; t <= steps; t++) { const x = a[0] + (b[0] - a[0]) * t / steps, y = a[1] + (b[1] - a[1]) * t / steps; for (let j = -e; j <= e; j++) for (let i = -e; i <= e; i++) if ((Math.hypot(i, j) <= R || (!i && !j)) && Math.round(y) + j <= Math.max(m.y + h - 1, b[1])) { const u = Math.round(x) + i - x0, v = Math.round(y) + j - y0; if (u >= 0 && v >= 0 && u < W && v < H) out[v * W + u] = k; } }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (src[y * w + x]) out[(y + m.y - y0) * W + x + m.x - x0] = src[y * w + x];
  const cr = cropKeys(out, W, H);
  m.spr = { ...m.spr, rgba: rgbaOf(cr.keys), w: cr.w, h: cr.h, ox: m.spr.ox + x0 + cr.x - m.x, oy: m.spr.oy + y0 + cr.y - m.y }; m.x = x0 + cr.x; m.y = y0 + cr.y;
}

const SHAPERS = { __proto__: null, snake: bandOf, spider: thinLegs };
/** for shared/bodies/spider.js: where the far end of a leg is, and the legs drawn into a map like the one of placements() */
export const limbTools = { endOf, draw: thinLegs };

// ─── neck, tail and wings of a dragon (rig.body "dragon") ──────────────────────

/**
 * Long and wide parts that are turned one by one look like cards on pins and show the ground between them. So (only pictures and places of this one placements() call):
 * - the neck and the tail are one bent band each, from the trunk to the head or to the end, drawn by the code of the long bodies above (its names for the segments are used for it);
 * - the outer half of a wing (the fingers with the skin between them) opens and shuts like a fan: where it meets the arm it goes with the arm, its leading edge goes where the pose turns it,
 *   everything between them in proportion.
 * As it stands nothing is touched.
 */
const SOFT_CHAINS = [{ root: "chest", ids: ["neck_top", "neck"], as: ["front2", "front1"], end: "head" }, { root: "body", ids: ["tail", "tail_mid", "tail_tip"], as: ["back1", "back2", "tail"], end: null }];
function softParts(rig, pose, map) {
  const drawn = new Set();
  if (pose && [pose.rot, pose.shift, pose.size].some(o => o && Object.keys(o).length)) {
    const fk = forwardKinematics(rig, pose), rest = forwardKinematics(rig, {});
    for (const c of SOFT_CHAINS) softChain(c, pose, map, fk, rest, drawn);
    for (const s of ["front", "back"]) { const m = map.get(`wing_${s}_tip`), q = m && map.get(m.part.parent); if (q && q.id === `wing_${s}` && m.part.w * m.part.h > 1 && q.part.w * q.part.h > 1 && fanned(m, q, pose)) drawn.add(m.id); }
  }
  // placements() left these to us (LATE): what isn't drawn here is turned the way every other part is
  for (const id of LATE.dragon) { const m = map.get(id); if (m && !drawn.has(id)) { const p = m.part, pic = m.form || (pose && pose.bend && pose.bend[id] ? bent(p, pose.bend[id]) : null); m.spr = pic ? rotateSprite(pic.rgba, pic.w, pic.h, m.angle, pic.pivot) : rotateSprite(p.rgba, p.w, p.h, m.angle, pivotOf(p)); Object.assign(m, placeSprite(m.spr, m.P)); } }
}

function softChain({ root, ids, as, end, free }, pose, map, fk, rest, drawn) {
  // (from the trunk on, as far as there is a piece on the piece before it)
  const line = end ? ids.slice().reverse() : ids, have = [];
  for (const id of line) { const m = map.get(id); if (!m || m.part.parent !== (have.at(-1) || root) || m.part.w * m.part.h <= 1) break; have.push(id); }
  const R = map.get(root), h = end && map.get(end), top = h && h.part.parent === have.at(-1) ? h : null;
  if (!R || !have.length || (end && !top)) return;
  const still = id => !wrapDeg(fk[id].angle) && Math.abs(fk[id].x - rest[id].x - fk[have[0]].x + rest[have[0]].x) < 1e-6 && Math.abs(fk[id].y - rest[id].y - fk[have[0]].y + rest[have[0]].y) < 1e-6;
  if (!wrapDeg(fk[root].angle) && have.every(still) && (!top || still(end))) return;
  const name = new Map([[root, "body"], ...have.map(id => [id, as[ids.indexOf(id)]]), ...(top ? [[end, "head"]] : [])]), run = ids.filter(id => have.includes(id)).map(id => name.get(id));
  // (counted from where the trunk is drawn, which is on whole pixels)
  const ox = R.P.x - fk[root].x, oy = R.P.y - fk[root].y, asMap = new Map(), at = {}, was = {};
  for (const [id, n] of name) { const m = map.get(id); asMap.set(n, { ...m, id: n, part: { ...m.part, id: n, parent: name.get(m.part.parent) || null } }); at[n] = { x: fk[id].x + ox, y: fk[id].y + oy, angle: fk[id].angle }; was[n] = rest[id]; }
  // (it comes out of the trunk the way it was drawn; bent far it gives way there too, or the bend would be a knot)
  const base = wrapDeg(fk[root].angle + (free || 0.6) * wrapDeg(fk[have[0]].angle - fk[root].angle)), B = bandRest(null, asMap, run, "body", was), X = Math.round(at[run[0]].x), Y = Math.round(at[run[0]].y), q = B.stations.map(s => stationAt(s, at, X, Y));
  // (another size across the way it goes = thicker or thinner there, as in bandOf)
  const fat = run.map((n, i) => { const p = asMap.get(n).part, v = pose.size && pose.size[ids[as.indexOf(n)]]; return v ? Math.max(0.3, Math.min(3, B.upright[i] ? (p.w + Math.round(num(v.w))) / p.w : (p.h + Math.round(num(v.h))) / p.h)) : 1; }), key = q.map(p => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join("|") + `~${base.toFixed(1)}~${fat.map(v => v.toFixed(2)).join()}`;
  let pics = B.drawn.get(key);
  if (!pics) { pics = drawBand(B, q, fat, base); if (B.drawn.size > 160) B.drawn.delete(B.drawn.keys().next().value); B.drawn.set(key, pics); }
  // (bent over so far that its lower end would be seen it comes out from behind the trunk)
  const under = Math.abs(wrapDeg(fk[have[0]].angle - fk[root].angle)) > 115;
  for (const id of have) {
    const m = map.get(id), s = pics.get(name.get(id)), pv = pivotOf(m.part), fx = frac(pv.x), fy = frac(pv.y), t = at[name.get(id)];
    map.set(id, { ...m, ...(under ? { z: Math.min(m.z, R.z - 0.01 * (1 + have.indexOf(id))) } : {}), P: { x: roundPx(t.x - fx) + fx, y: roundPx(t.y - fy) + fy }, spr: s || NOTHING, x: s ? X + s.x : m.x, y: s ? Y + s.y : m.y });
    if (s) drawn.add(id);   // (not a pixel of it in the band: turned as usual)
  }
  if (!top) return;
  // the head and what hangs on it: where the line ends, not where rounding joint after joint got to
  const pv = pivotOf(top.part), fx = frac(pv.x), fy = frac(pv.y), dx = roundPx(at.head.x - fx) + fx - top.P.x, dy = roundPx(at.head.y - fy) + fy - top.P.y, on = new Set([end]);
  if (dx || dy) { for (let k = 0; k < 3; k++) for (const m of map.values()) if (on.has(m.part.parent)) on.add(m.id); for (const id of on) { const m = map.get(id); map.set(id, { ...m, P: { x: m.P.x + dx, y: m.P.y + dy }, x: m.x + dx, y: m.y + dy }); } }
}

const fanCache = new WeakMap(), FAN = 4;
/**
 * The leading edge of the outer half of a wing, seen from its joint: where its pixels are furthest away, but not back along the arm (feathers hang from all of it). root: the way to the root of the wing.
 * → { x, y: the end of it, dir (radians), most: how far any pixel is }
 */
function fanLead(p, root) {
  const pv = pivotOf(p), src = keysCached(p.rgba, p.w, p.h), back = Math.atan2(root.y, root.x), all = [], open = [];
  for (let i = 0; i < p.w * p.h; i++) if (src[i]) { const x = i % p.w + 0.5 - pv.x, y = Math.floor(i / p.w) + 0.5 - pv.y, v = [Math.hypot(x, y), x, y], a = Math.atan2(y, x) - back; all.push(v); if (Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) > 0.8) open.push(v); }
  const l = Math.hypot(root.x, root.y) > 1 && open.length > 0.1 * all.length ? open : all, few = l.sort((a, b) => b[0] - a[0]).slice(0, Math.max(1, Math.ceil(0.03 * l.length))), x = few.reduce((s, f) => s + f[1], 0) / Math.max(1, few.length), y = few.reduce((s, f) => s + f[2], 0) / Math.max(1, few.length);
  return { x, y, dir: Math.atan2(y, x), most: all.reduce((m, v) => Math.max(m, v[0]), 1) };
}
/** what doesn't change with the pose: every quarter pixel of the outer wing seen from its joint: where it is, and how far it is from the arm (0) to the leading edge (1) */
function fanRest(p, q) {
  const pv = pivotOf(p), at = atOf(p), key = `${p.w},${p.h},${pv.x},${pv.y},${at.x},${at.y},${q.w},${q.h}`, had = fanCache.get(p.rgba);
  if (had && had.key === key && had.q === q.rgba) return had;
  const { w, h } = p, src = keysCached(p.rgba, w, h), arm = keysCached(q.rgba, q.w, q.h), over = (x, y) => { const a = Math.floor(x + 0.5 - pv.x + at.x), b = Math.floor(y + 0.5 - pv.y + at.y); return a >= 0 && b >= 0 && a < q.w && b < q.h && arm[b * q.w + a] !== 0; };
  const qv = pivotOf(q), { dir: lead, most } = fanLead(p, { x: qv.x - at.x, y: qv.y - at.y });
  const off = (x, y) => { const a = Math.atan2(y, x) - lead; return Math.atan2(Math.sin(a), Math.cos(a)); };
  // the seam, on both sides of it: its direction at every distance from the joint
  const n = Math.ceil(most) + 2, seam = [-1, 1].map(() => ({ s: new Float64Array(n), k: new Float64Array(n) }));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (src[y * w + x] && !over(x, y) && (over(x - 1, y) || over(x + 1, y) || over(x, y - 1) || over(x, y + 1))) { const a = off(x + 0.5 - pv.x, y + 0.5 - pv.y), r = Math.round(Math.hypot(x + 0.5 - pv.x, y + 0.5 - pv.y)), t = seam[a < 0 ? 0 : 1]; t.s[r] += Math.abs(a); t.k[r]++; }
  const sides = seam.map(({ s, k }) => {
    const there = k.reduce((c, v) => c + (v ? 1 : 0), 0);
    if (there < Math.max(2, 0.2 * most)) return null;
    const out = new Float64Array(n); let last = -1;
    for (let r = 0; r < n; r++) if (k[r]) { out[r] = s[r] / k[r]; for (let j = last + 1; j < r; j++) out[j] = last < 0 ? out[r] : out[last] + (out[r] - out[last]) * (j - last) / (r - last); last = r; }
    for (let j = last + 1; j < n; j++) out[j] = out[last];
    return Float64Array.from(out, (_, r) => { let t = 0, c = 0; for (let j = Math.max(0, r - 3); j <= Math.min(n - 1, r + 3); j++) { t += out[j]; c++; } return Math.max(0.2, t / c); });
  });
  let k = src, cw = w, ch = h; for (let z = 1; z < FAN; z *= 2) { k = scale2x(k, cw, ch); cw *= 2; ch *= 2; }
  const e = edgeOf(p.rgba, w, h), X = [], Y = [], G = [], K = [], E = [];
  for (let y = -FAN; y < ch + FAN; y++) for (let x = -FAN; x < cw + FAN; x++) {
    const px = (x + 0.5) / FAN - pv.x, py = (y + 0.5) / FAN - pv.y, inside = x >= 0 && y >= 0 && x < cw && y < ch, c = inside ? k[y * cw + x] : 0;
    // (of what is empty only the rim is needed)
    if (!c) { let by = false; for (let b = -FAN; b <= FAN && !by; b += FAN) for (let a = -FAN; a <= FAN && !by; a += FAN) { const u = x + a, v = y + b; by = u >= 0 && v >= 0 && u < cw && v < ch && k[v * cw + u] !== 0; } if (!by) continue; }
    const a = off(px, py), r = Math.min(n - 1, Math.round(Math.hypot(px, py))), s = sides[a < 0 ? 0 : 1], i = inside ? Math.floor(y / FAN) * w + Math.floor(x / FAN) : -1;
    X.push(px); Y.push(py); G.push(s ? Math.max(0, Math.min(1, 1 - Math.abs(a) / s[r])) : 1); K.push(c); E.push(c && i >= 0 && src[i] && e.d[i] <= e.wide ? 1 : 0);
  }
  const made = { key, q: q.rgba, X: Float32Array.from(X), Y: Float32Array.from(Y), G: Float32Array.from(G), K: Uint32Array.from(K), E: Uint8Array.from(E), drawn: new Map(), loose: !sides[0] && !sides[1] };
  fanCache.set(p.rgba, made);
  return made;
}
/** [a, b, c, d]: what turning and another size do to a point seen from the joint (x → a x + b y, y → c x + d y) */
function fanMatrix(m, v) { const [c, s] = cosSin(m.angle), g = v && !v.shut ? stretched(m.part, v) : null, kx = g ? g.kx : 1, ky = g ? g.ky : 1, l = g && g.lean ? -g.lean * ky / Math.max(1, g.h - 1) : 0; return [c * kx, c * l - s * ky, s * kx, s * l + c * ky]; }

function fanned(m, q, pose) {
  const size = pose.size || {}, by = num(pose.rot && pose.rot[m.id]);
  if (!by && !size[m.id] && !size[q.id]) return false;   // it goes with the arm as it is
  const F = fanRest(m.part, q.part);
  if (F.loose) return false;
  const A = fanMatrix(q, size[q.id]), C = fanMatrix(m, size[m.id]), pv = pivotOf(m.part), fx = frac(pv.x), fy = frac(pv.y), key = [...A, ...C].map(v => v.toFixed(3)).join();
  let spr = F.drawn.get(key);
  if (!spr) { spr = drawFan(F, A, C, by * DEG, fx, fy); if (F.drawn.size > 60) F.drawn.delete(F.drawn.keys().next().value); F.drawn.set(key, spr); }
  if (!spr.w) return false;
  m.spr = spr; Object.assign(m, placeSprite(spr, m.P));
  return true;
}
function drawFan(F, A, C, by, fx, fy) {
  const n = F.X.length, tx = new Float32Array(n), ty = new Float32Array(n);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < n; i++) {
    const x = F.X[i], y = F.Y[i], g = F.G[i];
    let u = A[0] * x + A[1] * y, v = A[2] * x + A[3] * y;
    if (g > 0) {
      const a = C[0] * x + C[1] * y, b = C[2] * x + C[3] * y;
      if (g === 1) { u = a; v = b; }
      else { const r1 = Math.hypot(u, v), r2 = Math.hypot(a, b), w1 = Math.atan2(v, u); let d = Math.atan2(b, a) - w1 - by; d = Math.atan2(Math.sin(d), Math.cos(d)) + by; const w = w1 + g * d, r = r1 + g * (r2 - r1); u = r * Math.cos(w); v = r * Math.sin(w); }
    }
    u += fx; v += fy; tx[i] = u; ty[i] = v;
    if (F.K[i]) { if (u < x0) x0 = u; if (u > x1) x1 = u; if (v < y0) y0 = v; if (v > y1) y1 = v; }
  }
  x0 = Math.floor(x0) - 1; y0 = Math.floor(y0) - 1;
  const W = Math.ceil(x1) + 2 - x0, H = Math.ceil(y1) + 2 - y0;
  if (!(W > 0 && H > 0 && W * H < 4e6)) return NOTHING;
  // every quarter pixel has a vote where it gets to; the most common colour wins, the outline is taken from the outline
  const head = new Int32Array(W * H).fill(-1), next = new Int32Array(n), out = new Uint32Array(W * H);
  for (let i = 0; i < n; i++) { const X = Math.floor(tx[i]) - x0, Y = Math.floor(ty[i]) - y0; if (X < 0 || Y < 0 || X >= W || Y >= H) { next[i] = -1; continue; } const k = Y * W + X; next[i] = head[k]; head[k] = i; }
  const keys = [], cnt = [], vote = (k, only) => { keys.length = cnt.length = 0; for (let i = head[k]; i >= 0; i = next[i]) { if (only && !F.E[i]) continue; const c = F.K[i], z = keys.indexOf(c); if (z < 0) { keys.push(c); cnt.push(1); } else cnt[z]++; } let b = -1; for (let z = 0; z < keys.length; z++) if (b < 0 || cnt[z] > cnt[b]) b = z; return b < 0 ? 0 : keys[b]; };
  const there = new Uint8Array(W * H);
  for (let k = 0; k < W * H; k++) { let s = 0, a = 0; for (let i = head[k]; i >= 0; i = next[i]) { a++; if (F.K[i]) s++; } there[k] = s && 2 * s >= a ? 1 : 0; }
  // (pulled wide a pixel may get no vote at all)
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const k = y * W + x; if (!there[k] && head[k] < 0 && there[k - 1] + there[k + 1] + there[k - W] + there[k + W] >= 3) there[k] = 2; }
  for (let k = 0; k < W * H; k++) if (there[k] === 1) { const x = k % W, y = (k / W) | 0, rim = !x || !y || x === W - 1 || y === H - 1 || !there[k - 1] || !there[k + 1] || !there[k - W] || !there[k + W]; let c = rim ? vote(k, true) : 0; if (!c) { c = vote(k, false); if (!c) for (let i = head[k]; i >= 0; i = next[i]) if (F.K[i]) { c = F.K[i]; break; } } out[k] = c; }
  for (let k = 0; k < W * H; k++) if (there[k] === 2) out[k] = out[k - 1] || out[k + 1] || out[k - W] || out[k + W];
  // (a few pixels that broke off a thin point are left out, as in drawBand)
  const seen = new Uint8Array(W * H), loose = []; let most = 0;
  for (let k = 0; k < W * H; k++) if (out[k] && !seen[k]) { const px = [k]; seen[k] = 1; for (let a = 0; a < px.length; a++) { const x = px[a] % W, y = (px[a] / W) | 0; for (let v = Math.max(0, y - 1); v <= Math.min(H - 1, y + 1); v++) for (let u = Math.max(0, x - 1); u <= Math.min(W - 1, x + 1); u++) if (out[v * W + u] && !seen[v * W + u]) { seen[v * W + u] = 1; px.push(v * W + u); } } most = Math.max(most, px.length); if (px.length < 6) loose.push(...px); }
  if (most >= 24) for (const k of loose) out[k] = 0;
  const cr = cropKeys(out, W, H);
  return cr ? { rgba: rgbaOf(cr.keys), w: cr.w, h: cr.h, ox: x0 + cr.x, oy: y0 + cr.y, fx, fy } : NOTHING;
}
/** for shared/bodies/dragon-moves.js */
export const fanTools = { leadOf: fanLead };
SHAPERS.dragon = softParts;

// ─── legs of people: thigh and shin as one bent limb, the foot as it is ────────

/** (a hip is a ball: the thigh comes out of the body the way it goes) */
const LEG_CHAINS = ["back", "front"].map(s => ({ root: "torso", ids: [`leg_${s}_lower`, `leg_${s}_upper`], as: ["front2", "front1"], end: `foot_${s}`, free: 1 }));
function softLegs(rig, pose, map) {
  const drawn = new Set();
  if (pose && [pose.rot, pose.shift, pose.size].some(o => o && Object.keys(o).length)) {
    const fk = forwardKinematics(rig, pose), rest = forwardKinematics(rig, {});
    for (const c of LEG_CHAINS) softChain(c, pose, map, fk, rest, drawn);
    for (const s of ["back", "front"]) { if (drawn.has(`leg_${s}_upper`)) neatHip(map, s); if (drawn.has(`leg_${s}_lower`)) neatAnkle(map, s); }
  }
  turnLate(LATE.walker, pose, map, drawn);
}

const hipCache = new WeakMap();
/**
 * The top of a thigh is wider than the thigh and was drawn to lie under the belt. When he bends it comes out behind the body: its corner is rounded off and gets the outline
 * that the end of a band doesn't have. Only the picture of this call is changed.
 */
function neatHip(map, s) {
  const u = map.get(`leg_${s}_upper`), l = map.get(`leg_${s}_lower`);
  if (!u || !l || !u.spr.w || !l.spr.w) return;
  let kept = hipCache.get(u.spr.rgba);
  if (!kept) { kept = new Map(); hipCache.set(u.spr.rgba, kept); }
  const key = `${u.P.x - u.x},${u.P.y - u.y},${l.x - u.x},${l.y - u.y}`, had = kept.get(key);
  if (had && had.shin === l.spr.rgba) { u.spr = had.spr; return; }
  const { w, h } = u.spr, src = keysCached(u.spr.rgba, w, h), shin = keysCached(l.spr.rgba, l.spr.w, l.spr.h), hx = u.P.x - u.x, hy = u.P.y - u.y, kx = l.P.x - u.P.x, ky = l.P.y - u.P.y, long = Math.hypot(kx, ky) || 1, ax = kx / long, ay = ky / long;
  const thigh = (x, y) => x >= 0 && y >= 0 && x < w && y < h && src[y * w + x] !== 0, below = (x, y) => { const a = x + u.x - l.x, b = y + u.y - l.y; return a >= 0 && b >= 0 && a < l.spr.w && b < l.spr.h && shin[b * l.spr.w + a] !== 0; };
  // how far the top goes up over the joint; what belongs to it: from there down to a little below the joint
  let R = 0; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (src[y * w + x]) R = Math.max(R, -((x + 0.5 - hx) * ax + (y + 0.5 - hy) * ay));
  const top = (x, y) => (x + 0.5 - hx) * ax + (y + 0.5 - hy) * ay < 0.5 * Math.min(R, long), r = Math.round(0.45 * R);
  const out = Uint32Array.from(src);
  if (R > 2 && r >= 1) {
    // a disc of radius r gets everywhere but into a corner (row by row: how many pixels of a row are there up to x)
    const M = 2 * r + 1, W = w + 2 * M, H = h + 2 * M, sum = new Uint16Array((W + 1) * H), half = [], in1 = new Uint8Array(w * h), near = 0.5 * Math.min(R, long) + r + 1;
    for (let b = -r; b <= r; b++) half.push(Math.floor(Math.sqrt(Math.max(0, r * r + 0.5 * r - b * b))));
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) sum[y * (W + 1) + x + 1] = sum[y * (W + 1) + x] + (thigh(x - M, y - M) || below(x - M, y - M) ? 1 : 0);
    for (let y = r; y < H - r; y++) for (let x = r; x < W - r; x++) {
      if ((x - M + 0.5 - hx) * ax + (y - M + 0.5 - hy) * ay >= near) continue;
      let full = true;
      for (let b = -r; b <= r && full; b++) { const n = half[b + r], i = (y + b) * (W + 1) + x; if (sum[i + n + 1] - sum[i - n] !== 2 * n + 1) full = false; }
      if (full) for (let b = -r; b <= r; b++) { const Y = y + b - M, n = half[b + r]; if (Y >= 0 && Y < h) in1.fill(1, Y * w + clampTo(x - M - n, 0, w), Y * w + clampTo(x - M + n + 1, 0, w)); }
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (src[y * w + x] && top(x, y) && !in1[y * w + x]) out[y * w + x] = 0;
    // the outline round it: as thick and of the colour it has in the standing picture
    const e = edgeOf(u.part.rgba, u.part.w, u.part.h), pic = keysCached(u.part.rgba, u.part.w, u.part.h), many = new Map();
    for (let k = 0; k < pic.length; k++) if (pic[k] && e.d[k] === 1) many.set(pic[k], (many.get(pic[k]) || 0) + 1);
    const ink = [...many].reduce((a, b) => (b[1] > a[1] ? b : a), [0, 0])[0], deep = new Uint8Array(w * h), on = (x, y) => (x >= 0 && y >= 0 && x < w && y < h && out[y * w + x] !== 0) || below(x, y);
    if (e.wide && ink) for (let d = 1; d <= e.wide; d++) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (out[y * w + x] && !deep[y * w + x] && top(x, y) && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => (d === 1 ? !on(x + a, y + b) : on(x + a, y + b) && x + a >= 0 && y + b >= 0 && x + a < w && y + b < h && deep[(y + b) * w + x + a] === d - 1))) deep[y * w + x] = d;
    for (let k = 0; k < w * h; k++) if (deep[k]) out[k] = ink;
  }
  const spr = { ...u.spr, rgba: rgbaOf(out) };
  if (kept.size > 20) kept.clear();
  kept.set(key, { spr, shin: l.spr.rgba });
  u.spr = spr;
}

const ankleCache = new WeakMap();
/**
 * The shin is bent, the foot is drawn as it is: where they meet a slit of a pixel or two may be left open, and single pixels hang beside the limb. The slits (shin on
 * one side, foot on the other) are closed with the darker of the two, pixels that touch at most one other are left out. Only the pictures of this call are changed.
 */
function neatAnkle(map, s) {
  const m = map.get(`leg_${s}_lower`), u = map.get(`leg_${s}_upper`), f = map.get(`foot_${s}`);
  if (!m || !f || !u || !m.spr.w || !f.spr.w) return;
  let kept = ankleCache.get(m.spr.rgba);
  if (!kept) { kept = new Map(); ankleCache.set(m.spr.rgba, kept); }
  const key = `${f.x - m.x},${f.y - m.y},${f.angle},${u.x - m.x},${u.y - m.y}`, had = kept.get(key);
  if (had && had.foot === f.spr.rgba && had.thigh === u.spr.rgba) { m.spr = had.spr; m.x += had.dx; m.y += had.dy; return; }
  const M = 2, w = m.spr.w + 2 * M, h = m.spr.h + 2 * M, src = keysCached(m.spr.rgba, m.spr.w, m.spr.h), foot = keysCached(f.spr.rgba, f.spr.w, f.spr.h), top = u.spr.w ? keysCached(u.spr.rgba, u.spr.w, u.spr.h) : null, out = new Uint32Array(w * h);
  for (let y = 0; y < m.spr.h; y++) for (let x = 0; x < m.spr.w; x++) out[(y + M) * w + x + M] = src[y * m.spr.w + x];
  // (the bent shin of a small figure doesn't come out under the sole of a foot that stands)
  let cut = 0;
  if (Math.abs(wrapDeg(f.angle)) < 40) for (let y = Math.max(0, f.y + f.spr.h - m.y + M); y < h; y++) for (let x = 0; x < w; x++) if (out[y * w + x]) { out[y * w + x] = 0; cut++; }
  const on = (k, q, x, y) => { const a = x - M + m.x - q.x, b = y - M + m.y - q.y; return k && a >= 0 && b >= 0 && a < q.spr.w && b < q.spr.h ? k[b * q.spr.w + a] : 0; }, shin = (x, y) => (x >= 0 && y >= 0 && x < w && y < h ? out[y * w + x] : 0), light = c => (c & 255) + ((c >>> 8) & 255) + ((c >>> 16) & 255), fill = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!out[y * w + x] && !on(foot, f, x, y)) {
    let c = 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (const [a, b] of [[1, 1], [1, 2], [2, 1]]) { const p = shin(x + dx * a, y + dy * a), q = on(foot, f, x - dx * b, y - dy * b); if (!c && p && q) c = light(p) < light(q) ? p : q; }
    if (c) fill.push([y * w + x, c]);
  }
  for (const [k, c] of fill) out[k] = c;
  const loose = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (out[y * w + x]) { let n = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) if ((a || b) && (shin(x + a, y + b) || on(foot, f, x + a, y + b) || on(top, u, x + a, y + b))) n++; if (n <= 1) loose.push(y * w + x); }
  for (const k of loose) out[k] = 0;
  const cr = fill.length || loose.length || cut ? cropKeys(out, w, h) : null, made = cr ? { spr: { ...m.spr, rgba: rgbaOf(cr.keys), w: cr.w, h: cr.h, ox: m.spr.ox - M + cr.x, oy: m.spr.oy - M + cr.y }, dx: cr.x - M, dy: cr.y - M } : { spr: m.spr, dx: 0, dy: 0 };
  if (kept.size > 20) kept.clear();
  kept.set(key, { ...made, foot: f.spr.rgba, thigh: u.spr.rgba });
  m.spr = made.spr; m.x += made.dx; m.y += made.dy;
}
/** what placements() left to a shaper (LATE) and the shaper didn't draw is turned the way every other part is */
function turnLate(ids, pose, map, drawn) {
  for (const id of ids) {
    const m = map.get(id);
    if (!m || drawn.has(id)) continue;
    const p = m.part, pic = m.form || (pose && pose.bend && pose.bend[id] ? bent(p, pose.bend[id]) : null);
    m.spr = pic ? rotateSprite(pic.rgba, pic.w, pic.h, m.angle, pic.pivot) : rotateSprite(p.rgba, p.w, p.h, m.angle, pivotOf(p)); Object.assign(m, placeSprite(m.spr, m.P));
  }
}
SHAPERS.walker = softLegs;
/** parts placements() doesn't turn, because the shaper of that kind draws them (or turns them itself): turning a wing twice takes most of the time */
const LATE = { __proto__: null, dragon: new Set(["neck", "neck_top", "tail", "tail_mid", "tail_tip", "wing_front_tip", "wing_back_tip"]), walker: new Set(["leg_front_upper", "leg_front_lower", "leg_back_upper", "leg_back_lower"]) };

// ─── for shared/motion.js (the motion library) ─────────────────────────────────

/** what the human templates above are made of: legs from where the feet are, a carried weapon, things drawn in the hand, robes, lying down */
export const motionTools = { walkerOf, ankleFor, bendLeg, setLeg, hipUnder, putFoot, legsOf, wideOf, weaponInfo, holdWeapon, holdOf, LOW, GUARD, holdFor, sortOf, heldOf, heldAll, carryHeld, dropHeld, facing, robeUp, shoesWith, lieRobe, downFrom, restDirection };
