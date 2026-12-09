import { clamp, lerp } from "../../../core/math.js";
import { P, PF, SimParticles, TAU, createRng, drawFlare8, drawTiltedBand, outExpo, smooth, stepDeterministic } from "../../../core/pixelfx-kit.js";

function makeFireRingSim(cx, gnd) {
  const R = createRng(1509);
  const ps = new SimParticles({ rng: R, ground: () => gnd + 6 });
  let t = 0, flashed = false, acc = 0;
  return {
    ps,
    update(dt) {
      t += dt;
      if (!flashed && t >= 0.04) {
        flashed = true;
        for (let i = 0; i < 20; i++) {
          const a = R.range(0, TAU), sp = R.range(60, 170);
          ps.spawn(P.SPARK, cx, gnd - 2, Math.cos(a) * sp, Math.sin(a) * sp * 0.35 - R.range(35, 95), R.range(0.2, 0.5), 6, 1.1);
        }
      }
      if (t >= 0.05 && t < 0.72) {
        const ru = clamp((t - 0.05) / 0.67);
        const rad = lerp(8, 52, outExpo(ru));
        acc += dt * 75 * (1 - ru * 0.55);
        while (acc >= 1) {
          acc--;
          const a = R.range(0, TAU);
          const x = cx + Math.cos(a) * rad, y = gnd + Math.sin(a) * rad * 0.36;
          const back = Math.sin(a) < 0 ? PF.BACK : 0;
          ps.spawn(P.FIRE, x, y - 1, Math.cos(a) * R.range(12, 34), -R.range(26, 68) * (1 - ru * 0.4), R.range(0.24, 0.46), 5, R.range(2.6, 4.8) * (1 - ru * 0.35), 0, PF.SMOKES | back);
          if (R.chance(0.3)) ps.spawn(P.EMBER, x, y - 2, Math.cos(a) * 18, -R.range(25, 58), R.range(0.38, 0.72), 6, 1.2);
        }
      }
      ps.update(dt);
    }
  };
}

export const fireRingCard = {
  id: "card_fire_ring",
  type: "body",
  name: "烈焰扩散地环",
  durationSec: 1.18,
  draw(surf, t) {
    const dur = 1.18, u = clamp(t / dur);
    const CX = 64, GND = 84;
    if (u >= 0.97) return { impact: 0, energy: 0, headX: CX, headY: GND };

    const sim = stepDeterministic("card_fire_ring_v28", () => makeFireRingSim(CX, GND), t);
    sim.ps.draw(surf, "back");

    // @section role:scorch_ring | 中心起闪与地面透视火环波前
    if (t < 0.2) {
      drawFlare8(surf, CX, GND - 2, 30 * (1 - t / 0.2), 1 - t / 0.2, 0);
      surf.addLight(CX, GND - 2, 34, 0.85 * (1 - t / 0.2));
    }
    const ru = clamp((t - 0.04) / 0.82);
    if (ru > 0 && ru < 1) {
      const rad = lerp(8, 54, outExpo(ru));
      const fade = 1 - smooth(0.52, 1, ru);
      drawTiltedBand(surf, CX, GND, rad, 0.36, lerp(6.5, 1.4, ru), fade, null, ru < 0.2);
      if (ru > 0.14) {
        drawTiltedBand(surf, CX, GND, rad * 0.78, 0.36, 2.2 * fade, fade * 0.55, null, false);
      }
      surf.addLight(CX, GND, rad + 12, 0.42 * fade);
    }

    // @section role:ring_flames | 前景跃动火舌与火星
    sim.ps.draw(surf, "front");

    surf.addDarkRim(2);
    return { impact: t >= 0.04 && t <= 0.18 ? 0.95 : 0.3, energy: 1 - u, headX: CX, headY: GND };
  }
};
