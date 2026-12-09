/**
 * Runtime-Agnostic Studio Host Core Handlers.
 * Shared cleanly by `server.mjs` (Web HTTP mode) and `electron/main.ts` (Desktop IPC mode).
 * Zero dependency on `node:http` req/res objects.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { validateVfxFile, dropRemovedMcParts } from "../sdk/core/vfx-file.js";
import { findFfmpegExecutable } from "../sdk/cli/doctor.mjs";
import { PIPELINE_MODES } from "../sdk/core/categories.js";
// PixelPipeline
import { studioRegistry } from "../ai/pp-sandbox/studio.mjs";
import { writeNewFile, intoBin } from "../pp-files.mjs";
import { dropThing, dropAsset } from "../pp-lists.mjs"; // PixelPipeline
import { saveExport, exportFolder, cardBin } from "../pp-host.mjs";
import { counted } from "../ai/pp-asked.mjs";
import {
  readAiConfig,
  saveAiConfig,
  testAiConnection,
  readClaudeDirectChannel,
  readGeneratedManifest,
  revertGeneratedAsset,
  getGeneratedModuleSource,
  activeModelLabel,
  generateVfxAsset,
  splitGeneratedBodyAsset
} from "../ai/generator.mjs";
import { createCardStore, sanitizeCardId } from "../ai/card-store.mjs";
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
      throw Object.assign(new Error("没说是哪个文件"), { status: 400 });
    }
    if (relInput.includes("\0") || path.isAbsolute(relInput) || relInput.startsWith("/") || relInput.startsWith("\\")) {
      throw Object.assign(new Error("路径不对"), { status: 403 });
    }
    const normalized = relInput.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
    const segments = normalized.split("/").filter(Boolean);
    if (!segments.length || segments.some(s => s === "." || s === ".." || s.startsWith("."))) {
      throw Object.assign(new Error("路径不对"), { status: 403 });
    }
    if (requireVfxExt && !normalized.endsWith(".vfx.json")) {
      throw Object.assign(new Error("只能是 .vfx.json 文件"), { status: 403 });
    }
    const full = path.resolve(projectsDir, ...segments);
    if (!isSubPath(projectsDir, full)) {
      throw Object.assign(new Error("路径不对"), { status: 403 });
    }
    return { full, rel: segments.join("/"), segments };
  }

  function scanTree(dirPath, relPrefix = "") {
    if (!fs.existsSync(dirPath)) return [];
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    const folders = [];
    const files = [];
    for (const ent of entries) {
      if (ent.name.startsWith(".") || (!relPrefix && ["exports", "_exports"].includes(ent.name))) continue; // PixelPipeline: exported files aren't effects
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

  // PixelPipeline: no AI-written module is imported into this process (ai/pp-sandbox/): the registry has their data, the helper process draws them
  const buildServerRegistry = () => studioRegistry(projectsDir);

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
    buildServerRegistry, // PixelPipeline: pp-routes.mjs


    getTree() {
      ensureProjectsDir();
      return { ok: true, entries: scanTree(projectsDir) };
    },

    readFile(rel) {
      const { full, rel: cleanRel } = resolveProjectPath(rel, { requireVfxExt: true });
      if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
        throw Object.assign(new Error("它已经不在了，刷新一下"), { status: 404 });
      }
      const data = JSON.parse(fs.readFileSync(full, "utf8"));
      return { ok: true, path: cleanRel, data };
    },

    /** opts.fresh (PixelPipeline): a new file; a name that is there already gets a number, nothing is written over */
    writeFile(rel, body, { fresh = false } = {}) {
      const { full, rel: cleanRel } = resolveProjectPath(rel, { requireVfxExt: true });
      const fileObj = body?.data && body.data.format ? body.data : body;
      dropRemovedMcParts(fileObj); // PixelPipeline: Minecraft 3D nodes were removed
      const check = validateVfxFile(fileObj);
      if (!check.ok) {
        throw Object.assign(new Error(`这个特效存不了：${check.errors[0] || "内容不对"}`), { status: 400, errors: check.errors });
      }
      fileObj.meta = {
        ...(fileObj.meta || {}),
        updatedAt: new Date().toISOString()
      };
      if (fresh) return { ok: true, ...writeNewFile(projectsDir, cleanRel, fileObj) }; // PixelPipeline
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
        throw Object.assign(new Error("它已经不在了，刷新一下"), { status: 404 });
      }
      if (fs.existsSync(dst.full) && !pathsEqual(src.full, dst.full)) {
        throw Object.assign(new Error(`那里已经有「${path.basename(dst.full).replace(/\.vfx\.json$/, "")}」了，换个名字`), { status: 409 });
      }
      const isFile = fs.statSync(src.full).isFile();
      if (isFile && !dst.rel.endsWith(".vfx.json")) {
        throw Object.assign(new Error("特效文件的名字要以 .vfx.json 结尾"), { status: 400 });
      }
      if (!isFile && (pathsEqual(dst.full, src.full) || isSubPath(src.full, dst.full))) {
        throw Object.assign(new Error("文件夹不能挪进自己里面"), { status: 400 });
      }
      fs.mkdirSync(path.dirname(dst.full), { recursive: true });
      fs.renameSync(src.full, dst.full);
      return { ok: true, from: src.rel, to: dst.rel };
    },

    deleteEntry(rel) {
      const { full, rel: cleanRel } = resolveProjectPath(rel || "");
      if (!fs.existsSync(full)) {
        throw Object.assign(new Error("它已经不在了，刷新一下"), { status: 404 });
      }
      // PixelPipeline: into the bin instead of fs.rmSync, so that it can be taken back
      return { ok: true, deleted: cleanRel, bin: intoBin(projectsDir, cleanRel).id };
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
      // PixelPipeline: a palette that isn't in the list any more goes into the bin, also when another window only didn't know it yet
      const bin = prev.customPalettes.map((palette, at) => (customPalettes.some(p => p.id === palette.id) ? null : dropThing(projectsDir, "palette", palette.name, { palette, at }))).filter(Boolean);
      atomicWriteJson(catPath, next);
      return { ok: true, catalog: next, bin };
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
        throw Object.assign(new Error("形状要有名字和曲线"), { status: 400 });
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
      const all = this.getShapes().shapes, at = all.findIndex(s => s.id === id), shapes = all.filter(s => s.id !== id);
      const bin = at < 0 ? null : dropThing(projectsDir, "shape", all[at].name, { shape: all[at], at }); // PixelPipeline: into the bin (pp-lists.mjs)
      atomicWriteJson(shapesPath, { shapes });
      return { ok: true, shapes, bin };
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
        exportDir: typeof body?.exportDir === "string" ? (body.exportDir.trim() && exportFolder(body.exportDir, projectsDir)) : prev.exportDir, // PixelPipeline: not just anywhere
        alsoBrowserDownload: body?.alsoBrowserDownload !== undefined
          ? Boolean(body.alsoBrowserDownload)
          : prev.alsoBrowserDownload
      };
      atomicWriteJson(getSettingsFilePath(), next);
      return { ok: true, settings: next };
    },

    saveExportToDisk(body) {
      return saveExport(body, { settings: readStudioSettings(), projectsDir }); // PixelPipeline: pp-host.mjs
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
      const bin = dropAsset(projectsDir, kind, id); // PixelPipeline: into the bin (pp-lists.mjs; not in the list of what an AI did, the page would say it was one)
      return { ok: true, ...readGeneratedManifest(), bin };
    },

    revertGeneratedAsset(kind, id) {
      return revertGeneratedAsset(kind, id);
    },

    encodeMp4({ frames, fps = 24, wavBase64 = "", transparent = true, outSize = 1024, outWidth = 0, outHeight = 0 }) {
      if (!Array.isArray(frames) || !frames.length) {
        return Promise.reject(Object.assign(new Error("缺少导出帧序列"), { status: 400 }));
      }
      if (!findFfmpegExecutable()) return Promise.reject(Object.assign(new Error("这台电脑上没有 ffmpeg，做不了 MP4"), { status: 424 })); // PixelPipeline: said before anything is written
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
          const clampEvenOut = (v, fb, least = 128) => Math.max(least, Math.min(2048, Math.round((Number(v) || fb) / 2) * 2));
          const fallbackSize = clampEvenOut(outSize, 1024);
          // PixelPipeline: 16, not 128: a picture of 512x32 was stretched
          const safeW = Number(outWidth) > 0 ? clampEvenOut(outWidth, fallbackSize, 16) : fallbackSize;
          const safeH = Number(outHeight) > 0 ? clampEvenOut(outHeight, fallbackSize, 16) : fallbackSize;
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
      return cardBin(projectsDir).drop(sanitizeCardId(id)); // PixelPipeline: into a bin (GET /api/pp/cards/bin, POST /api/pp/cards/restore { bin })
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
      // PixelPipeline: what is pasted, not a folder of this computer (upstream read every text file in body.inputDir)
      const { inputDir: _, ...pasted } = body && typeof body === "object" ? body : {};
      return { ok: true, card: adaptPixelfxSkill({ ...pasted, cardStore }) };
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
          const result = await counted(() => generateVfxAsset({ // PixelPipeline: the page is told of every request that is sent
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
          }), n => onEvent?.({ type: "requests", count: n }));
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
