// node pixel/test/cast.test.mjs — the automatic cut (shared/slice.js + seer.js) on made-up people of many kinds that the net was not trained on
import { castFigure, castScore } from "./cast-figures.mjs";
import { SLICE_PARTS, guessJoints, guessLabels, rigFromLabels, ready } from "../shared/slice.js";
import { animationFor, renderPose, restInfo, canvasForAnimation } from "../shared/rig.js";
await ready();

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "OK  " : "FAIL"} ${msg}`); if (!ok) fails++; };
const t0 = Date.now(), L = Object.fromEntries(SLICE_PARTS.map((p, i) => [p.id, i + 1])), pc = v => (100 * v).toFixed(1) + "%";
const cut = g => { const J = guessJoints(g.f), lab = guessLabels(g.f, J); return { g, J, lab, ...castScore(g, lab), ...rigFromLabels(g.f, lab, J) }; };

// ─── the kinds that went wrong before: several of each ───
const plain = { kind: "person", back: null, blade: false, stoop: 0, holds: null, gloom: 0, ink2: false };
for (const [name, want, has] of [
  ["长头发垂到背上", { ...plain, hair: "long", hat: null, shield: false, cape: false, turn: 1 }, null],
  ["尖帽子、长头发、短裙、高个子", { ...plain, H: 136, head: 0.26, hair: "long", hat: "pointed", lower: "skirt", legs: "bare", boots: "high", shield: false, cape: false, turn: 1 }, null],
  ["远侧手里一面盾", { ...plain, shield: true, lower: "none", cape: false, turn: 1 }, "held"],
  ["全封闭头盔、一身灰甲、没有皮肤色", { ...plain, hat: "helmet", armour: true, glove: "metal", shield: false, lower: "none", cape: false, turn: 1 }, null],
  ["骷髅，细骨头", { kind: "bones", hat: null, shield: false, holds: null, cape: false, back: null, gloom: 0, ink2: false, turn: 1, lower: "skirt" }, null],
  ["细胳膊细腿的高个子", { ...plain, H: 120, head: 0.2, build: "thin", shield: false, lower: "none", cape: false, turn: 1 }, null],
  ["村民：短上衣、腰带、裤子", { ...plain, H: 38, head: 0.4, hair: "bun", hat: null, lower: "tunic", belt: true, legs: "trousers", boots: "shoe", shield: false, cape: false, turn: 1 }, null]
]) {
  const r = Array.from({ length: 6 }, (_, k) => cut(castFigure(7000 + k, want))), mean = r.reduce((s, c) => s + c.all, 0) / r.length, worst = r.reduce((a, b) => (b.all < a.all ? b : a));
  check(mean >= 0.94 && worst.all >= 0.85, `${name}：平均 ${pc(mean)} 分对，最差 ${pc(worst.all)}${worst.at ? `（${worst.at} ${pc(worst.worst)}）` : ""}`);
  if (has) check(r.every(c => { let a = 0, b = 0; for (let i = 0; i < c.lab.length; i++) if (c.g.main[i] === L[has]) { b++; if (c.lab[i] === L[has]) a++; } return a >= 0.8 * b && c.rig.parts.find(p => p.id === has)?.parent?.startsWith("arm_back"); }), `${name}：是手里的东西，跟着远侧的手`);
  // every action: nothing below the ground, the picture as it stands unchanged
  const low = [];
  for (const c of r.slice(0, 3)) for (const id of ["walk", "idle", "swing", "death"]) {
    const an = animationFor(c.rig, id), cv = canvasForAnimation(c.rig, an.frames, 2);
    an.frames.forEach((p, i) => { const im = renderPose(c.rig, p, { canvas: cv }).all; let l = -1; for (let q = 0; q < im.w * im.h; q++) if (im.rgba[q * 4 + 3] >= 128) l = Math.floor(q / im.w); if (l > cv.by) low.push(`${c.g.seed} ${id} ${i + 1}: ${l - cv.by}`); });
  }
  check(!low.length && r.every(c => c.report.match === 1), `${name}：四个动作没有一帧低于地面，站着 = 站立图${low.length ? "：" + low.join("，") : ""}`);
}

// ─── anybody ───
{
  const r = Array.from({ length: 80 }, (_, k) => cut(castFigure(k + 1))), mean = r.reduce((s, c) => s + c.all, 0) / r.length, good = r.filter(c => c.worst < 0.05).length / r.length, bad = r.slice().sort((a, b) => a.all - b.all).slice(0, 4);
  check(mean >= 0.95 && good >= 0.85, `随便 80 个人：平均 ${pc(mean)} 分对，${pc(good)} 没有大错；最差的 ${bad.map(c => `${c.g.seed} 号 ${pc(c.all)} ${c.at}`).join("，")}`);
  // the marks mean something: where it isn't sure, more is wrong
  const err = q => q.reduce((t, c) => t + 1 - c.all, 0) / Math.max(1, q.length), [on, off] = [r.filter(c => c.report.unsure.length), r.filter(c => !c.report.unsure.length)];
  check(on.length < 0.6 * r.length && on.length > 0 && err(on) > 1.4 * err(off), `${on.length} 个标了拿不准：这些人分错 ${pc(err(on))}，没标的分错 ${pc(err(off))}`);
}
{
  const g = castFigure(7001, { H: 136 }), t = []; for (let k = 0; k < 6; k++) { const f = { ...g.f, rgba: g.f.rgba.slice() }, a = performance.now(); guessLabels(f, guessJoints(f)); t.push(performance.now() - a); }
  check(Math.min(...t) < 300, `${g.f.w}×${g.f.h} 的图：${Math.min(...t).toFixed(0)} 毫秒`);
}
console.log(fails ? `${fails} 项没过` : `全部通过（${((Date.now() - t0) / 1000).toFixed(1)} 秒）`);
process.exit(fails ? 1 : 0);
