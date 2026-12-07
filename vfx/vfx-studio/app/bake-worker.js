/**
 * VFX Studio Background Baker Web Worker (V9 — Supports Dynamic ESM AI Asset Hot-Loading)
 * Runs deterministic pixel clip rendering + 3-tier DSP audio synthesis off the main thread,
 * keeps a persistent per-layer LRU cache, and transfers RGBA + PCM buffers zero-copy.
 */
import { createRegistry } from "../sdk/assets/registry.js";
import { renderClip } from "../sdk/core/pipeline.js";
import { bakeClipAudio } from "../sdk/audio/clip-audio.js";

const layerCache = new Map();
const loadedModules = new Map(); // url -> asset
let cachedPalKey = "";
let cachedGenKey = "";
let registry = createRegistry([]);

async function syncGeneratedModules(list = []) {
  const loaded = [];
  for (const item of list) {
    if (!item?.url) continue;
    let asset = loadedModules.get(item.url);
    if (!asset) {
      try {
        const mod = await import(item.url);
        if (mod?.default?.id) {
          asset = { ...mod.default, type: item.kind, aiGenerated: true };
          loadedModules.set(item.url, asset);
        }
      } catch (err) {
        console.warn("[bake-worker] Failed to hot-load generated module:", item.url, err);
      }
    }
    if (asset) loaded.push(asset);
  }
  return loaded;
}

self.onmessage = async e => {
  const { jobId, nodeId, project, renderProject, customPalettes, generatedModules, bakeAudio } = e.data;
  try {
    const palKey = JSON.stringify(customPalettes || []);
    const genKey = JSON.stringify((generatedModules || []).map(g => g.url));
    if (palKey !== cachedPalKey || genKey !== cachedGenKey) {
      cachedPalKey = palKey;
      cachedGenKey = genKey;
      const extra = await syncGeneratedModules(generatedModules || []);
      registry = createRegistry(customPalettes || [], extra);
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
