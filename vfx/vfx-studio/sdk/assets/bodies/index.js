/**
 * Detached & Impact White-Box Effect Bodies (Layer 3 — Indexed 0..6, ZERO hardcoded RGB!)
 * Every body writes strictly to `IndexSurface` (`lv 1..6`, `flowXY`, `light`) and returns
 * standard telemetry `{ impact, energy, headX, headY }`.
 * Wire ANY Palette, Element, or Trait onto them for instant real-time rendering & DSP audio!
 */
import { clamp, easeInOutCubic, easeOutCubic, fbm2, lerp, mulberry32, smoothstep } from "../../core/math.js";
import { FLAGSHIP_BODIES, CELESTIAL_SWORD_BLUEPRINT, heavenlyThunderDragon, celestialSwordArray, dragonFlameCleave, dragonFlameCleavePro, singularityEclipse } from "./flagships.js";
// PixelPipeline: extra bodies used by the built-in templates (slash sparks, dash lines, hits, gather)
import { PP_BODIES } from "./pp-bodies.js";

const outExpo = t => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * clamp(t)));
const inCubic = t => Math.pow(clamp(t), 3);

function drawGlint(surf, cx, cy, ax, ay) {
  const ix = Math.round(ax), iy = Math.round(ay);
  for (let d = 1; d <= ix; d++) {
    const lv = d < ix * 0.35 ? 6 : (d < ix * 0.72 ? 5 : 3);
    surf.put(cx + d, cy, lv); surf.put(cx - d, cy, lv);
  }
  for (let d = 1; d <= iy; d++) {
    const lv = d < iy * 0.35 ? 6 : (d < iy * 0.72 ? 5 : 3);
    surf.put(cx, cy + d, lv); surf.put(cx, cy - d, lv);
  }
  if (ix >= 1 || iy >= 1) surf.put(cx, cy, 6);
}

// 1. DIMENSIONAL SLASH (离体次元斩击 — 3 rapid arcs + jagged reality rift!)
export const dimensionalSlash = {
  id: "dimensional_slash",
  type: "body",
  archetype: "detached",
  name: "次元斩击",
  description: "三连高速斩弧后引爆空间裂口与缓慢愈合，白模分级可自由接色板与特性",
  durationSec: 1.35,
  defaultPalette: "azure",
  audio: { material: "steel" },
  draw(surf, t) {
    const CX = surf.w * 0.5, CY = surf.h * 0.5;
    const slashes = [
      { s: 0.12, a: 0.055, h: 0.05, d: 0.20, cx: CX - 4, cy: CY + 2, rx: 44, ry: 25, rot: -0.62, a0: -2.15, a1: 0.75, w: 15 },
      { s: 0.24, a: 0.055, h: 0.05, d: 0.20, cx: CX + 4, cy: CY - 2, rx: 44, ry: 24, rot: 0.68, a0: -2.05, a1: 0.85, w: 16 },
      { s: 0.36, a: 0.065, h: 0.06, d: 0.22, cx: CX, cy: CY, rx: 48, ry: 28, rot: -0.26, a0: -2.35, a1: 0.95, w: 19 }
    ];

    if (t > 0.02 && t < 0.15) {
      const u = clamp((t - 0.02) / 0.13);
      drawGlint(surf, CX, CY, 14 * Math.sin(u * Math.PI), 8 * Math.sin(u * Math.PI));
    }

    for (const sl of slashes) {
      const lt = t - sl.s, tot = sl.a + sl.h + sl.d;
      if (lt <= 0 || lt >= tot) continue;
      const headU = outExpo(lt / sl.a);
      const tailU = lt <= sl.a + sl.h ? 0 : smoothstep((lt - sl.a - sl.h) / sl.d);
      if (headU - tailU < 0.02) continue;
      const cr = Math.cos(sl.rot), sr = Math.sin(sl.rot);
      const steps = 64;
      for (let i = 0; i <= steps; i++) {
        const f = i / steps;
        const u = lerp(tailU, headU, f);
        const ang = lerp(sl.a0, sl.a1, u);
        const lx = Math.cos(ang) * sl.rx, ly = Math.sin(ang) * sl.ry;
        const px0 = sl.cx + lx * cr - ly * sr, py0 = sl.cy + lx * sr + ly * cr;
        const dx = px0 - sl.cx, dy = py0 - sl.cy, dl = Math.hypot(dx, dy) || 1;
        const nx = dx / dl, ny = dy / dl;
        const halfW = sl.w * 0.5 * (1 - 0.62 * tailU) * Math.pow(Math.sin(f * Math.PI), 0.65) * (0.65 + 0.5 * f);
        if (halfW < 0.6) continue;
        const samps = Math.max(3, Math.ceil(halfW * 2.2));
        for (let j = 0; j <= samps; j++) {
          const k = (j / samps) * 2 - 1;
          const distOut = (1 - k) * halfW;
          const lv = distOut <= 1.6 && f > 0.2 && tailU < 0.55 ? 6 : (distOut <= halfW * 0.48 ? 5 : (k > -0.15 ? 4 : (k > -0.65 ? 3 : 2)));
          surf.put(px0 + nx * (k * halfW), py0 + ny * (k * halfW), lv, nx, ny);
        }
        if (i % 10 === 0) surf.addLight(px0, py0, halfW + 4, 0.22 * (1 - tailU * 0.7));
      }
    }

    // Spatial Rift Tear (0.56..1.22s)
    if (t >= 0.56 && t < 1.22) {
      const age = t - 0.56;
      const openU = age < 0.07 ? outExpo(age / 0.07) : 1.0;
      const closeU = age < 0.28 ? 0 : smoothstep((age - 0.28) / 0.34);
      const halfLen = lerp(50, 8, closeU) * openU;
      const maxHalfW = lerp(12, 0.6, closeU) * openU;
      const ca = Math.cos(-0.26), sa = Math.sin(-0.26);
      if (maxHalfW >= 0.7) {
        const pad = Math.ceil(halfLen + 8);
        for (let y = Math.max(3, Math.floor(CY - pad)); y <= Math.min(surf.h - 4, Math.ceil(CY + pad)); y++) {
          for (let x = Math.max(3, Math.floor(CX - pad)); x <= Math.min(surf.w - 4, Math.ceil(CX + pad)); x++) {
            const dx = x - CX, dy = y - CY;
            const u = dx * ca + dy * sa, v = -dx * sa + dy * ca;
            if (Math.abs(u) > halfLen) continue;
            const uf = Math.abs(u) / Math.max(1, halfLen);
            const jag = (fbm2(u * 0.16 + 4.2, (v >= 0 ? 1.7 : 9.3) + age * 2.5, 9) - 0.48) * 5.8;
            const lw = Math.max(0, maxHalfW * Math.pow(1 - uf * uf, 0.78) + jag);
            const av = Math.abs(v);
            if (av > lw + 2.2) continue;
            const sgn = v >= 0 ? 1 : -1;
            const lv = av < lw * 0.54 && closeU < 0.7 ? 1 : (av < lw * 0.78 ? 6 : (av < lw + 0.8 ? 4 : 2));
            surf.put(x, y, lv, -sa * sgn, ca * sgn);
          }
        }
        surf.addLight(CX, CY, 26 * (1 - closeU * 0.5), 0.7 * (1 - closeU));
      }
      if (age < 0.24) {
        const pop = Math.sin(clamp(age / 0.24) * Math.PI);
        drawGlint(surf, CX, CY, 30 * pop, 20 * pop);
      }
    }

    surf.addDarkRim(3);
    let impact = 0;
    if (t >= 0.56 && t < 0.68) impact = 1 - (t - 0.56) / 0.12;
    else if (t >= 0.36 && t < 0.43) impact = 0.65 * (1 - (t - 0.36) / 0.07);
    const energy = clamp((t >= 0.12 && t < 1.08 ? 0.65 : 0.15) + impact * 0.8);
    return { impact, energy, headX: CX, headY: CY, width: 18, maxWidth: 24, erode: clamp((t - 0.8) / 0.5), length: 90, head: clamp(t / 0.6) };
  }
};

// 2. BLACK HOLE SINGULARITY (离体黑洞奇点 — tilted accretion disk + collapse ring!)
// PixelPipeline: 1.6s -> 1.0s and sized for a ~54px character (disk Ø ~64 instead of ~92). The disk now visibly
// swirls (faster two-arm spiral + debris spiralling in) instead of sitting still, and the far half of the disk
// is written to zone 1 so it passes behind the character standing in it (core + near half stay in front).
export const blackHole = {
  id: "black_hole",
  type: "body",
  archetype: "detached",
  name: "黑洞奇点",
  description: "倾斜吸积盘快速旋转（远半边在角色身后）+ 碎屑螺旋落入 + 终末坍缩冲击波（1 秒）",
  durationSec: 1.0,
  defaultPalette: "amethyst",
  audio: { material: "gravity" },
  draw(surf, t) {
    const CX = surf.w * 0.5, CY = surf.h * 0.5;
    const TILT = -0.3, COS_T = Math.cos(-TILT), SIN_T = Math.sin(-TILT), SQUASH = 0.34;
    const T_COL = 0.64, T_RING = 0.72;
    // disk plane (u, v) -> screen offset
    const toScreen = (u, v) => [u * COS_T + v * SIN_T, -u * SIN_T + v * COS_T];
    let horizonR = 0, diskScale = 0, diskPower = 0;
    // @section draw:phase | 成形 0-0.16s → 旋转 0.16-0.64s → 坍缩 0.64-0.72s → 冲击波 0.72-1.0s
    if (t < 0.16) { const u = smoothstep(t / 0.16); horizonR = lerp(1.5, 8, u); diskScale = lerp(0.35, 1, u); diskPower = lerp(0.35, 1, u); }
    else if (t < T_COL) { horizonR = 8 + 0.7 * Math.sin((t - 0.16) * 30); diskScale = 1; diskPower = 1; }
    else if (t < T_RING) { const u = inCubic((t - T_COL) / (T_RING - T_COL)); horizonR = lerp(8.5, 0, u); diskScale = lerp(1.05, 0.08, u); diskPower = lerp(1, 0.3, u); }

    if (t < T_RING && horizonR > 0.5) {
      // @section draw:disk | 吸积盘 + 引力透镜光环（远半边 zone 1 在身后，近半边在身前）
      const outerR = 32 * diskScale, innerR = Math.max(horizonR * 1.08, 3), lensOuter = horizonR * 1.7 + 2 * diskScale;
      const y0 = Math.max(3, Math.floor(CY - outerR - 3)), y1 = Math.min(surf.h - 4, Math.ceil(CY + outerR + 3));
      const x0 = Math.max(3, Math.floor(CX - outerR - 3)), x1 = Math.min(surf.w - 4, Math.ceil(CX + outerR + 3));
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const dx = x - CX, dy = y - CY, rS = Math.hypot(dx, dy) || 1;
          const u = dx * COS_T - dy * SIN_T, v = dx * SIN_T + dy * COS_T, vD = v / SQUASH, rD = Math.hypot(u, vD);
          const doppler = clamp(-u / Math.max(10, outerR * 0.72), -1, 1);
          const fx = (-dy / rS) * 0.7 - (dx / rS) * 0.7, fy = (dx / rS) * 0.7 - (dy / rS) * 0.7;
          const zone = v < 0 ? 1 : 0;

          let diskVal = 0;
          if (rD >= innerR * 0.9 && rD <= outerR) {
            const rn = clamp((rD - innerR) / Math.max(3, outerR - innerR));
            const env = Math.sin(clamp(rn * 1.15) * Math.PI) * Math.pow(1 - rn, 0.5);
            const th = Math.atan2(vD, u);
            const ph = th - 26 * Math.pow(Math.max(5, rD) / 10, -0.85) * t;
            const arm = 0.5 + 0.5 * Math.sin(ph * 2 + rD * 0.32);
            const n = fbm2(Math.cos(ph) * 1.6 + rD * 0.1, Math.sin(ph) * 1.6 + t * 1.5, 5, 3);
            diskVal = env * (0.25 + 0.75 * arm * arm) * (0.75 + 0.5 * n) * diskPower;
            if (rD < innerR + 3.5) diskVal += (1 - (rD - innerR) / 3.5) * 0.45 * diskPower;
          }
          let lensVal = 0;
          if (diskPower > 0.2 && rS >= horizonR * 0.96 && rS <= lensOuter) {
            const polar = Math.pow(Math.abs(v) / rS, 0.75);
            const bt = (rS - horizonR * 0.98) / Math.max(2, lensOuter - horizonR * 0.98);
            lensVal = Math.sin(clamp(bt) * Math.PI) * Math.pow(1 - bt, 0.65) * (0.35 + 0.65 * polar) * diskPower;
          }

          if (v >= 0 && diskVal > 0.17) {
            const h = clamp(diskVal * 0.95 + doppler * 0.28);
            surf.put(x, y, h > 0.85 ? 6 : (h > 0.65 ? 5 : (h > 0.46 ? 4 : (h > 0.30 ? 3 : 2))), fx, fy, -1, 0);
          } else if (rS < horizonR) {
            surf.put(x, y, 1, fx, fy, -1, 0);
          } else {
            const comb = Math.max(diskVal, lensVal);
            if (comb > 0.16) {
              const h = clamp(comb * 0.92 + doppler * 0.24);
              surf.put(x, y, h > 0.86 ? 6 : (h > 0.66 ? 5 : (h > 0.46 ? 4 : (h > 0.30 ? 3 : 2))), fx, fy, -1, zone);
            }
          }
        }
      }
      // @section draw:infall | 碎屑沿吸积盘螺旋落入视界（错开出发，0.06-0.6s）
      for (let k = 0; k < 8; k++) {
        const q = (t - 0.06 - k * 0.06) / 0.3;
        if (q < 0 || q >= 1) continue;
        const a = k * 2.4 - 5 * q, r = lerp(34, horizonR + 1, Math.pow(q, 1.5));
        const [hx, hy] = toScreen(Math.cos(a) * r, Math.sin(a) * r * SQUASH);
        const [tx, ty] = toScreen(Math.cos(a + 0.35) * (r + 2.5), Math.sin(a + 0.35) * (r + 2.5) * SQUASH);
        const zone = Math.sin(a) < 0 ? 1 : 0;
        const n = Math.max(2, Math.ceil(Math.hypot(hx - tx, hy - ty) * 1.5));
        for (let i = 0; i <= n; i++) {
          const f = i / n;
          surf.put(CX + lerp(tx, hx, f), CY + lerp(ty, hy, f), f > 0.6 ? (q > 0.55 ? 6 : 5) : 3, 0, 0, -1, zone);
        }
      }
      surf.addLight(CX - 10 * diskScale, CY + 3 * diskScale, 14 * diskScale, 0.6 * diskPower);
    } else if (t >= T_RING) {
      // @section draw:collapse_ring | 坍缩冲击波（0.72-1.0s，最后一帧还剩一圈碎环）
      const age = t - T_RING, u = clamp(age / (1.0 - T_RING));
      const rad = lerp(3, 32, easeOutCubic(u)), halfT = Math.max(0.8, lerp(2.6, 0.7, u));
      for (let y = Math.max(3, Math.floor(CY - rad - 4)); y <= Math.min(surf.h - 4, Math.ceil(CY + rad + 4)); y++) {
        for (let x = Math.max(3, Math.floor(CX - rad - 4)); x <= Math.min(surf.w - 4, Math.ceil(CX + rad + 4)); x++) {
          const dx = x - CX, dy = y - CY, d = Math.hypot(dx, dy) || 1;
          if (Math.abs(d - rad) <= halfT) {
            if (u > 0.4 && fbm2(x * 0.15 + u * 2, y * 0.15, 7) < (u - 0.4) * 1.0) continue;
            surf.put(x, y, u < 0.28 ? 6 : (u < 0.6 ? 5 : 4), dx / d, dy / d);
          }
        }
      }
      if (age < 0.12) drawGlint(surf, CX, CY, 16 * (1 - age / 0.12), 16 * (1 - age / 0.12));
    }

    const impact = (t >= T_RING && t < T_RING + 0.1) ? (1 - (t - T_RING) / 0.1) : 0;
    return { impact, energy: clamp(diskPower * 0.75 + impact), headX: CX, headY: CY, width: 14, maxWidth: 20, erode: clamp((t - T_COL) / 0.3), length: 56, head: clamp(t / T_RING) };
  }
};

// 3. NUCLEAR PLUME (离体核爆蘑菇云 — metaball billowing plume + Mach ring!)
// PixelPipeline: 1.65s -> 1.0s and ~1.2x a 54px character (was ~2.2x). It stays bright (cooling only near the end,
// no lv 1 inside, so no dark blob), throws embers, and the ground line moved to the stage's feet line (0.74h).
export const nuclearPlume = {
  id: "nuclear_plume",
  type: "body",
  archetype: "detached",
  name: "核爆蘑菇云",
  description: "起爆白闪 → 贴地冲击环 → 明亮火球升腾成小蘑菇云 → 火星四溅、冷却散去（1 秒）",
  durationSec: 1.0,
  defaultPalette: "crimson",
  audio: { material: "blast" },
  draw(surf, t) {
    const CX = surf.w * 0.5, GND = Math.round(surf.h * 0.74);
    let impact = 0;
    // @section draw:flash | 起爆白闪（0-0.09s，前两帧最亮）
    if (t < 0.09) {
      const u = t / 0.09;
      surf.disk(CX, GND - 6, lerp(10, 7, u), 5);
      surf.disk(CX, GND - 6, lerp(8, 5, u), 6);
      drawGlint(surf, CX, GND - 6, lerp(26, 14, u), lerp(14, 8, u));
      surf.addLight(CX, GND - 6, 20, 1);
      impact = 1;
    }
    // @section draw:ground_ring | 贴地冲击环（0.05-0.45s）
    if (t >= 0.05 && t < 0.45) {
      const ru = (t - 0.05) / 0.4, rx = lerp(8, 34, easeOutCubic(ru)), ry = rx * 0.22, th = lerp(3, 0.9, ru);
      for (let y = Math.max(3, Math.floor(GND - ry - th)); y <= Math.min(surf.h - 4, Math.ceil(GND + ry + th)); y++) {
        for (let x = Math.max(3, Math.floor(CX - rx - th)); x <= Math.min(surf.w - 4, Math.ceil(CX + rx + th)); x++) {
          const d = Math.hypot((x - CX) / rx, (y - GND) / ry);
          if (Math.abs(d - 1) * rx <= th) {
            if (ru > 0.35 && fbm2(x * 0.14 + ru * 3, y * 0.14, 11) < (ru - 0.35) * 1.3) continue;
            surf.put(x, y, ru < 0.3 ? 6 : (ru < 0.6 ? 5 : 3), (x - CX) / rx, 0, -1, y < GND ? 1 : 0);
          }
        }
      }
      if (ru < 0.25) impact = Math.max(impact, 1 - ru / 0.25);
    }
    // @section draw:plume | 贴地炸开的明亮火球（0.04-0.3s，在角色身前）→ 升到头顶成小蘑菇云（柄在身后），最后 0.4 秒冷却、碎开
    if (t >= 0.04 && t < 0.99) {
      const age = t - 0.04;
      const riseU = easeInOutCubic(clamp((age - 0.12) / 0.55));
      const fadeU = smoothstep(clamp((age - 0.4) / 0.42));
      const keep = 1 - fadeU; // lobes shrink to nothing while the cloud keeps rising
      const cool = smoothstep(clamp((age - 0.3) / 0.62));
      const capY = lerp(GND - 10, GND - 60, riseU);
      const capW = lerp(10, 24, outExpo(clamp(age / 0.2))) * lerp(1, 0.75, riseU) * keep;
      const stemW = lerp(2, 3.4, riseU) * keep;
      // the blast engulfs the character first; once it rises, the stem and the cap's underside go behind the character
      const behindFrom = age < 0.28 ? 1e9 : capY + capW * 0.3;
      const lobes = [
        [CX, capY - 4, capW * 0.6, 1.15], [CX - capW * 0.55, capY + 2, capW * 0.45, 1.0],
        [CX + capW * 0.55, capY + 2, capW * 0.45, 1.0], [CX - capW * 0.28, capY - capW * 0.42, capW * 0.42, 1.0],
        [CX + capW * 0.28, capY - capW * 0.42, capW * 0.42, 1.0],
        [CX - lerp(5, 13, riseU), GND - 3, 5 * keep, 0.85], [CX + lerp(5, 13, riseU), GND - 3, 5 * keep, 0.85]
      ];
      const yMin = Math.max(3, Math.floor(capY - capW * 1.3 - 4)), yMax = Math.min(surf.h - 4, Math.ceil(GND + 4));
      const xMin = Math.max(3, Math.floor(CX - capW * 1.4 - 8)), xMax = Math.min(surf.w - 4, Math.ceil(CX + capW * 1.4 + 8));
      for (let y = yMin; y <= yMax; y++) {
        for (let x = xMin; x <= xMax; x++) {
          let fVal = 0;
          for (const [lx, ly, lr, lw] of lobes) {
            const d2 = (x - lx) * (x - lx) + (y - ly) * (y - ly);
            fVal += ((lr * lr) / (d2 + 10)) * lw;
          }
          let stemCore = false;
          if (riseU > 0.05 && y >= capY && y <= GND) {
            const sy = (y - capY) / Math.max(1, GND - capY);
            const dxS = Math.abs(x - CX) / Math.max(1, stemW * (0.85 + 0.5 * sy * sy));
            if (dxS < 1.3) { fVal = Math.max(fVal, (1.3 - dxS) * 1.2); stemCore = dxS < 0.55; }
          }
          const n = fbm2(x * 0.13, y * 0.13 + t * 3.2, 13);
          if (fVal * (0.7 + 0.56 * n) < 0.72 || n < fadeU * 0.8 - 0.1) continue;
          const nearCore = Math.hypot((x - CX) / Math.max(6, capW * 0.7), (y - (capY + 2)) / Math.max(6, capW * 0.45));
          const heat = clamp((1.3 - nearCore * 0.5 + (stemCore ? 0.35 : 0)) * (0.72 + 0.5 * n) - cool * 0.5);
          const lv = heat > 0.82 ? 6 : (heat > 0.62 ? 5 : (heat > 0.44 ? 4 : (heat > 0.28 ? 3 : 2)));
          // no flow on the plume: the fire element's flames then rise from it instead of streaming down
          surf.put(x, y, lv, 0, 0, -1, y > behindFrom ? 1 : 0);
        }
      }
      surf.addLight(CX, capY + 2, 22 * (1 - cool * 0.5), (0.95 - cool * 0.55) * (1 - fadeU));
    }
    // @section draw:smoke | 余烟（0.5s 起从云团处冒出几团暗烟，上飘、变大、被噪声吃掉）
    for (let k = 0; k < 5; k++) {
      const su = (t - 0.5 - k * 0.04) / 0.46;
      if (su < 0 || su >= 1) continue;
      const px = CX + (k - 2) * 7 + Math.sin(k * 1.7) * 3, py = GND - 52 - su * 14 + (k % 2) * 6;
      const r = lerp(3, 6, su);
      for (let y = Math.floor(py - r); y <= Math.ceil(py + r); y++) {
        for (let x = Math.floor(px - r); x <= Math.ceil(px + r); x++) {
          const d = Math.hypot(x - px, y - py) / r;
          const n = fbm2(x * 0.3, y * 0.3 - t * 4, 29 + k);
          if (d > 1 || n < su * 0.75 + d * 0.3 - 0.05) continue;
          surf.put(x, y, su < 0.35 && d < 0.5 ? 3 : 2);
        }
      }
    }
    // @section draw:embers | 火星（向上扇形抛出、受重力下落、末段闪烁）
    const rng = mulberry32(6007);
    for (let k = 0; k < 10; k++) {
      const a = -0.35 - rng() * 2.45, sp = 30 + rng() * 22, life = 0.6 + rng() * 0.3;
      const age = t - 0.08;
      if (age < 0 || age > life) continue;
      const x = CX + Math.cos(a) * sp * age, y = GND - 12 + Math.sin(a) * sp * age + 70 * age * age;
      if (y > GND + 2) continue; // landed
      if (age > life * 0.7 && ((k + Math.floor(t * 24)) % 3 === 0)) continue;
      surf.put(x, y, age < life * 0.5 ? 6 : 5);
    }
    surf.addDarkRim(3);
    return { impact, energy: clamp((t >= 0.04 && t < 0.8 ? 0.78 : 0.2) + impact), headX: CX, headY: GND - 20, width: 20, maxWidth: 40, erode: clamp((t - 0.55) / 0.45), length: 64, head: clamp(t / 0.3) };
  }
};

// 4. HIT BURST (通用白模受击爆发 — can be standalone OR chained via On-Hit!)
export const hitBurst = {
  id: "hit_burst",
  type: "body",
  archetype: "impact",
  name: "十字受击爆发",
  description: "高爆发短促受击反馈（0.45s），适合直接连在主体/斩击的命中触发口",
  durationSec: 0.50,
  defaultPalette: "aurum",
  audio: { material: "glass" },
  draw(surf, t) {
    const CX = surf.w * 0.5, CY = surf.h * 0.5;
    const u = clamp(t / 0.46);
    if (t >= 0.46) return { impact: 0, energy: 0, headX: CX, headY: CY, width: 4, maxWidth: 16, erode: 1, length: 24, head: 1 };
    const pop = outExpo(clamp(t / 0.08));
    const fade = smoothstep(clamp((u - 0.32) / 0.68));

    // Shattered directional impact star + expanding broken shock ring
    const rad = lerp(4, 34, easeOutCubic(u));
    const th = Math.max(0.7, lerp(3.4, 0.7, u));
    for (let y = Math.max(3, Math.floor(CY - rad - 4)); y <= Math.min(surf.h - 4, Math.ceil(CY + rad + 4)); y++) {
      for (let x = Math.max(3, Math.floor(CX - rad - 4)); x <= Math.min(surf.w - 4, Math.ceil(CX + rad + 4)); x++) {
        const dx = x - CX, dy = y - CY, d = Math.hypot(dx, dy) || 1;
        if (Math.abs(d - rad) <= th) {
          if (u > 0.2 && fbm2(x * 0.2 + u * 4, y * 0.2, 29) < (u - 0.18) * 1.45) continue;
          surf.put(x, y, u < 0.25 ? 6 : (u < 0.55 ? 5 : 3), dx / d, dy / d);
        }
      }
    }
    // 8 sharp radial impact spikes
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + 0.22;
      const r0 = lerp(2, 16, easeOutCubic(u));
      const r1 = r0 + lerp(18, 4, fade) * (k % 2 === 0 ? 1.15 : 0.75);
      surf.line(CX + Math.cos(a) * r0, CY + Math.sin(a) * r0, CX + Math.cos(a) * r1, CY + Math.sin(a) * r1, u < 0.35 ? 6 : 4);
    }
    if (u < 0.45) {
      surf.disk(CX, CY, lerp(9, 1, u / 0.45), 6);
      drawGlint(surf, CX, CY, 30 * pop * (1 - u / 0.45), 18 * pop * (1 - u / 0.45));
    }
    surf.addDarkRim(3);
    surf.addLight(CX, CY, 22 * (1 - fade), 0.85 * (1 - fade));
    const impact = t < 0.14 ? (1 - t / 0.14) : 0;
    return { impact, energy: 1 - fade, headX: CX, headY: CY, width: 16, maxWidth: 20, erode: fade, length: 48, head: pop };
  }
};


export { CELESTIAL_SWORD_BLUEPRINT, heavenlyThunderDragon, celestialSwordArray, dragonFlameCleave, dragonFlameCleavePro, singularityEclipse };
export default [dimensionalSlash, blackHole, nuclearPlume, hitBurst, ...FLAGSHIP_BODIES, ...PP_BODIES];
