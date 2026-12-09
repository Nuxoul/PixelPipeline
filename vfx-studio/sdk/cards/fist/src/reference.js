import { clamp, fbm2, lerp, smoothstep } from "../../../core/math.js";
import { B, P, PF, SimBits, SimParticles, createRng, drawFlare8, drawSparkle, outExpo, stepDeterministic } from "../../../core/pixelfx-kit.js";

export function drawPixelFist(surf, cx, cy, scale = 1, fadeU = 0) {
  if (fadeU >= 0.95) return;
  const s = scale;
  const fill = (px, py, baseLv) => {
    if (fadeU > 0.12 && fbm2(px * 0.2, py * 0.2, 41) < (fadeU - 0.1) * 1.3) return 0;
    return baseLv;
  };
  // Forearm & wrist cuff
  surf.poly([
    [cx - 26 * s, cy - 8 * s], [cx - 8 * s, cy - 10 * s],
    [cx - 8 * s, cy + 10 * s], [cx - 26 * s, cy + 8 * s]
  ], (x, y) => fill(x, y, y < cy - 2 * s ? 4 : y < cy + 4 * s ? 3 : 2), 1.4, 0);
  // Sculpted knuckle mass
  surf.poly([
    [cx - 9 * s, cy - 13 * s], [cx + 12 * s, cy - 12 * s],
    [cx + 16 * s, cy - 5 * s], [cx + 16 * s, cy + 6 * s],
    [cx + 10 * s, cy + 12 * s], [cx - 9 * s, cy + 11 * s]
  ], (x, y) => {
    const k = (x - (cx - 9 * s)) / Math.max(1, 25 * s);
    return fill(x, y, k > 0.72 ? 6 : y < cy - 3 * s ? 5 : y < cy + 4 * s ? 4 : 3);
  }, 1.5, 0);
  // Knuckle ridge lines & tucked thumb
  for (let i = -1; i <= 1; i++) {
    surf.line(cx + 3 * s, cy + i * 5.2 * s, cx + 13 * s, cy + i * 5.2 * s, 2);
  }
  surf.poly([
    [cx - 3 * s, cy + 5 * s], [cx + 8 * s, cy + 5 * s],
    [cx + 6 * s, cy + 13 * s], [cx - 5 * s, cy + 12 * s]
  ], (x, y) => fill(x, y, 5), 1.2, 0);
}

function makeFistSim(ix, cy) {
  const R = createRng(905);
  const ps = new SimParticles({ rng: R, ground: () => 104 });
  const bits = new SimBits({ ground: () => 104 });
  let t = 0, hit = false;
  return {
    ps, bits,
    update(dt) {
      t += dt;
      if (t > 0.08 && t < 0.34 && R.chance(0.75)) {
        const fx = lerp(24, ix - 10, outExpo(clamp((t - 0.08) / 0.2)));
        ps.spawn(P.FIRE, fx - R.range(4, 16), cy + R.range(-10, 10), -R.range(40, 110), R.range(-16, 16), R.range(0.18, 0.36), 5, R.range(2.2, 4.2), 0, PF.SMOKES);
      }
      if (!hit && t >= 0.28) {
        hit = true;
        for (let i = 0; i < 22; i++) {
          const a = R.range(-1.35, 1.35), sp = R.range(90, 260);
          ps.spawn(P.SPARK, ix, cy, Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.18, 0.45), 6, 1.1);
        }
        for (let i = 0; i < 8; i++) {
          bits.add({ kind: B.CHUNK, x: ix, y: cy + R.range(-8, 8), vx: R.range(50, 160), vy: R.range(-140, 20), g: 0.9, drag: 0.3, bounce: 0.35, life: R.range(0.5, 0.8), a: R.range(0, 6.28), va: R.range(-15, 15), s: R.range(1.6, 2.6), lv: 5 });
        }
      }
      ps.update(dt);
      bits.update(dt);
    }
  };
}

export const fistCardSample = {
  id: "card_fist_sample",
  type: "body",
  name: "破空烈焰重拳",
  durationSec: 0.92,
  draw(surf, t) {
    const dur = 0.92, u = clamp(t / dur);
    const CY = 64, IX = 98;
    if (u >= 0.97) return { impact: 0, energy: 0, headX: IX, headY: CY };

    const sim = stepDeterministic("card_fist_v28", () => makeFistSim(IX, CY), t);
    sim.ps.draw(surf, "back");

    const pull = u < 0.18 ? lerp(32, 22, u / 0.18) : lerp(22, 82, outExpo(clamp((u - 0.18) / 0.16)));
    const fadeU = u < 0.56 ? 0 : smoothstep(clamp((u - 0.56) / 0.4));

    // @section role:fist_wake | 音爆竖直气环
    if (u >= 0.18 && u < 0.65) {
      const wu = clamp((u - 0.18) / 0.47);
      for (const [rxOff, delay, maxRy] of [[50, 0, 28], [74, 0.06, 36]]) {
        const ru = clamp((wu - delay) / 0.65);
        if (ru <= 0 || ru >= 1) continue;
        const ry = lerp(8, maxRy, outExpo(ru));
        surf.ring(rxOff, CY, ry * 0.32, ry, lerp(4, 1, ru), ru < 0.28 ? 6 : 5, 4, 2);
      }
    }

    // @section role:hero_fist | 烈焰重拳主体
    drawPixelFist(surf, pull, CY, u < 0.18 ? 0.92 : 1.06, fadeU);
    surf.addLight(pull + 10, CY, 24 * (1 - fadeU), 0.72 * (1 - fadeU));

    // @section role:fist_burst | 命中冲击穹顶与碎块火星
    if (t >= 0.28) {
      const bu = clamp((t - 0.28) / 0.45);
      if (bu < 0.45) {
        drawFlare8(surf, IX, CY, 34 * (1 - bu / 0.45), 1 - bu / 0.45, 0.15);
        drawSparkle(surf, IX, CY, 14 * (1 - bu / 0.45), 6, 5, 0.85);
      }
      if (bu < 0.85) {
        const rr = lerp(6, 36, outExpo(bu / 0.85));
        surf.ring(IX, CY, rr * 0.5, rr, lerp(4.2, 0.9, bu), bu < 0.2 ? 6 : 4, 3, 2);
      }
    }
    sim.bits.draw(surf);
    sim.ps.draw(surf, "front");

    surf.addDarkRim(2);
    return { impact: t >= 0.27 && t <= 0.38 ? 1 : 0.25, energy: 1 - fadeU, headX: pull + 14, headY: CY };
  }
};
