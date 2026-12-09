/**
 * Turn an AI "pixel-art style" picture into real pixel art. Pure functions on RGBA arrays
 * (Uint8Array / Uint8ClampedArray, 4 bytes per pixel) — runs in the browser and in Node.
 *
 * Steps (all optional except sampling):
 *   1. detectGrid      find the size of one "fake pixel" (pitch) and where the grid starts
 *   2. sampleCells     one output pixel per grid cell, by majority colour of the cell's centre
 *   3. removeBackground flood-fill the solid background from the borders
 *   4. palette         reduce to N colours (median cut + k-means) or snap to a fixed palette
 *   5. cleanOrphans    drop isolated single pixels
 *   6. outline         add a 1-pixel outline
 *   7. crop / canvas   trim to content, optionally place on a fixed-size canvas
 */
import { hexToRgb, rgbToHex } from "./palettes.js";

// ─── grid detection ────────────────────────────────────────────────────────────

function profiles(rgba, W, H) {
  const col = new Float64Array(W), row = new Float64Array(H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      if (x > 0) {
        const j = i - 4;
        col[x] += Math.abs(rgba[i] - rgba[j]) + Math.abs(rgba[i + 1] - rgba[j + 1]) + Math.abs(rgba[i + 2] - rgba[j + 2]) + Math.abs(rgba[i + 3] - rgba[j + 3]);
      }
      if (y > 0) {
        const j = i - W * 4;
        row[y] += Math.abs(rgba[i] - rgba[j]) + Math.abs(rgba[i + 1] - rgba[j + 1]) + Math.abs(rgba[i + 2] - rgba[j + 2]) + Math.abs(rgba[i + 3] - rgba[j + 3]);
      }
    }
  }
  return { col, row };
}

// Share of the boundary "energy" that sits on a comb of lines every p pixels starting at o.
function captured(e, total, p, o) {
  let s = 0;
  const n = e.length;
  for (let line = o; line < n; line += p) {
    const k0 = Math.max(1, Math.ceil(line - 0.75)), k1 = Math.min(n - 1, Math.floor(line + 0.75));
    for (let k = k0; k <= k1; k++) s += e[k];
  }
  return s / total;
}

function bestOffsetFrac(e, total, p, step) {
  let best = -1, bo = 0;
  for (let o = 0; o < p; o += step) {
    const f = captured(e, total, p, o);
    if (f > best) { best = f; bo = o; }
  }
  return { frac: best, offset: bo };
}

/**
 * Period of the boundary pattern in one direction. Returns { pitch, offset, ratio, frac } or null.
 * Real boundaries sit on a comb of lines every `pitch` pixels: combs at pitch/2, pitch/3 … catch the
 * same boundaries with more lines, combs at 2×pitch catch only half of them.
 */
function periodFromProfile(prof, minP, maxP) {
  const n = prof.length;
  const sorted = Array.from(prof.subarray(1)).sort((a, b) => a - b);
  const floor = sorted[Math.floor(sorted.length * 0.4)] || 0;
  const e = new Float64Array(n);
  let total = 0, peak = 0;
  for (let i = 1; i < n; i++) { e[i] = Math.max(0, prof[i] - floor); total += e[i]; peak = Math.max(peak, e[i]); }
  if (total <= 0 || peak <= 0) return null;
  // very wide pictures (strips): with hundreds of grid lines a coarse pitch step drifts off the grid,
  // so search on the busiest 1024-px window first and fine-tune on the whole profile afterwards
  let se = e, sTotal = total;
  const WIN = 1024;
  if (n > WIN * 1.25) {
    let sum = 0, best = -1, bx = 0;
    for (let i = 0; i < n; i++) {
      sum += e[i];
      if (i >= WIN) sum -= e[i - WIN];
      if (i >= WIN - 1 && sum > best) { best = sum; bx = i - WIN + 1; }
    }
    se = new Float64Array(WIN + 1);
    se.set(e.subarray(bx, bx + WIN), 1);
    sTotal = Math.max(1e-9, best);
  }
  const cands = [];
  for (let p = minP; p <= maxP; p *= 1.004) {
    const r = bestOffsetFrac(se, sTotal, p, Math.max(0.25, p / 40));
    cands.push({ p, frac: r.frac, offset: r.offset });
  }
  if (!cands.length) return null;
  // frac alone ties pitch with pitch/2, pitch/3 …; frac / line-density ties pitch with 2×pitch, 3×pitch …
  // frac² × pitch beats both neighbours by about 2×
  const score = c => c.frac * c.frac * c.p;
  let pick = cands[0];
  for (const c of cands) if (score(c) > score(pick)) pick = c;
  let best = { ...pick, frac: bestOffsetFrac(e, total, pick.p, 0.25).frac };
  // step small enough that the comb drifts < 1/4 px over the whole length
  const fine = Math.max(0.0005, Math.min(pick.p / 4000, (0.25 * pick.p) / n));
  for (let p = pick.p * 0.97; p <= pick.p * 1.03; p += fine) {
    const r = bestOffsetFrac(e, total, p, 0.25);
    const c = { p, frac: r.frac, offset: r.offset };
    if (score(c) > score(best)) best = c;
  }
  // how much better than a random comb of the same density (window 1.5 px per line)
  const chance = Math.min(1, 1.5 / best.p);
  return { pitch: best.p, offset: best.offset % best.p, ratio: best.frac / chance, frac: best.frac };
}

/**
 * Find the fake-pixel grid. Returns { pitchX, pitchY, offsetX, offsetY, confidence, found }.
 * `found` is false when the picture has no clear grid (then use a manual pixel size).
 */
export function detectGrid(rgba, W, H, { minPitch = 2, maxPitch = 0 } = {}) {
  const { col, row } = profiles(rgba, W, H);
  const maxP = maxPitch || Math.max(minPitch + 1, Math.floor(Math.min(W, H) / 6));
  const gx = periodFromProfile(col, minPitch, maxP);
  const gy = periodFromProfile(row, minPitch, maxP);
  const ok = g => g && g.ratio >= 3 && g.frac >= 0.4;
  let pitchX = ok(gx) ? gx.pitch : 0, pitchY = ok(gy) ? gy.pitch : 0;
  if (pitchX && pitchY) {
    // pixel art pixels are square: pick the pitch that fits BOTH directions best (fixes 2× / ½ picks)
    const fit = (prof, p) => {
      let total = 0;
      for (let i = 1; i < prof.length; i++) total += prof[i];
      return total > 0 ? bestOffsetFrac(prof, total, p, 0.25).frac : 0;
    };
    const cands = [pitchX, pitchY, (pitchX + pitchY) / 2];
    let best = cands[0], bs = -1;
    for (const p of cands) {
      const fx = fit(col, p), fy = fit(row, p);
      const sc = fx * fx * fy * fy * p;
      if (sc > bs) { bs = sc; best = p; }
    }
    pitchX = pitchY = best;
  } else if (pitchX && !pitchY) pitchY = pitchX;
  else if (pitchY && !pitchX) pitchX = pitchY;
  if (!pitchX) return { found: false, pitchX: 0, pitchY: 0, offsetX: 0, offsetY: 0, confidence: Math.max(gx?.ratio || 0, gy?.ratio || 0) };
  const offsetFor = (prof, p) => {
    let total = 0;
    for (let i = 1; i < prof.length; i++) total += prof[i];
    return total > 0 ? bestOffsetFrac(prof, total, p, 0.25).offset : 0;
  };
  return { found: true, pitchX, pitchY, offsetX: offsetFor(col, pitchX), offsetY: offsetFor(row, pitchY), confidence: Math.min(gx?.ratio || 99, gy?.ratio || 99) };
}

/**
 * Pixel size from the lengths of same-colour runs (rows and columns). AI "pixel art" often has pixels of
 * uneven size, so the comb in detectGrid finds nothing; the most common run length is still the pixel size.
 * Returns 0 when the picture has no clear blocks.
 */
export function estimatePitchByRuns(rgba, W, H) {
  const maxRun = Math.max(8, Math.floor(Math.min(W, H) / 4));
  const hist = new Float64Array(maxRun + 2);
  const same = (i, j) => {
    const ai = rgba[i + 3] >= 128, aj = rgba[j + 3] >= 128;
    if (ai !== aj) return false;
    if (!ai) return true;
    return Math.abs(rgba[i] - rgba[j]) + Math.abs(rgba[i + 1] - rgba[j + 1]) + Math.abs(rgba[i + 2] - rgba[j + 2]) < 60;
  };
  const step = Math.max(1, Math.floor(Math.min(W, H) / 400));
  let runs = 0;
  const end = (run, opaque) => { if (opaque && run >= 3 && run <= maxRun) { hist[run]++; runs++; } };
  for (let y = 0; y < H; y += step) {
    let run = 1;
    for (let x = 1; x < W; x++) {
      const i = (y * W + x) * 4;
      if (same(i, i - 4)) run++; else { end(run, rgba[i - 1] >= 128); run = 1; }
    }
  }
  for (let x = 0; x < W; x += step) {
    let run = 1;
    for (let y = 1; y < H; y++) {
      const i = (y * W + x) * 4, j = i - W * 4;
      if (same(i, j)) run++; else { end(run, rgba[j + 3] >= 128); run = 1; }
    }
  }
  if (runs < 40) return 0;
  // smooth (±12 %) and take the first strong peak: runs of 2, 3 … pixels make smaller peaks further right
  const sm = new Float64Array(maxRun + 2);
  let top = 0;
  for (let n = 3; n <= maxRun; n++) {
    const r = Math.max(1, Math.round(n * 0.12));
    let s = 0;
    for (let k = Math.max(3, n - r); k <= Math.min(maxRun, n + r); k++) s += hist[k];
    sm[n] = s / (2 * r + 1);
    top = Math.max(top, sm[n]);
  }
  if (top <= 0) return 0;
  let peak = 0;
  for (let n = 4; n < maxRun; n++) {
    if (sm[n] >= top * 0.45 && sm[n] >= sm[n - 1] && sm[n] >= sm[n + 1]) { peak = n; break; }
  }
  if (!peak) return 0;
  // weighted mean around the peak
  let sw = 0, sx = 0;
  for (let k = Math.round(peak * 0.85); k <= Math.round(peak * 1.15); k++) { sw += hist[k] || 0; sx += (hist[k] || 0) * k; }
  // runs are counted between colour changes, so a run of 1 pixel ≈ the pixel size; real blocks are rarely shorter
  return sw > 0 ? sx / sw : peak;
}

/**
 * Cell boundaries along one axis: start from the regular comb (pitch, offset) and move each line to the
 * strongest colour edge near where it is expected. Handles AI pictures whose pixels are not all the same size.
 * Returns the sorted boundary positions, first 0 and last n.
 */
export function gridLines(prof, pitch, offset, n, { strength = 0.3, window = 0.35 } = {}) {
  const sorted = Array.from(prof.subarray(1)).sort((a, b) => a - b);
  const floor = sorted[Math.floor(sorted.length * 0.4)] || 0;
  const e = new Float64Array(n + 1);
  for (let i = 1; i < n; i++) e[i] = Math.max(0, prof[i] - floor);
  // how strong a real boundary is: median of the best value near each comb line
  const peaks = [];
  for (let l = ((offset % pitch) + pitch) % pitch; l < n; l += pitch) {
    let b = 0;
    for (let k = Math.max(1, Math.floor(l - 1)); k <= Math.min(n - 1, Math.ceil(l + 1)); k++) b = Math.max(b, e[k]);
    if (b > 0) peaks.push(b);
  }
  peaks.sort((a, b) => a - b);
  const thr = peaks.length ? peaks[peaks.length >> 1] * strength : Infinity;
  const win = pitch * window;
  const snap = exp => {
    let best = 0, bi = exp;
    for (let k = Math.max(1, Math.ceil(exp - win)); k <= Math.min(n - 1, Math.floor(exp + win)); k++) {
      // prefer the edge nearest to where we expect it when two are about as strong
      const v = e[k] * (1 - 0.3 * Math.abs(k - exp) / win);
      if (v > best) { best = v; bi = k; }
    }
    return best >= thr ? bi : exp;
  };
  const lines = [];
  let x = ((offset % pitch) + pitch) % pitch;
  if (x < 1) x += pitch;
  x = snap(x);
  while (x < n - pitch * 0.5) {
    lines.push(x);
    const next = snap(x + pitch);
    x = next <= x + pitch * 0.5 ? x + pitch : next;
  }
  // first / last partial cells only count when they are at least half a pixel
  const out = [];
  if (!lines.length || lines[0] >= pitch * 0.5) out.push(0);
  out.push(...lines);
  if (n - out[out.length - 1] >= pitch * 0.5) out.push(n);
  else out[out.length - 1] = n;
  if (out.length < 2) return [0, n];
  return out;
}

/**
 * One output pixel per cell between the given boundaries (majority colour of the cell centre).
 * adapt: AI pixels are often a bit off the grid; also try the window moved by a quarter cell each way and
 * keep the one that is most one colour, so a cell lands on the AI pixel it mostly covers.
 */
export function sampleCellsAt(rgba, W, H, xs, ys, { inset = 0.25, adapt = true, reach = 0.25 } = {}) {
  const cw = xs.length - 1, ch = ys.length - 1;
  const out = new Uint8ClampedArray(cw * ch * 4);
  const counts = new Map();
  const keyAt = i => (rgba[i + 3] >= 128 ? (((rgba[i] >> 3) << 10) | ((rgba[i + 1] >> 3) << 5) | (rgba[i + 2] >> 3)) : -2);
  const win = (x0, x1, y0, y1) => {
    counts.clear();
    let bestKey = -1, bestN = 0, n = 0;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = (y * W + x) * 4, key = keyAt(i);
        let c = counts.get(key);
        if (!c) { c = { n: 0, r: 0, g: 0, b: 0 }; counts.set(key, c); }
        c.n++; c.r += rgba[i]; c.g += rgba[i + 1]; c.b += rgba[i + 2]; n++;
        if (c.n > bestN) { bestN = c.n; bestKey = key; }
      }
    }
    const c = counts.get(bestKey);
    return n ? { key: bestKey, share: bestN / n, r: c.r / c.n, g: c.g / c.n, b: c.b / c.n } : null;
  };
  const shifts = [[0, 0]];
  if (adapt) {
    const steps = reach > 0.3 ? [-reach, -reach / 2, 0, reach / 2, reach] : [-reach, 0, reach];
    for (const sy of steps) for (const sx of steps) if (sx || sy) shifts.push([sx, sy]);
    shifts.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));   // nearest windows first: they win ties
  }
  for (let cy = 0; cy < ch; cy++) {
    const ph = ys[cy + 1] - ys[cy];
    for (let cx = 0; cx < cw; cx++) {
      const pw = xs[cx + 1] - xs[cx];
      let best = null;
      for (const [sx, sy] of shifts) {
        const ax = xs[cx] + sx * pw, ay = ys[cy] + sy * ph;
        const xi0 = Math.max(0, Math.floor(ax + pw * inset)), xi1 = Math.min(W, Math.max(Math.floor(ax + pw * inset) + 1, Math.ceil(ax + pw - pw * inset)));
        const yi0 = Math.max(0, Math.floor(ay + ph * inset)), yi1 = Math.min(H, Math.max(Math.floor(ay + ph * inset) + 1, Math.ceil(ay + ph - ph * inset)));
        if (xi1 <= xi0 || yi1 <= yi0) continue;
        const r = win(xi0, xi1, yi0, yi1);
        // the centre window wins ties; a moved one must be clearly more one colour
        if (r && (!best || r.share > best.share + (best.centre ? 0.15 : 0.02))) best = { ...r, centre: sx === 0 && sy === 0 };
        if (best?.centre && best.share >= 0.9) break;
      }
      if (!best || best.key === -2) continue;
      const o = (cy * cw + cx) * 4;
      out[o] = best.r; out[o + 1] = best.g; out[o + 2] = best.b; out[o + 3] = 255;
    }
  }
  return { rgba: out, w: cw, h: ch };
}

/**
 * Find the grid (regular comb first, then the run-length estimate) and sample it with boundaries snapped
 * to the real colour edges. opts.pixelSize: a number to force the pixel size. Returns { rgba, w, h, grid }.
 */
export function sampleGrid(rgba, W, H, { pixelSize = 0, snap = true, lines = {}, sample = {} } = {}) {
  let grid;
  const p0 = Number(pixelSize) > 0 ? Number(pixelSize) : 0;
  if (p0) {
    const auto = detectGrid(rgba, W, H, { minPitch: Math.max(1.5, p0 * 0.97), maxPitch: p0 * 1.03 + 0.01 });
    grid = { found: true, pitchX: p0, pitchY: p0, offsetX: auto.found ? auto.offsetX % p0 : 0, offsetY: auto.found ? auto.offsetY % p0 : 0, confidence: auto.confidence, manual: true };
  } else {
    grid = detectGrid(rgba, W, H);
    if (!grid.found) {
      const p = estimatePitchByRuns(rgba, W, H);
      if (p >= 2) {
        const auto = detectGrid(rgba, W, H, { minPitch: Math.max(1.5, p * 0.9), maxPitch: p * 1.1 + 0.01 });
        const q = auto.found ? auto.pitchX : p;
        grid = { found: true, estimated: true, pitchX: q, pitchY: q, offsetX: auto.found ? auto.offsetX % q : 0, offsetY: auto.found ? auto.offsetY % q : 0, confidence: auto.confidence };
      }
    }
  }
  if (!grid.found) return { ...sampleCells(rgba, W, H, grid), grid };
  if (!snap) return { ...sampleCells(rgba, W, H, grid), grid };
  const { col, row } = profiles(rgba, W, H);
  // no phase from the comb (AI pixels of uneven size): start the cells at the picture's first real edge (the figure's outline),
  // not at the corner of the picture. From the corner the lines run across empty background with nothing to hold on to and
  // reach the top / left of the figure out of step: the outline there was split between two cells and went missing
  const phase = (prof, p, o) => (grid.offsetKnown === false || (!o && (grid.estimated || grid.manual)) ? firstEdge(prof, p) : o);
  const xs = gridLines(col, grid.pitchX, phase(col, grid.pitchX, grid.offsetX), W, lines);
  const ys = gridLines(row, grid.pitchY, phase(row, grid.pitchY, grid.offsetY), H, lines);
  return { ...sampleCellsAt(rgba, W, H, xs, ys, sample), grid: { ...grid, snapped: true } };
}

/** where the first strong colour edge of a profile is (the outside of the figure), as a phase for cells of size p */
function firstEdge(prof, p) {
  let max = 0;
  for (let i = 1; i < prof.length; i++) if (prof[i] > max) max = prof[i];
  for (let i = 1; i < prof.length; i++) if (prof[i] >= max * 0.2) return i % p;
  return 0;
}

// ─── sampling ──────────────────────────────────────────────────────────────────

/** One output pixel per grid cell: majority colour of the cell centre (edges ignored). */
export function sampleCells(rgba, W, H, { pitchX, pitchY, offsetX = 0, offsetY = 0 }, { inset = 0.25 } = {}) {
  // only cells whose centre lies inside the picture
  let sx = offsetX - pitchX * Math.ceil(offsetX / pitchX);
  let sy = offsetY - pitchY * Math.ceil(offsetY / pitchY);
  if (sx + pitchX / 2 < 0) sx += pitchX;
  if (sy + pitchY / 2 < 0) sy += pitchY;
  const cw = Math.max(1, Math.floor((W - sx - pitchX / 2) / pitchX) + 1);
  const ch = Math.max(1, Math.floor((H - sy - pitchY / 2) / pitchY) + 1);
  const out = new Uint8ClampedArray(cw * ch * 4);
  const counts = new Map();
  for (let cy = 0; cy < ch; cy++) {
    const y0 = sy + cy * pitchY;
    const yi0 = Math.max(0, Math.floor(y0 + pitchY * inset)), yi1 = Math.min(H, Math.ceil(y0 + pitchY * (1 - inset)));
    for (let cx = 0; cx < cw; cx++) {
      const x0 = sx + cx * pitchX;
      const xi0 = Math.max(0, Math.floor(x0 + pitchX * inset)), xi1 = Math.min(W, Math.ceil(x0 + pitchX * (1 - inset)));
      const o = (cy * cw + cx) * 4;
      if (xi1 <= xi0 || yi1 <= yi0) continue;
      counts.clear();
      let bestKey = -1, bestN = 0;
      for (let y = yi0; y < yi1; y++) {
        for (let x = xi0; x < xi1; x++) {
          const i = (y * W + x) * 4;
          const a = rgba[i + 3] >= 128 ? 1 : 0;
          const key = a ? (((rgba[i] >> 3) << 10) | ((rgba[i + 1] >> 3) << 5) | (rgba[i + 2] >> 3)) : -2;
          let e = counts.get(key);
          if (!e) { e = { n: 0, r: 0, g: 0, b: 0 }; counts.set(key, e); }
          e.n++; e.r += rgba[i]; e.g += rgba[i + 1]; e.b += rgba[i + 2];
          if (e.n > bestN) { bestN = e.n; bestKey = key; }
        }
      }
      if (bestKey === -2) continue; // transparent
      const e = counts.get(bestKey);
      out[o] = e.r / e.n; out[o + 1] = e.g / e.n; out[o + 2] = e.b / e.n; out[o + 3] = 255;
    }
  }
  return { rgba: out, w: cw, h: ch };
}

// ─── background ────────────────────────────────────────────────────────────────

const dist2 = (r1, g1, b1, r2, g2, b2) => {
  const dr = r1 - r2, dg = g1 - g2, db = b1 - b2;
  return 2 * dr * dr + 4 * dg * dg + 3 * db * db;
};

// CIE Lab: "are these two colours the same to the eye?" (skin vs light gold differ mostly in blue, which the
// quick RGB distance above undervalues)
const labCache = new Map();
function toLab(r, g, b) {
  const key = (r << 16) | (g << 8) | b;
  let v = labCache.get(key);
  if (v) return v;
  const lin = c => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const R = lin(r), G = lin(g), B = lin(b);
  const f = t => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const X = f((R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047), Y = f(R * 0.2126 + G * 0.7152 + B * 0.0722), Z = f((R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883);
  v = [116 * Y - 16, 500 * (X - Y), 200 * (Y - Z)];
  if (labCache.size > 200000) labCache.clear();
  labCache.set(key, v);
  return v;
}
/** squared ΔE (CIE76) */
function deltaE2(r1, g1, b1, r2, g2, b2) {
  const a = toLab(Math.round(r1), Math.round(g1), Math.round(b1)), c = toLab(Math.round(r2), Math.round(g2), Math.round(b2));
  return (a[0] - c[0]) ** 2 + (a[1] - c[1]) ** 2 + (a[2] - c[2]) ** 2;
}

/** Flood-fill the solid background from the borders. mode: "auto" | "none" */
export function removeBackground(img, w, h, { mode = "auto", tolerance = 40 } = {}) {
  const d = img;
  if (mode === "none") return { removed: 0, color: null };
  // already transparent around the border? nothing to do
  let borderN = 0, borderClear = 0;
  const border = [];
  for (let x = 0; x < w; x++) { border.push(x, (h - 1) * w + x); }
  for (let y = 1; y < h - 1; y++) { border.push(y * w, y * w + w - 1); }
  const freq = new Map();
  for (const p of border) {
    borderN++;
    if (d[p * 4 + 3] < 128) { borderClear++; continue; }
    const key = ((d[p * 4] >> 4) << 8) | ((d[p * 4 + 1] >> 4) << 4) | (d[p * 4 + 2] >> 4);
    freq.set(key, (freq.get(key) || 0) + 1);
  }
  if (borderClear / borderN > 0.6) return { removed: 0, color: null };
  let key = -1, n = 0;
  for (const [k, c] of freq) if (c > n) { n = c; key = k; }
  if (key < 0) return { removed: 0, color: null };
  // average the actual border colours in that bucket
  let r = 0, g = 0, b = 0, m = 0;
  for (const p of border) {
    const i = p * 4;
    if (d[i + 3] < 128) continue;
    const k = ((d[i] >> 4) << 8) | ((d[i + 1] >> 4) << 4) | (d[i + 2] >> 4);
    if (k === key) { r += d[i]; g += d[i + 1]; b += d[i + 2]; m++; }
  }
  r /= m; g /= m; b /= m;
  const tol2 = tolerance * tolerance * 9;
  const seen = new Uint8Array(w * h);
  const stack = [];
  for (const p of border) stack.push(p);
  let removed = 0;
  while (stack.length) {
    const p = stack.pop();
    if (seen[p]) continue;
    seen[p] = 1;
    const i = p * 4;
    if (d[i + 3] >= 128 && dist2(d[i], d[i + 1], d[i + 2], r, g, b) > tol2) continue;
    if (d[i + 3] !== 0) { d[i + 3] = 0; removed++; }
    const x = p % w, y = (p / w) | 0;
    if (x > 0) stack.push(p - 1);
    if (x < w - 1) stack.push(p + 1);
    if (y > 0) stack.push(p - w);
    if (y < h - 1) stack.push(p + w);
  }
  return { removed, color: rgbToHex([r, g, b]) };
}

// ─── palette ───────────────────────────────────────────────────────────────────

function opaqueColors(img) {
  const out = [];
  for (let i = 0; i < img.length; i += 4) if (img[i + 3] >= 128) out.push([img[i], img[i + 1], img[i + 2]]);
  return out;
}

/** Median cut + a few k-means passes. Returns up to k [r,g,b]. */
export function quantizeColors(colors, k) {
  if (!colors.length) return [];
  const uniq = new Map();
  for (const c of colors) uniq.set((c[0] << 16) | (c[1] << 8) | c[2], c);
  if (uniq.size <= k) return [...uniq.values()].map(c => c.slice());
  let boxes = [colors];
  while (boxes.length < k) {
    let bi = -1, bestRange = -1, bestCh = 0;
    boxes.forEach((box, idx) => {
      if (box.length < 2) return;
      for (let ch = 0; ch < 3; ch++) {
        let lo = 255, hi = 0;
        for (const c of box) { if (c[ch] < lo) lo = c[ch]; if (c[ch] > hi) hi = c[ch]; }
        const range = (hi - lo) * (ch === 1 ? 1.2 : 1) * Math.sqrt(box.length);
        if (range > bestRange) { bestRange = range; bi = idx; bestCh = ch; }
      }
    });
    if (bi < 0) break;
    const box = boxes[bi].slice().sort((a, b) => a[bestCh] - b[bestCh]);
    const mid = box.length >> 1;
    boxes.splice(bi, 1, box.slice(0, mid), box.slice(mid));
  }
  let centers = boxes.filter(b => b.length).map(b => {
    const s = [0, 0, 0];
    for (const c of b) { s[0] += c[0]; s[1] += c[1]; s[2] += c[2]; }
    return s.map(v => v / b.length);
  });
  for (let it = 0; it < 5; it++) {
    const acc = centers.map(() => [0, 0, 0, 0]);
    for (const c of colors) {
      const j = nearestIndex(centers, c[0], c[1], c[2]);
      acc[j][0] += c[0]; acc[j][1] += c[1]; acc[j][2] += c[2]; acc[j][3]++;
    }
    centers = centers.map((c, j) => acc[j][3] ? [acc[j][0] / acc[j][3], acc[j][1] / acc[j][3], acc[j][2] / acc[j][3]] : c);
  }
  return keepDistinct(centers, uniq, colors, k).map(c => c.map(v => Math.round(v)));
}

/**
 * Small patches of a clearly different colour (skin on a face, an eye, a gem) lose to big areas in median
 * cut / k-means and get painted over. Give such a colour its own entry by joining the two most alike entries.
 */
function keepDistinct(centers, uniq, colors, k) {
  const counts = new Map();
  for (const c of colors) { const key = (c[0] << 16) | (c[1] << 8) | c[2]; counts.set(key, (counts.get(key) || 0) + 1); }
  const minCount = Math.max(3, Math.round(colors.length * 0.002));
  const FAR = 12 * 12;                          // ΔE² : clearly a different colour to the eye
  centers = centers.map(c => c.slice());
  for (let round = 0; round < Math.ceil(k / 2) && centers.length >= 2; round++) {
    // the most "lost" colour: used often enough and far from every entry
    let lost = null, ls = 0;
    for (const [key, n] of counts) {
      if (n < minCount) continue;
      const c = uniq.get(key);
      let d = Infinity;
      for (const ce of centers) d = Math.min(d, deltaE2(c[0], c[1], c[2], ce[0], ce[1], ce[2]));
      if (d > FAR && Math.sqrt(n) * d > ls) { ls = Math.sqrt(n) * d; lost = c; }
    }
    if (!lost) break;
    // the two most alike entries make room (unless they are further apart than the lost colour is from them)
    let bi = 0, bj = 1, bd = Infinity;
    for (let i = 0; i < centers.length; i++) for (let j = i + 1; j < centers.length; j++) {
      const d = deltaE2(...centers[i], ...centers[j]);
      if (d < bd) { bd = d; bi = i; bj = j; }
    }
    if (bd > FAR * 2 && centers.length >= k) break;
    if (centers.length >= k) {
      const m = centers[bi].map((v, t) => (v + centers[bj][t]) / 2);
      centers.splice(bj, 1);
      centers[bi] = m;
    }
    centers.push(lost.slice());
  }
  return centers;
}

function nearestIndex(pal, r, g, b) {
  let bi = 0, bd = Infinity;
  for (let j = 0; j < pal.length; j++) {
    const p = pal[j];
    const dd = dist2(r, g, b, p[0], p[1], p[2]);
    if (dd < bd) { bd = dd; bi = j; }
  }
  return bi;
}

export function mapToPalette(img, pal) {
  const cache = new Map();
  for (let i = 0; i < img.length; i += 4) {
    if (img[i + 3] < 128) { img[i] = img[i + 1] = img[i + 2] = img[i + 3] = 0; continue; }
    const key = (img[i] << 16) | (img[i + 1] << 8) | img[i + 2];
    let j = cache.get(key);
    if (j === undefined) { j = nearestIndex(pal, img[i], img[i + 1], img[i + 2]); cache.set(key, j); }
    img[i] = pal[j][0]; img[i + 1] = pal[j][1]; img[i + 2] = pal[j][2]; img[i + 3] = 255;
  }
}

/**
 * Merge colours that are almost the same (noise from the AI picture) into the most common one nearby.
 * Returns the merged colour list [r,g,b] (most used first).
 */
export function mergeSimilarColors(img, tolerance = 24) {
  const counts = new Map();
  for (let i = 0; i < img.length; i += 4) {
    if (img[i + 3] < 128) continue;
    const k = (img[i] << 16) | (img[i + 1] << 8) | img[i + 2];
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  const tolE = tolerance / 2.5;                 // slider 24 ≈ ΔE 9.6: noise merges, skin vs gold (ΔE ~15) stays apart
  const tol2 = tolE * tolE;
  const centers = []; // { r, g, b, n, sr, sg, sb }
  const assign = new Map();
  for (const [k, n] of [...counts.entries()].sort((a, b) => b[1] - a[1])) {
    const r = (k >> 16) & 255, g = (k >> 8) & 255, b = k & 255;
    let best = -1, bd = tol2;
    for (let j = 0; j < centers.length; j++) {
      const c = centers[j];
      const d = deltaE2(r, g, b, c.r, c.g, c.b);
      if (d <= bd) { bd = d; best = j; }
    }
    if (best < 0) { centers.push({ r, g, b, n, sr: r * n, sg: g * n, sb: b * n }); best = centers.length - 1; }
    else { const c = centers[best]; c.n += n; c.sr += r * n; c.sg += g * n; c.sb += b * n; }
    assign.set(k, best);
  }
  const pal = centers.map(c => [Math.round(c.sr / c.n), Math.round(c.sg / c.n), Math.round(c.sb / c.n)]);
  for (let i = 0; i < img.length; i += 4) {
    if (img[i + 3] < 128) continue;
    const c = pal[assign.get((img[i] << 16) | (img[i + 1] << 8) | img[i + 2])];
    img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2];
  }
  return pal;
}

// ─── cleanup ───────────────────────────────────────────────────────────────────

/**
 * Remove isolated pixels: an opaque pixel with no same-coloured neighbour takes its neighbours' majority —
 * only when its colour is close to that majority (ΔE ≤ keepDetails; 0 = always). Lone pixels of a clearly
 * different colour are kept: in pixel art those are eyes, highlights and gems.
 */
export function cleanOrphans(img, w, h, { keepDetails = 18 } = {}) {
  const src = img.slice();
  let changed = 0;
  const key = i => (src[i + 3] < 128 ? -1 : (src[i] << 16) | (src[i + 1] << 8) | src[i + 2]);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const me = key(i);
      if (me === -1) continue;
      const votes = new Map();
      let same = 0, opaque = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) { votes.set(-1, (votes.get(-1) || 0) + 1); continue; }
          const k = key((ny * w + nx) * 4);
          if (k === me) same++;
          if (k !== -1) opaque++;
          votes.set(k, (votes.get(k) || 0) + 1);
        }
      }
      if (same > 0) continue;
      let bk = -1, bn = -1;
      for (const [k, n] of votes) if (n > bn) { bn = n; bk = k; }
      if (opaque === 0 || bk === -1) {
        if (opaque <= 1) { img[i + 3] = 0; img[i] = img[i + 1] = img[i + 2] = 0; changed++; }
        continue;
      }
      // a lone pixel of a clearly different colour is a detail (an eye, a highlight, a gem), not noise
      if (bn >= 4 && (keepDetails <= 0 || deltaE2(src[i], src[i + 1], src[i + 2], (bk >> 16) & 255, (bk >> 8) & 255, bk & 255) <= keepDetails * keepDetails)) {
        img[i] = (bk >> 16) & 255; img[i + 1] = (bk >> 8) & 255; img[i + 2] = bk & 255; img[i + 3] = 255;
        changed++;
      }
    }
  }
  return changed;
}

/** Darkest colour of a palette (for outlines). */
export function darkestColor(pal) {
  let best = [0, 0, 0], bl = Infinity;
  for (const c of pal) {
    const l = 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
    if (l < bl) { bl = l; best = c; }
  }
  return best;
}

/** Add a 1-pixel outline around opaque pixels (canvas grows by 1 on each side). */
export function addOutline(img, w, h, rgb) {
  const W = w + 2, H = h + 2;
  const out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < h; y++) out.set(img.subarray(y * w * 4, (y + 1) * w * 4), ((y + 1) * W + 1) * 4);
  const op = (x, y) => x >= 0 && y >= 0 && x < W && y < H && out[(y * W + x) * 4 + 3] >= 128;
  const add = [];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (op(x, y)) continue;
      if (op(x - 1, y) || op(x + 1, y) || op(x, y - 1) || op(x, y + 1)) add.push((y * W + x) * 4);
    }
  }
  for (const i of add) { out[i] = rgb[0]; out[i + 1] = rgb[1]; out[i + 2] = rgb[2]; out[i + 3] = 255; }
  return { rgba: out, w: W, h: H };
}

export function contentBounds(img, w, h) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (img[(y * w + x) * 4 + 3] < 128) continue;
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

export function crop(img, w, h, r) {
  const out = new Uint8ClampedArray(r.w * r.h * 4);
  for (let y = 0; y < r.h; y++) {
    const sy = r.y + y;
    if (sy < 0 || sy >= h) continue;
    for (let x = 0; x < r.w; x++) {
      const sx = r.x + x;
      if (sx < 0 || sx >= w) continue;
      const si = (sy * w + sx) * 4, o = (y * r.w + x) * 4;
      out[o] = img[si]; out[o + 1] = img[si + 1]; out[o + 2] = img[si + 2]; out[o + 3] = img[si + 3];
    }
  }
  return { rgba: out, w: r.w, h: r.h };
}

/** Place content on a cw×ch canvas: align "center" or "bottom" (feet on the bottom row). */
export function placeOnCanvas(img, w, h, cw, ch, align = "center") {
  const x = Math.floor((cw - w) / 2);
  const y = align === "bottom" ? ch - h : Math.floor((ch - h) / 2);
  return crop(img, w, h, { x: -x, y: -y, w: cw, h: ch });
}

/** Nearest-neighbour downscale of the whole picture to tw×th cells (used when no grid is found). */
export function gridFromTarget(W, H, targetW) {
  const p = W / Math.max(1, targetW);
  return { found: false, pitchX: p, pitchY: p, offsetX: 0, offsetY: 0, confidence: 0 };
}

// ─── all together ──────────────────────────────────────────────────────────────

export const DEFAULT_PIXELIZE = Object.freeze({
  pixelSize: "auto",   // "auto" or a number (size of one fake pixel in the source picture)
  fallbackWidth: 64,   // cells across when no grid is found and pixelSize is auto
  bg: "auto",          // "auto" | "none"
  bgTolerance: 40,
  merge: 24,           // merge almost-equal colours first (0 = off)
  colors: 16,          // at most this many colours (0 = keep colours)
  palette: null,       // hex list → snap to these colours instead of auto colours
  orphans: true,
  outline: "none",     // "none" | "add"
  outlineColor: "auto",// "auto" (darkest palette colour) | hex
  trim: true,
  canvas: null,        // [w, h] to place the result on a fixed canvas
  align: "center",
  snap: true           // move cell borders onto the real colour edges (AI pixels are not all the same size)
});

/**
 * @returns {{ rgba, w, h, grid, palette: string[], info: object }}
 */
export function pixelize(src, W, H, options = {}) {
  const o = { ...DEFAULT_PIXELIZE, ...options };
  let { rgba, w, h, grid } = sampleGrid(src, W, H, { pixelSize: o.pixelSize !== "auto" ? o.pixelSize : 0, snap: o.snap !== false, lines: o.lines || {}, sample: o.sample || {} });
  if (!grid.found) {
    grid = gridFromTarget(W, H, o.fallbackWidth);
    ({ rgba, w, h } = sampleCells(src, W, H, grid));
  }
  const bg = removeBackground(rgba, w, h, { mode: o.bg, tolerance: o.bgTolerance });

  let pal = null;
  if (Array.isArray(o.palette) && o.palette.length) pal = o.palette.map(hexToRgb);
  else {
    if (o.merge > 0) pal = mergeSimilarColors(rgba, o.merge);
    if (o.colors > 0 && (!pal || pal.length > o.colors)) pal = quantizeColors(opaqueColors(rgba), o.colors);
  }
  if (pal && pal.length) mapToPalette(rgba, pal);
  else for (let i = 3; i < rgba.length; i += 4) rgba[i] = rgba[i] >= 128 ? 255 : 0;

  const orphans = o.orphans ? cleanOrphans(rgba, w, h) : 0;

  if (o.trim) {
    const b = contentBounds(rgba, w, h);
    if (b) ({ rgba, w, h } = crop(rgba, w, h, b));
  }
  if (o.outline === "add") {
    const col = o.outlineColor && o.outlineColor !== "auto" ? hexToRgb(o.outlineColor) : darkestColor(pal || opaqueColors(rgba));
    ({ rgba, w, h } = addOutline(rgba, w, h, col));
  }
  if (Array.isArray(o.canvas) && o.canvas[0] > 0 && o.canvas[1] > 0) {
    ({ rgba, w, h } = placeOnCanvas(rgba, w, h, o.canvas[0], o.canvas[1], o.align));
  }

  // colours actually used
  const used = new Map();
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] < 128) continue;
    const k = rgbToHex([rgba[i], rgba[i + 1], rgba[i + 2]]);
    used.set(k, (used.get(k) || 0) + 1);
  }
  return {
    rgba, w, h, grid,
    palette: [...used.entries()].sort((a, b) => b[1] - a[1]).map(e => e[0]),
    info: { backgroundRemoved: bg.removed, backgroundColor: bg.color, orphansFixed: orphans }
  };
}

/** Nearest-neighbour integer upscale. */
export function upscale(img, w, h, s) {
  if (s <= 1) return { rgba: img, w, h };
  const W = w * s, H = h * s;
  const out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    const sy = (y / s) | 0;
    for (let x = 0; x < W; x++) {
      const si = (sy * w + ((x / s) | 0)) * 4, o = (y * W + x) * 4;
      out[o] = img[si]; out[o + 1] = img[si + 1]; out[o + 2] = img[si + 2]; out[o + 3] = img[si + 3];
    }
  }
  return { rgba: out, w: W, h: H };
}
