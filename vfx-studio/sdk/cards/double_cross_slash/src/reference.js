import { clamp } from "../../../core/math.js";
import { P, SimParticles, createRng, drawCrescentSmear, drawFlare8, drawSparkle, outExpo, smooth, stepDeterministic } from "../../../core/pixelfx-kit.js";

function makeCrossSim(cx, cy) {
  const R = createRng(204);
  const ps = new SimParticles({ rng: R, ground: () => 106 });
  let t = 0, burst1 = false, burst2 = false;
  return {
    ps,
    update(dt) {
      t += dt;
      if (!burst1 && t >= 0.07) {
        burst1 = true;
        for (let i = 0; i < 8; i++) {
          const a = 0.6 + R.range(-0.6, 0.6), sp = R.range(90, 210);
          ps.spawn(P.SPARK, cx + 18, cy + 12, Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.14, 0.34), 6, 1);
        }
      }
      if (!burst2 && t >= 0.16) {
        burst2 = true;
        for (let i = 0; i < 20; i++) {
          const a = R.range(0, Math.PI * 2), sp = R.range(80, 240);
          ps.spawn(i % 3 === 0 ? P.MOTE : P.SPARK, cx, cy, Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.2, 0.48), R.pick([5, 6]), 1.1);
        }
      }
      ps.update(dt);
    }
  };
}

export const doubleCrossSlashCard = {
  id: "card_double_cross_slash",
  type: "body",
  name: "双刃交叉连斩",
  durationSec: 0.84,
  draw(surf, t) {
    const dur = 0.84, u = clamp(t / dur);
    const CX = 64, CY = 62;
    if (u >= 0.97) return { impact: 0, energy: 0, headX: CX, headY: CY };

    const flash = t >= 0.15 && t <= 0.24;
    // @section role:slash_a | 第一段左上至右下斜劈弧（精准穿过中心交点）
    {
      const head = outExpo(clamp(t / 0.08));
      const tail = smooth(0.18, 0.48, t);
      const age = flash ? 0 : clamp(t / 0.54);
      drawCrescentSmear(surf, {
        cx: CX - 7, cy: CY + 7, radius: 48, sy: 0.21, rot: 0.76,
        a0: -3.02, a1: -0.12, width: 12.5 * (1 - tail * 0.45),
        headU: head, tailU: tail, age, traceAlpha: 0.75 * (1 - smooth(0.24, 0.78, t)), hotLeading: true
      });
    }
    // @section role:slash_b | 第二段右上至左下反手交叉弧（与第一段形成锐利 X）
    if (t >= 0.08) {
      const tb = t - 0.08;
      const head = outExpo(clamp(tb / 0.08));
      const tail = smooth(0.17, 0.46, tb);
      const age = flash ? 0 : clamp(tb / 0.52);
      drawCrescentSmear(surf, {
        cx: CX + 7, cy: CY + 7, radius: 48, sy: 0.21, rot: -0.76,
        a0: -0.12, a1: -3.02, width: 12.5 * (1 - tail * 0.45),
        headU: head, tailU: tail, age, traceAlpha: 0.75 * (1 - smooth(0.24, 0.74, tb)), hotLeading: true
      });
    }
    // @section role:cross_burst | X 交点白闪星爆与火星
    if (t >= 0.15) {
      const bu = clamp((t - 0.15) / 0.44);
      if (bu < 0.7) {
        drawFlare8(surf, CX, CY, 34 * (1 - bu / 0.7), 1 - bu / 0.7, Math.PI * 0.25);
        drawSparkle(surf, CX, CY, 15 * (1 - bu / 0.7), 6, 5, 0.8);
      }
      if (bu < 1) {
        const rr = 6 + 34 * outExpo(bu);
        surf.ring(CX, CY, rr, rr * 0.78, Math.max(0.9, 3 * (1 - bu)), bu < 0.25 ? 6 : 5, 4, 2);
      }
    }
    const sim = stepDeterministic("card_double_cross_slash_v28b", () => makeCrossSim(CX, CY), t);
    sim.ps.draw(surf);

    surf.addDarkRim(2);
    return { impact: flash ? 1 : 0.25, energy: 1 - u, headX: CX, headY: CY };
  }
};
