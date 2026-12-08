// node pixel/test/clothes.test.mjs — people in capes over the shoulder, open coats, wide trousers and with drawn swords (castFigure, hero): the cut of made-up ones the net has not seen, and their moves
import { castFigure, castScore } from "./cast-figures.mjs"; import * as S from "../shared/slice.js"; import * as R from "../shared/rig.js"; import { motionFrames } from "../shared/motion.js";

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "OK  " : "FAIL"} ${msg}`); if (!ok) fails++; };
const L = Object.fromEntries(S.SLICE_PARTS.map((p, i) => [p.id, i + 1])), mean = l => l.reduce((a, b) => a + b, 0) / Math.max(1, l.length), pc = v => `${(100 * v).toFixed(1)}%`;
await S.ready();
check(!S.cutNote(), "认部件的数据加载上了");

// ── the cut ──
const WRAP = { long: "long", over: true, far: true, collar: false, flame: false, torn: false, trim: true, hand: true }, KINDS = [["披风搭在肩上", { wrap: WRAP, blades: {} }, 0.9], ["敞开的大衣和裙子", { wrap: null, baggy: null, lower: "skirt", coat: true, blades: {} }, 0.86], ["宽裤子", { wrap: null, baggy: "breeches", lower: "none", coat: false, blades: {} }, 0.92], ["近侧手里一把刀", { wrap: null, blades: { front: true }, shield: false, holds: null }, 0.9]], cuts = [];
for (const [name, want, least] of KINDS) {
  const l = [];
  for (let s = 0; s < 24; s++) { const g = castFigure(31000 + s, { hero: true, H: 60 + 3 * s, ...want }), lab = S.guessLabels(g.f); l.push(castScore(g, lab).all); cuts.push({ name, g, lab }); }
  check(mean(l) >= least, `${name}：没见过的 24 个假人平均分对 ${pc(mean(l))}（最差 ${pc(Math.min(...l))}）`);
}
{
  const l = cuts.filter(c => c.name === KINDS[0][0]).map(({ g, lab }) => { let a = 0, b = 0; for (let i = 0; i < lab.length; i++) if (g.main[i] === L.mantle) { a++; if (lab[i] === L.mantle) b++; } return b / a; });
  check(l.filter(v => v > 0.6).length >= 18, `披风前片：24 个里 ${l.filter(v => v > 0.6).length} 个认出大半`);
  const none = cuts.filter(c => c.name === KINDS[2][0] && c.lab.filter(v => v === L.mantle).length > 0.02 * c.lab.filter(v => v).length).length;
  check(none <= 2, `没有披风的 24 个里，凭空多出前片的 ${none} 个`);
  // nothing is held that doesn't touch a hand
  const loose = cuts.filter(({ g, lab }) => { const J = S.guessJoints(g.f), px = [...lab.keys()].filter(i => lab[i] === L.held || lab[i] === L.held_front); return px.length && !["front", "back"].some(s => J[`hand_${s}`] && px.some(i => Math.hypot(i % g.f.w + 0.5 - J[`hand_${s}`].x, ((i / g.f.w) | 0) + 0.5 - J[`hand_${s}`].y) < 0.31 * g.f.h)); }).length;
  check(!loose, `手里的东西都在手边（不在的 ${loose} 个）`);
}

{
  // the sword alone in the near hand hangs on that hand and is drawn in front of the legs, and the legs go on under it
  const l = cuts.filter(c => c.name === KINDS[3][0] && c.lab.includes(L.held) && !c.lab.includes(L.held_front) && !c.g.main.includes(L.held)).map(({ g, lab }) => S.rigFromLabels(g.f, lab, S.guessJoints(g.f)).rig), p = (rig, id) => rig.parts.find(q => q.id === id), wrong = l.filter(rig => p(rig, "held").parent !== "arm_front_lower" || (p(rig, "leg_front_upper") && p(rig, "held").z < p(rig, "leg_front_upper").z)).length;
  check(l.length >= 12 && wrong <= 1, `近侧手里的一把刀：${l.length} 个里 ${l.length - wrong} 个挂在近侧手上、画在腿前面`);
}

{
  // a ponytail in the air goes with the head; hair that lies on the back is still the part that swings
  const K = castFigure(31003, { hero: true, H: 110, hair: "tail", wrap: null, cape: false, scarf: false, back: null, hat: null, mane: false, strands: null, blades: {}, sheaths: 0 }), w = K.f.w + 50, f = { w, h: K.f.h, rgba: new Uint8ClampedArray(w * K.f.h * 4) };
  for (let y = 0; y < f.h; y++) f.rgba.set(K.f.rgba.subarray(y * K.f.w * 4, (y + 1) * K.f.w * 4), (y * w + 50) * 4);
  // (one is drawn onto it, well away from the body, in the colour of the hair at the back of the head)
  const y0 = Math.round(0.14 * f.h), x0 = [...Array(w).keys()].find(x => f.rgba[(y0 * w + x) * 4 + 3]), c = f.rgba.slice((y0 * w + x0 + 5) * 4, (y0 * w + x0 + 5) * 4 + 4), tail = [];
  for (let y = y0 - 3; y < 0.72 * f.h; y++) for (let x = x0 - 22; x < x0 + 5; x++) { const t = (y - y0) / (0.6 * f.h), m = x0 - 4 - 14 * Math.min(1, Math.max(0, t) * 2.2), i = y * w + x; if (x >= 0 && !f.rgba[i * 4 + 3] && (Math.abs(x - m) < 4 || (y < y0 + 4 && x > m))) { f.rgba.set(Math.abs(x - m) > 3 ? [8, 6, 8, 255] : c, i * 4); tail.push(i); } }
  const lab = S.guessLabels(f), on = tail.filter(i => lab[i] === L.cape).length / tail.length;
  check(tail.length > 150 && on < 0.1, `悬空的马尾跟着头（算成披风的 ${pc(on)}）`);
}

// ── the rig: the arm goes on under the cloth; standing is the picture ──
const one = cuts.filter(c => c.name === KINDS[0][0] && c.lab.includes(L.mantle)).slice(0, 8).map(({ g, lab }) => ({ g, ...S.rigFromLabels(g.f, lab, S.guessJoints(g.f)) }));
check(one.length >= 6 && one.every(o => o.report.match === 1), `${one.length} 个带前片的：站着和原图一个像素都不差`);
check(one.every(({ rig }) => { const p = id => rig.parts.find(q => q.id === id); return p("mantle").parent === "torso" && p("arm_front_upper") && p("mantle").z > p("arm_front_upper").z && p("mantle").z > p("arm_front_lower").z; }), "前片挂在躯干上、画在近侧胳膊上面，上臂看不见也有");
{
  // an empty upper arm: nothing of it is drawn in the picture, but it is there when the arm goes up
  const { g } = one[0], lab = S.guessLabels(g.f).map(v => (v === L.arm_front_upper ? L.mantle : v)), { rig, report } = S.rigFromLabels(g.f, lab, S.guessJoints(g.f)), a = rig.parts.find(p => p.id === "arm_front_upper");
  check(report.match === 1 && a && a.w > 1 && a.h > 1, "前片把整个上臂盖住：上臂补出来了，站着还是原图");
}

// ── the moves: it comes along, and doesn't go into the ground ──
for (const id of ["walk", "idle", "swing", "death"]) {
  const bad = one.filter(({ rig }) => { const { frames } = R.animationFor(rig, id, {}), by = R.restInfo(rig).by; return !frames.length || frames.some(p => { const m = R.posePlacements(rig, p).map.get("mantle"); return !m || m.y + m.spr.h - 1 > by || (id !== "death" && Math.abs(p.rot?.mantle || 0) > 12); }); }).length;
  check(!bad, `${id}：前片跟着身体，${id === "death" ? "" : "只转几度，"}不进地面${bad ? `，除了 ${bad} 个` : ""}`);
}
{
  const m = { format: "motion/1", id: "t", name: "t", kind: "idle", frames: 4, fps: 6, loop: true, keys: [{ f: 1 }] }, { frames } = motionFrames(one[0].rig, m);
  check(frames.length >= 2 && frames.every(p => R.posePlacements(one[0].rig, p).map.get("mantle")), "自己写的动作里前片也在");
}
console.log(fails ? `${fails} 项没过` : "全部通过");
process.exit(fails ? 1 : 0);
