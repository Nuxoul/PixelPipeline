/**
 * 龙 (bodies/dragon.js): the four actions. Dragons, wyverns, griffins, winged horses: legs and wings, seen from the side, looking right.
 *
 * Written for feet, places and directions, not for angles: a foot is put on its place on the ground and the leg bends so that it gets there (stand(), as in beast.js); a neck, a tail, a wing is told
 * where to point, seen from how it was drawn. All measures come from the joints of the figure. Any part may be missing.
 * How neck, tail and wings are drawn when they bend: rig.js, softParts(): they are bent as a whole, so here they only get directions.
 *
 * 攻击: neck drawn back and wings up, then the neck shoots forward; in the frames FIRE (counted from 0) it stays there with its mouth open: that is where fire comes out.
 */
import { clamp, hullOf } from "../cut.js";
import { poseTools as T, fanTools } from "../rig.js";

export const templates = [["walk", "走"], ["idle", "待机"], ["swing", "喷火 / 咬"], ["death", "倒下"]];
/** parts whose size can be changed by hand */
export const fields = { wing_front: ["size"], wing_front_tip: ["size"], wing_back: ["size"], wing_back_tip: ["size"] };
/** frames of the attack with the mouth open and the head in front */
export const FIRE = [5, 6, 7];
/** it is heavy: something is on the ground in every frame */
export const inAir = () => false;

const DEG = T.DEG, wrap = T.wrapDeg, far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y), mean = l => l.reduce((s, v) => s + v, 0) / Math.max(1, l.length), dirOf = (a, b) => Math.atan2(b.y - a.y, b.x - a.x) / DEG, lerp = (a, b, t) => a + (b - a) * t;
const NOTHING = new Uint8ClampedArray(4), NECK = ["neck", "neck_top"], TAIL = ["tail", "tail_mid", "tail_tip"], TOP = ["head", "jaw"], still = () => ({ x: 0, y: 0, rot: {} }), at = (l, i) => l[((i % l.length) + l.length) % l.length];
const LEGS = ["fore", "hind"].flatMap(p => ["front", "back"].map(s => ({ id: `${p}_${s}`, pair: p, side: s, up: `${p}_upper_${s}`, lo: `${p}_lower_${s}` })));

// ─── what there is ─────────────────────────────────────────────────────────────

/** everything the templates know about a rig, measured on the standing figure (world pixels) */
function frameOf(rig) {
  const { byId, has } = T.chain(rig), rest = T.placements(rig, {}).map, box = T.boxOf([...rest.values()].filter(p => p.spr.w));
  if (!has("body") || !box) return null;
  const ground = box.y1 - 1, legs = [], real = id => has(id) && byId.get(id).w * byId.get(id).h > 1;
  for (const l of LEGS) {
    const low = has(l.lo) ? l.lo : has(l.up) ? l.up : null;
    if (!low) continue;
    const two = low === l.lo && has(l.up) && byId.get(l.lo).parent === l.up, part = byId.get(low), K = rest.get(low).P, A = rest.get(two ? l.up : low).P, sole = T.soleOf(part, 0), foot = { x: Math.floor(K.x) + sole.heel + 0.4 * (sole.toe - sole.heel), y: Math.floor(K.y) + sole.low };
    legs.push({ ...l, low, part, two, A, K, sole, foot, long: Math.max(3, ground - A.y), l1: far(A, K), l2: far(K, foot), paw: footLong(part) > 0.3 * Math.max(3, ground - A.y) });
  }
  const of = p => legs.filter(l => l.pair === p), c = rest.get("chest"), b = rest.get("body"), trunk = T.boxOf([b, c].filter(q => q && q.spr.w)) || box, D = Math.max(3, trunk.y1 - trunk.y0);
  const sx = of("fore").length ? mean(of("fore").map(l => l.A.x)) : c ? Math.max(c.P.x, trunk.x1 - 0.25 * D) : trunk.x1 - 0.25 * D, hx = of("hind").length ? mean(of("hind").map(l => l.A.x)) : trunk.x0 + 0.25 * D, long = legs.length ? mean(legs.map(l => l.long)) : D;
  // (looking for a pose draws again and again: where only joints count no picture is needed, where one part counts only that one)
  const thin = new Map(), only = ids => { const k = ids.join(); if (!thin.has(k)) thin.set(k, { ...rig, parts: rig.parts.map(p => (ids.includes(p.id) ? p : { ...p, w: 1, h: 1, rgba: NOTHING })) }); return thin.get(k); };
  const B = { rig, only, bones: only([]), corners: new Map(), byId, has, rest, box, ground, legs, D, trunk, H: ground - box.y0 + 1, len: Math.max(4, Math.abs(sx - hx)), long, size: ground - trunk.y0 + 1 };
  /** the pieces of a chain with their joints, the way each one points and how long it is */
  const line = (ids, end) => { const l = ids.filter(real), p = l.map(id => rest.get(id).P); p.push(end || (l.length ? farEnd(rest.get(l.at(-1))) : null)); return l.map((id, i) => ({ id, P: p[i], dir: dirOf(p[i], p[i + 1]), long: far(p[i], p[i + 1]) })); };
  const h = real("head") ? rest.get("head") : null;
  B.neck = line(NECK, h && h.P); B.tail = line(TAIL, null);
  B.head = h ? { P: h.P, nose: { x: h.x + h.spr.w, y: h.y + 0.62 * h.spr.h }, long: Math.max(1, h.x + h.spr.w - h.P.x), down: h.y + h.spr.h - h.P.y } : null;
  B.wings = ["back", "front"].map(side => {
    const id = [`wing_${side}`, `wing_${side}_tip`].find(real), tip = id === `wing_${side}` && real(`wing_${side}_tip`) ? `wing_${side}_tip` : null;
    if (!id) return null;
    const a = rest.get(id), t = tip && rest.get(tip), edge = t && fanTools.leadOf(t.part, { x: a.P.x - t.P.x, y: a.P.y - t.P.y }), end = t ? { x: t.P.x + edge.x, y: t.P.y + edge.y } : farEnd(a), w = tip ? t.P : end, seen = T.boxOf([a, t].filter(Boolean));
    // (folded: it lies on the trunk, most of it no higher than the back)
    // (up: wide open above the back; down: where the strike brings it, below how it was drawn if it was drawn raised, half open if it was folded)
    // (s: −1 = it points forward, the far one of two spread wings: everything the other way round)
    const s = end.x > a.P.x + 0.25 * far(end, a.P) ? -1 : 1, turned = v => (s < 0 ? wrap(180 - v) : v), arm = dirOf(a.P, w), lead = tip ? dirOf(t.P, end) : arm, high = wrap(turned(arm) + 90) > -55, up = { arm: clamp(wrap(-100 - turned(arm)), 6, 80), fan: clamp(wrap(-160 - turned(lead)), 20, 85) };
    return { side, id, tip, s, hull: hullOf([a, t].filter(Boolean).flatMap(q => cornersOf(q).map(([x, y]) => [x - a.P.x, y - a.P.y]))), wide: up, shut: high ? { arm: -15, fan: -24 } : { arm: 0.3 * up.arm, fan: 0.25 * up.fan }, A: a.P, W: w, end, arm, la: far(a.P, w), lead, ll: tip ? far(t.P, end) : 0, box: seen, up: a.P.y - seen.y0, down: seen.y1 - a.P.y };
  }).filter(Boolean);
  return B;
}
/** the whole figure up or down until its lowest pixel is on the ground line */
function onGround(B, pose) { const low = Math.max(...T.placements(B.rig, pose).list.map(q => q.y + q.spr.h - 1)); return Number.isFinite(low) && low !== B.ground ? { ...pose, y: pose.y + B.ground - low } : pose; }
/** the two ends of every row of a placed part */
function cornersOf(q) { const l = []; for (let y = 0; y < q.spr.h; y++) { let a = -1, b = -1; for (let x = 0; x < q.spr.w; x++) if (q.spr.rgba[(y * q.spr.w + x) * 4 + 3] >= 128) { if (a < 0) a = x; b = x; } if (a >= 0) l.push([q.x + a, q.y + y], [q.x + b + 1, q.y + y], [q.x + a, q.y + y + 1], [q.x + b + 1, q.y + y + 1]); } return l; }
/** how long the foot of a lower leg is: its lowest pixels, from the first to the last one */
function footLong(p) { let a = p.w, b = -1; for (let y = Math.floor(0.8 * p.h); y < p.h; y++) for (let x = 0; x < p.w; x++) if (p.rgba[(y * p.w + x) * 4 + 3] >= 128) { a = Math.min(a, x); b = Math.max(b, x); } return b - a + 1; }
/** the pixel of a placed part that is furthest from its joint */
function farEnd(p) { let best = p.P, bv = -1; for (let i = 0; i < p.spr.w * p.spr.h; i++) if (p.spr.rgba[i * 4 + 3] >= 128) { const q = { x: p.x + i % p.spr.w + 0.5, y: p.y + ((i / p.spr.w) | 0) + 0.5 }, d = far(q, p.P); if (d > bv) { bv = d; best = q; } } return best; }

/** the lowest row of some parts in a pose, −Infinity = none of them is there */
const lowOf = (B, pose, ids) => { const m = T.placements(B.only([...new Set([...ids, ...(ids.some(id => TAIL.includes(id)) ? ["body", ...TAIL] : []), ...(ids.some(id => NECK.includes(id) || TOP.includes(id)) ? ["chest", ...NECK, "head"] : [])])]), pose).map; return Math.max(-Infinity, ...ids.map(id => m.get(id)).filter(p => p && p.spr.w && p.part.w * p.part.h > 1).map(p => p.y + p.spr.h - 1)); };
/** the same to a pixel or so, from the corners of the parts alone: for trying out many angles */
function aboutLow(B, pose, ids) {
  const m = T.placements(B.bones, pose).map;
  let low = -Infinity;
  for (const id of ids) {
    const q = m.get(id), p = B.byId.get(id);
    if (!q || !p) continue;
    if (!B.corners.has(id)) { const l = []; for (let y = 0; y < p.h; y++) { let a = -1, b = -1; for (let x = 0; x < p.w; x++) if (p.rgba[(y * p.w + x) * 4 + 3] >= 128) { if (a < 0) a = x; b = x; } if (a >= 0) l.push([a, y], [b + 1, y], [a, y + 1], [b + 1, y + 1]); } B.corners.set(id, hullOf(l)); }
    const v = T.pivotOf(p);
    for (const [x, y] of B.corners.get(id)) low = Math.max(low, q.P.y + T.turn(x - v.x, y - v.y, q.angle)[1] - 1);
  }
  return Math.round(low);
}
/** pose + a part turned to `angle` in world terms, whatever it hangs on */
function world(B, pose, id, angle) { const p = T.placements(B.bones, pose).map.get(id); if (!p) return pose; const up = p.part.parent ? T.placements(B.bones, pose).map.get(p.part.parent).angle : 0; return { ...pose, rot: { ...pose.rot, [id]: Math.round(wrap(angle - up)) } }; }
/** no zeros in a pose */
function tidyPose({ shift, rot, ...p }) { const s = shift && T.shifts(shift); return { ...p, rot: Object.fromEntries(Object.entries(rot).filter(([, v]) => v)), ...(s ? { shift: s } : {}) }; }

// ─── legs (as in beast.js) ─────────────────────────────────────────────────────

/**
 * Puts a foot somewhere, the leg follows. dx: from where it stands at rest; up: above the ground; shin: turn of the lower half. A standing foot never slides: turned back (+) it rests on its toe,
 * forward (−) on its heel. flat: on the ground line, however high it is drawn; far: how many degrees the thigh may turn. The thigh stays at its joint: a leg that is too long for the place bends more than it was told to.
 */
function stand(B, pose, l, { dx = 0, up = 0, shin = 0, flat = true, far: wide = 75 }) {
  dx = Math.round(dx); up = Math.round(up);
  const was = l.foot.y, row = (flat ? B.ground : was) - up;
  const knee = turn => { const s = T.soleOf(l.part, turn); let x = l.K.x + dx; if (!up) x += turn > 0 ? l.sole.toe - s.toe : turn < 0 ? l.sole.heel - s.heel : 0; else { const a = T.ankleOf(l.part), [ax] = T.turn(a.x, a.y, turn); x += Math.round(a.x - ax); } return { x, y: l.K.y + row - was + l.sole.low - s.low }; };
  if (!l.two) { const k = knee(Math.round(shin) || 0); return T.putPart(B.bones, pose, l.low, { ...k, angle: Math.round(shin) || 0 }); }
  const bare = { ...pose, rot: { ...pose.rot, [l.up]: 0 }, shift: { ...pose.shift, [l.up]: { x: 0, y: 0 } } }, hip = T.placements(B.bones, bare).map.get(l.up).P, bx = l.K.x - l.A.x, by = l.K.y - l.A.y, play = 1 + Math.round(0.05 * l.l1) + (l.paw ? Math.round(0.07 * l.long) : 0), swing = l.l1 < 0.3 * B.size ? 30 : wide;
  const thigh = turn => { const k = knee(turn), vx = k.x - hip.x, vy = k.y - hip.y, w = Math.hypot(vx, vy) > 0.35 * l.l1 ? clamp(wrap(Math.round(Math.atan2(vy, vx) / DEG - Math.atan2(by, bx) / DEG)), -swing, swing) : 0, [tx, ty] = T.turn(bx, by, w); return { k, w, x: Math.round(vx - tx), y: Math.round(vy - ty), long: Math.hypot(vx, vy) }; };
  // (a long paw that stands can't tip far, one in the air doesn't show its sole)
  const most = up ? (l.paw ? 12 : 45) : l.sole.toe - l.sole.heel > 0.2 * l.long ? 14 : 180, told = Math.round(shin === "bend" ? 0 : shin);
  let turn = told, t = thigh(turn);
  if (t.long < l.l1 - play) { const full = bendFor(l, hip, { x: l.foot.x + dx, y: row }); for (const s of [0.35, 0.7, 1]) { turn = Math.round(told + clamp(s * wrap(full - told), -most, most)); t = thigh(turn); if (t.long >= l.l1 - play) break; } }
  const off = t.long < l.l1 ? play : 0.4 * l.l1;
  return T.putPart(B.bones, T.putPart(B.bones, pose, l.up, { x: hip.x + clamp(t.x, -off, off), y: hip.y + clamp(t.y, -off, off), angle: t.w }), l.lo, { ...t.k, angle: turn });
}
/** how far the lower half has to turn so that a leg with its top at `hip` bends instead of growing shorter: front knees go forward, hocks back */
function bendFor(l, hip, foot) {
  const d = clamp(far(hip, foot), Math.abs(l.l1 - l.l2) + 0.1, 1e9);
  if (!l.two || d >= l.l1 + l.l2) return 0;
  const a = Math.acos(clamp((d * d + l.l2 * l.l2 - l.l1 * l.l1) / (2 * d * l.l2), -1, 1)) / DEG, up = dirOf(foot, hip), knee = up + (l.pair === "fore" ? a : -a), was = dirOf(l.foot, l.K);
  return clamp(Math.round(wrap(knee - was)), -60, 60);
}

// ─── one frame ─────────────────────────────────────────────────────────────────

/**
 * k: { x, y (down), pitch (the whole trunk around the hips, + = nose down), chest: { x, y, turn }, neck: [lower, upper half], head, tail: [root, middle, end]: how far each one is turned from how it was
 * drawn, in world terms (so a head that isn't mentioned stays level), neckBy / headBy: { x, y }, jaw, arm, fan: how far the arm of a wing and its leading edge are turned, beat: the same as a share of how far
 * it goes up (0 … 1) or down (−1 … 0), feet: { <leg>: { dx, up, shin, flat } } }. Feet nobody mentions stay where they stand.
 */
function trunkAndAll(B, k) {
  const { has } = B, w = { body: k.pitch || 0 }, n = k.neck || [0, 0], t = k.tail || [0, 0, 0], rot = {}, up = id => B.byId.get(id).parent;
  w.chest = w.body + (k.chest?.turn || 0); w.neck = n[0]; w.neck_top = n[1]; w.head = k.head || 0; w.tail = t[0]; w.tail_mid = t[1]; w.tail_tip = t[2];
  for (const g of B.wings) { const v = wingTurn(g, k); w[g.id] = v.arm; if (g.tip) w[g.tip] = v.fan; }
  for (const id of ["body", "chest", ...NECK, "head", ...TAIL, ...B.wings.flatMap(g => [g.id, g.tip].filter(Boolean))]) if (has(id)) { const p = up(id); const v = Math.round(w[id]) - (p ? Math.round(w[p] || 0) : 0); if (v) rot[id] = v; }
  if (k.jaw && has("jaw")) rot.jaw = Math.round(k.jaw);
  const by = v => v && { x: Math.round(v.x || 0), y: Math.round(v.y || 0) }, shift = T.shifts(Object.fromEntries(Object.entries({ chest: by(k.chest), neck: by(k.neckBy), head: by(k.headBy) }).filter(([id, v]) => v && has(id))));
  return { x: Math.round(k.x || 0), y: Math.round(k.y || 0), rot, ...(shift ? { shift } : {}) };
}
/** how far the arm and the leading edge of a wing are turned (world). The far one goes a bit further, so that there are two of them */
function wingTurn(g, k) { const b = k.beat || 0, to = b < 0 ? g.shut : g.wide, more = g.side === "back" && b > 0 ? 14 * b : 0; return { arm: g.s * ((k.arm || 0) + Math.abs(b) * to.arm + more), fan: g.s * ((k.fan || 0) + Math.abs(b) * to.fan + more) }; }
function posed(B, k) {
  let pose = trunkAndAll(B, k);
  for (const l of B.legs) pose = stand(B, pose, l, { flat: false, ...(k.feet?.[l.id] || {}) });
  pose = wingsUp(B, tailUp(B, pose));
  return tidyPose(onGround(B, pose));
}
/** wings or a tail that would go into the ground are turned up, from their root on */
function wingsUp(B, pose) {
  for (const g of B.wings) { const ids = [g.id, g.tip].filter(Boolean); for (let i = 0; i < 15 && lowOf(B, pose, ids) > B.ground; i++) pose = { ...pose, rot: { ...pose.rot, [g.id]: (pose.rot[g.id] || 0) + 3 * g.s } }; }
  return pose;
}
function tailUp(B, pose) {
  const ids = B.tail.map(t => t.id);
  for (let i = 0; i < 12 && ids.length && lowOf(B, pose, ids) > B.ground; i++) pose = { ...pose, rot: { ...pose.rot, [ids[0]]: (pose.rot[ids[0]] || 0) + 3 } };
  return pose;
}

// ─── the four actions ──────────────────────────────────────────────────────────

/** turn of a neck piece so that it points to `to` (degrees), only the share s of the way */
const toward = (p, to, s = 1) => wrap(to - p.dir) * s;

const TEMPLATES = {
  /**
   * A heavy walk: near hind, near front, far hind, far front, each a quarter of the time after the one before. A standing foot goes back by d every frame, so in a game that moves the dragon on by d a
   * frame it stays where it is.
   */
  walk(B) {
    const d = Math.max(1, Math.round(Math.min(0.15 * B.long, 0.27 * B.len))), lift = Math.max(1, Math.round(0.12 * B.long)), big = Math.max(1, Math.round(B.size / 30));
    const fore = [{ x: 2, shin: -8 }, { x: 1 }, { x: 0 }, { x: -1, shin: 4 }, { x: -2, shin: 16 }, { x: -1.6, up: 1, shin: 38 }, { x: 0.3, up: 1.5, shin: 30 }, { x: 1.9, up: 0.8, shin: 0 }];
    const hind = [{ x: 2, shin: -6 }, { x: 1 }, { x: 0 }, { x: -1, shin: 5 }, { x: -2, shin: 18 }, { x: -1.6, up: 0.9, shin: 30 }, { x: 0.2, up: 1.2, shin: 16 }, { x: 1.9, up: 0.7, shin: -5 }];
    const START = { hind_front: 0, fore_front: 2, hind_back: 4, fore_back: 6 }, sink = [0, 1, 1, 0], hips = i => big * at(sink, i), chest = i => (big + (big > 1 ? 1 : 0)) * at(sink, i - 2), wave = (i, late) => Math.sin(Math.PI * (i - late) / 4), twice = (i, late) => Math.sin(Math.PI * (i - late) / 2);
    const home = Object.fromEntries(B.legs.map(l => [l.id, Math.round(0.5 * (l.A.x + (l.pair === "fore" ? 0.02 : -0.06) * l.long - l.foot.x))]));
    const frames = Array.from({ length: 8 }, (_, i) => posed(B, {
      y: hips(i), chest: { y: chest(i) - hips(i) }, neck: [5 * twice(i, 3), 4 * twice(i, 3.4)], head: 0, arm: 2.5 * twice(i, 2.5), fan: 6 * twice(i, 3.2),
      tail: [4 * wave(i, 1), 7 * wave(i, 2), 10 * wave(i, 3)],
      feet: Object.fromEntries(B.legs.map(l => { const f = at(l.pair === "fore" ? fore : hind, i - START[l.id]), dx = Math.round(f.x * d); return [l.id, { dx: home[l.id] + dx, up: Math.round((f.up || 0) * lift * (l.paw ? 0.75 : 1)), shin: l.two ? (l.paw ? (!f.up && Math.abs(f.x) < 2 + (f.shin < 0 ? 1 : 0) ? 0 : 0.6 * f.shin || 0) : f.shin || 0) : clamp(-Math.atan2(dx, l.long) / DEG, -28, 28), flat: true, far: 55 }]; }))
    }));
    return { fps: 8, loop: true, frames };
  },
  /** breathes: the chest rises, the neck and the head after it, the wings open a little, the tail sways from its root to its end */
  idle(B) {
    const a = B.size > 36 ? 2 : 1, n = 10, wave = (i, late, p = 1) => Math.max(0, Math.sin(Math.PI * clamp(i - late, 0, 8) / 8)) ** p;
    return { fps: 6, loop: true, frames: Array.from({ length: n }, (_, i) => (i ? posed(B, {
      chest: { y: -Math.round(a * wave(i, 0)) }, neck: [-3 * wave(i, 0.5), -1.5 * wave(i, 1)], head: 0, arm: 2 * wave(i, 0.5), fan: 6 * wave(i, 1), tail: [2 * wave(i, 0.5), 5 * wave(i, 1), 9 * wave(i, 1.5)]
    }) : still())) };
  },
  /** the neck is drawn back and the wings go up, then it shoots forward, stays there with its mouth open (FIRE) and comes back */
  swing(B) {
    const u = B.long / 36, N = B.neck, back = [-24, -10], out = N.map((p, i) => clamp(toward(p, i ? -8 : -22, 0.85), -20, 75));
    const K = [
      { },
      { x: -1, y: 1, neck: 0.45, head: -2, beat: 0.35, tail: [3, 5, 8] },
      { x: -3, y: 2, pitch: -2, neck: 0.9, head: -5, beat: 0.82, tail: [6, 9, 14] },
      { x: -4, y: 2, pitch: -3, neck: 1, head: -6, beat: 1.05, jaw: 4, tail: [8, 12, 18] },
      { x: 1, y: 1, pitch: -1, go: 0.55, head: 0, beat: 0.5, jaw: 18, tail: [2, 8, 16], step: 0.6, lift: 1 },
      { x: 5, y: 2, pitch: 2, go: 1, head: 6, beat: -0.75, jaw: 30, tail: [-5, -4, 4], step: 1 },
      { x: 5, y: 2, pitch: 2, go: 1.05, head: 4, beat: -1, jaw: 32, tail: [-6, -8, -6], step: 1 },
      { x: 4, y: 2, pitch: 2, go: 0.97, head: 5, beat: -0.85, jaw: 30, tail: [-5, -8, -10], step: 1 },
      { x: 3, y: 2, pitch: 1, go: 0.65, head: 3, beat: -0.5, jaw: 14, tail: [-3, -5, -8], step: 1 },
      { x: 1, y: 1, go: 0.25, head: 1, beat: -0.2, jaw: 4, tail: [-1, -2, -4], step: 0.5, lift: 0.7 },
      { y: 1, go: 0.05, tail: [0, 0, -1] }
    ];
    const stepBy = Math.round(0.2 * B.long);
    return { fps: 12, loop: false, frames: K.map((k, i) => {
      if (!i) return still();
      const n = k.go !== undefined ? [k.go * (out[0] || 0), k.go * (out[1] ?? out[0] ?? 0)] : back.map(v => v * (k.neck || 0));
      return posed(B, { ...k, x: (k.x || 0) * u, y: (k.y || 0) * u, neck: n, feet: Object.fromEntries(B.legs.map(l => [l.id, l.id === "fore_front" && k.step ? { dx: k.step * stepBy, up: (k.lift || 0) * 4 * u, shin: k.lift ? 14 : "bend" } : { shin: "bend" }])) });
    }) };
  },
  /**
   * Struck, the head goes up once more and sinks, the front legs give way, then the hind legs, the heavy body falls onto its belly, the neck and the tail lie down with their whole length, and the wings,
   * which were still up, come down last.
   */
  death(B) {
    const L = lying(B), u = B.long / 36;
    const K = [
      { x: -2, pitch: -3, neck: [-12, -14], head: -14, jaw: 18, arm: 5, fan: 16, tail: [-4, -8, -12] },
      { x: -3, fore: 0.06, hind: 0.1, pitch: -2, neck: [-6, -10], head: -18, jaw: 24, arm: 2, fan: 8, tail: [2, -4, -12] },
      { x: -2, fore: 0.4, hind: 0.12, neck: [8, 4], head: -4, jaw: 14, arm: -2, fan: -4, tail: [6, 6, 0] },
      { x: 0, fore: 0.85, hind: 0.3, lie: 0.3, legs: { fore: 0.55 }, jaw: 10, arm: 3, fan: 8, tail: [10, 12, 8] },
      { x: 2, fore: 1, hind: 0.72, lie: 0.55, legs: { fore: 0.85, hind: 0.35 }, jaw: 8, arm: 5, fan: 16, tail: [8, 14, 16] },
      { x: 3, fore: 1, hind: 1, lie: 0.8, legs: { fore: 1, hind: 0.85 }, jaw: 12, arm: 2, fan: 20, wing: 0.1, down: 0.6 },
      { x: 3, fore: 1, hind: 0.95, lie: 1, legs: { fore: 1, hind: 1 }, jaw: 8, wing: 0.42, down: 0.9 },
      { x: 3, fore: 1, hind: 1, lie: 1, legs: { fore: 1, hind: 1 }, jaw: 5, wing: 0.8, down: 1 },
      { x: 3, fore: 1, hind: 1, lie: 1, legs: { fore: 1, hind: 1 }, jaw: 5, wing: 1, down: 1 },
      { x: 3, fore: 1, hind: 1, lie: 1, legs: { fore: 1, hind: 1 }, jaw: 5, wing: 0.95, down: 1 },
      { x: 3, fore: 1, hind: 1, lie: 1, legs: { fore: 1, hind: 1 }, jaw: 5, wing: 1, down: 1 }
    ];
    return { fps: 10, loop: false, frames: K.map(k => L.frame(k, u)) };
  }
};

// ─── lying on the ground ───────────────────────────────────────────────────────

/** half as thick as a piece of neck or tail is, about */
function thickOf(B, p) { const m = B.rest.get(p.id); let n = 0; for (let i = 0; i < m.spr.w * m.spr.h; i++) if (m.spr.rgba[i * 4 + 3] >= 128) n++; return clamp(0.5 * n / Math.max(2, 1.4 * p.long), 1, 0.5 * B.D); }

/**
 * The figure lying on its belly, measured once for all frames: how far hips and shoulders come down, where legs, neck, head, tail and wings go.
 * frame(k): fore, hind: how far shoulders and hips are down (0 … 1); lie: neck and head (otherwise neck, head: turns); down: the tail; legs: { fore, hind }: how far they are stretched out; wing: the wings
 */
function lying(B) {
  const { ground, has, legs } = B, at = (pose, id) => T.placements(B.bones, pose).map.get(id), shown = (pose, id) => T.placements(B.only([id]), pose).map.get(id);
  // the trunk: as high as it has to be, tipped so that breast and hindquarters both come down
  const b = B.rest.get("body"), c = B.rest.get("chest"), floorOf = (p, from, to) => { let low = -Infinity; if (p && p.spr.w) for (let x = Math.max(0, Math.floor(from - p.x)); x < Math.min(p.spr.w, to - p.x); x++) for (let y = p.spr.h - 1; y >= 0; y--) if (p.spr.rgba[(y * p.spr.w + x) * 4 + 3] >= 128) { low = Math.max(low, p.y + y); break; } return low; };
  const front = Math.max(floorOf(c, -1e9, 1e9), floorOf(b, b.P.x + 0.5 * B.len, 1e9)), rear = floorOf(b, -1e9, b.P.x + 0.25 * B.len), level = Number.isFinite(front - rear) ? clamp(-Math.atan2(front - rear, B.len) / DEG, -8, 8) : 0;
  let pitch = level;
  // (no front legs: the breast may be high up. Tipped until it is as low as the hindquarters)
  if (c && c.spr.w && !legs.some(l => l.pair === "fore")) { const all = [b, c].flatMap(q => (q.spr.w ? cornersOf(q) : [])), mid = (Math.min(...all.map(q => q[0])) + Math.max(...all.map(q => q[0]))) / 2, low = (p, side) => Math.max(...all.filter(q => (side ? q[0] > mid : q[0] <= mid)).map(([x, y]) => T.turn(x - b.P.x, y - b.P.y, p)[1])); pitch = 0; while (pitch < 50 && low(pitch, 1) < low(pitch, 0)) pitch += 2; }
  const flat = { ...still(), rot: Math.round(pitch) ? { body: Math.round(pitch) } : {} }, low = lowOf(B, flat, ["body", "chest"]), y = Math.max(0, Number.isFinite(low) ? ground - low : 0), drop = { hind: y, fore: Math.max(0, y + B.len * Math.tan(pitch * DEG)) };
  /** moves a part up or down until its lowest pixel is `above` the ground line, not more than `most` */
  const onto = (pose, id, above, up, down) => { const p = shown(pose, id); if (!p || !p.spr.w) return pose; const by = clamp(ground - above - (p.y + p.spr.h - 1), -up, down); return by ? T.putPart(B.bones, pose, id, { x: p.P.x, y: p.P.y + by, angle: p.angle }) : pose; };
  const trunkAt = (x, k) => {
    const hind = k.hind * drop.hind, fore = k.fore * drop.fore, p = clamp(Math.atan2(fore - hind, B.len) / DEG, -24, Math.max(24, pitch)) + (k.pitch || 0), more = Math.round(clamp(fore - hind - B.len * Math.tan(p * DEG), 0, 0.15 * B.D));
    return { x: Math.round(x), y: Math.round(hind), rot: Math.round(p) ? { body: Math.round(p) } : {}, ...(more && has("chest") ? { shift: { chest: { x: 0, y: more } } } : {}) };
  };
  const bed = trunkAt(0, { hind: 1, fore: 1 });
  // the front legs forward, the hind legs back, as steep as it takes from the shoulder down to the ground (a lower half that is nothing but a long paw lies there already)
  const turns = Object.fromEntries(legs.map(l => {
    const A = at(bed, l.two ? l.up : l.low).P, thick = Math.min(l.part.w, l.part.h) / 2, down = clamp(Math.asin(clamp((ground - thick - A.y) / Math.max(1, l.two ? l.l1 : far(l.A, l.foot)), 0, 1)) / DEG, 0, 68), fore = l.pair === "fore", flatDir = fore ? 2 : 178, upDir = fore ? down : 180 - down;
    return [l.id, l.two ? [clamp(wrap(upDir - dirOf(l.A, l.K)), -125, 125), l.part.w > 1.5 * l.part.h ? 0 : clamp(wrap(flatDir - dirOf(l.K, l.foot)), -125, 125)] : [clamp(wrap(upDir - dirOf(l.A, l.foot)), -100, 100), 0]];
  }));
  // A short leg with a big foot folds: the foot stays flat on the ground and slides away, the knee comes up beside the body. Is there room for that?
  const folds = l => { if (!l.two || !l.paw) return false; const up = l.K.y + (l.side === "front" ? ground - l.foot.y : 0) - at(bed, l.up).P.y; return up < 0.95 * l.l1 && up > -0.65 * l.l1; }, folded = new Set(legs.filter(folds).map(l => l.id));
  /** a thigh that would go into the ground moves up, its foot stays */
  const lift = (pose, l) => { const over = lowOf(B, pose, [l.up]) - ground; if (over <= 0) return pose; const low = at(pose, l.lo); return T.putPart(B.bones, onto(pose, l.up, 0, B.D, 0), l.lo, { x: low.P.x, y: low.P.y, angle: low.angle }); };
  const fold = (pose, l) => { const A = at({ ...pose, shift: { ...pose.shift, [l.up]: { x: 0, y: 0 } } }, l.up).P, flat = l.side === "front", up = l.K.y + (flat ? ground - l.foot.y : 0) - A.y, side = l.pair === "hind" || l.K.x < l.A.x + 1 ? -1 : 1; const q = stand(B, pose, l, { dx: A.x - l.K.x + side * Math.sqrt(Math.max(0, l.l1 ** 2 - up * up)), flat, far: 130 }); return lift(q, l); };
  const legAt = (from, l, t) => {
    if (folded.has(l.id)) return fold(from, l);
    const [a, c2] = turns[l.id], above = l.side === "back" ? Math.max(1, Math.round(0.06 * B.D)) : 0, top = l.two ? l.up : l.low, spread = s => { const p = world(B, from, top, a * s); return l.two ? world(B, p, l.lo, c2 * s) : p; };
    // (as little as that takes it lies further down already, or its upper end would come out of the back)
    let pose = spread(t), over = 0;
    for (; ; t = Math.min(1, t + 0.1)) { pose = spread(t); over = Math.max(0, aboutLow(B, pose, [top]) - ground + above, aboutLow(B, pose, [l.low]) - ground + above - 0.1 * l.l2); if (over <= 0.08 * B.D || t >= 1) break; }
    over = Math.max(0, lowOf(B, pose, [top]) - ground + above);
    if (over) pose = onto(pose, top, above, B.D, 0);
    const thick = Math.max(1, Math.min(0.35 * Math.min(l.part.w, l.part.h), 1 + 0.02 * B.size));
    if (l.two) pose = onto(pose, l.lo, above, thick, t > 0.95 ? thick : 0);
    over = lowOf(B, pose, [l.low]) - ground + above;
    return over > 0 ? onto(pose, top, Math.max(0, ground - lowOf(B, pose, [top]) + over), B.D, 0) : pose;
  };
  // the neck: every piece goes down until the end of it is as high as it is thick; the head turns until its lower side lies there
  const N = B.neck.map(p => ({ ...p, r: thickOf(B, p) })), neck = [], tops = TOP.filter(has);
  let head = 0, sunk = 0;
  if (B.head) {
    let h = ground + 1 - at(bed, N.length ? N[0].id : "head").P.y;
    // (a big head needs room under the end of the neck, however it is turned)
    const under = tops.flatMap(id => (B.rest.get(id).spr.w ? cornersOf(B.rest.get(id)) : [])), need = Math.min(...[20, 10, 0, -10, -20, -30, -40, -50].map(v => Math.max(0, ...under.map(([x, y]) => T.turn(x - B.head.P.x, y - B.head.P.y, v)[1]))));
    for (const p of N) { const goal = p === N.at(-1) ? Math.max(need, clamp(p.r, 1, h)) : clamp(p.r, 1, h), a = clamp(Math.asin(clamp((h - goal) / Math.max(1, p.long), -1, 1)) / DEG, -45, 38); neck.push(wrap(a - p.dir)); h -= p.long * Math.sin(a * DEG); }
    let p = bed; N.forEach((q, i) => { p = world(B, p, q.id, neck[i]); });
    const most = N.length ? -55 : -20;
    for (head = N.length ? 20 : 30; head > most; head -= 3) if (aboutLow(B, world(B, p, "head", head), tops) <= ground) break;
    sunk = clamp(ground - aboutLow(B, world(B, p, "head", head), tops), 0, 0.3 * B.D);
  }
  // the tail: every piece points back, as steep as it takes to the ground
  const tail = [];
  { let p = bed; for (const q of B.tail) { const away = Math.abs(wrap(180 - q.dir)) > 95; let best = 0; for (let d = 180; d >= 125; d -= 4) { best = q === B.tail.at(-1) && B.tail.length > 1 ? clamp(wrap(d - q.dir), -75, 40) : away ? 0 : wrap(d - q.dir); if (aboutLow(B, world(B, p, q.id, best), [q.id]) >= ground - 1) break; } tail.push(best); p = world(B, p, q.id, best); } }
  const wings = B.wings.map(g => ({ g, to: wingDown(B, bed, g) }));
  return {
    drop,
    frame(k, u) {
      const part = (v, i) => (Array.isArray(v) ? v[i] ?? v.at(-1) : v || 0);
      let pose = trunkAt(k.x * u, { fore: k.fore || 0, hind: k.hind || 0, pitch: k.pitch });
      N.forEach((p, i) => { pose = world(B, pose, p.id, k.lie ? neck[i] * k.lie : part(k.neck, i)); });
      if (B.head) {
        pose = world(B, pose, "head", k.lie ? head * k.lie : k.head || 0);
        if (k.jaw && has("jaw")) pose.rot.jaw = Math.round(k.jaw);
        const over = lowOf(B, pose, tops) - ground;
        if (over > 0 || (k.lie === 1 && over < 0)) { const q = at(pose, "head"), by = over > 0 ? over : Math.max(over, -sunk - 2); pose = T.putPart(B.bones, pose, "head", { x: q.P.x, y: q.P.y - by, angle: q.angle }); }
      }
      B.tail.forEach((p, i) => { pose = world(B, pose, p.id, k.down ? lerp(part([8, 12, 14], i), tail[i], k.down) : part(k.tail, i)); });
      pose = tailUp(B, pose);
      if (k.down === 1 && B.tail.length) { const ids = B.tail.map(p => p.id); for (let i = 0; i < 8 && lowOf(B, pose, ids) < ground - 1; i++) { const p = { ...pose, rot: { ...pose.rot, [ids[0]]: (pose.rot[ids[0]] || 0) - 3 } }; if (lowOf(B, p, ids) > ground) break; pose = p; } }
      for (const { g, to } of wings) pose = wingAt(B, pose, g, k, to);
      for (const l of legs) {
        const s = k.legs?.[l.pair];
        if (s || (folded.has(l.id) && (k.fore || k.hind))) pose = legAt(pose, l, s);
        else {
          const top = l.two ? l.up : l.low, A = at({ ...pose, shift: { ...pose.shift, [top]: { x: 0, y: 0 } } }, top).P, q = stand(B, pose, l, { shin: l.two && !l.paw ? bendFor(l, A, l.foot) : 0, flat: false });
          pose = A.y - at(q, top).P.y > 0.1 * B.D + 1 ? legAt(pose, l, 0.3) : q;   // (folded as far as it goes: it slips away)
        }
      }
      return tidyPose(onGround(B, pose));
    }
  };
}

/** [a, b, c, d] · (x, y) = (a x + b y, c x + d y): the matrix that takes p to P and q to Q */
function taking(p, q, P, Q) { const d = p.x * q.y - p.y * q.x; return [(P.x * q.y - Q.x * p.y) / d, (Q.x * p.x - P.x * q.x) / d, (P.y * q.y - Q.y * p.y) / d, (Q.y * p.x - P.y * q.x) / d]; }
const polar = (dir, l) => ({ x: l * Math.cos(dir * DEG), y: l * Math.sin(dir * DEG) });
/**
 * Where a wing ends up on the ground: the arm points back along the body, shorter (it lies away from us), the leading edge goes from there down to the ground. Two directions are known, so the whole wing
 * is squeezed and slanted that way. One in one piece, or with both halves in a line: it points back and down and gets narrower.
 * → at(t): the matrix
 */
function wingDown(B, bed, g) {
  const A = T.placements(B.bones, bed).map.get(g.id).P, h = B.ground - 1 - A.y - (g.side === "back" ? 2 : 0), p = polar(g.arm, g.la), q = polar(g.lead, g.ll || 1), fan = g.tip ? (p.x * q.y - p.y * q.x) / Math.max(1, g.la * g.ll) : 0;
  if (g.tip && Math.abs(fan) > 0.4) {
    const back = v => (g.s < 0 ? wrap(180 - v) : v), armTo = back(g.side === "back" ? -172 : -162), la = (g.side === "back" ? 0.66 : 0.74) * g.la, wy = h - la * Math.sin(armTo * DEG), ll = 0.82 * g.ll, leadTo = back(180 - clamp(Math.asin(clamp(wy / ll, 0, 1)) / DEG, 0, 70));
    return t => { const P = polar(g.arm + t * wrap(armTo - g.arm), lerp(g.la, la, t)), Q = polar(g.lead + t * wrap(leadTo - g.lead), lerp(g.ll, ll, t)), M = taking(p, q, P, Q); return M; };
  }
  const long = far(g.A, g.end), dir = dirOf(g.A, g.end), down = clamp(Math.asin(clamp(h / Math.max(1, long), 0, 1)) / DEG, 0, 60), to = g.s < 0 ? down : 180 - down;
  return t => { const a = dir + t * wrap(to - dir), k = lerp(1, 0.55, t), c = Math.cos(a * DEG), s = Math.sin(a * DEG), C = Math.cos(dir * DEG), S = Math.sin(dir * DEG); return [c * C + k * s * S, c * S - k * s * C, s * C - k * c * S, s * S + k * c * C]; };
}
function wingAt(B, pose, g, k, to) {
  const ids = [g.id, g.tip].filter(Boolean), room = B.ground + 1 - T.placements(B.bones, pose).map.get(g.id).P.y;
  if (!k.wing) {
    const q = world(B, pose, g.id, g.s * (k.arm || 0)), p = g.tip ? world(B, q, g.tip, g.s * (k.fan || 0)) : q;
    if (lowOf(B, p, ids) <= B.ground) return p;
  }
  // (what would go into the ground is pressed flat on it)
  let M = to(k.wing || 0);
  for (let i = 0; i < 4; i++) {
    const low = Math.max(...g.hull.map(([x, y]) => M[2] * x + M[3] * y));
    if (!i && low > room) M = [M[0], M[1], M[2] * Math.max(0.1, room / low), M[3] * Math.max(0.1, room / low)];
    let p = shape(B, pose, g.id, M); if (g.tip) p = shape(B, p, g.tip, M);
    const over = lowOf(B, p, ids) - B.ground;
    if (over <= 0 || i === 3) return p;
    const s = clamp((room - over - 0.5) / Math.max(1, room), 0.3, 0.97); M = [M[0], M[1], M[2] * s, M[3] * s];
  }
}
/**
 * A part drawn through a matrix without a mirror in it (world directions), as a pose can say it: another size (wider, higher, slanted), then a turn (flyer.js, shaped())
 */
function shape(B, pose, id, [a, b, c, d]) {
  const p = B.byId.get(id), kx = Math.hypot(a, c) || 1e-6, ky = (a * d - b * c) / kx, s = (a * b + c * d) / kx, angle = Math.round(Math.atan2(c, a) / DEG);
  const W = Math.max(1, Math.round(p.w * kx)), H = Math.max(1, Math.round(p.h * Math.max(0.02, ky))), lean = clamp(Math.round(-s / Math.max(0.1, ky) * (H - 1)), -2 * H, 2 * H), size = Object.fromEntries(Object.entries({ w: W - p.w, h: H - p.h, lean }).filter(([, v]) => v));
  const out = world(B, pose, id, angle);
  return Object.keys(size).length ? { ...out, size: { ...out.size, [id]: size } } : out;
}

export function animationFor(rig, id) {
  if (!Object.hasOwn(TEMPLATES, id)) return null;
  const B = frameOf(rig);
  return B ? { id, ...TEMPLATES[id](B) } : { id, fps: 8, loop: id === "walk" || id === "idle", frames: [still(), still(), still(), still()] };
}
