/** 冲击帧 — on the peak frame the shape snaps to two levels, with focus spikes around the blade head. */
export default {
  id: "impact_frame",
  type: "trait",
  stage: "overlay",
  name: "冲击帧",
  description: "峰值帧将形体压成高反差两级，并在刀头周围放射集中线",
  params: {
    threshold: { label: "触发", min: 0.15, max: 0.85, step: 0.05, value: 0.45 },
    invert: { label: "反相", min: 0, max: 1, step: 1, value: 1 }
  },
  apply(surf, ctx, p) {
    if (ctx.impact < 1 - p.threshold) return;
    const flip = p.invert > 0.5 && ctx.impact < 0.95;
    const { level } = surf;
    for (let i = 0; i < level.length; i++) {
      if (!level[i]) continue;
      const hi = level[i] >= 4;
      level[i] = flip ? (hi ? 1 : 6) : (hi ? 6 : 1);
    }
    const rng = ctx.rng;
    const cx = ctx.tele.headX, cy = ctx.tele.headY;
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2 + rng() * 0.2;
      const r0 = 6 + rng() * 4;
      const r1 = r0 + 5 + rng() * 8;
      surf.line(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0, cx + Math.cos(a) * r1, cy + Math.sin(a) * r1, k % 2 ? 6 : 2);
    }
  }
};
