/**
 * The process in which AI-written effect code runs, and the only one (PixelPipeline addition). Started by client.mjs with Node's permission model, without environment,
 * without code from strings; it reads the workbench's renderer into memory, locks itself (lock.mjs), and then answers jobs on stdin / stdout.
 * Every set of modules gets a world of its own (a vm context with nothing in it but the language), the renderer is loaded into the same world. What comes out of it is
 * one text and one block of bytes, read without calling anything of the module's. Whoever gets them (client.mjs) trusts neither.
 * A message: 4 bytes length of the JSON head, the head, 4 bytes length of the bytes, the bytes.
 *   in   { n, op: "describe" | "check" | "render", modules: [{ kind, id, source }], job: JSON text for inside.js, ms }
 *   out  { n, head: JSON text of inside.js | null, error, timeout, who: number of the module that was at work } + bytes;  first of all { ready: true } or { missing: [words] }
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { types } from "node:util";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { lock, missing } from "./lock.mjs";
import { CORE_FILES, coreFile, withoutImports } from "./rules.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url)), CORE = path.join(HERE, "..", "..", "sdk", "core"), KEEP = 6, MAX_HEAD = 8 * 1024 * 1024, MAX_BYTES = 256 * 1024 * 1024;
const stdin = process.stdin, stdout = process.stdout, exit = process.reallyExit.bind(process), { SourceTextModule, Script, createContext, constants } = vm, isBytes = types.isUint8Array;
const copy = Uint8Array.prototype.set, sizeOf = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype), "byteLength").get, from = Buffer.from, alloc = Buffer.alloc, concat = Buffer.concat, call = Function.prototype.call.bind(Function.prototype.call), lengthOf = Buffer.byteLength;

function send(head, bytes = null) {
  const h = from(JSON.stringify(head), "utf8"), a = alloc(4), b = alloc(4);
  a.writeUInt32LE(h.length); b.writeUInt32LE(bytes ? bytes.length : 0);
  stdout.write(concat(bytes ? [a, h, b, bytes] : [a, h, b]));
}

// ─── the workbench's own files, read once ──────────────────────────────────────

const files = new Map();   // path → { source, imports: Map specifier → path }
function read(file) {
  if (files.has(file)) return;
  const source = fs.readFileSync(file, "utf8"), imports = new Map();
  files.set(file, { source, imports });
  for (const m of source.matchAll(/(?:^|\n)\s*(?:import|export)\b[^;"']*?\bfrom\s*["'](\.{1,2}\/[^"']+)["']/g)) { const f = path.resolve(path.dirname(file), m[1]); imports.set(m[1], f); read(f); }
}

// ─── a world ───────────────────────────────────────────────────────────────────

const hash = s => createHash("sha256").update(s).digest("hex"), PLAIN = constants?.DONT_CONTEXTIFY;
/** what the renderer wants that isn't the language, written in there so that nothing from out here gets in. (FinalizationRegistry: would run something after the answer. __f …: inWorld's, plain values for good: a setter of the module's would run without our clock) */
const FIRST = new Script(`for (const k of ["console", "WebAssembly", "SharedArrayBuffer", "Atomics", "FinalizationRegistry", "WeakRef"]) delete globalThis[k]; for (const k of ["__f", "__a", "__b", "__c"]) Object.defineProperty(globalThis, k, { value: undefined, writable: true, enumerable: false, configurable: false }); Object.defineProperty(globalThis, "performance", { value: Object.freeze({ now: () => 0 }) });`), CALL = new Script("__f(__a, __b, __c)");

/** call a function of the world in the world, with a clock on it. Arguments: texts, or things that come from the same world */
function inWorld(w, ms, f, a, b, c) { w.global.__f = f; w.global.__a = a; w.global.__b = b; w.global.__c = c; try { return CALL.runInContext(w.global, { timeout: ms }); } finally { try { w.global.__f = w.global.__a = w.global.__b = w.global.__c = undefined; } catch { /* its own setters */ } } }

async function makeWorld(modules, ms) {
  const global = createContext(PLAIN || Object.create(null), { name: "effect", codeGeneration: { strings: false, wasm: false }, microtaskMode: "afterEvaluate" }), own = new Map(), w = { global };
  FIRST.runInContext(global);
  const ours = file => { if (!own.has(file)) own.set(file, new SourceTextModule(files.get(file).source, { identifier: path.basename(file), context: global })); return own.get(file); };
  const link = async (m, file) => { await m.link((spec, ref) => { const at = [...own].find(([, q]) => q === ref)?.[0] || file, f = files.get(at)?.imports.get(spec); if (!f) throw new Error("no such file"); return ours(f); }); };
  const main = ours(path.join(HERE, "inside.js"));
  await link(main, path.join(HERE, "inside.js"));
  await main.evaluate();
  // the files a module may import, also those the renderer doesn't use itself: linked and run before anything foreign is there
  for (const f of CORE_FILES) { const file = path.join(CORE, f), q = ours(file); if (q.status === "unlinked") await link(q, file); if (q.status === "linked") await q.evaluate(); }
  w.in = { add: main.namespace.add, run: main.namespace.run, take: main.namespace.take, failed: main.namespace.failed, who: main.namespace.who };
  for (const { kind, id, source } of modules) {
    const say = text => Object.assign(new Error("asset"), { said: text });
    let m;
    try { m = new SourceTextModule(withoutImports(source), { identifier: "effect.js", context: global, importModuleDynamically: () => { throw "no"; }, initializeImportMeta: () => {} }); } catch (e) { throw say(JSON.stringify({ error: `SyntaxError: ${messageOf(e)}` })); }
    let wrong = "";
    try { await m.link(spec => { const f = coreFile(spec); if (!f) { wrong = `Disallowed import "${String(spec).slice(0, 80)}"`; throw new Error(wrong); } return ours(path.join(CORE, f)); }); } catch { throw say(JSON.stringify({ error: wrong || "An import of the module can't be found in the allowed files" })); }
    let done = false, bad = null;
    const p = m.evaluate({ timeout: ms }).then(() => { done = true; }, e => { bad = { e }; });
    await Promise.race([p, tick()]);
    if (!done && !bad) throw say(JSON.stringify({ error: "The module waits for something at its top level (await): not possible here" }));
    if (bad) { if (codeOf(bad.e) === "ERR_SCRIPT_EXECUTION_TIMEOUT") throw bad.e; throw say(stringOf(inWorld(w, ms, w.in.failed, bad.e))); }
    let asset;
    try { asset = m.namespace.default; } catch { asset = undefined; }
    const r = JSON.parse(stringOf(inWorld(w, ms, w.in.add, kind, id, asset)));
    if (r.error) throw say(JSON.stringify(r));
  }
  return w;
}
const soon = setImmediate, later = setTimeout, tick = () => new Promise(r => { let n = 0; const f = () => (++n > 3 ? r() : soon(f)); soon(f); });
const stringOf = v => (typeof v === "string" && lengthOf(v) <= MAX_HEAD ? v : '{"ok":false,"error":"The answer is too long or no text"}');
/** read without asking the error anything (no getter runs; a Proxy isn't a native error) */
const messageOf = e => { const m = types.isNativeError(e) ? Object.getOwnPropertyDescriptor(e, "message")?.value : null; return typeof m === "string" ? m.slice(0, 400) : "the module can't be read"; };
const codeOf = e => (types.isNativeError(e) ? Object.getOwnPropertyDescriptor(e, "code")?.value ?? null : null);

const worlds = new Map();
/** → what is sent */
async function answerOf({ op, modules, job, ms }) {
  const key = hash(JSON.stringify(modules)), limit = Math.max(50, Math.min(120000, Number(ms) || 2500));
  let w = op === "check" ? null : worlds.get(key);
  try {
    if (!w) w = await makeWorld(modules, limit);
    if (op !== "check") { worlds.delete(key); worlds.set(key, w); if (worlds.size > KEEP) worlds.delete(worlds.keys().next().value); }
    const head = stringOf(inWorld(w, limit, w.in.run, job)), b = inWorld(w, limit, w.in.take), size = isBytes(b) ? call(sizeOf, b) : 0;
    if (size > MAX_BYTES) return { head: null, error: "The picture is too big" };
    let bytes = null;
    if (size) { bytes = alloc(size); call(copy, bytes, b); }
    return { head, bytes };
  } catch (e) {
    worlds.delete(key);
    if (types.isNativeError(e) && typeof Object.getOwnPropertyDescriptor(e, "said")?.value === "string") return { head: e.said };
    const c = codeOf(e);
    let who = null;
    if (w && c === "ERR_SCRIPT_EXECUTION_TIMEOUT") try { const i = inWorld(w, 100, w.in.who); if (typeof i === "number") who = i; } catch { /* then nobody knows */ }
    return { who, head: null, timeout: c === "ERR_SCRIPT_EXECUTION_TIMEOUT", error: c === "ERR_SCRIPT_EXECUTION_TIMEOUT" ? "It took too long (an endless loop?)" : "The module broke off" };
  }
}
async function answer(m) { const { bytes = null, ...head } = await answerOf(m); send({ n: m.n, ...head }, bytes); }

// ─── start ─────────────────────────────────────────────────────────────────────

const lacks = missing();
if (lacks.length || typeof SourceTextModule !== "function") { send({ missing: lacks.length ? lacks : ["单独隔开的模块"] }); setTimeout(() => exit(3), 200); } else {
  read(path.join(HERE, "inside.js"));
  for (const f of fs.readdirSync(CORE)) if (f.endsWith(".js")) read(path.join(CORE, f));
  let buf = alloc(0), busy = Promise.resolve();
  stdin.on("data", d => {
    buf = concat([buf, d]);
    while (buf.length >= 4) {
      const h = buf.readUInt32LE(0);
      if (h > 64 * 1024 * 1024) exit(4);
      if (buf.length < 4 + h) break;
      const m = JSON.parse(buf.toString("utf8", 4, 4 + h));
      buf = buf.subarray(4 + h);
      busy = busy.then(() => answer(m)).catch(() => exit(5));
    }
  });
  stdin.on("end", () => exit(0));
  stdout.on("error", () => exit(0));
  lock();
  // does it all work in this Node? Not by its number: one small module, the whole way
  const trial = answerOf({ op: "describe", modules: [{ kind: "body", id: "t", source: 'import { clamp } from "/sdk/core/math.js";\nexport default { id: "t", name: "t", n: clamp(5, 0, 1), draw() {} };' }], job: '{"op":"describe"}', ms: 2000 });
  busy = Promise.race([trial, new Promise(r => later(() => r(null), 3000))]).catch(() => null).then(r => {
    if (typeof r?.head === "string" && r.head.includes('"n":1') && r.head.startsWith('{"ok":true')) { worlds.clear(); send({ ready: true }); return; }
    send({ missing: ["单独隔开的模块（这个版本里不能用）"] });
    later(() => exit(3), 200);
    return new Promise(() => {});
  });
}
