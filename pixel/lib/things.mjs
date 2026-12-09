/**
 * The basics for whatever lies in a list on a page (web/js/things.js): copy, delete several, tags for several, pictures dropped in, and the recycle bin with everything that was
 * deleted. Contract: docs/列表里的基本操作.md. Addresses /api/things/…
 *   GET  list                              { assets: [what a card shows + picture: its address, skeleton: bool, bones: how far it is, moves: how many actions have pictures (saved, baked or drawn)] }
 *   GET  list?ids=a,b                      { assets, gone: [ids] }                 only these: after a change
 *   POST copy    { ids }                   { made: [asset], failed }                 a character with its skeleton, actions and animations
 *   POST remove  { ids }                   { gone: [{ key, id, name }], failed, held: [names of characters that hold it] }   into the bin
 *   POST edit    { list: [{ id, name?, tags?, kind?, pivot? }] }   { assets, before: the same list as it was (send it back = undone), failed }
 *   POST add     { png, raw?, name, kind, pivot?, tags?, params?, palette? }   { asset }      raw: the big picture it was made from
 *   GET  bin                               { items: [{ key, type: "asset" | "rig" | "action" | "version" | "raw" | "motion" | "cell" | "export" | "effect" | "folder", name, kind, at, was, picture }], vfx: is the VFX workbench there }
 *   GET  bin-picture?key=                  the picture of a deleted asset
 *   POST restore { keys }                  { back: [{ key, type, id, name, text }], failed: [{ key, error, exists? }] }   replace: true = a skeleton made since goes into the bin
 *   POST empty   { keys, sure: true }      { gone: how many, failed }                for good
 *   POST version { id, do: "note" | "remove" | "asset", v, note? }   { asset, key?, before? }                       (versions.mjs)
 *   GET  raws?q=&from=&n=                  { total, items: [{ file, url, at, name, meta }] }   every picture an AI drew
 *   POST raw     { file, do: "name" | "remove", name? }   { key, used } | { before }
 * failed: [{ id | key, name, error }]: one that can't doesn't stop the others.
 * The bin is what was there before: data/trash (pages), data/mcp/trash (an AI), data/trash/rigs (skeletons, rig-clear.mjs), projects/.mcp-trash of the VFX workbench (pp-files.mjs),
 * and boxes for small things: data/trash/actions, versions, raws, motions, cells, exports (boxes.mjs).
 */
import fs from "node:fs";
import path from "node:path";
import { busyWith, quiet } from "./busy.mjs";
import { noteChange } from "./changes.mjs";
import { restoreRig } from "./rig-clear.mjs";
import { trashOf, GET as REST } from "./mcp-rest.mjs";
import { boxes, copyTree, openBox, dropBox } from "./boxes.mjs";
import { restoreAction } from "./action-routes.mjs";
import { restoreMotion } from "./motion-routes.mjs";
import { restoreCells } from "./ready.mjs";
import { restoreExport } from "./exports.mjs";
import { aboutOf } from "./kept-files.mjs";
import { stampOf } from "./stamp.mjs";
import { versionDo, restoreVersion, rawList, rawName, rawRemove, restoreRaw } from "./versions.mjs";

const fail = (status, message, more) => Object.assign(new Error(message), { status, more });
const readJson = (file, or) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return or; } };
const held = err => ["EPERM", "EBUSY", "EACCES", "ENOTEMPTY"].includes(err.code);
const IN_USE = "文件正被别的程序占着（文件夹开着？），等一下再试";
/** Windows: a virus scanner holds new files for a moment, an open folder for longer */
function patient(f) { for (let i = 0; ; i++) try { return f(); } catch (err) { if (!held(err)) throw err; if (i >= 6) throw fail(423, IN_USE); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60); } }
const MOST = 500, idsOf = (v, what = "ids") => { if (!Array.isArray(v) || !v.length) throw fail(400, `${what} 是一组，不能是空的`); return [...new Set(v.map(String))].slice(0, MOST); };
const calm = (id, what) => { const b = busyWith(id); if (b) throw fail(409, `${b}，等它好了再${what}`); };

/** 索隆 → 索隆 副本 → 索隆 副本 2 */
export function copyName(name, taken) {
  const stem = `${String(name).replace(/ 副本( \d+)?$/, "").slice(0, 100)} 副本`;
  for (let n = 1; ; n++) { const s = n === 1 ? stem : `${stem} ${n}`; if (!taken.has(s)) { taken.add(s); return s; } }
}

/** everything in the folder is under names of its own, so a copy of the folder is a copy of the thing. asset.json comes last: before that it isn't in the list */
function copyOne(ctx, id, taken) {
  const { store } = ctx, a = store.readAsset(id);
  if (!a) throw fail(404, "它已经不在了");
  calm(id, "复制");
  const from = store.assetDir(id), next = store.newAssetId(), to = store.assetDir(next), now = new Date().toISOString();
  try {
    copyTree(from, to, { skip: f => f === path.join(from, "asset.json") || f === path.join(from, "char", "before") || /\.tmp\d+$/.test(f) });
    const made = { ...a, id: next, name: copyName(a.name, taken), createdAt: now, updatedAt: now };
    fs.writeFileSync(path.join(to, "asset.json"), JSON.stringify(made, null, 2), "utf8");
    return made;
  } catch (err) { fs.rmSync(to, { recursive: true, force: true }); throw held(err) ? fail(423, IN_USE) : err; }
}

function removeOne(ctx, id) {
  const { store } = ctx, a = store.readAsset(id), from = store.assetDir(id);
  if (!a) throw fail(404, "它已经不在了");
  calm(id, "删");
  let t = Date.now();
  while (fs.existsSync(path.join(store.paths.trash, `${id}_${t}`))) t++;
  patient(() => fs.renameSync(from, path.join(store.paths.trash, `${id}_${t}`)));
  return { key: `asset:${id}_${t}`, id, name: a.name };
}

// ─── the bin ───────────────────────────────────────────────────────────────────

const RIG = /^([a-z0-9_-]{4,64})_(\d{10,})$/i;
function rigsIn(ctx) {
  const root = path.join(ctx.store.paths.trash, "rigs");
  return (fs.existsSync(root) ? fs.readdirSync(root) : []).filter(n => RIG.test(n) && fs.existsSync(path.join(root, n, "rig", "rig.json"))).map(n => {
    const [, id, at] = RIG.exec(n), info = readJson(path.join(root, n, "info.json"), {}), a = ctx.store.readAsset(id);
    return { key: `rig:${n}`, type: "rig", id, name: a?.name || info.name || id, kind: info.body || "", at: +at, dir: path.join(root, n), gone: !a, picture: a ? `/data/library/${id}/${(a.versions.find(v => v.v === a.current) || a.versions.at(-1))?.file}` : null };
  });
}
const assetsIn = ctx => trashOf(ctx).map(t => ({ key: `asset:${t.key}`, type: "asset", id: t.id, name: t.name, kind: t.kind, at: t.at, dir: t.dir, picture: `/api/things/bin-picture?key=${encodeURIComponent(`asset:${t.key}`)}` }));

async function vfx(ctx, name, body) {
  const r = await fetch(new URL(`/api/pp/mcp/files/${name}`, ctx.vfxUrl), { redirect: "error", signal: AbortSignal.timeout(6000), ...(body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}) }), d = await r.json();
  if (!r.ok || !d.ok) throw fail(r.status, d.error || `HTTP ${r.status}`);
  return d;
}
async function effectsIn(ctx) {
  try { return (await vfx(ctx, "trash?all=1")).items.map(t => ({ key: `fx:${t.id}`, type: t.folder ? "folder" : "effect", id: null, name: t.name, kind: "", at: +t.id, was: t.was, picture: null })); } catch { return null; }
}
const OUT = { actions: restoreAction, versions: restoreVersion, raws: restoreRaw, motions: restoreMotion, cells: restoreCells, exports: restoreExport };
const boxesIn = ctx => boxes(ctx).map(b => {
  const a = b.info.id ? ctx.store.readAsset(b.info.id) : null, pic = b.info.picture ? `/api/things/bin-picture?key=${encodeURIComponent(b.key)}` : a ? `/data/library/${a.id}/${(a.versions.find(v => v.v === a.current) || a.versions.at(-1))?.file}` : null;
  return { key: b.key, type: b.type.slice(0, -1), id: b.info.id || null, name: ["actions", "cells"].includes(b.type) ? `${a?.name || b.info.of}：${b.name}` : b.name, kind: "", at: b.at, dir: b.dir, picture: pic };
});
const here = ctx => [...assetsIn(ctx), ...rigsIn(ctx), ...boxesIn(ctx)];

async function restoreOne(ctx, key, { replace }) {
  if (key.startsWith("fx:")) { const r = await vfx(ctx, "restore", { id: key.slice(3), free: true }).catch(err => { throw err.status ? err : fail(503, "特效工作台没开，拿不回来"); }); return { type: "effect", id: null, name: r.name, text: r.text }; }
  const box = openBox(ctx, key);
  if (box) { const r = await OUT[box.type](ctx, box); dropBox(box); return r; }
  const t = here(ctx).find(x => x.key === key);
  if (!t) throw fail(404, "它已经不在回收站里了");
  if (t.type === "rig") {
    if (t.gone) throw fail(409, `先把人物「${t.name}」拿回来，它的骨骼才有地方放`);
    const r = await restoreRig(ctx, t.id, { key: t.key.slice(4), replace: replace === true }).catch(err => { throw Object.assign(err, { exists: err.more?.exists }); });
    return { type: "rig", id: t.id, name: t.name, text: `「${t.name}」的骨骼回来了`, rev: r.rev };
  }
  const to = ctx.store.assetDir(t.id);
  if (fs.existsSync(to)) throw fail(409, `「${t.name}」已经在素材库里了`);
  patient(() => fs.renameSync(t.dir, to));
  return { type: "asset", id: t.id, name: t.name, text: `「${t.name}」回来了` };
}

// ─── routes ────────────────────────────────────────────────────────────────────

const parsed = (t, or) => { try { return JSON.parse(t) ?? or; } catch { return or; } };
const drawnActs = dir => aboutOf(path.join(dir, "char", "work.json"), "acts", t => Object.entries(parsed(t, {}).cells || {}).filter(([, c]) => c?.file).map(([k]) => k.split("|")[0]));
/** how far a character's skeleton is: "no-stand" | "stand" (could be cut) | "rig" | "bad" (cut from a picture that isn't like him; the same limit in rig.js) */
const bonesOf = dir => { const s = aboutOf(path.join(dir, "char", "rig", "rig.json"), "state", t => { const r = t && parsed(t, null), m = r && !r.slice ? r.sheet?.report?.match : null; return !r ? null : Number.isFinite(m) && m < 0.5 ? "bad" : "rig"; }); return s || (fs.existsSync(path.join(dir, "char", "dir_right.png")) ? "stand" : "no-stand"); };
/** what a list shows of an asset: everything but the long parts (the frames' hands, the prompt that was sent), they are asked for when it is opened */
function cardOf(store, a) {
  const dir = store.assetDir(a.id), { finalPrompt, animations = [], versions, ...rest } = a, v = versions.find(x => x.v === a.current) || versions.at(-1), bones = bonesOf(dir), stamp = stampOf(path.join(dir, v.file));
  return { ...rest, versions: versions.map(({ palette, params, ...x }) => x), animations: animations.map(({ id, actionId, name, action, count }) => ({ id, actionId, name, action, count })), picture: `/data/library/${a.id}/${v.file}?v=${stamp}`, skeleton: bones === "rig" || bones === "bad", bones, moves: new Set([...animations.map(x => x.actionId || x.id), ...drawnActs(dir)]).size };
}
const PATCH = ["name", "tags", "kind", "pivot"];

export async function handleThingsApi(req, res, url, ctx) {
  const { store, sendJson, readJsonBody, pngFromDataUrl } = ctx, what = `${req.method || "GET"} ${url.pathname.slice("/api/things/".length)}`, yes = o => sendJson(res, 200, { ok: true, ...o });
  if (what === "GET list") {
    const ids = url.searchParams.get("ids");
    if (ids !== null) { const l = ids.split(",").filter(Boolean).slice(0, MOST).map(id => [id, store.readAsset(id)]); yes({ assets: l.filter(([, a]) => a).map(([, a]) => cardOf(store, a)), gone: l.filter(([, a]) => !a).map(([id]) => id) }); return true; }
    const out = [];
    // (a big library: not everything in one go)
    for (const [i, a] of store.listAssets(url.searchParams.get("q") || "").entries()) { if (i % 50 === 49) await new Promise(r => setImmediate(r)); out.push(cardOf(store, a)); }
    yes({ assets: out });
    return true;
  }
  if (what === "GET bin") { const fx = await effectsIn(ctx); yes({ items: [...here(ctx), ...(fx || [])].map(({ dir, ...t }) => t).sort((a, b) => b.at - a.at), vfx: Boolean(fx) }); return true; }
  if (what === "GET bin-picture") {
    const box = openBox(ctx, url.searchParams.get("key")), pic = box?.info.picture && path.join(box.dir, path.basename(String(box.info.picture)));
    if (pic && fs.existsSync(pic)) { const type = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif" }[path.extname(pic).toLowerCase()]; if (type) { const buf = fs.readFileSync(pic); res.writeHead(200, { "Content-Type": type, "Content-Length": buf.length, "Cache-Control": "no-store" }); res.end(buf); return true; } }
    const t = assetsIn(ctx).find(x => x.key === url.searchParams.get("key")), a = t && readJson(path.join(t.dir, "asset.json"), null), v = a && (a.versions?.find(x => x.v === a.current) || a.versions?.at(-1)), file = v && path.join(t.dir, path.basename(String(v.file)));
    if (!file || !/\.png$/i.test(file) || !fs.existsSync(file)) { sendJson(res, 404, { ok: false, error: "没有图" }); return true; }
    const buf = fs.readFileSync(file);
    res.writeHead(200, { "Content-Type": "image/png", "Content-Length": buf.length, "Cache-Control": "no-store" }); res.end(buf);
    return true;
  }
  if (what === "GET raws") { const q = url.searchParams; yes(rawList(ctx, { q: q.get("q") || "", from: Math.max(0, parseInt(q.get("from"), 10) || 0), n: Math.min(200, Math.max(1, parseInt(q.get("n"), 10) || 60)) })); return true; }
  if ((req.method || "GET") !== "POST") return false;
  const b = (await readJsonBody(req)) || {}, client = String(req.headers["x-pp-client"] || "").slice(0, 40) || null, tell = (id, name, text, more) => noteChange({ by: "page", client, id, name, what: "asset", text, ...more });
  const each = async (list, f) => { const ok = [], failed = []; for (const x of list) try { ok.push(await f(x)); } catch (err) { if (!err.status) console.error(err); failed.push({ ...(typeof x === "string" ? (x.includes(":") ? { key: x } : { id: x, name: store.readAsset(x)?.name || "" }) : { id: x.id, name: store.readAsset(x.id)?.name || "" }), error: err.message, ...(err.exists ? { exists: true } : {}) }); } return { ok, failed }; };

  if (what === "POST copy") {
    const taken = new Set(store.listAssets("").map(a => a.name)), r = await each(idsOf(b.ids), async id => { await quiet(id); return copyOne(ctx, id, taken); });
    for (const a of r.ok) tell(a.id, a.name, `复制出了「${a.name}」`);
    yes({ made: r.ok, failed: r.failed });
  } else if (what === "POST remove") {
    const ids = idsOf(b.ids);
    let holders = [];
    try { holders = [...new Set(REST.weapons(ctx).items.filter(w => ids.includes(w.id)).flatMap(w => w.held_by))]; } catch { /* only not said */ }
    const r = await each(ids, async id => { await quiet(id); return removeOne(ctx, id); });
    for (const a of r.ok) tell(a.id, a.name, `删掉了「${a.name}」`);
    yes({ gone: r.ok, failed: r.failed, held: holders });
  } else if (what === "POST edit") {
    if (!Array.isArray(b.list) || !b.list.length) throw fail(400, "list 是一组改动，不能是空的");
    const before = [], r = await each(b.list.slice(0, MOST), x => {
      const a = store.readAsset(x?.id);
      if (!a) throw fail(404, "它已经不在了");
      const patch = Object.fromEntries(PATCH.filter(k => x[k] !== undefined).map(k => [k, x[k]]));
      if (patch.name !== undefined && !String(patch.name).trim()) throw fail(400, "名字不能是空的");
      const next = store.updateAsset(a.id, patch);
      before.push({ id: a.id, ...Object.fromEntries(Object.keys(patch).map(k => [k, a[k] ?? (k === "tags" ? [] : "")])) });
      tell(a.id, next.name, next.name !== a.name ? `「${a.name}」改名叫「${next.name}」` : `改了「${next.name}」`);
      return next;
    });
    yes({ assets: r.ok, before, failed: r.failed });
  } else if (what === "POST add") {
    const png = pngFromDataUrl(b.png), raw = b.raw ? store.saveRaw(pngFromDataUrl(b.raw).buf, "png") : null, a = store.createAsset({ ...b, source: null, prompt: "", finalPrompt: "" }, png.buf, raw, { w: png.w, h: png.h });
    tell(a.id, a.name, `加了「${a.name}」`);
    yes({ asset: a });
  } else if (what === "POST version") {
    const r = versionDo(ctx, String(b.id || ""), b);
    tell(r.asset.id, r.asset.name, b.do === "asset" ? `加了「${r.asset.name}」` : `改了「${r.asset.name}」`);
    yes(r);
  } else if (what === "POST raw") {
    if (!["name", "remove"].includes(b.do)) throw fail(400, "不知道要做什么");
    yes(b.do === "name" ? rawName(ctx, b.file, b.name) : rawRemove(ctx, b.file));
  } else if (what === "POST restore") {
    // (what went last comes back first: then everything finds its old place)
    const num = k => +(/(\d{10,})$/.exec(k)?.[1] || 0), r = await each(idsOf(b.keys, "keys").sort((p, q) => num(q) - num(p)), async key => ({ key, ...await restoreOne(ctx, key, b) }));
    for (const t of r.ok) if (t.id) tell(t.id, t.name, t.text, t.type === "rig" ? { what: "restore", rev: t.rev } : t.type === "action" ? { what: "actions", list: true, rev: t.rev } : t.type === "cell" ? { what: "cells", act: t.act, list: true } : {});
    yes({ back: r.ok, failed: r.failed });
  } else if (what === "POST empty") {
    if (b.sure !== true) throw fail(400, "彻底删掉要先问过他（sure）");
    const keys = idsOf(b.keys, "keys"), all = here(ctx), fx = keys.filter(k => k.startsWith("fx:")), r = await each(keys.filter(k => !k.startsWith("fx:")), key => {
      const t = all.find(x => x.key === key);
      if (t) patient(() => fs.rmSync(t.dir, { recursive: true }));
      return key;
    });
    let gone = r.ok.length;
    if (fx.length) try { const v = await vfx(ctx, "empty", { ids: fx.map(k => k.slice(3)) }); gone += v.gone.length; for (const id of v.stuck) r.failed.push({ key: `fx:${id}`, error: IN_USE }); } catch { for (const key of fx) r.failed.push({ key, error: "特效工作台没开" }); }
    yes({ gone, failed: r.failed });
  } else return false;
  return true;
}
