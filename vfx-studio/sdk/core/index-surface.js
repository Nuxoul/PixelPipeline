/**
 * IndexSurface — the white-box field every asset reads and writes.
 * Pixels store a semantic level (0 empty, 1 darkest rim ... 6 hot core), never a color.
 *   tint : palette slot (0 = layer palette, n = element palette bound to a trait)
 *   zone : 0 = front of character, 1 = behind character
 * Color is only resolved by the compositor, so any asset can be recolored live.
 */
import { lerp } from "./math.js";

export const MAX_LEVEL = 6;

export class IndexSurface {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    const n = w * h;
    this.level = new Uint8Array(n);
    this.tint = new Uint8Array(n);
    this.zone = new Uint8Array(n);
    this.flowX = new Float32Array(n);
    this.flowY = new Float32Array(n);
    this.light = new Float32Array(n);
    this.lightTint = new Uint8Array(n);
    this.edgeDist = new Uint8Array(n);
    this.ucoord = new Float32Array(n);
    this._dist = new Float32Array(n);
    this.clear();
  }

  clear() {
    this.level.fill(0);
    this.tint.fill(0);
    this.zone.fill(0);
    this.flowX.fill(0);
    this.flowY.fill(0);
    this.light.fill(0);
    this.lightTint.fill(0);
    this.edgeDist.fill(255);
    this.ucoord.fill(-1);
    this.activeTint = 0;
    this.activeZone = 0;
    this.edgePoints = [];
    this.hotPoints = [];
    this.count = 0;
    this.cx = this.w / 2;
    this.cy = this.h / 2;
  }

  index(x, y) {
    const xi = Math.round(x), yi = Math.round(y);
    if (xi < 1 || yi < 1 || xi >= this.w - 1 || yi >= this.h - 1) return -1;
    return yi * this.w + xi;
  }

  /** Max-blend write: a pixel only gets brighter. */
  put(x, y, lv, fx = 0, fy = 0, u = -1, zone = this.activeZone) {
    const i = this.index(x, y);
    if (i < 0 || lv <= 0) return;
    lv = Math.min(MAX_LEVEL, lv | 0);
    if (lv > this.level[i]) {
      this.level[i] = lv;
      this.tint[i] = this.activeTint;
      this.zone[i] = zone;
      if (fx || fy) { this.flowX[i] = fx; this.flowY[i] = fy; }
      if (u >= 0) this.ucoord[i] = u;
    }
  }

  /** Write only into empty pixels (draw behind existing shapes). */
  putBehind(x, y, lv, zone = this.activeZone) {
    const i = this.index(x, y);
    if (i < 0 || lv <= 0 || this.level[i] > 0) return;
    this.level[i] = Math.min(MAX_LEVEL, lv | 0);
    this.tint[i] = this.activeTint;
    this.zone[i] = zone;
  }

  line(x0, y0, x1, y1, lv, zone = this.activeZone) {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 1.4));
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      this.put(lerp(x0, x1, t), lerp(y0, y1, t), lv, 0, 0, -1, zone);
    }
  }

  addLight(x, y, r, amount, tint = this.activeTint) {
    const r2 = r * r;
    const x0 = Math.max(0, Math.floor(x - r)), x1 = Math.min(this.w - 1, Math.ceil(x + r));
    const y0 = Math.max(0, Math.floor(y - r)), y1 = Math.min(this.h - 1, Math.ceil(y + r));
    for (let yy = y0; yy <= y1; yy++) {
      for (let xx = x0; xx <= x1; xx++) {
        const d2 = (xx - x) * (xx - x) + (yy - y) * (yy - y);
        if (d2 < r2) {
          const i = yy * this.w + xx;
          const add = amount * (1 - d2 / r2);
          if (add > this.light[i] * 0.5) this.lightTint[i] = tint;
          this.light[i] += add;
        }
      }
    }
  }

  disk(cx, cy, r, lv, fx = 0, fy = 0, zone = this.activeZone) {
    const r2 = r * r;
    const x0 = Math.max(1, Math.floor(cx - r)), x1 = Math.min(this.w - 2, Math.ceil(cx + r));
    const y0 = Math.max(1, Math.floor(cy - r)), y1 = Math.min(this.h - 2, Math.ceil(cy + r));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if ((x - cx) * (x - cx) + (y - cy) * (y - cy) <= r2) this.put(x, y, lv, fx, fy, -1, zone);
      }
    }
  }

  /** Crisp 4-point pixel star glint (cross flash). */
  glint(cx, cy, ax, ay, zone = this.activeZone) {
    const ix = Math.round(ax), iy = Math.round(ay);
    for (let d = 1; d <= ix; d++) {
      const lv = d < ix * 0.35 ? 6 : (d < ix * 0.72 ? 5 : 3);
      this.put(cx + d, cy, lv, 0, 0, -1, zone);
      this.put(cx - d, cy, lv, 0, 0, -1, zone);
    }
    for (let d = 1; d <= iy; d++) {
      const lv = d < iy * 0.35 ? 6 : (d < iy * 0.72 ? 5 : 3);
      this.put(cx, cy + d, lv, 0, 0, -1, zone);
      this.put(cx, cy - d, lv, 0, 0, -1, zone);
    }
    if (ix >= 1 || iy >= 1) this.put(cx, cy, 6, 0, 0, -1, zone);
  }

  /** Scanline polygon fill; `lvOrFn` can be a constant 1..6 or `(x, y) => lv`. */
  poly(pts, lvOrFn, fx = 0, fy = 0, zone = this.activeZone) {
    if (!pts || pts.length < 3) return;
    let minY = 1e9, maxY = -1e9;
    for (const p of pts) {
      if (p[1] < minY) minY = p[1];
      if (p[1] > maxY) maxY = p[1];
    }
    const y0 = Math.max(1, Math.floor(minY));
    const y1 = Math.min(this.h - 2, Math.ceil(maxY));
    const isFn = typeof lvOrFn === "function";
    for (let y = y0; y <= y1; y++) {
      const xs = [];
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
        if ((yi > y) !== (yj > y)) xs.push(xi + ((y - yi) * (xj - xi)) / (yj - yi));
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const x0 = Math.max(1, Math.ceil(xs[k]));
        const x1 = Math.min(this.w - 2, Math.floor(xs[k + 1]));
        for (let x = x0; x <= x1; x++) {
          const lv = isFn ? lvOrFn(x, y) : lvOrFn;
          if (lv > 0) this.put(x, y, lv, fx, fy, -1, zone);
        }
      }
    }
  }

  /** Auto-dense tapered quadratic Bezier ribbon (horns, slashes, claws, tendrils — zero comb gaps). */
  quadRibbon(p0, p1, p2, wStart, wMid, wEnd, lvEdge = 2, lvMid = 4, lvCore = 6, fx = 0, fy = 0, zone = this.activeZone) {
    const approxLen = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) + Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const steps = Math.max(16, Math.ceil(approxLen * 1.8));
    for (let i = 0; i <= steps; i++) {
      const u = i / steps, iu = 1 - u;
      const x = iu * iu * p0[0] + 2 * iu * u * p1[0] + u * u * p2[0];
      const y = iu * iu * p0[1] + 2 * iu * u * p1[1] + u * u * p2[1];
      const tx = 2 * iu * (p1[0] - p0[0]) + 2 * u * (p2[0] - p1[0]);
      const ty = 2 * iu * (p1[1] - p0[1]) + 2 * u * (p2[1] - p1[1]);
      const tl = Math.hypot(tx, ty) || 1;
      const nx = -ty / tl, ny = tx / tl;
      const hw = u < 0.5 ? lerp(wStart, wMid, u * 2) : lerp(wMid, wEnd, (u - 0.5) * 2);
      if (hw < 0.45) continue;
      const samples = Math.max(2, Math.ceil(hw * 2.2));
      for (let j = 0; j <= samples; j++) {
        const k = (j / samples) * 2 - 1;
        const ak = Math.abs(k);
        const lv = ak < 0.3 ? lvCore : (ak < 0.68 ? lvMid : lvEdge);
        this.put(x + nx * k * hw, y + ny * k * hw, lv, fx || tx / tl, fy || ty / tl, -1, zone);
      }
    }
  }

  /** Auto-dense elliptical shockwave ring (zero comb gaps). */
  ring(cx, cy, rx, ry, width = 3, lvCore = 6, lvMid = 4, lvEdge = 2, wobbleFn = null, zone = this.activeZone) {
    const perim = Math.PI * (3 * (rx + ry) - Math.sqrt(Math.max(1, (3 * rx + ry) * (rx + 3 * ry))));
    const segs = Math.max(36, Math.ceil(perim * 1.6));
    const steps = Math.max(1, Math.ceil(width * 1.6));
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const wob = wobbleFn ? wobbleFn(a, ca, sa) : 0;
      const px = cx + ca * (rx + wob * 0.6);
      const py = cy + sa * (ry + wob);
      for (let j = 0; j < steps; j++) {
        const k = j / steps;
        const d = k * width;
        const lv = k < 0.28 ? lvCore : (k < 0.68 ? lvMid : lvEdge);
        this.put(px - ca * d, py - sa * d, lv, ca, sa, -1, zone);
      }
    }
  }

  /** Crisp 1px dark silhouette anchor (lv=1) around outer boundary of bright pixels (optional polish pass) */
  addDarkRim(minNeighborLv = 2) {
    const { w, h, level, tint, zone } = this;
    const src = level.slice();
    for (let y = 1; y < h - 1; y++) {
      const row = y * w;
      for (let x = 1; x < w - 1; x++) {
        const i = row + x;
        if (src[i] > 0) continue;
        let maxN = 0, nIdx = -1;
        const nb = [i - 1, i + 1, i - w, i + w];
        for (const k of nb) {
          if (src[k] > maxN) { maxN = src[k]; nIdx = k; }
        }
        if (maxN >= minNeighborLv) {
          level[i] = 1;
          tint[i] = tint[nIdx];
          zone[i] = zone[nIdx];
        }
      }
    }
  }

  /** Distance-to-shape field, boundary points, hot points and centroid. */
  computeFields(maxBand = 10) {
    const { w, h, level } = this;
    const d = this._dist;
    for (let i = 0; i < w * h; i++) d[i] = level[i] > 0 ? 0 : 1e4;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (d[i] === 0) continue;
        let v = d[i];
        if (x > 0) v = Math.min(v, d[i - 1] + 1);
        if (y > 0) {
          v = Math.min(v, d[i - w] + 1);
          if (x > 0) v = Math.min(v, d[i - w - 1] + 1.414);
          if (x < w - 1) v = Math.min(v, d[i - w + 1] + 1.414);
        }
        d[i] = v;
      }
    }
    for (let y = h - 1; y >= 0; y--) {
      for (let x = w - 1; x >= 0; x--) {
        const i = y * w + x;
        if (d[i] === 0) continue;
        let v = d[i];
        if (x < w - 1) v = Math.min(v, d[i + 1] + 1);
        if (y < h - 1) {
          v = Math.min(v, d[i + w] + 1);
          if (x < w - 1) v = Math.min(v, d[i + w + 1] + 1.414);
          if (x > 0) v = Math.min(v, d[i + w - 1] + 1.414);
        }
        d[i] = v;
      }
    }
    const edge = [], hot = [];
    let sx = 0, sy = 0, count = 0;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const dv = d[i];
        this.edgeDist[i] = dv === 0 ? 0 : (dv > maxBand ? 255 : Math.round(dv));
        const lv = level[i];
        if (!lv) continue;
        count++; sx += x; sy += y;
        if (lv === MAX_LEVEL) hot.push([x, y]);
        if (!level[i - 1] || !level[i + 1] || !level[i - w] || !level[i + w]) edge.push([x, y]);
      }
    }
    this.edgePoints = edge;
    this.hotPoints = hot;
    this.count = count;
    if (count) { this.cx = sx / count; this.cy = sy / count; }
  }

  snapshot() {
    return { level: this.level.slice(), tint: this.tint.slice(), zone: this.zone.slice() };
  }
}
