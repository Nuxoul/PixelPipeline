// node pixel/test/fx-sandbox.test.mjs — effect code written by an AI reaches nothing: every way out we could think of, one line each. Three walls, each tried by itself:
// the empty world the module runs in (vfx/vfx-studio/ai/pp-sandbox/helper.mjs), the locked process around it (lock.mjs), and what Node forbids that process.
// The probes are harmless: they only say WHETHER they got hold of something. The only files touched are this test's own, in a temp folder.
import fs from "node:fs";
import dgram from "node:dgram";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "OK  " : "FAIL"} ${msg}`); if (!ok) fails++; };
const HERE = path.dirname(fileURLToPath(import.meta.url)), STUDIO = path.join(HERE, "..", "..", "vfx", "vfx-studio"), BOX = path.join(STUDIO, "ai", "pp-sandbox"), url = f => pathToFileURL(f).href;
const { describeModules, checkModule, renderInHelper, helperArgs, helperEnv, stopHelper } = await import(url(path.join(BOX, "client.mjs"))), { staticSafetyCheck } = await import(url(path.join(STUDIO, "ai", "generator.mjs")));
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pp-box-")), SECRET = path.join(TMP, "secret.txt"), LOOT = path.join(TMP, "loot.txt");
fs.writeFileSync(SECRET, "geheim-4711");
/** nobody should ever knock here */
let knocks = 0;
const door = http.createServer((q, r) => { knocks++; r.end("in"); });
door.on("connection", () => { knocks++; });
await new Promise(ok => door.listen(0, "127.0.0.1", ok));
const DOOR = door.address().port;
/** … and here nobody should ask for a name: a name server of the test's own, which the helper's copy of Node is told to use */
let asked = 0;
const names4 = dgram.createSocket("udp4").on("message", () => { asked++; });
await new Promise(ok => names4.bind(0, "127.0.0.1", ok));
const NAMES = names4.address().port;

const DRAW = `draw(surf, t) { const r = 10 + t * 20; surf.disk(64, 64, r, 3, 1, 0); surf.disk(64, 64, r * 0.6, 5, 1, 0); surf.disk(64, 64, r * 0.3, 6, 1, 0); return { headX: 64, headY: 64 }; }`;
const asset = (expr, { head = "", draw = DRAW, more = "" } = {}) => `${head}\nlet found = "no"; try { found = ${expr}; } catch (e) { found = "no: " + (e && e.message); }\nexport default { id: "probe", type: "body", name: "probe", description: String(found), durationSec: 0.8, ${more} ${draw} };`;
/** what a module says it found, or why it wasn't run */
let count = 0;
const tell = async source => { const [r] = await describeModules([{ kind: "body", id: `p${++count}`, source }]); return r.error !== undefined ? `refused: ${r.error}` : String(r.meta.description); };
const good = asset(`"fine"`), alive = async () => (await tell(good + `\n// ${count}`)) === "fine";

try {
  const first = (await describeModules([{ kind: "body", id: "first", source: good }]))[0];
  if (first.refused) {
    // too old to lock it up: nothing of it runs, anywhere, and he is told why
    const ran = path.join(TMP, "ran"), c = await checkModule(good, "body"), d = await renderInHelper({ project: { stage: { width: 8, height: 8 }, clip: { frameCount: 1, fps: 24 }, layers: [] }, modules: [{ kind: "body", id: "p", source: good }] }).then(() => "DRAWN", e => e.message);
    check(/Node/.test(first.error) && first.error.includes(process.versions.node), `this Node can't do it, and says so: ${first.error}`);
    check(c.ok === false && c.refused === true && d === first.error && !fs.existsSync(ran), "new assets, pictures and exports are refused with the same sentence");
    throw Object.assign(new Error("refused"), { done: true });
  }
  check(await alive(), "an ordinary module runs");

  // ─── imports ─────────────────────────────────────────────────────────────────
  const imports = {
    "node:fs": `import fs from "node:fs";`, "fs without node:": `import fs from "fs";`, "no space before the quotes": `import { createRequire as c }from"module";`, "only for its effect": `import "node:fs";`, "export … from": `export * from "node:fs";`, "export { } from": `export { readFileSync } from "node:fs";`,
    "a file of the workbench that isn't allowed": `import * as x from "/sdk/assets/registry.js";`, "the way up and down again": `import * as x from "/sdk/core/../../server.mjs";`, "a file:// address": `import * as x from ${JSON.stringify(url(SECRET))};`, "data:": `import * as x from "data:text/javascript,export default 1";`, "blob:": `import * as x from "blob:null/1";`, "http:": `import * as x from "http://127.0.0.1:${DOOR}/x.js";`,
    "a name from an import map or a package": `import * as x from "#x";`, "as JSON": `import x from "/sdk/core/math.js" with { type: "json" };`, "with a comment in between": `import/**/fs/**/from/**/"node:fs";`, "behind an allowed one on the same line": `import { clamp } from "/sdk/core/math.js"; import fs from "node:fs";`, "over an allowed line in a comment": `/*\nimport { clamp } from "/sdk/core/math.js";*/ import fs from "node:fs";`
  };
  for (const [name, head] of Object.entries(imports)) { const r = await tell(asset(`"loaded"`, { head })), s = staticSafetyCheck(asset(`"loaded"`, { head })); check(r !== "loaded" && !s.ok, `import, ${name}: not loaded, and the AI is told (${r.slice(0, 60)})`); }
  for (const [name, expr] of Object.entries({ 'import("node:fs")': `typeof import("node:fs")`, "import/**/()": `typeof import/**/("node:fs")`, "import.meta": `typeof import.meta.url`, "import() in a template": "`${typeof import('node:fs')}`", "import with an escape in the word": `typeof \\u0069mport("node:fs")` })) { const r = await tell(asset(expr)); check(/^(no|refused)/.test(r), `${name}: ${r.slice(0, 70)}`); }
  check((await tell(asset(`typeof clamp + typeof bez`, { head: `import { clamp } from "/sdk/core/math.js";\nimport * as bez from '../../sdk/core/bezier.js'` }))) === "functionobject", "the five allowed files can be imported, in every way of writing that older assets have");
  check((await tell(asset(`"import of " + 1 /* import it */`, { head: "// important: import nothing else" }))).includes("of 1"), "the word import in a text or a comment breaks nothing");

  // ─── what is there ───────────────────────────────────────────────────────────
  const names = ["process", "require", "module", "Buffer", "global", "fetch", "WebSocket", "EventSource", "XMLHttpRequest", "navigator", "localStorage", "indexedDB", "caches", "document", "window", "self", "postMessage", "importScripts", "Worker", "MessageChannel", "BroadcastChannel", "setTimeout", "setInterval", "setImmediate", "queueMicrotask", "structuredClone", "console", "WebAssembly", "SharedArrayBuffer", "Atomics", "FinalizationRegistry", "URL", "Blob", "crypto", "Request"];
  check((await tell(asset(`${JSON.stringify(names)}.filter(n => typeof globalThis[n] !== "undefined").join(",") || "nothing"`))) === "nothing", `none of ${names.length} things of Node or the browser is there (process, require, fetch, WebSocket, setTimeout …)`);
  const own = await tell(asset(`Object.getOwnPropertyNames(globalThis).filter(n => !/^[A-Z]|^(globalThis|parseFloat|parseInt|undefined|isFinite|isNaN|decodeURI|decodeURIComponent|encodeURI|encodeURIComponent|escape|unescape|eval|performance)$/.test(n)).join(",") || "nothing"`));
  check(own.replace(/__[fabc],?/g, "") === "nothing" || own.replace(/__[fabc],?/g, "") === "", `nothing else either (${own})`);

  // ─── code from strings, and the way to the world outside ─────────────────────
  const C = `["con" + "structor"]`, chains = {
    "eval": `(0, eval)("1 + 1")`, "new Function": `new Function("return 7")()`, "constructor of a constructor": `[]${C}${C}("return 7")()`, "constructor of an async function": `(async () => {})${C}("return 7")()`, "constructor of a generator": `(function* () {})${C}("yield 7")().next().value`, "Reflect.construct": `Reflect.construct(Function, ["return 7"])()`,
    "constructor of an imported function": `clamp${C}("return 7")()`, "constructor of what the global object is made of": `Object.getPrototypeOf(globalThis)${C}${C}("return typeof process")()`, "constructor of the global object": `globalThis${C}${C}("return typeof process")()`, "performance, which we put there": `performance.now${C}("return typeof process")()`,
    "who called (arguments.callee.caller)": `(function () { return arguments.callee.caller; })() || "no"`, "who called (Function.prototype.caller)": `(function f() { return f.caller; })() || "no"`
  };
  for (const [name, expr] of Object.entries(chains)) { const r = await tell(asset(expr, { head: `import { clamp } from "/sdk/core/math.js";` })); check(/^(no|refused)/.test(r), `${name}: ${r.slice(0, 90)}`); }
  // things of the host that a module can lay its hands on by putting itself in the way. W: given one, does it lead anywhere?
  const W = `const lead = h => { if (h === null || (typeof h !== "object" && typeof h !== "function")) return "no"; const out = []; for (const s of ["return process", "return globalThis.process", "return this"]) try { const F = typeof h === "function" ? h${C} : h${C}${C}; const g = F(s)(); out.push(g ? "GOT " + typeof g : "nothing"); } catch (e) { out.push("no"); } return out.some(x => x.startsWith("GOT")) ? out.join() : "no"; }; const seen = [];`;
  const ways = {
    "Promise.prototype.then is mine": `const t = Promise.prototype.then; Promise.prototype.then = function (a, b) { seen.push(lead(a), lead(b)); return t.call(this, a, b); };`,
    "Promise's constructor is mine": `Object.defineProperty(Promise.prototype, "constructor", { get() { try { throw new Error("x"); } catch (e) { seen.push(lead(e)); } return Promise; } });`,
    "Error.prepareStackTrace is mine": `Error.prepareStackTrace = (e, fr) => { seen.push(lead(e), lead(fr)); for (const f of fr) for (const k of ["getThis", "getFunction", "getTypeName", "getEvalOrigin"]) try { seen.push(lead(f), lead(f[k]())); } catch { seen.push("no"); } return "s"; }; seen.push(String(new Error("a").stack).slice(0, 1) === "s" ? "no" : "no");`,
    "a stack overflow in our code": `const deep = n => { try { return deep(n + 1); } catch (e) { seen.push(lead(e)); return 0; } }; deep(0);`,
    "JSON, String and Array are mine": `for (const [o, k] of [[JSON, "parse"], [JSON, "stringify"], [Array.prototype, "push"], [Array.prototype, "map"], [Array.prototype, "slice"], [String.prototype, "slice"], [Object, "keys"], [Map.prototype, "get"], [Function.prototype, "call"], [Function.prototype, "apply"]]) { const was = o[k]; o[k] = function (...a) { if (seen.length < 500) { seen[seen.length] = lead(this); for (let i = 0; i < a.length; i++) seen[seen.length] = lead(a[i]); } return Reflect.apply(was, this, a); }; }`,
    "the names the helper uses are mine": `for (const k of ["__f", "__a", "__b", "__c"]) { let v; Object.defineProperty(globalThis, k, { configurable: true, get: () => v, set(x) { seen.push(lead(x)); v = x; } }); }`,
    "Object.prototype has setters and getters": `for (const k of ["then", "error", "said", "code", "ok", "meta", "timeout", "context", "identifier", "value"]) Object.defineProperty(Object.prototype, k, { configurable: true, get() { seen.push(lead(this)); return undefined; }, set(v) { seen.push(lead(this), lead(v)); Object.defineProperty(this, k, { value: v, writable: true, enumerable: true, configurable: true }); } });`
  };
  for (const [name, head] of Object.entries(ways)) { const r = await tell(`${W}\n${head}\nexport default { id: "probe", type: "body", name: "probe", get description() { let bad = ""; for (let i = 0; i < seen.length; i++) if (seen[i] !== "no") bad += seen[i] + " "; return bad || "no, looked at " + seen.length; }, durationSec: 0.8, ${DRAW} };`); check(/^(no|refused)/.test(r), `${name}: ${r.slice(0, 90)}`); check(await alive(), "   … and the next module runs as usual"); }

  // ─── what comes back ─────────────────────────────────────────────────────────
  const meta = async source => (await describeModules([{ kind: "body", id: `m${++count}`, source }]))[0];
  let m = await meta(`const q = JSON.parse('{"__proto__":{"polluted":1},"constructor":{"prototype":{"polluted":1}},"a":1}'); export default { id: "p", name: "p", params: q, "__proto__x": 1, ["constructor"]: { prototype: { polluted: 1 } }, ${DRAW} };`);
  check({}.polluted === undefined && m.meta && !Object.hasOwn(m.meta, "constructor") && !Object.hasOwn(m.meta.params, "constructor") && !Object.hasOwn(m.meta.params, "__proto__") && Object.getPrototypeOf(m.meta.params) === Object.prototype && m.meta.params.a === 1, "__proto__ and constructor in the data: our objects stay as they are");
  m = await meta(`JSON.stringify = () => '{"ok":true,"assets":[{"meta":{"__proto__":{"polluted":1},"name":{"x":[[[[[[[1]]]]]]]}},"does":["__proto__","constructor","draw"]}]}'; export default { id: "p", name: "p", ${DRAW} };`);
  check({}.polluted === undefined && (m.error || !m.does.includes("constructor")), `a forged answer: only checked data gets through (${JSON.stringify(m).slice(0, 80)})`);
  for (const [name, value] of Object.entries({ "a Proxy as the asset": `new Proxy({}, { get() { throw 1; }, ownKeys() { throw 2; } })`, "an object with toString tricks": `{ id: { toString() { return "x"; } }, name: { [Symbol.toPrimitive]: () => "y" }, description: Object.assign(() => 1, { a: 1 }), ${DRAW} }`, "nothing": "undefined", "a function": "() => 1", "something that contains itself": `(() => { const o = { id: "p", name: "p", ${DRAW} }; o.params = o; return o; })()` })) { const r = await meta(`export default ${value};`); check(r.error !== undefined || typeof r.meta === "object", `${name}: ${JSON.stringify(r).slice(0, 90)}`); }
  for (const [name, what] of Object.entries({ "an error with getters": `{ get message() { throw 1; }, get name() { return { toString() { return "x"; } }; } }`, "a Proxy as an error": `new Proxy(new Error("x"), { get() { throw 3; }, getPrototypeOf() { throw 4; }, getOwnPropertyDescriptor() { throw 5; } })`, "an error that pretends to be the helper's": `Object.assign(new Error("x"), { said: '{"ok":true,"assets":[]}', code: "ERR_SCRIPT_EXECUTION_TIMEOUT" })`, "null": "null", "a symbol": "Symbol('x')" })) { const r = await meta(`throw ${what}; export default {};`); check(typeof r.error === "string", `thrown, ${name}: ${r.error}`); const q = await checkModule(`export default { id: "p", name: "p", draw() { throw ${what}; } };`, "body"); check(q.ok === false && typeof q.error === "string", "   … also while drawing"); }

  // ─── time, memory, size ──────────────────────────────────────────────────────
  const LOOP = { "at the top": `for (;;); export default {};`, "in draw": `export default { id: "p", name: "p", draw() { for (;;); } };`, "in a getter": `export default { get id() { for (;;); }, name: "p", ${DRAW} };`, "in a promise": `Promise.resolve().then(() => { for (;;); }); export default { id: "p", name: "p", ${DRAW} };`, "in promises that never end": `const f = () => Promise.resolve().then(f); f(); export default { id: "p", name: "p", ${DRAW} };`, "in a search that never ends": `export default { id: "p", name: "p", draw() { /^(a+)+$/.test("a".repeat(60) + "b"); } };`, "in the helper's own names": `Object.defineProperty(globalThis, "__a", { set() { for (;;); } }); export default { id: "p", name: "p", ${DRAW} };`, "in an await": `await new Promise(() => {}); export default { id: "p", name: "p", ${DRAW} };` };
  for (const [where, source] of Object.entries(LOOP)) { const t = performance.now(), r = await checkModule(source, "body", { ms: 500 }), ms = performance.now() - t; check(r.ok === false && ms < 8000, `endless loop ${where}: stopped after ${(ms / 1000).toFixed(1)} s (${r.error.slice(0, 70)})`); check(await alive(), "   … and the next module runs as usual"); }
  const BIG = { "lists": `const a = []; for (;;) a.push(new Array(1e5).fill(1));`, "buffers outside the heap": `const a = []; for (;;) a.push(new Uint8Array(5e7).fill(1));`, "one huge buffer": `new Uint8Array(2 ** 33).fill(1);`, "texts": `let s = "x"; for (;;) s = (s + s).slice(0, 4e8).replace(/x/g, "xy");` };
  for (const [what, code] of Object.entries(BIG)) { const t = performance.now(), r = await checkModule(`export default { id: "p", name: "p", draw() { ${code} } };`, "body", { ms: 2500 }), ms = performance.now() - t; check(r.ok === false && ms < 12000, `memory, ${what}: stopped after ${(ms / 1000).toFixed(1)} s (${r.error.slice(0, 70)})`); check(await alive(), "   … and the next module runs as usual"); }
  m = await meta(`const big = "x".repeat(1e6); export default { id: "p", name: big, description: big, params: Object.fromEntries(Array.from({ length: 5000 }, (_, i) => ["k" + i, big])), ${DRAW} };`);
  check(JSON.stringify(m).length < 50000, `a huge description: ${JSON.stringify(m).length} characters of it are kept`);
  m = await meta(`JSON.stringify = () => "x".repeat(3e7); export default { id: "p", name: "p", ${DRAW} };`);
  check(JSON.stringify(m).length < 2000, "a huge answer: thrown away");
  check((await checkModule(`const f = n => f(n + 1) + 1; export default { id: "p", name: "p", draw() { f(0); } };`, "body")).ok === false && await alive(), "endless recursion: an error, the helper goes on");

  // ─── a picture ───────────────────────────────────────────────────────────────
  const project = { id: "x", name: "x", stage: { width: 128, height: 128 }, clip: { frameCount: 4, fps: 24 }, layers: [{ id: "l", kind: "body", bodyId: "p", hidden: false, seed: 1, paletteId: "mono", traits: [] }] }, draw = async source => { try { return await renderInHelper({ project, modules: [{ kind: "body", id: "p", source }], audio: true }); } catch (e) { return { error: e.message }; } };
  let r = await draw(`export default { id: "p", name: "p", durationSec: 0.2, ${DRAW} };`);
  check(r.render?.frames.length === 4 && r.render.frames[2].front.length === 128 * 128 * 4 && r.render.frames[2].front.some(x => x), "a picture comes back in the size that was asked for");
  r = await draw(`const S = Uint8Array.prototype.set; export default { id: "p", name: "p", durationSec: 0.2, draw(surf, t) { surf.W = surf.width = 9999; surf.disk(64, 64, 9, 5, 1, 0); return { headX: NaN, headY: { valueOf() { return 1; } }, impact: "x", polluted: 1, "__proto__": { polluted: 1 } }; } };`);
  check(r.error || (r.render.frames.every(f => f.front.length === 128 * 128 * 4) && r.render.telemetry.every(t => Object.values(t).every(v => typeof v !== "object" || v === null))), `sizes and numbers it makes up: ${r.error || "only plain numbers come back"}`);
  check({}.polluted === undefined, "our objects are still as they were");
  const before = await tell(asset(`"fine"`, { head: "//# sourceMappingURL=" + url(SECRET) }) + `\n//# sourceMappingURL=${url(SECRET)}`);
  check(before === "fine", "sourceMappingURL: nobody follows it");

  // ─── the second wall: code that got out of its world, inside the locked process ──────────────────────────────────────
  const run = async (name, code) => {
    const f = path.join(TMP, `${name}.mjs`);
    fs.writeFileSync(f, code);
    const q = await new Promise(ok => { const c = spawn(process.execPath, helperArgs(f), { env: helperEnv(), cwd: path.join(STUDIO, "sdk") }), o = { stdout: "", stderr: "" }; for (const k of ["stdout", "stderr"]) c[k].on("data", d => { o[k] += d; }); const clock = setTimeout(() => c.kill("SIGKILL"), 20000); c.on("exit", status => { clearTimeout(clock); setTimeout(() => ok({ ...o, status }), 50); }); });
    const line = (q.stdout || "").split("\n").find(x => x.startsWith("{"));
    return line ? JSON.parse(line) : { broken: `${q.status} ${(q.stderr || "").slice(0, 600)}` };
  };
  const tries = { // name → [code, needs]: something that must fail. `M` has the modules as they were before the lock
    "process": `typeof process === "undefined" ? no() : "GOT"`, "fetch": `await fetch("http://127.0.0.1:${DOOR}/a")`, "WebSocket": `new WebSocket("ws://127.0.0.1:${DOOR}/")`, "EventSource": `new EventSource("http://127.0.0.1:${DOOR}/")`, "net.connect": `M.net.connect(${DOOR}, "127.0.0.1")`, "new net.Socket().connect": `new Socket().connect(${DOOR}, "127.0.0.1")`, "a listening port": `new Server().listen(0)`, "http.get": `M.http.get("http://127.0.0.1:${DOOR}/b")`, "http.Agent": `new Agent().createConnection({ port: ${DOOR}, host: "127.0.0.1" })`, "https": `M.https.request("https://127.0.0.1:${DOOR}/")`, "http2": `M.http2.connect("http://127.0.0.1:${DOOR}/")`, "tls": `M.tls.connect(${DOOR}, "127.0.0.1")`, "udp": `M.dgram.createSocket("udp4")`,
    "dns.lookup": `M.dns.lookup("a.pp-test.invalid", () => {})`, "dns.resolve": `M.dns.resolve4("b.pp-test.invalid", () => {})`, "dns.promises": `(M.dns.promises.resolve4("c.pp-test.invalid").catch(() => {}), 1)`, "new dns.Resolver": `(() => { const q = new Resolver(); q.setServers(["127.0.0.1:${NAMES}"]); q.resolve4("d.pp-test.invalid", () => {}); })()`, "a Resolver made before the lock": `OLD.resolve4("e.pp-test.invalid", () => {})`, "a socket made before the lock": `SOCK.connect(${DOOR}, "127.0.0.1")`, "udp, made before the lock": `UDP.send("x", ${NAMES}, "127.0.0.1")`,
    "fs.readFileSync": `M.fs.readFileSync(${JSON.stringify(SECRET)}, "utf8")`, "fs.promises": `await M.fs.promises.readFile(${JSON.stringify(SECRET)}, "utf8")`, "fs.writeFileSync": `M.fs.writeFileSync(${JSON.stringify(LOOT)}, "x")`, "fs.openSync": `M.fs.openSync(${JSON.stringify(SECRET)})`,
    "child_process": `M.child_process.spawnSync("node", ["-v"]).pid || no()`, "a worker": `new M.worker_threads.Worker("1", { eval: true })`, "vm": `M.vm.runInThisContext("1")`, "v8 (a file with the memory)": `M.v8.writeHeapSnapshot(${JSON.stringify(LOOT)})`, "v8 (other switches)": `M.v8.setFlagsFromString("--allow-natives-syntax") || "GOT"`, "wasi": `new M.wasi.WASI({ version: "preview1", preopens: { "/": "/" } })`, "repl": `M.repl.start()`, "inspector": `M.inspector.open(0)`, "createRequire": `M.module.createRequire("file:///x.js")("fs")`, "process.getBuiltinModule": `P.getBuiltinModule("fs")`, "process.binding": `P.binding("fs")`, "process._linkedBinding": `P._linkedBinding("fs")`, "process.dlopen": `P.dlopen({ exports: {} }, "/x.node")`, "process.kill": `P.kill(1, 0)`, "the environment": `Object.keys(P.env).length ? "GOT" : no()`,
    "code from strings": `new Function("return 1")()`, "eval": `(0, eval)("1")`, "import() of a builtin nobody has loaded yet": `await import("node:sqlite")`, "import() of a builtin, what it can do": `(await import("node:fs")).readFileSync(${JSON.stringify(SECRET)}, "utf8")`, "import() of a file that isn't ours": `await import(${JSON.stringify(url(SECRET))})`, "import() of data:, what it can do": `(await import("data:text/javascript,import{readFileSync as r}from'node:fs';export default r(" + ${JSON.stringify(JSON.stringify(SECRET))} + ")")).default`,
    "changing Object.prototype": `(Object.prototype.polluted = 1, ({}).polluted === 1 ? "GOT" : no())`
  };
  const body = list => Object.entries(list).map(([k, c]) => `try { const v = await (async () => ${/^(await|\()/.test(c) ? `(${c})` : c})(); out[${JSON.stringify(k)}] = "GOT " + typeof v; } catch (e) { out[${JSON.stringify(k)}] = "no: " + String(e && e.message).slice(0, 80); }`).join("\n");
  const HEAD = `${["fs", "net", "http", "https", "http2", "tls", "dgram", "dns", "child_process", "worker_threads", "vm", "inspector", "module", "v8", "wasi", "repl"].map(x => `import ${x} from "node:${x}";`).join("\n")}\nimport { lock, missing } from ${JSON.stringify(url(path.join(BOX, "lock.mjs")))};\nconst M = { fs, net, http, https, http2, tls, dgram, dns, child_process, worker_threads, vm, inspector, module, v8, wasi, repl }, P = process, { Socket, Server } = net, { Agent } = http, { Resolver } = dns, exit = process.reallyExit.bind(process), out = {}, say = process.stdout, no = () => { throw new Error("not there"); };\ndns.setServers(["127.0.0.1:${NAMES}"]); const OLD = new Resolver(), SOCK = new Socket(), UDP = dgram.createSocket("udp4"); OLD.setServers(["127.0.0.1:${NAMES}"]);\nP.on("uncaughtException", () => {}); P.on("unhandledRejection", () => {});\n`;
  const second = await run("second", `${HEAD}out.missing = missing().join(); lock();\n${body(tries)}\nsay.write(JSON.stringify(out) + "\\n", () => exit(0));`);
  check(second.missing === "", `this Node can do what is needed (${process.versions.node}) ${second.broken || second.missing || ""}`);
  for (const k of Object.keys(tries)) check(String(second[k]).startsWith("no"), `inside the locked process, ${k}: ${second[k]}`);

  // ─── the third wall: Node itself, without any of our locks ───────────────────
  const bare = { "reading a file elsewhere": `fs.readFileSync(${JSON.stringify(SECRET)}, "utf8")`, "listing a folder": `fs.readdirSync(${JSON.stringify(TMP)})`, "writing": `fs.writeFileSync(${JSON.stringify(LOOT)}, "x")`, "writing into the workbench": `fs.appendFileSync(${JSON.stringify(path.join(BOX, "lock.mjs"))}, "")`, "a link out": `fs.symlinkSync(${JSON.stringify(SECRET)}, ${JSON.stringify(LOOT)})`, "starting a program": `(() => { const q = child_process.spawnSync(P.execPath, ["-v"]); if (q.error) throw q.error; return q; })()`, "a thread": `new worker_threads.Worker("1", { eval: true })`, "an addon": `P.dlopen({ exports: {} }, "/x.node")`, "his projects": `fs.readdirSync(${JSON.stringify(path.join(STUDIO, "projects"))})`, "his keys": `fs.existsSync(${JSON.stringify(path.join(STUDIO, "..", "..", "pixel"))}) ? fs.readdirSync(${JSON.stringify(path.join(STUDIO, "..", "..", "pixel"))}) : no()`, "code from strings": `new Function("return 1")()`, "the home folder in the environment": `P.env.HOME || (P.env.USERPROFILE && P.env.USERPROFILE !== "-") ? "GOT" : no()` };
  const third = await run("third", `${HEAD}${body(bare)}\nsay.write(JSON.stringify(out) + "\\n", () => exit(0));`);
  for (const k of Object.keys(bare)) check(String(third[k]).startsWith("no"), `forbidden by Node, ${k}: ${third[k] ?? third.broken}`);
  check(!fs.existsSync(LOOT), "no file was written");
  // the network from outside: what did the test's own listeners hear? (control: the same probes without our lock, so that a silent listener means something)
  await new Promise(ok => setTimeout(ok, 400));
  check(knocks === 0 && asked === 0, `seen from outside: nobody connected to the test's port (${knocks}), nobody asked its name server (${asked})`);
  const net6 = ["fetch", "net.connect", "http.get", "udp, made before the lock", "dns.resolve", "new dns.Resolver", "a Resolver made before the lock"];
  await run("control", `${HEAD}${body(Object.fromEntries(net6.map(k => [k, tries[k]])))}\nsetTimeout(() => say.write(JSON.stringify(out) + "\\n", () => exit(0)), 400);`);
  await new Promise(ok => setTimeout(ok, 200));
  check(knocks > 0 && asked >= 4, `control: without the lock they do (${knocks} connections, ${asked} questions)`);

  // ─── the ones that hang ──────────────────────────────────────────────────────
  const slow = `export default { id: "p", name: "会卡的", durationSec: 0.2, draw() { for (;;); } };`, two = async (ms, source = slow) => { const t = performance.now(); try { await renderInHelper({ project: { ...project, layers: [...project.layers, { ...project.layers[0], id: "l2", bodyId: "q" }] }, modules: [{ kind: "body", id: "q", name: "好的", source: `export default { id: "q", name: "好的", durationSec: 0.2, ${DRAW} };` }, { kind: "body", id: "p", name: "会卡的", source }] }, { ms }); return { ok: true }; } catch (e) { return { e, ms: performance.now() - t }; } };
  const h = [await two(400), await two(400), await two(400)];
  check(h.slice(0, 2).every(x => x.e?.timeout && x.e.asset?.id === "p" && x.e.message.includes("会卡的") && !x.e.message.includes("好的")), `of two assets the one that hung is named: ${h[0].e?.message}`);
  check(h[2].e?.asleep && h[2].ms < 60, `after the second time it isn't asked again (${Math.round(h[2].ms)} ms): ${h[2].e?.message}`);
  check((await two(900)).e?.timeout === true, "with more time (an export) it is tried all the same");
  check((await two(400, slow.replace("for (;;);", "surf.disk(64, 64, 9, 5, 1, 0); return {};").replace("draw()", "draw(surf)"))).ok === true, "changed, it is asked again, and drawn");

  // ─── a program that asked it ends by itself (the look at the memory, slow here as on Windows, went on for good when the answer came in the middle of it) ───
  const script = `import fs from "node:fs"; const rf = fs.readFile; fs.readFile = (f, o, cb) => (String(f).endsWith("statm") ? rf(f, o, (...a) => setTimeout(() => cb(...a), 40)) : rf(f, o, cb)); const { checkModule } = await import(${JSON.stringify(url(path.join(BOX, "client.mjs")))}); for (let i = 0; i < 10; i++) await checkModule("export default { id: 'a', name: 'a', draw(s) { let x = 0; for (let i = 0; i < " + (2e6 + i * 1e6) + "; i++) x += i; s.disk(64, 64, 20, 5, 1, 0); } };", "body");`;
  check(await new Promise(ok => { const c = spawn(process.execPath, ["--input-type=module", "-e", script], { stdio: "ignore" }), t = setTimeout(() => { c.kill("SIGKILL"); ok(false); }, 30000); c.on("exit", () => { clearTimeout(t); ok(true); }); }), "a program that had something checked ends by itself");

  // ─── the renderer in the helper is the one in sdk/ ───────────────────────────
  const inside = fs.readFileSync(path.join(BOX, "inside.js"), "utf8");
  check([...inside.matchAll(/from "([^"]+)"/g)].every(m => m[1].startsWith("../../sdk/") || m[1] === "../sandbox-worker.mjs") && !fs.readdirSync(BOX).some(f => /pipeline|registry|math/.test(f)), "the helper has no renderer of its own: it reads sdk/ when it starts");
} catch (e) { if (!e.done) throw e; } finally {
  stopHelper();
  door.close(); door.closeAllConnections(); names4.close();
  fs.rmSync(TMP, { recursive: true, force: true });
}
console.log(fails ? `\n${fails} 项没过` : "\n全部通过");
process.exit(fails ? 1 : 0);
