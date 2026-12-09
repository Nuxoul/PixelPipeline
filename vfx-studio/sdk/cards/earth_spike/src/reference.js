import { clamp } from "../../../core/math.js";
import { B, P, SimBits, SimParticles, TAU, createRng, drawCrystalSpike, drawDitherLine, outBack, smooth, stepDeterministic } from "../../../core/pixelfx-kit.js";

function makeEarthSim(cx, gnd) {
  const R = createRng(8407);
  const ps = new SimParticles({ rng: R, ground: () => gnd });
  const bits = new SimBits({ ground: () => gnd });
  let t = 0, erupted = false, crumbled = false;
  return {
    ps, bits,
    update(dt) {
      t += dt;
      if (!erupted && t >= 0.22) {
        erupted = true;
        for (let i = 0; i < 14; i++) {
          bits.add({ kind: B.CHUNK, x: cx + R.range(-16, 16), y: gnd - 3, vx: R.range(-110, 110), vy: -R.range(115, 250), g: 1.0, drag: 0.35, bounce: 0.36, life: R.range(0.65, 1.05), a: R.range(0, TAU), va: R.range(-15, 15), s: R.range(1.8, 3.2), lv: 4 });
        }
        for (let i = 0; i < 16; i++) {
          const s = i % 2 === 0 ? 1 : -1;
          ps.spawn(P.DUST, cx + s * R.range(4, 18), gnd - 2, s * R.range(42, 120), -R.range(10, 36), R.range(0.45, 0.88), 3, R.range(4, 7.5));
        }
      }
      if (!crumbled && t >= 0.88) {
        crumbled = true;
        for (let i = 0; i < 16; i++) {
          bits.add({ kind: B.CHUNK, x: cx + R.range(-18, 18), y: gnd - R.range(12, 62), vx: R.range(-75, 75), vy: -R.range(20, 95), g: 1.0, drag: 0.3, bounce: 0.32, life: R.range(0.35, 0.56), a: R.range(0, TAU), va: R.range(-14, 14), s: R.range(2.0, 3.6), lv: 4 });
        }
      }
      ps.update(dt);
      bits.update(dt);
    }
  };
}

export const earthSpikeCard = {
  id: "card_earth_spike",
  type: "body",
  name: "岩突地刺破土",
  durationSec: 1.32,
  draw(surf, t) {
    const dur = 1.32, u = clamp(t / dur), ERUPT = 0.22, CRUMBLE = 0.88;
    const CX = 64, GND = 102;
    if (u >= 0.97) return { impact: 0, energy: 0, headX: CX, headY: GND - 46 };

    const sim = stepDeterministic("card_earth_spike_v28", () => makeEarthSim(CX, GND), t);
    sim.ps.draw(surf, "back");

    // @section role:earth_crack | 发光预警裂纹
    const crackA = smooth(0, 0.14, t) * (1 - smooth(CRUMBLE, dur - 0.06, t));
    if (crackA > 0.02) {
      const lv = t < ERUPT + 0.12 ? 6 : 4;
      for (const [dx, dy] of [[-34, 2], [34, 2], [-20, 6], [22, 6]]) {
        drawDitherLine(surf, CX, GND, CX + dx, GND + dy, lv, crackA);
      }
      surf.addLight(CX, GND, 32 * crackA, 0.45 * crackA);
    }

    // @section role:stone_spikes | 三簇 3D 分面巨型岩刺破土与龟裂
    if (t >= ERUPT && t < CRUMBLE + 0.08) {
      const g = outBack(clamp((t - ERUPT) / 0.13), 2.1);
      const shrink = smooth(CRUMBLE, CRUMBLE + 0.08, t);
      const jit = t > CRUMBLE - 0.12 ? Math.sin(t * 95) * 1.6 : 0;
      const s = clamp(g, 0, 1.15) * (1 - shrink);
      const white = t < ERUPT + 0.04;
      drawCrystalSpike(surf, CX - 18 + jit, GND, 40 * s, 16, -11 * s, { white, dim: true });
      drawCrystalSpike(surf, CX + 18 + jit, GND, 44 * s, 16, 12 * s, { white, dim: true });
      drawCrystalSpike(surf, CX + jit, GND + 1, 70 * s, 26, 4 * s, { white, glint: t > ERUPT + 0.18 && t < ERUPT + 0.48 ? (t - ERUPT - 0.18) / 0.3 : -1 });
      if (t > CRUMBLE - 0.18 && t < CRUMBLE) {
        drawDitherLine(surf, CX - 6, GND - 32, CX + 8, GND - 48, 6, 1);
        drawDitherLine(surf, CX + 2, GND - 20, CX - 9, GND - 36, 6, 1);
      }
    }

    // @section role:rock_rubble | 飞溅与崩落岩块
    sim.bits.draw(surf);
    sim.ps.draw(surf, "front");

    surf.addDarkRim(2);
    return { impact: t >= ERUPT && t <= ERUPT + 0.16 ? 1 : 0.3, energy: 1 - u, headX: CX, headY: GND - 42 };
  }
};
