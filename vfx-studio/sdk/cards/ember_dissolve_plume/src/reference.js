import { clamp, lerp } from "../../../core/math.js";
import { P, PF, SimParticles, TAU, createRng, drawFlare8, drawTiltedBand, outExpo, stepDeterministic } from "../../../core/pixelfx-kit.js";

function makePlumeSim(cx, gnd) {
  const R = createRng(2107);
  const ps = new SimParticles({ rng: R, ground: () => gnd });
  let t = 0, blown = false;
  return {
    ps,
    update(dt) {
      t += dt;
      if (!blown && t >= 0.02) {
        blown = true;
        for (let i = 0; i < 18; i++) {
          const a = -Math.PI * 0.5 + R.range(-1.45, 1.45), sp = R.range(35, 130);
          ps.spawn(P.FIRE, cx + R.range(-6, 6), gnd - 10, Math.cos(a) * sp, Math.sin(a) * sp - 18, R.range(0.24, 0.48), 5, R.range(4.2, 7.8), R.range(0, 0.05), PF.SMOKES | PF.BIG);
        }
        for (let i = 0; i < 14; i++) {
          const s = R.sign();
          ps.spawn(P.SMOKE, cx + s * R.range(3, 14), gnd - 4, s * R.range(32, 96), -R.range(4, 24), R.range(0.65, 1.15), 3, R.range(5, 9), R.range(0.04, 0.14), PF.BIG);
        }
        for (let i = 0; i < 20; i++) {
          ps.spawn(P.EMBER, cx + R.range(-20, 20), gnd - R.range(4, 22), R.range(-36, 36), -R.range(24, 72), R.range(0.55, 1.15), 6, R.range(1.1, 1.8));
        }
        for (let i = 0; i < 18; i++) {
          const a = -Math.PI * 0.5 + R.range(-1.25, 1.25), sp = R.range(85, 210);
          ps.spawn(P.SPARK, cx, gnd - 8, Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.18, 0.45), 6, 1.1);
        }
      }
      ps.update(dt);
    }
  };
}

export const emberDissolvePlumeCard = {
  id: "card_ember_dissolve_plume",
  type: "body",
  name: "炽烬翻涌烟浪消散",
  durationSec: 1.25,
  draw(surf, t) {
    const dur = 1.25, u = clamp(t / dur);
    const CX = 64, GND = 96;
    if (u >= 0.97) return { impact: 0, energy: 0, headX: CX, headY: GND - 20 };

    const sim = stepDeterministic("card_ember_dissolve_plume_v28", () => makePlumeSim(CX, GND), t);
    // @section role:cooling_smoke | 分层半透明滚烟底层
    sim.ps.draw(surf, "back");

    // @section role:plume_flash | 初燃闪光与透视冲击环
    if (u < 0.24) {
      const fu = u / 0.24;
      drawFlare8(surf, CX, GND - 12, 34 * (1 - fu), 1 - fu, 0.2);
      surf.addLight(CX, GND - 12, 38 * (1 - fu), 0.85 * (1 - fu));
    }
    if (u < 0.48) {
      const ru = u / 0.48;
      drawTiltedBand(surf, CX, GND, lerp(8, 48, outExpo(ru)), 0.3, lerp(4.8, 1, ru), 1 - ru, null, ru < 0.22);
    }

    sim.ps.draw(surf, "front");
    surf.addDarkRim(2);
    return { impact: u < 0.14 ? 0.95 : 0.2, energy: 1 - u, headX: CX, headY: GND - 16 };
  }
};
