import { clamp, lerp } from "../../../core/math.js";
import { P, SimParticles, TAU, createRng, drawBolt, drawFlare8, drawSparkle, generateBolt, inQuad, outExpo, smooth, stepDeterministic } from "../../../core/pixelfx-kit.js";

function makeVoltChargeSim(cx, cy) {
  const R = createRng(3101);
  const ps = new SimParticles({ rng: R, ground: () => 106 });
  let t = 0, pop = false;
  return {
    ps,
    update(dt) {
      t += dt;
      if (t < 0.62 && R.chance(0.75)) {
        const a = R.range(0, TAU), D = R.range(30, 56), life = R.range(0.14, 0.22);
        const v = (D * 3) / (Math.exp(3 * life) - 1);
        ps.spawn(P.STREAK, cx + Math.cos(a) * D, cy + Math.sin(a) * D, -Math.cos(a) * v, -Math.sin(a) * v, life, 6, 1);
      }
      if (!pop && t >= 0.68) {
        pop = true;
        for (let i = 0; i < 24; i++) {
          const a = R.range(0, TAU), sp = R.range(95, 240);
          ps.spawn(P.SPARK, cx, cy, Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.18, 0.48), 6, 1.1);
        }
      }
      ps.update(dt);
    }
  };
}

export const lightningChargeCard = {
  id: "card_lightning_charge",
  type: "body",
  name: "高压雷核蓄电起势",
  durationSec: 1.12,
  draw(surf, t) {
    const dur = 1.12, u = clamp(t / dur), POP = 0.68;
    const CX = 64, CY = 64;
    if (u >= 0.97) return { impact: 0, energy: 0, headX: CX, headY: CY };

    const slot = Math.floor(t * 24);
    const R = createRng(3119 + slot * 53);

    // @section role:whip_arcs | 向心鞭状电弧与加速脉动雷核
    if (t < POP) {
      const k = clamp(t / POP);
      const pulse = 1 + 0.34 * Math.sin(TAU * (2.5 * t + 11 * t * t));
      const coreR = lerp(3.5, 11.5, inQuad(k)) * pulse;
      const nArcs = 3 + Math.floor(k * 5);
      for (let i = 0; i < nArcs; i++) {
        const a = R.range(0, TAU), dist = lerp(52, 26, k) * R.range(0.8, 1.12);
        const pts = generateBolt(R, CX + Math.cos(a) * dist, CY + Math.sin(a) * dist, CX, CY, { jag: 0.32, depth: 3 });
        drawBolt(surf, pts, 1.4 + k * 0.9, 6, 4, 0.75 + 0.25 * k, 0.25);
      }
      if (k > 0.25) {
        const rr = lerp(44, 10, (k - 0.25) / 0.75);
        surf.ring(CX, CY, rr, rr, 1.4, 5, 3, 2);
      }
      surf.disk(CX, CY, coreR + 2.2, 3);
      surf.disk(CX, CY, coreR, 5);
      surf.disk(CX, CY, coreR * 0.58, 6);
      drawSparkle(surf, CX, CY, coreR * 1.4, 6, 4, 0.65 * k);
    } else {
      // @section role:charge_discharge | 蓄满白闪与六向高压放雷
      const du = clamp((t - POP) / (dur - POP));
      const fade = 1 - smooth(0.32, 1, du);
      if (du < 0.35) {
        drawFlare8(surf, CX, CY, 44 * (1 - du / 0.35), 1 - du / 0.35, 0.2);
      }
      if (du < 0.72) {
        const len = lerp(18, 56, outExpo(du / 0.55));
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * TAU + R.range(-0.22, 0.22);
          const pts = generateBolt(R, CX, CY, CX + Math.cos(a) * len, CY + Math.sin(a) * len, { jag: 0.26, depth: 4 });
          drawBolt(surf, pts, 2.6 * fade, 6, 4, fade, 0.35);
        }
      }
      surf.ring(CX, CY, lerp(8, 52, outExpo(du)), lerp(8, 52, outExpo(du)), Math.max(0.8, 3.2 * (1 - du)), du < 0.25 ? 6 : 5, 4, 2);
    }

    const sim = stepDeterministic("card_lightning_charge_v28", () => makeVoltChargeSim(CX, CY), t);
    sim.ps.draw(surf);

    surf.addDarkRim(2);
    return { impact: t >= POP && t <= POP + 0.14 ? 1 : 0.3, energy: 1 - u * 0.4, headX: CX, headY: CY };
  }
};
