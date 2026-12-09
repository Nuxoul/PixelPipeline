import { clamp, lerp } from "../../../core/math.js";
import { TAU, burst, drawSparkle, drawTiltedBand, inQuad, outExpo, smooth } from "../../../core/pixelfx-kit.js";

function drawPlus(surf, x, y, size, lv, alpha) {
  const s = Math.max(1, Math.round(size));
  surf.dot(x, y, 6, alpha);
  for (let d = 1; d <= s; d++) {
    surf.dot(x + d, y, lv, alpha);
    surf.dot(x - d, y, lv, alpha);
    surf.dot(x, y + d, lv, alpha);
    surf.dot(x, y - d, lv, alpha);
  }
}

export const healingRingCard = {
  id: "card_healing_ring",
  type: "body",
  name: "翡翠治愈波纹",
  durationSec: 1.24,
  draw(surf, t) {
    const dur = 1.24, u = clamp(t / dur), LAND = 0.2;
    const CX = 64, GND = 88;
    if (u >= 0.97) return { impact: 0, energy: 0, headX: CX, headY: GND };

    // @section role:heal_wave | 翡翠光种落入地面与柔和治愈光环
    if (t < LAND) {
      const k = inQuad(t / LAND);
      const sy = lerp(34, GND, k);
      surf.disk(CX, sy, 3.6, 5);
      surf.disk(CX, sy, 2.0, 6);
      surf.softDisc(CX, sy - 6, 4.5, 4, 0.35);
      surf.addLight(CX, sy, 16, 0.55);
    } else {
      const wu = clamp((t - LAND) / (dur - LAND));
      const rad = lerp(6, 54, outExpo(clamp(wu / 0.72)));
      const waveA = 1 - smooth(0.45, 0.92, wu);
      if (waveA > 0.02) {
        surf.softDisc(CX, GND, rad * 0.9, 4, d => (1 - d) * 0.25 * waveA);
        drawTiltedBand(surf, CX, GND, rad, 0.34, lerp(5.2, 1.4, wu), waveA, null, wu < 0.2);
        if (wu > 0.14) {
          drawTiltedBand(surf, CX, GND, rad * 0.72, 0.34, 2.2 * waveA, waveA * 0.65, null, false);
        }
        surf.addLight(CX, GND, rad + 10, 0.4 * waveA);
      }
      if (wu < 0.25) drawSparkle(surf, CX, GND - 2, 14 * (1 - wu / 0.25), 6, 5, 0.75 * (1 - wu / 0.25));

      // @section role:plus_motes | 波前萌生的像素 + 号与光屑飘升
      burst(12, 6407, (rng, i) => {
        const ang = (i / 12) * TAU + rng.range(-0.2, 0.2);
        const dist = rng.range(12, 48);
        const spawnT = LAND + (dist / 54) * 0.32;
        if (t < spawnT) return;
        const pu = clamp((t - spawnT) / rng.range(0.55, 0.78));
        if (pu >= 1) return;
        const px = CX + Math.cos(ang) * dist + Math.sin(pu * 5 + i) * 2.5;
        const py = GND + Math.sin(ang) * dist * 0.34 - outExpo(pu) * rng.range(24, 46);
        const a = smooth(0, 0.15, pu) * (1 - smooth(0.65, 1, pu));
        drawPlus(surf, px, py, rng.chance(0.5) ? 2 : 1.5, pu < 0.3 ? 6 : 5, a);
        surf.addLight(px, py, 6, 0.22 * a);
      });
    }

    surf.addDarkRim(2);
    return { impact: t >= LAND && t <= LAND + 0.1 ? 0.8 : 0.2, energy: 1 - u, headX: CX, headY: GND };
  }
};
