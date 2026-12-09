/**
 * Local data for the pixel workbench (everything under pixel/data/, not in git):
 *   services.json        AI services (API keys live here — only on this computer)
 *   presets.local.json   my own presets
 *   raw/                 every picture an AI service returned (kept, they cost money)
 *   library/<id>/        asset.json + v1.png (+ v1_raw.xxx) ...
 *   exports/<name>/      engine exports
 *   trash/               deleted assets
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { textOf, aboutOf } from "./kept-files.mjs";

const ID_RE = /^[a-z0-9_-]{4,64}$/i;

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
}

function writeJson(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), "utf8");
  try { fs.renameSync(tmp, file); } catch { fs.copyFileSync(tmp, file); fs.rmSync(tmp, { force: true }); }
}

const newId = prefix => `${prefix}${new Date().toISOString().slice(0, 10).replace(/-/g, "")}_${crypto.randomBytes(4).toString("hex")}`;

export function createStore(dataDir) {
  const p = {
    services: path.join(dataDir, "services.json"),
    presets: path.join(dataDir, "presets.local.json"),
    styles: path.join(dataDir, "styles.local.json"),
    styleRefs: path.join(dataDir, "style-refs"),
    raw: path.join(dataDir, "raw"),
    library: path.join(dataDir, "library"),
    exports: path.join(dataDir, "exports"),
    trash: path.join(dataDir, "trash")
  };
  for (const d of [p.raw, p.library, p.exports, p.trash, p.styleRefs]) fs.mkdirSync(d, { recursive: true });

  // ─── services ───
  // a service he deleted: its key stays in memory until the program ends, never on the disk, so that 撤销 brings it back whole
  const deleted = new Map();
  const readServices = () => readJson(p.services, { services: [] }).services || [];
  const publicService = s => ({ ...s, apiKey: undefined, hasKey: Boolean(s.apiKey) });

  function saveServices(list) {
    const old = new Map(readServices().map(s => [s.id, s]));
    const out = [];
    for (const s of list || []) {
      const id = ID_RE.test(s.id || "") ? s.id : newId("svc_");
      const prev = old.get(id) || (deleted.has(id) && deleted.get(id).baseUrl === String(s.baseUrl || "").trim() ? deleted.get(id) : null) || (s.copyOf && old.get(s.copyOf)?.baseUrl === String(s.baseUrl || "").trim() ? old.get(s.copyOf) : null);
      const key = typeof s.apiKey === "string" && s.apiKey.trim() ? s.apiKey.trim() : prev?.apiKey || "";
      out.push({
        id,
        name: String(s.name || "未命名服务").slice(0, 80),
        baseUrl: String(s.baseUrl || "").trim(),
        format: ["openai-images", "openai-chat", "openai-responses"].includes(s.format) ? s.format : "openai-images",
        apiKey: key,
        models: Array.isArray(s.models) ? [...new Set(s.models.map(String).filter(Boolean))].slice(0, 200) : [],
        extra: s.extra && typeof s.extra === "object" && !Array.isArray(s.extra) ? s.extra : {}
      });
    }
    for (const [id, s] of old) if (!out.some(x => x.id === id)) deleted.set(id, s);
    for (const s of out) deleted.delete(s.id);
    writeJson(p.services, { services: out });
    return out.map(publicService);
  }

  // ─── presets ───
  const readLocalPresets = () => readJson(p.presets, { kinds: [] });
  const saveLocalPresets = obj => writeJson(p.presets, { kinds: Array.isArray(obj?.kinds) ? obj.kinds.slice(0, 200) : [] });

  // ─── my styles ───
  const readLocalStyles = () => readJson(p.styles, { styles: [] }).styles || [];
  const saveLocalStyles = list => writeJson(p.styles, { styles: Array.isArray(list) ? list.slice(0, 200) : [] });
  function saveStyleRef(dir, buf) {
    const name = `${newId("s")}.png`;
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, name), buf);
    return name;
  }

  // ─── raw pictures ───
  function saveRaw(buf, ext) {
    const name = `${newId("r")}.${ext}`;
    fs.writeFileSync(path.join(p.raw, name), buf);
    return name;
  }
  const rawPath = name => (/^[a-z0-9_]+\.(png|jpg|webp|gif)$/i.test(name || "") ? path.join(p.raw, name) : null);

  // ─── library ───
  const assetDir = id => (ID_RE.test(id || "") ? path.join(p.library, id) : null);
  const readAsset = id => { const d = assetDir(id), t = d && textOf(path.join(d, "asset.json")); try { return t ? JSON.parse(t) : null; } catch { return null; } };

  /** who is there, the latest first: only what is needed to find one ({ id, name, kind, updatedAt, grip }: not to be changed). Reading all of everything takes long in a big library */
  const short = t => { try { const { id, name, kind, updatedAt, grip } = JSON.parse(t); return id ? { id, name, kind, updatedAt, grip: Boolean(grip) } : null; } catch { return null; } };
  const names = () => fs.readdirSync(p.library).map(id => (ID_RE.test(id) ? aboutOf(path.join(p.library, id, "asset.json"), "short", short) : null)).filter(Boolean).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));

  function listAssets(q = "") {
    const words = String(q).toLowerCase().split(/\s+/).filter(Boolean);
    const out = [];
    for (const id of fs.readdirSync(p.library)) {
      const a = readAsset(id);
      if (!a) continue;
      const hay = `${a.name} ${(a.tags || []).join(" ")} ${a.kind} ${a.prompt || ""}`.toLowerCase();
      if (words.every(w => hay.includes(w))) out.push(a);
    }
    return out.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  }

  function addVersionFiles(dir, v, pngBuf, rawName) {
    fs.writeFileSync(path.join(dir, `v${v}.png`), pngBuf);
    let raw = null;
    const rp = rawPath(rawName);
    if (rp && fs.existsSync(rp)) {
      raw = `v${v}_raw${path.extname(rp)}`;
      fs.copyFileSync(rp, path.join(dir, raw));
    }
    return raw;
  }

  function createAsset(meta, pngBuf, rawName, { w, h }) {
    const id = newId("a");
    const dir = path.join(p.library, id);
    fs.mkdirSync(dir, { recursive: true });
    const now = new Date().toISOString();
    const raw = addVersionFiles(dir, 1, pngBuf, rawName);
    const a = {
      id,
      name: String(meta.name || "未命名").slice(0, 120),
      tags: (meta.tags || []).map(String).slice(0, 30),
      kind: String(meta.kind || ""),
      pivot: meta.pivot === "bottom" ? "bottom" : "center",
      prompt: String(meta.prompt || ""),
      finalPrompt: String(meta.finalPrompt || ""),
      source: meta.source || null,
      createdAt: now, updatedAt: now,
      current: 1,
      versions: [{ v: 1, file: "v1.png", raw, w, h, params: meta.params || null, palette: meta.palette || [], note: String(meta.note || ""), createdAt: now }]
    };
    writeJson(path.join(dir, "asset.json"), a);
    return a;
  }

  function addVersion(id, pngBuf, rawName, { w, h, params, palette, note }) {
    const a = readAsset(id);
    if (!a) return null;
    const dir = assetDir(id);
    const v = Math.max(0, a.lastV || 0, ...a.versions.map(x => x.v)) + 1;   // (lastV: one that was deleted)
    const raw = addVersionFiles(dir, v, pngBuf, rawName) || a.versions.find(x => x.v === a.current)?.raw || null;
    const now = new Date().toISOString();
    a.versions.push({ v, file: `v${v}.png`, raw, w, h, params: params || null, palette: palette || [], note: String(note || ""), createdAt: now });
    a.current = v;
    a.updatedAt = now;
    writeJson(path.join(dir, "asset.json"), a);
    return a;
  }

  function updateAsset(id, patch) {
    const a = readAsset(id);
    if (!a) return null;
    if (typeof patch.name === "string" && patch.name.trim()) a.name = patch.name.trim().slice(0, 120);
    if (Array.isArray(patch.tags)) a.tags = patch.tags.map(String).filter(Boolean).slice(0, 30);
    if (patch.pivot === "bottom" || patch.pivot === "center") a.pivot = patch.pivot;
    if (typeof patch.kind === "string" && /^[A-Za-z0-9_-]{0,60}$/.test(patch.kind)) a.kind = patch.kind;
    if (Number.isInteger(patch.current) && a.versions.some(v => v.v === patch.current)) a.current = patch.current;
    // weapon pictures: grip = the point the hand holds, in picture pixels (null clears it)
    if (patch.grip === null) delete a.grip;
    else if (patch.grip && typeof patch.grip === "object" && Number.isFinite(Number(patch.grip.x)) && Number.isFinite(Number(patch.grip.y))) {
      const g = v => Math.round(Math.max(0, Math.min(4096, Number(v))) * 100) / 100;
      a.grip = { x: g(patch.grip.x), y: g(patch.grip.y) };
    }
    // where the weapon points in its own picture (degrees, clockwise, y down); null clears it
    if (patch.aim === null) delete a.aim;
    else if (patch.aim !== undefined && Number.isFinite(Number(patch.aim))) a.aim = Math.round(((Number(patch.aim) % 360 + 540) % 360 - 180) * 100) / 100;
    a.updatedAt = new Date().toISOString();
    writeJson(path.join(assetDir(id), "asset.json"), a);
    return a;
  }

  function deleteAsset(id) {
    const d = assetDir(id);
    if (!d || !fs.existsSync(d)) return false;
    fs.renameSync(d, path.join(p.trash, `${id}_${Date.now()}`));
    return true;
  }

  return {
    paths: p,
    readServices, saveServices, publicService,
    readLocalPresets, saveLocalPresets,
    readLocalStyles, saveLocalStyles, saveStyleRef,
    saveRaw, rawPath,
    newAssetId: () => newId("a"), assetDir, readAsset, names, listAssets, createAsset, addVersion, updateAsset, deleteAsset
  };
}
