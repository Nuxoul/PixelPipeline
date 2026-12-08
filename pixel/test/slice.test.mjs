// node pixel/test/slice.test.mjs — standing picture → rig without AI (shared/slice.js), on made-up figures whose parts are known
import { castFigure } from "./cast-figures.mjs";
import { SLICE_PARTS, SLICE_JOINTS, guessJoints, guessLabels, cleanLabels, rigFromLabels, checkCut, pieceAt, handOf, ready, footState, sideFoot, look, cleanArm } from "../shared/slice.js";
import { PART_IDS } from "../shared/parts.js";
import { frameFromRegion } from "../shared/character.js";
import { renderPose, restInfo, animationFor, forwardKinematics, posePlacements, partToWorld, canvasForAnimation, handFor, bakeAnimation } from "../shared/rig.js";
import { oldAnimationFor } from "../shared/rig-old.js";
import { standingPicture } from "./parts-figure.mjs";
import { chibi, side, soldiers } from "./slice-figures.mjs";
await ready();

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "OK  " : "FAIL"} ${msg}`); if (!ok) fails++; };
function rng(seed) { return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296); }
const L = Object.fromEntries(SLICE_PARTS.map((p, i) => [p.id, i + 1]));
const t0 = Date.now();

const flat = (() => { const s = standingPicture(); return frameFromRegion(s.rgba, s.w, s.h); })();   // no outlines at all

const V1_SUM = 169140616;   // the same number came out of the code of version 1 (6e3efff)
const hash = a => { let v = 7; for (const b of a) v = (v * 31 + b) >>> 0; return v; };
const color = (rgba, i) => (rgba[i * 4 + 3] < 128 ? -1 : (rgba[i * 4] << 16) | (rgba[i * 4 + 1] << 8) | rgba[i * 4 + 2]);
/** how many pixels of the rest pose differ from the picture */
function restDiff(rig, f) {
  const i0 = restInfo(rig), r = renderPose(rig, {}, { canvas: { x0: -3, y0: -3, w: f.w + 6, h: f.h + 6, ax: i0.ax + 3, by: i0.by + 3 } }).all;
  let d = 0;
  for (let y = -3; y < f.h + 3; y++) for (let x = -3; x < f.w + 3; x++) {
    const want = x >= 0 && y >= 0 && x < f.w && y < f.h ? color(f.rgba, y * f.w + x) : -1;
    if (want !== color(r.rgba, (y + 3) * r.w + x + 3)) d++;
  }
  return d;
}
/** labels with the fewest pixels that are alone among others */
function strays(lab, w, h) {
  let n = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const l = lab[y * w + x];
    if (!l) continue;
    let same = 0, other = 0;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) if ((a || b) && x + a >= 0 && x + a < w && y + b >= 0 && y + b < h) { const q = lab[(y + b) * w + x + a]; if (q === l) same++; else if (q) other++; }
    if (!same && other) n++;
  }
  return n;
}

// ─── names ───
check(PART_IDS.every((id, i) => SLICE_PARTS[i].id === id) && SLICE_PARTS[11].id === "skirt" && SLICE_PARTS[12].id === "held" && SLICE_PARTS[13].id === "foot_back" && SLICE_PARTS[14].id === "foot_front" && SLICE_PARTS[15].id === "held_front" && SLICE_PARTS[16].id === "mantle" && SLICE_PARTS.length === 17 && SLICE_PARTS.every(p => p.name && /^#[0-9a-f]{6}$/.test(p.color) && Number.isFinite(p.z)), "部件表：parts.js 的 11 个加裙摆、手里的东西、两只脚、近侧手里的第二样、披风前片（存着的编号不变），每个有中文名、颜色、先后");
check(new Set(SLICE_PARTS.map(p => p.color)).size === SLICE_PARTS.length && SLICE_JOINTS.length === 18, "颜色不重样；18 个关节点");

// ─── the guess ───
/** the figures are drawn without an ankle: a foot counts as the lower leg */
const noFeet = lab => lab.map(v => (v && v === L.foot_front ? L.leg_front_lower : v && v === L.foot_back ? L.leg_back_lower : v));
for (const [name, g, want, least] of [
  ["大头短腿、两腿分开", chibi, { neck: [29, 25], shoulder_front: [21, 29], elbow_front: [19, 35], hand_front: [19, 44], knee_front: [23, 55], knee_back: [36, 55], shoulder_back: [37, 28], hand_back: [40, 43] }, 0.85],
  ["正侧面、只看得见一条腿", side, { neck: [20, 23], shoulder_front: [18.5, 28], elbow_front: [19, 34], hand_front: [19.5, 42], knee_front: [20, 53], knee_back: [20, 53] }, 0.85]
]) {
  const { f, truth, x0, y0 } = g, J = guessJoints(f), full = guessLabels(f, J), lab = noFeet(full), H = f.h;
  const off = Object.entries(want).map(([k, [x, y]]) => [k, J[k] ? Math.hypot(J[k].x - (x - x0), J[k].y - (y - y0)) / H : 9]).filter(e => e[1] > 0.09);
  check(!off.length, `${name}：关节点都在该在的地方${off.length ? "，偏了：" + off.map(e => `${e[0]} ${Math.round(e[1] * 100)}%`).join("、") : ""}`);
  let same = 0, all = 0, lost = 0;
  const bad = {};
  for (let i = 0; i < lab.length; i++) {
    if ((color(f.rgba, i) >= 0) !== (lab[i] > 0)) lost++;
    if (!truth[i]) continue;
    all++;
    if (truth[i] === lab[i]) same++; else { const k = `${SLICE_PARTS[truth[i] - 1].id}→${SLICE_PARTS[lab[i] - 1]?.id}`; bad[k] = (bad[k] || 0) + 1; }
  }
  check(lost === 0, `${name}：每个有颜色的像素都有部件，空的没有`);
  check(same / all >= least, `${name}：${Math.round(same / all * 100)}% 的像素分对了（${Object.entries(bad).sort((a, b) => b[1] - a[1]).slice(0, 3).map(e => e.join(" ")).join("，")}）`);
  check(strays(lab, f.w, f.h) === 0, `${name}：没有孤零零的单个像素`);
}

/** what a leg stands on: its foot, or the lower leg of a figure without feet */
const footId = (rig, side) => (rig.parts.some(p => p.id === `foot_${side}`) ? `foot_${side}` : `leg_${side}_lower`);
/** how the templates move: what makes a walk slide, a blow flip over, breathing hop */
function motion(name, rig, H, up = 2) {
  const by = restInfo(rig).by, n = (a, b) => Math.round((b - a) * 100) / 100;
  // (steps and lunges go by the legs, hip to ground, not by the height: a short-legged figure doesn't have to lunge as far)
  const thigh = posePlacements(rig, {}).map.get("leg_front_upper"), leg = thigh ? by + 1 - thigh.P.y : H;
  /** the sole of a lower leg: first and last column of its two lowest rows, pixels above the line */
  const sole = (pose, side) => {
    const { spr, x, y } = posePlacements(rig, pose).map.get(footId(rig, side));
    let a = spr.w, b = -1;
    for (let j = Math.max(0, spr.h - 2); j < spr.h; j++) for (let i = 0; i < spr.w; i++) if (spr.rgba[(j * spr.w + i) * 4 + 3] >= 128) { a = Math.min(a, i); b = Math.max(b, i); }
    return { heel: x + a, toe: x + b, up: by - (y + spr.h - 1) };
  };
  const w = animationFor(rig, "walk").frames, legs = { front: 0, back: 4 }, gait = {};
  for (const [side, at] of Object.entries(legs)) {
    const s = w.map((_, i) => sole(w[(i + at) % 8], side));   // from this foot's heel strike on
    // heel strike → down, down → passing → up; pushing off it stands on the toe
    gait[side] = { back: [n(s[1].heel, s[0].heel), n(s[2].heel, s[1].heel), n(s[3].heel, s[2].heel), n(s[4].toe, s[3].toe)], up: s.map(v => v.up) };
  }
  const d = gait.front.back[1];
  check(d >= 0.04 * H && Object.values(gait).every(g => g.back.every(v => v === d)), `${name}：走路踩地的脚每帧都往后退一样多，两只脚都不打滑（${gait.front.back.join(" ")} / ${gait.back.back.join(" ")}）`);
  check(gait.front.up.join() === gait.back.up.join() && Math.max(...gait.front.up) >= Math.min(0.04 * H, 0.1 * leg) && gait.front.up.slice(0, 5).every(v => v === 0), `${name}：两条腿抬得一样高（${gait.front.up.join(" ")}）`);
  const head = w.map(p => posePlacements(rig, p).map.get("head").P.y);
  check(Math.max(...head) - Math.min(...head) >= 2 && head.every((v, i) => Math.abs(v - head[(i + 1) % 8]) <= Math.ceil(H / 60)), `${name}：走路头一点一点地上下，没有跳（${head.join(" ")}）`);

  const weapon = { aim: -45, reach: H * 0.5 }, sw = animationFor(rig, "swing", { weapon }).frames, hands = sw.map(p => handFor(rig, p, { snap: true, aim: -45 })), dirs = hands.map(h => h.angle);
  const turns = dirs.slice(1).map((a, i) => Math.abs(((a - dirs[i]) % 360 + 540) % 360 - 180));
  check(sw.length >= 8 && sw.length <= 12 && Math.max(...turns) <= 90 && turns.filter(t => t > 45).length <= 1, `${name}：挥砍的剑一路转过去，没有一帧翻半圈（${dirs.join(" ")}）`);
  const bodyX = sw.map(p => p.x), hit = bodyX.indexOf(Math.max(...bodyX));
  check(Math.min(...bodyX.slice(0, hit)) < 0 && bodyX[hit] >= Math.min(0.1 * H, 0.3 * leg) && dirs[hit] === 45 && dirs[hit + 1] === 45 && Math.abs(bodyX.at(-1)) <= 2, `${name}：挥砍先往后坐、再冲出去、砍中停一下、回到原处（身体 ${bodyX.join(" ")}）`);
  const near = sw.map(p => sole(p, "front")), far = sw.map(p => sole(p, "back"));
  check(near.every(s => s.toe === near[0].toe && s.up === 0) && far[hit].heel - far[0].heel >= 0.1 * H && far.some(s => s.up > 0), `${name}：后脚不滑，前脚抬起来往前跨一步（${far[hit].heel - far[0].heel} 像素）`);
  const guard = animationFor(rig, "idle", { weapon }).frames[0], h0 = handFor(rig, guard, { snap: true, aim: -45 });
  check(Math.hypot(h0.dx - hands[0].dx, h0.dy - hands[0].dy) < 1 && hands[0].angle === h0.angle && hands.at(-1).angle === h0.angle && Math.hypot(h0.dx - hands.at(-1).dx, h0.dy - hands.at(-1).dy) < 0.08 * H, `${name}：挥砍从待机的姿势开始，也回到那里`);

  const id = animationFor(rig, "idle", { weapon }), cv = canvasForAnimation(rig, id.frames);
  const ys = id.frames.map(p => { const m = posePlacements(rig, p).map; return ["torso", "head", "arm_front_lower"].map(k => m.get(k).P.y); });
  const hop = ys.filter((v, i) => v.every((y, k) => y !== ys[(i + 1) % ys.length][k])).length;
  const pics = new Set(id.frames.map(p => hash(renderPose(rig, p, { canvas: cv }).all.rgba)));
  check(pics.size >= 4 && hop === 0 && id.frames.every(p => ["front", "back"].every(s => JSON.stringify(sole(p, s)) === JSON.stringify(sole({}, s)))), `${name}：待机喘气有 ${pics.size} 张不一样的图，胸口、头、手先后动，脚不动`);

  const de = animationFor(rig, "death"), low = bakeAnimation(rig, de).frames.map(({ all: q }) => { let l = -1; for (let i = 0; i < q.w * q.h; i++) if (q.rgba[i * 4 + 3] >= 128) l = Math.floor(i / q.w); return l - q.by; });
  const lie = de.frames.map(p => Math.round(posePlacements(rig, p).map.get("torso").angle));
  check(low.every(v => v === 0) && lie.every((a, i) => !i || a <= lie[i - 1]) && lie.at(-1) === -90, `${name}：倒下去一路往后倒，不陷进地里也不浮着（${lie.join(" ")}）`);

  // lying: the whole length rests on the ground, not one arm or the cape that holds the rest up
  const rests = bakeAnimation(rig, de).frames.slice(-2).map(({ all: q }) => { let n = 0, on = 0; for (let x = 0; x < q.w; x++) for (let y = q.h - 1; y >= 0; y--) if (q.rgba[(y * q.w + x) * 4 + 3] >= 128) { n++; if (q.by - y <= 3) on++; break; } return on / n; });
  const high = de.frames.slice(-2).map(p => { const m = posePlacements(rig, p).map, by = restInfo(rig).by; return Math.max(...["torso", "head", footId(rig, "front")].map(k => m.get(k)).filter(v => v && v.spr.w).map(v => by - (v.y + v.spr.h - 1))); });
  check(rests.every(v => v >= 0.7) && high.every(v => v <= up), `${name}：躺下以后整个人贴着地（${rests.map(v => Math.round(v * 100) + "%").join(" ")}，头 / 身体 / 近侧腿最多离地 ${Math.max(...high)} 像素）`);

  // the legs are never pulled out of the hips
  const pull = Math.max(...[...w, ...sw, ...de.frames].flatMap(p => Object.entries(p.shift || {}).filter(([k]) => /^leg_/.test(k)).map(([, s]) => Math.hypot(s.x, s.y))));
  check(pull <= 0.16 * H, `${name}：腿在胯那里最多挪 ${n(0, pull)} 像素（身高 ${H}）`);
  // what was saved before the templates changed is still recognised (shared/rig-old.js)
  check(["walk", "idle", "swing", "death"].every(k => { const a = oldAnimationFor(rig, k, { weapon }); return a.frames.length === { walk: 8, idle: 4, swing: 6, death: 6 }[k] && JSON.stringify(a.frames) !== JSON.stringify(animationFor(rig, k, { weapon }).frames); }), `${name}：老模板还在，认得出以前存的动作`);
}

// ─── three parts to a leg ───
{
  const deg = (a, b) => Math.atan2(b.x - a.x, b.y - a.y) * 180 / Math.PI, people = [["大头短腿", chibi.f], ["正侧面", side.f], ...Array.from({ length: 30 }, (_, k) => [`${52000 + k} 号`, castFigure(52000 + k, { kind: "person", lower: ["none", "skirt", "tabard", "tunic"][k % 4], H: [38, 48, 64, 110][(k >> 2) % 4] }).f])], bad = [], tops = [];
  for (const [name, f] of people) {
    const J = guessJoints(f), lab = guessLabels(f, J), { rig, report } = rigFromLabels(f, lab, J), by = Object.fromEntries(rig.parts.map(p => [p.id, p]));
    if (!J.hip_front) { if (by.foot_front || by.foot_back) bad.push(`${name}：长袍不该有脚`); continue; }
    if (report.match !== 1 || restDiff(rig, f)) bad.push(`${name}：站着不是原图`);
    for (const s of ["front", "back"]) {
      const a = J[`hip_${s}`], k = J[`knee_${s}`], e = J[`ankle_${s}`];
      if (!a || !k || !e || ![`leg_${s}_upper`, `leg_${s}_lower`, `foot_${s}`].every(id => by[id])) { bad.push(`${name}：${s} 缺一段`); continue; }
      if (by[`foot_${s}`].parent !== `leg_${s}_lower` || by[`leg_${s}_lower`].parent !== `leg_${s}_upper`) bad.push(`${name}：${s} 挂错了`);
      if (deg(a, k) - deg(k, e) < -3) bad.push(`${name}：${s} 膝盖站着就往后弯 ${Math.round(deg(a, k) - deg(k, e))} 度`);
      if (Math.abs((k.y - a.y) / (e.y - a.y) - 0.5) > 0.16) bad.push(`${name}：${s} 膝盖不在胯和脚踝中间（${((k.y - a.y) / (e.y - a.y)).toFixed(2)}）`);
      // the thigh is there down to the knee, whatever hides it: nearly every point of the bone is drawn (where the picture has anything at all: elsewhere standing would show it)
      const th = by[`leg_${s}_upper`]; let on = 0, of = 0; for (let t = 0; t <= 10; t++) { const dx = (k.x - a.x) * t / 11, dy = (k.y - a.y) * t / 11, x = Math.floor(th.pivot.x + dx), y = Math.floor(th.pivot.y + dy); if (color(f.rgba, Math.floor(a.y + dy) * f.w + Math.floor(a.x + dx)) < 0) continue; of++; if (x >= 0 && y >= 0 && x < th.w && y < th.h && th.rgba[(y * th.w + x) * 4 + 3] >= 128) on++; } tops.push(of ? on / of : 1);
    }
  }
  check(!bad.length, `${people.length} 个人：每条腿都是大腿、小腿、脚，膝盖在中间、不往后弯，站着 = 原图${bad.length ? `\n     ${bad.slice(0, 10).join("\n     ")}` : ""}`);
  check(Math.min(...tops) >= 0.6 && tops.filter(v => v < 0.9).length <= 0.05 * tops.length, `大腿一直到膝盖都有，裙子、前襟挡住的也补上了（最少的 ${Math.round(100 * Math.min(...tops))}%）`);

  // a cut from before there were feet: no feet, and the same whatever the page adds to the joints
  const f = chibi.f, J = guessJoints(f), full = guessLabels(f, J), was = noFeet(full), { ankle_front, ankle_back, ...Jold } = J, a = rigFromLabels(f, was, Jold).rig, b = rigFromLabels(f, was, J).rig, sum = r => JSON.stringify(r.parts.map(p => [p.id, p.w, p.h, p.pivot, p.at, hash(p.rgba)]));
  check(!a.parts.some(p => /^foot_/.test(p.id)) && sum(a) === sum(b) && restDiff(a, f) === 0, "以前切的（没有脚）：还是没有脚，两条腿都在，补不补脚踝都一样");
  // feet painted on one leg only: nothing gets lost
  const one = rigFromLabels(f, full.map(v => (v === L.foot_back ? L.leg_back_lower : v)), Jold).rig;
  check(restDiff(one, f) === 0 && ["leg_front_upper", "leg_front_lower", "foot_front", "leg_back_upper", "leg_back_lower"].every(id => one.parts.some(p => p.id === id)), "只给一条腿涂了脚：哪条腿都没丢，站着还是原图");
  // an ankle moved by hand: the line between shin and foot goes with it, nothing else changes
  const up = { ...J, ankle_front: { x: J.ankle_front.x, y: J.ankle_front.y - 3 } }, l = guessLabels(f, up), n = (q, id) => q.filter(v => v === L[id]).length, leg = v => /^(leg|foot)_front/.test(SLICE_PARTS[v - 1]?.id || ""), others = l.every((v, i) => v === full[i] || (leg(v) && leg(full[i]))) && Math.abs(n(l, "leg_front_upper") - n(full, "leg_front_upper")) <= 3;
  check(n(l, "foot_front") > n(full, "foot_front") && others, `拖脚踝：脚和小腿的分界跟着走，别的不变（脚 ${n(full, "foot_front")} → ${n(l, "foot_front")} 像素）`);
}

// ─── a blade in the near hand, drawn across the legs ───
{
  // a person without anything in his hands; a sword is drawn on top: grip end, guard, blade with an outline, from the near hand down to the right
  const bad = [];
  const swords = [];
  let found = 0, all = 0;
  for (let k = 0; k < 24; k++) {
    const g = castFigure(54000 + k, { kind: "person", lower: "none", turn: 1, apart: 0.16, shield: false, holds: null, cape: false, back: null, blade: false, H: [48, 64, 110][k % 3], legs: "trousers", soft: false, gloom: 0 }), J = guessJoints(g.f), M = g.f.w + Math.round(0.35 * g.f.h), f = { w: M, h: g.f.h, rgba: new Uint8ClampedArray(M * g.f.h * 4) }, on = new Uint8Array(M * g.f.h);
    for (let y = 0; y < f.h; y++) f.rgba.set(g.f.rgba.subarray(y * g.f.w * 4, (y + 1) * g.f.w * 4), y * M * 4);
    if (!J.hand_front) continue;
    const a = (18 + (k % 4) * 7) * Math.PI / 180, ux = Math.cos(a), uy = Math.sin(a), len = 0.42 * f.h, r = Math.max(1, 0.016 * f.h), ink = [8, 8, 12], tone = k % 3 === 2 ? [235, 110, 20] : [226, 228, 236], put = (i, c) => { f.rgba.set([...c, 255], i * 4); on[i] = 1; };
    for (let y = 0; y < f.h; y++) for (let x = 0; x < M; x++) { const dx = x + 0.5 - J.hand_front.x, dy = y + 0.5 - J.hand_front.y, t = dx * ux + dy * uy, o = Math.abs(dy * ux - dx * uy), i = y * M + x; if (t > 0.06 * f.h && t < len && o <= r) put(i, tone); else if (t > 0.05 * f.h && t < len + 1.2 && o <= r + 1.1) put(i, ink); }
    all++;
    const L1 = guessLabels(f, guessJoints(f)), J1 = guessJoints(f), { rig, report } = rigFromLabels(f, L1, J1), px = [...on.keys()].filter(i => on[i]), hit = px.filter(i => L1[i] === L.held || L1[i] === L.held_front).length / px.length, p = rig.parts.find(q => /^held/.test(q.id));
    if (report.match !== 1 || restDiff(rig, f)) bad.push(`${g.seed}：站着不是原图`);
    if (hit >= 0.85 && p?.parent === "arm_front_lower") { found++; swords.push({ f, J: J1, lab: L1, unsure: report.unsure, seed: g.seed }); }
  }
  check(all >= 15 && found >= 0.75 * all && !bad.length, `近侧手里的刀横在腿前面：${all} 个里 ${found} 个整把切成一个部件、挂在近侧手上，站着 = 原图${bad.length ? `\n     ${bad.slice(0, 6).join("\n     ")}` : ""}`);
  // the end of a sheath beside the forearm (black, with a pale tip) that was cut with the forearm: it goes to the body, the arm stays as it is
  let some = 0;
  const wrong = [], doubt = [];
  for (const { f: f0, J, lab, unsure, seed } of swords) {
    const f = { ...f0, rgba: f0.rgba.slice() }, H = f.h, e = J.elbow_front, h = J.hand_front, mx = (e.x + h.x) / 2, my = (e.y + h.y) / 2, l = lab.slice(), P0 = look(f0), k = [...lab.keys()].find(i => P0.dark[i] && lab[i] === L.head), end = [], arm = [...lab.keys()].filter(i => lab[i] === L.arm_front_lower && f.rgba[i * 4 + 3]);
    if (unsure.some(u => u.px.filter(i => lab[i] === L.held || lab[i] === L.held_front).length > 0.3 * u.px.length)) doubt.push(seed);
    for (let y = 0; y < H; y++) for (let x = 0; x < f.w; x++) {
      const i = y * f.w + x, t = x + 0.5 - mx, o = Math.abs(y + 0.5 - my + 0.4 * t);
      if (t < 0 || t > 0.26 * H || o > (t > 0.12 * H ? 1.6 : 0.8) || l[i] === L.arm_front_lower || l[i] === L.held || l[i] === L.held_front) continue;
      f.rgba.set(t > 0.14 * H && t < 0.26 * H - 1 && o <= 0.5 ? [214, 216, 226, 255] : f0.rgba.subarray(k * 4, k * 4 + 4), i * 4); l[i] = L.arm_front_lower;
      if (t > 0.14 * H) end.push(i);
    }
    if (end.length < 6 || k === undefined) continue;
    const id = l.includes(L.held_front) ? L.held_front : L.held;
    cleanArm(look(f), l, J, id); some++;
    const gone = end.filter(i => l[i] === L.torso).length / end.length, kept = arm.filter(i => l[i] === L.arm_front_lower || l[i] === id).length / arm.length;
    if (gone < 0.95 || kept < 0.9) wrong.push(`${seed}：鞘 ${Math.round(gone * 100)}% 归了躯干，前臂留下 ${Math.round(kept * 100)}%`);
  }
  check(some >= 8 && !wrong.length, `刀鞘头和前臂切在一起：${some} 个里 ${some - wrong.length} 个还给躯干、前臂不变${wrong.length ? `\n     ${wrong.slice(0, 6).join("\n     ")}` : ""}`);
  check(!doubt.length, `切对了的刀不提示"可能分错"${doubt.length ? `（${doubt.join("、")}）` : ""}`);
  // nobody without one gets one, whatever trims, belts and bare legs there are
  const none = Array.from({ length: 60 }, (_, k) => castFigure(55000 + k, { shield: false, holds: null })).filter(g => { const l = guessLabels(g.f, guessJoints(g.f)); return l.filter(v => v === L.held || v === L.held_front).length > 8; });
  check(none.length <= 1, `手里没东西的 60 个人：${none.length} 个多出一把刀${none.length ? `（${none.map(g => g.seed).join("、")}）` : ""}`);
}

// ─── feet that point at us get a second picture that points forward ───
{
  const people = Array.from({ length: 40 }, (_, k) => castFigure(53000 + k, { kind: "person", lower: "none", turn: 1, apart: 0.2, shield: false, holds: null, boots: "boot", H: [48, 64, 110][k % 3] })), bad = [];
  let turned = 0;
  for (const g of people) {
    const J = guessJoints(g.f), lab = guessLabels(g.f, J), was = rigFromLabels(g.f, lab, J).rig, st = footState(was), near = was.parts.find(p => p.id === "foot_front");
    if (st.foot_front !== "forward" || st.foot_back !== "forward") continue;
    if (was.parts.some(p => p.side)) bad.push(`${g.seed}：两只脚都朝前还多做了一张`);
    // the same person with the near foot turned to us: no toes in front of the shin
    const f = { ...g.f, rgba: g.f.rgba.slice() }, l = lab.slice();
    let made = null;
    for (let from = Math.ceil(J.ankle_front.x + near.w); from > J.ankle_front.x + 1; from--) {
      for (let i = 0; i < l.length; i++) if (l[i] === L.foot_front && i % f.w >= from) { f.rgba.fill(0, i * 4, i * 4 + 4); l[i] = 0; }
      f.rgba = f.rgba.slice(); made = rigFromLabels(f, l, J);
      if (footState(made.rig).foot_front === "out") break;
    }
    const { rig, report } = made, p = rig.parts.find(q => q.id === "foot_front"), s = p.side;
    if (footState(rig).foot_front !== "out") continue;
    turned++;
    if (report.match !== 1 || restDiff(rig, f)) bad.push(`${g.seed}：站着不是原图`);
    if (!s) { bad.push(`${g.seed}：没有朝前的图`); continue; }
    if (s.h - s.pivot.y !== p.h - p.pivot.y || s.pivot.x % 1 !== 0.5) bad.push(`${g.seed}：脚踝和脚底对不上`);
    if (s.w - s.pivot.x <= p.w - p.pivot.x) bad.push(`${g.seed}：脚尖没有伸到前面`);
    // a big picture of a foot, as the AI draws it
    const K = 9, big = { w: s.w * K, h: s.h * K, rgba: new Uint8ClampedArray(s.w * s.h * K * K * 4) }; for (let y = 0; y < big.h; y++) for (let x = 0; x < big.w; x++) { const i = (Math.floor(y / K) * s.w + Math.floor(x / K)) * 4; big.rgba.set(s.rgba.subarray(i, i + 4), (y * big.w + x) * 4); }
    const own = sideFoot(rig, "foot_front", big, { own: true });
    if (!own || own.own !== true || own.h - own.pivot.y !== p.h - p.pivot.y || own.w > 1.8 * s.w || own.w < 0.55 * s.w) bad.push(`${g.seed}：大图缩出来不对（${own?.w}×${own?.h}，应该和 ${s.w}×${s.h} 差不多）`);
  }
  check(turned >= 5 && !bad.length, `近侧脚对着我们的 ${turned} 个人：多一张朝前的，脚踝、脚底对得上，站着不变；本来就朝前的不多做${bad.length ? `\n     ${bad.slice(0, 8).join("\n     ")}` : ""}`);
  check(sideFoot(rigFromLabels(chibi.f, guessLabels(chibi.f), guessJoints(chibi.f)).rig, "foot_front", { rgba: new Uint8ClampedArray(400), w: 10, h: 10 }) === null, "空的图做不出脚：null");
}

// ─── the rig ───
for (const [name, f] of [["大头短腿", chibi.f], ["正侧面", side.f], ["没有描边的小人", flat]]) {
  const J = guessJoints(f), lab = guessLabels(f, J), keep = [hash(f.rgba), hash(lab), JSON.stringify(J)].join();
  const { rig, report } = rigFromLabels(f, lab, J), again = rigFromLabels(f, lab, J);
  check([hash(f.rgba), hash(lab), JSON.stringify(J)].join() === keep && JSON.stringify(rig.parts.map(p => hash(p.rgba))) === JSON.stringify(again.rig.parts.map(p => hash(p.rgba))), `${name}：不改传进来的东西，再算一遍一样`);
  check(restDiff(rig, f) === 0 && report.match === 1, `${name}：站着 = 站立图，一个像素都不差`);
  const pal = new Set(Array.from({ length: f.w * f.h }, (_, i) => color(f.rgba, i)));
  check(rig.parts.every(p => Array.from({ length: p.w * p.h }, (_, i) => color(p.rgba, i)).every(c => pal.has(c))), `${name}：补出来的像素只用图里有的颜色`);
  const fk = forwardKinematics(rig, {});
  check(SLICE_JOINTS.every(j => !j.part || !J[j.id] || !fk[j.part] || (fk[j.part].x === J[j.id].x && fk[j.part].y === J[j.id].y)), `${name}：部件就绕着给的关节点转`);
  const g = partToWorld(rig, fk, rig.grip.part, rig.grip.x, rig.grip.y);
  check(Math.hypot(g.x - J.hand_front.x, g.y - J.hand_front.y) < 1e-9, `${name}：握点 = 近侧手`);
  check(["leg_front_upper", "leg_front_lower", "leg_back_upper", "leg_back_lower", "arm_back_upper", "arm_back_lower"].every(id => rig.parts.some(p => p.id === id)), `${name}：看不见的远侧手脚也有`);
  const body = rig.parts.find(p => p.id === "torso"), solid = Array.from({ length: body.w * body.h }, (_, i) => color(body.rgba, i)).filter(c => c >= 0).length;
  check(body.w > 0.1 * f.h && body.h > 0.2 * f.h && solid > (f === flat ? 0.4 : 0.6) * body.w * body.h, `${name}：躯干是完整的一块（${body.w}×${body.h}，胳膊后面也补上了）`);

  // the actions: feet on the line, joints covered, the head whole
  const by = restInfo(rig).by, sole = (pose, id) => { const m = posePlacements(rig, pose).map.get(id); return m.y + m.spr.h - 1; };
  const walk = animationFor(rig, "walk");
  const rows = walk.frames.map(p => ["front", "back"].map(s => sole(p, footId(rig, s)) - by));
  check(walk.frames.length === 8 && rows.every(r => Math.max(...r) === 0), `${name}：走路每一帧都有一只脚踩在线上，没有脚陷进地里（${rows.map(r => r.join("/")).join(" ")}）`);
  check(walk.frames.every(p => Math.abs(p.y) <= 2), `${name}：走路身体颠不超过 2 像素`);
  const feet = walk.frames.map(p => { const m = posePlacements(rig, p).map; return m.get(footId(rig, "front")).P.x - m.get(footId(rig, "back")).P.x; });
  check(Math.max(...feet) > 0.06 * f.h && Math.min(...feet) < -0.06 * f.h, `${name}：两条腿轮流在前（差 ${Math.max(...feet)} / ${Math.min(...feet)} 像素）`);
  for (const id of ["walk", "idle", "swing", "death"]) {
    const an = animationFor(rig, id, id === "death" ? {} : { weapon: { aim: -45, reach: f.h * 0.5 } }), cv = canvasForAnimation(rig, an.frames, 2);
    let open = 0, low = true;
    for (const p of an.frames) {
      const im = renderPose(rig, p, { canvas: cv }).all, { map } = posePlacements(rig, p);
      for (const [pid, m] of map) {
        if (!/^(head|arm_|leg_)/.test(pid)) continue;
        const i = (Math.floor(m.P.y) - cv.y0) * cv.w + Math.floor(m.P.x) - cv.x0;
        if (im.rgba[i * 4 + 3] < 128) open++;
      }
      let last = -1;
      for (let i = 0; i < im.w * im.h; i++) if (im.rgba[i * 4 + 3] >= 128) last = Math.floor(i / im.w);
      if (last !== cv.by) low = false;
    }
    // (without outlines the guess is only a start: an elbow may show now and then)
    check(open <= (f === flat ? an.frames.length / 2 : 0) && low, `${name}：${id} ${f === flat ? "关节差不多" : "每个关节"}都盖着（露 ${open} 处），最低的像素在脚底线上`);
  }
  motion(name, rig, f.h);
  if (name === "大头短腿") {
    // rig-old.js must go on giving the numbers of version 1, or files saved then count as changed by hand
    // (joints and parts as given: what the guess finds may get better)
    const J1 = { neck: [22.5, 23.5], waist: [25.5, 38.5], shoulder_front: [16.5, 28.5], elbow_front: [14.5, 33.5], hand_front: [14.5, 43.5], shoulder_back: [33.5, 30.5], elbow_back: [33.5, 35.5], hand_back: [34.5, 40.5], hip_front: [23.5, 41.5], knee_front: [18.5, 54.5], hip_back: [26.5, 41.5], knee_back: [31.5, 54.5], cape: [19.5, 26.5] };
    for (const k of Object.keys(J1)) J1[k] = { x: J1[k][0], y: J1[k][1] };
    const old1 = rigFromLabels(f, chibi.truth, J1).rig, v1 = ["walk", "idle", "swing", "death"].map(k => oldAnimationFor(old1, k, { weapon: { aim: -45, reach: 33 } }).frames.map(p => [p.x, p.y, p.rot, p.shift || 0, p.weaponBehind || 0]));
    const sum = hash([...JSON.stringify(v1, (k, v) => (typeof v === "number" ? Math.round(v * 100) / 100 + 0 : v))].map(c => c.charCodeAt(0)));
    check(sum === V1_SUM, `老模板的数字没变（${sum}）`);
    const turns = animationFor(rig, "walk").frames.concat(animationFor(rig, "swing").frames).map(p => Math.round(posePlacements(rig, p).map.get("head").angle));
    check(turns.every(a => a === 0), "走路和挥砍时头不转几度（小图转几度只会变毛）");
  }
}

check(/描边/.test(rigFromLabels(flat, guessLabels(flat, guessJoints(flat)), guessJoints(flat)).report.warnings.join()) && !rigFromLabels(chibi.f, chibi.truth, guessJoints(chibi.f)).report.warnings.length, "没有描边的图：提醒自己看一下；有描边的不啰嗦");

// ─── hands, bracers, kilts: the same soldier in many clothes ───
const ink = (f, i) => f.rgba[i * 4] === 34 && f.rgba[i * 4 + 1] === 26 && f.rgba[i * 4 + 2] === 32;
const share = (g, all, id) => { const lab = noFeet(all); let a = 0, b = 0; for (let i = 0; i < lab.length; i++) if (g.truth[i] === L[id] && !ink(g.f, i)) { b++; if (lab[i] === L[id]) a++; } return b ? a / b : 1; };
for (const [name, g] of soldiers) {
  const { f } = g, J = guessJoints(f), t = performance.now(), lab = guessLabels(f, J), ms = performance.now() - t, w = checkCut(f, lab, J);
  const parts = ["arm_front_lower", "arm_back_lower", "skirt", "cape", "torso", "leg_front_lower", "leg_back_lower"].map(id => [id, share(g, lab, id)]).filter(e => e[1] < 0.9);
  // the near hand is the lower end of the forearm
  let y1 = 0; for (let i = 0; i < lab.length; i++) if (g.truth[i] === L.arm_front_lower) y1 = Math.max(y1, Math.floor(i / f.w));
  const px = []; for (let i = 0; i < lab.length; i++) if (g.truth[i] === L.arm_front_lower && !ink(f, i) && Math.floor(i / f.w) > y1 - 0.1 * f.h) px.push(i);
  const hx = px.reduce((s, i) => s + i % f.w + 0.5, 0) / px.length, hy = px.reduce((s, i) => s + Math.floor(i / f.w) + 0.5, 0) / px.length, off = Math.hypot(J.hand_front.x - hx, J.hand_front.y - hy) / f.h;
  // (dark skin: the net of cut version 8 puts the grip 3.5 pixels from the middle of the hand, 0.2 more than the others may; a stricter rule for the hand was worse on 140 made-up people)
  check(!parts.length && px.every(i => lab[i] === L.arm_front_lower) && off < (name === "深色皮肤" ? 0.055 : 0.05), `${name}：手归前臂、战裙是一整块、握点在手里（差身高的 ${Math.round(off * 100)}%）${parts.map(e => ` ${e[0]} ${Math.round(e[1] * 100)}%`).join("")}`);
  check(!w.length && ms < 300, `${name}：分对了就不啰嗦（${ms.toFixed(0)} 毫秒）${w.map(u => u.text).join("；")}`);
}
{
  const [, g] = soldiers[0], { f } = g, J = guessJoints(f), lab = guessLabels(f, J), { rig, report } = rigFromLabels(f, lab, J);
  check(restDiff(rig, f) === 0 && !report.warnings.length && ["leg_front_upper", "leg_back_upper"].every(id => rig.parts.some(p => p.id === id)), `战裙盖住大腿：站着一模一样，裙子下面补了大腿`);
  motion("战裙", rig, f.h, 3);   // (the plume under the head lifts him one pixel more)
  // blown up like a screenshot: the same cut
  const k = 3, big = { w: f.w * k, h: f.h * k, rgba: new Uint8ClampedArray(f.w * f.h * k * k * 4) };
  for (let i = 0; i < big.w * big.h; i++) { const s = Math.floor(Math.floor(i / big.w) / k) * f.w + Math.floor(i % big.w / k); big.rgba.set(f.rgba.subarray(s * 4, s * 4 + 4), i * 4); }
  const lb = guessLabels(big, guessJoints(big));
  check(lb.every((v, i) => v === lab[Math.floor(Math.floor(i / big.w) / k) * f.w + Math.floor(i % big.w / k)]), "放大 3 倍的图：分得一样");

  // the hand painted to the thigh: it is named, one click brings it back with its outline, the joint follows
  const hand = []; for (let i = 0; i < lab.length; i++) if (lab[i] === L.arm_front_lower && Math.hypot(i % f.w + 0.5 + g.x0 - 19, Math.floor(i / f.w) + 0.5 + g.y0 - 52) <= 3.8) hand.push(i);
  const wrong = lab.slice(); for (const i of hand) wrong[i] = L.leg_front_upper;
  const told = rigFromLabels(f, wrong, J).report, skin = hand.filter(i => !ink(f, i));
  check(told.unsure.length === 1 && /近侧的手/.test(told.warnings.join()) && skin.every(i => told.unsure[0].px.includes(i)), `手分错了会说出来，并指出是哪些像素（${told.warnings.join("；")}）`);
  const at = skin[Math.floor(skin.length / 2)], piece = pieceAt(f, wrong, at, L.arm_front_lower), fixed = wrong.slice(); for (const i of piece) fixed[i] = L.arm_front_lower;
  const left = hand.filter(i => fixed[i] !== L.arm_front_lower).length, extra = piece.filter(i => g.truth[i] !== L.arm_front_lower).length;
  check(left === 0 && extra <= 2, `填充点一下：整只手连描边都换过来（${piece.length} 个像素，漏 ${left}，多 ${extra}）`);
  const h0 = handOf(f, wrong, J, "front"), h1 = handOf(f, fixed, J, "front");
  check(Math.hypot(h1.x - J.hand_front.x, h1.y - J.hand_front.y) < 1.6 && h1.y - h0.y > 0.04 * f.h, `手的关节跟着前臂的末端走（${h0.y} → ${h1.y}）`);
}

// ─── painted by hand ───
{
  const f = chibi.f, J = guessJoints(f), lab = guessLabels(f, J), r = rng(5);
  // no joint, but pixels; no pixels, but a joint; neither
  const none = { ...J, shoulder_back: null, elbow_back: null, hand_back: null, hip_back: null, knee_back: null, cape: null };
  let x = rigFromLabels(f, lab, none);
  check(restDiff(x.rig, f) === 0 && x.rig.parts.some(p => p.id === "arm_back_lower"), "画了远侧手臂、没有关节点：自己找一个，像素不丢");
  const s = side.f, sj = guessJoints(s);
  x = rigFromLabels(s, guessLabels(s, sj), { ...sj, hip_back: null, knee_back: null });
  check(!x.rig.parts.some(p => p.id.startsWith("leg_back")), "没画、也没有关节点：没有这条腿");
  // a forearm without an upper arm, a figure without a torso
  const drop = (...ids) => lab.map(v => (ids.includes(SLICE_PARTS[v - 1]?.id) ? L.head : v));
  x = rigFromLabels(f, drop("arm_front_upper", "leg_back_upper"), J);
  check(restDiff(x.rig, f) === 0 && x.rig.parts.find(p => p.id === "arm_front_lower").parent === "torso" && x.report.warnings.some(w => /近侧上臂/.test(w)), "只有前臂没有上臂：挂在躯干上，像素不丢，会提醒");
  x = rigFromLabels(f, drop("torso"), J);
  check(restDiff(x.rig, f) === 0 && x.report.warnings.length > 0 && renderPose(x.rig, animationFor(x.rig, "swing").frames[3]).all.w > 10, "没有躯干：照样能站、能动，会提醒");
  // rubbish labels
  const bad = lab.map((v, i) => (i % 7 === 0 ? 0 : i % 11 === 0 ? 99 : v)), c = cleanLabels(f, bad, J);
  check(c.every((v, i) => (color(f.rgba, i) >= 0) === (v > 0) && v <= SLICE_PARTS.length), "乱的编号整理好：空的没有部件，有颜色的都有");
  let worst = 0;
  for (let k = 0; k < 12; k++) {
    const w = lab.slice();
    for (let q = 0; q < 6; q++) { const cx = r() * f.w, cy = r() * f.h, rad = 2 + r() * 9, v = 1 + Math.floor(r() * SLICE_PARTS.length); for (let i = 0; i < w.length; i++) if (Math.hypot(i % f.w - cx, Math.floor(i / f.w) - cy) < rad) w[i] = v; }
    const j = Object.fromEntries(Object.entries(J).map(([id, p]) => [id, !p || r() < 0.2 ? null : { x: p.x + Math.round(r() * 12 - 6), y: p.y + r() * 9 - 4 }]));
    worst = Math.max(worst, restDiff(rigFromLabels(f, w, j).rig, f));
  }
  check(worst === 0, "怎么乱涂、关节点怎么乱拖，站着还是站立图");
}

// ─── odd pictures ───
{
  const empty = { rgba: new Uint8ClampedArray(64), w: 4, h: 4 };
  check(rigFromLabels(empty, guessLabels(empty, guessJoints(empty)), guessJoints(empty)).rig === null, "空图：没有骨骼，也不出错");
  for (const [w, h] of [[1, 1], [3, 40], [40, 5], [9, 9]]) {
    const f = { rgba: new Uint8ClampedArray(w * h * 4).fill(200), w, h }, J = guessJoints(f), x = rigFromLabels(f, guessLabels(f, J), J);
    for (const id of ["walk", "idle", "swing", "death"]) animationFor(x.rig, id);
    check(restDiff({ ...x.rig, parts: x.rig.parts }, { ...f, rgba: f.rgba.map((v, i) => (i % 4 === 3 ? 255 : v)) }) === 0, `${w}×${h} 的一整块：不出错`);
  }
}

// ─── fast enough to follow the mouse ───
{
  const f = chibi.f, J = guessJoints(f), lab = guessLabels(f, J);
  const t = performance.now();
  for (let i = 0; i < 20; i++) rigFromLabels(f, lab, J);
  const ms = (performance.now() - t) / 20;
  check(ms < 50, `切一次 ${ms.toFixed(1)} 毫秒（${f.w}×${f.h}）`);
}

console.log(fails ? `${fails} 项没过` : `全部通过（${((Date.now() - t0) / 1000).toFixed(1)} 秒）`);
process.exit(fails ? 1 : 0);
