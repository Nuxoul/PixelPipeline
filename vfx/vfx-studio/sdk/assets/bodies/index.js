/**
 * Detached & Impact White-Box Effect Bodies (Layer 3 — Indexed 0..6, ZERO hardcoded RGB!)
 * Every body writes strictly to `IndexSurface` (`lv 1..6`, `flowXY`, `light`), ends with
 * crisp `surf.addDarkRim(2)`, carries `// @section` anchors for surgical decomposition,
 * provides bespoke DSP `audioFx()`, and returns standard telemetry `{ impact, energy, headX, headY }`.
 */
import { clamp, easeOutCubic, fbm2, lerp, mulberry32, smoothstep } from "../../core/math.js";
import {
  FLAGSHIP_BODIES,
  CELESTIAL_SWORD_BLUEPRINT,
  heavenlyThunderDragon,
  celestialSwordArray,
  dragonFlameCleave,
  dragonFlameCleavePro,
  singularityEclipse
} from "./flagships.js";
// PixelPipeline: the bodies of our templates (slash sparks, dash lines, hits, gather), and the old looks
import { PP_BODIES } from "./pp-bodies.js";
import { CLASSIC_BODIES } from "./pp-classic-bodies.js";

const outExpo = t => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * clamp(t)));
const inCubic = t => Math.pow(clamp(t), 3);

function drawDiamondSpike(surf, cx, cy, ang, r0, len, halfW, lvCore = 6, lvEdge = 4) {
  if (len < 2.2 || halfW < 0.45) return;
  const ca = Math.cos(ang), sa = Math.sin(ang);
  const nx = -sa, ny = ca;
  surf.poly([
    [cx + ca * r0, cy + sa * r0],
    [cx + ca * (r0 + len * 0.34) + nx * halfW, cy + sa * (r0 + len * 0.34) + ny * halfW],
    [cx + ca * (r0 + len), cy + sa * (r0 + len)],
    [cx + ca * (r0 + len * 0.34) - nx * halfW, cy + sa * (r0 + len * 0.34) - ny * halfW]
  ], (px, py) => {
    const dAxis = Math.abs((px - cx) * nx + (py - cy) * ny);
    return dAxis < Math.max(0.8, halfW * 0.42) ? lvCore : lvEdge;
  }, ca, sa);
}

// =========================================================================
// 1. DIMENSIONAL SLASH (次元斩击 — 拔刀起势 → 三连锐弧 → 空间裂隙与碎晶愈合)
// =========================================================================
export const dimensionalSlash = {
  id: "dimensional_slash",
  type: "body",
  archetype: "detached",
  name: "次元斩击",
  description: "拔刀寒芒起势 → 三连高对比非对称弯月锐斩 → 黑核空间裂隙迸射碎晶与拉链愈合",
  durationSec: 1.40,
  defaultPalette: "azure",
  audio: { material: "steel" },
  draw(surf, t) {
    const CX = surf.w * 0.5, CY = surf.h * 0.5;
    let impact = 0;

    // @section draw:anticipation | 拔刀蓄势寒芒与收束气旋 (0.00-0.15s)
    if (t >= 0.01 && t < 0.16) {
      const u = clamp((t - 0.01) / 0.15);
      const env = Math.sin(u * Math.PI);
      const pull = easeOutCubic(u);
      surf.quadRibbon(
        [lerp(18, CX - 6, pull), lerp(92, CY + 4, pull)],
        [lerp(38, CX - 2, pull), lerp(76, CY + 2, pull)],
        [CX, CY],
        0.4, 2.2 * env, 1.4 * env, 2, 4, 6
      );
      surf.quadRibbon(
        [lerp(110, CX + 6, pull), lerp(36, CY - 4, pull)],
        [lerp(88, CX + 2, pull), lerp(52, CY - 2, pull)],
        [CX, CY],
        0.4, 1.8 * env, 1.2 * env, 2, 4, 5
      );
      surf.disk(CX, CY, 4.2 * env, 6);
      surf.glint(CX, CY, 34 * env, 14 * env);
      surf.addLight(CX, CY, 24 * env, 0.78 * env);
    }

    // @section draw:triple_cleave | 三连非对称高速斩弧与风针拖尾 (0.12-0.64s)
    const slashes = [
      { s: 0.12, a: 0.055, h: 0.045, d: 0.21, cx: CX - 5, cy: CY + 3, rx: 46, ry: 25, rot: -0.64, a0: -2.25, a1: 0.85, w: 16, seed: 13 },
      { s: 0.24, a: 0.055, h: 0.045, d: 0.21, cx: CX + 5, cy: CY - 3, rx: 46, ry: 25, rot: 0.66, a0: -2.15, a1: 0.92, w: 17, seed: 29 },
      { s: 0.36, a: 0.062, h: 0.058, d: 0.24, cx: CX, cy: CY, rx: 52, ry: 30, rot: -0.25, a0: -2.42, a1: 1.05, w: 22, seed: 47 }
    ];

    for (let sIdx = 0; sIdx < slashes.length; sIdx++) {
      const sl = slashes[sIdx];
      const lt = t - sl.s, tot = sl.a + sl.h + sl.d;
      if (lt <= 0 || lt >= tot) continue;
      const headU = outExpo(lt / sl.a);
      const tailU = lt <= sl.a + sl.h ? 0 : smoothstep((lt - sl.a - sl.h) / sl.d);
      if (headU - tailU < 0.025) continue;

      const cr = Math.cos(sl.rot), sr = Math.sin(sl.rot);
      const steps = 76;
      for (let i = 0; i <= steps; i++) {
        const f = i / steps;
        const u = lerp(tailU, headU, f);
        const ang = lerp(sl.a0, sl.a1, u);
        const lx = Math.cos(ang) * sl.rx, ly = Math.sin(ang) * sl.ry;
        const px0 = sl.cx + lx * cr - ly * sr, py0 = sl.cy + lx * sr + ly * cr;
        const dx = px0 - sl.cx, dy = py0 - sl.cy, dl = Math.hypot(dx, dy) || 1;
        const nx = dx / dl, ny = dy / dl;
        const tx = -ny, ty = nx;

        const halfW = sl.w * 0.5 * (1 - 0.58 * tailU) * Math.pow(Math.sin(f * Math.PI), 0.58) * (0.52 + 0.65 * f);
        if (halfW < 0.55) continue;
        const samps = Math.max(3, Math.ceil(halfW * 2.2));
        for (let j = 0; j <= samps; j++) {
          const k = (j / samps) * 2 - 1;
          const wx = px0 + nx * (k * halfW), wy = py0 + ny * (k * halfW);
          const n = fbm2(wx * 0.14 - t * 6, wy * 0.14 + f * 2.5, sl.seed);
          if (k < -0.22 && n < 0.30 + tailU * 0.45 + (-k - 0.22) * 0.35) continue;
          if (tailU > 0.35 && n < (tailU - 0.32) * 1.15) continue;

          const distOut = (1 - k) * halfW;
          const lv = distOut <= 2.1 && f > 0.18 && tailU < 0.62 ? 6
            : (distOut <= halfW * 0.48 ? 5 : (k > -0.18 ? 4 : (k > -0.62 ? 3 : 2)));
          surf.put(wx, wy, lv, tx, ty);
        }
        if (i % 14 === 0) surf.addLight(px0, py0, halfW + 5, 0.26 * (1 - tailU * 0.68));
      }

      // Outer razor speed-line echo + blade tip glint
      if (tailU < 0.58) {
        const tipAng = lerp(sl.a0, sl.a1, headU);
        const tlx = Math.cos(tipAng) * (sl.rx + 4), tly = Math.sin(tipAng) * (sl.ry + 3);
        const txP = sl.cx + tlx * cr - tly * sr, tyP = sl.cy + tlx * sr + tly * cr;
        const tipEnv = 1 - tailU / 0.58;
        surf.glint(txP, tyP, (14 + sIdx * 5) * tipEnv, (9 + sIdx * 3) * tipEnv);
        for (let i = 6; i <= 32; i++) {
          const ef = i / 32;
          const ea = lerp(lerp(sl.a0, sl.a1, tailU), tipAng, ef);
          const elx = Math.cos(ea) * (sl.rx + 7), ely = Math.sin(ea) * (sl.ry + 5.5);
          surf.put(sl.cx + elx * cr - ely * sr, sl.cy + elx * sr + ely * cr, ef > 0.7 ? 6 : 4);
        }
      }
    }

    // @section draw:reality_rift | 空间撕裂黑核裂隙、跳电细弧与棱晶愈合 (0.54-1.36s)
    if (t >= 0.54 && t < 1.36) {
      const age = t - 0.54;
      const du = clamp(age / 0.82);
      const openU = age < 0.065 ? outExpo(age / 0.065) : 1.0;
      const closeU = age < 0.30 ? 0 : smoothstep(clamp((age - 0.30) / 0.44));
      const halfLen = lerp(55, 3, closeU) * openU;
      const maxHalfW = lerp(14.5, 0.55, closeU) * openU;
      const tilt = -0.25;
      const ca = Math.cos(tilt), sa = Math.sin(tilt);

      // Brief dimensional shock ring snapping perpendicular to the rift
      if (age < 0.36) {
        const ru = age / 0.36;
        const rad = lerp(8, 48, easeOutCubic(ru));
        surf.ring(
          CX, CY, rad, rad * 0.56,
          lerp(4.0, 0.8, ru),
          ru < 0.35 ? 6 : 5, 4, 2,
          ang => (fbm2(Math.cos(ang) * 2.6 + ru * 4, Math.sin(ang) * 2.6, 59) - 0.5) * 6 * ru
        );
      }

      if (maxHalfW >= 0.6 && closeU < 0.96) {
        const pad = Math.ceil(halfLen + 10);
        for (let y = Math.max(3, Math.floor(CY - pad)); y <= Math.min(surf.h - 4, Math.ceil(CY + pad)); y++) {
          for (let x = Math.max(3, Math.floor(CX - pad)); x <= Math.min(surf.w - 4, Math.ceil(CX + pad)); x++) {
            const dx = x - CX, dy = y - CY;
            const u = dx * ca + dy * sa, v = -dx * sa + dy * ca;
            if (Math.abs(u) > halfLen) continue;
            const uf = Math.abs(u) / Math.max(1, halfLen);
            const jag = (fbm2(u * 0.17 + 4.2, (v >= 0 ? 1.7 : 9.3) + age * 3.0, 9) - 0.48) * 6.8;
            const lw = Math.max(0, maxHalfW * Math.pow(1 - uf * uf, 0.74) + jag * (1 - closeU * 0.65));
            const av = Math.abs(v);
            if (av > lw + 2.4) continue;
            const sgn = v >= 0 ? 1 : -1;
            const lv = av < lw * 0.56 && closeU < 0.68 ? 1 : (av < lw * 0.82 ? 6 : (av < lw + 0.95 ? 4 : 2));
            surf.put(x, y, lv, -sa * sgn, ca * sgn);
          }
        }

        // Crackling energy tendons arcing across the open dark void
        if (closeU < 0.55) {
          const arcStep = Math.floor(age * 20);
          const arng = mulberry32(901 + arcStep * 13);
          for (let a = 0; a < 3; a++) {
            const along = (arng() - 0.5) * halfLen * 1.1;
            const span = maxHalfW * (0.8 + arng() * 0.4);
            const p0x = CX + ca * along - sa * span, p0y = CY + sa * along + ca * span;
            const p1x = CX + ca * (along + (arng() - 0.5) * 14) + sa * span, p1y = CY + sa * (along + (arng() - 0.5) * 14) - ca * span;
            const mx = (p0x + p1x) * 0.5 + (arng() - 0.5) * 6;
            const my = (p0y + p1y) * 0.5 + (arng() - 0.5) * 6;
            surf.line(p0x, p0y, mx, my, 6);
            surf.line(mx, my, p1x, p1y, 5);
          }
        }
        surf.addLight(CX, CY, 32 * (1 - closeU * 0.55), 0.82 * (1 - closeU * 0.6));
      }

      // 12 faceted dimensional crystal shards ejected along the tear normal
      const rng = mulberry32(577);
      for (let i = 0; i < 12; i++) {
        const along = (rng() - 0.5) * 90;
        const side = i % 2 === 0 ? 1 : -1;
        const travel = easeOutCubic(du) * (14 + rng() * 30);
        const sx = CX + ca * along - sa * side * (5 + travel);
        const sy = CY + sa * along + ca * side * (5 + travel) + du * du * 9;
        const life = 1 - smoothstep(clamp((du - (0.38 + rng() * 0.35)) / 0.28));
        if (life <= 0.1) continue;
        const rot = rng() * Math.PI * 2 + du * 6 * side;
        const sz = lerp(4.8, 1.2, du) * (0.65 + rng() * 0.55) * life;
        const rc = Math.cos(rot), rs = Math.sin(rot);
        surf.poly([
          [sx + rc * sz * 1.4, sy + rs * sz * 1.4],
          [sx - rs * sz * 0.52, sy + rc * sz * 0.52],
          [sx - rc * sz * 1.1, sy - rs * sz * 1.1],
          [sx + rs * sz * 0.52, sy - rc * sz * 0.52]
        ], Math.sin(age * 24 + i * 2) > 0.25 ? 6 : 4, -sa * side, ca * side);
      }

      // Opening detonation star & final stitch-shut snap glint
      if (age < 0.22) {
        const pop = Math.sin(clamp(age / 0.22) * Math.PI);
        surf.glint(CX, CY, 44 * pop, 24 * pop);
      } else if (age > 0.56 && age < 0.78) {
        const snap = Math.sin(clamp((age - 0.56) / 0.22) * Math.PI);
        surf.glint(CX, CY, 28 * snap, 15 * snap);
      }
    }

    surf.addDarkRim(2);
    if (t >= 0.54 && t < 0.68) impact = 1 - (t - 0.54) / 0.14;
    else if (t >= 0.36 && t < 0.44) impact = 0.72 * (1 - (t - 0.36) / 0.08);
    else if (t >= 0.12 && t < 0.19) impact = 0.5 * (1 - (t - 0.12) / 0.07);
    const energy = clamp((t >= 0.10 && t < 1.18 ? 0.72 : 0.18) + impact * 0.75);
    return { impact, energy, headX: CX, headY: CY, width: 20, maxWidth: 28, erode: clamp((t - 0.86) / 0.50), length: 102, head: clamp(t / 0.56) };
  },
  audioFx(L, R, ctx) {
    const sr = ctx.sr, N = L.length, TWO_PI = Math.PI * 2;
    let lpL = 0, lpR = 0, subPh = 0;
    const slashTimes = [[0.12, -0.6], [0.24, 0.6], [0.36, 0.0]];
    for (let i = 0; i < N; i++) {
      const t = i / sr;
      let vL = 0, vR = 0;
      // Anticipation unsheathe chime
      if (t < 0.16) {
        const e = Math.sin((t / 0.16) * Math.PI) * 0.18;
        const chime = Math.sin(TWO_PI * 1980 * t) * 0.6 + Math.sin(TWO_PI * 3140 * t) * 0.4;
        vL += chime * e; vR += chime * e;
      }
      // Three razor stereo slashes
      for (const [st, pan] of slashTimes) {
        const dt = t - st;
        if (dt >= 0 && dt < 0.22) {
          const env = Math.sin((dt / 0.22) * Math.PI) * Math.exp(-dt * 7.5);
          const wn = ctx.rng() * 2 - 1;
          const cut = lerp(0.45, 0.08, dt / 0.22);
          lpL += (wn - lpL) * cut;
          lpR += (wn - lpR) * cut;
          const ring = Math.sin(TWO_PI * lerp(1400, 620, dt / 0.22) * dt) * 0.22;
          const gL = Math.cos(((pan + 1) * Math.PI) / 4), gR = Math.sin(((pan + 1) * Math.PI) / 4);
          vL += (lpL * 0.55 + ring) * env * gL;
          vR += (lpR * 0.55 + ring) * env * gR;
        }
      }
      // Dimensional glass-void rift tear & closure at t=0.54s
      if (t >= 0.54) {
        const dt = t - 0.54;
        const hz = 128 * Math.exp(-dt * 9.5) + 34;
        subPh += (TWO_PI * hz) / sr;
        const sub = Math.tanh(Math.sin(subPh) * 2.0) * Math.min(1, dt * 140) * Math.exp(-dt * 4.2) * 0.62;
        const glass = (
          Math.sin(TWO_PI * 1680 * dt) * Math.exp(-dt * 7.5) * 0.18 +
          Math.sin(TWO_PI * 2740 * dt) * Math.exp(-dt * 11.0) * 0.14 +
          Math.sin(TWO_PI * 4120 * dt) * Math.exp(-dt * 15.0) * 0.09
        );
        vL += sub + glass * 0.92;
        vR += sub + glass * 1.08;
      }
      L[i] += vL; R[i] += vR;
    }
  }
};

// =========================================================================
// 2. BLACK HOLE SINGULARITY (黑洞奇点 — 引力流旋吸 → 多普勒吸积盘+透镜拱环 → 奇点坍缩爆裂)
// =========================================================================
export const blackHole = {
  id: "black_hole",
  type: "body",
  archetype: "detached",
  name: "黑洞奇点",
  description: "16 道旋流引力坍缩 + 多普勒增亮倾斜吸积盘与引力透镜双拱 + 奇点静默针芒与相对论爆环",
  durationSec: 1.65,
  defaultPalette: "amethyst",
  audio: { material: "gravity" },
  draw(surf, t) {
    const CX = surf.w * 0.5, CY = surf.h * 0.5;
    const TILT = -0.34, COS_T = Math.cos(-TILT), SIN_T = Math.sin(-TILT), SQUASH = 0.28;
    let horizonR = 0, diskScale = 0, diskPower = 0;

    if (t < 0.30) {
      const u = smoothstep(t / 0.30);
      horizonR = lerp(3, 11.5, u);
      diskScale = lerp(0.32, 0.82, u);
      diskPower = lerp(0.25, 0.72, u);
    } else if (t < 0.52) {
      const u = outExpo((t - 0.30) / 0.22);
      horizonR = lerp(11.5, 16.5, u);
      diskScale = lerp(0.82, 1.04, u);
      diskPower = lerp(0.72, 1.0, u);
    } else if (t < 1.10) {
      horizonR = 16.5 + Math.sin(t * 16) * 0.45;
      diskScale = 1.04;
      diskPower = 1.0;
    } else if (t < 1.24) {
      const u = inCubic((t - 1.10) / 0.14);
      horizonR = lerp(16.5, 1.2, u);
      diskScale = lerp(1.08, 0.08, u);
      diskPower = lerp(1.0, 0.35, u);
    }

    // @section draw:gravity_gather | 16道引力流光旋卷内吸与双极微喷流 (0.00-1.20s)
    if (t < 1.20 && diskPower > 0.1) {
      const streamFade = t > 1.05 ? 1 - clamp((t - 1.05) / 0.15) : clamp(t / 0.22);
      // Faint polar relativistic vents perpendicular to disk tilt
      const pAng = TILT - Math.PI * 0.5;
      const pca = Math.cos(pAng), psa = Math.sin(pAng);
      const jetLen = lerp(10, 42, diskPower) * streamFade;
      if (jetLen > 6) {
        surf.quadRibbon([CX, CY], [CX + pca * jetLen * 0.55, CY + psa * jetLen * 0.55], [CX + pca * jetLen, CY + psa * jetLen], 2.6 * streamFade, 1.2 * streamFade, 0.3, 2, 4, 5);
        surf.quadRibbon([CX, CY], [CX - pca * jetLen * 0.55, CY - psa * jetLen * 0.55], [CX - pca * jetLen, CY - psa * jetLen], 2.6 * streamFade, 1.2 * streamFade, 0.3, 2, 4, 5);
      }

      // 16 spiral matter streams spiraling into the event horizon
      for (let k = 0; k < 16; k++) {
        const phase = (t * 1.15 + (k % 4) * 0.25) % 1;
        const baseA = (k / 16) * Math.PI * 2 + t * 2.2;
        const rOut = lerp(56, horizonR + 8, inCubic(phase)) * (0.85 + (k % 3) * 0.1);
        const rMid = lerp(rOut, horizonR + 2, 0.5);
        const rIn = Math.max(2, horizonR * 0.96);
        const env = Math.sin(phase * Math.PI) * streamFade;
        if (env > 0.12 && (k % 2 === 0 || t < 0.65)) {
          surf.quadRibbon(
            [CX + Math.cos(baseA) * rOut, CY + Math.sin(baseA) * rOut * 0.72],
            [CX + Math.cos(baseA + 0.52) * rMid, CY + Math.sin(baseA + 0.52) * rMid * 0.72],
            [CX + Math.cos(baseA + 0.98) * rIn, CY + Math.sin(baseA + 0.98) * rIn * 0.72],
            0.3, 1.6 * env, 2.2 * env, 2, 4, k % 3 === 0 ? 6 : 5
          );
        }
      }
    }

    // @section draw:accretion_vortex | 多普勒增亮倾斜吸积盘与引力透镜双拱 (0.00-1.24s)
    if (t < 1.24 && horizonR > 0.6) {
      const outerR = 49 * diskScale;
      const innerR = Math.max(horizonR * 1.05, 3.6);
      const lensOuter = horizonR * 1.72 + 2.5 * diskScale;
      const y0 = Math.max(3, Math.floor(CY - outerR - 4));
      const y1 = Math.min(surf.h - 4, Math.ceil(CY + outerR + 4));
      const x0 = Math.max(3, Math.floor(CX - outerR - 4));
      const x1 = Math.min(surf.w - 4, Math.ceil(CX + outerR + 4));

      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const dx = x - CX, dy = y - CY, rS = Math.hypot(dx, dy) || 1;
          const u = dx * COS_T - dy * SIN_T, v = dx * SIN_T + dy * COS_T;
          const vD = v / SQUASH, rD = Math.hypot(u, vD);
          const doppler = clamp(-u / Math.max(12, outerR * 0.66), -1, 1);
          const fx = (-dy / rS) * 0.72 - (dx / rS) * 0.68;
          const fy = (dx / rS) * 0.72 - (dy / rS) * 0.68;

          let diskVal = 0;
          if (rD >= innerR * 0.88 && rD <= outerR) {
            const rn = clamp((rD - innerR) / Math.max(4, outerR - innerR));
            const env = Math.sin(clamp(rn * 1.12) * Math.PI) * Math.pow(1 - rn, 0.52);
            const th = Math.atan2(vD, u);
            const ph = th + 20 * Math.pow(Math.max(8, rD) / 14, -1.42) * t;
            const spiral = (Math.sin(ph * 3 + rD * 0.26) * 0.5 + 0.5) * 0.58 + 0.42;
            const n = fbm2(Math.cos(ph) * 1.8 + rD * 0.08, Math.sin(ph) * 1.8 + t * 1.1, 5);
            diskVal = env * spiral * (0.72 + 0.52 * n) * diskPower;
            if (rD < innerR + 5.5) diskVal += (1 - (rD - innerR) / 5.5) * 0.48 * diskPower;
          }

          let lensVal = 0;
          if (diskPower > 0.18 && rS >= horizonR * 0.95 && rS <= lensOuter) {
            const polar = Math.pow(Math.abs(v) / rS, 0.72);
            const bt = (rS - horizonR * 0.96) / Math.max(2, lensOuter - horizonR * 0.96);
            lensVal = Math.sin(clamp(bt) * Math.PI) * Math.pow(1 - bt, 0.62) * (0.40 + 0.65 * polar) * diskPower;
          }

          if (v >= 0 && diskVal > 0.16) {
            const h = clamp(diskVal * 0.96 + doppler * 0.32);
            surf.put(x, y, h > 0.82 ? 6 : (h > 0.62 ? 5 : (h > 0.44 ? 4 : (h > 0.28 ? 3 : 2))), fx, fy);
          } else if (rS < horizonR) {
            // Pitch-black abyss event horizon core (lv=1) with razor photon rim
            surf.put(x, y, rS > horizonR - 1.35 ? 6 : 1, fx, fy);
          } else {
            const comb = Math.max(diskVal, lensVal);
            if (comb > 0.15) {
              const h = clamp(comb * 0.94 + doppler * 0.26);
              surf.put(x, y, h > 0.84 ? 6 : (h > 0.64 ? 5 : (h > 0.44 ? 4 : (h > 0.28 ? 3 : 2))), fx, fy);
            }
          }
        }
      }

      // Collapse needle flash right before detonation (1.14..1.24s)
      if (t >= 1.13) {
        const cu = clamp((t - 1.13) / 0.11);
        surf.glint(CX, CY, lerp(16, 56, cu), lerp(5, 16, Math.sin(cu * Math.PI)));
      }
      surf.addLight(CX - 16 * diskScale, CY + 5 * diskScale, 24 * diskScale, 0.72 * diskPower);
      surf.addLight(CX, CY, horizonR * 1.8 + 6, 0.52 * diskPower);
    }

    // @section draw:singularity_collapse | 奇点坍缩双层相对论冲击波与星尘碎散 (1.24-1.62s)
    if (t >= 1.24 && t < 1.62) {
      const age = t - 1.24, u = clamp(age / 0.38);
      const fade = 1 - smoothstep(clamp((u - 0.32) / 0.68));

      // Primary spherical fracturing blast ring
      const rad1 = lerp(5, 56, easeOutCubic(u));
      surf.ring(
        CX, CY, rad1, rad1,
        lerp(4.6, 0.9, u),
        u < 0.30 ? 6 : 5, 4, 2,
        ang => (fbm2(Math.cos(ang) * 2.8 + u * 3.5, Math.sin(ang) * 2.8, 7) - 0.5) * 7.2 * u
      );
      // Secondary tilted equatorial relativistic ring
      const rad2 = lerp(6, 52, outExpo(u));
      surf.ring(CX, CY, rad2, rad2 * 0.36, lerp(3.4, 0.8, u), 6, 4, 2);

      // 8 sculpted radial implosion-rebound spikes
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2 + 0.18;
        const r0 = lerp(3, 22, easeOutCubic(u));
        const len = lerp(34, 6, u) * (k % 2 === 0 ? 1.15 : 0.75) * fade;
        drawDiamondSpike(surf, CX, CY, a, r0, len, lerp(4.0, 0.9, u) * fade, 6, 4);
      }

      if (age < 0.22) {
        const gf = 1 - age / 0.22;
        surf.disk(CX, CY, lerp(14, 2, age / 0.22), 6);
        surf.disk(CX, CY, lerp(7, 1, age / 0.22), 1);
        surf.glint(CX, CY, 54 * gf, 36 * gf);
      }
      surf.addLight(CX, CY, 44 * fade, 0.96 * fade);
    }

    surf.addDarkRim(2);
    const impact = (t >= 1.24 && t < 1.40) ? (1 - (t - 1.24) / 0.16) : 0;
    return { impact, energy: clamp(diskPower * 0.75 + impact), headX: CX, headY: CY, width: 24, maxWidth: 34, erode: clamp((t - 1.22) / 0.40), length: 92, head: clamp(t / 1.24) };
  },
  audioFx(L, R, ctx) {
    const sr = ctx.sr, N = L.length, TWO_PI = Math.PI * 2;
    let phSub = 0, phHarm = 0, lp = 0;
    for (let i = 0; i < N; i++) {
      const t = i / sr;
      if (t < 1.14) {
        const u = t / 1.14;
        const hz = lerp(96, 42, Math.pow(u, 1.3));
        const swirl = lerp(220, 680, u) + Math.sin(TWO_PI * 6 * t) * 28;
        phSub += (TWO_PI * hz) / sr;
        phHarm += (TWO_PI * swirl) / sr;
        const env = Math.sin(clamp(u / 0.25) * Math.PI * 0.5) * 0.42;
        const v = Math.sin(phSub) * 0.72 + Math.sin(phHarm) * 0.28;
        L[i] += v * env * (0.95 + 0.1 * Math.sin(TWO_PI * 3.5 * t));
        R[i] += v * env * (0.95 - 0.1 * Math.sin(TWO_PI * 3.5 * t));
      } else if (t < 1.24) {
        const u = (t - 1.14) / 0.10;
        const v = Math.sin(TWO_PI * lerp(1200, 2800, u) * t) * Math.sin(u * Math.PI) * 0.08;
        L[i] += v; R[i] += v;
      } else {
        const dt = t - 1.24;
        const hz = 136 * Math.exp(-dt * 10.2) + 29;
        phSub += (TWO_PI * hz) / sr;
        const sub = Math.tanh(Math.sin(phSub) * 2.2) * Math.min(1, dt * 130) * Math.exp(-dt * 4.4) * 0.76;
        const wn = ctx.rng() * 2 - 1;
        lp += (wn - lp) * lerp(0.45, 0.05, clamp(dt / 0.38));
        const crack = lp * Math.exp(-dt * 9.5) * 0.48;
        const crystal = Math.sin(TWO_PI * 1840 * dt) * Math.exp(-dt * 8.0) * 0.14;
        L[i] += sub + crack * 0.94 + crystal;
        R[i] += sub + crack * 1.06 + crystal * 1.1;
      }
    }
  }
};

// =========================================================================
// 3. NUCLEAR PLUME (核爆蘑菇云 — 压缩种子 → 马赫双环+冷凝云圈 → 立体像素蘑菇云与火星消散)
// =========================================================================
export const nuclearPlume = {
  id: "nuclear_plume",
  type: "body",
  archetype: "detached",
  name: "核爆蘑菇云",
  description: "起爆压缩核 → 透视双马赫冲击环与云柱冷凝圈 → 9 团高对比像素对流蘑菇云、FBM 空洞蚀刻与升腾余烬",
  durationSec: 1.70,
  defaultPalette: "crimson",
  audio: { material: "blast" },
  draw(surf, t) {
    const CX = surf.w * 0.5, GND = surf.h * 0.83;
    let impact = 0;

    // @section draw:core_ignition | 地心聚爆种子与起爆耀目地平闪光 (0.02-0.18s)
    if (t >= 0.02 && t < 0.18) {
      const u = clamp((t - 0.02) / 0.16);
      const r = lerp(12, 2.6, inCubic(u));
      surf.ring(CX, GND - 5, lerp(28, 5, inCubic(u)), lerp(10, 2, inCubic(u)), 2.2, 5, 4, 2);
      surf.disk(CX, GND - 5, r * 1.45, 4);
      surf.disk(CX, GND - 5, r, 6);
      surf.glint(CX, GND - 5, lerp(8, 42, u), lerp(4, 18, u));
      surf.addLight(CX, GND - 5, 24, 0.82 * u);
    }

    if (t >= 0.18 && t < 1.66) {
      const age = t - 0.18;
      if (age < 0.20) impact = 1 - age / 0.20;

      // @section draw:mach_shockwave | 双重透视地面马赫环与中空音障冷凝云圈 (0.18-0.84s)
      if (age < 0.62) {
        const ru = clamp(age / 0.62);
        const rx = lerp(10, 58, outExpo(ru));
        const ry = rx * 0.25;
        const th = lerp(5.0, 1.1, ru);
        const segs = 128;
        for (let i = 0; i < segs; i++) {
          const a = (i / segs) * Math.PI * 2;
          const ca = Math.cos(a), sa = Math.sin(a);
          const n = fbm2(ca * 2.8 + ru * 3.2, sa * 2.8, 11);
          if (ru > 0.34 && n < (ru - 0.34) * 1.25) continue;
          const px = CX + ca * (rx + (n - 0.5) * 5 * ru);
          const py = GND + sa * (ry + (n - 0.5) * 2 * ru);
          const st = Math.max(1, Math.ceil(th * 1.5));
          for (let j = 0; j < st; j++) {
            const k = j / st;
            const lv = k < 0.30 ? (ru < 0.32 ? 6 : 5) : (k < 0.70 ? 4 : 2);
            surf.put(px - ca * k * th, py - sa * k * th * 0.55, lv, ca, -0.2);
          }
        }
      }

      // Elevated Wilson condensation vapor ring encircling the rising stem
      if (age >= 0.12 && age < 0.76) {
        const wu = clamp((age - 0.12) / 0.64);
        const wFade = Math.sin(wu * Math.PI);
        const wrx = lerp(14, 42, easeOutCubic(wu));
        const wry = wrx * 0.24;
        const wy = lerp(GND - 16, 62, easeOutCubic(wu));
        surf.ring(
          CX, wy, wrx, wry,
          lerp(3.2, 0.9, wu),
          wu < 0.4 ? 6 : 5, 4, 2,
          ang => (fbm2(Math.cos(ang) * 2.5 + wu * 3, Math.sin(ang) * 2.5, 31) - 0.5) * 4 * wu
        );
        if (wFade > 0.2) surf.addLight(CX, wy, 20 * wFade, 0.35 * wFade);
      }

      // @section draw:mushroom_plume | 9团立体像素对流蘑菇云、灼热等离子柱与升腾火星 (0.18-1.66s)
      const riseU = easeOutCubic(clamp(age / 0.64));
      const fadeU = age > 0.94 ? smoothstep(clamp((age - 0.94) / 0.54)) : 0;
      const cool = smoothstep(clamp((age - 0.36) / 0.98));
      const capY = lerp(GND - 12, 34, riseU);
      const capW = lerp(14, 39, outExpo(clamp(age / 0.40))) * (1 - fadeU * 0.16);
      const stemW = lerp(16, 9.0, riseU) * (1 - fadeU * 0.32);

      // Sculpted 9-lobe toroidal mushroom cap + curling ground skirt billows (full-stage bounds, zero box clipping!)
      const capR = capW * 0.40;
      const lobes = [
        [CX, capY - 6, capR * 1.15, 1.12],
        [CX - capW * 0.46, capY + 3, capR * 0.92, 0.96],
        [CX + capW * 0.46, capY + 3, capR * 0.92, 0.96],
        [CX - capW * 0.24, capY - 13, capR * 0.94, 1.02],
        [CX + capW * 0.24, capY - 13, capR * 0.94, 1.02],
        [CX - capW * 0.68, capY + 8, capR * 0.64, 0.82],
        [CX + capW * 0.68, capY + 8, capR * 0.64, 0.82],
        [CX - lerp(10, 26, riseU), GND - 4, lerp(8, 11.5, riseU) * (1 - fadeU * 0.38), 0.82],
        [CX + lerp(10, 26, riseU), GND - 4, lerp(8, 11.5, riseU) * (1 - fadeU * 0.38), 0.82]
      ];

      const yMin = 3;
      const yMax = Math.min(surf.h - 4, Math.ceil(GND + 6));
      const xMin = 3;
      const xMax = surf.w - 4;

      for (let y = yMin; y <= yMax; y++) {
        for (let x = xMin; x <= xMax; x++) {
          let fVal = 0;
          let underLight = 0;
          for (let lIdx = 0; lIdx < lobes.length; lIdx++) {
            const [lx, ly, lr, lw] = lobes[lIdx];
            const dx = x - lx, dy = y - ly;
            const d2 = dx * dx + dy * dy;
            if (d2 > lr * lr * 6.5) continue;
            const contribution = ((lr * lr) / (d2 + 12)) * lw;
            fVal += contribution;
            if (lIdx < 7 && contribution > 0.42 && dy > 0) {
              underLight = Math.max(underLight, clamp(dy / Math.max(5, lr)));
            }
          }
          let inStem = false;
          if (y >= capY && y <= GND) {
            const sy = (y - capY) / Math.max(1, GND - capY);
            const dxS = Math.abs(x - CX) / Math.max(1, stemW * (0.78 + 0.48 * sy * sy));
            if (dxS < 1.25) {
              fVal = Math.max(fVal, (1.25 - dxS) * 1.28);
              inStem = dxS < 0.58;
            }
          }
          if (fVal < 0.78) continue;

          // Chunky pixel-art billowing silhouette + late Swiss-cheese smoke cutout
          const n = fbm2(x * 0.12, y * 0.12 + t * 2.9, 13);
          const mask = fVal * (0.76 + 0.46 * n) - fadeU * 1.25;
          if (mask < 0.96) continue;

          const nearCore = Math.hypot((x - CX) / Math.max(8, capW * 0.76), (y - (capY + 5)) / Math.max(8, capW * 0.48));
          const heat = clamp(
            (1.16 - nearCore * 0.60 + (inStem ? 0.58 : 0) + underLight * 0.28) * (0.68 + 0.50 * n) - cool * 0.70
          );
          let lv = 2;
          if (heat > 0.82) lv = 6;
          else if (heat > 0.60) lv = 5;
          else if (heat > 0.40) lv = 4;
          else if (heat > 0.22) lv = 3;
          else lv = 2;

          surf.put(x, y, lv, y < capY + 8 ? (x < CX ? -0.82 : 0.82) : 0, -0.88);
        }
      }

      // Initial blinding fireball dome flash & cross glint
      if (age < 0.22) {
        const ff = 1 - age / 0.22;
        surf.disk(CX, GND - 10, lerp(22, 4, age / 0.22), 6);
        surf.glint(CX, GND - 8, 52 * ff, 28 * ff);
      }

      // 18 crisp glowing embers lifting off the detonation column
      const rng = mulberry32(821);
      for (let i = 0; i < 18; i++) {
        const baseX = CX + (rng() - 0.5) * 68;
        const speedY = 26 + rng() * 44;
        const ex = baseX + Math.sin(age * 6.5 + i * 1.7) * 5;
        const ey = GND - 6 - easeOutCubic(clamp(age / 1.35)) * speedY;
        const life = 1 - smoothstep(clamp((age - (0.55 + rng() * 0.55)) / 0.36));
        if (life > 0.15 && ey > 6 && ey < 118) {
          surf.disk(ex, ey, life > 0.5 ? 1.4 : 0.9, (i + Math.floor(t * 10)) % 3 === 0 ? 6 : 5, 0, -1);
        }
      }

      surf.addLight(CX, capY + 6, 38 * (1 - cool * 0.45), (0.96 - cool * 0.58) * (1 - fadeU));
      surf.addLight(CX, GND - 6, 30 * (1 - fadeU), 0.72 * (1 - cool * 0.7) * (1 - fadeU));
    }

    surf.addDarkRim(2);
    return {
      impact,
      energy: clamp((t >= 0.18 && t < 1.44 ? 0.82 : 0.2) + impact),
      headX: CX,
      headY: GND - 12,
      width: 28,
      maxWidth: 40,
      erode: clamp((t - 1.0) / 0.64),
      length: 104,
      head: clamp(t / 0.34)
    };
  },
  audioFx(L, R, ctx) {
    const sr = ctx.sr, N = L.length, TWO_PI = Math.PI * 2;
    let ph = 0, lpL = 0, lpR = 0;
    for (let i = 0; i < N; i++) {
      const t = i / sr;
      if (t < 0.18) {
        const u = t / 0.18;
        ph += (TWO_PI * lerp(180, 560, u * u)) / sr;
        const v = Math.sin(ph) * Math.sin(u * Math.PI) * 0.24;
        L[i] += v; R[i] += v;
      } else {
        const dt = t - 0.18;
        const subHz = 148 * Math.exp(-dt * 7.8) + 26;
        ph += (TWO_PI * subHz) / sr;
        const sub = Math.tanh(Math.sin(ph) * 2.4) * Math.min(1, dt * 150) * Math.exp(-dt * 2.3) * 0.80;
        const wn1 = ctx.rng() * 2 - 1, wn2 = ctx.rng() * 2 - 1;
        const cut = lerp(0.52, 0.04, clamp(dt / 0.85));
        lpL += (wn1 - lpL) * cut;
        lpR += (wn2 - lpR) * cut;
        const roar = Math.exp(-dt * 2.1) * 0.62;
        const crack = Math.exp(-dt * 18.0) * 0.55;
        L[i] += sub + lpL * (roar + crack);
        R[i] += sub + lpR * (roar + crack);
      }
    }
  }
};

// =========================================================================
// 4. HIT BURST (十字受击爆发 — 顿帧菱核 → 非对称四翼锋刺 → FBM 破碎环与飞星)
// =========================================================================
export const hitBurst = {
  id: "hit_burst",
  type: "body",
  archetype: "impact",
  name: "十字受击爆发",
  description: "高爆发动作顿帧受击反馈（0.52s）：菱形暗核爆闪 + 非对称雕塑四翼星刺 + 破碎光环与高速飞星",
  durationSec: 0.52,
  defaultPalette: "aurum",
  audio: { material: "glass" },
  draw(surf, t) {
    const CX = surf.w * 0.5, CY = surf.h * 0.5;
    const u = clamp(t / 0.48);
    if (t >= 0.48) return { impact: 0, energy: 0, headX: CX, headY: CY, width: 4, maxWidth: 20, erode: 1, length: 36, head: 1 };

    const pop = outExpo(clamp(t / 0.07));
    const fade = smoothstep(clamp((u - 0.28) / 0.72));
    const power = 1 - fade;

    // @section draw:shock_shards | FBM 破碎受击环与高速飞溅棱星火花 (0.02-0.48s)
    const rad = lerp(6, 44, easeOutCubic(u));
    const th = Math.max(0.85, lerp(4.8, 0.85, u));
    const segs = 112;
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const n = fbm2(Math.cos(a) * 2.6 + u * 3.4, Math.sin(a) * 2.6, 29);
      if (u > 0.22 && n < (u - 0.20) * 1.32) continue;
      const ca = Math.cos(a), sa = Math.sin(a);
      const px = CX + ca * rad, py = CY + sa * rad;
      const st = Math.max(1, Math.ceil(th * 1.5));
      for (let j = 0; j < st; j++) {
        const k = j / st;
        const lv = k < 0.30 ? (u < 0.32 ? 6 : 5) : (k < 0.70 ? 4 : 2);
        surf.put(px - ca * k * th, py - sa * k * th, lv, ca, sa);
      }
    }

    // 10 directional speed-needle shards flying outward
    const rng = mulberry32(409);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.32 + (rng() - 0.5) * 0.28;
      const ca = Math.cos(a), sa = Math.sin(a);
      const d0 = lerp(8, 38, easeOutCubic(u)) * (0.72 + rng() * 0.45);
      const len = lerp(13, 3.2, u) * power;
      if (len > 1.2 && power > 0.08) {
        surf.line(CX + ca * d0, CY + sa * d0, CX + ca * (d0 + len), CY + sa * (d0 + len), Math.max(1.0, 2.2 * power), i % 2 === 0 ? 6 : 5, ca, sa);
      }
    }

    // @section draw:star_spikes | 非对称四翼主星刺与斜角副针芒 (0.01-0.46s)
    const tilt = -0.24;
    const primaryLens = [48, 34, 44, 30];
    for (let k = 0; k < 4; k++) {
      const a = tilt + k * Math.PI * 0.5;
      const r0 = lerp(2, 16, easeOutCubic(u));
      drawDiamondSpike(surf, CX, CY, a, r0, primaryLens[k] * pop * power, lerp(5.4, 1.0, fade) * (k % 2 === 0 ? 1 : 0.84), 6, u < 0.45 ? 5 : 4);
    }
    for (let k = 0; k < 4; k++) {
      const a = tilt + Math.PI * 0.25 + k * Math.PI * 0.5;
      const r0 = lerp(4, 20, easeOutCubic(u));
      drawDiamondSpike(surf, CX, CY, a, r0, 22 * pop * power, lerp(2.8, 0.7, fade), 5, 3);
    }

    // @section draw:hitstop_flash | 顿帧菱形白闪核心与暗心反差 (0.00-0.22s)
    if (u < 0.46) {
      const cu = u / 0.46;
      const cr = lerp(15, 2, cu) * pop;
      surf.poly([
        [CX, CY - cr],
        [CX + cr * 1.15, CY],
        [CX, CY + cr],
        [CX - cr * 1.15, CY]
      ], 6);
      if (u > 0.11) {
        surf.disk(CX, CY, lerp(6.8, 1.0, (u - 0.11) / 0.35), 1);
      }
      surf.glint(CX, CY, 38 * pop * (1 - cu), 24 * pop * (1 - cu));
    }

    surf.addDarkRim(2);
    surf.addLight(CX, CY, 32 * power, 0.94 * power);
    const impact = t < 0.14 ? (1 - t / 0.14) : 0;
    return { impact, energy: power, headX: CX, headY: CY, width: 18, maxWidth: 26, erode: fade, length: 56, head: pop };
  },
  audioFx(L, R, ctx) {
    const sr = ctx.sr, N = L.length, TWO_PI = Math.PI * 2;
    let ph = 0, lp = 0;
    for (let i = 0; i < N; i++) {
      const t = i / sr;
      const hz = 220 * Math.exp(-t * 24) + 52;
      ph += (TWO_PI * hz) / sr;
      const punch = Math.tanh(Math.sin(ph) * 2.2) * Math.min(1, t * 240) * Math.exp(-t * 14) * 0.72;
      const wn = ctx.rng() * 2 - 1;
      lp += (wn - lp) * lerp(0.55, 0.08, clamp(t / 0.25));
      const snap = lp * Math.exp(-t * 19) * 0.56;
      const ping = (
        Math.sin(TWO_PI * 1620 * t) * Math.exp(-t * 11) * 0.20 +
        Math.sin(TWO_PI * 2940 * t) * Math.exp(-t * 16) * 0.14
      );
      L[i] += punch + snap * 0.95 + ping * 0.94;
      R[i] += punch + snap * 1.05 + ping * 1.06;
    }
  }
};

export {
  CELESTIAL_SWORD_BLUEPRINT,
  heavenlyThunderDragon,
  celestialSwordArray,
  dragonFlameCleave,
  dragonFlameCleavePro,
  singularityEclipse
};

// PixelPipeline: what is saved under these four ids looks as it always did (pp-classic-bodies.js); the ones above can be chosen as "… 新版"
const ppNew = [dimensionalSlash, blackHole, nuclearPlume, hitBurst].map(b => ({ ...b, id: `${b.id}_v29`, name: `${b.name} 新版` }));
export default [...CLASSIC_BODIES, ...FLAGSHIP_BODIES, ...PP_BODIES, ...ppNew];
