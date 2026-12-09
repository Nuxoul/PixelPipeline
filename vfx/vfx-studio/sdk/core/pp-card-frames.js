/**
 * PixelPipeline: the looping picture of a reference card. Built-in cards are drawn by the page; cards from outside by the guarded process (ai/pp-sandbox/), with the same code.
 *   cardFrames(sample, rgb, count)   sample: { draw(surf, t), durationSec } → [rgba 128×128]
 */
import { IndexSurface } from "./index-surface.js";
import { composeSurface } from "./compositor.js";

export const CARD_SIZE = 128;
export function cardFrames(sample, rgb, count = 26) {
  const S = CARD_SIZE, dur = Number(sample?.durationSec) > 0.12 ? Math.min(60, Number(sample.durationSec)) : 1, all = [];
  for (let f = 0; f < count; f++) {
    const surf = new IndexSurface(S, S), front = new Uint8ClampedArray(S * S * 4), back = new Uint8ClampedArray(S * S * 4);
    try { sample.draw(surf, (0.02 + (f / Math.max(1, count - 1)) * 0.94) * dur); } catch { /* what it drew until then */ }
    composeSurface(surf, [rgb], front, back, 0.92);
    for (let i = 0; i < back.length; i += 4) if (front[i + 3] > 0) { back[i] = front[i]; back[i + 1] = front[i + 1]; back[i + 2] = front[i + 2]; back[i + 3] = front[i + 3]; }
    all.push(back);
  }
  const seen = all.filter(p => { for (let i = 3; i < p.length; i += 16) if (p[i] > 10) return true; return false; });
  return seen.length >= 4 ? seen : all;
}
