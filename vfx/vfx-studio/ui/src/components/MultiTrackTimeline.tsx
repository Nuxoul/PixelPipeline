import React, { useMemo } from "react";
import { ChevronDown, ChevronUp, Eye, EyeOff, Film } from "lucide-react";
import { useTranslation } from "react-i18next";
import { findNodeOrChild, useStudioStore } from "@ui/store/studio-store";
import { compileVfxFile } from "@sdk/core/vfx-file.js";
import type { VfxNode } from "@ui/types/studio";
import { hold, letGo } from "@ui/pp/stage-state"; // PixelPipeline

const LAYER_TYPES = new Set(["body", "ribbon", "curve", "custom_shape", "projectile", "beam", "emitter"]);

interface TrackEntry {
  id: string;
  parentCompositeId: string | null;
  name: string;
  role: string;
  bypass: boolean;
  solo: boolean;
  start: number;
  end: number;
}

export const MultiTrackTimeline: React.FC = () => {
  const { t } = useTranslation();
  const timelineOpen = useStudioStore(s => s.timelineOpen);
  const toggleTimeline = useStudioStore(s => s.toggleTimeline);
  const tabs = useStudioStore(s => s.tabs);
  const activePath = useStudioStore(s => s.activePath);
  const registry = useStudioStore(s => s.registry);
  const clipRuntime = useStudioStore(s => s.clipRuntime);
  const currentFrame = useStudioStore(s => s.currentFrame);
  const selectedNodeIds = useStudioStore(s => s.selectedNodeIds);
  const activeCompositeChildId = useStudioStore(s => s.activeCompositeChildId);
  const setSelection = useStudioStore(s => s.setSelection);
  const setActiveCompositeChildId = useStudioStore(s => s.setActiveCompositeChildId);
  const setCurrentFrame = useStudioStore(s => s.setCurrentFrame);
  const mutateActiveFile = useStudioStore(s => s.mutateActiveFile);

  const activeTab = tabs.find(t => t.path === activePath) || null;
  const totalFrames = clipRuntime.render?.frameCount || activeTab?.file.playback?.frames || 20;

  const tracks = useMemo<TrackEntry[]>(() => {
    if (!activeTab) return [];
    const compiled = compileVfxFile(activeTab.file, registry);
    const fps = compiled.clip.fps || 24;
    const out: TrackEntry[] = [];

    const pushTrack = (n: VfxNode, parentComp: VfxNode | null) => {
      let start = n.data?.frameStart ?? 0;
      let end = n.data?.frameEnd ?? totalFrames - 1;
      if (n.type === "body" && n.data?.frameEnd === undefined) {
        const def = registry?.get("body", n.data?.assetId || "hit_burst");
        const span = Math.max(8, Math.round(((def?.durationSec || 0.8) * fps) / (n.data?.timeScale ?? 1)));
        end = Math.min(totalFrames - 1, start + span - 1);
      } else if (n.type === "beam") {
        start = n.data?.frameStart ?? 1;
        end = Math.min(totalFrames - 1, start + (n.data?.chargeFrames ?? 4) + (n.data?.holdFrames ?? 8) + (n.data?.fadeFrames ?? 5) - 1);
      }
      const defName = n.data?.assetId ? registry?.get(n.type, n.data.assetId)?.name : null;
      const baseName = n.data?.name || defName || n.type;
      out.push({
        id: n.id,
        parentCompositeId: parentComp?.id || null,
        name: parentComp ? `${parentComp.data?.name || t("timeline.composite")} / ${baseName}` : baseName,
        role: n.data?.role || "",
        bypass: Boolean(n.bypass || parentComp?.bypass),
        solo: Boolean(n.data?.solo),
        start: Math.max(0, start),
        end: Math.max(start + 1, Math.min(totalFrames - 1, end))
      });
    };

    for (const n of activeTab.file.graph.nodes) {
      if (n.type === "composite" && Array.isArray(n.data?.children)) {
        for (const ch of n.data.children as VfxNode[]) {
          if (LAYER_TYPES.has(ch.type)) pushTrack(ch, n);
        }
      } else if (LAYER_TYPES.has(n.type)) {
        pushTrack(n, null);
      }
    }
    return out;
  }, [activeTab, registry, totalFrames, t]);

  const selectTrack = (tr: TrackEntry) => {
    if (tr.parentCompositeId) {
      setSelection([tr.parentCompositeId]);
      setActiveCompositeChildId(tr.id);
    } else {
      setSelection([tr.id]);
    }
  };

  const startBarDrag = (tr: TrackEntry, mode: "move" | "left" | "right", origStart: number, origEnd: number) =>
    (e: React.PointerEvent) => {
      e.stopPropagation();
      e.preventDefault();
      selectTrack(tr);
      const laneEl = (e.currentTarget as HTMLElement).closest(".v2-tl-lane") as HTMLElement | null;
      if (!laneEl) return;
      const laneWidth = Math.max(100, laneEl.clientWidth);
      const startX = e.clientX;
      const pxPerFrame = laneWidth / totalFrames;
      const before = JSON.stringify(activeTab?.file); // PixelPipeline: what Ctrl+Z brings back; a click alone changes nothing
      let dragged = 0;
      hold();

      const onMove = (ev: PointerEvent) => {
        const df = Math.round((ev.clientX - startX) / pxPerFrame);
        if (df === dragged) return; // PixelPipeline
        dragged = df;
        mutateActiveFile(
          f => {
            const found = findNodeOrChild(f.graph.nodes, tr.id);
            if (!found) return;
            const n = found.node;
            n.data = { ...(n.data || {}) };
            if (mode === "move") {
              const span = origEnd - origStart;
              const ns = Math.max(0, Math.min(totalFrames - 2, origStart + df));
              n.data.frameStart = ns;
              if (n.type !== "beam") n.data.frameEnd = ns + span;
            } else if (mode === "left") {
              n.data.frameStart = Math.max(0, Math.min(origEnd - 1, origStart + df));
            } else {
              n.data.frameEnd = Math.max(origStart + 1, Math.min(95, origEnd + df));
            }
          },
          { pushUndo: false, rebake: "preview" }
        );
      };
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        letGo(useStudioStore.getState().clipRuntime.version); // PixelPipeline
        const now = useStudioStore.getState(), file = now.tabs.find(x => x.path === now.activePath)?.file;
        if (JSON.stringify(file) !== before) mutateActiveFile(() => {}, { pushUndo: true, undoFrom: before, rebake: "full" });
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    };

  return (
    <section className={`v2-timeline ${timelineOpen ? "" : "collapsed"}`}>
      <div className="v2-tl-bar">
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Film size={12} color="var(--accent-lime)" />
          <span style={{ fontWeight: 600, fontSize: 11.5 }}>{t("timeline.title")} {t("timeline.trackCount", { count: tracks.length })}</span>
          <span className="mono" style={{ fontSize: 10.5, color: "var(--text-3)" }}>
            {t("timeline.frameRange", { end: String(totalFrames).padStart(2, "0") })}
          </span>
        </div>
        <button className="v2-btn icon sm" onClick={toggleTimeline} title={t("timeline.toggleHint")}>
          {timelineOpen ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
        </button>
      </div>

      {timelineOpen && (
        <div className="v2-tl-tracks">
          {tracks.map(tr => {
            const selected = activeCompositeChildId ? activeCompositeChildId === tr.id : selectedNodeIds.includes(tr.id);
            const leftPct = (tr.start / totalFrames) * 100;
            const widthPct = Math.max(4, ((tr.end - tr.start + 1) / totalFrames) * 100);
            const headPct = ((currentFrame + 0.5) / totalFrames) * 100;
            return (
              <div key={tr.id} className={`v2-tl-row ${selected ? "selected" : ""}`}>
                <div className="v2-tl-label" onClick={() => selectTrack(tr)}>
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: 11 }} title={tr.name}>
                    {tr.name}
                  </span>
                  <div style={{ display: "flex", gap: 3 }}>
                    <button
                      className={`v2-btn sm ${tr.solo ? "lime" : ""}`}
                      style={{ height: 18, padding: "0 4px", fontSize: 9.5 }}
                      onClick={e => {
                        e.stopPropagation();
                        mutateActiveFile(f => {
                          const found = findNodeOrChild(f.graph.nodes, tr.id);
                          if (found) found.node.data = { ...(found.node.data || {}), solo: !found.node.data?.solo };
                        });
                      }}
                      title={t("timeline.soloHint")}
                    >
                      S
                    </button>
                    <button
                      className="v2-btn icon sm"
                      style={{ width: 18, height: 18 }}
                      onClick={e => {
                        e.stopPropagation();
                        mutateActiveFile(f => {
                          const found = findNodeOrChild(f.graph.nodes, tr.id);
                          if (found) found.node.bypass = !found.node.bypass;
                        });
                      }}
                      title={t("timeline.toggleTrackHint")}
                    >
                      {tr.bypass ? <EyeOff size={10} /> : <Eye size={10} />}
                    </button>
                  </div>
                </div>

                <div
                  className="v2-tl-lane"
                  onClick={e => {
                    const r = e.currentTarget.getBoundingClientRect();
                    const f = Math.floor(((e.clientX - r.left) / r.width) * totalFrames);
                    setCurrentFrame(f);
                    selectTrack(tr);
                  }}
                >
                  <div
                    className="v2-tl-clip"
                    style={{ left: `${leftPct}%`, width: `${widthPct}%`, opacity: tr.bypass ? 0.4 : 1 }}
                    onPointerDown={startBarDrag(tr, "move", tr.start, tr.end)}
                  >
                    <span className="v2-tl-handle left" onPointerDown={startBarDrag(tr, "left", tr.start, tr.end)} />
                    <span className="mono" style={{ pointerEvents: "none", fontSize: 9.5 }}>
                      {tr.start}–{tr.end}f {tr.role ? `· ${tr.role}` : ""}
                    </span>
                    <span className="v2-tl-handle right" onPointerDown={startBarDrag(tr, "right", tr.start, tr.end)} />
                  </div>
                  <div className="v2-playhead" style={{ left: `${headPct}%` }} />
                </div>
              </div>
            );
          })}
          {tracks.length === 0 && (
            <div style={{ padding: 14, color: "var(--text-3)", fontSize: 11 }}>
              {t("timeline.empty")}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
