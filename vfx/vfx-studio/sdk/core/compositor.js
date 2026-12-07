/**
 * Resolve white-box levels into crisp pixel RGBA (front / back buffers) with
 * per-tint additive Bayer 4x4 pixel glow (zero blurry alpha wash!).
 */
import { BAYER4, clamp } from "./math.js";

export function composeSurface(surf, palettes, front, back, glow = 0.85) {
  const { w, h, level, tint, zone, light, lightTint } = surf;
  const base = palettes[0];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const o = i * 4;
      const lv = level[i];
      if (lv) {
        const pal = palettes[tint[i]] || base;
        const c = pal[lv];
        const isBack = zone[i] === 1;
        const tgt = isBack ? back : front;
        const k = isBack ? 0.72 : 1;
        // Subtle Bayer highlight boost from local light without washing out dark anchors
        const lBoost = lv >= 2 && light[i] > 0.4 ? Math.min(0.22, (light[i] - 0.4) * 0.18) : 0;
        const gc = (palettes[lightTint[i]] || pal)[4];
        tgt[o]     = clamp(c[0] * k + gc[0] * lBoost, 0, 255);
        tgt[o + 1] = clamp(c[1] * k + gc[1] * lBoost, 0, 255);
        tgt[o + 2] = clamp(c[2] * k + gc[2] * lBoost, 0, 255);
        tgt[o + 3] = 255;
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
