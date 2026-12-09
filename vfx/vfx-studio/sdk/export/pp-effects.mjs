/**
 * The effects of this workbench for the pixel workbench (PixelPipeline addition): the list, one effect as a strip of cells, its sound, a copy to change.
 * Contract: docs/动画特效-接口约定.md. Only pp-routes.mjs uses it. AI-made assets are loaded and run in THIS process only; the pixel workbench gets pictures.
 *
 * key: "tpl:<template>" or "file:<path inside projects/>". Nothing else is ever opened.
 * v:   fingerprint of everything that changes the picture or the sound: what the file compiles to, the palettes and AI assets it uses.
 *      The name and where its nodes stand on the desk don't count.
 */
import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createRegistry } from "../assets/registry.js";
import { renderClip, resolveLayerPalette } from "../core/pipeline.js";
import { encodePngRgba } from "../core/media-encode.js";
import { createVfxFile, validateVfxFile, dropRemovedMcParts } from "../core/vfx-file.js";
import { compileVfxFile as compileFile } from "../core/vfx-file.js";
import { encodeTrimmedWav } from "./node-export.mjs";
import { safeBaseName } from "./engine-export.js";
import { buildClip } from "./pp-clip.js";
import { studioRegistry, modulesOf, renderAny } from "../../ai/pp-sandbox/studio.mjs";
import { formOf, fileOf, effectGuide } from "../../ai/pp-effect-form.mjs";
import { measureLook, lookIssues, rgbaToClass } from "../../ai/sandbox-worker.mjs";

/** goes up when the same file gives other cells (pp-clip.js, the renderer) */
const CLIP_V = 1;
const SDK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), TEMPLATES = path.join(SDK, "templates");
const EXT = ".vfx.json";
const fail = (status, message, more = {}) => Object.assign(new Error(message), { status, more });
const sha = s => createHash("sha1").update(s).digest("hex").slice(0, 16);

function inside(parent, child) {
  const rel = path.relative(parent, child);
  return Boolean(rel) && !rel.startsWith("..") && !path.isAbsolute(rel);
}

/** key → its file on disk. Throws when it points anywhere else than into the templates / projects folder */
export function fileOfKey(key, projectsDir) {
  const bad = () => fail(400, "特效的名字不对");
  const m = /^(tpl|file):(.+)$/s.exec(typeof key === "string" && key.length < 400 ? key : "");
  if (!m) throw bad();
  const root = m[1] === "tpl" ? TEMPLATES : projectsDir;
  if (m[1] === "tpl" ? !/^[A-Za-z0-9_-]+$/.test(m[2]) : !m[2].endsWith(EXT)) throw bad();
  const parts = (m[1] === "tpl" ? m[2] + EXT : m[2]).split("/");
  // (no "..", no hidden folder such as .generated, nothing Windows reads as a drive, a stream or another separator)
  if (parts.some(p => !p || p.startsWith(".") || /[\\:*?"<>|\u0000-\u001f]/.test(p))) throw bad();
  const full = path.join(root, ...parts);
  if (!inside(root, full)) throw bad();
  let real;
  try { if (!fs.statSync(full).isFile()) throw 0; real = fs.realpathSync(full); } catch { throw fail(404, `找不到特效「${parts.at(-1).slice(0, -EXT.length)}」`, { gone: true }); }
  if (!inside(fs.realpathSync(root), real)) throw bad();
  return full;
}

// ─── palettes and AI assets ────────────────────────────────────────────────────

const readJson = (file, or) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return or; } };

/** → { registry, finger(type, id): "" for built-in assets, v }: the workbench's assets, his palettes and the AI-made ones */
async function studio(projectsDir) {
  const registry = await studioRegistry(projectsDir), palettes = readJson(path.join(projectsDir, ".catalog.json"), {})?.customPalettes, prints = new Map();
  for (const p of Array.isArray(palettes) ? palettes : []) if (p?.id) prints.set(`palette|${p.id}`, sha(JSON.stringify(p.colors || p.palette || null)));
  for (const m of modulesOf(registry)) if (!m.error) prints.set(`${m.type}|${m.as}`, sha(m.source));
  return { registry, finger: (type, id) => prints.get(`${type}|${id}`) || "", v: sha(JSON.stringify([...prints])) };
}

// ─── one effect ────────────────────────────────────────────────────────────────

const LAYER_IDS = { texture: "textureId", palette: "paletteId", element: "elementId", body: "bodyId" };

function fingerprint(file, project, S) {
  const used = new Set();
  const use = (type, id) => { if (id) used.add(`${type}|${id}|${S.finger(type, id)}${S.registry.get(type, id) ? "" : "|gone"}`); };
  for (const l of project.layers) {
    for (const [type, k] of Object.entries(LAYER_IDS)) use(type, l[k]);
    use("palette", l.elementPaletteId);
    for (const t of l.traits || []) { use("trait", t.traitId); use("element", t.elementId); use("palette", t.paletteId); }
    used.add(`rgb|${JSON.stringify(resolveLayerPalette(l, S.registry))}`);
  }
  return sha(JSON.stringify([CLIP_V, project.stage, project.clip, project.layers, file.playback?.mode, file.anchor?.type, file.stage?.triggerFrame, [...used].sort()]));
}

const parsed = new Map();   // file path → { stamp, file }: what was read last
function readEffect(full) {
  const st = fs.statSync(full), stamp = `${st.mtimeMs}|${st.size}`, had = parsed.get(full);
  if (had?.stamp === stamp) return had;
  let file;
  try { file = JSON.parse(fs.readFileSync(full, "utf8")); } catch { throw fail(422, `「${path.basename(full, EXT)}」这个特效的文件坏了，读不出来`); }
  dropRemovedMcParts(file);
  const now = { stamp, file, item: null, itemV: "" };
  parsed.set(full, now);
  return now;
}

function itemOf(key, full, S) {
  const e = readEffect(full);
  if (e.item && e.itemV === S.v) return e.item;
  const f = e.file, project = compileFile(f, S.registry);
  e.itemV = S.v;
  return (e.item = {
    key, name: String(f.name || path.basename(full, EXT)), group: key.startsWith("tpl:") ? "template" : "mine",
    category: f.category || "", subtype: f.subtype || "", elements: Array.isArray(f.elements) ? f.elements : [], anchor: f.anchor?.type || "weapon",
    mode: f.playback?.mode === "loop" ? "loop" : "oneshot", travel: f.playback?.mode === "travel",
    frames: project.clip.frameCount, fps: project.clip.fps, empty: !project.layers.length, v: fingerprint(f, project, S)
  });
}

/** every effect there is: the built-in ones, then his. A broken file is listed with `error` instead of hiding the others */
export async function listEffects(projectsDir) {
  const S = await studio(projectsDir), out = [], seen = new Set();
  const add = (key, full) => {
    seen.add(full);
    try { out.push(itemOf(key, full, S)); } catch (err) { out.push({ key, name: path.basename(full, EXT), group: key.startsWith("tpl:") ? "template" : "mine", category: "", subtype: "", elements: [], anchor: "weapon", mode: "oneshot", travel: false, frames: 0, fps: 24, empty: true, v: "", error: err.status ? err.message : "这个特效打不开" }); }
  };
  const walk = (dir, rel, key) => {
    let list;
    try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of list.sort((a, b) => a.name.localeCompare(b.name, "zh-CN"))) {
      if (e.name.startsWith(".")) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full, `${rel}${e.name}/`, key);
      else if (e.isFile() && e.name.endsWith(EXT)) add(key(rel + e.name), full);
    }
  };
  walk(TEMPLATES, "", f => `tpl:${f.slice(0, -EXT.length)}`);
  walk(projectsDir, "", f => `file:${f}`);
  for (const k of parsed.keys()) if (!seen.has(k)) parsed.delete(k);
  return out;
}

// ─── pictures and sound, each made once ────────────────────────────────────────

const made = new Map();   // "clip|v", "wav|v" → what was made, the oldest goes first
function remember(key, value) {
  made.delete(key);
  made.set(key, value);
  if (made.size > 400) made.delete(made.keys().next().value);
  return value;
}

async function rendered(file, S, { audio = false } = {}) {
  const project = compileFile(file, S.registry);
  if (!project.layers.length) throw fail(422, `「${file.name || "这个特效"}」里还没有画面`);
  try { return { project, ...await renderAny(project, S.registry, { audio }) }; } catch (err) { console.error(err.message); throw fail(422, `「${file.name || "这个特效"}」画不出来：${err.message}`); }
}

const png = (w, h, rgba) => `data:image/png;base64,${encodePngRgba(w, h, rgba).toString("base64")}`;

export async function effectClip(key, projectsDir) {
  const full = fileOfKey(key, projectsDir), S = await studio(projectsDir), item = itemOf(key, full, S), { file } = readEffect(full), id = `clip|${item.v}`;
  let c = made.get(id);
  if (!c) {
    const r = await rendered(file, S), b = buildClip({ file, ...r });
    if (!b) throw fail(422, `「${item.name}」从头到尾都是空的，没有画面`);
    c = { ...b, front: png(b.w * b.count, b.h, b.front), back: b.back && png(b.w * b.count, b.h, b.back) };
  }
  remember(id, c);
  return { key, v: item.v, name: item.name, ...c };
}

/** wav (Buffer), cut like the pictures; null = it makes no sound */
export async function effectSound(key, projectsDir) {
  const full = fileOfKey(key, projectsDir), S = await studio(projectsDir), { v } = itemOf(key, full, S), { file } = readEffect(full), id = `wav|${v}`;
  if (made.has(id)) return { v, wav: remember(id, made.get(id)) };
  const { project, render, audio: a } = await rendered(file, S, { audio: true }), b = buildClip({ file, project, render });
  let wav = null;
  try { if (a && [a.wetL, a.wetR].some(ch => ch.some(x => Math.abs(x) > 1e-4))) wav = encodeTrimmedWav(a, b?.trimStartSec || 0); } catch { /* silent, like the export */ }
  return { v, wav: remember(id, wav) };
}

/** a new effect of his: a copy of `from`, or an empty start. Never over something that is there: 月牙挥砍 → 月牙挥砍 2 → … */
export async function newEffect({ from = null, name = "" } = {}, projectsDir) {
  const src = from === null || from === undefined ? null : structuredClone(readEffect(fileOfKey(from, projectsDir)).file);
  const wanted = String(name || src?.name || "新特效").replace(/[\u0000-\u001f]+/g, " ").trim().slice(0, 60) || "新特效", now = new Date().toISOString();
  for (let n = 1; n < 1000; n++) {
    const title = n === 1 ? wanted : `${wanted} ${n}`, base = safeBaseName(title).replace(/^\.+/, "") || "特效", full = path.join(projectsDir, base + EXT);
    if (!inside(projectsDir, full)) throw fail(400, "特效的名字不对");
    const file = src ? { ...src, id: randomUUID().slice(0, 8), name: title, meta: { ...(src.meta || {}), source: "user", createdAt: now, updatedAt: now } } : createVfxFile("curve", { name: title });
    const check = validateVfxFile(file);
    if (!check.ok) throw fail(422, `这个特效复制不了：${check.errors[0]}`);
    fs.mkdirSync(projectsDir, { recursive: true });
    try { fs.writeFileSync(full, JSON.stringify(file, null, 2), { encoding: "utf8", flag: "wx" }); } catch (err) { if (err.code === "EEXIST") continue; throw err; }
    return itemOf(`file:${base}${EXT}`, full, await studio(projectsDir));
  }
  throw fail(409, "同名的特效太多了，换个名字");
}

// ─── written by another AI (MCP) ───────────────────────────────────────────────
// It sends the short form (ai/pp-effect-form.mjs): known fields, numbers in their limits, assets that exist here. A file is made from that, never taken over from
// outside, so nothing can come in with it: no path, no code, no asset that isn't there.

export const textRev = text => sha(text);
const revOf = full => sha(fs.readFileSync(full)), EXAMPLES = ["attack_crescent", "projectile_fireball", "status_burn_aura", "impact_hit_burst"];

let measured = null;
/** the built-in bodies: so many frames after its start each one is strongest, and how big it is then */
function bodySizes() {
  if (measured) return measured;
  measured = new Map();
  const R = createRegistry([], []);
  for (const b of R.list("body")) try {
    const file = { name: "x", playback: { mode: "oneshot", frames: 4, fps: 24 }, anchor: { type: "target" }, graph: { nodes: [{ id: "b", type: "body", data: { assetId: b.id, frameStart: 0 } }], wires: [] } }, r = renderClip(compileFile(file, R), R), W = r.width, box = f => { let x0 = W, y0 = r.height, x1 = -1, y1 = -1, n = 0; for (let y = 0; y < r.height; y++) for (let x = 0; x < W; x++) { const p = (y * W + x) * 4; if (f.front[p + 3] || f.back[p + 3]) { n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } } return { n, w: Math.max(0, x1 - x0 + 1), h: Math.max(0, y1 - y0 + 1) }; };
    const all = r.frames.map(box), most = Math.max(...all.map(q => q.n)), after = all.findIndex(q => q.n >= 0.9 * most);
    if (most) measured.set(b.id, { after, w: all[after].w, h: all[after].h });
  } catch (err) { console.error(`${b.id}: ${err.message}`); }
  return measured;
}

export async function guide(projectsDir) {
  const S = await studio(projectsDir);
  return { text: effectGuide(S.registry, EXAMPLES.map(t => formOf(readEffect(path.join(TEMPLATES, t + EXT)).file)), bodySizes()) };
}

/** an effect in the short form; rev: to change it later only as it was read */
export function effectForm(key, projectsDir) {
  const full = fileOfKey(key, projectsDir), { file } = readEffect(full);
  return { key, name: file.name, own: key.startsWith("file:"), rev: revOf(full), form: formOf(file) };
}

function original(change, projectsDir) {
  if (!change) return null;
  return structuredClone(readEffect(fileOfKey(change, projectsDir)).file);
}

/** drawn, not saved: → the clip (as GET /api/pp/clip), problems of the form, hints about the looks. change: the effect this is a new version of */
export async function tryForm({ form, change = null } = {}, projectsDir) {
  const S = await studio(projectsDir), { file, problems } = fileOf(form, S.registry, { original: original(change, projectsDir), sizes: bodySizes() });
  if (!file) throw fail(422, problems.join("; "), { problems });
  const r = await rendered(file, S), b = buildClip({ file, ...r });
  if (!b) throw fail(422, "Nothing is drawn: all frames are empty. Check the frames (frameStart, frameEnd) and the places on the 128 x 128 canvas", { problems });
  const frames = r.render.frames.map(f => { const out = new Uint8ClampedArray(f.front.length); for (let p = 0; p < out.length; p += 4) out.set((f.front[p + 3] ? f.front : f.back).subarray(p, p + 4), p); return rgbaToClass(out); });
  return { ...b, name: file.name, form: formOf(file), problems, hints: lookIssues(measureLook(frames, r.render.width, r.render.height), undefined, "the effect"), front: png(b.w * b.count, b.h, b.front), back: b.back && png(b.w * b.count, b.h, b.back), frames: r.project.clip.frameCount };
}

const IN_USE = new Set(["EPERM", "EBUSY", "EACCES"]);
/** an error of the file system → one he can read */
export const inUse = err => (err.status || !IN_USE.has(err.code) ? err : fail(423, "文件正被别的程序占着，什么都没改，等一下再试"));
/** renames a file or folder, never over another one. Windows: a virus scanner holds new files for a moment, so it tries again for a while */
export function moveFile(from, to) {
  // (大小写 only: on Windows the new name "is there" already, it is the same file)
  if (fs.existsSync(to) && !(from !== to && from.toLowerCase() === to.toLowerCase() && fs.statSync(from).ino === fs.statSync(to).ino)) throw fail(409, "那里已经有一个同名的了");
  fs.mkdirSync(path.dirname(to), { recursive: true });
  for (let i = 0; ; i++) try { fs.renameSync(from, to); return; } catch (err) { if (!IN_USE.has(err.code) || i >= 5) throw inUse(err); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60); }
}
/** moves: [{ from, to }], then writes: [{ file, text | null = delete }]: all of it or nothing */
export function allOrNothing(moves, writes) {
  const back = [];
  try {
    for (const m of moves) { moveFile(m.from, m.to); back.push(() => moveFile(m.to, m.from)); }
    for (const w of writes) { const was = fs.existsSync(w.file) ? fs.readFileSync(w.file) : null; back.push(() => { if (was === null) fs.rmSync(w.file, { force: true }); else if (!fs.existsSync(w.file) || !fs.readFileSync(w.file).equals(was)) fs.writeFileSync(w.file, was); }); if (w.text === null) fs.rmSync(w.file); else fs.writeFileSync(w.file, w.text, "utf8"); }
  } catch (err) { for (const f of back.reverse()) try { f(); } catch (e) { console.error(e); } throw inUse(err); }
}

const undoAt = projectsDir => path.join(projectsDir, ".mcp-undo"), numbers = dir => { try { return fs.readdirSync(dir).filter(f => /^\d+\.json$/.test(f)).map(f => parseInt(f, 10)).sort((a, b) => a - b); } catch { return []; } };
/** e: { text, key, before, after } one effect, or { text, files: [{ rel, before: text | null, after: textRev }], moves: [{ from, to }] } (pp-files.mjs; rel: where it is now) */
export function keepUndo(projectsDir, e) {
  const dir = undoAt(projectsDir), n = (numbers(dir).at(-1) || 0) + 1;
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${n}.json`), JSON.stringify({ n, at: new Date().toISOString(), ...e }));
  for (const k of numbers(dir).slice(0, -20)) fs.rmSync(path.join(dir, `${k}.json`), { force: true });
  return n;
}

/** replace: { key, rev } = over his own effect, only as it was when it was read; else a new file, never over another one */
export async function saveForm({ form, change = null, replace = null } = {}, projectsDir) {
  const S = await studio(projectsDir), target = replace ? fileOfKey(replace.key, projectsDir) : null;
  if (replace && !replace.key.startsWith("file:")) throw fail(403, "自带的特效不能改，存成新的（不要 replace）");
  if (replace && revOf(target) !== replace.rev) throw fail(409, "这个特效在你读了以后又改过", { changed: true });
  const { file, problems } = fileOf(form, S.registry, { original: original(replace?.key || change, projectsDir), sizes: bodySizes() }), now = new Date().toISOString();
  if (!file) throw fail(422, problems.join("; "), { problems });
  await rendered(file, S);   // (what can't be drawn isn't saved)
  if (replace) {
    const before = fs.readFileSync(target, "utf8"), out = { ...file, meta: { ...(file.meta || {}), updatedAt: now } };
    fs.writeFileSync(target, JSON.stringify(out, null, 2), "utf8");
    const item = itemOf(replace.key, target, await studio(projectsDir));
    return { item, rev: revOf(target), problems, undo: keepUndo(projectsDir, { key: replace.key, before, after: revOf(target), text: `改了特效「${item.name}」` }) };
  }
  const wanted = file.name;
  for (let n = 1; n < 1000; n++) {
    const name = n === 1 ? wanted : `${wanted} ${n}`, base = safeBaseName(name).replace(/^\.+/, "") || "特效", full = path.join(projectsDir, base + EXT);
    if (!inside(projectsDir, full)) throw fail(400, "特效的名字不对");
    const out = { ...file, id: randomUUID().slice(0, 8), name, meta: { source: "user", prompt: null, createdAt: now, updatedAt: now } }, ok = validateVfxFile(out, S.registry);
    if (!ok.ok) throw fail(422, `这个特效存不了：${ok.errors[0]}`);
    fs.mkdirSync(projectsDir, { recursive: true });
    try { fs.writeFileSync(full, JSON.stringify(out, null, 2), { encoding: "utf8", flag: "wx" }); } catch (err) { if (err.code === "EEXIST") continue; throw err; }
    const key = `file:${base}${EXT}`, item = itemOf(key, full, await studio(projectsDir));
    return { item, rev: revOf(full), problems, undo: keepUndo(projectsDir, { key, before: null, after: revOf(full), text: `存了一个新特效「${name}」` }) };
  }
  throw fail(409, "同名的特效太多了，换个名字");
}

/** the last change of saveForm that can be taken back: { n, at, text } or null */
export const lastUndo = projectsDir => { const dir = undoAt(projectsDir), n = numbers(dir).at(-1); if (!n) return null; const e = readJson(path.join(dir, `${n}.json`), null); return e && { n: e.n, at: e.at, text: e.text, moves: e.moves || [], changed: e.files ? e.files.map(f => f.rel) : e.key ? [e.key.replace(/^file:/, "")] : [] }; };
export function undoForm({ undo } = {}, projectsDir) {
  const dir = undoAt(projectsDir), file = path.join(dir, `${Number(undo)}.json`), e = Number.isInteger(undo) ? readJson(file, null) : null;
  if (!e) throw fail(404, "这次改动已经撤回过，或者太久了，撤不了");
  if (e.files || e.moves) {
    const at = rel => path.join(projectsDir, rel), files = e.files || [], moves = e.moves || [];
    const there = m => fs.existsSync(at(m.from)) && m.from.toLowerCase() !== m.to.toLowerCase();
    let changed;
    try { changed = files.some(f => !fs.existsSync(at(f.rel)) || revOf(at(f.rel)) !== f.after) || moves.some(m => !fs.existsSync(at(m.to)) || there(m)); } catch (err) { throw inUse(err); }
    if (changed) throw fail(409, "后来又改过，不能直接撤回，会丢掉后来的改动", { changed: true });
    const undone = [...moves].reverse(), was = rel => undone.reduce((r, m) => (r === m.to ? m.from : r.startsWith(`${m.to}/`) ? m.from + r.slice(m.to.length) : r), rel);
    allOrNothing(undone.map(m => ({ from: at(m.to), to: at(m.from) })), files.map(f => ({ file: at(was(f.rel)), text: f.before })));
    fs.rmSync(file, { force: true });
    return { text: `撤回了：${e.text}`, at: e.at };
  }
  const full = fileOfKey(e.key, projectsDir);
  if (revOf(full) !== e.after) throw fail(409, "这个特效后来又改过，不能直接撤回，会丢掉后来的改动", { changed: true });
  if (e.before === null) fs.rmSync(full); else fs.writeFileSync(full, e.before, "utf8");
  fs.rmSync(file, { force: true });
  return { text: `撤回了：${e.text}`, at: e.at };
}
