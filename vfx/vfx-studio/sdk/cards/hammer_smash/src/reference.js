import { clamp, lerp } from "../../../core/math.js";
import { B, P, SimBits, SimParticles, createRng, drawCrescentSmear, drawDitherLine, drawFlare8, drawTiltedBand, outExpo, smooth, stepDeterministic } from "../../../core/pixelfx-kit.js";

function makeHammerSim(ix, gnd) {
  const R = createRng(1012);
  const ps = new SimParticles({ rng: R, ground: () => gnd });
  const bits = new SimBits({ ground: () => gnd });
  let t = 0, hit = false;
  return {
    ps, bits,
    update(dt) {
      t += dt;
      if (!hit && t >= 0.22) {
        hit = true;
        for (let i = 0; i < 18; i++) {
          const a = -Math.PI * 0.5 + R.range(-1.3, 1.3), sp = R.range(90, 230);
          ps.spawn(P.SPARK, ix + R.range(-6, 6), gnd - 2, Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.18, 0.5), 6, 1.1);
        }
        for (let i = 0; i < 14; i++) {
          bits.add({ kind: B.CHUNK, x: ix + R.range(-10, 10), y: gnd - 2, vx: R.range(-120, 120), vy: -R.range(110, 260), g: 1.0, drag: 0.35, bounce: 0.36, life: R.range(0.7, 1.15), a: R.range(0, 6.28), va: R.range(-16, 16), s: R.range(1.8, 3.2), lv: 4 });
        }
        for (let i = 0; i < 16; i++) {
          const s = R.sign();
          ps.spawn(P.DUST, ix + s * R.range(4, 14), gnd - 2, s * R.range(40, 130), -R.range(6, 28), R.range(0.45, 0.9), 3, R.range(3.8, 7));
        }
      }
      ps.update(dt);
      bits.update(dt);
    }
  };
}

export const hammerSmashCard = {
  id: "card_hammer_smash",
  type: "body",
  name: "泰坦重锤砸地",
  durationSec: 1.15,
  draw(surf, t) {
    const dur = 1.15, u = clamp(t / dur);
    const IX = 66, GND = 98;
    if (u >= 0.97) return { impact: 0, energy: 0, headX: IX, headY: GND };

    const sim = stepDeterministic("card_hammer_smash_v28", () => makeHammerSim(IX, GND), t);
    sim.ps.draw(surf, "back");

    // @section role:hammer_wedge | 泰坦重锤过顶抡砸弧形动态抹影
    if (t < 0.36) {
      const headU = outExpo(clamp(t / 0.22));
      const tailU = smooth(0.14, 0.36, t);
      const fade = 1 - smooth(0.22, 0.36, t);
      const [hx, hy] = drawCrescentSmear(surf, {
        cx: IX - 28, cy: GND - 32, radius: 46, sy: 0.86, rot: 0,
        a0: -2.12, a1: 0.86, width: 18 * (1 - tailU * 0.45),
        headU, tailU, age: clamp(t / 0.36), traceAlpha: 0.6 * fade, hotLeading: true
      });
      if (fade > 0.05) {
        surf.disk(hx, hy, 5.5 * fade, 6);
        surf.addLight(hx, hy, 26 * fade, 0.65 * fade);
      }
    }

    // @section role:force_dome | 半球力场冲击穹顶与地裂
    if (t >= 0.22) {
      const hu = clamp((t - 0.22) / 0.62);
      const domeR = lerp(8, 42, outExpo(clamp(hu / 0.45)));
      const domeA = 1 - smooth(0.2, 0.85, hu);
      if (domeA > 0.02) {
        // Semicircle force dome above floor
        for (let a = Math.PI; a <= Math.PI * 2; a += 0.04) {
          const ca = Math.cos(a), sa = Math.sin(a);
          for (let w = 0; w < 5 * domeA; w += 0.7) {
            const r = domeR - w;
            surf.dot(IX + ca * r, GND + sa * r * 0.78, w < 1.5 ? 6 : w < 3 ? 5 : 3, domeA);
          }
        }
        drawTiltedBand(surf, IX, GND, domeR * 1.18, 0.26, 5 * domeA, domeA, null, hu < 0.14);
      }
      if (hu < 0.24) {
        drawFlare8(surf, IX, GND - 4, 38 * (1 - hu / 0.24), 1 - hu / 0.24, 0);
      }
      // Floor dent & radiating cracks
      const crA = 1 - smooth(0.55, 1, hu);
      if (crA > 0.02) {
        for (const [dx1, dy1, dx2, dy2] of [[-18, 3, -36, 1], [18, 3, 38, 1], [-8, 6, -20, 9], [10, 6, 22, 8]]) {
          drawDitherLine(surf, IX, GND, IX + dx1, GND + dy1, hu < 0.3 ? 6 : 3, crA);
          drawDitherLine(surf, IX + dx1, GND + dy1, IX + dx2, GND + dy2, hu < 0.3 ? 4 : 2, crA);
        }
      }
    }

    // @section role:smash_rubble | 翻滚岩块与火花
    sim.bits.draw(surf);
    sim.ps.draw(surf, "front");

    surf.addDarkRim(2);
    return { impact: t >= 0.21 && t <= 0.34 ? 1 : 0.25, energy: 1 - u, headX: IX, headY: GND };
  }
};
