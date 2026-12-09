// node pixel/test/robe.test.mjs — figures in long robes and figures that hold something in the picture itself (shared/slice.js,
// shared/rig.js), and: no template may ever fail, whatever parts are missing
import { SLICE_PARTS, guessJoints, guessLabels, rigFromLabels, ready } from "../shared/slice.js";
import { STANDARD_PARTS, renderPose, restInfo, animationFor, posePlacements, canvasForAnimation, bakeAnimation, isCut, isRobe, groundPose } from "../shared/rig.js";
import { oldAnimationFor } from "../shared/rig-old.js";
import { cleanPose } from "../lib/rig-routes.mjs";
import { chibi, side, mage, gown, guard, fencer } from "./slice-figures.mjs";
await ready();

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "OK  " : "FAIL"} ${msg}`); if (!ok) fails++; };
function rng(seed) { return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296); }
const t0 = Date.now(), L = Object.fromEntries(SLICE_PARTS.map((p, i) => [p.id, i + 1])), ACTS = ["walk", "idle", "swing", "death"];
const key = (a, i) => (a[i * 4 + 3] < 128 ? -1 : (a[i * 4] << 16) | (a[i * 4 + 1] << 8) | a[i * 4 + 2]);
const cut = f => { const J = guessJoints(f), lab = guessLabels(f, J), r = rigFromLabels(f, lab, J); return { f, J, lab, ...r }; };
const restDiff = ({ rig, f }) => { const i0 = restInfo(rig), r = renderPose(rig, {}, { canvas: { x0: 0, y0: 0, w: f.w, h: f.h, ax: i0.ax, by: i0.by } }).all; let d = 0; for (let i = 0; i < f.w * f.h; i++) if (key(r.rgba, i) !== key(f.rgba, i)) d++; return d; };
const bottom = v => v.y + v.spr.h - 1;

// ─── the cut ───
for (const [name, g, robe, holds, least] of [["长袍法师", mage, true, true, 0.95], ["拖地长裙", gown, true, false, 0.95], ["拿长矛的", guard, false, true, 0.95], ["拿剑的", fencer, false, true, 0.95], ["大头短腿", chibi, false, false, 0.85], ["正侧面", side, false, false, 0.85]]) {
  // (the answers know no feet and have the knee where the clothes show it: each leg counts as one. Where knee and ankle are: slice.test.mjs)
  const c = cut(g.f), ids = c.rig.parts.map(p => p.id), plain = v => ([L.foot_front, L.leg_front_upper].includes(v) ? L.leg_front_lower : [L.foot_back, L.leg_back_upper].includes(v) ? L.leg_back_lower : v), n = c.lab.filter((v, i) => g.truth[i] && plain(v) === plain(g.truth[i])).length / g.truth.filter(v => v).length;
  check(n >= least && restDiff(c) === 0, `${name}：${Math.round(n * 100)}% 的像素分对了，站着 = 站立图`);
  check(isCut(c.rig) && isRobe(c.rig) === robe && Boolean(c.J.held) === holds && ids.includes("held") === holds, `${name}：${robe ? "是袍子" : "不是袍子"}，${holds ? "手里有东西" : "手里没东西"}`);
  check(robe === !ids.some(id => /^leg_.*_upper$/.test(id)) && !(robe && c.report.warnings.length), `${name}：${robe ? "没有编出来的大腿，也不啰嗦" : "有大腿"}`);
  if (holds) {
    const right = c.lab.filter((v, i) => (v === L.held) === (g.truth[i] === L.held) || !g.truth[i]).length / c.lab.length, p = c.rig.parts.find(q => q.id === "held");
    // one piece, also where the hand covers it
    const seen = new Uint8Array(p.w * p.h), st = [];
    for (let i = 0; i < seen.length && !st.length; i++) if (p.rgba[i * 4 + 3] >= 128) { st.push(i); seen[i] = 1; }
    while (st.length) { const i = st.pop(); for (const d of [-1, 1, -p.w, p.w, -p.w - 1, 1 - p.w, p.w - 1, p.w + 1]) { const j = i + d; if (j >= 0 && j < seen.length && !seen[j] && Math.abs(j % p.w - i % p.w) < 2 && p.rgba[j * 4 + 3] >= 128) { seen[j] = 1; st.push(j); } } }
    check(right > 0.99 && seen.every((v, i) => v || p.rgba[i * 4 + 3] < 128) && p.parent === "arm_back_lower" && p.z < 2, `${name}：手里的东西是完整的一件，挂在远侧的手上，画在手指后面`);
  }
}
{
  // painted by hand: the same thing given to the near hand; a held thing without any joint
  const c = cut(guard.f), J = { ...c.J, held: { ...c.J.hand_front } }, r = rigFromLabels(c.f, c.lab, J), p = r.rig.parts.find(q => q.id === "held");
  check(p.parent === "arm_front_lower" && p.z > 8 && p.z < 8.5 && restDiff({ rig: r.rig, f: c.f }) === 0, "握的地方拖到近侧手上：东西就跟着近侧的手，画在身体前面");
  const { held: _, ...old } = c.J, q = rigFromLabels(c.f, c.lab, old);
  check(q.rig.parts.find(v => v.id === "held").parent === "arm_back_lower" && restDiff({ rig: q.rig, f: c.f }) === 0, "没有握点：挂到离它最近的手上");
}

// ─── the motion ───
for (const [name, g] of [["长袍法师", mage], ["拖地长裙", gown], ["拿长矛的", guard], ["拿剑的", fencer]]) {
  const { rig, f } = cut(g.f), H = f.h, by = restInfo(rig).by, at = p => posePlacements(rig, p).map, rest = at({}), robe = isRobe(rig), holds = rest.has("held");
  for (const weapon of [undefined, { aim: -45, reach: 0.5 * H }]) for (const id of ACTS) {
    const an = animationFor(rig, id, { weapon }), low = an.frames.map(p => Math.max(...[...at(p).values()].filter(v => v.spr.w).map(v => bottom(v) - by)));
    check(low.every(v => v <= 0) && low.filter(v => v === 0).length >= (holds || robe ? 1 : an.frames.length), `${name}：${id}${weapon ? " 拿库里的剑" : ""} 没有一帧有东西低于地面（${low.join(" ")}）`);
    if (holds && id !== "death") {
      // in the hand: the same point of the forearm all the time
      const off = an.frames.map(p => { const m = at(p), a = m.get("arm_back_lower"), h = m.get("held"), r = -a.angle * Math.PI / 180, x = h.P.x - a.P.x, y = h.P.y - a.P.y; return [x * Math.cos(r) - y * Math.sin(r), x * Math.sin(r) + y * Math.cos(r)]; });
      const r0 = [rest.get("held").P.x - rest.get("arm_back_lower").P.x, rest.get("held").P.y - rest.get("arm_back_lower").P.y];
      check(off.every(o => Math.hypot(o[0] - r0[0], o[1] - r0[1]) <= 1.01), `${name}：${id}${weapon ? " 拿库里的剑" : ""} 手里的东西一直在手里`);
    }
  }
  const walk = animationFor(rig, "walk").frames.map(at);
  if (rest.has("leg_front_lower") && robe) {
    const x = s => walk.map(m => m.get(`leg_${s}_lower`).P.x), up = s => walk.map(m => by - bottom(m.get(`leg_${s}_lower`))), n = x("front"), u = up("front"), k = x("back"), v = up("back");
    const d = n[0] - n[1];
    check(d >= 2 && [0, 1, 2, 3].every(i => n[i] - n[i + 1] === d && k[(i + 4) % 8] - k[(i + 5) % 8] === d) && u.slice(0, 5).every(q => q === 0) && Math.max(...u) >= 1 && [0, 1, 2, 3, 4].every(i => v[(i + 4) % 8] === 0), `${name}：两只鞋在下摆下面轮流迈步，踩地的不打滑（近 ${n.join(" ")}，抬 ${u.join(" ")}）`);
  }
  if (robe) {
    const hem = animationFor(rig, "walk").frames.map(p => p.bend?.skirt?.x || 0), y = walk.map(m => m.get("head").P.y);
    check(Math.max(...hem) - Math.min(...hem) >= 2 && Math.max(...y) - Math.min(...y) >= 2, `${name}：走路下摆左右摆（${hem.join(" ")}），头上下动（${y.join(" ")}）`);
  }
  if (holds) {
    const sw = animationFor(rig, "swing").frames.map(at), tip = m => { const h = m.get("held"); return h.x + h.spr.w - 1; }, t = sw.map(tip), hit = t.indexOf(Math.max(...t));
    check(hit > 4 && t[hit] - t[0] >= 0.2 * H && (g === fencer || t.filter(v => v >= t[hit] - 1).length >= 2) && Math.abs(t.at(-1) - t[0]) <= 0.12 * H, `${name}：没选库里的武器，就用手里的东西打：蓄力、打出去、停一下、收回（最前面的像素 ${t.join(" ")}）`);
    check(["head", "torso", "arm_front_lower", "arm_back_lower", "held"].every(k => { const a = sw[0].get(k), b = rest.get(k); return a.P.x === b.P.x && a.P.y === b.P.y && a.angle === b.angle; }), `${name}：攻击从站着的样子开始`);
    if (g !== fencer) { const s = walk.map(m => m.get("held")), st = [0, 1, 2].map(i => s[i].P.x - s[i + 1].P.x); check(st.every(v => v === st[0] && v >= 2) && s.every(v => v.angle === 0) && [0, 1, 2, 3].every(i => bottom(s[i]) === bottom(rest.get("held"))), `${name}：走路拄着，点在地上的时候不滑（每帧退 ${st[0]}）`); }
  }
  // lying: everything big rests on the ground (the same test as in slice.test.mjs)
  const de = animationFor(rig, "death"), rests = bakeAnimation(rig, de).frames.slice(-2).map(({ all: q }) => { let n = 0, on = 0; for (let x = 0; x < q.w; x++) for (let y = q.h - 1; y >= 0; y--) if (q.rgba[(y * q.w + x) * 4 + 3] >= 128) { n++; if (q.by - y <= 3) on++; break; } return on / n; });
  const high = de.frames.slice(-2).map(p => Math.max(...["torso", "head", "skirt", "leg_front_lower", "held"].map(k => at(p).get(k)).filter(v => v && v.spr.w).map(v => by - bottom(v)))), end = at(de.frames.at(-1));
  check(rests.every(v => v >= 0.7) && high.every(v => v <= 2), `${name}：躺下以后整个人贴着地（${rests.map(v => Math.round(v * 100) + "%").join(" ")}，头 / 身体 / 袍子 / 腿 / 手里的东西最多离地 ${Math.max(...high)} 像素）`);
  const top = Math.min(...[...end.values()].filter(v => v.spr.w && v.id !== "head").map(v => v.y));
  check(by - top <= 0.5 * H && Math.round(end.get("torso").angle) === -90, `${name}：躺平了，没有东西竖着（最高 ${by - top}，身高 ${H}）`);
  if (holds) { const h = end.get("held"); check(h.spr.h <= 0.35 * H || h.spr.w > 2 * h.spr.h, `${name}：手里的东西掉在地上躺平（${h.spr.w}×${h.spr.h}）`); }
}

// ─── feet painted below a robe, a robe painted over the legs (an AI does that through cut_skeleton) ───
{
  const c = cut(mage.f), parts = q => JSON.stringify(q.rig.parts.map(p => ({ ...p, rgba: [...p.rgba] }))), tries = [["front"], ["back"], ["front", "back"]].map(sides => rigFromLabels(c.f, c.lab.map(v => { const s = sides.find(s => v === L[`leg_${s}_lower`]); return s ? L[`foot_${s}`] : v; }), c.J));
  check(c.lab.includes(L.leg_front_lower) && tries.every(t => parts(t) === parts(c)) && tries[2].report.warnings.some(w => /长袍/.test(w)), "长袍法师：鞋子涂成「脚」，骨骼和自动切的一样，说一声");
  // (no shoes in the picture: the hem painted to feet)
  const g = cut(gown.f), low = Math.max(...g.lab.map((v, i) => (v ? Math.floor(i / g.f.w) : 0))), bad = ["front", "back"].filter(s => { const { rig } = rigFromLabels(g.f, g.lab.map((v, i) => (v && Math.floor(i / g.f.w) > low - 3 ? L[`foot_${s}`] : v)), g.J); return !isRobe(rig) || !rig.parts.some(p => p.id === `leg_${s}_lower`) || restDiff({ rig, f: g.f }) || !ACTS.every(id => animationFor({ ...rig, slice: true }, id).frames.length); });
  check(!bad.length, `拖地长裙：下摆涂成「脚」，也切得成${bad.length ? `（${bad}）` : ""}`);
}
for (const [name, g] of [["大头短腿", chibi], ["正侧面", side]]) {
  const c = cut(g.f), bad = [];
  for (const joints of [c.J, { ...c.J, ankle_front: null, ankle_back: null }, { ...c.J, knee_front: null, knee_back: null, ankle_front: null, ankle_back: null, hip_front: null, hip_back: null }]) for (const s of ["front", "back"]) {
    // (only a shoe of one side looks out)
    const f = g.f, lab = c.lab.map(v => (/^(leg|foot)_/.test(SLICE_PARTS[v - 1]?.id) && v !== L[`foot_${s}`] ? L.skirt : v)), { rig } = rigFromLabels(f, lab, joints), ids = rig.parts.map(p => p.id);
    if (!lab.includes(L[`foot_${s}`])) continue;
    if (!isRobe(rig) || ids.some(id => /^foot_/.test(id)) || !ids.includes(`leg_${s}_lower`) || restDiff({ rig, f }) || !ACTS.every(id => bakeAnimation(rig, animationFor({ ...rig, slice: true }, id)).frames.length)) bad.push(s);
    const p = rig.parts.find(q => q.id === `leg_${s}_lower`); if (p.pivot.y > p.h || p.pivot.y < -0.12 * rig.height) bad.push(`${s} 的鞋子转的地方不对 ${p.pivot.y}`);
  }
  check(!bad.length, `${name}：裙摆涂到地、只露出脚，也切得成，鞋子在脚踝那儿转${bad.length ? `（${bad.join("、")}）` : ""}`);
}

// ─── bent cloth ───
{
  const { rig } = cut(mage.f), p = rig.parts.find(q => q.id === "skirt"), base = posePlacements(rig, {}).map.get("skirt"), colors = new Set(Array.from({ length: p.w * p.h }, (_, i) => key(p.rgba, i)));
  const s = posePlacements(rig, { bend: { skirt: { x: -3 } } }).map.get("skirt"), q = posePlacements(rig, { bend: { skirt: { x: 4, fold: 9 } } }).map.get("skirt"), count = v => Array.from({ length: v.spr.w * v.spr.h }, (_, i) => key(v.spr.rgba, i)).filter(c => c >= 0);
  check(s.x === base.x - 3 && s.spr.h === base.spr.h && count(s).length === count(base).length && q.x >= base.x && count(q).length < count(base).length && [...count(s), ...count(q)].every(c => colors.has(c)), "下摆摆动：上沿不动，像素一个不少；收窄：只少不变色");
  const c = cleanPose({ bend: { skirt: { x: 2.4, fold: -3 }, "坏名字": { x: 1 }, cape: "x" } });
  check(JSON.stringify(c.bend) === '{"skirt":{"x":2.4,"fold":0}}' && cleanPose({}).bend === undefined, "存的时候下摆也留着，乱的丢掉");
}

// ─── any parts missing ───
{
  const r = rng(11), weapons = [undefined, { aim: -45, reach: 30 }];
  let runs = 0;
  const errors = new Map(), tryAll = (name, rig) => {
    for (const weapon of weapons) for (const id of ACTS) {
      runs++;
      try {
        const an = animationFor(rig, id, { weapon });
        if (!an.frames.length) throw new Error("no frames");
        for (const p of an.frames) if (![p.x, p.y, ...Object.values(p.rot), ...Object.values(p.shift || {}).flatMap(s => [s.x, s.y]), ...Object.values(p.bend || {}).flatMap(s => [s.x || 0, s.fold || 0])].every(Number.isFinite)) throw new Error("not a number");
        const cv = canvasForAnimation(rig, an.frames);
        if (runs % 7 === 0) for (const p of an.frames) renderPose(rig, p, { canvas: cv });
        groundPose(rig, an.frames[0]);
        if (runs % 5 === 0) oldAnimationFor(rig, id, { weapon });
      } catch (e) { errors.set(`${name} ${id}${weapon ? "+w" : ""}: ${e.message}`, (errors.get(`${name} ${id}: ${e.message}`) || 0) + 1); }
    }
  };
  for (const [name, g] of [["mage", mage], ["gown", gown], ["guard", guard], ["fencer", fencer], ["chibi", chibi], ["side", side]]) {
    const { rig, lab, J, f } = cut(g.f), ids = rig.parts.map(p => p.id);
    const sheet = { ...rig, parts: rig.parts.filter(p => p.id !== "skirt" && p.id !== "held").map(p => ({ ...p, z: STANDARD_PARTS[p.id].z })) };   // as from an AI parts sheet
    const sets = [[], ...ids.map(id => [id]), ...ids.map(id => ids.filter(q => q !== id)), ...Array.from({ length: 6 }, () => ids.filter(() => r() < 0.6))];
    for (const keep of sets) {
      const of = q => ({ ...q, parts: q.parts.filter(p => keep.includes(p.id)) });
      tryAll(name, { ...of(rig), slice: true });
      if (r() < 0.3) tryAll(name, of(rig));
      tryAll(`${name} sheet`, of(sheet));
      // painted like that: the other pixels belong to the head, some joints are missing
      const l = lab.map(v => (v && !keep.includes(SLICE_PARTS[v - 1].id) ? L[keep[0] || "torso"] : v)), j = Object.fromEntries(Object.entries(J).map(([k, v]) => [k, r() < 0.25 ? null : v])), x = rigFromLabels(f, l, j);
      if (restDiff({ rig: x.rig, f })) errors.set(`${name}: painted ${keep} doesn't stand as drawn`, 1);
      tryAll(`${name} painted`, { ...x.rig, slice: true });
    }
  }
  check(!errors.size, `少哪些部件都行：${runs} 次（六个人物，切的 / 部件图的 / 涂的，有武器 / 没武器，四个动作）都做得出来${errors.size ? `\n     ${[...errors.keys()].slice(0, 12).join("\n     ")}` : ""}`);
}

console.log(fails ? `${fails} 项没过` : `全部通过（${((Date.now() - t0) / 1000).toFixed(1)} 秒）`);
process.exit(fails ? 1 : 0);
