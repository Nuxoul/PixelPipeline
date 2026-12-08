/**
 * Second wall of the helper process (helper.mjs, PixelPipeline addition). The AI's module runs in an empty world of its own (a vm context without anything of the host);
 * should it ever get hold of an object from out here, there is nothing to be had either: no process, no builtin modules, no network, no code from strings.
 *   missing()   what this Node can't do for us: [words for the user]; not empty = the helper must not be used
 *   lock()      once, at the end of the start. Returns nothing; what the helper needs it has taken before
 */
import fs from "node:fs";
import net from "node:net";
import dns from "node:dns";
import dgram from "node:dgram";
import nodeModule, { createRequire, syncBuiltinESMExports } from "node:module";

const LANGUAGE = new Set(["globalThis", "Object", "Function", "Array", "Number", "parseFloat", "parseInt", "Infinity", "NaN", "undefined", "Boolean", "String", "Symbol", "Date", "Promise", "RegExp", "Error", "AggregateError", "EvalError", "RangeError", "ReferenceError", "SyntaxError", "TypeError", "URIError", "SuppressedError", "JSON", "Math", "Intl", "ArrayBuffer", "Atomics", "Uint8Array", "Int8Array", "Uint16Array", "Int16Array", "Uint32Array", "Int32Array", "Float16Array", "Float32Array", "Float64Array", "Uint8ClampedArray", "BigUint64Array", "BigInt64Array", "DataView", "Map", "BigInt", "Set", "WeakMap", "WeakSet", "WeakRef", "Iterator", "Proxy", "Reflect", "FinalizationRegistry", "decodeURI", "decodeURIComponent", "encodeURI", "encodeURIComponent", "escape", "unescape", "isFinite", "isNaN"]);
const no = () => { throw new Error("not available in here"); };

export function missing() {
  const out = [], p = process.permission, can = (what, ref) => { try { return p.has(what, ref); } catch { return true; } };
  if (!p || typeof p.has !== "function") out.push("权限模式");
  else {
    const root = process.platform === "win32" ? `${process.cwd().slice(0, 3)}` : "/";
    for (const [what, ref, say] of [["fs.read", root, "读文件"], ["fs.write", undefined, "写文件"], ["child", undefined, "开别的程序"], ["worker", undefined, "开线程"]]) if (can(what, ref)) out.push(`不能禁止${say}`);
  }
  let made = true;
  try { new Function("return 1")(); } catch { made = false; }
  if (made) out.push("不能禁止用文字拼代码");
  return out;
}

export function lock() {
  const hooks = nodeModule.registerHooks;
  // (not by reading it: some are made when they are asked for, and bring half a browser with them)
  const callable = (o, k) => { const d = o && Object.getOwnPropertyDescriptor(o, k); return Boolean(d && (d.get || typeof d.value === "function")); };
  // nothing goes out: everything in Node that opens a connection comes through these
  const req = createRequire(import.meta.url), put = (o, keys) => { for (const k of keys) if (callable(o, k)) try { Object.defineProperty(o, k, { value: no, writable: false, configurable: false }); } catch { try { o[k] = no; } catch { /* checked by the test */ } } };
  // (all of them are fetched before anything is taken away: they are built from one another)
  const others = ["child_process", "worker_threads", "cluster", "http", "https", "http2", "tls", "vm", "inspector", "inspector/promises", "repl", "v8", "wasi", "trace_events", "sqlite", "sea", "module"].filter(m => nodeModule.isBuiltin(`node:${m}`)).map(m => req(`node:${m}`));
  const methods = c => (c?.prototype ? Object.getOwnPropertyNames(c.prototype).filter(k => k !== "constructor") : []);
  for (const [o, keys] of [[net.Socket.prototype, ["connect"]], [net.Server.prototype, ["listen"]], [dgram.Socket.prototype, ["bind", "send", "connect"]], [dns.Resolver?.prototype, methods(dns.Resolver)], [dns.promises.Resolver?.prototype, methods(dns.promises.Resolver)]]) put(o, keys);
  put(dns.promises, Object.keys(dns.promises)); put(net, Object.keys(net)); put(dgram, Object.keys(dgram)); put(dns, Object.keys(dns));
  for (const o of others) put(o, Object.keys(o).filter(k => k !== "syncBuiltinESMExports"));
  syncBuiltinESMExports();
  // (reading: the permission model says what; the renderer is in memory by now)
  put(fs, Object.keys(fs).filter(k => /^[a-z]/.test(k) && !/^(constants|promises|write|writev|read|close|fstat)$/.test(k)));
  put(fs.promises, Object.keys(fs.promises));
  syncBuiltinESMExports();
  // from here on nothing is imported any more, whoever asks (Node 22.15 and up can say it in one place; below, the rest of this has to do)
  hooks?.({ resolve: no, load: no });
  for (const k of ["binding", "_linkedBinding", "getBuiltinModule", "dlopen", "kill", "abort", "chdir", "execve", "setuid", "setgid", "seteuid", "setegid", "setgroups", "initgroups", "umask", "_debugProcess", "_debugEnd", "_startProfilerIdleNotifier", "_kill", "loadEnvFile", "setSourceMapsEnabled", "cwd", "reallyExit"]) { if (k === "reallyExit") continue; try { Object.defineProperty(process, k, { value: no, writable: false, configurable: false }); } catch { try { process[k] = no; } catch { /* checked by the test */ } } }
  for (const k of ["mainModule", "env", "argv", "execArgv", "execPath", "argv0", "config", "versions", "report", "features", "release", "title"]) { const v = k === "env" ? Object.create(null) : k === "argv" || k === "execArgv" ? [] : undefined; try { Object.defineProperty(process, k, { value: v, writable: false, configurable: false }); } catch { try { process[k] = v; } catch { /* checked by the test */ } } }
  for (const k of Reflect.ownKeys(globalThis)) {
    if (LANGUAGE.has(k) || k === Symbol.toStringTag) continue;
    try { if (!delete globalThis[k]) Object.defineProperty(globalThis, k, { value: undefined, writable: false, configurable: false }); } catch { try { globalThis[k] = undefined; } catch { /* checked by the test */ } }
  }
}
