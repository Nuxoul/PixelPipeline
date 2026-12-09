/**
 * `vfx-audio-recipe/1` AAA Physical Acoustic Recipe Forge (Zero External Dependencies).
 * Multi-stage layered synthesis inspired by `earshot`:
 *   Stage 1: Pre-Impact Anticipation Swell (reverse suction / energy charge)
 *   Stage 2: Micro-Layered Impact Transient (sub-punch, FM metallic/ice/arcane modes, dielectric leader bolts)
 *   Stage 3: Material Body & Debris Tail (combustion flame roar, thunder rumble, crystalline shatter, granular rocks)
 *   Stage 4: Stereo Spatiality (4x4 Hadamard FDN Reverb, Haas width, 35Hz DC clean, warm tape saturation)
 */
import {
  SR,
  addChestKick,
  addSubCannon,
  addSweptWhoosh,
  addTransientCrack,
  biquadStereo,
  clamp,
  duckRegion,
  fbm1,
  lerp,
  masterLimit,
  mulberry32
} from "./dsp_core.js";

/**
 * Reverse-envelope pre-impact air suction & anticipation swell leading directly into `tPeak`.
 */
export function addPreSwell(L, R, tPeak, dur = 0.11, fStart = 180, fEnd = 1600, gain = 0.34, pan = 0, seed = 211, sr = SR) {
  const t0 = Math.max(0, tPeak - dur);
  const actualDur = tPeak - t0;
  if (actualDur < 0.025) return;
  const start = Math.round(t0 * sr);
  const len = Math.min(L.length - start, Math.round(actualDur * sr));
  if (len <= 32) return;

  const rng = mulberry32(seed);
  const tmpL = new Float32Array(len);
  const tmpR = new Float32Array(len);
  const panL = Math.sqrt(clamp((1 - pan) * 0.5, 0, 1));
  const panR = Math.sqrt(clamp((1 + pan) * 0.5, 0, 1));

  let lp = 0, bp = 0, ph = 0;
  for (let i = 0; i < len; i++) {
    const u = i / Math.max(1, len - 1);
    const revEnv = Math.pow(u, 2.4) * (1 - Math.pow(Math.max(0, (u - 0.94) / 0.06), 2));
    const freq = fStart * Math.pow(fEnd / Math.max(40, fStart), u);
    const fc = clamp((2 * Math.PI * freq) / sr, 0.01, 0.85);
    const n = rng() * 2 - 1;
    bp += fc * (n - lp - bp * 0.45);
    lp += fc * bp;
    ph += (2 * Math.PI * (freq * 0.45)) / sr;
    const sig = (bp * 0.78 + Math.sin(ph) * 0.22) * revEnv * gain;
    tmpL[i] = sig * panL;
    tmpR[i] = sig * panR;
  }
  for (let i = 0; i < len; i++) {
    L[start + i] += tmpL[i];
    R[start + i] += tmpR[i];
  }
}

/**
 * 2-Operator Stereo FM Modal Bell / Blade / Crystal Resonator Bank.
 * Produces authentic inharmonic steel blade ringing, shattering ice glass, or ethereal arcane shimmer chords.
 */
export function addFmModalBank(L, R, t0, {
  freqs = [880, 1920, 3420],
  decays = [0.35, 0.25, 0.16],
  gains = [0.32, 0.24, 0.16],
  modRatio = 2.756,
  modIndex = 2.4,
  stereoDetuneHz = 3.2,
  shimmerHz = 0
} = {}, pan = 0, sr = SR, seed = 409) {
  if (!freqs?.length) return;
  const rng = mulberry32(seed);
  const start = Math.max(0, Math.round(t0 * sr));
  const panL = Math.sqrt(clamp((1 - pan) * 0.5, 0, 1));
  const panR = Math.sqrt(clamp((1 + pan) * 0.5, 0, 1));

  for (let m = 0; m < freqs.length; m++) {
    const f0 = Math.max(55, Math.min(sr * 0.42, Number(freqs[m]) || 440));
    const decaySec = Math.max(0.05, Number(decays?.[m] ?? 0.38));
    const g = Number(gains?.[m] ?? 0.26);
    const len = Math.min(L.length - start, Math.round(decaySec * 4.2 * sr));
    if (len <= 0) continue;

    const ph0 = rng() * Math.PI * 2;
    const damp = Math.exp(-3.6 / (decaySec * sr));
    const modDamp = Math.exp(-9.5 / (decaySec * sr));
    const wL = (2 * Math.PI * (f0 - stereoDetuneHz * 0.5)) / sr;
    const wR = (2 * Math.PI * (f0 + stereoDetuneHz * 0.5)) / sr;
    const wM = (2 * Math.PI * (f0 * modRatio)) / sr;

    let env = g;
    let mEnv = modIndex;
    for (let i = 0; i < len; i++) {
      const idx = start + i;
      const atk = i < 44 ? i / 44 : 1;
      const fm = Math.sin(wM * i) * mEnv;
      const trem = shimmerHz > 0 ? (0.78 + 0.22 * Math.sin((2 * Math.PI * shimmerHz * i) / sr + m)) : 1;
      const sL = Math.sin(wL * i + ph0 + fm) * env * atk * trem;
      const sR = Math.sin(wR * i + ph0 + fm) * env * atk * trem;
      L[idx] += sL * panL;
      R[idx] += sR * panR;
      env *= damp;
      mEnv *= modDamp;
      if (env < 0.00018) break;
    }
  }
}

/**
 * Multi-Bolt Dielectric Air Breakdown & Supersonic Rolling Thunder (unmistakable lightning signature).
 */
export function addThunderLightning(L, R, tPeak, dur = 0.65, gain = 0.85, pan = 0, seed = 701, sr = SR) {
  const rng = mulberry32(seed);
  // 1. Stepped leader micro-bolts snapping left/right before & during strike
  const boltOffsets = [-0.042, -0.018, 0.0, 0.024, 0.068, 0.125];
  for (let b = 0; b < boltOffsets.length; b++) {
    const bt = Math.max(0, tPeak + boltOffsets[b]);
    const bGain = (b === 2 ? 1.0 : (0.45 + rng() * 0.35)) * gain;
    const bPan = clamp(pan + (b % 2 === 0 ? -0.35 : 0.35) * (b === 2 ? 0.2 : 1), -0.9, 0.9);
    addTransientCrack(L, R, bt, 0.022 + rng() * 0.018, bGain * 0.82, seed + b * 41, bPan, sr);
  }

  // 2. High-voltage ionized sizzle & bright electric arc
  const start = Math.max(0, Math.round(Math.max(0, tPeak - 0.03) * sr));
  const len = Math.min(L.length - start, Math.max(128, Math.round(dur * sr)));
  if (len <= 64) return;
  const zL = new Float32Array(len);
  const zR = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const u = i / len;
    const env = Math.pow(1 - u, 1.45);
    const spike = rng() < 0.0045 ? (rng() * 2 - 1) * 3.8 : (rng() * 2 - 1) * 0.22;
    const buzz = Math.tanh(Math.sin((2 * Math.PI * 120 * i) / sr) * 2.5) * 0.24;
    const flutter = 0.55 + 0.45 * Math.sin((2 * Math.PI * 34 * i) / sr);
    zL[i] = (spike + buzz) * env * flutter * gain * 0.7;
    zR[i] = (spike * (rng() > 0.5 ? 1 : -0.7) + buzz) * env * flutter * gain * 0.7;
  }
  biquadStereo(zL, zR, "bandpass", 4400, 1.4, 0, sr);

  // 3. Rolling sub-bass thunder clap wave (fbm modulated 38..110Hz roar)
  const rL = new Float32Array(len);
  const rR = new Float32Array(len);
  let brL = 0, brR = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const u = i / len;
    const rollEnv = Math.sin(Math.min(1, u * 7) * Math.PI * 0.5) * Math.pow(1 - u, 0.9);
    const gustL = 0.45 + 0.55 * Math.abs(fbm1(t * 9.5 + 1.2));
    const gustR = 0.45 + 0.55 * Math.abs(fbm1(t * 9.5 + 8.7));
    brL = brL * 0.972 + (rng() * 2 - 1) * 0.28;
    brR = brR * 0.972 + (rng() * 2 - 1) * 0.28;
    rL[i] = brL * 2.8 * rollEnv * gustL * gain;
    rR[i] = brR * 2.8 * rollEnv * gustR * gain;
  }
  biquadStereo(rL, rR, "lowpass", 240, 0.85, 0, sr);

  for (let i = 0; i < len; i++) {
    L[start + i] += zL[i] + rL[i];
    R[start + i] += zR[i] + rR[i];
  }
}

/**
 * Turbulent Fire Combustion Roar + Resonant Ember Crackles.
 */
export function addCombustionFlame(L, R, tPeak, dur = 0.58, gain = 0.78, pan = 0, seed = 523, sr = SR) {
  const rng = mulberry32(seed);
  const start = Math.max(0, Math.round(Math.max(0, tPeak - 0.04) * sr));
  const len = Math.min(L.length - start, Math.max(128, Math.round(dur * sr)));
  if (len <= 64) return;
  const fL = new Float32Array(len);
  const fR = new Float32Array(len);
  let brL = 0, brR = 0;
  for (let i = 0; i < len; i++) {
    const u = i / len;
    const env = Math.min(1, u * 12) * Math.pow(1 - u, 1.15);
    const gust = 0.58 + 0.42 * fbm1((i / sr) * 11 + seed);
    brL = brL * 0.96 + (rng() * 2 - 1) * 0.3;
    brR = brR * 0.96 + (rng() * 2 - 1) * 0.3;
    fL[i] = brL * 2.5 * env * gust * gain;
    fR[i] = brR * 2.5 * env * gust * gain;
  }
  biquadStereo(fL, fR, "bandpass", 340, 0.75, 0, sr);
  for (let i = 0; i < len; i++) {
    L[start + i] += fL[i];
    R[start + i] += fR[i];
  }
  // Crackling ember snaps
  addGranularDebris(L, R, tPeak + 0.01, dur * 0.85, 22, 1400, 4800, gain * 0.52, pan, seed + 37, sr);
}

/**
 * Granular micro-burst debris & fractured impact cloud (stone, ice shards, flame pops).
 */
export function addGranularDebris(L, R, t0, dur = 0.45, grainCount = 24, fLow = 700, fHigh = 3200, gain = 0.45, pan = 0, seed = 913, sr = SR) {
  const rng = mulberry32(seed);
  for (let g = 0; g < grainCount; g++) {
    const progress = g / Math.max(1, grainCount);
    const gt = t0 + Math.pow(progress, 0.72) * dur * (0.65 + rng() * 0.45);
    const gd = 0.012 + rng() * 0.028;
    const start = Math.max(0, Math.round(gt * sr));
    const len = Math.min(L.length - start, Math.round(gd * sr));
    if (len <= 16) continue;

    const gPan = clamp(pan + (rng() - 0.5) * 0.75, -0.92, 0.92);
    const panL = Math.sqrt((1 - gPan) * 0.5);
    const panR = Math.sqrt((1 + gPan) * 0.5);
    const freq = lerp(fLow, fHigh, rng());
    const omega = (2 * Math.PI * freq) / sr;
    const amp = gain * (1 - progress * 0.62) * (0.55 + rng() * 0.45) * 0.55;

    for (let i = 0; i < len; i++) {
      const win = Math.sin((i / len) * Math.PI);
      const tone = Math.sin(omega * i) * 0.62 + (rng() * 2 - 1) * 0.38;
      const sample = tone * win * amp;
      L[start + i] += sample * panL;
      R[start + i] += sample * panR;
    }
  }
}

/**
 * Dual-octave continuous pressure sweep for qi bursts, fist sonic booms, magic vortexes.
 */
export function addShepardSweep(L, R, t0, dur = 0.36, fStart = 180, fEnd = 920, gain = 0.48, pan = 0, sr = SR) {
  const start = Math.max(0, Math.round(t0 * sr));
  const len = Math.min(L.length - start, Math.max(32, Math.round(dur * sr)));
  if (len <= 0) return;
  const panL = Math.sqrt(clamp((1 - pan) * 0.5, 0, 1));
  const panR = Math.sqrt(clamp((1 + pan) * 0.5, 0, 1));

  let phase1 = 0, phase2 = 0;
  for (let i = 0; i < len; i++) {
    const u = i / Math.max(1, len - 1);
    const freq = fStart * Math.pow(fEnd / Math.max(20, fStart), u);
    phase1 += (2 * Math.PI * freq) / sr;
    phase2 += (2 * Math.PI * freq * 2.0) / sr;
    const env = Math.sin(Math.pow(u, 0.65) * Math.PI) * gain;
    const sig = (Math.sin(phase1) * 0.72 + Math.sin(phase2) * 0.28) * env;
    L[start + i] += sig * panL;
    R[start + i] += sig * panR;
  }
}

/**
 * 4x4 Hadamard Feedback Delay Network Spatial Reverb.
 */
export function applyFdnReverb4x4(L, R, wet = 0.26, rt60Sec = 0.48, dampHz = 4800, sr = SR) {
  if (wet <= 0.005 || !L.length) return;
  const delays = [Math.round(0.0113 * sr), Math.round(0.0167 * sr), Math.round(0.0233 * sr), Math.round(0.0317 * sr)];
  const lines = delays.map(d => new Float32Array(Math.max(8, d)));
  const ptr = [0, 0, 0, 0];
  const lpState = [0, 0, 0, 0];

  const avgDelaySec = 0.0207;
  const gBase = clamp(Math.pow(0.001, avgDelaySec / Math.max(0.08, rt60Sec)), 0.15, 0.92);
  const lpCoeff = Math.exp((-2 * Math.PI * clamp(dampHz, 600, sr * 0.4)) / sr);

  const n = L.length;
  for (let i = 0; i < n; i++) {
    const dryInL = L[i];
    const dryInR = R[i];
    const monoIn = (dryInL + dryInR) * 0.35;

    const taps = [0, 0, 0, 0];
    for (let k = 0; k < 4; k++) {
      const rawTap = lines[k][ptr[k]];
      lpState[k] = rawTap * (1 - lpCoeff) + lpState[k] * lpCoeff;
      taps[k] = lpState[k];
    }

    const a = taps[0] + taps[1];
    const b = taps[0] - taps[1];
    const c = taps[2] + taps[3];
    const d = taps[2] - taps[3];
    lines[0][ptr[0]] = (a + c) * 0.5 * gBase + monoIn;
    lines[1][ptr[1]] = (b + d) * 0.5 * gBase + monoIn;
    lines[2][ptr[2]] = (a - c) * 0.5 * gBase - monoIn * 0.7;
    lines[3][ptr[3]] = (b - d) * 0.5 * gBase + monoIn * 0.7;

    for (let k = 0; k < 4; k++) ptr[k] = (ptr[k] + 1) % lines[k].length;

    const wetL = (taps[0] + taps[2]) * 0.5;
    const wetR = (taps[1] + taps[3]) * 0.5;
    L[i] = dryInL * (1 - wet * 0.32) + wetL * wet;
    R[i] = dryInR * (1 - wet * 0.32) + wetR * wet;
  }
}

export function applyTapeSaturation(L, R, drive = 1.35) {
  if (drive <= 1.01) return;
  const norm = Math.tanh(drive);
  for (let i = 0; i < L.length; i++) {
    L[i] = Math.tanh(L[i] * drive) / norm;
    R[i] = Math.tanh(R[i] * drive) / norm;
  }
}

/**
 * 12 Hyper-Distinct Physical Acoustic Recipes (`vfx-audio-recipe/1`).
 * Each preset has unmistakable timbre, stereo imaging, and physical transient signature.
 */
export const PHYSICAL_RECIPES = {
  steel_slash: {
    id: "steel_slash",
    material: "steel",
    preSwell: { dur: 0.085, f0: 260, f1: 2800, gain: 0.36 },
    whoosh: { dur: 0.2, f0: 420, f1: 3800, q: 2.6, gain: 0.55 },
    kick: { fStart: 560, fEnd: 74, dur: 0.13, gain: 0.58, drive: 2.0 },
    crack: { dur: 0.022, gain: 0.74 },
    fmModal: {
      freqs: [1280, 2640, 4180, 6120],
      decays: [0.34, 0.26, 0.19, 0.12],
      gains: [0.38, 0.3, 0.22, 0.12],
      modRatio: 2.756,
      modIndex: 2.8,
      stereoDetuneHz: 5.5
    },
    reverb: { wet: 0.26, rt60: 0.44 }
  },
  sword_swarm: {
    id: "sword_swarm",
    material: "steel",
    preSwell: { dur: 0.12, f0: 420, f1: 3600, gain: 0.35 },
    whoosh: { dur: 0.26, f0: 520, f1: 4200, q: 3.0, gain: 0.44 },
    fmModal: {
      freqs: [1560, 2340, 3520, 5280, 7100],
      decays: [0.42, 0.35, 0.28, 0.2, 0.14],
      gains: [0.32, 0.28, 0.24, 0.18, 0.1],
      modRatio: 2.38,
      modIndex: 2.2,
      stereoDetuneHz: 8.5,
      shimmerHz: 11
    },
    debris: { dur: 0.32, count: 18, fLow: 1900, fHigh: 5600, gain: 0.36 },
    reverb: { wet: 0.34, rt60: 0.62 }
  },
  lightning_strike: {
    id: "lightning_strike",
    material: "lightning",
    preSwell: { dur: 0.07, f0: 600, f1: 5200, gain: 0.28 },
    kick: { fStart: 720, fEnd: 34, dur: 0.28, gain: 0.96, drive: 3.0 },
    sub: { fStart: 86, fEnd: 28, dur: 0.7, gain: 0.8 },
    thunder: { dur: 0.68, gain: 0.9 },
    reverb: { wet: 0.32, rt60: 0.65 }
  },
  dielectric_spark: {
    id: "dielectric_spark",
    material: "lightning",
    crack: { dur: 0.016, gain: 0.72 },
    thunder: { dur: 0.26, gain: 0.65 },
    fmModal: {
      freqs: [2400, 4950],
      decays: [0.11, 0.08],
      gains: [0.22, 0.18],
      modRatio: 3.41,
      modIndex: 4.5,
      stereoDetuneHz: 18
    },
    reverb: { wet: 0.18, rt60: 0.28 }
  },
  heavy_fist: {
    id: "heavy_fist",
    material: "impact",
    preSwell: { dur: 0.1, f0: 140, f1: 950, gain: 0.42 },
    whoosh: { dur: 0.17, f0: 150, f1: 1150, q: 1.7, gain: 0.62 },
    kick: { fStart: 620, fEnd: 32, dur: 0.32, gain: 1.0, drive: 3.4 },
    sub: { fStart: 96, fEnd: 26, dur: 0.62, gain: 0.92 },
    crack: { dur: 0.026, gain: 0.88 },
    reverb: { wet: 0.24, rt60: 0.42 }
  },
  mach_whoosh: {
    id: "mach_whoosh",
    material: "wind",
    preSwell: { dur: 0.11, f0: 120, f1: 1400, gain: 0.38 },
    whoosh: { dur: 0.36, f0: 180, f1: 2400, q: 2.2, gain: 0.68 },
    sweep: { dur: 0.34, fStart: 130, fEnd: 940, gain: 0.5 },
    reverb: { wet: 0.26, rt60: 0.46 }
  },
  ground_shockwave: {
    id: "ground_shockwave",
    material: "stone",
    kick: { fStart: 360, fEnd: 30, dur: 0.36, gain: 0.95, drive: 3.0 },
    sub: { fStart: 78, fEnd: 26, dur: 0.78, gain: 0.86 },
    crack: { dur: 0.032, gain: 0.72 },
    debris: { dur: 0.52, count: 32, fLow: 240, fHigh: 1850, gain: 0.62 },
    reverb: { wet: 0.34, rt60: 0.58 }
  },
  arcane_rune: {
    id: "arcane_rune",
    material: "arcane",
    preSwell: { dur: 0.14, f0: 240, f1: 1800, gain: 0.32 },
    sweep: { dur: 0.42, fStart: 220, fEnd: 880, gain: 0.4 },
    fmModal: {
      freqs: [440, 659.25, 880, 1174.66, 1760],
      decays: [0.65, 0.56, 0.48, 0.38, 0.3],
      gains: [0.3, 0.28, 0.24, 0.18, 0.14],
      modRatio: 2.0,
      modIndex: 1.4,
      stereoDetuneHz: 4.0,
      shimmerHz: 6.5
    },
    reverb: { wet: 0.46, rt60: 0.85 }
  },
  fire_burst: {
    id: "fire_burst",
    material: "fire",
    preSwell: { dur: 0.1, f0: 110, f1: 1100, gain: 0.4 },
    kick: { fStart: 320, fEnd: 38, dur: 0.28, gain: 0.86, drive: 2.6 },
    sub: { fStart: 72, fEnd: 30, dur: 0.56, gain: 0.66 },
    flame: { dur: 0.62, gain: 0.88 },
    reverb: { wet: 0.28, rt60: 0.5 }
  },
  ice_shatter: {
    id: "ice_shatter",
    material: "ice",
    preSwell: { dur: 0.06, f0: 900, f1: 4800, gain: 0.24 },
    crack: { dur: 0.018, gain: 0.82 },
    fmModal: {
      freqs: [2180, 3120, 4480, 6150, 7900],
      decays: [0.42, 0.34, 0.26, 0.19, 0.13],
      gains: [0.34, 0.32, 0.26, 0.2, 0.14],
      modRatio: 3.81,
      modIndex: 3.2,
      stereoDetuneHz: 11.0
    },
    debris: { dur: 0.44, count: 32, fLow: 2400, fHigh: 7200, gain: 0.56 },
    reverb: { wet: 0.38, rt60: 0.66 }
  },
  venom_fizz: {
    id: "venom_fizz",
    material: "venom",
    whoosh: { dur: 0.34, f0: 260, f1: 2100, q: 2.8, gain: 0.48 },
    thunder: { dur: 0.34, gain: 0.44 },
    debris: { dur: 0.46, count: 28, fLow: 950, fHigh: 4200, gain: 0.44 },
    reverb: { wet: 0.28, rt60: 0.48 }
  },
  wind_gust: {
    id: "wind_gust",
    material: "wind",
    preSwell: { dur: 0.12, f0: 140, f1: 1600, gain: 0.35 },
    whoosh: { dur: 0.48, f0: 170, f1: 2400, q: 2.4, gain: 0.66 },
    sweep: { dur: 0.44, fStart: 190, fEnd: 740, gain: 0.36 },
    reverb: { wet: 0.3, rt60: 0.52 }
  }
};

const MATERIAL_DEFAULT_RECIPE = {
  steel: "steel_slash",
  lightning: "lightning_strike",
  arc: "lightning_strike",
  impact: "heavy_fist",
  blast: "heavy_fist",
  stone: "ground_shockwave",
  gravity: "ground_shockwave",
  wind: "mach_whoosh",
  air: "mach_whoosh",
  arcane: "arcane_rune",
  void: "arcane_rune",
  holy: "arcane_rune",
  fire: "fire_burst",
  flame: "fire_burst",
  ice: "ice_shatter",
  glass: "ice_shatter",
  venom: "venom_fizz"
};

export function resolvePhysicalRecipe(audioRecipe = null, materialHint = "steel", elementHint = null, roleHint = "") {
  if (audioRecipe && typeof audioRecipe === "object" && (audioRecipe.kick || audioRecipe.fmModal || audioRecipe.thunder || audioRecipe.flame || audioRecipe.whoosh)) {
    return audioRecipe;
  }
  if (audioRecipe?.recipeId && PHYSICAL_RECIPES[audioRecipe.recipeId]) {
    return PHYSICAL_RECIPES[audioRecipe.recipeId];
  }
  const roleLow = String(roleHint || "").toLowerCase();
  if (roleLow.includes("ripple") || roleLow.includes("ground")) return PHYSICAL_RECIPES.ground_shockwave;
  if (roleLow.includes("swarm") || roleLow.includes("sword")) return PHYSICAL_RECIPES.sword_swarm;
  if (roleLow.includes("bolt") || roleLow.includes("lightning")) return PHYSICAL_RECIPES.lightning_strike;
  if (roleLow.includes("fist") || roleLow.includes("punch")) return PHYSICAL_RECIPES.heavy_fist;
  if (roleLow.includes("rune") || roleLow.includes("sigil")) return PHYSICAL_RECIPES.arcane_rune;

  const key =
    MATERIAL_DEFAULT_RECIPE[audioRecipe?.material] ||
    MATERIAL_DEFAULT_RECIPE[elementHint] ||
    MATERIAL_DEFAULT_RECIPE[materialHint] ||
    "steel_slash";
  return PHYSICAL_RECIPES[key] || PHYSICAL_RECIPES.steel_slash;
}

/**
 * Render one `vfx-audio-recipe/1` recipe into L/R stereo buffers aligned to peak frame `tPeak`.
 */
export function renderPhysicalRecipe(L, R, recipe, {
  tPeak = 0.15,
  pan = 0,
  energyGain = 1.0,
  seed = 101,
  sr = SR,
  applyReverb = false
} = {}) {
  if (!recipe || !L?.length) return;
  const g = clamp(energyGain, 0.2, 1.5);
  const p = clamp(pan, -0.85, 0.85);

  if (recipe.preSwell) {
    const ps = recipe.preSwell;
    addPreSwell(L, R, tPeak, ps.dur || 0.09, ps.f0 || 180, ps.f1 || 1800, (ps.gain || 0.34) * g, p, seed + 5, sr);
  }
  if (recipe.whoosh) {
    const w = recipe.whoosh;
    const t0 = Math.max(0, tPeak - (w.dur || 0.24) * 0.5);
    addSweptWhoosh(L, R, t0, w.dur || 0.24, w.f0 || 220, w.f1 || 2000, w.q || 2.2, (w.gain || 0.5) * g, p * 0.65, p, seed, sr);
  }
  if (recipe.sweep) {
    const sw = recipe.sweep;
    const t0 = Math.max(0, tPeak - (sw.dur || 0.3) * 0.42);
    addShepardSweep(L, R, t0, sw.dur || 0.3, sw.fStart || 160, sw.fEnd || 760, (sw.gain || 0.4) * g, p, sr);
  }
  if (recipe.kick) {
    const k = recipe.kick;
    duckRegion(L, R, tPeak, tPeak + 0.036, 0.68, sr);
    addChestKick(L, R, tPeak, k.fStart || 480, k.fEnd || 40, k.dur || 0.24, (k.gain || 0.85) * g, k.drive || 2.5, p, sr);
  }
  if (recipe.sub) {
    const sb = recipe.sub;
    addSubCannon(L, R, tPeak + 0.004, sb.fStart || 78, sb.fEnd || 28, sb.dur || 0.58, (sb.gain || 0.74) * g, sr);
  }
  if (recipe.crack) {
    const c = recipe.crack;
    addTransientCrack(L, R, tPeak, c.dur || 0.024, (c.gain || 0.78) * g, seed + 17, p, sr);
  }
  if (recipe.thunder) {
    const th = recipe.thunder;
    addThunderLightning(L, R, tPeak, th.dur || 0.58, (th.gain || 0.82) * g, p, seed + 51, sr);
  }
  if (recipe.flame) {
    const fl = recipe.flame;
    addCombustionFlame(L, R, tPeak, fl.dur || 0.58, (fl.gain || 0.82) * g, p, seed + 63, sr);
  }
  if (recipe.fmModal || recipe.modal) {
    const md = recipe.fmModal || recipe.modal;
    addFmModalBank(
      L,
      R,
      tPeak + 0.001,
      {
        ...md,
        gains: (md.gains || []).map(x => x * g)
      },
      p,
      sr,
      seed + 89
    );
  }
  if (recipe.debris) {
    const db = recipe.debris;
    addGranularDebris(L, R, tPeak + 0.01, db.dur || 0.38, db.count || 22, db.fLow || 500, db.fHigh || 2800, (db.gain || 0.45) * g, p, seed + 131, sr);
  }
  if (applyReverb && recipe.reverb) {
    applyFdnReverb4x4(L, R, recipe.reverb.wet || 0.26, recipe.reverb.rt60 || 0.48, 5200, sr);
  }
}

export function previewSingleRecipeWav(recipeOrId, durationSec = 1.05) {
  const recipe =
    typeof recipeOrId === "string"
      ? (PHYSICAL_RECIPES[recipeOrId] || PHYSICAL_RECIPES.steel_slash)
      : resolvePhysicalRecipe(recipeOrId);
  const dur = clamp(durationSec, 0.45, 3.0);
  const n = Math.max(1024, Math.round(dur * SR));
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  renderPhysicalRecipe(L, R, recipe, { tPeak: 0.12, energyGain: 1.0, applyReverb: true });
  biquadStereo(L, R, "highpass", 34, 0.707, 0, SR);
  applyTapeSaturation(L, R, 1.32);
  masterLimit(L, R, 0.93);
  return { L, R, sr: SR, durationSec: dur };
}
