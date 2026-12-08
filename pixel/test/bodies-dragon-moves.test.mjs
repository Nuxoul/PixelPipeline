// node pixel/test/bodies-dragon-moves.test.mjs: 龙 — the four actions (shared/bodies/dragon-moves.js) and how neck, tail and wings are drawn when they bend (rig.js, softParts).
// The figures are cut by their true labels here, so what is tried is the motion and not the automatic cut (that: bodies-dragon.test.mjs).
import * as R from "../shared/rig.js";
import { dragon } from "../shared/bodies/dragon.js";
import { FIRE, animationFor, inAir } from "../shared/bodies/dragon-moves.js";
import { dragonFigure } from "./bodies/dragon-figures.mjs";
import { solid, differ, cropped, lowest } from "./bodies-check.mjs";

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "OK  " : "FAIL"} ${msg}`); if (!ok) fails++; };
const t0 = performance.now(), few = (l, n = 6) => (l.length ? `：${l.slice(0, n).join("、")}${l.length > n ? ` 等 ${l.length} 处` : ""}` : ""), ACTS = ["walk", "idle", "swing", "death"], MANY = +process.env.MANY || 0;
{ const e = console.error; console.error = () => {}; await dragon.ready(); console.error = e; }

// ── figures: every sort with every way to hold the wings, 24 to 130 high; then with parts missing ──
const SORT = ["dragon", "wyvern", "griffin", "pegasus", "drake"], WINGS = ["raised", "high", "spread", "half", "folded", "down"], SIZE = [24, 32, 48, 64, 90, 130];
const rigOf = (g, lab = g.main) => dragon.rigFromLabels(g.f, lab, g.bones), list = [];
for (let i = 0; i < (MANY || 30); i++) { const want = { sort: SORT[i % 5], wings: WINGS[(i + Math.floor(i / 6)) % 6], T: SIZE[(i * 5 + Math.floor(i / 5)) % 6] }, g = dragonFigure(101 + i, want), r = rigOf(g); list.push({ name: `${want.sort} ${want.wings} ${want.T} #${101 + i}`, f: g.f, g, ...r }); }
const whole = list.length, L = dragon.label, without = (...ids) => lab => lab.map(v => (ids.some(id => L[id] === v) ? 0 : v));
for (const [name, ids] of [["没有远侧翅膀", ["wing_back", "wing_back_tip"]], ["没有下巴", ["jaw"]], ["没有脖子上段", ["neck_top"]], ["尾巴一节", ["tail_mid", "tail_tip"]], ["没有翅膀", ["wing_front", "wing_front_tip", "wing_back", "wing_back_tip"]], ["没有翅尖", ["wing_front_tip", "wing_back_tip"]]]) for (const seed of [201, 202]) {
  const g = dragonFigure(seed, { sort: "dragon", wings: "raised", T: 64 }), f = { ...g.f, rgba: g.f.rgba.slice() }, lab = Uint8Array.from(without(...ids)(g.main)); lab.forEach((v, i) => { if (!v) f.rgba.fill(0, i * 4, i * 4 + 4); });
  const joints = Object.fromEntries(Object.entries(g.bones).map(([k, p]) => [k, dragon.joints.some(j => j.id === k && ids.includes(j.part)) ? null : p])); list.push({ name: `${name} #${seed}`, f, g, ...dragon.rigFromLabels(f, lab, joints) });
}
// legs in one piece; and painted without any joint given (rough: the contract only asks that those move without an error and don't sink: joints that are only where two parts touch can't move well)
for (const [name, seed, want, fix, J] of [["一节的腿", 203, { sort: "dragon", T: 48 }, true, true], ["一节的腿", 204, { sort: "wyvern", T: 64 }, true, true], ["没有关节点", 205, { sort: "dragon", T: 64 }, false, false], ["没有关节点", 206, { sort: "griffin", T: 40 }, false, false]]) {
  const g = dragonFigure(seed, want), lab = fix ? g.main.map(v => { const p = dragon.parts[v - 1]?.id || ""; return /_lower_/.test(p) ? L[p.replace("lower", "upper")] : v; }) : g.main, joints = J ? Object.fromEntries(Object.entries(g.bones).map(([k, p]) => [k, /^(knee|hock)/.test(k) ? null : p])) : null;
  list.push({ name: `${name} #${seed}`, rough: !J, f: g.f, g, ...dragon.rigFromLabels(g.f, Uint8Array.from(lab), joints) });
}
const runs = list.flatMap(c => ACTS.map(id => { const an = animationFor(c.rig, id), b = R.bakeAnimation(c.rig, an, {}); return { c, id, an, name: `${c.name} ${id}`, fr: b.frames.map(f => f.all) }; })), bad = test => { const out = []; for (const r of runs) { const v = test(r); if (v) out.push(`${r.name}${v === true ? "" : ` ${v}`}`); } return out; };
check(list.every(c => c.report.match === 1), `${list.length} 个，站着就是原图`);

// ── on the ground ──
{ const b = bad(r => { const i = r.fr.findIndex((f, k) => lowest(f) > 0 || (lowest(f) < 0 && !inAir(r.id, k, r.fr.length))); return i >= 0 && `第 ${i + 1} 帧 ${lowest(r.fr[i])}`; }); check(!b.length, `每一帧最低的像素都正好在地面线上${few(b)}`); }
{ const b = list.filter(c => differ(R.renderPose(c.rig, animationFor(c.rig, "idle").frames[0], { margin: 0 }).all, cropped(c.f))).map(c => c.name); check(!b.length, `待机的第 1 帧就是站着的样子${few(b)}`); }

// ── the walk: a foot that stands goes back by the same whole pixels every frame, all feet by the same, also from the last frame to the first ──
{
  const b = [], lower = ["hind_lower_front", "fore_lower_front", "hind_lower_back", "fore_lower_back"]; let feet = 0;
  for (const r of runs.filter(q => q.id === "walk")) {
    const maps = r.an.frames.map(p => R.posePlacements(r.c.rig, p).map), ground = R.restInfo(r.c.rig).by, steps = [];
    for (const id of lower) if (maps[0].has(id)) { const at = maps.map(m => { const q = m.get(id); return { x: q.P.x, stands: q.y + q.spr.h - 1 === ground && Math.abs(q.angle) < 0.5, low: q.y + q.spr.h - 1 }; }); let n = 0; at.forEach((a, i) => { const z = at[(i + 1) % at.length]; if (a.stands && z.stands) { steps.push(z.x - a.x); n++; } }); if (n) feet++; if (!at.some(a => a.low < ground)) b.push(`${r.name} ${id} 没有离地`); }
    if (steps.length && (new Set(steps).size !== 1 || steps[0] >= 0)) b.push(`${r.name} ${[...new Set(steps)].join("/")}`);
  }
  check(!b.length && feet > 2 * whole, `走路时踩着地的脚不滑：${feet} 只脚每帧往后退同样多${few(b)}`);
}

// ── loops close: the step from the last frame to the first is no bigger than the ones before ──
{
  const changed = (a, b) => { let n = 0; for (let i = 0; i < a.w * a.h; i++) if (solid(a, i) !== solid(b, i)) n++; return n; }, b = bad(r => { if (!r.an.loop) return false; const d = r.fr.map((f, i) => changed(f, r.fr[(i + 1) % r.fr.length])), last = d.pop(), most = Math.max(...d); return last > 1.35 * most + 6 && `${last} / ${most}`; });
  check(!b.length, `走路和待机接得上${few(b)}`);
}

// ── joints: nothing that hangs together as it stands comes apart (a part of one or two pixels, all that is left of a hidden neck, doesn't count; a head on a very short neck may come to lie on the chest the neck comes out of: what counts is that it lies on something it hangs on) ──
const touches = (a, b) => { const x0 = Math.max(a.x, b.x) - 1, x1 = Math.min(a.x + a.spr.w, b.x + b.spr.w), y0 = Math.max(a.y, b.y) - 1, y1 = Math.min(a.y + a.spr.h, b.y + b.spr.h), on = (q, x, y) => x >= q.x && y >= q.y && x < q.x + q.spr.w && y < q.y + q.spr.h && q.spr.rgba[((y - q.y) * q.spr.w + x - q.x) * 4 + 3] >= 128; for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (on(a, x, y)) for (let v = -1; v < 2; v++) for (let u = -1; u < 2; u++) if (on(b, x + u, y + v)) return true; return false; };
{
  const b = bad(r => { if (r.c.rough) return false; const rest = R.posePlacements(r.c.rig, {}).map, size = p => p.rgba.reduce((n, v, i) => n + (i % 4 === 3 && v >= 128 ? 1 : 0), 0), pairs = r.c.rig.parts.filter(p => p.parent && size(p) > 2 && rest.get(p.id)?.spr.w && rest.get(p.parent)?.spr.w && touches(rest.get(p.id), rest.get(p.parent))); for (let i = 0; i < r.an.frames.length; i++) { const m = R.posePlacements(r.c.rig, r.an.frames[i]).map, t = pairs.find(p => { for (let up = m.get(p.parent); up; up = m.get(up.part.parent)) if (up.spr.w && touches(m.get(p.id), up)) return false; return true; }); if (t) return `第 ${i + 1} 帧 ${t.id}`; } return false; });
  check(!b.length, `关节不裂开：站着时挨着的部件，动起来也挨着（${list.filter(c => !c.rough).length} 个，没给关节点的 2 个不算）${few(b)}`);
}

// ── dead: it lies with its whole length ──
{
  const b = [], h = [];
  for (const r of runs.filter(q => q.id === "death" && !q.c.rough && q.c.rig.parts.some(p => p.id === "chest"))) {
    const m = R.posePlacements(r.c.rig, r.an.frames.at(-1)).map, ground = R.restInfo(r.c.rig).by, H = r.c.f.h, low = (...ids) => ground - Math.max(...ids.map(id => m.get(id)).filter(q => q && q.spr.w).map(q => q.y + q.spr.h - 1)), slack = 1 + 0.05 * H, f = r.fr.at(-1), first = r.fr[0], top = q => { for (let i = 0; i < q.w * q.h; i++) if (solid(q, i)) return q.by - Math.floor(i / q.w) + 1; };
    for (const [n, v] of [["身体", low("body", "chest")], ["头", low("head", "jaw")], ["尾巴", low("tail", "tail_mid", "tail_tip")]]) if (Number.isFinite(v) && v > slack) b.push(`${r.name} ${n}离地 ${v}`);
    h.push(top(f) / top(first)); if (differ(R.renderPose(r.c.rig, r.an.frames.at(-1), { margin: 0 }).all, R.renderPose(r.c.rig, r.an.frames.at(-3), { margin: 0 }).all)) b.push(`${r.name} 最后还在动`);
  }
  check(!b.length, `死了躺在地上，身体、头、尾巴都不悬空${few(b)}`);
  h.sort((a, b) => a - b); check(h[Math.floor(0.9 * h.length)] < 0.8 && h[h.length >> 1] < 0.6, `躺下以后矮多了：一半的不到原来的 ${(100 * h[h.length >> 1]).toFixed(0)}%，最高的 ${(100 * h.at(-1)).toFixed(0)}%`);
}

// ── the attack: the head draws back, then is in front for three frames with the mouth open; the wings go up before and down with it ──
{
  const b = [], forward = [];
  for (const r of runs.filter(q => q.id === "swing")) {
    const m = r.an.frames.map(p => R.posePlacements(r.c.rig, p).map), x = m.map(q => q.get("head")?.P.x ?? NaN), w = m.map(q => Math.min(...["wing_front", "wing_front_tip"].map(id => q.get(id)).filter(q => q && q.spr.w).map(q => q.y))), wide = r.c.rig.parts.some(p => p.id === "wing_front");
    if (Number.isFinite(x[0]) && r.c.rig.parts.some(p => p.id === "neck")) { if (!(Math.min(...x.slice(1, 4)) < x[0]) || !FIRE.every(i => x[i] > x[0] && x[i] >= Math.max(...x) - 0.08 * r.c.f.h - 1)) b.push(`${r.name} ${x.map(v => v - x[0]).join()}`); forward.push((Math.max(...x) - x[0]) / r.c.f.h); }
    if (r.c.rig.parts.some(p => p.id === "jaw") && !FIRE.every(i => r.an.frames[i].rot.jaw > 20)) b.push(`${r.name} 嘴没张开`);
    const full = w[0] < R.posePlacements(r.c.rig, {}).map.get("chest")?.y - 0.35 * r.c.f.h;   // (drawn all the way up: it can't go higher)
    if (wide && !(Math.min(w[2], w[3]) < w[0] + (full ? 3 : 0) && Math.min(w[2], w[3]) < Math.min(...FIRE.map(i => w[i])))) b.push(`${r.name} 翅膀没举起来 ${w.map(v => w[0] - v).join()}`);
  }
  check(!b.length, `攻击：头先往后缩，再伸出去，第 ${FIRE.map(i => i + 1).join("、")} 帧张着嘴停在前面；翅膀先举高再落下${few(b)}`);
}

// ── whatever is posed by hand, every part is drawn (placements() leaves neck, tail and outer wings to softParts) ──
{
  const LATE = ["neck", "neck_top", "tail", "tail_mid", "tail_tip", "wing_front_tip", "wing_back_tip"], b = [], gone = (rig, pose, name) => { const m = R.posePlacements(rig, pose).map; for (const p of rig.parts) if (p.rgba.some((v, i) => i % 4 === 3 && v >= 128) && !m.get(p.id)?.spr.w && m.has(p.id)) b.push(`${name} ${p.id} 不见了`); }; let n = 0;
  for (const c of [...list.slice(0, 6), ...list.slice(whole)]) {
    gone(c.rig, {}, c.name); if (differ(R.renderPose(c.rig, {}, { margin: 0 }).all, cropped(c.f)) || differ(R.renderPose(c.rig, { x: 0, y: 0, rot: { neck: 0 } }, { margin: 0 }).all, cropped(c.f))) b.push(`${c.name} 站着不一样`);
    for (const id of c.rig.parts.map(p => p.id)) for (const a of [7, -35, 90, 170]) { gone(c.rig, { x: 0, y: 0, rot: { [id]: a } }, `${c.name} ${id} 转 ${a}`); n++; }
    for (const id of LATE.filter(q => c.rig.parts.some(p => p.id === q))) for (const v of [{ w: 4 }, { h: -3 }, { w: -4, h: 5, lean: 3 }]) { gone(c.rig, { x: 0, y: 0, rot: {}, size: { [id]: v } }, `${c.name} ${id} 大小`); gone(c.rig, { x: 0, y: 0, rot: { [id]: 20 }, size: { [id]: v } }, `${c.name} ${id} 大小和角度`); n += 2; }
    // without any one part (what hangs on it goes with it)
    for (const p of c.rig.parts) if (p.parent) { const rig = { ...c.rig, parts: c.rig.parts.filter(q => q !== p) }; gone(rig, { x: 1, y: 0, rot: { neck: 20, tail: 10, wing_front: 8, wing_back_tip: 12 } }, `${c.name} 少了 ${p.id}`); for (const id of ACTS) R.bakeAnimation(rig, animationFor(rig, id), {}); n++; }
  }
  check(!b.length, `手调 ${n} 种姿势，没有一个部件不见${few(b)}`);
}
check(animationFor(list[0].rig, "nothing") === null && runs.every(r => r.an.frames.length >= 4 && r.an.loop === (r.id === "walk" || r.id === "idle")), "四个动作都有，走路和待机循环，没有的动作是 null");

// ── how long it takes: a new rig every time, so nothing is kept from the time before ──
{
  const g = [130, 120, 110, 105, 100].map(T => dragonFigure(77, { sort: "dragon", wings: "raised", T })).find(q => q.f.h <= 134), time = () => { const { rig } = rigOf(g), t = performance.now(); for (const id of ACTS) R.bakeAnimation(rig, animationFor(rig, id), {}); return performance.now() - t; }, l = [time(), time(), time()];
  check(Math.min(...l) < 1000, `${g.f.w}×${g.f.h} 的四个动作：${l.map(v => v.toFixed(0)).join("、")} 毫秒`);
}
console.log(fails ? `\n${fails} 项没通过` : `\n全部通过（${((performance.now() - t0) / 1000).toFixed(1)} 秒）`);
process.exit(fails ? 1 : 0);
