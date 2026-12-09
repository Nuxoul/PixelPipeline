/**
 * Dual-Track `earshot` Pro Bridge + Zero-Dep Inverse Sample Fitter.
 * - Detects optional local `earshot` CLI when installed on user machine.
 * - Falls back cleanly to zero-dep JS inverse envelope & spectral centroid analyzer
 *   so users can fit a procedural `vfx-audio-recipe/1` from any reference WAV or audit mixes.
 */
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { findCommandPath } from "../sdk/cli/doctor.mjs";
import { auditRenderedAudio } from "../sdk/audio/sfx-critic.js";
import { PHYSICAL_RECIPES, previewSingleRecipeWav } from "../sdk/audio/recipe-forge.js";
import { SR } from "../sdk/audio/dsp_core.js";

let cachedEarshotCaps = null;

export function detectEarshotCapabilities(forceRefresh = false) {
  if (cachedEarshotCaps && !forceRefresh) return cachedEarshotCaps;
  // PixelPipeline: no program is started that merely has the right name somewhere on the path. Who has earshot and wants it: PP_EARSHOT=1
  const binPath = process.env.PP_EARSHOT === "1" ? findCommandPath("earshot") : null;
  cachedEarshotCaps = {
    nativeForge: true,
    earshotCli: Boolean(binPath),
    earshotBin: binPath || null,
    earshotVersion: binPath ? "installed" : null
  };
  return cachedEarshotCaps;
}

/**
 * Decode standard PCM 16-bit WAV buffer into stereo Float32Array samples.
 */
export function decodePcmWavBase64(wavBase64) {
  const b64 = String(wavBase64 || "").replace(/^data:audio\/[^;]+;base64,/, "");
  const buf = Buffer.from(b64, "base64");
  if (buf.length < 44 || buf.toString("ascii", 0, 4) !== "RIFF") {
    throw new Error("无效的 PCM WAV 音频数据");
  }
  const channels = buf.readUInt16LE(22) || 1;
  const sampleRate = buf.readUInt32LE(24) || SR;
  const bitsPerSample = buf.readUInt16LE(34) || 16;

  // Locate `data` chunk
  let offset = 12;
  let dataStart = 44;
  let dataLen = Math.max(0, buf.length - 44);
  while (offset + 8 <= buf.length) {
    const id = buf.toString("ascii", offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    if (id === "data") {
      dataStart = offset + 8;
      dataLen = Math.min(size, buf.length - dataStart);
      break;
    }
    offset += 8 + size + (size % 2);
  }

  const bytesPerSample = Math.max(1, bitsPerSample >> 3);
  const frames = Math.floor(dataLen / (channels * bytesPerSample));
  const L = new Float32Array(frames);
  const R = new Float32Array(frames);

  for (let i = 0; i < frames; i++) {
    const base = dataStart + i * channels * bytesPerSample;
    const readSample = chIdx => {
      const p = base + chIdx * bytesPerSample;
      if (p + bytesPerSample > buf.length) return 0;
      if (bitsPerSample === 16) return buf.readInt16LE(p) / 32768;
      if (bitsPerSample === 8) return (buf.readUInt8(p) - 128) / 128;
      return 0;
    };
    const sl = readSample(0);
    const srVal = channels >= 2 ? readSample(1) : sl;
    L[i] = sl;
    R[i] = srVal;
  }

  return { L, R, sampleRate, channels };
}

/**
 * Inverse-fit a calibrated `vfx-audio-recipe/1` from a reference audio sample (WAV base64)
 * using external `earshot` CLI when available or zero-dep JS transient/centroid analyzer.
 */
export async function fitAudioSampleToRecipe({
  wavBase64 = "",
  materialHint = "impact",
  recipeIdHint = "",
  durationSec = 1.0
} = {}) {
  const caps = detectEarshotCapabilities();

  // If external `earshot` CLI is available and WAV input supplied, offer optional CLI bridge
  if (caps.earshotCli && wavBase64) {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "vfx_earshot_"));
    try {
      const inWav = path.join(tmpDir, "ref.wav");
      const outJson = path.join(tmpDir, "fit.json");
      const rawBuf = Buffer.from(String(wavBase64).replace(/^data:audio\/[^;]+;base64,/, ""), "base64");
      fs.writeFileSync(inWav, rawBuf);
      const cliRes = await new Promise(resolve => {
        execFile(caps.earshotBin, ["fit", "--input", inWav, "--output", outJson], { timeout: 15000 }, err => {
          if (!err && fs.existsSync(outJson)) {
            try {
              resolve(JSON.parse(fs.readFileSync(outJson, "utf8")));
              return;
            } catch {}
          }
          resolve(null);
        });
      });
      if (cliRes && typeof cliRes === "object") {
        return { ok: true, engine: "earshot-cli", recipe: cliRes };
      }
    } catch {
      // Fallback cleanly to native inverse DSP fitter
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  // Native zero-dep inverse DSP fitter
  let L, R, sr;
  if (wavBase64) {
    const decoded = decodePcmWavBase64(wavBase64);
    L = decoded.L;
    R = decoded.R;
    sr = decoded.sampleRate;
  } else {
    const preview = previewSingleRecipeWav(recipeIdHint || PHYSICAL_RECIPES[materialHint] || "heavy_fist", durationSec);
    L = preview.L;
    R = preview.R;
    sr = preview.sr;
  }

  const audit = auditRenderedAudio(L, R, { sr });
  const zc = audit.metrics.zeroCrossHz || 900;
  const dur = Math.min(2.2, Math.max(0.25, L.length / sr));

  // Estimate dominant brightness + percussiveness -> derive recipe parameters
  const baseMaterial = zc > 2400 ? "lightning" : (zc > 1400 ? "steel" : (zc < 550 ? "impact" : (materialHint || "wind")));
  const brightGain = zc > 2000 ? 0.78 : 0.48;
  const fPeak = Math.min(6200, Math.max(480, Math.round(zc * 1.45)));

  const fittedRecipe = {
    format: "vfx-audio-recipe/1",
    material: baseMaterial,
    fittedMetrics: { zeroCrossHz: zc, rmsDb: audit.metrics.rmsDb, peakDb: audit.metrics.peakDb, dur: +dur.toFixed(2) },
    whoosh: { dur: +Math.min(0.42, dur * 0.45).toFixed(2), f0: Math.max(120, Math.round(fPeak * 0.2)), f1: fPeak, q: 2.1, gain: 0.52 },
    kick: { fStart: Math.min(720, Math.max(260, Math.round(fPeak * 0.35))), fEnd: zc > 1800 ? 52 : 36, dur: 0.22, gain: 0.84, drive: 2.3 },
    crack: { dur: 0.024, gain: brightGain },
    modal: zc > 1200 ? { freqs: [fPeak * 0.65, fPeak * 1.15, fPeak * 1.85], decays: [0.24, 0.18, 0.12], gains: [0.24, 0.18, 0.1] } : undefined,
    reverb: { wet: 0.26, rt60: +Math.min(0.75, dur * 0.55).toFixed(2) }
  };

  return {
    ok: true,
    engine: "native-inverse-dsp",
    audit,
    recipe: fittedRecipe
  };
}

export function checkAudioMixQuality(payload = {}) {
  let L, R, sr = SR;
  if (payload.wavBase64) {
    const decoded = decodePcmWavBase64(payload.wavBase64);
    L = decoded.L;
    R = decoded.R;
    sr = decoded.sampleRate;
  } else if (Array.isArray(payload.left) && Array.isArray(payload.right)) {
    L = Float32Array.from(payload.left);
    R = Float32Array.from(payload.right);
    sr = Number(payload.sr) || SR;
  } else {
    throw Object.assign(new Error("需要提供音频波形采样或 WAV 数据以运行质检"), { status: 400 });
  }
  const sfxCheck = auditRenderedAudio(L, R, {
    sr,
    telemetry: payload.telemetry || [],
    fps: payload.fps || 24
  });
  return { ok: true, sfxCheck };
}
