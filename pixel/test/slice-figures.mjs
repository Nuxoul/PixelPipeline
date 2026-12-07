// made-up standing pictures (side view, facing right) whose parts are known: outlined shapes painted back to front
import { SLICE_PARTS } from "../shared/slice.js";
import { frameFromRegion } from "../shared/character.js";

const L = Object.fromEntries(SLICE_PARTS.map((p, i) => [p.id, i + 1]));
const INK = [34, 26, 32];
/** shapes: [[part id, colour, (x, y) => inside?], …], each one covers the ones before → { f: frame, truth: labels, x0, y0 (what was cropped off) } */
export function figure(w, h, shapes) {
  const rgba = new Uint8ClampedArray(w * h * 4), truth = new Uint8Array(w * h);
  for (const [id, color, inside] of shapes) {
    const at = (x, y) => inside(x + 0.5, y + 0.5);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (at(x, y)) {
      const rim = !(at(x - 1, y) && at(x + 1, y) && at(x, y - 1) && at(x, y + 1));
      rgba.set([...(rim ? INK : color), 255], (y * w + x) * 4);
      truth[y * w + x] = L[id];
    }
  }
  const f = frameFromRegion(rgba, w, h);
  let x0 = w, y0 = h;
  for (let i = 0; i < w * h; i++) if (truth[i]) { x0 = Math.min(x0, i % w); y0 = Math.min(y0, Math.floor(i / w)); }
  const t = new Uint8Array(f.w * f.h);
  for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) t[y * f.w + x] = truth[(y + y0) * w + x + x0];
  return { f, truth: t, x0, y0 };
}
export const ball = (cx, cy, rx, ry = rx) => (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
export const box = (x0, y0, x1, y1) => (x, y) => x > x0 && x < x1 && y > y0 && y < y1;
export const bar = (ax, ay, bx, by, r) => (x, y) => {
  const vx = bx - ax, vy = by - ay, k = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy)));
  return Math.hypot(x - ax - k * vx, y - ay - k * vy) <= r;
};
export const any = (...s) => (x, y) => s.some(f => f(x, y));
const SKIN = [232, 190, 150], HAIR = [214, 150, 70], STEEL = [200, 198, 205], DIM = [130, 126, 140], BLUE = [60, 80, 160], NAVY = [44, 52, 110], GOLD = [220, 170, 70], PALE = [240, 236, 225];
// big head, short limbs, legs apart, pauldron, tabard, cape (like his knight)
export const chibi = figure(52, 70, [
  ["cape", NAVY, (x, y) => y > 26 && y < 59 && x > 21 - (y - 26) * 0.5 && x < 30],
  ["arm_back_lower", DIM, bar(39, 37, 40, 43, 3)], ["arm_back_upper", DIM, bar(37, 28, 38.5, 34, 3)],
  ["leg_back_lower", DIM, any(bar(36, 56, 36, 64, 3.2), box(33, 62, 43, 67))], ["leg_back_upper", STEEL, bar(31, 44, 36, 54, 4)],
  ["leg_front_lower", STEEL, any(bar(23, 57, 22, 64, 3.2), box(19, 62, 28, 67))], ["leg_front_upper", PALE, bar(28, 43, 23, 54, 4.2)],
  ["torso", STEEL, (x, y) => y > 24 && y < 41 && x > 22 && x < 37],
  ["skirt", BLUE, (x, y) => y > 40 && y < 56 && x > 29 && x < 36],
  ["head", HAIR, ball(29, 13, 12, 12)], ["head", SKIN, ball(34, 16, 6, 6)],
  ["arm_front_lower", PALE, bar(19, 38, 19, 44, 4)], ["arm_front_upper", GOLD, ball(21, 29, 6, 5)]
]);
// straight from the side: one leg and one arm cover the other
export const side = figure(40, 70, [
  ["cape", NAVY, (x, y) => y > 26 && y < 60 && x > 14 - (y - 26) * 0.15 && x < 20],
  ["leg_front_lower", GOLD, any(bar(20, 54, 20, 63, 3.2), box(16.5, 61, 27, 66))], ["leg_front_upper", PALE, bar(20, 42, 20, 51, 4)],
  ["torso", STEEL, (x, y) => y > 23 && y < 42 && x > 14 && x < 26], ["head", HAIR, ball(20, 13, 9, 10)],
  ["arm_front_lower", PALE, bar(19, 37, 19.5, 42, 3)], ["arm_front_upper", GOLD, bar(18.5, 27, 18.5, 31, 4)]
]);

// ── robes, and things drawn in the hand ──
const WHITE = [244, 230, 200], PURPLE = [104, 82, 134], WOOD = [100, 60, 44], GEM = [214, 220, 240], BEARD = [228, 222, 214], RED = [170, 50, 60];
const bell = (top, hem, a0, a1, b0, b1) => (x, y) => y > top && y < hem && x > a0 + (b0 - a0) * (y - top) / (hem - top) && x < a1 + (b1 - a1) * (y - top) / (hem - top);
const robed = (staff, shoes = true) => [
  ...staff,
  ...(shoes ? [["leg_front_lower", DIM, box(14, 58, 23, 64)], ["leg_back_lower", DIM, box(28, 58, 38, 64)]] : []),
  ["skirt", PURPLE, bell(38, 61, 18, 36, 8, 40)], ["torso", NAVY, box(17, 22, 37, 39)]
];
/** long robe, hood, beard, a staff in the far hand standing on the ground */
export const mage = figure(60, 70, [
  ...robed([]),
  ["held", WOOD, bar(44, 18, 41, 60, 1.6)], ["held", GEM, ball(45, 13, 5.5)],
  ["arm_back_lower", WHITE, (x, y) => x > 35 && x < 41 && y > 30 && y < 43], ["arm_back_lower", SKIN, ball(43.5, 34, 3.6)],
  ["head", WHITE, ball(25, 13, 12, 12)], ["head", BEARD, (x, y) => y > 12 && y < 31 && Math.abs(x - 30) < 5.5 - Math.max(0, y - 20) * 0.35],
  ["arm_front_lower", WHITE, bar(20, 37, 18, 45, 4.4)], ["arm_front_upper", GOLD, ball(20, 29, 6, 5.5)]
]);
/** a gown to the ground, no shoes to be seen, nothing in the hands */
export const gown = figure(60, 70, [
  ["skirt", RED, bell(36, 65, 20, 34, 6, 44)], ["torso", RED, box(19, 22, 35, 37)], ["head", HAIR, ball(27, 12, 10, 11)], ["head", SKIN, ball(32, 14, 6, 6)],
  ["arm_front_lower", SKIN, bar(22, 36, 23, 43, 2.8)], ["arm_front_upper", PALE, bar(22, 26, 22, 31, 3.6)]
]);
const legs = [
  ["leg_back_lower", DIM, any(bar(36, 56, 36, 64, 3.2), box(33, 62, 43, 67))], ["leg_back_upper", STEEL, bar(31, 44, 36, 54, 4)],
  ["leg_front_lower", STEEL, any(bar(23, 57, 22, 64, 3.2), box(19, 62, 28, 67))], ["leg_front_upper", PALE, bar(28, 43, 23, 54, 4.2)],
  ["torso", STEEL, (x, y) => y > 24 && y < 43 && x > 22 && x < 37], ["head", HAIR, ball(29, 13, 12, 12)], ["head", SKIN, ball(34, 16, 6, 6)]
];
/** two legs, a spear in the far hand */
export const guard = figure(70, 75, [["held", WOOD, bar(49, 6, 47, 64, 1.7)], ["arm_back_lower", SKIN, bar(40, 33, 47.5, 34, 3.2)], ...legs, ["arm_front_lower", PALE, bar(19, 38, 19, 44, 4)], ["arm_front_upper", GOLD, ball(21, 29, 6, 5)]]);
/** two legs, a sword in the far hand, pointing forward and up */
export const fencer = figure(80, 75, [["held", STEEL, bar(49, 35, 70, 14, 2.2)], ["arm_back_lower", SKIN, bar(40, 37, 48, 36, 3.4)], ...legs, ["arm_front_lower", PALE, bar(19, 38, 19, 44, 4)], ["arm_front_upper", GOLD, ball(21, 29, 6, 5)]]);

// ── bare hands, bracers, kilts ──
const CLOTH = [176, 40, 36], LEATHER = [133, 88, 56], STEELD = [120, 112, 124], TRIM = [226, 178, 92], DARKSKIN = [112, 72, 52], TANLEATHER = [236, 184, 142], EYE = [248, 246, 240];
/**
 * A soldier: plumed helmet with an open face, pauldron, upper arm in cloth, bracer, hand, belt, knee-long kilt over both legs, cape.
 * o: cloth, kilt, cape, skin, glove (colour of the hands when not bare), bracer, boots, arm (bare forearm), helm (closed), far (a far arm)
 */
export const soldier = (o = {}) => {
  const c = { cloth: CLOTH, kilt: CLOTH, cape: NAVY, skin: SKIN, bracer: STEELD, boots: LEATHER, ...o }, hand = c.glove || c.skin, k = c.k || 1, s = f => (x, y) => f(x / k, y / k);
  const r = figure(Math.round(50 * k), Math.round(72 * k), [
    ...(c.cape ? [["cape", c.cape, (x, y) => y > 28 && y < 62 && x > 15 - (y - 28) * 0.28 && x < 20]] : []),
    ["arm_back_lower", c.bracer, bar(37, 41, 38, 46, 2.8)], ["arm_back_lower", hand, ball(38.5, 50, 3.4)], ["arm_back_upper", STEELD, bar(34.5, 31, 36.5, 38, 2.8)],
    ["leg_back_lower", c.boots, any(bar(31, 58, 31, 66, 3), box(28, 64, 38, 69))], ["leg_front_lower", c.boots, any(bar(20, 58, 20, 66, 3), box(17, 64, 26, 69))],
    ["torso", STEEL, (x, y) => y > 26 && y < 45 && x > 17 && x < 34],
    ["skirt", c.kilt, (x, y) => y > 43.5 && y < 59 && x > 18 - (y - 43) * 0.12 && x < 33 + (y - 43) * 0.12],
    ["torso", LEATHER, (x, y) => y > 41 && y < 46 && x > 17 && x < 34],
    ["head", CLOTH, ball(22, 10, 13, 8)], ["head", STEELD, ball(27, 15, 9, 11)], ["head", c.helm ? STEELD : c.skin, (x, y) => ball(31, 20, 5.5, 5.5)(x, y)],
    ["arm_front_lower", c.arm ? c.skin : c.bracer, bar(18, 41, 18.5, 47, 3.2)], ["arm_front_lower", hand, ball(19, 52, 3.8)],
    ["arm_front_upper", c.cloth, bar(19, 33, 18, 38, 3.2)], ["arm_front_upper", TRIM, ball(19.5, 30, 6, 4)]
  ].map(([id, col, f]) => [id, col, s(f)]));
  if (!c.helm) for (const [x, y] of [[32, 19], [32, 20]]) r.f.rgba.set([...EYE, 255], ((Math.floor(y * k) - r.y0) * r.f.w + Math.floor(x * k) - r.x0) * 4);
  return r;
};
/** [name, figure, where the near hand is, where the far hand is] */
export const soldiers = [
  ["露着手、护腕、到膝盖的战裙", soldier()],
  ["皮手套", soldier({ glove: LEATHER })], ["铁手套", soldier({ glove: STEELD })],
  ["深色皮肤", soldier({ skin: DARKSKIN })], ["和皮肤一个颜色的皮靴、护腕", soldier({ boots: TANLEATHER, bracer: TANLEATHER })],
  ["没有披风", soldier({ cape: null })], ["光着前臂", soldier({ arm: true })], ["全脸头盔", soldier({ helm: true })], ["全脸头盔、皮手套", soldier({ helm: true, glove: LEATHER })],
  ["绿衣服、紫披风", soldier({ cloth: [60, 130, 70], kilt: [60, 130, 70], cape: [110, 60, 120] })], ["灰战裙", soldier({ kilt: [150, 146, 140] })],
  ["画得大一点", soldier({ k: 1.6 })], ["画得小一点", soldier({ k: 0.72 })]
];
