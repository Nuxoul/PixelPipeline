/**
 * PixelPipeline: small windows and messages of our own, instead of the browser's confirm / prompt / alert. <FilesLayer/> is put next to the page once (main.tsx).
 *   done(text, undo?)     a message; with undo it has a button 撤销 for 15 seconds, and undoLast() (Ctrl+Z in a list) takes the last 30 back one by one
 *   inTurn(f)             the commands of the lists and their 撤销, one after the other (never one inside another)
 *   oops(err, key?)       what went wrong, in a sentence (err.whole: its message is the sentence)
 *   ask(title, text, yes) → true / false                        only for what can't be taken back
 *   askName(title, value) → text or null                        askFolder(folders, not) → a folder ("" = the top) or null
 *   menu(x, y, items)     the menu of a right click             items: { text, icon, run, danger, off } or null = a line
 *   windowOpen()          is there a window of ours or of upstream in front of the page?
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { create } from "zustand";
import { useTranslation } from "react-i18next";
import { Folder, Undo2, X } from "lucide-react";
import { say } from "@ui/pp/texts-files";

type Note = { id: number; text: string; bad?: boolean; undo?: () => unknown };
type Win = { title: string; text?: string; yes?: string; danger?: boolean; name?: string; folders?: string[]; not?: string[]; end: (v: any) => void };
export type Item = { text: string; icon?: React.ReactNode; run: () => unknown; danger?: boolean; off?: boolean } | null;
const useLayer = create<{ notes: Note[]; win: Win | null; menu: { x: number; y: number; items: Item[] } | null }>(() => ({ notes: [], win: null, menu: null }));

/** one command after the other: a folder isn't renamed while it is being copied */
let turn: Promise<unknown> = Promise.resolve();
export function inTurn<R>(f: () => Promise<R>): Promise<R> { const p = turn.then(f); turn = p.catch(() => null); return p; }

let n = 0;
const undos: Note[] = [];
const drop = (id: number) => useLayer.setState(s => ({ notes: s.notes.filter(x => x.id !== id) }));
function note(x: Omit<Note, "id">, ms: number) {
  const one = { ...x, id: ++n };
  useLayer.setState(s => ({ notes: [...s.notes.slice(-2), one] }));
  setTimeout(() => drop(one.id), ms);
  return one;
}
export function done(text: string, undo?: () => unknown) {
  const one = note({ text, undo }, undo ? 15000 : 3500);
  if (undo) { undos.push(one); undos.splice(0, undos.length - 30); }
}
export const whyOf = (err: any) => (err instanceof TypeError || /Failed to fetch|NetworkError/i.test(String(err?.message || err)) ? say("noServer") : String(err?.message || err));
export function oops(err: any, key = "failed", more = {}) { console.warn("[files]", err); note({ text: err?.whole ? err.message : say(key, { why: whyOf(err), ...more }), bad: true }, 8000); }
async function takeBack(x: Note) {
  drop(x.id);
  const at = undos.indexOf(x);
  if (at < 0) return;
  undos.splice(at, 1);
  try { if ((await x.undo!()) !== false) done(say("undone")); } catch (err) { oops(err); }
}
export const undoLast = () => void inTurn(async () => { const x = undos.at(-1); if (x) await takeBack(x); });   // (right after a command: that one, not the one before it)

const open = (w: Omit<Win, "end">) => new Promise<any>(ok => { useLayer.getState().win?.end(null); useLayer.setState({ menu: null, win: { ...w, end: v => { useLayer.setState({ win: null }); ok(v); } } }); });
export const ask = async (title: string, text: string, yes: string) => (await open({ title, text, yes, danger: true })) === true;
export const askName = (title: string, name = ""): Promise<string | null> => open({ title, name });
export const askFolder = (folders: string[], not: string[]): Promise<string | null> => open({ title: say("moveTitle"), folders, not });
export const menu = (x: number, y: number, items: Item[]) => useLayer.setState({ menu: { x, y, items } });
export const windowOpen = () => Boolean(useLayer.getState().win || document.querySelector(".v2-modal-backdrop, .ppf-mask"));

const Small: React.FC<{ w: Win }> = ({ w }) => {
  const [name, setName] = useState(w.name ?? ""), [folder, setFolder] = useState(""), first = useRef<any>(null), box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { const was = document.activeElement as HTMLElement | null; first.current?.focus(); first.current?.select?.(); return () => was?.isConnected ? was.focus({ preventScroll: true }) : undefined; }, []);
  const yes = () => w.end(w.name !== undefined ? name.trim() || null : w.folders ? folder : true);
  return (
    <div className="ppf-mask" onMouseDown={e => e.target === e.currentTarget && w.end(null)}>
      <div ref={box} className="v2-modal ppf-small" role="dialog" aria-label={w.title} data-ppf="small" onKeyDown={e => {
        e.stopPropagation();
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Escape") w.end(null);
        else if (e.key === "Enter" && !(e.target as HTMLElement).closest("[data-act=no]")) { e.preventDefault(); yes(); }
        else if (e.key === "Tab") { const all = [...box.current!.querySelectorAll<HTMLElement>("button, input")], at = all.indexOf(document.activeElement as HTMLElement); e.preventDefault(); all[(at + (e.shiftKey ? all.length - 1 : 1)) % all.length]?.focus(); }
      }}>
        <div className="v2-modal-head"><b>{w.title}</b></div>
        <div className="v2-modal-body">
          {w.text && <div className="ppf-text">{w.text}</div>}
          {w.name !== undefined && <input ref={first} className="v2-input ppf-wide" data-field="ppf-name" maxLength={60} value={name} onChange={e => setName(e.target.value)} />}
          {w.folders && <div className="ppf-folders">{["", ...w.folders].filter(f => !w.not!.includes(f)).map((f, i) => (
            <button key={f} ref={i ? undefined : first} type="button" className={`v2-pop-item ${f === folder ? "ppf-on" : ""}`} data-folder={f} style={{ paddingLeft: 8 + (f ? f.split("/").length : 0) * 14 }} onFocus={() => setFolder(f)} onClick={() => setFolder(f)} onDoubleClick={() => w.end(f)}>
              <Folder size={13} /><span>{f ? f.split("/").at(-1) : say("top")}</span></button>))}</div>}
        </div>
        <div className="v2-modal-foot">
          <button type="button" className="v2-btn" data-act="no" onClick={() => w.end(null)}>{say("cancel")}</button>
          <button type="button" ref={w.name === undefined && !w.folders ? first : undefined} className={`v2-btn ${w.danger ? "ppf-danger" : "lime"}`} data-act="yes" disabled={w.name !== undefined && !name.trim()} onClick={yes}>{w.yes || (w.folders ? say("moveHere") : say("ok"))}</button>
        </div>
      </div>
    </div>
  );
};

const Menu: React.FC<{ m: { x: number; y: number; items: Item[] } }> = ({ m }) => {
  const ref = useRef<HTMLDivElement>(null), [at, setAt] = useState({ left: m.x, top: m.y }), shut = () => useLayer.setState(s => (s.menu === m ? { menu: null } : s));
  useLayoutEffect(() => {
    const r = ref.current!.getBoundingClientRect();
    setAt({ left: Math.max(4, Math.min(m.x, innerWidth - r.width - 6)), top: Math.max(4, Math.min(m.y, innerHeight - r.height - 6)) });
    const was = document.activeElement as HTMLElement | null;
    ref.current!.querySelector<HTMLElement>("button:not(:disabled)")?.focus({ preventScroll: true });
    const out = (e: Event) => { if (!ref.current?.contains(e.target as Node)) shut(); }, gone = (e: Event) => { if (e.target === window) shut(); };
    window.addEventListener("pointerdown", out, true); window.addEventListener("wheel", out, true); window.addEventListener("blur", gone);
    return () => { window.removeEventListener("pointerdown", out, true); window.removeEventListener("wheel", out, true); window.removeEventListener("blur", gone); if (was?.isConnected && (document.activeElement === document.body || !document.activeElement)) was.focus({ preventScroll: true }); };
  }, [m]);
  return (
    <div ref={ref} className="v2-ctx-menu ppf-menu" role="menu" style={at} onContextMenu={e => e.preventDefault()} onKeyDown={e => {
      e.stopPropagation();
      const all = [...ref.current!.querySelectorAll<HTMLElement>("button:not(:disabled)")], i = all.indexOf(document.activeElement as HTMLElement);
      if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); shut(); } else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); all[(i + (e.key === "ArrowDown" ? 1 : all.length - 1)) % all.length]?.focus(); }
    }}>
      {m.items.map((it, i) => (it ? <button key={i} type="button" role="menuitem" className={`v2-pop-item ${it.danger ? "danger" : ""}`} disabled={it.off} onClick={() => { shut(); void it.run(); }}>{it.icon}<span>{it.text}</span></button> : <div key={i} className="v2-pop-sep" />))}
    </div>
  );
};

export const FilesLayer: React.FC<{ children?: React.ReactNode }> = ({ children }) => {
  useTranslation();
  const { notes, win, menu: m } = useLayer();
  return (
    <>
      {children}
      {m && <Menu key={`${m.x},${m.y},${m.items.length}`} m={m} />}
      {win && <Small key={win.title + (win.name || "")} w={win} />}
      <div className="ppf-notes" aria-live="polite">
        {notes.map(x => (
          <div key={x.id} className={`ppf-note ${x.bad ? "bad" : ""}`}>
            <span>{x.text}</span>
            {x.undo && <button type="button" className="v2-btn sm" data-act="undo" onClick={() => inTurn(() => takeBack(x))}><Undo2 size={12} />{say("undo")}</button>}
            <button type="button" className="ppf-x" aria-label={say("close")} onClick={() => drop(x.id)}><X size={12} /></button>
          </div>
        ))}
      </div>
    </>
  );
};

/** a window that stays in front until it is closed: Esc, the cross, a click beside it. Keys in it don't reach the page */
export const Window: React.FC<{ title: string; about?: string; wide?: number; onClose: () => void; foot?: React.ReactNode; children: React.ReactNode; name: string }> = ({ title, about, wide = 620, onClose, foot, children, name }) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { const was = document.activeElement as HTMLElement | null; ref.current?.focus(); return () => { if (was?.isConnected) was.focus({ preventScroll: true }); }; }, []);
  return (
    <div className="ppf-mask" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div ref={ref} tabIndex={-1} className="v2-modal ppf-window" role="dialog" aria-label={title} data-ppf={name} style={{ maxWidth: wide }} onKeyDown={e => { e.stopPropagation(); if (e.key === "Escape") onClose(); }}>
        <div className="v2-modal-head"><div><b>{title}</b>{about && <span className="ppf-about">{about}</span>}</div><button type="button" className="v2-btn icon sm" aria-label={say("close")} onClick={onClose}><X size={14} /></button></div>
        <div className="v2-modal-body">{children}</div>
        {foot && <div className="v2-modal-foot">{foot}</div>}
      </div>
    </div>
  );
};
