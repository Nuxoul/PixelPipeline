import { clamp } from "../../../core/math.js";
import { P, SimParticles, TAU, createRng, drawBolt, drawSparkle, generateBolt, smooth, stepDeterministic } from "../../../core/pixelfx-kit.js";

const NODES = [[14, 62], [48, 46], [82, 70], [114, 52]];

function makeChainSim() {
  const R = createRng(3304);
  const ps = new SimParticles({ rng: R, ground: () => 104 });
  let t = 0, hitCount = 0;
  return {
    ps,
    update(dt) {
      t += dt;
      for (let i = hitCount; i < NODES.length; i++) {
        if (t < i * 0.065) break;
        hitCount = i + 1;
        const [nx, ny] = NODES[i];
        for (let k = 0; k < 10; k++) {
          const a = R.range(0, TAU), sp = R.range(60, 175);
          ps.spawn(P.SPARK, nx, ny, Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.16, 0.42), 6, 1);
        }
      }
      ps.update(dt);
    }
  };
}

export const chainLightningCard = {
  id: "card_chain_lightning",
  type: "body",
  name: "三段弹射连锁闪电",
  durationSec: 0.92,
  draw(surf, t) {
    const dur = 0.92, u = clamp(t / dur);
    if (u >= 0.97) return { impact: 0, energy: 0, headX: 114, headY: 52 };

    const slot = Math.floor(t * 24);
    const R = createRng(3319 + slot * 41);
    const fade = 1 - smooth(0.54, 0.94, u);

    // @section role:chain_arcs | 三段依次跃迁主链与接地分叉
    for (let i = 0; i < NODES.length - 1; i++) {
      const t0 = i * 0.065;
      if (t < t0) continue;
      const [ax, ay] = NODES[i], [bx, by] = NODES[i + 1];
      const hot = t - t0 < 0.1;
      const pts = generateBolt(R, ax, ay, bx, by, { jag: 0.28, depth: 4 });
      drawBolt(surf, pts, (hot ? 3.8 : 2.3) * fade, 6, 4, fade, 0.42 * fade);
      // Secondary thinner parallel flicker arc
      if (fade > 0.3) {
        const pts2 = generateBolt(R, ax, ay, bx, by, { jag: 0.38, depth: 3 });
        drawBolt(surf, pts2, 1.1, 5, 3, fade * 0.72, 0.15 * fade);
      }
    }

    // @section role:chain_nodes | 目标节点过载星芒与接地放电
    for (let i = 1; i < NODES.length; i++) {
      const t0 = i * 0.065;
      if (t < t0) continue;
      const [nx, ny] = NODES[i];
      const age = t - t0;
      const pop = age < 0.14 ? 1.2 : 1;
      drawSparkle(surf, nx, ny, 9 * pop * fade, 6, 4, 0.65 * fade);
      if (age < 0.42) {
        const gPts = generateBolt(R, nx, ny, nx + R.range(-8, 8), 102, { jag: 0.25, depth: 3 });
        drawBolt(surf, gPts, 1.5 * fade, 6, 4, fade * 0.85, 0.22 * fade);
      }
    }

    const sim = stepDeterministic("card_chain_lightning_v28", makeChainSim, t);
    sim.ps.draw(surf);

    surf.addDarkRim(2);
    return { impact: u >= 0.05 && u <= 0.34 ? 0.96 : 0.3, energy: fade, headX: 114, headY: 52 };
  }
};
