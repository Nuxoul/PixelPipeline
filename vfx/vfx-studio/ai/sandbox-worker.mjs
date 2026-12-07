/**
 * Isolated Node Worker Thread sandbox for validating AI-generated Pixel VFX ESM plugins.
 * Imports the candidate module from a base64 data URI, runs 3 real render frames on IndexSurface,
 * and verifies zero runtime errors, valid pixel output, and valid contract fields.
 */
import { parentPort, workerData } from "node:worker_threads";
import path from "node:path";
import { pathToFileURL } from "node:url";

// PixelPipeline: the module can also be imported (tests / out/vfxfix/look-check.mjs) for the look
// checks below; the sandbox itself only runs inside a Worker that got workerData.
const { code, kind, sdkCoreDir, customAudio = false } = workerData || {};

// ─────────────────────────────────────────────────────────────────────────────
// PixelPipeline: look checks — does the effect read well next to a game character?
// Frames are "class maps": 0 empty, 1 lit, 2 lit + dark. Messages go back to the AI (English),
// so every message says what was measured, the limit, and how to fix it.
// ─────────────────────────────────────────────────────────────────────────────
export const LOOK_LIMITS = Object.freeze({
  refHeight: 54,        // px — same default as the preview's reference character (app/pp/ref-figure.js)
  maxHeightRatio: 2,    // tallest moment (rows holding the middle 96% of the pixels) vs refHeight
  emptyPx: 8,           // a sampled moment with fewer lit pixels than this counts as empty
  maxEmptyFrac: 0.4,    // share of evenly sampled moments that may be empty
  maxDarkFrac: 0.55,    // share of lit pixels that are the darkest step
  maxLoneFrac: 0.15,    // share of lit pixels with no lit neighbour (8-neighbourhood)
  minLit: 300           // dark / lone shares are only judged when there are enough pixels
});

export function levelsToClass(level) {
  const out = new Uint8Array(level.length);
  for (let i = 0; i < level.length; i++) { const lv = level[i]; out[i] = lv === 0 ? 0 : (lv === 1 ? 2 : 1); }
  return out;
}

// for rendered RGBA (templates / exports): lit = any alpha, dark = perceptual lightness L* < 25
// (L*, not gamma luma: saturated reds / blues are not "dark" just because their luma is low)
const SRGB_LIN = Array.from({ length: 256 }, (_, v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
const DARK_Y = ((25 + 16) / 116) ** 3;   // relative luminance at L* = 25
export function rgbaToClass(rgba) {
  const n = rgba.length >> 2, out = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    if (!rgba[o + 3]) continue;
    const Y = 0.2126 * SRGB_LIN[rgba[o]] + 0.7152 * SRGB_LIN[rgba[o + 1]] + 0.0722 * SRGB_LIN[rgba[o + 2]];
    out[i] = Y < DARK_Y ? 2 : 1;
  }
  return out;
}

export function measureLook(frames, w, h, limits = LOOK_LIMITS) {
  let empty = 0, lit = 0, dark = 0, lone = 0, height = 0, heightAt = -1;
  const rows = new Uint32Array(h);
  frames.forEach((m, fi) => {
    rows.fill(0);
    let n = 0, d = 0, l = 0;
    for (let y = 0; y < h; y++) {
      const r = y * w;
      for (let x = 0; x < w; x++) {
        const c = m[r + x];
        if (!c) continue;
        n++; rows[y]++;
        if (c === 2) d++;
        let nb = false;
        for (let dy = -1; dy <= 1 && !nb; dy++) {
          const yy = y + dy;
          if (yy < 0 || yy >= h) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx;
            if ((dx || dy) && xx >= 0 && xx < w && m[yy * w + xx]) { nb = true; break; }
          }
        }
        if (!nb) l++;
      }
    }
    if (n < limits.emptyPx) { empty++; return; }
    lit += n; dark += d; lone += l;
    const cut = Math.floor(n * 0.02);
    let acc = 0, y0 = 0, y1 = h - 1;
    for (; y0 < h; y0++) { acc += rows[y0]; if (acc > cut) break; }
    acc = 0;
    for (; y1 > 0; y1--) { acc += rows[y1]; if (acc > cut) break; }
    const hh = y1 - y0 + 1;
    if (hh > height) { height = hh; heightAt = fi; }
  });
  const r3 = v => Math.round(v * 1000) / 1000;
  return {
    frames: frames.length, empty, emptyFrac: r3(empty / Math.max(1, frames.length)),
    height, heightAt, lit, darkFrac: r3(lit ? dark / lit : 0), loneFrac: r3(lit ? lone / lit : 0)
  };
}

export function lookIssues(m, limits = LOOK_LIMITS, what = "body draw()") {
  const out = [];
  const pct = v => `${Math.round(v * 100)}%`;
  const maxH = Math.round(limits.refHeight * limits.maxHeightRatio);
  if (m.height > maxH) {
    out.push(`${what} is too big next to a ${limits.refHeight}px-tall game character: its main mass is ${m.height}px tall (limit ${maxH}px = ${limits.maxHeightRatio}x the character). Shrink radii / lengths so the bulk stays within about ${Math.round(maxH * 0.8)}px`);
  }
  if (m.emptyFrac > limits.maxEmptyFrac) {
    out.push(`${what} is empty in ${m.empty} of ${m.frames} evenly spaced moments over durationSec (limit ${pct(limits.maxEmptyFrac)}): dead time. Shorten durationSec or keep the effect visible from start to end`);
  }
  if (m.lit >= limits.minLit && m.darkFrac > limits.maxDarkFrac) {
    out.push(`${pct(m.darkFrac)} of the lit pixels are the darkest step (lv=1) (limit ${pct(limits.maxDarkFrac)}): it reads as a muddy dark blob in game. Keep lv=1 for thin rims only; fill with lv 2..4 and put lv 5..6 hot cores inside`);
  }
  if (m.lit >= limits.minLit && m.loneFrac > limits.maxLoneFrac) {
    out.push(`${pct(m.loneFrac)} of the lit pixels are lone single pixels with no lit neighbour (limit ${pct(limits.maxLoneFrac)}): noisy speckle that flickers in game. Draw sparks as 2-3px clusters or short lines, or use fewer of them`);
  }
  return out;
}

function rewriteImportsForSandbox(src) {
  const baseUrl = pathToFileURL(sdkCoreDir + path.sep).href;
  return src.replace(
    /(from\s+["'])(?:\/sdk\/core\/|\.\.\/\.\.\/sdk\/core\/|\.\.\/\.\.\/core\/)([a-zA-Z0-9_-]+\.js)(["'])/g,
    (_, pre, file, post) => `${pre}${baseUrl}${file}${post}`
  );
}

async function run() {
  const { IndexSurface } = await import(pathToFileURL(path.join(sdkCoreDir, "index-surface.js")).href);
  const { mulberry32 } = await import(pathToFileURL(path.join(sdkCoreDir, "math.js")).href);

  const rewritten = rewriteImportsForSandbox(code);
  const dataUrl = `data:text/javascript;base64,${Buffer.from(rewritten, "utf8").toString("base64")}`;
  const mod = await import(dataUrl);
  const asset = mod.default;

  if (!asset || typeof asset !== "object") {
    throw new Error("Module must `export default { ... }` an asset object");
  }
  if (!asset.id || typeof asset.id !== "string") throw new Error("Missing string `id`");
  if (!asset.name || typeof asset.name !== "string") throw new Error("Missing string `name`");

  const surf = new IndexSurface(128, 128);
  const countNonZero = () => {
    let n = 0;
    for (let i = 0; i < surf.level.length; i++) if (surf.level[i] > 0) n++;
    return n;
  };

  let maxPixels = 0;
  let lookStats; // PixelPipeline: look-check numbers for body assets (returned in meta)

  if (kind === "body") {
    if (typeof asset.draw !== "function") throw new Error("body asset must implement `draw(surf, t)`");
    const dur = Math.max(0.2, Number(asset.durationSec) || 0.8);
    const snapshots = [];
    let maxHighlight = 0;
    let activeFrames = 0;
    let peakInsideRatio = 1;
    let peakCx = 64, peakCy = 64;
    const W = surf.w, H = surf.h;
    for (const frac of [0.12, 0.28, 0.45, 0.62, 0.82]) {
      surf.clear();
      const tele = asset.draw(surf, dur * frac);
      let px = 0, hi = 0, inside = 0, sumX = 0, sumY = 0;
      for (let y = 0; y < H; y++) {
        const row = y * W;
        const inY = y >= 3 && y < H - 3;
        for (let x = 0; x < W; x++) {
          const lv = surf.level[row + x];
          if (lv > 0) {
            px++;
            sumX += x;
            sumY += y;
            if (lv >= 5) hi++;
            if (inY && x >= 3 && x < W - 3) inside++;
          }
        }
      }
      if (px >= 40) activeFrames++;
      if (px > maxPixels) {
        maxPixels = px;
        peakInsideRatio = px > 0 ? inside / px : 1;
        peakCx = px > 0 ? sumX / px : 64;
        peakCy = px > 0 ? sumY / px : 64;
      }
      if (hi > maxHighlight) maxHighlight = hi;
      snapshots.push(surf.level.slice());
      if (tele && (Number.isNaN(tele.headX) || Number.isNaN(tele.headY))) {
        throw new Error("draw() returned NaN in telemetry");
      }
    }
    if (maxPixels < 220) {
      throw new Error(`body draw() silhouette is too tiny/sparse (peak=${maxPixels}px, need >= 220px); build bold volumetric shapes with surf.poly()/surf.quadRibbon()/surf.ring()`);
    }
    if (maxHighlight < 24) {
      throw new Error(`body draw() lacks bright highlight contrast (peak lv>=5 is ${maxHighlight}px); add lv=5..6 hot cores/edges and surf.glint()`);
    }
    if (activeFrames < 2) {
      throw new Error(`body draw() is visible in only ${activeFrames}/5 sampled frames; ensure animation spans anticipation, peak strike, and dissolve`);
    }
    if (peakInsideRatio < 0.35 || peakCx < 12 || peakCx > W - 12 || peakCy < 12 || peakCy > H - 12) {
      throw new Error("body draw() is mostly clipped at the edge of the 128x128 stage; center main shapes near (64, 64)");
    }
    let frameDiff = 0;
    for (let i = 0; i < snapshots[0].length; i++) {
      if (
        snapshots[0][i] !== snapshots[2][i]
        || snapshots[1][i] !== snapshots[3][i]
        || snapshots[2][i] !== snapshots[4][i]
      ) frameDiff++;
    }
    if (frameDiff < 40) throw new Error(`body draw() barely animates across frames (diff=${frameDiff}px); must animate clearly over time \`t\``);
    // PixelPipeline: look checks over 12 evenly spaced moments (size vs. a 54px character, dead time, dark, speckle)
    const lookFrames = [];
    for (let i = 0; i < 12; i++) {
      surf.clear();
      asset.draw(surf, dur * (i + 0.5) / 12);
      lookFrames.push(levelsToClass(surf.level));
    }
    lookStats = measureLook(lookFrames, W, H);
    const look = lookIssues(lookStats);
    if (look.length) throw new Error(look.join("; "));
  } else if (kind === "texture") {
    if (typeof asset.sample !== "function") throw new Error("texture asset must implement `sample(ctx)`");
    if (typeof asset.timeline !== "function") throw new Error("texture asset must implement `timeline(life, revealFrac)`");
    const tl = asset.timeline(0.45, 0.5);
    if (!tl || typeof tl !== "object") throw new Error("timeline() must return an object");
    let hits = 0;
    for (let si = 0; si <= 20; si++) {
      for (let vi = 0; vi <= 10; vi++) {
        const lv = asset.sample({
          s: si / 20, v: vi / 10, rel: si / 20, cross: vi / 10,
          life: 0.45, erode: 0.1, reveal: 1, seed: 101
        });
        if (lv > 0) hits++;
      }
    }
    maxPixels = hits;
    if (hits < 12) throw new Error(`texture sample() produced too few lit samples (${hits})`);
  } else if (kind === "trait") {
    if (typeof asset.apply !== "function") throw new Error("trait asset must implement `apply(surf, ctx, params)`");
    if (!["trail", "surface", "deform", "overlay"].includes(asset.stage)) {
      throw new Error(`trait stage must be trail|surface|deform|overlay, got "${asset.stage}"`);
    }
    const params = {};
    for (const [k, spec] of Object.entries(asset.params || {})) params[k] = spec?.value ?? 1;
    const state = {};
    let maxDiff = 0;
    for (let f = 0; f < 3; f++) {
      surf.clear();
      surf.disk(64, 64, 14, 5, 1, 0);
      surf.computeFields(10);
      const before = surf.level.slice();
      asset.apply(surf, {
        frame: f + 5, life: (f + 1) / 4, impact: f === 1 ? 1 : 0, seed: 101,
        tele: { headX: 74, headY: 64 }, stage: { width: 128, height: 128 },
        element: null, state, rng: mulberry32(101 + f * 79)
      }, params);
      let diff = 0;
      for (let i = 0; i < before.length; i++) if (surf.level[i] !== before[i]) diff++;
      if (diff > maxDiff) maxDiff = diff;
      maxPixels = Math.max(maxPixels, countNonZero());
    }
    if (maxPixels < 16) throw new Error("trait apply() cleared the entire surface");
    if (maxDiff < 12) throw new Error(`trait apply() had almost no visual effect (changed only ${maxDiff} pixels)`);
  } else if (kind === "element") {
    if (typeof asset.decorate !== "function") throw new Error("element asset must implement `decorate(surf, pts, ctx)`");
    let added = 0;
    for (let f = 0; f < 2; f++) {
      surf.clear();
      surf.disk(64, 64, 14, 5, 1, 0);
      surf.computeFields(10);
      const before = countNonZero();
      asset.decorate(surf, surf.edgePoints, {
        frame: f + 5, life: 0.5, impact: 0.5, seed: 101,
        tele: { headX: 74, headY: 64 }, stage: { width: 128, height: 128 },
        rng: mulberry32(31 + f * 97)
      });
      const after = countNonZero();
      added = Math.max(added, after - before);
      maxPixels = Math.max(maxPixels, after);
    }
    if (added < 4) throw new Error(`element decorate() added too few pixels (${added})`);
  } else {
    throw new Error(`Unsupported sandbox kind: ${kind}`);
  }

  let audioPeak = 0;
  if (customAudio && typeof asset.audioFx !== "function") {
    throw new Error("customAudio is enabled: asset must implement `audioFx(L, R, ctx)`");
  }
  if (typeof asset.audioFx === "function") {
    const sr = 44100;
    const durSec = 0.6;
    const n = Math.floor(sr * durSec);
    const L = new Float32Array(n), R = new Float32Array(n);
    const env = new Float32Array(60);
    for (let i = 0; i < env.length; i++) env[i] = Math.sin((i / env.length) * Math.PI);
    asset.audioFx(L, R, {
      sr,
      durationSec: durSec,
      impacts: [{ t: 0.25, strength: 0.9, pan: 0 }],
      peakSec: 0.25,
      env,
      seed: 9173,
      rng: mulberry32(9173),
      params: {}
    });
    for (let i = 0; i < n; i++) {
      if (!Number.isFinite(L[i]) || !Number.isFinite(R[i])) {
        throw new Error(`audioFx() produced NaN/Infinity at sample ${i}`);
      }
      const a = Math.max(Math.abs(L[i]), Math.abs(R[i]));
      if (a > audioPeak) audioPeak = a;
    }
    if (audioPeak < 0.008) {
      throw new Error(`audioFx() produced silence (peak=${audioPeak.toFixed(5)})`);
    }
  }

  parentPort.postMessage({
    ok: true,
    meta: {
      id: asset.id,
      type: kind,
      name: asset.name,
      description: asset.description || "",
      archetype: asset.archetype || undefined,
      durationSec: asset.durationSec || undefined,
      stage: asset.stage || undefined,
      audioKit: asset.audioKit || undefined,
      audio: asset.audio || undefined,
      params: asset.params || undefined,
      hasCustomAudio: typeof asset.audioFx === "function",
      audioPeak: Number(audioPeak.toFixed(3)),
      maxPixels,
      look: lookStats
    }
  });
}

if (parentPort && workerData) { // PixelPipeline: only run as the sandbox Worker (importable for tests)
  run().catch(err => {
    const msg = err?.name && err?.message ? `${err.name}: ${err.message}` : String(err?.message || err);
    parentPort.postMessage({ ok: false, error: msg });
  });
}
