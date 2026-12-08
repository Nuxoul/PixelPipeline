/**
 * VFX Studio Background Baker Web Worker
 * PixelPipeline: built-in assets only. It used to import AI-written modules too; those are drawn by the server's helper process now (pp/ai-draw.js)
 * Runs deterministic pixel clip rendering + 3-tier DSP audio synthesis off the main thread,
 * keeps a persistent per-layer LRU cache, and transfers RGBA + PCM buffers zero-copy.
 */
import { createRegistry } from "../sdk/assets/registry.js";
import { renderClip } from "../sdk/core/pipeline.js";
import { bakeClipAudio } from "../sdk/audio/clip-audio.js";

const layerCache = new Map();
let cachedPalKey = "";
let registry = createRegistry([]);

self.onmessage = async e => {
  const { jobId, nodeId, project, renderProject, customPalettes, bakeAudio } = e.data;
  try {
    const palKey = JSON.stringify(customPalettes || []);
    if (palKey !== cachedPalKey) {
      cachedPalKey = palKey;
      registry = createRegistry(customPalettes || []);
      layerCache.clear();
    }

    const t0 = performance.now();
    const render = renderClip(renderProject, registry, layerCache);
    const renderMs = performance.now() - t0;
    const baked = bakeAudio ? bakeClipAudio(render, project, registry) : null;

    const transfer = [];
    for (const fr of render.frames) {
      transfer.push(fr.front.buffer, fr.back.buffer);
    }
    if (baked) {
      transfer.push(baked.dryL.buffer, baked.dryR.buffer, baked.wetL.buffer, baked.wetR.buffer);
    }

    self.postMessage({ ok: true, jobId, nodeId, render, baked, renderMs }, transfer);
  } catch (err) {
    self.postMessage({ ok: false, jobId, nodeId, error: String(err?.message || err) });
  }
};
