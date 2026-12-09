/**
 * IndexSurface — the white-box field every asset reads and writes.
 * Pixels store a semantic level (0 empty, 1 darkest rim ... 6 hot core), never a color.
 *   tint : palette slot (0 = layer palette, n = element palette bound to a trait)
 *   zone : 0 = front of character, 1 = behind character
 *
 * V2 Performance Upgrades:
 * - Tracks exact content & light dirty bounding boxes so `computeFields`, `addDarkRim`,
 *   and `composeSurface` skip empty canvas margins (3x-8x speedup).
 * - Uses 32-bit word scan verification inside `computeFields` so external callers writing
 *   directly to `surf.level[i]` are always respected with bit-exact accuracy.
 */
import { BAYER4, clamp, lerp } from "./math.js";
import { measureSurfaceBounds } from "./transform.js";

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
    this.softLevel = new Uint8Array(n);
    this.softAlpha = new Float32Array(n);
    this.softTint = new Uint8Array(n);
    this.softZone = new Uint8Array(n);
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
    this.softLevel.fill(0);
    this.softAlpha.fill(0);
    this.softTint.fill(0);
    this.softZone.fill(0);
    this.edgeDist.fill(255);
    this.ucoord.fill(-1);
    this.activeTint = 0;
    this.activeZone = 0;
    this.edgePoints = [];
    this.hotPoints = [];
    this.count = 0;
    this.cx = this.w / 2;
    this.cy = this.h / 2;
    this.minX = this.w;
    this.minY = this.h;
    this.maxX = -1;
    this.maxY = -1;
    this.lightMinX = this.w;
    this.lightMinY = this.h;
    this.lightMaxX = -1;
    this.lightMaxY = -1;
    this.softMinX = this.w;
    this.softMinY = this.h;
    this.softMaxX = -1;
    this.softMaxY = -1;
    this._fieldsComputed = false;
  }

  _markBounds(x0, y0, x1, y1) {
    if (x0 < this.minX) this.minX = x0;
    if (y0 < this.minY) this.minY = y0;
    if (x1 > this.maxX) this.maxX = x1;
    if (y1 > this.maxY) this.maxY = y1;
  }

  _markLightBounds(x0, y0, x1, y1) {
    if (x0 < this.lightMinX) this.lightMinX = x0;
    if (y0 < this.lightMinY) this.lightMinY = y0;
    if (x1 > this.lightMaxX) this.lightMaxX = x1;
    if (y1 > this.lightMaxY) this.lightMaxY = y1;
  }

  _markSoftBounds(x0, y0, x1, y1) {
    if (x0 < this.softMinX) this.softMinX = x0;
    if (y0 < this.softMinY) this.softMinY = y0;
    if (x1 > this.softMaxX) this.softMaxX = x1;
    if (y1 > this.softMaxY) this.softMaxY = y1;
  }

  hasContent() {
    return this.maxX >= this.minX && this.maxY >= this.minY;
  }

  hasLightDirty() {
    return this.lightMaxX >= this.lightMinX && this.lightMaxY >= this.lightMinY;
  }

  hasSoftDirty() {
    return this.softMaxX >= this.softMinX && this.softMaxY >= this.softMinY;
  }

  index(x, y) {
    const xi = Math.round(x), yi = Math.round(y);
    if (xi < 1 || yi < 1 || xi >= this.w - 1 || yi >= this.h - 1) return -1;
    return yi * this.w + xi;
  }

  /** Max-blend write: a pixel only gets brighter. */
  put(x, y, lv, fx = 0, fy = 0, u = -1, zone = this.activeZone) {
    const xi = Math.round(x), yi = Math.round(y);
    if (xi < 1 || yi < 1 || xi >= this.w - 1 || yi >= this.h - 1 || lv <= 0) return;
    const i = yi * this.w + xi;
    lv = Math.min(MAX_LEVEL, lv | 0);
    if (lv > this.level[i]) {
      this.level[i] = lv;
      this.tint[i] = this.activeTint;
      this.zone[i] = zone;
      if (fx || fy) { this.flowX[i] = fx; this.flowY[i] = fy; }
      if (u >= 0) this.ucoord[i] = u;
      if (xi < this.minX) this.minX = xi;
      if (xi > this.maxX) this.maxX = xi;
      if (yi < this.minY) this.minY = yi;
      if (yi > this.maxY) this.maxY = yi;
    }
  }

  /** Write only into empty pixels (draw behind existing shapes). */
  putBehind(x, y, lv, zone = this.activeZone) {
    const xi = Math.round(x), yi = Math.round(y);
    if (xi < 1 || yi < 1 || xi >= this.w - 1 || yi >= this.h - 1 || lv <= 0) return;
    const i = yi * this.w + xi;
    if (this.level[i] > 0) return;
    this.level[i] = Math.min(MAX_LEVEL, lv | 0);
    this.tint[i] = this.activeTint;
    this.zone[i] = zone;
    if (xi < this.minX) this.minX = xi;
    if (xi > this.maxX) this.maxX = xi;
    if (yi < this.minY) this.minY = yi;
    if (yi > this.maxY) this.maxY = yi;
  }

  /** Painter-order overwrite write (allows crisp dark cores / eclipses over bright energy). */
  putOverwrite(x, y, lv, fx = 0, fy = 0, zone = this.activeZone) {
    const xi = Math.round(x), yi = Math.round(y);
    if (xi < 1 || yi < 1 || xi >= this.w - 1 || yi >= this.h - 1 || lv <= 0) return;
    const i = yi * this.w + xi;
    this.level[i] = Math.min(MAX_LEVEL, lv | 0);
    this.tint[i] = this.activeTint;
    this.zone[i] = zone;
    if (fx || fy) { this.flowX[i] = fx; this.flowY[i] = fy; }
    if (xi < this.minX) this.minX = xi;
    if (xi > this.maxX) this.maxX = xi;
    if (yi < this.minY) this.minY = yi;
    if (yi > this.maxY) this.maxY = yi;
  }

  /** 4x4 Bayer ordered-dither pixel write (crisp pixel-art trails, energy fades & frost). */
  dot(x, y, lv, alpha = 1, fx = 0, fy = 0, zone = this.activeZone, overwrite = false) {
    if (lv <= 0 || alpha <= 0.004) return;
    const xi = Math.round(x), yi = Math.round(y);
    if (xi < 1 || yi < 1 || xi >= this.w - 1 || yi >= this.h - 1) return;
    if (alpha < 1 && alpha <= BAYER4[((yi & 3) << 2) | (xi & 3)]) return;
    if (overwrite) this.putOverwrite(xi, yi, lv, fx, fy, zone);
    else this.put(xi, yi, lv, fx, fy, -1, zone);
  }

  /** Palette-driven translucent smoke/vapour/mist pixel write (zero checkerboard artifacts). */
  putSoft(x, y, lv, alpha = 0.45, zone = this.activeZone) {
    if (lv <= 0 || alpha <= 0.01) return;
    const xi = Math.round(x), yi = Math.round(y);
    if (xi < 1 || yi < 1 || xi >= this.w - 1 || yi >= this.h - 1) return;
    const a = clamp(alpha, 0, 0.94);
    const i = yi * this.w + xi;
    const prevA = this.softAlpha[i];
    const nextA = clamp(a + prevA * (1 - a), 0, 0.94);
    if (prevA <= 0.01) {
      this.softLevel[i] = Math.min(MAX_LEVEL, Math.max(1, lv | 0));
      this.softTint[i] = this.activeTint;
      this.softZone[i] = zone;
    } else {
      const k = a / Math.max(0.001, nextA);
      const blended = Math.round(this.softLevel[i] * (1 - k) + Math.min(MAX_LEVEL, Math.max(1, lv | 0)) * k);
      this.softLevel[i] = Math.min(MAX_LEVEL, Math.max(1, blended));
      if (a >= prevA * 0.65) {
        this.softTint[i] = this.activeTint;
        this.softZone[i] = zone;
      }
    }
    this.softAlpha[i] = nextA;
    if (xi < this.softMinX) this.softMinX = xi;
    if (xi > this.softMaxX) this.softMaxX = xi;
    if (yi < this.softMinY) this.softMinY = yi;
    if (yi > this.softMaxY) this.softMaxY = yi;
  }

  /** Soft translucent puff disc for layered smoke, vapour, frost mist & dust (palette-driven). */
  softDisc(cx, cy, r, lvOrFn = 3, alphaOrFn = 0.45, zone = this.activeZone) {
    if (r < 0.45) {
      const lv = typeof lvOrFn === "function" ? lvOrFn(0, 0) : lvOrFn;
      const a = typeof alphaOrFn === "function" ? alphaOrFn(0, 0) : alphaOrFn;
      this.putSoft(cx, cy, lv, a, zone);
      return;
    }
    const r2 = r * r;
    const x0 = Math.max(1, Math.floor(cx - r)), x1 = Math.min(this.w - 2, Math.ceil(cx + r));
    const y0 = Math.max(1, Math.floor(cy - r)), y1 = Math.min(this.h - 2, Math.ceil(cy + r));
    const isLvFn = typeof lvOrFn === "function";
    const isAFn = typeof alphaOrFn === "function";
    for (let y = y0; y <= y1; y++) {
      const dy = y - cy;
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx;
        const d2 = dx * dx + dy * dy;
        if (d2 > r2) continue;
        const d = Math.sqrt(d2) / r;
        const ang = (isLvFn || isAFn) ? Math.atan2(dy, dx) : 0;
        const lv = isLvFn ? lvOrFn(d, ang) : lvOrFn;
        const a = isAFn ? alphaOrFn(d, ang) : alphaOrFn;
        if (lv > 0 && a > 0.01) this.putSoft(x, y, lv, a, zone);
      }
    }
  }

  /** Erase a hard pixel (for black-core voids, Swiss-cheese smoke cutouts, and negative space). */
  clearPixel(x, y) {
    const xi = Math.round(x), yi = Math.round(y);
    if (xi < 1 || yi < 1 || xi >= this.w - 1 || yi >= this.h - 1) return;
    this.level[yi * this.w + xi] = 0;
  }

  /** Carve a circular negative-space hole out of existing hard pixels. */
  carveDisc(cx, cy, r) {
    if (r <= 0.3) return;
    const r2 = r * r;
    const x0 = Math.max(1, Math.floor(cx - r)), x1 = Math.min(this.w - 2, Math.ceil(cx + r));
    const y0 = Math.max(1, Math.floor(cy - r)), y1 = Math.min(this.h - 2, Math.ceil(cy + r));
    for (let y = y0; y <= y1; y++) {
      const dy = y - cy;
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx;
        if (dx * dx + dy * dy <= r2) this.level[y * this.w + x] = 0;
      }
    }
  }

  line(x0, y0, x1, y1, lv, zone = this.activeZone, fx = 0, fy = 0) {
    // Support thick-stroke overload: line(x0, y0, x1, y1, width, lv, fx, fy)
    if (arguments.length >= 7) {
      const width = Math.max(0.5, Number(lv) || 1);
      const strokeLv = Math.min(MAX_LEVEL, Math.max(1, Number(zone) | 0));
      const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 1.4));
      for (let k = 0; k <= n; k++) {
        const t = k / n;
        this.disk(lerp(x0, x1, t), lerp(y0, y1, t), width * 0.5, strokeLv, fx, fy, this.activeZone);
      }
      return;
    }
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
    if (x1 < x0 || y1 < y0) return;
    this._markLightBounds(x0, y0, x1, y1);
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

  /** Alias for disk() to match UK spelling used in reference cards & generated scripts. */
  disc(cx, cy, r, lv, fx = 0, fy = 0, zone = this.activeZone) {
    this.disk(cx, cy, r, lv, fx, fy, zone);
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

  /** Crisp 1px dark silhouette anchor (lv=1) around outer boundary of bright pixels (dirty-AABB accelerated). */
  addDarkRim(minNeighborLv = 2) {
    const bounds = this.hasContent()
      ? { minX: this.minX, minY: this.minY, maxX: this.maxX, maxY: this.maxY }
      : measureSurfaceBounds(this);
    if (!bounds) return;

    const { w, h, level, tint, zone } = this;
    const src = level.slice();
    const y0 = Math.max(1, bounds.minY - 1);
    const y1 = Math.min(h - 2, bounds.maxY + 1);
    const x0 = Math.max(1, bounds.minX - 1);
    const x1 = Math.min(w - 2, bounds.maxX + 1);

    for (let y = y0; y <= y1; y++) {
      const row = y * w;
      for (let x = x0; x <= x1; x++) {
        const i = row + x;
        if (src[i] > 0) continue;
        let maxN = 0, nIdx = -1;
        if (src[i - 1] > maxN) { maxN = src[i - 1]; nIdx = i - 1; }
        if (src[i + 1] > maxN) { maxN = src[i + 1]; nIdx = i + 1; }
        if (src[i - w] > maxN) { maxN = src[i - w]; nIdx = i - w; }
        if (src[i + w] > maxN) { maxN = src[i + w]; nIdx = i + w; }
        if (maxN >= minNeighborLv) {
          level[i] = 1;
          tint[i] = tint[nIdx];
          zone[i] = zone[nIdx];
          this._markBounds(x, y, x, y);
        }
      }
    }
  }

  /** Distance-to-shape field, boundary points, hot points and centroid (dirty-AABB BFS). */
  computeFields(maxBand = 10) {
    const { w, h, level } = this;
    const bounds = measureSurfaceBounds(this);
    if (this._fieldsComputed) {
      this.edgeDist.fill(255);
    }
    this._fieldsComputed = true;

    if (!bounds) {
      this.minX = w; this.minY = h; this.maxX = -1; this.maxY = -1;
      this.edgePoints = [];
      this.hotPoints = [];
      this.count = 0;
      this.cx = w / 2;
      this.cy = h / 2;
      return;
    }

    this.minX = bounds.minX;
    this.minY = bounds.minY;
    this.maxX = bounds.maxX;
    this.maxY = bounds.maxY;

    const pad = Math.max(2, maxBand + 1);
    const bx0 = Math.max(0, bounds.minX - pad);
    const bx1 = Math.min(w - 1, bounds.maxX + pad);
    const by0 = Math.max(0, bounds.minY - pad);
    const by1 = Math.min(h - 1, bounds.maxY + pad);

    const d = this._dist;
    for (let y = by0; y <= by1; y++) {
      const row = y * w;
      for (let x = bx0; x <= bx1; x++) {
        d[row + x] = level[row + x] > 0 ? 0 : 1e4;
      }
    }

    for (let y = by0; y <= by1; y++) {
      const row = y * w;
      for (let x = bx0; x <= bx1; x++) {
        const i = row + x;
        if (d[i] === 0) continue;
        let v = d[i];
        if (x > bx0) v = Math.min(v, d[i - 1] + 1);
        if (y > by0) {
          v = Math.min(v, d[i - w] + 1);
          if (x > bx0) v = Math.min(v, d[i - w - 1] + 1.414);
          if (x < bx1) v = Math.min(v, d[i - w + 1] + 1.414);
        }
        d[i] = v;
      }
    }

    for (let y = by1; y >= by0; y--) {
      const row = y * w;
      for (let x = bx1; x >= bx0; x--) {
        const i = row + x;
        if (d[i] === 0) continue;
        let v = d[i];
        if (x < bx1) v = Math.min(v, d[i + 1] + 1);
        if (y < by1) {
          v = Math.min(v, d[i + w] + 1);
          if (x < bx1) v = Math.min(v, d[i + w + 1] + 1.414);
          if (x > bx0) v = Math.min(v, d[i + w - 1] + 1.414);
        }
        d[i] = v;
      }
    }

    const edge = [], hot = [];
    let sx = 0, sy = 0, count = 0;
    const cy0 = Math.max(1, by0), cy1 = Math.min(h - 2, by1);
    const cx0 = Math.max(1, bx0), cx1 = Math.min(w - 2, bx1);

    for (let y = cy0; y <= cy1; y++) {
      const row = y * w;
      for (let x = cx0; x <= cx1; x++) {
        const i = row + x;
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
