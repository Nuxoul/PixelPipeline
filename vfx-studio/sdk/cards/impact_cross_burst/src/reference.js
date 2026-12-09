import { clamp, lerp } from "../../../core/math.js";
import { B, P, SimBits, SimParticles, TAU, createRng, drawFlare8, drawSparkle, outBack, outExpo, smooth, stepDeterministic } from "../../../core/pixelfx-kit.js";

function makeCritSim(cx, cy) {
  const R = createRng(1903);
  const ps = new SimParticles({ rng: R, ground: () => 104 });
  const bits = new SimBits({ ground: () => 104 });
  let t = 0, hit = false;
  return {
    ps, bits,
    update(dt) {
      t += dt;
      if (!hit && t >= 0.02) {
        hit = true;
        for (let i = 0; i < 24; i++) {
          const a = R.range(0, TAU), sp = R.range(110, 270);
          ps.spawn(P.SPARK, cx, cy, Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.16, 0.44), 6, 1.15);
        }
        for (let i = 0; i < 14; i++) {
          const a = R.range(0, TAU), sp = R.range(70, 190);
          bits.add({ kind: B.SHARD, x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 30, g: 0.75, drag: 0.5, bounce: 0.35, life: R.range(0.32, 0.62), a: R.range(0, TAU), va: R.range(-20, 20), s: R.range(2.2, 4.2), lv: 5 });
        }
      }
      ps.update(dt);
      bits.update(dt);
    }
  };
}

export const impactCrossBurstCard = {
  id: "card_impact_cross_burst",
  type: "body",
  name: "瞬帧暴击星爆",
  durationSec: 0.78,
  draw(surf, t) {
    const dur = 0.78, u = clamp(t / dur);
    const CX = 64, CY = 64;
    if (u >= 0.97) return { impact: 0, energy: 0, headX: CX, headY: CY };

    // @section role:crit_star | 锯齿过冲星爆与非对称十字长刺
    if (u < 0.52) {
      const su = u / 0.52;
      const sc = su < 0.16 ? outBack(su / 0.16, 2.5) : 1 - smooth(0.24, 1, su);
      const pts = [];
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * TAU + 0.18;
        const r = (i % 2 === 0 ? (i % 4 === 0 ? 34 : 24) : 10) * clamp(sc, 0, 1.25);
        pts.push([CX + Math.cos(a) * r, CY + Math.sin(a) * r]);
      }
      surf.poly(pts, (x, y) => {
        const d = Math.hypot(x - CX, y - CY);
        if (su >= 0.14 && su < 0.34 && d < 6) return 1; // crisp anime dark-core snap!
        return d < 12 ? 6 : d < 22 ? 5 : 4;
      });
      drawFlare8(surf, CX, CY, 44 * (1 - su), 1 - su, 0.18);
      drawSparkle(surf, CX, CY, 16 * (1 - su), 6, 5, 0.85 * (1 - su));
    }

    // @section role:flying_arcs | 断裂飞散的冲击残弧与物理碎屑
    if (u >= 0.04 && u < 0.78) {
      const au = (u - 0.04) / 0.74;
      const r = lerp(10, 52, outExpo(au));
      const fade = 1 - smooth(0.35, 1, au);
      const segs = 5;
      for (let s = 0; s < segs; s++) {
        const a0 = (s / segs) * TAU + 0.25 + au * 0.2;
        const span = lerp(0.85, 0.32, au);
        const steps = 18;
        for (let i = 0; i <= steps; i++) {
          const f = i / steps, a = a0 + f * span;
          const th = Math.sin(f * Math.PI) * lerp(4.2, 1.2, au);
          for (let w = 0; w < th; w += 0.7) {
            surf.dot(CX + Math.cos(a) * (r - w), CY + Math.sin(a) * (r - w), w < 1.3 ? 6 : 4, fade);
          }
        }
      }
    }

    const sim = stepDeterministic("card_impact_cross_burst_v28", () => makeCritSim(CX, CY), t);
    sim.bits.draw(surf);
    sim.ps.draw(surf);

    surf.addDarkRim(2);
    return { impact: u < 0.18 ? 1 : 0.25, energy: 1 - u, headX: CX, headY: CY };
  }
};
