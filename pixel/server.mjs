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
import { encodePng, decodePng, dataUrlToBuffer, sniffImage } from "./lib/png.mjs";
import { buildSpriteExport, safeFileName, SPRITE_TARGETS } from "./shared/sprite-export.js";
import { handleCharacterApi } from "./lib/character-routes.mjs";
import { buildAtlasExport, ATLAS_TARGETS } from "./shared/atlas.js";
import { defaultGrip, weaponAim, normAngle } from "./shared/hands.js";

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

/** a strip { rgba, w } → count frames of fw×fh */
function cutStrip(strip, fw, fh, count) {
  const frames = [];
  for (let i = 0; i < count; i++) {
    const rgba = new Uint8ClampedArray(fw * fh * 4);
    for (let y = 0; y < fh; y++) {
      const so = (y * strip.w + i * fw) * 4;
      rgba.set(strip.rgba.subarray(so, so + fw * 4), y * fw * 4);
    }
    frames.push({ rgba, w: fw, h: fh });
  }
  return frames;
}

/**
 * Skeleton (rig) layers of a saved animation: { layers: { back, front } } (frames), or { layersError } in plain Chinese
 * when a picture is missing, broken or another size than the animation's own strip (it then exports without layers).
 */
function animationLayers(dir, a, strip) {
  if (!a.layers || typeof a.layers !== "object") return {};
  const layers = {};
  for (const [L, word] of [["back", "身后层"], ["front", "前手层"]]) {
    const file = String(a.layers[L] || ""), full = path.resolve(dir, file);
    if (!file || !isInside(dir, full) || !fs.existsSync(full)) return { layersError: `${word}的图找不到了` };
    let img;
    try { img = decodePng(fs.readFileSync(full)); } catch { return { layersError: `${word}的图打不开` }; }
    if (img.w !== strip.w || img.h !== strip.h) return { layersError: `${word}的图是 ${img.w}×${img.h}，动画是 ${strip.w}×${strip.h}，对不上` };
    layers[L] = cutStrip(img, a.frameW, a.frameH, a.count);
  }
  return { layers };
}

/** the effects of a saved animation, their points from the frame's top-left corner */
const animationFx = a => (Array.isArray(a.fx) && a.fx.length ? { fx: a.fx.map(e => ({ ...e, points: e.points.map(({ dx, dy, ...p }) => ({ x: a.cx + 0.5 + dx, y: a.base + 1 + dy, ...p })) })) } : {});

/** what the effects of these assets look like: as they are in the VFX workbench now, else the copies kept with the asset → { effects?, notes: [中文] } */
async function effectsOf(list) {
  const effects = new Map(), notes = [];
  for (const { asset, animations } of list) {
    const fired = animations.flatMap(a => a.fx || []);
    if (!fired.length) continue;
    const { clipsFor, clipPixels } = await import("./lib/fx-routes.mjs");
    const r = await clipsFor(ctx, store.assetDir(asset.id), fired.map(f => f.effect), fired.filter(f => f.sound).map(f => f.effect));
    for (const [key, clip] of r.clips) if (!effects.has(key) || r.sounds.has(key)) effects.set(key, { clip, ...clipPixels(clip), wav: r.sounds.get(key) || null });
    const names = [...r.stale].map(k => r.clips.get(k).name);
    if (names.length) notes.push(r.off ? `特效工作台没开，特效「${names.join("」「")}」用的是上次存下来的画面。刚改过的话，打开特效工作台再导一次。` : `特效「${names.join("」「")}」在特效工作台里找不到了，用的是上次存下来的画面。`);
  }
  return { ...(effects.size ? { effects } : {}), notes: [...new Set(notes)] };
}

/**
 * Frames of an asset for export: animations (strips) if it has any, otherwise the current still picture.
 * Saved animations may carry hands (one hand point / 挂点 per frame, frame pixels — see shared/hands.js) and
 * layers (skeleton animations: the body behind the weapon / the near hand over it, see sprite-export.js) and
 * fx (effects they fire, shared/fx.js; here their points are frame pixels like the hands).
 */
export function assetAnimations(asset) {
  const dir = store.assetDir(asset.id);
  if (Array.isArray(asset.animations) && asset.animations.length) {
    return asset.animations.map(a => {
      const strip = decodePng(fs.readFileSync(path.join(dir, a.file)));
      return { name: a.name, fps: a.fps, loop: a.loop, frames: cutStrip(strip, a.frameW, a.frameH, a.count), ...(Array.isArray(a.hands) ? { hands: a.hands } : {}), ...animationLayers(dir, a, strip), ...animationFx(a) };
    });
  }
  const ver = asset.versions.find(v => v.v === asset.current) || asset.versions.at(-1);
  const img = decodePng(fs.readFileSync(path.join(dir, ver.file)));
  return [{ name: "default", fps: 1, loop: false, frames: [{ rgba: img.rgba, w: img.w, h: img.h }] }];
}

// kinds that are weapons / held items (presets: weapon, surv_handheld) — they export with a grip even before one is set
const WEAPON_KIND = /weapon|handheld/i;

/** A weapon picture's grip for export: the one set on the character page, the default for weapon kinds, else null. */
export function assetGrip(asset, animations) {
  const g = asset.grip;
  if (g && typeof g === "object" && Number.isFinite(+g.x) && Number.isFinite(+g.y)) return { x: +g.x, y: +g.y };
  const f = animations?.[0]?.frames?.[0];
  return WEAPON_KIND.test(String(asset.kind || "")) && f ? defaultGrip(f.w, f.h) : null;
}

/**
 * Where a weapon points in its own picture (degrees clockwise, 0 = right, -45 = up-right) for export: the one set on
 * the character page, else worked out from the picture (from the grip toward the far end). No grip → null (not a weapon).
 */
export function assetAim(asset, animations, grip = assetGrip(asset, animations)) {
  if (!grip) return null;
  const a = asset.aim;
  if (a !== null && a !== undefined && a !== "" && Number.isFinite(+a)) return normAngle(+a);
  const f = animations?.[0]?.frames?.[0];
  return f ? weaponAim(f.rgba, f.w, f.h, grip) : 0;
}

async function exportAsset(asset, options) {
  const exportName = String(options.exportName || "").trim() || asset.name;
  const base = safeFileName(exportName);
  const outDir = path.join(store.paths.exports, base);
  if (!isInside(store.paths.exports, outDir)) throw Object.assign(new Error("导出名不合法"), { status: 400 });
  const targets = (options.targets || SPRITE_TARGETS).filter(t => SPRITE_TARGETS.includes(t));
  const animations = assetAnimations(asset), grip = assetGrip(asset, animations), { effects, notes } = await effectsOf([{ asset, animations }]);
  for (const t of targets) fs.rmSync(path.join(outDir, t), { recursive: true, force: true });
  const r = buildSpriteExport({ name: asset.name, exportName, animations, pivot: asset.pivot, grip, aim: assetAim(asset, animations, grip), effects, options: { ...options, targets } });
  if (notes.length) r.summary.warnings = [...(r.summary.warnings || []), ...notes];
  const written = [];
  for (const f of r.files) {
    const full = path.resolve(outDir, f.path);
    if (!isInside(outDir, full)) continue;
    fs.mkdirSync(path.dirname(full), { recursive: true });
    writeExported(full, f);
    written.push(f.path);
  }
  return { outDir, relDir: path.relative(DATA_DIR, outDir).replace(/\\/g, "/"), files: written, summary: r.summary };
}

function writeExported(full, f) {
  if (f.kind === "image") fs.writeFileSync(full, encodePng(f.width, f.height, f.rgba));
  else if (f.kind === "audio") fs.writeFileSync(full, f.data);
  else fs.writeFileSync(full, f.text, "utf8");
}

/** 合批：several library assets → atlas pages + per-engine slicing data under exports/atlas_<name>/ */
async function exportAtlas(assetIds, options) {
  const assets = (assetIds || []).map(id => store.readAsset(id)).filter(Boolean);
  if (!assets.length) throw Object.assign(new Error("没选素材"), { status: 400 });
  const name = String(options.name || "").trim() || "atlas";
  const base = `atlas_${safeFileName(name)}`;
  const outDir = path.join(store.paths.exports, base);
  if (!isInside(store.paths.exports, outDir)) throw Object.assign(new Error("名字不合法"), { status: 400 });
  const targets = (options.targets || ATLAS_TARGETS).filter(t => ATLAS_TARGETS.includes(t));
  const items = assets.map(a => {
    const animations = assetAnimations(a), grip = assetGrip(a, animations);
    return { asset: { id: a.id, name: a.name, pivot: a.pivot, ...(grip ? { grip, aim: assetAim(a, animations, grip) } : {}) }, animations };
  });
  const { effects, notes } = options.frames === "first" ? { notes: [] } : await effectsOf(items);
  for (const t of targets) fs.rmSync(path.join(outDir, t), { recursive: true, force: true });
  const r = buildAtlasExport({ name, items, effects, options: { ...options, targets } });
  if (notes.length) r.summary.warnings = [...(r.summary.warnings || []), ...notes];
  const written = [];
  for (const f of r.files) {
    const full = path.resolve(outDir, f.path);
    if (!isInside(outDir, full)) continue;
    fs.mkdirSync(path.dirname(full), { recursive: true });
    writeExported(full, f);
    written.push(f.path);
  }
  // the pages of the first target (all of them, an atlas can be several pictures)
  const pngs = written.filter(f => f.endsWith(".png"));
  const dirOf = f => f.slice(0, f.lastIndexOf("/"));
  const enc = p => p.split("/").map(encodeURIComponent).join("/");
  const previews = pngs.filter(f => dirOf(f) === dirOf(pngs[0] || "")).map(f => `/data/exports/${enc(base)}/${enc(f)}`);
  return {
    outDir, relDir: path.relative(DATA_DIR, outDir).replace(/\\/g, "/"), files: written, summary: r.summary,
    preview: previews[0] || null, previews
  };
}

// ─── api ───────────────────────────────────────────────────────────────────────

const ctx = { store, sendJson, readJsonBody, pngFromDataUrl, assetAnimations, exportAsset, DATA_DIR, vfxUrl: VFX_URL, loadPresets, loadStyles, saveStyles, styleRefDir, exportAtlas };

async function handleApi(req, res, url) {
  const p = url.pathname, m = req.method || "GET";

  if (p === "/api/info") return sendJson(res, 200, { ok: true, app: "pixelpipeline", root: path.join(DIR, ".."), mcp: [path.join(DIR, "..", "mcp", "server.mjs")].find(f => fs.existsSync(f)) || null, node: process.execPath === path.join(DIR, "..", "runtime", "node.exe") ? process.execPath : "node", vfxUrl: VFX_URL, dataDir: DATA_DIR, formats: AI_FORMATS, targets: SPRITE_TARGETS, life: life.info() });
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
    const b = await readJsonBody(req);
    // (characters as they are now: the pages have no button for it any more)
    for (const id of Array.isArray(b.assetIds) ? b.assetIds : []) if (store.readAsset(id)?.animations?.length && fs.existsSync(path.join(store.assetDir(id), "char", "work.json"))) await (await import("./lib/ready.mjs")).makeReady(ctx, id, { only: true }).catch(err => console.error(err));
    return sendJson(res, 200, { ok: true, ...await exportAtlas(b.assetIds, b.options || {}) });
  }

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

export function createServer() {
  return http.createServer((req, res) => {
    let url, p;
    try { url = new URL(req.url || "/", "http://127.0.0.1"); p = decodeURIComponent(url.pathname); } catch { res.writeHead(400); res.end(); return; }
    // only this page and programs on this computer, for every address. (The VFX page reads one thing here: the stage picture)
    if (!letIn(req, res, p, p === "/api/fx/stage" && req.method === "GET" ? new URL(VFX_URL).origin : null)) return;
    if (!life.enter(req, res, p)) return;   // it is being restarted: the page sends it again afterwards
    if (p.startsWith("/api/")) {
      handleApi(req, res, url).catch(err => {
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
      if (okDir && /\.(png|jpe?g|webp|gif|json|txt)$/i.test(full)) return serveFile(res, full);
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
  listen(server).then(port => {
    console.log(`像素工作台：http://127.0.0.1:${port}/`);
  }).catch(err => { console.error(err.message); process.exit(1); });
}
