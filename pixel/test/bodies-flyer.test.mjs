// node pixel/test/bodies-flyer.test.mjs — 会飞的 (shared/bodies/flyer.js): the cut of made-up ones it has never seen, beating wings, the four actions
import fs from "node:fs";
import * as R from "../shared/rig.js";
import { look, realSize } from "../shared/cut.js";
import { flyer } from "../shared/bodies/flyer.js";
import { flyerFigure, flyerScore, SORTS, LATE } from "./bodies/flyer-figures.mjs";
import { castFigure } from "./cast-figures.mjs";
import { guessKind } from "../shared/bodies.js";
import { slimeFigure } from "./bodies/slime-figures.mjs";
import { checkKind, cutOf, differ, solid } from "./bodies-check.mjs";

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "OK  " : "FAIL"} ${msg}`); if (!ok) fails++; };
const t0 = performance.now(), pct = v => `${(100 * v).toFixed(1)}%`;
const figures = [];
for (const [name, want] of [["蝙蝠 举翅", { sort: "bat", wings: "up", H: 40 }], ["蝙蝠 正面", { sort: "bat", wings: "spread", H: 30 }], ["鸟 站着", { sort: "bird", wings: "folded", H: 36 }], ["幽灵", { sort: "ghost", H: 32 }], ["黄蜂", { sort: "wasp", wings: "up", H: 34 }], ["眼睛", { sort: "eye", wings: "none", H: 28 }],
  ["鸟 举翅", { sort: "bird", wings: "up", H: 48 }], ["鸟 翅膀往下", { sort: "bird", wings: "down", H: 44 }], ["鸟 往后", { sort: "bird", wings: "back", H: 30 }], ["鸟 展开", { sort: "bird", wings: "spread", H: 52 }], ["蝙蝠 往下", { sort: "bat", wings: "down", H: 46 }], ["蝙蝠 收着", { sort: "bat", wings: "folded", H: 40 }], ["眼睛 有翅膀", { sort: "eye", wings: "up", H: 44 }],
  ["蝴蝶", { sort: "butterfly", wings: "up", H: 40 }], ["蜜蜂", { sort: "bee", wings: "back", H: 24 }], ["水母", { sort: "jelly", H: 50 }], ["小蝙蝠", { sort: "bat", wings: "up", H: 18, line: 1 }], ["小鸟", { sort: "bird", wings: "folded", H: 16 }], ["没描边的鸟", { sort: "bird", wings: "up", H: 40, line: 0 }], ["130 像素的蝙蝠", { sort: "bat", wings: "up", H: 130, line: 2 }], ["130 像素的鸟", { sort: "bird", wings: "folded", H: 120 }], ["幽灵 尾巴", { sort: "ghost", hem: "wisp", H: 64 }], ["小幽灵", { sort: "ghost", H: 17 }]]) figures.push({ ...flyerFigure(77, want), name });
for (let s = 1; s <= 8; s++) { const g = flyerFigure(s); figures.push({ ...g, name: `#${s}${g.what.sort === "eye" ? " 眼睛" : ""}` }); }
const { cuts, runs } = await checkKind(check, flyer, figures);
const cut = name => cuts.find(c => c.name === name), run = (name, id) => runs.find(r => r.c.name === name && r.id === id), area = p => { let n = 0; for (let i = 0; i < p.w * p.h; i++) if (p.rgba[i * 4 + 3] >= 128) n++; return n; };

// ── the cut against the truth ──
for (const [title, first, n, want, mean, few] of [[`${new Set([...SORTS, ...LATE]).size} 种样子，没见过的图`, 9001, 200, {}, 0.965, 0.2], [`其中后来才加进去练的 ${LATE.length} 种`, 30001, 120, { late: true }, 0.96, 0.25]]) {
  let sum = 0, low = 0, worst = 1, ms = 0;
  for (let s = first; s < first + n; s++) { const g = flyerFigure(s, want), a = performance.now(), l = flyer.guessLabels(g.f, flyer.guessJoints(g.f)); ms += performance.now() - a; const v = flyerScore(g, l).all; sum += v; worst = Math.min(worst, v); if (v < 0.95) low++; }
  check(sum / n > mean && low <= few * n, `${title}（${n} 张）：平均 ${pct(sum / n)} 的像素分对，${pct(low / n)} 的图不到 95%，最差 ${pct(worst)}，每张 ${(ms / n).toFixed(0)} 毫秒`);
}

// ── does it look like one? (people never, the others rarely) ──
{
  const score = f => flyer.looksLike(look(realSize(f).frame)).score, all = (n, first, make) => Array.from({ length: n }, (_, i) => score(make(first + i).f));
  const own = all(200, 20001, flyerFigure), man = all(900, 1, castFigure), odd = [["back", "wings"], ["cape", true], ["holds", "staff"], ["holds", "spear"], ["lower", "gown"], ["hat", "wide"]].flatMap(([k, v]) => all(60, 5001, s => castFigure(s, { [k]: v }))), blob = all(300, 1, slimeFigure), top = ["crown", "feeler", "horn", "leaf"].flatMap(v => all(40, 900, s => slimeFigure(s, { top: v })));
  const over = (l, v) => l.filter(q => q >= v).length;
  check(over(own, 0.6) >= 0.88 * own.length, `像不像：${own.length} 个会飞的认出 ${over(own, 0.6)} 个，另外 ${over(own, 0.35) - over(own, 0.6)} 个说拿不准`);
  check(!over(man, 0.6) && over(man, 0.35) <= 0.01 * man.length && !over(odd, 0.6) && over(odd, 0.35) <= 0.02 * odd.length, `${man.length} 个人、${odd.length} 个有翅膀 / 披风 / 长杆 / 长袍的人：认错 ${over([...man, ...odd], 0.6)} 个，拿不准 ${over([...man, ...odd], 0.35)} 个`);
  check(over([...blob, ...top], 0.45) <= 6, `${blob.length + top.length} 个史莱姆（有的头上有东西）：像会飞的 ${over([...blob, ...top], 0.45)} 个`);
  // the made-up figures of every other kind there are (a new kind: run tools/seer/kinds/flyer-outline.mjs again)
  const dir = new URL("./bodies/", import.meta.url);
  for (const id of fs.readdirSync(dir).map(f => /^(\w+)-figures\.mjs$/.exec(f)?.[1]).filter(id => id && id !== "flyer" && id !== "slime").sort()) {
    const l = all(200, 20001, (await import(new URL(`${id}-figures.mjs`, dir).href))[`${id}Figure`]);
    // (a wyvern with its wings up has the outline of a big bird. The dragon is asked before the flyer, so what counts there is whose picture it is in the end)
    if (id === "dragon") { const draw = (await import(new URL("dragon-figures.mjs", dir).href)).dragonFigure; let got = 0; for (let s = 20001; s <= 20200; s++) if (guessKind(draw(s).f).id === "flyer") got++; check(got <= 6, `${l.length} 个 ${id}：自己看有 ${over(l, 0.6)} 个像会飞的，先问过龙以后认成会飞的 ${got} 个`); continue; }
    check(over(l, 0.6) <= 2 && over(l, 0.35) <= 8, `${l.length} 个 ${id}：认成会飞的 ${over(l, 0.6)} 个，有点像 ${over(l, 0.35)} 个`);
  }
}

// ── wings ──
{
  const box = (r, i, id) => { const m = R.posePlacements(r.c.rig, r.an.frames[i]).map, b = m.get("body").P, l = [id, `${id}_tip`].map(q => m.get(q)).filter(q => q && q.spr.w); return { top: b.y - Math.min(...l.map(q => q.y)), low: Math.max(...l.map(q => q.y + q.spr.h)) - b.y, h: Math.max(...l.map(q => q.y + q.spr.h)) - Math.min(...l.map(q => q.y)) }; };
  const list = runs.filter(r => r.id === "walk" && r.c.rig.parts.some(p => p.id === "wing_front") && r.c.f.h >= 24), bad = list.filter(r => {
    const b = r.an.frames.map((_, i) => box(r, i, "wing_front")), range = Math.max(...b.map(q => q.top)) - Math.min(...b.map(q => q.top)), hs = b.map(q => q.h), w = r.c.rig.parts.find(p => p.id === "wing_front"), big = Math.max(w.w, w.h);
    return range < 0.3 * big || Math.min(...hs) > 0.8 * Math.max(...hs);
  });
  check(list.length >= 12 && bad.length <= 1, `扇翅膀：${list.length} 个里翅膀都有高有低，而且形状会变（不是一块板子在转）${bad.length ? `，除了：${bad.map(r => r.c.name).join("、")}` : ""}`);
  // the body goes against the wings: up while they are down (insects' wings are too fast for that)
  const against = ["蝙蝠 举翅", "蝙蝠 正面", "鸟 举翅", "鸟 展开", "蝙蝠 往下"].map(n => run(n, "walk")).filter(r => { const mid = r.an.frames.map((_, i) => { const m = R.posePlacements(r.c.rig, r.an.frames[i]).map, l = [m.get("wing_front"), m.get("wing_front_tip")].filter(q => q && q.spr.w); return l.reduce((t, q) => t + q.y + q.spr.h / 2, 0) / l.length - m.get("body").P.y; }), y = r.an.frames.map(p => p.y || 0), low = mid.indexOf(Math.max(...mid)), high = mid.indexOf(Math.min(...mid)); return !(y[low] < y[high]); });
  check(!against.length, `翅膀在下面的时候身体在高处，翅膀举起来身体往下沉${against.length ? `，除了：${against.map(r => r.c.name).join("、")}` : ""}`);
  // the far wing that can't be seen is there, and behind
  const far = cuts.filter(c => ["鸟 站着", "小鸟", "130 像素的鸟"].includes(c.name));
  check(far.length === 3 && far.every(c => c.rig.parts.some(p => p.id === "wing_front") && c.rig.parts.some(p => p.id === "wing_back") && c.rig.parts.find(p => p.id === "wing_back").z < c.rig.parts.find(p => p.id === "body").z), "收着翅膀的鸟：看不见的远侧翅膀也有，藏在后面");
}
{
  // nothing jumps in a loop: the body never moves further in one frame than it is allowed to
  const bad = runs.filter(r => r.id === "walk" || r.id === "idle").filter(r => { const y = r.an.frames.map(p => p.y || 0), most = Math.max(...y.map((v, i) => Math.abs(v - y[(i + 1) % y.length]))); return most > 0.1 * r.c.f.h + 2; });
  check(!bad.length, `循环的动作里身体没有突然跳一下${bad.length ? `：${bad.map(r => `${r.name} ${r.an.frames.map(p => p.y)}`).join("；")}` : ""}`);
  const high = runs.filter(r => r.id === "walk" && Math.max(...r.an.frames.map(p => -(p.y || 0))) > 0.3 * r.c.f.h + 3);
  check(!high.length, `飞的高度和站立图差不多${high.length ? `：${high.map(r => r.name).join("、")}` : ""}`);
  const stands = run("鸟 站着", "idle"), low = fr => { for (let i = fr.w * fr.h - 1; i >= 0; i--) if (solid(fr, i)) return Math.floor(i / fr.w) - fr.by; };
  check(stands.fr.every(f => low(f) === 0), "收着翅膀站着的鸟：待机时一直站在地上");
}

// ── attack and death ──
const span = (r, i, ids = null) => { let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; for (const m of R.posePlacements(r.c.rig, r.an.frames[i]).list) if (!ids || ids.includes(m.id)) { x0 = Math.min(x0, m.x); x1 = Math.max(x1, m.x + m.spr.w); y0 = Math.min(y0, m.y); y1 = Math.max(y1, m.y + m.spr.h); } return { x0, x1, y0, y1, w: x1 - x0, h: y1 - y0 }; };
{
  const trunk = ["body", "head"], bad = runs.filter(r => r.id === "swing").filter(r => { const at = i => { const b = span(r, i, trunk); return { x: (b.x0 + b.x1) / 2, low: b.y1 }; }, [a, back, hit, end] = [0, 3, 6, 10].map(at); return !(back.x < a.x && back.low < a.low && hit.x - a.x > 0.2 * Math.min(r.c.f.w, r.c.f.h) && Math.abs(end.x - a.x) < 0.2 * r.c.f.w + 2); });
  check(!bad.length, `攻击：先往后往上让，第 7 帧扑到前面，再回到原处${bad.length ? `：${bad.map(r => r.c.name).join("、")}` : ""}`);
}
{
  const bad = [], deaths = runs.filter(r => r.id === "death");
  for (const r of deaths) {
    const n = r.an.frames.length, ground = R.restInfo(r.c.rig).by + 1, was = R.posePlacements(r.c.rig, {}).map.get("body").spr.h, firm = /眼睛/.test(r.c.name), b = span(r, n - 1, ["body", "head"]), winged = r.c.rig.parts.some(p => /^wing/.test(p.id));
    if (b.y1 !== ground && span(r, n - 1, ["tail", "legs", "trail", "trail_tip"]).y1 !== ground) bad.push(`${r.c.name} 没着地`);
    if (winged ? b.h > 0.75 * r.c.f.h + 4 && b.h > b.w * 1.15 : b.h > (firm ? 0.75 : 0.3) * was + 3) bad.push(`${r.c.name} 没躺下（${b.w}×${b.h}）`);
    if (JSON.stringify(r.an.frames[n - 1]) !== JSON.stringify(r.an.frames[n - 2])) bad.push(`${r.c.name} 最后还在动`);
  }
  check(!bad.length, `死亡：掉到地上躺平，幽灵瘪下去${bad.length ? `：${bad.join("、")}` : ""}`);
}

// ── joints hold: what hangs on the body still touches it in every frame ──
{
  const bad = [];
  for (const r of runs.filter(q => q.c.f.h >= 24)) r.an.frames.forEach((p, i) => {
    const { map } = R.posePlacements(r.c.rig, p), px = m => { const s = new Set(); if (m) for (let k = 0; k < m.spr.w * m.spr.h; k++) if (m.spr.rgba[k * 4 + 3] >= 128) s.add(`${m.x + k % m.spr.w},${m.y + ((k / m.spr.w) | 0)}`); return s; };
    const meets = (a, b) => { for (const q of a) { const [x, y] = q.split(",").map(Number); for (let d = -1; d <= 1; d++) for (let e = -1; e <= 1; e++) if (b.has(`${x + e},${y + d}`)) return true; } return false; };
    for (const id of ["head", "wing_front", "wing_front_tip", "wing_back_tip", "tail", "trail", "trail_tip"]) { const m = map.get(id), up = m && map.get(m.part.parent); if (!m || !up || !m.spr.w || !up.spr.w) continue; if (!meets(px(m), px(up)) && meets(px(R.posePlacements(r.c.rig, {}).map.get(id)), px(R.posePlacements(r.c.rig, {}).map.get(m.part.parent)))) bad.push(`${r.name}[${i}] ${id}`); }
  });
  check(bad.length <= 2, `每一帧部件都连着，没有裂开${bad.length ? `：${bad.slice(0, 6).join("、")}（${bad.length} 处）` : ""}`);
}

// ── without the numbers of the net ──
{
  const { execFileSync } = await import("node:child_process"), url = new URL("../shared/bodies/flyer.js", import.meta.url).href, fig = new URL("./bodies/flyer-figures.mjs", import.meta.url).href;
  const code = `const { flyer } = await import(${JSON.stringify(url)}), { flyerFigure } = await import(${JSON.stringify(fig)}); console.error = () => {}; await flyer.ready("./nothing.js"); let ok = flyer.cutVersion() !== flyer.version && Boolean(flyer.note()); for (let s = 1; s <= 12; s++) { const f = flyerFigure(s).f, J = flyer.guessJoints(f), l = flyer.guessLabels(f, J), r = flyer.rigFromLabels(f, l, J); ok = ok && r.report.match === 1 && ["walk", "idle", "swing", "death"].every(id => flyer.animationFor(r.rig, id).frames.length > 3); } console.log(ok ? "ok" : "bad");`;
  check(execFileSync(process.execPath, ["--input-type=module", "-e", code], { encoding: "utf8" }).trim() === "ok", "认部件用的数据没有的时候也能切、能动，并且会说一声");
}
{
  const c = cut("130 像素的蝙蝠"), time = f => { const t = performance.now(); f(); return performance.now() - t; }, a = time(() => flyer.rigFromLabels(c.f, c.lab, c.J)), fresh = cutOf(flyer, flyerFigure(78, { sort: "bat", wings: "up", H: 130, line: 2 }).f).rig, b = time(() => ["walk", "idle", "swing", "death"].forEach(id => flyer.animationFor(fresh, id)));
  check(a < 400 && b < 1000, `130 高的：切一次 ${a.toFixed(0)} 毫秒，四个动作 ${b.toFixed(0)} 毫秒`);
}
check(differ(figures[0].f, flyerFigure(77, { sort: "bat", wings: "up", H: 40 }).f) === 0, "假图每次画出来都一样");

console.log(fails ? `\n${fails} 项没通过` : `\n全部通过（${((performance.now() - t0) / 1000).toFixed(1)} 秒）`);
process.exit(fails ? 1 : 0);
