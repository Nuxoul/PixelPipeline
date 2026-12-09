import { clamp, lerp } from "../../../core/math.js";
import { TAU, createRng, cycle, drawBolt, drawDitherLine, drawSparkle, generateBolt, inCubic, inQuad } from "../../../core/pixelfx-kit.js";

export const spellChargeCard = {
  id: "card_spell_charge",
  type: "body",
  name: "奥术星核聚能",
  durationSec: 1.2,
  draw(surf, t) {
    const dur = 1.2, ph = (t % dur) / dur;
    const CX = 64, CY = 64;

    // @section role:spiral_motes | 螺旋内吸流光与错相收缩光环
    for (let i = 0; i < 3; i++) {
      const k = (ph + i / 3) % 1;
      const r = lerp(48, 8, inQuad(k));
      const a = Math.sin(k * Math.PI);
      surf.ring(CX, CY, r, r * 0.72, lerp(1.1, 2.4, k), k > 0.65 ? 6 : 5, 4, 2);
      if (a > 0.2) surf.addLight(CX, CY, r * 0.7, 0.14 * a);
    }

    cycle(t, dur, 34, 5301, r => r.range(0.36, 0.68), (age, L, rng) => {
      const k = age / L;
      const a0 = rng.range(0, TAU), d0 = rng.range(30, 56), spin = rng.sign() * rng.range(1.2, 2.4);
      const d = lerp(d0, 6, inCubic(k)), a = a0 + spin * k;
      const x1 = CX + Math.cos(a) * d, y1 = CY + Math.sin(a) * d;
      const x0 = CX + Math.cos(a - spin * 0.1) * (d + 4 + k * 5), y0 = CY + Math.sin(a - spin * 0.1) * (d + 4 + k * 5);
      drawDitherLine(surf, x0, y0, x1, y1, v => (v > 0.65 ? 6 : 4), Math.sin(k * Math.PI));
    });

    // @section role:charged_orb | 脉动奥术球核与游走秘法电弧
    const pulse = 1 + 0.16 * Math.sin(ph * TAU * 4);
    const orbR = 12 * pulse;
    surf.softDisc(CX, CY, orbR * 1.9, 3, 0.34);
    surf.disk(CX, CY, orbR + 1.5, 3);
    surf.disk(CX, CY, orbR, 5);
    surf.disk(CX - 2, CY - 2, orbR * 0.62, 6);

    const slot = Math.floor(t * 20);
    const R = createRng(5329 + slot * 37);
    for (let i = 0; i < 4; i++) {
      const a0 = R.range(0, TAU), a1 = a0 + R.range(0.8, 1.6), rr = orbR + R.range(3, 11);
      const pts = generateBolt(R, CX + Math.cos(a0) * rr, CY + Math.sin(a0) * rr, CX + Math.cos(a1) * rr, CY + Math.sin(a1) * rr, { jag: 0.34, depth: 3 });
      drawBolt(surf, pts, 1.4, 6, 4, 0.9, 0.22);
    }
    drawSparkle(surf, CX, CY, 13 * pulse, 6, 5, 0.7);
    surf.addDarkRim(2);
    return { impact: 0.45 + 0.25 * Math.sin(ph * TAU * 4), energy: 0.9, headX: CX, headY: CY };
  }
};
