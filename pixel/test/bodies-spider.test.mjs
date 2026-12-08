// node pixel/test/bodies-spider.test.mjs — 很多腿的 (shared/bodies/spider.js): the cut of made-up spiders, crabs, scorpions, beetles and ants, the legs drawn
// as lines, the four actions
import * as R from "../shared/rig.js";
import { spider, LEGS } from "../shared/bodies/spider.js";
import { guessKind } from "../shared/bodies.js";
import { spiderFigure, spiderScore, SORTS } from "./bodies/spider-figures.mjs";
import { rootsOf, marked, cornersIn } from "./bodies/spider-measure.mjs";
import { slimeFigure } from "./bodies/slime-figures.mjs";
import { castFigure } from "./cast-figures.mjs";
import { checkKind, solid, differ } from "./bodies-check.mjs";
import { decodePng } from "../lib/png.mjs";

/** a made-up beetle, 120 pixels high, whose body once had a square corner and whose thick legs came off when it died */
const BEETLE = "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";
/** what the cut has to reach */
const GOOD = { mean: 0.92, low: 0.65, torn: 0.08, lost: 0.05, fresh: 0.8, corner: 0.12 };
let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "OK  " : "FAIL"} ${msg}`); if (!ok) fails++; };
const t0 = performance.now(), pct = v => `${(100 * v).toFixed(1)}%`;
const figures = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(s => ({ ...spiderFigure(s), name: `#${s}` }));
for (const [name, seed, want] of [["16 像素的蜘蛛", 41, { what: "spider", H: 16, view: "side" }], ["16 像素的螃蟹", 42, { what: "crab", H: 16 }], ["120 像素的蜘蛛", 43, { what: "spider", H: 120, view: "side", near: 4, far: 4 }], ["130 像素的蝎子", 44, { what: "scorpion", H: 130 }], ["没描边的甲虫", 45, { what: "beetle", H: 48, line: "none" }], ["蚂蚁", 46, { what: "ant", H: 40, line: "each" }], ["脏的螃蟹", 47, { what: "crab", H: 44, messy: 3 }], ["细腿蜘蛛", 48, { what: "spider", H: 32, thin: 0.35, least: 0.5 }], ["正面的蜘蛛", 49, { what: "spider", H: 48, view: "front" }], ["只有三条腿看得见", 50, { what: "beetle", H: 36, far: 0 }]]) figures.push({ ...spiderFigure(seed, want), name });
const { cuts, runs } = await checkKind(check, spider, figures);

// ── the cut against the truth, on animals it was never adjusted to (seeds nobody looked at, and sorts the net never saw) ──
const score = (from, n, want, kind = spider) => {
  const r = { n, sum: 0, low: 0, worst: 1, torn: 0, lost: 0, legs: 0, bits: 0, stuck: 0, ms: 0 };
  for (let s = from; s < from + n; s++) { const g = spiderFigure(s, want), a = performance.now(), l = kind.guessLabels(g.f); r.ms += performance.now() - a; const q = spiderScore(g, l); r.sum += q.all; r.low += q.all < 0.95; r.worst = Math.min(r.worst, q.all); r.torn += q.torn; r.lost += q.lost; r.legs += q.n; r.bits += q.bits; r.stuck += q.stuck; }
  return { ...r, mean: r.sum / n, text: `平均 ${pct(r.sum / n)} 的像素分对，${pct(r.low / n)} 不到 95%，最差 ${pct(r.worst)}；看得完整的 ${r.legs} 条腿里 ${r.torn} 条断成两条，${r.lost} 条归到了别处；只露出一点的 ${r.bits} 条里 ${r.stuck} 条粘在别的上面；每个 ${(r.ms / n).toFixed(0)} 毫秒` };
};
{
  const r = score(31001, 200, {});
  check(r.mean > GOOD.mean && r.low <= GOOD.low * r.n && r.torn <= GOOD.torn * r.legs && r.lost <= GOOD.lost * r.legs, `${r.n} 只没见过的：${r.text}`);
  const f = score(32001, 80, { fresh: true });
  check(f.mean > GOOD.fresh, `${f.n} 只没教过的种类（机器蜘蛛、虱子）：${f.text}`);
}

// ── the legs drawn as lines ──
/** pieces (corners count) of a drawn part, and how many pixels it has */
const lumps = ({ spr: { rgba, w, h } }) => { const on = i => rgba[i * 4 + 3] >= 128, seen = new Uint8Array(w * h); let k = 0, n = 0; for (let s = 0; s < w * h; s++) if (on(s) && !seen[s]) { const q = [s]; seen[s] = 1; k++; for (let a = 0; a < q.length; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) { const x = q[a] % w + c, y = ((q[a] / w) | 0) + b; if (x >= 0 && y >= 0 && x < w && y < h && on(y * w + x) && !seen[y * w + x]) { seen[y * w + x] = 1; q.push(y * w + x); } } n += q.length; } return { k, n }; };
const halvesOf = rig => LEGS.filter(l => rig.parts.some(p => p.id === l.upper) && rig.parts.some(p => p.id === l.lower && p.parent === l.upper));
{
  const broken = [], open = [], thick = [];
  let seen = 0;
  for (const r of runs) {
    const rest = R.posePlacements(r.c.rig, {}).map, legs = halvesOf(r.c.rig);
    r.an.frames.forEach((p, i) => {
      const { map } = R.posePlacements(r.c.rig, p);
      if (Object.keys(p.rot || {}).length || p.shift || p.size) for (const q of rootsOf(R, r.c.rig, p)) if (!q.ok && /^leg\d_lower/.test(q.id)) open.push(`${r.name}[${i}] ${q.id}`);
      for (const l of legs) {
        for (const [id, m] of [[l.upper, map.get(l.upper)], [l.lower, map.get(l.lower)]]) { const was = lumps(rest.get(id)), q = lumps(m); seen++; if (q.k > was.k) broken.push(`${r.name}[${i}] ${id}`); if (id === l.lower && was.k === 1 && was.n > 8 && (q.n > 1.5 * was.n + 4 || q.n < 0.6 * was.n - 2)) thick.push(`${r.name}[${i}] ${id} ${was.n}→${q.n}`); }
      }
    });
  }
  check(broken.length <= 0.015 * seen, `腿在每一帧都是连着的一条线（${seen} 次）${broken.length ? `：${broken.slice(0, 4).join("、")}（${broken.length} 处）` : ""}`);
  check(!thick.length, `小腿不会忽粗忽细${thick.length ? `：${thick.slice(0, 4).join("、")}（${thick.length} 处）` : ""}`);
  check(!open.length, `膝盖不裂开${open.length ? `：${open.slice(0, 4).join("、")}（${open.length} 处）` : ""}`);
}
{
  // turned by hand on the page: the same tool; nothing of the rig changes, another picture or joint gives another leg
  const c = cuts.find(q => halvesOf(q.rig).length), l = halvesOf(c.rig)[0], before = JSON.stringify(c.rig.parts.map(p => [p.pivot, p.at, [...p.rgba]])), draw = rig => R.renderPose(rig, { rot: { [l.upper]: 20, [l.lower]: -30 } }, { margin: 2 }).all, a = draw(c.rig);
  const painted = { ...c.rig, parts: c.rig.parts.map(p => (p.id === l.lower ? { ...p, rgba: p.rgba.map((v, i) => (i % 4 === 3 ? v : 255 - v)) } : p)) }, joint = { ...c.rig, parts: c.rig.parts.map(p => (p.id === l.lower ? { ...p, pivot: { x: p.pivot.x, y: p.pivot.y + 2 }, at: { x: p.at.x, y: p.at.y + 2 } } : p)) };
  check(before === JSON.stringify(c.rig.parts.map(p => [p.pivot, p.at, [...p.rgba]])) && differ(a, draw(c.rig)) === 0 && differ(a, draw(painted)) > 0 && differ(a, draw(joint)) > 0 && differ(a, R.renderPose(c.rig, {}, { margin: 2 }).all) > 0, "手动转腿也用这个画法；骨骼不变；涂过、挪过关节以后画出来跟着变");
}

// ── every limb on the body, and the body round where it was hidden: all sorts in all sizes, every frame of the four actions ──
{
  const beetle = decodePng(Buffer.from(BEETLE, "base64")), all = [[0, { what: "beetle", H: 120 }], ...[...new Set(SORTS)].flatMap((what, i) => [16, 24, 40, 64, 96, 128].map((H, k) => [35001 + 10 * i + k, { what, H }]))], off = [], drawn = [], corner = [];
  let limbs = 0, frames = 0, sharp = 0;
  for (const [s, want] of all) {
    const g = s ? spiderFigure(s, want) : { f: { w: beetle.w, h: beetle.h, rgba: new Uint8ClampedArray(beetle.rgba) } }, lab = spider.guessLabels(g.f), { rig } = spider.rigFromLabels(g.f, lab, spider.guessJoints(g.f)), mark = marked(rig, g.f, lab, spider.label), name = `${want.what} ${want.H} 像素`;
    let worst = null;
    for (const id of ["idle", "walk", "swing", "death"]) spider.animationFor(rig, id).frames.forEach((pose, i) => {
      const stands = !Object.keys(pose.rot || {}).length && !pose.shift && !pose.size;
      frames++; for (const q of rootsOf(R, rig, pose)) { limbs++; if (!q.ok) (stands ? drawn : off).push(`${name} ${id}[${i}] ${q.id}`); }
      const c = cornersIn(R, mark, pose)[0]; if (c) { sharp++; if (!worst || c.turn > worst.turn) worst = { ...c, at: `${name} ${id}[${i}] ${c.turn}°` }; }
    });
    if (worst) corner.push(worst.at);
  }
  // (as it stands it is the picture pixel for pixel: a leg that was drawn off the body is off it there)
  check(!off.length, `${all.length} 只，${frames} 帧里的 ${limbs} 条腿、钳子、尾巴：每一条都连着身体${off.length ? `：${off.slice(0, 4).join("、")}（${off.length} 处）` : ""}；站立图里本来就断开的 ${drawn.length} 处`);
  check(corner.length <= GOOD.corner * all.length && !corner.some(c => c.startsWith("beetle 120")), `补出来的身体是圆的，没有多出来的角：${corner.length} 只有（${pct(corner.length / all.length)}，${pct(sharp / frames)} 的帧）${corner.length ? `：${corner.slice(0, 4).join("、")}` : ""}`);
}

// ── the actions ──
const footOf = (rig, pose, l) => { const m = R.posePlacements(rig, pose).map.get(l.lower), { rgba, w, h } = m.spr; let a = w, e = -1; for (let x = 0; x < w; x++) if (rgba[((h - 1) * w + x) * 4 + 3] >= 128) { a = Math.min(a, x); e = x; } return { x: m.x + (a + e) / 2, a: m.x + a, e: m.x + e, y: m.y + h - 1 }; };
{
  const slide = [], both = [], level = [];
  let steps = 0, all = 0;
  for (const r of runs.filter(q => q.id === "walk")) {
    const ink = l => r.c.rig.parts.filter(p => p.id === l.lower || p.id === l.upper).reduce((t, p) => t + p.rgba.filter((v, i) => i % 4 === 3 && v >= 128).length, 0), most = Math.max(...LEGS.map(ink));
    // (a bit that looks out behind another leg doesn't walk by itself)
    const legs = LEGS.filter(l => ink(l) >= 0.15 * most && r.c.rig.parts.some(p => p.id === l.lower)), n = r.an.frames.length, at = legs.map(l => r.an.frames.map(p => footOf(r.c.rig, p, l))), ground = at.map(f => Math.max(...f.map(q => q.y)));
    const moves = [], off = Math.max(1, Math.round(0.04 * r.c.f.h)), floor = R.restInfo(r.c.rig).by;
    // (a far leg whose foot is behind something doesn't stand on the ground)
    at.forEach((f, k) => ground[k] < floor - 0.12 * r.c.f.h || f.forEach((q, i) => { const next = f[(i + 1) % n]; if (q.y === ground[k] && next.y === ground[k] && next.x < q.x + 1) moves.push([k, i, q.x - next.x, q, next]); }));
    const d = moves.map(m => m[2]).sort((a, b) => a - b)[moves.length >> 1];
    steps += moves.length;
    // (the row it stands on, moved back by that much, is where it stands in the next frame, or a pixel beside)
    for (const [k, i, v, q, next] of moves) if (next.a > q.e - d + off || next.e < q.a - d - off) slide.push(`${r.name}[${i}] ${legs[k].id} ${v}≠${d}`);
    all += n; for (let i = 0; i < n; i++) { const up = at.filter((f, k) => f[i].y < ground[k] - Math.max(1, Math.floor(r.c.f.h / 40))).length; if (legs.length > 2 && up > 0.8 * legs.length) both.push(`${r.name}[${i}] ${up}/${legs.length}`); }
    if (Math.max(...r.an.frames.map(p => p.y)) - Math.min(...r.an.frames.map(p => p.y)) > Math.max(2, 0.035 * r.c.f.h)) level.push(r.name);
  }
  check(slide.length <= 0.01 * steps && steps > 100, `爬：踩地的脚每帧往后退一样多，不打滑（${steps} 步）${slide.length ? `：${slide.slice(0, 5).join("、")}（${slide.length} 处）` : ""}`);
  check(both.length <= 0.01 * all, `爬：两组腿轮流，总有一组踩在地上${both.length ? `：${both.slice(0, 4).join("、")}（${all} 帧里 ${both.length} 帧）` : ""}`);
  check(!level.length, `爬：身体几乎是平的${level.length ? `：${level.join("、")}` : ""}`);
}
{
  const box = (r, i) => { const f = r.fr[i]; let x0 = f.w, x1 = -1, y0 = f.h; for (let k = 0; k < f.w * f.h; k++) if (solid(f, k)) { x0 = Math.min(x0, k % f.w); x1 = Math.max(x1, k % f.w); y0 = Math.min(y0, (k / f.w) | 0); } return { x0: x0 - f.ax, x1: x1 - f.ax, h: f.by + 1 - y0, w: x1 - x0 + 1 }; };
  const hit = runs.filter(r => r.id === "swing").filter(r => { const a = box(r, 0), b = box(r, 6), n = r.an.frames.length; return !(b.x1 - a.x1 >= Math.max(1, 0.05 * r.c.f.w) && r.an.frames[0].x === 0 && r.an.frames[n - 1].x === 0 && differ(R.renderPose(r.c.rig, r.an.frames[0], { margin: 0 }).all, R.renderPose(r.c.rig, {}, { margin: 0 }).all) === 0); });
  check(!hit.length, `攻击：从站着开始，第 7 帧打到前面，最后回到原处${hit.length ? `：${hit.map(r => r.name).join("、")}` : ""}`);
  const dead = runs.filter(r => r.id === "death"), up = [];
  for (const r of dead) {
    const { map } = R.posePlacements(r.c.rig, r.an.frames.at(-1)), ground = R.restInfo(r.c.rig).by, size = m => m.spr.w * m.spr.h, big = Math.max(...["body", "abdomen"].map(id => (map.get(id) ? size(map.get(id)) : 0)));
    // (a pincer counts with its finger)
    const gapOf = (at, id) => { const m = at.get(id), f = at.get(id.replace("claw", "finger")); return m && m.spr.w ? ground - Math.max(m.y + m.spr.h - 1, f && f.spr.w ? f.y + f.spr.h - 1 : -Infinity) : Infinity; }, stood = R.posePlacements(r.c.rig, {}).map, low = 0.1 * r.c.f.h;   // (it may lie on one of its legs)
    // one of body and hind body lies on the ground (a shell sits on the body, the waist of an ant hangs between its two ends), the other is not higher than it was
    if (Math.min(...["body", "abdomen"].filter(id => map.get(id) && size(map.get(id)) > 0.1 * big).map(id => gapOf(map, id))) > Math.max(2, low)) up.push(`${r.name} 身体不在地上`);
    for (const id of ["body", "abdomen"]) if (map.get(id) && size(map.get(id)) > 0.5 * big && gapOf(map, id) > Math.max(2, low, gapOf(stood, id))) up.push(`${r.name} ${id} 离地 ${gapOf(map, id)}`);
    // (a pincer lies on either of its fingers and is held by its arm, a tail may lie in a bow)
    for (const id of ["tail2", "tail3", "claw_front", "claw_back"]) if (map.get(id) && gapOf(map, id) < Infinity && gapOf(map, id) > Math.max(2, 0.17 * r.c.f.h)) up.push(`${r.name} ${id} 离地 ${gapOf(map, id)}`);
    const last = R.renderPose(r.c.rig, r.an.frames.at(-1), { margin: 0 }).all, rest = R.renderPose(r.c.rig, {}, { margin: 0 }).all; let all = 0; for (let i = 0; i < rest.w * rest.h; i++) all += solid(rest, i); if (differ(last, rest) < 0.25 * all) up.push(`${r.name} 没有倒下`);
  }
  check(!up.length, `死亡：最后身体、肚子、尾巴、钳子都躺在地上${up.length ? `：${up.slice(0, 6).join("、")}（${up.length} 处）` : ""}`);
}

// ── whose picture is it ──
{
  const sorts = SORTS.filter(w => w !== "toon"), ask = (from, n, what) => { const r = { n, found: 0, human: 0, other: 0 }; for (let s = from; s < from + n; s++) { const q = guessKind(spiderFigure(s, { what: what || sorts[s % sorts.length] }).f); if (q.id === "spider") r.found++; else if (q.id !== "human") r.other++; else if (q.sure) r.human++; } return { ...r, text: `${r.found} 只认出来了，${n - r.found - r.human - r.other} 只说拿不准，${r.human} 只当成了人，${r.other} 只当成了别的` }; }, a = ask(33001, 300), t = ask(33301, 100, "toon");
  // (a mantis stands upright: some are taken for a person. The stubby ones of small games are as round as a slime, or as tall as a person)
  // (other: 14 with all six kinds there, mostly snake and slime; it was 9 when only the slime was)
  check(a.found >= 215 && a.human <= 9 && a.other <= 18 && t.found >= 30 && t.human <= 25 && t.other <= 25, `300 只：${a.text}；100 只圆滚滚的卡通样子：${t.text}`);
  const n = 800, people = Array.from({ length: n }, (_, i) => guessKind(castFigure(21001 + i).f)), slimes = Array.from({ length: 300 }, (_, i) => guessKind(slimeFigure(21001 + i).f));
  check(people.every(r => r.id !== "spider" && r.scores.spider < 0.35) && slimes.every(r => r.id !== "spider" && r.scores.spider < 0.35), `${n} 个假人、300 个史莱姆：没有一个像「很多腿的」`);
}
{
  const c = cuts.reduce((a, b) => (b.f.h > a.f.h ? b : a)), t = performance.now();
  for (let i = 0; i < 5; i++) spider.rigFromLabels({ ...c.f, rgba: c.f.rgba.slice() }, c.lab, c.J);
  const cut = (performance.now() - t) / 5, fresh = { ...c.rig, parts: c.rig.parts.map(p => ({ ...p, rgba: p.rgba.slice() })) }, u = performance.now();
  for (const id of ["walk", "idle", "swing", "death"]) spider.animationFor(fresh, id, {});
  const all = performance.now() - u;
  check(all < 1000, `${c.f.w}×${c.f.h}：切好的做成骨骼 ${cut.toFixed(0)} 毫秒，四个动作 ${all.toFixed(0)} 毫秒`);
}
// ── without its numbers the cut is made by the outline alone: worse, but it works and says so ──
{
  const { spider: bare } = await import("../shared/bodies/spider.js?bare"), r = score(34001, 40, {}, bare);
  check(!bare.net.awake() && r.mean > 0.35, `数据没加载上的时候只看外形：${r.text}`);
}

console.log(fails ? `\n${fails} 项没通过` : `\n全部通过（${((performance.now() - t0) / 1000).toFixed(1)} 秒）`);
process.exit(fails ? 1 : 0);
