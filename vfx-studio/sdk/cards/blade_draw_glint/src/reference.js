import { clamp, lerp } from "../../../core/math.js";
import { TAU, burst, drawDitherLine, drawFlare8, drawSparkle, inCubic, outBack, outExpo, smooth } from "../../../core/pixelfx-kit.js";

export function drawBladeGlintStar(surf, cx, cy, armX, armY, alpha = 1) {
  if (armX < 1 || alpha <= 0.02) return;
  for (let d = 0; d <= armX; d += 0.5) {
    const u = d / Math.max(1, armX);
    const lv = u < 0.34 ? 6 : u < 0.7 ? 5 : 3;
    const a = u < 0.62 ? alpha : alpha * (1 - u) * 2.4;
    surf.dot(cx + d, cy, lv, clamp(a));
    surf.dot(cx - d, cy, lv, clamp(a));
    if (d < armX * 0.28) {
      surf.dot(cx + d, cy - 1, 5, a * 0.85);
      surf.dot(cx - d, cy + 1, 5, a * 0.85);
    }
  }
  for (let d = 0; d <= armY; d += 0.5) {
    const u = d / Math.max(1, armY);
    const lv = u < 0.4 ? 6 : 4;
    surf.dot(cx, cy + d, lv, clamp(alpha * (1 - u * 0.65)));
    surf.dot(cx, cy - d, lv, clamp(alpha * (1 - u * 0.65)));
  }
  surf.disk(cx, cy, 2.2, 6);
  surf.addLight(cx, cy, armX * 0.65 + 8, 0.65 * alpha);
}

export const bladeDrawGlintCard = {
  id: "card_blade_draw_glint",
  type: "body",
  name: "拔刀寒芒起势",
  durationSec: 0.72,
  draw(surf, t) {
    const dur = 0.72, u = clamp(t / dur);
    const CX = 52, CY = 66;
    if (u >= 0.96) return { impact: 0, energy: 0, headX: CX, headY: CY };

    // @section role:draw_charge | 刀镡向心气旋与压缩环
    if (u < 0.56) {
      const k = clamp(u / 0.46);
      const r = lerp(42, 3, inCubic(k));
      surf.ring(CX, CY, r, r * 0.52, lerp(1.6, 2.6, k), k > 0.65 ? 6 : 5, 4, 2);
      burst(14, 19, (rng, i) => {
        const a0 = (i / 14) * TAU + rng.range(-0.15, 0.15);
        const startR = rng.range(30, 50);
        const pk = clamp((u - rng.range(0, 0.14)) / 0.34);
        if (pk <= 0 || pk >= 1) return;
        const d = lerp(startR, 2, inCubic(pk));
        const ang = a0 + pk * 1.15;
        const x1 = CX + Math.cos(ang) * d, y1 = CY + Math.sin(ang) * d * 0.68;
        const x0 = CX + Math.cos(ang - 0.14) * (d + 7 * pk + 2), y0 = CY + Math.sin(ang - 0.14) * (d + 7 * pk + 2) * 0.68;
        drawDitherLine(surf, x0, y0, x1, y1, q => (q > 0.6 ? 6 : 4), Math.sin(pk * Math.PI));
      });
      // Obsidian pinch core right before flash
      if (u > 0.38) {
        surf.disk(CX, CY, 4.5, 1);
        surf.ring(CX, CY, 5.2, 5.2, 1.1, 6, 5, 3);
      }
    }

    // @section role:draw_glint | 非对称水平长寒芒与 2 帧定格
    if (u >= 0.42) {
      const gu = clamp((u - 0.42) / 0.54);
      const pop = gu < 0.16 ? outBack(gu / 0.16, 2.2) : 1 - smooth(0.28, 1, gu);
      const armX = 52 * clamp(pop, 0, 1.2);
      const armY = 17 * clamp(pop, 0, 1.1);
      const alpha = gu < 0.28 ? 1 : 1 - smooth(0.28, 1, gu);
      drawBladeGlintStar(surf, CX, CY, armX, armY, alpha);
      if (gu < 0.45) {
        drawFlare8(surf, CX, CY, 16 * (1 - gu / 0.45), alpha * 0.8, 0.25);
        surf.ring(CX, CY, lerp(4, 28, outExpo(gu / 0.45)), lerp(3, 12, outExpo(gu / 0.45)), 1.6 * (1 - gu / 0.45), 6, 4, 2);
      }
      if (gu > 0.12 && gu < 0.72) {
        burst(8, 37, (rng) => {
          const ang = rng.range(-0.35, 0.35) + (rng.chance(0.5) ? 0 : Math.PI);
          const dist = lerp(4, rng.range(24, 46), outExpo((gu - 0.12) / 0.6));
          drawSparkle(surf, CX + Math.cos(ang) * dist, CY + Math.sin(ang) * dist * 0.5, 1.5 * alpha, 6, 4, 0.2);
        });
      }
    }

    surf.addDarkRim(2);
    return { impact: u >= 0.44 && u <= 0.58 ? 0.95 : 0.25, energy: 1 - u, headX: CX, headY: CY };
  }
};
