import { clamp, fbm2, lerp } from "../../../core/math.js";
import { B, P, PF, SimBits, SimParticles, TAU, createRng, drawDitherLine, drawTiltedBand, inQuad, outExpo, smooth, stepDeterministic } from "../../../core/pixelfx-kit.js";

function makePillarSim(cx, gnd) {
  const R = createRng(1205);
  const ps = new SimParticles({ rng: R, ground: () => gnd });
  const bits = new SimBits({ ground: () => gnd });
  const cracks = [];
  for (let i = 0; i < 8; i++) {
    let a = (i / 8) * TAU + R.range(-0.22, 0.22), x = cx, y = gnd;
    const pts = [[x, y]];
    const len = R.range(18, 38);
    for (let d = 0; d < len; d += 3) {
      a += R.range(-0.45, 0.45);
      x += Math.cos(a) * 3;
      y += Math.sin(a) * 1.1;
      pts.push([x, y]);
    }
    cracks.push({ pts, t0: R.range(0, 0.1) });
  }
  let t = 0, erupted = false;
  return {
    ps, bits, cracks,
    update(dt) {
      t += dt;
      if (t < 0.26 && R.chance(0.55)) {
        ps.spawn(P.FIRE, cx + R.range(-12, 12), gnd - 2, R.range(-10, 10), -R.range(24, 52), R.range(0.14, 0.28), 5, R.range(1.6, 2.8));
      }
      if (!erupted && t >= 0.26) {
        erupted = true;
        for (let i = 0; i < 28; i++) {
          const a = -Math.PI * 0.5 + R.range(-1.05, 1.05), sp = R.range(90, 230);
          ps.spawn(P.SPARK, cx + R.range(-6, 6), gnd - 2, Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.24, 0.6), 6, 1.1);
        }
        for (let i = 0; i < 10; i++) {
          bits.add({ kind: B.CHUNK, x: cx + R.range(-8, 8), y: gnd - 2, vx: R.range(-85, 85), vy: -R.range(110, 240), g: 0.9, drag: 0.35, bounce: 0.32, life: R.range(0.65, 1.05), a: R.range(0, TAU), va: R.range(-14, 14), s: R.range(1.6, 2.8), lv: 4 });
        }
        for (let i = 0; i < 10; i++) {
          const s = R.sign();
          ps.spawn(P.SMOKE, cx + s * R.range(4, 14), gnd - 3, s * R.range(36, 92), -R.range(4, 18), R.range(0.55, 0.95), 3, R.range(4.5, 7.5), 0, PF.BIG);
        }
      }
      if (t >= 0.26 && t < 0.88 && R.chance(0.85)) {
        const s = R.sign(), y = gnd - R.range(8, 84);
        ps.spawn(P.FIRE, cx + s * R.range(9, 17), y, s * R.range(14, 38), -R.range(28, 66), R.range(0.22, 0.42), 5, R.range(2.2, 4.2), 0, PF.SMOKES);
        if (R.chance(0.45)) ps.spawn(P.EMBER, cx + R.range(-16, 16), y, R.range(-22, 22), -R.range(32, 74), R.range(0.4, 0.72), 6, 1.3);
      }
      if (t >= 0.8 && t < 1.05 && R.chance(0.65)) {
        ps.spawn(P.SMOKE, cx + R.range(-14, 14), gnd - R.range(10, 74), R.range(-14, 14), -R.range(12, 30), R.range(0.45, 0.7), 3, R.range(4, 7.2), 0, PF.BIG);
      }
      ps.update(dt);
      bits.update(dt);
    }
  };
}

export const flamePillarCard = {
  id: "card_flame_pillar",
  type: "body",
  name: "炼狱烈焰光柱",
  durationSec: 1.3,
  draw(surf, t) {
    const dur = 1.3, u = clamp(t / dur);
    const CX = 64, GND = 104, ERUPT = 0.26, FALL = 0.84, GONE = 1.04;
    if (u >= 0.97) return { impact: 0, energy: 0, headX: CX, headY: 48 };

    const sim = stepDeterministic("card_flame_pillar_v28", () => makePillarSim(CX, GND), t);
    sim.ps.draw(surf, "back");

    // @section role:floor_cracks | 炽热分支地裂与冲击气环
    const heat = smooth(0, ERUPT, t) * (1 - smooth(GONE - 0.1, dur - 0.06, t));
    if (heat > 0.02) {
      for (const c of sim.cracks) {
        const n = Math.floor(c.pts.length * clamp((t - c.t0) / 0.2));
        for (let i = 1; i < n; i++) {
          const hot = heat * (1 - 0.4 * (i / c.pts.length));
          const lv = hot > 0.72 ? 6 : hot > 0.42 ? 5 : hot > 0.2 ? 3 : 2;
          drawDitherLine(surf, c.pts[i - 1][0], c.pts[i - 1][1], c.pts[i][0], c.pts[i][1], lv, clamp(hot * 1.4));
        }
      }
      surf.addLight(CX, GND, 36 * heat, 0.55 * heat);
    }
    if (t >= ERUPT && t < ERUPT + 0.42) {
      const ru = clamp((t - ERUPT) / 0.42);
      drawTiltedBand(surf, CX, GND, lerp(10, 48, outExpo(ru)), 0.28, lerp(5.5, 1, ru), 1 - ru, null, ru < 0.2);
    }

    // @section role:fire_column | 咆哮白热烈焰柱体
    const h = t < ERUPT ? 0
      : t < ERUPT + 0.1 ? 92 * outExpo((t - ERUPT) / 0.1)
      : t < FALL ? 92
      : 92 * (1 - inQuad(clamp((t - FALL) / (GONE - FALL))));
    const w0 = t < ERUPT ? 0
      : t < FALL ? 13 * (1 + 0.42 * Math.exp(-(t - ERUPT) * 9))
      : 13 * (1 - smooth(FALL, GONE, t));

    if (h > 2 && w0 > 0.5) {
      const yTop = Math.max(8, Math.round(GND - h));
      for (let y = GND; y >= yTop; y--) {
        const v = (GND - y) / Math.max(1, h);
        const foot = 1 + 0.65 * Math.pow(Math.max(0, 1 - (GND - y) / 14), 2);
        const top = 1 - smooth(0.8, 1, v) * 0.68;
        const nL = fbm2(y * 0.08 + t * 5, 11, 21), nR = fbm2(y * 0.08 + t * 5, 29, 21);
        const wl = w0 * foot * top * (0.72 + nL * 0.72);
        const wr = w0 * foot * top * (0.72 + nR * 0.72);
        const cxRow = CX + (nL - 0.5) * 4 * v;
        const pulse = ((((GND - y) * 0.045 - t * 4.2) % 1) + 1) % 1 < 0.12 ? 1 : 0;
        for (let x = Math.floor(cxRow - wl); x <= Math.ceil(cxRow + wr); x++) {
          const dx = x - cxRow;
          const q = Math.abs(dx) / Math.max(0.8, dx < 0 ? wl : wr);
          if (q > 1) continue;
          let lv = q < 0.24 ? 6 : q < 0.52 ? 5 : q < 0.76 ? 4 : q < 0.9 ? 3 : 2;
          lv = Math.min(6, lv + pulse);
          surf.dot(x, y, lv, q > 0.88 ? 0.75 : 1, 0, -1.2);
        }
        if (y % 14 === 0) surf.addLight(cxRow, y, w0 * 2.2 + 8, 0.32 * clamp(w0 / 13));
      }
    }

    // @section role:pillar_smoke_debris | 飞溅碎石、火星与外溢焰团
    sim.bits.draw(surf);
    sim.ps.draw(surf, "front");

    surf.addDarkRim(2);
    return { impact: t >= ERUPT && t <= ERUPT + 0.2 ? 1 : 0.45, energy: 1 - u, headX: CX, headY: GND - h * 0.5 };
  }
};
