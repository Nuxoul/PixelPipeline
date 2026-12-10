/**
 * Heavy work (poses, cutting, baking, pictures, exports) without keeping the pages waiting. The functions are in heavy-jobs.mjs: what goes in decides what comes out, they touch no file.
 * They run in worker threads (heavy-worker.mjs); without workers, or when one fails, here in the main thread as before. Results are kept by what went in.
 *   now(name, …args)        the result, at once. Not known yet: inside calmly() or retry() the work is ordered and everything starts again when it is there; elsewhere it is done here
 *   ask(name, …args)        → promise of it
 *   calmly(f)               f: not async, reads, checks, calls now(), and writes only after its last now(). It runs from the start again until everything is known, so between reading
 *                           and writing nothing can come in between, as if it had been done in one go
 *   each(list, f)           in such an f: all of the list is ordered together, not one after the other
 *   retry(f)                the same for an async f that only reads until it calls commit(): a whole question of an AI (mcp-routes.mjs)
 *   commit()                from here on something is written or paid for: not from the start again, what is still missing is done here. (undoable, start … call it)
 *   cold(err)               in a catch: this is only "not known yet", it must go on up
 *   apart(f)                f not as a part of the question it was started in
 *   as(page, f)             who asks: pages come first. turn(): an AI waits here, one piece at a time, and whatever the pages want goes in between
 */
import os from "node:os";
import { Worker } from "node:worker_threads";
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import * as JOBS from "./heavy-jobs.mjs";

const MOST = 128e6, SIZE = process.env.PP_WORKERS !== undefined ? Math.max(0, +process.env.PP_WORKERS || 0) : Math.max(1, Math.min(4, os.cpus().length - 2)), LONG = 120000;
const who = new AsyncLocalStorage(), tries = new AsyncLocalStorage();

// ─── what went in, as a word ───────────────────────────────────────────────────

const bytes = v => (v instanceof ArrayBuffer ? Buffer.from(v) : ArrayBuffer.isView(v) ? Buffer.from(v.buffer, v.byteOffset, v.byteLength) : null);
function digest(v) {
  const h = createHash("sha1"), raw = [];
  const text = JSON.stringify(v, function (k) {
    const x = this[k], b = x && typeof x === "object" ? bytes(x) : null;   // (a Buffer would have become a list of numbers here)
    if (b) { raw.push(b); return `\u0001${x.constructor.name === "Buffer" ? "Uint8Array" : x.constructor.name}${b.length}`; }
    if (x instanceof Map) return ["\u0001Map", ...x];
    return typeof x === "number" && !Number.isFinite(x) ? `\u0001${x}` : x;
  });
  h.update(text ?? "undefined");
  for (const b of raw) h.update(b);
  return h.digest("base64");
}
const size = v => { let n = 0; const walk = x => { if (!x || typeof x !== "object") { n += typeof x === "string" ? 2 * x.length : 8; return; } const b = bytes(x); if (b) n += b.length; else for (const y of x instanceof Map ? [...x.values()] : Object.values(x)) { n += 16; walk(y); } }; walk(v); return n; };

const known = new Map();   // key → { v | error, size }, the oldest first
let total = 0;
function keep(key, r) {
  if (known.has(key)) total -= known.get(key).size;
  known.delete(key);
  r.size = r.error ? 200 : size(r.v); total += r.size;
  known.set(key, r);
  for (const [k, x] of known) { if (total <= MOST || k === key) break; known.delete(k); total -= x.size; }
}
/** (nobody gets the kept one itself: a list that is changed later would be wrong for the next one) */
const give = r => { if (r.error) throw Object.assign(new Error(r.error.message), r.error); return structuredClone(r.v); };
const wrong = err => ({ message: err?.message || String(err), ...(err?.status ? { status: err.status } : {}), ...(err?.more ? { more: err.more } : {}) });
/** done here */
function here(key, name, args) {
  let r;
  try { r = { v: JOBS[name](...args) }; } catch (err) { r = { error: wrong(err) }; }
  keep(key, r);
  return r;
}

// ─── the workers ───────────────────────────────────────────────────────────────

const crew = [], waiting = [[], []], running = new Map();   // waiting: pages, AIs; running: key → job
let off = !SIZE, lost = 0, jobN = 0;
function hire() {
  const w = { job: null, up: false, t: null };
  try { w.t = new Worker(new URL("./heavy-worker.mjs", import.meta.url)); } catch (err) { console.error(err); off = true; return; }
  w.t.unref();
  const gone = err => {
    const i = crew.indexOf(w);
    if (i < 0) return;
    crew.splice(i, 1); clearTimeout(w.timer);
    if (err) console.error("worker:", err.message || err);
    if (w.job) { const j = w.job; w.job = null; end(j, null); }
    if (++lost > 5 || !w.up) { if (!crew.length) { off = true; for (const j of waiting.flat()) end(j, null); waiting[0].length = waiting[1].length = 0; } } else hire();
    next();
  };
  w.t.on("message", m => {
    if (m.up) { w.up = true; next(); return; }
    const j = w.job;
    if (!j || m.n !== j.n) return;
    w.job = null; clearTimeout(w.timer); end(j, m.error ? { error: m.error } : { v: m.v }); next();
  });
  w.t.on("error", gone); w.t.on("exit", () => gone(null));
  crew.push(w);
}
/** at the start of the server: with the code that is there now. (Loaded later, after an update, they would be newer than this thread) */
export function startWorkers() { if (!off && !crew.length) for (let i = 0; i < SIZE; i++) hire(); }
function end(j, r) { running.delete(j.key); if (r) keep(j.key, r); else here(j.key, j.name, j.args); j.done(); }
function next() {
  for (;;) {
    const free = crew.find(w => w.up && !w.job), ais = crew.filter(w => w.job && !w.job.page).length;
    // (one stays free for the pages)
    const j = free && (waiting[0].shift() || (crew.length < 2 || ais < crew.length - 1 ? waiting[1].shift() : null));
    if (!j) return;
    free.job = j;
    free.timer = setTimeout(() => { console.error(`worker: ${j.name} takes too long`); free.t.terminate(); }, LONG); free.timer.unref();
    try { free.t.postMessage({ n: j.n, name: j.name, args: j.args }); } catch (err) { console.error(err); clearTimeout(free.timer); free.job = null; end(j, null); }
  }
}
function order({ key, name, args }) {
  const page = who.getStore()?.page === true, had = running.get(key);
  if (had) { if (page && !had.page) { had.page = true; const i = waiting[1].indexOf(had); if (i >= 0) { waiting[1].splice(i, 1); waiting[0].push(had); next(); } } return had.end; }
  const j = { key, name, args, page, n: ++jobN };
  j.end = new Promise(ok => { j.done = ok; });
  // (workers that aren't up yet: the job waits for them, unless there are none)
  if (off || !crew.length) { here(key, name, args); return Promise.resolve(); }
  running.set(key, j); waiting[page ? 0 : 1].push(j); next();
  return j.end;
}

// ─── asking ────────────────────────────────────────────────────────────────────

class Cold extends Error { constructor() { super("not known yet"); this.cold = true; } }
export const cold = err => { if (err?.cold) throw err; };
let list = null;   // what is missing in the calmly() that runs now

export function now(name, ...args) {
  const key = `${name}|${digest(args)}`, had = known.get(key);
  if (had) { known.delete(key); known.set(key, had); return give(had); }
  const miss = list || (tries.getStore()?.open ? tries.getStore().miss : null);
  if (miss && !off && crew.length) { miss.push({ key, name, args }); throw new Cold(); }
  return give(here(key, name, args));
}
export async function ask(name, ...args) {
  const key = `${name}|${digest(args)}`;
  if (!known.has(key)) await order({ key, name, args });
  return give(known.get(key) || here(key, name, args));
}
export function each(items, f) {
  const out = [];
  let c = null;
  for (const x of items) try { out.push(f(x)); } catch (err) { if (!err?.cold) throw err; c = err; }
  if (c) throw c;
  return out;
}
export async function calmly(f) {
  for (let n = 0; n < 30; n++) {
    // (something is being changed already: what was prepared for it is known, and nobody comes in between)
    if (n || tries.getStore()?.open !== false) await turn();
    const was = list, miss = list = [];
    try { const r = f(); if (!miss.length) return r; } catch (err) { if (!miss.length) throw err; } finally { list = was; }
    await Promise.all(miss.map(order));
  }
  return f();   // (somebody changes it all the time: done here)
}
export async function retry(f) {
  const t = { open: true, miss: [] };
  for (let n = 0; n < 30; n++) {
    t.miss = [];
    try { const r = await tries.run(t, f); if (!t.open || !t.miss.length) return r; } catch (err) { if (!t.open || !t.miss.length) throw err; }
    await Promise.all(t.miss.map(order)); await turn();
  }
  t.open = false;
  return tries.run(t, f);
}
export function commit() {
  if (list) { if (list.length) throw new Cold(); list = null; }
  const t = tries.getStore();
  if (t?.open) { if (t.miss.length) throw new Cold(); t.open = false; }
}

// ─── pages first ───────────────────────────────────────────────────────────────

export const as = (page, f) => who.run({ page }, f);
/** f on its own, not as a part of the question that started it (a job that goes on after the answer: lib/atlas-job.mjs) */
export const apart = f => who.exit(() => tries.exit(f));
const line = [];
let going = false;
function step() { const f = line.shift(); if (!f) { going = false; return; } f(); setImmediate(step); }
/** one piece of an AI's work, then whatever came in meanwhile, then the next piece */
export const turn = () => (who.getStore()?.page !== false ? Promise.resolve() : new Promise(ok => { line.push(ok); if (!going) { going = true; setImmediate(step); } }));
/** for tests and for GET /api/info */
export const heavyState = () => ({ workers: crew.filter(w => w.up).length, off, jobs: running.size, waiting: waiting[0].length + waiting[1].length, kept: known.size, mb: Math.round(total / 1e5) / 10 });
