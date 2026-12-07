/**
 * NetEase Minecraft 3D VFX Exporter (RP + BP).
 * Converts any `vfx-file/1` (both legacy 2D pixel graphs and mc3d graphs) into a complete
 * NetEase Bedrock Resource Pack + Behavior Pack with:
 *   - Parametric `poly_mesh` `.geo.json` + `.entity.json` + `render_controllers`
 *   - Incremental `entity.material` & `postprocess.material` (with corrupt-JSON backup)
 *   - ES100/ES300 `// __multiversion__` GLSL shaders (entity + 5-pass depth post-process)
 *   - Baked 256x256 seamless 3-channel noise PNG (A=255) + optional relief strip PNG
 *   - DSP stereo `.wav` + incremental `sound_definitions.json`
 *   - Python 2.7 native `mod.client.extraClientApi` runtime with ref-counted post-process leases
 *   - Automated static/ES100/material/Python validation + `mc3d-manifest.json`
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createRegistry } from "../assets/registry.js";
import { renderClip } from "../core/pipeline.js";
import { bakeClipAudio } from "../audio/clip-audio.js";
import { bakeSeamlessNoiseRgba, bakeSeamlessCurlFlowmapRgba } from "../core/noise-baker.js";
import { encodePngRgba, encodeWavPcm16 } from "../core/media-encode.js";
import { compileMc3dScene } from "./compiler.js";
import { buildBedrockPolyMeshGeo } from "./mesh-builder.js";
import {
  SHADER_MODE_IDS,
  MESH_MODE_IDS,
  generateCommonHeader,
  generateEntityVertex,
  generateEntityFragment,
  generatePostQuadVertex,
  generatePostProcessShaders
} from "./glsl-templates.js";
import {
  generateInitPy,
  generateModMainPy,
  generateCameraViewPy,
  generatePostLeasePy,
  generateEffectProfilesPy,
  generateVfxClientSystemPy
} from "./python-templates.js";
import { validateMc3dExport } from "./validator.js";

function sanitizeId(raw, fallback = "vfx") {
  const s = String(raw || "")
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return s || fallback;
}

function deterministicUuid(seedStr) {
  const h = crypto.createHash("sha256").update(seedStr).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

function loadJsonIncremental(filePath, defaultObj) {
  if (!fs.existsSync(filePath)) return structuredClone(defaultObj);
  const raw = fs.readFileSync(filePath, "utf8");
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") return parsed;
  } catch {
    // Back up corrupt existing file before recreating
    fs.writeFileSync(`${filePath}.bak`, raw, "utf8");
  }
  return structuredClone(defaultObj);
}

function compileClipForAudioAndRelief(fileObj, registry) {
  const graph = fileObj.graph || { nodes: [], wires: [] };
  const byId = new Map(graph.nodes.map(n => [n.id, n]));
  const layers = [];
  const fps = fileObj.playback?.fps || 24;
  let frameCount = fileObj.playback?.frames || 20;
  const LAYER_TYPES = new Set(["custom_shape", "ribbon", "curve", "body", "projectile", "beam", "emitter"]);

  const resolveElPal = eid => {
    const pw = graph.wires.find(x => x.to === eid && x.port === "palette");
    const pn = pw ? byId.get(pw.from) : null;
    return (pn && !pn.bypass && pn.type === "palette") ? (pn.data?.assetId || null) : null;
  };

  for (const n of graph.nodes) {
    if (n.bypass || !LAYER_TYPES.has(n.type)) continue;
    const incoming = graph.wires.filter(w => w.to === n.id);
    let textureId = (n.type === "ribbon" || n.type === "curve") ? "crescent_blade" : null;
    let paletteId = null;
    let elementId = null;
    let elementPaletteId = null;
    const traits = [];
    for (const w of incoming) {
      const src = byId.get(w.from);
      if (!src || src.bypass) continue;
      if (w.port === "texture" && src.type === "texture") textureId = src.data?.assetId || textureId;
      else if (w.port === "palette" && src.type === "palette") paletteId = src.data?.assetId || null;
      else if (w.port === "element" && src.type === "element") {
        elementId = src.data?.assetId || null;
        elementPaletteId = resolveElPal(src.id);
      } else if (w.port === "trait" && src.type === "trait") {
        const ew = graph.wires.find(x => x.to === src.id && x.port === "element");
        const en = ew ? byId.get(ew.from) : null;
        const validEl = en && !en.bypass && en.type === "element";
        traits.push({
          instanceId: src.id,
          traitId: src.data?.assetId,
          elementId: validEl ? en.data?.assetId : null,
          paletteId: validEl ? resolveElPal(en.id) : null,
          params: { ...(src.data?.params || {}) }
        });
      }
    }

    const d = n.data || {};
    if (n.type === "custom_shape") {
      const curves = d.curves || [];
      for (const c of curves) frameCount = Math.max(frameCount, (c.frameEnd ?? 12) + 3);
      layers.push({ id: n.id, kind: "custom_shape", name: d.name || "自定义形态", hidden: false, seed: d.seed || 501, paletteId, elementId, elementPaletteId, curves, traits });
    } else if (n.type === "ribbon" || n.type === "curve") {
      frameCount = Math.max(frameCount, (d.frameEnd ?? 15) + 3);
      layers.push({ id: n.id, kind: "ribbon", name: d.name || "条带容器", hidden: false, seed: d.seed || 101, textureId, paletteId, elementId, elementPaletteId, frameStart: d.frameStart ?? 5, frameEnd: d.frameEnd ?? 15, peakFrame: d.peakFrame ?? 10, zSplit: d.zSplit || { enabled: false, at: 0.42, backFirst: true }, geometry: d.geometry, traits });
    } else if (n.type === "projectile") {
      frameCount = Math.max(frameCount, (d.frameEnd ?? 15) + 4);
      layers.push({ id: n.id, kind: "projectile", name: d.name || "弹道飞行", hidden: false, seed: d.seed || 203, textureId, paletteId, elementId, elementPaletteId, projectile: d, motion: d.motion || null, frameStart: d.frameStart ?? 1, frameEnd: d.frameEnd ?? 15, traits });
    } else if (n.type === "beam") {
      const tot = (d.chargeFrames ?? 4) + (d.holdFrames ?? 8) + (d.fadeFrames ?? 5);
      frameCount = Math.max(frameCount, (d.frameStart ?? 1) + tot + 2);
      layers.push({ id: n.id, kind: "beam", name: d.name || "光束", hidden: false, seed: d.seed || 307, textureId, paletteId, elementId, elementPaletteId, beam: d, frameStart: d.frameStart ?? 1, traits });
    } else if (n.type === "emitter") {
      layers.push({ id: n.id, kind: "emitter", name: d.name || "发射器", hidden: false, seed: d.seed || 409, textureId, paletteId, elementId, elementPaletteId, emitter: d, traits });
    } else if (n.type === "body") {
      const bdef = registry.get("body", d.assetId || "hit_burst");
      const bf = Math.max(12, Math.round((bdef?.durationSec || 0.8) * fps));
      frameCount = Math.max(frameCount, (d.frameStart ?? 0) + bf);
      layers.push({ id: n.id, kind: "body", name: d.name || bdef?.name || "主体", hidden: false, seed: d.seed || 701, bodyId: d.assetId || "hit_burst", paletteId, elementId, elementPaletteId, frameStart: d.frameStart ?? 0, traits });
    }
  }

  return {
    id: fileObj.id || "vfx",
    name: fileObj.name || "vfx",
    pipeline: "pixel",
    stage: { width: 128, height: 128 },
    clip: { fps, frameCount: Math.min(96, Math.max(1, frameCount)) },
    layers,
    customPalettes: fileObj.customPalettes || []
  };
}

function stitchFramesHorizontal(frames, W, H) {
  const N = frames.length;
  const out = new Uint8Array(W * N * H * 4);
  for (let f = 0; f < N; f++) {
    const front = frames[f].front;
    const back = frames[f].back;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const si = (y * W + x) * 4;
        const di = (y * W * N + f * W + x) * 4;
        const fa = front[si + 3] / 255;
        const ba = back[si + 3] / 255;
        const a = fa + ba * (1 - fa);
        out[di + 3] = Math.round(a * 255);
        if (a > 0) {
          out[di] = Math.round((front[si] * fa + back[si] * ba * (1 - fa)) / a);
          out[di + 1] = Math.round((front[si + 1] * fa + back[si + 1] * ba * (1 - fa)) / a);
          out[di + 2] = Math.round((front[si + 2] * fa + back[si + 2] * ba * (1 - fa)) / a);
        }
      }
    }
  }
  return out;
}

function writeManifestsIfNeeded(rpDir, bpDir, ns) {
  const rpManifestPath = path.join(rpDir, "manifest.json");
  const bpManifestPath = path.join(bpDir, "manifest.json");
  const rpUuid = deterministicUuid(`${ns}:rp:header`);
  const rpModUuid = deterministicUuid(`${ns}:rp:module`);
  const bpUuid = deterministicUuid(`${ns}:bp:header`);
  const bpModUuid = deterministicUuid(`${ns}:bp:module`);

  if (!fs.existsSync(rpManifestPath)) {
    fs.writeFileSync(
      rpManifestPath,
      JSON.stringify({
        format_version: 2,
        header: {
          name: `${ns} 3D VFX Resource Pack`,
          description: "Exported by Anormal VFX Studio (3D Mesh + ES100 GLSL + 5-Pass PostProcess)",
          uuid: rpUuid,
          version: [1, 0, 0],
          min_engine_version: [1, 18, 0]
        },
        modules: [
          {
            type: "resources",
            uuid: rpModUuid,
            version: [1, 0, 0]
          }
        ]
      }, null, 2),
      "utf8"
    );
  }

  if (!fs.existsSync(bpManifestPath)) {
    fs.writeFileSync(
      bpManifestPath,
      JSON.stringify({
        format_version: 2,
        header: {
          name: `${ns} 3D VFX Behavior Pack`,
          description: "NetEase ModSDK Python 2.7 3D VFX Client Runtime",
          uuid: bpUuid,
          version: [1, 0, 0],
          min_engine_version: [1, 18, 0]
        },
        modules: [
          {
            type: "data",
            uuid: bpModUuid,
            version: [1, 0, 0]
          }
        ],
        dependencies: [
          {
            uuid: rpUuid,
            version: [1, 0, 0]
          }
        ]
      }, null, 2),
      "utf8"
    );
  }
}

export function exportVfxToMc3d(fileObjs, registry, options = {}) {
  const ns = sanitizeId(options.namespace || "pixvfx", "pixvfx");
  const outDir = path.resolve(options.outDir || path.join(process.cwd(), "out_mc3d"));
  const includeManifests = options.includeManifests !== false;
  const reg = registry || createRegistry();

  const rpDir = path.join(outDir, "RP");
  const bpDir = path.join(outDir, "BP");
  const pkgName = `${ns}_vfx`;

  const dirs = [
    path.join(rpDir, "models", "entity"),
    path.join(rpDir, "entity"),
    path.join(rpDir, "render_controllers"),
    path.join(rpDir, "materials"),
    path.join(rpDir, "shaders", "glsl"),
    path.join(rpDir, "textures", ns),
    path.join(rpDir, "sounds", ns),
    path.join(bpDir, "scripts", pkgName)
  ];
  for (const d of dirs) ensureDir(d);

  // Shared GLSL header & fullscreen post quad vertex
  const commonHPath = path.join(rpDir, "shaders", "glsl", `${ns}_vfx_common.h`);
  const ppQuadPath = path.join(rpDir, "shaders", "glsl", `${ns}_pp_quad.vertex`);
  fs.writeFileSync(commonHPath, generateCommonHeader(ns), "utf8");
  fs.writeFileSync(ppQuadPath, generatePostQuadVertex(ns), "utf8");

  // Incremental material & sound definition files
  const entityMatPath = path.join(rpDir, "materials", "entity.material");
  const postMatPath = path.join(rpDir, "materials", "postprocess.material");
  const soundDefsPath = path.join(rpDir, "sounds", "sound_definitions.json");

  const entityMatJson = loadJsonIncremental(entityMatPath, { materials: { version: "1.0.0" } });
  if (!entityMatJson.materials) entityMatJson.materials = { version: "1.0.0" };

  const postMatJson = loadJsonIncremental(postMatPath, { materials: { version: "1.0.0" } });
  if (!postMatJson.materials) postMatJson.materials = { version: "1.0.0" };

  const soundDefsJson = loadJsonIncremental(soundDefsPath, { format_version: "1.14.0", sound_definitions: {} });
  if (!soundDefsJson.sound_definitions) soundDefsJson.sound_definitions = {};

  const usedSlugs = new Set();
  const effects = [];
  const pyEntries = [];

  for (let idx = 0; idx < fileObjs.length; idx++) {
    const fileObj = fileObjs[idx];
    let baseSlug = sanitizeId(fileObj?.id || fileObj?.name || `effect_${idx + 1}`, `effect_${idx + 1}`);
    let slug = baseSlug;
    let dup = 2;
    while (usedSlugs.has(slug)) {
      slug = `${baseSlug}_${dup++}`;
    }
    usedSlugs.add(slug);

    const clipProj = compileClipForAudioAndRelief(fileObj, reg);
    const clipReg = createRegistry(clipProj.customPalettes || []);
    const renderRes = clipProj.layers.length ? renderClip(clipProj, clipReg) : null;
    const scene = compileMc3dScene(fileObj, clipReg, renderRes);

    const primaryLayer = scene.layers[0];
    const primaryShaderKind = primaryLayer?.mcShader?.shaderKind || "mc_energy_mesh";
    const isDualInk = primaryShaderKind === "mc_ink_gold";

    const geometryId = `geometry.${ns}_${slug}`;
    const entityId = `${ns}:${slug}`;
    const matName = `${ns}_${slug}`;
    const materialKey = `${matName}:entity_static`;
    const bodyMatName = `${ns}_${slug}_body`;
    const bodyMaterialKey = `${bodyMatName}:entity_static`;
    const rcDefaultId = `controller.render.${ns}_${slug}`;
    const rcBodyId = `controller.render.${ns}_${slug}_body`;
    const postName = `${ns}_${slug}_pp`;
    const soundName = `${ns}.${slug}`;

    // 1. Bedrock parametric curved 3D voxel-volume poly_mesh .geo.json
    const geoPath = path.join(rpDir, "models", "entity", `${ns}_${slug}.geo.json`);
    const geoJson = buildBedrockPolyMeshGeo(geometryId, scene.boundsBlocks);
    fs.writeFileSync(geoPath, JSON.stringify(geoJson, null, 2), "utf8");

    // 2. Seamless 3-channel noise PNG (A=255, slot 1) + 2D Curl Flowmap PNG (A=255, slot 2) + Crisp pixel-art flipbook strip PNG (slot 0)
    const noisePath = path.join(rpDir, "textures", ns, `${slug}_noise.png`);
    const noiseSeed = (primaryLayer?.seed || 1337) + idx * 31;
    const noiseRgba = bakeSeamlessNoiseRgba(256, noiseSeed);
    fs.writeFileSync(noisePath, encodePngRgba(256, 256, noiseRgba));

    const flowPath = path.join(rpDir, "textures", ns, `${slug}_flow.png`);
    const flowRgba = bakeSeamlessCurlFlowmapRgba(256, noiseSeed + 77);
    fs.writeFileSync(flowPath, encodePngRgba(256, 256, flowRgba));

    const framesPath = path.join(rpDir, "textures", ns, `${slug}_frames.png`);
    if (renderRes?.frames?.length) {
      const strip = stitchFramesHorizontal(renderRes.frames, renderRes.width, renderRes.height);
      fs.writeFileSync(framesPath, encodePngRgba(renderRes.width * renderRes.frames.length, renderRes.height, strip));
    } else {
      fs.writeFileSync(framesPath, encodePngRgba(256, 256, noiseRgba));
    }
    const entityFramesRel = `textures/${ns}/${slug}_frames`;
    const entityNoiseRel = `textures/${ns}/${slug}_noise`;
    const entityFlowRel = `textures/${ns}/${slug}_flow`;

    // 3. GLSL Shaders (entity vertex/fragment + 5 post-process fragment passes)
    const vertPath = path.join(rpDir, "shaders", "glsl", `${ns}_${slug}.vertex`);
    const fragPath = path.join(rpDir, "shaders", "glsl", `${ns}_${slug}.fragment`);
    fs.writeFileSync(vertPath, generateEntityVertex(ns, slug, scene), "utf8");
    fs.writeFileSync(fragPath, generateEntityFragment(ns, slug, scene), "utf8");

    const ppShaders = generatePostProcessShaders(ns, slug, scene);
    const ppMainPath = path.join(rpDir, "shaders", "glsl", `${ns}_${slug}_pp_main.fragment`);
    const ppExtractPath = path.join(rpDir, "shaders", "glsl", `${ns}_${slug}_pp_extract.fragment`);
    const ppBlurHPath = path.join(rpDir, "shaders", "glsl", `${ns}_${slug}_pp_blur_h.fragment`);
    const ppBlurVPath = path.join(rpDir, "shaders", "glsl", `${ns}_${slug}_pp_blur_v.fragment`);
    const ppComposePath = path.join(rpDir, "shaders", "glsl", `${ns}_${slug}_pp_compose.fragment`);
    fs.writeFileSync(ppMainPath, ppShaders.ppMain, "utf8");
    fs.writeFileSync(ppExtractPath, ppShaders.ppExtract, "utf8");
    fs.writeFileSync(ppBlurHPath, ppShaders.ppBlurH, "utf8");
    fs.writeFileSync(ppBlurVPath, ppShaders.ppBlurV, "utf8");
    fs.writeFileSync(ppComposePath, ppShaders.ppCompose, "utf8");

    // 4. Incremental entity.material entries (Dual-Pass: Solid Pixel-Art Body + Selective Hot-Core Glow)
    entityMatJson.materials[bodyMaterialKey] = {
      vertexShader: `shaders/${ns}_${slug}.vertex`,
      fragmentShader: `shaders/${ns}_${slug}.fragment`,
      defines: isDualInk ? ["VFX_PASS_BODY", "VFX_PASS_INK"] : ["VFX_PASS_BODY"],
      vertexFields: [{ field: "Position" }, { field: "Normal" }, { field: "UV0" }],
      states: ["Blending", "DisableCulling", "DisableDepthWrite"],
      blendSrc: "SourceAlpha",
      blendDst: "InvSourceAlpha",
      alphaSrc: "Zero",
      alphaDst: "One",
      samplerStates: [
        { samplerIndex: 0, textureFilter: "Point", textureWrap: "Clamp" },
        { samplerIndex: 1, textureFilter: "Bilinear", textureWrap: "Repeat" },
        { samplerIndex: 2, textureFilter: "Bilinear", textureWrap: "Repeat" }
      ]
    };

    entityMatJson.materials[materialKey] = {
      vertexShader: `shaders/${ns}_${slug}.vertex`,
      fragmentShader: `shaders/${ns}_${slug}.fragment`,
      vertexFields: [{ field: "Position" }, { field: "Normal" }, { field: "UV0" }],
      states: ["Blending", "DisableCulling", "DisableDepthWrite"],
      blendSrc: "One",
      blendDst: "One",
      alphaSrc: "One",
      alphaDst: "Zero",
      samplerStates: [
        { samplerIndex: 0, textureFilter: "Point", textureWrap: "Clamp" },
        { samplerIndex: 1, textureFilter: "Bilinear", textureWrap: "Repeat" },
        { samplerIndex: 2, textureFilter: "Bilinear", textureWrap: "Repeat" }
      ]
    };

    // 5. Incremental postprocess.material (5-pass chain; depth_enable ONLY on Pass 0)
    const passNames = [
      `${ns}_${slug}_pp_main`,
      `${ns}_${slug}_pp_extract`,
      `${ns}_${slug}_pp_blur_h`,
      `${ns}_${slug}_pp_blur_v`,
      `${ns}_${slug}_pp_compose`
    ];
    postMatJson.materials[`${passNames[0]}:pass_common`] = {
      vertexShader: `shaders/${ns}_pp_quad.vertex`,
      fragmentShader: `shaders/${ns}_${slug}_pp_main.fragment`,
      depth_enable: true,
      samplerStates: [
        { samplerIndex: 0, textureFilter: "Bilinear", textureWrap: "Clamp" },
        { samplerIndex: 2, textureFilter: "Point", textureWrap: "Clamp" }
      ]
    };
    postMatJson.materials[`${passNames[1]}:pass_common`] = {
      vertexShader: `shaders/${ns}_pp_quad.vertex`,
      fragmentShader: `shaders/${ns}_${slug}_pp_extract.fragment`,
      scale: 0.25,
      samplerStates: [{ samplerIndex: 0, textureFilter: "Bilinear", textureWrap: "Clamp" }]
    };
    postMatJson.materials[`${passNames[2]}:pass_common`] = {
      vertexShader: `shaders/${ns}_pp_quad.vertex`,
      fragmentShader: `shaders/${ns}_${slug}_pp_blur_h.fragment`,
      scale: 0.25,
      samplerStates: [{ samplerIndex: 0, textureFilter: "Bilinear", textureWrap: "Clamp" }]
    };
    postMatJson.materials[`${passNames[3]}:pass_common`] = {
      vertexShader: `shaders/${ns}_pp_quad.vertex`,
      fragmentShader: `shaders/${ns}_${slug}_pp_blur_v.fragment`,
      scale: 0.25,
      samplerStates: [{ samplerIndex: 0, textureFilter: "Bilinear", textureWrap: "Clamp" }]
    };
    postMatJson.materials[`${passNames[4]}:pass_common`] = {
      vertexShader: `shaders/${ns}_pp_quad.vertex`,
      fragmentShader: `shaders/${ns}_${slug}_pp_compose.fragment`,
      samplerStates: [
        { samplerIndex: 0, textureFilter: "Bilinear", textureWrap: "Clamp" },
        { samplerIndex: 3, textureFilter: "Bilinear", textureWrap: "Clamp" }
      ]
    };

    // 6. Render controllers & client entity JSON (Dual-Pass: Body first, Additive Glow second)
    const rcObj = {
      format_version: "1.8.0",
      render_controllers: {
        [rcBodyId]: {
          geometry: "Geometry.default",
          materials: [{ "*": "Material.body" }],
          textures: ["Texture.default", "Texture.noise", "Texture.flow"]
        },
        [rcDefaultId]: {
          geometry: "Geometry.default",
          materials: [{ "*": "Material.default" }],
          textures: ["Texture.default", "Texture.noise", "Texture.flow"]
        }
      }
    };
    const rcPath = path.join(rpDir, "render_controllers", `${ns}_${slug}.render_controllers.json`);
    fs.writeFileSync(rcPath, JSON.stringify(rcObj, null, 2), "utf8");

    const entityDesc = {
      identifier: entityId,
      materials: { body: bodyMatName, default: matName },
      textures: { default: entityFramesRel, noise: entityNoiseRel, flow: entityFlowRel },
      geometry: { default: geometryId },
      render_controllers: [rcBodyId, rcDefaultId]
    };
    const entityPath = path.join(rpDir, "entity", `${ns}_${slug}.entity.json`);
    fs.writeFileSync(
      entityPath,
      JSON.stringify({ format_version: "1.10.0", "minecraft:client_entity": { description: entityDesc } }, null, 2),
      "utf8"
    );

    // 7. DSP WAV audio + incremental sound_definitions.json
    const wavPath = path.join(rpDir, "sounds", ns, `${slug}.wav`);
    const audio = renderRes ? bakeClipAudio(renderRes, clipProj, clipReg) : { wetL: new Float32Array(4410), wetR: new Float32Array(4410) };
    fs.writeFileSync(wavPath, encodeWavPcm16(audio.wetL, audio.wetR));
    soundDefsJson.sound_definitions[soundName] = {
      category: "neutral",
      sounds: [{ name: `sounds/${ns}/${slug}`, volume: 1.0, pitch: 1.0 }]
    };

    const pf = scene.postfx || {};
    const hasPostFx = Boolean(
      pf.bloom?.enabled ||
      pf.depthLight?.enabled ||
      pf.depthOutline?.enabled ||
      pf.envDarken?.enabled ||
      pf.spaceWarp?.enabled ||
      pf.impactFrame?.enabled
    );

    const effectRecord = {
      slug,
      name: scene.name,
      entityId,
      geometryId,
      materialKey,
      bodyMaterialKey,
      isDualInk,
      shaderKind: primaryShaderKind,
      meshMode: primaryLayer?.meshMode || "ribbon3d",
      postName,
      postPassMaterials: passNames,
      hasPostFx,
      soundName,
      durationSec: scene.durationSec,
      files: {
        geo: geoPath,
        entity: entityPath,
        renderController: rcPath,
        noisePng: noisePath,
        flowPng: flowPath,
        framesPng: framesPath,
        vertex: vertPath,
        fragment: fragPath,
        ppMain: ppMainPath,
        ppExtract: ppExtractPath,
        ppBlurH: ppBlurHPath,
        ppBlurV: ppBlurVPath,
        ppCompose: ppComposePath,
        wav: wavPath
      }
    };
    effects.push(effectRecord);

    pyEntries.push({
      slug,
      entityId,
      postName,
      postPassMaterials: passNames,
      hasPostFx,
      soundName,
      durationSec: scene.durationSec,
      scaleBlocks: primaryLayer?.mcShader?.params?.scaleBlocks ?? 3.2,
      shaderModeId: SHADER_MODE_IDS[primaryShaderKind] ?? 0,
      meshModeId: MESH_MODE_IDS[primaryLayer?.meshMode || "ribbon3d"] ?? 0,
      glowWeight: primaryLayer?.mcShader?.params?.glowWeight ?? 0.85,
      elevation: primaryLayer?.mcShader?.params?.elevation ?? 1.0,
      peakTimes: scene.peakTimes || []
    });
  }

  // Write merged materials & sound definitions
  fs.writeFileSync(entityMatPath, JSON.stringify(entityMatJson, null, 2), "utf8");
  fs.writeFileSync(postMatPath, JSON.stringify(postMatJson, null, 2), "utf8");
  fs.writeFileSync(soundDefsPath, JSON.stringify(soundDefsJson, null, 2), "utf8");

  // Write BP Python 2.7 runtime scripts
  const pyDir = path.join(bpDir, "scripts", pkgName);
  const pyFilesMap = {
    "__init__.py": generateInitPy(),
    "modMain.py": generateModMainPy(ns, pkgName),
    "camera_view.py": generateCameraViewPy(),
    "post_lease.py": generatePostLeasePy(),
    "effect_profiles.py": generateEffectProfilesPy(pyEntries),
    "vfx_client_system.py": generateVfxClientSystemPy(ns, pkgName)
  };
  const pyFiles = [];
  for (const [fname, content] of Object.entries(pyFilesMap)) {
    const fp = path.join(pyDir, fname);
    fs.writeFileSync(fp, content, "utf8");
    pyFiles.push(fp);
  }

  if (includeManifests) {
    writeManifestsIfNeeded(rpDir, bpDir, ns);
  }

  const exportResult = {
    outDir,
    rpDir,
    bpDir,
    namespace: ns,
    pkgName,
    effects,
    sharedFiles: {
      commonH: commonHPath,
      ppQuadVertex: ppQuadPath,
      entityMaterial: entityMatPath,
      postMaterial: postMatPath,
      soundDefs: soundDefsPath,
      pyFiles
    }
  };

  const validation = validateMc3dExport(exportResult);
  const manifestPath = path.join(outDir, "mc3d-manifest.json");
  fs.writeFileSync(
    manifestPath,
    JSON.stringify({
      ok: validation.ok,
      exportedAt: new Date().toISOString(),
      namespace: ns,
      pkgName,
      outDir,
      effectCount: effects.length,
      effects: effects.map(e => ({
        slug: e.slug,
        name: e.name,
        entityId: e.entityId,
        shaderKind: e.shaderKind,
        meshMode: e.meshMode,
        postName: e.postName,
        soundName: e.soundName,
        durationSec: e.durationSec
      })),
      validation
    }, null, 2),
    "utf8"
  );

  return {
    ok: validation.ok,
    outDir,
    namespace: ns,
    pkgName,
    effects,
    validation,
    manifestPath
  };
}
