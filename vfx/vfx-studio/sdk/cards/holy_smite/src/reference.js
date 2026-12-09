import { clamp, lerp } from "../../../core/math.js";
import { B, P, SimBits, SimParticles, TAU, createRng, drawDitherLine, drawFlare8, drawSparkle, drawTiltedBand, outExpo, smooth, stepDeterministic } from "../../../core/pixelfx-kit.js";

function makeSmiteSim(cx, gnd) {
  const R = createRng(6207);
  const ps = new SimParticles({ rng: R, ground: () => gnd });
  const bits = new SimBits({ ground: () => gnd });
  let t = 0, hit = false;
  return {
    ps, bits,
    update(dt) {
      t += dt;
      if (!hit && t >= 0.26) {
        hit = true;
        for (let i = 0; i < 24; i++) {
          const a = -Math.PI * 0.5 + R.range(-1.3, 1.3), sp = R.range(85, 225);
          ps.spawn(i % 3 === 0 ? P.STAR : P.SPARK, cx + R.range(-4, 4), gnd - 2, Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.22, 0.56), 6, R.range(1, 1.8));
        }
        for (let i = 0; i < 12; i++) {
          bits.add({ kind: B.CHUNK, x: cx + R.range(-8, 8), y: gnd - 2, vx: R.range(-105, 105), vy: -R.range(95, 225), g: 0.95, drag: 0.35, bounce: 0.34, life: R.range(0.55, 0.95), a: R.range(0, TAU), va: R.range(-15, 15), s: R.range(1.6, 2.8), lv: 4 });
        }
      }
      ps.update(dt);
      bits.update(dt);
    }
  };
}

export const holySmiteCard = {
  id: "card_holy_smite",
  type: "body",
  name: "圣裁天锤光罚",
  durationSec: 1.16,
  draw(surf, t) {
    const dur = 1.16, u = clamp(t / dur), HIT = 0.26;
    const CX = 64, GND = 98;
    if (u >= 0.97) return { impact: 0, energy: 0, headX: CX, headY: GND };

    // @section role:smite_mark | 落点预警圣印与发光地裂
    if (t < HIT) {
      const k = t / HIT;
      const r = lerp(30, 8, outExpo(k));
      surf.ring(CX, GND, r, r * 0.34, 2, 6, 5, 3);
      drawSparkle(surf, CX, GND - 2, 12 * Math.sin(k * Math.PI), 6, 5, 0.65);
    } else {
      const iu = clamp((t - HIT) / (dur - HIT));
      const fade = 1 - smooth(0.38, 1, iu);
      const beamW = lerp(16, 2, smooth(0.18, 0.85, iu)) * (iu < 0.14 ? 1.3 : 1);
      const topY = Math.round(lerp(8, 22, smooth(0.45, 0.9, iu)));

      // @section role:smite_hammer | 圣裁光柱与十字圣光徽记
      if (fade > 0.02 && beamW > 0.8) {
        for (let y = topY; y <= GND; y++) {
          const foot = 1 + 0.55 * Math.exp(-(GND - y) / 8);
          const ww = beamW * foot;
          for (let x = Math.floor(CX - ww); x <= Math.ceil(CX + ww); x++) {
            const q = Math.abs(x - CX) / Math.max(0.8, ww);
            if (q > 1) continue;
            const lv = iu < 0.12 ? 6 : q < 0.35 ? 6 : q < 0.7 ? 5 : 3;
            surf.dot(x, y, lv, fade * (q < 0.75 ? 1 : (1 - q) * 4));
          }
        }
        // Radiant divine cross bar near top of impact
        if (iu < 0.42) {
          const cf = 1 - iu / 0.42;
          const barW = 28 * cf;
          for (let dx = -barW; dx <= barW; dx += 0.6) {
            const q = Math.abs(dx) / Math.max(1, barW);
            surf.dot(CX + dx, 48, q < 0.4 ? 6 : 5, cf);
            surf.dot(CX + dx, 49, q < 0.35 ? 6 : 4, cf * 0.85);
          }
        }
      }

      // @section role:smite_debris | 冲击波、地裂与星爆
      if (iu < 0.32) {
        drawFlare8(surf, CX, GND - 3, 40 * (1 - iu / 0.32), 1 - iu / 0.32, 0);
      }
      if (iu < 0.62) {
        const ru = iu / 0.62;
        drawTiltedBand(surf, CX, GND, lerp(8, 52, outExpo(ru)), 0.3, lerp(5.5, 1, ru), 1 - ru, null, ru < 0.18);
      }
      const crA = 1 - smooth(0.55, 1, iu);
      if (crA > 0.02) {
        for (const [dx, dy] of [[-32, 2], [32, 2], [-22, 6], [24, 5]]) {
          drawDitherLine(surf, CX, GND, CX + dx, GND + dy, iu < 0.3 ? 6 : 4, crA);
        }
      }
      surf.addLight(CX, GND - 18, 42 * fade, 0.78 * fade);
    }

    const sim = stepDeterministic("card_holy_smite_v28", () => makeSmiteSim(CX, GND), t);
    sim.bits.draw(surf);
    sim.ps.draw(surf);

    surf.addDarkRim(2);
    return { impact: t >= HIT && t <= HIT + 0.16 ? 1 : 0.25, energy: 1 - u, headX: CX, headY: GND };
  }
};
