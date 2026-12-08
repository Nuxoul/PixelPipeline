/**
 * Node side of the engine export (PixelPipeline addition).
 * Compiles a .vfx.json the same way the Studio page does (app/graph-state.js compileFile),
 * renders it, bakes the audio and writes every file produced by engine-export.js.
 */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createRegistry } from "../assets/registry.js";
import { renderClip } from "../core/pipeline.js";
import { bakeClipAudio } from "../audio/clip-audio.js";
import { SR as AUDIO_SR } from "../audio/dsp_core.js";
import { encodePngRgba, encodeWavPcm16 } from "../core/media-encode.js";
import { compileFile } from "../../app/graph-state.js";
import { buildEngineExport } from "./engine-export.js";

function isInside(parent, child) {
  const rel = path.relative(parent, child);
  return Boolean(rel) && !rel.startsWith("..") && !path.isAbsolute(rel);
}

// @section registry | 和 Studio 一样：内置资产 + 自定义色板 + AI 生成的资产
export async function loadStudioRegistry(projectsDir) {
  let customPalettes = [];
  try {
    const cat = JSON.parse(fs.readFileSync(path.join(projectsDir, ".catalog.json"), "utf8"));
    if (Array.isArray(cat?.customPalettes)) customPalettes = cat.customPalettes;
  } catch { /* no catalog yet */ }
  const extra = [];
  const genRoot = path.join(projectsDir, ".generated");
  let manifest = { assets: [] };
  try { manifest = JSON.parse(fs.readFileSync(path.join(genRoot, "manifest.json"), "utf8")); } catch { /* none */ }
  for (const item of manifest.assets || []) {
    if (!item?.kind || !item?.id) continue;
    const modPath = path.join(genRoot, item.kind, `${item.id}.js`);
    if (!isInside(genRoot, modPath) || !fs.existsSync(modPath)) continue;
    try {
      const mod = await import(`${pathToFileURL(modPath).href}?v=${Math.round(fs.statSync(modPath).mtimeMs)}`);
      if (mod?.default && typeof mod.default === "object") {
        extra.push({ ...mod.default, type: mod.default.type || item.kind, id: mod.default.id || item.id });
      }
    } catch { /* skip broken generated asset */ }
  }
  return createRegistry(customPalettes, extra);
}

// @section audio | 去掉开头空帧时音效一起往前挪（采样率和 clip-audio 一样），切口淡入 5ms 防爆音
export function encodeTrimmedWav(audio, startSec) {
  const start = Math.max(0, Math.min(audio.wetL.length - 1, Math.round(startSec * AUDIO_SR)));
  if (!start) return encodeWavPcm16(audio.wetL, audio.wetR, AUDIO_SR);
  const L = audio.wetL.slice(start), R = audio.wetR.slice(start);
  const fade = Math.min(L.length, Math.round(0.005 * AUDIO_SR));
  for (let i = 0; i < fade; i++) { const g = i / fade; L[i] *= g; R[i] *= g; }
  return encodeWavPcm16(L, R, AUDIO_SR);
}

/**
 * @section run | 渲染 + 导出 + 写盘
 * @returns {{ ok, outDir, files: string[], summary }}
 */
export function runEngineExport({ file, registry, options = {}, outDir }) {
  if (!file || typeof file !== "object") throw new Error("缺少特效数据");
  const project = compileFile(file, registry);
  if (!project.layers?.length) throw new Error("特效里没有可渲染的图层");
  const render = renderClip(project, registry);
  let audio = null;
  if (options.audio !== false) {
    try { audio = bakeClipAudio(render, project, registry); } catch { audio = null; }
  }
  const result = buildEngineExport({ render, project, file, hasAudio: Boolean(audio), options });

  const root = path.resolve(outDir);
  fs.mkdirSync(root, { recursive: true });
  const wavBuf = audio ? encodeTrimmedWav(audio, result.summary.trimStartSec || 0) : null;
  const written = [];
  for (const f of result.files) {
    const full = path.resolve(root, f.path);
    if (!isInside(root, full)) throw new Error(`非法导出路径：${f.path}`);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    if (f.kind === "image") fs.writeFileSync(full, encodePngRgba(f.width, f.height, f.rgba));
    else if (f.kind === "text") fs.writeFileSync(full, f.text, "utf8");
    else if (f.kind === "audio") { if (!wavBuf) continue; fs.writeFileSync(full, wavBuf); }
    else continue;
    written.push(f.path);
  }
  return { ok: true, outDir: root, files: written, summary: result.summary };
}
