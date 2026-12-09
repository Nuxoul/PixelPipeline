import { clamp, lerp } from "../../../core/math.js";
import { P, SimParticles, TAU, createRng, drawBolt, drawFlare8, drawTiltedBand, generateBolt, outExpo, smooth, stepDeterministic } from "../../../core/pixelfx-kit.js";

function makePlasmaSim(cx, cy) {
  const R = createRng(2305);
  const ps = new SimParticles({ rng: R });
  let t = 0, pop = false;
  return {
    ps,
    update(dt) {
      t += dt;
      if (!pop && t >= 0.03) {
        pop = true;
        for (let i = 0; i < 24; i++) {
          const a = R.range(0, TAU), sp = R.range(80, 230);
          ps.spawn(i % 2 === 0 ? P.MOTE : P.STAR, cx, cy, Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.22, 0.56), R.pick([6, 5]), R.range(0.8, 1.7));
        }
      }
      ps.update(dt);
    }
  };
}

export const plasmaExplosionCard = {
  id: "card_plasma_explosion",
  type: "body",
  name: "等离子电弧能量爆",
  durationSec: 0.96,
  draw(surf, t) {
    const dur = 0.96, u = clamp(t / dur);
    const CX = 64, CY = 64;
    if (u >= 0.97) return { impact: 0, energy: 0, headX: CX, headY: CY };

    // @section role:plasma_shell | 由实心膨胀并向内减薄的等离子空壳
    const r = lerp(6, 44, outExpo(clamp(u / 0.62)));
    const shellFade = 1 - smooth(0.42, 0.88, u);
    if (shellFade > 0.02) {
      const innerR = u < 0.16 ? 0 : lerp(0, r * 0.9, smooth(0.16, 0.72, u));
      for (let y = Math.max(2, Math.floor(CY - r - 1)); y <= Math.min(125, Math.ceil(CY + r + 1)); y++) {
        for (let x = Math.max(2, Math.floor(CX - r - 1)); x <= Math.min(125, Math.ceil(CX + r + 1)); x++) {
          const d = Math.hypot(x - CX, y - CY);
          if (d > r || d < innerR) continue;
          const bandU = (d - innerR) / Math.max(1, r - innerR);
          const lv = u < 0.1 ? 6 : bandU > 0.78 ? 6 : bandU > 0.42 ? 5 : 3;
          surf.dot(x, y, lv, shellFade * (bandU > 0.6 ? 1 : 0.78));
        }
      }
      surf.addLight(CX, CY, r * 1.35, 0.65 * shellFade);
    }

    // @section role:plasma_arcs | 交错倾角冲击环与高频游走电弧
    if (u < 0.25) {
      drawFlare8(surf, CX, CY, 38 * (1 - u / 0.25), 1 - u / 0.25, 0);
    }
    if (u < 0.82) {
      const ru = u / 0.82;
      drawTiltedBand(surf, CX, CY, lerp(8, 54, outExpo(ru)), 0.34, lerp(4.5, 1, ru), 1 - ru, null, ru < 0.18);
      drawTiltedBand(surf, CX, CY, lerp(6, 46, outExpo(clamp(ru * 1.15))), 0.68, lerp(3.2, 0.9, ru), 0.78 * (1 - ru), null, false);
    }
    if (u >= 0.08 && u < 0.78) {
      const slot = Math.floor(t * 24);
      const R = createRng(2399 + slot * 31);
      const arcFade = 1 - smooth(0.45, 0.78, u);
      for (let i = 0; i < 5; i++) {
        const a0 = R.range(0, TAU), a1 = a0 + R.range(0.55, 1.35);
        const rArc = r * R.range(0.85, 1.12);
        const pts = generateBolt(R, CX + Math.cos(a0) * rArc, CY + Math.sin(a0) * rArc, CX + Math.cos(a1) * rArc, CY + Math.sin(a1) * rArc, { jag: 0.28, depth: 3 });
        drawBolt(surf, pts, 1.6, 6, 4, arcFade, 0.25);
      }
    }

    const sim = stepDeterministic("card_plasma_explosion_v28", () => makePlasmaSim(CX, CY), t);
    sim.ps.draw(surf);

    surf.addDarkRim(2);
    return { impact: u < 0.16 ? 1 : 0.3, energy: 1 - u, headX: CX, headY: CY };
  }
};
