/**
 * PixelPipeline: the left side of the page, in place of upstream's LeftResourceDock: 我的特效 (the files) and 节点库 (what an effect is made of).
 * What is done often is a button that can be seen: above the list for new things, below it for what is picked, on the row for the rest. Right click has the same once more.
 */
import React, { useMemo, useRef, useState } from "react";
import { Brush, ChevronDown, ChevronRight, Copy, FileCode2, Folder, FolderInput, FolderPlus, Layers, MoreHorizontal, Palette, Pencil, Plus, RefreshCw, RotateCcw, Sparkles, Trash2, Upload, Wand2, Zap } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ELEMENTS } from "@sdk/core/categories.js";
import { getHostBridge } from "@ui/bridge/index";
import { useStudioStore } from "@ui/store/studio-store";
import { askFolder, askName, done, menu, oops, undoLast, type Item } from "@ui/pp/files-ask";
import { copyEntries, entryAt, foldFolder, folders, hideNode, importFiles, inside, L, moveEntries, nameAt, newEffect, newFolder, openEffect, parentOf, pick, removeEntries, renameEntry, showAllNodes, usePick, type Kind } from "@ui/pp/files-acts";
import { BinWindow } from "@ui/pp/files-windows";
import { say } from "@ui/pp/texts-files";
import type { FsEntry } from "@host/bridge-types";

const DRAG = "application/vfx-fs-path", st = () => useStudioStore.getState(), ELEMENT = new Map<string, any>((ELEMENTS as any[]).map(e => [e.id, e]));

/** the name, where it stands: Enter or a click somewhere else keeps it, Esc doesn't */
export const NameBox: React.FC<{ name: string; end: (v: string | null) => void }> = ({ name, end }) => {
  const over = useRef(false), stop = (v: string | null) => { if (!over.current) { over.current = true; end(v); } };
  return <input className="v2-input ppf-name" data-field="name" aria-label={say("rename")} defaultValue={name} maxLength={60} autoFocus onFocus={e => e.target.select()} onClick={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()} onPointerDown={e => e.stopPropagation()} onBlur={e => stop(e.target.value)}
    onKeyDown={e => { e.stopPropagation(); if (e.nativeEvent.isComposing) return; if (e.key === "Enter") stop(e.currentTarget.value); else if (e.key === "Escape") stop(null); }} />;
};

// ─── new things ────────────────────────────────────────────────────────────────

const PRESETS = [["blank", "blank"], ["curve", "slash"], ["body", "burst"], ["projectile", "flying"], ["emitter", "loop"]];
const NewMenu: React.FC<{ folder: string; close: () => void }> = ({ folder, close }) => {
  const templates = useStudioStore(s => s.templates), ref = useRef<HTMLDivElement>(null), go = (f: () => unknown) => () => { close(); void f(); };
  React.useEffect(() => {
    const out = (e: Event) => { if (!(e.target as HTMLElement).closest?.(".ppf-new, [data-act=new]")) close(); };
    window.addEventListener("pointerdown", out, true);
    ref.current?.querySelector<HTMLElement>("button")?.focus();
    return () => window.removeEventListener("pointerdown", out, true);
  }, []);
  return (
    <div ref={ref} className="v2-pop-menu ppf-new" role="menu" onKeyDown={e => { e.stopPropagation(); const all = [...ref.current!.querySelectorAll<HTMLElement>("button")], i = all.indexOf(document.activeElement as HTMLElement); if (e.key === "Escape") close(); else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); all[(i + (e.key === "ArrowDown" ? 1 : all.length - 1)) % all.length]?.focus(); } }}>
      <div className="ppf-group">{say("starts")}</div>
      {PRESETS.map(([preset, key]) => <button key={preset} type="button" className="v2-pop-item" data-preset={preset} onClick={go(() => newEffect({ preset }, folder))}><Plus size={12} /><span>{say(key)}</span></button>)}
      <button type="button" className="v2-pop-item" data-act="from-card" onClick={go(() => st().setActiveSection("gallery"))}><Sparkles size={12} /><span>{say("fromCard")}</span></button>
      <div className="v2-pop-sep" />
      <div className="ppf-group">{say("templates")}</div>
      {templates.map(t => <button key={t.id} type="button" className="v2-pop-item" data-template={t.id} onClick={go(() => newEffect({ template: t }, folder))}><FileCode2 size={12} /><span>{t.name}</span></button>)}
    </div>
  );
};

// ─── my effects ────────────────────────────────────────────────────────────────

export async function moveTo(paths: string[]) { const to = await askFolder(folders(), [...new Set([...folders().filter(f => paths.some(p => inside(f, p))), ...(new Set(paths.map(parentOf)).size === 1 ? [parentOf(paths[0])] : [])])]); if (to !== null) await moveEntries(paths, to); }
const copyPath = (p: string) => { void navigator.clipboard?.writeText(`vfx-studio/projects/${p}`).catch(() => null); done(say("copiedPath", { path: p })); };

const Files: React.FC = () => {
  const entries = useStudioStore(s => s.entries), activePath = useStudioStore(s => s.activePath), { picked, last, naming, shut } = usePick();
  const [q, setQ] = useState(""), [fresh, setFresh] = useState<string | null>(null), [over, setOver] = useState<string | null>(null), [bin, setBin] = useState(false), box = useRef<HTMLDivElement>(null), file = useRef<HTMLInputElement>(null);
  const find = q.trim().toLowerCase(), hit = (e: FsEntry): number => (e.type === "file" ? +`${e.name} ${e.path}`.toLowerCase().includes(find) : (e.children || []).reduce((n, c) => n + hit(c), 0));
  const rows = useMemo(() => {
    const out: Array<{ e: FsEntry; depth: number; open: boolean; n: number }> = [];
    const walk = (l: FsEntry[], depth: number) => { for (const e of l) { const n = hit(e); if (find && !n && !(e.type === "folder" && e.name.toLowerCase().includes(find))) continue; const open = e.type === "folder" && (Boolean(find) || !shut.includes(e.path)); out.push({ e, depth, open, n }); if (open) walk(e.children || [], depth + 1); } };
    walk(entries, 0);
    return out;
  }, [entries, shut, find]);
  const paths = rows.map(r => r.e.path), one = picked.length === 1 ? picked[0] : null, home = one ? (entryAt(one)?.type === "folder" ? one : parentOf(one)) : "";
  const see = (p: string) => requestAnimationFrame(() => box.current?.querySelector(`[data-path="${CSS.escape(p)}"]`)?.scrollIntoView({ block: "nearest" }));
  React.useEffect(() => { if (activePath) { if (!usePick.getState().picked.includes(activePath)) pick([activePath]); see(activePath); } }, [activePath]);

  const click = (e: React.MouseEvent, it: FsEntry) => {
    box.current?.focus({ preventScroll: true });
    if (e.shiftKey && last && paths.includes(last)) { const a = paths.indexOf(last), b = paths.indexOf(it.path); pick(paths.slice(Math.min(a, b), Math.max(a, b) + 1), last); return; }
    if (e.ctrlKey || e.metaKey) { pick(picked.includes(it.path) ? picked.filter(p => p !== it.path) : [...picked, it.path], it.path); return; }
    pick([it.path]);
    if (it.type === "folder") foldFolder(it.path, !shut.includes(it.path)); else void openEffect(it.path);
  };
  const actions = (l: string[]): Item[] => {
    const p = l.length === 1 ? l[0] : null, dir = p && entryAt(p)?.type === "folder" ? p : null;
    return [p && !dir ? { text: say("open"), icon: <FileCode2 size={12} />, run: () => openEffect(p) } : null, { text: say("newHere"), icon: <Plus size={12} />, run: () => newEffect({ preset: "blank" }, dir || parentOf(l[0])) }, { text: say("newFolder"), icon: <FolderPlus size={12} />, run: () => newFolder(dir || parentOf(l[0])) }, null,
      p ? { text: say("rename"), icon: <Pencil size={12} />, run: () => usePick.setState({ naming: p }) } : null, { text: say("copy"), icon: <Copy size={12} />, run: () => copyEntries(l) }, { text: say("move"), icon: <FolderInput size={12} />, run: () => moveTo(l) }, p ? { text: say("copyPath"), icon: <Copy size={12} />, run: () => copyPath(p) } : null, null, { text: say("remove"), icon: <Trash2 size={12} />, danger: true, run: () => removeEntries(l) }
    ].filter((x, i, a) => x || (i > 0 && a[i - 1] && i < a.length - 1));
  };
  const context = (e: React.MouseEvent, it: FsEntry | null) => {
    e.preventDefault(); e.stopPropagation();
    if (!it) { menu(e.clientX, e.clientY, [{ text: say("newEffect"), icon: <Plus size={12} />, run: () => newEffect({ preset: "blank" }) }, { text: say("newFolder"), icon: <FolderPlus size={12} />, run: () => newFolder() }, { text: say("importFile"), icon: <Upload size={12} />, run: () => file.current?.click() }, null, { text: say("refresh"), icon: <RefreshCw size={12} />, run: () => st().refreshTree().catch(oops) }]); return; }
    const l = picked.includes(it.path) ? picked : [it.path];
    pick(l, it.path); box.current?.focus({ preventScroll: true });
    menu(e.clientX, e.clientY, actions(l));
  };
  const key = (e: React.KeyboardEvent) => {
    const k = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey, at = last ? paths.indexOf(last) : -1, cur = last ? entryAt(last) : null, stop = (f: () => unknown) => { e.preventDefault(); e.stopPropagation(); if (!e.repeat || k.startsWith("arrow")) void f(); };
    if (e.nativeEvent.isComposing) return;
    if (ctrl && k === "a") stop(() => pick(paths, last)); else if (ctrl && k === "z" && !e.shiftKey) stop(undoLast); else if (ctrl && k === "d") stop(() => picked.length && copyEntries(picked)); else if (ctrl || e.altKey) return;
    else if (k === "f2") stop(() => one && usePick.setState({ naming: one })); else if (k === "delete" || k === "backspace") stop(() => picked.length && removeEntries(picked)); else if (k === "escape" && picked.length) stop(() => pick([]));
    else if (k === "enter") stop(() => cur && (cur.type === "folder" ? foldFolder(cur.path, !shut.includes(cur.path)) : openEffect(cur.path)));
    else if (k === "arrowdown" || k === "arrowup") stop(() => { const to = paths[Math.max(0, Math.min(paths.length - 1, at + (k === "arrowdown" ? 1 : at < 0 ? 1 : -1)))]; if (to) { pick(e.shiftKey ? [...new Set([...picked, to])] : [to], to); see(to); } });
    else if (k === "arrowleft") stop(() => cur && (cur.type === "folder" && !shut.includes(cur.path) ? foldFolder(cur.path, true) : parentOf(cur.path) && pick([parentOf(cur.path)]))); else if (k === "arrowright") stop(() => cur?.type === "folder" && foldFolder(cur.path, false));
  };
  const drop = (folder: string) => ({
    onDragOver: (e: React.DragEvent) => { if (!e.dataTransfer.types.includes(DRAG) && !e.dataTransfer.types.includes("Files")) return; e.preventDefault(); e.stopPropagation(); setOver(folder); },
    onDragLeave: () => setOver(o => (o === folder ? null : o)),
    onDrop: (e: React.DragEvent) => { e.preventDefault(); e.stopPropagation(); setOver(null); const raw = e.dataTransfer.getData(DRAG); if (raw) void moveEntries(JSON.parse(raw), folder); else if (e.dataTransfer.files.length) void importFiles([...e.dataTransfer.files], folder); }
  });

  return (
    <>
      <div className="ppf-bar">
        <button type="button" className="v2-btn sm lime ppf-grow" data-act="new" aria-expanded={fresh !== null} onClick={() => setFresh(f => (f === null ? home : null))}><Plus size={13} /><span>{say("newEffect")}</span><ChevronDown size={11} /></button>
        <button type="button" className="v2-btn icon sm" data-act="new-folder" title={say("newFolder")} aria-label={say("newFolder")} onClick={() => newFolder(home)}><FolderPlus size={13} /></button>
        <button type="button" className="v2-btn icon sm" data-act="import" title={say("importFile")} aria-label={say("importFile")} onClick={() => file.current?.click()}><Upload size={13} /></button>
        <button type="button" className="v2-btn icon sm" data-act="bin" title={say("bin")} aria-label={say("bin")} onClick={() => setBin(true)}><Trash2 size={13} /></button>
        <input ref={file} type="file" accept=".json" multiple hidden onChange={e => { const l = [...(e.target.files || [])]; e.target.value = ""; void importFiles(l, home); }} />
        {fresh !== null && <NewMenu folder={fresh} close={() => setFresh(null)} />}
      </div>
      <div className="ppf-bar"><input className="v2-input ppf-grow" data-field="file-search" placeholder={say("search")} value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === "Escape") setQ(""); }} /><button type="button" className="v2-btn icon sm" title={say("refresh")} aria-label={say("refresh")} onClick={() => st().refreshTree().catch(oops)}><RefreshCw size={12} /></button></div>
      <div ref={box} className={`v2-scroll ppf-tree ${over === "" ? "drop-root-active" : ""}`} role="tree" tabIndex={0} aria-label={say("tabFiles")} aria-multiselectable="true" onKeyDown={key} onContextMenu={e => context(e, null)} onClick={e => { if (e.target === e.currentTarget) pick([]); }} {...drop("")}>
        {rows.map(({ e, depth, open, n }) => {
          const dir = e.type === "folder", on = picked.includes(e.path);
          return (
            <div key={e.path} role="treeitem" aria-selected={on} aria-expanded={dir ? open : undefined} data-path={e.path} className={`v2-tree-row ${e.path === activePath ? "active" : ""} ${on ? "ppf-picked" : ""} ${dir && over === e.path ? "drop-target" : ""}`} style={{ paddingLeft: 6 + depth * 14 }} title={e.path}
              draggable={naming !== e.path} onDragStart={ev => { ev.dataTransfer.setData(DRAG, JSON.stringify(on ? picked : [e.path])); ev.dataTransfer.effectAllowed = "move"; }} onClick={ev => click(ev, e)} onContextMenu={ev => context(ev, e)} {...(dir ? drop(e.path) : {})}>
              {dir ? (open ? <ChevronDown size={12} /> : <ChevronRight size={12} />) : <span className="ppf-gap" />}
              {dir ? <Folder size={13} /> : <FileCode2 size={13} />}
              {naming === e.path ? <NameBox name={e.name} end={v => { usePick.setState({ naming: null }); box.current?.focus({ preventScroll: true }); if (v !== null) void renameEntry(e.path, v); }} /> : <span className="v2-tree-label" onDoubleClick={ev => { ev.stopPropagation(); pick([e.path]); usePick.setState({ naming: e.path }); }}>{e.name}</span>}
              {dir ? <span className="ppf-count">{n || ""}</span> : <span className="ppf-dots">{(e.elements || []).slice(0, 3).map(id => ELEMENT.get(id) && <i key={id} style={{ background: ELEMENT.get(id).color }} title={ELEMENT.get(id).name} />)}</span>}
              <button type="button" className="ppf-more" tabIndex={-1} data-act="more" aria-label={say("more")} title={say("more")} onClick={ev => { const r = ev.currentTarget.getBoundingClientRect(); context({ ...ev, clientX: r.left, clientY: r.bottom + 2, preventDefault: () => ev.preventDefault(), stopPropagation: () => ev.stopPropagation() } as any, e); }}><MoreHorizontal size={13} /></button>
            </div>
          );
        })}
        {!rows.length && <div className="ppf-empty">{find ? say("notFound", { q }) : say("noFiles")}</div>}
      </div>
      <div className="ppf-foot">
        {picked.length ? <>
          <span className="ppf-about" title={one ? nameAt(one) : ""}>{one ? nameAt(one) : say("picked", { n: picked.length })}</span>
          <button type="button" className="v2-btn sm" data-act="rename" disabled={!one} title={`${say("rename")} (F2)`} onClick={() => usePick.setState({ naming: one })}><Pencil size={11} /><span>{say("rename")}</span></button>
          <button type="button" className="v2-btn icon sm" data-act="copy" title={`${say("copy")} (Ctrl+D)`} aria-label={say("copy")} onClick={() => copyEntries(picked)}><Copy size={12} /></button>
          <button type="button" className="v2-btn icon sm" data-act="move" title={say("move")} aria-label={say("move")} onClick={() => moveTo(picked)}><FolderInput size={12} /></button>
          <button type="button" className="v2-btn icon sm danger" data-act="remove" title={`${say("remove")} (Delete)`} aria-label={say("remove")} onClick={() => removeEntries(picked)}><Trash2 size={12} /></button>
        </> : <span className="ppf-about">{say("pickHint")}</span>}
      </div>
      {bin && <BinWindow close={() => setBin(false)} />}
    </>
  );
};

// ─── the library ───────────────────────────────────────────────────────────────

type Thing = { key: string; kind: string; id: string | null; name: string; about?: string; list?: Kind; x?: any; colors?: string[]; badge?: string };
const shutGroups = (): string[] => { try { return JSON.parse(localStorage.getItem("pp.vfx.groups") || '["textures"]'); } catch { return ["textures"]; } };

const Library: React.FC = () => {
  const { t } = useTranslation(), registry = useStudioStore(s => s.registry), hidden = useStudioStore(s => s.hiddenNodes), shapes = useStudioStore(s => s.customShapes), manifest = useStudioStore(s => s.generatedManifest), active = useStudioStore(s => s.activePath);
  const [q, setQ] = useState(""), [shut, setShut] = useState(shutGroups), [naming, setNaming] = useState<string | null>(null), find = q.trim().toLowerCase();
  const of = (kind: string): Thing[] => (registry?.list(kind) || []).filter((a: any) => !hidden.includes(`${kind}:${a.id}`)).map((a: any) => { const card = (manifest.find(m => m.kind === kind && m.id === a.id) as any)?.mode === "card"; return { key: `${kind}:${a.id}`, kind, id: a.id, name: a.name, about: a.description || "", list: a.aiGenerated ? "asset" : a.custom ? "palette" : undefined, x: { ...a, type: kind }, colors: kind === "palette" ? a.colors : undefined, badge: a.aiGenerated ? say(card ? "fromCardBadge" : "aiMade") : a.custom ? say("mine") : undefined }; });
  const open = (detail: any) => window.dispatchEvent(new CustomEvent("vfx-open-composer", { detail }));
  const groups: Array<{ id: string; title: string; icon: React.ReactNode; make?: [string, React.ReactNode, () => void]; items: Thing[] }> = [
    { id: "shapes", title: say("shapes"), icon: <Layers size={14} />, make: [say("drawShape"), <Brush size={12} />, () => st().setSketchModalOpts({ mode: "create", workMode: "brush" })], items: [
      ...[["ribbon", "Ribbon"], ["projectile", "Projectile"], ["beam", "Beam"], ["emitter", "Emitter"]].map(([kind, k]) => ({ key: kind, kind, id: null, name: t(`dock.shape${k}`), about: t(`dock.shape${k}Desc`) })),
      ...shapes.map((s: any) => ({ key: `shape:${s.id}`, kind: "custom_shape", id: s.id, name: s.name, about: say("curves", { n: (s.curves || []).length }), list: "shape" as Kind, x: s, badge: say("mine") })), ...of("body")] },
    { id: "traits", title: say("traits"), icon: <Sparkles size={14} color="var(--port-trait)" />, make: [say("aiTrait"), <Sparkles size={12} />, () => open({ createMode: "trait" })], items: of("trait") },
    { id: "elements", title: say("elements"), icon: <Zap size={14} color="var(--port-element)" />, make: [say("aiElement"), <Zap size={12} />, () => open({ createMode: "element" })], items: of("element") },
    { id: "palettes", title: say("palettes"), icon: <Palette size={14} color="var(--port-palette)" />, make: [say("newPalette"), <Palette size={12} />, () => editPalette(null)], items: of("palette") },
    { id: "textures", title: say("textures"), icon: <Wand2 size={14} color="var(--port-texture)" />, items: of("texture") }
  ];
  const add = (x: Thing) => { if (!active) { oops(Object.assign(new Error(say("needFile")), { whole: true })); return; } if (st().spawnNode(x.kind, x.id)) done(say("added", { name: x.name })); };
  const toCard = async (x: Thing) => { const sourceCode = await getHostBridge().fetchGeneratedSource?.("body", x.id!).catch(() => ""); window.dispatchEvent(new CustomEvent("vfx-open-card-modal", { detail: { mode: "save", presetName: x.name, sourceCode } })); };
  const edit = (x: Thing): (() => unknown) | null => (x.list === "palette" ? () => editPalette(x.x) : x.list === "shape" ? () => st().setSketchModalOpts({ mode: "edit", shape: x.x, workMode: "brush" }) : x.list === "asset" && x.kind !== "texture" ? () => open({ createMode: x.kind, editAsset: { kind: x.kind, id: x.id }, label: x.name }) : null);
  const items = (x: Thing): Item[] => [{ text: say("add"), icon: <Plus size={12} />, run: () => add(x) }, ...(x.list ? [edit(x) && { text: say(x.list === "asset" ? "aiEdit" : "edit"), icon: <Wand2 size={12} />, run: edit(x)! }, { text: say("rename"), icon: <Pencil size={12} />, run: () => setNaming(x.key) }, { text: say("copy"), icon: <Copy size={12} />, run: () => L[x.list!].copy(x.x) }, x.list === "asset" && x.kind === "body" ? { text: say("toCard"), icon: <Sparkles size={12} />, run: () => toCard(x) } : null, { text: say("remove"), icon: <Trash2 size={12} />, danger: true, run: () => L[x.list!].remove(x.x) }]
    : [x.kind === "palette" ? { text: say("copy"), icon: <Copy size={12} />, run: () => L.palette.copy(x.x) } : null, x.id ? { text: say("hide"), icon: <Trash2 size={12} />, run: () => hideNode(x.key, x.name) } : null])].filter(Boolean) as Item[];
  const keys = (e: React.KeyboardEvent, x: Thing) => {
    const ctrl = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(), stop = (f: () => unknown) => { e.preventDefault(); e.stopPropagation(); if (!e.repeat) void f(); };
    if (e.target !== e.currentTarget) return;
    if (k === "enter") stop(() => add(x)); else if (ctrl && k === "z") stop(undoLast); else if (k === "f2" && x.list) stop(() => setNaming(x.key)); else if (ctrl && k === "d") stop(() => (x.list || x.kind === "palette") && L[x.list || "palette"].copy(x.x)); else if (k === "delete" || k === "backspace") stop(() => (x.list ? L[x.list].remove(x.x) : x.id && hideNode(x.key, x.name)));
    else if (k === "arrowdown" || k === "arrowup") stop(() => { const all = [...document.querySelectorAll<HTMLElement>(".ppf-lib .v2-lib-card")]; all[all.indexOf(e.currentTarget as HTMLElement) + (k === "arrowdown" ? 1 : -1)]?.focus(); });
  };
  const fold = (id: string) => setShut(s => { const next = s.includes(id) ? s.filter(x => x !== id) : [...s, id]; try { localStorage.setItem("pp.vfx.groups", JSON.stringify(next)); } catch { /* only for now */ } return next; });

  return (
    <>
      <div className="ppf-bar"><input className="v2-input ppf-grow" data-field="node-search" placeholder={say("searchNodes")} value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === "Escape") setQ(""); }} /></div>
      <div className="v2-scroll ppf-lib">
        {groups.map(g => {
          const l = g.items.filter(x => !find || `${x.name} ${x.id || ""} ${x.about || ""} ${x.badge || ""}`.toLowerCase().includes(find)), isOpen = Boolean(find) || !shut.includes(g.id);
          if (find && !l.length) return null;
          return (
            <div key={g.id} className="v2-cat-group" data-group={g.id}>
              <button type="button" className="v2-cat-head" aria-expanded={isOpen} onClick={() => fold(g.id)}>{g.icon}<b className="ppf-grow">{g.title}</b><span className="ppf-count">{l.length}</span>{isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}</button>
              {isOpen && <div className="v2-cat-items">
                {g.make && !find && <button type="button" className="v2-btn sm ppf-make" data-act={`make-${g.id}`} onClick={g.make[2]}>{g.make[1]}<span>{g.make[0]}</span></button>}
                {l.map(x => (
                  <div key={x.key} className="v2-lib-card" data-key={x.key} tabIndex={0} title={x.about || say("addHint")} draggable={naming !== x.key} onDragStart={e => { e.dataTransfer.setData("application/vfx-asset", JSON.stringify({ kind: x.kind, assetId: x.id })); e.dataTransfer.effectAllowed = "copy"; }} onDoubleClick={e => { if (!(e.target as HTMLElement).closest("button, input")) add(x); }} onKeyDown={e => keys(e, x)} onContextMenu={e => { e.preventDefault(); e.stopPropagation(); menu(e.clientX, e.clientY, items(x)); }}>
                    <div className="ppf-lib-row">
                      {naming === x.key ? <NameBox name={x.name} end={v => { setNaming(null); if (v !== null) void L[x.list!].rename(x.x, v); }} /> : <span className="ppf-lib-name">{x.name}</span>}
                      {x.list && edit(x) && <button type="button" className="v2-btn icon sm" data-act="lib-edit" title={say(x.list === "asset" ? "aiEdit" : "edit")} aria-label={say("edit")} onClick={() => void edit(x)!()}>{x.list === "asset" ? <Wand2 size={11} /> : <Pencil size={11} />}</button>}
                      {x.list && <button type="button" className="v2-btn icon sm" data-act="lib-remove" title={say("remove")} aria-label={say("remove")} onClick={() => L[x.list!].remove(x.x)}><Trash2 size={11} /></button>}
                      {(x.list || x.id) && <button type="button" className="v2-btn icon sm" data-act="lib-more" title={say("more")} aria-label={say("more")} onClick={e => { const r = e.currentTarget.getBoundingClientRect(); menu(r.left, r.bottom + 2, items(x)); }}><MoreHorizontal size={12} /></button>}
                      <button type="button" className="v2-btn icon sm ppf-add" data-act="lib-add" title={say("add")} aria-label={say("add")} onClick={() => add(x)}><Plus size={12} /></button>
                    </div>
                    {x.colors ? <div className="ppf-colors">{x.colors.map((c, i) => <i key={i} style={{ background: c }} />)}</div> : <span className="ppf-lib-about">{x.badge && <em>{x.badge}</em>}{x.about}</span>}
                  </div>
                ))}
              </div>}
            </div>
          );
        })}
        {hidden.length > 0 && <button type="button" className="v2-btn sm ppf-back" data-act="show-all" onClick={() => showAllNodes()}><RotateCcw size={11} /><span>{say("showAll", { n: hidden.length })}</span></button>}
      </div>
    </>
  );
};

/** upstream's palette window, for this one (null: a new one) */
export function editPalette(p: any) { useStudioStore.setState({ paletteModalOpen: true, ppPalette: p } as any); }
export const renameNodeBox = async (id: string) => { let was = ""; const n = st().tabs.find(t => t.path === st().activePath)?.file.graph.nodes.find(x => x.id === id); if (!n) return; was = n.data?.name || st().registry.get(n.type, n.data?.assetId)?.name || ""; const v = await askName(say("nodeName"), was); if (v) st().renameNode(id, v); };

export const LeftResourceDock: React.FC = () => {
  useTranslation();
  const open = useStudioStore(s => s.leftDockOpen), tab = useStudioStore(s => s.leftTab), setTab = useStudioStore(s => s.setLeftTab);
  return (
    <aside className={`v2-left ${open ? "open" : "collapsed"}`} aria-hidden={!open} inert={!open}>
      <div className="v2-dock-tabs two-col" role="tablist">
        {(["files", "nodes"] as const).map(k => <button key={k} type="button" role="tab" aria-selected={tab === k} data-dock={k} className={`v2-dock-tab ${tab === k ? "active" : ""}`} onClick={() => setTab(k)}>{say(k === "files" ? "tabFiles" : "tabNodes")}</button>)}
      </div>
      {tab === "files" ? <Files /> : <Library />}
    </aside>
  );
};
