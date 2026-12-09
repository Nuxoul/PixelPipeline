/**
 * Clip Audio Engine (V6.4 — AAA Physical Sound Design Edition)
 * Visual telemetry is the single source of timing for BOTH curve & body layers:
 *   - Curve layers drive continuous motion via blade-head advance (`head`, `length`, `erode`)
 *   - Body layers drive continuous motion via `energy` & multi-hit `impact` peaks
 *   - 7 distinct physical materials (steel / air / arc / flame / glass / gravity / blast),
 *     each with bespoke pink/brown air body, modal resonance, and material-authentic transients
 *   - Subtle stereo early-reflection space + 180Hz sub-bass protection + master peak limiter
 */
import {
  SR, addChestKick, addSubCannon, addTransientCrack, biquadStereo, buildWavePeaks,
  clamp, createStereo, crossoverSplit, duckRegion, extractEnvelope, fbm1, lerp,
  masterLimit, mulberry32
} from "./dsp_core.js";
import { addElementImpactHits, addEnvelopeFollowedBed, getElementKit } from "./element_kits.js";
import { TRAIT_AUDIO_FX } from "./trait_fx.js";
import { traitParams } from "../core/pipeline.js";
import { applyFdnReverb4x4, applyTapeSaturation, renderPhysicalRecipe, resolvePhysicalRecipe } from "./recipe-forge.js";
import { auditRenderedAudio } from "./sfx-critic.js";
import { bakeClipAudio as classicAudio } from "./pp-classic-audio.js"; // PixelPipeline

const TWO_PI = Math.PI * 2;

export const MATERIALS = {
  steel: {
    name: "钢刃", fLo: 420, fHi: 2800, f2Lo: 1500, f2Hi: 5200, q: 2.8, gain: 0.68,
    noiseMix: "pink", ringHz: 1180, ratios: [1, 2.38, 3.89, 5.42], impactStyle: "steel"
  },
  air: {
    name: "气浪水墨", fLo: 170, fHi: 1120, f2Lo: 420, f2Hi: 1650, q: 1.15, gain: 0.72,
    noiseMix: "warm", impactStyle: "air"
  },
  arc: {
    name: "高压电弧", fLo: 1100, fHi: 5400, f2Lo: 2600, f2Hi: 7400, q: 3.1, gain: 0.56,
    noiseMix: "pink", buzz: true, impactStyle: "arc"
  },
  flame: {
    name: "炽焰热浪", fLo: 140, fHi: 980, f2Lo: 520, f2Hi: 1900, q: 1.05, gain: 0.74,
    noiseMix: "brown", roar: true, embers: true, impactStyle: "flame"
  },
  glass: {
    name: "晶刃碎裂", fLo: 1600, fHi: 5800, f2Lo: 3200, f2Hi: 8200, q: 3.6, gain: 0.52,
    noiseMix: "pink", ringHz: 2420, ratios: [1, 1.57, 2.29, 3.41, 4.78], ticks: true, impactStyle: "glass"
  },
  gravity: {
    name: "引力奇点", fLo: 95, fHi: 540, f2Lo: 260, f2Hi: 920, q: 2.2, gain: 0.78,
    noiseMix: "brown", subPulse: true, impactStyle: "gravity"
  },
  blast: {
    name: "核爆冲击", fLo: 80, fHi: 680, f2Lo: 300, f2Hi: 1400, q: 0.95, gain: 0.80,
    noiseMix: "brown", roar: true, impactStyle: "blast"
  }
};

/** Paul Kellet's warm pink noise generator (eliminates harsh static hiss) */
function makePinkNoise(rng) {
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  return () => {
    const w = rng() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.96900 * b2 + w * 0.1538520;
    b3 = 0.86650 * b3 + w * 0.3104856;
    b4 = 0.55000 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.0168980;
    const out = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
    b6 = w * 0.115926;
    return out;
  };
}

/** Modal physical resonator for authentic metallic / crystalline rings */
function addModalRing(L, R, t0, hz, ratios, dur, gain, pan, decayBase = 7.5) {
  const s0 = Math.floor(t0 * SR), len = Math.floor(dur * SR);
  const gL = gain * Math.cos(((pan + 1) * Math.PI) / 4) * 1.41;
  const gR = gain * Math.sin(((pan + 1) * Math.PI) / 4) * 1.41;
  for (let i = 0; i < len; i++) {
    const idx = s0 + i;
    if (idx < 0 || idx >= L.length) continue;
    const t = i / SR;
    const atk = Math.min(1, i / 35);
    let v = 0;
    for (let k = 0; k < ratios.length; k++) {
      const amp = 1 / (1 + k * 1.15);
      const dec = decayBase * (1 + k * 0.55);
      v += Math.sin(TWO_PI * hz * ratios[k] * t) * amp * Math.exp(-t * dec);
    }
    L[idx] += v * atk * gL;
    R[idx] += v * atk * gR;
  }
}

/** Short dielectric whip-zap for high-voltage arc impacts */
function addArcSnap(L, R, t0, strength, seed, pan) {
  const rng = mulberry32(seed);
  const gL = Math.cos(((pan + 1) * Math.PI) / 4) * 1.41;
  const gR = Math.sin(((pan + 1) * Math.PI) / 4) * 1.41;
  // Primary 12ms dielectric breakdown chirp
  const s0 = Math.floor(t0 * SR), len = Math.floor(0.028 * SR);
  let ph = 0;
  for (let i = 0; i < len; i++) {
    const idx = s0 + i;
    if (idx < 0 || idx >= L.length) continue;
    const u = i / len;
    const hz = 5800 * Math.pow(0.14, u);
    ph += (TWO_PI * hz) / SR;
    const env = Math.min(1, i / 12) * Math.exp(-u * 6.5);
    const v = (Math.tanh(Math.sin(ph) * 2.5) * 0.65 + (rng() * 2 - 1) * 0.35) * env * 0.62 * strength;
    L[idx] += v * gL;
    R[idx] += v * gR;
  }
  // 3 staggered whip micro-crackles
  for (let c = 0; c < 3; c++) {
    const ct = t0 + 0.025 + c * 0.048 + rng() * 0.022;
    const cs = Math.floor(ct * SR), cl = Math.floor(0.016 * SR);
    const cpan = clamp(pan + (rng() - 0.5) * 0.7, -0.9, 0.9);
    const cgL = Math.cos(((cpan + 1) * Math.PI) / 4) * 1.41;
    const cgR = Math.sin(((cpan + 1) * Math.PI) / 4) * 1.41;
    for (let i = 0; i < cl; i++) {
      const idx = cs + i;
      if (idx < 0 || idx >= L.length) continue;
      const env = Math.exp(-(i / cl) * 7.5);
      const v = (rng() * 2 - 1) * env * 0.34 * strength * (1 - c * 0.22);
      L[idx] += v * cgL;
      R[idx] += v * cgR;
    }
  }
}

/** Material-specific impact synthesizer (ZERO generic kick-on-everything!) */
function fireMaterialImpact(L, R, mat, tp, strength, seed, pan, durSec) {
  const rng = mulberry32(seed);
  const style = mat.impactStyle || "steel";
  if (style === "steel") {
    // Crisp high-passed blade bite + tight mid-punch + steel modal shimmer
    addTransientCrack(L, R, tp, 0.016, 0.52 * strength, seed + 11, pan * 0.6);
    addChestKick(L, R, tp, 310, 68, 0.11, 0.56 * strength, 1.8, pan * 0.35);
    addModalRing(L, R, tp + 0.002, mat.ringHz * lerp(0.95, 1.06, rng()), mat.ratios, 0.38, 0.18 * strength, pan, 8.5);
  } else if (style === "air") {
    // Silky damped air/cloth snap — zero metallic harshness
    addChestKick(L, R, tp, 195, 58, 0.15, 0.44 * strength, 1.1, pan * 0.4);
  } else if (style === "arc") {
    // Sharp dielectric whip-snap — zero bloated sub-kick
    addArcSnap(L, R, tp, strength, seed + 31, pan);
  } else if (style === "flame") {
    // Warm combustion "whoomph" ignition + charcoal flare
    addChestKick(L, R, tp, 210, 48, 0.24, 0.62 * strength, 1.6, pan * 0.3);
    addSubCannon(L, R, tp + 0.008, 76, 36, 0.34, 0.42 * strength);
  } else if (style === "glass") {
    // Razor brittle snap + 4-voice staggered crystalline shatter cluster
    addTransientCrack(L, R, tp, 0.012, 0.48 * strength, seed + 17, pan * 0.7);
    addChestKick(L, R, tp, 420, 115, 0.07, 0.32 * strength, 1.3, pan * 0.3);
    for (let k = 0; k < 4; k++) {
      const fz = mat.ringHz * lerp(0.75, 1.65, rng());
      const sp = clamp(pan + (rng() - 0.5) * 0.85, -0.9, 0.9);
      addModalRing(L, R, tp + k * 0.014, fz, mat.ratios, 0.26, 0.12 * strength, sp, 11.5);
    }
  } else if (style === "gravity") {
    // 22ms vacuum silence pull -> deep gravitational implosion boom + dark groan
    duckRegion(L, R, Math.max(0, tp - 0.024), tp, 0.12, SR);
    addSubCannon(L, R, tp, 92, 26, 0.62, 0.82 * strength);
    addModalRing(L, R, tp + 0.006, 155, [1, 1.49, 2.02], 0.55, 0.16 * strength, pan * 0.4, 4.8);
  } else if (style === "blast") {
    // 28ms pre-blast silence vacuum -> atmospheric shockwave -> massive sub pressure
    duckRegion(L, R, Math.max(0, tp - 0.028), tp, 0.08, SR);
    addTransientCrack(L, R, tp, 0.026, 0.68 * strength, seed + 41, pan * 0.35);
    addChestKick(L, R, tp, 340, 44, 0.28, 0.84 * strength, 2.2, pan * 0.2);
    addSubCannon(L, R, tp + 0.004, 68, 24, Math.min(0.78, Math.max(0.35, durSec - tp)), 0.78 * strength);
  }
}

/** Subtle stereo early-reflection space (prevents flat/plastic dry mono feel) */
function addEarlySpace(L, R, wetGain = 0.11) {
  const n = L.length;
  const tapsL = [Math.floor(0.011 * SR), Math.floor(0.023 * SR), Math.floor(0.037 * SR)];
  const tapsR = [Math.floor(0.015 * SR), Math.floor(0.029 * SR), Math.floor(0.043 * SR)];
  const g = [0.52, 0.34, 0.20];
  const rL = new Float32Array(n), rR = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let sL = 0, sR = 0;
    for (let k = 0; k < 3; k++) {
      if (i >= tapsL[k]) sL += R[i - tapsL[k]] * g[k];
      if (i >= tapsR[k]) sR += L[i - tapsR[k]] * g[k];
    }
    rL[i] = sL;
    rR[i] = sR;
  }
  const lp = biquadStereo(rL, rR, "lowpass", 3200, 0.7);
  for (let i = 0; i < n; i++) {
    L[i] += lp.L[i] * wetGain;
    R[i] += lp.R[i] * wetGain;
  }
}

export function buildDryStem(render, project, registry) {
  const fps = render.fps;
  const clipDur = render.frameCount / fps;
  const durationSec = clipDur + 0.55;
  const b = createStereo(durationSec);
  const impacts = [];

  const byLayer = new Map();
  for (const t of render.telemetry) {
    if (!byLayer.has(t.layerId)) byLayer.set(t.layerId, []);
    byLayer.get(t.layerId).push(t);
  }

  for (const [layerId, list] of byLayer) {
    const layer = project.layers.find(l => l.id === layerId);
    if (!layer || !list.length) continue;
    const isBody = layer.kind === "body";
    const srcAsset = isBody
      ? registry.get("body", layer.bodyId)
      : registry.get("texture", layer.textureId);
    const effectiveMatKey = layer.audioRecipe?.material || srcAsset?.audio?.material || "steel";
    const mat = MATERIALS[effectiveMatKey] || MATERIALS.steel;
    const physRecipe = resolvePhysicalRecipe(layer.audioRecipe, effectiveMatKey, layer.elementId, layer.role);
    list.sort((a, c) => a.frame - c.frame);

    // Unified telemetry energy curve for BOTH curve & body layers!
    const pts = list.map((t, i) => {
      let rawEnergy = 0;
      if (isBody) {
        rawEnergy = clamp(t.energy ?? (0.35 + (t.impact || 0) * 0.65), 0, 1);
      } else {
        const prevHead = i ? (list[i - 1].head ?? 0) : 0;
        rawEnergy = Math.max(0, (t.head ?? 0) - prevHead) * (t.length || 45);
      }
      return {
        t: t.frame / fps,
        adv: rawEnergy,
        pan: clamp(((t.headX ?? render.width * 0.5) / render.width) * 2 - 1, -0.88, 0.88),
        erode: t.erode || 0
      };
    });

    const maxAdv = isBody ? 1 : Math.max(8, ...pts.map(p => p.adv));
    const rng = mulberry32((layer.seed || 7) * 13 + 5);
    const pink = makePinkNoise(rng);
    const startT = Math.max(0, pts[0].t - 0.03);
    const endT = Math.min(durationSec, pts[pts.length - 1].t + 1 / fps + 0.24);
    const s0 = Math.floor(startT * SR), s1 = Math.floor(endT * SR);

    let lp1 = 0, bp1 = 0, lp2 = 0, bp2 = 0, brown = 0, env = 0, subPh = 0, buzzPh = 0;
    const q2 = Math.max(1.2, mat.q * 1.15);

    for (let i = s0; i < s1; i++) {
      const t = i / SR;
      const fpos = (t - pts[0].t) * fps;
      const k = Math.floor(fpos), fr = clamp(fpos - k);
      const a = pts[clamp(k, 0, pts.length - 1)], c = pts[clamp(k + 1, 0, pts.length - 1)];
      const inside = fpos >= -0.4 && fpos <= pts.length;
      const energy = inside ? clamp(lerp(a.adv, c.adv, fr) / maxAdv) : 0;
      const target = Math.pow(energy, 0.72) * (1 - 0.55 * lerp(a.erode, c.erode, fr));
      env += (target - env) * (target > env ? 0.018 : 0.0008);

      const pk = pink();
      brown = brown * 0.965 + pk * 0.24;
      const srcN = mat.noiseMix === "brown" ? (brown * 2.4 + pk * 0.35)
        : (mat.noiseMix === "warm" ? (brown * 1.45 + pk * 0.72) : pk * 1.15);

      // Dual-formant resonant air sweep (far richer than single-pole white noise)
      const f1 = lerp(mat.fLo, mat.fHi, Math.pow(energy, 0.82));
      const f2 = lerp(mat.f2Lo, mat.f2Hi, Math.pow(energy, 0.75));
      const fc1 = clamp(2 * Math.sin((Math.PI * f1) / SR), 0.008, 1.15);
      const fc2 = clamp(2 * Math.sin((Math.PI * f2) / SR), 0.012, 1.25);

      bp1 += fc1 * (srcN - lp1 - bp1 / mat.q);
      lp1 += fc1 * bp1;
      bp2 += fc2 * (pk - lp2 - bp2 / q2);
      lp2 += fc2 * bp2;

      let sig = bp1 * 1.35 + bp2 * 0.52;

      if (mat.roar) {
        const gust = 0.6 + 0.4 * fbm1(t * 6.5, (layer.seed || 7) + 19);
        sig += brown * 2.2 * gust;
      }
      if (mat.subPulse) {
        subPh += (TWO_PI * (48 + energy * 14)) / SR;
        sig += (Math.sin(subPh) * 0.55 + Math.sin(subPh * 1.07) * 0.35) * energy;
      }
      if (mat.buzz) {
        buzzPh += (TWO_PI * (120 + energy * 65)) / SR;
        sig = sig * 0.8 + Math.tanh(Math.sin(buzzPh) * 2.2) * 0.09 * energy;
        if (rng() < 0.0007 * energy) sig += (rng() * 2 - 1) * 1.35;
      }
      if (mat.embers && rng() < 0.0005 * energy) {
        sig += (rng() * 2 - 1) * 1.25;
      }
      if (mat.ticks && rng() < 0.0006 * energy) {
        sig += Math.sin(TWO_PI * (3400 + rng() * 2200) * t) * 0.65;
      }

      const pan = lerp(a.pan, c.pan, fr);
      // Keep continuous air bed silky & clean (0.36x) so layered physical transients stay punchy & unmuddied
      const v = sig * env * mat.gain * 0.36;
      b.L[i] += v * Math.cos(((pan + 1) * Math.PI) / 4) * 1.41;
      b.R[i] += v * Math.sin(((pan + 1) * Math.PI) / 4) * 1.41;
    }

    // Collect distinct visual impact peaks; if a layer stays below 0.65, fall back to its strongest frame
    const peaks = [];
    let lastImpactT = -1;
    for (const pt of list) {
      if ((pt.impact || 0) < 0.65) continue;
      const tp = (pt.frame + 0.12) / fps;
      if (tp - lastImpactT < 0.11) continue;
      lastImpactT = tp;
      peaks.push({ pt, tp });
    }
    if (!peaks.length && list.length) {
      let bestPt = list[0];
      let bestScore = -1;
      for (const pt of list) {
        const sc = (pt.impact || 0) * 1.5 + (pt.energy || 0) + (pt.length || 0) * 0.01;
        if (sc > bestScore) {
          bestScore = sc;
          bestPt = pt;
        }
      }
      peaks.push({ pt: bestPt, tp: (bestPt.frame + 0.12) / fps });
    }

    for (const { pt, tp } of peaks) {
      const peakW = layer.geometry?.width?.peak || pt.maxWidth || 16;
      const strength = clamp((0.68 + peakW / 48) * clamp(pt.impact || 0.85, 0.72, 1.0), 0.62, 1.08);
      const pan = clamp(((pt.headX ?? render.width * 0.5) / render.width) * 2 - 1, -0.82, 0.82);
      renderPhysicalRecipe(b.L, b.R, physRecipe, {
        tPeak: tp,
        pan,
        energyGain: strength,
        seed: (layer.seed || 7) + pt.frame * 29,
        sr: SR,
        applyReverb: false
      });
      impacts.push({ t: tp, strength });
    }
  }

  // Clean DC highpass + 4x4 Hadamard spatial reverb + warm analog tape glue
  biquadStereo(b.L, b.R, "highpass", 34, 0.707, 0, SR);
  applyFdnReverb4x4(b.L, b.R, 0.24, 0.44, 5200, SR);
  applyTapeSaturation(b.L, b.R, 1.28);
  masterLimit(b.L, b.R, 0.92);
  const peakSec = impacts.length ? impacts.reduce((m, x) => (x.strength > m.strength ? x : m)).t : clipDur * 0.5;
  return { ...b, impacts, peakSec, env: extractEnvelope(b.L, b.R, SR, 441) };
}

export function composeAudio(dry, wired, elementIds) {
  const n = dry.len;
  if (!wired.length && !elementIds.length) return { L: new Float32Array(dry.L), R: new Float32Array(dry.R) };

  const { lowL: subL, lowR: subR, highL: midL, highR: midR } = crossoverSplit(dry.L, dry.R, 180, SR);
  const coreL = new Float32Array(midL), coreR = new Float32Array(midR);

  if (elementIds.length) {
    const blend = clamp(0.22 / Math.sqrt(elementIds.length), 0.12, 0.24);
    const tL = new Float32Array(n), tR = new Float32Array(n);
    for (const id of elementIds) {
      const kit = getElementKit(id);
      if (!kit) continue;
      const c = kit.colorAudio(midL, midR, 0.82);
      const w = 1 / elementIds.length;
      for (let i = 0; i < n; i++) { tL[i] += c.L[i] * w; tR[i] += c.R[i] * w; }
    }
    for (let i = 0; i < n; i++) { coreL[i] = lerp(coreL[i], tL[i], blend); coreR[i] = lerp(coreR[i], tR[i], blend); }
  }

  const meta = { env: dry.env, impacts: dry.impacts, peakSec: dry.peakSec, durationSec: dry.durationSec, seed: 9173 };
  const busL = new Float32Array(n), busR = new Float32Array(n);
  let sends = 0;
  wired.forEach((wt, idx) => {
    const fx = TRAIT_AUDIO_FX[wt.traitId];
    if (!fx) return;
    const ctx = {
      midL, midR, coreL, coreR, subL, subR,
      meta: { ...meta, seed: meta.seed + idx * 131 },
      elemKit: wt.elementId ? getElementKit(wt.elementId) : null,
      params: wt.params || {}
    };
    if (fx.kind === "insert") { fx.apply(ctx); return; }
    const out = fx.apply(ctx);
    if (!out) return;
    sends++;
    const g = out.gain ?? 0.55;
    for (let i = 0; i < n; i++) { busL[i] += out.L[i] * g; busR[i] += out.R[i] * g; }
  });

  if (elementIds.length) {
    const bed = 0.20 / Math.sqrt(elementIds.length), hit = 0.34 / Math.sqrt(elementIds.length);
    elementIds.forEach((id, idx) => {
      const kit = getElementKit(id);
      if (!kit) return;
      addEnvelopeFollowedBed(busL, busR, kit, dry.env, bed, idx * 0.37);
      addElementImpactHits(busL, busR, kit, dry.impacts, hit, meta.seed + 777 + idx * 53);
    });
  }

  const comp = 1 / Math.sqrt(Math.max(1, sends * 0.72 + elementIds.length * 0.25));
  for (const im of dry.impacts) {
    if (im.strength >= 0.7) duckRegion(busL, busR, im.t, Math.min(dry.durationSec, im.t + 0.032), 0.34, SR);
  }
  const L = new Float32Array(n), R = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    L[i] = subL[i] * 1.02 + coreL[i] * 0.92 + busL[i] * comp;
    R[i] = subR[i] * 1.02 + coreR[i] * 0.92 + busR[i] * comp;
  }
  masterLimit(L, R, 0.92);
  return { L, R };
}

export function bakeClipAudio(render, project, registry) {
  // PixelPipeline: no layer has one of the new sound recipes → the sound it always had (pp-classic-audio.js)
  if (!project.layers.some(l => l.audioRecipe)) {
    const a = classicAudio(render, project, registry);
    return { ...a, sfxCheck: auditRenderedAudio(a.wetL, a.wetR, { sr: SR, telemetry: render.telemetry || [], fps: project.fps || 24 }) };
  }
  const t0 = performance.now();
  const dry = buildDryStem(render, project, registry);
  const wired = [];
  const elementIds = new Set();
  const customAudioHooks = [];
  const kitOf = id => registry.get("element", id)?.audioKit || id;

  for (const layer of project.layers) {
    if (layer.hidden) continue;
    if (layer.kind === "body" && layer.bodyId) {
      const bdef = registry.get("body", layer.bodyId);
      if (typeof bdef?.audioFx === "function") customAudioHooks.push({ fn: bdef.audioFx, params: {}, seedOffset: 17 });
    }
    if ((layer.kind === "ribbon" || layer.kind === "curve") && layer.textureId) {
      const tdef = registry.get("texture", layer.textureId);
      if (typeof tdef?.audioFx === "function") customAudioHooks.push({ fn: tdef.audioFx, params: {}, seedOffset: 29 });
    }
    if (layer.elementId) {
      const edef = registry.get("element", layer.elementId);
      if (typeof edef?.audioFx === "function") customAudioHooks.push({ fn: edef.audioFx, params: {}, seedOffset: 43 });
      elementIds.add(kitOf(layer.elementId));
    }
    for (const slot of layer.traits || []) {
      const def = registry.get("trait", slot.traitId);
      if (!def) continue;
      const elId = slot.elementId || layer.elementId || null;
      if (slot.elementId) elementIds.add(kitOf(slot.elementId));
      const p = traitParams(def, slot);
      if (typeof def.audioFx === "function" && !TRAIT_AUDIO_FX[slot.traitId]) {
        customAudioHooks.push({ fn: def.audioFx, params: p, seedOffset: 67 });
      }
      wired.push({ instanceId: `${layer.id}:${slot.instanceId}`, traitId: slot.traitId, elementId: elId ? kitOf(elId) : null, params: p });
    }
  }

  const wet = composeAudio(dry, wired, [...elementIds]);

  // Mix any AI-generated bespoke `audioFx(L, R, ctx)` hooks safely with NaN guard & limiter
  if (customAudioHooks.length) {
    const n = dry.len;
    const busL = new Float32Array(n), busR = new Float32Array(n);
    let activeHooks = 0;
    customAudioHooks.forEach((h, idx) => {
      const cL = new Float32Array(n), cR = new Float32Array(n);
      const seed = 9173 + idx * 197 + h.seedOffset;
      try {
        h.fn(cL, cR, {
          sr: SR,
          durationSec: dry.durationSec,
          impacts: dry.impacts,
          peakSec: dry.peakSec,
          env: dry.env,
          seed,
          rng: mulberry32(seed),
          params: h.params || {}
        });
        let peak = 0;
        for (let i = 0; i < n; i++) {
          const vl = Number.isFinite(cL[i]) ? clamp(cL[i], -2, 2) : 0;
          const vr = Number.isFinite(cR[i]) ? clamp(cR[i], -2, 2) : 0;
          cL[i] = vl; cR[i] = vr;
          const a = Math.max(Math.abs(vl), Math.abs(vr));
          if (a > peak) peak = a;
        }
        if (peak > 1e-4) {
          masterLimit(cL, cR, 0.85);
          for (let i = 0; i < n; i++) { busL[i] += cL[i]; busR[i] += cR[i]; }
          activeHooks++;
        }
      } catch {}
    });
    if (activeHooks > 0) {
      const g = 0.65 / Math.sqrt(activeHooks);
      for (let i = 0; i < n; i++) {
        wet.L[i] = wet.L[i] * 0.72 + busL[i] * g;
        wet.R[i] = wet.R[i] * 0.72 + busR[i] * g;
      }
      masterLimit(wet.L, wet.R, 0.92);
    }
  }

  const sfxCheck = auditRenderedAudio(wet.L, wet.R, {
    sr: SR,
    telemetry: render.telemetry || [],
    fps: project.fps || 24
  });

  return {
    durationSec: dry.durationSec,
    impacts: dry.impacts,
    dryL: dry.L, dryR: dry.R,
    wetL: wet.L, wetR: wet.R,
    dryPeaks: buildWavePeaks(dry.L, dry.R, 160),
    wetPeaks: buildWavePeaks(wet.L, wet.R, 160),
    sfxCheck,
    bakeMs: performance.now() - t0
  };
}
