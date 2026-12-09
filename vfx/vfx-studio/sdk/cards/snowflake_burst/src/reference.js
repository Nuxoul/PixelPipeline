import { clamp, lerp } from "../../../core/math.js";
import { TAU, burst, drawSparkle, fly, outExpo, smooth } from "../../../core/pixelfx-kit.js";

function drawMiniFlake(surf, cx, cy, arm, rot, alpha) {
  if (arm < 1.2 || alpha <= 0.04) return;
  for (let i = 0; i < 6; i++) {
    const a = rot + (i * TAU) / 6, ca = Math.cos(a), sa = Math.sin(a);
    for (let d = 0; d <= arm; d += 0.6) {
      surf.dot(cx + ca * d, cy + sa * d, d < arm * 0.45 ? 6 : 5, alpha);
    }
    if (arm >= 4.2) {
      const bx = cx + ca * arm * 0.58, by = cy + sa * arm * 0.58;
      for (const s of [-1, 1]) {
        const ba = a + s * 0.9;
        for (let d = 0; d <= arm * 0.35; d += 0.7) {
          surf.dot(bx + Math.cos(ba) * d, by + Math.sin(ba) * d, 4, alpha * 0.9);
        }
      }
    }
  }
  surf.put(cx, cy, 6);
}

export const snowflakeBurstCard = {
  id: "card_snowflake_burst",
  type: "body",
  name: "霜华雪花绽放",
  durationSec: 1.18,
  draw(surf, t) {
    const dur = 1.18, u = clamp(t / dur);
    const CX = 64, CY = 58;
    if (u >= 0.97) return { impact: 0, energy: 0, headX: CX, headY: CY };

    // @section role:frost_pop_ring | 极寒白闪起爆环与中心大雪花
    if (u < 0.44) {
      const pu = u / 0.44;
      const r = lerp(5, 42, outExpo(pu));
      surf.ring(CX, CY, r, r, lerp(3.4, 0.8, pu), pu < 0.25 ? 6 : 5, 4, 2);
      drawMiniFlake(surf, CX, CY, 12 * (1 - pu * 0.5), t * 2.2, 1 - pu);
      surf.addLight(CX, CY, 26 * (1 - pu), 0.7 * (1 - pu));
    }

    // @section role:drifting_flakes | 10 枚旋转减速飘落的六臂雪花与闪烁霜尘
    burst(10, 4603, (rng, i) => {
      const ang = (i / 10) * TAU + rng.range(-0.22, 0.22);
      const sp = rng.range(52, 128);
      const [px, py] = fly(CX, CY, Math.cos(ang) * sp, Math.sin(ang) * sp - 12, t, 38, 2.4);
      const sx = px + Math.sin(t * rng.range(3, 5.5) + i * 2) * 3.5;
      const sy = py;
      const lifeU = clamp(t / rng.range(0.88, 1.14));
      const a = smooth(0, 0.12, lifeU) * (1 - smooth(0.62, 1, lifeU));
      if (a <= 0.02) return;
      const arm = rng.range(3.6, 6.8) * (0.7 + 0.3 * (1 - lifeU));
      drawMiniFlake(surf, sx, sy, arm, rng.range(0, TAU) + t * rng.range(-2.6, 2.6), a);
      if (Math.sin(t * 14 + i * 3.1) > 0.78) {
        drawSparkle(surf, sx, sy, 3.2 * a, 6, 4, 0.35 * a);
      }
    });

    burst(22, 4619, (rng, i) => {
      const ang = rng.range(0, TAU), sp = rng.range(32, 110);
      const [px, py] = fly(CX, CY, Math.cos(ang) * sp, Math.sin(ang) * sp - 10, t, 30, 2.1);
      const a = 1 - smooth(0.5, 0.96, u);
      surf.dot(px + Math.sin(t * 5 + i) * 2, py, i % 2 === 0 ? 6 : 4, a);
    });

    surf.addDarkRim(2);
    return { impact: u < 0.14 ? 0.85 : 0.18, energy: 1 - u, headX: CX, headY: CY };
  }
};
