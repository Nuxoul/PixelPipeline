import { clamp, lerp } from "../../../core/math.js";
import { B, P, SimBits, SimParticles, createRng, drawCrescentSmear, drawDitherLine, drawFlare8, drawSparkle, outExpo, smooth, stepDeterministic } from "../../../core/pixelfx-kit.js";

function makeCleaveSim(ix, gnd) {
  const R = createRng(308);
  const ps = new SimParticles({ rng: R, ground: () => gnd });
  const bits = new SimBits({ ground: () => gnd });
  let t = 0, hit = false;
  return {
    ps, bits,
    update(dt) {
      t += dt;
      if (!hit && t >= 0.28) {
        hit = true;
        for (let i = 0; i < 24; i++) {
          const a = -Math.PI * 0.5 + R.range(-1.25, 1.25), sp = R.range(90, 240);
          ps.spawn(P.SPARK, ix + R.range(-4, 4), gnd - 2, Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.22, 0.58), 6, 1.1);
        }
        for (let i = 0; i < 12; i++) {
          const side = i % 2 === 0 ? 1 : -1;
          ps.spawn(P.DUST, ix + side * R.range(2, 10), gnd - 2, side * R.range(45, 130), -R.range(4, 20), R.range(0.42, 0.85), 3, R.range(3.5, 6.5));
        }
        for (let i = 0; i < 10; i++) {
          bits.add({ kind: B.CHUNK, x: ix + R.range(-6, 6), y: gnd - 2, vx: R.range(-95, 95), vy: -R.range(95, 220), g: 0.9, drag: 0.4, bounce: 0.35, life: R.range(0.65, 1.05), a: R.range(0, 6.28), va: R.range(-14, 14), s: R.range(1.6, 2.8), lv: 4 });
        }
        for (let i = 0; i < 14; i++) {
          ps.spawn(P.EMBER, ix + R.range(-18, 18), gnd - R.range(1, 6), R.range(-20, 20), -R.range(16, 48), R.range(0.55, 0.95), 5, R.range(1.1, 1.7));
        }
      }
      ps.update(dt);
      bits.update(dt);
    }
  };
}

export const heavyCleaveCard = {
  id: "card_heavy_cleave",
  type: "body",
  name: "烈焰重劈裂地",
  durationSec: 1.15,
  draw(surf, t) {
    const dur = 1.15, u = clamp(t / dur);
    const CX = 54, CY = 66, IX = 86, GND = 98;
    if (u >= 0.97) return { impact: 0, energy: 0, headX: IX, headY: GND };

    // Pre-swing glint overhead
    if (t < 0.24) {
      const k = Math.sin(clamp(t / 0.24) * Math.PI);
      drawSparkle(surf, 36, 24, 9 * k, 6, 5, 0.55 * k);
    }

    // @section role:cleave_arc | 宽厚炽热重劈弧
    if (t >= 0.14 && t < 0.68) {
      const cu = t - 0.14;
      const head = outExpo(clamp(cu / 0.15));
      const tail = smooth(0.18, 0.52, cu);
      drawCrescentSmear(surf, {
        cx: CX, cy: CY, radius: 48, sy: 0.88, rot: -0.15,
        a0: -2.25, a1: 0.72, width: 17 * (1 - tail * 0.5),
        headU: head, tailU: tail, age: clamp(cu / 0.54), traceAlpha: 0.65 * (1 - tail), hotLeading: true, lightStrength: 0.36
      });
    }

    // @section role:ground_crack | 发光裂纹与地面冲击波
    if (t >= 0.28) {
      const gu = clamp((t - 0.28) / 0.82);
      const crackA = 1 - smooth(0.45, 1, gu);
      if (gu < 0.26) {
        drawFlare8(surf, IX, GND - 3, 30 * (1 - gu / 0.26), 1 - gu / 0.26, 0);
      }
      if (gu < 0.5) {
        const rr = lerp(6, 44, outExpo(gu / 0.5));
        surf.ring(IX, GND, rr, rr * 0.28, lerp(4.2, 1, gu / 0.5), gu < 0.15 ? 6 : 5, 4, 2);
      }
      const reach = lerp(6, 36, outExpo(clamp(gu / 0.2)));
      for (const dir of [-1, 1]) {
        drawDitherLine(surf, IX, GND, IX + dir * reach * 0.5, GND + 3, gu < 0.35 ? 6 : 4, crackA);
        drawDitherLine(surf, IX + dir * reach * 0.5, GND + 3, IX + dir * reach, GND + 1, gu < 0.35 ? 5 : 3, crackA);
      }
      surf.addLight(IX, GND - 2, 30 * crackA, 0.65 * crackA);
    }

    // @section role:cleave_debris | 物理尘浪、碎岩与升腾火星
    const sim = stepDeterministic("card_heavy_cleave_v28", () => makeCleaveSim(IX, GND), t);
    sim.ps.draw(surf, "back");
    sim.bits.draw(surf);
    sim.ps.draw(surf, "front");

    surf.addDarkRim(2);
    return { impact: t >= 0.28 && t <= 0.42 ? 1 : 0.2, energy: 1 - u, headX: IX, headY: GND };
  }
};
