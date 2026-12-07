/**
 * Parts sheet → rig for 2D skeletal animation (side view, facing right). Pure functions on RGBA arrays
 * (browser + Node, no node: modules). Rig format and part names: rig-spec.md.
 *
 *   partsPrompt(opts)               the prompt: picture 1 = the standing picture; the model draws the same
 *                                   character's parts, one per cell of a fixed 4 × 3 grid (PARTS_GRID)
 *   refPicture(frame)               the standing picture as sent: white background, enlarged to ~512 px
 *   cutParts(raw, W, H, opts)       the AI picture → clean parts at the standing picture's pixel size
 *   buildRig(cut, refFrame)         parts → rig; positions fitted so the rest pose looks like the standing picture
 *   rigFromSheet(raw, W, H, opts)   both, plus a second pass for parts the AI drew at another size
 *   restFrame(rig)                  the rest pose (no rotation) as a frame { rgba, w, h, ax, by }
 *
 * The AI sheet is never trusted blindly: the cells are found from the blobs (not only from the picture size),
 * the pixel size is matched on the head, every part's place is fitted to the standing picture, and everything
 * odd is reported (missing / broken cells, extras, a poor rest-pose match).
 */
import {
  detectGrid, estimatePitchByRuns, sampleGrid, mapToPalette, mergeSimilarColors, cleanOrphans, contentBounds, crop
} from "./pixelize.js";
import { resizeNearest, paletteOf, bodyCenterX, DIRECTIONS } from "./character.js";
import { hexToRgb } from "./palettes.js";

// ─── parts ─────────────────────────────────────────────────────────────────────

/** standard parts (rig-spec.md): parent, z, Chinese name for messages */
export const PART_SPEC = Object.freeze({
  cape: { parent: "torso", z: 0, name: "披风" },
  arm_back_upper: { parent: "torso", z: 1, name: "远侧上臂" },
  arm_back_lower: { parent: "arm_back_upper", z: 2, name: "远侧前臂" },
  leg_back_upper: { parent: "torso", z: 3, name: "远侧大腿" },
  leg_back_lower: { parent: "leg_back_upper", z: 4, name: "远侧小腿" },
  torso: { parent: null, z: 5, name: "躯干" },
  leg_front_upper: { parent: "torso", z: 6, name: "近侧大腿" },
  leg_front_lower: { parent: "leg_front_upper", z: 7, name: "近侧小腿" },
  head: { parent: "torso", z: 8, name: "头" },
  arm_front_upper: { parent: "torso", z: 9, name: "近侧上臂" },
  arm_front_lower: { parent: "arm_front_upper", z: 10, name: "近侧前臂" }
});
export const PART_IDS = Object.keys(PART_SPEC);
export const WEAPON_Z = 8.5;
/**
 * The sheet layout: cells left to right, top row first (null = empty cell). One row per kind of part:
 * body / arms / legs — image models keep "the middle row is the four arm pieces" better than 12 mixed cells.
 */
export const PARTS_GRID = Object.freeze({
  cols: 4, rows: 3,
  cells: Object.freeze([
    "head", "torso", "cape", null,
    "arm_front_upper", "arm_front_lower", "arm_back_upper", "arm_back_lower",
    "leg_front_upper", "leg_front_lower", "leg_back_upper", "leg_back_lower"
  ])
});
/** picture size asked for (4 × 3 cells of about the same width and height) */
export const PARTS_SIZE = "1536x1024";
/** the near part each far part copies (far parts are hidden in the standing picture) */
export const FRONT_OF = Object.freeze({ arm_back_upper: "arm_front_upper", arm_back_lower: "arm_front_lower", leg_back_upper: "leg_front_upper", leg_back_lower: "leg_front_lower" });
const partName = id => PART_SPEC[id]?.name || id;

// ─── prompt ────────────────────────────────────────────────────────────────────

/**
 * Joint heights above the feet line as shares of the standing height, measured on the 16-bit knight
 * (a20261207_0795e561: hip 16.5, knee 8.5, shoulder 32.5, elbow 25.5, hand 19.5 of 54). Short chibi limbs:
 * image models draw "normal" long limbs when a part is drawn on its own, so the prompt says the lengths.
 */
export const DEFAULT_JOINTS = Object.freeze({ hip: 0.305, knee: 0.157, shoulder: 0.6, elbow: 0.472, hand: 0.361 });

/** limb lengths in art pixels (and shares of the height) from joint heights { hip, knee, shoulder, elbow, hand } */
export function limbLengths(height, joints = null) {
  const H = Math.max(1, height || 54);
  const j = joints && joints.hip > 0 && joints.knee > 0 ? joints : Object.fromEntries(Object.entries(DEFAULT_JOINTS).map(([k, v]) => [k, v * H]));
  const fist = Math.max(2, Math.round(H * 0.045));
  const out = {
    thigh: j.hip - j.knee, lowerLeg: j.knee, legs: j.hip,
    upperArm: j.shoulder - j.elbow, forearm: j.elbow - j.hand + fist
  };
  for (const k of Object.keys(out)) out[k] = Math.max(1, Math.round(out[k]));
  return { ...out, H };
}

const share = (n, H) => `${Math.max(1, Math.round(n / H * 100))} % of the character's height`;
const nearText = (id, L) => ({
  head: "HEAD with the hair and headgear, in profile facing right, cut off at the neck",
  torso: "TORSO alone: chest, belly and hips with the clothes and armor; no head, no arms, no legs, no cape",
  cape: "CAPE alone, hanging straight down, the whole cape (also the part the body hides); if the character has no cape, leave this cell empty",
  arm_front_upper: `NEAR UPPER ARM ONLY: from the shoulder down to the elbow and no further (about ${L.upperArm} art pixels, ${share(L.upperArm, L.H)}), hanging straight down; no forearm, no hand`,
  arm_front_lower: `NEAR FOREARM: it continues where the upper arm ends, from the elbow down to a closed fist (about ${L.forearm} art pixels with the fist), hanging straight down, the fist at the bottom`,
  leg_front_upper: `NEAR THIGH ONLY: from the hip down to the knee and no further (about ${L.thigh} art pixels, ${share(L.thigh, L.H)}), straight down; no lower leg, no foot`,
  leg_front_lower: `NEAR LOWER LEG: it continues where the thigh ends, from the knee down to the sole (about ${L.lowerLeg} art pixels with the foot), straight down, the foot at the bottom with the toes pointing right`
})[id];
const FAR_WORDS = { arm_back_upper: "FAR UPPER ARM ONLY", arm_back_lower: "FAR FOREARM with a closed fist", leg_back_upper: "FAR THIGH ONLY", leg_back_lower: "FAR LOWER LEG with the foot" };

/**
 * The prompt of one parts-sheet request. Picture 1 = the standing picture (refPicture). One picture back.
 * view: the view sentence (DIRECTIONS.right.prompt); height: the standing picture's height in art pixels;
 * joints: joint heights above the feet in art pixels (buildRig's `joints`, e.g. from an earlier sheet of the same
 * character) to say the limb lengths; without them DEFAULT_JOINTS (shares of the height) are used.
 */
export function partsPrompt({ view = DIRECTIONS.right.prompt, height = 0, bg = "", note = "", grid = PARTS_GRID, joints = null } = {}) {
  const { cols, rows, cells } = grid;
  const num = id => cells.indexOf(id) + 1;
  const L = limbLengths(height, joints);
  const text = id => {
    if (nearText(id, L)) return nearText(id, L);
    if (FAR_WORDS[id]) return `${FAR_WORDS[id]}: the same shape as cell ${num(FRONT_OF[id])}, slightly darker`;
    return id;
  };
  const rowName = r => (rows === 3 ? ["TOP ROW", "MIDDLE ROW", "BOTTOM ROW"][r] : `ROW ${r + 1}`);
  const lines = [];
  for (let r = 0; r < rows; r++) {
    const items = [];
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c, id = cells[i];
      items.push(`${i + 1}. ${id ? text(id) : "EMPTY: nothing, plain background"}`);
    }
    lines.push(`${rowName(r)}: ${items.join(" | ")}.`);
  }
  const tall = height > 0 ? `, about ${Math.round(height)} art pixels tall` : "";
  return (
    "Picture 1 shows one pixel art game character. Draw a PARTS SHEET of exactly this character for 2D cutout animation " +
    "(like the parts of a Spine rig): the same character taken apart into separate body parts, laid out flat, so a program " +
    "can cut them out and join them again at the joints. " +
    `LAYOUT: a grid of ${cols} columns and ${rows} rows, all cells the same size, exactly ONE part in the middle of each cell, ` +
    `in this order (left to right, top row first): ${lines.join(" ")} ` +
    `Every part is seen as in picture 1: ${view}. ` +
    "NEAR = the side closer to the viewer, FAR = the side further away. Every part is COMPLETE, also where picture 1 hides it " +
    "(behind the cape, the body or the other limb); joint ends (neck, shoulder, elbow, hip, knee) are rounded and a little longer, " +
    "so the parts overlap at the joints; nothing is cut off. " +
    `SAME pixel size, proportions and palette as picture 1: put back together, the parts make exactly the character in picture 1${tall}. ` +
    "The arms and legs are exactly as SHORT and as thin as in picture 1, not longer: thigh + lower leg together are only as long as " +
    `the legs in picture 1 (about ${L.legs} art pixels from the hips to the soles, ${share(L.legs, L.H)}), and the arm hangs ` +
    "from the shoulder only down to about the hips. Each limb is split at its joint: the upper piece stops at the elbow / knee, " +
    "the lower piece starts there. " +
    "Do NOT enlarge small parts to fill their cells: a forearm stays much smaller than the torso. " +
    "Wide empty gaps: no part touches another part or the edge of the picture. " +
    "No weapon, shield, tool or item at all, even if picture 1 shows one: the hands are empty fists. " +
    "Large hard square pixels, all the same size, no anti-aliasing, no blur. No glow, no shadow. " +
    `No text, no numbers, no labels, no grid lines, no cell borders. ${bg} ${note}`
  ).replace(/\s+/g, " ").trim();
}

/** The standing picture as sent to the model: white background, enlarged ×N to about `size` px. { rgba, w, h } */
export function refPicture(frame, { size = 512, margin = 4 } = {}) {
  const pw = frame.w + margin * 2, ph = frame.h + margin * 2;
  const s = Math.max(1, Math.round(size / Math.max(pw, ph)));
  const W = pw * s, H = ph * s, o = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const fx = Math.floor(x / s) - margin, fy = Math.floor(y / s) - margin, d = (y * W + x) * 4;
    let r = 255, g = 255, b = 255;
    if (fx >= 0 && fy >= 0 && fx < frame.w && fy < frame.h) {
      const i = (fy * frame.w + fx) * 4, a = frame.rgba[i + 3] / 255;
      r = frame.rgba[i] * a + 255 * (1 - a); g = frame.rgba[i + 1] * a + 255 * (1 - a); b = frame.rgba[i + 2] * a + 255 * (1 - a);
    }
    o[d] = r; o[d + 1] = g; o[d + 2] = b; o[d + 3] = 255;
  }
  return { rgba: o, w: W, h: H, scale: s };
}

// ─── sheet → blobs ─────────────────────────────────────────────────────────────

/** content mask: alpha for a transparent picture, otherwise flood-fill the border colour from the edges */
function sheetMask(raw, W, H) {
  const N = W * H, mask = new Uint8Array(N);
  let n = 0, clear = 0;
  const freq = new Map();
  const border = [];
  for (let x = 0; x < W; x++) { border.push(x); if (H > 1) border.push((H - 1) * W + x); }
  for (let y = 1; y < H - 1; y++) { border.push(y * W); if (W > 1) border.push(y * W + W - 1); }
  for (const p of border) {
    const i = p * 4;
    n++;
    if (raw[i + 3] < 128) { clear++; continue; }
    const k = ((raw[i] >> 4) << 8) | ((raw[i + 1] >> 4) << 4) | (raw[i + 2] >> 4);
    freq.set(k, (freq.get(k) || 0) + 1);
  }
  if (clear / Math.max(1, n) > 0.5 || !freq.size) {
    for (let p = 0; p < N; p++) mask[p] = raw[p * 4 + 3] >= 128 ? 1 : 0;
    return { mask, bg: null };
  }
  let key = -1, top = 0;
  for (const [k, c] of freq) if (c > top) { top = c; key = k; }
  let r = 0, g = 0, b = 0, m = 0;
  for (const p of border) {
    const i = p * 4;
    if (raw[i + 3] < 128) continue;
    if ((((raw[i] >> 4) << 8) | ((raw[i + 1] >> 4) << 4) | (raw[i + 2] >> 4)) !== key) continue;
    r += raw[i]; g += raw[i + 1]; b += raw[i + 2]; m++;
  }
  const bg = [r / m, g / m, b / m], t2 = 48 * 48 * 3;
  const near = p => {
    const i = p * 4;
    if (raw[i + 3] < 128) return true;
    const dr = raw[i] - bg[0], dg = raw[i + 1] - bg[1], db = raw[i + 2] - bg[2];
    return dr * dr + dg * dg + db * db <= t2;
  };
  const seen = new Uint8Array(N), stack = new Int32Array(N);
  let sp = 0;
  const push = p => { if (!seen[p] && near(p)) { seen[p] = 1; stack[sp++] = p; } };
  for (const p of border) push(p);
  while (sp) {
    const p = stack[--sp], x = p % W;
    if (x > 0) push(p - 1);
    if (x < W - 1) push(p + 1);
    if (p >= W) push(p - W);
    if (p < N - W) push(p + W);
  }
  for (let p = 0; p < N; p++) mask[p] = seen[p] ? 0 : 1;
  return { mask, bg: bg.map(Math.round) };
}

/**
 * grid lines / floor lines / a frame drawn by the model: thin bands of rows or columns where one UNBROKEN run covers
 * over 70 % of the picture. Parts stacked in one column of cells fill a column too, but with gaps between them, so
 * they don't count; a thick band is a big drawing (one whole character) and stays. A line is only erased where it
 * crosses empty space (both sides of it background): where it runs through a part, the part is left whole.
 */
function clearLines(mask, W, H) {
  const longest = (len, at) => {
    let best = 0, run = 0;
    for (let i = 0; i < len; i++) { if (at(i)) { run++; if (run > best) best = run; } else run = 0; }
    return best;
  };
  const rowRun = new Int32Array(H), colRun = new Int32Array(W);
  for (let y = 0; y < H; y++) rowRun[y] = longest(W, x => mask[y * W + x]);
  for (let x = 0; x < W; x++) colRun[x] = longest(H, y => mask[y * W + x]);
  const bands = (run, len, full, thin) => {
    const out = [];
    for (let i = 0; i < len;) {
      if (run[i] <= full) { i++; continue; }
      let j = i;
      while (j + 1 < len && run[j + 1] > full) j++;
      if (j - i + 1 <= thin) out.push([i, j]);
      i = j + 1;
    }
    return out;
  };
  const rows = bands(rowRun, H, W * 0.7, Math.max(3, H * 0.02)), cols = bands(colRun, W, H * 0.7, Math.max(3, W * 0.02));
  let src = mask.slice();
  const m = 2;
  const empty = (x, y) => x < 0 || y < 0 || x >= W || y >= H || !src[y * W + x];
  // rows: erase column x of the band when the pixels just above and just below the band are background
  for (const [a, b] of rows) for (let x = 0; x < W; x++) {
    let clear = true;
    for (let k = 1; k <= m && clear; k++) clear = empty(x, a - k) && empty(x, b + k);
    if (clear) for (let y = a; y <= b; y++) mask[y * W + x] = 0;
  }
  if (rows.length) src = mask.slice();   // where two lines cross, the row line is gone by now
  for (const [a, b] of cols) for (let y = 0; y < H; y++) {
    let clear = true;
    for (let k = 1; k <= m && clear; k++) clear = empty(a - k, y) && empty(b + k, y);
    if (clear) for (let x = a; x <= b; x++) mask[y * W + x] = 0;
  }
  return rows.length + cols.length;
}

/** 8-connected blobs: label map (0 = background) and { id, n, cx, cy, x0, y0, x1, y1 } per blob */
function components(mask, W, H) {
  const N = W * H, label = new Int32Array(N), stack = new Int32Array(N);
  const comps = [null];
  let id = 0;
  for (let p0 = 0; p0 < N; p0++) {
    if (!mask[p0] || label[p0]) continue;
    id++;
    let sp = 0, n = 0, sx = 0, sy = 0, x0 = W, y0 = H, x1 = -1, y1 = -1;
    stack[sp++] = p0; label[p0] = id;
    while (sp) {
      const p = stack[--sp], x = p % W, y = (p - x) / W;
      n++; sx += x; sy += y;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= H) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if ((!dx && !dy) || nx < 0 || nx >= W) continue;
          const q = ny * W + nx;
          if (mask[q] && !label[q]) { label[q] = id; stack[sp++] = q; }
        }
      }
    }
    comps.push({ id, n, cx: sx / n, cy: sy / n, x0, y0, x1, y1 });
  }
  return { label, comps };
}

const nearestIdx = (arr, v) => {
  let bi = 0, bd = Infinity;
  for (let i = 0; i < arr.length; i++) { const d = Math.abs(arr[i] - v); if (d < bd) { bd = d; bi = i; } }
  return bi;
};
/** 1-D k-medians from the seeds (medians: one blob that spans two cells doesn't drag the centre) */
function kmeans1(vals, seeds) {
  let c = seeds.slice();
  for (let it = 0; it < 8; it++) {
    const groups = c.map(() => []);
    for (const v of vals) groups[nearestIdx(c, v)].push(v);
    const next = c.map((v, j) => {
      const g = groups[j].sort((a, b) => a - b);
      if (!g.length) return v;
      return g.length % 2 ? g[g.length >> 1] : (g[g.length / 2 - 1] + g[g.length / 2]) / 2;
    });
    for (let j = 1; j < next.length; j++) if (next[j] <= next[j - 1]) return c;   // columns swapped order: keep the last good one
    c = next;
  }
  return c;
}
const spacing = (arr, fallback) => (arr.length > 1 ? (arr[arr.length - 1] - arr[0]) / (arr.length - 1) : fallback);

/**
 * Where the cells are: centres of the columns and rows. Tries the whole picture, the box around the blobs and both
 * nudged to the blobs (1-D k-means); keeps the one where every blob sits closest to a cell centre with the fewest
 * cells holding two separate things.
 */
function fitGrid(bigs, W, H, cols, rows, box) {
  const centres = (b, method) => ({
    method,
    xs: Array.from({ length: cols }, (_, i) => b.x + (i + 0.5) * b.w / cols),
    ys: Array.from({ length: rows }, (_, j) => b.y + (j + 0.5) * b.h / rows)
  });
  const cands = [];
  if (box && box.w > 0 && box.h > 0) cands.push(centres(box, "given"));
  else {
    cands.push(centres({ x: 0, y: 0, w: W, h: H }, "picture"));
    if (bigs.length) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const b of bigs) { x0 = Math.min(x0, b.x0); y0 = Math.min(y0, b.y0); x1 = Math.max(x1, b.x1); y1 = Math.max(y1, b.y1); }
      cands.push(centres({ x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }, "content"));
    }
    for (const c of cands.slice()) {
      cands.push({ method: c.method + "+", xs: kmeans1(bigs.map(b => b.cx), c.xs), ys: kmeans1(bigs.map(b => b.cy), c.ys) });
    }
  }
  let best = null;
  for (const c of cands) {
    const cw = spacing(c.xs, W), ch = spacing(c.ys, H);
    let s = 0;
    const byCell = new Map();
    for (const b of bigs) {
      const i = nearestIdx(c.xs, b.cx), j = nearestIdx(c.ys, b.cy);
      s += ((b.cx - c.xs[i]) / cw) ** 2 + ((b.cy - c.ys[j]) / ch) ** 2;
      const k = j * cols + i;
      if (!byCell.has(k)) byCell.set(k, []);
      byCell.get(k).push(b);
    }
    for (const list of byCell.values()) s += clusterCell(list, Math.min(cw, ch)).rest.length;
    if (!best || s < best.score - 1e-9) best = { ...c, score: s, cw, ch };
  }
  return best;
}

/** the blobs of one cell: the biggest one plus everything close to it (one part); the rest are extra things */
function clusterCell(list, cellSize) {
  const sorted = list.slice().sort((a, b) => b.n - a.n);
  if (!sorted.length) return { keep: [], rest: [] };
  const keep = [sorted[0]];
  let bb = { x0: sorted[0].x0, y0: sorted[0].y0, x1: sorted[0].x1, y1: sorted[0].y1 };
  const gapTo = b => Math.max(0, b.x0 - bb.x1, bb.x0 - b.x1, b.y0 - bb.y1, bb.y0 - b.y1);
  let rest = sorted.slice(1);
  for (let changed = true; changed;) {
    changed = false;
    for (const b of rest) {
      if (gapTo(b) <= cellSize * 0.12) {
        keep.push(b);
        bb = { x0: Math.min(bb.x0, b.x0), y0: Math.min(bb.y0, b.y0), x1: Math.max(bb.x1, b.x1), y1: Math.max(bb.y1, b.y1) };
        rest = rest.filter(r => r !== b);
        changed = true;
        break;
      }
    }
  }
  return { keep, rest, box: bb };
}

/** a part's pixels from the original picture: everything else transparent; margin around the blobs */
function partRegion(raw, W, H, label, members, margin) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const clips = new Map();
  for (const { comp, clip } of members) {
    const c = clip || { x0: -Infinity, y0: -Infinity, x1: Infinity, y1: Infinity };
    clips.set(comp.id, c);
    if (!clip) { x0 = Math.min(x0, comp.x0); y0 = Math.min(y0, comp.y0); x1 = Math.max(x1, comp.x1); y1 = Math.max(y1, comp.y1); continue; }
    // a blob cut on a cell line: the box of its pixels on this side
    for (let y = Math.max(comp.y0, Math.ceil(c.y0)); y <= Math.min(comp.y1, Math.floor(c.y1)); y++) {
      for (let x = Math.max(comp.x0, Math.ceil(c.x0)); x <= Math.min(comp.x1, Math.floor(c.x1)); x++) {
        if (label[y * W + x] !== comp.id) continue;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < x0) { x0 = y0 = 0; x1 = y1 = 0; }
  const touches = x0 <= 0 || y0 <= 0 || x1 >= W - 1 || y1 >= H - 1;
  const bx = Math.max(0, Math.floor(x0)), by = Math.max(0, Math.floor(y0)), ex = Math.min(W - 1, Math.ceil(x1)), ey = Math.min(H - 1, Math.ceil(y1));
  const w = ex - bx + 1 + margin * 2, h = ey - by + 1 + margin * 2;
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = by; y <= ey; y++) for (let x = bx; x <= ex; x++) {
    const p = y * W + x, c = clips.get(label[p]);
    if (!c || x < c.x0 || x > c.x1 || y < c.y0 || y > c.y1) continue;
    const s = p * 4, d = ((y - by + margin) * w + (x - bx + margin)) * 4;
    out[d] = raw[s]; out[d + 1] = raw[s + 1]; out[d + 2] = raw[s + 2]; out[d + 3] = raw[s + 3];
  }
  let n = 0;
  for (const { comp } of members) n += comp.n;
  return { rgba: out, w, h, box: { x: bx, y: by, w: ex - bx + 1, h: ey - by + 1 }, touches, n };
}

/** one region → clean pixels at pixel size q: sample, palette, lone pixels, crop. null when nothing is left */
function cleanRegion(reg, q, pal) {
  // cell borders snapped to colour edges follow AI pixels of uneven size, but on big flat areas (a cape) they
  // drift with the noise and the part comes out a row or two short: then the plain grid wins when its size
  // fits the blob's size better
  const ew = reg.box.w / q, eh = reg.box.h / q;
  const sample = snap => {
    const c = sampleGrid(reg.rgba, reg.w, reg.h, { pixelSize: q, snap });
    const b = contentBounds(c.rgba, c.w, c.h);
    return { c, err: b ? Math.abs(b.w - ew) + Math.abs(b.h - eh) : Infinity, ok: b && b.w === Math.round(ew) && b.h === Math.round(eh) };
  };
  let s = sample(true);
  if (!s.ok) { const t = sample(false); if (t.err < s.err - 0.5) s = t; }
  const c = s.c;
  if (pal && pal.length) mapToPalette(c.rgba, pal);
  else for (let i = 3; i < c.rgba.length; i += 4) c.rgba[i] = c.rgba[i] >= 128 ? 255 : 0;
  cleanOrphans(c.rgba, c.w, c.h);
  const b = contentBounds(c.rgba, c.w, c.h);
  if (!b) return null;
  const k = crop(c.rgba, c.w, c.h, b);
  return { rgba: k.rgba, w: k.w, h: k.h };
}

const median = a => { if (!a.length) return 0; const s = a.slice().sort((x, y) => x - y); return s[s.length >> 1]; };
const isOpaque = (f, x, y) => x >= 0 && y >= 0 && x < f.w && y < f.h && f.rgba[(y * f.w + x) * 4 + 3] >= 128;

/** how unlike the top rows of the standing picture a head is (scaled head `s` with its top-left at ox, oy) */
function topMismatch(ref, s, ox, oy, rowsN) {
  let bad = 0, n = 0;
  const xa = Math.min(0, ox), xb = Math.max(ref.w, ox + s.w);
  for (let y = Math.min(0, oy); y < oy + rowsN; y++) for (let x = xa; x < xb; x++) {
    const a = isOpaque(ref, x, y), b = isOpaque(s, x - ox, y - oy);
    if (!a && !b) continue;
    n++;
    if (a !== b) { bad++; continue; }
    const i = (y * ref.w + x) * 4, j = ((y - oy) * s.w + x - ox) * 4;
    bad += Math.min(1, (Math.abs(ref.rgba[i] - s.rgba[j]) + Math.abs(ref.rgba[i + 1] - s.rgba[j + 1]) + Math.abs(ref.rgba[i + 2] - s.rgba[j + 2])) / 150);
  }
  return n ? bad / n : 1;
}

/** best place of a head on the standing picture's top rows: { e (0 = identical … 1), ox, oy } */
function headFit(s, ref) {
  let best = { e: 2, ox: 0, oy: 0 };
  const rowsN = Math.max(3, Math.round(s.h * 0.7));
  for (let oy = -3; oy <= 3; oy++) for (let ox = -s.w + 2; ox <= ref.w - 2; ox++) {
    const e = topMismatch(ref, s, ox, oy, rowsN);
    if (e < best.e - 1e-9) best = { e, ox, oy };
  }
  return best;
}
/** among equally good tries, the middle one (several sizes often give the same pixels) */
function middleOfBest(list) {
  const emin = Math.min(...list.map(t => t.e));
  const ties = list.filter(t => t.e <= emin + 1e-6).sort((a, b) => a.f - b.f);
  return ties[(ties.length - 1) >> 1];
}

/**
 * Size factor that makes the head the size of the standing picture's head (the top 70 % of the head is compared,
 * so the collar below the chin doesn't count). Coarse: the clean head resized to every whole height from ½× to 2×;
 * fine: the AI picture itself sampled again at pixel sizes around that (stretching clean pixels is too rough).
 */
function headScale(head, ref, region, p, pal) {
  const coarse = [];
  for (let th = Math.max(2, Math.ceil(head.h * 0.5)); th <= Math.floor(head.h * 2); th++) {
    const f = th / head.h;
    coarse.push({ f, ...headFit(resizeNearest(head.rgba, head.w, head.h, f), ref) });
  }
  if (!coarse.length) return { e: 1, f: 1 };
  let best = middleOfBest(coarse);
  if (region && p > 0) {
    const fine = [];
    for (let k = -10; k <= 10; k++) {
      const f = best.f * (1 + k * 0.012), c = cleanRegion(region, p / f, pal);
      if (c) fine.push({ f, ...headFit(c, ref) });
    }
    if (fine.length) {
      const b = middleOfBest(fine);
      if (b.e <= best.e + 0.02) best = b;
    }
  }
  // the AI's own pixel size wins when it is about as good (resampling at another size is never free)
  const same = headFit(head, ref);
  if (same.e <= best.e + 0.01) return { f: 1, ...same };
  return best;
}

// ─── cutting ───────────────────────────────────────────────────────────────────

/**
 * Cut an AI parts sheet into clean parts.
 * opts: refFrame (the standing frame { rgba, w, h, ax, by }: palette and size come from it),
 *       palette (hex list, default: the standing picture's colours), grid ({ cols, rows, cells, box: {x,y,w,h} } to
 *       override PARTS_GRID or say where the grid is), pixelSize (force the final pixel size, no size matching),
 *       matchSize (default true), partScale ({ id: factor }: draw that part this much bigger than the sheet's pixel
 *       size gives — used by rigFromSheet's second pass).
 * Returns { parts: { id: { id, rgba, w, h, cell, box } }, missing, broken: [{ id, cell, why }],
 *           extra: [{ cell, box, why }], pixelSize (raw px per art px, final), aiPixel (the AI's own), scale,
 *           head: { match, f } | null, grid: { method, xs, ys, cols, rows, box }, warnings }
 */
export function cutParts(raw, W, H, opts = {}) {
  const grid = { ...PARTS_GRID, ...(opts.grid || {}) };
  const cols = Math.max(1, grid.cols | 0), rows = Math.max(1, grid.rows | 0);
  const cells = (grid.cells || PARTS_GRID.cells).slice(0, cols * rows);
  const ref = opts.refFrame && opts.refFrame.w > 0 ? opts.refFrame : null;
  const want = cells.filter(Boolean);
  const warnings = [];
  const fail = why => ({ parts: {}, missing: want.slice(), broken: [], extra: [], pixelSize: 0, aiPixel: 0, scale: 1, head: null, grid: null, warnings: [why] });
  if (!raw || !(W > 0) || !(H > 0) || raw.length < W * H * 4) return fail("图是空的，或者大小不对");
  if (W < 16 || H < 16) return fail("图太小了");

  // 1. background and blobs
  const { mask } = sheetMask(raw, W, H);
  if (clearLines(mask, W, H)) warnings.push("AI 画了格子线或地面线，已去掉");
  const { label, comps } = components(mask, W, H);
  const minN = Math.max(6, W * H * 2e-5);
  let blobs = comps.filter(c => c && c.n >= minN);
  if (!blobs.length) return fail("图里没找到部件");
  // a frame drawn around a cell: thin outline whose box holds another blob
  const fill = b => b.n / ((b.x1 - b.x0 + 1) * (b.y1 - b.y0 + 1));
  const frames = blobs.filter(b => fill(b) < 0.2 && blobs.some(o => o !== b && o.n > minN * 4 && o.cx > b.x0 && o.cx < b.x1 && o.cy > b.y0 && o.cy < b.y1));
  if (frames.length) { warnings.push("AI 给格子画了框，已去掉"); blobs = blobs.filter(b => !frames.includes(b)); }
  const sizes = blobs.map(b => b.n).sort((a, b) => b - a);
  const typical = sizes[Math.min(sizes.length, want.length) >> 1] || sizes[0];
  const bigs = blobs.filter(b => b.n >= typical * 0.12);
  const bits = blobs.filter(b => b.n < typical * 0.12);

  // 2. cells
  const g = fitGrid(bigs, W, H, cols, rows, grid.box);
  const cellOf = (x, y) => nearestIdx(g.ys, y) * cols + nearestIdx(g.xs, x);
  const bounds = (arr, i, lo, hi) => [i > 0 ? (arr[i - 1] + arr[i]) / 2 : lo, i < arr.length - 1 ? (arr[i] + arr[i + 1]) / 2 : hi];
  const cellRect = k => {
    const i = k % cols, j = Math.floor(k / cols);
    const [x0, x1] = bounds(g.xs, i, -Infinity, Infinity), [y0, y1] = bounds(g.ys, j, -Infinity, Infinity);
    return { x0, x1: x1 - 1e-6, y0, y1: y1 - 1e-6 };
  };
  const byCell = Array.from({ length: cols * rows }, () => []);
  for (const b of bigs) byCell[cellOf(b.cx, b.cy)].push(b);
  // one blob over two cells (the model let two parts touch): cut it on the cell line when the other cell is empty
  const members = Array.from({ length: cols * rows }, () => []);
  const splitInto = new Map();   // cell → [{ comp, clip }]
  for (let k = 0; k < byCell.length; k++) {
    for (const b of byCell[k]) {
      const r = cellRect(k);
      if (b.x0 >= r.x0 && b.x1 <= r.x1 && b.y0 >= r.y0 && b.y1 <= r.y1) continue;
      const share = new Map();
      for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) {
        if (label[y * W + x] !== b.id) continue;
        const c = cellOf(x, y);
        if (c !== k) share.set(c, (share.get(c) || 0) + 1);
      }
      for (const [c, n] of share) {
        if (n < b.n * 0.2 || byCell[c].length || !cells[c]) continue;
        if (!splitInto.has(c)) splitInto.set(c, []);
        splitInto.get(c).push({ comp: b, clip: cellRect(c) });
        b.split = true;
        warnings.push(`第 ${k + 1} 格和第 ${c + 1} 格的部件连在一起了，按格子线切开的，看一下切得对不对`);
      }
    }
  }
  const extra = [];
  const cellSize = Math.min(g.cw, g.ch);
  for (let k = 0; k < byCell.length; k++) {
    const { keep, rest } = clusterCell(byCell[k], cellSize);
    for (const b of keep) members[k].push({ comp: b, clip: b.split ? cellRect(k) : null });
    for (const b of rest) extra.push({ cell: k + 1, box: { x: b.x0, y: b.y0, w: b.x1 - b.x0 + 1, h: b.y1 - b.y0 + 1 }, why: "同一格里多画了一样东西，没用" });
    for (const m of splitInto.get(k) || []) members[k].push(m);
  }
  // small bits join the part they sit next to (a detached plume, a buckle); far away ones are dropped
  for (const b of bits) {
    const k = cellOf(b.cx, b.cy);
    if (!members[k].length) continue;
    const reach = cellSize * 0.1;
    const near = members[k].some(({ comp: c }) => b.x0 <= c.x1 + reach && b.x1 >= c.x0 - reach && b.y0 <= c.y1 + reach && b.y1 >= c.y0 - reach);
    if (near) members[k].push({ comp: b, clip: null });
  }

  // 3. regions, the AI's pixel size
  const margin = 8;
  const regions = {};
  for (let k = 0; k < cells.length; k++) {
    const id = cells[k];
    if (!members[k].length) continue;
    const reg = partRegion(raw, W, H, label, members[k], margin);
    if (!id) {
      extra.push({ cell: k + 1, box: reg.box, why: "这格应该空着，AI 画了东西，没用" });
      continue;
    }
    regions[id] = { ...reg, cell: k + 1 };
  }
  let p = Number(opts.pixelSize) > 0 ? Number(opts.pixelSize) : 0;
  const forced = p > 0;
  const aiEstimates = [];
  if (!forced) {
    for (const reg of Object.values(regions)) {
      const gd = detectGrid(reg.rgba, reg.w, reg.h);
      const v = gd.found ? gd.pitchX : estimatePitchByRuns(reg.rgba, reg.w, reg.h);
      if (v >= 2) aiEstimates.push(v);
    }
    p = median(aiEstimates);
    if (!p) {
      // no grid anywhere: guess from the height of the near leg chain
      const ch = ["head", "torso", "leg_front_upper", "leg_front_lower"].reduce((s, id) => s + (regions[id] ? regions[id].box.h : 0), 0);
      p = ref && ch ? Math.max(2, ch * 0.9 / (ref.by + 1)) : Math.max(2, H / 120);
      warnings.push(`没找到像素格子，估了一个像素大小（约 ${p.toFixed(1)}）`);
    }
  }
  let pal = null;
  if (Array.isArray(opts.palette) && opts.palette.length) pal = opts.palette.map(hexToRgb);
  else if (ref) pal = paletteOf(ref.rgba).map(hexToRgb);

  // 4. size: the head the size of the standing picture's head (the chain of near parts as a fallback)
  let f = 1, head = null;
  if (ref && !forced && opts.matchSize !== false) {
    const h0 = regions.head ? cleanRegion(regions.head, p, pal) : null;
    const chainIds = ["head", "torso", "leg_front_upper", "leg_front_lower"];
    let fChain = 0;
    if (chainIds.every(id => regions[id])) {
      const sum = chainIds.reduce((s, id) => s + regions[id].box.h / p, 0);
      fChain = (ref.by + 1) / (sum * 0.9);   // joints overlap about 10 %
    }
    if (h0) {
      const hs = headScale(h0, ref, regions.head, p, pal);
      head = { match: 1 - hs.e, f: hs.f };
      if (hs.e <= 0.45) f = hs.f;
      else if (fChain) { f = fChain; warnings.push("头和站立图的头对不上，按腿和身体的长度定的大小"); }
      else warnings.push("头和站立图的头对不上，大小没调");
      if (hs.e <= 0.45 && (hs.f < 0.52 || hs.f > 1.95)) warnings.push("AI 画的头和站立图大小差太多，看一下");
      if (hs.e <= 0.45 && fChain && Math.abs(fChain / hs.f - 1) > 0.25) warnings.push("AI 画的头和腿的比例跟站立图差得多，可能有的部件放大了");
    } else if (fChain) f = fChain;
    else warnings.push("没有头，没法按站立图调大小");
    if (Math.abs(f - 1) <= 0.015) f = 1;
  }
  const q = p / f;

  // 5. clean every part at the final pixel size
  const parts = {}, broken = [], missing = [];
  let raws = [];
  const partScale = opts.partScale || {};
  for (let k = 0; k < cells.length; k++) {
    const id = cells[k];
    if (!id) continue;
    const reg = regions[id];
    if (!reg) { missing.push(id); continue; }
    const qi = Math.max(1.5, q / (partScale[id] > 0 ? partScale[id] : 1));
    const c = cleanRegion(reg, qi, pal);
    if (!c) { broken.push({ id, cell: k + 1, why: "整理完什么都没剩" }); continue; }
    if (c.w * c.h < 4 || (c.w < 2 && c.h < 2)) { broken.push({ id, cell: k + 1, why: "太小了" }); continue; }
    if (reg.touches) broken.push({ id, cell: k + 1, why: "碰到图的边，可能被切掉了一截" });
    if (/^(arm|leg)_/.test(id) && c.w > c.h * 1.3) broken.push({ id, cell: k + 1, why: "画成横的了（应该竖着往下垂），关节位置可能不对" });
    parts[id] = { id, rgba: c.rgba, w: c.w, h: c.h, cell: k + 1, box: reg.box, ...(partScale[id] && partScale[id] !== 1 ? { scale: partScale[id] } : {}) };
    raws.push(parts[id]);
  }
  if (!pal && raws.length) {
    // no palette given and no standing picture: one palette over all parts
    let n = 0;
    for (const r of raws) n += r.rgba.length;
    const all = new Uint8ClampedArray(n);
    let o = 0;
    for (const r of raws) { all.set(r.rgba, o); o += r.rgba.length; }
    const merged = mergeSimilarColors(all, 24);
    for (const r of raws) mapToPalette(r.rgba, merged);
  }
  raws = null;
  for (const id of missing) if (id !== "cape") warnings.push(`${partName(id)}（第 ${cells.indexOf(id) + 1} 格）是空的`);
  if (missing.includes("cape")) warnings.push("没有披风（第 3 格空着）；角色本来有披风的话是 AI 漏画了");
  return {
    parts, missing, broken, extra,
    pixelSize: q, aiPixel: p, scale: f, head,
    grid: { method: g.method, xs: g.xs, ys: g.ys, cols, rows, cw: g.cw, ch: g.ch },
    warnings
  };
}

// ─── rig ───────────────────────────────────────────────────────────────────────

function rowStats(p) {
  const count = new Int32Array(p.h), sumx = new Float64Array(p.h);
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) if (p.rgba[(y * p.w + x) * 4 + 3] >= 128) { count[y]++; sumx[y] += x; }
  return { count, sumx };
}

/** joints of a part in its own pixels: pivot, and for limbs the far end (`end`) and the fist (`fist`) */
function geometry(p, id) {
  const st = rowStats(p), h = p.h, w = p.w;
  const cx = (y0, y1) => {
    let s = 0, n = 0;
    for (let y = Math.max(0, y0); y <= Math.min(h - 1, y1); y++) { s += st.sumx[y]; n += st.count[y]; }
    return Math.round(n ? s / n : (w - 1) / 2);
  };
  const mid = [];
  for (let y = Math.floor(h * 0.25); y <= Math.min(h - 1, Math.ceil(h * 0.75)); y++) if (st.count[y]) mid.push(st.count[y]);
  const lw = Math.max(1, median(mid) || w);
  const r = Math.max(0, Math.round((lw - 1) / 2));
  const g = { lw };
  if (id === "head") {
    const k = Math.max(2, Math.round(h * 0.2));
    g.pivot = { x: cx(h - k, h - 1), y: h - 1 - Math.round(h * 0.06) };
  } else if (id === "torso") {
    const k = Math.max(2, Math.round(h * 0.25)), t = Math.max(1, Math.round(h * 0.15));
    g.pivot = { x: cx(h - k, h - 1), y: h - 1 - Math.round(h * 0.1) };
    g.top = cx(0, t);
    let back = w;
    for (let y = 0; y <= t && y < h; y++) for (let x = 0; x < w; x++) if (isOpaque(p, x, y)) { back = Math.min(back, x); break; }
    g.back = back < w ? back : 0;
  } else if (id === "cape") {
    g.pivot = { x: cx(0, Math.max(1, Math.round(h * 0.1))), y: Math.min(h - 1, 1) };
  } else {
    g.pivot = { x: cx(0, 2 * r), y: Math.min(h - 1, r) };
    g.end = { x: cx(h - 1 - 2 * r, h - 1), y: Math.max(0, h - 1 - r) };
    if (/_lower$/.test(id) && id.startsWith("arm_")) {
      let fw = 1;
      for (let y = Math.max(0, h - 3); y < h; y++) fw = Math.max(fw, st.count[y]);
      g.fist = { x: cx(h - fw, h - 1), y: Math.max(Math.floor(h / 2), h - 1 - Math.round((fw - 1) / 2)) };
    }
  }
  return g;
}

const FIT_ORDER = ["torso", "head", "leg_front_upper", "leg_front_lower", "arm_front_upper", "arm_front_lower", "cape", "leg_back_upper", "leg_back_lower", "arm_back_upper", "arm_back_lower"];
// the pixels decide where a part goes; these weak pulls only decide when the pixels don't care (hidden parts):
const JOINT_COST = 0.25;   // pixel mismatches per (pixel off the joint)², beyond the slack
const PAIR_COST = 0.5;     // per (pixel)² that a far part sits elsewhere on its parent than its near twin
const TARGET_COST = 3;     // per (pixel)² that a limb joint is off the height found in the standing picture, beyond ½ px

const u32 = rgba => new Uint32Array(new Uint8ClampedArray(rgba).buffer);

/**
 * Parts → rig (rig-spec.md), fitted to the standing frame: every part is slid around until the rest pose (parts
 * painted in z order, no rotation) looks most like the standing picture. A weak pull toward the parent's joint, and
 * for far limbs toward the near twin's place, only matters where the pixels don't (parts hidden in the standing
 * picture). Pivots: see step 5. A part whose parent is missing is left out (rig-spec.md).
 * cut: cutParts() result (or { id: part }). Returns { rig, rest (frame aligned like refFrame), match (1 = identical),
 * same (share of pixels with the same colour), perPart: { id: { pixels, visible, match } }, suggest: { id: factor },
 * warnings }. rig = null when there is no torso. Without refFrame the parts are joined at their joints, not fitted.
 */
export function buildRig(cut, refFrame, opts = {}) {
  const src = cut && cut.parts ? cut.parts : cut || {};
  const parts = {};
  for (const p of Array.isArray(src) ? src : Object.values(src)) {
    if (p && PART_SPEC[p.id] && p.w > 0 && p.h > 0 && p.rgba && p.rgba.length >= p.w * p.h * 4) parts[p.id] = { id: p.id, rgba: p.rgba, w: p.w, h: p.h };
  }
  const warnings = [];
  const none = why => ({ rig: null, rest: null, match: 0, same: 0, perPart: {}, suggest: {}, warnings: [why] });
  if (!parts.torso) return none("没有躯干，搭不起来");
  const ref = refFrame && refFrame.w > 0 && refFrame.h > 0 ? {
    rgba: refFrame.rgba, w: refFrame.w, h: refFrame.h,
    ax: Number.isFinite(refFrame.ax) ? refFrame.ax : bodyCenterX(refFrame.rgba, refFrame.w, refFrame.h),
    by: Number.isFinite(refFrame.by) ? refFrame.by : refFrame.h - 1
  } : null;
  // a part whose parent is missing has nowhere to hang: left out (rig-spec.md; rig.js wouldn't draw it either)
  for (const id of PART_IDS) {
    const par = PART_SPEC[id].parent;
    if (parts[id] && par && !parts[par]) { delete parts[id]; warnings.push(`${partName(par)}缺了，${partName(id)}没地方挂，没放进骨骼`); }
  }
  const ids = PART_IDS.filter(id => parts[id]);
  const parentOf = {};
  for (const id of ids) parentOf[id] = PART_SPEC[id].parent;
  const G = {};
  for (const id of ids) G[id] = geometry(parts[id], id);
  const attach = (child, Gx = G) => {
    const par = parentOf[child], g = Gx[par], P = parts[par];
    if (par === "torso") {
      const lw = Gx[child]?.lw ?? 2, rr = Math.round((lw - 1) / 2);
      if (child === "head") return { x: g.top, y: 0, slack: Math.max(1.5, P.h * 0.15) };
      if (child === "cape") return { x: g.back + 1, y: 1, slack: Math.max(2, P.w * 0.5) };
      if (child.startsWith("arm_")) return { x: g.top, y: rr, slack: Math.max(2, P.h * (child.endsWith("_upper") ? 0.2 : 0.5)) };
      return { x: g.pivot.x, y: P.h - 1, slack: Math.max(2, P.w * (child.endsWith("_upper") ? 0.3 : 0.6)) };   // hip: the top of the legs
    }
    return { x: g.end.x, y: g.end.y, slack: Math.max(1.5, g.lw * 0.6) };
  };
  const children = {};
  for (const id of ids) if (parentOf[id]) (children[parentOf[id]] ||= []).push(id);
  const subtree = id => [id, ...(children[id] || []).flatMap(subtree)];
  const zOrder = ids.slice().sort((a, b) => PART_SPEC[a].z - PART_SPEC[b].z);

  if (!ref) {
    // no standing picture: join the parts at their joints
    const pos = { torso: { x: 0, y: 0 } };
    const place = id => { for (const c of children[id] || []) { const a = attach(c); pos[c] = { x: pos[id].x + a.x - G[c].pivot.x, y: pos[id].y + a.y - G[c].pivot.y }; place(c); } };
    place("torso");
    const rig = makeRig(parts, G, pos, parentOf, zOrder, 0, warnings);
    const rest = restFrame(rig);
    rig.height = rest ? rest.by + 1 : 0;
    warnings.push("没有站立图，按关节直接拼的，没对位置");
    return { rig, rest, match: null, same: null, perPart: {}, suggest: {}, warnings };
  }

  // canvas: the standing picture with room around it
  const pad = Math.max(8, Math.round((ref.by + 1) * 0.5));
  const CW = ref.w + pad * 2, CH = ref.h + pad * 2;
  const refU = new Uint32Array(CW * CH);
  { const r = u32(ref.rgba); for (let y = 0; y < ref.h; y++) for (let x = 0; x < ref.w; x++) { const v = r[y * ref.w + x]; if ((v >>> 24) >= 128) refU[(y + pad) * CW + x + pad] = v; } }
  const comp = new Uint32Array(CW * CH);
  let img = {};
  for (const id of ids) img[id] = { u: u32(parts[id].rgba), w: parts[id].w, h: parts[id].h };
  const paint = (pos, owner, skip) => {
    comp.fill(0);
    if (owner) owner.fill(-1);
    for (let zi = 0; zi < zOrder.length; zi++) {
      const id = zOrder[zi], P = img[id], o = pos[id];
      if (!o || (skip && skip.has(id))) continue;
      for (let y = 0; y < P.h; y++) {
        const Y = o.y + y;
        if (Y < 0 || Y >= CH) continue;
        for (let x = 0; x < P.w; x++) {
          const v = P.u[y * P.w + x];
          if ((v >>> 24) < 128) continue;
          const X = o.x + x;
          if (X < 0 || X >= CW) continue;
          comp[Y * CW + X] = v;
          if (owner) owner[Y * CW + X] = zi;
        }
      }
    }
  };
  const colourBad = (a, b) => Math.min(1, (Math.abs((a & 255) - (b & 255)) + Math.abs(((a >>> 8) & 255) - ((b >>> 8) & 255)) + Math.abs(((a >>> 16) & 255) - ((b >>> 16) & 255))) / 150);
  const compare = () => {
    let bad = 0, n = 0, same = 0;
    for (let i = 0; i < comp.length; i++) {
      const a = refU[i], b = comp[i], ao = (a >>> 24) >= 128, bo = (b >>> 24) >= 128;
      if (!ao && !bo) continue;
      n++;
      if (ao !== bo) { bad++; continue; }
      if (a === b) { same++; continue; }
      const e = colourBad(a, b);
      bad += e;
      if (e < 0.1) same++;
    }
    return { bad, n, same };
  };
  const targetRow = {};   // id → canvas row its pivot belongs on (filled in step 2)
  const jointCost = (pos, Gx = G) => {
    let s = 0;
    for (const id of ids) {
      if (!parentOf[id]) continue;
      const a = attach(id, Gx), par = parentOf[id];
      const d = Math.hypot(pos[par].x + a.x - (pos[id].x + Gx[id].pivot.x), pos[par].y + a.y - (pos[id].y + Gx[id].pivot.y));
      if (d > a.slack) s += JOINT_COST * (d - a.slack) ** 2;
    }
    // far limbs sit on their parent like the near ones (in a side view they are right behind them)
    for (const [back, front] of Object.entries(FRONT_OF)) {
      if (!parts[back] || !parts[front] || !parentOf[back] || !parentOf[front]) continue;
      const pb = pos[parentOf[back]], pf = pos[parentOf[front]];
      const dx = (pos[back].x + Gx[back].pivot.x - pb.x) - (pos[front].x + Gx[front].pivot.x - pf.x);
      const dy = (pos[back].y + Gx[back].pivot.y - pb.y) - (pos[front].y + Gx[front].pivot.y - pf.y);
      s += PAIR_COST * (dx * dx + dy * dy);
    }
    // limb joints stay on the heights taken from the standing picture (hip, knee, shoulder, elbow)
    for (const [id, row] of Object.entries(targetRow)) {
      if (!parts[id] || !pos[id]) continue;
      const d = Math.abs(pos[id].y + Gx[id].pivot.y - row);
      if (d > 0.5) s += TARGET_COST * (d - 0.5) ** 2;
    }
    return s;
  };
  const cost = (pos, Gx = G) => { paint(pos); return compare().bad + jointCost(pos, Gx); };

  // 1. the body column: the head's top is the standing picture's top, the torso hangs right under the head (it is
  //    the most reliable piece for where the hips are), the cape goes where it looks most alike
  const refAt = (X, Y) => (X >= 0 && Y >= 0 && X < CW && Y < CH ? refU[Y * CW + X] : 0);
  const slide = (id, win = {}) => {
    const P = img[id];
    let x0 = pad - P.w + 1, x1 = pad + ref.w - 1, y0 = pad - P.h + 1, y1 = pad + ref.h - 1;
    if (id === "head") { y0 = pad - 3; y1 = pad + 3; }
    if (win.y0 !== undefined) { y0 = Math.max(y0, win.y0); y1 = Math.max(y0, Math.min(y1, win.y1)); }
    let best = { s: -Infinity, x: x0, y: y0 };
    for (let Y = y0; Y <= y1; Y++) for (let X = x0; X <= x1; X++) {
      let s = 0;
      for (let y = 0; y < P.h; y++) for (let x = 0; x < P.w; x++) {
        const v = P.u[y * P.w + x];
        if ((v >>> 24) < 128) continue;
        const r = refAt(X + x, Y + y);
        s += (r >>> 24) >= 128 ? 1 - colourBad(v, r) : -0.6;
      }
      if (s > best.s) best = { s, x: X, y: Y };
    }
    return { x: best.x, y: best.y };
  };
  const pos = {};
  if (parts.head) pos.head = slide("head");
  {
    const hb = pos.head ? pos.head.y + parts.head.h - 1 : null;
    pos.torso = slide("torso", hb === null ? {} : { y0: Math.round(hb - parts.torso.h * 0.45), y1: hb + 2 });
  }
  if (parts.cape) pos.cape = slide("cape");

  // 2. the joints come from the standing picture, not from where the AI ended its cells: feet = the lowest row,
  //    hip = the top of the legs (the torso's lowest row), knee halfway hip → feet, shoulder half an arm's width
  //    under the torso's top, hand found by trying heights (the arm hung from the shoulder and compared with the
  //    picture, pulled toward about hip height), elbow halfway shoulder → hand
  const J = { feet: pad + ref.by };
  J.hip = Math.max(pad + Math.round(ref.h * 0.25), Math.min(J.feet - 3, pos.torso.y + parts.torso.h - 1));
  J.knee = Math.round((J.hip + J.feet) / 2);
  const rOf = g => Math.max(1, Math.round((g.lw - 1) / 2));
  const armG = G.arm_front_upper || G.arm_back_upper;
  J.shoulder = Math.min(J.hip - 2, pos.torso.y + (armG ? rOf(armG) : 1));
  const hipX = pos.torso.x + G.torso.pivot.x, shoulderX = pos.torso.x + G.torso.top;
  // limbs are cut to their joints: the AI often draws a whole arm in the upper-arm cell or a long lower leg
  const orig = {}, origG = {};
  for (const id of ids) { orig[id] = parts[id]; origG[id] = G[id]; }
  const rowX = (P, y, fallback) => {
    let s = 0, n = 0;
    for (let k = Math.max(0, y - 1); k <= Math.min(P.h - 1, y + 1); k++) for (let x = 0; x < P.w; x++) if (P.rgba[(k * P.w + x) * 4 + 3] >= 128) { s += x; n++; }
    return n ? Math.round(s / n) : fallback;
  };
  const LIMBS = {
    leg_front_upper: ["hip", "knee"], leg_front_lower: ["knee", "feet"], leg_back_upper: ["hip", "knee"], leg_back_lower: ["knee", "feet"],
    arm_front_upper: ["shoulder", "elbow"], arm_front_lower: ["elbow", "hand"], arm_back_upper: ["shoulder", "elbow"], arm_back_lower: ["elbow", "hand"]
  };
  const pieceInfo = {};
  /**
   * limb `id` cut to its joints (canvas rows jTop → jBottom): an upper limb keeps its top down to the lower joint +
   * r (r = half its width: the round end that covers the joint when it bends), a lower limb keeps its bottom up to
   * r above the upper joint (the shin's sole stands on the feet row, the forearm's fist sits on the hand row).
   * The pivot goes on the upper joint, `end` on the lower joint.
   */
  const limbPiece = (id, jTop, jBottom) => {
    const P = orig[id], g = origG[id], r = rOf(g), len = jBottom - jTop, upper = /_upper$/.test(id);
    let y0 = 0, y1 = P.h - 1, jointRow;
    if (upper) { jointRow = g.pivot.y; y1 = Math.min(P.h - 1, jointRow + len + r); }
    else {
      const arm = id.startsWith("arm_");
      jointRow = (arm ? g.fist.y : P.h - 1) - ((arm ? J.hand : J.feet) - jTop);
      y0 = Math.max(0, jointRow - r);
    }
    let Q = P, ox = 0, oy = 0;
    if (y0 > 0 || y1 < P.h - 1) {
      const c = crop(P.rgba, P.w, P.h, { x: 0, y: y0, w: P.w, h: y1 - y0 + 1 }), b = contentBounds(c.rgba, c.w, c.h);
      if (b) { const k = crop(c.rgba, c.w, c.h, b); Q = { id, rgba: k.rgba, w: k.w, h: k.h }; ox = b.x; oy = y0 + b.y; }
    }
    const gq = geometry(Q, id);
    const py = Math.max(0, Math.min(Q.h - 1, jointRow - oy));
    gq.pivot = { x: rowX(Q, py, gq.pivot.x), y: py };
    if (upper) { const ey = Math.max(0, Math.min(Q.h - 1, jointRow + len - oy)); gq.end = { x: rowX(Q, ey, gq.end.x), y: ey }; }
    pieceInfo[id] = { from: P.h, to: Q.h, cut: Q === P ? null : upper ? "bottom" : "top", short: upper ? jointRow + len > P.h - 1 : jointRow < 0, r };
    return { part: Q, g: gq };
  };
  const placeLimb = id => {
    const [a, b] = LIMBS[id], piece = limbPiece(id, J[a], J[b]), par = parentOf[id];
    parts[id] = piece.part; G[id] = piece.g; img[id] = { u: u32(piece.part.rgba), w: piece.part.w, h: piece.part.h };
    const jx = par === "torso" ? (id.startsWith("leg_") ? hipX : shoulderX) : pos[par].x + G[par].end.x;
    pos[id] = { x: Math.round(jx - G[id].pivot.x), y: J[a] - G[id].pivot.y };
    targetRow[id] = J[a];
  };
  for (const id of ["leg_front_upper", "leg_front_lower", "leg_back_upper", "leg_back_lower"]) if (parts[id]) placeLimb(id);
  const armIds = ["arm_front_upper", "arm_front_lower", "arm_back_upper", "arm_back_lower"].filter(id => parts[id]);
  const placeArms = hand => { J.hand = hand; J.elbow = Math.round((J.shoulder + hand) / 2); for (const id of armIds) placeLimb(id); };
  {
    const span = J.hip - J.shoulder, prior = J.hip - Math.round(span * 0.1);
    if (parts.arm_front_upper && parts.arm_front_lower) {
      const lo = J.shoulder + Math.max(3, Math.round(span * 0.45)), hi = Math.max(lo, J.hip + Math.round((J.feet - J.hip) * 0.25));
      const skip = new Set(["arm_back_upper", "arm_back_lower"]);
      let best = null;
      for (let hand = lo; hand <= hi; hand++) {
        placeArms(hand);
        for (let dx = -3; dx <= 3; dx++) {
          pos.arm_front_upper.x += dx; pos.arm_front_lower.x += dx;
          paint(pos, null, skip);
          const c = compare().bad + (hand - prior) ** 2;
          pos.arm_front_upper.x -= dx; pos.arm_front_lower.x -= dx;
          if (!best || c < best.c - 1e-9) best = { c, hand, dx };
        }
      }
      placeArms(best.hand);
      for (const id of armIds) pos[id].x += best.dx;
    } else placeArms(prior);
  }
  const NAMES = { hip: "胯", knee: "膝盖", shoulder: "肩", elbow: "肘", hand: "手", feet: "脚底" };
  for (const id of Object.keys(LIMBS)) {
    const pi = pieceInfo[id];
    if (!pi || !parts[id]) continue;
    const [a, b] = LIMBS[id];
    if (pi.cut === "bottom") warnings.push(`${partName(id)}画长了（画过了${NAMES[b]}），剪到${NAMES[b]}下 ${pi.r} 像素：${pi.from} → ${pi.to} 行`);
    if (pi.cut === "top") warnings.push(`${partName(id)}画长了（从${NAMES[a]}上面就开始了），剪到${NAMES[a]}上 ${pi.r} 像素：${pi.from} → ${pi.to} 行`);
    if (pi.short) warnings.push(`${partName(id)}比站立图上的短，够不着${pi.cut === "top" || /_lower$/.test(id) ? NAMES[a] : NAMES[b]}`);
  }

  // 3. coordinate descent on the whole picture: move each part a few pixels at a time, with its children
  //    (keeps the limb together) or alone (fixes one joint without breaking the next)
  const descend = (Gx = G) => {
    let cur = cost(pos, Gx);
    for (let pass = 0; pass < 10; pass++) {
      let moved = false;
      const r = pass === 0 ? 3 : 2;
      for (const id of FIT_ORDER) {
        if (!parts[id]) continue;
        const sub = subtree(id);
        const groups = sub.length > 1 ? [sub, [id]] : [sub];
        let best = { c: cur, dx: 0, dy: 0, g: sub };
        for (const grp of groups) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
          if (!dx && !dy) continue;
          for (const k of grp) { pos[k].x += dx; pos[k].y += dy; }
          const c = cost(pos, Gx);
          for (const k of grp) { pos[k].x -= dx; pos[k].y -= dy; }
          if (c < best.c - 1e-9) best = { c, dx, dy, g: grp };
        }
        if (best.dx || best.dy) { for (const k of best.g) { pos[k].x += best.dx; pos[k].y += best.dy; } cur = best.c; moved = true; }
      }
      if (!moved) break;
    }
    return cur;
  };
  let cur = descend();

  // 4. how close the rest pose is
  const owner = new Int16Array(CW * CH);
  paint(pos, owner);
  const res = compare();
  const match = res.n ? 1 - res.bad / res.n : 0, same = res.n ? res.same / res.n : 0;
  const perPart = {};
  {
    const vis = {}, good = {};
    for (let i = 0; i < comp.length; i++) {
      if (owner[i] < 0) continue;
      const id = zOrder[owner[i]], a = refU[i];
      vis[id] = (vis[id] || 0) + 1;
      if ((a >>> 24) >= 128) good[id] = (good[id] || 0) + 1 - colourBad(a, comp[i]);
    }
    for (const id of ids) {
      let n = 0;
      for (const v of img[id].u) if ((v >>> 24) >= 128) n++;
      perPart[id] = { pixels: n, visible: n ? (vis[id] || 0) / n : 0, match: vis[id] ? (good[id] || 0) / vis[id] : null };
    }
  }

  // 5. parts the AI drew at another size: try each visible part at other whole sizes, pivot kept about in place.
  //    Pixels only (the children don't follow a resized part, so the joints would always vote for "no change")
  const suggest = {};
  if (opts.suggest !== false) {
    paint(pos);
    const base = compare().bad, need = Math.max(4, res.n * 0.02);
    for (const id of FIT_ORDER) {
      // only parts that show and don't already look like their place in the standing picture
      if (!parts[id] || perPart[id].visible < 0.5 || perPart[id].pixels < 10 || perPart[id].match >= 0.9) continue;
      const P = parts[id], keep = { img: img[id], g: G[id], pos: pos[id] };
      let best = { c: base, f: 1 };
      for (let th = Math.max(2, Math.round(P.h * 0.65)); th <= Math.round(P.h * 1.45); th++) {
        const f = th / P.h;
        if (th === P.h) continue;
        const s = resizeNearest(P.rgba, P.w, P.h, f);
        img[id] = { u: u32(s.rgba), w: s.w, h: s.h };
        const gs = geometry(s, id);
        const px = keep.pos.x + keep.g.pivot.x - gs.pivot.x, py = keep.pos.y + keep.g.pivot.y - gs.pivot.y;
        const r = Math.max(3, Math.ceil(Math.abs(th - P.h) / 2) + 1);
        for (let dy = -r; dy <= r; dy++) for (let dx = -3; dx <= 3; dx++) {
          pos[id] = { x: px + dx, y: py + dy };
          paint(pos);
          const c = compare().bad;
          if (c < best.c - 1e-9) best = { c, f };
        }
      }
      img[id] = keep.img; pos[id] = keep.pos;
      if (best.f !== 1 && best.c < base - need) suggest[id] = best.f;
    }
    for (const [back, front] of Object.entries(FRONT_OF)) if (parts[back] && suggest[front] && !suggest[back] && perPart[back].visible < 0.5) suggest[back] = suggest[front];
    paint(pos);
  }

  // 6. the rig. Limb pivots sit on the joints found in step 2 (the pieces were cut around them); the neck turns in
  //    the middle of where the head overlaps the torso. `at` follows from the fitted places, so the rest pose is the
  //    same whichever pivot is chosen
  const GF = { ...G };
  if (parts.head) {
    const P = parts.head, top = pos.head.y, bottom = top + P.h - 1, torsoTop = pos.torso.y;
    let y = bottom >= torsoTop ? Math.round((Math.max(torsoTop, top) + bottom) / 2) - top : P.h - 1;
    y = Math.max(Math.floor(P.h * 0.5), Math.min(P.h - 1, y));
    GF.head = { ...G.head, pivot: { x: G.head.pivot.x, y } };
  }
  const rig = makeRig(parts, GF, pos, parentOf, zOrder, ref.by + 1, warnings);
  // joint heights above the feet line (pixel centres, like rig.js), and the limbs that were cut
  const up = row => J.feet + 0.5 - row;
  const pivotRow = id => (parts[id] ? pos[id].y + GF[id].pivot.y : null);
  const joints = {
    hip: parts.leg_front_upper ? up(pivotRow("leg_front_upper")) : null,
    knee: parts.leg_front_lower ? up(pivotRow("leg_front_lower")) : null,
    shoulder: parts.arm_front_upper ? up(pivotRow("arm_front_upper")) : null,
    elbow: parts.arm_front_lower ? up(pivotRow("arm_front_lower")) : null,
    hand: parts.arm_front_lower ? up(pos.arm_front_lower.y + G.arm_front_lower.fist.y) : null,
    torso: up(pivotRow("torso"))
  };
  const trims = Object.entries(pieceInfo).filter(([id, p]) => parts[id] && p.cut).map(([id, p]) => ({ id, cut: p.cut, from: p.from, to: p.to }));
  // the rest pose, aligned like the standing frame (ax, by)
  paint(pos);
  const restRgba = new Uint8ClampedArray(comp.buffer.slice(0));
  const b = contentBounds(restRgba, CW, CH);
  const rest = b ? { ...crop(restRgba, CW, CH, b), ax: pad + ref.ax - b.x, by: pad + ref.by - b.y } : null;
  // far from the standing picture: something is off
  if (match < 0.6) warnings.push(`拼回去的站立姿势和站立图差得多（像 ${Math.round(match * 100)}%），部件可能画错了或大小不对`);
  for (const id of ids) {
    const pp = perPart[id];
    if (pp.visible >= 0.5 && pp.match !== null && pp.match < 0.5) warnings.push(`${partName(id)}和站立图上那块不太像（${Math.round(pp.match * 100)}%）`);
  }
  for (const [id, fct] of Object.entries(suggest)) warnings.push(`${partName(id)}像是画${fct > 1 ? "小" : "大"}了，放大到 ${Math.round(fct * 100)}% 更像站立图`);
  return { rig, rest, match, same, perPart, suggest, joints, trims, warnings, cost: cur };
}

/**
 * rig object from fitted absolute positions (top-left of each part). Points are written as pixel centres
 * (index + 0.5, rig-spec.md: one kind per rig, like the grip in hands.js). The root's `at` is not used by rig.js
 * (the root stands on its own pixels): it is set to its pivot.
 */
function makeRig(parts, G, pos, parentOf, zOrder, height, warnings) {
  const c = v => v + 0.5;
  const list = zOrder.map(id => {
    const par = parentOf[id], pv = G[id].pivot;
    const at = par ? { x: c(pos[id].x + pv.x - pos[par].x), y: c(pos[id].y + pv.y - pos[par].y) } : { x: c(pv.x), y: c(pv.y) };
    return { id, rgba: parts[id].rgba, w: parts[id].w, h: parts[id].h, pivot: { x: c(pv.x), y: c(pv.y) }, parent: par, at, z: PART_SPEC[id].z };
  });
  let grip = null;
  if (parts.arm_front_lower) grip = { part: "arm_front_lower", x: c(G.arm_front_lower.fist.x), y: c(G.arm_front_lower.fist.y) };
  else warnings.push("没有近侧前臂，没有握点（拿不了武器）");
  return { version: 1, view: "right", height, parts: list, weaponZ: WEAPON_Z, grip };
}

/**
 * The rest pose of a rig (no rotation): parts painted in z order, the root on its own pixels, each child's pivot
 * on its parent's `at`; a part whose parent is missing is left out (as in rig.js).
 * Returns a frame { rgba, w, h, ax, by } (ax = the root pivot's column, by = the lowest row) or null.
 */
export function restFrame(rig) {
  if (!rig || !Array.isArray(rig.parts) || !rig.parts.length) return null;
  const byId = Object.fromEntries(rig.parts.filter(p => p && p.id && p.w > 0 && p.h > 0 && p.rgba).map(p => [p.id, p]));
  const tl = {};
  const place = (p, depth = 0) => {
    if (p.id in tl) return tl[p.id];
    if (!p.parent) return (tl[p.id] = { x: 0, y: 0 });
    const par = byId[p.parent];
    const q = par && depth < 20 ? place(par, depth + 1) : null;
    return (tl[p.id] = q ? { x: q.x + Math.round(p.at.x - p.pivot.x), y: q.y + Math.round(p.at.y - p.pivot.y) } : null);
  };
  const drawn = Object.values(byId).filter(p => place(p));
  if (!drawn.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of drawn) { const t = tl[p.id]; x0 = Math.min(x0, t.x); y0 = Math.min(y0, t.y); x1 = Math.max(x1, t.x + p.w); y1 = Math.max(y1, t.y + p.h); }
  const w = x1 - x0, h = y1 - y0, out = new Uint8ClampedArray(w * h * 4);
  for (const p of drawn.slice().sort((a, b) => a.z - b.z)) {
    const t = tl[p.id];
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
      const s = (y * p.w + x) * 4;
      if (p.rgba[s + 3] < 128) continue;
      out.set(p.rgba.subarray(s, s + 4), ((t.y - y0 + y) * w + t.x - x0 + x) * 4);
    }
  }
  const b = contentBounds(out, w, h);
  if (!b) return null;
  const c = crop(out, w, h, b);
  const root = drawn.find(p => p.id === "torso") || drawn.find(p => !p.parent) || drawn[0];
  return { rgba: c.rgba, w: c.w, h: c.h, ax: tl[root.id].x - x0 + Math.floor(root.pivot.x) - b.x, by: c.h - 1 };
}

/**
 * The whole step: cut the sheet, build the rig, and when some visible parts fit the standing picture better at
 * another size, cut those again at that size (from the AI picture, not by stretching pixels) and keep whichever
 * rig is closer. Same opts as cutParts (refFrame required for fitting).
 * Returns { cut, rig, rest, match, same, perPart, suggest, warnings, pass, partScale }.
 */
export function rigFromSheet(raw, W, H, opts = {}) {
  const cut1 = cutParts(raw, W, H, opts);
  const r1 = buildRig(cut1, opts.refFrame);
  let best = { cut: cut1, ...r1, pass: 1, partScale: opts.partScale || {} };
  const sug = r1.suggest || {};
  if (opts.refFrame && r1.rig && Object.keys(sug).length && opts.secondPass !== false) {
    const partScale = { ...(opts.partScale || {}) };
    for (const [id, f] of Object.entries(sug)) partScale[id] = (partScale[id] || 1) * f;
    const cut2 = cutParts(raw, W, H, { ...opts, partScale, pixelSize: cut1.pixelSize });
    Object.assign(cut2, { aiPixel: cut1.aiPixel, scale: cut1.scale, head: cut1.head });
    cut2.warnings = [...cut1.warnings.filter(w => !cut2.warnings.includes(w)), ...cut2.warnings];
    const r2 = buildRig(cut2, opts.refFrame, { suggest: false });
    if (r2.rig && r2.match > r1.match + 0.005) {
      const names = Object.keys(sug).map(partName).join("、");
      best = { cut: cut2, ...r2, pass: 2, partScale, warnings: [`${names}按站立图重新定了大小（像 ${Math.round(r1.match * 100)}% → ${Math.round(r2.match * 100)}%）`, ...r2.warnings] };
    }
  }
  return best;
}
