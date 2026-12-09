import { clamp, fbm2, lerp } from "../../../core/math.js";
import { B, P, PF, SimBits, SimParticles, TAU, createRng, drawTiltedBand, inCubic, outExpo, smooth, stepDeterministic } from "../../../core/pixelfx-kit.js";

function makeDarkBoomSim(cx, cy, gnd) {
  const R = createRng(7403);
  const ps = new SimParticles({ rng: R, ground: () => gnd });
  const bits = new SimBits({ ground: () => gnd });
  let t = 0, pop = false;
  return {
    ps, bits,
    update(dt) {
      t += dt;
      if (t < 0.22 && R.chance(0.75)) {
        const a = R.range(0, TAU), D = R.range(30, 52), life = 0.16;
        const v = (D * 3) / (Math.exp(3 * life) - 1);
        ps.spawn(P.STREAK, cx + Math.cos(a) * D, cy + Math.sin(a) * D, -Math.cos(a) * v, -Math.sin(a) * v, life, 5, 1);
      }
      if (!pop && t >= 0.24) {
        pop = true;
        for (let i = 0; i < 16; i++) {
          const a = R.range(0, TAU), sp = R.range(85, 220);
          bits.add({ kind: B.CHUNK, x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 25, g: 0.65, drag: 0.6, bounce: 0.3, life: R.range(0.45, 0.85), a: R.range(0, TAU), va: R.range(-18, 18), s: R.range(2.0, 3.6), lv: 5 });
        }
        for (let i = 0; i < 14; i++) {
          const a = R.range(0, TAU), sp = R.range(35, 115);
          ps.spawn(P.SMOKE, cx + R.range(-8, 8), cy + R.range(-8, 8), Math.cos(a) * sp, Math.sin(a) * sp - 12, R.range(0.55, 0.92), 2, R.range(4.5, 8), 0, PF.BIG);
        }
        for (let i = 0; i < 20; i++) {
          const a = R.range(0, TAU), sp = R.range(90, 230);
          ps.spawn(P.SPARK, cx, cy, Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.18, 0.48), 6, 1.1);
        }
      }
      ps.update(dt);
      bits.update(dt);
    }
  };
}

export const darkExplosionCard = {
  id: "card_dark_explosion",
  type: "body",
  name: "暗星反转虚空爆",
  durationSec: 1.18,
  draw(surf, t) {
    const dur = 1.18, u = clamp(t / dur), POP = 0.24;
    const CX = 64, CY = 64, GND = 104;
    if (u >= 0.97) return { impact: 0, energy: 0, headX: CX, headY: CY };

    const sim = stepDeterministic("card_dark_explosion_v28", () => makeDarkBoomSim(CX, CY, GND), t);
    sim.ps.draw(surf, "back");

    // @section role:inversion_star | 聚核 -> 黑星反色白闪 -> 灼边黑曜巨球坍缩
    if (t < POP) {
      const k = t / POP;
      const r = lerp(24, 5, inCubic(k));
      surf.ring(CX, CY, r, r, 1.8, 5, 4, 2);
      surf.disk(CX, CY, 5 + 3 * k, 1);
      surf.ring(CX, CY, 6 + 3 * k, 6 + 3 * k, 1.2, 6, 5, 3);
    } else {
      const bu = clamp((t - POP) / (dur - POP));
      if (bu < 0.16) {
        // Inversion white flash sliced by pitch-black 4-point star!
        const fu = bu / 0.16;
        const fr = lerp(18, 42, outExpo(fu));
        surf.disk(CX, CY, fr, 6);
        const arm = 48 * (1 - fu * 0.2);
        for (let i = 0; i < 4; i++) {
          const a = (i * Math.PI) / 2 + 0.22, ca = Math.cos(a), sa = Math.sin(a), nx = -sa, ny = ca;
          for (let d = 0; d <= arm; d += 0.6) {
            const hw = (1 - d / arm) * 6.5;
            for (let k = -hw; k <= hw; k += 0.7) surf.putOverwrite(CX + ca * d + nx * k, CY + sa * d + ny * k, 1);
          }
        }
        surf.addLight(CX, CY, 52, 0.95);
      } else {
        const su = clamp((bu - 0.16) / 0.72);
        const r = su < 0.45 ? lerp(18, 34, outExpo(su / 0.45)) : lerp(34, 2, inCubic((su - 0.45) / 0.55));
        if (r > 2) {
          for (let y = Math.floor(CY - r - 3); y <= Math.ceil(CY + r + 3); y++) {
            for (let x = Math.floor(CX - r - 3); x <= Math.ceil(CX + r + 3); x++) {
              const d = Math.hypot(x - CX, y - CY);
              const wob = (fbm2(x * 0.14 + t * 4, y * 0.14, 97) - 0.5) * 4.2;
              const ed = d + wob;
              if (ed > r + 2.5) continue;
              if (ed > r - 1.2) surf.putOverwrite(x, y, ed < r + 0.5 ? 6 : 4);
              else surf.putOverwrite(x, y, ed > r - 4 ? 2 : 1);
            }
          }
          surf.addLight(CX, CY, r * 1.45, 0.55 * (1 - su));
        }
      }
      if (bu < 0.65) {
        drawTiltedBand(surf, CX, CY + 12, lerp(12, 54, outExpo(bu / 0.65)), 0.36, lerp(4.8, 1, bu / 0.65), 1 - bu / 0.65, null, bu < 0.18);
      }
    }

    // @section role:dark_shards_smoke | 碎块与浓烟前景
    sim.bits.draw(surf);
    sim.ps.draw(surf, "front");

    surf.addDarkRim(2);
    return { impact: t >= POP && t <= POP + 0.15 ? 1 : 0.3, energy: 1 - u, headX: CX, headY: CY };
  }
};
