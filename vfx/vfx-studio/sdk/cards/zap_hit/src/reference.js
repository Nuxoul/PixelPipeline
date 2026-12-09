import { clamp } from "../../../core/math.js";
import { P, SimParticles, TAU, createRng, drawBolt, drawSparkle, generateBolt, smooth, stepDeterministic } from "../../../core/pixelfx-kit.js";

function makeZapSim(cx, cy) {
  const R = createRng(3609);
  const ps = new SimParticles({ rng: R });
  let t = 0, pop = false;
  return {
    ps,
    update(dt) {
      t += dt;
      if (!pop && t >= 0.02) {
        pop = true;
        for (let i = 0; i < 18; i++) {
          const a = R.range(0, TAU), sp = R.range(70, 210);
          ps.spawn(P.SPARK, cx, cy, Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.14, 0.36), 6, 1);
        }
        for (let i = 0; i < 6; i++) {
          const a = R.range(0, TAU), sp = R.range(16, 48);
          ps.spawn(P.VAPOUR, cx + R.range(-4, 4), cy + R.range(-4, 4), Math.cos(a) * sp, Math.sin(a) * sp - 12, R.range(0.26, 0.5), 3, R.range(3, 5));
        }
      }
      ps.update(dt);
    }
  };
}

export const zapHitCard = {
  id: "card_zap_hit",
  type: "body",
  name: "瞬触电击受击",
  durationSec: 0.68,
  draw(surf, t) {
    const dur = 0.68, u = clamp(t / dur);
    const CX = 64, CY = 64;
    if (u >= 0.96) return { impact: 0, energy: 0, headX: CX, headY: CY };

    const sim = stepDeterministic("card_zap_hit_v28", () => makeZapSim(CX, CY), t);
    sim.ps.draw(surf, "back");

    // @section role:zap_knot | 切入电弧与高频过载锯齿电结
    const slot = Math.floor(t * 28);
    const R = createRng(3623 + slot * 47);
    const fade = 1 - smooth(0.35, 0.92, u);
    if (u < 0.25) {
      const inPts = generateBolt(R, 14, CY + R.range(-8, 8), CX, CY, { jag: 0.26, depth: 3 });
      drawBolt(surf, inPts, 2.4, 6, 4, 1 - u / 0.25, 0.4);
    }
    if (fade > 0.04) {
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU + R.range(-0.35, 0.35);
        const len = R.range(14, 34) * (0.4 + 0.7 * fade);
        const pts = generateBolt(R, CX, CY, CX + Math.cos(a) * len, CY + Math.sin(a) * len, { jag: 0.36, depth: 3 });
        drawBolt(surf, pts, 1.8 * fade + 0.5, 6, 4, fade, 0.28 * fade);
      }
      drawSparkle(surf, CX, CY, 13 * fade, 6, 5, 0.7 * fade);
    }

    sim.ps.draw(surf, "front");
    surf.addDarkRim(2);
    return { impact: u < 0.2 ? 0.96 : 0.2, energy: 1 - u, headX: CX, headY: CY };
  }
};
