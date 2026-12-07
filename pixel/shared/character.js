/**
 * Character animation helpers — pure functions on RGBA arrays (browser + Node, no node: modules).
 *
 *   processStrip(raw, W, H, opts)   one AI picture with N poses in a row → N clean frames
 *   placeFrame / canvasFor          put frames on one shared canvas: feet on the bottom row, body centred
 *   mirrorFrame                     left ← right
 *   buildPrompt                     prompt templates (English, sent to the model)
 *
 * A frame is { rgba, w, h, ax, by }: the picture cropped to its content, ax = body centre column,
 * by = feet row (baseline). Placing a frame puts ax in the canvas centre and by on the bottom row.
 */
import {
  detectGrid, sampleCells, removeBackground, quantizeColors, mapToPalette, cleanOrphans, mergeSimilarColors,
  contentBounds, crop
} from "./pixelize.js";
import { hexToRgb, rgbToHex } from "./palettes.js";

// ─── defaults ──────────────────────────────────────────────────────────────────

export const DIRECTIONS = {
  down: { name: "下（正面）", prompt: "facing the viewer (front view, walking down the screen)" },
  up: { name: "上（背面）", prompt: "facing away from the viewer (back view, walking up the screen)" },
  left: { name: "左", prompt: "facing left (side view)" },
  right: { name: "右", prompt: "facing right (side view)" },
  down_right: { name: "右下", prompt: "facing down-right (3/4 front view)" },
  down_left: { name: "左下", prompt: "facing down-left (3/4 front view)" },
  up_right: { name: "右上", prompt: "facing up-right (3/4 back view)" },
  up_left: { name: "左上", prompt: "facing up-left (3/4 back view)" }
};

export const DIRECTION_SETS = {
  1: ["right"],
  4: ["down", "up", "left", "right"],
  8: ["down", "down_right", "right", "up_right", "up", "up_left", "left", "down_left"]
};

/** which direction is drawn by mirroring which (only used when "左右用镜像" is on) */
export const MIRROR_OF = { left: "right", up_left: "up_right", down_left: "down_right" };

export const DEFAULT_ACTIONS = [
  { id: "walk", name: "移动", frames: 6, fps: 10, loop: true, prompt: "a walking cycle: legs alternate, arms swing, body bobs slightly" },
  { id: "attack", name: "攻击", frames: 6, fps: 12, loop: false, prompt: "a melee attack: wind up, strike forward, follow through, return to stance" },
  { id: "death", name: "死亡", frames: 6, fps: 10, loop: false, prompt: "a death animation: gets hit, staggers, falls down and lies still on the ground in the last frame" },
  { id: "idle", name: "待机", frames: 4, fps: 6, loop: true, prompt: "an idle breathing loop: standing still, subtle up-and-down breathing motion" }
];

export const DEFAULT_PROMPTS = {
  directions:
    "Pixel art character turnaround sheet of the SAME character as the reference image. {count} directions side by side in ONE horizontal row, left to right: {list}. " +
    "Identical character in every view: same size, same proportions, same outfit and colors, full body, feet on the same baseline. " +
    "Evenly spaced with clear empty gaps between the views. Large hard square pixels, no anti-aliasing, no blur, limited palette like the reference. " +
    "Plain {bg} background. No text, no labels, no grid lines, no shadows. {note}",
  strip:
    "Pixel art sprite sheet: {count} frames of the SAME character as the reference image doing {action}. The character is {direction} in every frame. " +
    "All {count} frames in ONE horizontal row, left to right in time order, evenly spaced with clear empty gaps between frames. " +
    "Same character size and the same pixel size in every frame, feet on the same baseline, same outfit and colors as the reference. " +
    "Large hard square pixels, no anti-aliasing, no blur, no motion blur. Plain {bg} background. No text, no labels, no frame borders, no grid lines. {note}"
};

export const BACKGROUNDS = { magenta: "solid flat magenta (#FF00FF)", green: "solid flat green (#00FF00)", white: "solid flat white" };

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
 * opts: { count, palette (hex[]), colors, refHeight (frame height in pixels we expect, e.g. the
 *         concept's), pixelSize ("auto" | number), bgTolerance, orphans }
 * returns { frames, grid, split, warnings, palette }
 *
 * Each pose in an AI strip is usually drawn on its own pixel grid (the grids of neighbouring poses
 * don't line up), so the original picture is split into poses FIRST, and every pose gets its own grid
 * offset with one shared pixel size.
 */
export function processStrip(raw, W, H, opts = {}) {
  const count = Math.max(1, Math.round(opts.count || 1));
  const warnings = [];

  // 1. split the original picture into poses (background = most common border colour)
  const bg = rawBackground(raw, W, H), t2 = 48 * 48 * 3;
  const mask = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) if (!isBg(raw, i * 4, bg, t2)) mask[i * 4 + 3] = 255;
  const split = splitColumns(mask, W, H, count);
  if (!split.ranges.length) return { frames: [], grid: { found: false }, split, warnings: ["图里没找到人物"], palette: [] };
  if (split.method === "equal" && count > 1) warnings.push("帧之间没有明显的空隙，是按等宽切开的，请看一下每帧切得对不对");
  const regions = split.ranges.map(([x0, x1]) => {
    const m = 6, a = Math.max(0, x0 - m), b = Math.min(W - 1, x1 + m);
    return crop(raw, W, H, { x: a, y: 0, w: b - a + 1, h: H });
  });

  // 2. one pixel size for the whole strip (median over the poses), each pose its own offset
  let p = Number(opts.pixelSize) > 0 ? Number(opts.pixelSize) : 0;
  let found = p > 0;
  if (!p) {
    const ps = regions.map(r => detectGrid(r.rgba, r.w, r.h)).filter(g => g.found).map(g => g.pitchX).sort((a, b) => a - b);
    if (ps.length) { p = ps[ps.length >> 1]; found = true; }
    else {
      const ch = rawContentHeight(raw, W, H);
      if (opts.refHeight > 0 && ch > 0) {
        p = Math.max(1.5, ch / opts.refHeight);
        warnings.push(`没找到像素格子，按定稿高度估了一个像素大小（约 ${p.toFixed(1)}）`);
      } else {
        p = Math.max(1.5, H / 64);
        warnings.push("没找到像素格子，按默认大小整理的");
      }
    }
  }
  const perFrame = [];
  const cells = regions.map(r => {
    const g = detectGrid(r.rgba, r.w, r.h, { minPitch: Math.max(1.5, p * 0.97), maxPitch: p * 1.03 + 0.01 });
    const grid = { pitchX: p, pitchY: p, offsetX: g.found ? g.offsetX % p : 0, offsetY: g.found ? g.offsetY % p : 0 };
    perFrame.push({ offsetX: grid.offsetX, offsetY: grid.offsetY, found: g.found });
    const c = sampleCells(r.rgba, r.w, r.h, grid);
    removeBackground(c.rgba, c.w, c.h, { mode: "auto", tolerance: opts.bgTolerance ?? 40 });
    return c;
  });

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
  if (opts.refHeight > 0 && real.length) {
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
