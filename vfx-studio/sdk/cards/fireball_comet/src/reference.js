import { clamp, fbm2, lerp } from "../../../core/math.js";
import { TAU, cycle } from "../../../core/pixelfx-kit.js";

export const fireballCometCard = {
  id: "card_fireball_comet",
  type: "body",
  name: "烈焰彗星火球",
  durationSec: 1.0,
  draw(surf, t) {
    const dur = 1.0, ph = (t % dur) / dur;
    const HX = 88, HY = 64, R = 15;

    // @section role:comet_tail | 冷却焰团、浓烟与拖尾火星
    cycle(t, dur, 22, 1301, r => r.range(0.32, 0.56), (age, L, rng) => {
      const k = age / L;
      const sx = HX - 6 - k * 66;
      const sy = HY + rng.range(-10, 10) * (0.4 + k * 0.9) - k * 9 + Math.sin(k * 7 + rng.next() * 6) * 3;
      const rad = lerp(rng.range(6, 10.5), 2.2, k);
      if (k > 0.55) {
        const sm = (k - 0.55) / 0.45;
        surf.softDisc(sx, sy, rad * (1 + sm * 0.7), sm < 0.5 ? 3 : 2, (1 - sm) * 0.62);
      } else {
        const lv = k < 0.2 ? 6 : k < 0.38 ? 5 : 4;
        surf.disk(sx, sy, rad, Math.max(2, lv - 2), -1, 0);
        surf.disk(sx + rad * 0.16, sy - rad * 0.12, rad * 0.72, lv, -1, 0);
      }
    });

    // Shedding bright embers trailing behind
    cycle(t, dur, 18, 1309, r => r.range(0.35, 0.68), (age, L, rng) => {
      const k = age / L;
      const ex = HX - 4 - k * rng.range(48, 76);
      const ey = HY + rng.range(-16, 16) + Math.sin(k * 9 + rng.next() * 6) * 4 - k * 8;
      const lv = k < 0.35 ? 6 : k < 0.7 ? 5 : 3;
      surf.dot(ex, ey, lv, 1 - k * 0.7, -1, 0);
      if (k < 0.45) surf.dot(ex + 1, ey, 4, 0.7);
    });

    // @section role:fireball_head | 沸腾白热球核与噪波烈焰日冕
    for (let y = HY - R - 8; y <= HY + R + 8; y++) {
      for (let x = HX - R - 18; x <= HX + R + 5; x++) {
        const dx = (x - HX) * (x < HX ? 0.62 : 1.05);
        const dy = y - HY;
        const d = Math.hypot(dx, dy) / R;
        const ang = Math.atan2(dy, dx);
        const turb = (fbm2(x * 0.16 + ph * 8, y * 0.16, 55) - 0.5) * 0.42;
        const eff = d + turb * (x < HX ? 1.25 : 0.7);
        if (eff > 1.08) continue;
        const lv = eff < 0.38 ? 6 : eff < 0.64 ? 5 : eff < 0.84 ? 4 : eff < 0.96 ? 3 : 2;
        surf.dot(x, y, lv, eff > 0.96 ? 0.75 : 1, 1.4, Math.sin(ang) * 0.2);
      }
    }
    surf.addLight(HX + 2, HY, 34, 0.82);
    surf.addDarkRim(2);
    return { impact: 0.65, energy: 0.95, headX: HX + 10, headY: HY };
  }
};
