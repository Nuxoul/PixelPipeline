/**
 * Resolve white-box levels into crisp pixel RGBA (front / back buffers) with:
 * - 100% razor-sharp opaque hard pixels (`level 1..6`)
 * - Palette-driven soft translucent smoke/vapour/mist layer (`softLevel` + `softAlpha`)
 * - Per-tint additive Bayer 4x4 pixel glow (zero blurry alpha wash!)
 * V2.8: Scans strictly the union of level + soft + light dirty bounding boxes.
 */
import { BAYER4, clamp } from "./math.js";
import { measureSurfaceBounds } from "./transform.js";

function blendOverRgba(tgt, o, sr, sg, sb, sa) {
  const da = tgt[o + 3] / 255;
  if (da <= 0.004) {
    tgt[o] = sr;
    tgt[o + 1] = sg;
    tgt[o + 2] = sb;
    tgt[o + 3] = Math.round(clamp(sa, 0, 1) * 255);
    return;
  }
  const oa = sa + da * (1 - sa);
  if (oa <= 0.004) return;
  const k = sa / oa;
  tgt[o] = Math.round(sr * k + tgt[o] * (1 - k));
  tgt[o + 1] = Math.round(sg * k + tgt[o + 1] * (1 - k));
  tgt[o + 2] = Math.round(sb * k + tgt[o + 2] * (1 - k));
  tgt[o + 3] = Math.round(clamp(oa, 0, 1) * 255);
}

export function composeSurface(surf, palettes, front, back, glow = 0.85) {
  const { w, h, level, tint, zone, light, lightTint, softLevel, softAlpha, softTint, softZone } = surf;
  const base = palettes[0];
  const lb = measureSurfaceBounds(surf);
  const hasLight = glow > 0 && surf.hasLightDirty?.();
  const hasSoft = Boolean(softAlpha && surf.hasSoftDirty?.());

  if (!lb && !hasLight && !hasSoft) return;

  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  if (lb) {
    if (lb.minX < x0) x0 = lb.minX;
    if (lb.minY < y0) y0 = lb.minY;
    if (lb.maxX > x1) x1 = lb.maxX;
    if (lb.maxY > y1) y1 = lb.maxY;
  }
  if (hasLight) {
    if (surf.lightMinX < x0) x0 = surf.lightMinX;
    if (surf.lightMinY < y0) y0 = surf.lightMinY;
    if (surf.lightMaxX > x1) x1 = surf.lightMaxX;
    if (surf.lightMaxY > y1) y1 = surf.lightMaxY;
  }
  if (hasSoft) {
    if (surf.softMinX < x0) x0 = surf.softMinX;
    if (surf.softMinY < y0) y0 = surf.softMinY;
    if (surf.softMaxX > x1) x1 = surf.softMaxX;
    if (surf.softMaxY > y1) y1 = surf.softMaxY;
  }

  const ry0 = Math.max(0, y0);
  const ry1 = Math.min(h - 1, y1);
  const rx0 = Math.max(0, x0);
  const rx1 = Math.min(w - 1, x1);

  for (let y = ry0; y <= ry1; y++) {
    const row = y * w;
    for (let x = rx0; x <= rx1; x++) {
      const i = row + x;
      const o = i * 4;
      const lv = level[i];
      if (lv) {
        const pal = palettes[tint[i]] || base;
        const c = pal[lv];
        const isBack = zone[i] === 1;
        const tgt = isBack ? back : front;
        const k = isBack ? 0.72 : 1;
        const lBoost = lv >= 2 && light[i] > 0.4 ? Math.min(0.22, (light[i] - 0.4) * 0.18) : 0;
        const gc = (palettes[lightTint[i]] || pal)[4];
        tgt[o]     = clamp(c[0] * k + gc[0] * lBoost, 0, 255);
        tgt[o + 1] = clamp(c[1] * k + gc[1] * lBoost, 0, 255);
        tgt[o + 2] = clamp(c[2] * k + gc[2] * lBoost, 0, 255);
        tgt[o + 3] = 255;
      } else if (hasSoft && softAlpha[i] > 0.015 && softLevel[i] > 0) {
        const slv = softLevel[i];
        const spal = palettes[softTint[i]] || base;
        const sc = spal[slv] || base[2];
        const isBack = softZone[i] === 1;
        const tgt = isBack ? back : front;
        const k = isBack ? 0.8 : 1;
        const lLift = light[i] > 0.08 ? Math.min(0.45, light[i] * 0.28) : 0;
        const gc = (palettes[lightTint[i]] || spal)[5] || spal[4];
        const sr = clamp(sc[0] * k + gc[0] * lLift, 0, 255);
        const sg = clamp(sc[1] * k + gc[1] * lLift, 0, 255);
        const sb = clamp(sc[2] * k + gc[2] * lLift, 0, 255);
        blendOverRgba(tgt, o, sr, sg, sb, clamp(softAlpha[i], 0, 0.92));
      } else if (glow > 0 && light[i] > 0.08 && front[o + 3] === 0) {
        const L = Math.min(1.2, light[i] * glow);
        const th = BAYER4[((y & 3) << 2) | (x & 3)];
        if (L > th + 0.14) {
          const gpal = palettes[lightTint[i]] || base;
          const c = L > 0.85 ? gpal[4] : (L > 0.48 ? gpal[3] : gpal[2]);
          front[o] = c[0];
          front[o + 1] = c[1];
          front[o + 2] = c[2];
          front[o + 3] = L > 0.85 ? 215 : 145;
        }
      }
    }
  }
}
