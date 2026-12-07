/**
 * Made-up long bodies whose line is known: snakes, worms, caterpillars, eels, centipedes, 8 to 130 pixels high. Lying, wavy, front raised, cobra
 * with a hood, coiled up with the head on top, arched, standing out of the ground; with and without outline, flat and shaded, patterned, with
 * belly, legs, spikes, horns, tongue, open mouth; clean drawings and messy ones (drawn big and soft, then made small: what an image model gives).
 *
 *   snakeFigure(seed, want) → { f: frame, part: what every pixel is (K below), u: how far along the body it is (0 = neck … 1 = tail end), what }
 *                             `want` fixes any of the choices: { W: 9, shape: "cobra", line: 0, pattern: "bands", messy: 0, … }
 *                             want.fresh: shapes, patterns and heads that nobody looked at while the cut was tuned
 *   snakeScore(figure, labels) → { all: share of the pixels with an accepted part, parts, why }
 */
import { snake } from "../../shared/bodies/snake.js";

/** what a pixel is: band = the body (its place is u), pile = where the body lies on itself and can't be followed */
export const K = { none: 0, band: 1, pile: 2, head: 3, jaw: 4, tongue: 5, eyes: 6 };
const rng = seed => { seed = (seed * 2654435761 + 98765) >>> 0; return () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const hsv = (h, s, v) => { h = ((h % 360) + 360) % 360; s = clamp(s, 0, 1); v = clamp(v, 0, 1); const f = n => { const k = (n + h / 60) % 6; return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)))); }; return [f(5), f(3), f(1)]; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mix = (a, b, k) => a + (b - a) * k, ease = k => { k = clamp(k, 0, 1); return k * k * (3 - 2 * k); };
const oval = (cx, cy, rx, ry = rx) => (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
const bar = (ax, ay, bx, by, r) => (x, y) => { const vx = bx - ax, vy = by - ay, k = clamp(((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy || 1), 0, 1); return Math.hypot(x - ax - k * vx, y - ay - k * vy) <= r; };
const poly = (...p) => (x, y) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };

// ─── the line of the body ──────────────────────────────────────────────────────
// in band widths; from the tail to the neck; dir(s) = which way it goes there (degrees, 0 = right, −90 = up)

const STEP = 0.04;
function drawn(len, dir, x = 0, y = 0) {
  const p = [{ x, y }];
  for (let s = STEP / 2; s < len; s += STEP) { const a = dir(s) * Math.PI / 180; x += STEP * Math.cos(a); y += STEP * Math.sin(a); p.push({ x, y }); }
  return p;
}
/** [[at, direction], …] → a direction that goes smoothly from one to the next */
const keyed = list => s => { let i = 0; while (i < list.length - 2 && s > list[i + 1][0]) i++; const [a, u] = list[i], [b, v] = list[i + 1]; return mix(u, v, ease((s - a) / (b - a))); };

const SHAPES = {
  flat: (U, o) => { const len = o.len = U(6, 15), a = U(0, 14), l = U(5, 9), q = U(0, 6); return { pts: drawn(len, s => a * Math.cos(2 * Math.PI * (s + q) / l)) }; },
  wavy: (U, o) => { const len = o.len = U(9, 19), a = U(32, 62), l = U(5.2, 8.5), q = U(0, 6); return { pts: drawn(len, s => a * Math.cos(2 * Math.PI * (s + q) / l) * ease((len - s) / 1.5 + 0.25)) }; },
  raised: (U, o) => {
    const low = U(3.5, 10), a = U(0, 40), l = U(5, 8), q = U(0, 6), up = -U(70, 118), neck = U(2.2, 5), end = U(-15, 25), t1 = U(1.8, 3), t2 = U(1.8, 3);
    const k = keyed([[low, 0], [low + t1, up], [low + t1 + neck * 0.4, up + U(-8, 16)], [low + t1 + neck * 0.4 + t2, end]]), len = o.len = low + t1 + neck * 0.4 + t2;
    return { pts: drawn(len, s => (s < low ? a * Math.cos(2 * Math.PI * (s + q) / l) * ease((low - s) / 2) : k(s))) };
  },
  cobra: (U, o) => {
    const low = U(3, 8), a = U(0, 30), l = U(5, 8), q = U(0, 6), up = -U(78, 104), neck = U(3.4, 5.5), t1 = U(1.4, 2.4), len = o.len = low + t1 + neck + 0.9;
    const k = keyed([[low, 0], [low + t1, up], [low + t1 + neck, up + U(-6, 10)], [len, -U(10, 50)]]);
    return { pts: drawn(len, s => (s < low ? a * Math.cos(2 * Math.PI * (s + q) / l) * ease((low - s) / 2) : k(s))), hood: { at: len - U(1.9, 2.5), long: U(1.5, 2.2), wide: U(1.6, 2.3) } };
  },
  coil: (U, o) => {
    // a spring standing on the ground: wide rings, narrower towards the top, seen a bit from above
    const turns = U(1.4, 3.1), A = U(2, 3.3), flat = U(0.1, 0.24), rise = U(0.62, 0.85), pts = [], z = [], last = U(0.55, 0.8), from = U(-0.1, 0.25), side = U(0, 1) < 0.3 ? -1 : 1;
    for (let t = from; t <= turns; t += 0.006) { const f = 2 * Math.PI * t, r = A * mix(1, last, t / turns); pts.push({ x: -side * r * Math.cos(f), y: r * flat * Math.sin(f) - rise * t }); z.push(2 * Math.floor(t) + (Math.sin(f) > 0 ? 1 : 0)); }
    const pile = pts.length, e = pts.at(-1), b = pts.at(-6), d0 = Math.atan2(e.y - b.y, e.x - b.x) * 180 / Math.PI, up = -U(70, 110), neck = o.neck = U(0, 4.5), end = U(-15, 20), turn = ((up - d0 + 540) % 360) - 180;
    const k = keyed([[0, d0], [1, d0 + turn], [1 + neck * 0.5, d0 + turn], [1 + neck * 0.5 + 1.9, d0 + turn + end - up]]);
    for (const p of drawn(1 + neck * 0.5 + 1.9, k, e.x, e.y).slice(1)) { pts.push(p); z.push(99); }
    // the end of the tail lies beside it
    const tail = U(0, 1) < 0.6 ? U(1.2, 3) : 0;
    if (tail) { const p0 = pts[0], t = drawn(tail, s => (side > 0 ? 180 : 0) + 14 * Math.sin(3 * s), p0.x, p0.y + 0.0).slice(1).reverse(); pts.unshift(...t); z.unshift(...t.map(() => 0)); return { pts, z, pile: [t.length, pile + t.length] }; }
    return { pts, z, pile: [0, pile] };
  },
  hook: (U, o) => { const low = U(2.5, 7), t1 = U(3, 4.2), neck = U(0.3, 2.4), t2 = U(1.6, 2.8), len = o.len = low + t1 + neck + t2, a = U(0, 18), k = keyed([[low, 180], [low + t1, U(255, 290)], [low + t1 + neck, 270], [len, U(345, 380)]]); return { pts: drawn(len, s => (s < low ? 180 + a * Math.sin(1.1 * s) * ease((low - s) / 2) : k(s))) }; },
  stout: (U, o) => { const low = U(1, 3.2), up = -U(60, 115), neck = U(0.4, 1.8), end = U(-15, 25), t1 = U(1.2, 1.9), t2 = U(1.1, 1.8), len = o.len = low + t1 + neck + t2; return { pts: drawn(len, keyed([[low, U(-8, 8)], [low + t1, up], [low + t1 + neck, up + U(-8, 8)], [len, end]])), big: U(1.2, 2) }; },
  arch: (U, o) => { const a = U(45, 88), foot = U(0.6, 1.8), bow = U(1.6, 3), k = keyed([[0, 0], [foot, 0], [foot + bow / 2, -a], [foot + bow, -a * 0.9], [foot + 2.2 * bow, a * 0.9], [foot + 2.7 * bow, a], [foot + 3.2 * bow, 0], [2 * foot + 3.2 * bow, 0]]); return { pts: drawn(o.len = 2 * foot + 3.2 * bow, k) }; },
  fat: (U, o) => { const len = o.len = U(3, 6), a = U(-6, 10); return { pts: drawn(len, s => a * Math.cos(1.6 * s)), blunt: true }; },
  stand: (U, o) => { const len = o.len = U(3.2, 7.5), a = U(0, 26), l = U(4, 7), q = U(0, 6), end = U(-40, 30), t = U(1.6, 2.8); const w = s => -90 + a * Math.sin(2 * Math.PI * (s + q) / l); return { pts: drawn(len, s => mix(w(s), end, ease((s - len + t) / t))), cutOff: U(0.5, 0.8) }; }
};
/** only for the last test */
const FRESH = {
  upright: (U, o) => { const a = U(40, 70), l = U(5, 7.5), low = U(1.5, 2.5), len = o.len = low + l * U(0.9, 1.3); return { pts: drawn(len, s => (s < low ? mix(0, -90, ease(s / low)) : mix(-90 + a * Math.sin(2 * Math.PI * (s - low) / l), 5, ease((s - len + 1.6) / 1.6)))) }; },
  hills: (U, o) => { const a = U(50, 74), l = U(6, 8), len = o.len = l * 2.2; return { pts: drawn(len, s => -a * Math.sin(2 * Math.PI * s / l)) }; },
  ring: (U, o) => { const a = U(3, 5), t = U(8, 11), b = U(2.5, 4); return { pts: drawn(o.len = a + t + b, s => (s < a ? 0 : s < a + t ? -360 * (s - a) / t : -360)), pile: [Math.round(a / STEP), Math.round((a + t) / STEP)] }; },
  tailup: (U, o) => { const len = o.len = U(10, 15), k = keyed([[0, 70], [2.4, 95], [4, 0], [len - 4.2, 0], [len - 2.6, -80], [len - 2, -70], [len, 0]]); return { pts: drawn(len, k) }; },
  bowed: (U, o) => { const low = U(4, 7), len = o.len = low + 7.4, k = keyed([[low, 0], [low + 1.8, -100], [low + 3.4, -85], [low + 5.2, 10], [low + 7.4, 62]]); return { pts: drawn(len, s => (s < low ? 0 : k(s))) }; }
};
/** and a second lot, after those had been looked at: a line nobody planned */
const RANDOM = {
  random: (U, o) => { const low = U(3, 9), up = U(0, 1) < 0.65 ? U(2.5, 7) : 0, head = U(1.5, 2.5), k = [[0, U(-25, 35)]]; for (let s = U(1.4, 2.6); s < low; s += U(1.4, 2.6)) k.push([s, U(-38, 38)]); if (up) { const a = low + 1.5; for (let s = a; s < low + up; s += U(1.3, 2.4)) k.push([s, -U(50, 125)]); } const len = o.len = low + up + head; k.push([len - 0.6, U(-25, 35)], [len, U(-25, 35)]); return { pts: drawn(len, keyed(k)) }; }
};

// ─── drawing ───────────────────────────────────────────────────────────────────

export function snakeFigure(seed, want = {}) {
  const r = rng(seed), U = (a, b) => a + (b - a) * r(), yes = p => r() < p, pick = (...l) => l[Math.floor(r() * l.length)], o = {}, choose = (k, v) => (o[k] = k in want ? want[k] : v);
  // ── what kind of animal ──
  const shape = choose("shape", want.fresh === 2 ? "random" : want.fresh ? pick(...Object.keys(FRESH)) : pick("flat", "wavy", "wavy", "raised", "raised", "raised", "cobra", "cobra", "stout", "hook", "coil", "coil", "coil", "arch", "fat", "stand")), G = (RANDOM[shape] || FRESH[shape] || SHAPES[shape])(U, o);
  const worm = G.blunt || shape === "arch" || (shape === "stand" && yes(0.6)), animal = choose("animal", worm ? pick("worm", "worm", "grub") : shape === "flat" ? pick("snake", "snake", "eel", "legs") : want.fresh ? pick("snake", "eel", "worm") : "snake");
  choose("line", yes(0.22) ? 0 : 1); choose("messy", yes(0.5) ? 1 : 0); choose("tones", pick(1, 2, 3, 4)); choose("belly", yes(0.55)); choose("pattern", animal === "worm" || animal === "grub" ? pick("rings", "rings", "none", "spots") : want.fresh ? pick("zigzag", "net", "half", "none") : pick("none", "none", "bands", "diamonds", "spots", "stripe", "rings"));
  choose("tail", animal === "worm" || animal === "grub" ? pick("blunt", "blunt", "short") : pick("long", "long", "short", want.fresh ? "club" : "long", animal === "snake" ? "rattle" : "long"));
  choose("head", animal === "worm" || animal === "grub" ? pick("none", "none", "ball", "maw") : want.fresh ? pick("beak", "spade", "open") : pick("oval", "oval", "wedge", "wedge", "open", "ball")); choose("tongue", animal === "snake" && yes(0.45) ? pick("fork", "line") : "none");
  choose("extra", pick("none", "none", "none", "spikes", "horns", "crest", want.fresh ? "collar" : "none")); choose("eye", yes(0.9)); choose("inkTint", yes(0.6)); choose("neckThin", U(0.62, 1)); choose("headBig", G.big || U(1.05, 1.6));
  // ── sizes ──
  const N = G.pts.length, raw = { x0: Math.min(...G.pts.map(p => p.x)) - 2, x1: Math.max(...G.pts.map(p => p.x)) + 3, y0: Math.min(...G.pts.map(p => p.y)) - 1.4, y1: Math.max(...G.pts.map(p => p.y)) + 1 };
  let W = choose("W", yes(0.7) ? U(5, 13) : U(12, 24)), high = (raw.y1 - raw.y0) * W;
  if (!("W" in want)) { if (high > 126) W = o.W = W * 126 / high; if ((raw.x1 - raw.x0) * W > 230) W = o.W = 230 * W / ((raw.x1 - raw.x0) * W); }
  if (want.H) W = o.W = want.H / (raw.y1 - raw.y0 - 0.7);
  const S = o.messy ? 4 : 1, q = W * S, pad = 3, w = Math.ceil((raw.x1 - raw.x0) * W) + 2 * pad, h = Math.ceil((raw.y1 - raw.y0 + 0.8) * W) + 2 * pad, ws = w * S, hs = h * S, X = x => (x - raw.x0) * q + pad * S, Y = y => (y - raw.y0 + 0.5) * q + pad * S;
  const c = G.pts.map(p => ({ x: X(p.x), y: Y(p.y) })), len = (N - 1) * STEP;
  // half the width along the line: t = 0 at the tail end … 1 at the neck
  const reach = { long: U(0.4, 0.75), short: U(0.15, 0.3), blunt: 0.02, rattle: U(0.25, 0.45), club: U(0.3, 0.45) }[o.tail], tip = { long: 0.12, short: 0.2, blunt: 0.75, rattle: 0.4, club: 0.45 }[o.tail];
  const radius = j => {
    const t = j / (N - 1), s = j * STEP;
    let v = t < reach ? mix(tip, 1, Math.sin(Math.PI / 2 * t / reach) ** 0.9) : 1;
    if (o.animal === "snake" || o.animal === "eel" || o.animal === "legs") v *= mix(o.neckThin, 1, ease((len - s) / Math.min(4, 0.4 * len)));
    if (G.cutOff) v = mix(1.05, 1, t) * mix(o.neckThin, 1, ease((len - s) / 2));
    if (G.hood) { const d = Math.abs(s - G.hood.at) / G.hood.long; if (d < 1) v = Math.max(v, mix(v, G.hood.wide, Math.cos(Math.PI / 2 * d) ** 1.2)); }
    if (o.tail === "club" && s < 1) v = Math.max(v, 0.95 * Math.sqrt(Math.max(0, 1 - (2 * s - 1) ** 2)));
    if (o.animal === "grub") v *= 0.9 + 0.16 * Math.abs(Math.sin(Math.PI * s / 1.05));
    return Math.max(0.5 * S, v * q / 2);
  };
  const rad = Array.from({ length: N }, (_, j) => radius(j)), dir = j => { const a = c[Math.max(0, j - 3)], b = c[Math.min(N - 1, j + 3)], l = Math.hypot(b.x - a.x, b.y - a.y) || 1; return [(b.x - a.x) / l, (b.y - a.y) / l]; };
  // ── colours ──
  const hue = choose("hue", yes(0.45) ? U(70, 150) : U(0, 360)), sat = choose("sat", yes(0.12) ? U(0, 0.15) : U(0.35, 0.85)), val = choose("val", yes(0.15) ? U(0.3, 0.45) : U(0.5, 0.88)), turn = pick(-16, 0, 16);
  const ramp = (h0, s0, v0) => ({ 1: [0], 2: [-0.8, 0.2], 3: [-1, 0, 1], 4: [-1.5, -0.6, 0.2, 1] }[o.tones].map(k => hsv(h0 + turn * k, s0 - 0.08 * k, v0 + 0.15 * k)));
  const skin = ramp(hue, sat, val), under = ramp(hue + U(-40, 40), sat * U(0.2, 0.6), Math.min(0.97, val + 0.28)), mark = ramp(hue + pick(-60, 0, 30, 180), clamp(sat + U(-0.2, 0.2), 0, 1), val > 0.55 ? val - U(0.25, 0.4) : val + U(0.25, 0.4)), ink = o.inkTint ? hsv(hue + turn, sat + 0.1, 0.14 + 0.1 * val) : [24, 20, 30], bite = o.line ? Math.max(1, want.ink || (W > 16 && yes(0.4) ? 2 : 1)) * S : 0;
  const n = ws * hs, col = new Float32Array(n * 3), part = new Uint8Array(n), along = new Float32Array(n).fill(-1), own = new Int32Array(n).fill(-1), far = new Float32Array(n);
  // ── the band: from the back to the front; a pixel belongs to the nearest place of the sheet in front ──
  const order = [...G.pts.keys()].sort((a, b) => (G.z ? G.z[a] - G.z[b] : 0) || a - b), sheet = Math.ceil(2.6 / STEP), floor = G.cutOff ? Math.max(...c.map(p => p.y)) - G.cutOff * q : Infinity;
  for (const j of order) {
    const { x: cx, y: cy } = c[j], R = rad[j];
    for (let y = Math.max(0, Math.floor(cy - R)); y <= Math.min(hs - 1, cy + R); y++) for (let x = Math.max(0, Math.floor(cx - R)); x <= Math.min(ws - 1, cx + R); x++) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy), i = y * ws + x;
      if (d > R || y + 0.5 > floor) continue;
      if (own[i] < 0 || Math.abs(own[i] - j) > sheet || d - R < far[i]) { own[i] = j; far[i] = d - R; }
    }
  }
  const spot = (a, b) => { let t = Math.imul((a * 73856093) ^ (b * 19349663), 2654435761) >>> 0; return (t ^ (t >>> 13)) % 1000 / 1000; }, period = U(1.1, 2.2);
  const toneAt = (rampOf, s) => rampOf[clamp(Math.floor((s + 1) / 2 * rampOf.length), 0, rampOf.length - 1)];
  const put = (i, v) => { col[i * 3] = v[0]; col[i * 3 + 1] = v[1]; col[i * 3 + 2] = v[2]; };
  const bellyFrom = U(0.2, 0.5), ringAt = U(0.7, 1.15);
  for (let i = 0; i < n; i++) {
    const j = own[i];
    if (j < 0) continue;
    const x = i % ws + 0.5 - c[j].x, y = ((i / ws) | 0) + 0.5 - c[j].y, [tx, ty] = dir(j), v = (tx * y - ty * x) / rad[j], s = j * STEP, light = clamp(-(0.35 * x + 0.85 * y) / rad[j] * 1.05, -1, 1);
    let from = skin;
    const p = (s % period) / period;
    if (o.pattern === "bands" && p < 0.42) from = mark;
    if (o.pattern === "diamonds" && Math.abs(v + 0.15) < 0.75 * (1 - Math.abs(2 * p - 1) * 1.25)) from = mark;
    if (o.pattern === "spots" && spot(Math.floor(s / 0.5), Math.floor((v + 2) / 0.6)) > 0.72) from = mark;
    if (o.pattern === "stripe" && Math.abs(v + 0.25) < 0.22) from = mark;
    if (o.pattern === "zigzag" && Math.abs(v + 0.1 - 0.5 * (Math.abs(4 * p - 2) - 1)) < 0.28) from = mark;
    if (o.pattern === "net" && (Math.abs(((s + v * 0.5) % 0.6) / 0.6 - 0.5) < 0.16 || Math.abs((((s - v * 0.5) % 0.6) + 0.6) % 0.6 / 0.6 - 0.5) < 0.16)) from = mark;
    if (o.pattern === "half" && v < -0.1) from = mark;
    if (o.belly && v > bellyFrom) from = under;
    let k = toneAt(from, light);
    if (o.pattern === "rings" && W > 5 && (s % ringAt) * q < 1.05 * S) k = from[0].map(a => a * 0.7);
    put(i, k); part[i] = G.pile && j >= G.pile[0] && j < G.pile[1] ? K.pile : K.band; along[i] = 1 - j / (N - 1);
  }
  // its outline: where the sheet ends
  if (bite) for (let i = 0; i < n; i++) if (own[i] >= 0) {
    const x = i % ws, y = (i / ws) | 0;
    let edge = y + bite >= floor && G.cutOff ? y + 1 + bite > floor : false;
    for (let b = -bite; b <= bite && !edge; b++) for (let a = -bite; a <= bite && !edge; a++) if (Math.abs(a) + Math.abs(b) <= bite) { const k = (y + b) * ws + x + a; if (x + a < 0 || x + a >= ws || y + b < 0 || y + b >= hs || own[k] < 0) edge = true; else if (Math.abs(own[k] - own[i]) > sheet) { const zi = G.z ? G.z[own[i]] : 0, zk = G.z ? G.z[own[k]] : 0; if (zi > zk || (zi === zk && own[i] > own[k])) edge = true; } }
    if (edge) put(i, ink);
  }
  /** something drawn over it (over: only where nothing is yet = behind it) */
  const thing = (id, colour, f, { line = bite, behind = false, u = null } = {}) => {
    const at = (x, y) => x >= 0 && y >= 0 && x < ws && y < hs && f(x + 0.5, y + 0.5) && y + 0.5 < floorAll;
    for (let y = 0; y < hs; y++) for (let x = 0; x < ws; x++) {
      const i = y * ws + x;
      if (!at(x, y) || (behind && part[i])) continue;
      let rim = false;
      for (let b = -line; b <= line && !rim; b++) for (let a = -line; a <= line && !rim; a++) if (Math.abs(a) + Math.abs(b) <= line && !at(x + a, y + b)) rim = true;
      put(i, rim && line ? ink : typeof colour === "function" ? colour(x + 0.5, y + 0.5) : colour); part[i] = id; along[i] = u === null ? -1 : u;
    }
  };
  let low = 0;
  for (let i = 0; i < n; i++) if (part[i]) low = Math.max(low, (i / ws) | 0);
  const floorAll = G.cutOff ? floor : Infinity;
  // ── legs, spikes, fins ──
  const step = s => Math.max(1, Math.round(s / STEP));
  if (o.animal === "grub" || o.animal === "legs") { const l = (o.animal === "legs" ? U(0.45, 0.9) : U(0.2, 0.35)) * q, t = (o.animal === "legs" ? 0.07 : 0.16) * q; for (let j = step(0.5); j < N; j += step(o.animal === "legs" ? 0.75 : 1.05)) { const lean = o.animal === "legs" ? U(-0.35, 0.35) * q : 0, [tx, ty] = dir(j), bx = c[j].x - ty * rad[j] * 0.8, by = c[j].y + tx * rad[j] * 0.8; thing(K.band, o.animal === "legs" ? mark[0] : skin[0], bar(bx, by, bx - ty * l + lean, by + tx * l, Math.max(0.55 * S, t)), { behind: true, line: 0, u: 1 - j / (N - 1) }); } }
  if (o.extra === "spikes") for (let j = step(1.2), e = U(0.2, 0.42) * q, g = step(U(0.8, 1.4)); j < N - step(0.4); j += g) { if (G.pile && j >= G.pile[0] && j < G.pile[1]) continue; const [tx, ty] = dir(j), a = rad[j], bx = c[j].x + ty * a * 0.9, by = c[j].y - tx * a * 0.9, k = 0.2 * q; thing(K.band, mark[0], poly([bx - tx * k, by - ty * k], [bx + ty * e - tx * k, by - tx * e - ty * k], [bx + tx * k, by + ty * k]), { behind: true, line: 0, u: 1 - j / (N - 1) }); }
  if (o.animal === "eel") for (let j = step(1), e = U(0.2, 0.4) * q; j < N - step(1.4); j += 2) { const [tx, ty] = dir(j), a = rad[j]; thing(K.band, mark[0], bar(c[j].x, c[j].y, c[j].x + ty * (a + e), c[j].y - tx * (a + e), 0.06 * q), { behind: true, line: 0, u: 1 - j / (N - 1) }); }
  if (o.tail === "rattle" && !G.pile) for (let k = 0; k < 3; k++) { const [tx, ty] = dir(0); thing(K.band, k % 2 ? under[0] : mark.at(-1), oval(c[0].x - tx * k * 0.3 * q, c[0].y - ty * k * 0.3 * q, 0.22 * q), { line: W > 9 ? bite : 0, u: 1 }); }
  // ── the head: f = forward, d = down in its own frame ──
  const e = c[N - 1], [dx, dy] = dir(N - 1), tilt = o.head === "none" || o.head === "maw" ? Math.atan2(dy, dx) : Math.atan2(dy, dx) * U(0.3, 1), cf = Math.cos(tilt), sf = Math.sin(tilt), local = f => (x, y) => { const a = x - e.x, b = y - e.y; return f(a * cf + b * sf, -a * sf + b * cf); };
  const nr = rad[N - 1], hr = o.head === "none" || o.head === "maw" ? nr : Math.max(nr * o.headBig, 1.6 * S), headShade = (x, y) => { const a = x - e.x - cf * hr * 0.8, b = y - e.y - sf * hr * 0.8, d = -a * sf + b * cf; return o.belly && d > 0.35 * hr ? toneAt(under, -0.2) : toneAt(o.pattern === "half" ? mark : skin, clamp(-(0.3 * a + 0.8 * b) / hr, -1, 1)); };
  const long = { oval: U(1.2, 1.5), wedge: U(1.4, 1.9), open: U(1.4, 1.8), ball: U(0.9, 1.1), none: 1, maw: 1, beak: 1.5, spade: 1.5 }[o.head], mid = hr * (long - 0.35);
  if (o.tongue !== "none") { const y0 = 0.25 * hr, x0 = mid + long * hr * 0.8, l = U(0.5, 0.9) * q, t = Math.max(0.5 * S, 0.06 * q), red = hsv(U(-15, 8), U(0.7, 0.95), U(0.65, 0.95)); thing(K.tongue, red, local(bar(x0 - 0.3 * q, y0, x0 + l, y0, t)), { line: 0 }); if (o.tongue === "fork") for (const k of [-1, 1]) thing(K.tongue, red, local(bar(x0 + l, y0, x0 + l + 0.22 * q, y0 + k * 0.2 * q, t)), { line: 0 }); }
  if (o.extra === "horns") thing(K.head, under.at(-1), local(poly([mid - 0.5 * hr, -0.6 * hr], [mid - 1.5 * hr, -1.6 * hr], [mid + 0.1 * hr, -0.7 * hr])), { line: W > 8 ? bite : 0 });
  if (o.extra === "crest") thing(K.head, mark.at(-1), local(poly([mid - 0.9 * hr, -0.5 * hr], [mid - 1.1 * hr, -1.5 * hr], [mid - 0.2 * hr, -1.1 * hr], [mid, -1.6 * hr], [mid + 0.4 * hr, -0.7 * hr])), { line: W > 8 ? bite : 0 });
  const skull = { oval: oval(mid, 0, long * hr, hr), ball: oval(mid, 0, long * hr, hr), none: oval(0, 0, nr * 1.15, nr * 0.98), maw: oval(0, 0, nr * 1.1, nr), wedge: poly([-0.3 * hr, -0.75 * hr], [0.5 * hr, -hr], [mid + 0.3 * hr, -0.85 * hr], [mid + long * hr, -0.1 * hr], [mid + long * hr, 0.4 * hr], [mid, 0.95 * hr], [-0.2 * hr, 0.75 * hr]), open: (x, y) => oval(mid, -0.15 * hr, long * hr, 0.85 * hr)(x, y) && !(x > mid - 0.1 * hr && y > 0.12 * hr), beak: (x, y) => oval(mid * 0.7, 0, hr, hr)(x, y) || poly([mid * 0.7, -0.7 * hr], [mid + 1.5 * hr, 0.35 * hr], [mid * 0.7, 0.7 * hr])(x, y), spade: poly([-0.1 * hr, 0], [0.2 * hr, -1.2 * hr], [mid + 0.4 * hr, -0.6 * hr], [mid + 1.4 * hr, 0.1 * hr], [mid + 0.4 * hr, 0.75 * hr], [0.2 * hr, 1.05 * hr]) }[o.head];
  if (o.head === "open") { thing(K.jaw, headShade, local(poly([mid - 0.9 * hr, 0.2 * hr], [mid + 0.1 * hr, 0.55 * hr], [mid + 0.8 * long * hr, 0.9 * hr], [mid + 0.75 * long * hr, 1.35 * hr], [mid - 0.2 * hr, 1.15 * hr], [mid - hr, 0.7 * hr]))); if (W > 8) thing(K.jaw, [170, 40, 60], local(poly([mid - 0.4 * hr, 0.3 * hr], [mid + 0.1 * hr, 0.6 * hr], [mid - 0.4 * hr, 0.8 * hr])), { line: 0 }); }
  thing(K.head, headShade, local(skull));
  // the neck runs into the head without a line between them
  if (o.head === "none" || yes(0.5)) { const on = local((x, y) => x < 0.35 * hr && x > -0.6 * hr && Math.abs(y) < nr - bite); for (let y = 0; y < hs; y++) for (let x = 0; x < ws; x++) { const i = y * ws + x; if (part[i] === K.head && on(x + 0.5, y + 0.5) && own[i] >= 0) put(i, headShade(x + 0.5, y + 0.5)); } }
  if (o.extra === "collar") { const j = N - step(0.5), [tx, ty] = dir(j), a = rad[j]; thing(K.band, [200, 60, 50], bar(c[j].x + ty * a * 0.9, c[j].y - tx * a * 0.9, c[j].x - ty * a * 0.9, c[j].y + tx * a * 0.9, Math.max(0.8 * S, 0.12 * q)), { line: 0, u: 1 - j / (N - 1) }); }
  if (o.head === "open" && W > 7) thing(K.head, [250, 250, 244], local(poly([mid + 0.6 * long * hr, 0.05 * hr], [mid + 0.75 * long * hr, 0.1 * hr], [mid + 0.68 * long * hr, 0.6 * hr])), { line: 0 });
  if (o.head === "maw") thing(K.head, [110, 24, 40], local(oval(0.55 * nr, 0, 0.35 * nr, 0.6 * nr)), { line: 0 });
  else if (o.eye) { const er = Math.max(0.6 * S, 0.2 * hr), ex = o.head === "none" ? 0.45 * nr : mid + 0.25 * hr, ey = -0.35 * hr, white = yes(0.5); if (white && W > 8) thing(K.eyes, hsv(pick(45, 55, 0), pick(0.1, 0.8), 0.95), local(oval(ex, ey, er * 1.5, er * 1.3)), { line: 0 }); thing(K.eyes, white || val > 0.4 ? [20, 16, 24] : [250, 220, 60], local(oval(ex + (white ? 0.3 * er : 0), ey, er * (white ? 0.8 : 1), er)), { line: 0 }); }

  // ── made small ──
  const rgba = new Uint8ClampedArray(w * h * 4), P = new Uint8Array(w * h), V = new Float32Array(w * h).fill(-1), noise = o.messy ? U(0, 10) : 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const cnt = new Map(), sum = [0, 0, 0]; let on = 0, us = 0, un = 0, best = null, bd = Infinity;
    for (let b = 0; b < S; b++) for (let a = 0; a < S; a++) { const i = (y * S + b) * ws + x * S + a; if (!part[i]) continue; on++; cnt.set(part[i], (cnt.get(part[i]) || 0) + 1); for (let k = 0; k < 3; k++) sum[k] += col[i * 3 + k]; if (along[i] >= 0) { us += along[i]; un++; } }
    if (on * 2 < S * S) continue;
    const m = y * w + x; P[m] = [...cnt].sort((a, b) => b[1] - a[1])[0][0];
    if (un) { // (the middle of two sheets is nowhere: take a real one)
      us /= un; for (let b = 0; b < S; b++) for (let a = 0; a < S; a++) { const v = along[(y * S + b) * ws + x * S + a]; if (v >= 0 && Math.abs(v - us) < bd) { bd = Math.abs(v - us); best = v; } } V[m] = best; }
    rgba.set([...sum.map(v => v / on + (noise ? (r() - 0.5) * noise : 0)), 255], m * 4);
  }
  if (o.messy) {
    // few colours, as the workbench makes them, with a ragged edge
    if (yes(0.7)) fewer(rgba, w * h, Math.round(U(8, 32)));
    const rag = U(0, 0.05); for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x, side = [i - 1, i + 1, i - w, i + w].filter(j => P[j]); if (r() < rag) { if (P[i] && side.length === 2 && W > 6) { P[i] = 0; rgba.fill(0, i * 4, i * 4 + 4); } else if (!P[i] && side.length >= 2 && !(G.cutOff && y * S >= floor)) { const j = side[0]; P[i] = P[j]; V[i] = V[j]; rgba.copyWithin(i * 4, j * 4, j * 4 + 4); } } }
  }
  // nothing loose, cropped
  const keep = biggest(P, w, h);
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let i = 0; i < w * h; i++) if (P[i] && keep[i]) { x0 = Math.min(x0, i % w); x1 = Math.max(x1, i % w); y0 = Math.min(y0, (i / w) | 0); y1 = Math.max(y1, (i / w) | 0); }
  const fw = x1 - x0 + 1, fh = y1 - y0 + 1, f = { w: fw, h: fh, rgba: new Uint8ClampedArray(fw * fh * 4) }, pt = new Uint8Array(fw * fh), u = new Float32Array(fw * fh).fill(-1);
  for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) { const i = (y + y0) * w + x + x0, j = y * fw + x; if (!P[i] || !keep[i]) continue; f.rgba.set(rgba.subarray(i * 4, i * 4 + 4), j * 4); pt[j] = P[i]; u[j] = V[i]; }
  if (G.cutOff) { let m = 0; for (const v of u) m = Math.max(m, v); if (m > 0) for (let i = 0; i < u.length; i++) u[i] = u[i] < 0 ? -1 : u[i] / m; }
  const line = c.map(p => ({ x: p.x / S - x0, y: p.y / S - y0 })).reverse();
  return { f, part: pt, u, what: o, len: len * W, W, line, pile: G.pile ? [1 - G.pile[1] / (N - 1), 1 - G.pile[0] / (N - 1)] : null };
}

/** the picture in about n colours (the ones that are there most, spread out) */
function fewer(rgba, n, count) {
  const c = new Map();
  for (let i = 0; i < n; i++) if (rgba[i * 4 + 3]) { const k = (rgba[i * 4] >> 3) << 10 | (rgba[i * 4 + 1] >> 3) << 5 | rgba[i * 4 + 2] >> 3; c.set(k, (c.get(k) || 0) + 1); }
  const all = [...c].map(([k, v]) => ({ c: [((k >> 10) & 31) * 8 + 4, ((k >> 5) & 31) * 8 + 4, (k & 31) * 8 + 4], v })), pal = [], d = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  while (pal.length < count && pal.length < all.length) { let best = null, bv = -1; for (const a of all) { const v = Math.sqrt(a.v) * Math.min(...pal.map(p => d(p, a.c)), 1e5); if (v > bv) { bv = v; best = a; } } if (bv <= 0) break; pal.push(best.c); }
  for (let i = 0; i < n; i++) if (rgba[i * 4 + 3]) { const a = [rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]]; let b = pal[0]; for (const p of pal) if (d(p, a) < d(b, a)) b = p; rgba.set(b, i * 4); }
}
function biggest(on, w, h) {
  const seen = new Int32Array(w * h), size = [0]; let k = 0;
  for (let s = 0; s < w * h; s++) if (on[s] && !seen[s]) { const st = [s]; seen[s] = ++k; let c = 0; while (st.length) { const i = st.pop(), x = i % w; c++; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const X = x + a, j = i + b * w + a; if (X >= 0 && X < w && j >= 0 && j < w * h && on[j] && !seen[j]) { seen[j] = k; st.push(j); } } } size.push(c); }
  const top = size.indexOf(Math.max(...size));
  return Uint8Array.from(seen, v => (v === top ? 1 : 0));
}

// ─── the score ─────────────────────────────────────────────────────────────────

/**
 * Where one segment ends and the next begins is nobody's business, but the segments have to come in the right order and be about equally long:
 * a pixel is right when its segment is the one that belongs there if the body is divided evenly, half a segment more or less.
 */
export function snakeScore(g, lab) {
  const { f, part, u, W, len, pile } = g, n = f.w * f.h, id = v => (v ? snake.parts[v - 1].id : ""), used = new Set(lab), names = snake.line.filter(p => used.has(snake.label[p])), at = new Map(names.map((p, i) => [p, i])), parts = {};
  let all = 0, right = 0;
  const body = at.get("body"), near = 0.75 * W / len;
  const place = (a, b, i, count, v) => { const l = (b - a) / count, s = a + i * l; return v >= s - 0.55 * l - 0.02 && v <= s + 1.55 * l + 0.02; };
  for (let i = 0; i < n; i++) {
    if (!part[i]) continue;
    const l = id(lab[i]), k = at.get(l), v = u[i];
    let ok = false;
    if (part[i] === K.head || part[i] === K.eyes) ok = l === "head" || l === "eyes" || (k === 0 && nearNeck(g, i, 1)) || (l === "jaw" && nearNeck(g, i, 99));
    else if (part[i] === K.jaw) ok = l === "jaw" || l === "head";
    else if (part[i] === K.tongue) ok = l === "tongue" || ((l === "head" || l === "jaw") && count(g, K.tongue) < 5);
    else if (part[i] === K.pile) ok = l === "body" || (k < body && v - pile[0] < near * 1.4) || (k > body && pile[1] - v < near * 1.4);
    else if (l === "head") ok = v < near;
    else if (k === undefined) ok = false;
    else if (pile) ok = v < pile[0] ? (l === "body" ? pile[0] - v < near * 1.4 : k < body && place(0, pile[0], k, body, v)) : l === "body" ? v - pile[1] < near * 1.4 : k > body && place(pile[1], 1, k - body - 1, names.length - body - 1, v);
    else ok = place(0, 1, k, names.length, v);
    all++; right += ok ? 1 : 0;
    const p = (parts[Object.keys(K).find(q => K[q] === part[i])] ||= [0, 0]); p[1]++; p[0] += ok ? 1 : 0;
  }
  return { all: right / all, parts, segments: names.length };
}
const count = (g, k) => { let c = 0; for (const v of g.part) if (v === k) c++; return c; };
const nearNeck = (g, i, far) => Math.hypot(i % g.f.w + 0.5 - g.line[0].x, ((i / g.f.w) | 0) + 0.5 - g.line[0].y) < far * g.W;
