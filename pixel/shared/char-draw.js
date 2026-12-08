/**
 * Pictures of a character by an image model: what is sent and what is made of the answer. For the character page (web/js/character.js) and for other AIs (lib/mcp-make.mjs).
 * settings: the page's (bg, note, keepPalette, matchHeight, mirror …); style: one of styles.json or null; height: of the character in real pixels
 *   withStyle(style, text)   bgPrompt(settings)
 *   directionPrompt(d, o)    one view;  directionsPrompt(list, o): all of them in one picture      o: { settings, prompts, style, height }
 *   solidRef(img, bg)        the reference picture on a solid background: for the edit endpoints a transparent area means "draw here", which makes the model keep the reference pose
 *   procOpts(settings, palette, refHeight)      how the answer is cut (character.js processStrip)
 *   mirrorSource(d, set, mirror)   which view d is the mirror image of, or null
 *   stepPrompt(d, legs, o)   stripPrompt(action, d, o)      one walking step; all frames of an action in one picture     o.height: of the view it is drawn from, o.extra: more words
 *   stepOrder(d, i, stand, o) → { prompt, refs: [pixels], bob }    cutStep(raw, stand, bob, settings, palette) → a step for C.stepWalk
 *   guessHands(frames, d, action, standHeight)   mirroredCell(cell, hands)
 *   migrateSettings(stored, defaults)   migrateActions(list)   work that was saved by an older version
 */
import * as C from "./character.js";
import * as HD from "./hands.js";

export const withStyle = (style, text) => (style?.prefix ? `${style.prefix.trim()} ${text}` : text);
export const bgPrompt = settings => C.BACKGROUNDS[settings.bg] || C.BACKGROUNDS.transparent;
/** the last word is about the feet, whatever the style, his own template or his notes say */
const withFeet = (text, d) => [text, C.feetLine(d)].filter(Boolean).join(" ");
export const directionPrompt = (d, { settings, prompts, style = null, height }) => withFeet(withStyle(style, C.buildPrompt(prompts.direction, { view: `${C.viewWords(d, style)}. ${C.NO_EXTRA_ITEMS}`, bg: bgPrompt(settings), note: settings.note, height })), d);
export const directionsPrompt = (list, { settings, prompts, style = null, height }) => [withStyle(style, C.buildPrompt(prompts.directions, {
  count: list.length, list: list.map((d, i) => `${i + 1}) ${C.viewWords(d, style)}`).join(", "), bg: bgPrompt(settings), note: [C.NO_EXTRA_ITEMS, settings.note].filter(Boolean).join(" "), height
})), ...list.map((d, i) => (d === "left" || d === "right" ? `View ${i + 1}: ${C.feetLine(d)}` : ""))].filter(Boolean).join(" ");
export function solidRef(img, bg) {
  const c = { magenta: [255, 0, 255], green: [0, 255, 0] }[bg] || [255, 255, 255], out = img.rgba.slice();
  for (let i = 0; i < out.length; i += 4) { const a = out[i + 3] / 255; for (let k = 0; k < 3; k++) out[i + k] = out[i + k] * a + c[k] * (1 - a); out[i + 3] = 255; }
  return { rgba: out, w: img.w, h: img.h };
}
export const procOpts = (settings, palette, refHeight) => ({ palette: settings.keepPalette ? palette : null, colors: settings.keepPalette ? 0 : 16, refHeight, matchHeight: settings.matchHeight !== false });
export const mirrorSource = (d, set, mirror) => (mirror && C.MIRROR_OF[d] && set.includes(C.MIRROR_OF[d]) ? C.MIRROR_OF[d] : null);

// ─── the cells: one action in one view ─────────────────────────────────────────

const words = (...list) => list.filter(s => s?.trim()).join(" ");
export const stepPrompt = (d, legs, { settings, prompts, style = null, height, extra = "" }) => withFeet(withStyle(style, C.buildPrompt(prompts.step || C.DEFAULT_PROMPTS.step, { view: `${C.viewWords(d, style)}. ${C.NO_EXTRA_ITEMS}`, legs, bg: bgPrompt(settings), note: words(settings.note, extra), height })), d);
const isStill = a => /^(idle|stand)/i.test(String(a.id || "")) || /待机|站立/.test(String(a.name || ""));
export function stripPrompt(a, d, { settings, prompts, style = null, height }) {
  const still = isStill(a), text = withStyle(style, C.buildPrompt(prompts.strip, { count: a.frames, layout: C.layoutWords(C.gridFor(a.frames, settings.layout)), action: a.prompt, direction: C.actionDirection(d, { still, style }), bg: bgPrompt(settings), note: settings.note, height }));
  return still ? `${text} ${C.FEET_STILL}` : withFeet(text, d);
}
/** guided pose: picture 1 = the standing picture with the legs as coloured lines, picture 2 = the standing picture */
export function stepOrder(d, i, stand, o) {
  const poses = C.stepPoses(d), pose = poses[i], bob = C.stepBob(i, poses.length);
  if (!pose.guide) return { prompt: stepPrompt(d, pose.legs, o), refs: [C.placeFrame(stand, C.canvasFor([stand], 4))], bob };
  return { prompt: withFeet(withStyle(o.style, C.guidePrompt({ view: C.viewWords(d, o.style), height: stand.by + 1, bg: bgPrompt(o.settings), note: words(o.settings.note, o.extra) })), d), refs: [C.walkGuide(stand, d, i), C.placeFrame(stand, C.canvasFor([stand], 6))], bob };
}
export function cutStep(raw, stand, bob, settings, palette) { const o = procOpts(settings, palette, stand.by + 1); return C.stepFrame(raw.rgba, raw.w, raw.h, stand, { palette: o.palette, colors: o.colors, bob }); }
/** first guesses: the hand at waist height; a swinging action (攻击) turns the weapon with the arm */
export function guessHands(frames, d, a, standHeight) {
  const swing = a && C.actionWeapon(a) === "swing";
  return frames.map(f => {
    const h = HD.guessHand(f, d), ang = swing ? HD.armAngle(h, d, standHeight) : null;
    // a flipped (mirrored) hand points at angle + 180 on screen
    return ang === null ? h : { ...h, angle: HD.normAngle(h.flip ? ang - 180 : ang) };
  });
}
export const mirroredCell = (c, hands) => ({ frames: c.frames.map(C.mirrorFrame), hands: hands.map(HD.mirrorHand), status: "done", mirrored: true, warnings: [], rawFile: c.rawFile, rows: c.rows || 1, ...(c.mode ? { mode: c.mode, rawFiles: c.rawFiles } : {}) });

// ─── work of older versions ────────────────────────────────────────────────────

const SETTINGS_V = 3;
// action prompts of the first version → the pose-list prompts (work saved before 12-07 afternoon)
const OLD_ACTION_PROMPTS = {
  "a walking cycle: legs alternate, arms swing, body bobs slightly": "walk",
  "a melee attack: wind up, strike forward, follow through, return to stance": "attack",
  "a death animation: gets hit, staggers, falls down and lies still on the ground in the last frame": "death",
  "an idle breathing loop: standing still, subtle up-and-down breathing motion": "idle"
};
// stored = what was saved for this character / on this computer (its own version number decides)
export function migrateSettings(stored, defaults) {
  const st = { ...defaults, ...stored };
  const v = stored.v || (Object.keys(stored).length ? 1 : SETTINGS_V);
  if (v < 2) Object.assign(st, { bg: "transparent", size: "fit", layout: "grid", dirMode: "each", matchHeight: true });
  // 12-07 mistake: old settings got v 2 without the new defaults; the old default pair magenta + 1536x1024 → new defaults
  if (v < 3 && st.bg === "magenta" && st.size === "1536x1024") Object.assign(st, { bg: "transparent", size: "fit" });
  st.v = SETTINGS_V;
  return st;
}
export function migrateActions(list) {
  return list.map(a => {
    const id = OLD_ACTION_PROMPTS[a.prompt] || (C.PREVIOUS_ACTION_PROMPTS[a.id]?.includes(a.prompt) ? a.id : null);
    const def = id && C.DEFAULT_ACTIONS.find(x => x.id === id);
    let out = def ? { ...a, prompt: def.prompt } : a;
    // 12-07: walking is made from the standing picture + two steps; one cycle keeps the old duration
    if (!out.make) {
      const make = C.actionMake(out);
      if (make === "steps" && !out.steps) out = { ...out, frames: C.STEP_FRAMES, fps: Math.max(3, Math.round((out.fps || 8) * C.STEP_FRAMES / Math.max(1, out.frames || C.STEP_FRAMES))) };
      if (make === "breathe") out = { ...out, frames: C.BREATHE_FRAMES };
      out = { ...out, make };
      delete out.steps;
    }
    return out;
  });
}
