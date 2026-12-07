// node pixel/test/slice.test.mjs — standing picture → rig without AI (shared/slice.js), on made-up figures whose parts are known
import { SLICE_PARTS, SLICE_JOINTS, guessJoints, guessLabels, cleanLabels, rigFromLabels } from "../shared/slice.js";
import { PART_IDS } from "../shared/parts.js";
import { frameFromRegion } from "../shared/character.js";
import { renderPose, restInfo, animationFor, forwardKinematics, posePlacements, partToWorld, canvasForAnimation } from "../shared/rig.js";
import { standingPicture } from "./parts-figure.mjs";

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "OK  " : "FAIL"} ${msg}`); if (!ok) fails++; };
function rng(seed) { return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296); }
const L = Object.fromEntries(SLICE_PARTS.map((p, i) => [p.id, i + 1]));
const t0 = Date.now();

// ─── figures: outlined shapes painted back to front, each belongs to a part ───
const INK = [34, 26, 32];
function figure(w, h, shapes) {
  const rgba = new Uint8ClampedArray(w * h * 4), truth = new Uint8Array(w * h);
  for (const [id, color, inside] of shapes) {
    const at = (x, y) => inside(x + 0.5, y + 0.5);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (at(x, y)) {
      const rim = !(at(x - 1, y) && at(x + 1, y) && at(x, y - 1) && at(x, y + 1));
      rgba.set([...(rim ? INK : color), 255], (y * w + x) * 4);
      truth[y * w + x] = L[id];
    }
  }
  const f = frameFromRegion(rgba, w, h);
  let x0 = w, y0 = h;
  for (let i = 0; i < w * h; i++) if (truth[i]) { x0 = Math.min(x0, i % w); y0 = Math.min(y0, Math.floor(i / w)); }
  const t = new Uint8Array(f.w * f.h);
  for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) t[y * f.w + x] = truth[(y + y0) * w + x + x0];
  return { f, truth: t, x0, y0 };
}
const ball = (cx, cy, rx, ry = rx) => (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
const box = (x0, y0, x1, y1) => (x, y) => x > x0 && x < x1 && y > y0 && y < y1;
const bar = (ax, ay, bx, by, r) => (x, y) => {
  const vx = bx - ax, vy = by - ay, k = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy)));
  return Math.hypot(x - ax - k * vx, y - ay - k * vy) <= r;
};
const any = (...s) => (x, y) => s.some(f => f(x, y));
const SKIN = [232, 190, 150], HAIR = [214, 150, 70], STEEL = [200, 198, 205], DIM = [130, 126, 140], BLUE = [60, 80, 160], NAVY = [44, 52, 110], GOLD = [220, 170, 70], PALE = [240, 236, 225];
// big head, short limbs, legs apart, pauldron, tabard, cape (like his knight)
const chibi = figure(52, 70, [
  ["cape", NAVY, (x, y) => y > 26 && y < 59 && x > 21 - (y - 26) * 0.5 && x < 30],
  ["arm_back_lower", DIM, bar(39, 37, 40, 43, 3)], ["arm_back_upper", DIM, bar(37, 28, 38.5, 34, 3)],
  ["leg_back_lower", DIM, any(bar(36, 56, 36, 64, 3.2), box(33, 62, 43, 67))], ["leg_back_upper", STEEL, bar(31, 44, 36, 54, 4)],
  ["leg_front_lower", STEEL, any(bar(23, 57, 22, 64, 3.2), box(19, 62, 28, 67))], ["leg_front_upper", PALE, bar(28, 43, 23, 54, 4.2)],
  ["torso", STEEL, (x, y) => y > 24 && y < 41 && x > 22 && x < 37],
  ["skirt", BLUE, (x, y) => y > 40 && y < 56 && x > 29 && x < 36],
  ["head", HAIR, ball(29, 13, 12, 12)], ["head", SKIN, ball(34, 16, 6, 6)],
  ["arm_front_lower", PALE, bar(19, 38, 19, 44, 4)], ["arm_front_upper", GOLD, ball(21, 29, 6, 5)]
]);
// straight from the side: one leg and one arm cover the other
const side = figure(40, 70, [
  ["cape", NAVY, (x, y) => y > 26 && y < 60 && x > 14 - (y - 26) * 0.15 && x < 20],
  ["leg_front_lower", GOLD, any(bar(20, 54, 20, 63, 3.2), box(16.5, 61, 27, 66))], ["leg_front_upper", PALE, bar(20, 42, 20, 51, 4)],
  ["torso", STEEL, (x, y) => y > 23 && y < 42 && x > 14 && x < 26], ["head", HAIR, ball(20, 13, 9, 10)],
  ["arm_front_lower", PALE, bar(19, 37, 19.5, 42, 3)], ["arm_front_upper", GOLD, bar(18.5, 27, 18.5, 31, 4)]
]);
const flat = (() => { const s = standingPicture(); return frameFromRegion(s.rgba, s.w, s.h); })();   // no outlines at all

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
check(PART_IDS.every((id, i) => SLICE_PARTS[i].id === id) && SLICE_PARTS.at(-1).id === "skirt" && SLICE_PARTS.every(p => p.name && /^#[0-9a-f]{6}$/.test(p.color) && Number.isFinite(p.z)), "部件表：parts.js 的 11 个加裙摆，每个有中文名、颜色、先后");
check(new Set(SLICE_PARTS.map(p => p.color)).size === SLICE_PARTS.length && SLICE_JOINTS.length === 13, "颜色不重样；13 个关节点");

// ─── the guess ───
for (const [name, g, want, least] of [
  ["大头短腿、两腿分开", chibi, { neck: [29, 25], shoulder_front: [21, 29], elbow_front: [19, 35], hand_front: [19, 44], knee_front: [23, 55], knee_back: [36, 55], shoulder_back: [37, 28], hand_back: [40, 43] }, 0.85],
  ["正侧面、只看得见一条腿", side, { neck: [20, 23], shoulder_front: [18.5, 28], elbow_front: [19, 34], hand_front: [19.5, 42], knee_front: [20, 53], knee_back: [20, 53] }, 0.85]
]) {
  const { f, truth, x0, y0 } = g, J = guessJoints(f), lab = guessLabels(f, J), H = f.h;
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
  const rows = walk.frames.map(p => ["leg_front_lower", "leg_back_lower"].map(id => sole(p, id) - by));
  check(walk.frames.length === 8 && rows.every(r => Math.max(...r) === 0), `${name}：走路每一帧都有一只脚踩在线上，没有脚陷进地里（${rows.map(r => r.join("/")).join(" ")}）`);
  check(walk.frames.every(p => Math.abs(p.y) <= 2), `${name}：走路身体颠不超过 2 像素`);
  const feet = walk.frames.map(p => { const m = posePlacements(rig, p).map; return m.get("leg_front_lower").P.x - m.get("leg_back_lower").P.x; });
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
    // (without outlines the guess is only a start: a joint may show in a frame or two)
    check(open <= (f === flat ? 3 : 0) && low, `${name}：${id} ${f === flat ? "关节差不多" : "每个关节"}都盖着（露 ${open} 处），最低的像素在脚底线上`);
  }
  if (name === "大头短腿") {
    const turns = animationFor(rig, "walk").frames.concat(animationFor(rig, "swing").frames).map(p => Math.round(posePlacements(rig, p).map.get("head").angle));
    check(turns.every(a => a === 0), "走路和挥砍时头不转几度（小图转几度只会变毛）");
  }
}

check(/描边/.test(rigFromLabels(flat, guessLabels(flat, guessJoints(flat)), guessJoints(flat)).report.warnings.join()) && !rigFromLabels(chibi.f, chibi.truth, guessJoints(chibi.f)).report.warnings.length, "没有描边的图：提醒自己看一下；有描边的不啰嗦");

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
    const j = Object.fromEntries(Object.entries(J).map(([id, p]) => [id, r() < 0.2 ? null : { x: p.x + Math.round(r() * 12 - 6), y: p.y + r() * 9 - 4 }]));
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
