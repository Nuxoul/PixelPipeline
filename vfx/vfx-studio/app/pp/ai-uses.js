/**
 * Does a compiled project use something an AI wrote? (page and server, PixelPipeline addition) Such a project is drawn in the helper process, never here: ai/pp-sandbox/.
 * Not a list of the fields that can name an asset (a new one would be forgotten): any text in the project that is the name of one. Once too often only costs a few ms.
 */
import { DEFAULT_TEXTURE } from "../../sdk/core/pipeline.js";

export function namesIn(project) {
  const names = new Set([DEFAULT_TEXTURE]) /* taken when a texture isn't there */, walk = (v, deep) => { if (typeof v === "string") names.add(v); else if (v && typeof v === "object" && deep < 12) for (const k of Object.keys(v)) walk(v[k], deep + 1); };
  walk(project?.layers, 0);
  return names;
}
export function usesAi(project, registry) {
  const ai = ["body", "texture", "trait", "element"].flatMap(t => registry.list(t).filter(a => a.aiGenerated));
  if (!ai.length) return false;
  const names = namesIn(project);
  return ai.some(a => names.has(a.id));
}
