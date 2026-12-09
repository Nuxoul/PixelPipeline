/**
 * PixelPipeline: the lists of the effects page (effects, shapes, palettes, AI assets, reference cards) all work the same way: a name, a copy, a bin. Not part of upstream.
 *   GET  /api/pp/lists/bin                          { items: [{ key, type: "effect" | "folder" | "shape" | "palette" | "asset" | "card", name, at: ms, was }] }, the newest first
 *   POST /api/pp/lists/restore     { key }          { type, name, text, path?: where an effect or a folder is now, id?, kind? }       nothing is written over: a taken name gets a number
 *   POST /api/pp/lists/empty       { keys }         { gone, stuck }        for good
 *   POST /api/pp/lists/asset-name  { kind, id, name }       POST /api/pp/lists/asset-copy { kind, id }  → { id, name }       (an AI asset's name is kept in the list as `title`, its code stays)
 *   POST /api/pp/lists/card-use    { id }           a reference card as a body that an effect can have → { kind: "body", id, name, paletteId }. Its code runs in the guarded process only
 *   dropThing(projectsDir, type, name, data)        for host/core-handlers.mjs: what was deleted, into the bin → key
 *   dropAsset(projectsDir, kind, id) → key
 * Effects and folders are in projects/.mcp-trash (pp-files.mjs), cards in projects/.cards/.trash (pp-host.mjs), the small things here in projects/.lists-trash, one file each.
 */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { handleFiles } from "./pp-files.mjs";
import { cardBin } from "./pp-host.mjs";
import { readGeneratedManifest, writeGeneratedManifest } from "./ai/generator.mjs";
import { createCardStore } from "./ai/card-store.mjs";
import { cardModule } from "./ai/pp-sandbox/routes.mjs";
import { describeModules } from "./ai/pp-sandbox/client.mjs";

const fail = (status, message) => Object.assign(new Error(message), { status }), PLAIN = /^[a-z0-9_-]{1,80}$/i, KEY = /^\d{10,16}$/;
const one = (s, n = 60) => String(s ?? "").replace(/[\s\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ").trim().slice(0, n), readJson = (file, or) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return or; } };
function write(file, data) { fs.mkdirSync(path.dirname(file), { recursive: true }); const tmp = `${file}.tmp.${process.pid}`; fs.writeFileSync(tmp, JSON.stringify(data, null, 2), "utf8"); fs.renameSync(tmp, file); }

const binOf = dir => path.join(dir, ".lists-trash"), shapesAt = dir => path.join(dir, ".custom-shapes.json"), catalogAt = dir => path.join(dir, ".catalog.json"), moduleAt = (dir, kind, id) => path.join(dir, ".generated", kind, `${id}.js`);
const shapesOf = dir => { const l = readJson(shapesAt(dir), {})?.shapes; return Array.isArray(l) ? l : []; }, catalogOf = dir => { const c = readJson(catalogAt(dir), {}) || {}; return { ...c, hidden: Array.isArray(c.hidden) ? c.hidden : [], customPalettes: Array.isArray(c.customPalettes) ? c.customPalettes : [] }; };
const put = (list, at, x) => list.toSpliced ? list.toSpliced(Math.max(0, Math.min(list.length, at | 0)), 0, x) : [...list.slice(0, at), x, ...list.slice(at)];
/** 甲 → 甲 副本, 甲 副本 2 … */
export const copyName = (name, taken) => { const base = `${one(name, 50).replace(/ 副本( \d+)?$/, "")} 副本`; for (let n = 1; ; n++) { const s = n === 1 ? base : `${base} ${n}`; if (!taken.has(s)) return s; } };

export function dropThing(dir, type, name, data) {
  let at = Date.now();
  while (fs.existsSync(path.join(binOf(dir), `${at}.json`))) at++;
  write(path.join(binOf(dir), `${at}.json`), { type, name: one(name) || "没有名字", data });
  return `list:${at}`;
}
export function dropAsset(dir, kind, id) {
  if (!PLAIN.test(kind) || !PLAIN.test(id)) throw fail(400, "名字不对");
  const file = moduleAt(dir, kind, id), m = readGeneratedManifest(), at = m.assets.findIndex(a => a.kind === kind && a.id === id);
  if (at < 0 && !fs.existsSync(file)) throw fail(404, "它已经不在了，刷新一下");
  const entry = at < 0 ? { kind, id, name: id } : m.assets[at], key = dropThing(dir, "asset", entry.title || entry.name || id, { entry, at: Math.max(0, at), source: fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null });
  writeGeneratedManifest({ ...m, assets: m.assets.filter((_, i) => i !== at) });
  fs.rmSync(file, { force: true });
  return key;
}

/** one thing back where it was */
const BACK = {
  shape(dir, d) { const all = shapesOf(dir), id = all.some(s => s.id === d.shape.id) ? `shape_${Date.now().toString(36)}` : d.shape.id; write(shapesAt(dir), { shapes: put(all, d.at, { ...d.shape, id }) }); return { id }; },
  palette(dir, d) { const c = catalogOf(dir), id = c.customPalettes.some(p => p.id === d.palette.id) ? `cpal_${Date.now().toString(36)}` : d.palette.id; write(catalogAt(dir), { ...c, customPalettes: put(c.customPalettes, d.at, { ...d.palette, id }) }); return { id }; },
  asset(dir, d) {
    const { kind, id } = d.entry || {}, file = PLAIN.test(kind || "") && PLAIN.test(id || "") ? moduleAt(dir, kind, id) : null, m = readGeneratedManifest();
    if (!file) throw fail(422, "回收站里的这一个坏了");
    if (fs.existsSync(file)) throw fail(409, "它已经在节点库里了");
    if (typeof d.source === "string") { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, d.source, { encoding: "utf8", flag: "wx" }); }
    writeGeneratedManifest({ ...m, assets: put(m.assets.filter(a => !(a.kind === kind && a.id === id)), d.at, d.entry) });
    return { kind, id };
  }
};
const small = dir => (fs.existsSync(binOf(dir)) ? fs.readdirSync(binOf(dir)) : []).filter(f => /^\d+\.json$/.test(f)).map(f => { const t = readJson(path.join(binOf(dir), f), null); return t && Object.hasOwn(BACK, t.type) && { key: `list:${f.slice(0, -5)}`, type: t.type, name: one(t.name), at: parseInt(f, 10), was: "" }; }).filter(Boolean);

/** what an AI asset is: its entry in the list, its code. A copy has an id of its own (the list says what a module is called, not the module) */
function assetOf(dir, b) {
  const m = readGeneratedManifest(), e = PLAIN.test(b.kind || "") && PLAIN.test(b.id || "") ? m.assets.find(a => a.kind === b.kind && a.id === b.id) : null;
  if (!e || !fs.existsSync(moduleAt(dir, b.kind, b.id))) throw fail(404, "它已经不在了，刷新一下");
  return { m, e, source: fs.readFileSync(moduleAt(dir, b.kind, b.id), "utf8") };
}
function newAsset(dir, m, entry, source) {
  const file = moduleAt(dir, entry.kind, entry.id);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, source, { encoding: "utf8", flag: "wx" });
  writeGeneratedManifest({ ...m, assets: [{ ...entry, hasBackup: false, url: `/api/generated/module?kind=${encodeURIComponent(entry.kind)}&id=${encodeURIComponent(entry.id)}&v=${Date.now()}`, createdAt: new Date().toISOString() }, ...m.assets] });
}

const GET = {
  async bin(dir) {
    const files = (await handleFiles("GET", "trash", { all: true }, dir)).items.map(t => ({ key: `file:${t.id}`, type: t.folder ? "folder" : "effect", name: t.name, at: +t.id, was: t.was.includes("/") ? t.was.slice(0, t.was.lastIndexOf("/")) : "" }));
    return { items: [...files, ...small(dir), ...cardBin(dir).list().items.map(c => ({ key: `card:${c.bin}`, type: "card", name: c.name, at: Date.parse(c.at), was: "" }))].sort((a, b) => b.at - a.at) };
  }
};
const POST = {
  async restore(dir, b) {
    const [, where, id] = /^(file|list|card):(.+)$/s.exec(String(b.key || "")) || [];
    if (where === "file") { const r = await handleFiles("POST", "restore", { id, free: true }, dir); return { type: "effect", name: r.name, path: r.path, text: r.text }; }
    if (where === "card") { const t = cardBin(dir).list().items.find(c => c.bin === id), r = cardBin(dir).restore(id); return { type: "card", id: r.id, name: t?.name || r.id, text: `从回收站拿回了「${t?.name || r.id}」` }; }
    const file = KEY.test(id || "") && path.join(binOf(dir), `${id}.json`), t = file && readJson(file, null);
    if (!t || !Object.hasOwn(BACK, t.type)) throw fail(404, "它已经不在回收站里了");
    const r = BACK[t.type](dir, t.data || {});
    fs.rmSync(file, { force: true });
    return { type: t.type, name: t.name, ...r, text: `从回收站拿回了「${t.name}」` };
  },
  async empty(dir, b) {
    const keys = (Array.isArray(b.keys) ? b.keys : []).map(String), of = w => keys.filter(k => k.startsWith(`${w}:`)).map(k => k.slice(w.length + 1)), gone = [], stuck = [];
    const f = await handleFiles("POST", "empty", { ids: of("file") }, dir); gone.push(...f.gone.map(i => `file:${i}`)); stuck.push(...f.stuck.map(i => `file:${i}`));
    const rm = (p, key) => { if (!fs.existsSync(p)) return; try { fs.rmSync(p, { recursive: true, maxRetries: 3, retryDelay: 60 }); gone.push(key); } catch { stuck.push(key); } };
    for (const id of of("list")) if (KEY.test(id)) rm(path.join(binOf(dir), `${id}.json`), `list:${id}`);
    for (const id of of("card")) if (/^\d{10,16}_[a-z0-9_]{1,64}$/.test(id)) rm(path.join(dir, ".cards", ".trash", id), `card:${id}`);
    return { gone, stuck };
  },
  "asset-name"(dir, b) { const { m, e } = assetOf(dir, b), title = one(b.name); if (!title) throw fail(400, "名字不能是空的"); e.title = title; writeGeneratedManifest(m); return { kind: e.kind, id: e.id, name: title }; },
  "asset-copy"(dir, b) {
    const { m, e, source } = assetOf(dir, b), name = copyName(e.title || e.name || e.id, new Set(m.assets.map(a => a.title || a.name))), stem = e.id.replace(/_c[a-z0-9]{6,10}$/, "").slice(0, 60);
    let id = `${stem}_c${Date.now().toString(36)}`; while (fs.existsSync(moduleAt(dir, e.kind, id))) id += "a";
    newAsset(dir, m, { ...e, id, title: name, name }, source);
    return { kind: e.kind, id, name };
  },
  async "card-use"(dir, b) {
    const card = createCardStore({ userCardsDir: path.join(dir, ".cards") }).getCard(String(b.id || ""));
    if (!card) throw fail(404, "没有这张参考卡了，刷新一下");
    const source = cardModule(card);
    if (!source) throw fail(422, `「${card.name}」里没有能画的代码，只能写进给 AI 的话里用`);
    // (the same card gives the same body; when its code was changed, another one, so that effects that have the old one stay as they are)
    const id = `card_${card.id.replace(/[^a-z0-9_-]/gi, "_").slice(0, 50)}_${createHash("sha1").update(source).digest("hex").slice(0, 8)}`, m = readGeneratedManifest();
    const out = { kind: "body", id, name: card.name, paletteId: card.paletteId || "", frames: 0 }, has = m.assets.find(a => a.kind === "body" && a.id === id);
    const [d] = await describeModules([{ kind: "body", id, source }]);
    if (d.error) throw fail(422, `「${card.name}」用不了：${d.error}`);
    if (!d.does.includes("draw")) throw fail(422, `「${card.name}」里没有能画的代码，只能写进给 AI 的话里用`);
    if (!has || !fs.existsSync(moduleAt(dir, "body", id))) { fs.rmSync(moduleAt(dir, "body", id), { force: true }); newAsset(dir, { ...m, assets: m.assets.filter(a => a !== has) }, { kind: "body", id, name: card.name, title: card.name, description: one(card.summary, 80), prompt: "", mode: "card", card: card.id }, source); }
    return { ...out, name: has?.title || card.name };
  }
};

/** → true when it was one of these addresses */
export async function handleLists({ req, res, pathname, method, readJsonBody, sendJson, projectsDir }) {
  const name = pathname.startsWith("/api/pp/lists/") ? pathname.slice(14) : null, t = method === "GET" ? GET : method === "POST" ? POST : {};
  if (!name || !Object.hasOwn(t, name)) return false;
  try {
    if (method === "POST" && !/^application\/json\b/i.test(req.headers["content-type"] || "")) throw fail(415, "要用 JSON");
    sendJson(res, 200, { ok: true, ...(await t[name](projectsDir, method === "POST" ? (await readJsonBody(req)) || {} : {})) });
  } catch (err) {
    if (!err.status) console.error(err);
    sendJson(res, err.status || 500, { ok: false, error: err.message || String(err) });
  }
  return true;
}
