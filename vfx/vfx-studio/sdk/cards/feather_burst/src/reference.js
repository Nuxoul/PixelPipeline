import { clamp, lerp } from "../../../core/math.js";
import { TAU, burst, drawSparkle, fly, outExpo, smooth } from "../../../core/pixelfx-kit.js";

function drawFeather(surf, cx, cy, len, wid, ang, alpha) {
  if (alpha <= 0.04) return;
  const ca = Math.cos(ang), sa = Math.sin(ang), nx = -sa, ny = ca;
  const steps = Math.max(8, Math.ceil(len * 2));
  for (let i = 0; i <= steps; i++) {
    const f = i / steps;
    const s = (f - 0.5) * len;
    const px = cx + ca * s, py = cy + sa * s;
    const hw = Math.sin(Math.pow(f, 0.72) * Math.PI) * wid;
    for (let k = -hw; k <= hw; k += 0.65) {
      const lv = Math.abs(k) < 0.7 ? 6 : k < 0 ? 5 : 4;
      surf.dot(px + nx * k, py + ny * k, lv, alpha);
    }
  }
}

export const featherBurstCard = {
  id: "card_feather_burst",
  type: "body",
  name: "圣羽漫天飘散",
  durationSec: 1.28,
  draw(surf, t) {
    const dur = 1.28, u = clamp(t / dur);
    const CX = 64, CY = 54;
    if (u >= 0.97) return { impact: 0, energy: 0, headX: CX, headY: CY };

    // @section role:holy_pop | 中心洁白圣闪与柔光扩环
    if (u < 0.34) {
      const pu = u / 0.34;
      surf.softDisc(CX, CY, lerp(6, 26, outExpo(pu)), 6, (1 - pu) * 0.55);
      surf.ring(CX, CY, lerp(5, 38, outExpo(pu)), lerp(5, 38, outExpo(pu)), lerp(3, 0.8, pu), 6, 5, 3);
      drawSparkle(surf, CX, CY, 15 * (1 - pu), 6, 5, 0.8 * (1 - pu));
    }

    // @section role:rocking_feathers | 高阻急刹后左右钟摆飘落的 14 根圣羽
    burst(14, 6509, (rng, i) => {
      const a = (i / 14) * TAU + rng.range(-0.22, 0.22);
      const sp = rng.range(90, 210);
      const [bx, by] = fly(CX, CY, Math.cos(a) * sp, Math.sin(a) * sp - 24, t, 28, 3.6);
      const swayPh = t * rng.range(3.6, 5.4) + i * 1.7;
      const sway = smooth(0.14, 0.42, t) * 7.5;
      const fx = bx + Math.sin(swayPh) * sway;
      const fy = by + Math.abs(Math.cos(swayPh)) * 1.6;
      const life = rng.range(0.88, 1.22);
      const fu = clamp(t / life);
      const alpha = smooth(0, 0.08, fu) * (1 - smooth(0.66, 1, fu));
      if (alpha <= 0.03) return;
      const tilt = Math.cos(swayPh) * 0.65 + (i % 2 ? 0.2 : -0.2);
      drawFeather(surf, fx, fy, rng.range(8.5, 12.5), rng.range(2.2, 3.1), tilt, alpha);
      if (i % 3 === 0) surf.addLight(fx, fy, 8, 0.2 * alpha);
    });

    // Fine radiant down motes
    burst(20, 6521, (rng, i) => {
      const a = rng.range(0, TAU), sp = rng.range(50, 140);
      const [px, py] = fly(CX, CY, Math.cos(a) * sp, Math.sin(a) * sp - 15, t, 18, 2.8);
      const alpha = 1 - smooth(0.55, 0.96, u);
      surf.dot(px + Math.sin(t * 4 + i) * 3, py, i % 2 ? 6 : 5, alpha);
    });

    surf.addDarkRim(2);
    return { impact: u < 0.14 ? 0.82 : 0.18, energy: 1 - u, headX: CX, headY: CY };
  }
};
