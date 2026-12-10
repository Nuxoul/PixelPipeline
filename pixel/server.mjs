/**
 * PixelPipeline — pixel workbench server. Zero npm dependencies, Node 20+.
 *   node pixel/server.mjs            → http://127.0.0.1:4280/
 * env: PORT, PP_DATA_DIR (default pixel/data), PP_VFX_URL (link to the VFX studio)
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createStore } from "./lib/store.mjs";
import { createLife } from "./lib/restart.mjs";
import { letIn } from "./lib/own-page.mjs";
import { handlePageSettings } from "./lib/page-settings.mjs";
import { listModels, generateImages, AI_FORMATS } from "./lib/ai.mjs";
import { decodePng, dataUrlToBuffer, sniffImage } from "./lib/png.mjs";
import { safeFileName, SPRITE_TARGETS } from "./shared/sprite-export.js";
import { handleCharacterApi } from "./lib/character-routes.mjs";
import { ATLAS_TARGETS } from "./shared/atlas.js";
import { framesOf, animationFx, assetGrip, assetAim } from "./lib/export-frames.mjs";
import { as, turn, ask, commit, startWorkers, heavyState } from "./lib/heavy.mjs";
import { settled, stampOf, STAMP } from "./lib/stamp.mjs";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(process.env.PP_DATA_DIR || path.join(DIR, "data"));
const PORT = Number(process.env.PORT || 4280);
const VFX_URL = process.env.PP_VFX_URL || "http://127.0.0.1:4180/app/";
const MAX_BODY = 64 * 1024 * 1024;
const store = createStore(DATA_DIR);
const life = createLife({ side: "pixel", root: path.join(DIR, "..") });

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8", ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".png": "image/png", ".jpg": "image/jpeg",
  ".webp": "image/webp", ".gif": "image/gif", ".svg": "image/svg+xml", ".txt": "text/plain; charset=utf-8"
};

function isInside(parent, child) {
  const rel = path.relative(parent, child);
  return Boolean(rel) && !rel.startsWith("..") && !path.isAbsolute(rel);
}

export function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(body);
}

export function readJsonBody(req, max = MAX_BODY) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let n = 0;
    req.on("data", c => {
      n += c.length;
      if (n > max) { reject(Object.assign(new Error("请求太大"), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", () => {
      if (!n) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8"))); } catch { reject(Object.assign(new Error("JSON 格式不对"), { status: 400 })); }
    });
    req.on("error", reject);
  });
}

/** v: the state of the file the address is about (lib/stamp.mjs): as long as it is that one the browser may keep it, forever */
function serveFile(res, full, v = null) {
  let s;
  try { s = fs.statSync(full); } catch { s = null; }
  if (!s || s.isDirectory()) { res.writeHead(404); res.end("Not found"); return; }
  // another state of the file than the one the page wants: its sizes wouldn't fit. The page reads the list again
  if (v && STAMP.test(v) && stampOf(full) !== v) { res.writeHead(409, { "Cache-Control": "no-store" }); res.end("changed"); return; }
  // (read in one go: nothing can be written in between)
  if (v && s.size < 4e6 && settled(full, v)) { let buf; try { buf = fs.readFileSync(full); } catch { res.writeHead(404); res.end("Not found"); return; } res.writeHead(200, { "Content-Type": MIME[path.extname(full).toLowerCase()] || "application/octet-stream", "Content-Length": buf.length, "Cache-Control": "private, max-age=31536000, immutable" }); res.end(buf); return; }
  res.writeHead(200, { "Content-Type": MIME[path.extname(full).toLowerCase()] || "application/octet-stream", "Cache-Control": "no-store" });
  fs.createReadStream(full).pipe(res);
}

/** PNG data URL from the browser → { buf, w, h, rgba } (checks it really is a PNG) */
export function pngFromDataUrl(dataUrl) {
  const buf = dataUrlToBuffer(dataUrl);
  if (!buf || sniffImage(buf)?.ext !== "png") throw Object.assign(new Error("图片要是 PNG"), { status: 400 });
  const { w, h, rgba } = decodePng(buf);
  return { buf, w, h, rgba };
}

function openFolder(full) {
  const cmd = process.platform === "win32" ? "explorer.exe" : process.platform === "darwin" ? "open" : "xdg-open";
  spawn(cmd, [full], { detached: true, stdio: "ignore" }).unref();
}

// ─── styles ────────────────────────────────────────────────────────────────────
const TEAM_STYLES = path.join(DIR, "presets", "styles.json");
const TEAM_STYLE_REFS = path.join(DIR, "presets", "style-refs");
const STYLE_ID = /^[a-z0-9_-]{1,40}$/i;

function cleanStyle(st) {
  const hex = v => String(v).replace("#", "").toLowerCase();
  return {
    id: STYLE_ID.test(st.id || "") ? st.id : `st_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
    name: String(st.name || "未命名风格").slice(0, 60),
    prefix: String(st.prefix || "").slice(0, 4000),
    palette: (Array.isArray(st.palette) ? st.palette : []).map(hex).filter(h => /^[0-9a-f]{6}$/.test(h)).slice(0, 256),
    refs: (Array.isArray(st.refs) ? st.refs : []).filter(f => /^[a-z0-9_]+\.png$/i.test(f)).slice(0, 4),
    colors: Math.max(0, Math.min(256, Math.round(+st.colors || 0))),
    outline: st.outline !== false,
    ...(st.note ? { note: String(st.note).slice(0, 500) } : {})
  };
}

const styleRefDir = scope => (scope === "team" ? TEAM_STYLE_REFS : store.paths.styleRefs);

function loadStyles() {
  let team = [];
  try { team = JSON.parse(fs.readFileSync(TEAM_STYLES, "utf8")).styles || []; } catch {}
  const url = (scope, f) => (scope === "team" ? `/presets/style-refs/${f}` : `/data/style-refs/${f}`);
  // hand-edited files may miss fields: same shape as saved ones (a missing id gets a fixed one so the choice sticks)
  const withUrls = (list, scope) => (Array.isArray(list) ? list : []).filter(st => st && typeof st === "object").map((st, i) => {
    const c = cleanStyle({ ...st, id: STYLE_ID.test(st.id || "") ? st.id : `${scope}_${i + 1}` });
    return { ...c, scope, refUrls: c.refs.map(f => url(scope, f)) };
  });
  return [...withUrls(team, "team"), ...withUrls(store.readLocalStyles(), "mine")];
}

const KEPT_REFS = path.join(store.paths.trash, "style-refs");
function saveStyles(scope, list) {
  const here = styleRefDir(scope), there = styleRefDir(scope === "team" ? "mine" : "team");
  // a reference picture uploaded while the style pointed at the other place (or a style moved between 我的 / 团队) → copy it over
  const clean = (Array.isArray(list) ? list : []).map(cleanStyle).map(st => ({
    ...st,
    refs: st.refs.filter(f => {
      if (fs.existsSync(path.join(here, f))) return true;
      // (kept: pictures of styles he deleted, so that 撤销 finds them)
      const from = [there, KEPT_REFS].map(d => path.join(d, f)).find(x => fs.existsSync(x));
      if (!from) return false;
      fs.mkdirSync(here, { recursive: true });
      fs.copyFileSync(from, path.join(here, f));
      return true;
    })
  }));
  if (scope === "team") {
    let doc = {};
    try { doc = JSON.parse(fs.readFileSync(TEAM_STYLES, "utf8")); } catch {}
    doc.styles = clean;
    fs.writeFileSync(TEAM_STYLES, JSON.stringify(doc, null, 2) + "\n", "utf8");
    // pictures no team style uses any more (deleted / moved to 我的) would only sit in git: remove them (only names this program makes)
    const used = new Set(clean.flatMap(st => st.refs));
    for (const f of fs.existsSync(here) ? fs.readdirSync(here) : []) if (/^s\d{8}_[0-9a-f]{8}\.png$/.test(f) && !used.has(f)) { fs.mkdirSync(KEPT_REFS, { recursive: true }); fs.copyFileSync(path.join(here, f), path.join(KEPT_REFS, f)); fs.rmSync(path.join(here, f), { force: true }); }
  } else store.saveLocalStyles(clean);
  return loadStyles();
}

function loadPresets() {
  const team = JSON.parse(fs.readFileSync(path.join(DIR, "presets", "presets.json"), "utf8"));
  const mine = store.readLocalPresets();
  return { ...team, teamKinds: team.kinds, myKinds: mine.kinds || [], kinds: [...team.kinds, ...(mine.kinds || []).map(k => ({ ...k, mine: true }))] };
}

// ─── export ────────────────────────────────────────────────────────────────────

/** a file of an asset: its bytes, null = not there (or not in its folder) */
const fileOf = asset => { const dir = store.assetDir(asset.id); return f => { const full = path.resolve(dir, String(f || "")); try { return f && isInside(dir, full) ? fs.readFileSync(full) : null; } catch { return null; } }; };
export const assetAnimations = asset => framesOf(asset, fileOf(asset));
export { assetGrip, assetAim };
/** the same for a worker: every file it may need */
function packed(asset) {
  const read = fileOf(asset), v = asset.versions.find(x => x.v === asset.current) || asset.versions.at(-1), { id, name, pivot, kind, grip, aim, current, versions, animations } = asset;
  const files = animations?.length ? animations.flatMap(a => [a.file, a.layers?.back, a.layers?.front]).filter(f => typeof f === "string" && f) : [v.file];
  return { asset: { id, name, pivot, kind, grip, aim, current, versions, animations }, files: new Map(files.map(f => [f, read(f)])) };
}

/** what the effects of these assets look like: as they are in the VFX workbench now, else the copies kept with the asset → { effects?, notes: [中文] } */
async function effectsOf(list) {
  const effects = new Map(), notes = [];
  for (const asset of list) {
    const fired = (asset.animations || []).flatMap(a => animationFx(a).fx || []);
    if (!fired.length) continue;
    const { clipsFor } = await import("./lib/fx-routes.mjs");
    const r = await clipsFor(ctx, store.assetDir(asset.id), fired.map(f => f.effect), fired.filter(f => f.sound).map(f => f.effect));
    for (const [key, clip] of r.clips) if (!effects.has(key) || r.sounds.has(key)) effects.set(key, { clip, wav: r.sounds.get(key) || null });
    const names = [...r.stale].map(k => r.clips.get(k).name);
    if (names.length) notes.push(r.off ? `特效工作台没开，特效「${names.join("」「")}」用的是上次存下来的画面。刚改过的话，打开特效工作台再导一次。` : `特效「${names.join("」「")}」在特效工作台里找不到了，用的是上次存下来的画面。`);
  }
  return { ...(effects.size ? { effects } : {}), notes: [...new Set(notes)] };
}

async function exportAsset(asset, options) {
  const exportName = String(options.exportName || "").trim() || asset.name;
  const base = safeFileName(exportName);
  const outDir = path.join(store.paths.exports, base);
  if (!isInside(store.paths.exports, outDir)) throw Object.assign(new Error("导出名不合法"), { status: 400 });
  const targets = (options.targets || SPRITE_TARGETS).filter(t => SPRITE_TARGETS.includes(t));
  const { effects, notes } = await effectsOf([asset]);
  commit();
  const r = await ask("sprite", packed(asset), { name: asset.name, exportName, pivot: asset.pivot, effects, options: { ...options, targets } });
  if (notes.length) r.summary.warnings = [...(r.summary.warnings || []), ...notes];
  const written = await writeExport(outDir, targets, r.files);
  return { outDir, relDir: path.relative(DATA_DIR, outDir).replace(/\\/g, "/"), files: written, summary: r.summary };
}

let exporting = Promise.resolve();
/** hundreds of small files: one export after the other, with room for the pages in between */
function writeExport(outDir, targets, files) {
  const run = async () => {
    const written = [], pause = () => new Promise(r => setImmediate(r));
    for (const t of targets) fs.rmSync(path.join(outDir, t), { recursive: true, force: true });
    for (const [i, f] of files.entries()) {
      const full = path.resolve(outDir, f.path);
      if (!isInside(outDir, full)) continue;
      if (i % 8 === 7) await pause();
      fs.mkdirSync(path.dirname(full), { recursive: true });
      if (f.data) fs.writeFileSync(full, f.data); else fs.writeFileSync(full, f.text, "utf8");
      written.push(f.path);
    }
    return written;
  }, p = exporting.then(run, run);
  exporting = p.catch(() => null);
  return p;
}

/** 合批：several library assets → atlas pages + per-engine slicing data under exports/atlas_<name>/ (lib/atlas-job.mjs; this waits for it) */
async function exportAtlas(assetIds, options) {
  commit();
  return (await import("./lib/atlas-job.mjs")).startAtlas(ctx, assetIds || [], options || {}).end;
}
/** a finished 合批 (written into tmp) in its place: the engines' folders of the last one are replaced, in the line of the other exports */
function placeExport(outDir, targets, tmp) {
  // (Windows: a folder that is being looked at may refuse for a moment)
  const move = async (from, to) => { for (let k = 0; ; k++) { try { fs.renameSync(from, to); return; } catch (err) { if (k > 20) throw err; await new Promise(r => setTimeout(r, 250)); } } };
  const run = async () => {
    fs.mkdirSync(outDir, { recursive: true });
    // the old ones are moved aside and deleted afterwards, on another thread: tens of thousands of files
    const old = path.join(tmp, ".old");
    fs.mkdirSync(old, { recursive: true });
    for (const e of new Set([...targets, ...fs.readdirSync(tmp).filter(x => x !== ".old")])) if (fs.existsSync(path.join(outDir, e))) await move(path.join(outDir, e), path.join(old, e));
    for (const e of fs.readdirSync(tmp)) if (e !== ".old") await move(path.join(tmp, e), path.join(outDir, e));
  }, p = exporting.then(run, run);
  exporting = p.catch(() => null);
  return p;
}
const ATLAS_TMP = path.join(DATA_DIR, ".atlas-tmp");
fs.rmSync(ATLAS_TMP, { recursive: true, force: true });

// ─── api ───────────────────────────────────────────────────────────────────────

const ctx = { store, sendJson, readJsonBody, pngFromDataUrl, assetAnimations, exportAsset, DATA_DIR, vfxUrl: VFX_URL, loadPresets, loadStyles, saveStyles, styleRefDir, exportAtlas, atlas: { packed, effectsOf, place: placeExport, tmpRoot: ATLAS_TMP } };

async function handleApi(req, res, url) {
  const p = url.pathname, m = req.method || "GET";

  if (p === "/api/info") return sendJson(res, 200, { ok: true, app: "pixelpipeline", root: path.join(DIR, ".."), mcp: [path.join(DIR, "..", "mcp", "server.mjs")].find(f => fs.existsSync(f)) || null, node: process.execPath === path.join(DIR, "..", "runtime", "node.exe") ? process.execPath : "node", vfxUrl: VFX_URL, dataDir: DATA_DIR, formats: AI_FORMATS, targets: SPRITE_TARGETS, life: life.info() });
  if (p === "/api/doing") return sendJson(res, 200, { ok: true, ais, ...heavyState() });
  if (p === "/api/restart") return life.restart(req, res);
  if (p === "/api/page-settings") return handlePageSettings(req, res, path.join(DATA_DIR, "page-settings.json"), url.searchParams.has("take"));
  if (p === "/api/presets" && m === "GET") return sendJson(res, 200, { ok: true, ...loadPresets() });
  if (p === "/api/presets/mine" && m === "PUT") {
    const b = await readJsonBody(req);
    store.saveLocalPresets({ kinds: b.kinds });
    return sendJson(res, 200, { ok: true, ...loadPresets() });
  }

  if (p === "/api/styles" && m === "GET") return sendJson(res, 200, { ok: true, styles: loadStyles() });
  if ((p === "/api/styles/mine" || p === "/api/styles/team") && m === "PUT") {
    const b = await readJsonBody(req);
    return sendJson(res, 200, { ok: true, styles: saveStyles(p.endsWith("team") ? "team" : "mine", b.styles) });
  }
  if (p === "/api/styles/ref" && m === "POST") {
    // a style reference picture (PNG data URL) → stored next to the team or my styles
    const b = await readJsonBody(req);
    const png = pngFromDataUrl(b.png);
    const team = b.scope === "team";
    const file = store.saveStyleRef(team ? TEAM_STYLE_REFS : store.paths.styleRefs, png.buf);
    return sendJson(res, 200, { ok: true, file, url: team ? `/presets/style-refs/${file}` : `/data/style-refs/${file}` });
  }

  if (p === "/api/services" && m === "GET") return sendJson(res, 200, { ok: true, services: store.readServices().map(store.publicService) });
  if (p === "/api/services" && m === "PUT") {
    const b = await readJsonBody(req);
    return sendJson(res, 200, { ok: true, services: store.saveServices(b.services) });
  }
  if (p === "/api/services/models" && m === "POST") {
    const b = await readJsonBody(req);
    const saved = store.readServices().find(s => s.id === b.id);
    let apiKey = String(b.apiKey || "").trim();
    const host = u => { try { return new URL(u).host.toLowerCase(); } catch { return ""; } };
    if (!apiKey && saved && host(saved.baseUrl) === host(b.baseUrl || saved.baseUrl)) apiKey = saved.apiKey;
    const r = await listModels({ baseUrl: b.baseUrl || saved?.baseUrl, apiKey });
    return sendJson(res, 200, { ok: true, ...r });
  }

  if (p === "/api/generate" && m === "POST") {
    const b = await readJsonBody(req);
    const service = store.readServices().find(s => s.id === b.serviceId);
    if (!service) return sendJson(res, 400, { ok: false, error: "先在「设置」里加一个 AI 服务" });
    const t0 = Date.now();
    const ac = new AbortController();
    res.on("close", () => { if (!res.writableEnded) ac.abort(); });
    const r = await generateImages({
      service, model: b.model, prompt: String(b.prompt || ""), n: Math.min(8, Math.max(1, +b.n || 1)),
      size: b.size || "", refImages: Array.isArray(b.refImages) ? b.refImages.slice(0, 8) : [], extra: b.extra || {}, signal: ac.signal
    });
    const images = r.images.map(im => {
      const file = store.saveRaw(im.buf, im.ext);
      return { file, url: `/data/raw/${file}`, mime: im.mime };
    });
    // (what he asked for: so that the pictures can be found again later)
    if (b.note) try { (await import("./lib/versions.mjs")).rawNote(ctx, images.map(i => i.file), b.note); } catch (err) { console.error(err); }
    return sendJson(res, 200, { ok: true, images, endpoint: r.endpoint, text: r.text || "", errors: r.errors || [], ms: Date.now() - t0 });
  }

  if (p === "/api/assets" && m === "GET") return sendJson(res, 200, { ok: true, assets: store.listAssets(url.searchParams.get("q") || "") });
  if (p === "/api/assets" && m === "POST") {
    const b = await readJsonBody(req);
    const png = pngFromDataUrl(b.png);
    const a = store.createAsset(b, png.buf, b.rawFile, png);
    return sendJson(res, 200, { ok: true, asset: a });
  }
  const am = /^\/api\/assets\/([a-z0-9_-]+)(?:\/(versions|export|open))?$/i.exec(p);
  if (am) {
    const [, id, sub] = am;
    const asset = store.readAsset(id);
    if (!asset) return sendJson(res, 404, { ok: false, error: "找不到这个素材" });
    if (!sub && m === "GET") return sendJson(res, 200, { ok: true, asset });
    if (!sub && m === "PATCH") return sendJson(res, 200, { ok: true, asset: store.updateAsset(id, await readJsonBody(req)) });
    if (!sub && m === "DELETE") return sendJson(res, 200, { ok: store.deleteAsset(id) });
    if (sub === "versions" && m === "POST") {
      const b = await readJsonBody(req);
      const png = pngFromDataUrl(b.png);
      return sendJson(res, 200, { ok: true, asset: store.addVersion(id, png.buf, b.rawFile, { w: png.w, h: png.h, params: b.params, palette: b.palette, note: b.note }) });
    }
    if (sub === "export" && m === "POST") {
      const b = await readJsonBody(req);
      return sendJson(res, 200, { ok: true, ...await (await import("./lib/exports.mjs")).exportFrom(ctx, store.readAsset(id) || asset, b.options) });
    }
  }

  if (p.startsWith("/api/actions/") && await (await import("./lib/action-routes.mjs")).handleActionsApi(req, res, url, ctx)) return;
  if (p.startsWith("/api/things/") && await (await import("./lib/things.mjs")).handleThingsApi(req, res, url, ctx)) return;

  if (p === "/api/exports" && m === "GET") return sendJson(res, 200, { ok: true, items: (await import("./lib/exports.mjs")).listExports(ctx) });
  if (p === "/api/atlas" && m === "POST") {
    // start: → { job } at once, the page asks how far it is (GET /api/atlas/job/<id>). Without: the answer when it is done
    const b = await readJsonBody(req), J = await import("./lib/atlas-job.mjs");
    const job = J.startAtlas(ctx, Array.isArray(b.assetIds) ? b.assetIds : [], b.options || {}, { ready: true });
    if (b.start) return sendJson(res, 200, { ok: true, job: J.atlasJob(job.id) });
    return sendJson(res, 200, { ok: true, ...await job.end });
  }
  { const jm = /^\/api\/atlas\/job\/([\w-]+)(\/stop)?$/.exec(p);
    if (jm) { const J = await import("./lib/atlas-job.mjs"), v = jm[2] && m === "POST" ? J.stopAtlas(jm[1]) : J.atlasJob(jm[1]); return v ? sendJson(res, 200, { ok: true, job: v }) : sendJson(res, 404, { ok: false, error: "这个合批已经不在了（工作台重启过，或者是半小时以前的）" }); } }

  if (p === "/api/open-folder" && m === "POST") {
    const b = await readJsonBody(req);
    const full = path.resolve(DATA_DIR, String(b.relDir || ""));
    if (!isInside(DATA_DIR, full) || !fs.existsSync(full)) return sendJson(res, 400, { ok: false, error: "文件夹不存在" });
    openFolder(full);
    return sendJson(res, 200, { ok: true });
  }

  if (p === "/api/changes" && m === "GET") return (await import("./lib/changes.mjs")).handleChangesApi(req, res, url, ctx);
  if (p.startsWith("/api/mcp/") && await (await import("./lib/mcp-routes.mjs")).handleMcpApi(req, res, url, ctx)) return;
  if (p.startsWith("/api/character/") && await handleCharacterApi(req, res, url, ctx)) return;
  if (p.startsWith("/api/rig-before/") && await (await import("./lib/rig-before.mjs")).handleBeforeApi(req, res, url, ctx)) return;
  if (p.startsWith("/api/rig-clear/") && await (await import("./lib/rig-clear.mjs")).handleRigClearApi(req, res, url, ctx)) return;
  if (p.startsWith("/api/rig/") && await (await import("./lib/rig-routes.mjs")).handleRigApi(req, res, url, ctx)) return;
  if (/^\/api\/motions(\/|$)/.test(p) && await (await import("./lib/motion-routes.mjs")).handleMotionApi(req, res, url, ctx)) return;
  if (p.startsWith("/api/fx/") && await (await import("./lib/fx-routes.mjs")).handleFxApi(req, res, url, ctx)) return;

  return sendJson(res, 404, { ok: false, error: `没有这个接口：${m} ${p}` });
}

// ─── server ────────────────────────────────────────────────────────────────────

let ais = 0;   // questions of programs (AIs) that are being worked on
export function createServer() {
  return http.createServer((req, res) => {
    let url, p;
    try { url = new URL(req.url || "/", "http://127.0.0.1"); p = decodeURIComponent(url.pathname); } catch { res.writeHead(400); res.end(); return; }
    // only this page and programs on this computer, for every address. (The VFX page reads one thing here: the stage picture)
    if (!letIn(req, res, p, p === "/api/fx/stage" && req.method === "GET" ? new URL(VFX_URL).origin : null)) return;
    if (!life.enter(req, res, p)) return;   // it is being restarted: the page sends it again afterwards
    if (p.startsWith("/api/")) {
      // pages first: what a program asks for (an AI) is done piece by piece, with room for the pages in between
      const page = Boolean(req.headers["x-pp-client"] || req.headers["sec-fetch-site"]);
      if (!page) { ais++; res.on("close", () => { ais--; }); }
      as(page, async () => { await turn(); return handleApi(req, res, url); }).catch(err => {
        if (!res.headersSent) sendJson(res, err.status || 400, { ok: false, ...(err.more || {}), error: err.message || String(err) });
      });
      return;
    }
    if (p === "/" || p === "/index.html") return serveFile(res, path.join(DIR, "web", "index.html"));
    for (const [prefix, root] of [["/web/", path.join(DIR, "web")], ["/shared/", path.join(DIR, "shared")], ["/presets/", path.join(DIR, "presets")]]) {
      if (p.startsWith(prefix)) {
        const full = path.resolve(root, p.slice(prefix.length));
        if (!isInside(root, full)) break;
        return serveFile(res, full);
      }
    }
    if (p.startsWith("/data/")) {
      const full = path.resolve(DATA_DIR, p.slice(6));
      const okDir = [store.paths.raw, store.paths.library, store.paths.exports, store.paths.styleRefs].some(d => isInside(d, full));
      if (okDir && /\.(png|jpe?g|webp|gif|json|txt)$/i.test(full)) return serveFile(res, full, url.searchParams.get("v"));
    }
    res.writeHead(404); res.end("Not found");
  });
}

export function listen(server, port = PORT) {
  // a port given on purpose (PORT=…) is used as is; only the default may move to a free one
  const ports = process.env.PORT ? [port] : [port, port + 1, port + 2, 14280, 24280, 0];
  return new Promise((resolve, reject) => {
    const tryNext = i => {
      if (i >= ports.length) return reject(new Error("没有可用端口"));
      server.once("error", err => (["EADDRINUSE", "EACCES"].includes(err.code) ? tryNext(i + 1) : reject(err)));
      server.listen(ports[i], "127.0.0.1", () => resolve(server.address().port));
    };
    tryNext(0);
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = createServer();
  server.requestTimeout = 0;
  startWorkers();
  listen(server).then(port => {
    console.log(`像素工作台：http://127.0.0.1:${port}/`);
  }).catch(err => { console.error(err.message); process.exit(1); });
}
