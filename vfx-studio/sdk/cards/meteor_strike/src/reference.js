import { clamp, lerp } from "../../../core/math.js";
import { B, P, PF, SimBits, SimParticles, TAU, createRng, drawFlare8, drawTiltedBand, inQuad, outExpo, smooth, stepDeterministic } from "../../../core/pixelfx-kit.js";

function makeMeteorSim(ix, gnd) {
  const R = createRng(1607);
  const ps = new SimParticles({ rng: R, ground: () => gnd });
  const bits = new SimBits({ ground: () => gnd });
  let t = 0, hit = false;
  return {
    ps, bits,
    update(dt) {
      t += dt;
      if (t < 0.36 && R.chance(0.85)) {
        const k = inQuad(clamp(t / 0.36));
        const mx = lerp(18, ix, k), my = lerp(12, gnd - 6, k);
        ps.spawn(P.FIRE, mx + R.range(-4, 4), my + R.range(-4, 4), -R.range(20, 60), -R.range(30, 75), R.range(0.18, 0.35), 5, R.range(2.6, 5.2), 0, PF.SMOKES);
        if (R.chance(0.5)) ps.spawn(P.EMBER, mx, my, -R.range(10, 45), -R.range(15, 55), R.range(0.3, 0.6), 6, 1.3);
      }
      if (!hit && t >= 0.36) {
        hit = true;
        for (let i = 0; i < 24; i++) {
          const a = -Math.PI * 0.5 + R.range(-1.35, 1.35), sp = R.range(45, 155);
          ps.spawn(P.FIRE, ix + R.range(-8, 8), gnd - 4, Math.cos(a) * sp, Math.sin(a) * sp - 24, R.range(0.28, 0.56), 5, R.range(4.2, 7.6), 0, PF.SMOKES | PF.BIG);
        }
        for (let i = 0; i < 26; i++) {
          const a = -Math.PI * 0.5 + R.range(-1.3, 1.3), sp = R.range(95, 250);
          ps.spawn(P.SPARK, ix, gnd - 3, Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.24, 0.65), 6, 1.2);
        }
        for (let i = 0; i < 6; i++) {
          ps.spawn(P.BRAND, ix + R.range(-4, 4), gnd - 5, R.range(-115, 115), -R.range(130, 240), R.range(0.55, 0.9), 6, 1.5);
        }
        for (let i = 0; i < 12; i++) {
          bits.add({ kind: B.CHUNK, x: ix + R.range(-6, 6), y: gnd - 4, vx: R.range(-125, 125), vy: -R.range(115, 250), g: 0.95, drag: 0.35, bounce: 0.34, life: R.range(0.75, 1.15), a: R.range(0, TAU), va: R.range(-15, 15), s: R.range(1.8, 3.3), lv: 4 });
        }
      }
      ps.update(dt);
      bits.update(dt);
    }
  };
}

export const meteorStrikeCard = {
  id: "card_meteor_strike",
  type: "body",
  name: "天降陨星炎爆",
  durationSec: 1.38,
  draw(surf, t) {
    const dur = 1.38, u = clamp(t / dur);
    const IX = 72, GND = 100, HIT = 0.36;
    if (u >= 0.97) return { impact: 0, energy: 0, headX: IX, headY: GND };

    const sim = stepDeterministic("card_meteor_strike_v28", () => makeMeteorSim(IX, GND), t);
    sim.ps.draw(surf, "back");

    // @section role:meteor_fall | 斜掠坠落熔岩陨石与炽热彗尾
    if (t < HIT) {
      const k = inQuad(clamp(t / HIT));
      const mx = lerp(18, IX, k), my = lerp(12, GND - 6, k);
      surf.quadRibbon([mx - 26, my - 34], [mx - 12, my - 16], [mx, my], 1.8, 8.5, 11.5, 3, 5, 6);
      surf.disk(mx, my, 9.5, 2);
      surf.disk(mx + 2, my + 2, 7.2, 5);
      surf.disk(mx + 3.5, my + 3.5, 4.2, 6);
      surf.addLight(mx, my, 28, 0.8);
    }

    // @section role:meteor_crater | 灼热陨坑与地面双层气浪
    if (t >= HIT) {
      const hu = clamp((t - HIT) / (dur - HIT));
      const craterA = 1 - smooth(0.58, 1, hu);
      if (craterA > 0.02) {
        surf.softDisc(IX, GND, 22, hu < 0.3 ? 5 : 2, craterA * 0.65);
        surf.ring(IX, GND, 20, 6.5, 2.2, hu < 0.25 ? 6 : 4, 3, 2);
      }
      if (hu < 0.56) {
        const ru = hu / 0.56;
        drawTiltedBand(surf, IX, GND, lerp(10, 56, outExpo(ru)), 0.28, lerp(6, 1, ru), 1 - ru, null, ru < 0.16);
      }
      // @section role:meteor_blast | 撞击瞬间白闪穹顶与辐射星爆
      if (hu < 0.16) {
        const bf = 1 - hu / 0.16;
        surf.disk(IX, GND - 8, lerp(10, 32, outExpo(hu / 0.16)), 6);
        drawFlare8(surf, IX, GND - 6, 44 * bf, bf, 0);
        surf.addLight(IX, GND - 8, 52, 0.95 * bf);
      }
    }

    sim.bits.draw(surf);
    sim.ps.draw(surf, "front");

    surf.addDarkRim(2);
    return { impact: t >= HIT && t <= HIT + 0.18 ? 1 : 0.35, energy: 1 - u, headX: IX, headY: GND };
  }
};
