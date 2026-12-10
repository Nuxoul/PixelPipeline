/**
 * 合批 step by step, also for a hundred characters with every frame (lib/atlas-worker.mjs runs it, without a worker it runs here):
 *   add(one)          one character or picture as server.mjs packed() gives it ({ asset, files: Map name → bytes }): its frames, kept small. → promise
 *   help = { item(one), png(w, h, rgba) } (lib/atlas-worker.mjs: other threads do it); without: here
 *   finish(job)       job = { name, effects, options, dir }: packs, then writes everything into dir (an empty folder), page after page.
 *                     → { summary, files: [path, in the order of shared/atlas.js] }
 * say({ step, i, n, … }) tells how far it is, stopped() → true ends it (throws STOPPED).
 * The files are byte for byte the ones shared/atlas.js makes in one go: only a page is drawn when it is written, and a frame is kept without its empty edges.
 */
import fs from "node:fs";
import path from "node:path";
import { buildAtlasExport } from "../shared/atlas.js";
import { framesOf, assetGrip, assetAim } from "./export-frames.mjs";
import { encodePngAsync } from "./png.mjs";
import { Worker } from "node:worker_threads";
import os from "node:os";
import { clipPixels } from "./fx-routes.mjs";

export const STOPPED = "合批停下了";
const AT_ONCE = 3, FILES_AT_ONCE = 16;

/** a frame without its edges that are all zeros (exactly those: a transparent pixel with a colour is kept) */
function small(f) {
  const { w, h, rgba } = f;
  if (!rgba || rgba.byteOffset % 4) return f;
  const px = new Uint32Array(rgba.buffer, rgba.byteOffset, w * h);
  let x0 = w, x1 = -1, y0 = h, y1 = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let a = -1, b = -1;
    for (let x = 0; x < w; x++) if (px[row + x]) { a = x; break; }
    if (a < 0) continue;
    for (let x = w - 1; x >= a; x--) if (px[row + x]) { b = x; break; }
    if (a < x0) x0 = a;
    if (b > x1) x1 = b;
    if (y < y0) y0 = y;
    y1 = y;
  }
  const tw = x1 < 0 ? 0 : x1 - x0 + 1, th = x1 < 0 ? 0 : y1 - y0 + 1, out = new Uint8ClampedArray(tw * th * 4);
  for (let y = 0; y < th; y++) out.set(rgba.subarray(((y0 + y) * w + x0) * 4, ((y0 + y) * w + x0 + tw) * 4), y * tw * 4);
  return { w, h, px: { x: x1 < 0 ? 0 : x0, y: x1 < 0 ? 0 : y0, w: tw, h: th, rgba: out } };
}

/** one character or picture → what shared/atlas.js wants of it, its frames without their empty edges */
export function itemOf({ asset, files }) {
  const animations = framesOf(asset, f => { const b = files.get(f); return b ? Buffer.from(b) : null; }), grip = assetGrip(asset, animations), aim = assetAim(asset, animations, grip);
  // (a single picture stays whole: a weapon is mirrored from it)
  if (asset.animations?.length) for (const a of animations) { a.frames = a.frames.map(small); if (a.layers) a.layers = { back: a.layers.back.map(small), front: a.layers.front.map(small) }; }
  return { asset: { id: asset.id, name: asset.name, pivot: asset.pivot, ...(grip ? { grip, aim } : {}) }, animations };
}

export function atlasBuilder(say = () => {}, stopped = () => false, help = null) {
  const items = [], coming = [];
  const check = () => { if (stopped()) throw new Error(STOPPED); };
  return {
    add(one) {
      check();
      const k = items.length;
      items.push(null);
      const p = help ? help.item(one).then(it => { items[k] = it; }) : Promise.resolve().then(() => { items[k] = itemOf(one); });
      coming.push(p);
      return p;
    },
    async finish({ name, effects, options, dir }) {
      await Promise.all(coming);
      check();
      const seen = effects ? new Map([...effects].map(([k, e]) => [k, { clip: e.clip, ...clipPixels(e.clip), wav: e.wav && Buffer.from(e.wav) }])) : undefined;
      say({ step: "pack", i: 0, n: 0 });
      const r = buildAtlasExport({ name, items, ...(seen ? { effects: seen } : {}), options: { ...options, lazy: true, say: x => { check(); say(x); } } });
      items.length = 0;   // (the pages have what they need)
      const out = r.files.map(f => f.path), inside = p => { const full = path.resolve(dir, p); return full.startsWith(path.resolve(dir) + path.sep) ? full : null; };
      const write = async (p, data) => { const full = inside(p); if (!full) return; await fs.promises.mkdir(path.dirname(full), { recursive: true }); await fs.promises.writeFile(full, data); };
      // the pages: each drawn and made into a PNG once, also when several engines have the same one
      const pages = new Map();
      for (const f of r.files) if (f.kind === "image") { const k = f.draw || f; if (!pages.has(k)) pages.set(k, { f, paths: [] }); pages.get(k).paths.push(f.path); }
      let done = 0;
      const one = async ({ f, paths }) => {
        check();
        const rgba = f.draw ? f.draw() : f.rgba, png = await (help ? help.png(f.width, f.height, rgba) : encodePngAsync(f.width, f.height, rgba));
        for (const p of paths) await write(p, png);
        say({ step: "pages", i: ++done, n: pages.size });
      };
      await pool([...pages.values()], help?.n ? help.n + 1 : AT_ONCE, one);
      // the rest: text and sounds, a great many small files
      const rest = r.files.filter(f => f.kind !== "image");
      let n = 0;
      await pool(rest, FILES_AT_ONCE, async f => { check(); await write(f.path, f.kind === "audio" ? f.data : f.make ? f.make() : f.text); if (++n % 200 === 0 || n === rest.length) say({ step: "files", i: n, n: rest.length }); });
      return { summary: r.summary, files: out };
    }
  };
}

/**
 * Threads that read frames and make PNGs (lib/atlas-helper.mjs), as many as there are cores to spare. → { n, item(one), png(w, h, rgba), close() } or null
 * One that dies: what it had is done here.
 */
export async function helpers() {
  const n = Math.max(1, Math.min(6, (os.availableParallelism?.() || os.cpus().length) - 4)), crew = [];
  for (let i = 0; i < n; i++) {
    try {
      const w = new Worker(new URL("./atlas-helper.mjs", import.meta.url)), h = { w, busy: 0, jobs: new Map(), dead: false };
      await new Promise((ok, no) => { w.once("message", m => (m.up ? ok() : no(new Error("?")))); w.once("error", no); });
      w.on("message", m => { const j = h.jobs.get(m.n); if (!j) return; h.jobs.delete(m.n); h.busy--; m.error ? j.no(new Error(m.error)) : j.ok(m.v); });
      const gone = () => { if (h.dead) return; h.dead = true; for (const j of h.jobs.values()) j.again(); h.jobs.clear(); };
      w.on("error", gone); w.on("exit", gone);
      crew.push(h);
    } catch { break; }
  }
  if (!crew.length) return null;
  let jobN = 0;
  const send = (msg, transfer, here) => new Promise((ok, no) => {
    const h = crew.filter(x => !x.dead).sort((a, b) => a.busy - b.busy)[0];
    if (!h) { try { ok(here()); } catch (err) { no(err); } return; }
    const k = ++jobN;
    h.busy++;
    h.jobs.set(k, { ok, no, again: () => { try { ok(here()); } catch (err) { no(err); } } });
    h.w.postMessage({ n: k, ...msg }, transfer);
  });
  return {
    n: crew.length,
    item: one => send({ item: one }, [], () => itemOf(one)),
    // (the page's pixels go over, not a copy of them)
    png: (w, h, rgba) => send({ png: { w, h, rgba } }, rgba.byteOffset === 0 && rgba.byteLength === rgba.buffer.byteLength ? [rgba.buffer] : [], () => { throw new Error("一个出图的线程停了，再合一次"); }),
    close: () => Promise.all(crew.map(h => h.w.terminate().catch(() => null)))
  };
}

/** f on every one of list, at most k at once; the first error ends it */
async function pool(list, k, f) {
  let next = 0, failed = null;
  const run = async () => { while (!failed && next < list.length) { const x = list[next++]; try { await f(x); } catch (err) { failed ||= err; } } };
  await Promise.all(Array.from({ length: Math.min(k, list.length) }, run));
  if (failed) throw failed;
}
