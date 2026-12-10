#!/usr/bin/env node
/**
 * PixelPipeline — MCP server: other AIs (Claude Code, Codex, Cursor …) use the two workbenches themselves. Contract: docs/MCP-接口约定.md, section 1.
 *   node mcp/server.mjs        stdio, one JSON-RPC message per line, no packages to install, Node 20+
 * env: PP_PIXEL_URL, PP_VFX_URL (default: the running workbench on this computer)
 *
 * It only speaks the protocol here (tools.mjs has the tools) and only talks to the workbenches over http://127.0.0.1. stdout belongs to the protocol: everything
 * else goes to stderr. It keeps no state a client needs: a client may ask for tools without initialize, or speak a newer version of the protocol.
 */
import { TOOLS, INSTRUCTIONS, createSession } from "./tools.mjs";

console.log = console.info = console.debug = (...a) => console.error(...a);

const OLDEST = "2024-11-05", NEWEST = "2025-11-25", MAX_TEXT = 20000;
const session = createSession(), running = new Map();   // request id → AbortController
const write = m => process.stdout.write(`${JSON.stringify(m)}\n`);

/** what was sent against what the tool takes; → a sentence about the first thing that is wrong, or "" */
function wrong(schema, args) {
  const props = schema.properties || {}, names = Object.keys(props);
  for (const k of schema.required || []) if (args[k] === undefined || args[k] === null || args[k] === "") return `"${k}" is missing${props[k]?.description ? ` (${props[k].description})` : ""}`;
  for (const [k, v] of Object.entries(args)) {
    const p = props[k];
    if (!p) return `there is no "${k}" here. It takes: ${names.join(", ") || "nothing"}`;
    if (v === undefined || v === null) continue;
    const is = Array.isArray(v) ? "array" : Number.isInteger(v) ? "integer" : typeof v, types = [p.type].flat().filter(Boolean);
    if (types.length && !types.includes(is) && !(is === "integer" && types.includes("number"))) return `"${k}" must be ${types.join(" or ")}, not ${is}`;
    if (p.enum && !p.enum.includes(v)) return `"${k}" must be one of: ${p.enum.join(", ")}`;
  }
  return "";
}

async function callTool(params, signal) {
  const tool = TOOLS.find(t => t.name === params?.name);
  if (!tool) throw Object.assign(new Error(`Unknown tool: ${String(params?.name).slice(0, 80)}. Tools: ${TOOLS.map(t => t.name).join(", ")}`), { code: -32602 });
  const args = params.arguments && typeof params.arguments === "object" && !Array.isArray(params.arguments) ? params.arguments : {}, bad = wrong(tool.inputSchema, args);
  const say = (text, isError) => ({ content: [{ type: "text", text: text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}\n… (cut off at ${MAX_TEXT} characters)` : text }], ...(isError ? { isError: true } : {}) });
  if (bad) return say(`${tool.name}: ${bad}`, true);
  try {
    // (a tool that takes long says how far it is, when the client asked for that)
    const token = params._meta?.progressToken, progress = token === undefined ? null : (n, message) => write({ jsonrpc: "2.0", method: "notifications/progress", params: { progressToken: token, progress: n, message } });
    const r = await tool.run(session, args, signal, progress), out = say(typeof r === "string" ? r : r.text, false);
    for (const png of r.images || []) out.content.push({ type: "image", data: png, mimeType: "image/png" });
    return out;
  } catch (err) {
    if (!err.expected) console.error(err);
    return say(err.expected ? err.message : `Something went wrong in the MCP server: ${err.message}`, true);
  }
}

const METHODS = {
  initialize(p) {
    const asked = String(p?.protocolVersion || ""), known = /^\d{4}-\d{2}-\d{2}$/.test(asked) && asked >= OLDEST;
    // (only tools are used here, they are the same in all versions so far: say yes to the version the client speaks)
    return { protocolVersion: known ? asked : NEWEST, capabilities: { tools: { listChanged: false } }, serverInfo: { name: "pixel-workbench", title: "像素工作台", version: "1.0.0" }, instructions: INSTRUCTIONS };
  },
  ping: () => ({}),
  "tools/list": () => ({ tools: TOOLS.map(({ name, description, inputSchema, annotations }) => ({ name, description, inputSchema, ...(annotations ? { annotations } : {}) })) }),
  "tools/call": callTool,
  "resources/list": () => ({ resources: [] }), "resources/templates/list": () => ({ resourceTemplates: [] }), "prompts/list": () => ({ prompts: [] }), "logging/setLevel": () => ({})
};

async function handle(m) {
  if (!m || typeof m !== "object" || Array.isArray(m) || m.jsonrpc !== "2.0") return { jsonrpc: "2.0", id: m?.id ?? null, error: { code: -32600, message: "Not a JSON-RPC 2.0 message" } };
  if (m.method === undefined) return null;   // an answer to something we never asked
  if (m.id === undefined || m.id === null) { if (m.method === "notifications/cancelled") running.get(m.params?.requestId)?.abort(); return null; }
  const run = Object.hasOwn(METHODS, m.method) ? METHODS[m.method] : null;
  if (!run) return { jsonrpc: "2.0", id: m.id, error: { code: -32601, message: `Method not found: ${String(m.method).slice(0, 80)}` } };
  const stop = new AbortController();
  running.set(m.id, stop);
  try { const result = await run(m.params, stop.signal); return stop.signal.aborted ? null : { jsonrpc: "2.0", id: m.id, result }; } catch (err) { return { jsonrpc: "2.0", id: m.id, error: { code: err.code && Number.isInteger(err.code) ? err.code : -32603, message: err.message || String(err) } }; } finally { running.delete(m.id); }
}

let buf = "", open = 0, ended = false;
const leave = () => { if (ended && !open) process.exit(0); };
async function line(s) {
  if (!s.trim()) return;
  let m;
  try { m = JSON.parse(s); } catch { write({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }); return; }
  open++;
  try {
    if (Array.isArray(m)) { const out = (await Promise.all(m.map(handle))).filter(Boolean); if (out.length) write(out); } else { const out = await handle(m); if (out) write(out); }
  } finally { open--; leave(); }
}
process.stdin.setEncoding("utf8");
process.stdin.on("data", d => { buf += d; const lines = buf.split("\n"); buf = lines.pop(); for (const s of lines) line(s); });
process.stdin.on("end", () => { line(buf); ended = true; leave(); });
process.stdout.on("error", () => process.exit(0));   // the client is gone
