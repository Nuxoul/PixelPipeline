/**
 * PixelPipeline: 「导出到引擎」, the main export (POST /api/pp/export/engine). The server draws the effect as it is in the tab, saved or not, AI-made layers too, and writes it into
 * projects/exports/<name>/<target>/. What he chose is remembered (localStorage, the same place as in the old page).
 */
import React, { useCallback, useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, FolderOpen, Gamepad2, Loader2, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useStudioStore } from "@ui/store/studio-store";
import { openFolder, useEscape } from "./export-notice";
import "./texts-export";

const KEY = "pp.engineExport.v1", TARGETS = ["generic", "roblox", "unity", "godot"] as const;
const DEFAULTS = { targets: [...TARGETS] as string[], layers: "auto", trim: "center", scale: 1, maxFrames: 0, padding: 2, trimFrames: true, roblox: { layout: "auto", maxTexture: 1024, pixelsPerStud: 6 }, unity: { pixelsPerUnit: 32 }, godot: { resDir: "res://pixel_vfx" } };
type Form = typeof DEFAULTS;
function remembered(): Form {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "{}") || {};
    return { ...DEFAULTS, ...s, targets: Array.isArray(s.targets) && s.targets.length ? s.targets : DEFAULTS.targets, roblox: { ...DEFAULTS.roblox, ...s.roblox }, unity: { ...DEFAULTS.unity, ...s.unity }, godot: { ...DEFAULTS.godot, ...s.godot } };
  } catch { return structuredClone(DEFAULTS); }
}
const ascii = (s: string) => String(s || "").replace(/[^A-Za-z0-9_]+/g, "_").replace(/^_+|_+$/g, "");

const KINDS: Record<string, string> = { body: "body", texture: "texture", trait: "trait", element: "element", palette: "palette" };
/** what the effect uses: things that aren't there any more, things an AI made */
function usedBy(file: any, registry: any) {
  const gone = new Set<string>(), ai = new Set<string>();
  const look = (n: any) => {
    if (!n || n.bypass) return;
    const id = n.data?.assetId, kind = KINDS[n.type];
    if (kind && id) { const a = registry?.get?.(kind, id); if (!a || a.id !== id) gone.add(n.data?.name || id); else if (a.aiGenerated) ai.add(a.name || id); }
    for (const c of n.data?.children || []) look(c);
  };
  for (const n of file?.graph?.nodes || []) look(n);
  return { gone: [...gone], ai: [...ai] };
}

/** a number that is taken when he is done typing */
const Num: React.FC<{ label: string; value: number; min: number; max: number; step?: number; name: string; set: (v: number) => void }> = ({ label, value, min, max, step = 1, name, set }) => {
  const [text, setText] = useState<string | null>(null);
  const take = () => { if (text !== null) { const v = Number(text); if (text.trim() && Number.isFinite(v)) set(Math.max(min, Math.min(max, Math.round(v / step) * step))); setText(null); } };
  return <label className="ppx-field"><span>{label}</span><input className="v2-input mono" type="number" name={name} min={min} max={max} step={step} value={text ?? value} onChange={e => setText(e.target.value)} onBlur={take} onKeyDown={e => { if (e.key === "Enter") take(); }} /></label>;
};

const EngineWindow: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { t: tt } = useTranslation(), t = (k: string, v?: Record<string, unknown>) => String(tt(`ppx.${k}`, v as any));
  const tab = useStudioStore(s => s.tabs.find(x => x.path === s.activePath) || null), registry = useStudioStore(s => s.registry), file: any = tab?.file;
  const [form, setForm] = useState<Form>(remembered), [name, setName] = useState(() => ascii(file?.name) || file?.name || "vfx"), [busy, setBusy] = useState(false), [done, setDone] = useState<any>(null), [bad, setBad] = useState("");
  const end = useRef<HTMLDivElement | null>(null), uses = useMemo(() => usedBy(file, registry), [file, registry]);
  const set = (p: Partial<Form>) => setForm(f => ({ ...f, ...p }));
  const close = useCallback(() => onClose(), [onClose]);
  useEscape(true, close);
  const pick = (key: "layers" | "trim", list: Array<[string, string]>) => <select className="v2-select" name={key} value={form[key]} onChange={e => set({ [key]: e.target.value } as any)}>{list.map(([v, l]) => <option key={v} value={v}>{t(l)}</option>)}</select>;

  const go = async () => {
    if (!form.targets.length) { setBad(t("needTarget")); return; }
    try { localStorage.setItem(KEY, JSON.stringify(form)); } catch { /* not remembered, that's all */ }
    setBusy(true); setBad(""); setDone(null);
    try {
      const now = useStudioStore.getState(), f = now.tabs.find(x => x.path === now.activePath)?.file;
      const r = await fetch("/api/pp/export/engine", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ file: f, options: { ...form, exportName: name.trim() } }) }), j = await r.json().catch(() => ({}));
      if (!j.ok) throw new Error(j.error || `HTTP ${r.status}`);
      setDone(j);
    } catch (err: any) { setBad(`${t("failed")}：${err.message || err}`); } finally { setBusy(false); setTimeout(() => end.current?.scrollIntoView({ block: "nearest" }), 50); }
  };

  const told = (d: any) => {
    const s = d.summary, hit = s.targets.find((x: any) => x.target === "roblox")?.hitTime ?? s.targets[0]?.hitTime ?? -1;
    return <>
      {s.targets.map((x: any) => {
        if (x.target === "roblox") { const [w, h] = x.textureSize || [x.texture, x.texture]; return <React.Fragment key="r"><div>{t("rbx", { layout: x.layout, w, h, cell: x.cell, size: x.less ? t("rbxDown", { n: x.less }) : t("rbxUp", { n: x.scale }), cells: x.cells || x.frames, frames: x.frames, studs: Number(x.sizeStuds).toFixed(1), layers: x.layers.join(" / ") })}</div>{(x.warnings || []).map((w2: string) => <div key={w2} className="ppx-warn" data-warning><AlertTriangle size={12} /><span>{w2}</span></div>)}</React.Fragment>; }
        if (x.target === "unity") return <div key="u">{t("unity", { frames: x.frames, fps: x.fps, ppu: x.ppu })}</div>;
        if (x.target === "godot") return <div key="g">{t("godot", { frames: x.frames, fps: x.fps, dir: x.resDir })}</div>;
        return <div key="x">{t("genericDone", { list: x.sheets.map((q: any) => `${q.image} (${q.size[0]}×${q.size[1]})`).join("、") })}</div>;
      })}
      {(s.trimmedStart > 0 || s.trimmedEnd > 0) && <div>{t("trimmed", { a: s.trimmedStart, b: s.trimmedEnd, from: s.sourceFrames, to: s.frames })}</div>}
      <div>{hit >= 0 ? t("hit", { t: hit }) : t("noHit")}</div>
      <div className="ppx-dim">{t("readme")}</div>
    </>;
  };

  return (
    <div className="v2-modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) close(); }}>
      <div className="v2-modal ppx-engine" role="dialog" aria-label={t("engine")}>
        <div className="v2-modal-head">
          <div className="ppx-title"><Gamepad2 size={15} /><b>{t("engine")}</b><span className="ppx-dim">{file?.name}</span></div>
          <button type="button" className="v2-btn icon sm" title={t("close")} onClick={close}><X size={13} /></button>
        </div>
        <div className="v2-modal-body ppx-form">
          <label className="ppx-row"><span>{t("name")}</span><input className="v2-input" name="exportName" autoFocus value={name} placeholder={t("nameHint")} title={t("nameHint")} onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing && !busy) go(); }} /></label>
          <div className="ppx-row"><span>{t("targets")}</span><div className="ppx-checks">{TARGETS.map(x => <label key={x} className={form.targets.includes(x) ? "on" : ""}><input type="checkbox" name={`t_${x}`} checked={form.targets.includes(x)} onChange={e => set({ targets: TARGETS.filter(y => (y === x ? e.target.checked : form.targets.includes(y))) })} />{x === "generic" ? t("generic") : x === "godot" ? "Godot 4" : x === "unity" ? "Unity" : "Roblox"}</label>)}</div></div>
          <label className="ppx-row"><span>{t("layers")}</span>{pick("layers", [["auto", "layersAuto"], ["merged", "layersMerged"], ["split", "layersSplit"]])}</label>
          <label className="ppx-row"><span>{t("trim")}</span>{pick("trim", [["center", "trimCenter"], ["none", "trimNone"]])}</label>
          <label className="ppx-row"><span>{t("empty")}</span><select className="v2-select" name="trimFrames" value={String(form.trimFrames !== false)} onChange={e => set({ trimFrames: e.target.value === "true" })}><option value="true">{t("emptyCut")}</option><option value="false">{t("emptyKeep")}</option></select></label>
          <div className="ppx-grid">
            <Num label={t("scale")} name="scale" value={form.scale} min={1} max={16} set={v => set({ scale: v })} />
            <Num label={t("maxFrames")} name="maxFrames" value={form.maxFrames} min={0} max={999} set={v => set({ maxFrames: v })} />
            <Num label={t("gap")} name="padding" value={form.padding} min={0} max={64} set={v => set({ padding: v })} />
          </div>
          <div className="ppx-dim">{t("scaleNote")}</div>
          {form.targets.includes("roblox") && <fieldset><legend>Roblox</legend><div className="ppx-grid">
            <label className="ppx-field"><span>{t("grid")}</span><select className="v2-select" name="r_layout" value={form.roblox.layout} onChange={e => set({ roblox: { ...form.roblox, layout: e.target.value } })}>{[["auto", "gridAuto"], ["2x2", "grid2"], ["4x4", "grid4"], ["8x8", "grid8"], ["custom", "gridCustom"]].map(([v, l]) => <option key={v} value={v}>{t(l)}</option>)}</select></label>
            <label className="ppx-field"><span>{t("maxTex")}</span><select className="v2-select" name="r_max" value={form.roblox.maxTexture} onChange={e => set({ roblox: { ...form.roblox, maxTexture: Number(e.target.value) } })}>{[1024, 512, 256].map(v => <option key={v} value={v}>{v}</option>)}</select></label>
            <Num label={t("perStud")} name="r_pps" value={form.roblox.pixelsPerStud} min={0.5} max={64} step={0.5} set={v => set({ roblox: { ...form.roblox, pixelsPerStud: v } })} />
          </div></fieldset>}
          {(form.targets.includes("unity") || form.targets.includes("godot")) && <fieldset><legend>Unity / Godot</legend><div className="ppx-grid two">
            <Num label={t("ppu")} name="u_ppu" value={form.unity.pixelsPerUnit} min={1} max={1024} set={v => set({ unity: { pixelsPerUnit: v } })} />
            <label className="ppx-field"><span>{t("godotDir")}</span><input className="v2-input mono" name="g_dir" value={form.godot.resDir} onChange={e => set({ godot: { resDir: e.target.value } })} /></label>
          </div></fieldset>}
          {uses.gone.length > 0 && <div className="ppx-warn" data-warning><AlertTriangle size={12} /><span>{t("missing", { list: uses.gone.join("、") })}</span></div>}
          {uses.ai.length > 0 && <div className="ppx-dim" data-ai>{t("aiLayers", { list: uses.ai.join("、") })}</div>}
          <div ref={end}>
            {bad && <div className="ppx-result bad" role="alert">{bad}</div>}
            {done && <div className="ppx-result" data-done><div className="ppx-ok"><CheckCircle2 size={14} /><b>{t("done", { n: done.files.length })}</b></div><code>{done.outDir}</code>{told(done)}</div>}
          </div>
        </div>
        <div className="v2-modal-foot">
          <span className="ppx-dim ppx-grow">{t("again")}</span>
          {done && <button type="button" className="v2-btn" data-act="open-folder" onClick={() => openFolder({ relDir: done.relDir })}><FolderOpen size={13} /><span>{t("openFolder")}</span></button>}
          <button type="button" className="v2-btn" onClick={close}>{t("close")}</button>
          <button type="button" className="v2-btn lime" data-act="engine-go" disabled={busy} onClick={go}>{busy ? <Loader2 size={13} className="v2-spin" /> : <Gamepad2 size={13} />}<span>{busy ? t("going") : t("go")}</span></button>
        </div>
      </div>
    </div>
  );
};

export default EngineWindow;
