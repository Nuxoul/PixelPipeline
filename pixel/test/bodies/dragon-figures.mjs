/**
 * Made-up dragons, wyverns, griffins and winged horses (side view, facing right) whose parts are known: wings raised, spread, half folded, folded or down, with skin between fingers or with feathers,
 * long and short necks and tails, spikes, horns, belly plates, open mouths, very dark ones in which nearly everything has the same colour; 20 to 130 pixels high. Drawn back to front out of tubes with a lot of
 * chance in them, partly twice as big and made small afterwards (mixed colours, as in pictures of an image model). Used in two ways: the net of shared/bodies/dragon.js was trained on them (tools/seer), and
 * the cut is tried on ones it has never seen.
 *
 *   dragonFigure(seed, want) → { f: frame, main: labels (shared/bodies/dragon.js parts), ok: accepted labels as bits, bones: joints, what }
 *                              `want` fixes any of the choices: { T: 48, sort: "wyvern", wings: "folded", line: 0, … }
 *   dragonScore(figure, labels) → { all: share of the pixels with an accepted part, worst: biggest mistake of one part for another as a share, at }
 *   SORTS, STRANGE: the sorts; the strange ones are never drawn unless asked for (and nothing was trained or tuned on them)
 */
import { dragon } from "../../shared/bodies/dragon.js";

const L = Object.fromEntries(dragon.parts.map((p, i) => [p.id, i + 1])), bit = (...ids) => ids.reduce((s, q) => s | (1 << L[q]), 0);
const rng = seed => { seed = (seed * 2654435761 + 12345) >>> 0; return () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const hsv = (h, s, v) => { h = ((h % 360) + 360) % 360; const f = n => { const k = (n + h / 60) % 6; return 255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))); }; return [f(5), f(3), f(1)]; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), P = (x, y) => ({ x, y }), mix = (a, b, t) => P(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t), RAD = Math.PI / 180, far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
/** from a point: l far in the direction a (degrees, 0 = forward, 90 = down) */
const go = (p, l, a) => P(p.x + l * Math.cos(a * RAD), p.y + l * Math.sin(a * RAD));
const toward = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t), dimmer = (c, k) => c.map(v => clamp(v * k, 0, 255));

// ─── shapes: (x, y) → inside?, with the box they lie in ───
const boxed = (f, x0, y0, x1, y1) => { f.box = [x0, y0, x1, y1]; return f; };
/** a line through points with a radius at each: where(x, y) → { t: share of the way along it, d: distance, r: radius there, s: which side (+ = left of the way, up for one that goes right) } */
function bones(q) {
  const p = q.map(([c, r]) => ({ x: c.x, y: c.y, r })), len = p.slice(1).map((b, i) => far(p[i], b)), all = len.reduce((a, b) => a + b, 0) || 1, from = [0]; len.forEach(l => from.push(from.at(-1) + l));
  return {
    p, all, at: t => { const s = clamp(t, 0, 1) * all; let i = 0; while (i < len.length - 1 && s > from[i + 1]) i++; const k = len[i] ? clamp((s - from[i]) / len[i], 0, 1) : 0, a = p[i], b = p[i + 1] || a; return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, r: a.r + (b.r - a.r) * k, dir: Math.atan2(b.y - a.y, b.x - a.x) / RAD }; },
    where: (x, y) => { let best = null, bv = Infinity; for (let i = 0; i < len.length; i++) { const a = p[i], b = p[i + 1], vx = b.x - a.x, vy = b.y - a.y, k = clamp(((x - a.x) * vx + (y - a.y) * vy) / (vx * vx + vy * vy || 1), 0, 1), dx = x - a.x - k * vx, dy = y - a.y - k * vy, r = a.r + (b.r - a.r) * k, d = Math.hypot(dx, dy); if (d - r < bv) { bv = d - r; best = { t: (from[i] + k * len[i]) / all, d, r, s: (vx * dy - vy * dx) / (len[i] || 1) / Math.max(0.5, r) }; } } return best; }
  };
}
const tubeOf = b => boxed((x, y) => { const w = b.where(x, y); return w.d <= w.r; }, Math.min(...b.p.map(a => a.x - a.r)), Math.min(...b.p.map(a => a.y - a.r)), Math.max(...b.p.map(a => a.x + a.r)), Math.max(...b.p.map(a => a.y + a.r)));
const tube = (...q) => tubeOf(bones(q.length > 1 ? q : [q[0], [P(q[0][0].x + 0.01, q[0][0].y), q[0][1]]]));
const oval = (c, rx, ry = rx, t = 0) => { const s = Math.sin(t * RAD), q = Math.cos(t * RAD), m = Math.max(rx, ry); return boxed((x, y) => { const u = x - c.x, v = y - c.y; return ((u * q + v * s) / rx) ** 2 + ((v * q - u * s) / ry) ** 2 <= 1; }, c.x - m, c.y - m, c.x + m, c.y + m); };
const poly = (...p) => boxed((x, y) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i].y > y) !== (p[j].y > y) && x < (p[j].x - p[i].x) * (y - p[i].y) / (p[j].y - p[i].y) + p[i].x) c = !c; return c; }, Math.min(...p.map(a => a.x)), Math.min(...p.map(a => a.y)), Math.max(...p.map(a => a.x)), Math.max(...p.map(a => a.y)));
const any = (...s) => boxed((x, y) => s.some(f => f(x, y)), ...[0, 1].map(k => Math.min(...s.map(f => f.box[k]))), ...[2, 3].map(k => Math.max(...s.map(f => f.box[k]))));
const only = (f, g) => boxed((x, y) => f(x, y) && g(x, y), ...f.box);
/** a smooth curve through points (with radius) */
const curve = (q, n = 5) => q.flatMap(([b, rb], i) => { const c = q[i + 1]; if (!c) return [[b, rb]]; const a = q[i - 1]?.[0] || b, d = q[i + 2]?.[0] || c[0], v = (k, s) => { const t = k / n, p = [a, b, c[0], d].map(o => o[s]); return 0.5 * (2 * p[1] + (p[2] - p[0]) * t + (2 * p[0] - 5 * p[1] + 4 * p[2] - p[3]) * t * t + (3 * p[1] - p[0] - 3 * p[2] + p[3]) * t ** 3); }; return Array.from({ length: n }, (_, k) => [P(v(k, "x"), v(k, "y")), rb + (c[1] - rb) * k / n]); });

/**
 * In shares of the height at the shoulders: leg = free leg under the chest, len = shoulder to hip, loin = how deep the body is in the middle (of the chest), rump = height of the croup, hind = size of the hindquarters (of the
 * chest); neck: length, a1: direction it starts in, bend: how much it turns until the head, nr: thickness, top: thinner at the head by; head: size of the skull, muz, mr: length and thickness of the muzzle, nod: head down (degrees);
 * thick: legs, foot: size of the paw; tail: length, tr: how thick it starts (of the hindquarters); tilt: how much the body is raised in front (degrees).
 */
const A = {
  dragon: { leg: [0.28, 0.52], len: [0.5, 1.2], loin: [0.62, 0.96], rump: [0.78, 1.02], hind: [0.65, 1], neck: [0.3, 1.1], a1: [-115, -40], bend: [-15, 75], nr: [0.12, 0.23], top: [0.5, 0.85], head: [0.1, 0.17], muz: [0.14, 0.34], mr: [0.045, 0.08], nod: [-8, 45], thick: [0.05, 0.11], foot: [1.1, 2], feet: "claw", tail: [0.8, 2.3], tr: [0.45, 0.85], tilt: [0, 0], skin: ["bat"], horns: ["back", "back", "up", "many", "none", "curl"], ridge: ["spikes", "spikes", "fins", "plates", "none"], plates: ["bands", "bands", "plain", "none"], end: ["none", "none", "spade", "blade", "spikes", "club"], col: "scale" },
  drake: { leg: [0.2, 0.38], len: [0.5, 0.9], loin: [0.8, 1.05], rump: [0.85, 1.05], hind: [0.8, 1.05], neck: [0.1, 0.4], a1: [-100, -45], bend: [-10, 40], nr: [0.16, 0.26], top: [0.6, 0.95], head: [0.2, 0.34], muz: [0.08, 0.2], mr: [0.09, 0.15], nod: [0, 20], thick: [0.07, 0.12], foot: [1, 1.5], feet: "claw", tail: [0.5, 1.3], tr: [0.4, 0.75], tilt: [0, 25], skin: ["bat"], horns: ["back", "up", "none", "small"], ridge: ["spikes", "fins", "plates", "none"], plates: ["bands", "plain", "plain", "none"], end: ["none", "spade", "spikes"], col: "scale" },
  wyvern: { leg: [0.3, 0.52], len: [0.4, 0.85], loin: [0.6, 0.95], rump: [0.6, 0.85], hind: [0.65, 1], neck: [0.25, 0.9], a1: [-95, -30], bend: [-15, 70], nr: [0.12, 0.2], top: [0.5, 0.85], head: [0.11, 0.18], muz: [0.14, 0.32], mr: [0.045, 0.08], nod: [-5, 40], thick: [0.05, 0.1], foot: [1.2, 2.2], feet: "claw", tail: [0.7, 2], tr: [0.4, 0.75], tilt: [10, 55], skin: ["bat"], horns: ["back", "up", "many", "none"], ridge: ["spikes", "fins", "none"], plates: ["bands", "plain", "none"], end: ["none", "spade", "blade", "club"], col: "scale" },
  griffin: { leg: [0.36, 0.54], len: [0.6, 1.05], loin: [0.65, 0.92], rump: [0.82, 1], hind: [0.7, 0.95], neck: [0.16, 0.45], a1: [-95, -45], bend: [-5, 35], nr: [0.15, 0.23], top: [0.65, 0.95], head: [0.12, 0.19], muz: [0.08, 0.18], mr: [0.05, 0.09], nod: [0, 30], thick: [0.045, 0.085], foot: [1.1, 1.8], feet: "claw", tail: [0.5, 1.2], tr: [0.15, 0.25], tilt: [0, 0], skin: ["feather"], horns: ["ears", "ears", "none"], ridge: ["none"], plates: ["none", "ruff", "ruff"], end: ["tuft", "tuft", "none"], col: "fur" },
  pegasus: { leg: [0.5, 0.62], len: [0.66, 0.9], loin: [0.8, 0.98], rump: [0.95, 1.02], hind: [0.85, 1.02], neck: [0.36, 0.6], a1: [-80, -45], bend: [-5, 20], nr: [0.12, 0.18], top: [0.6, 0.85], head: [0.095, 0.135], muz: [0.18, 0.28], mr: [0.05, 0.075], nod: [30, 65], thick: [0.035, 0.06], foot: [0.9, 1.4], feet: "hoof", tail: [0.5, 0.85], tr: [0.1, 0.18], tilt: [0, 0], skin: ["feather", "feather", "feather", "feather", "bat"], horns: ["ears", "ears", "ears", "unicorn"], ridge: ["mane"], plates: ["none"], end: ["hair"], col: "fur" }
};
/** never trained or tuned on: what the cut is worth for one nobody thought of */
const ODD = {
  hydrafly: { ...A.dragon, neck: [1.1, 1.4], a1: [-110, -80], bend: [30, 80], head: [0.08, 0.11], len: [0.9, 1.3], leg: [0.2, 0.28], end: ["club"], ridge: ["plates"] },
  chimera: { ...A.griffin, skin: ["bat"], horns: ["back"], muz: [0.1, 0.16], tail: [0.8, 1.3], tr: [0.2, 0.35], ridge: ["mane"], end: ["spade"], plates: ["none"] },
  stagwing: { ...A.pegasus, horns: ["many"], ridge: ["none"], neck: [0.4, 0.6], end: ["none"], tail: [0.12, 0.2], thick: [0.028, 0.045], skin: ["feather"] },
  hound: { ...A.griffin, skin: ["bat"], horns: ["small", "ears"], muz: [0.14, 0.24], neck: [0.14, 0.3], a1: [-60, -30], end: ["none"], feet: "claw" }
};
export const SORTS = Object.freeze(Object.keys(A)), STRANGE = Object.freeze(Object.keys(ODD));
const POSES = ["raised", "raised", "raised", "high", "high", "spread", "spread", "half", "half", "folded", "folded", "down"];

export function dragonFigure(seed, want = {}) {
  const r = rng(seed), U = (a, b) => a + (b - a) * r(), yes = p => r() < p, pick = (...l) => l[Math.floor(r() * l.length)], o = {}, choose = (k, v) => (o[k] = k in want ? want[k] : v);
  // ── which one ──
  choose("sort", pick("dragon", "dragon", "dragon", "dragon", "dragon", "dragon", "wyvern", "wyvern", "drake", "drake", "griffin", "griffin", "pegasus", "pegasus"));
  const one = A[o.sort] || ODD[o.sort], of = {};
  for (const [k, v] of Object.entries(one)) of[k] = typeof v[0] === "number" ? U(...v) : Array.isArray(v) ? pick(...v) : v;
  for (const k of ["skin", "horns", "ridge", "plates", "end"]) of[k] = choose(k, of[k]);
  const two = o.sort === "wyvern", scaly = of.col === "scale";
  choose("wings", pick(...POSES)); choose("far", yes(0.12) ? 1 : yes(0.55) ? U(0.6, 0.92) : U(0.25, 0.6)); choose("farSeen", yes(0.85));
  const big = choose("wingSize", o.wings === "folded" ? U(0.8, 1.3) : U(0.75, 1.9)) * (o.sort === "drake" ? 0.8 : 1);
  // ── how big: T = about how high all of it is ──
  const T = choose("T", Math.round(yes(0.35) ? U(20, 44) : yes(0.6) ? U(44, 90) : U(90, 130))), tall = Math.max(1 + 0.75 * of.neck * Math.max(0.2, -Math.sin((of.a1 + of.bend / 2) * RAD)) + of.head, { raised: 0.9 + 0.75 * big, high: 0.85 + 1.2 * big, spread: 0.9 + 0.9 * big, half: 1 + 0.35 * big, folded: 1, down: 1 }[o.wings] || 1), Q = choose("twice", T < 100 && yes(0.45)) ? 2 : 1, S = Math.max(9, T / tall) * Q, small = S / Q < 22;
  of.thick = Math.max(of.thick, (small ? 0.9 : 1.1) * Q / S);
  choose("line", (yes(0.1) ? 0 : (T > 60 && yes(0.55)) || yes(0.07) ? 2 : 1)); const lw = o.line * Q;
  choose("mood", pick("dark", "dark", "dark", "plain", "plain", "plain", "pale", "grey")); choose("inner", pick(1, 1, 0.85, 0.6, 0.2)); choose("inkTint", yes(0.4) ? U(0.2, 0.8) : 0); choose("limbs", pick("fused", "fused", "drawn", "open", "open", "arc", "lit", "lit"));
  choose("tones", pick(0, 0, 0, 2, 3, 3, 4, 5)); choose("form", yes(0.6) ? U(0.3, 1.3) : 0); choose("creases", yes(0.55) ? Math.round(U(2, 12)) : 0); choose("dither", yes(0.08)); choose("messy", yes(0.45) ? U(0.2, 1) : 0); choose("noise", yes(0.4) ? U(0.02, 0.12) : 0); choose("streaks", yes(0.5) ? U(0.2, 1.2) : 0); choose("colors", yes(0.4) ? Math.round(U(6, 28)) : 0);
  choose("hidden", yes(0.06)); choose("step", yes(0.5) ? U(0.35, 1) : 0); choose("turn", yes(0.5) ? U(0.2, 1) : 0); choose("wobble", yes(0.6) ? U(0.004, 0.014) : 0); choose("mouth", pick("shut", "shut", "line", "open", "open", "open")); choose("gloom", yes(0.4) ? U(0.2, 0.8) : 0); choose("rider", false);
  // ── measures, in pixels ──
  const up = Math.ceil(S * (2.2 + 1.7 * big)), G = up, leg = of.leg * S, rc = (1 - of.leg) * S / 2, len = of.len * S, left = S * (2.6 + 2.3 * big), xs = Math.ceil(left + len), xh = xs - len, top = G - S, rh = rc * of.hind, th = of.thick * S, lift = two || of.tilt ? Math.sin(of.tilt * RAD) * len * 0.6 : 0;
  const cC = P(xs - (two ? 0.15 * lift : 0), top + rc - (two ? 0 : lift * 0.4)), hTop = G - S * of.rump + (two ? 0.4 * lift : 0), cH = P(xh, Math.min(hTop + rh, G - 0.25 * S - rh * 0.5)), rm = Math.max(rc * of.loin, 0.5 * rc), cM = P((xs + xh) / 2, (cC.y + cH.y) / 2 + U(-0.04, 0.05) * S), belly = cC.y + rc, bellyH = cH.y + rh, legF = Math.max(2, G - belly), legH = Math.max(2, G - bellyH);
  const tw = o.turn * 0.22 * S, spine = bones([[P(cH.x - rh * 0.12, cH.y), rh * 0.94], [cH, rh], [cM, rm], [P(cC.x - rc * 0.2, cC.y), rc], [P(cC.x + rc * 0.25, cC.y + rc * U(-0.15, 0.1)), rc * U(0.66, 0.9)]]), trunk = tubeOf(spine);
  // ── legs ──
  const shF = P(cC.x - 0.1 * rc - tw * 0.25, cC.y + U(-0.1, 0.35) * rc), hiF = P(cH.x + U(-0.05, 0.2) * rh - tw * 0.15 + (two ? 0.35 * len : 0), cH.y + U(-0.15, 0.15) * rh), farF = P(shF.x + tw * 0.9 + U(0, 0.06) * S, shF.y - 0.02 * S), farH = P(hiF.x + tw * 0.7 + U(0, 0.06) * S, hiF.y - 0.02 * S);
  const spread = k => (o.hidden ? U(-0.02, 0.02) * S : k), reach = U(0.06, 0.3) * S * (yes(0.65) ? 1 : -1), reach2 = yes(0.6) ? reach * U(0.5, 1.2) * (yes(0.5) ? -1 : 1) : U(-0.25, 0.25) * S, lifted = o.step > 0.5 && yes(0.45) ? pick(...(two ? ["hf", "hb"] : ["ff", "fb", "ff", "hb"])) : null, stepBy = o.step * 0.28 * Math.min(S, 1.6 * leg + 0.1 * S);
  const gaitF = o.step ? pick(-1, 1) : 0, gaitH = o.step ? (yes(0.6) ? -gaitF : gaitF) : 0, upF = U(0.1, 0.4) * leg, lean = U(-0.05, 0.1) * S, leanH = U(-0.16, 0.06) * S, farUp = yes(0.5) ? U(0, 0.07) * S : 0, hockH = U(0.34, 0.55), kneeH = U(0.36, 0.55), crouch = scaly ? U(0, 0.3) * leg : 0;
  const fore = (sh, dx, u, ground) => { const foot = P(sh.x + lean + dx, ground - u), knee = P(sh.x + 0.05 * rc + 0.5 * (lean + dx) + U(0, 0.05) * leg + u * 0.7 + crouch * 0.1, ground - legF * kneeH - u * 0.75), elbow = P(sh.x - 0.15 * rc + 0.12 * dx - crouch * 0.8, belly - 0.15 * rc - u * 0.1); return { sh, elbow, knee, foot, up: u }; };
  const hind = (hi, dx, u, ground) => { const foot = P(hi.x + leanH + dx, ground - u), hock = P(foot.x - U(0.02, 0.15) * legH - 0.03 * S - u * 0.9 - crouch * 0.3, ground - legH * hockH - u * 0.8), stifle = P(hi.x + 0.32 * rh + 0.3 * dx + u * 0.5 + crouch * 0.7, bellyH - 0.15 * rh - u * 0.2); return { sh: hi, elbow: stifle, knee: hock, foot, up: u }; };
  const ff = fore(shF, gaitF * stepBy, lifted === "ff" ? upF : 0, G), fb = fore(farF, spread(reach) - gaitF * stepBy, lifted === "fb" ? upF : 0, G - farUp), hf = hind(hiF, gaitH * stepBy, lifted === "hf" ? upF : 0, G), hb = hind(farH, spread(reach2) - gaitH * stepBy, lifted === "hb" ? upF : 0, G - farUp);
  // ── neck and head ──
  const nl = Math.max(of.neck * S, 0.08 * S), hr = Math.max(of.head * S, (small ? 2.1 : 2.6) * Q), nr = clamp(of.nr * S, 1.2 * Q, rc * 0.95), a1 = of.a1 - (two ? 0.3 * of.tilt : 0), a2 = a1 + of.bend, nb = P(cC.x + rc * U(0.2, 0.5), cC.y - rc * U(0.1, 0.45)), n0 = go(nb, rc * 0.55, a1), n1 = go(n0, nl * 0.5, a1 + 0.25 * of.bend), n2 = go(n1, nl * 0.5, a2), hc0 = go(n2, hr * 0.45, a2), dy = Math.max(0, hc0.y - (G - hr * 1.5 - 2)), hc = P(hc0.x, hc0.y - dy);
  const nape = P(n2.x, n2.y - dy), neckB = bones(curve([[nb, Math.min(rc * 0.85, nr * 1.45)], [n0, nr * 1.15], [P(n1.x, n1.y - dy * 0.5), nr * (0.5 + 0.5 * of.top) * 1.05], [nape, Math.min(nr * of.top, hr * 0.95)]])), neckF = tubeOf(neckB), along = of.nod, ml = of.muz * S + hr * 0.7, mr = clamp(of.mr * S, 0.9 * Q, hr * 0.9), mc = go(hc, hr * 0.08, along + 90), tip0 = go(mc, ml, along), tip = P(tip0.x, Math.min(tip0.y, G - mr * 1.5 - 1));
  const nStart = clamp(rc * 0.6 / neckB.all, 0.05, 0.6), nHalf = nStart + (1 - nStart) * 0.5;
  // ── colours ──
  const main0 = choose("main", o.mood === "dark" ? hsv(U(0, 360), U(0.03, 0.45), U(0.13, 0.36)) : o.mood === "grey" ? hsv(U(0, 360), U(0, 0.15), U(0.35, 0.75)) : o.mood === "pale" ? hsv(U(0, 360), U(0, 0.25), U(0.75, 0.97)) : of.col === "fur" ? hsv(U(10, 45), U(0.25, 0.8), U(0.4, 0.9)) : hsv(U(0, 360), U(0.35, 0.9), U(0.3, 0.85)));
  const strange = () => hsv(U(0, 360), U(0.25, 0.85), U(0.3, 0.9)), pale = toward(main0, pick([245, 238, 220], [200, 190, 195], [240, 200, 120], [160, 150, 160]), U(0.4, 0.9)), deep = dimmer(main0, U(0.3, 0.7)), hornC = pick(hsv(U(30, 48), U(0.05, 0.35), U(0.65, 0.95)), hsv(U(20, 40), U(0.1, 0.45), U(0.3, 0.6)), deep, main0), plateC = yes(0.75) ? pale : yes(0.5) ? strange() : toward(main0, pale, 0.3), ridgeC = pick(deep, deep, main0, hornC, strange());
  const skinC = choose("skinC", of.skin === "feather" ? pick(main0, pale, pale, [240, 238, 232], strange()) : pick(toward(main0, hsv(U(0, 360), U(0.2, 0.7), U(0.3, 0.7)), U(0.3, 1)), deep, main0, strange(), toward(main0, pale, 0.4))), armC = yes(0.75) ? main0 : yes(0.5) ? skinC : deep, boneC = yes(0.7) ? armC : toward(armC, pale, 0.4), maneC = yes(0.6) ? strange() : deep;
  const black = [U(6, 26), U(4, 22), U(8, 32)], ink = toward(black, dimmer(main0, 0.3), o.inkTint), ps = o.mood === "dark" ? U(0.15, 0.42) : U(0.08, 0.28), warm = U(-14, 14);
  const W = Math.ceil(xs + rc + nl + hr * 3 + ml + S * (0.8 + 2.2 * big)), Hh = G + 2, n = W * Hh, rgb = new Float32Array(n * 3), main = new Uint8Array(n), ok = new Uint32Array(n), drawn = new Uint8Array(n), noise = Array.from({ length: 4096 }, () => r()), bone = {};
  const grain = (x, y) => { const X = Math.floor(x), Y = Math.floor(y), q = (a, b) => noise[((a * 73856093) ^ (b * 19349663)) & 4095], u = x - X, v = y - Y; return (q(X, Y) * (1 - u) + q(X + 1, Y) * u) * (1 - v) + (q(X, Y + 1) * (1 - u) + q(X + 1, Y + 1) * u) * v; };
  const wv = [U(0, 9), U(0, 9), U(4, 12) / S, U(4, 12) / S], tones = o.tones, level = s => { const v = clamp(s, -1.2, 1.2); if (tones === 0) return 1.6 * v; const k = v * (tones - 1) / 2; return Math.round(k + (tones % 2 ? 0 : 0.5)) - (tones % 2 ? 0 : 0.5); };
  /**
   * Paint a shape of part `id` (a name or a function of the place): its colour (of the place or one), `lit` how light a place is (−1 … 1), outlined. soft: the line between it and what is already there is often
   * left out (inked: where it is drawn). bits: accepted parts (of the place). over: only where something is. under: only where nothing is.
   */
  const put = (id, color, f, { bits = null, line = true, soft = false, dim = 1, lit = null, over = false, under = false, plain = false, inked = null, form = o.form } = {}) => {
    const b = f.box, m = 3 + lw + o.wobble * S, x0 = clamp(Math.floor(b[0] - m), 0, W - 1), x1 = clamp(Math.ceil(b[2] + m), 0, W - 1), y0 = clamp(Math.floor(b[1] - m), 0, Hh - 1), y1 = clamp(Math.ceil(b[3] + m), 0, Hh - 1), w = x1 - x0 + 1, h = y1 - y0 + 1, on = new Uint8Array(w * h), at = (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1 && on[(y - y0) * w + x - x0];
    for (let y = y0; y <= Math.min(y1, G - 1); y++) for (let x = x0; x <= x1; x++) {
      const X = x + 0.5 + o.wobble * S * Math.sin(y * wv[2] + wv[0]), Y = y + 0.5 + o.wobble * S * Math.sin(x * wv[3] + wv[1]) * (y > G - 0.12 * S ? 0 : 1);
      if (f(X, Y) && (!over || main[y * W + x]) && (!under || !main[y * W + x])) on[(y - y0) * w + x - x0] = 1;
    }
    // how deep inside (round things are darker at their edges)
    let deepIn = null, most = 1;
    if (form && !plain) {
      deepIn = new Float32Array(w * h); const R = Math.max(2, 0.12 * S);
      for (let i = 0; i < w * h; i++) deepIn[i] = on[i] ? Math.min(R, i % w && i >= w ? Math.min(deepIn[i - 1] + 1, deepIn[i - w] + 1, deepIn[i - w - 1] + 1.4) : 1) : 0;
      for (let i = w * h - 1; i >= 0; i--) if (on[i]) { const e = i % w < w - 1 && i + w < w * h ? Math.min(deepIn[i + 1] + 1, deepIn[i + w] + 1, deepIn[i + w + 1] + 1.4) : 1; if (e < deepIn[i]) deepIn[i] = e; if (deepIn[i] > most) most = deepIn[i]; }
    }
    const name = typeof id === "function" ? id : () => id, accept = (x, y, q) => (bits ? bits(x, y) : 0) | (1 << L[q]), draw = line && lw && (!soft || r() < o.inner), bh = Math.max(1, b[3] - b[1]), bw = Math.max(1, b[2] - b[0]);
    for (let y = Math.max(0, y0 - 1); y <= Math.min(G - 1, y1 + 1); y++) for (let x = Math.max(0, x0 - 1); x <= Math.min(W - 1, x1 + 1); x++) {
      const i = y * W + x;
      if (at(x, y)) {
        const c = typeof color === "function" ? color(x + 0.5, y + 0.5) : color; let s = lit ? lit(x + 0.5, y + 0.5) : 0.6 - 1.2 * (y - b[1]) / bh - 0.3 * Math.abs((x - b[0]) / bw - 0.4);
        if (deepIn) s += form * (Math.min(1, deepIn[(y - y0) * w + x - x0] / most * 1.3) - 0.6);
        if (o.dither && (x + y) & 1) s += 0.28;
        if (o.streaks && !plain) s += o.streaks * (grain(x / (3.5 * Q) + 7, y / (1.5 * Q)) - 0.5) * 0.9;
        const k = plain ? 0 : level(s), g = Math.max(0.15, 1 + ps * k * (tones && tones < 3 ? 1.2 : 1)) * dim * (1 + (o.noise ? o.noise * (noise[(x * 37 + y * 911) & 4095] - 0.5) * 2 : 0)), q = name(x + 0.5, y + 0.5);
        for (let e = 0; e < 3; e++) rgb[i * 3 + e] = clamp(c[e] * g + (e === 0 ? warm : e === 2 ? -warm : 0) * k * 0.3, 0, 255);
        main[i] = L[q]; ok[i] = accept(x + 0.5, y + 0.5, q); drawn[i] = 0;
      } else if (line && lw && !under) {
        let near = at(x - 1, y) || at(x + 1, y) || at(x, y - 1) || at(x, y + 1), wide = false;
        if (!near && lw > 1) for (let a = -lw; a <= lw && !wide; a++) for (let e = -lw; e <= lw; e++) if (a * a + e * e <= lw * lw && at(x + a, y + e)) { wide = true; break; }
        if ((near || wide) && (!main[i] || (inked ? inked(x + 0.5, y + 0.5) : draw))) { const q = name(x + 0.5, y + 0.5); rgb.set(main[i] && o.inkTint > 0.5 ? toward(ink, dimmer(main0, 0.5), 0.4) : ink, i * 3); ok[i] = accept(x + 0.5, y + 0.5, q) | ok[i]; main[i] = L[q]; drawn[i] = 1; }
      }
    }
  };
  const near = (p, d) => (x, y) => Math.hypot(x - p.x, y - p.y) <= d, midX = (cC.x + cH.x) / 2 + 0.08 * len, trunkId = x => (x > midX ? "chest" : "body"), TRUNK = bit("body", "chest"), NECK = bit("neck", "neck_top"), TAIL = bit("tail", "tail_mid", "tail_tip");
  const trunkBits = x => (Math.abs(x - midX) < 0.22 * len + 1 ? TRUNK : 0);
  const trunkLit = (x, y) => { const w = spine.where(x, y); return 0.1 - 0.85 * w.s * -1 * -1; };
  const coat = choose("coat", pick("plain", "plain", "belly", "stripes", "spots", "back")), second = yes(0.5) ? deep : toward(main0, pale, 0.5), cs = U(0.05, 0.12) * S + 1.2 * Q;
  const coated = (x, y) => { if (coat === "stripes") return Math.sin(x / cs * 2.4 + 2 * grain(x / cs / 3, y / cs / 3)) > 0.5 ? second : main0; if (coat === "spots") return grain(x / cs, y / cs) > 0.72 ? second : main0; if (coat === "back") return y < top + 0.5 * rc ? deep : main0; return main0; };
  /** plates of the belly side along a line: side > edge → pale, with dark lines between them */
  const step = Math.max(2.4 * Q, U(0.06, 0.13) * S), gap = Math.max(0.5 * Q, 0.22 * step), plated = (b, side, edge) => (x, y) => { const w = b.where(x, y); if (w.s * side < edge || of.plates === "none" || of.plates === "ruff") return coated(x, y); if (of.plates === "bands") { const q = w.t * b.all + 0.35 * w.s * side * step; if (q - Math.floor(q / step) * step < gap) return ink; } return plateC; };

  // ── wings: one shape, drawn twice ──
  const fingers = choose("fingers", pick(2, 3, 3, 3, 4, 4, 5)), pose = o.wings, K = {
    raised: () => ({ a: U(-168, -112), b: U(-122, -62), f0: U(140, 212), f1: U(88, 122), ua: 0.36, fa: 0.5 }),
    high: () => ({ a: U(-150, -95), b: U(-110, -62), f0: U(205, 268), f1: U(105, 150), ua: 0.34, fa: 0.42 }),
    spread: () => ({ a: U(-168, -118), b: U(-150, -85), f0: U(165, 245), f1: U(92, 125), ua: 0.34, fa: 0.45 }),
    half: () => ({ a: U(-175, -120), b: U(-95, -30), f0: U(160, 200), f1: U(112, 150), ua: 0.28, fa: 0.36 }),
    folded: () => ({ a: U(150, 215), b: U(-70, 10), f0: U(168, 190), f1: U(140, 166), ua: 0.16, fa: 0.2 }),
    down: () => ({ a: U(165, 215), b: U(140, 200), f0: U(105, 160), f1: U(70, 100), ua: 0.3, fa: 0.35 })
  }[pose]();
  K.fl = Array.from({ length: fingers }, (_, i) => (1 - 0.3 * Math.sin(i / Math.max(1, fingers - 1) * 1.6)) * U(0.8, 1.05) * (pose === "half" ? 0.85 : 1)); K.low = [U(0.1, 0.5), U(118, 178)]; K.scallop = U(0.08, 0.42); K.bow = U(-0.08, 0.12); K.arm = U(0.035, 0.085); K.claw = yes(0.5); K.light = yes(0.5) ? U(0.3, 1.1) : 0; K.lines = yes(0.8); K.m = Math.round(U(3, 6)); K.cov = U(0.16, 0.34); K.bones = yes(0.85); K.notch = U(0.05, 0.2); K.tipC = yes(0.4) ? dimmer(skinC, U(0.4, 0.8)) : skinC; K.armLine = yes(0.8); K.membraneLine = yes(0.9);
  const root = P(cC.x - U(-0.1, 0.7) * rc, cC.y - U(0.1, 0.75) * rc), rootB = P(root.x + tw * 0.6 + U(0.02, 0.16) * S, root.y - U(0, 0.1) * S);
  const wing = (side, base, { k = 1, rot = 0, flip = false, dim = 1 }) => {
    const id = `wing_${side}`, tipId = `${id}_tip`, dirOf = a => { const q = a + rot; return flip ? 180 - q : q; }, s = S * big * k, A1 = dirOf(K.a), A2 = dirOf(K.b), elbow = go(base, K.ua * s, A1), wrist = go(elbow, K.fa * s, A2), both = bit(id, tipId), ar = Math.max(0.9 * Q, K.arm * S * (0.6 + 0.4 * big) * k);
    const angle = i => dirOf(K.f0 + (K.f1 - K.f0) * (i / Math.max(1, fingers - 1))), ends = K.fl.map((l, i) => go(wrist, l * 0.95 * s, angle(i))), low = go(base, K.low[0] * s, dirOf(K.low[1])), keep = p => P(p.x, Math.min(p.y, G - 1));
    for (let i = 0; i < ends.length; i++) ends[i] = keep(ends[i]);
    if (pose === "folded" && !flip) { low.x = Math.max(low.x, cH.x); }
    bone[id] = base; bone[tipId] = wrist;
    const armB = bones(curve([[base, ar * 1.5], [elbow, ar * 1.15], [wrist, ar * 0.8]], 4)), arm = tubeOf(armB), armLit = (x, y) => 0.35 - 0.5 * Math.abs(armB.where(x, y).s), edge = (x, y) => { const w = armB.where(x, y); return Math.abs(w.d - w.r) < Math.max(1.1 * Q, 0.3 * ar) ? both : 0; };
    if (of.skin === "bat") {
      const p = [base, elbow, wrist, ends[0]], all = [...ends, low];
      all.slice(1).forEach((q, i) => { const a = all[i], c = mix(mix(a, q, 0.5), wrist, K.scallop); p.push(mix(mix(a, c, 0.55), wrist, 0.04), c, mix(mix(q, c, 0.55), wrist, 0.04), q); });
      const reach = Math.max(...ends.map(e => far(e, wrist)));
      put(tipId, (x, y) => (K.light ? toward(skinC, pale, clamp(K.light * (Math.hypot(x - wrist.x, y - wrist.y) / reach - 0.35), 0, 0.6)) : skinC), poly(...p.map(keep)), { dim, bits: edge, lit: (x, y) => 0.5 - 1.1 * (1 - Math.hypot(x - wrist.x, y - wrist.y) / reach), form: 0.4 * o.form });
      const fr = Math.max(0.55 * Q, 0.38 * ar);
      if (K.bones) ends.forEach((e, i) => { const m = go(mix(wrist, e, 0.5), K.bow * far(wrist, e), angle(i) + 90); put(tipId, boneC, tube(...curve([[wrist, fr * 1.25], [m, fr], [e, Math.max(0.4 * Q, fr * 0.5)]], 4)), { dim, line: K.lines && (i === 0 || s > 22 * Q), lit: () => 0.3 }); });
    } else {
      const m = K.m * 2, rim = [], d0 = dirOf(K.f0), d1 = dirOf(K.f1), L0 = K.fl[0] * 0.95 * s;
      for (let i = 0; i <= m; i++) { const t = i / m, c = t < 0.6 ? mix(wrist, elbow, t * 0.5) : mix(mix(wrist, elbow, 0.3), base, (t - 0.6) / 0.4), l = L0 * (1 - 0.5 * t), e = keep(go(c, l, d0 + (d1 - d0) * t)), nx = keep(go(c, l * (1 - K.notch), d0 + (d1 - d0) * (t + 0.5 / m))); rim.push(e); if (i < m) rim.push(nx); }
      const feather = (x, y) => { const a = Math.atan2(y - wrist.y, x - wrist.x) / RAD, q = ((a - d0) / ((d1 - d0) || 1) + 8) * m; return K.lines && q - Math.floor(q) < 0.2 && Math.hypot(x - wrist.x, y - wrist.y) > K.cov * s; }, lineC = dimmer(skinC, 0.62);
      put(tipId, (x, y) => (feather(x, y) ? lineC : Math.hypot(x - wrist.x, y - wrist.y) > 0.7 * L0 ? K.tipC : skinC), poly(base, elbow, wrist, ...rim), { dim, bits: (x, y) => { const w = armB.where(x, y); return w.d < w.r + 0.1 * s ? both : 0; }, form: 0.5 * o.form });
    }
    const fat = of.skin === "feather" ? tubeOf(bones(armB.p.map(p => [p, p.r * 1.5]))) : arm;
    put(id, armC, fat, { dim, lit: armLit, bits: (x, y) => edge(x, y) | (trunk(x, y) && side === "front" && Math.hypot(x - base.x, y - base.y) < ar * 2.2 ? bit("chest", "body") : 0) | (of.skin === "feather" ? both : 0), inked: K.armLine ? (x, y) => !(trunk(x, y) && o.limbs !== "drawn" && Math.hypot(x - base.x, y - base.y) < ar * 1.8) : () => false });
    if (K.claw && s > 16 * Q) put(id, hornC, tube([wrist, Math.max(0.7 * Q, 0.6 * ar)], [go(wrist, 1.7 * ar + 0.06 * s, dirOf(K.b) + (flip ? -55 : 55)), 0.4 * Q]), { dim, bits: () => both, plain: true });
  };
  const farWing = () => { if (!o.farSeen) { bone.wing_back = rootB; return; } const flip = pose === "spread"; wing("back", rootB, { k: U(0.66, 1), rot: flip ? U(-22, 22) : (yes(0.6) ? 1 : -0.5) * U(2, 34), flip, dim: o.far }); };
  const nearWing = () => wing("front", root, {});

  // ── tail ──
  const tl = of.tail * S, hairy = of.end === "hair", t0 = P(cH.x - rh * 0.62, cH.y - rh * (hairy ? 0.5 : U(-0.05, 0.35))), tr = Math.max(0.9 * Q, of.tr * rh), d0 = hairy ? U(110, 170) : U(138, 200), turnBy = hairy ? -U(5, 60) : yes(0.7) ? U(10, 150) : -U(0, 50), late = U(0.6, 2), tp = [[P(t0.x + rh * 0.5, t0.y - rh * 0.1), tr], [t0, tr * 0.98]], segs = 6;
  for (let i = 1; i <= segs; i++) { const t = i / segs, p = go(tp.at(-1)[0], tl / segs, d0 + turnBy * t ** late), rr = hairy ? tr * (1 + 1.6 * Math.sin(t * 2.4)) : tr * (1 - t) ** 0.8 + (of.end === "tuft" ? 0.02 : 0.014) * S; p.y = Math.min(p.y, G - 1 - Math.max(0.8 * Q, rr * 0.9)); tp.push([p, Math.max(0.8 * Q, rr)]); }
  const tailB = bones(curve(tp, 3)), tailF = tubeOf(tailB), tStart = clamp(rh * 0.5 / tailB.all, 0, 0.5), third = t => (t - tStart) / (1 - tStart), tailId = t => (third(t) < 1 / 3 ? "tail" : third(t) < 2 / 3 ? "tail_mid" : "tail_tip"), tailAt = tailB.at(tStart);
  const rootSize = Math.max(0.12 * S, tr * 0.8), paintTail = () => {
    const name = (x, y) => tailId(tailB.where(x, y).t), also = (x, y) => TAIL | (Math.hypot(x - tailAt.x, y - tailAt.y) < rootSize ? bit("body") : 0);
    if (scaly) ridgeOn(tailB, 1, tStart * 0.8, 0.93, () => "", name, also);
    put(name, hairy ? maneC : plated(tailB, -1, 0.35), tailF, { bits: also, lit: (x, y) => 0.1 + 0.7 * tailB.where(x, y).s });
    const e = tailB.at(1), d = e.dir, z = Math.max(1.4 * Q, U(0.06, 0.15) * S), q = { bits: () => TAIL };
    if (of.end === "spade") put("tail_tip", yes(0.5) ? skinC : ridgeC, poly(go(e, z * 0.3, d + 180), go(e, z, d + 110), go(e, z * 1.7, d), go(e, z, d - 110)), q);
    if (of.end === "blade") put("tail_tip", hornC, tube(...curve([[e, z * 0.45], [go(e, z * 1.2, d + 15), z * 0.5], [go(go(e, z * 1.2, d + 15), z * 1.6, d + 50), 0.4 * Q]], 3)), q);
    if (of.end === "spikes") for (const a of [-60, -20, 25, 65]) put("tail_tip", hornC, tube([e, z * 0.22], [go(e, z * 1.4, d + a), 0.35 * Q]), q);
    if (of.end === "club") put("tail_tip", ridgeC, oval(e, z * 1.1, z * 0.85, d), q);
    if (of.end === "tuft") put("tail_tip", maneC, oval(go(e, z * 0.3, d), z, z * 0.65, d), q);
  };
  /** spikes, fins or plates along a line, on the side `side` */
  const ridgeGap = Math.max(2.6 * Q, U(0.07, 0.2) * S), ridgeH = Math.max(1.5 * Q, U(0.04, 0.17) * S), ridgeLean = U(-10, 45), ridgeLine = yes(0.85);
  function ridgeOn(b, side, from, to, _, name, bits) {
    if (!["spikes", "fins", "plates"].includes(of.ridge)) return;
    if (of.ridge === "fins") { const q = []; for (let t = from; t <= to; t += 0.05) { const a = b.at(t); q.push([go(a, a.r * 0.9 + ridgeH * 0.45 * Math.sin(clamp((t - from) / (to - from), 0.05, 0.95) * 3.14), a.dir + side * 90), ridgeH * 0.5]); } if (q.length > 1) put(name, skinC, tube(...q), { bits, dim: 0.9 }); return; }
    for (let s = from * b.all + ridgeGap * 0.5; s < to * b.all; s += ridgeGap) {
      const a = b.at(s / b.all), back = a.dir + side * 90, h = ridgeH * (0.6 + 0.4 * Math.min(1, a.r / (0.12 * S))), c = go(a, a.r * 0.85, back), w = ridgeGap * (of.ridge === "plates" ? 0.55 : 0.36), id = name(c.x, c.y), e = go(c, h + 0.15 * a.r, back + side * b.lean * ridgeLean);
      put(() => id, ridgeC, of.ridge === "plates" ? oval(go(c, h * 0.4, back), w, h * 0.75, a.dir) : poly(go(c, w, a.dir), e, go(c, w, a.dir + 180)), { bits: () => (bits ? bits(c.x, c.y) : 0), line: ridgeLine });
    }
  }
  // (which way spikes lean: backwards)
  tailB.lean = 1; neckB.lean = -1; spine.lean = -1;

  // ── legs ──
  const LEG = { ff: ["fore", "front"], fb: ["fore", "back"], hf: ["hind", "front"], hb: ["hind", "back"] }, arcBack = yes(0.6);
  const paintLeg = (k, q) => {
    const [pair, side] = LEG[k], upId = `${pair}_upper_${side}`, lo = `${pair}_lower_${side}`, farSide = side === "back", dim = farSide ? o.far : 1, fr = pair === "fore", kr = th * (fr ? 1 : 1.05), ur = Math.max(th * 1.25, fr ? 0.3 * rc * (0.6 + 5 * of.thick) : 0.46 * rh * (0.6 + 5 * of.thick)), sr = fr ? 0.44 * rc : 0.62 * rh;
    const toe = th * of.foot, sole = Math.max(0.9 * Q, toe * 0.55), an = P(q.foot.x, q.foot.y - sole), ankle = P(q.foot.x - 0.1 * th, q.foot.y - sole * 1.4), LB = bit(upId, lo);
    const foot = of.feet === "hoof" ? poly(P(an.x - toe * 0.75, q.foot.y - sole * 1.5), P(an.x + toe * 0.75, q.foot.y - sole * 1.5), P(an.x + toe * 1.15, q.foot.y), P(an.x - toe * 0.85, q.foot.y)) : tube([P(an.x - toe * 0.35, an.y), sole], [P(an.x + toe * 1.35, an.y + sole * 0.15), sole * 0.85]);
    const shin = tube([q.knee, kr], [ankle, kr * 0.82]), upper = tube([q.sh, sr], [q.elbow, ur], [q.knee, kr]), knee = near(q.knee, kr + 0.1 * leg + 0.8 * Q), told = !farSide && /drawn|open/.test(o.limbs), a = fr ? (arcBack ? -1 : 1) : 1, col = plated(bones([[P(0, -9), 1], [P(0, -8), 1]]), 1, 1e9);
    const inked = farSide ? null : { drawn: null, open: (x, y) => !trunk(x, y) || y > q.sh.y + 0.1 * sr, arc: (x, y) => !trunk(x, y) || (y > q.sh.y - 0.2 * sr && (x - (y < q.elbow.y ? mix(q.sh, q.elbow, clamp((y - q.sh.y) / Math.max(1, q.elbow.y - q.sh.y), 0, 1)).x : q.elbow.x)) * a > 0) }[o.limbs] ?? ((x, y) => !trunk(x, y));
    put(lo, col, any(shin, foot), { dim, bits: (x, y) => (knee(x, y) ? LB : 0), lit: (x, y) => 0.35 - 0.12 * Math.abs(x - q.knee.x) / kr - (farSide ? 0.3 : 0), soft: farSide });
    put(upId, col, upper, { dim, soft: !told, inked: o.limbs === "drawn" ? null : inked, bits: (x, y) => (knee(x, y) ? LB : 0) | (!farSide && trunk(x, y) && (!told || !lw || y < q.sh.y + 0.3 * sr) ? TRUNK : 0), lit: (x, y) => (trunk(x, y) && !told ? trunkLit(x, y) + (o.limbs === "lit" && Math.hypot(x - q.sh.x, y - q.sh.y - sr * 0.3) < sr * 0.75 ? 0.8 : 0) : 0.35 - 0.8 * (y - q.sh.y) / Math.max(1, q.knee.y - q.sh.y)) });
    if (of.feet === "hoof") put(lo, deep, only(foot, (x, y) => y > q.foot.y - sole * 1.2), { dim, line: false, over: true });
    else if (T > 30) for (const d of toes) put(lo, hornC, tube([P(an.x + toe * d, q.foot.y - 0.9 * Q), Math.max(0.6 * Q, 0.018 * S)]), { line: false, plain: true, dim: farSide ? Math.max(0.6, o.far) : 1 });
  };
  const toes = pick([0.9, 1.6], [0.1, 0.9, 1.6], [0.3, 1.5], []);

  // ── back to front ──
  const tailFront = yes(0.06);
  farWing();
  const farLegs = () => { paintLeg("hb", hb); if (!two) paintLeg("fb", fb); };
  if (tailFront) farLegs(); else if (yes(0.5)) { paintTail(); farLegs(); } else { farLegs(); paintTail(); }
  const neckId = (x, y) => (neckB.where(x, y).t < nHalf ? "neck" : "neck_top"), baseAt = neckB.at(nStart), neckBits = (x, y) => NECK | (neckB.where(x, y).t < nStart + 0.12 || trunk(x, y) ? bit("chest") : 0);
  const trunkCol = plated(spine, 1, scaly ? U(0.35, 0.7) : 0.6), paintTrunk = () => {
    if (scaly) ridgeOn(spine, -1, 0.02, 0.8, null, x => trunkId(x), x => trunkBits(x) | (x < cH.x ? bit("tail") : 0));
    put((x) => trunkId(x), trunkCol, trunk, { bits: x => trunkBits(x), lit: (x, y) => { const w = spine.where(x, y); return 0.15 - 0.85 * w.s; } });
  };
  const ridgeNeck = yes(0.9), paintNeck = () => {
    if (scaly && ridgeNeck) ridgeOn(neckB, -1, nStart * 1.2, 0.96, null, neckId, neckBits);
    put((x, y) => (neckB.where(x, y).t < nStart * 0.75 && trunk(x, y) ? "chest" : neckId(x, y)), plated(neckB, 1, 0.12), neckF, { bits: neckBits, inked: neckInk, lit: (x, y) => 0.2 - 0.6 * neckB.where(x, y).s });
    if (of.plates === "ruff") put(neckId, pale, oval(P(nb.x + rc * 0.35, nb.y + rc * 0.3), rc * U(0.4, 0.6), rc * U(0.5, 0.8), U(-20, 30)), { soft: true, bits: () => NECK | bit("chest") });
    if (of.ridge === "mane") { const q = [0.35, 0.55, 0.75, 1].map((t, i) => { const a = neckB.at(Math.max(t, nStart)); return [go(a, a.r * 0.8, a.dir - 90), U(0.03, 0.08) * S]; }); put(neckId, maneC, tube(...curve(q, 3)), { bits: (x, y) => NECK | (neckB.where(x, y).t > 0.85 ? bit("head") : 0) | (trunk(x, y) ? bit("chest") : 0) }); }
  }, neckInk = yes(0.3) ? null : (x, y) => !trunk(x, y);
  if (yes(0.25)) { paintNeck(); paintTrunk(); } else { paintTrunk(); paintNeck(); }
  if (tailFront) paintTail();
  // muscles: dark and light lines inside
  for (let i = 0; i < o.creases; i++) { const b = pick(spine, spine, neckB, tailB), a = b.at(U(0.1, 0.9)), s = U(-0.7, 0.7), p = go(a, a.r * s, a.dir + 90), d = U(0, 360), l = U(0.08, 0.28) * S, q = curve([[p, 0.5 * Q], [go(p, l * 0.5, d), U(0.5, 0.9) * Q], [go(go(p, l * 0.5, d), l * 0.5, d + U(-60, 60)), 0.4 * Q]], 3), f = tube(...q), c = yes(0.75) ? ink : toward(main0, pale, 0.3); for (let y = Math.max(0, Math.floor(f.box[1])); y <= Math.min(G - 1, f.box[3]); y++) for (let x = Math.max(0, Math.floor(f.box[0])); x <= Math.min(W - 1, f.box[2]); x++) if (main[y * W + x] && main[y * W + x] <= L.tail_tip && f(x + 0.5, y + 0.5)) rgb.set(c, (y * W + x) * 3); }
  const early = yes(pose === "folded" ? 0.25 : 0.4);   // the near wing before the near legs
  if (early) nearWing();
  if (two) paintLeg("hf", hf); else if (yes(0.5)) { paintLeg("hf", hf); paintLeg("ff", ff); } else { paintLeg("ff", ff); paintLeg("hf", hf); }
  if (!early) nearWing();
  // ── head ──
  const crown = go(hc, hr * 0.7, along - 120), HB = (x, y) => (Math.hypot(x - nape.x, y - nape.y) < Math.max(1.4 * Q, hr * 0.6) ? bit("neck_top") : 0), hornL = Math.max(2.5 * Q, hr * U(0.9, 3.4)), hornW = Math.max(0.8 * Q, hr * U(0.16, 0.34)), hornA = U(-35, 12), hornB = U(-40, 45), hornCount = of.horns === "many" ? 3 : 1;
  const horn = farSide => {
    const d = farSide ? Math.max(0.5, o.far) : 1, p = farSide ? P(crown.x + hr * 0.35 + tw * 0.1, crown.y - hr * 0.05) : crown, opt = { dim: d, lit: (x, y) => 0.3 };
    if (of.horns === "none") return;
    if (of.horns === "ears") { const a = along - 110 - 10 * hornA / 35, l = hr * 1.2; return put("head", main0, poly(go(p, l * 0.35, a + 90), go(p, l, a), go(p, l * 0.35, a - 90)), { ...opt, soft: !farSide }); }
    if (of.horns === "unicorn") return farSide ? null : put("head", hornC, tube([go(hc, hr * 0.85, along - 70), hornW], [go(hc, hr * 0.85 + hornL, along - 62), 0.4 * Q]), opt);
    for (let i = 0; i < hornCount; i++) { const a = (of.horns === "up" ? along - 110 : along - 165) + hornA + i * 28, q = go(P(p.x - i * 0.1 * hr, p.y + i * 0.5 * hr), 0, 0), l = (of.horns === "small" ? 0.5 : 1) * hornL * (1 - 0.3 * i), m = go(q, l * 0.5, a), e = go(m, l * 0.5, a + (of.horns === "curl" ? 2.2 : 1) * hornB); put("head", hornC, tube(...curve([[q, hornW], [m, hornW * 0.75], [e, 0.4 * Q]], 4)), opt); }
  };
  horn(true);
  const beak = /griffin/.test(o.sort), shut = o.mouth !== "open", gape = shut ? U(0, 4) : U(12, 42), jawL = ml * U(0.7, 0.98), jc = go(go(hc, hr * 0.15, along), hr * 0.42, along + 90), jr = Math.max(0.8 * Q, mr * U(0.45, 0.75)), jt = go(jc, jawL, along + gape), jawTip = P(jt.x, Math.min(jt.y, G - jr - 1)), hasJaw = !(o.sort === "pegasus" || o.sort === "stagwing") && ml > 4.5 * Q, jawId = hasJaw ? "jaw" : "head", JB = (x, y) => (Math.hypot(x - jc.x, y - jc.y) < Math.max(1.6 * Q, 0.5 * hr) || shut && !lw || T < 34 ? bit("head", "jaw") : 0), inM = pick([130, 30, 44], [60, 14, 24], [170, 60, 70]), beakC = pick([226, 170, 50], [200, 190, 180], [90, 80, 80]);
  const jawF = beak ? poly(go(jc, jr, along - 90), jawTip, go(jc, jr * 1.2, along + 90)) : tube([jc, jr * 1.15], [jawTip, jr * 0.85]);
  if (!shut && yes(0.6)) put("head", inM, poly(jc, go(jc, jawL * 0.8, along + gape), go(mc, ml * 0.8, along)), { line: false, plain: true, bits: () => bit("head", "jaw") });
  put(jawId, beak ? beakC : of.plates === "none" || yes(0.5) ? main0 : plateC, jawF, { bits: JB, lit: () => -0.1 });
  if (!shut && yes(0.4)) put(jawId, [190, 70, 80], tube([go(jc, jawL * 0.4, along + gape - 12), 0.5 * Q], [go(jc, jawL * 0.9, along + gape - 12), 0.5 * Q]), { line: false, plain: true, bits: () => bit("head", "jaw") });
  const brow = go(hc, hr * 0.9, along - 55), skull = oval(hc, hr, hr * U(0.8, 1)), snout = beak ? poly(go(hc, hr * 0.75, along - 60), go(mc, ml * 0.75, along - 18), go(go(mc, ml, along), mr * 0.9, along + 90), go(mc, ml * 0.6, along + 8), go(hc, hr * 0.6, along + 50)) : tube([mc, hr * 0.72], [mix(mc, tip, 0.6), mr * 1.05], [tip, mr]);
  if (beak) { put("head", beakC, snout, { bits: HB }); put("head", yes(0.5) ? main0 : pale, skull, { bits: HB, soft: true }); } else put("head", coated, any(skull, snout), { bits: (x, y) => HB(x, y) | (hasJaw && Math.hypot(x - jc.x, y - jc.y) < 1.6 * Q + 0.2 * hr ? bit("jaw") : 0), lit: (x, y) => 0.4 - 0.9 * (y - hc.y) / hr });
  if (scaly && yes(0.5)) { const m = Math.round(U(1, 3)); for (let i = 0; i < m; i++) { const p = go(hc, hr * 0.7, along + 110 + i * 30), l = hr * U(0.5, 1.2); put("head", yes(0.6) ? hornC : skinC, tube([p, hornW * 0.7], [go(p, l, along + 165 + i * 12), 0.4 * Q]), { bits: HB }); } }
  if (T > 40 && yes(0.4) && !beak) put("head", main0, oval(go(tip, mr * 0.5, along - 90), mr * 0.7, mr * 0.5, along), { soft: true });
  const er = Math.max(0.65 * Q, hr * U(0.1, 0.2)), eye = go(go(hc, hr * U(0.15, 0.5), along), hr * U(0.05, 0.35), along - 90);
  if (yes(0.5) && T > 40) put("head", ink, oval(eye, er * 2, er * 1.5), { line: false, plain: true, over: true });
  put("head", pick([22, 18, 26], hsv(U(0, 60), 0.85, 1), hsv(U(0, 360), 0.8, 1), [235, 50, 45]), oval(eye, er * 1.1), { line: false, plain: true, over: true });
  horn(false);

  // ── made messy ──
  const near4 = i => [i - 1, i + 1, i - W, i + W];
  if (o.gloom) for (let i = W; i < n - W; i++) if (main[i] && !drawn[i] && main[i] < L.wing_front) { const y = (i / W) | 0, x = i % W, s = (y - top) / S + 0.5 * (grain(x / (4 * Q), y / (4 * Q)) - 0.5), k = clamp((s - (1.1 - 0.7 * o.gloom)) * 2.5, 0, 0.8) * o.gloom; if (k > 0) rgb.set(toward([...rgb.subarray(i * 3, i * 3 + 3)], ink, k), i * 3); }
  if (o.messy && lw) {
    const add = [], cut = [];
    for (let i = W + 1; i < n - W - 1; i++) { const q = noise[(i * 29 + 7) & 4095], out = near4(i).some(j => !main[j]); if (drawn[i] && out && q < 0.08 * o.messy) cut.push(i); else if (main[i] && !drawn[i] && q < 0.14 * o.messy && near4(i).some(j => drawn[j])) add.push([i, 0]); else if (main[i] && !drawn[i] && q > 1 - 0.25 * o.messy && near4(i).some(j => drawn[j])) add.push([i, 0.5]); }
    for (const i of cut) { const j = near4(i).find(k => main[k] && !drawn[k]); if (j !== undefined) { rgb.set(toward([...rgb.subarray(j * 3, j * 3 + 3)], ink, 0.35), i * 3); drawn[i] = 0; } }
    for (const [i, t] of add) { rgb.set(toward(ink, [...rgb.subarray(i * 3, i * 3 + 3)], t), i * 3); if (!t) drawn[i] = 1; }
  }
  // where no line says how far up into the body a near leg goes, that is a matter of taste
  for (const [k, q] of two ? [["hf", hf]] : [["ff", ff], ["hf", hf]]) if (!(lw && /drawn|open/.test(o.limbs))) { const R = k === "ff" ? 0.44 * rc : 0.62 * rh, zone = tube([q.sh, R * 1.2 + Q], [q.elbow, R * 0.9 + Q], [q.knee, th * 1.2 + Q]), u = bit(`${LEG[k][0]}_upper_front`); for (let y = Math.max(0, Math.floor(zone.box[1])); y < Math.min(Hh, zone.box[3]); y++) for (let x = Math.max(0, Math.floor(zone.box[0])); x < Math.min(W, zone.box[2]); x++) { const i = y * W + x; if ((main[i] === L.body || main[i] === L.chest) && zone(x + 0.5, y + 0.5)) ok[i] |= u; } }
  for (const [k, q] of [["ff", ff], ["fb", fb], ["hf", hf], ["hb", hb]]) if (q.foot.y - q.knee.y < Math.max(4 * Q, 0.16 * (q.foot.y - q.sh.y))) { const b = bit(`${LEG[k][0]}_upper_${LEG[k][1]}`, `${LEG[k][0]}_lower_${LEG[k][1]}`); for (let i = 0; i < n; i++) if ((b >> main[i]) & 1) ok[i] |= b; }
  // between the heel and half the height of the leg either half is right
  for (const [k, q] of two ? [["hf", hf], ["hb", hb]] : [["ff", ff], ["fb", fb], ["hf", hf], ["hb", hb]]) { const b = bit(`${LEG[k][0]}_upper_${LEG[k][1]}`, `${LEG[k][0]}_lower_${LEG[k][1]}`), half = q.foot.y - 0.5 * (q.foot.y - q.sh.y) - 0.04 * S; for (let i = 0; i < n; i++) if ((b >> main[i]) & 1 && ((i / W) | 0) + 0.5 > half && ((i / W) | 0) + 0.5 < q.knee.y + 0.5 * th) ok[i] |= b; }
  // an outline may belong to any part it touches
  const own = ok.slice(), ro = Math.max(1, lw);
  for (let i = 0; i < n; i++) if (main[i] && (drawn[i] || 0.3 * rgb[i * 3] + 0.59 * rgb[i * 3 + 1] + 0.11 * rgb[i * 3 + 2] < 22)) { const x = i % W, y = (i / W) | 0; for (let b = -ro; b <= ro; b++) for (let a = -ro; a <= ro; a++) if (Math.abs(a) + Math.abs(b) <= ro && x + a >= 0 && x + a < W && y + b >= 0 && y + b < Hh && main[i + b * W + a]) ok[i] |= own[i + b * W + a]; }
  return finish({ rgb, main, ok, W, Hh, Q, bone, o, r, ends: { rump: cH, back: P(midX, (cC.y + cH.y) / 2 - 0.1 * rc), neck: baseAt, neck_top: neckB.at(nHalf), head: go(nape, hr * 0.15, along), jaw: hasJaw ? jc : null, tail: tailAt, ...Object.fromEntries((two ? [["hf", hf], ["hb", hb]] : [["ff", ff], ["fb", fb], ["hf", hf], ["hb", hb]]).flatMap(([k, q]) => { const [pair, side] = LEG[k], fr = pair === "fore"; return [[`${fr ? "shoulder" : "hip"}_${side}`, q.sh], [`${fr ? "knee" : "hock"}_${side}`, q.knee], [`${fr ? "hand" : "foot"}_${side}`, P(q.foot.x, q.foot.y - Q)]]; })) } });
}

/** Q × Q painted pixels → one, the biggest piece only, few colours, cut to what is there */
function finish({ rgb, main, ok, W, Hh, Q, bone, ends, o, r }) {
  // (the ground row: G is even for Q = 2 or the last row is lost)
  const w1 = Math.floor(W / Q), h1 = Math.floor(Hh / Q), N = w1 * h1, M = new Uint8Array(N), K = new Uint32Array(N), rgba = new Uint8ClampedArray(N * 4), cnt = new Uint16Array(64);
  for (let y = 0; y < h1; y++) for (let x = 0; x < w1; x++) {
    const i = y * w1 + x;
    if (Q === 1) { M[i] = main[i]; K[i] = ok[i]; if (M[i]) rgba.set([rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2], 255], i * 4); continue; }
    cnt.fill(0); let k = 0, best = 0, a = 0, b = 0, c = 0, any = 0;
    for (let q = 0; q < Q * Q; q++) { const j = (y * Q + ((q / Q) | 0)) * W + x * Q + q % Q, l = main[j]; if (!l) continue; k++; cnt[l]++; if (cnt[l] > cnt[best] || !best) best = l; any |= ok[j]; a += rgb[j * 3]; b += rgb[j * 3 + 1]; c += rgb[j * 3 + 2]; }
    if (2 * k < Q * Q) continue;
    M[i] = best; K[i] = any; rgba.set([a / k, b / k, c / k, 255], i * 4);
  }
  // the biggest piece only
  const seen = new Uint8Array(N), all = [];
  for (let s = 0; s < N; s++) if (M[s] && !seen[s]) { const px = [s]; seen[s] = 1; for (let a = 0; a < px.length; a++) { const x = px[a] % w1, y = (px[a] / w1) | 0; for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) if (x + c >= 0 && x + c < w1 && y + b >= 0 && y + b < h1) { const j = px[a] + b * w1 + c; if (M[j] && !seen[j]) { seen[j] = 1; px.push(j); } } } all.push(px); }
  all.sort((a, b) => b.length - a.length);
  for (const px of all.slice(1)) for (const i of px) { M[i] = 0; K[i] = 0; rgba.fill(0, i * 4, i * 4 + 4); }
  if (o.colors) reduce(rgba, M, o.colors);
  let x0 = w1, y0 = h1, x1 = 0, y1 = 0;
  for (let i = 0; i < N; i++) if (M[i]) { const x = i % w1, y = (i / w1) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const w = x1 - x0 + 1, h = y1 - y0 + 1, f = { w, h, rgba: new Uint8ClampedArray(w * h * 4) }, m = new Uint8Array(w * h), k = new Uint32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const s = (y + y0) * w1 + x + x0, i = y * w + x; m[i] = M[s]; k[i] = K[s]; f.rgba.set(rgba.subarray(s * 4, s * 4 + 4), i * 4); }
  const at = p => ({ x: p.x / Q - x0, y: p.y / Q - y0 });
  return { f, main: m, ok: k, bones: Object.fromEntries(Object.entries({ ...ends, ...bone }).filter(([, p]) => p).map(([id, p]) => [id, at(p)])), what: o };
}
/** median cut: not more than k colours */
function reduce(rgba, main, k) {
  const px = [];
  for (let i = 0; i < main.length; i++) if (main[i]) px.push(i);
  const boxes = [px];
  while (boxes.length < k) {
    let best = -1, bv = 0, ch = 0;
    boxes.forEach((b, j) => { if (b.length < 2) return; for (let c = 0; c < 3; c++) { let lo = 255, hi = 0; for (const i of b) { const v = rgba[i * 4 + c]; if (v < lo) lo = v; if (v > hi) hi = v; } const s = (hi - lo) * Math.sqrt(Math.sqrt(b.length)); if (hi > lo && s > bv) { bv = s; best = j; ch = c; } } });
    if (best < 0) break;
    const b = boxes[best].sort((p, q) => rgba[p * 4 + ch] - rgba[q * 4 + ch] || p - q), lo = rgba[b[0] * 4 + ch], hi = rgba[b.at(-1) * 4 + ch], m = (lo + hi) / 2, at = clamp(b.findIndex(i => rgba[i * 4 + ch] > m), 1, b.length - 1);
    boxes.splice(best, 1, b.slice(0, at), b.slice(at));
  }
  for (const b of boxes) { const s = [0, 0, 0]; for (const i of b) for (let c = 0; c < 3; c++) s[c] += rgba[i * 4 + c]; for (const i of b) for (let c = 0; c < 3; c++) rgba[i * 4 + c] = s[c] / b.length; }
}

/** how much of it is right. worst: the biggest share of the picture that went from one part to one other */
export function dragonScore(g, lab) {
  const { main, ok } = g, wrong = new Map(), count = new Array(dragon.parts.length + 1).fill(0);
  let all = 0, right = 0;
  for (let i = 0; i < main.length; i++) { if (!main[i]) continue; all++; count[main[i]]++; if ((ok[i] >>> lab[i]) & 1) right++; else { const k = main[i] * 64 + lab[i]; wrong.set(k, (wrong.get(k) || 0) + 1); } }
  const t = [...wrong].sort((a, b) => b[1] - a[1])[0];
  return { all: right / all, worst: t ? t[1] / all : 0, at: t ? `${dragon.parts[(t[0] >> 6) - 1].id} → ${dragon.parts[(t[0] & 63) - 1]?.id}` : "", wrong, count };
}
