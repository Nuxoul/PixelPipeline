import { clamp, lerp } from "../../../core/math.js";
import { B, P, SimBits, SimParticles, TAU, createRng, drawSparkle, outExpo, smooth, stepDeterministic } from "../../../core/pixelfx-kit.js";

function makeRiftSim(cx, cy) {
  const R = createRng(5607);
  const ps = new SimParticles({ rng: R });
  const bits = new SimBits({ ground: () => 108 });
  let t = 0, burst1 = false, closed = false;
  return {
    ps, bits,
    update(dt) {
      t += dt;
      if (!burst1 && t >= 0.04) {
        burst1 = true;
        for (let i = 0; i < 16; i++) {
          const u = (i / 15) * 2 - 1;
          const ox = cx + u * 30, oy = cy - u * 24;
          const a = R.range(0, TAU), sp = R.range(48, 155);
          bits.add({ kind: B.CHUNK, x: ox, y: oy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 24, g: 0.45, drag: 1.4, bounce: 0.25, life: R.range(0.55, 0.95), a: R.range(0, TAU), va: R.range(-16, 16), s: R.range(2.2, 4.0), lv: 5 });
        }
        for (let i = 0; i < 14; i++) {
          const a = R.range(0, TAU), sp = R.range(50, 140);
          ps.spawn(P.STAR, cx + R.range(-20, 20), cy + R.range(-16, 16), Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.28, 0.65), 6, R.range(1.0, 1.9));
        }
      }
      if (!closed && t >= 0.72) {
        closed = true;
        for (let i = 0; i < 12; i++) {
          const a = R.range(0, TAU), sp = R.range(45, 125);
          ps.spawn(P.MOTE, cx, cy, Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.18, 0.34), 6, 0.85);
        }
      }
      ps.update(dt);
      bits.update(dt);
    }
  };
}

export const riftShatterFadeCard = {
  id: "card_rift_shatter_fade",
  type: "body",
  name: "次元裂隙碎晶愈合",
  durationSec: 1.05,
  draw(surf, t) {
    const dur = 1.05, u = clamp(t / dur);
    const CX = 64, CY = 64, CLOSE_T = 0.72;
    if (u >= 0.97) return { impact: 0, energy: 0, headX: CX, headY: CY };

    // @section role:void_rift | 斜向黑曜暗核裂隙拉链缝合
    if (t < CLOSE_T) {
      const openU = outExpo(clamp(t / 0.1));
      const zipU = smooth(0.22, CLOSE_T, t);
      const halfLen = 46 * openU * (1 - zipU);
      const maxW = 10.5 * openU * (1 - zipU * 0.72);
      const ang = -0.66, ca = Math.cos(ang), sa = Math.sin(ang), nx = -sa, ny = ca;
      const steps = 48;
      for (let i = 0; i <= steps; i++) {
        const s = (i / steps) * 2 - 1; // -1..1
        const jag = Math.sin(s * 14 + 1.2) * 2.2 * (1 - Math.abs(s));
        const px = CX + ca * s * halfLen + nx * jag;
        const py = CY + sa * s * halfLen + ny * jag;
        const hw = Math.sin(clamp((s + 1) * 0.5) * Math.PI) * maxW;
        if (hw < 0.6) continue;
        // Bright outer crack rim
        for (let k = -hw - 2.2; k <= hw + 2.2; k += 0.7) {
          const ak = Math.abs(k);
          if (ak > hw) surf.dot(px + nx * k, py + ny * k, ak < hw + 1.2 ? 6 : 4, 1);
        }
        // Deep obsidian void interior via putOverwrite
        for (let k = -hw; k <= hw; k += 0.7) {
          surf.putOverwrite(px + nx * k, py + ny * k, Math.abs(k) < hw * 0.75 ? 1 : 2);
        }
      }
      surf.addLight(CX, CY, halfLen * 0.9 + 10, 0.55 * (1 - zipU * 0.6));
    } else {
      // Pinpoint crisp star snap at closure point
      const pu = clamp((t - CLOSE_T) / (dur - CLOSE_T));
      drawSparkle(surf, CX, CY, 16 * (1 - pu), 6, 5, 0.85 * (1 - pu));
      surf.ring(CX, CY, lerp(3, 24, outExpo(pu)), lerp(3, 24, outExpo(pu)), 1.6 * (1 - pu), 6, 4, 2);
    }

    // @section role:crystal_shards | 旋转棱面碎晶与星屑
    const sim = stepDeterministic("card_rift_shatter_fade_v28", () => makeRiftSim(CX, CY), t);
    sim.bits.draw(surf);
    sim.ps.draw(surf);

    surf.addDarkRim(2);
    return { impact: u < 0.14 || (t >= CLOSE_T && t <= CLOSE_T + 0.08) ? 0.92 : 0.25, energy: 1 - u, headX: CX, headY: CY };
  }
};
