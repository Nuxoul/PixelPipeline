import { clamp, easeOutCubic, fbm2, lerp, smoothstep } from "../../../core/math.js";
import { P, SimParticles, TAU, createRng, drawFlare8, drawPixelSword, drawSparkle, drawTiltedBand, outExpo, stepDeterministic } from "../../../core/pixelfx-kit.js";

function makeSwordSim(cx, gnd) {
  const R = createRng(804);
  const ps = new SimParticles({ rng: R, ground: () => gnd });
  let t = 0, hit = false;
  return {
    ps,
    update(dt) {
      t += dt;
      if (!hit && t >= 0.48) {
        hit = true;
        for (let i = 0; i < 24; i++) {
          const a = -Math.PI * 0.5 + R.range(-1.3, 1.3), sp = R.range(85, 230);
          ps.spawn(P.SPARK, cx + R.range(-4, 4), gnd - 2, Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.2, 0.56), 6, 1.1);
        }
        for (let i = 0; i < 10; i++) {
          const s = R.sign();
          ps.spawn(P.DUST, cx + s * R.range(3, 12), gnd - 1, s * R.range(35, 95), -R.range(5, 18), R.range(0.32, 0.62), 3, R.range(3, 5.2));
        }
      }
      ps.update(dt);
    }
  };
}

export { drawPixelSword };

export const swordCardSample = {
  id: "card_sword_sample",
  type: "body",
  name: "太虚飞剑贯落",
  durationSec: 1.08,
  draw(surf, t) {
    const dur = 1.08, u = clamp(t / dur);
    const CX = 64, SKY_Y = 38, GND = 102;
    if (u >= 0.97) return { impact: 0, energy: 0, headX: CX, headY: GND };

    const gatherU = clamp(u / 0.36);
    const dropU = outExpo(clamp((u - 0.32) / 0.16));
    const fadeU = u < 0.68 ? 0 : smoothstep(clamp((u - 0.68) / 0.29));
    const sim = stepDeterministic("card_sword_v28", () => makeSwordSim(CX, GND), t);
    sim.ps.draw(surf, "back");

    // @section role:orbit_swords | 天穹光环与 6 柄剑尖垂直向下飞剑盘旋汇聚
    if (u < 0.62) {
      const hf = 1 - smoothstep(clamp((u - 0.36) / 0.26));
      const rx = lerp(46, 14, easeOutCubic(gatherU));
      drawTiltedBand(surf, CX, SKY_Y, rx, 0.4, 3.2 * hf, hf, null, u > 0.28);
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * TAU + u * 5.2;
        const sx = CX + Math.cos(ang) * rx, sy = SKY_Y + Math.sin(ang) * rx * 0.4;
        drawPixelSword(surf, sx, sy, 20 * hf, 2.7 * hf, Math.PI * 0.5, 0, 1, 1 - hf);
      }
    }

    // @section role:giant_sword | 圣光巨剑凝聚与垂直贯落
    if (u >= 0.06) {
      const formU = easeOutCubic(clamp((u - 0.06) / 0.22));
      const swordY = lerp(38, 70, dropU);
      if (u >= 0.3 && u < 0.78) {
        const wf = 1 - smoothstep(clamp((u - 0.44) / 0.34));
        surf.quadRibbon([CX, 6], [CX, swordY - 12], [CX, swordY + 24], 1.4, 9 * wf, 2.5 * wf, 2, 4, 6, 0, 1);
      }
      drawPixelSword(surf, CX, swordY, 58 * formU, 6.8 * formU, Math.PI * 0.5, 0, 1.2, fadeU);
      surf.addLight(CX, swordY + 8, 28 * (1 - fadeU), 0.75 * (1 - fadeU));
    }

    // @section role:sword_impact | 地面剑环、星爆与弹跳火星
    if (u >= 0.44) {
      const iu = clamp((u - 0.44) / 0.52);
      const rx = lerp(8, 52, outExpo(iu));
      surf.ring(CX, GND, rx, rx * 0.34, lerp(4.6, 0.9, iu), iu < 0.28 ? 6 : 5, 4, 2,
        a => (fbm2(Math.cos(a) * 2.5 + iu * 3, Math.sin(a) * 2.5, 73) - 0.5) * 4.5 * iu);
      if (iu < 0.34) {
        drawFlare8(surf, CX, GND - 2, 34 * (1 - iu / 0.34), 1 - iu / 0.34, 0);
        drawSparkle(surf, CX, GND - 2, 14 * (1 - iu / 0.34), 6, 5, 0.8);
      }
    }
    sim.ps.draw(surf, "front");

    surf.addDarkRim(2);
    return { impact: u >= 0.44 && u <= 0.58 ? 1 : 0.3, energy: 1 - fadeU, headX: CX, headY: GND };
  }
};
