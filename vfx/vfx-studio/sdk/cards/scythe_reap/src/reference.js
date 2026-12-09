import { clamp, fbm2 } from "../../../core/math.js";
import { P, SimParticles, createRng, drawCrescentSmear, drawSparkle, outExpo, smooth, stepDeterministic } from "../../../core/pixelfx-kit.js";

function makeScytheSim(cx, cy) {
  const R = createRng(709);
  const ps = new SimParticles({ rng: R });
  let t = 0, acc = 0;
  return {
    ps,
    update(dt) {
      t += dt;
      if (t > 0.14 && t < 0.72) {
        acc += dt * 42;
        while (acc >= 1) {
          acc--;
          const a = R.range(-2.3, 0.85), r = R.range(36, 49);
          const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r * 0.62;
          ps.spawn(P.VAPOUR, x, y, Math.cos(a) * R.range(8, 28), -R.range(10, 32), R.range(0.35, 0.72), 3, R.range(3, 5.5));
          if (R.chance(0.35)) ps.spawn(P.MOTE, x, y, Math.cos(a) * R.range(20, 60), -R.range(14, 42), R.range(0.25, 0.55), 5, 0.8);
        }
      }
      ps.update(dt);
    }
  };
}

export const scytheReapCard = {
  id: "card_scythe_reap",
  type: "body",
  name: "死神镰月暗斩",
  durationSec: 1.08,
  draw(surf, t) {
    const dur = 1.08, u = clamp(t / dur);
    const CX = 58, CY = 66;
    if (u >= 0.97) return { impact: 0, energy: 0, headX: CX + 40, headY: CY + 10 };

    const sim = stepDeterministic("card_scythe_reap_v28", () => makeScytheSim(CX, CY), t);
    // @section role:reap_vapour | 冷雾烟缕底层
    sim.ps.draw(surf, "back");

    // @section role:dark_scythe_arc | 黑曜暗腹苍白刃巨镰弧
    const head = outExpo(clamp(t / 0.22));
    const tail = smooth(0.36, 0.86, t);
    const age = clamp(t / 0.88);
    const [tipX, tipY] = drawCrescentSmear(surf, {
      cx: CX, cy: CY, radius: 50, sy: 0.62, rot: -0.22,
      a0: -2.45, a1: 0.92, width: 17 * (1 - tail * 0.45),
      headU: head, tailU: tail, age, traceAlpha: 0.5 * (1 - smooth(0.45, 0.92, t)),
      darkHollow: true, lightStrength: 0.22
    });

    // FBM tear-out along dissolving tail
    if (t > 0.42) {
      const tear = clamp((t - 0.42) / 0.48);
      for (let y = 18; y < 110; y += 2) {
        for (let x = 14; x < 116; x += 2) {
          if (surf.level[y * surf.w + x] > 0 && fbm2(x * 0.14, y * 0.14 - t * 3, 91) < tear * 0.78) {
            surf.clearPixel(x, y);
            surf.clearPixel(x + 1, y);
          }
        }
      }
    }
    if (t >= 0.16 && t < 0.44) {
      drawSparkle(surf, tipX, tipY, 10 * (1 - (t - 0.16) / 0.28), 6, 4, 0.55);
    }
    sim.ps.draw(surf, "front");

    surf.addDarkRim(2);
    return { impact: t >= 0.18 && t <= 0.36 ? 0.95 : 0.25, energy: 1 - u, headX: tipX, headY: tipY };
  }
};
