#!/usr/bin/env node
/**
 * PixelPipeline: export .vfx.json effects to game engines (2D).
 *
 *   node vfx-studio/sdk/cli/engine-export.mjs <file.vfx.json|dir> <outDir> [options]
 *
 *   --target generic,roblox,unity,godot | all   (default: all)
 *   --layers auto|merged|split                  前后层：自动 / 合并 / 分开
 *   --anchor auto|head|centroid|none            对齐：飞行类默认跟随弹头
 *   --trim center|none                          去掉四周空白（以中心为准）
 *   --scale N                                   通用 / Unity / Godot 的最近邻放大倍数
 *   --max-frames N                              通用 / Unity / Godot 最多保留几帧
 *   --padding N                                 帧之间的空隙（像素）
 *   --keep-empty-frames                         不去掉开头 / 结尾的空帧（默认去掉，循环特效不去）
 *   --roblox-layout auto|2x2|4x4|8x8|custom     custom = Roblox 自定义格子（FlipbookSizeX/Y）
 *   --roblox-max-scale 8                        Roblox 最近邻放大倍数上限
 *   --roblox-max-texture 1024
 *   --pixels-per-stud 6
 *   --ppu 32                                    Unity Pixels Per Unit
 *   --godot-dir res://pixel_vfx
 *   --name NAME                                 导出名（单个文件时；默认用 .vfx.json 的文件名）
 *   --no-audio
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadStudioRegistry, runEngineExport } from "../export/node-export.mjs";
import { ENGINE_TARGETS } from "../export/engine-export.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECTS_DIR = path.resolve(HERE, "../../projects");

function parseFlags(list) {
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

function collect(p, out = []) {
  const st = fs.statSync(p);
  if (st.isFile()) { out.push(p); return out; }
  for (const ent of fs.readdirSync(p, { withFileTypes: true })) {
    if (ent.name.startsWith(".")) continue;
    const full = path.join(p, ent.name);
    if (ent.isDirectory()) collect(full, out);
    else if (ent.name.endsWith(".vfx.json")) out.push(full);
  }
  return out;
}

const { flags, rest } = parseFlags(process.argv.slice(2));
const [src, outDir] = rest;
if (!src || !outDir) {
  console.error("用法: node vfx-studio/sdk/cli/engine-export.mjs <file.vfx.json|目录> <输出目录> [--target all] [--scale 2] ...");
  process.exit(1);
}

const targets = !flags.target || flags.target === "all" ? ENGINE_TARGETS : String(flags.target).split(",").map(s => s.trim());
const options = {
  targets,
  layers: flags.layers || "auto",
  anchor: flags.anchor || "auto",
  trim: flags.trim || "center",
  scale: flags.scale ? Number(flags.scale) : 1,
  maxFrames: flags["max-frames"] ? Number(flags["max-frames"]) : 0,
  padding: flags.padding !== undefined ? Number(flags.padding) : 2,
  trimFrames: !flags["keep-empty-frames"],
  audio: !flags["no-audio"],
  roblox: {
    layout: flags["roblox-layout"] || "auto",
    maxTexture: flags["roblox-max-texture"] ? Number(flags["roblox-max-texture"]) : 1024,
    maxScale: flags["roblox-max-scale"] ? Number(flags["roblox-max-scale"]) : 8,
    pixelsPerStud: flags["pixels-per-stud"] ? Number(flags["pixels-per-stud"]) : 6
  },
  unity: { pixelsPerUnit: flags.ppu ? Number(flags.ppu) : 32 },
  godot: { resDir: flags["godot-dir"] || "res://pixel_vfx" }
};

const registry = await loadStudioRegistry(PROJECTS_DIR);
const files = collect(path.resolve(src)).filter(f => f.endsWith(".json"));
const report = [];
let failed = 0;
for (const f of files) {
  try {
    const file = JSON.parse(fs.readFileSync(f, "utf8"));
    const dest = files.length > 1 ? path.join(outDir, path.basename(f).replace(/\.vfx\.json$|\.json$/, "")) : outDir;
    const exportName = String(flags.name && files.length === 1 ? flags.name : path.basename(f).replace(/\.vfx\.json$|\.json$/, ""));
    const r = await runEngineExport({ file, registry, options: { ...options, exportName }, outDir: dest });
    report.push({ file: path.basename(f), outDir: r.outDir, files: r.files.length, summary: r.summary });
  } catch (e) {
    failed++;
    report.push({ file: path.basename(f), error: e.message });
  }
}
console.log(JSON.stringify({ ok: failed === 0, exported: report.filter(r => r.files).length, failed, report }, null, 2));
if (failed) process.exit(1);
