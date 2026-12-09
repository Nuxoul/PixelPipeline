import { clamp } from "../../../core/math.js";
import { P, SimParticles, TAU, createRng, drawCrescentSmear, drawSparkle, drawTiltedBand, outExpo, smooth, stepDeterministic } from "../../../core/pixelfx-kit.js";

function makeSpinSim(cx, cy) {
  const R = createRng(411);
  const ps = new SimParticles({ rng: R, ground: () => 104 });
  let t = 0, spawned = 0;
  return {
    ps,
    update(dt) {
      t += dt;
      if (t >= 0.06 && t < 0.28 && spawned < 24) {
        const ang = (t / 0.26) * TAU * 1.1;
        for (let k = 0; k < 2; k++) {
          spawned++;
          const a = ang + R.range(-0.25, 0.25);
          const x = cx + Math.cos(a) * 44, y = cy + Math.sin(a) * 18;
          const tx = -Math.sin(a), ty = Math.cos(a) * 0.42;
          const sp = R.range(70, 175);
          ps.spawn(k === 0 ? P.SPARK : P.MOTE, x, y, tx * sp + Math.cos(a) * 28, ty * sp - 12, R.range(0.18, 0.46), R.pick([5, 6]), 0.9);
        }
      }
      ps.update(dt);
    }
  };
}

export const spinSlashCard = {
  id: "card_spin_slash",
  type: "body",
  name: "旋风周身回斩",
  durationSec: 0.82,
  draw(surf, t) {
    const dur = 0.82, u = clamp(t / dur);
    const CX = 64, CY = 68;
    if (u >= 0.97) return { impact: 0, energy: 0, headX: CX, headY: CY };

    // @section role:spin_ring | 360° 倾斜透视斩弧与闭环闪光
    const head = outExpo(clamp(t / 0.22));
    const tail = smooth(0.2, 0.56, t);
    const closedFlash = t >= 0.2 && t <= 0.28;
    drawCrescentSmear(surf, {
      cx: CX, cy: CY, radius: 48, sy: 0.38, rot: -0.1,
      a0: -Math.PI, a1: Math.PI + 0.35, width: 13 * (1 - tail * 0.55),
      headU: head, tailU: tail, age: closedFlash ? 0 : clamp(t / 0.6),
      traceAlpha: 0.72 * (1 - smooth(0.28, 0.8, t)), hotLeading: true, lightStrength: 0.3
    });
    if (t >= 0.16 && t < 0.62) {
      const bu = clamp((t - 0.16) / 0.46);
      drawTiltedBand(surf, CX, CY + 4, 42 + 12 * outExpo(bu), 0.36, 4.5 * (1 - bu), 0.85 * (1 - bu), null, bu < 0.22);
    }
    if (closedFlash) {
      drawSparkle(surf, CX - 46, CY, 10, 6, 5, 0.6);
      drawSparkle(surf, CX + 46, CY, 10, 6, 5, 0.6);
    }

    // @section role:spin_sparks | 离心切线火花与星屑
    const sim = stepDeterministic("card_spin_slash_v28", () => makeSpinSim(CX, CY), t);
    sim.ps.draw(surf);

    surf.addDarkRim(2);
    return { impact: closedFlash ? 0.96 : 0.35, energy: 1 - u, headX: CX, headY: CY };
  }
};
