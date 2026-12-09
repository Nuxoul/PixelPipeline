/**
 * PixelPipeline: everything that is done with files and lists in this page. Nothing is written over, nothing is gone at once: what is deleted is in the bin, every change has 撤销.
 * The actions of upstream's store with the same names are replaced by these (at the end), so that every button of the page does the same. The server's side: pp-files.mjs, pp-lists.mjs.
 *   flush(match)          saves what isn't saved yet, now → true when all of it is on the disk (tabs of which the path matches)
 *   newEffect({ preset | template | card }, folder), newFolder, renameEntry, copyEntries, moveEntries, removeEntries, importFiles
 *   L.palette / shape / asset / card   { rename, copy, remove }: the other lists        useCard(card)   a card into the open effect
 *   usePick               what is picked in the list of files, what is being renamed, which folders are open
 */
import { create } from "zustand";
import { createVfxFile, dropRemovedMcParts, migrateFromVfxGraph, VFX_FILE_FORMAT } from "@sdk/core/vfx-file.js";
import { DEFAULT_TRANSFORM } from "@sdk/core/transform.js";
import { findSmartNodePosition } from "@ui/utils/node-layout.js";
import { getHostBridge } from "@ui/bridge/index";
import { useStudioStore } from "@ui/store/studio-store";
import { ask, done, inTurn, oops, whyOf } from "@ui/pp/files-ask";
import { say } from "@ui/pp/texts-files";
import type { OpenTab, VfxFile } from "@ui/types/studio";
import type { FsEntry } from "@host/bridge-types";

const EXT = ".vfx.json", st = () => useStudioStore.getState(), set = useStudioStore.setState;
export const isFile = (p: string) => p.endsWith(EXT), parentOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : ""), join = (f: string, n: string) => (f ? `${f}/${n}` : n), inside = (p: string, root: string) => p === root || p.startsWith(`${root}/`);
export const baseOf = (p: string) => p.slice(p.lastIndexOf("/") + 1).replace(/\.vfx\.json$/, "");
/** a name that a file can have on Windows too */
const fileName = (s: string) => { const n = s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").replace(/^[.\s]+|[.\s]+$/g, "").slice(0, 60); if (!n || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(n)) throw new Error(say("badName")); return n; };
const uid = (p = "") => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

export async function call(method: string, url: string, body?: unknown): Promise<any> {
  const r = await fetch(url, { method, headers: body === undefined ? {} : { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(60000) }), d = await r.json().catch(() => ({}));
  if (!r.ok || d.ok === false) throw new Error(d.error || `HTTP ${r.status}`);
  return d;
}
const lists = (name: string, body?: unknown) => call(body === undefined ? "GET" : "POST", `/api/pp/lists/${name}`, body);

// ─── the list of files ─────────────────────────────────────────────────────────

const OPEN = "pp.vfx.folders";
const shut = (): string[] => { try { return JSON.parse(localStorage.getItem(OPEN) || "[]"); } catch { return []; } };
/** shut: the folders he closed (the others are open) */
export const usePick = create<{ picked: string[]; last: string | null; naming: string | null; shut: string[] }>(() => ({ picked: [], last: null, naming: null, shut: shut() }));
export const pick = (paths: string[], last: string | null = paths.at(-1) ?? null) => usePick.setState({ picked: paths, last });
export function foldFolder(p: string, close: boolean) { const next = [...usePick.getState().shut.filter(x => x !== p), ...(close ? [p] : [])]; usePick.setState({ shut: next }); try { localStorage.setItem(OPEN, JSON.stringify(next)); } catch { /* only for now */ } }
export function eachEntry(list: FsEntry[], f: (e: FsEntry) => void) { for (const e of list || []) { f(e); if (e.children) eachEntry(e.children, f); } }
export function entryAt(p: string): FsEntry | null { let hit: FsEntry | null = null; eachEntry(st().entries, e => { if (e.path === p) hit = e; }); return hit; }
export const nameAt = (p: string) => entryAt(p)?.name || baseOf(p);
export const folders = () => { const out: string[] = []; eachEntry(st().entries, e => { if (e.type === "folder") out.push(e.path); }); return out; };
/** (a folder that is meant as well as what is in it: the folder only) */
const roots = (paths: string[]) => [...new Set(paths)].filter(p => !paths.some(q => q !== p && inside(p, q)));
function show(p: string) { for (let f = parentOf(p); f; f = parentOf(f)) if (usePick.getState().shut.includes(f)) foldFolder(f, false); }

// ─── saving ────────────────────────────────────────────────────────────────────

const unsaved = (t: OpenTab) => t.dirty || t.saveState !== "saved";
export async function flush(match: (p: string) => boolean = () => true): Promise<boolean> {
  for (const { path } of st().tabs.filter(t => match(t.path) && unsaved(t))) {
    for (let i = 0; i < 5; i++) {
      const t = st().tabs.find(x => x.path === path);
      if (!t || !unsaved(t)) break;
      await getHostBridge().writeFile(path, t.file);
      // (he may have gone on while it was written)
      set(s => ({ tabs: s.tabs.map(x => (x.path === path && x.file === t.file ? { ...x, dirty: false, saveState: "saved" as const } : x)) }));
    }
  }
  return !st().tabs.some(t => match(t.path) && unsaved(t));
}
async function saved(match: (p: string) => boolean) { try { await flush(match); } catch (err) { set(s => ({ tabs: s.tabs.map(x => (match(x.path) && x.dirty ? { ...x, saveState: "error" as const } : x)) })); throw Object.assign(new Error(say("notSaved", { why: whyOf(err) })), { whole: true }); } }
/** every command of the lists: what goes wrong is said, nothing is thrown at upstream's buttons */
const doing = <A extends any[], R>(f: (...a: A) => Promise<R>) => (...a: A): Promise<R | null> => inTurn(async () => { try { return await f(...a); } catch (err) { oops(err); return null; } });
export const openEffect = doing(async (p: string) => { await st().openFile(p); return true; });

/** open tabs follow a file or folder to its new place */
function follow(from: string, to: string) {
  const at = (p: string) => (inside(p, from) ? to + p.slice(from.length) : p);
  set(s => ({ tabs: s.tabs.map(t => ({ ...t, path: at(t.path) })), activePath: s.activePath && at(s.activePath) }));
  usePick.setState(s => ({ picked: s.picked.map(at), last: s.last && at(s.last), naming: s.naming && at(s.naming), shut: s.shut.map(at) }));
}
async function relocate(from: string, to: string) {
  if (from === to) return;
  await saved(p => inside(p, from));
  await getHostBridge().moveEntry(from, to);
  follow(from, to);
  await flush(p => inside(p, to));   // (changed while it was moved)
}
function shutTabs(match: (p: string) => boolean) {
  const s = st(), at = s.tabs.findIndex(t => t.path === s.activePath), rest = s.tabs.filter(t => !match(t.path)), gone = s.activePath !== null && match(s.activePath);
  const next = gone ? (s.tabs.slice(at + 1).find(t => !match(t.path)) || s.tabs.slice(0, Math.max(0, at)).reverse().find(t => !match(t.path)))?.path || null : s.activePath;
  set({ tabs: rest });
  if (gone && next) st().switchTab(next);
  else if (gone) set({ activePath: null, selectedNodeIds: [], activeCompositeChildId: null, playing: false, previewOverride: null, clipRuntime: { frame: 0, version: s.clipRuntime.version + 1, render: null, baked: null, layerBoundsById: {} } });
}
export async function closeTabs(match: (p: string) => boolean) {
  const names = st().tabs.filter(t => match(t.path) && unsaved(t)).map(t => t.file.name);
  try { await flush(match); } catch (err) { oops(err, "notClosed", { name: names[0] || "" }); return false; }
  shutTabs(p => match(p) && !unsaved(st().tabs.find(t => t.path === p)!));
  return true;
}

// ─── new, name, copy, move, delete ─────────────────────────────────────────────

async function put(folder: string, name: string, file: any): Promise<{ path: string; name: string }> {
  const r = await call("PUT", `/api/fs/file?new=1&path=${encodeURIComponent(join(folder, fileName(name) + EXT))}`, { data: { ...file, name } });
  return { path: r.path, name: r.name || name };
}
async function into(paths: string[]) { const keys: string[] = []; for (const p of paths) keys.push(`file:${(await call("DELETE", `/api/fs/entry?path=${encodeURIComponent(p)}`)).bin}`); return keys; }
/** 撤销 of something that made files: into the bin again */
const unmake = (paths: () => string[]) => async () => { const l = paths(); await saved(p => l.some(q => inside(p, q))); await into(l); shutTabs(p => l.some(q => inside(p, q))); await st().refreshTree(); };

export type From = { preset?: string; template?: any; card?: any };
const make = async (from: From, folder = "", name?: string) => {
  const file: any = from.template ? structuredClone(from.template.data) : createVfxFile(from.preset || (from.card ? "blank" : "curve"), { name: "x", pipeline: "pixel" }), now = new Date().toISOString();
  file.id = uid();
  if (from.template) file.meta = { ...(file.meta || {}), source: "user", createdAt: now, updatedAt: now };
  const card = from.card ? await lists("card-use", { id: from.card.id }) : null, made = await put(folder, name || from.template?.name || card?.name || say("effectName"), file);
  if (card) await st().reloadGeneratedManifest({ rebake: false });
  await st().refreshTree();
  show(made.path);
  await st().openFile(made.path);
  set({ activeSection: "workbench", leftTab: "files" });
  pick([made.path]);
  if (card) addCard(card, from.card);
  if (!name) setTimeout(() => usePick.setState({ naming: made.path }), 80);   // the name is there to be typed over (when the rest of the page stands, it takes the focus)
  done(say("made", { name: made.name }), unmake(() => [st().tabs.find(t => t.file.id === file.id)?.path || made.path]));
  return made.path;
};
export const newEffect = doing(make);

export const newFolder = doing(async (parent = "") => {
  await st().refreshTree();
  const there = new Set((parent ? entryAt(parent)?.children || [] : st().entries).map(e => baseOf(e.path).toLowerCase())), base = say("folderName");
  let name = base; for (let n = 2; there.has(name.toLowerCase()); n++) name = `${base} ${n}`;
  const p = join(parent, name);
  await getHostBridge().mkdir(p);
  await st().refreshTree();
  show(p); pick([p]);
  set({ leftDockOpen: true, leftTab: "files" });
  usePick.setState({ naming: p });
  return p;
});

async function nameIt(p: string, name: string) {
  const to = join(parentOf(p), isFile(p) ? fileName(name) + EXT : fileName(name));
  await relocate(p, to);
  if (isFile(to)) {
    const t = st().tabs.find(x => x.path === to);
    if (t) { set(s => ({ tabs: s.tabs.map(x => (x.path === to ? { ...x, file: { ...x.file, name }, dirty: true, saveState: "dirty" as const } : x)) })); await saved(x => x === to); }
    else { const f = await getHostBridge().readFile(to); await getHostBridge().writeFile(to, { ...f, name }); }
  }
  await st().refreshTree();
  return to;
}
export const renameEntry = doing(async (p: string, name: string) => {
  const was = nameAt(p), next = name.trim().slice(0, 60);
  if (!next || next === was) return p;
  const to = await nameIt(p, next);
  done(say("renamed", { name: next }), async () => { await nameIt(to, was); });
  return to;
});

async function copyOne(e: FsEntry, parent: string, name?: string): Promise<string> {
  if (e.type === "file") {
    const f: any = structuredClone(st().tabs.find(t => t.path === e.path)?.file || await getHostBridge().readFile(e.path));
    return (await put(parent, name || f.name || e.name, { ...f, id: uid() })).path;
  }
  const there = new Set((parent ? entryAt(parent)?.children || [] : st().entries).map(x => baseOf(x.path).toLowerCase()));
  let dir = name || e.name; for (let n = 2; name && there.has(dir.toLowerCase()); n++) dir = `${name} ${n}`;
  await getHostBridge().mkdir(join(parent, dir));
  for (const c of e.children || []) await copyOne(c, join(parent, dir));
  return join(parent, dir);
}
const copyName = (s: string) => { const c = say("copySuffix"); return `${s.slice(0, 50).replace(new RegExp(`[ _]${c}( \\d+)?$`), "")} ${c}`; };
export const copyEntries = doing(async (paths: string[]) => {
  const made: string[] = [];
  for (const p of roots(paths)) { const e = entryAt(p); if (e) made.push(await copyOne(e, parentOf(p), copyName(e.name))); }
  await st().refreshTree();
  if (!made.length) return made;
  pick(made); show(made[0]);
  if (made.length === 1 && isFile(made[0])) await st().openFile(made[0]);
  done(made.length === 1 ? say("copied", { name: nameAt(made[0]) }) : say("copiedN", { n: made.length }), unmake(() => made));
  return made;
});

export const moveEntries = doing(async (paths: string[], folder: string) => {
  const moved: Array<[string, string]> = [];
  try {
    for (const p of roots(paths)) { if (inside(folder, p) || parentOf(p) === folder) continue; const to = join(folder, p.slice(p.lastIndexOf("/") + 1)); await relocate(p, to); moved.push([p, to]); }
  } finally { await st().refreshTree(); }
  if (!moved.length) return false;
  if (folder) foldFolder(folder, false);
  done(say("moved", { folder: folder ? baseOf(folder) : say("top") }), async () => { for (const [a, b] of [...moved].reverse()) await relocate(b, a); await st().refreshTree(); });
  return true;
});

export const removeEntries = doing(async (paths: string[]) => {
  const l = roots(paths), name = l[0] ? nameAt(l[0]) : "", mine = (p: string) => l.some(q => inside(p, q)), keys: string[] = [];
  if (!l.length) return false;
  await saved(mine);   // the last second of work goes along into the bin
  const was = st().tabs.filter(t => mine(t.path)).map(t => t.path), active = st().activePath;
  try { for (const p of l) { keys.push(...(await into([p]))); shutTabs(q => inside(q, p)); } } finally {
    usePick.setState({ picked: [], last: null, naming: null });
    await st().refreshTree();
    if (keys.length) done(keys.length === 1 ? say("removed", { name }) : say("removedN", { n: keys.length }), async () => {
      const back: Array<[string, string]> = [];
      for (const [i, key] of keys.entries()) back.push([l[i], (await lists("restore", { key })).path]);
      await st().refreshTree();
      const at = (p: string) => back.reduce((q, [a, b]) => (inside(q, a) ? b + q.slice(a.length) : q), p);
      for (const p of was) await st().openFile(at(p)).catch(() => null);
      if (active) st().switchTab(at(active));
      pick(back.map(b => b[1])); show(back[0][1]);
    });
  }
  return true;
});

export const importFiles = doing(async (files: File[], folder = "") => {
  const made: string[] = [];
  for (const f of files) {
    let raw: any; try { raw = JSON.parse(await f.text()); } catch { raw = null; }
    const old = raw && raw.format !== VFX_FILE_FORMAT && (Array.isArray(raw.nodes) || Array.isArray(raw.graph?.nodes) || Array.isArray(raw.layers));
    if (!raw || typeof raw !== "object" || (raw.format !== VFX_FILE_FORMAT && !old)) { oops(new Error(say("notEffect", { name: f.name }))); continue; }
    const v: any = raw.format === VFX_FILE_FORMAT ? raw : migrateFromVfxGraph(raw), n = dropRemovedMcParts(v);
    made.push((await put(folder, v.name || f.name.replace(/(\.vfx)?\.json$/i, ""), v)).path);
    if (n) done(say("dropped3d", { n }));
  }
  if (!made.length) return made;
  await st().refreshTree();
  pick(made); show(made[0]);
  for (const p of made.slice(0, 8)) await st().openFile(p);
  set({ activeSection: "workbench" });
  done(made.length === 1 ? say("imported", { name: nameAt(made[0]) }) : say("imported", { name: String(made.length) }), unmake(() => made));
  return made;
});

// ─── the other lists ───────────────────────────────────────────────────────────

const again = { palette: async () => { const c = await getHostBridge().fetchCatalog(); set({ customPalettes: c.customPalettes, hiddenNodes: c.hidden }); await st().reloadGeneratedManifest(); }, shape: () => st().refreshShapes(), asset: () => st().reloadGeneratedManifest(), card: () => st().refreshCards() };
export type Kind = keyof typeof again;
const back = (kind: Kind, key: string) => async () => { await lists("restore", { key }); await again[kind](); };
/** the palettes as they are on the disk now, not as this window knows them */
async function palettes(f: (l: any[]) => any[]) { const c = (await call("GET", "/api/catalog")).catalog, r = await call("PUT", "/api/catalog", { customPalettes: f(c.customPalettes) }); await again.palette(); return r; }
const free = (name: string, taken: string[]) => { const b = copyName(name); let s = b; for (let n = 2; taken.includes(s); n++) s = `${b} ${n}`; return s; };
export const savePalette = (pal: any) => palettes(l => (l.some(p => p.id === pal.id) ? l.map(p => (p.id === pal.id ? pal : p)) : [pal, ...l]));

type Acts = { rename: (x: any, name: string) => Promise<unknown>; copy: (x: any) => Promise<any>; remove: (x: any) => Promise<string | null> };
const RAW: Record<Kind, Acts> = {
  palette: {
    rename: (x, name) => palettes(l => l.map(p => (p.id === x.id ? { ...p, name } : p))),
    async copy(x) { const all = st().customPalettes, p = { ...(all.find((q: any) => q.id === x.id) || { type: "palette", description: "", colors: [...x.colors] }), id: uid("cpal_"), custom: true, name: free(x.name, all.map((q: any) => q.name)) }; await savePalette(p); return p; },
    remove: async x => (await palettes(l => l.filter(p => p.id !== x.id))).bin?.[0] || null
  },
  shape: {
    async rename(x, name) { const s = (await getHostBridge().fetchShapes()).find(q => q.id === x.id); if (s) await getHostBridge().saveShape({ ...s, name }); await again.shape(); },
    async copy(x) { const all = await getHostBridge().fetchShapes(), s = all.find(q => q.id === x.id), r = await getHostBridge().saveShape({ ...s, id: uid("shape_"), name: free(x.name, all.map(q => q.name)) }); await again.shape(); return r.shape; },
    async remove(x) { const r: any = await getHostBridge().deleteShape(x.id); await again.shape(); return r.bin; }
  },
  asset: {
    async rename(x, name) { await lists("asset-name", { kind: x.type, id: x.id, name }); await again.asset(); },
    async copy(x) { const r = await lists("asset-copy", { kind: x.type, id: x.id }); await again.asset(); return { ...r, type: r.kind }; },
    async remove(x) { const r = await call("DELETE", `/api/generated/entry?kind=${encodeURIComponent(x.type)}&id=${encodeURIComponent(x.id)}`); await again.asset(); return r.bin; }
  },
  card: {
    async rename(x, name) { const c = await getHostBridge().getCard!(x.id); await getHostBridge().saveCard!({ ...c, name }); await again.card(); },
    async copy(x) { const c = await getHostBridge().getCard!(x.id), name = free(x.name, st().cards.map(q => q.name)), id = `${String(c.id).replace(/_copy_[a-z0-9]+$/, "").slice(0, 40)}_copy_${uid()}`, r = await getHostBridge().saveCard!({ ...c, id, name, triggers: [name.replace(/\s+/g, "")], sourceType: "user" }); await again.card(); return (r as any).card || { id, name }; },
    async remove(x) { const r: any = await getHostBridge().deleteCard!(x.id); await again.card(); return r.bin ? `card:${r.bin}` : null; }
  }
};
const listed = (kind: Kind): { rename: (x: any, name: string) => Promise<unknown>; copy: (x: any) => Promise<any>; remove: (x: any) => Promise<unknown> } => ({
  rename: doing(async (x: any, name: string) => { const next = name.trim().slice(0, 60), was = x.name; if (!next || next === was) return; await RAW[kind].rename(x, next); done(say("renamed", { name: next }), () => RAW[kind].rename(x, was).then(() => undefined)); }),
  copy: doing(async (x: any) => { const c = await RAW[kind].copy(x); done(say("copied", { name: c.name }), async () => { await RAW[kind].remove(c); }); return c; }),
  remove: doing(async (x: any) => { const key = await RAW[kind].remove(x); done(say("removed", { name: x.name }), key ? back(kind, key) : undefined); return true; })
});
export const L: Record<Kind, ReturnType<typeof listed>> = { palette: listed("palette"), shape: listed("shape"), asset: listed("asset"), card: listed("card") };

const hide = async (f: (l: string[]) => string[]) => { const c = (await call("GET", "/api/catalog")).catalog; set({ hiddenNodes: (await call("PUT", "/api/catalog", { hidden: f(c.hidden) })).catalog.hidden }); };
export const hideNode = doing(async (key: string, name: string) => { await hide(l => [...new Set([...l, key])]); done(say("hidden", { name }), () => hide(l => l.filter(k => k !== key))); });
export const showAllNodes = doing(async () => { const was = st().hiddenNodes; await hide(() => []); done(say("shown"), () => hide(l => [...new Set([...l, ...was])])); });

// ─── a reference card in an effect ─────────────────────────────────────────────

/** the body, and the palette it was made for, joined, as one step of 撤销. (An effect that has this palette already: that one) */
function addCard(body: any, card: any) {
  const id = uid("card_"), pal = [body.paletteId, card.paletteId, "azure"].find(p => p && st().registry.get("palette", p));
  st().mutateActiveFile(f => {
    const g = f.graph, at = findSmartNodePosition(g.nodes, g.wires, "body", {});
    let p = pal && g.nodes.find(n => n.type === "palette" && n.data?.assetId === pal)?.id;
    if (pal && !p) { p = uid("pal_"); const x = g.nodes.length ? findSmartNodePosition(g.nodes, g.wires, "palette", {}) : { x: at.x, y: at.y }; g.nodes.push({ id: p, type: "palette", ...x, bypass: false, data: { assetId: pal, name: st().registry.get("palette", pal).name } }); if (!(x.x + 240 <= at.x)) at.x = x.x + 290; }
    g.nodes.push({ id, type: "body", x: at.x, y: at.y, bypass: false, data: { assetId: body.id, name: body.name, frameStart: 0, transform: { ...DEFAULT_TRANSFORM } } });
    if (p) g.wires.push({ id: uid("w_"), from: p, to: id, port: "palette" });
  });
  st().setSelection([id]);
  requestAnimationFrame(() => window.dispatchEvent(new CustomEvent("vfx-fit-canvas")));
}
export const useCard = doing(async (card: any) => {
  const t = st().tabs.find(x => x.path === st().activePath);
  if (!t) { await make({ card }, "", card.name); return true; }
  const body = await lists("card-use", { id: card.id });
  await st().reloadGeneratedManifest({ rebake: false });
  set({ activeSection: "workbench" });
  addCard(body, card);
  done(say("cardAdded", { name: body.name, file: t.file.name }));
  return true;
});

// ─── the bin ───────────────────────────────────────────────────────────────────

export type BinItem = { key: string; type: "effect" | "folder" | Kind; name: string; at: number; was: string };
export const readBin = async (): Promise<BinItem[]> => (await lists("bin")).items;
export const restore = doing(async (it: BinItem) => { const r = await lists("restore", { key: it.key }); await (it.type === "effect" || it.type === "folder" ? st().refreshTree() : again[it.type]()); if (r.path) { show(r.path); pick([r.path]); } done(say("backIn", { name: r.name })); return true; });
export const emptyBin = doing(async (l: BinItem[]) => { if (!(await ask(say("emptyAsk"), say("emptyText", { n: l.length }), say("emptyYes")))) return false; const r = await lists("empty", { keys: l.map(i => i.key) }); done(r.stuck.length ? say("stuck", { n: r.stuck.length }) : say("emptied")); return true; });

// ─── in place of upstream's ────────────────────────────────────────────────────

const shape = (id: string) => st().customShapes.find((s: any) => s.id === id) || { id, name: id }, palette = (id: string) => st().customPalettes.find((s: any) => s.id === id) || { id, name: id };
set({
  createNewEffect: async (preset, folder, name) => { await newEffect({ preset }, folder, name); }, createFolder: async parent => { await newFolder(parent); },
  renameEntry: async (p, name) => { await renameEntry(p, name); }, duplicateFile: async p => { await copyEntries([p]); }, deleteEntry: async p => { await removeEntries([p]); }, moveEntry: async (p, folder) => { await moveEntries([p], folder); },
  closeTab: p => void closeTabs(q => q === p),
  saveActiveNow: async () => { const p = st().activePath, t = st().tabs.find(x => x.path === p); if (!t) return; try { set(s => ({ tabs: s.tabs.map(x => (x.path === p ? { ...x, dirty: true, saveState: "saving" as const } : x)) })); await flush(q => q === p); done(say("savedNow", { name: t.file.name })); } catch (err) { set(s => ({ tabs: s.tabs.map(x => (x.path === p ? { ...x, saveState: "error" as const } : x)) })); oops(err); } },
  deleteGeneratedAsset: async (kind, id) => { await L.asset.remove({ type: kind, id, name: st().registry.get(kind, id)?.name || id }); }, deleteCustomPalette: async id => { await L.palette.remove(palette(id)); }, deleteCustomShape: async id => { await L.shape.remove(shape(id)); },
  hideCatalogNode: async key => { const [kind, id] = key.split(":"); await hideNode(key, st().registry.get(kind, id)?.name || id); }, restoreCatalogNodes: async () => { await showAllNodes(); }
});
// effects of the old page may have nodes of Minecraft 3D in them: out, and he is told
{ const b = getHostBridge(), read = b.readFile; b.readFile = async p => { const f = await read(p), n = dropRemovedMcParts(f); if (n) done(say("dropped3d", { n })); return f as VfxFile & Record<string, any>; }; }
