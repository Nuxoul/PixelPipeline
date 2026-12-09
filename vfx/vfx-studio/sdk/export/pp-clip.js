/**
 * An effect as a strip of cells for the pixel workbench (PixelPipeline addition, not in upstream anormal-vfx-pix): the skeleton editor fires effects
 * from keyframes (docs/动画特效-接口约定.md). No node: imports, so the page can use effectMarks() too.
 *
 *   effectMarks(file, render, project)  → { body, ground, hand, part }, each { x, y } = a whole pixel of the UNCUT canvas: the pixel that goes onto that
 *                                         point of a character
 *   buildClip({ file, render, project }) → the cut strip: { fps, count, loop, w, h, marks, ax, ay, hit, hitFrame, travel, trimStart, trimStartSec,
 *                                         anchor, front: rgba, back: rgba | null }; null when nothing is ever drawn
 *
 * Where an effect belongs on a character. The built-in effects are drawn around the reference figure of the preview (app/stage-panel.js), so
 *   body, ground   = where that figure's middle / feet are: a slash goes around him the way it does in the preview
 *   hand, part     = the middle of the canvas: something hung on a hand comes out of the hand
 * Things that fly start at their head, beams where they begin: there all four are the same pixel.
 */
import { prepareFrames, buildHeadTargets } from "./engine-export.js";
import { BEAM_DEFAULTS } from "../core/beam.js";

/** the reference figure's height (the old page's pp/ref-figure.js) and how much lower the preview draws ground effects (22 screen pixels at zoom 2) */
const REF_HEIGHT = 54, GROUND_LOWER = 11;
/** whose place on the figure an effect has by itself: anchor.type → mark */
const MARK_OF = { body: "body", target: "body", weapon: "body", ground: "ground", caster: "hand", caster_to_target: "hand" };

const at = (x, y) => ({ x: Math.floor(x), y: Math.floor(y) });

/** does it start at a head / a muzzle? → { x, y, flies } (continuous canvas coordinates), null = it is drawn around somebody */
function originOf(file, render, project) {
  const mode = file?.playback?.mode, type = file?.anchor?.type;
  if (mode !== "travel" && type !== "caster_to_target") return null;
  const layers = project?.layers || [], heads = layers.filter(l => l.kind === "projectile");
  if (heads.length) {
    const first = buildHeadTargets(render, { layers: heads }).targets[0];
    if (first) return { x: first.x, y: first.y, flies: mode === "travel", layers: heads };
  }
  const beam = layers.find(l => l.kind === "beam");
  if (beam) { const [x, y] = beam.beam?.start || BEAM_DEFAULTS.start; return { x, y, flies: false }; }
  return null;
}

export function effectMarks(file, render, project) {
  const W = render.width, H = render.height, o = originOf(file, render, project);
  if (o) {
    // (a head is put on the canvas middle by whole pixels, see prepareFrames: the same rounding here)
    const p = o.flies ? { x: W / 2 - Math.round(W / 2 - o.x), y: H / 2 - Math.round(H / 2 - o.y) } : at(o.x, o.y);
    return { body: p, ground: p, hand: p, part: p };
  }
  const type = file?.anchor?.type || "weapon", around = type === "body" || type === "target" || type === "ground";
  // (the figure stands in the 128 x 128 in the middle of the picture, whatever size that has)
  const x = W / 2 - (around ? 0 : 128 * 0.08), feet = Math.round(H / 2 + 128 * (around ? 0.325 : 0.32)) - 1 - (type === "ground" ? GROUND_LOWER : 0), mid = at(W / 2, H / 2);
  return { body: at(x, feet - REF_HEIGHT / 2), ground: at(x, feet), hand: mid, part: mid };
}

/** the same render with room around it: moving a frame onto its head must not cut anything off */
function padded(render, P) {
  // (and square: prepareFrames gives square frames)
  const { width: W, height: H } = render, w = Math.max(W, H) + 2 * P, h = w, px = (w - W) >> 1, py = (h - H) >> 1;
  const grow = src => {
    const out = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < H; y++) out.set(src.subarray(y * W * 4, (y + 1) * W * 4), ((y + py) * w + px) * 4);
    return out;
  };
  return {
    ...render, width: w, height: h, frames: render.frames.map(f => ({ front: grow(f.front), back: grow(f.back) })),
    telemetry: (render.telemetry || []).map(t => (t.headX == null || t.headY == null ? t : { ...t, headX: t.headX + px, headY: t.headY + py }))
  };
}

export function buildClip({ file, render, project }) {
  const marks = effectMarks(file, render, project), o = originOf(file, render, project), flies = Boolean(o?.flies);
  let P = 0;
  if (flies) for (const t of buildHeadTargets(render, { layers: o.layers }).targets) if (t) P = Math.max(P, Math.ceil(Math.abs(render.width / 2 - t.x)) + 1, Math.ceil(Math.abs(render.height / 2 - t.y)) + 1);
  const big = P || render.width !== render.height ? padded(render, P) : render, W = big.width, H = big.height, px = (W - render.width) >> 1, py = (H - render.height) >> 1;
  const prep = prepareFrames(big, flies ? { ...project, layers: o.layers } : project, file, { anchor: flies ? "head" : "none", trim: "none", margin: 0, trimFrames: true });
  const N = prep.N;

  // the smallest box that holds every frame
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (const buf of prep.merged) for (let y = 0, i = 3; y < H; y++) for (let x = 0; x < W; x++, i += 4) if (buf[i]) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0) return null;
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  const strip = frames => {
    const out = new Uint8ClampedArray(w * N * h * 4);
    frames.forEach((buf, k) => { for (let y = 0; y < h; y++) out.set(buf.subarray(((y + y0) * W + x0) * 4, ((y + y0) * W + x0 + w) * 4), (y * w * N + k * w) * 4); });
    return out;
  };

  // flying: every cell has the head on the same pixel, path = how far the head is from where it started
  let travel = null, cellMarks;
  if (flies) {
    const head = { x: W / 2 - x0, y: H / 2 - y0 }, from = marks.hand, mid = { x: render.width / 2, y: render.height / 2 };
    const path = prep.shifts.map(([sx, sy]) => [mid.x - sx - from.x, mid.y - sy - from.y]), frames = Math.max(1, Math.round(prep.travelSec * prep.fps)), end = path[Math.min(path.length, frames) - 1];
    const dist = Math.hypot(end[0], end[1]), sec = frames / prep.fps;
    cellMarks = { body: head, ground: head, hand: head, part: head };
    travel = { path, frames, sec: +sec.toFixed(4), dist: +dist.toFixed(2), speed: +(dist / sec).toFixed(2), angle: +(Math.atan2(end[1], end[0]) * 180 / Math.PI).toFixed(2) || 0 };
  } else cellMarks = Object.fromEntries(Object.entries(marks).map(([k, m]) => [k, { x: m.x + px - x0, y: m.y + py - y0 }]));
  const own = cellMarks[MARK_OF[prep.anchorType] || "body"];
  return {
    fps: prep.fps, count: N, loop: prep.mode === "loop", w, h, marks: cellMarks, ax: own.x, ay: own.y,
    hit: prep.hitFrames, hitFrame: prep.hitFrame, travel, trimStart: prep.trimStart, trimStartSec: prep.trimStartSec, anchor: prep.anchorType,
    front: strip(prep.front), back: prep.hasBack ? strip(prep.back) : null
  };
}
