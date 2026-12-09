import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FastForward,
  Layers,
  Loader2,
  RotateCcw,
  Sparkles,
  Square,
  Volume2,
  X,
  Zap
} from "lucide-react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { DEFAULT_TRANSFORM } from "@sdk/core/transform.js";
import { getHostBridge } from "@ui/bridge/index";
import i18n from "@ui/i18n";
import { useStudioStore } from "@ui/store/studio-store";
import { findSmartNodePosition } from "@ui/utils/node-layout.js";
import type { VfxNode } from "@ui/types/studio";
import { generate, whyOf, placeResult, lookNote, moreHint, useAiRun, AiKinds, AiCost, AiFailure, AiCopy } from "@ui/pp/ai-run"; // PixelPipeline
import { tx as ppText } from "@ui/pp/texts-export"; // PixelPipeline

const FIDELITY_STORAGE_KEY = "vfx_reference_fidelity_v1";

function loadSavedFidelity(): number {
  try {
    const raw = window.localStorage?.getItem(FIDELITY_STORAGE_KEY);
    if (raw !== null) {
      const n = Number(raw);
      if (Number.isFinite(n)) return Math.max(0, Math.min(100, Math.round(n)));
    }
  } catch {}
  return 70;
}

function describeFidelityTier(t: TFunction, val: number): { tier: "creative" | "balanced" | "strict"; label: string; temp: string; hint: string } {
  const temp = (0.85 - (val / 100) * 0.7).toFixed(2);
  if (val >= 75) {
    return {
      tier: "strict",
      label: t("composer.fidelityStrict"),
      temp,
      hint: t("composer.hintStrict", { val, temp })
    };
  }
  if (val <= 34) {
    return {
      tier: "creative",
      label: t("composer.fidelityCreative"),
      temp,
      hint: t("composer.hintCreative", { val, temp })
    };
  }
  return {
    tier: "balanced",
    label: t("composer.fidelityBalanced"),
    temp,
    hint: t("composer.hintBalanced", { val, temp })
  };
}

type CreateTargetKind = "body" | "trait" | "element";

interface PartProgressItem {
  partId: string;
  partName: string;
  zOrder: number;
  frameStart?: number;
  peakFrame?: number;
  frameEnd?: number;
  status: "queued" | "running" | "sandbox" | "retry" | "done" | "error";
  chars: number;
  attempt: number;
  reason?: string;
}

function createModeMeta(t: TFunction): Array<{ id: CreateTargetKind; label: string; placeholder: string; icon: React.ReactNode }> {
  return [
    {
      id: "body",
      label: t("composer.createBody"),
      placeholder: t("composer.placeholderBody"),
      icon: <Layers size={11} />
    },
    {
      id: "trait",
      label: t("composer.createTrait"),
      placeholder: t("composer.placeholderTrait"),
      icon: <Sparkles size={11} />
    },
    {
      id: "element",
      label: t("composer.createElement"),
      placeholder: t("composer.placeholderElement"),
      icon: <Zap size={11} />
    }
  ];
}

function renderHighlightedPrompt(text: string, knownTriggers: Set<string>) {
  if (!text) return null;
  const parts = text.split(/(@[\u4e00-\u9fa5A-Za-z0-9_-]+)/g);
  return parts.map((seg, i) => {
    if (seg.startsWith("@") && seg.length > 1) {
      const token = seg.slice(1).toLowerCase();
      const matched = knownTriggers.size === 0 || knownTriggers.has(token);
      return (
        <mark key={i} className={`v2-mention-chip ${matched ? "matched" : "unknown"}`}>
          {seg}
        </mark>
      );
    }
    return <React.Fragment key={i}>{seg}</React.Fragment>;
  });
}

function buildCompositeNodeFromGenResult(res: any): VfxNode | null {
  const parts: any[] = Array.isArray(res?.parts) && res.parts.length
    ? [...res.parts].sort((a, b) => (a.zOrder ?? 30) - (b.zOrder ?? 30))
    : res?.entry?.id
      ? [
          {
            role: "hero_core",
            name: res.meta?.name || res.entry.name || i18n.t("composer.coreBody"),
            zOrder: 30,
            zone: "hero_body",
            frameStart: 0,
            frameEnd: Math.max(15, Math.round((res.meta?.durationSec || 1.0) * 24) - 1),
            fitToWindow: true,
            transform: { ...DEFAULT_TRANSFORM },
            entry: res.entry,
            meta: res.meta
          }
        ]
      : [];

  if (!parts.length) return null;
  const contract = res.contract || res.blueprint || null;
  const ts = Date.now().toString(36);
  const compId = `comp_${ts}_${Math.random().toString(36).slice(2, 5)}`;

  const children: VfxNode[] = parts.map((part, idx) => ({
    id: `part_${ts}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
    type: "body",
    x: 0,
    y: 0,
    bypass: false,
    data: {
      name: part.name || part.entry?.name || i18n.t("composer.partN", { n: idx + 1 }),
      role: part.role || `part_${idx + 1}`,
      zOrder: part.zOrder ?? 30,
      zone: part.zone || "hero_body",
      groupId: res.groupId || compId,
      assetId: part.entry?.id,
      frameStart: part.frameStart ?? 0,
      peakFrame: part.peakFrame,
      frameEnd: part.frameEnd,
      fitToWindow: part.fitToWindow !== false,
      anchorRef: part.anchorRef || "center",
      spatial: part.spatial || undefined,
      localBox: part.localBox || undefined,
      isPrimaryAudio: Boolean(part.isPrimaryAudio),
      ...(part.audioMaterial ? { audioRecipe: { material: part.audioMaterial } } : {}),
      transform: part.transform ? { ...DEFAULT_TRANSFORM, ...part.transform } : { ...DEFAULT_TRANSFORM }
    }
  }));

  return {
    id: compId,
    type: "composite",
    x: 380,
    y: 96,
    bypass: false,
    data: {
      name: contract?.name || res.meta?.name || res.entry?.name || i18n.t("store.compositeName", { count: children.length }),
      groupId: res.groupId || compId,
      contract,
      transform: { ...DEFAULT_TRANSFORM },
      children
    }
  };
}

export const PromptComposer: React.FC = () => {
  const { t } = useTranslation();
  const tabs = useStudioStore(s => s.tabs);
  const activePath = useStudioStore(s => s.activePath);
  const leftDockOpen = useStudioStore(s => s.leftDockOpen);
  const composerOpen = useStudioStore(s => s.composerOpen);
  const setComposerOpen = useStudioStore(s => s.setComposerOpen);
  const cards = useStudioStore(s => s.cards);
  const registry = useStudioStore(s => s.registry);
  const mutateActiveFile = useStudioStore(s => s.mutateActiveFile);
  const reloadGeneratedManifest = useStudioStore(s => s.reloadGeneratedManifest);
  const setSelection = useStudioStore(s => s.setSelection);
  const showToast = useStudioStore(s => s.showToast);

  const [prompt, setPrompt] = useState("");
  const [createKind, setCreateKind] = useState<CreateTargetKind>("body");
  const ppMore = useAiRun(s => s.kind), ppSound = useAiRun(s => s.sound), ppLog = useAiRun(s => s.log); // PixelPipeline: projectile, looping state, brush, palette
  const [mode, setMode] = useState<"fast" | "deep">("fast");
  const [customAudio, setCustomAudio] = useState(true);
  const [referenceFidelity, setReferenceFidelity] = useState<number>(() => loadSavedFidelity());
  const [editTarget, setEditTarget] = useState<{
    nodeId?: string;
    asset: { kind: string; id: string; role?: string | null } | null;
    parentContract?: any;
    label: string;
  } | null>(null);

  const [running, setRunning] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [jobId, setJobId] = useState<string | null>(null);
  const [stageText, setStageText] = useState("");
  const [modelLabel, setModelLabel] = useState("");
  const [thinkingText, setThinkingText] = useState("");
  const [partialCode, setPartialCode] = useState("");
  const [partStatuses, setPartStatuses] = useState<Record<string, PartProgressItem>>({});
  const [traceOpen, setTraceOpen] = useState(false);
  const [traceTab, setTraceTab] = useState<"thinking" | "code" | "logs">("thinking");
  const [logs, setLogs] = useState<string[]>([]);
  const [resumeDraft, setResumeDraft] = useState<any | null>(null);

  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const thinkingBoxRef = useRef<HTMLTextAreaElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const knownTriggers = useMemo(() => {
    const set = new Set<string>();
    for (const c of cards || []) {
      if (c.id) set.add(String(c.id).toLowerCase());
      for (const t of c.triggers || []) set.add(String(t).toLowerCase());
    }
    return set;
  }, [cards]);

  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    const nextH = Math.max(36, Math.min(136, ta.scrollHeight));
    ta.style.height = `${nextH}px`;
    if (backdropRef.current) {
      backdropRef.current.style.height = `${nextH}px`;
      backdropRef.current.scrollTop = ta.scrollTop;
    }
  }, [prompt]);

  useEffect(() => {
    if (!running) return;
    const t0 = Date.now();
    setElapsedSec(0);
    const id = setInterval(() => {
      setElapsedSec(Math.max(1, Math.floor((Date.now() - t0) / 1000)));
    }, 1000);
    return () => clearInterval(id);
  }, [running]);

  useEffect(() => {
    const el = thinkingBoxRef.current;
    if (el && running && traceOpen && traceTab === "thinking") {
      el.scrollTop = el.scrollHeight;
    }
  }, [thinkingText, running, traceOpen, traceTab]);

  const shownBefore = useRef(composerOpen); // PixelPipeline: the focus only when he opens it, not with the page (then every key would go into it)
  useEffect(() => {
    const opened = composerOpen && !shownBefore.current;
    shownBefore.current = composerOpen;
    if (opened) {
      requestAnimationFrame(() => textareaRef.current?.focus({ preventScroll: true }));
    }
  }, [composerOpen]);

  useEffect(() => {
    const onInsertMention = (e: Event) => {
      const trig = (e as CustomEvent).detail?.trigger;
      if (!trig) return;
      useStudioStore.getState().setComposerOpen(true);
      setPrompt(prev => (prev.trim() ? `${prev.trim()} @${trig} ` : `@${trig} `));
      requestAnimationFrame(() => textareaRef.current?.focus({ preventScroll: true }));
    };
    const onPrefillPrompt = (e: Event) => {
      const p = (e as CustomEvent).detail?.prompt;
      if (typeof p === "string") {
        useStudioStore.getState().setComposerOpen(true);
        setPrompt(p);
        requestAnimationFrame(() => textareaRef.current?.focus({ preventScroll: true }));
      }
    };
    const onOpenEdit = (e: Event) => {
      const d = (e as CustomEvent).detail;
      if (!d) return;
      useStudioStore.getState().setComposerOpen(true);
      if (d.createMode === "body" || d.createMode === "trait" || d.createMode === "element") {
        setCreateKind(d.createMode);
        useAiRun.setState({ kind: null }); // PixelPipeline
      }
      if (d.editAsset?.id && !useStudioStore.getState().registry?.get?.(d.editAsset.kind, d.editAsset.id)?.aiGenerated) { // PixelPipeline: an AI can only change what an AI wrote
        setEditTarget(null);
        showToast(ppText("builtIn"));
      } else if (d.editAsset || d.editNodeId) {
        setEditTarget({
          nodeId: d.editNodeId,
          asset: d.editAsset ? { ...d.editAsset, role: d.role || d.editAsset.role || null } : null,
          parentContract: d.parentContract || null,
          label: d.label || t("composer.editFallbackLabel")
        });
      } else {
        setEditTarget(null);
      }
      requestAnimationFrame(() => textareaRef.current?.focus({ preventScroll: true }));
    };
    const onSpawnComposite = (e: Event) => {
      const res = (e as CustomEvent).detail?.result;
      if (!res) return;
      const compNode = buildCompositeNodeFromGenResult(res);
      if (!compNode) return;
      const st = useStudioStore.getState();
      const contract = res.contract || res.blueprint || null;
      const contractFrames = Number(contract?.totalFrames || 0);
      const impactFrame = Number(contract?.beats?.impactFrame);
      if (!st.playing && Number.isFinite(impactFrame) && impactFrame >= 0) {
        const targetF = Math.min(Math.max(0, Math.round(impactFrame)), Math.max(23, contractFrames - 1));
        useStudioStore.setState({ currentFrame: targetF });
      }
      st.mutateActiveFile(f => {
        const slot = findSmartNodePosition(f.graph.nodes, f.graph.wires, "composite", { workspaceMode: st.workspaceMode });
        compNode.x = slot.x;
        compNode.y = slot.y;
        f.graph.nodes.push(compNode);
        if (contractFrames > (f.playback?.frames || 0)) {
          f.playback = {
            ...(f.playback || { mode: "oneshot", fps: 24, frames: 24 }),
            frames: Math.min(60, Math.round(contractFrames))
          };
        }
      });
      st.setSelection([compNode.id]);
      window.dispatchEvent(new CustomEvent("vfx-focus-node", { detail: { id: compNode.id, x: compNode.x, y: compNode.y, center: true } }));
    };
    const onSplitNode = async (e: Event) => {
      const nid = (e as CustomEvent).detail?.nodeId;
      if (!nid) return;
      const st = useStudioStore.getState();
      const tab = st.tabs.find(tb => tb.path === st.activePath);
      const srcNode = tab?.file.graph.nodes.find(n => n.id === nid);
      if (!srcNode?.data?.assetId) {
        showToast(t("composer.toastNoAssetToSplit"));
        return;
      }
      try {
        showToast(t("composer.toastSplitting"));
        const splitRes = await getHostBridge().splitGeneratedAsset?.({
          assetId: srcNode.data.assetId,
          baseName: srcNode.data?.name || srcNode.data.assetId
        });
        if (!splitRes?.ok || !Array.isArray(splitRes.parts) || !splitRes.parts.length) {
          showToast(t("composer.toastNoSplitSections"));
          return;
        }
        await st.reloadGeneratedManifest({ rebake: false });
        const spawnedIds: string[] = [];
        st.mutateActiveFile(f => {
          const orig = f.graph.nodes.find(x => x.id === nid);
          if (!orig) return;
          const incomingWires = f.graph.wires.filter(w => w.to === nid);
          const outgoingWires = f.graph.wires.filter(w => w.from === nid);
          orig.bypass = true;
          for (const part of splitRes.parts) {
            const newId = `part_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
            spawnedIds.push(newId);
            const slot = findSmartNodePosition(f.graph.nodes, f.graph.wires, "body", {
              workspaceMode: st.workspaceMode,
              preferredX: orig.x + 226,
              preferredY: orig.y
            });
            f.graph.nodes.push({
              id: newId,
              type: "body",
              x: slot.x,
              y: slot.y,
              bypass: false,
              data: {
                name: part.name,
                role: part.role,
                zOrder: part.zOrder ?? 30,
                groupId: splitRes.groupId,
                assetId: part.entry.id,
                frameStart: 0,
                transform: part.transform
              }
            });
            for (const w of incomingWires) {
              f.graph.wires.push({
                id: `w_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
                from: w.from,
                to: newId,
                port: w.port
              });
            }
            for (const w of outgoingWires) {
              f.graph.wires.push({
                id: `w_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
                from: newId,
                to: w.to,
                port: w.port
              });
            }
          }
        });
        if (spawnedIds.length) st.setSelection(spawnedIds);
        showToast(t("composer.toastSplitDone", { count: splitRes.parts.length }));
      } catch (err: any) {
        console.error("[composer] split failed", err);
        showToast(t("composer.toastSplitFailed"));
      }
    };

    window.addEventListener("vfx-insert-mention", onInsertMention);
    window.addEventListener("vfx-prefill-prompt", onPrefillPrompt);
    window.addEventListener("vfx-open-composer", onOpenEdit);
    window.addEventListener("vfx-spawn-composite-result", onSpawnComposite);
    window.addEventListener("vfx-split-node", onSplitNode);
    return () => {
      window.removeEventListener("vfx-insert-mention", onInsertMention);
      window.removeEventListener("vfx-prefill-prompt", onPrefillPrompt);
      window.removeEventListener("vfx-open-composer", onOpenEdit);
      window.removeEventListener("vfx-spawn-composite-result", onSpawnComposite);
      window.removeEventListener("vfx-split-node", onSplitNode);
    };
  }, []);

  useEffect(() => {
    try {
      window.localStorage?.setItem(FIDELITY_STORAGE_KEY, String(referenceFidelity));
    } catch {}
  }, [referenceFidelity]);

  const hasMentionInPrompt = useMemo(() => /@[一-龥A-Za-z0-9_-]+/.test(prompt), [prompt]);
  const fidelityMeta = useMemo(() => describeFidelityTier(t, referenceFidelity), [t, referenceFidelity]);

  const mentionSuggestions = useMemo(() => {
    if (mentionQuery === null) return [];
    const q = mentionQuery.toLowerCase();
    return (cards || [])
      .filter(c => {
        if (!q) return true;
        const themeLabel = t(`themes.${c.themeCategory || ""}.shortLabel`, { defaultValue: "" });
        return `${c.name} ${c.id} ${c.subCategory || ""} ${themeLabel} ${(c.triggers || []).join(" ")} ${(c.tags || []).join(" ")}`.toLowerCase().includes(q);
      })
      .slice(0, 12);
  }, [cards, mentionQuery, t]);

  const handlePromptChange = (val: string) => {
    setPrompt(val);
    const m = val.match(/(?:^|\s)@([^\s@]*)$/);
    setMentionQuery(m ? m[1] : null);
  };

  const applyMention = (trigger: string) => {
    setPrompt(prev => prev.replace(/(?:^|\s)@([^\s@]*)$/, match => `${match.startsWith(" ") ? " " : ""}@${trigger} `));
    setMentionQuery(null);
    textareaRef.current?.focus({ preventScroll: true });
  };

  const runGeneration = async (opts?: { resumeThinking?: string; resumeCode?: string }) => {
    const activeTab = tabs.find(tab => tab.path === activePath);
    if (!activeTab) {
      showToast(t("composer.toastNeedProject"));
      return;
    }
    const cleanPrompt = prompt.trim();
    if (!cleanPrompt) return;

    const ac = new AbortController();
    abortRef.current = ac;
    setRunning(true);
    setJobId(null);
    setResumeDraft(null);
    setPartStatuses({});
    if (!opts?.resumeThinking) setThinkingText("");
    if (!opts?.resumeCode) setPartialCode("");

    const effectiveTarget = (editTarget?.asset?.kind as CreateTargetKind) || (ppMore as any as CreateTargetKind) || createKind; // PixelPipeline
    setLogs([
      t("composer.logStart", {
        target: effectiveTarget,
        modeLabel: mode === "deep" ? t("composer.modeDeep") : t("composer.modeFast"),
        fidelity: referenceFidelity,
        label: fidelityMeta.label,
        temp: fidelityMeta.temp,
        prompt: cleanPrompt
      })
    ]);
    setStageText(
      mode === "deep"
        ? t("composer.stageDeepStart", { fidelity: referenceFidelity, label: fidelityMeta.label })
        : t("composer.stageFastStart", { fidelity: referenceFidelity, label: fidelityMeta.label })
    );

    if (mode === "deep") {
      setTraceOpen(true);
      setTraceTab("thinking");
    } else {
      setTraceTab("code");
    }

    try {
      const stActive = useStudioStore.getState();
      const activeFile = stActive.tabs.find(tb => tb.path === stActive.activePath)?.file || null;
      const stageSize = {
        width: Number(activeFile?.stage?.width) || 128,
        height: Number(activeFile?.stage?.height) || 128
      };
      const res = await generate( // PixelPipeline: counted, and why something is written again in plain words
        {
          targetKind: effectiveTarget,
          prompt: cleanPrompt,
          mode,
          customAudio: effectiveTarget === "body" ? customAudio : ["texture", "trait", "element"].includes(effectiveTarget) && ppSound, // PixelPipeline
          referenceFidelity,
          stageSize,
          confirmBlueprint: false,
          editAsset: editTarget?.asset || null,
          parentContract: editTarget?.parentContract || null,
          resumeThinking: opts?.resumeThinking || "",
          resumeCode: opts?.resumeCode || ""
        },
        ev => {
          if (ev.type === "meta") {
            if (ev.jobId) setJobId(ev.jobId);
            if (ev.model) setModelLabel(ev.model);
          } else if (ev.type === "blueprint" && ev.blueprint) {
            const bp: any = ev.blueprint;
            if (ev.text) {
              setStageText(ev.text);
              setLogs(prev => [...prev.slice(-40), ev.text!]);
            }
            if (Array.isArray(bp.parts)) {
              const initMap: Record<string, PartProgressItem> = {};
              for (const p of bp.parts) {
                initMap[p.role] = {
                  partId: p.role,
                  partName: p.name,
                  zOrder: p.zOrder ?? 30,
                  frameStart: p.frameStart,
                  peakFrame: p.peakFrame,
                  frameEnd: p.frameEnd,
                  status: "queued",
                  chars: 0,
                  attempt: 1
                };
              }
              setPartStatuses(initMap);
            }
          } else if (ev.type === "part_status" && ev.partId) {
            setPartStatuses(prev => {
              const old = prev[ev.partId!];
              return {
                ...prev,
                [ev.partId!]: {
                  partId: ev.partId!,
                  partName: ev.partName || old?.partName || ev.partId!,
                  zOrder: ev.zOrder ?? old?.zOrder ?? 30,
                  frameStart: ev.frameStart ?? old?.frameStart,
                  peakFrame: ev.peakFrame ?? old?.peakFrame,
                  frameEnd: ev.frameEnd ?? old?.frameEnd,
                  status: ev.status || old?.status || "running",
                  chars: ev.chars ?? old?.chars ?? 0,
                  attempt: ev.attempt ?? old?.attempt ?? 1,
                  reason: ev.reason
                }
              };
            });
          } else if (ev.type === "progress") {
            if (ev.text) {
              setStageText(ev.text);
              setLogs(prev => [...prev.slice(-40), ev.text!]);
            }
            if (ev.thinkingDelta && mode === "deep") {
              setThinkingText(prev => (prev + ev.thinkingDelta!).slice(-24000));
            }
            if (ev.codeDelta) {
              setPartialCode(prev => (prev + ev.codeDelta!).slice(-32000));
            }
          }
        },
        ac.signal
      );

      if (!res?.ok) {
        if (res?.resumeDraft) setResumeDraft(res.resumeDraft);
        console.warn("[composer] generation failed", res?.error);
        setStageText(res?.cancelled ? t("composer.stageStopped") : t("composer.generateFailed"));
        showToast(whyOf(res)); // PixelPipeline
        return;
      }
      const ppSaid = await placeResult(res); // PixelPipeline: what upstream's page doesn't make
      if (ppSaid !== null) {
        setStageText(ppSaid);
        showToast(ppSaid);
        setEditTarget(null);
        return;
      }

      const willMutateGraph = Boolean(!editTarget && (res.targetKind === "body" || Array.isArray(res.parts) || res.entry?.id));
      await reloadGeneratedManifest({ rebake: !willMutateGraph });
      const updatedReg = useStudioStore.getState().registry || registry;

      // Rule 1: Any newly generated AI `body` lands as a SINGLE `composite` node carrying its spatiotemporal contract!
      if (!editTarget && (res.targetKind === "body" || Array.isArray(res.parts))) {
        const compNode = buildCompositeNodeFromGenResult(res);
        if (compNode) {
          const stNow = useStudioStore.getState();
          const wsMode = stNow.workspaceMode;
          const contract = res.contract || res.blueprint || null;
          const rawPalId = String(contract?.paletteId || "").trim();
          const palDef = rawPalId && rawPalId !== "mono" ? updatedReg?.get("palette", rawPalId) : null;
          let linkedPalName = "";

          // Position stage playhead on the hero impact beat when paused so the newly generated VFX renders at full impact immediately
          const contractFrames = Number(contract?.totalFrames || 0);
          const impactBeat = Number(contract?.beats?.impactFrame);
          if (!stNow.playing) {
            const heroFrame = Number.isFinite(impactBeat) && impactBeat >= 0
              ? Math.round(impactBeat)
              : Math.round(Math.max(24, contractFrames) * 0.42);
            useStudioStore.setState({
              currentFrame: Math.max(0, Math.min(Math.max(23, contractFrames - 1), heroFrame))
            });
          }

          mutateActiveFile(f => {
            const slot = findSmartNodePosition(f.graph.nodes, f.graph.wires, "composite", { workspaceMode: wsMode });
            compNode.x = slot.x;
            compNode.y = slot.y;
            f.graph.nodes.push(compNode);

            // Auto-expand project frame budget when contract totalFrames exceeds current playback frames (prevents tail clipping)
            const contractFrames = Number(contract?.totalFrames || 0);
            if (contractFrames > (f.playback?.frames || 0)) {
              f.playback = {
                ...(f.playback || { mode: "oneshot", fps: 24, frames: 24 }),
                frames: Math.min(60, Math.round(contractFrames))
              };
            }

            // Smart auto-wire 7-step palette node (reuses existing same-palette node on canvas, never duplicates)
            if (palDef) {
              let palNode = f.graph.nodes.find(n => n.type === "palette" && n.data?.assetId === palDef.id);
              if (!palNode) {
                const palSlot = findSmartNodePosition(f.graph.nodes, f.graph.wires, "palette", { workspaceMode: wsMode });
                palNode = {
                  id: `pal_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
                  type: "palette",
                  x: palSlot.x,
                  y: palSlot.y,
                  bypass: false,
                  data: {
                    name: palDef.name || palDef.id,
                    assetId: palDef.id
                  }
                };
                f.graph.nodes.push(palNode);
              }
              const alreadyWired = f.graph.wires.some(
                w => w.from === palNode!.id && w.to === compNode.id && w.port === "palette"
              );
              if (!alreadyWired) {
                f.graph.wires.push({
                  id: `w_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
                  from: palNode.id,
                  to: compNode.id,
                  port: "palette"
                });
              }
              linkedPalName = palDef.name || palDef.id;
            }
          });
          setSelection([compNode.id]);
          window.dispatchEvent(new CustomEvent("vfx-focus-node", { detail: { id: compNode.id, x: compNode.x, y: compNode.y, center: true } }));
          const partCount = (compNode.data?.children || []).length;
          const partialWarn = Array.isArray(res.partialErrors) && res.partialErrors.length
            ? t("composer.partialWarn", { count: res.partialErrors.length })
            : "";
          const palNote = linkedPalName ? t("composer.palNote", { name: linkedPalName }) : "";
          setStageText(t("composer.stageCompositeDone", { name: compNode.data.name, count: partCount, palNote, partialWarn }));
          lookNote(res); // PixelPipeline
          showToast(t("composer.toastCompositeDone", { count: partCount, palNote }));
        }
      } else if (!editTarget && res.entry?.id) {
        const kind = res.targetKind || effectiveTarget;
        const def = updatedReg?.get(kind, res.entry.id);
        const params: Record<string, any> = {};
        if (kind === "trait" && def?.params) {
          for (const [k, sp] of Object.entries<any>(def.params)) params[k] = sp.value;
        }
        let spawnedId = "";
        let spawnedPos = { x: 36, y: 36 };
        const wsMode = useStudioStore.getState().workspaceMode;
        mutateActiveFile(f => {
          spawnedId = `gen_${Date.now().toString(36)}`;
          spawnedPos = findSmartNodePosition(f.graph.nodes, f.graph.wires, kind, { workspaceMode: wsMode });
          f.graph.nodes.push({
            id: spawnedId,
            type: kind,
            x: spawnedPos.x,
            y: spawnedPos.y,
            bypass: false,
            data: {
              name: res.entry.name,
              assetId: res.entry.id,
              ...(Object.keys(params).length ? { params } : {})
            }
          });
        });
        if (spawnedId) {
          setSelection([spawnedId]);
          window.dispatchEvent(new CustomEvent("vfx-focus-node", { detail: { id: spawnedId, ...spawnedPos, center: true } }));
        }
        setStageText(t("composer.stageGenDone", { name: res.meta?.name || res.entry.name }));
        showToast(t("composer.toastGeneratedKind", { kind: kind === "trait" ? t("composer.traitKind") : t("composer.elementKind"), name: res.entry.name }));
      } else {
        setStageText(t("composer.stageEditApplied"));
        showToast(t("composer.toastEditApplied"));
      }
      setEditTarget(null);
    } catch (err: any) {
      if (err?.name === "AbortError") {
        setStageText(t("composer.stageStopped"));
      } else {
        console.warn("[composer] generation error", err);
        setStageText(t("composer.stageFailed"));
        showToast(whyOf(err)); // PixelPipeline
      }
    } finally {
      setRunning(false);
      setJobId(null);
      abortRef.current = null;
    }
  };

  const orderedPartStatuses = useMemo(
    () => Object.values(partStatuses).sort((a, b) => (a.zOrder - b.zOrder)),
    [partStatuses]
  );

  const dynamicWidth = useMemo(() => {
    const lineCount = prompt.split("\n").length;
    const extra = Math.max(0, prompt.length - 30) * 4.5 + (lineCount > 1 ? 130 : 0);
    return Math.round(Math.min(860, Math.max(600, 600 + extra)));
  }, [prompt]);

  const modeMeta = createModeMeta(t);
  const activeKindMeta = modeMeta.find(m => m.id === createKind) || modeMeta[0];

  const formatPartStatusText = (p: PartProgressItem) => {
    if (p.status === "queued") return t("composer.statusQueued");
    if (p.status === "running") return p.chars > 0 ? t("composer.statusCoding", { chars: (p.chars / 1000).toFixed(1) }) : t("composer.statusRunning");
    if (p.status === "sandbox") return t("composer.statusSandbox");
    if (p.status === "retry") return t("composer.statusRetry", { attempt: p.attempt });
    if (p.status === "done") return t("composer.statusDone");
    return t("composer.statusError");
  };

  if (!composerOpen) {
    return (
      <button
        type="button"
        className={`v2-composer-pill-closed ${leftDockOpen ? "with-left-dock" : ""}`}
        onClick={() => setComposerOpen(true)}
        onPointerDown={e => e.stopPropagation()}
        title={t("composer.pillClosedTitle")}
      >
        {running ? (
          <Loader2 size={12} color="var(--accent-lime)" className="v2-spin" />
        ) : (
          <Sparkles size={12} color="var(--accent-lime)" />
        )}
        <span>{running ? (stageText || t("composer.pillRunningFallback")) : t("composer.pillIdle")}</span>
      </button>
    );
  }

  return (
    <div
      className={`v2-composer-float ${leftDockOpen ? "with-left-dock" : ""}`}
      style={{
        width: leftDockOpen
          ? `min(${dynamicWidth}px, calc(100% - 288px))`
          : `min(${dynamicWidth}px, calc(100% - 28px))`
      }}
      onPointerDown={e => e.stopPropagation()}
    >
      {/* @Card Autocomplete Popup */}
      {mentionSuggestions.length > 0 && (
        <div className="v2-mention-popup v2-scroll">
          {mentionSuggestions.map(c => {
            const phaseLabel = t(`phases.${c.phase || "process"}.shortLabel`);
            const themeShort = t(`themes.${c.themeCategory || ""}.shortLabel`, { defaultValue: "" });
            return (
              <div key={c.id} className="v2-mention-item" onClick={() => applyMention(c.triggers?.[0] || c.id)}>
                <div>
                  <span style={{ fontWeight: 600, color: "var(--accent-lime)", marginRight: 8 }}>
                    @{c.triggers?.[0] || c.id}
                  </span>
                  <span style={{ fontSize: 11.5 }}>{c.name}</span>
                </div>
                <span className={`v2-gallery-phase-badge inline phase-${c.phase || "process"}`}>
                  {phaseLabel}{themeShort ? `·${themeShort}` : (c.subCategory ? `·${c.subCategory}` : "")}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {/* Streaming Trace & Thinking Drawer */}
      {traceOpen && (
        <div className="v2-trace-drawer">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
            <div style={{ display: "flex", gap: 5 }}>
              {mode === "deep" && (
                <button
                  className={`v2-btn sm ${traceTab === "thinking" ? "active" : ""}`}
                  onClick={() => setTraceTab("thinking")}
                >
                  <Brain size={11} />
                  <span>{t("composer.traceThinking", { count: thinkingText.length })}</span>
                </button>
              )}
              <button
                className={`v2-btn sm ${traceTab === "code" ? "active" : ""}`}
                onClick={() => setTraceTab("code")}
              >
                {t("composer.traceCode")}
              </button>
              <button
                className={`v2-btn sm ${traceTab === "logs" ? "active" : ""}`}
                onClick={() => setTraceTab("logs")}
              >
                {t("composer.traceLogs")}
              </button>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <AiCopy text={traceTab === "thinking" ? thinkingText : traceTab === "code" ? partialCode : ppLog.join("\n")} />{/* PixelPipeline */}
              {modelLabel && <span className="mono" style={{ fontSize: 10, color: "var(--text-3)" }}>{modelLabel}</span>}
              <button className="v2-btn icon sm" style={{ width: 20, height: 20 }} onClick={() => setTraceOpen(false)}>
                <ChevronDown size={12} />
              </button>
            </div>
          </div>

          {traceTab === "thinking" && mode === "deep" && (
            <textarea
              ref={thinkingBoxRef}
              className="v2-textarea mono"
              style={{ width: "100%", height: 148, fontSize: 11, lineHeight: 1.55 }}
              value={thinkingText}
              readOnly={running}
              onChange={e => setThinkingText(e.target.value)}
              placeholder={t("composer.thinkingPlaceholder")}
            />
          )}
          {traceTab === "code" && (
            <pre
              className="mono v2-scroll"
              style={{ height: 148, background: "var(--bg-input)", padding: 8, borderRadius: 6, fontSize: 10.5, overflow: "auto" }}
            >
              {partialCode || t("composer.waitingCode")}
            </pre>
          )}
          {traceTab === "logs" && (
            <div
              className="mono v2-scroll"
              style={{ height: 148, background: "var(--bg-input)", padding: 8, borderRadius: 6, fontSize: 10.5, overflow: "auto" }}
            >
              {(ppLog.length ? ppLog : logs).map((ln, idx) => ( // PixelPipeline: with times and reasons
                <div key={idx} style={{ color: "var(--text-2)", marginBottom: 2 }}>
                  {ln}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Main Frosted-Glass Capsule Prompt Bar */}
      <div className="v2-composer-body">
        {/* Row 1: 3-Mode Creation Switcher + Edit Target Chip + Thinking Mode Toggle + Collapse */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <div className="v2-create-seg" role="group" aria-label={t("composer.createAria")}>
              {modeMeta.map(m => (
                <button
                  key={m.id}
                  type="button"
                  disabled={Boolean(editTarget)}
                  className={`v2-create-seg-btn ${createKind === m.id && !ppMore ? "active" : ""}`}
                  onClick={() => { setCreateKind(m.id); useAiRun.setState({ kind: null }); }} // PixelPipeline
                >
                  {m.icon}
                  <span>{t("composer.createWithLabel", { label: m.label })}</span>
                </button>
              ))}
            </div>

            {editTarget && (
              <span className="v2-edit-target-pill">
                <span>
                  {t("composer.editingPrefix", { label: editTarget.label })}
                  {editTarget.parentContract ? t("composer.parentContractLocked") : ""}
                </span>
                <button type="button" onClick={() => setEditTarget(null)}>
                  ×
                </button>
              </span>
            )}
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
            <div className="v2-create-seg" role="group" aria-label={t("composer.modeAria")}>
              <button
                type="button"
                className={`v2-create-seg-btn ${mode === "fast" ? "active" : ""}`}
                onClick={() => setMode("fast")}
                title={t("composer.fastHint")}
              >
                {t("composer.fastBtn")}
              </button>
              <button
                type="button"
                className={`v2-create-seg-btn ${mode === "deep" ? "active" : ""}`}
                onClick={() => setMode("deep")}
                title={t("composer.deepHint")}
              >
                <Brain size={11} />
                <span>{t("composer.deepBtn")}</span>
              </button>
            </div>

            {(createKind === "body" && !ppMore) || ppMore === "texture" || !ppMore ? ( // PixelPipeline: everything that can have a sound
              <button
                className={`v2-btn icon sm ${(createKind === "body" && !ppMore ? customAudio : ppSound) ? "active" : ""}`}
                style={{ borderRadius: 999 }}
                onClick={() => (createKind === "body" && !ppMore ? setCustomAudio(a => !a) : useAiRun.setState({ sound: !ppSound }))}
                title={(createKind === "body" && !ppMore ? customAudio : ppSound) ? t("composer.audioOnHint") : t("composer.audioOffHint")}
              >
                <Volume2 size={12} />
              </button>
            ) : null}

            <button
              type="button"
              className="v2-btn icon sm"
              style={{ borderRadius: 999 }}
              onClick={() => setComposerOpen(false)}
              title={t("composer.hideHint")}
            >
              <X size={12} />
            </button>
          </div>
        </div>

        {!editTarget && <AiKinds off={false} />}{/* PixelPipeline */}

        {/* Row 1.5: Compact Frosted-Glass Creativity <-> Relevance Slider */}
        {!editTarget && (
          <div
            className={`v2-fidelity-bar tier-${fidelityMeta.tier} ${hasMentionInPrompt ? "has-mention" : ""}`}
            title={fidelityMeta.hint}
          >
            <button
              type="button"
              className="v2-fidelity-end"
              onClick={() => setReferenceFidelity(15)}
              title={t("composer.creativeHint")}
            >
              {t("composer.creativeBtn")}
            </button>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={referenceFidelity}
              aria-label={t("composer.fidelityAria")}
              className="v2-fidelity-slider"
              style={{ ["--fid-pct" as any]: `${referenceFidelity}%` }}
              onChange={e => setReferenceFidelity(Number(e.target.value))}
            />
            <button
              type="button"
              className="v2-fidelity-end right"
              onClick={() => setReferenceFidelity(95)}
              title={t("composer.relevanceHint")}
            >
              {t("composer.relevanceBtn")}
            </button>
            <span className={`v2-fidelity-badge tier-${fidelityMeta.tier}`}>
              <span className="mono">{referenceFidelity}%</span>
              <span>{fidelityMeta.label}</span>
            </span>
          </div>
        )}

        {/* Row 2: Rich Multiline Highlighted @Mention Input + Capsule Submit */}
        <div style={{ display: "flex", alignItems: "flex-end", gap: 8 }}>
          <div className="v2-rich-input-wrap">
            <div ref={backdropRef} className="v2-rich-backdrop" aria-hidden="true">
              {renderHighlightedPrompt(prompt, knownTriggers)}
              {prompt.endsWith("\n") ? "\n " : ""}
            </div>
            <textarea
              ref={textareaRef}
              rows={1}
              className="v2-rich-textarea"
              placeholder={moreHint(editTarget ? null : ppMore) || activeKindMeta.placeholder} // PixelPipeline
              value={prompt}
              onChange={e => handlePromptChange(e.target.value)}
              onScroll={e => {
                if (backdropRef.current) backdropRef.current.scrollTop = e.currentTarget.scrollTop;
              }}
              onKeyDown={e => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  setComposerOpen(false);
                  return;
                }
                if (e.key === "Enter" && !e.shiftKey && !running && !e.nativeEvent.isComposing) { // PixelPipeline: Enter in a Chinese input method isn't "go"
                  e.preventDefault();
                  runGeneration();
                }
              }}
            />
          </div>

          {!running ? (
            <button
              className="v2-btn lime v2-composer-submit"
              onClick={() => runGeneration()}
              disabled={!prompt.trim()}
            >
              <Sparkles size={13} />
              <span>{t("composer.generateBtn")}</span>
            </button>
          ) : (
            <button
              className="v2-btn danger v2-composer-submit"
              onClick={() => abortRef.current?.abort()}
            >
              <Square size={12} />
              <span>{t("composer.stopBtn")}</span>
            </button>
          )}
        </div>

        <AiCost kind={editTarget ? editTarget.asset?.kind || "body" : ppMore || createKind} edit={Boolean(editTarget)} />{/* PixelPipeline */}
        <AiFailure />

        {/* Concurrent Per-Part Progress Pills */}
        {orderedPartStatuses.length > 0 && (
          <div className="v2-part-pills">
            {orderedPartStatuses.map(p => (
              <div key={p.partId} className={`v2-part-pill ${p.status}`} title={p.reason || `${p.partName} (Z=${p.zOrder})`}>
                {p.status === "done" ? (
                  <CheckCircle2 size={11} />
                ) : p.status === "error" ? (
                  <AlertCircle size={11} />
                ) : (
                  <Loader2 size={11} className={p.status !== "queued" ? "v2-spin" : ""} />
                )}
                <span className="mono" style={{ opacity: 0.72 }}>Z{p.zOrder}</span>
                <span style={{ fontWeight: 600 }}>{p.partName}</span>
                {p.frameStart !== undefined && p.frameEnd !== undefined && (
                  <span className="mono" style={{ opacity: 0.65 }}>f{p.frameStart}-{p.frameEnd}</span>
                )}
                <span className="v2-part-pill-st">{formatPartStatusText(p)}</span>
              </div>
            ))}
          </div>
        )}

        {/* Row 3: Live Progress / Handoff / Trace Toggle */}
        {(stageText || thinkingText || resumeDraft) && (
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, fontSize: 11, color: "var(--text-3)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0, overflow: "hidden" }}>
              {running && <Loader2 size={11} className="v2-spin" style={{ flexShrink: 0, color: "var(--accent-lime)" }} />}
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {stageText || t("composer.stageReady")}
              </span>
              {running && (
                <span className="mono" style={{ flexShrink: 0, fontSize: 10.5, color: "var(--text-2)" }}>
                  {elapsedSec}s{modelLabel ? ` · ${modelLabel}` : ""}
                </span>
              )}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 5, flexShrink: 0 }}>
              {running && mode === "deep" && jobId && !partialCode && (
                <button
                  className="v2-btn sm lime"
                  style={{ height: 22 }}
                  onClick={() => getHostBridge().handoffGenerateJob(jobId)}
                >
                  <FastForward size={11} />
                  <span>{t("composer.handoffBtn")}</span>
                </button>
              )}
              {!running && mode === "deep" && (resumeDraft || thinkingText.trim()) && (
                <button
                  className="v2-btn sm"
                  style={{ height: 22, borderColor: "var(--accent-lime-border)", color: "var(--accent-lime)" }}
                  onClick={() => runGeneration({ resumeThinking: thinkingText || resumeDraft?.thinkingText })}
                >
                  <RotateCcw size={11} />
                  <span>{t("composer.resumeBtn")}</span>
                </button>
              )}
              {!running && mode === "deep" && thinkingText.trim() && ( // PixelPipeline: forget it
                <button className="v2-btn sm" style={{ height: 22 }} onClick={() => { setThinkingText(""); setResumeDraft(null); }}>{t("ppx.clear")}</button>
              )}
              <button className="v2-btn sm" style={{ height: 22 }} onClick={() => setTraceOpen(o => !o)}>
                <span>{mode === "deep" ? t("composer.traceToggleDeep") : t("composer.traceToggleFast")}</span>
                {traceOpen ? <ChevronDown size={11} /> : <ChevronUp size={11} />}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
