import React, { useEffect, useRef, useState } from "react";
import { Spline, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useStudioStore } from "@ui/store/studio-store";
import { typeName } from "@ui/pp/texts-files"; // PixelPipeline

type Pt = [number, number];

const STAGE = 128;

export const CurveEditorModal: React.FC = () => {
  const { t } = useTranslation();
  const curveModalNodeId = useStudioStore(s => s.curveModalNodeId);
  const setCurveModalNodeId = useStudioStore(s => s.setCurveModalNodeId);
  const tabs = useStudioStore(s => s.tabs);
  const activePath = useStudioStore(s => s.activePath);
  const mutateActiveFile = useStudioStore(s => s.mutateActiveFile);
  const showToast = useStudioStore(s => s.showToast);

  const activeTab = tabs.find(t => t.path === activePath) || null;
  const node = activeTab?.file.graph.nodes.find(n => n.id === curveModalNodeId) || null;

  const [centerPts, setCenterPts] = useState<Pt[]>([
    [24, 92],
    [48, 30],
    [94, 30],
    [108, 86]
  ]);
  const [innerPts, setInnerPts] = useState<Pt[]>([
    [24, 92],
    [54, 48],
    [90, 48],
    [108, 86]
  ]);
  const [frameStart, setFrameStart] = useState(4);
  const [frameEnd, setFrameEnd] = useState(14);
  const touched = useRef(false); // PixelPipeline: a click beside the window, or a drag that ends there, doesn't throw the curve away (Ctrl+Z does)
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<{ track: "center" | "inner"; idx: number; orig: Pt[] } | null>(null);

  useEffect(() => {
    if (!node) return;
    touched.current = false;
    const g = node.data?.geometry;
    if (g?.center?.length === 4 && g?.inner?.length === 4) {
      setCenterPts(g.center.map((p: number[]) => [Number(p[0]), Number(p[1])]));
      setInnerPts(g.inner.map((p: number[]) => [Number(p[0]), Number(p[1])]));
    } else if (node.data?.motion?.points?.length >= 4) {
      const m = node.data.motion.points.slice(0, 4).map((p: number[]) => [Number(p[0]), Number(p[1])] as Pt);
      setCenterPts(m);
      setInnerPts(m.map(([x, y]: Pt) => [x, Math.min(124, y + 10)] as Pt));
    }
    setFrameStart(node.data?.frameStart ?? 4);
    setFrameEnd(node.data?.frameEnd ?? 14);
  }, [curveModalNodeId]);

  if (!curveModalNodeId || !node) return null;

  const isRibbon = node.type === "ribbon" || node.type === "curve";

  const clientToStage = (cx: number, cy: number): Pt => {
    const svg = svgRef.current;
    if (!svg) return [64, 64];
    const r = svg.getBoundingClientRect();
    const x = Math.max(2, Math.min(STAGE - 2, ((cx - r.left) / Math.max(1, r.width)) * STAGE));
    const y = Math.max(2, Math.min(STAGE - 2, ((cy - r.top) / Math.max(1, r.height)) * STAGE));
    return [Number(x.toFixed(1)), Number(y.toFixed(1))];
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const dr = dragRef.current;
    if (!dr) return;
    touched.current = true; // PixelPipeline
    const [sx, sy] = clientToStage(e.clientX, e.clientY);
    const updater = (prev: Pt[]) => {
      const next = prev.map(p => [...p] as Pt);
      const dx = sx - dr.orig[dr.idx][0];
      const dy = sy - dr.orig[dr.idx][1];
      next[dr.idx] = [sx, sy];
      if (dr.idx === 0) next[1] = [Number((dr.orig[1][0] + dx).toFixed(1)), Number((dr.orig[1][1] + dy).toFixed(1))];
      if (dr.idx === 3) next[2] = [Number((dr.orig[2][0] + dx).toFixed(1)), Number((dr.orig[2][1] + dy).toFixed(1))];
      return next;
    };
    if (dr.track === "center") setCenterPts(updater);
    else setInnerPts(updater);
  };

  const applyChanges = () => {
    mutateActiveFile(
      f => {
        const tgt = f.graph.nodes.find(x => x.id === node.id);
        if (!tgt) return;
        if (isRibbon) {
          tgt.data = {
            ...(tgt.data || {}),
            frameStart,
            frameEnd,
            geometry: {
              ...(tgt.data?.geometry || {}),
              center: centerPts,
              inner: innerPts
            }
          };
        } else {
          tgt.data = {
            ...(tgt.data || {}),
            motion: {
              ...(tgt.data?.motion || {}),
              enabled: true,
              points: centerPts
            },
            ...(tgt.type === "projectile" ? { path: "curve" } : {})
          };
        }
      },
      { pushUndo: true, rebake: "full" }
    );
    showToast(t("curve.toastApplied"));
    setCurveModalNodeId(null);
  };

  const beside = () => (touched.current ? applyChanges() : setCurveModalNodeId(null));

  const toPath = (pts: Pt[]) =>
    `M ${pts[0][0]} ${pts[0][1]} C ${pts[1][0]} ${pts[1][1]}, ${pts[2][0]} ${pts[2][1]}, ${pts[3][0]} ${pts[3][1]}`;

  return (
    <div className="v2-modal-backdrop" onMouseDown={e => e.target === e.currentTarget && beside()} onClick={e => e.target === e.currentTarget && e.detail === 0 && beside()}>
      <div className="v2-modal" style={{ maxWidth: 520 }} onClick={e => e.stopPropagation()}>
        <div className="v2-modal-head">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Spline size={15} color="var(--accent-lime)" />
            <span style={{ fontWeight: 600 }}>{t("curve.title")}</span>
            <span className="mono" style={{ fontSize: 11, color: "var(--text-3)" }}>
              {node.data?.name || typeName(node.type)}
            </span>
          </div>
          <button className="v2-icon-btn" onClick={() => setCurveModalNodeId(null)}>
            <X size={14} />
          </button>
        </div>

        <div className="v2-modal-body" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div
            style={{
              width: 320,
              height: 320,
              margin: "0 auto",
              background: "#0f0f0f",
              border: "1px solid var(--border-subtle)",
              borderRadius: 6,
              position: "relative"
            }}
          >
            <svg
              ref={svgRef}
              viewBox="0 0 128 128"
              style={{ width: "100%", height: "100%", touchAction: "none", display: "block" }}
              onPointerMove={onPointerMove}
              onPointerUp={() => { dragRef.current = null; }}
              onPointerLeave={() => { dragRef.current = null; }}
            >
              <line x1="64" y1="0" x2="64" y2="128" stroke="#262626" strokeWidth="0.6" />
              <line x1="0" y1="64" x2="128" y2="64" stroke="#262626" strokeWidth="0.6" />

              {isRibbon && (
                <>
                  <path d={toPath(innerPts)} fill="none" stroke="#6ea8ff" strokeWidth="1.2" strokeDasharray="2 2" />
                  {innerPts.map(([px, py], i) => (
                    <circle
                      key={`in_${i}`}
                      cx={px}
                      cy={py}
                      r={2.5}
                      fill="#6ea8ff"
                      style={{ cursor: "grab" }}
                      onPointerDown={e => {
                        e.stopPropagation();
                        dragRef.current = { track: "inner", idx: i, orig: innerPts.map(p => [...p] as Pt) };
                      }}
                    />
                  ))}
                </>
              )}

              <line x1={centerPts[0][0]} y1={centerPts[0][1]} x2={centerPts[1][0]} y2={centerPts[1][1]} stroke="#555" strokeWidth="0.7" />
              <line x1={centerPts[3][0]} y1={centerPts[3][1]} x2={centerPts[2][0]} y2={centerPts[2][1]} stroke="#555" strokeWidth="0.7" />
              <path d={toPath(centerPts)} fill="none" stroke="#9eff00" strokeWidth="1.8" />
              {centerPts.map(([px, py], i) => (
                <circle
                  key={`c_${i}`}
                  cx={px}
                  cy={py}
                  r={i === 0 || i === 3 ? 3.2 : 2.6}
                  fill={i === 0 || i === 3 ? "#9eff00" : "#ffffff"}
                  stroke="#141414"
                  strokeWidth="0.8"
                  style={{ cursor: "grab" }}
                  onPointerDown={e => {
                    e.stopPropagation();
                    dragRef.current = { track: "center", idx: i, orig: centerPts.map(p => [...p] as Pt) };
                  }}
                />
              ))}
            </svg>
          </div>

          {isRibbon && (
            <div className="v2-grid-2">
              <div className="v2-field">
                <label>{t("curve.frameStart")}</label>
                <input
                  type="number"
                  className="v2-input mono"
                  value={frameStart}
                  onChange={e => setFrameStart(Math.max(0, Number(e.target.value) || 0))}
                />
              </div>
              <div className="v2-field">
                <label>{t("curve.frameEnd")}</label>
                <input
                  type="number"
                  className="v2-input mono"
                  value={frameEnd}
                  onChange={e => setFrameEnd(Math.max(frameStart + 1, Number(e.target.value) || 8))}
                />
              </div>
            </div>
          )}

          <div style={{ fontSize: 11, color: "var(--text-3)" }}>
            {t("curve.hint")}
          </div>
        </div>

        <div className="v2-modal-foot">
          <button className="v2-btn" onClick={() => setCurveModalNodeId(null)}>{t("common.cancel")}</button>
          <button className="v2-btn lime" onClick={applyChanges}>{t("curve.apply")}</button>
        </div>
      </div>
    </div>
  );
};
