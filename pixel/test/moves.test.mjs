// node pixel/test/moves.test.mjs — how people cut from the standing picture move (shared/rig.js): legs of 20 to 55 % of the height, bare
// hands, a weapon from the library, big heads; and that the templates of version 2 are still recognised (shared/rig-old.js)
import { guessJoints, guessLabels, rigFromLabels, ready } from "../shared/slice.js";
import { renderPose, restInfo, animationFor, posePlacements, canvasForAnimation, handFor, legAngles, autoLook, sideLook, TEMPLATE_VERSION } from "../shared/rig.js";
import { oldAnimationFor } from "../shared/rig-old.js";
import { castFigure } from "./cast-figures.mjs";
import { chibi, side, gown } from "./slice-figures.mjs";
await ready();

let fails = 0;
const t0 = Date.now(), check = (ok, msg) => { console.log(`${ok ? "OK  " : "FAIL"} ${msg}`); if (!ok) fails++; };
const hash = a => { let v = 7; for (const b of a) v = (v * 31 + b) >>> 0; return v; };
const solid = (m, x, y) => { const i = Math.floor(x) - m.x, j = Math.floor(y) - m.y; return i >= 0 && j >= 0 && i < m.spr.w && j < m.spr.h && m.spr.rgba[(j * m.spr.w + i) * 4 + 3] >= 128; };
const at = (rig, p) => posePlacements(rig, p).map;
const V2_SUM = 2422051507;   // the same number came out of animationFor in the rig.js of version 2 (12-08, before the change)
const V3_SUM = 4018681133;   // … of version 3 (a4ee0fa)
const V4_SUM = 1428661632;   // … of version 4 (live on 12-08 before the feet pointed forward), with feet
const V5_SUM = 1134450766;   // … of version 5 (the feet, before the drawn blades)
const V6_SUM = 1189588916;   // … of version 6 (fa9ecac: before the body stayed upright and before shields, bows and guns), 120 high: there it leaned
const ACTS = ["walk", "idle", "swing", "death"];
const plain = { lower: "none", hat: null, holds: null, shield: false, cape: false, kind: "person", turn: 0.9, back: null, blade: false };
const person = (seed, H, head, more) => { const g = castFigure(seed, { ...plain, H, head, ...more }); return { name: `头占 ${Math.round(head * 100)}%、高 ${H}`, rig: { ...rigFromLabels(g.f, g.main, g.J).rig, slice: true } }; };
const ofCut = (name, f) => { const J = guessJoints(f); return { name, rig: rigFromLabels(f, guessLabels(f, J), J).rig }; };
/** from the hips to the ground */
const legOf = rig => { const m = at(rig, {}), by = restInfo(rig).by + 1; return (2 * by - m.get("leg_front_upper").P.y - m.get("leg_back_upper").P.y) / 2; };

// ─── the version before ───
{
  // parts made here, not cut: what slice.js fills in may get better, these numbers may not change
  const part = (id, w, h, pivot, parent, where, z) => { const rgba = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const edge = !x || !y || x === w - 1 || y === h - 1; rgba.set(edge ? [20, 16, 24, 255] : [40 + 9 * z, 60 + 11 * (x % 3), 200 - 12 * z, 255], (y * w + x) * 4); } return { id, rgba, w, h, pivot: { x: pivot[0], y: pivot[1] }, parent, at: { x: where[0], y: where[1] }, z }; };
  const rig = { version: 1, view: "right", height: 66, weaponZ: 8.5, slice: true, grip: { part: "arm_front_lower", x: 3.5, y: 9.5 }, parts: [
    part("torso", 16, 20, [8.5, 17.5], null, [26.5, 42.5], 5), part("head", 22, 24, [10.5, 22.5], "torso", [8.5, 1.5], 8), part("cape", 12, 30, [9.5, 1.5], "torso", [3.5, 2.5], 0),
    part("arm_front_upper", 6, 10, [3.5, 1.5], "torso", [2.5, 3.5], 9), part("arm_front_lower", 6, 12, [3.5, 1.5], "arm_front_upper", [2.5, 8.5], 10), part("arm_back_upper", 6, 10, [3.5, 1.5], "torso", [13.5, 3.5], 1), part("arm_back_lower", 6, 12, [3.5, 1.5], "arm_back_upper", [3.5, 8.5], 2),
    part("leg_front_upper", 8, 14, [4.5, 2.5], "torso", [5.5, 18.5], 4.5), part("leg_front_lower", 10, 13, [4.5, 1.5], "leg_front_upper", [3.5, 12.5], 4), part("leg_back_upper", 8, 14, [4.5, 2.5], "torso", [10.5, 18.5], 3.5), part("leg_back_lower", 10, 13, [4.5, 1.5], "leg_back_upper", [5.5, 12.5], 3)
  ] };
  // … the same with feet of their own
  const feet = { ...rig, parts: [...rig.parts.filter(p => !/^leg_.*_lower$/.test(p.id)), ...["front", "back"].flatMap((s, i) => [part(`leg_${s}_lower`, 8, 10, [4.5, 1.5], `leg_${s}_upper`, [[3.5, 5.5][i], 12.5], 4 - i), part(`foot_${s}`, 11, 5, [4.5, 1.5], `leg_${s}_lower`, [4.5, 8.5], 3.9 - i)])] };
  const numbers = v => ACTS.flatMap(k => [undefined, { aim: -45, reach: 30 }].map(weapon => oldAnimationFor(rig, k, { weapon, v }))), sum = v => hash([...JSON.stringify(numbers(v), (k, q) => (typeof q === "number" ? Math.round(q * 100) / 100 + 0 : q))].map(c => c.charCodeAt(0)));
  check(sum(2) === V2_SUM, `第 2 版模板的数字没变（${sum(2)}）`);
  check(TEMPLATE_VERSION === 7 && sum(3) === V3_SUM && sum(3) !== sum(2) && oldAnimationFor(rig, "idle").frames.length === 4 && sum(undefined) === sum(1) && sum(1) !== sum(2), `没说是第几版就是第 1 版；第 3 版的数字也没变（${sum(3)}）`);
  const sum4 = hash([...JSON.stringify(ACTS.flatMap(k => [undefined, { aim: -45, reach: 20 }].map(weapon => oldAnimationFor(feet, k, { weapon, v: 4 }))), (k, q) => (typeof q === "number" ? Math.round(q * 100) / 100 + 0 : q))].map(c => c.charCodeAt(0)));
  // … and with a sword in the near hand and a foot that has a second picture
  const sword = { ...feet, parts: [...feet.parts.map(p => (p.id === "foot_front" ? { ...p, side: { rgba: new Uint8ClampedArray(15 * 5 * 4).fill(200), w: 15, h: 5, pivot: { ...p.pivot } } } : p)), part("held", 24, 4, [3.5, 1.5], "arm_front_lower", [3.5, 9.5], 8.4)] };
  const sum5 = hash([...JSON.stringify(ACTS.map(k => oldAnimationFor(sword, k, { v: 5 })), (k, q) => (typeof q === "number" ? Math.round(q * 100) / 100 + 0 : q))].map(c => c.charCodeAt(0)));
  const tall = { ...sword, height: 120 }, of6 = make => hash([...JSON.stringify([sword, tall, { ...tall, parts: tall.parts.filter(p => p.id !== "held") }].flatMap(r => ACTS.flatMap(k => [undefined, { aim: -45, reach: 20 }].map(weapon => make(r, k, { weapon })))), (k, q) => (typeof q === "number" ? Math.round(q * 100) / 100 + 0 : q))].map(c => c.charCodeAt(0)));
  const sum6 = of6((r, k, o) => oldAnimationFor(r, k, { ...o, v: 6 }));
  check(sum6 === V6_SUM, `第 6 版的数字没变（${sum6}）`);
  check(sum5 === V5_SUM, `第 5 版的数字没变（${sum5}）`);
  check(Boolean(legAngles(feet)) && sum4 === V4_SUM, `第 4 版的数字没变（${sum4}）`);
  check(ACTS.every(k => JSON.stringify(oldAnimationFor(rig, k, { v: 3 })) === JSON.stringify(animationFor(rig, k))), "没有单独的脚的骨骼：动作还是第 3 版的");
  // (a small figure with empty hands breathes as before)
  check(["walk", "swing", "death"].every(k => JSON.stringify(oldAnimationFor(rig, k, { v: 2 }).frames) !== JSON.stringify(animationFor(rig, k).frames)), "走路、攻击、死亡和第 2 版不一样");
}

// ─── walking ───
const people = [0.62, 0.5, 0.4, 0.3, 0.18, 0.1].flatMap(h => [person(7, 60, h), person(7, 130, h)]);
const share = people.map(({ rig }) => legOf(rig) / rig.height);
check(Math.min(...share) < 0.23 && Math.max(...share) > 0.5, `试的人腿长占身高 ${Math.round(100 * Math.min(...share))}% 到 ${Math.round(100 * Math.max(...share))}%`);
// (their answers have no feet: these are the legs of two parts, as they were. Legs with feet: at the end)
for (const { name, rig } of people) {
  const L = legOf(rig), by = restInfo(rig).by, w = animationFor(rig, "walk").frames, cv = canvasForAnimation(rig, w), off = [], lift = [], shin = [], ups = [];
  const sole = (pose, s) => { const { spr, x, y, angle } = at(rig, pose).get(`leg_${s}_lower`); let a = spr.w, b = -1; for (let j = Math.max(0, spr.h - 2); j < spr.h; j++) for (let i = 0; i < spr.w; i++) if (spr.rgba[(j * spr.w + i) * 4 + 3] >= 128) { a = Math.min(a, i); b = Math.max(b, i); } return { heel: x + a, toe: x + b, up: by - (y + spr.h - 1), angle }; };
  for (const [s, from] of [["front", 0], ["back", 4]]) {
    const q = w.map((_, i) => sole(w[(i + from) % 8], s)), stand = Math.min(...q.map(v => v.up));
    off.push(q[0].heel - q[1].heel, q[1].heel - q[2].heel, q[2].heel - q[3].heel, q[3].toe - q[4].toe);
    ups.push(q.map(v => v.up - stand).join(" ")); lift.push(...q.map(v => v.up - stand)); shin.push(...q.map(v => Math.abs(v.angle)));
  }
  const d = off[0];
  check(off.every(v => v === d) && 4 * d >= 0.5 * L && 4 * d <= L, `${name}：踩地的脚不滑，一步是腿长的 ${Math.round(400 * d / L)}%`);
  check(ups[0] === ups[1], `${name}：两条腿抬得一样高，不瘸（${ups[0]}）`);
  check(Math.max(...lift) <= 0.2 * L + 1 && Math.max(...lift) >= 0.08 * L && Math.max(...shin) <= 30, `${name}：脚最多抬腿长的 ${Math.round(100 * Math.max(...lift) / L)}%，小腿最多斜 ${Math.round(Math.max(...shin))}°`);
  const pics = new Set(w.map(p => hash(renderPose(rig, p, { canvas: cv }).all.rgba))), head = w.map(p => at(rig, p).get("head").P.y);
  check(pics.size === 8 && Math.max(...head) - Math.min(...head) <= Math.max(2, 0.08 * L), `${name}：8 帧都不一样，头只上下 ${Math.max(...head) - Math.min(...head)} 像素`);
}

// ─── bare hands: a punch ───
for (const { name, rig } of [...people, ofCut("大头短腿", chibi.f), ofCut("正侧面", side.f), ofCut("拖地长裙", gown.f)]) {
  const an = animationFor(rig, "swing"), hand = p => { const h = handFor(rig, p), r = restInfo(rig); return { x: r.ax + 0.5 + h.dx, y: r.by + 1 + h.dy }; }, f = an.frames, hit = at(rig, f[6]), fist = hand(f[6]), t = hit.get("torso");
  let edge = -Infinity;
  for (let y = 0; y < t.spr.h; y++) for (let x = 0; x < t.spr.w; x++) if (Math.abs(t.y + y - fist.y) < 3 && solid(t, t.x + x, t.y + y)) edge = Math.max(edge, t.x + x);
  // (the cape still swings while the fist is held)
  const still = p => JSON.stringify([...at(rig, p)].filter(([id]) => id !== "cape").map(([id, m]) => [id, m.x, m.y, m.angle]));
  check(f.length === 11 && still(f[6]) === still(f[7]) && fist.x > edge && fist.x === Math.max(...f.map(p => hand(p).x)), `${name}：空手是一拳打出去，拳头在身体前面 ${Math.round(fist.x - edge)} 像素，停两帧`);
  check(f.every(p => !solid(at(rig, p).get("head"), hand(p).x, hand(p).y)) && fist.y > hit.get("head").P.y && fist.y < t.P.y, `${name}：拳头在胸口的高度，没有一帧在脸上`);
  const s = hand({}), e = hand(f[10]);
  const cv = canvasForAnimation(rig, [{}, f[0]]), pic = p => hash(renderPose(rig, p, { canvas: cv }).all.rgba);
  check(pic(f[0]) === pic({}) && Math.hypot(e.x - s.x, e.y - s.y) <= 0.1 * rig.height, `${name}：从站着开始，回到站着`);
}

// ─── a weapon from the library ───
for (const { name, rig } of people) {
  const L = legOf(rig), H = rig.height, dirs = (id, weapon) => animationFor(rig, id, { weapon }).frames.map(p => handFor(rig, p).angle), small = { aim: -45, reach: 0.5 * L }, long = { aim: -45, reach: 1.2 * H };
  const sw = dirs("swing", small), low = [...dirs("walk", small), ...dirs("idle", small), sw[0], sw.at(-1)];
  const jump = [small, { aim: -45, reach: 0.9 * L }, long].map(v => { const a = dirs("swing", v); return a.slice(1).map((q, i) => Math.abs(((q - a[i]) % 360 + 540) % 360 - 180)).filter(q => q > 46).length; });
  check(jump.every(n => n <= 1), `${name}：挥的时候剑只有砍下去那一下转得快，收回来不跳（短、中、长）`);
  check(low.every(a => a === 135), `${name}：短的武器垂在身后，走路、待机、攻击的头尾都一样`);
  check([...dirs("walk", long), ...dirs("idle", long)].every(a => a === -45), `${name}：会拖地的长武器还是举在身前`);
  check(["walk", "idle", "swing"].every(id => [small, long].every(weapon => animationFor(rig, id, { weapon }).frames.every(p => { const h = handFor(rig, p); return h.dy + Math.max(0, weapon.reach * Math.sin(h.angle * Math.PI / 180)) <= 0; }))), `${name}：武器不插进地里`);
}

// ─── big pictures: the head stays on the collar ───
for (const head of [0.45, 0.3]) {
  // (short hair: a long stiff tail that is painted as head still holds a lying body up, as in version 2; the automatic cut gives it to the cape)
  const { name, rig } = person(7, 200, head, { hair: "short" }), off = f => Math.max(...f.map(p => Math.hypot(p.shift?.head?.x || 0, p.shift?.head?.y || 0)));
  check(off(animationFor(rig, "idle").frames) <= 1 && off(animationFor(rig, "walk").frames) <= 1, `${name}：喘气、走路时头离领子不超过 1 像素`);
  const de = animationFor(rig, "death").frames, by = restInfo(rig).by, gap = id => { const m = at(rig, de.at(-1)).get(id); return by - (m.y + m.spr.h - 1); };
  check(off(de) <= 0.1 * rig.height && ["head", "torso", "leg_front_lower"].every(id => gap(id) >= 0 && gap(id) <= 0.03 * rig.height), `${name}：躺下以后头、身体、腿都着地，头离脖子 ${Math.round(off(de))} 像素`);
}

// ─── legs with a knee and an ankle ───
// Never again: a knee that bends backwards. People cut by the program itself, so they have feet of their own.
{
  const all = [["大头短腿", chibi.f], ["正侧面", side.f], ...Array.from({ length: 40 }, (_, i) => [`人 ${i + 1}`, castFigure(i + 1, { holds: null, shield: false }).f])].map(([name, f]) => ofCut(name, f)).filter(v => legAngles(v.rig));
  const bad = { back: [], walk: [], swing: [], slide: [], even: [], under: [], lunge: [], lie: [], calm: [] }, most = { back: 0, walk: 0, swing: 0 };
  for (const { name, rig } of all) {
    // (how high above the ground line: going, both feet come down on it, also when the far one is drawn a little higher standing)
    const H = rig.height, by0 = at(rig, {}), line = restInfo(rig).by, low = (p, s) => { const m = at(rig, p).get(`foot_${s}`); return line - (m.y + m.spr.h - 1); };
    for (const [id, weapon] of [["walk"], ["idle"], ["swing"], ["walk", { aim: -45, reach: 0.3 * H }], ["swing", { aim: -45, reach: 0.4 * H }], ["death"]]) {
      const f = animationFor(rig, id, { weapon }).frames, A = f.map(p => legAngles(rig, p));
      f.forEach((p, i) => {
        for (const s of ["front", "back"]) {
          const k = A[i][s].knee, up = low(p, s);
          most.back = Math.min(most.back, k);
          if (k < -3) bad.back.push(`${name} ${id} ${i + 1}`);
          // (version 7 takes a longer step: a flat foot carries him with the knee bent up to 30°, pushing off on the toes up to 40°)
          if (up <= 0 && id in { walk: 1, swing: 1 }) { most[id] = Math.max(most[id], k); if (k > (id === "walk" ? (A[i][s].pitch < -5 ? 40.5 : 30.5) : 40.5)) bad[id].push(`${name} ${i + 1}`); }
          if (id !== "death" && up < 0) bad.under.push(`${name} ${id} ${i + 1}`);
        }
      });
      if (id === "idle" && f.some(p => ["front", "back"].some(s => { const m = at(rig, p).get(`foot_${s}`), o = by0.get(`foot_${s}`); return m.x !== o.x || m.y !== o.y || m.angle; }))) bad.calm.push(name);
      if (id === "walk") {
        // the standing foot goes back by the same every frame: heel first, flat, up on the toe; both legs lift the same
        const ends = (p, s) => { const { spr, x } = at(rig, p).get(`foot_${s}`); let a = spr.w, b = -1; for (let j = Math.max(0, spr.h - 2); j < spr.h; j++) for (let i = 0; i < spr.w; i++) if (spr.rgba[(j * spr.w + i) * 4 + 3] >= 128) { a = Math.min(a, i); b = Math.max(b, i); } return [x + a, x + b]; };
        const way = ["front", "back"].map((s, o) => { const q = f.map((_, i) => ends(f[(i + 4 * o) % 8], s)); return [q[0][0] - q[1][0], q[1][0] - q[2][0], q[2][0] - q[3][0], q[3][1] - q[4][1]]; }), d = way[0][1];
        if (d < 2 || way.flat().some(v => v !== d)) bad.slide.push(`${name} ${way.join(" / ")}`);
        // (a foot rolled onto its toe or heel may come out a pixel higher than the other one, when the two are drawn differently; more is a limp)
        const two = ["front", "back"].map((s, o) => f.map((_, i) => low(f[(i + 4 * o) % 8], s)));
        if (two[0].some((v, i) => Math.abs(v - two[1][i]) > 1) || [0, 1, 2, 3].some(i => f[i].y !== f[i + 4].y)) bad.even.push(name);
      }
      // the hit: the front knee over the foot, the rear leg nearly straight, its heel up
      if (id === "swing") { const a = A[6]; if (!(a.back.knee >= 10 && Math.abs(a.back.shin) <= 20 && a.front.knee <= 25 && a.front.pitch <= -8)) bad.lunge.push(`${name} ${[a.back.knee, a.back.shin, a.front.knee, a.front.pitch].map(Math.round)}`); }
      if (id === "death") { const a = A.at(-1); if (!["front", "back"].every(s => a[s].knee <= 15 && Math.abs(a[s].thigh - 90) < 10) || Math.max(A[2].front.knee, A[3].front.knee) < 45) bad.lie.push(name); }
    }
  }
  const say = l => (l.length ? `：${l.length} 处，${l.slice(0, 4).join("；")}` : "");
  check(all.length >= 30 && !bad.back.length, `${all.length} 个人、每个动作的每一帧：膝盖从不往后弯（最少 ${Math.round(most.back)}°）${say(bad.back)}`);
  check(!bad.walk.length, `走路：踩着地的腿最多弯 30°，脚尖蹬地时 40°（${Math.round(most.walk)}°）${say(bad.walk)}`);
  check(!bad.swing.length, `攻击：踩着地的腿最多弯 40°（${Math.round(most.swing)}°）${say(bad.swing)}`);
  check(!bad.slide.length, `走路：踩地的脚每帧退一样多，不打滑${say(bad.slide)}`);
  check(!bad.even.length, `走路：两条腿抬得一样高（差不到 1 像素），身体两边颠得一样${say(bad.even)}`);
  check(!bad.under.length, `脚不陷进地里${say(bad.under)}`);
  check(!bad.calm.length, `待机：两只脚平放，一点不动${say(bad.calm)}`);
  check(!bad.lunge.length, `打中那一帧：前腿膝盖在脚上面，后腿差不多伸直、脚跟抬起${say(bad.lunge)}`);
  check(!bad.lie.length, `倒下：膝盖往前软下去，躺平以后腿差不多是直的${say(bad.lie)}`);
}

// ─── feet: as drawn when he stands, forward when he goes ───
{
  /** a foot turned to the viewer gets a longer one that points forward: the ankle and the sole are where they were */
  const longer = p => { const w = Math.round(p.w * 1.6), low = (() => { for (let y = p.h - 1; y >= 0; y--) for (let x = 0; x < p.w; x++) if (p.rgba[(y * p.w + x) * 4 + 3] >= 128) return y; return p.h - 1; })(), h = low + 1, rgba = new Uint8ClampedArray(w * h * 4), px = Math.floor(p.pivot.x); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (y >= h - Math.max(2, Math.round(0.5 * h)) || Math.abs(x - px) <= 0.3 * p.w) rgba.set([60, 40, 30, 255], (y * w + x) * 4); return { rgba, w, h, pivot: { ...p.pivot } }; };
  const turned = (rig, ids) => ({ ...rig, parts: rig.parts.map(p => (ids.includes(p.id) ? { ...p, side: longer(p) } : p)) });
  const some = [["大头短腿", chibi.f], ["正侧面", side.f], ...Array.from({ length: 24 }, (_, i) => [`人 ${i + 1}`, castFigure(i + 1, { holds: null, shield: false }).f])].map(([name, f]) => ofCut(name, f)).filter(v => legAngles(v.rig)).map(({ name, rig }) => ({ name, rig: { ...rig, parts: rig.parts.map(({ side, ...p }) => p) } })), bad = { none: [], rule: [], knee: [], under: [], slide: [], step: [], still: [], err: [] }, J = JSON.stringify;
  for (const [n, { name, rig }] of some.entries()) {
    const ids = n % 3 === 2 ? ["foot_front", "foot_back"] : ["foot_front"], two = turned(rig, ids), look = J(sideLook(two)), H = rig.height, by = restInfo(rig).by, o = at(rig, {});
    if (sideLook(rig) !== null || ACTS.some(id => animationFor(rig, id).frames.some(p => p.look)) || !autoLook(rig, [{}, { x: 3 }], { act: "walk" }).every(l => J(l) === "{}")) bad.none.push(name);
    if (restInfo(two).by !== by || J(animationFor(two, "idle")) !== J(animationFor(rig, "idle"))) bad.still.push(name);
    for (const [id, weapon] of [["walk"], ["swing"], ["swing", { aim: -45, reach: 0.4 * H }], ["death"]]) {
      const an = animationFor(two, id, { weapon }), f = an.frames, has = f.map(p => (p.look ? 1 : 0)), word = has.join(""), map = f.map(p => at(two, p));
      if (!(id === "walk" ? /^1+$/ : id === "death" ? /^01+$/ : /^0+1+0+$/).test(word) || f.some(p => p.look && J(p.look) !== look) || J(autoLook(two, f, { act: id, loop: an.loop })) !== J(f.map(p => p.look || {}))) bad.rule.push(`${name} ${id} ${word}`);
      f.forEach((p, i) => {
        const a = legAngles(two, p), m = map[i];
        for (const s of ["front", "back"]) {
          const z = m.get(`foot_${s}`), lo = o.get(`foot_${s}`), up = id === "walk" ? by - (z.y + z.spr.h - 1) : lo.y + lo.spr.h - z.y - z.spr.h, k = a[s].knee;
          if (k < -3 || (up <= 0 && ((id === "walk" && k > (a[s].pitch < -5 ? 40.5 : 30.5)) || (id === "swing" && k > 40.5)))) bad.knee.push(`${name} ${id} ${i + 1} ${Math.round(k)}`);
          if (id !== "death" && up < 0) bad.under.push(`${name} ${id} ${i + 1}`);
          // the picture changes: the ankle of a foot that stands flat is where it was
          const was = i && map[i - 1].get(`foot_${s}`);
          if (id === "swing" && was && was.part.rgba !== z.part.rgba && !was.angle && !z.angle && up <= 0 && lo.y + lo.spr.h - was.y - was.spr.h <= 0 && Math.abs(was.P.x - z.P.x) > 0.01) bad.slide.push(`${name} ${i + 1}`);
        }
        if (Math.max(...[...m.values()].filter(v => v.spr.w).map(v => v.y + v.spr.h - 1)) > by) bad.under.push(`${name} ${id} ${i + 1}`);
      });
      if (id === "walk") {
        const go = (r, q) => ["front", "back"].map((s, k) => { const x = [1, 2, 3].map(i => at(r, q[(i + 4 * k) % 8]).get(`foot_${s}`).P.x); return [x[0] - x[1], x[1] - x[2]]; }).flat().join();
        if (go(two, f) !== go(rig, animationFor(rig, "walk").frames) || new Set(go(two, f).split(",")).size !== 1) bad.step.push(`${name} ${go(two, f)}`);
      }
    }
  }
  const rig = turned(some[0].rig, ["foot_front"]), cv = canvasForAnimation(rig, [{}, { look: { foot_front: "side" } }]), pic = (r, p) => hash(renderPose(r, p, { canvas: cv }).all.rgba);
  check(pic(rig, {}) === pic(some[0].rig, {}) && pic(rig, { look: { foot_front: "side" } }) !== pic(rig, {}) && pic(some[0].rig, { look: { foot_front: "side" } }) === pic(some[0].rig, {}), "look 写了才用朝前的脚；没有第二张图就画原来的，不出错");
  const say = l => (l.length ? `：${l.length} 处，${l.slice(0, 4).join("；")}` : "");
  check(some.length >= 20 && !bad.none.length, `${some.length} 个人，没有第二张图：一切照旧${say(bad.none)}`);
  check(!bad.still.length, `待机原样，高度和地线不变${say(bad.still)}`);
  check(!bad.rule.length, `走路每帧朝前；死亡第一帧原样；攻击从站着原样，中间一直朝前，站定换回来，不来回闪${say(bad.rule)}`);
  check(!bad.knee.length, `换了长一点的脚，膝盖还是不往后弯、不弯过头${say(bad.knee)}`);
  check(!bad.under.length, `脚尖脚跟都不陷进地里${say(bad.under)}`);
  check(!bad.slide.length, `踩着换图的时候脚踝不动${say(bad.slide)}`);
  check(!bad.step.length, `步子和原来一样长，两只脚都不滑${say(bad.step)}`);
}

// ─── a blade drawn in the hand ───
{
  /** a sword that goes off at a slant from the fist, long × thick, with `grip` pixels behind it */
  const blade = (long, dir, grip, thick) => { const c = Math.cos(dir * Math.PI / 180), n = Math.sin(dir * Math.PI / 180), R = long + grip + 3, all = []; for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) { const u = x * c + y * n, v = Math.abs(y * c - x * n); if (u >= -grip && u <= long && v <= thick) all.push([x, y]); } const x0 = Math.min(...all.map(p => p[0])), y0 = Math.min(...all.map(p => p[1])), w = Math.max(...all.map(p => p[0])) - x0 + 1, h = Math.max(...all.map(p => p[1])) - y0 + 1, rgba = new Uint8ClampedArray(w * h * 4); for (const [x, y] of all) rgba.set([210, 220, 235, 255], ((y - y0) * w + x - x0) * 4); return { rgba, w, h, pivot: { x: 0.5 - x0, y: 0.5 - y0 } }; };
  const give = (rig, id, side, b) => { const arm = rig.parts.find(p => p.id === `arm_${side}_lower`), g = rig.grip?.part === arm.id ? rig.grip : { x: arm.pivot.x, y: arm.h - 2.5 }; return { ...rig, parts: [...rig.parts, { id, ...b, parent: arm.id, at: { x: Math.floor(g.x) + 0.5, y: Math.floor(g.y) + 0.5 }, z: side === "front" ? 8.4 : 1.5 }] }; };
  const bad = { under: [], hand: [], knee: [], blow: [], twice: [], lie: [], walk: [] }; let n = 0, done = 0;
  for (let i = 1; i <= 20; i++) {
    const { rig } = ofCut(`人 ${i}`, castFigure(i, { holds: null, shield: false, farArm: true, lower: "none" }).f), H = rig.height, has = id => rig.parts.some(p => p.id === id);
    if (!legAngles(rig) || !has("arm_front_lower") || !has("arm_back_lower")) continue;
    const long = b => blade(Math.round(b * H), 24, Math.round(0.4 * b * H), Math.max(0.6, 0.015 * H)), one = give(rig, "held", "front", long(0.42)), two = give(give(rig, "held", "back", long(0.26)), "held_front", "front", long(0.22)), by = restInfo(rig).by;
    n++;
    for (const [name, r, ids] of [[`${i} 近侧`, one, ["held"]], [`${i} 两把`, two, ["held", "held_front"]]]) {
      if (restInfo(r).by !== by) continue;   // (the made-up sword would stick in the ground as he stands: nobody is drawn like that)
      done++;
      const tip = (p, id) => { const m = at(r, p).get(id), q = m.part; let far = 0, best = null; for (let y = 0; y < q.h; y++) for (let x = 0; x < q.w; x++) if (q.rgba[(y * q.w + x) * 4 + 3] >= 128) { const d = Math.hypot(x + 0.5 - q.pivot.x, y + 0.5 - q.pivot.y); if (d > far) { far = d; best = [x + 0.5 - q.pivot.x, y + 0.5 - q.pivot.y]; } } const a = m.angle * Math.PI / 180; return { x: m.P.x + best[0] * Math.cos(a) - best[1] * Math.sin(a), y: m.P.y + best[0] * Math.sin(a) + best[1] * Math.cos(a), fist: m.P }; };
      for (const id of ACTS) {
        const f = animationFor(r, id).frames;
        f.forEach((p, k) => {
          const m = at(r, p), a = legAngles(r, p);
          if (Math.max(...[...m.values()].filter(v => v.spr.w).map(v => v.y + v.spr.h - 1)) > by) bad.under.push(`${name} ${id} ${k + 1}`);
          if (Math.min(a.front.knee, a.back.knee) < -3) bad.knee.push(`${name} ${id} ${k + 1}`);
          for (const h of ids) if (id !== "death") { const q = m.get(h), arm = m.get(q.part.parent), w = arm.angle * Math.PI / 180, x = q.part.at.x - arm.part.pivot.x, y = q.part.at.y - arm.part.pivot.y; if (Math.hypot(arm.P.x + x * Math.cos(w) - y * Math.sin(w) - q.P.x, arm.P.y + x * Math.sin(w) + y * Math.cos(w) - q.P.y) > 1.5) bad.hand.push(`${name} ${id} ${k + 1}`); }
        });
        if (id === "walk" && ids.some(h => new Set(f.map(p => Math.round(at(r, p).get(h).angle))).size !== 1)) bad.walk.push(name);
        if (id === "swing") {
          const main = ids.at(-1), t = f.map(p => tip(p, main)), body = Math.max(...["torso", "head"].map(v => { const m = at(r, f[6]).get(v); return m.x + m.spr.w; }));
          if (!(Math.min(t[2].y, t[3].y) < t[2].fist.y && t[6].x > body && t[6].y > t[6].fist.y && t[6].x > Math.max(t[0].x, t[3].x))) bad.blow.push(name);
          if (ids.length > 1) { const s = f.map(p => tip(p, "held")); if (!(s[7].y > s[5].y + 0.1 * H && s[7].x > s[0].fist.x)) bad.twice.push(name); }
        }
        if (id === "death") { const m = at(r, f.at(-1)), feet = Math.max(...["foot_front", "foot_back"].map(v => m.get(v).x + m.get(v).spr.w)); for (const h of ids) { const q = m.get(h); if (by - (q.y + q.spr.h - 1) > 1 || q.spr.h > 0.25 * q.spr.w + 4 || (h === ids.at(-1) && q.x < feet - 0.1 * H)) bad.lie.push(`${name} ${h}`); } }
      }
    }
  }
  const say = l => (l.length ? `：${l.length} 处，${l.slice(0, 4).join("；")}` : "");
  check(n >= 12 && done >= 1.5 * n && !bad.under.length, `${n} 个人，近侧手一把刀、两手各一把：刀一帧都不进地里${say(bad.under)}`);
  check(!bad.hand.length && !bad.walk.length, `刀一直在手里，走路时方向不变${say([...bad.hand, ...bad.walk])}`);
  check(!bad.knee.length, `膝盖不往后弯${say(bad.knee)}`);
  check(!bad.blow.length, `攻击是真的砍：先举起来，第 7 帧刀尖砍到身体前面${say(bad.blow)}`);
  check(!bad.twice.length, `两把刀：远侧的晚一拍也砍下去${say(bad.twice)}`);
  check(!bad.lie.length, `死了刀平躺在地上，不压在腿上${say(bad.lie)}`);
}

console.log(fails ? `${fails} 项没过` : `全部通过（${((Date.now() - t0) / 1000).toFixed(1)} 秒）`);
process.exit(fails ? 1 : 0);
