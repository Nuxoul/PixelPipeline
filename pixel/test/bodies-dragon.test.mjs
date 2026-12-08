// node pixel/test/bodies-dragon.test.mjs — 龙 (shared/bodies/dragon.js): the cut of made-up dragons, wyverns, griffins and winged horses, what is hidden, telling them from the other kinds, what happens without the numbers of the net.
// The motion itself: bodies-dragon-moves.test.mjs
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { pathToFileURL } from "node:url"; import { execFileSync } from "node:child_process";
import * as R from "../shared/rig.js";
import { dragon } from "../shared/bodies/dragon.js";
import { guessKind, KINDS } from "../shared/bodies.js";
import { dragonFigure, dragonScore, SORTS, STRANGE } from "./bodies/dragon-figures.mjs";
import { castFigure } from "./cast-figures.mjs";
import { checkKind, cutOf, solid } from "./bodies-check.mjs";

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "OK  " : "FAIL"} ${msg}`); if (!ok) fails++; };
const t0 = performance.now(), pct = v => `${(100 * v).toFixed(1)}%`, few = (l, n = 5) => (l.length ? `：${l.slice(0, n).join("、")}${l.length > n ? ` 等 ${l.length} 处` : ""}` : "");
const figures = [1, 2, 3, 4, 5, 6, 7, 8].map(s => ({ ...dragonFigure(s, s <= 6 ? { T: 24 + 10 * s } : {}), name: `#${s}` }));
for (const [name, want] of [
  ["黑龙 100", { sort: "dragon", T: 100, wings: "raised", mood: "dark", line: 2, mouth: "open", plates: "bands" }], ["龙 48", { sort: "dragon", T: 48, wings: "high" }], ["龙 收翅", { sort: "dragon", T: 64, wings: "folded" }], ["龙 张翅", { sort: "dragon", T: 80, wings: "spread" }],
  ["小龙 28", { sort: "drake", T: 28, wings: "half" }], ["双足飞龙 60", { sort: "wyvern", T: 60, wings: "raised" }], ["双足飞龙 没描边", { sort: "wyvern", T: 70, wings: "high", line: 0 }], ["狮鹫 60", { sort: "griffin", T: 60, wings: "raised" }], ["狮鹫 收翅", { sort: "griffin", T: 40, wings: "folded" }],
  ["飞马 64", { sort: "pegasus", T: 64, wings: "raised" }], ["飞马 120", { sort: "pegasus", T: 120, wings: "high", line: 1 }], ["龙 130", { sort: "dragon", T: 130, wings: "raised", line: 2 }]
]) figures.push({ ...dragonFigure(77, want), name });
const { cuts } = await checkKind(check, dragon, figures);

// ── the cut against the truth: figures nothing was ever tuned on ──
function score(list) {
  let sum = 0, low = 0, worst = 1, ms = 0;
  for (const g of list) { const a = performance.now(), l = dragon.guessLabels(g.f); ms += performance.now() - a; const v = dragonScore(g, l).all; sum += v; worst = Math.min(worst, v); if (v < 0.95) low++; }
  const n = list.length; return { mean: sum / n, low, worst, n, text: `平均 ${pct(sum / n)} 的像素分对，${low} 个不到 95%，最差 ${pct(worst)}，每个 ${(ms / n).toFixed(0)} 毫秒` };
}
const MEAN = 0.94, STRANGE_MEAN = 0.94;
{
  const a = score(Array.from({ length: 300 }, (_, i) => dragonFigure(34001 + i))), b = score(Array.from({ length: 100 }, (_, i) => dragonFigure(35001 + i, { sort: STRANGE[i % STRANGE.length] })));
  check(a.mean > MEAN, `${a.n} 个没见过的（${SORTS.join("、")}）：${a.text}`);
  check(b.mean > STRANGE_MEAN, `${b.n} 个连种类都没练过的（${STRANGE.join("、")}）：${b.text}`);
}

// ── the parts: every one in one piece, what is hidden is there ──
{
  const loose = [], none = [];
  for (const c of cuts) {
    const has = new Set(c.rig.parts.map(p => p.id));
    for (const id of ["body", "head", "hind_upper_front", "wing_front"]) if (!has.has(id)) none.push(`${c.name} 没有 ${id}`);
    if (has.has("hind_upper_front") && !has.has("hind_upper_back")) none.push(`${c.name} 没有远侧后腿`);
    if (has.has("wing_front") && !has.has("wing_back")) none.push(`${c.name} 没有远侧翅膀`);
    for (const p of c.rig.parts) if (!/^wing_back/.test(p.id)) { const seen = new Uint8Array(p.w * p.h); let k = 0; for (let s = 0; s < seen.length; s++) if (p.rgba[s * 4 + 3] >= 128 && !seen[s]) { k++; const q = [s]; seen[s] = 1; while (q.length) { const i = q.pop(), x = i % p.w, y = (i / p.w) | 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const j = i + b * p.w + a; if (x + a >= 0 && x + a < p.w && y + b >= 0 && y + b < p.h && !seen[j] && p.rgba[j * 4 + 3] >= 128) { seen[j] = 1; q.push(j); } } } } if (k > 1) loose.push(`${c.name} ${p.id} ${k} 块`); }
  }
  check(!none.length, `每个都有身子、头、腿、翅膀（看不见的远侧照近侧的补）${few(none)}`);
  check(!loose.length, `每个部件都是一整块，没有飞在旁边的碎片${few(loose)}`);
}

// ── which kind is it ──
{
  let found = 0, sure = 0; for (let s = 1; s <= 300; s++) { const r = guessKind(dragonFigure(s).f); if (r.id === "dragon") found++; else if (r.sure) sure++; }
  check(found >= 240, `300 个龙这类的：${found} 个认出来了，${sure} 个当成了别的`);
  let wrong = 0, maybe = 0; for (let s = 21001; s <= 21600; s++) { const v = guessKind(castFigure(s, s % 3 ? {} : { back: "wings" }).f).scores.dragon; if (v >= 0.6) wrong++; else if (v >= 0.35) maybe++; }
  check(!wrong && maybe <= 6, `600 个人（三分之一背上有翅膀）：${wrong} 个认成龙，${maybe} 个说拿不准`);
  for (const k of KINDS) if (!["human", "dragon"].includes(k.id)) { const draw = (await import(`./bodies/${k.id}-figures.mjs`))[`${k.id}Figure`]; let n = 0; for (let s = 1; s <= 200; s++) if (guessKind(draw(s).f).id === "dragon") n++; check(n <= 4, `200 个「${k.name}」：${n} 个认成龙`); }
}

// ── without the numbers of the net: cut by the outline, and it is said ──
{
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dragon-")), here = p => JSON.stringify(new URL(p, import.meta.url).href), { WEIGHTS, BODY } = await import("../shared/bodies/dragon-weights.js");
  for (const [name, text] of [["没有文件", null], ["文件缺了一半", `export const BODY = ${JSON.stringify(BODY)}; export const WEIGHTS = ${JSON.stringify(WEIGHTS.slice(0, 1000))};`], ["语法坏了", "export const WEIGHTS = "]]) {
    const file = path.join(tmp, `w${fs.readdirSync(tmp).length}.mjs`); if (text !== null) fs.writeFileSync(file, text);
    const run = `console.error = () => {}; const { dragon } = await import(${here("../shared/bodies/dragon.js")}), { dragonFigure } = await import(${here("./bodies/dragon-figures.mjs")}); await dragon.ready(${JSON.stringify(pathToFileURL(file).href)});
      let bad = 0, parts = 99; for (let s = 32001; s <= 32020; s++) { const g = dragonFigure(s), J = dragon.guessJoints(g.f), l = dragon.guessLabels(g.f, J), r = dragon.rigFromLabels(g.f, l, J); parts = Math.min(parts, r.rig.parts.length); if (r.report.match !== 1 || l.some((v, i) => !v && g.f.rgba[i * 4 + 3] >= 128) || ["walk", "idle", "swing", "death"].some(id => !(dragon.animationFor(r.rig, id).frames.length > 3))) bad++; }
      console.log(JSON.stringify({ note: dragon.note(), v: dragon.cutVersion(), parts, bad }));`;
    let o; try { o = JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", run], { encoding: "utf8" })); } catch (e) { o = { err: String(e.message).slice(0, 200) }; }
    check(o.v === 1 && /外形/.test(o.note || "") && o.parts >= 4 && !o.bad, `${name}：按外形切出来了，也能动，并且说了${o.err || ""}`);
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  check(dragon.note() === null && dragon.cutVersion() === dragon.version, "数据在的时候没有提示");
}

// ── how long it takes ──
{
  const g = figures.at(-1), c = cutOf(dragon, g.f), best = (n, f) => Math.min(...Array.from({ length: n }, () => { const t = performance.now(); f(); return performance.now() - t; }));
  const cut = best(4, () => dragon.rigFromLabels(g.f, c.lab, c.J)), four = best(2, () => { for (const id of ["walk", "idle", "swing", "death"]) R.bakeAnimation(c.rig, dragon.animationFor(c.rig, id), {}); });
  check(cut < 400, `最大的切一次 ${cut.toFixed(0)} 毫秒（${g.f.w}×${g.f.h}）`);
  check(four < 1000, `最大的做四个动作 ${four.toFixed(0)} 毫秒`);
}
console.log(fails ? `\n${fails} 项没通过` : `\n全部通过（${((performance.now() - t0) / 1000).toFixed(1)} 秒）`);
process.exit(fails ? 1 : 0);
