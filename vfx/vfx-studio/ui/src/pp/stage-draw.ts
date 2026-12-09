/**
 * PixelPipeline: how the stage is painted in the game view: a scene, somebody in it, the effect behind and in front of him. The canvas is STAGE × STAGE.
 *   zoomOf(file, w, h)     stage pixels of one pixel of the effect. What the file says (1, 2, 3) is for a picture of 128 × 128; bigger ones are shown as big as that
 *   gamePlace(file, w, h)  where the effect's picture lies on the stage
 *   paintGame(…)           everything, with the reference figure (or the training dummy when that is off)
 */
import { clamp } from "@sdk/core/math.js";
import type { VfxFile } from "@ui/types/studio";
import { drawTrainingDummy } from "./stage-dummy.js";
import { drawStageBackdrop } from "./stage-scenes.js";
import { drawRefFigure } from "./stage-ref-figure";
import type { RefFigure } from "./stage-state";

export const STAGE = 320, HOME = 128;
export interface Rect { x: number; y: number; w: number; h: number }
/** the effect's picture is turned and mirrored around this point of the stage */
export interface StageTurn { x: number; y: number; angle: number; flip: boolean }
export interface Buffers { front: Uint8ClampedArray; back: Uint8ClampedArray }

export const MODES = ["weapon", "target", "ground", "caster_to_target", "body"];
export const modeOf = (file: VfxFile) => { const t = file.anchor?.type || "weapon"; return MODES.includes(t) ? t : "weapon"; };
export const zoomOf = (file: VfxFile, w: number, h: number) => clamp(Number(file.stage?.zoom ?? 2) || 2, 1, 3) * Math.min(1, HOME / Math.max(w, h, 1));

const scratch = document.createElement("canvas");
export function drawLayer(ctx: CanvasRenderingContext2D, px: Uint8ClampedArray | undefined | null, w: number, h: number, r: Rect, turn?: StageTurn | null) {
  if (!px || px.length !== w * h * 4) return;
  if (scratch.width !== w || scratch.height !== h) { scratch.width = w; scratch.height = h; }
  scratch.getContext("2d")!.putImageData(new ImageData(px as Uint8ClampedArray<ArrayBuffer>, w, h), 0, 0);
  if (!turn || (!turn.angle && !turn.flip)) { ctx.drawImage(scratch, r.x, r.y, r.w, r.h); return; }
  ctx.save();
  ctx.translate(turn.x, turn.y);
  ctx.rotate(turn.angle * Math.PI / 180);
  if (turn.flip) ctx.scale(-1, 1);
  ctx.drawImage(scratch, r.x - turn.x, r.y - turn.y, r.w, r.h);
  ctx.restore();
}

export function drawScene(ctx: CanvasRenderingContext2D, file: VfxFile, sec: number) {
  ctx.save();
  ctx.scale(STAGE / 160, STAGE / 160);
  drawStageBackdrop(ctx, 160, 160, file.stage?.scene || "cathedral", sec);
  ctx.restore();
}

/** (effects on the ground are drawn lower than the rest: sdk/export/pp-clip.js GROUND_LOWER) */
export function gamePlace(file: VfxFile, w: number, h: number): Rect {
  const z = zoomOf(file, w, h);
  return { x: Math.round((STAGE - w * z) / 2), y: Math.round((STAGE - h * z) / 2 + (modeOf(file) === "ground" ? 11 * z : 0)), w: Math.round(w * z), h: Math.round(h * z) };
}

/** where something that flies begins and ends on the effect's picture (of 128 × 128: where the figures have always stood) */
function flight(R: any, w: number, h: number) {
  const usual = { x0: (w - HOME) / 2 + 18, x1: (w - HOME) / 2 + 108, y: (h - HOME) / 2 + 66 };
  if (w === HOME && h === HOME) return usual;
  const heads = (R?.telemetry || []).filter((t: any) => Number.isFinite(t.headX) && Number.isFinite(t.headY)).sort((a: any, b: any) => a.frame - b.frame);
  return heads.length ? { x0: heads[0].headX, x1: heads.at(-1).headX, y: heads[0].headY } : usual;
}

export function paintGame(ctx: CanvasRenderingContext2D, file: VfxFile, R: any, shown: Buffers | null, frame: number, w: number, h: number, ref: RefFigure, sec: number) {
  const mode = modeOf(file), z = zoomOf(file, w, h), at = gamePlace(file, w, h), flies = mode === "caster_to_target", trigger = file.stage?.triggerFrame ?? 6;
  const hitAt = flies ? (R?.telemetry || []).find((t: any) => (t.impact || 0) >= 0.7)?.frame ?? trigger : trigger;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  if (mode === "ground" && frame >= trigger && frame < trigger + 6) {
    const fade = 1 - (frame - trigger) / 6;
    ctx.translate(Math.round(Math.sin(frame * 27.3) * 4 * fade), Math.round(Math.cos(frame * 31.7) * 3 * fade));
  }
  drawScene(ctx, file, sec);
  drawLayer(ctx, shown?.back, w, h, at);
  // the figure stands in the 128 x 128 in the middle of the picture, whatever size that has (as effectMarks says)
  const x = (v: number) => STAGE / 2 + (v - 0.5) * HOME * z, y = (v: number) => STAGE / 2 + (v - 0.5) * HOME * z;
  const hit = (f: number) => { const dt = frame - f; return { flash: dt >= 0 && dt <= 2, recoil: dt >= 0 && dt < 10 ? Math.round(Math.sin((dt / 10) * Math.PI) * 3) : 0 }; };
  const dummy = (cx: number, t: number) => { ctx.save(); ctx.scale(2, 2); drawTrainingDummy(ctx, cx, 121.6, frame, t); ctx.restore(); };
  if (flies) {
    const f = flight(R, w, h), sx = (v: number) => STAGE / 2 + (v - w / 2) * z, sy = (v: number) => STAGE / 2 + (v - h / 2) * z;
    if (ref.show) {
      drawRefFigure(ctx, sx(f.x0 - 16.08), sy(f.y + 39.6), z, ref.height, { facing: 1, label: true });
      drawRefFigure(ctx, sx(f.x1 - 2.4), sy(f.y + 39.6), z, ref.height, { facing: -1, ...hit(hitAt) });
    } else dummy(121.6, hitAt);
    // where it begins
    ctx.strokeStyle = "rgba(255,255,255,0.22)"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(sx(f.x0 - 12), sy(f.y - 2), 5 * z, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,0.38)"; ctx.fillRect(sx(f.x0 - 12) - 2, sy(f.y - 2) - 2, 4, 4);
  } else if (ref.show) {
    if (mode === "weapon") drawRefFigure(ctx, x(0.42), y(0.82), z, ref.height, { facing: 1, label: true });
    else drawRefFigure(ctx, x(0.5), y(0.825), z, ref.height, { facing: 1, label: true, ...(mode === "body" ? {} : hit(trigger)) });
  } else if (mode !== "weapon") dummy(80, mode === "body" ? -999 : trigger);
  drawLayer(ctx, shown?.front, w, h, at);
  ctx.restore();
  delete ctx.canvas.dataset.ppRig;
}

/** upstream's reference grid and the edge of a picture that isn't 128 × 128, over the game view */
export function paintEdges(ctx: CanvasRenderingContext2D, w: number, h: number, r: Rect, grid: number, turn?: StageTurn | null) {
  ctx.save();
  if (turn) { ctx.translate(turn.x, turn.y); ctx.rotate(turn.angle * Math.PI / 180); if (turn.flip) ctx.scale(-1, 1); ctx.translate(-turn.x, -turn.y); }
  ctx.lineWidth = 1;
  if (grid > 0) {
    ctx.strokeStyle = "rgba(180, 200, 230, 0.16)";
    ctx.beginPath();
    for (let v = grid; v < w; v += grid) { const x = Math.round(r.x + (v / w) * r.w) + 0.5; ctx.moveTo(x, r.y); ctx.lineTo(x, r.y + r.h); }
    for (let v = grid; v < h; v += grid) { const y = Math.round(r.y + (v / h) * r.h) + 0.5; ctx.moveTo(r.x, y); ctx.lineTo(r.x + r.w, y); }
    ctx.stroke();
  }
  if (grid > 0 || w !== HOME || h !== HOME) {
    ctx.strokeStyle = "rgba(255, 255, 255, 0.28)";
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
  }
  ctx.restore();
}
