import { clamp } from "../../../core/math.js";
import { B, P, SimBits, SimParticles, TAU, createRng, drawCrystalSpike, drawDitherLine, drawFlare8, stepDeterministic } from "../../../core/pixelfx-kit.js";

function makeShatterSim(cx, cy, gnd) {
  const R = createRng(4507);
  const ps = new SimParticles({ rng: R, ground: () => gnd });
  const bits = new SimBits({ ground: () => gnd });
  let t = 0, pop = false;
  return {
    ps, bits,
    update(dt) {
      t += dt;
      if (!pop && t >= 0.28) {
        pop = true;
        for (let i = 0; i < 16; i++) {
          const a = R.range(-Math.PI, 0.35), sp = R.range(70, 210);
          bits.add({ kind: B.CHUNK, x: cx + R.range(-10, 10), y: cy + R.range(-14, 14), vx: Math.cos(a) * sp + 35, vy: Math.sin(a) * sp - 30, g: 0.9, drag: 0.35, bounce: 0.38, life: R.range(0.55, 0.92), a: R.range(0, TAU), va: R.range(-18, 18), s: R.range(2.2, 4.2), lv: 5 });
        }
        for (let i = 0; i < 18; i++) {
          const a = R.range(0, TAU), sp = R.range(90, 230);
          bits.add({ kind: B.SHARD, x: cx, y: cy, vx: Math.cos(a) * sp + 25, vy: Math.sin(a) * sp, g: 0.75, drag: 0.45, bounce: 0.3, life: R.range(0.4, 0.75), a: R.range(0, TAU), va: R.range(-20, 20), s: R.range(2, 3.8), lv: 6 });
        }
        for (let i = 0; i < 12; i++) {
          ps.spawn(P.VAPOUR, cx + R.range(-10, 10), cy + R.range(-10, 12), R.range(-30, 90), -R.range(4, 24), R.range(0.4, 0.78), 5, R.range(4, 7.5));
        }
      }
      ps.update(dt);
      bits.update(dt);
    }
  };
}

export const iceShatterCard = {
  id: "card_ice_shatter",
  type: "body",
  name: "玄冰碎裂崩解",
  durationSec: 1.15,
  draw(surf, t) {
    const dur = 1.15, u = clamp(t / dur), POP = 0.28;
    const CX = 58, CY = 76, GND = 102;
    if (u >= 0.97) return { impact: 0, energy: 0, headX: CX, headY: CY };

    const sim = stepDeterministic("card_ice_shatter_v28", () => makeShatterSim(CX, CY, GND), t);
    sim.ps.draw(surf, "back");

    // @section role:ice_block | 受击震颤开裂冰簇
    if (t < POP + 0.04) {
      const jit = Math.sin(t * 95) * (t < POP ? 2.4 : 0);
      const white = t >= POP - 0.04;
      drawCrystalSpike(surf, CX - 14 + jit, GND, 34, 15, -6, { white, dim: true });
      drawCrystalSpike(surf, CX + 14 + jit, GND, 38, 16, 8, { white, dim: true });
      drawCrystalSpike(surf, CX + jit, GND + 1, 52, 24, 3, { white, glint: clamp(t / POP) });
      if (t > 0.08 && !white) {
        const ck = clamp((t - 0.08) / (POP - 0.1));
        drawDitherLine(surf, CX - 6, CY, CX + 8 * ck, CY - 14 * ck, 6, 1);
        drawDitherLine(surf, CX - 2, CY - 4, CX - 10 * ck, CY + 10 * ck, 6, 1);
        drawDitherLine(surf, CX + 1, CY - 6, CX + 11 * ck, CY + 8 * ck, 6, 1);
      }
    } else if (t < POP + 0.2) {
      const fu = (t - POP) / 0.2;
      drawFlare8(surf, CX, CY, 34 * (1 - fu), 1 - fu, 0.2);
    }

    // @section role:shatter_chunks | 翻滚碎冰块与冷尘
    sim.bits.draw(surf);
    sim.ps.draw(surf, "front");

    surf.addDarkRim(2);
    return { impact: t >= POP && t <= POP + 0.12 ? 1 : 0.25, energy: 1 - u, headX: CX, headY: CY };
  }
};
