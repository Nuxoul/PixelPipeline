/**
 * High-Craft Asymmetric Ribbon Geometry + Organic Pixel Rasterizer.
 *   s : arc-length along path (0 = start -> 1 = end)
 *   v : cross-section (0 = trailing inner edge -> 1 = leading sharp cutting edge)
 * Adds razor-sharp tip tapering + subtle organic FBM width modulation so slashes
 * never look like flat mechanical compass arcs.
 */
import { ArcCurve } from "./bezier.js";
import { clamp, fbm2, lerp } from "./math.js";

export function envelope(s, w) {
  const peakAt = clamp(w.peakAt ?? 0.56, 0.08, 0.92);
  const start = clamp(w.start ?? 0.06), end = clamp(w.end ?? 0.12);
  if (s <= peakAt) {
    const u = s / peakAt;
    return lerp(start, 1, Math.pow(Math.sin((u * Math.PI) * 0.5), 0.78));
  }
  const u = (s - peakAt) / (1 - peakAt);
  return lerp(1, end, Math.pow(u, 1.45));
}

export function buildRibbon(geom) {
  return {
    geom,
    outer: new ArcCurve(geom.center),
    inner: geom.mode === "dual" && geom.inner ? new ArcCurve(geom.inner) : null
  };
}

export function edgesAt(rb, s, thin = 1) {
  const g = rb.geom;
  const o = rb.outer.at(s);
  const k = envelope(s, g.width) * thin;
  if (rb.inner) {
    const i = rb.inner.at(s);
    return { ox: o.x, oy: o.y, ix: lerp(o.x, i.x, k), iy: lerp(o.y, i.y, k), tx: o.tx, ty: o.ty, cx: o.x, cy: o.y };
  }
  const sign = g.flip ? -1 : 1;
  const nx = -o.ty * sign, ny = o.tx * sign;
  const W = (g.width.peak ?? 12) * k;
  const b = clamp(g.bias ?? 0.25);
  return {
    ox: o.x + nx * W * b, oy: o.y + ny * W * b,
    ix: o.x - nx * W * (1 - b), iy: o.y - ny * W * (1 - b),
    tx: o.tx, ty: o.ty, cx: o.x, cy: o.y
  };
}

export function ribbonOutline(rb, steps = 48) {
  const outer = [], inner = [];
  for (let i = 0; i <= steps; i++) {
    const e = edgesAt(rb, i / steps, 1);
    outer.push([e.ox, e.oy]);
    inner.push([e.ix, e.iy]);
  }
  return { outer, inner };
}

export function rasterizeRibbon(surf, rb, texture, tl, opts = {}) {
  const span = tl.head - tl.tail;
  if (span < 0.004) return null;
  const len = rb.outer.length;
  const ds = 1 / Math.max(24, len * 3.0);
  const seed = opts.seed ?? 1;
  const z = opts.zSplit;
  let maxCross = 0;

  for (let s = tl.tail; s <= tl.head + 1e-6; s += ds) {
    const rel = clamp((s - tl.tail) / span);
    // Razor-sharp dynamic whip taper at live tail (rel -> 0) and leading tip (rel -> 1)
    const tipTaper = Math.pow(Math.sin(Math.min(1, rel * 1.02) * Math.PI), 0.42);
    const tailPinch = rel < 0.22 ? lerp(0.15, 1.0, rel / 0.22) : 1.0;
    const headSharp = rel > 0.88 ? lerp(1.0, 0.22, (rel - 0.88) / 0.12) : 1.0;
    const wob = 0.86 + 0.28 * fbm2(s * 12, tl.life * 2.5, seed + 5);
    const localThin = tl.thin * clamp(tipTaper * 0.45 + tailPinch * headSharp * 0.65, 0.08, 1.15) * wob;

    const e = edgesAt(rb, s, localThin);
    const cross = Math.hypot(e.ox - e.ix, e.oy - e.iy);
    if (cross < 0.4) continue;
    if (cross > maxCross) maxCross = cross;
    const vs = Math.max(3, Math.ceil(cross * 2.4));
    const back = !!(z && z.enabled && (z.backFirst ? s < z.at : s > z.at));
    const zone = back ? 1 : 0;

    for (let k = 0; k <= vs; k++) {
      const v = k / vs;
      let lv = texture.sample({ s, v, rel, cross, life: tl.life, erode: tl.erode, reveal: tl.reveal, seed });
      if (!lv) continue;
      if (back) lv = Math.max(1, lv - 1);
      surf.put(lerp(e.ix, e.ox, v), lerp(e.iy, e.oy, v), lv, e.tx, e.ty, s, zone);
    }
  }

  // Crisp dark silhouette anchor framing the slash against any game background
  if (texture.darkRim !== false) surf.addDarkRim(3);

  // Budgeted localized glow strictly near the hot cutting front (never washes out whole arc!)
  const glowPower = (1 - tl.erode * 0.85) * 0.55;
  if (glowPower > 0.06) {
    const h0 = edgesAt(rb, clamp(tl.head), tl.thin);
    const h1 = edgesAt(rb, clamp(lerp(tl.tail, tl.head, 0.72)), tl.thin);
    surf.addLight(h0.ox, h0.oy, 9, 0.62 * glowPower);
    surf.addLight((h1.ox + h1.ix) * 0.5, (h1.oy + h1.iy) * 0.5, 11, 0.42 * glowPower);
  }

  const h = edgesAt(rb, clamp(tl.head), tl.thin);
  return {
    headX: h.ox, headY: h.oy,
    head: tl.head, tail: tl.tail,
    width: Math.hypot(h.ox - h.ix, h.oy - h.iy),
    maxWidth: maxCross,
    erode: tl.erode,
    length: len
  };
}
