/**
 * Electron Main Process (`out/main/index.mjs`).
 * Hosts `createStudioHostHandlers`, exposes full IPC bindings for `StudioHostBridge`,
 * and serves dynamic ES modules & SDK runtime files via `vfx-asset://local/...` without any HTTP port.
 */
import { app, BrowserWindow, ipcMain, protocol } from "electron";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createStudioHostHandlers, isSubPath } from "../host/core-handlers.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Privileged custom scheme MUST be registered synchronously before app.ready
protocol.registerSchemesAsPrivileged([
  {
    scheme: "vfx-asset",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true
    }
  }
]);

function resolvePaths() {
  const studioDir = app.isPackaged
    ? path.join(process.resourcesPath, "vfx-studio")
    : path.resolve(app.getAppPath(), "vfx-studio");
  const projectsDir = app.isPackaged
    ? path.join(app.getPath("userData"), "projects")
    : path.join(studioDir, "projects");
  const templatesDir = path.join(studioDir, "sdk", "templates");
  return { studioDir, projectsDir, templatesDir };
}

const { studioDir, projectsDir, templatesDir } = resolvePaths();
const handlers = createStudioHostHandlers({ studioDir, projectsDir, templatesDir });
handlers.ensureProjectsDir();

const activeStreams = new Map<string, { abort: () => void }>();

function registerAssetProtocol() {
  protocol.handle("vfx-asset", request => {
    try {
      const urlObj = new URL(request.url);
      const pathname = decodeURIComponent(urlObj.pathname);

      // Generated AI asset ESM: vfx-asset://local/generated/<kind>/<id>.js
      if (pathname.startsWith("/generated/")) {
        const parts = pathname.replace(/^\/generated\//, "").split("/").filter(Boolean);
        const kind = parts[0] || "";
        const id = (parts[1] || "").replace(/\.js$/i, "");
        const src = handlers.getGeneratedModuleSource(kind, id);
        if (!src) return new Response("Generated module not found", { status: 404 });
        return new Response(src, {
          status: 200,
          headers: { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "no-store" }
        });
      }

      // SDK module: vfx-asset://local/sdk/...
      if (pathname.startsWith("/sdk/")) {
        const sdkRoot = path.join(studioDir, "sdk");
        const rel = pathname.replace(/^\/sdk\//, "");
        const full = path.resolve(sdkRoot, rel);
        if (!isSubPath(sdkRoot, full) || !fs.existsSync(full)) {
          return new Response("SDK asset not found", { status: 404 });
        }
        const mime = full.endsWith(".json")
          ? "application/json; charset=utf-8"
          : "application/javascript; charset=utf-8";
        return new Response(fs.readFileSync(full), {
          status: 200,
          headers: { "Content-Type": mime, "Cache-Control": "no-store" }
        });
      }

      return new Response("Not found", { status: 404 });
    } catch (err: any) {
      return new Response(err?.message || "Internal protocol error", { status: 500 });
    }
  });
}

function registerIpcHandlers() {
  const wrap = <T extends (...args: any[]) => any>(channel: string, fn: T) => {
    ipcMain.handle(channel, async (_event, ...args) => {
      try {
        return await fn(...args);
      } catch (err: any) {
        const msg = err?.message || "Electron IPC handler error";
        const wrapped = new Error(msg);
        (wrapped as any).status = err?.status || 500;
        throw wrapped;
      }
    });
  };

  wrap("vfx:fs:tree", () => handlers.getTree().entries);
  wrap("vfx:fs:read", (relPath: string) => handlers.readFile(relPath).data);
  wrap("vfx:fs:write", (relPath: string, data: any) => handlers.writeFile(relPath, data));
  wrap("vfx:fs:mkdir", (relPath: string) => handlers.mkdir(relPath));
  wrap("vfx:fs:move", (from: string, to: string) => handlers.moveEntry(from, to));
  wrap("vfx:fs:delete", (relPath: string) => handlers.deleteEntry(relPath));
  wrap("vfx:templates", () => handlers.listTemplates().templates);

  wrap("vfx:catalog:get", () => handlers.getCatalog().catalog);
  wrap("vfx:catalog:save", (patch: any) => handlers.saveCatalog(patch).catalog);
  wrap("vfx:shapes:get", () => handlers.getShapes().shapes);
  wrap("vfx:shapes:save", (shape: any) => handlers.saveShape({ shape }));
  wrap("vfx:shapes:delete", (id: string) => handlers.deleteShape(id));
  wrap("vfx:shapes:sketch-request", (payload: any) => handlers.saveSketchRequest(payload));

  wrap("vfx:ai:config:get", () => handlers.getAiConfig().config);
  wrap("vfx:ai:config:save", (patch: any) => handlers.saveAiConfig(patch).config);
  wrap("vfx:ai:test", (draft: any) => handlers.testAiConnection(draft));
  wrap("vfx:generated:manifest", () => handlers.getGeneratedManifest().assets);
  wrap("vfx:generated:delete", (kind: string, id: string) => handlers.deleteGeneratedAsset(kind, id));
  wrap("vfx:generated:revert", (kind: string, id: string) => handlers.revertGeneratedAsset(kind, id));

  wrap("vfx:export:mp4", async (payload: any) => {
    const res = await handlers.encodeMp4(payload || {});
    return {
      bytes: new Uint8Array(res.buf),
      alphaFallback: res.alphaFallback
    };
  });
  wrap("vfx:export:mc3d", (fileObj: any, opts: any) => handlers.exportMc3d({ file: fileObj, ...(opts || {}) }));

  wrap("vfx:cards:list", () => handlers.listCards().cards);
  wrap("vfx:cards:get", (id: string) => handlers.getCard(id).card);
  wrap("vfx:cards:save", (payload: any) => handlers.saveCard(payload));
  wrap("vfx:cards:delete", (id: string) => handlers.deleteCard(id));
  wrap("vfx:cards:export", (id: string) => handlers.exportCardBundle(id).bundle);
  wrap("vfx:cards:import", (payload: any) => handlers.importCardFromPackage(payload));
  wrap("vfx:cards:import-pixelfx", (payload: any) => handlers.importPixelfxSample(payload));

  wrap("vfx:generate:split", (payload: any) => handlers.splitGeneratedAsset(payload));
  wrap("vfx:generate:handoff", (jobId: string) => handlers.handoffGenerateJob(jobId));

  wrap("vfx:settings:get", () => handlers.getSettings().settings);
  wrap("vfx:settings:save", (patch: any) => handlers.saveSettings(patch).settings);
  wrap("vfx:export:save-local", (payload: any) => handlers.saveExportToDisk(payload));
  wrap("vfx:generated:source", (kind: string, id: string) => handlers.getGeneratedModuleSource(kind, id) || "");
  wrap("vfx:audio:capabilities", () => handlers.getAudioCapabilities());
  wrap("vfx:audio:fit", (payload: any) => handlers.fitAudioSample(payload));
  wrap("vfx:audio:check", (payload: any) => handlers.checkAudioQuality(payload));

  // Streaming generation via dedicated per-request IPC events
  ipcMain.handle("vfx:generate:start", (event, { streamId, payload }) => {
    const ac = new AbortController();
    const job = handlers.createGenerateJob(payload || {}, {
      signal: ac.signal,
      onEvent(ev: any) {
        if (!event.sender.isDestroyed()) {
          event.sender.send(`vfx:generate:event:${streamId}`, ev);
        }
      }
    });
    activeStreams.set(streamId, { abort: () => ac.abort() });
    job.promise
      .then(result => {
        if (!event.sender.isDestroyed()) {
          event.sender.send(`vfx:generate:done:${streamId}`, { ok: true, result });
        }
      })
      .catch(err => {
        if (!event.sender.isDestroyed()) {
          event.sender.send(`vfx:generate:done:${streamId}`, { ok: false, error: err?.message || "生成失败" });
        }
      })
      .finally(() => {
        activeStreams.delete(streamId);
      });
    return { ok: true, jobId: job.jobId };
  });

  ipcMain.on("vfx:generate:cancel", (_event, streamId: string) => {
    const rec = activeStreams.get(streamId);
    if (rec) {
      rec.abort();
      activeStreams.delete(streamId);
    }
  });
}

function createMainWindow() {
  const win = new BrowserWindow({
    width: 1460,
    height: 920,
    minWidth: 1120,
    minHeight: 720,
    backgroundColor: "#141414",
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
    webPreferences: {
      preload: path.join(__dirname, "../preload/index.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  const devUrl = process.env.ELECTRON_RENDERER_URL;
  if (devUrl) {
    win.loadURL(devUrl);
  } else {
    win.loadFile(path.join(__dirname, "../renderer/index.html"));
  }
}

app.whenReady().then(() => {
  registerAssetProtocol();
  registerIpcHandlers();
  createMainWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
