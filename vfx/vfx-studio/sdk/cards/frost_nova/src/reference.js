import { clamp, lerp } from "../../../core/math.js";
import { B, P, SimBits, SimParticles, TAU, createRng, drawCrystalSpike, drawSparkle, drawTiltedBand, outBack, outExpo, smooth, stepDeterministic } from "../../../core/pixelfx-kit.js";

function drawSnowflake(surf, cx, cy, L, spin, k) {
  if (L < 1) return;
  for (let i = 0; i < 6; i++) {
    const a = spin + (i * TAU) / 6, ca = Math.cos(a), sa = Math.sin(a);
    for (let d = 0; d <= L; d += 0.5) surf.dot(cx + ca * d, cy + sa * d, d < L * 0.45 ? 6 : 5, clamp(k + 0.2));
    if (L > 4) {
      for (const s of [-1, 1]) {
        const bx = cx + ca * L * 0.6, by = cy + sa * L * 0.6, ba = a + s * 0.9;
        for (let d = 0; d <= L * 0.36; d += 0.5) surf.dot(bx + Math.cos(ba) * d, by + Math.sin(ba) * d, 4, k);
      }
    }
  }
  surf.put(cx, cy, 6);
  surf.addLight(cx, cy, 10 + L * 2.4, 0.45 + 0.35 * k);
}

function makeFrostNovaSim(cx, gnd) {
  const R = createRng(4104);
  const ps = new SimParticles({ rng: R, ground: () => gnd });
  const bits = new SimBits({ ground: () => gnd });
  const CHARGE = 0.24, SPREAD = 0.34;
  const sites = [
    { dx: -12, h: 30, w: 11, lean: -5, back: false, t0: CHARGE + 0.04, ph: 0.1 },
    { dx: 12, h: 32, w: 11, lean: 6, back: false, t0: CHARGE + 0.05, ph: 0.4 },
    { dx: -26, h: 21, w: 9, lean: -7, back: true, t0: CHARGE + 0.11, ph: 0.2 },
    { dx: 26, h: 22, w: 9, lean: 7, back: true, t0: CHARGE + 0.12, ph: 0.6 },
    { dx: -40, h: 14, w: 7, lean: -6, back: false, t0: CHARGE + 0.19, ph: 0.3 },
    { dx: 40, h: 15, w: 7, lean: 6, back: false, t0: CHARGE + 0.2, ph: 0.8 },
    { dx: -50, h: 9, w: 5, lean: -4, back: true, t0: CHARGE + 0.26, ph: 0.5 },
    { dx: 50, h: 9, w: 5, lean: 4, back: true, t0: CHARGE + 0.27, ph: 0.9 }
  ].map(s => ({ ...s, up: false }));

  let t = 0, released = false;
  return {
    ps, bits, sites, CHARGE, SPREAD,
    update(dt) {
      t += dt;
      if (t < CHARGE - 0.03 && R.chance(0.75)) {
        const a = R.range(0, TAU), D = R.range(24, 48), life = R.range(0.14, 0.22);
        const v = (D * 3) / (Math.exp(3 * life) - 1);
        ps.spawn(P.STREAK, cx + Math.cos(a) * D, gnd - 22 + Math.sin(a) * D * 0.7, -Math.cos(a) * v, -Math.sin(a) * v * 0.7, life, 6, 1);
      }
      if (!released && t >= CHARGE) {
        released = true;
        for (let i = 0; i < 18; i++) {
          const a = R.range(-Math.PI, 0.1), sp = R.range(75, 200);
          bits.add({ kind: B.SHARD, x: cx + R.range(-4, 4), y: gnd - 18, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, g: 0.7, drag: 0.5, bounce: 0.3, life: R.range(0.55, 0.95), a: R.range(0, TAU), va: R.range(-18, 18), s: R.range(2, 3.6), lv: 6 });
        }
        for (let i = 0; i < 14; i++) {
          const a = R.range(-Math.PI, 0), sp = R.range(35, 125);
          ps.spawn(P.FLAKE, cx, gnd - 18, Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.7, 1.15), 6, R.range(0.8, 1.5));
        }
      }
      for (const s of sites) {
        if (!s.up && t >= s.t0) {
          s.up = true;
          for (let i = 0; i < 4; i++) {
            const a = -Math.PI * 0.5 + R.range(-1.2, 1.2), sp = R.range(50, 145);
            bits.add({ kind: B.SHARD, x: cx + s.dx, y: gnd - 2, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, g: 0.75, drag: 0.5, bounce: 0.3, life: R.range(0.45, 0.8), a: R.range(0, TAU), va: R.range(-15, 15), s: R.range(1.6, 3), lv: 5 });
          }
          ps.spawn(P.VAPOUR, cx + s.dx, gnd - 2, R.range(-24, 24), -R.range(4, 14), R.range(0.4, 0.7), 5, R.range(3, 5));
        }
      }
      if (t > CHARGE + 0.15 && t < 1.05 && R.chance(0.35)) {
        const s = R.pick(sites);
        if (s.up) ps.spawn(P.STAR, cx + s.dx + R.range(-3, 3), gnd - R.range(4, s.h * 0.85), 0, -4, R.range(0.22, 0.45), 6, R.range(1.1, 2.2));
      }
      ps.update(dt);
      bits.update(dt);
    }
  };
}

export const frostNovaCard = {
  id: "card_frost_nova",
  type: "body",
  name: "极寒冰环新星",
  durationSec: 1.38,
  draw(surf, t) {
    const dur = 1.38, u = clamp(t / dur);
    const CX = 64, GND = 100, CHARGE = 0.24, HOLD = 0.94, MELT = 0.38;
    if (u >= 0.97) return { impact: 0, energy: 0, headX: CX, headY: GND - 18 };

    const sim = stepDeterministic("card_frost_nova_v28", () => makeFrostNovaSim(CX, GND), t);
    sim.ps.draw(surf, "back");

    const meltU = smooth(HOLD, HOLD + MELT, t);
    const frontR = t < CHARGE ? 0 : 54 * outExpo(clamp((t - CHARGE) / 0.36));

    // @section role:frost_charge | 地面冰霜地毯与前后冰环
    if (t >= CHARGE) {
      const frostA = 1 - smooth(HOLD + 0.06, dur - 0.04, t);
      for (let x = Math.floor(CX - frontR); x <= Math.ceil(CX + frontR); x++) {
        const d = Math.abs(x - CX) / Math.max(1, frontR);
        surf.dot(x, GND, d > 0.85 ? 6 : 5, frostA * (1.1 - d * 0.6));
        surf.dot(x, GND + 1, 4, frostA * (0.9 - d * 0.6));
      }
      const ru = clamp((t - CHARGE) / 0.48);
      if (ru < 1) {
        drawTiltedBand(surf, CX, GND, frontR + 2, 0.24, lerp(5.5, 1.2, ru), 1 - ru, null, ru < 0.22);
      }
    }

    // @section role:crystal_rings | 三圈交错 3D 分面冰晶（带高光扫过与融化沉降）
    const drawCrystals = isBack => {
      for (const s of sim.sites) {
        if (!s.up || s.back !== isBack || meltU >= 0.99) continue;
        const g = outBack(clamp((t - s.t0) / 0.1), 2.3);
        const white = t < s.t0 + 0.04;
        const sw = (((t - s.t0) * 1.1 + s.ph * 2) % 1.4) / 0.45;
        drawCrystalSpike(surf, CX + s.dx, GND + (isBack ? -1 : 1), s.h * g * (1 - meltU), s.w * (1 - meltU * 0.25), s.lean * g * (1 - meltU), {
          white, glint: sw <= 1 ? sw : -1, dim: isBack
        });
      }
    };
    drawCrystals(true);
    drawCrystals(false);

    if (t < CHARGE) {
      const k = t / CHARGE;
      drawSnowflake(surf, CX, GND - 22, 3 + 10 * k, t * 5.2, k);
    } else if (t < CHARGE + 0.18) {
      const fu = (t - CHARGE) / 0.18;
      drawSparkle(surf, CX, GND - 22, 18 * (1 - fu), 6, 5, 0.85 * (1 - fu));
    }

    // @section role:ice_shards_snow | 碎冰碴、星芒与飘雪
    sim.bits.draw(surf);
    sim.ps.draw(surf, "front");

    surf.addDarkRim(2);
    return { impact: t >= CHARGE && t <= CHARGE + 0.16 ? 1 : 0.3, energy: 1 - meltU, headX: CX, headY: GND - 18 };
  }
};
