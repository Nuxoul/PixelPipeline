/**
 * Unified HostBridge Client Resolver:
 * Uses `window.vfxElectronBridge` when running inside Electron desktop app,
 * otherwise routes cleanly through Web HTTP endpoints served by `vfx-studio/server.mjs`.
 */
import type { GenerateProgressEvent, StudioHostBridge } from "@host/bridge-types";
import i18n from "@ui/i18n";

async function reqJson(url: string, init?: RequestInit): Promise<any> {
  const res = await fetch(url, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.ok === false) {
    throw new Error(data?.error || data?.errors?.join("; ") || `HTTP ${res.status}`);
  }
  return data;
}

function createWebBridge(): StudioHostBridge {
  return {
    runtime: "web",
    async fetchTree() {
      const d = await reqJson("/api/fs/tree");
      return d.entries || [];
    },
    async readFile(relPath) {
      const d = await reqJson(`/api/fs/file?path=${encodeURIComponent(relPath)}`);
      return d.data;
    },
    async writeFile(relPath, data) {
      return reqJson(`/api/fs/file?path=${encodeURIComponent(relPath)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ data })
      });
    },
    async mkdir(relPath) {
      return reqJson("/api/fs/mkdir", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: relPath })
      });
    },
    async moveEntry(from, to) {
      return reqJson("/api/fs/move", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ from, to })
      });
    },
    async deleteEntry(relPath) {
      return reqJson(`/api/fs/entry?path=${encodeURIComponent(relPath)}`, { method: "DELETE" });
    },
    async fetchTemplates() {
      const d = await reqJson("/api/templates");
      return d.templates || [];
    },
    async fetchCatalog() {
      const d = await reqJson("/api/catalog");
      return d.catalog || { hidden: [], customPalettes: [] };
    },
    async saveCatalog(patch) {
      const d = await reqJson("/api/catalog", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch)
      });
      return d.catalog;
    },
    async fetchShapes() {
      const d = await reqJson("/api/shapes");
      return d.shapes || [];
    },
    async saveShape(shape) {
      return reqJson("/api/shapes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shape })
      });
    },
    async deleteShape(id) {
      return reqJson(`/api/shapes?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    },
    async submitSketchRequest(payload) {
      return reqJson("/api/shapes/sketch-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
    },
    async fetchAiConfig() {
      const d = await reqJson("/api/ai/config");
      return d.config;
    },
    async saveAiConfig(patch) {
      const d = await reqJson("/api/ai/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch)
      });
      return d.config;
    },
    async testAiConnection(draft = {}) {
      const res = await fetch("/api/ai/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft)
      });
      return res.json();
    },
    async fetchGeneratedManifest() {
      const d = await reqJson("/api/generated/manifest");
      return d.assets || [];
    },
    async deleteGeneratedAsset(kind, id) {
      return reqJson(`/api/generated/entry?kind=${encodeURIComponent(kind)}&id=${encodeURIComponent(id)}`, {
        method: "DELETE"
      });
    },
    async revertGeneratedAsset(kind, id) {
      return reqJson("/api/generated/revert", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, id })
      });
    },
    resolveGeneratedModuleUrl(kind, id, versionTag = Date.now()) {
      return `/api/generated/module?kind=${encodeURIComponent(kind)}&id=${encodeURIComponent(id)}&v=${encodeURIComponent(String(versionTag))}`;
    },
    async generateAssetStream(payload, onEvent, signal) {
      const res = await fetch("/api/generate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Accept": "application/x-ndjson, application/json"
        },
        body: JSON.stringify(payload),
        signal
      });
      const ct = String(res.headers.get("content-type") || "").toLowerCase();
      if (!ct.includes("application/x-ndjson") || !res.body) {
        const d = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
        if (!d.ok) throw new Error(d.error || `HTTP ${res.status}`);
        return d;
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder("utf-8");
      let buf = "";
      let finalResult: any = null;
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split(/\r?\n/);
        buf = lines.pop() ?? "";
        for (const line of lines) {
          const t = line.trim();
          if (!t) continue;
          let ev: GenerateProgressEvent | null = null;
          try { ev = JSON.parse(t); } catch { continue; }
          if (!ev || ev.type === "ping") continue;
          onEvent(ev);
          if (ev.type === "result") finalResult = ev.data;
        }
      }
      if (buf.trim()) {
        try {
          const ev = JSON.parse(buf.trim());
          onEvent(ev);
          if (ev.type === "result") finalResult = ev.data;
        } catch {}
      }
      if (!finalResult) throw new Error(i18n.t("errors.streamEndedEarly"));
      return finalResult;
    },
    async handoffGenerateJob(jobId) {
      return reqJson("/api/generate/handoff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobId })
      });
    },
    async exportMp4(payload) {
      const res = await fetch("/api/export/mp4", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `HTTP ${res.status}`);
      }
      return {
        blob: await res.blob(),
        alphaFallback: res.headers.get("X-Vfx-Alpha-Fallback") === "1"
      };
    },
    async exportMc3d(fileObj, opts = {}) {
      return reqJson("/api/export/mc3d", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ file: fileObj, ...opts })
      });
    },
    // Optional M3 / M4 routes (wired cleanly in M3 & M4)
    async listCards() {
      const d = await reqJson("/api/cards");
      return d.cards || [];
    },
    async getCard(id) {
      const d = await reqJson(`/api/cards/detail?id=${encodeURIComponent(id)}`);
      return d.card;
    },
    async saveCard(payload) {
      return reqJson("/api/cards", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
    },
    async deleteCard(id) {
      return reqJson(`/api/cards?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    },
    async exportCardBundle(id) {
      const d = await reqJson(`/api/cards/export?id=${encodeURIComponent(id)}`);
      return d.bundle;
    },
    async importCardFromPackage(payload) {
      return reqJson("/api/cards/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
    },
    async importPixelfxSample(payload) {
      return reqJson("/api/cards/import-pixelfx", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
    },
    async splitGeneratedAsset(payload) {
      return reqJson("/api/generate/split", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
    },
    async fetchSettings() {
      const d = await reqJson("/api/settings");
      return d.settings;
    },
    async saveSettings(patch) {
      const d = await reqJson("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch)
      });
      return d.settings;
    },
    async saveExportToDisk(payload) {
      return reqJson("/api/export/save-local", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
    },
    async fetchGeneratedSource(kind, id) {
      const d = await reqJson(`/api/generated/source?kind=${encodeURIComponent(kind)}&id=${encodeURIComponent(id)}`);
      return d.source || "";
    },
    async getAudioCapabilities() {
      return reqJson("/api/audio/capabilities");
    },
    async fitAudioSample(payload) {
      return reqJson("/api/audio/fit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
    },
    async checkAudioQuality(payload) {
      return reqJson("/api/audio/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
    }
  };
}

declare global {
  interface Window {
    vfxElectronBridge?: StudioHostBridge;
  }
}

let cachedBridge: StudioHostBridge | null = null;
export function getHostBridge(): StudioHostBridge {
  if (!cachedBridge) {
    cachedBridge = window.vfxElectronBridge || createWebBridge();
  }
  return cachedBridge;
}
