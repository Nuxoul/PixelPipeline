// node pixel/test/moves.test.mjs — how people cut from the standing picture move (shared/rig.js): legs of 20 to 55 % of the height, bare
// hands, a weapon from the library, big heads; and that the templates of version 2 are still recognised (shared/rig-old.js)
import { guessJoints, guessLabels, rigFromLabels, ready } from "../shared/slice.js";
import { renderPose, restInfo, animationFor, posePlacements, canvasForAnimation, handFor, legAngles, TEMPLATE_VERSION } from "../shared/rig.js";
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
  const numbers = v => ACTS.flatMap(k => [undefined, { aim: -45, reach: 30 }].map(weapon => oldAnimationFor(rig, k, { weapon, v }))), sum = v => hash([...JSON.stringify(numbers(v), (k, q) => (typeof q === "number" ? Math.round(q * 100) / 100 + 0 : q))].map(c => c.charCodeAt(0)));
  check(sum(2) === V2_SUM, `第 2 版模板的数字没变（${sum(2)}）`);
  check(TEMPLATE_VERSION === 4 && sum(3) === V3_SUM && sum(3) !== sum(2) && oldAnimationFor(rig, "idle").frames.length === 4 && sum(undefined) === sum(1) && sum(1) !== sum(2), `没说是第几版就是第 1 版；第 3 版的数字也没变（${sum(3)}）`);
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
    const H = rig.height, by0 = at(rig, {}), low = (p, s) => { const m = at(rig, p).get(`foot_${s}`), o = by0.get(`foot_${s}`); return o.y + o.spr.h - m.y - m.spr.h; };
    for (const [id, weapon] of [["walk"], ["idle"], ["swing"], ["walk", { aim: -45, reach: 0.3 * H }], ["swing", { aim: -45, reach: 0.4 * H }], ["death"]]) {
      const f = animationFor(rig, id, { weapon }).frames, A = f.map(p => legAngles(rig, p));
      f.forEach((p, i) => {
        for (const s of ["front", "back"]) {
          const k = A[i][s].knee, up = low(p, s);
          most.back = Math.min(most.back, k);
          if (k < -3) bad.back.push(`${name} ${id} ${i + 1}`);
          if (up <= 0 && id in { walk: 1, swing: 1 }) { most[id] = Math.max(most[id], k); if (k > (id === "walk" ? 25.5 : 40.5)) bad[id].push(`${name} ${i + 1}`); }
          if (id !== "death" && up < 0) bad.under.push(`${name} ${id} ${i + 1}`);
        }
      });
      if (id === "idle" && f.some(p => ["front", "back"].some(s => { const m = at(rig, p).get(`foot_${s}`), o = by0.get(`foot_${s}`); return m.x !== o.x || m.y !== o.y || m.angle; }))) bad.calm.push(name);
      if (id === "walk") {
        // the standing foot goes back by the same every frame: heel first, flat, up on the toe; both legs lift the same
        const ends = (p, s) => { const { spr, x } = at(rig, p).get(`foot_${s}`); let a = spr.w, b = -1; for (let j = Math.max(0, spr.h - 2); j < spr.h; j++) for (let i = 0; i < spr.w; i++) if (spr.rgba[(j * spr.w + i) * 4 + 3] >= 128) { a = Math.min(a, i); b = Math.max(b, i); } return [x + a, x + b]; };
        const way = ["front", "back"].map((s, o) => { const q = f.map((_, i) => ends(f[(i + 4 * o) % 8], s)); return [q[0][0] - q[1][0], q[1][0] - q[2][0], q[2][0] - q[3][0], q[3][1] - q[4][1]]; }), d = way[0][1];
        if (d < 2 || way.flat().some(v => v !== d)) bad.slide.push(`${name} ${way.join(" / ")}`);
        if (["front", "back"].map((s, o) => f.map((_, i) => low(f[(i + 4 * o) % 8], s)).join()).reduce((a, b) => a === b) === false || [0, 1, 2, 3].some(i => f[i].y !== f[i + 4].y)) bad.even.push(name);
      }
      // the hit: the front knee over the foot, the rear leg nearly straight, its heel up
      if (id === "swing") { const a = A[6]; if (!(a.back.knee >= 10 && Math.abs(a.back.shin) <= 20 && a.front.knee <= 25 && a.front.pitch <= -8)) bad.lunge.push(`${name} ${[a.back.knee, a.back.shin, a.front.knee, a.front.pitch].map(Math.round)}`); }
      if (id === "death") { const a = A.at(-1); if (!["front", "back"].every(s => a[s].knee <= 15 && Math.abs(a[s].thigh - 90) < 10) || Math.max(A[2].front.knee, A[3].front.knee) < 45) bad.lie.push(name); }
    }
  }
  const say = l => (l.length ? `：${l.length} 处，${l.slice(0, 4).join("；")}` : "");
  check(all.length >= 30 && !bad.back.length, `${all.length} 个人、每个动作的每一帧：膝盖从不往后弯（最少 ${Math.round(most.back)}°）${say(bad.back)}`);
  check(!bad.walk.length, `走路：踩着地的腿最多弯 25°（${Math.round(most.walk)}°）${say(bad.walk)}`);
  check(!bad.swing.length, `攻击：踩着地的腿最多弯 40°（${Math.round(most.swing)}°）${say(bad.swing)}`);
  check(!bad.slide.length, `走路：踩地的脚每帧退一样多，不打滑${say(bad.slide)}`);
  check(!bad.even.length, `走路：两条腿抬得一样高，身体两边颠得一样${say(bad.even)}`);
  check(!bad.under.length, `脚不陷进地里${say(bad.under)}`);
  check(!bad.calm.length, `待机：两只脚平放，一点不动${say(bad.calm)}`);
  check(!bad.lunge.length, `打中那一帧：前腿膝盖在脚上面，后腿差不多伸直、脚跟抬起${say(bad.lunge)}`);
  check(!bad.lie.length, `倒下：膝盖往前软下去，躺平以后腿差不多是直的${say(bad.lie)}`);
}

console.log(fails ? `${fails} 项没过` : `全部通过（${((Date.now() - t0) / 1000).toFixed(1)} 秒）`);
process.exit(fails ? 1 : 0);
