import { clamp, fbm2, lerp } from "../../../core/math.js";
import { TAU, drawDitherLine, drawSparkle, drawTiltedBand, outBack, outExpo, smooth } from "../../../core/pixelfx-kit.js";

const GLYPHS = [
  ["010", "111", "010", "101"],
  ["111", "010", "010", "111"],
  ["101", "010", "111", "010"],
  ["010", "101", "101", "010"]
];

function drawGlyph(surf, idx, cx, cy, lv, alpha = 1) {
  const g = GLYPHS[idx % GLYPHS.length];
  for (let r = 0; r < g.length; r++) {
    for (let c = 0; c < g[r].length; c++) {
      if (g[r][c] === "1") surf.dot(cx + c - 1, cy + r - 2, lv, alpha);
    }
  }
}

export const magicCircleCardSample = {
  id: "card_magic_circle_sample",
  type: "body",
  name: "透视符文法阵咏唱",
  durationSec: 1.32,
  draw(surf, t) {
    const dur = 1.32, u = clamp(t / dur);
    const CX = 64, GND = 94, SY = 0.34, R1 = 44, R2 = 38, RI = 26, RR = 32;
    const FLASH = 0.56, BREAK = 0.94;
    if (u >= 0.97) return { impact: 0, energy: 0, headX: CX, headY: GND };

    const fade = 1 - smooth(BREAK, dur - 0.05, t);
    const hot = t >= FLASH && t < FLASH + 0.08;
    const drawProg = clamp(t / 0.26);
    const chaseAng = t > 0.26 && t < BREAK ? (t - 0.26) * 5.8 + (t - 0.26) ** 2 * 5 : null;

    // @section role:floor_circle | 自绘双层透视法阵、刻度与六芒星
    if (fade > 0.02) {
      const steps = 96;
      for (let i = 0; i < steps; i++) {
        const f = i / steps;
        if (f > drawProg) break;
        const g = -Math.PI * 0.5 + f * TAU;
        const isChase = chaseAng !== null && (Math.abs(Math.sin((g - chaseAng) * 0.5)) < 0.14 || Math.abs(Math.sin((g - chaseAng - Math.PI) * 0.5)) < 0.14);
        const lv = hot || isChase ? 6 : t > 0.36 ? 5 : 4;
        surf.dot(CX + Math.cos(g) * R1, GND + Math.sin(g) * R1 * SY, lv, fade);
        if (f <= clamp((t - 0.04) / 0.24)) surf.dot(CX + Math.cos(g) * R2, GND + Math.sin(g) * R2 * SY, hot ? 6 : 4, fade * 0.9);
        if (f <= clamp((t - 0.1) / 0.24)) surf.dot(CX + Math.cos(g) * RI, GND + Math.sin(g) * RI * SY, hot ? 6 : 3, fade * 0.9);
      }
      // Radial ticks between R2 and R1
      for (let j = 0; j < 24; j++) {
        if (j / 24 > drawProg) break;
        const g = (j / 24) * TAU;
        drawDitherLine(surf, CX + Math.cos(g) * R2, GND + Math.sin(g) * R2 * SY, CX + Math.cos(g) * R1, GND + Math.sin(g) * R1 * SY, hot ? 6 : 4, fade * 0.7);
      }
      // Inscribed hexagram drawn edge by edge
      if (t > 0.16) {
        const hp = clamp((t - 0.16) / 0.22);
        for (const baseA of [-Math.PI * 0.5, Math.PI * 0.5]) {
          for (let k = 0; k < 3; k++) {
            const ep = clamp(hp * 3 - k);
            if (ep <= 0) continue;
            const a0 = baseA + (k * TAU) / 3, a1 = baseA + ((k + 1) * TAU) / 3;
            const x0 = CX + Math.cos(a0) * RI, y0 = GND + Math.sin(a0) * RI * SY;
            const x1 = CX + Math.cos(a1) * RI, y1 = GND + Math.sin(a1) * RI * SY;
            drawDitherLine(surf, x0, y0, lerp(x0, x1, ep), lerp(y0, y1, ep), hot ? 6 : 5, fade);
          }
        }
      }
      surf.addLight(CX, GND, 40 * fade, 0.45 * fade);
    }

    // @section role:floating_runes | 8 枚逐一点亮弹浮的像素符文
    for (let k = 0; k < 8; k++) {
      const litT = 0.24 + k * 0.036;
      if (t < litT) continue;
      const g = -Math.PI * 0.5 + ((k + 0.5) * TAU) / 8 + t * 0.25;
      const age = t - litT;
      const rise = 4.5 * outBack(clamp(age / 0.12), 2.1) + Math.sin(t * 6 + k) * 0.8;
      const rx = CX + Math.cos(g) * RR, ry = GND + Math.sin(g) * RR * SY - rise - 2;
      const rf = 1 - smooth(BREAK + k * 0.025, dur - 0.04, t);
      if (rf <= 0.02) continue;
      drawGlyph(surf, k, rx, ry, age < 0.07 || hot ? 6 : 5, rf);
      if (age < 0.08) drawSparkle(surf, rx, ry, 5 * (1 - age / 0.08), 6, 4, 0.45);
      surf.addLight(rx, ry, 7, 0.28 * rf);
    }

    // @section role:cast_column | 爆发冲天奥术光柱与攀升光环
    if (t >= FLASH - 0.1 && t < dur - 0.04) {
      if (t < FLASH) {
        const a = clamp((t - (FLASH - 0.1)) / 0.1);
        const topY = lerp(GND, 14, outExpo(a));
        drawDitherLine(surf, CX, GND, CX, topY, 6, a);
        surf.addLight(CX, topY, 10, 0.55 * a);
      } else {
        const cu = t - FLASH;
        const brk = clamp((t - BREAK) / 0.3);
        const topY = Math.round(lerp(GND, 10, outExpo(clamp(cu / 0.09))));
        const w = t < BREAK ? 11 * (1 + 0.38 * Math.exp(-cu * 10)) : 11 * (1 - brk * 0.85);
        const cf = 1 - smooth(BREAK + 0.14, dur - 0.05, t);
        for (let y = GND; y >= topY; y--) {
          const h = GND - y;
          const ww = w * (1 + 0.48 * Math.exp(-h / 7));
          const pulse = (((h * 0.035 - cu * 3.5) % 1) + 1) % 1 < 0.1 ? 1 : 0;
          for (let x = Math.floor(CX - ww * 1.25); x <= Math.ceil(CX + ww * 1.25); x++) {
            if (brk > 0 && fbm2(x * 0.22, h * 0.12 - brk * 5, 61) < brk * 1.2 - 0.08) continue;
            const q = Math.abs(x - CX) / Math.max(0.8, ww);
            if (q > 1.22) continue;
            let lv = hot ? 6 : q < 0.25 ? 6 : q < 0.55 ? 5 : q < 0.84 ? 4 : 3;
            lv = Math.min(6, lv + pulse);
            surf.dot(x, y, lv, (q < 0.85 ? 1 : (1.22 - q) / 0.37) * cf);
          }
        }
        // Climbing concentric halos along the column
        for (let i = 0; i < 4; i++) {
          const hk = (cu - 0.04 - i * 0.1) / 0.42;
          if (hk <= 0 || hk >= 1) continue;
          drawTiltedBand(surf, CX, GND - 4 - outExpo(hk) * 76, w * 1.45 * (1 + hk * 0.3), 0.32, 2.2 * (1 - hk), (1 - hk) * cf, null, hk < 0.25);
        }
        surf.addLight(CX, GND - 28, 36 * cf, 0.55 * cf);
      }
    }

    surf.addDarkRim(2);
    return { impact: hot ? 1 : 0.35, energy: fade, headX: CX, headY: GND };
  }
};
