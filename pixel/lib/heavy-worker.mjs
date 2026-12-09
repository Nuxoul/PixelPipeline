/** One worker of heavy.mjs: { n, name, args } → { n, v } or { n, error } */
import { parentPort } from "node:worker_threads";
import { createHash } from "node:crypto";
import * as JOBS from "./heavy-jobs.mjs";
import { KINDS } from "../shared/bodies.js";

// the modules of shared/ remember what they found out about a picture by the object it is in: the same picture as before is the same object here, too
const seen = new Map();
function same(x, deep = 0) {
  if (!x || typeof x !== "object" || deep > 4) return x;
  if (ArrayBuffer.isView(x)) {
    if (x.byteLength < 64 || x.byteLength > 2e6) return x;
    const k = `${x.constructor.name}${createHash("sha1").update(Buffer.from(x.buffer, x.byteOffset, x.byteLength)).digest("base64")}`, had = seen.get(k) || x;
    seen.delete(k); seen.set(k, had);
    if (seen.size > 400) seen.delete(seen.keys().next().value);
    return had;
  }
  if (Array.isArray(x)) { if (x.length < 60) for (let i = 0; i < x.length; i++) x[i] = same(x[i], deep + 1); } else if (!(x instanceof Map)) for (const k of Object.keys(x)) x[k] = same(x[k], deep + 1);
  return x;
}
// (start.mjs --check loads every file here outside of a worker, before a restart: then there is no parentPort)
parentPort?.on("message", ({ n, name, args }) => {
  try { parentPort.postMessage({ n, v: JOBS[name](...args.map(a => same(a))) }); } catch (err) { parentPort.postMessage({ n, error: { message: err?.message || String(err), ...(err?.status ? { status: err.status } : {}), ...(err?.more ? { more: err.more } : {}) } }); }
});
// (the nets: in here nobody waits for them)
await Promise.all(KINDS.map(k => Promise.resolve(k.ready?.()).catch(() => null)));
parentPort?.postMessage({ up: true });
