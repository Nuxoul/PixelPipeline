import { clamp, lerp } from "../../../core/math.js";
import { TAU, cycle, drawSparkle, drawTiltedBand } from "../../../core/pixelfx-kit.js";

export const blizzardVortexCard = {
  id: "card_blizzard_vortex",
  type: "body",
  name: "极寒暴雪旋涡",
  durationSec: 1.2,
  draw(surf, t) {
    const dur = 1.2, ph = (t % dur) / dur;
    const CX = 64, GND = 102, TOP = 20;

    // Continuous tapered icy funnel vapour (no stacked round discs)
    const yTop = TOP + 4;
    const yBot = GND + 2;
    for (let y = yTop; y <= yBot; y++) {
      const k = clamp((yBot - y) / Math.max(1, yBot - yTop));
      const xc = CX + Math.sin(k * 3.4 - ph * TAU * 2) * (4 + k * 7) + k * 5;
      const hw = lerp(11, 31, Math.pow(k, 1.05));
      const vertA = Math.sin(clamp(k) * Math.PI * 0.92 + 0.12);
      const x0 = Math.max(1, Math.floor(xc - hw - 1));
      const x1 = Math.min(surf.w - 2, Math.ceil(xc + hw + 1));
      for (let x = x0; x <= x1; x++) {
        const d = Math.abs(x - xc) / Math.max(1, hw);
        if (d > 1) continue;
        const swirl = 0.5 + 0.5 * Math.sin(k * 13 - ph * TAU * 4 + (x - xc) * 0.16);
        const a = Math.pow(1 - d, 1.35) * vertA * (0.22 + 0.16 * swirl);
        if (a > 0.025) surf.putSoft(x, y, d < 0.34 && swirl > 0.45 ? 5 : d < 0.65 ? 4 : 3, a);
      }
      if (y % 14 === 0) surf.addLight(xc, y, hw * 1.25, 0.2 * vertA);
    }

    // @section role:snow_funnel | 攀升螺旋寒风带
    for (let b = 0; b < 7; b++) {
      const k = (((b / 7) + ph * 1.5) % 1);
      const y = lerp(GND - 4, TOP + 4, k);
      const xc = CX + Math.sin(k * 3.4 - ph * TAU * 2) * (4 + k * 7) + k * 5;
      const rad = lerp(11, 38, Math.pow(k, 1.05));
      const a = Math.sin(k * Math.PI);
      const spin = ph * TAU * 3 + b * 1.1;
      drawTiltedBand(surf, xc, y, rad, 0.34, lerp(4.2, 2.2, k), a * 0.9, g => Math.cos(g - spin) > -0.2, k < 0.35);
    }
    drawTiltedBand(surf, CX, GND, 26, 0.3, 4.5, 0.9, null, true);

    // @section role:orbit_crystals | 绕漏斗公转雪花与冰晶
    cycle(t, dur, 28, 4409, r => r.range(0.55, 0.95), (age, L, rng) => {
      const k = age / L;
      const y = lerp(GND - 2, TOP + 4, k);
      const xc = CX + Math.sin(k * 3.4 - ph * TAU * 2) * (4 + k * 7) + k * 5;
      const rad = lerp(13, 44, k) + rng.range(-3, 4);
      const ang = rng.range(0, TAU) + k * 8.2;
      const x = xc + Math.cos(ang) * rad, py = y + Math.sin(ang) * rad * 0.34;
      const alpha = Math.sin(k * Math.PI);
      if (rng.chance(0.35)) drawSparkle(surf, x, py, 2.5 * alpha, 6, 4, 0.22 * alpha);
      else {
        surf.dot(x, py, Math.sin(ang) >= 0 ? 6 : 4, alpha);
        surf.dot(x + 1, py, 5, alpha * 0.65);
      }
    });

    surf.addDarkRim(2);
    return { impact: 0.45, energy: 0.88, headX: CX + 4, headY: 58 };
  }
};
