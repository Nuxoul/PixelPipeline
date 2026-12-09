/**
 * .vfx.json file format helpers: create, compile, validate, and legacy migration.
 * Pure Pixel VFX node-graph contract shared by Studio App, server.mjs, Electron Host, and CLI.
 */
import { ELEMENT_IDS, PIPELINE_MODES, PIXEL_NODE_TYPES } from "./categories.js";
import { composeTransform, DEFAULT_TRANSFORM, normalizeTransform } from "./transform.js";
import { BEAM_DEFAULTS, beamTotalFrames } from "./beam.js";
import { PROJECTILE_DEFAULTS } from "./projectile.js";
import { EMITTER_DEFAULTS } from "./emitter.js";
import mcShaders from "../assets/mc-shaders/index.js";
import mcPostFx from "../assets/mc-postfx/index.js";

export const VFX_FILE_FORMAT = "vfx-file/1";

export const MIN_STAGE_DIM = 32;
export const MAX_STAGE_DIM = 512;

/**
 * @param {any} [stage]
 * @returns {{ width: number, height: number }}
 */
export function normalizeStageSize(stage = null) {
  const clampEven = (raw, fallback = 128) => {
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0) return fallback;
    const clamped = Math.max(MIN_STAGE_DIM, Math.min(MAX_STAGE_DIM, Math.round(n)));
    return Math.max(MIN_STAGE_DIM, Math.min(MAX_STAGE_DIM, Math.round(clamped / 2) * 2));
  };
  return {
    width: clampEven(stage?.width, 128),
    height: clampEven(stage?.height, 128)
  };
}

function randId() {
  return Math.random().toString(36).slice(2, 10);
}

export function makeDefaultMotion(preset = "arc", enabled = false) {
  if (preset === "projectile") {
    return {
      enabled,
      points: [[18, 66], [46, 36], [82, 36], [108, 64]],
      easing: "linear"
    };
  }
  if (preset === "emitter") {
    return {
      enabled,
      points: [[36, 68], [52, 42], [76, 94], [92, 68]],
      easing: "easeInOut"
    };
  }
  return {
    enabled,
    points: [[28, 86], [48, 42], [80, 42], [100, 74]],
    easing: "easeOut"
  };
}

export function makeDefaultRibbonNode(id = "n_ribbon_1", x = 340, y = 120, name = "条带容器") {
  return {
    id,
    type: "ribbon",
    x,
    y,
    bypass: false,
    data: {
      name,
      seed: 101,
      frameStart: 5,
      frameEnd: 15,
      peakFrame: 10,
      zSplit: { enabled: false, at: 0.42, backFirst: true },
      transform: { ...DEFAULT_TRANSFORM },
      geometry: {
        mode: "center",
        center: [[108, 108], [104, 24], [24, 16], [16, 86]],
        inner: [[113, 112], [94, 34], [12, 20], [10, 82]],
        width: { start: 0.08, peak: 15, end: 0.12, peakAt: 0.56 },
        bias: 0.25,
        flip: true
      }
    }
  };
}

export const makeDefaultCurveNode = makeDefaultRibbonNode;

export function makeDefaultProjectileNode(id = "n_proj_1", x = 340, y = 120, name = "弹道飞行") {
  return {
    id,
    type: "projectile",
    x,
    y,
    bypass: false,
    data: {
      name,
      shape: "orb",
      path: "arc",
      easing: "linear",
      start: [18, 66],
      end: [108, 64],
      arcHeight: 16,
      waveAmp: 10,
      waveCycles: 2,
      frameStart: 1,
      frameEnd: 15,
      headRadius: 6,
      trailLen: 0.42,
      seed: 203,
      transform: { ...DEFAULT_TRANSFORM },
      motion: makeDefaultMotion("projectile", false)
    }
  };
}

export function makeDefaultBeamNode(id = "n_beam_1", x = 340, y = 120, name = "激光射线") {
  return {
    id,
    type: "beam",
    x,
    y,
    bypass: false,
    data: {
      name,
      start: [14, 64],
      end: [114, 64],
      width: 14,
      frameStart: 1,
      chargeFrames: 4,
      holdFrames: 8,
      fadeFrames: 5,
      jagged: 0.15,
      pulseFreq: 2.0,
      endFlare: true,
      seed: 307,
      transform: { ...DEFAULT_TRANSFORM }
    }
  };
}

export function makeDefaultEmitterNode(id = "n_emit_1", x = 340, y = 120, name = "循环状态") {
  return {
    id,
    type: "emitter",
    x,
    y,
    bypass: false,
    data: {
      name,
      pattern: "shield",
      count: 14,
      radius: 26,
      squash: 0.85,
      cycles: 1,
      size: 2.2,
      center: [64, 68],
      seed: 409,
      transform: { ...DEFAULT_TRANSFORM },
      motion: makeDefaultMotion("emitter", false)
    }
  };
}

export function makeDefaultMcShaderNode(id = "n_shader_1", assetId = "mc_energy_mesh", x = 140, y = 340) {
  const def = mcShaders.find(s => s.id === assetId) || mcShaders[0];
  const params = {};
  if (def?.params) for (const [k, s] of Object.entries(def.params)) params[k] = s.value;
  return {
    id,
    type: "mc_shader",
    x,
    y,
    bypass: false,
    data: { assetId: def.id, params }
  };
}

export function makeDefaultMcPostFxNode(id = "n_post_1", assetId = "mc_bloom", x = 640, y = 120) {
  const def = mcPostFx.find(p => p.id === assetId) || mcPostFx[0];
  const params = {};
  if (def?.params) for (const [k, s] of Object.entries(def.params)) params[k] = s.value;
  return {
    id,
    type: "mc_postfx",
    x,
    y,
    bypass: false,
    data: { assetId: def.id, params }
  };
}

function resolveElementPalette(graph, byId, elemNodeId) {
  const pw = graph.wires.find(x => x.to === elemNodeId && x.port === "palette");
  const pn = pw ? byId.get(pw.from) : null;
  return (pn && !pn.bypass && pn.type === "palette") ? (pn.data?.assetId || null) : null;
}

export function collectLayerNodeInputs(graph, byId, targetId) {
  const incoming = graph.wires.filter(w => w.to === targetId);
  let textureId = "crescent_blade";
  let paletteId = null;
  let elementId = null;
  let elementPaletteId = null;
  let shaderId = null;
  let shaderParams = null;
  const traits = [];
  for (const w of incoming) {
    const src = byId.get(w.from);
    if (!src || src.bypass) continue;
    if (w.port === "texture" && src.type === "texture") textureId = src.data?.assetId || "crescent_blade";
    else if (w.port === "palette" && src.type === "palette") paletteId = src.data?.assetId || null;
    else if (w.port === "shader" && src.type === "mc_shader") {
      shaderId = src.data?.assetId || null;
      shaderParams = { ...(src.data?.params || {}) };
    } else if (w.port === "element" && src.type === "element") {
      elementId = src.data?.assetId || null;
      elementPaletteId = resolveElementPalette(graph, byId, src.id);
    } else if (w.port === "trait" && src.type === "trait") {
      const ew = graph.wires.find(x => x.to === src.id && x.port === "element");
      const en = ew ? byId.get(ew.from) : null;
      const validEl = en && !en.bypass && en.type === "element";
      traits.push({
        instanceId: src.id,
        traitId: src.data?.assetId,
        elementId: validEl ? en.data?.assetId : null,
        paletteId: validEl ? resolveElementPalette(graph, byId, en.id) : null,
        params: { ...(src.data?.params || {}) }
      });
    }
  }
  return { textureId, paletteId, elementId, elementPaletteId, shaderId, shaderParams, traits };
}

/**
 * Single Canonical Graph-to-Clip Compiler shared by Studio App, React UI, Worker, and CLI.
 * Normalizes `layer.transform` across all layer types and carries optional `groupId` / `role`.
 */
export function compileVfxFile(fileObj, registry = null) {
  const graph = fileObj?.graph || { nodes: [], wires: [] };
  const byId = new Map(graph.nodes.map(n => [n.id, n]));
  const layers = [];
  const stage = normalizeStageSize(fileObj?.stage);
  const fps = fileObj?.playback?.fps || 24;
  let frameCount = fileObj?.playback?.frames || 20;

  const pushCompiledLayer = (n, inp, parentTransform = null, parentMeta = null) => {
    if (!n || n.bypass) return;
    const d = n.data || {};
    let tfRefW = stage.width;
    let tfRefH = stage.height;
    if (n.type === "body") {
      const def = registry?.get("body", d.assetId || "hit_burst");
      tfRefW = Number(def?.stageWidth) > 0 ? Number(def.stageWidth) : 128;
      tfRefH = Number(def?.stageHeight) > 0 ? Number(def.stageHeight) : 128;
    }
    const localTf = normalizeTransform(d.transform, d, tfRefW, tfRefH);
    const mergedTf = parentTransform ? composeTransform(parentTransform, localTf, tfRefW, tfRefH) : localTf;
    const commonMeta = {
      groupId: d.groupId || parentMeta?.groupId || null,
      parentCompositeId: parentMeta?.parentCompositeId || null,
      role: d.role || null,
      zOrder: Number.isFinite(Number(d.zOrder)) ? Number(d.zOrder) : (parentMeta?.zOrder ?? 30),
      solo: Boolean(d.solo || parentMeta?.solo),
      audioRecipe: d.audioRecipe || parentMeta?.audioRecipe || null,
      transform: mergedTf
    };

    if (n.type === "custom_shape") {
      const curves = d.curves || [];
      for (const c of curves) frameCount = Math.max(frameCount, (c.frameEnd ?? 12) + 3);
      if (d.frameCount) frameCount = Math.max(frameCount, d.frameCount);
      if (d.frameEnd !== undefined) frameCount = Math.max(frameCount, Number(d.frameEnd) + 2);
      layers.push({
        id: n.id,
        kind: "custom_shape",
        name: d.name || "自定义形态",
        hidden: false,
        seed: d.seed || 501,
        paletteId: inp.paletteId,
        elementId: inp.elementId,
        elementPaletteId: inp.elementPaletteId,
        frameStart: d.frameStart,
        frameEnd: d.frameEnd,
        curves,
        traits: inp.traits,
        ...commonMeta
      });
    } else if (n.type === "ribbon" || n.type === "curve") {
      const hasTexWire = Boolean(inp.textureId && inp.textureId !== "crescent_blade") || graph.wires.some(w => w.to === n.id && w.port === "texture");
      const fEnd = d.frameEnd ?? 15;
      frameCount = Math.max(frameCount, fEnd + 3);
      layers.push({
        id: n.id,
        kind: "ribbon",
        name: d.name || "条带斩击",
        hidden: false,
        seed: d.seed || 101,
        textureId: hasTexWire ? inp.textureId : (d.brushId || inp.textureId || "crescent_blade"),
        paletteId: inp.paletteId,
        elementId: inp.elementId,
        elementPaletteId: inp.elementPaletteId,
        frameStart: d.frameStart ?? 5,
        frameEnd: fEnd,
        peakFrame: d.peakFrame ?? 10,
        zSplit: d.zSplit || { enabled: false, at: 0.42, backFirst: true },
        geometry: d.geometry || makeDefaultRibbonNode().data.geometry,
        traits: inp.traits,
        ...commonMeta
      });
    } else if (n.type === "projectile") {
      const hasTex = Boolean(inp.textureId && inp.textureId !== "crescent_blade") || graph.wires.some(w => w.to === n.id && w.port === "texture");
      const fEnd = d.frameEnd ?? PROJECTILE_DEFAULTS.frameEnd;
      frameCount = Math.max(frameCount, fEnd + 4);
      layers.push({
        id: n.id,
        kind: "projectile",
        name: d.name || "弹道飞行",
        hidden: false,
        seed: d.seed || PROJECTILE_DEFAULTS.seed,
        textureId: hasTex ? inp.textureId : null,
        paletteId: inp.paletteId,
        elementId: inp.elementId,
        elementPaletteId: inp.elementPaletteId,
        projectile: d,
        motion: d.motion || null,
        frameStart: d.frameStart ?? PROJECTILE_DEFAULTS.frameStart,
        frameEnd: fEnd,
        traits: inp.traits,
        ...commonMeta
      });
    } else if (n.type === "beam") {
      const hasTex = Boolean(inp.textureId && inp.textureId !== "crescent_blade") || graph.wires.some(w => w.to === n.id && w.port === "texture");
      const fStart = d.frameStart ?? BEAM_DEFAULTS.frameStart;
      frameCount = Math.max(frameCount, fStart + beamTotalFrames(d) + 2);
      layers.push({
        id: n.id,
        kind: "beam",
        name: d.name || "激光射线",
        hidden: false,
        seed: d.seed || BEAM_DEFAULTS.seed,
        textureId: hasTex ? inp.textureId : null,
        paletteId: inp.paletteId,
        elementId: inp.elementId,
        elementPaletteId: inp.elementPaletteId,
        beam: d,
        frameStart: fStart,
        chargeFrames: d.chargeFrames ?? BEAM_DEFAULTS.chargeFrames,
        holdFrames: d.holdFrames ?? BEAM_DEFAULTS.holdFrames,
        fadeFrames: d.fadeFrames ?? BEAM_DEFAULTS.fadeFrames,
        traits: inp.traits,
        ...commonMeta
      });
    } else if (n.type === "emitter") {
      if (d.frameEnd !== undefined) frameCount = Math.max(frameCount, Number(d.frameEnd) + 1);
      layers.push({
        id: n.id,
        kind: "emitter",
        name: d.name || "循环状态",
        hidden: false,
        seed: d.seed || EMITTER_DEFAULTS.seed,
        paletteId: inp.paletteId,
        elementId: inp.elementId,
        elementPaletteId: inp.elementPaletteId,
        frameStart: d.frameStart,
        frameEnd: d.frameEnd,
        emitter: d,
        motion: d.motion || null,
        traits: inp.traits,
        ...commonMeta
      });
    } else if (n.type === "body") {
      const bodyId = d.assetId || "hit_burst";
      const def = registry?.get("body", bodyId);
      const bodyFrames = Math.max(12, Math.round((def?.durationSec || 0.8) * fps));
      const fStart = d.frameStart ?? 0;
      const explicitEnd = d.frameEnd !== undefined ? Number(d.frameEnd) : null;
      frameCount = Math.max(frameCount, explicitEnd !== null ? explicitEnd + 1 : fStart + bodyFrames);
      layers.push({
        id: n.id,
        kind: "body",
        name: d.name || def?.name || bodyId,
        hidden: false,
        seed: d.seed || 109,
        bodyId,
        paletteId: inp.paletteId,
        elementId: inp.elementId,
        elementPaletteId: inp.elementPaletteId,
        frameStart: fStart,
        frameEnd: explicitEnd,
        peakFrame: d.peakFrame !== undefined ? Number(d.peakFrame) : null,
        fitToWindow: Boolean(d.fitToWindow),
        timeScale: d.timeScale ?? 1,
        offsetX: d.offsetX ?? 0,
        offsetY: d.offsetY ?? 0,
        scale: d.scale ?? 1,
        motion: d.motion || null,
        traits: inp.traits,
        ...commonMeta
      });
    }
  };

  for (const n of graph.nodes) {
    if (n.bypass) continue;
    if (n.type === "composite") {
      const parentInp = collectLayerNodeInputs(graph, byId, n.id);
      const parentTf = normalizeTransform(n.data?.transform, n.data, stage.width, stage.height);
      const contractTotal = Number(n.data?.contract?.totalFrames);
      if (Number.isFinite(contractTotal) && contractTotal > 0) {
        frameCount = Math.max(frameCount, contractTotal);
      }
      const parentMeta = {
        groupId: n.data?.groupId || n.id,
        parentCompositeId: n.id,
        zOrder: Number.isFinite(Number(n.data?.zOrder)) ? Number(n.data.zOrder) : 30,
        solo: Boolean(n.data?.solo),
        audioRecipe: n.data?.audioRecipe || null
      };
      const children = Array.isArray(n.data?.children) ? n.data.children : [];
      const sortedChildren = children
        .map((ch, idx) => ({ ch, idx, z: Number.isFinite(Number(ch?.data?.zOrder)) ? Number(ch.data.zOrder) : 30 }))
        .sort((a, b) => (a.z - b.z) || (a.idx - b.idx))
        .map(x => x.ch);
      for (const ch of sortedChildren) {
        pushCompiledLayer(ch, parentInp, parentTf, parentMeta);
      }
    } else {
      pushCompiledLayer(n, collectLayerNodeInputs(graph, byId, n.id));
    }
  }

  // Stable deterministic zOrder sort across all compiled layers
  const orderedLayers = layers
    .map((l, idx) => ({ l, idx, z: Number.isFinite(Number(l.zOrder)) ? Number(l.zOrder) : 30 }))
    .sort((a, b) => (a.z - b.z) || (a.idx - b.idx))
    .map(x => x.l);

  return {
    id: fileObj?.id || "clip",
    name: fileObj?.name || "未命名特效",
    stage,
    clip: { frameCount: Math.min(96, frameCount), fps },
    layers: orderedLayers
  };
}

export function createVfxFile(presetOrOpts = "curve", maybeOpts = {}) {
  const opts = typeof presetOrOpts === "object" && presetOrOpts !== null ? presetOrOpts : maybeOpts;
  const preset = typeof presetOrOpts === "string" ? presetOrOpts : (opts.preset || "curve");
  const now = new Date().toISOString();

  let defaultGraph;
  let defaultAnchor = "weapon";
  let defaultPlayback = "oneshot";
  let defaultPipeline = opts.pipeline || "pixel";

  if (opts.graph) {
    defaultGraph = structuredClone(opts.graph);
  } else if (preset === "blank") {
    defaultGraph = { nodes: [], wires: [] };
  } else if (preset === "mc3d_slash") {
    defaultPipeline = "mc3d";
    defaultAnchor = "weapon";
    defaultGraph = {
      nodes: [
        { id: "n_tex_1", type: "texture", x: 70, y: 60, data: { assetId: "flame_ribbon" } },
        { id: "n_pal_1", type: "palette", x: 70, y: 200, data: { assetId: "elem_fire" } },
        makeDefaultMcShaderNode("n_sh_1", "mc_energy_mesh", 70, 340),
        makeDefaultRibbonNode("n_rib_1", 370, 130, "3D 熔火裂空斩"),
        makeDefaultMcPostFxNode("n_pp_1", "mc_bloom", 690, 60),
        makeDefaultMcPostFxNode("n_pp_2", "mc_depth_light", 690, 250)
      ],
      wires: [
        { id: "w_1", from: "n_tex_1", to: "n_rib_1", port: "texture" },
        { id: "w_2", from: "n_pal_1", to: "n_rib_1", port: "palette" },
        { id: "w_3", from: "n_sh_1", to: "n_rib_1", port: "shader" }
      ]
    };
  } else if (preset === "mc3d_ink") {
    defaultPipeline = "mc3d";
    defaultAnchor = "weapon";
    defaultGraph = {
      nodes: [
        { id: "n_tex_1", type: "texture", x: 70, y: 60, data: { assetId: "ink_brush" } },
        { id: "n_pal_1", type: "palette", x: 70, y: 200, data: { assetId: "ink" } },
        makeDefaultMcShaderNode("n_sh_1", "mc_ink_gold", 70, 340),
        makeDefaultRibbonNode("n_rib_1", 370, 130, "3D 墨刃流金"),
        makeDefaultMcPostFxNode("n_pp_1", "mc_bloom", 690, 80)
      ],
      wires: [
        { id: "w_1", from: "n_tex_1", to: "n_rib_1", port: "texture" },
        { id: "w_2", from: "n_pal_1", to: "n_rib_1", port: "palette" },
        { id: "w_3", from: "n_sh_1", to: "n_rib_1", port: "shader" }
      ]
    };
  } else if (preset === "mc3d_beam") {
    defaultPipeline = "mc3d";
    defaultAnchor = "caster_to_target";
    defaultPlayback = "travel";
    defaultGraph = {
      nodes: [
        { id: "n_pal_1", type: "palette", x: 70, y: 120, data: { assetId: "elem_holy" } },
        makeDefaultMcShaderNode("n_sh_1", "mc_energy_mesh", 70, 270),
        makeDefaultBeamNode("n_beam_1", 370, 110, "3D 圣辉裁决光束"),
        makeDefaultMcPostFxNode("n_pp_1", "mc_bloom", 690, 60),
        makeDefaultMcPostFxNode("n_pp_2", "mc_depth_light", 690, 250)
      ],
      wires: [
        { id: "w_1", from: "n_pal_1", to: "n_beam_1", port: "palette" },
        { id: "w_2", from: "n_sh_1", to: "n_beam_1", port: "shader" }
      ]
    };
  } else if (preset === "projectile") {
    defaultAnchor = "caster_to_target";
    defaultPlayback = "travel";
    defaultGraph = {
      nodes: [
        { id: "n_tex_1", type: "texture", x: 70, y: 70, data: { assetId: "flame_ribbon" } },
        { id: "n_pal_1", type: "palette", x: 70, y: 220, data: { assetId: "crimson" } },
        makeDefaultProjectileNode("n_proj_1", 360, 100, "主弹道")
      ],
      wires: [
        { id: "w_1", from: "n_tex_1", to: "n_proj_1", port: "texture" },
        { id: "w_2", from: "n_pal_1", to: "n_proj_1", port: "palette" }
      ]
    };
  } else if (preset === "beam") {
    defaultAnchor = "caster_to_target";
    defaultPlayback = "travel";
    defaultGraph = {
      nodes: [
        { id: "n_pal_1", type: "palette", x: 70, y: 140, data: { assetId: "aurum" } },
        makeDefaultBeamNode("n_beam_1", 360, 100, "激光射线")
      ],
      wires: [
        { id: "w_1", from: "n_pal_1", to: "n_beam_1", port: "palette" }
      ]
    };
  } else if (preset === "emitter" || preset === "status") {
    defaultAnchor = "body";
    defaultPlayback = "loop";
    defaultGraph = {
      nodes: [
        { id: "n_pal_1", type: "palette", x: 70, y: 140, data: { assetId: "aurum" } },
        makeDefaultEmitterNode("n_emit_1", 360, 100, "循环护盾")
      ],
      wires: [
        { id: "w_1", from: "n_pal_1", to: "n_emit_1", port: "palette" }
      ]
    };
  } else if (preset === "body" || preset === "impact" || preset === "aoe") {
    defaultAnchor = preset === "aoe" ? "ground" : "target";
    const bodyId = preset === "aoe" ? "nuclear_plume" : "hit_burst";
    const palId = preset === "aoe" ? "crimson" : "aurum";
    defaultGraph = {
      nodes: [
        { id: "n_body_1", type: "body", x: 340, y: 120, data: { assetId: bodyId, frameStart: 0, offsetX: 0, offsetY: 0, scale: 1.0, transform: { ...DEFAULT_TRANSFORM } } },
        { id: "n_pal_1", type: "palette", x: 70, y: 140, data: { assetId: palId } }
      ],
      wires: [
        { id: "w_1", from: "n_pal_1", to: "n_body_1", port: "palette" }
      ]
    };
  } else {
    defaultGraph = {
      nodes: [
        { id: "n_tex_1", type: "texture", x: 70, y: 80, data: { assetId: "crescent_blade" } },
        { id: "n_pal_1", type: "palette", x: 70, y: 240, data: { assetId: "azure" } },
        makeDefaultRibbonNode("n_ribbon_1", 360, 100, "主条带容器")
      ],
      wires: [
        { id: "w_1", from: "n_tex_1", to: "n_ribbon_1", port: "texture" },
        { id: "w_2", from: "n_pal_1", to: "n_ribbon_1", port: "palette" }
      ]
    };
  }

  return {
    format: VFX_FILE_FORMAT,
    id: opts.id || randId(),
    name: opts.name || "新建特效",
    category: typeof opts.category === "string" ? opts.category : "",
    subtype: opts.subtype || "",
    elements: Array.isArray(opts.elements) ? [...opts.elements] : ["physical"],
    pipeline: defaultPipeline,
    playback: {
      mode: opts.playback?.mode || defaultPlayback,
      frames: opts.playback?.frames ?? 20,
      fps: opts.playback?.fps ?? 24
    },
    anchor: {
      type: opts.anchor?.type || defaultAnchor,
      offset: opts.anchor?.offset || [0, 0],
      scale: opts.anchor?.scale ?? 1
    },
    graph: defaultGraph,
    stage: {
      width: normalizeStageSize(opts.stage).width,
      height: normalizeStageSize(opts.stage).height,
      scene: opts.stage?.scene || "cathedral",
      target: opts.stage?.target || "dummy",
      zoom: opts.stage?.zoom ?? 2,
      triggerFrame: opts.stage?.triggerFrame ?? 6
    },
    meta: {
      source: opts.source || "user",
      prompt: opts.prompt ?? null,
      createdAt: opts.createdAt || now,
      updatedAt: opts.updatedAt || now
    }
  };
}

export function validateVfxFile(obj, registry = null) {
  const errors = [];
  const warnings = [];
  if (!obj || typeof obj !== "object") {
    return { ok: false, errors: ["文件内容必须是 JSON 对象"], warnings };
  }
  if (obj.format !== VFX_FILE_FORMAT) {
    errors.push(`format 必须为 "${VFX_FILE_FORMAT}"，当前为 "${obj.format}"`);
  }
  if (typeof obj.name !== "string" || !obj.name.trim()) {
    errors.push("name 必须为非空字符串");
  }
  if (obj.pipeline && !PIPELINE_MODES.includes(obj.pipeline)) {
    errors.push(`仅支持 ${PIPELINE_MODES.join(" / ")} 管线，当前为 "${obj.pipeline}"`);
  }
  if (!Array.isArray(obj.elements)) {
    errors.push("elements 必须为数组");
  } else {
    for (const el of obj.elements) {
      if (!ELEMENT_IDS.includes(el)) warnings.push(`未知元素标签: "${el}"`);
    }
  }
  if (!obj.playback || typeof obj.playback !== "object") {
    errors.push("缺少 playback 对象");
  } else {
    if (!["oneshot", "loop", "travel"].includes(obj.playback.mode)) errors.push(`无效 playback.mode: "${obj.playback.mode}"`);
    if (!(obj.playback.frames >= 1 && obj.playback.frames <= 240)) errors.push("playback.frames 必须在 1..240 之间");
    if (!(obj.playback.fps >= 1 && obj.playback.fps <= 60)) errors.push("playback.fps 必须在 1..60 之间");
  }
  if (!obj.anchor || typeof obj.anchor !== "object" || typeof obj.anchor.type !== "string") {
    errors.push("缺少 anchor.type");
  }
  if (!obj.graph || !Array.isArray(obj.graph.nodes) || !Array.isArray(obj.graph.wires)) {
    errors.push("graph 必须包含 nodes 和 wires 数组");
  } else {
    const ids = new Set();
    for (const n of obj.graph.nodes) {
      if (!n.id || !n.type) {
        errors.push("节点缺少 id 或 type");
        continue;
      }
      if (ids.has(n.id)) errors.push(`重复节点 id: "${n.id}"`);
      ids.add(n.id);
      if (!PIXEL_NODE_TYPES.has(n.type)) {
        errors.push(`节点 "${n.id}" 类型 "${n.type}" 不受支持`);
      }
      if (registry && ["texture", "body", "trait", "element", "palette", "mc_shader", "mc_postfx"].includes(n.type)) {
        if (!n.data?.custom && n.data?.assetId && !registry.get(n.type, n.data.assetId)) {
          errors.push(`节点 "${n.id}" 引用了不存在的 ${n.type} 资产: "${n.data.assetId}"`);
        }
      }
    }
    for (const w of obj.graph.wires) {
      if (!ids.has(w.from) || !ids.has(w.to)) {
        errors.push(`连线 "${w.id || "?"}" 引用了不存在的节点 (${w.from} -> ${w.to})`);
      }
    }
  }
  return { ok: errors.length === 0, errors, warnings };
}

/**
 * Migrate legacy .vfxgraph.json or localStorage graph project into vfx-file/1 format.
 */
export function migrateFromVfxGraph(oldProj) {
  const rawNodes = structuredClone(oldProj?.nodes || []);
  const rawWires = structuredClone(oldProj?.wires || []);
  const stageNode = rawNodes.find(n => (n.type || n.kind) === "stage");
  const stageIds = new Set(rawNodes.filter(n => (n.type || n.kind) === "stage").map(n => n.id));

  const cleanNodes = rawNodes
    .filter(n => !stageIds.has(n.id))
    .map(n => {
      const type = n.type || n.kind;
      const data = { ...(n.data || {}) };
      if (n.assetId && !data.assetId) data.assetId = n.assetId;
      if (n.params && !data.params) data.params = { ...n.params };
      return { id: n.id, type, x: n.x ?? 100, y: n.y ?? 100, bypass: Boolean(n.bypass), data };
    });

  const cleanWires = rawWires
    .filter(w => !stageIds.has(w.from ?? w.fromNode) && !stageIds.has(w.to ?? w.toNode))
    .map(w => ({
      id: w.id || randId(),
      from: w.from ?? w.fromNode,
      to: w.to ?? w.toNode,
      port: w.port ?? w.toPort ?? w.fromPort
    }));

  const elMap = { fire: "fire", ice: "ice", thunder: "lightning", venom: "poison", void: "dark", holy: "holy" };
  const elements = [...new Set(
    cleanNodes
      .filter(n => n.type === "element" && elMap[n.data?.assetId])
      .map(n => elMap[n.data.assetId])
  )];

  return createVfxFile("curve", {
    id: oldProj?.id || randId(),
    name: oldProj?.name || "导入的旧工程",
    elements: elements.length ? elements : ["physical"],
    graph: { nodes: cleanNodes, wires: cleanWires },
    stage: {
      scene: "cathedral",
      target: "dummy",
      zoom: 2,
      triggerFrame: stageNode?.data?.triggerFrame ?? 9
    },
    source: "user"
  });
}
