import { clamp, fbm2, lerp } from "../../../core/math.js";
import { TAU, cycle, drawTiltedBand } from "../../../core/pixelfx-kit.js";

export const fireTornadoCard = {
  id: "card_fire_tornado",
  type: "body",
  name: "烈焰螺旋龙卷",
  durationSec: 1.2,
  draw(surf, t) {
    const dur = 1.2, ph = (t % dur) / dur;
    const CX = 64, GND = 104, TOP = 18;

    // Back foot ring & rear orbiting embers
    drawTiltedBand(surf, CX, GND, 26, 0.3, 4.2, 0.85, a => Math.sin(a) < 0, true);

    // @section role:funnel_body | 旋转锥形烈焰漏斗与螺旋炽带
    for (let y = GND; y >= TOP; y--) {
      const v = (GND - y) / (GND - TOP);
      const sway = Math.sin(v * 3.8 - ph * TAU * 2) * (3 + v * 6.5);
      const xc = CX + sway;
      const halfW = lerp(7.5, 31, Math.pow(v, 1.12)) * (0.9 + 0.14 * Math.sin(v * 14 - ph * TAU * 4));
      for (let x = Math.floor(xc - halfW - 2); x <= Math.ceil(xc + halfW + 2); x++) {
        const q = (x - xc) / Math.max(1, halfW);
        const aq = Math.abs(q);
        if (aq > 1.06) continue;
        // 3D helical ribbons wrapping around the funnel
        const theta = Math.asin(clamp(q, -1, 1));
        const spiral = 0.5 + 0.5 * Math.cos(theta * 2 + v * 13 - ph * TAU * 4);
        const n = fbm2(x * 0.13, y * 0.12 + ph * 5, 67);
        if (aq > 0.72 && spiral * 0.6 + n * 0.55 < (aq - 0.55) * 1.45) continue;
        let lv;
        if (spiral > 0.78 && aq < 0.82) lv = 6;
        else if (aq < 0.28 || spiral > 0.52) lv = 5;
        else if (aq < 0.65) lv = 4;
        else lv = 3;
        if (v > 0.84 && n < (v - 0.84) * 4.5) {
          surf.putSoft(x, y, 2, 0.52);
        } else {
          surf.dot(x, y, lv, aq > 0.9 ? 0.72 : 1, Math.cos(theta), -0.6);
        }
      }
      if (y % 12 === 0) surf.addLight(xc, y, halfW * 1.3 + 8, 0.25);
    }

    // Front foot ring & orbiting sparks/embers
    drawTiltedBand(surf, CX, GND, 26, 0.3, 4.5, 0.95, a => Math.sin(a) >= 0, true);

    // @section role:orbit_embers | 绕漏斗公转升腾火星与甩出焰瓣
    cycle(t, dur, 24, 1411, r => r.range(0.55, 0.95), (age, L, rng) => {
      const k = age / L;
      const y = lerp(GND - 2, TOP + 6, k);
      const rad = lerp(12, 39, Math.pow(k, 1.05)) + rng.range(-3, 5);
      const ang = rng.range(0, TAU) + k * 7.5;
      const x = CX + Math.sin(k * 3.8 - ph * TAU * 2) * (3 + k * 6.5) + Math.cos(ang) * rad;
      const zFront = Math.sin(ang) >= 0;
      const prevZone = surf.activeZone;
      surf.activeZone = zFront ? 0 : 1;
      surf.dot(x, y + Math.sin(ang) * 4, zFront ? 6 : 4, Math.sin(k * Math.PI));
      surf.dot(x - Math.cos(ang + 0.3) * 2, y + 1, zFront ? 4 : 3, Math.sin(k * Math.PI) * 0.7);
      surf.activeZone = prevZone;
    });

    surf.addDarkRim(2);
    return { impact: 0.55, energy: 0.92, headX: CX, headY: 56 };
  }
};
