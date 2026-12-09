import { clamp, lerp } from "../../../core/math.js";
import { cycle, drawSparkle, outExpo } from "../../../core/pixelfx-kit.js";

export const iceLanceCard = {
  id: "card_ice_lance",
  type: "body",
  name: "极寒分面冰枪",
  durationSec: 0.9,
  draw(surf, t) {
    const dur = 0.9, ph = (t % dur) / dur;
    const TIP = 104, TAIL = 26, CY = 64;

    // @section role:cold_wake | 枪尖切出的冷气环与尾部寒雾冰屑
    cycle(t, dur, 4, 4201, 0.55, (age, L) => {
      const k = age / L;
      const rx = lerp(3.2, 8.5, outExpo(k)), ry = lerp(9, 26, outExpo(k));
      const x = lerp(TIP - 8, 22, k);
      const a = (1 - k) * 0.9;
      for (let i = 0; i < 36; i++) {
        const ang = (i / 36) * Math.PI * 2;
        surf.dot(x + Math.cos(ang) * rx, CY + Math.sin(ang) * ry, k < 0.3 ? 6 : 4, a);
      }
    });
    cycle(t, dur, 18, 4211, r => r.range(0.32, 0.55), (age, L, rng) => {
      const k = age / L;
      const x = lerp(TIP - 12, 10, k) + rng.range(-4, 4);
      const y = CY + rng.range(-12, 12) * (0.4 + k * 0.8);
      surf.softDisc(x, y, lerp(3.2, 6.2, k), 4, (1 - k) * 0.44);
      if (rng.chance(0.45)) surf.dot(x, y + rng.range(-5, 5), k < 0.4 ? 6 : 5, 1 - k);
    });

    // @section role:lance_body | 棱面雕塑冰枪与流动光脉
    const pulseX = lerp(TAIL, TIP, ph);
    surf.poly([
      [TIP, CY],
      [TIP - 26, CY - 10],
      [TAIL + 16, CY - 7],
      [TAIL, CY - 3],
      [TAIL + 8, CY],
      [TAIL, CY + 3],
      [TAIL + 16, CY + 7],
      [TIP - 26, CY + 10]
    ], (x, y) => {
      const pulse = Math.abs(x - pulseX) < 5.5;
      const ridge = Math.abs(y - CY) < 1.6;
      if (pulse && Math.abs(y - CY) < 4) return 6;
      if (ridge || x > TIP - 9) return 6;
      if (y < CY) return y < CY - 5.5 ? 5 : 4;
      return y > CY + 5.5 ? 2 : 3;
    }, 1.5, 0);

    // Side crystalline fins
    for (const s of [-1, 1]) {
      surf.poly([
        [TIP - 28, CY + s * 6], [TIP - 42, CY + s * 15], [TIP - 52, CY + s * 6]
      ], s < 0 ? 5 : 3, 1.2, 0);
    }
    drawSparkle(surf, TIP - 2, CY, 7 + Math.sin(ph * Math.PI * 4) * 2, 6, 5, 0.7);
    surf.addLight(pulseX, CY, 18, 0.55);
    surf.addDarkRim(2);
    return { impact: 0.6, energy: 0.95, headX: TIP, headY: CY };
  }
};
