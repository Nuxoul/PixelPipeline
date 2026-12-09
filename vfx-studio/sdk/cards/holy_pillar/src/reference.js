import { clamp, lerp } from "../../../core/math.js";
import { TAU, burst, drawDitherLine, drawSparkle, outBack, smooth } from "../../../core/pixelfx-kit.js";

export const holyPillarCard = {
  id: "card_holy_pillar",
  type: "body",
  name: "天穹圣阳扇光柱",
  durationSec: 1.32,
  draw(surf, t) {
    const dur = 1.32, u = clamp(t / dur);
    const CX = 64, SUN_Y = 20, GND = 102;
    if (u >= 0.97) return { impact: 0, energy: 0, headX: CX, headY: GND };

    const openU = outBack(clamp(u / 0.22), 1.6);
    const foldU = smooth(0.68, 0.92, u);
    const fade = smooth(0, 0.08, u) * (1 - smooth(0.82, 0.97, u));

    // @section role:fan_shafts | 7 道自地面汇聚向上展开的扇形圣光束
    if (fade > 0.02) {
      const N = 7, mid = (N - 1) * 0.5;
      const spreadScale = clamp(openU, 0, 1.15) * (1 - foldU * 0.85);
      const reachFrac = smooth(0.08, 0.28, u);
      const liftFrac = smooth(0.76, 0.96, u);
      for (let i = 0; i < N; i++) {
        const off = (i - mid) / mid;
        const ang = off * 0.34 * spreadScale;
        const b = 1 - Math.abs(off) * 0.35;
        const pulseV = ((u * 2.6 + i * 0.17) % 1);
        const yStart = Math.round(lerp(SUN_Y, GND, liftFrac));
        const yEnd = Math.round(lerp(SUN_Y, GND, reachFrac));
        for (let y = yStart; y <= yEnd; y++) {
          const dy = GND - y;
          const v = dy / (GND - SUN_Y);
          const xc = CX + Math.tan(ang) * dy;
          const hw = (1.6 + dy * 0.055) * (1 - foldU * 0.55);
          const pBoost = 1 + 0.65 * Math.exp(-Math.pow((1 - v - pulseV) * 6, 2));
          for (let x = Math.floor(xc - hw); x <= Math.ceil(xc + hw); x++) {
            const q = Math.abs(x - xc) / Math.max(0.8, hw);
            if (q > 1) continue;
            surf.putSoft(x, y, q < 0.35 ? 6 : 5, (1 - q * q) * 0.34 * b * pBoost * fade);
          }
          surf.dot(xc, y, pBoost > 1.3 ? 6 : 5, 0.62 * b * fade);
        }
      }
    }

    // @section role:floor_sigil_holy | 地面圣印汇聚环与升腾星辉
    if (u >= 0.22) {
      const su = smooth(0.22, 0.34, u) * (1 - smooth(0.78, 0.96, u));
      surf.ring(CX, GND, 26 * su, 8 * su, 2.2, 6, 5, 3);
      surf.ring(CX, GND, 15 * su, 5 * su, 1.4, 6, 4, 2);
      surf.addLight(CX, GND - 2, 30 * su, 0.65 * su);
      burst(14, 6311, (rng, i) => {
        const k = ((u * 1.4 + i / 14) % 1);
        const mx = CX + rng.range(-26, 26) * (0.4 + k * 0.7);
        const my = lerp(GND - 2, SUN_Y + 8, k);
        surf.dot(mx, my, 6, Math.sin(k * Math.PI) * su);
      });
    }

    // @section role:sun_iris | 天顶圣阳虹膜与旋转刻度光芒
    const rSun = 11 * clamp(openU, 0, 1.15) * (1 - smooth(0.78, 0.96, u));
    if (rSun > 0.8) {
      const spin = t * 1.1;
      surf.disk(CX, SUN_Y, rSun * 0.55, 6);
      surf.ring(CX, SUN_Y, rSun, rSun, 1.6, 6, 5, 3);
      for (let j = 0; j < 12; j++) {
        const a = spin + (j * TAU) / 12, l = j % 2 ? 4 : 7.5;
        drawDitherLine(surf, CX + Math.cos(a) * (rSun + 1.5), SUN_Y + Math.sin(a) * (rSun + 1.5), CX + Math.cos(a) * (rSun + 1.5 + l), SUN_Y + Math.sin(a) * (rSun + 1.5 + l), q => (q < 0.45 ? 6 : 4), fade);
      }
      drawSparkle(surf, CX, SUN_Y, rSun * 1.2, 6, 5, 0.65 * fade);
    }

    surf.addDarkRim(2);
    return { impact: u >= 0.24 && u <= 0.4 ? 0.85 : 0.3, energy: fade, headX: CX, headY: GND };
  }
};
