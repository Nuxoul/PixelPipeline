import React, { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeftRight, ChevronDown, Grid, Pause, Play, SlidersHorizontal, Volume2, VolumeX } from "lucide-react";
import { useTranslation } from "react-i18next";
import { clamp } from "@sdk/core/math.js";
import { normalizeStageSize } from "@sdk/core/vfx-file.js";
import { compileMc3dScene } from "@sdk/mc3d/compiler.js";
import { getHostBridge } from "@ui/bridge/index";
import i18n from "@ui/i18n";
import { useStudioStore } from "@ui/store/studio-store";
import { encodeWavBlob, playStereoBuffer, unlockAudioContext } from "@ui/utils/audio-player";
import { TransformGizmo } from "./TransformGizmo";
import { InspectorPanel } from "./InspectorPanel";
import { SpriteExportModal } from "./SpriteExportModal";

const STAGE_SIZE = 320;

const STAGE_SIZE_PRESETS: Array<{ labelKey: string; w: number; h: number }> = [
  { labelKey: "mini", w: 64, h: 64 },
  { labelKey: "standard", w: 128, h: 128 },
  { labelKey: "large", w: 256, h: 256 },
  { labelKey: "wide", w: 256, h: 128 },
  { labelKey: "tall", w: 128, h: 256 },
  { labelKey: "extraTall", w: 128, h: 384 },
  { labelKey: "extraWide", w: 384, h: 128 }
];

function downloadBlob(blob: Blob, filename: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}

async function blobToBase64(blob: Blob): Promise<string> {
  return await new Promise<string>(res => {
    const fr = new FileReader();
    fr.onload = () => res(String(fr.result || "").split(",")[1] || "");
    fr.readAsDataURL(blob);
  });
}

async function deliverExportBlob(
  blob: Blob,
  filename: string,
  studioSettings: { exportDir: string; alsoBrowserDownload: boolean },
  showToast: (msg: string) => void,
  label: string
) {
  const exportDir = (studioSettings?.exportDir || "").trim();
  const alsoDownload = studioSettings?.alsoBrowserDownload !== false;
  let savedPath = "";
  if (exportDir && getHostBridge().saveExportToDisk) {
    try {
      const base64 = await blobToBase64(blob);
      const res = await getHostBridge().saveExportToDisk!({ filename, base64, exportDir });
      savedPath = res?.savedPath || "";
    } catch (err: any) {
      console.error("[export] write to export dir failed", err);
      showToast(i18n.t("stage.toastWriteFailed"));
    }
  }
  if (!exportDir || alsoDownload) {
    downloadBlob(blob, filename);
  }
  if (savedPath) {
    showToast(i18n.t("stage.toastSavedTo", { label, path: savedPath }));
  } else {
    showToast(i18n.t("stage.toastExported", { label }));
  }
}

export const StageViewport: React.FC = () => {
  const { t } = useTranslation();
  const rightDockOpen = useStudioStore(s => s.rightDockOpen);
  const workspaceMode = useStudioStore(s => s.workspaceMode);
  const tabs = useStudioStore(s => s.tabs);
  const activePath = useStudioStore(s => s.activePath);
  const selectedNodeIds = useStudioStore(s => s.selectedNodeIds);
  const activeCompositeChildId = useStudioStore(s => s.activeCompositeChildId);
  const studioSettings = useStudioStore(s => s.studioSettings);
  const registry = useStudioStore(s => s.registry);
  const playing = useStudioStore(s => s.playing);
  const muted = useStudioStore(s => s.muted);
  const currentFrame = useStudioStore(s => s.currentFrame);
  const previewOverride = useStudioStore(s => s.previewOverride);
  const clipRuntime = useStudioStore(s => s.clipRuntime);
  const setPlaying = useStudioStore(s => s.setPlaying);
  const setMuted = useStudioStore(s => s.setMuted);
  const setCurrentFrame = useStudioStore(s => s.setCurrentFrame);
  const updateStageSetting = useStudioStore(s => s.updateStageSetting);
  const updateStageSize = useStudioStore(s => s.updateStageSize);
  const showToast = useStudioStore(s => s.showToast);

  const activeTab = tabs.find(tab => tab.path === activePath) || null;
  const file = activeTab?.file || null;
  const primaryNodeId = activeCompositeChildId || selectedNodeIds[0] || null;

  const pixelCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvas3dRef = useRef<HTMLCanvasElement | null>(null);
  const waveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const scratchCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const stage3dRef = useRef<any>(null);
  const [exportingMp4, setExportingMp4] = useState(false);
  const [stageOptsOpen, setStageOptsOpen] = useState(false);
  const [sizePopOpen, setSizePopOpen] = useState(false);
  const [spriteExportOpen, setSpriteExportOpen] = useState(false);
  const [draftW, setDraftW] = useState(128);
  const [draftH, setDraftH] = useState(128);
  const [rescaleExisting, setRescaleExisting] = useState(false);

  const stageDims = useMemo(() => normalizeStageSize(file?.stage), [file?.stage?.width, file?.stage?.height]);
  const stageW = clipRuntime.render?.width || stageDims.width;
  const stageH = clipRuntime.render?.height || stageDims.height;
  const gridStep = Number(file?.stage?.gridStep || 0);

  useEffect(() => {
    setDraftW(stageDims.width);
    setDraftH(stageDims.height);
  }, [stageDims.width, stageDims.height, activePath]);

  // Proportional centered VFX viewport rectangle inside the 320x320 transparent stage
  const vfxRect = useMemo(() => {
    const maxInner = STAGE_SIZE - 24;
    const fitScale = Math.min(maxInner / Math.max(1, stageW), maxInner / Math.max(1, stageH));
    const rw = Math.max(24, Math.round(stageW * fitScale));
    const rh = Math.max(24, Math.round(stageH * fitScale));
    return {
      x: Math.round((STAGE_SIZE - rw) * 0.5),
      y: Math.round((STAGE_SIZE - rh) * 0.5),
      w: rw,
      h: rh
    };
  }, [stageW, stageH]);

  // Demand-Driven Playback Timer (sleeps completely when paused -> 0% idle CPU!)
  useEffect(() => {
    if (!playing || !clipRuntime.render) return;
    const fps = clipRuntime.render.fps || 24;
    const N = clipRuntime.render.frameCount || 20;
    let rafId = 0;
    let lastMs = performance.now();
    let acc = 0;

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastMs) / 1000);
      lastMs = now;
      acc += dt;
      const step = 1 / fps;
      if (acc >= step) {
        acc %= step;
        const st = useStudioStore.getState();
        const nextF = (st.currentFrame + 1) % N;
        st.setCurrentFrame(nextF);
        if (nextF === 0 && st.clipRuntime.baked) {
          playStereoBuffer(st.clipRuntime.baked.wetL, st.clipRuntime.baked.wetR, st.muted);
        }
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [playing, clipRuntime.render]);

  // Paint 2D stage strictly on reactive dependency changes (no 60fps spin when idle!)
  useEffect(() => {
    if (workspaceMode !== "2d") return;
    const canvas = pixelCanvasRef.current;
    if (!canvas || !file) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const rt = clipRuntime.render;
    const rw = rt?.width || stageW;
    const rh = rt?.height || stageH;

    if (!scratchCanvasRef.current) {
      scratchCanvasRef.current = document.createElement("canvas");
    }
    const scCanvas = scratchCanvasRef.current;
    if (scCanvas.width !== rw || scCanvas.height !== rh) {
      scCanvas.width = rw;
      scCanvas.height = rh;
    }
    const scCtx = scCanvas.getContext("2d");
    if (!scCtx) return;

    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, STAGE_SIZE, STAGE_SIZE);

    // Subtle canvas output boundary + optional pixel reference grid
    if (gridStep > 0) {
      ctx.save();
      ctx.strokeStyle = "rgba(180, 200, 230, 0.14)";
      ctx.lineWidth = 1;
      for (let gx = gridStep; gx < rw; gx += gridStep) {
        const px = Math.round(vfxRect.x + (gx / rw) * vfxRect.w) + 0.5;
        ctx.beginPath();
        ctx.moveTo(px, vfxRect.y);
        ctx.lineTo(px, vfxRect.y + vfxRect.h);
        ctx.stroke();
      }
      for (let gy = gridStep; gy < rh; gy += gridStep) {
        const py = Math.round(vfxRect.y + (gy / rh) * vfxRect.h) + 0.5;
        ctx.beginPath();
        ctx.moveTo(vfxRect.x, py);
        ctx.lineTo(vfxRect.x + vfxRect.w, py);
        ctx.stroke();
      }
      // Center crosshair
      const midX = Math.round(vfxRect.x + vfxRect.w * 0.5) + 0.5;
      const midY = Math.round(vfxRect.y + vfxRect.h * 0.5) + 0.5;
      ctx.strokeStyle = "rgba(158, 255, 0, 0.28)";
      ctx.beginPath();
      ctx.moveTo(midX, vfxRect.y);
      ctx.lineTo(midX, vfxRect.y + vfxRect.h);
      ctx.moveTo(vfxRect.x, midY);
      ctx.lineTo(vfxRect.x + vfxRect.w, midY);
      ctx.stroke();
      ctx.restore();
    }

    const N = rt?.frameCount || 20;
    const f = clamp(currentFrame, 0, N - 1);
    const frameBuf = previewOverride || (rt?.frames ? rt.frames[f] : null);
    const expectedLen = rw * rh * 4;

    if (frameBuf?.back && frameBuf.back.length === expectedLen) {
      scCtx.putImageData(new ImageData(new Uint8ClampedArray(frameBuf.back), rw, rh), 0, 0);
      ctx.drawImage(scCanvas, vfxRect.x, vfxRect.y, vfxRect.w, vfxRect.h);
    }

    if (frameBuf?.front && frameBuf.front.length === expectedLen) {
      scCtx.putImageData(new ImageData(new Uint8ClampedArray(frameBuf.front), rw, rh), 0, 0);
      ctx.drawImage(scCanvas, vfxRect.x, vfxRect.y, vfxRect.w, vfxRect.h);
    }

    // Crisp dashed frame showing exact W x H logical output bounds (vital for non-square tall/wide skills!)
    ctx.save();
    ctx.strokeStyle = rw !== 128 || rh !== 128 ? "rgba(158, 255, 0, 0.48)" : "rgba(255, 255, 255, 0.14)";
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(vfxRect.x + 0.5, vfxRect.y + 0.5, vfxRect.w - 1, vfxRect.h - 1);
    ctx.restore();
  }, [workspaceMode, rightDockOpen, file, currentFrame, clipRuntime.version, clipRuntime.render, previewOverride, vfxRect, stageW, stageH, gridStep]);

  // Lazy-mount WebGL1 Stage3D strictly when workspaceMode === "3d"
  useEffect(() => {
    if (workspaceMode !== "3d" || !file || !canvas3dRef.current) return;
    let cancelled = false;

    (async () => {
      if (!stage3dRef.current) {
        const mod = await import("@sdk/mc3d/stage-3d.js");
        if (cancelled || !canvas3dRef.current) return;
        stage3dRef.current = new mod.Stage3D(canvas3dRef.current);
      }
      const s3d = stage3dRef.current;
      if (!s3d?.ok) return;
      const scene = compileMc3dScene(file, registry, clipRuntime.render || null);
      s3d.setScene(scene);
      s3d.setOptions({
        cameraMode: file.stage?.cameraMode || "third",
        mcEnv: file.stage?.mcEnv || "dusk_ruins",
        debugPass: file.stage?.debugPass || "final",
        postfxEnabled: true
      });
      s3d.render(currentFrame, currentFrame / 24, clipRuntime.render || null);
    })();

    return () => {
      cancelled = true;
    };
  }, [workspaceMode, file, registry, clipRuntime.render, clipRuntime.version, currentFrame]);

  useEffect(() => {
    if (workspaceMode === "2d") {
      stage3dRef.current = null;
    }
  }, [workspaceMode]);

  // Paint Waveform
  useEffect(() => {
    const wc = waveCanvasRef.current;
    if (!wc) return;
    const ctx = wc.getContext("2d");
    if (!ctx) return;
    const ww = wc.width;
    const wh = wc.height;
    const mid = wh * 0.5;
    ctx.clearRect(0, 0, ww, wh);
    const baked = clipRuntime.baked;
    if (!baked?.wetPeaks?.length) return;
    const peaks = baked.wetPeaks;
    const n = peaks.length;
    const bw = ww / n;
    for (let i = 0; i < n; i++) {
      const h = Math.max(1.5, peaks[i] * wh * 0.44);
      ctx.fillStyle = playing ? "#9EFF00" : "rgba(158, 255, 0, 0.52)";
      ctx.fillRect(i * bw, mid - h, Math.max(1, bw - 1), h * 2);
    }
    const fps = clipRuntime.render?.fps || 24;
    const prog = ((currentFrame + 0.5) / fps) / Math.max(0.01, baked.durationSec);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(clamp(prog, 0, 1) * ww, 0, 1.5, wh);
  }, [clipRuntime.baked, clipRuntime.render, currentFrame, playing]);

  const handleOpenSpriteExport = () => {
    if (!file || !clipRuntime.render) return;
    setSpriteExportOpen(true);
  };

  const handleExportWav = () => {
    if (!file || !clipRuntime.baked) return;
    const blob = encodeWavBlob(clipRuntime.baked.wetL, clipRuntime.baked.wetR);
    const fname = `${(file.name || "vfx").replace(/[\\/:*?"<>|\s]+/g, "_")}.wav`;
    deliverExportBlob(blob, fname, studioSettings, showToast, t("stage.labelWav"));
  };

  const handleExportMp4 = async () => {
    const rt = clipRuntime.render;
    if (!file || !rt || exportingMp4) return;
    setExportingMp4(true);
    try {
      const { width: W, height: H, frameCount: N, fps, frames } = rt;
      const sc = document.createElement("canvas");
      sc.width = W;
      sc.height = H;
      const sctx = sc.getContext("2d")!;
      const pngFrames: string[] = [];
      for (let f = 0; f < N; f++) {
        const out = new Uint8ClampedArray(W * H * 4);
        out.set(frames[f].back);
        const src = frames[f].front;
        for (let i = 0; i < out.length; i += 4) {
          const sa = src[i + 3] / 255;
          if (sa <= 0) continue;
          const da = out[i + 3] / 255;
          const oa = sa + da * (1 - sa);
          if (oa <= 0) continue;
          out[i] = (src[i] * sa + out[i] * da * (1 - sa)) / oa;
          out[i + 1] = (src[i + 1] * sa + out[i + 1] * da * (1 - sa)) / oa;
          out[i + 2] = (src[i + 2] * sa + out[i + 2] * da * (1 - sa)) / oa;
          out[i + 3] = oa * 255;
        }
        sctx.putImageData(new ImageData(out, W, H), 0, 0);
        pngFrames.push(sc.toDataURL("image/png"));
      }
      let wavBase64 = "";
      if (clipRuntime.baked?.wetL?.length) {
        const blob = encodeWavBlob(clipRuntime.baked.wetL, clipRuntime.baked.wetR);
        wavBase64 = await new Promise<string>(res => {
          const fr = new FileReader();
          fr.onload = () => res(String(fr.result || "").split(",")[1] || "");
          fr.readAsDataURL(blob);
        });
      }
      const maxOutSide = 1024;
      const mp4Scale = maxOutSide / Math.max(W, H);
      const outWidth = Math.max(128, Math.round((W * mp4Scale) / 2) * 2);
      const outHeight = Math.max(128, Math.round((H * mp4Scale) / 2) * 2);
      const { blob, alphaFallback } = await getHostBridge().exportMp4({
        fps,
        frames: pngFrames,
        wavBase64,
        transparent: true,
        outSize: maxOutSide,
        outWidth,
        outHeight
      });
      const base = (file.name || "vfx").replace(/[\\/:*?"<>|\s]+/g, "_");
      const fname = alphaFallback ? `${base}_${outWidth}x${outHeight}.mp4` : `${base}_${outWidth}x${outHeight}_alpha.mp4`;
      await deliverExportBlob(blob, fname, studioSettings, showToast, t("stage.labelMp4", { width: outWidth, height: outHeight, frames: N }));
    } catch (err: any) {
      console.error("[export] mp4 failed", err);
      showToast(t("stage.toastMp4Failed"));
    } finally {
      setExportingMp4(false);
    }
  };

  // Listen to unified top-bar Export menu events
  useEffect(() => {
    const onTriggerExport = async (e: Event) => {
      const fmt = (e as CustomEvent).detail?.format;
      if (fmt === "png") handleOpenSpriteExport();
      else if (fmt === "wav") handleExportWav();
      else if (fmt === "mp4") handleExportMp4();
      else if (fmt === "mc3d" && file) {
        try {
          const res = await getHostBridge().exportMc3d(file, {
            namespace: "pixvfx",
            outSubdir: studioSettings.exportDir || undefined
          });
          showToast(t("stage.toastMc3dExported", { dir: res.relOutDir }));
        } catch (err: any) {
          console.error("[export] mc3d failed", err);
          showToast(t("stage.toastMc3dFailed"));
        }
      }
    };
    window.addEventListener("vfx-trigger-export", onTriggerExport);
    return () => window.removeEventListener("vfx-trigger-export", onTriggerExport);
  }, [file, clipRuntime.render, clipRuntime.baked, exportingMp4, studioSettings]);

  if (!rightDockOpen) return <aside className="v2-right" />;

  const frameTotal = clipRuntime.render?.frameCount || file?.playback?.frames || 20;

  return (
    <aside className="v2-right">
      <div className="v2-stage-section">
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", position: "relative" }}>
          <span style={{ fontWeight: 600, fontSize: 12 }}>
            {workspaceMode === "3d" ? t("stage.title3d") : t("stage.title2d")}
          </span>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            {workspaceMode === "2d" && file && (
              <button
                type="button"
                className={`v2-stage-size-btn mono ${sizePopOpen || stageDims.width !== 128 || stageDims.height !== 128 ? "active" : ""}`}
                title={t("stage.sizeBtnHint")}
                onClick={() => setSizePopOpen(o => !o)}
              >
                <span>{stageDims.width}×{stageDims.height}</span>
                <ChevronDown size={10} />
              </button>
            )}
            <span className="mono" style={{ fontSize: 10.5, color: "var(--accent-lime)" }}>
              {t("stage.frameCounter", { current: String(currentFrame + 1).padStart(2, "0"), total: frameTotal })}
            </span>
            {workspaceMode === "3d" && (
              <button
                className={`v2-btn icon sm ${stageOptsOpen ? "active" : ""}`}
                title={t("stage.cameraSettingsHint")}
                onClick={() => setStageOptsOpen(o => !o)}
              >
                <SlidersHorizontal size={12} />
              </button>
            )}
          </div>

          {workspaceMode === "2d" && sizePopOpen && file && (
            <div className="v2-pop-menu v2-stage-size-pop">
              <div className="v2-stage-size-head">
                <span>{t("stage.sizeTitle")}</span>
                <span className="mono" style={{ fontSize: 10, color: "var(--text-3)" }}>32..512px</span>
              </div>
              <div className="v2-stage-size-inputs">
                <label>
                  <span>{t("stage.width")}</span>
                  <input
                    type="number"
                    className="v2-input sm mono"
                    min={32}
                    max={512}
                    step={2}
                    value={draftW}
                    onChange={e => setDraftW(Number(e.target.value))}
                  />
                </label>
                <button
                  type="button"
                  className="v2-btn icon sm"
                  title={t("stage.swapHint")}
                  onClick={() => {
                    const prevW = draftW;
                    setDraftW(draftH);
                    setDraftH(prevW);
                  }}
                >
                  <ArrowLeftRight size={11} />
                </button>
                <label>
                  <span>{t("stage.height")}</span>
                  <input
                    type="number"
                    className="v2-input sm mono"
                    min={32}
                    max={512}
                    step={2}
                    value={draftH}
                    onChange={e => setDraftH(Number(e.target.value))}
                  />
                </label>
                <button
                  type="button"
                  className="v2-btn sm lime"
                  onClick={() => {
                    updateStageSize(draftW, draftH, { rescaleNodes: rescaleExisting });
                    setSizePopOpen(false);
                  }}
                >
                  {t("common.apply")}
                </button>
              </div>
              <div className="v2-stage-size-presets">
                {STAGE_SIZE_PRESETS.map(p => (
                  <button
                    key={p.labelKey}
                    type="button"
                    className={`v2-export-chip ${stageDims.width === p.w && stageDims.height === p.h ? "active" : ""}`}
                    onClick={() => {
                      setDraftW(p.w);
                      setDraftH(p.h);
                      updateStageSize(p.w, p.h, { rescaleNodes: rescaleExisting });
                      setSizePopOpen(false);
                    }}
                  >
                    {t(`stage.presets.${p.labelKey}`, { w: p.w, h: p.h })}
                  </button>
                ))}
              </div>
              <label className="v2-export-check">
                <input
                  type="checkbox"
                  checked={rescaleExisting}
                  onChange={e => setRescaleExisting(e.target.checked)}
                />
                <span>{t("stage.rescaleHint")}</span>
              </label>
              <div className="v2-stage-grid-row">
                <Grid size={11} color="var(--text-3)" />
                <span>{t("stage.gridLabel")}</span>
                <div className="v2-export-mini-tabs" style={{ marginLeft: "auto" }}>
                  {[
                    { label: t("common.off"), val: 0 },
                    { label: "16px", val: 16 },
                    { label: "32px", val: 32 }
                  ].map(g => (
                    <button
                      key={g.val}
                      type="button"
                      className={gridStep === g.val ? "active" : ""}
                      onClick={() => updateStageSetting({ gridStep: g.val })}
                    >
                      {g.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {workspaceMode === "3d" && stageOptsOpen && (
            <div className="v2-pop-menu" style={{ right: 0, top: "calc(100% + 6px)", width: 210, padding: 10, gap: 8 }}>
              <div className="v2-field">
                <label>{t("stage.cameraLabel")}</label>
                <select
                  className="v2-select"
                  value={file?.stage?.cameraMode || "third"}
                  onChange={e => updateStageSetting({ cameraMode: e.target.value })}
                >
                  <option value="third">{t("stage.cameraThird")}</option>
                  <option value="first">{t("stage.cameraFirst")}</option>
                  <option value="top">{t("stage.cameraTop")}</option>
                  <option value="free">{t("stage.cameraFree")}</option>
                </select>
              </div>
            </div>
          )}
        </div>

        <div className={`v2-stage-box ${workspaceMode === "2d" ? "transparent-2d" : ""}`}>
          {workspaceMode === "2d" ? (
            <>
              <canvas key="stage-2d-canvas" ref={pixelCanvasRef} className="v2-stage-canvas" width={STAGE_SIZE} height={STAGE_SIZE} />
              <TransformGizmo
                selectedNodeId={primaryNodeId}
                bounds={primaryNodeId ? clipRuntime.layerBoundsById[primaryNodeId] || null : null}
                vfxRect={vfxRect}
                stagePx={STAGE_SIZE}
                stageW={stageW}
                stageH={stageH}
              />
            </>
          ) : (
            <canvas key="stage-3d-canvas" ref={canvas3dRef} className="v2-stage-canvas" width={384} height={384} />
          )}
        </div>

        {/* Clean Transport & Waveform */}
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <button
            className={`v2-btn sm ${playing ? "lime" : ""}`}
            onClick={() => {
              unlockAudioContext();
              const next = !playing;
              setPlaying(next);
              if (next && clipRuntime.baked) {
                playStereoBuffer(clipRuntime.baked.wetL, clipRuntime.baked.wetR, muted);
              }
            }}
          >
            {playing ? <Pause size={12} /> : <Play size={12} />}
            <span>{playing ? t("common.pause") : t("common.play")}</span>
          </button>

          <canvas
            ref={waveCanvasRef}
            width={180}
            height={24}
            style={{ flex: 1, height: 24, background: "var(--bg-input)", borderRadius: 4, border: "1px solid var(--border-subtle)", cursor: "pointer" }}
            title={t("stage.waveformHint")}
            onClick={() => {
              if (clipRuntime.baked) playStereoBuffer(clipRuntime.baked.wetL, clipRuntime.baked.wetR, false);
            }}
          />

          <button
            className={`v2-btn icon sm ${!muted ? "active" : ""}`}
            title={
              clipRuntime.baked?.sfxCheck
                ? `${muted ? t("stage.unmute") : t("stage.mute")} · ${t("stage.audioQuality", { score: clipRuntime.baked.sfxCheck.score, grade: clipRuntime.baked.sfxCheck.grade })}`
                : (muted ? t("stage.unmute") : t("stage.mute"))
            }
            onClick={() => setMuted(!muted)}
          >
            {muted ? <VolumeX size={12} /> : <Volume2 size={12} />}
          </button>
        </div>
      </div>

      {/* Dedicated Context Inspector */}
      <InspectorPanel />

      {/* Professional PNG Spritesheet Export Studio */}
      <SpriteExportModal
        open={spriteExportOpen}
        fileName={file?.name || "vfx"}
        renderClip={clipRuntime.render || null}
        initialFrame={currentFrame}
        onClose={() => setSpriteExportOpen(false)}
        onExportBlob={(blob, filename, label) => deliverExportBlob(blob, filename, studioSettings, showToast, label)}
      />
    </aside>
  );
};
