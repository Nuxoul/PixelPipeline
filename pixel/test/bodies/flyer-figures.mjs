/**
 * Made-up things that fly, seen from the side or three quarters, looking right, whose parts are known: bats, birds, wasps, bees, flies, butterflies,
 * flying eyes, ghosts, jellyfish; wings raised, spread, swept back, beaten down or folded; 16 to 130 pixels high. Some are drawn pixel by pixel, some
 * the way an image model's picture arrives: painted big, made small, few colours, so with uneven outlines and in-between colours at the edges.
 * No real picture of one exists in the library: the net was trained on these (tools/seer) and the cut is tried on ones it has never seen.
 *
 *   flyerFigure(seed, want) → { f: frame, main: labels (shared/bodies/flyer.js parts), ok: accepted labels as bits, bones: { <joint>: { x, y } }, what }
 *                             `want` fixes any of the choices: { H: 24, sort: "bat", wings: "up", line: 0, … }
 *                             late: true → only the eight sorts in LATE. They were kept out of the training until the end: a net that had never seen them cut
 *                             them 92.4 % right (41 % of the pictures under 95 %), which is what to expect of a sort nobody thought of. Now it knows them.
 *   flyerScore(figure, labels) → { all: share of the pixels with an accepted part, parts: { <part>: [right, of] } }
 */
import { flyer } from "../../shared/bodies/flyer.js";

const L = Object.fromEntries(flyer.parts.map((p, i) => [p.id, i + 1])), bit = ids => ids.reduce((s, q) => s | (1 << L[q]), 0);
const rng = seed => { seed = (seed * 2654435761 + 12345) >>> 0; return () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const hsv = (h, s, v) => { h = ((h % 360) + 360) % 360; const f = n => { const k = (n + h / 60) % 6; return 255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))); }; return [f(5), f(3), f(1)]; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), DEG = Math.PI / 180, pt = (x, y) => ({ x, y }), mix = (a, b, t) => pt(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t), go = (p, l, a) => pt(p.x + l * Math.cos(a * DEG), p.y + l * Math.sin(a * DEG));

// ─── shapes: { f(x, y) → inside?, b: [x0, y0, x1, y1] } ─────────────────────────

const limb = (a, b, ra, rb = ra) => { const vx = b.x - a.x, vy = b.y - a.y, l = vx * vx + vy * vy || 1, r = Math.max(ra, rb); return { f: (x, y) => { const k = clamp(((x - a.x) * vx + (y - a.y) * vy) / l, 0, 1); return Math.hypot(x - a.x - k * vx, y - a.y - k * vy) <= ra + (rb - ra) * k; }, b: [Math.min(a.x, b.x) - r, Math.min(a.y, b.y) - r, Math.max(a.x, b.x) + r, Math.max(a.y, b.y) + r] }; };
const oval = (c, rx, ry = rx, t = 0) => { const s = Math.sin(t * DEG), q = Math.cos(t * DEG), r = Math.max(rx, ry); return { f: (x, y) => { const u = x - c.x, v = y - c.y; return ((u * q + v * s) / rx) ** 2 + ((v * q - u * s) / ry) ** 2 <= 1; }, b: [c.x - r, c.y - r, c.x + r, c.y + r] }; };
const poly = p => ({ f: (x, y) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i].y > y) !== (p[j].y > y) && x < (p[j].x - p[i].x) * (y - p[i].y) / (p[j].y - p[i].y) + p[i].x) c = !c; return c; }, b: [Math.min(...p.map(q => q.x)), Math.min(...p.map(q => q.y)), Math.max(...p.map(q => q.x)), Math.max(...p.map(q => q.y))] });
const any = (...s) => ({ f: (x, y) => s.some(q => q.f(x, y)), b: [0, 1, 2, 3].map(k => Math[k < 2 ? "min" : "max"](...s.map(q => q.b[k]))) });
const both = (a, g) => ({ f: (x, y) => a.f(x, y) && g(x, y), b: a.b }), less = (a, c) => ({ f: (x, y) => a.f(x, y) && !c.f(x, y), b: a.b });
const path = p => any(...p.slice(1).map((q, i) => limb(p[i], q, p[i].r, q.r)));
/** a smooth line through points */
const curve = (p, n = 6) => p.flatMap((b, i) => { const c = p[i + 1]; if (!c) return [b]; const a = p[i - 1] || b, d = p[i + 2] || c; return Array.from({ length: n }, (_, k) => { const t = k / n, q = v => 0.5 * (2 * b[v] + (c[v] - a[v]) * t + (2 * a[v] - 5 * b[v] + 4 * c[v] - d[v]) * t * t + (3 * b[v] - a[v] - 3 * c[v] + d[v]) * t ** 3); return pt(q("x"), q("y")); }); });

export const SORTS = ["bat", "bird", "bird", "ghost", "ghost", "eye", "wasp", "bee", "butterfly", "jelly"], LATE = ["owl", "heron", "moth", "dragonfly", "skull", "reaper", "squid", "imp"];
/** which wings there are to choose from */
const WINGS = { bat: ["up", "up", "spread", "spread", "back", "down", "folded"], bird: ["folded", "folded", "folded", "up", "up", "spread", "back", "down"], ghost: ["none"], eye: ["none", "none", "up", "spread"], wasp: ["up", "up", "back", "spread"], bee: ["up", "up", "back", "spread"], butterfly: ["up", "up", "spread", "back"], jelly: ["none"], owl: ["folded", "folded", "up", "spread", "back"], heron: ["folded", "up", "back", "down"], moth: ["up", "spread", "back"], dragonfly: ["up", "back", "spread"], skull: ["up", "spread", "back"], reaper: ["none"], squid: ["none"], imp: ["up", "spread", "back"] };

export function flyerFigure(seed, want = {}) {
  // twice only to see how big it gets, then in the right size
  let g = draw(seed, want, 40);
  g = draw(seed, want, 40 * g.what.H / Math.max(4, g.high));
  return draw(seed, want, g.b, g.box);
}

function draw(seed, want, b, real = null) {
  const r = rng(seed + (want.late ? 777000000 : 0)), U = (a, c) => a + (c - a) * r(), yes = p => r() < p, pick = (...l) => l[Math.floor(r() * l.length)], o = {}, choose = (k, v) => (o[k] = k in want ? want[k] : v);
  // ── what it is and how it is drawn ──
  choose("sort", pick(...(want.late ? LATE : yes(0.6) ? SORTS : LATE))); choose("wings", pick(...WINGS[o.sort]));
  const H = choose("H", Math.round(yes(0.8) ? U(18, 72) : U(72, 130)));
  choose("soft", yes(0.5)); choose("line", yes(0.16) ? 0 : H > 60 && yes(0.4) ? 2 : 1); choose("inner", pick(1, 1, 0.8, 0.5)); choose("tones", pick(1, 2, 3, 3, 4)); choose("grain", yes(0.5) ? U(0.01, 0.12) : 0); choose("colours", Math.round(U(8, 30)));
  choose("one", yes(0.35)); choose("tint", yes(0.5)); choose("wobble", yes(0.5) ? U(0.004, 0.016) : 0); choose("farSeen", yes(0.8)); choose("gloom", yes(0.25) ? U(0.2, 0.6) : 0); choose("extra", yes(0.22) ? pick("collar", "hat", "spikes", "plate", "load") : null); choose("strokes", yes(0.4)); choose("inkC", yes(0.12) ? pick("glow", "dye") : null); choose("shadow", yes(0.08)); choose("pattern", yes(0.45) ? pick("belly", "spots", "bands", "mask") : null);
  const S = o.soft ? 3 : 1, px = Math.max(1, 1 / b) /* never thinner than that */, thin = v => Math.max(v * b, 0.55), W = real ? Math.ceil(real[2] - real[0] + 12) * S : 0, h = real ? Math.ceil(real[3] - real[1] + 12) * S : 0, n = W * h, C = real ? pt(6 - real[0], 6 - real[1]) : pt(0, 0);
  // ── colours ──
  const h0 = U(0, 360), dull = yes(0.4), main = o.shadow ? hsv(h0, U(0, 0.3), U(0.02, 0.2)) : hsv(dull ? U(10, 50) : h0, dull ? U(0.05, 0.45) : U(0.3, 0.85), yes(0.2) ? U(0.16, 0.34) : U(0.4, 0.95)), other = () => (o.one && yes(0.8) ? main.map(v => v * U(0.75, 1.2)) : yes(0.5) ? hsv(h0 + U(-50, 50), U(0.2, 0.8), U(0.25, 0.95)) : hsv(U(0, 360), U(0, 0.8), U(0.2, 0.95)));
  const ink = o.inkC === "glow" ? hsv(U(160, 300), U(0.2, 0.6), U(0.85, 1)) : o.inkC === "dye" ? hsv(h0 + U(20, 60), U(0.7, 1), U(0.4, 0.9)) : o.tint ? main.map(v => v * 0.2) : [U(8, 34), U(4, 26), U(8, 40)], white = [246, 244, 238], black = [20, 16, 26], gold = hsv(U(30, 48), U(0.6, 0.9), U(0.75, 0.98)), pale = hsv(U(180, 260), U(0.04, 0.25), U(0.82, 0.98)), wingC = o.shadow || yes(0.35) ? main : yes(0.5) ? main.map(v => v * U(0.55, 0.85)) : other(), beltC = other(), dimFar = U(0.58, 1);
  // ── the canvas ──
  const live = Boolean(real), part = (v, id) => (!v || (v >>> L[id]) & 1 ? L[id] : 31 - Math.clz32(v & -v)), rgb = live ? new Float32Array(n * 3) : null, lab = live ? new Uint8Array(n) : null, ok = live ? new Uint32Array(n) : null, r2 = rng(seed + 5), noise = live ? Float32Array.from({ length: 4096 }, () => r2()) : null, bones = {}, box = [1e9, 1e9, -1e9, -1e9];
  const lw = o.line ? (S > 1 ? U(0.75, 1.45) * o.line : o.line) : 0, w1 = [U(0, 9), U(0, 9), U(5, 13) / b / 2, U(5, 13) / b / 2], light = { x: U(-0.6, 0.1), y: U(-1, -0.6) }, ps = U(0.07, 0.24), amp = o.wobble * 2.5 * b;
  /**
   * paint a shape. also: parts that are right too; line: false = no outline, soft: the outline between it and what is behind it may be missing;
   * split(x, y) → another part for some of it, deco(x, y, u, v) → colour factor or colour
   */
  const put = (id, color, s, { also = [], line = true, soft = false, dim = 1, flat = false, deco = null, bits = null, on: only = null } = {}) => {
    const x0 = s.b[0] - lw - 1, y0 = s.b[1] - lw - 1, x1 = s.b[2] + lw + 1, y1 = s.b[3] + lw + 1, draws = line && (!soft || r() < o.inner), ph = U(0, 9), by = o.tones;
    box[0] = Math.min(box[0], s.b[0]); box[1] = Math.min(box[1], s.b[1]); box[2] = Math.max(box[2], s.b[2]); box[3] = Math.max(box[3], s.b[3]);
    if (!live) return;
    const X0 = clamp(Math.floor(x0 * S), 0, W), Y0 = clamp(Math.floor(y0 * S), 0, h), X1 = clamp(Math.ceil(x1 * S), 0, W), Y1 = clamp(Math.ceil(y1 * S), 0, h), w2 = X1 - X0, on = new Uint8Array(Math.max(0, w2 * (Y1 - Y0))), B = bit([id, ...also]);
    for (let y = Y0; y < Y1; y++) for (let x = X0; x < X1; x++) { const fx = (x + 0.5) / S, fy = (y + 0.5) / S; if (s.f(fx + amp * Math.sin(fy * w1[2] + w1[0]), fy + amp * Math.sin(fx * w1[3] + w1[1])) && (!only || lab[y * W + x] === L[only])) on[(y - Y0) * w2 + x - X0] = 1; }
    const bw = Math.max(1, s.b[2] - s.b[0]), bh = Math.max(1, s.b[3] - s.b[1]), t = lw * S, reach = Math.ceil(t);
    if (draws && t) for (let y = Y0; y < Y1; y++) for (let x = X0; x < X1; x++) {
      if (!on[(y - Y0) * w2 + x - X0]) continue;
      const edge = (a, c) => a < X0 || c < Y0 || a >= X1 || c >= Y1 || !on[(c - Y0) * w2 + a - X0];
      if (!edge(x - 1, y) && !edge(x + 1, y) && !edge(x, y - 1) && !edge(x, y + 1)) continue;
      for (let d = -reach; d <= reach; d++) for (let e = -reach; e <= reach; e++) {
        if (S === 1 ? Math.abs(d) + Math.abs(e) > t : Math.hypot(d, e) > t) continue;
        const a = x + e, c = y + d;
        if (a < 0 || c < 0 || a >= W || c >= h || !edge(a, c) || (a >= X0 && c >= Y0 && a < X1 && c < Y1 && on[(c - Y0) * w2 + a - X0]) || (only && lab[c * W + a] !== L[only])) continue;
        const i = c * W + a, k = lab[i] && soft ? 0.35 : 0;
        for (let q = 0; q < 3; q++) rgb[i * 3 + q] = ink[q] * (1 - k) + color[q] * 0.4 * k;
        ok[i] = bits ? bits(a / S, c / S) : B; lab[i] = part(ok[i], id);
      }
    }
    for (let y = Y0; y < Y1; y++) for (let x = X0; x < X1; x++) {
      if (!on[(y - Y0) * w2 + x - X0]) continue;
      const i = y * W + x, u = ((x + 0.5) / S - s.b[0]) / bw, v = ((y + 0.5) / S - s.b[1]) / bh, gx = Math.floor(x / S), gy = Math.floor(y / S), z = noise[(gy * 61 + gx * 17) & 4095];
      let k = 0.5 - 0.62 * ((u - 0.5) * -light.x + (v - 0.5) * -light.y) * 1.1 - 0.25 * ((u - 0.5) ** 2 + (v - 0.5) ** 2) * 2, c = color, f = 1;
      if (!flat && by > 1) f = 1 + ps * 2 * ((clamp(Math.floor((k + (z - 0.5) * (S > 1 ? 0.1 : 0.04)) * by), 0, by - 1) + 0.5) / by - 0.55);
      if (z < o.grain) f *= 1 - ps;
      if (o.strokes && !flat && bw > 12 && bh > 12 && Math.sin((x * 0.9 + y * 2.1) / S / (0.05 * b + 1.2) + 3 * noise[(Math.floor(gx / 5) * 7 + Math.floor(gy / 5) * 31) & 4095]) > 0.82) f *= 1 - 1.4 * ps;
      if (o.gloom && !flat && 0.35 * u + v > 1.5 - o.gloom && z < 0.9) { for (let q = 0; q < 3; q++) rgb[i * 3 + q] = ink[q]; ok[i] = bits ? bits((x + 0.5) / S, (y + 0.5) / S) : B; lab[i] = part(ok[i], id); continue; }
      if (deco) { const q = deco((x + 0.5) / S, (y + 0.5) / S, u, v, ph); if (q) { if (typeof q === "number") f *= q; else c = q; } }
      for (let q = 0; q < 3; q++) rgb[i * 3 + q] = clamp(c[q] * f * dim, 0, 255);
      ok[i] = bits ? bits((x + 0.5) / S, (y + 0.5) / S) : B; lab[i] = part(ok[i], id);
    }
  };
  const dot = (id, c, p, rr, opts = {}) => put(id, c, oval(p, Math.max(S > 1 ? 0.6 : 0.5, rr)), { line: false, flat: true, ...opts });
  const bone = (id, p) => { bones[id] = pt(p.x, p.y); };

  // ─── a wing ───
  /**
   * k: { root, dir (degrees on the screen), len, wide, flip (1: what trails is on the left of a wing that points up), kind, side, dim }.
   * Its own directions: u from the root to the tip, v from the front edge to the trailing one, both 0 … 1
   */
  const wing = ({ root, dir, len, wide, flip = 1, kind, side, dim = 1, colour = wingC }) => {
    const id = `wing_${side}`, tip = `${id}_tip`, ux = Math.cos(dir * DEG), uy = Math.sin(dir * DEG), vx = flip * uy, vy = -flip * ux, at = (u, v) => pt(root.x + ux * u * len + vx * v * wide, root.y + uy * u * len + vy * v * wide), uOf = (x, y) => ((x - root.x) * ux + (y - root.y) * uy) / len, vOf = (x, y) => ((x - root.x) * vx + (y - root.y) * vy) / wide;
    const wrist = { bat: U(0.34, 0.5), feather: U(0.36, 0.5), folded: U(0.4, 0.5) }[kind] || 0.5, small = len < 15;
    // (where the bend is nobody can say exactly: the middle belongs to either half)
    const bits = (x, y) => { const u = uOf(x, y); return small || (u > wrist - 0.22 && u < wrist + 0.24) ? bit([id, tip]) : bit([u < wrist ? id : tip]); };
    const o2 = { bits, dim }, rib = v => Math.max(S > 1 ? 0.4 : 0.55, v * b);
    bone(id, root); bone(tip, at(wrist, { bat: -0.05, feather: 0.1 }[kind] ?? 0.25));
    if (kind === "bat") {
      const up = U(0.1, 0.42), fingers = pick(2, 3, 3, 4), w0 = at(wrist, -up), end = at(1, U(0, 0.35)), low = at(U(-0.04, 0.08), U(0.6, 1)), ends = [end, ...Array.from({ length: fingers - 1 }, (_, i) => { const t = (i + 1) / fingers; return at(1 - t * U(0.72, 0.88), 0.25 + 0.75 * Math.sin(t * 2.3) * U(0.8, 1)); }), low], deep = U(0.12, 0.34), p = [at(-0.02, 0), w0, end];
      ends.slice(1).forEach((q, i) => { const a = ends[i], m = mix(a, q, 0.5), c = mix(m, w0, deep); p.push(mix(a, c, 0.6), c, mix(q, c, 0.6), q); });
      const skin = colour, bone2 = yes(0.5) ? skin.map(v => v * 0.6) : yes(0.5) ? skin.map(v => Math.min(255, v * 1.35 + 12)) : main;
      put(id, skin, poly(p), o2);
      for (const q of ends.slice(0, -1)) if (len > 9) put(id, bone2, limb(w0, mix(w0, q, 0.94), rib(0.03), rib(0.018)), { ...o2, line: false, flat: true });
      put(id, yes(0.6) ? bone2 : skin, any(limb(at(0, 0.02), w0, rib(0.075), rib(0.05)), limb(w0, mix(w0, end, 0.8), rib(0.05), rib(0.025))), { ...o2, line: yes(0.4), soft: true });
      if (yes(0.4) && len > 14) put(id, white, limb(w0, go(w0, 0.16 * b, dir + flip * 60), rib(0.03), rib(0.01)), { ...o2, line: false, flat: true });
    } else if (kind === "feather") {
      const bow = U(0.12, 0.34), m = Math.round(U(4, 8)), round = yes(0.5), front = curve([at(-0.04, 0.05), at(0.12, -bow * 0.7), at(wrist, -bow), at(0.75, -bow * 0.5), at(1, 0.16)]), p = [...front], tipC = yes(0.5) ? colour.map(v => v * U(0.4, 0.75)) : yes(0.4) ? other() : colour, cov = U(0.3, 0.5), shade = yes(0.7);
      for (let i = 0; i < m; i++) { const t0 = i / m, t1 = (i + 1) / m, e = t => at(1 - t * 1.02, 0.18 + 0.72 * Math.sin(Math.min(1, t * 1.35) * 1.5708) * (1 - 0.18 * t)), a = e(t0), c = e(t1), mid = mix(a, c, 0.55), out = 0.14 * (1 - 0.5 * t0); p.push(a, pt(mid.x + vx * out * wide + ux * out * len * 0.35, mid.y + vy * out * wide + uy * out * len * 0.35), round ? mix(mix(a, c, 0.85), at(0.4, 0.2), 0.05) : mix(c, at(0.4, 0.2), 0.1)); }
      p.push(at(-0.03, 0.62));
      const fan = (x, y) => { const u = uOf(x, y), v = vOf(x, y), q = Math.atan2(v * wide + 0.3 * wide, (u + 0.12) * len) * m * 1.15 * (0.6 + 0.4 * len / Math.max(len, wide)); return q - Math.floor(q) < Math.min(0.4, 1.3 / (0.1 * len + 1)) && v > cov * 0.8; };
      put(id, colour, poly(p), { ...o2, deco: (x, y) => { const v = vOf(x, y), u = uOf(x, y); return shade && len > 12 && fan(x, y) ? 0.66 : v + 0.35 * u > cov + 0.35 ? tipC : 0; } });
      if (yes(0.5) && len > 12) put(id, yes(0.5) ? colour : main, poly([...curve([at(-0.03, 0.06), at(0.14, -bow * 0.65), at(wrist, -bow * 0.95), at(0.7, -0.05)]), at(0.5, cov * 0.8), at(0.2, cov), at(-0.02, cov)]), { ...o2, line: yes(0.5), soft: true });
    } else if (kind === "folded") {
      const p = [...curve([at(0.02, 0.1), at(0.1, -0.1), at(0.45, -0.16), at(1, 0.2)]), ...curve([at(1, 0.25), at(0.62, 0.72), at(0.3, 0.9), at(0.04, 0.6), at(0, 0.2)])], tipC = yes(0.6) ? colour.map(v => v * U(0.4, 0.8)) : colour, bars = yes(0.5) ? other() : null, rows = Math.round(U(2, 5));
      put(id, colour, poly(p), { ...o2, soft: true, deco: (x, y) => { const u = uOf(x, y), v = vOf(x, y), q = (v - 0.25 * u) * rows; if (bars && Math.abs(u - 0.42 - 0.2 * v) < 0.06) return bars; return u > 0.5 && len > 10 && q - Math.floor(q) < 0.3 ? 0.65 : u > 0.6 ? tipC : 0; } });
    } else if (kind === "glass" || kind === "glass2") {
      const c = yes(0.6) ? pale : colour, a = oval(at(0.55, 0.2), 0.5 * len, 0.5 * wide * U(0.6, 1), dir), vein = yes(0.6) && len > 12;
      if (kind === "glass2" || yes(0.5)) { const d = dir - flip * U(16, 38), q = go(root, 0.4 * len, d); put(id, c, any(oval(q, 0.36 * len, 0.3 * wide, d), limb(root, q, 0.06 * b)), { ...o2, dim: dim * 0.92 }); }
      put(id, c, any(a, limb(root, at(0.3, 0.1), 0.08 * b)), o2);
      if (vein) for (const v of [0.05, 0.35]) put(id, c.map(q => q * 0.72), limb(at(0.1, 0.1), at(0.9, v), rib(0.02)), { ...o2, line: false, flat: true });
    } else {   // a butterfly's: a big upper and a small lower one
      const big = [...curve([at(0, 0), at(0.35, -0.25), at(0.8, -0.32), at(1, -0.02), at(0.86, 0.42), at(0.5, 0.5), at(0, 0.18)])], low = [...curve([at(0.02, 0.15), at(0.5, 0.45), at(0.6, 0.85), at(0.36, 1.05), at(0.12, 0.85), at(-0.02, 0.35)])], edge = yes(0.7) ? black : colour.map(v => v * 0.5), spot = other(), spots = Array.from({ length: Math.round(U(0, 4)) }, () => [at(U(0.4, 0.8), U(-0.1, 0.35)), U(0.05, 0.13) * len]), rimW = U(0.1, 0.22) * len, mid = at(0.55, 0.06), mid2 = at(0.32, 0.62), in1 = poly(big.map(q => mix(q, mid, rimW / len * 1.6))), in2 = poly(low.map(q => mix(q, mid2, rimW / len * 2))), has = yes(0.7), paint = (inside, c) => ({ ...o2, deco: (x, y) => { for (const [q, e] of spots) if (Math.hypot(x - q.x, y - q.y) < e) return spot; return has && !inside.f(x, y) ? edge : c; } });
      put(id, colour, poly(low), paint(in2, yes(0.4) ? spot : 0)); put(id, colour, poly(big), paint(in1, 0));
    }
  };
  /**
   * both wings of it: where they are for the way it holds them. root: the near shoulder, far: the far one, t: how big (len, wide), up: what is up
   * (degrees the body is turned)
   */
  const wings = (kind, root, far, len, wide, then) => {
    if (o.wings === "none") return then();
    const a = { up: U(-128, -82), back: U(-178, -145), spread: U(-200, -145), down: U(100, 150), folded: U(160, 188) }[o.wings], folds = kind === "bat" && o.wings === "folded", k = { up: 1, back: 1, spread: 1, down: 1, folded: 1 }[o.wings], shown = o.wings === "folded" ? false : o.wings === "spread" ? true : o.farSeen;
    const near = { root, dir: folds ? U(88, 128) : a, len: len * k * (folds ? 0.8 : 1), wide: wide * (folds ? 0.55 : 1), kind: o.wings === "folded" && !folds ? "folded" : kind, flip: o.wings === "down" || folds ? -1 : 1, side: "front" };
    if (o.wings === "folded" && !folds) { near.len = len * U(0.62, 0.9); near.wide = wide * U(0.5, 0.8); }
    if (shown) {
      if (o.wings === "spread") wing({ ...near, root: far, dir: 180 - near.dir + U(-14, 14), flip: -near.flip, len: near.len * U(0.75, 1), side: "back", dim: yes(0.4) ? 1 : dimFar });
      else wing({ ...near, root: far, dir: near.dir + (o.wings === "down" ? -1 : 1) * U(6, 42), len: near.len * U(0.8, 1.02), side: "back", dim: dimFar });
    } else { bone("wing_back", far); bone("wing_back_tip", pt(far.x + 0.45 * near.len * Math.cos(near.dir * DEG), far.y + 0.45 * near.len * Math.sin(near.dir * DEG))); }
    then();
    if (o.wings === "spread" && yes(0.5)) return behind(near);
    wing(near);
  };
  /** the near wing behind the body: painted only where nothing is yet (a bat seen from the front) */
  const behind = near => {
    if (!live) return wing(near);
    const was = { rgb: rgb.slice(), lab: lab.slice(), ok: ok.slice() }, root = bones.body;
    wing(near);
    for (let i = 0; i < n; i++) if (was.lab[i] && was.lab[i] !== L.wing_back && was.lab[i] !== L.wing_back_tip && root) { lab[i] = was.lab[i]; ok[i] = was.ok[i]; rgb.set(was.rgb.subarray(i * 3, i * 3 + 3), i * 3); }
  };
  // ─── faces ───
  const faceOn = ({ id, c, rr, two, size = 1, y = 0 }) => {
    const e = Math.max(0.6, U(0.13, 0.26) * rr * size), style = pick("dot", "dot", "white", "glow", "slit"), glow = pick([250, 220, 60], [240, 60, 50], white, [120, 240, 220]), spots = two ? [pt(c.x - 0.05 * rr, c.y + y), pt(c.x + Math.max(2 * e + 1, 0.62 * rr), c.y + y)] : [pt(c.x + 0.4 * rr, c.y + y)];
    for (const q of spots) {
      if (style === "dot") dot("eyes", black, q, e);
      else if (style === "slit") put("eyes", glow, oval(q, e * 1.5, Math.max(0.55, e * 0.7), 20), { line: false, flat: true });
      else { dot("eyes", style === "glow" ? glow : white, q, e * 1.35); if (e > 1) dot("eyes", black, pt(q.x + e * 0.4, q.y), e * 0.6); }
      if (style === "dot" && e > 1.3) dot("eyes", white, pt(q.x - e * 0.3, q.y - e * 0.3), e * 0.3);
    }
    return { e, spots };
  };
  /** things it wears or carries. c, rx, ry, t: its body, head, hr, id: its head and which part that is */
  const extras = (c, rx, ry, t, head, hr, id, low) => {
    const k = pick(gold, beltC, [150, 152, 166]);
    if (o.extra === "collar" && id === "head") { const a = mix(c, head, 0.6), d = Math.atan2(head.y - c.y, head.x - c.x) / DEG; put("body", k, limb(go(a, 0.75 * hr, d + 90), go(a, 0.75 * hr, d - 90), thin(0.06)), { also: ["head"] }); }
    if (o.extra === "hat") { const a = go(head, 0.75 * hr, -95); put(id, k, yes(0.5) ? poly([pt(a.x - 0.75 * hr, a.y + 0.15 * hr), pt(a.x - 0.2 * hr, a.y - 1.1 * hr), pt(a.x + 0.7 * hr, a.y + 0.2 * hr)]) : both(oval(pt(a.x, a.y + 0.25 * hr), 0.85 * hr, 0.75 * hr), (x, y) => y < a.y + 0.2 * hr)); }
    if (o.extra === "spikes") for (const s of [-0.7, -0.35, 0, 0.35]) { const a = go(pt(c.x + s * rx * Math.cos(t * DEG), c.y + s * rx * Math.sin(t * DEG)), ry * 0.9, t - 90); put("body", k, poly([go(a, 0.08 * b, t), go(a, U(0.12, 0.24) * b, t - 100), go(a, 0.08 * b, t + 180)]), { soft: true }); }
    if (o.extra === "plate") put("body", k, oval(pt(c.x + 0.2 * rx, c.y), 0.55 * rx, 0.6 * ry, t), { soft: true, on: "body" });
    if (o.extra === "load" && low) { put("legs", k, oval(pt(low.x, low.y + 0.22 * b), 0.2 * b, 0.16 * b), {}); }
  };
  const bodyDeco = (c, rx, ry, t = 0) => {
    const p = o.pattern, k = U(2.5, 5);
    if (p === "belly") { const q = oval(pt(c.x + 0.25 * rx, c.y + 0.5 * ry), 0.8 * rx, 0.6 * ry, t), w = other(); return (x, y) => (q.f(x, y) ? w : 0); }
    if (p === "spots") { const s = Array.from({ length: 5 }, () => [c.x + U(-0.8, 0.8) * rx, c.y + U(-0.8, 0.8) * ry, U(0.08, 0.2) * rx]), w = other(); return (x, y) => (s.some(q => Math.hypot(x - q[0], y - q[1]) < q[2]) ? w : 0); }
    if (p === "bands") return (x, y) => (Math.floor(((x - c.x) * Math.cos(t * DEG) + (y - c.y) * Math.sin(t * DEG)) / rx * k + 9) % 2 ? 0.72 : 0);
    return null;
  };

  // ─── the sorts ───
  const draws = {
    bat() {
      const ball = choose("ball", yes(0.5)), tilt = ball ? 0 : U(-70, -20), rx = (ball ? U(0.5, 0.62) : U(0.46, 0.62)) * b, ry = ball ? rx * U(0.88, 1.1) : rx * U(0.55, 0.75), head = ball ? C : go(C, rx * U(0.75, 1) + 0.18 * b, tilt), hr = ball ? rx : U(0.28, 0.42) * b, id = ball ? "body" : "head", front = o.wings === "spread" || yes(0.5), earL = U(0.5, 1.2) * hr, snout = !front && yes(0.6);
      bone("body", C);
      if (!ball) bone("neck", mix(C, head, 0.62));
      wings("bat", pt(C.x - U(0, 0.3) * b, C.y - (ball ? 0.1 : 0.2) * b), pt(C.x + U(0.15, 0.35) * b, C.y - (ball ? 0.15 : 0.25) * b), U(1.1, 2.1) * b, U(0.8, 1.5) * b, () => {
        const tail = yes(0.3);
        if (tail) { const a = go(C, rx * 0.8, ball ? 130 : tilt + 180); bone("tail", a); put("tail", main, path(curve([a, go(a, 0.35 * b, 150), go(a, U(0.5, 0.9) * b, U(110, 190))], 4).map((q, i) => ({ ...q, r: Math.max(0.5, (0.07 - 0.004 * i) * b) })))); }
        if (yes(0.7)) { const q = go(C, 1, 90), y = C.y + (ball ? ry : rx * 0.5 + ry * 0.4), ll = U(0.12, 0.35) * b; bone("legs", pt(C.x + (ball ? 0 : -0.2 * b), y)); for (const s of front ? [-1, 1] : [-0.6, 0.5]) { const a = pt(C.x + (ball ? 0 : -0.2 * b) + s * 0.2 * b, y - 0.06 * b), e = go(a, ll, U(70, 120)); put("legs", yes(0.5) ? main : beltC, any(limb(a, e, thin(0.06)), limb(e, go(e, 0.12 * b, 30), thin(0.035)), limb(e, go(e, 0.12 * b, 150), thin(0.035))), { also: [], soft: true }); } }
        const ears = () => { for (const s of front ? [-1, 1] : [-0.75, 0.35]) { const a = go(head, hr * 0.75, -90 + s * 42), t = go(head, hr * 0.8 + earL, -90 + s * U(24, 42)); put(id, main, poly([go(a, 0.36 * hr, s * 42 + 180), t, go(a, 0.36 * hr, s * 42)]), {}); if (hr > 6) put(id, beltC, poly([go(a, 0.15 * hr, s * 42 + 180), mix(a, t, 0.75), go(a, 0.15 * hr, s * 42)]), { line: false, flat: true }); } };
        if (!ball) put("body", main, oval(C, rx, ry, tilt), { deco: bodyDeco(C, rx, ry, tilt) });
        ears();
        put(id, main, snout ? any(oval(head, hr, hr * 0.92), limb(head, go(head, hr * 1.25, 15), hr * 0.6, hr * 0.35)) : oval(head, ball ? rx : hr, ball ? ry : hr * 0.94), { soft: !ball, deco: ball ? bodyDeco(C, rx, ry) : null });
        const f = faceOn({ id, c: pt(head.x + (front ? -0.28 * hr : 0.05 * hr), head.y - 0.1 * hr), rr: hr, two: front || yes(0.4) });
        if (yes(0.6) && hr > 4) { const m = pt(head.x + (front ? 0.05 : 0.45) * hr, head.y + 0.42 * hr); put(id, [110, 20, 30], oval(m, 0.32 * hr, 0.14 * hr), { line: false, flat: true }); if (hr > 5) for (const s of [-1, 1]) put(id, white, poly([pt(m.x + s * 0.2 * hr - 0.07 * hr, m.y - 0.05 * hr), pt(m.x + s * 0.2 * hr + 0.07 * hr, m.y - 0.05 * hr), pt(m.x + s * 0.2 * hr, m.y + 0.2 * hr)]), { line: false, flat: true }); }
        extras(C, rx, ry, tilt, head, hr, id, null);
      });
    },
    bird(v = {}) {
      const stands = choose("stands", o.wings === "folded" || yes(0.35)), tilt = stands ? U(-50, -8) : U(-25, 12), rx = U(0.5, 0.72) * b, ry = rx * U(0.52, 0.85), hr = (v.head || U(0.24, 0.4)) * b, neck = (v.neck ?? (yes(0.3) ? U(0.2, 0.7) : U(-0.05, 0.12))) * b, sh = go(C, rx * 0.72, tilt), nd = v.neck ? U(-95, -55) : tilt + U(-45, -5), head = go(sh, neck + hr * 0.75, nd);
      const beak = v.beak || pick("cone", "cone", "hook", "long"), legC = yes(0.7) ? gold : main.map(q => q * 0.6), hip = go(pt(C.x - 0.04 * b, C.y), ry * 0.75, 95), tailL = U(0.35, 1.1) * b, tailAt = go(C, rx * 0.82, tilt + 180);
      bone("body", C); bone("neck", mix(sh, head, 0.4)); bone("tail", tailAt); bone("legs", hip);
      wings("feather", go(sh, 0.2 * b, 180 + tilt), pt(sh.x + 0.02 * b, sh.y - 0.05 * b), U(1.1, 2) * b, U(0.6, 1.1) * b, () => {
        // the tail: a few feathers
        const td = tilt + 180 + U(-22, 16), fan = pick(1, 2, 3, 3, 4), open = fan > 1 ? U(5, 16) : 0, tc = yes(0.5) ? wingC : main;
        put("tail", tc, any(...Array.from({ length: fan }, (_, i) => limb(tailAt, go(tailAt, tailL * (1 - 0.1 * Math.abs(i - fan / 2)), td + (i - (fan - 1) / 2) * open), 0.12 * b, U(0.06, 0.15) * b))), { deco: (x, y, u, w) => (Math.hypot(x - tailAt.x, y - tailAt.y) > 0.78 * tailL ? 0.6 : 0) });
        // legs: standing on them, dangling or drawn in
        const how = stands ? "stand" : pick("none", "tucked", "dangle", "claws"), ll = (v.legs || U(0.3, 0.6)) * b, lr = thin(U(0.025, 0.06)), leg = (a, f, dim) => { const kn = pt((a.x + f.x) / 2 - 0.05 * b, (a.y + f.y) / 2), toes = U(0.14, 0.24) * b; put("legs", legC, any(limb(a, kn, lr), limb(kn, f, lr), limb(f, pt(f.x + toes, f.y + (stands ? 0 : 0.05 * b)), lr * 0.9), limb(f, pt(f.x - toes * 0.6, f.y), lr * 0.9)), { dim, line: o.line && (b > 16 || yes(0.5)) }); };
        if (how === "stand" || how === "dangle") { const f = how === "dangle" ? U(-0.3, 0) * b : 0, feather = yes(0.4); for (const [s, dim] of [[0.14, dimFar], [-0.1, 1]]) { const a = pt(hip.x + s * b, hip.y - 0.02 * b); leg(a, pt(a.x + f + U(-0.05, 0.05) * b, hip.y + ll), dim); if (feather) put("body", main, limb(pt(a.x, a.y - 0.05 * b), pt(a.x, a.y + 0.3 * ll), 0.13 * b, 0.07 * b), { also: ["legs"], dim, soft: true }); } }
        if (how === "tucked") put("legs", legC, limb(pt(hip.x - 0.1 * b, hip.y), pt(hip.x - 0.45 * b, hip.y - 0.02 * b), lr * 1.3, lr), {});
        if (how === "claws") for (const s of [0.2, 0]) { const a = pt(hip.x + s * b, hip.y), e = go(a, 0.3 * b, U(30, 70)); put("legs", legC, any(limb(a, e, lr * 1.5), ...[0, 45, 90].map(q => limb(e, go(e, 0.16 * b, q), lr))), {}); }
        // neck, beak, head, body
        const hc = yes(0.3) ? other() : main, along = path(curve([sh, go(sh, neck * 0.5 + 0.02 * b, nd - (v.neck ? 25 : 0)), head], 5).map((q, i, l) => ({ ...q, r: ry * 0.6 + (hr * 0.75 - ry * 0.6) * i / (l.length - 1) })));
        const bl = { cone: U(0.5, 0.9), hook: U(0.6, 0.9), long: U(1.4, 2.6) }[beak] * hr, bc = yes(0.75) ? gold : black, ba = pt(head.x + hr * 0.7, head.y + 0.08 * hr), bt = U(0.2, 0.42) * hr;
        const beakAt = () => put("head", bc, beak === "hook" ? any(limb(ba, pt(ba.x + bl * 0.6, ba.y), bt, bt * 0.8), limb(pt(ba.x + bl * 0.6, ba.y), pt(ba.x + bl * 0.75, ba.y + bt * 1.5), bt * 0.7, bt * 0.2)) : limb(ba, pt(ba.x + bl, ba.y + (beak === "long" ? 0.1 * bl : 0.05 * bl)), bt, Math.max(0.3, bt * 0.15)), {});
        if (v.neck || neck > 0.15 * b) put("head", hc, along, { also: neck > 0.15 * b ? [] : ["body"] });
        const bodyF = () => put("body", main, v.neck || neck > 0.15 * b ? oval(C, rx, ry, tilt) : any(oval(C, rx, ry, tilt), limb(mix(C, sh, 0.6), mix(sh, head, 0.45), ry * 0.72, hr * 0.8)), { deco: bodyDeco(C, rx, ry, tilt), soft: true });
        const crest = yes(0.3) ? pick("tuft", "comb") : null, headF = () => { if (crest) { const a = go(head, hr * 0.8, -110); put("head", crest === "comb" ? [210, 50, 40] : yes(0.5) ? hc : other(), any(limb(a, go(a, U(0.4, 1) * hr, -135), 0.22 * hr, 0.1 * hr), limb(a, go(a, U(0.4, 0.9) * hr, -165), 0.22 * hr, 0.1 * hr)), {}); } beakAt(); put("head", hc, oval(head, hr, hr * U(0.88, 1)), { soft: true, deco: o.pattern === "mask" ? (x, y, u, w) => (u > 0.55 && w < 0.7 ? beltC : 0) : null }); };
        if (yes(0.5)) { headF(); bodyF(); } else { bodyF(); headF(); }
        faceOn({ id: "head", c: pt(head.x, head.y - 0.12 * hr), rr: hr, two: false, size: 1.1 });
        extras(C, rx, ry, tilt, head, hr, "head", how === "dangle" || how === "claws" ? pt(hip.x, hip.y + (how === "dangle" ? ll : 0.3 * b)) : null);
      });
    },
    ghost(v = {}) {
      const R = U(0.48, 0.62) * b, wide = U(0.9, 1.3), tall = (v.tall || U(1.3, 2.3)) * b, style = v.style || choose("hem", pick("waves", "waves", "tail", "wisp", "wisp", "rags", "egg", "egg")), top = pt(C.x, C.y - 0.5 * b), end = pt(top.x - (style === "tail" ? U(-0.1, 0.9) : U(-0.05, 0.3)) * b, top.y + tall), cut = { tail: U(0.4, 0.5), wisp: U(0.36, 0.46), egg: U(0.62, 0.7) }[style] || U(0.48, 0.6), curl = U(-0.5, 0.5) * b, gc = v.colour || (yes(0.5) ? pale : main);
      const mid = t => { const q = mix(top, end, t); return pt(q.x + curl * Math.sin(t * 3.1416) * 0.6 * t, q.y); }, half = t => R * wide * (style === "tail" ? Math.max(0, 1 - t ** 1.5) * (1 - 0.1 * t) + 0.02 : 0.9 + 0.25 * t), m = pick(3, 4, 5), depth = U(0.08, 0.2) * tall, split = top.y + cut * tall, p = [];
      const N = 14; for (let i = 0; i <= N; i++) { const q = mid(i / N); p.push(pt(q.x + half(i / N), q.y)); }
      if (style !== "tail") { const e = mid(1), w = half(1); for (let i = 1; i < 2 * m; i++) p.push(pt(e.x + w - i * w / m, e.y + (i % 2 ? (style === "rags" ? depth * U(0.1, 0.9) : -depth) : depth * (style === "rags" ? U(-0.9, 0.4) : 0)))); }
      for (let i = N; i >= 0; i--) { const q = mid(i / N); p.push(pt(q.x - half(i / N), q.y)); }
      const at = mid(cut), band = 0.16 * tall, hook = style === "egg" ? [pt(top.x + (yes(0.5) ? 1 : -1) * 0.45 * b, top.y + 0.75 * tall)] : null, ob = (x, y) => hook ? (Math.abs(x - top.x) > 0.72 * b ? bit(["trail", "trail_tip"]) : y > top.y + 0.55 * tall ? bit(["body", "trail"]) : bit(["body"])) : (y < split - band ? bit(["body"]) : y > split + band ? bit(["trail", ...(y > split + 0.1 * tall ? ["trail_tip"] : [])]) : bit(["body", "trail"]));
      bone("body", pt(top.x, top.y + 0.2 * b)); bone("trail", at);
      const arms = choose("arms", v.arms ?? pick("none", "none", "nubs", "reach", "up", "up", "sleeves")), arm = (s, dim) => {
        if (arms === "up") { const a = pt(top.x + s * 0.85 * R * wide, top.y + U(0.5, 0.9) * b), e = pt(a.x + s * U(0.15, 0.4) * b, a.y - U(0, 0.15) * b), t = pt(e.x + s * U(-0.05, 0.12) * b, e.y - U(0.2, 0.6) * b), r0 = U(0.07, 0.13) * b; return put("body", gc, any(limb(a, e, r0 * 1.2, r0), limb(e, t, r0, r0 * U(0.7, 1))), { dim, soft: true }); }
        if (arms === "sleeves") { const a = pt(top.x + s * 0.4 * R, top.y + U(0.55, 0.75) * b), e = go(a, U(0.4, 0.7) * b, s > 0 ? U(15, 60) : U(110, 160)), c = yes(0.5) ? gc : gc.map(v => v * 0.75); return put("body", c, any(limb(a, e, 0.13 * b, U(0.14, 0.24) * b), limb(e, pt(e.x, e.y + U(0.1, 0.3) * b), 0.12 * b, 0.04 * b)), { dim, soft: true }); }
        const a = pt(top.x + (arms === "reach" ? 0.5 : s * 0.8) * R, top.y + U(0.45, 0.65) * b), e = go(a, (arms === "reach" ? U(0.5, 0.8) : U(0.25, 0.45)) * b, arms === "reach" ? U(-12, 25) : s > 0 ? U(0, 60) : U(120, 180)); put("body", gc, limb(a, e, 0.15 * b, U(0.08, 0.14) * b), { dim, soft: true });
      };
      if (arms !== "none") arm(1, dimFar);
      const back = style === "wisp" && yes(0.7) ? 1 : -0.4, way = curve([top, pt(top.x - 0.02 * b, top.y + 0.38 * tall), pt(top.x - 0.25 * b * back, top.y + 0.7 * tall), pt(top.x - back * U(0.4, 1) * b, top.y + tall * U(0.75, 1))], 6);
      const egg = () => { const s = Math.sign(hook[0].x - top.x), k = U(-0.5, 0.1) * b, l = U(0.5, 0.95) * b; bone("trail", pt(top.x + s * 0.68 * b, hook[0].y)); return any(oval(pt(top.x, top.y + 0.38 * tall), R * wide, 0.5 * tall), limb(hook[0], pt(hook[0].x + s * 0.5 * l, hook[0].y + 0.05 * b), 0.2 * b, 0.14 * b), limb(pt(hook[0].x + s * 0.5 * l, hook[0].y + 0.05 * b), pt(hook[0].x + s * l, hook[0].y + k), 0.14 * b, 0.05 * b)); };
      put("body", gc, hook ? egg() : style === "wisp" ? path(way.map((q, i, l) => ({ ...q, r: Math.max(0.6, R * (1 - 0.94 * (i / (l.length - 1)) ** 0.85)) }))) : any(oval(top, R * wide, R), poly(p)), { bits: ob, deco: v.deco || ((x, y, u, w, ph) => (o.pattern && w > 0.5 && Math.sin((x - 0.3 * y) / b * 9 + ph) > 0.75 ? 0.8 : 0)) });
      if (v.face) v.face(top, R); else {
        const rr = R * 0.95, f = faceOn({ id: "body", c: pt(top.x + U(-0.05, 0.15) * R, top.y + 0.05 * R), rr, two: yes(0.9), size: 1.4 });
        if (yes(0.6)) { const c = pt((f.spots[0].x + f.spots.at(-1).x) / 2, top.y + 0.05 * R + f.e * 2 + 0.2 * R); put("eyes", yes(0.5) ? black : [90, 20, 50], oval(c, U(0.12, 0.3) * R, U(0.08, 0.3) * R), { also: ["body"], line: false, flat: true }); }
      }
      if (arms !== "none") arm(-1, 1);
      if (!v.face && yes(0.12)) { const a = pt(top.x, top.y - R * 0.88); put("body", gold, poly([pt(a.x - 0.4 * R, a.y + 0.15 * R), pt(a.x - 0.5 * R, a.y - 0.4 * R), pt(a.x - 0.2 * R, a.y - 0.1 * R), pt(a.x, a.y - 0.5 * R), pt(a.x + 0.2 * R, a.y - 0.1 * R), pt(a.x + 0.5 * R, a.y - 0.4 * R), pt(a.x + 0.4 * R, a.y + 0.15 * R)])); }
    },
    eye(v = {}) {
      const R = U(0.55, 0.7) * b, skin = yes(0.5) ? main : [235, 228, 220], iris = other(), look = pt(C.x + U(0.2, 0.5) * R, C.y + U(-0.1, 0.12) * R), ir = U(0.36, 0.56) * R, strings = o.wings === "none" ? pick(1, 3, 4, 5) : yes(0.5) ? pick(1, 2, 3) : 0, below = yes(0.5);
      bone("body", C);
      const veil = () => { if (!strings) return; const from = go(C, R * 0.8, below ? 95 : 165); bone("trail", from); for (let i = 0; i < strings; i++) { const s = strings > 1 ? i / (strings - 1) - 0.5 : 0, a = below ? pt(C.x + s * 1.3 * R, C.y + R * Math.sqrt(1 - Math.min(0.95, 1.69 * s * s)) * 0.9) : go(C, R * 0.88, 165 + s * 60), l = U(0.5, 1.2) * b, dir = below ? U(85, 125) : U(150, 195) + s * 30, c = U(-25, 25), q = curve([a, go(a, l * 0.5, dir + c), go(go(a, l * 0.5, dir + c), l * 0.5, dir - c)], 5); put("trail", yes(0.6) ? skin.map(z => z * 0.8) : [190, 60, 70], path(q.map((z, k) => ({ ...z, r: Math.max(0.5, (0.09 - 0.005 * k) * b) }))), { also: ["trail_tip"] }); } };
      wings(yes(0.75) ? "bat" : "feather", pt(C.x - U(0.2, 0.6) * R, C.y - 0.45 * R), pt(C.x + U(0.1, 0.5) * R, C.y - 0.6 * R), U(1, 1.9) * b, U(0.7, 1.3) * b, () => {
        veil();
        if (yes(0.25)) for (let i = 0; i < 6; i++) { const d = -200 + i * 36 + U(-8, 8); put("body", skin.map(q => q * 0.8), limb(go(C, R * 0.85, d), go(C, R * U(1.15, 1.45), d), 0.1 * R, 0.03 * R)); }
        put("body", skin, oval(C, R, R * U(0.92, 1.05)), { deco: yes(0.4) ? (x, y, u, w, ph) => (Math.sin(Math.atan2(y - C.y, x - C.x) * 7 + ph + 3 * Math.hypot(x - C.x, y - C.y) / R) > 0.93 && Math.hypot(x - C.x, y - C.y) > 0.55 * R ? [200, 70, 70] : 0) : null });
        const white2 = skin === main; if (white2) put("eyes", [240, 236, 228], oval(look, ir * 1.5, ir * 1.35), { line: yes(0.5) });
        put("eyes", iris, oval(look, ir * U(0.8, 1), ir), { line: yes(0.6) }); put("eyes", black, yes(0.6) ? oval(look, ir * 0.5, ir * 0.55) : oval(look, ir * 0.22, ir * 0.75), { line: false, flat: true }); if (ir > 2) dot("eyes", white, pt(look.x - ir * 0.3, look.y - ir * 0.4), ir * 0.18);
        if (yes(0.35)) put("body", yes(0.5) ? main : skin.map(q => q * 0.7), both(oval(C, R * 1.03, R * 1.03), (x, y) => y < C.y - 0.35 * R - 0.1 * (x - C.x)), {});
      });
    },
    wasp(v = {}) {
      const bee = v.bee, R = U(0.24, 0.34) * b, hr = U(0.2, 0.3) * b, c2 = yes(0.75) ? gold : main, dark = yes(0.7) ? black : main.map(q => q * 0.4), tilt = U(-25, 15), head = go(C, R + hr * 0.75, tilt + U(-10, 25)), ad = bee ? U(160, 200) : pick(U(100, 140), U(140, 185)), al = (v.long || (bee ? U(0.6, 0.85) : U(0.7, 1.2))) * b, aw = (v.thin || (bee ? U(0.32, 0.46) : U(0.2, 0.32))) * b, waist = go(C, R * 0.85, ad), mid = go(waist, al * 0.5, ad), end = go(waist, al, ad - (bee ? 0 : U(0, 30))), bands = Math.round(U(2, 4)), k = yes(0.85);
      bone("body", C); bone("neck", go(C, R * 0.95, tilt)); bone("tail", waist); bone("legs", go(C, R * 0.8, 95));
      wings(v.four ? "glass2" : "glass", go(C, R * 0.6, -110), go(C, R * 0.6, -80), (v.wing || U(0.9, 1.5)) * b, U(0.35, 0.6) * b * (v.narrow || 1), () => {
        const legs = pick(0, 2, 3, 3), lr = thin(0.03); for (let i = 0; i < legs * 2; i++) { const s = (i >> 1) / Math.max(1, legs - 1) - 0.5, far = i % 2, a = pt(C.x + s * 1.2 * R + (far ? 0.1 * b : 0), C.y + R * 0.7), kn = go(a, 0.22 * b, 90 + s * 50 + U(-10, 10)), e = go(kn, U(0.2, 0.4) * b, 95 + U(-15, 35)); put("legs", dark, any(limb(a, kn, lr), limb(kn, e, lr * 0.9)), { line: b > 26, dim: far ? 0.8 : 1 }); }
        const stripes = (x, y) => (k && Math.floor((((x - waist.x) * Math.cos(ad * DEG) + (y - waist.y) * Math.sin(ad * DEG)) / al) * bands * 2 + 0.5) % 2 ? dark : 0), sting = v.tip !== false && yes(0.7);
        if (sting) put("tail", dark, limb(mix(mid, end, 0.8), go(end, 0.2 * b, ad - 15), 0.06 * b, 0.02 * b), { also: bee ? ["body"] : [] });
        put("tail", c2, bee ? oval(mid, al * 0.55, aw, ad) : path([{ ...waist, r: aw * 0.3 }, { ...mix(waist, mid, 0.5), r: aw * 0.85 }, { ...mid, r: aw }, { ...end, r: aw * 0.25 }]), { also: bee ? ["body"] : [], deco: stripes });
        put("body", yes(0.5) ? dark : c2, oval(C, R, R * U(0.85, 1.1)), { soft: true, deco: bodyDeco(C, R, R) });
        for (const s of [0, 12]) { const a = go(head, hr * 0.8, -70 + s); put("head", dark, path([{ ...a, r: lr }, { ...go(a, 0.18 * b, -80 + s), r: lr }, { ...go(go(a, 0.18 * b, -80 + s), 0.2 * b, -25 + s), r: lr }]), { line: b > 34 }); }
        put("head", yes(0.5) ? c2 : dark, oval(head, hr, hr * U(0.95, 1.25)), {});
        if (yes(0.6)) put("eyes", pick([170, 30, 30], black, [40, 90, 60], white), oval(pt(head.x + 0.25 * hr, head.y - 0.1 * hr), hr * U(0.35, 0.5), hr * U(0.45, 0.6)), { line: yes(0.5) }); else faceOn({ id: "head", c: head, rr: hr, two: false, size: 1.5 });
        extras(C, R, R, tilt, head, hr, "head", null);
      });
    },
    bee() { draws.wasp({ bee: true }); },
    butterfly(v = {}) {
      const tilt = U(-75, -15), l = U(0.45, 0.6) * b, rr = (v.fat || U(0.08, 0.15)) * b, head = go(C, l * 0.75, tilt), tailAt = go(C, l * 0.25, tilt + 180), hr = rr * U(1.1, 1.5), bc = yes(0.7) ? black : main;
      bone("body", C); bone("neck", go(C, l * 0.6, tilt)); bone("tail", tailAt);
      wings("butterfly", go(C, 0.12 * b, tilt), go(C, 0.25 * b, tilt), U(0.9, 1.6) * b, U(0.75, 1.1) * b, () => {
        const e = go(tailAt, l * U(0.7, 1.1), tilt + 180 + U(-15, 15));
        put("tail", bc, limb(tailAt, e, rr, rr * 0.6), { also: ["body"], deco: yes(0.5) ? (x, y) => (Math.floor(Math.hypot(x - C.x, y - C.y) / (0.14 * b)) % 2 ? 1.5 : 0) : null });
        put("body", bc, limb(tailAt, go(C, l * 0.5, tilt), rr * 1.1, rr * 1.1), { also: ["tail"], soft: true });
        for (const s of v.comb ? [-18, 20] : [-14, 16]) { const a = go(head, hr * 0.7, -50 + s), t = go(a, U(0.3, 0.55) * b, -55 + s * 1.6); put("head", bc, v.comb ? any(limb(a, t, 0.05 * b, 0.02 * b), ...[0.3, 0.5, 0.7, 0.9].map(k => limb(mix(a, t, k), go(mix(a, t, k), 0.1 * b, -10), thin(0.012)))) : any(limb(a, t, thin(0.02)), oval(t, thin(0.04))), { line: b > 40 }); }
        put("head", bc, oval(head, hr), { also: rr * 2 < 2 ? ["body"] : [], soft: true });
        faceOn({ id: "head", c: head, rr: hr, two: false, size: 1.4 });
      });
    },
    jelly(v = {}) {
      const R = U(0.6, 0.85) * b, hh = U(0.6, 1) * R, base = C.y + 0.1 * b, jc = yes(0.5) ? main : pale, m = v.arms || Math.round(U(3, 7)), tall = (v.tall || U(0.7, 1.7)) * b;
      bone("body", pt(C.x, base - 0.4 * hh)); bone("trail", pt(C.x, base));
      const lean = U(-25, 5); for (let i = 0; i < m; i++) { const s = m > 1 ? i / (m - 1) - 0.5 : 0, a = pt(C.x + s * 1.55 * R, base - 0.08 * b), l = tall * U(0.6, 1), c = U(-0.25, 0.25) * b, d = pt(lean / 90 * l, 0), q = curve([a, pt(a.x + c + d.x * 0.3, a.y + l * 0.33), pt(a.x - c + d.x * 0.7, a.y + l * 0.67), pt(a.x + c * 0.5 + d.x, a.y + l)], 5), r0 = (v.thick || U(0.05, 0.11)) * b; put("trail", i % 2 && yes(0.6) ? jc.map(z => z * 0.8) : jc, path(q.map((z, k, l2) => ({ ...z, r: Math.max(0.5, r0 * (1 - 0.6 * k / l2.length)) }))), { bits: (x, y) => bit(y < base + 0.12 * b ? ["trail", "body"] : ["trail", "trail_tip"]) }); }
      const rim = U(0.02, 0.12) * b;
      put("body", jc, any(both(oval(pt(C.x, base), R, hh), (x, y) => y <= base), limb(pt(C.x - R * 0.9, base), pt(C.x + R * 0.9, base), 0.1 * b, 0.1 * b)), { deco: v.deco || (o.pattern ? (x, y, u, w, ph) => (Math.hypot((u - 0.35) * 2, (w - 0.35) * 2) < 0.45 ? 1.25 : w > 0.8 ? 0.8 : 0) : null) });
      if (yes(0.55)) faceOn({ id: "body", c: pt(C.x + 0.1 * R, base - 0.35 * hh), rr: R * 0.8, two: true });
    },
    // ── the late ones ──
    owl() {
      const stands = choose("stands", o.wings === "folded" || yes(0.4)), rx = U(0.42, 0.55) * b, ry = U(0.58, 0.8) * b, hr = U(0.4, 0.5) * b, head = pt(C.x + 0.12 * b, C.y - ry * U(0.8, 1)), w = other();
      bone("body", C); bone("neck", mix(C, head, 0.62)); bone("tail", pt(C.x - 0.25 * b, C.y + 0.75 * ry)); bone("legs", pt(C.x + 0.05 * b, C.y + 0.9 * ry));
      wings("feather", pt(C.x - 0.15 * b, C.y - 0.4 * ry), pt(C.x + 0.3 * b, C.y - 0.45 * ry), U(1.1, 1.7) * b, U(0.8, 1.2) * b, () => {
        put("tail", wingC, limb(pt(C.x - 0.25 * b, C.y + 0.75 * ry), pt(C.x - 0.45 * b, C.y + ry * 1.25), 0.14 * b, 0.1 * b));
        for (const s of [0.25, -0.05]) { const a = pt(C.x + s * b, C.y + 0.85 * ry); put("legs", gold, any(limb(a, pt(a.x, a.y + 0.22 * b), thin(0.07)), limb(pt(a.x - 0.08 * b, a.y + 0.25 * b), pt(a.x + 0.16 * b, a.y + 0.25 * b), thin(0.05)))); }
        put("body", main, oval(C, rx, ry, 8), { deco: (x, y) => (x > C.x - 0.05 * b && Math.sin(x / b * 22) + Math.sin(y / b * 16) > 0.9 ? w : x > C.x ? 1.2 : 0) });
        for (const s of [-1, 0.8]) put("head", main, poly([pt(head.x + s * 0.7 * hr - 0.2 * hr, head.y - 0.6 * hr), pt(head.x + s * 0.95 * hr, head.y - 1.5 * hr), pt(head.x + s * 0.7 * hr + 0.2 * hr, head.y - 0.6 * hr)]));
        put("head", main, oval(head, hr * 1.08, hr * 0.9), { soft: true }); put("head", w, any(oval(pt(head.x - 0.08 * hr, head.y), 0.42 * hr), oval(pt(head.x + 0.62 * hr, head.y), 0.36 * hr)), { line: false });
        for (const q of [-0.05, 0.62]) { dot("eyes", gold, pt(head.x + q * hr, head.y), 0.25 * hr, { also: ["head"] }); dot("eyes", black, pt(head.x + q * hr, head.y), 0.12 * hr, { also: ["head"] }); }
        put("head", gold.map(q => q * 0.8), poly([pt(head.x + 0.18 * hr, head.y + 0.1 * hr), pt(head.x + 0.45 * hr, head.y + 0.1 * hr), pt(head.x + 0.34 * hr, head.y + 0.5 * hr)]), { line: hr > 8 });
      });
    },
    heron() { draws.bird({ neck: U(0.7, 1.2), head: U(0.16, 0.22), beak: "long", legs: U(0.8, 1.3) }); },
    moth() { draws.butterfly({ fat: U(0.18, 0.26), comb: true }); },
    dragonfly() { draws.wasp({ long: U(1.6, 2.2), thin: U(0.08, 0.12), four: true, wing: U(1.2, 1.7), narrow: 0.6, tip: false }); },
    skull() {
      const R = U(0.5, 0.6) * b, bc = hsv(U(30, 55), U(0.05, 0.25), U(0.8, 0.98)), jaw = yes(0.6), k = U(0.85, 1);
      bone("body", C);
      wings(yes(0.6) ? "bat" : "feather", pt(C.x - 0.45 * R, C.y - 0.2 * R), pt(C.x + 0.2 * R, C.y - 0.4 * R), U(1.1, 1.8) * b, U(0.8, 1.2) * b, () => {
        if (jaw) put("body", bc, limb(pt(C.x - 0.05 * R, C.y + 0.95 * R), pt(C.x + 0.65 * R, C.y + 0.95 * R), 0.22 * R));
        put("body", bc, any(oval(C, R, R * 0.9 * k), limb(pt(C.x + 0.1 * R, C.y + 0.4 * R), pt(C.x + 0.6 * R, C.y + 0.5 * R), 0.35 * R)));
        for (const q of [0.15, 0.75]) put("eyes", black, oval(pt(C.x + q * R, C.y + 0.02 * R), 0.22 * R, 0.26 * R), { also: ["body"], line: false, flat: true }); if (yes(0.5)) for (const q of [0.2, 0.78]) dot("eyes", [240, 60, 50], pt(C.x + q * R, C.y), 0.09 * R, { also: ["body"] });
        put("body", black, poly([pt(C.x + 0.5 * R, C.y + 0.25 * R), pt(C.x + 0.42 * R, C.y + 0.42 * R), pt(C.x + 0.58 * R, C.y + 0.42 * R)]), { line: false, flat: true }); for (const q of [0.15, 0.35, 0.55]) put("body", ink, limb(pt(C.x + q * R, C.y + 0.6 * R), pt(C.x + q * R, C.y + 0.8 * R), Math.max(0.45, 0.02 * R)), { line: false, flat: true });
      });
    },
    reaper() {
      const cloth = hsv(U(200, 300), U(0.1, 0.5), U(0.2, 0.45)), glow = pick([240, 60, 50], [120, 240, 220], [250, 220, 60]);
      draws.ghost({ style: "rags", tall: U(2, 2.7), colour: cloth, arms: "reach", face: (c, R) => { put("body", cloth, poly([pt(c.x - 0.9 * R, c.y + 0.1 * R), pt(c.x - 0.5 * R, c.y - 0.9 * R), pt(c.x - 0.35 * R, c.y - 1.5 * R), pt(c.x + 0.7 * R, c.y - 0.8 * R), pt(c.x + 1.05 * R, c.y + 0.2 * R), pt(c.x + 0.7 * R, c.y + 0.9 * R), pt(c.x - 0.6 * R, c.y + 0.9 * R)]), { soft: true }); put("body", black, oval(pt(c.x + 0.42 * R, c.y + 0.05 * R), 0.5 * R, 0.65 * R), { line: false, flat: true, also: ["eyes"] }); for (const q of [0.25, 0.68]) dot("eyes", glow, pt(c.x + q * R, c.y), 0.11 * R, { also: ["body"] }); } });
    },
    squid() { draws.jelly({ arms: Math.round(U(4, 6)), thick: U(0.11, 0.17), tall: U(1.2, 1.9) }); const top = pt(C.x, C.y - 0.55 * b); put("body", main, poly([pt(top.x - 0.55 * b, top.y + 0.25 * b), pt(top.x, top.y - 0.7 * b), pt(top.x + 0.55 * b, top.y + 0.25 * b)]), { soft: true }); },
    imp() {   // round, with horns, an arrow tail, tiny feet
      const R = U(0.48, 0.58) * b, horn = yes(0.5) ? white : black;
      bone("body", C); const a = go(C, R * 0.8, 150); bone("tail", a); bone("legs", pt(C.x, C.y + R));
      wings("bat", pt(C.x - 0.5 * R, C.y - 0.3 * R), pt(C.x + 0.1 * R, C.y - 0.5 * R), U(0.8, 1.4) * b, U(0.6, 1) * b, () => {
        const q = curve([a, go(a, 0.4 * b, 165), go(go(a, 0.4 * b, 165), 0.45 * b, -120)], 6), e = q.at(-1); put("tail", main, path(q.map(z => ({ ...z, r: Math.max(0.5, 0.05 * b) })))); put("tail", main, poly([go(e, 0.22 * b, -120), go(e, 0.14 * b, -10), go(e, 0.14 * b, 130)]));
        for (const s of [-0.35, 0.35]) put("legs", main, any(limb(pt(C.x + s * R, C.y + 0.8 * R), pt(C.x + s * R, C.y + 1.2 * R), 0.1 * b), limb(pt(C.x + s * R, C.y + 1.25 * R), pt(C.x + s * R + 0.12 * b, C.y + 1.25 * R), 0.07 * b)));
        for (const s of [-0.5, 0.55]) put("body", horn, poly([pt(C.x + (s - 0.2) * R, C.y - 0.75 * R), pt(C.x + s * 1.5 * R, C.y - 1.5 * R), pt(C.x + (s + 0.2) * R, C.y - 0.7 * R)]));
        put("body", main, oval(C, R, R * 0.95), { deco: bodyDeco(C, R, R) }); faceOn({ id: "body", c: pt(C.x, C.y - 0.1 * R), rr: R, two: true, size: 1.3 });
        put("body", [110, 20, 30], oval(pt(C.x + 0.3 * R, C.y + 0.42 * R), 0.35 * R, 0.16 * R), { line: false, flat: true });
      });
    }
  };
  draws[o.sort]();
  const high = box[3] - box[1] + 2 * lw;
  if (!live) return { b, high, box, what: o };
  return shrink({ rgb, lab, ok, W, h, S, bones, o, b, high, r });
}

/** S × S painted pixels → one; few colours; cut to what is there */
function shrink({ rgb, lab, ok, W, h, S, bones, o, b, high, r }) {
  const w1 = Math.floor(W / S), h1 = Math.floor(h / S), N = w1 * h1, col = new Float32Array(N * 3), main = new Uint8Array(N), bits = new Uint32Array(N);
  let x0 = w1, y0 = h1, x1 = -1, y1 = -1;
  for (let y = 0; y < h1; y++) for (let x = 0; x < w1; x++) {
    const cnt = new Map(), c = [0, 0, 0]; let k = 0, any = 0;
    for (let a = 0; a < S; a++) for (let e = 0; e < S; e++) { const i = (y * S + a) * W + x * S + e; if (!lab[i]) continue; k++; cnt.set(lab[i], (cnt.get(lab[i]) || 0) + 1); any |= ok[i]; for (let q = 0; q < 3; q++) c[q] += rgb[i * 3 + q]; }
    if (2 * k < S * S) continue;
    const i = y * w1 + x; main[i] = [...cnt].sort((p, q) => q[1] - p[1])[0][0]; bits[i] = any;
    for (let q = 0; q < 3; q++) col[i * 3 + q] = c[q] / k;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  if (x1 < 0) { x0 = y0 = x1 = y1 = 0; }
  const w = x1 - x0 + 1, hh = y1 - y0 + 1, f = { w, h: hh, rgba: new Uint8ClampedArray(w * hh * 4) }, m = new Uint8Array(w * hh), k = new Uint32Array(w * hh), list = [];
  for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) { const s = (y + y0) * w1 + x + x0, i = y * w + x; if (!main[s]) continue; m[i] = main[s]; k[i] = bits[s]; list.push([i, col[s * 3], col[s * 3 + 1], col[s * 3 + 2]]); }
  // few colours, as after the workbench's own reduction
  let pal = null;
  if (S > 1 && list.length) {
    pal = Array.from({ length: o.colours }, () => list[Math.floor(r() * list.length)].slice(1));
    for (let round = 0; round < 5; round++) { const s = pal.map(() => [0, 0, 0, 0]); for (let q = 0; q < list.length; q += Math.max(1, Math.floor(list.length / 900))) { const c = list[q], j = nearest(pal, c[1], c[2], c[3]); s[j][0] += c[1]; s[j][1] += c[2]; s[j][2] += c[3]; s[j][3]++; } pal = pal.map((p, j) => (s[j][3] ? [0, 1, 2].map(q => s[j][q] / s[j][3]) : p)); }
  }
  for (const [i, R, G, B] of list) { const c = pal ? pal[nearest(pal, R, G, B)] : [R, G, B]; f.rgba.set([Math.round(c[0]), Math.round(c[1]), Math.round(c[2]), 255], i * 4); }
  return { f, main: m, ok: k, bones: Object.fromEntries(Object.entries(bones).map(([id, p]) => [id, pt(p.x - x0, p.y - y0)])), what: o, b, high };
}
const nearest = (pal, a, b, c) => { let best = 0, bv = Infinity; for (let j = 0; j < pal.length; j++) { const p = pal[j], d = (p[0] - a) ** 2 + 1.5 * (p[1] - b) ** 2 + (p[2] - c) ** 2; if (d < bv) { bv = d; best = j; } } return best; };

/** outlines between two parts may belong to either, and eyes may stay with what they are in */
export function flyerScore(g, lab) {
  const { f, main, ok } = g, n = f.w * f.h, parts = {};
  let all = 0, right = 0;
  for (let i = 0; i < n; i++) {
    if (!main[i]) continue;
    let may = ok[i] | (main[i] === L.eyes ? bit(["head", "body"]) : 0);
    if (0.3 * f.rgba[i * 4] + 0.59 * f.rgba[i * 4 + 1] + 0.11 * f.rgba[i * 4 + 2] < 70) for (const j of [i - 1, i + 1, i - f.w, i + f.w]) if (j >= 0 && j < n) may |= ok[j];
    const good = (may >>> lab[i]) & 1, p = (parts[flyer.parts[main[i] - 1].id] ||= [0, 0]);
    all++; right += good; p[1]++; p[0] += good;
  }
  return { all: right / Math.max(1, all), parts };
}
