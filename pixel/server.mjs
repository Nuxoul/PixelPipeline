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
import { listModels, generateImages, AI_FORMATS } from "./lib/ai.mjs";
import { encodePng, decodePng, dataUrlToBuffer, sniffImage } from "./lib/png.mjs";
import { buildSpriteExport, safeFileName, SPRITE_TARGETS } from "./shared/sprite-export.js";
import { handleCharacterApi } from "./lib/character-routes.mjs";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(process.env.PP_DATA_DIR || path.join(DIR, "data"));
const PORT = Number(process.env.PORT || 4280);
const VFX_URL = process.env.PP_VFX_URL || "http://127.0.0.1:4180/app/";
const MAX_BODY = 64 * 1024 * 1024;
const store = createStore(DATA_DIR);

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

function serveFile(res, full) {
  if (!fs.existsSync(full) || fs.statSync(full).isDirectory()) { res.writeHead(404); res.end("Not found"); return; }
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

function loadPresets() {
  const team = JSON.parse(fs.readFileSync(path.join(DIR, "presets", "presets.json"), "utf8"));
  const mine = store.readLocalPresets();
  return { ...team, teamKinds: team.kinds, myKinds: mine.kinds || [], kinds: [...team.kinds, ...(mine.kinds || []).map(k => ({ ...k, mine: true }))] };
}

// ─── export ────────────────────────────────────────────────────────────────────

/** Frames of an asset for export: animations (strips) if it has any, otherwise the current still picture. */
export function assetAnimations(asset) {
  const dir = store.assetDir(asset.id);
  if (Array.isArray(asset.animations) && asset.animations.length) {
    return asset.animations.map(a => {
      const strip = decodePng(fs.readFileSync(path.join(dir, a.file)));
      const fw = a.frameW, fh = a.frameH;
      const frames = [];
      for (let i = 0; i < a.count; i++) {
        const rgba = new Uint8ClampedArray(fw * fh * 4);
        for (let y = 0; y < fh; y++) {
          const so = (y * strip.w + i * fw) * 4;
          rgba.set(strip.rgba.subarray(so, so + fw * 4), y * fw * 4);
        }
        frames.push({ rgba, w: fw, h: fh });
      }
      return { name: a.name, fps: a.fps, loop: a.loop, frames };
    });
  }
  const ver = asset.versions.find(v => v.v === asset.current) || asset.versions.at(-1);
  const img = decodePng(fs.readFileSync(path.join(dir, ver.file)));
  return [{ name: "default", fps: 1, loop: false, frames: [{ rgba: img.rgba, w: img.w, h: img.h }] }];
}

function exportAsset(asset, options) {
  const exportName = String(options.exportName || "").trim() || asset.name;
  const base = safeFileName(exportName);
  const outDir = path.join(store.paths.exports, base);
  if (!isInside(store.paths.exports, outDir)) throw Object.assign(new Error("导出名不合法"), { status: 400 });
  const targets = (options.targets || SPRITE_TARGETS).filter(t => SPRITE_TARGETS.includes(t));
  for (const t of targets) fs.rmSync(path.join(outDir, t), { recursive: true, force: true });
  const r = buildSpriteExport({ name: asset.name, exportName, animations: assetAnimations(asset), pivot: asset.pivot, options: { ...options, targets } });
  const written = [];
  for (const f of r.files) {
    const full = path.resolve(outDir, f.path);
    if (!isInside(outDir, full)) continue;
    fs.mkdirSync(path.dirname(full), { recursive: true });
    if (f.kind === "image") fs.writeFileSync(full, encodePng(f.width, f.height, f.rgba));
    else fs.writeFileSync(full, f.text, "utf8");
    written.push(f.path);
  }
  return { outDir, relDir: path.relative(DATA_DIR, outDir).replace(/\\/g, "/"), files: written, summary: r.summary };
}

// ─── api ───────────────────────────────────────────────────────────────────────

const ctx = { store, sendJson, readJsonBody, pngFromDataUrl, assetAnimations, DATA_DIR };

async function handleApi(req, res, url) {
  const p = url.pathname, m = req.method || "GET";

  if (p === "/api/info") return sendJson(res, 200, { ok: true, vfxUrl: VFX_URL, dataDir: DATA_DIR, formats: AI_FORMATS, targets: SPRITE_TARGETS });
  if (p === "/api/presets" && m === "GET") return sendJson(res, 200, { ok: true, ...loadPresets() });
  if (p === "/api/presets/mine" && m === "PUT") {
    const b = await readJsonBody(req);
    store.saveLocalPresets({ kinds: b.kinds });
    return sendJson(res, 200, { ok: true, ...loadPresets() });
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
      return sendJson(res, 200, { ok: true, ...exportAsset(asset, b.options || {}) });
    }
  }

  if (p === "/api/open-folder" && m === "POST") {
    const b = await readJsonBody(req);
    const full = path.resolve(DATA_DIR, String(b.relDir || ""));
    if (!isInside(DATA_DIR, full) || !fs.existsSync(full)) return sendJson(res, 400, { ok: false, error: "文件夹不存在" });
    openFolder(full);
    return sendJson(res, 200, { ok: true });
  }

  if (p.startsWith("/api/character/") && await handleCharacterApi(req, res, url, ctx)) return;

  return sendJson(res, 404, { ok: false, error: `没有这个接口：${m} ${p}` });
}

// ─── server ────────────────────────────────────────────────────────────────────

export function createServer() {
  return http.createServer((req, res) => {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    let p;
    try { p = decodeURIComponent(url.pathname); } catch { res.writeHead(400); res.end(); return; }
    if (p.startsWith("/api/")) {
      handleApi(req, res, url).catch(err => {
        if (!res.headersSent) sendJson(res, err.status || 400, { ok: false, error: err.message || String(err) });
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
      const okDir = [store.paths.raw, store.paths.library, store.paths.exports].some(d => isInside(d, full));
      if (okDir && /\.(png|jpe?g|webp|gif|json|txt)$/i.test(full)) return serveFile(res, full);
    }
    res.writeHead(404); res.end("Not found");
  });
}

export function listen(server, port = PORT) {
  const ports = [port, port + 1, port + 2, 14280, 24280, 0];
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
  listen(server).then(port => {
    console.log(`像素工作台：http://127.0.0.1:${port}/`);
  }).catch(err => { console.error(err.message); process.exit(1); });
}
