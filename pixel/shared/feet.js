/**
 * Feet that point forward, for the skeleton page (web/js/rig-feet.js) and for other AIs (lib/mcp-make.mjs). docs/脚的朝向.md
 *   feetOf(rig)                        the feet there are: [{ id, state: "forward" | "out", side: part.side | null }]       missing(rig): turned to us and no second picture
 *   withSides(rig, cut)                a skeleton from before there were forward feet gets them from what it has: from its own cut (cut = the rig made of its labels), else from the
 *                                      other foot when that one points forward. Nothing else of it changes; what it has stays
 *   modeOf(pose, auto)                 "auto" | "still" (原样) | "side" (朝前): what a frame has; auto = its look from autoLook
 *   setMode(rig, pose, mode, auto)     the pose with that mode (a new object). A forward foot is longer: it is lifted when a toe would be in the ground
 *   autoFeet(rig, frames, { act, loop, all })   all frames on automatic; all: false keeps the ones he chose himself
 *   footOrder(rig, stand, { bg, style })        what the image model gets → { prompt, refs: [pixels], size }
 *   footSides(rig, raw, palette)       its picture (or any big one of a forward foot) → { foot_front: side, foot_back: side } for the feet that need one
 * side = { rgba, w, h, pivot, own: true }
 */
import * as C from "./character.js";
import { autoLook, groundPose } from "./rig.js";
import { footState, sideFoot } from "./slice.js";

const FEET = ["foot_front", "foot_back"];
export function feetOf(rig) { const s = footState(rig); return FEET.filter(id => s[id]).map(id => ({ id, state: s[id], side: rig.parts.find(p => p.id === id).side || null })); }
export const missing = rig => feetOf(rig).filter(f => f.state === "out" && !f.side).map(f => f.id);

export function withSides(rig, cut = null) {
  if (rig.body && rig.body !== "human") return rig;
  const need = missing(rig), state = need.length ? footState(rig) : {}, made = {};
  for (const id of need) {
    const other = id === "foot_front" ? "foot_back" : "foot_front", o = rig.parts.find(p => p.id === other);
    if (cut) { const s = cut.parts.find(p => p.id === id)?.side; if (s) made[id] = s; continue; }
    // (the picture counts from the ankle down)
    if (state[other] !== "forward" || !o) continue;
    const y0 = Math.max(0, Math.floor(o.pivot.y)), s = y0 < o.h - 1 && sideFoot(rig, id, { rgba: o.rgba.slice(y0 * o.w * 4), w: o.w, h: o.h - y0 });
    if (s) { const { own: _, ...side } = s; made[id] = side; }
  }
  return Object.keys(made).length ? { ...rig, parts: rig.parts.map(p => (made[p.id] ? { ...p, side: made[p.id] } : p)) } : rig;
}

const key = look => Object.entries(look || {}).filter(([, v]) => v).map(([k, v]) => `${k}:${v}`).sort().join();
export const modeOf = (pose, auto) => (!pose.lookOwn && key(pose.look) === key(auto) ? "auto" : key(pose.look) ? "side" : "still");
function withLook(rig, pose, look, own) {
  const { look: was, lookOwn: _, ...rest } = pose, next = { ...rest, ...(key(look) ? { look } : {}), ...(own ? { lookOwn: true } : {}) };
  if (key(look) && key(look) !== key(was)) { const y = groundPose(rig, next).y; if (y < (next.y || 0)) next.y = y; }
  return next;
}
export function setMode(rig, pose, mode, auto = {}) {
  const all = Object.fromEntries(feetOf(rig).filter(f => f.side).map(f => [f.id, "side"]));
  return mode === "auto" ? withLook(rig, pose, auto, false) : withLook(rig, pose, mode === "side" ? all : {}, true);
}
export function autoFeet(rig, frames, { act, loop, all = true }) {
  const auto = autoLook(rig, frames, { act, loop });
  return frames.map((p, i) => (p.lookOwn && !all ? p : withLook(rig, p, auto[i], false)));
}

// ─── drawn by the image model ──────────────────────────────────────────────────

/** from the ankle to the sole, in pixels */
const below = p => Math.max(3, Math.round(p.h - p.pivot.y));
export function footOrder(rig, stand, { bg = "transparent" } = {}) {
  const feet = feetOf(rig), p = rig.parts.find(q => q.id === (feet.find(f => f.state === "out") || feet[0]).id), cv = C.canvasFor([stand], 4), all = C.placeFrame(stand, cv);
  // the second picture: only the legs, so that the shoe is big enough to be seen
  const h = Math.min(all.h, Math.round(0.32 * (stand.by + 1)) + 5), y0 = all.h - h, legs = { rgba: all.rgba.slice(y0 * all.w * 4), w: all.w, h };
  return {
    prompt: `Pixel art game sprite part: ONE single foot (with its shoe, boot or sandal) of the character in the reference pictures, alone in the picture, nothing else. The first picture is the whole character, the second one shows the legs and feet. ` +
      "Draw the foot exactly from the SIDE (profile): the toes point to the RIGHT edge of the picture, the heel is on the left, the sole is flat and horizontal at the bottom, clearly longer than high. " +
      "In the reference pictures the feet are turned toward the viewer: do NOT copy that, turn the foot to the side, but keep the same footwear, colors, outline and shading; what is bare there stays bare. " +
      "Only the foot from the ankle down: cut off straight and horizontally at the ankle, NO leg, NO trousers above it, no second foot, no character. " +
      `It is about ${below(p)} art pixels high in the game: few large hard square pixels, all the same size, dark outline like the reference, no anti-aliasing, no blur, no gradients, no shadow, no text. Centered with empty space around it. ${C.BACKGROUNDS[bg] || C.BACKGROUNDS.transparent}`,
    refs: [all, legs], size: "1024x1024"
  };
}
export function footSides(rig, raw, palette) {
  const out = {}, need = missing(rig), high = C.rawContentHeight(raw.rgba, raw.w, raw.h), small = Math.max(raw.w, raw.h) <= 64;
  if (!high) throw new Error("图里没找到脚");
  for (const id of need.length ? need : feetOf(rig).map(f => f.id)) {
    const p = rig.parts.find(q => q.id === id);
    // (a small picture is pixels already; a big one is read in squares of the size that gives this foot's height)
    const f = small ? C.frameFromRegion(raw.rgba, raw.w, raw.h) : C.processStrip(raw.rgba, raw.w, raw.h, { count: 1, rows: 1, cols: 1, palette, colors: palette?.length ? 0 : 16, matchHeight: false, pixelSize: Math.max(1, high / below(p)) }).frames[0], side = f && f.w > 1 && sideFoot(rig, id, { rgba: f.rgba, w: f.w, h: f.h }, { own: true });
    if (!side) throw new Error("图里没找到脚");
    out[id] = { ...side, own: true };
  }
  return out;
}
