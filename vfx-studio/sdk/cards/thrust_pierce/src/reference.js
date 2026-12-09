import { clamp, lerp } from "../../../core/math.js";
import { P, SimParticles, burst, createRng, drawBeamSeg, drawDitherLine, drawSparkle, outBack, outExpo, smooth, stepDeterministic } from "../../../core/pixelfx-kit.js";

function makeThrustSim(tx, ty) {
  const R = createRng(623);
  const ps = new SimParticles({ rng: R, ground: () => 104 });
  let t = 0, hit = false;
  return {
    ps,
    update(dt) {
      t += dt;
      if (!hit && t >= 0.07) {
        hit = true;
        for (let i = 0; i < 16; i++) {
          const a = R.range(-0.65, 0.65), sp = R.range(90, 240);
          ps.spawn(P.SPARK, tx, ty, Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.16, 0.4), 6, 1);
        }
        for (let i = 0; i < 10; i++) {
          ps.spawn(P.MOTE, tx - R.range(10, 48), ty + R.range(-8, 8), R.range(70, 150), R.range(-12, 12), R.range(0.16, 0.36), 5, 0.8);
        }
      }
      ps.update(dt);
    }
  };
}

export const thrustPierceCard = {
  id: "card_thrust_pierce",
  type: "body",
  name: "破空疾风突刺",
  durationSec: 0.76,
  draw(surf, t) {
    const dur = 0.76, u = clamp(t / dur);
    const X0 = 16, X1 = 104, CY = 64;
    if (u >= 0.97) return { impact: 0, energy: 0, headX: X1, headY: CY };

    const reach = outExpo(clamp(t / 0.1));
    const fade = 1 - smooth(0.24, 0.72, t);
    const tipX = lerp(X0 + 14, X1, reach);

    // @section role:thrust_cone | 高速突刺锥体与平行速度线束
    if (fade > 0.02) {
      drawBeamSeg(surf, lerp(X0, X0 + 28, smooth(0.18, 0.65, t)), CY, tipX, CY, 11 * fade, (uu, vv) => {
        if (vv < 0.28) return 6;
        if (vv < 0.62) return uu > 0.4 ? 5 : 4;
        return 2;
      }, fade);
      burst(10, 81, (rng, i) => {
        const dy = (i - 4.5) * 3.1;
        const sx = X0 + rng.range(0, 22) + smooth(0.18, 0.65, t) * 26;
        const ex = lerp(sx, tipX - Math.abs(dy) * 1.1, reach);
        if (ex > sx) {
          drawDitherLine(surf, sx, CY + dy, ex, CY + dy * 0.25, k => (k > 0.65 ? 6 : 4), fade * (1 - Math.abs(dy) / 22));
        }
      });
    }

    // @section role:pierce_rings | 竖直破风气环与尖端长星芒
    if (t >= 0.05) {
      const pu = clamp((t - 0.05) / 0.45);
      for (const [ox, delay, maxRy] of [[-12, 0, 28], [-32, 0.04, 21]]) {
        const ru = clamp((t - 0.05 - delay) / 0.36);
        if (ru <= 0 || ru >= 1) continue;
        const ry = lerp(5, maxRy, outExpo(ru));
        const rx = ry * 0.34;
        surf.ring(X1 + ox, CY, rx, ry, lerp(3.4, 0.8, ru), ru < 0.25 ? 6 : 5, 4, 2);
      }
      if (pu < 0.72) {
        const sf = 1 - pu / 0.72;
        const arm = 22 * outBack(clamp(pu / 0.14), 1.8) * sf;
        for (let d = 0; d <= arm * 1.4; d += 0.5) {
          surf.dot(tipX + d * 0.65, CY, d < arm * 0.5 ? 6 : 4, sf);
          surf.dot(tipX - d, CY, d < arm * 0.5 ? 6 : 4, sf);
        }
        drawSparkle(surf, tipX, CY, arm * 0.55, 6, 5, 0.7 * sf);
      }
    }

    const sim = stepDeterministic("card_thrust_pierce_v28", () => makeThrustSim(X1, CY), t);
    sim.ps.draw(surf);

    surf.addDarkRim(2);
    return { impact: t >= 0.06 && t <= 0.2 ? 0.96 : 0.25, energy: 1 - u, headX: tipX, headY: CY };
  }
};
