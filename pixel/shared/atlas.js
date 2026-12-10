/**
 * 合批：把多个素材（单张图、动画的每一帧）拼进尽量少、尽量小的大图，并写出各引擎的切图数据。
 * Pure ESM (browser + Node). Returns files like sprite-export.js:
 *   { path, kind: "image", width, height, rgba } | { path, kind: "text", text }
 *
 * buildAtlasExport({ name, items, effects, options })
 *   items: [{ asset: { id, name, pivot, grip?, aim? }, animations: [{ name, fps, loop, frames: [{ rgba, w, h }], hands?, layers? }] }]
 *     hands: one hand point (挂点) per frame { x, y, angle, flip, behind, hidden? }, frame pixels (see shared/hands.js);
 *            hidden = no weapon on that frame
 *     layers: { back: [frame], front: [frame] } — skeleton animations split in two (see sprite-export.js): the body behind
 *            the weapon and the near hand over it. They go into the atlas as <frame>_back / <frame>_front and every engine
 *            draws back → weapon → front. layersError: why they are missing. (frames: "first" = whole pictures only)
 *     fx:    effects the animation fires (baked entries of shared/fx.js, points in frame pixels); their pictures are not packed into the atlas, they get
 *            their own files next to it (fx-export.js). effects: Map key → { clip, front, back, wav }. No fx = every file exactly as before
 *     grip:  a weapon picture's grip { x, y } (pixels) — used for single-picture assets
 *     aim:   where that weapon points in its own picture (degrees clockwise, 0 = right, -45 = up-right; missing = 0)
 *   options: { targets, padding, maxSize, pow2, frames: "all" | "first", unity: { pixelsPerUnit }, godot: { resDir }, lazy }
 *   lazy: the pictures come as { draw() → rgba } instead of rgba, the big texts as { make() → text }: made when they are written (big batches: hundreds of pages)
 *   A frame may also be { w, h, px } (lib/atlas-build.mjs: only the part of it that isn't all zeros, see pixelsOf)
 */
import {
  unityTextureMeta, hash128, asciiId, safeFileName, cleanExportHands, cleanGrip, gripPivot, unityHandLocal, addUnityHandCurves,
  UNITY_HAND_README, godotHandScript, mirrorRgba, luaHand, patchText, ROBLOX_PLACE_WEAPON, HAND_SPACE, GRIP_SPACE, SCALE_SPACE, SIZE_README, anyScale, robloxScaled,
  cleanAim, unityWeaponPrefab, aimWords,
  cleanLayers, layerWarnings, pivotNorm, LAYER_SPACE, addUnityFrontLayer, unityLayerPrefab, UNITY_LAYER_README, godotFrontScript, withFrontLayer
} from "./sprite-export.js";
import { prepareFx, genericFx, FX_SPACE, godotFx, godotFxNode, GODOT_FX_BACK, godotFxReadme, unityFx, addUnityFxEvents, unityFxReadme, robloxFx, withRobloxFx, robloxFxReadme } from "./fx-export.js";

export const ATLAS_TARGETS = ["generic", "roblox", "unity", "godot"];
const num = v => +(+v).toFixed(6);

// ─── packing (MaxRects, best short side fit) ──────────────────────────────────

function maxRectsPack(rects, W, H) {
  let free = [{ x: 0, y: 0, w: W, h: H }], fw = W, fh = H;
  const placed = [];
  for (const r of rects) {
    // (nothing free is that wide or that high: the same answer as looking at every free rect, much faster for a big batch)
    if (r.w > fw || r.h > fh) { placed.push(null); continue; }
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
    fw = 0; fh = 0;
    for (const f of free) { if (f.w > fw) fw = f.w; if (f.h > fh) fh = f.h; }
  }
  return placed;
}

const nextPow2 = v => { let p = 1; while (p < v) p *= 2; return p; };

/**
 * Pack rects {w, h} (already including padding) into pages of at most maxSize.
 * returns [{ w, h, items: [{ index, x, y }] }]
 */
export function packPages(rects, { maxSize = 1024, pow2 = true, padding = 0, tick = null } = {}) {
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
    tick?.(pages.length, left.length);
  }
  return pages;
}

// ─── export ────────────────────────────────────────────────────────────────────

function collectSprites(items, framesMode) {
  const sprites = [], anims = [], weapons = [], layered = [];
  // names become file names (Godot .tres) and keys in every engine: unique, ignoring case (Windows file names)
  const uniq = used => base => { let n = base, k = 2; while (used.has(n.toLowerCase())) n = `${base}_${k++}`; used.add(n.toLowerCase()); return n; };
  const unique = uniq(new Set()), uniqueAnim = uniq(new Set());
  for (const [owner, it] of items.entries()) {
    const base = unique(asciiId(it.asset.name, "") || asciiId(it.asset.id, "sprite"));
    const pivot = it.asset.pivot === "bottom" ? "bottom" : "center";
    const multi = it.animations.length > 1 || it.animations[0].frames.length > 1;
    if (!multi) {
      const f = it.animations[0].frames[0];
      const grip = cleanGrip(it.asset.grip);
      sprites.push({ name: base, asset: it.asset.name, w: f.w, h: f.h, rgba: f.rgba, ...(f.px ? { px: f.px } : {}), pivot, ...(grip ? { grip } : {}) });
      if (grip) weapons.push({ name: base, grip, aim: cleanAim(it.asset.aim), flip: null });
      continue;
    }
    for (const a of it.animations) {
      const animName = uniqueAnim(`${base}_${asciiId(a.name, "anim").toLowerCase()}`);
      const frames = framesMode === "first" ? a.frames.slice(0, 1) : a.frames;
      const hands = cleanExportHands(a.hands, a.frames.length);
      const names = frames.map((f, i) => {
        const nm = unique(`${animName}_${i}`);
        sprites.push({ name: nm, asset: it.asset.name, w: f.w, h: f.h, rgba: f.rgba, ...(f.px ? { px: f.px } : {}), pivot, ...(hands ? { hand: hands[i] } : {}) });
        return nm;
      });
      if (framesMode === "first") continue;
      const anim = { name: animName, fps: a.fps, loop: a.loop !== false, frames: names, hands, owner, base, ...(a.fx?.length ? { fx: a.fx } : {}) };
      anims.push(anim);
      const layers = cleanLayers(a.layers, a.frames);
      if (layers) layered.push({ anim, layers, asset: it.asset.name, pivot });
    }
  }
  // skeleton layers: two more pictures per frame, named after all the others (so nothing else changes its name)
  for (const { anim, layers, asset, pivot } of layered) {
    anim.layers = {};
    for (const L of ["back", "front"]) {
      anim.layers[L] = layers[L].map((f, i) => {
        const nm = unique(`${anim.frames[i]}_${L}`);
        sprites.push({ name: nm, asset, w: f.w, h: f.h, rgba: f.rgba, ...(f.px ? { px: f.px } : {}), pivot, layer: L, of: anim.frames[i] });
        return nm;
      });
    }
  }
  // Roblox can't mirror an ImageLabel: its pages also get a mirrored copy of every weapon (named after all the others)
  const flips = weapons.map(w => {
    const s = sprites.find(x => x.name === w.name);
    w.flip = unique(`${w.name}_flip`);
    const { px: _, ...plain } = s;
    return { ...plain, name: w.flip, rgba: mirrorRgba(pixelsOf(s), s.w, s.h), grip: { x: +(s.w - s.grip.x).toFixed(6), y: s.grip.y } };
  });
  return { sprites, anims, weapons, flips };
}

/** a frame's pixels: px = { x, y, w, h, rgba } is the part of it that isn't all zeros (the rest is) */
export function pixelsOf(s) {
  if (s.rgba || !s.px) return s.rgba;
  const out = new Uint8ClampedArray(s.w * s.h * 4), p = s.px;
  for (let y = 0; y < p.h; y++) out.set(p.rgba.subarray(y * p.w * 4, (y + 1) * p.w * 4), ((p.y + y) * s.w + p.x) * 4);
  return out;
}
function drawPage(page, sprites) {
  const rgba = new Uint8ClampedArray(page.w * page.h * 4);
  for (const it of page.items) {
    const s = sprites[it.index], p = !s.rgba && s.px;
    if (p) { for (let y = 0; y < p.h; y++) rgba.set(p.rgba.subarray(y * p.w * 4, (y + 1) * p.w * 4), ((it.y + p.y + y) * page.w + it.x + p.x) * 4); continue; }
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

/** PixelAtlas with weapons on the hand points: the same API plus h:Attach / h:Detach and PixelAtlas.weapon */
const ROBLOX_ATLAS_LUA_HANDS = patchText(ROBLOX_ATLAS_LUA, [
  [`--   local h = PixelAtlas.play(imageLabel, data, "hero_walk_down")  -- an animation; h:Stop()
`, `--   local h = PixelAtlas.play(imageLabel, data, "hero_walk_down")  -- an animation; h:Stop()
--   h:Attach(weaponLabel, PixelAtlas.weapon(data, "sword"))  -- a weapon of this atlas follows the hand point (挂点)
--   h:Attach(weaponLabel, require(path.to.<weapon>_weapon))   -- or a weapon exported on its own
--   h:Detach()
-- The weapon ImageLabel is moved next to the body (same Parent): it can then be drawn behind it (ZIndex - 1) or in
-- front (ZIndex + 1). Frames whose hand is mirrored show the weapon's mirrored picture. The body may use any
-- Position / AnchorPoint / Size; keep its Rotation 0 and don't put it in a UIListLayout / UIGridLayout.
`],
  [`local PixelAtlas = {}
`, `local PixelAtlas = {}

${ROBLOX_PLACE_WEAPON}
-- for your own animation code: PixelAtlas.placeWeapon(body, frameW, frameH, hand, weaponLabel, weaponInfo)
PixelAtlas.placeWeapon = placeWeapon

-- a weapon inside this atlas → the info for h:Attach (its mirrored copy is in the atlas too)
function PixelAtlas.weapon(data: any, name: string): any
	local wpn = data.weapons and data.weapons[name]
	assert(wpn, "PixelAtlas: no weapon " .. tostring(name))
	local s, f = data.sprites[name], data.sprites[wpn.flip]
	return {
		image = data.pages[s[1]],
		rect = { s[2], s[3] },
		flipImage = data.pages[f[1]],
		flipRect = { f[2], f[3] },
		size = { s[4], s[5] },
		grip = wpn.grip,
		aim = wpn.aim or 0,
	}
end
`],
  [`export type Handle = { Stop: (self: Handle) -> () }`, `export type Handle = {
	Stop: (self: Handle) -> (),
	Attach: (self: Handle, weapon: ImageLabel, info: any) -> (),
	Detach: (self: Handle) -> (),
}`],
  [`	local t, alive = 0, true
	PixelAtlas.show(label, data, frames[1])
`, `	local t, alive = 0, true
	local weapon: ImageLabel? = nil
	local weaponInfo: any = nil
	local current = 1
	local function show(i: number)
		PixelAtlas.show(label, data, frames[i])
		current = i
		if weapon then
			local s = data.sprites[frames[i]]
			placeWeapon(label, s[4], s[5], anim.hands and anim.hands[i], weapon, weaponInfo)
		end
	end
	show(1)
`],
  [`		PixelAtlas.show(label, data, frames[i])
	end)`, `		show(i)
	end)`],
  [`		conn:Disconnect()
	end
	return handle :: Handle`, `		conn:Disconnect()
	end
	function handle:Attach(w: ImageLabel, info: any)
		weapon, weaponInfo = w, info
		if w.Parent ~= label.Parent then
			w.Parent = label.Parent
		end
		w.ResampleMode = Enum.ResamplerMode.Pixelated
		show(current)
	end
	function handle:Detach()
		weapon = nil
	end
	return handle :: Handle`]
]);

/** PixelAtlas with skeleton layers: data.fronts[sprite] = the picture of the near hand, drawn over the weapon */
const ROBLOX_ATLAS_LUA_LAYERS = withFrontLayer(ROBLOX_ATLAS_LUA_HANDS, "PixelAtlas", [
  [`	label.ImageRectSize = Vector2.new(s[4], s[5])
	label.ResampleMode = Enum.ResamplerMode.Pixelated
`, `	label.ImageRectSize = Vector2.new(s[4], s[5])
	label.ResampleMode = Enum.ResamplerMode.Pixelated
	local f = data.fronts and data.fronts[name] and data.sprites[data.fronts[name]]
	if f then
		placeFront(label, data.pages[f[1]], f[2], f[3], f[4], f[5])
	else
		placeFront(label, nil, 0, 0, 0, 0)
	end
`]
]);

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

export function buildAtlasExport({ name, items, effects = null, options = {} }) {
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
  const { sprites, anims, weapons, flips } = collectSprites(items, o.frames);
  // skeleton layers: the animations that have them, and the other animations of the same assets (Front is hidden there)
  const layerAnims = anims.filter(a => a.layers), hasLayers = layerAnims.length > 0;
  const owners = new Set(layerAnims.map(a => a.owner)), plainAnims = anims.filter(a => owners.has(a.owner) && !a.layers);
  // the layered characters: [{ base, anims }] — each gets a ready body (Unity prefab / Godot scene)
  const bodies = [...owners].map(o => ({ base: anims.find(a => a.owner === o).base, anims: anims.filter(a => a.owner === o) }));
  const namesOf = list => list.map(a => a.name).join("、");
  // Roblox pages also hold the mirrored weapons (ImageLabels can't mirror); of layered frames only the two layers
  // (the sprite with the frame's own name is the back layer, fronts = the picture over it)
  const backOf = new Map(sprites.filter(s => s.layer === "back").map(s => [s.of, s])), fronts = sprites.filter(s => s.layer === "front");
  const layeredRoblox = hasLayers ? sprites.filter(s => s.layer !== "back").map(s => (backOf.has(s.name) ? { ...s, rgba: backOf.get(s.name).rgba, px: backOf.get(s.name).px } : s)) : sprites;
  const spritesRoblox = flips.length ? [...layeredRoblox, ...flips] : layeredRoblox;
  const hasHands = sprites.some(s => s.hand), hasScale = anyScale(anims);
  const anyHidden = anims.some(a => a.hands?.some(h => h.hidden));
  // effects fired by the animations: the characters that have some, with or without layers, get a ready body
  const fxAll = anims.some(a => a.fx) ? prepareFx(anims.map(a => ({ ...a, id: a.name, fps: Math.max(0.001, +a.fps || 1), count: a.frames.length })), effects) : null, fx = fxAll?.effects.length ? fxAll : null;
  const fires = a => fx?.anims.get(a.name), fxOwners = new Set(anims.filter(fires).map(a => a.owner));
  const fxBodies = [...fxOwners].filter(o => !owners.has(o)).map(o => ({ base: anims.find(a => a.owner === o).base, anims: anims.filter(a => a.owner === o) }));
  const files = [], summary = { name: base, sprites: sprites.length, animations: anims.length, targets: [] };

  const makePages = (max, list) => {
    const rects = list.map(s => ({ w: s.w + o.padding, h: s.h + o.padding }));
    const pages = packPages(rects, { maxSize: max, pow2: o.pow2, padding: o.padding, tick: o.say && ((n, left) => o.say({ step: "pack", i: list.length - left, n: list.length, pages: n })) });
    return pages.map((p, k) => ({ ...p, file: pages.length > 1 ? `${id}_${k + 1}.png` : `${id}.png`, ...(o.lazy ? { draw: () => drawPage(p, list) } : { rgba: drawPage(p, list) }) }));
  };
  // Roblox shrinks images larger than 1024, so its pages never exceed 1024
  const robloxOwn = o.targets.includes("roblox") && (o.maxSize > 1024 || flips.length > 0 || hasLayers);
  const pagesMain = !robloxOwn || o.targets.some(t => t !== "roblox") ? makePages(o.maxSize, sprites) : null;
  let pagesRoblox = pagesMain;
  if (robloxOwn) {
    try { pagesRoblox = makePages(Math.min(1024, o.maxSize), spritesRoblox); } catch (e) { throw o.maxSize > 1024 ? new Error(`Roblox 的大图最大只能 1024：${e.message}`) : e; }
  }
  const where = pages => {
    const m = new Map();
    pages.forEach((p, k) => p.items.forEach(it => m.set(it.index, { page: k, x: it.x, y: it.y })));
    return m;
  };
  const fill = (pages, list = sprites) => {
    const used = list.reduce((s, sp) => s + sp.w * sp.h, 0);
    return Math.round(used / pages.reduce((s, p) => s + p.w * p.h, 0) * 100);
  };
  const byName = new Map(sprites.map(s => [s.name, s])), indexOf = new Map(sprites.map((s, i) => [s.name, i]));

  for (const t of o.targets) {
    o.say?.({ step: "data", target: t });
    const pages = t === "roblox" ? pagesRoblox : pagesMain;
    const list = t === "roblox" ? spritesRoblox : sprites;
    const loc = where(pages);
    const dir = t === "generic" ? "generic" : `${t}/${id}`;
    for (const p of pages) files.push({ path: `${dir}/${p.file}`, kind: "image", width: p.w, height: p.h, ...(p.draw ? { draw: p.draw } : { rgba: p.rgba }) });

    if (t === "generic") {
      const gen = fx && genericFx(fx, anims, { dir: "generic", gap: o.padding, scale: 1 }), fxOf = a => gen?.fxOf({ id: a.name, fps: Math.max(0.001, +a.fps || 1) });
      if (gen) files.push(...gen.files);
      const layerOf = new Map(layerAnims.flatMap(a => a.frames.map((f, i) => [f, { back: a.layers.back[i], front: a.layers.front[i] }])));
      const pixelAnimations = anims.map(a => ({ name: a.name, fps: a.fps, loop: a.loop, frames: a.frames, ...(a.hands ? { hands: a.hands } : {}), ...(a.layers ? { layers: a.layers } : {}), ...(fxOf(a) ? { fx: fxOf(a) } : {}) }));
      pages.forEach((p, k) => {
        const frames = {};
        sprites.forEach((s, i) => {
          const L = loc.get(i);
          if (L.page !== k) return;
          frames[s.name] = { frame: { x: L.x, y: L.y, w: s.w, h: s.h }, rotated: false, trimmed: false, spriteSourceSize: { x: 0, y: 0, w: s.w, h: s.h }, sourceSize: { w: s.w, h: s.h }, pivot: { x: 0.5, y: s.pivot === "bottom" ? 1 : 0.5 }, ...(s.hand ? { hand: s.hand } : {}), ...(layerOf.has(s.name) ? { layers: layerOf.get(s.name) } : {}) };
        });
        const json = {
          frames,
          animations: Object.fromEntries(anims.filter(a => a.frames.every(f => loc.get(indexOf.get(f)).page === k)).map(a => [a.name, a.frames])),
          meta: {
            app: "PixelPipeline", image: p.file, format: "RGBA8888", size: { w: p.w, h: p.h }, scale: "1", pages: pages.map(q => q.file),
            pixelAnimations,
            ...(gen ? { effects: gen.effects, fxSpace: FX_SPACE } : {}),
            ...(hasHands ? { handSpace: HAND_SPACE } : {}),
            ...(hasScale ? { scaleSpace: SCALE_SPACE } : {}),
            ...(hasLayers ? { layerOrder: ["back", "weapon", "front"], layerSpace: LAYER_SPACE } : {}),
            ...(weapons.length ? { pixelGrips: Object.fromEntries(weapons.map(w => [w.name, w.grip])), pixelAims: Object.fromEntries(weapons.map(w => [w.name, w.aim])), gripSpace: GRIP_SPACE } : {})
          }
        };
        // (every page has all the animations: hundreds of pages are made into text only when they are written)
        files.push({ path: `generic/${p.file.replace(/\.png$/, ".json")}`, kind: "text", ...(o.lazy ? { make: () => JSON.stringify(json, null, 2) } : { text: JSON.stringify(json, null, 2) }) });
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
          // a weapon's pivot is its grip, so a SpriteRenderer under "Hand" holds it there
          const sp = { name: s.name, x: L.x, y: p.h - L.y - s.h, w: s.w, h: s.h, internalId: 21300000 + list.length * 2, spriteId: hash128(`pixelpipeline:atlas:${id}:${s.name}`), pivot: s.grip ? gripPivot(s.grip, s.w, s.h) : s.pivot };
          list.push(sp);
          spriteIds.set(s.name, { guid, internalId: sp.internalId });
        });
        files.push({ path: `${dir}/${p.file}.meta`, kind: "text", text: unityTextureMeta({ guid, sprites: list, single: false, ppu, texW: p.w, texH: p.h, pivot: "center" }) });
      });
      const ufx = fx && unityFx(fx, { dir, id, ppu, gap: o.padding, seed: `atlas:${id}` }), fired = new Map();
      if (ufx) files.push(...ufx.files);
      // the component of one character: its fires in the order its clips count them
      const fxPart = b => (ufx && fxOwners.has(b.anims[0].owner) ? (comp, go) => ufx.component(comp, go, b.anims.map(a => { const s = byName.get(a.frames[0]); return { id: a.name, fps: Math.max(0.001, +a.fps || 1), loop: a.loop, w: s.w, h: s.h, pivot: pivotNorm(s.pivot) }; })) : null);
      for (const a of anims) {
        let text = unityClip(a.name, (a.layers ? a.layers.back : a.frames).map(f => spriteIds.get(f)), a.fps, a.loop);
        if (a.hands) {
          const f = Math.max(0.001, +a.fps || 1);
          text = addUnityHandCurves(text, a.frames.map((fn, i) => { const s = byName.get(fn); return unityHandLocal(a.hands[i], { w: s.w, h: s.h, pivot: s.pivot, ppu }); }), a.frames.map((_, i) => num(i / f)), { active: anyHidden });
        }
        if (owners.has(a.owner)) {
          // the child "Front" shows the front layer; the same character's animations without layers switch it off
          const f = Math.max(0.001, +a.fps || 1);
          text = addUnityFrontLayer(text, {
            sprites: a.layers ? a.layers.front.map(n => spriteIds.get(n)) : null, times: a.frames.map((_, i) => num(i / f)),
            active: plainAnims.some(b => b.owner === a.owner) ? (a.layers ? 1 : 0) : null
          });
        }
        if (fires(a)) { const n = fired.get(a.owner) || 0; text = addUnityFxEvents(text, fires(a), Math.max(0.001, +a.fps || 1), n); fired.set(a.owner, n + fires(a).length); }
        files.push({ path: `${dir}/${a.name}.anim`, kind: "text", text });
        files.push({ path: `${dir}/${a.name}.anim.meta`, kind: "text", text: `fileFormatVersion: 2\nguid: ${hash128(`pixelpipeline:atlas:anim:${id}:${a.name}`)}\nNativeFormatImporter:\n  externalObjects: {}\n  mainObjectFileID: 7400000\n  userData: \n  assetBundleName: \n  assetBundleVariant: \n` });
      }
      // a sprite can't hold a rotation: each weapon also gets a prefab turned by its aim (rotation Z = aim)
      for (const w of weapons) {
        const s = byName.get(w.name), ref = spriteIds.get(w.name);
        const pf = unityWeaponPrefab({ name: w.name, sprite: { fileID: ref.internalId, guid: ref.guid }, aim: w.aim, size: [s.w / ppu, s.h / ppu], seed: `atlas:${id}:${w.name}` });
        files.push({ path: `${dir}/weapons/${w.name}.prefab`, kind: "text", text: pf.prefab });
        files.push({ path: `${dir}/weapons/${w.name}.prefab.meta`, kind: "text", text: pf.meta });
      }
      for (const b of bodies) {
        const a = b.anims.find(x => x.layers), s = byName.get(a.layers.back[0]), ref = n => ({ fileID: spriteIds.get(n).internalId, guid: spriteIds.get(n).guid });
        const pf = unityLayerPrefab({ name: b.base, back: ref(a.layers.back[0]), front: ref(a.layers.front[0]), size: [s.w / ppu, s.h / ppu], seed: `atlas:${id}:${b.base}`, component: fxPart(b) });
        files.push({ path: `${dir}/bodies/${b.base}.prefab`, kind: "text", text: pf.prefab });
        files.push({ path: `${dir}/bodies/${b.base}.prefab.meta`, kind: "text", text: pf.meta });
      }
      for (const b of fxBodies) {
        const s = byName.get(b.anims[0].frames[0]), ref = spriteIds.get(s.name);
        const pf = unityLayerPrefab({ name: b.base, back: { fileID: ref.internalId, guid: ref.guid }, front: null, size: [s.w / ppu, s.h / ppu], seed: `atlas:${id}:${b.base}`, component: fxPart(b) });
        files.push({ path: `${dir}/bodies/${b.base}.prefab`, kind: "text", text: pf.prefab });
        files.push({ path: `${dir}/bodies/${b.base}.prefab.meta`, kind: "text", text: pf.meta });
      }
      const handAnims = anims.filter(a => a.hands);
      const extra = [
        ...(weapons.length ? [
          `\n武器（${weapons.map(w => w.name).join("、")}）的轴心在握点上：放到人物的 Hand 子物体下面，位置 0，旋转 Z 填下面的数，握点就正好在手上：`,
          ...weapons.map(w => `  ${w.name}：旋转 Z = ${w.aim}（图本来${aimWords(w.aim)}，这样转过来才朝 Hand 指的方向）`),
          `更省事：weapons/ 里每把武器有一个 .prefab，直接拖到 Hand 下面，位置 0、旋转 Z 已经填好。`
        ] : []),
        ...(handAnims.length ? [`\n带挂点的动画：${handAnims.map(a => a.name).join("、")}。`, ...UNITY_HAND_README(ppu, anyHidden), ...(hasScale ? [SIZE_README] : [])] : []),
        ...(hasLayers ? [`\n大图里带 _back 的小图是身后层，_front 是前手层，不带的还是完整的一张（不带武器时直接用）。`, ...UNITY_LAYER_README(namesOf(layerAnims), namesOf(plainAnims), bodies.map(b => `bodies/${b.base}.prefab`).join("、"))] : [])
      ];
      files.push({ path: `${dir}/README.txt`, kind: "text", text: `${name} → Unity\n\n把 ${id} 文件夹整个拖进 Assets（.meta 一起）。${sprites.length} 张小图拼在 ${pages.map(p => `${p.file}（${p.w}x${p.h}）`).join("、")} 里，已经切好：贴图设成 Sprite（多张）、Point 过滤、不压缩，Pixels Per Unit = ${ppu}；轴心按素材库里每个素材设的（脚底或中心）。点开大图左边的小三角就能看到每张小图，直接拖进场景。${anims.length ? `\n每段动画一个 .anim（${anims.length} 个），拖到带 SpriteRenderer 的物体上，或放进 Animator Controller。` : ""}${extra.join("\n")}${ufx ? `\n${unityFxReadme(fx, [...bodies, ...fxBodies].filter(b => fxOwners.has(b.anims[0].owner)).map(b => `bodies/${b.base}.prefab`).join("、"), ufx.cls).join("\n")}` : ""}` });
      summary.targets.push({ target: "unity", pages: pages.length, sprites: sprites.length, clips: anims.length, ppu });
    }

    if (t === "godot") {
      const resDir = String(o.godot.resDir).replace(/\/+$/, "") + `/${id}`;
      sprites.forEach((s, i) => {
        const L = loc.get(i);
        files.push({ path: `${dir}/sprites/${s.name}.tres`, kind: "text", text: `[gd_resource type="AtlasTexture" load_steps=2 format=3]\n\n[ext_resource type="Texture2D" path="${resDir}/${pages[L.page].file}" id="1_tex"]\n\n[resource]\natlas = ExtResource("1_tex")\nregion = Rect2(${L.x}, ${L.y}, ${s.w}, ${s.h})\n` });
      });
      // a weapon: Sprite2D whose origin is the grip (put it under the Hand node)
      for (const w of weapons) {
        // turned by -aim (clockwise, around the origin = the grip) so it points right inside Hand
        files.push({ path: `${dir}/weapons/${w.name}.tscn`, kind: "text", text: `[gd_scene load_steps=2 format=3]\n\n[ext_resource type="AtlasTexture" path="${resDir}/sprites/${w.name}.tres" id="1_tex"]\n\n[node name="${w.name}" type="Sprite2D"]\ntexture_filter = 1\ntexture = ExtResource("1_tex")\ncentered = false\noffset = Vector2(${num(-w.grip.x)}, ${num(-w.grip.y)})\n${w.aim ? `rotation_degrees = ${Number.isInteger(-w.aim) ? `${-w.aim}.0` : -w.aim}\n` : ""}` });
      }
      const handAnims = anims.filter(a => a.hands);
      const handScript = handAnims.length ? `${id}_hand.gd` : null;
      if (handScript) files.push({ path: `${dir}/${handScript}`, kind: "text", text: godotHandScript(`the atlas "${name}"`, handAnims.map(a => [a.name, a.hands])) });
      if (anims.length) {
        const exts = pages.map((p, k) => `[ext_resource type="Texture2D" path="${resDir}/${p.file}" id="${k + 1}_tex"]`);
        // SpriteFrames of these animations; pick: an animation → the sprite names to show
        const framesTres = (list, pick) => {
          const subs = [], animText = [];
          let n = 0;
          for (const a of list) {
            const fr = pick(a).map(fn => {
              const i = indexOf.get(fn) ?? -1, L = loc.get(i), s = sprites[i];
              const sid = `AtlasTexture_${n++}`;
              subs.push(`[sub_resource type="AtlasTexture" id="${sid}"]\natlas = ExtResource("${L.page + 1}_tex")\nregion = Rect2(${L.x}, ${L.y}, ${s.w}, ${s.h})\n`);
              return `{\n"duration": 1.0,\n"texture": SubResource("${sid}")\n}`;
            });
            animText.push(`{\n"frames": [${fr.join(", ")}],\n"loop": ${a.loop ? "true" : "false"},\n"name": &"${a.name}",\n"speed": ${num(a.fps)}\n}`);
          }
          return `[gd_resource type="SpriteFrames" load_steps=${pages.length + n + 1} format=3]\n\n${exts.join("\n")}\n\n${subs.join("\n")}\n[resource]\nanimations = [${animText.join(", ")}]\n`;
        };
        files.push({ path: `${dir}/${id}_animations.tres`, kind: "text", text: framesTres(anims, a => a.frames) });
        if (fx) files.push(...godotFx(fx, { dir, stem: `${id}_fx`, title: `the atlas "${name}"`, gap: o.padding }));
        for (const b of fxBodies) {
          const first = b.anims[0], s = byName.get(first.frames[0]), hand = handScript && b.anims.some(a => a.hands);
          files.push({ path: `${dir}/bodies/${b.base}.tres`, kind: "text", text: framesTres(b.anims, a => a.frames) });
          files.push({
            path: `${dir}/bodies/${b.base}.tscn`, kind: "text", text: `[gd_scene load_steps=${hand ? 4 : 3} format=3]

[ext_resource type="SpriteFrames" path="${resDir}/bodies/${b.base}.tres" id="1_frames"]
${hand ? `[ext_resource type="Script" path="${resDir}/${handScript}" id="2_hand"]\n` : ""}[ext_resource type="Script" path="${resDir}/${id}_fx.gd" id="5_fx"]

[node name="${b.base}" type="AnimatedSprite2D"]
texture_filter = 1
sprite_frames = ExtResource("1_frames")
animation = &"${first.name}"
autoplay = "${first.name}"
offset = Vector2(0, ${num(s.pivot === "bottom" ? -s.h / 2 : 0)})
${GODOT_FX_BACK}${hand ? `\n[node name="Hand" type="Node2D" parent="."]\nscript = ExtResource("2_hand")\n` : ""}${godotFxNode("5_fx")}`
          });
        }
        // skeleton layers: a ready scene per character — body (back layer) → Hand → Front (front layer, follows the body)
        if (hasLayers) files.push({ path: `${dir}/${id}_front.gd`, kind: "text", text: godotFrontScript(`the atlas "${name}"`) });
        for (const b of bodies) {
          const first = b.anims[0], s = byName.get(first.frames[0]), lay = b.anims.filter(a => a.layers), hand = handScript && b.anims.some(a => a.hands);
          const offset = `offset = Vector2(0, ${num(s.pivot === "bottom" ? -s.h / 2 : 0)})`;
          files.push({ path: `${dir}/bodies/${b.base}_back.tres`, kind: "text", text: framesTres(b.anims, a => (a.layers ? a.layers.back : a.frames)) });
          files.push({ path: `${dir}/bodies/${b.base}_front.tres`, kind: "text", text: framesTres(lay, a => a.layers.front) });
          files.push({
            path: `${dir}/bodies/${b.base}.tscn`, kind: "text", text: `[gd_scene load_steps=${(hand ? 5 : 4) + (fxOwners.has(first.owner) ? 1 : 0)} format=3]

[ext_resource type="SpriteFrames" path="${resDir}/bodies/${b.base}_back.tres" id="1_frames"]
${hand ? `[ext_resource type="Script" path="${resDir}/${handScript}" id="2_hand"]\n` : ""}[ext_resource type="SpriteFrames" path="${resDir}/bodies/${b.base}_front.tres" id="3_front"]
[ext_resource type="Script" path="${resDir}/${id}_front.gd" id="4_front"]
${fxOwners.has(first.owner) ? `[ext_resource type="Script" path="${resDir}/${id}_fx.gd" id="5_fx"]\n` : ""}
[node name="${b.base}" type="AnimatedSprite2D"]
texture_filter = 1
sprite_frames = ExtResource("1_frames")
animation = &"${first.name}"
autoplay = "${first.name}"
${offset}
${fxOwners.has(first.owner) ? GODOT_FX_BACK : ""}${hand ? `\n[node name="Hand" type="Node2D" parent="."]\nscript = ExtResource("2_hand")\n` : ""}
[node name="Front" type="AnimatedSprite2D" parent="."]
${first.layers ? "" : "visible = false\n"}sprite_frames = ExtResource("3_front")
animation = &"${lay[0].name}"
${offset}
script = ExtResource("4_front")
${fxOwners.has(first.owner) ? godotFxNode("5_fx") : ""}`
          });
        }
      }
      const extra = [
        ...(weapons.length ? [`\nweapons/ 里是武器场景（${weapons.map(w => w.name).join("、")}）：Sprite2D，原点就是握点（centered 关掉、offset = -握点）。放到人物的 Hand 节点下面，位置 0。`,
          ...weapons.filter(w => w.aim).map(w => `  ${w.name} 的图本来${aimWords(w.aim)}，场景里已经设了 rotation_degrees = ${-w.aim}，这样它才朝 Hand 指的方向（别改它，Hand 自己会转）。`)] : []),
        ...(handScript ? [`\n挂武器（挂点）：给播放 ${id}_animations.tres 的 AnimatedSprite2D 加一个子节点 Node2D，名字叫 Hand，挂上 ${handScript}（里面是每段动画每一帧手的位置），再把武器场景放到 Hand 下面。`,
          `Hand 每帧跟着当前动画、当前帧改位置（会照顾 centered / offset / flip_h）、角度（rotation_degrees）、左右翻转（scale.x = -1）；武器该在身体后面时打开 show_behind_parent。`,
          `带挂点的动画：${handAnims.map(a => a.name).join("、")}；其他动画里 Hand 会藏起来${anyHidden ? "，不拿武器的帧（比如死亡）也会" : ""}。`, ...(hasScale ? [SIZE_README] : [])] : []),
        ...(hasLayers ? [`\n骨骼动画分了两层（${namesOf(layerAnims)}）：武器要夹在身体和前面那只手中间。${bodies.map(b => `bodies/${b.base}.tscn`).join("、")} 是搭好的人物，直接用，武器场景放到它的 Hand 下面：`,
          `  身体（AnimatedSprite2D，${bodies.map(b => `${b.base}_back.tres`).join("、")}）放身后层；排在 Hand 后面的 Front 放前手层（${bodies.map(b => `${b.base}_front.tres`).join("、")} + ${id}_front.gd），每帧跟身体放同一段动画、同一帧，画在武器上面。`,
          `  武器该在身体后面的帧身后层是空的，整个身体都在 Front 里。${plainAnims.length ? `没分层的动画（${namesOf(plainAnims)}）会把 Front 藏起来。` : ""}${id}_animations.tres 里还是完整的一张（不带武器时用）。`] : [])
      ];
      files.push({ path: `${dir}/README.txt`, kind: "text", text: `${name} → Godot 4\n\n把 ${id} 文件夹整个放进 ${String(o.godot.resDir).replace(/\/+$/, "")}（放好以后大图的路径是 ${resDir}/${pages[0].file}，路径不对 Godot 就找不到图）。sprites/ 里每个 .tres 是一张切好的小图（AtlasTexture），直接拖到 Sprite2D 的 texture。${anims.length ? `\n${id}_animations.tres 是动画（SpriteFrames），给 AnimatedSprite2D 用。` : ""}\n记得把节点的 Texture Filter 设成 Nearest（或者在项目设置里把默认贴图过滤改成 Nearest）。${extra.join("\n")}${fx ? `\n${godotFxReadme(fx, [...bodies, ...fxBodies].filter(b => fxOwners.has(b.anims[0].owner)).map(b => `bodies/${b.base}.tscn`).join("、"), `${id}_fx.gd`).join("\n")}` : ""}` });
      summary.targets.push({ target: "godot", resDir, sprites: sprites.length });
    }

    if (t === "roblox") {
      const withHands = hasHands || weapons.length > 0 || hasLayers;
      const rfx = fx && robloxFx(fx, { dir, base: id, gap: o.padding, max: Math.min(1024, o.maxSize) });
      if (rfx) files.push(...rfx.files);
      const lua = `-- generated by PixelPipeline: ${name}
-- upload the atlas PNG(s) and put their ids into pages (same order)
${hasHands ? `-- hands = the hand point (挂点) of every frame: frame pixels from its top-left corner, y down; angle in degrees clockwise
-- (0 = the weapon points right); flip = weapon drawn mirrored; behind = weapon drawn behind the body;
-- hidden = true: no weapon on this frame
${hasScale ? "-- scale = the weapon drawn that many times bigger around the grip (only where it isn't 1)\n" : ""}` : ""}${hasLayers ? `-- fronts: skeleton animations are split in two layers — the sprite with the frame's name is the body behind the weapon,
-- fronts[name] is the near arm / hand drawn over the weapon (PixelAtlas draws body → weapon → front by itself)
` : ""}return {
	pages = {
${pages.map(p => `		"rbxassetid://0", -- ${p.file}`).join("\n")}
	},
	-- name = { page, x, y, w, h }
	sprites = {
${list.map((s, i) => { const L = loc.get(i); return `		["${s.name}"] = { ${L.page + 1}, ${L.x}, ${L.y}, ${s.w}, ${s.h} },`; }).join("\n")}
	},
	animations = {
${anims.map(a => `		["${a.name}"] = { fps = ${num(a.fps)}, loop = ${a.loop ? "true" : "false"}, frames = { ${a.frames.map(f => `"${f}"`).join(", ")} }${a.hands ? `, hands = { ${a.hands.map(luaHand).join(", ")} }` : ""}${rfx?.fires(a.name) ? `, fx = ${rfx.fires(a.name)}` : ""} },`).join("\n")}
	},${weapons.length ? `
	-- weapon = { grip = { x, y } (the point the hand holds, pixels from the sprite's top-left), aim = where it points in
	-- the picture (degrees clockwise, 0 = right, -45 = up-right; it turns by angle - aim), flip = its mirrored copy }
	weapons = {
${weapons.map(w => `		["${w.name}"] = { grip = { ${w.grip.x}, ${w.grip.y} }, aim = ${w.aim}, flip = "${w.flip}" },`).join("\n")}
	},` : ""}${hasLayers ? `
	-- frame = the sprite drawn over it (and over the weapon)
	fronts = {
${fronts.map(s => `		["${s.of}"] = "${s.name}",`).join("\n")}
	},` : ""}
${rfx ? rfx.table : ""}}
`;
      files.push({ path: `${dir}/${id}_atlas.lua`, kind: "text", text: lua });
      files.push({ path: `${dir}/PixelAtlas.lua`, kind: "text", text: (hasScale ? robloxScaled : t => t)(rfx ? withRobloxFx(ROBLOX_ATLAS_LUA_LAYERS, "PixelAtlas", "data.sprites[frames[1]][4], data.sprites[frames[1]][5]") : hasLayers ? ROBLOX_ATLAS_LUA_LAYERS : withHands ? ROBLOX_ATLAS_LUA_HANDS : ROBLOX_ATLAS_LUA) });
      const extra = withHands ? `\n4. 挂武器（挂点）：local h = PixelAtlas.play(身体的 ImageLabel, data, "动画名")，再 h:Attach(武器的 ImageLabel, ${weapons.length ? `PixelAtlas.weapon(data, "${weapons[0].name}")` : "require(武器_weapon)"})。\n   武器会被放到身体旁边（同一个 Parent），每帧按手的位置、角度摆好；该在身体后面的帧 ZIndex 比身体小 1，前面的帧大 1；手朝反方向（flip）的帧换成镜像那张（${weapons.length ? `合批里的 ${weapons.map(w => w.flip).join("、")}` : "武器自己导出的 _flip.png"}）。h:Detach() 取下。${anyHidden ? "不拿武器的帧（比如死亡）武器会藏起来。" : ""}身体的 Rotation 保持 0，也别放进 UIListLayout / UIGridLayout。${hasScale ? `\n${SIZE_README}` : ""}` : "";
      const extraLayers = hasLayers ? `\n5. 骨骼动画分了两层（${namesOf(layerAnims)}）：身体的 ImageLabel 显示身后层，PixelAtlas 在它旁边（同一个 Parent）自动建一个 <身体名字>_Front 显示前手层，ZIndex 比身体大 2（武器是 ±1），所以是 身体 → 武器 → 前手；位置、大小、Visible、颜色一直跟着身体，身体删掉它也删掉，换成没分层的动画或小图时它会藏起来。\n   别在身体里面放 UIAspectRatioConstraint / UIScale（前手层学不到），放在外面那层 Frame 上；几个人物会叠在一起时，每个人物放进自己的 Frame。几份合批共用一个 PixelAtlas 时用这一份。` : "";
      files.push({ path: `${dir}/README.txt`, kind: "text", text: `${name} → Roblox\n\n${list.length} 张小图拼成 ${pages.length} 张大图：${pages.map(p => `${p.file}（${p.w}x${p.h}）`).join("、")}。\n1. 上传大图，按顺序把编号填进 ${id}_atlas.lua 的 pages。\n2. ${id}_atlas.lua 和 PixelAtlas.lua 建成 ModuleScript。\n3. PixelAtlas.show(ImageLabel, require(${id}_atlas), "小图名字")；动画用 PixelAtlas.play(...)。会自动设 ResampleMode = Pixelated。${extra}${extraLayers}${rfx ? `\n${robloxFxReadme(fx, { base: id, sheets: rfx.sheets, player: "PixelAtlas", data: `${id}_atlas.lua` }).join("\n")}` : ""}` });
      summary.targets.push({ target: "roblox", pages: pages.map(p => [p.w, p.h]) });
    }
  }
  const warnings = [...items.flatMap(it => layerWarnings(it.animations).map(w => `${it.asset.name}：${w}`)), ...(fxAll?.warnings || [])];
  if (fx) { summary.fxAnimations = fx.anims.size; summary.effects = fx.effects.map(e => e.name); }
  if (hasLayers) summary.layerAnimations = layerAnims.length;
  if (warnings.length && o.frames !== "first") summary.warnings = warnings;
  const shown = pagesMain || pagesRoblox;
  summary.pages = shown.map(p => ({ file: p.file, w: p.w, h: p.h }));
  summary.fill = fill(shown, pagesMain ? sprites : spritesRoblox);
  return { files, summary };
}
