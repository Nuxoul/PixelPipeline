/**
 * VFX Studio V2 Background Bake Web Worker
 * Runs deterministic clip baking & physical DSP audio synthesis off the main UI thread
 * with persistent LRU layer caching, serialized async queue (zero re-entrancy race),
 * latest-job coalescing, and zero-copy Transferable buffers.
 */
import { createRegistry } from "@sdk/assets/registry.js";
import { renderClip } from "@sdk/core/pipeline.js";
import { bakeClipAudio } from "@sdk/audio/clip-audio.js";

const layerCache = new Map<string, any>();
const loadedModules = new Map<string, any>();
let cachedPalKey = "";
let cachedGenKey = "";
let registry = createRegistry([]);

let latestQueuedJob: any = null;
let isProcessing = false;

async function syncGeneratedModules(list: Array<{ url: string; kind: string; stageWidth?: number; stageHeight?: number }> = []) {
  let failedCount = 0;
  const loaded = await Promise.all(
    list.map(async item => {
      if (!item?.url) return null;
      const existing = loadedModules.get(item.url);
      if (existing) {
        return item.stageWidth && !existing.stageWidth
          ? { ...existing, stageWidth: item.stageWidth, stageHeight: item.stageHeight }
          : existing;
      }
      try {
        const mod = await import(/* @vite-ignore */ item.url);
        if (mod?.default?.id) {
          const asset = {
            ...mod.default,
            type: item.kind,
            aiGenerated: true,
            ...(item.stageWidth && !mod.default.stageWidth ? { stageWidth: item.stageWidth, stageHeight: item.stageHeight } : {})
          };
          loadedModules.set(item.url, asset);
          return asset;
        }
        failedCount++;
        return null;
      } catch (err) {
        failedCount++;
        console.warn("[bake-worker] Failed to hot-load module:", item.url, err);
        return null;
      }
    })
  );
  return { loaded: loaded.filter(Boolean), failedCount };
}

async function processJob(data: any) {
  const { jobId, nodeId, project, renderProject, customPalettes, generatedModules, bakeAudio } = data;
  try {
    const palKey = JSON.stringify(customPalettes || []);
    const genKey = JSON.stringify((generatedModules || []).map((g: any) => g.url));
    if (palKey !== cachedPalKey || genKey !== cachedGenKey) {
      const { loaded, failedCount } = await syncGeneratedModules(generatedModules || []);
      registry = createRegistry(customPalettes || [], loaded);
      layerCache.clear();
      // Commit cache keys strictly AFTER registry rebuild succeeds so concurrent/queued jobs never read stale registry
      if (failedCount === 0) {
        cachedPalKey = palKey;
        cachedGenKey = genKey;
      }
    }

    // If a newer job arrived while syncing modules, skip rendering the superseded job immediately
    if (latestQueuedJob !== null) {
      return;
    }

    const t0 = performance.now();
    const render = renderClip(renderProject, registry, layerCache);
    const renderMs = performance.now() - t0;
    const baked = bakeAudio ? bakeClipAudio(render, project, registry) : null;

    const transfer: Transferable[] = [];
    for (const fr of render.frames) {
      transfer.push(fr.front.buffer, fr.back.buffer);
    }
    if (baked) {
      transfer.push(baked.dryL.buffer, baked.dryR.buffer, baked.wetL.buffer, baked.wetR.buffer);
    }

    (self as unknown as Worker).postMessage(
      { ok: true, jobId, nodeId, render, baked, renderMs },
      transfer
    );
  } catch (err: any) {
    (self as unknown as Worker).postMessage({
      ok: false,
      jobId,
      nodeId,
      error: String(err?.message || err)
    });
  }
}

async function drainQueue() {
  if (isProcessing) return;
  isProcessing = true;
  try {
    while (latestQueuedJob !== null) {
      const next = latestQueuedJob;
      latestQueuedJob = null;
      await processJob(next);
    }
  } finally {
    isProcessing = false;
  }
}

self.onmessage = (e: MessageEvent) => {
  latestQueuedJob = e.data;
  if (!isProcessing) {
    void drainQueue();
  }
};
