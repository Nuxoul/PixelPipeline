/**
 * PixelPipeline: the open effects along the top, and the buttons beside them. Closing one saves it first. The tabs are there again when the page is opened the next time
 * (pp.tabs of this window, also from the old page when it was loaded again for an update; otherwise pp.vfx.tabs of this browser).
 */
import React, { useEffect, useRef, useState } from "react";
import { Contrast, Crosshair, LayoutGrid, Plus, Redo2, Undo2, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useStudioStore } from "@ui/store/studio-store";
import { menu } from "@ui/pp/files-ask";
import { closeTabs, copyEntries, eachEntry, newEffect, removeEntries, renameEntry } from "@ui/pp/files-acts";
import { NameBox } from "@ui/pp/files-Dock";
import { ppHooks } from "@ui/pp/files-hooks";
import { say } from "@ui/pp/texts-files";

const SS = "pp.tabs", LS = "pp.vfx.tabs", st = () => useStudioStore.getState();
const read = (s: Storage, k: string) => { try { const v = JSON.parse(s.getItem(k) || "null"); return Array.isArray(v?.paths) && v.paths.length ? v as { paths: string[]; active: string } : null; } catch { return null; } };

const was = read(sessionStorage, SS) || read(localStorage, LS);   // (now: as soon as the page has started it writes there itself)
ppHooks.firstTabs = async () => {
  const there = new Set<string>();
  eachEntry(st().entries, e => { if (e.type === "file") there.add(e.path); });
  const l = (was?.paths || []).filter(p => there.has(p)).slice(0, 20);
  for (const p of l) await st().openFile(p).catch(() => null);
  if (was && l.includes(was.active)) st().switchTab(was.active);
  return st().tabs.length > 0;
};
// the place for the AI's words: open when there is room for it, afterwards as he left it
{ const K = "pp.vfx.composer", v = localStorage.getItem(K); useStudioStore.setState({ composerOpen: v ? v === "1" : innerHeight >= 800 }); useStudioStore.subscribe((s, p) => { if (s.composerOpen !== p.composerOpen) try { localStorage.setItem(K, s.composerOpen ? "1" : "0"); } catch { /* only for now */ } }); }
let kept = "";
useStudioStore.subscribe(s => {
  if (!s.booted) return;
  const v = JSON.stringify({ paths: s.tabs.map(t => t.path), active: s.activePath });
  if (v === kept) return;
  kept = v;
  try { sessionStorage.setItem(SS, v); localStorage.setItem(LS, v); } catch { /* only for now */ }
});

export const FileTabs: React.FC = () => {
  useTranslation();
  const tabs = useStudioStore(s => s.tabs), active = useStudioStore(s => s.activePath), [naming, setNaming] = useState<string | null>(null), row = useRef<HTMLDivElement>(null);
  useEffect(() => { row.current?.querySelector(".v2-tab.active")?.scrollIntoView({ block: "nearest", inline: "nearest" }); }, [active, tabs.length]);
  return (
    <div ref={row} className="v2-tabs" role="tablist" onWheel={e => { if (row.current && !e.shiftKey) row.current.scrollLeft += e.deltaY; }}>
      {tabs.map(t => (
        <div key={t.path} role="tab" aria-selected={t.path === active} data-tab={t.path} className={`v2-tab ${t.path === active ? "active" : ""}`} title={t.path} onClick={() => t.path !== active && st().switchTab(t.path)}
          onDoubleClick={() => setNaming(t.path)} onMouseDown={e => { if (e.button === 1) e.preventDefault(); }} onAuxClick={e => { if (e.button === 1) void closeTabs(p => p === t.path); }}
          onContextMenu={e => { e.preventDefault(); menu(e.clientX, e.clientY, [{ text: say("rename"), run: () => setNaming(t.path) }, { text: say("copy"), run: () => copyEntries([t.path]) }, null, { text: say("closeTab"), run: () => closeTabs(p => p === t.path) }, { text: say("closeOthers"), off: tabs.length < 2, run: () => closeTabs(p => p !== t.path) }, null, { text: say("remove"), danger: true, run: () => removeEntries([t.path]) }]); }}>
          {naming === t.path ? <NameBox name={t.file.name} end={v => { setNaming(null); if (v !== null) void renameEntry(t.path, v); }} /> : <span className="v2-tab-name">{t.file.name || t.path}</span>}
          {(t.dirty || t.saveState === "error") && <span className={`v2-tab-dirty ${t.saveState === "error" ? "ppf-bad" : ""}`} title={say(t.saveState === "error" ? "saveBad" : "saveWait")} />}
          <button type="button" className="v2-tab-close" data-act="close-tab" title={say("closeTab")} aria-label={say("closeTab")} onClick={e => { e.stopPropagation(); void closeTabs(p => p === t.path); }}><X size={11} /></button>
        </div>
      ))}
      <button type="button" className="v2-btn icon sm ppf-plus" data-act="new-tab" title={say("newTab")} aria-label={say("newTab")} onClick={() => newEffect({ preset: "blank" })}><Plus size={13} /></button>
    </div>
  );
};

/** what upstream has in its 「…」 and is needed all the time */
export const FileTools: React.FC = () => {
  useTranslation();
  const t = useStudioStore(s => s.tabs.find(x => x.path === s.activePath)), grey = useStudioStore(s => s.whitebox), B = (p: { act: string; tip: string; off?: boolean; on?: boolean; run: () => void; children: React.ReactNode }) => <button type="button" className={`v2-btn icon ${p.on ? "active" : ""}`} data-act={p.act} title={p.tip} aria-label={p.tip} disabled={p.off} onClick={p.run}>{p.children}</button>;
  return (
    <>
      <span className={`ppf-saved ${t?.saveState === "error" ? "bad" : ""}`}>{!t ? "" : say(t.saveState === "error" ? "saveBad" : t.saveState === "saving" ? "saving" : t.dirty ? "saveWait" : "saveOk")}</span>
      {B({ act: "undo-edit", tip: say("undoHint"), off: !t?.undoStack.length, run: () => st().undo(), children: <Undo2 size={14} /> })}
      {B({ act: "redo-edit", tip: say("redoHint"), off: !t?.redoStack.length, run: () => st().redo(), children: <Redo2 size={14} /> })}
      {B({ act: "tidy", tip: say("tidyHint"), off: !t, run: () => st().autoLayoutNodes(), children: <LayoutGrid size={13} /> })}
      {B({ act: "fit", tip: say("fitHint"), off: !t, run: () => void window.dispatchEvent(new CustomEvent("vfx-fit-canvas")), children: <Crosshair size={14} /> })}
      {B({ act: "grey", tip: say("greyHint"), off: !t, on: grey, run: () => st().toggleWhitebox(), children: <Contrast size={14} /> })}
    </>
  );
};

export const NoFile: React.FC = () => { useTranslation(); const none = useStudioStore(s => s.booted && !s.activePath); return none ? <div className="ppf-nofile"><b>{say("noFileTitle")}</b><span>{say("noFileText")}</span><button type="button" className="v2-btn lime" onClick={() => newEffect({ preset: "curve" })}><Plus size={13} />{say("newEffect")}</button></div> : null; };
