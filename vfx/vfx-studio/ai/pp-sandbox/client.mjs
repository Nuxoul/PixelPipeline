/**
 * AI-written effect code, from the servers' side (PixelPipeline addition). No server process ever imports such a module: it goes as text to one helper process (helper.mjs)
 * that has no files, no network, no environment and no way to start anything, and pictures, sound and numbers come back. They are checked here like something from
 * a stranger: the helper may have been taken over by what it runs.
 *   describeModules([{ kind, id, source }])            → [{ meta, does } | { error }], kept by the text of the module
 *   checkModule(source, kind, { customAudio, ms, signal }) → { ok, meta } | { ok: false, error, cancelled? }     what runSandboxTest gave
 *   renderInHelper({ project, palettes, modules, audio })  → { render, audio } as renderClip / bakeClipAudio give them;  frameInHelper, textureInHelper: the small ones
 *   EXPORT_MS, PREVIEW_MS                              how long a module may take: nobody waits long for a preview. One that didn't finish twice isn't asked again until it changes
 *   whyNot()                                           → null | why this computer can't run it, as a sentence
 *   stopHelper()                                       for tests and tools that want to end
 * This Node can't lock it up (too old): AI-written code isn't run at all, and the message says what is missing.
 */
import fs from "node:fs";
import path from "node:path";
import { spawn, execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { CARD_SIZE } from "../../sdk/core/pp-card-frames.js";

const HERE = path.dirname(fileURLToPath(import.meta.url)), STUDIO = path.join(HERE, "..", ".."), [major, minor] = process.versions.node.split(".").map(Number), WIN = process.platform === "win32";
const START_MS = 15000, MAX_ANSWER = 300 * 1024 * 1024, MAX_HEAD = 10 * 1024 * 1024, MAX_RSS = 900 * 1024 * 1024, IDLE_MS = 5 * 60000;
export const EXPORT_MS = 30000, PREVIEW_MS = 3000;
const no = (message, more = {}) => Object.assign(new Error(message), more);

/** the same permission model under its old name before Node 23.5 / 22.13 */
const PERMISSION = major > 23 || (major === 23 && minor >= 5) || (major === 22 && minor >= 13) ? "--permission" : "--experimental-permission";
export const helperArgs = (entry = path.join(HERE, "helper.mjs"), more = []) => [PERMISSION, ...[path.join(STUDIO, "sdk"), HERE, path.join(STUDIO, "ai", "sandbox-worker.mjs"), entry, ...more].map(f => `--allow-fs-read=${fs.realpathSync(f)}${fs.statSync(f).isDirectory() ? path.sep : ""}`), "--disallow-code-generation-from-strings", "--experimental-vm-modules", "--frozen-intrinsics", "--no-addons", "--disable-proto=delete", "--no-warnings", "--max-old-space-size=384", "--max-semi-space-size=16", fs.realpathSync(entry)];
/** empty. (Windows puts some names back in by itself when they are missing, so they are there with nothing in them; without SystemRoot nothing starts) */
export const helperEnv = () => (WIN ? { SystemRoot: process.env.SystemRoot || "C:\\Windows", ...Object.fromEntries(["HOMEDRIVE", "HOMEPATH", "LOGONSERVER", "PATH", "SYSTEMDRIVE", "TEMP", "USERDOMAIN", "USERNAME", "USERPROFILE", "WINDIR"].map(k => [k, "-"])) } : {});

// ─── the process ───────────────────────────────────────────────────────────────

let child = null, n = 0, refused = null;

/** how much memory a process has; null = can't be told here */
const rss = pid => new Promise(ok => {
  if (process.platform === "linux") return fs.readFile(`/proc/${pid}/statm`, "utf8", (e, t) => ok(e ? null : Number(t.split(" ")[1]) * 4096));
  if (WIN) return execFile("tasklist", ["/fi", `PID eq ${pid}`, "/fo", "csv", "/nh"], { windowsHide: true, timeout: 4000 }, (e, t) => { const m = /"([\d.,\s\u00a0]+)\s*K"/i.exec(t || ""); ok(m ? Number(m[1].replace(/\D/g, "")) * 1024 : null); });
  execFile("ps", ["-o", "rss=", "-p", String(pid)], { timeout: 4000 }, (e, t) => ok(e ? null : Number(t) * 1024));
});

function end(c, err) {
  if (c.over) return;
  c.over = true;
  if (child === c) child = null;
  clearTimeout(c.idle);
  try { c.p.kill("SIGKILL"); } catch { /* gone */ }
  c.failed(err);
  for (const w of c.waiting.values()) w.reject(err);
  c.waiting.clear();
}

function start() {
  const p = spawn(process.execPath, helperArgs(), { env: helperEnv(), cwd: path.join(STUDIO, "sdk"), stdio: ["pipe", "pipe", "pipe"], windowsHide: true }), c = { p, waiting: new Map(), over: false, err: "" };
  c.ready = new Promise((ok, bad) => { c.isReady = ok; c.failed = bad; });
  c.ready.catch(() => {});
  const clock = setTimeout(() => end(c, no("特效的保护进程没有起来")), START_MS);
  let chunks = [], size = 0;
  const peek = k => { let b = chunks[0]; if (b.length < k) { b = Buffer.concat(chunks); chunks = [b]; } return b; };
  p.stdout.on("data", d => {
    chunks.push(d); size += d.length;
    while (size >= 4) {
      const h = peek(4).readUInt32LE(0);
      if (h > MAX_HEAD) return end(c, no("特效的代码回了太多东西，停掉了"));
      if (size < 8 + h) break;
      const b = peek(8 + h).readUInt32LE(4 + h);
      if (8 + h + b > MAX_ANSWER) return end(c, no("特效的代码回了太多东西，停掉了"));
      if (size < 8 + h + b) break;
      const all = Buffer.concat(chunks);
      let m;
      try { m = JSON.parse(all.toString("utf8", 4, 4 + h)); } catch { return end(c, no("特效的保护进程回的东西看不懂，停掉了")); }
      const bytes = b ? all.subarray(8 + h, 8 + h + b) : null, rest = all.subarray(8 + h + b);
      chunks = rest.length ? [rest] : []; size = rest.length;
      if (m?.ready === true) { clearTimeout(clock); c.isReady(); continue; }
      if (Array.isArray(m?.missing)) { refused = `这台电脑的 Node（${process.versions.node}）不能把 AI 写的特效代码关起来跑（缺：${m.missing.map(x => String(x).slice(0, 80)).join("；").slice(0, 300)}），所以不跑。装 Node 24 就行`; clearTimeout(clock); return end(c, no(refused, { refused: true })); }
      const w = c.waiting.get(m?.n);
      if (w) { c.waiting.delete(m.n); w.resolve({ m, bytes }); }
    }
  });
  p.stderr.on("data", d => { if (c.err.length < 4000) c.err += d; });
  p.stdin.on("error", () => {});
  p.on("error", e => { clearTimeout(clock); end(c, no(`特效的保护进程起不来：${e.message}`)); });
  p.on("exit", code => {
    clearTimeout(clock);
    // (an old Node doesn't know the switches and leaves at once)
    if (!c.over && /bad option|not allowed|is not recognized/i.test(c.err)) refused = `这台电脑的 Node（${process.versions.node}）太旧，不能把 AI 写的特效代码关起来跑，所以不跑。装 Node 24 就行`;
    end(c, refused ? no(refused, { refused: true }) : no(`特效的代码让保护进程停掉了（${code ?? "被结束"}）`, { died: true }));
  });
  for (const s of [p, p.stdin, p.stdout, p.stderr]) s.unref?.();
  return c;
}

let line = Promise.resolve();
/** one after the other: a job has the whole process */
function ask(message, { ms = EXPORT_MS, signal = null } = {}) {
  const run = async () => {
    if (refused) throw no(refused, { refused: true });
    if (signal?.aborted) throw no("已取消", { cancelled: true });
    const c = child && !child.over ? child : (child = start()), id = ++n;
    clearTimeout(c.idle);
    for (const s of [c.p, c.p.stdout]) s.ref?.();
    const stop = () => end(c, no("已取消", { cancelled: true }));
    signal?.addEventListener("abort", stop, { once: true });
    let watch = null, clock = null, over = false;
    try {
      await c.ready;
      const got = new Promise((resolve, reject) => c.waiting.set(id, { resolve, reject })), head = Buffer.from(JSON.stringify({ n: id, ms, ...message }), "utf8"), len = Buffer.alloc(4);
      // it has a clock of its own; this one is for when that doesn't help
      clock = setTimeout(() => end(c, no("特效的代码跑了太久，停掉了", { timeout: true })), ms * 2 + 4000);
      const look = async () => { const m = await rss(c.p.pid); if (over) return; /* (the answer came while it was asked: it must not go on looking for good) */ if (m > MAX_RSS && !c.over) return end(c, no("特效的代码用了太多内存，停掉了", { memory: true })); if (!c.over) watch = setTimeout(look, WIN ? 250 : 60); };
      watch = setTimeout(look, WIN ? 250 : 60);
      len.writeUInt32LE(head.length);
      c.p.stdin.write(Buffer.concat([len, head]));
      return await got;
    } finally {
      over = true; clearTimeout(watch); clearTimeout(clock); signal?.removeEventListener("abort", stop);
      if (!c.over) { for (const s of [c.p, c.p.stdout]) s.unref?.(); c.idle = setTimeout(() => end(c, no("")), IDLE_MS); c.idle.unref(); }
    }
  }, r = line.then(run, run);
  line = r.catch(() => {});
  return r;
}
export function stopHelper() { if (child) end(child, no("停掉了")); }
process.on("exit", () => { try { child?.p.kill("SIGKILL"); } catch { /* gone */ } });

// ─── what comes back ───────────────────────────────────────────────────────────

const num = (v, lo, hi, d) => (typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d), text = (v, max) => (typeof v === "string" ? v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, " ").slice(0, max) : ""), KEY = /^[A-Za-z][\w-]{0,39}$/, BAD = new Set(["constructor", "prototype", "__proto__"]);
/** texts that the page shows: it writes some of them into its HTML. (The policy of the page doesn't let scripts in either) */
const shown = v => text(v, 400).replace(/[<>"'&`]/g, c => ({ "<": "＜", ">": "＞", '"': "”", "'": "’", "&": "＆", "`": "‘" })[c]);
/** a new object with nothing but plain data of it */
function data(v, deep = 0) {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string") return shown(v);
  if (typeof v === "boolean" || v === null) return v;
  if (typeof v !== "object" || deep > 4) return null;
  if (Array.isArray(v)) return v.slice(0, 64).map(x => data(x, deep + 1));
  return Object.fromEntries(Object.keys(v).filter(k => KEY.test(k) && !BAD.has(k)).slice(0, 40).map(k => [k, data(v[k], deep + 1)]));
}
const headOf = m => { if (typeof m.head !== "string") throw no(m.timeout ? "特效的代码跑了太久，停掉了" : text(m.error, 400) || "特效的代码没有结果", { timeout: Boolean(m.timeout), who: m.who, said: text(m.error, 400) }); const h = JSON.parse(m.head); if (!h || typeof h !== "object") throw no("特效的代码没有结果"); return h; };
const sha = s => createHash("sha256").update(s).digest("hex"), clean = list => list.map(m => ({ kind: String(m.kind), id: String(m.id), source: String(m.source) }));

// ─── the ones that hang ────────────────────────────────────────────────────────

const hung = new Map();   // text of the module (or of all that were used together, when nobody knows which it was) → the times it was given
const call = m => `「${shown(m.name || m.id)}」`;
async function careful(modules, ms, run) {
  const all = sha(modules.map(m => m.source).join("\u0000")), tired = k => (hung.get(k) || []).filter(x => x >= ms).length >= 2, one = modules.find(m => tired(sha(m.source)));
  if (one || tired(all)) throw no(`AI 素材${one ? call(one) : modules.map(call).join("、")}两次都没画完，改过之前不再画`, { asleep: true, asset: one ? { kind: one.kind, id: one.id } : null });
  try { return await run(); } catch (e) {
    if (!e.timeout && !e.memory && !e.died) throw e;
    const m = modules.length === 1 ? modules[0] : Number.isInteger(e.who) ? modules[e.who] : null, key = m ? sha(m.source) : all;
    const times = [...(hung.get(key) || []), e.timeout ? ms : Infinity].slice(-4);
    hung.delete(key); hung.set(key, times);
    if (hung.size > 500) hung.delete(hung.keys().next().value);
    throw no(`AI 素材${m ? call(m) : modules.map(call).join("、")}${modules.length > 1 && !m ? "里有一个" : ""}${e.timeout ? `画了超过 ${Math.round(ms / 100) / 10} 秒还没完` : e.memory ? "用了太多内存" : "让保护进程停掉了"}，停掉了`, { timeout: e.timeout, memory: e.memory, died: e.died, said: e.said, asset: m ? { kind: m.kind, id: m.id } : null });
  }
}

const known = new Map();   // kind + text of the module → what it is
export async function describeModules(list, opts) {
  const out = [];
  for (const m of clean(list)) {
    const key = sha(`${m.kind}|${m.id}|${m.source}`);
    if (!known.has(key)) {
      let r;
      try { const h = headOf((await careful([m], PREVIEW_MS, async () => { const q = await ask({ op: "describe", modules: [m], job: JSON.stringify({ op: "describe" }) }, { ms: PREVIEW_MS, ...opts }); headOf(q.m); return q; })).m), a = h.ok && Array.isArray(h.assets) ? h.assets[0] : null; r = a ? { meta: data(a.meta) || {}, does: (Array.isArray(a.does) ? a.does : []).filter(k => typeof k === "string" && KEY.test(k) && !BAD.has(k)).slice(0, 20) } : { error: text(h.error, 400) || "?" }; } catch (e) { r = { error: e.message }; if (e.refused || e.cancelled || e.timeout || e.memory || e.died || e.asleep) { out.push({ ...r, refused: Boolean(e.refused) }); continue; } }
      known.set(key, r);
      if (known.size > 500) known.delete(known.keys().next().value);
    }
    out.push(known.get(key));
  }
  return out;
}

/** can AI-written code be run on this computer? → null, or the sentence for him */
export async function whyNot() { const [r] = await describeModules([{ kind: "body", id: "try", source: "export default { id: 'try', name: 'try', draw() {} };" }]); return r.refused ? r.error : null; }

export async function checkModule(source, kind, { customAudio = false, contractCheck = null, ms = 2500, signal = null } = {}) {
  try {
    const h = headOf((await ask({ op: "check", modules: clean([{ kind, id: "new", source }]), job: JSON.stringify({ op: "check", kind, customAudio, contractCheck }) }, { ms, signal })).m);
    return h.ok === true && h.meta ? { ok: true, meta: data(h.meta) } : { ok: false, error: text(h.error, 2000) || "?" };
  } catch (e) { return e.cancelled ? { ok: false, cancelled: true, error: "已取消生成" } : { ok: false, error: e.timeout ? `Sandbox execution timed out after ${ms}ms (possible infinite loop)` : e.said || e.message, ...(e.refused ? { refused: true } : {}) }; }
}

const job = (op, modules, more, { ms, signal = null }) => careful(modules, ms, async () => { const { m, bytes } = await ask({ op, modules: clean(modules), job: JSON.stringify({ op, stages: modules.map(m => m.stage || null), ...more }) }, { ms, signal }); return { h: headOf(m), bytes }; });
/** the sizes of what is asked for, not more than a server can hold */
function sizes(project) {
  const W = project?.stage?.width, H = project?.stage?.height, N = project?.clip?.frameCount, size = W * H * 4;
  if (![W, H, N].every(v => Number.isInteger(v) && v > 0) || W > 1024 || H > 1024 || N > 600 || N * 2 * size > 200 * 1024 * 1024 || !Array.isArray(project.layers)) throw no("特效的大小不对");
  return { W, H, N, size };
}

/** where a layer is on the canvas (the frame with the handles on the stage): four whole numbers that are on it, else null */
function box(b, W, H) {
  const [minX, minY, maxX, maxY] = ["minX", "minY", "maxX", "maxY"].map(k => b?.[k]);
  return [minX, minY, maxX, maxY].every(Number.isInteger) && minX >= 0 && minY >= 0 && minX <= maxX && minY <= maxY && maxX < W && maxY < H ? { minX, minY, maxX, maxY } : null;
}

/** one frame → { front, back, layerBoundsById } */
export async function frameInHelper({ project, palettes = [], modules, frame, whitebox = false }, { ms = PREVIEW_MS, signal = null } = {}) {
  const { W, H, size } = sizes(project), { h, bytes } = await job("frame", modules, { project, palettes, frame, whitebox }, { ms, signal });
  if (h.ok !== true) throw no(text(h.error, 400) || "特效画不出来");
  if (bytes?.length !== 2 * size) throw no("特效的代码回的画面大小不对");
  const cut = at => new Uint8ClampedArray(Uint8Array.prototype.slice.call(bytes, at, at + size).buffer);
  const bounds = {}, told = h.bounds && typeof h.bounds === "object" ? h.bounds : {};
  for (const id of new Set(project.layers.flatMap(l => [l.id, l.parentCompositeId]))) if (typeof id === "string" && id !== "__proto__" && Object.hasOwn(told, id)) { const b = box(told[id], W, H); if (b) bounds[id] = b; }
  return { front: cut(0), back: cut(size), layerBoundsById: bounds };
}

/** the small picture of a texture → rgba */
export async function textureInHelper({ module, id, w, h: high, rgb }, { ms = PREVIEW_MS } = {}) {
  const { h, bytes } = await job("texture", [module], { palettes: [], id, w, h: high, rgb }, { ms });
  if (h.ok !== true || bytes?.length !== w * high * 4) throw no(text(h.error, 400) || "这个笔触画不出来");
  return new Uint8ClampedArray(Uint8Array.prototype.slice.call(bytes).buffer);
}

/** the looping picture of a reference card whose code is from outside → [rgba 128×128]. rgb: the seven colours */
export async function cardInHelper({ module, rgb, count = 24 }, { ms = PREVIEW_MS } = {}) {
  const size = CARD_SIZE * CARD_SIZE * 4, { h, bytes } = await job("card", [module], { rgb, count }, { ms }), n = (bytes?.length || 0) / size;
  if (h.ok !== true || !Number.isInteger(n) || n < 1 || n > count) throw no(text(h.error, 400) || "这张卡画不出来");
  return Array.from({ length: n }, (_, i) => new Uint8ClampedArray(Uint8Array.prototype.slice.call(bytes, i * size, (i + 1) * size).buffer));
}

export async function renderInHelper({ project, heard = null, palettes = [], modules, audio = false }, { ms = EXPORT_MS, signal = null } = {}) {
  const { W, H, N, size } = sizes(project), { h, bytes } = await job("render", modules, { project, palettes, audio, ...(heard ? { heard } : {}) }, { ms, signal });
  if (h.ok !== true) throw no(text(h.error, 400) || "特效画不出来");
  // the sizes are ours, not what it says
  const samples = h.audio && !h.audio.error ? num(h.audio.samples, 0, 1e7, 0) : 0;
  if (h.frames !== N || !Number.isInteger(samples) || (bytes?.length || 0) !== N * 2 * size + (samples ? 4 * samples * 4 : 0)) throw no("特效的代码回的画面大小不对");
  const cut = (at, len) => Uint8Array.prototype.slice.call(bytes, at, at + len), frames = Array.from({ length: N }, (_, f) => ({ front: new Uint8ClampedArray(cut(f * 2 * size, size).buffer), back: new Uint8ClampedArray(cut((f * 2 + 1) * size, size).buffer) })), layers = new Map(project.layers.map(l => [l.id, l.parentCompositeId || null]));
  const telemetry = (Array.isArray(h.telemetry) ? h.telemetry : []).slice(0, 100000).map(t => { const o = {}; for (const k of t && typeof t === "object" ? Object.keys(t).slice(0, 40) : []) if (KEY.test(k) && !BAD.has(k)) { const v = t[k]; if (k === "layerId") { if (layers.has(v)) o[k] = v; } else if (typeof v === "number" || typeof v === "boolean" || v === null) o[k] = v; } if (layers.has(o.layerId)) { o.parentCompositeId = layers.get(o.layerId); const b = box(t.bounds, W, H); for (const k of ["minX", "minY", "maxX", "maxY"]) { if (b) o[k] = b[k]; else delete o[k]; } } return o; }).filter(t => layers.has(t.layerId));
  const render = { width: W, height: H, frameCount: N, fps: project.clip.fps || 24, frames, telemetry };
  if (!samples) return { render, audio: null };
  const track = i => { const a = new Float32Array(cut(N * 2 * size + i * samples * 4, samples * 4).buffer); for (let k = 0; k < a.length; k++) if (!(Math.abs(a[k]) <= 4)) a[k] = 0; return a; };
  return { render, audio: { durationSec: num(h.audio.durationSec, 0, 600, 0), impacts: data(h.audio.impacts) || [], wetL: track(0), wetR: track(1), dryL: track(2), dryR: track(3), dryPeaks: data(h.audio.dryPeaks), wetPeaks: data(h.audio.wetPeaks), bakeMs: 0 } };
}
