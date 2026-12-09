import React, { useCallback, useRef } from "react";
import { RotateCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { clamp } from "@sdk/core/math.js";
import { normalizeTransform } from "@sdk/core/transform.js";
import { findNodeOrChild, useStudioStore } from "@ui/store/studio-store";
import type { LayerBounds } from "@ui/types/studio";
import { turnBack, turnSvg } from "@ui/pp/stage-look"; // PixelPipeline
import { hold, letGo } from "@ui/pp/stage-state"; // PixelPipeline
import type { StageTurn } from "@ui/pp/stage-draw"; // PixelPipeline

interface TransformGizmoProps {
  selectedNodeId: string | null;
  bounds: LayerBounds | null;
  vfxRect: { x: number; y: number; w: number; h: number };
  stagePx: number;
  stageW?: number;
  stageH?: number;
  ppTurn?: StageTurn | null; // PixelPipeline: on a character the effect can be turned and mirrored
  ppHidden?: boolean; // PixelPipeline: … and not there yet
}

export const TransformGizmo: React.FC<TransformGizmoProps> = ({
  selectedNodeId,
  bounds,
  vfxRect,
  stagePx,
  stageW = 128,
  stageH = 128,
  ppTurn,
  ppHidden
}) => {
  const { t } = useTranslation();
  const tabs = useStudioStore(s => s.tabs);
  const activePath = useStudioStore(s => s.activePath);
  const activeCompositeChildId = useStudioStore(s => s.activeCompositeChildId);
  const updateNodeTransform = useStudioStore(s => s.updateNodeTransform);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const activeTab = tabs.find(t => t.path === activePath);
  const targetId = activeCompositeChildId || selectedNodeId;
  const found = targetId && activeTab ? findNodeOrChild(activeTab.file.graph.nodes, targetId) : null;
  const node = found?.node || null;

  const isLayer = Boolean(
    node && ["body", "ribbon", "curve", "custom_shape", "projectile", "beam", "emitter", "composite"].includes(node.type)
  );

  const tf = node ? normalizeTransform(node.data?.transform, node.data, stageW, stageH) : null;

  // Map dynamic stageW x stageH VFX coordinate -> Gizmo SVG 320x320 coordinate
  const toStage = useCallback(
    (vx: number, vy: number) => ({
      x: vfxRect.x + (vx / Math.max(1, stageW)) * vfxRect.w,
      y: vfxRect.y + (vy / Math.max(1, stageH)) * vfxRect.h
    }),
    [vfxRect, stageW, stageH]
  );

  if (!isLayer || !node || !tf || ppHidden) return null;

  const b = bounds || {
    minX: clamp(stageW * 0.5 + tf.x - 24 * Math.abs(tf.scaleX), 4, stageW - 4),
    maxX: clamp(stageW * 0.5 + tf.x + 24 * Math.abs(tf.scaleX), 4, stageW - 4),
    minY: clamp(stageH * 0.5 + tf.y - 24 * Math.abs(tf.scaleY), 4, stageH - 4),
    maxY: clamp(stageH * 0.5 + tf.y + 24 * Math.abs(tf.scaleY), 4, stageH - 4)
  };

  const tl = toStage(b.minX, b.minY);
  const br = toStage(b.maxX + 1, b.maxY + 1);
  const bw = Math.max(14, br.x - tl.x);
  const bh = Math.max(14, br.y - tl.y);
  const cx = tl.x + bw * 0.5;
  const cy = tl.y + bh * 0.5;
  const piv = bounds ? { x: cx, y: cy } : toStage(tf.pivotX + tf.x, tf.pivotY + tf.y);

  const startDrag = (kind: "move" | "n" | "s" | "e" | "w" | "nw" | "ne" | "sw" | "se" | "rotate") =>
    (e: React.PointerEvent) => {
      e.stopPropagation();
      e.preventDefault();
      const svg = svgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      const at = (p: { clientX: number; clientY: number }) => turnBack(p.clientX, p.clientY, rect, ppTurn); // PixelPipeline
      hold();
      const { x: startX, y: startY } = at(e);
      const startTf = { ...tf };
      const pxPerVfxX = vfxRect.w / Math.max(1, stageW);
      const pxPerVfxY = vfxRect.h / Math.max(1, stageH);

      const pivScreenX = rect.left + (piv.x / stagePx) * rect.width;
      const pivScreenY = rect.top + (piv.y / stagePx) * rect.height;
      const startAng = (Math.atan2(startY - pivScreenY, startX - pivScreenX) * 180) / Math.PI;

      const onMove = (ev: PointerEvent) => {
        const p = at(ev); // PixelPipeline
        const dxScreen = p.x - startX;
        const dyScreen = p.y - startY;
        const dvx = (dxScreen / rect.width) * stagePx / Math.max(0.1, pxPerVfxX);
        const dvy = (dyScreen / rect.height) * stagePx / Math.max(0.1, pxPerVfxY);

        if (kind === "move") {
          updateNodeTransform(node.id, { x: Math.round(startTf.x + dvx), y: Math.round(startTf.y + dvy) }, false);
        } else if (kind === "rotate") {
          const curAng = (Math.atan2(p.y - pivScreenY, p.x - pivScreenX) * 180) / Math.PI;
          let nextRot = startTf.rotationDeg + (curAng - startAng);
          if (ev.shiftKey) nextRot = Math.round(nextRot / 15) * 15;
          updateNodeTransform(node.id, { rotationDeg: Number(nextRot.toFixed(1)) }, false);
        } else if (kind === "n" || kind === "s") {
          const sign = kind === "s" ? 1 : -1;
          const delta = (dvy * sign) / 28;
          updateNodeTransform(node.id, { scaleY: Number(clamp(startTf.scaleY + delta, 0.15, 4.0).toFixed(2)) }, false);
        } else if (kind === "e" || kind === "w") {
          const sign = kind === "e" ? 1 : -1;
          const delta = (dvx * sign) / 28;
          updateNodeTransform(node.id, { scaleX: Number(clamp(startTf.scaleX + delta, 0.15, 4.0).toFixed(2)) }, false);
        } else {
          const sx = kind.includes("e") ? 1 : -1;
          const sy = kind.includes("s") ? 1 : -1;
          const delta = ev.shiftKey
            ? ((dvx * sx + dvy * sy) * 0.5) / 28
            : null;
          if (delta !== null) {
            updateNodeTransform(
              node.id,
              {
                scaleX: Number(clamp(startTf.scaleX + delta, 0.15, 4.0).toFixed(2)),
                scaleY: Number(clamp(startTf.scaleY + delta, 0.15, 4.0).toFixed(2))
              },
              false
            );
          } else {
            updateNodeTransform(
              node.id,
              {
                scaleX: Number(clamp(startTf.scaleX + (dvx * sx) / 28, 0.15, 4.0).toFixed(2)),
                scaleY: Number(clamp(startTf.scaleY + (dvy * sy) / 28, 0.15, 4.0).toFixed(2))
              },
              false
            );
          }
        }
      };

      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
        letGo(useStudioStore.getState().clipRuntime.version); // PixelPipeline: playing goes on when the new picture is there
        updateNodeTransform(node.id, {}, true);
      };

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp); // PixelPipeline
    };

  return (
    <svg ref={svgRef} className="v2-gizmo-svg" viewBox={`0 0 ${stagePx} ${stagePx}`}>
      <g transform={turnSvg(ppTurn) /* PixelPipeline */}>
      {/* Move hit target inside selection box */}
      <rect
        x={tl.x}
        y={tl.y}
        width={bw}
        height={bh}
        fill="rgba(158, 255, 0, 0.03)"
        stroke="#9EFF00"
        strokeWidth={1.2}
        strokeDasharray="4 2.5"
        style={{ cursor: "move" }}
        onPointerDown={startDrag("move")}
      />

      {/* Rotation stem + knob */}
      <line x1={cx} y1={tl.y} x2={cx} y2={tl.y - 16} stroke="#9EFF00" strokeWidth={1.2} />
      <circle
        cx={cx}
        cy={tl.y - 18}
        r={5}
        fill="#191919"
        stroke="#9EFF00"
        strokeWidth={1.5}
        style={{ cursor: "grab" }}
        onPointerDown={startDrag("rotate")}
      >
        <title>{t("gizmo.rotateHint")}</title>
      </circle>

      {/* Non-uniform squash/stretch side handles */}
      {[
        { k: "n" as const, x: cx, y: tl.y, cur: "ns-resize" },
        { k: "s" as const, x: cx, y: tl.y + bh, cur: "ns-resize" },
        { k: "w" as const, x: tl.x, y: cy, cur: "ew-resize" },
        { k: "e" as const, x: tl.x + bw, y: cy, cur: "ew-resize" }
      ].map(h => (
        <rect
          key={h.k}
          x={h.x - 3.5}
          y={h.y - 3.5}
          width={7}
          height={7}
          rx={1.5}
          fill="#9EFF00"
          stroke="#191919"
          strokeWidth={1}
          style={{ cursor: h.cur }}
          onPointerDown={startDrag(h.k)}
        />
      ))}

      {/* Corner handles */}
      {[
        { k: "nw" as const, x: tl.x, y: tl.y, cur: "nwse-resize" },
        { k: "ne" as const, x: tl.x + bw, y: tl.y, cur: "nesw-resize" },
        { k: "sw" as const, x: tl.x, y: tl.y + bh, cur: "nesw-resize" },
        { k: "se" as const, x: tl.x + bw, y: tl.y + bh, cur: "nwse-resize" }
      ].map(h => (
        <rect
          key={h.k}
          x={h.x - 4}
          y={h.y - 4}
          width={8}
          height={8}
          fill="#191919"
          stroke="#9EFF00"
          strokeWidth={1.4}
          style={{ cursor: h.cur }}
          onPointerDown={startDrag(h.k)}
        />
      ))}

      {/* Pivot crosshair */}
      <g style={{ pointerEvents: "none" }} opacity={0.75}>
        <circle cx={piv.x} cy={piv.y} r={3} fill="none" stroke="#9EFF00" strokeWidth={1.1} />
        <line x1={piv.x - 5} y1={piv.y} x2={piv.x + 5} y2={piv.y} stroke="#9EFF00" strokeWidth={1} />
        <line x1={piv.x} y1={piv.y - 5} x2={piv.x} y2={piv.y + 5} stroke="#9EFF00" strokeWidth={1} />
      </g>
      </g>
    </svg>
  );
};
