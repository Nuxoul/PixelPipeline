/**
 * Clearing a skeleton (清除骨骼), and getting it back. Contract: docs/清除骨骼.md.
 *   GET  /api/rig-clear/<id>           { ok, rig: null | { body, edited: [action names he changed], effects: how many }, baked: [{ act, name, dirs: [中文], saved }], last: null | { key, at, body, baked } }; ?last=1: only last
 *   POST /api/rig-clear/<id>           { baked?: true = the baked animations too, base? } → { ok, key, baked: [names], last }
 *   POST /api/rig-clear/<id>/restore   { key? (the last one), replace? } → { ok, key, rev, replaced, left: [names] }; there is a new skeleton → 409 { exists: true }, with replace: that one goes into the trash
 *
 * The whole folder char/rig (parts, labels, rig.json, rig.prev.json, prev/) is moved in one step, so a skeleton is there or it isn't. It goes to
 *   data/trash/rigs/<id>_<time>/  info.json, rig/, fx/ (the copies of its effects), and with baked: work.json, asset.json as they were, files/ (the pictures of those cells and animations)
 * A folder there without rig/ is one that was taken back.
 *
 * "baked" = what came from the skeleton and nothing else: cells with mode "rig", and saved animations that are made of them (fromRig). What an image service or he drew
 * is never touched. Without it the baked cells and animations stay as finished pictures: none of their files is in char/rig.
 */
import fs from "node:fs";
import path from "node:path";
import { actionsFor, figureOf, editedByHand, revOf, sameAsSeen } from "./rig-routes.mjs";
import { dropCopies } from "./fx-routes.mjs";
import { copyTree } from "./boxes.mjs";
import { busyWith, quiet } from "./busy.mjs";
import { noteChange } from "./changes.mjs";
import { decodePng } from "./png.mjs";
import { kindOf } from "../shared/bodies.js";
import * as C from "../shared/character.js";

const fail = (status, message, more) => Object.assign(new Error(message), { status, more });
const readJson = (file, or) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return or; } };
const LAYERS = ["back", "front"], KEY = /^([a-z0-9_-]{4,64})_(\d{10,})$/i;
const rigsDir = ctx => path.join(ctx.store.paths.trash, "rigs");
const held = err => ["EPERM", "EBUSY", "EACCES", "ENOTEMPTY"].includes(err.code);
const HELD = what => `文件正被别的程序占着（文件夹开着？），${what}，关掉以后再试`;

/** Windows: a virus scanner or the browser holds a file for a moment; somebody's open folder for longer */
function patient(f) {
  for (let i = 0; ; i++) try { return f(); } catch (err) { if (!held(err) || i >= 6) throw err; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60); }
}
function move(from, to) { fs.mkdirSync(path.dirname(to), { recursive: true }); patient(() => fs.renameSync(from, to)); }
function writeJson(file, obj) {
  const tmp = `${file}.tmp${process.pid}`;
  try { fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), "utf8"); patient(() => fs.renameSync(tmp, file)); } catch (err) { fs.rmSync(tmp, { force: true }); throw err; }
}
const copy = (from, to) => { fs.mkdirSync(path.dirname(to), { recursive: true }); patient(() => fs.copyFileSync(from, to)); };
/** what can't be deleted now is used by nothing any more */
const drop = file => { try { patient(() => fs.rmSync(file, { force: true })); } catch { /* it stays */ } };

const places = (ctx, id) => { const dir = ctx.store.assetDir(id); return { dir, rdir: path.join(dir, "char", "rig"), rigFile: path.join(dir, "char", "rig", "rig.json"), workFile: path.join(dir, "char", "work.json"), assetFile: path.join(dir, "asset.json") }; };

// ─── what comes from the skeleton ──────────────────────────────────────────────

/** is this saved animation made of baked frames? Layers: only the skeleton gives them. A body without hands has none: then its cell says so, and it has to be the same frames */
function fromRig(dir, a, cells) {
  if (a.layers) return true;
  const c = cells[`${a.actionId}|${a.direction}`];
  if (c?.mode !== "rig" || !c.noHands || !c.file || a.hands || a.count !== c.count) return false;
  try {
    const frames = x => { const im = decodePng(fs.readFileSync(path.join(dir, x.file))); return C.framesFromStrip(im.rgba, im.w, im.h, x.frameW, x.count, x.cx, x.base); }, [p, q] = [frames(a), frames(c)];
    return a.fps === c.fps || p.every((f, i) => f.w === q[i].w && f.h === q[i].h && Buffer.compare(Buffer.from(f.rgba.buffer, f.rgba.byteOffset, f.rgba.byteLength), Buffer.from(q[i].rgba.buffer, q[i].rgba.byteOffset, q[i].rgba.byteLength)) === 0);
  } catch { return false; }
}
const filesOf = x => [x.file, ...(x.layers ? LAYERS.map(l => x.layers[l]) : [])].filter(Boolean);

function bakedOf(ctx, id) {
  const { dir, workFile } = places(ctx, id), work = readJson(workFile, {}), asset = ctx.store.readAsset(id);
  const cells = Object.entries(work.cells || {}).filter(([, c]) => c?.mode === "rig"), anims = (asset.animations || []).filter(a => fromRig(dir, a, work.cells || {}));
  const names = new Map(actionsFor(ctx, id).map(a => [a.id, a.name])), acts = [...new Set([...cells.map(([k]) => k.split("|")[0]), ...anims.map(a => a.actionId)])];
  const list = acts.map(act => ({ act, name: names.get(act) || anims.find(a => a.actionId === act)?.action || act, dirs: [...new Set([...cells.map(([k]) => k.split("|")).filter(([a]) => a === act).map(([, d]) => d), ...anims.filter(a => a.actionId === act).map(a => a.direction)])].map(d => C.DIRECTIONS[d]?.name || d), saved: anims.some(a => a.actionId === act) }));
  return { work, asset, cells, anims, list };
}

/** what can be brought back, the newest first */
function trashed(ctx, id) {
  const root = rigsDir(ctx);
  return (fs.existsSync(root) ? fs.readdirSync(root) : []).filter(n => KEY.exec(n)?.[1] === id && fs.existsSync(path.join(root, n, "rig", "rig.json")))
    .map(key => ({ key, at: +KEY.exec(key)[2], ...readJson(path.join(root, key, "info.json"), {}) })).sort((a, b) => b.at - a.at);
}
const lastOf = (ctx, id) => { const t = trashed(ctx, id)[0]; return t ? { key: t.key, at: new Date(t.at).toISOString(), body: t.body || "", baked: t.baked || [] } : null; };

/** what there is, for the question before it */
export async function lookAt(ctx, id) {
  const { rigFile } = places(ctx, id), rig = readJson(rigFile, null), out = { rig: null, baked: bakedOf(ctx, id).list, last: lastOf(ctx, id) };
  if (!rig) return out;
  let edited = [];
  // (one that can't be opened any more can still be cleared)
  try { const ready = await figureOf(ctx, id); edited = actionsFor(ctx, id).filter(a => editedByHand(ready, a.id)).map(a => a.name); } catch { /* nothing to say about it */ }
  return { ...out, rig: { body: kindOf(rig).name, edited, effects: Object.values(rig.anims || {}).reduce((n, a) => n + (a?.fx?.length || 0), 0) } };
}

// ─── away and back ─────────────────────────────────────────────────────────────

const notNow = (id, what) => { const b = busyWith(id); if (b) throw fail(409, `${b}，等它好了再${what}`, { busy: true }); };

/** baked: the animations made of it too. base: as in sameAsSeen. as: the key it had before (a restore is taken back: whoever knows that key finds it again) */
export function clearRig(ctx, id, { baked = false, base, as = null } = {}) {
  const { dir, rdir, rigFile, workFile, assetFile } = places(ctx, id);
  notNow(id, "清");
  const rig = readJson(rigFile, null);
  if (!rig && !fs.existsSync(rigFile)) throw fail(400, "这个人物没有骨骼，不用清");
  sameAsSeen(id, dir, base);
  let time = as && KEY.exec(as)?.[1] === id ? +KEY.exec(as)[2] : Date.now();
  while (fs.existsSync(path.join(rigsDir(ctx), `${id}_${time}`))) time++;
  const key = `${id}_${time}`, to = path.join(rigsDir(ctx), key), all = baked ? bakedOf(ctx, id) : null, gone = all ? [...new Set([...all.cells.map(([, c]) => c), ...all.anims].flatMap(filesOf))] : [];
  const had = { work: fs.existsSync(workFile) && fs.readFileSync(workFile), asset: fs.readFileSync(assetFile) };
  let moved = false;
  try {
    // copies first: until the folder moves, nothing has happened
    fs.mkdirSync(to, { recursive: true });
    writeJson(path.join(to, "info.json"), { id, name: ctx.store.readAsset(id).name, body: kindOf(rig).name, baked: all ? all.list.map(x => x.name) : [], cells: all ? all.cells.map(([k]) => k) : [], animations: all ? all.anims.map(a => a.id) : [] });
    const fx = path.join(dir, "char", "fx");
    if (fs.existsSync(fx)) copyTree(fx, path.join(to, "fx"));
    if (all) { if (had.work) fs.writeFileSync(path.join(to, "work.json"), had.work); fs.writeFileSync(path.join(to, "asset.json"), had.asset); for (const f of gone) if (fs.existsSync(path.join(dir, f))) copy(path.join(dir, f), path.join(to, "files", f)); }
    move(rdir, path.join(to, "rig"));
    moved = true;
    if (all?.cells.length) { const c = { ...all.work.cells }; for (const [k] of all.cells) delete c[k]; writeJson(workFile, { ...all.work, cells: c, updatedAt: new Date().toISOString() }); }
    if (all?.anims.length) writeJson(assetFile, { ...all.asset, animations: all.asset.animations.filter(a => !all.anims.includes(a)), updatedAt: new Date().toISOString() });
  } catch (err) {
    if (moved) { if (had.work) fs.writeFileSync(workFile, had.work); patient(() => fs.renameSync(path.join(to, "rig"), rdir)); }
    fs.rmSync(to, { recursive: true, force: true });
    if (!held(err)) throw err;
    throw fail(423, HELD("骨骼没有清，什么都没改"));
  }
  for (const f of gone) drop(path.join(dir, f));
  // (what a cell or animation that stays still fires)
  dropOld(ctx, id);
  return { key, baked: all ? all.list.map(x => x.name) : [], last: lastOf(ctx, id) };
}
function dropOld(ctx, id) {
  const { dir, rigFile, workFile } = places(ctx, id);
  try { dropCopies(dir, [...Object.values(readJson(rigFile, {}).anims || {}), ...Object.values(readJson(workFile, {}).cells || {}), ...(ctx.store.readAsset(id).animations || [])].flatMap(a => a?.fx || []).map(f => f.effect)); } catch { /* a copy too many */ }
}

/** key: which one (not given = the last). replace: a skeleton made since goes into the trash in its place */
export async function restoreRig(ctx, id, { key = null, replace = false } = {}) {
  const { dir, rdir, rigFile, workFile, assetFile } = places(ctx, id), t = trashed(ctx, id).find(x => !key || x.key === key);
  if (!t) throw fail(404, key ? "这套骨骼已经恢复过，或者不在回收站里了" : "没有清掉的骨骼可以恢复");
  notNow(id, "恢复");
  const from = path.join(rigsDir(ctx), t.key);
  let replaced = null;
  if (fs.existsSync(rigFile)) {
    if (!replace) throw fail(409, "清掉以后又做了一套新的骨骼", { exists: true });
    replaced = clearRig(ctx, id).key;
  } else if (fs.existsSync(rdir)) move(rdir, path.join(from, "leftover"));   // (a folder without a skeleton in it)
  try { move(path.join(from, "rig"), rdir); } catch (err) {
    if (replaced) { move(path.join(rigsDir(ctx), replaced, "rig"), rdir); fs.rmSync(path.join(rigsDir(ctx), replaced), { recursive: true, force: true }); }
    throw held(err) ? fail(423, HELD("没有恢复，什么都没改")) : err;
  }
  // the effects' copies, and the baked pictures where nothing else has come since
  const left = [];
  let cells = 0, anims = 0;
  try {
    const fx = path.join(from, "fx");
    if (fs.existsSync(fx)) copyTree(fx, path.join(dir, "char", "fx"), { over: false });
    const was = readJson(path.join(from, "work.json"), {}), old = readJson(path.join(from, "asset.json"), {}), work = readJson(workFile, {}), asset = ctx.store.readAsset(id), names = new Map(actionsFor(ctx, id).map(a => [a.id, a.name]));
    const bring = x => { const files = filesOf(x); if (!files.length || !files.every(f => fs.existsSync(path.join(from, "files", f)))) return false; for (const f of files) copy(path.join(from, "files", f), path.join(dir, f)); return true; };
    for (const k of t.cells || []) { const c = was.cells?.[k], here = work.cells?.[k], act = k.split("|")[0]; if (c && !(here?.file) && bring(c)) { work.cells = { ...work.cells, [k]: c }; cells++; } else if (c) left.push(names.get(act) || act); }
    const list = [...(asset.animations || [])];
    for (const a of (old.animations || []).filter(q => (t.animations || []).includes(q.id))) if (!list.some(q => q.id === a.id) && bring(a)) { list.push(a); anims++; } else left.push(names.get(a.actionId) || a.action);
    if (cells) writeJson(workFile, { ...work, updatedAt: new Date().toISOString() });
    if (anims) {
      const order = (old.animations || []).map(a => a.id), at = a => (order.includes(a.id) ? order.indexOf(a.id) : order.length);
      writeJson(assetFile, { ...asset, animations: list.sort((a, b) => at(a) - at(b)), updatedAt: new Date().toISOString() });
      // all animations of an asset share one canvas: the others may have got another one in the meantime
      if (list.some(a => ["frameW", "frameH", "cx", "base"].some(k => a[k] !== list[0][k]))) await (await import("./mcp-routes.mjs")).intoAsset(ctx, id, []);
    }
  } catch (err) { console.error(err); left.push("烘好的动画"); }   // (the skeleton is back: they can be baked again)
  // (baked pictures that found their place taken stay in the trash)
  if (!left.length) try { fs.rmSync(from, { recursive: true, force: true }); } catch { /* an empty entry */ }
  return { key: t.key, rev: revOf(dir), body: t.body, replaced, baked: cells + anims > 0, left: [...new Set(left)] };
}

// ─── routes ────────────────────────────────────────────────────────────────────

export async function handleRigClearApi(req, res, url, ctx) {
  const { store, sendJson, readJsonBody } = ctx, m = /^\/api\/rig-clear\/([a-z0-9_-]+)(?:\/(restore))?$/i.exec(url.pathname), method = req.method || "GET";
  if (!m) return false;
  const [, id, sub] = m, asset = store.readAsset(id);
  if (!asset) { sendJson(res, 404, { ok: false, error: "找不到这个素材" }); return true; }
  if (!sub && method === "GET") { sendJson(res, 200, { ok: true, ...(url.searchParams.has("last") ? { last: lastOf(ctx, id) } : await lookAt(ctx, id)) }); return true; }
  if (method !== "POST") { sendJson(res, 405, { ok: false, error: `不支持 ${method}` }); return true; }
  await quiet(id);
  const b = (await readJsonBody(req)) || {}, tell = (what, text) => noteChange({ by: "page", client: String(req.headers["x-pp-client"] || "").slice(0, 40) || null, id, name: asset.name, what, text, rev: revOf(store.assetDir(id)) });
  if (sub) {
    const r = await restoreRig(ctx, id, { key: typeof b.key === "string" ? b.key : null, replace: b.replace === true });
    tell("restore", "恢复了骨骼");
    sendJson(res, 200, { ok: true, ...r });
  } else {
    const r = clearRig(ctx, id, { baked: b.baked === true, ...(b.base === undefined ? {} : { base: b.base }) });
    tell("clear", "清掉了骨骼");
    sendJson(res, 200, { ok: true, ...r });
  }
  return true;
}
