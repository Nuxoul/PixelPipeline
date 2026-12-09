import { clamp, smoothstep } from "../../../core/math.js";
import { TAU, cycle, drawDitherLine, drawSparkle } from "../../../core/pixelfx-kit.js";

function foamAt(rho, th, ph) {
  const s = Math.log(Math.max(rho, 0.025)), K = 2.4, EYE = 0.18;
  const a = th + K * s + ph * TAU, b = th + K * 1.35 * s + ph * TAU * 2;
  const one = Math.pow(0.5 + 0.5 * Math.cos(7 * a + 0.85 * Math.sin(3 * a + s * 4)), 20);
  const two = Math.pow(0.5 + 0.5 * Math.cos(11 * b + 1.3), 26) * 0.72;
  const three = Math.pow(0.5 + 0.5 * Math.cos(15 * (th + K * 0.8 * s + ph * TAU * 3)), 22) * 0.8 * Math.max(0, 1 - (rho - EYE) * 2.2);
  const dash = 0.55 + 0.45 * Math.sin(s * 20 - ph * TAU * 4 + a * 2);
  return (one + two + three) * dash;
}

export const waterWhirlpoolCard = {
  id: "card_water_whirlpool",
  type: "body",
  name: "激流螺旋水涡",
  durationSec: 1.5,
  draw(surf, t) {
    const dur = 1.5, ph = (t % dur) / dur;
    const CX = 64, CY = 68, R = 52, SY = 0.62, RY = R * SY, EYE = 0.18;

    // @section role:vortex_water | 对数螺旋泡沫水臂与受光深涡眼
    for (let y = Math.floor(CY - RY); y <= Math.ceil(CY + RY); y++) {
      for (let x = Math.floor(CX - R); x <= Math.ceil(CX + R); x++) {
        const dx = (x - CX) / R, dy = (y - CY) / RY, rho = Math.hypot(dx, dy);
        if (rho > 1) continue;
        const th = Math.atan2(dy, dx);
        if (rho < EYE) {
          const far = -dy / Math.max(0.001, rho);
          const wall = (rho / EYE - 0.32) / 0.68;
          const lv = far > 0 ? (wall > 0.78 ? 5 : wall > 0.42 ? 3 : wall > 0.14 ? 2 : 1) : (wall > 0.84 && far > -0.5 ? 2 : 1);
          surf.putOverwrite(x, y, lv);
          continue;
        }
        const k = (rho - EYE) / (1 - EYE), fade = 1 - smoothstep(0.62, 1, k);
        // Translucent dark-to-mid water body
        surf.putSoft(x, y, k < 0.28 ? 1 : 2, (0.72 - 0.25 * k) * (1 - smoothstep(0.78, 1, k)));
        if (k < 0.045) {
          const g = 0.5 + 0.5 * Math.cos(th * 9 - ph * TAU * 6);
          surf.put(x, y, g > 0.62 ? 6 : g > 0.28 ? 5 : 4);
          continue;
        }
        const I = foamAt(rho, th, ph) * fade * Math.min(1, (k - 0.06) * 4) * (0.45 + 0.55 * Math.sin(Math.PI * Math.min(1, k * 1.25)));
        if (I > 0.11) {
          const lv = I > 0.68 ? 6 : I > 0.38 ? 5 : I > 0.22 ? 4 : 3;
          surf.dot(x, y, lv, clamp(I * 2.2));
        }
      }
    }

    // @section role:foam_flecks | 沿流线旋入白沫细丝与闪烁水光
    cycle(t, dur, 26, 8305, r => r.range(0.6, 1.1), (age, L, rng) => {
      const u = age / L, rho = 0.84 - 0.64 * u * u;
      const a0 = rng.range(0, TAU), th = a0 - 2.4 * Math.log(rho);
      const ang = th - age * (1.8 + 2.2 / rho);
      const x1 = CX + Math.cos(ang) * rho * R, y1 = CY + Math.sin(ang) * rho * RY;
      const ang2 = ang + 0.14 / rho;
      const x0 = CX + Math.cos(ang2) * rho * R, y0 = CY + Math.sin(ang2) * rho * RY;
      drawDitherLine(surf, x0, y0, x1, y1, u < 0.5 ? 6 : 5, 1 - smoothstep(0.78, 1, u));
    });
    cycle(t, dur, 7, 8317, 0.36, (age, L, rng) => {
      const rho = rng.range(0.32, 0.78), th = rng.range(0, TAU) - age * 2.4;
      const k = Math.sin((Math.PI * age) / L);
      if (foamAt(rho, th, ph) > 0.24) {
        drawSparkle(surf, CX + Math.cos(th) * rho * R, CY + Math.sin(th) * rho * RY, 2.6 * k, 6, 4, 0.28 * k);
      }
    });

    surf.addLight(CX, CY - RY * EYE * 0.7, 20, 0.36);
    surf.addDarkRim(2);
    return { impact: 0.45, energy: 0.88, headX: CX, headY: CY };
  }
};
