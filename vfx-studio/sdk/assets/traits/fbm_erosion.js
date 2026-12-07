/** 边缘侵蚀 — noise bites into the outer band of the shape. */
import { fbm2 } from "../../core/math.js";

export default {
  id: "fbm_erosion",
  type: "trait",
  stage: "surface",
  name: "边缘侵蚀",
  description: "噪声啃蚀形体外缘，留下有机缺口与高亮断面",
  params: {
    bite: { label: "强度", min: 0.2, max: 0.85, step: 0.05, value: 0.5 },
    scale: { label: "尺度", min: 0.08, max: 0.24, step: 0.01, value: 0.15 }
  },
  apply(surf, ctx, p) {
    const { w, h } = surf;
    const src = surf.level.slice();
    const drift = ctx.element ? -ctx.element.motion.rise * 0.8 : 0.5;
    for (let y = 2; y < h - 2; y++) {
      for (let x = 2; x < w - 2; x++) {
        const i = y * w + x;
        if (!src[i]) continue;
        if (src[i - 2] && src[i + 2] && src[i - 2 * w] && src[i + 2 * w]) continue;
        const n = fbm2(x * p.scale, y * p.scale + ctx.frame * drift, ctx.seed);
        if (n < p.bite * 0.8) surf.level[i] = 0;
        else if (n < p.bite * 0.8 + 0.1) { surf.level[i] = Math.max(src[i], 5); surf.tint[i] = surf.activeTint; }
      }
    }
  }
};
