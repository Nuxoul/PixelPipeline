/**
 * PixelPipeline: this page follows what an AI changes through the MCP server: effects that are new, changed, renamed, moved or deleted, new AI-made parts and shapes. Every open
 * tab saves itself under its own name, so a tab that doesn't know the new name would bring the old file back.
 * What he is changing himself is never replaced: such a tab stays, and a note says so. A tab that is read again has the version from before one Ctrl+Z away.
 */
import { getHostBridge } from "@ui/bridge/index";
import { useStudioStore } from "@ui/store/studio-store";
import type { VfxFile } from "@ui/types/studio";
import { moved } from "./stage-rig";
import { saveTab } from "./stage-save";
import { tr } from "./texts-stage";

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms)), store = () => useStudioStore.getState(), tabOf = (path: string) => store().tabs.find(t => t.path === path);
interface Change { n: number; at?: unknown; text: string; moves?: Array<{ from: string; to: string }>; changed?: string[] }

export async function followFiles() {
  const ask = async (): Promise<Change | null> => { const r = await fetch("/api/pp/mcp/undo", { cache: "no-store" }), d = await r.json(); if (!r.ok || !d.ok) throw Object.assign(new Error(), { gone: r.status === 404 }); return d.last; };
  let was: Change | null = null;
  try { was = await ask(); } catch (err: any) { if (err.gone) return; }
  for (;;) {
    await sleep(2000);
    if (document.visibilityState !== "visible") continue;
    let now: Change | null;
    try { now = await ask(); } catch { continue; }
    if ((now?.n || 0) === (was?.n || 0) && now?.at === was?.at) continue;
    // a smaller number: the last one was taken back
    const back = (now?.n || 0) < (was?.n || 0), e = back ? was : now;
    was = now;
    if (e) try { await take(e, back); } catch (err) { console.warn("[follow]", err); }
  }
}

async function take(e: Change, back: boolean) {
  const moves = (e.moves || []).map(m => (back ? { from: m.to, to: m.from } : m));
  let note = "";
  for (const m of moves) {
    for (const t of [...store().tabs]) {
      const to = t.path === m.from ? m.to : t.path.startsWith(`${m.from}/`) ? m.to + t.path.slice(m.from.length) : null;
      if (!to) continue;
      const unsaved = t.dirty || t.saveState === "saving";
      if (to.startsWith(".")) {
        if (!unsaved) store().closeTab(t.path); else { note = tr("aiBin", { name: t.file.name }); void saveTab(t.path); }
        continue;
      }
      // (the name is inside the file too)
      let name = t.file.name;
      try { name = ((await getHostBridge().readFile(to)) as VfxFile).name || name; } catch { /* as it was */ }
      useStudioStore.setState(s => ({ tabs: s.tabs.map(x => (x.path === t.path ? { ...x, path: to, file: { ...x.file, name } } : x)), activePath: s.activePath === t.path ? to : s.activePath }));
      if (unsaved || tabOf(to)?.dirty) void saveTab(to);
    }
    if (!m.to.startsWith(".")) moved(m.from, m.to);
  }
  for (const rel of e.changed || []) {
    const path = moves.reduce((p, m) => (p === m.from ? m.to : p), rel), t = tabOf(path);
    if (!t) continue;
    if (t.dirty || t.saveState === "saving") { note = tr("aiToo", { name: t.file.name }); continue; }
    let file: VfxFile | null = null;
    try { file = (await getHostBridge().readFile(path)) as VfxFile; } catch { /* gone */ }
    const now = tabOf(path);
    if (!now || now.dirty || now.file !== t.file) continue;   // (he has begun something while it was read)
    if (!file) { store().closeTab(path); continue; }
    const old = JSON.stringify(now.file);
    if (JSON.stringify(file) === old) continue;
    const ids = new Set(file.graph.nodes.map(n => n.id)), read = file;
    useStudioStore.setState(s => ({
      tabs: s.tabs.map(x => (x.path === path ? { ...x, file: read, undoStack: [...x.undoStack.slice(-49), old], redoStack: [] } : x)),
      ...(s.activePath === path ? { selectedNodeIds: s.selectedNodeIds.filter(id => ids.has(id)), activeCompositeChildId: null } : {})
    }));
    if (store().activePath === path) store().rebakeActive();
  }
  await store().refreshTree();
  // (parts and shapes an AI made or changed)
  const parts = await getHostBridge().fetchGeneratedManifest().catch(() => null);
  if (parts && JSON.stringify(parts) !== JSON.stringify(store().generatedManifest)) await store().reloadGeneratedManifest();
  await store().refreshShapes();
  store().showToast(note || (back ? tr("aiBack", { text: e.text }) : tr("aiDid", { text: e.text })));
}
