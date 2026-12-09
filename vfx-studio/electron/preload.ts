/**
 * Electron Preload Script (`out/preload/index.cjs`).
 * Safely exposes `window.vfxElectronBridge` implementing `StudioHostBridge` via `contextBridge`.
 */
import { contextBridge, ipcRenderer } from "electron";
import type { GenerateProgressEvent, StudioHostBridge } from "../host/bridge-types";

let streamSeq = 1;

const electronBridge: StudioHostBridge = {
  runtime: "electron",

  fetchTree: () => ipcRenderer.invoke("vfx:fs:tree"),
  readFile: relPath => ipcRenderer.invoke("vfx:fs:read", relPath),
  writeFile: (relPath, data) => ipcRenderer.invoke("vfx:fs:write", relPath, data),
  mkdir: relPath => ipcRenderer.invoke("vfx:fs:mkdir", relPath),
  moveEntry: (from, to) => ipcRenderer.invoke("vfx:fs:move", from, to),
  deleteEntry: relPath => ipcRenderer.invoke("vfx:fs:delete", relPath),
  fetchTemplates: () => ipcRenderer.invoke("vfx:templates"),

  fetchCatalog: () => ipcRenderer.invoke("vfx:catalog:get"),
  saveCatalog: patch => ipcRenderer.invoke("vfx:catalog:save", patch),
  fetchShapes: () => ipcRenderer.invoke("vfx:shapes:get"),
  saveShape: shape => ipcRenderer.invoke("vfx:shapes:save", shape),
  deleteShape: id => ipcRenderer.invoke("vfx:shapes:delete", id),
  submitSketchRequest: payload => ipcRenderer.invoke("vfx:shapes:sketch-request", payload),

  fetchAiConfig: () => ipcRenderer.invoke("vfx:ai:config:get"),
  saveAiConfig: patch => ipcRenderer.invoke("vfx:ai:config:save", patch),
  testAiConnection: draft => ipcRenderer.invoke("vfx:ai:test", draft),
  fetchGeneratedManifest: () => ipcRenderer.invoke("vfx:generated:manifest"),
  deleteGeneratedAsset: (kind, id) => ipcRenderer.invoke("vfx:generated:delete", kind, id),
  revertGeneratedAsset: (kind, id) => ipcRenderer.invoke("vfx:generated:revert", kind, id),

  resolveGeneratedModuleUrl: (kind, id, versionTag = Date.now()) =>
    `vfx-asset://local/generated/${encodeURIComponent(kind)}/${encodeURIComponent(id)}.js?v=${encodeURIComponent(String(versionTag))}`,

  generateAssetStream: (payload, onEvent, signal) => {
    const streamId = `s_${Date.now().toString(36)}_${streamSeq++}`;
    const eventChan = `vfx:generate:event:${streamId}`;
    const doneChan = `vfx:generate:done:${streamId}`;

    return new Promise((resolve, reject) => {
      const cleanup = () => {
        ipcRenderer.removeAllListeners(eventChan);
        ipcRenderer.removeAllListeners(doneChan);
      };

      const onAbort = () => {
        ipcRenderer.send("vfx:generate:cancel", streamId);
      };
      if (signal) {
        if (signal.aborted) {
          onAbort();
          cleanup();
          reject(Object.assign(new Error("已取消生成"), { name: "AbortError" }));
          return;
        }
        signal.addEventListener("abort", onAbort, { once: true });
      }

      ipcRenderer.on(eventChan, (_ev, msg: GenerateProgressEvent) => {
        onEvent(msg);
      });

      ipcRenderer.once(doneChan, (_ev, outcome: { ok: boolean; result?: any; error?: string }) => {
        cleanup();
        if (signal) signal.removeEventListener("abort", onAbort);
        if (outcome.ok) resolve(outcome.result);
        else reject(new Error(outcome.error || "生成失败"));
      });

      ipcRenderer.invoke("vfx:generate:start", { streamId, payload }).catch(err => {
        cleanup();
        reject(err);
      });
    });
  },

  handoffGenerateJob: jobId => ipcRenderer.invoke("vfx:generate:handoff", jobId),

  exportMp4: async payload => {
    const res = await ipcRenderer.invoke("vfx:export:mp4", payload);
    const bytes = res.bytes instanceof Uint8Array ? res.bytes : new Uint8Array(res.bytes);
    return {
      blob: new Blob([bytes.buffer as ArrayBuffer], { type: "video/mp4" }),
      alphaFallback: Boolean(res.alphaFallback)
    };
  },
  exportMc3d: (fileObj, opts) => ipcRenderer.invoke("vfx:export:mc3d", fileObj, opts),

  listCards: () => ipcRenderer.invoke("vfx:cards:list"),
  getCard: id => ipcRenderer.invoke("vfx:cards:get", id),
  saveCard: payload => ipcRenderer.invoke("vfx:cards:save", payload),
  deleteCard: id => ipcRenderer.invoke("vfx:cards:delete", id),
  exportCardBundle: id => ipcRenderer.invoke("vfx:cards:export", id),
  importCardFromPackage: payload => ipcRenderer.invoke("vfx:cards:import", payload),
  importPixelfxSample: payload => ipcRenderer.invoke("vfx:cards:import-pixelfx", payload),
  splitGeneratedAsset: payload => ipcRenderer.invoke("vfx:generate:split", payload),

  fetchSettings: () => ipcRenderer.invoke("vfx:settings:get"),
  saveSettings: patch => ipcRenderer.invoke("vfx:settings:save", patch),
  saveExportToDisk: payload => ipcRenderer.invoke("vfx:export:save-local", payload),
  fetchGeneratedSource: (kind, id) => ipcRenderer.invoke("vfx:generated:source", kind, id),

  getAudioCapabilities: () => ipcRenderer.invoke("vfx:audio:capabilities"),
  fitAudioSample: payload => ipcRenderer.invoke("vfx:audio:fit", payload),
  checkAudioQuality: payload => ipcRenderer.invoke("vfx:audio:check", payload)
};

contextBridge.exposeInMainWorld("vfxElectronBridge", electronBridge);
