import { clamp, lerp } from "../../../core/math.js";
import { P, SimParticles, createRng, drawBeamSeg, drawFlare8, drawSparkle, outExpo, smooth, stepDeterministic } from "../../../core/pixelfx-kit.js";

function makeBeamSim(x1, cy) {
  const R = createRng(8209);
  const ps = new SimParticles({ rng: R });
  let t = 0, acc = 0;
  return {
    ps,
    update(dt) {
      t += dt;
      if (t >= 0.14 && t < 0.72) {
        acc += dt * 52;
        while (acc >= 1) {
          acc--;
          const a = Math.PI + R.range(-1.1, 1.1), sp = R.range(70, 210);
          ps.spawn(R.chance(0.65) ? P.SPARK : P.MOTE, x1, cy + R.range(-4, 4), Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.16, 0.36), 6, 1.0);
        }
      }
      ps.update(dt);
    }
  };
}

export const piercingBeamCard = {
  id: "card_piercing_beam",
  type: "body",
  name: "贯星聚能冲击光束",
  durationSec: 0.96,
  draw(surf, t) {
    const dur = 0.96, u = clamp(t / dur), FIRE = 0.14;
    const X0 = 16, X1 = 112, CY = 64;
    if (u >= 0.97) return { impact: 0, energy: 0, headX: X1, headY: CY };

    // @section role:muzzle_charge | 炮口前摇凝缩聚能
    if (t < FIRE) {
      const k = t / FIRE;
      const r = lerp(24, 5, outExpo(k));
      surf.ring(X0, CY, r * 0.45, r, 2.2, 6, 4, 2);
      drawSparkle(surf, X0, CY, 12 * k, 6, 5, 0.75 * k);
    } else {
      const bu = clamp((t - FIRE) / (dur - FIRE));
      const reach = outExpo(clamp(bu / 0.1));
      const shrink = smooth(0.56, 0.96, bu);
      const beamW = (bu < 0.14 ? 22 : 16) * (1 - shrink * 0.92) * (0.92 + 0.08 * Math.sin(t * 72));
      const endX = lerp(X0 + 10, X1, reach);

      // @section role:laser_shaft | 激波菱结主光束与推进光环
      if (beamW > 0.7) {
        drawBeamSeg(surf, X0, CY, endX, CY, beamW, (lu, vv) => {
          const diamond = 0.5 + 0.5 * Math.cos(lu * 24 - t * 28);
          const core = 0.34 + 0.24 * diamond;
          if (vv < core) return 6;
          if (vv < 0.68) return 5;
          if (vv < 0.88) return 3;
          return 2;
        }, 1 - shrink * 0.4);
      }
      // Travelling shock rings down the beam
      for (let i = 0; i < 4; i++) {
        const rk = ((bu * 2.8 + i * 0.25) % 1);
        const rx = lerp(X0 + 8, endX - 6, rk);
        const ry = beamW * 0.85 + 6 * (1 - rk);
        const ra = (1 - shrink) * (1 - rk * 0.5);
        if (ra > 0.05) surf.ring(rx, CY, ry * 0.28, ry, 1.8 * ra, 6, 4, 2);
      }
      // Muzzle & impact flares
      const ff = 1 - shrink;
      surf.ring(X0 + 3, CY, 6 * ff, 20 * ff, 2.5 * ff, 6, 5, 3);
      drawFlare8(surf, X0 + 2, CY, 18 * ff, ff, 0);
      if (reach > 0.75) {
        // @section role:beam_splash | 末端过载星爆与粒子反溅
        drawFlare8(surf, endX, CY, 26 * ff, ff, 0.2);
        drawSparkle(surf, endX, CY, 14 * ff, 6, 5, 0.85 * ff);
      }
      for (let x = X0; x <= endX; x += 20) surf.addLight(x, CY, 18 * ff, 0.34 * ff);
    }

    const sim = stepDeterministic("card_piercing_beam_v28", () => makeBeamSim(X1, CY), t);
    sim.ps.draw(surf);

    surf.addDarkRim(2);
    return { impact: t >= FIRE && t <= FIRE + 0.22 ? 1 : 0.4, energy: 1 - u, headX: X1, headY: CY };
  }
};
