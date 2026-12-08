/**
 * Made-up animals with many legs whose parts are known: spiders, crabs, scorpions, beetles, ants, 16 to 130 pixels high, from the side (looking right)
 * or three quarters from the front; with and without outline, thin and thick legs of 1 to 3 pieces, far legs darker, hidden or of the same colour,
 * patterns, clean or as messy as a picture that was made smaller (mixed edge colours, gaps in the outline). Nobody has real ones in the library, so
 * this is all the cut is tried on.
 *
 *   spiderFigure(seed, want) → { f: frame, main: labels (shared/bodies/spider.js parts), ok: accepted labels as bits, bones: { <joint>: point }, what }
 *                              `want` fixes any of the choices: { what: "crab", H: 24, line: "none", view: "front", messy: 0, … }
 *                              want.fresh: the sorts in FRESH, which the cut was never adjusted to (and the net never saw): only for the last exam
 *   spiderScore(figure, labels) → { all, legs, torn, lost, n, bits, stuck, parts }: share of the pixels with an accepted part. Which leg is the first one and which
 *                              one the far one doesn't matter, only that a leg is one leg. torn, lost of n: legs seen whole that are in two, or left in something
 *                              else; stuck of bits: legs of which only a bit looks out behind others, and that bit belongs to another one
 */
import { PARTS, LEGS } from "../../shared/bodies/spider.js";
import { frameFromRegion } from "../../shared/character.js";

export const L = Object.fromEntries(PARTS.map((p, i) => [p.id, i + 1]));
const rng = seed => { seed = (seed * 2654435761 + 12345) >>> 0; return () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const hsv = (h, s, v) => { h = ((h % 360) + 360) % 360; s = clamp(s, 0, 1); v = clamp(v, 0, 1); const f = n => { const k = (n + h / 60) % 6; return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)))); }; return [f(5), f(3), f(1)]; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mix = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }), dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const oval = (c, rx, ry = rx, t = 0) => { const s = Math.sin(t), q = Math.cos(t); return (x, y) => { const u = x - c.x, v = y - c.y; return ((u * q + v * s) / rx) ** 2 + ((v * q - u * s) / ry) ** 2 <= 1; }; };
const poly = p => (x, y) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i].y > y) !== (p[j].y > y) && x < (p[j].x - p[i].x) * (y - p[i].y) / (p[j].y - p[i].y) + p[i].x) c = !c; return c; };
/** how far along a chain of points (0 … its number of pieces) the nearest place is, and how far away in widths */
function along(pts, r, x, y) {
  let best = Infinity, at = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1], vx = b.x - a.x, vy = b.y - a.y, k = clamp(((x - a.x) * vx + (y - a.y) * vy) / (vx * vx + vy * vy || 1), 0, 1), d = Math.hypot(x - a.x - k * vx, y - a.y - k * vy) / (r[i] + (r[i + 1] - r[i]) * k);
    if (d < best - 1e-9) { best = d; at = i + k; }
  }
  return { d: best, at };
}

export const SORTS = ["spider", "spider", "spider", "crab", "crab", "scorpion", "scorpion", "beetle", "beetle", "ant", "hermit", "lobster", "mantis", "toon", "toon", "toon", "toon"], FRESH = ["robot", "tick"];

export function spiderFigure(seed, want = {}) {
  const r = rng(seed), U = (a, b) => a + (b - a) * r(), yes = p => r() < p, pick = (...l) => l[Math.floor(r() * l.length)], o = {};
  const choose = (k, v) => (o[k] = k in want ? want[k] : v);
  // ── what kind of animal ──
  choose("what", want.fresh ? pick(...FRESH) : pick(...SORTS));
  const H = choose("H", Math.max(16, Math.round(yes(0.2) ? U(13, 30) : yes(0.75) ? U(16, 64) : U(64, 130)))), W = o.what;
  choose("view", { spider: yes(0.35), crab: yes(0.65), tick: yes(0.5), robot: yes(0.3), toon: true }[W] ? "front" : "side");
  choose("line", pick("each", "each", "each", "each", "outer", "own", "own", "none")); choose("tones", pick(1, 2, 3, 3, 4)); choose("messy", yes(0.45) ? pick(1, 2, 3) : 0);
  choose("near", { beetle: 3, ant: 3, mantis: 2, robot: pick(2, 3), toon: pick(2, 3, 3, 4, 4, 4) }[W] || (W === "crab" ? pick(3, 4, 4) : pick(3, 4, 4, 4, 4))); choose("far", o.view === "front" ? o.near : pick(0, 1, 2, o.near, o.near, o.near));
  choose("thin", { spider: U(0.35, 1.5), ant: U(0.35, 1), beetle: U(0.5, 1.5) }[W] || U(0.6, 1.5)); choose("farShade", pick(1, 1, 0.85, 0.7, 0.55)); choose("legColour", pick("same", "same", "same", "dark", "other", yes(0.4) ? "ink" : "other")); choose("smooth", yes(0.15)); choose("tips", yes(0.12) ? U(0.2, 0.6) : 0); choose("how", W === "toon" ? pick("comb", "fan", "fan", "stub", "arch", "arch") : null); choose("bands", yes(0.14)); choose("hairy", W === "spider" && yes(0.15)); choose("pieces", pick(2, 2, 2, 3)); choose("thigh", yes(0.3) ? U(1.2, 2) : 1); choose("over", yes(W === "crab" || W === "beetle" ? 0.2 : 0.55));
  choose("pattern", pick("none", "none", "spots", "stripes", "mark", "belly", "rim")); choose("noise", yes(0.2) ? U(2, 9) : 0); choose("dither", yes(0.15)); choose("cut", yes(0.15) ? pick("foot", "gap") : "none");
  choose("extra", yes(0.2) ? pick("spikes", "spikes", "load", "strap") : "none"); choose("wobble", yes(0.5) ? U(0.004, 0.03) : 0);
  choose("knobs", yes(0.18)); choose("fuzz", yes(0.15)); choose("blotch", yes(0.2) ? U(0.08, 0.3) : 0); choose("bow", yes(0.3) ? U(-0.12, 0.2) : 0); choose("arms", (W === "spider" || W === "beetle") && o.view === "side" && yes(0.08));
  // ── measures: the unit is about half the length of the body, y goes up from the ground ──
  const items = [], B = {}, pt = (x, y) => ({ x, y }), dirt = [];
  const blob = (id, c, rx, ry, t = 0, more = {}) => items.push({ id, at: c, rx, ry, t, kind: "oval", ...more }), box = (id, pts, more = {}) => items.push({ id, pts, kind: "poly", ...more }), chain = (ids, pts, rad, more = {}) => items.push({ ids, pts, rad, kind: "chain", ...more });
  const kneeUp = U(0.1, 1), legR = 0.085 * o.thin, far = o.farShade;
  /** one leg: hip, knee, foot; n = its name: "1_front" */
  const leg = (n, hip, knee, foot, { shade = 1, size = 1 } = {}) => {
    const pts = [hip, knee], rad = [legR * 1.15 * size * o.thigh, legR * size * (o.knobs ? 1.6 : 1)];
    if (o.pieces === 3) { const m = mix(knee, foot, U(0.35, 0.6)); pts.push(pt(m.x + (foot.x - hip.x) * U(0, 0.12), m.y + U(0, 0.1))); rad.push(legR * 0.85 * size); }
    else if (o.bow) { const m = mix(knee, foot, 0.5), l = dist(knee, foot), s = Math.sign(foot.x - hip.x) || 1; pts.push(pt(m.x + s * l * o.bow, m.y + l * Math.abs(o.bow) * 0.4)); rad.push(legR * 0.8 * size); }
    pts.push(foot); rad.push(legR * (yes(0.7) ? 0.45 : 0.9) * size);
    B[`hip_${n}`] = hip; B[`knee_${n}`] = knee; B[`foot_${n}`] = foot;
    chain([`leg${n[0]}_upper_${n.slice(2)}`, `leg${n[0]}_lower_${n.slice(2)}`], pts, rad, { shade, col: "leg", leg: n });
  };
  /** legs from the side: hips between x0 and x1 at height y, feet spread out around them */
  const sideLegs = (side, x0, x1, y, { spread, high, size = [] }) => {
    const k = side === "front" ? o.near : o.far, all = side === "front" ? 1 : far, off = side === "front" ? 0 : U(-0.22, 0.22), up = side === "front" ? 0 : U(0, 0.16), list = [];
    const skip = side === "back" && k < o.near ? Math.floor(U(0, o.near - k + 1)) : 0;
    for (let i = 0; i < k; i++) {
      const j = i + skip, t = o.near > 1 ? j / (o.near - 1) : 0.5, hip = pt(x1 + (x0 - x1) * t + U(-0.03, 0.03), y + U(-0.04, 0.04) + up * 0.4), lean = 1 - 2 * t, out = lean * spread * U(0.85, 1.15) + (Math.abs(lean) < 0.2 ? U(-0.25, 0.25) : 0);
      const foot = pt(hip.x + out + off, up + U(0, 0.03)), bend = U(0.35, 0.6), knee = pt(hip.x + (foot.x - hip.x) * bend, hip.y + high * U(0.8, 1.2) * (0.75 + 0.25 * Math.abs(lean)));
      list.push(() => leg(`${i + 1}_${side}`, hip, knee, foot, { shade: all, size: size[j] || 1 }));
    }
    // (the ones in the middle lie over the outer ones, or the other way round)
    for (const f of yes(0.5) ? list : list.reverse()) f();
  };
  /** legs from the front: half of them on each side. The ones on the right are the near ones */
  const frontLegs = (c, rx, ry, spread, high) => {
    for (const s of [-1, 1]) for (let i = 0; i < o.near; i++) {
      const t = o.near > 1 ? i / (o.near - 1) : 0, hip = pt(c.x + s * rx * (0.82 - 0.3 * t), c.y - ry * (0.1 + 0.6 * t)), foot = pt(hip.x + s * spread * (1 - 0.62 * t) * U(0.9, 1.1), U(0, 0.06) + 0.12 * (1 - t) * U(0, 1)), knee = pt(hip.x + s * Math.abs(foot.x - hip.x) * U(0.4, 0.65), hip.y + high * (1 - 0.5 * t) * U(0.8, 1.2));
      leg(`${s > 0 ? i + 1 : o.near - i}_${s > 0 ? "front" : "back"}`, hip, knee, foot);
    }
  };
  /** an arm with a pincer. a: shoulder, dir: where it goes (degrees, 0 = right, 90 = up), open */
  const claw = (side, a, l1, d1, l2, d2, size, shade = 1) => {
    const go = (p, l, d) => pt(p.x + l * Math.cos(d * Math.PI / 180), p.y + l * Math.sin(d * Math.PI / 180)), e = go(a, l1, d1), wr = go(e, l2, d2), dir = d2 + U(-25, 25) * (yes(0.5) ? 1 : 0), w = size * U(0.5, 0.7), m = go(wr, size * 0.5, dir), open = U(6, 26), armR = legR * U(1.1, 1.8);
    const bend = yes(0.5) ? 1 : -1, base = go(m, size * 0.25, dir + 40 * bend), tip = (l, d, p) => go(p, l, d);
    B[`shoulder_${side}`] = a; B[`wrist_${side}`] = wr; B[`hinge_${side}`] = base; B[`tip_${side}`] = go(wr, size * 1.5, dir);
    chain([`arm_${side}`], [a, e, wr], [armR, armR * 0.85, armR * 0.9], { shade, col: "leg" });
    blob(`claw_${side}`, m, size * 0.56, w * 0.56, dir * Math.PI / 180, { shade, col: "claw", group: `claw_${side}` });
    // the two fingers: from the palm, curving towards each other
    const finger = (id, s, wide) => { const p = go(m, size * 0.3, dir + 55 * s), q = tip(size * 0.45, dir + (open + 12) * s, p), t2 = tip(size * 0.42, dir - 14 * s, q); chain([id], [p, q, t2], [w * wide, w * wide * 0.8, w * 0.07], { shade, col: "claw", group: `claw_${side}` }); };
    finger(`finger_${side}`, bend, 0.22); finger(`claw_${side}`, -bend, 0.27);
  };
  const eyes = (c, s, n = 2, up = 0) => { for (let i = 0; i < n; i++) dirt.push({ c: pt(c.x - i * s * 2.4, c.y + (i % 2 ? up : 0)), s, kind: "eye" }); };
  const face = (c, rx, ry) => { const s = U(0.1, 0.34) * Math.min(rx, ry) * 1.2, d = Math.max(s * 1.15, rx * U(0.2, 0.55)), up = U(-0.1, 0.5) * ry, n = pick(2, 2, 2, 2, 4, 1); if (n === 1) dirt.push({ c: pt(c.x, c.y + up), s: s * 1.3, kind: "eye" }); else for (let i = 0; i < n; i++) dirt.push({ c: pt(c.x + (i % 2 ? 1 : -1) * d * (i > 1 ? 0.5 : 1), c.y + up + (i > 1 ? s * 1.9 : 0)), s: i > 1 ? s * 0.6 : s, kind: "eye" }); if (yes(0.35)) dirt.push({ c: pt(c.x, c.y + up - s - ry * U(0.15, 0.35)), s: rx * U(0.12, 0.4), tall: ry * U(0.05, 0.16), kind: "mouth" }); };
  const feelers = (from, l, d, n = 2) => { B.feeler = from; for (let i = 0; i < n; i++) { const a = (d + i * U(12, 30)) * Math.PI / 180, e = pt(from.x + l * 0.5 * Math.cos(a), from.y + l * 0.5 * Math.sin(a)), b = a - U(-0.2, 1), t = pt(e.x + l * 0.6 * Math.cos(b), e.y + l * 0.6 * Math.sin(b)); chain(["feelers"], [from, e, t], [0.035, 0.03, yes(0.2) ? 0.07 : 0.025], { shade: i ? far : 1, col: "leg", fine: true }); } };
  const jaws = (from, l, d, n = 2, fat = 0.07) => { B.jaw = from; for (let i = 0; i < n; i++) { const a = (d + i * 24) * Math.PI / 180, e = pt(from.x + l * 0.6 * Math.cos(a), from.y + l * 0.6 * Math.sin(a)), b = a - 0.7, t = pt(e.x + l * 0.5 * Math.cos(b), e.y + l * 0.5 * Math.sin(b)); chain(["jaws"], [from, e, t], [fat, fat * 0.8, fat * 0.3], { col: yes(0.4) ? "jaw" : "leg", shade: i ? 0.8 : 1, fine: true }); } };

  if (W === "spider" && o.view === "side") {
    const a = U(0.42, 0.6), b = a * U(0.6, 0.85), y = U(0.45, 1.05), big = U(0.55, 1.15), by = big * U(0.68, 1), T = pt(0, y), A = pt(-a * 0.75 - big * 0.82, y + U(-0.05, 0.45) * big), high = U(0.05, 1) * kneeUp * 1.4 + 0.25, spread = U(1.3, 2.2);
    if (A.y - by < 0.12) A.y = by + U(0.12, 0.3);
    B.middle = T; B.waist = pt(-a * 0.8, (2 * T.y + A.y) / 3);
    if (o.far) sideLegs("back", -a * 0.5, a * 0.6, y, { spread, high });
    const over = yes(0.5), belly = () => blob("abdomen", A, big, by, U(-0.35, 0.15), { col: "back", pattern: true });
    if (over) belly();
    if (yes(0.6)) jaws(pt(a * 0.85, y - b * 0.3), U(0.18, 0.34), U(-95, -50), yes(0.6) ? 2 : 1);
    blob("body", T, a, b, U(-0.1, 0.1), { col: "main" });
    if (!over) belly();
    if (yes(0.3)) { const c = pt(a * 0.95, y + U(-0.05, 0.1)), q = a * U(0.4, 0.6); blob("head", c, q, q * 0.9, 0, { col: "main" }); B.neck = pt(a * 0.7, y); eyes(pt(c.x + q * 0.45, c.y + q * 0.2), U(0.05, 0.1)); } else eyes(pt(a * 0.65, y + b * 0.25), U(0.05, 0.11), pick(1, 2, 3), b * 0.2);
    if (yes(0.25)) feelers(pt(a * 0.8, y), U(0.35, 0.6), U(-30, 20), 1);
    if (o.arms) claw("front", pt(a * 0.8, y - b * 0.2), U(0.25, 0.5), U(-30, 40), U(0.2, 0.4), U(-20, 60), U(0.3, 0.5));
    sideLegs("front", -a * 0.55, a * 0.6, y - (o.over ? b * U(0, 0.4) : b * U(0.5, 0.8)), { spread, high });
  } else if (W === "spider" || W === "tick") {
    // a ball with legs on both sides
    const R = U(0.6, 0.9), q = R * U(0.75, 1), y = U(0.55, 1) + (W === "tick" ? -0.2 : 0), T = pt(0, Math.max(y, q * 0.9)), high = 0.3 + 1.1 * kneeUp;
    B.middle = T;
    if (W === "spider" && yes(0.5)) { const c = pt(U(-0.5, 0), T.y + q * U(0.5, 0.9)); blob("abdomen", c, R * U(0.9, 1.3), q * U(0.9, 1.2), 0, { col: "back", pattern: true }); B.waist = mix(c, T, 0.5); }
    if (yes(0.5)) { frontLegs(T, R, q, U(0.9, 1.7), high); blob("body", T, R, q, 0, { col: "main", pattern: !B.waist }); } else { blob("body", T, R, q, 0, { col: "main", pattern: !B.waist }); frontLegs(T, R, q, U(0.9, 1.7), high); }
    eyes(pt(T.x + R * 0.45, T.y + q * 0.1), U(0.07, 0.18), pick(2, 2, 4), q * 0.3);
    if (yes(0.5)) jaws(pt(T.x + R * 0.2, T.y - q * 0.6), U(0.15, 0.3), -100);
  } else if (W === "crab") {
    const R = U(0.8, 1.15), q = R * U(0.45, 0.72), y = q * U(0.85, 1.1) + U(0.1, 0.55), T = pt(0, y), big = U(0.45, 1), high = 0.05 + 0.5 * kneeUp, shell = () => { if (yes(0.6)) blob("body", T, R, q, 0, { col: "main", pattern: true }); else { const t = U(0.55, 0.8); box("body", [pt(-R, y + q * 0.25), pt(-R * t, y + q), pt(R * t, y + q), pt(R, y + q * 0.25), pt(R * 0.6, y - q), pt(-R * 0.6, y - q)], { col: "main", pattern: true, at: T, rx: R, ry: q }); } };
    B.middle = T;
    const eyeR = yes(0.35) ? U(0.14, 0.26) : 0.11, stalks = () => { if (yes(0.75)) { B.feeler = pt(R * (o.view === "front" ? 0 : 0.5), y + q * 0.9); for (const s of [-1, 1]) { const x = (o.view === "front" ? s * 0.28 : 0.6 + 0.16 * s) * R, l = U(0.12, 0.4); chain(["feelers"], [pt(x, y + q * 0.8), pt(x + 0.05 * s, y + q + l)], [0.05, 0.05], { col: "main", fine: true }); blob("feelers", pt(x + 0.05 * s, y + q + l), eyeR, eyeR, 0, { col: eyeR > 0.13 ? "white" : "eye", fine: true }); if (eyeR > 0.13) dirt.push({ c: pt(x + 0.05 * s, y + q + l), s: eyeR * 0.45, kind: "dark" }); } } else eyes(pt(R * 0.3, y + q * 0.3), U(0.07, 0.14)); };
    if (o.view === "front") {
      frontLegs(T, R, q, U(0.6, 1.2), high);
      const d = U(-35, 70), l1 = U(0.25, 0.5), l2 = U(0.2, 0.45), d2 = yes(0.3) ? U(0, 60) : U(50, 110), small = yes(0.2) ? U(0.4, 0.7) : 1;
      const arms = () => { claw("back", pt(-R * 0.75, y + q * 0.2), l1, 180 - d, l2, 180 - d2, big * small); claw("front", pt(R * 0.75, y + q * 0.2), l1, d, l2, d2, big); };
      if (yes(0.5)) { arms(); shell(); stalks(); } else { shell(); stalks(); arms(); }
    } else {
      const d = U(-20, 50), l1 = U(0.25, 0.5), l2 = U(0.25, 0.5), d2 = U(0, 75);
      claw("back", pt(R * 0.75, y + q * 0.25), l1 * 1.15, d + U(10, 30), l2, d2 + U(0, 25), big * U(0.8, 1), far);
      if (o.far) sideLegs("back", -R * 0.7, R * 0.5, y - q * 0.3, { spread: U(0.6, 1.1), high });
      shell(); stalks();
      sideLegs("front", -R * 0.7, R * 0.5, y - q * (o.over ? 0.2 : 0.65), { spread: U(0.6, 1.1), high });
      claw("front", pt(R * 0.6, y - q * 0.15), l1, d, l2, d2, big);
    }
  } else if (W === "scorpion" || W === "lobster") {
    const R = U(0.75, 1.1), q = R * U(0.24, 0.42), y = q + U(0.1, 0.5), T = pt(0, y), high = 0.1 + 0.6 * kneeUp, big = U(0.35, 0.65), d = U(-20, 45), l1 = U(0.3, 0.55), l2 = U(0.2, 0.45), d2 = U(-15, 45);
    B.middle = T;
    claw("back", pt(R * 0.8, y + 0.02), l1 * 1.1, d + U(8, 30), l2, d2 + U(0, 25), big * U(0.8, 1), far);
    if (o.far) sideLegs("back", -R * 0.35, R * 0.6, y, { spread: U(0.7, 1.2), high });
    // the tail: up from behind and forward over the back (a lobster: straight back)
    const n = 5, l = W === "lobster" ? U(0.26, 0.36) : U(0.36, 0.52), seg = [pt(-R * 0.85, y + q * 0.1)], curl = U(26, 40);
    let a = W === "lobster" ? U(160, 190) : U(125, 175);
    for (let i = 0; i < n; i++) { seg.push(pt(seg[i].x + l * Math.cos(a * Math.PI / 180), seg[i].y + l * Math.sin(a * Math.PI / 180))); a -= W === "lobster" ? U(-8, 12) : curl * U(0.8, 1.2); }
    const fat = U(0.12, 0.2), end = seg[n], tip = W === "lobster" ? a : a - 10, st = pt(end.x + 0.2 * Math.cos(tip * Math.PI / 180), end.y + 0.2 * Math.sin(tip * Math.PI / 180)), sp = pt(st.x + 0.3 * Math.cos((tip - 45) * Math.PI / 180), st.y + 0.3 * Math.sin((tip - 45) * Math.PI / 180)), front = yes(0.5);
    B.tail1 = seg[0]; B.tail2 = mix(seg[1], seg[2], 0.67); B.tail3 = mix(seg[3], seg[4], 0.33); B.sting = end; B.tip = sp;
    const tail = () => { if (yes(0.6)) for (let i = 0; i < n; i++) blob("tail", mix(seg[i], seg[i + 1], 0.5), l * 0.62, fat * (1.2 - 0.08 * i), Math.atan2(seg[i + 1].y - seg[i].y, seg[i + 1].x - seg[i].x), { col: "main", bead: true }); else chain(["tail"], seg, seg.map((_, i) => fat * (1.2 - 0.08 * i)), { col: "main" }); if (W === "lobster") for (const s of [-1, 0, 1]) blob("sting", pt(end.x + 0.16 * Math.cos((tip + 32 * s) * Math.PI / 180), end.y + 0.16 * Math.sin((tip + 32 * s) * Math.PI / 180)), 0.22, 0.1, (tip + 32 * s) * Math.PI / 180, { col: "main" }); else { blob("sting", st, fat * 1.25, fat, tip * Math.PI / 180, { col: yes(0.6) ? "main" : "jaw", group: "sting" }); chain(["sting"], [st, mix(st, sp, 0.6), sp], [fat * 0.6, fat * 0.35, fat * 0.12], { col: yes(0.5) ? "jaw" : "main", group: "sting" }); } };
    if (!front) tail();
    blob("body", T, R, q, U(-0.08, 0.12), { col: "main", pattern: true, rings: yes(0.6) });
    if (front) tail();
    if (yes(0.25)) { const c = pt(R * 0.95, y + 0.03), h = q * U(0.7, 1); blob("head", c, h, h * 0.8, 0, { col: "main" }); B.neck = pt(R * 0.8, y); eyes(pt(c.x + h * 0.4, c.y + h * 0.3), U(0.04, 0.08)); } else eyes(pt(R * 0.75, y + q * 0.3), U(0.04, 0.08), pick(1, 2));
    if (yes(0.35)) jaws(pt(R * 0.95, y - q * 0.1), U(0.12, 0.2), -20);
    if (W === "lobster") feelers(pt(R, y + q * 0.3), U(0.8, 1.4), U(30, 60));
    sideLegs("front", -R * 0.35, R * 0.6, y - q * (o.over ? 0.1 : 0.6), { spread: U(0.7, 1.2), high });
    claw("front", pt(R * 0.75, y - q * 0.3), l1, d, l2, d2, big);
  } else if (W === "beetle" || W === "hermit") {
    const R = U(0.8, 1.1), q = R * U(0.6, 1.2), y0 = U(0.12, 0.45), T = pt(0, y0), dome = [], flat = U(0.1, 0.3), high = 0.05 + 0.35 * kneeUp;
    for (let i = 0; i <= 18; i++) { const t = Math.PI * i / 18; dome.push(pt(R * Math.cos(t) * (1 + 0.05 * Math.cos(t)), y0 + flat * q + q * Math.sin(t) ** 0.85 * (1 - flat))); }
    for (let i = 1; i < 8; i++) { const t = Math.PI * (1 + i / 8); dome.push(pt(R * Math.cos(t) * 0.97, y0 + flat * q + flat * q * 1.2 * Math.sin(t))); }
    B.middle = pt(0, y0 + q * 0.4);
    const size = W === "hermit" ? [1, 1, 1] : [1, 1, U(1, 1.4)], hipY = y0 + q * (o.over ? 0.25 : 0.06);
    if (o.far) sideLegs("back", -R * 0.55, R * 0.65, y0 + q * 0.15, { spread: U(0.35, 0.8), high, size });
    const hx = R * U(0.95, 1.12), hr = q * U(0.3, 0.5), hc = pt(hx, y0 + hr * U(0.7, 1.2)), neck = yes(0.5);
    B.neck = pt(R * 0.88, y0 + q * 0.3);
    const head = () => {
      if (yes(0.6)) feelers(pt(hc.x + hr * 0.3, hc.y + hr * 0.6), U(0.3, 0.7), U(20, 60), yes(0.7) ? 2 : 1);
      if (yes(0.4)) jaws(pt(hc.x + hr * 0.7, hc.y - hr * 0.2), U(0.2, 0.7), U(-20, 25), 2, U(0.05, 0.09));
      blob("head", hc, hr * 1.1, hr, 0, { col: pick("back", "back", "main", "main", "leg") });
      if (yes(0.25) && W === "beetle") { const h = U(0.35, 0.8); chain(["head"], [pt(hc.x + hr * 0.3, hc.y + hr * 0.5), pt(hc.x + hr * 0.9, hc.y + hr + h * 0.5), pt(hc.x + hr * 0.6, hc.y + hr + h)], [0.1, 0.07, 0.03], { col: "jaw" }); }
      eyes(pt(hc.x + hr * 0.4, hc.y + hr * 0.25), U(0.05, 0.1), pick(1, 2));
    };
    if (W === "hermit") { claw("back", pt(R * 0.9, y0 + 0.1), 0.3, 20, 0.2, 35, 0.4, far); }
    if (!neck) head();
    if (W === "hermit") { const c = pt(-R * 0.3, y0 + q * 0.75); for (let i = 0; i < 4; i++) blob("abdomen", pt(c.x - i * R * 0.22, c.y + i * q * 0.34), R * (0.8 - 0.18 * i), q * (0.75 - 0.16 * i), 0.6, { col: "back", pattern: i === 0 }); B.waist = c; blob("body", pt(R * 0.35, y0 + q * 0.2), R * 0.55, q * 0.3, 0, { col: "main" }); }
    else box("body", dome, { col: "main", pattern: true, at: B.middle, rx: R, ry: q * 0.8, seam: yes(0.5) ? U(0.25, 0.5) : null });
    if (neck) head();
    sideLegs("front", -R * 0.55, R * 0.65, hipY, { spread: U(0.35, 0.8), high, size });
    if (W === "hermit") claw("front", pt(R * 0.85, y0 + 0.05), 0.3, 0, 0.2, 10, 0.55); else if (o.arms) claw("front", pt(R * 0.85, y0 + q * 0.2), U(0.25, 0.5), U(-30, 40), U(0.2, 0.4), U(-20, 60), U(0.3, 0.5));
  } else if (W === "ant" || W === "mantis") {
    const a = U(0.26, 0.4), y = U(0.5, 0.85), T = pt(0, y), hr = U(0.28, 0.45), g = U(0.4, 0.75), gy = g * U(0.65, 0.95), up = U(0, 0.3), high = 0.15 + 0.6 * kneeUp, Hc = pt(a + hr * U(0.75, 1.05), y + up + (W === "mantis" ? 0.9 : 0)), A = pt(-a - g * U(0.8, 1), Math.max(gy + 0.12, y + U(-0.15, 0.25)));
    B.middle = T; B.neck = mix(T, Hc, a / (a + hr)); B.waist = pt(-a * 0.95, y);
    if (o.far) sideLegs("back", -a * 0.8, a * 0.8, y, { spread: U(0.8, 1.4), high });
    blob("abdomen", A, g, gy, U(-0.25, 0.3), { col: yes(0.6) ? "main" : "back", pattern: true, rings: yes(0.4) });
    if (yes(0.5)) chain(["body"], [T, pt(A.x + g * 0.8, (A.y + y) / 2)], [0.12, 0.1], { col: "main" });
    if (W === "mantis") chain(["body"], [T, Hc], [a * 0.5, a * 0.35], { col: "main" });
    blob("body", T, a * U(1, 1.3), a * U(0.6, 0.85), U(0, 0.3), { col: "main" });
    if (yes(0.9)) feelers(pt(Hc.x + hr * 0.35, Hc.y + hr * 0.7), U(0.5, 0.9), U(20, 70), yes(0.75) ? 2 : 1);
    if (yes(0.6)) jaws(pt(Hc.x + hr * 0.8, Hc.y - hr * 0.35), U(0.15, 0.32), U(-55, -15));
    blob("head", Hc, hr * 1.05, hr * U(0.8, 0.98), U(-0.5, 0.1), { col: "main" });
    eyes(pt(Hc.x + hr * 0.3, Hc.y + hr * 0.2), U(0.05, 0.12), pick(1, 2));
    sideLegs("front", -a * 0.8, a * 0.8, y - a * (o.over ? 0.15 : 0.45), { spread: U(0.8, 1.4), high });
    if (W === "mantis") { B.shoulder_front = pt(a * 0.8, y + 0.65); chain(["arm_front"], [B.shoulder_front, pt(a + 0.5, y + 0.3)], [0.1, 0.08], { col: "main" }); B.wrist_front = pt(a + 0.5, y + 0.3); chain(["claw_front"], [B.wrist_front, pt(a + 0.75, y + 0.75)], [0.09, 0.05], { col: "main" }); }
  } else if (W === "toon") {
    // as small games draw them: a big round body with a face, short legs close together, seen from the front or half from the side
    const R = U(0.6, 1), q = R * U(0.55, 1.15), low = { comb: U(0.25, 0.7), fan: U(0.15, 0.5), stub: U(0.12, 0.45), arch: U(0.1, 0.6) }[o.how], y = q + low, T = pt(0, y), n = o.near, half = yes(0.45), hx = half ? R * U(0.2, 0.75) : 0, shell = yes(0.18), first = yes(0.5), fat = o.how === "stub" ? U(1.5, 2.6) : U(0.8, 1.3);
    B.middle = T;
    const legs = () => { for (const s of yes(0.5) ? [-1, 1] : [1, -1]) {
      const list = [], name = i => `${s > 0 ? i + 1 : n - i}_${s > 0 ? "front" : "back"}`, wide = U(0.9, 1.1) * (half && s < 0 ? U(0.8, 1.25) : 1), gap = Math.max(2.2 * legR * fat, R * U(0.2, 0.42)), in0 = R * U(0.08, 0.35), reach = R * U(0.35, 0.95), lift = U(0, 0.35) * q, up = U(0.1, 1.1) * kneeUp * q;
      for (let i = 0; i < n; i++) {
        const t = n > 1 ? 1 - i / (n - 1) : 0.5; let hip, knee, foot;   // (t: 0 = the inner one, 1 = the outer one)
        if (o.how === "comb") { const x = s * (in0 + gap * t * (n - 1)) * wide, b = y - q * U(0.55, 0.62); hip = pt(s * Math.min(Math.abs(x), R * 0.5), b); knee = pt(x, b + U(-0.05, 0.03) - 0.05 * t * q); foot = pt(x + s * U(0, 0.06), 0); }
        else if (o.how === "stub") { const x = s * (in0 + gap * t * (n - 1) * 0.9) * wide, c = Math.min(0.95, Math.abs(x) / R), b = y - q * Math.sqrt(1 - c * c) * 0.75; hip = pt(clamp(x, -R * 0.85, R * 0.85), b); foot = pt(x + s * U(0, 0.18) * t, 0.05 + lift * t * U(0.3, 0.8)); knee = pt((hip.x + foot.x) / 2 + s * U(0.02, 0.12), (hip.y + foot.y) / 2 + U(0, 0.08)); }
        else { const a = (o.how === "fan" ? U(0.35, 0.6) : U(0.55, 0.85)) * R; hip = pt(s * a * (0.7 + 0.3 * t), y - q * (0.75 - 0.6 * t) * U(0.9, 1.1)); foot = pt(s * (in0 + (a + reach) * (0.25 + 0.75 * t)) * wide, 0.02 + lift * t * t * (half && s > 0 ? 1.4 : 1)); knee = o.how === "fan" ? pt(hip.x + (foot.x - hip.x) * U(0.4, 0.65) + s * 0.06, (hip.y + foot.y) / 2 + U(0.05, 0.3) * q) : pt(hip.x + (foot.x - hip.x) * U(0.45, 0.8), hip.y + up * (0.45 + 0.55 * t)); }
        list.push(() => leg(name(i), hip, knee, foot, { size: fat }));
      }
      for (const f of yes(0.5) ? list : list.reverse()) f();
    } };
    const claws = yes(0.2) ? () => { const d = U(-20, 60), z = U(0.3, 0.55); claw("back", pt(-R * 0.8, y), U(0.15, 0.3), 180 - d, U(0.12, 0.25), 180 - d - 25, z); claw("front", pt(R * 0.8, y), U(0.15, 0.3), d, U(0.12, 0.25), d + 25, z); } : () => {};
    const behind = () => { if (shell) { const c = pt(-R * U(0.1, 0.4), y + q * U(0.4, 0.8)), m = 2 + Math.floor(r() * 3), a = U(0.3, 2.2); for (let i = 0; i < m; i++) blob("abdomen", pt(c.x - i * R * 0.3 * Math.cos(a) * 1.2, c.y + i * q * 0.36 * Math.sin(a) + i * 0.08), R * (1.15 - 0.24 * i), q * (0.95 - 0.2 * i), U(0, 0.6), { col: "back", pattern: i === 0, rings: yes(0.3) }); B.waist = mix(c, T, 0.5); } else if (yes(0.3)) { const c = pt(-hx * 0.6 + U(-0.2, 0.2), y + q * U(0.5, 1)); blob("abdomen", c, R * U(0.8, 1.35), q * U(0.8, 1.3), 0, { col: "back", pattern: true }); B.waist = mix(c, T, 0.5); } };
    const trunk = () => { if (yes(0.8)) blob("body", T, R, q, U(-0.1, 0.1), { col: "main", pattern: !B.waist, seam: !B.waist && yes(0.2) ? U(-0.1, 0.1) : null }); else { const c = U(0.1, 0.4) * q; box("body", [pt(-R + c, y - q), pt(-R, y - q + c), pt(-R, y + q - c), pt(-R + c, y + q), pt(R - c, y + q), pt(R, y + q - c), pt(R, y - q + c), pt(R - c, y - q)], { col: "main", at: T, rx: R, ry: q, pattern: !B.waist }); } };
    behind();
    if (first) { legs(); trunk(); claws(); } else { trunk(); claws(); legs(); }
    if (yes(0.45)) { const h = R * U(0.38, 0.65), c = pt(hx, y - q * U(0.05, 0.6)); if (c.y - h * 0.9 < 0.02) c.y = h * 0.9 + 0.02; B.neck = pt(c.x * 0.8, c.y + h * 0.3); if (yes(0.25)) feelers(pt(c.x + h * 0.3, c.y + h * 0.7), U(0.3, 0.6), U(40, 80)); if (yes(0.35)) for (const s of [-1, 1]) { B.jaw = pt(c.x, c.y - h * 0.7); chain(["jaws"], [pt(c.x + s * h * 0.35, c.y - h * 0.6), pt(c.x + s * h * U(0.3, 0.8), c.y - h * U(1.05, 1.5))], [0.08, 0.035], { col: yes(0.5) ? "jaw" : "leg", fine: true }); } blob("head", c, h, h * U(0.75, 1), 0, { col: pick("main", "main", "back", "leg") }); face(c, h, h * 0.85); }
    else { if (yes(0.25)) for (const s of [-1, 1]) { B.feeler = pt(0, y + q * 0.9); chain(["feelers"], [pt(s * R * 0.3, y + q * 0.8), pt(s * R * U(0.35, 0.7), y + q + U(0.15, 0.5))], [0.04, 0.03], { col: "leg", fine: true }); } face(pt(hx * 0.5, y), R, q); }
  } else {
    // a walking machine: boxes, straight legs with thick thighs
    const R = U(0.6, 0.9), q = R * U(0.5, 0.8), y = U(0.8, 1.3), c = 0.3 * q;
    B.middle = pt(0, y);
    if (o.view === "front") frontLegs(B.middle, R, q, U(0.7, 1.2), 0.3 + 0.5 * kneeUp); else if (o.far) sideLegs("back", -R * 0.7, R * 0.7, y, { spread: U(0.8, 1.3), high: 0.2 + 0.6 * kneeUp });
    box("body", [pt(-R + c, y - q), pt(-R, y - q + c), pt(-R, y + q - c), pt(-R + c, y + q), pt(R - c, y + q), pt(R, y + q - c), pt(R, y - q + c), pt(R - c, y - q)], { col: "main", at: B.middle, rx: R, ry: q, pattern: true });
    eyes(pt(R * 0.5, y + q * 0.1), 0.16, 1);
    if (o.view !== "front") sideLegs("front", -R * 0.7, R * 0.7, y - q * 0.2, { spread: U(0.8, 1.3), high: 0.2 + 0.6 * kneeUp });
  }

  // things on it: they belong to what they are on
  if (o.extra !== "none") {
    const on = items.filter(i => (i.id === "abdomen" || i.id === "body") && i.rx > 0.4), it = on[Math.floor(r() * on.length)];
    if (it) {
      const top = t => pt(it.at.x + it.rx * 0.94 * Math.cos(t), it.at.y + it.ry * 0.9 * Math.sin(t)), n = 2 + Math.floor(r() * 4), l = U(0.15, 0.45) * it.ry + 0.06, col = pick("main", "jaw", "leg"), more = [];
      if (o.extra === "spikes") for (let i = 0; i < n; i++) { const t = Math.PI * (0.25 + 0.55 * (i + 0.5) / n), a = top(t - 0.14), b = top(t + 0.14), m = top(t); more.push({ id: it.id, pts: [a, pt(m.x + l * Math.cos(t), m.y + l * Math.sin(t) * 1.2), b], at: m, rx: l, ry: l, t: 0, kind: "poly", col }); }
      if (o.extra === "load") { const m = top(Math.PI * U(0.4, 0.6)), w = it.rx * U(0.25, 0.5), h = it.ry * U(0.4, 0.8); more.push({ id: it.id, pts: [pt(m.x - w, m.y - h * 0.3), pt(m.x - w * U(0.5, 1.1), m.y + h), pt(m.x + w * U(0.5, 1.1), m.y + h), pt(m.x + w, m.y - h * 0.3)], at: m, rx: w, ry: h, t: 0, kind: "poly", col }); }
      if (o.extra === "strap") { const x = it.at.x + it.rx * U(-0.3, 0.3), w = it.rx * U(0.08, 0.2), q = it.ry * 0.93; more.push({ id: it.id, pts: [pt(x - w, it.at.y - q), pt(x - w * 1.3, it.at.y + q), pt(x + w * 1.3, it.at.y + q), pt(x + w, it.at.y - q)], at: pt(x, it.at.y), rx: w, ry: q, t: 0, kind: "poly", col }); }
      items.splice(items.indexOf(it) + (o.extra === "spikes" && yes(0.5) ? 0 : 1), 0, ...more);
    }
  }

  // ── how big: the whole thing is H pixels high ──
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const i of items) for (const [p, a, b] of i.kind === "chain" ? i.pts.map((p, k) => [p, i.rad[k], i.rad[k]]) : i.kind === "poly" ? i.pts.map(p => [p, 0, 0]) : [[i.at, Math.hypot(i.rx * Math.cos(i.t), i.ry * Math.sin(i.t)), Math.hypot(i.rx * Math.sin(i.t), i.ry * Math.cos(i.t))]]) { x0 = Math.min(x0, p.x - a); x1 = Math.max(x1, p.x + a); y0 = Math.min(y0, p.y - b); y1 = Math.max(y1, p.y + b); }
  const k = (H - 0.5) / (y1 - y0), pad = 3, w = Math.ceil((x1 - x0) * k) + 2 * pad, h = H + 2 * pad, px = p => pt((p.x - x0) * k + pad, (y1 - p.y) * k + pad + 0.25);
  const inkWide = o.legColour !== "ink" && o.line === "each" || o.line === "own" ? 1 : 0, ink2 = o.line === "each" && H > 80 && yes(0.3) ? 2 : 1;
  const least = choose("least", pick(0.5, 0.5, 0.75, 1)) + (inkWide && yes(H < 30 ? 0.3 : 0.7) ? 1 : 0);
  for (const i of items) {
    if (i.kind === "chain") { i.pts = i.pts.map(px); const m = i.fine ? 0.5 : i.leg || /arm/.test(i.ids[0]) ? least : 0.9; i.rad = i.rad.map((q, n) => Math.max(q * k, n === i.rad.length - 1 ? Math.min(m, 0.6) : m)); const f = i.pts, q = i.rad; i.on = (x, y) => along(f, q, x, y).d <= 1; }
    else if (i.kind === "poly") { i.pts = i.pts.map(px); i.at = px(i.at); i.rx *= k; i.ry *= k; i.on = poly(i.pts); }
    else { i.at = px(i.at); i.rx = Math.max(i.rx * k, 0.9); i.ry = Math.max(i.ry * k, 0.9); i.on = oval(i.at, i.rx, i.ry, -i.t); }
  }
  for (const id in B) B[id] = px(B[id]);
  // drawn by hand: nothing is quite round or straight
  let moved = null;
  if (o.wobble) {
    const A = o.wobble * H, q = Array.from({ length: 8 }, () => U(0, 6.3)), f = Array.from({ length: 8 }, () => U(1.5, 5) / Math.max(H, 30)), dx = (x, y) => A * (Math.sin(6.3 * f[0] * x + q[0]) * 0.5 + Math.sin(6.3 * f[1] * y + q[1])) * 0.6, dy = (x, y) => A * (Math.sin(6.3 * f[2] * x + q[2]) + 0.5 * Math.sin(6.3 * f[3] * y + q[3])) * 0.6;
    for (const i of items) { const on = i.on; i.on = (x, y) => on(x + dx(x, y), y + dy(x, y)); }
    for (const id in B) B[id] = pt(B[id].x - dx(B[id].x, B[id].y), B[id].y - dy(B[id].x, B[id].y));
    moved = [dx, dy];
  }

  // ── colours ──
  const hue = U(0, 360), sat = yes(0.2) ? U(0, 0.15) : U(0.3, 0.85), val = yes(0.3) ? U(0.22, 0.4) : U(0.4, 0.9), turn = pick(-20, 0, 20, 12), other = yes(0.5) ? hue + U(-30, 30) : U(0, 360), ramp = (h, s, v) => (o.smooth ? Array.from({ length: 9 }, (_, i) => -1.6 + 0.34 * i) : { 1: [0], 2: [-1, 0.4], 3: [-1, 0, 1], 4: [-1.6, -0.7, 0.2, 1.1] }[o.tones]).map(t => hsv(h + turn * t, s - 0.1 * t, v * (1 + 0.24 * t) + 0.02 * t));
  const C = { main: ramp(hue, sat, val) };
  C.back = yes(0.55) ? C.main : ramp(other, yes(0.2) ? 0.1 : U(0.3, 0.85), U(0.3, 0.9)); C.leg = o.legColour === "same" ? C.main : o.legColour === "dark" ? ramp(hue, sat, val * 0.6) : ramp(other, U(0.2, 0.8), U(0.25, 0.85)); C.claw = yes(0.75) ? C.main : ramp(hue + U(-30, 30), sat, clamp(val * U(0.8, 1.3), 0, 1)); C.jaw = ramp(pick(40, hue + 180, 0), U(0.1, 0.6), U(0.5, 0.95)); C.eye = [[18, 14, 22]]; C.white = [pick([250, 250, 252], [240, 236, 220], [250, 220, 60])];
  const ink = yes(0.5) ? [U(8, 34), U(4, 28), U(8, 40)].map(Math.round) : hsv(hue, Math.min(0.8, sat + 0.1), Math.min(0.2, val * 0.32)), eyeC = pick([230, 40, 40], [250, 220, 60], [245, 245, 250], [20, 16, 24], [90, 230, 90]), spot = pick(hsv(other, 0.7, 0.85), hsv(0, 0.75, 0.8), [240, 236, 220], C.main[0].map(v => v * 0.55));
  if (o.legColour === "ink") C.leg = [ink];
  const tipC = pick([240, 238, 230], ink, C.jaw[0], hsv(other, 0.7, 0.8));
  const bandC = pick(hsv(other, 0.5, 0.8), [236, 226, 200], C.leg[0].map(v => v * 0.5)), dark = c => c.map(v => v * 0.36), shade = (c, q) => (q === 1 ? c : c.map(v => v * q));

  // ── drawn bigger and made smaller (messy) or pixel by pixel ──
  const ss = o.messy ? 3 : 1, w2 = w * ss, h2 = h * ss, big = new Float32Array(w2 * h2 * 3), lab = new Int16Array(w2 * h2).fill(-1), pieces = [];
  const spots = Array.from({ length: 7 }, () => [U(-0.8, 0.8), U(-0.7, 0.8), U(0.1, 0.24)]), blots = Array.from({ length: Math.round(o.blotch * 60) }, () => [U(0, w / H), U(0, 1.1), U(0.01, 0.05)]), hole = o.cut === "gap" ? pt(U(0.2, 0.8) * w, U(0.4, 0.9) * h) : null;
  items.forEach((it, n) => {
    const rim = (it.fine && H < 60) || o.line === "outer" || o.line === "none" ? 0 : it.kind === "chain" && Math.max(...it.rad) < 1.3 ? 0 : it.group ? 0 : ink2, bx = it.kind === "oval" ? [it.at.x - Math.max(it.rx, it.ry), it.at.x + Math.max(it.rx, it.ry), it.at.y - Math.max(it.rx, it.ry), it.at.y + Math.max(it.rx, it.ry)] : [Math.min(...it.pts.map((p, i) => p.x - (it.rad ? it.rad[i] : 0))), Math.max(...it.pts.map((p, i) => p.x + (it.rad ? it.rad[i] : 0))), Math.min(...it.pts.map((p, i) => p.y - (it.rad ? it.rad[i] : 0))), Math.max(...it.pts.map((p, i) => p.y + (it.rad ? it.rad[i] : 0)))];
    // (the palm and the fingers have one outline together)
    const same = it.group ? items.filter(q => q.group === it.group) : [it], line = it.group ? (o.line === "outer" || o.line === "none" ? 0 : ink2) : rim, on = (x, y) => same.some(q => q.on(x, y)), c = C[it.col || "main"], th = (it.kind === "chain" ? 1 : 0);
    const N = pieces.push(it) - 1;
    const more = 1 + Math.ceil(o.wobble * H);
    for (let y = Math.max(0, Math.floor(bx[2] - more) * ss); y < Math.min(h2, Math.ceil(bx[3] + more) * ss); y++) for (let x = Math.max(0, Math.floor(bx[0] - more) * ss); x < Math.min(w2, Math.ceil(bx[1] + more) * ss); x++) {
      const X = (x + 0.5) / ss, Y = (y + 0.5) / ss;
      if (!it.on(X, Y)) continue;
      const i = y * w2 + x;
      let col;
      const edge = line && (!on(X - line, Y) || !on(X + line, Y) || !on(X, Y - line) || !on(X, Y + line));
      if (edge) col = o.line === "own" ? dark(c[0]) : ink;
      else {
        let s;
        if (th) { const q = along(it.pts, it.rad, X, Y), j = Math.min(it.pts.length - 2, Math.floor(q.at)), v = it.pts[j], z = it.pts[j + 1], nx = z.y - v.y, ny = v.x - z.x, side = ((X - v.x) * nx + (Y - v.y) * ny) / Math.hypot(nx, ny || 1e-6) / (it.rad[j] || 1), sg = ny < 0 ? 1 : -1; s = 0.5 + 0.4 * side * sg * (Math.max(...it.rad) > 1 ? 1 : 0); col = c[clamp(Math.floor(s * c.length), 0, c.length - 1)]; if (o.bands && it.leg && Math.floor(q.at * 2.5) % 2) col = bandC; if (o.tips && it.leg && q.at > it.pts.length - 1 - o.tips) col = tipC; }
        else {
          const u = (X - it.at.x) / it.rx, v = (Y - it.at.y) / it.ry; s = 0.5 - 0.42 * (u * 0.4 + v * 0.75) - 0.12 * (u * u + v * v) + 0.06;
          if (o.dither && (Math.floor(X) + Math.floor(Y)) % 2) s += 0.5 / c.length;
          col = c[clamp(Math.floor(s * c.length), 0, c.length - 1)];
          if (it.pattern) {
            if (o.pattern === "spots" && spots.some(([a, b, q]) => Math.hypot(u - a, v - b) < q)) col = spot;
            if (o.pattern === "stripes" && Math.floor((u + 1) * 3.4 + v * 0.4) % 2) col = spot;
            if (o.pattern === "mark" && (Math.abs(u) < 0.28 && Math.abs(v) < 0.5 && Math.abs(u) > Math.abs(v) * 0.35 - 0.02)) col = spot;
            if (o.pattern === "belly" && v > 0.45) col = spot;
            if (o.pattern === "rim" && u * u + v * v > 0.6) col = spot;
          }
          if (o.blotch && blots.some(([a, b, q]) => Math.hypot(X / H - a, Y / H - b) < q)) col = col.map(v => v * 0.78);
          if (it.rings && Math.abs((((u + 1) * 3) % 1) - 0.5) < Math.max(0.06, 0.4 / it.rx * 1.5)) col = o.line === "none" ? c[0].map(q => q * 0.8) : dark(c[0]);
          if (it.seam && Math.abs(u - it.seam) < 0.55 / it.rx) col = ink;
        }
        col = shade(col, it.shade || 1);
      }
      big.set(col, i * 3); lab[i] = N;
    }
  });
  // eyes
  const dirtC = pick([24, 18, 26], [250, 250, 250], [150, 30, 30]);
  for (const e of dirt) { const c = px(e.c), q = Math.max(0.55, e.s * k), on = oval(c, q, e.tall ? Math.max(0.55, e.tall * k) : q); for (let y = Math.floor((c.y - q - 1) * ss); y <= (c.y + q + 1) * ss; y++) for (let x = Math.floor((c.x - q - 1) * ss); x <= (c.x + q + 1) * ss; x++) { const i = y * w2 + x; if (x >= 0 && y >= 0 && x < w2 && y < h2 && on((x + 0.5) / ss, (y + 0.5) / ss) && lab[i] >= 0 && !pieces[lab[i]].leg) big.set(e.kind === "mouth" ? (Math.floor(((x + 0.5) / ss - c.x) / Math.max(2, q * 0.4)) % 2 && q > 4 ? ink : dirtC) : e.kind === "dark" ? [20, 16, 24] : q > 2 && Math.hypot((x + 0.5) / ss - c.x - q * 0.3, (y + 0.5) / ss - c.y) < q * 0.45 ? [20, 16, 24] : eyeC, i * 3); } }
  if (o.fuzz) for (const it of items) if (it.kind === "oval" && it.rx > 5 && !/claw|finger/.test(it.id)) for (let n = 0; n < it.rx * 2; n++) { const a = r() * 6.3, x = Math.floor((it.at.x + (it.rx + 0.7) * Math.cos(a)) ), y = Math.floor(it.at.y + (it.ry + 0.7) * Math.sin(a)); for (let b = 0; b < ss; b++) for (let q = 0; q < ss; q++) { const z = (y * ss + b) * w2 + x * ss + q; if (x >= 0 && y >= 0 && x < w && y < h && lab[z] < 0) { lab[z] = pieces.indexOf(it); big.set(o.line === "each" || o.line === "outer" ? ink : C[it.col || "main"][0], z * 3); } } }
  if (o.hairy) for (let n = 0; n < 60; n++) { const it = pick(...items.filter(i => i.leg)), j = Math.floor(r() * (it.pts.length - 1)), p = mix(it.pts[j], it.pts[j + 1], r()), q = it.rad[j] + 0.6, a = r() * 6.3, x = Math.floor((p.x + q * Math.cos(a)) * ss), y = Math.floor((p.y + q * Math.sin(a)) * ss), i = y * w2 + x; if (H > 40 && x >= 0 && y >= 0 && x < w2 && y < h2 && lab[i] < 0) for (let b = 0; b < ss; b++) for (let a2 = 0; a2 < ss; a2++) { const z = (y - y % ss + b) * w2 + x - x % ss + a2; if (lab[z] < 0) { lab[z] = pieces.indexOf(it); big.set(C.leg[0], z * 3); } } }

  // ── pixels ──
  const n = w * h, rgba = new Uint8ClampedArray(n * 4), who = new Int16Array(n).fill(-1);
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const x = i % w, y = (i / w) | 0, cnt = new Map();
    let a = 0, c = [0, 0, 0];
    for (let b = 0; b < ss; b++) for (let q = 0; q < ss; q++) { const j = (y * ss + b) * w2 + x * ss + q; if (lab[j] < 0) continue; a++; cnt.set(lab[j], (cnt.get(lab[j]) || 0) + 1); for (let m = 0; m < 3; m++) c[m] += big[j * 3 + m]; }
    if (a < (ss === 1 ? 1 : o.messy === 3 ? 3 : 4)) continue;
    who[i] = [...cnt].sort((p, q) => q[1] - p[1])[0][0];
    // (messy 1: the colour of the middle; 2, 3: the mean)
    if (o.messy === 1) { const j = (y * ss + 1) * w2 + x * ss + 1; c = lab[j] >= 0 ? [...big.subarray(j * 3, j * 3 + 3)] : c.map(v => v / a); } else c = c.map(v => v / a);
    col.set(c, i * 3);
  }
  // an outline only around the whole thing
  if (o.line === "outer") for (let i = 0; i < n; i++) { const x = i % w; if (who[i] >= 0 && (who[i - 1] < 0 || who[i + 1] < 0 || who[i - w] < 0 || who[i + w] < 0) && x && (!pieces[who[i]].leg || least > 1.2)) col.set(ink, i * 3); }
  // things missing: a foot behind something, a bite out of a leg
  if (o.cut === "foot") { const l = pick(...items.filter(i => i.leg)), f = l.pts.at(-1); for (let i = 0; i < n; i++) if (who[i] >= 0 && pieces[who[i]] === l && ((i / w) | 0) > f.y - 0.07 * H - 1) who[i] = -1; }
  if (hole && H > 24) { const l = pick(...items.filter(i => i.leg)), p = mix(l.pts[0], l.pts[1], U(0.3, 0.9)); for (let i = 0; i < n; i++) if (who[i] >= 0 && pieces[who[i]] === l && Math.hypot(i % w + 0.5 - p.x, ((i / w) | 0) + 0.5 - p.y) < 0.8) who[i] = -1; }
  // only what hangs together (corners count), as the workbench would cut it out
  { const seen = new Int32Array(n).fill(-1), size = []; for (let s = 0; s < n; s++) if (who[s] >= 0 && seen[s] < 0) { const q = [s]; seen[s] = size.length; for (let a = 0; a < q.length; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) { const x = q[a] % w + c, y = ((q[a] / w) | 0) + b, j = y * w + x; if (x >= 0 && y >= 0 && x < w && y < h && who[j] >= 0 && seen[j] < 0) { seen[j] = size.length; q.push(j); } } size.push(q.length); } const m = Math.max(...size); for (let i = 0; i < n; i++) if (who[i] >= 0 && size[seen[i]] < Math.max(3, 0.004 * m)) who[i] = -1; }
  const steps = o.messy > 1 ? pick(10, 16, 24) : 0;
  for (let i = 0; i < n; i++) if (who[i] >= 0) { let c = [0, 1, 2].map(m => col[i * 3 + m]); if (steps) c = c.map(v => Math.round(v / 255 * steps) * 255 / steps); if (o.noise) { const d = U(-o.noise, o.noise); c = c.map(v => v + d + U(-1, 1)); } rgba.set([...c.map(v => clamp(Math.round(v), 0, 255)), 255], i * 4); }
  // ── the truth ──
  const main = new Uint8Array(n), ok = new Uint32Array(n), bit = id => (1 << L[id]) >>> 0, tailAt = [B.tail1, B.tail2, B.tail3, B.sting];
  const partsAt = (it, x, y) => {
    if (it.leg) { const q = along(it.pts, it.rad, x, y).at, up = q < 1, l = it.ids, near = dist(it.pts[1], pt(x, y)) < Math.max(1.5, 0.22 * dist(it.pts[0], it.pts[1]), 0.18 * dist(it.pts[1], it.pts.at(-1)), it.rad[1] + 0.8); return [l[up ? 0 : 1], near ? l : []]; }
    const id = it.ids ? it.ids[0] : it.id;
    if (id === "tail") { const t = along(tailAt.concat(B.tip), [1, 1, 1, 1, 1], x, y).at, j = clamp(Math.floor(t), 0, 2), ids = ["tail1", "tail2", "tail3", "sting"], f = t - j; return [ids[j], [f < 0.4 && j ? ids[j - 1] : null, f > 0.6 ? ids[j + 1] : null].filter(Boolean)]; }
    if (id === "sting") return [id, ["tail3"].filter(() => dist(pt(x, y), B.sting) < 0.1 * k + 1)];
    if (/^finger|^claw/.test(id)) { const s = id.split("_")[1], near = B[`wrist_${s}`] && dist(pt(x, y), B[`wrist_${s}`]) < 0.12 * k + 1; return [id, [`finger_${s}`, `claw_${s}`, near ? `arm_${s}` : null].filter(Boolean)]; }
    if (/^arm/.test(id)) { const s = id.split("_")[1]; return [id, dist(pt(x, y), B[`wrist_${s}`]) < 0.15 * k + 1.2 ? [`claw_${s}`] : []]; }
    if (id === "jaws") return [id, ["head", "feelers", "body"].filter(q => q !== "head" || B.neck)];
    return [id, []];
  };
  for (let i = 0; i < n; i++) if (who[i] >= 0) { const X = i % w + 0.5, Y = ((i / w) | 0) + 0.5, [id, more] = partsAt(pieces[who[i]], X + (moved ? moved[0](X, Y) : 0), Y + (moved ? moved[1](X, Y) : 0)); main[i] = L[id]; ok[i] = bit(id); for (const m of more) ok[i] = (ok[i] | bit(m)) >>> 0; }
  const f = frameFromRegion(rgba, w, h);
  let cx = w, cy = h;
  for (let i = 0; i < n; i++) if (main[i]) { cx = Math.min(cx, i % w); cy = Math.min(cy, Math.floor(i / w)); }
  const crop = a => { const t = new a.constructor(f.w * f.h); for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) t[y * f.w + x] = a[(y + cy) * w + x + cx]; return t; };
  return { f, main: crop(main), ok: crop(ok), bones: Object.fromEntries(Object.entries(B).map(([id, p]) => [id, pt(p.x - cx, p.y - cy)])), what: o };
}

const legOf = new Array(PARTS.length + 1).fill(-1), half = new Array(PARTS.length + 1).fill(0);
LEGS.forEach((l, i) => { legOf[L[l.upper]] = legOf[L[l.lower]] = i; half[L[l.upper]] = 1; half[L[l.lower]] = 2; });

/** legs are matched to each other first; an outline between two parts may belong to either */
export function spiderScore(g, lab) {
  const { f, main, ok } = g, n = f.w * f.h, K = LEGS.length, both = Array.from({ length: K }, () => new Array(K).fill(0)), size = new Array(K).fill(0), got = new Array(K).fill(0), other = new Array(K).fill(0);
  const lum = i => 0.3 * f.rgba[i * 4] + 0.59 * f.rgba[i * 4 + 1] + 0.11 * f.rgba[i * 4 + 2];
  for (let i = 0; i < n; i++) if (main[i]) { const a = legOf[main[i]], b = legOf[lab[i]]; if (a >= 0) { size[a]++; if (b >= 0) both[a][b]++; else if (!((ok[i] >>> lab[i]) & 1)) other[a]++; } if (b >= 0) got[b]++; }
  // which of his legs is which of ours: the biggest overlaps first
  const to = new Array(K).fill(-1), used = new Set(), list = both.flatMap((q, a) => q.map((v, b) => [v, a, b])).filter(q => q[0]).sort((p, q) => q[0] - p[0]);
  for (const [, a, b] of list) if (to[a] < 0 && !used.has(b)) { to[a] = b; used.add(b); }
  const back = new Array(K).fill(-1); to.forEach((b, a) => { if (b >= 0) back[b] = a; });
  // our label seen as one of his
  const his = v => { const b = legOf[v]; if (b < 0) return v; const a = back[b]; return a < 0 ? 0 : L[half[v] === 1 ? LEGS[a].upper : LEGS[a].lower]; };
  const parts = {};
  let all = 0, right = 0, legN = 0, legR = 0;
  for (let i = 0; i < n; i++) {
    if (!main[i]) continue;
    let may = ok[i];
    const x = i % f.w;
    // the edge between two parts: drawn in ink, or a pixel of mixed colour
    for (const j of [x ? i - 1 : -1, x < f.w - 1 ? i + 1 : -1, i - f.w, i + f.w]) if (j >= 0 && j < n && main[j] && main[j] !== main[i] && (lum(i) < 60 || legOf[main[i]] >= 0 || legOf[main[j]] >= 0 || g.what.messy > 1)) may |= ok[j];
    const good = (may >>> his(lab[i])) & 1, p = (parts[PARTS[main[i] - 1].id] ||= [0, 0]);
    all++; right += good; p[1]++; p[0] += good;
    if (legOf[main[i]] >= 0) { legN++; legR += good; }
  }
  // torn: a quarter of it or more is in another leg; lost: a third of it is no leg. Counted for the legs that are seen (nearly) whole; of the ones that only look
  // out behind others: how many are stuck to another leg or the body
  let torn = 0, lost = 0, n2 = 0, bits = 0, stuck = 0;
  const big = Math.max(...size);
  for (let a = 0; a < K; a++) if (size[a] >= Math.max(4, 0.004 * all)) {
    const m = to[a] >= 0 ? both[a][to[a]] : 0, rest = both[a].reduce((s, v) => s + v, 0) - m, t = rest > 0.25 * size[a], l = other[a] > 0.3 * size[a];
    if (size[a] > 0.4 * big) { n2++; torn += t; lost += l; } else { bits++; stuck += t || l; }
  }
  return { all: right / all, legs: legN ? legR / legN : 1, torn, lost, n: n2, bits, stuck, parts };
}
