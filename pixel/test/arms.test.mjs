// node pixel/test/arms.test.mjs — what sort of weapon a picture shows (shared/arms.js), and that shields, bows and guns are held, used and dropped as what they are;
// walking, body and head stay upright at every height. Pictures and people are made up here.
import fs from "node:fs";
import { guessJoints, guessLabels, rigFromLabels, ready } from "../shared/slice.js";
import { restInfo, animationFor, posePlacements, forwardKinematics, handFor, legAngles, rotateSprite, motionTools } from "../shared/rig.js";
import { motionFrames } from "../shared/motion.js";
import { weaponSort } from "../shared/arms.js";
import { castFigure } from "./cast-figures.mjs";
await ready();
let fails = 0; const t0 = Date.now(), check = (ok, msg) => { console.log(`${ok ? "OK  " : "FAIL"} ${msg}`); if (!ok) fails++; };

// ─── pictures ───
const draw = (w, h, on) => { const rgba = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (on(x, y)) rgba.set([120 + (x * 7 + y * 3) % 90, 110, 100, 255], (y * w + x) * 4); return { rgba, w, h }; }, box = (x, y, a, b, c, d) => x >= a && x <= c && y >= b && y <= d;
const PICS = {
  shield: s => ({ ...draw(s, Math.round(1.25 * s), (x, y) => ((x - s / 2 + 0.5) / (s / 2)) ** 2 + (y > 0.5 * s ? ((y - 0.5 * s) / (0.75 * s)) ** 2 : 0) <= 1), grip: { x: s >> 1, y: Math.round(0.6 * s) }, aim: 0 }),
  round: s => ({ ...draw(s, s, (x, y) => Math.hypot(x - s / 2 + 0.5, y - s / 2 + 0.5) <= s / 2), grip: { x: s >> 1, y: s >> 1 }, aim: 0 }),
  bow: s => { const h = 2 * s, w = Math.round(0.5 * s), arc = y => Math.round((w - 3) * Math.sqrt(Math.max(0, 1 - ((y - s + 0.5) / s) ** 2))); return { ...draw(w, h, (x, y) => x === 0 || (x >= Math.min(arc(y), arc(y - 1), arc(y + 1)) && x <= arc(y) + 2)), grip: { x: w - 2, y: s }, aim: 0 }; },
  pistol: s => ({ ...draw(s, Math.round(0.45 * s), (x, y) => box(x, y, 0, 0, s, 0.13 * s) || box(x, y, 0.05 * s, 0, 0.22 * s, 0.45 * s)), grip: { x: Math.round(0.14 * s), y: Math.round(0.3 * s) }, aim: 0 }),
  rifle: s => { const L = Math.round(1.8 * s), k = Math.round(0.1 * s); return { ...draw(L, 4 * k, (x, y) => box(x, y, 0, k, 0.6 * L, 2 * k) || box(x, y, 0.6 * L, k, L, 1.4 * k) || box(x, y, 0, k, 0.1 * L, 3 * k) || box(x, y, 0.24 * L, 2 * k, 0.29 * L, 4 * k) || box(x, y, 0.36 * L, 2 * k, 0.43 * L, 3.4 * k)), grip: { x: Math.round(0.26 * L), y: Math.round(2.8 * k) }, aim: 0 }; }
};
const BLADES = {
  sword: s => ({ ...draw(s, 12, (x, y) => box(x, y, 0, 4, 0.2 * s, 7) || box(x, y, 0.2 * s, 0, 0.2 * s + 2, 11) || box(x, y, 0.2 * s, 3, s - Math.abs(y - 5.5), 8)), grip: { x: Math.round(0.1 * s), y: 6 }, aim: 0 }),
  cleaver: s => ({ ...draw(2 * s, 18, (x, y) => box(x, y, 0, 6, 0.4 * s, 11) || box(x, y, 0.4 * s, 1, 2 * s - y, 16)), grip: { x: Math.round(0.2 * s), y: 9 }, aim: 0 }),
  staff: s => ({ ...draw(2 * s, 8, (x, y) => box(x, y, 0, 3, 2 * s, 5) || Math.hypot(x - 2 * s + 5, y - 4) <= 4), grip: { x: s, y: 4 }, aim: 0 }),
  axe: s => ({ ...draw(s, 22, (x, y) => box(x, y, 0, 9, s, 12) || box(x, y, 0.7 * s, 9, 0.92 * s, 21)), grip: { x: Math.round(0.15 * s), y: 10 }, aim: 0 }),
  hammer: s => ({ ...draw(s, 26, (x, y) => box(x, y, 0, 11, s, 14) || box(x, y, 0.68 * s, 0, s, 25)), grip: { x: Math.round(0.12 * s), y: 12 }, aim: 0 }),
  sabre: s => ({ ...draw(s, 16, (x, y) => { const m = 9 - 8 * (x / s) ** 2; return box(x, y, 0.18 * s, 2, 0.18 * s + 1, 15) || Math.abs(y - m - 2) <= 2; }), grip: { x: Math.round(0.08 * s), y: 11 }, aim: 0 }),
  dagger: s => ({ ...draw(Math.round(0.45 * s), 9, (x, y) => box(x, y, 0, 3, 0.15 * s, 5) || box(x, y, 0.15 * s, 0, 0.15 * s + 1, 8) || box(x, y, 0.15 * s, 2, 0.45 * s, 6)), grip: { x: 3, y: 4 }, aim: 0 })
};
const turned = (w, a) => { const r = rotateSprite(w.rgba, w.w, w.h, a, w.grip); return { rgba: r.rgba, w: r.w, h: r.h, grip: { x: Math.round(-r.ox), y: Math.round(-r.oy) }, aim: a }; }, want = { shield: "shield", round: "shield", bow: "bow", pistol: "gun", rifle: "gun" };
{
  // (a gun of 43 x 8 pixels drawn slanted is only a line with a few dots: that stays a blade, as it was)
  const wrong = [], way = [];
  for (const s of [24, 36, 50]) for (const [k, make] of Object.entries(PICS)) for (const a of k === "shield" || k === "round" || (s < 30 && k === "rifle") ? [0] : [0, -45]) { const w = a ? turned(make(s), a) : make(s), q = weaponSort(w); if (q.sort !== want[k]) wrong.push(`${k} ${s} ${a} → ${q.sort}`); else if (a && Math.abs(q.turn + a) > 1) way.push(`${k} ${s}: ${q.turn}`); }
  check(!wrong.length && !way.length, `看图就知道是盾、弓、枪，斜着画的也知道要转正${[...wrong, ...way].length ? "：" + [...wrong, ...way].join("；") : ""}`);
  const no = []; for (const s of [30, 46, 60]) for (const [k, make] of Object.entries(BLADES)) for (const a of [0, -45]) { const q = weaponSort(a ? turned(make(s), a) : make(s)); if (q.sort !== "blade") no.push(`${k} ${s} ${a} → ${q.sort}`); }
  check(!no.length, `刀、剑、大剑、法杖、斧、锤、匕首不会被当成别的${no.length ? "：" + no.join("；") : ""}`);
  check(weaponSort({ ...BLADES.sword(46), name: "Elbow sword" }).sort === "blade" && weaponSort({ ...BLADES.sword(46), name: "长枪兵的剑" }).sort === "blade" && weaponSort({ ...BLADES.sword(46), sort: "gun" }).sort === "gun" && weaponSort({ aim: -45, reach: 30 }).sort === "blade" && weaponSort(null).sort === "blade", "名字里碰巧有那几个字母不算；明说了是什么就是什么；没有图就当刀剑");
}

// ─── held by people of every height ───
const plain = { lower: "none", hat: null, holds: null, shield: false, cape: false, kind: "person", turn: 0.9, back: null, blade: false }, wrap = a => { const v = ((a % 360) + 360) % 360; return v > 180 ? v - 360 : v; };
const people = [[3, 48, 0.45], [7, 72, 0.4], [7, 100, 0.45], [5, 112, 0.45], [7, 130, 0.35]].map(([n, H, head]) => { const { f } = castFigure(n, { ...plain, H, head }), J = guessJoints(f); return { name: `高 ${H}`, rig: { ...rigFromLabels(f, guessLabels(f, J), J).rig, slice: true } }; });
const bad = { up: [], hold: [], face: [], under: [], knee: [], use: [], lie: [], own: [], blade: [] }, read = id => JSON.parse(fs.readFileSync(new URL(`../presets/motions/human/${id}.json`, import.meta.url)));
for (const { name, rig } of people) {
  const H = rig.height, by = restInfo(rig).by, size = 0.36 * H, angle = (p, id) => Math.abs(wrap(forwardKinematics(rig, p)[id].angle));
  for (const w of [null, "sword", ...Object.keys(PICS)]) {
    const weapon = w ? (PICS[w] || BLADES.sword)(Math.round(w === "bow" ? 0.8 * size : size)) : undefined, sort = weapon && weaponSort(weapon).sort, other = sort && sort !== "blade", W = weapon && motionTools.weaponInfo(rig, { weapon }), who = `${name} ${w || "空手"}`;
    for (const id of ["walk", "idle", "swing", "death"]) {
      const f = animationFor(rig, id, { weapon }).frames, knees = f.map(p => legAngles(rig, p)).flatMap(a => (a ? [a.front.knee, a.back.knee] : [])), r0 = legAngles(rig, {});
      if (knees.length && Math.min(...knees) < Math.min(0, r0.front.knee, r0.back.knee) - 3) bad.knee.push(`${who} ${id} ${Math.round(Math.min(...knees))}`);
      if (id === "walk" || id === "idle") f.forEach((p, i) => { if (angle(p, "torso") > 0.01 || angle(p, "head") > 0.01) bad.up.push(`${who} ${id} ${i + 1}`); });
      if (!other) continue;
      f.forEach((p, i) => { const h = handFor(rig, p); if (h.dy + W.drop(h.angle) > 1) bad.under.push(`${who} ${id} ${i + 1}：${(h.dy + W.drop(h.angle)).toFixed(1)}`); if (Math.max(...posePlacements(rig, p).list.map(m => m.y + m.spr.h - 1)) > by) bad.under.push(`${who} ${id} ${i + 1} 身体`); });
      if (id === "walk" || id === "idle") f.forEach((p, i) => {
        const h = handFor(rig, p), m = posePlacements(rig, p).map, head = m.get("head"), x = restInfo(rig).ax + 0.5 + h.dx, y = by + 1 + h.dy;
        if (Math.abs(wrap(h.angle)) > 0.01) bad.hold.push(`${who} ${id} ${i + 1}：${Math.round(h.angle)}°`);
        if (x < m.get("torso").P.x - (sort === "gun" ? 0.06 * H : 0)) bad.hold.push(`${who} ${id} ${i + 1} 手在身后`);
        // (drawn behind him a bow hides nothing)
        let over = 0, all = 0; for (let b = 0; b < head.spr.h; b++) for (let a = 0; a < head.spr.w; a++) if (head.spr.rgba[(b * head.spr.w + a) * 4 + 3] >= 128) { all++; const u = Math.floor(head.x + a - x + weapon.grip.x + 0.5), v = Math.floor(head.y + b - y + weapon.grip.y + 0.5); if (!p.weaponBehind && u >= 0 && v >= 0 && u < weapon.w && v < weapon.h && weapon.rgba[(v * weapon.w + u) * 4 + 3] >= 128) over++; }
        if (over > 0.2 * all) bad.face.push(`${who} ${id} ${i + 1}：${Math.round(100 * over / all)}%`);
      });
      if (id === "swing") { const h = f.map(p => handFor(rig, p)), most = Math.max(...h.map(v => v.dx)); if (h.some(v => Math.abs(wrap(v.angle)) > 46) || h[6].dx < h[0].dx + 0.03 * H || h[6].dx < most - 0.08 * H) bad.use.push(`${who}：第 1 帧 ${h[0].dx.toFixed(0)}，第 7 帧 ${h[6].dx.toFixed(0)}，最远 ${most.toFixed(0)}`); }
      if (id === "death") { const h = handFor(rig, f.at(-1)), a = Math.abs(wrap(h.angle)); if (sort === "gun" ? Math.min(a, 180 - a) > 1 : Math.abs(a - 90) > 1) bad.lie.push(`${who}：${Math.round(h.angle)}°`); }
    }
    // a script of his own doesn't know about the sorts: the same as with a thing of the same shape that is a blade
    if (other) { const { carry, ...own } = read("run"), a = JSON.stringify(motionFrames(rig, own, { weapon }).frames), b = JSON.stringify(motionFrames(rig, own, { weapon: { ...weapon, sort: "blade" } }).frames), c = motionFrames(rig, read("run"), { weapon }).frames; if (a !== b) bad.own.push(who); if (c.some(p => Math.abs(wrap(handFor(rig, p).angle)) > 0.01)) bad.hold.push(`${who} 跑步`); }
    if (w === "sword") for (const id of ["idle", "swing", "death"]) if (JSON.stringify(animationFor(rig, id, { weapon })) !== JSON.stringify(animationFor(rig, id, { weapon: { ...weapon, sort: "blade" } }))) bad.blade.push(`${who} ${id}`);
  }
}
const say = l => (l.length ? `：${l.length} 处，${l.slice(0, 5).join("；")}` : "");
check(!bad.up.length, `${people.length} 个高矮不同的人，走路和待机身体和头一直是正的${say(bad.up)}`);
check(!bad.knee.length, `膝盖不往后弯${say(bad.knee)}`);
check(!bad.hold.length, `走路、待机、跑步：盾和弓竖着拿在身前，枪端平${say(bad.hold)}`);
check(!bad.face.length, `不挡脸${say(bad.face)}`);
check(!bad.under.length, `武器和身体一帧都不进地里${say(bad.under)}`);
check(!bad.use.length, `攻击：第 7 帧伸到前面，不会抡起来砍${say(bad.use)}`);
check(!bad.lie.length, `死了平放着${say(bad.lie)}`);
check(!bad.own.length && !bad.blade.length, `自己做的动作脚本、刀剑都和以前一样${say([...bad.own, ...bad.blade])}`);
console.log(fails ? `${fails} 项没过` : `全部通过（${((Date.now() - t0) / 1000).toFixed(1)} 秒）`);
process.exit(fails ? 1 : 0);
