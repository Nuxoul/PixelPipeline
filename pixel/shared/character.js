/**
 * Character animation helpers — pure functions on RGBA arrays (browser + Node, no node: modules).
 *
 *   processStrip(raw, W, H, opts)   one AI picture with N poses (one row or a grid) → N clean frames
 *   placeFrame / canvasFor          put frames on one shared canvas: feet on the bottom row, body centred
 *   mirrorFrame                     left ← right
 *   buildPrompt                     prompt templates (English, sent to the model)
 *
 * A frame is { rgba, w, h, ax, by }: the picture cropped to its content, ax = body centre column,
 * by = feet row (baseline). Placing a frame puts ax in the canvas centre and by on the bottom row.
 */
import {
  detectGrid, removeBackground, quantizeColors, mapToPalette, cleanOrphans, mergeSimilarColors,
  contentBounds, crop, estimatePitchByRuns, sampleGrid
} from "./pixelize.js";
import { hexToRgb, rgbToHex } from "./palettes.js";

// ─── defaults ──────────────────────────────────────────────────────────────────

export const DIRECTIONS = {
  down: { name: "下（正面）", prompt: "FRONT VIEW: the character faces the viewer straight on, both eyes visible, face and chest toward us, body symmetric left and right" },
  up: { name: "上（背面）", prompt: "BACK VIEW: the character faces directly away from the viewer, we see the back of the head and the back, the face is NOT visible" },
  left: { name: "左", prompt: "strict SIDE VIEW (profile) facing LEFT: nose, knees and the toes of BOTH feet point to the LEFT edge of the picture (no foot turned toward the viewer), only one eye visible, the chest is not visible, the body looks narrow" },
  right: { name: "右", prompt: "strict SIDE VIEW (profile) facing RIGHT: nose, knees and the toes of BOTH feet point to the RIGHT edge of the picture (no foot turned toward the viewer), only one eye visible, the chest is not visible, the body looks narrow" },
  down_right: { name: "右下", prompt: "3/4 FRONT VIEW turned toward the bottom-right: face visible, body turned halfway to the right" },
  down_left: { name: "左下", prompt: "3/4 FRONT VIEW turned toward the bottom-left: face visible, body turned halfway to the left" },
  up_right: { name: "右上", prompt: "3/4 BACK VIEW turned toward the top-right: mostly the back visible, body turned halfway to the right, face hidden" },
  up_left: { name: "左上", prompt: "3/4 BACK VIEW turned toward the top-left: mostly the back visible, body turned halfway to the left, face hidden" }
};

export const DIRECTION_SETS = {
  1: ["right"],
  4: ["down", "up", "left", "right"],
  8: ["down", "down_right", "right", "up_right", "up", "up_left", "left", "down_left"]
};

/** which direction is drawn by mirroring which (only used when "左右用镜像" is on) */
export const MIRROR_OF = { left: "right", up_left: "up_right", down_left: "down_right" };

// action prompts name the key poses in order: image models follow a pose list much better than "a walk cycle"
export const DEFAULT_ACTIONS = [
  { id: "walk", name: "移动", frames: 4, fps: 7, loop: true, make: "steps", prompt: "a walk cycle. Poses in order: contact (right foot forward, left arm forward), down (weight on the front leg, body slightly lower), passing (legs crossing under the body, body slightly higher), contact (left foot forward, right arm forward), down, passing. Legs and arms must be in clearly different positions in every frame" },
  { id: "attack", name: "攻击", frames: 6, fps: 12, loop: false, prompt: "swinging a one-handed weapon with an EMPTY hand (the weapon is a separate sprite added by the game, so do NOT draw any sword, weapon, shield or item): the attacking hand is a closed fist as if gripping a handle. Poses in order: ready stance (fist at the hip), wind-up (the attacking arm raised high above and behind the head), fast swing (the arm sweeping down and forward), impact (the arm fully extended forward and down, the biggest pose), follow-through (the arm low across the front of the body), back to the ready stance. Big, clearly readable arm motion" },
  { id: "death", name: "死亡", frames: 6, fps: 10, loop: false, prompt: "a death animation. Poses in order: hit reaction (head and body knocked back), stagger, knees buckle, falling toward the ground, landing on the ground, lying flat and still on the ground" },
  { id: "idle", name: "待机", frames: 4, fps: 6, loop: true, make: "breathe", prompt: "a subtle idle loop. Poses in order: standing, breathing in (shoulders and chest one pixel higher), holding the breath, breathing out. The feet do not move" }
];

/** earlier default action prompts → replaced by the current default when a saved action still has one */
export const PREVIOUS_ACTION_PROMPTS = {
  attack: ["an attack with EMPTY hands (the weapon is a separate sprite added by the game): the attacking hand is a closed fist as if gripping a handle, but NO sword, weapon, shield or item is drawn. Poses in order: ready stance, wind-up (the attacking arm pulled far back), fast swing, impact (the arm fully extended in the facing direction, the biggest pose), follow-through, back to the ready stance. Big, clearly readable motion", "a melee weapon attack. Poses in order: ready stance, wind-up (weapon pulled far back, body twisted), fast swing, impact (weapon fully extended forward, the biggest pose), follow-through, back to the ready stance. Big, clearly readable motion"]
};

/** where an action moves in each view (attacks and steps go this way; the view never changes) */
export const TOWARD = {
  down: "toward the viewer (toward the bottom of the picture)", up: "away from the viewer (toward the top of the picture)",
  left: "to the LEFT", right: "to the RIGHT",
  down_right: "toward the bottom-right", down_left: "toward the bottom-left", up_right: "toward the top-right", up_left: "toward the top-left"
};
/** the character as designed: nothing added */
export const NO_EXTRA_ITEMS = "Do not add any weapon, shield, tool or item that the reference picture does not show.";
/**
 * The feet, said once more at the very end of a prompt: models like to turn the near foot toward the viewer, above all when the style or the reference picture does.
 * A skeleton and a walk need both feet from the side. "" for views where feet do point at us or away
 */
const TOES = { left: ["LEFT edge of the picture", "right"], right: ["RIGHT edge of the picture", "left"] };
export function feetLine(d) {
  if (TOES[d]) return `FEET, this overrides the art style and the reference picture: BOTH feet, the near one and the far one, are drawn from the side with the toes pointing to the ${TOES[d][0]} and the heel on the ${TOES[d][1]}. No foot is turned toward the viewer, no toes or shoe tips face us, even if the reference picture shows a foot that way.`;
  if (MIRROR_OF[d] || Object.values(MIRROR_OF).includes(d)) return `FEET: the toes of BOTH feet point the way the body faces, ${TOWARD[d]}, neither foot is turned another way.`;
  return "";
}
/** styles with a half turned face (both eyes visible): "pure profile" would contradict them, only the body from the hips down is strict */
export const isTurned = text => /three[- ]?quarter|\b3\/4\b|both eyes|四分之三|两只眼睛|双眼/i.test(text || "") && !/top[- ]?down|俯视/i.test(text || "");
const TURNED = side => `SIDE VIEW facing ${side}, the head and chest turned slightly toward the viewer as the style says, but the hips, knees and the toes of BOTH feet point to the ${side} edge of the picture (no foot turned toward the viewer)`;
/** the words for a view, in this style */
export const viewWords = (d, style = null) => (TOES[d] && isTurned(style?.prefix) ? TURNED(d.toUpperCase()) : (DIRECTIONS[d] || DIRECTIONS.right).prompt);
/** the same for a picture that may or may not be a figure seen from the side */
export const FEET_IF = "If this is a character or creature seen from the side (also half turned to the side, with both eyes visible): BOTH feet are drawn from the side with the toes pointing the way it faces, no foot is turned toward the viewer.";
/** standing still the feet stay as he designed them */
export const FEET_STILL = "The feet stand still and look exactly as in the reference picture in every frame.";

/** the {direction} of an animation prompt: the view, kept in every frame, and where the motion goes */
const KEEP_VIEW = {
  down: "do not turn the character sideways or around", up: "do not turn the character sideways or around",
  left: "the character stays in profile, do not turn it toward or away from the viewer", right: "the character stays in profile, do not turn it toward or away from the viewer"
};
export function actionDirection(d, { still = false, style = null } = {}) {
  const v = viewWords(d, style);
  return `${still ? v.replace(/, knees and the toes of BOTH feet point to the (\w+) edge of the picture \(no foot turned toward the viewer\)/, " and knees point to the $1 edge of the picture") : v}. Keep this exact view in EVERY frame — ${(isTurned(style?.prefix) ? null : KEEP_VIEW[d]) || "do not turn the character to another angle"}; attacks and movement go ${TOWARD[d] || TOWARD.right}. ${NO_EXTRA_ITEMS}`;
}

export const PROMPTS_VERSION = 4;
export const DEFAULT_PROMPTS = {
  version: PROMPTS_VERSION,
  direction:
    "{view}. Pixel art game sprite of the SAME character as in the reference picture: same outfit, colors and pixel size, and exactly the same proportions " +
    "(head size, body width, about {height} art pixels tall), but turned to this angle. " +
    "The reference only shows what the character looks like: do NOT copy its pose or viewing angle. " +
    "Full body standing pose, feet at the bottom, centered, alone in the picture with empty space around it. " +
    "Large hard square pixels, all the same size, no anti-aliasing, no blur, limited palette like the reference. No glow, no aura, no light effects. {bg} No text, no labels, no shadow. {note}",
  directions:
    "Pixel art character turnaround sheet of the SAME character as the reference picture. {count} views side by side in ONE horizontal row, left to right: {list}. " +
    "Each view is turned to its own angle (do not repeat the reference angle); same size (about {height} art pixels tall), same proportions, same outfit and colors, full body, feet on the same baseline. " +
    "Evenly spaced with clear empty gaps between the views. Large hard square pixels, all the same size, no anti-aliasing, no blur, limited palette like the reference. " +
    "No glow, no aura. {bg} No text, no labels, no grid lines, no shadows. {note}",
  step:
    "{view}. Pixel art game sprite of ONE character: exactly the same character as the reference picture, the same view as the reference — same head, hair, face, outfit, armor, colors, " +
    "proportions and pixel size, about {height} art pixels tall. Only the legs (and a little the arms) change. One step of a walk cycle: {legs} " +
    "Whole body visible, centered, alone in the picture with empty space around it. " +
    "Large hard square pixels, all the same size, no anti-aliasing, no blur, no motion blur. No glow, no aura, no light effects. {bg} No text, no shadow, no extra characters. {note}",
  strip:
    "Pixel art sprite sheet: {direction}. Animation: {action}. Same character as the reference picture: same outfit, colors and pixel size, and exactly the same proportions " +
    "(head size, body width, about {height} art pixels tall); do not make it more chibi or bulkier. " +
    "The reference shows the character and the facing direction, the poses follow the animation. " +
    "Exactly {count} frames laid out as {layout}, in time order. Each frame shows a clearly DIFFERENT pose with big, readable movement of the arms and legs; played in order they must look like one smooth animation. " +
    "Every frame: full body, the same character size, feet on the same baseline, centered in its own cell with empty space around it. " +
    "Large hard square pixels, all the same size, no anti-aliasing, no blur, no motion blur, no smear frames. No glow, no aura, no light effects. {bg} No text, no numbers, no frame borders, no grid lines. {note}"
};

export const BACKGROUNDS = {
  transparent: "Transparent background (real alpha channel): no background color, no checkerboard pattern, no floor.",
  magenta: "Plain solid flat magenta (#FF00FF) background.",
  green: "Plain solid flat green (#00FF00) background.",
  white: "Plain solid flat white background."
};

/** Grid used for an animation of `count` frames: as square as possible, wider than tall. */
export function gridFor(count, layout = "grid") {
  const n = Math.max(1, Math.round(count));
  if (layout === "row" || n <= 3) return { cols: n, rows: 1 };
  const rows = n <= 8 ? 2 : Math.floor(Math.sqrt(n));
  return { cols: Math.ceil(n / rows), rows };
}

/** English words for a grid, used in the strip prompt. */
export function layoutWords({ cols, rows }) {
  return rows === 1 ? "ONE horizontal row, left to right" : `a grid of ${cols} columns and ${rows} rows (read left to right, top row first), every cell the same size`;
}

/** Picture size that fits a grid of square cells. */
export function sizeForGrid({ cols, rows }) {
  if (cols > rows) return "1536x1024";
  if (rows > cols) return "1024x1536";
  return "1024x1024";
}

/** Fill a template: {key} → values[key] (missing keys → ""). */
export function buildPrompt(template, values) {
  return String(template).replace(/\{(\w+)\}/g, (_, k) => (values[k] ?? "")).replace(/\s+/g, " ").trim();
}

/** Directions actually sent to the model (mirrored ones are made locally). */
export function directionsToGenerate(dirs, mirror) {
  return mirror ? dirs.filter(d => !(MIRROR_OF[d] && dirs.includes(MIRROR_OF[d]))) : dirs.slice();
}

// ─── frame helpers ─────────────────────────────────────────────────────────────

export function mirrorFrame(f) {
  const { w, h } = f;
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const s = (y * w + x) * 4, d = (y * w + (w - 1 - x)) * 4;
    out[d] = f.rgba[s]; out[d + 1] = f.rgba[s + 1]; out[d + 2] = f.rgba[s + 2]; out[d + 3] = f.rgba[s + 3];
  }
  return { rgba: out, w, h, ax: w - 1 - f.ax, by: f.by };
}

export function cloneFrame(f) {
  return { rgba: new Uint8ClampedArray(f.rgba), w: f.w, h: f.h, ax: f.ax, by: f.by };
}

/**
 * Body centre column: the columns that are filled in many rows are the body (head–torso–legs);
 * a weapon or arm sticking out sideways only fills a few rows, so it doesn't pull the centre.
 */
export function bodyCenterX(rgba, w, h) {
  const occ = new Array(w).fill(0);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (rgba[(y * w + x) * 4 + 3] >= 128) occ[x]++;
  let peak = 0, pi = 0;
  for (let x = 0; x < w; x++) if (occ[x] > peak) { peak = occ[x]; pi = x; }
  if (!peak) return Math.floor(w / 2);
  const thr = peak * 0.5;
  let a = pi, b = pi;
  while (a > 0 && occ[a - 1] >= thr) a--;
  while (b < w - 1 && occ[b + 1] >= thr) b++;
  // weight by occupancy inside the core run
  let s = 0, n = 0;
  for (let x = a; x <= b; x++) { s += x * occ[x]; n += occ[x]; }
  return Math.round(s / n);
}

/** Crop a picture to its content and work out its anchor. Returns a frame or null when empty. */
export function frameFromRegion(rgba, w, h) {
  const b = contentBounds(rgba, w, h);
  if (!b) return null;
  const c = crop(rgba, w, h, b);
  return { rgba: c.rgba, w: c.w, h: c.h, ax: bodyCenterX(c.rgba, c.w, c.h), by: c.h - 1 };
}

/** A frame scaled by a factor (nearest neighbour, colours stay the same), anchor and feet kept. */
export function scaleFrame(f, s) {
  const r = resizeNearest(f.rgba, f.w, f.h, s);
  return frameFromRegion(r.rgba, r.w, r.h) || f;
}

/**
 * Directions generated one by one come back at slightly different sizes. Scale the ones more than 5 % off
 * the middle height. frames: { key: frame }. Returns { key: { frame, from, to } } for the ones changed.
 */
export function evenHeights(frames, tolerance = 0.05) {
  const hs = Object.values(frames).filter(Boolean).map(f => f.by + 1).sort((a, b) => a - b);
  if (hs.length < 2) return {};
  const target = hs[(hs.length - 1) >> 1];
  const out = {};
  for (const [k, f] of Object.entries(frames)) {
    if (!f) continue;
    const h = f.by + 1;
    if (Math.abs(h / target - 1) > tolerance) out[k] = { frame: scaleFrame(f, target / h), from: h, to: target };
  }
  return out;
}

/** Nearest-neighbour resize of a clean pixel picture by a factor (colours stay the same). */
export function resizeNearest(rgba, w, h, s) {
  const nw = Math.max(1, Math.round(w * s)), nh = Math.max(1, Math.round(h * s));
  const out = new Uint8ClampedArray(nw * nh * 4);
  for (let y = 0; y < nh; y++) {
    const sy = Math.min(h - 1, Math.floor((y + 0.5) * h / nh));
    for (let x = 0; x < nw; x++) {
      const sx = Math.min(w - 1, Math.floor((x + 0.5) * w / nw));
      out.set(rgba.subarray((sy * w + sx) * 4, (sy * w + sx) * 4 + 4), (y * nw + x) * 4);
    }
  }
  return { rgba: out, w: nw, h: nh };
}

/** Shared canvas for a set of frames: { w, h, cx, base } (cx = anchor column, base = feet row). */
export function canvasFor(frames, margin = 1) {
  let left = 1, right = 1, above = 1, below = 0;
  for (const f of frames) {
    if (!f) continue;
    left = Math.max(left, f.ax + 1);
    right = Math.max(right, f.w - f.ax);
    above = Math.max(above, f.by + 1);
    below = Math.max(below, f.h - 1 - f.by);
  }
  const half = Math.max(left, right) + margin;
  return { w: half * 2, h: above + below + margin, cx: half, base: margin + above - 1 };
}

/** Put a frame on the shared canvas (from canvasFor). Returns { rgba, w, h }. */
export function placeFrame(f, cv) {
  const out = new Uint8ClampedArray(cv.w * cv.h * 4);
  const x0 = cv.cx - f.ax, y0 = cv.base - f.by;
  for (let y = 0; y < f.h; y++) {
    const ty = y0 + y;
    if (ty < 0 || ty >= cv.h) continue;
    for (let x = 0; x < f.w; x++) {
      const tx = x0 + x;
      if (tx < 0 || tx >= cv.w) continue;
      const s = (y * f.w + x) * 4, d = (ty * cv.w + tx) * 4;
      out[d] = f.rgba[s]; out[d + 1] = f.rgba[s + 1]; out[d + 2] = f.rgba[s + 2]; out[d + 3] = f.rgba[s + 3];
    }
  }
  return { rgba: out, w: cv.w, h: cv.h };
}

/** A placed picture (e.g. after hand editing) back into a frame anchored like the canvas. */
export function frameFromPlaced(rgba, cv) {
  return { rgba: new Uint8ClampedArray(rgba), w: cv.w, h: cv.h, ax: cv.cx, by: cv.base };
}

/** Frames side by side, no gaps — the strip format the library stores. */
export function stripFromFrames(frames, cv) {
  const W = cv.w * frames.length;
  const out = new Uint8ClampedArray(W * cv.h * 4);
  frames.forEach((f, i) => {
    const p = placeFrame(f, cv);
    for (let y = 0; y < cv.h; y++) out.set(p.rgba.subarray(y * cv.w * 4, (y + 1) * cv.w * 4), (y * W + i * cv.w) * 4);
  });
  return { rgba: out, w: W, h: cv.h };
}

/**
 * Cut a stored strip back into frames. cx / base = the canvas anchor the strip was saved with
 * (defaults: centre column, bottom row).
 */
export function framesFromStrip(rgba, W, H, frameW, count, cx = Math.floor(frameW / 2), base = H - 1) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const f = new Uint8ClampedArray(frameW * H * 4);
    for (let y = 0; y < H; y++) f.set(rgba.subarray((y * W + i * frameW) * 4, (y * W + (i + 1) * frameW) * 4), y * frameW * 4);
    const b = contentBounds(f, frameW, H);
    if (!b) { out.push({ rgba: new Uint8ClampedArray(4), w: 1, h: 1, ax: 0, by: 0 }); continue; }
    const c = crop(f, frameW, H, b);
    out.push({ rgba: c.rgba, w: c.w, h: c.h, ax: cx - b.x, by: base - b.y });
  }
  return out;
}

// ─── strip processing ──────────────────────────────────────────────────────────

/** Column ranges that contain something, separated by empty columns. */
function columnSegments(rgba, w, h) {
  const occ = new Array(w).fill(0);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (rgba[(y * w + x) * 4 + 3] >= 128) occ[x]++;
  const segs = [];
  let start = -1;
  for (let x = 0; x <= w; x++) {
    const on = x < w && occ[x] > 0;
    if (on && start < 0) start = x;
    if (!on && start >= 0) {
      let mass = 0;
      for (let k = start; k < x; k++) mass += occ[k];
      segs.push({ x0: start, x1: x - 1, mass });
      start = -1;
    }
  }
  return segs;
}

function mergeInto(a, b) {
  return { x0: Math.min(a.x0, b.x0), x1: Math.max(a.x1, b.x1), mass: a.mass + b.mass };
}

/**
 * Split a clean strip into `count` column ranges.
 * Empty-column gaps first; tiny bits (sparks, dust) join the nearest pose; when the pose count still
 * doesn't match, fall back to equal slices of the whole width.
 */
export function splitColumns(rgba, w, h, count) {
  let segs = columnSegments(rgba, w, h);
  if (!segs.length) return { ranges: [], method: "empty" };
  const maxMass = Math.max(...segs.map(s => s.mass));
  // tiny bits join the nearest real pose
  for (let changed = true; changed && segs.length > 1;) {
    changed = false;
    const i = segs.findIndex(s => s.mass < maxMass * 0.06);
    if (i >= 0) {
      const gl = i > 0 ? segs[i].x0 - segs[i - 1].x1 : Infinity;
      const gr = i < segs.length - 1 ? segs[i + 1].x0 - segs[i].x1 : Infinity;
      const j = gl <= gr ? i - 1 : i + 1;
      const m = mergeInto(segs[i], segs[j]);
      segs.splice(Math.min(i, j), 2, m);
      changed = true;
    }
  }
  // too many: merge the smallest piece into its closer neighbour
  while (segs.length > count) {
    let i = 0;
    for (let k = 1; k < segs.length; k++) if (segs[k].mass < segs[i].mass) i = k;
    const gl = i > 0 ? segs[i].x0 - segs[i - 1].x1 : Infinity;
    const gr = i < segs.length - 1 ? segs[i + 1].x0 - segs[i].x1 : Infinity;
    const j = gl <= gr ? i - 1 : i + 1;
    segs.splice(Math.min(i, j), 2, mergeInto(segs[i], segs[j]));
  }
  if (segs.length === count) {
    const widths = segs.map(s => s.x1 - s.x0 + 1).sort((a, b) => a - b);
    const med = widths[widths.length >> 1];
    if (widths.at(-1) <= med * 2.2) return { ranges: segs.map(s => [s.x0, s.x1]), method: "gaps" };
  }
  // equal slices over the whole width
  const ranges = [];
  for (let i = 0; i < count; i++) ranges.push([Math.round(i * w / count), Math.round((i + 1) * w / count) - 1]);
  return { ranges, method: "equal" };
}

/** Background colour of a raw picture: most common border colour (coarse buckets). */
function rawBackground(rgba, W, H) {
  const freq = new Map();
  const add = i => { const k = ((rgba[i] >> 4) << 8) | ((rgba[i + 1] >> 4) << 4) | (rgba[i + 2] >> 4); freq.set(k, (freq.get(k) || 0) + 1); };
  for (let x = 0; x < W; x += 2) { add(x * 4); add(((H - 1) * W + x) * 4); }
  for (let y = 0; y < H; y += 2) { add(y * W * 4); add((y * W + W - 1) * 4); }
  let key = 0, n = 0;
  for (const [k, c] of freq) if (c > n) { n = c; key = k; }
  return [((key >> 8) & 15) * 16 + 8, ((key >> 4) & 15) * 16 + 8, (key & 15) * 16 + 8];
}

function isBg(rgba, i, bg, t2) {
  if (rgba[i + 3] < 128) return true;
  const dr = rgba[i] - bg[0], dg = rgba[i + 1] - bg[1], db = rgba[i + 2] - bg[2];
  return dr * dr + dg * dg + db * db <= t2;
}

/** Rough content height of a raw picture (solid background assumed) — used to guess the pixel size. */
export function rawContentHeight(rgba, W, H, tolerance = 48) {
  const bg = rawBackground(rgba, W, H), t2 = tolerance * tolerance * 3;
  let top = -1, bottom = -1;
  for (let y = 0; y < H; y++) {
    let hits = 0;
    for (let x = 0; x < W; x += 2) if (!isBg(rgba, (y * W + x) * 4, bg, t2)) hits++;
    if (hits >= 2) { if (top < 0) top = y; bottom = y; }
  }
  return top < 0 ? 0 : bottom - top + 1;
}

/**
 * One AI picture with `count` poses in a row → `count` frames.
 * opts: { count, rows, cols (grid layout, default one row), palette (hex[]), colors,
 *         refHeight (character height in pixels we expect, e.g. the concept's), matchHeight (default true:
 *         scale to refHeight when the AI drew another pixel size), pixelSize ("auto" | number), bgTolerance, orphans }
 * returns { frames, grid, split, warnings, palette }
 *
 * Each pose in an AI strip is usually drawn on its own pixel grid (the grids of neighbouring poses
 * don't line up), so the original picture is split into poses FIRST, and every pose gets its own grid
 * offset with one shared pixel size.
 */
export function processStrip(raw, W, H, opts = {}) {
  const count = Math.max(1, Math.round(opts.count || 1));
  const warnings = [];

  // 1. split the original picture into poses (background = most common border colour, or transparent)
  const bg = rawBackground(raw, W, H), t2 = 48 * 48 * 3;
  const mask = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) if (!isBg(raw, i * 4, bg, t2)) mask[i * 4 + 3] = 255;
  const rows = Math.max(1, Math.round(opts.rows || 1));
  const cols = Math.max(1, Math.round(opts.cols || count));
  let boxes = [], method = "gaps";
  const singleRow = () => {
    const sp = splitColumns(mask, W, H, count);
    return { boxes: sp.ranges.map(([x0, x1]) => ({ x0, x1, y0: 0, y1: H - 1 })), method: sp.method };
  };
  if (rows === 1) ({ boxes, method } = singleRow());
  else {
    // rows first (split the transposed mask), then the poses inside each row
    const maskT = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) maskT[(x * H + y) * 4 + 3] = mask[(y * W + x) * 4 + 3];
    const rs = splitColumns(maskT, H, W, rows);
    if (rs.method !== "gaps") {
      // the model may have drawn one row anyway
      const one = singleRow();
      if (one.method === "gaps") { boxes = one.boxes; method = "gaps"; warnings.push("模型画成了一排，按一排切的"); }
      else method = "equal";
    }
    if (!boxes.length) {
      rs.ranges.forEach(([y0, y1], r) => {
        const n = Math.min(cols, count - r * cols);
        if (n <= 0) return;
        const band = crop(mask, W, H, { x: 0, y: y0, w: W, h: y1 - y0 + 1 });
        const cs = splitColumns(band.rgba, band.w, band.h, n);
        if (cs.method !== "gaps") method = "equal";
        for (const [x0, x1] of cs.ranges) boxes.push({ x0, x1, y0, y1 });
      });
    }
  }
  const split = { ranges: boxes.map(b => [b.x0, b.x1]), boxes, method, rows, cols };
  if (!boxes.length) return { frames: [], grid: { found: false }, split, warnings: ["图里没找到人物"], palette: [] };
  if (method === "equal" && count > 1) warnings.push("帧之间没有明显的空隙，是按等分切开的，请看一下每帧切得对不对");
  if (boxes.length !== count) warnings.push(`要 ${count} 帧，切出来 ${boxes.length} 帧`);
  const regions = boxes.map(({ x0, x1, y0, y1 }) => {
    const m = 6, a = Math.max(0, x0 - m), b = Math.min(W - 1, x1 + m), c = Math.max(0, y0 - m), d = Math.min(H - 1, y1 + m);
    return crop(raw, W, H, { x: a, y: c, w: b - a + 1, h: d - c + 1 });
  });
  // content height of each pose in the original picture
  const poseHeights = boxes.map(({ x0, x1, y0, y1 }) => {
    let top = -1, bottom = -1;
    for (let y = y0; y <= y1; y++) {
      let hit = false;
      for (let x = x0; x <= x1 && !hit; x++) if (mask[(y * W + x) * 4 + 3]) hit = true;
      if (hit) { if (top < 0) top = y; bottom = y; }
    }
    return top < 0 ? 0 : bottom - top + 1;
  });

  // 2. one pixel size for the whole strip (median over the poses). AI pixels are often uneven, so when the
  //    regular grid is not found, use the most common run length of one colour
  const cutBg = r => {
    const c = r.rgba.slice();
    for (let i = 0; i < c.length; i += 4) if (isBg(c, i, bg, t2)) c[i + 3] = 0;
    return c;
  };
  let p = Number(opts.pixelSize) > 0 ? Number(opts.pixelSize) : 0;
  let found = p > 0, fromHeight = false;
  if (!p) {
    const ps = regions.map(r => {
      const g = detectGrid(r.rgba, r.w, r.h);
      return g.found ? g.pitchX : estimatePitchByRuns(cutBg(r), r.w, r.h);
    }).filter(v => v >= 2).sort((a, b) => a - b);
    if (ps.length) { p = ps[ps.length >> 1]; found = true; }
    else {
      const ch = rawContentHeight(raw, W, H);
      fromHeight = true;
      if (opts.refHeight > 0 && ch > 0) {
        p = Math.max(1.5, ch / opts.refHeight);
        warnings.push(`没找到像素格子，按定稿高度估了一个像素大小（约 ${p.toFixed(1)}）`);
      } else {
        p = Math.max(1.5, H / 64);
        warnings.push("没找到像素格子，按默认大小整理的");
      }
    }
  }
  // every pose at the AI's own pixel size, cell borders moved onto the real colour edges
  const perFrame = [];
  const cells = regions.map(r => {
    const c = sampleGrid(r.rgba, r.w, r.h, { pixelSize: p });
    perFrame.push({ offsetX: c.grid.offsetX, offsetY: c.grid.offsetY, found: c.grid.found });
    removeBackground(c.rgba, c.w, c.h, { mode: "auto", tolerance: opts.bgTolerance ?? 40 });
    return { rgba: c.rgba, w: c.w, h: c.h };
  });
  // keep the character the size of the concept / direction picture. The AI often draws another pixel size:
  // scale the clean frames (resampling the AI picture at a size that is not its own turns it to mush)
  if (!(Number(opts.pixelSize) > 0) && !fromHeight && opts.refHeight > 0 && opts.matchHeight !== false) {
    const stand = Math.max(poseHeights[0] || 0, poseHeights[1] || 0);   // first poses stand upright in every default action
    if (stand > 0) {
      const scale = opts.refHeight / (stand / p);
      if (Math.abs(scale - 1) > 0.05) {   // a character that changes size when it turns looks wrong in game
        warnings.push(`AI 画的像素比定稿${scale > 1 ? "粗" : "细"}，已缩放到定稿的大小`);
        for (const c of cells) Object.assign(c, resizeNearest(c.rgba, c.w, c.h, scale));
      }
    }
  }

  // 3. one palette for all poses
  let pal = null;
  if (Array.isArray(opts.palette) && opts.palette.length) pal = opts.palette.map(hexToRgb);
  else {
    let n = 0;
    for (const c of cells) n += c.rgba.length;
    const all = new Uint8ClampedArray(n);
    let o = 0;
    for (const c of cells) { all.set(c.rgba, o); o += c.rgba.length; }
    pal = mergeSimilarColors(all, opts.merge ?? 24);
    if (opts.colors > 0 && pal.length > opts.colors) {
      const cols = [];
      for (let i = 0; i < all.length; i += 4) if (all[i + 3] >= 128) cols.push([all[i], all[i + 1], all[i + 2]]);
      pal = quantizeColors(cols, opts.colors);
    }
  }
  const used = new Set();
  const frames = cells.map(c => {
    if (pal?.length) mapToPalette(c.rgba, pal);
    else for (let i = 3; i < c.rgba.length; i += 4) c.rgba[i] = c.rgba[i] >= 128 ? 255 : 0;
    if (opts.orphans !== false) cleanOrphans(c.rgba, c.w, c.h);
    for (let i = 0; i < c.rgba.length; i += 4) if (c.rgba[i + 3] >= 128) used.add(rgbToHex([c.rgba[i], c.rgba[i + 1], c.rgba[i + 2]]));
    return frameFromRegion(c.rgba, c.w, c.h);
  });

  const empty = frames.filter(f => !f).length;
  if (empty) warnings.push(`有 ${empty} 帧是空的`);
  const real = frames.filter(Boolean);
  if (opts.refHeight > 0 && real.length && opts.matchHeight === false) {
    const hs = real.map(f => f.by + 1).sort((a, b) => a - b);
    const med = hs[hs.length >> 1];
    const ratio = med / opts.refHeight;
    if (ratio > 1.3 || ratio < 0.7) warnings.push(`人物高度是定稿的 ${Math.round(ratio * 100)}%（${med} / ${opts.refHeight} 像素），大小和定稿对不上`);
  }
  return {
    frames: frames.map(f => f || { rgba: new Uint8ClampedArray(4), w: 1, h: 1, ax: 0, by: 0 }),
    grid: { found, pitchX: p, pitchY: p, perFrame },
    split: { ...split, level: "original" },
    warnings,
    palette: [...used]
  };
}

// ─── walking by steps (站立 + 两步) ─────────────────────────────────────────────
// Image models can't keep one character steady over a whole sheet of poses, but they draw ONE step from the
// standing picture well. A walk is then: step A, stand, step B, stand (the stand frame is the direction picture
// itself). Each step comes back at the standing picture's scale with the standing head pasted on, so the head and
// armour never change; the body goes one pixel down on the steps.

export const STEP_FRAMES = 4;
/**
 * How an action is made: "strip" (the AI draws all frames in one picture), "steps" (stand + two steps, one request
 * each) or "breathe" (made from the standing picture by the tool, no request). Nothing set: walk → steps,
 * idle → breathe, the rest → strip (work saved before 12-07 only had `steps`).
 */
export function actionMake(a) {
  if (!a) return "strip";
  if (a.make === "strip" || a.make === "steps" || a.make === "breathe") return a.make;
  if (a.steps !== undefined) return a.steps ? "steps" : "strip";
  if (a.id === "walk") return "steps";
  if (a.id === "idle") return "breathe";
  return "strip";
}
export const isStepsAction = a => actionMake(a) === "steps";
/**
 * The weapon on an action: "hide" (not shown, e.g. dying), "hold" (held at a fixed angle) or "swing" (follows the
 * arm). Nothing set: death → hide, attacks → swing, the rest → hold.
 */
export function actionWeapon(a) {
  if (a && ["hide", "hold", "swing"].includes(a.weapon)) return a.weapon;
  const id = String(a?.id || "");
  if (/death|die|dead/i.test(id)) return "hide";
  if (/attack|melee|slash|strike|swing/i.test(id)) return "swing";
  return "hold";
}
export const BREATHE_FRAMES = 4;

/**
 * Idle breathing from the standing picture: the upper body (above the waist) sinks one pixel and comes back.
 * stand, stand + 1 px, stand + 1 px, stand — the same character in every frame, no request.
 */
export function breatheCycle(stand, { waist = 0.55 } = {}) {
  const cut = Math.max(1, Math.round((stand.by + 1) * (1 - waist)));   // rows above this move
  const down = cloneFrame(stand);
  for (let y = Math.min(cut, stand.h - 1); y >= 1; y--) down.rgba.copyWithin(y * stand.w * 4, (y - 1) * stand.w * 4, y * stand.w * 4);
  down.rgba.fill(0, 0, stand.w * 4);
  return [cloneFrame(stand), down, cloneFrame(down), cloneFrame(stand)];
}

const STEP_FACING = { right: "RIGHT", left: "LEFT", down_right: "bottom-right", down_left: "bottom-left", up_right: "top-right", up_left: "top-left" };
// sides of the PICTURE, not the character's own left / right (models mix those up and turn the character around)
const STEP_CLEAN = " No grid lines between the pixels, no drop shadow under the feet.";
const stepFront = side => "Keep the FRONT VIEW exactly as in the reference: we see the face and the chest — do NOT turn the character around. " +
  `The leg on the ${side} side of the picture steps forward toward the viewer: its foot is planted LOWER in the picture, knee slightly bent. ` +
  `The leg on the ${side === "LEFT" ? "RIGHT" : "LEFT"} side of the picture is behind with its heel lifted, so that foot is drawn HIGHER and partly hidden. ` +
  "The two legs are clearly separate and at clearly different heights. The arms swing slightly, opposite to the legs." + STEP_CLEAN;
const stepBack = side => "Keep the BACK VIEW exactly as in the reference: we see the back of the head and the back, the face is NOT visible — do NOT turn the character around. " +
  `Walking away from the viewer: the leg on the ${side} side of the picture steps forward, away from us: its foot is drawn HIGHER in the picture and partly hidden. ` +
  `The leg on the ${side === "LEFT" ? "RIGHT" : "LEFT"} side of the picture is behind, closer to us, heel lifted and the sole showing, its foot drawn LOWER. ` +
  "The two legs are clearly separate and at clearly different heights. The arms swing slightly, opposite to the legs." + STEP_CLEAN;
const stepSide = (facing, near) => `Keep the view exactly as in the reference, facing ${facing} — do NOT turn the character toward the viewer. ` +
  `Walking toward the ${facing}, contact pose: the ${near ? "NEAR" : "FAR"} leg (${near ? "closer to the viewer" : "further from the viewer, partly hidden"}) ` +
  `is stretched FORWARD toward the ${facing} with its heel touching the ground, the ${near ? "FAR" : "NEAR"} leg is stretched BACK with only its toes touching the ground — ` +
  `the legs form a clear upside-down V with a wide gap between the feet. The ${near ? "near" : "far"} arm swings back, the other arm swings forward.` + STEP_CLEAN;

// side views: the leg that swings forward between two steps (without it the walk looks like stepping in place:
// from the side both steps have the same outline)
const stepPass = (facing, support) => `Keep the view exactly as in the reference, facing ${facing} — do NOT turn the character toward the viewer. ` +
  `Walking toward the ${facing}, passing pose: the ${support} leg is straight under the body carrying the weight, its foot flat on the ground; ` +
  `the ${support === "NEAR" ? "FAR" : "NEAR"} leg is lifted with the knee clearly bent and its foot off the ground, swinging forward past the standing leg. ` +
  "The body is upright, the arms are close to the body in mid-swing, the cape flows behind as in a walk." + STEP_CLEAN;

/**
 * The poses AI draws for a walk in direction d, in order: { legs, pass, guide }.
 * Front / back: two steps (the walk is step, stand, step, stand). Side and diagonal views: step, passing,
 * step, passing (each its own request). Pure side views draw the passing poses from a leg guide (walkGuide):
 * left to itself the AI draws them almost standing, while it draws good wide steps on its own.
 */
export function stepPoses(d) {
  if (d === "down") return [{ legs: stepFront("RIGHT"), pass: false }, { legs: stepFront("LEFT"), pass: false }];
  if (d === "up") return [{ legs: stepBack("LEFT"), pass: false }, { legs: stepBack("RIGHT"), pass: false }];
  const f = STEP_FACING[d] || "RIGHT", g = d === "right" || d === "left";
  return [{ legs: stepSide(f, true), pass: false }, { legs: stepPass(f, "NEAR"), pass: true, guide: g }, { legs: stepSide(f, false), pass: false }, { legs: stepPass(f, "FAR"), pass: true, guide: g }];
}
/** what the legs do in each pose (English, for the {legs} slot of the step prompt) */
export const stepLegs = d => stepPoses(d).map(p => p.legs);
/** the body goes one pixel down on a step, not on a passing pose (4 pictures: step, passing, step, passing) */
export const stepBob = (i, n) => (n === 4 && i % 2 === 1 ? 0 : 1);
// ─── side walk with a leg guide ────────────────────────────────────────────────
// Poses the AI makes up don't line up into a walk (the feet jump around). For side views the program works out
// where both legs are in every frame of a standard walk (the standing foot slides back evenly, the other one
// swings forward) and draws them as coloured lines over the standing picture: red = near leg, blue = far leg.
// The AI only redraws the legs along the lines.

export const GUIDE_NEAR = [255, 0, 0], GUIDE_FAR = [0, 90, 255];
export const guidedWalk = d => d === "right" || d === "left";
/** foot positions per frame, in leg lengths from the hip: { near: [x, lift], far: [x, lift] } (x forward) */
export const WALK_GUIDE = [
  { near: [0.4, 0], far: [-0.4, 0] },     // step: near leg forward
  { near: [0, 0], far: [0.05, 0.3] },     // passing: near leg under the body, far leg lifted, swinging forward
  { near: [-0.4, 0], far: [0.4, 0] },     // step: far leg forward
  { near: [0.05, 0.3], far: [0, 0] }      // passing: far leg under the body, near leg lifted
];

function drawLine(img, w, h, x0, y0, x1, y1, c, t = 1) {
  const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2));
  for (let k = 0; k <= n; k++) {
    const x = x0 + (x1 - x0) * k / n, y = y0 + (y1 - y0) * k / n;
    for (let dy = 0; dy < t; dy++) for (let dx = 0; dx < t; dx++) {
      const px = Math.round(x - (t - 1) / 2 + dx), py = Math.round(y - (t - 1) / 2 + dy);
      if (px >= 0 && py >= 0 && px < w && py < h) img.set([...c, 255], (py * w + px) * 4);
    }
  }
}

/**
 * The guide picture for frame i of a side walk: the standing frame with its legs cleared and the two legs of
 * WALK_GUIDE[i] drawn as lines (thigh + shin with the knee bent forward, a short foot). Facing left = mirrored.
 * hipFrac: leg length as a share of the height (big-headed characters ~0.3). Returns { rgba, w, h }.
 */
export function walkGuide(stand, d, i, { hipFrac = 0.3, margin = 6 } = {}) {
  const f = d === "left" ? mirrorFrame(stand) : stand;
  const cv = canvasFor([f], margin), p = placeFrame(f, cv), img = p.rgba, w = p.w, h = p.h;
  const ground = cv.base, L = Math.max(4, Math.round((f.by + 1) * hipFrac)), hipX = cv.cx + 0.5, hipY0 = ground - L;
  // clear the legs: below the hips, from a little behind the body centre to well in front of it
  for (let y = hipY0 + 1; y <= ground; y++) for (let x = Math.round(hipX - L * 0.35); x <= Math.round(hipX + L * 0.55); x++) if (x >= 0 && x < w) img.fill(0, (y * w + x) * 4, (y * w + x) * 4 + 4);
  const pose = WALK_GUIDE[i % WALK_GUIDE.length];
  // the hips go down when both feet are on the ground far apart
  const reach = Math.max(Math.abs(pose.near[0]), Math.abs(pose.far[0]));
  const hipY = ground - L * Math.sqrt(Math.max(0.5, 1 - reach * reach)) + 0.3;
  const t = Math.max(2, Math.round(L / 7));
  const leg = ([fx, lift], c) => {
    const ax = hipX + fx * L, ay = ground - lift * L;
    const dx = ax - hipX, dy = ay - hipY, dist = Math.min(Math.hypot(dx, dy), L * 0.999), half = L / 2;
    const bend = Math.sqrt(Math.max(0, half * half - (dist / 2) * (dist / 2)));
    const mx = hipX + dx / 2, my = hipY + dy / 2, nx = -dy / Math.hypot(dx, dy || 1e-6), ny = dx / Math.hypot(dx, dy || 1e-6);
    const sgn = nx >= 0 ? 1 : -1;                     // knee forward
    const kx = mx + sgn * nx * bend, ky = my + sgn * ny * bend;
    drawLine(img, w, h, hipX, hipY, kx, ky, c, t);
    drawLine(img, w, h, kx, ky, ax, ay, c, t);
    drawLine(img, w, h, ax, ay, ax + L * 0.22, ay - (lift ? L * 0.08 : 0), c, t);   // foot, toes forward
  };
  leg(pose.far, GUIDE_FAR);
  leg(pose.near, GUIDE_NEAR);
  if (d === "left") { const m = mirrorFrame({ rgba: img, w, h, ax: cv.cx, by: cv.base }); return { rgba: m.rgba, w, h }; }
  return { rgba: img, w, h };
}

/** the prompt of a guided frame: picture 1 = guide, picture 2 = the standing character */
export function guidePrompt({ view, height, bg = "", note = "" }) {
  return `${view}. The FIRST picture is a pose guide: the character from the SECOND picture with its legs replaced by coloured lines — ` +
    "the RED line is the leg nearer to the viewer, the BLUE line is the far leg; the short end of each line is the foot, toes pointing forward. " +
    "Redraw the first picture as a finished pixel art game sprite of this character: keep the head, body, arms and cape exactly as they are; " +
    "draw the character's real legs, armor and boots exactly along the coloured lines — same positions, same knee bends, the lifted foot off the ground — the far leg a little darker. " +
    `No coloured lines left, nothing else changed, about ${height} art pixels tall, the same pixel size and palette. ${NO_EXTRA_ITEMS} ` +
    `Large hard square pixels, no anti-aliasing, no blur. No glow, no shadow, no text. ${bg} ${note}`.trim();
}

/** names of the pictures of a walk, for messages and buttons */
export const stepNames = n => (n === 4 ? ["迈步一", "收腿一", "迈步二", "收腿二"] : ["第一步", "第二步"]);

/** above this a step is drawn wrong (another view, another character): its upper body doesn't match at all */
export const STEP_BAD = 0.45;

const opaqueAt = (f, x, y) => x >= 0 && y >= 0 && x < f.w && y < f.h && f.rgba[(y * f.w + x) * 4 + 3] >= 128;
/** share of differing pixels between rows y0..y1 of A and B placed so that A (x, y) ↔ B (x − ox, y − oy) */
function rowsMismatch(A, B, ox, oy, y0, y1) {
  let bad = 0, n = 0;
  for (let y = y0; y < y1; y++) for (let x = -6; x < A.w + 6; x++) {
    const a = opaqueAt(A, x, y), b = opaqueAt(B, x - ox, y - oy);
    if (!a && !b) continue;
    n++;
    if (a !== b) { bad++; continue; }
    const i = (y * A.w + x) * 4, j = ((y - oy) * B.w + x - ox) * 4;
    bad += Math.min(1, (Math.abs(A.rgba[i] - B.rgba[j]) + Math.abs(A.rgba[i + 1] - B.rgba[j + 1]) + Math.abs(A.rgba[i + 2] - B.rgba[j + 2])) / 150);
  }
  return n ? bad / n : 1;
}
/** where B's upper body lines up with A's (tops and anchors first, then ± r pixels) */
function upperOffset(A, B, rows, r = 3) {
  let best = { e: 2, ox: A.ax - B.ax, oy: 0 };
  const ox0 = A.ax - B.ax;
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const e = rowsMismatch(A, B, ox0 + dx, dy, 0, rows);
    if (e < best.e) best = { e, ox: ox0 + dx, oy: dy };
  }
  return best;
}

/**
 * One walking step from its own AI picture (raw W×H), fitted to the standing frame `stand`:
 * cleaned at a pixel size that gives the upper body the standing frame's size, the standing head pasted on
 * (lock), anchored so the head stays where it is in the standing frame, `bob` pixels lower.
 * opts: palette / colors (as processStrip), lock (default true), bob (default 1).
 * Returns { frame, warnings, scale, seam, match } (match: 0 = upper body identical … 1 = nothing alike).
 */
export function stepFrame(raw, W, H, stand, opts = {}) {
  const { lock = true, bob = 1 } = opts;
  const base = { count: 1, rows: 1, cols: 1, palette: opts.palette, colors: opts.colors ?? (opts.palette ? 0 : 16), matchHeight: false };
  const rows = Math.max(4, Math.round((stand.by + 1) * 0.45));
  let r = processStrip(raw, W, H, base);
  let B = r.frames[0];
  if (!B || B.w < 2) throw new Error("图里没找到人物");
  // the AI draws at its own size: measure it on the upper body (the legs move, the head doesn't)
  let best = { e: 2, s: 1 };
  for (let s = 0.8; s <= 1.261; s += 0.02) {
    const o = upperOffset(stand, scaleFrame(B, 1 / s), rows);
    if (o.e < best.e - 1e-9) best = { ...o, s };
  }
  if (Math.abs(best.s - 1) > 0.03 && r.grid.pitchX > 0) {
    r = processStrip(raw, W, H, { ...base, pixelSize: r.grid.pitchX * best.s });
    B = r.frames[0];
  }
  const o = upperOffset(stand, B, rows, 4);
  const warnings = [...r.warnings];
  // drawn wrong: the upper body doesn't match, or the size search ran into its ends
  let bad = o.e > STEP_BAD || best.s < 0.81 || best.s > 1.25;
  if (!bad && o.e > 0.3) warnings.push("这一步的头和身体跟方向图有点不一样，看一下");
  const pad = 16, CW = B.w + pad * 2, CH = B.h + pad * 2, out = new Uint8ClampedArray(CW * CH * 4);
  for (let y = 0; y < B.h; y++) out.set(B.rgba.subarray(y * B.w * 4, (y + 1) * B.w * 4), ((y + pad) * CW + pad) * 4);
  let seam = 0;
  if (lock && !bad) {
    // cut where the two pictures agree most, between 30 % and 50 % of the height (around the neck / shoulders)
    let be = 2;
    for (let c = Math.round((stand.by + 1) * 0.3); c <= Math.round((stand.by + 1) * 0.5); c++) {
      const e = rowsMismatch(stand, B, o.ox, o.oy, c, c + 1);
      if (e < be) { be = e; seam = c; }
    }
    for (let y = 0; y < Math.min(CH, seam - o.oy + pad); y++) out.fill(0, y * CW * 4, (y + 1) * CW * 4);
    for (let y = 0; y < seam; y++) for (let x = 0; x < stand.w; x++) {
      const tx = x - o.ox + pad, ty = y - o.oy + pad, s = (y * stand.w + x) * 4;
      if (tx < 0 || ty < 0 || tx >= CW || ty >= CH || stand.rgba[s + 3] < 128) continue;
      out.set(stand.rgba.subarray(s, s + 4), (ty * CW + tx) * 4);
    }
  }
  // the head stays where it is in the standing frame (bob pixels lower); AI legs are often longer or shorter,
  // so the part below the waist is squashed / stretched until the lowest foot stands on the ground
  const ground = stand.by - o.oy + pad - bob;
  let lowest = -1;
  for (let y = CH - 1; y >= 0 && lowest < 0; y--) for (let x = 0; x < CW; x++) if (out[(y * CW + x) * 4 + 3] >= 128) { lowest = y; break; }
  let legs = 1;
  if (lowest >= 0 && lowest !== ground) {
    const r0 = Math.max(lock && !bad ? seam - o.oy + pad : 0, ground - Math.round((stand.by + 1) * 0.45));
    if (lowest > r0 && ground > r0) {
      legs = (ground - r0) / (lowest - r0);
      const src = out.slice();
      for (let y = r0; y < CH; y++) {
        if (y > ground) { out.fill(0, y * CW * 4, (y + 1) * CW * 4); continue; }
        const sy = Math.min(CH - 1, r0 + Math.round((y - r0) / legs));
        out.set(src.subarray(sy * CW * 4, (sy + 1) * CW * 4), y * CW * 4);
      }
    }
  }
  if (!bad && (legs < 0.7 || legs > 1.35)) { bad = true; }
  const b = contentBounds(out, CW, CH);
  if (!b) throw new Error("图里没找到人物");
  const c = crop(out, CW, CH, b);
  const frame = { rgba: c.rgba, w: c.w, h: c.h, ax: stand.ax - o.ox + pad - b.x, by: ground - b.y };
  return { frame, warnings, scale: best.s, seam, match: o.e, bad, legs };
}

/** the walk: step A, stand, step B, stand */
export function stepCycle(a, b, stand) {
  return [a, cloneFrame(stand), b, cloneFrame(stand)];
}

/**
 * The walk from the stepFrame results: 2 pictures → step, stand, step, stand; 4 → step, passing, step, passing.
 * A picture drawn wrong is replaced by the standing picture (and said so).
 */
export function stepWalk(steps, stand) {
  const warnings = [], badNames = [], names = stepNames(steps.length);
  const fr = steps.map((st, i) => {
    if (!st.bad) { warnings.push(...st.warnings); return st.frame; }
    badNames.push(names[i]);
    return cloneFrame(stand);
  });
  // first, so the grid (which shows one line) says it
  if (badNames.length) warnings.unshift(`${badNames.join("和")}AI ${badNames.length > 1 ? "都" : ""}画错了（不像方向图，可能转成了别的朝向），先用站立图顶上；点开格子${badNames.map(n => `「重画${n}」`).join("")}`);
  return { frames: fr.length === 4 ? fr : stepCycle(fr[0], fr[1], stand), warnings: [...new Set(warnings)], bad: steps.map(st => Boolean(st.bad)) };
}

/** Colours used by a picture (hex list) — the character's palette. */
export function paletteOf(rgba) {
  const used = new Map();
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] < 128) continue;
    const k = rgbToHex([rgba[i], rgba[i + 1], rgba[i + 2]]);
    used.set(k, (used.get(k) || 0) + 1);
  }
  return [...used.entries()].sort((a, b) => b[1] - a[1]).map(e => e[0]);
}

/** ASCII id for an animation: walk_down … */
export const animId = (actionId, dir) => `${String(actionId).replace(/[^A-Za-z0-9_]+/g, "_").toLowerCase() || "act"}_${dir}`;
