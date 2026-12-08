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

// ─── loose trousers are not a skirt, and skirts stay skirts ───
{
  const part = (c, id) => { let k = 0; for (let i = 0; i < c.lab.length; i++) if (c.lab[i] === L[id] && !c.g.dark[i]) k++; return k / c.lab.length; }, some = (want, n = 24) => Array.from({ length: n }, (_, k) => cut(castFigure(50000 + k, { ...plain, H: 150, turn: 1, shield: false, cape: false, farArm: true, ...want })));
  const t = some({ baggy: "slack", lower: "none", apart: 0.14 }), s = some({ lower: "skirt" }), b = some({ lower: "tabard" }), w = some({ lower: "gown" }), mean = r => r.reduce((x, c) => x + c.all, 0) / r.length, wrong = t.filter(c => part(c, "skirt") > 0.01).length;
  const lost = r => r.filter(c => { let a = 0, k = 0; for (let i = 0; i < c.lab.length; i++) if (c.g.main[i] === L.skirt && !c.g.dark[i]) { a++; if (!((c.g.ok[i] >>> c.lab[i]) & 1)) k++; } return k > 0.3 * a; }).length;
  check(wrong <= 4 && mean(t) >= 0.94, `灯笼裤不是裙子：24 个里 ${wrong} 个还有一块算成裙摆，平均 ${pc(mean(t))} 分对`);
  // (tabards: 4 of these 24 with the weights of cut version 7, 5 with those of 8; of 160 others both lose 34)
  check(lost(s) <= 1 && lost(w) <= 1 && lost(b) <= 5, `真的裙子、长袍、前襟还是裙摆：24 个里各丢了 ${lost(s)}、${lost(w)}、${lost(b)} 个`);
}

// ─── hidden pixels (with the right parts given, so without the net) ───
{
  const rigs = Array.from({ length: 12 }, (_, k) => castFigure(51000 + k, { ...plain, H: 150, turn: 1, shield: false, cape: false, farArm: true, baggy: "slack", lower: "none", apart: 0.14, strap: false, hair: "short", hat: null, beard: false })).map(g => ({ g, rig: rigFromLabels(g.f, g.main, g.J).rig }));
  let cutPx = 0, holes = 0, neckPx = 0, open = 0;
  for (const { g, rig } of rigs) {
    const { w, h } = g.f, info = restInfo(rig), cv = { x0: 0, y0: 0, w, h, ax: info.ax, by: info.by }, at = (im, i) => im.rgba[i * 4 + 3] >= 128;
    // thighs turned: right below the cut there is cloth, wherever there was some
    for (const deg of [-30, -15, 15, 30]) { const im = renderPose(rig, { x: 0, y: 0, rot: { leg_front_upper: deg, leg_back_upper: -deg } }, { canvas: cv }).all; for (let i = 0; i < w * (h - 1); i++) if (g.main[i] === L.torso && !g.dark[i] && !g.dark[i + w] && /^leg_.*_upper$/.test(SLICE_PARTS[g.main[i + w] - 1]?.id || "")) { cutPx++; if (!at(im, i + w)) holes++; } }
    // the head up by three pixels: the collar goes on up to the chin
    const im = renderPose(rig, { x: 0, y: 0, rot: {}, shift: { head: { x: 0, y: -3 } } }, { canvas: cv }).all;
    for (let i = w; i < w * h; i++) if (g.main[i] === L.torso && g.main[i - w] === L.head) for (const k of [1, 2, 3]) { neckPx++; if (!at(im, i - k * w)) open++; }
  }
  check(cutPx > 500 && holes <= 0.01 * cutPx, `裤子和胯是一块布：大腿转 15、30 度，切口下面没有洞（${cutPx} 个像素里 ${holes} 个）`);
  check(neckPx > 100 && open === 0, `头抬高 3 个像素，领子和下巴之间不露空（${neckPx} 个像素里 ${open} 个）`);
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
