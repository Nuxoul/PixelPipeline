/**
 * PixelPipeline: extra white-box bodies for the built-in templates.
 * Sized for a ~54px tall game character (scale 1 = intended size), each one short and readable:
 *   slash_sparks  — sparks thrown off the blade edge when a swing lands (follows a slash ribbon)
 *   dash_streaks  — speed lines, air wake and dust kicked up behind a dashing character
 *   impact_star   — directional hit: uneven star flash + speed dashes + debris (no ring)
 *   thunder_spark — lightning strike from above + flickering branching crackles
 *   flame_burst   — fireball hit: rolling flame lobes that break into smoke and embers
 *   gather_charge — energy charge: streaks and rings pulled into a growing core, then a release flash
 * Same contract as index.js: draw only lv 1..6 into IndexSurface around the canvas centre,
 * zone 1 = behind the character, return telemetry { impact, energy, headX, headY, ... }.
 */
import { clamp, easeOutCubic, fbm2, hash2, lerp, mulberry32, smoothstep } from "../../core/math.js";

const TAU = Math.PI * 2;
const empty = (CX, CY) => ({ impact: 0, energy: 0, headX: CX, headY: CY, width: 2, maxWidth: 8, erode: 1, length: 8, head: 1 });

// @section helper:streak | 渐变线段（尾暗头亮），火花与速度线共用
function streak(surf, x0, y0, x1, y1, lvTail, lvHead, zone = 0) {
  const len = Math.hypot(x1 - x0, y1 - y0);
  const n = Math.max(1, Math.ceil(len * 1.4));
  const fx = (x1 - x0) / (len || 1), fy = (y1 - y0) / (len || 1);
  for (let k = 0; k <= n; k++) {
    const u = k / n;
    surf.put(lerp(x0, x1, u), lerp(y0, y1, u), Math.round(lerp(lvTail, lvHead, u)), fx, fy, -1, zone);
  }
}

// @section helper:spike | 由中心收尖的光刺（多条细线汇向刺尖，中线最亮）
function spike(surf, cx, cy, ang, len, halfW, lvCore = 6) {
  if (len < 1) return;
  const dx = Math.cos(ang), dy = Math.sin(ang), nx = -dy, ny = dx;
  const tipX = cx + dx * len, tipY = cy + dy * len;
  const steps = Math.max(1, Math.ceil(halfW * 2.5));
  for (let j = -steps; j <= steps; j++) {
    const w = (j / steps) * halfW, aw = Math.abs(w);
    const lv = aw < 0.6 ? lvCore : (aw < halfW * 0.5 ? lvCore - 1 : lvCore - 2);
    const n = Math.max(2, Math.ceil(len * 1.4));
    for (let k = 0; k <= n; k++) {
      const u = k / n;
      surf.put(lerp(cx + nx * w, tipX, u), lerp(cy + ny * w, tipY, u), lv, dx, dy);
    }
  }
}

// @section helper:bolt | 锯齿闪电折线（中线亮、两侧电离像素），返回折点供分叉
function bolt(surf, x0, y0, x1, y1, segs, jit, rng, lvCore = 6, lvSide = 4) {
  const pts = [[x0, y0]];
  const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len, ny = dx / len;
  for (let i = 1; i < segs; i++) {
    const u = i / segs, j = (rng() * 2 - 1) * jit * Math.sin(u * Math.PI) ** 0.5;
    pts.push([x0 + dx * u + nx * j, y0 + dy * u + ny * j]);
  }
  pts.push([x1, y1]);
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) * 1.5));
    for (let k = 0; k <= n; k++) {
      const x = lerp(ax, bx, k / n), y = lerp(ay, by, k / n);
      surf.put(x, y, lvCore, dx / len, dy / len);
      if (lvSide > 0) surf.put(x + nx, y + ny, lvSide, dx / len, dy / len);
    }
  }
  return pts;
}

// 1. SLASH SPARKS — follows a slash ribbon and fills its fade-out frames
export const slashSparks = {
  id: "slash_sparks",
  type: "body",
  archetype: "impact",
  name: "刀光火花",
  description: "挥砍到位时刃口一闪，并向前迸出一把星点火花（约 0.09 秒后迸出，0.5 秒散尽），放在挥砍条带最前端补收尾",
  durationSec: 0.5,
  defaultPalette: "azure",
  audio: { material: "steel" },
  draw(surf, t) {
    const CX = surf.w * 0.5, CY = surf.h * 0.5;
    const T0 = 0.09, END = 0.48;
    const age = t - T0;
    if (age < 0 || t >= END) return empty(CX, CY);
    const u = age / (END - T0);
    const fr = Math.floor(t * 24 + 1e-6);
    const rng = mulberry32(7741);

    // @section draw:edge_glint | 刃口一闪（迸出后 0.14 秒：沿刃口的一道亮弧 + 竖长十字寒芒）
    if (age < 0.14) {
      const g = 1 - age / 0.14;
      for (let y = -18; y <= 18; y++) {
        const q = y / 18, half = (2.6 * g + 0.8) * (1 - q * q);
        if (half < 0.4) continue;
        const ex = CX + 2 - (y * y) / 40;
        for (let x = -Math.ceil(half); x <= Math.ceil(half); x++) {
          const a = Math.abs(x) / half;
          if (a > 1.1) continue;
          surf.put(ex + x, CY + y, a < 0.4 ? 6 : (a < 0.8 ? 5 : 4), 0, 1);
        }
      }
      surf.glint(CX + 2, CY, Math.round(6 * g), Math.round(11 * g));
      surf.addLight(CX, CY, 10 * g, 0.7 * g);
    }

    // @section draw:sparks | 沿竖直刃口向前（右）呈扇形迸出的火花：先拉成亮线，后缩成点并闪烁，撑到最后一帧
    const N = 14;
    for (let k = 0; k < N; k++) {
      const oy = lerp(-16, 16, (k + 0.5) / N) + (rng() - 0.5) * 3;
      const ox = -(oy * oy) / 40;
      const ang = Math.atan2(oy / 18, 1) - 0.3 + (rng() - 0.5) * 1.1;
      const dist = 10 + rng() * 14;
      const life = 0.72 + rng() * 0.3;
      const lu = u / life;
      if (lu >= 1) continue;
      const dx = Math.cos(ang), dy = Math.sin(ang);
      const d = dist * easeOutCubic(lu);
      const hx = CX + ox + dx * d, hy = CY + oy + dy * d + 3 * lu * lu;
      if (lu < 0.5) {
        const L = lerp(8, 2.5, lu / 0.5);
        streak(surf, hx - dx * L, hy - dy * L, hx, hy, 4, lu < 0.25 ? 6 : 5);
        if (lu < 0.3) streak(surf, hx - dx * L - dy, hy - dy * L + dx, hx - dy, hy + dx, 3, 4);
      } else if (k % 3 === 0) {
        // twinkling 4-point sparkle
        const on = (fr + k) % 2 === 0;
        surf.put(hx, hy, 6, dx, dy);
        if (on) { surf.put(hx + 1, hy, 4); surf.put(hx - 1, hy, 4); surf.put(hx, hy + 1, 4); surf.put(hx, hy - 1, 4); }
      } else if (lu < 0.8 || hash2(k, fr, 77) > 0.3) {
        surf.put(hx, hy, lu < 0.75 ? 5 : 4, dx, dy);
        if (lu < 0.7) surf.put(hx - dx, hy - dy, 3, dx, dy);
      }
    }
    const impact = age < 0.06 ? 0.6 * (1 - age / 0.06) : 0;
    return { impact, energy: clamp(1 - u), headX: CX + 10, headY: CY, width: 6, maxWidth: 28, erode: u, length: 24, head: clamp(u * 2) };
  }
};

// 2. DASH STREAKS — character dashes to the right; everything trails off to the left, behind the body
export const dashStreaks = {
  id: "dash_streaks",
  type: "body",
  archetype: "detached",
  name: "疾冲速度线",
  description: "角色向前（右）冲刺：身后拉出长短不一的速度线、两道空气尾迹弧和脚下扬尘，全部在角色身后",
  durationSec: 0.5,
  defaultPalette: "azure",
  audio: { material: "air" },
  draw(surf, t) {
    const CX = surf.w * 0.5, CY = surf.h * 0.5;
    if (t >= 0.48) return empty(CX, CY);
    const BACK = CX - 7;
    const fr = Math.floor(t * 24 + 1e-6);

    // @section draw:speed_lines | 速度线（0-0.46s）：先从背后飞快拉长，再整体脱离身体、缩短消散
    const lines = [
      { dy: -22, len: 20, s: 0.04, w: 1 }, { dy: -14, len: 34, s: 0.00, w: 2 }, { dy: -5, len: 44, s: 0.02, w: 2 },
      { dy: 4, len: 39, s: 0.00, w: 2 }, { dy: 13, len: 29, s: 0.05, w: 1 }, { dy: 21, len: 22, s: 0.08, w: 1 }
    ];
    for (const L of lines) {
      const lt = (t - L.s) / 0.4;
      if (lt < 0 || lt >= 1) continue;
      const out = easeOutCubic(clamp((lt + 0.08) / 0.3));
      const drift = 8 * lt;
      const tailX = BACK - L.len * out - drift;
      const headX = BACK - drift - L.len * 0.95 * smoothstep(0.3, 1, lt);
      if (headX - tailX < 1.5) continue;
      const hot = lt < 0.3 ? 6 : (lt < 0.6 ? 5 : 4);
      // the bit still over the body goes behind the character, the rest is drawn in front (brighter)
      const cut = CX - 12;
      const seg = (x0, x1, y, l0, l1) => {
        if (x1 <= x0) return;
        if (x1 <= cut) { streak(surf, x0, y, x1, y, l0, l1, 0); return; }
        if (x0 >= cut) { streak(surf, x0, y, x1, y, l0, l1, 1); return; }
        const m = lerp(l0, l1, (cut - x0) / (x1 - x0));
        streak(surf, x0, y, cut, y, l0, m, 0);
        streak(surf, cut, y, x1, y, m, l1, 1);
      };
      seg(tailX, headX, CY + L.dy, 3, hot);
      if (L.w > 1 && lt < 0.7) seg(tailX + (headX - tailX) * 0.35, headX - 1, CY + L.dy + 1, 2, hot - 2);
    }

    // @section draw:air_wake | 空气尾迹（两道向后飘散的“)”形弧，0-0.36s）
    for (const [s0, span] of [[0.0, 24], [0.12, 18]]) {
      const la = (t - s0) / 0.24;
      if (la < 0 || la >= 1) continue;
      const x0 = BACK - 4 - 22 * easeOutCubic(la);
      const sp = span * (1 - 0.25 * la);
      for (let y = -sp; y <= sp; y += 0.5) {
        const q = y / sp;
        if (la > 0.4 && fbm2(y * 0.35, la * 3 + s0 * 9, 61) < (la - 0.4) * 1.4) continue;
        const wx = x0 + 6 * (1 - q * q);
        surf.put(wx, CY + y, la < 0.35 ? 4 : (la < 0.7 ? 3 : 2), -1, 0, -1, wx > CX - 12 ? 1 : 0);
      }
    }

    // @section draw:dust | 脚下扬尘（三团向后翻滚变大、变暗的小烟团）
    const FEET = CY + 26;
    for (let k = 0; k < 3; k++) {
      const du = (t - k * 0.05) / 0.4;
      if (du < 0 || du >= 1) continue;
      const px = BACK - 2 - k * 7 - 14 * easeOutCubic(du), py = FEET - 1 - 4 * du - (k % 2);
      const r = lerp(1.2, 3.6, easeOutCubic(du));
      for (let y = Math.floor(py - r); y <= Math.ceil(py + r); y++) {
        for (let x = Math.floor(px - r); x <= Math.ceil(px + r); x++) {
          const d = Math.hypot(x - px, y - py) / r;
          if (d > 1 || fbm2(x * 0.5, y * 0.5 + fr * 0.3, 91 + k) < du * 0.9 - 0.1) continue;
          surf.put(x, y, d < 0.5 && du < 0.5 ? 4 : 3, -1, 0, -1, x > CX - 12 ? 1 : 0);
        }
      }
    }
    const impact = t < 0.06 ? 0.5 : 0;
    return { impact, energy: clamp(1 - t / 0.46), headX: BACK, headY: CY, width: 30, maxWidth: 50, erode: clamp(t / 0.46), length: 50, head: clamp(t / 0.12) };
  }
};

// 3. IMPACT STAR — directional hit (the hit comes from the left, debris sprays to the right)
export const impactStar = {
  id: "impact_star",
  type: "body",
  archetype: "impact",
  name: "星爆受击",
  description: "受击：不对称的尖刺星芒闪两帧，随后短速度线与碎屑向受力方向（右）飞散，不画圆环",
  durationSec: 0.5,
  defaultPalette: "aurum",
  audio: { material: "glass" },
  draw(surf, t) {
    const CX = surf.w * 0.5, CY = surf.h * 0.5;
    if (t >= 0.48) return empty(CX, CY);
    const rng = mulberry32(5153);
    const fr = Math.floor(t * 24 + 1e-6);

    // @section draw:star | 星芒闪光（前 2 帧全亮停住，之后收缩，0-0.2s）
    const fu = t / 0.2;
    if (fu < 1) {
      const s = fu < 0.42 ? 1 : 1 - smoothstep(0.42, 1, fu);
      const rot = 0.22;
      const main = [[0, 21], [Math.PI / 2, 12], [Math.PI, 14], [-Math.PI / 2, 17]];
      for (const [a, l] of main) spike(surf, CX, CY, a + rot, l * s, 2.2 * Math.max(0.5, s));
      const diag = [[Math.PI / 4, 9], [3 * Math.PI / 4, 6], [-3 * Math.PI / 4, 7], [-Math.PI / 4, 10]];
      for (const [a, l] of diag) spike(surf, CX, CY, a + rot, l * s, 1.2 * Math.max(0.5, s), 5);
      const r = lerp(5.5, 1.5, fu);
      surf.disk(CX, CY, r + 1.4, 5);
      surf.disk(CX, CY, r, 6);
      surf.addLight(CX, CY, 16 * s + 4, 0.9 * s);
      surf.addDarkRim(5);
    }

    // @section draw:speed_dashes | 受力方向的短速度线（0.02-0.26s）
    const su = (t - 0.02) / 0.24;
    if (su >= 0 && su < 1) {
      const e = easeOutCubic(su);
      for (let k = 0; k < 6; k++) {
        const a = lerp(-1.25, 1.25, k / 5) + (rng() - 0.5) * 0.3;
        const r0 = lerp(7, 21, e) + rng() * 3, r1 = r0 + lerp(8, 2, su);
        streak(surf, CX + Math.cos(a) * r0, CY + Math.sin(a) * r0, CX + Math.cos(a) * r1, CY + Math.sin(a) * r1, su < 0.5 ? 4 : 3, su < 0.4 ? 6 : 4);
      }
    }

    // @section draw:debris | 碎屑（向右扇形飞出、略下坠，先是 2x2 小块，后缩成点并闪烁，撑到最后一帧）
    for (let k = 0; k < 9; k++) {
      const a = (rng() * 2 - 1) * 1.2 + (k >= 7 ? Math.PI * (k === 7 ? 0.8 : 1.2) : 0);
      const dist = 12 + rng() * 12;
      const life = 0.36 + rng() * 0.1;
      const du = (t - 0.03) / life;
      if (du < 0 || du >= 1) continue;
      const d = 4 + dist * easeOutCubic(du);
      const x = CX + Math.cos(a) * d, y = CY + Math.sin(a) * d + 18 * t * t;
      if (du > 0.8 && hash2(k, fr, 13) < 0.3) continue;
      const lv = du < 0.3 ? 6 : (du < 0.65 ? 5 : 4);
      surf.put(x, y, lv, Math.cos(a), Math.sin(a));
      if (du < 0.6) { surf.put(x + 1, y, lv - 1); surf.put(x, y + 1, lv - 1); surf.put(x + 1, y + 1, lv - 2); }
    }

    // @section draw:afterglow | 余光（0.18s 后中心留一颗缩小的菱形亮点和两颗闪烁星点）
    if (t >= 0.18) {
      const g = 1 - (t - 0.18) / 0.3;
      const r = Math.max(1, Math.round(2.5 * g));
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        const m = Math.abs(dx) + Math.abs(dy);
        if (m <= r) surf.put(CX + dx, CY + dy, m === 0 ? 6 : (m < r ? 5 : 4));
      }
      for (const [ox, oy, ph] of [[9, -7, 0], [-6, 8, 1]]) {
        if ((fr + ph) % 2) continue;
        surf.glint(CX + ox, CY + oy, 2, 2);
      }
    }
    const impact = t < 0.1 ? 1 - t / 0.1 : 0;
    return { impact, energy: clamp(1 - t / 0.46), headX: CX, headY: CY, width: 14, maxWidth: 36, erode: clamp(t / 0.46), length: 36, head: clamp(t / 0.08) };
  }
};

// 4. THUNDER SPARK — a bolt strikes from above, then branching crackles flicker around the hit point
export const thunderSpark = {
  id: "thunder_spark",
  type: "body",
  archetype: "impact",
  name: "落雷电火花",
  description: "一道闪电从上方劈到命中点，随后分叉电弧每两帧换一次形状、越来越短，最后剩几粒电火星",
  durationSec: 0.5,
  defaultPalette: "azure",
  audio: { material: "arc" },
  draw(surf, t) {
    const CX = surf.w * 0.5, CY = surf.h * 0.5;
    if (t >= 0.48) return empty(CX, CY);
    const fr = Math.floor(t * 24 + 1e-6);
    const rng = mulberry32(9100 + Math.floor(fr / 2) * 131);

    // @section draw:strike | 天降落雷（0-0.12s，前两帧白芯、之后只剩青色）
    if (t < 0.125) {
      const hot = t < 0.085;
      const pts = bolt(surf, CX + 6, CY - 38, CX, CY, 7, 4.5, rng, hot ? 6 : 4, hot ? 4 : 3);
      const [fx, fy] = pts[2];
      bolt(surf, fx, fy, fx - 8, fy + 5, 3, 2.5, rng, 4, 0);
      surf.addLight(CX + 3, CY - 17, 10, 0.5);
    }

    // @section draw:flash | 命中闪光（0-0.12s，小白芯 + 青色外圈）
    if (t < 0.12) {
      const r = lerp(5, 2, t / 0.12);
      surf.disk(CX, CY, r + 1.5, 4);
      surf.disk(CX, CY, r, t < 0.085 ? 6 : 5);
      surf.addLight(CX, CY, 12, 0.8);
    }

    // @section draw:crackles | 放射分叉电弧（青色主干、蓝色外沿，数量和长度逐段减少，0-0.44s）
    const cnt = t < 0.12 ? 5 : (t < 0.25 ? 4 : (t < 0.38 ? 3 : 2));
    const L = lerp(20, 7, clamp(t / 0.46));
    const base = rng() * TAU;
    for (let k = 0; k < cnt; k++) {
      const a = base + (k / cnt) * TAU + (rng() - 0.5) * 0.7;
      const r0 = t < 0.12 ? 3 : 2 + rng() * 6;
      const l = L * (0.7 + rng() * 0.5);
      const x0 = CX + Math.cos(a) * r0, y0 = CY + Math.sin(a) * r0;
      const pts = bolt(surf, x0, y0, x0 + Math.cos(a) * l, y0 + Math.sin(a) * l, 4, 3.2, rng, 4, t < 0.2 ? 3 : 0);
      surf.put(pts[1][0], pts[1][1], 5);
      if (rng() < 0.6) {
        const [bx, by] = pts[2], fa = a + (rng() < 0.5 ? -0.8 : 0.8);
        bolt(surf, bx, by, bx + Math.cos(fa) * l * 0.45, by + Math.sin(fa) * l * 0.45, 2, 2, rng, 4, 0);
      }
    }

    // @section draw:embers | 电火星（向外溅射、闪烁，最后几帧还剩几粒）
    const er = mulberry32(4471);
    for (let k = 0; k < 9; k++) {
      const a = er() * TAU, dist = 10 + er() * 14, life = 0.34 + er() * 0.12;
      const du = (t - 0.04) / life;
      if (du < 0 || du >= 1 || hash2(k, fr, 5) < du * 0.45) continue;
      const d = 5 + dist * easeOutCubic(du);
      surf.put(CX + Math.cos(a) * d, CY + Math.sin(a) * d + 10 * t * t, du < 0.4 ? 5 : 4, Math.cos(a), Math.sin(a));
    }
    surf.addDarkRim(5);
    const impact = t < 0.12 ? 1 - t / 0.12 : 0;
    return { impact, energy: clamp(1 - t / 0.42), headX: CX, headY: CY, width: 10, maxWidth: 44, erode: clamp(t / 0.45), length: 40, head: clamp(t / 0.08) };
  }
};

// 5. FLAME BURST — fireball hit: rolling flame lobes, then smoke rising and embers
export const flameBurst = {
  id: "flame_burst",
  type: "body",
  archetype: "impact",
  name: "火球爆燃",
  description: "火球命中：一团翻滚的火焰团先炸开（前两帧最亮），再一边上浮一边冷却成烟、碎成火星",
  durationSec: 0.5,
  defaultPalette: "crimson",
  audio: { material: "flame" },
  draw(surf, t) {
    const CX = surf.w * 0.5, CY = surf.h * 0.5;
    if (t >= 0.48) return empty(CX, CY);
    const u = t / 0.48;
    const fr = Math.floor(t * 24 + 1e-6);

    // @section draw:lobes | 火焰团（翻滚焰团 + 向上舔的火舌；中心黄白、外圈橙红，越往后越上浮、越冷、越碎）
    const grow = easeOutCubic(clamp(u / 0.35));
    const shrink = smoothstep(0.45, 1, u);
    const lift = 8 * u * u;
    const ro = lerp(2, 6.5, grow), lr = lerp(4.5, 6, grow) * (1 - shrink * 0.5);
    const lobes = [[0, 0, 1.2]];
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * TAU + 0.4 + u * 0.8;
      lobes.push([Math.cos(a) * ro, Math.sin(a) * ro * 0.8 - (k % 2) * 2, 0.85 + (k % 3) * 0.1]);
    }
    const cool = smoothstep(0.1, 0.9, u);
    const Rb = ro + lr;
    const R = Math.ceil(Rb * 1.6 + 6);
    const cyl = CY - lift;
    for (let y = Math.floor(cyl - R - 4); y <= Math.ceil(cyl + R); y++) {
      for (let x = Math.floor(CX - R); x <= Math.ceil(CX + R); x++) {
        let f = 0;
        for (const [lx, ly, w] of lobes) {
          const d2 = (x - CX - lx) ** 2 + (y - cyl - ly) ** 2;
          f += (lr * lr / (d2 + 6)) * w;
        }
        // rising noise: licks stretch upward
        const n = fbm2(x * 0.24, (y + t * 40) * 0.16, 41, 3);
        const up = clamp((cyl - y) / (Rb + 1));
        const v = f * (0.55 + 0.9 * n) + up * (n - 0.45) * 0.9 - shrink * 1.1;
        if (v < 0.8) continue;
        const dr = Math.hypot(x - CX, (y - cyl) * 1.15) / Math.max(3, Rb);
        const heat = clamp(1.3 - dr * 0.7 + (n - 0.5) * 0.45 - cool * 0.55);
        const lv = heat > 0.8 ? 6 : (heat > 0.6 ? 5 : (heat > 0.42 ? 4 : (heat > 0.26 ? 3 : 2)));
        surf.put(x, y, lv); // no flow: a fire element then adds flames rising from the burst
      }
    }

    // @section draw:flash | 爆燃白芯（0-0.08s）
    if (t < 0.08) {
      surf.disk(CX, CY, lerp(5, 3, t / 0.08), 6);
      surf.addLight(CX, CY, 16, 0.95);
    } else {
      surf.addLight(CX, CY - lift, 12 * (1 - cool), 0.7 * (1 - cool));
    }

    // @section draw:embers | 火星（向四周再向上飘，闪烁熄灭）
    const er = mulberry32(2203);
    for (let k = 0; k < 9; k++) {
      const a = er() * TAU, dist = 9 + er() * 10, life = 0.55 + er() * 0.45;
      const du = u / life;
      if (du >= 1 || du < 0.08 || (du > 0.7 && hash2(k, fr, 3) < 0.45)) continue;
      const d = 5 + dist * easeOutCubic(du);
      surf.put(CX + Math.cos(a) * d, CY + Math.sin(a) * d * 0.8 - 12 * du * du, du < 0.5 ? 6 : 5);
    }
    surf.addDarkRim(3);
    const impact = t < 0.1 ? 1 - t / 0.1 : 0;
    return { impact, energy: clamp(1 - u), headX: CX, headY: CY - lift, width: 16, maxWidth: 32, erode: u, length: 32, head: clamp(t / 0.08) };
  }
};

// 6. GATHER CHARGE — streaks and rings are pulled into a core that grows, then releases
export const gatherCharge = {
  id: "gather_charge",
  type: "body",
  archetype: "detached",
  name: "聚能蓄力",
  description: "蓄力：一圈能量细线螺旋着被吸进中心、两道光环向内收紧，核心越聚越大，最后一闪释放",
  durationSec: 0.75,
  defaultPalette: "amethyst",
  audio: { material: "gravity" },
  draw(surf, t) {
    const CX = surf.w * 0.5, CY = surf.h * 0.5;
    if (t >= 0.73) return empty(CX, CY);
    const REL = 0.54;
    const rng = mulberry32(3301);

    // @section draw:inflow | 向心吸入的能量细线（两波，0-0.54s，越近越亮越快）
    for (let k = 0; k < 14; k++) {
      const a0 = (k / 14) * TAU + rng() * 0.35;
      const r0 = 19 + rng() * 6;
      const s0 = (k % 7) * 0.035 + (k >= 7 ? 0.2 : 0) + rng() * 0.03;
      const q = (t - s0) / 0.24;
      if (q <= 0 || q >= 1) continue;
      const r = 4 + (r0 - 4) * (1 - q * q);
      const a = a0 + 0.9 * q;
      const tl = lerp(6, 2.5, q);
      const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(a - 0.12), sb = Math.sin(a - 0.12);
      streak(surf, CX + cb * (r + tl), CY + sb * (r + tl), CX + ca * r, CY + sa * r, 3, q > 0.5 ? 6 : 5);
      if (k % 2 === 0) streak(surf, CX + cb * (r + tl) + sb, CY + sb * (r + tl) - cb, CX + ca * r + sa, CY + sa * r - ca, 2, 4);
    }

    // @section draw:rings | 两道向内收紧的虚线光环（0-0.28s、0.18-0.46s）
    for (const s0 of [0, 0.18]) {
      const q = (t - s0) / 0.28;
      if (q < 0 || q >= 1) continue;
      const R = lerp(22, 5, q * q);
      const segs = Math.ceil(R * 7);
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * TAU + s0 * 7 + q * 1.5;
        if (fbm2(Math.cos(a) * 2.2 + s0 * 5, Math.sin(a) * 2.2, 17) < 0.42) continue;
        surf.put(CX + Math.cos(a) * R, CY + Math.sin(a) * R, q > 0.6 ? 6 : 5, -Math.cos(a), -Math.sin(a));
        surf.put(CX + Math.cos(a) * (R - 1), CY + Math.sin(a) * (R - 1), q > 0.6 ? 5 : 3, -Math.cos(a), -Math.sin(a));
      }
    }

    // @section draw:core | 核心光团（越聚越大并轻微脉动，0-0.54s）
    if (t < REL) {
      const g = smoothstep(0, REL, t);
      const r = lerp(1.5, 6.5, g) + 0.5 * Math.sin(t * 46);
      surf.disk(CX, CY, r + 1.3, 4);
      surf.disk(CX, CY, r, 5);
      surf.disk(CX, CY, Math.max(0.8, r * 0.5), 6);
      surf.addLight(CX, CY, r * 2.4 + 3, 0.45 + 0.4 * g);
    }

    // @section draw:release | 释放：白闪 + 十字星芒 + 外扩细环 + 溅出星点（0.54-0.73s）
    const ru = (t - REL) / (0.73 - REL);
    if (ru >= 0) {
      if (ru < 0.45) {
        const g = 1 - ru / 0.45;
        surf.disk(CX, CY, 3 + 5 * g, 5);
        surf.disk(CX, CY, 2 + 4 * g, 6);
        surf.glint(CX, CY, Math.round(17 * g), Math.round(10 * g));
        surf.addLight(CX, CY, 14, 0.9 * g);
      }
      const R = lerp(6, 17, easeOutCubic(ru));
      const segs = Math.ceil(R * 7);
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * TAU;
        if (ru > 0.35 && fbm2(Math.cos(a) * 2.5, Math.sin(a) * 2.5 + ru * 3, 23) < (ru - 0.35) * 1.3) continue;
        surf.put(CX + Math.cos(a) * R, CY + Math.sin(a) * R, ru < 0.4 ? 6 : (ru < 0.7 ? 5 : 4), Math.cos(a), Math.sin(a));
      }
      // sparks thrown out by the release
      const sr = mulberry32(3307);
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * TAU + sr() * 0.5, d = lerp(5, 16 + sr() * 8, easeOutCubic(ru));
        if (ru > 0.7 && (k + Math.floor(t * 24)) % 2) continue;
        surf.put(CX + Math.cos(a) * d, CY + Math.sin(a) * d, ru < 0.5 ? 6 : 5, Math.cos(a), Math.sin(a));
      }
    }
    surf.addDarkRim(4);
    const impact = ru >= 0 && ru < 0.35 ? 1 - ru / 0.35 : 0;
    return { impact, energy: clamp(t < REL ? 0.3 + t : 1 - ru), headX: CX, headY: CY, width: 10, maxWidth: 44, erode: clamp(ru), length: 40, head: clamp(t / REL) };
  }
};

export const PP_BODIES = [slashSparks, dashStreaks, impactStar, thunderSpark, flameBurst, gatherCharge];
