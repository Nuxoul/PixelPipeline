/** PixelPipeline: under the stage: who is on it, what can be seen, and why an effect can't be drawn (StageViewport.tsx) */
import React, { useEffect, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useStudioStore } from "@ui/store/studio-store";
import "./stage.css";
import { MODES, modeOf } from "./stage-draw";
import { rigState, setRig } from "./stage-rig";
import { STAGE_SCENES } from "./stage-scenes.js";
import { clampHeight, REF_MAX, REF_MIN, useStage } from "./stage-state";
import "./texts-stage";

const RigBar: React.FC = () => {
  const { t } = useTranslation();
  useStage(s => s.v);
  useStudioStore(s => s.activePath);
  const r = rigState();
  if (!r) return null;
  const who = r.failed ? t("ppStage.rigNone") : !r.ready ? t("ppStage.rigWait") : !r.here ? t("ppStage.rigElsewhere", { name: r.name }) : t(r.frame ? "ppStage.rigFrame" : "ppStage.rigNoFrame", { name: r.name, action: r.action, n: r.frame });
  return (
    <div className="pp-rig-bar">
      <span className="pp-rig-who" title={r.ready && r.here ? t("ppStage.rigHint", { name: r.name, action: r.action }) : who}>{who}</span>
      <div className="pp-seg">
        <button type="button" data-pp-rig="figure" className={r.on ? "on" : ""} disabled={!r.ready && !r.failed} title={t("ppStage.rigFigureHint")} onClick={() => setRig(true)}>{t("ppStage.rigFigure")}</button>
        <button type="button" data-pp-rig="plain" className={r.on ? "" : "on"} title={t("ppStage.rigPlainHint")} onClick={() => setRig(false)}>{t("ppStage.rigPlain")}</button>
      </div>
    </div>
  );
};

/** a number that counts while it is typed, as far as it is one */
const Height: React.FC<{ value: number; title: string; onChange: (v: number) => void }> = ({ value, title, onChange }) => {
  const [text, setText] = useState(String(value));
  useEffect(() => { setText(String(value)); }, [value]);
  return (
    <input type="number" className="v2-input mono pp-num" min={REF_MIN} max={REF_MAX} step={1} value={text} title={title} aria-label={title}
      onChange={e => { setText(e.target.value); const n = Number(e.target.value); if (e.target.value !== "" && n >= REF_MIN && n <= REF_MAX) onChange(n); }}
      onBlur={() => { const n = clampHeight(text === "" ? value : text); setText(String(n)); onChange(n); }} />
  );
};

export const StageControls: React.FC = () => {
  const { t } = useTranslation();
  const { view, ref, more, trouble, setView, setRef, setMore } = useStage();
  useStage(s => s.v);
  const file = useStudioStore(s => s.tabs.find(x => x.path === s.activePath)?.file || null), frames = useStudioStore(s => s.clipRuntime.render?.frameCount || 20);
  const updateStageSetting = useStudioStore(s => s.updateStageSetting), mutateActiveFile = useStudioStore(s => s.mutateActiveFile);
  if (!file) return null;
  const r = rigState(), him = Boolean(r?.ready && r.on && r.here), game = view === "game" || him, zoom = Math.max(1, Math.min(3, Math.round(Number(file.stage?.zoom ?? 2)) || 2)), trigger = file.stage?.triggerFrame ?? 6;
  return (
    <div className="pp-stage-set">
      {trouble && <div className="pp-trouble" role="status">{trouble.text}</div>}
      <RigBar />
      <div className="pp-row">
        {!him && (
          <div className="pp-seg">
            <button type="button" data-pp-view="game" className={view === "game" ? "on" : ""} title={t("ppStage.gameViewHint")} onClick={() => setView("game")}>{t("ppStage.gameView")}</button>
            <button type="button" data-pp-view="plain" className={view === "plain" ? "on" : ""} title={t("ppStage.plainViewHint")} onClick={() => setView("plain")}>{t("ppStage.plainView")}</button>
          </div>
        )}
        {game && !him && (
          <label className="pp-check" title={t("ppStage.figureHint")}>
            <input type="checkbox" data-pp="ref-show" checked={ref.show} onChange={e => setRef({ show: e.target.checked })} />
            <span>{t("ppStage.figure")}</span>
          </label>
        )}
        {game && !him && ref.show && <Height value={ref.height} title={t("ppStage.figureHeight")} onChange={height => setRef({ height })} />}
        {him && <span className="pp-lbl">{t("ppStage.zoom")}</span>}
        {game && (
          <select className="v2-select pp-zoom" data-pp="zoom" title={t("ppStage.zoom")} aria-label={t("ppStage.zoom")} value={zoom} onChange={e => updateStageSetting({ zoom: Number(e.target.value) })}>
            {[1, 2, 3].map(z => <option key={z} value={z}>{z}×</option>)}
          </select>
        )}
        {game && <button type="button" data-pp="more" className={`v2-btn icon sm pp-more ${more ? "active" : ""}`} title={t("ppStage.more")} aria-label={t("ppStage.more")} aria-expanded={more} onClick={() => setMore(!more)}>{more ? <ChevronUp size={12} /> : <ChevronDown size={12} />}</button>}
      </div>
      {game && more && (
        <>
          <div className="pp-row">
            <label className="pp-pick">
              <span className="pp-lbl">{t("ppStage.scene")}</span>
              <select className="v2-select" data-pp="scene" value={file.stage?.scene || "cathedral"} onChange={e => updateStageSetting({ scene: e.target.value })}>
                {STAGE_SCENES.map((s: string) => <option key={s} value={s}>{t(`ppStage.scenes.${s}`)}</option>)}
              </select>
            </label>
            <label className="pp-pick" title={t("ppStage.modeHint")}>
              <span className="pp-lbl">{t("ppStage.mode")}</span>
              <select className="v2-select" data-pp="mode" value={modeOf(file)} onChange={e => { const type = e.target.value; mutateActiveFile(f => { f.anchor = { ...(f.anchor || {}), type }; }, { pushUndo: true, rebake: "none" }); }}>
                {MODES.map(m => <option key={m} value={m}>{t(`ppStage.modes.${m}`)}</option>)}
              </select>
            </label>
          </div>
          {!him && (
            <label className="pp-row" title={t("ppStage.triggerHint")}>
              <span className="pp-lbl">{t("ppStage.trigger")}</span>
              <input type="range" data-pp="trigger" min={0} max={Math.max(1, frames - 1, trigger)} step={1} value={trigger} onChange={e => updateStageSetting({ triggerFrame: Number(e.target.value) })} />
              <span className="pp-val mono">{t("ppStage.triggerFrame", { n: trigger + 1 })}</span>
            </label>
          )}
        </>
      )}
    </div>
  );
};
