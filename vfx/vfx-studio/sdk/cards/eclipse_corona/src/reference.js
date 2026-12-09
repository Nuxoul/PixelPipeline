import { clamp } from "../../../core/math.js";
import { TAU, burst, cycle } from "../../../core/pixelfx-kit.js";

export const eclipseCoronaCard = {
  id: "card_eclipse_corona",
  type: "body",
  name: "黑日蚀光冕钻环",
  durationSec: 1.6,
  draw(surf, t) {
    const dur = 1.6, ph = (t % dur) / dur;
    const CX = 64, CY = 64, R = 18, BEAD = -0.72;
    const breathe = 1 + 0.09 * Math.sin(ph * TAU);

    // Background twinkling stars outside corona
    cycle(t, dur, 22, 7501, r => r.range(0.6, 1.2), (age, L, rng) => {
      const x = rng.range(6, 122), y = rng.range(6, 122);
      if (Math.hypot(x - CX, y - CY) < R + 18) return;
      const k = Math.sin((Math.PI * age) / L);
      surf.dot(x, y, k > 0.72 ? 6 : 4, k);
    });

    // @section role:corona_streamers | 24 道沿赤道伸展的弯曲珍珠长流光与内光冕
    burst(24, 7517, (rng, i) => {
      const side = i % 2 ? 0 : Math.PI;
      const spread = rng.range(-0.68, 0.68) * (rng.chance(0.72) ? 1 : 2.1);
      const a0 = side + spread;
      const eq = Math.abs(Math.cos(a0));
      const baseLen = rng.range(12, 30) * (0.45 + 0.75 * eq);
      const len = baseLen * (1 + 0.16 * Math.sin(ph * TAU * (1 + (i % 2)) + i));
      const curl = rng.range(-0.00035, 0.00035);
      for (let d = 3; d <= len; d += 0.6) {
        const u = d / len, a = a0 + curl * d * d, rr = R + 1 + d;
        const lv = u < 0.32 ? 5 : u < 0.68 ? 4 : 3;
        surf.dot(CX + Math.cos(a) * rr, CY + Math.sin(a) * rr, lv, u < 0.72 ? 1 : (1 - u) * 3.6);
      }
    });

    // Streaked inner corona collar
    const W = R + 11;
    for (let y = CY - W; y <= CY + W; y++) {
      for (let x = CX - W; x <= CX + W; x++) {
        const dx = x - CX, dy = y - CY, r = Math.hypot(dx, dy);
        if (r < R - 0.5 || r > R + 9.5 * breathe) continue;
        const a = Math.atan2(dy, dx), e = (r - R) / (9.5 * breathe);
        const streak = 0.55 + 0.3 * Math.cos(a * 19 + Math.sin(a * 5) * 1.8) + 0.15 * Math.cos(a * 33 - ph * TAU);
        const I = Math.pow(1 - e, 2.1) * streak * (0.75 + 0.4 * Math.abs(Math.cos(a)));
        if (r < R + 1.0) { surf.putOverwrite(x, y, 6); continue; }
        if (I < 0.12) continue;
        const lv = I > 0.68 ? 6 : I > 0.4 ? 5 : I > 0.22 ? 4 : 3;
        surf.dot(x, y, lv, clamp(I * 1.5));
      }
    }

    // @section role:black_moon_bead | 黑曜暗月与右上缘炽白钻石星珠
    for (let y = CY - R; y <= CY + R; y++) {
      for (let x = CX - R; x <= CX + R; x++) {
        const dx = x - CX, dy = y - CY, r = Math.hypot(dx, dy);
        if (r >= R - 0.4) continue;
        const earthshine = r > R - 2.3 && dx < -R * 0.42;
        surf.putOverwrite(x, y, earthshine ? 2 : 1);
      }
    }

    const bx = CX + Math.cos(BEAD) * (R + 0.5), by = CY + Math.sin(BEAD) * (R + 0.5);
    const bk = 0.76 + 0.24 * Math.sin(ph * TAU * 2 + 0.8);
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + 0.14;
      const len = (i % 2 ? 8 : 24) * bk * (i === 1 || i === 5 ? 1.5 : 1);
      for (let d = 1; d <= len; d += 0.5) {
        const u = d / len, px = bx + Math.cos(a) * d, py = by + Math.sin(a) * d;
        if (Math.hypot(px - CX, py - CY) < R - 0.5) break;
        surf.dot(px, py, u < 0.36 ? 6 : u < 0.72 ? 5 : 4, u < 0.55 ? 1 : (1 - u) * 2.2);
      }
    }
    surf.disk(bx, by, 3.2 * bk, 5);
    surf.disk(bx, by, 1.8 * bk, 6);
    surf.addLight(bx, by, 38 * bk, 0.85 * bk);
    surf.addLight(CX, CY, 44 * breathe, 0.35);

    surf.addDarkRim(2);
    return { impact: 0.45 + 0.25 * bk, energy: 0.92, headX: bx, headY: by };
  }
};
