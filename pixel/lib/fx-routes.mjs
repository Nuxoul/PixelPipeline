/**
 * Effects of the VFX workbench for the skeleton animations (/api/fx/...). Contract: docs/动画特效-接口约定.md, the maths: shared/fx.js.
 *   GET  /api/fx/effects              { ok, items }: every effect, always asked fresh
 *   GET  /api/fx/clip?key=&v=&id=     { ok, key, v, … , front, back }: one effect as strips. v: the one from the list, then it can come from here at once.
 *                                     id: an asset; while the VFX workbench is off (or the effect is gone) the copy kept with it is given (saved: true)
 *   GET  /api/fx/sound?key=&v=&id=    wav; 404 { silent: true } = it makes no sound
 *   POST /api/fx/new                  { from: key | null, name? } → { ok, item }: a copy of his own to change
 *   GET  /api/fx/stage?id=&act=       a saved action of a character for the VFX workbench's preview. Read only, the one route another website may read,
 *                                     and only the VFX workbench's
 * VFX workbench off → 503 { off: true }; the effect isn't there any more → 404 { gone: true }.
 *
 * The effects are made by the VFX server, which runs modules an AI wrote. This server only takes pictures, sound and numbers from it, never code.
 *
 * Copies: what a character uses is kept in its folder when it is baked or exported, char/fx/<name>.json (the clip) and .wav, so it still looks the same
 * and can still be exported when the VFX workbench is off or the effect was deleted.
 */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { decodePng } from "./png.mjs";
import { isEffectKey } from "../shared/fx.js";

const fail = (status, message, more = {}) => Object.assign(new Error(message), { status, more });
const OFF = "特效工作台没开，看不到特效的画面（用 start.cmd 会两个一起开）";
const num = (v, lo, hi) => { const n = Number(v); if (!Number.isFinite(n) || n < lo || n > hi) throw fail(502, "特效工作台给的数据不对（两个工作台的版本可能不一样）"); return n; };
const int = (v, lo, hi) => Math.round(num(v, lo, hi));

/** ask the VFX server; the answer (JSON or wav) or an error he can read */
async function ask(ctx, where, { body, wav = false, ms = 30000 } = {}) {
  let r;
  try {
    r = await fetch(new URL(where, ctx.vfxUrl), { method: body ? "POST" : "GET", redirect: "error", signal: AbortSignal.timeout(ms), ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}) });
    if (wav && r.ok) return Buffer.from(await r.arrayBuffer());
  } catch (err) { throw err?.name === "TimeoutError" ? fail(504, "特效工作台太久没回应") : fail(503, OFF, { off: true }); }
  let j;
  try { j = await r.json(); } catch { throw fail(502, "特效工作台回的东西看不懂（两个工作台的版本可能不一样，重新启动试试）"); }
  if (!r.ok || !j.ok) throw fail(r.status >= 400 ? r.status : 502, /[一-鿿]/.test(j.error || "") ? j.error : "特效工作台还不会给特效（要和像素工作台一起更新、重新启动）", { ...(j.gone ? { gone: true } : {}), ...(j.silent ? { silent: true } : {}) });
  return j;
}

/** only what a clip has, every number checked */
function cleanClip(c) {
  const count = int(c.count, 1, 240), point = p => ({ x: int(p?.x, -2048, 2048), y: int(p?.y, -2048, 2048) }), pic = p => { if (typeof p !== "string" || !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(p)) throw fail(502, "特效工作台给的图不对"); return p; };
  const t = c.travel;
  if (t && (!Array.isArray(t.path) || t.path.length !== count)) throw fail(502, "特效工作台给的数据不对");
  return {
    key: String(c.key), v: String(c.v), name: String(c.name || "").slice(0, 80), fps: num(c.fps, 1, 60), count, loop: Boolean(c.loop), w: int(c.w, 1, 1024), h: int(c.h, 1, 1024),
    marks: Object.fromEntries(["body", "ground", "hand", "part"].map(k => [k, point(c.marks?.[k])])), ax: int(c.ax, -2048, 2048), ay: int(c.ay, -2048, 2048),
    hit: (Array.isArray(c.hit) ? c.hit : []).map(n => int(n, 0, count - 1)), hitFrame: int(c.hitFrame ?? -1, -1, count - 1),
    travel: t ? { path: t.path.map(p => [int(p?.[0], -2048, 2048), int(p?.[1], -2048, 2048)]), frames: int(t.frames, 1, count), sec: num(t.sec, 0, 60), dist: num(t.dist, 0, 4096), speed: num(t.speed, 0, 1e6), angle: num(t.angle, -360, 360) } : null,
    trimStart: int(c.trimStart ?? 0, 0, 240), anchor: String(c.anchor || "").slice(0, 40), front: pic(c.front), back: c.back ? pic(c.back) : null
  };
}

// ─── copies ────────────────────────────────────────────────────────────────────

const kept = new Map();   // "clip|key|v", "wav|key|v": what came last, so the page doesn't fetch the same again
const remember = (k, v) => { kept.delete(k); kept.set(k, v); if (kept.size > 200) kept.delete(kept.keys().next().value); return v; };
const copyOf = (dir, key, ext) => path.join(dir, "char", "fx", `${createHash("sha1").update(key).digest("hex").slice(0, 16)}.${ext}`);

function savedClip(dir, key) {
  try { const c = JSON.parse(fs.readFileSync(copyOf(dir, key, "json"), "utf8")); return c.key === key ? cleanClip(c) : null; } catch { return null; }
}
function savedSound(dir, key) { try { return fs.readFileSync(copyOf(dir, key, "wav")); } catch { return null; } }

async function liveClip(ctx, key) { const c = cleanClip(await ask(ctx, `/api/pp/clip?key=${encodeURIComponent(key)}`)); return remember(`clip|${key}|${c.v}`, c); }
async function liveSound(ctx, key, v) {
  const id = `wav|${key}|${v}`;
  if (v && kept.has(id)) return kept.get(id);
  let wav;
  try { wav = await ask(ctx, `/api/pp/sound?key=${encodeURIComponent(key)}`, { wav: true }); } catch (err) { if (!err.more?.silent) throw err; wav = null; }
  return v ? remember(id, wav) : wav;
}

/**
 * The effects a character uses, for baking and exporting: → { clips: Map key → clip, sounds: Map key → wav (Buffer), off, missing: Set of keys }.
 * As they are now; the ones that can't be had come from the copies. dir: the asset's folder, the copies there are brought up to date.
 * soundKeys: the ones whose sound is wanted too; save: false = only look, the copies stay as they are.
 */
export async function clipsFor(ctx, dir, keys, soundKeys = [], { save = true } = {}) {
  const clips = new Map(), sounds = new Map(), missing = new Set(), stale = new Set();
  let off = false;
  for (const key of new Set(keys)) {
    if (!isEffectKey(key)) continue;
    const had = savedClip(dir, key);
    let c = null, wav;
    if (!off) {
      try { c = await liveClip(ctx, key); if (soundKeys.includes(key)) wav = await liveSound(ctx, key, c.v); } catch (err) { if (err.more?.off || err.status === 504) off = true; c = null; }
    }
    if (c) {
      if (save && (had?.v !== c.v || (wav && !savedSound(dir, key)))) {
        fs.mkdirSync(path.join(dir, "char", "fx"), { recursive: true });
        fs.writeFileSync(copyOf(dir, key, "json"), JSON.stringify(c));
        if (wav) fs.writeFileSync(copyOf(dir, key, "wav"), wav);
        else fs.rmSync(copyOf(dir, key, "wav"), { force: true });
      }
    } else if (had) { c = had; stale.add(key); wav = soundKeys.includes(key) ? savedSound(dir, key) : null; }
    if (c) { clips.set(key, c); if (wav) sounds.set(key, wav); } else missing.add(key);
  }
  return { clips, sounds, off, missing, stale };
}

/** copies of effects nobody on this character uses any more */
export function dropCopies(dir, keys) {
  const keep = new Set(keys.flatMap(k => ["json", "wav"].map(e => path.basename(copyOf(dir, k, e))))), at = path.join(dir, "char", "fx");
  if (!fs.existsSync(at)) return;
  for (const f of fs.readdirSync(at)) if (/^[0-9a-f]{16}\.(json|wav)$/.test(f) && !keep.has(f)) fs.rmSync(path.join(at, f), { force: true });
  if (!keep.size) try { fs.rmdirSync(at); } catch { /* something else is in there */ }
}

/** the strips of a clip as pixels: { front: rgba, back: rgba | null } */
export function clipPixels(clip) {
  const read = url => {
    if (!url) return null;
    const im = decodePng(Buffer.from(url.slice(url.indexOf(",") + 1), "base64"));
    if (im.w !== clip.w * clip.count || im.h !== clip.h) throw fail(502, `特效「${clip.name}」的图和它的数据对不上`);
    return new Uint8ClampedArray(im.rgba);
  };
  return { front: read(clip.front), back: read(clip.back) };
}

// ─── routes ────────────────────────────────────────────────────────────────────

export async function handleFxApi(req, res, url, ctx) {
  const { sendJson, store } = ctx, what = `${req.method || "GET"} ${url.pathname}`, q = url.searchParams;
  const key = q.get("key") || "", v = q.get("v") || "", id = q.get("id") || "";
  const copies = /^[a-z0-9_-]+$/i.test(id) && store.readAsset(id) ? store.assetDir(id) : null;
  try {
    if (what === "GET /api/fx/effects") {
      const j = await ask(ctx, "/api/pp/effects");
      sendJson(res, 200, { ok: true, items: Array.isArray(j.items) ? j.items : [] });
      return true;
    }
    if (what === "GET /api/fx/clip" || what === "GET /api/fx/sound") {
      if (!isEffectKey(key)) throw fail(400, "特效的名字不对");
      const clip = what.endsWith("clip");
      let out, saved = false;
      try { out = clip ? (v && kept.get(`clip|${key}|${v}`)) || await liveClip(ctx, key) : await liveSound(ctx, key, v); } catch (err) {
        out = copies && (clip ? savedClip(copies, key) : savedSound(copies, key));
        if (!out) throw err;
        saved = err.more?.gone ? "gone" : "off";
      }
      if (clip) sendJson(res, 200, { ok: true, ...out, ...(saved ? { saved: true, [saved]: true } : {}) });
      else if (!out) throw fail(404, "这个特效没有声音", { silent: true });
      else { res.writeHead(200, { "Content-Type": "audio/wav", "Content-Length": out.length, "Cache-Control": "no-store" }); res.end(out); }
      return true;
    }
    if (what === "POST /api/fx/new") {
      if (!/^application\/json\b/i.test(req.headers["content-type"] || "")) throw fail(415, "要用 JSON");
      const b = (await ctx.readJsonBody(req)) || {}, from = b.from ?? null;
      if (from !== null && !isEffectKey(from)) throw fail(400, "特效的名字不对");
      const j = await ask(ctx, "/api/pp/effects/new", { body: { from, name: String(b.name || "").slice(0, 60) } });
      sendJson(res, 200, { ok: true, item: j.item });
      return true;
    }
    if (what === "GET /api/fx/stage") {
      const origin = req.headers.origin, vfx = new URL(ctx.vfxUrl).origin;
      if (origin && origin !== vfx && origin !== `http://${req.headers.host}`) throw fail(403, "只有特效工作台能看");
      res.setHeader("Vary", "Origin");
      if (origin === vfx) res.setHeader("Access-Control-Allow-Origin", vfx);
      if (!copies) throw fail(404, "找不到这个素材");
      sendJson(res, 200, await (await import("./rig-routes.mjs")).stageOf(ctx, id, String(q.get("act") || "")));
      return true;
    }
  } catch (err) {
    if (!err.status) console.error(err);
    sendJson(res, err.status || 500, { ok: false, ...(err.more || {}), error: err.message || String(err) });
    return true;
  }
  return false;
}
