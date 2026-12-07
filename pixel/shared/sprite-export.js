/**
 * Export pixel sprites (a still image, or several named animations) to game engines.
 * Pure ESM — runs in Node and the browser. Returns files; the caller writes them:
 *   { path, kind: "image", width, height, rgba } | { path, kind: "text", text }
 *
 * input:
 *   name          display name
 *   exportName    file / folder name (ASCII recommended)
 *   animations    [{ name, fps, loop, frames: [{ rgba, w, h }], hands? }]   — a still image = one animation, one frame
 *                 hands: one { x, y, angle, flip, behind, hidden? } per frame, frame pixels (see shared/hands.js) — the hand
 *                 point (挂点) a separate weapon picture is attached to; hidden = no weapon on that frame (e.g. dying).
 *                 Animations without hands export as before.
 *   pivot         "center" | "bottom"   (bottom = feet on the bottom edge)
 *   grip          weapon pictures only: { x, y } pixels of the picture = the point the hand holds
 *   aim           weapon pictures only: the direction the weapon points in its own picture, degrees clockwise (y down):
 *                 0 = right, -45 = up-right. Missing = 0. On a hand the picture turns by angle − aim (mirrored: angle + aim)
 *   options       { targets, scale, padding, unity: { pixelsPerUnit }, godot: { resDir }, roblox: { maxTexture } }
 */
import { normAngle } from "./hands.js";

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

// ─── hand points (挂点) / weapon grip, see shared/hands.js ─────────────────────

/** a hand's "no weapon on this frame" flag (saved as a boolean; missing = false) */
const isHidden = h => h.hidden === true || h.hidden === 1 || h.hidden === "true";

/**
 * an animation's hands → exactly one { x, y, angle, flip, behind, hidden? } per frame (frame pixels), or null when it
 * has none. hidden is only there when true, so hands without it export exactly as before.
 */
export function cleanExportHands(list, count) {
  if (!Array.isArray(list) || !(count > 0)) return null;
  const n = v => (Number.isFinite(+v) ? +v : 0);
  const out = [];
  for (let i = 0; i < count; i++) {
    const h = list[i];
    out.push(h && typeof h === "object" ? { x: num(n(h.x)), y: num(n(h.y)), angle: normAngle(h.angle), flip: Boolean(h.flip), behind: Boolean(h.behind), ...(isHidden(h) ? { hidden: true } : {}) } : null);
  }
  if (!out.some(Boolean)) return null;
  // a frame without a point keeps the one before it (the first ones take the first point there is)
  for (let i = 0; i < count; i++) if (!out[i]) out[i] = out[i - 1] || out.find(Boolean);
  return out;
}

/** { x, y } with finite numbers, or null */
export function cleanGrip(g) {
  return g && typeof g === "object" && Number.isFinite(+g.x) && Number.isFinite(+g.y) ? { x: num(+g.x), y: num(+g.y) } : null;
}

/** a weapon's aim (degrees, -180..180); anything missing / broken = 0 (the picture points right) */
export const cleanAim = a => (a === null || a === undefined || a === "" || !Number.isFinite(+a) ? 0 : normAngle(a));

export const HAND_SPACE = "hand: frame pixels from the frame's top-left corner, y down (fractions allowed); angle = degrees clockwise on screen = where the weapon points, 0 = right; flip = draw the weapon mirrored left-right; behind = draw it behind the body; hidden = true: don't show the weapon on this frame (left out when false). Draw a weapon (grip and aim come with the weapon, aim 0 if it has none): translate(x, y) · rotate(angle - (flip ? -aim : aim)) · scale(flip ? -1 : 1, 1) · translate(-grip.x, -grip.y)";
export const GRIP_SPACE = "grip: pixels from the picture's top-left corner, y down = the point the hand holds; aim: the direction the weapon points in its own picture, degrees clockwise (y down), 0 = right, -45 = up-right. On a hand the picture turns by angle - aim (mirrored: angle + aim), so weapon pictures may point any way";

/**
 * Unity: a prefab of the weapon — a SpriteRenderer turned by aim (rotation Z = aim: Unity turns counter-clockwise with
 * y up, so the picture's clockwise -aim on screen is +aim here). Put under "Hand" it holds the weapon right.
 * Written the way Unity 2021.3 saves one (PrefabUtility.SaveAsPrefabAsset). sprite: { fileID, guid }, size in units.
 */
export function unityWeaponPrefab({ name, sprite, aim, size, seed }) {
  const h = hash128(`pixelpipeline:weapon-prefab:${seed}`);
  const id = k => BigInt(`0x${h.slice(k * 8, k * 8 + 15)}`) % 9000000000000000000n + 100000000000000000n;
  const go = id(0), tr = id(1), sr = id(2);
  const r = aim * Math.PI / 360, f = v => +(+v).toPrecision(8) || 0;
  return {
    prefab: `%YAML 1.1
%TAG !u! tag:unity3d.com,2011:
--- !u!1 &${go}
GameObject:
  m_ObjectHideFlags: 0
  m_CorrespondingSourceObject: {fileID: 0}
  m_PrefabInstance: {fileID: 0}
  m_PrefabAsset: {fileID: 0}
  serializedVersion: 6
  m_Component:
  - component: {fileID: ${tr}}
  - component: {fileID: ${sr}}
  m_Layer: 0
  m_Name: ${name}
  m_TagString: Untagged
  m_Icon: {fileID: 0}
  m_NavMeshLayer: 0
  m_StaticEditorFlags: 0
  m_IsActive: 1
--- !u!4 &${tr}
Transform:
  m_ObjectHideFlags: 0
  m_CorrespondingSourceObject: {fileID: 0}
  m_PrefabInstance: {fileID: 0}
  m_PrefabAsset: {fileID: 0}
  m_GameObject: {fileID: ${go}}
  m_LocalRotation: {x: 0, y: 0, z: ${f(Math.sin(r))}, w: ${f(Math.cos(r))}}
  m_LocalPosition: {x: 0, y: 0, z: 0}
  m_LocalScale: {x: 1, y: 1, z: 1}
  m_ConstrainProportionsScale: 0
  m_Children: []
  m_Father: {fileID: 0}
  m_RootOrder: 0
  m_LocalEulerAnglesHint: {x: 0, y: 0, z: ${num(aim)}}
--- !u!212 &${sr}
SpriteRenderer:
  m_ObjectHideFlags: 0
  m_CorrespondingSourceObject: {fileID: 0}
  m_PrefabInstance: {fileID: 0}
  m_PrefabAsset: {fileID: 0}
  m_GameObject: {fileID: ${go}}
  m_Enabled: 1
  m_CastShadows: 0
  m_ReceiveShadows: 0
  m_DynamicOccludee: 1
  m_StaticShadowCaster: 0
  m_MotionVectors: 1
  m_LightProbeUsage: 1
  m_ReflectionProbeUsage: 1
  m_RayTracingMode: 0
  m_RayTraceProcedural: 0
  m_RenderingLayerMask: 1
  m_RendererPriority: 0
  m_Materials:
  - {fileID: 10754, guid: 0000000000000000f000000000000000, type: 0}
  m_StaticBatchInfo:
    firstSubMesh: 0
    subMeshCount: 0
  m_StaticBatchRoot: {fileID: 0}
  m_ProbeAnchor: {fileID: 0}
  m_LightProbeVolumeOverride: {fileID: 0}
  m_ScaleInLightmap: 1
  m_ReceiveGI: 1
  m_PreserveUVs: 0
  m_IgnoreNormalsForChartDetection: 0
  m_ImportantGI: 0
  m_StitchLightmapSeams: 1
  m_SelectedEditorRenderState: 0
  m_MinimumChartSize: 4
  m_AutoUVMaxDistance: 0.5
  m_AutoUVMaxAngle: 89
  m_LightmapParameters: {fileID: 0}
  m_SortingLayerID: 0
  m_SortingLayer: 0
  m_SortingOrder: 0
  m_Sprite: {fileID: ${sprite.fileID}, guid: ${sprite.guid}, type: 3}
  m_Color: {r: 1, g: 1, b: 1, a: 1}
  m_FlipX: 0
  m_FlipY: 0
  m_DrawMode: 0
  m_Size: {x: ${num(size[0])}, y: ${num(size[1])}}
  m_AdaptiveModeThreshold: 0.5
  m_SpriteTileMode: 0
  m_WasSpriteAssigned: 1
  m_MaskInteraction: 0
  m_SpriteSortPoint: 0
`,
    meta: `fileFormatVersion: 2\nguid: ${hash128(`pixelpipeline:weapon-prefab-guid:${seed}`)}\nPrefabImporter:\n  externalObjects: {}\n  userData: \n  assetBundleName: \n  assetBundleVariant: \n`
  };
}

/** where a picture with this aim points, in plain words */
export const aimWords = aim => {
  const a = cleanAim(aim);
  const names = { 0: "朝右", [-45]: "朝右上", [-90]: "朝上", [-135]: "朝左上", 180: "朝左", [-180]: "朝左", 135: "朝左下", 90: "朝下", 45: "朝右下" };
  return names[a] || `斜着（${a} 度）`;
};

/** CRC-32 (zlib) — Unity's genericBindings store the curve path as its CRC */
export function crc32(str) {
  let r = -1;
  for (const b of new TextEncoder().encode(str)) {
    r ^= b;
    for (let k = 0; k < 8; k++) r = r & 1 ? 0xedb88320 ^ (r >>> 1) : r >>> 1;
  }
  return (r ^ -1) >>> 0;
}

/**
 * Unity: stepped (constant) Transform curves for the child "Hand" of the animated sprite, written the way Unity 2021.3
 * itself writes them (AnimationUtility.SetEditorCurve + TangentMode.Constant, then saved).
 * locals: one per key { x, y, z, rz, sx } (units); times: key times. Returns the YAML pieces of the clip.
 */
export function unityHandCurves(locals, times, { active = false } = {}) {
  const path = "Hand";
  const vec = pick => locals.map((l, i) => `      - serializedVersion: 3
        time: ${times[i]}
        value: {x: ${pick(l)[0]}, y: ${pick(l)[1]}, z: ${pick(l)[2]}}
        inSlope: {x: Infinity, y: Infinity, z: Infinity}
        outSlope: {x: Infinity, y: Infinity, z: Infinity}
        tangentMode: 0
        weightedMode: 0
        inWeight: {x: 0, y: 0, z: 0}
        outWeight: {x: 0, y: 0, z: 0}`).join("\n");
  const vecCurve = pick => `  - curve:
      serializedVersion: 2
      m_Curve:
${vec(pick)}
      m_PreInfinity: 2
      m_PostInfinity: 2
      m_RotationOrder: 4
    path: ${path}`;
  const floatCurve = (attribute, pick, keys = true, classID = 4) => `  - curve:
      serializedVersion: 2
      m_Curve:${keys ? "\n" + locals.map((l, i) => `      - serializedVersion: 3
        time: ${times[i]}
        value: ${pick(l)}
        inSlope: Infinity
        outSlope: Infinity
        tangentMode: 103
        weightedMode: 0
        inWeight: 0
        outWeight: 0`).join("\n") : " []"}
      m_PreInfinity: 2
      m_PostInfinity: 2
      m_RotationOrder: 4
    attribute: ${attribute}
    path: ${path}
    classID: ${classID}
    script: {fileID: 0}`;
  const pos = l => [l.x, l.y, l.z], rot = l => [0, 0, l.rz], scl = l => [l.sx, 1, 1];
  const crc = crc32(path);
  const binding = (attribute, customType, typeID = 4) => `    - serializedVersion: 2
      path: ${crc}
      attribute: ${attribute}
      script: {fileID: 0}
      typeID: ${typeID}
      customType: ${customType}
      isPPtrCurve: 0`;
  // the Hand's GameObject switched off on frames without a weapon (hidden): stepped m_IsActive, 1 = shown
  const isActive = active ? floatCurve("m_IsActive", l => (l.active === 0 ? 0 : 1), true, 1) : null;
  return {
    euler: vecCurve(rot),
    position: vecCurve(pos),
    scale: vecCurve(scl),
    float: isActive,
    // same order Unity uses: position, euler rotation, scale, GameObject m_IsActive (attribute = CRC32 of the name), then the sprite curve
    bindings: [binding(1, 0), binding(4, 4), binding(3, 0), ...(active ? [binding(crc32("m_IsActive"), 0, 1)] : [])].join("\n"),
    editor: [
      ...["x", "y", "z"].map((c, k) => floatCurve(`m_LocalPosition.${c}`, l => pos(l)[k])),
      ...["x", "y", "z"].map((c, k) => floatCurve(`localEulerAnglesRaw.${c}`, l => rot(l)[k])),
      ...["x", "y", "z"].map((c, k) => floatCurve(`m_LocalScale.${c}`, l => scl(l)[k])),
      ...(active ? [isActive] : [])
    ].join("\n"),
    eulerEditor: ["x", "y", "z"].map(c => floatCurve(`m_LocalEulerAngles.${c}`, null, false)).join("\n")
  };
}

/** a hand (frame pixels, y down) → Unity local Transform of "Hand" (units from the sprite's pivot, y up) */
export function unityHandLocal(h, { w, h: fh, pivot, ppu }) {
  const pv = pivotNorm(pivot);
  return {
    x: num((h.x - w * pv.x) / ppu),
    y: num((fh - h.y - fh * pv.y) / ppu),
    z: h.behind ? 0.01 : -0.01,
    rz: num(0 - h.angle) || 0,
    sx: h.flip ? -1 : 1,
    active: h.hidden ? 0 : 1
  };
}

/** "bottom" | "center" | { x, y } (normalized, bottom-left origin) → { x, y } */
export function pivotNorm(pivot) {
  if (pivot && typeof pivot === "object") return pivot;
  return pivot === "bottom" ? { x: 0.5, y: 0 } : { x: 0.5, y: 0.5 };
}

/** weapon grip (pixels, top-left origin) → Unity custom pivot (normalized, bottom-left origin) */
export const gripPivot = (grip, w, h) => ({ x: num(grip.x / w), y: num(1 - grip.y / h) });

export const luaHand = h => `{ x = ${h.x}, y = ${h.y}, angle = ${h.angle}, flip = ${h.flip}, behind = ${h.behind}${h.hidden ? ", hidden = true" : ""} }`;
const gdNum = v => (Number.isInteger(v) ? `${v}.0` : `${v}`);

/** Godot 4: the script of the "Hand" Node2D under an AnimatedSprite2D; byAnim: [[animation name, hands]] */
export function godotHandScript(title, byAnim) {
  return `extends Node2D
## Hand point (挂点) of ${title} — generated by PixelPipeline.
## Scene: AnimatedSprite2D → Hand (this Node2D) → the weapon (a Sprite2D whose origin is the grip and whose own
## rotation_degrees is -aim, so it points right inside Hand — the weapon's own exported .tscn is made that way).
## Every frame the Hand follows the current animation + frame of its parent:
##   position          = the hand point (respects the parent's centered / offset / flip_h)
##   rotation_degrees  = angle (clockwise, where the weapon points: 0 = right)
##   scale.x           = -1 when the weapon is drawn mirrored
##   show_behind_parent = true when the weapon is drawn behind the body (z_index is left alone, so the weapon
##                       never falls behind the background or in front of other characters)
## Animations without hand points hide the Hand (and the weapon with it); so do frames marked hidden (no weapon).

# animation → one entry per frame: [x, y, angle, flip, behind] (+ true at the end: hidden, no weapon on this frame)
#   x, y: frame pixels from the frame's top-left corner, y down
const HANDS := {
${byAnim.map(([name, hands]) => `\t${JSON.stringify(name)}: [${hands.map(h => `[${gdNum(h.x)}, ${gdNum(h.y)}, ${gdNum(h.angle)}, ${h.flip}, ${h.behind}${h.hidden ? ", true" : ""}]`).join(", ")}],`).join("\n")}
}


func _ready() -> void:
\tupdate_hand()


func _process(_delta: float) -> void:
\tupdate_hand()


## the hand of the parent's current frame: [x, y, angle, flip, behind(, hidden)], or [] when there is none
func current_hand() -> Array:
\tvar body := get_parent() as AnimatedSprite2D
\tif body == null or body.sprite_frames == null:
\t\treturn []
\tvar list = HANDS.get(String(body.animation))
\tif list == null or body.frame < 0 or body.frame >= list.size():
\t\treturn []
\treturn list[body.frame]


func update_hand() -> void:
\tvar body := get_parent() as AnimatedSprite2D
\tvar h := current_hand()
\tif h.is_empty() or not body.sprite_frames.has_animation(body.animation):
\t\tvisible = false
\t\treturn
\tvar tex := body.sprite_frames.get_frame_texture(body.animation, body.frame)
\tvar size: Vector2 = tex.get_size() if tex != null else Vector2.ZERO
\tvar x: float = h[0]
\tvar angle: float = h[2]
\tvar flip: bool = h[3]
\tif body.flip_h:
\t\tx = size.x - x
\t\tangle = -angle
\t\tflip = not flip
\t# where the parent draws the frame's top-left corner (same rule as AnimatedSprite2D)
\tvar ofs: Vector2 = body.offset
\tif body.centered:
\t\tofs -= size / 2
\tif body.get_viewport() != null and body.get_viewport().is_snap_2d_transforms_to_pixel_enabled():
\t\tofs = (ofs + Vector2(0.5, 0.5)).floor()
\tposition = ofs + Vector2(x, h[1])
\trotation_degrees = angle
\tscale = Vector2(-1.0 if flip else 1.0, 1.0)
\tshow_behind_parent = h[4]
\tvisible = not (h.size() > 5 and h[5])
`;
}

/** Lua, shared by PixelSprite and PixelAtlas: put a weapon ImageLabel on a hand point */
export const ROBLOX_PLACE_WEAPON = `-- Weapon on the hand (挂点). info = { image, flipImage, size = { w, h }, grip = { x, y }, aim?, rect?, flipRect? }
-- (the <name>_weapon module of the weapon's own export, or PixelAtlas.weapon(data, name) for a weapon in an atlas).
-- aim = where the weapon points in its own picture (degrees clockwise, 0 = right, -45 = up-right; missing = 0):
-- the picture turns by angle - aim, the mirrored picture by angle + aim.
-- The weapon must sit next to the body (same Parent) so it can be drawn behind it.
local function bodySize(body: GuiObject): (number, number)
	-- offset sizes are used as they are (also correct under a UIScale); scale sizes from what is on screen
	if body.Size.X.Scale == 0 and body.Size.Y.Scale == 0 then
		return body.Size.X.Offset, body.Size.Y.Offset
	end
	return body.AbsoluteSize.X, body.AbsoluteSize.Y
end

local function placeWeapon(body: GuiObject, frameW: number, frameH: number, hand: any, weapon: ImageLabel, info: any)
	if hand == nil or hand.hidden then
		-- no hand point, or a frame without the weapon (hand.hidden, e.g. dying): hide it; the next frame with a hand shows it again
		weapon.Visible = false
		return
	end
	local bw, bh = bodySize(body)
	local sx, sy = bw / frameW, bh / frameH -- screen pixels per art pixel
	local w, h = info.size[1], info.size[2]
	local gx, gy = info.grip[1], info.grip[2]
	local image, rect = info.image, info.rect
	local turn = hand.angle - (info.aim or 0)
	if hand.flip then
		-- ImageLabels cannot mirror: use the mirrored picture, which holds the weapon at the mirrored point
		-- and points the mirrored way
		gx = w - gx
		image, rect = info.flipImage or info.image, info.flipRect or info.rect
		turn = hand.angle + (info.aim or 0)
	end
	if weapon.Image ~= image then
		weapon.Image = image
	end
	if rect then
		weapon.ImageRectOffset = Vector2.new(rect[1], rect[2])
		weapon.ImageRectSize = Vector2.new(w, h)
	end
	weapon.Size = UDim2.fromOffset(w * sx, h * sy)
	weapon.AnchorPoint = Vector2.new(gx / w, gy / h)
	weapon.Rotation = turn
	-- Roblox turns a GuiObject around its centre, not its AnchorPoint: shift it so the grip stays on the hand
	local dx, dy = (gx - w / 2) * sx, (gy - h / 2) * sy
	local r = math.rad(turn)
	local c, s = math.cos(r), math.sin(r)
	local px = hand.x * sx - body.AnchorPoint.X * bw + dx - (c * dx - s * dy)
	local py = hand.y * sy - body.AnchorPoint.Y * bh + dy - (s * dx + c * dy)
	local bp = body.Position
	weapon.Position = UDim2.new(bp.X.Scale, bp.X.Offset + px, bp.Y.Scale, bp.Y.Offset + py)
	weapon.ZIndex = body.ZIndex + (if hand.behind then -1 else 1)
	weapon.Visible = true
end
`;

/** mirrored copy of a picture (left ↔ right) */
export function mirrorRgba(rgba, w, h) {
  const out = new Uint8ClampedArray(rgba.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const s = (y * w + x) * 4, d = (y * w + (w - 1 - x)) * 4;
    out[d] = rgba[s]; out[d + 1] = rgba[s + 1]; out[d + 2] = rgba[s + 2]; out[d + 3] = rgba[s + 3];
  }
  return out;
}

// every frame on the same cw×ch canvas (centred horizontally; pivot decides vertical placement)
function normalizeFrames(animations, pivot) {
  let cw = 0, ch = 0;
  for (const a of animations) for (const f of a.frames) { cw = Math.max(cw, f.w); ch = Math.max(ch, f.h); }
  const offsetOf = f => [Math.floor((cw - f.w) / 2), pivot === "bottom" ? ch - f.h : Math.floor((ch - f.h) / 2)];
  const place = f => {
    if (f.w === cw && f.h === ch) return f.rgba;
    const out = new Uint8ClampedArray(cw * ch * 4);
    const [ox, oy] = offsetOf(f);
    for (let y = 0; y < f.h; y++) out.set(f.rgba.subarray(y * f.w * 4, (y + 1) * f.w * 4), ((y + oy) * cw + ox) * 4);
    return out;
  };
  return {
    cw, ch, offsetOf,
    anims: animations.map((a, i) => {
      // hand points move with their frame onto the shared canvas
      const hands = cleanExportHands(a.hands, a.frames.length);
      return {
        name: a.name || `anim${i}`,
        id: asciiId(a.name, `anim${i}`).toLowerCase(),
        fps: Math.max(1, +a.fps || 8),
        loop: a.loop !== false,
        frames: a.frames.map(place),
        hands: hands && hands.map((h, k) => { const [ox, oy] = offsetOf(a.frames[k]); return { ...h, x: num(h.x + ox), y: num(h.y + oy) }; })
      };
    })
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
        duration: Math.round(1000 / a.fps),
        ...(a.hands ? { hand: a.hands[i] } : {})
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
        animations: anims.map(a => ({ name: a.name, fps: a.fps, loop: a.loop, frames: a.frames.length })),
        ...(ctx.hasHands ? { handSpace: HAND_SPACE } : {}),
        ...(ctx.grip ? { grip: ctx.grip, aim: ctx.aim, gripSpace: GRIP_SPACE } : {})
      }
    }
  };
  files.push({ path: `generic/${base}.json`, kind: "text", text: JSON.stringify(json, null, 2) });
  return { files, info: { target: "generic", sheet: [sheet.texW, sheet.texH], frames: ctx.frameCount } };
}

// ─── Unity ─────────────────────────────────────────────────────────────────────

/** pivot: "bottom" | "center" | { x, y } (normalized, bottom-left origin — a weapon's grip); sprites may each have one */
export function unityTextureMeta({ guid, sprites, single, ppu, texW, texH, pivot }) {
  const maxSize = [32, 64, 128, 256, 512, 1024, 2048, 4096, 8192, 16384].find(s => s >= Math.max(texW, texH)) || 16384;
  const custom = p => p && typeof p === "object";
  const pvOf = p => (custom(p) ? `{x: ${p.x}, y: ${p.y}}` : p === "bottom" ? "{x: 0.5, y: 0}" : "{x: 0.5, y: 0.5}");
  const alignOf = p => (custom(p) ? 9 : p === "bottom" ? 7 : 0);   // 9 = Custom, 7 = Bottom Center, 0 = Center
  const pv = pvOf(pivot);
  const align = alignOf(pivot);
  const sAlign = s => (s.pivot ? alignOf(s.pivot) : align);
  const sPv = s => (s.pivot ? pvOf(s.pivot) : pv);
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

/**
 * Adds the stepped "Hand" Transform curves to a clip written by unityAnim / atlas unityClip (which have none).
 * locals: one unityHandLocal() per key; times: the key times (same as the sprite keys).
 * active: also write the Hand's on/off curve (m_IsActive) — set for every hand clip of an export that has hidden frames,
 * so a clip after a hidden one switches the Hand back on.
 */
export function addUnityHandCurves(clip, locals, times, { active = false } = {}) {
  const hc = unityHandCurves(locals, times, { active });
  const swap = (s, from, to) => {
    if (!s.includes(from)) throw new Error(`Unity 动画模板里找不到「${from.trim()}」`);
    return s.replace(from, () => to);
  };
  let t = clip;
  t = swap(t, "  m_EulerCurves: []\n", `  m_EulerCurves:\n${hc.euler}\n`);
  t = swap(t, "  m_PositionCurves: []\n", `  m_PositionCurves:\n${hc.position}\n`);
  t = swap(t, "  m_ScaleCurves: []\n", `  m_ScaleCurves:\n${hc.scale}\n`);
  if (hc.float) t = swap(t, "  m_FloatCurves: []\n", `  m_FloatCurves:\n${hc.float}\n`);
  t = swap(t, "    genericBindings:\n", `    genericBindings:\n${hc.bindings}\n`);
  t = swap(t, "  m_EditorCurves: []\n", `  m_EditorCurves:\n${hc.editor}\n`);
  t = swap(t, "  m_EulerEditorCurves: []\n", `  m_EulerEditorCurves:\n${hc.eulerEditor}\n`);
  return t;
}

/** ppu; hidden: some frames have no weapon */
export const UNITY_HAND_README = (ppu, hidden = false) => [
  `挂武器（挂点）：动画里带了每一帧手的位置。`,
  `  1. 在播放动画的物体（SpriteRenderer + Animator）下面建一个空的子物体，名字必须叫 Hand。`,
  `  2. 武器是另一个 SpriteRenderer（用武器自己导出的图，轴心已经在握点上），放到 Hand 下面，位置 0，缩放 1，旋转 Z 填武器 README 里写的数（武器图朝右画的就是 0）；`,
  `     也可以直接把武器导出的 .prefab 拖到 Hand 下面，旋转已经填好。`,
  `  3. 武器和身体用同一个 Sorting Layer、同一个 Order in Layer。`,
  `  动画每帧会改 Hand 的位置（从精灵轴心算，单位 = 像素 ÷ ${ppu}）、角度（z 轴）、左右翻转（x 缩放 -1）；`,
  `  武器该在身体后面的帧 Hand 的 z = +0.01（离镜头远，先画），在前面的帧 z = -0.01。`,
  `  项目要是改成了按 Y 轴排序（Transparency Sort Mode = Custom Axis），z 就不管用了：用脚本每帧看 Hand 的 z，大于 0 时把武器的 Order in Layer 设成比身体小 1。`,
  ...(hidden ? [`  有些帧不拿武器（比如死亡）：动画在这些帧把 Hand 关掉（Active 勾掉，武器跟着不见），其他带挂点的动画每帧都会把它打开。`] : [])
];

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
  // a weapon's pivot is its grip, so a SpriteRenderer under "Hand" holds it there
  const pivot = ctx.grip ? gripPivot(ctx.grip, cw, ch) : ctx.pivot;
  files.push({ path: `${dir}/${id}.png`, kind: "image", width: sheet.texW, height: sheet.texH, rgba: sheet.rgba });
  files.push({ path: `${dir}/${id}.png.meta`, kind: "text", text: unityTextureMeta({ guid: texGuid, sprites, single, ppu, texW: sheet.texW, texH: sheet.texH, pivot }) });
  const clips = [];
  let withHands = 0;
  const anyHidden = anims.some(a => a.hands?.some(h => h.hidden));
  if (!single) {
    anims.forEach((a, r) => {
      const sp = sprites.filter(s => s.anim === r);
      const clipName = `${id}_${a.id}`;
      let text = unityAnim({ name: clipName, texGuid, sprites: sp, fps: a.fps, loop: a.loop });
      if (a.hands) {
        text = addUnityHandCurves(text, a.hands.map(h => unityHandLocal(h, { w: cw, h: ch, pivot, ppu })), sp.map((_, i) => num(i / a.fps)), { active: anyHidden });
        withHands++;
      }
      files.push({ path: `${dir}/${clipName}.anim`, kind: "text", text });
      files.push({ path: `${dir}/${clipName}.anim.meta`, kind: "text", text: `fileFormatVersion: 2\nguid: ${hash128(`pixelpipeline:sprite:anim:${clipName}`)}\nNativeFormatImporter:\n  externalObjects: {}\n  mainObjectFileID: 7400000\n  userData: \n  assetBundleName: \n  assetBundleVariant: \n` });
      clips.push(clipName);
    });
  }
  if (ctx.grip) {
    // a sprite can't hold a rotation: the prefab carries the aim (rotation Z = aim)
    const pf = unityWeaponPrefab({ name: id, sprite: { fileID: single ? 21300000 : sprites[0].internalId, guid: texGuid }, aim: ctx.aim, size: [cw / ppu, ch / ppu], seed: `sprite:${id}` });
    files.push({ path: `${dir}/${id}.prefab`, kind: "text", text: pf.prefab });
    files.push({ path: `${dir}/${id}.prefab.meta`, kind: "text", text: pf.meta });
  }
  files.push({
    path: `${dir}/README.txt`, kind: "text", text: [
      `${ctx.name} → Unity`,
      ``,
      `把 ${id} 文件夹整个拖进 Assets（.meta 一起）。贴图已设成 Sprite、Point 过滤、不压缩，Pixels Per Unit = ${ppu}，轴心在${ctx.grip ? `握点（图上 x ${ctx.grip.x}、y ${ctx.grip.y} 像素，从左上角量）` : ctx.pivot === "bottom" ? "脚底" : "中心"}。`,
      single ? `单张图：直接拖进场景就是一个 SpriteRenderer。` : `已切成 ${sprites.length} 个 Sprite；每段动画一个 .anim：${clips.join("、")}。拖到带 SpriteRenderer 的物体上，或放进 Animator Controller。`,
      ...(ctx.grip ? [
        `这是武器：放到人物的 Hand 子物体下面，位置 0，旋转 Z = ${ctx.aim}，握点就正好在手上。`,
        `  武器图本来${aimWords(ctx.aim)}，旋转 Z 填 ${ctx.aim} 它才朝 Hand 指的方向；Hand 左右翻转的帧它会跟着一起翻。`,
        `  更省事：直接把 ${id}.prefab 拖到 Hand 下面，里面就是这张图，位置 0、旋转 Z = ${ctx.aim} 已经填好。`
      ] : []),
      ...(withHands ? ["", ...UNITY_HAND_README(ppu, anyHidden)] : [])
    ].join("\n")
  });
  return { files, info: { target: "unity", ppu, sprites: sprites.length, clips: clips.length, ...(withHands ? { handClips: withHands } : {}) } };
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
  // a weapon's origin is its grip: not centred, shifted by -grip (the Hand node then holds it there)
  // and it is turned by -aim (Godot turns clockwise, y down, around the origin = the grip), so it points right in Hand
  const placement = ctx.grip ? `centered = false\noffset = Vector2(${num(-ctx.grip.x)}, ${num(-ctx.grip.y)})${ctx.aim ? `\nrotation_degrees = ${gdNum(num(-ctx.aim))}` : ""}` : `offset = Vector2(0, ${num(offsetY)})`;
  const handAnims = anims.filter(a => a.hands);
  const handScript = handAnims.length && ctx.frameCount > 1 ? `${lid}_hand.gd` : null;
  if (ctx.frameCount === 1) {
    files.push({
      path: `${dir}/${lid}.tscn`, kind: "text", text: `[gd_scene load_steps=2 format=3]

[ext_resource type="Texture2D" path="${resDir}/${lid}.png" id="1_tex"]

[node name="${id}" type="Sprite2D"]
texture_filter = 1
texture = ExtResource("1_tex")
${placement}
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
    if (handScript) files.push({ path: `${dir}/${handScript}`, kind: "text", text: godotHandScript(`"${ctx.name}"`, handAnims.map(a => [a.id, a.hands])) });
    files.push({
      path: `${dir}/${lid}.tscn`, kind: "text", text: `[gd_scene load_steps=${handScript ? 3 : 2} format=3]

[ext_resource type="SpriteFrames" path="${resDir}/${lid}_frames.tres" id="1_frames"]
${handScript ? `[ext_resource type="Script" path="${resDir}/${handScript}" id="2_hand"]\n` : ""}
[node name="${id}" type="AnimatedSprite2D"]
texture_filter = 1
sprite_frames = ExtResource("1_frames")
animation = &"${anims[0].id}"
autoplay = "${anims[0].id}"
${placement}
${handScript ? `\n[node name="Hand" type="Node2D" parent="."]\nscript = ExtResource("2_hand")\n` : ""}`
    });
  }
  files.push({
    path: `${dir}/README.txt`, kind: "text", text: [
      `${ctx.name} → Godot 4`,
      ``,
      `把 ${lid} 文件夹放到工程里的 ${resDir}（路径要对上）。${lid}.tscn 是现成场景，最近邻过滤。`,
      ctx.frameCount === 1 ? `单张图：Sprite2D。` : `动画：${anims.map(a => `${a.id}（${a.frames.length} 帧，${a.fps} 帧/秒${a.loop ? "，循环" : ""}）`).join("、")}。`,
      ...(ctx.grip ? [
        `这是武器：场景的原点就是握点（centered 关掉、offset = -握点 ${ctx.grip.x}, ${ctx.grip.y}）。把这个场景放到人物的 Hand 节点下面，位置 0，握点就在手上。`,
        ctx.aim ? `  武器图本来${aimWords(ctx.aim)}，所以场景里已经设了 rotation_degrees = ${num(-ctx.aim)}，这样它才朝 Hand 指的方向（别改它，Hand 自己会转）。` : `  武器图本来朝右，不用转（rotation_degrees 保持 0）。`
      ] : []),
      ...(handScript ? [
        ``,
        `挂武器（挂点）：${lid}.tscn 里 AnimatedSprite2D 下面已经有一个 Hand 节点（Node2D，脚本 ${handScript}，里面是每段动画每一帧手的位置）。`,
        `  把武器场景（武器自己导出的 .tscn，原点是握点）拖到 Hand 下面，位置 0。`,
        `  Hand 每帧跟着当前动画、当前帧改位置、角度（rotation_degrees）、左右翻转（scale.x = -1）；武器该在身体后面时打开 show_behind_parent。`,
        `  没有挂点的动画（${anims.filter(a => !a.hands).map(a => a.id).join("、") || "无"}）会把 Hand 藏起来${handAnims.some(a => a.hands.some(h => h.hidden)) ? "，不拿武器的帧（比如死亡）也会" : ""}。自己做的 AnimatedSprite2D 也能用：加一个子节点 Hand 挂上 ${handScript}，动画名要和 ${lid}_frames.tres 里的一样。`
      ] : [])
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

/** exact text replacements (each must be found once) — used to grow the players above into their hand versions */
export function patchText(text, pairs) {
  let t = text;
  for (const [from, to] of pairs) {
    if (t.split(from).length !== 2) throw new Error(`模板里找不到（或不止一处）：${from.slice(0, 60)}`);
    t = t.replace(from, () => to);
  }
  return t;
}

/** PixelSprite with weapons on the hand points; the same API as ROBLOX_SPRITE_PLAYER plus h:Attach / h:Detach */
export const ROBLOX_SPRITE_PLAYER_HANDS = patchText(ROBLOX_SPRITE_PLAYER, [
  [`--   local h = PixelSprite.play(imageLabel, data, "walk")  -- returns a handle; h:Stop()
`, `--   local h = PixelSprite.play(imageLabel, data, "walk")  -- returns a handle; h:Stop()
--   h:Attach(weaponLabel, require(path.to.<weapon>_weapon)) -- the weapon follows the hand point (挂点) of every frame
--   h:Detach()
-- The weapon ImageLabel is moved next to the body (same Parent): it can then be drawn behind it (ZIndex - 1) or in
-- front (ZIndex + 1). Frames whose hand is mirrored show the weapon's mirrored picture (flipImage). The body may use
-- any Position / AnchorPoint / Size; keep its Rotation 0 and don't put it in a UIListLayout / UIGridLayout.
`],
  [`local PixelSprite = {}
`, `local PixelSprite = {}

${ROBLOX_PLACE_WEAPON}
-- for your own animation code: PixelSprite.placeWeapon(body, frameW, frameH, hand, weaponLabel, weaponInfo)
PixelSprite.placeWeapon = placeWeapon
`],
  [`export type Handle = { Stop: (self: Handle) -> () }`, `export type Handle = {
	Stop: (self: Handle) -> (),
	Attach: (self: Handle, weapon: ImageLabel, info: any) -> (),
	Detach: (self: Handle) -> (),
}`],
  [`	local alive = true
	local function show(i: number)
		local f = frames[i] -- { sheet, x, y }
`, `	local alive = true
	local weapon: ImageLabel? = nil
	local weaponInfo: any = nil
	local current = 1
	local function show(i: number)
		local f = frames[i] -- { sheet, x, y, hand = { x, y, angle, flip, behind } }
`],
  [`		label.ImageRectOffset = Vector2.new(f[2], f[3])
	end
`, `		label.ImageRectOffset = Vector2.new(f[2], f[3])
		current = i
		if weapon then
			placeWeapon(label, data.frameSize[1], data.frameSize[2], f.hand, weapon, weaponInfo)
		end
	end
`],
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
        k > 1 ? `${base}_x${k}.png（${cw * k}x${ch * k}）：给 3D 里用（Decal、SurfaceGui、BillboardGui、粒子）。3D 贴图没有像素模式，所以先放大好了。` : ``,
        ...(ctx.grip ? [
          ``,
          `这是武器，可以挂到人物手上（人物用 PixelSprite 播动画，导出时带了挂点）：`,
          `1. 上传 ${base}.png 和 ${base}_flip.png（左右镜像的一张：ImageLabel 不能翻转，手朝反方向的帧用它），编号填进 ${base}_weapon.lua。`,
          `2. ${base}_weapon.lua 建成 ModuleScript。`,
          `3. local h = PixelSprite.play(身体的 ImageLabel, require(人物_frames), "动画名")`,
          `   h:Attach(武器的 ImageLabel, require(${base}_weapon))   -- 武器会被放到身体旁边（同一个 Parent），每帧跟着手走`,
          `   握点：图上 x ${ctx.grip.x}、y ${ctx.grip.y} 像素（从左上角量）。武器图本来${aimWords(ctx.aim)}（aim = ${ctx.aim}），挂上去会自动转到手指的方向。`
        ] : [])
      ].join("\n")
    });
    if (ctx.grip) {
      files.push({ path: `${dir}/${base}_flip.png`, kind: "image", width: cw, height: ch, rgba: mirrorRgba(buf, cw, ch) });
      files.push({
        path: `${dir}/${base}_weapon.lua`, kind: "text", text: `-- generated by PixelPipeline: ${ctx.name} (weapon)
-- upload ${base}.png and ${base}_flip.png, put their ids below; then on a PixelSprite handle: h:Attach(weaponLabel, require(this))
return {
	image = "rbxassetid://0", -- ${base}.png
	flipImage = "rbxassetid://0", -- ${base}_flip.png (mirrored left-right, for frames where the weapon is drawn mirrored)
	size = { ${cw}, ${ch} },
	grip = { ${ctx.grip.x}, ${ctx.grip.y} }, -- the point the hand holds: pixels from the top-left of ${base}.png (in ${base}_flip.png it is at x = ${num(cw - ctx.grip.x)})
	aim = ${ctx.aim}, -- where the weapon points in ${base}.png: degrees clockwise, 0 = right, -45 = up-right (it turns by angle - aim; ${base}_flip.png by angle + aim)
}
`
      });
    }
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
  const hands = ctx.hasHands;
  const lua = `-- generated by PixelPipeline: ${ctx.name}
-- upload the PNG(s) below and put their ids into sheets (same order)
${hands ? `-- hand = the hand point (挂点) of the frame: frame pixels from its top-left corner, y down; angle in degrees clockwise
-- (0 = the weapon points right); flip = weapon drawn mirrored; behind = weapon drawn behind the body;
-- hidden = true: no weapon on this frame
` : ""}return {
	frameSize = { ${cw}, ${ch} },
	pivot = "${ctx.pivot}",
	sheets = {
${sheets.map(f => `		"rbxassetid://0", -- ${f}`).join("\n")}
	},
	animations = {
${anims.map((a, ai) => `		["${a.id}"] = {
			fps = ${num(a.fps)},
			loop = ${a.loop ? "true" : "false"},
			frames = { ${animFrames[ai].map((f, fi) => `{ ${f.join(", ")}${a.hands ? `, hand = ${luaHand(a.hands[fi])}` : ""} }`).join(", ")} }, -- { sheet, x, y${a.hands ? ", hand" : ""} }
		},`).join("\n")}
	},${ctx.grip ? `\n\tgrip = { ${ctx.grip.x}, ${ctx.grip.y} }, -- weapon: the point the hand holds, frame pixels\n\taim = ${ctx.aim}, -- weapon: where it points in the picture, degrees clockwise (0 = right)` : ""}
}
`;
  files.push({ path: `${dir}/${base}_frames.lua`, kind: "text", text: lua });
  files.push({ path: `${dir}/PixelSprite.lua`, kind: "text", text: hands ? ROBLOX_SPRITE_PLAYER_HANDS : ROBLOX_SPRITE_PLAYER });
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
      ...(hands ? [
        `4. 挂武器（挂点）：local h = PixelSprite.play(...)，再 h:Attach(武器的 ImageLabel, require(武器_weapon))。`,
        `   武器_weapon.lua 和 武器_flip.png 来自武器自己的导出（Roblox）。武器会被放到身体旁边（同一个 Parent），每帧按手的位置、角度摆好；`,
        `   该在身体后面的帧 ZIndex 比身体小 1，前面的帧大 1；手朝反方向（flip）的帧换成镜像那张图。h:Detach() 取下。`,
        `   身体的 Rotation 保持 0，也别放进 UIListLayout / UIGridLayout。带挂点的动画：${anims.filter(a => a.hands).map(a => a.id).join("、")}；其他动画里武器会藏起来${anims.some(a => a.hands?.some(h => h.hidden)) ? "，不拿武器的帧（比如死亡）也会" : ""}。`
      ] : []),
      ...(warnings.length ? ["", "提示：", ...warnings.map(w => `- ${w}`)] : [])
    ].join("\n")
  });
  return { files, info: { target: "roblox", still: false, sheets: sheets.length, frames: all.length, warnings } };
}

/** @returns {{ files: object[], summary: object }} */
export function buildSpriteExport({ name, exportName, animations, pivot = "center", grip = null, aim = null, options = {} }) {
  const o = resolveOptions(options);
  const anims0 = (animations || []).filter(a => a?.frames?.length);
  if (!anims0.length) throw new Error("没有可导出的图");
  const { cw, ch, anims, offsetOf } = normalizeFrames(anims0, pivot);
  const base = safeFileName(exportName || name);
  const id = asciiId(exportName, "") || asciiId(name, "") || "PixelSprite";
  // a weapon's grip moves with its (first) frame onto the shared canvas
  const g = cleanGrip(grip), [gox, goy] = offsetOf(anims0[0].frames[0]);
  const ctx = {
    name: name || base, base, id, cw, ch, anims, pivot, frameCount: anims.reduce((s, a) => s + a.frames.length, 0),
    hasHands: anims.some(a => a.hands), grip: g && { x: num(g.x + gox), y: num(g.y + goy) }, aim: g ? cleanAim(aim) : null
  };
  const run = { generic: exportGeneric, roblox: exportRoblox, unity: exportUnity, godot: exportGodot };
  const files = [], targets = [];
  for (const t of o.targets) {
    const r = run[t](ctx, o);
    files.push(...r.files);
    targets.push(r.info);
  }
  return {
    files,
    summary: {
      name: ctx.name, base, id, frameSize: [cw, ch], animations: anims.map(a => ({ name: a.name, frames: a.frames.length, fps: a.fps })), targets,
      ...(ctx.hasHands ? { handAnimations: anims.filter(a => a.hands).length } : {}), ...(ctx.grip ? { grip: ctx.grip, aim: ctx.aim } : {})
    }
  };
}

export { ROBLOX_SPRITE_PLAYER };
