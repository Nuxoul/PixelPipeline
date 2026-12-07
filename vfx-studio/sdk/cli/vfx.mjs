#!/usr/bin/env node
/**
 * VFX Studio SDK Executable CLI (Zero External Dependencies · Node 20+/24+)
 * Commands:
 *   node vfx.mjs doctor [--fix] [--install-cli=claude|codex|gemini] [--json] — Check environment & auto-install adapters
 *   node vfx.mjs setup [--install-cli=claude|codex|gemini]                   — Alias for `doctor --fix`
 *   node vfx.mjs list                                       — List registered assets & 10 game VFX categories
 *   node vfx.mjs validate [file.vfx.json | --all]           — Verify SDK audio-visual parity & .vfx.json files
 *   node vfx.mjs render <file.vfx.json|proj.json> <outDir>  — Headless render to lossless PNG sheets + 16-bit WAV + meta.json
 *   node vfx.mjs mc <file.vfx.json|dir> <outDir>            — Export 2D flipbook particles to MC RP
 *   node vfx.mjs mc3d <file.vfx.json|dir> <outDir> [--ns]   — Export 3D Mesh + ES100 GLSL + 5-Pass PostProcess RP+BP
 *   node vfx.mjs preview [port]                             — Launch built-in zero-dependency live visual+audio preview server
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRegistry } from "../assets/registry.js";
import { PIXEL_NODE_TYPES } from "../core/categories.js";
import { validateVfxFile, VFX_FILE_FORMAT } from "../core/vfx-file.js";
import { renderClip } from "../core/pipeline.js";
import { bakeClipAudio, MATERIALS } from "../audio/clip-audio.js";
import { TRAIT_AUDIO_FX } from "../audio/trait_fx.js";
import { getElementKit } from "../audio/element_kits.js";
import { clamp } from "../core/math.js";
import { runDoctor } from "./doctor.mjs";
import { encodePngRgba as encodePng, encodeWavPcm16 as encodeWav } from "../core/media-encode.js";
import { exportVfxToMc3d } from "../mc3d/exporter.js";

// ── Minecraft / NetEase 桥接工具函数 ────────────────────────────────────────────

// @section mc:flag-parse | 解析 --key value 形式命令行标志
function parseCliFlags(list) {
  const flags = {}, rest = [];
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = list[i + 1];
      if (next === undefined || next.startsWith("--")) flags[key] = true;
      else { flags[key] = next; i++; }
    } else rest.push(a);
  }
  return { flags, rest };
}

// @section mc:composite | 前后双图层直通 alpha 合成（back 在下、front 在上）
function compositeOver(front, back, W, H) {
  const out = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    const o = i * 4;
    const fa = front[o + 3] / 255, ba = back[o + 3] / 255;
    const a = fa + ba * (1 - fa);
    out[o + 3] = Math.round(a * 255);
    if (a <= 0) continue;
    for (let c = 0; c < 3; c++) {
      out[o + c] = Math.round((front[o + c] * fa + back[o + c] * ba * (1 - fa)) / a);
    }
  }
  return out;
}

// @section mc:downsample | 预乘 alpha 的盒式降采样（避免边缘出现黑晕）
function downsampleBox(src, W, H, outW, outH) {
  if (outW === W && outH === H) return src;
  const out = new Uint8Array(outW * outH * 4);
  const sx = W / outW, sy = H / outH;
  for (let y = 0; y < outH; y++) {
    const y0 = Math.floor(y * sy), y1 = Math.max(y0 + 1, Math.floor((y + 1) * sy));
    for (let x = 0; x < outW; x++) {
      const x0 = Math.floor(x * sx), x1 = Math.max(x0 + 1, Math.floor((x + 1) * sx));
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let yy = y0; yy < y1; yy++) {
        for (let xx = x0; xx < x1; xx++) {
          const o = (yy * W + xx) * 4;
          const sa = src[o + 3] / 255;
          r += src[o] * sa; g += src[o + 1] * sa; b += src[o + 2] * sa; a += sa; n++;
        }
      }
      const o = (y * outW + x) * 4;
      out[o + 3] = n ? Math.round((a / n) * 255) : 0;
      if (a > 0) {
        out[o] = Math.round(r / a); out[o + 1] = Math.round(g / a); out[o + 2] = Math.round(b / a);
      }
    }
  }
  return out;
}

// @section mc:atlas | 把 F×F 帧序列纵向拼成 F×(F*N) 垂直条带图集
function stackVertical(frames, F) {
  const out = new Uint8Array(F * (F * frames.length) * 4);
  for (let i = 0; i < frames.length; i++) out.set(frames[i], i * F * F * 4);
  return out;
}

// @section mc:anchor | 计算 alpha 质心，用作无遥测时的兜底锚点
function alphaCentroid(rgba, W, H) {
  let sx = 0, sy = 0, sw = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const a = rgba[(y * W + x) * 4 + 3];
      if (!a) continue;
      sx += x * a; sy += y * a; sw += a;
    }
  }
  return sw ? { x: sx / sw, y: sy / sw } : null;
}

// @section mc:translate | 整数像素平移（保持像素锐利，越界自动裁掉）
function translateFrame(rgba, W, H, dx, dy) {
  const ix = Math.round(dx), iy = Math.round(dy);
  if (!ix && !iy) return rgba;
  const out = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    const sy = y - iy;
    if (sy < 0 || sy >= H) continue;
    for (let x = 0; x < W; x++) {
      const sx = x - ix;
      if (sx < 0 || sx >= W) continue;
      const so = (sy * W + sx) * 4, o = (y * W + x) * 4;
      out[o] = rgba[so]; out[o + 1] = rgba[so + 1]; out[o + 2] = rgba[so + 2]; out[o + 3] = rgba[so + 3];
    }
  }
  return out;
}

// @section mc:apply-anchor | 按 head（遥测弹头）/ centroid（质心）/ none 对齐到画布中心
function applyAnchor(mode, frameIdx, comp, W, H, targets) {
  if (mode === "none") return comp;
  let target = null;
  if (mode === "head" || mode === "auto") target = targets[frameIdx] || null;
  if (!target && (mode === "centroid" || mode === "head")) target = alphaCentroid(comp, W, H);
  if (!target) return comp;
  return translateFrame(comp, W, H, W / 2 - target.x, H / 2 - target.y);
}

// @section mc:fill-targets | 弹道层只在存活帧产出遥测，按前向/后向填充得到逐帧锚点
function buildAnchorTargets(headMap, frameCount) {
  const raw = new Array(frameCount).fill(null);
  for (let i = 0; i < frameCount; i++) {
    const list = headMap.get(i + 1);
    if (!list || !list.length) continue;
    raw[i] = {
      x: list.reduce((s, t) => s + t.headX, 0) / list.length,
      y: list.reduce((s, t) => s + t.headY, 0) / list.length
    };
  }
  const firstIdx = raw.findIndex(v => v);
  if (firstIdx < 0) return raw;
  const out = new Array(frameCount).fill(null);
  let last = raw[firstIdx];
  for (let i = 0; i < frameCount; i++) {
    if (raw[i]) last = raw[i];
    out[i] = (i < firstIdx) ? raw[firstIdx] : last;
  }
  return out;
}

// @section mc:particle-json | 生成 Bedrock flipbook 粒子定义（按网易/基岩实机规范校准）
function buildFlipbookParticle({ ns, name, frameSize, frameCount, fps, size, material, texturePath, maxFrameMode }) {
  const duration = frameCount / fps;
  return {
    format_version: "1.10.0",
    particle_effect: {
      description: {
        identifier: `${ns}:${name}`,
        basic_render_parameters: { material, texture: texturePath }
      },
      components: {
        "minecraft:emitter_local_space": { position: false, rotation: false, velocity: false },
        "minecraft:emitter_rate_instant": { num_particles: 1 },
        "minecraft:emitter_lifetime_once": { active_time: +duration.toFixed(4) },
        "minecraft:emitter_shape_point": { offset: [0, 0, 0] },
        "minecraft:particle_lifetime_expression": { max_lifetime: +duration.toFixed(4) },
        "minecraft:particle_initial_speed": 0,
        "minecraft:particle_motion_dynamic": { linear_acceleration: [0, 0, 0], linear_drag_coefficient: 0 },
        "minecraft:particle_appearance_billboard": {
          size: [size, size],
          facing_camera_mode: "rotate_xyz",
          uv: {
            texture_width: frameSize,
            texture_height: frameSize * frameCount,
            flipbook: {
              base_UV: [0, 0],
              size_UV: [frameSize, frameSize],
              step_UV: [0, frameSize],
              frames_per_second: fps,
              max_frame: maxFrameMode === "index" ? frameCount - 1 : frameCount,
              stretch_to_lifetime: true,
              loop: false
            }
          }
        },
        "minecraft:particle_appearance_tinting": { color: [1, 1, 1, 1] }
      }
    }
  };
}

// @section mc:sound-definitions | 合并写入 sound_definitions（已存在则增量合并，不覆盖其它条目）
function mergeSoundDefinition(root, ns, name, durationSec) {
  const dir = path.join(root, "sounds");
  fs.mkdirSync(dir, { recursive: true });
  const fp = path.join(dir, "sound_definitions.json");
  let doc = { format_version: "1.14.0", sound_definitions: {} };
  const warnings = [];
  if (fs.existsSync(fp)) {
    const text = fs.readFileSync(fp, "utf8").replace(/^\uFEFF/, "");
    try {
      const cur = JSON.parse(text);
      if (cur && typeof cur === "object") {
        doc = { format_version: cur.format_version || "1.14.0", sound_definitions: cur.sound_definitions || {} };
      } else {
        throw new Error("root is not an object");
      }
    } catch (e) {
      // @section mc:sound-backup | 解析失败时先备份原文件再重建，绝不静默丢弃用户条目
      const bak = `${fp}.bak-${Date.now()}`;
      fs.copyFileSync(fp, bak);
      warnings.push(`sound_definitions.json 解析失败（${e.message}），已备份到 ${path.basename(bak)} 后重建`);
    }
  }
  const key = `${ns}.${name}`;
  doc.sound_definitions[key] = {
    category: "player",
    sounds: [{ name: `sounds/${ns}/${name}`, stream: false, volume: 1.0 }]
  };
  fs.writeFileSync(fp, JSON.stringify(doc, null, 2));
  return { key, path: "sounds/sound_definitions.json", durationSec, warnings };
}

// @section mc:convert-one | 单个 .vfx.json → 贴图 + 粒子 + 音效 + 清单
function convertVfxToMc({ srcFile, root, opts, reg }) {
  const raw = JSON.parse(fs.readFileSync(srcFile, "utf8"));
  const proj = raw.format === VFX_FILE_FORMAT ? compileVfxFileForCli(raw, reg) : raw;
  const r2 = createRegistry(proj.customPalettes || []);
  const res = renderClip(proj, r2);

  const W = res.width, H = res.height, N = res.frameCount;
  const frameSize = opts.frameSize;
  const fps = opts.fps || res.fps;
  const baseName = (opts.name || path.basename(srcFile).replace(/\.vfx\.json$/, "")).replace(/[^A-Za-z0-9_]/g, "_");
  const ns = opts.ns;

  // @section mc:head-map | 汇总逐帧弹头遥测（仅弹道/光束层），并前后填充成逐帧锚点
  const headKinds = new Set(
    (proj.layers || []).filter(l => l.kind === "projectile" || l.kind === "beam").map(l => l.id)
  );
  const headMap = new Map();
  for (const t of res.telemetry || []) {
    if (t.headX == null || t.headY == null) continue;
    if (!headKinds.has(t.layerId)) continue;
    if (!headMap.has(t.frame)) headMap.set(t.frame, []);
    headMap.get(t.frame).push(t);
  }
  const anchorTargets = buildAnchorTargets(headMap, N);

  // 逐帧合成（back → front）→ 锚点对齐 → 降采样到目标边长
  const frames = res.frames.map((f, i) => {
    let comp = compositeOver(f.front, f.back, W, H);
    comp = applyAnchor(opts.anchor, i, comp, W, H, anchorTargets);
    return downsampleBox(comp, W, H, frameSize, frameSize);
  });

  const texRel = `textures/particle/${ns}/${baseName}`;
  const texDir = path.join(root, "textures", "particle", ns);
  fs.mkdirSync(texDir, { recursive: true });
  fs.writeFileSync(path.join(texDir, `${baseName}.png`), encodePng(frameSize, frameSize * N, stackVertical(frames, frameSize)));

  // @section mc:split-frames | 可选导出独立单帧 PNG（供 Mesh / 旧版 effect / UI 使用）
  const splitFiles = [];
  if (opts.split) {
    const splitDir = path.join(texDir, `${baseName}_frames`);
    fs.mkdirSync(splitDir, { recursive: true });
    frames.forEach((buf, i) => {
      const fn = `frame_${String(i).padStart(2, "0")}.png`;
      fs.writeFileSync(path.join(splitDir, fn), encodePng(frameSize, frameSize, buf));
      splitFiles.push(`${splitDir}/${fn}`);
    });
  }

  const particle = buildFlipbookParticle({
    ns, name: baseName, frameSize, frameCount: N, fps,
    size: opts.size, material: opts.material, texturePath: texRel,
    maxFrameMode: opts.maxFrameMode
  });
  const particleDir = path.join(root, "particles");
  fs.mkdirSync(particleDir, { recursive: true });
  const particleFile = path.join(particleDir, `${ns}_${baseName}.particle.json`);
  fs.writeFileSync(particleFile, JSON.stringify(particle, null, 2));

  // @section mc:audio | 程序化 DSP 音效写入 sounds/ 并合并 sound_definitions
  const audio = bakeClipAudio(res, proj, r2);
  const soundDir = path.join(root, "sounds", ns);
  fs.mkdirSync(soundDir, { recursive: true });
  fs.writeFileSync(path.join(soundDir, `${baseName}.wav`), encodeWav(audio.wetL, audio.wetR));
  const sound = mergeSoundDefinition(root, ns, baseName, N / fps);

  return {
    source: srcFile,
    particleId: `${ns}:${baseName}`,
    frameSize, frameCount: N, fps,
    durationSec: +(N / fps).toFixed(4),
    texture: `${texRel}.png`,
    textureSize: [frameSize, frameSize * N],
    particleFile: path.relative(root, particleFile).replace(/\\/g, "/"),
    soundFile: `sounds/${ns}/${baseName}.wav`,
    soundKey: sound.key,
    splitFrames: splitFiles.length,
    audioBakeMs: +audio.bakeMs.toFixed(1),
    warnings: sound.warnings
  };
}

function compileVfxFileForCli(fileObj, registry) {
  const graph = fileObj.graph || { nodes: [], wires: [] };
  const byId = new Map(graph.nodes.map(n => [n.id, n]));
  const layers = [];
  const fps = fileObj.playback?.fps || 24;
  let frameCount = fileObj.playback?.frames || 20;

  const LAYER_TYPES = new Set(["custom_shape", "ribbon", "curve", "body", "projectile", "beam", "emitter"]);
  for (const n of graph.nodes) {
    if (n.bypass) continue;
    if (!LAYER_TYPES.has(n.type)) continue;
    const incoming = graph.wires.filter(w => w.to === n.id);
    let textureId = (n.type === "ribbon" || n.type === "curve") ? "crescent_blade" : null;
    let paletteId = null, elementId = null, elementPaletteId = null;
    const resolveElPal = eid => {
      const pw = graph.wires.find(x => x.to === eid && x.port === "palette");
      const pn = pw ? byId.get(pw.from) : null;
      return (pn && !pn.bypass && pn.type === "palette") ? (pn.data?.assetId || null) : null;
    };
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
    if (n.type === "custom_shape") {
      const d = n.data || {};
      const curves = d.curves || [];
      for (const c of curves) frameCount = Math.max(frameCount, (c.frameEnd ?? 12) + 3);
      layers.push({
        id: n.id, kind: "custom_shape", name: d.name || "自定义形态", hidden: false,
        seed: d.seed || 501, paletteId, elementId, elementPaletteId,
        curves, traits
      });
    } else if (n.type === "ribbon" || n.type === "curve") {
      const d = n.data || {};
      frameCount = Math.max(frameCount, (d.frameEnd ?? 15) + 3);
      layers.push({
        id: n.id, kind: "ribbon", name: d.name || "条带容器", hidden: false,
        seed: d.seed || 101, textureId, paletteId, elementId, elementPaletteId,
        frameStart: d.frameStart ?? 5, frameEnd: d.frameEnd ?? 15, peakFrame: d.peakFrame ?? 10,
        zSplit: d.zSplit || { enabled: false, at: 0.42, backFirst: true },
        geometry: d.geometry, traits
      });
    } else if (n.type === "projectile") {
      const d = n.data || {};
      frameCount = Math.max(frameCount, (d.frameEnd ?? 15) + 4);
      layers.push({
        id: n.id, kind: "projectile", name: d.name || "弹道飞行", hidden: false,
        seed: d.seed || 203, textureId, paletteId, elementId, elementPaletteId,
        projectile: d, motion: d.motion || null, frameStart: d.frameStart ?? 1, frameEnd: d.frameEnd ?? 15, traits
      });
    } else if (n.type === "beam") {
      const d = n.data || {};
      const tot = (d.chargeFrames ?? 4) + (d.holdFrames ?? 8) + (d.fadeFrames ?? 5);
      frameCount = Math.max(frameCount, (d.frameStart ?? 1) + tot + 2);
      layers.push({
        id: n.id, kind: "beam", name: d.name || "激光射线", hidden: false,
        seed: d.seed || 307, textureId, paletteId, elementId, elementPaletteId,
        beam: d, frameStart: d.frameStart ?? 1,
        chargeFrames: d.chargeFrames ?? 4, holdFrames: d.holdFrames ?? 8, fadeFrames: d.fadeFrames ?? 5,
        traits
      });
    } else if (n.type === "emitter") {
      const d = n.data || {};
      layers.push({
        id: n.id, kind: "emitter", name: d.name || "循环状态", hidden: false,
        seed: d.seed || 409, paletteId, elementId, elementPaletteId,
        emitter: d, motion: d.motion || null, traits
      });
    } else {
      const bodyId = n.data?.assetId || "hit_burst";
      const def = registry.get("body", bodyId);
      const fStart = n.data?.frameStart ?? 0;
      frameCount = Math.max(frameCount, fStart + Math.max(12, Math.round((def?.durationSec || 0.8) * fps)));
      layers.push({
        id: n.id, kind: "body", name: def?.name || bodyId, hidden: false,
        seed: n.data?.seed || 109, bodyId, paletteId, elementId, elementPaletteId,
        frameStart: fStart, offsetX: n.data?.offsetX ?? 0, offsetY: n.data?.offsetY ?? 0,
        scale: n.data?.scale ?? 1, motion: n.data?.motion || null, traits
      });
    }
  }
  return { id: fileObj.id, name: fileObj.name, stage: { width: 128, height: 128 }, clip: { frameCount: Math.min(96, frameCount), fps }, layers };
}

function collectVfxFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name.startsWith(".")) continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) collectVfxFiles(full, out);
    else if (ent.isFile() && ent.name.endsWith(".vfx.json")) out.push(full);
  }
  return out;
}

const [, , cmd, arg1, arg2] = process.argv;
const reg = createRegistry();
const sdkRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

if (cmd === "doctor" || cmd === "setup") {
  const extra = process.argv.slice(3);
  await runDoctor(cmd === "setup" ? ["--fix", ...extra] : extra);
} else if (cmd === "list") {
  console.log(JSON.stringify({
    nodeTypes: [...PIXEL_NODE_TYPES],
    textures: reg.list("texture").map(x => ({ id: x.id, name: x.name, material: x.audio?.material })),
    bodies: reg.list("body").map(x => ({ id: x.id, name: x.name, archetype: x.archetype, durationSec: x.durationSec })),
    traits: reg.list("trait").map(x => ({ id: x.id, name: x.name, stage: x.stage })),
    elements: reg.list("element").map(x => ({ id: x.id, name: x.name, motion: x.motion })),
    palettes: reg.list("palette").map(x => ({ id: x.id, name: x.name })),
    mcShaders: reg.list("mc_shader").map(x => ({ id: x.id, name: x.name, shaderKind: x.shaderKind, blendMode: x.blendMode })),
    mcPostFx: reg.list("mc_postfx").map(x => ({ id: x.id, name: x.name, stage: x.stage }))
  }, null, 2));
} else if (cmd === "validate") {
  const issues = [];
  const bodyIds = reg.list("body").map(b => b.id);
  const texIds = reg.list("texture").map(t => t.id);
  const traitDir = path.join(sdkRoot, "assets/traits");
  for (const file of fs.readdirSync(traitDir).filter(f => f.endsWith(".js"))) {
    const src = fs.readFileSync(path.join(traitDir, file), "utf8");
    for (const bid of [...bodyIds, ...texIds]) {
      if (src.includes(`"${bid}"`) || src.includes(`'${bid}'`)) issues.push(`Trait ${file} references asset ID ${bid}`);
    }
    if (src.includes("Math.random")) issues.push(`Trait ${file} uses non-deterministic Math.random`);
  }
  const lum = hex => {
    const h = hex.replace("#", "");
    return 0.2126 * parseInt(h.slice(0, 2), 16) + 0.7152 * parseInt(h.slice(2, 4), 16) + 0.0722 * parseInt(h.slice(4, 6), 16);
  };
  for (const el of reg.list("element")) {
    const ls = el.palette.map(lum);
    for (let i = 1; i < ls.length; i++) if (ls[i] < ls[i - 1] - 2) issues.push(`Element ${el.id} ramp not monotonic at index ${i}`);
    const kit = getElementKit(el.audioKit || el.id);
    if (!kit || typeof kit.colorAudio !== "function" || !kit.loopL?.length || !kit.hits?.length) {
      issues.push(`Element ${el.id} missing complete acoustic kit in sdk/audio/element_kits.js`);
    }
  }
  for (const tr of reg.list("trait")) {
    const fx = TRAIT_AUDIO_FX[tr.id];
    if (!fx || typeof fx.apply !== "function") issues.push(`Trait ${tr.id} missing DSP processor in sdk/audio/trait_fx.js`);
  }
  for (const tex of reg.list("texture")) {
    const mat = tex.audio?.material;
    if (!mat || !MATERIALS[mat]) issues.push(`Texture ${tex.id} references unknown audio material "${mat}"`);
  }
  for (const bd of reg.list("body")) {
    const mat = bd.audio?.material;
    if (!mat || !MATERIALS[mat]) issues.push(`Body ${bd.id} references unknown audio material "${mat}"`);
  }

  let checkedFiles = 0;
  if (arg1 === "--all") {
    const targets = [
      ...collectVfxFiles(path.join(sdkRoot, "templates")),
      ...collectVfxFiles(path.resolve(sdkRoot, "../projects"))
    ];
    for (const fp of targets) {
      checkedFiles++;
      try {
        const obj = JSON.parse(fs.readFileSync(fp, "utf8"));
        const res = validateVfxFile(obj, reg);
        if (!res.ok) issues.push(`${fp}: ${res.errors.join("; ")}`);
      } catch (e) {
        issues.push(`${fp}: JSON parse error (${e.message})`);
      }
    }
  } else if (arg1 && arg1.endsWith(".vfx.json")) {
    checkedFiles = 1;
    const obj = JSON.parse(fs.readFileSync(arg1, "utf8"));
    const res = validateVfxFile(obj, reg);
    if (!res.ok) issues.push(`${arg1}: ${res.errors.join("; ")}`);
  }

  console.log(JSON.stringify({
    ok: issues.length === 0,
    checkedTextures: reg.list("texture").length,
    checkedBodies: reg.list("body").length,
    checkedTraits: reg.list("trait").length,
    checkedElements: reg.list("element").length,
    checkedVfxFiles: checkedFiles,
    audioParityChecked: true,
    issues
  }, null, 2));
  if (issues.length) process.exit(1);
} else if (cmd === "render") {
  if (!arg1 || !arg2) { console.error("Usage: node vfx.mjs render <file.vfx.json|project.json> <outDir>"); process.exit(1); }
  const raw = JSON.parse(fs.readFileSync(arg1, "utf8"));
  fs.mkdirSync(arg2, { recursive: true });

  const proj = raw.format === VFX_FILE_FORMAT ? compileVfxFileForCli(raw, reg) : raw;
  const r = createRegistry(proj.customPalettes || []);
  const res = renderClip(proj, r);
  const audio = bakeClipAudio(res, proj, r);
  const { width: W, height: H, frameCount: N } = res;
  const stitch = arr => {
    const out = new Uint8Array(W * N * H * 4);
    for (let f = 0; f < N; f++) {
      for (let y = 0; y < H; y++) {
        out.set(arr[f].subarray(y * W * 4, (y + 1) * W * 4), (y * W * N + f * W) * 4);
      }
    }
    return out;
  };
  const base = (proj.name || "vfx").replace(/[\\/:*?"<>|\s]+/g, "_");
  fs.writeFileSync(path.join(arg2, `${base}_front.png`), encodePng(W * N, H, stitch(res.frames.map(x => x.front))));
  fs.writeFileSync(path.join(arg2, `${base}_back.png`), encodePng(W * N, H, stitch(res.frames.map(x => x.back))));
  fs.writeFileSync(path.join(arg2, `${base}_sfx.wav`), encodeWav(audio.wetL, audio.wetR));
  fs.writeFileSync(path.join(arg2, `${base}_meta.json`), JSON.stringify({ frameWidth: W, frameHeight: H, frameCount: N, fps: res.fps, bakeMs: audio.bakeMs, telemetry: res.telemetry }, null, 2));
  console.log(JSON.stringify({ ok: true, pipeline: "pixel", outDir: arg2, frames: N, bakeMs: +audio.bakeMs.toFixed(1) }));
} else if (cmd === "mc") {
  // @section mc:dispatch | mc 子命令入口：单文件或目录批量导出为 MC 资源包
  if (!arg1 || !arg2) {
    console.error("Usage: node vfx.mjs mc <file.vfx.json|dir> <outDir> [--pack <RP dir>] [--ns pixel] [--name foo] [--frame 64] [--size 1.0] [--fps 20] [--material particles_alpha] [--split]");
    process.exit(1);
  }
  const { flags } = parseCliFlags(process.argv.slice(4));
  const root = path.resolve(flags.pack || arg2);
  const opts = {
    ns: String(flags.ns || "pixel").replace(/[^A-Za-z0-9_]/g, "_"),
    name: flags.name && flags.name !== true ? String(flags.name) : null,
    frameSize: Math.max(8, Math.min(128, parseInt(flags.frame, 10) || 64)),
    size: parseFloat(flags.size) || 1.0,
    fps: parseInt(flags.fps, 10) || 0,
    material: String(flags.material || "particles_alpha"),
    anchor: String(flags.anchor || "auto"),
    maxFrameMode: flags["max-frame"] === "index" ? "index" : "count",
    split: Boolean(flags.split)
  };
  const srcAbs = path.resolve(arg1);
  const files = fs.statSync(srcAbs).isDirectory() ? collectVfxFiles(srcAbs) : [srcAbs];
  if (!files.length) { console.error(`No .vfx.json found under ${srcAbs}`); process.exit(1); }

  const results = [];
  const failed = [];
  for (const f of files) {
    try {
      results.push(convertVfxToMc({ srcFile: f, root, opts, reg }));
    } catch (e) {
      failed.push({ file: f, error: e.message });
    }
  }

  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(path.join(root, "mc-manifest.json"), JSON.stringify({
    generatedBy: "anormal-vfx-pix/vfx.mjs mc",
    namespace: opts.ns,
    packRoot: root,
    converted: results,
    failed
  }, null, 2));

  console.log(JSON.stringify({
    ok: failed.length === 0,
    packRoot: root,
    namespace: opts.ns,
    converted: results.length,
    failed,
    items: results.map(x => ({
      id: x.particleId,
      tex: `${x.texture} (${x.textureSize[0]}x${x.textureSize[1]}, ${x.frameCount}f @ ${x.fps}fps)`,
      sound: x.soundKey
    })),
    spawnHint: results.map(x => `/particle ${x.particleId}`)
  }, null, 2));
  if (failed.length) process.exit(1);
} else if (cmd === "mc3d") {
  if (!arg1 || !arg2) {
    console.error("Usage: node vfx.mjs mc3d <file.vfx.json|dir> <outDir> [--ns pixvfx] [--no-manifest]");
    process.exit(1);
  }
  const { flags } = parseCliFlags(process.argv.slice(4));
  const ns = String(flags.ns || "pixvfx").replace(/[^A-Za-z0-9_]/g, "_");
  const srcAbs = path.resolve(arg1);
  const files = fs.statSync(srcAbs).isDirectory() ? collectVfxFiles(srcAbs) : [srcAbs];
  if (!files.length) {
    console.error(`No .vfx.json found under ${srcAbs}`);
    process.exit(1);
  }
  const fileObjs = files.map(fp => JSON.parse(fs.readFileSync(fp, "utf8")));
  const res = exportVfxToMc3d(fileObjs, reg, {
    outDir: path.resolve(arg2),
    namespace: ns,
    includeManifests: !flags["no-manifest"]
  });
  console.log(JSON.stringify({
    ok: res.ok,
    outDir: res.outDir,
    namespace: res.namespace,
    pkgName: res.pkgName,
    effectCount: res.effects.length,
    manifestPath: res.manifestPath,
    validation: res.validation,
    effects: res.effects.map(e => ({
      slug: e.slug,
      entityId: e.entityId,
      shaderKind: e.shaderKind,
      meshMode: e.meshMode,
      postName: e.postName,
      soundName: e.soundName
    }))
  }, null, 2));
  if (!res.ok) process.exit(1);
} else if (cmd === "preview") {
  const port = Math.max(1024, parseInt(arg1, 10) || 4190);
  const MIME = {
    ".html": "text/html; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".png": "image/png",
    ".wav": "audio/wav"
  };
  const server = http.createServer((req, res) => {
    let clean = "/";
    try {
      clean = decodeURIComponent((req.url || "/").split("?")[0]);
    } catch {
      res.writeHead(400); res.end("Bad request"); return;
    }
    const rel = (clean === "/" ? "preview/viewer.html" : clean.replace(/^\/+/, ""));
    const fp = path.resolve(sdkRoot, rel);
    const relCheck = path.relative(sdkRoot, fp);
    if (!relCheck || relCheck.startsWith("..") || path.isAbsolute(relCheck) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) {
      res.writeHead(404); res.end("Not found"); return;
    }
    res.writeHead(200, { "Content-Type": MIME[path.extname(fp).toLowerCase()] || "application/octet-stream" });
    fs.createReadStream(fp).pipe(res);
  });
  server.listen(port, "127.0.0.1", () => {
    console.log(`VFX SDK Previewer running at: http://127.0.0.1:${port}/preview/viewer.html`);
  });
} else {
  console.log("VFX Studio SDK CLI — commands: doctor [--fix] | setup | list | validate [file.vfx.json|--all] | render <file.vfx.json|proj.json> <outDir> | mc <file.vfx.json|dir> <outDir> [--pack RP] | mc3d <file.vfx.json|dir> <outDir> [--ns pixvfx] | preview [port]");
}
