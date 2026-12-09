/**
 * The motion library: a motion is a script (JSON, "motion/1", docs/动作库-接口约定.md) that says how a body moves, in lengths of its own legs and
 * arms; here it becomes the frames of one figure. Presets, his own motions and what an AI writes are the same kind of script.
 * The script can't break a body: knees and elbows bend one way only, a foot on the ground stays where it is, nothing goes into the ground or hangs
 * over it, weapon, cape, skirt and things in the hand follow by themselves. No chance, no clock, no DOM: the same in browser, worker and Node.
 *
 *   cleanMotion(src, kind)          → { motion, problems: [中文] }: checked, put right; motion null = no use. kind: the body (module or id; none = human)
 *   motionFrames(rig, motion, opts) → { id, fps, loop, frames: [Pose], hit, info }; opts.weapon as in animationFor
 *   checkMotion(rig, result, opts)  → [中文]: what is wrong with the frames (result of motionFrames, or an array of poses); opts.script: only what the script can change
 *   motionUnits(rig)                → { L, A, height, robe, parts, …}: the lengths the script counts in, in pixels
 */
import { normAngle } from "./hands.js";
import { forwardKinematics, partToWorld, poseFromWorld, restInfo, posePlacements, groundPose, cleanWeaponDir, isRobe, withFeet, withMantle, poseTools, templateTools, motionTools } from "./rig.js";

const { turnThing } = templateTools, { chain, pivotOf, turn: turned, wrapDeg, num, DEG, pxOf, shifts, offGround, notUnder, soleOf, ankleOf, putPart } = poseTools;
const { walkerOf, ankleFor, bendLeg, setLeg, hipUnder, putFoot, legsOf, wideOf, weaponInfo, holdOf, holdFor, LOW, heldOf, heldAll, carryHeld, robeUp, shoesWith, lieRobe, downFrom, restDirection } = motionTools;

export const FORMAT = "motion/1";
export const MOTION_KINDS = Object.freeze(["move", "attack", "idle", "death", "other"]);
const EASES = ["linear", "in", "out", "inout", "hold"], MAX_FRAMES = 24, MAX_KEYS = 24, SIDES = ["near", "far"], PART = { near: "front", far: "back" };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mix = (a, b, t) => a + (b - a) * t, r3 = v => Math.round(v * 1000) / 1000 + 0, isNum = v => typeof v === "number" && Number.isFinite(v), own = (o, k) => (o && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);

// ─── the script ────────────────────────────────────────────────────────────────

/** a foot that stands and goes less far than this (of the leg) stays where it is; further is a step */
const SHORT = 0.16;

/** what may be in a key: [least, most]; beyond that it is pulled back */
const LIMITS = { hipsX: [-4, 4], hipsY: [-0.85, 3], lean: [-100, 110], twist: [-80, 80], head: [-60, 60], arm: [-400, 400], elbow: [0, 150], hand: [-90, 90], footX: [-4, 4], footY: [0, 4], pitch: [-95, 95], weapon: [-720, 720], turn: [-1080, 1080], part: [-360, 360], size: [-0.9, 2] };

/** scripts that went through cleanMotion (as they came out of it) */
const cleaned = new WeakSet();

/** text for a person: one line, no control characters */
const line = (v, most) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f<>]+/g, " ").trim().slice(0, most) : "");

export function cleanMotion(src, kind = null) {
  const problems = [], say = t => { if (problems.length < 12 && !problems.includes(t)) problems.push(t); };
  const body = typeof kind === "string" ? kind : kind?.id || (typeof own(src, "body") === "string" ? own(src, "body") : "human"), human = body === "human";
  if (!src || typeof src !== "object" || Array.isArray(src)) return { motion: null, problems: ["不是动作脚本（应该是一个 JSON 对象）"] };
  if (own(src, "format") !== undefined && src.format !== FORMAT) say(`format 应该是 ${FORMAT}`);
  if (typeof own(src, "body") === "string" && src.body !== body) return { motion: null, problems: [`这是「${line(src.body, 20)}」的动作，不是「${body}」的`] };
  const list = own(src, "keys");
  if (!Array.isArray(list) || !list.length) return { motion: null, problems: ["没有关键帧（keys）"] };
  if (list.length > MAX_KEYS * 2) say(`关键帧太多（${list.length} 个），只用前 ${MAX_KEYS * 2} 个`);
  const raw = [];
  for (const k of list.slice(0, MAX_KEYS * 2)) { if (k && typeof k === "object" && !Array.isArray(k)) raw.push(k); else say("有的关键帧不是对象，去掉了"); }
  if (!raw.length) return { motion: null, problems: [...problems, "没有能用的关键帧"] };
  const mirror = own(src, "mirror") === true && human, sort = MOTION_KINDS.includes(own(src, "kind")) ? src.kind : "other";
  const places = raw.map((k, i) => (isNum(own(k, "f")) ? k.f : i + 1)), last = Math.max(...places);
  let frames = isNum(own(src, "frames")) ? Math.round(src.frames) : Math.round(mirror ? 2 * last : last);
  if (frames < 2 || frames > MAX_FRAMES) { say(`帧数 ${frames} 不行，要 2 到 ${MAX_FRAMES}`); frames = clamp(frames, 2, MAX_FRAMES); }
  if (mirror && frames % 2) frames++;
  const end = mirror ? frames / 2 : frames, fps = isNum(own(src, "fps")) ? clamp(Math.round(src.fps), 2, 30) : sort === "idle" ? 6 : 12;
  const keys = new Map();
  /** a number out of a key, pulled into its limits; undefined = not there or no use */
  const take = (v, what, f, name) => {
    if (v === undefined || v === null) return undefined;
    if (!isNum(v)) { say(`第 ${f} 帧的 ${name} 不是数字，没用它`); return undefined; }
    const [a, b] = LIMITS[what];
    if (v < a - 1e-9 || v > b + 1e-9) { if (what === "elbow" && v < 0) say(`第 ${f} 帧的 ${name}：肘只能往一个方向弯（0 到 150），改成 0`); else if (v < a - 0.15 * (b - a) || v > b + 0.15 * (b - a)) say(`第 ${f} 帧的 ${name} = ${Math.abs(v) < 1e6 ? r3(v) : "很大的数"} 太离谱，拉回到 ${a} 到 ${b}`); }
    return r3(clamp(v, a, b));
  };
  const pair = (v, x, y, f, name) => { if (v === undefined || v === null) return undefined; if (!Array.isArray(v) || v.length < 2) { say(`第 ${f} 帧的 ${name} 应该是两个数`); return undefined; } const a = take(v[0], x, f, name), b = take(v[1], y, f, name); return a === undefined || b === undefined ? undefined : [a, b]; };
  raw.forEach((k, i) => {
    const f = Math.round(places[i]);
    if (f < 1 || f > end) { say(mirror && f > end && f <= frames ? `mirror 的动作只写前一半（1 到 ${end}），第 ${f} 帧没用` : `关键帧 f = ${Math.abs(f) < 1e6 ? f : "很大的数"} 不在 1 到 ${end} 里，没用`); return; }
    const q = keys.get(f) || { f };
    if (EASES.includes(own(k, "ease"))) q.ease = k.ease;
    const set = (id, v) => { if (v !== undefined) q[id] = v; };
    set("hips", pair(own(k, "hips"), "hipsX", "hipsY", f, "hips"));
    for (const id of human ? ["lean", "twist", "head", "turn"] : ["turn"]) set(id, take(own(k, id), id, f, id));
    for (const id of ["air", "lie"]) if (typeof own(k, id) === "boolean") q[id] = k[id];
    if (human) {
      const w = own(k, "weapon");
      if (w === null || w === "auto") q.weapon = "auto"; else set("weapon", take(w, "weapon", f, "weapon"));
      for (const s of SIDES) {
        const v = own(k, s);
        if (v === undefined || v === null) continue;
        if (typeof v !== "object" || Array.isArray(v)) { say(`第 ${f} 帧的 ${s} 应该是 { arm, foot, … }`); continue; }
        const o = { ...q[s] }, arm = own(v, "arm"), foot = own(v, "foot"), tip = own(v, "pitch");
        if (arm === "rest" || arm === "hip" || arm === "knee" || (arm === "near" && s === "far")) o.arm = arm; else if (typeof arm === "string") say(`第 ${f} 帧的 ${s}.arm 不认识 "${line(arm, 12)}"`); else { const p = pair(arm, "arm", "elbow", f, `${s}.arm`); if (p) o.arm = p; }
        const hand = take(own(v, "hand"), "hand", f, `${s}.hand`); if (hand !== undefined) o.hand = hand;
        if (foot === "rest") { o.foot = foot; } else if (typeof foot === "string") say(`第 ${f} 帧的 ${s}.foot 不认识 "${line(foot, 12)}"`); else { const p = pair(foot, "footX", "footY", f, `${s}.foot`); if (p) o.foot = p; }
        const pitch = tip === "auto" ? undefined : take(tip, "pitch", f, `${s}.pitch`); if (pitch !== undefined) o.pitch = pitch;
        if (Object.keys(o).length) q[s] = o;
      }
    } else for (const [id, most] of [["parts", "part"], ["size", "size"]]) {
      const v = own(k, id), o = {};
      if (!v || typeof v !== "object" || Array.isArray(v)) continue;
      for (const n of Object.keys(v).slice(0, 40)) {
        if (!/^[a-z][a-z0-9_]{0,31}$/i.test(n) || (typeof kind === "object" && kind?.info && !kind.info.has(n))) { say(`没有「${line(n, 24)}」这个部件`); continue; }
        if (id === "parts") { const a = take(v[n], most, f, n); if (a !== undefined) o[n] = a; } else { const a = pair(v[n], most, most, f, n); if (a) o[n] = a; }
      }
      if (Object.keys(o).length) q[id] = { ...q[id], ...o };
    }
    keys.set(f, q);
  });
  if (!keys.size) return { motion: null, problems: [...problems, "没有能用的关键帧"] };
  const sorted = [...keys.values()].sort((a, b) => a.f - b.f), loop = typeof own(src, "loop") === "boolean" ? src.loop : sort === "move" || sort === "idle";
  if (sorted.length < 2 && !mirror) say("只有一个关键帧，不会动");
  const hit = (Array.isArray(own(src, "hit")) ? src.hit : isNum(own(src, "hit")) ? [src.hit] : []).slice(0, 8).filter(isNum).map(Math.round), good = [...new Set(hit.filter(v => v >= 1 && v <= frames))].sort((a, b) => a - b);
  if (hit.some(v => v < 1 || v > frames)) say(`hit 要在 1 到 ${frames} 里`);
  if (sort === "attack" && !good.length) say("攻击动作要写 hit（打中的是第几帧）");
  const id = typeof own(src, "id") === "string" && /^[a-z0-9_]{1,40}$/.test(src.id) ? src.id : (line(own(src, "id"), 60).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "motion"), step = isNum(own(src, "step")) ? r3(clamp(src.step, 0, 8)) : undefined, needs = own(src, "needs");
  const motion = { format: FORMAT, id, name: line(own(src, "name"), 40) || id, body, kind: sort, about: line(own(src, "about"), 200), needs: needs === "weapon" || needs === "bare" ? needs : null, ...(own(src, "carry") === true ? { carry: true } : {}), ...(own(src, "clean") === true ? { clean: true } : {}), ...(Array.isArray(own(src, "before")) && cleanMotion({ ...src, before: undefined, keys: src.before }, kind).motion ? { before: cleanMotion({ ...src, before: undefined, keys: src.before }, kind).motion.keys } : {}), frames, fps, loop, hit: good, ...(mirror ? { mirror } : {}), ...(step !== undefined ? { step } : {}), keys: sorted };
  cleaned.add(motion);
  return { motion, problems };
}

// ─── the script, frame by frame ────────────────────────────────────────────────

const EASE = { linear: t => t, in: t => t * t, out: t => 1 - (1 - t) * (1 - t), inout: t => t * t * (3 - 2 * t), hold: () => 0 };
const swap = k => ({ ...k, near: k.far, far: k.near, twist: -k.twist });

/** every key complete: what it doesn't say comes from the key before (the first: standing as drawn) */
function fullKeys(m) {
  const side = { arm: "rest", hand: 0, foot: "rest", pitch: null }, out = [];
  let was = { hips: [0, 0], lean: 0, twist: 0, head: 0, weapon: "auto", turn: 0, out: 0, lie: false, parts: {}, size: {}, near: side, far: side }, round = 0;
  for (const k of m.keys) {
    // turn counts on from key to key; after a whole turn he is upright again and the count starts again from 0 (turn = on the way into a key, out = on the way out of it)
    const to = k.turn === undefined ? was.out : round && (k.turn === round || Math.abs(k.turn) > 360) ? k.turn - round : k.turn, whole = to !== 0 && to % 360 === 0;
    round = whole ? to : to === 0 && round ? round : 0;
    const q = { ...was, ...k, turn: to, out: whole ? 0 : to, parts: { ...was.parts, ...k.parts }, size: { ...was.size, ...k.size }, air: Boolean(k.air), ease: k.ease || "inout", lie: k.lie ?? (k.turn === undefined ? was.lie : false) };
    // (a foot that goes somewhere else has a pitch of its own again)
    for (const s of SIDES) q[s] = { ...was[s], ...(k[s]?.foot ? { pitch: null } : {}), ...k[s] };
    out.push(q); was = q;
  }
  if (m.mirror) out.push(...out.map(k => ({ ...swap(k), f: k.f + m.frames / 2 })));
  return out;
}

/** { a, b, t } for frame i (from 1): between which keys, how far */
function between(m, keys, i) {
  const next = keys.findIndex(k => k.f > i), N = m.frames;
  let a = next < 0 ? keys.at(-1) : keys[next - 1], b = next < 0 ? keys[0] : keys[next], from, to;
  if (!a) { if (!m.loop) return { a: b, b, t: 0, raw: 0 }; a = keys.at(-1); from = a.f - N; to = b.f; }
  else if (next < 0) { if (!m.loop || a.f === i) return { a, b: a, t: 0, raw: 0 }; from = a.f; to = b.f + N; }
  else { from = a.f; to = b.f; }
  const t = to > from ? (i - from) / (to - from) : 0;
  if (!t) return { a, b: a, t: 0, raw: 0 };
  return { a, b, t: EASE[b.ease](t), raw: t };
}

// ─── a person ──────────────────────────────────────────────────────────────────

const hulls = new WeakMap();
/** the outermost corners of a part seen from its joint */
function hullOf(p) {
  const key = p.rgba, had = hulls.get(key), pv = pivotOf(p);
  if (had && had.x === pv.x && had.y === pv.y) return had.pts;
  const ends = [];
  for (let y = 0; y < p.h; y++) { let a = -1, b = -1; for (let x = 0; x < p.w; x++) if (p.rgba[(y * p.w + x) * 4 + 3] >= 128) { if (a < 0) a = x; b = x; } if (a >= 0) ends.push([a - pv.x, y - pv.y], [b + 1 - pv.x, y - pv.y], [a - pv.x, y + 1 - pv.y], [b + 1 - pv.x, y + 1 - pv.y]); }
  const pts = new Map();
  for (let d = 0; d < 360; d += 10) { const c = Math.cos(d * DEG), s = Math.sin(d * DEG); let best = null, v = -Infinity; for (const q of ends) { const w = q[0] * c + q[1] * s; if (w > v) { v = w; best = q; } } if (best) pts.set(best.join(), best); }
  hulls.set(key, { x: pv.x, y: pv.y, pts: [...pts.values()] });
  return [...pts.values()];
}
/** how far below its joint a part reaches, turned by `angle` */
const lowOf = (p, angle) => { const c = Math.cos(angle * DEG), s = Math.sin(angle * DEG); let v = -Infinity; for (const [x, y] of hullOf(p)) v = Math.max(v, s * x + c * y); return v; };

/** the figure as it stands: joints, lengths, what it carries */
function figure(rig, opts = {}) {
  const { byId, has } = chain(rig), rest = restInfo(rig), fk = forwardKinematics(rig, {}), { L, H } = legsOf(rig), W = walkerOf(rig), C = { rig, byId, has, H, L, W, by: rest.by, rest: fk, px: pxOf(rig), robe: isRobe(rig), held: heldOf(rig), things: heldAll(rig), armed: Boolean(opts.weapon), wide: wideOf(rig), weapon: weaponInfo(rig, opts) };
  C.hold = holdOf(rig, C.weapon);
  // legs: three parts, two (the foot is on the shin) or only a shoe under a robe
  C.leg = {};
  for (const s of SIDES) {
    const u = `leg_${PART[s]}_upper`, l = `leg_${PART[s]}_lower`;
    if (W) { C.leg[s] = { ...W[PART[s]], feet: 3 }; continue; }
    if (!has(l)) continue;
    const lo = byId.get(l), flat = soleOf(lo, 0), knee = fk[l];
    if (has(u) && lo.parent === u) { const a = ankleOf(lo), ankle = { x: knee.x + a.x, y: knee.y + a.y }, hip = fk[u], thigh = Math.max(0.5, Math.hypot(knee.x - hip.x, knee.y - hip.y)), shin = Math.max(0.5, Math.hypot(a.x, a.y)); C.leg[s] = { side: PART[s], feet: 2, hip, knee, ankle, thigh, shin, reach: thigh + shin, up: downFrom(hip, knee), low: downFrom(knee, ankle), flat, lower: lo }; }
    else C.leg[s] = { side: PART[s], feet: 1, ankle: { x: Math.floor(knee.x) + (flat.heel + flat.toe + 1) / 2, y: knee.y }, flat, lower: lo };
  }
  const legs = Object.values(C.leg), root = fk.torso || Object.values(fk)[0] || { x: 0, y: 0 };
  C.mid = legs.length && legs.every(v => v.hip) ? legs.reduce((a, v) => a + v.hip.x, 0) / legs.length : legs.length ? legs.reduce((a, v) => a + v.ankle.x, 0) / legs.length : root.x;
  // arms: a = where the upper arm points (0 = hangs, 90 = forward, 180 = up), b = the bend of the elbow; as drawn
  C.arm = {};
  for (const s of SIDES) {
    const u = `arm_${PART[s]}_upper`, l = `arm_${PART[s]}_lower`, two = has(u) && has(l) && byId.get(l).parent === u, id = has(u) ? u : has(l) ? l : null;
    if (!id) continue;
    const du = restDirection(rig, id), dl = two ? restDirection(rig, l) : du, end = byId.get(two ? l : id), thing = C.things.find(h => h.arm === end.id), hold = thing ? byId.get(thing.id).at : null, g = hold ? { x: num(hold.x), y: num(hold.y) } : rig.grip && rig.grip.part === end.id ? { x: num(rig.grip.x), y: num(rig.grip.y) } : handEnd(end), pv = pivotOf(end), a = wrapDeg(90 - du), b = two ? wrapDeg(du - dl) : 0, q = fk[id], e = two ? fk[l] : null;
    C.arm[s] = { s, upper: u, lower: l, two, id, end: end.id, hand: g, upperLong: e ? Math.hypot(e.x - q.x, e.y - q.y) : 0, lowerLong: Math.hypot(g.x - pv.x, g.y - pv.y), toward: Math.atan2(g.y - pv.y, g.x - pv.x) / DEG - dl, rest: [a, b] };
  }
  // how far each shoulder can go forward and back and still be on the body
  const body = has("torso") ? byId.get("torso") : null;
  for (const v of Object.values(C.arm)) {
    const t = fk[v.id], o = fk.torso, pv = body && pivotOf(body), thick = Math.min(byId.get(v.id).w, byId.get(v.id).h), x = body ? t.x - o.x + pv.x : 0, y = body ? Math.round(t.y - o.y + pv.y + 0.25 * thick) : 0;
    let l = Infinity, r = -Infinity;
    for (let j = Math.max(0, y - 1); body && j <= Math.min(body.h - 1, y + 1); j++) for (let i = 0; i < body.w; i++) if (body.rgba[(j * body.w + i) * 4 + 3] >= 128) { l = Math.min(l, i); r = Math.max(r, i + 1); }
    const edge = 0.3 * thick; v.can = r > l ? [Math.min(0, l + edge - x), Math.max(0, r - edge - x)] : [0, 0];
  }
  const arms = Object.values(C.arm);
  C.A = arms.length ? Math.max(...arms.map(v => v.upperLong + v.lowerLong)) : 0.4 * H;
  return C;
}
/** the hand of an arm nobody said where it is: the middle of its far end */
function handEnd(p) {
  const pv = pivotOf(p), px = [];
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) if (p.rgba[(y * p.w + x) * 4 + 3] >= 128) px.push([Math.hypot(x + 0.5 - pv.x, y + 0.5 - pv.y), x + 0.5, y + 0.5]);
  if (!px.length) return pv;
  px.sort((a, b) => b[0] - a[0]);
  const n = px.slice(0, Math.max(1, Math.round(px.length * 0.22)));
  return { x: n.reduce((a, v) => a + v[1], 0) / n.length, y: n.reduce((a, v) => a + v[2], 0) / n.length };
}

export function motionUnits(rig) {
  const C = figure(rig);
  return { L: r3(C.L), A: r3(C.A), height: C.H, robe: C.robe, feet: Boolean(C.W), farArm: Boolean(C.arm.far), nearArm: Boolean(C.arm.near), farLeg: Boolean(C.leg.far), cape: C.has("cape"), skirt: C.has("skirt"), held: C.held ? { hand: C.held.side === "front" ? "near" : "far", what: C.held.pole ? "pole" : C.held.blade ? "blade" : "thing" } : null, parts: rig.parts.map(p => p.id) };
}

/**
 * All frames of a script in numbers of this figure: hips (pixels), feet { dx: from where it stands, up, on: it stands, pitch or null, rest: share of "as drawn" },
 * arms [a, b], weapon direction. Feet that stand don't slide: in a moving loop they go back by the same whole pixels every frame.
 */
function plan(C, m) {
  const keys = fullKeys(m), N = m.frames, L = C.L, out = [], small = C.robe ? 0.5 : 1;
  const restX = s => (C.leg[s] ? (C.leg[s].ankle.x - C.mid) / L : 0), footOf = (k, s) => (k[s].foot === "rest" ? [restX(s), 0] : k[s].foot), still = k => k.out === 0 && !k.lie;
  for (let i = 1; i <= N; i++) {
    const { a, b, t, raw } = between(m, keys, i), v = (g, w = t) => mix(g(a), g(b), w), f = { i, t, hips: [v(k => k.hips[0]), v(k => k.hips[1])], lean: v(k => k.lean), twist: v(k => k.twist), head: v(k => k.head), turn: a === b || !raw ? a.out : mix(a.out, b.turn, t), lie: t > 0.5 ? b.lie : a.lie, air: a === b || !raw ? a.air : a.air || b.air, feet: {}, arms: {}, key: !raw };
    // (a body that is turned takes its legs along: the feet are counted from the hips then)
    f.free = f.lie || Math.abs(f.turn) > 1e-9;
    // (one foot after the other, or he hops)
    const goes = s => { const p = footOf(a, s), q = footOf(b, s); return raw && !m.loop && p[1] < 0.015 && q[1] < 0.015 && Math.abs(p[0] - q[0]) > 0.05; }, both = !f.free && !f.air && goes("near") && goes("far");
    for (const s of SIDES) {
      const p = footOf(a, s), q = footOf(b, s), ha = still(a) ? a.hips : [0, 0], hb = still(b) ? b.hips : [0, 0];
      let x, y, way = raw;
      if (both) { way = clamp(2 * raw - (s === "near" ? 0 : 1), 0, 1); x = mix(p[0], q[0], way); y = 0; }
      else if (still(a) && still(b) && !f.free) { x = mix(p[0], q[0], t); y = mix(p[1], q[1], t); }
      else { x = mix(p[0] - ha[0], q[0] - hb[0], t); y = mix(p[1] - ha[1], q[1] - hb[1], t); if (!f.free) { x += f.hips[0]; y = Math.max(0, y + f.hips[1]); } }
      const ground = y < 0.015 && !f.free, moves = ground && way % 1 && !m.loop && Math.abs(p[0] - q[0]) > 0.05;
      // from one place on the ground to another: a step, not a slide
      if (moves) y = Math.min(0.14, 0.04 + 0.16 * Math.abs(p[0] - q[0])) * Math.sin(Math.PI * way);
      const share = k => (k[s].foot === "rest" ? 1 : 0), pa = a[s].pitch, pb = b[s].pitch;
      f.feet[s] = { x, up: y, on: ground && !moves && !(f.air && y > 0), rest: mix(share(a), share(b), t), pitch: pa === null && pb === null ? null : [pa, pb, t] };
      f.arms[s] = { a: a[s].arm, b: b[s].arm, t, hand: v(k => k[s].hand) };
    }
    f.weapon = { a: a.weapon, b: b.weapon, t };
    out.push(f);
  }
  // how far the ground goes per frame
  let d = 0;
  if (m.loop && m.kind === "move") {
    let step = m.step;
    if (step === undefined) { const go = []; for (const s of SIDES) for (let i = 0; i < N; i++) { const p = out[i].feet[s], q = out[(i + 1) % N].feet[s]; if (p.on && q.on && p.x > q.x) go.push(p.x - q.x); } step = go.length ? N * go.reduce((a, v) => a + v, 0) / go.length : 0; }
    d = step ? Math.max(1, Math.round(step * small * L / N)) : 0;
  }
  for (const s of SIDES) {
    const F = out.map(f => f.feet[s]);
    for (const f of F) { f.dx = Math.round(C.mid + f.x * small * L - (C.leg[s]?.ankle.x ?? C.mid)); f.up = f.on ? 0 : Math.max(0, f.up * L * (C.robe ? 0.5 : 1)); if (f.rest === 1) f.dx = 0; }
    if (!d) {
      // a foot that stands and is only meant a little further on stays where it is: where he stands as drawn, or else where it came down
      for (let i = 0; i < N; ) {
        let n = i + 1; while (n < N && F[i].on && F[n].on && Math.abs(F[n].dx - F[n - 1].dx) <= Math.max(1, SHORT * L)) n++;
        const at = F.slice(i, n).some(f => f.rest === 1) ? 0 : F[i].dx; for (let k = i; k < n && F[i].on; k++) F[k].dx = at;
        i = n;
      }
      continue;
    }
    if (F.every(f => f.on)) continue;
    for (let i = 0; i < N; i++) if (F[i].on && !F[(i + N - 1) % N].on) {
      let n = 1; while (n < N && F[(i + n) % N].on) n++;
      let sum = 0; for (let k = 0; k < n; k++) sum += F[(i + k) % N].dx;
      const from = Math.round(sum / n + d * (n - 1) / 2);
      for (let k = 0; k < n; k++) F[(i + k) % N].dx = from - d * k;
    }
  }
  if (!C.robe && C.leg.near?.reach && C.leg.far?.reach) within(C, out, m, d);
  return { frames: out, d };
}

/** legs are only so long: feet that stand too far apart come nearer, and the hips stay between them (a script may say anything) */
function within(C, out, m, d) {
  const N = out.length, { near, far } = C.leg, R = Math.min(near.reach, far.reach), at = (s, f) => C.leg[s].ankle.x + f.feet[s].dx;
  if (!d) for (let i = 0; i < N; i++) {
    const f = out[i];
    if (f.free || !f.feet.near.on || !f.feet.far.on || Math.abs(at("far", f) - at("near", f)) <= 1.55 * R) continue;
    // the one that came down later gives way, as long as it stands there
    const since = s => { let k = i; while (k > 0 && out[k - 1].feet[s].on && out[k - 1].feet[s].dx === f.feet[s].dx) k--; return k; }, s = since("far") >= since("near") ? "far" : "near", o = s === "far" ? "near" : "far", was = f.feet[s].dx, to = Math.round(at(o, f) + Math.sign(at(s, f) - at(o, f)) * 1.5 * R - C.leg[s].ankle.x);
    for (let k = since(s); k < N && out[k].feet[s].on && out[k].feet[s].dx === was; k++) out[k].feet[s].dx = to;
  }
  for (const f of out) {
    const on = SIDES.filter(s => f.feet[s].on);
    if (f.free || !on.length) continue;
    const x = on.map(s => at(s, f) - C.mid), lo = Math.max(...x) - 0.82 * R, hi = Math.min(...x) + 0.82 * R, h = f.hips[0] * C.L;
    f.hips[0] = (lo > hi ? (lo + hi) / 2 : clamp(h, lo, hi)) / C.L;
  }
}

/** a foot hangs at a right angle to its shin, the toes a little down; one that stands far behind the hips is on its toes */
const hangs = shin => clamp(shin - 12, -80, 40);

/** the legs of one frame: hips { x, y } in pixels from where they are standing (y down) → { y: … lowered until the feet that stand are reached, legs } */
function solveLegs(C, f, torso, x, y) {
  const free = f.free, legs = {}, squeeze = s => (C.mid - C.leg[s].hip.x) * 0.5 * (1 - f.feet[s].rest);
  const at = s => hipUnder(C.rig, { x: 0, y: 0, rot: torso ? { torso } : {} }, { side: PART[s] }), list = SIDES.filter(s => C.leg[s] && C.leg[s].feet > 1), slack = Math.max(1, 0.045 * C.L), hips = Object.fromEntries(list.map(s => { const h = at(s); return [s, { x: h.x + x + squeeze(s), y: h.y }]; }));
  /** one leg, the hips `y` lower */
  const solve = (s, y, how = 0) => {
    const v = C.leg[s], F = f.feet[s], hip = { x: hips[s].x, y: hips[s].y + y }, given = F.pitch === null ? null : auto => { const [p, q, t] = F.pitch; return mix(p === null ? auto : p, q === null ? auto : q, t); };
    if (F.on && !free) {
      const behind = (hip.x - v.ankle.x - F.dx) / C.L, auto = -clamp((behind - 0.3) * 70, 0, 32) - how, p = Math.round(given ? given(auto) - (given(auto) < 0 ? how : 0) : auto);
      const most = v.feet === 3 ? -Math.asin(Math.min(1, 0.5 * C.L / Math.max(1, v.long))) / DEG : -30, pitch = Math.max(most, p), a = v.feet === 3 ? ankleFor(v, { dx: F.dx, pitch }) : { x: v.ankle.x + F.dx, y: v.ankle.y };
      return { ...bendLeg(v, hip, a, { least: 2, slack }), pitch, on: true };
    }
    let a = { x: v.ankle.x + F.dx - (free ? -x : 0), y: v.ankle.y - F.up + (free ? y : 0) }, near = Math.sqrt(v.thigh ** 2 + v.shin ** 2 + 2 * v.thigh * v.shin * Math.cos(145 * DEG)), is = Math.hypot(a.x - hip.x, a.y - hip.y);
    // (a foot can't come nearer to the hip than a bent knee lets it)
    if (is < near) a = is < 0.5 ? { x: hip.x, y: hip.y + near } : { x: hip.x + (a.x - hip.x) * near / is, y: hip.y + (a.y - hip.y) * near / is };
    let q = bendLeg(v, hip, a), pitch = Math.round(given ? given(hangs(q.shin)) : hangs(q.shin));
    if (v.feet === 3 && !free) { const deep = a.y - v.ankle.y + soleOf(v.foot, -pitch).low - v.flat.low; if (deep > 0) { a = { x: a.x, y: a.y - deep }; q = bendLeg(v, hip, a); if (!given) pitch = Math.max(pitch, Math.round(hangs(q.shin))); } }
    return { ...q, pitch, on: false };
  };
  // the feet that stand must be reached: first up on the toes a little, then the hips come down
  const lack = (y, how) => list.reduce((m, s) => (f.feet[s].on && !free ? Math.max(m, solve(s, y, how).short) : m), 0);
  let low = y, how = 0;
  if (lack(low, 0) > 0.4) { for (how = 0; how <= 24 && lack(low, how) > 0.4; how += 8); if (how > 24) { how = 16; const most = Math.round(y + 2 * C.L + Math.max(0, f.hips[1]) * C.L); while (low < most && lack(low, how) > 0.4) low++; } }
  // … and not sat upon: a knee only bends so far
  if (!free) for (const most = low - Math.round(0.5 * C.L); low > most && list.some(s => f.feet[s].on && Math.abs(solve(s, low, how).knee) > 152); ) low--;
  for (const s of list) legs[s] = solve(s, low, how);
  return { y: low, legs, how };
}

/** puts the solved legs into a pose */
function putLegs(C, pose, f, legs) {
  for (const s of ["far", "near"]) {
    const v = C.leg[s], F = f.feet[s], q = legs[s];
    if (!v) continue;
    if (v.feet === 3) pose = setLeg(C.rig, pose, v, q);
    else if (v.feet === 2) {
      const off = v.low - q.shin;   // turned from standing, + = back
      // (no ankle: the foot goes with the shin. As upright as the knee allows, else up on the toes)
      if (q.on) { let got = null; for (const t of [clamp(off, -18, 26), 36, 48, 60, 72]) { got = putFoot(C.rig, pose, v.side, { dx: F.dx, up: 0, shin: Math.round(t) }); if (bends(C.rig, forwardKinematics(C.rig, got))[`knee_${v.side}`] >= -12) break; } pose = got; }
      else { const t = num(pose.rot?.torso), a = normAngle(v.up - q.thigh - t); pose = { ...pose, rot: { ...pose.rot, [`leg_${v.side}_upper`]: a, [`leg_${v.side}_lower`]: normAngle(off - t - a) } }; }
    } else if (!f.free) pose = putFoot(C.rig, pose, v.side, { dx: Math.round(clamp(F.dx, num(pose.x) - 0.45 * C.L, num(pose.x) + 0.6 * C.L)), up: Math.round(Math.min(F.up, 0.3 * C.L)) });
  }
  return pose;
}

/** where a hand is: shoulder (world) + arm [a, b] */
const handAt = (A, S, [a, b], scale = 1) => { const u = (90 - a) * DEG, l = (90 - a - b + A.toward) * DEG; return { x: S.x + scale * (A.upperLong * Math.cos(u) + A.lowerLong * Math.cos(l)), y: S.y + scale * (A.upperLong * Math.sin(u) + A.lowerLong * Math.sin(l)) }; };
/** the arm that brings the hand to a point (the elbow bends its one way): [a, b] */
function reachTo(A, S, P) {
  const u = Math.max(0.5, A.upperLong), l = Math.max(0.5, A.lowerLong), is = Math.hypot(P.x - S.x, P.y - S.y), d = clamp(is, Math.abs(u - l) + 0.01, u + l - 0.01), way = 90 - Math.atan2(P.y - S.y, P.x - S.x) / DEG;
  if (!A.two) return [way, 0];
  const b = 180 - Math.acos(clamp((u * u + l * l - d * d) / (2 * u * l), -1, 1)) / DEG, off = Math.acos(clamp((u * u + d * d - l * l) / (2 * u * d), -1, 1)) / DEG;
  return [wrapDeg(way - off), clamp(b, 0, 150)];
}
/** from one direction to another the short way round … except that an arm goes past the front, not through the back */
const armMix = (p, q, t) => [mix(p[0], q[0], t), mix(p[1], q[1], t)];

/** where a hand rests on the body: the hip or the knee of its side */
function spot(C, B, fk, s, what) {
  const v = C.leg[s] || C.leg.near || C.leg.far, g = B.legs && B.legs[v && v.side === "front" ? "near" : "far"], T = fk.torso || { x: C.mid, y: C.by - C.L }, hip = g ? g.hip : v?.hip ? { x: v.hip.x + B.x, y: v.hip.y + B.y } : T;
  if (what === "hip") return { x: hip.x, y: hip.y - 0.12 * C.L };
  return g ? { x: hip.x + 0.92 * v.thigh * Math.sin(g.thigh * DEG), y: hip.y + 0.92 * v.thigh * Math.cos(g.thigh * DEG) } : v?.knee && v.hip ? { x: v.knee.x + B.x, y: v.knee.y } : { x: hip.x + 0.1 * C.L, y: hip.y + 0.35 * C.L };
}

/**
 * A hand doesn't cover the face (big heads, short arms), and a raised one is seen: a raised arm is held further forward, as far as it takes to bring the hand past the
 * head or, if it is too short for that, below the chin; a bent one brings the fist in front of the face or under the chin, whichever is nearer.
 */
function clear(C, B, fk, A, S, arm, placed) {
  if (placed || !fk.head || B.f.free) return arm;
  const c = Math.cos(B.head * DEG), n = Math.sin(B.head * DEG), pts = hullOf(C.byId.get("head")).map(([x, y]) => [fk.head.x + c * x - n * y, fk.head.y + n * x + c * y]), xs = pts.map(v => v[0]), ys = pts.map(v => v[1]), front = Math.max(...xs), top = Math.min(...ys), chin = Math.max(...ys), mid = (front + Math.min(...xs)) / 2, fist = 0.04 * C.H;
  if (arm[0] > 100 && arm[0] < 185 && arm[1] <= 60) {
    for (let a = arm[0]; a >= 72; a -= 2) { const H = handAt(A, S, [a, arm[1]]); if (H.x >= front - 0.02 * C.H || H.y <= top || H.y >= chin + 0.6 * fist) return [a, arm[1]]; }
    return [72, arm[1]];
  }
  const H = handAt(A, S, arm), over = arm[0] < 185 && H.x > mid && H.x < front + 0.3 * fist && H.y > top + 0.4 * (chin - top) && H.y < chin + 0.6 * fist;
  if (!over) return arm;
  const ways = [{ x: front + 0.4 * fist, y: H.y }, { x: H.x, y: chin + 0.7 * fist }, { x: front, y: chin }].map(P => { const q = reachTo(A, S, P), G = handAt(A, S, q); return { q, off: Math.hypot(G.x - P.x, G.y - P.y), way: Math.hypot(P.x - H.x, P.y - H.y) }; }).filter(v => v.off < 1.5).sort((p, q) => p.way - q.way);
  return ways.length ? ways[0].q : arm;
}

/** only: the numbers of the frames that are needed (the others are null) */
function humanFrames(rig, m, opts, only = null, down = null) {
  const tried = new Set();   // (down: how far the blade is turned down to be clear of the face, the same in every frame of a guard)
  const C = figure(rig, opts), strikes = m.needs === "weapon", other = Boolean(m.carry && C.armed && !strikes && holdFor(rig, C.weapon, opts).sort);
  // (carry: a shield, a bow or a gun is held as what it is, whatever the script says about the near arm and a blade. Only scripts that say so: the ones he has made stay as they are)
  if (other) C.hold = holdFor(rig, C.weapon, opts);
  // (going, both feet come down on one line: the far one is often drawn a little higher, standing)
  if (m.clean && m.kind === "move" && C.W) C.W = walkerOf(rig, true);
  const P = plan(C, m), free = !C.armed && C.held, blade = free && (free.blade || free.pole) ? free : null, inHand = s => C.things.find(h => h.side === PART[s]);
  // a sword drawn in the far hand is swung by the far arm
  const armOf = blade && (strikes || (blade.blade && m.keys.some(k => k.weapon !== undefined && k.weapon !== "auto"))) && blade.side === "back" ? { near: "far", far: "near" } : { near: "near", far: "far" }, says = !other && m.keys.some(k => k.weapon !== undefined && k.weapon !== "auto");
  // (a blade drawn in the hand is a weapon like one from the library: wherever the script says where the weapon points, it does)
  const uses = Boolean(blade && (strikes || (says && blade.blade)));
  const back = P.frames.every(f => [f.arms.near.a, f.arms.near.b].every(v => Array.isArray(v) && v[0] < -35)), dead = C.H < 80 ? 7 : 4, flat = v => (Math.abs(v) < dead - 1 ? 0 : Math.round(v)), tilt = v => (Math.abs(v) < (C.H < 100 ? 3 : 2) ? 0 : Math.round(v));
  // (a head bigger than the rest of him can't bend down as far: it would hide everything)
  const big = C.has("head") ? lowOf(C.byId.get("head"), 0) + lowOf(C.byId.get("head"), 180) : 0, bow = clamp(1 - 3 * (big / C.H - 0.5), 0.5, 1);
  const headOf = f => flat(f.head + (f.lean > 15 ? (f.lean - 15) * 0.4 : f.lean < -20 ? (f.lean + 20) * 0.5 : 0));
  const body = P.frames.map(f => {
    const lean = tilt((C.robe ? 0.75 : 1) * (f.lean > 0 ? bow : 1) * f.lean), x = Math.round(f.hips[0] * C.L * (C.robe ? 0.6 : 1)), y = -Math.round(f.hips[1] * C.L * (C.robe && f.hips[1] < 0 ? 0.4 : 1)), asDrawn = !x && !y && !lean && SIDES.every(s => f.feet[s].rest === 1 && !f.feet[s].up && f.feet[s].pitch === null);
    const q = asDrawn ? { y, legs: null } : solveLegs(C, f, lean, x, y);
    return { f, x, y: q.y, legs: q.legs, lean, head: headOf(f), how: q.how || 0 };
  });
  cloth(C, m, P, body);
  let frames = body.map((B, i) => {
    if (only && !only.includes(i)) return null;
    const { f } = B, turnAll = Math.round(f.turn), sh = {};
    for (const s of SIDES) if (C.arm[s]) { const A = C.arm[s], x = (s === "near" ? 1 : -0.45) * Math.sin(f.twist * DEG) * C.wide; sh[A.id] = { x: Math.round(clamp(x, A.can[0], Math.max(A.can[1], s === "near" ? 0.5 * C.wide : 0))) }; }
    const was = body[(i + body.length - 1) % body.length], lag = i || m.loop ? clamp(was.y - B.y, -1, 1) : 0;
    if (!f.free) { sh.head = { y: lag }; if (!C.robe && C.has("skirt")) sh.skirt = { y: lag }; }
    const bare = poseFromWorld(rig, { x: B.x, y: B.y, shift: shifts(sh), world: { torso: B.lean } }), fk = forwardKinematics(rig, bare), arms = {}, joint = s => fk[C.arm[s].id];
    // ── arms ──
    const want = {};
    for (const s of SIDES) {
      const A = C.arm[s], from = f.arms[armOf[s]];
      if (!A) continue;
      const rest = s === "near" && C.armed ? [90 - C.hold.fu, C.hold.fu - C.hold.fl] : A.rest, val = v => (v === "rest" ? rest : v), other = s === "near" ? "far" : "near", joins = from.a === "near" || from.b === "near";
      // a place the hand goes to: the arm is worked out
      const goal = k => (typeof k === "string" && k !== "rest" && !(k === "near" && !C.arm[other]));
      want[s] = { A, from, rest, other, joins, val, goal, asDrawn: from.a === "rest" && from.b === "rest" && !(s === "near" && C.armed) };
    }
    const least = A => Math.min(0, A.rest[1]);
    for (const s of SIDES.filter(s => want[s]).sort((p, q) => want[p].joins - want[q].joins)) {
      const w = want[s], { A, from, val } = w;
      let q;
      const at = k => (k === "near" ? handAt(C.arm[w.other], joint(w.other), arms[w.other]) : spot(C, B, fk, s, k)), v = k => (w.goal(k) ? reachTo(A, joint(s), at(k)) : val(typeof k === "string" ? "rest" : k)), p0 = v(from.a), p1 = from.b === from.a ? p0 : v(from.b);
      // (from one given way to a worked out one the short way round)
      q = armMix(p0, w.goal(from.a) !== w.goal(from.b) ? [p0[0] + wrapDeg(p1[0] - p0[0]), p1[1]] : p1, from.t);
      // something in the hand that this motion has nothing to do with: the hand keeps it more or less where it is
      const busy = other && s === "near" && !f.free && m.kind !== "death" ? (m.kind === "attack" ? 0.6 : 1) : s === "near" && C.armed && !says && !strikes && !back ? (m.kind === "death" || f.free ? 0 : m.kind === "attack" || m.kind === "other" ? 0.45 : 0.65) : inHand(s) && !uses && m.kind !== "death" && !f.free ? (m.kind === "attack" || m.kind === "other" ? (inHand(s).pole ? 0.25 : 0) : inHand(s).pole ? 0.8 : 0.5) : 0;
      if (busy) q = armMix(q, w.rest, busy);
      // (a staff that stands on the ground stays where it is, the hand on it)
      if (m.kind === "idle" && inHand(s)?.stands && !(s === "near" && C.armed)) { const home = inHand(s).home, g = reachTo(A, joint(s), home), H = handAt(A, joint(s), g); if (Math.hypot(H.x - home.x, H.y - home.y) < 2) q = g; }
      arms[s] = clear(C, B, fk, A, joint(s), [q[0], clamp(q[1], least(A), 150)], Boolean(w.goal(from.a) || w.goal(from.b)));
    }
    // ── the weapon ──
    const hand = armOf.near === "near" ? "near" : "far", along = s => 90 - arms[s][0] - arms[s][1] + f.arms[armOf[s]].hand;
    // (nothing said: along the forearm when it is what this is about, else as he carries it)
    let wp = null, lift = 0;
    if (arms.near || arms[hand]) {
      const q = f.weapon, asHeld = blade ? blade.dir : C.hold.wp, own = which => (f.arms.near[which] === "rest" || !(strikes || back || f.free || m.kind === "death") || !arms[hand] ? asHeld : along(hand)), u = q.a === "auto" ? own("a") : q.a, v = q.b === "auto" ? own("b") : q.b;
      wp = other && !f.free ? C.hold.wp : cleanWeaponDir(q.a === "auto" || q.b === "auto" ? u + wrapDeg(v - u) * q.t : mix(u, v, q.t), blade ? blade.dir : C.weapon.aim, uses && !strikes ? 40 : undefined);
      // a blade drawn in the hand, held up in front: not across his face. The hand goes forward until the blade is past it, or else the blade comes down
      if (uses && !strikes && blade.blade && m.kind !== "death" && !f.free && arms[hand] && C.has("head") && q.a !== "auto" && q.b !== "auto") {
        const A = C.arm[hand], was = arms[hand], to = [84, 4], hides = (arm, dir) => overHead(C, fk, B, handAt(A, joint(hand), arm), dir, blade.reach);
        let best = null;
        for (const dir of (down === null ? [0, 45, 90] : [down]).map(v => wp + v).filter(v => down !== null || Math.cos(v * DEG) > -0.2)) for (let t = 0; t <= 1; t += 0.125) { const arm = armMix(was, to, t), v = 4 * hides(arm, dir) + 0.8 * t + Math.abs(wrapDeg(dir - wp)) / 45; if (!best || v < best.v - 1e-9) best = { v, arm, dir }; }
        if (best) { tried.add(Math.round(best.dir - wp)); arms[hand] = best.arm; wp = normAngle(best.dir); }
      }
    }
    // (dying without falling over: sitting or kneeling, he lets the hand with it sink to the ground)
    const sinks = m.kind === "death" && C.armed && arms.near && !f.free && f.i > 0.7 * m.frames && B.y > 0.4 * C.L;
    if (sinks) {
      const S = joint("near"), A = C.arm.near, x = S.x + 0.25 * C.A, lies = C.hold.flat ?? 0, y = C.by - 0.5 - C.weapon.drop(lies), fist = byHand => { const q = reachTo(A, S, { x, y: byHand }), d = 90 - q[0] - q[1] - restDirection(rig, A.end), H = handAt(A, S, q), e = C.byId.get(A.end), [ex, ey] = turned(A.hand.x - pivotOf(e).x, A.hand.y - pivotOf(e).y, d); return { q, deep: H.y - ey + lowOf(e, d) - C.by }; };
      wp = lies; arms.near = fist(y - Math.max(0, fist(y).deep)).q;
    }
    if (C.armed && arms.near && rig.grip && !f.free) {
      let level = 0;
      const base = arms.near, up = (v, by) => (Math.cos((90 - v) * DEG) >= 0 ? v + by : v - by);
      for (let n = 0; n < 60; n++) {
        const H = handAt(C.arm.near, joint("near"), arms.near);
        if (H.y + C.weapon.drop(wp) <= C.by - 0.2) break;
        // a blow keeps the arm where it is: the weapon gives way first, a little
        if (says && level < 30 && Math.cos(wp * DEG) > 0.1) { wp -= 15; level += 15; continue; }
        if (lift < 60) lift += 5; else { const c = Math.cos(wp * DEG); if (Math.sin(wp * DEG) <= 0) break; wp = normAngle(c >= 0 ? wp - 45 : wp + 45); lift = 0; }
        const u = up(base[0], lift); arms.near = [u, clamp(up(base[0] + base[1], lift) - u, least(C.arm.near), 150)];
      }
    }
    const dir = {}, stays = { torso: B.lean, head: B.head, ...(C.robe ? { skirt: f.free ? 0 : 0 } : { skirt: 0 }) };
    for (const s of SIDES) if (arms[s]) {
      const A = C.arm[s];
      if (want[s].asDrawn && !lift && Math.abs(arms[s][0] - A.rest[0]) + Math.abs(arms[s][1] - A.rest[1]) < 0.01) { stays[A.id] = 0; if (A.two) stays[A.lower] = 0; continue; }
      dir[A.id] = 90 - arms[s][0]; if (A.two) dir[A.lower] = 90 - arms[s][0] - arms[s][1];
    }
    const tip = arms.near ? handAt(C.arm.near, joint("near"), arms.near) : null, behind = Boolean(tip && wp !== null && !f.free && Math.cos(wp * DEG) < 0.2 && Math.sin(wp * DEG) < 0.2 && tip.y < joint("near").y - 0.1 * C.A);
    if (C.has("cape")) stays.cape = B.cape;
    let pose = poseFromWorld(rig, { x: B.x, y: B.y, shift: shifts(sh), bend: B.hem ? { skirt: { x: B.hem } } : null, world: stays, dir, weapon: wp, weaponBehind: behind || Boolean(other && C.hold.behind && !f.free) });
    if (B.legs) pose = putLegs(C, pose, f, B.legs);
    // ── the whole body turned ──
    if (f.free) {
      if (C.robe) pose = shoesWith(rig, pose);
      pose = { ...pose, rot: { ...pose.rot, torso: normAngle(num(pose.rot?.torso) + turnAll) } };
      const down = f.lie ? settle(C, pose, f) : f.air ? onlyOver(C, pose, []) : groundPose(rig, pose);
      if (!C.armed) return down;
      // (an arm that gave way for the weapon may have been what he lay on)
      const armed = dropWeapon(C, down, f.lie);
      return armed === down ? down : f.air ? notUnder(rig, armed) : notUnder(rig, dropWeapon(C, groundPose(rig, armed), f.lie));
    }
    for (const h of C.things) if (h.arm && C.has(h.arm)) {
      const s = h.side === "front" ? "near" : "far", still = v => v.a === "rest" && v.b === "rest", hit = uses && h.id === blade.id && s === hand && !still(f.arms.near), other = uses && h.id !== blade.id && h.blade && !still(f.arms[armOf[s]]);
      // (the blade in the other hand goes along its forearm, turned up a little: it guards)
      const along2 = other && arms[s] ? cleanWeaponDir(mix(h.dir, 90 - arms[s][0] - arms[s][1], 1) - 20, h.dir) : 0;
      pose = carryHeld(rig, pose, h, null, 1, hit ? Math.round(wrapDeg(wp - h.dir)) : other ? Math.round(wrapDeg(along2 - h.dir)) : 0);
    }
    if (B.y > 0.12 * C.L) for (const id of C.robe ? ["cape"] : ["cape", "skirt"]) if (C.has(id)) pose = heap(C, pose, id);
    if (reaches(C, pose, C.robe ? ["cape"] : ["cape", "skirt"])) pose = offGround(rig, pose, C.robe ? ["cape"] : ["cape", "skirt"]);
    if (C.robe) pose = robeUp(rig, pose);
    // (a foot that stands was put there to the pixel)
    const stand = SIDES.filter(s => C.leg[s] && f.feet[s].on);
    pose = armsUp(C, pose, f.air || stand.length);
    const sure = stand.filter(s => C.leg[s].feet === 3).map(s => `foot_${PART[s]}`), put = q => (f.air || stand.length ? onlyOver(C, q, sure) : groundPose(rig, q)), done = put(pose), held = C.armed ? dropWeapon(C, done, false) : done;
    return held === done ? done : onlyOver(C, held, sure);
  });
  if (tried.size > 1 && down === null && (m.kind === "idle" || m.kind === "other") && !only) return humanFrames(rig, m, opts, only, Math.max(...tried));
  return { down: tried.size === 1 ? [...tried][0] : null, frames, d: P.d, L: C.L, plan: body.map(({ f, legs }) => ({ air: f.air, lie: f.lie, turn: f.turn, on: Object.fromEntries(SIDES.map(s => [s, Boolean(f.feet[s].on && !f.free)])), dx: Object.fromEntries(SIDES.map(s => [s, f.feet[s].dx])) })) };
}

/** how much of a blade (from the fist `at`, pointing to `dir`, `reach` long) lies over the head: 0 … 1 */
function overHead(C, fk, B, at, dir, reach) {
  const p = C.byId.get("head"), pv = pivotOf(p), h = fk.head, n = 12; let hit = 0;
  for (let i = 1; i <= n; i++) { const [x, y] = turned(at.x + reach * i / n * Math.cos(dir * DEG) - h.x, at.y + reach * i / n * Math.sin(dir * DEG) - h.y, -h.angle), a = Math.floor(x + pv.x), b = Math.floor(y + pv.y); if (a >= 0 && b >= 0 && a < p.w && b < p.h && p.rgba[(b * p.w + a) * 4 + 3] >= 128) hit++; }
  return hit / n;
}

/** do these parts come near the ground? (from their outlines, without drawing them: drawing is what takes the time; a bent leg is drawn a little thicker at the knee) */
function reaches(C, pose, ids, fk = forwardKinematics(C.rig, pose)) { return ids.some(id => fk[id] && fk[id].y + lowOf(C.byId.get(id), fk[id].angle) * (pose.size?.[id] ? 1 + num(pose.size[id].h) / C.byId.get(id).h : 1) > C.by - 1 - (/^leg_/.test(id) ? 0.03 * C.H : 0)); }
/** a hand that would reach into the ground doesn't hold the body up: the arm is lifted. stands: the body is where it is, else its lowest part will be on the ground */
function armsUp(C, pose, stands) {
  const low = (ids, fk) => Math.max(...ids.filter(id => fk[id]).map(id => fk[id].y + lowOf(C.byId.get(id), fk[id].angle) * (pose.size?.[id] ? 1 + num(pose.size[id].h) / C.byId.get(id).h : 1))), fk0 = forwardKinematics(C.rig, pose), line = stands ? C.by + 1 : low(C.rig.parts.map(p => p.id).filter(id => !/^arm_|^held/.test(id)), fk0);
  for (const s of SIDES) {
    const A = C.arm[s];
    if (!A || (s === "near" && C.armed) || C.things.some(h => h.side === PART[s])) continue;
    const ids = A.two ? [A.id, A.lower] : [A.id], way = Math.sin(fk0[A.id].angle * DEG) > 0.15 ? 5 : -5;   // (it goes on the way it points: turned back it goes further back)
    for (let n = 0; n < 16 && low(ids, forwardKinematics(C.rig, pose)) > line + 0.5; n++) pose = { ...pose, rot: { ...pose.rot, [A.id]: normAngle(num(pose.rot?.[A.id]) + way) } };
  }
  return pose;
}
/** crouching, kneeling, sitting: what of cape and skirt would lie on the ground is gathered up (turned aside it would stand out like a sail) */
function heap(C, pose, id) {
  const p = C.byId.get(id), fk = forwardKinematics(C.rig, pose)[id], a = wrapDeg(fk.angle), over = fk.y + lowOf(p, a) - C.by;
  if (over <= 0 || Math.abs(a) > 70) return pose;
  const by = Math.min(Math.round(0.65 * p.h), Math.ceil((over + 1) / Math.cos(a * DEG)));
  return { ...pose, size: { ...pose.size, [id]: { h: -by } } };
}
/** nothing goes into the ground; drawn only when something other than `sure` comes near it */
function onlyOver(C, pose, sure) { return reaches(C, pose, C.rig.parts.map(p => p.id).filter(id => !sure.includes(id))) ? notUnder(C.rig, pose) : pose; }
/**
 * The weapon of a body that is turned: lying it lies flat on the ground too, falling it doesn't go into it. It is held in the hand, so when it is thicker than
 * the hand is high the forearm gives way a little (as far as an elbow can).
 */
function dropWeapon(C, pose, lie) {
  const { rig } = C, g = rig.grip, A = C.arm.near;
  if (!C.armed || !g || !C.has(g.part)) return pose;
  const pv = pivotOf(C.byId.get(g.part)), own = Math.atan2(num(g.y) - pv.y, num(g.x) - pv.x) / DEG, ground = C.by - 0.2, at = q => { const fk = forwardKinematics(rig, q), H = partToWorld(rig, fk, g.part, num(g.x), num(g.y)); return { y: H.y, straight: own + fk[g.part].angle }; };
  const now = wrapDeg(at(pose).straight + num(pose.rot?.weapon)), base = C.hold.flat ?? 0, level = Math.abs(wrapDeg(now - base)) <= 90 ? base : normAngle(base + 180), set = (q, dir) => ({ ...q, rot: { ...q.rot, weapon: normAngle(dir - at(q).straight) } }), fits = (q, dir) => at(q).y + C.weapon.drop(dir) <= ground;
  if (!lie && fits(pose, now)) return pose;
  const ways = lie ? [level, normAngle(level + 180)] : [now, ...[45, 90, 135, 180].flatMap(v => [now - v, now + v]), level].map(v => cleanWeaponDir(v, C.weapon.aim)), dir = ways.find(v => fits(pose, v));
  if (dir !== undefined) return set(pose, dir);
  // the forearm up, as little as it takes; then the whole arm
  let best = null;
  if (A) for (const id of A.two ? [A.lower, A.id] : [A.id]) {
    for (let t = 2; t <= 90 && !best; t += 2) for (const v of [t, -t]) {
      const q = { ...pose, rot: { ...pose.rot, [id]: normAngle(num(pose.rot?.[id]) + v) } };
      if (!best && fits(q, level) && (id === A.id || elbowOf(C, q, A) >= Math.min(0, A.rest[1]) && elbowOf(C, q, A) <= 150)) best = q;
    }
    if (best) break;
  }
  return set(best || pose, level);
}
const elbowOf = (C, pose, A) => { const fk = forwardKinematics(C.rig, pose); return wrapDeg(A.rest[1] + fk[A.id].angle - fk[A.lower].angle); };

/** cape, hair and hem come after the body: what the shoulders do, smoothed, a little late (a loop is gone round until it closes) */
function cloth(C, m, P, body) {
  const N = body.length, per = m.fps / C.L, reach = (C.rest.torso?.y ?? 0) - (C.rest.cape?.y ?? C.rest.head?.y ?? 0), top = B => ({ x: B.x + reach * Math.sin((B.lean + B.f.turn) * DEG), y: B.y + reach * (1 - Math.cos((B.lean + B.f.turn) * DEG)) });
  let a = 0, h = 0;
  for (let round = 0; round < (m.loop ? 3 : 1); round++) body.forEach((B, i) => {
    const w = m.loop ? body[(i + N - 1) % N] : body[Math.max(0, i - 1)], p = top(B), q = top(w), vx = (p.x - q.x + P.d) * per, vy = (p.y - q.y) * per, pull = Math.sign(vx) * Math.min(72, 9 * (Math.abs(vx) / 2.35) ** 1.75) + clamp(3 * vy, -8, 16);
    a = mix(a, pull, P.d ? 0.4 : 0.55); h = mix(h, B.x - w.x, 0.6);
    const wave = P.d ? 5 * Math.sin(4 * Math.PI * (i - 1) / N) * Math.min(1.6, P.d * per / 2.35) : 0, want = clamp(a + wave, -8, 80), over = B.lean > 12 ? Math.max(want, 0.75 * B.lean) : want;
    B.cape = B.f.free ? 0 : Math.round(over / (C.H < 90 ? 5 : 3)) * (C.H < 90 ? 5 : 3);
    const knees = C.robe || !B.legs ? 0 : SIDES.reduce((s, k) => (B.legs[k] ? s + Math.sin(B.legs[k].thigh * DEG) * C.leg[k].thigh : s), 0) / 2;
    // (a robe hides the legs: a leg that goes up in front pushes the hem out)
    const kick = C.robe ? Math.max(0, ...SIDES.map(k => (B.f.feet[k].on ? 0 : (B.f.feet[k].x - B.f.hips[0]) * Math.min(1, B.f.feet[k].up / (0.25 * C.L))))) : 0;
    B.hem = B.f.free ? 0 : C.robe ? Math.round(clamp(-0.5 * h - 0.3 * P.d + 0.5 * kick * C.L, -0.2 * C.L, 0.6 * C.L)) : Math.round(clamp(0.45 * knees - 0.4 * h, -0.25 * C.L, 0.45 * C.L));
    if (!C.has("skirt")) B.hem = 0;
  });
}

/**
 * Lying: hips and head rest on the ground (a head thicker than the body lifts the shoulders: the body is tilted as little as that takes), then each
 * arm and leg is turned at its joint until it lies on the ground too.
 */
function settle(C, pose, f) {
  const { rig, byId, by } = C, s = f.turn >= 0 ? 1 : -1, ground = by + 1, base = num(pose.rot.torso), fk0 = forwardKinematics(rig, pose), keep = ["head", "arm_front_upper", "arm_back_upper", "leg_front_upper", "leg_back_upper", "skirt", "cape"].filter(id => C.has(id) && byId.get(id).parent === "torso");
  const lowest = (q, ids, fk = forwardKinematics(rig, q)) => Math.max(...ids.filter(id => fk[id]).map(id => fk[id].y + lowOf(byId.get(id), fk[id].angle)));
  const give = 0.045 * C.H;
  let best = null;
  if (C.has("torso") && C.has("head")) for (let t = 0; t <= 26; t += 2) for (const nod of [0, 10, 20, 30]) {
    const rot = { ...pose.rot, torso: normAngle(base - s * t) };
    for (const id of keep) rot[id] = normAngle(fk0[id].angle - (base - s * t) - (id === "head" ? s * nod : 0));
    const q = { ...pose, rot }, fk = forwardKinematics(rig, q), d = lowest(q, ["head"], fk) - lowest(q, ["torso"], fk), v = 3 * Math.max(0, d - give) / C.px(1) + 0.5 * Math.max(0, -d) / C.px(1) + t / 3 + nod / 9;
    if (!best || v < best.v - 1e-9) best = { v, q, d };
  }
  if (best) {
    pose = best.q;
    // what is left over the head gives way at the neck, a few pixels
    const up = Math.round(clamp(best.d, 0, give));
    if (up) { const [x, y] = turned(0, -up, -num(pose.rot.torso)); pose = { ...pose, shift: { ...pose.shift, head: { x: Math.round(x), y: Math.round(y) } } }; }
  }
  pose = { ...pose, y: num(pose.y) + Math.round(ground - lowest(pose, ["torso", "head"])) };
  /** lifted: it is still up in the air, it may just not go into the ground */
  const limb = (ids, above, lifted = false) => {
    if (!C.has(ids[0])) return;
    ids = ids.filter(id => C.has(id));
    let hit = null;
    // (the far end of it is what has to lie down: at its joint it is on the ground anyway)
    for (let t = -60; t <= 60; t += 2) { const q = { ...pose, rot: { ...pose.rot, [ids[0]]: normAngle(num(pose.rot[ids[0]]) + t) } }, low = lowest(q, ids), gap = ground - above - low, end = ground - above - lowest(q, ids.slice(-Math.max(1, ids.length - 1))), v = (8 * Math.max(0, -gap) + (lifted ? 0 : Math.max(0, gap, end))) / C.px(1) + Math.abs(t) / 8; if (!hit || v < hit.v - 1e-9) hit = { v, q }; }
    pose = hit.q;
  };
  if (!C.robe) { for (const [k, above] of [["front", 0], ["back", C.px(1)]]) { const foot = `foot_${k}`; if (C.has(foot) && s > 0) pose = { ...pose, rot: { ...pose.rot, [foot]: normAngle(65) } }; limb([`leg_${k}_upper`, `leg_${k}_lower`, foot], above, f.feet[k === "front" ? "near" : "far"].up > 0.06 * C.L); } }
  for (const [k, above] of [["front", 0], ["back", C.px(1)]]) limb([`arm_${k}_upper`, `arm_${k}_lower`], above);
  if (C.robe) pose = lieRobe(rig, pose, 1);
  return groundPose(rig, C.has("cape") ? flatCape(C, pose) : pose);
}

/** the cape of a lying figure falls onto him (or lies under him): turned and folded so that as little as possible stands up over the body */
function flatCape(C, pose) {
  const fk = forwardKinematics(C.rig, pose), T = fk.torso, key = `${Math.round(T.angle)}`, p = C.byId.get("cape"), body = C.byId.get("torso"), ground = C.by + 1;
  C.flat ||= new Map();
  if (!C.flat.has(key)) {
    const two = { ...C.rig, parts: [body, p] }, top = T.y - lowOf(body, T.angle + 180), long = Math.max(p.w, p.h);
    let best = null;
    for (const k of [0, 0.3, 0.5, 0.7]) for (let t = -60; t <= 60; t += 10) {
      const cloth = Math.round(k * p.w), more = { rot: { torso: pose.rot.torso, cape: normAngle(t) }, ...(cloth ? { bend: { cape: { x: cloth, fold: cloth } } } : {}) }, m = posePlacements(two, { x: pose.x, y: pose.y, ...more }).map.get("cape");
      if (!m || !m.spr.w) continue;
      const v = 3 * Math.max(0, top - m.y) + 4 * Math.max(0, m.y + m.spr.h - ground) + 0.04 * long * (k * 3 + Math.abs(t) / 30);
      if (!best || v < best.v - 1e-9) best = { v, more };
    }
    C.flat.set(key, best && best.more);
  }
  const q = C.flat.get(key);
  return q ? { ...pose, rot: { ...pose.rot, cape: q.rot.cape }, ...(q.bend ? { bend: { ...pose.bend, ...q.bend } } : {}) } : pose;
}

/** dying with something drawn in the hand: two frames he still has it, then it falls, topples forward and lies flat on the ground */
function letGo(rig, bare, frames) {
  const held = heldAll(rig).at(-1), { byId, has } = chain(rig), p = byId.get(held.id), pv = pivotOf(p), by = restInfo(rig).by, lower = by - restInfo(bare).by, px = pxOf(rig), GO = 2, pole = held.pole && Math.abs(Math.sin(held.dir * DEG)) > 0.64, spr = a => turnThing(p.rgba, p.w, p.h, a, pv);
  // lying: both ends touch the ground
  const flat = (pole ? (held.dir < 0 ? 0 : 180) : Math.abs(wrapDeg(held.dir)) <= 135 ? 0 : 180) - held.dir, wide = a => { const s = spr(a); let l = Infinity, r = -Infinity; for (let x = 0; x < s.w; x++) if (s.rgba[((s.h - 1) * s.w + x) * 4 + 3] >= 128 || (s.h > 1 && s.rgba[((s.h - 2) * s.w + x) * 4 + 3] >= 128)) { l = Math.min(l, x); r = Math.max(r, x); } return r - l; };
  let lie = flat, best = wide(flat), from = null, v = 0;
  for (let t = 1; t <= 18; t++) for (const a of [flat + t, flat - t]) { const w = wide(a); if (w > best + 1) { best = w; lie = a; } }
  const path = [0.1, 0.36, 0.74, 1];
  return frames.map((q, i) => {
    if (lower > 0) q = { ...q, y: num(q.y) + lower };
    if (held.arm && !has(held.arm)) return q;
    if (i < GO) {
      q = carryHeld(rig, q, held, null, 1, held.stands ? 0 : -8 * (i + 1));
      const m = posePlacements(rig, q).map.get(held.id), [cx, cy] = turned(held.mid.x, held.mid.y, m.angle);
      from = { a: m.angle, x: m.P.x + cx, y: m.P.y + cy };
      return q;
    }
    v += i - GO + 1;
    const k = path[Math.min(path.length - 1, i - GO)], a = Math.round(from.a + wrapDeg(lie - from.a) * k), s = spr(a), [cx, cy] = turned(held.mid.x, held.mid.y, a), on = by + pv.y - Math.floor(pv.y) - (s.oy + s.h - 1), x = Math.round(from.x + px(8) * k - cx - 0.5) + 0.5;
    return putPart(rig, q, held.id, { x: x + pv.x - Math.floor(pv.x) - 0.5, y: held.stands ? on : Math.min(on, Math.round(from.y + px(2.2) * v - cy)), angle: a });
  });
}

// ─── other bodies ──────────────────────────────────────────────────────────────

function bodyFrames(rig, m) {
  const { has } = chain(rig), root = chain(rig).main, H = num(rig.height) || restInfo(rig).height || 54, keys = fullKeys(m), plan = [];
  const frames = Array.from({ length: m.frames }, (_, i) => {
    const { a, b, t, raw } = between(m, keys, i + 1), ids = new Set([...Object.keys(a.parts), ...Object.keys(b.parts)]), big = new Set([...Object.keys(a.size), ...Object.keys(b.size)]), rot = {}, size = {}, whole = Math.round(!raw ? a.out : mix(a.out, b.turn, t));
    for (const id of ids) if (has(id)) { const v = normAngle(mix(a.parts[id] || 0, b.parts[id] || 0, t)); if (v) rot[id] = v; }
    for (const id of big) if (has(id)) { const p = chain(rig).byId.get(id), w = Math.round(p.w * mix(a.size[id]?.[0] || 0, b.size[id]?.[0] || 0, t)), h = Math.round(p.h * mix(a.size[id]?.[1] || 0, b.size[id]?.[1] || 0, t)); if (w || h) size[id] = { w, h }; }
    if (whole && root) rot[root.id] = normAngle(num(rot[root.id]) + whole);
    const air = !raw ? a.air : a.air || b.air, pose = { x: Math.round(0.4 * H * mix(a.hips[0], b.hips[0], t)), y: -Math.round(0.4 * H * mix(a.hips[1], b.hips[1], t)), rot, ...(Object.keys(size).length ? { size } : {}) };
    plan.push({ air, lie: a.lie, turn: whole, on: { near: false, far: false }, dx: { near: 0, far: 0 } });
    return air ? notUnder(rig, pose) : groundPose(rig, pose);
  });
  return { frames, d: 0, plan };
}

/** … with the feet each frame shows: as drawn where he stands, forward where he goes (rig.js autoLook) */
function facedFrames(rig, m, opts) {
  let out = null;
  const frames = withFeet(rig, { act: m.kind, loop: m.loop }, (r, only) => { const q = humanFrames(r, m, opts, only, only && (m.kind === "idle" || m.kind === "other") ? out?.down ?? null : null); out ||= q; return q.frames; });
  const { down, ...rest } = out;
  return { ...rest, frames };
}

/**
 * A script as it was before version 7 (opts.v: the version an action of his was saved with): the keys it had then, without carry (shields, bows and guns held as what they are)
 * and clean (feet on one line, outline closed). An action saved before moves exactly as it did; picked again it is the new one.
 */
const before = new WeakMap();
function asBefore(m) {
  if (!m.before && !m.carry && !m.clean) return m;
  if (!before.has(m)) { const { before: keys, carry: _c, clean: _k, ...rest } = m, old = { ...rest, keys: keys || m.keys }; cleaned.add(old); before.set(m, old); }
  return before.get(m);
}
export function motionFrames(rig, motion, opts = {}) { return withMantle(rig, r => framesOf(r, motion, opts)); }
function framesOf(rig, motion, opts) {
  const now = motion && cleaned.has(motion) ? motion : cleanMotion(motion, rig?.body || "human").motion, m = now && opts?.v && opts.v < 7 ? asBefore(now) : now;
  if (!m) return { id: "motion", fps: 8, loop: false, frames: [{ x: 0, y: 0, rot: {} }], hit: [], info: { d: 0, plan: [] } };
  let out;
  if (rig.body) out = bodyFrames(rig, m);
  else if (m.kind === "death" && heldOf(rig)) {
    // (two things in the hands are let go one after the other)
    const rigs = [rig]; while (heldAll(rigs[0]).length) { const last = heldAll(rigs[0]).at(-1).id; rigs.unshift({ ...rigs[0], parts: rigs[0].parts.filter(p => p.id !== last) }); }
    out = facedFrames(rigs[0], m, opts || {});
    for (let i = 1; i < rigs.length; i++) out.frames = letGo(rigs[i], rigs[i - 1], out.frames);
  }
  else out = facedFrames(rig, m, opts || {});
  return { id: m.id, fps: m.fps, loop: m.loop, frames: m.clean ? out.frames.map(p => ({ ...p, clean: true })) : out.frames, hit: [...m.hit], info: { d: out.d, L: out.L || 1, plan: out.plan, kind: m.kind } };
}

// ─── is it good ────────────────────────────────────────────────────────────────

/** the angles of knees and elbows (degrees, + = the way they bend), null where there is none */
function bends(rig, fk, rest) {
  const { byId, has } = chain(rig), out = {};
  for (const s of ["front", "back"]) {
    const u = `leg_${s}_upper`, l = `leg_${s}_lower`, f = `foot_${s}`;
    if (has(u) && has(l) && byId.get(l).parent === u) { const tip = q => { if (q[f] && byId.get(f).parent === l) return q[f]; const a = ankleOf(byId.get(l)), [x, y] = turned(a.x, a.y, q[l].angle); return { x: q[l].x + x, y: q[l].y + y }; }; out[`knee_${s}`] = wrapDeg(downFrom(fk[u], fk[l]) - downFrom(fk[l], tip(fk))); }
    const a = `arm_${s}_upper`, b = `arm_${s}_lower`;
    if (has(a) && has(b) && byId.get(b).parent === a) out[`elbow_${s}`] = wrapDeg(restDirection(rig, a) + fk[a].angle - restDirection(rig, b) - fk[b].angle);
  }
  return out;
}

const NAMES = { knee_front: "近侧膝盖", knee_back: "远侧膝盖", elbow_front: "近侧胳膊肘", elbow_back: "远侧胳膊肘" };
/**
 * What is wrong with the frames, for the tests and for an AI that has to put it right: joints bent the wrong way, a standing foot that slides, something below the
 * ground or hanging over it, a loop that doesn't close, a head off its neck. Looks at the pixels as they are drawn. result: of motionFrames (an array of poses: without feet and air).
 */
export function checkMotion(rig, result, { script = false } = {}) {
  const list = Array.isArray(result) ? result : result?.frames, info = (!Array.isArray(result) && result?.info) || null, out = [], say = t => { if (out.length < 12 && !out.includes(t)) out.push(t); };
  if (!Array.isArray(list) || !list.length) return ["没有帧"];
  const rest = restInfo(rig), by = rest.by, H = num(rig.height) || rest.height || 54, { byId, has } = chain(rig), three = Boolean(!rig.body && walkerOf(rig)), drawn = list.map(p => posePlacements(rig, p)), joints = list.map(p => forwardKinematics(rig, p));
  // (the far foot may be drawn a little higher, further away: it stands on its own line)
  const W = three ? walkerOf(rig) : null, lineOf = v => by - Math.floor(v.ankle.y) - v.flat.low, far = q => (!W ? 0 : Math.max(0, ...[["near", "front"], ["far", "back"]].filter(([s]) => q.on[s]).map(([, k]) => lineOf(W[k]))));
  const drawnBends = rig.body ? {} : bends(rig, forwardKinematics(rig, {}));
  list.forEach((p, i) => {
    const n = i + 1, plan = info?.plan?.[i];
    if (![num(p.x), num(p.y), ...Object.values(p.rot || {}).map(Number)].every(Number.isFinite) || Math.abs(num(p.x)) > 20 * H || Math.abs(num(p.y)) > 20 * H) { say(`第 ${n} 帧的数字不对`); return; }
    if (!rig.body) for (const [id, v] of Object.entries(bends(rig, joints[i]))) {
      const least = Math.min(0, drawnBends[id]) - (/knee/.test(id) && !three ? 30 : 3);   // (a leg whose foot is part of the shin stands on its heel: the shin turns, the hip gives way)
      if (v < least) say(`第 ${n} 帧：${NAMES[id]}往反方向弯了 ${Math.round(-v)}°`);
    }
    let low = -Infinity; for (const m of drawn[i].list) low = Math.max(low, m.y + m.spr.h - 1);
    if (low > by) say(`第 ${n} 帧：有东西在地面以下 ${low - by} 像素`);
    else if (info && !plan?.air && low < by - Math.max(1, 0.015 * H) - (plan ? far(plan) : 0)) say(`第 ${n} 帧：悬在空中 ${by - low} 像素（要离地就写 air）`);
    const s = p.shift?.head, off = s ? Math.hypot(num(s.x), num(s.y)) : 0;
    if (has("head") && off > 0.05 * H + 1) say(`第 ${n} 帧：头和身体分开了 ${Math.round(off)} 像素`);
  });
  if (info?.plan && three) for (const [s, k] of [["near", "front"], ["far", "back"]]) {
    // where it stands: the toe, when the heel is or comes up, else the heel
    // (ankle: where it would be if this foot were put down flat: what stays when the picture of the foot changes)
    const at = i => { const m = drawn[i].map.get(`foot_${k}`), q = soleOf(m.part, m.angle), flat = soleOf(m.part, 0), pitch = -wrapDeg(m.angle), x = Math.floor(m.P.x); return { heel: x + q.heel, toe: x + q.toe, pitch, ankle: x - (pitch > 0 ? flat.heel - q.heel : pitch < 0 ? flat.toe - q.toe : 0), pic: m.part.rgba }; };
    for (let i = 0; i < list.length; i++) {
      const j = (i + 1) % list.length, a = info.plan[i], b = info.plan[j];
      if ((!j && !result.loop) || !a.on[s] || !b.on[s]) continue;
      const p = at(i), q = at(j), e = p.pic !== q.pic ? "ankle" : p.pitch > 0 || q.pitch > 0 ? "heel" : "toe", went = (p.pitch > 0) !== (q.pitch > 0) && p.pitch * q.pitch < 0 ? 0 : q[e] - p[e] + info.d, stepped = !info.d && Math.abs(b.dx[s] - a.dx[s]) > Math.max(1, SHORT * info.L);
      if (Math.abs(went) > Math.max(1, 0.012 * H) && !stepped) say(`第 ${i + 1} 到 ${j + 1} 帧：踩住的${s === "near" ? "近" : "远"}侧脚滑了 ${Math.abs(went)} 像素`);
    }
  }
  if (!Array.isArray(result) && result?.loop && list.length > 2) {
    const far = (a, b) => Math.max(...Object.keys(a).map(id => Math.hypot(a[id].x - b[id].x, a[id].y - b[id].y))), steps = joints.slice(1).map((q, i) => far(joints[i], q)), close = far(joints.at(-1), joints[0]);
    if (close > 1.8 * Math.max(...steps) + 0.04 * H) say(`循环接不上：最后一帧到第 1 帧跳了 ${Math.round(close)} 像素`);
  }
  // (joints, feet and ground are the engine's: whoever wrote the script can't put them right)
  return script ? out.filter(t => /^循环|air/.test(t)) : out;
}
