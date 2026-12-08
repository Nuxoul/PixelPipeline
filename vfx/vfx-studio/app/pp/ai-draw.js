/**
 * AI-made assets in the page (PixelPipeline addition). Their code never runs here: the page knows what they are (name, length, settings), and what they draw comes from
 * the server's helper process (ai/pp-sandbox/) as pixels and sound, made by the same renderer. Everything here is asynchronous; built-in effects don't come through here.
 *   describe(entries)              → [asset for the registry | null] for entries of the list of AI-made assets
 *   clip(key, { project, heard, audio })           → Promise<{ render, baked } | null>    null: a newer question with the same key took its place, or it can't be drawn (said)
 *   frame(key, { project, frame, whitebox })       → Promise<{ front, back } | null>
 *   frameNow(key, project, frame, again)           → the picture if it is there; otherwise the last one of this key, and again() when the right one has come
 *   texturePicture(tex, w, h, rgb)                 → Promise<rgba | null>
 *   onTrouble(f)                                   f(sentence) when one can't be drawn; each sentence once
 */
export { usesAi } from "./ai-uses.js";

let say = () => {};
const said = new Set();
export function onTrouble(f) { say = f; }
const trouble = text => { if (!text || said.has(text)) return; said.add(text); if (said.size > 200) said.clear(); say(text); };

// ─── what they are ─────────────────────────────────────────────────────────────

const never = name => () => { throw new Error(`${name}: AI-made, drawn by the server`); };
export async function describe(entries) {
  if (!entries.length) return [];
  let items = [];
  try { const r = await fetch("/api/pp/ai-assets"), j = await r.json(); if (!j.ok) throw new Error(j.error || "?"); items = j.items; } catch (err) { trouble(`AI 素材没读到：${err.message}`); }
  // (he may have changed one: what was said about it is said again if it still doesn't work)
  said.clear();
  return entries.map(e => {
    const t = items.find(i => i.kind === e?.kind && i.id === e.id);
    if (t?.error) { console.warn("[ai-draw]", e.kind, e.id, t.error); if (t.refused) trouble(t.error); }
    if (!t?.meta?.id) return null;
    return { ...t.meta, ...Object.fromEntries(t.does.map(k => [k, never(t.meta.id)])), type: e.kind, aiGenerated: true, sketchData: e.sketchData || null, hasBackup: Boolean(e.hasBackup) };
  });
}

// ─── asking ────────────────────────────────────────────────────────────────────

async function ask(body) {
  const r = await fetch("/api/pp/ai-draw", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) { const j = await r.json().catch(() => null); throw new Error(j?.error || `AI 素材画不出来（${r.status}）`); }
  const all = await r.arrayBuffer(), n = new DataView(all).getUint32(0, true);
  return { head: JSON.parse(new TextDecoder().decode(new Uint8Array(all, 4, n))), all, at: 4 + n };
}

/** one question at a time per key; of those that come meanwhile only the newest is asked */
const lines = new Map();
function newest(key, body) {
  return new Promise(resolve => {
    const line = lines.get(key);
    if (line) { line.next?.resolve(null); line.next = { body, resolve }; return; }
    const go = async job => {
      const me = { next: null };
      lines.set(key, me);
      let r = null;
      try { r = await ask(job.body); } catch (err) { trouble(err.message); }
      job.resolve(r);
      if (me.next) go(me.next); else lines.delete(key);
    };
    go({ body, resolve });
  });
}

export async function clip(key, { project, heard = null, audio = false }) {
  const r = await newest(`clip ${key}`, { op: "clip", project, heard: heard === project ? null : heard, audio });
  if (!r) return null;
  const { width, height, frameCount, fps, telemetry, audio: a } = r.head, size = width * height * 4;
  let at = r.at;
  const cut = n => { const b = r.all.slice(at, at + n); at += n; return b; }, frames = Array.from({ length: frameCount }, () => ({ front: new Uint8ClampedArray(cut(size)), back: new Uint8ClampedArray(cut(size)) }));
  const baked = a ? { durationSec: a.durationSec, impacts: a.impacts, wetL: new Float32Array(cut(a.samples * 4)), wetR: new Float32Array(cut(a.samples * 4)), dryL: new Float32Array(cut(a.samples * 4)), dryR: new Float32Array(cut(a.samples * 4)), wetPeaks: a.wetPeaks, dryPeaks: a.dryPeaks, bakeMs: 0 } : null;
  return { render: { width, height, frameCount, fps, frames, telemetry }, baked };
}

export async function frame(key, { project, frame: f, whitebox = false }) {
  const r = await newest(`frame ${key}`, { op: "frame", project, frame: f, whitebox });
  if (!r) return null;
  const half = (r.all.byteLength - r.at) / 2;
  return { front: new Uint8ClampedArray(r.all.slice(r.at, r.at + half)), back: new Uint8ClampedArray(r.all.slice(r.at + half)) };
}

const pictures = new Map(), last = new Map(), KEEP = 120;
export function frameNow(key, project, f, again) {
  const id = `${f}|${JSON.stringify(project)}`, have = pictures.get(id);
  if (have) { pictures.delete(id); pictures.set(id, have); last.set(key, have); return have; }
  if (!pictures.has(id)) {
    pictures.set(id, null);   // asked for
    frame(key, { project, frame: f }).then(p => { if (!p) { pictures.delete(id); return; } pictures.set(id, p); while (pictures.size > KEEP) pictures.delete(pictures.keys().next().value); again(); });
  }
  return last.get(key) || null;
}
/** one of them has changed: the pictures are old */
export function forgetPictures() { pictures.clear(); last.clear(); }

export async function texturePicture(tex, w, h, rgb) {
  try { const r = await ask({ op: "texture", id: tex.id, w, h, rgb }); return new Uint8ClampedArray(r.all.slice(r.at)); } catch (err) { trouble(err.message); return null; }
}
