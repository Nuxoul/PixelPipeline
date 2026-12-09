import { clamp, fbm2, lerp } from "../../../core/math.js";
import { TAU, cycle, drawSparkle } from "../../../core/pixelfx-kit.js";

export const spiritFlameCard = {
  id: "card_spirit_flame",
  type: "body",
  name: "幽冥鬼火浮燃",
  durationSec: 1.2,
  draw(surf, t) {
    const dur = 1.2, ph = (t % dur) / dur;
    const CX = 64, BASE_Y = 88;
    const bob = Math.sin(ph * TAU) * 3.5;
    const cy = BASE_Y + bob;

    // @section role:ghost_core | 外炽亮、内黑核的摇曳鬼火泪滴
    const H = 56;
    for (let dy = 14; dy >= -H; dy--) {
      const v = clamp((14 - dy) / (H + 14));
      const sway = Math.sin(v * 5.2 - ph * TAU * 2) * (2.5 + v * 11) + Math.sin(v * 9 - ph * TAU * 3) * 2.2 * v;
      const halfW = Math.sin(Math.pow(v, 0.58) * Math.PI) * 20 * (1 - v * 0.42);
      if (halfW < 0.7) continue;
      const xc = CX + sway, y = cy + dy;
      for (let x = Math.floor(xc - halfW - 1); x <= Math.ceil(xc + halfW + 1); x++) {
        const q = Math.abs(x - xc) / Math.max(0.8, halfW);
        if (q > 1.05) continue;
        const n = fbm2(x * 0.14, y * 0.14 + ph * 4, 33);
        if (v > 0.72 && n < (v - 0.72) * 2.2) continue;
        // Hollow obsidian heart inside bright ghost rim
        const inCore = v > 0.14 && v < 0.56 && q < 0.52 * (1 - Math.abs(v - 0.34) * 2.2);
        if (inCore) {
          surf.putOverwrite(x, y, q < 0.34 ? 1 : 2);
        } else {
          const lv = q > 0.78 ? 6 : q > 0.52 ? 5 : 4;
          surf.dot(x, y, lv, q > 0.92 ? 0.8 : 1);
        }
      }
      if (dy % 10 === 0) surf.addLight(xc, y, halfW * 1.4 + 8, 0.25);
    }

    // Detached wisps breaking off upper tail
    cycle(t, dur, 7, 47, 0.55, (age, L, rng) => {
      const k = age / L;
      const wx = CX + rng.range(-10, 10) + Math.sin(k * 7 + rng.next() * 6) * 8;
      const wy = cy - 36 - k * 34;
      const r = lerp(3.4, 0.7, k);
      surf.disk(wx, wy, r, k < 0.4 ? 6 : 4);
      surf.softDisc(wx, wy + 2, r * 1.4, 3, (1 - k) * 0.35);
    });

    // @section role:cold_sparks | 上升冷星屑
    cycle(t, dur, 14, 91, r => r.range(0.5, 0.9), (age, L, rng) => {
      const k = age / L;
      const sx = CX + rng.range(-22, 22) + Math.sin(k * 6 + rng.next() * 6) * 5;
      const sy = cy - rng.range(0, 26) - k * 48;
      const a = Math.sin(k * Math.PI);
      if (rng.chance(0.4)) drawSparkle(surf, sx, sy, 2.2 * a, 6, 4, 0.28 * a);
      else surf.dot(sx, sy, k < 0.5 ? 6 : 4, a);
    });

    surf.addLight(CX, cy - 8, 34, 0.55);
    surf.addDarkRim(2);
    return { impact: 0.35, energy: 0.85, headX: CX, headY: cy - 16 };
  }
};
