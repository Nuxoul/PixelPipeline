/**
 * The small settings of a page (last form, view switches, the weapon in the preview …) live in the browser. When he changes to another one (the app has a window
 * of its own), they go along: pixel/shared/first.js and take.html send and fetch them here. Only the workbench's own entries, names beginning with "pp.".
 *   GET → { ok, items: { name: text } | null }      PUT { items } → kept, unless there are some already (?take=1: these are the ones he used until now)
 */
import fs from "node:fs";
import path from "node:path";
import { ownPage } from "./restart.mjs";

const MAX = 400 * 1024;
const answer = (res, status, obj) => { res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }); res.end(JSON.stringify(obj)); };

export async function handlePageSettings(req, res, file, take = false) {
  if (!ownPage(req)) return answer(res, 403, { ok: false, error: "别的网页不能用" });
  if (req.method === "GET") { let items = null; try { items = JSON.parse(fs.readFileSync(file, "utf8")).items || null; } catch { /* none */ } return answer(res, 200, { ok: true, items }); }
  if (req.method !== "PUT" || !/^application\/json\b/i.test(req.headers["content-type"] || "")) return answer(res, 405, { ok: false, error: "不支持" });
  let body = "";
  for await (const c of req) { body += c; if (body.length > MAX) return answer(res, 413, { ok: false, error: "太大" }); }
  let src;
  try { src = JSON.parse(body).items; } catch { return answer(res, 400, { ok: false, error: "JSON 格式不对" }); }
  const items = {};
  for (const [k, v] of Object.entries(src && typeof src === "object" ? src : {})) if (/^pp\.[\w.]{1,60}$/.test(k) && typeof v === "string") items[k] = v;
  if (fs.existsSync(file) && !(take && Object.keys(items).length)) return answer(res, 200, { ok: true, kept: false });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ at: new Date().toISOString(), items }, null, 1));
  return answer(res, 200, { ok: true, kept: true, count: Object.keys(items).length });
}
