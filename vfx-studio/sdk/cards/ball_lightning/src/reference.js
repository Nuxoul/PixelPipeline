import { TAU, createRng, cycle, drawBolt, drawSparkle, generateBolt } from "../../../core/pixelfx-kit.js";

export const ballLightningCard = {
  id: "card_ball_lightning",
  type: "body",
  name: "游走球形雷球",
  durationSec: 1.4,
  draw(surf, t) {
    const dur = 1.4, ph = (t % dur) / dur;
    const posAt = p => [64 + Math.sin(p * TAU) * 26, 62 + Math.sin(p * TAU * 2) * 16];
    const [bx, by] = posAt(ph);
    const GND = 104;
    const slot = Math.floor(t * 24);
    const R = createRng(3407 + slot * 43);

    // @section role:orb_wake | 漂浮光屑尾迹
    for (let k = 1; k <= 8; k++) {
      const pp = (((ph - k * 0.03) % 1) + 1) % 1;
      const [wx, wy] = posAt(pp);
      const a = 1 - k / 9;
      surf.dot(wx + R.range(-2, 2), wy + R.range(-2, 2), k < 4 ? 5 : 3, a * 0.7);
    }
    cycle(t, dur, 18, 3433, 0.45, (age, L, rng) => {
      const k = age / L;
      const birthPh = (((ph - age / dur) % 1) + 1) % 1;
      const [ox, oy] = posAt(birthPh);
      const a = rng.range(0, TAU), dist = k * rng.range(10, 22);
      surf.dot(ox + Math.cos(a) * dist, oy + Math.sin(a) * dist, k < 0.4 ? 6 : 4, 1 - k);
    });

    // @section role:orb_core | 沸腾雷球核与表层游走电弧
    const r = 12 + Math.sin(ph * TAU * 6) * 1.4;
    surf.disk(bx, by, r + 2, 3);
    surf.disk(bx, by, r, 5);
    surf.disk(bx, by, r * 0.62, 6);
    surf.ring(bx, by, r + 4, r + 4, 1.2, 5, 3, 2);

    for (let i = 0; i < 6; i++) {
      const a = R.range(0, TAU), len = r + R.range(8, 22);
      const pts = generateBolt(R, bx + Math.cos(a) * (r * 0.6), by + Math.sin(a) * (r * 0.6), bx + Math.cos(a) * len, by + Math.sin(a) * len, { jag: 0.34, depth: 3 });
      drawBolt(surf, pts, 1.5, 6, 4, 0.92, 0.25);
    }

    // Ground zap when dipping low
    if (by > 72) {
      const zPts = generateBolt(R, bx, by + r * 0.6, bx + R.range(-6, 6), GND, { jag: 0.28, depth: 3 });
      drawBolt(surf, zPts, 2.2, 6, 4, 1, 0.4);
      drawSparkle(surf, zPts[zPts.length - 1][0], GND - 1, 7, 6, 4, 0.5);
    }

    surf.addLight(bx, by, 34, 0.72);
    surf.addDarkRim(2);
    return { impact: by > 72 ? 0.85 : 0.45, energy: 0.9, headX: bx, headY: by };
  }
};
