/**
 * A small made-up figure (side view, facing right) taken apart: its standing picture and a fake "AI" parts sheet of it.
 * Used by mock-ai.mjs (answers the parts-sheet prompt with it) and rig-routes.test.mjs. Not a test itself.
 */
import { PART_SPEC, PARTS_GRID } from "../shared/parts.js";

const COL = {
  H: [120, 70, 40], S: [236, 196, 160], E: [30, 30, 40], B: [40, 110, 200], L: [90, 160, 235], Y: [230, 200, 60],
  C: [190, 40, 50], D: [130, 25, 35], A: [200, 200, 215], a: [150, 150, 170], P: [70, 60, 90], p: [100, 90, 130], O: [110, 70, 40]
};
const ARM_UPPER = [".AA.", ...Array(7).fill("AAAa"), ".AA."];
const ARM_LOWER = [".AA.", ...Array(5).fill("AAAa"), "SSSS", "SSSS", ".SS."];
const LEG_UPPER = [".PPP.", ...Array(9).fill("PPPPp"), ".PPP."];
const LEG_LOWER = [".PPP...", "PPPPp..", "PPPPp..", "PPPPp..", "OOOOO..", "OOOOO..", "OOOOOO.", "OOOOOOO", "OOOOOOO"];

function draw(map, dark = 1) {
  const h = map.length, w = map[0].length, rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = COL[map[y][x]];
    if (c) rgba.set([...c.map(v => Math.round(v * dark)), 255], (y * w + x) * 4);
  }
  return { rgba, w, h };
}

/** id → { rgba, w, h } */
export const FIGURE = {
  head: draw(["..HHHHH...", ".HHHHHHHH.", "HHHHHHHHH.", "HHHSSSSSS.", "HHSSSSSESS", "HHSSSSSSSS", "HHSSSSSSS.", ".HSSSSSS..", "..SSSSS...", "..SSSS...."]),
  torso: draw([".BBBBBB.", "BBBBBBBB", ...Array(6).fill("BBBBBBLB"), "BBBBBBBB", "YYYYYYYY", "YYYYYYYY", "BBBBBBBB", ".BBBBBB."]),
  cape: draw([".CCCC.", ...Array(18).fill("DCCCCC"), ".DCCC."]),
  arm_front_upper: draw(ARM_UPPER), arm_front_lower: draw(ARM_LOWER), arm_back_upper: draw(ARM_UPPER, 0.7), arm_back_lower: draw(ARM_LOWER, 0.7),
  leg_front_upper: draw(LEG_UPPER), leg_front_lower: draw(LEG_LOWER), leg_back_upper: draw(LEG_UPPER, 0.7), leg_back_lower: draw(LEG_LOWER, 0.7)
};
/** where each part's top-left corner is when it stands */
const STAND = {
  cape: [3, 10], arm_back_upper: [8, 9], arm_back_lower: [8, 13], leg_back_upper: [8, 19], leg_back_lower: [8, 25],
  torso: [6, 9], leg_front_upper: [7, 19], leg_front_lower: [7, 25], head: [6, 0], arm_front_upper: [10, 9], arm_front_lower: [10, 13]
};

function paste(dst, W, p, ox, oy) {
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
    const s = (y * p.w + x) * 4;
    if (p.rgba[s + 3]) dst.set(p.rgba.subarray(s, s + 4), ((oy + y) * W + ox + x) * 4);
  }
}

/** the figure standing, with empty space around it like the saved direction pictures: { rgba, w, h } (feet row 36) */
export function standingPicture() {
  const w = 28, h = 38, rgba = new Uint8ClampedArray(w * h * 4);
  for (const id of Object.keys(STAND).sort((a, b) => PART_SPEC[a].z - PART_SPEC[b].z)) paste(rgba, w, FIGURE[id], STAND[id][0] + 2, STAND[id][1] + 3);
  return { rgba, w, h };
}

/** the parts sheet as an AI would return it: big uneven pixels with colour noise, transparent background: { rgba, w, h } */
export function partsSheet(seed = 1, pitch = 9.3) {
  const r = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const { cols, rows, cells } = PARTS_GRID, cw = 18, ch = 29, sw = cols * cw, sh = rows * ch;
  const small = new Uint8ClampedArray(sw * sh * 4);
  cells.forEach((id, k) => {
    if (!id) return;
    const p = FIGURE[id], off = n => Math.floor(n / 2) + Math.floor(r() * 3) - 1;
    paste(small, sw, p, (k % cols) * cw + off(cw - p.w), Math.floor(k / cols) * ch + off(ch - p.h));
  });
  const w = Math.round(sw * pitch), h = Math.round(sh * pitch), rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const s = (Math.min(sh - 1, Math.floor(y / pitch)) * sw + Math.min(sw - 1, Math.floor(x / pitch))) * 4, d = (y * w + x) * 4;
    if (!small[s + 3]) continue;
    for (let k = 0; k < 3; k++) rgba[d + k] = small[s + k] + (r() - 0.5) * 12;
    rgba[d + 3] = 255;
  }
  return { rgba, w, h };
}
