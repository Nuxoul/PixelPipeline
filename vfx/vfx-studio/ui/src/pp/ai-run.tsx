/**
 * PixelPipeline: what we add to a generation (PromptComposer.tsx and SketchShapeModal.tsx are upstream's).
 *   generate(payload, onEvent, signal)   upstream's call; here it is also counted (requests), and why something is written again is said in plain words
 *   whyOf(result | error)                the sentence for him
 *   placeResult(result)                  a projectile, a looping state, a brush or a palette (upstream's page only makes bodies, traits and elements)
 *   <AiKinds/> <AiCost/> <AiFailure/> <AiTrace/> <AiCopy/>   the parts of the page
 */
import React, { useEffect, useRef, useState } from "react";
import { AlertTriangle, Settings } from "lucide-react";
import { useTranslation } from "react-i18next";
import { create } from "zustand";
import { getHostBridge } from "@ui/bridge/index";
import i18n from "@ui/i18n";
import { useStudioStore } from "@ui/store/studio-store";
import { channelOf, costOf, openAiSettings } from "./ai-channel";
import { lookWords, plainWhy, type Why } from "./ai-words";
import { CopyButton } from "./export-notice";
import { tx } from "./texts-export";
import "./export.css";

export type MoreKind = "projectile_cfg" | "emitter_cfg" | "texture" | "palette";
const MORE: Array<[MoreKind, string]> = [["projectile_cfg", "projectile"], ["emitter_cfg", "emitter"], ["texture", "texture"], ["palette", "palette"]];
interface Run { kind: MoreKind | null; sound: boolean; running: boolean; used: number; why: Why | null; note: string; jobId: string; canHandoff: boolean; handing: boolean; thinking: string; code: string; log: string[]; started: number }
const empty = { used: 0, why: null, note: "", jobId: "", canHandoff: false, handing: false, thinking: "", code: "", log: [] as string[] };
export const useAiRun = create<Run>(() => ({ kind: null, sound: false, running: false, started: 0, ...empty }));
const set = useAiRun.setState, get = useAiRun.getState;

export async function generate(payload: Record<string, any>, onEvent: (ev: any) => void, signal?: AbortSignal): Promise<any> {
  set({ ...empty, running: true, started: Date.now(), thinking: String(payload.resumeThinking || "") });
  const note = (text: string) => { const l = get().log, line = `+${((Date.now() - get().started) / 1000).toFixed(1)}s  ${text}`; if (!l.length || l[l.length - 1].split("  ").slice(1).join("  ") !== text) set({ log: [...l.slice(-120), line] }); };
  const failed = (message: unknown) => { const why = plainWhy(message); set({ why }); note(why.text); return why; };
  try {
    const r: any = await getHostBridge().generateAssetStream(payload, (ev: any) => {
      if (ev.type === "requests") { set({ used: ev.count }); return; }
      if (ev.type === "meta" && ev.jobId) { set({ jobId: ev.jobId }); if (ev.model) note(ev.model); }
      if (ev.thinkingDelta) set(s => ({ thinking: (s.thinking + ev.thinkingDelta).slice(-24000) }));
      if (ev.codeDelta) set(s => ({ code: (s.code + ev.codeDelta).slice(-32000) }));
      if (ev.stage === "thinking") set({ canHandoff: true }); else if (ev.stage && /streaming|handoff|llm_wait|parallel|blueprint_ready|sandbox/.test(ev.stage)) set({ canHandoff: false, handing: false });
      const again = ev.status === "retry" || (ev.stage === "retry" && !ev.partId), over = ev.status === "error";
      if ((again || over) && ev.reason) {
        const text = tx(again ? "retry" : "partFailed", { name: ev.partName || tx("wholeThing"), n: ev.attempt || 1, why: lookWords(ev.reason) || plainWhy(ev.reason).text });
        note(text); onEvent({ ...ev, reason: lookWords(ev.reason) || ev.reason }); onEvent({ type: "progress", text });
        return;
      }
      if (ev.stage === "retry") return;
      if (ev.text && ev.type !== "part_status" && !/streaming|thinking/.test(ev.stage || "")) note(ev.text);
      onEvent(ev);
    }, signal);
    if (!r?.ok) { if (r?.resumeDraft?.thinkingText && r.resumeDraft.thinkingText.length > get().thinking.length) set({ thinking: r.resumeDraft.thinkingText }); failed(r?.cancelled ? "已取消生成" : r?.error); }
    return r;
  } catch (err: any) { failed(err?.name === "AbortError" ? "已取消生成" : err); throw err; } finally { set({ running: false, canHandoff: false, handing: false, jobId: "" }); }
}
export const whyOf = (x: any) => plainWhy(x?.ok === false ? (x.cancelled ? "已取消生成" : x.error) : x).text;

/** parts that were let in although the checks weren't happy, or that aren't there: said under the box */
export function lookNote(r: any) {
  const bad = new Set<string>();
  for (const p of r?.parts || (r?.meta ? [r] : [])) { const l = p?.meta?.look; if (l?.issues) for (const i of l.issues) { const w = lookWords(i); if (w) bad.add(w); } }
  const lost = (r?.partialErrors || []).map((e: string) => { const i = e.indexOf(": "); return tx("partFailed", { name: e.slice(0, i), why: lookWords(e) || plainWhy(e.slice(i + 2)).text }); });
  set({ note: [...lost, bad.size ? tx("lookNote", { what: [...bad].join("，") }) : ""].filter(Boolean).join(" ") });
}

const num = (v: any, lo: number, hi: number, or: number) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : or; }, one = (v: any, list: string[], or: string) => (list.includes(v) ? v : or), words = (v: any, or: string) => String(v || "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 40) || or;
/** → what was said, null = not one of ours. The numbers come from an AI: only the fields there are, in their range */
export async function placeResult(r: any): Promise<string | null> {
  const kind = r?.targetKind as string, st = useStudioStore.getState(), d = r?.data || {};
  if (!MORE.some(([k]) => k === kind)) return null;
  const fill = (id: string | null, data: Record<string, any>) => { if (id) useStudioStore.getState().mutateActiveFile(f => { const n = f.graph.nodes.find(x => x.id === id); if (n) n.data = { ...n.data, ...data }; }, { pushUndo: false, rebake: "full" }); };
  if (kind === "palette") {
    if (!Array.isArray(d.colors) || d.colors.length !== 7 || !d.colors.every((c: any) => /^#[0-9a-f]{6}$/i.test(c))) return tx("badAnswer");
    const pal = { id: String(d.id), type: "palette", name: words(d.name, tx("palette")), description: words(d.description, ""), colors: d.colors, custom: true, aiGenerated: true }, customPalettes = [pal, ...st.customPalettes.filter((p: any) => p.id !== pal.id)];
    await getHostBridge().saveCatalog({ hidden: st.hiddenNodes, customPalettes });
    useStudioStore.setState({ customPalettes });
    await st.reloadGeneratedManifest({ rebake: false });
    useStudioStore.getState().spawnNode("palette", pal.id);
    return tx("madePalette", { name: pal.name });
  }
  if (kind === "projectile_cfg") {
    const start = Math.round(num(d.frameStart, 0, 60, 1)), name = words(d.name, tx("projectile"));
    fill(st.spawnNode("projectile", null), { name, shape: one(d.shape, ["orb", "arrow", "bolt", "shard"], "orb"), path: one(d.path, ["arc", "linear", "wave", "curve"], "arc"), easing: one(d.easing, ["linear", "accel", "easeOut", "easeInOut"], "linear"), arcHeight: num(d.arcHeight, -80, 80, 16), waveAmp: num(d.waveAmp, 0, 60, 10), waveCycles: num(d.waveCycles, 0, 8, 2), frameStart: start, frameEnd: Math.round(num(d.frameEnd, start + 3, 90, start + 14)), headRadius: num(d.headRadius, 1, 24, 6), trailLen: num(d.trailLen, 0, 1, 0.45) });
    return tx("madeProjectile", { name });
  }
  if (kind === "emitter_cfg") {
    const name = words(d.name, tx("emitter"));
    fill(st.spawnNode("emitter", null), { name, pattern: one(d.pattern, ["shield", "orbit", "rise", "frost", "heal"], "orbit"), count: Math.round(num(d.count, 1, 64, 14)), radius: num(d.radius, 4, 60, 26), squash: num(d.squash, 0.1, 1.5, 0.45), cycles: Math.round(num(d.cycles, 1, 6, 1)), size: num(d.size, 0.5, 8, 2.4) });
    return tx("madeEmitter", { name });
  }
  // a brush lies on a ribbon
  if (!r.entry?.id) return tx("badAnswer");
  await st.reloadGeneratedManifest({ rebake: false });
  if (r.edited) { useStudioStore.getState().rebakeActive(); return String(i18n.t("composer.toastEditApplied")); }
  fill(useStudioStore.getState().spawnNode("ribbon", null), { name: r.entry.name, brushId: r.entry.id });
  return tx("madeTexture", { name: r.entry.name });
}

// ─── the parts of the page ─────────────────────────────────────────────────────

/** what else can be made, next to upstream's three */
export const AiKinds: React.FC<{ off: boolean }> = ({ off }) => {
  const { t } = useTranslation(), kind = useAiRun(s => s.kind), running = useAiRun(s => s.running);
  return <div className="ppx-kinds"><span className="ppx-dim">{t("ppx.kindsMore")}</span><div className="v2-create-seg">{MORE.map(([k, name]) => <button key={k} type="button" data-kind={k} disabled={off || running} className={`v2-create-seg-btn ${!off && kind === k ? "active" : ""}`} title={String(t(`ppx.${name}Hint`))} onClick={() => set({ kind: kind === k ? null : k })}>{t(`ppx.${name}`)}</button>)}</div></div>;
};
export const moreHint = (kind: MoreKind | null) => { const m = MORE.find(([k]) => k === kind); return m ? tx(`${m[1]}Hint`) : ""; };

/** before: how many requests it will be; meanwhile and afterwards: how many it was */
export const AiCost: React.FC<{ kind: string; edit?: boolean; sketch?: boolean }> = ({ kind, edit = false, sketch = false }) => {
  const { t } = useTranslation(), { running, used } = useAiRun(), config = useStudioStore(s => s.aiConfig), go = useStudioStore(s => s.setActiveSection), c = costOf({ kind, edit, sketch }), ch = channelOf(config);
  return (
    <div className="ppx-cost" data-cost>
      {!ch.ready ? <button type="button" className="ppx-link" onClick={() => openAiSettings(go)}>{ch.what} {t("ppx.goSettings")}</button>
        : <><span title={c.about}>{running ? t("ppx.used", { n: used }) : `${t("ppx.cost", { n: c.n })}${t("ppx.costMost", { most: c.most })}`}</span>{!running && used > 0 && <span data-used={used}>{t("ppx.usedAll", { n: used })}</span>}<button type="button" className="ppx-link" title={String(t("ppx.goSettings"))} onClick={() => openAiSettings(go)}>{ch.what}</button></>}
    </div>
  );
};

/** why it didn't work, whole, with what helps */
export const AiFailure: React.FC = () => {
  const { t } = useTranslation(), { why, note, running } = useAiRun(), go = useStudioStore(s => s.setActiveSection);
  if (note && !why && !running) return <div className="ppx-fail soft" role="status" data-note><AlertTriangle size={14} /><div className="ppx-probe"><span>{note}</span></div><button type="button" className="v2-btn icon sm" title={String(t("ppx.close"))} onClick={() => set({ note: "" })}>×</button></div>;
  if (!why || running || why.text === tx("why.cancelled")) return null;
  return (
    <div className="ppx-fail" role="alert"><AlertTriangle size={14} />
      <div className="ppx-probe"><span>{why.text}</span>{why.raw && why.raw !== why.text && <details><summary>{t("ppx.raw")}</summary><span className="mono">{why.raw.slice(0, 900)}</span></details>}</div>
      {why.todo && <button type="button" className="v2-btn sm" onClick={() => openAiSettings(go)}><Settings size={12} /><span>{t("ppx.goSettings")}</span></button>}
      <button type="button" className="v2-btn icon sm" title={String(t("ppx.close"))} onClick={() => set({ why: null })}>×</button>
    </div>
  );
};

/** the brush of a ribbon (InspectorPanel.tsx): which one, and what an AI wrote can be changed by it and taken back */
export const AiBrush: React.FC<{ node: any }> = ({ node }) => {
  const { t } = useTranslation(), registry = useStudioStore(s => s.registry), change = useStudioStore(s => s.mutateActiveFile), reload = useStudioStore(s => s.reloadGeneratedManifest), showToast = useStudioStore(s => s.showToast), made = useStudioStore(s => s.generatedManifest);
  const wired = useStudioStore(s => Boolean(s.tabs.find(x => x.path === s.activePath)?.file.graph.wires.some(w => w.to === node?.id && w.port === "texture"))), ribbon = node?.type === "ribbon" || node?.type === "curve";
  if (!ribbon && node?.type !== "texture") return null;
  const id = ribbon ? node.data?.brushId || "crescent_blade" : node.data?.assetId, def = registry?.get?.("texture", id), list: any[] = registry?.list?.("texture") || [], entry = made.find((m: any) => m.kind === "texture" && m.id === id);
  const back = async () => { try { const r: any = await getHostBridge().revertGeneratedAsset("texture", id); if (!r?.ok) throw new Error(r?.error || "?"); await reload(); showToast(String(t("ppx.aiUndone"))); } catch (err: any) { showToast(err.message || String(err)); } };
  return (
    <div className="v2-field" data-brush>
      {ribbon && !wired && <><label>{t("ppx.brush")}</label><select className="v2-select" name="brush" value={id} onChange={e => change(f => { const n = f.graph.nodes.find(x => x.id === node.id); if (n) n.data = { ...n.data, brushId: e.target.value }; })}>{!list.some(x => x.id === id) && <option value={id}>{id}</option>}{list.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></>}
      {def?.aiGenerated && !(ribbon && wired) && <div className="ppx-line left"><button type="button" className="v2-btn sm" data-act="edit-brush" onClick={() => window.dispatchEvent(new CustomEvent("vfx-open-composer", { detail: { editAsset: { kind: "texture", id }, editNodeId: node.id, label: def.name } }))}>{t("ppx.aiEdit")}</button>{(entry as any)?.hasBackup && <button type="button" className="v2-btn sm" data-act="undo-brush" onClick={back}>{t("ppx.aiUndo")}</button>}</div>}
    </div>
  );
};

export const AiCopy: React.FC<{ text: string }> = ({ text }) => <CopyButton text={text} className="v2-btn sm" />;

/** thinking, code and steps while the curves of the drawing window become an effect; what upstream's generation window has itself */
export const AiTrace: React.FC<{ onResume: (notes: string) => void }> = ({ onResume }) => {
  const { t } = useTranslation(), s = useAiRun(), [open, setOpen] = useState(false), [tab, setTab] = useState<"thinking" | "code" | "log">("log"), [notes, setNotes] = useState<string | null>(null), box = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => { if (s.running) setNotes(null); }, [s.running]);
  useEffect(() => { if (box.current && s.running) box.current.scrollTop = box.current.scrollHeight; }, [s.thinking, s.code, s.log, s.running]);
  if (!s.running && !s.log.length && !s.thinking) return null;
  const thinking = notes ?? s.thinking, text = tab === "thinking" ? thinking : tab === "code" ? s.code : s.log.join("\n");
  return (
    <div className="ppx-trace">
      <div className="ppx-line left">
        <button type="button" className="v2-btn sm" data-act="trace" onClick={() => setOpen(o => !o)}>{open ? t("ppx.hide") : t("ppx.details")}</button>
        {s.running && s.canHandoff && s.jobId && <button type="button" className="v2-btn sm lime" data-act="handoff" disabled={s.handing} onClick={() => { set({ handing: true }); getHostBridge().handoffGenerateJob(s.jobId).catch(() => set({ handing: false })); }}>{s.handing ? t("ppx.handingOff") : t("ppx.handoff")}</button>}
        {!s.running && s.why && thinking.trim() && <button type="button" className="v2-btn sm" data-act="resume" onClick={() => onResume(thinking.trim())}>{t("ppx.resume")}</button>}
        {open && <>{(["thinking", "code", "log"] as const).map(k => <button key={k} type="button" className={`v2-btn sm ${tab === k ? "active" : ""}`} onClick={() => setTab(k)}>{t(`ppx.${k}`)}</button>)}<AiCopy text={text} /></>}
      </div>
      {open && <textarea ref={box} className="v2-textarea mono" value={text} placeholder={String(t("ppx.waiting"))} readOnly={s.running || tab !== "thinking"} onChange={e => setNotes(e.target.value)} onKeyDown={e => e.stopPropagation()} />}
    </div>
  );
};
