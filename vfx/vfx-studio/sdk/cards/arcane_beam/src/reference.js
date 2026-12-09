import { clamp } from "../../../core/math.js";
import { TAU, cycle, drawBeamSeg, drawSparkle } from "../../../core/pixelfx-kit.js";

export const arcaneBeamCard = {
  id: "card_arcane_beam",
  type: "body",
  name: "双螺旋奥术射线",
  durationSec: 1.0,
  draw(surf, t) {
    const dur = 1.0, ph = (t % dur) / dur;
    const X0 = 16, X1 = 112, CY = 64;

    // @section role:beam_core | 炽白内核主射线与高速推进脉冲节
    drawBeamSeg(surf, X0, CY, X1, CY, 14, (u, v) => {
      const surge = Math.exp(-Math.pow((((u - ph * 2) % 1 + 1) % 1 - 0.5) * 8, 2));
      const coreW = 0.34 + 0.24 * surge;
      if (v < coreW) return 6;
      if (v < 0.68) return 5;
      if (v < 0.88) return 4;
      return 2;
    }, 1);

    // @section role:helical_strands | 双股 3D 相位缠绕能量丝
    for (let s = 0; s < 2; s++) {
      const off = s * Math.PI;
      let prevX = X0, prevY = CY;
      for (let x = X0; x <= X1; x += 2) {
        const u = (x - X0) / (X1 - X0);
        const ang = u * TAU * 2.5 - ph * TAU * 3 + off;
        const amp = 11 + Math.sin(u * Math.PI) * 5;
        const y = CY + Math.sin(ang) * amp;
        const front = Math.cos(ang) >= 0;
        if (x > X0) {
          surf.line(prevX, prevY, x, y, front ? 2.4 : 1.3, front ? 6 : 3, 1, 0);
        }
        prevX = x; prevY = y;
      }
    }

    // Emitter muzzle rings & impact splash
    const mPulse = 1 + 0.18 * Math.sin(ph * TAU * 6);
    surf.ring(X0 + 4, CY, 5 * mPulse, 16 * mPulse, 2.4, 6, 4, 2);
    drawSparkle(surf, X0 + 2, CY, 11 * mPulse, 6, 5, 0.72);
    drawSparkle(surf, X1 - 2, CY, 13 * mPulse, 6, 5, 0.82);

    cycle(t, dur, 22, 5409, r => r.range(0.18, 0.42), (age, L, rng) => {
      const k = age / L;
      const a = Math.PI + rng.range(-1.1, 1.1), sp = rng.range(45, 130);
      const px = X1 - 2 + Math.cos(a) * sp * age, py = CY + Math.sin(a) * sp * age;
      surf.dot(px, py, k < 0.4 ? 6 : 4, 1 - k);
      surf.dot(px - Math.cos(a) * 2, py - Math.sin(a) * 2, 4, (1 - k) * 0.7);
    });

    for (let x = X0; x <= X1; x += 18) surf.addLight(x, CY, 16, 0.32);
    surf.addDarkRim(2);
    return { impact: 0.75, energy: 0.95, headX: X1, headY: CY };
  }
};
