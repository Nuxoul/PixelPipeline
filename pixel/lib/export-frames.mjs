/** What is exported of an asset, from its files: for the server, and for the workers (heavy-jobs.mjs). No file is read in here. */
import { decodePng } from "./png.mjs";
import { defaultGrip, weaponAim, normAngle } from "../shared/hands.js";

/** a strip { rgba, w } → count frames of fw×fh */
function cutStrip(strip, fw, fh, count) {
  const frames = [];
  for (let i = 0; i < count; i++) {
    const rgba = new Uint8ClampedArray(fw * fh * 4);
    for (let y = 0; y < fh; y++) {
      const so = (y * strip.w + i * fw) * 4;
      rgba.set(strip.rgba.subarray(so, so + fw * 4), y * fw * 4);
    }
    frames.push({ rgba, w: fw, h: fh });
  }
  return frames;
}

/**
 * Skeleton (rig) layers of a saved animation: { layers: { back, front } } (frames), or { layersError } in plain Chinese
 * when a picture is missing, broken or another size than the animation's own strip (it then exports without layers).
 */
function animationLayers(read, a, strip) {
  if (!a.layers || typeof a.layers !== "object") return {};
  const layers = {};
  for (const [L, word] of [["back", "身后层"], ["front", "前手层"]]) {
    const buf = read(a.layers[L]);
    if (!buf) return { layersError: `${word}的图找不到了` };
    let img;
    try { img = decodePng(buf); } catch { return { layersError: `${word}的图打不开` }; }
    if (img.w !== strip.w || img.h !== strip.h) return { layersError: `${word}的图是 ${img.w}×${img.h}，动画是 ${strip.w}×${strip.h}，对不上` };
    layers[L] = cutStrip(img, a.frameW, a.frameH, a.count);
  }
  return { layers };
}

/** the effects of a saved animation, their points from the frame's top-left corner */
export const animationFx = a => (Array.isArray(a.fx) && a.fx.length ? { fx: a.fx.map(e => ({ ...e, points: e.points.map(({ dx, dy, ...p }) => ({ x: a.cx + 0.5 + dx, y: a.base + 1 + dy, ...p })) })) } : {});

/**
 * Frames of an asset for export: animations (strips) if it has any, otherwise the current still picture.
 * Saved animations may carry hands (one hand point / 挂点 per frame, frame pixels — see shared/hands.js) and
 * layers (skeleton animations: the body behind the weapon / the near hand over it, see sprite-export.js) and
 * fx (effects they fire, shared/fx.js; here their points are frame pixels like the hands).
 * read(file name) → its bytes, null = not there
 */
export function framesOf(asset, read) {
  if (Array.isArray(asset.animations) && asset.animations.length) {
    return asset.animations.map(a => {
      const strip = decodePng(read(a.file));
      return { name: a.name, fps: a.fps, loop: a.loop, frames: cutStrip(strip, a.frameW, a.frameH, a.count), ...(Array.isArray(a.hands) ? { hands: a.hands } : {}), ...animationLayers(read, a, strip), ...animationFx(a) };
    });
  }
  const ver = asset.versions.find(v => v.v === asset.current) || asset.versions.at(-1);
  const img = decodePng(read(ver.file));
  return [{ name: "default", fps: 1, loop: false, frames: [{ rgba: img.rgba, w: img.w, h: img.h }] }];
}

// kinds that are weapons / held items (presets: weapon, surv_handheld) — they export with a grip even before one is set
const WEAPON_KIND = /weapon|handheld/i;

/** A weapon picture's grip for export: the one set on the character page, the default for weapon kinds, else null. */
export function assetGrip(asset, animations) {
  const g = asset.grip;
  if (g && typeof g === "object" && Number.isFinite(+g.x) && Number.isFinite(+g.y)) return { x: +g.x, y: +g.y };
  const f = animations?.[0]?.frames?.[0];
  return WEAPON_KIND.test(String(asset.kind || "")) && f ? defaultGrip(f.w, f.h) : null;
}

/**
 * Where a weapon points in its own picture (degrees clockwise, 0 = right, -45 = up-right) for export: the one set on
 * the character page, else worked out from the picture (from the grip toward the far end). No grip → null (not a weapon).
 */
export function assetAim(asset, animations, grip = assetGrip(asset, animations)) {
  if (!grip) return null;
  const a = asset.aim;
  if (a !== null && a !== undefined && a !== "" && Number.isFinite(+a)) return normAngle(+a);
  const f = animations?.[0]?.frames?.[0];
  return f ? weaponAim(f.rgba, f.w, f.h, grip) : 0;
}
