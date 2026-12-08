/**
 * Made-up four-legged animals (side view, facing right) whose parts are known: wolf, dog, fox, cats, lion, horse, deer, goat, ram, bull, boar, pig, bear, lizard, rat and
 * mixtures of them, 16 to 130 pixels high, standing or in a step, with and without outline, flat and shaded, few and many colours, with mane, horns, stripes, saddle …
 * They are drawn back to front out of tubes with a lot of chance in them, and made messy at the end the way pictures of an image model are (uneven outline, dithering,
 * mixed colours at the edges, dark places). Used in two ways: the net of shared/bodies/beast.js was trained on them (tools/seer), and the cut is tried on many it has never seen.
 *
 *   beastFigure(seed, want) → { f: frame, main: labels (shared/bodies/beast.js parts), ok: accepted labels as bits, bones: joints, what }
 *                             `want` fixes any of the choices: { S: 24, sort: "horse", line: 0, horns: "antlers", … }
 *   beastScore(figure, labels) → { all: share of the pixels with an accepted part, worst: biggest mistake of one part for another as a share, at }
 *   SORTS, STRANGE: the animals; the strange ones are never drawn unless asked for (and nothing was trained or tuned on them)
 */
import { beast } from "../../shared/bodies/beast.js";
import { frameFromRegion } from "../../shared/character.js";

const L = Object.fromEntries(beast.parts.map((p, i) => [p.id, i + 1]));
const rng = seed => { seed = (seed * 2654435761 + 12345) >>> 0; return () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const hsv = (h, s, v) => { h = ((h % 360) + 360) % 360; const f = n => { const k = (n + h / 60) % 6; return 255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))); }; return [f(5), f(3), f(1)]; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mix = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }), P = (x, y) => ({ x, y });
/** from a point: l far in the direction a (degrees, 0 = forward, 90 = down) */
const go = (p, l, a) => P(p.x + l * Math.cos(a * Math.PI / 180), p.y + l * Math.sin(a * Math.PI / 180));

// ─── shapes: (x, y) → inside?, with the box they lie in ───
const boxed = (f, x0, y0, x1, y1) => { f.box = [x0, y0, x1, y1]; return f; };
/** a tube through points with a radius at each */
const tube = (...q) => {
  const p = q.map(([c, r]) => ({ ...c, r }));
  return boxed((x, y) => {
    for (let i = 0; i < Math.max(1, p.length - 1); i++) {
      const a = p[i], b = p[i + 1] || a, vx = b.x - a.x, vy = b.y - a.y, k = clamp(((x - a.x) * vx + (y - a.y) * vy) / (vx * vx + vy * vy || 1), 0, 1), dx = x - a.x - k * vx, dy = y - a.y - k * vy, r = a.r + (b.r - a.r) * k;
      if (dx * dx + dy * dy <= r * r) return true;
    }
    return false;
  }, Math.min(...p.map(a => a.x - a.r)), Math.min(...p.map(a => a.y - a.r)), Math.max(...p.map(a => a.x + a.r)), Math.max(...p.map(a => a.y + a.r)));
};
const oval = (c, rx, ry = rx, t = 0) => { const s = Math.sin(t * Math.PI / 180), q = Math.cos(t * Math.PI / 180), m = Math.max(rx, ry); return boxed((x, y) => { const u = x - c.x, v = y - c.y; return ((u * q + v * s) / rx) ** 2 + ((v * q - u * s) / ry) ** 2 <= 1; }, c.x - m, c.y - m, c.x + m, c.y + m); };
const poly = (...p) => boxed((x, y) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i].y > y) !== (p[j].y > y) && x < (p[j].x - p[i].x) * (y - p[i].y) / (p[j].y - p[i].y) + p[i].x) c = !c; return c; }, Math.min(...p.map(a => a.x)), Math.min(...p.map(a => a.y)), Math.max(...p.map(a => a.x)), Math.max(...p.map(a => a.y)));
const any = (...s) => boxed((x, y) => s.some(f => f(x, y)), ...[0, 1].map(k => Math.min(...s.map(f => f.box[k]))), ...[2, 3].map(k => Math.max(...s.map(f => f.box[k]))));
const only = (f, g) => boxed((x, y) => f(x, y) && g(x, y), ...f.box);

/**
 * In shares of the height at the shoulders: leg = free leg under the chest, len = shoulder to hip, loin = how deep the body is in the middle (of the chest), rump = height of the croup,
 * hind = size of the hindquarters (of the chest), neck: length, up: its direction, nr: thickness; head: size of the skull, muz: length of the muzzle, mr: its thickness, nod: head down (degrees);
 * thick: legs, foot: size of the paw. Then what may be on it.
 */
const A = {
  wolf: { leg: [0.46, 0.58], len: [0.72, 0.98], loin: [0.58, 0.85], rump: [0.9, 1], hind: [0.75, 0.95], neck: [0.2, 0.36], up: [-60, -15], nr: [0.13, 0.19], head: [0.115, 0.16], muz: [0.16, 0.26], mr: [0.045, 0.075], nod: [0, 28], thick: [0.04, 0.065], foot: [1, 1.5], feet: "paw", ears: ["point"], tail: ["brush", "brush", "behind", "brushUp", "low"], horns: [null], mane: [null, null, "ruff", "bristle"], fur: [0, 0.03], coat: ["plain", "belly", "belly", "back", "ridge", "socks", "legs"], col: "fur" },
  dog: { leg: [0.36, 0.56], len: [0.6, 1.15], loin: [0.65, 0.98], rump: [0.92, 1.02], hind: [0.75, 1], neck: [0.15, 0.36], up: [-75, -30], nr: [0.11, 0.18], head: [0.13, 0.22], muz: [0.08, 0.22], mr: [0.055, 0.095], nod: [0, 30], thick: [0.045, 0.08], foot: [1, 1.5], feet: "paw", ears: ["point", "flop", "flop", "fold"], tail: ["up", "curl", "low", "brushUp", "stub"], horns: [null], mane: [null], fur: [0, 0.02], coat: ["plain", "belly", "patch", "spots", "socks", "back"], col: "fur" },
  fox: { leg: [0.42, 0.56], len: [0.75, 1.05], loin: [0.65, 0.9], rump: [0.93, 1.02], hind: [0.75, 0.95], neck: [0.16, 0.3], up: [-60, -25], nr: [0.11, 0.17], head: [0.14, 0.21], muz: [0.16, 0.27], mr: [0.03, 0.055], nod: [0, 25], thick: [0.035, 0.055], foot: [1, 1.4], feet: "paw", ears: ["point", "big"], tail: ["brush", "bush", "behind", "bushUp"], horns: [null], mane: [null, "ruff"], fur: [0, 0.03], coat: ["fox", "fox", "belly", "socks", "legs"], col: "fur" },
  cat: { leg: [0.36, 0.52], len: [0.8, 1.2], loin: [0.75, 1], rump: [0.95, 1.1], hind: [0.85, 1.1], neck: [0.1, 0.22], up: [-60, -20], nr: [0.11, 0.17], head: [0.15, 0.24], muz: [0.02, 0.07], mr: [0.07, 0.1], nod: [0, 20], thick: [0.045, 0.075], foot: [1, 1.5], feet: "paw", ears: ["point", "point", "round"], tail: ["cat", "catUp", "catLow"], horns: [null], mane: [null], fur: [0, 0.015], coat: ["plain", "belly", "stripes", "stripes", "spots", "socks"], col: "fur" },
  lion: { leg: [0.4, 0.52], len: [0.85, 1.15], loin: [0.75, 0.95], rump: [0.9, 1], hind: [0.8, 1], neck: [0.14, 0.26], up: [-45, -10], nr: [0.15, 0.2], head: [0.14, 0.19], muz: [0.05, 0.12], mr: [0.08, 0.1], nod: [5, 25], thick: [0.055, 0.08], foot: [1.1, 1.6], feet: "paw", ears: ["round"], tail: ["tuft", "cat", "catLow"], horns: [null], mane: ["lion", "lion", null], fur: [0, 0.02], coat: ["plain", "belly", "stripes", "spots"], col: "fur" },
  horse: { leg: [0.52, 0.62], len: [0.68, 0.88], loin: [0.8, 0.98], rump: [0.95, 1.02], hind: [0.85, 1.02], neck: [0.36, 0.56], up: [-68, -35], nr: [0.11, 0.17], head: [0.095, 0.135], muz: [0.2, 0.3], mr: [0.05, 0.075], nod: [30, 65], thick: [0.038, 0.06], foot: [0.9, 1.4], feet: "hoof", ears: ["point", "small"], tail: ["hair"], horns: [null, null, null, "unicorn"], mane: ["horse"], fur: [0, 0.01], coat: ["plain", "plain", "socks", "spots", "patch", "legs"], col: "fur" },
  deer: { leg: [0.54, 0.64], len: [0.66, 0.9], loin: [0.75, 0.92], rump: [0.95, 1.04], hind: [0.8, 1], neck: [0.32, 0.52], up: [-72, -38], nr: [0.075, 0.12], head: [0.085, 0.12], muz: [0.13, 0.22], mr: [0.035, 0.055], nod: [12, 40], thick: [0.026, 0.042], foot: [0.9, 1.3], feet: "hoof", ears: ["leaf"], tail: ["stub", "flag"], horns: ["antlers", "antlers", "spike", null], mane: [null, "ruff"], fur: [0, 0.015], coat: ["belly", "plain", "spots", "legs"], col: "fur" },
  goat: { leg: [0.42, 0.56], len: [0.66, 0.9], loin: [0.88, 1.05], rump: [0.95, 1.04], hind: [0.85, 1], neck: [0.18, 0.34], up: [-70, -30], nr: [0.09, 0.15], head: [0.1, 0.15], muz: [0.12, 0.2], mr: [0.045, 0.07], nod: [20, 50], thick: [0.034, 0.055], foot: [0.9, 1.3], feet: "hoof", ears: ["leaf", "small"], tail: ["stub", "flag"], horns: ["back", "back", "spike", "ram"], mane: [null, "beard"], fur: [0, 0.03], coat: ["plain", "patch", "belly", "legs"], col: "fur" },
  ram: { leg: [0.3, 0.46], len: [0.6, 0.85], loin: [0.95, 1.08], rump: [0.95, 1.02], hind: [0.95, 1.05], neck: [0.06, 0.18], up: [-55, -15], nr: [0.14, 0.2], head: [0.12, 0.18], muz: [0.1, 0.17], mr: [0.055, 0.085], nod: [20, 50], thick: [0.035, 0.06], foot: [0.9, 1.3], feet: "hoof", ears: ["leaf", "small"], tail: ["stub"], horns: ["ram", "ram", null], mane: [null], fur: [0.02, 0.05], coat: ["wool", "wool", "plain"], col: "fur" },
  bull: { leg: [0.36, 0.5], len: [0.8, 1.05], loin: [0.88, 1.04], rump: [0.86, 1], hind: [0.75, 0.98], neck: [0.1, 0.26], up: [-35, 10], nr: [0.16, 0.24], head: [0.12, 0.17], muz: [0.12, 0.2], mr: [0.07, 0.1], nod: [25, 60], thick: [0.045, 0.07], foot: [0.9, 1.4], feet: "hoof", ears: ["leaf", "small"], tail: ["whip", "tuft"], horns: ["bull", "bull", "bull", null], mane: [null, null, "hump"], fur: [0, 0.03], coat: ["plain", "patch", "patch", "belly", "legs"], col: "fur" },
  boar: { leg: [0.2, 0.4], len: [0.7, 1.05], loin: [0.9, 1.05], rump: [0.8, 0.98], hind: [0.78, 1], neck: [0, 0.08], up: [-10, 25], nr: [0.2, 0.28], head: [0.16, 0.24], muz: [0.18, 0.32], mr: [0.06, 0.1], nod: [8, 35], thick: [0.04, 0.07], foot: [0.9, 1.3], feet: "hoof", ears: ["point", "leaf", "small"], tail: ["whip", "pig", "stub"], horns: ["tusks", "tusks", "tusks", null], mane: ["bristle", "bristle", null], fur: [0, 0.04], coat: ["plain", "belly", "back", "ridge", "legs"], col: "fur" },
  pig: { leg: [0.18, 0.36], len: [0.65, 0.95], loin: [0.98, 1.08], rump: [0.92, 1.02], hind: [0.92, 1.02], neck: [0, 0.08], up: [-25, 10], nr: [0.2, 0.28], head: [0.17, 0.26], muz: [0.06, 0.15], mr: [0.07, 0.11], nod: [0, 25], thick: [0.045, 0.08], foot: [0.9, 1.2], feet: "hoof", ears: ["flop", "leaf", "point"], tail: ["pig", "stub"], horns: [null], mane: [null], fur: [0, 0], coat: ["plain", "plain", "patch", "spots"], col: "pink" },
  bear: { leg: [0.28, 0.42], len: [0.72, 1.05], loin: [0.92, 1.06], rump: [0.88, 1.02], hind: [0.88, 1.05], neck: [0.06, 0.2], up: [-30, 12], nr: [0.17, 0.24], head: [0.14, 0.22], muz: [0.08, 0.16], mr: [0.06, 0.09], nod: [0, 30], thick: [0.075, 0.115], foot: [1, 1.5], feet: "paw", ears: ["round"], tail: ["stub", "none"], horns: [null], mane: [null, "hump"], fur: [0, 0.04], coat: ["plain", "plain", "belly", "ridge", "legs"], col: "fur" },
  lizard: { leg: [0.2, 0.42], len: [1.1, 2], loin: [0.85, 1.05], rump: [0.85, 1.05], hind: [0.75, 0.95], neck: [0.08, 0.4], up: [-45, 8], nr: [0.15, 0.24], head: [0.13, 0.22], muz: [0.15, 0.4], mr: [0.08, 0.14], nod: [-5, 18], thick: [0.06, 0.12], foot: [1.1, 2], feet: "claw", ears: ["none"], tail: ["reptile", "reptile", "reptileUp"], horns: [null, null, "spike", "back"], mane: [null, "spikes", "spikes"], fur: [0, 0], coat: ["belly", "belly", "stripes", "spots", "plain"], col: "any" },
  rat: { leg: [0.18, 0.36], len: [0.7, 1.1], loin: [0.95, 1.12], rump: [0.95, 1.15], hind: [0.95, 1.15], neck: [0, 0.1], up: [-25, 10], nr: [0.16, 0.24], head: [0.17, 0.25], muz: [0.14, 0.26], mr: [0.03, 0.06], nod: [0, 28], thick: [0.035, 0.06], foot: [1.2, 2], feet: "claw", ears: ["round", "big"], tail: ["rat", "ratUp"], horns: [null], mane: [null], fur: [0, 0.03], coat: ["plain", "belly"], col: "fur" }
};
/** never trained or tuned on: what the cut is worth for an animal nobody thought of */
const ODD = {
  hyena: { ...A.wolf, rump: [0.76, 0.86], neck: [0.3, 0.42], up: [-45, -20], nr: [0.14, 0.2], ears: ["round"], mane: ["bristle"], coat: ["spots", "stripes"], tail: ["low"] },
  llama: { ...A.horse, neck: [0.5, 0.75], up: [-88, -68], nr: [0.09, 0.13], head: [0.09, 0.13], muz: [0.08, 0.14], nod: [5, 25], ears: ["leaf"], tail: ["stub", "flag"], mane: [null], fur: [0.02, 0.05], horns: [null], coat: ["wool", "plain", "patch"] },
  rhino: { ...A.bull, leg: [0.28, 0.4], thick: [0.08, 0.115], head: [0.14, 0.19], muz: [0.2, 0.3], horns: ["nose"], ears: ["small"], mane: [null], tail: ["whip"], nod: [15, 35], coat: ["plain", "belly"] },
  hound: { ...A.wolf, leg: [0.5, 0.6], mane: ["spikes"], tail: ["reptileUp", "rat"], ears: ["point"], horns: ["back"], col: "any", muz: [0.2, 0.32], coat: ["plain", "legs", "stripes"] },
  saber: { ...A.lion, horns: ["tusks"], tail: ["stub", "catLow"], mane: ["ruff"], rump: [0.8, 0.9], thick: [0.07, 0.1] }
};
export const SORTS = Object.freeze(Object.keys(A)), STRANGE = Object.freeze(Object.keys(ODD));

export function beastFigure(seed, want = {}) {
  const r = rng(seed), U = (a, b) => a + (b - a) * r(), yes = p => r() < p, pick = (...l) => l[Math.floor(r() * l.length)], o = {}, choose = (k, v) => (o[k] = k in want ? want[k] : v);
  // ── what animal ──
  choose("sort", pick(...SORTS, "wolf", "wolf", "horse", "boar", "bear", "cat", "dog", "deer"));
  const one = A[o.sort] || ODD[o.sort], other = !ODD[o.sort] && choose("mix", yes(0.2) ? pick(...SORTS) : null) ? A[o.mix] : null, blend = other ? U(0.2, 0.6) : 0, of = {};
  for (const [k, v] of Object.entries(one)) of[k] = typeof v[0] === "number" ? U(...v) * (1 - blend) + (other ? U(...other[k]) * blend : 0) : Array.isArray(v) ? pick(...(other && yes(blend) ? other[k] : v)) : other && yes(blend) ? other[k] : v;
  for (const k of ["ears", "tail", "horns", "mane", "coat"]) of[k] = choose(k, of[k]);
  // small cute ones have a big head and short legs
  const cute = choose("cute", yes(0.35) ? U(0.2, 1) : 0);
  of.head *= 1 + 0.75 * cute; of.muz *= 1 + 0.15 * cute; of.mr *= 1 + 0.6 * cute; of.leg *= 1 - 0.3 * cute; of.len *= 1 - 0.18 * cute; of.neck *= 1 - 0.35 * cute; of.thick *= 1 + 0.35 * cute;
  const S = choose("S", Math.round(yes(0.5) ? U(16, 36) : yes(0.75) ? U(36, 70) : U(70, 112))), small = S < 26;
  if (small) of.thick = Math.max(of.thick, 0.9 / S); else of.thick = Math.max(of.thick, 1.1 / S);
  choose("line", yes(0.14) ? 0 : (S > 55 && yes(0.45)) || yes(0.07) ? 2 : 1); choose("inner", pick(1, 1, 0.8, 0.5, 0.15)); choose("inkTint", yes(0.4) ? U(0.2, 0.8) : 0); choose("limbs", pick("fused", "fused", "fused", "drawn", "open", "open", "arc", "arc", "lit", "lit"));
  choose("tones", pick(1, 2, 3, 3, 4, 5)); choose("dither", yes(0.15)); choose("messy", yes(0.4) ? U(0.2, 1) : 0); choose("soft", yes(0.12)); choose("noise", yes(0.3) ? U(0.02, 0.14) : 0); choose("streaks", yes(0.3) ? U(0.2, 1) : 0); choose("colors", yes(0.4) ? Math.round(U(4, 20)) : 0);
  choose("far", yes(0.16) ? 1 : yes(0.6) ? U(0.68, 0.95) : U(0.42, 0.7)); choose("hidden", yes(0.1)); choose("step", yes(0.3) ? U(0.35, 1) : 0); choose("turn", yes(0.35) ? U(0.2, 1) : 0); choose("wobble", yes(0.6) ? U(0.004, 0.016) : 0);
  choose("pack", yes(0.12) ? pick("saddle", "saddle", "cloth", "bags", "plates") : null); choose("collar", yes(0.1)); choose("mouth", pick("line", "line", "line", "none", "open", "teeth")); choose("eye", pick("dot", "dot", "white", "glow")); choose("gloom", yes(0.22) ? U(0.15, 0.6) : 0); choose("shine", yes(0.3));
  // ── measures, in pixels ──
  const G = Math.ceil(S * 1.9), leg = of.leg * S, rc = (1 - of.leg) * S / 2, len = of.len * S, xs = Math.ceil(S * (1.5 + of.len)), xh = xs - len, top = G - S, rh = rc * of.hind, rm = Math.max(rc * of.loin, 0.5 * rc), th = of.thick * S;
  const cC = P(xs, top + rc), hTop = G - S * of.rump, cH = P(xh, hTop + rh), sag = U(-0.04, 0.05) * S, cM = P((xs + xh) / 2, (top + hTop) / 2 + sag + rm), belly = cC.y + rc, bellyH = cH.y + rh, legF = Math.max(2, G - belly), legH = Math.max(2, G - bellyH);
  const tw = o.turn * 0.1 * S, round = U(0.75, 1), trunk = tube([P(cH.x - rh * 0.12, cH.y), rh * 0.96], [cH, rh], [cM, rm], [P(cC.x - rc * 0.2, cC.y), rc], [P(cC.x + rc * 0.25, cC.y + rc * U(-0.05, 0.15)), rc * 0.88 * round]);
  // ── legs: the joints of all four ──
  const shF = P(xs - 0.12 * rc - tw * 0.3, cC.y + U(-0.1, 0.2) * rc), hiF = P(xh + U(-0.05, 0.12) * rh - tw * 0.2, cH.y + U(-0.15, 0.1) * rh), farF = P(shF.x + tw * 0.9 + U(0, 0.04) * S, shF.y - 0.02 * S), farH = P(hiF.x + tw * 0.8 + U(0, 0.04) * S, hiF.y - 0.02 * S);
  const spread = k => (o.hidden ? U(-0.02, 0.02) * S : k), reach = U(0.06, 0.24) * S * (yes(0.5) ? 1 : -1), reach2 = yes(0.6) ? reach * U(0.5, 1.2) * (yes(0.7) ? -1 : 1) : U(-0.22, 0.22) * S, lifted = o.step > 0.5 && yes(0.6) ? pick("ff", "fb", "hf", "hb") : null, stepBy = o.step * 0.3 * Math.min(S, 1.6 * leg + 0.1 * S);
  const gaitF = o.step ? pick(-1, 1) : 0, gaitH = o.step ? (yes(0.75) ? -gaitF : gaitF) : 0, upF = U(0.1, 0.35) * leg, lean = U(-0.05, 0.06) * S, leanH = U(-0.1, 0.06) * S, farUp = yes(0.35) ? U(0, 0.035) * S : 0, hockH = U(0.34, 0.48), kneeH = U(0.36, 0.5), bowed = o.sort === "lizard" ? U(0.1, 0.35) * leg : 0;
  const fore = (sh, dx, up, ground) => { const foot = P(sh.x + lean + dx, ground - up), knee = P(sh.x + 0.05 * rc + 0.5 * (lean + dx) + U(0, 0.05) * leg + up * 0.7 + bowed * 0.4, ground - legF * kneeH - up * 0.75), elbow = P(sh.x - 0.1 * rc + 0.12 * dx - bowed, belly - 0.1 * rc - up * 0.1); return { sh, elbow, knee, foot, up }; };
  const hind = (hi, dx, up, ground) => { const foot = P(hi.x + leanH + dx, ground - up), hock = P(foot.x - U(0.02, 0.13) * legH - 0.03 * S - up * 0.9, ground - legH * hockH - up * 0.8), stifle = P(hi.x + 0.3 * rh + 0.3 * dx + up * 0.5 + bowed * 0.5, bellyH - 0.2 * rh - up * 0.2); return { sh: hi, elbow: stifle, knee: hock, foot, up }; };
  const ff = fore(shF, gaitF * stepBy, lifted === "ff" ? upF : 0, G), fb = fore(farF, spread(reach) - gaitF * stepBy, lifted === "fb" ? upF : 0, G - farUp), hf = hind(hiF, gaitH * stepBy, lifted === "hf" ? upF : 0, G), hb = hind(farH, spread(reach2) - gaitH * stepBy, lifted === "hb" ? upF : 0, G - farUp);
  // ── neck and head ──
  const nl = of.neck * S, bareNeck = nl > 0.13 * S, hr = Math.max(of.head * S, small ? 2.2 : 2.6), nb = P(cC.x + rc * 0.45, cC.y - rc * clamp(0.55 - of.nr * 0.5, 0.1, 0.5)), nr = clamp(of.nr * S, 1.2, rc * 0.95), hc0 = go(nb, nl + rc * 0.35 + hr * 0.5, of.up), hc = P(hc0.x, Math.min(hc0.y, G - hr * 1.2 - 1)), nod = of.nod;
  const ml = of.muz * S + hr * 0.75, mr = clamp(of.mr * S, 0.9, hr * 0.95), mc = go(go(hc, hr * 0.12, nod + 90), 0, nod), tip0 = go(mc, ml, nod), tip = P(tip0.x, Math.min(tip0.y, G - mr - 1)), along = Math.atan2(tip.y - mc.y, tip.x - mc.x) * 180 / Math.PI, poll = go(hc, hr * 0.75, along - 175), nape = go(hc, hr * 0.45, along + 160);
  // ── colours ──
  const tone = U(0, 1), fur = () => { const k = r(); return k < 0.42 ? hsv(U(14, 40), U(0.25, 0.75), U(0.3, 0.88)) : k < 0.68 ? hsv(U(0, 360), U(0, 0.14), U(0.22, 0.95)) : k < 0.8 ? hsv(U(8, 30), U(0.55, 0.85), U(0.5, 0.9)) : hsv(U(0, 360), U(0.25, 0.8), U(0.3, 0.88)); }, strange = () => hsv(U(0, 360), U(0.25, 0.85), U(0.3, 0.9));
  const main0 = choose("main", of.col === "pink" ? (yes(0.7) ? hsv(U(345, 375), U(0.2, 0.45), U(0.8, 0.98)) : fur()) : of.col === "any" ? (yes(0.7) ? strange() : fur()) : yes(0.07) ? hsv(U(200, 280), U(0, 0.3), U(0.13, 0.24)) : fur()), dimmer = (c, k) => c.map(v => clamp(v * k, 0, 255)), toward = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const pale = toward(main0, [250, 240, 220], U(0.35, 0.85)), deep = dimmer(main0, U(0.3, 0.65)), second = yes(0.5) ? deep : yes(0.5) ? pale : fur(), hornC = pick(hsv(U(34, 48), U(0.1, 0.35), U(0.7, 0.95)), hsv(U(20, 40), U(0.2, 0.45), U(0.35, 0.6)), yes(0.5) ? deep : strange()), maneC = yes(0.7) ? second : yes(0.5) ? deep : strange(), footC = of.feet === "hoof" ? pick(hsv(30, 0.2, 0.25), deep, hsv(35, 0.2, 0.7)) : yes(0.7) ? null : second;
  const black = [U(6, 30), U(4, 24), U(8, 36)], ink = toward(black, dimmer(main0, 0.35), o.inkTint), ps = U(0.08, 0.24), warm = U(-14, 14);
  const W = Math.ceil(xs + rc + nl + hr * 2 + ml + S * 0.9), Hh = G + 2, n = W * Hh, rgb = new Float32Array(n * 3), main = new Uint8Array(n), ok = new Uint32Array(n), drawn = new Uint8Array(n), noise = Array.from({ length: 4096 }, () => r());
  const grain = (x, y) => { const X = Math.floor(x), Y = Math.floor(y), q = (a, b) => noise[((a * 73856093) ^ (b * 19349663)) & 4095], u = x - X, v = y - Y; return (q(X, Y) * (1 - u) + q(X + 1, Y) * u) * (1 - v) + (q(X, Y + 1) * (1 - u) + q(X + 1, Y + 1) * u) * v; };
  const wv = [U(0, 9), U(0, 9), U(4, 12) / S, U(4, 12) / S], jag = of.fur * S, hair = U(0.5, 1.4);
  // the pattern of the coat, wherever a piece of it is drawn
  const ridgeC = yes(0.5) ? deep : yes(0.5) ? pale : fur(), cs = U(0.045, 0.11) * S + 1.2, slope = U(-0.5, 0.5), thr = U(0.5, 0.64), bandOn = U(0.25, 0.6), lowBelly = U(0.3, 0.75);
  const coat = (x, y, c) => {
    const t = (y - top) / (2 * rc);
    if (of.coat === "belly" || of.coat === "fox") return t > 0.5 + lowBelly * 0.5 && y < G - leg * 0.75 ? pale : c;
    if (of.coat === "ridge") return t < 0.16 + 0.1 * Math.sin(x / S * 5 + wv[0]) ? ridgeC : c;
    if (of.coat === "back") return t < 0.32 + 0.12 * Math.sin(x / S * 9) ? deep : c;
    if (of.coat === "stripes") return Math.sin((x + slope * (y - top)) / cs * 2.4 + 2 * grain(x / cs / 3, y / cs / 3)) > bandOn && t < 0.85 ? second : c;
    if (of.coat === "spots") return grain(x / cs, y / cs) > 0.72 ? second : c;
    if (of.coat === "patch") return grain(x / cs / 3.2, y / cs / 3.2) > thr ? second : c;
    return c;
  };
  const tones = o.tones, level = s => { if (tones === 1) return 0; const k = clamp(s, -1, 1) * (tones - 1) / 2; return Math.round(k + (tones % 2 ? 0 : 0.5)) - (tones % 2 ? 0 : 0.5); };
  /**
   * Paint a shape of part `id`: `of` its colour (a function of the place or one colour), `lit` how light a place is (−1 … 1, default: the top is light), outlined. soft: the line between it and what is
   * already there is often left out (inked: where it is drawn). also: other parts that are right too, fused: … there. over: only where something is.
   */
  const put = (id, color, f, { also = [], line = true, soft = false, dim = 1, lit = null, over = false, plain = false, fused = null, rough = false, inked = null } = {}) => {
    const b = f.box, m = 3 + jag + o.wobble * S, x0 = clamp(Math.floor(b[0] - m), 0, W - 1), x1 = clamp(Math.ceil(b[2] + m), 0, W - 1), y0 = clamp(Math.floor(b[1] - m), 0, Hh - 1), y1 = clamp(Math.ceil(b[3] + m), 0, Hh - 1), w = x1 - x0 + 1, on = new Uint8Array(w * (y1 - y0 + 1)), at = (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1 && on[(y - y0) * w + x - x0];
    for (let y = y0; y <= Math.min(y1, G - 1); y++) for (let x = x0; x <= x1; x++) {
      let X = x + 0.5 + o.wobble * S * Math.sin(y * wv[2] + wv[0]), Y = y + 0.5 + o.wobble * S * Math.sin(x * wv[3] + wv[1]) * (y > G - 0.12 * S ? 0 : 1);
      if (rough && jag) { const q = jag * (grain(x * hair + 31, y * hair * 0.6) - 0.5) * 2; X += q; Y += q * 0.6; }
      if (f(X, Y) && (!over || main[y * W + x])) on[(y - y0) * w + x - x0] = 1;
    }
    const bits = [id, ...also].reduce((s, q) => s | (1 << L[q]), 0), draw = line && o.line && (!soft || r() < o.inner), bh = Math.max(1, b[3] - b[1]), bw = Math.max(1, b[2] - b[0]), cols = new Map();
    for (let y = Math.max(0, y0 - 2); y <= Math.min(G - 1, y1 + 2); y++) for (let x = Math.max(0, x0 - 2); x <= Math.min(W - 1, x1 + 2); x++) {
      const i = y * W + x;
      if (at(x, y)) {
        let c = typeof color === "function" ? color(x + 0.5, y + 0.5) : color, s = lit ? lit(x + 0.5, y + 0.5) : 0.75 - 1.5 * (y - b[1]) / bh - 0.3 * Math.abs((x - b[0]) / bw - 0.4);
        if (o.dither && (x + y) & 1) s += 0.28;
        if (o.streaks && !plain) s += o.streaks * (grain(x / 3.5 + 7, y / 1.2) - 0.5) * 0.9;
        const k = plain ? 0 : level(s), g = (1 + ps * k * (tones < 3 ? 1.2 : 1)) * dim * (1 + (o.noise ? o.noise * (noise[(x * 37 + y * 911) & 4095] - 0.5) * 2 : 0));
        for (let q = 0; q < 3; q++) rgb[i * 3 + q] = clamp(c[q] * g + (q === 0 ? warm : q === 2 ? -warm : 0) * k * 0.35, 0, 255);
        main[i] = L[id]; ok[i] = bits | (fused && fused(x + 0.5, y + 0.5) ? fused.bits : 0); drawn[i] = 0;
      } else if (line && o.line) {
        const t1 = at(x - 1, y) || at(x + 1, y) || at(x, y - 1) || at(x, y + 1), t2 = o.line > 1 && !t1 && (at(x - 1, y - 1) || at(x + 1, y - 1) || at(x - 1, y + 1) || at(x + 1, y + 1) || ((at(x - 2, y) || at(x + 2, y) || at(x, y - 2) || at(x, y + 2)) && !main[i]));
        if ((t1 || (t2 && (!main[i] || drawn[i]))) && (!main[i] || (inked ? inked(x + 0.5, y + 0.5) : draw))) { const c = main[i] && o.soft ? toward(ink, dimmer(main0, 0.5), 0.6) : ink; rgb.set(c, i * 3); ok[i] = bits | ok[i]; main[i] = L[id]; drawn[i] = 1; }
      }
    }
  };
  const bitsOf = (f, ...ids) => { const g = (x, y) => f(x, y); g.bits = ids.reduce((s, q) => s | (1 << L[q]), 0); return g; };
  const near = (p, d) => (x, y) => Math.hypot(x - p.x, y - p.y) <= d;
  const trunkLit = (x, y) => { const t = clamp((x - xh) / Math.max(1, len), 0, 1), a = hTop + (top - hTop) * t, d = 2 * (rh + (rc - rh) * t); return 0.85 - 1.8 * (y - a) / d; };
  const coated = c => (x, y) => coat(x, y, c);

  // ── back to front ──
  const tailAt = P(xh - rh * 0.72, cH.y - rh * 0.5);
  const tailShape = () => {
    const t = of.tail, w = Math.max(0.8, 0.03 * S), a = tailAt;
    const q = { none: null, stub: [[a, w * 1.4], [go(a, U(0.05, 0.12) * S, U(140, 230)), w]], flag: [[a, w], [go(a, U(0.1, 0.17) * S, U(190, 250)), w * 1.3]] }[t];
    if (q !== undefined) return q;
    const path = (l, dirs, ws) => { const p = [[a, ws[0] * S]]; dirs.forEach((d, i) => p.push([go(p[i][0], l / dirs.length * S, d), Math.max(0.7, ws[i + 1] * S)])); return p; };
    if (t === "brush" || t === "low") return path(U(0.35, 0.65), [U(125, 160), U(100, 135), U(95, 130)], [0.03, 0.05, t === "low" ? 0.04 : 0.065, 0.02]);
    if (t === "behind") return path(U(0.45, 0.8), [U(120, 150), U(75, 110), U(80, 130)], [0.035, 0.065, 0.08, 0.025]);
    if (t === "brushUp") return path(U(0.35, 0.6), [U(165, 220), U(180, 230), U(190, 250)], [0.03, 0.055, 0.065, 0.02]);
    if (t === "bush") return path(U(0.55, 0.9), [U(135, 165), U(130, 170), U(150, 200)], [0.035, 0.1, 0.12, 0.03]);
    if (t === "bushUp") return path(U(0.55, 0.9), [U(180, 210), U(210, 245), U(235, 285)], [0.035, 0.09, 0.12, 0.04]);
    if (t === "up") return path(U(0.25, 0.5), [U(200, 240), U(230, 275)], [0.04, 0.03, 0.02]);
    if (t === "curl") return path(U(0.4, 0.6), [U(220, 250), U(270, 300), U(330, 380), U(400, 440)], [0.04, 0.045, 0.04, 0.035, 0.025]);
    if (t === "pig") return path(U(0.16, 0.28), [U(200, 240), U(120, 160), U(240, 280)], [0.018, 0.015, 0.015, 0.012]);
    if (t === "cat") return path(U(0.7, 1.1), [U(140, 170), U(120, 160), U(170, 220), U(220, 280)], [0.04, 0.035, 0.032, 0.03, 0.028]);
    if (t === "catLow") return path(U(0.6, 0.95), [U(130, 150), U(100, 130), U(110, 170), U(150, 200)], [0.04, 0.035, 0.032, 0.03, 0.028]);
    if (t === "catUp") return path(U(0.65, 1), [U(190, 215), U(235, 265), U(260, 285), U(285, 340)], [0.042, 0.036, 0.034, 0.032, 0.03]);
    if (t === "hair") return path(U(0.5, 0.75), yes(0.75) ? [U(120, 165), U(95, 115), U(88, 110)] : [U(170, 200), U(130, 160), U(110, 150)], [0.03, 0.06, 0.07, U(0.02, 0.05)]);
    if (t === "whip" || t === "tuft") return path(U(0.4, 0.75), [U(115, 150), U(92, 110), U(88, 130)], [0.022, 0.018, 0.016, 0.018]);
    if (t === "rat") return path(U(0.7, 1.2), [U(130, 165), U(150, 185), U(160, 200), U(170, 230)], [0.035, 0.028, 0.02, 0.014, 0.01]);
    if (t === "ratUp") return path(U(0.7, 1.1), [U(160, 190), U(190, 225), U(200, 250), U(160, 230)], [0.035, 0.028, 0.02, 0.014, 0.01]);
    const k = of.hind * (1 - of.leg) * 0.5; return t === "reptileUp" ? path(U(0.8, 1.5), [U(165, 190), U(175, 205), U(190, 230), U(200, 250)], [k * 0.62, k * 0.5, k * 0.36, k * 0.22, 0.015]) : path(U(0.9, 1.7), [U(145, 172), U(150, 178), U(168, 188), U(172, 210)], [k * 0.62, k * 0.5, k * 0.36, k * 0.22, 0.015]);
  };
  const tp = tailShape();
  if (tp) for (const q of tp) q[0].y = Math.min(q[0].y, G - 1 - q[1] * 0.6);
  const bits = tp ? tp.slice(1).map((q, i) => Math.hypot(q[0].x - tp[i][0].x, q[0].y - tp[i][0].y)) : [], tailLen = bits.reduce((a, b) => a + b, 0);
  /** how far along the tail (0 … 1) the point of its middle line is that is next to (x, y) */
  const onTail = (x, y) => { let best = Infinity, k = 0, sum = 0; bits.forEach((l, i) => { const a = tp[i][0], b = tp[i + 1][0], vx = b.x - a.x, vy = b.y - a.y, t = clamp(((x - a.x) * vx + (y - a.y) * vy) / (vx * vx + vy * vy || 1), 0, 1), d = Math.hypot(x - a.x - t * vx, y - a.y - t * vy); if (d < best) { best = d; k = sum + t * l; } sum += l; }); return k / (tailLen || 1); };
  const tailC = o.sort === "horse" || of.tail === "hair" ? maneC : /rat|pig/.test(of.tail) && yes(0.5) ? toward(main0, [230, 160, 150], 0.6) : null, tailTipC = of.coat === "fox" || yes(0.15) ? (yes(0.7) ? pale : deep) : null;
  const paintTail = () => {
    if (!tp) return;
    const f = tube(...tp), root = mix(tp[0][0], tp[1][0], 0.15), long = tailLen > 0.45 * S, col = tailC || coated(main0);
    const opts = { rough: /brush|bush|hair|behind/.test(of.tail), also: ["tail_tip"], fused: bitsOf(near(root, 0.09 * S + 1.5), "body") };
    put("tail", col, f, opts);
    if (long) for (let y = Math.max(0, Math.floor(f.box[1]) - 3); y <= Math.min(Hh - 1, f.box[3] + 3); y++) for (let x = Math.max(0, Math.floor(f.box[0]) - 3); x <= Math.min(W - 1, f.box[2] + 3); x++) if (main[y * W + x] === L.tail && onTail(x + 0.5, y + 0.5) > 0.5) main[y * W + x] = L.tail_tip;
    if (tailTipC && of.tail !== "stub") { const e = tp.at(-1), b = tp.at(-2); put("tail_tip", tailTipC, only(tube([mix(b[0], e[0], 0.35), Math.max(b[1], e[1])], [e[0], e[1] * 1.05]), f), { also: ["tail"], line: false, over: true }); }
    if (of.tail === "tuft" || of.tail === "whip") put("tail_tip", deep, oval(tp.at(-1)[0], Math.max(1.1, 0.04 * S), Math.max(1.3, 0.055 * S)), { also: ["tail"], soft: true });
  };
  const LEG = { ff: ["fore", "front"], fb: ["fore", "back"], hf: ["hind", "front"], hb: ["hind", "back"] }, socks = of.coat === "socks" || of.coat === "fox" ? (yes(0.5) ? deep : pale) : of.coat === "legs" ? deep : null, sockTop = of.coat === "legs" ? U(0.75, 1.1) : U(0.3, 0.8);
  const paintLeg = (k, q) => {
    const [pair, side] = LEG[k], up = `${pair}_upper_${side}`, lo = `${pair}_lower_${side}`, farSide = side === "back", dim = farSide ? o.far : 1, fr = pair === "fore", R = fr ? rc : rh, kr = th * (fr ? 1 : 1.05), ur = Math.max(th * 1.25, fr ? 0.3 * rc * (0.6 + 6 * of.thick) : 0.42 * rh * (0.6 + 5 * of.thick)), sr = fr ? 0.42 * rc : 0.58 * rh;
    const low = G - leg * sockTop, colour = (x, y) => (socks && y > low ? socks : coat(x, y, main0));
    const toe = th * of.foot, sole = Math.max(0.9, toe * 0.62), an = P(q.foot.x, q.foot.y - sole), ankle = P(q.foot.x - 0.1 * th, q.foot.y - sole * 1.4), tiny = q.foot.y - q.knee.y < 3.2;
    // the foot and the lower leg
    const foot = of.feet === "hoof" ? poly(P(an.x - toe * 0.75, q.foot.y - sole * 1.5), P(an.x + toe * 0.75, q.foot.y - sole * 1.5), P(an.x + toe * 1.15, q.foot.y), P(an.x - toe * 0.85, q.foot.y)) : tube([P(an.x - toe * 0.3, an.y), sole], [P(an.x + toe * (of.feet === "claw" ? 1.5 : 0.95), an.y + sole * 0.12), sole * 0.92]);
    const shin = tube([q.knee, kr], [ankle, kr * (fr ? 0.82 : 0.78)]), upper = fr ? tube([q.sh, sr], [q.elbow, ur], [q.knee, kr]) : tube([q.sh, sr], [q.elbow, ur * 0.95], [q.knee, kr * 0.95]);
    const knee = near(q.knee, kr + 0.1 * leg + 0.8), joint = bitsOf(knee, up, lo), inBody = bitsOf(trunk, "body", "chest"), told = !farSide && /drawn|open/.test(o.limbs);
    // where the line of the near leg goes on inside the body: all around, open at the top, only at one side, not at all
    const a = fr ? (arcBack ? -1 : 1) : 1, inked = farSide ? null : { drawn: null, open: (x, y) => !trunk(x, y) || y > q.sh.y + 0.1 * sr, arc: (x, y) => !trunk(x, y) || (y > q.sh.y - 0.2 * sr && (x - (y < q.elbow.y ? mix(q.sh, q.elbow, clamp((y - q.sh.y) / Math.max(1, q.elbow.y - q.sh.y), 0, 1)).x : q.elbow.x)) * a > 0) }[o.limbs] ?? ((x, y) => !trunk(x, y));
    if (tiny) put(up, colour, any(tube([q.sh, sr], [q.elbow, ur], [q.knee, kr], [ankle, kr]), foot), { dim, inked, also: [lo], fused: farSide ? null : inBody, lit: farSide ? null : trunkLit });
    else {
      put(lo, colour, any(shin, foot), { dim, fused: joint, lit: (x) => 0.3 - 0.13 * (x - q.knee.x) / kr - (farSide ? 0.3 : 0), soft: farSide && yes(0.3) });
      put(up, colour, upper, { dim, rough: true, soft: !told, inked: o.limbs === "drawn" ? null : inked, lit: (x, y) => (trunk(x, y) && !told ? trunkLit(x, y) + (o.limbs === "lit" && Math.hypot(x - q.sh.x, y - q.sh.y - sr * 0.3) < sr * 0.75 ? 0.75 : 0) : 0.2 - 0.5 * (y - q.sh.y) / Math.max(1, q.knee.y - q.sh.y)) });
      // what is right besides: at the knee the other half; inside the body, where no line tells them apart, the body
      for (let y = Math.max(0, Math.floor(upper.box[1]) - 3); y <= Math.min(G - 1, upper.box[3] + 3); y++) for (let x = Math.max(0, Math.floor(upper.box[0]) - 3); x <= Math.min(W - 1, upper.box[2] + 3); x++) {
        const i = y * W + x, X = x + 0.5, Y = y + 0.5;
        if (main[i] !== L[up]) continue;
        if (knee(X, Y)) ok[i] |= joint.bits;
        if (!farSide && trunk(X, Y) && (!told || !o.line || Y < q.sh.y + 0.35 * sr)) ok[i] |= inBody.bits;
      }
    }
    if (footC || of.feet === "hoof") put(tiny ? up : lo, footC || deep, tiny ? foot : only(foot, (x, y) => y > q.foot.y - Math.max(1, sole * 1.4)), { dim, line: false, over: true, also: tiny ? [lo] : [] });
    if (of.feet === "claw" && S > 30) for (const d of [0.9, 1.5]) put(lo, hornC, tube([P(an.x + toe * d, q.foot.y - 1), 0.6]), { line: false, plain: true });
  };
  const paintTrunk = () => {
    put("body", coated(main0), trunk, { rough: true, lit: trunkLit });
    const mid = (cC.x + cH.x) / 2 + 0.05 * len;
    for (let i = 0; i < n; i++) if (main[i] === L.body && trunk.box[0] - 4 < i % W) { const x = i % W; ok[i] |= x > mid - 0.2 * len && x < mid + 0.22 * len ? (1 << L.body) | (1 << L.chest) : 0; if (x >= mid) { main[i] = L.chest; if (x >= mid + 0.22 * len) ok[i] = (ok[i] & ~(1 << L.body)) | (1 << L.chest); } }
  };
  const trunkId = (x) => (x > (cC.x + cH.x) / 2 + 0.05 * len ? "chest" : "body");

  const tailFront = choose("tailFront", of.tail === "hair" ? yes(0.5) : of.tail === "behind" ? yes(0.35) : yes(0.2));
  const arcBack = yes(0.6), farLegs = () => { paintLeg("hb", hb); paintLeg("fb", fb); };
  if (!tailFront && yes(0.5)) { paintTail(); farLegs(); } else { farLegs(); if (!tailFront) paintTail(); }
  // spikes and plates behind the line of the back
  const ridge = t => { const a = [P(cH.x - rh * 0.6, cH.y - rh * 0.75), P(cH.x, hTop), P(cM.x, cM.y - rm), P(cC.x, top), bareNeck ? go(hc, hr * 0.7, of.up - 90) : P(cC.x + rc * 0.5, top + rc * 0.15)], k = clamp(t, 0, 0.999) * (a.length - 1), i = Math.floor(k); return mix(a[i], a[i + 1], k - i); };
  const spikes = () => { const m = Math.round(U(4, 9)), hgt = U(0.06, 0.2) * S, c = yes(0.5) ? hornC : second; for (let i = 0; i < m; i++) { const t = (i + 0.5) / m, a = ridge(t), w = Math.max(1, 0.35 * len / m + 0.03 * S), part = t > 0.75 && bareNeck ? "neck" : trunkId(a.x); put(part, c, poly(P(a.x - w, a.y + 1.5), P(a.x - w * 0.7, a.y - hgt * (0.6 + 0.4 * Math.sin(t * 3.1))), P(a.x + w, a.y + 1.5)), { also: ["body", "chest", "neck"] }); } };
  const spikeFirst = yes(0.6);
  if (of.mane === "spikes" && spikeFirst) spikes();
  // ── neck ──
  const neckF = tube([P(nb.x - rc * 0.1, nb.y + rc * 0.1), Math.min(rc * 0.8, nr * 1.45)], [mix(nb, hc, 0.45), nr * 1.02], [hc, Math.min(nr * 0.9, hr * 0.95)]), nid = bareNeck ? "neck" : "chest", neckZone = nl < 0.22 * S ? ["chest", "neck"] : [], neckLit = (x, y) => { const t = clamp((x - nb.x) / Math.max(1, hc.x - nb.x), 0, 1), m = nb.y + (hc.y - nb.y) * t; return -(y - m) / (nr * 1.2) * 0.8 + 0.1; };
  const neckInk = yes(0.2) ? null : (x, y) => !trunk(x, y), paintNeck = () => { put(nid, coated(main0), neckF, { rough: true, inked: neckInk, lit: neckLit, also: neckZone, fused: bitsOf((x, y) => trunk(x - 0.03 * S, y + 0.02 * S) || trunk(x - 0.03 * S, y), "chest", nid) }); };
  const neckFirst = yes(0.35);
  if (neckFirst) { paintNeck(); paintTrunk(); } else { paintTrunk(); paintNeck(); }
  if (tailFront) paintTail();
  if (of.mane === "hump") put("chest", yes(0.5) ? maneC : coated(main0), oval(P(cC.x - 0.1 * rc, top + 0.25 * rc), rc * U(0.6, 0.95), rc * U(0.4, 0.65)), { rough: true, soft: true, lit: trunkLit, also: ["body", "neck"] });
  if (of.mane === "spikes" && !spikeFirst) spikes();
  if (of.mane === "bristle") { const pts = [0.3, 0.5, 0.72, 0.9, 1].map(t => [ridge(t), Math.max(0.9, U(0.025, 0.06) * S)]); put(bareNeck ? "neck" : "chest", maneC, tube(...pts), { rough: true, soft: true, also: ["body", "chest", "neck", "head"] }); }
  if (of.mane === "ruff") put(nid, yes(0.6) ? pale : maneC, oval(P(nb.x + rc * 0.35, nb.y + rc * 0.5), rc * U(0.4, 0.6), rc * U(0.5, 0.8), U(-20, 30)), { rough: true, soft: true, also: ["chest", "neck"] });
  // ── the near legs, the saddle ──
  const packOver = yes(0.75);
  const paintPack = () => {
    const a = xh + U(0.12, 0.3) * len, b = xs - U(0.05, 0.22) * len, yT = x => { const t = clamp((x - xh) / Math.max(1, len), 0, 1); return Math.min(hTop + (top - hTop) * t + 2 * sag * t * (1 - t) * 2, 1e9); }, c1 = noise[(seed * 7 + 3) & 4095] < 0.3 ? toward(main0, noise[(seed * 7 + 4) & 4095] < 0.6 ? deep : pale, 0.35 + 0.5 * noise[(seed * 7 + 5) & 4095]) : strange(), c2 = yes(0.5) ? strange() : hsv(U(15, 35), 0.6, U(0.3, 0.55)), down = U(0.35, 0.9) * rc * (o.pack === "saddle" ? 0.9 : 1.4), also = [], m = (a + b) / 2;
    if (o.pack === "plates") { const k = Math.round(U(2, 4)); for (let i = 0; i < k; i++) { const x = a - 0.15 * len + (b - a + 0.3 * len) * (i + 0.5) / k, w = (b - a + 0.3 * len) / k * 0.55; put("pack", c1, only(oval(P(x, yT(x) + down * 0.35), w, down * 0.75), (X, Y) => Y > yT(X) - 2.5), {}); } return; }
    put("pack", c1, poly(P(a, yT(a) - 1), P(m, yT(m) - 1), P(b, yT(b) - 1), P(b - U(0, 0.06) * len, yT(b) + down), P(a + U(0, 0.06) * len, yT(a) + down * U(0.85, 1.1))), {});
    if (yes(0.5)) put("pack", c2, only(tube([P(a, yT(a) + down), Math.max(0.6, 0.025 * S)], [P(b, yT(b) + down), Math.max(0.6, 0.025 * S)]), (X) => X > a && X < b), { line: false, over: true });
    if (o.pack === "saddle") put("pack", c2, any(tube([P(a + 0.25 * (b - a), yT(a) - 0.02 * S), 0.04 * S + 0.6], [P(m, yT(m)), 0.035 * S + 0.6], [P(b - 0.15 * (b - a), yT(b) - 0.035 * S), 0.04 * S + 0.6])), {});
    if (o.pack === "bags") put("pack", c2, tube([P(m - 0.12 * len, yT(m) + 0.35 * rc), 0.28 * rc + 0.8], [P(m + 0.1 * len, yT(m) + 0.4 * rc), 0.28 * rc + 0.8]), {});
    if (yes(0.4)) put("pack", c2, only(tube([P(m + 0.1 * len, yT(m) + down), Math.max(0.6, 0.02 * S)], [P(m + 0.12 * len, belly + 1), Math.max(0.6, 0.02 * S)]), trunk), { line: false, over: true, also: ["body", "chest"] });
  };
  if (o.pack && !packOver) paintPack();
  if (yes(0.5)) { paintLeg("hf", hf); paintLeg("ff", ff); } else { paintLeg("ff", ff); paintLeg("hf", hf); }
  if (o.pack && packOver) paintPack();
  // ── head ──
  const ear = (p, farSide) => {
    const k = hr * U(0.7, 1), d = farSide ? Math.max(0.6, o.far) : 1, c = yes(0.8) ? main0 : second, back = along - 90 - U(5, 35), opt = { dim: d, soft: !farSide, also: [] };
    if (of.ears === "none") return;
    if (of.ears === "point" || of.ears === "big" || of.ears === "small") { const l = k * { point: 1, big: 1.6, small: 0.65 }[of.ears], e = go(p, l, back), w = Math.max(0.9, l * 0.42); put("head", c, poly(go(p, w, back + 90), e, go(p, w, back - 90), go(p, w * 0.6, back + 180)), opt); if (!farSide && l > 4) put("head", toward(c, [240, 150, 140], 0.5), poly(go(p, w * 0.4, back + 90), go(p, l * 0.7, back), go(p, w * 0.4, back - 90)), { line: false, plain: true }); }
    if (of.ears === "round") put("head", c, oval(go(p, k * 0.35, back), Math.max(1, k * 0.42)), opt);
    if (of.ears === "flop" || of.ears === "fold") { const q = go(p, k * 0.3, back + 10); put("head", yes(0.6) ? second : c, tube([q, Math.max(0.9, k * 0.3)], [go(q, k * (of.ears === "fold" ? 0.6 : 1.1), U(85, 130)), Math.max(0.9, k * 0.34)]), opt); }
    if (of.ears === "leaf") put("head", c, tube([p, Math.max(0.6, k * 0.15)], [go(p, k * 0.65, along - 150 - U(0, 25)), Math.max(0.8, k * 0.28)], [go(p, k * 1.2, along - 155 - U(0, 25)), 0.5]), opt);
  };
  const crown = go(hc, hr * 0.8, along - 100 - U(0, 25)), horn = farSide => {
    const t = of.horns, d = farSide ? Math.max(0.55, o.far) : 1, w = Math.max(0.75, 0.022 * S), opt = { dim: d, also: [], lit: () => 0.2 }, p = farSide ? P(crown.x + hr * 0.2 + tw * 0.2, crown.y + hr * 0.02) : crown;
    if (!t) return;
    if (t === "antlers") {
      const l = (farSide ? farL : antL), a = antA + (farSide ? 14 : 0), e1 = go(p, l * 0.5, a), e2 = go(e1, l * 0.5, a + 22), g = [tube([p, w], [e1, w * 0.9], [e2, w * 0.7])], m = S > 30 ? 3 : 2;
      for (let i = 0; i < m; i++) { const b = i === 0 ? mix(p, e1, 0.55) : mix(e1, e2, (i - 0.6) / m * 1.1), x = go(b, l * U(0.18, 0.34), a + U(38, 70)); g.push(tube([b, w * 0.8], [x, w * 0.6])); }
      return put("horns", hornC, any(...g), { ...opt, line: antLine });
    }
    if (t === "spike") return put("horns", hornC, tube([p, w * 1.3], [go(p, hr * U(0.8, 1.5), along - 110), 0.5]), opt);
    if (t === "back") { const a = along - 120, q = go(p, hornL * 0.5, a), e = go(q, hornL * 0.6, a - U(25, 60)); return put("horns", hornC, tube([p, w * 1.9], [q, w * 1.4], [e, 0.5]), opt); }
    if (t === "bull") { const q = go(p, hornL * 0.45, along - (farSide ? 55 : 75)), e = go(q, hornL * 0.5, -80); return put("horns", hornC, tube([p, w * 1.9], [q, w * 1.6], [e, 0.5]), opt); }
    if (t === "unicorn") return farSide ? null : put("horns", hornC, tube([go(hc, hr * 0.85, along - 70), w * 1.4], [go(hc, hr * 0.85 + hornL * 1.1, along - 62), 0.45]), opt);
    if (t === "nose") { if (farSide) return; const b = go(mix(mc, tip, 0.85), mr * 0.8, along - 90); put("horns", hornC, tube([b, w * 2.4], [go(b, hornL * 0.75, along - 70), 0.5]), opt); const c2 = go(mix(mc, tip, 0.5), mr * 1.1, along - 90); return put("horns", hornC, tube([c2, w * 2], [go(c2, hornL * 0.35, along - 80), 0.5]), opt); }
    if (t === "tusks") { const b = go(mix(mc, tip, 0.78), mr * 0.5, along + 90), l = Math.max(2, U(0.06, 0.16) * S), dn = o.sort === "saber", e = dn ? go(b, l * 1.5, 88) : go(go(b, l * 0.5, along - 10), l * 0.7, along - 80); return put("horns", yes(0.9) ? hsv(44, 0.1, 0.95) : hornC, dn ? tube([b, w * 1.1], [e, 0.5]) : tube([b, w], [go(b, l * 0.5, along - 10), w], [e, 0.5]), { ...opt, dim: farSide ? 0.85 : 1, also: l < 3 ? ["head", "jaw"] : [] }); }
    if (t === "ram") { if (farSide) return; const c = go(hc, hr * 0.45, along - 150), R = hr * U(0.62, 0.95); put("horns", hornC, oval(c, R), opt); put("horns", dimmer(hornC, 0.7), tube(...[0, 60, 120, 180, 240].map((a, i) => [go(c, R * (0.62 - 0.1 * i), a - 60), Math.max(0.45, R * 0.07)])), { line: false, plain: true }); return put("horns", hornC, tube([go(c, R * 0.7, 70), R * 0.3], [go(c, R * 1.25, 25), 0.5]), { ...opt, soft: true }); }
  };
  const antL = U(0.28, 0.6) * S, farL = antL * U(0.8, 1), antA = U(-125, -85), antLine = S > 34 ? yes(0.5) : yes(0.2), hornL = Math.max(3, U(0.12, 0.32) * S);
  if (of.mane === "lion") put("neck", maneC, oval(mix(hc, nb, U(0.25, 0.5)), hr * U(1.5, 1.95), hr * U(1.6, 2.1), U(-25, 25)), { rough: true, also: ["head", "chest"] });
  if (of.mane === "horse" && bareNeck) { const a = go(hc, hr * 0.9, along - 115), w = U(0.035, 0.075) * S, off = p => go(p, nr * 0.75, of.up - 90); put("neck", maneC, tube([a, w * 0.8], [off(mix(hc, nb, 0.3)), w * 1.2], [off(mix(hc, nb, 0.75)), w * 1.3], [P(cC.x - 0.05 * rc, top + 0.1 * rc), w * 0.6]), { rough: true, also: ["head", "chest"] }); }
  ear(P(crown.x + hr * 0.35 + tw * 0.15, crown.y + hr * 0.08), true); horn(true);
  const jawBase = go(go(hc, hr * 0.1, along), hr * 0.42, along + 90), headF = any(oval(hc, hr, hr * U(0.9, 1)), tube([mc, hr * 0.78], [tip, mr])), headCol = (x, y) => { if (of.coat === "fox" || of.coat === "belly") { const v = -(x - hc.x) * Math.sin(along * Math.PI / 180) + (y - hc.y) * Math.cos(along * Math.PI / 180); if (v > hr * 0.3) return pale; } if (maskC && Math.hypot(x - tip.x, y - tip.y) < ml * 0.45) return maskC; return of.coat === "belly" || of.coat === "back" ? main0 : coat(x, y, main0); }, maskC = yes(0.2) ? (yes(0.5) ? deep : pale) : null;
  put("head", headCol, headF, { rough: true, soft: true, fused: bitsOf(near(nape, Math.max(1.5, hr * 0.5)), "head", nid) });
  // the lower jaw: under the mouth, in front of the corner of it
  const u = Math.cos(along * Math.PI / 180), v = Math.sin(along * Math.PI / 180), off = mr * U(0.1, 0.4), start = hr * U(0.25, 0.55), mAt = (x, y) => [(x - mc.x) * u + (y - mc.y) * v, -(x - mc.x) * v + (y - mc.y) * u], lipY = t => off * (0.4 + 0.6 * clamp(t / Math.max(1, ml), 0, 1)) + hr * 0.18 * (1 - clamp(t / Math.max(1, ml), 0, 1)), jawOn = ml + mr > 5.5 && mr > 1.5;
  if (of.snout ?? (o.sort === "pig" || (o.sort === "boar" && yes(0.6)))) put("head", toward(main0, [240, 170, 160], 0.5), oval(tip, Math.max(0.9, mr * 0.5), mr * 1.15, along), { soft: true });
  const jawPart = only(headF, (x, y) => { const [t, d] = mAt(x, y); return t > start && d > lipY(t); }), open = jawOn && (o.mouth === "open" || o.mouth === "teeth") && S > 24;
  if (jawOn) {
    const known = o.mouth !== "none" && o.line !== 0;
    for (let y = Math.floor(jawPart.box[1]) - 3; y < jawPart.box[3] + 3; y++) for (let x = Math.floor(jawPart.box[0]) - 3; x < jawPart.box[2] + 3; x++) { const i = y * W + x; if (x < 0 || y < 0 || x >= W || y >= Hh || main[i] !== L.head) continue; const [t, d] = mAt(x + 0.5, y + 0.5); if (t > start && d > lipY(t)) { main[i] = L.jaw; ok[i] |= (1 << L.jaw) | (known && d > lipY(t) + 0.5 && t > start + 1.2 ? 0 : 1 << L.head); if (known && d > lipY(t) + 0.9 && t > start + 1.6) ok[i] &= ~(1 << L.head); } else if (t > start - 1.5 && d > lipY(t) - 0.9) ok[i] |= 1 << L.jaw; }
    if (o.mouth !== "none") { const lw = open ? Math.max(0.8, mr * 0.28) : 0.5 + (S > 60 ? 0.4 : 0); put("jaw", open ? [120, 26, 36] : toward(ink, main0, 0.15), only(headF, (x, y) => { const [t, d] = mAt(x, y); return t > start && Math.abs(d - lipY(t)) < lw * (open ? clamp((t - start) / ml * 1.6, 0.3, 1) : 1); }), { line: false, plain: true, over: true, also: ["head"] }); }
    if (o.mouth === "teeth" && S > 30) for (let t = start + 2; t < ml; t += Math.max(2, 0.04 * S)) put("head", [244, 240, 224], tube([P(mc.x + u * t - v * (lipY(t) - 0.2), mc.y + v * t + u * (lipY(t) - 0.2)), Math.max(0.55, 0.012 * S)]), { line: false, plain: true, over: true, also: ["jaw"] });
  }
  if (of.mane === "beard") put("jaw", maneC, poly(go(mix(mc, tip, 0.35), mr, along + 90), go(mix(mc, tip, 0.85), mr, along + 90), P(mix(mc, tip, 0.5).x, mix(mc, tip, 0.5).y + hr * U(1.2, 2))), { also: ["head"], soft: true });
  // nose, eye
  const dark = [22, 18, 26], er = Math.max(0.7, hr * U(0.1, 0.2)), eye = go(go(hc, hr * U(0.25, 0.5), along), hr * U(0.1, 0.35), along - 90);
  put("head", yes(0.75) ? dark : [200, 110, 110], oval(go(tip, mr * 0.65, along - 35), Math.max(0.7, mr * 0.36)), { line: false, plain: true, over: true });
  if (o.eye === "white") put("head", [245, 245, 240], oval(eye, er * 1.8, er * 1.5), { line: false, plain: true, over: true });
  put("head", o.eye === "glow" ? hsv(pick(0, 50, 120, 200), 0.85, 1) : dark, oval(o.eye === "white" ? go(eye, er * 0.5, along) : eye, er * (o.eye === "white" ? 0.9 : 1.15)), { line: false, plain: true, over: true });
  if (of.horns !== "tusks") horn(false);
  ear(go(hc, hr * 0.72, along - 125), false);
  if (of.horns === "tusks") horn(false);
  if (of.mane === "horse" && bareNeck && yes(0.6)) put("head", maneC, tube([go(hc, hr * 0.9, along - 105), 0.025 * S + 0.6], [go(hc, hr * 0.7, along - 60), 0.02 * S + 0.5]), { soft: true, also: ["neck"] });
  if (o.collar) { const p = mix(nb, hc, bareNeck ? 0.6 : 0.75), a = of.up; put(nid, strange(), only(tube([go(p, nr * 1.5, a + 90), 0.03 * S + 0.6], [go(p, nr * 1.5, a - 90), 0.03 * S + 0.6]), (x, y) => neckF(x, y)), { line: false, over: true, also: ["neck", "head", "chest"] }); }

  // ── made messy ──
  const near4 = i => [i - 1, i + 1, i - W, i + W];
  const lum = i => 0.3 * rgb[i * 3] + 0.59 * rgb[i * 3 + 1] + 0.11 * rgb[i * 3 + 2];
  if (o.gloom) for (let i = W; i < n - W; i++) if (main[i] && !drawn[i]) { const y = (i / W) | 0, x = i % W, s = (y - top) / S + 0.35 * (grain(x / 4, y / 4) - 0.5); if (s > 1.02 - 0.5 * o.gloom && s < 1.02 && near4(i).some(j => drawn[j]) && noise[(i * 13) & 4095] < 0.75) { rgb.set(ink, i * 3); drawn[i] = 1; } }
  if (o.messy && o.line) {
    const add = [], cut = [];
    for (let i = W + 1; i < n - W - 1; i++) {
      const q = noise[(i * 29 + 7) & 4095], out = near4(i).some(j => !main[j]);
      if (drawn[i] && out && q < 0.1 * o.messy) cut.push(i);                                                          // the outline has holes …
      else if (main[i] && !drawn[i] && q < 0.12 * o.messy && near4(i).some(j => drawn[j])) add.push([i, 0]);            // … and is thicker elsewhere
      else if (main[i] && !drawn[i] && q > 1 - 0.22 * o.messy && near4(i).some(j => drawn[j])) add.push([i, 0.5]);      // mixed colours beside it
    }
    for (const i of cut) { const j = near4(i).find(k => main[k] && !drawn[k]); if (j !== undefined) { rgb.set(toward([...rgb.subarray(j * 3, j * 3 + 3)], ink, 0.35), i * 3); drawn[i] = 0; } }
    for (const [i, t] of add) { rgb.set(toward(ink, [...rgb.subarray(i * 3, i * 3 + 3)], t), i * 3); if (!t) drawn[i] = 1; }
  }
  // Where no line says how far up into the body a near leg goes, that is a matter of taste: around its upper bone both are right. Legs that are only stubs may be one piece
  for (const [k, q] of [["ff", ff], ["hf", hf]]) if (!(o.line && /drawn|open/.test(o.limbs))) {
    const R = k === "ff" ? 0.42 * rc : 0.58 * rh, zone = tube([q.sh, R * 1.2 + 1], [q.elbow, R * 0.9 + 1], [q.knee, th * 1.2 + 1]), up = 1 << L[`${LEG[k][0]}_upper_front`];
    for (let i = 0; i < n; i++) if ((main[i] === L.body || main[i] === L.chest) && zone(i % W + 0.5, ((i / W) | 0) + 0.5)) ok[i] |= up;
  }
  for (const [k, q] of [["ff", ff], ["fb", fb], ["hf", hf], ["hb", hb]]) if (G - belly < Math.max(8, 0.75 * rc) || q.foot.y - q.knee.y < Math.max(4.5, 0.2 * (q.foot.y - q.sh.y))) { const both = ["upper", "lower"].reduce((v, h) => v | (1 << L[`${LEG[k][0]}_${h}_${LEG[k][1]}`]), 0); for (let i = 0; i < n; i++) if ((both >> main[i]) & 1) ok[i] |= both; }
  // an outline may belong to any part it touches
  const own = ok.slice(), reachOut = o.line > 1 ? 2 : 1;
  for (let i = 0; i < n; i++) if (main[i] && (drawn[i] || lum(i) < 34)) { const x = i % W, y = (i / W) | 0; for (let b = -reachOut; b <= reachOut; b++) for (let a = -reachOut; a <= reachOut; a++) if (Math.abs(a) + Math.abs(b) <= reachOut && x + a >= 0 && x + a < W && y + b >= 0 && y + b < Hh && main[i + b * W + a]) ok[i] |= own[i + b * W + a]; }
  // few colours
  const rgba = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) if (main[i]) rgba.set([rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2], 255], i * 4);
  if (o.colors) reduce(rgba, main, o.colors, r);
  // the biggest piece only
  keepOne(main, ok, rgba, W, Hh);
  const f = frameFromRegion(rgba, W, Hh);
  let X0 = W, Y0 = Hh;
  for (let i = 0; i < n; i++) if (main[i]) { X0 = Math.min(X0, i % W); Y0 = Math.min(Y0, (i / W) | 0); }
  const crop = a => { const t = new a.constructor(f.w * f.h); for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) t[y * f.w + x] = a[(y + Y0) * W + x + X0]; return t; }, at = p => ({ x: p.x - X0, y: p.y - Y0 });
  const bones = { rump: at(P(cH.x, cH.y)), back: at(P((cC.x + cH.x) / 2 + 0.05 * len, (cC.y + cH.y) / 2 - 0.1 * rc)), neck: at(P(nb.x, nb.y)), head: at(nape), jaw: at(jawBase), tail: at(tp ? tailAt : P(tailAt.x + 1, tailAt.y)) };
  for (const [k, q] of [["ff", ff], ["fb", fb], ["hf", hf], ["hb", hb]]) { const [pair, side] = LEG[k], fr = pair === "fore"; bones[`${fr ? "shoulder" : "hip"}_${side}`] = at(q.sh); bones[`${fr ? "knee" : "hock"}_${side}`] = at(q.knee); bones[`${fr ? "hand" : "foot"}_${side}`] = at(P(q.foot.x, q.foot.y - 1)); }
  return { f, main: crop(main), ok: crop(ok), bones, what: o };
}

/** median cut: not more than k colours */
function reduce(rgba, main, k) {
  const px = [];
  for (let i = 0; i < main.length; i++) if (main[i]) px.push(i);
  let boxes = [px];
  while (boxes.length < k) {
    let best = -1, bv = 0, ch = 0;
    boxes.forEach((b, j) => { if (b.length < 2) return; for (let c = 0; c < 3; c++) { let lo = 255, hi = 0; for (const i of b) { const v = rgba[i * 4 + c]; if (v < lo) lo = v; if (v > hi) hi = v; } const s = (hi - lo) * Math.sqrt(Math.sqrt(b.length)); if (hi > lo && s > bv) { bv = s; best = j; ch = c; } } });
    if (best < 0) break;
    const b = boxes[best].sort((p, q) => rgba[p * 4 + ch] - rgba[q * 4 + ch] || p - q), lo = rgba[b[0] * 4 + ch], hi = rgba[b.at(-1) * 4 + ch], m = (lo + hi) / 2, at = clamp(b.findIndex(i => rgba[i * 4 + ch] > m), 1, b.length - 1);
    boxes.splice(best, 1, b.slice(0, at), b.slice(at));
  }
  for (const b of boxes) { const s = [0, 0, 0]; for (const i of b) for (let c = 0; c < 3; c++) s[c] += rgba[i * 4 + c]; for (const i of b) for (let c = 0; c < 3; c++) rgba[i * 4 + c] = s[c] / b.length; }
}
/** specks that hang on nothing go away */
function keepOne(main, ok, rgba, W, H) {
  const seen = new Uint8Array(main.length), all = [];
  for (let s = 0; s < main.length; s++) if (main[s] && !seen[s]) { const px = [s]; seen[s] = 1; for (let a = 0; a < px.length; a++) { const x = px[a] % W, y = (px[a] / W) | 0; for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) if (x + c >= 0 && x + c < W && y + b >= 0 && y + b < H) { const j = px[a] + b * W + c; if (main[j] && !seen[j]) { seen[j] = 1; px.push(j); } } } all.push(px); }
  all.sort((a, b) => b.length - a.length);
  for (const px of all.slice(1)) for (const i of px) { main[i] = 0; ok[i] = 0; rgba.fill(0, i * 4, i * 4 + 4); }
}

/** how much of it is right. worst: the biggest share of a part's pixels (or of the picture) that went to one other part */
export function beastScore(g, lab) {
  const { main, ok } = g, n = main.length, wrong = new Map(), count = new Array(beast.parts.length + 1).fill(0);
  let all = 0, right = 0;
  for (let i = 0; i < n; i++) {
    if (!main[i]) continue;
    all++; count[main[i]]++;
    if ((ok[i] >>> lab[i]) & 1) right++; else { const k = main[i] * 64 + lab[i]; wrong.set(k, (wrong.get(k) || 0) + 1); }
  }
  const top = [...wrong].sort((a, b) => b[1] - a[1])[0];
  return { all: right / all, worst: top ? top[1] / all : 0, at: top ? `${beast.parts[(top[0] >> 6) - 1].id} → ${beast.parts[(top[0] & 63) - 1]?.id}` : "", wrong, count };
}
