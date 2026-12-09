import { clamp, lerp } from "../../../core/math.js";
import { TAU, drawDitherLine, drawSparkle, outBack, outExpo, smooth } from "../../../core/pixelfx-kit.js";

export const runeLockTelegraphCard = {
  id: "card_rune_lock_telegraph",
  type: "body",
  name: "落点锁敌战术预警",
  durationSec: 0.88,
  draw(surf, t) {
    const dur = 0.88, u = clamp(t / dur);
    const CX = 64, CY = 86, SY = 0.44;
    if (u >= 0.97) return { impact: 0, energy: 0, headX: CX, headY: CY };

    const fade = 1 - smooth(0.82, 0.97, u);
    const warnBlink = u > 0.56 ? (Math.sin(u * 48) > 0 ? 1 : 0) : 0;
    const outerR = lerp(12, 46, outExpo(clamp(u / 0.22)));

    // @section role:warning_disk | 地面透视危险填充与外圈虚线环
    const fillRx = outerR * 0.94;
    const fillRy = fillRx * SY;
    if (fillRx > 1.5 && fillRy > 1) {
      const x0 = Math.max(1, Math.floor(CX - fillRx - 1));
      const x1 = Math.min(surf.w - 2, Math.ceil(CX + fillRx + 1));
      const y0 = Math.max(1, Math.floor(CY - fillRy - 1));
      const y1 = Math.min(surf.h - 2, Math.ceil(CY + fillRy + 1));
      for (let y = y0; y <= y1; y++) {
        const dy = (y - CY) / fillRy;
        const dy2 = dy * dy;
        if (dy2 > 1) continue;
        for (let x = x0; x <= x1; x++) {
          const dx = (x - CX) / fillRx;
          const d = Math.sqrt(dx * dx + dy2);
          if (d > 1) continue;
          const rimBoost = d > 0.72 ? (d - 0.72) / 0.28 : 0;
          const a = ((warnBlink ? 0.28 : 0.16) + rimBoost * (warnBlink ? 0.26 : 0.14)) * fade;
          surf.putSoft(x, y, warnBlink ? 5 : rimBoost > 0.45 ? 4 : 3, a);
        }
      }
    }
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * TAU + t * 0.9;
      if (i % 4 === 3) continue;
      const lv = warnBlink ? 6 : 5;
      surf.dot(CX + Math.cos(a) * outerR, CY + Math.sin(a) * outerR * SY, lv, fade);
      surf.dot(CX + Math.cos(a) * (outerR - 1.5), CY + Math.sin(a) * (outerR - 1.5) * SY, 3, fade * 0.85);
    }
    // Inner converging timing fill ring
    const innerR = lerp(outerR * 0.92, 5, clamp(u / 0.78));
    surf.ring(CX, CY, innerR, innerR * SY, 2.0, warnBlink ? 6 : 5, 4, 2);

    // @section role:lock_brackets | 四角战术准星向心扣合与中心十字标
    const lockU = outBack(clamp(u / 0.44), 1.5);
    const bDist = lerp(48, 22, lockU);
    const arm = 8;
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const bx = CX + sx * bDist, by = CY + sy * bDist * SY;
      const lv = warnBlink || u > 0.72 ? 6 : 5;
      drawDitherLine(surf, bx, by, bx - sx * arm, by, lv, fade);
      drawDitherLine(surf, bx, by, bx, by - sy * arm * 0.75, lv, fade);
      drawDitherLine(surf, bx, by, CX + sx * (bDist - 12), CY + sy * (bDist - 12) * SY, 4, fade * 0.7);
    }
    // Center target crosshair + final lock glint
    drawDitherLine(surf, CX - 10, CY, CX + 10, CY, warnBlink ? 6 : 4, fade);
    drawDitherLine(surf, CX, CY - 5, CX, CY + 5, warnBlink ? 6 : 4, fade);
    if (u > 0.62) {
      const gf = Math.sin(clamp((u - 0.62) / 0.34) * Math.PI);
      drawSparkle(surf, CX, CY, 12 * gf, 6, 5, 0.75 * gf);
    }

    surf.addLight(CX, CY, 34 * fade, (warnBlink ? 0.65 : 0.36) * fade);
    surf.addDarkRim(2);
    return { impact: u > 0.72 ? 0.9 : 0.25, energy: fade, headX: CX, headY: CY };
  }
};
