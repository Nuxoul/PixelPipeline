/**
 * Right-Side Game Preview Panel (2D Pixel VFX + 3D MC WebGL1 Toggle).
 * Defaults to native 2D Pixel VFX preview for standard pixel projects,
 * and auto-enables real-time 3D Minecraft Voxel Stage + 5-Pass Post-Process
 * for `mc3d` templates or whenever the user toggles to `3D MC`.
 */
import { clamp } from "../sdk/core/math.js";
import { ANCHOR_LABELS } from "../sdk/core/categories.js";
import { STAGE_SCENES, drawStageBackdrop } from "../sdk/stage/scenes.js";
import { drawTrainingDummy } from "../sdk/character/dummy.js";
import { compileMc3dScene } from "../sdk/mc3d/compiler.js";
import { Stage3D } from "./stage-3d.js";

export class StagePanel {
  constructor(opts) {
    this.el = opts.el;
    this.cb = opts.cb;

    this.canvas3d = this.el.querySelector("#sp-3d-canvas");
    this.pixelCanvas = this.el.querySelector("#sp-pixel-canvas");
    this.pixelCtx = this.pixelCanvas.getContext("2d");
    this.waveCanvas = this.el.querySelector("#sp-wave-canvas");
    this.waveCtx = this.waveCanvas.getContext("2d");

    this.viewBtn3d = this.el.querySelector("#sp-view-3d");
    this.viewBtn2d = this.el.querySelector("#sp-view-2d");
    this.hint3dEl = this.el.querySelector("#sp-3d-hint");
    this.rows3d = [...this.el.querySelectorAll(".sp-3d-only")];
    this.rows2d = [...this.el.querySelectorAll(".sp-2d-only")];

    this.camSel3d = this.el.querySelector("#sp-3d-cam");
    this.envSel3d = this.el.querySelector("#sp-3d-env");
    this.passSel3d = this.el.querySelector("#sp-3d-pass");
    this.postChk3d = this.el.querySelector("#sp-3d-postfx");

    this.metaAnchorEl = this.el.querySelector("#sp-meta-anchor");
    this.anchorSel = this.el.querySelector("#sp-anchor");
    this.sceneSel = this.el.querySelector("#sp-scene");
    this.zoomSel = this.el.querySelector("#sp-zoom");
    this.triggerInp = this.el.querySelector("#sp-trigger");
    this.triggerValEl = this.el.querySelector("#sp-trigger-val");
    this.playBtn = this.el.querySelector("#sp-btn-play");
    this.muteBtn = this.el.querySelector("#sp-btn-mute");
    this.frameReadoutEl = this.el.querySelector("#sp-frame-readout");

    this._vfxScratch = document.createElement("canvas");
    this._vfxScratch.width = 128;
    this._vfxScratch.height = 128;
    this._vfxScratchCtx = this._vfxScratch.getContext("2d");

    this.viewMode = "2d";
    this.mc3dScene = null;
    this.stage3d = null;
    this._lastRegistry = null;

    this._initControls();
    this._applyViewMode("2d", false);
  }

  _ensureStage3d() {
    if (!this.stage3d && this.canvas3d) {
      this.stage3d = new Stage3D(this.canvas3d);
      if (this.mc3dScene) this.stage3d.setScene(this.mc3dScene);
    }
    return this.stage3d;
  }

  _applyViewMode(mode, persist = true) {
    let target = mode === "3d" ? "3d" : "2d";
    if (target === "3d") {
      const s3d = this._ensureStage3d();
      if (!s3d || !s3d.ok) {
        target = "2d";
        if (persist) {
          this.cb.onToast?.("当前浏览器不支持 WebGL1，已自动切换回 2D 像素预览");
        }
      } else {
        if (!this.mc3dScene && this._lastRegistry) {
          this.refreshMc3dScene(this._lastRegistry, this.cb.getFileRuntime()?.render || null);
        }
        s3d.setOptions({
          cameraMode: this.camSel3d?.value || "third",
          mcEnv: this.envSel3d?.value || "dusk_ruins",
          debugPass: this.passSel3d?.value || "final",
          postfxEnabled: this.postChk3d ? Boolean(this.postChk3d.checked) : true
        });
      }
    }
    this.viewMode = target;
    const is3d = this.viewMode === "3d";
    this.viewBtn3d?.classList.toggle("active", is3d);
    this.viewBtn2d?.classList.toggle("active", !is3d);
    this.canvas3d?.classList.toggle("hidden", !is3d);
    this.pixelCanvas?.classList.toggle("hidden", is3d);
    this.hint3dEl?.classList.toggle("hidden", !is3d);
    for (const r of this.rows3d) r.classList.toggle("hidden", !is3d);
    for (const r of this.rows2d) r.classList.toggle("hidden", is3d);
    if (persist) {
      const store = this.cb.getStore();
      if (store) store.updateStage({ viewMode: this.viewMode });
    }
  }

  _initControls() {
    this.sceneSel.innerHTML = STAGE_SCENES.map(s => `<option value="${s.id}">${s.name}</option>`).join("");

    this.viewBtn3d?.addEventListener("click", () => this._applyViewMode("3d", true));
    this.viewBtn2d?.addEventListener("click", () => this._applyViewMode("2d", true));

    this.camSel3d?.addEventListener("change", () => {
      const v = this.camSel3d.value;
      this.stage3d?.setOptions({ cameraMode: v });
      const store = this.cb.getStore();
      if (store) store.updateStage({ cameraMode: v });
    });
    this.envSel3d?.addEventListener("change", () => {
      const v = this.envSel3d.value;
      this.stage3d?.setOptions({ mcEnv: v });
      const store = this.cb.getStore();
      if (store) store.updateStage({ mcEnv: v });
    });
    this.passSel3d?.addEventListener("change", () => {
      const v = this.passSel3d.value;
      this.stage3d?.setOptions({ debugPass: v });
      const store = this.cb.getStore();
      if (store) store.updateStage({ debugPass: v });
    });
    this.postChk3d?.addEventListener("change", () => {
      this.stage3d?.setOptions({ postfxEnabled: Boolean(this.postChk3d.checked) });
    });

    this.anchorSel?.addEventListener("change", () => {
      const store = this.cb.getStore();
      if (!store) return;
      store.pushHistory();
      store.file.anchor = { ...(store.file.anchor || {}), type: this.anchorSel.value };
      store.emit("stage");
      this.syncMeta();
    });
    this.sceneSel.addEventListener("change", () => {
      const store = this.cb.getStore();
      if (store) store.updateStage({ scene: this.sceneSel.value });
    });
    this.zoomSel.addEventListener("change", () => {
      const store = this.cb.getStore();
      if (store) store.updateStage({ zoom: parseInt(this.zoomSel.value, 10) || 2 });
    });
    this.triggerInp.addEventListener("input", () => {
      const v = parseInt(this.triggerInp.value, 10) || 0;
      this.triggerValEl.textContent = `第 ${v} 帧`;
      const store = this.cb.getStore();
      if (store) store.updateStage({ triggerFrame: v });
    });
    this.playBtn.addEventListener("click", () => {
      this.cb.onTogglePlay();
      this.syncMeta();
    });
    this.muteBtn.addEventListener("click", () => {
      this.cb.onToggleMute();
      this.syncMeta();
    });
    this.waveCanvas.addEventListener("click", () => this.cb.onPlayAudio());
    this.el.querySelector("#sp-btn-mc3d")?.addEventListener("click", () => this.cb.onExportMc3d?.());
    this.el.querySelector("#sp-btn-png").addEventListener("click", () => this.cb.onExportPng());
    this.el.querySelector("#sp-btn-wav").addEventListener("click", () => this.cb.onExportWav());
    this.el.querySelector("#sp-btn-mp4")?.addEventListener("click", () => this.cb.onExportMp4?.());
  }

  refreshMc3dScene(registry, renderRes = null) {
    const store = this.cb.getStore();
    if (!store || !registry) return;
    this._lastRegistry = registry;
    const shouldCompile = this.viewMode === "3d" || store.file?.pipeline === "mc3d" || store.file?.stage?.viewMode === "3d";
    if (!shouldCompile) {
      this.mc3dScene = null;
      return;
    }
    this.mc3dScene = compileMc3dScene(store.file, registry, renderRes);
    this.stage3d?.setScene(this.mc3dScene);
  }

  syncMeta() {
    const store = this.cb.getStore();
    this.playBtn.textContent = this.cb.isPlaying() ? "暂停" : "播放";
    this.muteBtn.textContent = this.cb.isMuted() ? "已静音" : "音效开";
    this.muteBtn.classList.toggle("active", !this.cb.isMuted());

    if (!store) return;
    const f = store.file;
    const anchor = f.anchor?.type || "weapon";
    const normalizedAnchor = ["weapon", "target", "ground", "caster_to_target", "body"].includes(anchor) ? anchor : "weapon";

    if (this.metaAnchorEl) this.metaAnchorEl.textContent = ANCHOR_LABELS[normalizedAnchor] || "纯特效";
    if (this.anchorSel) this.anchorSel.value = normalizedAnchor;
    this.sceneSel.value = f.stage?.scene || "cathedral";
    this.zoomSel.value = String(f.stage?.zoom || 2);
    const tf = f.stage?.triggerFrame ?? 6;
    this.triggerInp.value = String(tf);
    this.triggerValEl.textContent = `第 ${tf} 帧`;

    const desiredView = f.stage?.viewMode || (f.pipeline === "mc3d" ? "3d" : "2d");
    this._applyViewMode(desiredView, false);

    const camMode = f.stage?.cameraMode || this.camSel3d?.value || "third";
    const mcEnv = f.stage?.mcEnv || this.envSel3d?.value || "dusk_ruins";
    const debugPass = f.stage?.debugPass || this.passSel3d?.value || "final";
    if (this.camSel3d) this.camSel3d.value = camMode;
    if (this.envSel3d) this.envSel3d.value = mcEnv;
    if (this.passSel3d) this.passSel3d.value = debugPass;
    this.stage3d?.setOptions({
      cameraMode: camMode,
      mcEnv,
      debugPass,
      postfxEnabled: this.postChk3d ? Boolean(this.postChk3d.checked) : true
    });
  }

  _paintWave(peaks, progress, active) {
    const ctx = this.waveCtx;
    const ww = this.waveCanvas.width, wh = this.waveCanvas.height, mid = wh * 0.5;
    ctx.clearRect(0, 0, ww, wh);
    if (!peaks || !peaks.length) return;
    const n = peaks.length, bw = ww / n;
    for (let i = 0; i < n; i++) {
      const h = Math.max(1.5, peaks[i] * wh * 0.44);
      ctx.fillStyle = active ? "rgba(134, 211, 178, 0.88)" : "rgba(94, 158, 255, 0.54)";
      ctx.fillRect(i * bw, mid - h, Math.max(1, bw - 1), h * 2);
    }
    ctx.fillStyle = "#eceef2";
    ctx.fillRect(clamp(progress, 0, 1) * ww, 0, 1.5, wh);
  }

  renderFrameToCanvas(ctx, cw, ch, frameIndex, nowSec = 0) {
    const store = this.cb.getStore();
    const rt = this.cb.getFileRuntime();
    if (!store || !rt?.render) return false;
    const f = store.file;
    const { width: W, height: H, frameCount: N } = rt.render;
    const curF = clamp(frameIndex, 0, N - 1);
    const anchor = f.anchor?.type || "weapon";
    const sceneId = f.stage?.scene || "cathedral";
    const triggerFrame = f.stage?.triggerFrame ?? 6;
    const baseZoom = clamp(f.stage?.zoom ?? 2, 1, 3);
    const zoom = baseZoom * (cw / 320);

    ctx.imageSmoothingEnabled = false;
    let shakeX = 0, shakeY = 0;
    if (anchor === "ground" && curF >= triggerFrame && curF < triggerFrame + 6) {
      const decay = 1 - (curF - triggerFrame) / 6;
      shakeX = Math.round(Math.sin(curF * 27.3) * 4 * decay * (cw / 320));
      shakeY = Math.round(Math.cos(curF * 31.7) * 3 * decay * (ch / 320));
    }

    ctx.save();
    ctx.translate(shakeX, shakeY);
    const logicalW = 160, logicalH = 160;
    ctx.save();
    ctx.scale(cw / logicalW, ch / logicalH);
    drawStageBackdrop(ctx, logicalW, logicalH, sceneId, nowSec);
    ctx.restore();

    let vfxDrawX = (cw - W * zoom) * 0.5;
    let vfxDrawY = (ch - H * zoom) * 0.5;
    if (anchor === "ground") vfxDrawY += 22 * (ch / 320);

    const isProjectile = anchor === "caster_to_target";
    let hitTrigger = triggerFrame;
    if (isProjectile && Array.isArray(rt.render.telemetry)) {
      const hitPt = rt.render.telemetry.find(t => (t.impact || 0) >= 0.7);
      if (hitPt) hitTrigger = hitPt.frame;
    }

    const backPixels = rt.render.frames[curF].back;
    if (backPixels) {
      this._vfxScratchCtx.putImageData(new ImageData(backPixels, W, H), 0, 0);
      ctx.drawImage(this._vfxScratch, Math.round(vfxDrawX), Math.round(vfxDrawY), Math.round(W * zoom), Math.round(H * zoom));
    }

    if (isProjectile) {
      ctx.save();
      ctx.scale(cw / logicalW, ch / logicalH);
      const mx = 22, my = 80;
      ctx.strokeStyle = "rgba(255,255,255,0.22)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(mx, my, 5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = "rgba(255,255,255,0.38)";
      ctx.fillRect(mx - 1, my - 1, 2, 2);
      drawTrainingDummy(ctx, logicalW * 0.76, logicalH * 0.76, curF, hitTrigger);
      ctx.restore();
    } else if (anchor === "body") {
      ctx.save();
      ctx.scale(cw / logicalW, ch / logicalH);
      drawTrainingDummy(ctx, logicalW * 0.5, logicalH * 0.76, curF, -999);
      ctx.restore();
    } else if (anchor === "target" || anchor === "ground") {
      ctx.save();
      ctx.scale(cw / logicalW, ch / logicalH);
      drawTrainingDummy(ctx, logicalW * 0.5, logicalH * 0.76, curF, triggerFrame);
      ctx.restore();
    }

    const frontPixels = rt.render.frames[curF].front;
    if (frontPixels) {
      this._vfxScratchCtx.putImageData(new ImageData(frontPixels, W, H), 0, 0);
      ctx.drawImage(this._vfxScratch, Math.round(vfxDrawX), Math.round(vfxDrawY), Math.round(W * zoom), Math.round(H * zoom));
    }
    ctx.restore();
    return true;
  }

  tick(dt, nowSec) {
    const store = this.cb.getStore();
    if (!store) return;

    const rt = this.cb.getFileRuntime();
    const N = rt?.render?.frameCount || this.mc3dScene?.frameCount || 20;
    const fps = rt?.render?.fps || this.mc3dScene?.fps || 24;
    const curF = rt?.render
      ? clamp(rt.frame, 0, N - 1)
      : (this.cb.isPlaying() ? Math.floor((nowSec * fps) % N) : 0);

    if (this.viewMode === "3d" && this.stage3d) {
      this.stage3d.render(curF, nowSec, rt?.render || null);
    } else if (rt?.render) {
      this.renderFrameToCanvas(this.pixelCtx, this.pixelCanvas.width, this.pixelCanvas.height, curF, nowSec);
    }

    if (rt?.baked) {
      const prog = ((curF + 0.5) / fps) / Math.max(0.01, rt.baked.durationSec);
      this._paintWave(rt.baked.wetPeaks, prog, this.cb.isPlaying());
    }
    this.frameReadoutEl.textContent = `帧 ${String(curF + 1).padStart(2, "0")} / ${N} · ${fps} fps`;
  }
}
