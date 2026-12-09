/**
 * Pixel-Space 2D Affine Transform & Tight Bounds Measurement for IndexSurface.
 * Transforms white-box semantic buffers (levels 1..6 + rotated flow vectors + light glow)
 * via inverse nearest-neighbor resampling BEFORE composition, keeping silhouettes razor-sharp.
 */
import { clamp } from "./math.js";

export const DEFAULT_TRANSFORM = Object.freeze({
  x: 0,
  y: 0,
  scaleX: 1,
  scaleY: 1,
  rotationDeg: 0,
  pivotX: 64,
  pivotY: 64,
  flipX: false,
  flipY: false
});

function finiteOr(v, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function clampScale(v) {
  const n = finiteOr(v, 1);
  const abs = clamp(Math.abs(n), 0.08, 4.0);
  return n < 0 ? -abs : abs;
}

/**
 * Normalize raw `transform` + optional legacy (`offsetX`, `offsetY`, `scale`) fields into a canonical transform.
 */
/**
 * @param {any} [raw]
 * @param {any} [legacy]
 * @param {number} [stageW]
 * @param {number} [stageH]
 */
export function normalizeTransform(raw = null, legacy = null, stageW = 128, stageH = 128) {
  const r = raw && typeof raw === "object" ? raw : {};
  const leg = legacy && typeof legacy === "object" ? legacy : {};
  const defPx = stageW * 0.5;
  const defPy = stageH * 0.5;
  const legacyScale = leg.scale !== undefined ? finiteOr(leg.scale, 1) : 1;

  return {
    x: clamp(finiteOr(r.x, finiteOr(leg.offsetX, 0)), -512, 512),
    y: clamp(finiteOr(r.y, finiteOr(leg.offsetY, 0)), -512, 512),
    scaleX: clampScale(r.scaleX !== undefined ? r.scaleX : legacyScale),
    scaleY: clampScale(r.scaleY !== undefined ? r.scaleY : legacyScale),
    rotationDeg: finiteOr(r.rotationDeg, 0),
    pivotX: clamp(finiteOr(r.pivotX, defPx), -128, stageW + 128),
    pivotY: clamp(finiteOr(r.pivotY, defPy), -128, stageH + 128),
    flipX: Boolean(r.flipX),
    flipY: Boolean(r.flipY)
  };
}

export function isIdentityTransform(tf) {
  if (!tf) return true;
  return (
    Math.abs(tf.x || 0) < 0.25 &&
    Math.abs(tf.y || 0) < 0.25 &&
    Math.abs((tf.scaleX ?? 1) - 1) < 1e-3 &&
    Math.abs((tf.scaleY ?? 1) - 1) < 1e-3 &&
    Math.abs((tf.rotationDeg ?? 0) % 360) < 0.05 &&
    !tf.flipX &&
    !tf.flipY
  );
}

/**
 * Compose a parent (e.g., composite node) transform onto a child layer's local transform.
 * Preserves child squash/stretch/rotation while letting the parent translate, scale, rotate, or flip the whole group.
 * @param {any} [parentRaw]
 * @param {any} [childRaw]
 * @param {number} [stageW]
 * @param {number} [stageH]
 */
export function composeTransform(parentRaw = null, childRaw = null, stageW = 128, stageH = 128) {
  const p = normalizeTransform(parentRaw, null, stageW, stageH);
  const c = normalizeTransform(childRaw, null, stageW, stageH);
  if (isIdentityTransform(p)) return c;
  if (isIdentityTransform(c)) return p;

  const psx = p.flipX ? -p.scaleX : p.scaleX;
  const psy = p.flipY ? -p.scaleY : p.scaleY;
  const rad = (p.rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const rx = c.x * psx;
  const ry = c.y * psy;
  const tx = rx * cos - ry * sin + p.x;
  const ty = rx * sin + ry * cos + p.y;

  return normalizeTransform(
    {
      x: Number(tx.toFixed(2)),
      y: Number(ty.toFixed(2)),
      scaleX: clampScale(c.scaleX * p.scaleX),
      scaleY: clampScale(c.scaleY * p.scaleY),
      rotationDeg: Number(((c.rotationDeg || 0) + (p.rotationDeg || 0)).toFixed(2)),
      pivotX: c.pivotX,
      pivotY: c.pivotY,
      flipX: Boolean(p.flipX) !== Boolean(c.flipX),
      flipY: Boolean(p.flipY) !== Boolean(c.flipY)
    },
    null,
    stageW,
    stageH
  );
}

export function transformPoint(px, py, tf) {
  const n = normalizeTransform(tf);
  const sx = n.flipX ? -n.scaleX : n.scaleX;
  const sy = n.flipY ? -n.scaleY : n.scaleY;
  const lx = (px - n.pivotX) * sx;
  const ly = (py - n.pivotY) * sy;
  const rad = (n.rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return [
    lx * cos - ly * sin + n.pivotX + n.x,
    lx * sin + ly * cos + n.pivotY + n.y
  ];
}

/**
 * Scan exact tight AABB of non-zero level pixels in `surf`.
 * Uses 32-bit word fast-path when width is divisible by 4 (~0.005ms for 128x128).
 */
export function measureSurfaceBounds(surf) {
  const { w, h, level } = surf;
  let minX = w, minY = h, maxX = -1, maxY = -1;

  if ((w & 3) === 0 && level.byteOffset % 4 === 0) {
    const wordsPerRow = w >> 2;
    const u32 = new Uint32Array(level.buffer, level.byteOffset, wordsPerRow * h);
    for (let y = 0; y < h; y++) {
      const wRow = y * wordsPerRow;
      let rowNonZero = false;
      for (let k = 0; k < wordsPerRow; k++) {
        if (u32[wRow + k] !== 0) {
          rowNonZero = true;
          break;
        }
      }
      if (!rowNonZero) continue;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      const bRow = y * w;
      for (let x = 0; x < w; x++) {
        if (level[bRow + x] > 0) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
        }
      }
    }
  } else {
    for (let y = 0; y < h; y++) {
      const bRow = y * w;
      for (let x = 0; x < w; x++) {
        if (level[bRow + x] > 0) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
  }

  if (maxX < minX || maxY < minY) return null;
  return { minX, minY, maxX, maxY };
}

function detectOuterDarkRim(surf, bounds) {
  if (!bounds) return false;
  const { w, h, level } = surf;
  const y0 = Math.max(1, bounds.minY);
  const y1 = Math.min(h - 2, bounds.maxY);
  const x0 = Math.max(1, bounds.minX);
  const x1 = Math.min(w - 2, bounds.maxX);
  let rimHits = 0;
  let checked = 0;
  for (let y = y0; y <= y1; y++) {
    const row = y * w;
    for (let x = x0; x <= x1; x++) {
      const i = row + x;
      if (level[i] !== 1) continue;
      if (!level[i - 1] || !level[i + 1] || !level[i - w] || !level[i + w]) {
        if (level[i - 1] >= 2 || level[i + 1] >= 2 || level[i - w] >= 2 || level[i + w] >= 2) {
          rimHits++;
          if (rimHits >= 4) return true;
        }
      }
      checked++;
      if (checked > 256 && rimHits === 0) return false;
    }
  }
  return rimHits > 0;
}

/**
 * Inverse affine warp from `src` IndexSurface into cleared `dst` IndexSurface.
 * Preserves sharp palette levels 1..6, rotates flow vectors, warps Bayer glow,
 * and repairs any 1px outer dark-rim gaps caused by non-uniform downscale or rotation.
 */
export function warpIndexSurface(src, dst, rawTf, opts = {}) {
  const tf = normalizeTransform(rawTf, null, src.w, src.h);
  const levelBounds = measureSurfaceBounds(src);
  const hasLight = src.hasLightDirty ? src.hasLightDirty() : true;
  const hasSoft = Boolean(src.softAlpha && src.hasSoftDirty?.());
  if (!levelBounds && !hasLight && !hasSoft) {
    return { warped: false, bounds: null, transform: tf };
  }

  let baseMinX = src.w, baseMaxX = -1, baseMinY = src.h, baseMaxY = -1;
  if (levelBounds) {
    baseMinX = Math.min(baseMinX, levelBounds.minX);
    baseMaxX = Math.max(baseMaxX, levelBounds.maxX);
    baseMinY = Math.min(baseMinY, levelBounds.minY);
    baseMaxY = Math.max(baseMaxY, levelBounds.maxY);
  }
  if (hasLight) {
    baseMinX = Math.min(baseMinX, src.lightMinX);
    baseMaxX = Math.max(baseMaxX, src.lightMaxX);
    baseMinY = Math.min(baseMinY, src.lightMinY);
    baseMaxY = Math.max(baseMaxY, src.lightMaxY);
  }
  if (hasSoft) {
    baseMinX = Math.min(baseMinX, src.softMinX);
    baseMaxX = Math.max(baseMaxX, src.softMaxX);
    baseMinY = Math.min(baseMinY, src.softMinY);
    baseMaxY = Math.max(baseMaxY, src.softMaxY);
  }

  if (baseMaxX < baseMinX || baseMaxY < baseMinY) {
    return { warped: false, bounds: null, transform: tf };
  }

  const sxSign = tf.flipX ? -tf.scaleX : tf.scaleX;
  const sySign = tf.flipY ? -tf.scaleY : tf.scaleY;
  const rad = (tf.rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const invSX = 1 / sxSign;
  const invSY = 1 / sySign;
  const tx = tf.pivotX + tf.x;
  const ty = tf.pivotY + tf.y;

  // Map source AABB corners to tighten destination scan loop
  const corners = [
    transformPoint(baseMinX - 1, baseMinY - 1, tf),
    transformPoint(baseMaxX + 1, baseMinY - 1, tf),
    transformPoint(baseMinX - 1, baseMaxY + 1, tf),
    transformPoint(baseMaxX + 1, baseMaxY + 1, tf)
  ];
  let dx0 = dst.w - 1, dx1 = 0, dy0 = dst.h - 1, dy1 = 0;
  for (const [cx, cy] of corners) {
    if (cx < dx0) dx0 = cx;
    if (cx > dx1) dx1 = cx;
    if (cy < dy0) dy0 = cy;
    if (cy > dy1) dy1 = cy;
  }
  dx0 = Math.max(0, Math.floor(dx0) - 1);
  dx1 = Math.min(dst.w - 1, Math.ceil(dx1) + 1);
  dy0 = Math.max(0, Math.floor(dy0) - 1);
  dy1 = Math.min(dst.h - 1, Math.ceil(dy1) + 1);

  if (dx1 < dx0 || dy1 < dy0) {
    return { warped: true, bounds: null, transform: tf };
  }

  const { w: sw, h: sh } = src;
  const { w: dw, h: dh } = dst;
  const sLevel = src.level, sTint = src.tint, sZone = src.zone, sFx = src.flowX, sFy = src.flowY, sU = src.ucoord;
  const sLight = src.light, sLightTint = src.lightTint;
  const sSoftLv = src.softLevel, sSoftA = src.softAlpha, sSoftTint = src.softTint, sSoftZone = src.softZone;
  const dLevel = dst.level, dTint = dst.tint, dZone = dst.zone, dFx = dst.flowX, dFy = dst.flowY, dU = dst.ucoord;
  const dLight = dst.light, dLightTint = dst.lightTint;
  const dSoftLv = dst.softLevel, dSoftA = dst.softAlpha, dSoftTint = dst.softTint, dSoftZone = dst.softZone;

  const rotFlipX = tf.flipX ? -1 : 1;
  const rotFlipY = tf.flipY ? -1 : 1;
  const hadOuterRim = opts.repairDarkRim !== false && detectOuterDarkRim(src, levelBounds);

  let outMinX = dw, outMinY = dh, outMaxX = -1, outMaxY = -1;
  let lMinX = dw, lMinY = dh, lMaxX = -1, lMaxY = -1;
  let sfMinX = dw, sfMinY = dh, sfMaxX = -1, sfMaxY = -1;

  for (let y = dy0; y <= dy1; y++) {
    const ry = y - ty;
    const dRow = y * dw;
    const inInnerY = y >= 1 && y < dh - 1;
    for (let x = dx0; x <= dx1; x++) {
      const rx = x - tx;
      // Rotate by -rad then unscale
      const lx = rx * cos + ry * sin;
      const ly = -rx * sin + ry * cos;
      const sxi = Math.round(lx * invSX + tf.pivotX);
      const syi = Math.round(ly * invSY + tf.pivotY);
      if (sxi < 0 || sxi >= sw || syi < 0 || syi >= sh) continue;

      const si = syi * sw + sxi;
      const di = dRow + x;

      if (inInnerY && x >= 1 && x < dw - 1) {
        const lv = sLevel[si];
        if (lv > 0) {
          dLevel[di] = lv;
          dTint[di] = sTint[si];
          dZone[di] = sZone[si];
          dU[di] = sU[si];
          const fx = sFx[si] * rotFlipX;
          const fy = sFy[si] * rotFlipY;
          if (fx || fy) {
            dFx[di] = fx * cos - fy * sin;
            dFy[di] = fx * sin + fy * cos;
          }
          if (x < outMinX) outMinX = x;
          if (x > outMaxX) outMaxX = x;
          if (y < outMinY) outMinY = y;
          if (y > outMaxY) outMaxY = y;
        }
      }

      const lg = sLight[si];
      if (lg > 0.02) {
        dLight[di] = lg;
        dLightTint[di] = sLightTint[si];
        if (x < lMinX) lMinX = x;
        if (x > lMaxX) lMaxX = x;
        if (y < lMinY) lMinY = y;
        if (y > lMaxY) lMaxY = y;
      }

      if (hasSoft && inInnerY && x >= 1 && x < dw - 1) {
        const sa = sSoftA[si];
        if (sa > 0.015) {
          dSoftLv[di] = sSoftLv[si];
          dSoftA[di] = sa;
          dSoftTint[di] = sSoftTint[si];
          dSoftZone[di] = sSoftZone[si];
          if (x < sfMinX) sfMinX = x;
          if (x > sfMaxX) sfMaxX = x;
          if (y < sfMinY) sfMinY = y;
          if (y > sfMaxY) sfMaxY = y;
        }
      }
    }
  }

  // Repair 1px outer dark rim gaps if non-uniform downscale or rotation dropped boundary rim pixels
  const needsRimRepair = hadOuterRim && (Math.abs(tf.scaleX) < 0.98 || Math.abs(tf.scaleY) < 0.98 || Math.abs(tf.rotationDeg % 90) > 0.5);
  if (needsRimRepair && outMaxX >= outMinX) {
    const rx0 = Math.max(1, outMinX - 1);
    const rx1 = Math.min(dw - 2, outMaxX + 1);
    const ry0 = Math.max(1, outMinY - 1);
    const ry1 = Math.min(dh - 2, outMaxY + 1);
    const snapshot = dLevel.slice();
    for (let y = ry0; y <= ry1; y++) {
      const row = y * dw;
      for (let x = rx0; x <= rx1; x++) {
        const i = row + x;
        if (snapshot[i] > 0) continue;
        let maxN = 0, nIdx = -1;
        if (snapshot[i - 1] > maxN) { maxN = snapshot[i - 1]; nIdx = i - 1; }
        if (snapshot[i + 1] > maxN) { maxN = snapshot[i + 1]; nIdx = i + 1; }
        if (snapshot[i - dw] > maxN) { maxN = snapshot[i - dw]; nIdx = i - dw; }
        if (snapshot[i + dw] > maxN) { maxN = snapshot[i + dw]; nIdx = i + dw; }
        if (maxN >= 2) {
          dLevel[i] = 1;
          dTint[i] = dTint[nIdx];
          dZone[i] = dZone[nIdx];
          if (x < outMinX) outMinX = x;
          if (x > outMaxX) outMaxX = x;
          if (y < outMinY) outMinY = y;
          if (y > outMaxY) outMaxY = y;
        }
      }
    }
  }

  if (outMaxX >= outMinX) dst._markBounds?.(outMinX, outMinY, outMaxX, outMaxY);
  if (lMaxX >= lMinX) dst._markLightBounds?.(lMinX, lMinY, lMaxX, lMaxY);
  if (sfMaxX >= sfMinX) dst._markSoftBounds?.(sfMinX, sfMinY, sfMaxX, sfMaxY);

  const bounds = outMaxX >= outMinX ? { minX: outMinX, minY: outMinY, maxX: outMaxX, maxY: outMaxY } : null;
  return { warped: true, bounds, transform: tf };
}
