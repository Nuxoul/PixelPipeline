/** Cubic Bézier with arc-length parameterization (s ∈ [0,1] is uniform along the path). */
import { clamp } from "./math.js";

export function cubicPoint(p, t) {
  const [p0, p1, p2, p3] = p;
  const mt = 1 - t;
  const a = mt * mt * mt, b = 3 * mt * mt * t, c = 3 * mt * t * t, d = t * t * t;
  return [
    a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0],
    a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]
  ];
}

export function cubicTangent(p, t) {
  const [p0, p1, p2, p3] = p;
  const mt = 1 - t;
  const a = 3 * mt * mt, b = 6 * mt * t, c = 3 * t * t;
  let x = a * (p1[0] - p0[0]) + b * (p2[0] - p1[0]) + c * (p3[0] - p2[0]);
  let y = a * (p1[1] - p0[1]) + b * (p2[1] - p1[1]) + c * (p3[1] - p2[1]);
  let l = Math.hypot(x, y);
  if (l < 1e-6) {
    x = p3[0] - p0[0];
    y = p3[1] - p0[1];
    l = Math.hypot(x, y) || 1;
  }
  return [x / l, y / l];
}

export class ArcCurve {
  constructor(points, samples = 96) {
    this.points = points;
    this.samples = samples;
    this.ts = new Float32Array(samples + 1);
    this.ls = new Float32Array(samples + 1);
    let prev = cubicPoint(points, 0), acc = 0;
    for (let i = 0; i <= samples; i++) {
      const t = i / samples;
      const p = cubicPoint(points, t);
      acc += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
      this.ts[i] = t;
      this.ls[i] = acc;
      prev = p;
    }
    this.length = Math.max(1e-6, acc);
  }

  tAt(s) {
    const target = clamp(s) * this.length;
    let lo = 0, hi = this.samples;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.ls[mid] < target) lo = mid + 1; else hi = mid;
    }
    if (lo === 0) return 0;
    const l0 = this.ls[lo - 1], l1 = this.ls[lo];
    const f = l1 > l0 ? (target - l0) / (l1 - l0) : 0;
    return this.ts[lo - 1] + (this.ts[lo] - this.ts[lo - 1]) * f;
  }

  at(s) {
    const t = this.tAt(s);
    const [x, y] = cubicPoint(this.points, t);
    const [tx, ty] = cubicTangent(this.points, t);
    return { x, y, tx, ty };
  }

  nearest(x, y, steps = 160) {
    let best = 0, bestD = Infinity;
    for (let i = 0; i <= steps; i++) {
      const s = i / steps;
      const p = this.at(s);
      const d = (p.x - x) ** 2 + (p.y - y) ** 2;
      if (d < bestD) { bestD = d; best = s; }
    }
    return { s: best, dist: Math.sqrt(bestD) };
  }
}
