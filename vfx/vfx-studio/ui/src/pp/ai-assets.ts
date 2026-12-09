/**
 * PixelPipeline: AI-made assets and reference cards in the page. Their code never runs here (nor in the worker): the page knows what they are, the server draws them
 * in its guarded process (ai/pp-sandbox/routes.mjs).
 *   describeAi(entries)     entries of the list of AI-made assets → plain data for the registry and the worker (GET /api/pp/ai-assets)
 *   asAssets(data)          the same with functions that draw nothing, so that an effect with one in it shows its other layers.
 *                           (Drawing it: POST /api/pp/ai-draw { op: "clip" | "frame" | "texture", … }, usesAi() in @sdk/core/pp-ai-uses.js says when)
 *   cardPicture(id, rgb)    the looping picture of a card → [rgba 128×128], or null when it has no code that draws
 */
import { standardTimeline } from "@sdk/core/timeline.js";

export interface AiData {
  kind: string;
  id: string;
  meta: Record<string, any>;
  does: string[];
}

export async function describeAi(entries: any[]): Promise<AiData[]> {
  if (!entries?.length) return [];
  try {
    const j = await (await fetch("/api/pp/ai-assets")).json();
    if (!j?.ok) throw new Error(j?.error || "?");
    return j.items
      .filter((i: any) => i.meta)
      .map((i: any) => {
        const e = entries.find(x => x?.kind === i.kind && x.id === i.id);
        return e && { kind: i.kind, id: i.id, does: i.does, meta: { ...i.meta, hasBackup: Boolean(e.hasBackup), sketchData: e.sketchData || null } };
      })
      .filter(Boolean);
  } catch (err) {
    console.warn("[ai-assets]", err);
    return [];
  }
}

// (a brush is asked when it is there before it is asked what it looks like)
const nothing = () => null, STILL: Record<string, any> = { timeline: (life: number, reveal: number) => standardTimeline(life, reveal), sample: () => 0 };
export const asAssets = (list: AiData[]) => (list || []).map(a => ({ ...a.meta, ...Object.fromEntries((a.does || []).map(k => [k, STILL[k] || nothing])), type: a.kind, id: a.id, aiGenerated: true }));

export async function cardPicture(id: string, rgb: number[][]): Promise<Uint8ClampedArray[] | null> {
  const r = await fetch("/api/pp/ai-draw", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "card", id, rgb }) });
  if (!r.ok) return null;
  const all = await r.arrayBuffer(), n = new DataView(all).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(all, 4, n))), size = head.w * head.h * 4;
  return Array.from({ length: head.frames }, (_, i) => new Uint8ClampedArray(all.slice(4 + n + i * size, 4 + n + (i + 1) * size)));
}
