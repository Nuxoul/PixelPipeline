/**
 * Pure zero-dependency PNG Spritesheet Export Planner & Pixel Resampler.
 * Shared across Studio Browser UI, Electron Renderer, CLI, and automated unit tests.
 *
 * Supports:
 * - User-controlled cropping: "none" (default, never forcibly clips), "auto" (all-frame union AABB + padding), or "manual" (x, y, w, h)
 * - Target sizing by per-frame WxH OR by overall spritesheet W/H back-calculation
 * - Layouts: "horizontal" (Nx1), "vertical" (1xN), or "grid" (custom cols x rows)
 * - Optional frame spacing and Power-of-Two (POT) sheet alignment
 * - Resampling: "nearest" (default crisp pixel art) or "bilinear" (smooth downscale)
 */
import { clamp } from "./math.js";

export const DEFAULT_SPRITE_EXPORT_CONFIG = Object.freeze({
  cropMode: "none",          // "none" | "auto" | "manual"
  cropPadding: 4,            // px added on each side when cropMode === "auto"
  manualCrop: { x: 0, y: 0, w: 128, h: 128 },
  sizeMode: "frame",         // "frame" | "sheet"
  frameW: 128,
  frameH: 128,
  sheetTargetW: 1024,
  sheetTargetH: 1024,
  lockAspect: true,
  fitMode: "contain",        // "contain" | "stretch"
  layout: "horizontal",      // "horizontal" | "vertical" | "grid"
  gridCols: 6,
  spacing: 0,                // 0..16 px gap between frames
  potAlign: false,           // pad overall spritesheet to next Power-Of-Two
  resample: "nearest"        // "nearest" | "bilinear"
});

export function nextPowerOfTwo(v) {
  let p = 1;
  const target = Math.max(1, Math.ceil(v));
  while (p < target && p < 16384) p <<= 1;
  return p;
}

/**
 * Flatten dual-plane (back + front) RGBA buffers into a single straight-alpha RGBA buffer.
 */
export function flattenFrameRgba(front, back, width, height) {
  const len = width * height * 4;
  const out = new Uint8ClampedArray(len);
  if (back) out.set(back);
  if (!front) return out;
  for (let i = 0; i < len; i += 4) {
    const sa = front[i + 3] / 255;
    if (sa <= 0) continue;
    const da = out[i + 3] / 255;
    if (sa >= 0.999 || da <= 0) {
      out[i] = front[i];
      out[i + 1] = front[i + 1];
      out[i + 2] = front[i + 2];
      out[i + 3] = front[i + 3];
      continue;
    }
    const oa = sa + da * (1 - sa);
    if (oa <= 0) continue;
    const inv = 1 / oa;
    out[i] = Math.round((front[i] * sa + out[i] * da * (1 - sa)) * inv);
    out[i + 1] = Math.round((front[i + 1] * sa + out[i + 1] * da * (1 - sa)) * inv);
    out[i + 2] = Math.round((front[i + 2] * sa + out[i + 2] * da * (1 - sa)) * inv);
    out[i + 3] = Math.round(oa * 255);
  }
  return out;
}

/**
 * Compute tight union bounding box of non-transparent pixels across ALL frames.
 * Using the union AABB across the clip prevents frame-to-frame anchor jitter when auto-trimming.
 */
export function computeClipUnionBounds(frames, width, height, alphaThreshold = 4) {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (const fr of frames || []) {
    const layers = fr instanceof Uint8ClampedArray ? [fr] : [fr?.back, fr?.front].filter(Boolean);
    for (const buf of layers) {
      for (let y = 0; y < height; y++) {
        const row = y * width;
        for (let x = 0; x < width; x++) {
          if (buf[(row + x) * 4 + 3] > alphaThreshold) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }
    }
  }
  if (maxX < minX || maxY < minY) {
    return { empty: true, minX: 0, minY: 0, maxX: width - 1, maxY: height - 1, width, height };
  }
  return {
    empty: false,
    minX,
    minY,
    maxX,
    maxY,
    width: maxX - minX + 1,
    height: maxY - minY + 1
  };
}

/**
 * Resolve exact source crop rectangle, single-frame output size, grid cols/rows,
 * destination draw rectangle inside each frame cell, and final spritesheet WxH.
 * @param {any} [rawCfg]
 * @param {{ srcWidth?: number, srcHeight?: number, frameCount?: number, unionBounds?: any }} [meta]
 */
export function resolveSpriteExportPlan(rawCfg = {}, { srcWidth = 128, srcHeight = 128, frameCount = 24, unionBounds = null } = {}) {
  const cfg = { ...DEFAULT_SPRITE_EXPORT_CONFIG, ...(rawCfg || {}) };
  const sw = Math.max(1, Math.round(Number(srcWidth) || 128));
  const sh = Math.max(1, Math.round(Number(srcHeight) || 128));
  const N = Math.max(1, Math.round(Number(frameCount) || 1));

  // 1. Source crop rectangle
  let cropX = 0;
  let cropY = 0;
  let cropW = sw;
  let cropH = sh;

  if (cfg.cropMode === "auto" && unionBounds && !unionBounds.empty) {
    const pad = clamp(Math.round(Number(cfg.cropPadding) || 0), 0, 64);
    cropX = Math.max(0, unionBounds.minX - pad);
    cropY = Math.max(0, unionBounds.minY - pad);
    const x2 = Math.min(sw - 1, unionBounds.maxX + pad);
    const y2 = Math.min(sh - 1, unionBounds.maxY + pad);
    cropW = Math.max(1, x2 - cropX + 1);
    cropH = Math.max(1, y2 - cropY + 1);
  } else if (cfg.cropMode === "manual" && cfg.manualCrop) {
    const mc = cfg.manualCrop;
    cropX = clamp(Math.round(Number(mc.x) || 0), 0, sw - 1);
    cropY = clamp(Math.round(Number(mc.y) || 0), 0, sh - 1);
    cropW = clamp(Math.round(Number(mc.w) || sw), 1, sw - cropX);
    cropH = clamp(Math.round(Number(mc.h) || sh), 1, sh - cropY);
  }

  // 2. Grid cols / rows
  let cols = N;
  let rows = 1;
  if (cfg.layout === "vertical") {
    cols = 1;
    rows = N;
  } else if (cfg.layout === "grid") {
    cols = clamp(Math.round(Number(cfg.gridCols) || Math.ceil(Math.sqrt(N))), 1, N);
    rows = Math.max(1, Math.ceil(N / cols));
  }

  const spacing = clamp(Math.round(Number(cfg.spacing) || 0), 0, 16);

  // 3. Target single-frame W x H
  let frameW = clamp(Math.round(Number(cfg.frameW) || cropW), 8, 2048);
  let frameH = clamp(Math.round(Number(cfg.frameH) || cropH), 8, 2048);

  if (cfg.sizeMode === "sheet") {
    const targetSheetW = clamp(Math.round(Number(cfg.sheetTargetW) || (cropW * cols)), 16, 16384);
    const targetSheetH = clamp(Math.round(Number(cfg.sheetTargetH) || (cropH * rows)), 16, 16384);
    const availW = Math.max(8, targetSheetW - spacing * Math.max(0, cols - 1));
    const availH = Math.max(8, targetSheetH - spacing * Math.max(0, rows - 1));
    if (cfg.lockAspect) {
      // Fit cell preserving cropW/cropH aspect within target sheet bounds
      const scale = Math.min(availW / (cols * cropW), availH / (rows * cropH));
      frameW = clamp(Math.max(8, Math.floor(cropW * scale)), 8, 2048);
      frameH = clamp(Math.max(8, Math.floor(cropH * scale)), 8, 2048);
    } else {
      frameW = clamp(Math.max(8, Math.floor(availW / cols)), 8, 2048);
      frameH = clamp(Math.max(8, Math.floor(availH / rows)), 8, 2048);
    }
  }

  // 4. Inner draw rect inside each (frameW x frameH) cell
  let drawX = 0;
  let drawY = 0;
  let drawW = frameW;
  let drawH = frameH;
  if (cfg.fitMode !== "stretch") {
    const s = Math.min(frameW / cropW, frameH / cropH);
    drawW = Math.max(1, Math.round(cropW * s));
    drawH = Math.max(1, Math.round(cropH * s));
    drawX = Math.floor((frameW - drawW) * 0.5);
    drawY = Math.floor((frameH - drawH) * 0.5);
  }

  // 5. Final spritesheet dimensions
  const contentW = cols * frameW + Math.max(0, cols - 1) * spacing;
  const contentH = rows * frameH + Math.max(0, rows - 1) * spacing;
  const sheetW = cfg.potAlign ? nextPowerOfTwo(contentW) : contentW;
  const sheetH = cfg.potAlign ? nextPowerOfTwo(contentH) : contentH;

  return {
    cropRect: { x: cropX, y: cropY, w: cropW, h: cropH },
    frameW,
    frameH,
    drawRect: { x: drawX, y: drawY, w: drawW, h: drawH },
    cols,
    rows,
    spacing,
    contentW,
    contentH,
    sheetW,
    sheetH,
    frameCount: N,
    resample: cfg.resample === "bilinear" ? "bilinear" : "nearest",
    potAlign: Boolean(cfg.potAlign)
  };
}

/**
 * Resample a single cropped RGBA frame into a destination buffer cell at (cellX, cellY).
 * Uses straight-alpha nearest-neighbor or premultiplied-alpha bilinear filtering (zero dark fringes!).
 */
function blitResampledFrame(srcRgba, srcW, srcH, cropRect, dstRgba, dstW, dstH, cellX, cellY, drawRect, resample) {
  const { x: cx, y: cy, w: cw, h: ch } = cropRect;
  const { x: dx0, y: dy0, w: dw, h: dh } = drawRect;

  if (resample === "bilinear") {
    for (let py = 0; py < dh; py++) {
      const dstY = cellY + dy0 + py;
      if (dstY < 0 || dstY >= dstH) continue;
      const sy = cy + ((py + 0.5) / dh) * ch - 0.5;
      const y0 = clamp(Math.floor(sy), cy, cy + ch - 1);
      const y1 = clamp(y0 + 1, cy, cy + ch - 1);
      const fy = clamp(sy - y0, 0, 1);
      const wy0 = 1 - fy;
      const wy1 = fy;

      for (let px = 0; px < dw; px++) {
        const dstX = cellX + dx0 + px;
        if (dstX < 0 || dstX >= dstW) continue;
        const sx = cx + ((px + 0.5) / dw) * cw - 0.5;
        const x0 = clamp(Math.floor(sx), cx, cx + cw - 1);
        const x1 = clamp(x0 + 1, cx, cx + cw - 1);
        const fx = clamp(sx - x0, 0, 1);
        const wx0 = 1 - fx;
        const wx1 = fx;

        const i00 = (y0 * srcW + x0) * 4;
        const i10 = (y0 * srcW + x1) * 4;
        const i01 = (y1 * srcW + x0) * 4;
        const i11 = (y1 * srcW + x1) * 4;

        const w00 = wx0 * wy0;
        const w10 = wx1 * wy0;
        const w01 = wx0 * wy1;
        const w11 = wx1 * wy1;

        const a00 = srcRgba[i00 + 3] / 255;
        const a10 = srcRgba[i10 + 3] / 255;
        const a01 = srcRgba[i01 + 3] / 255;
        const a11 = srcRgba[i11 + 3] / 255;

        const oa = a00 * w00 + a10 * w10 + a01 * w01 + a11 * w11;
        if (oa <= 0.002) continue;

        const inv = 1 / oa;
        const r = (srcRgba[i00] * a00 * w00 + srcRgba[i10] * a10 * w10 + srcRgba[i01] * a01 * w01 + srcRgba[i11] * a11 * w11) * inv;
        const g = (srcRgba[i00 + 1] * a00 * w00 + srcRgba[i10 + 1] * a10 * w10 + srcRgba[i01 + 1] * a01 * w01 + srcRgba[i11 + 1] * a11 * w11) * inv;
        const b = (srcRgba[i00 + 2] * a00 * w00 + srcRgba[i10 + 2] * a10 * w10 + srcRgba[i01 + 2] * a01 * w01 + srcRgba[i11 + 2] * a11 * w11) * inv;

        const di = (dstY * dstW + dstX) * 4;
        dstRgba[di] = Math.round(clamp(r, 0, 255));
        dstRgba[di + 1] = Math.round(clamp(g, 0, 255));
        dstRgba[di + 2] = Math.round(clamp(b, 0, 255));
        dstRgba[di + 3] = Math.round(clamp(oa * 255, 0, 255));
      }
    }
    return;
  }

  // Nearest-neighbor pixel-crisp resampling
  for (let py = 0; py < dh; py++) {
    const dstY = cellY + dy0 + py;
    if (dstY < 0 || dstY >= dstH) continue;
    const sy = clamp(cy + Math.floor(((py + 0.5) / dh) * ch), cy, cy + ch - 1);
    const sRow = sy * srcW;
    const dRow = dstY * dstW;
    for (let px = 0; px < dw; px++) {
      const dstX = cellX + dx0 + px;
      if (dstX < 0 || dstX >= dstW) continue;
      const sx = clamp(cx + Math.floor(((px + 0.5) / dw) * cw), cx, cx + cw - 1);
      const si = (sRow + sx) * 4;
      const a = srcRgba[si + 3];
      if (a === 0) continue;
      const di = (dRow + dstX) * 4;
      dstRgba[di] = srcRgba[si];
      dstRgba[di + 1] = srcRgba[si + 1];
      dstRgba[di + 2] = srcRgba[si + 2];
      dstRgba[di + 3] = a;
    }
  }
}

/**
 * Render a single preview frame using the resolved export plan (for fast interactive modal preview).
 */
export function buildExportPreviewFrameRgba(frame, srcWidth, srcHeight, plan) {
  const flat = frame instanceof Uint8ClampedArray
    ? frame
    : flattenFrameRgba(frame?.front, frame?.back, srcWidth, srcHeight);
  const out = new Uint8ClampedArray(plan.frameW * plan.frameH * 4);
  blitResampledFrame(
    flat,
    srcWidth,
    srcHeight,
    plan.cropRect,
    out,
    plan.frameW,
    plan.frameH,
    0,
    0,
    plan.drawRect,
    plan.resample
  );
  return out;
}

/**
 * Compose the full PNG spritesheet RGBA buffer for all frames according to `plan`.
 */
export function buildSpriteSheetRgba(frames, srcWidth, srcHeight, plan) {
  const { sheetW, sheetH, frameW, frameH, cols, spacing, cropRect, drawRect, resample } = plan;
  const out = new Uint8ClampedArray(sheetW * sheetH * 4);
  const count = Math.min(plan.frameCount, (frames || []).length);
  for (let f = 0; f < count; f++) {
    const col = f % cols;
    const row = Math.floor(f / cols);
    const cellX = col * (frameW + spacing);
    const cellY = row * (frameH + spacing);
    const fr = frames[f];
    const flat = fr instanceof Uint8ClampedArray
      ? fr
      : flattenFrameRgba(fr?.front, fr?.back, srcWidth, srcHeight);
    blitResampledFrame(flat, srcWidth, srcHeight, cropRect, out, sheetW, sheetH, cellX, cellY, drawRect, resample);
  }
  return out;
}
