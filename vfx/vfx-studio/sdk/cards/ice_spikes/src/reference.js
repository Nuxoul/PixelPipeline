import { clamp, lerp } from "../../../core/math.js";
import { B, P, SimBits, SimParticles, TAU, createRng, drawCrystalSpike, outBack, outExpo, smooth, stepDeterministic } from "../../../core/pixelfx-kit.js";

const CLUSTERS = [
  { x: 24, t0: 0.08, h: 24, w: 9, lean: 5 },
  { x: 44, t0: 0.16, h: 34, w: 11, lean: 7 },
  { x: 64, t0: 0.24, h: 46, w: 13, lean: 8 },
  { x: 84, t0: 0.32, h: 56, w: 14, lean: 10 },
  { x: 102, t0: 0.4, h: 66, w: 15, lean: 12 }
];
const SHATTER_T = 0.84;

function makeIceSpikesSim(gnd) {
  const R = createRng(4305);
  const ps = new SimParticles({ rng: R, ground: () => gnd });
  const bits = new SimBits({ ground: () => gnd });
  let t = 0, burstMask = 0, shattered = false;
  return {
    ps, bits,
    update(dt) {
      t += dt;
      CLUSTERS.forEach((c, idx) => {
        if (!(burstMask & (1 << idx)) && t >= c.t0) {
          burstMask |= (1 << idx);
          ps.spawn(P.VAPOUR, c.x, gnd - 2, R.range(-15, 25), -R.range(8, 22), R.range(0.35, 0.6), 5, R.range(3.5, 5.5));
          for (let i = 0; i < 4; i++) {
            bits.add({ kind: B.SHARD, x: c.x + R.range(-4, 4), y: gnd - 4, vx: R.range(-40, 80), vy: -R.range(60, 150), g: 0.8, drag: 0.4, bounce: 0.3, life: R.range(0.4, 0.7), a: R.range(0, TAU), va: R.range(-15, 15), s: R.range(2, 3.4), lv: 6 });
          }
        }
      });
      if (!shattered && t >= SHATTER_T) {
        shattered = true;
        for (const c of CLUSTERS) {
          for (let i = 0; i < 6; i++) {
            bits.add({ kind: B.CHUNK, x: c.x + R.range(-5, 5), y: gnd - R.range(6, c.h * 0.85), vx: R.range(-75, 110), vy: -R.range(55, 155), g: 0.9, drag: 0.35, bounce: 0.32, life: R.range(0.38, 0.6), a: R.range(0, TAU), va: R.range(-16, 16), s: R.range(1.6, 2.8), lv: 5 });
          }
          ps.spawn(P.VAPOUR, c.x, gnd - c.h * 0.35, R.range(-18, 28), -R.range(6, 20), R.range(0.35, 0.55), 5, R.range(4.5, 7));
        }
      }
      ps.update(dt);
      bits.update(dt);
    }
  };
}

export const iceSpikesCard = {
  id: "card_ice_spikes",
  type: "body",
  name: "寒霜地裂冰刺浪",
  durationSec: 1.32,
  draw(surf, t) {
    const dur = 1.32, u = clamp(t / dur);
    const GND = 102;
    if (u >= 0.97) return { impact: 0, energy: 0, headX: 102, headY: GND - 32 };

    const sim = stepDeterministic("card_ice_spikes_v28", () => makeIceSpikesSim(GND), t);
    sim.ps.draw(surf, "back");

    // @section role:frost_seam | 地面霜线推进
    const seamX = lerp(12, 114, outExpo(clamp(t / 0.45)));
    const seamA = 1 - smooth(SHATTER_T, dur - 0.06, t);
    if (seamA > 0.02) {
      for (let x = 12; x <= Math.round(seamX); x++) {
        surf.dot(x, GND, x > seamX - 8 ? 6 : 5, seamA);
        surf.dot(x, GND + 1, 3, seamA * 0.85);
      }
    }

    // @section role:spike_wave | 5 簇递升 3D 分面冰刃
    if (t < SHATTER_T) {
      const preFlash = t >= SHATTER_T - 0.07;
      for (const c of CLUSTERS) {
        if (t < c.t0) continue;
        const g = outBack(clamp((t - c.t0) / 0.1), 2.4);
        const sw = (((t - c.t0) * 1.4) % 1.2) / 0.38;
        drawCrystalSpike(surf, c.x - c.w * 0.45, GND, c.h * 0.55 * g, c.w * 0.62, -c.lean * 0.45 * g, { white: preFlash, dim: true });
        drawCrystalSpike(surf, c.x, GND, c.h * g, c.w, c.lean * g, { white: preFlash || t < c.t0 + 0.035, glint: sw <= 1 ? sw : -1 });
      }
    }

    // @section role:spike_shatter | 碎冰块与冷雾
    sim.bits.draw(surf);
    sim.ps.draw(surf, "front");

    surf.addDarkRim(2);
    return { impact: t >= SHATTER_T - 0.05 && t <= SHATTER_T + 0.1 ? 1 : 0.45, energy: 1 - u, headX: seamX, headY: GND - 28 };
  }
};
