import { clamp, lerp } from "../../../core/math.js";
import { TAU, cycle, drawSparkle } from "../../../core/pixelfx-kit.js";

export const holyHaloBlessingCard = {
  id: "card_holy_halo_blessing",
  type: "body",
  name: "圣环祝圣光锥",
  durationSec: 1.2,
  draw(surf, t) {
    const dur = 1.2, ph = (t % dur) / dur;
    const CX = 64, HALO_Y = 26, GND = 104;

    // @section role:light_cone | 自圣环向下展开的柔美圣光锥
    for (let y = HALO_Y + 2; y <= GND; y++) {
      const v = (y - HALO_Y) / (GND - HALO_Y);
      const hw = lerp(16, 42, v);
      const fadeY = Math.sin(v * Math.PI * 0.88 + 0.12);
      for (let x = Math.floor(CX - hw); x <= Math.ceil(CX + hw); x++) {
        const q = Math.abs(x - CX) / Math.max(1, hw);
        if (q > 1) continue;
        const beam = Math.pow(1 - q * q, 1.5);
        const ray = 0.72 + 0.28 * Math.cos((x - CX) * 0.25 + ph * TAU);
        const a = beam * ray * fadeY * 0.34;
        if (a > 0.025) surf.putSoft(x, y, q < 0.32 ? 6 : 5, a);
        if (q < 0.16 && (y & 1) === 0) surf.dot(x, y, 6, beam * fadeY * 0.32);
      }
      if (y % 14 === 0) surf.addLight(CX, y, hw * 0.9, 0.2);
    }
    // Soft floor pool of light
    surf.softDisc(CX, GND, 32, 5, (d) => (1 - d) * 0.35);
    surf.ring(CX, GND, 30, 10, 1.6, 6, 4, 2);

    // @section role:golden_halo | 头顶流光圣环与飘落闪烁星辉
    const bob = Math.sin(ph * TAU) * 2;
    const hy = HALO_Y + bob;
    const glintAng = ph * TAU * 2;
    const rx = 24, ry = 8;
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * TAU;
      const dG = Math.abs(Math.atan2(Math.sin(a - glintAng), Math.cos(a - glintAng)));
      const lv = dG < 0.35 ? 6 : Math.sin(a) > 0 ? 5 : 4;
      surf.put(CX + Math.cos(a) * rx, hy + Math.sin(a) * ry, lv);
      surf.put(CX + Math.cos(a) * (rx - 1.4), hy + Math.sin(a) * (ry - 0.5), Math.max(3, lv - 1));
    }
    drawSparkle(surf, CX + Math.cos(glintAng) * rx, hy + Math.sin(glintAng) * ry, 7, 6, 5, 0.65);

    cycle(t, dur, 22, 6103, r => r.range(0.55, 0.95), (age, L, rng) => {
      const k = age / L;
      const y = lerp(hy + 2, GND - 4, k);
      const spread = lerp(14, 34, k);
      const x = CX + rng.range(-spread, spread) + Math.sin(k * 5 + rng.next() * 6) * 3;
      const a = Math.sin(k * Math.PI);
      if (rng.chance(0.42)) drawSparkle(surf, x, y, 2.8 * a, 6, 4, 0.25 * a);
      else surf.dot(x, y, 6, a);
    });

    surf.addDarkRim(2);
    return { impact: 0.35, energy: 0.85, headX: CX, headY: hy };
  }
};
