import React, { useEffect, useState } from "react";
import { Check, Copy, Download, FileInput, Plus, Save, Sparkles, Trash2, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { getCommunityPixelfxPresets, getVfxLifecyclePhases, type CommunityPixelfxPreset, type VfxLifecyclePhase } from "@ui/config/studio-modules";
import { getHostBridge } from "@ui/bridge/index";
import { useStudioStore } from "@ui/store/studio-store";

type CardModalMode = "community" | "save" | "import" | "detail";

export const CardEcosystemModal: React.FC = () => {
  const { t } = useTranslation();
  const tabs = useStudioStore(s => s.tabs);
  const activePath = useStudioStore(s => s.activePath);
  const selectedNodeIds = useStudioStore(s => s.selectedNodeIds);
  const cards = useStudioStore(s => s.cards);
  const refreshCards = useStudioStore(s => s.refreshCards);
  const showToast = useStudioStore(s => s.showToast);

  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<CardModalMode>("community");
  const [busy, setBusy] = useState(false);

  // Save state
  const [cardName, setCardName] = useState(() => t("cards.newCardName"));
  const [cardPhase, setCardPhase] = useState<VfxLifecyclePhase>("process");
  const [triggersStr, setTriggersStr] = useState("");
  const [notesOpen, setNotesOpen] = useState(false);
  const [designCot, setDesignCot] = useState("");
  const [sourceCode, setSourceCode] = useState("");

  // Smart paste import state
  const [pasteText, setPasteText] = useState("");

  // Detail state
  const [detailCard, setDetailCard] = useState<any | null>(null);

  useEffect(() => {
    const onOpen = async (e: Event) => {
      const d = (e as CustomEvent).detail || {};
      const m: CardModalMode = d.mode === "pixelfx" ? "community" : (d.mode || "community");
      setMode(m);
      setOpen(true);

      if (m === "save") {
        const active = tabs.find(tab => tab.path === activePath);
        const selNodes = active?.file.graph.nodes.filter(n => selectedNodeIds.includes(n.id)) || [];
        const baseName = d.presetName || selNodes[0]?.data?.name || active?.file.name || t("cards.customStyle");
        setCardName(baseName);
        setCardPhase(selNodes.some(n => n.type === "composite") ? "composite" : "process");
        setTriggersStr(baseName.replace(/\s+/g, "").slice(0, 10));
        setDesignCot(d.designCot || "");
        setSourceCode(d.sourceCode || "");
        setNotesOpen(false);
      } else if (m === "detail" && d.cardId) {
        try {
          const full = await getHostBridge().getCard?.(d.cardId);
          setDetailCard(full || null);
        } catch (err: any) {
          console.error("[cards] read failed", err);
          showToast(t("cards.toastReadFailed"));
        }
      }
    };
    window.addEventListener("vfx-open-card-modal", onOpen);
    return () => window.removeEventListener("vfx-open-card-modal", onOpen);
  }, [tabs, activePath, selectedNodeIds, t]);

  if (!open) return null;

  const isPresetInstalled = (trigger: string) =>
    (cards || []).some(c => (c.triggers || []).includes(trigger));

  const handleEnablePreset = async (preset: CommunityPixelfxPreset) => {
    setBusy(true);
    try {
      await getHostBridge().importPixelfxSample?.({
        name: preset.name,
        triggers: [preset.trigger],
        phase: preset.phase,
        paletteId: preset.paletteId,
        markdown: preset.markdown,
        code: preset.code
      });
      await refreshCards();
      showToast(t("cards.toastPresetEnabled", { name: preset.name, trigger: preset.trigger }));
    } catch (err: any) {
      console.error("[cards] enable preset failed", err);
      showToast(t("cards.toastEnableFailed"));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveCard = async () => {
    setBusy(true);
    try {
      const active = tabs.find(tab => tab.path === activePath);
      const selNodes = active?.file.graph.nodes.filter(n => selectedNodeIds.includes(n.id)) || [];
      const fallbackNodes =
        active?.file.graph.nodes.filter(n => ["body", "ribbon", "curve", "projectile", "beam", "emitter", "composite"].includes(n.type)) || [];
      const captureNodes = selNodes.length ? selNodes : fallbackNodes;
      const triggers = triggersStr
        .split(/[,，\s]+/)
        .map(s => s.replace(/^@/, "").trim())
        .filter(Boolean);

      // Automatically resolve AI body source code if user didn't pass sourceCode explicitly
      let resolvedSource = sourceCode;
      if (!resolvedSource) {
        const firstBody = captureNodes.find(n => n.type === "body" && n.data?.assetId)
          || captureNodes.find(n => n.type === "composite")?.data?.children?.find((c: any) => c.type === "body" && c.data?.assetId);
        if (firstBody?.data?.assetId && getHostBridge().fetchGeneratedSource) {
          resolvedSource = (await getHostBridge().fetchGeneratedSource!("body", firstBody.data.assetId).catch(() => "")) || "";
        }
      }

      await getHostBridge().saveCard?.({
        name: cardName.trim() || t("cards.customStyle"),
        phase: cardPhase,
        triggers,
        summary: t("cards.summaryFrom", { file: active?.file.name || t("cards.currentProject") }),
        designCot: designCot.trim() || `# ${cardName.trim() || t("cards.customStyle")}\n`,
        selectionNodes: captureNodes,
        ...(resolvedSource ? { sourceFiles: { "reference.js": resolvedSource } } : {}),
        sourceType: "user"
      });
      await refreshCards();
      showToast(t("cards.toastSavedAs", { trigger: triggers[0] || cardName }));
      setOpen(false);
    } catch (err: any) {
      console.error("[cards] save failed", err);
      showToast(t("cards.toastSaveFailed"));
    } finally {
      setBusy(false);
    }
  };

  const handleSmartImport = async () => {
    if (!pasteText.trim()) {
      showToast(t("cards.pasteHint"));
      return;
    }
    setBusy(true);
    try {
      const res = await getHostBridge().importCardFromPackage?.(pasteText.trim());
      await refreshCards();
      const trig = res?.card?.triggers?.[0] || res?.card?.name || t("cards.newStyleFallback");
      const hint =
        res?.detectedKind === "pixelfx"
          ? t("cards.toastAdapted", { trigger: trig })
          : t("cards.toastImportedCard", { trigger: trig });
      showToast(hint);
      setPasteText("");
      setOpen(false);
    } catch (err: any) {
      console.error("[cards] import failed", err);
      showToast(t("cards.toastImportFailed"));
    } finally {
      setBusy(false);
    }
  };

  const handleExportDetail = async () => {
    if (!detailCard) return;
    try {
      const bundle = await getHostBridge().exportCardBundle?.(detailCard.id);
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${detailCard.id}.vfxcard.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast(t("cards.toastExportedFile", { file: `${detailCard.id}.vfxcard.json` }));
    } catch (err: any) {
      console.error("[cards] export failed", err);
      showToast(t("cards.toastExportFailed"));
    }
  };

  const handleDeleteDetail = async () => {
    if (!detailCard) return;
    try {
      await getHostBridge().deleteCard?.(detailCard.id);
      await refreshCards();
      showToast(t("cards.toastDeleted", { name: detailCard.name }));
      setOpen(false);
    } catch (err: any) {
      console.error("[cards] delete failed", err);
      showToast(t("cards.toastDeleteFailed"));
    }
  };

  return (
    <div className="v2-modal-backdrop" onClick={() => setOpen(false)}>
      <div className="v2-modal" style={{ maxWidth: 560 }} onClick={e => e.stopPropagation()}>
        <div className="v2-modal-head">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Sparkles size={15} color="var(--accent-lime)" />
            <span style={{ fontWeight: 600 }}>
              {mode === "detail" ? t("cards.detailTitle", { name: detailCard?.name || "" }) : t("cards.addTitle")}
            </span>
          </div>
          <div style={{ display: "flex", gap: 5, alignItems: "center" }}>
            {mode !== "detail" && (
              <>
                <button
                  className={`v2-btn sm ${mode === "community" ? "active" : ""}`}
                  onClick={() => setMode("community")}
                >
                  {t("cards.tabCommunity")}
                </button>
                <button
                  className={`v2-btn sm ${mode === "save" ? "active" : ""}`}
                  onClick={() => setMode("save")}
                >
                  {t("cards.tabSave")}
                </button>
                <button
                  className={`v2-btn sm ${mode === "import" ? "active" : ""}`}
                  onClick={() => setMode("import")}
                >
                  {t("cards.tabImport")}
                </button>
              </>
            )}
            <button className="v2-btn icon sm" onClick={() => setOpen(false)}>
              <X size={14} />
            </button>
          </div>
        </div>

        <div className="v2-modal-body" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {mode === "community" && (
            <>
              <div style={{ fontSize: 12, color: "var(--text-3)" }}>
                {t("cards.communityIntro")}
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {getCommunityPixelfxPresets().map(p => {
                  const installed = isPresetInstalled(p.trigger);
                  return (
                    <div
                      key={p.id}
                      style={{
                        padding: 12,
                        borderRadius: 8,
                        background: "var(--bg-surface-2)",
                        border: "1px solid var(--border-subtle)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 12
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                          <span style={{ fontWeight: 600, fontSize: 13 }}>{p.name}</span>
                          <span className="mono" style={{ fontSize: 11, color: "var(--accent-lime)" }}>
                            @{p.trigger}
                          </span>
                        </div>
                        <div style={{ fontSize: 11.5, color: "var(--text-3)" }}>{p.summary}</div>
                      </div>
                      <button
                        className={`v2-btn sm ${installed ? "" : "lime"}`}
                        disabled={busy || installed}
                        onClick={() => handleEnablePreset(p)}
                      >
                        {installed ? <Check size={12} /> : <Plus size={12} />}
                        <span>{installed ? t("cards.enabled") : t("cards.enable")}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {mode === "save" && (
            <>
              <div style={{ fontSize: 12, color: "var(--text-3)" }}>
                {t("cards.saveIntro")}
              </div>
              <div className="v2-grid-2">
                <div className="v2-field">
                  <label>{t("cards.nameLabel")}</label>
                  <input className="v2-input" value={cardName} onChange={e => setCardName(e.target.value)} />
                </div>
                <div className="v2-field">
                  <label>{t("cards.phaseLabel")}</label>
                  <select
                    className="v2-select"
                    value={cardPhase}
                    onChange={e => setCardPhase(e.target.value as VfxLifecyclePhase)}
                  >
                    {getVfxLifecyclePhases().map(p => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="v2-field">
                <label>{t("cards.triggersLabel")}</label>
                <input
                  className="v2-input mono"
                  value={triggersStr}
                  onChange={e => setTriggersStr(e.target.value)}
                  placeholder={t("cards.triggersPlaceholder")}
                />
              </div>
              <button
                className="v2-btn sm"
                style={{ alignSelf: "flex-start" }}
                onClick={() => setNotesOpen(v => !v)}
              >
                {notesOpen ? t("cards.notesCollapse") : t("cards.notesAdd")}
              </button>
              {notesOpen && (
                <textarea
                  className="v2-textarea"
                  style={{ height: 96 }}
                  value={designCot}
                  onChange={e => setDesignCot(e.target.value)}
                  placeholder={t("cards.notesPlaceholder")}
                />
              )}
            </>
          )}

          {mode === "import" && (
            <>
              <div style={{ fontSize: 12, color: "var(--text-3)", display: "flex", alignItems: "center", gap: 6 }}>
                <FileInput size={14} color="var(--accent-lime)" />
                <span>{t("cards.importIntro")}</span>
              </div>
              <textarea
                className="v2-textarea mono"
                style={{ height: 200 }}
                value={pasteText}
                onChange={e => setPasteText(e.target.value)}
                placeholder={t("cards.importPlaceholder")}
              />
            </>
          )}

          {mode === "detail" && detailCard && (
            <>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 12 }}>
                <span className="mono" style={{ color: "var(--accent-lime)" }}>
                  {t("cards.triggersPrefix")} {(detailCard.triggers || []).map((t: string) => `@${t}`).join("  ")}
                </span>
                <span style={{ color: "var(--text-3)" }}>
                  {detailCard.builtin ? t("cards.builtinStyle") : t("cards.myStyle")}
                </span>
              </div>
              <div style={{ fontSize: 12.5, color: "var(--text-2)" }}>{detailCard.summary}</div>
              {detailCard.designCot && (
                <pre
                  className="mono v2-scroll"
                  style={{
                    background: "var(--bg-input)",
                    padding: 10,
                    borderRadius: 6,
                    maxHeight: 180,
                    overflow: "auto",
                    fontSize: 11,
                    whiteSpace: "pre-wrap"
                  }}
                >
                  {detailCard.designCot}
                </pre>
              )}
            </>
          )}
        </div>

        <div className="v2-modal-foot">
          {mode === "detail" && detailCard && (
            <>
              {!detailCard.builtin && (
                <button className="v2-btn danger" onClick={handleDeleteDetail}>
                  <Trash2 size={13} />
                  <span>{t("common.delete")}</span>
                </button>
              )}
              <button
                className="v2-btn"
                onClick={async () => {
                  const bundle = await getHostBridge().exportCardBundle?.(detailCard.id);
                  await navigator.clipboard?.writeText(JSON.stringify(bundle, null, 2)).catch(() => {});
                  showToast(t("cards.toastCopiedShare"));
                }}
              >
                <Copy size={13} />
                <span>{t("cards.copyShare")}</span>
              </button>
              <button className="v2-btn lime" onClick={handleExportDetail}>
                <Download size={13} />
                <span>{t("cards.exportFile")}</span>
              </button>
            </>
          )}
          {mode === "save" && (
            <button className="v2-btn lime" onClick={handleSaveCard} disabled={busy}>
              <Save size={13} />
              <span>{busy ? t("common.saving") : t("cards.saveCard")}</span>
            </button>
          )}
          {mode === "import" && (
            <button className="v2-btn lime" onClick={handleSmartImport} disabled={busy || !pasteText.trim()}>
              <FileInput size={13} />
              <span>{busy ? t("cards.importing") : t("cards.smartImport")}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
