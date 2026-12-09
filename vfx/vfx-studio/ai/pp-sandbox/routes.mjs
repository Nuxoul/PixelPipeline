/**
 * What the page needs of AI-made assets (PixelPipeline addition). It never gets their code to run, only what they are and what they draw (page: ui/src/pp/).
 *   GET  /api/pp/ai-assets   → { items: [{ kind, id, meta, does } | { kind, id, error, refused }] }
 *   POST /api/pp/ai-draw     { op: "clip", project, heard, audio } | { op: "frame", project, frame, whitebox } | { op: "texture", id, w, h, rgb } | { op: "card", id, rgb: seven colours }
 *        (card: the looping picture of a reference card, built in or from outside: head { w, h, frames }, then frame after frame)
 *        (where the layers are, for the handles on the stage. frame: head { bounds: { layer: { minX, minY, maxX, maxY } } }; clip: the same four numbers in each line of telemetry)
 *        → 4 bytes length of a JSON head, the head, the bytes: frame after frame front + back, then wetL, wetR, dryL, dryR.  Errors as JSON { error, asset: { kind, id } | null, asleep }
 */
import { modulesOf, renderAny, frameAny, studioRegistry } from "./studio.mjs";
import { textureInHelper, cardInHelper } from "./client.mjs";
import { CORE_FILES } from "./rules.mjs";
import { createCardStore } from "../card-store.mjs";
import { CARD_SIZE } from "../../sdk/core/pp-card-frames.js";
import path from "node:path";

/** the code of a card as a module the helper takes: its imports of the core files in the one form, and a default export (cards have `export const someCard = { draw }`). null = nothing to draw */
export function cardModule(card) {
  for (const code of Object.values(card.srcFiles || {})) {
    if (typeof code !== "string" || code.length > 256 * 1024 || !/\bdraw\s*[(:=]/.test(code)) continue;
    const s = code.replace(new RegExp(`(from\\s*)(["'])(?:(?:\\.\\./)+|@sdk/|/sdk/)core/(${CORE_FILES.join("|").replaceAll(".", "\\.")})\\2`, "g"), '$1"/sdk/core/$3"');
    if (/\bexport\s+default\b/.test(s)) return s;
    const names = [...s.matchAll(/\bexport\s+(?:const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/g)].map(m => m[1]).filter(n => n !== "draw");
    return `${s}\nexport default [${names.join(", ")}].find(c => c && typeof c.draw === "function")${/\bfunction\s+draw\s*\(/.test(s) ? " || { draw }" : ""};\n`;
  }
  return null;
}

const bytesOf = a => Buffer.from(a.buffer, a.byteOffset, a.byteLength), int = (v, lo, hi) => (Number.isInteger(v) && v >= lo && v <= hi ? v : null);

async function draw(b, projectsDir) {
  const registry = await studioRegistry(projectsDir);
  if (b.op === "texture") {
    const m = modulesOf(registry).find(q => q.type === "texture" && !q.error && q.as === b.id), w = int(b.w, 1, 512), h = int(b.h, 1, 512), rgb = Array.isArray(b.rgb) ? b.rgb.slice(0, 16).map(c => (Array.isArray(c) ? c.slice(0, 4).map(Number) : [0, 0, 0])) : null;
    if (!m || !w || !h || !rgb) throw Object.assign(new Error("没有这个笔触"), { status: 404 });
    return [{ w, h }, [await textureInHelper({ module: m, id: m.as, w, h, rgb })]];
  }
  if (b.op === "card") {
    const card = createCardStore({ userCardsDir: path.join(projectsDir, ".cards") }).getCard(String(b.id || "")), source = card && cardModule(card), rgb = Array.isArray(b.rgb) && b.rgb.length === 7 ? b.rgb.map(c => [0, 1, 2].map(i => Math.max(0, Math.min(255, Math.round(Number(c?.[i]) || 0))))) : null;
    if (!source || !rgb) throw Object.assign(new Error("这张卡没有能画的代码"), { status: 404 });
    const frames = await cardInHelper({ module: { kind: "body", id: card.id, name: card.name, source }, rgb });
    return [{ w: CARD_SIZE, h: CARD_SIZE, frames: frames.length }, frames];
  }
  if (!b.project || typeof b.project !== "object" || !Array.isArray(b.project.layers)) throw Object.assign(new Error("缺少特效数据"), { status: 400 });
  if (b.op === "frame") { const f = await frameAny(b.project, registry, int(b.frame, 0, 600) ?? 0, { whitebox: b.whitebox === true }); return [{ bounds: f.layerBoundsById || {} }, [f.front, f.back]]; }
  if (b.op !== "clip") throw Object.assign(new Error("没有这个功能"), { status: 400 });
  const { render, audio } = await renderAny(b.project, registry, { audio: b.audio === true, heard: b.heard && Array.isArray(b.heard.layers) ? b.heard : null, preview: true }), { width, height, frameCount, fps, telemetry } = render;
  return [{ width, height, frameCount, fps, telemetry, audio: audio && { samples: audio.wetL.length, durationSec: audio.durationSec, impacts: audio.impacts, wetPeaks: audio.wetPeaks, dryPeaks: audio.dryPeaks } }, [...render.frames.flatMap(f => [f.front, f.back]), ...(audio ? [audio.wetL, audio.wetR, audio.dryL, audio.dryR] : [])]];
}

export async function handleAiAssets({ req, res, pathname, method, readJsonBody, sendJson, projectsDir }) {
  const what = `${method} ${pathname}`;
  if (what !== "GET /api/pp/ai-assets" && what !== "POST /api/pp/ai-draw") return false;
  try {
    if (method === "GET") {
      sendJson(res, 200, { ok: true, items: modulesOf(await studioRegistry(projectsDir)).map(m => (m.error ? { kind: m.kind, id: m.id, error: m.error, refused: Boolean(m.refused) } : { kind: m.kind, id: m.id, meta: m.told.meta, does: m.told.does })) });
      return true;
    }
    if (!/^application\/json\b/i.test(req.headers["content-type"] || "")) throw Object.assign(new Error("要用 JSON"), { status: 415 });
    const [head, parts] = await draw((await readJsonBody(req, 8 * 1024 * 1024)) || {}, projectsDir), h = Buffer.from(JSON.stringify(head), "utf8"), n = Buffer.alloc(4);
    n.writeUInt32LE(h.length);
    const all = Buffer.concat([n, h, ...parts.map(bytesOf)]);
    res.writeHead(200, { "Content-Type": "application/octet-stream", "Content-Length": all.length, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
    res.end(all);
  } catch (err) { if (!res.headersSent) sendJson(res, err.status || 422, { ok: false, error: err.message || String(err), asset: err.asset || null, asleep: Boolean(err.asleep) }); }
  return true;
}
