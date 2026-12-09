// What every kind of body has to keep to (docs/体型-接口约定.md): checkKind(check, kind, figures), called by the test of the kind.
//   figures: [{ f: { rgba, w, h }, name }] made-up standing pictures (test/bodies/<kind>-figures.mjs)
//   strict: false is only for the human, who was there before these rules (his own tests know him better, and what he gives must not change):
//   a walk may leave the ground by a pixel, hidden limbs are a darker colour, and cuts painted to nonsense may sink into the ground
import * as R from "../shared/rig.js";
import { cleanAnims } from "../lib/rig-routes.mjs";
import { TEMPLATE_IDS } from "../shared/bodies/kind.js";

export const solid = (f, i) => f.rgba[i * 4 + 3] >= 128;
export const colorAt = (f, i) => (f.rgba[i * 4] << 16) | (f.rgba[i * 4 + 1] << 8) | f.rgba[i * 4 + 2];
/** pixels in which two pictures of one size differ */
export function differ(a, b) {
  if (a.w !== b.w || a.h !== b.h) return Infinity;
  let n = 0;
  for (let i = 0; i < a.w * a.h; i++) if (solid(a, i) !== solid(b, i) || (solid(a, i) && colorAt(a, i) !== colorAt(b, i))) n++;
  return n;
}
/** every pixel k times as big */
export function blown(f, k) {
  const g = { w: f.w * k, h: f.h * k, rgba: new Uint8ClampedArray(f.w * f.h * k * k * 4) };
  for (let i = 0; i < g.w * g.h; i++) { const j = (Math.floor(((i / g.w) | 0) / k) * f.w + Math.floor(i % g.w / k)) * 4; g.rgba.set(f.rgba.subarray(j, j + 4), i * 4); }
  return g;
}
/** row of the lowest pixel of a baked frame below the ground line (0 = stands on it, −3 = three rows above it) */
export function lowest(fr) { for (let i = fr.w * fr.h - 1; i >= 0; i--) if (solid(fr, i)) return Math.floor(i / fr.w) - fr.by; return null; }

/** the automatic cut of a figure → { J, lab, rig, report } */
export function cutOf(kind, f) {
  const J = kind.guessJoints(f), lab = kind.guessLabels(f, J);
  return { J, lab, ...kind.rigFromLabels(f, lab, J) };
}

export async function checkKind(check, kind, figures, { strict = true } = {}) {
  await kind.ready();
  const all = (list, test) => { const bad = list.filter(x => { try { return !test(x); } catch (err) { x.err = err.message; return true; } }); return [!bad.length, bad.length ? `：${bad.slice(0, 5).map(x => `${x.name || JSON.stringify(x)}${x.err ? `（${x.err}）` : ""}`).join("、")}${bad.length > 5 ? ` 等 ${bad.length} 个` : ""}` : ""]; };
  const say = (list, test, text) => { const [ok, more] = all(list, test); check(ok, `${kind.name}：${text}${more}`); };

  // ── the tables ──
  const ids = kind.parts.map(p => p.id), root = kind.info.get(kind.root);
  check(/^[a-z]+$/.test(kind.id) && Boolean(kind.name && kind.about && kind.pieces), `${kind.name}：id、名字、说明都有`);
  check(new Set(ids).size === ids.length && ids.length < 40 && ids.every(p => /^[a-z0-9_]{1,40}$/.test(p)) && kind.parts.every(p => p.name && /^#[0-9a-f]{6}$/i.test(p.color) && Number.isFinite(p.z)), `${kind.name}：${ids.length} 个部件，名字、颜色、前后都有`);
  check(root && !root.parent && kind.parts.every(p => p.id === kind.root || ids.includes(p.parent)) && ids.includes(kind.first), `${kind.name}：只有一个根，别的都挂在认识的部件上`);
  check(kind.joints.every(j => j.id && j.name && (j.part === null || ids.includes(j.part)) && (!j.part || j.at)), `${kind.name}：关节点都有名字`);
  check(kind.templates.map(t => t[0]).sort().join() === [...TEMPLATE_IDS].sort().join() && kind.templates.every(t => t[1]), `${kind.name}：四个动作`);
  check(Object.entries({ ...kind.fields, ...kind.drag }).every(([p, v]) => ids.includes(p) && [v].flat().every(x => ["size", "bend", "shut"].includes(x))), `${kind.name}：可调的项都认识`);
  check([kind.version, kind.templateVersion, kind.cutVersion()].every(v => Number.isInteger(v) && v > 0), `${kind.name}：版本号`);

  // ── the cut ──
  const cuts = figures.map(g => ({ name: g.name, f: g.f, ...cutOf(kind, g.f) }));
  say(cuts, c => c.lab.length === c.f.w * c.f.h && c.lab.every((v, i) => (v > 0) === solid(c.f, i) && v <= ids.length), "每个不透明的像素正好归一个部件");
  say(cuts, c => c.report.match === 1 && differ(R.renderPose(c.rig, {}, { margin: 0 }).all, cropped(c.f)) === 0, `站着的时候和站立图一个像素都不差（${cuts.length} 张）`);
  say(cuts, c => kindIdOf(c.rig) === kind.id && c.rig.parts.every(p => ids.includes(p.id) && p.rgba.length === p.w * p.h * 4), "骨骼里写着体型，部件都认识");
  say(cuts.slice(0, 6), c => { const g = blown(c.f, 2), b = cutOf(kind, g); return b.report.match === 1 && b.lab.every((v, i) => v === c.lab[Math.floor(((i / g.w) | 0) / 2) * c.f.w + Math.floor(i % g.w / 2)]); }, "放大两倍的图切得一样");

  // ── the actions ──
  const runs = cuts.flatMap(c => TEMPLATE_IDS.map(id => ({ name: `${c.name} ${id}`, id, c, an: kind.animationFor(c.rig, id, {}) })));
  say(runs, r => r.an.id === r.id && r.an.fps >= 1 && r.an.fps <= 60 && r.an.loop === (r.id === "walk" || r.id === "idle") && r.an.frames.length >= 4, "四个动作都有，走路和待机循环");
  for (const r of runs) r.fr = R.bakeAnimation(r.c.rig, r.an, { snap: true }).frames.map(f => f.all);
  say(runs, r => r.fr.every(f => lowest(f) !== null && lowest(f) <= 0), "没有一帧低于地面");
  if (strict) say(runs, r => r.fr.every((f, i) => lowest(f) === 0 || kind.inAir(r.id, i, r.fr.length)), "说好能离地的那几帧以外，每一帧都踩在地上");
  say(runs.filter(r => r.id === "idle"), r => differ(R.renderPose(r.c.rig, r.an.frames[0], { margin: 0 }).all, cropped(r.c.f)) === 0, "待机的第 1 帧就是站着的样子");
  if (strict) say(runs, r => { const had = new Set(); for (let i = 0; i < r.c.f.w * r.c.f.h; i++) if (solid(r.c.f, i)) had.add(colorAt(r.c.f, i)); return r.fr.every(f => { for (let i = 0; i < f.w * f.h; i++) if (solid(f, i) ? !had.has(colorAt(f, i)) : f.rgba[i * 4 + 3]) return false; return true; }); }, "没有原图以外的颜色，也没有半透明");
  say(runs, r => { const back = JSON.parse(JSON.stringify(cleanAnims({ x: { template: r.id, ...r.an } }))).x, b = R.bakeAnimation(r.c.rig, back, { snap: true }).frames; return b.length === r.fr.length && b.every((f, i) => differ(f.all, r.fr[i]) === 0); }, "存盘再读出来，画出来一样");
  say(runs.filter((r, i) => i % 5 === 0), r => JSON.stringify(kind.animationFor(r.c.rig, r.id, {})) === JSON.stringify(r.an), "再做一遍还是一样");
  check(kind.animationFor(cuts[0].rig, "nothing", {}) === null, `${kind.name}：没有的动作是 null`);

  // ── whatever he paints ──
  const small = cuts.slice().sort((a, b) => a.f.w * a.f.h - b.f.w * b.f.h).filter((c, i) => i % 3 === 0).slice(0, 3), mess = small.flatMap(c => [
    ...ids.map((p, k) => ({ name: `${c.name} 没有「${p}」`, c, lab: c.lab.map(v => (v === k + 1 ? (k + 1) % ids.length + 1 : v)) })),
    ...ids.map((p, k) => ({ name: `${c.name} 全是「${p}」`, c, lab: c.lab.map(v => (v ? k + 1 : 0)) })),
    { name: `${c.name} 乱涂`, c, lab: c.lab.map((v, i) => (v ? (i * 7919) % 101 % ids.length + 1 : 0)) }, { name: `${c.name} 坏的`, c, lab: c.lab.map((v, i) => (i % 5 ? 250 : 0)) }
  ]);
  say(mess, m => {
    const r = kind.rigFromLabels(m.c.f, m.lab, m.c.J);
    return r.rig && r.report.match === 1 && Array.isArray(r.report.warnings) && Array.isArray(kind.checkCut(m.c.f, kind.cleanLabels(m.c.f, m.lab, m.c.J), m.c.J)) && TEMPLATE_IDS.every(id => R.bakeAnimation(r.rig, kind.animationFor(r.rig, id, {})).frames.every(f => !strict || lowest(f.all) === null || lowest(f.all) <= 0));
  }, `随便怎么涂都能切、能动${strict ? "、不陷进地里" : ""}（${mess.length} 种）`);
  say(cuts.slice(0, 4).map(c => ({ ...c })), c => { const none = Object.fromEntries(kind.joints.map(j => [j.id, null])); for (const J of [none, {}, null]) { const r = kind.rigFromLabels(c.f, c.lab, J); for (const id of TEMPLATE_IDS) R.bakeAnimation(r.rig, kind.animationFor(r.rig, id, {})); } return true; }, "关节点都没有也不出错");
  // … as cut_skeleton (MCP) does it: any joint taken out, any part painted to any other one
  const trial = (c, nul, paint) => {
    const J = { ...kind.guessJoints(c.f), ...Object.fromEntries(nul.map(id => [id, null])) }, lab = kind.cleanLabels(c.f, paint(Uint8Array.from(kind.guessLabels(c.f, J))), J), r = kind.rigFromLabels(c.f, lab, J);
    kind.checkCut(c.f, lab, J);
    return r.report.match === 1 && r.rig.parts.every(p => [p.pivot.x, p.pivot.y, p.z].every(Number.isFinite)) && TEMPLATE_IDS.every(id => kind.animationFor(r.rig, id, {}).frames.length > 0);
  }, as = l => l, jid = kind.joints.map(j => j.id), tries = small.slice(0, 2).flatMap(c => [
    ...jid.map(j => ({ name: `${c.name} 没有关节 ${j}`, c, nul: [j], paint: as })), ...jid.slice(1).map((j, k) => ({ name: `${c.name} 没有关节 ${jid[k]}、${j}`, c, nul: [jid[k], j], paint: as })),
    ...[...new Set(c.lab)].filter(Boolean).flatMap(a => ids.map((p, k) => ({ name: `${c.name} ${ids[a - 1]} 涂成 ${p}`, c, nul: k % 3 ? [] : [jid[(a + k) % jid.length]], paint: l => l.map(v => (v === a ? k + 1 : v)) })))
  ]);
  say(tries, t => trial(t.c, t.nul, t.paint), `拿掉哪个关节、哪个部件整个涂给别的，都切得成（${tries.length} 种）`);
  const empty = { w: 9, h: 9, rgba: new Uint8ClampedArray(9 * 9 * 4) }, dot = { ...empty, rgba: empty.rgba.slice() };
  dot.rgba.set([200, 40, 40, 255], 40 * 4);
  check(kind.rigFromLabels(empty, kind.guessLabels(empty, kind.guessJoints(empty)), kind.guessJoints(empty)).rig === null, `${kind.name}：空的图切不出骨骼，也不出错`);
  { const c = cutOf(kind, dot); check(c.report.match === 1 && TEMPLATE_IDS.every(id => R.bakeAnimation(c.rig, kind.animationFor(c.rig, id, {})).frames.length > 0), `${kind.name}：只有一个像素的图也能走完`); }
  return { cuts, runs };
}

const kindIdOf = rig => rig.body || "human";
/** a picture without its empty border */
export function cropped(f) {
  let x0 = f.w, y0 = f.h, x1 = -1, y1 = -1;
  for (let i = 0; i < f.w * f.h; i++) if (solid(f, i)) { const x = i % f.w, y = (i / f.w) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const w = x1 - x0 + 1, h = y1 - y0 + 1, g = { w, h, rgba: new Uint8ClampedArray(w * h * 4) };
  for (let y = 0; y < h; y++) g.rgba.set(f.rgba.subarray(((y0 + y) * f.w + x0) * 4, ((y0 + y) * f.w + x0 + w) * 4), y * w * 4);
  return g;
}
