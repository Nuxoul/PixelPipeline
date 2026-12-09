/**
 * Unified 3D MC Scene Compiler (Single Source of Truth for WebGL 3D Preview & MC 3D Export).
 * Compiles any `vfx-file/1` graph (both legacy 2D pixel files and mc3d files) into a
 * normalized 3D scene specification with resolved shaders, palettes, traits, and 5-pass post-fx.
 */
import { clamp } from "../core/math.js";
import { LAYER_NODE_TYPES } from "../core/categories.js";
import { PROJECTILE_DEFAULTS } from "../core/projectile.js";
import { BEAM_DEFAULTS, beamTotalFrames } from "../core/beam.js";
import { EMITTER_DEFAULTS } from "../core/emitter.js";

const ELEMENT_PALETTE_MAP = {
  fire: "elem_fire",
  ice: "elem_ice",
  lightning: "elem_thunder",
  thunder: "elem_thunder",
  venom: "elem_venom",
  poison: "elem_venom",
  void: "elem_void",
  dark: "elem_void",
  holy: "elem_holy",
  arcane: "amethyst",
  physical: "azure"
};

function normRgb(rgb255) {
  return [
    +(clamp(rgb255[0] / 255, 0, 1)).toFixed(4),
    +(clamp(rgb255[1] / 255, 0, 1)).toFixed(4),
    +(clamp(rgb255[2] / 255, 0, 1)).toFixed(4)
  ];
}

function resolvePaletteObj(paletteId, elementId, fileElements, registry) {
  let pid = paletteId;
  if (!pid && elementId) pid = ELEMENT_PALETTE_MAP[elementId];
  if (!pid && Array.isArray(fileElements) && fileElements.length) {
    pid = ELEMENT_PALETTE_MAP[fileElements[0]];
  }
  const pal = registry.get("palette", pid) || registry.get("palette", "azure") || registry.get("palette", "mono");
  const rgb = (pal?.rgb || []).map(normRgb);
  while (rgb.length < 7) rgb.push([1, 1, 1]);
  return {
    id: pal?.id || "azure",
    name: pal?.name || "霁蓝",
    colorsHex: pal?.colors || [],
    rgb,
    rimRgb: rgb[1],
    midRgb: rgb[3],
    hotRgb: rgb[4],
    coreRgb: rgb[6],
    // Saturated bloom tint prevents additive white washout (K-01)
    bloomTint: [
      +(clamp(rgb[4][0] * 0.72 + rgb[3][0] * 0.28, 0.08, 1)).toFixed(4),
      +(clamp(rgb[4][1] * 0.72 + rgb[3][1] * 0.28, 0.08, 1)).toFixed(4),
      +(clamp(rgb[4][2] * 0.72 + rgb[3][2] * 0.28, 0.08, 1)).toFixed(4)
    ]
  };
}

function resolveShaderParams(def, rawParams = {}) {
  const out = {};
  if (def?.params) {
    for (const [k, spec] of Object.entries(def.params)) {
      out[k] = rawParams[k] !== undefined ? rawParams[k] : spec.value;
    }
  }
  return out;
}

function inferDefaultShaderId(node, textureId, elementId) {
  if (textureId === "ink_brush") return "mc_ink_gold";
  if (node.type === "emitter") {
    const pat = node.data?.pattern || "orbit";
    if (pat === "shield") return "mc_hex_shield";
    if (pat === "heal") return "mc_magic_sigil";
    return "mc_energy_mesh";
  }
  if (node.type === "body") {
    const bid = node.data?.assetId || "hit_burst";
    if (bid === "black_hole") return "mc_plasma_volumetric";
    if (!["dimensional_slash", "black_hole", "nuclear_plume", "hit_burst"].includes(bid)) {
      return "mc_pixel_relief";
    }
    return "mc_energy_mesh";
  }
  if (node.type === "custom_shape") {
    const curves = node.data?.curves || [];
    const hasEllipse = curves.some(c => c.mode === "ellipse");
    if (hasEllipse && curves.length <= 2) return "mc_magic_sigil";
    return "mc_energy_mesh";
  }
  if (elementId === "void") return "mc_plasma_volumetric";
  return "mc_energy_mesh";
}

function inferConcreteMeshMode(layerKind, layerData, requestedMode, anchorType) {
  if (requestedMode && requestedMode !== "auto") return requestedMode;
  if (layerKind === "ribbon" || layerKind === "curve") return "ribbon3d";
  if (layerKind === "beam") return "beam3d";
  if (layerKind === "projectile") return "projectile3d";
  if (layerKind === "emitter") {
    const pat = layerData?.pattern || "orbit";
    if (pat === "shield") return "sphere";
    if (pat === "rise") return "cylinder";
    if (pat === "heal") return "ground_ring";
    return "orbit3d";
  }
  if (layerKind === "body") {
    const bid = layerData?.assetId || "hit_burst";
    if (bid === "black_hole") return "sphere";
    if (bid === "nuclear_plume") return "dome";
    if (bid === "hit_burst") return "burst3d";
    if (bid === "dimensional_slash") return "ribbon3d";
    return "relief3d";
  }
  if (layerKind === "custom_shape") {
    const curves = layerData?.curves || [];
    if (curves.length && curves.every(c => c.mode === "ellipse")) return "ground_ring";
    return anchorType === "ground" ? "ground_ring" : "ribbon3d";
  }
  return "ribbon3d";
}

function extractPostFxConfig(graph, byId, registry, hasInk) {
  const postNodes = graph.nodes.filter(n => !n.bypass && n.type === "mc_postfx");
  const hasExplicitPostFx = postNodes.length > 0;

  // Defaults follow NetEase standard: moderate clean bloom + local depth light when no explicit node is wired
  const cfg = {
    hasExplicitPostFx,
    bloom: { enabled: true, gain: hasInk ? 1.2 : 1.5, threshold: 0.36, spread: 1.25, tintMix: 0.82, softShoulder: 0.72 },
    depthLight: { enabled: true, radiusBlocks: 5.5, intensity: 0.75, scorch: 0.25, groundRing: 0.2, nearFade: 1.8 },
    depthOutline: { enabled: false, strength: 0.8, edgeThreshold: 0.48, waveSpeed: 4.0, rangeBlocks: 18.0, desaturate: 0.45 },
    envDarken: { enabled: false, darken: 0.48, pocketRadius: 3.0, affectSky: 0.75, edgeSoftness: 0.45 },
    spaceWarp: { enabled: false, warpMode: "heat", strength: 0.45, radiusBlocks: 7.0, chromatic: 0.3 },
    impactFrame: { enabled: false, strength: 0.85, threshold: 0.52, radialLines: 0.7 }
  };

  if (hasExplicitPostFx) {
    // When user explicitly places mc_postfx nodes, only enable the stages they added
    cfg.bloom.enabled = false;
    cfg.depthLight.enabled = false;
  }

  for (const pn of postNodes) {
    const id = pn.data?.assetId;
    const def = registry.get("mc_postfx", id);
    const p = resolveShaderParams(def, pn.data?.params || {});
    if (id === "mc_bloom") {
      cfg.bloom = { enabled: true, ...p };
    } else if (id === "mc_depth_light") {
      cfg.depthLight = { enabled: true, ...p };
    } else if (id === "mc_depth_outline") {
      cfg.depthOutline = { enabled: true, ...p };
    } else if (id === "mc_env_darken") {
      cfg.envDarken = { enabled: true, ...p };
    } else if (id === "mc_space_warp") {
      cfg.spaceWarp = { enabled: true, ...p };
    } else if (id === "mc_impact_frame") {
      cfg.impactFrame = { enabled: true, ...p };
    }
  }
  return cfg;
}

/**
 * @param {any} fileObj
 * @param {any} registry
 * @param {any} [renderRes]
 */
export function compileMc3dScene(fileObj, registry, renderRes = null) {
  const graph = fileObj?.graph || { nodes: [], wires: [] };
  const byId = new Map(graph.nodes.map(n => [n.id, n]));
  const fps = clamp(fileObj?.playback?.fps || 24, 1, 60);
  let frameCount = clamp(fileObj?.playback?.frames || 20, 1, 240);
  const anchorType = fileObj?.anchor?.type || "weapon";
  const anchorScale = clamp(fileObj?.anchor?.scale ?? 1, 0.25, 4);

  const layers = [];
  let maxRadiusBlocks = 3.0;
  let hasInk = false;

  for (const n of graph.nodes) {
    if (n.bypass || !LAYER_NODE_TYPES.has(n.type)) continue;
    const incoming = graph.wires.filter(w => w.to === n.id);
    let textureId = (n.type === "ribbon" || n.type === "curve") ? (n.data?.brushId || "crescent_blade") : null;
    let paletteId = null;
    let elementId = null;
    let shaderNode = null;
    const traits = {};
    const traitList = [];

    for (const w of incoming) {
      const src = byId.get(w.from);
      if (!src || src.bypass) continue;
      if (w.port === "texture" && src.type === "texture") {
        textureId = src.data?.assetId || textureId;
      } else if (w.port === "palette" && src.type === "palette") {
        paletteId = src.data?.assetId || null;
      } else if (w.port === "element" && src.type === "element") {
        elementId = src.data?.assetId || null;
        if (!paletteId) {
          const epw = graph.wires.find(x => x.to === src.id && x.port === "palette");
          const epn = epw ? byId.get(epw.from) : null;
          if (epn && !epn.bypass && epn.type === "palette") paletteId = epn.data?.assetId || null;
        }
      } else if (w.port === "shader" && src.type === "mc_shader") {
        shaderNode = src;
      } else if (w.port === "trait" && src.type === "trait") {
        const tid = src.data?.assetId;
        if (tid) {
          traits[tid] = { ...(src.data?.params || {}) };
          traitList.push({ traitId: tid, params: { ...(src.data?.params || {}) } });
        }
      }
    }

    const palette = resolvePaletteObj(paletteId, elementId, fileObj?.elements, registry);
    const elemDef = elementId ? registry.get("element", elementId) : null;
    const shaderId = shaderNode?.data?.assetId || inferDefaultShaderId(n, textureId, elementId);
    const shaderDef = registry.get("mc_shader", shaderId) || registry.get("mc_shader", "mc_energy_mesh");
    const shaderParams = resolveShaderParams(shaderDef, shaderNode?.data?.params || {});
    if (shaderDef.id === "mc_ink_gold") hasInk = true;

    shaderParams.scaleBlocks = +(clamp((shaderParams.scaleBlocks || 3.2) * anchorScale, 0.5, 16.0)).toFixed(3);
    if (anchorType === "ground" && !shaderNode) {
      shaderParams.elevation = 0.05;
    }

    const d = n.data || {};
    let frameStart = d.frameStart ?? 0;
    let frameEnd = d.frameEnd ?? Math.max(12, frameCount - 1);
    let peakFrame = d.peakFrame ?? Math.round((frameStart + frameEnd) * 0.5);

    if (n.type === "ribbon" || n.type === "curve") {
      frameStart = d.frameStart ?? 5;
      frameEnd = d.frameEnd ?? 15;
      peakFrame = d.peakFrame ?? 10;
      frameCount = Math.max(frameCount, frameEnd + 3);
    } else if (n.type === "projectile") {
      frameStart = d.frameStart ?? PROJECTILE_DEFAULTS.frameStart;
      frameEnd = d.frameEnd ?? PROJECTILE_DEFAULTS.frameEnd;
      peakFrame = frameEnd;
      frameCount = Math.max(frameCount, frameEnd + 4);
    } else if (n.type === "beam") {
      frameStart = d.frameStart ?? BEAM_DEFAULTS.frameStart;
      const tot = beamTotalFrames(d);
      frameEnd = frameStart + tot;
      peakFrame = frameStart + (d.chargeFrames ?? BEAM_DEFAULTS.chargeFrames);
      frameCount = Math.max(frameCount, frameEnd + 2);
    } else if (n.type === "emitter") {
      frameStart = 0;
      frameEnd = frameCount - 1;
      peakFrame = Math.floor(frameCount * 0.5);
    } else if (n.type === "body") {
      const bdef = registry.get("body", d.assetId || "hit_burst");
      const bFrames = Math.max(12, Math.round((bdef?.durationSec || 0.8) * fps));
      frameStart = d.frameStart ?? 0;
      frameEnd = frameStart + bFrames;
      peakFrame = frameStart + Math.round(bFrames * 0.35);
      frameCount = Math.max(frameCount, frameEnd);
    } else if (n.type === "custom_shape") {
      const curves = d.curves || [];
      frameStart = curves.length ? Math.min(...curves.map(c => c.frameStart ?? 0)) : 0;
      frameEnd = curves.length ? Math.max(...curves.map(c => c.frameEnd ?? 12)) : 12;
      peakFrame = curves.length ? (curves[0].peakFrame ?? Math.round((frameStart + frameEnd) * 0.5)) : 6;
      frameCount = Math.max(frameCount, frameEnd + 3);
    }

    const meshMode = inferConcreteMeshMode(n.type, d, shaderParams.meshMode, anchorType);
    maxRadiusBlocks = Math.max(maxRadiusBlocks, shaderParams.scaleBlocks * 1.45);

    layers.push({
      id: n.id,
      kind: n.type === "curve" ? "ribbon" : n.type,
      name: d.name || n.type,
      seed: d.seed || 101,
      textureId,
      palette,
      element: elemDef ? {
        id: elemDef.id,
        name: elemDef.name,
        rise: elemDef.motion?.rise ?? 0,
        jitter: elemDef.motion?.jitter ?? 0.5,
        breakup: elemDef.motion?.breakup ?? 0.35,
        hollowCore: Boolean(elemDef.motion?.hollowCore),
        rgb: (elemDef.palette || registry.get("palette", `elem_${elemDef.id}`)?.colors || palette?.colors || []).map(x => {
          const h = x.replace("#", "");
          return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
        })
      } : null,
      traits,
      traitList,
      mcShader: {
        id: shaderDef.id,
        name: shaderDef.name,
        shaderKind: shaderDef.shaderKind,
        blendMode: shaderDef.blendMode,
        params: shaderParams
      },
      meshMode,
      frameStart,
      frameEnd,
      peakFrame,
      data: d
    });
  }

  frameCount = clamp(frameCount, 1, 96);
  const durationSec = +(frameCount / fps).toFixed(4);
  const postfx = extractPostFxConfig(graph, byId, registry, hasInk);

  // Pick dominant palette & center/peak times for lighting and post-fx
  const primaryLayer = layers[0] || null;
  const primaryPalette = primaryLayer ? primaryLayer.palette : resolvePaletteObj(null, null, fileObj?.elements, registry);
  const peakFrames = [...new Set(layers.map(l => clamp(l.peakFrame, 0, frameCount - 1)))];
  if (renderRes?.telemetry?.length) {
    for (const t of renderRes.telemetry) {
      if ((t.impact || 0) >= 0.72) peakFrames.push(clamp(t.frame, 0, frameCount - 1));
    }
  }
  const uniquePeakFrames = [...new Set(peakFrames)].sort((a, b) => a - b);
  const peakTimes = uniquePeakFrames.map(f => +((f / fps)).toFixed(4));

  return {
    id: fileObj?.id || "vfx_mc3d",
    name: fileObj?.name || "未命名特效",
    pipeline: fileObj?.pipeline || "pixel",
    anchorType,
    anchorScale,
    fps,
    frameCount,
    durationSec,
    palette: primaryPalette,
    layers,
    postfx,
    peakFrames: uniquePeakFrames,
    peakTimes,
    boundsBlocks: {
      width: Math.ceil(Math.max(6, maxRadiusBlocks * 2.2)),
      height: Math.ceil(Math.max(6, maxRadiusBlocks * 2.0)),
      radius: +maxRadiusBlocks.toFixed(2)
    }
  };
}
