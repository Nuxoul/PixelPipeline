// node pixel/test/hands-export.test.mjs — 挂点（hands）和握点（grip）在各引擎导出里的数字
//   node pixel/test/hands-export.test.mjs --write-baseline   重新记下「没有挂点的老素材」现在的导出（只在确实要改老格式时用）
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { buildSpriteExport } from "../shared/sprite-export.js";
import { buildAtlasExport } from "../shared/atlas.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BASELINE = path.join(HERE, "hands-export.baseline.json");

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "OK  " : "FAIL"} ${msg}`); if (!ok) fails++; };

// ─── synthetic pictures ────────────────────────────────────────────────────────

function frame(w, h, k) {
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 2; y < h; y++) for (let x = 3; x < w - 3; x++) {
    if ((x + y + k) % 5 === 0) continue;
    const i = (y * w + x) * 4;
    rgba[i] = (40 * k + x * 7) & 255; rgba[i + 1] = (y * 9) & 255; rgba[i + 2] = 200; rgba[i + 3] = 255;
  }
  return { rgba, w, h };
}
const strip = (n, w, h, k0 = 0) => Array.from({ length: n }, (_, k) => frame(w, h, k0 + k));

/** old-style inputs: no hands, no grip (what every export looked like before hand points) */
function oldInputs() {
  const charAnims = () => [
    { name: "walk_down", fps: 8, loop: true, frames: strip(4, 20, 30) },
    { name: "attack_right", fps: 12, loop: false, frames: strip(4, 26, 32, 5) }
  ];
  const prop = () => [{ name: "default", fps: 1, loop: false, frames: [frame(12, 9, 3)] }];
  const sprite = [
    ["char_all", { name: "老素材人物", exportName: "old_hero", animations: charAnims(), pivot: "bottom", options: {} }],
    ["char_ppu", { name: "old hero 2", exportName: "", animations: charAnims(), pivot: "center", options: { padding: 0, scale: 1, unity: { pixelsPerUnit: 32 }, roblox: { maxTexture: 256 } } }],
    ["prop", { name: "药水", exportName: "potion", animations: prop(), pivot: "center", options: {} }],
    ["sword_nogrip", { name: "sword", exportName: "sword", animations: [{ name: "default", fps: 1, loop: false, frames: [frame(16, 6, 1)] }], pivot: "center", options: {} }]
  ];
  const items = () => [
    { asset: { id: "a1", name: "Hero", pivot: "bottom" }, animations: charAnims() },
    { asset: { id: "a2", name: "Potion", pivot: "center" }, animations: prop() },
    { asset: { id: "a3", name: "Sword", pivot: "center" }, animations: [{ name: "default", fps: 1, loop: false, frames: [frame(16, 6, 1)] }] }
  ];
  const atlas = [
    ["atlas_all", { name: "old atlas", items: items(), options: {} }],
    ["atlas_first", { name: "old first", items: items(), options: { frames: "first", padding: 2 } }],
    ["atlas_small", { name: "old small", items: items(), options: { maxSize: 256, pow2: false } }]
  ];
  return { sprite, atlas };
}

const sha = f => crypto.createHash("sha1").update(f.kind === "image" ? Buffer.from(f.rgba.buffer, f.rgba.byteOffset, f.rgba.byteLength) : Buffer.from(f.text, "utf8")).digest("hex");
function digestAll() {
  const { sprite, atlas } = oldInputs();
  const out = {};
  for (const [k, args] of sprite) for (const f of buildSpriteExport(args).files) out[`${k}:${f.path}`] = `${f.kind === "image" ? `${f.width}x${f.height}:` : ""}${sha(f)}`;
  for (const [k, args] of atlas) for (const f of buildAtlasExport(args).files) out[`${k}:${f.path}`] = `${f.kind === "image" ? `${f.width}x${f.height}:` : ""}${sha(f)}`;
  return out;
}

// ─── inputs with hand points (挂点) and a weapon with a grip ─────────────────────

const H = (x, y, angle, flip = false, behind = false) => ({ x, y, angle, flip, behind });
// walk_down: 20×30 frames; f2 mirrored, f3 behind. attack_right: 26×32 frames (bigger: walk frames move on the shared canvas)
export const WALK_HANDS = [H(4.5, 14, 90), H(5, 15.25, 80), H(15.5, 13, -30, true), H(6, 16, 135, false, true)];
export const ATTACK_HANDS = [H(13, 16, 0), H(20.5, 10, -60), H(24, 17, 30, false, true), H(22, 18.5, 180, true, true)];
export const GRIP = { x: 3.5, y: 3 };

function swordPicture() {
  // 16×6, blade pointing right, a bright pixel on the tip row so mirroring can be seen
  const w = 16, h = 6, rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 1; y < 5; y++) for (let x = 0; x < 5; x++) rgba.set([120, 60, 20, 255], (y * w + x) * 4);   // handle
  for (let x = 5; x < 16; x++) rgba.set([200, 200, 220, 255], (2 * w + x) * 4), rgba.set([180, 180, 200, 255], (3 * w + x) * 4);
  rgba.set([255, 0, 0, 255], (2 * w + 15) * 4);
  return { rgba, w, h };
}
export function handInputs() {
  const charAnims = () => [
    { name: "walk_down", fps: 8, loop: true, frames: strip(4, 20, 30), hands: WALK_HANDS.map(h => ({ ...h })) },
    { name: "attack_right", fps: 12, loop: false, frames: strip(4, 26, 32, 5), hands: ATTACK_HANDS.map(h => ({ ...h })) },
    { name: "idle_down", fps: 4, loop: true, frames: strip(2, 20, 30, 9) }   // no hand points
  ];
  const sword = () => [{ name: "default", fps: 1, loop: false, frames: [swordPicture()] }];
  return {
    hero: { name: "挂点小人", exportName: "hand_hero", animations: charAnims(), pivot: "bottom", options: {} },
    heroCenter: { name: "hero c", exportName: "hand_hero_c", animations: charAnims(), pivot: "center", options: { unity: { pixelsPerUnit: 32 }, padding: 0 } },
    sword: { name: "铁剑", exportName: "iron_sword", animations: sword(), pivot: "center", grip: GRIP, options: {} },
    atlas: {
      name: "hand atlas", options: {},
      items: [
        { asset: { id: "a1", name: "Hero", pivot: "bottom" }, animations: charAnims() },
        { asset: { id: "a2", name: "Sword", pivot: "center", grip: GRIP }, animations: sword() },
        { asset: { id: "a3", name: "Potion", pivot: "center" }, animations: [{ name: "default", fps: 1, loop: false, frames: [frame(12, 9, 3)] }] }
      ]
    }
  };
}

/** expected Unity Transform of "Hand" for a hand on a w×h sprite (pivot bottom / center), independent of the exporter */
export function expectUnity(h, w, fh, pivot, ppu) {
  const py = pivot === "bottom" ? 0 : fh / 2;
  return { x: (h.x - w / 2) / ppu, y: (fh - h.y - py) / ppu, z: h.behind ? 0.01 : -0.01, rz: -h.angle, sx: h.flip ? -1 : 1 };
}
const shift = (list, dx, dy) => list.map(h => ({ ...h, x: h.x + dx, y: h.y + dy }));

/** writes every export of the hand inputs under dir (for the engine checks in out/handexp) */
async function writeOut(dir) {
  const { encodePng } = await import("../lib/png.mjs");
  const inp = handInputs();
  const sets = {
    hero: buildSpriteExport(inp.hero), hero_c: buildSpriteExport(inp.heroCenter), sword: buildSpriteExport(inp.sword), atlas: buildAtlasExport(inp.atlas)
  };
  fs.rmSync(dir, { recursive: true, force: true });
  for (const [k, r] of Object.entries(sets)) for (const f of r.files) {
    const p = path.join(dir, k, f.path);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, f.kind === "image" ? encodePng(f.width, f.height, f.rgba) : f.text);
  }
  fs.writeFileSync(path.join(dir, "hands.json"), JSON.stringify({ walk: WALK_HANDS, attack: ATTACK_HANDS, grip: GRIP }, null, 1));
  console.log(`写到了 ${dir}`);
}

if (process.argv.includes("--write-baseline")) {
  const d = digestAll();
  fs.writeFileSync(BASELINE, JSON.stringify(d, null, 1) + "\n", "utf8");
  console.log(`记下了 ${Object.keys(d).length} 个文件 → ${BASELINE}`);
  process.exit(0);
}
if (process.argv.includes("--write-out")) {
  await writeOut(path.resolve(process.argv[process.argv.indexOf("--write-out") + 1]));
  process.exit(0);
}

// ─── helpers to read the outputs back ──────────────────────────────────────────

const near = (a, b, e = 1e-5) => Math.abs(a - b) <= e;
const text = (r, p) => { const f = r.files.find(x => x.path === p); if (!f) throw new Error(`没有 ${p}`); return f.text; };
const fileOf = (r, p) => r.files.find(x => x.path === p);
const sameHand = (a, b) => a && near(a.x, b.x) && near(a.y, b.y) && near(a.angle, b.angle) && a.flip === b.flip && a.behind === b.behind;

/** Unity .anim (text) → keys of the Hand curves */
function parseClip(t) {
  const sec = (from, to) => { const i = t.indexOf(from), j = t.indexOf(to, i); return i < 0 ? "" : t.slice(i, j); };
  const vec = s => [...s.matchAll(/value: \{x: ([^,]+), y: ([^,]+), z: ([^}]+)\}/g)].map(m => [+m[1], +m[2], +m[3]]);
  const times = s => [...s.matchAll(/^\s+(?:- )?time: (\S+)$/gm)].map(m => +m[1]);
  const pos = sec("  m_PositionCurves:", "  m_ScaleCurves:"), eul = sec("  m_EulerCurves:", "  m_PositionCurves:"), scl = sec("  m_ScaleCurves:", "  m_FloatCurves:");
  const editor = {};
  for (const block of sec("  m_EditorCurves:", "  m_EulerEditorCurves:").split("  - curve:").slice(1)) {
    const attr = /attribute: (\S+)/.exec(block)[1];
    editor[attr] = { values: [...block.matchAll(/^\s+value: (\S+)$/gm)].map(m => +m[1]), modes: [...block.matchAll(/tangentMode: (\d+)/g)].map(m => +m[1]), path: /path: (\S+)/.exec(block)[1] };
  }
  const sprite = sec("  m_PPtrCurves:", "  m_SampleRate:");
  return {
    position: vec(pos), euler: vec(eul), scale: vec(scl), times: times(pos), spriteTimes: times(sprite), editor,
    bindings: [...t.matchAll(/path: (\d+)\n\s+attribute: (\d+)\n\s+script: \{fileID: 0\}\n\s+typeID: (\d+)\n\s+customType: (\d+)/g)].map(m => m.slice(1).map(Number)),
    paths: [...pos.matchAll(/path: (\S+)/g), ...eul.matchAll(/path: (\S+)/g), ...scl.matchAll(/path: (\S+)/g)].map(m => m[1])
  };
}
function clipMatches(clip, expected, fps) {
  const bad = [];
  if (clip.position.length !== expected.length) bad.push(`${clip.position.length} 个关键帧，应该 ${expected.length}`);
  expected.forEach((e, i) => {
    const p = clip.position[i] || [], r = clip.euler[i] || [], s = clip.scale[i] || [];
    if (!near(p[0], e.x) || !near(p[1], e.y) || !near(p[2], e.z)) bad.push(`第 ${i} 帧位置 ${p} ≠ ${e.x},${e.y},${e.z}`);
    if (!near(r[2], e.rz) || r[0] !== 0 || r[1] !== 0) bad.push(`第 ${i} 帧角度 ${r}`);
    if (s[0] !== e.sx || s[1] !== 1 || s[2] !== 1) bad.push(`第 ${i} 帧缩放 ${s}`);
    if (!near(clip.times[i], i / fps)) bad.push(`第 ${i} 帧时间 ${clip.times[i]}`);
    if (!near(clip.editor["m_LocalPosition.x"]?.values[i], e.x) || !near(clip.editor["m_LocalPosition.y"]?.values[i], e.y) || !near(clip.editor["localEulerAnglesRaw.z"]?.values[i], e.rz) || clip.editor["m_LocalScale.x"]?.values[i] !== e.sx) bad.push(`第 ${i} 帧编辑器曲线不对`);
  });
  const attrs = Object.keys(clip.editor);
  if (attrs.length !== 9 || Object.values(clip.editor).some(c => c.path !== "Hand" || c.modes.some(m => m !== 103))) bad.push(`编辑器曲线 ${attrs.join(",")}`);
  if (clip.paths.some(p => p !== "Hand") || clip.paths.length !== 3) bad.push(`曲线路径 ${clip.paths}`);
  // Unity's own order: position (1), euler (4), scale (3), path = CRC32("Hand") = 2270227889, then the sprite curve
  const b = JSON.stringify(clip.bindings);
  if (b !== JSON.stringify([[2270227889, 1, 4, 0], [2270227889, 4, 4, 4], [2270227889, 3, 4, 0], [0, 0, 212, 23]])) bad.push(`绑定 ${b}`);
  if (JSON.stringify(clip.spriteTimes) !== JSON.stringify(clip.times)) bad.push("精灵曲线和挂点曲线的时间对不上");
  return bad;
}
/** Godot hand script → { anim: [[x, y, angle, flip, behind]] } */
function parseGdHands(t) {
  const out = {};
  for (const m of t.matchAll(/^\t"([^"]+)": \[(.*)\],$/gm)) out[m[1]] = [...m[2].matchAll(/\[([^\]]+)\]/g)].map(x => x[1].split(", ").map(v => (v === "true" ? true : v === "false" ? false : +v)));
  return out;
}
const gdMatches = (rows, hands) => rows?.length === hands.length && rows.every((r, i) => near(r[0], hands[i].x) && near(r[1], hands[i].y) && near(r[2], hands[i].angle) && r[3] === hands[i].flip && r[4] === hands[i].behind);
/** Roblox: the hand tables in order */
const luaHands = s => [...s.matchAll(/\{ x = ([^,]+), y = ([^,]+), angle = ([^,]+), flip = (true|false), behind = (true|false) \}/g)].map(m => ({ x: +m[1], y: +m[2], angle: +m[3], flip: m[4] === "true", behind: m[5] === "true" }));

// ─── 1. old assets: byte-identical to before ───────────────────────────────────
{
  const want = JSON.parse(fs.readFileSync(BASELINE, "utf8"));
  const have = digestAll();
  const keys = new Set([...Object.keys(want), ...Object.keys(have)]);
  const diff = [...keys].filter(k => want[k] !== have[k]);
  check(!diff.length, `没有挂点的老素材：${Object.keys(have).length} 个文件和改之前一字不差${diff.length ? "，不一样的：" + diff.slice(0, 8).join("、") : ""}`);
}

const inp = handInputs();
// on the shared 26×32 canvas the 20×30 walk frames sit at x + 3, y + 2 (centred, feet on the bottom edge)
const WALK_C = shift(WALK_HANDS, 3, 2), ATTACK_C = ATTACK_HANDS;
// pivot "center": walk frames at x + 3, y + 1
const WALK_CC = shift(WALK_HANDS, 3, 1);

// ─── 2. one character, every engine ─────────────────────────────────────────────
{
  const r = buildSpriteExport(inp.hero);
  // generic
  const doc = JSON.parse(text(r, "generic/hand_hero.json"));
  const fr = doc.frames;
  const want = [...WALK_C, ...ATTACK_C];
  check(fr.length === 10 && want.every((h, i) => sameHand(fr[i].hand, h)) && !fr[8].hand && !fr[9].hand, `通用 JSON：每帧的 hand 对（走路第 1 帧 ${JSON.stringify(fr[0].hand)}，没挂点的 idle 没有 hand）`);
  check(/y down/.test(doc.meta.pixelSprite.handSpace) && !("grip" in doc.meta.pixelSprite), "通用 JSON：meta 里写明了挂点坐标的意思（帧像素，y 向下）");
  // Unity: pivot = feet (13, 0) on the 26×32 frame, 16 px per unit
  const walk = parseClip(text(r, "unity/hand_hero/hand_hero_walk_down.anim"));
  const ew = WALK_C.map(h => expectUnity(h, 26, 32, "bottom", 16));
  const bw = clipMatches(walk, ew, 8);
  check(!bw.length, `Unity walk：Hand 曲线对（第 1 帧位置 ${walk.position[0]}、角度 ${walk.euler[0][2]}；镜像帧 x 缩放 ${walk.scale[2][0]}；身后帧 z ${walk.position[3][2]}）${bw.join("；")}`);
  check(near(ew[0].x, -0.34375) && near(ew[0].y, 1) && ew[0].rz === -90, `Unity 换算：(7.5, 16) 像素 → (${ew[0].x}, ${ew[0].y}) 单位，顺时针 90° → z 角 -90`);
  const atk = parseClip(text(r, "unity/hand_hero/hand_hero_attack_right.anim"));
  const ba = clipMatches(atk, ATTACK_C.map(h => expectUnity(h, 26, 32, "bottom", 16)), 12);
  check(!ba.length, `Unity attack：Hand 曲线对（12 帧/秒，第 2 帧时间 ${atk.times[1]}）${ba.join("；")}`);
  const idle = text(r, "unity/hand_hero/hand_hero_idle_down.anim");
  check(/m_PositionCurves: \[\]/.test(idle) && !/path: 2270227889/.test(idle), "Unity idle（没挂点）：没有 Hand 曲线");
  check(/Hand/.test(text(r, "unity/hand_hero/README.txt")) && /0\.01/.test(text(r, "unity/hand_hero/README.txt")), "Unity README 写了怎么挂（子物体 Hand、z 的前后）");
  // Godot
  const gd = text(r, "godot/hand_hero/hand_hero_hand.gd");
  const rows = parseGdHands(gd);
  check(gdMatches(rows.walk_down, WALK_C) && gdMatches(rows.attack_right, ATTACK_C) && !rows.idle_down, `Godot：hand_hero_hand.gd 里的挂点对（walk 第 3 帧 ${JSON.stringify(rows.walk_down?.[2])}）`);
  const tscn = text(r, "godot/hand_hero/hand_hero.tscn");
  check(/load_steps=3/.test(tscn) && /\[ext_resource type="Script" path="res:\/\/pixel_assets\/hand_hero\/hand_hero_hand.gd" id="2_hand"\]/.test(tscn) && /\[node name="Hand" type="Node2D" parent="\."\]\nscript = ExtResource\("2_hand"\)/.test(tscn) && /offset = Vector2\(0, -16\)/.test(tscn), "Godot：场景里 AnimatedSprite2D 下面有 Hand 节点，挂着脚本");
  check(/show_behind_parent = h\[4\]/.test(gd) && /rotation_degrees = angle/.test(gd) && /if body\.centered:/.test(gd), "Godot 脚本：位置照顾 centered / offset，角度、翻转、前后都设");
  // Roblox
  const lua = text(r, "roblox/hand_hero/hand_hero_frames.lua");
  const lh = luaHands(lua);
  check(lh.length === 8 && want.slice(0, 8).every((h, i) => sameHand(lh[i], h)) && /\["idle_down"\] = \{[^}]*frames = \{ \{ 1, \d+, \d+ \}, \{ 1, \d+, \d+ \} \}/.test(lua), `Roblox 数据：每帧 hand = { x, y, angle, flip, behind }（${lh.length} 个，idle 没有）`);
  const player = text(r, "roblox/hand_hero/PixelSprite.lua");
  check(/function handle:Attach\(/.test(player) && /function PixelSprite\.play\(label: ImageLabel \| ImageButton, data: any, animName: string\): Handle/.test(player) && /function handle:Stop\(\)/.test(player), "Roblox 播放器：原来的 play / Stop 不变，多了 Attach / Detach");
}

// ─── 3. pivot center, 32 px per unit ────────────────────────────────────────────
{
  const r = buildSpriteExport(inp.heroCenter);
  const walk = parseClip(text(r, "unity/hand_hero_c/hand_hero_c_walk_down.anim"));
  const e = WALK_CC.map(h => expectUnity(h, 26, 32, "center", 32));
  const bad = clipMatches(walk, e, 8);
  check(!bad.length && near(e[0].y, (32 - 15 - 16) / 32), `轴心在中心、32 像素一单位：y 从中心量（第 1 帧 ${walk.position[0]}）${bad.join("；")}`);
  const tscn = text(r, "godot/hand_hero_c/hand_hero_c.tscn");
  check(/offset = Vector2\(0, 0\)/.test(tscn) && gdMatches(parseGdHands(text(r, "godot/hand_hero_c/hand_hero_c_hand.gd")).walk_down, WALK_CC), "轴心在中心：Godot 挂点也跟着换了位置");
}

// ─── 4. the weapon's own export ─────────────────────────────────────────────────
{
  const r = buildSpriteExport(inp.sword);
  const doc = JSON.parse(text(r, "generic/iron_sword.json"));
  check(doc.meta.pixelSprite.grip?.x === 3.5 && doc.meta.pixelSprite.grip?.y === 3 && /grip/.test(doc.meta.pixelSprite.gripSpace), `通用 JSON：meta 里有握点 ${JSON.stringify(doc.meta.pixelSprite.grip)}`);
  const meta = text(r, "unity/iron_sword/iron_sword.png.meta");
  check(/spriteMode: 1/.test(meta) && /\n  alignment: 9\n/.test(meta) && /spritePivot: \{x: 0\.21875, y: 0\.5\}/.test(meta), "Unity：武器图的轴心 = 握点（3.5/16 = 0.21875，1 - 3/6 = 0.5，从左下角量）");
  const tscn = text(r, "godot/iron_sword/iron_sword.tscn");
  check(/type="Sprite2D"/.test(tscn) && /centered = false\noffset = Vector2\(-3\.5, -3\)/.test(tscn), "Godot：武器场景 centered = false、offset = -握点");
  const png = fileOf(r, "roblox/iron_sword/iron_sword.png"), flip = fileOf(r, "roblox/iron_sword/iron_sword_flip.png");
  let mirrored = Boolean(png && flip) && flip.width === 16 && flip.height === 6;
  for (let y = 0; mirrored && y < 6; y++) for (let x = 0; x < 16; x++) for (let c = 0; c < 4; c++) if (png.rgba[(y * 16 + x) * 4 + c] !== flip.rgba[(y * 16 + 15 - x) * 4 + c]) mirrored = false;
  check(mirrored, "Roblox：多写了一张左右镜像的 iron_sword_flip.png");
  const wl = text(r, "roblox/iron_sword/iron_sword_weapon.lua");
  check(/size = \{ 16, 6 \}/.test(wl) && /grip = \{ 3\.5, 3 \}/.test(wl) && /flipImage = "rbxassetid:\/\/0"/.test(wl) && /x = 12\.5/.test(wl), "Roblox：iron_sword_weapon.lua 有图片编号的位置、大小、握点（镜像图里握点 x = 12.5）");
  check(!r.files.some(f => /PixelSprite|_hand\.gd/.test(f.path)), "武器自己不带播放器和挂点脚本");
}

// ─── 5. atlas ───────────────────────────────────────────────────────────────────
{
  const r = buildAtlasExport(inp.atlas);
  const doc = JSON.parse(text(r, "generic/hand_atlas.json"));
  const pa = Object.fromEntries(doc.meta.pixelAnimations.map(a => [a.name, a]));
  // no shared canvas in an atlas: frame coordinates stay as they are
  check(pa.Hero_walk_down.hands.every((h, i) => sameHand(h, WALK_HANDS[i])) && pa.Hero_attack_right.hands.every((h, i) => sameHand(h, ATTACK_HANDS[i])) && !pa.Hero_idle_down.hands, "合批通用 JSON：meta.pixelAnimations 里每段动画的 hands 对（idle 没有）");
  check(sameHand(doc.frames.Hero_walk_down_2.hand, WALK_HANDS[2]) && !doc.frames.Potion.hand && doc.meta.pixelGrips?.Sword?.x === 3.5 && /y down/.test(doc.meta.handSpace), "合批通用 JSON：小图上也有 hand，meta.pixelGrips 有剑的握点");
  check(!doc.frames.Sword_flip, "合批通用 JSON：镜像的剑只给 Roblox，不进通用大图");
  // Unity
  const walk = parseClip(text(r, "unity/hand_atlas/Hero_walk_down.anim"));
  const bw = clipMatches(walk, WALK_HANDS.map(h => expectUnity(h, 20, 30, "bottom", 16)), 8);
  check(!bw.length, `合批 Unity walk：按 20x30 小图自己的脚底量（第 1 帧 ${walk.position[0]}）${bw.join("；")}`);
  const ba = clipMatches(parseClip(text(r, "unity/hand_atlas/Hero_attack_right.anim")), ATTACK_HANDS.map(h => expectUnity(h, 26, 32, "bottom", 16)), 12);
  check(!ba.length, `合批 Unity attack 对 ${ba.join("；")}`);
  const meta = text(r, "unity/hand_atlas/hand_atlas.png.meta");
  check(/name: Sword\n(?:.*\n){6}      alignment: 9\n      pivot: \{x: 0\.21875, y: 0\.5\}/.test(meta) && /name: Potion\n(?:.*\n){6}      alignment: 0\n/.test(meta), "合批 Unity：剑这张小图的轴心 = 握点，药水还是中心");
  // Godot
  const rows = parseGdHands(text(r, "godot/hand_atlas/hand_atlas_hand.gd"));
  check(gdMatches(rows.Hero_walk_down, WALK_HANDS) && gdMatches(rows.Hero_attack_right, ATTACK_HANDS) && !rows.Hero_idle_down, "合批 Godot：hand_atlas_hand.gd 按动画名放了挂点");
  check(/centered = false\noffset = Vector2\(-3\.5, -3\)/.test(text(r, "godot/hand_atlas/weapons/Sword.tscn")) && /sprites\/Sword\.tres/.test(text(r, "godot/hand_atlas/weapons/Sword.tscn")), "合批 Godot：weapons/Sword.tscn 原点在握点");
  // Roblox: the pages also hold the mirrored sword
  const lua = text(r, "roblox/hand_atlas/hand_atlas_atlas.lua");
  const lh = luaHands(lua);
  check(lh.length === 8 && [...WALK_HANDS, ...ATTACK_HANDS].every((h, i) => sameHand(lh[i], h)), "合批 Roblox：动画表里的 hands 对");
  const sm = /\["Sword"\] = \{ (\d+), (\d+), (\d+), 16, 6 \}/.exec(lua), fm = /\["Sword_flip"\] = \{ (\d+), (\d+), (\d+), 16, 6 \}/.exec(lua);
  check(Boolean(sm && fm) && /\["Sword"\] = \{ grip = \{ 3\.5, 3 \}, flip = "Sword_flip" \}/.test(lua), "合批 Roblox：weapons 表有剑的握点和镜像图的名字");
  const pages = r.files.filter(f => f.path.startsWith("roblox/") && f.path.endsWith(".png"));
  let mirrored = Boolean(sm && fm);
  if (mirrored) {
    const pg = k => pages[+k - 1];
    const A = pg(sm[1]), B = pg(fm[1]);
    for (let y = 0; mirrored && y < 6; y++) for (let x = 0; x < 16; x++) for (let c = 0; c < 4; c++) if (A.rgba[((+sm[3] + y) * A.width + +sm[2] + x) * 4 + c] !== B.rgba[((+fm[3] + y) * B.width + +fm[2] + 15 - x) * 4 + c]) mirrored = false;
  }
  check(mirrored, "合批 Roblox：大图里的 Sword_flip 正好是剑的镜像");
  check(/function PixelAtlas\.weapon\(/.test(text(r, "roblox/hand_atlas/PixelAtlas.lua")) && /function handle:Attach\(/.test(text(r, "roblox/hand_atlas/PixelAtlas.lua")), "合批 Roblox 播放器：多了 Attach 和 PixelAtlas.weapon");
  const generic = r.files.filter(f => f.path.startsWith("generic/") && f.path.endsWith(".png"));
  check(generic.length === 1 && pages.length === 1, `合批：通用 ${generic.map(p => `${p.width}x${p.height}`)}，Roblox ${pages.map(p => `${p.width}x${p.height}`)}（多了镜像的剑）`);
}

// ─── 6. odd inputs ──────────────────────────────────────────────────────────────
{
  // too few / broken hand points: missing frames copy the one before
  const r = buildSpriteExport({ name: "x", exportName: "odd", animations: [{ name: "a", fps: 4, frames: strip(3, 10, 10), hands: [null, { x: "3", y: 4, angle: 450 }] }], options: { targets: ["generic"] } });
  const fr = JSON.parse(text(r, "generic/odd.json")).frames;
  check(fr.every(f => f.hand?.x === 3 && f.hand.y === 4 && f.hand.angle === 90), `挂点缺帧 / 乱数据：补成前一帧的，角度整理到 -180..180（${JSON.stringify(fr.map(f => f.hand))}）`);
  const r2 = buildSpriteExport({ name: "x", exportName: "odd2", animations: [{ name: "a", fps: 4, frames: strip(2, 10, 10), hands: [null, null] }], options: { targets: ["generic"] } });
  check(!JSON.parse(text(r2, "generic/odd2.json")).frames.some(f => "hand" in f), "一个挂点都没有：当成没挂点");
}

// ─── 7. server: saved hands and grips reach the exporter ───────────────────────
{
  const os = await import("node:os");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pp-handexp-"));
  process.env.PP_DATA_DIR = tmp;
  const { assetAnimations, assetGrip } = await import("../server.mjs");
  const { encodePng } = await import("../lib/png.mjs");
  const lib = path.join(tmp, "library", "a_test1");
  fs.mkdirSync(lib, { recursive: true });
  const st = strip(2, 10, 12), sw = new Uint8ClampedArray(20 * 12 * 4);
  st.forEach((f, k) => { for (let y = 0; y < 12; y++) sw.set(f.rgba.subarray(y * 40, y * 40 + 40), (y * 20 + k * 10) * 4); });
  fs.writeFileSync(path.join(lib, "anim_walk_down.png"), encodePng(20, 12, sw));
  const hands = [H(1, 2, 3), H(4, 5, 6, true, true)];
  const asset = { id: "a_test1", animations: [{ name: "walk_down", fps: 8, loop: true, file: "anim_walk_down.png", frameW: 10, frameH: 12, count: 2, hands }, { name: "idle", fps: 8, loop: true, file: "anim_walk_down.png", frameW: 10, frameH: 12, count: 2 }] };
  const an = assetAnimations(asset);
  check(an[0].hands === hands && !("hands" in an[1]) && an[0].frames.length === 2, "服务器：存下来的 hands 原样交给导出，没有的不加");
  const one = [{ frames: [{ w: 16, h: 6 }] }];
  check(JSON.stringify(assetGrip({ grip: { x: 2, y: 1 } }, one)) === '{"x":2,"y":1}' && JSON.stringify(assetGrip({ kind: "surv_handheld" }, one)) === '{"x":3.2,"y":3}' && assetGrip({ kind: "prop" }, one) === null, "服务器：设了握点用设的；武器类没设用默认（左 1/5、中间）；道具没有握点");
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log(fails ? `${fails} 项没过` : "全部通过");
process.exit(fails ? 1 : 0);
