import { clamp, lerp } from "../../../core/math.js";
import { P, SimParticles, TAU, burst, createRng, drawDitherLine, drawFlare8, drawSparkle, inCubic, inQuad, outExpo, stepDeterministic } from "../../../core/pixelfx-kit.js";

function makeImplosionSim(cx, cy) {
  const R = createRng(1702);
  const ps = new SimParticles({ rng: R });
  let t = 0, popped = false;
  return {
    ps,
    update(dt) {
      t += dt;
      if (t < 0.48) {
        const k = t / 0.58;
        for (let n = 0; n < 1 + Math.floor(k * 2.5); n++) {
          if (!R.chance(0.75)) continue;
          const a = R.range(0, TAU), D = R.range(26, 56) * (1 - 0.28 * k), life = R.range(0.14, 0.22);
          const v = (D * 3) / (Math.exp(3 * life) - 1);
          ps.spawn(P.STREAK, cx + Math.cos(a) * D, cy + Math.sin(a) * D, -Math.cos(a) * v, -Math.sin(a) * v, life, R.chance(0.5) ? 6 : 5, 1);
        }
        if (R.chance(0.35)) {
          const a = R.range(0, TAU), D = R.range(36, 56);
          ps.spawn(P.VAPOUR, cx + Math.cos(a) * D, cy + Math.sin(a) * D, -Math.cos(a) * 68, -Math.sin(a) * 68, R.range(0.3, 0.45), 3, R.range(2.6, 4.4));
        }
      }
      if (!popped && t >= 0.72) {
        popped = true;
        for (let i = 0; i < 28; i++) {
          const a = R.range(0, TAU), sp = R.range(85, 225);
          ps.spawn(R.chance(0.6) ? P.MOTE : P.STAR, cx, cy, Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.18, 0.42), R.pick([6, 5, 4]), R.range(0.8, 1.8));
        }
      }
      ps.update(dt);
    }
  };
}

export const chargeImplosionCard = {
  id: "card_charge_implosion",
  type: "body",
  name: "黑曜奇点坍缩聚气",
  durationSec: 1.18,
  draw(surf, t) {
    const dur = 1.18, u = clamp(t / dur);
    const CX = 64, CY = 64, SUCK = 0.58, STILL = 0.72;
    if (u >= 0.97) return { impact: 0, energy: 0, headX: CX, headY: CY };

    const sim = stepDeterministic("card_charge_implosion_v28", () => makeImplosionSim(CX, CY), t);
    sim.ps.draw(surf, "back");

    const k = clamp(t / SUCK);
    if (t < STILL) {
      // @section role:void_core | 坍缩黑曜暗球与静默震颤奇点
      const vr = 42 * (1 - inCubic(k)) + 3;
      if (k < 1) {
        surf.softDisc(CX, CY, vr, 1, 0.42 + 0.38 * k);
        surf.ring(CX, CY, vr + 1, vr + 1, 1.4, k < 0.5 ? 4 : 5, 3, 2);
      }
      // @section role:inward_streams | 4 道依次向心压缩环与 42 枚螺旋内吸碎屑
      for (let i = 0; i < 4; i++) {
        const ru = (t - i * 0.12) / 0.28;
        if (ru <= 0 || ru >= 1) continue;
        const r = (48 - i * 5) * (1 - inQuad(ru)) + 2;
        surf.ring(CX, CY, r, r, ru > 0.7 ? 2.2 : 1.2, ru > 0.6 ? 6 : 4, 3, 2);
      }
      burst(42, 177, (rng) => {
        const t0 = rng.range(0, 0.28), T = rng.range(0.22, Math.max(0.24, SUCK - 0.03 - t0));
        const gu = (t - t0) / T;
        if (gu <= 0 || gu >= 1) return;
        const a0 = rng.range(0, TAU), d0 = rng.range(28, 58), spin = rng.sign() * rng.range(0.7, 1.7);
        const d = d0 * (1 - inCubic(gu)), a = a0 + spin * inQuad(gu) * 2.1;
        const x1 = CX + Math.cos(a) * d, y1 = CY + Math.sin(a) * d;
        const x0 = CX + Math.cos(a - spin * 0.11) * (d + 4 * gu * gu + 1), y0 = CY + Math.sin(a - spin * 0.11) * (d + 4 * gu * gu + 1);
        drawDitherLine(surf, x0, y0, x1, y1, v => (v > 0.55 ? 5 : 3), 1);
      });
      const still = t > SUCK;
      const jit = still ? (Math.floor(t * 40) % 2 ? 0.6 : -0.6) : 0;
      const cr = still ? 2.0 : 1.2 + 3.2 * (1 - k) * k * 4;
      surf.disk(CX + jit, CY, cr + 3.4, 1);
      surf.disk(CX + jit, CY, cr + 1.2, 4);
      surf.disk(CX + jit, CY, cr, 6);
      surf.addLight(CX, CY, 12 + 24 * k, 0.35 + 0.5 * k);
    } else {
      // @section role:implosion_pop | 奇点清脆释放星刺与双速扩散细环
      const q = clamp((t - STILL) / 0.42), e = outExpo(q);
      if (q < 0.14) surf.disk(CX, CY, 7 * (1 - q / 0.14) + 1.5, 6);
      if (q < 0.55) {
        drawFlare8(surf, CX, CY, 36 * (1 - q / 0.55), 1 - q / 0.55, Math.PI * 0.25);
        drawSparkle(surf, CX, CY, 11 * (1 - q / 0.55), 6, 5, 0.75);
      }
      if (q < 1) {
        surf.ring(CX, CY, 4 + 48 * e, 4 + 48 * e, Math.max(0.9, 2.8 * (1 - q)), q < 0.25 ? 6 : 5, 4, 2);
        surf.ring(CX, CY, 2 + 28 * outExpo(clamp(q * 1.45)), 2 + 28 * outExpo(clamp(q * 1.45)), 1.2 * (1 - q), 5, 3, 2);
      }
    }

    sim.ps.draw(surf, "front");
    surf.addDarkRim(2);
    return { impact: t >= STILL && t <= STILL + 0.12 ? 1 : 0.35 * k, energy: 1 - u * 0.5, headX: CX, headY: CY };
  }
};
