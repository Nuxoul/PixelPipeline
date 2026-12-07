// node pixel/test/bodies-snake.test.mjs — 长条的 (shared/bodies/snake.js): the cut of made-up snakes and worms, the bent band (rig.js, at its end), the four actions
import * as R from "../shared/rig.js";
import { snake } from "../shared/bodies/snake.js";
import { guessKind } from "../shared/bodies.js";
import { castFigure } from "./cast-figures.mjs";
import { slimeFigure } from "./bodies/slime-figures.mjs";
import { snakeFigure, snakeScore } from "./bodies/snake-figures.mjs";
import { checkKind, cutOf, colorAt, solid, differ } from "./bodies-check.mjs";

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "OK  " : "FAIL"} ${msg}`); if (!ok) fails++; };
const t0 = performance.now(), pct = v => `${(100 * v).toFixed(1)}%`, some = l => (l.length ? `：${l.slice(0, 5).join("、")}${l.length > 5 ? ` 等 ${l.length} 个` : ""}` : "");
const figures = [];
for (let s = 1; figures.length < 14; s++) { const g = snakeFigure(s); if (figures.length >= 6 || g.f.h >= 30) figures.push({ ...g, name: `#${s} ${g.what.shape}` }); }
for (const [name, s, want] of [
  ["立着的 24 像素", 16, { shape: "cobra", H: 24 }], ["立着的 120 像素", 16, { shape: "cobra", H: 120 }], ["趴着的很扁", 5, { shape: "flat", animal: "snake", W: 5 }], ["盘着的", 28, { shape: "coil", H: 48 }], ["拱着的虫", 32, { shape: "arch", H: 40 }],
  ["胖虫子", 6, { shape: "fat", H: 16 }], ["从地里钻出来的", 62, { shape: "stand", H: 60 }], ["鳗鱼", 246, { shape: "flat", animal: "eel" }], ["蜈蚣", 151, { shape: "flat", animal: "legs" }], ["绕了一圈的", 9012, { fresh: true, shape: "ring", H: 60 }]
]) figures.push({ ...snakeFigure(s, want), name });
const { cuts, runs } = await checkKind(check, snake, figures);
const figureOf = c => figures.find(g => g.name === c.name);

// ── the cut against the truth ──
for (const [name, want, mean, low] of [["没见过的", {}, 0.985, 0.06], ["没见过、线条也是随便画的", { fresh: 2 }, 0.97, 0.09]]) {
  let sum = 0, few = 0, worst = 1, ms = 0; const n = 200;
  for (let s = 9001; s <= 9000 + n; s++) { const g = snakeFigure(s, want), a = performance.now(), l = snake.guessLabels(g.f, snake.guessJoints(g.f)); ms += performance.now() - a; const v = snakeScore(g, l).all; sum += v; worst = Math.min(worst, v); if (v < 0.95) few++; }
  check(sum / n > mean && few <= low * n, `${n} 个${name}：平均 ${pct(sum / n)} 的像素分对，${few} 个不到 95%，最差 ${pct(worst)}，每个 ${(ms / n).toFixed(1)} 毫秒`);
}
{
  const g = figureOf(cuts.find(c => c.name === "盘着的")), c = cuts.find(q => q.name === "盘着的"), d = snake.checkCut(c.f, c.lab, c.J), one = c.lab.slice(); one[one.findIndex(v => v === snake.label.body)] = snake.label.head;
  check(g.pile && d.some(u => /盘/.test(u.text)) && !snake.checkCut(c.f, one, c.J).some(u => /盘/.test(u.text)) && Math.abs(c.rig.parts.find(p => p.id === "body").z - R.BAND_PILE) < 1e-9, "盘着的：说清楚盘着的那堆当一整块；他改过那里就不再说");
  const s = cuts.find(q => q.name === "立着的 120 像素"), j = s.J.front2, moved = { ...s.J, front2: { x: j.x + 5, y: j.y } }, a = snake.guessLabels(s.f, s.J), b = snake.guessLabels(s.f, moved);
  check(j && a.some((v, i) => v !== b[i]) && a.every((v, i) => v === b[i] || /^(front|body)/.test(snake.parts[v - 1].id)), "拖了一节的关节再划分：只有旁边两节变");
}

// ── whose picture is it ──
{
  const N = 200, seen = { snake: 0 }, men = { wrong: 0, unsure: 0 }; let sure = 0, slimes = 0, lying = 0;
  for (let s = 9001; s <= 9000 + N; s++) { const r = guessKind(snakeFigure(s).f); if (r.id === "snake") seen.snake++; else if (r.sure) sure++; }
  for (let s = 45001; s <= 45600; s++) { const f = castFigure(s).f, r = guessKind(f); if (r.id !== "human") men.wrong++; if (r.scores.snake >= 0.35) men.unsure++; if (s % 3 === 0) { const g = { w: f.h, h: f.w, rgba: new Uint8ClampedArray(f.rgba.length) }; for (let i = 0; i < f.w * f.h; i++) g.rgba.set(f.rgba.subarray(i * 4, i * 4 + 4), ((f.w - 1 - i % f.w) * g.w + ((i / f.w) | 0)) * 4); if (guessKind(g).id === "snake") lying++; } }
  for (let s = 9001; s <= 9000 + N; s++) if (guessKind(slimeFigure(s).f).id === "snake") slimes++;
  check(seen.snake >= 0.84 * N && sure <= 0.05 * N, `${N} 条蛇和虫子：${seen.snake} 条认出来了，${N - seen.snake - sure} 条说拿不准，${sure} 条当成了人`);
  check(men.wrong === 0 && men.unsure <= 6, `600 个假人：${men.wrong} 个认成别的，${men.unsure} 个有点像长条的`);
  check(slimes === 0 && lying <= 4, `${N} 个史莱姆：${slimes} 个认成长条的；200 个躺着的人：${lying} 个认成长条的`);
}

// ── the band ──
const restOf = c => R.renderPose(c.rig, {}, { margin: 0 }).all, area = f => { let n = 0; for (let i = 0; i < f.w * f.h; i++) if (solid(f, i)) n++; return n; };
/** pieces that don't touch each other */
function pieces(f) { const seen = new Uint8Array(f.w * f.h); let n = 0; for (let s = 0; s < f.w * f.h; s++) if (solid(f, s) && !seen[s]) { n++; const todo = [s]; seen[s] = 1; while (todo.length) { const i = todo.pop(), x = i % f.w, y = (i / f.w) | 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const j = i + b * f.w + a; if (x + a >= 0 && x + a < f.w && y + b >= 0 && y + b < f.h && solid(f, j) && !seen[j]) { seen[j] = 1; todo.push(j); } } } } return n; }
{
  const c = cuts.find(q => q.name === "立着的 120 像素"), before = c.rig.parts.map(p => p.rgba.slice()), ids = snake.line.filter(id => c.rig.parts.some(p => p.id === id)), bend = v => ({ rot: Object.fromEntries(ids.filter(id => id !== "body").map(id => [id, v])) });
  const bent = [-14, -7, 7, 14].map(v => R.renderPose(c.rig, bend(v), { margin: 0 }).all), a0 = area(restOf(c));
  check(bent.every(f => pieces(f) === 1 && Math.abs(area(f) / a0 - 1) < 0.07), `每一节都弯 7°、14°：没有断开，面积差不到 7%（${bent.map(f => pct(area(f) / a0)).join(" ")}）`);
  check(c.rig.parts.every((p, i) => p.rgba.every((v, k) => v === before[i][k])) && differ(restOf(c), R.renderPose(c.rig, { rot: {} }, { margin: 0 }).all) === 0, "弯的时候不动骨骼里的图，不弯就是原来的样子");
  // the same rig painted on, with another joint: nothing of the old pictures comes back
  const p = c.rig.parts.find(q => q.id === ids[2]), other = { ...c.rig, parts: c.rig.parts.map(q => (q === p ? { ...q, rgba: q.rgba.map((v, i) => (i % 4 === 3 ? v : 255 - v)) } : q)) }, pose = bend(9), now = R.renderPose(other, pose, { margin: 0 }).all, old = R.renderPose(c.rig, pose, { margin: 0 }).all;
  check(differ(now, old) > 0.5 * area({ ...p, rgba: p.rgba }) && differ(R.renderPose(c.rig, pose, { margin: 0 }).all, old) === 0, "换了图马上就是新的，不会留着旧的");
  const m = R.posePlacements(c.rig, bend(12)).map, whole = R.renderPose(c.rig, bend(12), { margin: 0 }).all;
  check(ids.every(id => { const q = m.get(id); let n = 0; for (let i = 3; i < q.spr.rgba.length; i += 4) if (q.spr.rgba[i] >= 128) n++; return q.spr.w > 0 && n > 3; }) && area(whole) > 0, "弯了以后每一节还是自己的一块图，点得到");
  // an outline stays one: its colour all around, nowhere thicker than it was
  const ink = f => { const m = new Map(); for (let i = 0; i < f.w * f.h; i++) if (solid(f, i) && [i - 1, i + 1, i - f.w, i + f.w].some((j, k) => j < 0 || j >= f.w * f.h || (k < 2 && ((j / f.w) | 0) !== ((i / f.w) | 0)) || !solid(f, j))) m.set(colorAt(f, i), (m.get(colorAt(f, i)) || 0) + 1); const all = [...m.values()].reduce((a, b) => a + b, 0), top = [...m].sort((a, b) => b[1] - a[1])[0]; return { k: top[0], v: top[1] / all }; };
  const l = cutOf(snake, snakeFigure(21, { line: 1, messy: 0, extra: "none" }).f), lr = ink(restOf(l)), lids = snake.line.filter(id => id !== "body" && l.rig.parts.some(q => q.id === id)), worst = Math.min(...[-12, -6, 6, 12].map(v => ink(R.renderPose(l.rig, { rot: Object.fromEntries(lids.map(id => [id, v])) }, { margin: 0 }).all).v));
  check(lr.v > 0.85 && worst > lr.v - 0.06, `有描边的弯了以后描边还是连着的（站着 ${pct(lr.v)}，弯着最少 ${pct(worst)}）`);
}

// ── the actions ──
/** pixels that are there in one picture and not in the other */
const apart = (a, b) => { let n = 0; for (let i = 0; i < a.w * a.h; i++) if (solid(a, i) !== solid(b, i)) n++; return n; };
const boxOf = f => { let x0 = f.w, x1 = -1, y0 = f.h; const low = new Map(); for (let i = 0; i < f.w * f.h; i++) if (solid(f, i)) { const x = i % f.w; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, (i / f.w) | 0); low.set(x, (i / f.w) | 0); } return { x0: x0 - f.ax, x1: x1 - f.ax, high: f.by - y0 + 1, low }; };
const widthOf = c => figureOf(c).W, hasPile = c => Math.abs(c.rig.parts.find(p => p.id === "body").z - R.BAND_PILE) < 1e-9, headX = (c, p) => { const q = R.posePlacements(c.rig, p).map.get("head"); return q ? q.x + q.spr.w / 2 : 0; };
{
  const whole = runs.filter(r => pieces(restOf(r.c)) === 1 && !r.c.rig.parts.some(p => p.id === "tongue")), bad = whole.flatMap(r => r.fr.map((f, i) => (pieces(f) > 1 ? `${r.name}[${i}]` : null)).filter(Boolean)), n = whole.reduce((s, r) => s + r.fr.length, 0);
  check(bad.length <= 0.015 * n, `${n} 帧里断成几块的有 ${bad.length} 帧${some(bad)}`);
  const size = runs.filter(r => !hasPile(r.c) && r.id !== "death").flatMap(r => { const a = area(restOf(r.c)), t = r.c.rig.parts.find(p => p.id === "tongue"), free = t ? area(t) : 0; return r.fr.map((f, i) => [`${r.name}[${i}]`, (area(f) + (area(f) < a - 0.5 * free ? free : 0)) / a]); }).filter(([, v]) => v < 0.9 || v > 1.1).map(v => v[0]);
  check(!size.length, `长短粗细不变：爬、待机、扑咬每一帧的像素和站着差不到 10%${some(size)}`);
}
{
  const idle = runs.filter(r => r.id === "idle").filter(r => { const a = area(restOf(r.c)), d = r.fr.map((f, i) => apart(f, r.fr[(i + 1) % r.fr.length]) / a); return Math.max(...d) === 0 || Math.max(...d) > 0.4; });
  check(!idle.length, `待机：在动，动得不大${some(idle.map(r => r.name))}`);
  const jump = runs.filter(r => r.id === "walk").filter(r => { const d = r.fr.map((f, i) => apart(f, r.fr[(i + 1) % r.fr.length])); return d.at(-1) > 1.9 * Math.max(...d.slice(0, -1)) + 6; });
  check(!jump.length, `爬：最后一帧接回第一帧不跳${some(jump.map(r => r.name))}`);
}
{
  // worms: the front stands while the tail is pulled up, then the tail stands while the front goes on; what stands goes back by the same every frame
  const bad = [], worms = runs.filter(r => r.id === "walk" && ["拱着的虫", "胖虫子"].includes(r.c.name));
  for (const r of worms) { const b = r.fr.map(boxOf), head = [1, 2, 3].map(i => b[i + 1].x1 - b[i].x1), tail = [4, 5, 6].map(i => b[i + 1].x0 - b[i].x0); if (Math.max(...head) - Math.min(...head) > 2 || Math.max(...tail) - Math.min(...tail) > 2 || Math.max(...head, ...tail) > 0 || b[4].high <= b[0].high) bad.push(`${r.name} ${head} / ${tail}`); }
  check(worms.length === 2 && !bad.length, `虫子一拱一拱：踩着的那头每帧往后退得一样多，不打滑${some(bad)}`);
  // snakes: what stands up stays up and stays where it is
  const still = runs.filter(r => r.id === "walk" && /^立着/.test(r.c.name)), off = still.filter(r => { const q = r.an.frames.map(p => R.posePlacements(r.c.rig, p).map.get("head")), x = q.map(v => v.x), y = q.map(v => v.y); return Math.max(...x) - Math.min(...x) > 0.12 * r.c.f.h + 2 || Math.max(...y) - Math.min(...y) > 0.07 * r.c.f.h + 2; });
  check(still.length === 2 && !off.length, `立着的爬：头一直抬着，不晃来晃去${some(off.map(r => r.name))}`);
}
{
  const bad = runs.filter(r => r.id === "swing").filter(r => { const x = r.an.frames.map(p => headX(r.c, p)), W = widthOf(r.c); return !(Math.min(...x.slice(1, 4)) < x[0] + 0.4 * W && Math.max(...x.slice(5, 8)) > x[0] + (hasPile(r.c) ? 0.25 : 0.7) * W && x.indexOf(Math.max(...x)) >= 5 && x.indexOf(Math.max(...x)) <= 7 && Math.abs(x.at(-1) - x[0]) < 1.2 * W + 2); });
  check(!bad.length, `扑咬：先缩回去，第 6～8 帧伸得最远，最后回来${some(bad.map(r => r.name))}`);
}
{
  const dead = runs.filter(r => r.id === "death" && !hasPile(r.c)), bad = [];
  for (const r of dead) { const b = boxOf(r.fr.at(-1)), W = widthOf(r.c), by = r.fr.at(-1).by, on = [...b.low.values()].filter(y => by - y <= Math.max(2, 0.5 * W)).length / b.low.size, legs = /蜈蚣/.test(r.c.name) ? 2 : 1; if (on < 0.72 || b.high > legs * 2.7 * W + 3) bad.push(`${r.name} ${pct(on)} 高 ${b.high} 粗 ${W.toFixed(0)}`); if (apart(r.fr.at(-1), r.fr.at(-2)) > 0.45 * area(restOf(r.c))) bad.push(`${r.name} 停不下来`); }
  check(!bad.length, `倒下（${dead.length} 个）：整条都贴着地${some(bad)}`);
  const pile = runs.filter(r => r.id === "death" && hasPile(r.c)), high = pile.filter(r => boxOf(r.fr.at(-1)).high > 0.8 * r.c.f.h);
  check(pile.length >= 3 && !high.length, `盘着的倒下（${pile.length} 个）：脖子趴下来，那堆塌下去${some(high.map(r => r.name))}`);
}
{
  const g = snakeFigure(16, { shape: "cobra", H: 126 }), a = performance.now(), c = cutOf(snake, g.f), b = performance.now();
  for (const id of ["walk", "idle", "swing", "death"]) R.bakeAnimation(c.rig, snake.animationFor(c.rig, id, {}), { snap: true });
  const e = performance.now(); check(b - a < 1500 && e - b < 4000, `126 像素高的：切 ${(b - a).toFixed(0)} 毫秒，四个动作做完 ${(e - b).toFixed(0)} 毫秒`);
}
console.log(fails ? `${fails} FAILED` : "all OK", `${((performance.now() - t0) / 1000).toFixed(1)} s`); process.exit(fails ? 1 : 0);
