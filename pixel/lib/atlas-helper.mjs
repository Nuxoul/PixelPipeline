/** A helper of a 合批 (lib/atlas-build.mjs helpers()): { n, item } → the character's frames, { n, png } → PNG bytes. Answers { n, v } | { n, error } */
import { parentPort } from "node:worker_threads";
import { itemOf } from "./atlas-build.mjs";
import { encodePng } from "./png.mjs";

const pixelsOf = it => it.animations.flatMap(a => [...a.frames, ...(a.layers ? [...a.layers.back, ...a.layers.front] : [])]).map(f => (f.px || f).rgba?.buffer).filter(Boolean);
parentPort?.on("message", ({ n, item, png }) => {
  try {
    if (item) { const v = itemOf(item); parentPort?.postMessage({ n, v }, [...new Set(pixelsOf(v))]); return; }
    const b = encodePng(png.w, png.h, png.rgba);
    parentPort?.postMessage({ n, v: b });
  } catch (err) { parentPort?.postMessage({ n, error: err?.message || String(err) }); }
});
parentPort?.postMessage({ up: true });
