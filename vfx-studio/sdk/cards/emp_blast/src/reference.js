import { clamp, hash2, lerp } from "../../../core/math.js";
import { B, P, SimBits, SimParticles, TAU, createRng, drawBolt, drawTiltedBand, generateBolt, outExpo, smooth, stepDeterministic } from "../../../core/pixelfx-kit.js";

function makeEmpSim(cx, gnd) {
  const R = createRng(8607);
  const ps = new SimParticles({ rng: R, ground: () => gnd });
  const bits = new SimBits({ ground: () => gnd });
  let t = 0, popped = false, broke = false;
  return {
    ps, bits,
    update(dt) {
      t += dt;
      if (t < 0.2 && R.chance(0.65)) {
        const a = R.range(-Math.PI, 0), D = R.range(16, 38), life = 0.14;
        const v = (D * 3) / (Math.exp(3 * life) - 1);
        ps.spawn(P.STREAK, cx + Math.cos(a) * D, gnd - 6 + Math.sin(a) * D * 0.7, -Math.cos(a) * v, -Math.sin(a) * v * 0.7, life, 6, 1);
      }
      if (!popped && t >= 0.22) {
        popped = true;
        for (let i = 0; i < 18; i++) {
          const a = R.range(-Math.PI, 0), sp = R.range(60, 170);
          ps.spawn(P.MOTE, cx, gnd - 6, Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.24, 0.55), R.pick([6, 5]), 0.9);
        }
      }
      if (!broke && t >= 0.88) {
        broke = true;
        // Short-out falling dead glitch pixels along the collapsing dome rim
        for (let i = 0; i < 24; i++) {
          const a = R.range(-Math.PI, 0), r = R.range(24, 46);
          bits.add({ kind: B.CHUNK, x: cx + Math.cos(a) * r, y: gnd + Math.sin(a) * r, vx: R.range(-25, 25), vy: R.range(-20, 20), g: 0.7, drag: 0.5, bounce: 0.25, life: R.range(0.28, 0.5), a: 0, va: 0, s: R.range(1.2, 2.2), lv: R.pick([6, 5, 4]) });
        }
      }
      ps.update(dt);
      bits.update(dt);
    }
  };
}

export const empBlastCard = {
  id: "card_emp_blast",
  type: "body",
  name: "电磁脉冲扫描穹爆",
  durationSec: 1.32,
  draw(surf, t) {
    const dur = 1.32, u = clamp(t / dur), POP = 0.22, STROBE = 0.72, BREAK = 0.88;
    const CX = 64, GND = 96;
    if (u >= 0.97) return { impact: 0, energy: 0, headX: CX, headY: GND - 20 };

    const slot = Math.floor(t * 24);
    const R = createRng(8623 + slot * 47);

    // @section role:emp_arcs | 前摇闪烁电磁核 + 爆燃辐射电弧
    if (t < POP) {
      const k = t / POP;
      const tick = Math.sin(TAU * (3 * t + 14 * t * t)) > 0;
      const cr = 1.8 + 3.2 * k * k;
      surf.disk(CX, GND - 6, cr + 1.2, 4);
      surf.disk(CX, GND - 6, cr, tick ? 6 : 5);
      for (let i = 0; i < 3; i++) {
        const a = R.range(-Math.PI, 0), len = cr + R.range(4, 10) * k;
        const pts = generateBolt(R, CX, GND - 6, CX + Math.cos(a) * len, GND - 6 + Math.sin(a) * len, { jag: 0.38, depth: 2 });
        drawBolt(surf, pts, 1.2, 6, 4, 0.9, 0.2);
      }
      surf.addLight(CX, GND - 6, 18 * k + 6, 0.6);
    } else {
      const age = t - POP;
      const rad = 46 * (0.14 + 0.86 * outExpo(clamp(age / 0.24)));
      const cutOut = t > STROBE && t < BREAK && hash2(slot, 13, 86) < 0.25 + 0.5 * ((t - STROBE) / (BREAK - STROBE));

      // @section role:emp_dome | 滚动扫描线玻璃穹顶与故障横向行撕裂
      if (t < BREAK && !cutOut) {
        const roll = age * 36;
        const tears = new Map();
        const tearCount = t > STROBE ? 5 : 2;
        for (let i = 0; i < tearCount; i++) {
          const ty = Math.floor(GND - hash2(slot, i, 91) * rad);
          const shift = (hash2(slot, i, 97) < 0.5 ? -1 : 1) * (2 + Math.floor(hash2(slot, i, 101) * 5));
          tears.set(ty, shift);
        }
        for (let y = Math.max(4, Math.floor(GND - rad)); y <= GND; y++) {
          const shift = tears.get(y) ?? 0;
          const scan = (((y - roll) % 4) + 4) % 4 < 1;
          const band = (((y - roll * 0.5) % 18) + 18) % 18 < 4;
          for (let x = Math.max(4, Math.floor(CX - rad - 3)); x <= Math.min(123, Math.ceil(CX + rad + 3)); x++) {
            const sx = x - shift, d = Math.hypot(sx - CX, y - GND) / rad;
            if (d > 1) continue;
            const rim = Math.pow(d, 5);
            if (d > 0.945) surf.put(x, y, shift ? 6 : 5);
            else if (shift) surf.put(x, y, (x & 1) ? 6 : 5);
            else surf.putSoft(x, y, scan && band ? 6 : scan ? 5 : 3, 0.08 + 0.42 * rim + (scan ? 0.16 + 0.22 * rim : 0) + (band ? 0.14 : 0));
          }
        }
        drawTiltedBand(surf, CX, GND, rad, 0.2, 2.2, 0.9, null, age < 0.12);
        // Crawling surface arcs across dome
        for (let i = 0; i < 3; i++) {
          const a0 = R.range(-Math.PI + 0.2, -0.2), a1 = a0 + R.range(-0.6, 0.6);
          const pts = generateBolt(R, CX + Math.cos(a0) * rad, GND + Math.sin(a0) * rad, CX + Math.cos(a1) * rad, GND + Math.sin(a1) * rad, { jag: 0.25, depth: 3 });
          drawBolt(surf, pts, 1.3, 6, 4, 0.85, 0.2);
        }
      }

      // Initial discharge radial star bolts
      if (age < 0.24) {
        const bf = 1 - age / 0.24;
        for (let i = 0; i < 7; i++) {
          const a = -Math.PI + (i / 6) * Math.PI + R.range(-0.12, 0.12);
          const L = R.range(24, 42) * bf;
          const pts = generateBolt(R, CX, GND - 6, CX + Math.cos(a) * L, Math.min(GND - 1, GND - 6 + Math.sin(a) * L), { jag: 0.26, depth: 3 });
          drawBolt(surf, pts, 2.2 * bf, 6, 4, bf, 0.35 * bf);
        }
        surf.addLight(CX, GND - 8, 44 * bf, 0.85 * bf);
      }
    }

    const sim = stepDeterministic("card_emp_blast_v28", () => makeEmpSim(CX, GND), t);
    sim.bits.draw(surf);
    sim.ps.draw(surf);

    surf.addDarkRim(2);
    return { impact: t >= POP && t <= POP + 0.14 ? 1 : 0.3, energy: 1 - u, headX: CX, headY: GND - 18 };
  }
};
