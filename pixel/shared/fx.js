/**
 * Effects (made in the VFX workbench) fired from keyframes of the skeleton animations. Contract: docs/动画特效-接口约定.md.
 * Pure functions, browser + Node. The editor, the baked cells and every export use these, so they all show the same thing.
 *
 *   cleanFx(list, { count, parts, hands })     what comes from a file or the network → { list, lost: [{ id, part }] }
 *   moveFx(list, change, count)                the frames of the action change, the keyframes go along
 *   fxPlaces(rig), mouthOf(rig)                where an effect can come from; the best place on a body without hands
 *   bakeFx(rig, anim, list, clips, opts)       → entries: when it starts and where, frame by frame. Everything below only needs the entry
 *   mirrorFx(entry)                            the same for the mirrored (left) side
 *   fxCells(entry, clip, t, action)            what is to be seen at time t → [{ i, dx, dy, angle, flip, scale, mark }]
 *   fxLength(entries, clips, action)           seconds until the last effect is over
 *   fxSprite / drawFx / fxMatrix / fxBox       drawing one of those cells
 *   fxFrame(cell, clip)                        the four corners of a cell, turned with it, for the handles
 *   fxSpan(f, clip, action)                    from which frame to which it is there; pullFx(…) one of those ends is dragged: what changes
 *   fxDrag(entry, frame, ddx, ddy)             he drags it on some frame: what to add to dx, dy of the keyframe
 *
 * A clip is one effect as a strip of cells (GET /api/fx/clip): { v, name, fps, count, loop, w, h, marks, hitFrame, travel }.
 *
 * Points are like hands (hands.js): dx from the middle of the anchor column, dy from the feet line, y down, angle clockwise. They always lie in the
 * middle of a pixel (dx whole, dy = whole − 0.5), and a clip's mark is a whole pixel of the cell. That pixel goes onto that pixel, so there is nothing
 * to round when a picture is mirrored, whatever its size.
 * Faster, slower, cut, several times: fx-play.js. Everything here takes the clip as it was made and asks fxPlay() itself.
 * The two frame rates have nothing to do with each other: everything goes by time.
 */
import { posePlacements, renderPose, restInfo, handFor } from "./rig.js";
import { kindOf } from "./bodies.js";
import { bodyCenterX } from "./character.js";
import { normAngle } from "./hands.js";
import { cleanPlay, fxPlay, speedIn, MIN_SPEED, MAX_SPEED } from "./fx-play.js";
export * from "./fx-play.js";

export const MAX_FX = 32, MIN_SCALE = 0.25, MAX_SCALE = 8;
/** nothing starts or changes because of a rounding error in the time (parts of a frame) */
const EPS = 1e-3;
const PART = /^[a-z0-9_]{1,40}$/;

const int = (v, lo, hi, d) => { const n = v === null || v === "" ? NaN : Math.round(Number(v)); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
/** how big: any number with two digits, 0.25 … 8 */
const sizeOf = v => { const n = v === null || v === "" ? NaN : Number(v); return Number.isFinite(n) ? Math.max(MIN_SCALE, Math.min(MAX_SCALE, Math.round(n * 100) / 100)) : 1; };
const near = v => Math.round(v * 1e5) / 1e5 || 0;
const frameAt = (t, fps) => Math.floor(t * fps + EPS);

function cosSin(deg) {
  const a = ((deg % 360) + 360) % 360;
  return a === 0 ? [1, 0] : a === 90 ? [0, 1] : a === 180 ? [-1, 0] : a === 270 ? [0, -1] : [Math.cos(a * Math.PI / 180), Math.sin(a * Math.PI / 180)];
}
const turned = (x, y, deg) => { const [c, s] = cosSin(deg); return [c * x - s * y, s * x + c * y]; };

// ─── the keyframes ─────────────────────────────────────────────────────────────

/** "tpl:<template>" or "file:<path in the VFX workbench's projects>" */
export function isEffectKey(key) {
  const m = /^(tpl|file):(.+)$/s.exec(typeof key === "string" && key.length < 400 ? key : "");
  if (!m) return false;
  return m[1] === "tpl" ? /^[A-Za-z0-9_-]+$/.test(m[2]) : m[2].endsWith(".vfx.json") && m[2].split("/").every(p => p && !p.startsWith(".") && !/[\\:*?"<>|\u0000-\u001f]/.test(p));
}

/**
 * Of these parts the one an effect comes out of when there is no hand. The middle of a dragon's head is between its horns, its mouth is at the jaw; a dragon is what has a jaw and wings (or a neck of two pieces).
 * (The thin jaw of a snake hangs behind its nose: there the head is better.)
 */
const mouthIn = ids => { const own = ids.includes("jaw") && ids.some(x => /^(wing_|neck_top$)/.test(x)), p = ["mouth", ...(own ? ["jaw"] : []), "head"].find(x => ids.includes(x)); return p ? `part:${p}` : "body"; };

/**
 * count: frames of the action (not known = not given), parts: ids of the parts there are, hands: does this body have hands.
 * A part that is gone (also "hand" on a body without hands): the effect goes onto the body / the mouth, and is in `lost`.
 */
export function cleanFx(src, { count = 0, parts = null, hands = true } = {}) {
  const list = [], lost = [], ids = new Set();
  for (const f of Array.isArray(src) ? src : []) {
    if (!f || typeof f !== "object" || !isEffectKey(f.effect) || list.length >= MAX_FX) continue;
    let id = typeof f.id === "string" && /^[A-Za-z0-9_-]{1,24}$/.test(f.id) && !ids.has(f.id) ? f.id : "";
    for (let n = 1; !id; n++) if (!ids.has(`fx${n}`) && !src.some(o => o?.id === `fx${n}`)) id = `fx${n}`;
    ids.add(id);
    let at = ["hand", "tip", "body", "ground"].includes(f.at) || (typeof f.at === "string" && f.at.startsWith("part:") && PART.test(f.at.slice(5))) ? f.at : "body";
    if (parts && at.startsWith("part:") && !parts.includes(at.slice(5))) { lost.push({ id, part: at.slice(5) }); at = "body"; }
    if (at === "tip" && parts && !HELD.some(h => parts.includes(h))) { lost.push({ id, part: "held" }); at = "hand"; }
    if (at === "hand" && !hands) { lost.push({ id, part: "hand" }); at = mouthIn(parts || []); }
    list.push({
      id, frame: int(f.frame, 0, (count > 0 ? count : 120) - 1, 0), effect: f.effect, at,
      dx: int(f.dx, -1024, 1024, 0), dy: int(f.dy, -1024, 1024, 0), angle: normAngle(f.angle),
      turn: f.turn === true, follow: f.follow === true, align: f.align === "hit" ? "hit" : "start",
      scale: sizeOf(f.scale), sound: f.sound !== false,
      // (mirrored in its own picture, before it is turned; not there = not mirrored)
      ...(f.flipX === true ? { flipX: true } : {}), ...(f.flipY === true ? { flipY: true } : {}),
      // (not there = the effect itself says what of it is behind him and what in front)
      ...(f.layer === "front" || f.layer === "back" ? { layer: f.layer } : {}),
      ...cleanPlay(f),
      // (what it was called when he chose it, for the day it can't be found any more)
      ...(typeof f.name === "string" && f.name.trim() ? { name: f.name.trim().slice(0, 80) } : {})
    });
  }
  return { list, lost };
}

/**
 * count: how many frames there were. change: { insert: i } a new frame is now frame i | { remove: i } | { move: [from, to] } |
 * { count: n } the whole action was made again with n frames: the keyframes keep their place in it.
 */
export function moveFx(list, change, count) {
  const to = f => {
    if (change.insert !== undefined) return f >= change.insert ? f + 1 : f;
    if (change.remove !== undefined) return Math.max(0, Math.min(f > change.remove ? f - 1 : f, count - 2));
    if (change.move) { const [a, b] = change.move; return f === a ? b : a < f && f <= b ? f - 1 : b <= f && f < a ? f + 1 : f; }
    if (change.count > 0 && count > 0 && change.count !== count) return Math.min(change.count - 1, Math.round(f * (change.count - 1) / Math.max(1, count - 1)));
    return f;
  };
  // (one that goes round for so many frames: its end goes along like its beginning)
  const end = e => (change.insert !== undefined ? (change.insert < e ? e + 1 : e) : change.remove !== undefined ? (change.remove < e ? e - 1 : e) : change.count > 0 && count > 0 ? e * change.count / count : e);
  return (list || []).map(f => { const frame = to(f.frame); return { ...f, frame, ...(f.lasts ? { lasts: Math.max(1, Math.round((end(f.frame + f.lasts) - frame) * 100) / 100) } : {}) }; });
}

/**
 * Another motion for the action. was / now: { count, hit: [frames, from 1] }. What hit then hits now, the rest keeps its place between start, hit and end.
 * Nobody knows where the old one hits: the effects that are set to hit do.
 */
export function motionFx(list, was, now) {
  if (!list?.length || !(was.count > 0) || !(now.count > 0)) return list || [];
  const old = was.hit?.length ? was.hit.map(n => n - 1) : [...new Set(list.filter(f => f.align === "hit").map(f => f.frame))].sort((a, b) => a - b), to = (now.hit || []).map(n => n - 1), n = Math.min(old.length, to.length);
  const at = [[0, 0], ...old.slice(0, n).map((f, i) => [f, to[i]]), [was.count - 1, now.count - 1]];
  const move = f => {
    const same = at.slice(1, 1 + n).find(([a]) => a === f);
    if (same) return same[1];
    const i = Math.max(1, at.findIndex(([a]) => a >= f)), [a, A] = at[i - 1], [b, B] = at[i];
    return b > a ? A + (f - a) * (B - A) / (b - a) : B;
  };
  return list.map(f => ({ ...f, frame: Math.max(0, Math.min(now.count - 1, Math.round(move(Math.min(f.frame, was.count - 1))))), ...(f.lasts ? { lasts: Math.max(1, Math.round(f.lasts * now.count / was.count)) } : {}) }));
}

/**
 * A keyframe that looks right without setting anything: the effect's own anchor says where from, its category when (the same as in the skeleton editor).
 * item: as in the list of the VFX workbench { key, name, anchor, category, mode }; armed: a weapon of the library in the hand; dying: he is the one who gets hit
 */
export function fxDefaults(rig, item, frame, { armed = false, dying = false } = {}) {
  const high = rig.height || 54, kind = item.anchor, hand = handPlace(rig, { armed });
  return {
    frame, effect: item.key, name: item.name, at: kind === "ground" ? "ground" : kind === "caster" || kind === "caster_to_target" ? hand : "body",
    dx: kind === "target" && !dying ? Math.round(high * 0.55) : 0, dy: 0, angle: 0, turn: false, follow: kind === "body" || item.mode === "loop", align: item.category === "attack" ? "hit" : "start",
    scale: Math.max(1, Math.min(4, Math.round(high / 54 - 0.35))), sound: true
  };
}

/** the things drawn in his hands: in the near one, in the far one. With both, "tip" is the near one (it strikes first); the far one is part:held */
const HELD = ["held_front", "held"];

export const mouthOf = rig => mouthIn((rig?.parts || []).map(p => p.id));

/**
 * The end of a long thing drawn in the hand (the part `held_front` or `held`: `part` says which), in its own pixels: the top of a staff or spear, the point of a sword. Magic comes from
 * there, and not from the other hand, where a weapon of the library would be. null = nothing in the hand, or nothing long (a shield, a book).
 */
export function tipOf(rig) {
  for (const id of HELD) { const t = tipOn(rig, (rig?.parts || []).find(q => q.id === id)); if (t) return { ...t, part: id }; }
  return null;
}
function tipOn(rig, p) {
  if (!p?.rgba) return null;
  const pv = p.pivot || { x: p.w / 2, y: p.h / 2 }, px = [];
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) if (p.rgba[(y * p.w + x) * 4 + 3] >= 128) px.push([x + 0.5 - pv.x, y + 0.5 - pv.y]);
  if (px.length < 3) return null;
  const far = px.reduce((a, q) => (Math.hypot(...q) > Math.hypot(...a) ? q : a)), l = Math.hypot(...far) || 1, [c, s] = [far[0] / l, far[1] / l];
  const along = px.map(([x, y]) => x * c + y * s), lo = Math.min(...along), hi = Math.max(...along), long = hi - lo, high = rig.height || restInfo(rig).height;
  if (long < 0.3 * high || px.length > 0.22 * long * long) return null;
  // held somewhere in the middle: the upper end; held at one end: the other one. A staff is straight between its ends or nearly as long as he is, a bow is neither (and has a string)
  const middle = -lo >= 0.25 * hi, half = px.filter((_, i) => along[i] > lo + 0.2 * long && along[i] < hi - 0.2 * long).map(([x, y]) => y * c - x * s).sort((a, b) => a - b), line = half[half.length >> 1], straight = half.filter(v => Math.abs(v - line) <= Math.max(1.6, 0.04 * long)).length >= 0.8 * half.length;
  const up = middle && s > 0, end = px.filter((_, i) => (up ? along[i] <= lo + 0.2 * long : along[i] >= hi - 0.2 * long));
  return { x: pv.x + end.reduce((a, q) => a + q[0], 0) / end.length, y: pv.y + end.reduce((a, q) => a + q[1], 0) / end.length, staff: middle && (straight || long >= 0.68 * high), middle };
}

/** where magic and shots come from when he hasn't said: the top of a staff, the hand at a bow, else the near hand; a body without hands: the mouth */
export function handPlace(rig, { armed = false } = {}) {
  if (!kindOf(rig).hands || !rig.grip) return mouthOf(rig);
  const t = armed ? null : tipOf(rig);
  return t?.staff ? "tip" : t?.middle ? `part:${t.part}` : "hand";
}

/** → [{ at, name }], in the order to show them */
export function fxPlaces(rig) {
  const kind = kindOf(rig);
  return [
    ...(kind.hands && rig.grip ? [...(tipOf(rig) ? [{ at: "tip", name: "法杖 / 武器顶端" }] : []), { at: "hand", name: "手上" }] : []), { at: "body", name: "身上" }, { at: "ground", name: "地上" },
    ...(rig.parts || []).map(p => ({ at: `part:${p.id}`, name: kind.info.get(p.id)?.name || p.id }))
  ];
}

// ─── where it is, frame by frame ───────────────────────────────────────────────

/** what doesn't change from frame to frame: the figure standing */
function standing(rig) {
  const rest = restInfo(rig), map = posePlacements(rig, {}).map, still = renderPose(rig, {}, { margin: 0 }).all, kind = kindOf(rig);
  const root = map.has(kind.root) ? kind.root : (rig.parts || []).find(p => !p.parent && map.has(p.id))?.id;
  // (the middle of the figure as it is drawn, not the column of its joint; world pixels)
  return { rest, map, root, x: rest.ax + bodyCenterX(still.rgba, still.w, still.h) - still.ax, mid: rest.by - (rest.height >> 1) };
}

/** a point of a part's own picture in a pose, world coordinates */
function onPart(pl, x, y) {
  const pv = pl.form ? pl.form.pivot : pl.part.pivot || { x: pl.part.w / 2, y: pl.part.h / 2 }, q = pl.form ? pl.form.at(x, y) : { x, y };
  const [vx, vy] = turned(q.x - pv.x, q.y - pv.y, pl.angle);
  return { x: pl.P.x + vx, y: pl.P.y + vy };
}

/** → { x, y (world), angle: the direction of the hand / how far the part is turned } */
function placeIn(rig, S, pose, at, opts) {
  if (at === "hand") {
    const h = kindOf(rig).hands ? handFor(rig, pose, opts) : null;
    if (h) return { x: S.rest.ax + 0.5 + h.dx, y: S.rest.by + 1 + h.dy, angle: h.angle };
  }
  const { map } = posePlacements(rig, pose), pl = at.startsWith("part:") ? map.get(at.slice(5)) : null, end = at === "tip" ? tipOf(rig) : null, tip = at === "tip" && (end ? map.get(end.part) : HELD.map(h => map.get(h)).find(Boolean));
  if (tip) { const q = end || { x: tip.part.w / 2, y: tip.part.h / 2 }; return { ...onPart(tip, q.x, q.y), angle: normAngle(tip.angle) }; }
  if (pl) return { ...onPart(pl, pl.part.w / 2, pl.part.h / 2), angle: normAngle(pl.angle) };
  const was = S.map.get(S.root), now = map.get(S.root);
  if (!was || !now) return { x: S.x + 0.5, y: S.mid + 0.5, angle: 0 };
  if (at === "ground") return { x: S.x + 0.5 + now.P.x - was.P.x, y: S.rest.by + 0.5, angle: 0 };
  // the middle of the standing figure, carried along by the body
  const pv = was.part.pivot || { x: was.part.w / 2, y: was.part.h / 2 };
  return { ...onPart(now, pv.x + S.x + 0.5 - was.P.x, pv.y + S.mid + 0.5 - was.P.y), angle: normAngle(now.angle) };
}

/**
 * The keyframes of an action, worked out. anim { fps, loop, frames: [Pose] }; clips: Map or function key → clip (missing: the entry stays, only when
 * it starts is then a guess). opts: snap / aim as in renderPose (where the weapon points), shift: the anchor column is this many pixels further right
 * than the rig's own (the baked cells stand on the middle of the body).
 * → [{ id, effect, v, name, frame, start, hit, late, align, at, mark, turn, follow, loop, scale, sound, points: [{ dx, dy, angle, flip }] }]
 *   start   the frame it starts on, may be between two; hit = the frame its hit lands on (null = it has none)
 *   late    so many frames the hit comes after the keyframe, because it can't start before the action does
 *   loop    it goes round until the action ends (one that doesn't plays to its own end, even when the action is over)
 *   points  (angle, flip: upside down = mirrored sideways and turned by 180°, so that is all anybody has to know who draws it)
 *           following: one per frame; otherwise the one of the keyframe, also when it starts earlier to hit there
 */
export function bakeFx(rig, anim, fxList, clips, { snap, aim, shift = 0 } = {}) {
  const poses = anim.frames || [], n = poses.length, fps = anim.fps;
  if (!n || !fxList?.length) return [];
  const S = standing(rig), clipOf = key => (typeof clips === "function" ? clips(key) : clips?.get?.(key)) || null;
  return cleanFx(fxList, { count: n, parts: rig.parts.map(p => p.id), hands: kindOf(rig).hands }).list.map(f => {
    const clip = clipOf(f.effect), key = placeIn(rig, S, poses[f.frame], f.at, { snap, aim });
    const point = i => {
      const p = i === f.frame ? key : placeIn(rig, S, poses[i], f.at, { snap, aim });
      const [ox, oy] = f.turn ? turned(f.dx, f.dy, p.angle - key.angle) : [f.dx, f.dy];
      return { dx: Math.floor(p.x + ox + 1e-6) - S.rest.ax - shift || 0, dy: Math.floor(p.y + oy + 1e-6) - S.rest.by - 0.5, angle: normAngle((f.turn ? p.angle : 0) + f.angle + (f.flipY ? 180 : 0)), flip: Boolean(f.flipX) !== Boolean(f.flipY) };
    };
    return { ...timeFx({ ...f, name: clip?.name || f.name || "", v: clip?.v || null }, clip, { fps }), mark: f.at.startsWith("part:") ? "part" : f.at === "tip" ? "hand" : f.at, points: f.follow ? poses.map((_, i) => point(i)) : [point(f.frame)] };
  });
}

/** start / hit / late of an entry for this clip and this speed (the effect was changed, the action plays faster: the places stay, the times don't) */
export function timeFx(e, clip, { fps }) {
  const p = clip && fxPlay(clip, e, { fps }), ahead = p && p.hitFrame >= 0 ? p.hitFrame / p.fps * fps : null, want = e.frame - (e.align === "hit" && ahead !== null ? ahead : 0), start = Math.max(0, near(want));
  const hit = ahead === null ? null : near(start + ahead), late = want < 0 && hit !== null ? Math.max(0, Math.floor(hit + EPS) - e.frame) : 0;
  return { id: e.id, effect: e.effect, v: clip?.v ?? e.v ?? null, name: clip?.name || e.name || "", frame: e.frame, start, hit, late, align: e.align, at: e.at, mark: e.mark, turn: e.turn, follow: e.follow, loop: p ? Boolean(p.loop) : Boolean(e.loop), scale: e.scale, sound: e.sound, ...(e.layer ? { layer: e.layer } : {}), ...cleanPlay(e), points: e.points };
}

/** where it is in the action, in frames (parts of one too): { start, end, sec, p = the clip as it is played }. One that goes round ends with the action. f: a keyframe */
export function fxSpan(f, clip, { fps, count }) {
  const p = fxPlay(clip, f, { fps }), { start } = timeFx(f, clip, { fps }), end = p.loop ? Math.max(start, count) : p.ends ? start + f.lasts : start + p.count / p.fps * fps;   // (lasts: to the nearest picture, said as he set it)
  return { start, end, sec: (end - start) / fps, p };
}

/** the speed at which that end of it ("start", "end") lies on frame x; the nearest one there is */
function speedFor(f, clip, A, side, x) {
  let lo = Math.log(MIN_SPEED), hi = Math.log(MAX_SPEED);
  const at = s => fxSpan({ ...f, speed: Math.exp(s) }, clip, A)[side], later = side === "start";   // (faster: it ends earlier, and starts later when it has to hit)
  for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (at(m) < x === later) lo = m; else hi = m; }
  return speedIn(Math.exp((lo + hi) / 2));
}

/**
 * He drags one end of its bar to frame x. side: "start" | "end". cut: pictures are cut off there, otherwise it plays faster or slower. → the fields that are different then
 * (undefined = the field goes away).
 * Set to hit on its frame, it goes on hitting there: the keyframe stays, faster and slower it gives way on both sides of it, and the picture that hits can't be cut off this way.
 * Set to start on its frame: the other end stays where it is; the beginning goes from frame to frame.
 * One that goes round: its end says how long, its beginning when.
 */
export function pullFx(f, clip, A, { side, x, cut = false }) {
  const { start, end, p } = fxSpan(f, clip, A), n = clip.count, a = p.from || 0, long = p.long || n, again = clip.loop ? 1 : f.times || 1, per = p.fps / A.fps, hits = f.align === "hit" && p.hitFrame >= 0, hold = (v, lo, hi) => Math.max(lo, Math.min(hi, v)), one = v => (v === 1 ? undefined : v);
  if (clip.loop) {
    if (side === "end") { const l = Math.max(1, Math.round(x - start)), to = start + l; return { lasts: A.loop ? (to >= A.count - 0.01 ? undefined : l) : Math.abs(to - A.count) < 0.51 && Math.abs(x - A.count) < 0.51 ? undefined : l }; }
    const d = hold(Math.round(x - start), -f.frame, Math.min(A.count - 1 - f.frame, Math.ceil(end) - 1 - Math.floor(start)));
    return { frame: f.frame + d, ...(f.lasts ? { lasts: Math.max(1, f.lasts - d) } : {}) };
  }
  if (side === "end") {
    if (!cut) return { speed: one(speedFor(f, clip, A, "end", x)) };
    const l = a + hold(Math.round((x - start) * per / again), hits ? p.hitFrame + 1 : 1, n - a) - 1;
    return { last: l === n - 1 ? undefined : l };
  }
  if (hits && p.hitFrame > 0 && !cut) return { speed: one(speedFor(f, clip, A, "start", Math.max(0, x))) };
  if (hits && cut) { const h = a + p.hitFrame; return { first: hold(h - Math.round((f.frame - x) * per), 0, h) || undefined }; }
  if (!cut) {
    const all = long * again / clip.fps * A.fps, frame = hold(Math.round(x), Math.max(0, Math.ceil(end - all / MIN_SPEED - 0.01)), Math.min(A.count - 1, Math.floor(end - all / MAX_SPEED + 0.01)));
    return { frame, speed: one(frame === f.frame ? f.speed || 1 : speedIn(all / (end - frame))) };
  }
  const frame = hold(Math.round(x), Math.max(0, f.frame - Math.round(a * again / per)), Math.min(A.count - 1, f.frame + Math.floor((long - 1) * again / per + 0.01)));   // (pictures are no whole frames: dragged back, all of them come back)
  return { frame, first: hold(a + Math.round((frame - f.frame) * per / again), 0, a + long - 1) || undefined };
}

/** like mirrorFrame in character.js and mirrorHand in hands.js */
export const mirrorFx = e => ({ ...e, points: e.points.map(p => ({ dx: -p.dx || 0, dy: p.dy, angle: normAngle(-p.angle), flip: !p.flip })) });

/** dragged by (ddx, ddy) screen pixels on a frame, facing right → what to add to dx, dy */
export function fxDrag(e, frame, ddx, ddy) {
  if (!e.turn || !e.follow) return { dx: Math.round(ddx), dy: Math.round(ddy) };
  const [x, y] = turned(ddx, ddy, e.points[e.frame].angle - e.points[Math.max(0, Math.min(e.points.length - 1, frame))].angle);
  return { dx: Math.round(x) || 0, dy: Math.round(y) || 0 };
}

/** a pixel over another one. Solid ones just lie on it; effects of the new page have soft, half transparent ones too */
function over(dst, d, src, s) {
  const a = src[s + 3], b = dst[d + 3];
  if (!a) return;
  if (a === 255 || !b) { dst[d] = src[s]; dst[d + 1] = src[s + 1]; dst[d + 2] = src[s + 2]; dst[d + 3] = a; return; }
  const A = a / 255, B = b / 255, o = A + B * (1 - A);
  for (let k = 0; k < 3; k++) dst[d + k] = Math.round((src[s + k] * A + dst[d + k] * B * (1 - A)) / o);
  dst[d + 3] = Math.round(o * 255);
}

const merged = new WeakMap();
/** the two pictures of an effect for a layer he chose: all of it in front of him or behind him (its own back part stays under its own front part) → { back, front } */
export function layerStrips(back, front, layer) {
  if (layer !== "front" && layer !== "back") return { back, front };
  let all = back && front ? merged.get(front) : back || front;
  if (!all) {
    all = new Uint8ClampedArray(back);
    for (let i = 0; i < all.length; i += 4) over(all, i, front, i);
    merged.set(front, all);
  }
  return layer === "front" ? { back: null, front: all } : { back: all, front: null };
}

// ─── what is to be seen at a time ──────────────────────────────────────────────

/**
 * t: seconds since the action started, running on through the rounds of a looping action. action: { fps, count, loop }.
 * A looping action fires it again every round, so the tail of one can still be there when the next starts; a looping effect is there once.
 */
export function fxCells(e, made, t, { fps, count, loop }) {
  if (!made || !e.points?.length || !(count > 0)) return [];
  const clip = fxPlay(made, e, { fps });
  const round = count / fps, t0 = e.start / fps, long = clip.count / clip.fps, now = frameAt(t, fps), out = [];
  const point = e.points[e.points.length === 1 ? 0 : loop ? ((now % count) + count) % count : Math.max(0, Math.min(count - 1, now))];
  const add = age => {
    const i = frameAt(age, clip.fps);
    if (i < 0 || (!clip.loop && i >= clip.count)) return;
    const k = i % clip.count, [px, py] = clip.travel?.path[k] || [0, 0], [x, y] = turned((point.flip ? -px : px) * e.scale, py * e.scale, point.angle);
    out.push({ i: clip.order ? clip.order[k] : k, dx: point.dx + whole(near(x), e.scale) || 0, dy: point.dy + whole(near(y), e.scale), angle: point.angle, flip: point.flip, scale: e.scale, mark: e.mark, ...(e.layer ? { layer: e.layer } : {}) });
  };
  if (clip.loop) { if (loop || now < count) add(t - t0); return out; }
  const last = loop ? Math.max(0, Math.floor((t - t0) / round + EPS / clip.fps)) : 0, first = loop ? Math.max(0, Math.ceil((t - t0 - long) / round - EPS)) : 0;
  for (let k = first; k <= last; k++) add(t - t0 - k * round);   // (the oldest first: the new one is drawn over it)
  return out;
}

/** a flying one is on whole pixels. Sizes like 0.5 often end exactly between two: away from zero, so that the mirrored side is the mirror image */
const whole = (v, scale) => (Number.isInteger(scale) ? Math.round(v) : Math.sign(v) * Math.round(Math.abs(v)));

/** seconds until everything is over: one round, or longer when an effect goes on after the action */
export function fxLength(entries, clips, { fps, count, loop }) {
  let end = count / fps;
  if (!loop) for (const e of entries || []) { const made = typeof clips === "function" ? clips(e.effect) : clips?.get?.(e.effect), c = made && fxPlay(made, e, { fps }); if (c && !c.loop) end = Math.max(end, e.start / fps + c.count / c.fps); }
  return end;
}

// ─── drawing ───────────────────────────────────────────────────────────────────

/**
 * The point of the cell (its own pixels, v = the mark's column or row) that lies in the middle of the pixel it goes onto. Whole sizes: in the middle of a pixel of the enlarged
 * cell. Others: the middle of the mark's pixel and a hair further, or every few pixels two pixels of the cell would be equally near and everybody who draws it could take another one.
 */
export const fxOrigin = (v, scale) => (Number.isInteger(scale) ? (v * scale + (scale >> 1) + 0.5) / scale : v + 0.51);

/** the mark's pixel in the enlarged cell */
const anchorOf = (clip, cell) => {
  const m = clip.marks[cell.mark] || clip.marks.part, s = cell.scale;
  return Number.isInteger(s) ? { x: m.x * s + (s >> 1), y: m.y * s + (s >> 1) } : { x: fxOrigin(m.x, s) * s - 0.5, y: fxOrigin(m.y, s) * s - 0.5 };
};

const sprites = new WeakMap(), KEEP = 24e6;
/**
 * One cell of a strip (rgba of clip.w · clip.count × clip.h) enlarged, turned and mirrored → { rgba, w, h, ax, ay }, ax / ay = the pixel that goes onto
 * the point (it can lie outside). Whole multiples of 90° are exact, other angles take the nearest pixel: never a colour that wasn't there. Kept.
 */
export function fxSprite(strip, clip, cell) {
  const key = `${cell.i}|${cell.scale}|${cell.angle}|${cell.flip}|${cell.mark}|${clip.w}`;
  let m = sprites.get(strip);
  if (!m) { sprites.set(strip, m = new Map()); m.px = 0; }
  if (m.has(key)) return m.get(key);
  const s = cell.scale, W = clip.w * s, H = clip.h * s, A = anchorOf(clip, cell), f = cell.flip ? -1 : 1, a = cell.flip ? -cell.angle : cell.angle, src = new Uint32Array(strip.buffer, strip.byteOffset, strip.byteLength >> 2), full = clip.w * clip.count;
  // corners of the turned picture, as pixels away from the mark's pixel
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of [[0, 0], [W - 1, 0], [0, H - 1], [W - 1, H - 1]]) { const [u, v] = turned(x - A.x, y - A.y, a), X = near(u * f), Y = near(v); x0 = Math.min(x0, Math.floor(X)); x1 = Math.max(x1, Math.ceil(X)); y0 = Math.min(y0, Math.floor(Y)); y1 = Math.max(y1, Math.ceil(Y)); }
  const w = x1 - x0 + 1, h = y1 - y0 + 1, out = new Uint32Array(w * h), [c, sn] = cosSin(-a);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const X = (x + x0) * f, Y = y + y0, sx = Math.floor((near(c * X - sn * Y) + A.x + 0.5) / s), sy = Math.floor((near(sn * X + c * Y) + A.y + 0.5) / s);
    if (sx >= 0 && sy >= 0 && sx < clip.w && sy < clip.h) out[y * w + x] = src[sy * full + cell.i * clip.w + sx];
  }
  const r = { rgba: new Uint8ClampedArray(out.buffer), w, h, ax: -x0 || 0, ay: -y0 || 0 };
  // (he drags it bigger and smaller: every size is a picture. Only so many pixels are kept, the oldest go)
  m.set(key, r); m.px += w * h;
  while (m.size > 1 && (m.size > 600 || m.px > KEEP)) { const [k, old] = m.entries().next().value; m.px -= old.w * old.h; m.delete(k); }
  return r;
}

/** canvas: { cx, base } = the anchor column and the feet row on dst */
export function drawFx(dst, w, h, strip, clip, cell, { cx, base }) {
  const p = fxSprite(strip, clip, cell), X = cx + cell.dx - p.ax, Y = base + cell.dy + 0.5 - p.ay;
  for (let y = Math.max(0, -Y); y < p.h && y + Y < h; y++) for (let x = Math.max(0, -X); x < p.w && x + X < w; x++) {
    const o = (y * p.w + x) * 4, d = ((y + Y) * w + x + X) * 4;
    over(dst, d, p.rgba, o);
  }
}

/** [a, b, c, d, e, f] (canvas setTransform order): a point of the single cell's picture → the canvas */
export function fxMatrix(cell, clip, { cx, base }) {
  const s = cell.scale, A = anchorOf(clip, cell), [c, sn] = cosSin(cell.angle), f = cell.flip ? -1 : 1, X = A.x + 0.5, Y = A.y + 0.5;
  const a = c * f, b = sn * f, g = -sn, d = c;
  return [a * s, b * s, g * s, d * s, cx + 0.5 + cell.dx - (a * X + g * Y), base + 1 + cell.dy - (b * X + d * Y)];
}

/** the corners of a cell, going round, counted from the anchor column / feet row → [[x, y] × 4] */
export function fxFrame(cell, clip) {
  const [a, b, c, d, e, f] = fxMatrix(cell, clip, { cx: 0, base: 0 });
  return [[0, 0], [clip.w, 0], [clip.w, clip.h], [0, clip.h]].map(([x, y]) => [a * x + c * y + e, b * x + d * y + f]);
}

/** the pixels a cell can cover, counted from the anchor column / feet row: columns x0 … x1 − 1, rows y0 … y1 − 1 */
export function fxBox(cell, clip) {
  const [a, b, c, d, e, f] = fxMatrix(cell, clip, { cx: 0, base: 0 }), xs = [], ys = [];
  for (const [x, y] of [[0, 0], [clip.w, 0], [0, clip.h], [clip.w, clip.h]]) { xs.push(near(a * x + c * y + e)); ys.push(near(b * x + d * y + f)); }
  return { x0: Math.floor(Math.min(...xs)), y0: Math.floor(Math.min(...ys)), x1: Math.ceil(Math.max(...xs)), y1: Math.ceil(Math.max(...ys)) };
}
