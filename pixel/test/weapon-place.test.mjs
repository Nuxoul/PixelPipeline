// node pixel/test/weapon-place.test.mjs — 武器大小、单帧挪开手、左右翻（rig.weaponScale, pose.weaponAt, pose.weaponFlip）：
// 没有这些字段时挂点、导出和以前一字不差；有的时候每个引擎的数都对得上。
import { cleanHand, mirrorHand, handToFrame, weaponMatrix, cleanScale, weaponTurn } from "../shared/hands.js";
import { handFor, drawSprite, renderPose } from "../shared/rig.js";
import { buildSpriteExport, unityHandLocal } from "../shared/sprite-export.js";
import { buildAtlasExport } from "../shared/atlas.js";

const H = (x, y, angle, flip = false, behind = false) => ({ x, y, angle, flip, behind });
const WALK_HANDS = [H(4.5, 14, 90), H(5, 15.25, 80), H(15.5, 13, -30, true), H(6, 16, 135, false, true)];
const ATTACK_HANDS = [H(13, 16, 0), H(20.5, 10, -60), H(24, 17, 30, false, true), H(22, 18.5, 180, true, true)];

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "OK  " : "FAIL"} ${msg}`); if (!ok) fails++; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ─── hands ───
check(cleanScale(undefined) === 1 && cleanScale(0) === 1 && cleanScale("x") === 1 && cleanScale(0.5) === 0.5 && cleanScale(99) === 10 && cleanScale(0.01) === 0.1 && cleanScale(1.234) === 1.23, "大小：0.1 到 10，两位小数，别的都是 1");
const h = { dx: 2, dy: -30, angle: -45, flip: false, behind: false };
check(same(cleanHand(h), h) && same(cleanHand({ ...h, scale: 1 }), h) && !("scale" in mirrorHand(h)) && !("scale" in handToFrame(h, { cx: 10, base: 40 })), "大小是 1：挂点里没有 scale，和以前一样");
check(cleanHand({ ...h, scale: 0.5 }).scale === 0.5 && mirrorHand({ ...h, scale: 2 }).scale === 2 && handToFrame({ ...h, scale: 3 }, { cx: 10, base: 40 }).scale === 3, "大小不是 1：清理、镜像、换成帧坐标都带着它");
{
  const at = { x: 10, y: 20, angle: 30, flip: false }, g = { x: 3, y: 2 }, one = weaponMatrix(at, g, -45), two = weaponMatrix({ ...at, scale: 2 }, g, -45);
  check(same(weaponMatrix({ ...at, scale: 1 }, g, -45), one), "矩阵：大小 1 和没写一样");
  const put = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  check(put(two, g.x, g.y).every((v, i) => Math.abs(v - [10, 20][i]) < 1e-9) && Math.abs(Math.hypot(two[0], two[1]) - 2) < 1e-9, "矩阵：放大 2 倍，握点还在手上");
  const f = weaponMatrix({ ...at, flip: true, scale: 0.5 }, g, -45);
  check(put(f, g.x, g.y).every((v, i) => Math.abs(v - [10, 20][i]) < 1e-9) && f[0] * f[3] - f[1] * f[2] < 0, "矩阵：翻过来又缩小，握点也在手上");
}
// whole times bigger, turned by 90°: every pixel an exact square
{
  const src = new Uint8ClampedArray(3 * 2 * 4); for (let i = 0; i < 6; i++) src.set([i * 40, 10, 200, 255], i * 4);
  const dst = new Uint8ClampedArray(20 * 20 * 4), m = weaponMatrix({ x: 10, y: 10, angle: 90, flip: false, scale: 2 }, { x: 0, y: 0 }, 0);
  drawSprite(dst, 20, 20, src, 3, 2, m);
  let n = 0, ok = true; for (let i = 0; i < 400; i++) if (dst[i * 4 + 3]) n++;
  for (let y = 0; y < 20; y += 2) for (let x = 0; x < 20; x += 2) { const a = (y * 20 + x) * 4; for (const [u, v] of [[1, 0], [0, 1], [1, 1]]) { const b = ((y + v) * 20 + x + u) * 4; if (dst[a] !== dst[b] || dst[a + 3] !== dst[b + 3]) ok = false; } }
  check(n === 24 && ok, `2 倍、转 90°：6 个像素变成 24 个，2×2 一块（${n}）`);
}

// ─── the hand of a pose ───
const px = (w, h) => new Uint8ClampedArray(w * h * 4).fill(255);
const rig = { version: 1, view: "right", height: 20, weaponZ: 8.5, parts: [
  { id: "torso", parent: null, pivot: { x: 2, y: 8 }, at: { x: 2, y: 8 }, z: 5, w: 4, h: 10, rgba: px(4, 10) },
  { id: "arm_front_upper", parent: "torso", pivot: { x: 1, y: 0 }, at: { x: 2, y: 1 }, z: 9, w: 2, h: 5, rgba: px(2, 5) },
  { id: "arm_front_lower", parent: "arm_front_upper", pivot: { x: 1, y: 0 }, at: { x: 1, y: 5 }, z: 9, w: 2, h: 5, rgba: px(2, 5) }
], grip: { part: "arm_front_lower", x: 1, y: 4 } };
const pose = { rot: { arm_front_upper: -30, weapon: 20 } }, base = handFor(rig, pose);
check(same(handFor(rig, { ...pose, weaponAt: { x: 0, y: 0 } }), base) && same(handFor({ ...rig, weaponScale: 1 }, pose), base) && !("scale" in base), "没挪、大小 1：挂点和以前一样");
const moved = handFor(rig, { ...pose, weaponAt: { x: 6, y: -4 } });
check(moved.dx === Math.round((base.dx + 6) * 100) / 100 && moved.dy === Math.round((base.dy - 4) * 100) / 100 && moved.angle === base.angle, "挪开手 6, -4：握点跟着挪，方向不变");
const fl = handFor({ ...rig, weaponScale: 0.5 }, { ...pose, weaponFlip: true });
check(fl.flip === true && fl.angle === -base.angle && fl.scale === 0.5 && fl.dx === base.dx, "左右翻：flip、角度取反（和朝左的帧一样），大小跟着人物");
check(weaponTurn(fl, -45) === -weaponTurn(base, -45), "翻过来以后图转的角度正好相反");
check(same(renderPose({ ...rig, weaponScale: 2 }, { ...pose, weaponAt: { x: 3, y: 1 } }).all, renderPose(rig, pose).all), "身体的像素不受影响");

// ─── exports ───
function sword() { const w = 16, h = 6, rgba = new Uint8ClampedArray(w * h * 4); for (let x = 0; x < 16; x++) rgba.set([200, 200, 220, 255], (2 * w + x) * 4); return { rgba, w, h }; }
const frame = (w, hh) => ({ rgba: px(w, hh), w, h: hh });
const hero = (k, flip = false) => ({ name: "hero", exportName: "hero", pivot: "bottom", options: { targets: ["generic", "unity", "godot", "roblox"] }, animations: [
  { name: "walk_down", fps: 8, loop: true, frames: [frame(20, 30), frame(20, 30), frame(20, 30), frame(20, 30)], hands: WALK_HANDS.map(q => ({ ...q, ...(k !== 1 ? { scale: k } : {}) })) },
  { name: "attack_right", fps: 12, loop: false, frames: [frame(26, 32), frame(26, 32), frame(26, 32), frame(26, 32)], hands: ATTACK_HANDS.map(q => ({ ...q, ...(flip ? { flip: !q.flip } : {}) })) }] });
const plain = buildSpriteExport(hero(1)), big = buildSpriteExport(hero(2));
const file = (r, re) => r.files.find(f => re.test(f.path));
const json = JSON.parse(file(big, /generic\/.*\.json$/).text);
check(!JSON.parse(file(plain, /generic\/.*\.json$/).text).meta.pixelSprite.scaleSpace && Boolean(json.meta.pixelSprite.scaleSpace), "通用：有大小的才写 scaleSpace");
check(json.frames.filter(f => /walk/.test(f.filename)).every(f => f.hand.scale === 2) && json.frames.filter(f => /attack/.test(f.filename)).every(f => !("scale" in f.hand)), "通用：每帧的 hand 带 scale（是 1 的不带）");
const u = file(big, /walk_down\.anim$/).text;
check(/m_ScaleCurves:[\s\S]*value: \{x: 2, y: 2, z: 1\}/.test(u) && /value: \{x: -2, y: 2, z: 1\}/.test(u), "Unity：Hand 缩放 2（翻过来的帧 x = -2）");
check(same(unityHandLocal({ x: 1, y: 2, angle: 30, flip: true, behind: false }, { w: 10, h: 10, pivot: "bottom", ppu: 16 }).sx, -1) && unityHandLocal({ x: 1, y: 2, angle: 30, flip: true, behind: false, scale: 0.5 }, { w: 10, h: 10, pivot: "bottom", ppu: 16 }).sx === -0.5, "Unity：sx = 翻 × 大小");
const gd = file(big, /_hand\.gd$/).text, gdPlain = file(plain, /_hand\.gd$/).text;
check(/var k: float = h\[6\]/.test(gd) && /\[[\d.]+, [\d.]+, 90\.0, false, false, false, 2\.0\]/.test(gd) && !/var k: float/.test(gdPlain), "Godot：有大小的才多一列和缩放那一行");
const lua = file(big, /PixelSprite\.lua$/).text, luaPlain = file(plain, /PixelSprite\.lua$/).text, data = file(big, /_frames\.lua$/).text;
check(/local k = hand\.scale or 1/.test(lua) && /w \* sx \* k, h \* sy \* k/.test(lua) && !/hand\.scale/.test(luaPlain) && /scale = 2 \}/.test(data), "Roblox：有大小的才换成会缩放的 PixelSprite，帧里写 scale");
check(/武器大小/.test(file(big, /unity\/.*README\.txt$/).text) && !/武器大小/.test(file(plain, /unity\/.*README\.txt$/).text), "README：有大小的才说一句");
const at = buildAtlasExport({ name: "a", items: [{ asset: { id: "a1", name: "Hero", pivot: "bottom" }, animations: hero(0.5).animations }], options: { targets: ["generic", "unity", "godot", "roblox"] } });
check(at.files.some(f => /PixelAtlas\.lua$/.test(f.path) && /local k = hand\.scale or 1/.test(f.text)) && at.files.some(f => /\.json$/.test(f.path) && /scaleSpace/.test(f.text)) && at.files.some(f => /_hand\.gd$/.test(f.path) && /0\.5\]/.test(f.text)), "图集：四个目标都带大小");
// (the Roblox formula: the grip lands on the hand, bigger or smaller, mirrored or not)
for (const [k, flip] of [[0.5, false], [2, true], [3, false]]) {
  const w = 16, hh = 6, gx0 = 3, gy = 2, sx = 4, sy = 4, hand = { x: 11.5, y: 7.25, angle: 30 }, aim = -45, gx = flip ? w - gx0 : gx0, turn = flip ? hand.angle + aim : hand.angle - aim;
  const size = [w * sx * k, hh * sy * k], anchor = [gx / w, gy / hh], dx = (gx - w / 2) * sx * k, dy = (gy - hh / 2) * sy * k, r = turn * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
  const pos = [hand.x * sx + dx - (c * dx - s * dy), hand.y * sy + dy - (s * dx + c * dy)];
  // where Roblox puts the grip: the middle of the label, turned around it
  const mid = [pos[0] - anchor[0] * size[0] + size[0] / 2, pos[1] - anchor[1] * size[1] + size[1] / 2], v = [anchor[0] * size[0] - size[0] / 2, anchor[1] * size[1] - size[1] / 2];
  const grip = [mid[0] + c * v[0] - s * v[1], mid[1] + s * v[0] + c * v[1]];
  check(Math.abs(grip[0] - hand.x * sx) < 1e-9 && Math.abs(grip[1] - hand.y * sy) < 1e-9, `Roblox 的算法：${k} 倍${flip ? "、翻过来" : ""}，握点正好在手上`);
}
console.log(fails ? `\n${fails} 个没过` : "\n全部通过");
process.exit(fails ? 1 : 0);
