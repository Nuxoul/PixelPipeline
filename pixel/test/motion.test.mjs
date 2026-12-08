// node pixel/test/motion.test.mjs — the motion library (shared/motion.js, presets/motions): every preset on 46 made-up people of all sorts, with and
// without a weapon; scripts that are broken or meant to break it; the same result twice; how long it takes
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { guessJoints, guessLabels, rigFromLabels, ready } from "../shared/slice.js";
import { restInfo, handFor, posePlacements, legAngles, renderPose, canvasForAnimation, autoLook, sideLook, motionTools } from "../shared/rig.js";
import { cleanMotion, motionFrames, checkMotion, motionUnits, MOTION_KINDS } from "../shared/motion.js";
import { KINDS } from "../shared/bodies.js";
import { castFigure } from "./cast-figures.mjs";
await ready();

let fails = 0;
const t0 = Date.now(), check = (ok, msg) => { console.log(`${ok ? "OK  " : "FAIL"} ${msg}`); if (!ok) fails++; }, few = list => `${list.length} 处：${list.slice(0, 4).join("；")}`;
const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "../presets/motions"), read = f => JSON.parse(fs.readFileSync(f, "utf8"));
const files = fs.readdirSync(path.join(DIR, "human")).filter(f => f.endsWith(".json")).sort(), presets = files.map(f => read(path.join(DIR, "human", f)));

// ─── the files ───
{
  const bad = presets.flatMap((p, i) => { const { motion, problems } = cleanMotion(p, "human"), w = []; if (!motion || problems.length) w.push(`${files[i]} ${problems.join()}`); if (p.id + ".json" !== files[i]) w.push(`${files[i]} 的 id 是 ${p.id}`); if (!p.name || !p.about || p.frames < 6 || p.frames > 14 || !MOTION_KINDS.includes(p.kind)) w.push(`${files[i]} 缺名字、说明，或者帧数不对`); if ((p.kind === "attack") !== Boolean(p.hit?.length)) w.push(`${files[i]} hit`); if (["move", "idle"].includes(p.kind) !== p.loop) w.push(`${files[i]} loop`); return w; });
  check(!bad.length && presets.length >= 30, `${presets.length} 个自带的动作，格式都对${bad.length ? " " + few(bad) : ""}`);
  check(new Set(presets.map(p => p.name)).size === presets.length, "名字不重复");
  check(presets.every(p => { const a = cleanMotion(p).motion; return JSON.stringify(cleanMotion(a).motion) === JSON.stringify(a); }), "收拾过的再收拾一遍还是一样");
}

// ─── every preset on 46 people ───
const sword = H => { const n = Math.max(12, Math.round(H * 0.42)), rgba = new Uint8ClampedArray(n * n * 4); for (let i = 0; i < n; i++) for (let a = -1; a <= 1; a++) if (i + a >= 0 && i + a < n) rgba.set([200, 210, 220, 255], ((n - 1 - i) * n + i + a) * 4); return { rgba, w: n, h: n, grip: { x: n * 0.15 + 0.5, y: n - n * 0.15 - 0.5 }, aim: -45 }; };
const WANT = [{ H: 35 }, { H: 210 }, { head: 0.62, H: 60 }, { head: 0.1, H: 130 }, { lower: "gown" }, { farArm: false }, { shield: true }, { holds: "staff" }, { holds: "bow", holder: "back" }, { holds: "sword", holder: "back" }, { cape: true, H: 64 }, {}, {}];
const people = Array.from({ length: 40 }, (_, i) => { const want = WANT[i % WANT.length], { f } = castFigure(5000 + i, want), J = guessJoints(f), rig = { ...rigFromLabels(f, guessLabels(f, J), J).rig, slice: true }; return { name: `${5000 + i}（高 ${rig.height}${motionUnits(rig).robe ? "，长袍" : ""}${motionUnits(rig).held ? "，拿" + motionUnits(rig).held.what : ""}）`, rig }; });
// … and legs of two parts, the foot on the shin (cuts from before there were feet), heads from 10 to 62 % of the height
const plain = { lower: "none", hat: null, holds: null, shield: false, cape: false, kind: "person", turn: 0.9, back: null, blade: false };
for (const [H, head] of [[60, 0.62], [60, 0.5], [130, 0.4], [60, 0.3], [60, 0.1], [36, 0.3]]) { const g = castFigure(7, { ...plain, H, head }); people.push({ name: `两节腿（高 ${H}，头占 ${100 * head}%）`, rig: { ...rigFromLabels(g.f, g.main, g.J).rig, slice: true } }); }
{
  const units = people.map(p => motionUnits(p.rig)), share = units.map((u, i) => u.L / people[i].rig.height);
  check(units.some(u => u.robe) && units.some(u => !u.farArm || !u.held) && units.some(u => u.held?.what === "pole") && units.some(u => u.held?.what === "blade") && Math.min(...units.map(u => u.height)) <= 40 && Math.max(...units.map(u => u.height)) >= 200, `试的人：高 ${Math.min(...units.map(u => u.height))} 到 ${Math.max(...units.map(u => u.height))}，腿占 ${Math.round(100 * Math.min(...share))}% 到 ${Math.round(100 * Math.max(...share))}%，长袍 ${units.filter(u => u.robe).length} 个，手里有东西 ${units.filter(u => u.held).length} 个`);
}
const wrong = [], weapon = [], hits = [], thrown = [], twice = [], times = {}, stills = [];
for (const { name, rig } of people) {
  const rest = restInfo(rig), U = motionUnits(rig), by = rest.by, W = sword(rig.height), I = motionTools.weaponInfo(rig, { weapon: W });
  for (const m of presets) for (const wp of [undefined, W]) {
    let r;
    const t = performance.now(), who = `${m.name}${wp ? "＋剑" : ""} ${name}`;
    try { r = motionFrames(rig, m, { weapon: wp }); } catch (e) { thrown.push(`${who} ${e.message}`); continue; }
    (times[m.id] ||= []).push(performance.now() - t);
    wrong.push(...checkMotion(rig, r).map(v => `${who} ${v}`));
    if (r.frames.length !== m.frames || r.fps !== m.fps || r.loop !== m.loop) wrong.push(`${who} 帧数、速度不对`);
    if (wp && rig.grip) r.frames.forEach((p, i) => { const h = handFor(rig, p), d = h ? h.dy + I.drop(h.angle) : 0; if (d > 0.5) weapon.push(`${who} 第 ${i + 1} 帧 ${d.toFixed(1)}`); });
    // a blow lands in front of the body: a hand, a foot or the weapon is further forward than anything was standing there
    // (not for a head of more than 55 % of the height: arms that short don't reach past it)
    // (who has a forearm: a skeleton, 5025, whose white arm lies on a white cape, is cut without one by the weights of cut version 8)
    if (!wp && !U.robe && rig.parts.some(p => /^arm_.*_lower$/.test(p.id)) && (rig.parts.find(p => p.id === "head")?.h || 0) <= 0.55 * rig.height) for (const h of m.hit || []) { const map = posePlacements(rig, r.frames[h - 1]).map, limb = [...map.values()].filter(q => /^(arm_.*_lower|foot_|held$|leg_.*_lower)/.test(q.id) && q.spr.w), body = map.get("torso"); if (Math.max(...limb.map(q => q.x + q.spr.w)) <= body.x + body.spr.w) hits.push(`${who} 第 ${h} 帧`); }
    if (JSON.stringify(r) !== JSON.stringify(motionFrames(rig, m, { weapon: wp }))) twice.push(who);
    if (new Set(r.frames.map(p => JSON.stringify(p))).size < Math.min(4, m.frames / 2)) stills.push(who);
  }
}
const n = people.length * presets.length * 2, all = Object.values(times).flat().sort((a, b) => a - b);
check(!thrown.length, `${n} 次都不出错${thrown.length ? " " + few(thrown) : ""}`);
check(!wrong.length, `膝盖肘不反弯，踩住的脚不滑，不低于地面也不悬空，循环接得上${wrong.length ? " " + few(wrong) : ""}`);
check(!weapon.length, `武器一帧都不低于地面${weapon.length ? " " + few(weapon) : ""}`);
check(!hits.length, `打中的那一帧，手脚在身体前面${hits.length ? " " + few(hits) : ""}`);
check(!twice.length && !stills.length, `算两遍一模一样，每个都真的在动${twice.length + stills.length ? " " + few([...twice, ...stills]) : ""}`);
check(all[all.length >> 1] < 60, `每个动作中间值 ${all[all.length >> 1].toFixed(1)} 毫秒，最慢 ${all.at(-1).toFixed(0)}（第一次画大图）`);

// ─── the feet: as drawn when he stands, forward when he goes ───
{
  const J = JSON.stringify, bad = []; let n = 0;
  for (const { name, rig } of people) {
    const foot = rig.parts.find(p => p.id === "foot_front");
    if (!foot || !motionUnits(rig).feet) continue;
    // (no second picture from the cut: the far foot will do)
    const far = rig.parts.find(p => p.id === "foot_back"), low = p => { for (let y = p.h - 1; y >= 0; y--) for (let x = 0; x < p.w; x++) if (p.rgba[(y * p.w + x) * 4 + 3] >= 128) return y; return 0; };
    const two = sideLook(rig) ? rig : { ...rig, parts: rig.parts.map(p => (p === foot ? { ...p, side: { rgba: far.rgba, w: far.w, h: far.h, pivot: { x: Math.floor(far.pivot.x) + p.pivot.x % 1, y: low(far) - low(p) + Math.floor(p.pivot.y) + p.pivot.y % 1 } } } : p)) };
    n++;
    for (const m of presets) {
      const r = motionFrames(two, m), word = r.frames.map(p => (p.look ? 1 : 0)).join(""), was = new Set(checkMotion(rig, motionFrames(rig, m)));
      if (!(m.kind === "idle" ? /^0+$/ : m.kind === "move" ? /^1+$/ : m.kind === "death" ? /^01+$/ : /^0*1*0*$/).test(word)) bad.push(`${m.name} ${name} ${word}`);
      bad.push(...checkMotion(two, r).filter(v => !was.has(v)).map(v => `${m.name} ${name} ${v}`));
      if (J(autoLook(two, r.frames, { act: m.kind, loop: m.loop })) !== J(r.frames.map(p => p.look || {}))) bad.push(`${m.name} ${name} 再算一遍不一样`);
    }
  }
  check(n >= 20 && !bad.length, `${n} 个人 × ${presets.length} 个动作：待机原样，移动朝前，别的动作最多换过去一次、换回来一次；膝盖、地面、脚滑都和原来一样好${bad.length ? " " + few(bad) : ""}`);
}

// ─── the rules of the script ───
const base = people.find(p => motionUnits(p.rig).feet && !motionUnits(p.rig).held && p.rig.height > 55).rig, run = (o, rig = base, opts) => { const c = cleanMotion({ format: "motion/1", id: "t", name: "t", kind: "other", frames: 5, ...o }); return { ...c, r: c.motion && motionFrames(rig, c.motion, opts) }; };
{
  const a = run({ keys: [{ f: 1 }, { f: 5 }] }), cv = canvasForAnimation(base, [...a.r.frames, {}]), pic = p => renderPose(base, p, { canvas: cv }).all.rgba;
  check(a.r.frames.every(p => Buffer.compare(Buffer.from(pic(p)), Buffer.from(pic({}))) === 0), "什么都不写 = 站着的样子，一个像素都不差");
  const elbow = cleanMotion({ format: "motion/1", kind: "other", frames: 3, keys: [{ f: 1, near: { arm: [40, -60] } }, { f: 3 }] });
  check(elbow.motion.keys[0].near.arm[1] === 0 && elbow.problems.some(p => /肘/.test(p)), "肘反着弯：改成 0，并且说");
  const far = run({ keys: [{ f: 1, hips: [0, 0.9], near: { foot: [-3, 0] }, far: { foot: [3, 0] } }, { f: 5, hips: [0, -0.84], near: { foot: [0, 0] }, far: { foot: [0, 0] } }] });
  check(!checkMotion(base, far.r).length, "够不着的脚、坐到脚上去：身体让一让，膝盖不反弯");
  const flip = run({ frames: 9, keys: [{ f: 1 }, { f: 3, hips: [0, 1], turn: -120, air: true }, { f: 5, hips: [0, 1], turn: -260, air: true }, { f: 7, hips: [0, -0.2], turn: -360, near: { foot: [-0.2, 0] }, far: { foot: [0.3, 0] } }, { f: 9, turn: 0, hips: [0, 0] }] }), p8 = flip.r.info.plan[7];
  check(p8.turn === 0 && p8.on.near && p8.on.far && !checkMotion(base, flip.r).length, "翻满一圈又是站着，脚踩得住，不会转回去");
  const half = run({ kind: "move", loop: true, mirror: true, frames: 8, step: 1.6, keys: [{ f: 1, near: { foot: [0.4, 0] }, far: { foot: [-0.4, 0] } }, { f: 3, near: { foot: [0, 0] }, far: { foot: [0, 0.2] } }] }), k = half.r.info.plan;
  check(half.r.info.d > 0 && [0, 1, 2, 3].every(i => k[i].on.near === k[i + 4].on.far && k[i].on.far === k[i + 4].on.near), "mirror：后一半是两边对调的同一段");
  const lying = run({ kind: "death", frames: 6, keys: [{ f: 1 }, { f: 6, turn: 90, lie: true, weapon: -70 }] }, base, { weapon: sword(base.height) }), last = handFor(base, lying.r.frames.at(-1));
  check([0, 180].includes(Math.abs(last.angle)), "躺下的时候武器平放，不管脚本怎么写");
  const legs = run({ keys: [{ f: 1, near: { foot: [0.1, 0.95] } }, { f: 5, near: { foot: [-0.9, 0.9] } }] }).r.frames.map(p => legAngles(base, p).front.knee);
  check(legs.every(v => v > -3 && v < 152), `脚放到哪里膝盖都往前弯（${Math.round(Math.min(...legs))}° 到 ${Math.round(Math.max(...legs))}°）`);
}

// ─── broken and hostile scripts ───
{
  const big = Array.from({ length: 10000 }, (_, i) => ({ f: i + 1, hips: [i, -i] })), deep = { f: 1 }; let d = deep; for (let i = 0; i < 5000; i++) d = d.x = {};
  const J = s => JSON.parse(s), src = {
    "空的": undefined, null: null, "数字": 5, "字": "kick", "数组": [], "空对象": {}, "没有 keys": { format: "motion/1" }, "keys 不是数组": { keys: "abc" }, "keys 是空的": { keys: [] }, "关键帧都不是对象": { keys: [1, "a", null, []] }, "别的体型": { body: "dragon", keys: [{ f: 1 }] },
    "一万个关键帧": { kind: "other", frames: 10000, keys: big }, "很大的数": { frames: 1e308, fps: 1e300, keys: [{ f: 1, hips: [1e308, -1e308], lean: 1e9, turn: 1e12, near: { arm: [1e20, 1e20], foot: [1e30, 1e30], pitch: -1e9 } }, { f: 6, weapon: -1e200 }] },
    "NaN 和无穷": { frames: NaN, fps: Infinity, step: -Infinity, hit: [NaN, Infinity, 3], keys: [{ f: NaN, hips: [NaN, 0], lean: NaN, near: { arm: [NaN, 3], foot: [1, NaN] } }, { f: 4, turn: Infinity }] },
    "类型都错": { id: {}, name: 7, kind: ["move"], frames: "8", fps: null, loop: "yes", hit: "x", mirror: 1, step: "2", keys: [{ f: "3", hips: "up", lean: [], near: 5, far: "rest", air: "yes", ease: "bounce" }, { f: 2, near: { arm: "up", foot: {}, pitch: "x" } }] },
    "原型": J('{"__proto__":{"frames":9},"constructor":1,"frames":4,"keys":[{"f":1,"__proto__":{"lean":50},"near":{"__proto__":{"arm":[1,2]}}},{"f":4,"lean":10}]}'), "很深": { keys: [deep] }, "名字带网页": { name: "<img src=x onerror=alert(1)>", about: "a\u0000b\n<b>", keys: [{ f: 1 }, { f: 3, lean: 9 }] }, "帧是负的": { frames: -4, keys: [{ f: -2 }, { f: 0 }] }
  };
  const bad = [], t = Date.now();
  for (const [name, s] of Object.entries(src)) {
    try {
      const { motion, problems } = cleanMotion(s, "human");
      if (!motion) { if (!problems.length) bad.push(`${name}：没说为什么不能用`); continue; }
      if (motion.frames < 2 || motion.frames > 24 || motion.keys.length > 24 || JSON.stringify(motion).length > 20000 || /null/.test(JSON.stringify(motion.keys)) || /[<>\u0000\n]/.test(motion.name + motion.about)) bad.push(`${name}：没收拾干净`);
      const r = motionFrames(base, motion), c = checkMotion(base, r);
      if (c.length || r.frames.length !== motion.frames) bad.push(`${name}：${c[0] || "帧数"}`);
    } catch (e) { bad.push(`${name}：出错 ${e.message}`); }
  }
  check(!bad.length && Date.now() - t < 8000, `${Object.keys(src).length} 份坏脚本：收拾好，或者说不能用${bad.length ? " " + few(bad) : ""}`);
  check({}.frames === undefined && {}.lean === undefined, "没有改到所有对象的原型");
  // chance: whatever the numbers are, the body stays sound
  let seed = 11; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647, u = (a, b) => a + (b - a) * r(), worst = [];
  for (let i = 0; i < 60; i++) {
    const keys = Array.from({ length: 4 }, (_, k) => ({ f: 1 + 3 * k, hips: [u(-1, 1), u(-0.85, 0.6)], lean: u(-60, 80), twist: u(-70, 70), head: u(-40, 40), weapon: u(-180, 180), air: r() < 0.3, ...(r() < 0.25 ? { turn: u(-180, 180), lie: r() < 0.4 } : { turn: 0 }), near: { arm: [u(-120, 200), u(0, 150)], foot: [u(-1, 1), r() < 0.5 ? 0 : u(0, 1.2)] }, far: { arm: r() < 0.2 ? "near" : [u(-120, 200), u(0, 150)], foot: [u(-1, 1), r() < 0.5 ? 0 : u(0, 1.2)] } }));
    const p = people[i % people.length], q = run({ frames: 10, keys }, p.rig), c = checkMotion(p.rig, q.r);
    worst.push(...c.map(v => `${i} ${p.name} ${v}`));
  }
  check(!worst.length, `60 份乱写的脚本，身体也不会坏${worst.length ? " " + few(worst) : ""}`);
}

// ─── the other kinds of body ───
{
  const bad = [];
  for (const k of KINDS.slice(1)) {
    const dir = path.join(DIR, k.id), own = fs.existsSync(dir) ? fs.readdirSync(dir).map(f => read(path.join(dir, f))) : [], part = k.parts[0].id;
    for (const m of [...own, { format: "motion/1", id: "x", kind: "other", frames: 4, hit: [], keys: [{ f: 1 }, { f: 3, parts: { [part]: 20 }, hips: [0.1, 0] }] }]) { const { motion, problems } = cleanMotion(m, k); if (!motion || problems.length) bad.push(`${k.id} ${m.id} ${problems.join()}`); }
    if (!cleanMotion({ kind: "other", frames: 3, keys: [{ f: 1, parts: { no_such_part: 4 } }, { f: 3 }] }, k).problems.some(p => /没有/.test(p))) bad.push(`${k.id} 不认识的部件没说`);
  }
  check(!bad.length, `别的体型的脚本也收拾得了${bad.length ? " " + few(bad) : ""}`);
}

console.log(`${fails ? `${fails} 个没过` : "全过"}，${((Date.now() - t0) / 1000).toFixed(0)} 秒`);
process.exit(fails ? 1 : 0);
