/**
 * The templates as they were before (version 1, 2026-12-07; versions 2 to 6, 2026-12-07 night to 12-08, at the end) for rigs cut
 * from the standing picture — only to recognise actions that were saved from them and never changed, so those can get the
 * new motion (web/js/rig.js). Don't improve anything here: the numbers have to come out as they did then. (Rigs from an AI
 * parts sheet: the templates are the same.)
 */
import { forwardKinematics, restInfo, poseFromWorld, handFor, groundPose, restDirection, posePlacements, isRobe, cleanWeaponDir, sideLook, withFeet, templateTools, poseTools, motionTools } from "./rig.js";
import { normAngle } from "./hands.js";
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

// ─── version 2 ─────────────────────────────────────────────────────────────────

const V2 = (() => {
const { placements, pxOf, shifts, putLeg, putPart, offGround, notUnder, soleOf } = poseTools, { turnThing } = templateTools;
const putFoot = (rig, pose, side, at) => putLeg(rig, pose, { upper: `leg_${side}_upper`, lower: `leg_${side}_lower` }, at);

/** the near arm carrying a weapon: elbow bent, the fist in front of the belly, so the blade doesn't cover the face */
const GUARD = { fu: 88, fl: 38 };
const carry = (lift, by = 0) => ({ arm_front_upper: liftDir(GUARD.fu + by, lift), arm_front_lower: liftDir(GUARD.fl, lift) });

function walkCut(rig, opts) {
  const px = pxOf(rig), H = num(rig.height) || restInfo(rig).height || 54, d = Math.max(2, Math.round(H / 15));
  // one leg over the cycle: heel strike, down, passing, up, push-off on the toe, then the swing: lifted, passing, reaching.
  // x: the foot, in d = what the ground moves per frame: a standing foot goes back by exactly d every frame
  const leg = [
    { x: 2, shin: -16 }, { x: 1 }, { x: 0 }, { x: -1 }, { x: -2, shin: 22 },
    { x: -1.7, shin: 38, up: 3 }, { x: 0.2, shin: 24, up: 4 }, { x: 1.9, shin: -6, up: 2 }
  ];
  const bob = [0, 1, 0, -1];                                  // contact, down, passing, up
  const wave = [1, 1, 0, -1, -1, -1, 0, 1];                   // near leg in front … far leg in front
  const at = (list, i) => list[((i % list.length) + list.length) % list.length];
  const { byId, has } = chain(rig), rest = placements(rig, {}).map, W = weaponInfo(rig, opts), armed = Boolean(opts && opts.weapon), held = heldOf(rig), frames = [];
  const legs = ["front", "back"].filter(s => has(`leg_${s}_lower`)), hips = legs.map(s => (rest.get(`leg_${s}_upper`) || rest.get(`leg_${s}_lower`)).P.x);
  const mid = hips.reduce((a, b) => a + b, 0) / Math.max(1, hips.length);
  const home = Object.fromEntries(legs.map(s => [s, mid - rest.get(`leg_${s}_lower`).P.x - ankleOf(byId.get(`leg_${s}_lower`)).x]));
  for (let i = 0; i < 8; i++) {
    const s = wave[i], late = at(wave, i - 1), y = px(at(bob, i)), was = px(at(bob, i - 1));
    const shift = shifts({
      // the shoulders turn against the hips, the elbows follow a frame later, the head and the cape bob a frame later
      // (the far arm only moves, it doesn't turn: a hand half behind the body would seem to swell and shrink)
      arm_front_upper: { x: px(-s) }, arm_front_lower: { x: px(-late) }, arm_back_upper: { x: px(s) + px(1) }, arm_back_lower: { x: px(late) },
      head: { y: was - y }, cape: { y: was - y },
      // the thigh that comes forward pushes the skirt, then it falls back (moved, not turned: a turn breaks its pattern)
      skirt: { x: px([1, 1, 0, -1][i % 4]), y: was - y }
    });
    frames.push(holdWeapon(rig, W, -45, (lift, wp) => {
      let pose = poseFromWorld(rig, {
        y, shift,
        world: {
          ...(armed ? {} : { arm_front_upper: 20 * Math.cos(Math.PI * i / 4) - lift, arm_front_lower: 20 * Math.cos(Math.PI * (i - 1) / 4) - 14 - lift }),
          cape: [9, 7, 4, 6][i % 4]
        },
        dir: armed ? carry(lift, 10 * s) : {}, weapon: wp
      });
      for (const [k, side] of [["front", i], ["back", i + 4]].map(([a, b]) => [b, a])) if (legs.includes(side)) {
        const f = at(leg, k);
        pose = putFoot(rig, pose, side, { dx: Math.round(home[side]) + Math.round(f.x * d), up: px(f.up || 0), shin: f.shin || 0 });
      }
      return held ? carryHeld(rig, pose, held, held.stands && !(armed && held.side === "front") ? STICK[i] : null, d) : pose;
    }));
  }
  return { id: "walk", fps: 10, loop: true, frames };
}

function idleCut(rig, opts) {
  const px = pxOf(rig), W = weaponInfo(rig, opts), armed = Boolean(opts && opts.weapon), held = heldOf(rig), { has } = chain(rig);
  // breathing in: the chest rises, then the shoulders, then the head, last the hand with the weapon; out in the same order
  const chest = [0, 1, 1, 1, 0, 0, 0, 0], arms = [0, 1, 1, 1, 1, 0, 0, 0], head = [0, 0, 1, 1, 1, 1, 0, 0], hand = [0, 0, 0, 1, 1, 1, 0, 0], cape = [0, 0, 0, 3, 3, 3, 3, 0];
  const frames = chest.map((c, i) => holdWeapon(rig, W, -45, (lift, wp) => {
    const up = -px(c), legs = { y: -up }, of = (v, par) => -px(v) - par;
    const pose = poseFromWorld(rig, {
      y: up,
      shift: shifts({
        leg_front_upper: legs, leg_back_upper: legs, skirt: legs,
        ...(has("leg_front_upper") ? {} : { leg_front_lower: legs }), ...(has("leg_back_upper") ? {} : { leg_back_lower: legs }), cape: { y: of(arms[i], up) }, head: { y: of(head[i], up) },
        arm_front_upper: { y: of(arms[i], up) }, arm_back_upper: { y: of(arms[i], up) },
        arm_front_lower: { y: px(arms[i]) - px(hand[i]) }, arm_back_lower: { y: px(arms[i]) - px(hand[i]) }
      }),
      world: { cape: cape[i], ...(lift ? { arm_front_upper: -lift, arm_front_lower: -lift } : {}) },
      dir: armed ? carry(lift) : {}, weapon: wp
    });
    // (leaning on a staff: hand and staff stay where they are)
    return held ? carryHeld(rig, pose, held, held.stands && !(armed && held.side === "front") ? { x: 0 } : null) : pose;
  }));
  return { id: "idle", fps: 5, loop: true, frames };
}

/** swingCut / swingHeld: which arm does what. arm: the one that strikes; a sword drawn in the far hand is swung by the far arm */
function swingCut(rig, opts) {
  // x, y: the body; lean: the torso; fu / fl: near arm; wp: the weapon; bu / bl: far arm; far / near: the feet (far = in front)
  const guard = { x: 0, y: 0, lean: 0, ...GUARD, wp: -45, bu: 85, bl: 80 };
  const K = [
    { ...guard },
    { x: -1, y: 0, lean: 0, fu: 108, fl: -78, wp: -90, bu: 82, bl: 72 },
    { x: -3, y: 1, lean: -8, fu: 190, fl: -110, wp: -135, behind: true, bu: 65, bl: 45, far: { dx: -1, up: 1, shin: -6 } },
    { x: -4, y: 1, lean: -10, fu: 205, fl: -120, wp: -135, behind: true, bu: 60, bl: 40, far: { dx: 0, up: 3, shin: -10 } },
    { x: 2, y: 0, lean: 2, fu: -80, fl: -60, wp: -90, bu: 90, bl: 70, far: { dx: 6, up: 4, shin: -12 }, near: { shin: 8 } },
    { x: 6, y: 2, lean: 8, fu: -20, fl: 0, wp: 0, bu: 110, bl: 100, far: { dx: 10, shin: -12 }, near: { shin: 18 } },
    { x: 8, y: 4, lean: 14, fu: 25, fl: 35, wp: 45, bu: 130, bl: 125, far: { dx: 10 }, near: { shin: 26 } },
    { x: 8, y: 4, lean: 14, fu: 30, fl: 40, wp: 45, bu: 132, bl: 130, far: { dx: 10 }, near: { shin: 26 } },
    { x: 7, y: 3, lean: 10, fu: 40, fl: 40, wp: 45, bu: 120, bl: 110, far: { dx: 10 }, near: { shin: 22 } },
    { x: 4, y: 1, lean: 5, fu: 65, fl: 25, wp: 0, bu: 100, bl: 90, far: { dx: 6, up: 2, shin: -4 }, near: { shin: 10 } },
    { x: 1, y: 0, lean: 0, fu: 84, fl: 34, wp: -45, bu: 88, bl: 82, far: { dx: 1 } }
  ];
  const px = pxOf(rig), W = weaponInfo(rig, opts), rest = placements(rig, {}).map, kf = rest.get("leg_back_lower"), kn = rest.get("leg_front_lower");
  // a sword drawn in the hand (no weapon from the library): the hand that has it strikes, with it
  const held = heldOf(rig), blade = held && !opts?.weapon ? held : null, robe = isRobe(rig), A = blade?.side === "back" ? ["back", "front"] : ["front", "back"];
  // a figure drawn with its feet together steps further, so the lunge has a stance too
  const wide = kf && kn ? Math.max(0, Math.round(0.3 * (num(rig.height) || 54)) - px(10) - Math.max(0, Math.round(kf.P.x - kn.P.x))) : 0;
  const foot = f => ({ dx: px(f?.dx || 0) + Math.round(wide * Math.max(0, f?.dx || 0) / 10), up: px(f?.up || 0), shin: f?.shin || 0 });
  const frames = K.map((k, i) => {
    const was = K[Math.max(0, i - 1)];
    const asDrawn = blade && (i === 0 || i === K.length - 1);   // starts and ends the way it stands
    const stay = held && !blade && held.side === "back";   // the far arm just holds its staff
    const cloth = robe ? { bend: { skirt: { x: -Math.round(px(k.x) * 0.6) } } } : {};   // the hem comes after the body
    const pose = offGround(rig, holdWeapon(rig, W, k.wp, (lift, wp) => {
      let pose = poseFromWorld(rig, {
        x: px(k.x), y: px(robe ? k.y / 2 : k.y), ...cloth,
        world: { torso: k.lean, head: 0, skirt: 0, cape: Math.max(-6, Math.min(16, 3 * (k.x - was.x))), ...(stay ? { arm_back_upper: 0, arm_back_lower: 0 } : {}) },
        dir: asDrawn ? {} : { [`arm_${A[0]}_upper`]: liftDir(k.fu, lift), [`arm_${A[0]}_lower`]: liftDir(k.fl, lift), ...(stay ? {} : { [`arm_${A[1]}_upper`]: k.bu, [`arm_${A[1]}_lower`]: k.bl }) },
        weapon: wp, weaponBehind: Boolean(k.behind)
      });
      pose = putFoot(rig, pose, "back", foot(k.far));
      return putFoot(rig, pose, "front", foot(k.near));
    }), robe ? ["cape"] : undefined);
    return notUnder(rig, held || robe ? robeUp(rig, held ? carryHeld(rig, pose, held, null, 0, blade && !asDrawn ? k.wp - held.dir : 0) : pose) : pose);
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
 */
function lieDown(rig, pose, legs, more = p => p) {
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
  for (let t = 0, h = pose; t <= 55; t += 5) {
    h = t ? { ...pose, rot: { ...pose.rot, head: normAngle(num(pose.rot && pose.rot.head) + t) } } : pose;
    if ((gap(h, ["head"]) ?? 0) >= -px(7) - 1) { pose = h; break; }
    if (t === 55) pose = { ...pose, rot: { ...pose.rot, head: normAngle(num(pose.rot && pose.rot.head) + 45) } };
  }
  for (const [id, ids, up, down] of [["head", ["head"], 7, 4], ["arm_front_upper", ["arm_front_upper", "arm_front_lower"], 8, 2]]) {
    const v = gap(pose, ids);
    if (v !== null) pose = move(pose, id, "torso", clamp(v, up, down));
  }
  for (const [side, above] of legs ? [["front", 0], ["back", 2]] : [["front", 0]]) {
    const hip = `leg_${side}_upper`, knee = `leg_${side}_lower`;
    let v = gap(pose, [hip, knee]);
    if (v !== null) pose = move(pose, hip, "torso", clamp(v - px(above), 5, 5));
    v = gap(pose, [knee]);
    if (v !== null) pose = move(pose, knee, hip, clamp(v - px(above), 2, 2));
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

function deathCut(rig) {
  // knocked back, one foot steps back to catch the weight, the balance is gone, over backwards, down, the legs follow, still
  const px = pxOf(rig), rest = placements(rig, {}).map;
  /** turns a thigh from as it stands to straight down */
  const lean = id => (chain(rig).has(id) ? Math.max(-40, Math.min(40, wrapDeg(restDirection(rig, id) - 90))) : 0), lf = lean("leg_front_upper"), lb = lean("leg_back_upper");
  const K = [
    { x: -3, y: 0, torso: -10, head: -14, fu: -50, fl: -75, bu: -35, bl: -55, cape: 6, near: {}, far: { shin: -8 } },
    { x: -7, y: 2, torso: -18, head: -10, fu: -40, fl: -80, bu: -40, bl: -70, cape: -6, near: { dx: -7, shin: 12 }, far: { shin: -20 } },
    { x: -10, y: 5, torso: -30, head: -24, fu: -60, fl: -95, bu: -55, bl: -85, cape: -20, near: { dx: -7, shin: 10 }, far: { dx: 2, up: 5, shin: -30 } },
    { x: -12, y: 12, torso: -52, head: -46, fu: -90, fl: -115, bu: -80, bl: -105, cape: -40, near: { dx: 4, shin: -14 }, far: { dx: 7, up: 10, shin: -48 } },
    { x: -12, torso: -76, head: -70, fu: -110, fl: -130, bu: -100, bl: -125, f: [-95, -50], b: [-100, -62], cape: -70 },
    { x: -12, torso: -90, head: -90, fu: -120, fl: -135, bu: -110, bl: -130, f: [-104, -70], b: [-115, -82], cape: -90, lie: 1 },
    { x: -12, torso: -90, head: -84, fu: -90, fl: -90, bu: -94, bl: -98, f: [-90 - lf, -93], b: [-94 - lb, -96], cape: -90, lie: 2 },
    { x: -12, torso: -90, head: -90, fu: -90, fl: -90, bu: -90, bl: -90, f: [-90 - lf, -90], b: [-90 - lb, -90], cape: -90, lie: 2 }
  ];
  const foot = f => ({ dx: px(f.dx || 0), up: px(f.up || 0), shin: f.shin || 0 });
  const frames = K.map(f => {
    const build = more => poseFromWorld(rig, {
      x: px(f.x), y: px(f.y || 0),
      world: {
        torso: f.torso, head: f.head, cape: f.cape - (f.torso < -60 ? more : 0),
        ...(f.f ? { leg_front_upper: f.f[0], leg_front_lower: f.f[1], leg_back_upper: f.b[0], leg_back_lower: f.b[1] } : {}),
        arm_front_upper: f.fu, arm_front_lower: f.fl, arm_back_upper: f.bu, arm_back_lower: f.bl
      }
    });
    if (f.f || !rest.has("leg_front_lower")) return f.lie ? lieDown(rig, tuckCape(rig, build), f.lie > 1) : tuckCape(rig, build);
    return notUnder(rig, offGround(rig, putFoot(rig, putFoot(rig, build(0), "back", foot(f.far)), "front", foot(f.near))));   // (short legs: the knee)
  });
  return { id: "death", fps: 10, loop: false, frames };
}

// ── a thing drawn in the hand (slice.js: the part `held`) ──

/**
 * { side: the hand that has it; dir: where its long end points at rest (degrees); pole: held somewhere in the middle (staff,
 * spear); stands: … upright with its foot on the ground; blade: a long thing held at its end (sword, club, torch) }, null = none
 */
function heldOf(rig) {
  const { byId, has } = chain(rig);
  if (!has("held")) return null;
  const p = byId.get("held"), pv = pivotOf(p), rest = restInfo(rig), m = placements(rig, {}).map.get("held");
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
  const H = num(rig.height) || rest.height || 54, long = reach + other, pole = long >= 0.5 * H && other >= 0.25 * reach;
  return {
    side: /front/.test(p.parent || "") ? "front" : "back", arm: p.parent, dir: Math.round(dir), pole, blade: !pole && reach >= 0.25 * H && reach > 2 * other,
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
  const rest = placements(rig, {}).map, by = restInfo(rig).by, arm = held.arm;
  if (at && arm && rest.has(arm)) {
    const a = rest.get(arm).P, x = Math.round(at.x * d), y = -Math.round(at.up || 0);
    pose = putPart(rig, pose, arm, { x: a.x + x, y: a.y + y, angle: 0 });
    // the upper arm comes half the way
    const up = arm.replace("_lower", "_upper"), sh = pose.shift?.[arm];
    if (up !== arm && rest.has(up) && sh) pose = putPart(rig, { ...pose, shift: { ...pose.shift, [up]: { x: Math.round(sh.x / 3), y: 0 } } }, arm, { x: a.x + x, y: a.y + y, angle: 0 });
  }
  const turned = q => { const m = placements(rig, q).map, par = m.get(arm), { held: _, ...rot } = q.rot || {}, r = normAngle(angle - (par ? par.angle : 0)); return { ...q, rot: r ? { ...rot, held: r } : rot }; };
  pose = turned(pose);
  const m = placements(rig, pose).map, h = m.get("held"), a = m.get(arm), over = h && h.spr.w ? h.y + h.spr.h - 1 - by : 0;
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
function swingHeld(rig, held) {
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
  const frames = K.map((k, i) => {
    const was = K[Math.max(0, i - 1)], late = (was.x || 0) - (k.x || 0), bx = px(k.x || 0), hx = px(k.hx || 0), hy = px(k.hy || 0);
    let pose = poseFromWorld(rig, {
      x: bx, y: px(k.y || 0),
      // the head goes first into the blow, the other arm swings against it, the hem comes after
      shift: shifts({ head: { x: Math.sign(bx) * (Math.abs(k.x || 0) > 3 ? 1 : 0) }, [`arm_${other}_upper`]: { x: -px((k.hx || 0) / 5) }, [`arm_${other}_lower`]: { x: -px((k.hx || 0) / 5) } }),
      bend: robe && bx ? { skirt: { x: Math.round(-bx * 0.7) } } : null,
      world: { cape: Math.max(-6, Math.min(16, -3 * late)) }
    });
    for (const [side, f] of [["back", k.far], ["front", k.near]]) pose = putFoot(rig, pose, side, foot(f));
    if (arm && rest.has(arm)) {
      const a = rest.get(arm).P, to = { x: a.x + bx + hx, y: a.y + px(k.y || 0) + hy, angle: 0 };
      if (up !== arm && rest.has(up)) pose = { ...pose, shift: { ...pose.shift, [up]: { x: Math.round(hx / 2), y: Math.round(hy / 2) } } };
      pose = putPart(rig, pose, arm, to);
    }
    return robeUp(rig, offGround(rig, carryHeld(rig, pose, held, null, 0, turnOf(k.t || 0)), robe ? ["cape"] : undefined));
  });
  return { id: "swing", fps: 14, loop: false, frames };
}

/**
 * Dying with something in the hand: the figure falls as if it had nothing, the thing is let go after two frames, topples
 * forward and lies flat on the ground in front of the feet.
 */
function dropHeld(rig, fall) {
  const held = heldOf(rig);
  if (!held) return fall(rig);
  const bare = { ...rig, parts: rig.parts.filter(p => p.id !== "held") }, an = fall(bare), by = restInfo(rig).by, lower = by - restInfo(bare).by;
  const { byId } = chain(rig), p = byId.get("held"), pv = pivotOf(p), px = pxOf(rig), GO = 2;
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
  an.frames = an.frames.map((q, i) => {
    if (lower > 0 && i >= GO) q = { ...q, y: num(q.y) + lower };
    if (i > GO + 2) q = armDown(rig, q);
    if (i < GO) {
      q = carryHeld(rig, q, held, held.stands ? { x: -i, up: 0 } : null, 1, held.stands ? 0 : -8 * (i + 1));
      const m = placements(rig, q).map.get("held"), [cx, cy] = turn(held.mid.x, held.mid.y, m.angle);
      from = { a: m.angle, x: m.P.x + cx, y: m.P.y + cy };
      return q;
    }
    const k = path[Math.min(path.length - 1, i - GO)], a = Math.round(from.a + wrapDeg(lie - from.a) * k), [cx, cy] = turn(held.mid.x, held.mid.y, a);
    const x = Math.round(from.x + px(8) * k - cx - 0.5) + 0.5, t = i - GO + 1, y = held.stands ? on(a) : Math.min(on(a), Math.round(from.y + px(2.2 * t * t) - cy));
    return putPart(rig, q, "held", { x: x + pv.x - Math.floor(pv.x) - 0.5, y: k === 1 ? on(a) : y, angle: a });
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
  const frames = wave.map((s, i) => {
    const late = at(wave, i - 1), y = px(at(bob, i)), was = px(at(bob, i - 1));
    return holdWeapon(rig, W, -45, (lift, wp) => {
      let pose = poseFromWorld(rig, {
        y,
        shift: shifts({
          arm_front_upper: { x: px(-s) }, arm_front_lower: { x: px(-late) }, arm_back_upper: { x: px(s) }, arm_back_lower: { x: px(late) },
          head: { y: was - y }, cape: { y: was - y }, skirt: { y: was - y }
        }),
        bend: { skirt: { x: px(at(sway, i)) } },
        world: { cape: [9, 7, 4, 6][i % 4], ...(armed || !lift ? {} : { arm_front_upper: -lift, arm_front_lower: -lift }) },
        dir: armed ? carry(lift, 10 * s) : {}, weapon: wp
      });
      for (const side of legs) { const f = at(leg, side === "front" ? i : i + 4); pose = putFoot(rig, pose, side, { dx: Math.round(mid - sole(side)) + Math.round(f.x * d), up: px(f.up || 0) }); }
      if (held) pose = carryHeld(rig, pose, held, held.stands && !(armed && held.side === "front") ? STICK[i] : null, d);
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

return {
  walk: (rig, opts) => (isRobe(rig) ? walkRobe(rig, opts) : walkCut(rig, opts)),
  idle: idleCut,
  swing: (rig, opts) => { const h = heldOf(rig); return h && !opts?.weapon && !h.blade ? swingHeld(rig, h) : swingCut(rig, opts); },
  death: rig => dropHeld(rig, bare => (isRobe(bare) ? deathRobe(bare) : deathCut(bare)))
};
})();

// ─── version 3 (2026-12-08, also what people without feet of their own still have) ──

const V3 = (() => {
const { placements, pxOf, shifts, putLeg, putPart, offGround, notUnder, soleOf, atOf } = poseTools, { turnThing } = templateTools;
const putFoot = (rig, pose, side, at) => putLeg(rig, pose, { upper: `leg_${side}_upper`, lower: `leg_${side}_lower` }, at);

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

function walkCut(rig, opts) {
  const px = pxOf(rig), { at: ofLeg, H, L } = legsOf(rig), d = ofLeg(0.19, 2), b = ofLeg(0.035, 1), lean = H >= 110 ? 2 : 0;   // (a few degrees only roughen a small picture)
  const bob = [0, 1, 0, b > 1 ? -0.5 : -1];                   // contact, down, passing, up (higher, and the leg behind doesn't reach the ground)
  const wave = [1, 1, 0, -1, -1, -1, 0, 1];                   // near leg in front … far leg in front
  const at = (list, i) => list[((i % list.length) + list.length) % list.length];
  const { byId, has } = chain(rig), rest = placements(rig, {}).map, W = weaponInfo(rig, opts), armed = Boolean(opts && opts.weapon), hold = holdOf(rig, W), held = heldOf(rig), frames = [];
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
    const s = wave[i], late = at(wave, i - 1), y = Math.round(b * at(bob, i)), was = Math.round(b * at(bob, i - 1)), turnOf = (t, a) => a * Math.cos(Math.PI * t / 4);
    const shift = shifts({
      // the shoulders turn against the hips, the elbows follow a frame later, the cape bobs a frame later. The head follows the
      // body a little late too, but never further off it than a pixel: the collar would open
      arm_front_upper: { x: px(-s) }, arm_back_upper: { x: px(s) },
      head: { y: Math.max(-1, Math.min(1, was - y)) }, cape: { y: was - y },
      // the thigh that comes forward pushes the skirt, then it falls back (moved, not turned: a turn breaks its pattern)
      skirt: { x: px([1, 1, 0, -1][i % 4]), y: was - y }
    });
    const body = placements(rig, poseFromWorld(rig, { y, world: { torso: lean, head: 0 } })).map.get("torso"), step = [["back", i + 4], ["front", i]].filter(([side]) => legs.includes(side)).map(([side, k]) => [side, legAt(side, k % 8, body)]);
    frames.push(holdWeapon(rig, W, armed ? hold.wp : -45, (lift, wp) => {
      let pose = poseFromWorld(rig, {
        y, shift,
        world: {
          ...(armed ? {} : { arm_front_upper: turnOf(i, 18) - lift, arm_front_lower: turnOf(i - 1, 18) - 12 - lift }),
          arm_back_upper: -turnOf(i, 12), arm_back_lower: -turnOf(i - 1, 12) - 6, torso: lean, head: 0,
          cape: [9, 7, 4, 6][i % 4]
        },
        dir: !armed ? {} : hold === LOW ? { arm_front_upper: liftDir(hold.fu + turnOf(i, 10), lift), arm_front_lower: liftDir(hold.fl + turnOf(i - 1, 10), lift) } : carry(lift, 10 * s), weapon: wp
      });
      for (const [side, leg] of step) pose = putFoot(rig, pose, side, leg);
      return held ? carryHeld(rig, pose, held, held.stands && !(armed && held.side === "front") ? STICK[i] : null, d) : pose;
    }));
  }
  return { id: "walk", fps: 10, loop: true, frames };
}

function idleCut(rig, opts) {
  const W = weaponInfo(rig, opts), armed = Boolean(opts && opts.weapon), hold = holdOf(rig, W), held = heldOf(rig), { has } = chain(rig);
  // breathing in: the chest rises, then the shoulders, then the head, last the hand with the weapon; out in the same order
  // (a big picture rises by two pixels, one at a time: the head is never more than a pixel off the collar)
  const A = Math.max(1, Math.round((num(rig.height) || restInfo(rig).height || 54) / 100)), big = A > 1, cape = [0, 0, 0, 3, 3, 3, 3, 0];
  const chest = big ? [0, 1, 2, 2, 1, 0, 0, 0] : [0, 1, 1, 1, 0, 0, 0, 0], arms = big ? [0, 1, 2, 2, 2, 1, 0, 0] : [0, 1, 1, 1, 1, 0, 0, 0];
  const head = big ? [0, 0, 1, 2, 2, 1, 0, 0] : [0, 0, 1, 1, 1, 1, 0, 0], hand = big ? [0, 0, 0, 1, 2, 2, 1, 0] : [0, 0, 0, 1, 1, 1, 0, 0], by = v => Math.round(big ? v * Math.min(A, 3) / 2 : v);
  const frames = chest.map((c, i) => holdWeapon(rig, W, armed ? hold.wp : -45, (lift, wp) => {
    const up = -by(c), legs = { y: -up }, of = (v, par) => -by(v) - par;
    const pose = poseFromWorld(rig, {
      y: up,
      shift: shifts({
        leg_front_upper: legs, leg_back_upper: legs, skirt: legs,
        ...(has("leg_front_upper") ? {} : { leg_front_lower: legs }), ...(has("leg_back_upper") ? {} : { leg_back_lower: legs }), cape: { y: of(arms[i], up) }, head: { y: of(head[i], up) },
        arm_front_upper: { y: of(arms[i], up) }, arm_back_upper: { y: of(arms[i], up) },
        arm_front_lower: { y: by(arms[i]) - by(hand[i]) }, arm_back_lower: { y: by(arms[i]) - by(hand[i]) }
      }),
      world: { cape: cape[i], ...(lift ? { arm_front_upper: -lift, arm_front_lower: -lift } : {}) },
      dir: armed ? { arm_front_upper: liftDir(hold.fu, lift), arm_front_lower: liftDir(hold.fl, lift) } : {}, weapon: wp
    });
    // (leaning on a staff: hand and staff stay where they are)
    return held ? carryHeld(rig, pose, held, held.stands && !(armed && held.side === "front") ? { x: 0 } : null) : pose;
  }));
  return { id: "idle", fps: 5, loop: true, frames };
}

/** how far the near shoulder is from the far one, pixels: what it can come forward when the body turns into a blow */
const wideOf = rig => { const m = placements(rig, {}).map, f = m.get("arm_front_upper"), b = m.get("arm_back_upper"), H = num(rig.height) || 54; return Math.max(0.12 * H, Math.min(0.24 * H, f && b ? b.P.x - f.P.x : 0.18 * H)); };

/**
 * Attack with bare hands: a straight punch with the near hand. The far foot steps out, the fist is drawn back beside the chest with
 * the shoulder, then the body turns in and the arm shoots out level, in front of everything, and stays there for three frames (7–9
 * are the hit, as in swingCut), the far hand in front of the chest; back to standing as drawn.
 * x, y, far, near: of the leg length; turn: how far the near shoulder comes round (of the width of the shoulders); fu / fl, bu / bl:
 * where the near and the far arm point.
 */
function punchCut(rig) {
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
  const frames = K.map((k, i) => {
    const was = K[Math.max(0, i - 1)], bx = at(k.x || 0), dir = k.fu === undefined ? {} : { arm_front_upper: k.fu, arm_front_lower: k.fl, arm_back_upper: k.bu, arm_back_lower: k.bl };
    let pose = poseFromWorld(rig, {
      x: bx, y: robe ? 0 : at(k.y || 0), shift: shifts({ arm_front_upper: { x: Math.round((k.turn || 0) * wide) } }), bend: robe && bx ? { skirt: { x: -Math.round(0.6 * bx) } } : null,
      world: { torso: robe ? (k.lean || 0) / 2 : k.lean || 0, head: 0, skirt: 0, cape: Math.max(-6, Math.min(16, 40 * ((k.x || 0) - (was.x || 0)))) }, dir
    });
    pose = putFoot(rig, putFoot(rig, pose, "back", foot(k.far)), "front", foot(k.near));
    pose = offGround(rig, pose, robe ? ["cape"] : undefined);
    return notUnder(rig, robe ? robeUp(rig, pose) : pose);
  });
  return { id: "swing", fps: 14, loop: false, frames };
}

/** swingCut / swingHeld: which arm does what. arm: the one that strikes; a sword drawn in the far hand is swung by the far arm */
function swingCut(rig, opts) {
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
  // a figure drawn with its feet together steps further, so the lunge has a stance too
  const wide = kf && kn ? Math.max(0, Math.round(0.3 * (num(rig.height) || 54)) - px(10) - Math.max(0, Math.round(kf.P.x - kn.P.x))) : 0;
  // short legs don't lunge as far
  const { L, H } = legsOf(rig), low = v => px(v * Math.min(1, L / (0.36 * H)));
  const foot = f => ({ dx: low(f?.dx || 0) + Math.round(wide * Math.max(0, f?.dx || 0) / 10), up: low(f?.up || 0), shin: f?.shin || 0 });
  const frames = K.map((k, i) => {
    const was = K[Math.max(0, i - 1)];
    const asDrawn = blade && (i === 0 || i === K.length - 1);   // starts and ends the way it stands
    const stay = held && !blade && held.side === "back";   // the far arm just holds its staff
    const cloth = robe ? { bend: { skirt: { x: -Math.round(px(k.x) * 0.6) } } } : {};   // the hem comes after the body
    const pose = offGround(rig, holdWeapon(rig, W, k.wp, (lift, wp) => {
      let pose = poseFromWorld(rig, {
        x: low(k.x), y: low(robe ? k.y / 2 : k.y), ...cloth, shift: blade?.side === "back" ? null : shifts({ arm_front_upper: { x: Math.round((k.turn || 0) * wideOf(rig)) } }),
        world: { torso: k.lean, head: 0, skirt: 0, cape: Math.max(-6, Math.min(16, 3 * (k.x - was.x))), ...(stay ? { arm_back_upper: 0, arm_back_lower: 0 } : {}) },
        dir: asDrawn ? {} : { [`arm_${A[0]}_upper`]: liftDir(k.fu, lift), [`arm_${A[0]}_lower`]: liftDir(k.fl, lift), ...(stay ? {} : { [`arm_${A[1]}_upper`]: k.bu, [`arm_${A[1]}_lower`]: k.bl }) },
        weapon: wp, weaponBehind: Boolean(k.behind)
      });
      pose = putFoot(rig, pose, "back", foot(k.far));
      return putFoot(rig, pose, "front", foot(k.near));
    }), robe ? ["cape"] : undefined);
    return notUnder(rig, held || robe ? robeUp(rig, held ? carryHeld(rig, pose, held, null, 0, blade && !asDrawn ? k.wp - held.dir : 0) : pose) : pose);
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
    const hip = `leg_${side}_upper`, knee = `leg_${side}_lower`;
    let v = gap(pose, [hip, knee]);
    if (v !== null) pose = move(pose, hip, "torso", clamp(v - px(above), 5, 5));
    v = gap(pose, [knee]);
    if (v !== null) pose = move(pose, knee, hip, clamp(v - px(above), 2, 2));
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

function deathCut(rig) {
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
  const lying = (f, tilt, nod) => { const q = lieDown(rig, tuckCape(rig, more => build(f, more, tilt)), f.lie > 1, undefined, nod); return f.lie > 1 ? armDown(rig, q) : q; };
  // a head much thicker than the body would have to lie far above the neck: the shoulders come up with it and the head is turned up,
  // as little as brings it back to the collar
  const off = (tilt, nod) => { const s = lying(K[7], tilt, nod).shift?.head; return s ? Math.hypot(s.x, s.y) : 0; };
  let tilt = 0, nod = 0;
  if (rest.has("head") && off(0, 0) > px(6)) {
    let best = Infinity;
    for (let a = 0; a <= 20; a += 4) for (let b = 0; b <= 35; b += 5) { const v = off(a, b) / px(1) + a / 8 + b / 12; if (v < best - 1e-9) { best = v; tilt = a; nod = b; } }
  }
  // sinking down on short legs the knee comes so near the hip that the thigh would stick out of the body: the foot goes further forward then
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
 */
function heldOf(rig) {
  const { byId, has } = chain(rig);
  if (!has("held")) return null;
  const p = byId.get("held"), pv = pivotOf(p), rest = restInfo(rig), m = placements(rig, {}).map.get("held");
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
  const H = num(rig.height) || rest.height || 54, long = reach + other, pole = long >= 0.5 * H && other >= 0.25 * reach;
  return {
    side: /front/.test(p.parent || "") ? "front" : "back", arm: p.parent, dir: Math.round(dir), pole, blade: !pole && reach >= 0.25 * H && reach > 2 * other,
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
  const rest = placements(rig, {}).map, by = restInfo(rig).by, arm = held.arm;
  if (at && arm && rest.has(arm)) {
    const a = rest.get(arm).P, x = Math.round(at.x * d), y = -Math.round(at.up || 0);
    pose = putPart(rig, pose, arm, { x: a.x + x, y: a.y + y, angle: 0 });
    // the upper arm comes half the way
    const up = arm.replace("_lower", "_upper"), sh = pose.shift?.[arm];
    if (up !== arm && rest.has(up) && sh) pose = putPart(rig, { ...pose, shift: { ...pose.shift, [up]: { x: Math.round(sh.x / 3), y: 0 } } }, arm, { x: a.x + x, y: a.y + y, angle: 0 });
  }
  const turned = q => { const m = placements(rig, q).map, par = m.get(arm), { held: _, ...rot } = q.rot || {}, r = normAngle(angle - (par ? par.angle : 0)); return { ...q, rot: r ? { ...rot, held: r } : rot }; };
  pose = turned(pose);
  const m = placements(rig, pose).map, h = m.get("held"), a = m.get(arm), over = h && h.spr.w ? h.y + h.spr.h - 1 - by : 0;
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
function swingHeld(rig, held) {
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
  const frames = K.map((k, i) => {
    const was = K[Math.max(0, i - 1)], late = (was.x || 0) - (k.x || 0), bx = px(k.x || 0), hx = px(k.hx || 0), hy = px(k.hy || 0);
    let pose = poseFromWorld(rig, {
      x: bx, y: px(k.y || 0),
      // the head goes first into the blow, the other arm swings against it, the hem comes after
      shift: shifts({ head: { x: Math.sign(bx) * (Math.abs(k.x || 0) > 3 ? 1 : 0) }, [`arm_${other}_upper`]: { x: -px((k.hx || 0) / 5) }, [`arm_${other}_lower`]: { x: -px((k.hx || 0) / 5) } }),
      bend: robe && bx ? { skirt: { x: Math.round(-bx * 0.7) } } : null,
      world: { cape: Math.max(-6, Math.min(16, -3 * late)) }
    });
    for (const [side, f] of [["back", k.far], ["front", k.near]]) pose = putFoot(rig, pose, side, foot(f));
    if (arm && rest.has(arm)) {
      const a = rest.get(arm).P, to = { x: a.x + bx + hx, y: a.y + px(k.y || 0) + hy, angle: 0 };
      if (up !== arm && rest.has(up)) pose = { ...pose, shift: { ...pose.shift, [up]: { x: Math.round(hx / 2), y: Math.round(hy / 2) } } };
      pose = putPart(rig, pose, arm, to);
    }
    return robeUp(rig, offGround(rig, carryHeld(rig, pose, held, null, 0, turnOf(k.t || 0)), robe ? ["cape"] : undefined));
  });
  return { id: "swing", fps: 14, loop: false, frames };
}

/**
 * Dying with something in the hand: the figure falls as if it had nothing, the thing is let go after two frames, topples
 * forward and lies flat on the ground in front of the feet.
 */
function dropHeld(rig, fall) {
  const held = heldOf(rig);
  if (!held) return fall(rig);
  const bare = { ...rig, parts: rig.parts.filter(p => p.id !== "held") }, an = fall(bare), by = restInfo(rig).by, lower = by - restInfo(bare).by;
  const { byId } = chain(rig), p = byId.get("held"), pv = pivotOf(p), px = pxOf(rig), GO = 2;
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
  an.frames = an.frames.map((q, i) => {
    if (lower > 0 && i >= GO) q = { ...q, y: num(q.y) + lower };
    if (i > GO + 2) q = armDown(rig, q);
    if (i < GO) {
      q = carryHeld(rig, q, held, held.stands ? { x: -i, up: 0 } : null, 1, held.stands ? 0 : -8 * (i + 1));
      const m = placements(rig, q).map.get("held"), [cx, cy] = turn(held.mid.x, held.mid.y, m.angle);
      from = { a: m.angle, x: m.P.x + cx, y: m.P.y + cy };
      return q;
    }
    const k = path[Math.min(path.length - 1, i - GO)], a = Math.round(from.a + wrapDeg(lie - from.a) * k), [cx, cy] = turn(held.mid.x, held.mid.y, a);
    const x = Math.round(from.x + px(8) * k - cx - 0.5) + 0.5, t = i - GO + 1, y = held.stands ? on(a) : Math.min(on(a), Math.round(from.y + px(2.2 * t * t) - cy));
    return putPart(rig, q, "held", { x: x + pv.x - Math.floor(pv.x) - 0.5, y: k === 1 ? on(a) : y, angle: a });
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
  const frames = wave.map((s, i) => {
    const late = at(wave, i - 1), y = px(at(bob, i)), was = px(at(bob, i - 1));
    return holdWeapon(rig, W, -45, (lift, wp) => {
      let pose = poseFromWorld(rig, {
        y,
        shift: shifts({
          arm_front_upper: { x: px(-s) }, arm_front_lower: { x: px(-late) }, arm_back_upper: { x: px(s) }, arm_back_lower: { x: px(late) },
          head: { y: was - y }, cape: { y: was - y }, skirt: { y: was - y }
        }),
        bend: { skirt: { x: px(at(sway, i)) } },
        world: { cape: [9, 7, 4, 6][i % 4], ...(armed || !lift ? {} : { arm_front_upper: -lift, arm_front_lower: -lift }) },
        dir: armed ? carry(lift, 10 * s) : {}, weapon: wp
      });
      for (const side of legs) { const f = at(leg, side === "front" ? i : i + 4); pose = putFoot(rig, pose, side, { dx: Math.round(mid - sole(side)) + Math.round(f.x * d), up: px(f.up || 0) }); }
      if (held) pose = carryHeld(rig, pose, held, held.stands && !(armed && held.side === "front") ? STICK[i] : null, d);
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

return {
  walk: (rig, opts) => (isRobe(rig) ? walkRobe(rig, opts) : walkCut(rig, opts)),
  idle: idleCut,
  swing: (rig, opts) => { const h = heldOf(rig); return opts?.weapon || h?.blade ? swingCut(rig, opts) : h ? swingHeld(rig, h) : punchCut(rig); },
  death: rig => dropHeld(rig, bare => (isRobe(bare) ? deathRobe(bare) : deathCut(bare)))
};
})();

// ─── version 4 (2026-12-08: knees and ankles; before the feet pointed forward when he moves) ──

const V4 = (() => {
const { placements, pxOf, shifts, putLeg, putPart, offGround, notUnder, soleOf, atOf } = poseTools, { turnThing, legsUnder, setLegs, standOn } = templateTools, { walkerOf, ankleFor, setLeg, hipUnder } = motionTools, SIDES = ["back", "front"];
const putFoot = (rig, pose, side, at) => putLeg(rig, pose, { upper: `leg_${side}_upper`, lower: `leg_${side}_lower` }, at);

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
  { x: 0.5, pitch: 16, or: [10, 22], want: 7, most: 22 }, { x: 0.25, want: 16, most: 24 }, { x: 0, want: 7, most: 22 }, { x: -0.25, want: 6, most: 22 }, { x: -0.5, pitch: -22, or: [-14, -30], want: 14, most: 25 },
  { x: -0.5, up: 0.02, pitch: -34, most: 78 }, { x: -0.08, up: 0.13, pitch: -16, most: 78 }, { x: 0.38, up: 0.08, pitch: 8, most: 60 }
];
const LEG = /^(leg|foot)_/, withLegs = (pose, q) => { const only = o => Object.fromEntries(Object.entries(o || {}).filter(([k]) => LEG.test(k))), not = o => Object.fromEntries(Object.entries(o || {}).filter(([k]) => !LEG.test(k))), sh = { ...not(pose.shift), ...only(q.shift) }, { shift: _, ...out } = pose; return { ...out, rot: { ...not(pose.rot), ...only(q.rot) }, ...(Object.keys(sh).length ? { shift: sh } : {}) }; };

function walkPlan(rig, W, lean) {
  const L = W.L, d = Math.max(2, Math.round(0.235 * L)), all = L + (W.front.flat.low + W.back.flat.low) / 2;
  const footOf = (s, k) => {
    const g = GAIT[k % 8], v = W[s], most = Math.asin(Math.min(1, 0.3 * all / v.long)) / DEG, steep = p => Math.max(-most, p || 0);   // (a long foot doesn't stand up as steeply)
    // (two tracks almost in one: he is seen from the side now, however he stood)
    return { ...g, dx: Math.round(W.mid + (v.hip.x - W.mid) * 0.08 - v.ankle.x) + Math.round(4 * g.x * d), up: g.up ? Math.max(g.up > 0.1 ? 2 : 1, Math.round(g.up * all)) : 0, pitch: steep(g.pitch), or: (g.or || []).map(steep), on: g.up ? [0.1, 0.2, 0.3].map(v => Math.max(1, Math.round(v * L))) : [] };
  };
  // (one leg is often drawn a little longer than the other: its hip is a little higher, or the shorter one couldn't take the same step)
  const spare = s => W[s].reach - (W[s].ankle.y - W[s].hip.y), even = s => { const v = (spare("front") + spare("back")) / 2 - spare(s), m = Math.max(1, 0.06 * L); return Math.max(-m, Math.min(m, v)); };
  const stand = { x: 0, y: 0, rot: lean ? { torso: lean } : {} }, at = Array.from({ length: 8 }, (_, i) => legsUnder(rig, stand, { front: footOf("front", i), back: footOf("back", i + 4) }, {
    slack: Math.max(1, 0.05 * L), hips: s => ({ x: (W.mid - W[s].hip.x) * 0.65 + (s === "front" ? 1 : -1) * 0.05 * L * Math.cos(Math.PI * i / 4), y: even(s) })
  }));
  // the body is as high as the legs say, the same on both sides: what is best for the two frames of each phase, and never a jump between phases. It sinks
  // when the foot comes down flat and rises over the standing leg: about this much (BOB), at least by two pixels, or he glides
  const amp = Math.max(1, 0.03 * L), BOB = [0, 1, -0.3, -1].map(v => v * amp), one = Math.max(1, 0.02 * L);
  const most = Math.max(2, Math.round(0.12 * L)), ys = Array.from({ length: 2 * most + 1 }, (_, i) => i - most), cost = [0, 1, 2, 3].map(i => ys.map(y => at[i](0, y).cost + at[i + 4](0, y).cost)), jump = Math.max(1, Math.round(0.05 * L));
  let best = null;
  ys.forEach((a, i) => ys.forEach((b, j) => { if (Math.abs(a - b) > jump || (best && cost[0][i] + cost[1][j] >= best.c)) return; ys.forEach((c, k) => { if (Math.abs(b - c) > jump) return; ys.forEach((e, l) => { if (Math.abs(c - e) > jump || Math.abs(e - a) > jump || Math.max(a, b, c, e) - Math.min(a, b, c, e) < 2) return; const v = cost[0][i] + cost[1][j] + cost[2][k] + cost[3][l] + (0.1 * Math.abs(a + b + c + e) + 1.2 * (Math.abs(b - a - BOB[1]) + Math.abs(c - a - BOB[2]) + Math.abs(e - a - BOB[3]))) / one; if (!best || v < best.c - 1e-9) best = { c: v, y: [a, b, c, e] }; }); }); }));
  return { d, frames: at.map((q, i) => setLegs(rig, { ...stand, y: best.y[i % 4] }, q(0, best.y[i % 4]).legs)) };
}

function walkCut(rig, opts) {
  const feet = walkerOf(rig), px = pxOf(rig), { at: ofLeg, H, L } = legsOf(rig), plan = feet && walkPlan(rig, feet, H >= 110 ? 2 : 0), d = plan ? plan.d : ofLeg(0.19, 2), b = ofLeg(0.035, 1), lean = H >= 110 ? 2 : 0;   // (a few degrees only roughen a small picture)
  const bob = [0, 1, 0, b > 1 ? -0.5 : -1];                   // contact, down, passing, up (higher, and the leg behind doesn't reach the ground)
  const wave = [1, 1, 0, -1, -1, -1, 0, 1];                   // near leg in front … far leg in front
  const at = (list, i) => list[((i % list.length) + list.length) % list.length];
  const { byId, has } = chain(rig), rest = placements(rig, {}).map, W = weaponInfo(rig, opts), armed = Boolean(opts && opts.weapon), hold = holdOf(rig, W), held = heldOf(rig), frames = [];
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
    const shift = shifts({
      // the shoulders turn against the hips, the elbows follow a frame later, the cape bobs a frame later. The head follows the
      // body a little late too, but never further off it than a pixel: the collar would open
      arm_front_upper: { x: px(-s) }, arm_back_upper: { x: px(s) },
      head: { y: Math.max(-1, Math.min(1, was - y)) }, cape: { y: was - y },
      // the thigh that comes forward pushes the skirt, then it falls back (moved, not turned: a turn breaks its pattern)
      skirt: { x: px([1, 1, 0, -1][i % 4]), y: was - y }
    });
    const body = placements(rig, poseFromWorld(rig, { y, world: { torso: lean, head: 0 } })).map.get("torso"), step = plan ? [] : [["back", i + 4], ["front", i]].filter(([side]) => legs.includes(side)).map(([side, k]) => [side, legAt(side, k % 8, body)]);
    frames.push(holdWeapon(rig, W, armed ? hold.wp : -45, (lift, wp) => {
      let pose = poseFromWorld(rig, {
        y, shift,
        world: {
          ...(armed ? {} : { arm_front_upper: turnOf(i, 18) - lift, arm_front_lower: turnOf(i - 1, 18) - 12 - lift }),
          arm_back_upper: -turnOf(i, 12), arm_back_lower: -turnOf(i - 1, 12) - 6, torso: lean, head: 0,
          cape: [9, 7, 4, 6][i % 4]
        },
        dir: !armed ? {} : hold === LOW ? { arm_front_upper: liftDir(hold.fu + turnOf(i, 10), lift), arm_front_lower: liftDir(hold.fl + turnOf(i - 1, 10), lift) } : carry(lift, 10 * s), weapon: wp
      });
      if (plan) pose = withLegs(pose, plan.frames[i]);
      for (const [side, leg] of step) pose = putFoot(rig, pose, side, leg);
      return held ? carryHeld(rig, pose, held, held.stands && !(armed && held.side === "front") ? STICK[i] : null, d) : pose;
    }));
  }
  return { id: "walk", fps: 10, loop: true, frames };
}

function idleCut(rig, opts) {
  const W = weaponInfo(rig, opts), armed = Boolean(opts && opts.weapon), hold = holdOf(rig, W), held = heldOf(rig), { has } = chain(rig);
  // breathing in: the chest rises, then the shoulders, then the head, last the hand with the weapon; out in the same order
  // (a big picture rises by two pixels, one at a time: the head is never more than a pixel off the collar)
  const A = Math.max(1, Math.round((num(rig.height) || restInfo(rig).height || 54) / 100)), big = A > 1, cape = [0, 0, 0, 3, 3, 3, 3, 0];
  const chest = big ? [0, 1, 2, 2, 1, 0, 0, 0] : [0, 1, 1, 1, 0, 0, 0, 0], arms = big ? [0, 1, 2, 2, 2, 1, 0, 0] : [0, 1, 1, 1, 1, 0, 0, 0];
  const head = big ? [0, 0, 1, 2, 2, 1, 0, 0] : [0, 0, 1, 1, 1, 1, 0, 0], hand = big ? [0, 0, 0, 1, 2, 2, 1, 0] : [0, 0, 0, 1, 1, 1, 0, 0], by = v => Math.round(big ? v * Math.min(A, 3) / 2 : v);
  const frames = chest.map((c, i) => holdWeapon(rig, W, armed ? hold.wp : -45, (lift, wp) => {
    const up = -by(c), legs = { y: -up }, of = (v, par) => -by(v) - par;
    const pose = poseFromWorld(rig, {
      y: up,
      shift: shifts({
        leg_front_upper: legs, leg_back_upper: legs, skirt: legs,
        ...(has("leg_front_upper") ? {} : { leg_front_lower: legs }), ...(has("leg_back_upper") ? {} : { leg_back_lower: legs }), cape: { y: of(arms[i], up) }, head: { y: of(head[i], up) },
        arm_front_upper: { y: of(arms[i], up) }, arm_back_upper: { y: of(arms[i], up) },
        arm_front_lower: { y: by(arms[i]) - by(hand[i]) }, arm_back_lower: { y: by(arms[i]) - by(hand[i]) }
      }),
      world: { cape: cape[i], ...(lift ? { arm_front_upper: -lift, arm_front_lower: -lift } : {}) },
      dir: armed ? { arm_front_upper: liftDir(hold.fu, lift), arm_front_lower: liftDir(hold.fl, lift) } : {}, weapon: wp
    });
    // (leaning on a staff: hand and staff stay where they are)
    return held ? carryHeld(rig, pose, held, held.stands && !(armed && held.side === "front") ? { x: 0 } : null) : pose;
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
function blowLegs(rig, W, leans, long) {
  const L = W.L, F = W.back, N = W.front, all = L + (F.flat.low + N.flat.low) / 2, knee = long ? 12 : 34, heel = -Math.round(Math.min(long ? 8 : 30, Math.asin(Math.min(1, 0.36 * all / N.long)) / DEG));
  const toe = ankleFor(N, { pitch: heel }), y = F.ankle.y - F.shin - F.thigh * Math.cos(knee * DEG) - F.hip.y, behind = Math.sqrt(N.thigh ** 2 + N.shin ** 2 + 2 * N.thigh * N.shin * Math.cos(8 * DEG)), x = toe.x + Math.sqrt(Math.max(0, behind ** 2 - (toe.y - N.hip.y - y) ** 2)) - N.hip.x;
  const far0 = Math.max(0.15 * L, Math.min(1.1 * L, F.hip.x + x + F.thigh * Math.sin(knee * DEG) - F.ankle.x)), small = Math.max(1, Math.round(0.06 * L)), free = { x: Math.max(1, 0.08 * L), y: Math.max(1, 0.1 * L) }, slack = Math.max(1, 0.04 * L);
  // (the two legs are never drawn quite alike: the step that fits both best, on whole pixels)
  let step = Math.round(far0), at = { x: Math.round(x), y: Math.round(y) }, least = Infinity;
  for (let s = -4; s <= 4; s++) {
    const dx = Math.round(far0) + s * small;
    if (dx < 0.12 * L || dx > 1.15 * L) continue;
    const q = legsUnder(rig, { x: 0, y: 0, rot: leans[6] ? { torso: leans[6] } : {} }, { back: { dx, want: knee, most: 38, upright: true }, front: { pitch: heel, want: 8, most: 38 } }, { slack });
    for (let u = -Math.round(free.x) - 2 * small; u <= free.x + 2 * small; u++) for (let v = -Math.round(free.y); v <= free.y; v++) { const c = q(Math.round(x) + u, Math.round(y) + v).cost + 0.1 * Math.abs(s) + 0.05 * (Math.abs(u) + Math.abs(v)) / small; if (c < least - 1e-9) { least = c; step = dx; at = { x: Math.round(x) + u, y: Math.round(y) + v }; } }
  }
  return BLOW.map((k, i) => {
    const pose = { x: 0, y: 0, rot: leans[i] ? { torso: leans[i] } : {} };
    if (!k) return pose;
    const on = k.u === 1 || k.u === 0.94;
    return standOn(rig, { ...pose, x: k.u !== undefined ? Math.round(k.u * at.x) : k.x < -0.05 ? Math.min(-1, Math.round(k.x * L)) : Math.round(k.x * L), y: Math.round(k.u === undefined ? (long ? 0 : k.y * L) : k.sink * at.y) }, {
      back: { dx: Math.round((k.far?.step || 0) * step), up: k.far?.up ? Math.max(1, Math.round(k.far.up * all)) : 0, pitch: k.far?.pitch || 0, most: k.far?.up ? 80 : 38, ...(on ? { want: knee, upright: true } : {}) },
      front: { pitch: (k.near || 0) * heel, most: 38, ...(on ? { want: 8 } : {}) }
    }, { free: on ? { x: 0, y: 1 } : k.u === undefined ? { x: 0, y: free.y } : free, slack, still: 0.5 });
  });
}

/** how far the near shoulder is from the far one, pixels: what it can come forward when the body turns into a blow */
const wideOf = rig => { const m = placements(rig, {}).map, f = m.get("arm_front_upper"), b = m.get("arm_back_upper"), H = num(rig.height) || 54; return Math.max(0.12 * H, Math.min(0.24 * H, f && b ? b.P.x - f.P.x : 0.18 * H)); };

/**
 * Attack with bare hands: a straight punch with the near hand. The far foot steps out, the fist is drawn back beside the chest with
 * the shoulder, then the body turns in and the arm shoots out level, in front of everything, and stays there for three frames (7–9
 * are the hit, as in swingCut), the far hand in front of the chest; back to standing as drawn.
 * x, y, far, near: of the leg length; turn: how far the near shoulder comes round (of the width of the shoulders); fu / fl, bu / bl:
 * where the near and the far arm point.
 */
function punchCut(rig) {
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
  const W = walkerOf(rig), legs = W && blowLegs(rig, W, K.map(k => (robe ? (k.lean || 0) / 2 : k.lean || 0)), robe);
  const frames = K.map((k, i) => {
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

/** swingCut / swingHeld: which arm does what. arm: the one that strikes; a sword drawn in the far hand is swung by the far arm */
function swingCut(rig, opts) {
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
  // a figure drawn with its feet together steps further, so the lunge has a stance too
  const wide = kf && kn ? Math.max(0, Math.round(0.3 * (num(rig.height) || 54)) - px(10) - Math.max(0, Math.round(kf.P.x - kn.P.x))) : 0;
  // short legs don't lunge as far
  const { L, H } = legsOf(rig), low = v => px(v * Math.min(1, L / (0.36 * H)));
  const foot = f => ({ dx: low(f?.dx || 0) + Math.round(wide * Math.max(0, f?.dx || 0) / 10), up: low(f?.up || 0), shin: f?.shin || 0 });
  const F = walkerOf(rig), steps = F && blowLegs(rig, F, K.map(k => k.lean), false);
  const frames = K.map((k, i) => {
    const was = K[Math.max(0, i - 1)];
    const asDrawn = blade && (i === 0 || i === K.length - 1);   // starts and ends the way it stands
    const stay = held && !blade && held.side === "back";   // the far arm just holds its staff
    const cloth = robe ? { bend: { skirt: { x: -Math.round(px(k.x) * 0.6) } } } : {};   // the hem comes after the body
    const pose = offGround(rig, holdWeapon(rig, W, k.wp, (lift, wp) => {
      let pose = poseFromWorld(rig, {
        x: steps ? steps[i].x : low(k.x), y: steps ? steps[i].y : low(robe ? k.y / 2 : k.y), ...cloth, shift: blade?.side === "back" ? null : shifts({ arm_front_upper: { x: Math.round((k.turn || 0) * wideOf(rig)) } }),
        world: { torso: k.lean, head: 0, skirt: 0, cape: Math.max(-6, Math.min(16, 3 * (k.x - was.x))), ...(stay ? { arm_back_upper: 0, arm_back_lower: 0 } : {}) },
        dir: asDrawn ? {} : { [`arm_${A[0]}_upper`]: liftDir(k.fu, lift), [`arm_${A[0]}_lower`]: liftDir(k.fl, lift), ...(stay ? {} : { [`arm_${A[1]}_upper`]: k.bu, [`arm_${A[1]}_lower`]: k.bl }) },
        weapon: wp, weaponBehind: Boolean(k.behind)
      });
      if (steps) return withLegs(pose, steps[i]);
      pose = putFoot(rig, pose, "back", foot(k.far));
      return putFoot(rig, pose, "front", foot(k.near));
    }), robe ? ["cape"] : undefined);
    return notUnder(rig, held || robe ? robeUp(rig, held ? carryHeld(rig, pose, held, null, 0, blade && !asDrawn ? k.wp - held.dir : 0) : pose) : pose);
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

function deathCut(rig) {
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
  if (rest.has("head") && off(0, 0) > px(6)) {
    let best = Infinity;
    for (let a = 0; a <= 20; a += 4) for (let b = 0; b <= 35; b += 5) { const v = off(a, b) / px(1) + a / 8 + b / 12; if (v < best - 1e-9) { best = v; tilt = a; nod = b; } }
  }
  // sinking down on short legs the knee comes so near the hip that the thigh would stick out of the body: the foot goes further forward then
  const W = walkerOf(rig);
  if (W) return { id: "death", fps: 10, loop: false, frames: K.map((f, i) => fallen(rig, W, f, DOWN[i], more => build({ ...f, f: null }, more, i < 4 ? 0 : i === 4 ? tilt / 2 : tilt), nod)) };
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
 */
function heldOf(rig) {
  const { byId, has } = chain(rig);
  if (!has("held")) return null;
  const p = byId.get("held"), pv = pivotOf(p), rest = restInfo(rig), m = placements(rig, {}).map.get("held");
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
  const H = num(rig.height) || rest.height || 54, long = reach + other, pole = long >= 0.5 * H && other >= 0.25 * reach;
  return {
    side: /front/.test(p.parent || "") ? "front" : "back", arm: p.parent, dir: Math.round(dir), pole, blade: !pole && reach >= 0.25 * H && reach > 2 * other,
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
  const rest = placements(rig, {}).map, by = restInfo(rig).by, arm = held.arm;
  if (at && arm && rest.has(arm)) {
    const a = rest.get(arm).P, x = Math.round(at.x * d), y = -Math.round(at.up || 0);
    pose = putPart(rig, pose, arm, { x: a.x + x, y: a.y + y, angle: 0 });
    // the upper arm comes half the way
    const up = arm.replace("_lower", "_upper"), sh = pose.shift?.[arm];
    if (up !== arm && rest.has(up) && sh) pose = putPart(rig, { ...pose, shift: { ...pose.shift, [up]: { x: Math.round(sh.x / 3), y: 0 } } }, arm, { x: a.x + x, y: a.y + y, angle: 0 });
  }
  const turned = q => { const m = placements(rig, q).map, par = m.get(arm), { held: _, ...rot } = q.rot || {}, r = normAngle(angle - (par ? par.angle : 0)); return { ...q, rot: r ? { ...rot, held: r } : rot }; };
  pose = turned(pose);
  const m = placements(rig, pose).map, h = m.get("held"), a = m.get(arm), over = h && h.spr.w ? h.y + h.spr.h - 1 - by : 0;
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
function swingHeld(rig, held) {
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
  const F = walkerOf(rig), steps = F && blowLegs(rig, F, K.map(() => 0), false);
  const frames = K.map((k, i) => {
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
    return robeUp(rig, offGround(rig, carryHeld(rig, pose, held, null, 0, turnOf(k.t || 0)), robe ? ["cape"] : undefined));
  });
  return { id: "swing", fps: 14, loop: false, frames };
}

/**
 * Dying with something in the hand: the figure falls as if it had nothing, the thing is let go after two frames, topples
 * forward and lies flat on the ground in front of the feet.
 */
function dropHeld(rig, fall) {
  const held = heldOf(rig);
  if (!held) return fall(rig);
  const bare = { ...rig, parts: rig.parts.filter(p => p.id !== "held") }, an = fall(bare), by = restInfo(rig).by, lower = by - restInfo(bare).by;
  const { byId } = chain(rig), p = byId.get("held"), pv = pivotOf(p), px = pxOf(rig), GO = 2;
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
  an.frames = an.frames.map((q, i) => {
    if (lower > 0 && i >= GO) q = { ...q, y: num(q.y) + lower };
    if (i > GO + 2) q = armDown(rig, q);
    if (i < GO) {
      q = carryHeld(rig, q, held, held.stands ? { x: -i, up: 0 } : null, 1, held.stands ? 0 : -8 * (i + 1));
      const m = placements(rig, q).map.get("held"), [cx, cy] = turn(held.mid.x, held.mid.y, m.angle);
      from = { a: m.angle, x: m.P.x + cx, y: m.P.y + cy };
      return q;
    }
    const k = path[Math.min(path.length - 1, i - GO)], a = Math.round(from.a + wrapDeg(lie - from.a) * k), [cx, cy] = turn(held.mid.x, held.mid.y, a);
    const x = Math.round(from.x + px(8) * k - cx - 0.5) + 0.5, t = i - GO + 1, y = held.stands ? on(a) : Math.min(on(a), Math.round(from.y + px(2.2 * t * t) - cy));
    return putPart(rig, q, "held", { x: x + pv.x - Math.floor(pv.x) - 0.5, y: k === 1 ? on(a) : y, angle: a });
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
  const frames = wave.map((s, i) => {
    const late = at(wave, i - 1), y = px(at(bob, i)), was = px(at(bob, i - 1));
    return holdWeapon(rig, W, -45, (lift, wp) => {
      let pose = poseFromWorld(rig, {
        y,
        shift: shifts({
          arm_front_upper: { x: px(-s) }, arm_front_lower: { x: px(-late) }, arm_back_upper: { x: px(s) }, arm_back_lower: { x: px(late) },
          head: { y: was - y }, cape: { y: was - y }, skirt: { y: was - y }
        }),
        bend: { skirt: { x: px(at(sway, i)) } },
        world: { cape: [9, 7, 4, 6][i % 4], ...(armed || !lift ? {} : { arm_front_upper: -lift, arm_front_lower: -lift }) },
        dir: armed ? carry(lift, 10 * s) : {}, weapon: wp
      });
      for (const side of legs) { const f = at(leg, side === "front" ? i : i + 4); pose = putFoot(rig, pose, side, { dx: Math.round(mid - sole(side)) + Math.round(f.x * d), up: px(f.up || 0) }); }
      if (held) pose = carryHeld(rig, pose, held, held.stands && !(armed && held.side === "front") ? STICK[i] : null, d);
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

return {
  walk: (rig, opts) => (isRobe(rig) ? walkRobe(rig, opts) : walkCut(rig, opts)),
  idle: idleCut,
  swing: (rig, opts) => { const h = heldOf(rig); return opts?.weapon || h?.blade ? swingCut(rig, opts) : h ? swingHeld(rig, h) : punchCut(rig); },
  death: rig => dropHeld(rig, bare => (isRobe(bare) ? deathRobe(bare) : deathCut(bare)))
};
})();

// ─── version 5 (2026-12-08: the feet point forward when he moves; before drawn blades were cut out and used) ──

const V5 = (() => {
const { placements, pxOf, shifts, putLeg, putPart, offGround, notUnder, soleOf, atOf } = poseTools, { turnThing, legsUnder, setLegs, standOn } = templateTools, { walkerOf, ankleFor, setLeg, hipUnder, facing } = motionTools, SIDES = ["back", "front"];
const putFoot = (rig, pose, side, at) => putLeg(rig, pose, { upper: `leg_${side}_upper`, lower: `leg_${side}_lower` }, at);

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
  { x: 0.5, pitch: 16, or: [10, 22], want: 7, most: 22 }, { x: 0.25, want: 16, most: 24 }, { x: 0, want: 7, most: 22 }, { x: -0.25, want: 6, most: 22 }, { x: -0.5, pitch: -22, or: [-14, -30], want: 14, most: 25 },
  { x: -0.5, up: 0.02, pitch: -34, most: 78 }, { x: -0.08, up: 0.13, pitch: -16, most: 78 }, { x: 0.38, up: 0.08, pitch: 8, most: 60 }
];
const LEG = /^(leg|foot)_/, withLegs = (pose, q) => { const only = o => Object.fromEntries(Object.entries(o || {}).filter(([k]) => LEG.test(k))), not = o => Object.fromEntries(Object.entries(o || {}).filter(([k]) => !LEG.test(k))), sh = { ...not(pose.shift), ...only(q.shift) }, { shift: _, ...out } = pose; return { ...out, rot: { ...not(pose.rot), ...only(q.rot) }, ...(Object.keys(sh).length ? { shift: sh } : {}) }; };

function walkPlan(rig, W, lean) {
  const L = W.L, d = Math.max(2, Math.round(0.235 * L)), all = L + (W.front.flat.low + W.back.flat.low) / 2;
  const footOf = (s, k) => {
    const g = GAIT[k % 8], v = W[s], most = Math.asin(Math.min(1, 0.3 * all / v.long)) / DEG, steep = p => Math.max(-most, p || 0);   // (a long foot doesn't stand up as steeply)
    // (two tracks almost in one: he is seen from the side now, however he stood)
    return { ...g, dx: Math.round(W.mid + (v.hip.x - W.mid) * 0.08 - v.ankle.x) + Math.round(4 * g.x * d), up: g.up ? Math.max(g.up > 0.1 ? 2 : 1, Math.round(g.up * all)) : 0, pitch: steep(g.pitch), or: (g.or || []).map(steep), on: g.up ? [0.1, 0.2, 0.3].map(v => Math.max(1, Math.round(v * L))) : [] };
  };
  // (one leg is often drawn a little longer than the other: its hip is a little higher, or the shorter one couldn't take the same step)
  const spare = s => W[s].reach - (W[s].ankle.y - W[s].hip.y), even = s => { const v = (spare("front") + spare("back")) / 2 - spare(s), m = Math.max(1, 0.06 * L); return Math.max(-m, Math.min(m, v)); };
  const stand = { x: 0, y: 0, rot: lean ? { torso: lean } : {} }, at = Array.from({ length: 8 }, (_, i) => legsUnder(rig, stand, { front: footOf("front", i), back: footOf("back", i + 4) }, {
    slack: Math.max(1, 0.05 * L), hips: s => ({ x: (W.mid - W[s].hip.x) * 0.65 + (s === "front" ? 1 : -1) * 0.05 * L * Math.cos(Math.PI * i / 4), y: even(s) })
  }));
  // the body is as high as the legs say, the same on both sides: what is best for the two frames of each phase, and never a jump between phases. It sinks
  // when the foot comes down flat and rises over the standing leg: about this much (BOB), at least by two pixels, or he glides
  const amp = Math.max(1, 0.03 * L), BOB = [0, 1, -0.3, -1].map(v => v * amp), one = Math.max(1, 0.02 * L);
  const most = Math.max(2, Math.round(0.12 * L)), ys = Array.from({ length: 2 * most + 1 }, (_, i) => i - most), cost = [0, 1, 2, 3].map(i => ys.map(y => at[i](0, y).cost + at[i + 4](0, y).cost)), jump = Math.max(1, Math.round(0.05 * L));
  let best = null;
  ys.forEach((a, i) => ys.forEach((b, j) => { if (Math.abs(a - b) > jump || (best && cost[0][i] + cost[1][j] >= best.c)) return; ys.forEach((c, k) => { if (Math.abs(b - c) > jump) return; ys.forEach((e, l) => { if (Math.abs(c - e) > jump || Math.abs(e - a) > jump || Math.max(a, b, c, e) - Math.min(a, b, c, e) < 2) return; const v = cost[0][i] + cost[1][j] + cost[2][k] + cost[3][l] + (0.1 * Math.abs(a + b + c + e) + 1.2 * (Math.abs(b - a - BOB[1]) + Math.abs(c - a - BOB[2]) + Math.abs(e - a - BOB[3]))) / one; if (!best || v < best.c - 1e-9) best = { c: v, y: [a, b, c, e] }; }); }); }));
  return { d, frames: at.map((q, i) => setLegs(rig, { ...stand, y: best.y[i % 4] }, q(0, best.y[i % 4]).legs)) };
}

function walkCut(drawn, opts) {
  const ahead = sideLook(drawn), rig = facing(drawn, ahead);   // (going, the feet point forward: the whole walk is worked out with those)
  const feet = walkerOf(rig), px = pxOf(rig), { at: ofLeg, H, L } = legsOf(rig), plan = feet && walkPlan(rig, feet, H >= 110 ? 2 : 0), d = plan ? plan.d : ofLeg(0.19, 2), b = ofLeg(0.035, 1), lean = H >= 110 ? 2 : 0;   // (a few degrees only roughen a small picture)
  const bob = [0, 1, 0, b > 1 ? -0.5 : -1];                   // contact, down, passing, up (higher, and the leg behind doesn't reach the ground)
  const wave = [1, 1, 0, -1, -1, -1, 0, 1];                   // near leg in front … far leg in front
  const at = (list, i) => list[((i % list.length) + list.length) % list.length];
  const { byId, has } = chain(rig), rest = placements(rig, {}).map, W = weaponInfo(rig, opts), armed = Boolean(opts && opts.weapon), hold = holdOf(rig, W), held = heldOf(rig), frames = [];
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
    const shift = shifts({
      // the shoulders turn against the hips, the elbows follow a frame later, the cape bobs a frame later. The head follows the
      // body a little late too, but never further off it than a pixel: the collar would open
      arm_front_upper: { x: px(-s) }, arm_back_upper: { x: px(s) },
      head: { y: Math.max(-1, Math.min(1, was - y)) }, cape: { y: was - y },
      // the thigh that comes forward pushes the skirt, then it falls back (moved, not turned: a turn breaks its pattern)
      skirt: { x: px([1, 1, 0, -1][i % 4]), y: was - y }
    });
    const body = placements(rig, poseFromWorld(rig, { y, world: { torso: lean, head: 0 } })).map.get("torso"), step = plan ? [] : [["back", i + 4], ["front", i]].filter(([side]) => legs.includes(side)).map(([side, k]) => [side, legAt(side, k % 8, body)]);
    frames.push(holdWeapon(rig, W, armed ? hold.wp : -45, (lift, wp) => {
      let pose = poseFromWorld(rig, {
        y, shift,
        world: {
          ...(armed ? {} : { arm_front_upper: turnOf(i, 18) - lift, arm_front_lower: turnOf(i - 1, 18) - 12 - lift }),
          arm_back_upper: -turnOf(i, 12), arm_back_lower: -turnOf(i - 1, 12) - 6, torso: lean, head: 0,
          cape: [9, 7, 4, 6][i % 4]
        },
        dir: !armed ? {} : hold === LOW ? { arm_front_upper: liftDir(hold.fu + turnOf(i, 10), lift), arm_front_lower: liftDir(hold.fl + turnOf(i - 1, 10), lift) } : carry(lift, 10 * s), weapon: wp
      });
      if (plan) pose = withLegs(pose, plan.frames[i]);
      for (const [side, leg] of step) pose = putFoot(rig, pose, side, leg);
      return held ? carryHeld(rig, pose, held, held.stands && !(armed && held.side === "front") ? STICK[i] : null, d) : pose;
    }));
  }
  return { id: "walk", fps: 10, loop: true, frames: ahead ? frames.map(p => ({ ...p, look: { ...ahead } })) : frames };
}

function idleCut(rig, opts) {
  const W = weaponInfo(rig, opts), armed = Boolean(opts && opts.weapon), hold = holdOf(rig, W), held = heldOf(rig), { has } = chain(rig);
  // breathing in: the chest rises, then the shoulders, then the head, last the hand with the weapon; out in the same order
  // (a big picture rises by two pixels, one at a time: the head is never more than a pixel off the collar)
  const A = Math.max(1, Math.round((num(rig.height) || restInfo(rig).height || 54) / 100)), big = A > 1, cape = [0, 0, 0, 3, 3, 3, 3, 0];
  const chest = big ? [0, 1, 2, 2, 1, 0, 0, 0] : [0, 1, 1, 1, 0, 0, 0, 0], arms = big ? [0, 1, 2, 2, 2, 1, 0, 0] : [0, 1, 1, 1, 1, 0, 0, 0];
  const head = big ? [0, 0, 1, 2, 2, 1, 0, 0] : [0, 0, 1, 1, 1, 1, 0, 0], hand = big ? [0, 0, 0, 1, 2, 2, 1, 0] : [0, 0, 0, 1, 1, 1, 0, 0], by = v => Math.round(big ? v * Math.min(A, 3) / 2 : v);
  const frames = chest.map((c, i) => holdWeapon(rig, W, armed ? hold.wp : -45, (lift, wp) => {
    const up = -by(c), legs = { y: -up }, of = (v, par) => -by(v) - par;
    const pose = poseFromWorld(rig, {
      y: up,
      shift: shifts({
        leg_front_upper: legs, leg_back_upper: legs, skirt: legs,
        ...(has("leg_front_upper") ? {} : { leg_front_lower: legs }), ...(has("leg_back_upper") ? {} : { leg_back_lower: legs }), cape: { y: of(arms[i], up) }, head: { y: of(head[i], up) },
        arm_front_upper: { y: of(arms[i], up) }, arm_back_upper: { y: of(arms[i], up) },
        arm_front_lower: { y: by(arms[i]) - by(hand[i]) }, arm_back_lower: { y: by(arms[i]) - by(hand[i]) }
      }),
      world: { cape: cape[i], ...(lift ? { arm_front_upper: -lift, arm_front_lower: -lift } : {}) },
      dir: armed ? { arm_front_upper: liftDir(hold.fu, lift), arm_front_lower: liftDir(hold.fl, lift) } : {}, weapon: wp
    });
    // (leaning on a staff: hand and staff stay where they are)
    return held ? carryHeld(rig, pose, held, held.stands && !(armed && held.side === "front") ? { x: 0 } : null) : pose;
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
  // a figure drawn with its feet together steps further, so the lunge has a stance too
  const wide = kf && kn ? Math.max(0, Math.round(0.3 * (num(rig.height) || 54)) - px(10) - Math.max(0, Math.round(kf.P.x - kn.P.x))) : 0;
  // short legs don't lunge as far
  const { L, H } = legsOf(rig), low = v => px(v * Math.min(1, L / (0.36 * H)));
  const foot = f => ({ dx: low(f?.dx || 0) + Math.round(wide * Math.max(0, f?.dx || 0) / 10), up: low(f?.up || 0), shin: f?.shin || 0 });
  const F = walkerOf(rig), steps = F && blowLegs(rig, F, K.map(k => k.lean), false, only);
  const frames = K.map((k, i) => {
    if (only && !only.includes(i)) return null;
    const was = K[Math.max(0, i - 1)];
    const asDrawn = blade && (i === 0 || i === K.length - 1);   // starts and ends the way it stands
    const stay = held && !blade && held.side === "back";   // the far arm just holds its staff
    const cloth = robe ? { bend: { skirt: { x: -Math.round(px(k.x) * 0.6) } } } : {};   // the hem comes after the body
    const pose = offGround(rig, holdWeapon(rig, W, k.wp, (lift, wp) => {
      let pose = poseFromWorld(rig, {
        x: steps ? steps[i].x : low(k.x), y: steps ? steps[i].y : low(robe ? k.y / 2 : k.y), ...cloth, shift: blade?.side === "back" ? null : shifts({ arm_front_upper: { x: Math.round((k.turn || 0) * wideOf(rig)) } }),
        world: { torso: k.lean, head: 0, skirt: 0, cape: Math.max(-6, Math.min(16, 3 * (k.x - was.x))), ...(stay ? { arm_back_upper: 0, arm_back_lower: 0 } : {}) },
        dir: asDrawn ? {} : { [`arm_${A[0]}_upper`]: liftDir(k.fu, lift), [`arm_${A[0]}_lower`]: liftDir(k.fl, lift), ...(stay ? {} : { [`arm_${A[1]}_upper`]: k.bu, [`arm_${A[1]}_lower`]: k.bl }) },
        weapon: wp, weaponBehind: Boolean(k.behind)
      });
      if (steps) return withLegs(pose, steps[i]);
      pose = putFoot(rig, pose, "back", foot(k.far));
      return putFoot(rig, pose, "front", foot(k.near));
    }), robe ? ["cape"] : undefined);
    return notUnder(rig, held || robe ? robeUp(rig, held ? carryHeld(rig, pose, held, null, 0, blade && !asDrawn ? k.wp - held.dir : 0) : pose) : pose);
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
 */
function heldOf(rig) {
  const { byId, has } = chain(rig);
  if (!has("held")) return null;
  const p = byId.get("held"), pv = pivotOf(p), rest = restInfo(rig), m = placements(rig, {}).map.get("held");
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
  const H = num(rig.height) || rest.height || 54, long = reach + other, pole = long >= 0.5 * H && other >= 0.25 * reach;
  return {
    side: /front/.test(p.parent || "") ? "front" : "back", arm: p.parent, dir: Math.round(dir), pole, blade: !pole && reach >= 0.25 * H && reach > 2 * other,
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
  const rest = placements(rig, {}).map, by = restInfo(rig).by, arm = held.arm;
  if (at && arm && rest.has(arm)) {
    const a = rest.get(arm).P, x = Math.round(at.x * d), y = -Math.round(at.up || 0);
    pose = putPart(rig, pose, arm, { x: a.x + x, y: a.y + y, angle: 0 });
    // the upper arm comes half the way
    const up = arm.replace("_lower", "_upper"), sh = pose.shift?.[arm];
    if (up !== arm && rest.has(up) && sh) pose = putPart(rig, { ...pose, shift: { ...pose.shift, [up]: { x: Math.round(sh.x / 3), y: 0 } } }, arm, { x: a.x + x, y: a.y + y, angle: 0 });
  }
  const turned = q => { const m = placements(rig, q).map, par = m.get(arm), { held: _, ...rot } = q.rot || {}, r = normAngle(angle - (par ? par.angle : 0)); return { ...q, rot: r ? { ...rot, held: r } : rot }; };
  pose = turned(pose);
  const m = placements(rig, pose).map, h = m.get("held"), a = m.get(arm), over = h && h.spr.w ? h.y + h.spr.h - 1 - by : 0;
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
    return robeUp(rig, offGround(rig, carryHeld(rig, pose, held, null, 0, turnOf(k.t || 0)), robe ? ["cape"] : undefined));
  });
  return { id: "swing", fps: 14, loop: false, frames };
}

/**
 * Dying with something in the hand: the figure falls as if it had nothing, the thing is let go after two frames, topples
 * forward and lies flat on the ground in front of the feet.
 */
function dropHeld(rig, fall) {
  const held = heldOf(rig);
  if (!held) return fall(rig);
  const bare = { ...rig, parts: rig.parts.filter(p => p.id !== "held") }, an = fall(bare), by = restInfo(rig).by, lower = by - restInfo(bare).by;
  const { byId } = chain(rig), p = byId.get("held"), pv = pivotOf(p), px = pxOf(rig), GO = 2;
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
  an.frames = an.frames.map((q, i) => {
    if (lower > 0 && i >= GO) q = { ...q, y: num(q.y) + lower };
    if (i > GO + 2) q = armDown(rig, q);
    if (i < GO) {
      q = carryHeld(rig, q, held, held.stands ? { x: -i, up: 0 } : null, 1, held.stands ? 0 : -8 * (i + 1));
      const m = placements(rig, q).map.get("held"), [cx, cy] = turn(held.mid.x, held.mid.y, m.angle);
      from = { a: m.angle, x: m.P.x + cx, y: m.P.y + cy };
      return q;
    }
    const k = path[Math.min(path.length - 1, i - GO)], a = Math.round(from.a + wrapDeg(lie - from.a) * k), [cx, cy] = turn(held.mid.x, held.mid.y, a);
    const x = Math.round(from.x + px(8) * k - cx - 0.5) + 0.5, t = i - GO + 1, y = held.stands ? on(a) : Math.min(on(a), Math.round(from.y + px(2.2 * t * t) - cy));
    return putPart(rig, q, "held", { x: x + pv.x - Math.floor(pv.x) - 0.5, y: k === 1 ? on(a) : y, angle: a });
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
  const frames = wave.map((s, i) => {
    const late = at(wave, i - 1), y = px(at(bob, i)), was = px(at(bob, i - 1));
    return holdWeapon(rig, W, -45, (lift, wp) => {
      let pose = poseFromWorld(rig, {
        y,
        shift: shifts({
          arm_front_upper: { x: px(-s) }, arm_front_lower: { x: px(-late) }, arm_back_upper: { x: px(s) }, arm_back_lower: { x: px(late) },
          head: { y: was - y }, cape: { y: was - y }, skirt: { y: was - y }
        }),
        bend: { skirt: { x: px(at(sway, i)) } },
        world: { cape: [9, 7, 4, 6][i % 4], ...(armed || !lift ? {} : { arm_front_upper: -lift, arm_front_lower: -lift }) },
        dir: armed ? carry(lift, 10 * s) : {}, weapon: wp
      });
      for (const side of legs) { const f = at(leg, side === "front" ? i : i + 4); pose = putFoot(rig, pose, side, { dx: Math.round(mid - sole(side)) + Math.round(f.x * d), up: px(f.up || 0) }); }
      if (held) pose = carryHeld(rig, pose, held, held.stands && !(armed && held.side === "front") ? STICK[i] : null, d);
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

return {
  walk: (rig, opts) => (isRobe(rig) ? walkRobe(rig, opts) : walkCut(rig, opts)),
  idle: idleCut,
  swing: (rig, opts) => { const h = heldOf(rig); return { id: "swing", fps: 14, loop: false, frames: withFeet(rig, { act: "swing" }, (r, only) => (opts?.weapon || h?.blade ? swingCut(r, opts, only) : h ? swingHeld(r, h, only) : punchCut(r, only)).frames) }; },
  death: rig => dropHeld(rig, bare => (isRobe(bare) ? deathRobe(bare) : { id: "death", fps: 10, loop: false, frames: withFeet(bare, { act: "death" }, (r, only) => deathCut(r, only).frames) }))
};
})();

// ─── version 6 (2026-12-08 evening: drawn blades; before the body stayed upright in the walk and shields, bows and guns were held as what they are) ──

const V6 = (() => {
const { placements, pxOf, shifts, putLeg, putPart, offGround, notUnder, soleOf, atOf } = poseTools, { turnThing, legsUnder, setLegs, standOn } = templateTools, { walkerOf, ankleFor, setLeg, hipUnder, facing } = motionTools, SIDES = ["back", "front"];
const putFoot = (rig, pose, side, at) => putLeg(rig, pose, { upper: `leg_${side}_upper`, lower: `leg_${side}_lower` }, at);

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
  { x: 0.5, pitch: 16, or: [10, 22], want: 7, most: 22 }, { x: 0.25, want: 16, most: 24 }, { x: 0, want: 7, most: 22 }, { x: -0.25, want: 6, most: 22 }, { x: -0.5, pitch: -22, or: [-14, -30], want: 14, most: 25 },
  { x: -0.5, up: 0.02, pitch: -34, most: 78 }, { x: -0.08, up: 0.13, pitch: -16, most: 78 }, { x: 0.38, up: 0.08, pitch: 8, most: 60 }
];
const LEG = /^(leg|foot)_/, withLegs = (pose, q) => { const only = o => Object.fromEntries(Object.entries(o || {}).filter(([k]) => LEG.test(k))), not = o => Object.fromEntries(Object.entries(o || {}).filter(([k]) => !LEG.test(k))), sh = { ...not(pose.shift), ...only(q.shift) }, { shift: _, ...out } = pose; return { ...out, rot: { ...not(pose.rot), ...only(q.rot) }, ...(Object.keys(sh).length ? { shift: sh } : {}) }; };

function walkPlan(rig, W, lean) {
  const L = W.L, d = Math.max(2, Math.round(0.235 * L)), all = L + (W.front.flat.low + W.back.flat.low) / 2;
  const footOf = (s, k) => {
    const g = GAIT[k % 8], v = W[s], most = Math.asin(Math.min(1, 0.3 * all / v.long)) / DEG, steep = p => Math.max(-most, p || 0);   // (a long foot doesn't stand up as steeply)
    // (two tracks almost in one: he is seen from the side now, however he stood)
    return { ...g, dx: Math.round(W.mid + (v.hip.x - W.mid) * 0.08 - v.ankle.x) + Math.round(4 * g.x * d), up: g.up ? Math.max(g.up > 0.1 ? 2 : 1, Math.round(g.up * all)) : 0, pitch: steep(g.pitch), or: (g.or || []).map(steep), on: g.up ? [0.1, 0.2, 0.3].map(v => Math.max(1, Math.round(v * L))) : [] };
  };
  // (one leg is often drawn a little longer than the other: its hip is a little higher, or the shorter one couldn't take the same step)
  const spare = s => W[s].reach - (W[s].ankle.y - W[s].hip.y), even = s => { const v = (spare("front") + spare("back")) / 2 - spare(s), m = Math.max(1, 0.06 * L); return Math.max(-m, Math.min(m, v)); };
  const stand = { x: 0, y: 0, rot: lean ? { torso: lean } : {} }, at = Array.from({ length: 8 }, (_, i) => legsUnder(rig, stand, { front: footOf("front", i), back: footOf("back", i + 4) }, {
    slack: Math.max(1, 0.05 * L), hips: s => ({ x: (W.mid - W[s].hip.x) * 0.65 + (s === "front" ? 1 : -1) * 0.05 * L * Math.cos(Math.PI * i / 4), y: even(s) })
  }));
  // the body is as high as the legs say, the same on both sides: what is best for the two frames of each phase, and never a jump between phases. It sinks
  // when the foot comes down flat and rises over the standing leg: about this much (BOB), at least by two pixels, or he glides
  const amp = Math.max(1, 0.03 * L), BOB = [0, 1, -0.3, -1].map(v => v * amp), one = Math.max(1, 0.02 * L);
  const most = Math.max(2, Math.round(0.12 * L)), ys = Array.from({ length: 2 * most + 1 }, (_, i) => i - most), cost = [0, 1, 2, 3].map(i => ys.map(y => at[i](0, y).cost + at[i + 4](0, y).cost)), jump = Math.max(1, Math.round(0.05 * L));
  let best = null;
  ys.forEach((a, i) => ys.forEach((b, j) => { if (Math.abs(a - b) > jump || (best && cost[0][i] + cost[1][j] >= best.c)) return; ys.forEach((c, k) => { if (Math.abs(b - c) > jump) return; ys.forEach((e, l) => { if (Math.abs(c - e) > jump || Math.abs(e - a) > jump || Math.max(a, b, c, e) - Math.min(a, b, c, e) < 2) return; const v = cost[0][i] + cost[1][j] + cost[2][k] + cost[3][l] + (0.1 * Math.abs(a + b + c + e) + 1.2 * (Math.abs(b - a - BOB[1]) + Math.abs(c - a - BOB[2]) + Math.abs(e - a - BOB[3]))) / one; if (!best || v < best.c - 1e-9) best = { c: v, y: [a, b, c, e] }; }); }); }));
  return { d, frames: at.map((q, i) => setLegs(rig, { ...stand, y: best.y[i % 4] }, q(0, best.y[i % 4]).legs)) };
}

function walkCut(drawn, opts) {
  const ahead = sideLook(drawn), rig = facing(drawn, ahead);   // (going, the feet point forward: the whole walk is worked out with those)
  const feet = walkerOf(rig), px = pxOf(rig), { at: ofLeg, H, L } = legsOf(rig), plan = feet && walkPlan(rig, feet, H >= 110 ? 2 : 0), d = plan ? plan.d : ofLeg(0.19, 2), b = ofLeg(0.035, 1), lean = H >= 110 ? 2 : 0;   // (a few degrees only roughen a small picture)
  const bob = [0, 1, 0, b > 1 ? -0.5 : -1];                   // contact, down, passing, up (higher, and the leg behind doesn't reach the ground)
  const wave = [1, 1, 0, -1, -1, -1, 0, 1];                   // near leg in front … far leg in front
  const at = (list, i) => list[((i % list.length) + list.length) % list.length];
  const { byId, has } = chain(rig), rest = placements(rig, {}).map, W = weaponInfo(rig, opts), armed = Boolean(opts && opts.weapon), hold = holdOf(rig, W), held = heldOf(rig), frames = [];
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
    const shift = shifts({
      // the shoulders turn against the hips, the elbows follow a frame later, the cape bobs a frame later. The head follows the
      // body a little late too, but never further off it than a pixel: the collar would open
      arm_front_upper: { x: px(-s) }, arm_back_upper: { x: px(s) },
      head: { y: Math.max(-1, Math.min(1, was - y)) }, cape: { y: was - y },
      // the thigh that comes forward pushes the skirt, then it falls back (moved, not turned: a turn breaks its pattern)
      skirt: { x: px([1, 1, 0, -1][i % 4]), y: was - y }
    });
    const body = placements(rig, poseFromWorld(rig, { y, world: { torso: lean, head: 0 } })).map.get("torso"), step = plan ? [] : [["back", i + 4], ["front", i]].filter(([side]) => legs.includes(side)).map(([side, k]) => [side, legAt(side, k % 8, body)]);
    frames.push(holdWeapon(rig, W, armed ? hold.wp : -45, (lift, wp) => {
      let pose = poseFromWorld(rig, {
        y, shift,
        world: {
          ...(armed ? {} : { arm_front_upper: turnOf(i, 18) - lift, arm_front_lower: turnOf(i - 1, 18) - 12 - lift }),
          arm_back_upper: -turnOf(i, 12), arm_back_lower: -turnOf(i - 1, 12) - 6, torso: lean, head: 0,
          cape: [9, 7, 4, 6][i % 4]
        },
        dir: !armed ? {} : hold === LOW ? { arm_front_upper: liftDir(hold.fu + turnOf(i, 10), lift), arm_front_lower: liftDir(hold.fl + turnOf(i - 1, 10), lift) } : carry(lift, 10 * s), weapon: wp
      });
      if (plan) pose = withLegs(pose, plan.frames[i]);
      for (const [side, leg] of step) pose = putFoot(rig, pose, side, leg);
      return held ? carryAll(rig, pose, h => [h.stands && !(armed && h.side === "front") ? STICK[i] : null, d]) : pose;
    }));
  }
  return { id: "walk", fps: 10, loop: true, frames: ahead ? frames.map(p => ({ ...p, look: { ...ahead } })) : frames };
}

function idleCut(rig, opts) {
  const W = weaponInfo(rig, opts), armed = Boolean(opts && opts.weapon), hold = holdOf(rig, W), held = heldOf(rig), { has } = chain(rig);
  // breathing in: the chest rises, then the shoulders, then the head, last the hand with the weapon; out in the same order
  // (a big picture rises by two pixels, one at a time: the head is never more than a pixel off the collar)
  const A = Math.max(1, Math.round((num(rig.height) || restInfo(rig).height || 54) / 100)), big = A > 1, cape = [0, 0, 0, 3, 3, 3, 3, 0];
  const chest = big ? [0, 1, 2, 2, 1, 0, 0, 0] : [0, 1, 1, 1, 0, 0, 0, 0], arms = big ? [0, 1, 2, 2, 2, 1, 0, 0] : [0, 1, 1, 1, 1, 0, 0, 0];
  const head = big ? [0, 0, 1, 2, 2, 1, 0, 0] : [0, 0, 1, 1, 1, 1, 0, 0], hand = big ? [0, 0, 0, 1, 2, 2, 1, 0] : [0, 0, 0, 1, 1, 1, 0, 0], by = v => Math.round(big ? v * Math.min(A, 3) / 2 : v);
  const frames = chest.map((c, i) => holdWeapon(rig, W, armed ? hold.wp : -45, (lift, wp) => {
    const up = -by(c), legs = { y: -up }, of = (v, par) => -by(v) - par;
    const pose = poseFromWorld(rig, {
      y: up,
      shift: shifts({
        leg_front_upper: legs, leg_back_upper: legs, skirt: legs,
        ...(has("leg_front_upper") ? {} : { leg_front_lower: legs }), ...(has("leg_back_upper") ? {} : { leg_back_lower: legs }), cape: { y: of(arms[i], up) }, head: { y: of(head[i], up) },
        arm_front_upper: { y: of(arms[i], up) }, arm_back_upper: { y: of(arms[i], up) },
        arm_front_lower: { y: by(arms[i]) - by(hand[i]) }, arm_back_lower: { y: by(arms[i]) - by(hand[i]) }
      }),
      world: { cape: cape[i], ...(lift ? { arm_front_upper: -lift, arm_front_lower: -lift } : {}) },
      dir: armed ? { arm_front_upper: liftDir(hold.fu, lift), arm_front_lower: liftDir(hold.fl, lift) } : {}, weapon: wp
    });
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
  const frames = wave.map((s, i) => {
    const late = at(wave, i - 1), y = px(at(bob, i)), was = px(at(bob, i - 1));
    return holdWeapon(rig, W, -45, (lift, wp) => {
      let pose = poseFromWorld(rig, {
        y,
        shift: shifts({
          arm_front_upper: { x: px(-s) }, arm_front_lower: { x: px(-late) }, arm_back_upper: { x: px(s) }, arm_back_lower: { x: px(late) },
          head: { y: was - y }, cape: { y: was - y }, skirt: { y: was - y }
        }),
        bend: { skirt: { x: px(at(sway, i)) } },
        world: { cape: [9, 7, 4, 6][i % 4], ...(armed || !lift ? {} : { arm_front_upper: -lift, arm_front_lower: -lift }) },
        dir: armed ? carry(lift, 10 * s) : {}, weapon: wp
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

return {
  walk: (rig, opts) => (isRobe(rig) ? walkRobe(rig, opts) : walkCut(rig, opts)),
  idle: idleCut,
  swing: (rig, opts) => { const h = heldOf(rig); return { id: "swing", fps: 14, loop: false, frames: withFeet(rig, { act: "swing" }, (r, only) => (opts?.weapon || h?.blade ? swingCut(r, opts, only) : h ? swingHeld(r, h, only) : punchCut(r, only)).frames) }; },
  death: rig => dropHeld(rig, bare => (isRobe(bare) ? deathRobe(bare) : { id: "death", fps: 10, loop: false, frames: withFeet(bare, { act: "death" }, (r, only) => deathCut(r, only).frames) }))
};
})();

const OLD = { walk: walkCut, idle: idleCut, swing: swingCut, death: deathCut };

/** what animationFor(rig, id, opts) gave in version opts.v (1 when it isn't said) for a rig cut from the standing picture, or null */
export const oldAnimationFor = (rig, id, opts = {}) => { const t = (opts?.v === 6 ? V6 : opts?.v === 5 ? V5 : opts?.v === 4 ? V4 : opts?.v === 3 ? V3 : opts?.v === 2 ? V2 : OLD)[id]; return t ? t(rig, opts) : null; };
