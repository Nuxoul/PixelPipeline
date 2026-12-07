/**
 * Export pixel sprites (a still image, or several named animations) to game engines.
 * Pure ESM — runs in Node and the browser. Returns files; the caller writes them:
 *   { path, kind: "image", width, height, rgba } | { path, kind: "text", text }
 *
 * input:
 *   name          display name
 *   exportName    file / folder name (ASCII recommended)
 *   animations    [{ name, fps, loop, frames: [{ rgba, w, h }] }]   — a still image = one animation, one frame
 *   pivot         "center" | "bottom"   (bottom = feet on the bottom edge)
 *   options       { targets, scale, padding, unity: { pixelsPerUnit }, godot: { resDir }, roblox: { maxTexture } }
 */

export const SPRITE_TARGETS = ["generic", "roblox", "unity", "godot"];

export const DEFAULT_SPRITE_OPTIONS = Object.freeze({
  targets: ["generic", "roblox", "unity", "godot"],
  scale: 4,            // extra nearest-neighbour enlarged copy for generic (1 = none)
  padding: 1,          // px between frames on sheets
  unity: { pixelsPerUnit: 16 },
  godot: { resDir: "res://pixel_assets" },
  roblox: { maxTexture: 1024 }
});

function resolveOptions(user = {}) {
  const d = DEFAULT_SPRITE_OPTIONS;
  const o = { ...d, ...user, unity: { ...d.unity, ...(user.unity || {}) }, godot: { ...d.godot, ...(user.godot || {}) }, roblox: { ...d.roblox, ...(user.roblox || {}) } };
  o.targets = (Array.isArray(o.targets) ? o.targets : [o.targets]).filter(t => SPRITE_TARGETS.includes(t));
  if (!o.targets.length) o.targets = ["generic"];
  o.scale = Math.max(1, Math.min(32, Math.round(+o.scale || 1)));
  o.padding = Math.max(0, Math.min(16, Math.round(+o.padding || 0)));
  return o;
}

const num = v => +(+v).toFixed(6);
export const asciiId = (s, fb) => String(s || "").replace(/[^A-Za-z0-9_]+/g, "_").replace(/^_+|_+$/g, "") || fb;
export const safeFileName = s => String(s || "sprite").normalize("NFKC").replace(/[\\/:*?"<>|\s]+/g, "_").replace(/^_+|_+$/g, "") || "sprite";

export function hash128(str) {
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
  for (let i = 0; i < str.length; i++) {
    const k = str.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  return [h1 ^ h2 ^ h3 ^ h4, h2 ^ h1, h3 ^ h1, h4 ^ h1].map(v => (v >>> 0).toString(16).padStart(8, "0")).join("");
}

function upscale(img, w, h, s) {
  if (s <= 1) return img;
  const W = w * s, H = h * s;
  const out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    const sy = (y / s) | 0;
    for (let x = 0; x < W; x++) {
      const si = (sy * w + ((x / s) | 0)) * 4, o = (y * W + x) * 4;
      out[o] = img[si]; out[o + 1] = img[si + 1]; out[o + 2] = img[si + 2]; out[o + 3] = img[si + 3];
    }
  }
  return out;
}

// every frame on the same cw×ch canvas (centred horizontally; pivot decides vertical placement)
function normalizeFrames(animations, pivot) {
  let cw = 0, ch = 0;
  for (const a of animations) for (const f of a.frames) { cw = Math.max(cw, f.w); ch = Math.max(ch, f.h); }
  const place = f => {
    if (f.w === cw && f.h === ch) return f.rgba;
    const out = new Uint8ClampedArray(cw * ch * 4);
    const ox = Math.floor((cw - f.w) / 2), oy = pivot === "bottom" ? ch - f.h : Math.floor((ch - f.h) / 2);
    for (let y = 0; y < f.h; y++) out.set(f.rgba.subarray(y * f.w * 4, (y + 1) * f.w * 4), ((y + oy) * cw + ox) * 4);
    return out;
  };
  return {
    cw, ch,
    anims: animations.map((a, i) => ({
      name: a.name || `anim${i}`,
      id: asciiId(a.name, `anim${i}`).toLowerCase(),
      fps: Math.max(1, +a.fps || 8),
      loop: a.loop !== false,
      frames: a.frames.map(place)
    }))
  };
}

// rows = animations, columns = frames
function packRows(anims, cw, ch, gap) {
  const cols = Math.max(...anims.map(a => a.frames.length));
  const texW = cols * cw + (cols - 1) * gap, texH = anims.length * ch + (anims.length - 1) * gap;
  const rgba = new Uint8ClampedArray(texW * texH * 4);
  const rects = anims.map((a, r) => a.frames.map((buf, c) => {
    const x = c * (cw + gap), y = r * (ch + gap);
    for (let yy = 0; yy < ch; yy++) rgba.set(buf.subarray(yy * cw * 4, (yy + 1) * cw * 4), ((y + yy) * texW + x) * 4);
    return { x, y, w: cw, h: ch };
  }));
  return { rgba, texW, texH, rects };
}

// ─── generic ───────────────────────────────────────────────────────────────────

function exportGeneric(ctx, o) {
  const { cw, ch, anims, base } = ctx;
  const files = [];
  const sheet = packRows(anims, cw, ch, o.padding);
  files.push({ path: `generic/${base}.png`, kind: "image", width: sheet.texW, height: sheet.texH, rgba: sheet.rgba });
  if (o.scale > 1) files.push({ path: `generic/${base}_x${o.scale}.png`, kind: "image", width: sheet.texW * o.scale, height: sheet.texH * o.scale, rgba: upscale(sheet.rgba, sheet.texW, sheet.texH, o.scale) });
  const still = ctx.frameCount === 1;
  if (!still) {
    anims.forEach((a, r) => a.frames.forEach((buf, i) => files.push({
      path: `generic/frames/${base}_${a.id}_${String(i).padStart(2, "0")}.png`, kind: "image", width: cw, height: ch, rgba: buf
    })));
  }
  const frames = [], tags = [];
  let k = 0;
  anims.forEach((a, r) => {
    const from = k;
    a.frames.forEach((_, i) => {
      const rc = sheet.rects[r][i];
      frames.push({
        filename: `${base}_${a.id}_${i}`,
        frame: { x: rc.x, y: rc.y, w: rc.w, h: rc.h },
        rotated: false, trimmed: false,
        spriteSourceSize: { x: 0, y: 0, w: rc.w, h: rc.h },
        sourceSize: { w: rc.w, h: rc.h },
        duration: Math.round(1000 / a.fps)
      });
      k++;
    });
    tags.push({ name: a.name, from, to: k - 1, direction: "forward" });
  });
  const json = {
    frames,
    meta: {
      app: "PixelPipeline",
      image: `${base}.png`,
      format: "RGBA8888",
      size: { w: sheet.texW, h: sheet.texH },
      scale: "1",
      frameTags: tags,
      pixelSprite: {
        name: ctx.name, frameSize: { w: cw, h: ch }, pivot: ctx.pivot,
        animations: anims.map(a => ({ name: a.name, fps: a.fps, loop: a.loop, frames: a.frames.length }))
      }
    }
  };
  files.push({ path: `generic/${base}.json`, kind: "text", text: JSON.stringify(json, null, 2) });
  return { files, info: { target: "generic", sheet: [sheet.texW, sheet.texH], frames: ctx.frameCount } };
}

// ─── Unity ─────────────────────────────────────────────────────────────────────

export function unityTextureMeta({ guid, sprites, single, ppu, texW, texH, pivot }) {
  const maxSize = [32, 64, 128, 256, 512, 1024, 2048, 4096, 8192, 16384].find(s => s >= Math.max(texW, texH)) || 16384;
  const pv = pivot === "bottom" ? "{x: 0.5, y: 0}" : "{x: 0.5, y: 0.5}";
  const align = pivot === "bottom" ? 7 : 0;   // 7 = Bottom Center, 0 = Center
  const sAlign = s => (s.pivot ? (s.pivot === "bottom" ? 7 : 0) : align);
  const sPv = s => (s.pivot ? (s.pivot === "bottom" ? "{x: 0.5, y: 0}" : "{x: 0.5, y: 0.5}") : pv);
  const spriteYaml = single ? "" : sprites.map(s => `    - serializedVersion: 2
      name: ${s.name}
      rect:
        serializedVersion: 2
        x: ${s.x}
        y: ${s.y}
        width: ${s.w}
        height: ${s.h}
      alignment: ${sAlign(s)}
      pivot: ${sPv(s)}
      border: {x: 0, y: 0, z: 0, w: 0}
      outline: []
      physicsShape: []
      tessellationDetail: 0
      bones: []
      spriteID: ${s.spriteId}
      internalID: ${s.internalId}
      vertices: []
      indices:
      edges: []
      weights: []`).join("\n");
  const table = single ? "" : sprites.map(s => `      ${s.name}: ${s.internalId}`).join("\n");
  return `fileFormatVersion: 2
guid: ${guid}
TextureImporter:
  internalIDToNameTable: []
  externalObjects: {}
  serializedVersion: 12
  mipmaps:
    mipMapMode: 0
    enableMipMap: 0
    sRGBTexture: 1
    linearTexture: 0
    fadeOut: 0
    borderMipMap: 0
    mipMapsPreserveCoverage: 0
    alphaTestReferenceValue: 0.5
    mipMapFadeDistanceStart: 1
    mipMapFadeDistanceEnd: 3
  bumpmap:
    convertToNormalMap: 0
    externalNormalMap: 0
    heightScale: 0.25
    normalMapFilter: 0
  isReadable: 0
  streamingMipmaps: 0
  streamingMipmapsPriority: 0
  vTOnly: 0
  ignoreMasterTextureLimit: 0
  grayScaleToAlpha: 0
  generateCubemap: 6
  cubemapConvolution: 0
  seamlessCubemap: 0
  textureFormat: 1
  maxTextureSize: 2048
  textureSettings:
    serializedVersion: 2
    filterMode: 0
    aniso: 1
    mipBias: 0
    wrapU: 1
    wrapV: 1
    wrapW: 1
  nPOTScale: 0
  lightmap: 0
  compressionQuality: 50
  spriteMode: ${single ? 1 : 2}
  spriteExtrude: 1
  spriteMeshType: 0
  alignment: ${align}
  spritePivot: ${pv}
  spritePixelsToUnits: ${ppu}
  spriteBorder: {x: 0, y: 0, z: 0, w: 0}
  spriteGenerateFallbackPhysicsShape: 0
  alphaUsage: 1
  alphaIsTransparency: 1
  spriteTessellationDetail: -1
  textureType: 8
  textureShape: 1
  singleChannelComponent: 0
  flipbookRows: 1
  flipbookColumns: 1
  maxTextureSizeSet: 0
  compressionQualitySet: 0
  textureFormatSet: 0
  ignorePngGamma: 0
  applyGammaDecoding: 0
  swizzle: 50462976
  cookieLightType: 0
  platformSettings:
  - serializedVersion: 3
    buildTarget: DefaultTexturePlatform
    maxTextureSize: ${maxSize}
    resizeAlgorithm: 0
    textureFormat: -1
    textureCompression: 0
    compressionQuality: 50
    crunchedCompression: 0
    allowsAlphaSplitting: 0
    overridden: 0
    androidETC2FallbackOverride: 0
    forceMaximumCompressionQuality_BC6H_BC7: 0
  spriteSheet:
    serializedVersion: 2
    sprites:${single ? " []" : "\n" + spriteYaml}
    outline: []
    physicsShape: []
    bones: []
    spriteID: ${single ? hash128(`single:${guid}`) : ""}
    internalID: ${single ? 21300000 : 0}
    vertices: []
    indices:
    edges: []
    weights: []
    secondaryTextures: []
    nameFileIdTable:${single ? " {}" : "\n" + table}
  spritePackingTag:
  pSDRemoveMatte: 0
  pSDShowRemoveMatteOption: 0
  userData:
  assetBundleName:
  assetBundleVariant:
`;
}

function unityAnim({ name, texGuid, sprites, fps, loop }) {
  const ref = s => `{fileID: ${s.internalId}, guid: ${texGuid}, type: 3}`;
  const keys = sprites.map((s, i) => `    - time: ${num(i / fps)}
      value: ${ref(s)}`).join("\n");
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
${keys}
    attribute: m_Sprite
    path:
    classID: 212
    script: {fileID: 0}
  m_SampleRate: ${num(fps)}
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
${sprites.map(s => `    - ${ref(s)}`).join("\n")}
  m_AnimationClipSettings:
    serializedVersion: 2
    m_AdditiveReferencePoseClip: {fileID: 0}
    m_AdditiveReferencePoseTime: 0
    m_StartTime: 0
    m_StopTime: ${num(sprites.length / fps)}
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

function exportUnity(ctx, o) {
  const { cw, ch, anims, id } = ctx;
  const files = [];
  const dir = `unity/${id}`;
  const sheet = packRows(anims, cw, ch, o.padding);
  const texGuid = hash128(`pixelpipeline:sprite:tex:${id}`);
  const single = ctx.frameCount === 1;
  const sprites = [];
  anims.forEach((a, r) => a.frames.forEach((_, i) => {
    const rc = sheet.rects[r][i];
    sprites.push({
      anim: r, name: `${id}_${a.id}_${i}`,
      x: rc.x, y: sheet.texH - rc.y - rc.h, w: rc.w, h: rc.h,
      internalId: 21300000 + sprites.length * 2,
      spriteId: hash128(`pixelpipeline:sprite:${id}:${r}:${i}`)
    });
  }));
  const ppu = Math.max(1, +o.unity.pixelsPerUnit || 16);
  files.push({ path: `${dir}/${id}.png`, kind: "image", width: sheet.texW, height: sheet.texH, rgba: sheet.rgba });
  files.push({ path: `${dir}/${id}.png.meta`, kind: "text", text: unityTextureMeta({ guid: texGuid, sprites, single, ppu, texW: sheet.texW, texH: sheet.texH, pivot: ctx.pivot }) });
  const clips = [];
  if (!single) {
    anims.forEach((a, r) => {
      const sp = sprites.filter(s => s.anim === r);
      const clipName = `${id}_${a.id}`;
      files.push({ path: `${dir}/${clipName}.anim`, kind: "text", text: unityAnim({ name: clipName, texGuid, sprites: sp, fps: a.fps, loop: a.loop }) });
      files.push({ path: `${dir}/${clipName}.anim.meta`, kind: "text", text: `fileFormatVersion: 2\nguid: ${hash128(`pixelpipeline:sprite:anim:${clipName}`)}\nNativeFormatImporter:\n  externalObjects: {}\n  mainObjectFileID: 7400000\n  userData: \n  assetBundleName: \n  assetBundleVariant: \n` });
      clips.push(clipName);
    });
  }
  files.push({
    path: `${dir}/README.txt`, kind: "text", text: [
      `${ctx.name} → Unity`,
      ``,
      `把 ${id} 文件夹整个拖进 Assets（.meta 一起）。贴图已设成 Sprite、Point 过滤、不压缩，Pixels Per Unit = ${ppu}，轴心在${ctx.pivot === "bottom" ? "脚底" : "中心"}。`,
      single ? `单张图：直接拖进场景就是一个 SpriteRenderer。` : `已切成 ${sprites.length} 个 Sprite；每段动画一个 .anim：${clips.join("、")}。拖到带 SpriteRenderer 的物体上，或放进 Animator Controller。`
    ].join("\n")
  });
  return { files, info: { target: "unity", ppu, sprites: sprites.length, clips: clips.length } };
}

// ─── Godot 4 ───────────────────────────────────────────────────────────────────

function exportGodot(ctx, o) {
  const { cw, ch, anims, id } = ctx;
  const files = [];
  const lid = id.toLowerCase();
  const resDir = String(o.godot.resDir || "res://pixel_assets").replace(/\/+$/, "") + `/${lid}`;
  const dir = `godot/${lid}`;
  const sheet = packRows(anims, cw, ch, o.padding);
  files.push({ path: `${dir}/${lid}.png`, kind: "image", width: sheet.texW, height: sheet.texH, rgba: sheet.rgba });
  const offsetY = ctx.pivot === "bottom" ? -ch / 2 : 0;
  if (ctx.frameCount === 1) {
    files.push({
      path: `${dir}/${lid}.tscn`, kind: "text", text: `[gd_scene load_steps=2 format=3]

[ext_resource type="Texture2D" path="${resDir}/${lid}.png" id="1_tex"]

[node name="${id}" type="Sprite2D"]
texture_filter = 1
texture = ExtResource("1_tex")
offset = Vector2(0, ${num(offsetY)})
`
    });
  } else {
    const subs = [], animText = [];
    let n = 0;
    anims.forEach((a, r) => {
      const fr = a.frames.map((_, i) => {
        const rc = sheet.rects[r][i];
        const sid = `AtlasTexture_${n++}`;
        subs.push(`[sub_resource type="AtlasTexture" id="${sid}"]\natlas = ExtResource("1_tex")\nregion = Rect2(${rc.x}, ${rc.y}, ${rc.w}, ${rc.h})\n`);
        return `{\n"duration": 1.0,\n"texture": SubResource("${sid}")\n}`;
      });
      animText.push(`{\n"frames": [${fr.join(", ")}],\n"loop": ${a.loop ? "true" : "false"},\n"name": &"${a.id}",\n"speed": ${num(a.fps)}\n}`);
    });
    files.push({
      path: `${dir}/${lid}_frames.tres`, kind: "text", text: `[gd_resource type="SpriteFrames" load_steps=${n + 2} format=3]

[ext_resource type="Texture2D" path="${resDir}/${lid}.png" id="1_tex"]

${subs.join("\n")}
[resource]
animations = [${animText.join(", ")}]
`
    });
    files.push({
      path: `${dir}/${lid}.tscn`, kind: "text", text: `[gd_scene load_steps=2 format=3]

[ext_resource type="SpriteFrames" path="${resDir}/${lid}_frames.tres" id="1_frames"]

[node name="${id}" type="AnimatedSprite2D"]
texture_filter = 1
sprite_frames = ExtResource("1_frames")
animation = &"${anims[0].id}"
autoplay = "${anims[0].id}"
offset = Vector2(0, ${num(offsetY)})
`
    });
  }
  files.push({
    path: `${dir}/README.txt`, kind: "text", text: [
      `${ctx.name} → Godot 4`,
      ``,
      `把 ${lid} 文件夹放到工程里的 ${resDir}（路径要对上）。${lid}.tscn 是现成场景，最近邻过滤。`,
      ctx.frameCount === 1 ? `单张图：Sprite2D。` : `动画：${anims.map(a => `${a.id}（${a.frames.length} 帧，${a.fps} 帧/秒${a.loop ? "，循环" : ""}）`).join("、")}。`
    ].join("\n")
  });
  return { files, info: { target: "godot", resDir } };
}

// ─── Roblox ────────────────────────────────────────────────────────────────────

const ROBLOX_SPRITE_PLAYER = `--!strict
-- PixelSprite: plays sprite-sheet animations exported by PixelPipeline on an ImageLabel / ImageButton.
--   local PixelSprite = require(path.to.PixelSprite)
--   local data = require(path.to.<name>_frames)          -- generated next to the PNGs
--   local h = PixelSprite.play(imageLabel, data, "walk")  -- returns a handle; h:Stop()
-- Fill data.sheets with the uploaded ids of the sheet PNGs (rbxassetid://...), in order.

local RunService = game:GetService("RunService")

local PixelSprite = {}

export type Handle = { Stop: (self: Handle) -> () }

function PixelSprite.play(label: ImageLabel | ImageButton, data: any, animName: string): Handle
	local anim = data.animations[animName]
	assert(anim, "PixelSprite: no animation " .. tostring(animName))
	label.ResampleMode = Enum.ResamplerMode.Pixelated
	label.ImageRectSize = Vector2.new(data.frameSize[1], data.frameSize[2])
	local frames = anim.frames
	local t = 0
	local alive = true
	local function show(i: number)
		local f = frames[i] -- { sheet, x, y }
		local image = data.sheets[f[1]]
		if label.Image ~= image then
			label.Image = image
		end
		label.ImageRectOffset = Vector2.new(f[2], f[3])
	end
	show(1)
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
		show(i)
	end)
	local handle = {} :: any
	function handle:Stop()
		alive = false
		conn:Disconnect()
	end
	return handle :: Handle
end

return PixelSprite
`;

function exportRoblox(ctx, o) {
  const { cw, ch, anims, base } = ctx;
  const files = [];
  const dir = `roblox/${base}`;
  const max = [256, 512, 1024].includes(+o.roblox.maxTexture) ? +o.roblox.maxTexture : 1024;
  const warnings = [];
  if (ctx.frameCount === 1) {
    const buf = anims[0].frames[0];
    files.push({ path: `${dir}/${base}.png`, kind: "image", width: cw, height: ch, rgba: buf });
    const k = Math.max(1, Math.min(32, Math.floor(max / Math.max(cw, ch))));
    if (k > 1) files.push({ path: `${dir}/${base}_x${k}.png`, kind: "image", width: cw * k, height: ch * k, rgba: upscale(buf, cw, ch, k) });
    files.push({
      path: `${dir}/README.txt`, kind: "text", text: [
        `${ctx.name} → Roblox`,
        ``,
        `${base}.png（${cw}x${ch}）：给界面用（ImageLabel / ImageButton）。上传后：`,
        `  label.Image = "rbxassetid://编号"`,
        `  label.ResampleMode = Enum.ResamplerMode.Pixelated   -- 一定要设，不然像素会糊`,
        `  label.Size = UDim2.fromOffset(${cw * 4}, ${ch * 4})          -- 整数倍放大最清楚`,
        k > 1 ? `${base}_x${k}.png（${cw * k}x${ch * k}）：给 3D 里用（Decal、SurfaceGui、BillboardGui、粒子）。3D 贴图没有像素模式，所以先放大好了。` : ``
      ].join("\n")
    });
    return { files, info: { target: "roblox", still: true, enlarged: k } };
  }
  // animated: every frame of every animation packed into as few sheets (≤ max px) as possible,
  // so a 4-direction × 4-action character is a couple of uploads, not 16
  const gap = o.padding;
  const cols = Math.max(1, Math.floor((max + gap) / (cw + gap)));
  const rowsPer = Math.max(1, Math.floor((max + gap) / (ch + gap)));
  const perSheet = cols * rowsPer;
  if (cw > max || ch > max) warnings.push(`单帧 ${cw}x${ch} 比 ${max} 还大，会被 Roblox 缩小`);
  const all = [];
  anims.forEach((a, ai) => a.frames.forEach((buf, fi) => all.push({ ai, fi, buf })));
  const sheetCount = Math.ceil(all.length / perSheet);
  const sheets = [];
  const animFrames = anims.map(() => []);
  for (let sIdx = 0; sIdx < sheetCount; sIdx++) {
    const chunk = all.slice(sIdx * perSheet, (sIdx + 1) * perSheet);
    const usedCols = Math.min(cols, chunk.length), usedRows = Math.ceil(chunk.length / cols);
    const texW = usedCols * cw + (usedCols - 1) * gap, texH = usedRows * ch + (usedRows - 1) * gap;
    const rgba = new Uint8ClampedArray(texW * texH * 4);
    chunk.forEach((f, k) => {
      const x = (k % cols) * (cw + gap), y = Math.floor(k / cols) * (ch + gap);
      for (let yy = 0; yy < ch; yy++) rgba.set(f.buf.subarray(yy * cw * 4, (yy + 1) * cw * 4), ((y + yy) * texW + x) * 4);
      animFrames[f.ai][f.fi] = [sIdx + 1, x, y];
    });
    const img = sheetCount > 1 ? `${base}_${sIdx + 1}.png` : `${base}.png`;
    files.push({ path: `${dir}/${img}`, kind: "image", width: texW, height: texH, rgba });
    sheets.push(img);
  }
  const lua = `-- generated by PixelPipeline: ${ctx.name}
-- upload the PNG(s) below and put their ids into sheets (same order)
return {
	frameSize = { ${cw}, ${ch} },
	pivot = "${ctx.pivot}",
	sheets = {
${sheets.map(f => `		"rbxassetid://0", -- ${f}`).join("\n")}
	},
	animations = {
${anims.map((a, ai) => `		["${a.id}"] = {
			fps = ${num(a.fps)},
			loop = ${a.loop ? "true" : "false"},
			frames = { ${animFrames[ai].map(f => `{ ${f.join(", ")} }`).join(", ")} }, -- { sheet, x, y }
		},`).join("\n")}
	},
}
`;
  files.push({ path: `${dir}/${base}_frames.lua`, kind: "text", text: lua });
  files.push({ path: `${dir}/PixelSprite.lua`, kind: "text", text: ROBLOX_SPRITE_PLAYER });
  files.push({
    path: `${dir}/README.txt`, kind: "text", text: [
      `${ctx.name} → Roblox`,
      ``,
      `${anims.length} 段动画、${all.length} 帧，拼成 ${sheets.length} 张图：${sheets.join("、")}（单帧 ${cw}x${ch}，每张最大 ${max}x${max}）。`,
      `1. 上传这些 PNG，按顺序把编号填进 ${base}_frames.lua 的 sheets。`,
      `2. ${base}_frames.lua 和 PixelSprite.lua 都建成 ModuleScript。`,
      `3. PixelSprite.play(某个 ImageLabel, require(${base}_frames), "${anims[0].id}")`,
      `   动画名：${anims.map(a => a.id).join("、")}`,
      `   播放时会自动设 ResampleMode = Pixelated；ImageLabel 尺寸用单帧的整数倍最清楚。`,
      ...(warnings.length ? ["", "提示：", ...warnings.map(w => `- ${w}`)] : [])
    ].join("\n")
  });
  return { files, info: { target: "roblox", still: false, sheets: sheets.length, frames: all.length, warnings } };
}

/** @returns {{ files: object[], summary: object }} */
export function buildSpriteExport({ name, exportName, animations, pivot = "center", options = {} }) {
  const o = resolveOptions(options);
  const anims0 = (animations || []).filter(a => a?.frames?.length);
  if (!anims0.length) throw new Error("没有可导出的图");
  const { cw, ch, anims } = normalizeFrames(anims0, pivot);
  const base = safeFileName(exportName || name);
  const id = asciiId(exportName, "") || asciiId(name, "") || "PixelSprite";
  const ctx = { name: name || base, base, id, cw, ch, anims, pivot, frameCount: anims.reduce((s, a) => s + a.frames.length, 0) };
  const run = { generic: exportGeneric, roblox: exportRoblox, unity: exportUnity, godot: exportGodot };
  const files = [], targets = [];
  for (const t of o.targets) {
    const r = run[t](ctx, o);
    files.push(...r.files);
    targets.push(r.info);
  }
  return { files, summary: { name: ctx.name, base, id, frameSize: [cw, ch], animations: anims.map(a => ({ name: a.name, frames: a.frames.length, fps: a.fps })), targets } };
}

export { ROBLOX_SPRITE_PLAYER };
