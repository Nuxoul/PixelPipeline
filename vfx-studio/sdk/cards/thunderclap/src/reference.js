import { clamp, lerp } from "../../../core/math.js";
import { P, SimParticles, TAU, createRng, drawBolt, drawFlare8, drawTiltedBand, generateBolt, outExpo, smooth, stepDeterministic } from "../../../core/pixelfx-kit.js";

function makeClapSim(cx, gnd) {
  const R = createRng(3503);
  const ps = new SimParticles({ rng: R, ground: () => gnd });
  let t = 0, pop = false;
  return {
    ps,
    update(dt) {
      t += dt;
      if (!pop && t >= 0.03) {
        pop = true;
        for (let i = 0; i < 28; i++) {
          const a = -Math.PI * 0.5 + R.range(-1.42, 1.42), sp = R.range(95, 250);
          ps.spawn(P.SPARK, cx, gnd - 18, Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.2, 0.55), 6, 1.15);
        }
        for (let i = 0; i < 16; i++) {
          const s = i % 2 === 0 ? 1 : -1;
          ps.spawn(P.DUST, cx + s * R.range(4, 16), gnd - 2, s * R.range(50, 140), -R.range(8, 28), R.range(0.42, 0.85), 3, R.range(3.5, 6.2));
        }
      }
      ps.update(dt);
    }
  };
}

export const thunderclapCard = {
  id: "card_thunderclap",
  type: "body",
  name: "雷鸣震地电暴",
  durationSec: 1.0,
  draw(surf, t) {
    const dur = 1.0, u = clamp(t / dur);
    const CX = 64, CY = 72, GND = 98;
    if (u >= 0.97) return { impact: 0, energy: 0, headX: CX, headY: CY };

    const sim = stepDeterministic("card_thunderclap_v28", () => makeClapSim(CX, GND), t);
    sim.ps.draw(surf, "back");

    // @section role:thunder_ring | 撕地厚重冲击波与次级电环
    if (u < 0.78) {
      const ru = u / 0.78;
      drawTiltedBand(surf, CX, GND, lerp(8, 56, outExpo(ru)), 0.28, lerp(6.2, 1.2, ru), 1 - ru, null, ru < 0.2);
      if (ru > 0.1) {
        const ru2 = (ru - 0.1) / 0.9;
        drawTiltedBand(surf, CX, GND, lerp(6, 44, outExpo(ru2)), 0.28, 3 * (1 - ru2), 0.75 * (1 - ru2), null, false);
      }
    }

    // @section role:forked_stabs | 白闪爆心与六向刺地分叉雷弧
    if (u < 0.26) {
      drawFlare8(surf, CX, CY, 44 * (1 - u / 0.26), 1 - u / 0.26, 0.12);
      surf.disk(CX, CY, 14 * (1 - u / 0.26), 6);
    }
    if (u < 0.56) {
      const slot = Math.floor(t * 24);
      const R = createRng(3517 + slot * 37);
      const bf = 1 - smooth(0.24, 0.56, u);
      const targets = [
        [CX - 46, GND], [CX - 24, GND + 3], [CX + 24, GND + 3], [CX + 46, GND],
        [CX - 40, 30], [CX + 40, 30]
      ];
      for (const [tx, ty] of targets) {
        const pts = generateBolt(R, CX, CY, tx + R.range(-5, 5), ty, { jag: 0.26, depth: 4 });
        drawBolt(surf, pts, 2.4 * bf + 0.6, 6, 4, bf, 0.35 * bf);
      }
    }

    sim.ps.draw(surf, "front");
    surf.addLight(CX, CY, 42 * (1 - u), 0.75 * (1 - u));
    surf.addDarkRim(2);
    return { impact: u < 0.18 ? 1 : 0.25, energy: 1 - u, headX: CX, headY: CY };
  }
};
