import { clamp, lerp } from "../../../core/math.js";
import { B, P, SimBits, SimParticles, createRng, outBack, smooth, stepDeterministic } from "../../../core/pixelfx-kit.js";

const TENTACLES = [
  { bx: 38, side: -1, h: 52, w: 6.2, delay: 0.08, ph: 0.3 },
  { bx: 52, side: -0.5, h: 68, w: 7.4, delay: 0.04, ph: 1.5 },
  { bx: 64, side: 0.15, h: 78, w: 8.2, delay: 0.0, ph: 2.7 },
  { bx: 78, side: 0.65, h: 64, w: 7.0, delay: 0.06, ph: 4.1 },
  { bx: 90, side: 1, h: 48, w: 5.8, delay: 0.12, ph: 5.2 }
];

function makeTendrilSim(cx, gnd) {
  const R = createRng(7307);
  const ps = new SimParticles({ rng: R, ground: () => gnd });
  const bits = new SimBits({ ground: () => gnd });
  let t = 0, splashed = false;
  return {
    ps, bits,
    update(dt) {
      t += dt;
      if (!splashed && t >= 0.14) {
        splashed = true;
        for (let i = 0; i < 16; i++) {
          bits.add({ kind: B.DRIP, x: cx + R.range(-26, 26), y: gnd - 2, vx: R.range(-65, 65), vy: -R.range(60, 155), g: 0.85, life: R.range(0.35, 0.72), lv: R.pick([4, 5, 6]) });
        }
        for (let i = 0; i < 10; i++) {
          ps.spawn(P.VAPOUR, cx + R.range(-28, 28), gnd - 3, R.range(-24, 24), -R.range(10, 28), R.range(0.45, 0.85), 2, R.range(4, 7));
        }
      }
      ps.update(dt);
      bits.update(dt);
    }
  };
}

export const shadowTendrilsCard = {
  id: "card_shadow_tendrils",
  type: "body",
  name: "深渊暗影触须",
  durationSec: 1.32,
  draw(surf, t) {
    const dur = 1.32, u = clamp(t / dur);
    const CX = 64, GND = 100;
    if (u >= 0.97) return { impact: 0, energy: 0, headX: CX, headY: 50 };

    const sim = stepDeterministic("card_shadow_tendrils_v28", () => makeTendrilSim(CX, GND), t);
    sim.ps.draw(surf, "back");

    // @section role:dark_pool | 深渊黑曜暗池开合
    const poolOpen = smooth(0, 0.14, u) * (1 - smooth(0.78, 0.96, u));
    const prx = 42 * poolOpen, pry = 12 * poolOpen;
    if (prx > 1) {
      for (let y = Math.floor(GND - pry - 1); y <= Math.ceil(GND + pry + 1); y++) {
        for (let x = Math.floor(CX - prx - 1); x <= Math.ceil(CX + prx + 1); x++) {
          const d = Math.hypot((x - CX) / prx, (y - GND) / pry);
          if (d > 1.05) continue;
          surf.putOverwrite(x, y, d > 0.86 ? 5 : d > 0.72 ? 3 : 1);
        }
      }
      surf.addLight(CX, GND, prx * 1.1, 0.35 * poolOpen);
    }

    // @section role:writhing_tentacles | 5 条扭动冲出的黑曜亮边触须
    for (const tc of TENTACLES) {
      const grow = outBack(clamp((t - 0.1 - tc.delay) / 0.22), 1.45);
      const retract = smooth(0.86 - tc.delay * 0.4, 1.18, t);
      const ext = clamp(grow, 0, 1.15) * (1 - retract);
      if (ext <= 0.03) continue;
      const steps = 38;
      const extClamped = clamp(ext, 0, 1.05);
      const swayScale = Math.pow(clamp(ext, 0, 1), 0.85);
      for (let i = 0; i <= steps; i++) {
        const f = i / steps;
        const len = tc.h * extClamped * f;
        const bend = (Math.sin(f * 3.8 + t * 5.6 + tc.ph) * (10 + f * 12) + tc.side * f * f * 22) * swayScale;
        const hook = (f > 0.82 ? Math.sin((f - 0.82) * 14) * 5 * (tc.side >= 0 ? 1 : -1) : 0) * swayScale;
        const px = tc.bx + bend + hook;
        const py = GND - len;
        const r = Math.max(0.8, tc.w * (1 - Math.pow(f, 0.85)) * (0.28 + 0.72 * clamp(ext, 0, 1)));
        // Lit edge halo first, then pitch-dark core overwrite
        surf.disk(px - 1.1, py, r + 1.1, f > 0.72 ? 6 : 5);
        for (let dy = -Math.ceil(r); dy <= Math.ceil(r); dy++) {
          for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) {
            if (dx * dx + dy * dy <= r * r) {
              surf.putOverwrite(px + dx, py + dy, dx < -r * 0.45 ? 2 : 1);
            }
          }
        }
      }
    }

    sim.bits.draw(surf);
    sim.ps.draw(surf, "front");
    surf.addDarkRim(2);
    return { impact: u >= 0.12 && u <= 0.42 ? 0.85 : 0.3, energy: 1 - u, headX: CX, headY: 48 };
  }
};
