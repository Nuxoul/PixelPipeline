import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  BookmarkPlus,
  Combine,
  Copy,
  Crosshair,
  Eye,
  EyeOff,
  Layers,
  Palette,
  Pencil,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Ungroup,
  Wand2,
  X,
  Zap
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { clamp } from "@sdk/core/math.js";
import { renderTexturePreview } from "@sdk/core/preview.js";
import { renderSingleFramePreview } from "@sdk/core/pipeline.js";
import { frameNow, texturePicture, usesAi } from "@ui/pp/stage-ai-draw"; // PixelPipeline
import { compileVfxFile } from "@sdk/core/vfx-file.js";
import { LAYER_NODE_TYPES } from "@sdk/core/categories.js";
import { inferAutoWirePort, useStudioStore } from "@ui/store/studio-store";
import { estimateNodeHeight } from "@ui/utils/node-layout.js";
import { renameNodeBox } from "@ui/pp/files-Dock"; // PixelPipeline
import { typeName } from "@ui/pp/texts-files"; // PixelPipeline: no names of types in English
import type { VfxNode } from "@ui/types/studio";

const PORT_COLORS: Record<string, string> = {
  texture: "#a8b3cf",
  palette: "#c4a7e7",
  element: "#e09f67",
  trait: "#6ca6f8"
};

const OUTPUT_NODE_TYPES = new Set(["palette", "element", "trait", "texture"]);
const INPUT_NODE_TYPES = new Set([
  "body",
  "ribbon",
  "curve",
  "custom_shape",
  "projectile",
  "beam",
  "emitter",
  "composite",
  "trait",
  "element"
]);

const NODE_WIDTH = 196;
const NODE_APPROX_HEIGHT = 114;
const ANCHOR_Y = 56; // Unified vertical center of left input dot & right '+' output button

function getOutputAnchor(node: VfxNode) {
  return { x: node.x + NODE_WIDTH, y: node.y + ANCHOR_Y };
}

function getInputAnchor(node: VfxNode) {
  return { x: node.x, y: node.y + ANCHOR_Y };
}

function bezierPath(p0: { x: number; y: number }, p1: { x: number; y: number }) {
  const dx = Math.max(54, Math.abs(p1.x - p0.x) * 0.48);
  return `M ${p0.x} ${p0.y} C ${p0.x + dx} ${p0.y}, ${p1.x - dx} ${p1.y}, ${p1.x} ${p1.y}`;
}

const NodeThumb: React.FC<{ node: VfxNode; file: any; registry: any }> = React.memo(({ node, file, registry }) => {
  const { t } = useTranslation();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [ppDrawn, setPpDrawn] = useState(0); // PixelPipeline
  const asset = node.data?.assetId ? registry?.get(node.type, node.data.assetId) : null;

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;

    if (node.type === "texture" && asset) {
      const mono = registry?.get("palette", "mono")?.rgb || [
        [0, 0, 0],
        [32, 32, 32],
        [80, 80, 80],
        [130, 130, 130],
        [180, 180, 180],
        [220, 220, 220],
        [255, 255, 255]
      ];
      c.width = 84;
      c.height = 42;
      // PixelPipeline: what an AI wrote is drawn by the server
      if (asset.aiGenerated) {
        let gone = false;
        void texturePicture(asset.id, 84, 42, mono).then(px => { if (px && !gone) ctx.putImageData(new ImageData(new Uint8ClampedArray(px), 84, 42), 0, 0); });
        return () => { gone = true; };
      }
      const rgba = renderTexturePreview(asset, 84, 42, mono);
      ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba), 84, 42), 0, 0);
      return;
    }

    if (LAYER_NODE_TYPES.has(node.type)) {
      const singleFile = {
        ...file,
        graph: {
          ...file.graph,
          nodes: file.graph.nodes.filter((n: VfxNode) => n.id === node.id || !LAYER_NODE_TYPES.has(n.type))
        }
      };
      const compiled = compileVfxFile(singleFile, registry);
      const peakF = node.data?.peakFrame ?? Math.floor((compiled.clip.frameCount || 20) * 0.45);
      const ai = usesAi(compiled, registry); // PixelPipeline: the last picture until the server's has come
      const res = ai ? frameNow(`node ${node.id}`, compiled, peakF, () => setPpDrawn(n => n + 1)) : renderSingleFramePreview(compiled, registry, peakF);
      if (!res) return;
      const tw = (res as any).width || compiled.stage?.width || 128;
      const th = (res as any).height || compiled.stage?.height || 128;
      const out = new Uint8ClampedArray(tw * th * 4);
      out.set(res.back);
      const fr = res.front;
      for (let i = 0; i < out.length; i += 4) {
        if (fr[i + 3] > 0) {
          out[i] = fr[i];
          out[i + 1] = fr[i + 1];
          out[i + 2] = fr[i + 2];
          out[i + 3] = fr[i + 3];
        }
      }
      c.width = tw;
      c.height = th;
      ctx.putImageData(new ImageData(out, tw, th), 0, 0);
    }
  }, [node, file, registry, asset, ppDrawn]);

  if (node.type === "palette") {
    const colors: string[] = asset?.colors || ["#1a1a1a", "#333", "#555", "#777", "#999", "#bbb", "#eee"];
    return (
      <div className="v2-node-thumb" style={{ padding: "0 8px", flexDirection: "column", justifyContent: "center", gap: 6 }}>
        <div style={{ display: "flex", width: "100%", height: 14, borderRadius: 4, overflow: "hidden", border: "1px solid var(--border-strong)" }}>
          {colors.map((hex, idx) => (
            <span key={idx} style={{ flex: 1, background: hex }} />
          ))}
        </div>
        <span style={{ fontSize: 10, color: "var(--text-3)" }}>{t("thumb.palette7")}</span>
      </div>
    );
  }

  if (node.type === "element") {
    const motion = asset?.motion;
    const motionText = motion
      ? t("thumb.motion", { rise: motion.rise ?? 0, jitter: motion.jitter ?? 0, breakup: motion.breakup ?? 0 })
      : asset?.description || t("thumb.paletteDriven");
    return (
      <div className="v2-node-thumb is-element-info">
        <div className="v2-elem-info-top">
          <span className="v2-elem-info-label">{t("thumb.colorlessParticles")}</span>
          <span className="v2-elem-info-kit">{asset?.name || ""}</span>
        </div>
        <span className="v2-elem-info-sub" title={motionText}>
          {motionText}
        </span>
      </div>
    );
  }

  if (node.type === "trait") {
    return (
      <div className="v2-node-thumb" style={{ padding: "0 10px", justifyContent: "space-between" }}>
        <SlidersHorizontal size={15} color="var(--accent-lime)" />
        <span style={{ fontSize: 10.5, color: "var(--text-3)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {asset?.stage ? t("thumb.stage", { stage: t(`traitStages.${asset.stage}`, { defaultValue: asset.stage }) }) : t("thumb.inspectorHint")}
        </span>
      </div>
    );
  }

  return (
    <div className="v2-node-thumb is-pixel-preview">
      <canvas
        ref={canvasRef}
        style={
          node.type === "texture"
            ? { width: 96, height: 48 }
            : { maxWidth: "100%", maxHeight: 50, width: "auto", height: "auto", objectFit: "contain" }
        }
      />
    </div>
  );
});

interface CanvasCtxMenu {
  x: number;
  y: number;
  nodeId: string;
}

export const NodeCanvas: React.FC<{ children?: React.ReactNode }> = ({ children }) => {
  const { t } = useTranslation();
  const portLabels: Record<string, string> = {
    texture: t("ports.texture"),
    palette: t("ports.palette"),
    element: t("ports.element"),
    trait: t("ports.trait")
  };
  const workspaceMode = useStudioStore(s => s.workspaceMode);
  const leftDockOpen = useStudioStore(s => s.leftDockOpen);
  const toggleComposer = useStudioStore(s => s.toggleComposer);
  const tabs = useStudioStore(s => s.tabs);
  const activePath = useStudioStore(s => s.activePath);
  const selectedNodeIds = useStudioStore(s => s.selectedNodeIds);
  const registry = useStudioStore(s => s.registry);
  const setSelection = useStudioStore(s => s.setSelection);
  const moveNodesBatch = useStudioStore(s => s.moveNodesBatch);
  const connectWire = useStudioStore(s => s.connectWire);
  const removeWire = useStudioStore(s => s.removeWire);
  const removeSelectedNodes = useStudioStore(s => s.removeSelectedNodes);
  const toggleBypass = useStudioStore(s => s.toggleBypass);
  const duplicateNode = useStudioStore(s => s.duplicateNode);
  const mergeSelectedIntoComposite = useStudioStore(s => s.mergeSelectedIntoComposite);
  const splitCompositeNode = useStudioStore(s => s.splitCompositeNode);
  const spawnNode = useStudioStore(s => s.spawnNode);
  const showToast = useStudioStore(s => s.showToast);

  const activeTab = tabs.find(t => t.path === activePath) || null;
  const nodes = activeTab?.file.graph.nodes || [];
  const wires = activeTab?.file.graph.wires || [];

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const smoothTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pulseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [cam, setCam] = useState({ x: 300, y: 60, scale: 0.94 });
  const [smoothCam, setSmoothCam] = useState(false);
  const [highlightedNodeId, setHighlightedNodeId] = useState<string | null>(null);
  const [spaceDown, setSpaceDown] = useState(false);

  const [wireDraft, setWireDraft] = useState<{
    fromNodeId: string;
    fromType: string;
    from: { x: number; y: number };
    to: { x: number; y: number };
    color: string;
    hoverTargetId: string | null;
  } | null>(null);

  const [marquee, setMarquee] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const [ctxMenu, setCtxMenu] = useState<CanvasCtxMenu | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Space" && !["INPUT", "TEXTAREA", "SELECT"].includes((e.target as HTMLElement)?.tagName)) {
        setSpaceDown(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") setSpaceDown(false);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, []);

  useEffect(() => {
    if (!ctxMenu) return;
    const close = () => setCtxMenu(null);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [ctxMenu]);

  const triggerSmoothCam = () => {
    if (smoothTimerRef.current) clearTimeout(smoothTimerRef.current);
    setSmoothCam(true);
    smoothTimerRef.current = setTimeout(() => setSmoothCam(false), 260);
  };

  const triggerNodePulse = (nodeId?: string | null) => {
    if (!nodeId) return;
    if (pulseTimerRef.current) clearTimeout(pulseTimerRef.current);
    setHighlightedNodeId(null);
    requestAnimationFrame(() => {
      setHighlightedNodeId(nodeId);
      pulseTimerRef.current = setTimeout(() => setHighlightedNodeId(null), 1200);
    });
  };

  const getSafeViewportRect = () => {
    const vp = viewportRef.current;
    if (!vp) return null;
    const r = vp.getBoundingClientRect();
    const st = useStudioStore.getState();
    const left = st.leftDockOpen ? 276 : 24;
    const right = Math.max(left + 160, r.width - 24);
    const top = 48;
    const bottom = Math.max(top + 140, r.height - (st.composerOpen ? 132 : 58));
    return {
      left,
      right,
      top,
      bottom,
      width: right - left,
      height: bottom - top,
      cx: (left + right) * 0.5,
      cy: (top + bottom) * 0.5
    };
  };

  const fitBoundsIntoSafeArea = (
    bounds: { minX: number; minY: number; maxX: number; maxY: number },
    maxScale = 1.0
  ) => {
    const safe = getSafeViewportRect();
    if (!safe) return;
    const bw = Math.max(NODE_WIDTH, bounds.maxX - bounds.minX);
    const bh = Math.max(120, bounds.maxY - bounds.minY);
    const availW = Math.max(200, safe.width - 40);
    const availH = Math.max(160, safe.height - 40);
    const fitScale = clamp(Math.min(availW / bw, availH / bh, maxScale), 0.45, 1.0);
    const cx = (bounds.minX + bounds.maxX) * 0.5;
    const cy = (bounds.minY + bounds.maxY) * 0.5;
    triggerSmoothCam();
    setCam({
      x: Math.round(safe.cx - cx * fitScale),
      y: Math.round(safe.cy - cy * fitScale),
      scale: Number(fitScale.toFixed(3))
    });
  };

  const computeNodesBounds = (targetNodes: VfxNode[], activeWires: typeof wires) => {
    if (!targetNodes.length) return null;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const n of targetNodes) {
      const h = estimateNodeHeight(n, activeWires);
      if (n.x < minX) minX = n.x;
      if (n.y < minY) minY = n.y;
      if (n.x + NODE_WIDTH > maxX) maxX = n.x + NODE_WIDTH;
      if (n.y + h > maxY) maxY = n.y + h;
    }
    return { minX, minY, maxX, maxY };
  };

  const handleAutoFocus = (preferAll = false) => {
    const st = useStudioStore.getState();
    const curTab = st.tabs.find(t => t.path === st.activePath);
    if (!curTab) return;
    const allNodes = curTab.file.graph.nodes || [];
    const curWires = curTab.file.graph.wires || [];
    const curVisible = allNodes;
    if (!curVisible.length) return;

    const selSet = new Set(st.selectedNodeIds);
    const selectedVisible = !preferAll ? curVisible.filter(n => selSet.has(n.id)) : [];
    const targets = selectedVisible.length ? selectedVisible : curVisible;
    const bounds = computeNodesBounds(targets, curWires);
    if (!bounds) return;

    fitBoundsIntoSafeArea(bounds, 1.0);
    if (targets.length === 1) {
      triggerNodePulse(targets[0].id);
    }
  };

  useEffect(() => {
    const onFocusNode = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      const safe = getSafeViewportRect();
      if (!detail || !safe) return;

      if (detail.id) triggerNodePulse(detail.id);

      const centerNode = detail.center !== false;
      triggerSmoothCam();
      setCam(prev => {
        const targetScale = centerNode ? clamp(prev.scale, 0.82, 1.02) : prev.scale;
        if (centerNode) {
          const ncx = detail.x + NODE_WIDTH * 0.5;
          const ncy = detail.y + NODE_APPROX_HEIGHT * 0.5;
          return {
            x: Math.round(safe.cx - ncx * targetScale),
            y: Math.round(safe.cy - ncy * targetScale),
            scale: Number(targetScale.toFixed(3))
          };
        }
        const sx = detail.x * prev.scale + prev.x;
        const sy = detail.y * prev.scale + prev.y;
        const cardW = NODE_WIDTH * prev.scale;
        const cardH = NODE_APPROX_HEIGHT * prev.scale;
        let nx = prev.x;
        let ny = prev.y;
        if (sx < safe.left) nx += safe.left - sx;
        else if (sx + cardW > safe.right) nx -= sx + cardW - safe.right;
        if (sy < safe.top) ny += safe.top - sy;
        else if (sy + cardH > safe.bottom) ny -= sy + cardH - safe.bottom;
        return nx === prev.x && ny === prev.y ? prev : { ...prev, x: Math.round(nx), y: Math.round(ny) };
      });
    };

    const onFitCanvas = (e: Event) => {
      const explicitBounds = (e as CustomEvent).detail?.bounds;
      if (explicitBounds) {
        fitBoundsIntoSafeArea(explicitBounds, 1.0);
      } else {
        handleAutoFocus(true);
      }
    };

    const onAutoFocus = () => handleAutoFocus(false);

    window.addEventListener("vfx-focus-node", onFocusNode);
    window.addEventListener("vfx-fit-canvas", onFitCanvas);
    window.addEventListener("vfx-auto-focus", onAutoFocus);
    return () => {
      window.removeEventListener("vfx-focus-node", onFocusNode);
      window.removeEventListener("vfx-fit-canvas", onFitCanvas);
      window.removeEventListener("vfx-auto-focus", onAutoFocus);
    };
  }, []);

  const visibleNodes = useMemo(() => {
    return nodes;
  }, [nodes, workspaceMode]);

  const byId = useMemo(() => new Map(visibleNodes.map(n => [n.id, n])), [visibleNodes]);

  const incomingWiresByNode = useMemo(() => {
    const map = new Map<string, typeof wires>();
    for (const w of wires) {
      if (!byId.has(w.from) || !byId.has(w.to)) continue;
      if (!map.has(w.to)) map.set(w.to, []);
      map.get(w.to)!.push(w);
    }
    return map;
  }, [wires, byId]);

  const screenToWorld = (sx: number, sy: number) => {
    const r = viewportRef.current?.getBoundingClientRect();
    if (!r) return { x: sx, y: sy };
    return {
      x: (sx - r.left - cam.x) / cam.scale,
      y: (sy - r.top - cam.y) / cam.scale
    };
  };

  const handleViewportPointerDown = (e: React.PointerEvent) => {
    setCtxMenu(null);
    const onBg = e.target === viewportRef.current || (e.target as HTMLElement).classList.contains("v2-graph-world");
    if (!onBg) return;

    // Pan canvas: middle-click, Space+left-drag, or right-drag on empty canvas.
    // Short right-click (drag <= 4px) on empty canvas toggles the floating AI PromptComposer!
    if (e.button === 1 || e.button === 2 || spaceDown || e.ctrlKey || e.metaKey) {
      e.preventDefault();
      setSmoothCam(false);
      const isRightBtn = e.button === 2;
      const sx = e.clientX;
      const sy = e.clientY;
      const cx = cam.x;
      const cy = cam.y;
      let maxMoved = 0;
      const onMove = (ev: PointerEvent) => {
        const dx = ev.clientX - sx;
        const dy = ev.clientY - sy;
        const dist = Math.hypot(dx, dy);
        if (dist > maxMoved) maxMoved = dist;
        if (!isRightBtn || maxMoved > 4) {
          setCam(c => ({ ...c, x: cx + dx, y: cy + dy }));
        }
      };
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        if (isRightBtn && maxMoved <= 4) {
          toggleComposer();
        }
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      return;
    }

    // Left-click drag on empty canvas -> Marquee Box-Select!
    if (e.button === 0) {
      const rect = viewportRef.current?.getBoundingClientRect();
      if (!rect) return;
      const startX = e.clientX - rect.left;
      const startY = e.clientY - rect.top;
      const additive = e.shiftKey;
      const initialSel = new Set(additive ? selectedNodeIds : []);
      if (!additive) setSelection([]);

      let dragged = false;
      const onMove = (ev: PointerEvent) => {
        const curX = ev.clientX - rect.left;
        const curY = ev.clientY - rect.top;
        if (Math.hypot(curX - startX, curY - startY) > 4) dragged = true;
        if (!dragged) return;
        setMarquee({ x1: startX, y1: startY, x2: curX, y2: curY });

        const minWx = (Math.min(startX, curX) - cam.x) / cam.scale;
        const maxWx = (Math.max(startX, curX) - cam.x) / cam.scale;
        const minWy = (Math.min(startY, curY) - cam.y) / cam.scale;
        const maxWy = (Math.max(startY, curY) - cam.y) / cam.scale;

        const nextSel = new Set(initialSel);
        for (const n of visibleNodes) {
          const hit =
            n.x + NODE_WIDTH >= minWx &&
            n.x <= maxWx &&
            n.y + NODE_APPROX_HEIGHT >= minWy &&
            n.y <= maxWy;
          if (hit) nextSel.add(n.id);
        }
        setSelection(Array.from(nextSel));
      };
      const onUp = () => {
        setMarquee(null);
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    }
  };

  const handleNodePointerDown = (node: VfxNode) => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest(".v2-node-plus-handle") || (e.target as HTMLElement).closest(".v2-conn-pill")) {
      return;
    }
    e.stopPropagation();
    setCtxMenu(null);

    let dragIds: string[];
    if (e.shiftKey) {
      const has = selectedNodeIds.includes(node.id);
      dragIds = has ? selectedNodeIds.filter(id => id !== node.id) : [...selectedNodeIds, node.id];
      setSelection(dragIds);
    } else if (selectedNodeIds.includes(node.id)) {
      dragIds = selectedNodeIds;
    } else {
      dragIds = [node.id];
      setSelection(dragIds);
    }

    const startW = screenToWorld(e.clientX, e.clientY);
    const origins = dragIds
      .map(id => byId.get(id))
      .filter(Boolean)
      .map(n => ({ id: n!.id, x: n!.x, y: n!.y }));
    let moved = false;

    const onMove = (ev: PointerEvent) => {
      const cur = screenToWorld(ev.clientX, ev.clientY);
      const dx = Math.round(cur.x - startW.x);
      const dy = Math.round(cur.y - startW.y);
      if (dx !== 0 || dy !== 0) moved = true;
      moveNodesBatch(
        origins.map(o => ({ id: o.id, x: o.x + dx, y: o.y + dy })),
        false
      );
    };
    const onUp = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      if (moved) {
        const cur = screenToWorld(ev.clientX, ev.clientY);
        const dx = Math.round(cur.x - startW.x);
        const dy = Math.round(cur.y - startW.y);
        moveNodesBatch(
          origins.map(o => ({ id: o.id, x: o.x + dx, y: o.y + dy })),
          true
        );
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  // Frictionless hover '+' drag-to-any-area-of-target-node wiring!
  const handlePlusOutputDown = (fromNode: VfxNode) => (e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const p0 = getOutputAnchor(fromNode);
    const portGuess = fromNode.type;
    const color = PORT_COLORS[portGuess] || "#9EFF00";

    const findValidTargetUnderPointer = (cx: number, cy: number): VfxNode | null => {
      const els = document.elementsFromPoint(cx, cy);
      const nodeEl = els.find(el => (el as HTMLElement).dataset?.nodeCardId) as HTMLElement | undefined;
      const tid = nodeEl?.dataset?.nodeCardId;
      if (!tid || tid === fromNode.id) return null;
      const candidate = byId.get(tid);
      if (!candidate) return null;
      const port = inferAutoWirePort(fromNode.type, candidate.type, workspaceMode);
      return port ? candidate : null;
    };

    const onMove = (ev: PointerEvent) => {
      const target = findValidTargetUnderPointer(ev.clientX, ev.clientY);
      const toPt = target ? getInputAnchor(target) : screenToWorld(ev.clientX, ev.clientY);
      setWireDraft({
        fromNodeId: fromNode.id,
        fromType: fromNode.type,
        from: p0,
        to: toPt,
        color,
        hoverTargetId: target?.id || null
      });
    };

    const onUp = (ev: PointerEvent) => {
      const target = findValidTargetUnderPointer(ev.clientX, ev.clientY);
      setWireDraft(null);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      if (target && connectWire(fromNode.id, "auto", target.id)) {
        const fromLabel = fromNode.data?.name || registry?.get(fromNode.type, fromNode.data?.assetId)?.name || typeName(fromNode.type);
        const toLabel = target.data?.name || registry?.get(target.type, target.data?.assetId)?.name || typeName(target.type);
        showToast(t("canvas.toastConnected", { from: fromLabel, to: toLabel }));
      }
    };

    setWireDraft({
      fromNodeId: fromNode.id,
      fromType: fromNode.type,
      from: p0,
      to: p0,
      color,
      hoverTargetId: null
    });
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const handleNodeContextMenu = (node: VfxNode) => (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!selectedNodeIds.includes(node.id)) {
      setSelection([node.id]);
    }
    const clampedX = Math.min(e.clientX, window.innerWidth - 200);
    const clampedY = Math.min(e.clientY, window.innerHeight - 280);
    setCtxMenu({ x: clampedX, y: clampedY, nodeId: node.id });
  };

  const iconForType = (type: string) => {
    if (type === "palette") return <Palette size={12} color="var(--port-palette)" />;
    if (type === "element") return <Zap size={12} color="var(--port-element)" />;
    if (type === "trait") return <Sparkles size={12} color="var(--port-trait)" />;
    if (type === "texture") return <Wand2 size={12} color="var(--port-texture)" />;
    if (type === "composite") return <Combine size={12} color="var(--accent-lime)" />;
    return <Layers size={12} color="var(--accent-lime)" />;
  };

  const selectedLayerNodes = useMemo(
    () => visibleNodes.filter(n => selectedNodeIds.includes(n.id) && LAYER_NODE_TYPES.has(n.type)),
    [visibleNodes, selectedNodeIds]
  );

  const ctxTargetNode = ctxMenu ? byId.get(ctxMenu.nodeId) || null : null;

  return (
    <div
      ref={viewportRef}
      className={`v2-graph-wrap ${spaceDown ? "pan-cursor" : ""}`}
      style={{
        backgroundPosition: `${cam.x}px ${cam.y}px`,
        backgroundSize: `${24 * cam.scale}px ${24 * cam.scale}px`
      }}
      onPointerDown={handleViewportPointerDown}
      onContextMenu={e => e.preventDefault()}
      onWheel={e => {
        const rect = viewportRef.current?.getBoundingClientRect();
        if (!rect) return;
        setSmoothCam(false);
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        const nextScale = clamp(cam.scale * (e.deltaY < 0 ? 1.08 : 0.92), 0.38, 1.8);
        setCam({
          scale: nextScale,
          x: mx - (mx - cam.x) * (nextScale / cam.scale),
          y: my - (my - cam.y) * (nextScale / cam.scale)
        });
      }}
      onDragOver={e => {
        if (e.dataTransfer.types.includes("application/vfx-asset")) e.preventDefault();
      }}
      onDrop={e => {
        e.preventDefault();
        const raw = e.dataTransfer.getData("application/vfx-asset");
        if (!raw) return;
        try {
          const parsed = JSON.parse(raw);
          const wp = screenToWorld(e.clientX, e.clientY);
          spawnNode(parsed.kind, parsed.assetId, wp.x - NODE_WIDTH * 0.5, wp.y - 45);
        } catch {}
      }}
    >
      <div
        className={`v2-graph-world ${smoothCam ? "smooth-cam" : ""}`}
        style={{ transform: `translate(${cam.x}px, ${cam.y}px) scale(${cam.scale})` }}
      >
        {/* Crisp Vector Wires converging cleanly to target's unified left anchor */}
        <svg className="v2-wires-svg">
          {wires.map(w => {
            const fn = byId.get(w.from);
            const tn = byId.get(w.to);
            if (!fn || !tn) return null;
            const p0 = getOutputAnchor(fn);
            const p1 = getInputAnchor(tn);
            const color = PORT_COLORS[w.port] || "#9EFF00";
            return (
              <path
                key={w.id}
                d={bezierPath(p0, p1)}
                className="v2-wire-path"
                stroke={color}
                opacity={fn.bypass || tn.bypass ? 0.28 : 0.9}
                onClick={() => {
                  removeWire(w.id);
                  showToast(t("canvas.toastWireRemoved"));
                }}
              >
                <title>{t("canvas.wireRemoveHint")}</title>
              </path>
            );
          })}
          {wireDraft && (
            <path
              d={bezierPath(wireDraft.from, wireDraft.to)}
              fill="none"
              stroke={wireDraft.hoverTargetId ? "#9EFF00" : wireDraft.color}
              strokeWidth={wireDraft.hoverTargetId ? 2.6 : 2}
              strokeDasharray={wireDraft.hoverTargetId ? undefined : "5 4"}
            />
          )}
        </svg>

        {/* Architectural Nodes with Unified Input Dot + Hover Right '+' Output Handle + Bottom Dependency Pills */}
        {visibleNodes.map(node => {
          const selected = selectedNodeIds.includes(node.id);
          const asset = node.data?.assetId ? registry?.get(node.type, node.data.assetId) : null;
          const title = node.data?.name || asset?.name || typeName(node.type);
          const canOutput = OUTPUT_NODE_TYPES.has(node.type);
          const canInput = INPUT_NODE_TYPES.has(node.type);
          const incoming = incomingWiresByNode.get(node.id) || [];
          const isDropValid = wireDraft?.hoverTargetId === node.id;
          const isValidCandidate = Boolean(
            wireDraft && wireDraft.fromNodeId !== node.id && inferAutoWirePort(wireDraft.fromType, node.type, workspaceMode)
          );

          return (
            <div
              key={node.id}
              data-node-card-id={node.id}
              className={`v2-node ${selected ? "selected" : ""} ${highlightedNodeId === node.id ? "just-focused" : ""} ${node.bypass ? "bypassed" : ""} ${
                isDropValid ? "wire-drop-valid" : isValidCandidate ? "wire-drop-candidate" : ""
              } ${node.type === "composite" ? "is-composite" : ""}`}
              style={{ left: node.x, top: node.y, width: NODE_WIDTH }}
              onPointerDown={handleNodePointerDown(node)}
              onContextMenu={handleNodeContextMenu(node)}
            >
              {/* Single Unified Left Input Breakpoint Dot */}
              {canInput && (
                <span
                  className={`v2-node-in-dot ${incoming.length > 0 ? "connected" : ""} ${isDropValid ? "active" : ""}`}
                  style={{ top: ANCHOR_Y - 6 }}
                  title={t("canvas.inputDotHint")}
                />
              )}

              {/* Hover Right '+' Circular Wiring Handle */}
              {canOutput && (
                <button
                  type="button"
                  className="v2-node-plus-handle"
                  style={{ top: ANCHOR_Y - 12 }}
                  onPointerDown={handlePlusOutputDown(node)}
                  title={t("canvas.plusHandleHint")}
                >
                  <Plus size={13} strokeWidth={2.6} />
                </button>
              )}

              <div className="v2-node-head">
                <span className="v2-node-icon">{iconForType(node.type)}</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="v2-node-title" title={title}>
                    {title}
                  </div>
                  <div className="v2-node-type">
                    {node.type === "composite"
                      ? t("canvas.compositeParts", { count: (node.data?.children || []).length })
                      : typeName(node.type)}
                  </div>
                </div>
              </div>

              <div className="v2-node-body">
                {activeTab && <NodeThumb node={node} file={activeTab.file} registry={registry} />}

                {node.type === "composite" && Array.isArray(node.data?.children) && node.data.children.length > 0 && (
                  <div className="v2-comp-children-strip">
                    {node.data.children.slice(0, 4).map((ch: VfxNode, idx: number) => (
                      <span key={ch.id || idx} className="v2-comp-child-tag">
                        {ch.data?.name || typeName(ch.type)}
                      </span>
                    ))}
                    {node.data.children.length > 4 && (
                      <span className="v2-comp-child-tag">+{node.data.children.length - 4}</span>
                    )}
                  </div>
                )}
              </div>

              {/* Bottom Dependency Connection Pills */}
              {incoming.length > 0 && (
                <div className="v2-node-conn-pills">
                  {incoming.map(w => {
                    const src = byId.get(w.from);
                    if (!src) return null;
                    const srcAsset = src.data?.assetId ? registry?.get(src.type, src.data.assetId) : null;
                    const srcName = src.data?.name || srcAsset?.name || typeName(src.type);
                    const color = PORT_COLORS[w.port] || "#9EFF00";
                    return (
                      <span
                        key={w.id}
                        className="v2-conn-pill"
                        style={{ borderColor: `${color}66` }}
                        onClick={e => {
                          e.stopPropagation();
                          setSelection([src.id]);
                        }}
                        title={t("canvas.selectSourceHint", { name: srcName })}
                      >
                        <span className="v2-conn-dot" style={{ background: color }} />
                        <span className="v2-conn-txt">
                          {portLabels[w.port] || w.port}: {srcName}
                        </span>
                        <button
                          type="button"
                          className="v2-conn-x"
                          title={t("canvas.disconnect")}
                          onClick={e => {
                            e.stopPropagation();
                            removeWire(w.id);
                            showToast(t("canvas.toastDisconnected", { port: portLabels[w.port] || w.port, name: srcName }));
                          }}
                        >
                          <X size={9} />
                        </button>
                      </span>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Left-Drag Marquee Selection Rectangle */}
      {marquee && (
        <div
          className="v2-marquee-box"
          style={{
            left: Math.min(marquee.x1, marquee.x2),
            top: Math.min(marquee.y1, marquee.y2),
            width: Math.abs(marquee.x2 - marquee.x1),
            height: Math.abs(marquee.y2 - marquee.y1)
          }}
        />
      )}

      {/* Top-Left Quick Hint & Multi-Selection Action Bar (shifts clear of floating left dock) */}
      <div className={`v2-canvas-top-left ${leftDockOpen ? "with-left-dock" : ""}`}>
        {selectedLayerNodes.length >= 2 ? (
          <div className="v2-multisel-bar">
            <span style={{ fontSize: 11, color: "var(--text-2)" }}>
              {t("canvas.selectedBodies", { count: selectedLayerNodes.length })}
            </span>
            <button className="v2-btn sm lime" onClick={() => mergeSelectedIntoComposite()}>
              <Combine size={12} />
              <span>{t("canvas.mergeComposite")}</span>
            </button>
            <button className="v2-btn sm danger" onClick={() => removeSelectedNodes()}>
              <Trash2 size={11} />
              <span>{t("common.delete")}</span>
            </button>
          </div>
        ) : (
          <div className="v2-canvas-hint">
            {t("canvas.quickHint")}
          </div>
        )}
      </div>

      {/* HUD Zoom & Auto-Focus Controls */}
      <div className="v2-canvas-hud">
        <button
          className="v2-btn icon sm"
          title={t("canvas.autoFocusHint")}
          onClick={() => handleAutoFocus(false)}
        >
          <Crosshair size={13} />
        </button>
        <div className="v2-sep" style={{ height: 14 }} />
        <button className="v2-btn icon sm" title={t("common.zoomOut")} onClick={() => { setSmoothCam(false); setCam(c => ({ ...c, scale: clamp(c.scale - 0.1, 0.38, 1.8) })); }}>
          −
        </button>
        <span className="mono" style={{ minWidth: 40, textAlign: "center", fontSize: 11 }}>
          {Math.round(cam.scale * 100)}%
        </span>
        <button className="v2-btn icon sm" title={t("common.zoomIn")} onClick={() => { setSmoothCam(false); setCam(c => ({ ...c, scale: clamp(c.scale + 0.1, 0.38, 1.8) })); }}>
          +
        </button>
      </div>

      {/* Right-Click Context Menu for Nodes / Multi-Selection / Composite */}
      {ctxMenu && ctxTargetNode && (
        <div
          className="v2-ctx-menu"
          style={{ left: ctxMenu.x, top: ctxMenu.y }}
          onPointerDown={e => e.stopPropagation()}
          onClick={e => e.stopPropagation()}
        >
          {selectedLayerNodes.length >= 2 && (
            <button
              className="v2-pop-item accent"
              onClick={() => {
                setCtxMenu(null);
                mergeSelectedIntoComposite();
              }}
            >
              <Combine size={13} />
              <span>{t("canvas.mergeCompositeCount", { count: selectedLayerNodes.length })}</span>
            </button>
          )}

          {ctxTargetNode.type === "composite" && (
            <button
              className="v2-pop-item accent"
              onClick={() => {
                setCtxMenu(null);
                splitCompositeNode(ctxTargetNode.id);
              }}
            >
              <Ungroup size={13} />
              <span>{t("canvas.splitNodes")}</span>
            </button>
          )}

          {LAYER_NODE_TYPES.has(ctxTargetNode.type) && (
            <button
              className="v2-pop-item"
              onClick={() => {
                setCtxMenu(null);
                window.dispatchEvent(
                  new CustomEvent("vfx-open-card-modal", {
                    detail: { mode: "save", presetName: ctxTargetNode.data?.name || t("canvas.customCardPreset") }
                  })
                );
              }}
            >
              <BookmarkPlus size={13} />
              <span>{t("canvas.saveAsCard")}</span>
            </button>
          )}

          {(selectedLayerNodes.length >= 2 || ctxTargetNode.type === "composite" || LAYER_NODE_TYPES.has(ctxTargetNode.type)) && (
            <div className="v2-pop-sep" />
          )}

          <button
            className="v2-pop-item"
            onClick={() => {
              setCtxMenu(null);
              void renameNodeBox(ctxTargetNode.id); // PixelPipeline: no box of the browser
            }}
          >
            <Pencil size={12} />
            <span>{t("common.rename")}</span>
          </button>

          <button
            className="v2-pop-item"
            onClick={() => {
              setCtxMenu(null);
              duplicateNode(ctxTargetNode.id);
            }}
          >
            <Copy size={12} />
            <span>{t("canvas.duplicateNode")}</span>
          </button>

          <button
            className="v2-pop-item"
            onClick={() => {
              setCtxMenu(null);
              toggleBypass(ctxTargetNode.id);
            }}
          >
            {ctxTargetNode.bypass ? <Eye size={12} /> : <EyeOff size={12} />}
            <span>{ctxTargetNode.bypass ? t("canvas.showNode") : t("canvas.hideNode")}</span>
          </button>

          <div className="v2-pop-sep" />

          <button
            className="v2-pop-item danger"
            onClick={() => {
              setCtxMenu(null);
              removeSelectedNodes();
            }}
          >
            <Trash2 size={12} />
            <span>{t("common.delete")}{selectedNodeIds.length > 1 ? t("canvas.deleteCount", { count: selectedNodeIds.length }) : ""}</span>
          </button>
        </div>
      )}

      {children}
    </div>
  );
};
