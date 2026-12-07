/**
 * .vfx.json file format helpers: create, validate, and legacy migration.
 * Pure Pixel VFX node-graph contract shared by Studio App, server.mjs, and CLI.
 */
import { ELEMENT_IDS, PIPELINE_MODES, PIXEL_NODE_TYPES } from "./categories.js";
import mcShaders from "../assets/mc-shaders/index.js";
import mcPostFx from "../assets/mc-postfx/index.js";

export const VFX_FILE_FORMAT = "vfx-file/1";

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
      seed: 307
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
        { id: "n_body_1", type: "body", x: 340, y: 120, data: { assetId: bodyId, frameStart: 0, offsetX: 0, offsetY: 0, scale: 1.0 } },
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
