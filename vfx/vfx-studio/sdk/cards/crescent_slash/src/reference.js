import { clamp } from "../../../core/math.js";
import { P, SimParticles, createRng, drawCrescentSmear, drawSparkle, outBack, outExpo, smooth, stepDeterministic } from "../../../core/pixelfx-kit.js";

function makeSlashSim(cx, cy, tipX, tipY, tipAng) {
  const R = createRng(102);
  const ps = new SimParticles({ rng: R, ground: () => 104 });
  let t = 0, landed = false;
  return {
    ps,
    update(dt) {
      t += dt;
      if (!landed && t >= 0.08) {
        landed = true;
        for (let i = 0; i < 12; i++) {
          const a = tipAng + R.range(-0.55, 0.55), sp = R.range(110, 260);
          ps.spawn(P.SPARK, tipX, tipY, Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.16, 0.42), 6, 1.1);
        }
        for (let i = 0; i < 16; i++) {
          const a = -2.4 + 3.4 * R.range(0.25, 1);
          const lx = Math.cos(a) * 44, ly = Math.sin(a) * 44 * 0.62;
          const x = cx + lx * Math.cos(-0.36) - ly * Math.sin(-0.36);
          const y = cy + lx * Math.sin(-0.36) + ly * Math.cos(-0.36);
          const dx = x - cx, dy = y - cy, l = Math.hypot(dx, dy) || 1, sp = R.range(24, 78);
          ps.spawn(P.MOTE, x, y, (dx / l) * sp, (dy / l) * sp - 10, R.range(0.22, 0.48), R.pick([5, 6]), 0.75);
        }
      }
      ps.update(dt);
    }
  };
}

export const crescentSlashCard = {
  id: "card_crescent_slash",
  type: "body",
  name: "弯月疾斩",
  durationSec: 0.78,
  draw(surf, t) {
    const dur = 0.78, u = clamp(t / dur);
    const CX = 58, CY = 62, R0 = 44, SY = 0.62, ROT = -0.36, A0 = -2.55, A1 = 0.95;
    if (u >= 0.97) return { impact: 0, energy: 0, headX: CX + 30, headY: CY + 14 };

    const sweep = 0.09, hold = 0.08, trail = 0.28;
    // @section role:echo_arc | 内层回声刀风弧
    const ue = t - 0.025;
    if (ue > 0) {
      const hE = outExpo(clamp(ue / sweep));
      const tE = smooth(sweep + 0.04, sweep + 0.04 + 0.24, ue);
      const ageE = clamp(ue / (sweep + 0.28));
      drawCrescentSmear(surf, {
        cx: CX, cy: CY, radius: R0 * 0.76, sy: SY, rot: ROT,
        a0: A0 + 0.32, a1: A1 - 0.14, width: 6.5 * (1 - tE * 0.55),
        headU: hE, tailU: tE, age: Math.min(1, ageE + 0.18), hotLeading: false, lightStrength: 0.16
      });
    }

    // @section role:main_slash | 主弯月锥形刀光与残留点迹
    const head = outExpo(clamp(t / sweep));
    const tail = smooth(sweep + hold, sweep + hold + trail, t);
    const age = clamp(t / (sweep + hold + trail));
    const traceA = 0.75 * (1 - clamp((t - sweep - hold) / (trail + 0.24)));
    const [tipX, tipY] = drawCrescentSmear(surf, {
      cx: CX, cy: CY, radius: R0, sy: SY, rot: ROT,
      a0: A0, a1: A1, width: 13.5 * (1 - tail * 0.55),
      headU: head, tailU: tail, age, traceAlpha: traceA, hotLeading: true, lightStrength: 0.34
    });

    // @section role:slash_sparks | 斩尖闪光与物理火星飞溅
    const g = t - sweep * 0.55;
    if (g > 0 && g < 0.26) {
      const arm = 11 * outBack(clamp(g / 0.06), 1.9) * (1 - g / 0.26);
      drawSparkle(surf, tipX, tipY, arm, 6, 4, 0.65);
    }
    const sim = stepDeterministic("card_crescent_slash_v28", () => makeSlashSim(CX, CY, tipX, tipY, 0.85), t);
    sim.ps.draw(surf);

    surf.addDarkRim(2);
    return { impact: t >= 0.04 && t <= 0.18 ? 0.96 : 0.2, energy: 1 - u, headX: tipX, headY: tipY };
  }
};
