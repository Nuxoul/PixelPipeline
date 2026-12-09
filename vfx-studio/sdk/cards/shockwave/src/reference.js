import { clamp, fbm2, lerp } from "../../../core/math.js";
import { B, P, SimBits, SimParticles, TAU, createRng, drawFlare8, drawTiltedBand, outExpo, smooth, stepDeterministic } from "../../../core/pixelfx-kit.js";

function makeShockSim(cx, gnd) {
  const R = createRng(2011);
  const ps = new SimParticles({ rng: R, ground: () => gnd });
  const bits = new SimBits({ ground: () => gnd });
  let t = 0, hit = false;
  return {
    ps, bits,
    update(dt) {
      t += dt;
      if (!hit && t >= 0.03) {
        hit = true;
        for (let i = 0; i < 18; i++) {
          const s = i % 2 === 0 ? 1 : -1;
          ps.spawn(P.DUST, cx + s * R.range(4, 16), gnd - R.range(1, 4), s * R.range(48, 138), -R.range(8, 34), R.range(0.38, 0.78), 3, R.range(3.5, 6.8));
        }
        for (let i = 0; i < 12; i++) {
          bits.add({ kind: B.CHUNK, x: cx + R.range(-12, 12), y: gnd - 2, vx: R.range(-115, 115), vy: -R.range(85, 200), g: 0.95, drag: 0.35, bounce: 0.35, life: R.range(0.55, 0.92), a: R.range(0, TAU), va: R.range(-14, 14), s: R.range(1.6, 2.8), lv: 4 });
        }
        for (let i = 0; i < 14; i++) {
          const a = -Math.PI * 0.5 + R.range(-1.35, 1.35), sp = R.range(75, 195);
          ps.spawn(P.SPARK, cx + R.range(-6, 6), gnd - 2, Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.18, 0.45), 6, 1);
        }
      }
      ps.update(dt);
      bits.update(dt);
    }
  };
}

export const shockwaveCardSample = {
  id: "card_shockwave_sample",
  type: "body",
  name: "震地双浪冲击波",
  durationSec: 0.96,
  draw(surf, t) {
    const dur = 0.96, u = clamp(t / dur);
    const CX = 64, GND = 92;
    if (u >= 0.97) return { impact: 0, energy: 0, headX: CX, headY: GND };

    const sim = stepDeterministic("card_shockwave_v28", () => makeShockSim(CX, GND), t);
    sim.ps.draw(surf, "back");

    // @section role:ground_waves | 双层错拍透视冲击波纹与 FBM 残弧断裂
    if (u < 0.24) {
      drawFlare8(surf, CX, GND - 3, 30 * (1 - u / 0.24), 1 - u / 0.24, 0);
    }
    for (const [delay, maxR, sy, w0] of [[0, 56, 0.3, 6.2], [0.1, 46, 0.3, 4.2]]) {
      const wu = clamp((u - delay) / (0.88 - delay));
      if (wu <= 0 || wu >= 1) continue;
      const rx = lerp(7, maxR, outExpo(wu));
      const fade = 1 - smooth(0.45, 1, wu);
      drawTiltedBand(
        surf, CX, GND, rx, sy, lerp(w0, 1, wu), fade,
        ang => wu < 0.48 || fbm2(Math.cos(ang) * 2.2 + delay * 9, Math.sin(ang) * 2.2 + wu * 3, 73) > (wu - 0.42) * 1.15,
        wu < 0.2
      );
    }

    // @section role:dust_rubble | 弹跳碎石与火花前景
    sim.bits.draw(surf);
    sim.ps.draw(surf, "front");

    surf.addLight(CX, GND, 38 * (1 - u), 0.55 * (1 - u));
    surf.addDarkRim(2);
    return { impact: u < 0.2 ? 0.95 : 0.25, energy: 1 - u, headX: CX, headY: GND };
  }
};
