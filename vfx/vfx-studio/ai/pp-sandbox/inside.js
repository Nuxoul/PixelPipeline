/**
 * The part of the helper (helper.mjs) that runs in the same empty world as the AI's module: the workbench's own renderer and sound, and the checks of a new asset.
 * Loaded before the module, with nothing of Node. In: a JSON text. Out: a JSON text, and bytes for pictures and sound.
 */
import { createRegistry } from "../../sdk/assets/registry.js";
import { renderClip, renderClipFrame } from "../../sdk/core/pipeline.js";
import { renderTexturePreview } from "../../sdk/core/preview.js";
import { bakeClipAudio } from "../../sdk/audio/clip-audio.js";
import { IndexSurface } from "../../sdk/core/index-surface.js";
import { auditRenderedAudio } from "../../sdk/audio/sfx-critic.js";
import { mulberry32 } from "../../sdk/core/math.js";
import { cardFrames } from "../../sdk/core/pp-card-frames.js";
import { checkAsset } from "../sandbox-worker.mjs";

// taken before anything foreign runs
const { parse, stringify } = JSON, U8 = Uint8Array, apply = Reflect.apply, assets = [];
let bytes = null, now = -1;

/** which asset's code runs: asked by the helper when the time is over */
export function who() { return now; }
const watched = (f, i) => function (...a) { const was = now; now = i; const r = apply(f, this, a); now = was; return r; };

/** plain data of an asset, no functions: numbers, short texts, lists and objects, not deep */
function plain(v, deep = 0) {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string") return v.slice(0, 400);
  if (typeof v === "boolean" || v === null) return v;
  if (typeof v !== "object" || deep > 4) return undefined;
  if (Array.isArray(v)) return v.slice(0, 64).map(x => plain(x, deep + 1) ?? null);
  const o = {};
  for (const k of Object.keys(v).slice(0, 40)) { const q = plain(v[k], deep + 1); if (q !== undefined) o[k.slice(0, 40)] = q; }
  return o;
}
const whatWentWrong = e => { try { const n = typeof e?.name === "string" ? e.name : "", m = typeof e?.message === "string" ? e.message : String(e); return (n ? `${n}: ${m}` : m).slice(0, 2000); } catch { return "it threw something that can't be read"; } };

/** the module's default export, under the name it has in the workbench's list */
export function add(kind, id, asset) {
  if (!asset || typeof asset !== "object") return stringify({ error: "Module must `export default { ... }` an asset object" });
  assets.push({ kind, id, asset });
  return stringify({ ok: true });
}
export function failed(e) { return stringify({ error: whatWentWrong(e) }); }

const registryFor = j => createRegistry(j.palettes, assets.map(({ kind, id, asset }, i) => { const a = { ...asset, type: kind, id }; delete a.stageWidth; delete a.stageHeight; if (j.stages?.[i]) { a.stageWidth = j.stages[i].stageWidth; a.stageHeight = j.stages[i].stageHeight; } for (const k of Object.keys(a)) if (typeof a[k] === "function") a[k] = watched(a[k], i); return a; }));
const OPS = {
  describe: () => ({ assets: assets.map(({ kind, id, asset }) => ({ kind, id, does: Object.keys(asset).filter(k => typeof asset[k] === "function").slice(0, 20), meta: plain(asset) })) }),
  check: j => ({ meta: checkAsset(assets[0]?.asset, { kind: j.kind, customAudio: Boolean(j.customAudio), contractCheck: j.contractCheck || null, IndexSurface, mulberry32, auditRenderedAudio }) }),
  /** one frame, while he drags something */
  frame(j) {
    const r = renderClipFrame(j.project, registryFor(j), j.frame, { whitebox: Boolean(j.whitebox) }), all = new U8(r.front.length + r.back.length);
    all.set(r.front); all.set(r.back, r.front.length);
    bytes = all;
    return { bounds: r.layerBoundsById };
  },
  /** the small picture of a texture on its node */
  texture(j) { const t = renderTexturePreview(registryFor(j).get("texture", j.id), j.w, j.h, j.rgb), all = new U8(t.length); all.set(t); bytes = all; return {}; },
  /** the looping picture of a reference card */
  card(j) {
    const a = assets[0]?.asset;
    if (typeof a?.draw !== "function") return { ok: false, error: "The card has no draw()" };
    const frames = cardFrames(a, j.rgb, j.count), size = frames[0].length, all = new U8(size * frames.length);
    frames.forEach((f, i) => all.set(f, i * size));
    bytes = all;
    return { frames: frames.length };
  },
  /** project: what is drawn; heard: what the sound is made for, when that is another one (the white model has the sound of the coloured one) */
  render(j) {
    const registry = registryFor(j), r = renderClip(j.project, registry), size = r.width * r.height * 4;
    let audio = null;
    if (j.audio) { try { audio = bakeClipAudio(r, j.heard || j.project, registry); } catch (e) { audio = { error: whatWentWrong(e) }; } }
    const tracks = audio && !audio.error ? ["wetL", "wetR", "dryL", "dryR"] : [], n = audio?.wetL?.length || 0, all = new U8(r.frames.length * 2 * size + tracks.length * n * 4);
    let at = 0;
    for (const f of r.frames) for (const k of ["front", "back"]) { all.set(f[k], at); at += size; }
    for (const t of tracks) { const a = audio[t]; all.set(new U8(a.buffer, a.byteOffset, a.byteLength), at); at += a.byteLength; }
    bytes = all;
    return { width: r.width, height: r.height, frameCount: r.frameCount, fps: r.fps, frames: r.frames.length, telemetry: r.telemetry, audio: audio && (audio.error ? { error: audio.error } : { samples: n, durationSec: audio.durationSec, impacts: audio.impacts, dryPeaks: audio.dryPeaks, wetPeaks: audio.wetPeaks }) };
  }
};

/** job: JSON text → JSON text. Never throws */
export function run(job) {
  bytes = null; now = -1;
  try { const j = parse(job); return stringify({ ok: true, ...OPS[j.op](j) }); } catch (e) { bytes = null; try { return stringify({ ok: false, error: whatWentWrong(e) }); } catch { return '{"ok":false,"error":"it can\'t be read"}'; } }
}
export function take() { const b = bytes; bytes = null; return b; }
