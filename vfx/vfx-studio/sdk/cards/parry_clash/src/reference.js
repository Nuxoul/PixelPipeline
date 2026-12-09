import { clamp, lerp } from "../../../core/math.js";
import { P, SimParticles, TAU, createRng, drawDitherLine, drawSparkle, outBack, outExpo, smooth, stepDeterministic } from "../../../core/pixelfx-kit.js";

function makeParrySim(cx, cy) {
  const R = createRng(2401);
  const ps = new SimParticles({ rng: R, ground: () => 104 });
  let t = 0, hit = false;
  return {
    ps,
    update(dt) {
      t += dt;
      if (!hit && t >= 0.02) {
        hit = true;
        for (let i = 0; i < 32; i++) {
          const a = -Math.PI * 0.5 + R.range(-1.15, 1.15), sp = R.range(95, 255);
          ps.spawn(P.SPARK, cx, cy, Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.24, 0.62), 6, 1.15);
        }
        for (let i = 0; i < 10; i++) {
          const a = R.range(0, TAU), sp = R.range(45, 120);
          ps.spawn(P.STAR, cx, cy, Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.22, 0.52), 5, R.range(1.1, 2.0));
        }
      }
      ps.update(dt);
    }
  };
}

export const parryClashCard = {
  id: "card_parry_clash",
  type: "body",
  name: "格挡弹反金芒",
  durationSec: 0.9,
  draw(surf, t) {
    const dur = 0.9, u = clamp(t / dur);
    const CX = 64, CY = 60;
    if (u >= 0.97) return { impact: 0, energy: 0, headX: CX, headY: CY };

    // @section role:parry_flash | X 交刃闪光、4 向大星芒与断裂冲击环
    if (u < 0.34) {
      const xu = u / 0.34, xf = 1 - smooth(0.3, 1, xu);
      const L = 42 * outBack(clamp(xu / 0.18), 1.6) * xf;
      for (const ang of [-0.72, 0.72]) {
        const dx = Math.cos(ang) * L, dy = Math.sin(ang) * L;
        drawDitherLine(surf, CX - dx, CY - dy, CX + dx, CY + dy, q => (Math.abs(q - 0.5) < 0.25 ? 6 : 5), xf);
        drawDitherLine(surf, CX - dx, CY - dy + 1, CX + dx, CY + dy + 1, 4, xf * 0.8);
      }
    }
    if (u < 0.5) {
      const su = u / 0.5;
      const arm = 24 * outBack(clamp(su / 0.14), 1.8) * (1 - su);
      drawSparkle(surf, CX, CY, arm, 6, 5, 0.9 * (1 - su));
    }
    if (u < 0.65) {
      const ru = u / 0.65;
      const r = lerp(8, 48, outExpo(ru));
      const fade = 1 - smooth(0.35, 1, ru);
      for (let s = 0; s < 4; s++) {
        const a0 = s * (Math.PI * 0.5) + 0.35, span = lerp(0.95, 0.35, ru);
        for (let i = 0; i <= 16; i++) {
          const f = i / 16, a = a0 + f * span;
          surf.dot(CX + Math.cos(a) * r, CY + Math.sin(a) * r, f > 0.25 && f < 0.75 ? 6 : 4, fade);
          surf.dot(CX + Math.cos(a) * (r - 1.5), CY + Math.sin(a) * (r - 1.5), 4, fade * 0.85);
        }
      }
    }

    // @section role:gold_sparks | 扇形喷涌并弹地的炽金火花
    const sim = stepDeterministic("card_parry_clash_v28", () => makeParrySim(CX, CY), t);
    sim.ps.draw(surf);

    surf.addDarkRim(2);
    return { impact: u < 0.14 ? 1 : 0.2, energy: 1 - u, headX: CX, headY: CY };
  }
};
