/**
 * Elements (Layer 1): 7-step hue-shifted ramp + continuous physical motion parameters +
 * crisp pixel micro-physics `decorate()` + immutable audioKit ID.
 */
import { fbm2 } from "../../core/math.js";

const pick = (pts, rng) => pts[(rng() * pts.length) | 0];

// PixelPipeline: decorations take the front/back zone of the shape pixel they grow from, so a slash or
// disk that is partly behind the character (zone 1) does not get its flames / shards drawn in front of it.
const zoneAt = (surf, x, y) => { const i = surf.index(x, y); return i >= 0 && surf.level[i] ? surf.zone[i] : surf.activeZone; };
// Zone of the nearest lit pixel for every pixel (two-pass sweep); null when nothing is behind the character.
function nearestZoneMap(surf) {
  const { w, h, level, zone } = surf;
  let any = false;
  for (let i = 0; i < w * h; i++) if (level[i] && zone[i]) { any = true; break; }
  if (!any) return null;
  const d = new Float32Array(w * h), z = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) { d[i] = level[i] ? 0 : 1e4; z[i] = level[i] ? zone[i] : 0; }
  const relax = (i, j, c) => { if (d[j] + c < d[i]) { d[i] = d[j] + c; z[i] = z[j]; } };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (x > 0) relax(i, i - 1, 1);
    if (y > 0) { relax(i, i - w, 1); if (x > 0) relax(i, i - w - 1, 1.414); if (x < w - 1) relax(i, i - w + 1, 1.414); }
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x;
    if (x < w - 1) relax(i, i + 1, 1);
    if (y < h - 1) { relax(i, i + w, 1); if (x < w - 1) relax(i, i + w + 1, 1.414); if (x > 0) relax(i, i + w - 1, 1.414); }
  }
  return z;
}

export const fire = {
  id: "fire", type: "element", name: "火", audioKit: "fire",
  description: "像素流火 · 顺势平流翻涌的连绵焰浪、负空间火洞与剥离火片",
  palette: ["#1c0710", "#59131e", "#a8241d", "#e3561e", "#ff9524", "#ffe15e", "#fffbe0"],
  motion: { rise: -1.4, jitter: 2.2, breakup: 0.65, hollowCore: false },
  decorate(surf, pts, ctx) {
    if (!pts.length) return;
    const { w, h, edgeDist, level } = surf;
    const f = ctx.frame || 0;
    const seed = ctx.seed || 7;

    // Average motion flow across silhouette edge so the flame mantle streams cohesively
    let avgFx = 0, avgFy = 0;
    for (let i = 0; i < pts.length; i++) {
      const idx = surf.index(pts[i][0], pts[i][1]);
      if (idx >= 0) { avgFx += surf.flowX[idx]; avgFy += surf.flowY[idx]; }
    }
    // PixelPipeline: judge the MEAN flow (was the sum, so any shape counted as "moving"); a burst whose
    // flows cancel out now gets buoyant upward flames instead of flames streaming down
    const fl = Math.hypot(avgFx, avgFy) / Math.max(1, pts.length);
    // Flame streams opposite to weapon velocity + upward heat buoyancy
    const al = Math.hypot(avgFx, avgFy) || 1;
    let streamX = fl > 0.2 ? -(avgFx / al) * 0.85 : 0;
    let streamY = fl > 0.2 ? -(avgFy / al) * 0.85 - 0.55 : -1.0;
    const sl = Math.hypot(streamX, streamY) || 1;
    streamX /= sl; streamY /= sl;

    // 1. Cohesive flowing flame mantle sculpted on the distance field via advected FBM turbulence
    const tShiftX = -streamX * f * 0.52;
    const tShiftY = -streamY * f * 0.52;
    const maxBand = 10;
    const nearZone = nearestZoneMap(surf); // PixelPipeline

    for (let y = 1; y < h - 1; y++) {
      const row = y * w;
      for (let x = 1; x < w - 1; x++) {
        const i = row + x;
        const d = edgeDist[i];
        if (d === 0 || d > maxBand) continue;

        // Domain-warped FBM for organic, sweeping pixel flame billows & cutouts
        const warpX = (fbm2(x * 0.08 + tShiftX * 0.7, y * 0.08 + tShiftY * 0.7, seed + 13, 2) - 0.5) * 6.5;
        const warpY = (fbm2(x * 0.08 + tShiftX * 0.7 + 19, y * 0.08 + tShiftY * 0.7, seed + 29, 2) - 0.5) * 6.5;

        // Directional stretch along stream vector makes flames flow cleanly
        const sx = (x + warpX) * 0.095 + tShiftX;
        const sy = (y + warpY) * 0.095 + tShiftY;
        const nBroad = fbm2(sx, sy, seed + 3, 3);
        const nDetail = fbm2(sx * 2.2 + 7, sy * 2.2 - f * 0.25, seed + 47, 2);

        // Strong contrast between deep troughs (0..1px) and surging flame crests (up to 10px)
        const rx = x - surf.cx, ry = y - surf.cy;
        const rl = Math.hypot(rx, ry) || 1;
        const align = (rx / rl) * streamX + (ry / rl) * streamY; // -1..1
        const crest = Math.max(0, (nBroad - 0.34) * 1.55);
        const reach = (1.5 + Math.max(0, align + 0.3) * 5.2) * (0.35 + crest * 1.35);

        // Natural pixel flame cutouts carved by detail turbulence
        const heat = (1 - d / Math.max(1.2, reach)) + (nDetail - 0.52) * 0.45;
        if (heat <= 0.08) continue;

        let lv;
        if (heat > 0.72 && d <= 2) lv = 5;
        else if (heat > 0.50) lv = 4;
        else if (heat > 0.30) lv = 3;
        else if (heat > 0.16) lv = 2;
        else lv = 1;

        surf.putBehind(x, y, lv, nearZone ? nearZone[i] : surf.activeZone);
      }
    }

    // 2. Crisp detached flame wisps & hot sparks carried downstream
    const sparkCount = Math.min(12, Math.max(4, Math.ceil(pts.length * 0.06)));
    for (let k = 0; k < sparkCount; k++) {
      const [bx, by] = pick(pts, ctx.rng);
      const dist = 6 + ctx.rng() * 12;
      const jitter = (fbm2(bx * 0.15, by * 0.15 + f * 0.4, seed + 83, 2) - 0.5) * 8;
      const ex = bx + streamX * dist - streamY * jitter;
      const ey = by + streamY * dist + streamX * jitter;
      const hot = dist < 12;
      const zn = zoneAt(surf, bx, by); // PixelPipeline
      surf.put(ex, ey, hot ? 6 : 5, streamX, streamY, -1, zn);
      if (k % 2 === 0) {
        surf.putBehind(ex - streamX, ey - streamY, hot ? 4 : 3, zn);
        surf.putBehind(ex - streamX * 2, ey - streamY * 2, 2, zn);
      }
      if (hot && k % 3 === 0) surf.addLight(ex, ey, 4.5, 0.28);
    }
  }
};

export const ice = {
  id: "ice", type: "element", name: "冰", audioKit: "ice",
  description: "寒霜色阶 · 凝滞冻结 · 尖锐菱形冰晶棱刺与四芒寒芒",
  palette: ["#061126", "#102b59", "#1a5596", "#2c93d4", "#68e1ff", "#ccf9ff", "#ffffff"],
  motion: { rise: 0, jitter: 0, breakup: 0.18, hollowCore: false },
  decorate(surf, pts, ctx) {
    if (!pts.length) return;
    const f = ctx.frame || 0;
    const n = Math.min(14, Math.max(5, Math.ceil(pts.length * 0.10)));
    const zone0 = surf.activeZone; // PixelPipeline: decorations follow the zone of their source pixel
    for (let k = 0; k < n; k++) {
      const [x, y] = pick(pts, ctx.rng);
      surf.activeZone = zoneAt(surf, x, y);
      // Outward crystal growth vector biased away from center
      const rx = x - surf.cx, ry = y - surf.cy;
      const rl = Math.hypot(rx, ry) || 1;
      const ang = Math.atan2(ry / rl, rx / rl) + (ctx.rng() - 0.5) * 1.1;
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const nx = -sa, ny = ca;
      const len = 4 + ((ctx.rng() * 5) | 0);
      const wid = 1.2 + ctx.rng() * 1.1;

      // Crisp 4-point faceted crystal shard polygon
      surf.poly([
        [x - ca * 1.2, y - sa * 1.2],
        [x + ca * (len * 0.38) + nx * wid, y + sa * (len * 0.38) + ny * wid],
        [x + ca * len, y + sa * len],
        [x + ca * (len * 0.38) - nx * wid, y + sa * (len * 0.38) - ny * wid]
      ], (px, py) => {
        const dTip = Math.hypot(px - (x + ca * len), py - (y + sa * len));
        return dTip < 2.2 ? 6 : (dTip < len * 0.55 ? 5 : 3);
      }, ca, sa);

      // Sharp 4-point frost glint on alternating crystals
      if ((k + f) % 3 === 0) {
        const gx = x + ca * (len + 2), gy = y + sa * (len + 2);
        surf.glint(gx, gy, 3, 3);
        surf.addLight(gx, gy, 4.5, 0.32);
      }
    }
    surf.activeZone = zone0;
  }
};

export const thunder = {
  id: "thunder", type: "element", name: "雷", audioKit: "thunder",
  description: "高压雷紫色阶 · 锯齿瞬闪 · 分叉击穿电弧与电离星火",
  palette: ["#11072e", "#2b1670", "#4d32cc", "#4c7cf5", "#7be8ff", "#e2fcff", "#fffff0"],
  motion: { rise: 0, jitter: 2.6, breakup: 0.30, hollowCore: false },
  decorate(surf, pts, ctx) {
    if (!pts.length) return;
    const n = Math.min(11, Math.max(4, Math.ceil(pts.length * 0.085)));
    const zone0 = surf.activeZone; // PixelPipeline: decorations follow the zone of their source pixel
    for (let k = 0; k < n; k++) {
      const [x, y] = pick(pts, ctx.rng);
      surf.activeZone = zoneAt(surf, x, y);
      const rx = x - surf.cx, ry = y - surf.cy;
      const rl = Math.hypot(rx, ry) || 1;
      const dx = rx / rl, dy = ry / rl;
      const reach = 5 + ctx.rng() * 8;
      const m1x = x + dx * reach * 0.45 + (ctx.rng() - 0.5) * 7;
      const m1y = y + dy * reach * 0.45 + (ctx.rng() - 0.5) * 7;
      const ex = x + dx * reach + (ctx.rng() - 0.5) * 8;
      const ey = y + dy * reach + (ctx.rng() - 0.5) * 8;

      // Ionized outer glow pixels behind crisp white-hot core
      surf.putBehind(m1x + 1, m1y, 3);
      surf.putBehind(m1x - 1, m1y, 3);
      surf.line(x, y, m1x, m1y, 5);
      surf.line(m1x, m1y, ex, ey, 6);
      surf.put(m1x, m1y, 6);

      // Secondary dielectric twig fork
      if (k % 2 === 0) {
        const fx = m1x + (ctx.rng() - 0.5) * 9;
        const fy = m1y + (ctx.rng() - 0.5) * 9;
        surf.line(m1x, m1y, fx, fy, 4);
        surf.put(fx, fy, 6);
        surf.addLight(m1x, m1y, 5.5, 0.42);
      }
    }
    surf.activeZone = zone0;
  }
};

export const venom = {
  id: "venom", type: "element", name: "毒", audioKit: "venom",
  description: "酸腐毒绿色阶 · 重力粘稠下滴 · 腐蚀气泡与暗边毒珠",
  palette: ["#130a21", "#1d3823", "#2d6e28", "#5bb828", "#a8ee36", "#e4ff82", "#fbffe0"],
  motion: { rise: 1.5, jitter: 0.9, breakup: 0.52, hollowCore: false },
  decorate(surf, pts, ctx) {
    if (!pts.length) return;
    const n = Math.min(14, Math.ceil(pts.length * 0.10));
    const zone0 = surf.activeZone; // PixelPipeline: decorations follow the zone of their source pixel
    for (let k = 0; k < n; k++) {
      const [x, y] = pick(pts, ctx.rng);
      surf.activeZone = zoneAt(surf, x, y);
      const drop = 3 + ((ctx.rng() * 8) | 0);
      surf.line(x, y, x, y + drop - 2, 2);
      surf.disk(x, y + drop, 1.4, 4, 0, 1);
      surf.put(x, y + drop - 1, 6);
      surf.putBehind(x, y + drop + 2, 1);
      if (k % 3 === 0) {
        // Acidic hollow bubble floating slightly off-edge
        const bx = x + Math.round((ctx.rng() - 0.5) * 8);
        const by = y - 2 - ((ctx.rng() * 5) | 0);
        surf.disk(bx, by, 1.8, 3);
        surf.put(bx, by, 1);
        surf.put(bx - 1, by - 1, 6);
      }
    }
    surf.activeZone = zone0;
  }
};

export const voidElement = {
  id: "void", type: "element", name: "虚空", audioKit: "void",
  description: "深渊暗紫色阶 · 黑曜空洞暗核 · 空间碎裂折射片与引力丝",
  palette: ["#05010d", "#1d073b", "#4f127a", "#9924a8", "#e64292", "#ff99cc", "#fff0fa"],
  motion: { rise: -0.25, jitter: 0.5, breakup: 0.36, hollowCore: true },
  decorate(surf, pts, ctx) {
    if (!pts.length) return;
    const n = Math.min(14, Math.max(5, Math.ceil(pts.length * 0.10)));
    const zone0 = surf.activeZone; // PixelPipeline: decorations follow the zone of their source pixel
    for (let k = 0; k < n; k++) {
      const [x, y] = pick(pts, ctx.rng);
      surf.activeZone = zoneAt(surf, x, y);
      const rx = x - surf.cx, ry = y - surf.cy;
      const rl = Math.hypot(rx, ry) || 1;
      const dist = 3 + ctx.rng() * 9;
      const sx = x + (rx / rl) * dist + (ctx.rng() - 0.5) * 4;
      const sy = y + (ry / rl) * dist + (ctx.rng() - 0.5) * 4;

      // Obsidian void core shard with razor-hot magenta refraction rim
      if (k % 2 === 0) {
        surf.disk(sx, sy, 2.2, 5);
        const ci = surf.index(Math.round(sx), Math.round(sy));
        if (ci >= 0) { surf.level[ci] = 1; surf.tint[ci] = surf.activeTint; }
        surf.put(sx + 1, sy - 1, 6);
        surf.addLight(sx, sy, 4.5, 0.34);
      } else {
        // Space-tear micro-slit
        const tx = -ry / rl, ty = rx / rl;
        surf.line(sx - tx * 3, sy - ty * 3, sx + tx * 3, sy + ty * 3, 5);
        surf.put(sx, sy, 1);
        surf.put(sx + tx * 3, sy + ty * 3, 6);
      }
    }
    surf.activeZone = zone0;
  }
};

export const holy = {
  id: "holy", type: "element", name: "圣辉", audioKit: "holy",
  description: "帝王圣金色阶 · 轻盈上升神辉 · 十字星芒微粒与圣光尘埃",
  palette: ["#1c1205", "#4a300c", "#8f5f16", "#d49a24", "#ffd24d", "#fff0a6", "#ffffff"],
  motion: { rise: -0.85, jitter: 0.2, breakup: 0.24, hollowCore: false },
  decorate(surf, pts, ctx) {
    if (!pts.length) return;
    const f = ctx.frame || 0;
    const n = Math.min(14, Math.max(5, Math.ceil(pts.length * 0.09)));
    const zone0 = surf.activeZone; // PixelPipeline: decorations follow the zone of their source pixel
    for (let k = 0; k < n; k++) {
      const [x, y0] = pick(pts, ctx.rng);
      surf.activeZone = zoneAt(surf, x, y0);
      const lift = 3 + ((ctx.rng() * 9) | 0);
      const y = y0 - lift;
      const gx = x + Math.round(Math.sin(f * 0.4 + k) * 2);
      if (k % 3 === 0) {
        // Tall sacred 4-point cross star
        surf.glint(gx, y, 3, 5);
        surf.addLight(gx, y, 5.5, 0.42);
      } else {
        // Ascending gold-dust mote with trailing whisper
        surf.put(gx, y, 6);
        surf.putBehind(gx, y + 1, 4);
        surf.putBehind(gx, y + 2, 2);
        if (k % 2 === 0) surf.addLight(gx, y, 3.5, 0.24);
      }
    }
    surf.activeZone = zone0;
  }
};

export default [fire, ice, thunder, venom, voidElement, holy];
