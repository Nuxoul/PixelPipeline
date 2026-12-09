/**
 * PixelPipeline: the export at the top of the page. 「导出到引擎」 is the main one, a button of its own; beside it what is for looking at: a PNG (upstream's window), an MP4, the sound.
 * (TopWorkspaceBar.tsx shows this in place of upstream's one menu; StageViewport.tsx still does the work for PNG, MP4 and WAV.)
 */
import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Film, FolderOpen, Gamepad2, Image, Music } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useStudioStore } from "@ui/store/studio-store";
import EngineWindow from "./export-engine";
import { ExportNotes, openFolder } from "./export-notice";
import "./texts-export";
import "./export.css";

export const ExportButtons: React.FC = () => {
  const { t } = useTranslation(), has = useStudioStore(s => Boolean(s.activePath && s.tabs.some(x => x.path === s.activePath))), baked: any = useStudioStore(s => s.clipRuntime.baked), drawn = useStudioStore(s => Boolean(s.clipRuntime.render));
  const [engine, setEngine] = useState(false), [menu, setMenu] = useState(false), box = useRef<HTMLDivElement | null>(null);
  const loud = React.useMemo(() => { const l = baked?.wetL; if (!l) return false; for (let i = 0; i < l.length; i++) if (Math.abs(l[i]) > 1e-4) return true; return false; }, [baked]);
  useEffect(() => {
    if (!menu) return;
    const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setMenu(false); }, esc = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(false); };
    window.addEventListener("pointerdown", out, true); window.addEventListener("keydown", esc);
    return () => { window.removeEventListener("pointerdown", out, true); window.removeEventListener("keydown", esc); };
  }, [menu]);
  const start = (format: string) => {
    setMenu(false);
    // (upstream's PNG window is part of the right side: that has to be there)
    const st = useStudioStore.getState(), shut = format === "png" && !st.rightDockOpen;
    if (shut) st.toggleRightDock();
    setTimeout(() => window.dispatchEvent(new CustomEvent("vfx-trigger-export", { detail: { format } })), shut ? 60 : 0);
  };
  const item = (format: string, icon: React.ReactNode, name: string, about: string, off = false) => <button type="button" className="ppx-item" data-export={format} disabled={off} onClick={() => start(format)}>{icon}<span><b>{t(`ppx.${name}`)}</b><small>{t(`ppx.${about}`)}</small></span></button>;
  return (
    <>
      <button type="button" className="v2-btn lime" data-act="engine" disabled={!has} title={has ? t("ppx.engineHint") : t("ppx.needFile")} onClick={() => { setMenu(false); setEngine(true); }}><Gamepad2 size={13} /><span>{t("ppx.engine")}</span></button>
      <div ref={box} style={{ position: "relative" }}>
        <button type="button" className={`v2-btn ${menu ? "active" : ""}`} data-act="more-exports" disabled={!has} title={has ? t("ppx.moreHint") : t("ppx.needFile")} onClick={() => setMenu(o => !o)}><span>{t("ppx.more")}</span><ChevronDown size={12} /></button>
        {menu && (
          <div className="v2-pop-menu ppx-menu">
            {item("png", <Image size={15} />, "png", "pngAbout", !drawn)}
            {item("mp4", <Film size={15} />, "mp4", "mp4About", !drawn)}
            {item("wav", <Music size={15} />, "wav", loud ? "wavAbout" : "wavNone", !loud)}
            <div className="v2-pop-sep" />
            <button type="button" className="ppx-item" data-act="open-exports" onClick={() => { setMenu(false); openFolder({ exports: true }); }}><FolderOpen size={15} /><span><b>{t("ppx.openExports")}</b></span></button>
            <div className="ppx-dim ppx-menu-note">{t("ppx.notForEngine")}</div>
          </div>
        )}
      </div>
      {createPortal(<>{engine && has && <EngineWindow onClose={() => setEngine(false)} />}<ExportNotes /></>, document.body)}
    </>
  );
};
