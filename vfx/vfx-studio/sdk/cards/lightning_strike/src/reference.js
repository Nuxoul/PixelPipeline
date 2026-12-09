import { clamp, lerp } from "../../../core/math.js";
import { P, SimParticles, TAU, createRng, drawBolt, drawFlare8, drawTiltedBand, generateBolt, generateForks, outExpo, smooth, stepDeterministic } from "../../../core/pixelfx-kit.js";

function makeStrikeSim(cx, gnd) {
  const R = createRng(3205);
  const ps = new SimParticles({ rng: R, ground: () => gnd });
  const mainPath = generateBolt(R, cx + 6, 4, cx, gnd - 1, { jag: 0.16, depth: 5 });
  const branchPaths = generateForks(R, mainPath, { count: 4, len: 28, jag: 0.28, spread: 0.85 });
  const floorBranches = [];
  for (let i = 0; i < 6; i++) {
    const dir = i % 2 === 0 ? 1 : -1;
    const len = R.range(20, 44);
    floorBranches.push(generateBolt(R, cx, gnd, cx + dir * len, gnd + R.range(-5, 7), { jag: 0.22, depth: 3 }));
  }
  let t = 0, struck1 = false, struck2 = false;
  return {
    ps, mainPath, branchPaths, floorBranches,
    update(dt) {
      t += dt;
      if (!struck1 && t >= 0.26) {
        struck1 = true;
        for (let i = 0; i < 28; i++) {
          const a = -Math.PI * 0.5 + R.range(-1.3, 1.3), sp = R.range(95, 260);
          ps.spawn(P.SPARK, cx + R.range(-3, 3), gnd - 2, Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.2, 0.58), 6, 1.15);
        }
        for (let i = 0; i < 10; i++) {
          const s = R.sign();
          ps.spawn(P.DUST, cx + s * R.range(3, 10), gnd - 1, s * R.range(35, 98), -R.range(6, 22), R.range(0.35, 0.72), 3, R.range(2.8, 5));
        }
      }
      if (!struck2 && t >= 0.46) {
        struck2 = true;
        for (let i = 0; i < 16; i++) {
          const a = -Math.PI * 0.5 + R.range(-1.2, 1.2), sp = R.range(80, 200);
          ps.spawn(P.SPARK, cx, gnd - 2, Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.18, 0.45), 6, 1);
        }
      }
      if (t > 0.62 && t < 0.96 && R.chance(0.55)) {
        const pt = R.pick(mainPath);
        ps.spawn(P.MOTE, pt[0], pt[1], R.range(-14, 14), R.range(6, 22), R.range(0.25, 0.5), R.pick([5, 6]), 0.75);
      }
      ps.update(dt);
    }
  };
}

export const lightningStrikeCard = {
  id: "card_lightning_strike",
  type: "body",
  name: "天雷多段劈落",
  durationSec: 1.18,
  draw(surf, t) {
    const dur = 1.18, u = clamp(t / dur), S1 = 0.26, S2 = 0.46;
    const CX = 64, GND = 100;
    if (u >= 0.97) return { impact: 0, energy: 0, headX: CX, headY: GND };

    const sim = stepDeterministic("card_lightning_strike_v28", () => makeStrikeSim(CX, GND), t);
    sim.ps.draw(surf, "back");

    // @section role:ground_sigil | 地面锁定电印与贴地裂纹放电
    const sigA = t < S1 ? 1 : 1 - smooth(S1 + 0.06, S1 + 0.4, t);
    if (sigA > 0.02) {
      const k = clamp(t / S1), spin = t * 1.4;
      const hot = t >= S1 && t < S1 + 0.07;
      for (let i = 0; i < 20; i++) {
        const a = (i / 20) * TAU + spin;
        const x = CX + Math.cos(a) * 28, y = GND + Math.sin(a) * 8.5;
        surf.dot(x, y, hot ? 6 : k > 0.65 ? 5 : 4, sigA);
        surf.dot(CX + Math.cos(a + 0.09) * 28, GND + Math.sin(a + 0.09) * 8.5, hot ? 6 : 3, sigA);
      }
      for (let j = 0; j < 4; j++) {
        const a = -spin * 0.6 + (j * TAU) / 4 + Math.PI * 0.25;
        surf.line(CX + Math.cos(a) * 22, GND + Math.sin(a) * 6.5, CX + Math.cos(a) * 34, GND + Math.sin(a) * 10, hot ? 6 : 5);
      }
    }

    // Stepped leader pre-stroke flicker
    if (t >= 0.16 && t < S1) {
      const prog = clamp((t - 0.16) / (S1 - 0.16));
      const cut = Math.max(2, Math.floor(sim.mainPath.length * prog));
      drawBolt(surf, sim.mainPath.slice(0, cut), 1.3, 6, 4, 0.75, 0.22);
    }

    // @section role:main_bolt | 双击频闪主雷柱与分支枝干
    const flick = [1.0, 0.94, 0.76, 1.0, 0.88, 0.72, 0.92, 0.58, 0.36];
    const strokeK = (startT, scale) => {
      if (t < startT) return 0;
      const idx = Math.floor((t - startT) * 24);
      return (flick[idx] ?? 0) * scale;
    };
    const kNow = Math.max(strokeK(S1, 1.0), strokeK(S2, 0.9));
    if (kNow > 0.05) {
      // Ionized plasma halo along bolt column at peak discharge
      for (let i = 0; i < sim.mainPath.length; i += 3) {
        const [px, py] = sim.mainPath[i];
        surf.softDisc(px, py, 9 * kNow, 4, 0.2 * kNow);
      }
      drawBolt(surf, sim.mainPath, 6.2 * kNow + 1.8, 6, 4, clamp(kNow * 1.2), 0.58 * kNow);
      for (const b of sim.branchPaths) {
        drawBolt(surf, b, 2.6 * kNow + 0.8, 6, 4, clamp(kNow * 1.05), 0.3 * kNow);
      }
    } else if (t > S2 + 0.2 && t < 0.95) {
      // Crumbling ionized channel afterglow
      const fade = 1 - smooth(S2 + 0.2, 0.95, t);
      for (let i = 1; i < sim.mainPath.length; i += 2) {
        const [x, y] = sim.mainPath[i];
        surf.dot(x, y, 3, fade * 0.7);
      }
    }

    // @section role:strike_sparks | 落点裂纹电弧、气环与弹跳火星
    if (t >= S1) {
      const iu = clamp((t - S1) / (dur - S1));
      const crackA = 1 - smooth(0.35, 0.95, iu);
      if (crackA > 0.02) {
        for (const fb of sim.floorBranches) {
          drawBolt(surf, fb, iu < 0.22 ? 2.1 : 1.1, iu < 0.25 ? 6 : 4, 3, crackA, 0.22 * crackA);
        }
      }
      if (iu < 0.35) {
        drawFlare8(surf, CX, GND - 3, 36 * (1 - iu / 0.35), 1 - iu / 0.35, 0);
        drawTiltedBand(surf, CX, GND, lerp(8, 48, outExpo(iu / 0.35)), 0.3, lerp(4.5, 1, iu / 0.35), 1 - iu / 0.35, null, iu < 0.14);
      }
    }
    sim.ps.draw(surf, "front");

    surf.addDarkRim(2);
    return { impact: kNow > 0.6 ? 1 : 0.25, energy: 1 - u, headX: CX, headY: GND };
  }
};
