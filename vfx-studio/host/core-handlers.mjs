/**
 * Runtime-Agnostic Studio Host Core Handlers.
 * Shared cleanly by `server.mjs` (Web HTTP mode) and `electron/main.ts` (Desktop IPC mode).
 * Zero dependency on `node:http` req/res objects.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { pathToFileURL } from "node:url";
import { validateVfxFile } from "../sdk/core/vfx-file.js";
import { findFfmpegExecutable } from "../sdk/cli/doctor.mjs";
import { PIPELINE_MODES } from "../sdk/core/categories.js";
import { createRegistry } from "../sdk/assets/registry.js";
import { exportVfxToMc3d } from "../sdk/mc3d/exporter.js";
import {
  readAiConfig,
  saveAiConfig,
  testAiConnection,
  readClaudeDirectChannel,
  readGeneratedManifest,
  deleteGeneratedAsset,
  revertGeneratedAsset,
  getGeneratedModuleSource,
  activeModelLabel,
  generateVfxAsset,
  splitGeneratedBodyAsset
} from "../ai/generator.mjs";
import { createCardStore } from "../ai/card-store.mjs";
import { adaptPixelfxSkill } from "../ai/adapters/pixelfx-adapter.mjs";
import { detectEarshotCapabilities, fitAudioSampleToRecipe, checkAudioMixQuality } from "../ai/earshot-bridge.mjs";

const IS_WIN = process.platform === "win32";

export function pathsEqual(a, b) {
  return IS_WIN ? a.toLowerCase() === b.toLowerCase() : a === b;
}

export function isSubPath(parent, child) {
  const rel = path.relative(parent, child);
  return Boolean(rel) && !rel.startsWith("..") && !path.isAbsolute(rel);
}

export function createStudioHostHandlers({ studioDir, projectsDir, templatesDir }) {
  const activeGenerateJobs = new Map();
  const cardStore = createCardStore({ userCardsDir: path.join(projectsDir, ".cards") });

  function ensureProjectsDir() {
    fs.mkdirSync(projectsDir, { recursive: true });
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
    const full = path.resolve(projectsDir, ...segments);
    if (!isSubPath(projectsDir, full)) {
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
        let meta = { name: ent.name.replace(/\.vfx\.json$/, ""), elements: [], subtype: "", pipeline: "pixel" };
        try {
          const parsed = JSON.parse(fs.readFileSync(childFull, "utf8"));
          meta = {
            id: parsed.id || "",
            name: parsed.name || meta.name,
            subtype: parsed.subtype || "",
            pipeline: parsed.pipeline || "pixel",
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
          pipeline: meta.pipeline,
          elements: meta.elements,
          updatedAt: st.mtime.toISOString()
        });
      }
    }
    folders.sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
    files.sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
    return [...folders, ...files];
  }

  function readCustomPalettesFromDisk() {
    const catPath = path.join(projectsDir, ".catalog.json");
    if (!fs.existsSync(catPath)) return [];
    try {
      const parsed = JSON.parse(fs.readFileSync(catPath, "utf8"));
      return Array.isArray(parsed?.customPalettes) ? parsed.customPalettes : [];
    } catch {
      return [];
    }
  }

  async function buildServerRegistry() {
    const customPalettes = readCustomPalettesFromDisk();
    const extraAssets = [];
    const manifest = readGeneratedManifest();
    const genRoot = path.join(projectsDir, ".generated");
    for (const item of manifest.assets || []) {
      if (!item?.kind || !item?.id) continue;
      const modPath = path.join(genRoot, item.kind, `${item.id}.js`);
      if (!isSubPath(genRoot, modPath) || !fs.existsSync(modPath)) continue;
      try {
        const mtime = fs.statSync(modPath).mtimeMs;
        const mod = await import(`${pathToFileURL(modPath).href}?v=${Math.round(mtime)}`);
        if (mod?.default && typeof mod.default === "object") {
          extraAssets.push({ ...mod.default, type: mod.default.type || item.kind, id: mod.default.id || item.id });
        }
      } catch {}
    }
    return createRegistry(customPalettes, extraAssets);
  }

  function sanitizeAiConfig(cfg) {
    let claudeDirect = null;
    try {
      const dc = readClaudeDirectChannel(cfg, "fast");
      if (dc) {
        claudeDirect = {
          kind: dc.kind,
          label: dc.label,
          endpoint: dc.anthropicBaseUrl || dc.baseUrl || ""
        };
      }
    } catch {}
    return {
      ...cfg,
      claudeDirect,
      hasApiKey: Boolean(cfg.apiKey),
      apiKey: cfg.apiKey ? "••••••••" : "",
      hasAnthropicApiKey: Boolean(cfg.anthropicApiKey),
      anthropicApiKey: cfg.anthropicApiKey ? "••••••••" : ""
    };
  }

  function getSettingsFilePath() {
    return path.join(projectsDir, ".studio-settings.json");
  }

  function readStudioSettings() {
    const defaultExportDir = path.join(projectsDir, "_exports");
    let raw = {};
    const p = getSettingsFilePath();
    if (fs.existsSync(p)) {
      try { raw = JSON.parse(fs.readFileSync(p, "utf8")) || {}; } catch {}
    }
    return {
      theme: raw.theme === "light" ? "light" : "dark",
      exportDir: typeof raw.exportDir === "string" && raw.exportDir.trim() ? raw.exportDir.trim() : defaultExportDir,
      alsoBrowserDownload: raw.alsoBrowserDownload !== false
    };
  }

  return {
    ensureProjectsDir,

    getTree() {
      ensureProjectsDir();
      return { ok: true, entries: scanTree(projectsDir) };
    },

    readFile(rel) {
      const { full, rel: cleanRel } = resolveProjectPath(rel, { requireVfxExt: true });
      if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
        throw Object.assign(new Error("File not found"), { status: 404 });
      }
      const data = JSON.parse(fs.readFileSync(full, "utf8"));
      return { ok: true, path: cleanRel, data };
    },

    writeFile(rel, body) {
      const { full, rel: cleanRel } = resolveProjectPath(rel, { requireVfxExt: true });
      const fileObj = body?.data && body.data.format ? body.data : body;
      const check = validateVfxFile(fileObj);
      if (!check.ok) {
        throw Object.assign(new Error("Validation failed"), { status: 400, errors: check.errors });
      }
      fileObj.meta = {
        ...(fileObj.meta || {}),
        updatedAt: new Date().toISOString()
      };
      atomicWriteJson(full, fileObj);
      return { ok: true, path: cleanRel, updatedAt: fileObj.meta.updatedAt };
    },

    mkdir(rel) {
      const { full, rel: cleanRel } = resolveProjectPath(rel || "");
      fs.mkdirSync(full, { recursive: true });
      return { ok: true, path: cleanRel };
    },

    moveEntry(from, to) {
      const src = resolveProjectPath(from || "");
      const dst = resolveProjectPath(to || "");
      if (!fs.existsSync(src.full)) {
        throw Object.assign(new Error("Source does not exist"), { status: 404 });
      }
      if (fs.existsSync(dst.full) && !pathsEqual(src.full, dst.full)) {
        throw Object.assign(new Error("Destination already exists"), { status: 409 });
      }
      const isFile = fs.statSync(src.full).isFile();
      if (isFile && !dst.rel.endsWith(".vfx.json")) {
        throw Object.assign(new Error("Target file must end with .vfx.json"), { status: 400 });
      }
      if (!isFile && (pathsEqual(dst.full, src.full) || isSubPath(src.full, dst.full))) {
        throw Object.assign(new Error("Cannot move folder into itself"), { status: 400 });
      }
      fs.mkdirSync(path.dirname(dst.full), { recursive: true });
      fs.renameSync(src.full, dst.full);
      return { ok: true, from: src.rel, to: dst.rel };
    },

    deleteEntry(rel) {
      const { full, rel: cleanRel } = resolveProjectPath(rel || "");
      if (!fs.existsSync(full)) {
        throw Object.assign(new Error("Entry not found"), { status: 404 });
      }
      fs.rmSync(full, { recursive: true, force: true });
      return { ok: true, deleted: cleanRel };
    },

    listTemplates() {
      if (!fs.existsSync(templatesDir)) return { ok: true, templates: [] };
      const out = [];
      for (const fname of fs.readdirSync(templatesDir)) {
        if (!fname.endsWith(".vfx.json")) continue;
        try {
          const data = JSON.parse(fs.readFileSync(path.join(templatesDir, fname), "utf8"));
          if (data.pipeline && !PIPELINE_MODES.includes(data.pipeline)) continue;
          out.push({
            id: fname.replace(/\.vfx\.json$/, ""),
            fileName: fname,
            name: data.name,
            subtype: data.subtype || "",
            pipeline: data.pipeline || "pixel",
            elements: data.elements || [],
            data
          });
        } catch {}
      }
      out.sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
      return { ok: true, templates: out };
    },

    getCatalog() {
      const catPath = path.join(projectsDir, ".catalog.json");
      let data = { hidden: [], customPalettes: [] };
      if (fs.existsSync(catPath)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(catPath, "utf8"));
          if (Array.isArray(parsed?.hidden)) data.hidden = parsed.hidden;
          if (Array.isArray(parsed?.customPalettes)) data.customPalettes = parsed.customPalettes;
        } catch {}
      }
      return { ok: true, catalog: data };
    },

    saveCatalog(body) {
      const catPath = path.join(projectsDir, ".catalog.json");
      const prev = this.getCatalog().catalog;
      const hidden = Array.isArray(body?.hidden)
        ? [...new Set(body.hidden.filter(x => typeof x === "string"))]
        : prev.hidden;
      const customPalettes = Array.isArray(body?.customPalettes)
        ? body.customPalettes.filter(p => p && typeof p.id === "string" && typeof p.name === "string" && Array.isArray(p.colors) && p.colors.length === 7)
        : prev.customPalettes;
      const next = { hidden, customPalettes };
      atomicWriteJson(catPath, next);
      return { ok: true, catalog: next };
    },

    getShapes() {
      const shapesPath = path.join(projectsDir, ".custom-shapes.json");
      let shapes = [];
      if (fs.existsSync(shapesPath)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(shapesPath, "utf8"));
          if (Array.isArray(parsed?.shapes)) shapes = parsed.shapes;
        } catch {}
      }
      return { ok: true, shapes };
    },

    saveShape(body) {
      const shape = body?.shape || body;
      if (!shape || typeof shape.name !== "string" || !shape.name.trim() || !Array.isArray(shape.curves)) {
        throw Object.assign(new Error("Invalid shape payload (requires name and curves array)"), { status: 400 });
      }
      const shapesPath = path.join(projectsDir, ".custom-shapes.json");
      const shapes = this.getShapes().shapes;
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
      return { ok: true, shape: entry, shapes };
    },

    deleteShape(id) {
      const shapesPath = path.join(projectsDir, ".custom-shapes.json");
      const shapes = this.getShapes().shapes.filter(s => s.id !== id);
      atomicWriteJson(shapesPath, { shapes });
      return { ok: true, shapes };
    },

    saveSketchRequest(body) {
      const name = (body?.name || "未命名形态").trim();
      const curves = Array.isArray(body?.curves) ? body.curves : [];
      const reqDir = path.join(projectsDir, ".sketch-requests");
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
      return {
        ok: true,
        relPath: `vfx-studio/projects/.sketch-requests/${fname}`,
        payload
      };
    },

    getSettings() {
      return { ok: true, settings: readStudioSettings() };
    },

    saveSettings(body) {
      const prev = readStudioSettings();
      const next = {
        theme: body?.theme === "light" ? "light" : (body?.theme === "dark" ? "dark" : prev.theme),
        exportDir: typeof body?.exportDir === "string" ? body.exportDir.trim() : prev.exportDir,
        alsoBrowserDownload: body?.alsoBrowserDownload !== undefined
          ? Boolean(body.alsoBrowserDownload)
          : prev.alsoBrowserDownload
      };
      atomicWriteJson(getSettingsFilePath(), next);
      return { ok: true, settings: next };
    },

    saveExportToDisk(body) {
      const settings = readStudioSettings();
      const rawName = String(body?.filename || "export.bin").trim();
      const safeFile = path.basename(rawName).replace(/[\\/:*?"<>|]+/g, "_") || "export.bin";
      const baseDir = path.resolve(
        typeof body?.exportDir === "string" && body.exportDir.trim() ? body.exportDir.trim() : settings.exportDir
      );
      const subdir = typeof body?.subdir === "string" ? body.subdir.replace(/[^a-zA-Z0-9_-]+/g, "_") : "";
      const targetDir = subdir ? path.join(baseDir, subdir) : baseDir;
      fs.mkdirSync(targetDir, { recursive: true });
      const outPath = path.join(targetDir, safeFile);
      const b64 = String(body?.base64 || "").replace(/^data:[^;]+;base64,/, "");
      fs.writeFileSync(outPath, Buffer.from(b64, "base64"));
      return { ok: true, savedPath: outPath, exportDir: targetDir };
    },

    getAiConfig() {
      return { ok: true, config: sanitizeAiConfig(readAiConfig()) };
    },

    saveAiConfig(body) {
      const patch = { ...(body || {}) };
      if (patch.apiKey === "••••••••") delete patch.apiKey;
      if (patch.anthropicApiKey === "••••••••") delete patch.anthropicApiKey;
      return { ok: true, config: sanitizeAiConfig(saveAiConfig(patch)) };
    },

    testAiConnection(body) {
      return testAiConnection(body || {});
    },

    getGeneratedManifest() {
      return { ok: true, ...readGeneratedManifest() };
    },

    getGeneratedModuleSource(kind, id) {
      return getGeneratedModuleSource(kind, id);
    },

    deleteGeneratedAsset(kind, id) {
      return { ok: true, ...deleteGeneratedAsset(kind, id) };
    },

    revertGeneratedAsset(kind, id) {
      return revertGeneratedAsset(kind, id);
    },

    encodeMp4({ frames, fps = 24, wavBase64 = "", transparent = true, outSize = 1024, outWidth = 0, outHeight = 0 }) {
      if (!Array.isArray(frames) || !frames.length) {
        return Promise.reject(Object.assign(new Error("缺少导出帧序列"), { status: 400 }));
      }
      return new Promise((resolve, reject) => {
        const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "vfx-mp4-"));
        try {
          for (let i = 0; i < frames.length; i++) {
            const raw = String(frames[i] || "").replace(/^data:image\/png;base64,/, "");
            fs.writeFileSync(path.join(tmpDir, `f_${String(i).padStart(4, "0")}.png`), Buffer.from(raw, "base64"));
          }
          const hasAudio = Boolean(wavBase64);
          const wavPath = path.join(tmpDir, "audio.wav");
          if (hasAudio) {
            fs.writeFileSync(wavPath, Buffer.from(String(wavBase64).replace(/^data:audio\/wav;base64,/, ""), "base64"));
          }
          const outPath = path.join(tmpDir, "out.mp4");
          const safeFps = Math.max(1, Math.min(60, Number(fps) || 24));
          const clampEvenOut = (v, fb) => Math.max(128, Math.min(2048, Math.round((Number(v) || fb) / 2) * 2));
          const fallbackSize = clampEvenOut(outSize, 1024);
          const safeW = Number(outWidth) > 0 ? clampEvenOut(outWidth, fallbackSize) : fallbackSize;
          const safeH = Number(outHeight) > 0 ? clampEvenOut(outHeight, fallbackSize) : fallbackSize;
          const args = ["-y", "-framerate", String(safeFps), "-i", path.join(tmpDir, "f_%04d.png")];
          if (hasAudio) args.push("-i", wavPath);
          args.push("-vf", `scale=${safeW}:${safeH}:flags=neighbor`);

          const useAlphaHevc = transparent && process.platform === "darwin";
          if (useAlphaHevc) {
            args.push(
              "-c:v", "hevc_videotoolbox", "-alpha_quality", "1.0", "-allow_sw", "1",
              "-vtag", "hvc1", "-pix_fmt", "bgra", "-q:v", "92", "-movflags", "+faststart"
            );
          } else {
            args.push("-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "14", "-preset", "fast", "-movflags", "+faststart");
          }
          if (hasAudio) args.push("-c:a", "aac", "-b:a", "192k", "-shortest");
          args.push(outPath);

          const bin = findFfmpegExecutable() || "ffmpeg";
          execFile(bin, args, { timeout: 45000, windowsHide: true }, (err, _stdout, stderr) => {
            try {
              if (err) {
                reject(new Error(`ffmpeg 编码失败: ${stderr?.trim() || err.message}`));
                return;
              }
              resolve({ buf: fs.readFileSync(outPath), alphaFallback: transparent && !useAlphaHevc });
            } finally {
              fs.rmSync(tmpDir, { recursive: true, force: true });
            }
          });
        } catch (err) {
          fs.rmSync(tmpDir, { recursive: true, force: true });
          reject(err);
        }
      });
    },

    async exportMc3d(body) {
      const fileObj = body?.file;
      if (!fileObj || typeof fileObj !== "object") {
        throw Object.assign(new Error("缺少待导出的特效工程数据"), { status: 400 });
      }
      const ns = String(body?.namespace || "pixvfx").toLowerCase().replace(/[^a-z0-9_]+/g, "_") || "pixvfx";
      const slug = String(body?.outSubdir || fileObj.id || fileObj.name || "mc3d_vfx")
        .toLowerCase()
        .replace(/[^a-z0-9_]+/g, "_")
        .replace(/^_+|_+$/g, "") || "mc3d_vfx";
      const exportsRoot = path.resolve(projectsDir, "_mc3d_exports");
      const outDir = path.resolve(exportsRoot, slug);
      if (!isSubPath(exportsRoot, outDir)) {
        throw Object.assign(new Error("非法导出路径"), { status: 400 });
      }
      const srvRegistry = await buildServerRegistry();
      const res3d = exportVfxToMc3d([fileObj], srvRegistry, { outDir, namespace: ns, includeManifests: true });
      const relOutDir = path.relative(studioDir, outDir).replace(/\\/g, "/");
      return {
        ok: res3d.ok,
        outDir: res3d.outDir,
        relOutDir,
        namespace: res3d.namespace,
        pkgName: res3d.pkgName,
        effects: res3d.effects.map(e => ({
          slug: e.slug,
          entityId: e.entityId,
          shaderKind: e.shaderKind,
          meshMode: e.meshMode,
          postName: e.postName,
          soundName: e.soundName
        })),
        validation: res3d.validation
      };
    },

    handoffGenerateJob(jobId) {
      const id = String(jobId || "").trim();
      const job = id ? activeGenerateJobs.get(id) : null;
      if (!job) throw Object.assign(new Error("当前没有进行中的生成任务"), { status: 404 });
      try { job.handoffCtrl.abort(); } catch {}
      return { ok: true, jobId: id };
    },

    listCards() {
      return { ok: true, cards: cardStore.listCards() };
    },

    getCard(id) {
      const card = cardStore.getCard(id);
      if (!card) throw Object.assign(new Error(`未找到参考卡: ${id}`), { status: 404 });
      return { ok: true, card };
    },

    saveCard(body) {
      return { ok: true, card: cardStore.saveCard(body) };
    },

    deleteCard(id) {
      return cardStore.deleteCard(id);
    },

    exportCardBundle(id) {
      return { ok: true, bundle: cardStore.exportCardBundle(id) };
    },

    importCardFromPackage(body) {
      const text = typeof body === "string"
        ? body
        : String(body?.text || body?.markdown || body?.code || "");
      const trimmed = text.trim();
      const isJsonBundle =
        (body && typeof body === "object" && (body.format === "vfx-card-bundle/1" || body.manifest || body.bundle)) ||
        (trimmed.startsWith("{") && trimmed.includes("\"manifest\""));

      if (!isJsonBundle && /\b(ctx\.|fillRect|strokeRect|getContext|requestAnimationFrame|gl_FragColor|THREE\.|PIXI\.|pixelfx)\b/i.test(trimmed)) {
        const card = adaptPixelfxSkill({
          name: typeof body === "object" ? body?.name || "" : "",
          code: trimmed,
          markdown: trimmed.startsWith("#") ? trimmed : "",
          cardStore
        });
        return { ok: true, detectedKind: "pixelfx", card };
      }
      const card = cardStore.importCardFromPackage(body);
      return { ok: true, detectedKind: isJsonBundle ? "bundle" : "markdown", card };
    },

    importPixelfxSample(body) {
      return { ok: true, card: adaptPixelfxSkill({ ...(body || {}), cardStore }) };
    },

    async splitGeneratedAsset(body) {
      const assetId = String(body?.assetId || "").trim();
      if (!assetId && !body?.sourceOverride) {
        throw Object.assign(new Error("请提供待拆件的生成资产 ID"), { status: 400 });
      }
      return splitGeneratedBodyAsset({
        assetId,
        baseName: body?.baseName || "",
        sourceOverride: body?.sourceOverride || "",
        customAudio: Boolean(body?.customAudio)
      });
    },

    getAudioCapabilities() {
      return { ok: true, ...detectEarshotCapabilities() };
    },

    async fitAudioSample(body) {
      return fitAudioSampleToRecipe(body || {});
    },

    checkAudioQuality(body) {
      return checkAudioMixQuality(body || {});
    },

    /**
     * @param {any} body
     * @param {{ onEvent?: ((ev: any) => void) | null, signal?: AbortSignal | null }} [opts]
     */
    createGenerateJob(body, { onEvent = null, signal = null } = {}) {
      const prompt = (body?.prompt || "").trim();
      const targetKind = body?.targetKind || "body";
      const mode = body?.mode === "deep" ? "deep" : "fast";
      const customAudio = Boolean(body?.customAudio);
      const rawFid = Number(body?.referenceFidelity);
      const referenceFidelity = Number.isFinite(rawFid) ? Math.max(0, Math.min(100, Math.round(rawFid))) : 70;
      const clampDim = (raw) => {
        const n = Number(raw);
        if (!Number.isFinite(n) || n <= 0) return 128;
        return Math.max(32, Math.min(512, Math.round(Math.round(n) / 2) * 2));
      };
      const stageSize = {
        width: clampDim(body?.stageSize?.width),
        height: clampDim(body?.stageSize?.height)
      };
      const editAsset = body?.editAsset || null;
      const sketchContext = body?.sketchContext || null;
      const regenerateWithSketch = Boolean(body?.regenerateWithSketch);
      const resumeThinking = typeof body?.resumeThinking === "string" ? body.resumeThinking : "";
      const resumeCode = typeof body?.resumeCode === "string" ? body.resumeCode : "";
      if (!prompt && !sketchContext?.curves?.length) {
        throw Object.assign(new Error("请输入特效描述提示词或绘制曲线"), { status: 400 });
      }

      const jobId = `gen_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      const abortCtrl = new AbortController();
      const handoffCtrl = new AbortController();
      if (signal) {
        if (signal.aborted) abortCtrl.abort();
        else signal.addEventListener("abort", () => abortCtrl.abort(), { once: true });
      }
      activeGenerateJobs.set(jobId, { handoffCtrl, abortCtrl, createdAt: Date.now() });

      let modelLabel = "";
      try { modelLabel = activeModelLabel(readAiConfig(), mode); } catch {}
      onEvent?.({ type: "meta", jobId, mode, targetKind, referenceFidelity, model: modelLabel });

      const promise = (async () => {
        try {
          const result = await generateVfxAsset({
            targetKind,
            prompt: prompt || sketchContext?.name || "自定义曲线特效主体",
            mode,
            customAudio,
            referenceFidelity,
            stageSize,
            editAsset,
            sketchContext,
            regenerateWithSketch,
            multiPart: body?.multiPart !== false,
            confirmBlueprint: Boolean(body?.confirmBlueprint),
            approvedBlueprint: body?.approvedBlueprint || null,
            parentContract: body?.parentContract || null,
            explicitCardIds: Array.isArray(body?.explicitCardIds) ? body.explicitCardIds : [],
            resumeThinking,
            resumeCode,
            signal: abortCtrl.signal,
            handoffSignal: handoffCtrl.signal,
            onProgress: onEvent ? ev => onEvent({ type: ev?.type || "progress", ...ev }) : null
          });
          onEvent?.({ type: "result", data: result });
          return result;
        } catch (err) {
          const errObj = { ok: false, error: err?.message || "生成服务内部错误" };
          onEvent?.({ type: "result", data: errObj });
          return errObj;
        } finally {
          activeGenerateJobs.delete(jobId);
        }
      })();

      return { jobId, abort: () => abortCtrl.abort(), handoff: () => handoffCtrl.abort(), promise };
    }
  };
}
