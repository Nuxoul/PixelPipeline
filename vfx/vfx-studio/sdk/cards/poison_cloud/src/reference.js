import { clamp, lerp } from "../../../core/math.js";
import { TAU, cycle } from "../../../core/pixelfx-kit.js";

export const poisonCloudCard = {
  id: "card_poison_cloud",
  type: "body",
  name: "剧毒瘴雾蔓延",
  durationSec: 1.5,
  draw(surf, t) {
    const dur = 1.5, ph = (t % dur) / dur;
    const CX = 64, GND = 96;

    // @section role:miasma_body | 分层半透明贴地毒瘴与内透酸绿荧光
    cycle(t, dur, 24, 8503, r => r.range(0.75, 1.3), (age, L, rng) => {
      const k = age / L;
      const side = rng.sign();
      const x = CX + side * lerp(rng.range(2, 16), rng.range(28, 52), k);
      const y = GND - 5 - Math.sin(k * Math.PI) * rng.range(6, 22) + Math.sin(k * 5 + rng.next() * 6) * 3;
      const rad = rng.range(9, 16) * (0.65 + 0.55 * Math.sin(k * Math.PI));
      const a = Math.sin(k * Math.PI) * 0.62;
      surf.softDisc(x, y, rad, 2, a * 0.72);
      surf.softDisc(x - rad * 0.1, y - rad * 0.12, rad * 0.68, 4, a * 0.68);
      if (k < 0.55) surf.softDisc(x, y - rad * 0.16, rad * 0.36, 5, a * 0.55);
      // Crisp pixel curling outline flecks along upper crest
      if (rad > 10 && k > 0.18 && k < 0.78) {
        const ang = -Math.PI * 0.5 + Math.sin(k * 6 + rng.next() * 4) * 0.7;
        surf.dot(x + Math.cos(ang) * rad * 0.85, y + Math.sin(ang) * rad * 0.85, 5, a);
      }
    });

    // @section role:toxic_bubbles | 扭曲升腾毒气丝带与鼓起爆破毒泡
    for (let i = 0; i < 4; i++) {
      const bx = CX + (i - 1.5) * 22;
      const p = (ph + i * 0.25) % 1;
      const h = 34 * Math.sin(p * Math.PI);
      for (let d = 0; d < h; d += 1.2) {
        const v = d / Math.max(1, h);
        const rx = bx + Math.sin(v * 6 - ph * TAU * 2 + i) * (4 + v * 5);
        const ry = GND - 12 - d;
        surf.dot(rx, ry, v < 0.45 ? 5 : 4, (1 - v) * Math.sin(p * Math.PI) * 0.85);
      }
    }

    cycle(t, dur, 10, 8519, r => r.range(0.55, 0.95), (age, L, rng) => {
      const k = age / L;
      const bx = CX + rng.range(-38, 38) + Math.sin(k * 6) * 2.5;
      const by = GND - 8 - k * rng.range(24, 48);
      const r = lerp(1.6, rng.range(3.2, 4.8), clamp(k / 0.8));
      if (k < 0.84) {
        surf.ring(bx, by, r, r, 1.0, 5, 4, 2);
        surf.put(bx - r * 0.4, by - r * 0.4, 6);
      } else {
        // Bubble pop ring flecks
        for (let j = 0; j < 6; j++) {
          const a = (j / 6) * TAU;
          surf.dot(bx + Math.cos(a) * (r + 2.5), by + Math.sin(a) * (r + 2.5), 6, (1 - k) * 5);
        }
      }
    });

    surf.addLight(CX, GND - 8, 44, 0.45);
    surf.addDarkRim(2);
    return { impact: 0.35, energy: 0.85, headX: CX, headY: GND - 14 };
  }
};
