/**
 * VFX Studio V2 Background Bake Web Worker
 * Runs deterministic clip baking & physical DSP audio synthesis off the main UI thread
 * with persistent LRU layer caching, serialized async queue (zero re-entrancy race),
 * latest-job coalescing, and zero-copy Transferable buffers.
 */
import { createRegistry } from "@sdk/assets/registry.js";
import { renderClip } from "@sdk/core/pipeline.js";
import { bakeClipAudio } from "@sdk/audio/clip-audio.js";
import { asAssets } from "@ui/pp/ai-assets"; // PixelPipeline

const layerCache = new Map<string, any>();
let cachedPalKey = "";
let cachedGenKey = "";
let registry = createRegistry([]);

let latestQueuedJob: any = null;
let isProcessing = false;

async function processJob(data: any) {
  const { jobId, nodeId, project, renderProject, customPalettes, aiData, bakeAudio } = data;
  try {
    const palKey = JSON.stringify(customPalettes || []);
    const genKey = JSON.stringify(aiData || []);
    if (palKey !== cachedPalKey || genKey !== cachedGenKey) {
      registry = createRegistry(customPalettes || [], asAssets(aiData)); // PixelPipeline: no code of an AI in here (pp/ai-assets.ts)
      layerCache.clear();
      cachedPalKey = palKey;
      cachedGenKey = genKey;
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
