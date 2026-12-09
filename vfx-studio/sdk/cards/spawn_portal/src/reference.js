import { clamp, lerp } from "../../../core/math.js";
import { P, SimParticles, TAU, createRng, drawSparkle, outBack, smooth, stepDeterministic } from "../../../core/pixelfx-kit.js";

function makePortalSim(cx, gnd) {
  const R = createRng(8105);
  const ps = new SimParticles({ rng: R });
  let t = 0, acc = 0;
  return {
    ps,
    update(dt) {
      t += dt;
      if (t >= 0.14 && t < 0.94) {
        acc += dt * 48;
        while (acc >= 1) {
          acc--;
          const x = cx + R.range(-24, 24), y = gnd + R.range(-4, 4);
          if (R.chance(0.45)) ps.spawn(P.VAPOUR, x, y, R.range(-18, 18), -R.range(24, 60), R.range(0.38, 0.72), 4, R.range(3.5, 6.2));
          else if (R.chance(0.6)) ps.spawn(P.MOTE, x, y, R.range(-22, 22), -R.range(52, 125), R.range(0.32, 0.62), R.pick([6, 5]), R.range(0.8, 1.3));
          else ps.spawn(P.STAR, x, y - 4, R.range(-16, 16), -R.range(35, 85), R.range(0.3, 0.58), 6, R.range(1.0, 1.8));
        }
      }
      ps.update(dt);
    }
  };
}

export const spawnPortalCard = {
  id: "card_spawn_portal",
  type: "body",
  name: "次元传送地裂阵",
  durationSec: 1.28,
  draw(surf, t) {
    const dur = 1.28, u = clamp(t / dur);
    const CX = 64, GND = 90;
    if (u >= 0.97) return { impact: 0, energy: 0, headX: CX, headY: GND };

    const sim = stepDeterministic("card_spawn_portal_v28", () => makePortalSim(CX, GND), t);
    sim.ps.draw(surf, "back");

    // @section role:portal_rift | 撕裂展开并旋转的透视传送漩涡
    const open = outBack(clamp(u / 0.2), 1.4) * (1 - smooth(0.76, 0.92, u));
    const rx = 40 * clamp(open, 0, 1.15), ry = rx * 0.34;
    if (rx > 1.5) {
      for (let y = Math.floor(GND - ry - 2); y <= Math.ceil(GND + ry + 2); y++) {
        for (let x = Math.floor(CX - rx - 2); x <= Math.ceil(CX + rx + 2); x++) {
          const nx = (x - CX) / rx, ny = (y - GND) / ry, d = Math.hypot(nx, ny);
          if (d > 1.08) continue;
          const a = Math.atan2(ny, nx);
          const swirl = 0.5 + 0.5 * Math.cos(3 * (a + 2.4 * d) - t * 9);
          if (d > 0.88) surf.putOverwrite(x, y, swirl > 0.35 ? 6 : 5);
          else if (d < 0.36) surf.putOverwrite(x, y, 1);
          else surf.putOverwrite(x, y, swirl > 0.68 ? 4 : swirl > 0.35 ? 2 : 1);
        }
      }
      // Rising energy rings lifting off the portal
      for (let i = 0; i < 3; i++) {
        const k = ((u * 2.2 + i / 3) % 1);
        const ly = GND - k * 56, lr = rx * lerp(0.88, 0.52, k);
        const la = Math.sin(k * Math.PI) * (1 - smooth(0.72, 0.92, u));
        for (let j = 0; j < 44; j++) {
          const a = (j / 44) * TAU;
          surf.dot(CX + Math.cos(a) * lr, ly + Math.sin(a) * lr * 0.3, k < 0.4 ? 6 : 4, la * 0.85);
        }
      }
      surf.addLight(CX, GND - 6, rx * 1.3, 0.65 * clamp(open));
    } else if (u >= 0.86) {
      const pu = (u - 0.86) / 0.11;
      drawSparkle(surf, CX, GND, 14 * (1 - pu), 6, 5, 0.8 * (1 - pu));
    }

    // @section role:portal_fountain | 喷涌光缕与星芒前景
    sim.ps.draw(surf, "front");
    surf.addDarkRim(2);
    return { impact: u >= 0.15 && u <= 0.4 ? 0.78 : 0.3, energy: 1 - u, headX: CX, headY: GND };
  }
};
