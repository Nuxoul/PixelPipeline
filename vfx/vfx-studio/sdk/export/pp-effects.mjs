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
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRegistry } from "../assets/registry.js";
import { renderClip, resolveLayerPalette } from "../core/pipeline.js";
import { encodePngRgba } from "../core/media-encode.js";
import { createVfxFile, validateVfxFile, dropRemovedMcParts } from "../core/vfx-file.js";
import { bakeClipAudio } from "../audio/clip-audio.js";
import { compileFile } from "../../app/graph-state.js";
import { encodeTrimmedWav } from "./node-export.mjs";
import { safeBaseName } from "./engine-export.js";
import { buildClip } from "./pp-clip.js";

/** goes up when the same file gives other cells (pp-clip.js, the renderer) */
const CLIP_V = 1;
const SDK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), CORE = path.join(SDK, "core"), TEMPLATES = path.join(SDK, "templates");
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

const modules = new Map();   // sha of the source → module
/** an AI-made asset. It is saved the way the browser loads it (imports from /sdk/core/…), here those are files */
async function loadAsset(source) {
  const id = sha(source);
  if (!modules.has(id)) {
    const base = pathToFileURL(CORE + path.sep).href, code = source.replace(/(from\s+["'])\/sdk\/core\/([A-Za-z0-9_-]+\.js)(["'])/g, (_, a, f, b) => a + base + f + b);
    modules.set(id, await import(`data:text/javascript;base64,${Buffer.from(code, "utf8").toString("base64")}`).catch(() => null));
    if (modules.size > 300) modules.delete(modules.keys().next().value);
  }
  return modules.get(id);
}

const readJson = (file, or) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return or; } };

/** → { registry, finger(type, id): "" for built-in assets, v }: the workbench's assets, his palettes and the AI-made ones */
async function studio(projectsDir) {
  const palettes = readJson(path.join(projectsDir, ".catalog.json"), {})?.customPalettes, mine = Array.isArray(palettes) ? palettes : [];
  const gen = path.join(projectsDir, ".generated"), list = readJson(path.join(gen, "manifest.json"), {})?.assets, extra = [], prints = new Map();
  for (const p of mine) if (p?.id) prints.set(`palette|${p.id}`, sha(JSON.stringify(p.colors || p.palette || null)));
  for (const a of Array.isArray(list) ? list : []) {
    if (!/^[a-z0-9_-]+$/i.test(a?.kind || "") || !/^[a-z0-9_-]+$/i.test(a?.id || "")) continue;
    let source;
    try { source = fs.readFileSync(path.join(gen, a.kind, `${a.id}.js`), "utf8"); } catch { continue; }
    const asset = (await loadAsset(source))?.default;
    if (!asset || typeof asset !== "object") continue;
    const e = { ...asset, type: asset.type || a.kind, id: asset.id || a.id };
    extra.push(e);
    prints.set(`${e.type}|${e.id}`, sha(source));
  }
  return { registry: createRegistry(mine, extra), finger: (type, id) => prints.get(`${type}|${id}`) || "", v: sha(JSON.stringify([...prints])) };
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

function rendered(file, S) {
  const project = compileFile(file, S.registry);
  if (!project.layers.length) throw fail(422, `「${file.name || "这个特效"}」里还没有画面`);
  try { return { project, render: renderClip(project, S.registry) }; } catch (err) { console.error(err); throw fail(422, `「${file.name || "这个特效"}」画不出来：${err.message}`); }
}

const png = (w, h, rgba) => `data:image/png;base64,${encodePngRgba(w, h, rgba).toString("base64")}`;

export async function effectClip(key, projectsDir) {
  const full = fileOfKey(key, projectsDir), S = await studio(projectsDir), item = itemOf(key, full, S), { file } = readEffect(full), id = `clip|${item.v}`;
  let c = made.get(id);
  if (!c) {
    const r = rendered(file, S), b = buildClip({ file, ...r });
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
  const { project, render } = rendered(file, S), b = buildClip({ file, project, render });
  let wav = null;
  try { const a = bakeClipAudio(render, project, S.registry); if (a && [a.wetL, a.wetR].some(ch => ch.some(x => Math.abs(x) > 1e-4))) wav = encodeTrimmedWav(a, b?.trimStartSec || 0); } catch { /* silent, like the export */ }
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
