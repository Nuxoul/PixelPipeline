import { clamp, fbm2 } from "../../../core/math.js";
import { TAU, cycle, drawDitherLine, inCubic } from "../../../core/pixelfx-kit.js";

export const voidOrbCard = {
  id: "card_void_orb",
  type: "body",
  name: "虚空吞噬暗球",
  durationSec: 1.4,
  draw(surf, t) {
    const dur = 1.4, ph = (t % dur) / dur;
    const CX = 64, CY = 64, R = 17;

    // @section role:void_vortex_arms | 虚空外圈旋转涡流与向心流光
    for (let y = CY - 46; y <= CY + 46; y++) {
      for (let x = CX - 46; x <= CX + 46; x++) {
        const dx = x - CX, dy = y - CY, d = Math.hypot(dx, dy);
        if (d <= R + 1 || d > 45) continue;
        const k = (d - R) / (45 - R);
        const th = Math.atan2(dy, dx);
        const swirl = 0.5 + 0.5 * Math.cos(4 * (th + 2.2 * Math.log(d / R) - ph * TAU));
        const n = fbm2(x * 0.12 + ph * 3, y * 0.12, 83);
        const intensity = swirl * (0.55 + 0.45 * n) * (1 - k);
        if (intensity > 0.28) {
          surf.putSoft(x, y, intensity > 0.58 ? 4 : 2, clamp(intensity * 0.72));
        }
      }
    }
    cycle(t, dur, 32, 7209, r => r.range(0.45, 0.8), (age, L, rng) => {
      const k = age / L;
      const a0 = rng.range(0, TAU), d0 = rng.range(36, 56);
      const d = R + 1 + (d0 - R - 1) * (1 - inCubic(k));
      const a = a0 + k * 2.1;
      const x1 = CX + Math.cos(a) * d, y1 = CY + Math.sin(a) * d;
      const x0 = CX + Math.cos(a - 0.14) * (d + 5 + k * 4), y0 = CY + Math.sin(a - 0.14) * (d + 5 + k * 4);
      drawDitherLine(surf, x0, y0, x1, y1, u => (u > 0.65 ? 6 : 4), Math.sin(k * Math.PI));
    });

    // @section role:black_sphere | 黑曜纯暗球与爬行亮边事件视界
    for (let y = CY - R - 3; y <= CY + R + 3; y++) {
      for (let x = CX - R - 3; x <= CX + R + 3; x++) {
        const dx = x - CX, dy = y - CY, d = Math.hypot(dx, dy);
        if (d > R + 2.4) continue;
        const a = Math.atan2(dy, dx);
        const crawl = 0.5 + 0.5 * Math.sin(a * 5 - ph * TAU * 2) * Math.cos(a * 3 + ph * TAU);
        if (d < R - 0.5) {
          surf.putOverwrite(x, y, d > R - 2.2 && crawl > 0.6 ? 2 : 1);
        } else if (d < R + 1.2) {
          surf.putOverwrite(x, y, crawl > 0.42 ? 6 : 5);
        } else if (crawl > 0.52) {
          surf.dot(x, y, 4, 0.8);
        }
      }
    }

    surf.addLight(CX, CY, 34, 0.55);
    surf.addDarkRim(2);
    return { impact: 0.4, energy: 0.9, headX: CX, headY: CY };
  }
};
