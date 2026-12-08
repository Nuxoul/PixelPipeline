/**
 * Right-Side Game Preview Panel (2D Pixel VFX).
 * PixelPipeline: the 3D Minecraft preview stage was removed.
 */
import { clamp } from "../sdk/core/math.js";
import { ANCHOR_LABELS } from "../sdk/core/categories.js";
import { STAGE_SCENES, drawStageBackdrop } from "../sdk/stage/scenes.js";
import { drawTrainingDummy } from "../sdk/character/dummy.js";
import { drawRefFigure, loadRefSettings, mountRefControls } from "./pp/ref-figure.js"; // PixelPipeline: reference character
import { drawRigStage } from "./pp/rig-stage.js"; // PixelPipeline: the skeleton editor's character playing its action

export class StagePanel {
  constructor(opts) {
    this.el = opts.el;
    this.cb = opts.cb;

    this.pixelCanvas = this.el.querySelector("#sp-pixel-canvas");
    this.pixelCtx = this.pixelCanvas.getContext("2d");
    this.waveCanvas = this.el.querySelector("#sp-wave-canvas");
    this.waveCtx = this.waveCanvas.getContext("2d");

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

    this._initControls();
    // PixelPipeline: reference character (preview only) — on by default, height + show/hide kept in localStorage
    this.ref = loadRefSettings();
    const sec = this.zoomSel?.closest(".sp-sec");
    if (sec) mountRefControls(sec, this.zoomSel.closest(".sp-row"), next => { this.ref = next; });
  }

  _initControls() {
    this.sceneSel.innerHTML = STAGE_SCENES.map(s => `<option value="${s.id}">${s.name}</option>`).join("");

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
    this.el.querySelector("#sp-btn-png").addEventListener("click", () => this.cb.onExportPng());
    this.el.querySelector("#sp-btn-wav").addEventListener("click", () => this.cb.onExportWav());
    this.el.querySelector("#sp-btn-mp4")?.addEventListener("click", () => this.cb.onExportMp4?.());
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

  // PixelPipeline: opts.overlay === false leaves out the reference character (preview-only overlay)
  renderFrameToCanvas(ctx, cw, ch, frameIndex, nowSec = 0, opts = {}) {
    const store = this.cb.getStore();
    const rt = this.cb.getFileRuntime();
    if (!store || !rt?.render) return false;
    const f = store.file;
    if (opts.overlay !== false && drawRigStage(ctx, cw, ch, { file: f, rt, nowSec })) return true; // PixelPipeline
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

    // PixelPipeline: reference character at the effect's own pixel scale (zoom), replaces the dummy when shown
    const ref = opts.overlay === false ? null : (this.ref?.show ? this.ref : null);
    const ex = fx => vfxDrawX + fx * W * zoom;
    const ey = fy => (ch - H * zoom) * 0.5 + fy * H * zoom;   // un-shifted: ground effects are drawn lower, the hero is not
    const hitFx = trig => {
      const dt = curF - trig;
      return { flash: dt >= 0 && dt <= 2, recoil: dt >= 0 && dt < 10 ? Math.round(Math.sin((dt / 10) * Math.PI) * 3) : 0 };
    };

    const backPixels = rt.render.frames[curF].back;
    if (backPixels) {
      this._vfxScratchCtx.putImageData(new ImageData(backPixels, W, H), 0, 0);
      ctx.drawImage(this._vfxScratch, Math.round(vfxDrawX), Math.round(vfxDrawY), Math.round(W * zoom), Math.round(H * zoom));
    }

    if (ref) {
      // caster / weapon effects: the hero swings / casts at 42% across; target-type effects: the hero is the target
      if (isProjectile) {
        drawRefFigure(ctx, ex(0.015), ey(0.825), zoom, ref.height, { facing: 1, label: true });
        drawRefFigure(ctx, ex(0.825), ey(0.825), zoom, ref.height, { facing: -1, ...hitFx(hitTrigger) });
      } else if (anchor === "target" || anchor === "ground") {
        drawRefFigure(ctx, ex(0.5), ey(0.825), zoom, ref.height, { facing: 1, label: true, ...hitFx(triggerFrame) });
      } else if (anchor === "body") {
        drawRefFigure(ctx, ex(0.5), ey(0.825), zoom, ref.height, { facing: 1, label: true });
      } else {
        drawRefFigure(ctx, ex(0.42), ey(0.82), zoom, ref.height, { facing: 1, label: true });
      }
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
      if (!ref) drawTrainingDummy(ctx, logicalW * 0.76, logicalH * 0.76, curF, hitTrigger);
      ctx.restore();
    } else if (ref) {
      // PixelPipeline: the reference character stands in for the dummy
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
    const N = rt?.render?.frameCount || 20;
    const fps = rt?.render?.fps || 24;
    const curF = rt?.render
      ? clamp(rt.frame, 0, N - 1)
      : (this.cb.isPlaying() ? Math.floor((nowSec * fps) % N) : 0);

    if (rt?.render) {
      this.renderFrameToCanvas(this.pixelCtx, this.pixelCanvas.width, this.pixelCanvas.height, curF, nowSec);
    }

    if (rt?.baked) {
      const prog = ((curF + 0.5) / fps) / Math.max(0.01, rt.baked.durationSec);
      this._paintWave(rt.baked.wetPeaks, prog, this.cb.isPlaying());
    }
    this.frameReadoutEl.textContent = `帧 ${String(curF + 1).padStart(2, "0")} / ${N} · ${fps} fps`;
  }
}
