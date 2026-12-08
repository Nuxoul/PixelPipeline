// A small MCP client for the tests and for trying things by hand: starts mcp/server.mjs and talks to it like Claude Code does (one JSON message per line).
//   const c = connect({ env }); await c.init(); await c.tools(); await c.call("look", { … }) → { text, images: [Buffer], isError, content }; await c.close()
//   by hand:  node pixel/test/mcp-client.mjs <tool> '<arguments as JSON>' [folder for the pictures]      (env PP_PIXEL_URL, PP_VFX_URL)   without a tool: the list
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

export const SERVER = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "mcp", "server.mjs");

export function connect({ env = {}, server = SERVER, cwd } = {}) {
  const p = spawn(process.execPath, [server], { env: { ...process.env, ...env }, cwd, stdio: ["pipe", "pipe", "pipe"] }), waiting = new Map(), other = [];
  let buf = "", n = 0, err = "";
  p.stdout.setEncoding("utf8"); p.stderr.setEncoding("utf8");
  p.stderr.on("data", d => { err += d; });
  p.stdout.on("data", d => { buf += d; const l = buf.split("\n"); buf = l.pop(); for (const s of l) { let m; try { m = JSON.parse(s); } catch { other.push(s); continue; } const w = waiting.get(m.id); if (w && !Array.isArray(m)) { waiting.delete(m.id); w(m); } else other.push(m); } });
  const send = m => p.stdin.write(typeof m === "string" ? `${m}\n` : `${JSON.stringify(m)}\n`);
  const request = (method, params, id = ++n) => new Promise(ok => { waiting.set(id, ok); send({ jsonrpc: "2.0", id, method, ...(params === undefined ? {} : { params }) }); });
  return {
    process: p, other, send, request, get err() { return err; }, get lastId() { return n; },
    async init(protocolVersion = "2025-06-18") { const r = await request("initialize", { protocolVersion, capabilities: {}, clientInfo: { name: "test", version: "1" } }); send({ jsonrpc: "2.0", method: "notifications/initialized" }); return r.result; },
    async tools() { return (await request("tools/list")).result.tools; },
    async call(name, args = {}) { const r = await request("tools/call", { name, arguments: args }); if (r.error) return { error: r.error, text: r.error.message, isError: true, images: [] }; const c = r.result.content; return { text: c.filter(x => x.type === "text").map(x => x.text).join("\n"), images: c.filter(x => x.type === "image").map(x => Buffer.from(x.data, "base64")), isError: Boolean(r.result.isError), content: c }; },
    close: () => new Promise(ok => { p.once("exit", code => ok(code)); p.stdin.end(); })
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , tool, args = "{}", dir = "."] = process.argv, c = connect();
  await c.init();
  if (!tool) for (const t of await c.tools()) console.log(`${t.name}: ${t.description}`);
  else { const r = await c.call(tool, JSON.parse(args)); console.log(r.text); r.images.forEach((b, i) => { const f = path.resolve(dir, `${tool}_${Date.now()}_${i}.png`); fs.writeFileSync(f, b); console.log(`[picture: ${f}]`); }); if (r.isError) process.exitCode = 1; }
  await c.close();
}
