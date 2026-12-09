/**
 * What heavy.mjs runs in its workers (and without them in the main thread). Every function: what goes in decides what comes out, no files, no clock, nothing remembered that matters;
 * everything that goes in and out can be sent to a thread. Errors with a status are for him, like everywhere.
 */
import { encodePng, decodePng } from "./png.mjs";
import { framesOf, assetGrip, assetAim } from "./export-frames.mjs";
import { readPicture, small } from "./pictures.mjs";
import { sheetOf, pixelView } from "./mcp-draw.mjs";
import { clipPixels } from "./fx-routes.mjs";
import { figureFacts } from "./motion-routes.mjs";
import * as R from "../shared/rig.js";
import * as P from "../shared/parts.js";
import * as C from "../shared/character.js";
import * as D from "../shared/char-draw.js";
import * as F from "../shared/fx.js";
import { kindOf, guessKind } from "../shared/bodies.js";
import { motionFrames, checkMotion } from "../shared/motion.js";
import { contentBounds, crop, pixelize } from "../shared/pixelize.js";
import { weaponMatrix, handToFrame, cleanScale } from "../shared/hands.js";
import { buildSpriteExport } from "../shared/sprite-export.js";
import { buildAtlasExport } from "../shared/atlas.js";

const fail = (status, message) => Object.assign(new Error(message), { status });
const round2 = v => Math.round(v * 100) / 100, kind = id => kindOf({ body: id });
/** biggest baked strip / frame (pixels, browsers can't draw wider canvases) */
const MAX_STRIP = 32000, MAX_FRAME_H = 2048;

// ─── poses ─────────────────────────────────────────────────────────────────────

export const poses = (body, rig, template, weapon) => kind(body).animationFor(rig, template, { weapon: weapon || undefined });
export const motion = (rig, script, weapon, v) => motionFrames(rig, script, { weapon: weapon || undefined, ...(v ? { v } : {}) });
export const facts = (rig, weapon) => figureFacts(rig, { weapon });
export const judged = (rig, anim, o) => checkMotion(rig, anim, o);

// ─── cutting ───────────────────────────────────────────────────────────────────

export const whatKind = stand => guessKind(stand);
export const joints = (body, stand) => kind(body).guessJoints(stand);
export const labels = (body, stand, j) => kind(body).guessLabels(stand, j);
export const cleanLabels = (body, stand, l, j) => kind(body).cleanLabels(stand, l, j);
export const cutRig = (body, stand, l, j, o) => kind(body).rigFromLabels(stand, l, j, o);
export const cutProblems = (body, stand, l, j) => kind(body).checkCut(stand, l, j);
export function sheetRig(buf, stand) {
  let raw;
  try { raw = readPicture(Buffer.from(buf)); } catch (err) { throw fail(400, `AI 原图读不出来：${err.message}`); }
  return P.rigFromSheet(raw.rgba, raw.w, raw.h, { refFrame: stand, palette: C.paletteOf(stand.rgba) });
}

// ─── baking ────────────────────────────────────────────────────────────────────

/** the anchor column: the body centre of the rig standing (the page's rule), so many columns right of the rig's own */
const shiftOf = rig => { const still = R.renderPose(rig, {}, { margin: 0 }).all; return C.bodyCenterX(still.rgba, still.w, still.h) - still.ax; };
/**
 * Bake one animation: frames cropped to the body, anchored on the rig's body-centre column (shift, world pixels) and the feet row; one symmetric canvas (like the page's
 * canvasFor) so the mirrored left side fits the same strip size. → { cv, count, hands, shift, pics: { right: { all, back?, front? }, left } (PNGs) }, null = too big
 */
export function strips(rig, list, aim, layers) {
  const shift = shiftOf(rig), canvas = R.canvasForAnimation(rig, list);
  if ((canvas.w + Math.abs(shift)) * 2 * list.length > MAX_STRIP || canvas.h > MAX_FRAME_H) return null;
  const b = R.bakeAnimation(rig, { frames: list }, { canvas, snap: true, aim });
  const frames = b.frames.map(f => {
    const box = contentBounds(f.all.rgba, f.all.w, f.all.h) || { x: f.all.ax + shift, y: f.all.by, w: 1, h: 1 };
    const cut = fr => ({ ...crop(fr.rgba, fr.w, fr.h, box), ax: fr.ax + shift - box.x, by: fr.by - box.y });
    return { all: cut(f.all), back: cut(f.back), front: cut(f.front) };
  });
  const hands = b.hands.every(Boolean) ? b.hands.map(h => ({ ...h, dx: round2(h.dx - shift) })) : null, cv = C.canvasFor(frames.map(f => f.all), 1), pics = {};
  for (const [d, flip] of [["right", f => f], ["left", C.mirrorFrame]]) pics[d] = Object.fromEntries((layers ? ["all", "back", "front"] : ["all"]).map(l => { const st = C.stripFromFrames(frames.map(f => flip(f[l])), cv); return [l, encodePng(st.w, st.h, st.rgba)]; }));
  return { cv, count: frames.length, hands, shift, pics };
}

// ─── strips on a canvas ────────────────────────────────────────────────────────

const framesIn = (buf, x) => { const im = decodePng(Buffer.from(buf)); return C.framesFromStrip(im.rgba, im.w, im.h, x.frameW, x.count, x.cx, x.base); };
/** x: { frameW, count, cx, base }. how big its frames are: enough for canvasFor */
export const boxes = (buf, x) => framesIn(buf, x).map(({ w, h, ax, by }) => ({ w, h, ax, by }));
export const handsIn = (buf, x, d, a, stand) => { const f = framesIn(buf, x); return D.guessHands(f, d, a, stand || f[0].by + 1); };
/** the same strip on another canvas → { png, same: that is what `prev` (a PNG or null) shows already }. A page's PNG and ours are written differently; what is under a see-through pixel doesn't matter */
export function onto(buf, x, cv, prev) {
  const st = C.stripFromFrames(framesIn(buf, x), cv), png = encodePng(st.w, st.h, st.rgba);
  return { png, same: samePicture(prev, st, png) };
}
function samePicture(prev, st, png) {
  if (!prev) return false;
  const buf = Buffer.from(prev);
  if (buf.equals(png)) return true;
  try {
    const im = decodePng(buf);
    if (im.w !== st.w || im.h !== st.h) return false;
    for (let i = 0; i < im.rgba.length; i += 4) { if (im.rgba[i + 3] !== st.rgba[i + 3]) return false; if (st.rgba[i + 3] && (im.rgba[i] !== st.rgba[i] || im.rgba[i + 1] !== st.rgba[i + 1] || im.rgba[i + 2] !== st.rgba[i + 2])) return false; }
    return true;
  } catch { return false; }
}

// ─── pictures ──────────────────────────────────────────────────────────────────

/** poses drawn the way they are baked, with the weapon: { frames: [rgba], w, h, cx, base } */
export function drawPoses({ rig, weapon, aim }, list) {
  // (bigger or moved away from the hand: the canvas grows with it; as before when it is neither)
  const far = list.reduce((m, p) => Math.max(m, Math.abs(+p.weaponAt?.x || 0), Math.abs(+p.weaponAt?.y || 0)), 0);
  const reach = weapon ? Math.ceil(Math.hypot(weapon.w, weapon.h) * cleanScale(rig.weaponScale ?? 1) + far) : 0, cv = R.canvasForAnimation(rig, list, 1 + reach);
  if (cv.w * list.length > MAX_STRIP || cv.h > MAX_FRAME_H) throw fail(400, "这个动作的画面太大了");
  return {
    w: cv.w, h: cv.h, cx: cv.cx, base: cv.base, frames: list.map(pose => {
      const r = R.renderPose(rig, pose, { canvas: cv, snap: true, aim }), out = new Uint8ClampedArray(cv.w * cv.h * 4);
      const lay = src => { for (let p = 0; p < src.length; p += 4) if (src[p + 3]) for (let k = 0; k < 4; k++) out[p + k] = src[p + k]; };
      lay(r.back.rgba);
      if (weapon && r.hand) R.drawSprite(out, cv.w, cv.h, weapon.rgba, weapon.w, weapon.h, weaponMatrix(handToFrame(r.hand, cv), weapon.grip, weapon.aim));
      lay(r.front.rgba);
      return out;
    })
  };
}
/** the same as one strip → { png, w, h, cx, base } (w: of one frame) */
export function poseStrip(figure, list) {
  const v = drawPoses(figure, list), W = v.w * list.length, out = new Uint8ClampedArray(W * v.h * 4);
  v.frames.forEach((f, i) => { for (let y = 0; y < v.h; y++) out.set(f.subarray(y * v.w * 4, (y + 1) * v.w * 4), (y * W + i * v.w) * 4); });
  return { png: encodePng(W, v.h, out), w: v.w, h: v.h, cx: v.cx, base: v.base };
}
/** what an AI gets to see of an action. fx: the effects on it, clips: Map key → clip → { png, w, h, scale, shown, entries } */
export function sheet(figure, { poses: list, fps, loop, hit, fx }, clips) {
  const d = drawPoses(figure, list);
  let effects = null;
  if (fx.length) {
    const entries = F.bakeFx(figure.rig, { fps, loop, frames: list }, fx, clips, { snap: true, aim: figure.aim }), A = { fps, loop, count: list.length }, px = new Map([...clips].map(([k, c]) => [k, clipPixels(c)])), box = { x0: 0, y0: 0, x1: 0, y1: 0 };
    const cells = list.map((_, i) => entries.flatMap(e => { const c = clips.get(e.effect); return c ? F.fxCells(e, c, i / fps + 1e-6, A).map(q => [c, q]) : []; }));
    for (const l of cells) for (const [c, q] of l) { const b = F.fxBox(q, c); box.x0 = Math.min(box.x0, b.x0); box.y0 = Math.min(box.y0, b.y0); box.x1 = Math.max(box.x1, b.x1); box.y1 = Math.max(box.y1, b.y1); }
    const lay = L => (dst, w, h, at, i) => { for (const [c, q] of cells[i]) { const s = px.get(c.key)[L]; if (s) F.drawFx(dst, w, h, s, c, q, at); } };
    effects = { box, back: lay("back"), front: lay("front"), entries };
  }
  return { ...sheetOf({ ...d, hits: hit, effects }), entries: effects?.entries || null };
}
export const frameSheet = o => sheetOf(o);
export const ruler = (im, o = {}) => pixelView(im, o);
export const read = buf => readPicture(Buffer.from(buf));
/** what somebody who can't open the page sees of a big picture */
export const smaller = buf => { const im = readPicture(Buffer.from(buf)); return { w: im.w, h: im.h, png: small(im) }; };
export const pixels = (rgba, w, h, p) => pixelize(rgba, w, h, p);
export const strip = (rgba, w, h, o) => C.processStrip(rgba, w, h, o);
export const oneStep = (raw, stand, bob, settings, palette) => D.cutStep(raw, stand, bob, settings, palette);

// ─── exports ───────────────────────────────────────────────────────────────────

/** files with pictures: as PNGs, ready to be written */
const packed = r => ({ ...r, files: r.files.map(f => (f.kind === "image" ? { path: f.path, data: encodePng(f.width, f.height, f.rgba) } : f.kind === "audio" ? { path: f.path, data: f.data } : { path: f.path, text: f.text })) });
const unpack = ({ asset, files }) => { const animations = framesOf(asset, f => { const b = files.get(f); return b ? Buffer.from(b) : null; }), grip = assetGrip(asset, animations); return { asset, animations, grip, aim: assetAim(asset, animations, grip) }; };
const seen = effects => (effects ? { effects: new Map([...effects].map(([k, e]) => [k, { clip: e.clip, ...clipPixels(e.clip), wav: e.wav && Buffer.from(e.wav) }])) } : {});
/** one: { asset, files: Map name → bytes } */
export function sprite(one, { effects, ...o }) { const { animations, grip, aim } = unpack(one); return packed(buildSpriteExport({ ...o, animations, grip, aim, ...seen(effects) })); }
export const atlas = (all, { effects, ...o }) => packed(buildAtlasExport({ ...o, items: all.map(unpack).map(({ asset: a, animations, grip, aim }) => ({ asset: { id: a.id, name: a.name, pivot: a.pivot, ...(grip ? { grip, aim } : {}) }, animations })), ...seen(effects) }));
