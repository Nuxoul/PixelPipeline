// node pixel/test/fx.test.mjs — effects on keyframes: the lists, the times, the places, the drawing (shared/fx.js). No server.
import * as F from "../shared/fx.js";
import * as R from "../shared/rig.js";
import { kindOf, KINDS } from "../shared/bodies.js";
import { mirrorFrame } from "../shared/character.js";
import { side } from "./slice-figures.mjs";
import { rigFromLabels, guessJoints, ready } from "../shared/slice.js";
import { castFigure } from "./cast-figures.mjs";

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "OK  " : "FAIL"} ${msg}`); if (!ok) fails++; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ─── made-up clips: every pixel another colour, so nothing can be in the wrong place unseen ───
function clipOf({ w, h, count = 4, fps = 24, loop = false, hitFrame = -1, mark, travel = null }) {
  const rgba = new Uint8ClampedArray(w * count * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w * count; x++) rgba.set([x % w * 3 + 10, y * 3 + 10, Math.floor(x / w) * 10 + 5, (x + y * 3) % 5 ? 255 : 0], (y * w * count + x) * 4);
  const m = mark || { x: w >> 1, y: h >> 1 };
  return { strip: rgba, v: "v1", name: "假的", fps, count, loop, w, h, hitFrame, travel, marks: { body: m, ground: m, hand: m, part: m } };
}
const W = 121, H = 120, CV = { cx: 60, base: 70 };
const draw = (clip, cell, cv = CV) => { const o = new Uint8ClampedArray(W * H * 4); F.drawFx(o, W, H, clip.strip, clip, cell, cv); return o; };
const eq = (a, b) => a.every((v, i) => v === b[i]);

{
  // the mark's pixel lands on the point's pixel; mirrored = the exact mirror image; for even and odd sizes, every size and angle
  let off = 0, mirror = 0, colours = 0, matrix = 0, box = 0, tried = 0;
  for (const [w, h] of [[8, 8], [9, 9], [8, 9], [13, 6]]) for (const mark of [null, { x: 0, y: h - 1 }, { x: -3, y: 2 }]) for (const scale of [1, 2, 3, 0.25, 0.4, 0.5, 0.85, 1.5, 2.35]) for (const angle of [0, 90, 180, -90, 30, -45, 77]) {
    const clip = clipOf({ w, h, mark }), e = { mark: "body", scale, points: [{ dx: 7, dy: -20.5, angle, flip: false }], start: 0, follow: false }, A = { fps: 10, count: 5, loop: false };
    const [cell] = F.fxCells(e, clip, 0.05, A), [left] = F.fxCells(F.mirrorFx({ ...e }), clip, 0.05, A), a = draw(clip, cell), b = draw(clip, left, { ...CV, cx: W - 1 - CV.cx });
    tried++;
    if (cell.i !== 1 || left.i !== 1) off++;
    const m = clip.marks.body;
    if (m.x >= 0) { const s = (m.y * w * 4 + w + m.x) * 4, d = ((CV.base - 20) * W + CV.cx + 7) * 4; if ([0, 1, 2, 3].some(k => a[d + k] !== (clip.strip[s + 3] ? clip.strip[s + k] : 0))) off++; }
    if (!eq(mirrorFrame({ rgba: a, w: W, h: H, ax: 0, by: 0 }).rgba, b)) mirror++;
    const known = new Set(); for (let p = 0; p < clip.strip.length; p += 4) known.add(clip.strip.subarray(p, p + 4).join());
    const bx = F.fxBox(cell, clip);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const p = (y * W + x) * 4; if (a[p + 3]) { if (!known.has(a.subarray(p, p + 4).join())) colours++; if (x - CV.cx < bx.x0 || x - CV.cx >= bx.x1 || y - CV.base < bx.y0 || y - CV.base >= bx.y1) box++; } }
    // what an engine does with the matrix (nearest pixel, seen from the middle of every screen pixel) is the same picture, mirrored too
    for (const [c, pic, cv] of [[cell, a, CV], [left, b, { ...CV, cx: W - 1 - CV.cx }]]) {
      const [ma, mb, mc, md, me, mf] = F.fxMatrix(c, clip, cv), det = ma * md - mb * mc;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const X = x + 0.5 - me, Y = y + 0.5 - mf, sx = (md * X - mc * Y) / det, sy = (ma * Y - mb * X) / det, near = v => Math.abs(v - Math.round(v)) < 1e-4;
        if (near(sx) || near(sy)) continue;   // (exactly between two pixels: either is right)
        const inside = sx > 0 && sy > 0 && sx < w && sy < h, s = (Math.floor(sy) * w * 4 + w * c.i + Math.floor(sx)) * 4, p = (y * W + x) * 4, has = inside && clip.strip[s + 3];
        if (has ? pic[p] !== clip.strip[s] || pic[p + 1] !== clip.strip[s + 1] : pic[p + 3]) matrix++;
      }
    }
  }
  check(!off, `对准的像素正好盖在那个像素上（${tried} 种大小、角度、倍数）`);
  check(!mirror, "朝左正好是朝右的镜像，宽高是单数双数都一样");
  check(!colours && !box, "没有新颜色，也不超出 fxBox 说的范围");
  check(!matrix, "引擎按 fxMatrix 画出来的和 drawFx 一个像素不差");
}

{
  // time, not frame numbers
  const A = { fps: 10, count: 8, loop: false }, e = { id: "a", effect: "tpl:x", frame: 4, align: "start", mark: "body", scale: 1, follow: false, points: [{ dx: 0, dy: -0.5, angle: 0, flip: false }] };
  const clip = clipOf({ w: 8, h: 8, count: 12, fps: 24, hitFrame: 6 });
  const s = F.timeFx(e, clip, A), h = F.timeFx({ ...e, align: "hit" }, clip, A), early = F.timeFx({ ...e, frame: 1, align: "hit" }, clip, A);
  check(s.start === 4 && s.hit === 6.5 && s.late === 0, `这一帧开始放（第 ${s.start} 帧开始，第 ${s.hit} 帧打中）`);
  check(h.start === 1.5 && h.hit === 4, `这一帧打中：提前开始（${h.start}）`);
  check(early.start === 0 && early.late === 1 && early.hit === 2.5, `提前不了：从头放，说晚几帧（晚 ${early.late}）`);
  check(F.fxCells(h, clip, 0.4, A)[0].i === 6 && !F.fxCells(h, clip, 0.149, A).length && F.fxCells(h, clip, 0.15, A)[0].i === 0, "打中的那一格正好落在那一帧");
  check(F.fxCells(s, clip, 0.85, A)[0].i === 10 && !F.fxCells(s, clip, 0.9001, A).length && Math.abs(F.fxLength([s], () => clip, A) - 0.9) < 1e-9, "动作完了，特效放到自己结束");
  const L = { ...A, loop: true }, tail = F.fxCells({ ...s, start: 7 }, clip, 0.85, L), next = F.fxCells({ ...s, start: 7 }, clip, 1.55, L);
  check(tail.length === 1 && tail[0].i === 3 && next.length === 1 && next[0].i === 1, "动作循环：每一轮发一次，尾巴接到下一轮");
  const long = clipOf({ w: 8, h: 8, count: 48, fps: 24 });
  check(same(F.fxCells({ ...s, start: 0 }, long, 1.7, L).map(c => c.i), [40, 21, 2]) && F.fxCells({ ...s, start: 0 }, long, 0.1, L).length === 1, "比一轮还长的：几个叠着，第一轮没有尾巴");
  const loop = clipOf({ w: 8, h: 8, count: 10, fps: 24, loop: true });
  check(F.fxCells(s, loop, 0.79, A).length === 1 && !F.fxCells(s, loop, 0.8, A).length, "循环的特效：动作结束就停");
  check(F.fxCells(s, loop, 0.5, L)[0].i === 2 && F.fxCells(s, loop, 8.5, L).length === 1 && !F.fxCells(s, loop, 0.3, L).length, "循环的特效配循环的动作：一直只有一个");
  // every frame rate against every other one: at the keyframe the hit cell is there
  let bad = 0;
  for (const f1 of [5, 7, 8, 10, 12, 14, 15, 24, 30, 60]) for (const f2 of [6, 8, 12, 15, 24, 25, 30, 60]) for (let k = 0; k < 20; k++) {
    const c = clipOf({ w: 2, h: 2, count: 12, fps: f2, hitFrame: 5 }), q = F.timeFx({ ...e, frame: k, align: "hit" }, c, { fps: f1 }), at = F.fxCells(q, c, k / f1, { fps: f1, count: 20, loop: false });
    if (q.start > 0 && at[0]?.i !== 5) bad++;
    const b = F.timeFx({ ...e, frame: k }, c, { fps: f1 });
    if (F.fxCells(b, c, k / f1, { fps: f1, count: 20, loop: false })[0]?.i !== 0) bad++;
  }
  check(!bad, "80 种帧率配在一起，都对得上");
}

{
  // flying: the head goes along the path, turned, mirrored and enlarged with the picture
  const clip = clipOf({ w: 9, h: 9, count: 3, travel: { path: [[0, 0], [10, -2], [20, -3]] } }), A = { fps: 24, count: 3, loop: false };
  const e = (angle, scale = 1) => ({ start: 0, mark: "hand", scale, points: [{ dx: 5, dy: -10.5, angle, flip: false }] }), at = (x, i) => { const c = F.fxCells(x, clip, i / 24, A)[0]; return [c.dx, c.dy]; };
  check(same(at(e(0), 2), [25, -13.5]) && same(at(e(90), 1), [7, -0.5]) && same(at(e(0, 2), 1), [25, -14.5]), "飞行：跟着角度和倍数飞");
  check(same(at(F.mirrorFx(e(0)), 2), [-25, -13.5]) && same(at(F.mirrorFx(e(90)), 1), [-7, -0.5]), "朝左：往左飞");
}

{
  // sizes that are no whole numbers: halves of a flight are the mirror image on the other side; mirrored by him
  await ready();
  const path = [[0, 0], [5, -3], [11, -7]], clip = clipOf({ w: 9, h: 7, count: 3, mark: { x: 2, y: 3 }, travel: { path } }), A = { fps: 24, count: 3, loop: false }, rig = rigFromLabels(side.f, side.truth, guessJoints(side.f)).rig, frames = [{}, {}, {}];
  const bake = o => F.bakeFx(rig, { fps: 24, loop: false, frames }, [{ effect: "tpl:a", frame: 0, at: "body", ...o }], () => clip)[0], cells = e => [0, 1, 2].map(i => F.fxCells(e, clip, i / 24 + 1e-4, A)[0]);
  let mirror = 0, sideways = 0, upside = 0, both = 0, box = 0;
  for (const scale of [0.5, 1, 1.5, 2, 0.35]) for (const angle of [0, 90, -35]) {
    const o = { scale, angle }, e = bake(o), at = { x: 60 + e.points[0].dx, y: 70 + e.points[0].dy + 0.5 }, pic = q => cells(q).map(c => draw(clip, c));
    for (const f of [{}, { flipX: true }, { flipY: true }, { flipX: true, flipY: true }]) { const q = bake({ ...o, ...f }), L = cells(F.mirrorFx(q)); pic(q).forEach((p, i) => { if (!eq(mirrorFrame({ rgba: p, w: W, h: H, ax: 0, by: 0 }).rgba, draw(clip, L[i], { ...CV, cx: W - 1 - CV.cx }))) mirror++; }); const fr = F.fxFrame(L[1], clip), b = F.fxBox(L[1], clip); if (fr.some(([x, y]) => x < b.x0 - 1e-4 || x > b.x1 + 1e-4 || y < b.y0 - 1e-4 || y > b.y1 + 1e-4)) box++; }
    // seen from the point: his mirroring is done before turning, so without turning it is the mirror image on the screen
    if (angle) continue;
    const want = (p, sx, sy) => { const r = new Uint8ClampedArray(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const X = sx * (x - at.x) + at.x, Y = sy * (y - at.y) + at.y; if (X >= 0 && Y >= 0 && X < W && Y < H) for (let k = 0; k < 4; k++) r[(y * W + x) * 4 + k] = p[(Y * W + X) * 4 + k]; } return r; }, p0 = pic(e);
    pic(bake({ ...o, flipX: true })).forEach((p, i) => { if (!eq(p, want(p0[i], -1, 1))) sideways++; }); pic(bake({ ...o, flipY: true })).forEach((p, i) => { if (!eq(p, want(p0[i], 1, -1))) upside++; }); pic(bake({ ...o, flipX: true, flipY: true })).forEach((p, i) => { if (!eq(p, want(p0[i], -1, -1))) both++; });
  }
  check(!mirror && !box, "小数倍、翻转、会飞的：朝左还是正好的镜像");
  check(!sideways && !upside && !both, `左右翻转、上下翻转、两个一起：画面和飞的方向正好反过来（${sideways} ${upside} ${both}）`);
  const c = F.cleanFx([{ effect: "tpl:a", scale: 0.1 + 0.2, flipX: true, flipY: 1 }, { effect: "tpl:a", scale: 0.01 }, { effect: "tpl:a", scale: "x", flipX: false }]).list;
  check(c[0].scale === 0.3 && c[0].flipX === true && !("flipY" in c[0]) && c[1].scale === 0.25 && c[2].scale === 1 && !("flipX" in c[2]), "倍数 0.25 到 8，两位小数；没翻转就没有那个字段");
}

{
  // faster, slower, cut, several times (fx-play.js)
  const A = { fps: 12, count: 10, loop: false }, clip = clipOf({ w: 4, h: 4, count: 12, fps: 24, hitFrame: 6 }), turn = clipOf({ w: 4, h: 4, count: 5, fps: 24, loop: true }), key = o => F.cleanFx([{ effect: "tpl:a", frame: 6, at: "body", ...o }], { count: 10 }).list[0];
  const entry = (o, c = clip, a = A) => F.timeFx({ ...key(o), mark: "body", points: [{ dx: 0, dy: -0.5, angle: 0, flip: false }] }, c, a), seen = (e, c = clip, a = A, until = 3) => { const l = []; for (let t = 0.0005; t < until; t += 1 / 240) { const x = F.fxCells(e, c, t, a); l.push(x.length ? x.at(-1).i : null); } return l; }, pics = l => l.filter((v, i) => v !== null && v !== l[i - 1]), long = l => l.filter(v => v !== null).length / 240;
  check(F.fxPlay(clip, key({}), A) === clip && F.fxPlay(clip, key({ speed: 1, first: 0, last: 11, times: 1, lasts: 5 }), A) === clip && !["speed", "first", "times", "lasts"].some(k => k in key({ speed: 1, first: 0, times: 1, lasts: 0 })), "什么都没设：就是原来那个特效");
  let off = 0, count = 0;
  for (const speed of [0.1, 0.33, 0.5, 1, 1.7, 2, 5]) for (const align of ["hit", "start"]) { const e = entry({ speed, align }), l = seen(e, clip, A, 8), hitAt = l.indexOf(6) / 240; if (align === "hit" && e.start > 0 && Math.abs(hitAt - 0.5) > 0.006) off++; if (align === "hit" && e.start > 0 && e.hit !== 6) off++; if (align === "start" && e.start !== 6) off++; if (!same(pics(l), [...Array(12).keys()]) || Math.abs(long(l) - 0.5 / speed) > 0.02) count++; }
  check(!off, "「打中」不管快慢都落在那一帧"); check(!count, "变快变慢：一张都不少，时间按倍数变");
  const cut = entry({ first: 2, last: 7, times: 3, align: "hit" }), l = seen(cut); check(same(pics(l), [2, 3, 4, 5, 6, 7, 2, 3, 4, 5, 6, 7, 2, 3, 4, 5, 6, 7]) && cut.hit === 6 && cut.start === 4 && same([cut.first, cut.last, cut.times], [2, 7, 3]), "只放几张、放三遍：第一遍打中在那一帧");
  const gone = entry({ last: 4, align: "hit" }); check(gone.hit === null && gone.start === 6 && gone.late === 0, "打中的那一张截掉了：从那一帧开始放");
  check(same(pics(seen(entry({ first: 99, last: 3 }))), [11]) && same(pics(seen(entry({ last: 500 }))), [...Array(12).keys()]), "特效改短了，截的位置超出去：至少还有一张，不出错");
  const back = F.timeFx(cut, clip, A), other = F.timeFx({ ...cut }, { played: true, v: "v", name: "x", loop: false, fps: 1, hitFrame: (cut.hit - cut.start) / 12 }, { fps: 24 }); check(same(back, cut) && other.hit === 6 && Math.abs(other.start - 2) < 1e-4, "烘好的再算一遍还是一样；动作换了速度也对");
  // one that goes round
  const ring = entry({ frame: 2, lasts: 4 }, turn), rl = seen(ring, turn); check(!ring.loop && Math.abs(long(rl) - 4 / 12) < 0.01 && pics(rl).length === 8 && same(pics(rl), [0, 1, 2, 3, 4, 0, 1, 2]) && entry({ frame: 2 }, turn).loop && entry({ frame: 2, speed: 2, times: 5 }, turn).loop, "一直转的：放几帧就停；没说就到动作结束");
  const L = { ...A, loop: true }, rr = seen(entry({ frame: 2, lasts: 4 }, turn, L), turn, L, 2.4), on = t => rr[Math.round(t * 240)] !== null; check(!on(0.1) && on(0.3) && !on(0.6) && on(10 / 12 + 0.3) && !on(10 / 12 + 0.6), "动作循环：每一轮放那么久");
  // flying: as far, only faster; skipped at the start: still from the hand
  const path = Array.from({ length: 12 }, (_, i) => [i * 5, -i]), shot = clipOf({ w: 4, h: 4, count: 12, fps: 24, travel: { path, frames: 10, sec: 0.4167, dist: 45.9, speed: 110, angle: -11 } }), fast = F.fxPlay(shot, key({ speed: 2 }), A), late = F.fxPlay(shot, key({ first: 4 }), A);
  check(same(fast.travel.path, path) && fast.travel.speed === 220 && fast.travel.dist === 45.9 && Math.abs(fast.travel.sec - 0.2084) < 1e-3 && same(late.travel.path[0], [0, 0]) && same(late.travel.path.at(-1), [35, -7]), "会飞的：飞得一样远，只是快了；前面截掉也从手里飞出去");
  const at = (e, t) => { const c = F.fxCells(e, shot, t, A)[0]; return c && c.dx; }; check(at(entry({ speed: 2, frame: 0 }, shot), 0.1) === 4 * 5 && at(entry({ frame: 0 }, shot), 0.1) === 2 * 5, "两倍速，同样的时间飞了两倍远");
  // the ends of a bar
  const span = (f, c = clip, a = A) => F.fxSpan(f, c, a), drag = (f, o, c = clip, a = A) => { const n = { ...f, ...F.pullFx(f, c, a, o) }; for (const k of Object.keys(n)) if (n[k] === undefined) delete n[k]; return n; }; let wrong = [];
  for (const f of [key({ frame: 2 }), key({ frame: 2, times: 3 }), key({ frame: 2, first: 2, last: 9 }), key({ align: "hit" }), key({ align: "hit", times: 2 })]) for (const x of [5.5, 7, 9, 12, 20]) { const was = span(f), n = drag(f, { side: "end", x }), s = span(n); if (n.frame !== f.frame || n.first !== f.first || n.last !== f.last) wrong.push("fields"); if (f.align === "hit" && x <= 6.5) continue; if (Math.abs(s.end - x) > 0.04 && n.speed > 0.1 && n.speed < 8) wrong.push(`end ${x} ${s.end}`); if (f.align === "start" && s.start !== was.start) wrong.push("start"); }
  check(!wrong.length, `拖右边：结束的地方就在鼠标那里，开始（或者打中）不动（${wrong.slice(0, 3)}）`); wrong = [];
  for (const f of [key({ frame: 4 }), key({ frame: 4, times: 2 }), key({ frame: 4, speed: 0.5 })]) for (const x of [0, 2, 3, 5, 6]) { const was = span(f), n = drag(f, { side: "start", x }), s = span(n); if (n.frame !== x || Math.abs(s.end - was.end) > 0.05) wrong.push(`${x}: ${n.frame} ${s.end} ${was.end}`); }
  for (const x of [0.5, 2, 4, 5]) { const f = key({ align: "hit" }), n = drag(f, { side: "start", x }), s = span(n); if (n.frame !== 6 || Math.abs(s.start - x) > 0.03) wrong.push(`hit ${x}: ${s.start}`); }
  check(!wrong.length, `拖左边：结束不动；「打中」的是打中那一帧不动（${wrong.slice(0, 3)}）`); wrong = [];
  for (const f of [key({ frame: 2 }), key({ frame: 2, speed: 2 })]) { const was = span(f), n = drag(f, { side: "end", x: was.start + 3, cut: true }), m = drag(n, { side: "end", x: 30, cut: true }); if (n.speed !== f.speed || Math.abs(span(n).end - was.start - 3) > 0.3 || !same(m, f)) wrong.push("cut end"); for (const d of [1, 2]) { const p = drag(f, { side: "start", x: 2 + d, cut: true }), q = drag(p, { side: "start", x: 0, cut: true }); if (p.frame !== 2 + d || p.speed !== f.speed || Math.abs(span(p).end - was.end) > 0.3 || !same(q, f)) wrong.push(`cut start ${d} ${JSON.stringify(q)}`); } }
  { const f = key({ align: "hit" }), a = drag(f, { side: "end", x: 0, cut: true }), b = drag(f, { side: "start", x: 9, cut: true }); if (a.last !== 6 || b.first !== 6 || span(a).start !== 3 || span(b).start !== 6) wrong.push("hit cut"); }
  check(!wrong.length, `截掉：速度不变，往回拖又都回来；手拖截不掉打中的那一张（${wrong.slice(0, 3)}）`);
  const r0 = key({ frame: 2 }), r1 = drag(r0, { side: "end", x: 7 }, turn), r2 = drag(r1, { side: "start", x: 4 }, turn); check(r1.lasts === 5 && r2.frame === 4 && r2.lasts === 3 && same(drag(r1, { side: "end", x: 10 }, turn), r0) && drag(r0, { side: "end", x: 13 }, turn).lasts === 11 && !("lasts" in drag(r0, { side: "end", x: 13 }, turn, L)), "一直转的：右边是放多久，左边是什么时候开始");
  const m = (ch, f = r1) => { const q = F.moveFx([f], ch, 10)[0]; return [q.frame, q.lasts]; }; check(same(m({ insert: 4 }), [2, 6]) && same(m({ insert: 0 }), [3, 5]) && same(m({ insert: 9 }), [2, 5]) && same(m({ remove: 3 }), [2, 4]) && same(m({ count: 20 }), [4, 10]) && !("lasts" in F.moveFx([r0], { insert: 1 }, 10)[0]), "加帧、删帧：放多久也跟着变");
  // the sound: as long as what is seen, and the beats in step with the pictures
  const rate = 24000, beat = new Float32Array(rate); for (let i = 0; i < 12; i++) beat[i * 1000 + 500] = 1;   // one click in the middle of every picture, and silence after it
  const clicks = o => { const [c] = F.fxSound([beat], rate, clip, key(o), A), r = []; for (let i = 0; i < c.length; i++) if (c[i] > 0.05 && (!r.length || i - r.at(-1) > 100)) r.push(i); return { r: r.map(i => i / rate), sec: c.length / rate }; }, close = (a, b) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < 2e-3);
  check(F.fxSound([beat], rate, clip, key({}), A)[0] === beat && close(clicks({ speed: 2 }).r, Array.from({ length: 12 }, (_, i) => (i + 0.5) / 48)) && Math.abs(clicks({ speed: 2 }).sec - 0.5) < 1e-3 && close(clicks({ speed: 0.5 }).r, Array.from({ length: 12 }, (_, i) => (i + 0.5) / 12)), "声音：两倍速、半速，都和画面对得上");
  const c3 = clicks({ first: 2, last: 4, times: 3, speed: 1.5 }); check(close(c3.r, Array.from({ length: 9 }, (_, i) => (i + 0.5) / 36)) && Math.abs(c3.sec - 9 / 36) < 1e-3, "声音：截过、放几遍，也对得上");
  const wav = (() => { const b = new Uint8Array(44 + beat.length * 4), v = new DataView(b.buffer); [..."RIFF"].forEach((x, i) => { b[i] = x.charCodeAt(0); }); [..."WAVEfmt "].forEach((x, i) => { b[8 + i] = x.charCodeAt(0); }); [..."data"].forEach((x, i) => { b[36 + i] = x.charCodeAt(0); }); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true); v.setUint32(24, rate, true); v.setUint16(34, 16, true); v.setUint32(40, beat.length * 4, true); for (let i = 0; i < beat.length; i++) v.setInt16(44 + i * 4, beat[i] * 32767, true); return b; })(), w2 = F.fxWav(wav, clip, key({ speed: 2 }), A), v2 = new DataView(w2.buffer);
  check(F.fxWav(wav, clip, key({}), A) === wav && v2.getUint32(40, true) === rate / 2 * 4 && w2.length === 44 + rate / 2 * 4 && v2.getUint32(24, true) === rate && v2.getInt16(44 + 250 * 4, true) > 8000 && v2.getInt16(44 + 250 * 4 + 2, true) === 0, "声音文件：短一半，左右声道没混");
  const c = F.cleanFx([{ effect: "tpl:a", speed: 99, first: 7, last: 3, times: 99, lasts: -1 }, { effect: "tpl:a", speed: "x", first: -2, last: "", times: 0.2, lasts: null }, { effect: "tpl:a", speed: 0.00001, first: 1.6, last: 0 }]).list; check(same([c[0].speed, c[0].first, c[0].last, c[0].times, c[0].lasts], [8, 7, 7, 10, undefined]) && !["speed", "first", "last", "times", "lasts"].some(k => k in c[1]) && c[2].speed === 0.1 && c[2].first === 2 && c[2].last === 2, "收拾数据：数字收进范围，没用的去掉");
}

{
  const c = F.cleanFx([{ effect: "tpl:a", frame: 99, at: "part:wing", dx: 1.6, scale: 99, id: "x" }, { effect: "file:../../x.vfx.json" }, { effect: "file:技能/火球.vfx.json", id: "x", at: "hand", sound: false, turn: 1, name: "火球" }, null, 5], { count: 8, parts: ["head", "body"], hands: false });
  check(c.list.length === 2 && c.list[0].frame === 7 && c.list[0].at === "body" && c.list[0].dx === 2 && c.list[0].scale === 8 && c.list[1].id === "fx1" && c.list[1].at === "part:head" && c.list[1].sound === false && c.list[1].turn === false && c.list[1].name === "火球", "收拾数据：坏的去掉，数字收进范围，编号不重复");
  check(same(c.lost, [{ id: "x", part: "wing" }, { id: "fx1", part: "hand" }]), "挂的部件没有了：改挂，并且说出来");
  check(same(F.cleanFx(c.list, { count: 8, parts: ["head", "body"], hands: false }).list, c.list) && !F.cleanFx(undefined).list.length, "再收拾一遍还是一样");
  check(["file:/etc/a.vfx.json", "file:a/../b.vfx.json", "file:.generated/a.vfx.json", "file:C:/a.vfx.json", "file:a\\b.vfx.json", "tpl:../a", "tpl:", "file:a.json", "x", null].every(k => !F.isEffectKey(k)) && F.isEffectKey("file:技能/火球 2.vfx.json"), "特效的名字：出不了文件夹");
  const l = [0, 3, 5, 7].map(frame => ({ frame })), m = (ch, n = 8) => F.moveFx(l, ch, n).map(x => x.frame);
  check(same(m({ insert: 3 }), [0, 4, 6, 8]) && same(m({ remove: 3 }), [0, 3, 4, 6]) && same(m({ remove: 7 }), [0, 3, 5, 6]) && same(m({ move: [3, 6] }), [0, 6, 4, 7]) && same(m({ move: [7, 0] }), [1, 4, 6, 0]), "加帧、删帧、换顺序：关键帧跟着那一帧走");
  check(same(m({ count: 8 }), [0, 3, 5, 7]) && same(m({ count: 15 }), [0, 6, 10, 14]) && same(m({ count: 1 }), [0, 0, 0, 0]), "换成别的帧数：还在动作的同一个时候");
}

{
  // on a real skeleton
  await ready();
  const f = side.f, rig = rigFromLabels(f, side.truth, guessJoints(f)).rig, rest = R.restInfo(rig), anim = R.animationFor(rig, "swing"), clip = clipOf({ w: 9, h: 9 });
  const fx = (o, opts) => F.bakeFx(rig, anim, [{ effect: "tpl:a", frame: 6, ...o }], () => clip, opts)[0], whole = e => e.points.every(p => Number.isInteger(p.dx) && Number.isInteger(p.dy + 0.5));
  const hand = fx({ at: "hand", follow: true, turn: true }), H0 = anim.frames.map(p => R.handFor(rig, p));
  check(hand.points.length === anim.frames.length && whole(hand) && hand.points.every((p, i) => Math.abs(p.dx - H0[i].dx) <= 0.5 && Math.abs(p.dy - H0[i].dy) <= 0.5 && p.angle === H0[i].angle), "手上、跟随、跟着转：每一帧都在手的那个像素上");
  check(fx({ at: "hand" }).points.length === 1 && same(fx({ at: "hand" }).points[0], { ...hand.points[6], angle: 0 }), "不跟随：只有关键帧那一帧的位置");
  const body = F.bakeFx(rig, { ...anim, frames: [{}] }, [{ effect: "tpl:a", at: "body" }, { effect: "tpl:a", at: "ground" }], () => clip), still = R.renderPose(rig, {}, { margin: 0 }).all;
  check(body[0].points[0].dy === -(rest.height >> 1) - 0.5 && body[1].points[0].dy === -0.5 && body[0].points[0].dx === body[1].points[0].dx && Math.abs(rest.ax + body[0].points[0].dx - rest.box.x0 - still.w / 2) < still.w / 2, "身上 = 站着时的正中间，地上 = 脚底那一行");
  check(fx({ at: "ground", follow: true }).points.every(p => p.dy === -0.5), "地上的不会离开地面");
  const a = fx({ at: "hand", follow: true, turn: true, dx: 12 }), b = fx({ at: "hand", follow: true, dx: 12 });
  check(a.points[6].dx === b.points[6].dx && a.points[6].dx === hand.points[6].dx + 12 && a.points.some((p, i) => p.dx !== b.points[i].dx), "挪几像素：关键帧上就是屏幕的像素，勾了跟着转，别的帧绕着手转");
  const near = (i, dx, dy) => { const d = F.fxDrag(a, i, dx, dy), n = fx({ at: "hand", follow: true, turn: true, dx: 12 + d.dx, dy: d.dy }).points[i]; return Math.abs(n.dx - a.points[i].dx - dx) <= 1 && Math.abs(n.dy - a.points[i].dy - dy) <= 1; };
  check(anim.frames.every((_, i) => near(i, 6, -3)), "在哪一帧拖，那一帧就挪那么多");
  check(fx({ at: "body" }, { shift: 3 }).points[0].dx === fx({ at: "body" }).points[0].dx - 3, "烘帧换了锚点那一列，位置跟着换");
  check(fx({ at: "part:head" }).mark === "part" && fx({ at: "part:nothing" }).at === "body" && F.bakeFx(rig, anim, [{ effect: "tpl:a", frame: 2 }], new Map())[0].start === 2, "部件没有了挂身上；特效拿不到，位置和时间还在");
  const places = F.fxPlaces(rig);
  check(places[0].at === "hand" && places.some(p => p.at === "part:head" && p.name === "头") && KINDS.filter(k => !k.hands).every(k => F.mouthOf({ body: k.id, parts: k.parts }).startsWith("part:")), "能选的地方；没有手的体型从嘴或者头发出");
  check(kindOf(rig).id === "human", "（用的是人的骨骼）");
  // two things drawn in his hands: the tip is the near one's, the far one is still a part
  { const two = castFigure(13, { holds: "staff" }), r0 = rigFromLabels(two.f, two.main, two.J).rig, far = r0.parts.find(p => p.id === "held"), one = { ...r0, parts: r0.parts.map(p => (p === far ? { ...p, id: "held_front" } : p)) }, both = { ...r0, parts: [...r0.parts, { ...far, id: "held_front", at: far.at && { x: far.at.x + 9, y: far.at.y }, pivot: far.pivot }] }, tipAt = (rig, at) => F.bakeFx(rig, { fps: 10, frames: [{}] }, [{ effect: "tpl:a", at }], () => clip)[0];
    const place = tipAt(r0, "tip").points[0], pl = R.posePlacements(both, {}).map, d = pl.get("held_front").P.x - pl.get("held").P.x;
    check(F.tipOf(r0).part === "held" && F.tipOf(one).part === "held_front" && F.handPlace(one) === "tip" && same(tipAt(one, "tip").points[0], place) && tipAt(one, "tip").at === "tip", "手里的东西在近的那只手：顶端就是它的");
    check(F.tipOf(both).part === "held_front" && tipAt(both, "tip").points[0].dx === place.dx + Math.round(d) && tipAt(both, "part:held").at === "part:held" && same(tipAt(both, "part:held").points, tipAt(r0, "part:held").points) && F.fxPlaces(both).filter(p => p.at === "tip").length === 1, "两只手都有：顶端是近的那个，远的还能单独选");
    check(F.cleanFx([{ effect: "tpl:a", at: "tip" }], { parts: ["torso"] }).list[0].at === "hand" && F.cleanFx([{ effect: "tpl:a", at: "tip" }], { parts: ["held_front"] }).list[0].at === "tip", "东西没有了：换到手上"); }
  // something long drawn in the hand: magic comes out of the top of a staff, a shot from the hand at the bow, a shield is nothing to shoot with
  const cut = want => { const g = castFigure(13, want); return rigFromLabels(g.f, g.main, g.J).rig; }, staff = cut({ holds: "staff" }), bow = cut({ holds: "bow" }), shield = cut({ shield: true }), T = F.tipOf(staff), P = staff.parts.find(p => p.id === "held");
  check(F.handPlace(staff) === "tip" && T.y < 0.2 * P.h && F.fxPlaces(staff)[0].at === "tip" && F.handPlace(staff, { armed: true }) === "hand", "法杖：默认从顶端发出；另外拿了武器就从拿武器的手");
  check(F.handPlace(bow) === "part:held" && shield.parts.some(p => p.id === "held") && F.handPlace(shield) === "hand" && !F.fxPlaces(shield).some(p => p.at === "tip") && F.handPlace(rig) === "hand", "弓：从握弓的地方；盾牌、空手：从近侧的手");
  const tipFx = F.bakeFx(staff, R.animationFor(staff, "swing"), [{ effect: "tpl:a", at: "tip", follow: true }], () => clip)[0];
  check(tipFx.points.length > 4 && tipFx.points[0].dy < -0.5 * R.restInfo(staff).height && tipFx.mark === "hand" && same(F.cleanFx([{ effect: "tpl:a", at: "tip" }], { parts: ["torso"] }).list[0].at, "hand"), "顶端跟着法杖动；法杖没有了改从手上发出");
}

{
  // in front of him, behind him
  const back = Uint8ClampedArray.of(1, 1, 1, 255, 2, 2, 2, 255, 0, 0, 0, 0), front = Uint8ClampedArray.of(9, 9, 9, 255, 0, 0, 0, 0, 8, 8, 8, 255), both = [9, 9, 9, 255, 2, 2, 2, 255, 8, 8, 8, 255], o = F.layerStrips(back, front, "front"), b = F.layerStrips(back, front, "back"), auto = F.layerStrips(back, front);
  check(o.back === null && same([...o.front], both) && b.front === null && same([...b.back], both) && auto.back === back && auto.front === front && same([...back.slice(0, 4)], [1, 1, 1, 255]) && F.layerStrips(null, front, "back").back === front, "层级：整个在身前、整个在身后，自己的前后还是对的；自动 = 原样");
  const l = F.cleanFx([{ effect: "tpl:a", layer: "back" }, { effect: "tpl:a", layer: "auto" }, { effect: "tpl:a", layer: 5 }]).list, t = F.timeFx({ ...l[0], points: [] }, null, { fps: 10 });
  check(l[0].layer === "back" && !("layer" in l[1]) && !("layer" in l[2]) && t.layer === "back" && !("layer" in F.timeFx({ ...l[1], points: [] }, null, { fps: 10 })), "没选层级的，文件里不多东西");
}

console.log(fails ? `${fails} 项没过` : "全部通过");
process.exit(fails ? 1 : 0);
