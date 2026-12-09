/**
 * What sort of weapon is it? Nobody has to say: from the picture, the point where it is held and, when the picture leaves room for doubt, its name.
 *   weaponSort(weapon) → { sort: "blade" | "shield" | "bow" | "gun", turn, sure }
 *     weapon  { rgba, w, h, grip, aim, name?, sort? } as the templates get it; sort = said by him, then nothing is guessed. No picture: "blade".
 *     turn    how far the picture is turned (degrees, clockwise) when it is held ready: a shield and a bow upright, the bow's belly away from him, a gun level
 *     sure    false: only just; a place where he could be asked
 * "blade" is everything that is held and swung like a sword: swords, axes, staffs, spears, tools. When in doubt it is that, as it always was.
 */
const WORDS = {
  shield: /(^|[^a-z])(shield|buckler|aegis)s?($|[^a-z])|盾/i,
  bow: /(^|[^a-z])(long|short)?bows?($|[^a-z])|弓(?!箭手)/i,
  gun: /(^|[^a-z])(guns?|pistols?|rifles?|revolvers?|shotguns?|muskets?|handguns?|smg|blasters?|snipers?|crossbows?|carbines?|bazookas?)($|[^a-z])|枪(?!兵|尖|头)|炮|弩/i
};
export const SORTS = Object.freeze(["blade", "shield", "bow", "gun"]);
const cache = new WeakMap(), DEG = Math.PI / 180, norm = a => { const v = ((a % 360) + 360) % 360; return v > 180 ? v - 360 : v; };

export function weaponSort(weapon) {
  const none = { sort: "blade", turn: 0, sure: true };
  if (!weapon?.rgba || !(weapon.w > 0) || !(weapon.h > 0)) return none;
  const g = weapon.grip || { x: weapon.w / 2, y: weapon.h / 2 }, key = `${g.x},${g.y},${weapon.name || ""},${weapon.sort || ""}`;
  let kept = cache.get(weapon.rgba); if (!kept) cache.set(weapon.rgba, kept = new Map());
  if (!kept.has(key)) kept.set(key, find(weapon, g));
  return kept.get(key);
}

/** the shape seen along a direction: [u along it, v across (+ = down when it points right)] of every pixel from the middle */
function find({ rgba, w, h, name = "", sort: said }, g) {
  const px = []; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (rgba[(y * w + x) * 4 + 3] >= 128) px.push([x + 0.5, y + 0.5]);
  if (px.length < 12) return { sort: SORTS.includes(said) ? said : "blade", turn: 0, sure: false };
  const n = px.length, mx = px.reduce((s, p) => s + p[0], 0) / n, my = px.reduce((s, p) => s + p[1], 0) / n;
  let a = 0, b = 0, c = 0; for (const [x, y] of px) { a += (x - mx) ** 2; b += (x - mx) * (y - my); c += (y - my) ** 2; }
  let axis = 0.5 * Math.atan2(2 * b, a - c) / DEG; const near = Math.round(axis / 45) * 45; if (Math.abs(axis - near) <= 12) axis = near;
  const see = dir => { const cs = Math.cos(dir * DEG), sn = Math.sin(dir * DEG), q = px.map(([x, y]) => [(x - mx) * cs + (y - my) * sn, (y - my) * cs - (x - mx) * sn]), u0 = Math.min(...q.map(p => p[0])), u1 = Math.max(...q.map(p => p[0])), v0 = Math.min(...q.map(p => p[1])), v1 = Math.max(...q.map(p => p[1])); return { q, u0, u1, v0, v1, long: u1 - u0 + 1, wide: v1 - v0 + 1, grip: [(g.x - mx) * cs + (g.y - my) * sn, (g.y - my) * cs - (g.x - mx) * sn] }; };
  const S = see(axis), slim = S.wide / S.long, full = n / (S.long * S.wide), holes = inside(rgba, w, h) / n, word = Object.keys(WORDS).find(k => WORDS[k].test(name)), out = {};

  // a shield: about as wide as high, filled, held near the middle
  const inMiddle = Math.hypot(S.grip[0] / S.long, S.grip[1] / S.wide); out.shield = { score: (slim >= 0.6 ? 0.5 : slim >= 0.45 ? 0.2 : 0) + (full >= 0.62 ? 0.3 : full >= 0.5 ? 0.1 : -0.3) + (inMiddle <= 0.2 ? 0.2 : -0.2) - (holes > 0.15 ? 0.3 : 0), turn: 0 };

  // a bow: long, held in the middle of its length, both ends bent back from the grip to the string; with its string there is a big hole in it
  const third = S.long / 3, at = (lo, hi) => { const v = S.q.filter(p => p[0] >= lo && p[0] <= hi).map(p => p[1]); return v.length ? v : [0]; }, ends = [...at(S.u0, S.u0 + 0.08 * S.long), ...at(S.u1 - 0.08 * S.long, S.u1)], tips = ends.reduce((s, v) => s + v, 0) / ends.length, mid = at(-third / 3, third / 3), side = [Math.min(...mid), Math.max(...mid)].reduce((m, v) => (Math.abs(v - tips) > Math.abs(m - tips) ? v : m), tips), belly = side - tips, middle = Math.abs((S.grip[0] - (S.u0 + S.u1) / 2) / S.long);
  out.bow = { score: (Math.abs(belly) >= 0.1 * S.long ? 0.35 : 0) + (middle <= 0.15 ? 0.25 : -0.3) + (holes >= 0.25 ? 0.35 : full <= 0.4 && slim >= 0.15 ? 0.15 : -0.1) + (slim >= 0.12 && slim <= 0.55 ? 0.1 : -0.2), turn: -norm(axis + (belly >= 0 ? 90 : -90)) };

  /** top and bottom of the barrel: the middle value over the columns of the front part (a sight or a muzzle brake doesn't count) */
  const barrel = T => { const tops = [], ends = []; for (let u = T.u0 + 0.62 * T.long; u < T.u0 + 0.95 * T.long; u++) { const v = T.q.filter(p => p[0] >= u && p[0] < u + 1).map(p => p[1]); if (v.length) { tops.push(Math.min(...v)); ends.push(Math.max(...v)); } } const m = l => l.sort((p, q) => p - q)[l.length >> 1] ?? 0; return [m(tops), m(ends)]; };
  // a gun: a thin straight barrel in front; behind, what is held and the magazine hang down on one side of it. (A guard sticks out on both sides, the head of an axe is in front.
  // The barrel goes on straight to the back: a curved blade doesn't)
  let gun = { score: -1, turn: 0 };
  const through = (T, f) => { let n = 0, all = 0; for (let u = T.u0; u < T.u0 + 0.95 * T.long; u++) { all++; if (T.q.some(p => p[0] >= u && p[0] < u + 1 && p[1] >= f[0] - 0.6 && p[1] <= f[1] + 0.6)) n++; } return n / all; };
  for (const dir of [...new Set([axis, near])].flatMap(a => [a, norm(a + 180)])) {
    const T = see(dir), part = (lo, hi) => { const v = T.q.filter(p => p[0] >= T.u0 + lo * T.long && p[0] <= T.u0 + hi * T.long).map(p => p[1]); return v.length ? [Math.min(...v), Math.max(...v)] : [0, 0]; }, f = barrel(T), r = part(0, 0.55), thick = f[1] - f[0] + 1, down = r[1] - f[1], up = f[0] - r[0], flip = Math.abs(norm(dir)) > 90, below = flip ? up : down, above = flip ? down : up, gu = (T.grip[0] - T.u0) / T.long, gv = (flip ? -1 : 1) * (T.grip[1] - (f[0] + f[1]) / 2);
    const score = (T.wide / T.long <= 0.5 ? 0.1 : -0.3) + (below >= Math.max(2, 0.06 * T.long) ? 0.3 : -0.3) + (below > 1.4 * Math.max(0.5, above) ? 0.2 : -0.1) + (gu <= 0.45 ? 0.1 : -0.4) + (gv >= Math.max(1.5, 0.04 * T.long) ? 0.2 : -0.2) + (thick <= 0.6 * T.wide ? 0.1 : -0.2) - (holes > 0.3 ? 0.2 : 0) - (through(T, f) < 0.8 ? 0.5 : 0);
    if (score > gun.score) gun = { score, turn: norm(-dir) };
  }
  out.gun = gun;
  if (SORTS.includes(said)) return { sort: said, turn: out[said]?.turn || 0, sure: true };
  const best = Object.keys(out).reduce((p, q) => (out[q].score > out[p].score ? q : p));
  // the name decides what the shape allows; without one the shape has to be clear
  if (word && out[word].score >= 0.25) return { sort: word, turn: out[word].turn, sure: out[word].score >= 0.6 };
  return out[best].score >= 0.8 ? { sort: best, turn: out[best].turn, sure: out[best].score >= 0.9 } : { sort: "blade", turn: 0, sure: out[best].score < 0.6 && !word };
}

/** empty pixels that are shut in (between a bow and its string) */
function inside(rgba, w, h) {
  const W = w + 2, H = h + 2, open = new Uint8Array(W * H), st = [0]; open[0] = 1; const solid = (x, y) => x > 0 && y > 0 && x <= w && y <= h && rgba[((y - 1) * w + x - 1) * 4 + 3] >= 128;
  while (st.length) { const i = st.pop(), x = i % W, y = (i / W) | 0; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + a, Y = y + b, j = Y * W + X; if (X >= 0 && Y >= 0 && X < W && Y < H && !open[j] && !solid(X, Y)) { open[j] = 1; st.push(j); } } }
  let n = 0; for (let y = 1; y <= h; y++) for (let x = 1; x <= w; x++) if (!open[y * W + x] && !solid(x, y)) n++;
  return n;
}
