/**
 * The templates as they were before (version 1, 2026-12-07) for rigs cut from the standing picture — only to recognise
 * actions that were saved from them and never changed, so those can get the new motion (web/js/rig.js). Don't improve
 * anything here: the numbers have to come out as they did then. (Rigs from an AI parts sheet: the templates are the same.)
 */
import { forwardKinematics, restInfo, poseFromWorld, handFor, groundPose, restDirection, posePlacements, templateTools } from "./rig.js";
const { chain, pivotOf, boxOf, turn, wrapDeg, num, DEG, sizeOf, weaponInfo, liftDir, holdWeapon, ankleOf } = templateTools;

/** how far a thigh leans at rest, degrees from straight down (+ = the knee is behind the hip) */
const leanOf = (rig, id) => (chain(rig).has(id) ? Math.max(-40, Math.min(40, wrapDeg(restDirection(rig, id) - 90))) : 0);

/**
 * Feet on the feet line, leg by leg, with the body at the height the pose says (an even bob, however differently the two
 * legs were drawn): each leg is moved up / down at the hip (under the belt nobody sees it), at most `most` pixels — what
 * the carrying leg `stance` (a lower leg) can't reach that way, the body moves. clear: pixels the other sole has to stay
 * above the line (0 = it stands on it too).
 */
function plantFeet(rig, pose, stance, clear = 0, most = 5) {
  const other = stance === "leg_front_lower" ? "leg_back_lower" : "leg_front_lower", by = restInfo(rig).by;
  /** how far the sole is above the line */
  const gap = (p, id) => { const m = posePlacements(rig, p).map.get(id); return m && m.spr.w ? by - (m.y + m.spr.h - 1) : null; };
  const move = (p, id, down) => {
    const hip = id.replace("lower", "upper"), sh = (p.shift && p.shift[hip]) || {};
    return down ? { ...p, shift: { ...p.shift, [hip]: { x: num(sh.x), y: num(sh.y) + down } } } : p;
  };
  const cut = v => Math.max(-most, Math.min(most, v));
  if (gap(pose, stance) === null) return groundPose(rig, pose);
  pose = move(pose, stance, cut(gap(pose, stance)));
  pose = { ...pose, y: num(pose.y) + gap(pose, stance) };
  const g = gap(pose, other);
  return g === null ? pose : move(pose, other, cut(clear ? Math.min(0, g - clear) : g));
}

/** the near arm carrying a weapon: elbow bent, the fist in front of the belly, so the blade doesn't cover the face */
const carry = (lift, by = 0) => ({ arm_front_upper: liftDir(88 + by, lift), arm_front_lower: liftDir(38 + by, lift) });

function walkCut(rig, opts) {
  // one leg over the cycle: where the foot is (1 = a step in front of the body, −1 = behind), the turn of the shin
  // (0 = the foot is flat), pixels the sole is lifted. Frames 0–3 it carries the body, 4 is the push-off, 5–7 it swings.
  const path = [1, 0.55, 0.05, -0.5, -1, -0.9, -0.1, 0.75], shin = [-6, 0, 0, 0, 7, 28, 20, -4], clear = [0, 0, 0, 0, 0, 2, 2, 1];
  const fk = forwardKinematics(rig, {}), { byId, has } = chain(rig), H = num(rig.height) || restInfo(rig).height || 54;
  const W = weaponInfo(rig, opts), frames = [], legs = {};
  for (const side of ["front", "back"]) {
    const u = `leg_${side}_upper`, l = `leg_${side}_lower`;
    if (!has(u)) continue;
    const foot = has(l) ? ankleOf(byId.get(l)) : { x: 0, y: 0 }, k = has(l) ? fk[l] : fk[u], dx = k.x - fk[u].x, dy = k.y - fk[u].y;
    legs[side] = { u, l, hip: fk[u].x, len: Math.max(1, Math.hypot(dx, dy)), lean: leanOf(rig, u), foot, at: fk[u].x + dx + foot.x };
  }
  const both = legs.front && legs.back, list = Object.values(legs);
  const mid = list.length ? list.reduce((s, g) => s + g.hip, 0) / list.length : 0;
  const step = Math.max(0.1 * H, Math.min(0.14 * H, both ? Math.abs(legs.front.at - legs.back.at) / 2 : 0));
  for (let i = 0; i < 8; i++) {
    const s = Math.cos(2 * Math.PI * i / 8), world = {}, shift = {};
    for (const [side, g] of Object.entries(legs)) {
      const q = side === "front" ? i : (i + 4) % 8, hx = Math.round(0.022 * H * (side === "front" ? s : -s));   // the hips turn with the step
      const [ax] = turn(g.foot.x, g.foot.y, shin[q]);
      const sin = (g.hip + hx + ax - (mid + path[q] * step)) / g.len;
      world[g.u] = Math.round(Math.asin(Math.max(-0.72, Math.min(0.72, sin))) / DEG) - g.lean;
      world[g.l] = shin[q];
      if (hx) shift[g.u] = { x: hx, y: 0 };
    }
    const stance = `leg_${i < 4 ? "front" : "back"}_lower`, off = clear[4 + (i % 4)];
    frames.push(holdWeapon(rig, W, -45, (lift, wp) => plantFeet(rig, poseFromWorld(rig, {
      world: {
        ...world,
        ...(opts && opts.weapon ? {} : { arm_front_upper: 14 * s - lift, arm_front_lower: 14 * s - 6 - 10 * Math.max(0, -s) - lift }),
        arm_back_upper: -7 * s, arm_back_lower: -7 * s - 2 - 5 * Math.max(0, s),
        skirt: [-7, -7, 0, 0][i % 4], cape: [3, 6, 6, 3][i % 4]
      },
      dir: opts && opts.weapon ? carry(lift, 5 * s) : {},
      y: [1, 1, 0, 0][i % 4] * Math.max(1, Math.round(H / 64)), shift, weapon: wp
    }), stance, off * Math.max(1, Math.round(H / 64)))));
  }
  return { id: "walk", fps: 10, loop: true, frames };
}

function swingCut(rig, opts) {
  // the far leg stands in front, the near one behind, as a right-hander steps into the blow; step: how much wider
  const K = [
    { lean: 0, fu: 85, fl: 35, wp: -45, bu: 95, bl: 80, step: 0 },
    { lean: -8, fu: -115, fl: -150, wp: -135, behind: true, bu: 80, bl: 62, step: 0 },
    { lean: 4, fu: 15, fl: -5, wp: -45, bu: 90, bl: 75, step: 4 },
    { lean: 10, fu: 40, fl: 30, wp: 45, bu: 110, bl: 100, step: 8 },
    { lean: 12, fu: 70, fl: 75, wp: 135, bu: 115, bl: 105, step: 8 },
    { lean: 4, fu: 80, fl: 40, wp: -45, bu: 100, bl: 85, step: 3 }
  ];
  const lf = leanOf(rig, "leg_front_upper"), lb = leanOf(rig, "leg_back_upper"), W = weaponInfo(rig, opts);
  const near = Math.max(lf, 12), far = Math.min(lb, -14);
  const frames = K.map(k => holdWeapon(rig, W, k.wp, (lift, wp) => plantFeet(rig, poseFromWorld(rig, {
    world: {
      torso: k.lean, head: 0, skirt: k.lean > 8 ? 6 : 0, cape: k.lean < 0 ? 0 : k.lean + 4,
      leg_front_upper: near + k.step - lf, leg_front_lower: 0, leg_back_upper: far - k.step - lb, leg_back_lower: 0
    },
    dir: { arm_front_upper: liftDir(k.fu, lift), arm_front_lower: liftDir(k.fl, lift), arm_back_upper: k.bu, arm_back_lower: k.bl },
    weapon: wp, weaponBehind: Boolean(k.behind)
  }), "leg_front_lower")));
  return { id: "swing", fps: 12, loop: false, frames };
}

/** the cape of a lying figure: turned under the body until it doesn't hold it up (a cape flares backwards = downwards now) */
function tuckCape(rig, build) {
  for (let more = 0; more <= 60; more += 5) {
    const pose = build(more), { list } = posePlacements(rig, pose), cape = boxOf(list.filter(p => p.id === "cape")), body = boxOf(list.filter(p => p.id !== "cape"));
    if (!cape || !body || cape.y1 <= body.y1 + 1 || more === 60) return groundPose(rig, pose);
  }
}

function deathCut(rig) {
  // lying: the legs straight along the ground, however far apart they stood
  const k = sizeOf(rig), lf = leanOf(rig, "leg_front_upper"), lb = leanOf(rig, "leg_back_upper");
  const K = [
    { x: 0, torso: -12, head: -14, fu: -45, fl: -70, bu: -25, bl: -40, f: [-8, 0], b: [0, 0], cape: -4 },
    { x: -1, torso: 10, head: 15, fu: 10, fl: 0, bu: 5, bl: 0, f: [-34, 12], b: [-30, 8], cape: 12 },
    { x: -3, torso: -35, head: -40, fu: -60, fl: -90, bu: -45, bl: -70, f: [-45, -10], b: [-35, -5], cape: -25 },
    { x: -5, torso: -65, head: -68, fu: -95, fl: -115, bu: -80, bl: -100, f: [-75, -50], b: [-62, -45], cape: -62 },
    { x: -6, torso: -90, head: -90, fu: -80, fl: -100, bu: -80, bl: -90, f: [-90 - lf, -104], b: [-94 - lb, -98], cape: -90 },
    { x: -6, torso: -90, head: -90, fu: -90, fl: -90, bu: -90, bl: -90, f: [-90 - lf, -90], b: [-90 - lb, -90], cape: -90 }
  ];
  const frames = K.map(f => tuckCape(rig, more => poseFromWorld(rig, {
    x: Math.round(f.x * k),
    world: {
      torso: f.torso, head: f.head, cape: f.cape - (f.torso < -30 ? more : 0),
      leg_front_upper: f.f[0], leg_front_lower: f.f[1], leg_back_upper: f.b[0], leg_back_lower: f.b[1],
      arm_front_upper: f.fu, arm_front_lower: f.fl, arm_back_upper: f.bu, arm_back_lower: f.bl
    }
  })));
  return { id: "death", fps: 8, loop: false, frames };
}

function idleCut(rig, opts) {
  const d = Math.max(1, Math.round(sizeOf(rig))), W = weaponInfo(rig, opts);
  const frames = [0, 0, 1, 1].map(k => {
    const down = k * d, legs = { x: 0, y: -down };
    return holdWeapon(rig, W, -45, (lift, wp) => poseFromWorld(rig, {
      y: down, shift: down ? { leg_front_upper: legs, leg_back_upper: legs } : null,
      world: lift ? { arm_front_upper: -lift, arm_front_lower: -lift } : {},
      dir: opts && opts.weapon ? carry(lift) : {},
      weapon: wp
    }));
  });
  return { id: "idle", fps: 4, loop: true, frames };
}

const OLD = { walk: walkCut, idle: idleCut, swing: swingCut, death: deathCut };

/** what animationFor(rig, id, opts) gave in version 1 for a rig cut from the standing picture, or null */
export const oldAnimationFor = (rig, id, opts = {}) => (OLD[id] ? OLD[id](rig, opts) : null);
