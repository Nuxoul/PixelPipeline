/**
 * 月牙斩刃 — High-craft anime pixel slash:
 *   - Jagged razor white-hot leading edge (lv=6 strictly budgeted to ~12%)
 *   - Velocity-grooved solid midtone body (lv=3..5) with dark trailing shadow trough (lv=1..2)
 *   - Aggressive organic FBM bite-outs on trailing edge & eroding tail (zero flat rainbow!)
 */
import { fbm2 } from "../../core/math.js";
import { standardTimeline } from "../../core/timeline.js";

export default {
  id: "crescent_blade",
  type: "texture",
  name: "月牙斩刃",
  description: "锐利锯齿白刃前沿 + 流速刻槽体块 + 暗影收边与尾部噪声撕裂",
  darkRim: true,
  audio: { material: "steel" },
  // PixelPipeline: hold 0.08 -> 0.22 so the full arc stays on screen ~1-2 frames after the peak before it erodes
  timeline: (life, revealFrac) => standardTimeline(life, revealFrac, { headPow: 2.8, hold: 0.22, thinOut: 0.52 }),
  sample({ s, v, rel, life, erode, seed }) {
    // Organic trailing edge tear & wind-whipped tail wisps
    const trailNoise = fbm2(s * 18 - life * 3.2, v * 4.5, seed);
    const trailCut = 0.24 + (1 - rel) * 0.28 + erode * 0.42;
    if (v < trailCut && trailNoise < 0.64 - v * 1.4) return 0;

    // Erosion bites irregular chunks out from tail toward head
    if (erode > 0.04) {
      const bite = fbm2(s * 14 + 4.1, v * 6.5 - life * 4.0, seed + 13);
      if (bite < erode * 0.78 + (1 - rel) * erode * 0.35) return 0;
    }

    // Longitudinal energy speed-grooves along the blade arc
    const groove = fbm2(s * 5.5 - life * 2.0, v * 14.0, seed + 7);
    const tooth = (fbm2(s * 28, life * 4.0, seed + 3) - 0.5) * 0.14;
    const ve = v + tooth;

    // Strict value hierarchy: dark shadow -> rich midtone -> bright bevel -> razor white edge
    if (ve > 0.90 && rel > 0.22 && erode < 0.52) return 6;
    if (ve > 0.74 || (rel > 0.93 && v > 0.45 && erode < 0.45)) return 5;
    if (ve > 0.48) return groove > 0.56 ? 4 : 3;
    if (ve > 0.24) return groove > 0.52 ? 3 : 2;
    return 1;
  }
};
