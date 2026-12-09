/**
 * PixelPipeline: effects with something in them that an AI wrote. That code never runs in the page or its worker: the server's guarded process draws it with the same renderer
 * (ai/pp-sandbox/routes.mjs), the page gets pixels and sound. Everything here is asynchronous; effects made of built-in parts don't come through here.
 *   usesAi(project, registry)                  must it come through here?
 *   drawClip(key, { project, heard })          → { render, baked } | null    null: a newer question with the same key took its place, or it can't be drawn (said on the stage)
 *   drawFrame(key, { project, frame })         → { front, back, layerBoundsById } | null
 *   frameNow(key, project, frame, again)       → the picture if it is there; otherwise the last one of this key, and again() when the right one has come
 *   texturePicture(id, w, h, rgb)              → rgba | null
 * Per key one question at a time; of those that come meanwhile only the newest is asked: while something is dragged only the latest frame counts.
 */
import { buildWavePeaks } from "@sdk/audio/dsp_core.js";
import { usesAi as uses } from "@sdk/core/pp-ai-uses.js";
import { isHeld, useStage } from "./stage-state";
import { tr } from "./texts-stage";

export const usesAi = (project: any, registry: any): boolean => Boolean(registry && uses(project, registry));

interface Answer { head: any; all: ArrayBuffer; at: number }

async function ask(body: unknown): Promise<Answer> {
  const r = await fetch("/api/pp/ai-draw", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) { const j = await r.json().catch(() => null); throw new Error(j?.error || tr("aiNotDrawn", { status: r.status })); }
  const all = await r.arrayBuffer(), n = new DataView(all).getUint32(0, true);
  return { head: JSON.parse(new TextDecoder().decode(new Uint8Array(all, 4, n))), all, at: 4 + n };
}

let era = 0;
/** another file is on the stage: what is still being drawn for the last one has nothing to say any more */
export function newStage() { era++; last.clear() /* (nodes of two files can have the same id) */; useStage.getState().setTrouble(null); }

interface Job { body: unknown; era: number; resolve: (a: Answer | null) => void }
const lines = new Map<string, { next: Job | null }>();

function newest(key: string, body: unknown): Promise<Answer | null> {
  return new Promise(resolve => {
    const line = lines.get(key);
    if (line) { line.next?.resolve(null); line.next = { body, era, resolve }; return; }
    const go = async (job: Job) => {
      const me: { next: Job | null } = { next: null };
      lines.set(key, me);
      let r: Answer | null = null;
      try { r = await ask(job.body); if (job.era === era) said(key, null); } catch (err: any) { if (!me.next && job.era === era) said(key, err.message); }
      job.resolve(r);
      if (me.next) go(me.next); else lines.delete(key);
    };
    go({ body, era, resolve });
  });
}

/** the stage says it as long as it is so; the small pictures only when nothing else is said */
function said(key: string, text: string | null) {
  const st = useStage.getState(), main = key.startsWith("clip ") || key === "frame stage";
  if (text) { if (main || !st.trouble) st.setTrouble({ key: main ? "stage" : key, text }); } else if (st.trouble?.key === (main ? "stage" : key)) st.setTrouble(null);
}

export async function drawClip(key: string, { project, heard = null }: { project: any; heard?: any }) {
  const r = await newest(`clip ${key}`, { op: "clip", project, heard: heard === project ? null : heard, audio: true });
  if (!r) return null;
  const { width, height, frameCount, fps, telemetry, audio: a } = r.head, size = width * height * 4;
  let at = r.at;
  const cut = (n: number) => { const b = r.all.slice(at, at + n); at += n; return b; }, sound = () => new Float32Array(cut(a.samples * 4));
  const frames = Array.from({ length: frameCount }, () => ({ front: new Uint8ClampedArray(cut(size)), back: new Uint8ClampedArray(cut(size)) }));
  const render = { width, height, frameCount, fps, frames, telemetry: telemetry.map((t: any) => ({ ...t, bounds: Number.isInteger(t.minX) ? { minX: t.minX, minY: t.minY, maxX: t.maxX, maxY: t.maxY } : null })) };
  if (!a) return { render, baked: null };
  const wetL = sound(), wetR = sound(), dryL = sound(), dryR = sound();
  return { render, baked: { durationSec: a.durationSec, impacts: a.impacts, wetL, wetR, dryL, dryR, wetPeaks: buildWavePeaks(wetL, wetR, 160), dryPeaks: buildWavePeaks(dryL, dryR, 160), bakeMs: 0 } };
}

export interface Picture { front: Uint8ClampedArray; back: Uint8ClampedArray; layerBoundsById: Record<string, any> }

export async function drawFrame(key: string, { project, frame }: { project: any; frame: number }): Promise<Picture | null> {
  const r = await newest(`frame ${key}`, { op: "frame", project, frame });
  if (!r) return null;
  const half = (r.all.byteLength - r.at) / 2;
  return { front: new Uint8ClampedArray(r.all.slice(r.at, r.at + half)), back: new Uint8ClampedArray(r.all.slice(r.at + half)), layerBoundsById: r.head.bounds || {} };
}

const pictures = new Map<string, Picture | null>(), last = new Map<string, Picture>(), KEEP = 120;
/** (while something is dragged on the stage only the stage asks; the small picture comes when he lets go) */
export function frameNow(key: string, project: any, f: number, again: () => void): Picture | null {
  const id = `${f}|${JSON.stringify(project)}`, have = pictures.get(id);
  if (have) { pictures.delete(id); pictures.set(id, have); last.set(key, have); return have; }
  if (!pictures.has(id) && !(isHeld() && last.has(key))) {
    pictures.set(id, null);   // (asked for)
    drawFrame(key, { project, frame: f }).then(p => {
      if (!p) { pictures.delete(id); return; }
      pictures.set(id, p);
      while (pictures.size > KEEP) pictures.delete(pictures.keys().next().value!);
      again();
    });
  }
  return last.get(key) || null;
}
/** one of them has changed: the pictures are old */
export function forgetPictures() { pictures.clear(); last.clear(); useStage.getState().setTrouble(null); }

export async function texturePicture(id: string, w: number, h: number, rgb: number[][]): Promise<Uint8ClampedArray | null> {
  const then = era;
  try { const r = await ask({ op: "texture", id, w, h, rgb }); return new Uint8ClampedArray(r.all.slice(r.at)); } catch (err: any) { if (then === era) said(`texture ${id}`, err.message); return null; }
}
