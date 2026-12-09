import { clamp, smoothstep } from "../../../core/math.js";
import { TAU, cycle, drawDitherLine } from "../../../core/pixelfx-kit.js";

const BANDS = [
  { r0: 15, r1: 21, n: 4, hot: 1.32, k: 0.3 },
  { r0: 22.5, r1: 30, n: 3, hot: 0.92, k: 1.9 },
  { r0: 31.5, r1: 41, n: 2, hot: 0.64, k: 3.7 },
  { r0: 42.5, r1: 52, n: 1, hot: 0.42, k: 5.2 }
];

function sampleDisk(X, Z, ph) {
  const rho = Math.hypot(X, Z);
  for (const b of BANDS) {
    if (rho < b.r0 || rho > b.r1) continue;
    const w = (rho - b.r0) / (b.r1 - b.r0);
    const a = Math.atan2(Z, X) - TAU * b.n * ph;
    const streak = 0.62 + 0.22 * Math.cos(7 * a + rho * 0.7 + b.k) + 0.16 * Math.cos(13 * a - rho * 1.4 + b.k * 2);
    const edge = smoothstep(0, 0.2, w) * (1 - smoothstep(0.78, 1, w));
    return { I: b.hot * streak * (0.35 + 0.65 * edge), dop: -X / rho };
  }
  return null;
}

export const blackHoleVortexCard = {
  id: "card_black_hole_vortex",
  type: "body",
  name: "引力透镜黑洞漩涡",
  durationSec: 1.6,
  draw(surf, t) {
    const dur = 1.6, ph = (t % dur) / dur;
    const CX = 64, CY = 64, RS = 12, E = 15.5, SI = 0.27, SI_ARCH = 0.48, TILT = -0.15;
    const CT = Math.cos(TILT), ST = Math.sin(TILT);
    const pulse = Math.pow(Math.max(0, Math.cos(TAU * 2 * ph)), 10);

    // @section role:accretion_lens | 引力透镜弯曲吸积盘、黑曜视界与光子环
    for (let y = CY - 38; y <= CY + 38; y++) {
      for (let x = CX - 54; x <= CX + 54; x++) {
        const dx = x - CX, dy = y - CY;
        const u = dx * CT + dy * ST, v = -dx * ST + dy * CT;
        const r = Math.hypot(u, v);
        let s = null;
        if (v > 0) s = sampleDisk(u, -v / SI, ph);
        if (!s && r > RS) {
          const k = 1 - (E * E) / (r * r), bu = u * k, bv = v * k, si = k > 0 ? SI_ARCH : SI;
          if (-bv / si > 0) s = sampleDisk(bu, -bv / si, ph);
        }
        if (!s || s.I < 0.08) {
          if (r < RS - 0.4) {
            surf.putOverwrite(x, y, 1);
          } else if (r < RS + 0.9) {
            const a = Math.atan2(v, u);
            const f = 0.5 + 0.5 * Math.cos(3 * a + TAU * 2 * ph) + pulse * 0.4;
            surf.putOverwrite(x, y, f > 0.5 ? 6 : 5);
          }
          continue;
        }
        const I = clamp(s.I * 1.15 * (1 + 0.45 * s.dop) * (1 + 0.25 * pulse));
        const lv = clamp(Math.round(2 + I * 4), 2, 6);
        surf.dot(x, y, lv, clamp(I * 1.45), 0, 0, surf.activeZone, true);
      }
    }

    // @section role:infall_debris | 螺旋吸入流光与被拉丝吞噬的碎屑
    cycle(t, dur, 28, 7107, r => r.range(0.45, 0.85), (age, L, rng) => {
      const a0 = rng.range(0, TAU), d0 = rng.range(38, 58);
      const q = Math.pow(age / L, 1.55);
      const d = RS + 2 + (d0 - RS - 2) * (1 - q), a = a0 + 1.2 * q;
      const q2 = Math.pow(Math.max(0, age - 0.07) / L, 1.55);
      const d2 = RS + 2 + (d0 - RS - 2) * (1 - q2), a2 = a0 + 1.2 * q2;
      if (d < RS + 2.5) return;
      const x1 = CX + Math.cos(a) * d * 1.05, y1 = CY + Math.sin(a) * d * 0.72;
      const x0 = CX + Math.cos(a2) * d2 * 1.05, y0 = CY + Math.sin(a2) * d2 * 0.72;
      drawDitherLine(surf, x0, y0, x1, y1, u => (u > 0.6 ? 6 : 4), Math.min(1, age * 6));
    });

    surf.addLight(CX, CY, 44, 0.48 + 0.2 * pulse);
    surf.addDarkRim(2);
    return { impact: 0.45 + 0.35 * pulse, energy: 0.92, headX: CX, headY: CY };
  }
};
