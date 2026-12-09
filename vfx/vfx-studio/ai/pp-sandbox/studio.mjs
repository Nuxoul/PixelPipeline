/**
 * The workbench's assets for a server (PixelPipeline addition): the built-in ones, his palettes, and what an AI wrote for him. The AI-written ones are only data here
 * (name, length, settings, as the helper process read them, client.mjs); what they draw is drawn in the helper.
 *   studioRegistry(projectsDir)                → registry as createRegistry gives it, but an AI-made asset has no code in it
 *   renderAny(project, registry, { audio })    → { render, audio }: here when everything in it is built in, otherwise in the helper. The same pixels either way
 *   frameAny(project, registry, frame, { whitebox }) → { front, back, layerBoundsById }, one frame for a preview
 *   modulesOf(registry)                        → [{ kind, id, type, source, error? }], also the ones that can't be used (error: why)
 */
import fs from "node:fs";
import path from "node:path";
import { createRegistry } from "../../sdk/assets/registry.js";
import { renderClip, renderClipFrame } from "../../sdk/core/pipeline.js";
import { bakeClipAudio } from "../../sdk/audio/clip-audio.js";
import { namesIn } from "../../sdk/core/pp-ai-uses.js";
import { describeModules, frameInHelper, renderInHelper, EXPORT_MS, PREVIEW_MS } from "./client.mjs";

const NAME = /^[a-z0-9_-]{1,80}$/i, MAX = 256 * 1024, about = new WeakMap(), texts = new Map();
const readJson = (file, or) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return or; } };
const side = v => Math.max(32, Math.min(512, Math.round(Number(v) || 128))), stageOf = s => (s.stageWidth ? { stageWidth: side(s.stageWidth), stageHeight: side(s.stageHeight) } : null);
const never = what => () => { throw new Error(`${what}: AI-made assets are drawn in the helper process only (renderAny)`); };

export async function studioRegistry(projectsDir) {
  const cat = readJson(path.join(projectsDir, ".catalog.json"), {}), palettes = Array.isArray(cat?.customPalettes) ? cat.customPalettes : [], root = path.join(projectsDir, ".generated"), list = readJson(path.join(root, "manifest.json"), {})?.assets, modules = [];
  for (const a of Array.isArray(list) ? list : []) {
    if (!NAME.test(a?.kind || "") || !NAME.test(a?.id || "")) continue;
    try {
      const f = path.join(root, a.kind, `${a.id}.js`), st = fs.lstatSync(f), v = `${st.mtimeMs}|${st.size}`;
      if (!st.isFile() || st.size > MAX) continue;
      if (texts.get(f)?.v !== v) texts.set(f, { v, source: fs.readFileSync(f, "utf8") });
      modules.push({ kind: a.kind, id: a.id, title: typeof a.title === "string" ? a.title.slice(0, 60) : "", source: texts.get(f).source, stage: a.kind === "body" && a.stageWidth ? { stageWidth: a.stageWidth, stageHeight: a.stageHeight } : null });
    } catch { /* gone */ }
  }
  const told = modules.length ? await describeModules(modules) : [], extra = [];
  modules.forEach((m, i) => {
    const t = told[i];
    if (t.error) { m.error = t.error; m.refused = Boolean(t.refused); return; }
    // (what kind it is and what it is called says the list, whatever the module says: so it can't take the place of a built-in one)
    m.type = m.kind; m.as = m.id; m.name = m.title || t.meta.name;   // (title: the name he gave it, pp-lists.mjs)
    // the size of the picture it was written for: what it says itself, otherwise the list. The helper gets the same numbers (client.mjs)
    m.stage = m.kind === "body" ? stageOf({ ...m.stage, ...(t.meta.stageWidth ? { stageWidth: t.meta.stageWidth, stageHeight: t.meta.stageHeight } : {}) }) : null;
    const { stageWidth: _w, stageHeight: _h, ...rest } = t.meta;
    m.told = { ...t, meta: { ...rest, ...(m.title ? { name: m.title } : {}), ...m.stage } };
    extra.push({ ...m.told.meta, type: m.type, id: m.as, ...Object.fromEntries(t.does.map(k => [k, never(`${m.as}.${k}`)])) });
  });
  const registry = createRegistry(palettes, extra);
  about.set(registry, { palettes, modules });
  return registry;
}

export const modulesOf = registry => about.get(registry)?.modules || [];

/** the AI-made assets a project uses */
function used(project, registry) {
  const { modules = [] } = about.get(registry) || {};
  if (!modules.length) return [];
  const names = namesIn(project), not = modules.find(m => m.refused && names.has(m.id));
  // (one that is broken is left out, as before. Not being allowed to run them is something he has to know)
  if (not) throw new Error(not.error);
  return modules.filter(m => !m.error && names.has(m.as));
}

export async function renderAny(project, registry, { audio = false, heard = null, preview = false, signal = null } = {}) {
  const ai = used(heard ? { layers: [project.layers, heard.layers] } : project, registry);
  if (ai.length) return renderInHelper({ project, heard, palettes: about.get(registry).palettes, modules: ai, audio }, { ms: preview ? PREVIEW_MS : EXPORT_MS, signal });
  const render = renderClip(project, registry);
  let sound = null;
  if (audio) try { sound = bakeClipAudio(render, heard || project, registry); } catch { /* silent, as before */ }
  return { render, audio: sound };
}

export async function frameAny(project, registry, frame, { whitebox = false } = {}) {
  const ai = used(project, registry);
  return ai.length ? frameInHelper({ project, palettes: about.get(registry).palettes, modules: ai, frame, whitebox }) : renderClipFrame(project, registry, frame, { whitebox });
}
