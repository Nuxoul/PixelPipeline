/**
 * PixelFX Craft Kit (`pixelfx-kit.js`) — Zero-dependency procedural pixel VFX primitives
 * and deterministic particle/debris physics adapted from `patch-gg/pixelfx` & Sprite Fusion
 * (MIT License, Copyright (c) 2026 Patch & Hugo Duprez) for Anormal `IndexSurface (lv 1..6)`.
 *
 * Works identically in Node sandboxes, CLI export, browser stage, and Reference Gallery thumbnails.
 */
import { clamp, fbm2, hash2, lerp, mulberry32, smoothstep } from "./math.js";

export const TAU = Math.PI * 2;
export const GRAVITY = 520; // art px/s^2 tuned for 128x128 stage

const CROSS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];

// ---- Easing & Deterministic PRNG Helpers ----

export const outExpo = u => (u >= 1 ? 1 : u <= 0 ? 0 : 1 - Math.pow(2, -10 * u));
export const outQuart = u => 1 - Math.pow(1 - clamp(u), 4);
export const outQuad = u => { const k = 1 - clamp(u); return 1 - k * k; };
export const inQuad = u => { const k = clamp(u); return k * k; };
export const inCubic = u => { const k = clamp(u); return k * k * k; };
export const outBack = (u, s = 1.70158) => {
  const k = clamp(u) - 1;
  return 1 + (s + 1) * k * k * k + s * k * k;
};
export const smooth = (a, b, x) => smoothstep(a, b, x);

export function createRng(seed = 1) {
  const fn = mulberry32((seed | 0) ^ 0x9e3779b9);
  return {
    next: fn,
    range: (a, b) => a + fn() * (b - a),
    int: (a, b) => a + Math.floor(fn() * (b - a + 1)),
    sign: () => (fn() < 0.5 ? -1 : 1),
    chance: p => fn() < p,
    pick: arr => arr[Math.floor(fn() * arr.length)]
  };
}

export function seededRand(a, b = 0, c = 17) {
  return hash2(Math.floor(a * 17), Math.floor(b * 31), c);
}

// ---- Closed-Form Particle Helpers (Stateless, Scrub-Safe, Loop-Safe) ----

export function fly(x, y, vx, vy, t, g = 0, drag = 0) {
  if (t <= 0) return [x, y];
  if (drag <= 0) return [x + vx * t, y + vy * t + 0.5 * g * t * t];
  const f = (1 - Math.exp(-drag * t)) / drag;
  const vt = g / drag;
  return [x + vx * f, y + vt * t + (vy - vt) * f];
}

export function flyV(vx, vy, t, g = 0, drag = 0) {
  if (t <= 0) return [vx, vy];
  if (drag <= 0) return [vx, vy + g * t];
  const e = Math.exp(-drag * t);
  const vt = g / drag;
  return [vx * e, vt + (vy - vt) * e];
}

export function burst(n, seed, fn) {
  for (let i = 0; i < n; i++) {
    fn(createRng(seed * 7919 + i * 1013 + 31), i);
  }
}

export function cycle(t, period, count, seed, life, fn) {
  if (period <= 0) return;
  for (let i = 0; i < count; i++) {
    const g = createRng(seed * 3571 + i * 911 + 7);
    const born = g.next() * period;
    const L = typeof life === "function" ? life(g) : life;
    let age = (((t - born) % period) + period) % period;
    for (; age < L; age += period) {
      fn(age, L, createRng(seed * 6151 + i * 521 + 13), i);
    }
  }
}

export function stream(t, t0, t1, rate, seed, life, fn) {
  if (t < t0 || rate <= 0) return;
  const n = Math.floor((Math.min(t, t1) - t0) * rate);
  for (let i = 0; i <= n; i++) {
    const born = t0 + i / rate;
    const g = createRng(seed * 4093 + i * 911 + 19);
    const L = typeof life === "function" ? life(g) : life;
    const age = t - born;
    if (age >= 0 && age < L) {
      fn(age, L, createRng(seed * 8191 + i * 257 + 29), i);
    }
  }
}

// ---- High-Craft Pixel Geometry Primitives (IndexSurface Native) ----

/** Bresenham 1px dithered line with optional per-step level & alpha callbacks. */
export function drawDitherLine(surf, x0, y0, x1, y1, lvOrFn = 5, alphaOrFn = 1, overwrite = false) {
  let sx = Math.round(x0), sy = Math.round(y0);
  const ex = Math.round(x1), ey = Math.round(y1);
  const dx = Math.abs(ex - sx), dy = -Math.abs(ey - sy);
  const stepX = sx < ex ? 1 : -1, stepY = sy < ey ? 1 : -1;
  const n = Math.max(dx, -dy) || 1;
  const fLv = typeof lvOrFn === "function";
  const fA = typeof alphaOrFn === "function";
  let err = dx + dy, i = 0;
  for (;;) {
    const u = i++ / n;
    const lv = fLv ? lvOrFn(u) : lvOrFn;
    const a = fA ? alphaOrFn(u) : alphaOrFn;
    if (lv > 0 && a > 0.01) surf.dot(sx, sy, lv, a, 0, 0, surf.activeZone, overwrite);
    if (sx === ex && sy === ey) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; sx += stepX; }
    if (e2 <= dx) { err += dx; sy += stepY; }
  }
}

/** Distance-field thick beam segment with round caps and per-pixel (u along, v across) shading. */
export function drawBeamSeg(surf, x0, y0, x1, y1, width, lvOrFn = 6, alphaOrFn = 1) {
  const r = Math.max(0.6, width * 0.5);
  const dx = x1 - x0, dy = y1 - y0;
  const L2 = dx * dx + dy * dy || 1e-9;
  const invL = 1 / Math.sqrt(L2);
  const fx = dx * invL, fy = dy * invL;
  const bx0 = Math.max(1, Math.floor(Math.min(x0, x1) - r));
  const bx1 = Math.min(surf.w - 2, Math.ceil(Math.max(x0, x1) + r));
  const by0 = Math.max(1, Math.floor(Math.min(y0, y1) - r));
  const by1 = Math.min(surf.h - 2, Math.ceil(Math.max(y0, y1) + r));
  const fLv = typeof lvOrFn === "function";
  const fA = typeof alphaOrFn === "function";
  const r2 = r * r;
  for (let y = by0; y <= by1; y++) {
    for (let x = bx0; x <= bx1; x++) {
      const u = clamp(((x - x0) * dx + (y - y0) * dy) / L2);
      const px = x0 + dx * u - x, py = y0 + dy * u - y;
      const d2 = px * px + py * py;
      if (d2 > r2) continue;
      const v = Math.sqrt(d2) / r;
      const lv = fLv ? lvOrFn(u, v) : lvOrFn;
      const a = fA ? alphaOrFn(u, v) : alphaOrFn;
      if (lv > 0 && a > 0.01) surf.dot(x, y, lv, a, fx, fy);
    }
  }
}

/**
 * Tilted-ellipse tapered slash smear (Sprite Fusion / patch-gg/pixelfx signature craft):
 * White-hot leading outer rim, cooling stepped ramp inward and toward the tail,
 * Bayer-dithered trailing dissolve, and optional lingering dotted blade trace.
 */
export function drawCrescentSmear(surf, {
  cx = 64,
  cy = 64,
  radius = 40,
  sy = 0.62,
  rot = -0.35,
  a0 = -2.55,
  a1 = 0.95,
  width = 12,
  headU = 1,
  tailU = 0,
  age = 0,
  traceAlpha = 0,
  hotLeading = true,
  darkHollow = false,
  lightStrength = 0.32
} = {}) {
  const spanTotal = a1 - a0;
  const dir = Math.sign(spanTotal) || 1;
  const ta = a0 + spanTotal * tailU;
  const span = Math.abs(spanTotal * (headU - tailU));
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const onArc = (r, ang) => {
    const lx = Math.cos(ang) * r, ly = Math.sin(ang) * r * sy;
    return [cx + lx * cos - ly * sin, cy + lx * sin + ly * cos];
  };

  if (span > 0.02 && width >= 0.45 && tailU < 1) {
    const B = radius + 3;
    const x0 = Math.max(1, Math.floor(cx - B)), x1 = Math.min(surf.w - 2, Math.ceil(cx + B));
    const y0 = Math.max(1, Math.floor(cy - B)), y1 = Math.min(surf.h - 2, Math.ceil(cy + B));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx, dy = y - cy;
        const lx = dx * cos + dy * sin;
        const ly = (-dx * sin + dy * cos) / Math.max(0.15, sy);
        const r = Math.hypot(lx, ly);
        if (r > radius + 0.5 || r < radius - width - 1) continue;
        let u = (dir * (Math.atan2(ly, lx) - ta)) % TAU;
        if (u < 0) u += TAU;
        if (u > span) continue;
        const v = u / span;
        const w = width * Math.pow(Math.sin(Math.PI * Math.pow(v, 2.15)), 0.6);
        if (w < 0.35) continue;
        const q = (radius - r) / w;
        if (q < 0 || q > 1) continue;
        const alpha = Math.min(1, v / 0.38) * clamp(1 - Math.max(0, age - 0.72) / 0.28);
        let lv;
        if (darkHollow) {
          lv = q < 0.2 ? (age < 0.45 ? 6 : 5) : q < 0.48 ? 2 : 1;
        } else if (hotLeading && q < 0.24 && age < 0.52) {
          lv = 6;
        } else {
          const step = Math.round(q * 4.2 + age * 2.1 - v * 0.75 + 0.3);
          lv = clamp(6 - step, 2, 6);
        }
        surf.dot(x, y, lv, alpha, -Math.sin(ta + dir * u) * dir, Math.cos(ta + dir * u) * dir, surf.activeZone, darkHollow && lv <= 2);
      }
    }
    if (lightStrength > 0) {
      for (let u = 0; u <= span; u += 0.32) {
        const [gx, gy] = onArc(radius - width * 0.38, ta + dir * u);
        surf.addLight(gx, gy, 5 + width * 0.9, lightStrength * (1 - age * 0.85) * (u / span));
      }
    }
  }

  // Lingering dotted trace of the blade's outer arc
  if (traceAlpha > 0.02 && tailU > 0.02) {
    const step = 0.65 / Math.max(8, Math.abs(spanTotal) * radius);
    for (let k = 0; k <= tailU; k += step) {
      const [px, py] = onArc(radius - 0.5, a0 + spanTotal * k);
      surf.dot(px, py, 2, traceAlpha * (0.35 + 0.65 * k));
    }
  }

  return onArc(radius - width * 0.25, a0 + spanTotal * headU);
}

/** Midpoint-displacement jagged lightning path from (x0, y0) to (x1, y1). */
export function generateBolt(rng, x0, y0, x1, y1, { jag = 0.22, depth = 4 } = {}) {
  const next = typeof rng === "function" ? rng : () => rng.next();
  let pts = [[x0, y0], [x1, y1]];
  for (let d = 0; d < depth; d++) {
    const out = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
      const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1;
      const off = (next() * 2 - 1) * jag * L;
      out.push([(ax + bx) * 0.5 + (-dy / L) * off, (ay + by) * 0.5 + (dx / L) * off], pts[i]);
    }
    pts = out;
  }
  return pts;
}

/** Branching forks sprouting off a primary lightning path. */
export function generateForks(rng, path, { count = 3, len = 20, jag = 0.3, spread = 0.85 } = {}) {
  const next = typeof rng === "function" ? rng : () => rng.next();
  const out = [];
  if (!path || path.length < 3) return out;
  for (let k = 0; k < count; k++) {
    const idx = 1 + Math.floor(next() * (path.length - 2));
    const [x, y] = path[idx], [px, py] = path[idx - 1];
    const ang = Math.atan2(y - py, x - px) + (next() < 0.5 ? -1 : 1) * spread * (0.4 + 0.6 * next());
    const l = len * (0.4 + 0.6 * next());
    out.push(generateBolt(next, x, y, x + Math.cos(ang) * l, y + Math.sin(ang) * l, { jag, depth: 3 }));
  }
  return out;
}

/** Render a jagged lightning path with dark aura edge, mid envelope, hot core, and glow. */
export function drawBolt(surf, pts, width = 2.4, lvCore = 6, lvMid = 4, alpha = 1, lightAmt = 0.4) {
  if (!pts || pts.length < 2 || alpha <= 0.02) return;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
    if (width >= 1.8) {
      drawBeamSeg(surf, x0, y0, x1, y1, width + 1.4, (_, v) => (v < 0.35 ? lvCore : v < 0.72 ? lvMid : 2), alpha);
    } else {
      drawDitherLine(surf, x0, y0, x1, y1, lvCore, alpha);
    }
    if (lightAmt > 0 && i % 2 === 1) {
      surf.addLight((x0 + x1) * 0.5, (y0 + y1) * 0.5, 6 + width * 2.5, lightAmt * alpha);
    }
  }
}

/**
 * 3D-shaded faceted crystal or rock spike standing on (x, baseY), height h, base width w, leaning lean px.
 * Features directional top-left lighting, bright center ridge, dark shaded right facet,
 * sweeping glint highlight (`glint in [0..1]`), and 1px dark silhouette rim.
 */
export function drawCrystalSpike(surf, x, baseY, h, w, lean = 0, { alpha = 1, white = false, glint = -1, dim = false } = {}) {
  if (h < 1.5 || alpha <= 0.02) return;
  const top = baseY - h;
  const ridge0 = x - w * 0.14;
  const inside = (px, py) => {
    const u = (baseY - (py + 0.5)) / h;
    return u >= 0 && u <= 1 && Math.abs(px + 0.5 - (x + lean * u)) <= (w * 0.5) * (1 - u) + 0.35;
  };
  const y0 = Math.max(1, Math.floor(top) - 1);
  const y1 = Math.min(surf.h - 2, Math.ceil(baseY));
  const x0 = Math.max(1, Math.floor(x - w * 0.5 - Math.abs(lean) - 2));
  const x1 = Math.min(surf.w - 2, Math.ceil(x + w * 0.5 + Math.abs(lean) + 2));

  for (let py = y0; py <= y1; py++) {
    for (let px = x0; px <= x1; px++) {
      if (!inside(px, py)) {
        if (inside(px - 1, py) || inside(px + 1, py) || inside(px, py + 1) || (inside(px, py - 1) && py < baseY - 1)) {
          surf.dot(px, py, 1, alpha, 0, 0, surf.activeZone, true);
        }
        continue;
      }
      if (white) {
        surf.dot(px, py, 6, alpha, 0, 0, surf.activeZone, true);
        continue;
      }
      const u = (baseY - (py + 0.5)) / h;
      const rx = ridge0 + (x + lean - ridge0) * u;
      const c = x + lean * u;
      const hw = (w * 0.5) * (1 - u) + 0.35;
      const fx = px + 0.5;
      let lv;
      if (u > 0.88) lv = dim ? 5 : 6;
      else if (Math.abs(fx - rx) < 0.58) lv = dim ? 5 : 6;
      else if (fx < rx) lv = (fx - (c - hw) < 1.1) ? (dim ? 4 : 5) : (dim ? 3 : 4);
      else lv = (c + hw - fx < 1.2) ? 2 : (dim ? 2 : 3);

      if (glint >= 0 && fx <= rx + 0.7) {
        const g = Math.abs(u - glint);
        if (g < 0.06) lv = 6;
        else if (g < 0.12) lv = Math.max(lv, 5);
      }
      surf.dot(px, py, lv, alpha, 0, 0, surf.activeZone, true);
    }
  }
}

/**
 * Tilted perspective energy/shock band with front/back half-ring splitting (`keepFn`).
 * Example: `keepFn = ang => Math.sin(ang) < 0` draws the far half behind the subject.
 */
export function drawTiltedBand(surf, cx, cy, r, sy = 0.28, thickness = 4, alpha = 1, keepFn = null, hot = false) {
  if (r <= 0.5 || alpha <= 0.02) return;
  const m = Math.max(32, Math.ceil(r * TAU * 1.4));
  for (let j = 0; j < m; j++) {
    const ang = (j / m) * TAU;
    if (keepFn && !keepFn(ang)) continue;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    for (let o = thickness; o >= 0; o -= 0.5) {
      const u = thickness > 0 ? o / thickness : 0;
      const lv = u < 0.18 ? (hot ? 6 : 5) : u < 0.45 ? 4 : u < 0.75 ? 3 : 2;
      const a = alpha * (u < 0.4 ? 1.15 : 1.12 - u);
      surf.dot(cx + ca * (r - o), cy + sa * (r - o) * sy, lv, clamp(a), ca, sa);
    }
  }
}

/** Crisp 4-point pixel sparkle star with diagonal shoulders and local glow. */
export function drawSparkle(surf, x, y, arm, lvCore = 6, lvTip = 4, lightAmt = 0.55) {
  const n = Math.round(arm);
  if (n < 1) return;
  const X = Math.round(x), Y = Math.round(y);
  for (let d = 1; d <= n; d++) {
    const lv = d > n * 0.62 ? lvTip : lvCore;
    for (const [dx, dy] of CROSS) surf.put(X + dx * d, Y + dy * d, lv);
  }
  if (n >= 3) for (const [dx, dy] of DIAG) surf.put(X + dx, Y + dy, Math.max(3, lvCore - 1));
  if (n >= 6) for (const [dx, dy] of DIAG) surf.put(X + dx * 2, Y + dy * 2, lvTip);
  surf.put(X, Y, 6);
  if (lightAmt > 0) surf.addLight(x, y, 4 + n * 1.8, lightAmt);
}

/** 8-ray impact flare: long axial rays, medium orthogonal rays, short diagonals. */
export function drawFlare8(surf, x, y, len, alpha = 1, rot = 0) {
  if (len < 1 || alpha <= 0.02) return;
  for (let i = 0; i < 8; i++) {
    const ang = rot + (i * Math.PI) / 4;
    const L = i % 4 === 0 ? len : i % 2 === 0 ? len * 0.62 : len * 0.34;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    for (let d = 0; d <= L; d += 0.5) {
      const u = d / Math.max(1, L);
      const lv = u < 0.35 ? 6 : u < 0.72 ? 5 : 3;
      const a = u < 0.55 ? alpha : alpha * (1 - u) * 2.1;
      surf.dot(x + ca * d, y + sa * d, lv, clamp(a));
    }
  }
  surf.put(x, y, 6);
}

/** Sculpted pixel flying sword pointing at angle `ang` (`Math.PI*0.5` = vertically downward). */
export function drawPixelSword(surf, cx, cy, len, width, ang, vx = 0, vy = 0, fadeU = 0) {
  if (len < 2 || width < 0.6 || fadeU >= 0.96) return;
  const ca = Math.cos(ang), sa = Math.sin(ang);
  const nx = -sa, ny = ca;
  const tipX = cx + ca * len * 0.58, tipY = cy + sa * len * 0.58;
  const shX = cx + ca * len * 0.24, shY = cy + sa * len * 0.24;
  const hX = cx - ca * len * 0.34, hY = cy - sa * len * 0.34;
  const pomX = cx - ca * len * 0.52, pomY = cy - sa * len * 0.52;
  const guardW = width * 2.35;

  surf.poly([
    [tipX, tipY],
    [shX + nx * width, shY + ny * width],
    [hX + nx * width * 0.85, hY + ny * width * 0.85],
    [hX - nx * width * 0.85, hY - ny * width * 0.85],
    [shX - nx * width, shY - ny * width]
  ], (px, py) => {
    if (fadeU > 0.14 && fbm2(px * 0.19, py * 0.19, 27) < (fadeU - 0.11) * 1.28) return 0;
    const dAxis = (px - cx) * nx + (py - cy) * ny;
    const ad = Math.abs(dAxis) / Math.max(1, width);
    if (ad < 0.26) return 6;
    if (ad > 0.78) return 5;
    return dAxis >= 0 ? 4 : 3;
  }, vx, vy);

  if (fadeU < 0.78) {
    surf.poly([
      [hX + nx * guardW, hY + ny * guardW - ca * 1.2],
      [hX + ca * width * 0.7, hY + sa * width * 0.7],
      [hX - nx * guardW, hY - ny * guardW - ca * 1.2],
      [hX - ca * width * 0.6, hY - sa * width * 0.6]
    ], 5, vx, vy);
    surf.line(hX, hY, pomX, pomY, Math.max(1.2, width * 0.42), 3, vx, vy);
    surf.disk(pomX, pomY, Math.max(1.2, width * 0.48), 6, vx, vy);
  }
}

// ---- Deterministic Simulated Particle & Debris Engine (Sprite Fusion / PixelFX Core) ----

export const P = {
  SPARK: 0,
  MOTE: 1,
  STREAK: 2,
  FLAKE: 3,
  VAPOUR: 4,
  DUST: 5,
  STAR: 6,
  EMBER: 7,
  SMOKE: 8,
  FIRE: 9,
  BRAND: 10,
  GRIT: 11
};

export const PF = { SMOKES: 1, BIG: 2, BACK: 4 };
const SOFT_KINDS = new Set([P.VAPOUR, P.DUST, P.SMOKE]);

export class SimParticles {
  constructor(opts = {}) {
    this.R = opts.rng ?? createRng(opts.seed ?? 1);
    this.list = [];
    this.t = 0;
    this.ground = opts.ground ?? (() => Infinity);
    this.onLand = opts.onLand ?? null;
  }

  spawn(k, x, y, vx, vy, life, lv = 5, size = 1, delay = 0, flag = 0) {
    this.list.push({
      k, x, y, vx, vy,
      life, max: Math.max(0.01, life),
      lv: clamp(Math.round(lv || 5), 1, 6),
      size,
      seed: this.R.next() * 100,
      delay,
      flag
    });
  }

  get count() { return this.list.length; }

  update(dt) {
    this.t += dt;
    const R = this.R, t = this.t;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i];
      if (p.delay > 0) { p.delay -= dt; continue; }
      if ((p.life -= dt) <= 0) {
        if (p.k === P.FIRE && (p.flag & PF.SMOKES)) {
          const big = p.flag & PF.BIG;
          this.spawn(
            P.SMOKE, p.x, p.y,
            p.vx * 0.55, p.vy * 0.55 - 8,
            big ? R.range(0.65, 1.15) : R.range(0.4, 0.75),
            3, p.size * (big ? 0.9 : 0.72), 0, big ? PF.BIG : 0
          );
        }
        this.list.splice(i, 1);
        continue;
      }
      switch (p.k) {
        case P.FIRE:
          p.vy -= 72 * dt;
          p.vx += Math.sin(t * 16 + p.seed) * 26 * dt;
          p.vx -= p.vx * 4.5 * dt;
          p.vy -= p.vy * 3.0 * dt;
          break;
        case P.GRIT: {
          p.vy += GRAVITY * dt;
          p.vx -= p.vx * 0.8 * dt;
          const g = this.ground(p.x), ny = p.y + p.vy * dt;
          p.x += p.vx * dt;
          if (p.vy > 0 && p.y <= g && ny >= g) {
            p.y = g - 0.2;
            if (p.vy > 85 && R.chance(0.45)) { p.vy = -p.vy * 0.28; p.vx = p.vx * 0.52 + R.range(-8, 8); }
            else { p.vx = p.vy = 0; p.life = Math.min(p.life, 0.35); }
          } else p.y = ny;
          continue;
        }
        case P.BRAND: {
          p.vy += GRAVITY * 0.75 * dt;
          p.vx -= p.vx * 0.85 * dt;
          if (R.chance(0.8 * Math.min(1, dt * 60))) {
            this.spawn(P.FIRE, p.x, p.y, p.vx * 0.1 + R.range(-6, 6), p.vy * 0.1 - 9, R.range(0.14, 0.26), 5, R.range(1.1, 2.0), 0, R.chance(0.35) ? PF.SMOKES : 0);
          }
          const g = this.ground(p.x), ny = p.y + p.vy * dt;
          p.x += p.vx * dt;
          if (p.vy > 0 && p.y <= g && ny >= g) {
            this.onLand?.(p.x, g);
            this.list.splice(i, 1);
          } else p.y = ny;
          continue;
        }
        case P.SPARK: {
          p.vy += GRAVITY * 0.45 * dt;
          p.vx -= p.vx * 2.0 * dt;
          p.vy -= p.vy * 2.0 * dt;
          const g = this.ground(p.x), ny = p.y + p.vy * dt;
          p.x += p.vx * dt;
          if (p.vy > 0 && p.y <= g && ny >= g) {
            p.vy = -p.vy * 0.46; p.vx *= 0.72; p.y = g - 0.2;
          } else p.y = ny;
          continue;
        }
        case P.STREAK:
          p.vx += p.vx * 3.0 * dt;
          p.vy += p.vy * 3.0 * dt;
          break;
        case P.FLAKE:
          p.vx -= p.vx * 2.2 * dt;
          p.vy -= p.vy * 2.2 * dt - 24 * dt;
          p.x += Math.sin(t * 2.8 + p.seed) * 7 * dt;
          break;
        case P.EMBER:
          p.vy += (-24 + Math.sin(t * 3.2 + p.seed) * 16) * dt;
          p.vx += Math.cos(t * 2.4 + p.seed) * 34 * dt;
          p.vx -= p.vx * 1.5 * dt;
          p.vy -= p.vy * 1.5 * dt;
          break;
        case P.SMOKE: {
          const big = p.flag & PF.BIG;
          p.vy -= (big ? 20 : 14) * dt;
          p.vx += Math.sin(t * 1.4 + p.seed) * 8 * dt;
          p.vx -= p.vx * 1.6 * dt;
          p.vy -= p.vy * 1.2 * dt;
          break;
        }
        case P.MOTE:
          p.vx -= p.vx * 0.65 * dt;
          p.vy -= p.vy * 0.65 * dt;
          break;
        default: {
          const drag = SOFT_KINDS.has(p.k) ? 3.8 : 1.6;
          p.vx -= p.vx * drag * dt;
          p.vy -= p.vy * drag * dt + 4 * dt;
        }
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
  }

  draw(surf, layer = null) {
    for (const q of this.list) {
      if (q.delay > 0) continue;
      const isBack = SOFT_KINDS.has(q.k) || Boolean(q.flag & PF.BACK);
      if (layer && (isBack ? "back" : "front") !== layer) continue;
      const k = clamp(q.life / q.max);
      const x = q.x, y = q.y;
      const sp = Math.hypot(q.vx, q.vy) || 1, ux = q.vx / sp, uy = q.vy / sp;
      const prevZone = surf.activeZone;
      if (q.flag & PF.BACK) surf.activeZone = 1;

      switch (q.k) {
        case P.SPARK: {
          const headLv = k > 0.55 ? 6 : k > 0.25 ? 5 : 4;
          const tailLv = k > 0.45 ? 4 : 2;
          const len = Math.min(8, 1.2 + sp * 0.025);
          drawDitherLine(surf, x - ux * len, y - uy * len, x - ux * len * 0.35, y - uy * len * 0.35, tailLv, clamp(k * 1.4));
          drawDitherLine(surf, x - ux * len * 0.4, y - uy * len * 0.4, x, y, headLv, 1);
          surf.addLight(x, y, 3.2, 0.38 * k);
          break;
        }
        case P.MOTE: {
          const len = Math.min(12, 0.6 + sp * 0.024) * q.size;
          const a = k < 0.35 ? k / 0.35 : 1;
          drawDitherLine(surf, x - ux * len, y - uy * len, x - ux * len * 0.35, y - uy * len * 0.35, Math.max(2, q.lv - 2), a);
          drawDitherLine(surf, x - ux * len * 0.4, y - uy * len * 0.4, x, y, q.lv, a);
          surf.addLight(x, y, 2.5 + q.size, 0.32 * k);
          break;
        }
        case P.STREAK: {
          const L = clamp(sp / 24, 1.5, 8);
          for (let d = L; d >= 0; d -= 0.5) {
            const lv = d < 1.2 ? 6 : d < L * 0.52 ? q.lv : Math.max(2, q.lv - 2);
            const a = d < L * 0.5 ? 1 : 1.15 - d / L;
            surf.dot(x - ux * d, y - uy * d, lv, clamp(a), ux, uy);
          }
          surf.addLight(x, y, 4, 0.35);
          break;
        }
        case P.FLAKE: {
          const a = Math.min(1, k * 3);
          surf.dot(x, y, q.lv, a);
          if (q.size > 1.25) {
            for (const [dx, dy] of CROSS) surf.dot(x + dx, y + dy, Math.max(3, q.lv - 1), a * 0.8);
          }
          break;
        }
        case P.VAPOUR: {
          const r = q.size * (0.65 + (1 - k) * 0.9);
          surf.softDisc(x, y, r, q.lv, Math.pow(k, 1.25) * 0.44);
          surf.addLight(x, y, r * 1.4, 0.14 * k);
          break;
        }
        case P.DUST: {
          const r = q.size * (0.6 + (1 - k) * 0.95);
          surf.softDisc(x, y, r, Math.max(2, q.lv - 1), Math.pow(k, 1.25) * 0.62);
          break;
        }
        case P.SMOKE: {
          // Layered translucent pixel smoke: outer puff, denser dark lower core, lit upper cap while young
          const age = 1 - k, big = Boolean(q.flag & PF.BIG);
          const r = q.size * (0.68 + Math.min(1, age * 2.4) * 0.45 + age * (big ? 0.52 : 0.4));
          const a = Math.min(1, age * 10) * Math.min(1, k * 2.4) * (big ? 0.68 : 0.56);
          const lvBody = age < 0.3 ? 3 : age < 0.68 ? 2 : 1;
          surf.softDisc(x, y, r, lvBody, a * 0.48);
          surf.softDisc(x + r * 0.08, y + r * 0.1, r * 0.72, Math.max(1, lvBody - 1), a * 0.62);
          if (age < 0.48) {
            surf.softDisc(x - r * 0.22, y - r * 0.28, r * 0.48, Math.min(5, lvBody + 2), a * 0.42 * (1 - age * 2));
          }
          break;
        }
        case P.FIRE: {
          // Multi-step cooling flame ball: dark rim, lit body, rising flame tongue, white-hot core when young
          const age = 1 - k;
          const heat = clamp(Math.pow(age, 0.65) + (q.seed % 1) * 0.08, 0, 0.99);
          const lv = clamp(Math.round(6 - heat * 4.5), 2, 6);
          const r = q.size * (0.58 + 0.42 * Math.min(1, age * 7)) * (1 - age * 0.52);
          if (lv <= 2) {
            surf.softDisc(x, y, r, 2, Math.min(1, k * 3) * 0.78);
          } else {
            surf.disk(x, y, r, Math.max(1, lv - 2));
            surf.disk(x - r * 0.14, y - r * 0.2, r * 0.78, lv);
            if (r > 1.5) surf.disk(x, y - r * 0.85, r * 0.42, lv);
            if (lv >= 5 && r > 1.8) surf.disk(x - r * 0.24, y - r * 0.3, r * 0.36, 6);
            surf.addLight(x, y, r * 2.2 + 2, 0.2 * k);
          }
          break;
        }
        case P.BRAND:
          surf.disk(x, y, 1.5, 3);
          surf.put(x, y, Math.sin(this.t * 36 + q.seed) > 0 ? 6 : 5);
          surf.addLight(x, y, 6, 0.42);
          break;
        case P.GRIT:
          if (k > 0.22) {
            surf.put(x, y, q.lv);
            if (q.size >= 1.8) {
              surf.put(x + 1, y, q.lv);
              surf.put(x, y + 1, Math.max(1, q.lv - 1));
            }
          }
          break;
        case P.EMBER: {
          const lv = k > 0.55 ? 6 : k > 0.25 ? 5 : 3;
          if (k < 0.24 && Math.sin(this.t * 38 + q.seed) < 0) break;
          surf.put(x, y, lv);
          if (q.size > 1.4) surf.put(x, y + 1, Math.max(2, lv - 2));
          surf.addLight(x, y, 3 + q.size, 0.34 * k);
          break;
        }
        default: {
          const tw = 0.6 + 0.4 * Math.sin(this.t * (8 + (q.seed % 5)) + q.seed);
          if (q.size < 1) {
            if (tw * k > 0.24) surf.put(x, y, tw > 0.78 ? 6 : q.lv);
            surf.addLight(x, y, 3, 0.36 * k * tw);
          } else {
            drawSparkle(surf, x, y, q.size * tw * Math.min(1, k * 3), q.lv, Math.max(2, q.lv - 2), 0.42 * k * tw);
          }
        }
      }
      surf.activeZone = prevZone;
    }
  }
}

export const B = { SHARD: 0, CHUNK: 1, DRIP: 2 };

export class SimBits {
  constructor(opts = {}) {
    this.list = [];
    this.ground = opts.ground ?? (() => Infinity);
  }

  add(b) {
    const life = b.life ?? 1;
    this.list.push({
      kind: B.SHARD, vx: 0, vy: 0, a: 0, va: 0, s: 1.5, lv: 5,
      g: 1, drag: 0, bounce: 0, rest: false,
      ...b, life, max: life
    });
  }

  update(dt) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const b = this.list[i];
      if ((b.life -= dt) <= 0) { this.list.splice(i, 1); continue; }
      if (b.rest) continue;
      b.vy += GRAVITY * b.g * dt;
      b.vx -= b.vx * b.drag * dt;
      b.vy -= b.vy * b.drag * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.a += b.va * dt;
      const floor = this.ground(b.x), sp = b.vy;
      if (b.g <= 0 || b.y < floor || sp <= 0) continue;
      b.y = floor - 0.05;
      if (b.kind === B.DRIP) b.life = 0;
      else if (b.bounce > 0 && sp > 55) { b.vy = -sp * b.bounce; b.vx *= 0.7; b.va *= 0.6; }
      else { b.rest = true; b.vx = b.vy = 0; }
    }
  }

  draw(surf) {
    for (const b of this.list) {
      const a = Math.min(1, b.life / 0.35), ca = Math.cos(b.a), sa = Math.sin(b.a);
      if (b.kind === B.SHARD) {
        for (let d = -b.s * 0.5; d <= b.s * 0.5; d += 0.5) {
          surf.dot(b.x + ca * d, b.y + sa * d, d > b.s * 0.5 - 0.6 ? 6 : b.lv, a);
        }
      } else if (b.kind === B.DRIP) {
        surf.dot(b.x, b.y, b.lv, a);
        surf.dot(b.x, b.y - 1, Math.max(2, b.lv - 1), a * 0.55);
      } else {
        // Directional 3D-shaded tumbling chunk (lit top-left, shaded bottom-right, lv=1 rim)
        const x = Math.round(b.x), y = Math.round(b.y), r = Math.ceil(b.s) + 1;
        for (let py = -r; py <= r; py++) {
          for (let px = -r; px <= r; px++) {
            const u = (px + 0.5) * ca + (py + 0.5) * sa;
            const v = -(px + 0.5) * sa + (py + 0.5) * ca;
            const d = Math.abs(u) / b.s + Math.abs(v) / (b.s * 0.64);
            if (d > 1.28) continue;
            const lv = d > 1 ? 1 : v < 0 ? (u < 0 ? Math.min(6, b.lv + 1) : b.lv) : (u < 0 ? Math.max(2, b.lv - 1) : Math.max(2, b.lv - 2));
            surf.dot(x + px, y + py, lv, a, 0, 0, surf.activeZone, true);
          }
        }
      }
    }
  }
}

/**
 * Memoized deterministic runner for stateful particle simulations inside stateless `draw(surf, t)`.
 * Reuses the active simulation instance when scrubbed forward monotonically; rebuilds on rewind.
 */
const SIM_CACHE = new Map();

export function stepDeterministic(cacheKey, createSim, targetT, stepDt = 1 / 60) {
  const safeT = Math.max(0, Number(targetT) || 0);
  let rec = SIM_CACHE.get(cacheKey);
  if (!rec || safeT < rec.t - 1e-6) {
    if (SIM_CACHE.size > 96) {
      const firstKey = SIM_CACHE.keys().next().value;
      SIM_CACHE.delete(firstKey);
    }
    rec = { sim: createSim(), t: 0 };
    SIM_CACHE.set(cacheKey, rec);
  }
  const dt = Math.max(1 / 120, Math.min(1 / 30, stepDt));
  let guard = 0;
  while (rec.t + 1e-6 < safeT && guard++ < 480) {
    const step = Math.min(dt, safeT - rec.t);
    rec.sim.update(step);
    rec.t += step;
  }
  return rec.sim;
}
