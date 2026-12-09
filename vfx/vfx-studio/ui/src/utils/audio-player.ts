import { SR } from "@sdk/audio/dsp_core.js";
import { clamp } from "@sdk/core/math.js";

let audioCtx: AudioContext | null = null;
let activeSrc: AudioBufferSourceNode | null = null;

export function unlockAudioContext() {
  try {
    if (!audioCtx) {
      const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      audioCtx = new Ctor({ sampleRate: SR });
    }
    if (audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
  } catch {}
}

// PixelPipeline: 暂停 is silent, too
export function stopSound() {
  try { activeSrc?.stop(); } catch {}
  activeSrc = null;
}

export function playStereoBuffer(L?: Float32Array | null, R?: Float32Array | null, muted = false) {
  if (muted || !L?.length || !R?.length) return;
  try {
    unlockAudioContext();
    if (!audioCtx || audioCtx.state === "suspended") return;
    if (activeSrc) {
      try { activeSrc.stop(); } catch {}
    }
    const ab = audioCtx.createBuffer(2, L.length, SR);
    ab.getChannelData(0).set(L);
    ab.getChannelData(1).set(R);
    const src = audioCtx.createBufferSource();
    src.buffer = ab;
    src.connect(audioCtx.destination);
    src.start();
    activeSrc = src;
  } catch {}
}

export function encodeWavBlob(L: Float32Array, R: Float32Array): Blob {
  const n = L.length;
  const bytes = n * 4;
  const buf = new ArrayBuffer(44 + bytes);
  const dv = new DataView(buf);
  const ws = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i));
  };
  ws(0, "RIFF");
  dv.setUint32(4, 36 + bytes, true);
  ws(8, "WAVE");
  ws(12, "fmt ");
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true);
  dv.setUint16(22, 2, true);
  dv.setUint32(24, SR, true);
  dv.setUint32(28, SR * 4, true);
  dv.setUint16(32, 4, true);
  dv.setUint16(34, 16, true);
  ws(36, "data");
  dv.setUint32(40, bytes, true);
  for (let i = 0, o = 44; i < n; i++, o += 4) {
    const sl = clamp(L[i], -1, 1);
    const sr0 = clamp(R[i], -1, 1);
    dv.setInt16(o, sl < 0 ? sl * 32768 : sl * 32767, true);
    dv.setInt16(o + 2, sr0 < 0 ? sr0 * 32768 : sr0 * 32767, true);
  }
  return new Blob([buf], { type: "audio/wav" });
}
