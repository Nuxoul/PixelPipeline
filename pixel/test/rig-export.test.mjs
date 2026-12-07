// node pixel/test/rig-export.test.mjs — 骨骼动画的分层导出：每个引擎都按「身后层 → 武器 → 前手层」画
//   node pixel/test/rig-export.test.mjs --write-out <目录>   把测试用的导出写出来（给真引擎里的检查用）
//   node pixel/test/rig-export.test.mjs --print-plain        打印不分层素材的导出指纹（只在确实要改老格式时更新 PLAIN）
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { buildSpriteExport, cleanLayers } from "../shared/sprite-export.js";
import { buildAtlasExport } from "../shared/atlas.js";
import { weaponMatrix, normAngle } from "../shared/hands.js";
import { encodePng } from "../lib/png.mjs";

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "OK  " : "FAIL"} ${msg}`); if (!ok) fails++; };

// ─── pictures ──────────────────────────────────────────────────────────────────
// 24×32 frames: body (blue, head and legs) and the near arm (orange) ending in a hand (skin) that holds the weapon

const W = 24, H = 32;
const BLUE = [40, 60, 200, 255], DARK = [20, 24, 60, 255], ORANGE = [230, 130, 30, 255], SKIN = [250, 200, 160, 255];
const blank = (w = W, h = H) => ({ rgba: new Uint8ClampedArray(w * h * 4), w, h });
const box = (f, x0, y0, w, h, c) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) f.rgba.set(c, (y * f.w + x) * 4); return f; };
const over = (a, b) => { const f = { ...a, rgba: a.rgba.slice() }; for (let i = 0; i < f.rgba.length; i += 4) if (b.rgba[i + 3]) f.rgba.set(b.rgba.subarray(i, i + 4), i); return f; };
const mirror = f => { const o = blank(f.w, f.h); for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) o.rgba.set(f.rgba.subarray((y * f.w + x) * 4, (y * f.w + x) * 4 + 4), (y * f.w + f.w - 1 - x) * 4); return o; };
const same = (a, b) => a.length === b.length && Buffer.compare(Buffer.from(a.buffer, a.byteOffset, a.byteLength), Buffer.from(b.buffer, b.byteOffset, b.byteLength)) === 0;

/** frame k: { back, front, all, hand }; behind = the weapon is behind the whole body on this frame (weaponBehind) */
function rigFrame(k, behind = false, angle = -45) {
  const dy = k % 2, hx = 13 + (k % 3), hy = 17 + dy;
  const body = box(box(box(blank(), 8, 4 + dy, 8, 8, DARK), 7, 12 + dy, 10, 12, BLUE), 8 + (k % 2), 24 + dy, 3, 8 - dy, DARK);
  const arm = box(box(blank(), 10, 13 + dy, hx - 10, 4, ORANGE), hx - 1, hy - 1, 3, 3, SKIN);
  const all = over(body, arm);
  return { back: behind ? blank() : body, front: behind ? all : arm, all, hand: { x: hx + 0.5, y: hy + 0.5, angle, flip: false, behind } };
}
const rigAnim = (name, fps, loop, list) => ({ name, fps, loop, frames: list.map(f => f.all), hands: list.map(f => f.hand), layers: { back: list.map(f => f.back), front: list.map(f => f.front) } });
const flipped = f => ({ back: mirror(f.back), front: mirror(f.front), all: mirror(f.all), hand: { ...f.hand, x: W - f.hand.x, angle: normAngle(-f.hand.angle), flip: true } });

// the usual diagonal weapon icon, aim -45; hands of -45 / 45 / 135 turn it by 0 / 90 / 180: sharp pixels in every engine
const GRIP = { x: 2.5, y: 13.5 }, AIM = -45;
function blade() {
  const f = blank(16, 16);
  for (let k = 0; k < 15; k++) for (const d of [0, 1]) if (15 - k - d >= 0) f.rgba.set(k < 4 ? [120, 60, 20, 255] : d ? [170, 170, 190, 255] : [200, 200, 220, 255], ((15 - k - d) * 16 + k) * 4);
  f.rgba.set([255, 0, 0, 255], (1 * 16 + 14) * 4);
  return f;
}
const WALK = [0, 1, 2, 3].map(k => rigFrame(k)), SWING = [rigFrame(0), rigFrame(1, true, -135), rigFrame(2, false, 45), rigFrame(3, true, 135)];
const DIE = [rigFrame(0), { ...rigFrame(1), hand: { ...rigFrame(1).hand, hidden: true } }];
const PLAIN_WALK = [4, 5, 6].map(k => rigFrame(k, false, -135));

/** walk / attack / die from the skeleton, walk_left its mirror, walk_down still drawn frame by frame (no layers) */
const heroAnims = () => [
  { name: "walk_down", fps: 8, loop: true, frames: PLAIN_WALK.map(f => f.all), hands: PLAIN_WALK.map(f => f.hand) },
  rigAnim("walk_right", 10, true, WALK), rigAnim("walk_left", 10, true, WALK.map(flipped)),
  rigAnim("attack_right", 12, false, SWING), rigAnim("die_right", 8, false, DIE)
];
const plainAnims = () => heroAnims().map(({ layers, ...a }) => a);
const ALL_FRAMES = { walk_down: PLAIN_WALK, walk_right: WALK, walk_left: WALK.map(flipped), attack_right: SWING, die_right: DIE };
const bladeAnims = () => [{ name: "default", fps: 1, loop: false, frames: [blade()] }];
const slimeAnims = () => [{ name: "hop", fps: 6, loop: true, frames: [0, 1].map(k => box(blank(14, 10), 1, 2 + k, 12, 8 - k, [60, 200, 80, 255])) }];
const heroInput = (extra = {}) => ({ name: "骨骼骑士", exportName: "rig_hero", animations: heroAnims(), pivot: "bottom", options: {}, ...extra });
const bladeInput = () => ({ name: "斜刀", exportName: "rig_blade", animations: bladeAnims(), pivot: "center", grip: GRIP, aim: AIM, options: {} });
const atlasInput = (anims = heroAnims(), options = {}) => ({
  name: "rig atlas", options, items: [
    { asset: { id: "a1", name: "Hero", pivot: "bottom" }, animations: anims },
    { asset: { id: "a2", name: "Blade", pivot: "center", grip: GRIP, aim: AIM }, animations: bladeAnims() },
    { asset: { id: "a3", name: "Slime", pivot: "bottom" }, animations: slimeAnims() }
  ]
});

// ─── what is expected on screen ─────────────────────────────────────────────────

/** draw the weapon on a W×H picture by the 2D rule (nearest pixel) */
function drawWeapon(dst, hand, pic = blade()) {
  if (!hand || hand.hidden) return dst;
  const [a, b, c, d, e, f] = weaponMatrix(hand, GRIP, AIM), det = a * d - b * c, o = { ...dst, rgba: dst.rgba.slice() };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const px = x + 0.5 - e, py = y + 0.5 - f, u = Math.floor((d * px - c * py) / det + 1e-6), v = Math.floor((a * py - b * px) / det + 1e-6);
    if (u < 0 || v < 0 || u >= pic.w || v >= pic.h || !pic.rgba[(v * pic.w + u) * 4 + 3]) continue;
    o.rgba.set(pic.rgba.subarray((v * pic.w + u) * 4, (v * pic.w + u) * 4 + 4), (y * W + x) * 4);
  }
  return o;
}
/** the picture a frame must give: body, weapon, near arm (from the drawing itself, not from the layers) */
function expected(anim, i) {
  const f = ALL_FRAMES[anim][i];
  if (f.hand.behind) return over(drawWeapon(blank(), f.hand), f.all);
  if (anim === "walk_down") return drawWeapon(f.all, f.hand);   // no layers: the weapon is in front of everything
  return over(drawWeapon(f.back, f.hand), f.front);
}
/** pictures drawn one after the other; "weapon" = the weapon on the hand */
const compose = (list, hand) => list.reduce((s, p) => (p === "weapon" ? drawWeapon(s, hand) : p ? over(s, p) : s), blank());
const cut = (img, x, y, w = W, h = H) => { const f = blank(w, h); for (let yy = 0; yy < h; yy++) f.rgba.set(img.rgba.subarray(((y + yy) * img.width + x) * 4, ((y + yy) * img.width + x + w) * 4), yy * w * 4); return f; };

const text = (r, p) => { const f = r.files.find(x => x.path === p); if (!f) throw new Error(`没有 ${p}`); return f.text; };
const image = (r, p) => { const f = r.files.find(x => x.path === p && x.kind === "image"); if (!f) throw new Error(`没有图 ${p}`); return f; };

// ─── read each engine's files back and draw a frame the way that engine does ────

/** Unity: guid + fileID → the sprite's pixels, from the .meta files */
function unitySprites(r) {
  const map = new Map();
  for (const f of r.files.filter(x => x.path.startsWith("unity/") && x.path.endsWith(".png.meta"))) {
    const guid = /^guid: (\S+)$/m.exec(f.text)[1], img = image(r, f.path.slice(0, -5));
    for (const m of f.text.matchAll(/ name: (\S+)\n\s+rect:\n\s+serializedVersion: 2\n\s+x: (\d+)\n\s+y: (\d+)\n\s+width: (\d+)\n\s+height: (\d+)[\s\S]*?internalID: (\d+)/g)) {
      const [x, y, w, h] = [+m[2], +m[3], +m[4], +m[5]];
      map.set(`${guid}:${m[6]}`, { name: m[1], pic: cut(img, x, img.height - y - h, w, h) });
    }
  }
  return map;
}
/** a .anim → { body: [key], front: [key] | null, frontTimes, bodyTimes, active: 0 | 1 | null, handZ: [] } */
function unityClip(t) {
  const sec = (a, b) => t.slice(t.indexOf(a), t.indexOf(b, t.indexOf(a)));
  const curves = sec("  m_PPtrCurves:", "  m_SampleRate:").split("  - curve:\n").slice(1).map(c => ({
    path: (/\n    path: ?(\S*)\n/.exec(c) || [])[1], keys: [...c.matchAll(/value: \{fileID: (\d+), guid: (\S+), type: 3\}/g)].map(m => `${m[2]}:${m[1]}`), times: [...c.matchAll(/- time: (\S+)/g)].map(m => +m[1])
  }));
  const floats = sec("  m_FloatCurves:", "  m_PPtrCurves:").split("  - curve:\n").slice(1), act = floats.find(c => /attribute: m_IsActive\n    path: Front\n/.test(c));
  const body = curves.find(c => c.path === ""), front = curves.find(c => c.path === "Front");
  const mapping = [...sec("    pptrCurveMapping:", "  m_AnimationClipSettings:").matchAll(/\{fileID: (\d+), guid: ([0-9a-f]+),/g)].map(m => `${m[2]}:${m[1]}`);
  return {
    body: body.keys, front: front?.keys || null, synced: !front || JSON.stringify(front.times) === JSON.stringify(body.times), active: act ? +/value: (\d)/.exec(act)[1] : null,
    handZ: [...sec("  m_PositionCurves:", "  m_ScaleCurves:").matchAll(/value: \{x: [^,]+, y: [^,]+, z: ([^}]+)\}/g)].map(m => +m[1]),
    mapped: JSON.stringify(mapping) === JSON.stringify([...body.keys, ...(front?.keys || [])]), curves: curves.length
  };
}
/** Unity draws equal sorting orders from far (z +) to near (z −): body z 0, Hand z from the clip, Front z from the prefab */
function unityPicture(sprites, clip, i, hand, frontZ) {
  const list = [[0, sprites.get(clip.body[i]).pic], [clip.handZ[i] ?? 0, "weapon"], ...(clip.front && clip.active !== 0 ? [[frontZ, sprites.get(clip.front[i]).pic]] : [])];
  return compose(list.sort((a, b) => b[0] - a[0]).map(x => x[1]), hand);
}
/** Godot: a SpriteFrames .tres → { anim: [pixels] } */
function godotFrames(r, p) {
  const t = text(r, p), dir = p.split("/").slice(0, 2).join("/");
  const tex = new Map([...t.matchAll(/\[ext_resource type="Texture2D" path="res:\/\/pixel_assets\/[^/]+\/([^"]+)" id="([^"]+)"\]/g)].map(m => [m[2], image(r, `${dir}/${m[1]}`)]));
  const sub = new Map([...t.matchAll(/id="(AtlasTexture_\d+)"\]\natlas = ExtResource\("([^"]+)"\)\nregion = Rect2\((\d+), (\d+), (\d+), (\d+)\)/g)].map(m => [m[1], cut(tex.get(m[2]), +m[3], +m[4], +m[5], +m[6])]));
  if (+/load_steps=(\d+)/.exec(t)[1] !== tex.size + sub.size + 1) throw new Error(`${p} load_steps`);
  return Object.fromEntries([...t.matchAll(/"frames": \[([\s\S]*?)\],\n"loop": \w+,\n"name": &"([^"]+)"/g)].map(m => [m[2], [...m[1].matchAll(/SubResource\("([^"]+)"\)/g)].map(x => sub.get(x[1]))]));
}
/** Godot draws show_behind_parent children, the node, then its other children in order */
const godotPicture = (back, front, anim, i, hand) => compose(hand?.behind ? ["weapon", back[anim][i], front[anim]?.[i]] : [back[anim][i], "weapon", front[anim]?.[i]], hand);
/** Roblox tables are plain enough to read as text */
const lnum = s => s.split(",").map(Number);

const names = Object.keys(ALL_FRAMES);
/** pic(anim, i, frame) for every frame vs. what is expected → the list of wrong frames */
const wrong = pic => names.flatMap(a => ALL_FRAMES[a].map((f, i) => (same(pic(a, i, f).rgba, expected(a, i).rgba) ? null : `${a}#${i}`)).filter(Boolean));
const total = names.reduce((s, a) => s + ALL_FRAMES[a].length, 0);

// ─── plain assets: fingerprints of what git HEAD (d61f9ea, before layers) exports ───────────────────────────────
const digest = files => { const h = crypto.createHash("sha1"); for (const f of files) { h.update(`${f.path}|${f.kind}|${f.width || 0}x${f.height || 0}|`); h.update(f.kind === "image" ? Buffer.from(f.rgba.buffer, f.rgba.byteOffset, f.rgba.byteLength) : f.text); } return `${files.length}:${h.digest("hex")}`; };
const plainDigests = (S = buildSpriteExport, A = buildAtlasExport) => ({
  hero: digest(S({ ...heroInput(), animations: plainAnims() }).files),
  hero_center: digest(S({ ...heroInput(), animations: plainAnims(), pivot: "center", options: { padding: 0, scale: 1, unity: { pixelsPerUnit: 32 }, roblox: { maxTexture: 256 } } }).files),
  slime: digest(S({ name: "slime", exportName: "slime", animations: slimeAnims(), pivot: "bottom", options: {} }).files),
  blade: digest(S(bladeInput()).files),
  atlas: digest(A(atlasInput(plainAnims())).files),
  atlas_first: digest(A(atlasInput(plainAnims(), { frames: "first", maxSize: 2048 })).files),
  atlas_noweapon: digest(A({ name: "no weapon", items: [{ asset: { id: "a3", name: "Slime", pivot: "bottom" }, animations: slimeAnims() }], options: { pow2: false } }).files)
});
const PLAIN = {
  hero: "42:02878616f06b426f84159040065584931b01aad0",
  hero_center: "41:9ca3223957e111eb0ae8779f3f09f4a1f9206d5b",
  slime: "18:55890169f910047d9318545edd746496a5c96ca8",
  blade: "16:d5abd4c59d48eb3c077d539b8211653ada62071a",
  atlas: "48:64b1b558f118bbcd589a5f99cde6f90e9438f689",
  atlas_first: "21:b3597d1cec9f05464773c010cb346a6c7c2cd35c",
  atlas_noweapon: "16:b47383eb34cd39318576a6eca9034c105f6c26d8"
};

const arg = k => process.argv.indexOf(k);
if (arg("--print-plain") > 0) {
  // optional folder with the shared/ files to use (e.g. an older version)
  const dir = process.argv[arg("--print-plain") + 1], url = f => new URL(`file://${path.resolve(dir, f)}`);
  const d = dir ? plainDigests((await import(url("sprite-export.js"))).buildSpriteExport, (await import(url("atlas.js"))).buildAtlasExport) : plainDigests();
  console.log(JSON.stringify(d, null, 2));
  process.exit(0);
}
if (arg("--write-out") > 0) {
  const dir = path.resolve(process.argv[arg("--write-out") + 1]);
  const sets = { hero: buildSpriteExport(heroInput()), blade: buildSpriteExport(bladeInput()), atlas: buildAtlasExport(atlasInput()) };
  for (const k of [...Object.keys(sets), "expected"]) fs.rmSync(path.join(dir, k), { recursive: true, force: true });
  const write = (p, data) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, data); };
  for (const [k, r] of Object.entries(sets)) for (const f of r.files) write(path.join(dir, k, f.path), f.kind === "image" ? encodePng(f.width, f.height, f.rgba) : f.text);
  for (const a of names) ALL_FRAMES[a].forEach((_, i) => write(path.join(dir, "expected", `${a}_${i}.png`), encodePng(W, H, expected(a, i).rgba)));
  write(path.join(dir, "rig.json"), JSON.stringify({ size: [W, H], grip: GRIP, aim: AIM, anims: heroAnims().map(a => ({ name: a.name, fps: a.fps, loop: a.loop, layered: Boolean(a.layers), hands: a.hands })) }, null, 1));
  console.log(`写到了 ${dir}`);
  process.exit(0);
}

// ─── 0. the expected pictures really test the order ─────────────────────────────
{
  const px = (f, x, y) => [...f.rgba.subarray((Math.floor(y) * W + Math.floor(x)) * 4, (Math.floor(y) * W + Math.floor(x)) * 4 + 4)].join();
  const w0 = expected("walk_right", 0), h0 = WALK[0].hand, b1 = expected("attack_right", 1), flat = drawWeapon(WALK[0].all, h0);
  check(px(w0, h0.x, h0.y) === SKIN.join() && px(flat, h0.x, h0.y) !== SKIN.join(), "标准画面：手盖在剑柄上（不分层的画法剑会盖住手）");
  check(same(b1.rgba, over(drawWeapon(blank(), SWING[1].hand), SWING[1].all).rgba) && !same(b1.rgba, drawWeapon(SWING[1].all, SWING[1].hand).rgba), "标准画面：剑在身后的帧，整个身体盖在剑上面");
}

// ─── 1. plain assets export byte-identical to before ────────────────────────────
{
  const have = plainDigests(), bad = Object.keys(have).filter(k => have[k] !== PLAIN[k]);
  check(!bad.length, `不分层的素材（带挂点的人物、武器、合批）和以前导出的一字不差：${Object.keys(have).length} 组、${Object.values(have).reduce((s, v) => s + +v.split(":")[0], 0)} 个文件${bad.length ? "，不一样的：" + bad.join("、") : ""}`);
}

// ─── 2. one character, every engine ─────────────────────────────────────────────
{
  const r = buildSpriteExport(heroInput());
  check(r.summary.layerAnimations === 4 && !r.summary.warnings, "导出结果：4 段动画分了层，没有提示");
  // generic
  const doc = JSON.parse(text(r, "generic/rig_hero.json")), ps = doc.meta.pixelSprite, tag = Object.fromEntries(doc.meta.frameTags.map(t => [t.name, t.from]));
  const sheets = { all: image(r, "generic/rig_hero.png"), back: image(r, `generic/${ps.layers.back}`), front: image(r, `generic/${ps.layers.front}`) };
  const at = (L, a, i) => { const f = doc.frames[tag[a] + i].frame; return cut(sheets[L], f.x, f.y); };
  let bad = wrong((a, i) => { const h = doc.frames[tag[a] + i].hand; return compose(h.behind ? ["weapon", at("back", a, i), at("front", a, i)] : ps.layers.order.map(L => (L === "weapon" ? L : at(L, a, i))), h); });
  check(!bad.length, `通用：照 JSON 里写的顺序画 ${total} 帧，和标准画面一个像素不差${bad.join("、")}`);
  check(names.every(a => ALL_FRAMES[a].every((f, i) => same(at("all", a, i).rgba, f.all.rgba))), "通用：rig_hero.png 还是完整的一张");
  check(JSON.stringify(ps.animations.map(a => a.layers === true)) === "[false,true,true,true,true]" && /back, then the weapon/.test(ps.layers.layerSpace), "通用：写明了哪几段分了层、怎么画");
  // Unity
  const sp = unitySprites(r), prefab = text(r, "unity/rig_hero/rig_hero_body.prefab"), frontZ = +/m_Name: Front\n[\s\S]*?m_LocalPosition: \{x: 0, y: 0, z: (\S+)\}/.exec(prefab)[1];
  const clips = Object.fromEntries(names.map(a => [a, unityClip(text(r, `unity/rig_hero/rig_hero_${a}.anim`))]));
  bad = wrong((a, i, f) => unityPicture(sp, clips[a], i, f.hand, frontZ));
  check(!bad.length && frontZ === -0.02, `Unity：按 .anim 和 .meta 里的图、Hand / Front 的 z（${frontZ}）画 ${total} 帧，都对${bad.join("、")}`);
  check(names.every(a => clips[a].synced && clips[a].mapped && clips[a].active === (a === "walk_down" ? 0 : 1) && clips[a].curves === (a === "walk_down" ? 1 : 2)), "Unity：前手层和身体同一时刻换图；没分层的 walk_down 把 Front 关掉，分层的打开");
  const refs = [...prefab.matchAll(/m_Sprite: \{fileID: (\d+), guid: (\S+), type: 3\}/g)].map(m => sp.get(`${m[2]}:${m[1]}`)), ids = [...prefab.matchAll(/^--- !u!\d+ &(\d+)$/gm)].map(m => m[1]);
  check(refs.length === 2 && same(over(refs[0].pic, refs[1].pic).rgba, WALK[0].all.rgba) && new Set(ids).size === 8 && [...prefab.matchAll(/fileID: (\d{6,})\}/g)].every(m => ids.includes(m[1]) || +m[1] < 1e9), "Unity：rig_hero_body.prefab 里身体 / Hand / Front 都有，没放动画时也是完整的第一帧");
  check(/rig_hero_body\.prefab/.test(text(r, "unity/rig_hero/README.txt")) && /walk_down）会把 Front 关掉/.test(text(r, "unity/rig_hero/README.txt")), "Unity README：讲了 prefab、Front、没分层的动画");
  // Godot
  const gb = godotFrames(r, "godot/rig_hero/rig_hero_back_frames.tres"), gf = godotFrames(r, "godot/rig_hero/rig_hero_front_frames.tres"), tscn = text(r, "godot/rig_hero/rig_hero.tscn");
  bad = wrong((a, i, f) => godotPicture(gb, gf, a, i, f.hand));
  check(!bad.length && !gf.walk_down, `Godot：照节点顺序画 ${total} 帧都对；Front 里没有不分层的 walk_down${bad.join("、")}`);
  const order = [...tscn.matchAll(/\[node name="([^"]+)"/g)].map(m => m[1]).join(">");
  check(order === "rig_hero>Hand>Front" && /load_steps=5/.test(tscn) && /_back_frames\.tres" id="1_frames"/.test(tscn) && /\[node name="Front"[^\]]*\]\nvisible = false\n/.test(tscn) && /offset = Vector2\(0, -16\)\nscript = ExtResource\("4_front"\)/.test(tscn), `Godot：场景节点顺序 ${order}；第一段动画没分层，编辑器里 Front 先藏着`);
  const full = godotFrames(r, "godot/rig_hero/rig_hero_frames.tres");
  check(names.every(a => ALL_FRAMES[a].every((f, i) => same(full[a][i].rgba, f.all.rgba))), "Godot：rig_hero_frames.tres 还是完整的一张");
  // Roblox
  const lua = text(r, "roblox/rig_hero/rig_hero_frames.lua"), page = image(r, "roblox/rig_hero/rig_hero.png"), data = {};
  for (const m of lua.matchAll(/\["(\w+)"\] = \{\n[^\n]*\n[^\n]*\n\t\t\tframes = \{ (.*) \}, --/g)) data[m[1]] = [...m[2].matchAll(/\{ (\d+, \d+, \d+)(?:, front = \{ (\d+, \d+, \d+) \})?, hand/g)].map(x => ({ body: lnum(x[1]), front: x[2] ? lnum(x[2]) : null }));
  bad = wrong((a, i, f) => {
    const d = data[a][i], list = [[0, cut(page, d.body[1], d.body[2])], [f.hand.behind ? -1 : 1, "weapon"], ...(d.front ? [[2, cut(page, d.front[1], d.front[2])]] : [])];
    return compose(list.sort((x, y) => x[0] - y[0]).map(x => x[1]), f.hand);
  });
  const player = text(r, "roblox/rig_hero/PixelSprite.lua");
  check(!bad.length && data.walk_down.every(d => !d.front), `Roblox：按 ZIndex（身体 0、武器 ±1、前手 +2）画 ${total} 帧都对${bad.join("、")}`);
  check(/placeFront\(label, data\.sheets\[fr\[1\]\]/.test(player) && /placeFront\(label, nil, 0, 0, 0, 0\)/.test(player) && /function handle:Attach/.test(player), "Roblox 播放器：分层的帧放前手层，没分层的帧把它藏起来");
}

// ─── 3. atlas ───────────────────────────────────────────────────────────────────
{
  const r = buildAtlasExport(atlasInput());
  check(r.summary.layerAnimations === 4 && !r.summary.warnings, "合批结果：4 段动画分了层，没有提示");
  // generic
  const doc = JSON.parse(text(r, "generic/rig_atlas.json")), page = image(r, "generic/rig_atlas.png"), pa = Object.fromEntries(doc.meta.pixelAnimations.map(a => [a.name, a]));
  const pic = n => { const f = doc.frames[n].frame; return cut(page, f.x, f.y, f.w, f.h); };
  let bad = wrong((a, i, f) => { const A = pa[`Hero_${a}`], p = { back: A.layers ? A.layers.back[i] : A.frames[i], front: A.layers?.front[i] }; return compose(f.hand.behind ? ["weapon", pic(p.back), p.front && pic(p.front)] : doc.meta.layerOrder.map(L => (L === "weapon" ? L : p[L] && pic(p[L]))), A.hands[i]); });
  check(!bad.length && doc.frames.Hero_walk_right_1.layers.front === "Hero_walk_right_1_front" && !doc.frames.Hero_walk_down_0.layers && same(pic("Hero_walk_right_1").rgba, WALK[1].all.rgba), `合批通用：照 JSON 的层画 ${total} 帧都对，完整的那张也在${bad.join("、")}`);
  // Unity
  const sp = unitySprites(r), clips = Object.fromEntries(names.map(a => [a, unityClip(text(r, `unity/rig_atlas/Hero_${a}.anim`))]));
  bad = wrong((a, i, f) => unityPicture(sp, clips[a], i, f.hand, -0.02));
  check(!bad.length && names.every(a => clips[a].synced && clips[a].mapped && clips[a].active === (a === "walk_down" ? 0 : 1)), `合批 Unity：${total} 帧都对，walk_down 关掉 Front${bad.join("、")}`);
  check(!/Front/.test(text(r, "unity/rig_atlas/Slime_hop.anim")) && /m_Name: Hero\n/.test(text(r, "unity/rig_atlas/bodies/Hero.prefab")) && !r.files.some(f => /bodies\/Slime/.test(f.path)), "合批 Unity：bodies/Hero.prefab 搭好了；同一批里别的素材（史莱姆）不带 Front");
  // Godot
  const gb = godotFrames(r, "godot/rig_atlas/bodies/Hero_back.tres"), gf = godotFrames(r, "godot/rig_atlas/bodies/Hero_front.tres"), tscn = text(r, "godot/rig_atlas/bodies/Hero.tscn");
  bad = wrong((a, i, f) => godotPicture(gb, gf, `Hero_${a}`, i, f.hand));
  check(!bad.length && [...tscn.matchAll(/\[node name="([^"]+)"/g)].map(m => m[1]).join(">") === "Hero>Hand>Front" && !gf.Hero_walk_down && !gb.Slime_hop, `合批 Godot：bodies/Hero.tscn 画 ${total} 帧都对${bad.join("、")}`);
  // Roblox
  const lua = text(r, "roblox/rig_atlas/rig_atlas_atlas.lua"), rp = image(r, "roblox/rig_atlas/rig_atlas.png");
  const rects = new Map([...lua.matchAll(/\["(\w+)"\] = \{ (\d+, \d+, \d+, \d+, \d+) \}/g)].map(m => [m[1], lnum(m[2])])), fronts = new Map([...lua.matchAll(/\["(\w+)"\] = "(\w+)",/g)].map(m => [m[1], m[2]]));
  const rpic = n => { const s = rects.get(n); return cut(rp, s[1], s[2], s[3], s[4]); };
  bad = wrong((a, i, f) => { const n = `Hero_${a}_${i}`, fr = fronts.get(n); return compose([...(f.hand.behind ? ["weapon", rpic(n)] : [rpic(n), "weapon"]), fr && rpic(fr)], f.hand); });
  check(!bad.length && !fronts.has("Hero_walk_down_0") && !rects.has("Hero_walk_right_0_back") && rects.has("Blade_flip"), `合批 Roblox：${total} 帧都对，大图里分层的帧只放两层（不多占一张完整的）${bad.join("、")}`);
  check(/data\.fronts and data\.fronts\[name\]/.test(text(r, "roblox/rig_atlas/PixelAtlas.lua")), "合批 Roblox 播放器：show 按 fronts 放前手层，没有就藏起来");
  // only Roblox; several pages; first frames only
  const one = buildAtlasExport(atlasInput(heroAnims(), { targets: ["roblox"] }));
  check(text(one, "roblox/rig_atlas/rig_atlas_atlas.lua") === lua, "合批只选 Roblox：数据一样");
  const many = buildAtlasExport(atlasInput(Array.from({ length: 12 }, (_, k) => heroAnims().map(a => ({ ...a, name: `${a.name}${k}` }))).flat(), { maxSize: 256 }));
  const ms = unitySprites(many), mc = unityClip(text(many, "unity/rig_atlas/Hero_attack_right7.anim"));
  check(many.summary.pages.length > 1 && SWING.every((f, i) => same(unityPicture(ms, mc, i, f.hand, -0.02).rgba, expected("attack_right", i).rgba)) && SWING.every((f, i) => same(godotPicture(godotFrames(many, "godot/rig_atlas/bodies/Hero_back.tres"), godotFrames(many, "godot/rig_atlas/bodies/Hero_front.tres"), "Hero_attack_right7", i, f.hand).rgba, expected("attack_right", i).rgba)), `合批分成 ${many.summary.pages.length} 张大图：两层落在不同的大图上也对`);
  const first = buildAtlasExport(atlasInput(heroAnims(), { frames: "first", maxSize: 2048 }));
  check(digest(first.files) === PLAIN.atlas_first, "合批「只要第一帧」：只放完整的图，和不分层的一样");
}

// ─── 4. odd cases ───────────────────────────────────────────────────────────────
{
  // layers that don't fit → exactly the plain export, and a line that says so
  const broken = { "少一帧": a => ({ back: a.layers.back.slice(1), front: a.layers.front }), "大小不一样": a => ({ back: a.layers.back, front: a.layers.front.map(() => blank(10, 10)) }), "缺前手层": a => ({ back: a.layers.back }), "乱数据": () => "x" };
  for (const [k, f] of Object.entries(broken)) {
    const anims = heroAnims().map(a => (a.layers ? { ...a, layers: f(a) } : a));
    const s = buildSpriteExport({ ...heroInput(), animations: anims }), t = buildAtlasExport(atlasInput(anims));
    check(digest(s.files) === PLAIN.hero && digest(t.files) === PLAIN.atlas && s.summary.warnings?.length === 4 && t.summary.warnings?.length === 4 && /walk_right/.test(s.summary.warnings[0]), `层的图${k}：按不分层导出（和以前一字不差），并提示「${s.summary.warnings?.[0].slice(0, 40)}…」`);
  }
  // no hand points at all (nothing to hold): still both layers, no Hand
  const bare = buildSpriteExport({ ...heroInput(), animations: [(({ hands, ...a }) => a)(heroAnims()[1])] });
  const tscn = text(bare, "godot/rig_hero/rig_hero.tscn"), clip = unityClip(text(bare, "unity/rig_hero/rig_hero_walk_right.anim")), sp = unitySprites(bare);
  check(!/name="Hand"/.test(tscn) && /name="Front"/.test(tscn) && /load_steps=4/.test(tscn) && !/visible = false/.test(tscn) && clip.active === null && WALK.every((f, i) => same(unityPicture(sp, clip, i, null, -0.02).rgba, f.all.rgba)), "没有挂点、不拿武器：两层叠起来就是完整的人；全部分层时不用开关 Front");
  // different sizes on one shared canvas: layers move with their frames
  const small = (() => { const b = box(blank(12, 20), 2, 2, 8, 18, BLUE), f = box(blank(12, 20), 5, 8, 4, 3, SKIN); return { name: "tiny", fps: 4, loop: true, frames: [over(b, f)], layers: { back: [b], front: [f] } }; })();
  const mix = buildSpriteExport({ ...heroInput(), animations: [heroAnims()[1], small], options: { targets: ["godot"] } });
  const mb = godotFrames(mix, "godot/rig_hero/rig_hero_back_frames.tres").tiny[0], mf = godotFrames(mix, "godot/rig_hero/rig_hero_front_frames.tres").tiny[0], ma = godotFrames(mix, "godot/rig_hero/rig_hero_frames.tres").tiny[0];
  check(same(over(mb, mf).rgba, ma.rgba) && mf.rgba[((12 + 8) * W + 6 + 5) * 4 + 3] === 255, "几段动画大小不一样：两层和完整的一张一起挪到共用的画布上");
  check(cleanLayers(null, [blank()]) === null && cleanLayers({ back: [], front: [] }, []) === null, "没有层 / 没有帧：当成不分层");
}

// ─── 5. server: asset.json + layer strips on disk → both exports ────────────────
{
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pp-rigexp-"));
  process.env.PP_DATA_DIR = tmp;
  const { createServer, assetAnimations } = await import("../server.mjs");
  const id = "a20261207_0000aaaa", lib = path.join(tmp, "library", id);
  fs.mkdirSync(lib, { recursive: true });
  const strip = list => { const o = blank(W * list.length, H); list.forEach((f, k) => { for (let y = 0; y < H; y++) o.rgba.set(f.rgba.subarray(y * W * 4, (y + 1) * W * 4), (y * o.w + k * W) * 4); }); return encodePng(o.w, o.h, o.rgba); };
  const entry = a => ({ name: a.name, fps: a.fps, loop: a.loop, file: `anim_${a.name}.png`, frameW: W, frameH: H, count: a.frames.length, hands: a.hands, ...(a.layers ? { layers: { back: `anim_${a.name}_back.png`, front: `anim_${a.name}_front.png` } } : {}) });
  for (const a of heroAnims()) {
    fs.writeFileSync(path.join(lib, `anim_${a.name}.png`), strip(a.frames));
    for (const L of a.layers ? ["back", "front"] : []) fs.writeFileSync(path.join(lib, `anim_${a.name}_${L}.png`), strip(a.layers[L]));
  }
  fs.writeFileSync(path.join(lib, "v1.png"), strip([WALK[0].all]));
  const save = anims => { const a = { id, name: "Hero", kind: "character", pivot: "bottom", current: 1, versions: [{ v: 1, file: "v1.png", w: W, h: H }], animations: anims, createdAt: "2026-12-07T00:00:00Z", updatedAt: "2026-12-07T00:00:00Z" }; fs.writeFileSync(path.join(lib, "asset.json"), JSON.stringify(a)); return a; };
  const asset = save(heroAnims().map(entry));
  const an = assetAnimations(asset);
  check(!("layers" in an[0]) && !("layersError" in an[0]) && an.slice(1).every((a, k) => ["back", "front"].every(L => a.layers[L].every((f, i) => same(f.rgba, heroAnims()[k + 1].layers[L][i].rgba)))), "服务器：读出来的两层和存的一样，没分层的动画不加");
  const server = createServer();
  await new Promise(ok => server.listen(0, "127.0.0.1", ok));
  const post = async (p, body) => { const r = await fetch(`http://127.0.0.1:${server.address().port}${p}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); return r.json(); };
  const exp = () => post(`/api/assets/${id}/export`, { options: { exportName: "rig_hero" } }), atl = () => post("/api/atlas", { assetIds: [id], options: { name: "rig" } });
  const readText = (r, f) => fs.readFileSync(path.join(r.outDir, f), "utf8");
  let s = await exp(), t = await atl();
  const want = text(buildSpriteExport({ ...heroInput(), name: "Hero" }), "unity/rig_hero/rig_hero_attack_right.anim");
  check(s.ok && s.summary.layerAnimations === 4 && !s.summary.warnings && readText(s, "unity/rig_hero/rig_hero_attack_right.anim") === want && s.files.includes("roblox/rig_hero/PixelSprite.lua"), `服务器导出（单个素材）：分层的文件都写出来了（${s.files?.length} 个）${s.error || ""}`);
  check(t.ok && t.summary.layerAnimations === 4 && !t.summary.warnings && t.files.includes("godot/rig/bodies/Hero.tscn") && /fronts = \{/.test(readText(t, "roblox/rig/rig_atlas.lua")), `服务器合批：分层的文件都写出来了（${t.files?.length} 个）${t.error || ""}`);
  // files gone / broken / another size / a path outside the asset folder
  fs.rmSync(path.join(lib, "anim_walk_right_front.png"));
  fs.writeFileSync(path.join(lib, "anim_walk_left_back.png"), strip([WALK[0].back]));
  fs.writeFileSync(path.join(lib, "anim_attack_right_front.png"), Buffer.from("not a picture"));
  save(heroAnims().map(entry).map(a => (a.name === "die_right" ? { ...a, layers: { back: "../../x.png", front: "anim_die_right_front.png" } } : a)));
  s = await exp(); t = await atl();
  const plain = buildSpriteExport({ ...heroInput(), name: "Hero", animations: plainAnims() });
  const w = s.summary?.warnings || [];
  check(s.ok && w.length === 4 && /walk_right」：前手层的图找不到了/.test(w[0]) && /walk_left」：身后层的图是 24×32，动画是 96×32/.test(w[1]) && /attack_right」：前手层的图打不开/.test(w[2]) && /die_right」：身后层的图找不到了/.test(w[3]), `层的图丢了 / 大小不对 / 坏了：不报错，4 条提示${s.error || ""}`);
  check(s.files.length === plain.files.length && plain.files.filter(f => f.kind === "text").every(f => readText(s, f.path) === f.text), "这时导出的就是不分层的那一份，上次分层的文件也清掉了");
  check(t.ok && t.summary.warnings?.length === 4 && !t.files.some(f => /bodies\//.test(f)), "合批同样：提示，不分层");
  await new Promise(ok => server.close(ok));
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log(fails ? `${fails} 项没过` : "全部通过");
process.exit(fails ? 1 : 0);
