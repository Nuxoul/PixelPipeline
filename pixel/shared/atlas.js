/**
 * 合批：把多个素材（单张图、动画的每一帧）拼进尽量少、尽量小的大图，并写出各引擎的切图数据。
 * Pure ESM (browser + Node). Returns files like sprite-export.js:
 *   { path, kind: "image", width, height, rgba } | { path, kind: "text", text }
 *
 * buildAtlasExport({ name, items, options })
 *   items: [{ asset: { id, name, pivot }, animations: [{ name, fps, loop, frames: [{ rgba, w, h }] }] }]
 *   options: { targets, padding, maxSize, pow2, frames: "all" | "first", unity: { pixelsPerUnit }, godot: { resDir } }
 */
import { unityTextureMeta, hash128, asciiId, safeFileName } from "./sprite-export.js";

export const ATLAS_TARGETS = ["generic", "roblox", "unity", "godot"];
const num = v => +(+v).toFixed(6);

// ─── packing (MaxRects, best short side fit) ──────────────────────────────────

function maxRectsPack(rects, W, H) {
  let free = [{ x: 0, y: 0, w: W, h: H }];
  const placed = [];
  for (const r of rects) {
    let best = null, bs = Infinity, bl = Infinity;
    for (const f of free) {
      if (r.w <= f.w && r.h <= f.h) {
        const ss = Math.min(f.w - r.w, f.h - r.h), ls = Math.max(f.w - r.w, f.h - r.h);
        if (ss < bs || (ss === bs && ls < bl)) { bs = ss; bl = ls; best = { x: f.x, y: f.y }; }
      }
    }
    if (!best) { placed.push(null); continue; }
    const n = { x: best.x, y: best.y, w: r.w, h: r.h };
    placed.push(n);
    const next = [];
    for (const f of free) {
      if (n.x >= f.x + f.w || n.x + n.w <= f.x || n.y >= f.y + f.h || n.y + n.h <= f.y) { next.push(f); continue; }
      if (n.x > f.x) next.push({ x: f.x, y: f.y, w: n.x - f.x, h: f.h });
      if (n.x + n.w < f.x + f.w) next.push({ x: n.x + n.w, y: f.y, w: f.x + f.w - (n.x + n.w), h: f.h });
      if (n.y > f.y) next.push({ x: f.x, y: f.y, w: f.w, h: n.y - f.y });
      if (n.y + n.h < f.y + f.h) next.push({ x: f.x, y: n.y + n.h, w: f.w, h: f.y + f.h - (n.y + n.h) });
    }
    // drop free rects contained in others
    free = next.filter((a, i) => !next.some((b, j) => j !== i && a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h && (j < i || a.x !== b.x || a.y !== b.y || a.w !== b.w || a.h !== b.h)));
  }
  return placed;
}

const nextPow2 = v => { let p = 1; while (p < v) p *= 2; return p; };

/**
 * Pack rects {w, h} (already including padding) into pages of at most maxSize.
 * returns [{ w, h, items: [{ index, x, y }] }]
 */
export function packPages(rects, { maxSize = 1024, pow2 = true, padding = 0 } = {}) {
  const order = rects.map((r, i) => ({ ...r, i })).sort((a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h) || b.w * b.h - a.w * a.h);
  for (const r of order) if (r.w + padding > maxSize || r.h + padding > maxSize) throw new Error(`有一张图（${r.w - padding}x${r.h - padding}）比合批的最大边长 ${maxSize} 还大`);
  const pages = [];
  let left = order;
  while (left.length) {
    const area = left.reduce((s, r) => s + r.w * r.h, 0);
    const minSide = Math.max(...left.map(r => Math.max(r.w, r.h))) + padding;
    const sizes = [];
    if (pow2) {
      for (let w = 8; w <= maxSize; w *= 2) for (let h = Math.max(8, w / 2); h <= Math.min(maxSize, w * 2); h *= 2) sizes.push([w, h]);
    } else {
      for (let w = 16; w <= maxSize; w += 16) for (let h = Math.max(16, w / 2); h <= Math.min(maxSize, w * 2); h += 16) sizes.push([w, h]);
    }
    const cands = sizes.filter(([w, h]) => w * h >= area && w >= minSide && h >= minSide).sort((a, b) => a[0] * a[1] - b[0] * b[1] || Math.abs(a[0] - a[1]) - Math.abs(b[0] - b[1]));
    let done = null;
    for (const [w, h] of cands) {
      const placed = maxRectsPack(left, w - padding, h - padding);
      if (placed.every(Boolean)) { done = { w, h, placed }; break; }
    }
    if (done) {
      pages.push({ w: done.w, h: done.h, items: left.map((r, k) => ({ index: r.i, x: done.placed[k].x + padding, y: done.placed[k].y + padding })) });
      break;
    }
    // doesn't fit in one max page: fill a full page, carry the rest over
    const placed = maxRectsPack(left, maxSize - padding, maxSize - padding);
    const items = [], rest = [];
    left.forEach((r, k) => (placed[k] ? items.push({ index: r.i, x: placed[k].x + padding, y: placed[k].y + padding }) : rest.push(r)));
    if (!items.length) throw new Error("拼不下");
    let usedW = 0, usedH = 0;
    for (const it of items) { const r = rects[it.index]; usedW = Math.max(usedW, it.x + r.w); usedH = Math.max(usedH, it.y + r.h); }
    pages.push({ w: pow2 ? nextPow2(usedW) : usedW, h: pow2 ? nextPow2(usedH) : usedH, items });
    left = rest;
  }
  return pages;
}

// ─── export ────────────────────────────────────────────────────────────────────

function collectSprites(items, framesMode) {
  const sprites = [], anims = [];
  // names become file names (Godot .tres) and keys in every engine: unique, ignoring case (Windows file names)
  const uniq = used => base => { let n = base, k = 2; while (used.has(n.toLowerCase())) n = `${base}_${k++}`; used.add(n.toLowerCase()); return n; };
  const unique = uniq(new Set()), uniqueAnim = uniq(new Set());
  for (const it of items) {
    const base = unique(asciiId(it.asset.name, "") || asciiId(it.asset.id, "sprite"));
    const pivot = it.asset.pivot === "bottom" ? "bottom" : "center";
    const multi = it.animations.length > 1 || it.animations[0].frames.length > 1;
    if (!multi) {
      const f = it.animations[0].frames[0];
      sprites.push({ name: base, asset: it.asset.name, w: f.w, h: f.h, rgba: f.rgba, pivot });
      continue;
    }
    for (const a of it.animations) {
      const animName = uniqueAnim(`${base}_${asciiId(a.name, "anim").toLowerCase()}`);
      const frames = framesMode === "first" ? a.frames.slice(0, 1) : a.frames;
      const names = frames.map((f, i) => {
        const nm = unique(`${animName}_${i}`);
        sprites.push({ name: nm, asset: it.asset.name, w: f.w, h: f.h, rgba: f.rgba, pivot });
        return nm;
      });
      if (framesMode !== "first") anims.push({ name: animName, fps: a.fps, loop: a.loop !== false, frames: names });
    }
  }
  return { sprites, anims };
}

function drawPage(page, sprites) {
  const rgba = new Uint8ClampedArray(page.w * page.h * 4);
  for (const it of page.items) {
    const s = sprites[it.index];
    for (let y = 0; y < s.h; y++) rgba.set(s.rgba.subarray(y * s.w * 4, (y + 1) * s.w * 4), ((it.y + y) * page.w + it.x) * 4);
  }
  return rgba;
}

const ROBLOX_ATLAS_LUA = `--!strict
-- PixelAtlas: show sprites / play animations from an atlas exported by PixelPipeline.
--   local PixelAtlas = require(path.to.PixelAtlas)
--   local data = require(path.to.<name>_atlas)
--   PixelAtlas.show(imageLabel, data, "potion")           -- one sprite
--   local h = PixelAtlas.play(imageLabel, data, "hero_walk_down")  -- an animation; h:Stop()
-- Fill data.pages with the uploaded ids of the atlas PNGs (rbxassetid://...), in order.

local RunService = game:GetService("RunService")

local PixelAtlas = {}

function PixelAtlas.show(label: ImageLabel | ImageButton, data: any, name: string)
	local s = data.sprites[name]
	assert(s, "PixelAtlas: no sprite " .. tostring(name))
	label.Image = data.pages[s[1]]
	label.ImageRectOffset = Vector2.new(s[2], s[3])
	label.ImageRectSize = Vector2.new(s[4], s[5])
	label.ResampleMode = Enum.ResamplerMode.Pixelated
end

export type Handle = { Stop: (self: Handle) -> () }

function PixelAtlas.play(label: ImageLabel | ImageButton, data: any, animName: string): Handle
	local anim = data.animations[animName]
	assert(anim, "PixelAtlas: no animation " .. tostring(animName))
	local frames = anim.frames
	local t, alive = 0, true
	PixelAtlas.show(label, data, frames[1])
	local conn: RBXScriptConnection
	conn = RunService.Heartbeat:Connect(function(dt)
		if not alive or label.Parent == nil then
			conn:Disconnect()
			return
		end
		t += dt
		local i = math.floor(t * anim.fps) + 1
		if i > #frames then
			if anim.loop then
				i = ((i - 1) % #frames) + 1
			else
				i = #frames
				alive = false
			end
		end
		PixelAtlas.show(label, data, frames[i])
	end)
	local handle = {} :: any
	function handle:Stop()
		alive = false
		conn:Disconnect()
	end
	return handle :: Handle
end

return PixelAtlas
`;

/** Unity AnimationClip (SpriteRenderer.m_Sprite keys); frames: [{ guid, internalId }] — may sit on different pages */
function unityClip(name, frames, fps, loop) {
  const f = Math.max(0.001, +fps || 1);
  const ref = s => `{fileID: ${s.internalId}, guid: ${s.guid}, type: 3}`;
  return `%YAML 1.1
%TAG !u! tag:unity3d.com,2011:
--- !u!74 &7400000
AnimationClip:
  m_ObjectHideFlags: 0
  m_CorrespondingSourceObject: {fileID: 0}
  m_PrefabInstance: {fileID: 0}
  m_PrefabAsset: {fileID: 0}
  m_Name: ${name}
  serializedVersion: 6
  m_Legacy: 0
  m_Compressed: 0
  m_UseHighQualityCurve: 1
  m_RotationCurves: []
  m_CompressedRotationCurves: []
  m_EulerCurves: []
  m_PositionCurves: []
  m_ScaleCurves: []
  m_FloatCurves: []
  m_PPtrCurves:
  - curve:
${frames.map((s, i) => `    - time: ${num(i / f)}
      value: ${ref(s)}`).join("\n")}
    attribute: m_Sprite
    path:
    classID: 212
    script: {fileID: 0}
  m_SampleRate: ${num(f)}
  m_WrapMode: 0
  m_Bounds:
    m_Center: {x: 0, y: 0, z: 0}
    m_Extent: {x: 0, y: 0, z: 0}
  m_ClipBindingConstant:
    genericBindings:
    - serializedVersion: 2
      path: 0
      attribute: 0
      script: {fileID: 0}
      typeID: 212
      customType: 23
      isPPtrCurve: 1
    pptrCurveMapping:
${frames.map(s => `    - ${ref(s)}`).join("\n")}
  m_AnimationClipSettings:
    serializedVersion: 2
    m_AdditiveReferencePoseClip: {fileID: 0}
    m_AdditiveReferencePoseTime: 0
    m_StartTime: 0
    m_StopTime: ${num(frames.length / f)}
    m_OrientationOffsetY: 0
    m_Level: 0
    m_CycleOffset: 0
    m_HasAdditiveReferencePose: 0
    m_LoopTime: ${loop ? 1 : 0}
    m_LoopBlend: 0
    m_LoopBlendOrientation: 0
    m_LoopBlendPositionY: 0
    m_LoopBlendPositionXZ: 0
    m_KeepOriginalOrientation: 0
    m_KeepOriginalPositionY: 1
    m_KeepOriginalPositionXZ: 0
    m_HeightFromFeet: 0
    m_Mirror: 0
  m_EditorCurves: []
  m_EulerEditorCurves: []
  m_HasGenericRootTransform: 0
  m_HasMotionFloatCurves: 0
  m_Events: []
`;
}

export function buildAtlasExport({ name, items, options = {} }) {
  const o = {
    targets: ATLAS_TARGETS, padding: 1, maxSize: 1024, pow2: true, frames: "all",
    ...options,
    unity: { pixelsPerUnit: 16, ...(options.unity || {}) },
    godot: { resDir: "res://pixel_assets", ...(options.godot || {}) }
  };
  o.targets = (o.targets || []).filter(t => ATLAS_TARGETS.includes(t));
  if (!o.targets.length) o.targets = ["generic"];
  o.padding = Math.max(0, Math.min(16, Math.round(+o.padding || 0)));
  o.maxSize = [256, 512, 1024, 2048, 4096].includes(+o.maxSize) ? +o.maxSize : 1024;
  if (!items?.length) throw new Error("没选素材");

  const base = safeFileName(name || "atlas");
  const id = asciiId(name, "") || "atlas";
  const { sprites, anims } = collectSprites(items, o.frames);
  const rects = sprites.map(s => ({ w: s.w + o.padding, h: s.h + o.padding }));
  const files = [], summary = { name: base, sprites: sprites.length, animations: anims.length, targets: [] };

  const makePages = max => {
    const pages = packPages(rects, { maxSize: max, pow2: o.pow2, padding: o.padding });
    return pages.map((p, k) => ({ ...p, file: pages.length > 1 ? `${id}_${k + 1}.png` : `${id}.png`, rgba: drawPage(p, sprites) }));
  };
  // Roblox shrinks images larger than 1024, so its pages never exceed 1024
  const robloxOwn = o.targets.includes("roblox") && o.maxSize > 1024;
  const pagesMain = !robloxOwn || o.targets.some(t => t !== "roblox") ? makePages(o.maxSize) : null;
  let pagesRoblox = pagesMain;
  if (robloxOwn) {
    try { pagesRoblox = makePages(1024); } catch (e) { throw new Error(`Roblox 的大图最大只能 1024：${e.message}`); }
  }
  const where = pages => {
    const m = new Map();
    pages.forEach((p, k) => p.items.forEach(it => m.set(it.index, { page: k, x: it.x, y: it.y })));
    return m;
  };
  const fill = pages => {
    const used = sprites.reduce((s, sp) => s + sp.w * sp.h, 0);
    return Math.round(used / pages.reduce((s, p) => s + p.w * p.h, 0) * 100);
  };

  for (const t of o.targets) {
    const pages = t === "roblox" ? pagesRoblox : pagesMain;
    const loc = where(pages);
    const dir = t === "generic" ? "generic" : `${t}/${id}`;
    for (const p of pages) files.push({ path: `${dir}/${p.file}`, kind: "image", width: p.w, height: p.h, rgba: p.rgba });

    if (t === "generic") {
      pages.forEach((p, k) => {
        const frames = {};
        sprites.forEach((s, i) => {
          const L = loc.get(i);
          if (L.page !== k) return;
          frames[s.name] = { frame: { x: L.x, y: L.y, w: s.w, h: s.h }, rotated: false, trimmed: false, spriteSourceSize: { x: 0, y: 0, w: s.w, h: s.h }, sourceSize: { w: s.w, h: s.h }, pivot: { x: 0.5, y: s.pivot === "bottom" ? 1 : 0.5 } };
        });
        const json = { frames, animations: Object.fromEntries(anims.filter(a => a.frames.every(f => loc.get(sprites.findIndex(s => s.name === f)).page === k)).map(a => [a.name, a.frames])), meta: { app: "PixelPipeline", image: p.file, format: "RGBA8888", size: { w: p.w, h: p.h }, scale: "1", pages: pages.map(q => q.file), pixelAnimations: anims.map(a => ({ name: a.name, fps: a.fps, loop: a.loop, frames: a.frames })) } };
        files.push({ path: `generic/${p.file.replace(/\.png$/, ".json")}`, kind: "text", text: JSON.stringify(json, null, 2) });
      });
      summary.targets.push({ target: "generic", pages: pages.map(p => [p.w, p.h]), fill: fill(pages) });
    }

    if (t === "unity") {
      const ppu = Math.max(1, +o.unity.pixelsPerUnit || 16);
      const spriteIds = new Map();
      pages.forEach((p, k) => {
        const guid = hash128(`pixelpipeline:atlas:${id}:${k}`);
        const list = [];
        sprites.forEach((s, i) => {
          const L = loc.get(i);
          if (L.page !== k) return;
          const sp = { name: s.name, x: L.x, y: p.h - L.y - s.h, w: s.w, h: s.h, internalId: 21300000 + list.length * 2, spriteId: hash128(`pixelpipeline:atlas:${id}:${s.name}`), pivot: s.pivot };
          list.push(sp);
          spriteIds.set(s.name, { guid, internalId: sp.internalId });
        });
        files.push({ path: `${dir}/${p.file}.meta`, kind: "text", text: unityTextureMeta({ guid, sprites: list, single: false, ppu, texW: p.w, texH: p.h, pivot: "center" }) });
      });
      for (const a of anims) {
        files.push({ path: `${dir}/${a.name}.anim`, kind: "text", text: unityClip(a.name, a.frames.map(f => spriteIds.get(f)), a.fps, a.loop) });
        files.push({ path: `${dir}/${a.name}.anim.meta`, kind: "text", text: `fileFormatVersion: 2\nguid: ${hash128(`pixelpipeline:atlas:anim:${id}:${a.name}`)}\nNativeFormatImporter:\n  externalObjects: {}\n  mainObjectFileID: 7400000\n  userData: \n  assetBundleName: \n  assetBundleVariant: \n` });
      }
      files.push({ path: `${dir}/README.txt`, kind: "text", text: `${name} → Unity\n\n把 ${id} 文件夹整个拖进 Assets（.meta 一起）。${sprites.length} 张小图拼在 ${pages.map(p => `${p.file}（${p.w}x${p.h}）`).join("、")} 里，已经切好：贴图设成 Sprite（多张）、Point 过滤、不压缩，Pixels Per Unit = ${ppu}；轴心按素材库里每个素材设的（脚底或中心）。点开大图左边的小三角就能看到每张小图，直接拖进场景。${anims.length ? `\n每段动画一个 .anim（${anims.length} 个），拖到带 SpriteRenderer 的物体上，或放进 Animator Controller。` : ""}` });
      summary.targets.push({ target: "unity", pages: pages.length, sprites: sprites.length, clips: anims.length, ppu });
    }

    if (t === "godot") {
      const resDir = String(o.godot.resDir).replace(/\/+$/, "") + `/${id}`;
      sprites.forEach((s, i) => {
        const L = loc.get(i);
        files.push({ path: `${dir}/sprites/${s.name}.tres`, kind: "text", text: `[gd_resource type="AtlasTexture" load_steps=2 format=3]\n\n[ext_resource type="Texture2D" path="${resDir}/${pages[L.page].file}" id="1_tex"]\n\n[resource]\natlas = ExtResource("1_tex")\nregion = Rect2(${L.x}, ${L.y}, ${s.w}, ${s.h})\n` });
      });
      if (anims.length) {
        const exts = pages.map((p, k) => `[ext_resource type="Texture2D" path="${resDir}/${p.file}" id="${k + 1}_tex"]`);
        const subs = [], animText = [];
        let n = 0;
        for (const a of anims) {
          const fr = a.frames.map(fn => {
            const i = sprites.findIndex(s => s.name === fn), L = loc.get(i), s = sprites[i];
            const sid = `AtlasTexture_${n++}`;
            subs.push(`[sub_resource type="AtlasTexture" id="${sid}"]\natlas = ExtResource("${L.page + 1}_tex")\nregion = Rect2(${L.x}, ${L.y}, ${s.w}, ${s.h})\n`);
            return `{\n"duration": 1.0,\n"texture": SubResource("${sid}")\n}`;
          });
          animText.push(`{\n"frames": [${fr.join(", ")}],\n"loop": ${a.loop ? "true" : "false"},\n"name": &"${a.name}",\n"speed": ${num(a.fps)}\n}`);
        }
        files.push({ path: `${dir}/${id}_animations.tres`, kind: "text", text: `[gd_resource type="SpriteFrames" load_steps=${pages.length + n + 1} format=3]\n\n${exts.join("\n")}\n\n${subs.join("\n")}\n[resource]\nanimations = [${animText.join(", ")}]\n` });
      }
      files.push({ path: `${dir}/README.txt`, kind: "text", text: `${name} → Godot 4\n\n把 ${id} 文件夹整个放进 ${String(o.godot.resDir).replace(/\/+$/, "")}（放好以后大图的路径是 ${resDir}/${pages[0].file}，路径不对 Godot 就找不到图）。sprites/ 里每个 .tres 是一张切好的小图（AtlasTexture），直接拖到 Sprite2D 的 texture。${anims.length ? `\n${id}_animations.tres 是动画（SpriteFrames），给 AnimatedSprite2D 用。` : ""}\n记得把节点的 Texture Filter 设成 Nearest（或者在项目设置里把默认贴图过滤改成 Nearest）。` });
      summary.targets.push({ target: "godot", resDir, sprites: sprites.length });
    }

    if (t === "roblox") {
      const lua = `-- generated by PixelPipeline: ${name}
-- upload the atlas PNG(s) and put their ids into pages (same order)
return {
	pages = {
${pages.map(p => `		"rbxassetid://0", -- ${p.file}`).join("\n")}
	},
	-- name = { page, x, y, w, h }
	sprites = {
${sprites.map((s, i) => { const L = loc.get(i); return `		["${s.name}"] = { ${L.page + 1}, ${L.x}, ${L.y}, ${s.w}, ${s.h} },`; }).join("\n")}
	},
	animations = {
${anims.map(a => `		["${a.name}"] = { fps = ${num(a.fps)}, loop = ${a.loop ? "true" : "false"}, frames = { ${a.frames.map(f => `"${f}"`).join(", ")} } },`).join("\n")}
	},
}
`;
      files.push({ path: `${dir}/${id}_atlas.lua`, kind: "text", text: lua });
      files.push({ path: `${dir}/PixelAtlas.lua`, kind: "text", text: ROBLOX_ATLAS_LUA });
      files.push({ path: `${dir}/README.txt`, kind: "text", text: `${name} → Roblox\n\n${sprites.length} 张小图拼成 ${pages.length} 张大图：${pages.map(p => `${p.file}（${p.w}x${p.h}）`).join("、")}。\n1. 上传大图，按顺序把编号填进 ${id}_atlas.lua 的 pages。\n2. ${id}_atlas.lua 和 PixelAtlas.lua 建成 ModuleScript。\n3. PixelAtlas.show(ImageLabel, require(${id}_atlas), "小图名字")；动画用 PixelAtlas.play(...)。会自动设 ResampleMode = Pixelated。` });
      summary.targets.push({ target: "roblox", pages: pages.map(p => [p.w, p.h]) });
    }
  }
  const shown = pagesMain || pagesRoblox;
  summary.pages = shown.map(p => ({ file: p.file, w: p.w, h: p.h }));
  summary.fill = fill(shown);
  return { files, summary };
}
