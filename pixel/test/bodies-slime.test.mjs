// node pixel/test/bodies-slime.test.mjs — 一团的 (shared/bodies/slime.js): the cut of made-up slimes, squashing and stretching, the four actions
import * as R from "../shared/rig.js";
import { slime } from "../shared/bodies/slime.js";
import { guessKind } from "../shared/bodies.js";
import { slimeFigure, slimeScore } from "./bodies/slime-figures.mjs";
import { checkKind, cutOf, colorAt, solid, differ } from "./bodies-check.mjs";

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "OK  " : "FAIL"} ${msg}`); if (!ok) fails++; };
const t0 = performance.now(), pct = v => `${(100 * v).toFixed(1)}%`;
const figures = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16].map(s => ({ ...slimeFigure(s), name: `#${s}` }));
for (const [name, want] of [["16 像素", { H: 16, line: 1 }], ["130 像素", { H: 130, line: 1 }], ["方的没描边", { H: 40, shape: "cube", line: 0 }], ["水滴", { H: 40, shape: "drop", line: 1 }], ["皇冠", { H: 36, top: "crown", line: 1 }], ["骨头", { H: 44, core: "bones", line: 1 }], ["有洞", { H: 44, core: "hole", line: 1 }], ["粗描边", { H: 60, line: 2 }]]) figures.push({ ...slimeFigure(77, want), name });
const { cuts, runs } = await checkKind(check, slime, figures);

// ── the cut against the truth ──
{
  let sum = 0, low = 0, worst = 1, n = 0, ms = 0;
  for (let s = 9001; s <= 9300; s++) { const g = slimeFigure(s), a = performance.now(), l = slime.guessLabels(g.f); ms += performance.now() - a; const v = slimeScore(g, l).all; sum += v; n++; worst = Math.min(worst, v); if (v < 0.95) low++; }
  check(sum / n > 0.985 && low <= 0.06 * n, `${n} 个没见过的史莱姆：平均 ${pct(sum / n)} 的像素分对，${low} 个不到 95%，最差 ${pct(worst)}，每个 ${(ms / n).toFixed(1)} 毫秒`);
}
{
  let found = 0, sure = 0;
  for (let s = 1; s <= 300; s++) { const r = guessKind(slimeFigure(s).f); if (r.id === "slime") found++; else if (r.sure) sure++; }
  check(found >= 280 && sure <= 6, `300 个史莱姆：${found} 个认出来了，${300 - found - sure} 个说拿不准，${sure} 个当成了人`);
}

// ── squashing ──
const bodyPart = c => c.rig.parts.find(p => p.id === "body"), area = p => { let n = 0; for (let i = 0; i < p.w * p.h; i++) if (p.rgba[i * 4 + 3] >= 128) n++; return n; };
const alone = c => ({ ...c.rig, parts: [bodyPart(c)] });
const lined = cuts.filter(c => ["皇冠", "骨头", "水滴", "130 像素"].includes(c.name));
/** share of the outermost pixels that have the colour of the outline, and of the ones right behind them */
function edges(f, ink) {
  const on = (x, y) => x >= 0 && y >= 0 && x < f.w && y < f.h && solid(f, y * f.w + x), out = (x, y) => !on(x, y), first = new Set();
  for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) if (on(x, y) && (out(x - 1, y) || out(x + 1, y) || out(x, y - 1) || out(x, y + 1))) first.add(y * f.w + x);
  let a = 0, b = 0, m = 0;
  for (const i of first) if (colorAt(f, i) === ink) a++;
  for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) { const i = y * f.w + x; if (!on(x, y) || first.has(i) || ![i - 1, i + 1, i - f.w, i + f.w].some(j => first.has(j))) continue; m++; if (colorAt(f, i) === ink) b++; }
  return [a / first.size, b / Math.max(1, m)];
}
for (const c of lined) {
  const rig = alone(c), rest = R.renderPose(rig, {}, { margin: 1 }).all, count = new Map();
  for (let i = 0; i < rest.w * rest.h; i++) if (solid(rest, i) && (!solid(rest, i - 1) || !solid(rest, i + 1))) count.set(colorAt(rest, i), (count.get(colorAt(rest, i)) || 0) + 1);
  const ink = [...count].sort((a, b) => b[1] - a[1])[0][0], [a0, b0] = edges(rest, ink), p = bodyPart(c), bad = [];
  for (const k of [-0.6, -0.4, -0.25, -0.1, 0.1, 0.25, 0.4]) for (const lean of [0, 0.15, -0.2]) for (const round of [0, 0.3]) {
    const h = Math.round(k * p.h), v = { h, w: Math.round(p.w * p.h / (p.h + h)) - p.w, lean: Math.round(lean * p.h), round: Math.round(round * (p.h + h)) }, f = R.renderPose(rig, { size: { body: v } }, { margin: 1 }).all, [a, b] = edges(f, ink);
    if (a < Math.min(0.98, a0 - 0.02) || b > b0 + 0.17) bad.push(`${JSON.stringify(v)} ${a.toFixed(2)} ${b.toFixed(2)}`);
  }
  check(!bad.length, `${c.name}：压扁、拉高、歪，描边都是连着的，也没有变粗${bad.length ? `：${bad.slice(0, 3).join("；")}（站着 ${a0.toFixed(2)} ${b0.toFixed(2)}）` : ""}`);
}
{
  const c = cuts.find(q => q.name === "皇冠"), p = bodyPart(c), B = v => R.renderPose(alone(c), { size: { body: v } }, { margin: 0 }).all;
  const f = B({ w: 6, h: -5 }); check(f.w === p.w + 6 && f.h === p.h - 5 && f.by === f.h - 1, "多宽多高就是多宽多高，还贴着地");
  check(differ(B({}), B({ w: 0, h: 0, lean: 0 })) === 0 && differ(B({ w: 1e9, h: "x", lean: NaN }), B({ w: 1e9 })) === 0 && B({ w: -999, h: -999 }).w === 1, "乱填的数也不出错");
  const l = R.renderPose(alone(c), { size: { body: { lean: 8 } } }, { margin: 0 }).all, low = fr => { const x = []; for (let i = 0; i < fr.w; i++) if (solid(fr, (fr.h - 1) * fr.w + i)) x.push(i - fr.ax); return [x[0], x.at(-1)].join(); };
  check(low(l) === low(B({})) && l.h === p.h, "歪的时候底下不动");
  const eyes = c.rig.parts.find(q => q.id === "eyes"), only = { ...c.rig, parts: c.rig.parts.map(q => (q.id === "body" || q.id === "eyes" ? q : null)).filter(Boolean) };
  const spread = R.posePlacements(only, { size: { eyes: { w: 4 } } }).map.get("eyes").spr;
  check(spread.w === eyes.w + 4 && area(spread) === area(eyes), "两只眼睛变宽 = 离远一点，眼睛自己不变");
  const at = pose => { const m = R.posePlacements(c.rig, pose).map; return [m.get("eyes").P.y - m.get("body").P.y, m.get("top").P.y - m.get("body").P.y]; }, [e0, t0] = at({}), [e1, t1] = at({ size: { body: { h: -Math.round(p.h / 2) } } });
  check(Math.abs(e1 - e0 / 2) <= 1.5 && Math.abs(t1 - t0 / 2) <= 1.5, "身体压扁一半，眼睛和皇冠跟着下来一半");
}

// ── the actions ──
{
  const bad = [], soft = runs.filter(r => r.id !== "death" && r.c.f.h >= 26 && !["水滴"].includes(r.c.name));
  for (const r of soft) { const a0 = area(bodyPart(r.c)); r.an.frames.forEach((p, i) => { const s = R.posePlacements(alone(r.c), p).map.get("body").spr, q = area(s) / a0; if (Math.abs(q - 1) > 0.13) bad.push(`${r.name}[${i}] ${q.toFixed(2)}`); }); }
  check(!bad.length, `体积不变：待机、跳、扑，身体的像素和站着差不到 13%${bad.length ? `：${bad.slice(0, 4).join("、")}` : ""}`);
}
for (const id of ["walk"]) {
  const bad = runs.filter(r => r.id === id).filter(r => {
    const x = r.an.frames.map(p => p.x), n = x.length, ground = [6, 7, 0, 1, 2], d = x[6] - x[7];
    return !(d >= 1 && ground.every((g, k) => !k || x[ground[k - 1]] - x[g] === d) && [2, 3, 4, 5].every(i => x[(i + 1) % n] - x[i] === d) && [3, 4, 5].every(i => r.an.frames[i].y < 0) && r.an.frames[4].y < Math.min(r.an.frames[3].y, r.an.frames[5].y));
  });
  check(!bad.length, `跳着走：贴地的时候每帧往后退一样多，离地往前赶一样多，中间最高${bad.length ? `：${bad.map(r => r.name).join("、")}` : ""}`);
}
{
  const box = (r, i) => { const f = r.fr[i]; let x0 = f.w, x1 = -1, y0 = f.h; for (let k = 0; k < f.w * f.h; k++) if (solid(f, k)) { x0 = Math.min(x0, k % f.w); x1 = Math.max(x1, k % f.w); y0 = Math.min(y0, (k / f.w) | 0); } return { x0: x0 - f.ax, x1: x1 - f.ax, h: f.by + 1 - y0, w: x1 - x0 + 1 }; };
  const hit = runs.filter(r => r.id === "swing" && !(box(r, 6).x1 - box(r, 0).x1 > 0.35 * r.c.f.w && box(r, 3).x0 < box(r, 0).x0));
  check(!hit.length, `扑：先往后缩，再往前扑出去三分之一个身子以上${hit.length ? `：${hit.map(r => r.name).join("、")}` : ""}`);
  const bare = runs.filter(r => r.id === "death" && !r.c.rig.parts.some(p => p.id === "top"));
  const flat = bare.filter(r => { const a = box(r, 0), b = box(r, r.fr.length - 1); return !(b.h <= Math.max(5, 0.3 * r.c.f.h) && b.w > 1.2 * r.c.f.w - 4 && a.h > b.h); });
  check(bare.length > 3 && !flat.length, `死亡：最后是地上一滩，又扁又宽${flat.length ? `：${flat.map(r => r.name).join("、")}` : ""}`);
}
{
  // eyes, mouth, core stay in the body in every frame (as far as they are drawn inside it)
  const bad = [];
  for (const r of runs) r.an.frames.forEach((p, i) => {
    const { map } = R.posePlacements(r.c.rig, p), b = map.get("body"), rest = R.posePlacements(r.c.rig, {}).map, out = (m, q) => { let n = 0; for (let k = 0; k < q.spr.w * q.spr.h; k++) if (q.spr.rgba[k * 4 + 3] >= 128) { const x = q.x + k % q.spr.w - m.x, y = q.y + ((k / q.spr.w) | 0) - m.y; if (x < 0 || y < 0 || x >= m.spr.w || y >= m.spr.h || m.spr.rgba[(y * m.spr.w + x) * 4 + 3] < 128) n++; } return n; };
    for (const id of ["eyes", "mouth", "core"]) if (map.get(id)) { const n = out(b, map.get(id)) - out(rest.get("body"), rest.get(id)); if (n > 0.12 * area(map.get(id).spr) + 1) bad.push(`${r.name}[${i}] ${id} ${n}`); }
  });
  check(!bad.length, `眼睛、嘴、里面的东西每一帧都在身体里面${bad.length ? `：${bad.slice(0, 6).join("、")}（${bad.length} 处）` : ""}`);
}
{
  const c = cutOf(slime, figures[0].f), t = performance.now();
  for (let i = 0; i < 20; i++) slime.rigFromLabels(figures[0].f, c.lab, c.J);
  const cut = (performance.now() - t) / 20;
  check(cut < 50, `切一次 ${cut.toFixed(1)} 毫秒（${figures[0].f.w}×${figures[0].f.h}）`);
}

console.log(fails ? `\n${fails} 项没通过` : `\n全部通过（${((performance.now() - t0) / 1000).toFixed(1)} 秒）`);
process.exit(fails ? 1 : 0);
