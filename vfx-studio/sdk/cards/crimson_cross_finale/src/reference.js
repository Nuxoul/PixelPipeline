import { clamp, lerp } from "../../../core/math.js";
import { P, PF, SimParticles, TAU, burst, createRng, drawCrescentSmear, drawDitherLine, drawFlare8, drawSparkle, drawTiltedBand, inCubic, outExpo, smooth, stepDeterministic } from "../../../core/pixelfx-kit.js";

function makeFinaleSim(cx, cy, gnd) {
  const R = createRng(1122);
  const ps = new SimParticles({ rng: R, ground: () => gnd });
  let t = 0, hit = false;
  return {
    ps,
    update(dt) {
      t += dt;
      if (!hit && t >= 0.48) {
        hit = true;
        for (let i = 0; i < 28; i++) {
          const a = R.range(0, TAU), sp = R.range(85, 240);
          ps.spawn(P.SPARK, cx, cy, Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.22, 0.56), 6, 1.15);
        }
        for (let i = 0; i < 12; i++) {
          const a = R.range(0, TAU), sp = R.range(25, 85);
          ps.spawn(P.FIRE, cx + R.range(-8, 8), cy + R.range(-8, 8), Math.cos(a) * sp, Math.sin(a) * sp - 14, R.range(0.22, 0.45), 5, R.range(2.8, 5), 0, PF.SMOKES);
        }
        for (let i = 0; i < 14; i++) {
          ps.spawn(P.EMBER, cx + R.range(-24, 24), cy + R.range(-16, 18), R.range(-24, 24), -R.range(18, 52), R.range(0.45, 0.72), 5, 1.3);
        }
      }
      ps.update(dt);
    }
  };
}

export const crimsonCrossFinaleCard = {
  id: "card_crimson_cross_finale",
  type: "body",
  name: "猩红交叉绝杀·三段范式",
  durationSec: 1.24,
  draw(surf, t) {
    const dur = 1.24, u = clamp(t / dur);
    const CX = 64, CY = 60, GND = 100;
    if (u >= 0.97) return { impact: 0, energy: 0, headX: CX, headY: CY };

    const sim = stepDeterministic("card_crimson_finale_v28", () => makeFinaleSim(CX, CY, GND), t);
    sim.ps.draw(surf, "back");

    // @section role:finale_windup | 第一幕：奇点聚气与水平寒芒
    if (t < 0.34) {
      const k = clamp(t / 0.24);
      const r = lerp(38, 3, inCubic(k));
      surf.ring(CX, CY, r, r * 0.62, 2.2, k > 0.65 ? 6 : 5, 4, 2);
      burst(12, 41, (rng, i) => {
        const a = (i / 12) * TAU + k * 1.4;
        const d = lerp(42, 3, inCubic(k));
        drawDitherLine(surf, CX + Math.cos(a) * (d + 8), CY + Math.sin(a) * (d + 8) * 0.7, CX + Math.cos(a) * d, CY + Math.sin(a) * d * 0.7, 5, 1 - k * 0.3);
      });
      if (t >= 0.22) {
        const gf = 1 - clamp((t - 0.22) / 0.12);
        for (let d = 0; d <= 46 * gf; d += 0.5) {
          surf.dot(CX + d, CY, d < 18 ? 6 : 4, gf);
          surf.dot(CX - d, CY, d < 18 ? 6 : 4, gf);
        }
        drawSparkle(surf, CX, CY, 11 * gf, 6, 5, 0.7 * gf);
      }
    }

    // @section role:finale_cross | 第二幕：猩红交叉双绝斩（精准中心 X 交汇）
    if (t >= 0.3 && t < 0.88) {
      const flash = t >= 0.46 && t <= 0.56;
      const t1 = t - 0.3;
      drawCrescentSmear(surf, {
        cx: CX - 7, cy: CY + 7, radius: 50, sy: 0.21, rot: 0.76,
        a0: -3.02, a1: -0.12, width: 13.5 * (1 - smooth(0.24, 0.56, t1) * 0.5),
        headU: outExpo(clamp(t1 / 0.1)), tailU: smooth(0.24, 0.56, t1), age: flash ? 0 : clamp(t1 / 0.58),
        traceAlpha: 0.68 * (1 - smooth(0.32, 0.58, t1)), hotLeading: true
      });
      if (t >= 0.38) {
        const t2 = t - 0.38;
        drawCrescentSmear(surf, {
          cx: CX + 7, cy: CY + 7, radius: 50, sy: 0.21, rot: -0.76,
          a0: -0.12, a1: -3.02, width: 13.5 * (1 - smooth(0.22, 0.5, t2) * 0.5),
          headU: outExpo(clamp(t2 / 0.1)), tailU: smooth(0.22, 0.5, t2), age: flash ? 0 : clamp(t2 / 0.52),
          traceAlpha: 0.68 * (1 - smooth(0.28, 0.5, t2)), hotLeading: true
        });
      }
    }

    // @section role:finale_aftermath | 第三幕：十字星爆、透视地波与烟烬消散
    if (t >= 0.48) {
      const au = clamp((t - 0.48) / 0.72);
      if (au < 0.35) {
        drawFlare8(surf, CX, CY, 42 * (1 - au / 0.35), 1 - au / 0.35, Math.PI * 0.25);
        drawSparkle(surf, CX, CY, 16 * (1 - au / 0.35), 6, 5, 0.9);
      }
      if (au < 0.78) {
        const rr = lerp(8, 54, outExpo(au / 0.78));
        drawTiltedBand(surf, CX, GND, rr, 0.28, 5 * (1 - au / 0.78), 1 - au / 0.78, null, au < 0.18);
      }
    }
    sim.ps.draw(surf, "front");

    surf.addDarkRim(2);
    return { impact: t >= 0.46 && t <= 0.58 ? 1 : 0.3, energy: 1 - u, headX: CX, headY: CY };
  }
};
