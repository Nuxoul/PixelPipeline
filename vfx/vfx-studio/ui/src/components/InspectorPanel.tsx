import React, { useState } from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BookmarkPlus,
  Brush,
  ChevronDown,
  ChevronRight,
  Layers,
  Palette,
  RotateCcw,
  Scissors,
  Sliders,
  Sparkles,
  Spline,
  Trash2,
  Undo2,
  Ungroup,
  Volume2,
  Zap
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { DEFAULT_TRANSFORM, normalizeTransform } from "@sdk/core/transform.js";
import { MATERIALS } from "@sdk/audio/clip-audio.js";
import { typeName } from "@ui/pp/texts-files"; // PixelPipeline
import { PHYSICAL_RECIPES, previewSingleRecipeWav } from "@sdk/audio/recipe-forge.js";
import { getAudioRecipeLabel } from "@ui/config/studio-modules";
import { playStereoBuffer, unlockAudioContext } from "@ui/utils/audio-player";
import { getHostBridge } from "@ui/bridge/index";
import { AiBrush } from "@ui/pp/ai-run"; // PixelPipeline
import { findNodeOrChild, useStudioStore } from "@ui/store/studio-store";
import type { VfxNode } from "@ui/types/studio";

const LAYER_TYPES = new Set(["body", "ribbon", "curve", "custom_shape", "projectile", "beam", "emitter", "composite"]);

const Accordion: React.FC<{
  title: string;
  subtitle?: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}> = ({ title, subtitle, defaultOpen = false, children }) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="v2-sec" style={{ padding: 0 }}>
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        style={{
          width: "100%",
          padding: "9px 10px",
          background: "transparent",
          border: "none",
          color: "var(--text-2)",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 6,
          cursor: "pointer",
          fontSize: 11.5,
          fontWeight: 600
        }}
      >
        <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
          {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          <span>{title}</span>
        </span>
        {subtitle && <span style={{ fontSize: 10.5, fontWeight: 400, color: "var(--text-3)" }}>{subtitle}</span>}
      </button>
      {open && <div style={{ padding: "0 10px 10px", display: "flex", flexDirection: "column", gap: 8 }}>{children}</div>}
    </div>
  );
};

export const InspectorPanel: React.FC = () => {
  const { t } = useTranslation();
  const tabs = useStudioStore(s => s.tabs);
  const activePath = useStudioStore(s => s.activePath);
  const selectedNodeIds = useStudioStore(s => s.selectedNodeIds);
  const activeCompositeChildId = useStudioStore(s => s.activeCompositeChildId);
  const setActiveCompositeChildId = useStudioStore(s => s.setActiveCompositeChildId);
  const registry = useStudioStore(s => s.registry);
  const updateNodeTransform = useStudioStore(s => s.updateNodeTransform);
  const mutateActiveFile = useStudioStore(s => s.mutateActiveFile);
  const reloadGeneratedManifest = useStudioStore(s => s.reloadGeneratedManifest);
  const removeSelectedNodes = useStudioStore(s => s.removeSelectedNodes);
  const splitCompositeNode = useStudioStore(s => s.splitCompositeNode);
  const setCurveModalNodeId = useStudioStore(s => s.setCurveModalNodeId);
  const setPaletteModalOpen = useStudioStore(s => s.setPaletteModalOpen);
  const setSketchModalOpts = useStudioStore(s => s.setSketchModalOpts);
  const showToast = useStudioStore(s => s.showToast);

  const activeTab = tabs.find(tab => tab.path === activePath) || null;
  const topNode = activeTab?.file.graph.nodes.find(n => n.id === selectedNodeIds[0]) || null;
  const activeChild: VfxNode | null =
    topNode?.type === "composite" && activeCompositeChildId
      ? (topNode.data?.children || []).find((c: VfxNode) => c.id === activeCompositeChildId) || null
      : null;

  const node = activeChild || topNode;

  if (!activeTab || !node) {
    return (
      <div className="v2-inspector" style={{ padding: 14, color: "var(--text-3)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6, color: "var(--text-2)", fontWeight: 600 }}>
          <Sliders size={13} />
          <span>{t("inspector.title")}</span>
        </div>
        <p style={{ fontSize: 11.5 }}>
          {t("inspector.emptyHint")}
        </p>
      </div>
    );
  }

  const isLayer = LAYER_TYPES.has(node.type);
  const tf = isLayer ? normalizeTransform(node.data?.transform, node.data) : null;
  const assetDef = node.data?.assetId ? registry?.get(node.type, node.data.assetId) : null;

  const setNodeData = (patch: Record<string, any>, rebake: "full" | "preview" | "none" = "full") => {
    mutateActiveFile(
      f => {
        const found = findNodeOrChild(f.graph.nodes, node.id);
        if (found) found.node.data = { ...(found.node.data || {}), ...patch };
      },
      { pushUndo: true, rebake }
    );
  };

  const setTraitParam = (key: string, val: number) => {
    mutateActiveFile(
      f => {
        const found = findNodeOrChild(f.graph.nodes, node.id);
        if (!found) return;
        found.node.data = {
          ...(found.node.data || {}),
          params: { ...(found.node.data?.params || {}), [key]: val }
        };
      },
      { pushUndo: true, rebake: "full" }
    );
  };

  const reorderCompositeChildZ = (compositeId: string, childId: string, delta: -1 | 1) => {
    mutateActiveFile(
      f => {
        const comp = f.graph.nodes.find(x => x.id === compositeId && x.type === "composite");
        if (!comp || !Array.isArray(comp.data?.children)) return;
        const list = [...(comp.data.children as VfxNode[])].sort(
          (a, b) => (Number(a.data?.zOrder ?? 30) - Number(b.data?.zOrder ?? 30))
        );
        const idx = list.findIndex(c => c.id === childId);
        const swapIdx = idx + delta;
        if (idx < 0 || swapIdx < 0 || swapIdx >= list.length) return;
        const tmp = list[idx];
        list[idx] = list[swapIdx];
        list[swapIdx] = tmp;
        // Reassign clean ascending zOrder steps (10, 20, 30, ...)
        list.forEach((ch, i) => {
          ch.data = { ...(ch.data || {}), zOrder: (i + 1) * 10 };
        });
        comp.data = { ...comp.data, children: list };
      },
      { pushUndo: true, rebake: "full" }
    );
  };

  const triggerAiEdit = (kind: "body" | "trait" | "element") => {
    window.dispatchEvent(
      new CustomEvent("vfx-open-composer", {
        detail: {
          createMode: kind,
          editNodeId: node.id,
          editAsset: node.data?.assetId ? { kind, id: node.data.assetId, role: node.data?.role || null } : null,
          role: node.data?.role || null,
          parentContract: activeChild && topNode?.data?.contract ? topNode.data.contract : null,
          label: node.data?.name || assetDef?.name || node.type
        }
      })
    );
  };

  const handleRevertAiAsset = async () => {
    if (!node.data?.assetId || !["body", "trait", "element"].includes(node.type)) return;
    try {
      const res = await getHostBridge().revertGeneratedAsset(node.type, node.data.assetId);
      if (!res?.ok) {
        console.warn("[inspector] revert rejected", res?.error);
        showToast(t("inspector.toastNoHistory"));
        return;
      }
      await reloadGeneratedManifest();
      showToast(t("inspector.toastReverted", { name: node.data?.name || node.data.assetId }));
    } catch (err: any) {
      console.error("[inspector] revert failed", err);
      showToast(t("inspector.toastRevertFailed"));
    }
  };

  const triggerSaveAsCard = async () => {
    let sourceCode = "";
    if (node.type === "body" && node.data?.assetId && assetDef?.aiGenerated) {
      sourceCode = (await getHostBridge().fetchGeneratedSource?.("body", node.data.assetId).catch(() => "")) || "";
    }
    window.dispatchEvent(
      new CustomEvent("vfx-open-card-modal", {
        detail: {
          mode: "save",
          presetName: node.data?.name || assetDef?.name || t("canvas.customCardPreset"),
          sourceCode
        }
      })
    );
  };

  const triggerSplitPart = () => {
    window.dispatchEvent(new CustomEvent("vfx-split-node", { detail: { nodeId: node.id } }));
  };

  const sortedCompChildren: VfxNode[] =
    node.type === "composite" && Array.isArray(node.data?.children)
      ? [...(node.data.children as VfxNode[])].sort((a, b) => Number(a.data?.zOrder ?? 30) - Number(b.data?.zOrder ?? 30))
      : [];

  return (
    <div className="v2-inspector v2-scroll">
      {/* Sub-part breadcrumb when editing inside a Composite Node */}
      {activeChild && topNode && (
        <div
          className="v2-sec"
          style={{
            padding: "7px 10px",
            background: "var(--accent-lime-soft)",
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between"
          }}
        >
          <span style={{ fontSize: 11, color: "var(--accent-lime)", fontWeight: 600 }}>
            {t("inspector.childBreadcrumb", { name: topNode.data?.name || t("canvas.compositeFallback") })}
          </span>
          <button className="v2-btn sm" style={{ height: 22 }} onClick={() => setActiveCompositeChildId(null)}>
            <ArrowLeft size={11} />
            <span>{t("inspector.backToWhole")}</span>
          </button>
        </div>
      )}

      {/* Primary Section */}
      <div className="v2-sec">
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
          <input
            className="v2-input"
            style={{ flex: 1, fontWeight: 600 }}
            value={node.data?.name ?? assetDef?.name ?? typeName(node.type)}
            onChange={e => setNodeData({ name: e.target.value }, "none")}
          />
          <button
            className="v2-btn sm"
            onClick={() =>
              mutateActiveFile(f => {
                const found = findNodeOrChild(f.graph.nodes, node.id);
                if (found) found.node.bypass = !found.node.bypass;
              })
            }
          >
            {node.bypass ? t("inspector.hidden") : t("inspector.visible")}
          </button>
          {!activeChild && (
            <button className="v2-btn icon sm danger" title={t("inspector.deleteNodeHint")} onClick={removeSelectedNodes}>
              <Trash2 size={12} />
            </button>
          )}
        </div>

        <AiBrush node={node} />{/* PixelPipeline */}

        {/* Composite Node Controls + Spatiotemporal Contract Summary + Z-Order Children */}
        {node.type === "composite" && (
          <>
            <div style={{ display: "flex", gap: 6 }}>
              <button className="v2-btn sm lime" style={{ flex: 1 }} onClick={triggerSaveAsCard}>
                <BookmarkPlus size={12} />
                <span>{t("canvas.saveAsCard")}</span>
              </button>
              <button className="v2-btn sm" style={{ flex: 1 }} onClick={() => splitCompositeNode(node.id)}>
                <Ungroup size={12} />
                <span>{t("canvas.splitNodes")}</span>
              </button>
            </div>

            {node.data?.contract && (
              <div className="v2-contract-summary">
                <div style={{ fontWeight: 600, color: "var(--accent-lime)", fontSize: 10.5 }}>
                  {t("inspector.contractTitle", { frames: node.data.contract.totalFrames || 24, fps: node.data.contract.fps || 24 })}
                </div>
                <div className="mono" style={{ fontSize: 10, color: "var(--text-3)" }}>
                  {t("inspector.contractBeatsLine", {
                    anticipation: node.data.contract.beats?.anticipationFrame ?? 2,
                    impact: node.data.contract.beats?.impactFrame ?? 8,
                    dissipate: node.data.contract.beats?.dissipateFrame ?? 22,
                    point: (node.data.contract.anchors?.impactPoint || [64, 72]).join(",")
                  })}
                </div>
              </div>
            )}

            <div className="v2-field">
              <label>{t("inspector.childrenLabel")}</label>
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                {sortedCompChildren.map((ch: VfxNode, idx: number) => {
                  const chDef = ch.data?.assetId ? registry?.get(ch.type, ch.data.assetId) : null;
                  const zVal = ch.data?.zOrder ?? 30;
                  const fSpan =
                    ch.data?.frameStart !== undefined && ch.data?.frameEnd !== undefined
                      ? `f${ch.data.frameStart}-${ch.data.frameEnd}`
                      : "";
                  return (
                    <div key={ch.id || idx} className="v2-child-z-row">
                      <button
                        type="button"
                        className="v2-child-z-main"
                        onClick={() => setActiveCompositeChildId(ch.id)}
                        title={t("inspector.childEditHint")}
                      >
                        <Layers size={11} color="var(--accent-lime)" style={{ flexShrink: 0 }} />
                        <span className="mono v2-z-badge">Z{zVal}</span>
                        <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", textAlign: "left" }}>
                          {ch.data?.name || chDef?.name || typeName(ch.type)}
                        </span>
                        {fSpan && (
                          <span className="mono" style={{ fontSize: 9.5, color: "var(--text-3)" }}>
                            {fSpan}
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        className="v2-btn icon sm"
                        style={{ width: 20, height: 22 }}
                        disabled={idx === 0}
                        title={t("inspector.moveDownHint")}
                        onClick={() => reorderCompositeChildZ(node.id, ch.id, -1)}
                      >
                        <ArrowDown size={10} />
                      </button>
                      <button
                        type="button"
                        className="v2-btn icon sm"
                        style={{ width: 20, height: 22 }}
                        disabled={idx === sortedCompChildren.length - 1}
                        title={t("inspector.moveUpHint")}
                        onClick={() => reorderCompositeChildZ(node.id, ch.id, 1)}
                      >
                        <ArrowUp size={10} />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        )}

        {/* Body primary actions */}
        {node.type === "body" && (
          <>
            <div className="v2-field">
              <label>{t("inspector.bodyLabel")}</label>
              <select
                className="v2-select"
                value={node.data?.assetId || "hit_burst"}
                onChange={e => setNodeData({ assetId: e.target.value })}
              >
                {(registry?.list("body") || []).map((b: any) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <button className="v2-btn sm lime" style={{ flex: 1 }} onClick={() => triggerAiEdit("body")}>
                <Sparkles size={12} />
                <span>{t("inspector.aiEdit")}</span>
              </button>
              {assetDef?.hasBackup && (
                <button className="v2-btn sm" onClick={handleRevertAiAsset} title={t("inspector.revertTitle")}>
                  <Undo2 size={12} />
                  <span>{t("inspector.revertBtn")}</span>
                </button>
              )}
              <button className="v2-btn sm" onClick={triggerSaveAsCard} title={t("inspector.saveCardTitle")}>
                <BookmarkPlus size={12} />
                <span>{t("inspector.saveCardBtn")}</span>
              </button>
              <button className="v2-btn sm" onClick={() => setSketchModalOpts({ boundNodeId: node.id })} title={t("inspector.sketchTitle")}>
                <Brush size={12} />
                <span>{t("inspector.sketchBtn")}</span>
              </button>
              {assetDef?.aiGenerated && !activeChild && (
                <button className="v2-btn sm" onClick={triggerSplitPart} title={t("inspector.splitTitle")}>
                  <Scissors size={12} />
                  <span>{t("inspector.splitBtn")}</span>
                </button>
              )}
            </div>

            {/* Child temporal/depth controls inside composite */}
            {activeChild && (
              <div className="v2-grid-2" style={{ marginTop: 2 }}>
                <div className="v2-field">
                  <label>{t("inspector.zOrderLabel")}</label>
                  <input
                    type="number"
                    className="v2-input mono"
                    value={node.data?.zOrder ?? 30}
                    onChange={e => setNodeData({ zOrder: Number(e.target.value) || 30 })}
                  />
                </div>
                <div className="v2-field">
                  <label>{t("inspector.frameSyncLabel")}</label>
                  <button
                    type="button"
                    className={`v2-btn sm ${node.data?.fitToWindow ? "active" : ""}`}
                    onClick={() => setNodeData({ fitToWindow: !node.data?.fitToWindow })}
                  >
                    {node.data?.fitToWindow ? t("inspector.fitLocked") : t("inspector.fitFollow")}
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        {/* Ribbon / Curve primary action */}
        {(node.type === "ribbon" || node.type === "curve") && (
          <div style={{ display: "flex", gap: 6 }}>
            <button className="v2-btn sm lime" style={{ flex: 1 }} onClick={() => setCurveModalNodeId(node.id)}>
              <Spline size={12} />
              <span>{t("inspector.editCurve")}</span>
            </button>
            <button className="v2-btn sm" onClick={triggerSaveAsCard}>
              <BookmarkPlus size={12} />
              <span>{t("inspector.saveCardShort")}</span>
            </button>
          </div>
        )}

        {/* Emitter primary selector */}
        {node.type === "emitter" && (
          <div className="v2-grid-2">
            <div className="v2-field">
              <label>{t("inspector.loopStyleLabel")}</label>
              <select className="v2-select" value={node.data?.pattern || "shield"} onChange={e => setNodeData({ pattern: e.target.value })}>
                <option value="shield">{t("inspector.pattern.shield")}</option>
                <option value="orbit">{t("inspector.pattern.orbit")}</option>
                <option value="rise">{t("inspector.pattern.rise")}</option>
                <option value="frost">{t("inspector.pattern.frost")}</option>
                <option value="heal">{t("inspector.pattern.heal")}</option>
              </select>
            </div>
            <div className="v2-field">
              <label>{t("inspector.radiusLabel")}</label>
              <input
                type="number"
                className="v2-input mono"
                value={node.data?.radius ?? 26}
                onChange={e => setNodeData({ radius: Number(e.target.value) || 26 })}
              />
            </div>
          </div>
        )}

        {/* Palette / Texture / Element picker + AI Edit + Revert */}
        {(node.type === "palette" || node.type === "texture" || node.type === "element") && (
          <>
            <div className="v2-field">
              <label>{node.type === "palette" ? t("inspector.palettePresetLabel") : node.type === "element" ? t("inspector.elementPresetLabel") : t("inspector.textureLabel")}</label>
              <select className="v2-select" value={node.data?.assetId || ""} onChange={e => setNodeData({ assetId: e.target.value })}>
                {(registry?.list(node.type) || []).map((a: any) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
            {node.type === "palette" && assetDef?.colors && (
              <div style={{ display: "flex", height: 12, borderRadius: 4, overflow: "hidden", border: "1px solid var(--border-subtle)" }}>
                {assetDef.colors.map((hex: string, i: number) => (
                  <span key={i} style={{ flex: 1, background: hex }} title={hex} />
                ))}
              </div>
            )}
            {node.type === "element" && (
              <div className="v2-element-meta">
                <div style={{ fontSize: 11, color: "var(--text-2)" }}>
                  {t("inspector.elementMeta")}
                </div>
                <div style={{ fontSize: 10.5, color: "var(--text-3)", display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <span>{t("inspector.audioKitLabel", { kit: assetDef?.name || "" })}</span>
                  {assetDef?.motion && (
                    <span>
                      {t("thumb.motion", { rise: assetDef.motion.rise ?? 0, jitter: assetDef.motion.jitter ?? 0, breakup: assetDef.motion.breakup ?? 0 })}
                    </span>
                  )}
                </div>
              </div>
            )}
            {node.type === "palette" && (
              <button className="v2-btn sm" style={{ width: "100%" }} onClick={() => setPaletteModalOpen(true)}>
                <Palette size={12} />
                <span>{t("inspector.customPaletteBtn")}</span>
              </button>
            )}
            {node.type === "element" && (
              <div style={{ display: "flex", gap: 6 }}>
                <button className="v2-btn sm lime" style={{ flex: 1 }} onClick={() => triggerAiEdit("element")}>
                  <Zap size={12} />
                  <span>{t("inspector.aiEditElement")}</span>
                </button>
                {assetDef?.hasBackup && (
                  <button className="v2-btn sm" onClick={handleRevertAiAsset} title={t("inspector.revertTitleShort")}>
                    <Undo2 size={12} />
                  </button>
                )}
              </div>
            )}
          </>
        )}

        {/* Trait Preset Selector + Parameter Sliders + AI Edit + Revert */}
        {node.type === "trait" && (
          <>
            <div className="v2-field">
              <label>{t("inspector.traitPresetLabel")}</label>
              <select
                className="v2-select"
                value={node.data?.assetId || ""}
                onChange={e => {
                  const nextDef = registry?.get("trait", e.target.value);
                  const nextParams: Record<string, any> = {};
                  if (nextDef?.params) {
                    for (const [k, sp] of Object.entries<any>(nextDef.params)) nextParams[k] = sp.value;
                  }
                  setNodeData({ assetId: e.target.value, name: nextDef?.name || e.target.value, params: nextParams });
                }}
              >
                {(registry?.list("trait") || []).map((t: any) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>

            {assetDef?.params && (
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {Object.entries<any>(assetDef.params).map(([k, spec]) => {
                  const val = node.data?.params?.[k] ?? spec.value;
                  return (
                    <div className="v2-field" key={k}>
                      <label>
                        <span>{spec.label || k}</span>
                        <span className="mono">{val}</span>
                      </label>
                      <input
                        type="range"
                        min={spec.min}
                        max={spec.max}
                        step={spec.step}
                        value={val}
                        onChange={e => setTraitParam(k, Number(e.target.value))}
                      />
                    </div>
                  );
                })}
              </div>
            )}

            <div style={{ display: "flex", gap: 6 }}>
              <button className="v2-btn sm lime" style={{ flex: 1 }} onClick={() => triggerAiEdit("trait")}>
                <Sparkles size={12} />
                <span>{t("inspector.aiEditTrait")}</span>
              </button>
              {assetDef?.hasBackup && (
                <button className="v2-btn sm" onClick={handleRevertAiAsset} title={t("inspector.revertTitleShort")}>
                  <Undo2 size={12} />
                </button>
              )}
              {assetDef?.params && (
                <button
                  className="v2-btn sm"
                  onClick={() => {
                    const defaults: Record<string, any> = {};
                    for (const [k, sp] of Object.entries<any>(assetDef.params)) defaults[k] = sp.value;
                    setNodeData({ params: defaults });
                  }}
                >
                  <RotateCcw size={11} />
                  <span>{t("inspector.resetBtn")}</span>
                </button>
              )}
            </div>
          </>
        )}
      </div>

      {/* Collapsible Accordion 1: Transform */}
      {isLayer && tf && (
        <Accordion title={t("inspector.transformTitle")} subtitle={t("inspector.transformSubtitle")}>
          <div className="v2-grid-2">
            <div className="v2-field">
              <label>{t("inspector.posX")}</label>
              <input
                type="number"
                className="v2-input mono"
                value={tf.x}
                onChange={e => updateNodeTransform(node.id, { x: Number(e.target.value) || 0 }, true)}
              />
            </div>
            <div className="v2-field">
              <label>{t("inspector.posY")}</label>
              <input
                type="number"
                className="v2-input mono"
                value={tf.y}
                onChange={e => updateNodeTransform(node.id, { y: Number(e.target.value) || 0 }, true)}
              />
            </div>
            <div className="v2-field">
              <label>{t("inspector.scaleX")}</label>
              <input
                type="number"
                step="0.05"
                className="v2-input mono"
                value={tf.scaleX}
                onChange={e => updateNodeTransform(node.id, { scaleX: Number(e.target.value) || 1 }, true)}
              />
            </div>
            <div className="v2-field">
              <label>{t("inspector.scaleY")}</label>
              <input
                type="number"
                step="0.05"
                className="v2-input mono"
                value={tf.scaleY}
                onChange={e => updateNodeTransform(node.id, { scaleY: Number(e.target.value) || 1 }, true)}
              />
            </div>
            <div className="v2-field">
              <label>{t("inspector.rotation")}</label>
              <input
                type="number"
                step="1"
                className="v2-input mono"
                value={tf.rotationDeg}
                onChange={e => updateNodeTransform(node.id, { rotationDeg: Number(e.target.value) || 0 }, true)}
              />
            </div>
            <div className="v2-field">
              <label>{t("inspector.mirrorLabel")}</label>
              <div style={{ display: "flex", gap: 4 }}>
                <button
                  className={`v2-btn sm ${tf.flipX ? "active" : ""}`}
                  style={{ flex: 1 }}
                  onClick={() => updateNodeTransform(node.id, { flipX: !tf.flipX }, true)}
                >
                  {t("inspector.flipH")}
                </button>
                <button
                  className={`v2-btn sm ${tf.flipY ? "active" : ""}`}
                  style={{ flex: 1 }}
                  onClick={() => updateNodeTransform(node.id, { flipY: !tf.flipY }, true)}
                >
                  {t("inspector.flipV")}
                </button>
              </div>
            </div>
          </div>
          <button
            className="v2-btn sm"
            style={{ alignSelf: "flex-start" }}
            onClick={() => updateNodeTransform(node.id, { ...DEFAULT_TRANSFORM }, true)}
          >
            <RotateCcw size={11} />
            <span>{t("inspector.resetTransform")}</span>
          </button>
        </Accordion>
      )}

      {/* Collapsible Accordion 2: Physical Sound Style */}
      {isLayer && node.type !== "composite" && (
        <Accordion
          title={t("inspector.audioTitle")}
          subtitle={
            node.data?.audioRecipe?.recipeId
              ? getAudioRecipeLabel(node.data.audioRecipe.recipeId)
              : t("inspector.audioFollowDefault")
          }
        >
          <div className="v2-field">
            <label>{t("inspector.audioPresetLabel")}</label>
            <select
              className="v2-select"
              value={node.data?.audioRecipe?.recipeId || ""}
              onChange={e => {
                const rid = e.target.value;
                const rec = rid ? (PHYSICAL_RECIPES as Record<string, any>)[rid] : null;
                setNodeData({
                  audioRecipe: rec ? { ...rec, recipeId: rid } : null
                });
                if (rid) {
                  unlockAudioContext();
                  const audition = previewSingleRecipeWav(rid, 0.95);
                  playStereoBuffer(audition.L, audition.R, false);
                }
                showToast(rid ? t("inspector.toastAudioSwitched", { name: getAudioRecipeLabel(rid) }) : t("inspector.toastAudioRestored"));
              }}
            >
              <option value="">{t("inspector.audioFollowOption")}</option>
              {Object.keys(PHYSICAL_RECIPES).map(id => (
                <option key={id} value={id}>
                  {getAudioRecipeLabel(id)}
                </option>
              ))}
            </select>
          </div>
          <div className="v2-field">
            <label>{t("inspector.materialLabel")}</label>
            <select
              className="v2-select"
              value={node.data?.audioRecipe?.material || ""}
              onChange={e => {
                const mat = e.target.value;
                setNodeData({
                  audioRecipe: mat ? { ...(node.data?.audioRecipe || {}), material: mat } : null
                });
              }}
            >
              <option value="">{t("inspector.materialDefault")}</option>
              {Object.entries<any>(MATERIALS).map(([id, m]) => (
                <option key={id} value={id}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            <button
              className="v2-btn sm lime"
              style={{ flex: 1 }}
              onClick={() => {
                unlockAudioContext();
                const rid = node.data?.audioRecipe?.recipeId || node.data?.audioRecipe?.material || "steel_slash";
                const audition = previewSingleRecipeWav(rid, 1.0);
                playStereoBuffer(audition.L, audition.R, false);
              }}
            >
              <Volume2 size={12} />
              <span>{t("inspector.auditionBtn")}</span>
            </button>
            <button
              className="v2-btn sm"
              style={{ flex: 1 }}
              onClick={async () => {
                try {
                  const res = await getHostBridge().fitAudioSample?.({
                    materialHint: node.data?.audioRecipe?.material || "impact",
                    recipeIdHint: node.data?.audioRecipe?.recipeId || ""
                  });
                  if (res?.ok && res.recipe) {
                    setNodeData({ audioRecipe: res.recipe });
                    unlockAudioContext();
                    const audition = previewSingleRecipeWav(res.recipe, 1.0);
                    playStereoBuffer(audition.L, audition.R, false);
                    showToast(t("inspector.toastAudioMatched"));
                  }
                } catch (err: any) {
                  console.error("[inspector] audio match failed", err);
                  showToast(t("inspector.toastMatchFailed"));
                }
              }}
            >
              <span>{t("inspector.optimizeBtn")}</span>
            </button>
          </div>
        </Accordion>
      )}
    </div>
  );
};
