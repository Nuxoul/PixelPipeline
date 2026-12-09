import React, { useEffect } from "react";
import { useStudioStore } from "@ui/store/studio-store";
import { ActivityRail } from "@ui/components/ActivityRail";
import { TopWorkspaceBar } from "@ui/components/TopWorkspaceBar";
import { LeftResourceDock } from "@ui/pp/files-Dock"; // PixelPipeline
import { NoFile } from "@ui/pp/files-Tabs";
import { ppKeys } from "@ui/pp/files-keys";
import { NodeCanvas } from "@ui/components/NodeCanvas";
import { MultiTrackTimeline } from "@ui/components/MultiTrackTimeline";
import { StageViewport } from "@ui/components/StageViewport";
import { PromptComposer } from "@ui/components/PromptComposer";
import { ReferenceGalleryView } from "@ui/components/ReferenceGalleryView";
import { SettingsView } from "@ui/components/SettingsView";
import { PaletteEditorModal } from "@ui/components/PaletteEditorModal";
import { CurveEditorModal } from "@ui/components/CurveEditorModal";
import { SketchShapeModal } from "@ui/components/SketchShapeModal";
import { CardEcosystemModal } from "@ui/components/CardEcosystemModal";
import { togglePlay } from "@ui/pp/stage-look"; // PixelPipeline

export const App: React.FC = () => {
  const boot = useStudioStore(s => s.boot);
  const activeSection = useStudioStore(s => s.activeSection);
  const leftDockOpen = useStudioStore(s => s.leftDockOpen);
  const rightDockOpen = useStudioStore(s => s.rightDockOpen);
  const toast = useStudioStore(s => s.toast);

  useEffect(() => {
    boot();
  }, [boot]);

  // Global keyboard shortcuts (Cmd/Ctrl+S save, Cmd/Ctrl+Z undo/redo, Delete remove selected nodes)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (ppKeys(e)) return; // PixelPipeline: windows in front of the page, more keys
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const mod = e.metaKey || e.ctrlKey;
      const st = useStudioStore.getState();
      if (st.activeSection !== "workbench") return;
      if (mod && e.key.toLowerCase() === "s") {
        e.preventDefault();
        st.saveActiveNow();
      } else if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) st.redo();
        else st.undo();
      } else if (e.key === "Delete" || e.key === "Backspace") {
        if (st.selectedNodeIds.length) {
          e.preventDefault();
          st.removeSelectedNodes();
        }
      } else if (e.key === " ") {
        e.preventDefault();
        if (!e.repeat) togglePlay(); // PixelPipeline
      } else if (!mod && e.key.toLowerCase() === "f") {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent("vfx-auto-focus"));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div className="v2-app-frame">
      <ActivityRail />

      <div className="v2-section-host">
        {activeSection === "workbench" && (
          <div className="v2-shell">
            <TopWorkspaceBar />

            <div className={`v2-main ${!rightDockOpen ? "right-off" : ""}`}>
              <main className="v2-center">
                <div className="v2-canvas-stage-host">
                  <LeftResourceDock />
                  <NodeCanvas>
                    <PromptComposer />
                  </NodeCanvas>
                  <NoFile />
                </div>
                <MultiTrackTimeline />
              </main>

              <StageViewport />
            </div>
          </div>
        )}

        {activeSection === "gallery" && <ReferenceGalleryView />}
        {activeSection === "settings" && <SettingsView />}
      </div>

      <PaletteEditorModal />
      <CurveEditorModal />
      <SketchShapeModal />
      <CardEcosystemModal />
      {toast && <div className="v2-toast">{toast}</div>}
    </div>
  );
};
