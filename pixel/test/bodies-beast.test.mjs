// node pixel/test/bodies-beast.test.mjs — 四条腿 (shared/bodies/beast.js): the cut of made-up animals, the four actions, telling them from people, what happens without the numbers of the net
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { pathToFileURL } from "node:url"; import { execFileSync } from "node:child_process";
import * as R from "../shared/rig.js";
import { beast } from "../shared/bodies/beast.js";
import { guessKind } from "../shared/bodies.js";
import { beastFigure, beastScore, SORTS, STRANGE } from "./bodies/beast-figures.mjs";
import { castFigure } from "./cast-figures.mjs";
import { checkKind, cutOf, solid } from "./bodies-check.mjs";

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "OK  " : "FAIL"} ${msg}`); if (!ok) fails++; };
const t0 = performance.now(), pct = v => `${(100 * v).toFixed(1)}%`, few = (l, n = 5) => (l.length ? `：${l.slice(0, n).join("、")}${l.length > n ? ` 等 ${l.length} 处` : ""}` : "");
const figures = [1, 2, 3, 4, 5, 6, 7, 8].map(s => ({ ...beastFigure(s, s <= 6 ? { S: 20 + 8 * s } : {}), name: `#${s}` }));
for (const [name, want] of [
  ["狼 24", { sort: "wolf", S: 24, line: 1 }], ["狼 48", { sort: "wolf", S: 48, line: 1 }], ["马 48", { sort: "horse", S: 48 }], ["马 100", { sort: "horse", S: 100, line: 1, pack: "saddle" }], ["野猪 24", { sort: "boar", S: 24, line: 1, horns: "tusks" }], ["猪 14", { sort: "pig", S: 14, line: 1 }], ["熊 40", { sort: "bear", S: 40, line: 2 }],
  ["猫 30", { sort: "cat", S: 30, line: 0 }], ["蜥蜴 24", { sort: "lizard", S: 24, mane: "spikes" }], ["鹿 60", { sort: "deer", S: 60, horns: "antlers" }], ["公羊 40", { sort: "ram", S: 40, horns: "ram" }], ["牛 60", { sort: "bull", S: 60, horns: "bull", line: 1 }], ["狐狸 36", { sort: "fox", S: 36 }], ["老鼠 20", { sort: "rat", S: 20 }], ["130 高的狮子", { sort: "lion", S: 110, mane: "lion" }]
]) figures.push({ ...beastFigure(77, want), name });
const { cuts, runs } = await checkKind(check, beast, figures);
const T = R.poseTools, legs = ["fore", "hind"].flatMap(p => ["front", "back"].map(s => ({ pair: p, side: s, up: `${p}_upper_${s}`, lo: `${p}_lower_${s}` }))), lowest = rig => legs.map(l => ({ ...l, part: rig.parts.find(p => p.id === l.lo) || rig.parts.find(p => p.id === l.up) })).filter(l => l.part);
/** lies on its back: thick animals roll over when they die */
const onBack = p => Math.abs(p.rot.body || 0) > 150;
const rowsOf = f => { let x0 = f.w, x1 = -1, y0 = f.h; for (let k = 0; k < f.w * f.h; k++) if (solid(f, k)) { x0 = Math.min(x0, k % f.w); x1 = Math.max(x1, k % f.w); y0 = Math.min(y0, (k / f.w) | 0); } return { x0, x1, y0, w: x1 - x0 + 1, h: f.by + 1 - y0 }; };

// ── the cut against the truth: figures nothing was ever tuned on ──
function score(list) {
  let sum = 0, low = 0, worst = 1, ms = 0;
  for (const g of list) { const a = performance.now(), l = beast.guessLabels(g.f); ms += performance.now() - a; const v = beastScore(g, l).all; sum += v; worst = Math.min(worst, v); if (v < 0.95) low++; }
  const n = list.length; return { mean: sum / n, low, worst, n, text: `平均 ${pct(sum / n)} 的像素分对，${low} 个不到 95%，最差 ${pct(worst)}，每个 ${(ms / n).toFixed(0)} 毫秒` };
}
{
  const a = score(Array.from({ length: 300 }, (_, i) => beastFigure(34001 + i))), b = score(Array.from({ length: 100 }, (_, i) => beastFigure(35001 + i, { sort: STRANGE[i % STRANGE.length] })));
  check(a.mean > 0.975 && a.low <= 0.08 * a.n, `${a.n} 个没见过的动物：${a.text}`);
  check(b.mean > 0.965 && b.low <= 0.15 * b.n, `${b.n} 个连种类都没练过的（${STRANGE.join("、")}）：${b.text}`);
}

// ── the parts ──
{
  const bad = [];
  for (const c of cuts) { const has = new Set(c.rig.parts.map(p => p.id)); for (const p of ["fore", "hind"]) { if (!has.has(`${p}_upper_front`)) bad.push(`${c.name} 没有近侧${p === "fore" ? "前" : "后"}腿`); else if (!has.has(`${p}_upper_back`)) bad.push(`${c.name} 没有远侧${p === "fore" ? "前" : "后"}腿`); else if (has.has(`${p}_lower_front`) !== has.has(`${p}_lower_back`)) bad.push(`${c.name} ${p} 两条腿节数不一样`); } if (!has.has("head") || !has.has("chest")) bad.push(`${c.name} 没有头或者前半身`); }
  check(!bad.length, `每只都有头、前后身、四条腿（看不见的远侧腿照近侧的补一条）${few(bad)}`);
}

// ── walking ──
{
  const slide = [], order = [], still = [];
  for (const r of runs.filter(q => q.id === "walk")) {
    const { rig } = r.c, n = r.an.frames.length, where = r.an.frames.map(p => T.placements(rig, p).map);
    // where a foot stands: with its toe if it is turned back, with its heel if forward (seen from where toe and heel are when it is flat)
    const feet = lowest(rig).map(l => ({ ...l, at: where.map(m => { const q = m.get(l.part.id), s = T.soleOf(l.part, q.angle), s0 = T.soleOf(l.part, 0); return { low: Math.floor(q.P.y) + s.low, x: Math.floor(q.P.x) + (q.angle > 0 ? s.toe - s0.toe : s.heel - s0.heel) }; }) }));
    const ground = Math.max(...feet.flatMap(f => f.at.map(q => q.low))), steps = [];
    for (const f of feet) {
      const down = f.at.map(q => q.low === ground), from = down.findIndex((v, i) => v && !down[(i + n - 1) % n]);
      if (from < 0) { still.push(`${r.name} ${f.pair}_${f.side} 一直踩着`); continue; }
      let m = 0; while (down[(from + m) % n]) m++;
      if (m < 4 || down.filter(Boolean).length !== m) still.push(`${r.name} ${f.pair}_${f.side} 踩了 ${m} 帧`);
      f.from = from;
      for (let k = 1; k < m; k++) steps.push([f.at[(from + k - 1) % n].x - f.at[(from + k) % n].x, `${r.name} ${f.pair}_${f.side}[${(from + k) % n}]`]);
    }
    const d = steps[0]?.[0];
    if (!(d >= 1)) slide.push(`${r.name} 步子 ${d}`);
    for (const [a, name] of steps) if (a !== d) slide.push(`${name} ${a}≠${d}`);
    const at = (p, s) => feet.find(f => f.pair === p && f.side === s)?.from, a = at("hind", "front"), o = [at("fore", "front"), at("hind", "back"), at("fore", "back")].map(v => (v - a + n) % n);
    if (String(o) !== "2,4,6") order.push(`${r.name} ${o}`);
  }
  check(!slide.length, `走：踩着地的脚每帧往后退一样多，不打滑${few(slide)}`);
  check(!still.length && !order.length, `走：四条腿一条接一条落地（近后、近前、远后、远前），每条踩半步以上、抬起来一次${few([...still, ...order])}`);
}

// ── every action ──
{
  const gap = [], up = [];
  for (const r of runs) r.an.frames.forEach((p, i) => {
    const { map } = T.placements(r.c.rig, p), body = [map.get("body"), map.get("chest")].filter(q => q && q.spr.w), on = (q, x, y) => { const a = x - q.x, b = y - q.y; return a >= 0 && b >= 0 && a < q.spr.w && b < q.spr.h && q.spr.rgba[(b * q.spr.w + a) * 4 + 3] >= 128; };
    const top = Math.min(...body.map(q => q.y));
    for (const l of legs) {
      const u = map.get(l.up), lo = map.get(l.lo);
      if (u && !onBack(p) && u.y < top - Math.max(2, 0.05 * r.c.f.h)) up.push(`${r.name}[${i}] ${l.up}`);
      if (!u || !lo) continue;
      let touch = false; for (let k = 0; k < lo.spr.w * lo.spr.h && !touch; k++) if (lo.spr.rgba[k * 4 + 3] >= 128) { const x = lo.x + k % lo.spr.w, y = lo.y + ((k / lo.spr.w) | 0); for (let a = -1; a <= 1 && !touch; a++) for (let b = -1; b <= 1; b++) if (on(u, x + a, y + b)) { touch = true; break; } }
      if (!touch) gap.push(`${r.name}[${i}] ${l.lo}`);
    }
  });
  check(!gap.length, `每一帧小腿都连着大腿${few(gap)}`);
  check(!up.length, `每一帧大腿都不从背上冒出来${few(up)}`);
}
{
  const bad = [];
  for (const r of runs.filter(q => q.id === "swing")) { const b = r.fr.map(f => { const q = rowsOf(f); return { x1: q.x1 - f.ax, x0: q.x0 - f.ax }; }), reach = b[6].x1 - b[0].x1; if (!(reach > 0.09 * r.c.f.w)) bad.push(`${r.name} 只够出去 ${reach}`); if (!(r.an.frames[3].x < 0)) bad.push(`${r.name} 没有先缩回来`); if (r.an.frames.length !== 11 || Math.abs(r.an.frames.at(-1).x) > 2 + 0.03 * r.c.f.h) bad.push(`${r.name} 没回到原地`); }
  check(!bad.length, `攻击：先往后缩，第 7 帧扑到最前面，再回原地${few(bad)}`);
  const jaws = runs.filter(r => r.id === "swing" && r.c.rig.parts.some(p => p.id === "jaw") && !r.c.rig.parts.some(p => p.id === "horns")), shut = jaws.filter(r => !(r.an.frames[5].rot.jaw >= 20 && !r.an.frames[6].rot.jaw));
  check(jaws.length > 4 && !shut.length, `咬：第 5、6 帧张嘴，第 7 帧合上（${jaws.length} 只有下巴的）${few(shut.map(r => r.name))}`);
}
{
  const bad = [];
  for (const r of runs.filter(q => q.id === "death")) {
    const f = r.fr.at(-1), b = rowsOf(f), one = T.boxOf([...T.placements(r.c.rig, {}).map.values()].filter(q => ["body", "chest"].includes(q.part.id) && q.spr.w)), deep = one.y1 - one.y0;
    // its whole length lies on the ground: in every column there is something in the lowest rows
    const near = Math.max(2, Math.round(0.3 * deep)); let off = 0, run = 0, most = 0; for (let x = b.x0; x <= b.x1; x++) { let on = false; for (let y = f.by; y > f.by - near && !on; y--) on = solid(f, y * f.w + x); if (on) run = 0; else { off++; run++; most = Math.max(most, run); } }
    if (off > 0.12 * b.w) bad.push(`${r.name} ${off}/${b.w} 列离地`);
    const body = T.placements(r.c.rig, r.an.frames.at(-1)).map, low = Math.max(...["body", "chest"].map(id => body.get(id)).filter(q => q && q.spr.w).map(q => q.y + q.spr.h - 1)), ground = Math.max(...[...body.values()].filter(q => q.spr.w).map(q => q.y + q.spr.h - 1));
    if (ground - low > 1) bad.push(`${r.name} 身体离地 ${ground - low}`);
    const back = Math.min(...["body", "chest"].map(id => body.get(id)).filter(q => q && q.spr.w).map(q => q.y));
    if (ground - back + 1 > 1.3 * deep + 2) bad.push(`${r.name} 躺着还有 ${ground - back + 1} 高，身子才 ${deep}`);
  }
  check(!bad.length, `倒地：最后整个身子都贴着地，头、尾巴、四条腿也是${few(bad)}`);
}

// ── dead or not has to be seen at once: the outline of the last frame against the standing figure ──
/**
 * In which share of the width is the upper line or the underside somewhere else, by more than an eighth of the height? Both stand on the ground, pushed sideways to where they are most alike (a body that only
 * moved is not a dead one). A thick animal that only let its legs give way: 0.33 … 0.45, and so much its own walk and attack change it too.
 */
function moved(a, b) {
  const lines = f => { const r = rowsOf(f), l = []; for (let x = r.x0; x <= r.x1; x++) { let t = -1, u = -1; for (let y = r.y0; y <= f.by; y++) if (solid(f, y * f.w + x)) { if (t < 0) t = y; u = y; } l.push(t < 0 ? [0, 0] : [f.by + 1 - t, f.by - u]); } return l; };
  const A = lines(a), B = lines(b), most = rowsOf(a).h / 8, none = [0, 0];
  let best = 1;
  for (let d = -Math.round(0.4 * A.length); d <= 0.4 * A.length; d++) { let n = 0, c = 0; for (let x = Math.min(0, d); x < Math.max(A.length, B.length + d); x++) { const p = A[x] || none, q = B[x - d] || none; n++; if (Math.abs(p[0] - q[0]) > most || Math.abs(p[1] - q[1]) > most) c++; } best = Math.min(best, c / n); }
  return best;
}
{
  const l = [], bad = [], legsUp = [], kinds = [...SORTS, ...STRANGE, "boar", "pig", "bear", "ram", "rhino"], still = { x: 0, y: 0, rot: {} };
  for (let i = 0; i < 150; i++) {
    const sort = kinds[i % kinds.length], S = [24, 60, null][i % 3], c = cutOf(beast, beastFigure(37001 + i, { sort, ...(S ? { S } : {}) }).f), an = beast.animationFor(c.rig, "death"), fr = R.bakeAnimation(c.rig, { ...an, frames: [still, an.frames.at(-1)] }, { snap: true }).frames.map(f => f.all), v = moved(fr[0], fr[1]), name = `${37001 + i} ${sort}${S ? ` ${S}` : ""}`;
    l.push({ v, name, back: onBack(an.frames.at(-1)) });
    if (v < 0.5) bad.push(`${name} ${pct(v)}`);
    if (onBack(an.frames.at(-1))) { const { map } = T.placements(c.rig, an.frames.at(-1)), top = Math.min(...["body", "chest"].map(id => map.get(id)).filter(q => q && q.spr.w).map(q => q.y)); for (const q of lowest(c.rig).filter(q => q.side === "front")) if (map.get(q.part.id).y > top - 2) legsUp.push(`${name} ${q.part.id}`); }
  }
  l.sort((a, b) => a.v - b.v);
  check(!bad.length && l[l.length >> 1].v > 0.75, `倒地：一眼看得出死了：最后一帧的轮廓，至少一半的宽度上和站着的不一样（差 1/8 身高以上）。${l.length} 只，一般 ${pct(l[l.length >> 1].v)}，最差 ${l.slice(0, 3).map(q => `${pct(q.v)}（${q.name}）`).join("、")}${few(bad)}`);
  const share = (...k) => { const q = l.filter(r => k.includes(r.name.split(" ")[1])); return q.filter(r => r.back).length / q.length; };
  check(!legsUp.length && share("boar", "pig") > 0.9 && share("horse", "deer", "wolf") < 0.2, `倒地：又胖腿又短的翻过去，四脚朝天（野猪、猪 ${pct(share("boar", "pig"))}，马、鹿、狼 ${pct(share("horse", "deer", "wolf"))}）${few(legsUp)}`);
}

// ── which kind is it ──
{
  let found = 0, sure = 0; for (let s = 1; s <= 300; s++) { const r = guessKind(beastFigure(s).f); if (r.id === "beast") found++; else if (r.sure) sure++; }
  check(found >= 270 && sure <= 6, `300 只动物：${found} 只认出来了，${300 - found - sure} 只说拿不准，${sure} 只当成了人`);
  let wrong = 0, maybe = 0; for (let s = 21001; s <= 21600; s++) { const v = guessKind(castFigure(s).f).scores.beast; if (v >= 0.6) wrong++; else if (v >= 0.35) maybe++; }
  check(!wrong && maybe <= 6, `600 个人：${wrong} 个认成四条腿的，${maybe} 个说拿不准`);
}

// ── without the numbers of the net: cut by the outline, and it is said ──
{
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "beast-")), here = p => JSON.stringify(new URL(p, import.meta.url).href), { WEIGHTS, BODY } = await import("../shared/bodies/beast-weights.js");
  for (const [name, text] of [["没有文件", null], ["文件缺了一半", `export const BODY = ${JSON.stringify(BODY)}; export const WEIGHTS = ${JSON.stringify(WEIGHTS.slice(0, 1000))};`], ["给别的体型练的", `export const BODY = { type: "human", parts: [], joints: [] }; export const WEIGHTS = ${JSON.stringify(WEIGHTS)};`], ["语法坏了", "export const WEIGHTS = "]]) {
    const file = path.join(tmp, `w${fs.readdirSync(tmp).length}.mjs`); if (text !== null) fs.writeFileSync(file, text);
    const run = `console.error = () => {}; const { beast } = await import(${here("../shared/bodies/beast.js")}), { beastFigure, beastScore } = await import(${here("./bodies/beast-figures.mjs")}); await beast.ready(${JSON.stringify(pathToFileURL(file).href)});
      let sum = 0, bad = 0, parts = 99; for (let s = 32001; s <= 32040; s++) { const g = beastFigure(s), J = beast.guessJoints(g.f), l = beast.guessLabels(g.f, J), r = beast.rigFromLabels(g.f, l, J); sum += beastScore(g, l).all / 40; if (r.report.match !== 1 || l.some((v, i) => !v && g.f.rgba[i * 4 + 3] >= 128) || ["walk", "idle", "swing", "death"].some(id => !(beast.animationFor(r.rig, id).frames.length > 3))) bad++; parts = Math.min(parts, r.rig.parts.length); }
      console.log(JSON.stringify({ note: beast.note(), v: beast.cutVersion(), parts, bad, right: Math.round(1000 * sum) / 10 }));`;
    let o; try { o = JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", run], { encoding: "utf8" })); } catch (e) { o = { err: String(e.message).slice(0, 200) }; }
    check(o.v === 1 && /外形/.test(o.note || "") && o.parts >= 4 && !o.bad && o.right > 70, `${name}：按外形切出来了，也能动，并且说了（分对 ${o.right}%${o.err ? o.err : ""}）`);
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  check(beast.note() === null && beast.cutVersion() === beast.version, "数据在的时候没有提示");
}

// ── how long it takes ──
{
  const g = figures.at(-1), c = cutOf(beast, g.f), best = (n, f) => Math.min(...Array.from({ length: n }, () => { const t = performance.now(); f(); return performance.now() - t; }));
  const cut = best(5, () => beast.rigFromLabels(g.f, c.lab, c.J)), four = best(3, () => { for (const id of ["walk", "idle", "swing", "death"]) R.bakeAnimation(c.rig, beast.animationFor(c.rig, id), {}); }), mid = cuts.find(q => q.name === "狼 48"), small = best(8, () => beast.rigFromLabels(mid.f, mid.lab, mid.J));
  check(small < 50 && cut < 200, `切一次 ${small.toFixed(0)} 毫秒（${mid.f.w}×${mid.f.h}），最大的 ${cut.toFixed(0)} 毫秒（${g.f.w}×${g.f.h}）`);
  check(four < 1000, `最大的做四个动作 ${four.toFixed(0)} 毫秒`);
}
console.log(fails ? `\n${fails} 项没通过` : `\n全部通过（${((performance.now() - t0) / 1000).toFixed(1)} 秒）`);
process.exit(fails ? 1 : 0);
