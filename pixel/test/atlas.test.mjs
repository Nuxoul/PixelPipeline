// node pixel/test/atlas.test.mjs — 合批：packPages 拼图 + buildAtlasExport 各引擎的切图数据
import { packPages, buildAtlasExport } from "../shared/atlas.js";

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "OK  " : "FAIL"} ${msg}`); if (!ok) fails++; };
function rng(seed) { return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296); }
const isPow2 = v => v > 0 && (v & (v - 1)) === 0;

// ─── packPages ────────────────────────────────────────────────────────────────

/** pages → problems (overlap, outside the page, gap smaller than padding, missing / duplicate index) */
function layoutProblems(rects, pages, padding, maxSize) {
  const bad = [];
  const seen = new Map();
  pages.forEach((p, k) => {
    if (p.w > maxSize || p.h > maxSize) bad.push(`第 ${k + 1} 页 ${p.w}x${p.h} 超过 ${maxSize}`);
    const boxes = [];
    for (const it of p.items) {
      seen.set(it.index, (seen.get(it.index) || 0) + 1);
      const r = rects[it.index], sw = r.w - padding, sh = r.h - padding;
      // the sprite itself, with `padding` free on every side (page edge included)
      if (it.x < padding || it.y < padding || it.x + sw + padding > p.w || it.y + sh + padding > p.h) bad.push(`#${it.index} (${it.x},${it.y} ${sw}x${sh}) 贴边或出了第 ${k + 1} 页 ${p.w}x${p.h}`);
      boxes.push({ i: it.index, x: it.x, y: it.y, w: sw, h: sh });
    }
    for (let a = 0; a < boxes.length; a++) for (let b = a + 1; b < boxes.length; b++) {
      const A = boxes[a], B = boxes[b];
      // grow A by padding on all sides: must not touch B
      const touch = A.x - padding < B.x + B.w && B.x < A.x + A.w + padding && A.y - padding < B.y + B.h && B.y < A.y + A.h + padding;
      if (touch) bad.push(`#${A.i} 和 #${B.i} 挨得太近或重叠`);
    }
  });
  rects.forEach((_, i) => { const n = seen.get(i) || 0; if (n !== 1) bad.push(`#${i} 出现了 ${n} 次`); });
  return bad;
}

function randomRects(n, seed, min, max) {
  const r = rng(seed);
  return Array.from({ length: n }, () => ({ w: min + Math.floor(r() * (max - min + 1)), h: min + Math.floor(r() * (max - min + 1)) }));
}
const withPad = (list, p) => list.map(r => ({ w: r.w + p, h: r.h + p }));

// 1. random sets, every combination of padding / pow2 / max size
for (const [seed, n, min, max] of [[1, 40, 4, 40], [2, 120, 8, 24], [3, 25, 16, 96]]) {
  for (const padding of [0, 1, 3]) for (const pow2 of [true, false]) for (const maxSize of [256, 1024]) {
    const rects = withPad(randomRects(n, seed, min, max), padding);
    let pages, err = null;
    try { pages = packPages(rects, { maxSize, pow2, padding }); } catch (e) { err = e; }
    if (err) { check(false, `随机 ${n} 张 seed=${seed} pad=${padding} pow2=${pow2} max=${maxSize}：报错 ${err.message}`); continue; }
    const bad = layoutProblems(rects, pages, padding, maxSize);
    const pow2ok = !pow2 || pages.every(p => isPow2(p.w) && isPow2(p.h));
    check(!bad.length && pow2ok, `随机 ${n} 张 seed=${seed} pad=${padding} pow2=${pow2} max=${maxSize} → ${pages.length} 页 ${pages.map(p => `${p.w}x${p.h}`).join(",")}${bad.length ? "：" + bad.slice(0, 3).join("；") : ""}${pow2ok ? "" : "：边长不是 2 的次方"}`);
  }
}

// 2. exact gap: 4 squares of 16, padding 1 → neighbours exactly 1 px apart, 1 px from the page edge
{
  const rects = withPad([{ w: 16, h: 16 }, { w: 16, h: 16 }, { w: 16, h: 16 }, { w: 16, h: 16 }], 1);
  const pages = packPages(rects, { maxSize: 1024, pow2: true, padding: 1 });
  const its = pages[0].items;
  const xs = [...new Set(its.map(i => i.x))].sort((a, b) => a - b), ys = [...new Set(its.map(i => i.y))].sort((a, b) => a - b);
  const gapsX = xs.slice(1).map((x, k) => x - (xs[k] + 16)), gapsY = ys.slice(1).map((y, k) => y - (ys[k] + 16));
  check(pages.length === 1 && Math.min(...its.map(i => i.x)) === 1 && Math.min(...its.map(i => i.y)) === 1 && [...gapsX, ...gapsY].every(g => g === 1),
    `4 张 16x16、空隙 1：离边 1，相邻正好隔 1（页 ${pages[0].w}x${pages[0].h}，x=${xs} y=${ys}）`);
}

// 3. padding 0: sprites may touch, still no overlap
{
  const rects = [{ w: 8, h: 8 }, { w: 8, h: 8 }, { w: 8, h: 8 }, { w: 8, h: 8 }];
  const pages = packPages(rects, { maxSize: 256, pow2: true, padding: 0 });
  check(pages.length === 1 && pages[0].w * pages[0].h === 256 && !layoutProblems(rects, pages, 0, 256).length, `4 张 8x8、空隙 0：一页 16x16（实际 ${pages[0].w}x${pages[0].h}）`);
}

// 4. too many for one page → several pages, each within max size, all pow2
{
  const rects = withPad(Array.from({ length: 20 }, () => ({ w: 100, h: 100 })), 2);
  const pages = packPages(rects, { maxSize: 256, pow2: true, padding: 2 });
  const bad = layoutProblems(rects, pages, 2, 256);
  check(pages.length >= 5 && !bad.length && pages.every(p => isPow2(p.w) && isPow2(p.h)), `20 张 100x100 放进最大 256：分成 ${pages.length} 页 ${pages.map(p => `${p.w}x${p.h}`).join(",")}${bad.length ? "：" + bad[0] : ""}`);
}
{
  const rects = withPad(randomRects(300, 9, 10, 70), 1);
  const t0 = Date.now();
  const pages = packPages(rects, { maxSize: 512, pow2: false, padding: 1 });
  const bad = layoutProblems(rects, pages, 1, 512);
  check(pages.length > 1 && !bad.length, `300 张随机放进最大 512（不要求 2 的次方）：${pages.length} 页，${Date.now() - t0} ms${bad.length ? "：" + bad[0] : ""}`);
}

// 5. pow2 with a big one (exactly the max) and padding 0
{
  const rects = [{ w: 256, h: 256 }, { w: 10, h: 10 }];
  const pages = packPages(rects, { maxSize: 256, pow2: true, padding: 0 });
  check(pages.length === 2 && pages[0].w === 256 && pages[0].h === 256 && pages.every(p => isPow2(p.w) && isPow2(p.h)), `一张正好 256x256 + 一张小的（最大 256）：${pages.map(p => `${p.w}x${p.h}`).join(",")}`);
}

// 6. a single picture larger than the max side → clear error
{
  let msg = "";
  try { packPages(withPad([{ w: 300, h: 20 }], 1), { maxSize: 256, pow2: true, padding: 1 }); } catch (e) { msg = e.message; }
  check(/300x20/.test(msg) && /256/.test(msg), `单张 300x20 放进最大 256：报错「${msg}」`);
  msg = "";
  try { packPages(withPad([{ w: 255, h: 255 }], 1), { maxSize: 256, pow2: true, padding: 1 }); } catch (e) { msg = e.message; }
  check(Boolean(msg), `单张 255x255 + 两边空隙 1 = 257 > 256：也要报错（${msg || "没报错"}）`);
}

// 7. tall + wide shapes, no pow2, ordering of results doesn't matter
{
  const rects = withPad([{ w: 4, h: 200 }, { w: 200, h: 4 }, { w: 30, h: 30 }, { w: 4, h: 4 }], 1);
  const pages = packPages(rects, { maxSize: 256, pow2: false, padding: 1 });
  const bad = layoutProblems(rects, pages, 1, 256);
  check(pages.length === 1 && !bad.length, `细长的横竖条混在一起：${pages.map(p => `${p.w}x${p.h}`).join(",")}${bad.length ? "：" + bad[0] : ""}`);
}
check(packPages([], {}).length === 0, "没有图：0 页");

// ─── buildAtlasExport ────────────────────────────────────────────────────────

let tagSeq = 1;
/** frame whose every pixel is unique (r,g = coords, b = frame tag), transparent corner so alpha also counts */
function frame(w, h) {
  const tag = tagSeq++;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    rgba[i] = x * 7 + tag; rgba[i + 1] = y * 5 + tag * 3; rgba[i + 2] = tag; rgba[i + 3] = x === 0 && y === 0 ? 0 : 255;
  }
  return { rgba, w, h, tag };
}
const still = (id, name, w, h, pivot = "center") => ({ asset: { id, name, pivot }, animations: [{ name: "default", fps: 1, loop: false, frames: [frame(w, h)] }] });
const animated = (id, name, list, pivot = "bottom") => ({ asset: { id, name, pivot }, animations: list.map(([an, n, w, h, fps, loop]) => ({ name: an, fps, loop, frames: Array.from({ length: n }, () => frame(w, h)) })) });

function crop(file, x, y, w, h) {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let r = 0; r < h; r++) out.set(file.rgba.subarray(((y + r) * file.width + x) * 4, ((y + r) * file.width + x + w) * 4), r * w * 4);
  return out;
}
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const byPath = files => new Map(files.map(f => [f.path, f]));

/** sprite name → source frame (same naming rule the exporter promises: base, or base_<anim>_<i>) */
function expectedFrames(items, expectNames) {
  const m = new Map();
  items.forEach((it, k) => {
    const names = expectNames[k];
    let n = 0;
    for (const a of it.animations) a.frames.forEach(f => { if (names[n]) m.set(names[n], f); n++; });
  });
  return m;
}

const ITEMS = [
  still("a20261207_00000001", "Potion", 12, 16),
  still("a20261207_00000002", "红药水", 9, 9),
  animated("a20261207_00000003", "Hero", [["walk_down", 4, 20, 24, 8, true], ["death_down", 3, 20, 24, 6, false]]),
  still("a20261207_00000004", "Potion", 30, 7),
  still("a20261207_00000005", "Big Rock!", 64, 48)
];
const NAMES = [
  ["Potion"], ["a20261207_00000002"],
  ["Hero_walk_down_0", "Hero_walk_down_1", "Hero_walk_down_2", "Hero_walk_down_3", "Hero_death_down_0", "Hero_death_down_1", "Hero_death_down_2"],
  ["Potion_2"], ["Big_Rock"]
];
const EXPECT = expectedFrames(ITEMS, NAMES);

function checkGeneric(files, id, label, { anims = true } = {}) {
  const fm = byPath(files);
  const jsons = files.filter(f => f.path.startsWith("generic/") && f.path.endsWith(".json"));
  let ok = jsons.length > 0, seen = 0, why = "";
  const allAnims = {};
  for (const j of jsons) {
    const doc = JSON.parse(j.text);
    const png = fm.get(`generic/${doc.meta.image}`);
    if (!png || png.width !== doc.meta.size.w || png.height !== doc.meta.size.h) { ok = false; why = `${j.path} 的图对不上`; continue; }
    for (const [name, fr] of Object.entries(doc.frames)) {
      seen++;
      const src = EXPECT.get(name);
      if (!src) { ok = false; why = `多出来的 ${name}`; continue; }
      if (fr.frame.w !== src.w || fr.frame.h !== src.h || !same(crop(png, fr.frame.x, fr.frame.y, src.w, src.h), src.rgba)) { ok = false; why = `${name} 位置里的内容不对`; }
    }
    Object.assign(allAnims, doc.animations);
  }
  check(ok && seen === EXPECT.size, `${label} 通用 JSON：${seen} 张小图，坐标处的内容和原图一样${why ? "（" + why + "）" : ""}`);
  if (anims) check(JSON.stringify(allAnims.Hero_walk_down) === JSON.stringify(NAMES[2].slice(0, 4)) && JSON.stringify(allAnims.Hero_death_down) === JSON.stringify(NAMES[2].slice(4)),
    `${label} 通用 JSON：动画帧名 Hero_walk_down = ${allAnims.Hero_walk_down}`);
}

function checkRoblox(files, id, label, maxPage = 1024) {
  const fm = byPath(files);
  const lua = fm.get(`roblox/${id}/${id}_atlas.lua`)?.text || "";
  const pageFiles = [...lua.matchAll(/"rbxassetid:\/\/0", -- (\S+)/g)].map(m => fm.get(`roblox/${id}/${m[1]}`));
  let ok = pageFiles.length > 0 && pageFiles.every(p => p && p.width <= maxPage && p.height <= maxPage), n = 0, why = pageFiles.every(Boolean) ? "" : "页文件对不上";
  for (const m of lua.matchAll(/\["([^"]+)"\] = \{ (\d+), (\d+), (\d+), (\d+), (\d+) \}/g)) {
    n++;
    const [, name, pg, x, y, w, h] = m;
    const src = EXPECT.get(name), png = pageFiles[+pg - 1];
    if (!src || !png || +w !== src.w || +h !== src.h || !same(crop(png, +x, +y, +w, +h), src.rgba)) { ok = false; why = `${name} 不对`; }
  }
  check(ok && n === EXPECT.size, `${label} Roblox：${n} 张小图在 ${pageFiles.length} 页里，位置对（每页不超过 ${maxPage}）${why ? "（" + why + "）" : ""}`);
  return lua;
}

const UNITY_RE = /name: (\S+)\n\s+rect:\n\s+serializedVersion: 2\n\s+x: (\d+)\n\s+y: (\d+)\n\s+width: (\d+)\n\s+height: (\d+)\n\s+alignment: (\d+)\n\s+pivot: \{x: ([\d.]+), y: ([\d.]+)\}/g;
function checkUnity(files, id, label) {
  const fm = byPath(files);
  const metas = files.filter(f => f.path.startsWith(`unity/${id}/`) && f.path.endsWith(".png.meta"));
  let ok = metas.length > 0, n = 0, why = "";
  const guids = new Set();
  for (const meta of metas) {
    const png = fm.get(meta.path.replace(/\.meta$/, ""));
    guids.add(/guid: (\w+)/.exec(meta.text)?.[1]);
    const table = (/nameFileIdTable:\n([\s\S]*?)\n  spritePackingTag/.exec(meta.text)?.[1] || "").split("\n").filter(Boolean).length;
    let here = 0;
    for (const m of meta.text.matchAll(UNITY_RE)) {
      n++; here++;
      const [, name, x, y, w, h, align, px, py] = m;
      const src = EXPECT.get(name);
      const top = png.height - +y - +h;
      const wantBottom = name.startsWith("Hero_");
      if (!src || +w !== src.w || +h !== src.h || !same(crop(png, +x, top, +w, +h), src.rgba)) { ok = false; why = `${name} 位置不对`; }
      if (+align !== (wantBottom ? 7 : 0) || +px !== 0.5 || +py !== (wantBottom ? 0 : 0.5)) { ok = false; why = `${name} 轴心不对（${align} ${px},${py}）`; }
    }
    if (table !== here) { ok = false; why = `${meta.path} 名字表 ${table} 条，小图 ${here} 个`; }
  }
  check(ok && n === EXPECT.size && guids.size === metas.length, `${label} Unity：${n} 个 Sprite（y 从下往上算）位置和轴心都对，${metas.length} 张贴图 guid 不重复${why ? "（" + why + "）" : ""}`);
}

/** every .anim key points at the right sprite (internalID + guid of the page it sits on) */
function checkUnityClips(files, id, label) {
  const idOf = new Map();
  for (const meta of files.filter(f => f.path.startsWith(`unity/${id}/`) && f.path.endsWith(".png.meta"))) {
    const guid = /guid: (\w+)/.exec(meta.text)[1];
    const table = /nameFileIdTable:\n([\s\S]*?)\n  spritePackingTag/.exec(meta.text)[1];
    for (const m of table.matchAll(/^\s+(\S+): (\d+)$/gm)) idOf.set(`${guid}:${m[2]}`, m[1]);
  }
  const clips = files.filter(f => f.path.startsWith(`unity/${id}/`) && f.path.endsWith(".anim"));
  const out = {};
  let ok = clips.length === 2;
  for (const c of clips) {
    const keys = [...c.text.matchAll(/- time: ([\d.]+)\n\s+value: \{fileID: (\d+), guid: (\w+), type: 3\}/g)];
    const names = keys.map(k => idOf.get(`${k[3]}:${k[2]}`));
    const nm = /m_Name: (\S+)/.exec(c.text)[1];
    out[nm] = { names, fps: +/m_SampleRate: ([\d.]+)/.exec(c.text)[1], loop: /m_LoopTime: 1/.test(c.text) };
    if (!files.some(f => f.path === `${c.path}.meta`)) ok = false;
  }
  const w = out.Hero_walk_down, d = out.Hero_death_down;
  ok = ok && JSON.stringify(w?.names) === JSON.stringify(NAMES[2].slice(0, 4)) && w.fps === 8 && w.loop && JSON.stringify(d?.names) === JSON.stringify(NAMES[2].slice(4)) && d.fps === 6 && !d.loop;
  check(ok, `${label} Unity 动画：${clips.length} 个 .anim，每一帧都指到对的 Sprite（walk ${w?.names?.join(",")}）`);
}

function checkGodot(files, id, label, { anims = true, expect = EXPECT } = {}) {
  const fm = byPath(files);
  const tres = files.filter(f => f.path.startsWith(`godot/${id}/sprites/`) && f.path.endsWith(".tres"));
  let ok = tres.length === expect.size, why = "";
  for (const f of tres) {
    const name = f.path.split("/").pop().replace(/\.tres$/, "");
    const tex = /path="res:\/\/[^"]*\/([^"/]+)"/.exec(f.text)?.[1];
    const r = /region = Rect2\((\d+), (\d+), (\d+), (\d+)\)/.exec(f.text);
    const png = fm.get(`godot/${id}/${tex}`), src = EXPECT.get(name);
    if (!r || !png || !src || +r[3] !== src.w || +r[4] !== src.h || !same(crop(png, +r[1], +r[2], src.w, src.h), src.rgba)) { ok = false; why = `${name} 不对`; }
  }
  check(ok, `${label} Godot：${tres.length} 个 AtlasTexture 区域对${why ? "（" + why + "）" : ""}`);
  const sf = fm.get(`godot/${id}/${id}_animations.tres`);
  if (!anims) { check(!sf, `${label} Godot：只放第一帧时不出动画文件`); return; }
  const t = sf?.text || "";
  const steps = +(/load_steps=(\d+)/.exec(t)?.[1] || 0), ext = (t.match(/\[ext_resource /g) || []).length, sub = (t.match(/\[sub_resource /g) || []).length;
  const animBlocks = [...t.matchAll(/"frames": \[([\s\S]*?)\],\n"loop": (true|false),\n"name": &"([^"]+)",\n"speed": ([\d.]+)/g)].map(m => ({ name: m[3], loop: m[2] === "true", speed: +m[4], frames: (m[1].match(/SubResource/g) || []).length }));
  const walk = animBlocks.find(a => a.name === "Hero_walk_down"), death = animBlocks.find(a => a.name === "Hero_death_down");
  // every sub_resource region must match its frame
  let regOk = true;
  const subs = [...t.matchAll(/\[sub_resource type="AtlasTexture" id="([^"]+)"\]\natlas = ExtResource\("(\d+)_tex"\)\nregion = Rect2\((\d+), (\d+), (\d+), (\d+)\)/g)];
  const order = [...t.matchAll(/SubResource\("([^"]+)"\)/g)].map(m => m[1]);
  const extFiles = [...t.matchAll(/\[ext_resource type="Texture2D" path="[^"]*\/([^"/]+)" id="(\d+)_tex"\]/g)].reduce((m, x) => m.set(x[2], x[1]), new Map());
  const frameNames = [...NAMES[2]];
  order.forEach((sid, k) => {
    const s = subs.find(x => x[1] === sid), src = EXPECT.get(frameNames[k]);
    const png = s && fm.get(`godot/${id}/${extFiles.get(s[2])}`);
    if (!s || !png || !src || !same(crop(png, +s[3], +s[4], +s[5], +s[6]), src.rgba)) regOk = false;
  });
  check(Boolean(sf) && steps === ext + sub + 1 && walk?.frames === 4 && walk.loop && walk.speed === 8 && death?.frames === 3 && !death.loop && death.speed === 6 && regOk,
    `${label} Godot SpriteFrames：load_steps=${steps}（ext ${ext} + sub ${sub} + 1），walk ${walk?.frames} 帧 ${walk?.speed}fps 循环=${walk?.loop}，death ${death?.frames} 帧 循环=${death?.loop}，每帧区域对=${regOk}`);
}

const fileList = (files, id) => {
  const want = [
    `generic/${id}.png`, `generic/${id}.json`,
    `roblox/${id}/${id}.png`, `roblox/${id}/${id}_atlas.lua`, `roblox/${id}/PixelAtlas.lua`, `roblox/${id}/README.txt`,
    `unity/${id}/${id}.png`, `unity/${id}/${id}.png.meta`,
    `godot/${id}/${id}.png`, `godot/${id}/${id}_animations.tres`, `godot/${id}/README.txt`,
    ...[...EXPECT.keys()].map(n => `godot/${id}/sprites/${n}.tres`)
  ];
  const have = new Set(files.map(f => f.path));
  return want.filter(p => !have.has(p));
};

// 8. one page, every target
{
  const r = buildAtlasExport({ name: "pack test", items: ITEMS, options: { padding: 2, maxSize: 1024, pow2: true } });
  const id = "pack_test";
  const missing = fileList(r.files, id);
  check(!missing.length, `全部目标：文件齐全${missing.length ? "，少了 " + missing.join(", ") : ""}（共 ${r.files.length} 个）`);
  check(r.summary.sprites === EXPECT.size && r.summary.animations === 2 && r.summary.pages.length === 1, `汇总：${r.summary.sprites} 张小图、${r.summary.animations} 段动画、${r.summary.pages.length} 页，占满 ${r.summary.fill}%`);
  checkGeneric(r.files, id, "一页");
  const lua = checkRoblox(r.files, id, "一页");
  check(/\["Hero_walk_down"\] = \{ fps = 8, loop = true, frames = \{ "Hero_walk_down_0", "Hero_walk_down_1", "Hero_walk_down_2", "Hero_walk_down_3" \} \}/.test(lua) && /\["Hero_death_down"\] = \{ fps = 6, loop = false/.test(lua), "一页 Roblox：动画表的帧名、fps、循环对");
  checkUnity(r.files, id, "一页");
  checkUnityClips(r.files, id, "一页");
  checkGodot(r.files, id, "一页");
  const meta = JSON.parse(r.files.find(f => f.path === `generic/${id}.json`).text).meta;
  check(meta.pixelAnimations.find(a => a.name === "Hero_death_down")?.frames?.length === 3, "通用 JSON：meta.pixelAnimations 里也有完整帧名（分页时动画不会丢）");
  const generic = r.files.find(f => f.path === `generic/${id}.png`);
  check(isPow2(generic.width) && isPow2(generic.height), `一页：大图 ${generic.width}x${generic.height} 是 2 的次方`);
  // nothing but transparent pixels outside the sprites
  const doc = JSON.parse(r.files.find(f => f.path === `generic/${id}.json`).text);
  const cover = new Uint8Array(generic.width * generic.height);
  for (const fr of Object.values(doc.frames)) for (let y = 0; y < fr.frame.h; y++) for (let x = 0; x < fr.frame.w; x++) cover[(fr.frame.y + y) * generic.width + fr.frame.x + x] = 1;
  let stray = 0;
  for (let i = 0; i < cover.length; i++) if (!cover[i] && generic.rgba[i * 4 + 3]) stray++;
  check(stray === 0, `一页：小图以外全是透明（多出来的像素 ${stray} 个）`);
  const pv = doc.frames.Hero_walk_down_0.pivot, pp = doc.frames.Potion.pivot;
  check(pv.x === 0.5 && pv.y === 1 && pp.x === 0.5 && pp.y === 0.5, `通用 JSON 轴心：脚底的人物 y=1，中心的道具 y=0.5`);
}

// 9. only the first frame of animations
{
  const r = buildAtlasExport({ name: "firsts", items: ITEMS, options: { frames: "first", padding: 1 } });
  const doc = JSON.parse(r.files.find(f => f.path === "generic/firsts.json").text);
  const names = Object.keys(doc.frames).sort();
  const want = ["Big_Rock", "Hero_death_down_0", "Hero_walk_down_0", "Potion", "Potion_2", "a20261207_00000002"];
  check(JSON.stringify(names) === JSON.stringify(want), `只放第一帧：每段动画留第一帧 → ${names.join(", ")}`);
  check(Object.keys(doc.animations).length === 0 && r.summary.animations === 0, "只放第一帧：没有动画表");
  const lua = r.files.find(f => f.path === "roblox/firsts/firsts_atlas.lua").text;
  check(/animations = \{\s*\}/.test(lua), "只放第一帧：Roblox 的 animations 是空表");
  const fm = byPath(r.files);
  const page = fm.get("generic/firsts.png");
  const fr = doc.frames.Hero_death_down_0.frame, src = ITEMS[2].animations[1].frames[0];
  check(same(crop(page, fr.x, fr.y, fr.w, fr.h), src.rgba), "只放第一帧：Hero_death_down_0 是死亡动画的第 1 帧");
  checkGodot(r.files, "firsts", "只放第一帧", { anims: false, expect: new Map(want.map(n => [n, n.startsWith("Hero_") ? ITEMS[2].animations[n.includes("death") ? 1 : 0].frames[0] : EXPECT.get(n)])) });
}

// 10. several pages (small max size), Roblox caps pages at 1024 when the max is 2048
{
  const many = [...ITEMS];
  for (let i = 0; i < 40; i++) many.push(still(`a20261207_1${String(i).padStart(7, "0")}`, `tile ${i}`, 60, 60));
  for (let i = 0; i < 40; i++) NAMES.push([`tile_${i}`]);
  const exp = expectedFrames(many, NAMES);
  for (const [k, v] of exp) EXPECT.set(k, v);
  const r = buildAtlasExport({ name: "multi", items: many, options: { maxSize: 256, padding: 1 } });
  const gen = r.files.filter(f => f.path.startsWith("generic/") && f.path.endsWith(".png"));
  check(gen.length > 1 && gen.every(p => p.width <= 256 && p.height <= 256) && gen[0].path === "generic/multi_1.png", `最大 256：分成 ${gen.length} 页 ${gen.map(p => `${p.width}x${p.height}`).join(",")}`);
  checkGeneric(r.files, "multi", "多页");
  checkRoblox(r.files, "multi", "多页", 256);
  checkUnity(r.files, "multi", "多页");
  checkUnityClips(r.files, "multi", "多页");
  checkGodot(r.files, "multi", "多页");

  const big = [...many];
  for (let i = 0; i < 110; i++) big.push(still(`a20261207_2${String(i).padStart(7, "0")}`, `wall ${i}`, 120, 100));
  for (let i = 0; i < 110; i++) NAMES.push([`wall_${i}`]);
  for (const [k, v] of expectedFrames(big, NAMES)) EXPECT.set(k, v);
  const r2 = buildAtlasExport({ name: "huge", items: big, options: { maxSize: 2048, padding: 1, targets: ["generic", "roblox"] } });
  const g2 = r2.files.filter(f => f.path.startsWith("generic/") && f.path.endsWith(".png")), rb = r2.files.filter(f => f.path.startsWith("roblox/") && f.path.endsWith(".png"));
  check(g2.length === 1 && Math.max(g2[0].width, g2[0].height) > 1024 && rb.length > 1 && rb.every(p => p.width <= 1024 && p.height <= 1024), `最大 2048：通用 1 页 ${g2[0].width}x${g2[0].height}，Roblox 拆成 ${rb.length} 页都不超过 1024`);
  checkRoblox(r2.files, "huge", "2048", 1024);
  check(!r2.files.some(f => f.path.startsWith("unity/") || f.path.startsWith("godot/")), "只选了通用和 Roblox：不出 Unity / Godot 的文件");
  const r3 = buildAtlasExport({ name: "huge", items: big, options: { maxSize: 2048, padding: 1, targets: ["roblox"] } });
  check(r3.summary.pages.every(p => p.w <= 1024 && p.h <= 1024) && r3.summary.pages.length === rb.length, `只选 Roblox、最大 2048：汇总里报的是 Roblox 真正的 ${r3.summary.pages.length} 页`);
  let msg = "";
  try { buildAtlasExport({ name: "x", items: [still("a20261207_50000001", "giant", 1500, 40)], options: { maxSize: 2048, targets: ["generic", "roblox"] } }); } catch (e) { msg = e.message; }
  check(/Roblox/.test(msg) && /1024/.test(msg), `一张 1500 宽的图、最大 2048、选了 Roblox：报错说清楚是 Roblox 的限制（${msg}）`);
  const t0 = Date.now();
  const r4 = buildAtlasExport({ name: "slow", items: big, options: { maxSize: 4096, pow2: false, padding: 2, targets: ["generic"] } });
  check(Date.now() - t0 < 5000, `161 张、最大 4096、不要求 2 的次方：${Date.now() - t0} ms，${r4.summary.pages.map(p => `${p.w}x${p.h}`).join(",")}`);
}

// 11. names never collide (asset named like an animation frame, animations that differ only by case)
{
  const items = [
    still("a20261207_30000001", "Hero_walk_down_0", 5, 5),
    animated("a20261207_30000002", "Hero", [["walk_down", 2, 6, 6, 4, true]]),
    animated("a20261207_30000003", "Bat", [["Fly", 2, 6, 6, 4, true], ["fly", 2, 6, 6, 4, true]])
  ];
  const r = buildAtlasExport({ name: "names", items, options: { targets: ["generic", "roblox", "unity", "godot"] } });
  const doc = JSON.parse(r.files.find(f => f.path === "generic/names.json").text);
  const lua = r.files.find(f => f.path === "roblox/names/names_atlas.lua").text;
  const luaNames = [...lua.matchAll(/\["([^"]+)"\] = \{ \d/g)].map(m => m[1]);
  const anims = Object.keys(doc.animations);
  check(Object.keys(doc.frames).length === 7 && new Set(luaNames).size === 7 && luaNames.length === 7, `名字撞了也不会互相盖掉：${Object.keys(doc.frames).join(", ")}`);
  check(anims.length === 3 && new Set(anims).size === 3 && Object.values(doc.animations).every(f => f.length === 2 && f.every(n => doc.frames[n])), `动画名也不撞：${anims.join(", ")}`);
}

// 12. bad input
{
  let msg = "";
  try { buildAtlasExport({ name: "x", items: [] }); } catch (e) { msg = e.message; }
  check(Boolean(msg), `没选素材：报错「${msg}」`);
  const r = buildAtlasExport({ name: "x", items: [still("a20261207_40000001", "p", 4, 4)], options: { targets: ["nope"], padding: 99, maxSize: 3 } });
  check(r.files.every(f => f.path.startsWith("generic/")) && r.files.length === 2, "目标不认识 → 只出通用；空隙、最大边长乱填也能出");
}

console.log(fails ? `${fails} 项没过` : "全部通过");
process.exit(fails ? 1 : 0);
