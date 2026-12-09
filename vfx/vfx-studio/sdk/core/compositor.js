/**
 * Resolve white-box levels into crisp pixel RGBA (front / back buffers).
 *
 * PixelPipeline: every hard pixel is an opaque colour taken straight from a palette
 * (no multiplied / added RGB, no half-transparent glow dots), so an effect only ever
 * uses the colours of the palettes wired to it:
 *   - back zone (behind the character) = one palette step darker (level - 1)
 *   - strong local light               = one palette step brighter (level + 1)
 *   - outer glow ring                  = dropped (was alpha 145 / 215 Bayer dots on empty pixels;
 *                                        it read as a dotted haze over shields / hits / beams)
 * `surf.light` still drives the +1 step, and traits / audio keep reading it as before.
 * Upstream's soft layer (v2.8: smoke, vapour, mist: `softLevel` + `softAlpha`) is drawn where no hard pixel is, see-through,
 * with the same rule for its colour. Only modules that ask for it (surf.putSoft / softDisc) have one.
 */

// PixelPipeline: surf.light a lit pixel (lv >= 2) needs to go one palette step brighter.
// The old additive boost reached ~2/3 of its maximum around 1.25, so only real hot spots step up.
const LIGHT_STEP_AT = 1.25;

// PixelPipeline: palette entry for index `idx`, clamped to the ramp (custom ramps may be shorter than 7)
const pick = (pal, idx) => pal[idx < 0 ? 0 : (idx >= pal.length ? pal.length - 1 : idx)];

/**
 * @param glow kept for API compatibility (pipeline passes 0.85, preview 0); the glow ring is no longer drawn.
 */
export function composeSurface(surf, palettes, front, back, glow = 0.85) {
  const { w, h, level, tint, zone, light, softLevel, softAlpha, softTint, softZone } = surf;
  const base = palettes[0];
  const n = w * h;
  const hasSoft = Boolean(softAlpha && surf.hasSoftDirty?.());
  for (let i = 0; i < n; i++) {
    const lv = level[i];
    if (!lv) {
      if (!hasSoft || softAlpha[i] <= 0.015 || !softLevel[i]) continue;
      const isBack = softZone[i] === 1;
      const slv = softLevel[i] + (softLevel[i] >= 2 && light[i] >= LIGHT_STEP_AT ? 1 : 0) - (isBack ? 1 : 0);
      const c = pick(palettes[softTint[i]] || base, slv > 6 ? 6 : slv);
      const tgt = isBack ? back : front;
      const o = i * 4;
      tgt[o]     = c[0];
      tgt[o + 1] = c[1];
      tgt[o + 2] = c[2];
      tgt[o + 3] = Math.round(Math.min(0.92, softAlpha[i]) * 255);
      continue;
    }
    const pal = palettes[tint[i]] || base;
    const isBack = zone[i] === 1;
    // PixelPipeline: whole palette steps instead of `rgb * 0.72` (back) and `+ glowColour * boost` (light)
    let idx = lv;
    if (lv >= 2 && light[i] >= LIGHT_STEP_AT) idx++;
    if (isBack) idx--;
    const c = pick(pal, idx > 6 ? 6 : idx);
    const tgt = isBack ? back : front;
    const o = i * 4;
    tgt[o]     = c[0];
    tgt[o + 1] = c[1];
    tgt[o + 2] = c[2];
    tgt[o + 3] = 255;
  }
}
