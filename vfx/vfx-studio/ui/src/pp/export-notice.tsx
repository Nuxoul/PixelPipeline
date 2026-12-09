/**
 * PixelPipeline: what became of an export. A line at the bottom that stays long enough to press its button, and a small window when something has to be done (no ffmpeg).
 *   saved(label, path, more?)  it is in the export folder          making()  the MP4 takes a moment
 *   mp4Failed(err)             in plain words, what to do           writeFailed(err)
 *   onBlack(rgba)              what a film without transparency needs (a Mac makes transparent ones)
 */
import React, { useEffect, useState } from "react";
import { FolderOpen, Loader2, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { create } from "zustand";
import { getHostBridge } from "@ui/bridge/index";
import { useStudioStore } from "@ui/store/studio-store";
import { overBlack } from "@sdk/export/pp-film.js";
import { tx } from "./texts-export";

interface Line { text: string; sub?: string; busy?: boolean; bad?: boolean; folder?: boolean }
interface Notes { line: Line | null; ffmpeg: boolean; film: string }
export const useNotes = create<Notes>(() => ({ line: null, ffmpeg: false, film: "" }));
let timer: ReturnType<typeof setTimeout> | null = null;
export function say(line: Line | null, ms = 9000) {
  if (timer) clearTimeout(timer);
  useNotes.setState({ line });
  timer = line && !line.busy ? setTimeout(() => useNotes.setState({ line: null }), ms) : null;
}

export const isMac = /mac/i.test(navigator.platform || "");
export const onBlack = (rgba: Uint8ClampedArray) => (isMac ? rgba : overBlack(rgba));
export const making = () => say({ text: tx("making"), busy: true });
export const saved = (label: string, path: string, more = "") => say({ text: tx("saved", { label }), sub: [path, more].filter(Boolean).join(" · "), folder: true });
export const writeFailed = (err: any) => say({ text: tx("writeFailed", { why: err?.message || String(err) }), bad: true }, 15000);
export function mp4Failed(err: any) {
  const why = err?.message || String(err);
  if (/没有 ffmpeg|ENOENT/i.test(why)) { say(null); useNotes.setState({ ffmpeg: true }); return; }
  say({ text: tx("mp4Failed"), sub: why.slice(0, 300), bad: true }, 15000);
}

/** the export folder of the settings → false = not taken, and said why */
export async function saveFolder(exportDir: string, alsoBrowserDownload: boolean): Promise<boolean> {
  const st = useStudioStore.getState();
  try {
    const studioSettings = await getHostBridge().saveSettings!({ exportDir, alsoBrowserDownload });
    useStudioStore.setState({ studioSettings });
    st.showToast(exportDir ? tx("folderSaved", { dir: studioSettings.exportDir }) : tx("folderDefault"));
    return true;
  } catch (err: any) { say({ text: err.message || String(err), bad: true }, 12000); return false; }
}

/** the OS window with the files. what: { relDir } under projects/, or { exports: true } */
export async function openFolder(what: Record<string, unknown>) {
  try {
    const r = await fetch("/api/pp/open-folder", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(what) }), j = await r.json();
    if (!j.ok) throw new Error(j.error || `HTTP ${r.status}`);
  } catch (err: any) { say({ text: tx("folderGone", { why: err.message }), bad: true }); }
}

/** Escape closes it, and only it */
export function useEscape(open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const on = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); } };
    window.addEventListener("keydown", on, true);
    return () => window.removeEventListener("keydown", on, true);
  }, [open, close]);
}

const WINGET = "winget install Gyan.FFmpeg";
export const CopyButton: React.FC<{ text: string; className?: string }> = ({ text, className = "v2-btn sm" }) => {
  const { t } = useTranslation(), [done, setDone] = useState(false);
  return (
    <button type="button" className={className} disabled={!text} onClick={() => navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1200); }, () => {})}>
      {done ? t("ppx.copied") : t("ppx.copy")}
    </button>
  );
};

export const ExportNotes: React.FC = () => {
  const { t } = useTranslation(), { line, ffmpeg } = useNotes(), shut = React.useCallback(() => useNotes.setState({ ffmpeg: false }), []);
  useEscape(ffmpeg, shut);
  return (
    <>
      {line && (
        <div className={`ppx-note ${line.bad ? "bad" : ""}`} role="status">
          {line.busy && <Loader2 size={14} className="v2-spin" />}
          <div className="ppx-note-text"><b>{line.text}</b>{line.sub && <span className="mono">{line.sub}</span>}</div>
          {line.folder && <button type="button" className="v2-btn sm" onClick={() => openFolder({ exports: true })}><FolderOpen size={12} /><span>{t("ppx.openFolder")}</span></button>}
          {!line.busy && <button type="button" className="v2-btn icon sm" title={t("ppx.close")} onClick={() => say(null)}><X size={12} /></button>}
        </div>
      )}
      {ffmpeg && (
        <div className="v2-modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) shut(); }}>
          <div className="v2-modal ppx-small" role="dialog" aria-label={t("ppx.noFfmpeg")}>
            <div className="v2-modal-head"><b>{t("ppx.noFfmpeg")}</b><button type="button" className="v2-btn icon sm" title={t("ppx.close")} onClick={shut}><X size={13} /></button></div>
            <div className="v2-modal-body ppx-words"><p>{t("ppx.noFfmpeg1")}</p><p>{t("ppx.noFfmpeg2")}</p><div className="ppx-cmd"><code>{WINGET}</code><CopyButton text={WINGET} /></div></div>
            <div className="v2-modal-foot">
              <button type="button" className="v2-btn" onClick={() => { shut(); window.dispatchEvent(new CustomEvent("vfx-trigger-export", { detail: { format: "png" } })); }}>{t("ppx.pngInstead")}</button>
              <button type="button" className="v2-btn lime" onClick={shut}>{t("ppx.gotIt")}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
