/**
 * PixelPipeline: the files of the VFX workbench for another AI (MCP), addresses /api/pp/mcp/files/… (pp-routes.mjs). Not part of upstream anormal-vfx-pix.
 *   GET  list                                   { folders, files: [{ key, name, folder }], shapes: [{ id, name, curves }] }       GET trash
 *   POST new     { from?: key, name, folder? }  a copy, or an empty one            POST folder { folder }
 *   POST rename  { key | folder, name }         POST move { key | folder, to: folder, "" = the top }
 *   POST delete  { key | folder }               into projects/.mcp-trash           POST restore { id, free?: true = another name when his is taken }
 *   POST empty   { ids }                        out of the bin for good (the pages' recycle bin; no tool of the MCP server does it)
 *   POST export  { key, engines, … }            → a folder                         POST mp4 { key, size? }
 *   GET  shape?id=                              POST shape { id?, name, fps?, frames?, curves } | { id, remove: true }
 * from / to in the answers of rename and move: the keys before and after, so that the characters' keyframes can follow (pixel/lib/mcp-rest.mjs effect_moved).
 * Every change is one entry of the undo list in pp-effects.mjs. Names only: no path can leave projects/, nothing is ever written over something else.
 */
import fs from "node:fs";
import path from "node:path";
import { fileOfKey, newEffect, keepUndo, textRev, moveFile, allOrNothing, inUse } from "./sdk/export/pp-effects.mjs";
import { runEngineExport, loadStudioRegistry } from "./sdk/export/node-export.mjs";
import { safeBaseName, ENGINE_TARGETS } from "./sdk/export/engine-export.js";
import { compileVfxFile as compileFile } from "./sdk/core/vfx-file.js";
import { renderAny } from "./ai/pp-sandbox/studio.mjs";
import { encodePngRgba, encodeWavPcm16 } from "./sdk/core/media-encode.js";
import { SR } from "./sdk/audio/dsp_core.js";
import { overBlack } from "./sdk/export/pp-film.js";

const EXT = ".vfx.json", KEEP_OUT = new Set(["exports", "_exports"]);
const fail = (status, message, more = {}) => Object.assign(new Error(message), { status, more }), given = v => v !== undefined && v !== null && v !== "";
const readJson = (file, or) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return or; } }, one = s => String(s ?? "").replace(/[\s\u0000-\u001f\u007f-\u009f\u2028\u2029"]+/g, " ").trim().slice(0, 60);
const num = (v, lo, hi, name) => { const n = Number(v); if (!Number.isFinite(n) || n < lo || n > hi) throw fail(400, `${name} 要在 ${lo} 到 ${hi} 之间`); return n; };

/** a folder he can see, as "技能/火"; "" = the top. must: it has to be there */
function folderOf(dir, v, must = true) {
  const parts = String(v ?? "").replace(/\\/g, "/").split("/").map(p => p.trim()).filter(Boolean);
  if (parts.length > 6 || parts.some(p => p.startsWith(".") || p.length > 60 || /[:*?"<>|\u0000-\u001f]/.test(p) || /[. ]$/.test(p)) || (parts.length && KEEP_OUT.has(parts[0].toLowerCase()))) throw fail(400, "文件夹的名字不对");
  const rel = parts.join("/"), full = path.join(dir, ...parts);
  if (must && rel && !(fs.existsSync(full) && fs.statSync(full).isDirectory())) throw fail(404, `没有文件夹「${rel}」`);
  return { rel, full };
}
const baseOf = name => { const b = safeBaseName(one(name)).replace(/^\.+/, ""); if (!b || /[. ]$/.test(b)) throw fail(400, "名字不对"); return b; };
const relOf = (dir, full) => path.relative(dir, full).replace(/\\/g, "/");
/** what is meant: an effect of his, or a folder → { rel, full, name, file } */
function thing(dir, b) {
  if (given(b.key)) { if (!String(b.key).startsWith("file:")) throw fail(403, "自带的特效不能改。要改就用 new 复制一份"); const full = fileOfKey(b.key, dir); return { rel: relOf(dir, full), full, name: one(readJson(full, {}).name) || path.basename(full, EXT), file: true }; }
  if (given(b.folder)) { const f = folderOf(dir, b.folder); if (!f.rel) throw fail(400, "要说是哪个文件夹"); return { ...f, name: f.rel.split("/").at(-1), file: false }; }
  throw fail(400, "要说是哪个：key（特效）或者 folder（文件夹）");
}
const what = t => `${t.file ? "特效" : "文件夹"}「${t.name}」`;
const keyOf = rel => `file:${rel}`;

// ─── shapes: curves he has drawn, for new effects ──────────────────────────────

const shapesFile = dir => path.join(dir, ".custom-shapes.json"), shapesOf = dir => { const l = readJson(shapesFile(dir), {})?.shapes; return Array.isArray(l) ? l : []; };
const COLOURS = ["#58d6ff", "#ff9d5c", "#86d3b2", "#c79bff", "#f0b24a", "#ff6fae"];
/** known fields, numbers in their limits: what the sketch window itself makes */
function cleanCurve(c, i, frames) {
  if (!c || typeof c !== "object") throw fail(400, `curves[${i}] 不对`);
  const start = Math.round(num(c.frameStart ?? 1, 0, frames - 2, `curves[${i}].frameStart`)), end = Math.round(num(c.frameEnd ?? Math.min(frames - 1, start + 10), start + 1, frames - 1, `curves[${i}].frameEnd`)), P = n => num(n, -64, 192, `curves[${i}] 的位置`);
  const o = { id: `c_${Date.now().toString(36)}_${i + 1}`, index: i + 1, color: COLOURS[i % COLOURS.length], frameStart: start, frameEnd: end, peakFrame: Math.round(num(c.peakFrame ?? (start + end) / 2, start, end, `curves[${i}].peakFrame`)), widthPeak: num(c.widthPeak ?? 12, 1, 60, `curves[${i}].widthPeak`), brushId: /^[a-z0-9_]{1,40}$/.test(c.brushId || "") ? c.brushId : "crescent_blade", note: one(c.note) };
  if (c.mode === "ellipse") return { ...o, mode: "ellipse", fittedKind: "ellipse", cx: P(c.cx), cy: P(c.cy), rx: num(c.rx, 3, 100, "rx"), ry: num(c.ry, 3, 100, "ry"), rotation: num(c.rotation ?? 0, -360, 360, "rotation") };
  const points = Array.isArray(c.points) ? c.points.slice(0, 64).map(p => [P(p?.[0]), P(p?.[1])]) : [], mode = c.mode === "bezier" || points.length === 4 && c.mode !== "polyline" ? "bezier" : "polyline";
  if (mode === "bezier" ? points.length !== 4 : points.length < 2) throw fail(400, `curves[${i}]：bezier 要 4 个点，polyline 至少 2 个`);
  return { ...o, mode, fittedKind: mode, points };
}
function saveShapes(dir, next, text) {
  const file = shapesFile(dir), before = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null, after = JSON.stringify({ shapes: next }, null, 2);
  fs.writeFileSync(file, after, "utf8");
  return keepUndo(dir, { text, files: [{ rel: relOf(dir, file), before, after: textRev(after) }] });
}

// ─── new files and the bin, for the page as well (server.mjs) ──────────────────

/** 甲.vfx.json → itself when nothing is there, else 甲 2.vfx.json, 甲 3 … (also for a folder) */
function freeRel(dir, rel, file = true) {
  const at = rel.lastIndexOf("/") + 1, base = file ? rel.slice(at, -EXT.length) : rel.slice(at), end = file ? EXT : "", stem = base.replace(/ \d{1,4}$/, "");
  for (let n = 1; ; n++) { const b = n === 1 ? base : `${stem} ${n}`, r = rel.slice(0, at) + b + end; if (!fs.existsSync(path.join(dir, r))) return { rel: r, base: b, other: n > 1 }; }
}
/** a file that isn't there yet: never over another one. → { path, name, updatedAt } */
export function writeNewFile(dir, rel, file) {
  for (let i = 0; ; i++) {
    const f = freeRel(dir, rel), full = path.join(dir, f.rel), out = f.other ? { ...file, name: f.base } : file;
    fs.mkdirSync(path.dirname(full), { recursive: true });
    // (wx: two windows at the same moment)
    try { fs.writeFileSync(full, JSON.stringify(out, null, 2), { encoding: "utf8", flag: "wx" }); return { path: f.rel, name: out.name, updatedAt: out.meta?.updatedAt }; } catch (err) { if (err.code !== "EEXIST" || i > 20) throw inUse(err); }
  }
}
/** an effect or a folder into the bin → { id, name, to } */
export function intoBin(dir, rel) {
  const full = path.join(dir, rel), file = rel.endsWith(EXT) && fs.statSync(full).isFile(), name = file ? one(readJson(full, {}).name) || path.basename(full, EXT) : path.basename(full), root = path.join(dir, ".mcp-trash");
  let id = Date.now();
  while (fs.existsSync(path.join(root, String(id)))) id++;
  const box = path.join(root, String(id)), to = path.join(box, path.basename(full));
  try { moveFile(full, to); fs.writeFileSync(path.join(box, "where.json"), JSON.stringify({ rel, name, file })); } catch (err) { if (!fs.existsSync(to)) fs.rmSync(box, { recursive: true, force: true }); throw err; }
  return { id: String(id), name, to };
}

// ─── the tables ────────────────────────────────────────────────────────────────

const GET = {
  list(dir) {
    const folders = [], files = [];
    const walk = rel => { for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name, "zh-CN"))) { const r = rel ? `${rel}/${e.name}` : e.name; if (e.name.startsWith(".") || (!rel && KEEP_OUT.has(e.name.toLowerCase()))) continue; if (e.isDirectory()) { folders.push(r); walk(r); } else if (e.name.endsWith(EXT)) files.push({ key: keyOf(r), name: one(readJson(path.join(dir, r), {}).name) || e.name.slice(0, -EXT.length), folder: rel }); } };
    if (fs.existsSync(dir)) walk("");
    return { folders, files, shapes: shapesOf(dir).map(s => ({ id: s.id, name: one(s.name), curves: s.curves?.length || 0 })) };
  },
  trash(dir, b) {
    const root = path.join(dir, ".mcp-trash"), ids = fs.existsSync(root) ? fs.readdirSync(root).filter(n => /^\d+$/.test(n)).sort().reverse() : [];
    return { items: ids.map(id => { const w = readJson(path.join(root, id, "where.json"), null); return w && fs.existsSync(path.join(root, id, path.basename(w.rel))) && { id, name: one(w.name), was: w.rel, folder: !w.file, at: new Date(+id).toISOString().slice(0, 16).replace("T", " ") }; }).filter(Boolean).slice(0, b?.all ? 2000 : 60) };
  },
  shape(dir, b) { const s = shapesOf(dir).find(x => x.id === b.id || one(x.name) === one(b.id)); if (!s) throw fail(404, `没有形状「${one(b.id)}」`); return { shape: { id: s.id, name: one(s.name), fps: s.fps, frames: s.frameCount, curves: s.curves.map(({ id, index, color, rawPoints, fittedKind, ...c }) => c) } }; }
};

const POST = {
  async new(dir, b) {
    const into = folderOf(dir, b.folder), item = await newEffect({ from: b.from ?? null, name: b.name }, dir);
    let key = item.key, full = fileOfKey(key, dir);
    if (into.rel) { const to = path.join(into.full, path.basename(full)); try { moveFile(full, to); } catch (err) { fs.rmSync(full, { force: true }); throw err; } full = to; key = keyOf(relOf(dir, to)); }
    const text = `新建了特效「${one(item.name)}」`;
    return { key, name: one(item.name), text, undo: keepUndo(dir, { text, files: [{ rel: relOf(dir, full), before: null, after: textRev(fs.readFileSync(full, "utf8")) }] }) };
  },
  folder(dir, b) {
    const f = folderOf(dir, b.folder, false);
    if (!f.rel) throw fail(400, "文件夹要有名字");
    if (fs.existsSync(f.full)) throw fail(409, `已经有「${f.rel}」了`);
    fs.mkdirSync(f.full, { recursive: true });
    return { folder: f.rel, text: `新建了文件夹「${f.rel}」`, undo: null };
  },
  rename(dir, b) {
    const t = thing(dir, b), base = t.file ? baseOf(b.name) : one(b.name), to = path.join(path.dirname(t.full), t.file ? base + EXT : base), rel = relOf(dir, to), text = `${what(t)}改名叫「${one(b.name)}」`;
    // (a folder keeps its spaces, like one that is made new)
    if (!t.file) { if (!base || /[\\/]/.test(base)) throw fail(400, "文件夹的名字不对"); folderOf(dir, rel, false); moveFile(t.full, to); return { from: keyOf(t.rel), to: keyOf(rel), name: base, text, undo: keepUndo(dir, { text, moves: [{ from: t.rel, to: rel }] }) }; }
    const before = fs.readFileSync(t.full, "utf8"), file = JSON.parse(before), after = JSON.stringify({ ...file, name: one(b.name), meta: { ...(file.meta || {}), updatedAt: new Date().toISOString() } }, null, 2), moved = to !== t.full;
    allOrNothing(moved ? [{ from: t.full, to }] : [], [{ file: to, text: after }]);
    return { from: keyOf(t.rel), to: keyOf(rel), name: one(b.name), text, undo: keepUndo(dir, { text, ...(moved ? { moves: [{ from: t.rel, to: rel }] } : {}), files: [{ rel, before, after: textRev(after) }] }) };
  },
  move(dir, b) {
    const t = thing(dir, b), into = folderOf(dir, b.to), to = path.join(into.full, path.basename(t.full)), rel = relOf(dir, to), text = `把${what(t)}挪到了${into.rel ? `「${into.rel}」` : "最外面"}`;
    if (!t.file && (into.full === t.full || into.full.startsWith(t.full + path.sep))) throw fail(400, "文件夹不能挪进自己里面");
    if (to === t.full) throw fail(400, "它已经在那里了");
    moveFile(t.full, to);
    return { from: keyOf(t.rel), to: keyOf(rel), name: t.name, text, undo: keepUndo(dir, { text, moves: [{ from: t.rel, to: rel }] }) };
  },
  delete(dir, b) {
    const t = thing(dir, b), text = `把${what(t)}挪进了回收站`, { id, to } = intoBin(dir, t.rel);
    return { key: keyOf(t.rel), name: t.name, id, text, undo: keepUndo(dir, { text, moves: [{ from: t.rel, to: relOf(dir, to) }] }) };
  },
  restore(dir, b) {
    const q = one(b.id), it = GET.trash(dir, { all: true }).items.find(x => x.id === q || x.name === q);
    if (!it) throw fail(404, `回收站里没有「${q}」`);
    const box = path.join(dir, ".mcp-trash", it.id), from = path.join(box, path.basename(it.was));
    if (!fs.existsSync(from)) throw fail(404, "它已经不在回收站里了");
    const f = b.free ? freeRel(dir, it.was, !it.folder) : { rel: it.was }, name = f.other ? f.base : it.name, text = `从回收站拿回了「${it.name}」${f.other ? `，原来的名字已经有了，现在叫「${name}」` : ""}`;
    moveFile(from, path.join(dir, f.rel));
    if (f.other && !it.folder) { const full = path.join(dir, f.rel), file = readJson(full, null); if (file) fs.writeFileSync(full, JSON.stringify({ ...file, name }, null, 2), "utf8"); }
    // (the page's own button: the AI's list of changes is only what the AI did)
    if (b.free) { fs.rmSync(box, { recursive: true, force: true }); return { key: keyOf(f.rel), path: f.rel, name, text }; }
    return { key: keyOf(it.was), name: it.name, text, undo: keepUndo(dir, { text, moves: [{ from: relOf(dir, from), to: it.was }] }) };
  },
  empty(dir, b) {
    const root = path.join(dir, ".mcp-trash"), gone = [], stuck = [];
    for (const id of Array.isArray(b.ids) ? b.ids.map(String) : []) { if (!/^\d{10,16}$/.test(id) || !fs.existsSync(path.join(root, id))) continue; try { fs.rmSync(path.join(root, id), { recursive: true, maxRetries: 3, retryDelay: 60 }); gone.push(id); } catch { stuck.push(id); } }
    return { gone, stuck };
  },
  async export(dir, b) {
    const full = fileOfKey(b.key, dir), file = readJson(full, null), engines = [].concat(b.engines ?? b.engine ?? []).map(String);
    if (!file) throw fail(422, "这个特效的文件坏了");
    if (!engines.length || engines.some(e => !ENGINE_TARGETS.includes(e))) throw fail(400, `engines 是 ${ENGINE_TARGETS.join("、")} 里的`);
    const name = safeBaseName(one(b.name) || file.name || "vfx"), out = path.join(dir, "exports", name), o = { targets: engines, exportName: name };
    if (given(b.scale)) o.scale = num(b.scale, 1, 16, "scale");
    if (given(b.padding)) o.padding = num(b.padding, 0, 64, "padding");
    if (b.sound === false) o.audio = false;
    if (given(b.layers)) { if (!["auto", "merged", "split"].includes(b.layers)) throw fail(400, "layers 是 auto、merged 或 split"); o.layers = b.layers; }
    if (given(b.pixels_per_unit)) o.unity = { pixelsPerUnit: num(b.pixels_per_unit, 1, 1024, "pixels_per_unit") };
    if (given(b.godot_folder)) { if (!/^res:\/\/[\w\-./ 一-鿿]*$/.test(b.godot_folder) || b.godot_folder.includes("..")) throw fail(400, "godot_folder 要像 res://pixel_vfx"); o.godot = { resDir: b.godot_folder }; }
    for (const t of engines) fs.rmSync(path.join(out, t), { recursive: true, force: true });
    const r = await runEngineExport({ file, registry: await loadStudioRegistry(dir), options: o, outDir: out });
    return { name: one(file.name), folder: r.outDir, files: r.files.length, some: r.files.slice(0, 10), warnings: r.summary.warnings || [] };
  },
  /** as the page does it: the frames as they are, ffmpeg enlarges them */
  async mp4(dir, b, { encodeFramesToMp4 }) {
    if (!encodeFramesToMp4) throw fail(501, "这个版本还不能导出 MP4，重启一下工作台");
    const file = readJson(fileOfKey(b.key, dir), null), registry = await loadStudioRegistry(dir), size = given(b.size) ? Math.round(num(b.size, 256, 2048, "size")) : 1024;
    if (!file) throw fail(422, "这个特效的文件坏了");
    const { render: R, audio } = await renderAny(compileFile(file, registry), registry, { audio: b.sound !== false });
    const frames = R.frames.map(f => { const out = new Uint8ClampedArray(f.front.length); for (let i = 0; i < out.length; i += 4) { const a = f.front[i + 3] / 255, d = f.back ? f.back[i + 3] / 255 : 0, o = a + d * (1 - a); if (o > 0) { for (let c = 0; c < 3; c++) out[i + c] = (f.front[i + c] * a + (f.back ? f.back[i + c] : 0) * d * (1 - a)) / o; out[i + 3] = o * 255; } } return Buffer.from(encodePngRgba(R.width, R.height, process.platform === "darwin" ? out : overBlack(out))).toString("base64"); });
    let r;
    try { r = await encodeFramesToMp4({ frames, fps: R.fps, wavBase64: audio?.wetL?.length ? Buffer.from(encodeWavPcm16(audio.wetL, audio.wetR, SR)).toString("base64") : "", transparent: true, outSize: size, outWidth: R.width * size / Math.max(R.width, R.height), outHeight: R.height * size / Math.max(R.width, R.height) }); } catch (err) { throw fail(/ENOENT|ffmpeg/i.test(err.message) ? 424 : 500, /ENOENT|没有 ffmpeg/i.test(err.message) ? "这台电脑上没有 ffmpeg，导不了 MP4（别的导出不用它）" : `MP4 没做成：${err.message.slice(0, 300)}`); }
    const name = safeBaseName(file.name || "vfx"), out = path.join(dir, "exports", name), full = path.join(out, `${name}_${size}${r.alphaFallback ? "" : "_alpha"}.mp4`);
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(full, r.buf);
    return { name: one(file.name), file: full, frames: frames.length, transparent: !r.alphaFallback };
  },
  shape(dir, b) {
    const all = shapesOf(dir), old = given(b.id) ? all.find(x => x.id === b.id || one(x.name) === one(b.id)) : null;
    if (given(b.id) && !old) throw fail(404, `没有形状「${one(b.id)}」`);
    if (b.remove) { if (!old) throw fail(400, "要删哪个：id"); const text = `删掉了形状「${one(old.name)}」`; return { text, undo: saveShapes(dir, all.filter(x => x !== old), text) }; }
    const frames = Math.round(num(b.frames ?? old?.frameCount ?? 24, 4, 240, "frames")), name = one(b.name || old?.name);
    if (!name) throw fail(400, "形状要有名字");
    if (b.curves !== undefined && (!Array.isArray(b.curves) || !b.curves.length || b.curves.length > 12)) throw fail(400, "curves 是 1 到 12 条曲线");
    if (!old && !b.curves) throw fail(400, "curves 要写：1 到 12 条曲线");
    const next = { id: old?.id || `shape_${Date.now().toString(36)}`, name, fps: Math.round(num(b.fps ?? old?.fps ?? 24, 1, 60, "fps")), frameCount: frames, curves: b.curves ? b.curves.map((c, i) => cleanCurve(c, i, frames)) : old.curves, updatedAt: new Date().toISOString() }, text = old ? `改了形状「${name}」` : `存了形状「${name}」`;
    return { id: next.id, name, text, undo: saveShapes(dir, old ? all.map(x => (x === old ? next : x)) : [next, ...all], text) };
  }
};

/** → the answer, or null when there is no such address */
export async function handleFiles(method, name, body, projectsDir, tools = {}) {
  const t = method === "GET" ? GET : method === "POST" ? POST : {};
  try { return Object.hasOwn(t, name) ? await t[name](projectsDir, body || {}, tools) : null; } catch (err) { throw inUse(err); }
}
