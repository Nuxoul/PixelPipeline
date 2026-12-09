import { clamp, hash2 } from "../../../core/math.js";
import { P, SimParticles, createRng, drawSparkle, outExpo, smooth, stepDeterministic } from "../../../core/pixelfx-kit.js";

function makeShieldSim(hx, hy) {
  const R = createRng(1804);
  const ps = new SimParticles({ rng: R, ground: () => 104 });
  let t = 0, hit = false;
  return {
    ps,
    update(dt) {
      t += dt;
      if (!hit && t >= 0.05) {
        hit = true;
        for (let i = 0; i < 18; i++) {
          const a = R.range(-1.4, 1.4), sp = R.range(75, 210);
          ps.spawn(P.SPARK, hx, hy, Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.18, 0.45), 6, 1.1);
        }
      }
      ps.update(dt);
    }
  };
}

export const shieldBlockCard = {
  id: "card_shield_block",
  type: "body",
  name: "棱格能量护盾格挡",
  durationSec: 0.96,
  draw(surf, t) {
    const dur = 0.96, u = clamp(t / dur);
    const CX = 46, CY = 64, R = 42, HX = CX + R, HY = CY;
    if (u >= 0.97) return { impact: 0, energy: 0, headX: HX, headY: HY };

    const ripple = outExpo(clamp(t / 0.36)) * 68;
    const blinkOut = smooth(0.46, 0.94, u);

    // @section role:hex_dome | 菱形晶格半穹顶与扩散涟漪
    for (let y = CY - R - 2; y <= CY + R + 2; y++) {
      for (let x = CX + 4; x <= CX + R + 3; x++) {
        const dx = x - CX, dy = y - CY;
        const d = Math.hypot(dx, dy);
        if (d > R || d < R - 18) continue;
        const ang = Math.atan2(dy, dx);
        if (Math.abs(ang) > 1.32) continue;
        // Diamond lattice coordinates
        const cellX = Math.floor((x + y) / 9), cellY = Math.floor((x - y) / 9);
        const cellRand = hash2(cellX, cellY, 37);
        if (blinkOut > 0 && cellRand < blinkOut * 1.12) continue;
        const m1 = (((x + y) % 9) + 9) % 9, m2 = (((x - y) % 9) + 9) % 9;
        const onGrid = m1 === 0 || m2 === 0;
        const onRim = d >= R - 2.2;
        const distHit = Math.hypot(x - HX, y - HY);
        const onRipple = Math.abs(distHit - ripple) < 3.6 && t < 0.45;
        const flash = t < 0.08;
        if (onRim || onRipple) {
          surf.dot(x, y, flash || onRipple ? 6 : 5, 1 - blinkOut * 0.5);
        } else if (onGrid) {
          surf.dot(x, y, flash ? 6 : 4, (1 - blinkOut * 0.4) * 0.85);
        } else {
          surf.putSoft(x, y, flash ? 5 : 3, (flash ? 0.55 : 0.28) * (1 - blinkOut));
        }
      }
    }

    // @section role:deflect_sparks | 受击星芒与滑弹火花
    if (t < 0.32) {
      const sf = 1 - t / 0.32;
      drawSparkle(surf, HX, HY, 14 * sf, 6, 5, 0.85 * sf);
      surf.ring(HX, HY, 5 + 16 * outExpo(t / 0.32), 8 + 26 * outExpo(t / 0.32), 2 * sf, 6, 4, 2);
    }
    const sim = stepDeterministic("card_shield_block_v28", () => makeShieldSim(HX, HY), t);
    sim.ps.draw(surf);

    surf.addDarkRim(2);
    return { impact: t < 0.12 ? 0.95 : 0.3, energy: 1 - u, headX: HX, headY: HY };
  }
};
