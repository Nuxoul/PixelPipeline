/**
 * 残影 — High-craft pixel afterimage:
 *   - Uses Bayer 4x4 + FBM organic wispy dissolution (NEVER solid floating color bricks!)
 *   - Element continuous physics (`rise / jitter / breakup / hollowCore`) sculpts ghosts:
 *     Fire ghosts curl upward into wispy flame tongues + glowing embers;
 *     Ice ghosts freeze with sharp crystalline needles;
 *     Void ghosts invert to dark obsidian core with bright magenta rim!
 */
import { BAYER4, clamp, fbm2 } from "../../core/math.js";

export default {
  id: "afterimage",
  type: "trait",
  stage: "trail",
  name: "残影",
  description: "历史帧以有机噪波与抖动逐层消散，接入元素后化为焰尾、冰痕、毒雾或暗影",
  params: {
    ghosts: { label: "层数", min: 2, max: 6, step: 1, value: 4 },
    decay: { label: "留存", min: 0.35, max: 0.92, step: 0.05, value: 0.72 }
  },
  apply(surf, ctx, p) {
    const st = ctx.state;
    st.hist = st.hist || [];
    const current = surf.snapshot();
    const el = ctx.element;
    const rise = el ? el.motion.rise : 0;
    const jitter = el ? el.motion.jitter : 0.4;
    const breakup = el ? el.motion.breakup : 0.35;
    const hollow = el ? Boolean(el.motion.hollowCore) : false;
    const { w, h } = surf;
    const deco = [];
    const L = st.hist.length;

    for (let g = 0; g < L; g++) {
      const snap = st.hist[g];
      const age = L - g; // 1 = newest ghost, L = oldest ghost
      const frac = 1 - age / (L + 1.2); // 0..1 (newer = hotter)
      const dy = Math.round(rise * age * 1.4);

      for (let y = 2; y < h - 2; y++) {
        const sy = y - dy;
        if (sy < 2 || sy >= h - 2) continue;
        const row = y * w, sRow = sy * w;
        for (let x = 2; x < w - 2; x++) {
          const i = row + x;
          if (surf.level[i] > 0) continue; // Never overwrite crisp live body!

          let sx = x;
          if (jitter > 0) {
            sx = clamp(x + Math.round((fbm2(x * 0.16, y * 0.16 + ctx.frame * 0.65, 7) - 0.5) * jitter * age * 1.2), 2, w - 3);
          }
          const si = sRow + sx;
          const lv0 = snap.level[si];
          if (lv0 < 2) continue; // Skip dark outline pixels so ghosts don't bloat!

          // Organic wispy FBM + Bayer 4x4 breakup (eliminates solid blocky bricks!)
          const n = fbm2(x * 0.20, y * 0.20 + ctx.frame * (rise < 0 ? 0.55 : -0.4), 19 + g * 7);
          const bayer = BAYER4[((y & 3) << 2) | (x & 3)];
          const density = frac * p.decay * (0.55 + 0.72 * n) - breakup * (1 - frac) * 0.62;
          if (density < bayer * 0.78) continue;

          let lv;
          if (hollow) {
            const isRim = snap.level[si - 1] < 2 || snap.level[si + 1] < 2 || snap.level[si - w] < 2 || snap.level[si + w] < 2;
            lv = isRim ? (frac > 0.5 ? 5 : 4) : 1;
          } else {
            // Smooth heat cooling by age & noise density: bright core -> mid -> dark ember ash!
            const heat = density * (lv0 / 6) * 1.45;
            lv = heat > 0.72 ? 5 : (heat > 0.48 ? 4 : (heat > 0.28 ? 3 : (heat > 0.14 ? 2 : 1)));
          }

          surf.level[i] = lv;
          surf.tint[i] = surf.activeTint;
          surf.zone[i] = snap.zone[si];
          if (el && lv >= 4 && ((x * 11 + y * 5 + g) % 19 === 0)) deco.push([x, y]);
        }
      }
    }

    if (el && deco.length) el.decorate(surf, deco, ctx);
    st.hist.push(current);
    while (st.hist.length > Math.round(p.ghosts)) st.hist.shift();
  }
};
