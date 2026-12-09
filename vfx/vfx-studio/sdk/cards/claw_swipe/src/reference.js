import { clamp, lerp } from "../../../core/math.js";
import { B, P, SimBits, SimParticles, createRng, drawSparkle, outExpo, smooth, stepDeterministic } from "../../../core/pixelfx-kit.js";

function makeClawSim() {
  const R = createRng(517);
  const ps = new SimParticles({ rng: R, ground: () => 108 });
  const bits = new SimBits({ ground: () => 108 });
  let t = 0, fired = 0;
  const offs = [-16, 0, 16];
  return {
    ps, bits,
    update(dt) {
      t += dt;
      for (let i = fired; i < 3; i++) {
        if (t < i * 0.055 + 0.04) break;
        fired = i + 1;
        const ox = offs[i];
        for (let k = 0; k < 7; k++) {
          const u = k / 6;
          const x = lerp(34 + ox, 86 + ox, u), y = lerp(32 - ox * 0.45, 92 - ox * 0.45, u);
          ps.spawn(P.SPARK, x, y, R.range(40, 120), R.range(20, 100), R.range(0.16, 0.38), 6, 1);
          if (k % 2 === 0) bits.add({ kind: B.DRIP, x, y, vx: R.range(-18, 28), vy: R.range(-10, 35), g: 0.75, life: R.range(0.32, 0.6), lv: 5 });
        }
      }
      ps.update(dt);
      bits.update(dt);
    }
  };
}

export const clawSwipeCard = {
  id: "card_claw_swipe",
  type: "body",
  name: "三连利爪撕裂",
  durationSec: 0.86,
  draw(surf, t) {
    const dur = 0.86, u = clamp(t / dur);
    if (u >= 0.97) return { impact: 0, energy: 0, headX: 64, headY: 64 };

    // @section role:claw_rakes | 三道平行错峰爪痕（两端收拢与虚线残痕）
    const specs = [
      { ox: -15, oy: 11, delay: 0.0, scale: 0.88 },
      { ox: 0, oy: 0, delay: 0.055, scale: 1.08 },
      { ox: 15, oy: -11, delay: 0.11, scale: 0.9 }
    ];
    for (const s of specs) {
      const lt = t - s.delay;
      if (lt <= 0) continue;
      const head = outExpo(clamp(lt / 0.1));
      const close = smooth(0.22, 0.56, lt);
      const u0 = close * 0.5, u1 = Math.max(u0, head - close * 0.5);
      const age = clamp(lt / 0.58);
      const p0 = [32 + s.ox, 28 + s.oy];
      const p1 = [72 + s.ox, 56 + s.oy];
      const p2 = [92 + s.ox, 96 + s.oy];
      const steps = 42;
      for (let i = 0; i <= steps; i++) {
        const k = i / steps;
        const ik = 1 - k;
        const x = ik * ik * p0[0] + 2 * ik * k * p1[0] + k * k * p2[0];
        const y = ik * ik * p0[1] + 2 * ik * k * p1[1] + k * k * p2[1];
        if (k >= u0 && k <= u1 && close < 0.98) {
          const w = Math.sin(clamp((k - u0) / Math.max(0.05, u1 - u0)) * Math.PI) * 5.2 * s.scale * (1 - close * 0.5);
          const coreLv = age < 0.22 ? 6 : age < 0.45 ? 5 : 4;
          const midLv = age < 0.25 ? 5 : age < 0.5 ? 4 : 3;
          surf.disk(x, y, Math.max(0.7, w), midLv, 0.7, 0.7);
          if (w > 1.4) surf.disk(x, y, w * 0.45, coreLv, 0.7, 0.7);
          if (i % 7 === 0) surf.addLight(x, y, 7, 0.26 * (1 - age));
        } else if (k <= head && lt < 0.72) {
          // Dotted lingering scar
          const scarA = 0.65 * (1 - smooth(0.32, 0.72, lt));
          if (i % 2 === 0) surf.dot(x, y, 2, scarA);
        }
      }
      if (lt > 0.05 && lt < 0.22) {
        drawSparkle(surf, p2[0], p2[1], 7 * (1 - (lt - 0.05) / 0.17), 6, 4, 0.45);
      }
    }

    // @section role:claw_flecks | 撕裂火星与滴落碎屑
    const sim = stepDeterministic("card_claw_swipe_v28", makeClawSim, t);
    sim.ps.draw(surf);
    sim.bits.draw(surf);

    surf.addDarkRim(2);
    return { impact: t >= 0.06 && t <= 0.24 ? 0.95 : 0.2, energy: 1 - u, headX: 68, headY: 66 };
  }
};
