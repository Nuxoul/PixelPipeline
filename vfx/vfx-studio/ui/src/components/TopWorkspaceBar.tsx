import React, { useState } from "react";
import { ChevronDown, Cpu, Download, PanelLeft, PanelRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useStudioStore } from "@ui/store/studio-store";
import { FileTabs, FileTools } from "@ui/pp/files-Tabs"; // PixelPipeline
import { ExportButtons } from "@ui/pp/export-buttons"; // PixelPipeline
import { AiChip } from "@ui/pp/ai-settings"; // PixelPipeline
import { UPSTREAM } from "@ui/pp/ai-upstream"; // PixelPipeline

export const TopWorkspaceBar: React.FC = () => {
  const { t } = useTranslation();
  const setActiveSection = useStudioStore(s => s.setActiveSection);
  const leftDockOpen = useStudioStore(s => s.leftDockOpen);
  const rightDockOpen = useStudioStore(s => s.rightDockOpen);
  const toggleLeftDock = useStudioStore(s => s.toggleLeftDock);
  const toggleRightDock = useStudioStore(s => s.toggleRightDock);
  const tabs = useStudioStore(s => s.tabs);
  const activePath = useStudioStore(s => s.activePath);
  const aiConfig = useStudioStore(s => s.aiConfig);

  const [exportOpen, setExportOpen] = useState(false);

  const activeTab = tabs.find(tab => tab.path === activePath) || null;

  const aiReady = Boolean(
    aiConfig?.provider === "openai"
      ? aiConfig?.hasApiKey || aiConfig?.apiKey
      : aiConfig?.provider === "anthropic"
        ? aiConfig?.hasAnthropicApiKey || aiConfig?.anthropicApiKey
        : aiConfig?.detectedClis?.length || aiConfig?.claudeDirect
  );

  const triggerExport = (format: "png" | "wav" | "mp4") => {
    setExportOpen(false);
    window.dispatchEvent(new CustomEvent("vfx-trigger-export", { detail: { format } }));
  };

  return (
    <header className="v2-topbar">
      {/* Zone 1: Dock Toggle + Dimension Mode Switch */}
      <div className="v2-tb-left">
        <button
          className={`v2-btn icon ${leftDockOpen ? "active" : ""}`}
          title={t("topbar.toggleLeftDock")}
          onClick={toggleLeftDock}
        >
          <PanelLeft size={14} />
        </button>
      </div>

      <FileTabs />{/* PixelPipeline */}

      {/* Zone 3: Status + More + AI Status Chip + Export + Right Dock */}
      <div className="v2-tb-actions">
        <FileTools />{/* PixelPipeline: undo, redo, tidy up, show all, greyscale, where upstream has a menu; importing is in the list of files */}

        {/* PixelPipeline: which AI, the export to an engine, the other exports */}
        <AiChip />
        <ExportButtons />
        {UPSTREAM && <button
          className="v2-btn"
          title={t("topbar.aiSettingsHint")}
          onClick={() => setActiveSection("settings")}
        >
          <span className={`v2-dot ${aiReady ? "ok" : ""}`} />
          <Cpu size={13} />
          <span>{aiReady ? t("topbar.aiReady") : t("topbar.aiConfigure")}</span>
        </button>}

        {UPSTREAM && <div style={{ position: "relative" }}>
          <button
            className="v2-btn lime"
            disabled={!activeTab}
            onClick={() => {
              setExportOpen(o => !o);
            }}
          >
            <Download size={13} />
            <span>{t("common.export")}</span>
            <ChevronDown size={12} />
          </button>
          {exportOpen && (
            <div className="v2-pop-menu" style={{ right: 0, width: 256 }}>
              <button className="v2-pop-item" onClick={() => triggerExport("png")}>
                <span>{t("topbar.exportPng")}</span>
              </button>
              <button className="v2-pop-item" onClick={() => triggerExport("wav")}>
                <span>{t("topbar.exportWav")}</span>
              </button>
              <button className="v2-pop-item" onClick={() => triggerExport("mp4")}>
                <span>{t("topbar.exportMp4")}</span>
              </button>
            </div>
          )}
        </div>}

        <button
          className={`v2-btn icon ${rightDockOpen ? "active" : ""}`}
          title={t("topbar.toggleRightDock")}
          onClick={toggleRightDock}
        >
          <PanelRight size={14} />
        </button>
      </div>
    </header>
  );
};
