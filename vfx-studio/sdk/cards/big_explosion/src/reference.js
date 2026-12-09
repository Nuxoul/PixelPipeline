import { clamp, lerp } from "../../../core/math.js";
import { B, P, PF, SimBits, SimParticles, TAU, createRng, drawTiltedBand, outExpo, smooth, stepDeterministic } from "../../../core/pixelfx-kit.js";

function makeBigBoomSim(cx, gnd) {
  const R = createRng(2209);
  const ps = new SimParticles({ rng: R, ground: () => gnd });
  const bits = new SimBits({ ground: () => gnd });
  let t = 0, stage1 = false, stage2 = false;
  return {
    ps, bits,
    update(dt) {
      t += dt;
      if (!stage1 && t >= 0.04) {
        stage1 = true;
        for (let i = 0; i < 26; i++) {
          const a = -Math.PI * 0.5 + R.range(-1.35, 1.35), sp = R.range(100, 260);
          ps.spawn(P.SPARK, cx, gnd - 6, Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.25, 0.65), 6, 1.2);
        }
        for (let i = 0; i < 14; i++) {
          bits.add({ kind: B.CHUNK, x: cx + R.range(-8, 8), y: gnd - 4, vx: R.range(-130, 130), vy: -R.range(120, 270), g: 0.95, drag: 0.35, bounce: 0.35, life: R.range(0.8, 1.25), a: R.range(0, TAU), va: R.range(-14, 14), s: R.range(1.8, 3.2), lv: 4 });
        }
        for (let i = 0; i < 16; i++) {
          const s = i % 2 === 0 ? 1 : -1;
          ps.spawn(P.SMOKE, cx + s * R.range(4, 16), gnd - 3, s * R.range(52, 136), -R.range(4, 16), R.range(0.75, 1.25), 3, R.range(5.5, 9), 0, PF.BIG);
        }
      }
      if (!stage2 && t >= 0.14) {
        stage2 = true;
        // Mushroom cap rolling fireballs
        for (let i = 0; i < 22; i++) {
          const ox = R.range(-26, 26), oy = -R.range(26, 48);
          ps.spawn(P.FIRE, cx + ox * 0.45, gnd + oy * 0.65, ox * 1.4, oy * 1.15, R.range(0.35, 0.65), 5, R.range(5.5, 9.2), R.range(0, 0.08), PF.SMOKES | PF.BIG);
        }
        // Rising stem
        for (let i = 0; i < 10; i++) {
          ps.spawn(P.FIRE, cx + R.range(-6, 6), gnd - R.range(4, 34), R.range(-10, 10), -R.range(22, 56), R.range(0.32, 0.58), 5, R.range(4.2, 6.8), R.range(0, 0.06), PF.SMOKES);
        }
      }
      ps.update(dt);
      bits.update(dt);
    }
  };
}

export const bigExplosionCard = {
  id: "card_big_explosion",
  type: "body",
  name: "三拍蘑菇云大爆炸",
  durationSec: 1.42,
  draw(surf, t) {
    const dur = 1.42, u = clamp(t / dur);
    const CX = 64, GND = 104;
    if (u >= 0.97) return { impact: 0, energy: 0, headX: CX, headY: 56 };

    const sim = stepDeterministic("card_big_explosion_v28", () => makeBigBoomSim(CX, GND), t);
    sim.ps.draw(surf, "back");

    // @section role:blast_dome | 第 1 拍：白热半球与贴地气裙
    if (t < 0.26) {
      const du = t / 0.26;
      const r = lerp(8, 38, outExpo(du));
      const fade = 1 - smooth(0.45, 1, du);
      for (let y = Math.floor(GND - r); y <= GND; y++) {
        for (let x = Math.floor(CX - r); x <= Math.ceil(CX + r); x++) {
          const d = Math.hypot(x - CX, y - GND) / r;
          if (d > 1) continue;
          const lv = du < 0.35 ? 6 : d < 0.55 ? 6 : d < 0.8 ? 5 : 4;
          surf.dot(x, y, lv, fade);
        }
      }
      surf.addLight(CX, GND - 12, r * 1.6, 0.95 * fade);
    }
    if (t >= 0.06 && t < 0.72) {
      const ru = (t - 0.06) / 0.66;
      drawTiltedBand(surf, CX, GND, lerp(10, 58, outExpo(ru)), 0.26, lerp(6.5, 1.2, ru), 1 - ru, null, ru < 0.2);
      if (ru > 0.12 && ru < 0.75) {
        const su = (ru - 0.12) / 0.63;
        drawTiltedBand(surf, CX, GND - 32, lerp(12, 34, outExpo(su)), 0.32, 3.2 * (1 - su), 0.85 * (1 - su), null, su < 0.25);
      }
    }

    // @section role:mushroom_cap | 第 2/3 拍：翻滚火球与烟柱 + 碎岩
    sim.bits.draw(surf);
    sim.ps.draw(surf, "front");

    surf.addDarkRim(2);
    return { impact: t < 0.22 ? 1 : 0.35, energy: 1 - u, headX: CX, headY: 54 };
  }
};
