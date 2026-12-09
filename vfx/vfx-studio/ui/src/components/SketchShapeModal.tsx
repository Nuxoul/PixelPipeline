import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Brain,
  Brush,
  Circle,
  Copy,
  MousePointer2,
  Pause,
  Pencil,
  Play,
  Redo2,
  Sparkles,
  Spline,
  Square,
  Trash2,
  Undo2,
  Volume2,
  X
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { clamp, lerp } from "@sdk/core/math.js";
import { ArcCurve } from "@sdk/core/bezier.js";
import {
  CURVE_COLORS,
  correctFreehandStroke,
  fitCurveToBezier,
  sampleCatmullRom,
  sampleEllipsePoints,
  smoothExistingCurve,
  stabilizePoint,
  summarizeCurveGeometry
} from "@sdk/core/custom-shape.js";
import { renderClipFrame } from "@sdk/core/pipeline.js";
import { frameNow, usesAi } from "@ui/pp/stage-ai-draw"; // PixelPipeline
import { getHostBridge } from "@ui/bridge/index";
import { findNodeOrChild, useStudioStore } from "@ui/store/studio-store";
import { ask } from "@ui/pp/files-ask"; // PixelPipeline
import { say } from "@ui/pp/texts-files"; // PixelPipeline
import { generate, whyOf, AiCost, AiFailure, AiTrace } from "@ui/pp/ai-run"; // PixelPipeline

type Pt = [number, number];
type ToolMode = "freehand" | "pen" | "ellipse" | "select";
type SmoothLevel = "standard" | "strong" | "light" | "off";

export interface SketchCurve {
  id: string;
  index: number;
  color: string;
  mode: "freehand" | "bezier" | "ellipse";
  fittedKind?: string;
  points?: Pt[];
  rawPoints?: Pt[];
  cx?: number;
  cy?: number;
  rx?: number;
  ry?: number;
  rotation?: number;
  frameStart: number;
  frameEnd: number;
  peakFrame: number;
  widthPeak: number;
  brushId?: string;
  note: string;
}

type DraftShape =
  | { mode: "freehand"; rawPoints: Pt[]; points: Pt[]; smoothPt: Pt }
  | { mode: "pen"; p0: Pt; p1: Pt }
  | { mode: "ellipse"; cx: number; cy: number; rx: number; ry: number };

type DragHandleState =
  | { kind: "point"; curveId: string; idx: number; orig: Pt[] }
  | { kind: "ellipse_center" | "ellipse_rx" | "ellipse_ry" | "ellipse_rot"; curveId: string };

type TimelineDragState = {
  curveId: string;
  mode: "move" | "left" | "right";
  startX: number;
  laneWidth: number;
  origStart: number;
  origEnd: number;
};

const FITTED_KEYS = ["line", "bezier", "smooth", "ellipse", "raw"] as const;

function renumberCurves(list: SketchCurve[]): SketchCurve[] {
  return list.map((c, idx) => ({
    ...c,
    index: idx + 1,
    color: c.color || CURVE_COLORS[idx % CURVE_COLORS.length]
  }));
}

function sampleCurveDisplayPoints(c: SketchCurve): Pt[] {
  if (c.mode === "ellipse") {
    return sampleEllipsePoints(c.cx ?? 64, c.cy ?? 64, c.rx ?? 24, c.ry ?? 14, Number(c.rotation || 0), 56) as Pt[];
  }
  const pts = c.points || [];
  if (c.mode === "bezier" && pts.length === 4) {
    const arc = new ArcCurve(pts);
    const out: Pt[] = [];
    for (let i = 0; i <= 36; i++) {
      const p = arc.at(i / 36);
      out.push([p.x, p.y]);
    }
    return out;
  }
  if (pts.length >= 3) {
    return sampleCatmullRom(pts, 6);
  }
  return pts;
}

function buildSvgPath(pts: Pt[], closed = false): string {
  if (!pts.length) return "";
  return pts.map((p, i) => `${i === 0 ? "M" : "L"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" ") + (closed ? " Z" : "");
}

function buildArrowHeadPath(x: number, y: number, tx: number, ty: number): string {
  const ang = Math.atan2(ty, tx);
  const sz = 2.6;
  const ax = x - Math.cos(ang - 0.55) * sz;
  const ay = y - Math.sin(ang - 0.55) * sz;
  const bx = x - Math.cos(ang + 0.55) * sz;
  const by = y - Math.sin(ang + 0.55) * sz;
  return `M${ax.toFixed(1)} ${ay.toFixed(1)} L${x.toFixed(1)} ${y.toFixed(1)} L${bx.toFixed(1)} ${by.toFixed(1)}`;
}

export const SketchShapeModal: React.FC = () => {
  const { t } = useTranslation();
  const sketchOpts = useStudioStore(s => s.sketchModalOpts);
  const setSketchOpts = useStudioStore(s => s.setSketchModalOpts);
  const tabs = useStudioStore(s => s.tabs);
  const activePath = useStudioStore(s => s.activePath);
  const registry = useStudioStore(s => s.registry);
  const spawnNode = useStudioStore(s => s.spawnNode);
  const mutateActiveFile = useStudioStore(s => s.mutateActiveFile);
  const reloadGeneratedManifest = useStudioStore(s => s.reloadGeneratedManifest);
  const showToast = useStudioStore(s => s.showToast);

  const [workMode, setWorkMode] = useState<"ai" | "brush">("ai");
  const [tool, setTool] = useState<ToolMode>("freehand");
  const [smoothLevel, setSmoothLevel] = useState<SmoothLevel>("standard");
  const [name, setName] = useState(() => t("sketch.defaultName"));
  const [globalPrompt, setGlobalPrompt] = useState("");
  const [aiMode, setAiMode] = useState<"fast" | "deep">("fast");
  const [customAudio, setCustomAudio] = useState(true);
  const [frameCount, setFrameCount] = useState(24);
  const [curFrame, setCurFrame] = useState(6);
  const [playing, setPlaying] = useState(false);

  const [curves, setCurves] = useState<SketchCurve[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [undoStack, setUndoStack] = useState<Array<{ curves: SketchCurve[]; selectedId: string | null }>>([]);
  const [redoStack, setRedoStack] = useState<Array<{ curves: SketchCurve[]; selectedId: string | null }>>([]);

  const [draft, setDraft] = useState<DraftShape | null>(null);
  const [busy, setBusy] = useState(false);
  const [stageText, setStageText] = useState("");

  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const dragRef = useRef<DragHandleState | null>(null);
  const tlDragRef = useRef<TimelineDragState | null>(null);

  const textures = useMemo(() => (registry?.list("texture") || []) as any[], [registry]);

  // Initialize modal state whenever sketchOpts opens
  useEffect(() => {
    if (!sketchOpts) {
      setPlaying(false);
      return;
    }
    const activeTab = tabs.find(tab => tab.path === activePath);
    const boundNode = sketchOpts.boundNodeId && activeTab
      ? findNodeOrChild(activeTab.file.graph.nodes, sketchOpts.boundNodeId)?.node || null
      : null;

    const src = sketchOpts.shape || (boundNode?.type === "custom_shape" ? boundNode.data : null) || {};
    const initCurves: SketchCurve[] = Array.isArray(src.curves)
      ? renumberCurves(
          structuredClone(src.curves).map((c: any, idx: number) => ({
            ...c,
            id: c.id || `sk_${Date.now().toString(36)}_${idx + 1}`,
            mode: c.mode === "ellipse" ? "ellipse" : c.mode === "bezier" ? "bezier" : "freehand",
            frameStart: c.frameStart ?? 1,
            frameEnd: c.frameEnd ?? 12,
            peakFrame: c.peakFrame ?? Math.round(((c.frameStart ?? 1) + (c.frameEnd ?? 12)) * 0.5),
            widthPeak: c.widthPeak ?? 11,
            brushId: c.brushId || "crescent_blade",
            note: c.note || ""
          }))
        )
      : [];

    setWorkMode(sketchOpts.workMode || (boundNode?.type === "custom_shape" ? "brush" : "ai"));
    setTool("freehand");
    setSmoothLevel("standard");
    setName(src.name || t("sketch.defaultName"));
    setGlobalPrompt(src.globalPrompt || "");
    setFrameCount(src.frameCount || 24);
    setCurves(initCurves);
    setSelectedId(initCurves[0]?.id || null);
    setCurFrame(initCurves[0]?.peakFrame ?? 6);
    setUndoStack([]);
    setRedoStack([]);
    setDraft(null);
    setPlaying(false);
    setStageText("");
  }, [sketchOpts]);

  const pushHistory = useCallback((curCurves: SketchCurve[], curSel: string | null) => {
    setUndoStack(prev => [...prev.slice(-49), { curves: structuredClone(curCurves), selectedId: curSel }]);
    setRedoStack([]);
  }, []);

  const handleUndo = useCallback(() => {
    if (busy || !undoStack.length) return;
    const snap = undoStack[undoStack.length - 1];
    setRedoStack(prev => [...prev, { curves: structuredClone(curves), selectedId }]);
    setUndoStack(prev => prev.slice(0, -1));
    setCurves(snap.curves);
    setSelectedId(snap.selectedId);
  }, [busy, undoStack, curves, selectedId]);

  const handleRedo = useCallback(() => {
    if (busy || !redoStack.length) return;
    const snap = redoStack[redoStack.length - 1];
    setUndoStack(prev => [...prev, { curves: structuredClone(curves), selectedId }]);
    setRedoStack(prev => prev.slice(0, -1));
    setCurves(snap.curves);
    setSelectedId(snap.selectedId);
  }, [busy, redoStack, curves, selectedId]);

  // PixelPipeline: the same curve once more, a little beside it
  const copyCurve = useCallback((id: string) => {
    const at = curves.findIndex(c => c.id === id);
    if (busy || at < 0) return;
    const c: any = structuredClone(curves[at]), by = ([x, y]: Pt): Pt => [Math.min(127, x + 5), Math.min(127, y + 5)];
    c.id = `sk_${Date.now().toString(36)}_copy`;
    if (c.points) c.points = c.points.map(by);
    if (c.rawPoints) c.rawPoints = c.rawPoints.map(by);
    if (c.cx !== undefined) [c.cx, c.cy] = by([c.cx, c.cy]);
    pushHistory(curves, selectedId);
    setCurves(renumberCurves([...curves.slice(0, at + 1), c, ...curves.slice(at + 1)]));
    setSelectedId(c.id);
  }, [busy, curves, selectedId, pushHistory]);

  // Playback timer
  useEffect(() => {
    if (!sketchOpts || !playing) return;
    const timer = setInterval(() => {
      setCurFrame(f => (f + 1) % Math.max(1, frameCount));
    }, Math.round(1000 / 24));
    return () => clearInterval(timer);
  }, [sketchOpts, playing, frameCount]);

  // Modal keyboard shortcuts (Undo / Redo / Delete selected curve)
  useEffect(() => {
    if (!sketchOpts) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (busy || document.querySelector(".ppf-mask")) return;
      const tag = (document.activeElement as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      if (mod && key === "z") {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if (mod && key === "y") {
        e.preventDefault();
        handleRedo();
      } else if (mod && key === "d" && selectedId) {
        e.preventDefault();
        copyCurve(selectedId); // PixelPipeline
      } else if ((e.key === "Delete" || e.key === "Backspace") && selectedId) {
        e.preventDefault();
        pushHistory(curves, selectedId);
        const next = renumberCurves(curves.filter(c => c.id !== selectedId));
        setCurves(next);
        setSelectedId(next[0]?.id || null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [sketchOpts, busy, selectedId, curves, handleUndo, handleRedo, pushHistory, copyCurve]);

  const [ppDrawn, setPpDrawn] = useState(0); // PixelPipeline
  // Live pixel preview on canvas in Brush mode
  useEffect(() => {
    if (!sketchOpts) return;
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, 128, 128);
    if (workMode !== "brush" || !curves.length || !registry) return;

    try {
      const proj = {
        id: "sk_preview",
        name,
        stage: { width: 128, height: 128 },
        clip: { frameCount, fps: 24 },
        layers: [
          {
            id: "sk_layer",
            kind: "custom_shape",
            hidden: false,
            seed: 501,
            paletteId: "mono",
            curves,
            traits: []
          }
        ]
      };
      const drawn = usesAi(proj, registry) ? frameNow("sketch", proj, curFrame, () => setPpDrawn(n => n + 1)) : renderClipFrame(proj, registry, curFrame); // PixelPipeline: a brush of an AI is drawn by the server
      if (!drawn) return;
      const { front, back } = drawn;
      const out = new Uint8ClampedArray(128 * 128 * 4);
      out.set(back);
      for (let i = 0; i < out.length; i += 4) {
        const sa = front[i + 3] / 255;
        if (sa <= 0) continue;
        const da = out[i + 3] / 255;
        const oa = sa + da * (1 - sa);
        out[i] = (front[i] * sa + out[i] * da * (1 - sa)) / oa;
        out[i + 1] = (front[i + 1] * sa + out[i + 1] * da * (1 - sa)) / oa;
        out[i + 2] = (front[i + 2] * sa + out[i + 2] * da * (1 - sa)) / oa;
        out[i + 3] = oa * 255;
      }
      ctx.putImageData(new ImageData(out, 128, 128), 0, 0);
    } catch {}
  }, [sketchOpts, workMode, curves, curFrame, frameCount, name, registry, ppDrawn]);

  const clientToStage = useCallback((cx: number, cy: number): Pt => {
    const r = stageRef.current?.getBoundingClientRect();
    if (!r) return [64, 64];
    const x = clamp(((cx - r.left) / Math.max(1, r.width)) * 128, 2, 126);
    const y = clamp(((cy - r.top) / Math.max(1, r.height)) * 128, 2, 126);
    return [Number(x.toFixed(1)), Number(y.toFixed(1))];
  }, []);

  // Global pointermove / pointerup for stage drawing, control handles, and timeline scrubbing
  useEffect(() => {
    if (!sketchOpts) return;

    const onPointerMove = (e: PointerEvent) => {
      if (tlDragRef.current) {
        const d = tlDragRef.current;
        const df = Math.round(((e.clientX - d.startX) / Math.max(24, d.laneWidth)) * frameCount);
        setCurves(prev =>
          prev.map(c => {
            if (c.id !== d.curveId) return c;
            let fS = c.frameStart;
            let fE = c.frameEnd;
            if (d.mode === "move") {
              const span = d.origEnd - d.origStart;
              fS = clamp(d.origStart + df, 0, Math.max(0, frameCount - 1 - span));
              fE = fS + span;
            } else if (d.mode === "left") {
              fS = clamp(d.origStart + df, 0, Math.max(0, c.frameEnd - 1));
            } else {
              fE = clamp(d.origEnd + df, Math.min(frameCount - 1, c.frameStart + 1), frameCount - 1);
            }
            return { ...c, frameStart: fS, frameEnd: fE, peakFrame: Math.round((fS + fE) * 0.5) };
          })
        );
        return;
      }

      if (dragRef.current) {
        const dg = dragRef.current;
        const [sx, sy] = clientToStage(e.clientX, e.clientY);
        setCurves(prev =>
          prev.map(c => {
            if (c.id !== dg.curveId) return c;
            if (dg.kind === "point" && c.points) {
              const pts = c.points.map(p => [...p] as Pt);
              const dx = sx - dg.orig[dg.idx][0];
              const dy = sy - dg.orig[dg.idx][1];
              pts[dg.idx] = [sx, sy];
              if (c.mode === "bezier" && pts.length === 4) {
                if (dg.idx === 0) pts[1] = [Number((dg.orig[1][0] + dx).toFixed(1)), Number((dg.orig[1][1] + dy).toFixed(1))];
                if (dg.idx === 3) pts[2] = [Number((dg.orig[2][0] + dx).toFixed(1)), Number((dg.orig[2][1] + dy).toFixed(1))];
              }
              return { ...c, points: pts };
            }
            if (c.mode === "ellipse") {
              const cx = c.cx ?? 64;
              const cy = c.cy ?? 64;
              const dx = sx - cx;
              const dy = sy - cy;
              const rot = Number(c.rotation || 0);
              const cosR = Math.cos(rot);
              const sinR = Math.sin(rot);
              if (dg.kind === "ellipse_center") {
                return { ...c, cx: sx, cy: sy };
              }
              if (dg.kind === "ellipse_rx") {
                const lx = Number(clamp(Math.abs(dx * cosR + dy * sinR), 3, 62).toFixed(1));
                return { ...c, rx: lx, ...(e.shiftKey ? { ry: lx } : {}) };
              }
              if (dg.kind === "ellipse_ry") {
                const ly = Number(clamp(Math.abs(-dx * sinR + dy * cosR), 3, 62).toFixed(1));
                return { ...c, ry: ly, ...(e.shiftKey ? { rx: ly } : {}) };
              }
              if (dg.kind === "ellipse_rot") {
                let ang = Math.atan2(dy, dx) + Math.PI * 0.5;
                if (e.shiftKey) ang = Math.round(ang / (Math.PI / 12)) * (Math.PI / 12);
                while (ang > Math.PI) ang -= Math.PI * 2;
                while (ang < -Math.PI) ang += Math.PI * 2;
                return { ...c, rotation: Number(ang.toFixed(4)) };
              }
            }
            return c;
          })
        );
        return;
      }

      setDraft(prev => {
        if (!prev) return null;
        const [sx, sy] = clientToStage(e.clientX, e.clientY);
        if (prev.mode === "freehand") {
          const lastRaw = prev.rawPoints[prev.rawPoints.length - 1];
          if (Math.hypot(sx - lastRaw[0], sy - lastRaw[1]) < 1.5) return prev;
          const alpha = smoothLevel === "off" ? 1 : smoothLevel === "light" ? 0.56 : smoothLevel === "strong" ? 0.28 : 0.4;
          const nextSmooth = stabilizePoint(prev.smoothPt, [sx, sy], alpha) as Pt;
          return {
            ...prev,
            rawPoints: [...prev.rawPoints, [sx, sy]],
            smoothPt: nextSmooth,
            points: [...prev.points, [Number(nextSmooth[0].toFixed(1)), Number(nextSmooth[1].toFixed(1))]]
          };
        }
        if (prev.mode === "pen") {
          return { ...prev, p1: [sx, sy] };
        }
        const dx = Math.abs(sx - prev.cx);
        const dy = Math.abs(sy - prev.cy);
        if (e.shiftKey) {
          const r = clamp(Math.hypot(dx, dy), 2, 62);
          return { ...prev, rx: r, ry: r };
        }
        return { ...prev, rx: clamp(dx, 2, 62), ry: clamp(dy, 2, 62) };
      });
    };

    const onPointerUp = () => {
      if (tlDragRef.current) {
        tlDragRef.current = null;
        return;
      }
      if (dragRef.current) {
        dragRef.current = null;
        return;
      }
      setDraft(prev => {
        if (!prev) return null;
        const nextIndex = curves.length + 1;
        const color = CURVE_COLORS[(nextIndex - 1) % CURVE_COLORS.length];
        const prevStart = curves.length ? curves[curves.length - 1].frameStart + 3 : 1;
        const fStart = clamp(prevStart, 0, Math.max(0, frameCount - 8));
        const fEnd = clamp(fStart + 10, Math.min(frameCount - 1, fStart + 2), frameCount - 1);
        const peakFrame = Math.round((fStart + fEnd) * 0.5);

        let created: SketchCurve | null = null;
        if (prev.mode === "freehand" && prev.rawPoints.length >= 2) {
          const corrected = correctFreehandStroke(prev.rawPoints, { level: smoothLevel });
          if (corrected.points.length >= 2) {
            created = {
              id: `c_${Date.now().toString(36)}_${nextIndex}`,
              index: nextIndex,
              color,
              mode: corrected.mode === "bezier" ? "bezier" : "freehand",
              fittedKind: corrected.fittedKind,
              points: corrected.points as Pt[],
              rawPoints: corrected.rawPoints as Pt[],
              frameStart: fStart,
              frameEnd: fEnd,
              peakFrame,
              widthPeak: 11,
              brushId: "crescent_blade",
              note: ""
            };
          }
        } else if (prev.mode === "pen") {
          const { p0, p1 } = prev;
          const dist = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
          if (dist >= 6) {
            const mx = (p0[0] + p1[0]) * 0.5;
            const my = (p0[1] + p1[1]) * 0.5;
            const nx = -(p1[1] - p0[1]) / dist;
            const ny = (p1[0] - p0[0]) / dist;
            const bow = dist * 0.32;
            const rnd = (p: Pt): Pt => [Number(clamp(p[0], 2, 126).toFixed(1)), Number(clamp(p[1], 2, 126).toFixed(1))];
            created = {
              id: `c_${Date.now().toString(36)}_${nextIndex}`,
              index: nextIndex,
              color,
              mode: "bezier",
              fittedKind: "bezier",
              points: [
                rnd(p0),
                rnd([lerp(p0[0], mx, 0.55) + nx * bow, lerp(p0[1], my, 0.55) + ny * bow]),
                rnd([lerp(p1[0], mx, 0.55) + nx * bow, lerp(p1[1], my, 0.55) + ny * bow]),
                rnd(p1)
              ],
              frameStart: fStart,
              frameEnd: fEnd,
              peakFrame,
              widthPeak: 12,
              brushId: "crescent_blade",
              note: ""
            };
          }
        } else if (prev.mode === "ellipse" && Math.max(prev.rx, prev.ry) >= 4) {
          created = {
            id: `c_${Date.now().toString(36)}_${nextIndex}`,
            index: nextIndex,
            color,
            mode: "ellipse",
            fittedKind: "ellipse",
            cx: Number(prev.cx.toFixed(1)),
            cy: Number(prev.cy.toFixed(1)),
            rx: Number(Math.max(3, prev.rx).toFixed(1)),
            ry: Number(Math.max(3, prev.ry).toFixed(1)),
            rotation: 0,
            frameStart: fStart,
            frameEnd: fEnd,
            peakFrame,
            widthPeak: 10,
            brushId: "crescent_blade",
            note: ""
          };
        }

        if (created) {
          pushHistory(curves, selectedId);
          setCurves(cur => renumberCurves([...cur, created!]));
          setSelectedId(created.id);
          setCurFrame(created.peakFrame);
        }
        return null;
      });
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };
  }, [sketchOpts, curves, selectedId, smoothLevel, frameCount, clientToStage, pushHistory]);

  if (!sketchOpts) return null;

  const selectedCurve = curves.find(c => c.id === selectedId) || null;
  const selectedGeo = selectedCurve ? summarizeCurveGeometry(selectedCurve, frameCount, 24) : null;

  const updateSelectedCurve = (updater: (c: SketchCurve) => SketchCurve, recordUndo = false) => {
    if (!selectedCurve) return;
    if (recordUndo) pushHistory(curves, selectedId);
    setCurves(prev => prev.map(c => (c.id === selectedCurve.id ? updater(c) : c)));
  };

  const deleteCurve = (cid: string) => {
    pushHistory(curves, selectedId);
    const next = renumberCurves(curves.filter(c => c.id !== cid));
    setCurves(next);
    if (selectedId === cid) setSelectedId(next[0]?.id || null);
  };

  const handleStagePointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || busy) return;
    const [sx, sy] = clientToStage(e.clientX, e.clientY);
    if (tool === "select") return;
    if (tool === "freehand") {
      setDraft({ mode: "freehand", rawPoints: [[sx, sy]], points: [[sx, sy]], smoothPt: [sx, sy] });
    } else if (tool === "pen") {
      setDraft({ mode: "pen", p0: [sx, sy], p1: [sx, sy] });
    } else if (tool === "ellipse") {
      setDraft({ mode: "ellipse", cx: sx, cy: sy, rx: 0, ry: 0 });
    }
  };

  const buildSketchContext = () => {
    const fps = 24;
    const cleanName = name.trim() || t("sketch.defaultEffectName");
    return {
      name: cleanName,
      fps,
      frameCount,
      globalPrompt: globalPrompt.trim(),
      curves: curves.map(c => summarizeCurveGeometry(c, frameCount, fps)),
      rawSketch: { name: cleanName, fps, frameCount, globalPrompt: globalPrompt.trim(), curves }
    };
  };

  const generateFromSketchAi = async (ppNotes?: unknown) => { // PixelPipeline: notes to go on from
    if (!curves.length) {
      showToast(t("sketch.toastNeedCurves"));
      return;
    }
    const ac = new AbortController();
    abortRef.current = ac;
    setBusy(true);
    setStageText(t("sketch.stagePacking", { mode: aiMode === "deep" ? t("composer.modeDeep") : t("composer.fastBtn"), count: curves.length }));
    try {
      const sketchContext = buildSketchContext();
      const annotatedSummary = curves
        .map(c => `曲线#${c.index}(${c.mode === "ellipse" ? "范围" : "轨迹"} f${c.frameStart}-${c.frameEnd}): ${c.note.trim() || "能量轨迹"}`)
        .join("；");
      const promptText = globalPrompt.trim()
        ? `${globalPrompt.trim()}（分曲线意图：${annotatedSummary}）`
        : annotatedSummary || sketchContext.name;

      const res = await generate( // PixelPipeline: counted, plain words, a trace
        {
          targetKind: "body",
          prompt: promptText,
          mode: aiMode,
          customAudio,
          sketchContext,
          ...(typeof ppNotes === "string" ? { resumeThinking: ppNotes } : {}) // PixelPipeline
        },
        ev => {
          if (ev.text) setStageText(ev.text);
        },
        ac.signal
      );
      if (!res?.ok) {
        console.warn("[sketch] ai generation failed", res?.error);
        setStageText(t("sketch.generateFailed"));
        showToast(whyOf(res)); // PixelPipeline
        return;
      }
      await reloadGeneratedManifest({ rebake: false });
      window.dispatchEvent(new CustomEvent("vfx-spawn-composite-result", { detail: { result: res } }));
      showToast(t("sketch.toastGenerated", { count: curves.length }));
      setSketchOpts(null);
    } catch (err: any) {
      if (err?.name === "AbortError") {
        setStageText(t("sketch.stageCancelled"));
      } else {
        console.error("[sketch] generation error", err);
        setStageText(t("sketch.stageFailed"));
        showToast(whyOf(err)); // PixelPipeline
      }
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  };

  const saveAsCustomShape = async () => {
    if (!curves.length) {
      showToast(t("sketch.toastNeedOneCurve"));
      return;
    }
    setBusy(true);
    try {
      const cleanName = name.trim() || t("sketch.customShapeFallback");
      const bridge = getHostBridge();
      const payload = {
        ...(sketchOpts.shape?.id || sketchOpts.shapeId ? { id: sketchOpts.shape?.id || sketchOpts.shapeId } : {}), // PixelPipeline: one from the list is changed, not made once more
        name: cleanName,
        fps: 24,
        frameCount,
        globalPrompt: globalPrompt.trim(),
        curves
      };
      const saved = await bridge.saveShape(payload);
      await bridge.submitSketchRequest(payload);
      useStudioStore.setState({ customShapes: saved.shapes || [] });

      if (sketchOpts.boundNodeId) {
        mutateActiveFile(f => {
          const found = findNodeOrChild(f.graph.nodes, sketchOpts.boundNodeId);
          if (found && found.node.type === "custom_shape") {
            found.node.data = {
              ...(found.node.data || {}),
              name: cleanName,
              shapeId: saved.shape?.id || found.node.data?.shapeId,
              frameCount,
              fps: 24,
              curves: structuredClone(curves)
            };
          }
        });
        showToast(t("sketch.toastUpdated", { name: cleanName }));
      } else if (sketchOpts.shape?.id) {
        showToast(t("sketch.toastUpdated", { name: cleanName })); // PixelPipeline
      } else {
        spawnNode("custom_shape", saved.shape?.id || null);
        showToast(t("sketch.toastSavedAndInserted", { name: cleanName }));
      }
      setSketchOpts(null);
    } catch (err: any) {
      console.error("[sketch] save failed", err);
      showToast(t("sketch.toastSaveFailed"));
    } finally {
      setBusy(false);
    }
  };

  // PixelPipeline: what he drew isn't gone by a click beside the window; a curve can be copied
  const leave = async () => {
    if (busy || (undoStack.length && !(await ask(say("sketchLeave"), say("sketchLeaveText"), say("sketchLeaveYes"))))) return;
    setSketchOpts(null);
  };

  const nextDraftColor = CURVE_COLORS[curves.length % CURVE_COLORS.length];

  return (
    <div className="v2-modal-backdrop" onMouseDown={e => e.target === e.currentTarget && leave()} onClick={e => e.target === e.currentTarget && e.detail === 0 && leave()}>
      <div className="v2-modal v2-sketch-modal" onClick={e => e.stopPropagation()}>
        <div className="v2-modal-head">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Brush size={15} color="var(--accent-lime)" />
            <span style={{ fontWeight: 600 }}>{t("sketch.title")}</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <div className="v2-create-seg">
              <button
                type="button"
                className={`v2-create-seg-btn ${workMode === "ai" ? "active" : ""}`}
                disabled={busy}
                onClick={() => setWorkMode("ai")}
              >
                <Sparkles size={11} />
                <span>{t("sketch.modeAi")}</span>
              </button>
              <button
                type="button"
                className={`v2-create-seg-btn ${workMode === "brush" ? "active" : ""}`}
                disabled={busy}
                onClick={() => setWorkMode("brush")}
              >
                <span>{t("sketch.modeBrush")}</span>
              </button>
            </div>
            <button className="v2-btn icon sm" disabled={busy} onClick={leave} title={t("common.close")}>
              <X size={14} />
            </button>
          </div>
        </div>

        <div className="v2-modal-body v2-sketch-grid">
          {/* Left Column: Compact Toolbar + 128x128 Interactive Stage + Frame Window Timeline */}
          <div className="v2-sketch-left">
            <div className="v2-sketch-toolbar">
              <div className="v2-create-seg">
                {(
                  [
                    { id: "freehand", label: t("sketch.toolFreehand"), icon: <Pencil size={11} /> },
                    { id: "pen", label: t("sketch.toolBezier"), icon: <Spline size={11} /> },
                    { id: "ellipse", label: t("sketch.toolEllipse"), icon: <Circle size={11} /> },
                    { id: "select", label: t("sketch.toolSelect"), icon: <MousePointer2 size={11} /> }
                  ] as const
                ).map(toolItem => (
                  <button
                    key={toolItem.id}
                    type="button"
                    className={`v2-create-seg-btn ${tool === toolItem.id ? "active" : ""}`}
                    disabled={busy}
                    onClick={() => setTool(toolItem.id)}
                  >
                    {toolItem.icon}
                    <span>{toolItem.label}</span>
                  </button>
                ))}
              </div>

              <select
                className="v2-select v2-sketch-smooth-sel"
                value={smoothLevel}
                disabled={busy}
                title={t("sketch.smoothHint")}
                onChange={e => setSmoothLevel(e.target.value as SmoothLevel)}
              >
                <option value="standard">{t("sketch.smooth.standard")}</option>
                <option value="strong">{t("sketch.smooth.strong")}</option>
                <option value="light">{t("sketch.smooth.light")}</option>
                <option value="off">{t("sketch.smooth.off")}</option>
              </select>

              <div style={{ display: "flex", gap: 4, marginLeft: "auto" }}>
                <button className="v2-btn icon sm" onClick={handleUndo} disabled={busy || !undoStack.length} title={t("sketch.undoHint")}>
                  <Undo2 size={12} />
                </button>
                <button className="v2-btn icon sm" onClick={handleRedo} disabled={busy || !redoStack.length} title={t("sketch.redoHint")}>
                  <Redo2 size={12} />
                </button>
                <button
                  className="v2-btn icon sm danger"
                  onClick={() => {
                    if (!curves.length) return;
                    pushHistory(curves, selectedId);
                    setCurves([]);
                    setSelectedId(null);
                  }}
                  disabled={busy || !curves.length}
                  title={t("sketch.clearHint")}
                >
                  <Trash2 size={12} />
                </button>
              </div>
            </div>

            <div
              ref={stageRef}
              className="v2-sketch-stage"
              style={{ cursor: tool === "select" ? "default" : "crosshair" }}
              onPointerDown={handleStagePointerDown}
            >
              <canvas ref={canvasRef} width={128} height={128} className="v2-sketch-canvas" />
              <svg viewBox="0 0 128 128" className="v2-sketch-svg">
                {/* Subtle guide grid */}
                <rect x="8" y="8" width="112" height="112" fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="0.5" strokeDasharray="2 2" />
                <line x1="64" y1="0" x2="64" y2="128" stroke="rgba(255,255,255,0.08)" strokeWidth="0.5" />
                <line x1="0" y1="64" x2="128" y2="64" stroke="rgba(255,255,255,0.08)" strokeWidth="0.5" />

                {curves.map(c => {
                  const isSel = c.id === selectedId;
                  const isActive = curFrame >= c.frameStart && curFrame <= c.frameEnd;
                  const displayPts = sampleCurveDisplayPoints(c);
                  if (displayPts.length < 2) return null;

                  if (c.mode === "ellipse") {
                    const cx = c.cx ?? 64;
                    const cy = c.cy ?? 64;
                    const rx = c.rx ?? 24;
                    const ry = c.ry ?? 14;
                    const rot = Number(c.rotation || 0);
                    const cosR = Math.cos(rot);
                    const sinR = Math.sin(rot);
                    const toWorld = (lx: number, ly: number): Pt => [cx + lx * cosR - ly * sinR, cy + lx * sinR + ly * cosR];
                    const [ex, ey] = toWorld(rx, 0);
                    const [sx, sy] = toWorld(0, ry);
                    const [tx, ty] = toWorld(0, -ry);
                    const [rxH, ryH] = toWorld(0, -ry - 9);

                    const span = Math.max(1, c.frameEnd - c.frameStart);
                    const prog = clamp((curFrame - c.frameStart) / span, 0, 1);
                    const pulsePts = isActive && workMode === "ai"
                      ? (sampleEllipsePoints(cx, cy, rx * (0.68 + 0.36 * Math.sin(prog * Math.PI)), ry * (0.68 + 0.36 * Math.sin(prog * Math.PI)), rot, 40) as Pt[])
                      : null;

                    return (
                      <g key={c.id}>
                        <path
                          d={buildSvgPath(displayPts, true)}
                          fill={c.color}
                          fillOpacity={isSel ? 0.11 : isActive ? 0.06 : 0.03}
                          stroke={c.color}
                          strokeWidth={isSel ? 1.4 : isActive ? 1.05 : 0.75}
                          strokeDasharray={isSel ? "3 1.5" : "2.2 1.6"}
                          opacity={isSel ? 1 : isActive ? 0.85 : 0.45}
                          style={{ cursor: "pointer" }}
                          onPointerDown={e => {
                            if (tool === "select") {
                              e.stopPropagation();
                              setSelectedId(c.id);
                            }
                          }}
                        />
                        {pulsePts && (
                          <path d={buildSvgPath(pulsePts, true)} fill="none" stroke="#ffffff" strokeWidth="0.6" opacity="0.6" />
                        )}
                        <circle
                          cx={cx}
                          cy={cy}
                          r={3.5}
                          fill={c.color}
                          stroke="#0b0c0f"
                          strokeWidth="0.6"
                          style={{ cursor: isSel ? "move" : "pointer" }}
                          onPointerDown={e => {
                            e.stopPropagation();
                            setSelectedId(c.id);
                            if (isSel) {
                              pushHistory(curves, c.id);
                              dragRef.current = { kind: "ellipse_center", curveId: c.id };
                            }
                          }}
                        />
                        <text
                          x={cx}
                          y={cy + 1.25}
                          textAnchor="middle"
                          fill="#0b0c0f"
                          fontSize="3.4"
                          fontWeight="700"
                          fontFamily="monospace"
                          style={{ pointerEvents: "none" }}
                        >
                          {c.index}
                        </text>
                        {isSel && (
                          <>
                            <line x1={cx} y1={cy} x2={ex} y2={ey} stroke="rgba(255,255,255,0.22)" strokeWidth="0.45" />
                            <line x1={cx} y1={cy} x2={sx} y2={sy} stroke="rgba(255,255,255,0.22)" strokeWidth="0.45" />
                            <line x1={tx} y1={ty} x2={rxH} y2={ryH} stroke="rgba(255,255,255,0.45)" strokeWidth="0.5" strokeDasharray="1.2 1.2" />
                            <rect
                              x={ex - 1.8}
                              y={ey - 1.8}
                              width="3.6"
                              height="3.6"
                              rx="0.6"
                              fill="#0b0c0f"
                              stroke="#eceef2"
                              strokeWidth="0.6"
                              style={{ cursor: "ew-resize" }}
                              onPointerDown={e => {
                                e.stopPropagation();
                                pushHistory(curves, c.id);
                                dragRef.current = { kind: "ellipse_rx", curveId: c.id };
                              }}
                            />
                            <rect
                              x={sx - 1.8}
                              y={sy - 1.8}
                              width="3.6"
                              height="3.6"
                              rx="0.6"
                              fill="#0b0c0f"
                              stroke="#eceef2"
                              strokeWidth="0.6"
                              style={{ cursor: "ns-resize" }}
                              onPointerDown={e => {
                                e.stopPropagation();
                                pushHistory(curves, c.id);
                                dragRef.current = { kind: "ellipse_ry", curveId: c.id };
                              }}
                            />
                            <circle
                              cx={rxH}
                              cy={ryH}
                              r="2.1"
                              fill={c.color}
                              stroke="#ffffff"
                              strokeWidth="0.65"
                              style={{ cursor: "grab" }}
                              onPointerDown={e => {
                                e.stopPropagation();
                                pushHistory(curves, c.id);
                                dragRef.current = { kind: "ellipse_rot", curveId: c.id };
                              }}
                            />
                          </>
                        )}
                      </g>
                    );
                  }

                  const arrows = [0.36, 0.72].map(frac => {
                    const idx = Math.min(displayPts.length - 2, Math.max(0, Math.floor(frac * (displayPts.length - 1))));
                    const a = displayPts[idx];
                    const b = displayPts[idx + 1];
                    const dx = b[0] - a[0];
                    const dy = b[1] - a[1];
                    const l = Math.hypot(dx, dy) || 1;
                    return buildArrowHeadPath((a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5, dx / l, dy / l);
                  });

                  const span = Math.max(1, c.frameEnd - c.frameStart);
                  const prog = clamp((curFrame - c.frameStart) / span, 0, 1);
                  const tracerPt = isActive && workMode === "ai"
                    ? displayPts[Math.min(displayPts.length - 1, Math.round(prog * (displayPts.length - 1)))]
                    : null;
                  const sp = displayPts[0];

                  return (
                    <g key={c.id}>
                      {/* Fat invisible hit target for easy selection */}
                      <path
                        d={buildSvgPath(displayPts)}
                        fill="none"
                        stroke="transparent"
                        strokeWidth="6"
                        style={{ cursor: tool === "select" ? "pointer" : "crosshair" }}
                        onPointerDown={e => {
                          if (tool === "select") {
                            e.stopPropagation();
                            setSelectedId(c.id);
                          }
                        }}
                      />
                      <path
                        d={buildSvgPath(displayPts)}
                        fill="none"
                        stroke={c.color}
                        strokeWidth={isSel ? 1.6 : isActive ? 1.2 : 0.85}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        opacity={isSel ? 1 : isActive ? 0.85 : 0.45}
                        style={{ pointerEvents: "none" }}
                      />
                      {arrows.map((ad, ai) => (
                        <path key={ai} d={ad} fill="none" stroke="#eceef2" strokeWidth="0.7" strokeLinecap="round" style={{ pointerEvents: "none" }} />
                      ))}
                      {tracerPt && (
                        <circle cx={tracerPt[0]} cy={tracerPt[1]} r="2.2" fill="#ffffff" stroke={c.color} strokeWidth="0.85" style={{ pointerEvents: "none" }} />
                      )}
                      <circle
                        cx={sp[0]}
                        cy={sp[1]}
                        r="3.5"
                        fill={c.color}
                        stroke="#0b0c0f"
                        strokeWidth="0.6"
                        style={{ cursor: "pointer" }}
                        onPointerDown={e => {
                          e.stopPropagation();
                          setSelectedId(c.id);
                        }}
                      />
                      <text
                        x={sp[0]}
                        y={sp[1] + 1.25}
                        textAnchor="middle"
                        fill="#0b0c0f"
                        fontSize="3.4"
                        fontWeight="700"
                        fontFamily="monospace"
                        style={{ pointerEvents: "none" }}
                      >
                        {c.index}
                      </text>

                      {/* Bézier control handles when selected */}
                      {isSel && c.mode === "bezier" && c.points?.length === 4 && (
                        <>
                          <line x1={c.points[0][0]} y1={c.points[0][1]} x2={c.points[1][0]} y2={c.points[1][1]} stroke="rgba(255,255,255,0.35)" strokeWidth="0.45" />
                          <line x1={c.points[3][0]} y1={c.points[3][1]} x2={c.points[2][0]} y2={c.points[2][1]} stroke="rgba(255,255,255,0.35)" strokeWidth="0.45" />
                          {c.points.map((pt, idx) => {
                            const isEnd = idx === 0 || idx === 3;
                            return (
                              <circle
                                key={idx}
                                cx={pt[0]}
                                cy={pt[1]}
                                r={isEnd ? 2.2 : 1.5}
                                fill={isEnd ? c.color : "#0b0c0f"}
                                stroke="#eceef2"
                                strokeWidth="0.55"
                                style={{ cursor: "grab" }}
                                onPointerDown={e => {
                                  e.stopPropagation();
                                  pushHistory(curves, c.id);
                                  dragRef.current = { kind: "point", curveId: c.id, idx, orig: c.points!.map(p => [...p] as Pt) };
                                }}
                              />
                            );
                          })}
                        </>
                      )}

                      {/* Sparse draggable anchors for selected smoothed freehand spline in select mode */}
                      {isSel && c.mode === "freehand" && tool === "select" && c.points && c.points.length >= 2 &&
                        c.points.map((pt, idx) => {
                          const isEnd = idx === 0 || idx === c.points!.length - 1;
                          return (
                            <circle
                              key={idx}
                              cx={pt[0]}
                              cy={pt[1]}
                              r={isEnd ? 2.0 : 1.45}
                              fill={isEnd ? c.color : "#0b0c0f"}
                              stroke="#eceef2"
                              strokeWidth="0.5"
                              style={{ cursor: "grab" }}
                              onPointerDown={e => {
                                e.stopPropagation();
                                pushHistory(curves, c.id);
                                dragRef.current = { kind: "point", curveId: c.id, idx, orig: c.points!.map(p => [...p] as Pt) };
                              }}
                            />
                          );
                        })}
                    </g>
                  );
                })}

                {/* Active drawing preview */}
                {draft?.mode === "freehand" && draft.points.length >= 2 && (
                  <path d={buildSvgPath(draft.points)} fill="none" stroke={nextDraftColor} strokeWidth="1.25" strokeDasharray="2 1" />
                )}
                {draft?.mode === "pen" && (
                  <line x1={draft.p0[0]} y1={draft.p0[1]} x2={draft.p1[0]} y2={draft.p1[1]} stroke={nextDraftColor} strokeWidth="1" strokeDasharray="2 1.5" />
                )}
                {draft?.mode === "ellipse" && (
                  <>
                    {Math.max(draft.rx, draft.ry) >= 2 && (
                      <path
                        d={buildSvgPath(sampleEllipsePoints(draft.cx, draft.cy, Math.max(2, draft.rx), Math.max(2, draft.ry), 0, 48) as Pt[], true)}
                        fill={nextDraftColor}
                        fillOpacity="0.08"
                        stroke={nextDraftColor}
                        strokeWidth="1"
                        strokeDasharray="2.4 1.6"
                      />
                    )}
                    <line x1={draft.cx - 3} y1={draft.cy} x2={draft.cx + 3} y2={draft.cy} stroke={nextDraftColor} strokeWidth="0.7" />
                    <line x1={draft.cx} y1={draft.cy - 3} x2={draft.cx} y2={draft.cy + 3} stroke={nextDraftColor} strokeWidth="0.7" />
                  </>
                )}
              </svg>
            </div>

            {/* Compact Frame Window Timeline */}
            <div className="v2-sketch-timeline">
              <div className="v2-sketch-tl-bar">
                <button
                  type="button"
                  className="v2-btn sm"
                  onClick={() => setPlaying(p => !p)}
                  disabled={!curves.length}
                >
                  {playing ? <Pause size={11} /> : <Play size={11} />}
                  <span>{playing ? t("common.pause") : t("sketch.previewBtn")}</span>
                </button>
                <span className="mono" style={{ fontSize: 11, color: "var(--text-2)" }}>
                  {t("sketch.frameCounter", { current: String(curFrame + 1).padStart(2, "0"), total: String(frameCount).padStart(2, "0") })}
                </span>
                <select
                  className="v2-select"
                  style={{ width: 68, height: 22, marginLeft: "auto", fontSize: 11 }}
                  value={frameCount}
                  onChange={e => {
                    const nf = Number(e.target.value) || 24;
                    setFrameCount(nf);
                    setCurFrame(f => Math.min(f, nf - 1));
                  }}
                >
                  <option value={16}>{t("sketch.framesOption", { count: 16 })}</option>
                  <option value={24}>{t("sketch.framesOption", { count: 24 })}</option>
                  <option value={32}>{t("sketch.framesOption", { count: 32 })}</option>
                </select>
              </div>

              <div className="v2-sketch-tracks">
                {!curves.length ? (
                  <div className="v2-sketch-tl-empty">{t("sketch.timelineEmpty")}</div>
                ) : (
                  curves.map(c => {
                    const leftPct = (c.frameStart / frameCount) * 100;
                    const widthPct = ((c.frameEnd - c.frameStart + 1) / frameCount) * 100;
                    const playPct = ((curFrame + 0.5) / frameCount) * 100;
                    return (
                      <div
                        key={c.id}
                        className={`v2-sketch-tl-row ${c.id === selectedId ? "active" : ""}`}
                        onClick={() => setSelectedId(c.id)}
                      >
                        <div className="v2-sketch-tl-lbl">
                          <span className="v2-sketch-cnum" style={{ background: c.color }}>#{c.index}</span>
                          <span className="mono">{c.frameStart}-{c.frameEnd}</span>
                        </div>
                        <div
                          className="v2-sketch-tl-lane"
                          onPointerDown={e => {
                            if ((e.target as HTMLElement).closest(".v2-sketch-tl-span")) return;
                            const rect = e.currentTarget.getBoundingClientRect();
                            setPlaying(false);
                            setCurFrame(clamp(Math.floor(((e.clientX - rect.left) / rect.width) * frameCount), 0, frameCount - 1));
                          }}
                        >
                          <div
                            className="v2-sketch-tl-span"
                            style={{
                              left: `${leftPct}%`,
                              width: `${Math.max(4, widthPct)}%`,
                              background: `${c.color}38`,
                              borderColor: c.color
                            }}
                            onPointerDown={e => {
                              e.stopPropagation();
                              const lane = e.currentTarget.parentElement;
                              if (!lane) return;
                              setSelectedId(c.id);
                              pushHistory(curves, c.id);
                              tlDragRef.current = {
                                curveId: c.id,
                                mode: "move",
                                startX: e.clientX,
                                laneWidth: lane.getBoundingClientRect().width,
                                origStart: c.frameStart,
                                origEnd: c.frameEnd
                              };
                            }}
                          >
                            <div
                              className="v2-sketch-tl-h left"
                              onPointerDown={e => {
                                e.stopPropagation();
                                const lane = e.currentTarget.parentElement?.parentElement;
                                if (!lane) return;
                                setSelectedId(c.id);
                                pushHistory(curves, c.id);
                                tlDragRef.current = {
                                  curveId: c.id,
                                  mode: "left",
                                  startX: e.clientX,
                                  laneWidth: lane.getBoundingClientRect().width,
                                  origStart: c.frameStart,
                                  origEnd: c.frameEnd
                                };
                              }}
                            />
                            <div
                              className="v2-sketch-tl-h right"
                              onPointerDown={e => {
                                e.stopPropagation();
                                const lane = e.currentTarget.parentElement?.parentElement;
                                if (!lane) return;
                                setSelectedId(c.id);
                                pushHistory(curves, c.id);
                                tlDragRef.current = {
                                  curveId: c.id,
                                  mode: "right",
                                  startX: e.clientX,
                                  laneWidth: lane.getBoundingClientRect().width,
                                  origStart: c.frameStart,
                                  origEnd: c.frameEnd
                                };
                              }}
                            />
                          </div>
                          <div className="v2-sketch-tl-playhead" style={{ left: `${playPct}%` }} />
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {/* Right Column: Shape Name + Curve List + Individual Curve Annotation & Refine + Mode Options */}
          <div className="v2-sketch-right">
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <input
                className="v2-input"
                style={{ flex: 1, height: 28 }}
                value={name}
                disabled={busy}
                onChange={e => setName(e.target.value)}
                placeholder={t("sketch.namePlaceholder")}
              />
              <span className="v2-tag">{t("sketch.curveCount", { count: curves.length })}</span>
            </div>

            {/* Curve List */}
            <div className="v2-sketch-curve-list">
              {!curves.length ? (
                <div className="v2-sketch-empty-list">
                  {t("sketch.listEmptyHint")}
                </div>
              ) : (
                curves.map(c => {
                  const kindLbl = c.mode === "ellipse" ? t("sketch.kindEllipse") : c.mode === "bezier" ? t("sketch.kindBezier") : t("sketch.kindPath");
                  const notePreview = c.note.trim() || t("sketch.notePreview", { kind: kindLbl, start: c.frameStart, end: c.frameEnd });
                  return (
                    <div
                      key={c.id}
                      className={`v2-sketch-curve-row ${c.id === selectedId ? "active" : ""}`}
                      onClick={() => setSelectedId(c.id)}
                    >
                      <span className="v2-sketch-cnum" style={{ background: c.color }}>#{c.index}</span>
                      <span className={`v2-sketch-csub ${c.note.trim() ? "annotated" : ""}`}>{notePreview}</span>
                      <button type="button" className="v2-sketch-cdel" data-act="copy-curve" title={say("copyCurve")} aria-label={say("copyCurve")} disabled={busy} onClick={e => { e.stopPropagation(); copyCurve(c.id); }}>
                        <Copy size={11} />
                      </button>
                      <button
                        type="button"
                        className="v2-sketch-cdel"
                        title={t("sketch.deleteCurveHint")}
                        disabled={busy}
                        onClick={e => {
                          e.stopPropagation();
                          deleteCurve(c.id);
                        }}
                      >
                        <X size={11} />
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            {/* Selected Curve Individual Config & Annotation Card */}
            {selectedCurve ? (
              <div className="v2-sketch-prop-card">
                <div className="v2-sketch-prop-head">
                  <span className="v2-sketch-cnum" style={{ background: selectedCurve.color }}>#{selectedCurve.index}</span>
                  <span style={{ fontWeight: 600, fontSize: 11.5 }}>
                    {selectedCurve.mode === "ellipse" ? t("sketch.propTitleEllipse") : t("sketch.propTitleCurve")}
                  </span>
                  <span className="mono" style={{ marginLeft: "auto", fontSize: 10.5, color: "var(--text-3)" }}>
                    {selectedCurve.mode === "ellipse"
                      ? `f${selectedCurve.frameStart}-${selectedCurve.frameEnd} · ${Math.round(selectedCurve.rx ?? 24)}x${Math.round(selectedCurve.ry ?? 14)}`
                      : `f${selectedCurve.frameStart}-${selectedCurve.frameEnd} · ${selectedGeo?.angleDeg ?? 0}° · ${Math.round(selectedGeo?.lengthPx ?? 0)}px`}
                  </span>
                </div>

                {/* Compact refine action row */}
                <div className="v2-sketch-refine-row">
                  <span className="v2-tag">
                    {selectedCurve.fittedKind && FITTED_KEYS.includes(selectedCurve.fittedKind as (typeof FITTED_KEYS)[number])
                      ? t(`sketch.fitted.${selectedCurve.fittedKind}`)
                      : selectedCurve.mode === "bezier" ? t("sketch.kindBezier") : t("sketch.fitted.smooth")}
                  </span>
                  <div style={{ display: "flex", gap: 4 }}>
                    {selectedCurve.mode === "ellipse" ? (
                      <>
                        <button
                          type="button"
                          className="v2-btn sm"
                          disabled={busy}
                          onClick={() =>
                            updateSelectedCurve(c => {
                              const r = Number((((c.rx ?? 20) + (c.ry ?? 20)) * 0.5).toFixed(1));
                              return { ...c, rx: r, ry: r };
                            }, true)
                          }
                        >
                          {t("sketch.lockCircle")}
                        </button>
                        <button
                          type="button"
                          className="v2-btn sm"
                          disabled={busy}
                          onClick={() => updateSelectedCurve(c => ({ ...c, rotation: 0 }), true)}
                        >
                          {t("sketch.resetAngle")}
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="v2-btn sm"
                          disabled={busy}
                          onClick={() =>
                            updateSelectedCurve(c => {
                              const next = smoothExistingCurve(c);
                              return { ...c, points: next.points as Pt[] };
                            }, true)
                          }
                        >
                          {t("sketch.smoothMore")}
                        </button>
                        {selectedCurve.mode !== "bezier" && (
                          <button
                            type="button"
                            className="v2-btn sm"
                            disabled={busy}
                            onClick={() =>
                              updateSelectedCurve(c => {
                                const next = fitCurveToBezier(c);
                                return { ...c, mode: "bezier", points: next.points as Pt[], fittedKind: "bezier" };
                              }, true)
                            }
                          >
                            {t("sketch.toBezier")}
                          </button>
                        )}
                        {selectedCurve.rawPoints && selectedCurve.rawPoints.length >= 2 && (
                          <button
                            type="button"
                            className="v2-btn sm"
                            disabled={busy}
                            onClick={() =>
                              updateSelectedCurve(
                                c => ({ ...c, mode: "freehand", points: structuredClone(c.rawPoints), fittedKind: "raw" }),
                                true
                              )
                            }
                          >
                            {t("sketch.restoreRaw")}
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {selectedCurve.mode === "ellipse" && (
                  <div className="v2-sketch-inline-slider">
                    <span>{t("sketch.rotationLabel")}</span>
                    <input
                      type="range"
                      min={-180}
                      max={180}
                      step={1}
                      value={Math.round(((selectedCurve.rotation || 0) * 180) / Math.PI)}
                      onChange={e => {
                        const deg = Number(e.target.value) || 0;
                        updateSelectedCurve(c => ({ ...c, rotation: Number(((deg * Math.PI) / 180).toFixed(4)) }));
                      }}
                    />
                    <span className="mono">{Math.round(((selectedCurve.rotation || 0) * 180) / Math.PI)}°</span>
                  </div>
                )}

                {/* Per-curve individual annotation (note) */}
                <div className="v2-field" style={{ gap: 4 }}>
                  <label>{t("sketch.noteLabel", { index: selectedCurve.index })}</label>
                  <textarea
                    className="v2-textarea v2-sketch-note"
                    rows={3}
                    disabled={busy}
                    value={selectedCurve.note}
                    onChange={e => updateSelectedCurve(c => ({ ...c, note: e.target.value }))}
                    placeholder={
                      selectedCurve.mode === "ellipse"
                        ? t("sketch.notePlaceholderEllipse", { index: selectedCurve.index })
                        : t("sketch.notePlaceholderCurve", { index: selectedCurve.index })
                    }
                  />
                </div>

                {workMode === "brush" && (
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                    <div className="v2-field" style={{ gap: 3 }}>
                      <label>{t("sketch.modeBrush")}</label>
                      <select
                        className="v2-select"
                        value={selectedCurve.brushId || "crescent_blade"}
                        onChange={e => updateSelectedCurve(c => ({ ...c, brushId: e.target.value }))}
                      >
                        {textures.map(tex => (
                          <option key={tex.id} value={tex.id}>{tex.name}</option>
                        ))}
                      </select>
                    </div>
                    <div className="v2-field" style={{ gap: 3 }}>
                      <label>{t("sketch.widthPeakLabel", { width: selectedCurve.widthPeak })}</label>
                      <input
                        type="range"
                        min={3}
                        max={28}
                        step={1}
                        value={selectedCurve.widthPeak}
                        onChange={e => updateSelectedCurve(c => ({ ...c, widthPeak: Number(e.target.value) || 11 }))}
                      />
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="v2-sketch-prop-empty">{t("sketch.propEmpty")}</div>
            )}

            {/* AI Mode Compact Settings */}
            {workMode === "ai" && (
              <div className="v2-sketch-ai-box">
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                  <span style={{ fontSize: 11, fontWeight: 600, color: "var(--text-2)" }}>{t("sketch.globalStyleLabel")}</span>
                  <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
                    <div className="v2-create-seg">
                      <button
                        type="button"
                        className={`v2-create-seg-btn ${aiMode === "fast" ? "active" : ""}`}
                        disabled={busy}
                        onClick={() => setAiMode("fast")}
                      >
                        {t("composer.fastBtn")}
                      </button>
                      <button
                        type="button"
                        className={`v2-create-seg-btn ${aiMode === "deep" ? "active" : ""}`}
                        disabled={busy}
                        onClick={() => setAiMode("deep")}
                      >
                        <Brain size={11} />
                        <span>{t("sketch.deepBtn")}</span>
                      </button>
                    </div>
                    <button
                      type="button"
                      className={`v2-btn icon sm ${customAudio ? "active" : ""}`}
                      disabled={busy}
                      title={t("sketch.audioHint")}
                      onClick={() => setCustomAudio(a => !a)}
                    >
                      <Volume2 size={12} />
                    </button>
                  </div>
                </div>
                <input
                  className="v2-input"
                  style={{ height: 28 }}
                  disabled={busy}
                  value={globalPrompt}
                  onChange={e => setGlobalPrompt(e.target.value)}
                  placeholder={t("sketch.globalPromptPlaceholder")}
                />
                {stageText && (
                  <div style={{ fontSize: 11, color: "var(--accent-lime)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {stageText}
                  </div>
                )}
                <AiCost kind="body" sketch />{/* PixelPipeline */}
                <AiFailure />
                <AiTrace onResume={notes => generateFromSketchAi(notes)} />
              </div>
            )}
          </div>
        </div>

        <div className="v2-modal-foot">
          {busy && workMode === "ai" ? (
            <button className="v2-btn danger" onClick={() => abortRef.current?.abort()}>
              <Square size={12} />
              <span>{t("sketch.stopBtn")}</span>
            </button>
          ) : (
            <button className="v2-btn" onClick={leave}>{t("common.cancel")}</button>
          )}

          {workMode === "ai" ? (
            <button className="v2-btn lime" onClick={generateFromSketchAi} disabled={busy || !curves.length}>
              <Sparkles size={13} />
              <span>{busy ? t("sketch.generating") : t("sketch.generateBtn")}</span>
            </button>
          ) : (
            <button className="v2-btn lime" onClick={saveAsCustomShape} disabled={busy || !curves.length}>
              {busy ? t("common.saving") : sketchOpts.boundNodeId ? t("sketch.saveUpdateNode") : t("sketch.saveInsert")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
