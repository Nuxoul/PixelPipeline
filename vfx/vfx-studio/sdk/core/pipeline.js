/**
 * Unified Multi-Layer VFX Pipeline (V7 — Multi-Part Affine Transforms & Incremental Preview)
 * - Unified pixel-space affine transforms (x, y, scaleX, scaleY, rotationDeg, pivot, flip) across ALL layer kinds
 * - Identity fast-path skips intermediate scratch surface copy
 * - Reports tight per-layer pixel `bounds` in telemetry for Stage Transform Gizmo
 * - Fast FNV-1a layer cache key + single-frame incremental preview `renderSingleFramePreview()`
 */
import { IndexSurface } from "./index-surface.js";
import { ArcCurve } from "./bezier.js";
import { buildRibbon, rasterizeRibbon } from "./ribbon.js";
import { renderProjectileFrame } from "./projectile.js";
import { renderBeamFrame } from "./beam.js";
import { renderEmitterFrame } from "./emitter.js";
import { renderCustomShapeFrame } from "./custom-shape.js";
import { composeSurface } from "./compositor.js";
import {
  isIdentityTransform,
  measureSurfaceBounds,
  normalizeTransform,
  transformPoint,
  warpIndexSurface
} from "./transform.js";
import { clamp, easeOutCubic, easeInOutCubic, mulberry32 } from "./math.js";

export const TRAIT_STAGES = ["trail", "surface", "deform", "overlay"];
export const DEFAULT_TEXTURE = "crescent_blade";
export const WHITE_BOX_PALETTE = "mono";

const NEEDS_FIELDS_TRAITS = new Set(["edge_crackle", "fbm_erosion"]);
const STATEFUL_TRAITS = new Set(["afterimage"]);

// PixelPipeline: palette / element / body colours all end up as `.rgb` (7-step ramp; compositor clamps shorter ones).
const isRamp = rgb => Array.isArray(rgb) && rgb.length > 0;

/**
 * Which palette colours a layer. Order (PixelPipeline):
 *   1. palette node wired to the layer (`paletteId`, also "mono" = explicit white-box)
 *   2. palette node wired to the layer's element (`elementPaletteId`)
 *   3. the element's own colours (fire -> fire ramp ...)
 *   4. the body's `defaultPalette`
 *   5. "mono" — only when nothing above provides a colour.
 * White-box preview stays grey because it sets `paletteId: "mono"` and `elementId: null`.
 */
export function resolveLayerPalette(layer, registry) {
  if (layer.paletteId) {
    const p = registry.get("palette", layer.paletteId);
    if (isRamp(p?.rgb)) return p.rgb;
  }
  // PixelPipeline: fall back to the element's / body's own colours instead of going grey
  if (layer.elementId) {
    if (layer.elementPaletteId) {
      const ep = registry.get("palette", layer.elementPaletteId);
      if (isRamp(ep?.rgb)) return ep.rgb;
    }
    const el = registry.get("element", layer.elementId);
    if (isRamp(el?.rgb)) return el.rgb;
  }
  if (layer.bodyId) {
    const body = registry.get("body", layer.bodyId);
    const bp = body?.defaultPalette ? registry.get("palette", body.defaultPalette) : null;
    if (isRamp(bp?.rgb)) return bp.rgb;
  }
  return registry.get("palette", WHITE_BOX_PALETTE).rgb;
}

export function layerLife(layer, frame) {
  const n = Math.max(1, layer.frameEnd - layer.frameStart + 1);
  const i = frame - layer.frameStart;
  return {
    life: (i + 0.55) / n,
    revealFrac: clamp((layer.peakFrame - layer.frameStart + 0.55) / n, 0.08, 0.95)
  };
}

export function sortedTraitSlots(layer, registry) {
  return (layer.traits || [])
    .map(slot => ({ slot, def: registry.get("trait", slot.traitId) }))
    .filter(x => x.def)
    .sort((a, b) => TRAIT_STAGES.indexOf(a.def.stage) - TRAIT_STAGES.indexOf(b.def.stage));
}

export function traitParams(def, slot) {
  const out = {};
  for (const [k, spec] of Object.entries(def.params)) out[k] = slot.params?.[k] ?? spec.value;
  return out;
}

function blendOver(dst, src) {
  for (let i = 0; i < dst.length; i += 4) {
    const sa = src[i + 3];
    if (sa === 0) continue;
    if (sa === 255 || dst[i + 3] === 0) {
      dst[i] = src[i];
      dst[i + 1] = src[i + 1];
      dst[i + 2] = src[i + 2];
      dst[i + 3] = sa;
      continue;
    }
    const a = sa / 255;
    const da = dst[i + 3] / 255;
    const oa = a + da * (1 - a);
    const inv = 1 / oa;
    dst[i] = (src[i] * a + dst[i] * da * (1 - a)) * inv;
    dst[i + 1] = (src[i + 1] * a + dst[i + 1] * da * (1 - a)) * inv;
    dst[i + 2] = (src[i + 2] * a + dst[i + 2] * da * (1 - a)) * inv;
    dst[i + 3] = oa * 255;
  }
}

function prepareLayer(layer, registry, project) {
  const W = project?.stage?.width || 128;
  const H = project?.stage?.height || 128;
  const basePal = resolveLayerPalette(layer, registry);
  const baseElement = layer.elementId ? registry.get("element", layer.elementId) : null;
  const baseElementPal = layer.elementPaletteId ? (registry.get("palette", layer.elementPaletteId)?.rgb || null) : null;
  const traits = sortedTraitSlots(layer, registry).map(({ slot, def }) => ({
    slot,
    def,
    params: traitParams(def, slot),
    bound: slot.elementId ? registry.get("element", slot.elementId) : null,
    boundPal: slot.paletteId ? (registry.get("palette", slot.paletteId)?.rgb || null) : null,
    needsFields: NEEDS_FIELDS_TRAITS.has(def.id)
  }));
  const kind = layer.kind || "ribbon";
  const isBody = kind === "body";
  const isRibbon = kind === "ribbon" || kind === "curve";
  const body = isBody ? registry.get("body", layer.bodyId) : null;
  const tex = isRibbon
    ? (registry.get("texture", layer.textureId) || registry.get("texture", DEFAULT_TEXTURE))
    : ((kind === "projectile" || kind === "beam") && layer.textureId ? registry.get("texture", layer.textureId) : null);
  const ribbon = isRibbon ? buildRibbon(layer.geometry) : null;
  const motionObj = layer.motion || layer.projectile?.motion || layer.emitter?.motion || null;
  const motionCurve = (motionObj && motionObj.points?.length === 4 && (motionObj.enabled || layer.projectile?.path === "curve"))
    ? new ArcCurve(motionObj.points)
    : null;
  const srcW = isBody ? (Number(body?.stageWidth) > 0 ? Number(body.stageWidth) : 128) : W;
  const srcH = isBody ? (Number(body?.stageHeight) > 0 ? Number(body.stageHeight) : 128) : H;
  const baseTf = normalizeTransform(layer.transform, layer, srcW, srcH);
  const hasStateful = traits.some(t => STATEFUL_TRAITS.has(t.def.id));
  return {
    layer, kind, isBody, isRibbon, body, tex, ribbon,
    srcW, srcH,
    motionObj, motionCurve, baseTf,
    basePal, baseElement, baseElementPal, traits, hasStateful
  };
}

function applyMotionEasing(u, easing) {
  const t = clamp(u, 0, 1);
  if (easing === "accel") return t * t;
  if (easing === "easeOut") return easeOutCubic(t);
  if (easing === "easeInOut") return easeInOutCubic(t);
  return t;
}

function drawBaseLayerShape(prep, f, project, targetSurf, registry) {
  const { layer, kind, isBody, body, tex, ribbon, motionObj, motionCurve } = prep;
  const { width: W, height: H } = project.stage;
  const fps = project.clip.fps || 24;
  let tele = null;
  let impact = 0;
  let life = 0;
  let motionDx = 0;
  let motionDy = 0;

  if (kind === "custom_shape") {
    if (layer.frameStart != null && f < layer.frameStart) return null;
    if (layer.frameEnd != null && f > layer.frameEnd) return null;
    tele = renderCustomShapeFrame(targetSurf, layer, registry, f);
    if (!tele) return null;
    life = clamp(f / Math.max(1, project.clip.frameCount - 1));
    impact = tele.impact || 0;
  } else if (kind === "projectile") {
    tele = renderProjectileFrame(targetSurf, layer, tex, f, motionCurve);
    if (!tele) return null;
    const fS = layer.frameStart ?? 1;
    const fE = Math.max(fS + 1, layer.frameEnd ?? 15);
    life = clamp((f - fS) / Math.max(1, fE - fS));
    impact = tele.impact || 0;
  } else if (kind === "beam") {
    tele = renderBeamFrame(targetSurf, layer, tex, f);
    if (!tele) return null;
    const fS = layer.frameStart ?? 1;
    const tot = Math.max(4, (layer.chargeFrames ?? 4) + (layer.holdFrames ?? 8) + (layer.fadeFrames ?? 5));
    life = clamp((f - fS) / tot);
    impact = tele.impact || 0;
  } else if (kind === "emitter") {
    if (layer.frameStart != null && f < layer.frameStart) return null;
    if (layer.frameEnd != null && f > layer.frameEnd) return null;
    tele = renderEmitterFrame(targetSurf, layer, f, project.clip.frameCount, motionCurve);
    if (!tele) return null;
    life = ((f % Math.max(1, project.clip.frameCount)) / Math.max(1, project.clip.frameCount));
    impact = tele.impact || 0;
  } else if (isBody) {
    if (!body) return null;
    const fStart = layer.frameStart || 0;
    if (f < fStart) return null;
    if (layer.frameEnd != null && f > layer.frameEnd) return null;
    const tScale = clamp(layer.timeScale ?? 1, 0.25, 4);
    const dur = Math.max(0.05, body.durationSec || 0.8);
    let localT;
    if (layer.fitToWindow && layer.frameEnd != null && layer.frameEnd > fStart) {
      const span = Math.max(1, layer.frameEnd - fStart);
      const u = clamp((f - fStart) / span, 0, 1);
      localT = clamp(u * dur * tScale, 0, dur);
      life = u;
    } else {
      localT = ((f - fStart) / fps) * tScale;
      if (localT < 0 || localT > body.durationSec) return null;
      life = clamp(localT / Math.max(0.01, body.durationSec));
    }
    if (motionCurve && motionObj?.enabled) {
      const mu = applyMotionEasing(life, motionObj.easing);
      const mp = motionCurve.at(mu);
      motionDx = mp.x - W * 0.5;
      motionDy = mp.y - H * 0.5;
    }
    tele = body.draw(targetSurf, localT) || null;
    if (!tele) return null;
    impact = tele.impact || 0;
  } else {
    if (f < layer.frameStart || f > layer.frameEnd) return null;
    const ll = layerLife(layer, f);
    life = ll.life;
    const tl = tex.timeline(life, ll.revealFrac);
    tele = rasterizeRibbon(targetSurf, ribbon, tex, tl, { seed: layer.seed, zSplit: layer.zSplit });
    if (!tele) return null;
    impact = f === layer.peakFrame ? 1 : (f === layer.peakFrame + 1 ? 0.65 : 0);
  }

  return { tele, impact, life, motionDx, motionDy };
}

/** PixelPipeline: how a body was moved and scaled until v2.9 (no rim repair, other rounding): see renderPreparedLayerFrame */
function placeBodyAsBefore(prep, f, project, surf, tmpSurf, registry) {
  const { layer } = prep, { width: W, height: H } = project.stage, sc = clamp(layer.scale ?? 1, 0.25, 2.5), cx = W * 0.5, cy = H * 0.5, inv = 1 / sc;
  tmpSurf.clear();
  const drawn = drawBaseLayerShape(prep, f, project, tmpSurf, registry);
  if (!drawn) return null;
  const ox = (layer.offsetX || 0) + drawn.motionDx, oy = (layer.offsetY || 0) + drawn.motionDy;
  let lx0 = W, ly0 = H, lx1 = -1, ly1 = -1;
  for (let y = 1; y < H - 1; y++) {
    const sy = Math.round((y - cy - oy) * inv + cy);
    if (sy < 1 || sy >= H - 1) continue;
    const sRow = sy * W, dRow = y * W;
    for (let x = 1; x < W - 1; x++) {
      const sx = Math.round((x - cx - ox) * inv + cx);
      if (sx < 1 || sx >= W - 1) continue;
      const si = sRow + sx, lv = tmpSurf.level[si];
      if (lv > 0) surf.put(x, y, lv, tmpSurf.flowX[si], tmpSurf.flowY[si], -1, tmpSurf.zone[si]);
      else if (tmpSurf.softAlpha[si] > 0.015) surf.putSoft(x, y, tmpSurf.softLevel[si], tmpSurf.softAlpha[si], tmpSurf.softZone[si]);
      if (tmpSurf.light[si] > 0.05) { surf.light[dRow + x] += tmpSurf.light[si]; if (x < lx0) lx0 = x; if (x > lx1) lx1 = x; if (y < ly0) ly0 = y; if (y > ly1) ly1 = y; }
    }
  }
  if (lx1 >= lx0) surf._markLightBounds(lx0, ly0, lx1, ly1);
  const { tele } = drawn;
  drawn.tele = { ...tele, headX: clamp((tele.headX - cx) * sc + cx + ox, 0, W), headY: clamp((tele.headY - cy) * sc + cy + oy, 0, H) };
  return drawn;
}

function renderPreparedLayerFrame(prep, f, project, surf, tmpSurf, layerStates, outFront, outBack, registry) {
  const { layer, baseTf, basePal, baseElement, baseElementPal, traits, srcW, srcH } = prep;
  const { width: W, height: H } = project.stage;
  const hasMotionOffset = prep.isBody && prep.motionCurve && prep.motionObj?.enabled;
  const sizeMismatch = srcW !== W || srcH !== H;
  const needsWarp = sizeMismatch || (!layer.ppPlaced && (hasMotionOffset || !isIdentityTransform(baseTf))); // (PixelPipeline: ppPlaced)

  surf.clear();
  let drawn;
  if (layer.ppPlaced && !sizeMismatch && (hasMotionOffset || layer.offsetX || layer.offsetY || Math.abs(clamp(layer.scale ?? 1, 0.25, 2.5) - 1) >= 0.01)) {
    // PixelPipeline: a body from before the transforms (only offsetX / offsetY / scale in the file) is put where, and looks as, it always did
    drawn = placeBodyAsBefore(prep, f, project, surf, tmpSurf, registry);
    if (!drawn) return null;
  } else if (!needsWarp) {
    drawn = drawBaseLayerShape(prep, f, project, surf, registry);
    if (!drawn) return null;
  } else {
    const srcSurf = sizeMismatch
      ? (prep._srcSurf && prep._srcSurf.w === srcW && prep._srcSurf.h === srcH ? prep._srcSurf : (prep._srcSurf = new IndexSurface(srcW, srcH)))
      : tmpSurf;
    srcSurf.clear();
    drawn = drawBaseLayerShape(prep, f, project, srcSurf, registry);
    if (!drawn) return null;
    const centerDx = sizeMismatch ? (W - srcW) * 0.5 : 0;
    const centerDy = sizeMismatch ? (H - srcH) * 0.5 : 0;
    const effTf = {
      ...baseTf,
      x: baseTf.x + centerDx + (hasMotionOffset ? drawn.motionDx : 0),
      y: baseTf.y + centerDy + (hasMotionOffset ? drawn.motionDy : 0)
    };
    warpIndexSurface(srcSurf, surf, effTf);
    const [hx, hy] = transformPoint(drawn.tele.headX ?? srcW * 0.5, drawn.tele.headY ?? srcH * 0.5, effTf);
    const avgScale = (Math.abs(effTf.scaleX) + Math.abs(effTf.scaleY)) * 0.5;
    drawn.tele = {
      ...drawn.tele,
      headX: clamp(hx, 0, W),
      headY: clamp(hy, 0, H),
      maxWidth: drawn.tele.maxWidth ? drawn.tele.maxWidth * avgScale : undefined
    };
  }

  const { tele, impact, life } = drawn;
  const palettes = [basePal];
  const ctxBase = { frame: f, life, impact, seed: layer.seed || 101, tele, stage: project.stage };
  let fieldsDirty = true;

  if (baseElement) {
    surf.computeFields(10);
    fieldsDirty = false;
    let elTint = 0;
    if (baseElementPal) { elTint = palettes.length; palettes.push(baseElementPal); }
    surf.activeTint = elTint;
    baseElement.decorate(surf, surf.edgePoints, { ...ctxBase, rng: mulberry32((layer.seed || 7) * 31 + f * 977) });
    fieldsDirty = true;
  }

  for (const t of traits) {
    if (t.needsFields && fieldsDirty) {
      surf.computeFields(10);
      fieldsDirty = false;
    }
    const element = t.bound || baseElement;
    let tintSlot = 0;
    if (t.boundPal) { tintSlot = palettes.length; palettes.push(t.boundPal); }
    surf.activeTint = tintSlot;
    surf.activeZone = 0;
    t.def.apply(surf, {
      ...ctxBase,
      element,
      state: layerStates[t.slot.instanceId] || (layerStates[t.slot.instanceId] = {}),
      rng: mulberry32((layer.seed || 7) * 131 + f * 7919 + tintSlot * 17)
    }, t.params);
    fieldsDirty = true;
  }

  const bounds = measureSurfaceBounds(surf);
  composeSurface(surf, palettes, outFront, outBack, 0.85);
  return {
    layerId: layer.id,
    parentCompositeId: layer.parentCompositeId || null,
    frame: f,
    impact,
    bounds,
    ...tele
  };
}

function hashStringFNV1a(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function layerCacheKey(layer, W, H, N, fps, registry, extraTag = "") {
  const pal = resolveLayerPalette(layer, registry);
  const sig = `${W}x${H}@${N}/${fps}|${JSON.stringify(layer)}|${pal[3]?.join(",") || ""}${extraTag ? `|${extraTag}` : ""}`;
  return `${layer.id}:${sig.length}:${hashStringFNV1a(sig)}`;
}

function orderLayersByZ(rawLayers) {
  const hasExplicitZ = rawLayers.some(l => Number.isFinite(Number(l.zOrder)));
  if (!hasExplicitZ) return rawLayers;
  return rawLayers
    .map((l, idx) => ({ l, idx, z: Number.isFinite(Number(l.zOrder)) ? Number(l.zOrder) : 30 }))
    .sort((a, b) => (a.z - b.z) || (a.idx - b.idx))
    .map(x => x.l);
}

/**
 * Full-clip deterministic render. Pass an optional `layerCache` Map to reuse
 * unchanged sibling layers across edits (LRU bounded to 48 entries).
 */
/**
 * @param {any} project
 * @param {any} registry
 * @param {any} [layerCache]
 */
export function renderClip(project, registry, layerCache = null) {
  const { width: W, height: H } = project.stage;
  const N = project.clip.frameCount;
  const fps = project.clip.fps || 24;
  const rawLayers = orderLayersByZ(project.layers.filter(l => !l.hidden));
  const hasSolo = rawLayers.some(l => l.solo);
  const layers = hasSolo ? rawLayers.filter(l => l.solo) : rawLayers;

  const surf = new IndexSurface(W, H);
  const tmpSurf = new IndexSurface(W, H);
  const frames = Array.from({ length: N }, () => ({
    front: new Uint8ClampedArray(W * H * 4),
    back: new Uint8ClampedArray(W * H * 4)
  }));
  const telemetry = [];

  for (const layer of layers) {
    const key = layerCache ? layerCacheKey(layer, W, H, N, fps, registry) : null;
    let cached = key ? layerCache.get(key) : null;

    if (!cached) {
      const prep = prepareLayer(layer, registry, project);
      const layerStates = {};
      const lFrames = new Array(N);
      const lTele = [];
      for (let f = 0; f < N; f++) {
        const lf = new Uint8ClampedArray(W * H * 4);
        const lb = new Uint8ClampedArray(W * H * 4);
        const t = renderPreparedLayerFrame(prep, f, project, surf, tmpSurf, layerStates, lf, lb, registry);
        if (t) {
          lFrames[f] = { front: lf, back: lb };
          lTele.push(t);
        } else {
          lFrames[f] = null;
        }
      }
      cached = { frames: lFrames, telemetry: lTele };
      if (layerCache && key) {
        layerCache.set(key, cached);
        if (layerCache.size > 48) {
          const oldest = layerCache.keys().next().value;
          layerCache.delete(oldest);
        }
      }
    } else if (layerCache && key) {
      layerCache.delete(key);
      layerCache.set(key, cached);
    }

    for (let f = 0; f < N; f++) {
      const cf = cached.frames[f];
      if (!cf) continue;
      blendOver(frames[f].front, cf.front);
      blendOver(frames[f].back, cf.back);
    }
    for (const t of cached.telemetry) telemetry.push(t);
  }

  return { width: W, height: H, frameCount: N, fps, frames, telemetry };
}

/**
 * Ultra-fast single-frame incremental preview for interactive Gizmo / slider dragging (< 1-3ms).
 * Reuses per-(layer, frame) cached RGBA buffers when `frameLayerCache` is supplied.
 */
/**
 * @param {any} project
 * @param {any} registry
 * @param {number} targetFrame
 * @param {any} [frameLayerCache]
 */
export function renderSingleFramePreview(project, registry, targetFrame, frameLayerCache = null) {
  const { width: W, height: H } = project.stage;
  const N = project.clip.frameCount;
  const fps = project.clip.fps || 24;
  const fTarget = clamp(targetFrame, 0, N - 1);
  const rawLayers = orderLayersByZ(project.layers.filter(l => !l.hidden));
  const hasSolo = rawLayers.some(l => l.solo);
  const layers = hasSolo ? rawLayers.filter(l => l.solo) : rawLayers;

  const surf = new IndexSurface(W, H);
  const tmpSurf = new IndexSurface(W, H);
  const front = new Uint8ClampedArray(W * H * 4);
  const back = new Uint8ClampedArray(W * H * 4);
  const layerBoundsById = {};
  const telemetry = [];

  for (const layer of layers) {
    const fKey = frameLayerCache ? layerCacheKey(layer, W, H, N, fps, registry, `f=${fTarget}`) : null;
    let entry = fKey ? frameLayerCache.get(fKey) : null;

    if (!entry) {
      const prep = prepareLayer(layer, registry, project);
      const layerStates = {};
      if (prep.hasStateful) {
        const startF = Math.max(layer.frameStart || 0, fTarget - 3);
        const dummyF = new Uint8ClampedArray(W * H * 4);
        const dummyB = new Uint8ClampedArray(W * H * 4);
        for (let f = startF; f < fTarget; f++) {
          renderPreparedLayerFrame(prep, f, project, surf, tmpSurf, layerStates, dummyF, dummyB, registry);
        }
      }
      const lf = new Uint8ClampedArray(W * H * 4);
      const lb = new Uint8ClampedArray(W * H * 4);
      const tele = renderPreparedLayerFrame(prep, fTarget, project, surf, tmpSurf, layerStates, lf, lb, registry);
      entry = { front: lf, back: lb, tele };
      if (frameLayerCache && fKey) {
        frameLayerCache.set(fKey, entry);
        if (frameLayerCache.size > 128) {
          const oldest = frameLayerCache.keys().next().value;
          frameLayerCache.delete(oldest);
        }
      }
    }

    if (entry.tele) {
      blendOver(front, entry.front);
      blendOver(back, entry.back);
      telemetry.push(entry.tele);
      if (entry.tele.bounds) {
        layerBoundsById[layer.id] = entry.tele.bounds;
        if (layer.parentCompositeId) {
          const prev = layerBoundsById[layer.parentCompositeId];
          const b = entry.tele.bounds;
          layerBoundsById[layer.parentCompositeId] = prev
            ? {
                minX: Math.min(prev.minX, b.minX),
                minY: Math.min(prev.minY, b.minY),
                maxX: Math.max(prev.maxX, b.maxX),
                maxY: Math.max(prev.maxY, b.maxY)
              }
            : { ...b };
        }
      }
    }
  }

  return { width: W, height: H, front, back, telemetry, layerBoundsById };
}

/**
 * PixelPipeline: the same for callers that want the white model: opts { whitebox }. Without it un-paletted layers have the colours of their
 * element / body (resolveLayerPalette), as in the full bake. A Map as 4th argument is upstream's cache.
 */
export function renderClipFrame(project, registry, targetFrame, opts = null) {
  if (opts instanceof Map) return renderSingleFramePreview(project, registry, targetFrame, opts);
  const shown = opts?.whitebox ? { ...project, layers: project.layers.map(l => ({ ...l, paletteId: WHITE_BOX_PALETTE, elementId: null })) } : project;
  return renderSingleFramePreview(shown, registry, targetFrame);
}
