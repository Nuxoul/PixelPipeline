// node pixel/test/character.test.mjs — character strip helpers on synthetic "AI" strips
import { gridFor, sizeForGrid, evenHeights, frameFromRegion,
  processStrip, splitColumns, canvasFor, placeFrame, mirrorFrame, stripFromFrames, framesFromStrip,
  directionsToGenerate, DIRECTION_SETS, buildPrompt, DEFAULT_PROMPTS, bodyCenterX,
  stepFrame, stepCycle, stepLegs, isStepsAction, resizeNearest, DIRECTIONS, stepWalk,
  actionDirection, DEFAULT_ACTIONS, PREVIOUS_ACTION_PROMPTS, actionMake, breatheCycle, stepPoses, stepBob, stepNames,
  walkGuide, guidePrompt, GUIDE_NEAR, GUIDE_FAR
} from "../shared/character.js";

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "OK  " : "FAIL"} ${msg}`); if (!ok) fails++; };
function rng(seed) { return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296); }

const C = { skin: [240, 200, 160], torso: [30, 160, 220], dark: [40, 30, 50], blade: [230, 230, 240] };
const PAL = ["f0c8a0", "1ea0dc", "281e32", "e6e6f0"];

// 24×32 pose; kind: walk | attack | death
function pose(kind, i, n) {
  const W = 40, H = 32;
  const img = new Uint8ClampedArray(W * H * 4);
  const put = (x, y, c) => { if (x < 0 || y < 0 || x >= W || y >= H) return; const k = (y * W + x) * 4; img[k] = c[0]; img[k + 1] = c[1]; img[k + 2] = c[2]; img[k + 3] = 255; };
  const cx = 14;
  if (kind === "death" && i >= n - 2) { // lying down
    for (let x = cx - 8; x < cx + 8; x++) for (let y = 27; y < 31; y++) put(x, y, x < cx - 4 ? C.skin : C.torso);
    for (let x = cx - 8; x < cx + 9; x++) put(x, 31, C.dark);
    return { img, W, H };
  }
  const bob = kind === "walk" ? (i % 2) : 0;
  for (let y = 4; y < 11; y++) for (let x = cx - 3; x < cx + 4; x++) put(x, y + bob, C.skin);
  for (let y = 11; y < 22; y++) for (let x = cx - 4; x < cx + 5; x++) put(x, y + bob, C.torso);
  const leg = kind === "walk" ? Math.round(Math.sin(i / n * 6.283) * 2) : 0;
  for (let y = 22; y < 32; y++) for (let x = 0; x < 3; x++) { put(cx - 3 + x + leg, y, C.dark); put(cx + 1 + x - leg, y, C.dark); }
  if (kind === "attack") { // sword sticks out further and further to the right (thin, 2 rows)
    const len = 4 + Math.round(i / (n - 1) * 20);
    for (let x = cx + 5; x < cx + 5 + len; x++) { put(x, 15 + bob, C.blade); put(x, 16 + bob, C.blade); }
  }
  return { img, W, H };
}

// fake AI strip: poses in a row, each drawn at a random horizontal offset inside its cell, upscaled
function fakeStrip(kind, n, pitch, { gap = true, seed = 1, rows = 1 } = {}) {
  const r = rng(seed);
  const poses = Array.from({ length: n }, (_, i) => pose(kind, i, n));
  // gap=false: poses packed so tight that neighbours touch (no empty column between them)
  const cellW = gap ? poses[0].W + 10 : 8, cellH = poses[0].H + 6;
  const cols = Math.ceil(n / rows);
  const sw = gap ? cellW * cols : cellW * cols + 16, sh = cellH * rows;
  const small = new Uint8ClampedArray(sw * sh * 4);
  for (let i = 0; i < sw * sh; i++) { small[i * 4] = 255; small[i * 4 + 1] = 0; small[i * 4 + 2] = 255; small[i * 4 + 3] = 255; }
  const offsets = [];
  poses.forEach((p, i) => {
    const ci = i % cols, ri = Math.floor(i / cols);
    const ox = gap ? ci * cellW + 3 + Math.floor(r() * 5) : ci * cellW + 8 - 10, oy = ri * cellH + 3;
    offsets.push(ox);
    for (let y = 0; y < p.H; y++) for (let x = 0; x < p.W; x++) {
      const s = (y * p.W + x) * 4;
      if (!p.img[s + 3]) continue;
      if (ox + x < 0 || ox + x >= sw) continue;
      const d = ((oy + y) * sw + ox + x) * 4;
      small[d] = p.img[s]; small[d + 1] = p.img[s + 1]; small[d + 2] = p.img[s + 2];
    }
  });
  const W = Math.round(sw * pitch), H = Math.round(sh * pitch);
  const out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const s = (Math.min(sh - 1, Math.floor(y / pitch)) * sw + Math.min(sw - 1, Math.floor(x / pitch))) * 4, d = (y * W + x) * 4;
    for (let k = 0; k < 3; k++) out[d + k] = small[s + k] + (r() - 0.5) * 12;
    out[d + 3] = 255;
  }
  return { rgba: out, W, H };
}

function torsoCenter(p) {
  let s = 0, n = 0;
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
    const i = (y * p.w + x) * 4;
    if (p.rgba[i + 3] && p.rgba[i] === 30 && p.rgba[i + 1] === 160 && p.rgba[i + 2] === 220) { s += x; n++; }
  }
  return n ? s / n : NaN;
}
const spread = a => Math.max(...a) - Math.min(...a);

// 1. walk strip with gaps
{
  const s = fakeStrip("walk", 6, 9.3, { seed: 3 });
  const r = processStrip(s.rgba, s.W, s.H, { count: 6, palette: PAL, refHeight: 32, matchHeight: false });
  check(r.frames.length === 6 && r.split.method === "gaps", `walk: 6 帧，按空隙切（得到 ${r.frames.length}，${r.split.method}），像素大小 ${r.grid.pitchX.toFixed(2)}`);
  const cv = canvasFor(r.frames);
  const placed = r.frames.map(f => placeFrame(f, cv));
  const tc = placed.map(torsoCenter);
  check(spread(tc) <= 1.01, `walk: 身体水平位置抖动 ${spread(tc).toFixed(2)} 像素（${tc.map(v => v.toFixed(1)).join(",")}）`);
  const feet = placed.map(p => { for (let y = p.h - 1; y >= 0; y--) for (let x = 0; x < p.w; x++) if (p.rgba[(y * p.w + x) * 4 + 3]) return y; return -1; });
  check(spread(feet) === 0 && feet[0] === cv.base, `walk: 脚底都在第 ${cv.base} 行（${feet.join(",")}）`);
  check(r.warnings.length === 0, `walk: 没有提示（${r.warnings.join("；") || "无"}）`);
}

// 2. attack: sword grows to the right, body must not move
{
  const s = fakeStrip("attack", 6, 11.7, { seed: 5 });
  const r = processStrip(s.rgba, s.W, s.H, { count: 6, palette: PAL });
  const cv = canvasFor(r.frames);
  const tc = r.frames.map(f => torsoCenter(placeFrame(f, cv)));
  const ws = r.frames.map(f => f.w);
  check(r.frames.length === 6 && spread(tc) <= 1.01 && ws.every((w, i) => i === 0 || w >= ws[i - 1]) && ws[0] >= 9, `attack: 剑伸出去身体不跑（抖动 ${spread(tc).toFixed(2)}，帧宽 ${ws.join(",")}，像素大小 ${r.grid.pitchX.toFixed(2)}）`);
}

// 3. death: lying down frames keep the feet row
{
  const s = fakeStrip("death", 6, 8.2, { seed: 7 });
  const r = processStrip(s.rgba, s.W, s.H, { count: 6, palette: PAL });
  const cv = canvasFor(r.frames);
  const hs = r.frames.map(f => f.h);
  check(r.frames.length === 6 && r.frames.every(f => f.by === f.h - 1) && hs[0] >= 25 && hs[5] <= 6, `death: 6 帧，躺下的帧也贴着脚底线（高 ${hs.join(",")}，像素大小 ${r.grid.pitchX.toFixed(2)}）`);
}

// 4. poses touching each other → equal slices
{
  const s = fakeStrip("walk", 4, 10, { gap: false, seed: 9 });
  const r = processStrip(s.rgba, s.W, s.H, { count: 4, palette: PAL });
  check(r.frames.length === 4 && r.split.method === "equal" && r.warnings.some(w => w.includes("等分")), `挨在一起的条带按等分切（${r.split.method}，提示：${r.warnings[0] || "无"}）`);
}

// 5. a spark between poses joins a pose instead of becoming a frame
{
  const w = 60, h = 10, img = new Uint8ClampedArray(w * h * 4);
  const fill = (x0, x1, y0, y1) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) img[(y * w + x) * 4 + 3] = 255; };
  fill(2, 12, 0, 10); fill(16, 17, 4, 5); fill(22, 32, 0, 10); fill(42, 52, 0, 10);
  const sp = splitColumns(img, w, h, 3);
  check(sp.ranges.length === 3 && sp.method === "gaps", `小碎点并进最近的一帧（${JSON.stringify(sp.ranges)}）`);
}

// 6. mirror / strip round trip
{
  const s = fakeStrip("attack", 3, 7, { seed: 11 });
  const r = processStrip(s.rgba, s.W, s.H, { count: 3, palette: PAL });
  const f = r.frames[2];
  const m2 = mirrorFrame(mirrorFrame(f));
  check(m2.ax === f.ax && m2.rgba.every((v, i) => v === f.rgba[i]), "镜像两次和原来一样");
  const m = mirrorFrame(f);
  check(Math.abs(bodyCenterX(m.rgba, m.w, m.h) - m.ax) <= 1, `镜像后身体中心还对得上（${bodyCenterX(m.rgba, m.w, m.h)} vs ${m.ax}）`);
  const cv = canvasFor(r.frames);
  const strip = stripFromFrames(r.frames, cv);
  const back = framesFromStrip(strip.rgba, strip.w, strip.h, cv.w, 3, cv.cx, cv.base);
  const same = back.every((b, i) => { const p1 = placeFrame(b, cv), p0 = placeFrame(r.frames[i], cv); return p1.rgba.every((v, k) => v === p0.rgba[k]); });
  check(same, "存成条带再切回来，位置一点不差");
}

// grid layout (3 columns × 2 rows) is cut row by row, in reading order
{
  const s = fakeStrip("walk", 6, 9.3, { seed: 7, rows: 2 });
  const r = processStrip(s.rgba, s.W, s.H, { count: 6, rows: 2, cols: 3, palette: PAL, matchHeight: false });
  const order = r.split.boxes.map(b => `${b.y0 < s.H / 2 ? 0 : 1}:${Math.round(b.x0 / (s.W / 3))}`).join(",");
  check(r.frames.length === 6 && r.split.method === "gaps" && order === "0:0,0:1,0:2,1:0,1:1,1:2", `3×2 的格子按行切，顺序对（${r.frames.length} 帧，${r.split.method}，${order}）`);
}

// a strip drawn with another pixel size is scaled to the reference height
{
  const s = fakeStrip("walk", 6, 9.3, { seed: 11 });
  const plain = processStrip(s.rgba, s.W, s.H, { count: 6, palette: PAL, matchHeight: false });
  const h0 = Math.max(...plain.frames.map(f => f.by + 1));
  const ref = Math.round(h0 * 0.7);
  const r = processStrip(s.rgba, s.W, s.H, { count: 6, palette: PAL, refHeight: ref });
  const hs = r.frames.map(f => f.by + 1);
  check(Math.abs(Math.max(...hs) - ref) <= 1 && r.warnings.some(w => w.includes("缩放")), `比定稿大的条带缩到定稿高度（原 ${h0}，定稿 ${ref}，结果 ${hs.join(",")}）`);
}

// directions drawn at slightly different sizes: only the ones more than 5 % off the middle height are scaled
{
  const box = (w, h) => { const rgba = new Uint8ClampedArray(w * h * 4); for (let k = 0; k < w * h; k++) rgba.set([200, 60, 60, 255], k * 4); return frameFromRegion(rgba, w, h); };
  const ch = evenHeights({ down: box(20, 40), up: box(22, 50), right: box(18, 52) });
  check(Object.keys(ch).join() === "down" && ch.down.to === 50 && ch.down.frame.by + 1 === 50 && ch.down.frame.w === 25, `方向高矮统一：只缩放差太多的那个（${Object.entries(ch).map(([k, c]) => `${k} ${c.from}→${c.to}，宽 ${c.frame.w}`).join("；")}）`);
}

// grid helpers
{
  const g = [1, 3, 4, 6, 8, 9, 12].map(n => { const x = gridFor(n); return `${n}:${x.cols}x${x.rows}`; }).join(" ");
  check(g === "1:1x1 3:3x1 4:2x2 6:3x2 8:4x2 9:3x3 12:4x3" && gridFor(6, "row").rows === 1 && sizeForGrid(gridFor(6)) === "1536x1024" && sizeForGrid(gridFor(4)) === "1024x1024", `格子排法和出图尺寸（${g}）`);
}

// 7. directions & prompts
check(JSON.stringify(directionsToGenerate(DIRECTION_SETS[4], true)) === JSON.stringify(["down", "up", "right"]), "4 方向开镜像：只生成 下/上/右");
check(directionsToGenerate(DIRECTION_SETS[8], true).length === 5, "8 方向开镜像：只生成 5 个");
const pr = buildPrompt(DEFAULT_PROMPTS.strip, { count: 6, action: "a walking cycle", direction: "facing right", bg: "magenta", note: "" });
check(/6 frames/.test(pr) && !/\{/.test(pr), "动画提示词能填好（含 6 frames）");

// 8. walking by steps: one AI step → standing scale, standing head pasted on, body one pixel down
{
  const SK = [240, 200, 160], HAIR = [90, 60, 40], EYE = [20, 20, 120], BLUE = [30, 160, 220], DK = [40, 30, 50];
  // stand: 16×32 art pixels — hair, face with eyes, torso, two legs apart
  const figure = (legs, eyeX = 6) => {
    const W = 16, H = 34, img = new Uint8ClampedArray(W * H * 4);
    const put = (x, y, c) => { if (x >= 0 && y >= 0 && x < W && y < H) img.set([...c, 255], (y * W + x) * 4); };
    for (let y = 0; y < 2; y++) for (let x = 4; x < 12; x++) put(x, y, HAIR);
    for (let y = 2; y < 8; y++) for (let x = 4; x < 12; x++) put(x, y, SK);
    put(eyeX, 4, EYE); put(eyeX + 3, 4, EYE);
    for (let y = 8; y < 20; y++) for (let x = 3; x < 13; x++) put(x, y, BLUE);
    legs(put);
    return frameFromRegion(img, W, H);
  };
  const standLegs = put => { for (let y = 20; y < 32; y++) for (let x = 0; x < 3; x++) { put(4 + x, y, DK); put(9 + x, y, DK); } };
  // step: left leg (viewer's right) 2 lower, the other leg shorter; the AI also moved an eye
  const stepLegs2 = put => { for (let y = 20; y < 34; y++) for (let x = 0; x < 3; x++) put(9 + x, y, DK); for (let y = 20; y < 29; y++) for (let x = 0; x < 3; x++) put(4 + x, y, DK); };
  const stand = figure(standLegs);
  const stepArt = figure(stepLegs2, 5);
  // the AI drew it 1.1× bigger (more art pixels), each art pixel 20 picture pixels, with colour noise
  const big = resizeNearest(stepArt.rgba, stepArt.w, stepArt.h, 1.1);
  const P = 20, M = 40, RW = big.w * P + M * 2, RH = big.h * P + M * 2, raw = new Uint8ClampedArray(RW * RH * 4), rnd = rng(7);
  for (let y = 0; y < big.h * P; y++) for (let x = 0; x < big.w * P; x++) {
    const s = (Math.floor(y / P) * big.w + Math.floor(x / P)) * 4;
    if (big.rgba[s + 3] < 128) continue;
    const d = ((y + M) * RW + x + M) * 4;
    for (let k = 0; k < 3; k++) raw[d + k] = big.rgba[s + k] + Math.round((rnd() - 0.5) * 10);
    raw[d + 3] = 255;
  }
  const r = stepFrame(raw, RW, RH, stand, { colors: 8 });
  check(r.scale > 1.05 && r.scale < 1.15, `迈步：量出 AI 画大了 ${r.scale.toFixed(2)} 倍（应约 1.1）`);
  const cv = canvasFor([stand, r.frame], 2), A = placeFrame(stand, cv), B = placeFrame(r.frame, cv);
  // head rows of the step = the stand's head one row lower (bob), including the eye the AI moved
  let same = true;
  for (let y = 0; y < r.seam; y++) for (let x = 0; x < cv.w; x++) {
    const ya = cv.base - stand.by + y, yb = ya + 1;
    for (let k = 0; k < 4; k++) if (A.rgba[(ya * cv.w + x) * 4 + k] !== B.rgba[(yb * cv.w + x) * 4 + k]) same = false;
  }
  check(same && r.seam >= 9, `迈步：头（前 ${r.seam} 行）换成了方向图的，往下 1 像素，AI 挪了的眼睛也回来了`);
  const lowest = f => { const p = placeFrame(f, cv); for (let y = cv.h - 1; y >= 0; y--) for (let x = 0; x < cv.w; x++) if (p.rgba[(y * cv.w + x) * 4 + 3] >= 128) return y; return -1; };
  check(lowest(r.frame) === lowest(stand), `迈步：AI 把腿画长了，腰以下压回去，脚正好踩在地上（${lowest(r.frame)} = ${lowest(stand)}，腿的比例 ${r.legs.toFixed(2)}）`);
  check(Math.abs((r.frame.by + 1) - (stand.by + 1)) <= 3 && r.frame.w <= stand.w + 3, `迈步：大小和方向图一样（${r.frame.w}×${r.frame.h}，方向图 ${stand.w}×${stand.h}）`);
  const cyc = stepCycle(r.frame, r.frame, stand);
  check(cyc.length === 4 && cyc[1].rgba.join() === stand.rgba.join() && cyc[1] !== stand, "走路 = 迈步、站立、迈步、站立（站立是方向图的一份拷贝）");
  check(!r.bad && r.match < 0.3, `迈步：画对的一步不算画错（差别 ${r.match.toFixed(2)}）`);
  // drawn wrong: another character (other colours, turned upside down) → bad, no head pasted, stand-in in the walk
  const wrong = new Uint8ClampedArray(raw.length);
  for (let y = 0; y < RH; y++) for (let x = 0; x < RW; x++) {
    const s2 = ((RH - 1 - y) * RW + x) * 4, d = (y * RW + x) * 4;
    wrong[d] = raw[s2 + 2]; wrong[d + 1] = raw[s2]; wrong[d + 2] = raw[s2 + 1]; wrong[d + 3] = raw[s2 + 3];
  }
  const rb = stepFrame(wrong, RW, RH, stand, { colors: 8 });
  check(rb.bad && rb.seam === 0, `迈步：画错的一步认得出来（差别 ${rb.match.toFixed(2)}），不往上贴头`);
  const w = stepWalk([r, rb], stand);
  check(w.frames[2].rgba.join() === stand.rgba.join() && w.frames[0] === r.frame && /^第二步AI 画错了/.test(w.warnings[0]) && w.bad.join() === "false,true", "画错的那一步先用站立图顶上，并说是第二步");
}
{
  const [a, b] = stepLegs("down"), [c, d2] = stepLegs("right"), [e] = stepLegs("up_left");
  check(/leg on the RIGHT side of the picture steps forward/.test(a) && /leg on the LEFT side of the picture steps forward/.test(b) && /do NOT turn the character around/.test(a)
    && /NEAR leg/.test(c) && /FAR leg/.test(d2) && /top-left/.test(e) && /face is NOT visible/.test(stepLegs("up")[0]) && !/character's (LEFT|RIGHT)/.test(a + b),
    "两步的腿怎么动：正面背面按画面左右说、不许转身，侧面近远腿，斜方向写对了朝向");
  const sp = buildPrompt(DEFAULT_PROMPTS.step, { view: DIRECTIONS.right.prompt, legs: c, height: 54, bg: "transparent background", note: "" });
  check(!/\{/.test(sp) && !/\d+\s*frames/i.test(sp) && /54 art pixels/.test(sp), "迈步提示词能填好（不提帧数，只要一个人）");
  check(isStepsAction({ id: "walk" }) && !isStepsAction({ id: "walk", steps: false }) && !isStepsAction({ id: "attack" }) && isStepsAction({ id: "run", steps: true }), "哪些动作按「站立 + 两步」做：移动默认是，可以关，别的动作可以开");
}

// 9. animations keep the view and go the right way; the attack is drawn without a weapon
{
  const dn = actionDirection("down"), up = actionDirection("up"), rt = actionDirection("right");
  check(/FRONT VIEW/.test(dn) && /toward the viewer/.test(dn) && /away from the viewer/.test(up) && /to the RIGHT/.test(rt) && /EVERY frame/.test(dn) && /does not show/.test(dn), "动画提示词：每帧都保持这个朝向，正面朝镜头打、背面往里、右边往右，不加原图没有的东西");
  const atk = DEFAULT_ACTIONS.find(a => a.id === "attack").prompt;
  check(/EMPTY hand/.test(atk) && /do NOT draw any sword/.test(atk) && /raised high above and behind the head/.test(atk) && !/weapon pulled|weapon fully/.test(atk) && PREVIOUS_ACTION_PROMPTS.attack.length === 2,
    "默认攻击：像拿着单手武器那样挥（手臂高举再往前下砍），空手不画剑；前两版攻击提示词都会换成新的");
  const sp = buildPrompt(DEFAULT_PROMPTS.strip, { count: 6, layout: "one row", action: atk, direction: dn, bg: "", note: "", height: 54 });
  check(/6 frames/.test(sp) && /toward the viewer/.test(sp) && !/\{/.test(sp), "填好的攻击提示词里有帧数、朝向和打的方向");
}

// 10. idle by breathing; how each action is made; side views keep their profile
{
  const SK = [240, 200, 160], BL = [30, 160, 220];
  const W = 10, H = 20, img = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 2; x < 8; x++) img.set([...(y < 8 ? SK : BL), 255], (y * W + x) * 4);
  const stand = frameFromRegion(img, W, H);
  const fr = breatheCycle(stand);
  const rowOf = (f, y) => Array.from(f.rgba.subarray(y * f.w * 4, (y + 1) * f.w * 4)).join();
  const cut = Math.round(H * 0.45);
  check(fr.length === 4 && fr[0].rgba.join() === stand.rgba.join() && fr[3].rgba.join() === stand.rgba.join() && fr[1].rgba.join() === fr[2].rgba.join(), "呼吸：站立、往下、往下、站立");
  check(rowOf(fr[1], 0) === rowOf({ ...stand, rgba: new Uint8ClampedArray(stand.rgba.length) }, 0) && rowOf(fr[1], 5) === rowOf(stand, 4) && rowOf(fr[1], H - 1) === rowOf(stand, H - 1) && rowOf(fr[1], cut + 2) === rowOf(stand, cut + 2), "呼吸：腰以上往下 1 像素，脚不动");
  check(actionMake({ id: "walk" }) === "steps" && actionMake({ id: "idle" }) === "breathe" && actionMake({ id: "attack" }) === "strip" && actionMake({ id: "walk", steps: false }) === "strip" && actionMake({ id: "idle", make: "strip" }) === "strip"
    && DEFAULT_ACTIONS.find(a => a.id === "idle").make === "breathe", "做法：移动默认两步，待机默认程序做呼吸，其他一次出整条，可以改");
  const side = actionDirection("right"), front = actionDirection("down");
  check(/stays in profile/.test(side) && !/do not turn the character sideways/.test(side) && /do not turn the character sideways/.test(front), "侧面不再说「不许转侧身」（和侧面自己打架），改成保持侧身");
}

// 11. side views: step, passing, step, passing (from the side both steps have the same outline)
{
  const ps = stepPoses("right"), pf = stepPoses("down"), pu = stepPoses("up_right");
  check(ps.length === 4 && ps.map(p => p.pass).join() === "false,true,false,true" && /passing pose/.test(ps[1].legs) && /NEAR leg is straight/.test(ps[1].legs) && /FAR leg is straight/.test(ps[3].legs)
    && pf.length === 2 && pu.length === 4, "侧面和斜方向 4 张（迈步、收腿、迈步、收腿），正面背面 2 张");
  check(stepBob(1, 4) === 0 && stepBob(0, 4) === 1 && stepBob(1, 2) === 1 && stepNames(4)[1] === "收腿一", "迈步身体往下 1 像素，收腿不往下");
  const mk = c => { const f = { rgba: new Uint8ClampedArray(4 * 4 * 4).fill(c), w: 4, h: 4, ax: 2, by: 3 }; return { frame: f, warnings: [], bad: false }; };
  const stand = mk(9).frame, four = [mk(1), mk(2), { ...mk(3), bad: true }, mk(4)];
  const w4 = stepWalk(four, stand);
  check(w4.frames.length === 4 && w4.frames[0] === four[0].frame && w4.frames[1] === four[1].frame && w4.frames[2].rgba[0] === 9 && /^迈步二AI 画错了/.test(w4.warnings[0]), "4 张的走路按顺序排，画错的那张用站立图顶上并说是「迈步二」");
}

// 12. side walk: passing poses from a leg guide (red near leg, blue far leg over the standing picture)
{
  // body rows 0..27, legs (colour 120,150,90) below the hips: the bottom 30 % of the height
  const W = 14, H = 40, img = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < 28; y++) for (let x = 3; x < 11; x++) img.set([200, 150, 90, 255], (y * W + x) * 4);
  for (let y = 28; y < H; y++) for (let x = 5; x < 10; x++) img.set([120, 150, 90, 255], (y * W + x) * 4);
  const stand = frameFromRegion(img, W, H);
  const colourCount = (g, c) => { let n = 0; for (let i = 0; i < g.rgba.length; i += 4) if (g.rgba[i] === c[0] && g.rgba[i + 1] === c[1] && g.rgba[i + 2] === c[2] && g.rgba[i + 3]) n++; return n; };
  const g1 = walkGuide(stand, "right", 1), g0 = walkGuide(stand, "right", 0);
  // leg pixels of the standing picture (colour 120,150,90) are cleared below the hips
  let oldLegs = 0; for (let i = 0; i < g1.rgba.length; i += 4) if (g1.rgba[i] === 120 && g1.rgba[i + 3]) oldLegs++;
  check(colourCount(g1, GUIDE_NEAR) > 10 && colourCount(g1, GUIDE_FAR) > 10 && oldLegs === 0, `参考线：红腿 ${colourCount(g1, GUIDE_NEAR)} 格、蓝腿 ${colourCount(g1, GUIDE_FAR)} 格，原来的腿清掉了`);
  // the lifted leg of a passing pose: its lowest guide pixel is above the ground; on a step both feet touch it
  const lowest = (g, c) => { for (let y = g.h - 1; y >= 0; y--) for (let x = 0; x < g.w; x++) { const i = (y * g.w + x) * 4; if (g.rgba[i] === c[0] && g.rgba[i + 1] === c[1] && g.rgba[i + 2] === c[2] && g.rgba[i + 3]) return y; } return -1; };
  check(lowest(g1, GUIDE_FAR) < lowest(g1, GUIDE_NEAR) - 2 && Math.abs(lowest(g0, GUIDE_FAR) - lowest(g0, GUIDE_NEAR)) <= 1, "收腿那张：蓝腿抬起来离地；迈步那张：两只脚都着地");
  // facing left: the guide of the mirrored (right-facing) picture, mirrored back
  const gl = walkGuide(stand, "left", 1), gr = walkGuide(mirrorFrame(stand), "right", 1);
  let mirrored = gl.w === gr.w; for (let y = 0; y < gl.h && mirrored; y++) for (let x = 0; x < gl.w; x++) for (let k = 0; k < 4; k++) if (gl.rgba[(y * gl.w + x) * 4 + k] !== gr.rgba[(y * gr.w + (gr.w - 1 - x)) * 4 + k]) mirrored = false;
  check(mirrored, "朝左的参考线 = 朝右的左右翻过来");
  check(stepPoses("right").map(p => Boolean(p.guide)).join() === "false,true,false,true" && stepPoses("up_right").every(p => !p.guide) && stepPoses("down").every(p => !p.guide), "只有正侧面的收腿按参考线画");
  const gp = guidePrompt({ view: DIRECTIONS.right.prompt, height: 54 });
  check(/FIRST picture is a pose guide/.test(gp) && /RED line is the leg nearer/.test(gp) && /54 art pixels/.test(gp) && !/\{/.test(gp), "参考线的提示词：第一张是参考线，红近蓝远");
}

console.log(fails ? `${fails} 项没过` : "全部通过");
process.exit(fails ? 1 : 0);
