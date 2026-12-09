import { clamp, lerp } from "../../../core/math.js";
import { P, SimParticles, createRng, drawDitherLine, drawSparkle, drawTiltedBand, inQuad, outExpo, stepDeterministic } from "../../../core/pixelfx-kit.js";

const STARS = [
  { tx: 34, ty: 94, t0: 0.0, hit: 0.24 },
  { tx: 88, ty: 90, t0: 0.12, hit: 0.36 },
  { tx: 62, ty: 100, t0: 0.24, hit: 0.48 },
  { tx: 102, ty: 96, t0: 0.36, hit: 0.6 },
  { tx: 46, ty: 98, t0: 0.48, hit: 0.72 }
];

function makeStarFallSim() {
  const R = createRng(5503);
  const ps = new SimParticles({ rng: R, ground: () => 104 });
  let t = 0, mask = 0;
  return {
    ps,
    update(dt) {
      t += dt;
      STARS.forEach((s, idx) => {
        if (!(mask & (1 << idx)) && t >= s.hit) {
          mask |= (1 << idx);
          for (let i = 0; i < 12; i++) {
            const a = -Math.PI * 0.5 + R.range(-1.3, 1.3), sp = R.range(70, 195);
            ps.spawn(i % 3 === 0 ? P.STAR : P.SPARK, s.tx, s.ty - 2, Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.22, 0.52), 6, R.range(0.9, 1.6));
          }
        }
      });
      ps.update(dt);
    }
  };
}

export const starFallCard = {
  id: "card_star_fall",
  type: "body",
  name: "群星陨落天罚",
  durationSec: 1.24,
  draw(surf, t) {
    const dur = 1.24, u = clamp(t / dur);
    if (u >= 0.97) return { impact: 0, energy: 0, headX: 64, headY: 96 };

    let anyHit = false;
    // @section role:falling_stars | 错峰斜掠流星与星辉长尾
    for (const s of STARS) {
      const sx0 = s.tx - 34, sy0 = 8;
      if (t >= s.t0 && t < s.hit) {
        const k = inQuad(clamp((t - s.t0) / (s.hit - s.t0)));
        const px = lerp(sx0, s.tx, k), py = lerp(sy0, s.ty, k);
        const tk = Math.max(0, k - 0.36);
        const tx = lerp(sx0, s.tx, tk), ty = lerp(sy0, s.ty, tk);
        surf.quadRibbon([tx, ty], [(tx + px) * 0.5, (ty + py) * 0.5], [px, py], 0.5, 2.8, 4.4, 2, 4, 6);
        drawDitherLine(surf, tx - 4, ty - 8, px, py, q => (q > 0.65 ? 6 : 4), 0.9);
        drawSparkle(surf, px, py, 6.5, 6, 5, 0.6);
      }
      // @section role:star_impacts | 落星白闪星爆与地面扩张星环
      if (t >= s.hit && t < s.hit + 0.48) {
        const iu = (t - s.hit) / 0.48;
        if (iu < 0.25) anyHit = true;
        drawTiltedBand(surf, s.tx, s.ty, lerp(5, 30, outExpo(iu)), 0.32, lerp(3.4, 0.8, iu), 1 - iu, null, iu < 0.22);
        if (iu < 0.42) {
          drawSparkle(surf, s.tx, s.ty - 2, 14 * (1 - iu / 0.42), 6, 5, 0.8 * (1 - iu / 0.42));
        }
      }
    }

    const sim = stepDeterministic("card_star_fall_v28", makeStarFallSim, t);
    sim.ps.draw(surf);

    surf.addDarkRim(2);
    return { impact: anyHit ? 0.95 : 0.3, energy: 1 - u, headX: 64, headY: 96 };
  }
};
