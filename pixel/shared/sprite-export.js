/**
 * Export pixel sprites (a still image, or several named animations) to game engines.
 * Pure ESM — runs in Node and the browser. Returns files; the caller writes them:
 *   { path, kind: "image", width, height, rgba } | { path, kind: "text", text }
 *
 * input:
 *   name          display name
 *   exportName    file / folder name (ASCII recommended)
 *   animations    [{ name, fps, loop, frames: [{ rgba, w, h }], hands?, layers? }]   — a still image = one animation, one frame
 *                 hands: one { x, y, angle, flip, behind, hidden?, scale? } per frame, frame pixels (see shared/hands.js) — the hand
 *                 point (挂点) a separate weapon picture is attached to; hidden = no weapon on that frame (e.g. dying).
 *                 Animations without hands export as before.
 *                 layers: { back: [{ rgba, w, h }], front: [{ rgba, w, h }] } — skeleton (rig) animations: the same frames split
 *                 in two (back = the body behind the weapon, front = the near arm / hand over it; back + front = the frame).
 *                 Every target then draws back → weapon on the hand → front, in sync (see LAYER_SPACE). Animations without
 *                 layers export exactly as before; so do layers that don't fit their frames (+ a line in summary.warnings).
 *                 layersError: why an animation that should have layers comes without them (goes into summary.warnings).
 *   pivot         "center" | "bottom"   (bottom = feet on the bottom edge)
 *   grip          weapon pictures only: { x, y } pixels of the picture = the point the hand holds
 *   aim           weapon pictures only: the direction the weapon points in its own picture, degrees clockwise (y down):
 *                 0 = right, -45 = up-right. Missing = 0. On a hand the picture turns by angle − aim (mirrored: angle + aim)
 *   effects       Map key → { clip, front, back, wav }: the effects the animations fire (animation.fx = baked entries of shared/fx.js with their points in
 *                 frame pixels { x, y, angle, flip }). See fx-export.js. No fx = every file exactly as before
 *   options       { targets, scale, padding, unity: { pixelsPerUnit }, godot: { resDir }, roblox: { maxTexture } }
 */
import { normAngle, scaleField } from "./hands.js";
import { prepareFx, genericFx, FX_SPACE, godotFx, godotFxNode, GODOT_FX_BACK, godotFxReadme, unityFx, addUnityFxEvents, unityFxReadme, robloxFx, withRobloxFx, robloxFxReadme } from "./fx-export.js";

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
    out.push(h && typeof h === "object" ? { x: num(n(h.x)), y: num(n(h.y)), angle: normAngle(h.angle), flip: Boolean(h.flip), behind: Boolean(h.behind), ...(isHidden(h) ? { hidden: true } : {}), ...scaleField(h.scale) } : null);
  }
  if (!out.some(Boolean)) return null;
  // a frame without a point keeps the one before it (the first ones take the first point there is)
  for (let i = 0; i < count; i++) if (!out[i]) out[i] = out[i - 1] || out.find(Boolean);
  return out;
}

/**
 * an animation's layers → { back, front } (each one frame per frame, the same size as it) or null when it has none
 * (or they don't match the frames — then the animation exports as a plain one)
 */
export function cleanLayers(layers, frames) {
  if (!layers || typeof layers !== "object" || !Array.isArray(frames) || !frames.length) return null;
  const ok = list => Array.isArray(list) && list.length === frames.length &&
    list.every((f, i) => f && (f.rgba ? f.rgba.length === f.w * f.h * 4 : Boolean(f.px)) && f.w === frames[i].w && f.h === frames[i].h);
  return ok(layers.back) && ok(layers.front) ? { back: layers.back, front: layers.front } : null;
}

/** Chinese lines for animations that should have layers but export as plain ones (layers missing / not fitting) */
export const layerWarnings = animations => (animations || []).filter(a => a?.frames?.length && (a.layersError || (a.layers && !cleanLayers(a.layers, a.frames))))
  .map(a => `动画「${a.name}」：${a.layersError || "前后两层的图和动画对不上（张数或大小不一样）"}，这段先按不分层导出（武器会整个盖在身体前面或后面）。在「骨骼与特效」里打开一次这个人物，再导出就好。`);

export const LAYER_SPACE = "layers (skeleton animations): every frame is also split in two pictures of the same size and place — back = the body behind the weapon, front = the near arm / hand in front of it (back + front = the whole frame). Draw back, then the weapon on the hand point, then front, all on the same frame. On frames where the weapon goes behind the body (hand.behind) draw the weapon first; skeleton frames then have an empty back and everything in front, so back → weapon → front gives the same picture";

/** { x, y } with finite numbers, or null */
export function cleanGrip(g) {
  return g && typeof g === "object" && Number.isFinite(+g.x) && Number.isFinite(+g.y) ? { x: num(+g.x), y: num(+g.y) } : null;
}

/** a weapon's aim (degrees, -180..180); anything missing / broken = 0 (the picture points right) */
export const cleanAim = a => (a === null || a === undefined || a === "" || !Number.isFinite(+a) ? 0 : normAngle(a));

export const HAND_SPACE = "hand: frame pixels from the frame's top-left corner, y down (fractions allowed); angle = degrees clockwise on screen = where the weapon points, 0 = right; flip = draw the weapon mirrored left-right; behind = draw it behind the body; hidden = true: don't show the weapon on this frame (left out when false). Draw a weapon (grip and aim come with the weapon, aim 0 if it has none): translate(x, y) · rotate(angle - (flip ? -aim : aim)) · scale(flip ? -1 : 1, 1) · translate(-grip.x, -grip.y)";
/** only in exports whose weapon is drawn bigger or smaller (武器大小): what hand.scale means */
export const SCALE_SPACE = "hand.scale (only where it isn't 1): draw the weapon that many times bigger, around the grip (the grip stays on the hand). In an engine: the Hand node's scale = (flip ? -scale : scale, scale). 0.5 / 2 / 3 keep it pixel art, other sizes make its pixels uneven";
/** does any animation hold its weapon bigger or smaller */
export const anyScale = anims => anims.some(a => a.hands?.some(h => h && h.scale !== undefined && h.scale !== 1));
export const GRIP_SPACE = "grip: pixels from the picture's top-left corner, y down = the point the hand holds; aim: the direction the weapon points in its own picture, degrees clockwise (y down), 0 = right, -45 = up-right. On a hand the picture turns by angle - aim (mirrored: angle + aim), so weapon pictures may point any way";

/** Unity: the text of a SpriteRenderer component (after its "--- !u!212" line); go: its GameObject's fileID */
const spriteRendererYaml = (go, sprite, size) => `SpriteRenderer:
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
`;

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
${spriteRendererYaml(go, sprite, size)}`,
    meta: `fileFormatVersion: 2\nguid: ${hash128(`pixelpipeline:weapon-prefab-guid:${seed}`)}\nPrefabImporter:\n  externalObjects: {}\n  userData: \n  assetBundleName: \n  assetBundleVariant: \n`
  };
}

/**
 * Unity: a ready body for skeleton (layered) animations: root SpriteRenderer (the back layer) with the empty child "Hand"
 * (the weapon goes under it) and the child "Front" (SpriteRenderer, the front layer, z -0.02 = nearest to the camera).
 * The clips move Hand and change both pictures. back / front: { fileID, guid } of the sprites shown before anything
 * plays, size in units. Without front: a body that has only one picture. component(fileID, GameObject) → the text of one more component on the root
 * (the effects, fx-export.js).
 */
export function unityLayerPrefab({ name, back, front, size, seed, component = null }) {
  const id = k => BigInt(`0x${hash128(`pixelpipeline:layer-prefab:${seed}:${k}`).slice(0, 15)}`) % 9000000000000000000n + 100000000000000000n;
  // [GameObject, Transform, SpriteRenderer]
  const ids = { root: [id(0), id(1), id(2)], hand: [id(3), id(4)], front: [id(5), id(6), id(7)] }, more = component ? id(8) : null;
  const node = ([go, tr, sr], nm, { father = null, children = [], z = 0, order = 0, sprite = null, extra = null } = {}) => `--- !u!1 &${go}
GameObject:
  m_ObjectHideFlags: 0
  m_CorrespondingSourceObject: {fileID: 0}
  m_PrefabInstance: {fileID: 0}
  m_PrefabAsset: {fileID: 0}
  serializedVersion: 6
  m_Component:
  - component: {fileID: ${tr}}
${sr ? `  - component: {fileID: ${sr}}\n` : ""}${extra ? `  - component: {fileID: ${extra}}\n` : ""}  m_Layer: 0
  m_Name: ${nm}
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
  m_LocalRotation: {x: 0, y: 0, z: 0, w: 1}
  m_LocalPosition: {x: 0, y: 0, z: ${z}}
  m_LocalScale: {x: 1, y: 1, z: 1}
  m_ConstrainProportionsScale: 0
  m_Children:${children.length ? "\n" + children.map(c => `  - {fileID: ${c}}`).join("\n") : " []"}
  m_Father: {fileID: ${father || 0}}
  m_RootOrder: ${order}
  m_LocalEulerAnglesHint: {x: 0, y: 0, z: 0}
${sr ? `--- !u!212 &${sr}\n${spriteRendererYaml(go, sprite, size)}` : ""}${extra ? component(extra, go) : ""}`;
  return {
    prefab: `%YAML 1.1
%TAG !u! tag:unity3d.com,2011:
${node(ids.root, name, { children: front ? [ids.hand[1], ids.front[1]] : [], sprite: back, extra: more })}${front ? node(ids.hand, "Hand", { father: ids.root[1] }) + node(ids.front, "Front", { father: ids.root[1], z: -0.02, order: 1, sprite: front }) : ""}`,
    meta: `fileFormatVersion: 2\nguid: ${hash128(`pixelpipeline:layer-prefab-guid:${seed}`)}\nPrefabImporter:\n  externalObjects: {}\n  userData: \n  assetBundleName: \n  assetBundleVariant: \n`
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
  const pos = l => [l.x, l.y, l.z], rot = l => [0, 0, l.rz], scl = l => [l.sx, l.sy ?? 1, 1];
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
    sx: (h.flip ? -1 : 1) * (h.scale || 1),
    sy: h.scale || 1,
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

export const luaHand = h => `{ x = ${h.x}, y = ${h.y}, angle = ${h.angle}, flip = ${h.flip}, behind = ${h.behind}${h.hidden ? ", hidden = true" : ""}${h.scale && h.scale !== 1 ? `, scale = ${h.scale}` : ""} }`;
/** a Roblox player whose weapons may be drawn bigger or smaller (hand.scale): only exports that have such hands get it */
export const robloxScaled = lua => {
  const pairs = [["\tweapon.Size = UDim2.fromOffset(w * sx, h * sy)\n", "\tlocal k = hand.scale or 1 -- the weapon's size (武器大小), around the grip\n\tweapon.Size = UDim2.fromOffset(w * sx * k, h * sy * k)\n"],
    ["\tlocal dx, dy = (gx - w / 2) * sx, (gy - h / 2) * sy\n", "\tlocal dx, dy = (gx - w / 2) * sx * k, (gy - h / 2) * sy * k\n"]];
  return lua.includes(pairs[0][0]) ? patchText(lua, pairs) : lua;
};
const gdNum = v => (Number.isInteger(v) ? `${v}.0` : `${v}`);

/** Godot 4: the script of the "Hand" Node2D under an AnimatedSprite2D; byAnim: [[animation name, hands]] */
export function godotHandScript(title, byAnim) {
  // (a weapon drawn bigger or smaller somewhere: every entry gets hidden and its size at the end; else the script is as it always was)
  if (byAnim.some(([, hands]) => hands.some(h => h.scale && h.scale !== 1))) return godotScaled(godotPlain(title, byAnim.map(([n, hands]) => [n, hands.map(h => ({ ...h, scaled: true }))])));
  return godotPlain(title, byAnim);
}
const godotScaled = text => patchText(text, [
  ["# animation → one entry per frame: [x, y, angle, flip, behind] (+ true at the end: hidden, no weapon on this frame)\n", "# animation → one entry per frame: [x, y, angle, flip, behind, hidden, scale] (hidden: no weapon on this frame;\n#   scale: the weapon drawn that many times bigger around the grip)\n"],
  ["\tscale = Vector2(-1.0 if flip else 1.0, 1.0)\n", "\tvar k: float = h[6] if h.size() > 6 else 1.0\n\tscale = Vector2(-k if flip else k, k)\n"],
  ["##   scale.x           = -1 when the weapon is drawn mirrored\n", "##   scale             = the weapon's size, scale.x negative when the weapon is drawn mirrored\n"]
]);
function godotPlain(title, byAnim) {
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
${byAnim.map(([name, hands]) => `\t${JSON.stringify(name)}: [${hands.map(h => `[${gdNum(h.x)}, ${gdNum(h.y)}, ${gdNum(h.angle)}, ${h.flip}, ${h.behind}${h.scaled ? `, ${Boolean(h.hidden)}, ${gdNum(h.scale || 1)}` : h.hidden ? ", true" : ""}]`).join(", ")}],`).join("\n")}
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

/** Godot 4: the script of the "Front" AnimatedSprite2D (skeleton layers) under the body's AnimatedSprite2D */
export function godotFrontScript(title) {
  return `extends AnimatedSprite2D
## Front layer (the near arm / hand) of ${title} — generated by PixelPipeline.
## Scene: AnimatedSprite2D (the body = the layer behind the weapon) → Hand (the weapon under it) → Front (this node,
## after Hand). Godot draws children after their parent, in order: body → weapon → Front, so the near hand covers
## the grip. (A weapon with show_behind_parent is drawn before the body; on those frames the body layer is empty.)
## Front always shows the same animation and frame as its parent (and copies centered / offset / flip_h / flip_v /
## self_modulate, and uses its material); animations without a front layer hide it. Don't play Front yourself.


func _ready() -> void:
\tuse_parent_material = true
\tvar body := get_parent() as AnimatedSprite2D
\tif body != null:
\t\t# at once when the body changes, so body, weapon and Front never show different frames
\t\tbody.frame_changed.connect(_on_body_changed)
\t\tbody.animation_changed.connect(_on_body_changed)
\tsync_with_body()


func _on_body_changed() -> void:
\tvar hand := get_parent().get_node_or_null("Hand")
\tif hand != null and hand.has_method("update_hand"):
\t\thand.call("update_hand")
\tsync_with_body()


func _process(_delta: float) -> void:
\tsync_with_body()


func sync_with_body() -> void:
\tvar body := get_parent() as AnimatedSprite2D
\tif body == null or sprite_frames == null or not sprite_frames.has_animation(body.animation):
\t\tvisible = false
\t\treturn
\tif is_playing():
\t\tstop()
\tif animation != body.animation:
\t\tanimation = body.animation
\tframe = body.frame
\tcentered = body.centered
\toffset = body.offset
\tflip_h = body.flip_h
\tflip_v = body.flip_v
\tself_modulate = body.self_modulate
\tposition = Vector2.ZERO
\tvisible = true
`;
}

/** Lua, shared by PixelSprite and PixelAtlas: the front layer (skeleton animations) — an ImageLabel over the body */
export const ROBLOX_PLACE_FRONT = `-- Skeleton (layered) animations: the body ImageLabel shows the layer behind the weapon; the near arm / hand is a
-- second ImageLabel next to it (same Parent, named <body>_Front, made here) drawn over the weapon: ZIndex + 2
-- (the weapon is body ZIndex - 1 or + 1). It copies the body's Size / Position / AnchorPoint / Visible / colour… the
-- moment they change (also after the animation ended or was stopped) and goes away with the body.
type Front = { label: ImageLabel, on: boolean, conns: { RBXScriptConnection } }
local FRONT_COPIES = { "Size", "Position", "AnchorPoint", "ZIndex", "Visible", "ImageColor3", "ImageTransparency", "ScaleType", "Parent" }
local fronts = (setmetatable({}, { __mode = "k" }) :: any) :: { [any]: Front }

local function followBody(body: any, front: Front)
	local f = front.label
	f.Size = body.Size
	f.Position = body.Position
	f.AnchorPoint = body.AnchorPoint
	f.ZIndex = body.ZIndex + 2
	f.ImageColor3 = body.ImageColor3
	f.ImageTransparency = body.ImageTransparency
	f.ScaleType = body.ScaleType
	f.Visible = front.on and body.Visible
	if f.Parent ~= body.Parent then
		f.Parent = body.Parent
	end
end

-- the body was removed: remove its front layer too
local function dropFront(body: any)
	local front = fronts[body]
	if front then
		fronts[body] = nil
		for _, c in front.conns do
			c:Disconnect()
		end
		front.label:Destroy()
	end
end

local function placeFront(body: any, image: string?, x: number, y: number, w: number, h: number)
	local front = fronts[body]
	if image == nil then
		-- no front layer on this frame (an animation without layers): hide it
		if front and front.on then
			front.on = false
			front.label.Visible = false
		end
		return
	end
	if front == nil then
		local label = Instance.new("ImageLabel")
		label.Name = body.Name .. "_Front"
		label.BackgroundTransparency = 1
		label.BorderSizePixel = 0
		label.ResampleMode = Enum.ResamplerMode.Pixelated
		local made: Front = { label = label, on = true, conns = {} }
		for _, prop in FRONT_COPIES do
			local changed = body:GetPropertyChangedSignal(prop):Connect(function()
				followBody(body, made)
			end)
			table.insert(made.conns, changed)
		end
		local destroying = body.Destroying:Connect(function()
			dropFront(body)
		end)
		table.insert(made.conns, destroying)
		fronts[body] = made
		front = made
	end
	local f = front.label
	if f.Image ~= image then
		f.Image = image :: string
	end
	f.ImageRectOffset = Vector2.new(x, y)
	f.ImageRectSize = Vector2.new(w, h)
	front.on = true
	followBody(body, front)
end
`;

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
      // skeleton layers move onto the shared canvas exactly like their frames
      const layers = cleanLayers(a.layers, a.frames);
      return {
        name: a.name || `anim${i}`,
        id: asciiId(a.name, `anim${i}`).toLowerCase(),
        fps: Math.max(1, +a.fps || 8),
        loop: a.loop !== false,
        frames: a.frames.map(place),
        hands: hands && hands.map((h, k) => { const [ox, oy] = offsetOf(a.frames[k]); return { ...h, x: num(h.x + ox), y: num(h.y + oy) }; }),
        ...(layers ? { layers: { back: layers.back.map(place), front: layers.front.map(place) } } : {}),
        // (so do the places of the effects; every frame of an animation is the same size)
        ...(a.fx?.length ? { fx: a.fx.map(e => ({ ...e, points: e.points.map(p => { const [ox, oy] = offsetOf(a.frames[0]); return { ...p, x: num(p.x + ox), y: num(p.y + oy) }; }) })) } : {})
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
  // skeleton layers: two more sheets laid out exactly like the main one (+ the layer frames of layered animations)
  const layerFiles = {};
  if (ctx.hasLayers) {
    for (const L of ["back", "front"]) {
      const sh = packRows(ctx.layerRows[L], cw, ch, o.padding);
      layerFiles[L] = `${base}_${L}.png`;
      files.push({ path: `generic/${base}_${L}.png`, kind: "image", width: sh.texW, height: sh.texH, rgba: sh.rgba });
      if (o.scale > 1) files.push({ path: `generic/${base}_${L}_x${o.scale}.png`, kind: "image", width: sh.texW * o.scale, height: sh.texH * o.scale, rgba: upscale(sh.rgba, sh.texW, sh.texH, o.scale) });
    }
    anims.forEach(a => a.layers && ["back", "front"].forEach(L => a.layers[L].forEach((buf, i) => files.push({
      path: `generic/frames/${base}_${a.id}_${String(i).padStart(2, "0")}_${L}.png`, kind: "image", width: cw, height: ch, rgba: buf
    }))));
  }
  const fx = ctx.fx && genericFx(ctx.fx, anims, { dir: "generic", gap: o.padding, scale: o.scale, upscale });
  if (fx) files.push(...fx.files);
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
        animations: anims.map(a => ({ name: a.name, fps: a.fps, loop: a.loop, frames: a.frames.length, ...(ctx.hasLayers && a.layers ? { layers: true } : {}), ...(fx?.fxOf(a) ? { fx: fx.fxOf(a) } : {}) })),
        ...(fx ? { effects: fx.effects, fxSpace: FX_SPACE } : {}),
        ...(ctx.hasHands ? { handSpace: HAND_SPACE } : {}),
        ...(ctx.hasScale ? { scaleSpace: SCALE_SPACE } : {}),
        ...(ctx.hasLayers ? { layers: { back: layerFiles.back, front: layerFiles.front, order: ["back", "weapon", "front"], layerSpace: LAYER_SPACE } } : {}),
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

/**
 * Skeleton layers in a clip written by unityAnim / atlas unityClip (after addUnityHandCurves, if any): the child "Front"
 * (a SpriteRenderer) shows the front layer — sprites: one { guid, internalId } per key, at times — and/or is switched
 * on / off for the whole clip (active: 1 / 0; null = no on/off curve). The root's own sprite curve shows the back layer.
 */
export function addUnityFrontLayer(clip, { sprites = null, times = [], active = null } = {}) {
  const path = "Front", crc = crc32(path);
  const swap = (s, from, to) => {
    if (!s.includes(from)) throw new Error(`Unity 动画模板里找不到「${from.trim()}」`);
    return s.replace(from, () => to);
  };
  const ref = s => `{fileID: ${s.internalId}, guid: ${s.guid}, type: 3}`;
  // the root's sprite binding (typeID 212, path 0): float bindings go before it, the Front sprite binding after it
  const rootSprite = "    - serializedVersion: 2\n      path: 0\n      attribute: 0\n      script: {fileID: 0}\n      typeID: 212\n      customType: 23\n      isPPtrCurve: 1\n";
  let t = clip;
  if (active === 0 || active === 1) {
    const curve = `  - curve:
      serializedVersion: 2
      m_Curve:
      - serializedVersion: 3
        time: 0
        value: ${active}
        inSlope: Infinity
        outSlope: Infinity
        tangentMode: 103
        weightedMode: 0
        inWeight: 0
        outWeight: 0
      m_PreInfinity: 2
      m_PostInfinity: 2
      m_RotationOrder: 4
    attribute: m_IsActive
    path: ${path}
    classID: 1
    script: {fileID: 0}`;
    t = t.includes("  m_FloatCurves: []\n") ? swap(t, "  m_FloatCurves: []\n", `  m_FloatCurves:\n${curve}\n`) : swap(t, "  m_PPtrCurves:\n", `${curve}\n  m_PPtrCurves:\n`);
    t = t.includes("  m_EditorCurves: []\n") ? swap(t, "  m_EditorCurves: []\n", `  m_EditorCurves:\n${curve}\n`) : swap(t, "  m_EulerEditorCurves:", `${curve}\n  m_EulerEditorCurves:`);
    t = swap(t, rootSprite, `    - serializedVersion: 2\n      path: ${crc}\n      attribute: ${crc32("m_IsActive")}\n      script: {fileID: 0}\n      typeID: 1\n      customType: 0\n      isPPtrCurve: 0\n${rootSprite}`);
  }
  if (sprites && sprites.length) {
    const keys = sprites.map((s, i) => `    - time: ${times[i]}\n      value: ${ref(s)}`).join("\n");
    t = swap(t, "  m_SampleRate:", `  - curve:\n${keys}\n    attribute: m_Sprite\n    path: ${path}\n    classID: 212\n    script: {fileID: 0}\n  m_SampleRate:`);
    t = swap(t, rootSprite, `${rootSprite}    - serializedVersion: 2\n      path: ${crc}\n      attribute: 0\n      script: {fileID: 0}\n      typeID: 212\n      customType: 23\n      isPPtrCurve: 1\n`);
    t = swap(t, "  m_AnimationClipSettings:", `${sprites.map(s => `    - ${ref(s)}`).join("\n")}\n  m_AnimationClipSettings:`);
  }
  return t;
}

/** Unity README lines for skeleton layers: the layered animations, the others (names joined, "" = none) */
export const UNITY_LAYER_README = (anims, others, prefab) => [
  `骨骼动画分了两层（${anims}）：武器要夹在身体和前面那只手中间。`,
  `  最省事：把 ${prefab} 拖进场景，身体、Hand、Front 都搭好了；再把 .anim 拖到它身上（Unity 会自动加 Animator），武器放到 Hand 下面。`,
  `  少了 Front 子物体，前面那只手就不显示，所以别只用一个 SpriteRenderer 放这些动画。自己搭的话：`,
  `  1. 播放动画的物体（SpriteRenderer + Animator）自己显示「身后层」（身体，在武器后面）。`,
  `  2. 在它下面再建一个子物体，名字必须叫 Front，加一个 SpriteRenderer（Sorting Layer、Order in Layer 和身体一样），位置 (0, 0, -0.02)：`,
  `     动画每帧给它换「前手层」的图（近侧手臂和手，盖在武器上面），和身体同一帧切换。`,
  `  3. 武器照常放在 Hand 下面：Hand 的 z 是 ±0.01，所以前后顺序是 身体(0) → 武器(-0.01) → Front(-0.02)；武器该在身体后面的帧 Hand 的 z = +0.01，这时身后层是空的，整个身体都在 Front 里，武器就在最后面。`,
  `  项目要是改成了按 Y 轴排序（Transparency Sort Mode = Custom Axis），z 就不管用了：把 Front 的 Order in Layer 设成比身体大 2，武器在前面的帧比身体大 1。`,
  `  人物要转身就把整个物体的 x 缩放设成 -1（别用 SpriteRenderer 的 Flip X，那只翻身体这一层）；几个人物会叠在一起时，给人物加一个 Sorting Group，各层才不会互相穿插。`,
  ...(others ? [`  没分层的动画（${others}）会把 Front 关掉（Active 勾掉），分层的动画会把它打开。`] : [])
];

/** ppu; hidden: some frames have no weapon */
/** README line for exports whose weapon is drawn bigger or smaller */
export const SIZE_README = "  武器大小：这个人物的武器不是原图大小，每帧挂点里带着 scale（Unity 是 Hand 的缩放，Godot 是 Hand 的 scale，Roblox 是 hand.scale），武器按握点放大缩小，不用自己改。0.5、2、3 倍像素是整的，别的倍数像素会糙。";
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

const fxPart = (fx, ctx, pivot) => (compId, go) => fx.component(compId, go, ctx.anims.map(a => ({ id: a.id, fps: a.fps, loop: a.loop, w: ctx.cw, h: ctx.ch, pivot: pivotNorm(pivot) })));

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
  // skeleton layers: two more textures sliced exactly like the main one; the body shows back, the child "Front" front
  const layer = {};
  if (ctx.hasLayers && !single) {
    for (const L of ["back", "front"]) {
      const sh = packRows(ctx.layerRows[L], cw, ch, o.padding);
      const guid = hash128(`pixelpipeline:sprite:tex:${id}:${L}`);
      const list = sprites.map((s, k) => ({ ...s, name: `${id}_${L}_${s.name.slice(id.length + 1)}`, spriteId: hash128(`pixelpipeline:sprite:${id}:${L}:${k}`) }));
      layer[L] = { guid, list };
      files.push({ path: `${dir}/${id}_${L}.png`, kind: "image", width: sh.texW, height: sh.texH, rgba: sh.rgba });
      files.push({ path: `${dir}/${id}_${L}.png.meta`, kind: "text", text: unityTextureMeta({ guid, sprites: list, single: false, ppu, texW: sh.texW, texH: sh.texH, pivot }) });
    }
  }
  const fx = ctx.fx && unityFx(ctx.fx, { dir, id, ppu, gap: o.padding, seed: `sprite:${id}` });
  if (fx) files.push(...fx.files);
  let fired = 0;
  if (!single) {
    anims.forEach((a, r) => {
      const sp = sprites.filter(s => s.anim === r);
      const clipName = `${id}_${a.id}`;
      const lay = layer.back && a.layers;
      let text = unityAnim({ name: clipName, texGuid: lay ? layer.back.guid : texGuid, sprites: lay ? layer.back.list.filter(s => s.anim === r) : sp, fps: a.fps, loop: a.loop });
      if (a.hands) {
        text = addUnityHandCurves(text, a.hands.map(h => unityHandLocal(h, { w: cw, h: ch, pivot, ppu })), sp.map((_, i) => num(i / a.fps)), { active: anyHidden });
        withHands++;
      }
      if (layer.back) {
        // Front shows the front layer; it is switched off in animations without layers (and on again in the others)
        text = addUnityFrontLayer(text, {
          sprites: lay ? layer.front.list.filter(s => s.anim === r).map(s => ({ guid: layer.front.guid, internalId: s.internalId })) : null,
          times: sp.map((_, i) => num(i / a.fps)),
          active: ctx.plainNames.length ? (lay ? 1 : 0) : null
        });
      }
      const fires = ctx.fx?.anims.get(a.id);
      if (fires) { text = addUnityFxEvents(text, fires, a.fps, fired); fired += fires.length; }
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
  if (fx && !layer.back) {
    // no layers: the ready body is one picture that fires the effects
    const pf = unityLayerPrefab({ name: id, back: { fileID: sprites[0].internalId, guid: texGuid }, front: null, size: [cw / ppu, ch / ppu], seed: `sprite:${id}`, component: fxPart(fx, ctx, pivot) });
    files.push({ path: `${dir}/${id}_body.prefab`, kind: "text", text: pf.prefab });
    files.push({ path: `${dir}/${id}_body.prefab.meta`, kind: "text", text: pf.meta });
  }
  if (layer.back) {
    // the ready body: back + Hand + Front, showing the first layered frame
    const k = sprites.findIndex(s => anims[s.anim].layers), ref = L => ({ fileID: layer[L].list[k].internalId, guid: layer[L].guid });
    const pf = unityLayerPrefab({ name: id, back: ref("back"), front: ref("front"), size: [cw / ppu, ch / ppu], seed: `sprite:${id}`, component: fx && fxPart(fx, ctx, pivot) });
    files.push({ path: `${dir}/${id}_body.prefab`, kind: "text", text: pf.prefab });
    files.push({ path: `${dir}/${id}_body.prefab.meta`, kind: "text", text: pf.meta });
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
      ...(withHands ? ["", ...UNITY_HAND_README(ppu, anyHidden), ...(ctx.hasScale ? [SIZE_README] : [])] : []),
      ...(layer.back ? ["", `分层的图：${id}_back.png（身后层）、${id}_front.png（前手层），切法和 ${id}.png 一样；${id}.png 还是完整的一张（不带武器时直接用）。`,
        ...UNITY_LAYER_README(ctx.layerNames.join("、"), ctx.plainNames.join("、"), `${id}_body.prefab`)] : []),
      ...(fx ? unityFxReadme(ctx.fx, `${id}_body.prefab`, fx.cls) : [])
    ].join("\n")
  });
  return { files, info: { target: "unity", ppu, sprites: sprites.length, clips: clips.length, ...(withHands ? { handClips: withHands } : {}), ...(layer.back ? { layerClips: ctx.layerNames.length } : {}) } };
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
    // SpriteFrames over one sheet (all rows have the main sheet's layout): rows = the animation indexes to put in
    const framesTres = (png, rows) => {
      const subs = [], animText = [];
      let n = 0;
      rows.forEach(r => {
        const a = anims[r];
        const fr = a.frames.map((_, i) => {
          const rc = sheet.rects[r][i];
          const sid = `AtlasTexture_${n++}`;
          subs.push(`[sub_resource type="AtlasTexture" id="${sid}"]\natlas = ExtResource("1_tex")\nregion = Rect2(${rc.x}, ${rc.y}, ${rc.w}, ${rc.h})\n`);
          return `{\n"duration": 1.0,\n"texture": SubResource("${sid}")\n}`;
        });
        animText.push(`{\n"frames": [${fr.join(", ")}],\n"loop": ${a.loop ? "true" : "false"},\n"name": &"${a.id}",\n"speed": ${num(a.fps)}\n}`);
      });
      return `[gd_resource type="SpriteFrames" load_steps=${n + 2} format=3]

[ext_resource type="Texture2D" path="${resDir}/${png}" id="1_tex"]

${subs.join("\n")}
[resource]
animations = [${animText.join(", ")}]
`;
    };
    const allRows = anims.map((_, r) => r);
    files.push({ path: `${dir}/${lid}_frames.tres`, kind: "text", text: framesTres(`${lid}.png`, allRows) });
    if (handScript) files.push({ path: `${dir}/${handScript}`, kind: "text", text: godotHandScript(`"${ctx.name}"`, handAnims.map(a => [a.id, a.hands])) });
    // skeleton layers: the body plays <lid>_back_frames.tres (the layer behind the weapon), a child "Front" (after Hand)
    // shows the front layer of the same frame; <lid>_frames.tres stays the whole picture
    const front = ctx.hasLayers ? `${lid}_front.gd` : null;
    if (front) {
      for (const L of ["back", "front"]) {
        const sh = packRows(ctx.layerRows[L], cw, ch, o.padding);
        files.push({ path: `${dir}/${lid}_${L}.png`, kind: "image", width: sh.texW, height: sh.texH, rgba: sh.rgba });
      }
      files.push({ path: `${dir}/${lid}_back_frames.tres`, kind: "text", text: framesTres(`${lid}_back.png`, allRows) });
      files.push({ path: `${dir}/${lid}_front_frames.tres`, kind: "text", text: framesTres(`${lid}_front.png`, allRows.filter(r => anims[r].layers)) });
      files.push({ path: `${dir}/${front}`, kind: "text", text: godotFrontScript(`"${ctx.name}"`) });
    }
    const fxFile = ctx.fx ? `${lid}_fx.gd` : null;
    if (fxFile) files.push(...godotFx(ctx.fx, { dir, stem: `${lid}_fx`, title: `"${ctx.name}"`, gap: o.padding }));
    // before the script runs (the editor) Front matches the body's first animation: the same one, or hidden
    const firstLayered = front && anims.find(a => a.layers).id;
    files.push({
      path: `${dir}/${lid}.tscn`, kind: "text", text: `[gd_scene load_steps=${(handScript ? 3 : 2) + (front ? 2 : 0) + (fxFile ? 1 : 0)} format=3]

[ext_resource type="SpriteFrames" path="${resDir}/${lid}${front ? "_back" : ""}_frames.tres" id="1_frames"]
${handScript ? `[ext_resource type="Script" path="${resDir}/${handScript}" id="2_hand"]\n` : ""}${front ? `[ext_resource type="SpriteFrames" path="${resDir}/${lid}_front_frames.tres" id="3_front"]\n[ext_resource type="Script" path="${resDir}/${front}" id="4_front"]\n` : ""}${fxFile ? `[ext_resource type="Script" path="${resDir}/${fxFile}" id="5_fx"]\n` : ""}
[node name="${id}" type="AnimatedSprite2D"]
texture_filter = 1
sprite_frames = ExtResource("1_frames")
animation = &"${anims[0].id}"
autoplay = "${anims[0].id}"
${placement}
${fxFile ? GODOT_FX_BACK : ""}${handScript ? `\n[node name="Hand" type="Node2D" parent="."]\nscript = ExtResource("2_hand")\n` : ""}${front ? `\n[node name="Front" type="AnimatedSprite2D" parent="."]\n${anims[0].layers ? "" : "visible = false\n"}sprite_frames = ExtResource("3_front")\nanimation = &"${firstLayered}"\n${placement}\nscript = ExtResource("4_front")\n` : ""}${fxFile ? godotFxNode("5_fx") : ""}`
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
        ...(ctx.hasScale ? [SIZE_README] : []),
        `  没有挂点的动画（${anims.filter(a => !a.hands).map(a => a.id).join("、") || "无"}）会把 Hand 藏起来${handAnims.some(a => a.hands.some(h => h.hidden)) ? "，不拿武器的帧（比如死亡）也会" : ""}。自己做的 AnimatedSprite2D 也能用：加一个子节点 Hand 挂上 ${handScript}，动画名要和 ${lid}_frames.tres 里的一样。`
      ] : []),
      ...(ctx.hasLayers && ctx.frameCount > 1 ? [
        ``,
        `骨骼动画分了两层（${ctx.layerNames.join("、")}）：武器要夹在身体和前面那只手中间。${lid}.tscn 已经搭好了：`,
        `  身体（AnimatedSprite2D）放的是 ${lid}_back_frames.tres（身后层，在武器后面）；它下面在 Hand 之后还有一个 Front（AnimatedSprite2D，${lid}_front_frames.tres + ${lid}_front.gd），`,
        `  每帧跟身体放同一段动画、同一帧（也跟着 offset / flip_h），画在武器上面。Godot 按「父节点 → 子节点按顺序」画，所以是 身体 → 武器 → 前手；Front 一定要排在 Hand 后面。`,
        `  武器该在身体后面的帧（show_behind_parent）身后层是空的，整个身体都在 Front 里，武器就在最后面。${ctx.plainNames.length ? `没分层的动画（${ctx.plainNames.join("、")}）会把 Front 藏起来。` : ""}`,
        `  ${lid}_frames.tres / ${lid}.png 还是完整的一张（不带武器时直接用）；${lid}_back.png、${lid}_front.png 是两层的图，排法和 ${lid}.png 一样。`
      ] : []),
      ...(ctx.fx ? godotFxReadme(ctx.fx, `${lid}.tscn`, `${lid}_fx.gd`) : [])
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

/**
 * A player (PixelSprite / PixelAtlas, with or without hands) grown to show skeleton layers: placeFront + dropFront
 * added after `local <Module> = {}`, the heartbeat removes the front layer with the body; show is the caller's patch.
 */
export function withFrontLayer(player, moduleName, showPairs) {
  return patchText(player, [
    [`local ${moduleName} = {}\n`, `local ${moduleName} = {}\n\n${ROBLOX_PLACE_FRONT}
-- for your own animation code: ${moduleName}.placeFront(body, image, x, y, w, h) (image nil = hide)\n${moduleName}.placeFront = placeFront\n`],
    [`		if not alive or label.Parent == nil then
			conn:Disconnect()
			return
		end`, `		if not alive or label.Parent == nil then
			conn:Disconnect()
			if label.Parent == nil then
				dropFront(label)
			end
			return
		end`],
    ...showPairs
  ]);
}

/** PixelSprite with skeleton layers: frames may carry front = { sheet, x, y } (the near hand, drawn over the weapon) */
const spriteWithLayers = player => withFrontLayer(player, "PixelSprite", [
  [`		label.ImageRectOffset = Vector2.new(f[2], f[3])
`, `		label.ImageRectOffset = Vector2.new(f[2], f[3])
		local fr = f.front
		if fr then
			placeFront(label, data.sheets[fr[1]], fr[2], fr[3], data.frameSize[1], data.frameSize[2])
		else
			placeFront(label, nil, 0, 0, 0, 0)
		end
`]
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
  // skeleton layers: the body shows the back layer, the front layer comes after every body frame (the whole picture
  // isn't needed: PixelSprite always draws both)
  const layered = ctx.hasLayers;
  anims.forEach((a, ai) => (layered && a.layers ? a.layers.back : a.frames).forEach((buf, fi) => all.push({ ai, fi, buf })));
  if (layered) anims.forEach((a, ai) => a.layers && a.layers.front.forEach((buf, fi) => all.push({ ai, fi, buf, front: true })));
  const sheetCount = Math.ceil(all.length / perSheet);
  const sheets = [];
  const animFrames = anims.map(() => []), animFronts = anims.map(() => []);
  for (let sIdx = 0; sIdx < sheetCount; sIdx++) {
    const chunk = all.slice(sIdx * perSheet, (sIdx + 1) * perSheet);
    const usedCols = Math.min(cols, chunk.length), usedRows = Math.ceil(chunk.length / cols);
    const texW = usedCols * cw + (usedCols - 1) * gap, texH = usedRows * ch + (usedRows - 1) * gap;
    const rgba = new Uint8ClampedArray(texW * texH * 4);
    chunk.forEach((f, k) => {
      const x = (k % cols) * (cw + gap), y = Math.floor(k / cols) * (ch + gap);
      for (let yy = 0; yy < ch; yy++) rgba.set(f.buf.subarray(yy * cw * 4, (yy + 1) * cw * 4), ((y + yy) * texW + x) * 4);
      (f.front ? animFronts : animFrames)[f.ai][f.fi] = [sIdx + 1, x, y];
    });
    const img = sheetCount > 1 ? `${base}_${sIdx + 1}.png` : `${base}.png`;
    files.push({ path: `${dir}/${img}`, kind: "image", width: texW, height: texH, rgba });
    sheets.push(img);
  }
  const hands = ctx.hasHands;
  const fx = ctx.fx && robloxFx(ctx.fx, { dir, base, gap, max });
  if (fx) files.push(...fx.files);
  const lua = `-- generated by PixelPipeline: ${ctx.name}
-- upload the PNG(s) below and put their ids into sheets (same order)
${hands ? `-- hand = the hand point (挂点) of the frame: frame pixels from its top-left corner, y down; angle in degrees clockwise
-- (0 = the weapon points right); flip = weapon drawn mirrored; behind = weapon drawn behind the body;
-- hidden = true: no weapon on this frame
${ctx.hasScale ? "-- scale = the weapon drawn that many times bigger around the grip (only where it isn't 1)\n" : ""}` : ""}${layered ? `-- front = { sheet, x, y }: skeleton animations are split in two layers — the frame itself is the body behind the
-- weapon, front is the near arm / hand drawn over the weapon (PixelSprite draws body → weapon → front)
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
			frames = { ${animFrames[ai].map((f, fi) => `{ ${f.join(", ")}${layered && a.layers ? `, front = { ${animFronts[ai][fi].join(", ")} }` : ""}${a.hands ? `, hand = ${luaHand(a.hands[fi])}` : ""} }`).join(", ")} }, -- { sheet, x, y${layered && a.layers ? ", front" : ""}${a.hands ? ", hand" : ""} }${fx?.fires(a.id) ? `\n\t\t\tfx = ${fx.fires(a.id)},` : ""}
		},`).join("\n")}
	},${ctx.grip ? `\n\tgrip = { ${ctx.grip.x}, ${ctx.grip.y} }, -- weapon: the point the hand holds, frame pixels\n\taim = ${ctx.aim}, -- weapon: where it points in the picture, degrees clockwise (0 = right)` : ""}
${fx ? fx.table : ""}}
`;
  files.push({ path: `${dir}/${base}_frames.lua`, kind: "text", text: lua });
  // the layers player is the biggest one (also weapons): it plays every export, so one copy can serve all characters
  const player = hands || layered || fx ? ROBLOX_SPRITE_PLAYER_HANDS : ROBLOX_SPRITE_PLAYER, shown = layered || fx ? spriteWithLayers(player) : player;
  const sized = ctx.hasScale ? robloxScaled(shown) : shown;
  files.push({ path: `${dir}/PixelSprite.lua`, kind: "text", text: fx ? withRobloxFx(sized, "PixelSprite", "data.frameSize[1], data.frameSize[2]") : sized });
  files.push({
    path: `${dir}/README.txt`, kind: "text", text: [
      `${ctx.name} → Roblox`,
      ``,
      `${anims.length} 段动画、${all.length} ${layered ? "张小图（分层的动画每帧两张）" : "帧"}，拼成 ${sheets.length} 张图：${sheets.join("、")}（单帧 ${cw}x${ch}，每张最大 ${max}x${max}）。`,
      `1. 上传这些 PNG，按顺序把编号填进 ${base}_frames.lua 的 sheets。`,
      `2. ${base}_frames.lua 和 PixelSprite.lua 都建成 ModuleScript。`,
      `3. PixelSprite.play(某个 ImageLabel, require(${base}_frames), "${anims[0].id}")`,
      `   动画名：${anims.map(a => a.id).join("、")}`,
      `   播放时会自动设 ResampleMode = Pixelated；ImageLabel 尺寸用单帧的整数倍最清楚。`,
      ...(hands ? [
        `4. 挂武器（挂点）：local h = PixelSprite.play(...)，再 h:Attach(武器的 ImageLabel, require(武器_weapon))。`,
        `   武器_weapon.lua 和 武器_flip.png 来自武器自己的导出（Roblox）。武器会被放到身体旁边（同一个 Parent），每帧按手的位置、角度摆好；`,
        `   该在身体后面的帧 ZIndex 比身体小 1，前面的帧大 1；手朝反方向（flip）的帧换成镜像那张图。h:Detach() 取下。`,
        ...(ctx.hasScale ? [SIZE_README] : []),
        `   身体的 Rotation 保持 0，也别放进 UIListLayout / UIGridLayout。带挂点的动画：${anims.filter(a => a.hands).map(a => a.id).join("、")}；其他动画里武器会藏起来${anims.some(a => a.hands?.some(h => h.hidden)) ? "，不拿武器的帧（比如死亡）也会" : ""}。`
      ] : []),
      ...(layered ? [
        `${hands ? 5 : 4}. 骨骼动画分了两层（${ctx.layerNames.join("、")}）：身体的 ImageLabel 显示「身后层」，PixelSprite 会在它旁边（同一个 Parent）自动建一个 <身体名字>_Front 的 ImageLabel 显示「前手层」，`,
        `   ZIndex 比身体大 2（武器是身体 ±1），所以是 身体 → 武器 → 前手，和身体同一帧切换，位置、大小、AnchorPoint、Visible、颜色一直跟着身体（动画放完、停掉以后也跟）。身体删掉时它也一起删。
   别在身体里面放 UIAspectRatioConstraint / UIScale（前手层学不到），放在外面那层 Frame 上；几个人物会叠在一起时，每个人物放进自己的 Frame。`,
        `   图里存的就是这两层（分层的动画没有完整的一张）。几个人物共用一个 PixelSprite 时，用这一份（不分层的、不拿武器的它也能放；别的导出里那份不会画前手层）。${ctx.plainNames.length ? `没分层的动画（${ctx.plainNames.join("、")}）会把前手层藏起来。` : ""}`
      ] : []),
      ...(fx ? robloxFxReadme(ctx.fx, { base, sheets: fx.sheets, player: "PixelSprite", data: `${base}_frames.lua` }) : []),
      ...(warnings.length ? ["", "提示：", ...warnings.map(w => `- ${w}`)] : [])
    ].join("\n")
  });
  return { files, info: { target: "roblox", still: false, sheets: sheets.length, frames: all.length, warnings } };
}

/** @returns {{ files: object[], summary: object }} */
export function buildSpriteExport({ name, exportName, animations, pivot = "center", grip = null, aim = null, effects = null, options = {} }) {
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
    hasHands: anims.some(a => a.hands), hasScale: anyScale(anims), grip: g && { x: num(g.x + gox), y: num(g.y + goy) }, aim: g ? cleanAim(aim) : null
  };
  // skeleton layers (only for animations: a single picture has nothing to play in sync)
  ctx.hasLayers = ctx.frameCount > 1 && anims.some(a => a.layers);
  if (ctx.hasLayers) {
    const blank = new Uint8ClampedArray(cw * ch * 4);
    // same rows / columns as the main sheet: animations without layers are all body (back) and nothing in front
    ctx.layerRows = {
      back: anims.map(a => ({ frames: a.layers ? a.layers.back : a.frames })),
      front: anims.map(a => ({ frames: a.layers ? a.layers.front : a.frames.map(() => blank) }))
    };
    ctx.layerNames = anims.filter(a => a.layers).map(a => a.id);
    ctx.plainNames = anims.filter(a => !a.layers).map(a => a.id);
  }
  const fx = ctx.frameCount > 1 && anims.some(a => a.fx) ? prepareFx(anims.map(a => ({ ...a, count: a.frames.length })), effects) : null;
  if (fx?.effects.length) ctx.fx = fx;
  const run = { generic: exportGeneric, roblox: exportRoblox, unity: exportUnity, godot: exportGodot };
  const files = [], targets = [], warnings = [...layerWarnings(anims0), ...(fx?.warnings || [])];
  for (const t of o.targets) {
    const r = run[t](ctx, o);
    files.push(...r.files);
    targets.push(r.info);
  }
  return {
    files,
    summary: {
      name: ctx.name, base, id, frameSize: [cw, ch], animations: anims.map(a => ({ name: a.name, frames: a.frames.length, fps: a.fps })), targets,
      ...(ctx.hasHands ? { handAnimations: anims.filter(a => a.hands).length } : {}), ...(ctx.grip ? { grip: ctx.grip, aim: ctx.aim } : {}), ...(ctx.hasLayers ? { layerAnimations: ctx.layerNames.length } : {}), ...(ctx.fx ? { fxAnimations: ctx.fx.anims.size, effects: ctx.fx.effects.map(e => e.name) } : {}), ...(warnings.length ? { warnings } : {})
    }
  };
}

export { ROBLOX_SPRITE_PLAYER };
