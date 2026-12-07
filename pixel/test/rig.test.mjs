// node pixel/test/rig.test.mjs — 2D skeleton (rig): joints, pixel-art rotation, two-layer frames, templates
import {
  forwardKinematics, partToWorld, rotateSprite, placeSprite, drawSprite, renderPose, canvasForAnimation, bakeAnimation,
  restInfo, walk, idle, swing, death, ANIMATION_TEMPLATES, poseFromWorld, handFor, cleanWeaponDir
} from "../shared/rig.js";
import { weaponMatrix, handToFrame, weaponTurn } from "../shared/hands.js";
import { stripFromFrames } from "../shared/character.js";

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "OK  " : "FAIL"} ${msg}`); if (!ok) fails++; };
const near = (a, b, e = 0.01) => Math.abs(a - b) <= e;
const r2 = v => Math.round(v * 100) / 100;

// ─── synthetic pictures ────────────────────────────────────────────────────────

function rect(w, h, c, edit) {
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) rgba.set([...c, 255], i * 4);
  if (edit) edit((x, y, cc) => rgba.set(cc ? [...cc, 255] : [0, 0, 0, 0], (y * w + x) * 4));
  return rgba;
}
const keyAt = (f, x, y) => { const o = (y * f.w + x) * 4; return f.rgba[o + 3] < 128 ? 0 : (f.rgba[o] << 16) | (f.rgba[o + 1] << 8) | f.rgba[o + 2]; };
function colours(f) {
  const s = new Set();
  for (let i = 0; i < f.w * f.h; i++) if (f.rgba[i * 4 + 3] >= 128) s.add((f.rgba[i * 4] << 16) | (f.rgba[i * 4 + 1] << 8) | f.rgba[i * 4 + 2]);
  return s;
}
const opaque = f => { let n = 0; for (let i = 3; i < f.rgba.length; i += 4) if (f.rgba[i] >= 128) n++; return n; };
function lowestRow(f) { for (let y = f.h - 1; y >= 0; y--) for (let x = 0; x < f.w; x++) if (f.rgba[(y * f.w + x) * 4 + 3] >= 128) return y; return -1; }
function highestRow(f) { for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) if (f.rgba[(y * f.w + x) * 4 + 3] >= 128) return y; return -1; }

const C = {
  torso: [60, 120, 200], head: [240, 200, 150], cape: [170, 40, 50],
  arm_front_upper: [80, 190, 90], arm_front_lower: [60, 160, 70], arm_back_upper: [40, 110, 50], arm_back_lower: [30, 90, 40],
  leg_front_upper: [230, 170, 40], leg_front_lower: [200, 140, 30], leg_back_upper: [140, 100, 20], leg_back_lower: [120, 80, 15]
};
/**
 * A standard side-view humanoid, 54 tall, made of rectangles laid out like a standing figure (world = picture
 * coordinates): joints given in world pixels, every joint at a pixel centre.
 */
function humanoid(skip = []) {
  const L = {
    //            x0 y0  w   h   parent              z   joint (world)
    torso: [8, 20, 8, 18, null, 5, 11.5, 37.5],
    head: [7, 6, 10, 14, "torso", 8, 11.5, 19.5],
    cape: [5, 21, 4, 30, "torso", 0, 7.5, 22.5],
    arm_front_upper: [10, 21, 4, 9, "torso", 9, 11.5, 22.5],
    arm_front_lower: [10, 30, 4, 9, "arm_front_upper", 10, 11.5, 30.5],
    arm_back_upper: [10, 21, 4, 9, "torso", 1, 11.5, 22.5],
    arm_back_lower: [10, 30, 4, 9, "arm_back_upper", 2, 11.5, 30.5],
    leg_front_upper: [9, 38, 5, 8, "torso", 6, 11.5, 38.5],
    leg_front_lower: [9, 46, 8, 8, "leg_front_upper", 7, 11.5, 46.5],
    leg_back_upper: [9, 38, 5, 8, "torso", 3, 11.5, 38.5],
    leg_back_lower: [9, 46, 8, 8, "leg_back_upper", 4, 11.5, 46.5]
  };
  const parts = [];
  for (const [id, [x0, y0, w, h, parent, z, jx, jy]] of Object.entries(L)) {
    if (skip.includes(id)) continue;
    // lower legs: shin 5 wide, foot sticks out forward on the last 3 rows
    const rgba = rect(w, h, C[id], id.endsWith("_lower") && id.startsWith("leg") ? p => { for (let y = 0; y < h - 3; y++) for (let x = 5; x < w; x++) p(x, y, null); } : null);
    const par = parent && L[parent];
    parts.push({ id, rgba, w, h, z, parent, origin: { x: x0, y: y0 }, pivot: { x: jx - x0, y: jy - y0 }, at: par ? { x: jx - par[0], y: jy - par[1] } : { x: jx, y: jy } });
  }
  return { version: 1, view: "right", height: 54, parts, weaponZ: 8.5, grip: { part: "arm_front_lower", x: 1.5, y: 7.5 } };
}

// ─── forward kinematics ────────────────────────────────────────────────────────
{
  // torso 4×10 (pivot bottom centre), arm 2×6 hanging from (2, 2) of the torso, forearm 2×6 from the arm's end
  const rig = {
    version: 1, height: 10, weaponZ: 8.5,
    parts: [
      { id: "torso", rgba: rect(4, 10, [10, 10, 200]), w: 4, h: 10, pivot: { x: 2, y: 10 }, parent: null, z: 5 },
      { id: "arm", rgba: rect(2, 6, [10, 200, 10]), w: 2, h: 6, pivot: { x: 1, y: 0 }, parent: "torso", at: { x: 2, y: 2 }, z: 9 },
      { id: "fore", rgba: rect(2, 6, [200, 10, 10]), w: 2, h: 6, pivot: { x: 1, y: 0 }, parent: "arm", at: { x: 1, y: 6 }, z: 10 }
    ],
    grip: { part: "fore", x: 1, y: 5.5 }
  };
  const rest = forwardKinematics(rig, {});
  check(near(rest.torso.x, 2) && near(rest.torso.y, 10) && near(rest.arm.x, 2) && near(rest.arm.y, 2) && near(rest.fore.x, 2) && near(rest.fore.y, 8),
    `站着：关节都在原位（躯干 ${rest.torso.x},${rest.torso.y}，肩 ${rest.arm.x},${rest.arm.y}，肘 ${rest.fore.x},${rest.fore.y}）`);
  // independent: compose rotations by hand
  const rot = { torso: 90, arm: -45, fore: 30 }, pose = { x: 3, y: -1, rot };
  const fk = forwardKinematics(rig, pose);
  const R = (x, y, d) => { const a = d * Math.PI / 180; return [Math.cos(a) * x - Math.sin(a) * y, Math.sin(a) * x + Math.cos(a) * y]; };
  const t = [2 + 3, 10 - 1];
  const [ax, ay] = R(0, -8, 90), shoulder = [t[0] + ax, t[1] + ay];   // (2,2) − pivot (2,10) = (0,−8)
  const [ex, ey] = R(0, 6, 45), elbow = [shoulder[0] + ex, shoulder[1] + ey];
  check(near(fk.torso.angle, 90) && near(fk.arm.angle, 45) && near(fk.fore.angle, 75), `转角一层层加起来（${fk.torso.angle} / ${fk.arm.angle} / ${fk.fore.angle}）`);
  check(near(fk.arm.x, shoulder[0]) && near(fk.arm.y, shoulder[1]) && near(fk.fore.x, elbow[0]) && near(fk.fore.y, elbow[1]),
    `肩、肘的位置对（肩 ${r2(fk.arm.x)},${r2(fk.arm.y)}；肘 ${r2(fk.fore.x)},${r2(fk.fore.y)}，应为 ${r2(elbow[0])},${r2(elbow[1])}）`);
  const g = partToWorld(rig, fk, "fore", 1, 5.5), [gx, gy] = R(0, 5.5, 75);
  check(near(g.x, elbow[0] + gx) && near(g.y, elbow[1] + gy), `部件里的点换到世界坐标（握点 ${r2(g.x)},${r2(g.y)}）`);
  const sh = forwardKinematics(rig, { shift: { arm: { x: 0, y: 1 } } });
  check(near(sh.arm.y, 3) && near(sh.fore.y, 9), "shift：挪动关节，挂在下面的一起走");

  // the hand point follows the forearm
  const restI = restInfo(rig);
  let ok = true, worst = 0;
  for (const a of [0, 37, 90, -120]) {
    const r = renderPose(rig, { rot: { arm: 20, fore: a } });
    const fk2 = forwardKinematics(rig, { rot: { arm: 20, fore: a } });
    const gp = partToWorld(rig, fk2, "fore", 1, 5.5);
    const dx = gp.x - (restI.ax + 0.5), dy = gp.y - (restI.by + 1);
    worst = Math.max(worst, Math.abs(r.hand.dx - dx), Math.abs(r.hand.dy - dy));
    if (!near(r.hand.angle, ((90 + 20 + a + 540) % 360) - 180) || r.hand.flip || r.hand.behind) ok = false;
  }
  check(ok && worst <= 0.75, `手的挂点跟着前臂走：方向 = 前臂方向，位置差最多 ${r2(worst)} 像素（对齐到格子造成）`);
  const wr = renderPose(rig, { rot: { fore: 10, weapon: 25 } });
  check(near(wr.hand.angle, 125), `rot.weapon（手腕）加在方向上（${wr.hand.angle}）`);
}

// ─── pixel-art rotation ────────────────────────────────────────────────────────
{
  // 5×7 picture, every pixel its own colour, a hole inside (corners opaque so nothing gets cropped)
  const w = 5, h = 7, rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) rgba.set([x * 40 + 10, y * 30 + 5, 99, 255], (y * w + x) * 4);
  rgba[(3 * w + 2) * 4 + 3] = 0;
  const src = { rgba, w, h };
  const pivot = { x: 2.5, y: 3.5 };
  const turned = {
    90: (x, y) => [h - 1 - y, x], 180: (x, y) => [w - 1 - x, h - 1 - y], 270: (x, y) => [y, w - 1 - x], [-90]: (x, y) => [y, w - 1 - x], 360: (x, y) => [x, y], 0: (x, y) => [x, y]
  };
  for (const [deg, map] of Object.entries(turned)) {
    const r = rotateSprite(rgba, w, h, +deg, pivot);
    let same = r.w === ((+deg / 90) % 2 ? h : w) && r.h === ((+deg / 90) % 2 ? w : h);
    for (let y = 0; y < h && same; y++) for (let x = 0; x < w; x++) {
      const [X, Y] = map(x, y);
      if (keyAt(r, X, Y) !== keyAt(src, x, y)) { same = false; break; }
    }
    // the pixel under the pivot lands under the target point
    const tl = placeSprite(r, { x: 10.5, y: 20.5 }), [px, py] = map(2, 3);
    check(same && tl.x + px === 10 && tl.y + py === 20, `转 ${deg}°：像素一个不差地搬过去，关节落在目标格子上`);
  }

  // 30°: only the original colours, about the same number of pixels
  const W = 14, H = 8;
  const pic = rect(W, H, [200, 60, 60], p => { for (let x = 0; x < W; x++) { p(x, 0, [40, 20, 20]); p(x, H - 1, [40, 20, 20]); } for (let y = 0; y < H; y++) { p(0, y, [40, 20, 20]); p(W - 1, y, [40, 20, 20]); } for (let x = 3; x < 6; x++) p(x, 3, [250, 240, 90]); });
  const before = { rgba: pic, w: W, h: H };
  for (const deg of [30, -17, 135]) {
    const r = rotateSprite(pic, W, H, deg, { x: 3.5, y: 4.5 });
    const cs = colours(r), orig = colours(before);
    const onlyOld = [...cs].every(c => orig.has(c));
    const ratio = opaque(r) / opaque(before);
    let soft = false;
    for (let i = 3; i < r.rgba.length; i += 4) if (r.rgba[i] !== 0 && r.rgba[i] !== 255) soft = true;
    check(onlyOld && !soft && ratio > 0.85 && ratio < 1.15 && cs.size === orig.size, `转 ${deg}°：只用原来的 ${orig.size} 种颜色、没有半透明，像素数 ${opaque(before)} → ${opaque(r)}`);
  }
  const a = rotateSprite(pic, W, H, 30, { x: 3.5, y: 4.5 }), b = rotateSprite(pic, W, H, 30, { x: 3.5, y: 4.5 });
  check(a === b, "同一部件同一角度只转一次（有缓存）");

  // drawing a weapon through weaponMatrix: a turn of 0 copies it exactly, the grip lands on the hand
  const sw = 6, shh = 6, sword = rect(sw, shh, [180, 180, 190], p => { for (let i = 0; i < 6; i++) p(i, 5 - i, [90, 60, 30]); });
  const dst = new Uint8ClampedArray(20 * 20 * 4);
  drawSprite(dst, 20, 20, sword, sw, shh, weaponMatrix({ x: 10, y: 10, angle: -45, flip: false }, { x: 1.5, y: 4.5 }, -45));
  let exact = true;
  for (let y = 0; y < shh; y++) for (let x = 0; x < sw; x++) if (keyAt({ rgba: dst, w: 20 }, 10 - 1 + x, 10 - 4 + y) !== keyAt({ rgba: sword, w: sw }, x, y)) exact = false;
  check(exact, "武器按 weaponMatrix 画：不转时原样贴上，握点落在手上");
  const dst2 = new Uint8ClampedArray(20 * 20 * 4);
  drawSprite(dst2, 20, 20, sword, sw, shh, weaponMatrix({ x: 10, y: 10, angle: 10, flip: false }, { x: 1.5, y: 4.5 }, -45));
  check([...colours({ rgba: dst2, w: 20, h: 20 })].every(c => colours({ rgba: sword, w: sw, h: shh }).has(c)), "武器斜着画也不出新颜色");
}

// ─── two layers ────────────────────────────────────────────────────────────────
{
  const rig = humanoid();
  const r = renderPose(rig, {});
  const back = colours(r.back), front = colours(r.front), all = colours(r.all);
  const hex = id => (C[id][0] << 16) | (C[id][1] << 8) | C[id][2];
  const behindIds = ["cape", "arm_back_upper", "arm_back_lower", "leg_back_upper", "leg_back_lower", "torso", "leg_front_upper", "leg_front_lower", "head"];
  const frontIds = ["arm_front_upper", "arm_front_lower"];
  // at rest the back limbs are hidden behind the front ones, so only check what shows
  check(back.has(hex("torso")) && back.has(hex("head")) && back.has(hex("cape")) && frontIds.every(id => !back.has(hex(id))), "身后层：z 小于 weaponZ 的部件，没有前手");
  check(frontIds.every(id => front.has(hex(id))) && behindIds.every(id => !front.has(hex(id))), "前手层：只有 z 大于 weaponZ 的部件（近侧胳膊）");
  check(r.back.w === r.front.w && r.back.h === r.all.h && r.back.ax === r.front.ax && r.all.by === r.front.by, `三张一样大、同一个锚点（${r.all.w}×${r.all.h}，ax ${r.all.ax}，by ${r.all.by}）`);
  // all = back with front on top
  let ok = true;
  for (let i = 0; i < r.all.rgba.length; i += 4) {
    const f = r.front.rgba[i + 3] >= 128 ? r.front.rgba : r.back.rgba;
    for (let k = 0; k < 4; k++) if (r.all.rgba[i + k] !== f[i + k]) ok = false;
  }
  check(ok, "all = 身后层上面盖前手层");
  // standing: the figure exactly as laid out (parts painted in z order at their own places)
  const rest = restInfo(rig);
  // world = the standing layout (the torso's `at` is its joint in the layout)
  const ox = rest.ax - r.all.ax, oy = rest.by - r.all.by;   // world pixel of the frame's top-left
  const want = new Uint8ClampedArray(r.all.rgba.length);
  for (const p of [...rig.parts].sort((u, v) => u.z - v.z)) for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
    const s = (y * p.w + x) * 4;
    if (p.rgba[s + 3] < 128) continue;
    const d = ((p.origin.y + y - oy) * r.all.w + (p.origin.x + x - ox)) * 4;
    want.set(p.rgba.subarray(s, s + 4), d);
  }
  check(want.every((v, i) => v === r.all.rgba[i]), "站立帧和照原样拼出来的一模一样");
  check(rest.ax === 11 && rest.by === 53 && rest.height === 48, `站立：锚点 = 躯干关节那一列（${rest.ax}），脚底行 ${rest.by}，高 ${rest.height}`);
  // without a root `at` the root is drawn at its own pixel coordinates: same frames, other world numbers
  const noAt = { ...rig, parts: rig.parts.map(p => (p.parent ? p : { ...p, at: undefined })) };
  const r0 = renderPose(noAt, {}), rest0 = restInfo(noAt);
  check(rest0.ax === 3 && rest0.by === 33 && r0.all.rgba.every((v, i) => v === r.all.rgba[i]), "根部件没写 at：世界坐标换了，烘出来的帧一样");
}

// ─── templates ─────────────────────────────────────────────────────────────────
{
  const rig = humanoid();
  const counts = { walk: 8, idle: 4, swing: 6, death: 6 };
  for (const [id, n] of Object.entries(counts)) {
    const a = ANIMATION_TEMPLATES[id](rig);
    check(a.id === id && a.frames.length === n && a.fps > 0 && typeof a.loop === "boolean", `${id}：${a.frames.length} 帧，${a.fps} 帧/秒，${a.loop ? "循环" : "不循环"}`);
  }
  const w = walk(rig), fkFoot = (pose, side) => {
    const fk = forwardKinematics(rig, pose);
    return partToWorld(rig, fk, `leg_${side}_lower`, 4, 8).x;   // bottom of the shin piece
  };
  const lead = w.frames.map(p => r2(fkFoot(p, "front") - fkFoot(p, "back")));
  check(lead[0] > 3 && lead[4] < -3, `走路：两只脚轮流在前（近侧脚领先：${lead.join(" ")}）`);
  const baked = bakeAnimation(rig, w);
  const lows = baked.frames.map(f => lowestRow(f.all)), tops = baked.frames.map(f => highestRow(f.all));
  check(lows.every(v => v === baked.canvas.by), `走路：每帧最低的像素都踩在脚底线上（${lows.join(" ")}）`);
  const bob = Math.max(...tops) - Math.min(...tops);
  check(bob >= 1 && bob <= 2, `走路：身体上下颠 ${bob} 像素（头顶行 ${tops.join(" ")}）`);
  const fa = w.frames.map(p => p.rot.arm_front_upper || 0);
  check(fa[0] > 0 && fa[4] < 0, `走路：近侧胳膊和近侧腿反着摆（胳膊 ${fa.map(r2).join(" ")}）`);
  const cape = w.frames.map(p => p.rot.cape || 0);
  check(cape.every(v => v > 0), `走路：披风往后飘（${cape.map(r2).join(" ")}）`);

  const id = bakeAnimation(rig, idle(rig));
  const itop = id.frames.map(f => highestRow(f.all)), ilow = id.frames.map(f => lowestRow(f.all));
  check(Math.max(...itop) - Math.min(...itop) === 1 && ilow.every(v => v === id.canvas.by), `待机：上身起伏 1 像素，脚不动（头顶行 ${itop.join(" ")}）`);

  const sw = bakeAnimation(rig, swing(rig));
  const h = sw.hands;
  check(h[1].dy < -0.75 * 48 && h[1].dx < -3, `挥砍：蓄力时手举到头的高度、在身后（${h[1].dx}, ${h[1].dy}；头顶在 −48）`);
  const turnSeq = [1, 2, 3, 4].map(i => h[i].angle), unwrapped = turnSeq.map((a, i) => (i && a < turnSeq[i - 1] ? a + 360 : a));
  check(unwrapped.every((a, i) => !i || a > unwrapped[i - 1]), `挥砍：武器从身后上方一路顺时针砍下来（${turnSeq.join("° → ")}°）`);
  check(h[3].dx > 6 && h[3].angle > 0 && h[3].angle < 90, `挥砍：砍中时手在前面、武器朝前下（${h[3].dx}, ${h[3].dy}, ${h[3].angle}°）`);
  check(sw.frames.every(f => lowestRow(f.all) === sw.canvas.by), "挥砍：脚一直踩在地上");

  const d = bakeAnimation(rig, death(rig));
  const last = d.frames[5].all;
  const lh = lowestRow(last) - highestRow(last) + 1;
  check(lowestRow(last) === d.canvas.by && lh <= 12, `倒地：最后一帧平躺在地上（高 ${lh} 像素）`);
  const lastPose = death(rig).frames[5];
  const fkL = forwardKinematics(rig, lastPose);
  check(Object.values(fkL).every(t => near(((t.angle % 360) + 360) % 360, 270)), "倒地：最后一帧每个部件都正好转 −90°（像素不糊）");

  // one canvas for the whole animation
  const same = d.frames.every(f => f.all.w === d.canvas.w && f.all.h === d.canvas.h && f.back.ax === d.canvas.ax && f.front.by === d.canvas.by);
  const strip = stripFromFrames(baked.frames.map(f => f.all), baked.canvas);
  check(same && strip.w === baked.canvas.w * 8 && strip.h === baked.canvas.h, `整段动画同一张画布，能直接拼成条（${strip.w}×${strip.h}）`);
  const hf = handToFrame(baked.hands[0], baked.canvas);
  check(hf.x > 0 && hf.x < baked.canvas.w && hf.y > 0 && hf.y < baked.canvas.h, `挂点能换成帧里的坐标（${hf.x}, ${hf.y}）`);
  const cv = canvasForAnimation(rig, w);
  check(cv.w === baked.canvas.w && cv.h === baked.canvas.h && cv.cx === cv.ax && cv.base === cv.by, "canvasForAnimation 和烘帧用的画布一样");

  // colours: nothing new anywhere
  const pal = new Set(Object.values(C).map(c => (c[0] << 16) | (c[1] << 8) | c[2]));
  const allFrames = [baked, sw, d, id].flatMap(b => b.frames.map(f => f.all));
  check(allFrames.every(f => [...colours(f)].every(c => pal.has(c))), `所有帧只用部件原有的颜色（共 ${allFrames.length} 帧）`);
}

// ─── the held weapon ───────────────────────────────────────────────────────────
{
  const rig = humanoid();
  // weapon under the whole body on chosen frames
  const nb = renderPose(rig, {}), wb = renderPose(rig, { weaponBehind: true });
  const empty = f => f.rgba.every((v, i) => i % 4 !== 3 || v === 0);
  check(empty(wb.back) && wb.front.rgba.every((v, i) => v === wb.all.rgba[i]) && wb.all.rgba.every((v, i) => v === nb.all.rgba[i]),
    "weaponBehind：身后层是空的，整个身体都在前手层（先画武器再画身体）");
  check(wb.hand.behind === true && nb.hand.behind === false, "weaponBehind：手的挂点 behind = true，平常是 false");

  // snapping the weapon (only the angle; the hand stays where the arm puts it)
  const p1 = { rot: { arm_front_upper: -7, weapon: -130 } };           // forearm points down (90) → weapon −40 − 7
  const raw = handFor(rig, p1), sn = handFor(rig, p1, { snap: 12, aim: -45 }), sn2 = handFor(rig, p1, { snap: true, aim: -45 });
  const far = handFor(rig, { rot: { weapon: -110 } }, { snap: 12, aim: -45 });   // −20: 25° from −45
  check(near(raw.angle, -47) && sn.angle === -45 && sn2.angle === -45 && sn.dx === raw.dx && sn.dy === raw.dy && near(far.angle, -20),
    `吸附：差 12° 以内吸到 45° 的倍数（${raw.angle} → ${sn.angle}；−20 不动：${far.angle}），手的位置不变`);
  const bk = bakeAnimation(rig, { frames: [p1] }, { snap: 12, aim: -45 });
  check(bk.hands[0].angle === -45, "bakeAnimation 也能吸附");

  // clean directions
  const cases = [[-60, -45, -45], [160, -45, 135], [180, -45, 180], [-45, 0, -45], [10, 0, 0], [100, 30, 120]];
  const got = cases.map(([d, a]) => cleanWeaponDir(d, a));
  check(got.every((v, i) => v === cases[i][2]), `cleanWeaponDir：优先转 90° 的倍数，否则 45°（${got.join(" ")}）`);

  // templates: the usual diagonal sword (aim −45) only turns by multiples of 90°; the wind-up has it behind
  const sw = bakeAnimation(rig, swing(rig));
  const turns = sw.hands.map(h => weaponTurn(h, -45));
  check(turns.every(t => t % 90 === 0), `挥砍：武器图每帧都转 90° 的倍数（${turns.join(" ")}）`);
  check(sw.hands[1].behind && sw.hands.filter(h => h.behind).length <= 2 && !sw.hands[0].behind && !sw.hands[3].behind,
    `挥砍：蓄力那帧武器在身后（behind：${sw.hands.map(h => (h.behind ? 1 : 0)).join("")}）`);
  const wk = bakeAnimation(rig, walk(rig)), il = bakeAnimation(rig, idle(rig));
  check([...wk.hands, ...il.hands].every(h => weaponTurn(h, -45) === 0), "走路 / 待机：武器图不转（向前上举着）");
  const flat = bakeAnimation(rig, swing(rig, { weapon: { aim: 0 } }));
  const ft = flat.hands.map(h => weaponTurn(h, 0));
  check(ft.every(t => t % 45 === 0), `横着画的武器（aim 0）：每帧转 45° 的倍数（${ft.join(" ")}）`);

  // never below the feet line: a real-size diagonal sword (32×32, grip at the hilt), drawn on every frame
  const S = 32, sword = new Uint8ClampedArray(S * S * 4);
  for (let i = 0; i < 29; i++) for (let k = 0; k < 2; k++) {
    const x = 2 + i, y = 29 - i - k;
    if (y >= 0) sword.set([200, 200, 210, 255], (y * S + x) * 4);
  }
  const weapon = { rgba: sword, w: S, h: S, grip: { x: 7.5, y: 23.5 } };
  for (const t of [swing, walk, idle]) {
    const b = bakeAnimation(rig, t(rig, { weapon }));
    const lows = b.hands.map(h => {
      const W = b.canvas.w + 80, H = b.canvas.h + 80, buf = new Uint8ClampedArray(W * H * 4);
      const hf = handToFrame(h, b.canvas);
      drawSprite(buf, W, H, sword, S, S, weaponMatrix({ ...hf, x: hf.x + 40, y: hf.y + 40 }, weapon.grip, -45));
      let low = -1;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (buf[(y * W + x) * 4 + 3]) low = y;
      return low - 40 - b.canvas.by;
    });
    check(lows.every(v => v <= 0), `${t.name}：剑最低的像素都不低于脚底线（${lows.join(" ")}）`);
  }
  // without a picture: the default length (0.6 × height) along the weapon direction stays above the line
  const reach = 0.6 * 54;
  const tips = sw.hands.map(h => r2(h.dy + Math.max(0, reach * Math.sin(h.angle * Math.PI / 180))));
  check(tips.every(v => v <= 0), `挥砍（没给武器图）：默认长度的剑尖不低于脚底线（${tips.join(" ")}）`);
}

// ─── missing parts ─────────────────────────────────────────────────────────────
{
  const cases = {
    "没有披风": ["cape"],
    "没有远侧胳膊和腿": ["arm_back_upper", "arm_back_lower", "leg_back_upper", "leg_back_lower"],
    "没有腿": ["leg_front_upper", "leg_front_lower", "leg_back_upper", "leg_back_lower"],
    "没有上臂（前臂挂不上）": ["arm_front_upper"],
    "只有躯干": Object.keys(C).filter(id => id !== "torso"),
    "没有躯干": ["torso"]
  };
  for (const [name, skip] of Object.entries(cases)) {
    let ok = true, msg = "";
    try {
      const rig = humanoid(skip);
      for (const t of Object.values(ANIMATION_TEMPLATES)) {
        const a = t(rig), b = bakeAnimation(rig, a);
        if (b.frames.length !== a.frames.length) ok = false;
      }
      if (skip.includes("arm_front_upper")) {
        const r = renderPose(rig, {});
        const hex = (C.arm_front_lower[0] << 16) | (C.arm_front_lower[1] << 8) | C.arm_front_lower[2];
        if (colours(r.all).has(hex) || r.hand !== null) { ok = false; msg = "（挂不上的前臂还画出来了）"; }
      }
    } catch (e) { ok = false; msg = `（${e.message}）`; }
    check(ok, `少部件不出错：${name}${msg}`);
  }
  let ok = true;
  try {
    const rig = humanoid();
    delete rig.grip;
    const b = bakeAnimation(rig, swing(rig));
    ok = b.hands.every(h => h === null);
    renderPose({ parts: [] }, {});
    bakeAnimation({ parts: [] }, walk({ parts: [] }));
    poseFromWorld({ parts: [] }, { world: { torso: 10 }, ground: true });
  } catch (e) { ok = false; }
  check(ok, "没有握点 → 手的挂点是 null；空的 rig 也不出错");
}

console.log(fails ? `${fails} 项没过` : "全部通过");
process.exit(fails ? 1 : 0);
