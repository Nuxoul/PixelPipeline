/**
 * Restarting without losing anything. Both servers use this file (the VFX one through vfx/vfx-studio/server.mjs, when the pixel folder is next to it);
 * start.mjs started them and starts them again. Contract: docs/MCP-接口约定.md, section 3.
 *
 *   const life = createLife({ side: "pixel" | "vfx", root });   root = the folder with pixel/, vfx/ and start.mjs
 *   life.enter(req, res, path)   first thing for every request: false = already answered (it is closing: 503, the page sends it again afterwards)
 *   life.info()                  for GET /api/info and /api/pp/info: { started, supervised, changed, settling, code, web, closing }
 *   life.restart(req, res)       POST /api/restart, /api/pp/restart
 *
 * changed: the code of the servers (code = a name for what is on the disk) is another one than when they were started. web: a name for the code of this side's page; the page compares it with the
 * one it was loaded with. Only contents count, not the time of a file, and only after four quiet seconds: while files are being copied nobody is told.
 *
 * With start.mjs (messages { pp: … } between it and its children):
 *   child → "restart"   somebody clicked. start.mjs first tries the new code out, then asks both servers to hold; both do → both go and come again
 *   start.mjs → "hold"  → "held" (nothing is being worked on; from now on every request gets 503) or "busy" with what is being done
 *   start.mjs → "go on" forget it;  "end" = leave
 * The answer to the click comes before anything ends: { ok: true } | { ok: false, busy: [中文] } | { ok: false, broken: true, error }.
 */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

export const AGAIN = 75;   // the exit code that means: start me again
const QUIET_MS = 4000, LOOK_MS = 2500;

// ─── which code ────────────────────────────────────────────────────────────────

/** [folder or file, which names] of the servers' own code, and of what the browser loads */
const CODE = {
  servers: [["start.mjs"], ["pixel/server.mjs"], ["pixel/lib", /\.m?js$/], ["pixel/shared", /\.m?js$/], ["vfx/vfx-studio/server.mjs"], ["vfx/vfx-studio/pp-routes.mjs"], ["vfx/vfx-studio/pp-own-page.mjs"], ["vfx/vfx-studio/pp-files.mjs"], ["vfx/vfx-studio/pp-assets.mjs"], ["vfx/vfx-studio/pp-host.mjs"], ["vfx/vfx-studio/host", /\.m?js$/], ["vfx/vfx-studio/ai", /\.m?js$/], ["vfx/vfx-studio/sdk", /\.(m?js|json)$/]],
  pixel: [["pixel/web", /\.(js|css|html)$/], ["pixel/shared", /\.js$/]],
  vfx: [["vfx/vfx-studio/ui-dist", /\.(js|css|html)$/], ["pixel/shared/life.js"], ["pixel/shared/fx-play.js"]]
};
const known = new Map();   // file → { stamp, sum }
function sumOf(file) {
  let s;
  try { s = fs.statSync(file); } catch { return null; }
  const stamp = `${s.mtimeMs}|${s.size}`, had = known.get(file);
  if (had?.stamp === stamp) return had.sum;
  let sum;
  try { sum = createHash("sha1").update(fs.readFileSync(file)).digest("hex"); } catch { return null; }
  known.set(file, { stamp, sum });
  return sum;
}
function filesOf(root, rel, re, out) {
  const full = path.join(root, rel);
  if (!re) { out.push(rel); return; }
  let list;
  try { list = fs.readdirSync(full, { withFileTypes: true }); } catch { return; }
  for (const e of list) {
    if (e.name.startsWith(".")) continue;
    if (e.isDirectory()) filesOf(root, `${rel}/${e.name}`, re, out);
    else if (re.test(e.name)) out.push(`${rel}/${e.name}`);
  }
}
export function codeStamp(root, what) {
  const files = [], h = createHash("sha1");
  for (const [rel, re] of CODE[what]) filesOf(root, rel, re, files);
  for (const f of files.sort()) h.update(`${f}:${sumOf(path.join(root, f))}\n`);
  return h.digest("hex").slice(0, 16);
}

// ─── what is being worked on ───────────────────────────────────────────────────

/** the sentence for him; null = only reading, the browser simply asks again */
function workOf(side, method, p) {
  if (method === "GET" || method === "HEAD" || /\/(restart|ai-draw)$/.test(p)) return null;
  if (side === "pixel" && (p === "/api/generate" || p.endsWith("/sheet"))) return "AI 出图";
  if (/\/motions\/ai$|\/ai\/motion$/.test(p)) return "AI 做动作";
  if (/^\/api\/(generate|ai)(\/|$)/.test(p)) return "AI 生成";
  if (/\/bake$/.test(p)) return "烘动画";
  if (/export|atlas/.test(p)) return "导出";
  return "保存";
}

/** this page, or a program on this computer (no Origin); a name that isn't this computer's own could be anybody's */
export function ownPage(req) {
  const local = /^(localhost|\[::1\]|127\.\d+\.\d+\.\d+)(:\d+)?$/;
  if (!local.test(req.headers.host || "")) return false;
  const o = req.headers.origin;
  if (o === undefined) return true;
  try { return new URL(o).host === req.headers.host; } catch { return false; }
}

const json = (res, status, obj, more = {}) => { res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...more }); res.end(JSON.stringify(obj)); };

export function createLife({ side, root }) {
  const started = Date.now(), supervised = Boolean(process.send && process.env.PP_SUPERVISED), boot = codeStamp(root, "servers"), work = new Map();
  let closing = false, n = 0, seen = { servers: boot, web: codeStamp(root, side), at: 0 }, looked = Date.now(), told = { servers: boot, web: seen.web };
  const asks = [];   // clicks that wait for start.mjs' answer

  if (supervised) {
    process.on("message", m => {
      if (m?.pp === "hold") {
        const list = [...new Set(work.values())];
        closing = !list.length;
        process.send(closing ? { pp: "held" } : { pp: "busy", list });
      } else if (m?.pp === "go on") closing = false;
      else if (m?.pp === "answer") { const f = asks.shift(); f?.(m.answer); }
      else if (m?.pp === "end") process.exit(AGAIN);
    });
    // start.mjs is gone (its window was closed): finish what is being written, then go too
    process.on("disconnect", () => { const t = Date.now(), end = () => { if (!work.size || Date.now() - t > 15000) process.exit(0); else setTimeout(end, 100); }; end(); });
  }

  return {
    enter(req, res, p) {
      if (!p.startsWith("/api/")) return true;
      const w = workOf(side, req.method || "GET", p);
      if (closing && !(p.endsWith("/info") && !w)) { json(res, 503, { ok: false, restarting: true, error: "工作台正在重启" }, { "X-PP-Restarting": "1" }); return false; }
      if (w) { const id = ++n; work.set(id, w); res.once("close", () => work.delete(id)); }
      return true;
    },
    info() {
      const now = Date.now();
      if (now - looked >= LOOK_MS) {
        looked = now;
        const s = codeStamp(root, "servers"), w = codeStamp(root, side);
        if (s !== seen.servers || w !== seen.web) seen = { servers: s, web: w, at: now };
      }
      if (now - seen.at >= QUIET_MS) told = { servers: seen.servers, web: seen.web };
      return { started, supervised, changed: told.servers !== boot, settling: told.servers !== seen.servers || told.web !== seen.web, code: told.servers, web: told.web, closing };
    },
    async restart(req, res) {
      if (req.method !== "POST") return json(res, 405, { ok: false, error: "要用 POST" });
      if (!ownPage(req) || !/^application\/json\b/i.test(req.headers["content-type"] || "")) return json(res, 403, { ok: false, error: "只有工作台自己的页面能重启它" });
      if (!supervised) return json(res, 409, { ok: false, alone: true, error: "工作台不是用 start.cmd 或图标打开的，自己重启不了" });
      const answer = await new Promise(r => { asks.push(r); process.send({ pp: "restart" }); });
      // (start.mjs waits until this has left)
      res.once("finish", () => { if (answer.ok) setTimeout(() => process.send({ pp: "answered" }), 30); });
      json(res, answer.ok ? 200 : 409, answer, { Connection: "close" });
    }
  };
}
