/**
 * More of what another AI may do with the pixel workbench (mcp-routes.mjs looks here too, addresses /api/mcp/<name>; the tools: mcp/tools-rest.mjs).
 * Contract: docs/MCP-全部开放.md. Everything that changes something can be taken back (undoable), and the pages are told.
 *   GET  library?q=&kind=          { items }                    GET trash → { items }
 *   GET  which?who= → { id }
 *   GET  asset?who=&version=       one, with its picture        who: id or name of anything in the library
 *   POST asset      { who, name?, tags?, pivot?, version? }     POST remove { who } → into data/mcp/trash      POST restore { id }
 *   GET  weapons                   with who holds them          POST weapon { who, grip?: [x, y] | null, aim?: degrees | null } → with a picture
 *   POST hold       { who, weapon | null, base? }               POST weapon_on { who, action, show: "hide" | "hold" | "swing" }
 *   POST weapon_size { who, scale, base? }                      how big the weapon in his hand is drawn (every action; 1 = as drawn)
 *   POST export     { who, engine | engines, name?, scale?, … } POST atlas { assets, name?, … } → with a picture of the first page
 *   GET  styles                    styles and kinds of pictures POST style { id?, name, prefix, … } | { id, remove: true }      POST kind likewise
 *   POST effect_moved { from, to, vfx }                         an effect has another name: the keyframes of all characters go along
 */
import fs from "node:fs";
import path from "node:path";
import { fail, one, find, actionOf, undoable } from "./mcp-routes.mjs";
import * as C from "../shared/character.js";
import { defaultGrip, weaponAim, normAngle, cleanScale, CLEAN_SCALES } from "../shared/hands.js";
import { kindOf } from "../shared/bodies.js";
import { SPRITE_TARGETS } from "../shared/sprite-export.js";
import { ATLAS_TARGETS } from "../shared/atlas.js";
import { encodePng, decodePng } from "./png.mjs";
import { actionsFor, figureOf, posesFor, posesAhead, bakedState, revOf, sameAsSeen } from "./rig-routes.mjs";
import { noteChange } from "./changes.mjs";
import { isThing, nearThing } from "../shared/held.js";
import { POST as CELLS } from "./mcp-cells.mjs";
import { commit } from "./heavy.mjs";

const readJson = (file, or) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return or; } };
const writeJson = (file, obj) => { const tmp = `${file}.tmp${process.pid}`; try { fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), "utf8"); move(tmp, file); } catch (e) { const err = ["EPERM", "EBUSY", "EACCES"].includes(e.code) ? fail(423, "文件正被别的程序占着，什么都没改，等一下再试") : e; fs.rmSync(tmp, { force: true }); throw err; } };
const num = (v, lo, hi, name) => { const n = Number(v); if (!Number.isFinite(n) || n < lo || n > hi) throw fail(400, `${name} 要在 ${lo} 到 ${hi} 之间`); return n; };
const given = v => v !== undefined && v !== null && v !== "";
const WEAPON = /weapon|handheld/i, isWeapon = a => WEAPON.test(String(a.kind || "")) || Boolean(a.grip);
const tell = (a, what, text, undo, more = {}) => noteChange({ by: "mcp", id: a?.id || null, name: a?.name || "", what, text, undo, rev: a?.id ? revOfAsset(more.ctx, a.id) : null });
const revOfAsset = (ctx, id) => { try { return revOf(ctx.store.assetDir(id)); } catch { return null; } };

// ─── the library ───────────────────────────────────────────────────────────────

/** anything in the library by id or name, the way people say it */
function findAsset(store, who, only = null) {
  const all = store.names().filter(a => !only || only(a)), q = one(who), low = q.toLowerCase(), n = a => one(a.name).toLowerCase(), list = l => l.slice(0, 12).map(a => `${a.id}（「${one(a.name)}」${a.kind ? `，${one(a.kind)}` : ""}）`).join("、");
  if (!q) throw fail(400, "要说是哪个素材：名字或者 id（library 能找）");
  const id = all.find(a => a.id === q);
  if (id) return store.readAsset(id.id);
  for (const test of [a => n(a) === low, a => n(a).includes(low)]) { const hit = all.filter(test); if (hit.length === 1) return store.readAsset(hit[0].id); if (hit.length > 1) throw fail(409, `有 ${hit.length} 个叫这个，用 id 说清楚是哪个：${list(hit)}`); }
  throw fail(404, `素材库里没有「${q.slice(0, 40)}」`);
}
const versionOf = (a, v = a.current) => a.versions?.find(x => x.v === v) || (v === a.current ? a.versions?.at(-1) : null);
const view = (store, a) => { const v = versionOf(a); return { id: a.id, name: one(a.name) || a.id, kind: one(a.kind), tags: (a.tags || []).map(one), size: v ? [v.w, v.h] : null, pivot: a.pivot || "center", version: a.current, versions: a.versions?.length || 0, animations: a.animations?.length || 0, skeleton: fs.existsSync(path.join(store.assetDir(a.id), "char", "rig", "rig.json")), changed: String(a.updatedAt || "").slice(0, 16).replace("T", " ") }; };

const BG = [[58, 64, 78], [68, 75, 90]];
/** pixels enlarged by whole steps on a dark checkerboard, at most 1024 wide; draw(put, K) on top, put(x, y, colour) in big pixels → base64 */
function enlarged({ rgba, w, h }, draw = null, most = 12) {
  const less = Math.max(1, Math.ceil(Math.max(w, h) / 1400)), K = less > 1 ? 1 : Math.max(1, Math.min(most, Math.floor(1024 / Math.max(w, h)))), W = Math.ceil(w / less) * K, H = Math.ceil(h / less) * K, out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const sx = Math.min(w - 1, Math.floor(x / K) * less), sy = Math.min(h - 1, Math.floor(y / K) * less), s = (sy * w + sx) * 4, a = rgba[s + 3] / 255, b = BG[(Math.floor(x / (8 * K)) + Math.floor(y / (8 * K))) % 2], o = (y * W + x) * 4;
    for (let c = 0; c < 3; c++) out[o + c] = Math.round(rgba[s + c] * a + b[c] * (1 - a));
    out[o + 3] = 255;
  }
  draw?.((x, y, c) => { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < W && y < H) out.set([...c, 255], (y * W + x) * 4); }, K / less);
  return { png: encodePng(W, H, out).toString("base64"), scale: K / less };
}
const pictureOf = (store, a, v = a.current) => { const ver = versionOf(a, v); if (!ver) throw fail(404, `「${one(a.name)}」没有第 ${v} 版。有：${a.versions.map(x => x.v).join("、")}`); try { return decodePng(fs.readFileSync(path.join(store.assetDir(a.id), ver.file))); } catch { throw fail(422, `「${one(a.name)}」第 ${ver.v} 版的图打不开`); } };

/** both places deleted things go: the page's and ours. [{ id (of the folder), at, name, kind, dir }] newest first */
export function trashOf(ctx) {
  const out = [];
  for (const root of [path.join(ctx.DATA_DIR, "mcp", "trash"), ctx.store.paths.trash]) for (const n of fs.existsSync(root) ? fs.readdirSync(root) : []) {
    const m = /^([a-z0-9_-]{4,64})_(\d{10,})$/i.exec(n), dir = path.join(root, n), a = m && readJson(path.join(dir, "asset.json"), null);
    if (a) out.push({ id: m[1], key: n, at: +m[2], name: one(a.name) || m[1], kind: one(a.kind), dir });
  }
  return out.sort((a, b) => b.at - a.at);
}
function move(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  // (Windows: a virus scanner holds new files for a moment)
  for (let i = 0; ; i++) try { fs.renameSync(from, to); return; } catch (err) { const held = ["EPERM", "EBUSY", "EACCES"].includes(err.code); if (!held || i >= 5) throw fail(held ? 423 : 500, held ? "文件正被别的程序占着（文件夹开着？），什么都没改，等一下再试" : `挪不动：${err.message}`); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60); }
}

// ─── export ────────────────────────────────────────────────────────────────────

const list = v => (Array.isArray(v) ? v : given(v) ? [v] : []);
function engineOptions(b, targets) {
  const want = [...list(b.engines), ...list(b.engine)].map(String), t = [...new Set(want)];
  for (const e of t) if (!targets.includes(e)) throw fail(400, `engine 要是 ${targets.join(", ")} 里的：unity, godot, roblox, generic（没有 ${e.slice(0, 30)}）`);
  if (!t.length) throw fail(400, `要说给哪个引擎：${targets.join(", ")}`);
  const o = { targets: t };
  if (given(b.padding)) o.padding = num(b.padding, 0, 16, "padding");
  if (given(b.pixels_per_unit)) o.unity = { pixelsPerUnit: num(b.pixels_per_unit, 1, 1024, "pixels_per_unit") };
  if (given(b.godot_folder)) { if (!/^res:\/\/[\w\-./ 一-鿿]*$/.test(b.godot_folder) || b.godot_folder.includes("..")) throw fail(400, "godot_folder 要像 res://pixel_assets"); o.godot = { resDir: b.godot_folder.replace(/\/+$/, "") }; }
  return o;
}
const fileName = v => one(v).slice(0, 60);

// ─── styles and kinds ──────────────────────────────────────────────────────────

const styleView = s => ({ id: s.id, mine: s.scope === "mine", name: one(s.name), prefix: s.prefix, palette: s.palette, colors: s.colors || null, outline: s.outline, refs: s.refs.length, ...(s.note ? { note: one(s.note) } : {}) });
const kindView = k => ({ id: k.id, mine: Boolean(k.mine), name: one(k.name), size: k.size, view: k.view, colors: k.colors, outline: k.outline !== false, pivot: k.pivot || "center", hint: String(k.hint || "").slice(0, 300) });
/** one of his own by id or name; built-in ones can be read, not changed */
function ownOne(items, b, word) {
  const q = one(b.id || "").toLowerCase(), hit = items.filter(x => x.id.toLowerCase() === q || one(x.name).toLowerCase() === q);
  const mine = hit.find(x => x.mine || x.scope === "mine");
  if (mine) return mine;
  if (hit.length) throw fail(403, `「${one(hit[0].name)}」是团队共用的${word}，不能在这里改。不带 id 存成他自己的一份`);
  throw fail(404, `没有${word}「${q.slice(0, 40)}」`);
}

// ─── the tables ────────────────────────────────────────────────────────────────

/** what an AI is told about a finished 合批 */
function atlasAnswer(r, assets) {
  const s = r.summary, page = r.files.find(f => f.endsWith(".png"));
  return { folder: r.outDir, files: r.files.length, assets: assets.map(a => one(a.name)), pictures: s.sprites, animations: s.animations, pages: s.pages.map(p => [p.w, p.h]), fill: s.fill, effects: s.effects || [], warnings: s.warnings || [], ...(page ? { png: enlarged(decodePng(fs.readFileSync(path.join(r.outDir, page))), null, 4).png } : {}) };
}

export const GET = {
  library(ctx, q) {
    const kind = one(q.get("kind")).toLowerCase(), all = ctx.store.listAssets(q.get("q") || "").filter(a => !kind || String(a.kind).toLowerCase().includes(kind) || (kind === "weapon" && isWeapon(a)));
    return { total: all.length, items: all.slice(0, 100).map(a => view(ctx.store, a)), kinds: [...new Set(ctx.store.listAssets("").map(a => one(a.kind)).filter(Boolean))] };
  },
  which: (ctx, q) => ({ id: findAsset(ctx.store, q.get("who")).id }),
  trash: ctx => ({ items: trashOf(ctx).slice(0, 60).map(({ dir, at, ...t }) => ({ ...t, at: new Date(at).toISOString().slice(0, 16).replace("T", " ") })) }),
  asset(ctx, q) {
    const a = findAsset(ctx.store, q.get("who")), v = given(q.get("version")) ? Number(q.get("version")) : a.current, p = enlarged(pictureOf(ctx.store, a, v));
    return { ...view(ctx.store, a), shown: v, scale: p.scale, png: p.png, prompt: String(a.prompt || "").slice(0, 600), all: a.versions.map(x => ({ v: x.v, size: [x.w, x.h], note: one(x.note), at: String(x.createdAt || "").slice(0, 16).replace("T", " ") })), parts: (a.animations || []).map(x => ({ id: x.id, frames: x.count, fps: x.fps, loop: x.loop !== false })) };
  },
  weapons(ctx) {
    const { store } = ctx, all = store.listAssets(""), held = new Map();
    for (const a of all) { const w = readJson(path.join(store.assetDir(a.id), "char", "rig", "rig.json"), null)?.weapon; if (w) held.set(w, [...(held.get(w) || []), one(a.name)]); }
    return { items: all.filter(isWeapon).map(a => ({ ...weaponNow(store, a), held_by: held.get(a.id) || [] })) };
  },
  styles(ctx) {
    const p = ctx.loadPresets();
    return { styles: ctx.loadStyles().map(styleView), kinds: p.kinds.map(kindView), views: (p.views || []).map(v => ({ id: v.id, name: one(v.name) })) };
  }
};

function weaponNow(store, a) {
  const im = pictureOf(store, a), g = a.grip && Number.isFinite(+a.grip.x) && Number.isFinite(+a.grip.y) ? { x: +a.grip.x, y: +a.grip.y } : defaultGrip(im.w, im.h), set = given(a.aim) && Number.isFinite(+a.aim);
  return { id: a.id, name: one(a.name), size: [im.w, im.h], grip: [g.x, g.y], grip_set: Boolean(a.grip), aim: Math.round(set ? normAngle(+a.aim) : weaponAim(im.rgba, im.w, im.h, g)), aim_set: set };
}
/** the weapon with its grip (pink cross) and the way it points (yellow line) */
function weaponPicture(store, a) {
  const w = weaponNow(store, a), im = pictureOf(store, a), r = w.aim * Math.PI / 180, len = Math.hypot(im.w, im.h) * 0.6;
  return { ...w, ...enlarged(im, (put, K) => {
    const [gx, gy] = [w.grip[0] * K, w.grip[1] * K];
    for (let t = 0; t < len * K; t++) for (const d of [0, 1]) put(gx + Math.cos(r) * t - Math.sin(r) * d, gy + Math.sin(r) * t + Math.cos(r) * d, [255, 228, 92]);
    for (let t = -10; t <= 10; t++) for (const d of [-1, 0, 1]) { put(gx + t, gy + d, [255, 90, 170]); put(gx + d, gy + t, [255, 90, 170]); }
  }) };
}

export const POST = {
  ...CELLS,
  async asset(ctx, b) {
    const a = findAsset(ctx.store, b.who), patch = {}, said = [];
    if (given(b.name)) { patch.name = one(b.name); if (!patch.name) throw fail(400, "名字是空的"); said.push(`「${one(a.name)}」改名叫「${patch.name}」`); }
    if (b.tags !== undefined) { if (!Array.isArray(b.tags)) throw fail(400, "tags 要是一组词"); patch.tags = [...new Set(b.tags.map(t => one(t).replace(/\s+/g, "")).filter(Boolean))].slice(0, 30); said.push(patch.tags.length ? `给「${one(a.name)}」贴了标签 ${patch.tags.join("、")}` : `去掉了「${one(a.name)}」的标签`); }
    if (given(b.pivot)) { if (!["center", "bottom"].includes(b.pivot)) throw fail(400, "pivot 是 center 或 bottom"); patch.pivot = b.pivot; said.push(`「${one(a.name)}」的轴心改到${b.pivot === "bottom" ? "脚底" : "中心"}`); }
    if (given(b.version)) { if (!versionOf(a, Number(b.version))) throw fail(404, `「${one(a.name)}」没有第 ${b.version} 版。有：${a.versions.map(x => x.v).join("、")}`); patch.current = Number(b.version); said.push(`「${one(a.name)}」换成了第 ${patch.current} 版`); }
    if (!said.length) throw fail(400, "没说要改什么：name、tags、pivot、version");
    const text = said.join("，"), { n } = await undoable(ctx, [path.join(ctx.store.assetDir(a.id), "asset.json")], { id: a.id, name: one(a.name), what: "asset", text }, () => { ctx.store.updateAsset(a.id, patch); });
    tell({ id: a.id, name: patch.name || one(a.name) }, "asset", text, n, { ctx });
    return { text, undo: n, ...view(ctx.store, ctx.store.readAsset(a.id)) };
  },

  async remove(ctx, b) {
    const a = findAsset(ctx.store, b.who), from = ctx.store.assetDir(a.id), to = path.join(ctx.DATA_DIR, "mcp", "trash", `${a.id}_${Date.now()}`), text = `把「${one(a.name)}」挪进了回收站`;
    const users = isWeapon(a) ? GET.weapons(ctx).items.find(w => w.id === a.id)?.held_by || [] : [];
    const { n } = await undoable(ctx, [], { id: a.id, name: one(a.name), what: "asset", text }, () => { move(from, to); return { moves: [{ from, to }] }; });
    tell({ id: a.id, name: one(a.name) }, "asset", text, n, { ctx });
    return { text, undo: n, id: a.id, name: one(a.name), held_by: users };
  },

  async restore(ctx, b) {
    const all = trashOf(ctx), q = one(b.id || b.who).toLowerCase(), hit = all.filter(t => t.id.toLowerCase() === q || t.key.toLowerCase() === q), by = hit.length ? hit : all.filter(t => t.name.toLowerCase() === q);
    if (!by.length) throw fail(404, `回收站里没有「${q.slice(0, 40)}」`);
    const t = by[0], to = ctx.store.assetDir(t.id);
    if (fs.existsSync(to)) throw fail(409, `「${t.name}」已经在素材库里了`);
    const text = `从回收站拿回了「${t.name}」`, { n } = await undoable(ctx, [], { id: t.id, name: t.name, what: "asset", text }, () => { move(t.dir, to); return { moves: [{ from: t.dir, to }] }; });
    tell({ id: t.id, name: t.name }, "asset", text, n, { ctx });
    return { text, undo: n, ...view(ctx.store, ctx.store.readAsset(t.id)) };
  },

  async weapon(ctx, b) {
    const a = findAsset(ctx.store, b.who, x => isWeapon(x) || x.id === b.who || one(x.name) === one(b.who)), im = pictureOf(ctx.store, a), patch = {}, said = [];
    if (b.grip === null) { patch.grip = null; said.push("握点用默认的"); } else if (b.grip !== undefined) { if (!Array.isArray(b.grip) || b.grip.length !== 2) throw fail(400, "grip 是 [x, y]，图上的像素"); patch.grip = { x: num(b.grip[0], 0, im.w, "grip 的 x"), y: num(b.grip[1], 0, im.h, "grip 的 y") }; said.push(`握点在 ${patch.grip.x}, ${patch.grip.y}`); }
    if (b.aim === null) { patch.aim = null; said.push("朝向自己算"); } else if (b.aim !== undefined) { patch.aim = num(b.aim, -360, 360, "aim"); said.push(`图上朝 ${patch.aim}°`); }
    if (!said.length) return { text: "", ...weaponPicture(ctx.store, a) };
    const text = `武器「${one(a.name)}」${said.join("，")}`, { n } = await undoable(ctx, [path.join(ctx.store.assetDir(a.id), "asset.json")], { id: a.id, name: one(a.name), what: "asset", text }, () => { ctx.store.updateAsset(a.id, patch); });
    tell({ id: a.id, name: one(a.name) }, "asset", text, n, { ctx });
    return { text, undo: n, ...weaponPicture(ctx.store, ctx.store.readAsset(a.id)) };
  },

  async hold(ctx, b) {
    const a = find(ctx.store, b.who), dir = ctx.store.assetDir(a.id), file = path.join(dir, "char", "rig", "rig.json"), rig = readJson(file, null);
    if (!rig) throw fail(400, `「${a.name}」还没有骨骼，先分部件（cut_skeleton）`);
    sameAsSeen(a.id, dir, b.base);
    if (!kindOf(rig).hands) throw fail(400, `「${a.name}」的体型没有手，拿不了武器`);
    const w = given(b.weapon) ? findAsset(ctx.store, b.weapon) : null;
    if (w && !isWeapon(w)) throw fail(400, `「${one(w.name)}」不是武器（类型是 ${one(w.kind) || "空的"}）。它确实能拿的话，先用 weapon 给它定一个握点`);
    const text = w ? `给「${a.name}」拿上了「${one(w.name)}」` : `「${a.name}」空手了`, { n } = await undoable(ctx, [file], { id: a.id, name: a.name, what: "weapon", text }, () => { writeJson(file, { ...rig, weapon: w?.id || null, updatedAt: new Date().toISOString() }); });
    tell(a, "weapon", text, n, { ctx });
    return { id: a.id, name: a.name, text, undo: n, rev: revOf(dir), drawn_in: nearThing(rig) ? "near" : (rig.parts || []).some(p => isThing(p.id)) ? "far" : null };
  },

  async weapon_size(ctx, b) {
    const a = find(ctx.store, b.who), dir = ctx.store.assetDir(a.id), file = path.join(dir, "char", "rig", "rig.json"), rig = readJson(file, null);
    if (!rig) throw fail(400, `「${a.name}」还没有骨骼，先分部件（cut_skeleton）`);
    sameAsSeen(a.id, dir, b.base);
    if (!kindOf(rig).hands) throw fail(400, `「${a.name}」的体型没有手，拿不了武器`);
    const k = cleanScale(num(b.scale, 0.1, 10, "scale")), { weaponScale: _, ...rest } = rig;
    const text = `「${a.name}」的武器${k === 1 ? "回到原图大小" : `改成 ${k} 倍大${CLEAN_SCALES.includes(k) ? "" : "（像素会糙）"}`}`, { n } = await undoable(ctx, [file], { id: a.id, name: a.name, what: "weapon", text }, () => { writeJson(file, { ...rest, ...(k !== 1 ? { weaponScale: k } : {}), updatedAt: new Date().toISOString() }); });
    tell(a, "weapon", text, n, { ctx });
    return { id: a.id, name: a.name, text, undo: n, rev: revOf(dir), scale: k, clean: CLEAN_SCALES.includes(k), weapon: rig.weapon || null };
  },

  async weapon_on(ctx, b) {
    const a = find(ctx.store, b.who), x = actionOf(ctx, a.id, b.action), file = path.join(ctx.store.assetDir(a.id), "char", "work.json"), words = { hide: "不显示武器", hold: "拿着武器", swing: "挥武器" };
    if (!words[b.show]) throw fail(400, "show 是 hide、hold 或 swing");
    const text = `「${x.name}」${words[b.show]}`, { n } = await undoable(ctx, [file], { id: a.id, name: a.name, what: "weapon", act: null, text }, () => {
      const work = readJson(file, {}), acts = work.actions?.length ? work.actions : actionsFor(ctx, a.id).map(q => ({ ...(C.DEFAULT_ACTIONS.find(d => d.id === q.id) || {}), id: q.id, name: q.name }));
      writeJson(file, { ...work, actions: acts.map(q => (q.id === x.id ? { ...q, weapon: b.show } : q)), updatedAt: new Date().toISOString() });
    });
    tell(a, "actions", text, n, { ctx });
    return { id: a.id, name: a.name, text, undo: n, rev: revOfAsset(ctx, a.id) };
  },

  async export(ctx, b, signal) {
    const a = findAsset(ctx.store, b.who), options = engineOptions(b, SPRITE_TARGETS), name = one(a.name) || a.id;
    if (given(b.scale)) options.scale = num(b.scale, 1, 32, "scale");
    if (given(b.roblox_max)) options.roblox = { maxTexture: [256, 512, 1024].includes(+b.roblox_max) ? +b.roblox_max : (() => { throw fail(400, "roblox_max 是 256、512 或 1024"); })() };
    // what the skeleton gives now, not what it gave last time: actions that were never baked or changed since are baked first. Drawn frames are never touched
    const old = [];
    let baked = null;
    if (fs.existsSync(path.join(ctx.store.assetDir(a.id), "char", "rig", "rig.json"))) {
      const ready = await figureOf(ctx, a.id), has = new Set((a.animations || []).map(q => q.actionId));
      await posesAhead(ctx, ready, actionsFor(ctx, a.id).map(x => x.id));
      for (const x of actionsFor(ctx, a.id)) { const s = posesFor(ctx, ready, x.id).poses ? await bakedState(ctx, a.id, ready, x.id) : "good"; if (s === "old" || s === "none" || (s === "good" && !has.has(x.id))) old.push(x); }
      if (old.length) baked = await (await import("./mcp-routes.mjs")).POST.bake(ctx, { who: a.id, actions: old.map(x => x.id), base: b.base }, signal);
    }
    const now = ctx.store.readAsset(a.id), r = await ctx.exportAsset(now, { ...options, exportName: fileName(b.name) || now.name }), s = r.summary;
    return { id: a.id, name, engine: options.targets.join(", "), engines: options.targets, folder: options.targets.length === 1 ? path.join(r.outDir, options.targets[0]) : r.outDir, files: r.files.length, some: r.files.slice(0, 12), effects: s.effects || [], warnings: s.warnings || [], animations: (now.animations || []).map(q => q.id), baked: baked ? baked.baked : [], ...(baked ? { undo: baked.undo } : {}), rev: revOfAsset(ctx, a.id) };
  },

  async atlas(ctx, b) {
    if (!Array.isArray(b.assets) || !b.assets.length) throw fail(400, "assets 是一组素材（名字或 id）");
    const assets = [...new Map(b.assets.slice(0, 200).map(w => { const a = findAsset(ctx.store, w); return [a.id, a]; })).values()], options = engineOptions(b, ATLAS_TARGETS);
    if (given(b.max_size)) { if (![256, 512, 1024, 2048, 4096].includes(+b.max_size)) throw fail(400, "max_size 是 256、512、1024、2048 或 4096"); options.maxSize = +b.max_size; }
    if (b.power_of_two !== undefined) options.pow2 = Boolean(b.power_of_two);
    if (b.first_frame_only) options.frames = "first";
    // start: → { job } at once (a hundred characters take a minute or two: the MCP server follows it, GET /api/atlas/job/<id>)
    const ids = assets.map(a => a.id), o = { ...options, name: fileName(b.name) || "atlas" }, shape = r => atlasAnswer(r, assets);
    if (b.start) { commit(); const { startAtlas, atlasJob } = await import("./atlas-job.mjs"); return { job: atlasJob(startAtlas(ctx, ids, o, { shape }).id) }; }
    return shape(await ctx.exportAtlas(ids, o));
  },

  async style(ctx, b) {
    const { store } = ctx, mine = ctx.loadStyles().filter(s => s.scope === "mine"), old = given(b.id) ? ownOne(ctx.loadStyles(), b, "风格") : null, raw = ({ scope, refUrls, ...s }) => s;
    if (b.remove) { if (!old) throw fail(400, "要删哪个：id"); const text = `删掉了风格「${one(old.name)}」`, { n } = await undoable(ctx, [store.paths.styles], { id: null, what: "style", text }, () => { ctx.saveStyles("mine", mine.filter(s => s !== mine.find(q => q.id === old.id)).map(raw)); }); tell(null, "style", text, n); return { text, undo: n }; }
    const name = one(b.name || old?.name);
    if (!name) throw fail(400, "风格要有名字");
    if (!old && !given(b.prefix)) throw fail(400, "prefix 是加在每次出图提示词最前面的话，要写");
    if (b.palette !== undefined && (!Array.isArray(b.palette) || b.palette.some(c => !/^#?[0-9a-f]{6}$/i.test(c)))) throw fail(400, "palette 是一组颜色，如 #1a1c2c");
    const made = [];
    const next = { ...(old ? raw(mine.find(q => q.id === old.id)) : { refs: [], palette: [] }), name, ...(given(b.prefix) ? { prefix: String(b.prefix) } : {}), ...(b.palette ? { palette: b.palette } : {}), ...(given(b.colors) ? { colors: num(b.colors, 0, 256, "colors") } : {}), ...(b.outline !== undefined ? { outline: Boolean(b.outline) } : {}), ...(given(b.note) ? { note: String(b.note) } : {}) };
    const pics = b.refs === undefined ? null : list(b.refs).slice(0, 4).map(w => { const im = pictureOf(store, findAsset(store, w)); return encodePng(im.w, im.h, im.rgba); });
    const text = old ? `改了风格「${name}」` : `存了一个风格「${name}」`, { n } = await undoable(ctx, [store.paths.styles], { id: null, what: "style", text }, () => {
      if (pics) next.refs = pics.map(buf => { const f = store.saveStyleRef(store.paths.styleRefs, buf); made.push(path.join(store.paths.styleRefs, f)); return f; });
      ctx.saveStyles("mine", old ? mine.map(s => (s.id === old.id ? next : raw(s))) : [...mine.map(raw), next]);
      return { files: made };
    });
    tell(null, "style", text, n);
    return { text, undo: n, style: styleView(ctx.loadStyles().filter(s => s.scope === "mine").find(s => (old ? s.id === old.id : s.name === name))) };
  },

  async kind(ctx, b) {
    const { store } = ctx, p = ctx.loadPresets(), mine = p.myKinds, old = given(b.id) ? ownOne(p.kinds, b, "类型") : null, own = old && mine.find(k => k.id === old.id);
    if (b.remove) { if (!own) throw fail(400, "要删哪个：id"); const text = `删掉了图片类型「${one(own.name)}」`, { n } = await undoable(ctx, [store.paths.presets], { id: null, what: "kind", text }, () => { store.saveLocalPresets({ kinds: mine.filter(k => k !== own) }); }); tell(null, "kind", text, n); return { text, undo: n }; }
    const from = given(b.like) ? p.kinds.find(k => k.id === b.like || one(k.name) === one(b.like)) : null;
    if (given(b.like) && !from) throw fail(404, `没有类型「${one(b.like)}」`);
    const name = one(b.name || own?.name);
    if (!name) throw fail(400, "类型要有名字");
    if (given(b.view) && !(p.views || []).some(v => v.id === b.view)) throw fail(400, `view 是 ${(p.views || []).map(v => v.id).join("、")} 里的`);
    const { mine: _, ...start } = own || from || { size: [32, 32], view: "front", outline: true, colors: 16, pivot: "center", hint: "a single game item" };
    const next = { ...start, id: own?.id || `my_${Date.now().toString(36)}`, name, ...(b.size ? { size: [num(b.size[0], 4, 512, "size"), num(b.size[1], 4, 512, "size")].map(Math.round) } : {}), ...(given(b.view) ? { view: b.view } : {}), ...(given(b.colors) ? { colors: Math.round(num(b.colors, 2, 64, "colors")) } : {}), ...(b.outline !== undefined ? { outline: Boolean(b.outline) } : {}), ...(given(b.pivot) ? { pivot: b.pivot === "bottom" ? "bottom" : "center" } : {}), ...(given(b.hint) ? { hint: String(b.hint).slice(0, 400) } : {}) };
    const text = own ? `改了图片类型「${name}」` : `存了一个图片类型「${name}」`, { n } = await undoable(ctx, [store.paths.presets], { id: null, what: "kind", text }, () => { store.saveLocalPresets({ kinds: own ? mine.map(k => (k === own ? next : k)) : [...mine, next] }); });
    tell(null, "kind", text, n);
    return { text, undo: n, kind: kindView({ ...next, mine: true }) };
  },

  /** vfx: the undo number over there, so that both are taken back together */
  async effect_moved(ctx, b) {
    const key = k => /^file:[^\u0000-\u001f]{1,300}$/.test(k || "") && !k.includes(".."), to = k => (k === b.from ? b.to : k.startsWith(`${b.from}/`) ? b.to + k.slice(b.from.length) : null);
    if (!key(b.from) || !key(b.to)) throw fail(400, "特效的名字不对");
    const hits = [];
    const swap = o => { let n = 0; const walk = v => { if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) if (k === "fx" && Array.isArray(x)) { for (const f of x) { const t = typeof f?.effect === "string" && to(f.effect); if (t) { f.effect = t; if (given(b.name)) f.name = one(b.name); n++; } } } else walk(x); }; walk(o); return n; };
    for (const a of ctx.store.listAssets("")) for (const rel of ["char/rig/rig.json", "char/work.json", "asset.json"]) { const file = path.join(ctx.store.assetDir(a.id), rel);
      if (!fs.existsSync(file)) continue;
      // (held by another program: not skipped, its keyframes would lose the effect)
      let o = null;
      try { o = JSON.parse(fs.readFileSync(file, "utf8")); } catch (err) { if (err.code) throw fail(423, "人物的文件正被别的程序占着，什么都没改，等一下再试"); }
      if (o && swap(o)) hits.push({ a, file, o });
    }
    if (!hits.length) return { characters: [] };
    const who = [...new Map(hits.map(h => [h.a.id, h.a])).values()], text = `${one(b.text) || "特效改了名字"}，${who.map(a => `「${one(a.name)}」`).join("")}的关键帧跟着换了`, { n } = await undoable(ctx, hits.map(h => h.file), { id: null, what: "effects", text, ...(Number.isInteger(b.vfx) ? { vfx: b.vfx } : {}) }, () => { for (const h of hits) writeJson(h.file, h.o); });
    for (const a of who) tell({ id: a.id, name: one(a.name) }, "effects", text, null, { ctx });
    return { characters: who.map(a => one(a.name)), undo: n, text };
  }
};
