/**
 * VFX Studio Server:
 * - Static serving for /app and /sdk
 * - Freeform disk-backed Project Filesystem API locked to vfx-studio/projects/
 * - Built-in pixel templates API, node catalog preferences, & reserved POST /api/generate (501)
 */
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { validateVfxFile, dropRemovedMcParts } from "./sdk/core/vfx-file.js";
import { findFfmpegExecutable } from "./sdk/cli/doctor.mjs";
import { PIPELINE_MODES } from "./sdk/core/categories.js";
import { handlePixelPipelineApi } from "./pp-routes.mjs"; // PixelPipeline
import { studioRegistry } from "./ai/pp-sandbox/studio.mjs"; // PixelPipeline
import { letIn } from "./pp-own-page.mjs"; // PixelPipeline
import { writeNewFile, intoBin } from "./pp-files.mjs"; // PixelPipeline
// PixelPipeline: restarting from the page (pixel/lib/restart.mjs, shared with the pixel workbench; without that folder this server runs as it always did)
const ppLife = await import("../../pixel/lib/restart.mjs").then(m => m.createLife({ side: "vfx", root: path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..") }), () => null);
import {
  readAiConfig,
  saveAiConfig,
  testAiConnection,
  readGeneratedManifest,
  deleteGeneratedAsset,
  revertGeneratedAsset,
  getGeneratedModuleSource,
  activeModelLabel,
  generateVfxAsset
} from "./ai/generator.mjs";

const activeGenerateJobs = new Map();

const IS_WIN = process.platform === "win32";
const DIR = path.dirname(fileURLToPath(import.meta.url));
const PROJECTS_DIR = path.join(DIR, "projects");
const TEMPLATES_DIR = path.join(DIR, "sdk", "templates");
const PORT = Number(process.env.PORT || 4180);
const MAX_BODY_BYTES = 2 * 1024 * 1024;

function pathsEqual(a, b) {
  return IS_WIN ? a.toLowerCase() === b.toLowerCase() : a === b;
}

function isSubPath(parent, child) {
  const rel = path.relative(parent, child);
  return Boolean(rel) && !rel.startsWith("..") && !path.isAbsolute(rel);
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".wav": "audio/wav"
};

function ensureProjectsDir() {
  fs.mkdirSync(PROJECTS_DIR, { recursive: true });
}

// PixelPipeline: no AI-written module is imported into this process (ai/pp-sandbox/): the registry has their data, the helper process draws them
const buildServerRegistry = () => studioRegistry(PROJECTS_DIR);

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    let bytes = 0;
    const chunks = [];
    req.on("data", chunk => {
      bytes += chunk.length;
      if (bytes > maxBytes) {
        reject(Object.assign(new Error("Payload too large"), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const text = Buffer.concat(chunks).toString("utf8");
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(Object.assign(new Error("Invalid JSON body"), { status: 400 }));
      }
    });
    req.on("error", err => reject(err));
  });
}

function resolveFfmpegBin() {
  return findFfmpegExecutable() || "ffmpeg";
}

function encodeFramesToMp4({ frames, fps = 24, wavBase64 = "", transparent = true, outSize = 1024 }) {
  return new Promise((resolve, reject) => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "vfx-mp4-"));
    try {
      for (let i = 0; i < frames.length; i++) {
        const raw = String(frames[i] || "").replace(/^data:image\/png;base64,/, "");
        const fname = path.join(tmpDir, `f_${String(i).padStart(4, "0")}.png`);
        fs.writeFileSync(fname, Buffer.from(raw, "base64"));
      }
      const hasAudio = Boolean(wavBase64);
      const wavPath = path.join(tmpDir, "audio.wav");
      if (hasAudio) {
        const rawWav = String(wavBase64).replace(/^data:audio\/wav;base64,/, "");
        fs.writeFileSync(wavPath, Buffer.from(rawWav, "base64"));
      }
      const outPath = path.join(tmpDir, "out.mp4");
      const safeFps = Math.max(1, Math.min(60, Number(fps) || 24));
      const safeSize = Math.max(256, Math.min(2048, Math.round((Number(outSize) || 1024) / 2) * 2));
      const args = [
        "-y",
        "-framerate", String(safeFps),
        "-i", path.join(tmpDir, "f_%04d.png")
      ];
      if (hasAudio) args.push("-i", wavPath);

      args.push("-vf", `scale=${safeSize}:${safeSize}:flags=neighbor`);

      // hevc_videotoolbox alpha encoding is macOS-only; gracefully fall back to H.264 on Windows/Linux
      const useAlphaHevc = transparent && process.platform === "darwin";
      if (useAlphaHevc) {
        // High-res 1024x1024 HEVC with Alpha inside .mp4 (exact integer nearest-neighbor pixel upscale)
        args.push(
          "-c:v", "hevc_videotoolbox",
          "-alpha_quality", "1.0",
          "-allow_sw", "1",
          "-vtag", "hvc1",
          "-pix_fmt", "bgra",
          "-q:v", "92",
          "-movflags", "+faststart"
        );
      } else {
        args.push(
          "-c:v", "libx264",
          "-pix_fmt", "yuv420p",
          "-crf", "14",
          "-preset", "fast",
          "-movflags", "+faststart"
        );
      }
      if (hasAudio) args.push("-c:a", "aac", "-b:a", "192k", "-shortest");
      args.push(outPath);

      execFile(resolveFfmpegBin(), args, { timeout: 45000, windowsHide: true }, (err, _stdout, stderr) => {
        try {
          if (err) {
            reject(new Error(`ffmpeg 编码失败: ${stderr?.trim() || err.message}`));
            return;
          }
          const buf = fs.readFileSync(outPath);
          resolve({ buf, alphaFallback: transparent && !useAlphaHevc });
        } finally {
          fs.rmSync(tmpDir, { recursive: true, force: true });
        }
      });
    } catch (err) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      reject(err);
    }
  });
}

/**
 * Safely resolve a relative path inside PROJECTS_DIR.
 * Rejects absolute paths, path traversal (`..`), dotfiles, and null bytes.
 */
function resolveProjectPath(relInput, { requireVfxExt = false } = {}) {
  if (typeof relInput !== "string" || !relInput.trim()) {
    throw Object.assign(new Error("Path is required"), { status: 400 });
  }
  if (relInput.includes("\0") || path.isAbsolute(relInput) || relInput.startsWith("/") || relInput.startsWith("\\")) {
    throw Object.assign(new Error("Forbidden path"), { status: 403 });
  }
  const normalized = relInput.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  const segments = normalized.split("/").filter(Boolean);
  if (!segments.length || segments.some(s => s === "." || s === ".." || s.startsWith("."))) {
    throw Object.assign(new Error("Forbidden path traversal"), { status: 403 });
  }
  if (requireVfxExt && !normalized.endsWith(".vfx.json")) {
    throw Object.assign(new Error("Only .vfx.json files are permitted"), { status: 403 });
  }
  const full = path.resolve(PROJECTS_DIR, ...segments);
  if (!isSubPath(PROJECTS_DIR, full)) {
    throw Object.assign(new Error("Path escapes projects directory"), { status: 403 });
  }
  return { full, rel: segments.join("/"), segments };
}

function scanTree(dirPath, relPrefix = "") {
  if (!fs.existsSync(dirPath)) return [];
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  const folders = [];
  const files = [];
  for (const ent of entries) {
    if (ent.name.startsWith(".")) continue;
    const childFull = path.join(dirPath, ent.name);
    const childRel = relPrefix ? `${relPrefix}/${ent.name}` : ent.name;
    if (ent.isDirectory()) {
      folders.push({
        type: "folder",
        name: ent.name,
        path: childRel,
        children: scanTree(childFull, childRel)
      });
    } else if (ent.isFile() && ent.name.endsWith(".vfx.json")) {
      let meta = { name: ent.name.replace(/\.vfx\.json$/, ""), elements: [], subtype: "" };
      try {
        const parsed = JSON.parse(fs.readFileSync(childFull, "utf8"));
        meta = {
          id: parsed.id || "",
          name: parsed.name || meta.name,
          subtype: parsed.subtype || "",
          elements: Array.isArray(parsed.elements) ? parsed.elements : []
        };
      } catch {}
      const st = fs.statSync(childFull);
      files.push({
        type: "file",
        fileName: ent.name,
        name: meta.name,
        path: childRel,
        subtype: meta.subtype,
        elements: meta.elements,
        updatedAt: st.mtime.toISOString()
      });
    }
  }
  folders.sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
  files.sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
  return [...folders, ...files];
}

function listTemplates() {
  if (!fs.existsSync(TEMPLATES_DIR)) return [];
  const out = [];
  for (const fname of fs.readdirSync(TEMPLATES_DIR)) {
    if (!fname.endsWith(".vfx.json")) continue;
    try {
      const data = JSON.parse(fs.readFileSync(path.join(TEMPLATES_DIR, fname), "utf8"));
      if (data.pipeline && !PIPELINE_MODES.includes(data.pipeline)) continue;
      out.push({
        id: fname.replace(/\.vfx\.json$/, ""),
        fileName: fname,
        name: data.name,
        subtype: data.subtype || "",
        elements: data.elements || [],
        data
      });
    } catch {}
  }
  out.sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
  return out;
}

function atomicWriteJson(fullPath, obj) {
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  const tmp = `${fullPath}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), "utf8");
  try {
    fs.renameSync(tmp, fullPath);
  } catch (err) {
    if (IS_WIN && (err?.code === "EPERM" || err?.code === "EACCES" || err?.code === "EEXIST")) {
      fs.copyFileSync(tmp, fullPath);
      try { fs.unlinkSync(tmp); } catch {}
    } else {
      throw err;
    }
  }
}

async function handleApi(req, res, urlObj) {
  const pathname = urlObj.pathname;
  const method = req.method || "GET";

  try {
    // PixelPipeline: engine export + helpers
    if (pathname.startsWith("/api/pp/") && await handlePixelPipelineApi({ req, res, pathname, method, readJsonBody, sendJson, projectsDir: PROJECTS_DIR, buildServerRegistry, encodeFramesToMp4 })) return;

    if (pathname === "/api/fs/tree" && method === "GET") {
      ensureProjectsDir();
      return sendJson(res, 200, { ok: true, entries: scanTree(PROJECTS_DIR) });
    }

    if (pathname === "/api/fs/file" && method === "GET") {
      const rel = urlObj.searchParams.get("path") || "";
      const { full, rel: cleanRel } = resolveProjectPath(rel, { requireVfxExt: true });
      if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
        return sendJson(res, 404, { ok: false, error: "File not found" });
      }
      const data = JSON.parse(fs.readFileSync(full, "utf8"));
      return sendJson(res, 200, { ok: true, path: cleanRel, data });
    }

    if (pathname === "/api/fs/file" && method === "PUT") {
      const rel = urlObj.searchParams.get("path") || "";
      const { full, rel: cleanRel } = resolveProjectPath(rel, { requireVfxExt: true });
      const body = await readJsonBody(req);
      const fileObj = body?.data && body.data.format ? body.data : body;
      dropRemovedMcParts(fileObj); // PixelPipeline: Minecraft 3D nodes were removed
      const check = validateVfxFile(fileObj);
      if (!check.ok) {
        return sendJson(res, 400, { ok: false, error: "Validation failed", errors: check.errors });
      }
      fileObj.meta = {
        ...(fileObj.meta || {}),
        updatedAt: new Date().toISOString()
      };
      // PixelPipeline: ?new=1 = a new file; a name that is there already gets a number, nothing is written over
      if (urlObj.searchParams.has("new")) return sendJson(res, 200, { ok: true, ...writeNewFile(PROJECTS_DIR, cleanRel, fileObj) });
      atomicWriteJson(full, fileObj);
      return sendJson(res, 200, { ok: true, path: cleanRel, updatedAt: fileObj.meta.updatedAt });
    }

    if (pathname === "/api/fs/mkdir" && method === "POST") {
      const body = await readJsonBody(req);
      const { full, rel: cleanRel } = resolveProjectPath(body?.path || "");
      fs.mkdirSync(full, { recursive: true });
      return sendJson(res, 200, { ok: true, path: cleanRel });
    }

    if (pathname === "/api/fs/move" && method === "POST") {
      const body = await readJsonBody(req);
      const src = resolveProjectPath(body?.from || "");
      const dst = resolveProjectPath(body?.to || "");
      if (!fs.existsSync(src.full)) {
        return sendJson(res, 404, { ok: false, error: "它已经不在了，刷新一下" }); // PixelPipeline: 中文
      }
      if (fs.existsSync(dst.full) && !pathsEqual(src.full, dst.full)) {
        return sendJson(res, 409, { ok: false, error: `那里已经有「${path.basename(dst.full).replace(/\.vfx\.json$/, "")}」了，换个名字` }); // PixelPipeline: 中文
      }
      const isFile = fs.statSync(src.full).isFile();
      if (isFile && !dst.rel.endsWith(".vfx.json")) {
        return sendJson(res, 400, { ok: false, error: "Target file must end with .vfx.json" });
      }
      if (!isFile && (pathsEqual(dst.full, src.full) || isSubPath(src.full, dst.full))) {
        return sendJson(res, 400, { ok: false, error: "文件夹不能挪进自己里面" }); // PixelPipeline: 中文
      }
      fs.mkdirSync(path.dirname(dst.full), { recursive: true });
      fs.renameSync(src.full, dst.full);
      return sendJson(res, 200, { ok: true, from: src.rel, to: dst.rel });
    }

    if (pathname === "/api/fs/entry" && method === "DELETE") {
      const rel = urlObj.searchParams.get("path") || "";
      const { full, rel: cleanRel } = resolveProjectPath(rel);
      if (!fs.existsSync(full)) {
        return sendJson(res, 404, { ok: false, error: "它已经不在了，刷新一下" }); // PixelPipeline: 中文
      }
      // PixelPipeline: into the bin instead of fs.rmSync, so that it can be taken back
      return sendJson(res, 200, { ok: true, deleted: cleanRel, bin: intoBin(PROJECTS_DIR, cleanRel).id });
    }

    if (pathname === "/api/templates" && method === "GET") {
      return sendJson(res, 200, { ok: true, templates: listTemplates() });
    }

    if (pathname === "/api/catalog" && method === "GET") {
      const catPath = path.join(PROJECTS_DIR, ".catalog.json");
      let data = { hidden: [], customPalettes: [] };
      if (fs.existsSync(catPath)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(catPath, "utf8"));
          if (Array.isArray(parsed?.hidden)) data.hidden = parsed.hidden;
          if (Array.isArray(parsed?.customPalettes)) data.customPalettes = parsed.customPalettes;
        } catch {}
      }
      return sendJson(res, 200, { ok: true, catalog: data });
    }

    if (pathname === "/api/catalog" && method === "PUT") {
      const body = await readJsonBody(req);
      const catPath = path.join(PROJECTS_DIR, ".catalog.json");
      let prev = { hidden: [], customPalettes: [] };
      if (fs.existsSync(catPath)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(catPath, "utf8"));
          if (Array.isArray(parsed?.hidden)) prev.hidden = parsed.hidden;
          if (Array.isArray(parsed?.customPalettes)) prev.customPalettes = parsed.customPalettes;
        } catch {}
      }
      const hidden = Array.isArray(body?.hidden)
        ? [...new Set(body.hidden.filter(x => typeof x === "string"))]
        : prev.hidden;
      const customPalettes = Array.isArray(body?.customPalettes)
        ? body.customPalettes.filter(p => p && typeof p.id === "string" && typeof p.name === "string" && Array.isArray(p.colors) && p.colors.length === 7)
        : prev.customPalettes;
      const next = { hidden, customPalettes };
      atomicWriteJson(catPath, next);
      return sendJson(res, 200, { ok: true, catalog: next });
    }

    if (pathname === "/api/shapes" && method === "GET") {
      const shapesPath = path.join(PROJECTS_DIR, ".custom-shapes.json");
      let shapes = [];
      if (fs.existsSync(shapesPath)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(shapesPath, "utf8"));
          if (Array.isArray(parsed?.shapes)) shapes = parsed.shapes;
        } catch {}
      }
      return sendJson(res, 200, { ok: true, shapes });
    }

    if (pathname === "/api/shapes" && method === "POST") {
      const body = await readJsonBody(req);
      const shape = body?.shape || body;
      if (!shape || typeof shape.name !== "string" || !shape.name.trim() || !Array.isArray(shape.curves)) {
        return sendJson(res, 400, { ok: false, error: "Invalid shape payload (requires name and curves array)" });
      }
      const shapesPath = path.join(PROJECTS_DIR, ".custom-shapes.json");
      let shapes = [];
      if (fs.existsSync(shapesPath)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(shapesPath, "utf8"));
          if (Array.isArray(parsed?.shapes)) shapes = parsed.shapes;
        } catch {}
      }
      const id = shape.id && typeof shape.id === "string" ? shape.id : `shape_${Date.now().toString(36)}`;
      const entry = {
        id,
        name: shape.name.trim(),
        fps: shape.fps || 24,
        frameCount: shape.frameCount || 24,
        curves: shape.curves,
        updatedAt: new Date().toISOString()
      };
      const idx = shapes.findIndex(s => s.id === id);
      if (idx >= 0) shapes[idx] = entry;
      else shapes.unshift(entry);
      atomicWriteJson(shapesPath, { shapes });
      return sendJson(res, 200, { ok: true, shape: entry, shapes });
    }

    if (pathname === "/api/shapes" && method === "DELETE") {
      const id = urlObj.searchParams.get("id") || "";
      const shapesPath = path.join(PROJECTS_DIR, ".custom-shapes.json");
      let shapes = [];
      if (fs.existsSync(shapesPath)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(shapesPath, "utf8"));
          if (Array.isArray(parsed?.shapes)) shapes = parsed.shapes;
        } catch {}
      }
      shapes = shapes.filter(s => s.id !== id);
      atomicWriteJson(shapesPath, { shapes });
      return sendJson(res, 200, { ok: true, shapes });
    }

    if (pathname === "/api/shapes/sketch-request" && method === "POST") {
      const body = await readJsonBody(req);
      const name = (body?.name || "未命名形态").trim();
      const curves = Array.isArray(body?.curves) ? body.curves : [];
      const reqDir = path.join(PROJECTS_DIR, ".sketch-requests");
      fs.mkdirSync(reqDir, { recursive: true });
      const safe = name.replace(/[\\/:*?"<>|\s]+/g, "_");
      const fname = `${safe}_${Date.now().toString(36)}.json`;
      const fullPath = path.join(reqDir, fname);
      const payload = {
        format: "vfx-sketch-request/1",
        name,
        fps: body?.fps || 24,
        frameCount: body?.frameCount || 24,
        curves,
        createdAt: new Date().toISOString()
      };
      atomicWriteJson(fullPath, payload);
      return sendJson(res, 200, {
        ok: true,
        relPath: `vfx-studio/projects/.sketch-requests/${fname}`,
        payload
      });
    }

    if (pathname === "/api/ai/config" && method === "GET") {
      const cfg = readAiConfig();
      return sendJson(res, 200, {
        ok: true,
        config: {
          ...cfg,
          hasApiKey: Boolean(cfg.apiKey),
          apiKey: cfg.apiKey ? "••••••••" : "",
          hasAnthropicApiKey: Boolean(cfg.anthropicApiKey),
          anthropicApiKey: cfg.anthropicApiKey ? "••••••••" : ""
        }
      });
    }

    if (pathname === "/api/ai/config" && method === "PUT") {
      const body = await readJsonBody(req);
      const patch = { ...body };
      if (patch.apiKey === "••••••••") delete patch.apiKey;
      if (patch.anthropicApiKey === "••••••••") delete patch.anthropicApiKey;
      const saved = saveAiConfig(patch);
      return sendJson(res, 200, {
        ok: true,
        config: {
          ...saved,
          hasApiKey: Boolean(saved.apiKey),
          apiKey: saved.apiKey ? "••••••••" : "",
          hasAnthropicApiKey: Boolean(saved.anthropicApiKey),
          anthropicApiKey: saved.anthropicApiKey ? "••••••••" : ""
        }
      });
    }

    if (pathname === "/api/ai/test" && method === "POST") {
      const body = await readJsonBody(req);
      const result = await testAiConnection(body || {});
      return sendJson(res, 200, result);
    }

    if (pathname === "/api/generated/manifest" && method === "GET") {
      return sendJson(res, 200, { ok: true, ...readGeneratedManifest() });
    }

    if (pathname === "/api/generated/module" && method === "GET") {
      const kind = urlObj.searchParams.get("kind") || "";
      const id = urlObj.searchParams.get("id") || "";
      const src = getGeneratedModuleSource(kind, id);
      if (!src) return sendJson(res, 404, { ok: false, error: "Generated module not found" });
      // PixelPipeline: to read, not to run: no browser takes this as a script (it is drawn in the helper process, ai/pp-sandbox/)
      res.writeHead(200, {
        "Content-Type": "text/plain; charset=utf-8",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "Cache-Control": "no-store"
      });
      res.end(src);
      return;
    }

    if (pathname === "/api/generated/entry" && method === "DELETE") {
      const kind = urlObj.searchParams.get("kind") || "";
      const id = urlObj.searchParams.get("id") || "";
      const manifest = deleteGeneratedAsset(kind, id);
      return sendJson(res, 200, { ok: true, ...manifest });
    }

    if (pathname === "/api/generated/revert" && method === "POST") {
      const body = await readJsonBody(req);
      const kind = body?.kind || "";
      const id = body?.id || "";
      const result = revertGeneratedAsset(kind, id);
      return sendJson(res, 200, result);
    }

    if (pathname === "/api/export/mp4" && method === "POST") {
      const body = await readJsonBody(req, 32 * 1024 * 1024);
      const frames = Array.isArray(body?.frames) ? body.frames : [];
      if (!frames.length) return sendJson(res, 400, { ok: false, error: "缺少导出帧序列" });
      const { buf: mp4Buf, alphaFallback } = await encodeFramesToMp4({
        frames,
        fps: body?.fps || 24,
        wavBase64: body?.wavBase64 || "",
        transparent: body?.transparent !== false,
        outSize: body?.outSize || 1024
      });
      res.writeHead(200, {
        "Content-Type": "video/mp4",
        "Content-Length": mp4Buf.length,
        "X-Vfx-Alpha-Fallback": alphaFallback ? "1" : "0",
        "Cache-Control": "no-store"
      });
      res.end(mp4Buf);
      return;
    }

    if (pathname === "/api/generate/handoff" && method === "POST") {
      const body = await readJsonBody(req);
      const jobId = String(body?.jobId || "").trim();
      const job = jobId ? activeGenerateJobs.get(jobId) : null;
      if (!job) {
        return sendJson(res, 404, { ok: false, error: "当前没有进行中的生成任务" });
      }
      try { job.handoffCtrl.abort(); } catch {}
      return sendJson(res, 200, { ok: true, jobId });
    }

    if (pathname === "/api/generate" && method === "POST") {
      const body = await readJsonBody(req);
      const prompt = (body?.prompt || "").trim();
      const targetKind = body?.targetKind || "body";
      const mode = body?.mode === "deep" ? "deep" : "fast";
      const customAudio = Boolean(body?.customAudio);
      const editAsset = body?.editAsset || null;
      const sketchContext = body?.sketchContext || null;
      const regenerateWithSketch = Boolean(body?.regenerateWithSketch);
      const resumeThinking = typeof body?.resumeThinking === "string" ? body.resumeThinking : "";
      const resumeCode = typeof body?.resumeCode === "string" ? body.resumeCode : "";
      if (!prompt && !sketchContext?.curves?.length) {
        return sendJson(res, 400, { ok: false, error: "请输入特效描述提示词或绘制曲线" });
      }
      const wantsNdjson = String(req.headers.accept || "").includes("application/x-ndjson");
      const writeNdjson = obj => {
        if (!res.writableEnded && !res.destroyed) {
          res.write(`${JSON.stringify(obj)}\n`);
        }
      };

      res.writeHead(200, {
        "Content-Type": wantsNdjson ? "application/x-ndjson; charset=utf-8" : "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Accel-Buffering": "no"
      });
      if (!wantsNdjson) res.write(" ");
      const jobId = `gen_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      const reqAbort = new AbortController();
      const handoffCtrl = new AbortController();
      activeGenerateJobs.set(jobId, { handoffCtrl, abortCtrl: reqAbort, createdAt: Date.now() });
      if (wantsNdjson) {
        let modelLabel = "";
        try { modelLabel = activeModelLabel(readAiConfig(), mode); } catch {}
        writeNdjson({ type: "meta", jobId, mode, targetKind, model: modelLabel });
      }
      const hb = setInterval(() => {
        if (res.writableEnded || res.destroyed) return;
        if (wantsNdjson) writeNdjson({ type: "ping" });
        else res.write(" ");
      }, 10000);
      res.on("close", () => {
        clearInterval(hb);
        activeGenerateJobs.delete(jobId);
        if (!res.writableEnded) reqAbort.abort();
      });
      try {
        const result = await generateVfxAsset({
          targetKind,
          prompt: prompt || sketchContext?.name || "自定义曲线特效主体",
          mode,
          customAudio,
          editAsset,
          sketchContext,
          regenerateWithSketch,
          resumeThinking,
          resumeCode,
          signal: reqAbort.signal,
          handoffSignal: handoffCtrl.signal,
          onProgress: wantsNdjson ? ev => writeNdjson({ type: "progress", ...ev }) : null
        });
        if (!res.writableEnded && !res.destroyed) {
          if (wantsNdjson) {
            writeNdjson({ type: "result", data: result });
            res.end();
          } else {
            res.end(JSON.stringify(result));
          }
        }
      } catch (genErr) {
        if (!res.writableEnded && !res.destroyed) {
          const errObj = { ok: false, error: genErr?.message || "生成服务内部错误" };
          if (wantsNdjson) {
            writeNdjson({ type: "result", data: errObj });
            res.end();
          } else {
            res.end(JSON.stringify(errObj));
          }
        }
      } finally {
        clearInterval(hb);
        activeGenerateJobs.delete(jobId);
      }
      return;
    }

    return sendJson(res, 404, { ok: false, error: "API route not found" });
  } catch (err) {
    if (res.headersSent) {
      if (!res.writableEnded && !res.destroyed) {
        res.end(JSON.stringify({ ok: false, error: err.message || "Internal server error" }));
      }
      return;
    }
    return sendJson(res, err.status || 500, { ok: false, error: err.message || "Internal server error" });
  }
}

/**
 * PixelPipeline: the page runs the scripts of app/, sdk/ and pp-shared/ and no others: none out of a text (names that an AI gave its things are written into the page),
 * none from data: or blob:, none from projects/ or /api/. It talks to this server and to the pixel workbench on this computer.
 */
const ppPolicy = host => { const me = `http://${host}`, code = ["app", "sdk", "pp-shared"].map(d => `${me}/${d}/`).join(" "); return `default-src 'self'; script-src ${code}; worker-src ${code}; connect-src 'self' http://127.0.0.1:* http://localhost:*; img-src 'self' data: blob:; media-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'self'`; };

/** PixelPipeline: by the name that is on the disk (Windows also knows .ai-config.json as AI-CON~1.JSO) */
const ppHidden = full => path.relative(fs.realpathSync.native(DIR), fs.realpathSync.native(full)).split(/[\\/]/).some(part => part.startsWith(".") && part !== "..");

export function createStudioServer() {
  ensureProjectsDir();
  const server = http.createServer((req, res) => {
    // PixelPipeline: only this page and programs on this computer, for every address; what can't be read isn't answered (it used to end the server)
    let urlObj, reqPath;
    try { urlObj = new URL(req.url || "/", "http://127.0.0.1"); reqPath = decodeURIComponent(urlObj.pathname); } catch { res.writeHead(400); res.end(); return; }
    if (!letIn(req, res, reqPath)) return;

    // PixelPipeline: started when, is there newer code, start again
    if (ppLife) {
      if (!ppLife.enter(req, res, reqPath)) return;
      if (reqPath === "/api/pp/info") return sendJson(res, 200, { ok: true, app: "pixelpipeline", life: ppLife.info() });
      if (reqPath === "/api/pp/restart") return ppLife.restart(req, res);
      if (reqPath === "/api/pp/page-settings") return void import("../../pixel/lib/page-settings.mjs").then(m => m.handlePageSettings(req, res, path.join(PROJECTS_DIR, ".page-settings.json"), urlObj.searchParams.has("take"))).catch(err => sendJson(res, 500, { ok: false, error: err.message }));
      const shared = /^\/pp-shared\/(life\.js|fx-play\.js|first\.js|take\.html|icon-vfx\.png)$/.exec(reqPath), sharedFile = shared && path.resolve(DIR, "../../pixel/shared", shared[1]);
      if (shared && fs.existsSync(sharedFile)) { res.writeHead(200, { "Content-Type": MIME[path.extname(sharedFile)] || "application/octet-stream", "Cache-Control": "no-store" }); return void fs.createReadStream(sharedFile).pipe(res); }
    }
    if (reqPath.startsWith("/api/")) {
      handleApi(req, res, urlObj);
      return;
    }

    if (reqPath === "/" || reqPath === "/app") {
      res.writeHead(302, { Location: "/app/" });
      res.end();
      return;
    }
    let rel = reqPath.replace(/^\/+/, "");
    if (rel.endsWith("/")) rel += "index.html";
    const full = path.resolve(DIR, rel);
    // PixelPipeline: nothing hidden (projects/.ai-config.json has the key in it, projects/.generated the AI's code)
    if (!isSubPath(DIR, full) || !fs.existsSync(full) || fs.statSync(full).isDirectory() || ppHidden(full)) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }
    res.writeHead(200, {
      "Content-Type": MIME[path.extname(full).toLowerCase()] || "application/octet-stream",
      "Content-Security-Policy": ppPolicy(req.headers.host), // PixelPipeline
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store"
    });
    fs.createReadStream(full).pipe(res);
  });
  // Disable Node's default 5-minute requestTimeout so long AI generations never drop sockets mid-flight
  server.requestTimeout = 0;
  server.headersTimeout = 65000;
  server.keepAliveTimeout = 65000;
  return server;
}

export function buildPortCandidates(preferredPort = PORT) {
  const p = Number(preferredPort) || 4180;
  const raw = [p, p + 1, p + 2, 14180, 14181, 14182, 18080, 18081, 24180, 0];
  const seen = new Set();
  const out = [];
  for (const cand of raw) {
    if (cand !== 0 && (cand < 1024 || cand > 65535)) continue;
    if (seen.has(cand)) continue;
    seen.add(cand);
    out.push(cand);
  }
  return out;
}

export function listenWithFallback(server, preferredPort = PORT, host = "127.0.0.1") {
  const candidates = buildPortCandidates(preferredPort);
  return new Promise((resolve, reject) => {
    let idx = 0;
    let firstErr = null;

    const tryNext = () => {
      const port = candidates[idx];
      const onError = err => {
        server.off("listening", onListening);
        if (!firstErr) firstErr = { port, code: err?.code || "ERR", message: err?.message || String(err) };
        const retryable = err?.code === "EACCES" || err?.code === "EADDRINUSE";
        if (retryable && idx + 1 < candidates.length) {
          idx += 1;
          tryNext();
          return;
        }
        reject(err);
      };
      const onListening = () => {
        server.off("error", onError);
        const addr = server.address();
        const actualPort = typeof addr === "object" && addr ? addr.port : port;
        resolve({ port: actualPort, preferredPort, fallbackFrom: firstErr });
      };
      server.once("error", onError);
      server.once("listening", onListening);
      server.listen(port, host);
    };

    tryNext();
  });
}

const isMain = Boolean(process.argv[1]) && pathsEqual(path.resolve(process.argv[1]), fileURLToPath(import.meta.url));
if (isMain) {
  const server = createStudioServer();
  listenWithFallback(server, PORT, "127.0.0.1").then(({ port: actualPort, preferredPort, fallbackFrom }) => {
    if (fallbackFrom && actualPort !== preferredPort) {
      const reason = fallbackFrom.code === "EACCES"
        ? "被系统保留 (EACCES，常见于 Windows WSL2/Hyper-V/Docker 排除端口段)"
        : `已被占用 (${fallbackFrom.code})`;
      console.warn(`[VFX Studio] 端口 ${preferredPort} ${reason}，已自动切换至可用端口 ${actualPort}`);
    }
    console.log(`VFX Studio running at http://127.0.0.1:${actualPort}/app/`);
  }).catch(err => {
    console.error(`[VFX Studio] 启动失败 (${err?.code || "ERR"}): ${err?.message || err}`);
    console.error("可尝试手动指定高位端口，例如 PowerShell: $env:PORT=14180; npm start");
    process.exit(1);
  });
}
