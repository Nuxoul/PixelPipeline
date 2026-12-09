/**
 * 四条腿: wolf, dog, horse, boar, bear, cat, lizard …, seen from the side, looking right. What a kind of body has to give: docs/体型-接口约定.md.
 *
 * Parts: the trunk in two halves (body is the root and turns at the hips, chest bends in the back), neck, head, jaw, horns or tusks, tail in two halves, four legs of two pieces each, and what
 * lies on the back. `_front` = the near side, `_back` = the far side. Very short legs are one piece (the upper one), an animal without a neck has none.
 *
 * The cut: near and far leg, thigh and belly, neck and head have the same colour, so a small net (seer.js, beast-weights.js) says how likely each part is for every pixel and where the joints are. Out
 * of that pieces are made here: every part in one piece, near legs without holes, borders along the lines of the drawing. Where the trunk and the tail are cut in two is measured. Without the numbers
 * of the net the outline is measured instead (measured()) and he is told.
 *
 * Far legs that can't be seen are made from the near ones, darker, at the same joints. A thigh goes up to its joint with a round end and the body is filled in behind it.
 *
 * The actions are written for feet, not for angles: a foot is put on its place on the ground and the leg is bent so that it gets there (stand()). All measures come from the joints of the figure: how long
 * the legs are, how far shoulders and hips are apart, how deep the trunk is; a horse is all legs, a boar has none.
 */
import { clamp, pt, look, beside, around, islands, spanOf, segDist, outlines, tidy, realSize, times, shrunk, blownUp, hullOf, inHull, boxOf, limbRadius, pictureOf, turnedCopy, assemble, restMatch } from "../cut.js";
import { seerOf } from "../seer.js";
import { poseTools as T } from "../rig.js";
import { kind } from "./kind.js";

// ─── parts and joints ──────────────────────────────────────────────────────────

const PARTS = [
  { id: "body", name: "身体后半", color: "#e0524a", parent: null, z: 5 },
  { id: "chest", name: "身体前半", color: "#b5651d", parent: "body", z: 5.2 },
  { id: "neck", name: "脖子", color: "#f06595", parent: "chest", z: 5.6 },
  { id: "head", name: "头", color: "#ffd43b", parent: "neck", z: 9 },
  { id: "jaw", name: "下巴", color: "#a61e4d", parent: "head", z: 8.8 },
  { id: "horns", name: "角 / 獠牙", color: "#15aabf", parent: "head", z: 9.2 },
  { id: "tail", name: "尾巴", color: "#5b7cff", parent: "body", z: 4 },
  { id: "fore_upper_front", name: "近侧前大腿", color: "#f76707", parent: "chest", z: 6.6 },
  { id: "fore_lower_front", name: "近侧前小腿", color: "#ffc078", parent: "fore_upper_front", z: 6.4 },
  { id: "fore_upper_back", name: "远侧前大腿", color: "#1f9e89", parent: "chest", z: 1.5 },
  { id: "fore_lower_back", name: "远侧前小腿", color: "#7fe0c8", parent: "fore_upper_back", z: 1 },
  { id: "hind_upper_front", name: "近侧后大腿", color: "#2f9e44", parent: "body", z: 6.2 },
  { id: "hind_lower_front", name: "近侧后小腿", color: "#b2f2bb", parent: "hind_upper_front", z: 6 },
  { id: "hind_upper_back", name: "远侧后大腿", color: "#7a4fd0", parent: "body", z: 2.5 },
  { id: "hind_lower_back", name: "远侧后小腿", color: "#c9a6ff", parent: "hind_upper_back", z: 2 },
  { id: "pack", name: "背上的东西", color: "#868e96", parent: "body", z: 8 },
  { id: "tail_tip", name: "尾巴尖", color: "#a5c8ff", parent: "tail", z: 3.9 }
];
const SIDES = [["front", "近侧"], ["back", "远侧"]];
const JOINTS = [
  { id: "rump", name: "胯（全身的根）", part: "body", at: "胯（全身的根）" }, { id: "back", name: "腰背", part: "chest", at: "腰背" }, { id: "neck", name: "脖子根", part: "neck", at: "脖子根" },
  { id: "head", name: "后脑", part: "head", at: has => (has("neck") ? "后脑" : "脖子") }, { id: "jaw", name: "嘴角", part: "jaw", at: "嘴角" }, { id: "tail", name: "尾巴根", part: "tail", at: "尾巴根" }, { id: "tail_tip", name: "尾巴中间", part: "tail_tip", at: "尾巴中间" },
  ...SIDES.flatMap(([s, n]) => [
    { id: `shoulder_${s}`, name: `${n}肩`, part: `fore_upper_${s}`, at: "肩" }, { id: `knee_${s}`, name: `${n}前膝`, part: `fore_lower_${s}`, at: "前膝" },
    { id: `hip_${s}`, name: `${n}胯`, part: `hind_upper_${s}`, at: "胯" }, { id: `hock_${s}`, name: `${n}后脚跟`, part: `hind_lower_${s}`, at: "后脚跟" }
  ])
];
const N = PARTS.length, L = Object.fromEntries(PARTS.map((p, i) => [p.id, i + 1])), Z = [-1, ...PARTS.map(p => p.z)], NONE = Object.freeze(Object.fromEntries(JOINTS.map(j => [j.id, null])));
/** the four legs: their parts, and their joints from top to bottom (the foot isn't a joint of the rig, only the net says where it is) */
const LEGS = ["fore", "hind"].flatMap(p => SIDES.map(([s]) => ({ id: `${p}_${s}`, pair: p, side: s, up: `${p}_upper_${s}`, lo: `${p}_lower_${s}`, top: `${p === "fore" ? "shoulder" : "hip"}_${s}`, mid: `${p === "fore" ? "knee" : "hock"}_${s}`, foot: `${p === "fore" ? "hand" : "foot"}_${s}` })));

const net = seerOf({ type: "beast", parts: PARTS.map(p => p.id), joints: ["rump", "back", "neck", "head", "jaw", "tail", ...SIDES.flatMap(([s]) => ["shoulder", "knee", "hand", "hip", "hock", "foot"].map(j => `${j}_${s}`))], fit: "all", file: new URL("./beast-weights.js", import.meta.url).href });
let loading = null, blind = false;
const ready = file => (loading ||= net.wake(file).catch(err => { console.error("四条腿：自动分部件的数据没加载上：", err?.message || err); blind = true; }));

// ─── what is where ─────────────────────────────────────────────────────────────

/** what the net is asked about: where the trunk and the tail are cut in two is measured afterwards, and so are the knees */
const GROUPS = [["body", "chest"], ["neck"], ["head"], ["jaw"], ["horns"], ["tail", "tail_tip"], ["pack"], ...LEGS.map(l => [l.up, l.lo])].map(g => g.map(id => L[id] - 1));
const TRUNK = 0, NECK = 1, HEAD = 2, JAW = 3, HORNS = 4, TAIL = 5, PACK = 6, LEG = 7, G = GROUPS.length;
const SURE = 0.7;
const GROUP_OF = new Int8Array(N + 1);
GROUPS.forEach((ids, g) => ids.forEach(c => { GROUP_OF[c + 1] = g; }));
const mean = l => l.reduce((a, b) => a + b, 0) / Math.max(1, l.length), mid = l => l.slice().sort((a, b) => a - b)[l.length >> 1], far = (a, b) => (a && b ? Math.hypot(a.x - b.x, a.y - b.y) : a || b ? Infinity : 0);

const known = new WeakMap();
/** everything found in a picture (kept, the page asks again and again) or null */
function found(frame) {
  let m = known.get(frame.rgba);
  if (!m || m.w !== frame.w || m.h !== frame.h || m.blind !== blind) { const P = look(frame); m = { w: frame.w, h: frame.h, blind, m: P.x1 < 0 ? null : see(P) }; known.set(frame.rgba, m); }
  return m.m;
}
function see(P) {
  const seen = blind ? measured(P) : net.lookAt(P), { n } = P, g = new Float32Array(n * G);
  for (let i = 0; i < n; i++) if (P.op[i]) GROUPS.forEach((ids, k) => { for (const c of ids) g[i * G + k] += seen.p[i * N + c]; });
  const M = { P, seen, g, ground: P.y1 + 1 }, at = Object.fromEntries(net.joints.map(id => [id, { x: clamp(seen.joints[id].x, P.x0, P.x1 + 1), y: clamp(seen.joints[id].y, P.y0, P.y1 + 1) }]));
  M.q = agreed(P, g); M.of = grouped(M, M.q);
  M.at = at; M.J = {};
  M.lab = labelled(M, M.of, at, null, M.J);
  return M;
}

/**
 * The net says for every pixel by itself how likely each part is. All of an animal has one colour, so what is likely must not flow over the same colour without end (settle() of cut.js, for
 * people in clothes): here every pixel keeps what the net said about it and its neighbours vote, the ones of the same colour more than the ones behind a line. So the border between two parts is
 * short, and goes along a line of the drawing if there is one near.
 */
function agreed(P, p) {
  const { w, n, op, dark, rgba } = P, u = new Float32Array(n * G), right = new Float32Array(n), down = new Float32Array(n);
  const pull = (i, j) => {
    if (!op[i] || !op[j]) return 0;
    if (dark[i] !== dark[j]) return 0.15;
    const d = Math.hypot(rgba[i * 4] - rgba[j * 4], rgba[i * 4 + 1] - rgba[j * 4 + 1], rgba[i * 4 + 2] - rgba[j * 4 + 2]);
    return 0.3 + 1.5 * Math.exp(-((d / 40) ** 2));
  };
  for (let i = 0; i < n; i++) { if (i % w < w - 1) right[i] = pull(i, i + 1); if (i + w < n) down[i] = pull(i, i + w); if (op[i]) for (let k = 0; k < G; k++) u[i * G + k] = Math.log(p[i * G + k] + 1e-4); }
  let a = p.slice(), b = new Float32Array(n * G);
  for (let round = 0; round < 14; round++) {
    for (let i = 0; i < n; i++) if (op[i]) {
      const l = i % w ? right[i - 1] : 0, r = right[i], t = i >= w ? down[i - w] : 0, d = down[i], o = i * G;
      let top = -Infinity, s = 0;
      for (let k = 0; k < G; k++) { let v = u[o + k]; if (l) v += l * a[o - G + k]; if (r) v += r * a[o + G + k]; if (t) v += t * a[o - w * G + k]; if (d) v += d * a[o + w * G + k]; b[o + k] = v; if (v > top) top = v; }
      for (let k = 0; k < G; k++) s += b[o + k] = Math.exp(b[o + k] - top);
      for (let k = 0; k < G; k++) b[o + k] /= s;
    }
    [a, b] = [b, a];
  }
  return a;
}

/** which group every pixel belongs to: the most likely one, but every group is one piece with something to show for itself */
function grouped(M, q) {
  const { P } = M, { n } = P, of = new Int8Array(n).fill(-1), off = new Set(), like = (i, g) => q[i * G + g];
  const best = i => { let b = 0, bv = -1; for (let g = 0; g < G; g++) if (!off.has(g) && like(i, g) > bv) { bv = like(i, g); b = g; } return b; };
  let all = 0;
  const size = new Array(G).fill(0);
  for (let i = 0; i < n; i++) if (P.op[i]) { of[i] = best(i); size[of[i]]++; all++; }
  const least = [0, 0.008, 0, 0.0035, 0.002, 0.002, 0.012, 0.004, 0.004, 0.004, 0.004].map(v => Math.max(2, v * all));
  size.forEach((s, g) => { if (s && g !== TRUNK && s < least[g]) off.add(g); });
  // (horns and a saddle most animals don't have: only if it is rather sure)
  for (const g of [HORNS, PACK]) if (size[g]) { let v = 0; for (let i = 0; i < n; i++) if (of[i] === g) v += M.g[i * G + g]; if (v / size[g] < SURE) off.add(g); }
  if (off.size) for (let i = 0; i < n; i++) if (of[i] >= 0 && off.has(of[i])) of[i] = best(i);
  // a piece away from the rest of its group goes to what it touches
  for (let round = 0; round < 4; round++) {
    const list = islands(P, of), most = new Map();
    for (const a of list) most.set(a.v, Math.max(most.get(a.v) || 0, a.px.length));
    let moved = false;
    for (const a of list) {
      if (a.px.length === most.get(a.v) || a.px.length > (a.v === HORNS ? 0.2 : a.v === TRUNK ? 0.12 : 0.4) * most.get(a.v)) continue;
      const near = new Map();
      for (const i of a.px) for (const j of around(P, i, 1)) if (of[j] >= 0 && of[j] !== a.v) near.set(of[j], (near.get(of[j]) || 0) + 1);
      if (!near.size) continue;
      const to = [...near].map(([g, c]) => [g, mean(a.px.map(i => M.g[i * G + g])) + 0.3 * c / a.px.length]).sort((x, y) => y[1] - x[1])[0][0];
      for (const i of a.px) of[i] = to;
      moved = true;
    }
    if (!moved) break;
  }
  return of;
}

/**
 * Where a leg is cut at its knee: across the bones, not further from the joint than a third of the shorter half, where the net tells the halves apart best and, if there is one, along a line of
 * the drawing. → { x, y, nx, ny }: the point and the direction to the lower half
 */
function bendOf(M, px, leg, a, e, b) {
  const { P } = M, { w } = P, p = M.seen.p, u = Math.hypot(e.x - a.x, e.y - a.y) || 1, v = Math.hypot(b.x - e.x, b.y - e.y) || 1, up = L[leg.up] - 1, lo = L[leg.lo] - 1;
  let nx = (e.x - a.x) / u + (b.x - e.x) / v, ny = (e.y - a.y) / u + (b.y - e.y) / v;
  const l = Math.hypot(nx, ny) || 1;
  nx /= l; ny /= l;
  if (ny < 0.35) { nx = 0; ny = 1; }
  const at = i => (i % w + 0.5 - e.x) * nx + (((i / w) | 0) + 0.5 - e.y) * ny, reach = 0.3 * Math.min(u, v) + 0.6, s = px.map(i => ({ t: at(i), d: p[i * N + up] - p[i * N + lo] }));
  let best = 0, bv = Infinity;
  for (let t = -reach; t <= reach; t += 0.5) { let c = 0.6 * t * t / reach; for (const o of s) c += o.t < t ? Math.max(0, -o.d) : Math.max(0, o.d); if (c < bv) { bv = c; best = t; } }
  return { x: e.x + best * nx, y: e.y + best * ny, nx, ny };
}

/**
 * Near and far leg of a pair. A near leg has nothing in front of it: where rows of it are missing between the belly and its foot, what is drawn there as the far one is part of the near one.
 * And where only one leg can be seen, that is the near one: if the two lie above instead of beside each other, or if it has holes and the two are together not wider than one leg.
 */
function paired(M, was, at) {
  const { P } = M, { w, h, n } = P, of = was.slice(), single = [], pairs = [];
  for (const k of [0, 2]) {
    const l = LEGS[k], under = depthAt(P, of, at[l.top].x, 0.08 * (P.x1 - P.x0) + 1), rows = Array.from({ length: h }, () => [[], []]), a = LEG + k;
    for (let i = 0; i < n; i++) if (of[i] === a || of[i] === a + 1) rows[(i / w) | 0][of[i] - a].push(i);
    pairs.push({ a, l, rows, from: under ? under.low + 1 : 0 });
    // rows in which a leg stands by itself
    for (let y = under ? under.low + 2 : 0; y < h - 2; y++) for (const s of [0, 1]) { const r = rows[y][s], o = rows[y][1 - s]; if (r.length && r.at(-1) - r[0] === r.length - 1 && !o.some(i => Math.abs(i - r[0]) <= 1 || Math.abs(i - r.at(-1)) <= 1)) single.push(r.length); }
  }
  const thick = single.length > 5 ? mid(single) : 0;
  for (const { a, l, rows, from } of pairs) {
    const swap = r => { for (const i of r) of[i] = a; }, seen = rows.slice(from).filter(r => r[0].length || r[1].length), both = rows.filter(r => r[0].length && r[1].length).length, any = rows.filter(r => r[1].length).length, low = rows.findLastIndex(r => r[0].length), holes = rows.filter((r, y) => y >= from && y <= low && !r[0].length).length;
    if (!any) continue;
    if (both < 0.3 * any || (thick > 1 && holes > 0.12 * (low - from) && seen.filter(r => r[0].length + r[1].length > 1.34 * thick).length <= 0.12 * seen.length)) { for (const r of rows) swap(r[1]); continue; }
    if (!holes) continue;
    const t = mid(rows.slice(from, low + 1).map(r => r[0].length).filter(Boolean)) || 2;
    for (let y = from; y <= low; y++) if (!rows[y][0].length && rows[y][1].length) { const d = i => Math.min(segDist(i % w + 0.5, y + 0.5, at[l.top], at[l.mid]), segDist(i % w + 0.5, y + 0.5, at[l.mid], at[l.foot])), m = Math.min(...rows[y][1].map(d)); swap(rows[y][1].filter(i => d(i) <= m + 0.75 * t)); }
  }
  return of;
}

/** the lowest and highest row of the trunk around a column (near legs, a saddle count as trunk from the first trunk pixel to the last) */
function depthAt(P, of, x, wide) {
  const { w, h } = P, tops = [], lows = [];
  for (let X = Math.max(0, Math.floor(x - wide)); X <= Math.min(w - 1, Math.floor(x + wide)); X++) { let a = -1, b = -1; for (let y = 0; y < h; y++) if (of[y * w + X] === TRUNK) { if (a < 0) a = y; b = y; } if (a >= 0) { tops.push(a); lows.push(b); } }
  return tops.length ? { top: mid(tops), low: mid(lows) } : null;
}

/**
 * Groups → the part of every pixel. at: the joints as seen (or as they were moved by hand); own: the joints he moved, taken as they are; J: gets the joints as the parts have them.
 */
function labelled(M, of, at, own, J) {
  const { P } = M, { n, w, H } = P, out = new Uint8Array(n); of = paired(M, of, at);
  const px = Array.from({ length: G }, () => []), here = id => own && id in own ? own[id] : undefined;
  for (let i = 0; i < n; i++) if (of[i] >= 0) px[of[i]].push(i);
  Object.assign(J, NONE);
  const put = (id, x, y) => { J[id] = here(id) !== undefined ? here(id) : pt(clamp(x, 0, P.w - 1), clamp(y, 0, P.h - 1)); return J[id]; };
  // ── the trunk: cut in the middle between shoulders and hips, rather behind the shoulders ──
  const sh = at.shoulder_front, hi = at.hip_front, len = Math.max(4, sh.x - hi.x), seam = here("back") ? here("back").x : hi.x + 0.56 * len, deep = depthAt(P, of, seam, 0.1 * len + 1) || { top: P.y0, low: P.y1 }, D = Math.max(3, deep.low - deep.top + 1);
  M.D = D; M.len = len;
  for (const i of px[TRUNK]) out[i] = i % w + 0.5 < seam ? L.body : L.chest;
  put("rump", at.rump.x, at.rump.y);
  put("back", seam, deep.top + 0.4 * D);
  for (const [g, id] of [[NECK, "neck"], [HEAD, "head"], [JAW, "jaw"], [HORNS, "horns"], [PACK, "pack"]]) for (const i of px[g]) out[i] = L[id];
  if (px[NECK].length) put("neck", at.neck.x, at.neck.y);
  if (px[HEAD].length) put("head", at.head.x, at.head.y);
  if (px[JAW].length) put("jaw", at.jaw.x, at.jaw.y);
  // ── the tail: a long one in two halves ──
  if (px[TAIL].length) {
    const root = put("tail", at.tail.x, at.tail.y), t = alongTail(P, px[TAIL], root), tip = here("tail_tip");
    const cut = tip ? t.at(tip) : tip === null ? Infinity : t.long > Math.max(7, 0.42 * H * Math.min(1, 1.6 * D / H)) ? t.long / 2 : Infinity;
    px[TAIL].forEach((i, k) => { out[i] = t.d[k] > cut ? L.tail_tip : L.tail; });
    if (cut < Infinity) { const c = px[TAIL].filter((i, k) => Math.abs(t.d[k] - cut) <= 1.5), s = spanOf(P, c.length ? c : px[TAIL]); put("tail_tip", s.cx, s.cy); }
  }
  // ── the legs: upper and lower half. Very short ones are one piece ──
  const legs = LEGS.map((l, k) => ({ ...l, px: px[LEG + k], a: at[l.top], e: at[l.mid], b: at[l.foot] })), seen = legs.filter(l => l.px.length);
  for (const l of legs) { l.low = l.px.length ? spanOf(P, l.px) : null; if (l.low) { const rows = l.px.filter(i => ((i / w) | 0) >= l.low.y1 - 1); l.b = { x: clamp(l.b.x, Math.min(...rows.map(i => i % w)), Math.max(...rows.map(i => i % w)) + 1), y: l.low.y1 + 0.5 }; } }
  const free = seen.length ? Math.min(...seen.map(l => l.b.y - Math.min(l.b.y - 1, (depthAt(P, of, l.a.x, 0.15 * len + 1) || deep).low))) : 0, short = own ? legs.every(l => own[l.mid] === null) : free < Math.max(6, 0.3 * D) || mid(seen.map(l => l.b.y - l.e.y)) < Math.max(3, 0.17 * mid(seen.map(l => l.b.y - l.a.y)));
  for (const l of legs) if (l.px.length) {
    l.half = l.side === "back" && !short && l.e && here(l.mid) === undefined && l.low.y1 + 1 < l.e.y;   // only the thigh looks out
    if (!short && !l.half && l.e && here(l.mid) !== null) { l.c = here(l.mid) ? { ...here(l.mid), ...across(l.a, here(l.mid), l.b) } : bendOf(M, l.px, l, l.a, l.e, l.b); for (const i of l.px) out[i] = (i % w + 0.5 - l.c.x) * l.c.nx + (((i / w) | 0) + 0.5 - l.c.y) * l.c.ny < 0 ? L[l.up] : L[l.lo]; } else for (const i of l.px) out[i] = L[l.up];
    put(l.top, l.a.x, l.a.y);
    // (nothing hides the knee of a near leg: it lies inside the leg)
    if (l.c && l.side === "front" && !here(l.mid)) { const s = spanOf(P, l.px.filter(i => Math.abs(((i / w) | 0) + 0.5 - l.c.y) <= 1.5)); if (s && Number.isFinite(s.x0)) l.c.x = clamp(l.c.x, s.x0 + 0.3 * (s.x1 - s.x0 + 1), s.x0 + 0.7 * (s.x1 - s.x0 + 1)); }
    if (l.c) put(l.mid, l.c.x, l.c.y);
    if (l.side === "front") rounded(M, out, l, J[l.top] || l.a, D, seam);   // (taken out by hand: the leg is still there)
  }
  // What can't be seen of a far leg is behind the near one: its joints are there too, as far aside as it looks out from behind it
  for (const l of legs) if (l.side === "back") {
    const f = legs.find(q => q.pair === l.pair && q.side === "front"), both = [L[l.up], L[l.lo], L[f.up], L[f.lo]], rows = {};
    if (!f.px.length) continue;
    const free = [0, 0, 0, 0];
    for (const i of [...l.px, ...f.px]) { const y = (i / w) | 0, k = both.indexOf(out[i]); if (k < 0) continue; if (k % 2 || y > deep.low) { free[k]++; const r = (rows[y] ||= {}), x = i % w, q = (r[k] ||= [x, x]); q[0] = Math.min(q[0], x); q[1] = Math.max(q[1], x); } }
    // (a raised near paw that lies apart from the far leg is the near one's)
    if (J[f.mid] && free[3] < 0.5 * free[1]) { const all = islands(P, Int32Array.from(out, v => (v === L[l.up] || v === L[l.lo] ? 1 : -1))).filter(q => q.v === 1).sort((x, y) => y.px.length - x.px.length); for (const q of all.slice(1)) if (q.px.some(i => around(P, i, 1).some(j => out[j] === L[f.lo]))) for (const i of q.px) { if (out[i] === L[l.lo]) free[1]--; out[i] = L[f.lo]; free[3]++; } }
    // (a few stray pixels are no lower leg)
    if (free[1] && free[1] < 0.1 * free[3]) { for (const i of l.px) if (out[i] === L[l.lo]) out[i] = J[f.mid] && ((i / w) | 0) + 0.5 < J[f.mid].y ? L[l.up] : L[f.lo]; free[1] = 0; }
    const aside = k => { const d = Object.values(rows).filter(r => r[k] && r[k + 2]).map(r => Math.min(0, r[k][0] - r[k + 2][0]) + Math.max(0, r[k][1] - r[k + 2][1])); return d.length > 2 ? mid(d) : 0; };
    const hidden = { top: free[0] < 0.3 * free[2] || !l.px.length, mid: !l.px.length || l.half || (J[f.mid] && free[1] < 0.35 * free[3] && Math.abs(l.b.x - f.b.x) < 0.2 * D + 1) };
    for (const [k, v] of [["top", 0], ["mid", 1]]) if (hidden[k] && here(l[k]) === undefined) J[l[k]] = J[f[k]] && pt(clamp(J[f[k]].x + (l.px.length ? aside(v) : 0), 0, P.w - 1), J[f[k]].y);
  }
  // ── outlines: to the part in front; a dark area (a black leg) is no outline ──
  if (P.hasLines) {
    const was = out.slice();
    for (let i = 0; i < n; i++) if (P.dark[i] && around(P, i, 1).some(j => P.op[j] && !P.dark[j])) out[i] = 0;
    const price = (i, l) => 3 * (1 - M.q[i * G + GROUP_OF[l]]), fits = (i, l) => M.q[i * G + GROUP_OF[l]] + M.g[i * G + GROUP_OF[l]] > 0.04, owner = [];
    for (let i = 0; i < n; i++) if (P.op[i] && !out[i]) { let l = 0; for (const j of beside(P, i)) if (out[j] && !P.dark[j] && Z[out[j]] > Z[l] && fits(i, out[j])) l = out[j]; if (l) owner.push([i, l]); }
    for (const [i, l] of owner) out[i] = l;
    outlines(P, out, Z, i => was[i], price, L.body);
  }
  tidy(P, out, 3);
  return out;
}
const across = (a, e, b) => { const u = Math.hypot(e.x - a.x, e.y - a.y) || 1, v = Math.hypot(b.x - e.x, b.y - e.y) || 1, x = (e.x - a.x) / u + (b.x - e.x) / v, y = (e.y - a.y) / u + (b.y - e.y) / v, l = Math.hypot(x, y); return l > 0.2 && y / l > 0.35 ? { nx: x / l, ny: y / l } : { nx: 0, ny: 1 }; };

/** how far along the tail every pixel of it is, walking inside it from the root: { d: [steps], long, at(point) } */
function alongTail(P, px, root) {
  const { w } = P, d = new Map(px.map(i => [i, Infinity])), near = px.map(i => [Math.hypot(i % w + 0.5 - root.x, ((i / w) | 0) + 0.5 - root.y), i]).sort((a, b) => a[0] - b[0]);
  const bins = [[]];
  for (const [v, i] of near) if (v <= near[0][0] + 1.2) { d.set(i, 0); bins[0].push(i); }
  for (let k = 0; k < bins.length; k++) for (const i of bins[k] || []) if (d.get(i) === k) for (const j of around(P, i, 1)) if (d.has(j)) { const s = k + (Math.abs(i - j) === 1 || Math.abs(i - j) === w ? 2 : 3); if (s < d.get(j)) { d.set(j, s); (bins[s] ||= []).push(j); } }
  const l = px.map(i => (d.get(i) === Infinity ? 0 : d.get(i) / 2)), q = l.slice().sort((a, b) => a - b);
  return { d: l, long: q[Math.floor(0.97 * (q.length - 1))], at: p => { let b = 0, bv = Infinity; px.forEach((i, k) => { const v = Math.hypot(i % w + 0.5 - p.x, ((i / w) | 0) + 0.5 - p.y); if (v < bv) { bv = v; b = k; } }); return l[b]; } };
}

/**
 * The top of a near leg lies on the body and has the same colour: it goes up to its joint as wide as it comes out of the body, with a round end around the joint, so that nothing shows when it
 * turns there. (A thigh that is drawn wider than that stays as it is drawn.)
 */
function rounded(M, out, l, top, D, seam) {
  const { P } = M, { w, n } = P, e = l.c || { x: l.b.x, y: l.b.y - 1 }, line = (x, y) => segDist(x, y, top, e), up = L[l.up];
  const r = clamp(limbRadius(P, Uint8Array.from(out, v => (v === up ? 1 : 0)), top, e, 0.12 * D), 1, 0.3 * D);
  for (let i = 0; i < n; i++) if (out[i] === L.body || out[i] === L.chest) { const x = i % w + 0.5, y = ((i / w) | 0) + 0.5; if (y < e.y && line(x, y) <= r * 0.9 + 0.2) out[i] = up; }
}
// ─── without the net ───────────────────────────────────────────────────────────

/** The shape of an animal by plain measuring: what is under the belly between the widest gap of its feet and beside it are the legs: { belly, trunk: [from, to], top, legs: [{ x0, x1 }] from left to right } */
function shapeOf(P) {
  const { y1, w, op } = P, o = outlineOf(P), belly = clamp(Math.round(o.under), P.y0 + 2, y1 - 1), legs = [], rows = [0.35, 0.5, 0.65, 0.8].map(k => Math.min(y1, Math.round(belly + k * (y1 - belly)))), hits = new Array(w).fill(0), more = Math.round(0.08 * (o.to - o.from));
  for (const y of rows) for (let x = 0; x < w; x++) if (op[y * w + x]) hits[x]++;
  for (let x = Math.max(P.x0, o.from - more); x <= Math.min(P.x1, o.to + more); x++) if (hits[x] >= 2) { if (legs.length && x - legs.at(-1).x1 <= 1) legs.at(-1).x1 = x; else legs.push({ x0: x, x1: x }); }
  const m = clamp(Math.round((o.hole[0] + o.hole[1]) / 2), 0, w - 1);
  let top = belly;
  for (let d = -2; d <= 2; d++) { let y = belly; while (y > P.y0 && op[(y - 1) * w + clamp(m + d, 0, w - 1)]) y--; top = Math.min(top, y); }
  return { belly, trunk: [o.from, o.to], top, legs };
}

/** the answer of the net made up from that: every pixel is surely something, the joints are where they usually are */
function measured(P) {
  const { w, n, op } = P, S = shapeOf(P), p = new Float32Array(n * N), D = Math.max(3, S.belly - S.top + 1), ground = P.y1 + 1, free = ground - S.belly;
  // legs in two pairs, at the widest gap between them
  let legs = S.legs.filter(l => l.x1 - l.x0 >= 0), cut = 0, gap = -1;
  for (let i = 1; i < legs.length; i++) if (legs[i].x0 - legs[i - 1].x1 > gap) { gap = legs[i].x0 - legs[i - 1].x1; cut = i; }
  const pairs = legs.length > 1 ? [legs.slice(cut), legs.slice(0, cut)] : [[{ x0: S.trunk[1] - D * 0.4, x1: S.trunk[1] }], [{ x0: S.trunk[0], x1: S.trunk[0] + D * 0.4 }]];
  const light = l => { let s = 0, c = 0; for (let y = S.belly + 1; y < ground; y++) for (let x = Math.floor(l.x0); x <= l.x1; x++) { const i = y * w + x; if (op[i] && !P.dark[i]) { s += 0.3 * P.rgba[i * 4] + 0.59 * P.rgba[i * 4 + 1] + 0.11 * P.rgba[i * 4 + 2]; c++; } } return c ? s / c : 0; };
  // the near one of a pair is the lighter one
  const of = pairs.map(q => { const a = q.slice().sort((b, c) => c.x1 - c.x0 - b.x1 + b.x0).slice(0, 2).sort((b, c) => light(c) - light(b)); return { near: a[0], far: a[1] || null }; });
  const cx = l => (l.x0 + l.x1 + 1) / 2, sx = cx(of[0].near), hx = cx(of[1].near), front = Math.max(S.trunk[0], Math.max(...pairs[0].map(l => l.x1)) + 0.12 * D), back = Math.min(...pairs[1].map(l => l.x0)) - 0.3 * D;
  const say = (i, id) => { p.fill(0.1 / N, i * N, i * N + N); p[i * N + L[id] - 1] = 0.9; };
  let hy = 0, hn = 0;
  for (let i = 0; i < n; i++) if (op[i] && i % w > front + 0.5 * (P.x1 - front)) { hy += (i / w) | 0; hn++; }
  const headY = hn ? hy / hn : S.top, headX = front + 0.42 * (P.x1 - front), high = S.top + 0.5 * D - headY > 0.7 * D;
  for (let i = 0; i < n; i++) {
    if (!op[i]) continue;
    const x = i % w + 0.5, y = ((i / w) | 0) + 0.5;
    if (y > S.belly + 1 && x > S.trunk[0] - 0.3 * D && x < front + 0.6 * D) {
      const k = Math.abs(x - sx) < Math.abs(x - hx) ? 0 : 1, q = of[k], isFar = q.far && Math.abs(x - cx(q.far)) < Math.abs(x - cx(q.near)), l = LEGS.find(v => v.pair === (k ? "hind" : "fore") && v.side === (isFar ? "back" : "front"));
      if (x < Math.min(...pairs[1].map(v => v.x0)) - 1.5) say(i, "tail"); else say(i, y < ground - 0.45 * free ? l.up : l.lo);
    } else if (x < back) say(i, "tail");
    else if (x > front || y < S.top - 0.12 * D) { if (x > front + (high ? 0.15 * D : 0) && (y < S.top ? x > sx : true) && (!high || y < headY + 0.5 * D) && x > (high ? headX - 0.6 * D : headX - 0.1 * D)) say(i, "head"); else say(i, x > sx - 0.2 * D ? "neck" : "body"); }
    else say(i, "body");
  }
  const at = (x, y) => ({ x, y, sure: 0.5 }), my = S.top + 0.5 * D, joints = { rump: at(hx, my), back: at((sx + hx) / 2, my), neck: at(front - 0.1 * D, S.top + 0.35 * D), head: at(headX - 0.1 * D, headY), jaw: at(headX + 0.2 * D, headY + 0.2 * D), tail: at(back, S.top + 0.35 * D) };
  for (const l of LEGS) { const q = of[l.pair === "fore" ? 0 : 1], c = cx((l.side === "back" && q.far) || q.near), px = cx(q.near); joints[l.top] = at(px, my); joints[l.mid] = at(c, ground - 0.45 * free); joints[l.foot] = at(c, ground - 1); }
  return { p, joints };
}
function guessJoints(frame) {
  const real = realSize(frame);
  if (real.k > 1) return times(guessJoints(real.frame), v => v * real.k);
  const M = found(frame);
  return M ? Object.fromEntries(Object.entries(M.J).map(([k, p]) => [k, p && { ...p }])) : { ...NONE };
}

function guessLabels(frame, joints) {
  const real = realSize(frame);
  if (real.k > 1) {
    const l = guessLabels(real.frame, joints && times(joints, v => v / real.k));
    return Uint8Array.from({ length: frame.w * frame.h }, (_, i) => l[Math.floor(((i / frame.w) | 0) / real.k) * real.frame.w + Math.floor(i % frame.w / real.k)]);
  }
  const M = found(frame);
  if (!M) return new Uint8Array(frame.w * frame.h);
  return joints ? withJoints(M, joints) : M.lab.slice();
}

/** the labels for joints that were moved by hand: a leg goes where its bones are now, without a joint there is no such part */
function withJoints(M, joints) {
  const { P } = M, { n, w } = P, J = Object.fromEntries(JOINTS.map(({ id }) => { const p = joints[id]; return [id, p && Number.isFinite(+p.x) && Number.isFinite(+p.y) ? { x: +p.x, y: +p.y } : null]; })), moved = id => far(J[id], M.J[id]) > 0.03 * M.D + 0.6;
  if (!JOINTS.some(j => moved(j.id)) || JOINTS.every(j => !J[j.id])) return M.lab.slice();
  const g = M.g.slice(), at = { ...M.at }, own = {}, weigh = (k, f) => { for (let i = 0; i < n; i++) if (P.op[i]) g[i * G + k] *= f(i); };
  const near = (i, list) => { let d = Infinity; for (let k = 1; k < list.length; k++) d = Math.min(d, segDist(i % w + 0.5, ((i / w) | 0) + 0.5, list[k - 1], list[k])); return Math.exp(-((d / (0.22 * M.D + 1)) ** 2)) + 0.02; };
  for (const j of JOINTS) if (moved(j.id)) { own[j.id] = J[j.id]; if (J[j.id]) at[j.id] = J[j.id]; }
  LEGS.forEach((l, k) => {
    if (!moved(l.top) && !moved(l.mid)) return;
    if (!J[l.top] && !J[l.mid]) return weigh(LEG + k, () => 0);
    const line = q => [q[l.top], q[l.mid], { x: (q[l.mid] || q[l.top] || M.at[l.foot]).x, y: M.ground - 1 }].filter(Boolean), now = line(J), was = line(M.J[l.top] ? M.J : M.at);
    weigh(LEG + k, i => (near(i, now) / near(i, was)) ** 2.5);
  });
  for (const [k, id] of [[NECK, "neck"], [HEAD, "head"], [JAW, "jaw"], [TAIL, "tail"]]) if (!J[id] && M.J[id]) weigh(k, () => 0);
  return labelled(M, grouped(M, agreed(P, g)), at, own, {});
}

// ─── looking over a cut ────────────────────────────────────────────────────────

const SAY = ["身体", "脖子", "头", "下巴", "角", "尾巴", "背上的东西", "近侧前腿", "远侧前腿", "近侧后腿", "远侧后腿"];
/**
 * Where a cut looks wrong, however it was made: areas that look like another part than the one they are given to, and legs of which the net can't say which is the near one. Where the trunk ends and
 * a thigh or the neck begins is a matter of taste and no mistake; a pair of which only one leg can be seen has only a near one. → [{ text (中文), px }]
 */
function checkCut(frame, labels, joints) {
  const real = realSize(frame);
  if (real.k > 1) return checkCut(real.frame, shrunk(frame, labels, real.k, real.frame), joints && times(joints, v => v / real.k)).map(u => ({ ...u, px: blownUp(frame, u.px, real.k, real.frame) }));
  const M = found(frame), out = [];
  if (!M || blind) return out;
  const { P, g } = M, { n } = P, like = (i, k) => g[i * G + k], mark = new Int32Array(n).fill(-1), all = P.op.reduce((a, b) => a + b, 0);
  const taste = (a, b) => [a, b].includes(TRUNK) && [NECK, LEG, LEG + 2, HEAD].some(k => k === a || k === b), twins = (a, b) => a >= LEG && b >= LEG && (a - LEG) >> 1 === (b - LEG) >> 1, there = new Set(Array.from(labels, l => (l ? GROUP_OF[l] : -1)));
  for (let i = 0; i < n; i++) {
    if (!labels[i]) continue;
    const mine = GROUP_OF[labels[i]], v = like(i, mine);
    let b = -1, bv = 0;
    for (let k = 0; k < G; k++) if (k !== mine && !taste(k, mine) && !(twins(k, mine) && (mine - LEG) % 2 === 0 && !there.has(k)) && like(i, k) > bv) { bv = like(i, k); b = k; }
    if (b >= 0 && bv > 0.6 && v < 0.2) mark[i] = mine * 16 + b; else if (b >= 0 && twins(mine, b) && v < 0.68 && bv > 0.32) mark[i] = 1000 + (Math.min(mine, b) - LEG);
  }
  for (const { v, px } of islands(P, mark)) {
    if (px.length < Math.max(4, (v < 1000 ? 0.006 : 0.015) * all)) continue;
    if (v < 1000) out.push({ text: twins(v >> 4, v & 15) ? `${SAY[v >> 4]}和${SAY[v & 15]}可能反了，或者分错了一块` : `「${SAY[v >> 4]}」里有一块更像「${SAY[v & 15]}」，看看是不是分错了`, px });
    else out.push({ text: `这条${v === 1000 ? "前" : "后"}腿是近的还是远的，看不准`, px });
  }
  return out.sort((a, b) => b.px.length - a.px.length).slice(0, 5);
}

// ─── rig ───────────────────────────────────────────────────────────────────────

/** parts that go on for some pixels under these */
const UNDER = { neck: [L.head, L.jaw], chest: [L.neck, L.head] };
const FRONT_OF = Object.fromEntries(LEGS.filter(l => l.side === "back").flatMap(l => [[l.up, l.up.replace("_back", "_front")], [l.lo, l.lo.replace("_back", "_front")]]));
const parentsOf = id => { const q = []; for (let p = PARTS[L[id] - 1].parent; p; p = PARTS[L[p] - 1].parent) q.push(p); return q; };

/** a thin tail goes on a little inside the body, so that it doesn't come off when it turns */
function tailShape(a, b, r, D) { const t = clamp(0.22 * D - r, 0, 1.5 * r) / Math.max(1, far(a, b)), c = { x: a.x + (a.x - b.x) * t, y: a.y + (a.y - b.y) * t }; return (x, y) => segDist(x, y, c, b) <= r; }

function rigFromLabels(frame, labels, joints) {
  const P = look(frame), { w, h, n, H } = P, warnings = [];
  if (P.x1 < 0) return { rig: null, report: { match: 0, warnings: ["站立图是空的"] } };
  const J = { ...NONE, ...(joints || {}) }, lab = beast.cleanLabels(frame, labels, joints), masks = {}, count = {};
  for (let i = 0; i < n; i++) if (lab[i]) { const id = PARTS[lab[i] - 1].id; (masks[id] ||= new Uint8Array(n))[i] = 1; count[id] = (count[id] || 0) + 1; }
  // ── where everything turns: the joints; a part without one turns where it touches what it hangs on ──
  const joint = {}, given = id => { const j = beast.jointOf[id] && J[beast.jointOf[id]]; return j && Number.isFinite(+j.x) && Number.isFinite(+j.y) ? { x: +j.x, y: +j.y } : null; };
  const touching = id => { const m = masks[id], on = parentsOf(id).find(p => masks[p]), px = [], b = boxOf(P, m); if (on) for (let i = 0; i < n; i++) if (m[i] && around(P, i, 1).some(j => masks[on][j])) px.push(i); if (px.length) { const s = spanOf(P, px); return pt(s.cx, s.cy); } return pt((b.x0 + b.x1 + 1) / 2, b.y0 + 0.5); };
  for (const p of PARTS) joint[p.id] = given(p.id) || (p.id !== "body" && masks[p.id] ? touching(p.id) : null);
  if (!joint.body) { const b = masks.body && boxOf(P, masks.body); joint.body = b ? pt(b.x0 + 0.4 * (b.x1 - b.x0 + 1), (b.y0 + b.y1 + 1) / 2) : pt((P.x0 + P.x1 + 1) / 2, P.y0 + 0.5 * H); }
  // ── the trunk: what of it the near legs, the neck and a saddle hide ──
  const pts = [], trunk = i => lab[i] === L.body || lab[i] === L.chest;
  for (let i = 0; i < n; i++) if (trunk(i)) { const x = i % w, y = (i / w) | 0; pts.push([x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]); }
  const hull = hullOf(pts), tb = pts.length ? { x0: Math.min(...pts.map(p => p[0])), x1: Math.max(...pts.map(p => p[0])) } : { x0: 0, x1: w }, at = i => [i % w + 0.5, ((i / w) | 0) + 0.5];
  const seam = joint.chest || joint.body, column = (() => { const x = clamp(Math.floor(seam.x), 0, w - 1); let a = -1, b = -1; for (let y = 0; y < h; y++) if (trunk(y * w + x)) { if (a < 0) a = y; b = y; } return a < 0 ? 0.4 * H : b - a + 1; })(), D = clamp(column, 3, H);
  /** round the top of a thigh: the body goes on behind it as far as the silhouette above allows */
  const bulge = LEGS.filter(l => l.side === "front" && masks[l.up] && joint[l.up]).map(l => { const p = joint[l.up], x = clamp(Math.floor(p.x), 0, w - 1); let y = clamp(Math.floor(p.y), 0, h - 1); while (y > 0 && lab[(y - 1) * w + x]) y--; return { ...p, r: clamp(p.y - y, 0, 0.6 * D) }; });
  if (masks.neck && joint.neck) { const p = joint.neck, x = clamp(Math.floor(p.x), 0, w - 1); let r = 0; while (r < 0.6 * D && ((q => lab[q])(clamp(Math.floor(p.y - r * 0.75), 0, h - 1) * w + clamp(Math.floor(x - r * 0.65), 0, w - 1)))) r++; bulge.push({ ...p, r: r - 0.5 }); }
  const inTrunk = (x, y) => inHull(hull, x, y) || bulge.some(b => Math.hypot(x - b.x, y - b.y) <= b.r), over = Math.max(2, 0.16 * (tb.x1 - tb.x0));
  const end = id => {
    const l = LEGS.find(q => q.up === id), lower = l && joint[l.lo], m = masks[id] || masks[FRONT_OF[id]];
    if (lower) return lower;
    if (id === "tail" && joint.tail_tip && masks.tail_tip) return joint.tail_tip;
    if (!m) return joint[id];
    // the end away from the joint
    const px = [], d = i => Math.hypot(i % w + 0.5 - joint[id].x, ((i / w) | 0) + 0.5 - joint[id].y);
    for (let i = 0; i < n; i++) if (m[i]) px.push(i);
    const most = Math.max(...px.map(d)), s = spanOf(P, px.filter(i => d(i) > most - 1.5));
    return { x: s.cx, y: s.cy };
  };
  const rad = {}, shape = {};
  const limbs = [...LEGS.flatMap(l => [l.up, l.lo]), "tail", "tail_tip", "neck"];
  for (const id of limbs) if (masks[id]) rad[id] = clamp(limbRadius(P, masks[id], joint[id], end(id), 0.1 * D), 0.8, 0.5 * D);
  for (const [b, f] of Object.entries(FRONT_OF)) if (joint[b]) rad[b] = masks[b] ? Math.max(rad[b], 0.85 * (rad[f] || 0)) : rad[f] || 0.1 * D;
  for (const id of limbs) if (masks[id]) { const a = joint[id], b = end(id), r = rad[id]; shape[id] = id === "neck" ? (x, y) => Math.hypot(x - joint.head?.x, y - joint.head?.y) <= r * 0.85 || segDist(x, y, a, b) <= r * 0.7 : id === "tail" ? tailShape(a, b, r, D) : (x, y) => segDist(x, y, a, b) <= r || Math.hypot(x - a.x, y - a.y) <= 1.5; }
  shape.body = (x, y) => x <= seam.x + over && inTrunk(x, y);
  shape.chest = (x, y) => x >= seam.x - 1 && inTrunk(x, y);
  if (masks.head) { const hp = []; for (let i = 0; i < n; i++) if (masks.head[i]) hp.push(at(i)); const hh = hullOf(hp); shape.head = (x, y) => inHull(hh, x, y); }
  // ── pictures ──
  const dark = dimmed(P, i => trunk(i) || lab[i] === L.neck || (lab[i] >= L.fore_upper_front && lab[i] <= L.hind_lower_back)), pics = {}, line = P.hasLines ? P.line : null, rim = nearEdge(P, 2);
  const picture = (id, like = null) => {
    const m = masks[id], z = Z[L[id]], add = new Uint8Array(n), f = shape[id];
    for (let i = 0; i < n; i++) if (lab[i] && !m[i] && Z[lab[i]] > z && (like ? like[i] || Math.hypot(i % w + 0.5 - joint[id].x, ((i / w) | 0) + 0.5 - joint[id].y) <= Math.max(rad[id], 1.5) : f && f(...at(i)))) add[i] = 1;
    // what nods a little in front of it never shows a gap
    if (UNDER[id]) { let edge = []; for (let i = 0; i < n; i++) if (m[i]) edge.push(i); for (let k = 0; k < (id === "neck" ? Math.max(2, Math.round(0.035 * H)) : 2); k++) { const more = []; for (const i of edge) for (const j of beside(P, i)) if (!m[j] && UNDER[id].includes(lab[j])) { if (!add[j] || k === 0) more.push(j); add[j] = 1; } edge = [...new Set(more)]; } }
    const a = joint[id], b = id === "body" || id === "chest" || id === "head" ? { x: a.x + 1, y: a.y } : end(id), l = Math.hypot(b.x - a.x, b.y - a.y);
    const whole = like && add.slice(), pic = pictureOf(P, m, add, { flow: l ? [(b.x - a.x) / l, (b.y - a.y) / l] : [1, 0], share: 0.04, line: null });
    if (!like) return inked(P, m, add, pic, line, rim);
    for (let i = 0; i < n; i++) if (whole[i] && like[i]) pic[i] = like[i];
    return pic;
  };
  /** the near half of a leg again, darker, turned like the far one, at the far one's joint */
  const copyOf = (id, f) => {
    const dir = q => { const a = joint[q], e = end(q); return Math.atan2(e.y - a.y, e.x - a.x) * 180 / Math.PI; };
    // (where a lower half points can only be seen if most of it can be seen)
    const upper = LEGS.some(l => l.up === id), shows = masks[id] && end(id).y > end(f).y - 0.25 * far(joint[f], end(f));
    const known = upper && (shows || LEGS.some(l => l.up === id && joint[l.lo])) ? far(joint[id], joint[f]) > 1 || far(end(id), end(f)) > 1 : (count[id] || 0) >= 0.7 * count[f];
    return turnedCopy(P, pics[f], { from: joint[f], to: joint[id], angle: known ? Math.round(clamp(T.wrapDeg(dir(id) - dir(f)), -60, 60)) : 0, shade: dark, may: i => lab[i] && Z[lab[i]] > Z[L[id]] });
  };
  for (const p of PARTS) if (masks[p.id] && !FRONT_OF[p.id] && p.id !== "jaw") pics[p.id] = picture(p.id);
  if (masks.jaw) pics.jaw = jawOf(P, lab, masks, joint, line);
  for (const [id, f] of Object.entries(FRONT_OF)) {
    // hardly anything of it can be seen: what is hidden looks like the near one
    if (masks[id]) pics[id] = picture(id, pics[f] && joint[f] && count[id] < 1.1 * (count[f] || 0) ? copyOf(id, f) : null);
    else if (given(id) && pics[f]) { const c = copyOf(id, f); if (c.some(v => v)) pics[id] = c; }   // can't be seen at all
  }
  const order = PARTS.filter(p => pics[p.id]).map(p => p.id);
  if (!pics.body) { pics.body = null; order.unshift("body"); warnings.push("没有给身体后半留像素：别的部件都挂在胯上"); }
  const { parts } = assemble(P, { order, pics, joint, root: "body", zOf: id => Z[L[id]], parentOf: (id, made) => parentsOf(id).find(p => p in made) || null });
  const rig = { version: 1, view: "right", height: H, parts, weaponZ: 8.5, grip: null, body: "beast" };
  for (const id of ["head", "fore_upper_front", "hind_upper_front"]) if (!pics[id]) warnings.push(`没有${PARTS[L[id] - 1].name}`);
  const unsure = checkCut(frame, lab, J);
  for (const u of unsure) warnings.push(u.text);
  return { rig, report: { match: restMatch(P, rig), warnings, unsure } };
}

/** for far legs: a colour of the picture about 0.72 times as bright and of the same tint, taken only from the parts of the coat (darker() of cut.js takes any: the pink of a tail for a white belly) */
function dimmed(P, coat) {
  const pal = new Set(), memo = new Map(), rgb = c => [(c >> 16) & 255, (c >> 8) & 255, c & 255], tint = ([r, g, b]) => { const m = (r + g + b) / 3 || 1; return [r / m, g / m, b / m]; };
  for (let i = 0; i < P.n; i++) if (P.op[i] && coat(i)) pal.add(P.key[i]);
  const list = [...pal].map(c => ({ c, q: rgb(c), t: tint(rgb(c)) }));
  return c => {
    if (memo.has(c)) return memo.get(c);
    const q = rgb(c), t = tint(q), light = (q[0] + q[1] + q[2]) / 3;
    let best = c, bd = Infinity;
    for (const o of list) { const d = Math.hypot(o.q[0] - 0.72 * q[0], 1.2 * (o.q[1] - 0.72 * q[1]), o.q[2] - 0.72 * q[2]) + 0.5 * light * Math.hypot(o.t[0] - t[0], o.t[1] - t[1], o.t[2] - t[2]); if (d < bd) { bd = d; best = o.c; } }
    memo.set(c, best);
    return best;
  };
}
/** pixels not more than d away from the outside of the figure */
function nearEdge(P, d) {
  const { w, h, n, op } = P, out = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (op[i]) { const x = i % w, y = (i / w) | 0; for (let b = -d; b <= d && !out[i]; b++) for (let a = -d; a <= d; a++) if (Math.abs(a) + Math.abs(b) <= d && (x + a < 0 || x + a >= w || y + b < 0 || y + b >= h || !op[i + b * w + a])) { out[i] = 1; break; } }
  return out;
}
/** the outline of an invented piece, but only where it lies at the edge of the figure: deep inside, under a head or a thigh, a dark line would show as soon as that moves by a pixel */
function inked(P, m, add, pic, line, rim) {
  const { w, h, n } = P, on = (x, y) => x >= 0 && y >= 0 && x < w && y < h && (m[y * w + x] || add[y * w + x]);
  if (line !== null) for (let i = 0; i < n; i++) if (add[i] && rim[i]) { const x = i % w, y = (i / w) | 0; if (!on(x - 1, y) || !on(x + 1, y) || !on(x, y - 1) || !on(x, y + 1)) pic[i] = line; }
  return pic;
}

/** the lower jaw, and above it, hidden as long as the mouth is shut, the inside of the mouth: the darkest red of the picture, or its darkest colour */
function jawOf(P, lab, masks, joint, line) {
  const { w, n } = P, m = masks.jaw, b = boxOf(P, m), a = joint.jaw, reach = b.x1 + 1 - a.x, add = new Uint8Array(n), px = [];
  for (let i = 0; i < n; i++) if (m[i]) px.push(i);
  // the upper edge of the jaw in every column
  const top = new Map();
  for (const i of px) { const x = i % w; if (!top.has(x)) top.set(x, (i / w) | 0); }
  for (let i = 0; i < n; i++) if (lab[i] === L.head) { const x = i % w, y = (i / w) | 0, t = top.get(x) ?? (x < b.x0 ? top.get(b.x0) : undefined), k = (x + 0.5 - a.x) / Math.max(1, reach); if (t !== undefined && y < t && k > -0.15 && (k < 0.72 ? t - y <= 1 + Math.max(0, k) * reach * 0.42 : y === t - 1)) add[i] = 1; }
  let best = P.line, bv = -Infinity;
  for (const k of new Set(P.key)) if (k) { const r = (k >> 16) & 255, g = (k >> 8) & 255, c = k & 255, v = (r > 1.6 * Math.max(g, c) && r > 60 && r < 190 ? 60 : 0) - (0.3 * r + 0.59 * g + 0.11 * c); if (v > bv) { bv = v; best = k; } }
  return pictureOf(P, m, add, { like: new Uint32Array(n).fill(best), line: null });
}
// ─── the four actions ──────────────────────────────────────────────────────────

const NOTHING = new Uint8ClampedArray(4), wrap = T.wrapDeg, dirOf = (a, b) => Math.atan2(b.y - a.y, b.x - a.x) / T.DEG;
/**
 * What the templates know about a rig, all of it measured on the standing figure (a horse is all legs, a boar none): where the joints are, how long the legs are from joint to ground, how deep the
 * trunk is, how far shoulders and hips are apart.
 */
function frameOf(rig) {
  const { byId, has } = T.chain(rig), rest = T.placements(rig, {}).map, box = T.boxOf([...rest.values()].filter(p => p.spr.w));
  if (!has("body") || !box) return null;
  const ground = box.y1 - 1, legs = [];
  for (const l of LEGS) {
    const low = has(l.lo) ? l.lo : has(l.up) ? l.up : null;
    if (!low) continue;
    const two = low === l.lo && has(l.up) && byId.get(l.lo).parent === l.up, part = byId.get(low), K = rest.get(low).P, A = rest.get(two ? l.up : low).P, sole = T.soleOf(part, 0), foot = { x: Math.floor(K.x) + sole.heel + 0.4 * (sole.toe - sole.heel), y: Math.floor(K.y) + sole.low };
    legs.push({ ...l, low, part, two, hang: byId.get(two ? l.up : low).parent, A, K, sole, foot, long: Math.max(3, ground - A.y), l1: far(A, K), l2: far(K, foot) });
  }
  const of = p => legs.filter(l => l.pair === p), c = rest.get("chest"), b = rest.get("body"), trunk = T.boxOf([b, c].filter(q => q && q.spr.w)) || box, D = trunk.y1 - trunk.y0;
  const sx = of("fore").length ? mean(of("fore").map(l => l.A.x)) : trunk.x1 - 0.25 * D, hx = of("hind").length ? mean(of("hind").map(l => l.A.x)) : trunk.x0 + 0.25 * D, long = legs.length ? mean(legs.map(l => l.long)) : D;
  // Looking for a pose turns sprites again and again: where only joints count no picture is needed, where one part counts only that one
  const thin = new Map(), only = ids => { const k = ids.join(); if (!thin.has(k)) thin.set(k, { ...rig, parts: rig.parts.map(p => (ids.includes(p.id) ? p : { ...p, w: 1, h: 1, rgba: NOTHING })) }); return thin.get(k); };
  return { only, bones: only([]), corners: new Map(), byId, has, rest, ground, legs, D, H: ground - box.y0 + 1, len: Math.max(4, sx - hx), long, size: ground - trunk.y0 + 1 };
}

/**
 * Puts a foot somewhere, the leg follows. dx: from where it stands at rest; up: above the ground; shin: turn of the lower half. A standing foot never slides: turned back (+) it rests on its toe,
 * forward (−) on its heel. flat: on the ground line, however high it is drawn; far: how many degrees the thigh may turn. The thigh stays at its joint: a leg that is too long for the place bends more than it was told to.
 */
function stand(B, pose, l, { dx = 0, up = 0, shin = 0, flat = true, far: wide = 75 }) {
  dx = Math.round(dx); up = Math.round(up);
  const was = l.foot.y, row = (flat ? B.ground : was) - up;
  const knee = turn => { const s = T.soleOf(l.part, turn); let x = l.K.x + dx; if (!up) x += turn > 0 ? l.sole.toe - s.toe : turn < 0 ? l.sole.heel - s.heel : 0; else { const a = T.ankleOf(l.part), [ax] = T.turn(a.x, a.y, turn); x += Math.round(a.x - ax); } return { x, y: l.K.y + row - was + l.sole.low - s.low }; };
  if (!l.two) { const k = knee(Math.round(shin)); return T.putPart(B.bones, pose, l.low, { ...k, angle: Math.round(shin) }); }
  const bare = { ...pose, rot: { ...pose.rot, [l.up]: 0 }, shift: { ...pose.shift, [l.up]: { x: 0, y: 0 } } }, hip = T.placements(B.bones, bare).map.get(l.up).P, bx = l.K.x - l.A.x, by = l.K.y - l.A.y, play = 1 + Math.round(0.05 * l.l1), swing = l.l1 < 0.3 * B.size ? 30 : wide;
  const thigh = turn => { const k = knee(turn), vx = k.x - hip.x, vy = k.y - hip.y, w = Math.hypot(vx, vy) > 0.35 * l.l1 ? clamp(wrap(Math.round(Math.atan2(vy, vx) / T.DEG - Math.atan2(by, bx) / T.DEG)), -swing, swing) : 0, [tx, ty] = T.turn(bx, by, w); return { k, w, x: Math.round(vx - tx), y: Math.round(vy - ty), long: Math.hypot(vx, vy) }; };
  // (a long paw that stands can't tip far, one in the air doesn't show its sole)
  const most = up ? 45 : l.sole.toe - l.sole.heel > 0.2 * l.long ? 14 : 180, told = Math.round(shin === "bend" ? 0 : shin);
  let turn = told, t = thigh(turn);
  if (t.long < l.l1 - play) { const full = bendFor(l, hip, { x: l.foot.x + dx, y: row }); for (const s of [0.35, 0.7, 1]) { turn = Math.round(told + clamp(s * wrap(full - told), -most, most)); t = thigh(turn); if (t.long >= l.l1 - play) break; } }
  const off = t.long < l.l1 ? play : 0.4 * l.l1;
  return T.putPart(B.bones, T.putPart(B.bones, pose, l.up, { x: hip.x + clamp(t.x, -off, off), y: hip.y + clamp(t.y, -off, off), angle: t.w }), l.lo, { ...t.k, angle: turn });
}
/** how far the lower half has to turn so that a leg with its top at `hip` bends instead of growing shorter: front knees go forward, hocks back */
function bendFor(l, hip, foot) {
  const d = clamp(far(hip, foot), Math.abs(l.l1 - l.l2) + 0.1, 1e9);
  if (!l.two || d >= l.l1 + l.l2) return 0;
  const a = Math.acos(clamp((d * d + l.l2 * l.l2 - l.l1 * l.l1) / (2 * d * l.l2), -1, 1)) / T.DEG, up = dirOf(foot, hip), knee = up + (l.pair === "fore" ? a : -a), was = dirOf(l.foot, l.K);
  return clamp(Math.round(wrap(knee - was)), -60, 60);
}

const still = () => ({ x: 0, y: 0, rot: {} });
/**
 * One frame. k: { x, y (down), pitch (the whole trunk around the hips, + = nose down), chest: { x, y, turn }, neck, head, jaw: turns in world terms (head: as it is drawn unless said), neckBy / headBy: { x, y },
 * tail, tip: turns, feet: { <leg>: { dx, up, shin, flat } } }. Feet nobody mentions stay where they stand.
 */
function posed(rig, B, k) {
  const { has } = B, rot = {}, pitch = k.pitch || 0, chest = pitch + (k.chest?.turn || 0), neck = k.neck ?? 0, set = (id, v) => { if (has(id) && Math.round(v)) rot[id] = Math.round(v); };
  set("body", pitch); set("chest", chest - pitch); set("neck", neck - chest); set("head", (k.head ?? 0) - (has("neck") ? neck : chest)); set("jaw", k.jaw || 0); set("tail", (k.tail || 0) - pitch); set("tail_tip", k.tip || 0);
  const shift = T.shifts({ chest: k.chest && { x: Math.round(k.chest.x || 0), y: Math.round(k.chest.y || 0) }, neck: k.neckBy && { x: Math.round(k.neckBy.x || 0), y: Math.round(k.neckBy.y || 0) }, head: k.headBy && { x: Math.round(k.headBy.x || 0), y: Math.round(k.headBy.y || 0) }, pack: k.packBy && { x: 0, y: Math.round(k.packBy.y || 0) } });
  let pose = { x: Math.round(k.x || 0), y: Math.round(k.y || 0), rot };
  if (shift) pose.shift = Object.fromEntries(Object.entries(shift).filter(([id]) => has(id)));
  for (const l of B.legs) {
    pose = stand(B, pose, l, { flat: false, ...(k.feet?.[l.id] || {}) });
  }
  if (lowOf(B, pose, ["tail", "tail_tip"]) > B.ground) pose = T.offGround(rig, pose, ["tail", "tail_tip"]);
  return tidyPose(T.notUnder(rig, pose));
}
/** no zeros in a pose */
function tidyPose({ shift, rot, ...p }) { const s = shift && T.shifts(shift); return { ...p, rot: Object.fromEntries(Object.entries(rot).filter(([, v]) => v)), ...(s ? { shift: s } : {}) }; }

/** frames of the attack in which the hind feet may be in the air as well (inAir) */
const JUMP = [5, 9];
const TEMPLATES = {
  /**
   * A walk: near hind, near front, far hind, far front, each a quarter of the time after the one before. A standing foot goes back by d every frame, so in a game that moves the animal on by d
   * a frame it stays where it is.
   */
  walk(rig, B) {
    const d = Math.max(1, Math.round(Math.min(0.125 * B.long, 0.17 * B.len))), lift = Math.max(1, Math.round(0.09 * B.long)), big = Math.max(1, Math.round(B.size / 55));
    const fore = [{ x: 2, shin: -10 }, { x: 1 }, { x: 0 }, { x: -1, shin: 5 }, { x: -2, shin: 22 }, { x: -1.6, up: 1, shin: 48 }, { x: 0.3, up: 1.4, shin: 40 }, { x: 1.9, up: 0.7, shin: 2 }];
    const hind = [{ x: 2, shin: -8 }, { x: 1 }, { x: 0 }, { x: -1, shin: 6 }, { x: -2, shin: 24 }, { x: -1.6, up: 0.9, shin: 36 }, { x: 0.2, up: 1.1, shin: 20 }, { x: 1.9, up: 0.6, shin: -6 }];
    const START = { hind_front: 0, fore_front: 2, hind_back: 4, fore_back: 6 }, at = (l, i) => l[((i % l.length) + l.length) % l.length];
    // the quarters sink when they take the weight and rise over the standing leg; the neck and the head come after
    const sink = [0, 1, 1, 0], hipsAt = i => big * at(sink, i), chestAt = i => big * at(sink, i - 2);
    // under its joint is where a foot works
    const home = Object.fromEntries(B.legs.map(l => [l.id, Math.round(l.A.x + (l.pair === "fore" ? 0.02 : -0.06) * l.long - l.foot.x)]));
    const frames = Array.from({ length: 8 }, (_, i) => posed(rig, B, {
      y: hipsAt(i), chest: { y: chestAt(i) - hipsAt(i) }, neckBy: { y: chestAt(i - 1) - chestAt(i) }, headBy: { y: chestAt(i - 2) - chestAt(i - 1), x: at([0, 0, 1, 0], i) * (B.size > 40 ? 1 : 0) },
      tail: 5 * Math.sin(Math.PI * (i - 1) / 4), tip: 9 * Math.sin(Math.PI * (i - 3) / 4),
      feet: Object.fromEntries(B.legs.map(l => { const f = at(l.pair === "fore" ? fore : hind, i - START[l.id]), dx = Math.round(f.x * d); return [l.id, { dx: home[l.id] + dx, up: Math.round((f.up || 0) * lift), shin: l.two ? f.shin || 0 : clamp(-Math.atan2(dx, l.long) / T.DEG, -28, 28), flat: true, far: 55 }]; }))
    }));
    return { fps: 10, loop: true, frames };
  },
  /** breathes: the chest rises, the neck and the head after it, the tail sways */
  idle(rig, B) {
    const a = B.size > 78 ? 2 : 1, chest = [0, 1, 1, 1, 1, 0, 0, 0], neck = [0, 0, 1, 1, 1, 1, 0, 0], head = [0, 0, 0, 1, 1, 1, 1, 0], sway = [0, 0, 5, 9, 9, 6, 2, 0], tip = [0, 0, 0, 8, 14, 12, 6, 2];
    return { fps: 6, loop: true, frames: chest.map((c, i) => (i ? posed(rig, B, { chest: { y: -a * c }, neckBy: { y: a * (c - neck[i]) }, headBy: { y: a * (neck[i] - head[i]) }, tail: sway[i], tip: tip[i] }) : still())) };
  },
  /**
   * Bites: sits back, shoots forward with the mouth open, the front feet in the air and the hind ones standing, shuts it (frame 7), shakes, hops back to its place. One with horns or tusks rams instead.
   */
  swing(rig, B) {
    const ram = B.has("horns") && B.has("head"), u = B.long / 36, X = Math.max(0.6 * B.long, 0.42 * B.len);
    const on = { dx: 1.4, shin: 0, flat: true, other: { dx: 1.12 } };
    const bite = [
      { },
      { x: -0.08, y: 1, pitch: -2, neck: -6, head: -3, tail: 6 },
      { x: -0.2, y: 3, pitch: -6, neck: -14, head: -6, tail: 12, tip: 6 },
      { x: -0.25, y: 4, pitch: -7, neck: -18, head: -4, tail: 14, tip: 10, jaw: 6 },
      { x: 0.3, pitch: -9, neck: -4, head: -6, tip: 14, jaw: 24, fore: { dx: 0.5, up: 9, shin: 30, other: { dx: 0.35, up: 7, shin: 42 } } },
      { x: 0.82, y: 1, pitch: -3, neck: 12, tail: -10, jaw: 30, fore: { dx: 1.35, up: 4, shin: -14, other: { dx: 1.05, up: 5, shin: 0 } } },
      { x: 1, y: 1.5, pitch: 1, neck: 20, head: 8, tail: -14, tip: -12, fore: on },
      { x: 1, y: 2, pitch: 1, neck: 16, head: -4, tail: -10, tip: -14, fore: on },
      { x: 0.85, y: 1.5, pitch: 0, neck: 8, head: 4, tail: -4, tip: -8, fore: on },
      { x: 0.35, y: 1, pitch: -3, tail: 2, fore: { dx: 0.5, up: 5, shin: 24, other: { dx: 0.3, up: 4, shin: 20 } } },
      { x: 0.06, y: 1, tail: 3, tip: 4 }
    ];
    // head down until the horns point forward, the near front foot scrapes the ground, then straight ahead and up with the head
    const bow = ram ? bowFor(B) : 0, scrape = { front: { dx: -0.12, up: 6, shin: 44 } }, rams = [
      { },
      { x: -0.08, y: 1, pitch: 1, neck: 0.4 * bow, head: 0.5 * bow, tail: 4 },
      { x: -0.18, y: 2, pitch: 3, neck: 0.7 * bow, head: bow, tail: 8, tip: 4, fore: scrape },
      { x: -0.22, y: 3, pitch: 3, neck: 0.75 * bow, head: bow, tail: 10, tip: 8, fore: { front: { dx: -0.34, up: 2, shin: 30 } } },
      { x: 0.35, y: 1, pitch: 1, neck: 0.75 * bow, head: bow, tail: 0, tip: 12, fore: { dx: 0.5, up: 6, shin: 26, other: { dx: 0.3, up: 5, shin: 38 } } },
      { x: 0.85, y: 2, pitch: 2, neck: 0.7 * bow, head: bow, tail: -8, fore: { dx: 1.1, up: 3, shin: -12, other: { dx: 0.9, up: 4, shin: 0 } } },
      { x: 1.04, y: 2, pitch: 2, neck: 0.5 * bow, head: 0.6 * bow, tail: -12, tip: -10, fore: on },
      { x: 1.02, y: 1, pitch: -5, neck: -10, head: -20, tail: -8, tip: -14, fore: on },
      { x: 0.85, y: 1, pitch: -3, neck: -4, head: -8, tail: -4, tip: -8, fore: on },
      { x: 0.35, y: 1, pitch: -3, neck: 4, head: 4, tail: 2, fore: { dx: 0.5, up: 5, shin: 24, other: { dx: 0.3, up: 4, shin: 20 } } },
      { x: 0.06, y: 1, tail: 3, tip: 4 }
    ];
    // how far the hips can go forward while the hind feet stand; one with short legs jumps after it, and back again
    const reach = l => Math.sqrt(Math.max(0, (1.03 * (l.l1 + (l.two ? l.l2 : 0)) + 1) ** 2 - (l.foot.y - l.A.y) ** 2)) - (l.A.x - l.foot.x), feet = (k, i) => Object.fromEntries(B.legs.map(l => {
      const { other, front, ...f } = (l.pair === "fore" && k.fore) || {}, v = { shin: "bend", ...f, ...(l.side === "back" ? other : front) }, x = B.ground - l.foot.y > 0.07 * l.long ? (k.x || 0) * X : Math.max(0, (k.x || 0) * X - reach(l));
      return [l.id, l.pair === "fore" ? { ...v, dx: (v.dx || 0) * X, up: (v.up || 0) * u } : { shin: "bend", dx: x, up: x >= 1 && JUMP.includes(i) ? Math.max(1, 3 * u) : 0 }];
    }));
    return { fps: 14, loop: false, frames: (ram ? rams : bite).map((k, i) => (i ? posed(rig, B, { ...k, x: (k.x || 0) * X, y: (k.y || 0) * u, feet: feet(k, i) }) : still())) };
  },
  /**
   * Struck, the front knees give way, the chest comes down, the hindquarters after it, then it lies stretched out with everything on the ground: chest, haunches, head, tail and all four legs.
   * A thick one on short legs staggers, goes down, rolls over and lies on its back (frames 5 …): the thud, a small hop, then still.
   */
  death(rig, B) {
    const L0 = lying(rig, B), u = B.long / 36;
    const K = [
      { x: -2, pitch: -4, neck: -10, head: -14, tail: -6 },
      { x: -3, fore: 0.2, hind: 0.06, neck: -4, head: -6, tail: 4, tip: -8 },
      { x: -2, fore: 0.6, hind: 0.2, neck: 10, head: 4, tail: 12, tip: 4 },
      { x: 0, fore: 1, hind: 0.5, neck: 0.4, head: 0.4, legs: { fore: 0.6 }, tail: 18, tip: 10 },
      { x: 2, fore: 1, hind: 0.92, neck: 0.75, head: 0.7, legs: { fore: 0.9, hind: 0.55 }, tail: 16, tip: 20 },
      { x: 2, lie: 0.9 },
      { x: 2, lie: 0.97 },
      { x: 2, lie: 1 },
      { x: 2, lie: 1 }
    ];
    if (bulky(rig, B, () => L0.frame(K.at(-1), u))) {
      const R0 = rolled(rig, B), hop = Math.max(1, Math.round(0.07 * B.D)), jump = Math.max(1, Math.round(0.03 * B.D));
      return { fps: 10, loop: false, frames: [
        L0.frame({ x: -2, pitch: -5, neck: -10, head: -14, tail: -6 }, u),
        L0.frame({ x: -4, fore: 0.1, hind: 0.6, pitch: -3, neck: -4, head: -6, tail: 4, tip: -8 }, u),
        L0.frame({ x: -2, fore: 0.9, hind: 0.4, pitch: 3, neck: 12, head: 6, tail: 12, tip: 4 }, u),
        L0.frame({ x: 0, fore: 1, hind: 1, neck: 0.5, head: 0.4, legs: { fore: 0.9, hind: 0.9 }, tail: 18, tip: 10 }, u),
        R0.frame({ up: hop, s: 0.66, head: 10 }),
        R0.frame({ s: 1.06, flat: 1.45 * SAG, head: 16, jaw: 10 }),
        R0.frame({ up: jump, s: 0.94, flat: 0.6 * SAG, head: 4, jaw: 6 }),
        R0.frame({ flat: SAG, jaw: 4 }),
        R0.frame({ flat: SAG, jaw: 4 })
      ] };
    }
    return { fps: 10, loop: false, frames: K.map(k => L0.frame(k, u)) };
  }
};

/** how far the head goes down until the horns point forward (and a little up) */
function bowFor(B) {
  const h = B.rest.get("head"), k = B.rest.get("horns"), a = dirOf(h.P, { x: k.x + k.spr.w / 2, y: k.y + k.spr.h / 2 });
  return clamp(-22 - a, 14, B.has("neck") ? 55 : 32);
}

/** the lowest row of some parts in a pose, −Infinity = none of them is there */
const lowOf = (B, pose, ids) => { const m = T.placements(B.only(ids), pose).map; return Math.max(...ids.map(id => m.get(id)).filter(p => p && p.spr.w).map(p => p.y + p.spr.h - 1)); };
/** the same to a pixel or so, from the corners of the parts alone: for trying out many angles */
function aboutLow(B, pose, ids) {
  const m = T.placements(B.bones, pose).map;
  let low = -Infinity;
  for (const id of ids) {
    const q = m.get(id), p = B.byId.get(id);
    if (!q || !p) continue;
    if (!B.corners.has(id)) { const l = []; for (let y = 0; y < p.h; y++) { let a = -1, b = -1; for (let x = 0; x < p.w; x++) if (p.rgba[(y * p.w + x) * 4 + 3] >= 128) { if (a < 0) a = x; b = x; } if (a >= 0) l.push([a, y], [b + 1, y], [a, y + 1], [b + 1, y + 1]); } B.corners.set(id, hullOf(l)); }
    const v = T.pivotOf(p);
    for (const [x, y] of B.corners.get(id)) low = Math.max(low, q.P.y + T.turn(x - v.x, y - v.y, q.angle)[1] - 1);
  }
  return Math.round(low);
}

/**
 * The figure lying on the ground, measured once for all frames: how far hips and shoulders come down, where every leg points, how far the neck goes down until the head lies there, the tail.
 * → { drop: { fore, hind }, frame(k, u) } (k as in the death template)
 */
function lying(rig, B) {
  const { ground, has, legs } = B, at = (pose, id) => T.placements(B.bones, pose).map.get(id), shown = (pose, id) => T.placements(B.only([id]), pose).map.get(id);
  // the trunk: as high as it has to be, tipped so that breast and hindquarters both come down
  const b = B.rest.get("body"), c = B.rest.get("chest"), floorOf = (p, from, to) => { let low = -Infinity; if (p && p.spr.w) for (let x = Math.max(0, Math.floor(from - p.x)); x < Math.min(p.spr.w, to - p.x); x++) for (let y = p.spr.h - 1; y >= 0; y--) if (p.spr.rgba[(y * p.spr.w + x) * 4 + 3] >= 128) { low = Math.max(low, p.y + y); break; } return low; };
  const front = Math.max(floorOf(c, -1e9, 1e9), floorOf(b, b.P.x + 0.5 * B.len, 1e9)), rear = floorOf(b, -1e9, b.P.x + 0.25 * B.len), pitch = Number.isFinite(front - rear) ? clamp(-Math.atan2(front - rear, B.len) / T.DEG, -8, 8) : 0;
  const flat = { ...still(), rot: Math.round(pitch) ? { body: Math.round(pitch) } : {} }, low = lowOf(B, flat, ["body", "chest"]), y = Math.max(0, Number.isFinite(low) ? ground - low : 0), tan = Math.tan(pitch * T.DEG), drop = { hind: y, fore: Math.max(0, y + B.len * tan) };
  /** moves a part up or down until its lowest pixel is `above` the ground line, not more than `most` */
  const onto = (pose, id, above, up, down) => { const p = shown(pose, id); if (!p || !p.spr.w) return pose; const by = clamp(ground - above - (p.y + p.spr.h - 1), -up, down); return by ? T.putPart(B.bones, pose, id, { x: p.P.x, y: p.P.y + by, angle: p.angle }) : pose; };
  const trunkAt = (x, k) => {
    const hind = k.hind * drop.hind, fore = k.fore * drop.fore, want = Math.atan2(fore - hind, B.len) / T.DEG, p = clamp(want, -24, 24) + (k.pitch || 0);
    return { x: Math.round(x), y: Math.round(hind), rot: Math.round(p) ? { body: Math.round(p) } : {}, ...(T.shifts({ chest: { y: Math.round(clamp(fore - hind - B.len * Math.tan(p * T.DEG), 0, 0.15 * B.D)) } }) && has("chest") ? { shift: { chest: { x: 0, y: Math.round(clamp(fore - hind - B.len * Math.tan(p * T.DEG), 0, 0.15 * B.D)) } } } : {}) };
  };
  const bed = trunkAt(0, { hind: 1, fore: 1 }), world = (pose, id, angle) => { const p = at(pose, id); if (!p) return pose; const parent = p.part.parent ? at(pose, p.part.parent).angle : 0; return { ...pose, rot: { ...pose.rot, [id]: Math.round(wrap(angle - parent)) } }; };
  // the front legs forward, the hind legs back, as steep as it takes from the shoulder down to the ground (a lower half that is nothing but a long paw lies there already)
  const turns = Object.fromEntries(legs.map(l => {
    const A = at(bed, l.two ? l.up : l.low).P, thick = Math.min(l.part.w, l.part.h) / 2, down = clamp(Math.asin(clamp((ground - thick - A.y) / Math.max(1, l.two ? l.l1 : far(l.A, l.foot)), 0, 1)) / T.DEG, 0, 68), fore = l.pair === "fore", flatDir = fore ? 2 : 178, upDir = fore ? down : 180 - down;
    return [l.id, l.two ? [clamp(wrap(upDir - dirOf(l.A, l.K)), -125, 125), l.part.w > 1.5 * l.part.h ? 0 : clamp(wrap(flatDir - dirOf(l.K, l.foot)), -125, 125)] : [clamp(wrap(upDir - dirOf(l.A, l.foot)), -100, 100), 0]];
  }));
  const legAt = (from, l, t) => {
    const [a, c2] = turns[l.id], above = l.side === "back" ? Math.max(1, Math.round(0.06 * B.D)) : 0, top = l.two ? l.up : l.low, spread = s => { const p = world(from, top, a * s); return l.two ? world(p, l.lo, c2 * s) : p; };
    // (as little as that takes it lies further down already, or its upper end would come out of the back)
    let pose = spread(t), over = 0;
    for (; ; t = Math.min(1, t + 0.1)) { pose = spread(t); over = Math.max(0, aboutLow(B, pose, [top]) - ground + above, aboutLow(B, pose, [l.low]) - ground + above - 0.1 * l.l2); if (over <= 0.08 * B.D || t >= 1) break; }
    over = Math.max(0, lowOf(B, pose, [top]) - ground + above);
    if (over) pose = onto(pose, top, above, B.D, 0);
    // (the lower half lies down by itself, but stays with the upper one)
    const thick = Math.max(1, Math.min(0.35 * Math.min(l.part.w, l.part.h), 1 + 0.02 * B.size));
    if (l.two) pose = onto(pose, l.lo, above, thick, t > 0.95 ? thick : 0);
    over = lowOf(B, pose, [l.low]) - ground + above;
    return over > 0 ? onto(pose, top, Math.max(0, ground - lowOf(B, pose, [top]) + over), B.D, 0) : pose;
  };
  // the head: the neck goes down until it lies there, the muzzle level
  const h = B.rest.get("head"), parts = ["head", "jaw", "horns"].filter(has), hp = h && h.spr.w ? h.P : null, nose = hp && { x: h.x + h.spr.w, y: h.y + 0.62 * h.spr.h }, level = hp ? clamp(6 - dirOf(hp, nose), -45, 60) : 0;
  let neck = 0, head = 0, sunk = 0;
  if (hp) {
    const tip = has("neck"), withHead = (n, v) => { let p = bed; if (tip) p = world(p, "neck", n); return world(p, "head", v); };
    for (let t = 0; t <= (tip ? 40 + 80 * clamp((far(B.rest.get("neck").P, hp) / B.D - 0.3) / 0.6, 0, 1) : 26); t += 4) { const p = withHead(t, tip ? level * Math.min(1, t / 24) : Math.max(t, 0)), l = aboutLow(B, p, [...parts, "neck"]); if (l > ground) break; neck = t; head = tip ? level * Math.min(1, t / 24) : t; sunk = ground - aboutLow(B, p, parts); if (sunk <= 0) break; }
    sunk = clamp(sunk, 0, 0.4 * B.D);
  }
  // the tail falls, its end lies flat
  const tail = { a: 0, b: 0 };
  if (has("tail")) {
    const p = B.rest.get("tail"), e = B.has("tail_tip") ? B.rest.get("tail_tip").P : farEnd(p), from = (dirOf(p.P, e) + 360) % 360;
    const t = B.rest.get("tail_tip"), tip = t && (dirOf(t.P, farEnd(t)) + 360) % 360;
    for (let d = 178; d >= 116; d -= 4) { tail.a = d - from; if (t) tail.b = 178 - 0.4 * (178 - d) - tip; let q = world(bed, "tail", tail.a); if (t) q = world(q, "tail_tip", tail.b); if (aboutLow(B, q, ["tail", "tail_tip"]) >= ground - 1) break; }
    if (from > 330 || from < 60) tail.a = 0;
  }
  return {
    drop,
    frame(k, u) {
      const t = k.lie || 0, part = v => (v === undefined ? 0 : Math.abs(v) <= 1 ? null : v), share = (v, full) => (t ? full * t : part(v) === null ? full * v : part(v));
      let pose = trunkAt(k.x * u, { fore: t ? 1 : k.fore || 0, hind: t ? 1 : k.hind || 0, pitch: k.pitch });
      if (has("neck")) pose = world(pose, "neck", share(k.neck, neck));
      if (hp) { pose = world(pose, "head", share(k.head, head)); if (t && sunk) pose = onto(pose, "head", Math.max(0, ground - lowOf(B, pose, ["head"]) - sunk * t), 0, sunk); }
      if (hp) { const under = lowOf(B, pose, parts) - ground; if (under > 0) { const q = at(pose, "head"); pose = T.putPart(B.bones, pose, "head", { x: q.P.x, y: q.P.y - under, angle: q.angle }); } }
      if (has("tail")) pose = world(pose, "tail", t ? tail.a * t : k.tail || 0);
      if (has("tail_tip")) pose = world(pose, "tail_tip", t ? tail.b * t : (k.tail || 0) + (k.tip || 0));
      for (const id of ["tail", "tail_tip"]) if (lowOf(B, pose, [id]) > ground) pose = onto(pose, id, 0, B.D, 0);
      for (const l of legs) {
        const s = t || k.legs?.[l.pair];
        if (s) pose = legAt(pose, l, s);
        else {
          const top = l.two ? l.up : l.low, A = at({ ...pose, shift: { ...pose.shift, [top]: { x: 0, y: 0 } } }, top).P, q = stand(B, pose, l, { shin: l.two ? bendFor(l, A, l.foot) : 0, flat: false });
          pose = A.y - at(q, top).P.y > 0.1 * B.D + 1 ? legAt(pose, l, 0.3) : q;   // (folded as far as it goes: it slips away)
        }
      }
      return tidyPose(T.notUnder(rig, pose));
    }
  };
}
/**
 * Is it so thick, on such short legs, that it is hardly lower when they give way? Two numbers together: how deep the trunk is against the whole figure, head and all (that high it still is when it lies),
 * and how much of the room between its back and the ground the trunk fills. Together: horse 0.8, wolf 0.9, cat 1, sheep 1.2, bear 1.3, pig and boar 1.4.
 * And if not (a hump, a big mane): lying(), the pose on its belly, is still nearly as high.
 */
function bulky(rig, B, lying) {
  const l = ["body", "chest"].map(id => B.rest.get(id)).filter(p => p && p.spr.w), q = T.boxOf(l), on = new Set();
  if (!q || !B.legs.length) return false;
  for (const p of l) for (let i = 0; i < p.spr.w * p.spr.h; i++) if (p.spr.rgba[i * 4 + 3] >= 128) on.add((p.y + ((i / p.spr.w) | 0)) * 4096 + p.x + i % p.spr.w);
  const deep = q.y1 - q.y0, under = B.ground + 1;
  return deep / B.H + on.size / ((q.x1 - q.x0) * (under - q.y0)) > 1.1 || under - T.boxOf(T.placements(rig, lying()).list).y0 > 0.72 * B.H;
}
/** how much of its depth a trunk loses that lies on its back */
const SAG = 0.18;
/**
 * Thick animals on short legs: giving way hardly changes them. They roll over instead and lie on their back, the legs up. The trunk is turned by 180° and sags, neck, head and tail stay on their own side
 * and lie on the ground, the legs come out of what is the upper side now. → { frame(k) }, k: { x, up (above the ground), s: how far the legs are up (0 = as they stand, 1 = dead), flat: how much of its
 * depth the trunk loses, head: turn (+ = nose up), jaw }
 */
function rolled(rig, B) {
  const { ground, has, legs, rest } = B, b = rest.get("body"), halves = ["body", "chest"].filter(has), box = T.boxOf(halves.map(id => rest.get(id)).filter(q => q.spr.w)) || T.boxOf([b]), tops = ["head", "jaw", "horns"].filter(has);
  // (what hangs on the trunk is where the sagging trunk takes it, so that has to be there with all its pixels)
  const frame = B.only(halves), at = (pose, id) => T.placements(frame, pose).map.get(id), put = (pose, id, p, angle) => T.putPart(frame, pose, id, { x: p.x, y: p.y, angle: Math.round(angle) });
  const placed = (pose, ids) => { const m = T.placements(B.only([...halves, ...ids]), pose).map; return ids.map(id => m.get(id)).filter(q => q && q.spr.w); }, low = (pose, ids) => Math.max(...placed(pose, ids).map(q => q.y + q.spr.h - 1));
  // Tipped a little where that brings much more of the back down (the line of the back, turned over: how many columns of it are near the ground)
  const back = new Map();
  for (const id of halves) { const q = rest.get(id); for (let x = 0; x < q.spr.w; x++) for (let y = 0; y < q.spr.h; y++) if (q.spr.rgba[(y * q.spr.w + x) * 4 + 3] >= 128) { back.set(q.x + x, Math.min(back.get(q.x + x) ?? Infinity, q.y + y)); break; } }
  const rests = p => { const l = [...back].map(([x, y]) => T.turn(x, y, 180 + p)[1]), most = Math.max(...l); return l.filter(y => y > most - 0.1 * B.D - 1).length / l.length; };
  let tip = 0;
  for (const p of [-3, 3, -6, 6, -9, 9]) if (rests(p) > rests(tip) + 0.08) tip = p;
  const trunkAt = ({ x, up, flat }) => {
    const size = Object.fromEntries(halves.map(id => [id, { h: -Math.round(flat * B.byId.get(id).h) }]).filter(([, v]) => v.h)), pose = { x: 0, y: 0, rot: { body: 180 + tip }, ...(Object.keys(size).length ? { size } : {}) }, q = T.boxOf(placed(pose, halves));
    if (!q) return { ...pose, x: Math.round(x), y: 0 };
    return { ...pose, x: Math.round((box.x0 + box.x1 - q.x0 - q.x1) / 2 + x), y: ground - low(pose, halves) - up };
  };
  /** the first and the last column of the trunk around a row */
  const ends = (list, y) => { for (let r = 1; r < 400; r += 2) { let a = Infinity, z = -Infinity; for (const q of list) for (let j = Math.max(0, Math.floor(y) - r - q.y); j <= Math.min(q.spr.h - 1, Math.floor(y) + r - q.y); j++) for (let i = 0; i < q.spr.w; i++) if (q.spr.rgba[(j * q.spr.w + i) * 4 + 3] >= 128) { a = Math.min(a, q.x + i); z = Math.max(z, q.x + i + 1); } if (z > a) return [a, z]; } return [box.x0, box.x1]; }, whole = halves.map(id => rest.get(id)).filter(q => q.spr.w);
  // (a stub that hardly looks out from under the belly comes out further: most of a leg is hidden in the body)
  const out = l => { const a = box.y1 - l.A.y; return clamp(Math.max(0.32 * B.D, 3) - far(l.A, l.foot) + a, 0, 0.75 * a); };
  return {
    frame({ x = 0, up = 0, s = 1, flat = 0, head = 0, jaw = 0 }) {
      let pose = trunkAt({ x, up, flat });
      const there = placed(pose, halves), now = T.boxOf(there) || box, to = p => ({ x: Math.round(p.x + x - 0.5) + 0.5, y: Math.round(now.y1 - (p.y - box.y0) * (now.y1 - now.y0) / (box.y1 - box.y0) - 0.5) + 0.5 });
      // turned over, its two ends have changed places: tail and neck go as deep into the end that is there now as they went into their own
      const behind = p => { const q = to(p); return { x: Math.round(ends(there, q.y)[0] + clamp(p.x - ends(whole, p.y)[0], 2.5, 0.25 * B.D + 2.5) - 0.5) + 0.5, y: q.y }; }, before = p => { const q = to(p); return { x: Math.round(clamp(ends(there, q.y)[1] - ends(whole, p.y)[1] + p.x, q.x - 0.12 * B.D, q.x + 0.12 * B.D) - 0.5) + 0.5, y: q.y }; };
      const onto = (id, ids, most) => { const l = low(pose, ids), q = at(pose, id); if (!Number.isFinite(l)) return; const d = clamp(ground - l, -B.D, most); if (d) pose = put(pose, id, { x: q.P.x, y: q.P.y + d }, q.angle); };
      if (has("pack")) onto("pack", ["pack"], 0);   // (pressed in: the back lies on the ground, not on the saddle)
      if (has("neck")) {
        const n = rest.get("neck"), h = rest.get("head"), p = before(n.P);
        for (let t = clamp(-2 * (h ? dirOf(n.P, h.P) : 0), -20, 80); ; t -= 6) { pose = put(pose, "neck", p, t); if (t <= 0 || (low(pose, ["neck"]) <= ground && (!h || low(put(pose, "head", at(pose, "head").P, 0), tops) <= ground + 0.12 * B.D))) break; }
      }
      if (has("head")) { pose = put(pose, "head", has("neck") ? at(pose, "head").P : before(rest.get("head").P), -head); if (jaw && has("jaw")) pose.rot.jaw = jaw; onto("head", tops, 0.3 * B.D); }
      if (has("tail")) {
        // (from where it grows down to the ground. Its joint may be deep inside the body: what has to touch the body is the first pixel of it)
        const t = rest.get("tail"), k = has("tail_tip") && rest.get("tail_tip"), ids = ["tail", "tail_tip"].filter(has), from = dirOf(t.P, k ? k.P : farEnd(t)), tip = k && dirOf(k.P, farEnd(k)), first = nearEnd(t), goal = behind(first), then = k && nearEnd(k), joint = (q, pixel, to, a) => { const [x, y] = T.turn(pixel.x - q.P.x, pixel.y - q.P.y, a); return { x: Math.round(to.x - x - 0.5) + 0.5, y: Math.round(to.y - y - 0.5) + 0.5 }; };
        for (let d = 178; d >= 110; d -= 4) { const a = Math.round(wrap(d - from)); pose = put(pose, "tail", joint(t, first, goal, a), a); if (k) { const z = Math.round(wrap(178 - 0.4 * (178 - d) - tip)), [q] = placed(pose, ["tail"]); pose = put(pose, "tail_tip", q ? joint(k, then, farEnd(q), z) : at(pose, "tail_tip").P, z); } if (low(pose, ids) >= ground - 1) break; }
        for (const id of ids) onto(id, [id], 0);
      }
      // the legs: the front ones swing forward and up, the hind ones back and up
      for (const l of legs) {
        const fore = l.pair === "fore", lean = l.side === "front" ? 24 : 8, from = dirOf(l.A, l.two ? l.K : l.foot), way = fore ? -((from + 90 - lean + 360) % 360) : (270 - lean - from + 360) % 360, A = to(l.A);
        pose = put(pose, l.two ? l.up : l.low, { x: A.x, y: A.y - Math.round(out(l) * Math.min(1, s)) }, way * s);
        if (l.two) pose = put(pose, l.lo, at(pose, l.lo).P, way * s + (fore ? 22 : -22));
      }
      // (nothing below the ground, and not all of it in the air either)
      const l = Math.max(...T.placements(rig, pose).list.map(q => q.y + q.spr.h - 1));
      return tidyPose(l === ground ? pose : { ...pose, y: pose.y + ground - l });
    }
  };
}

/** the pixel of a placed part that is next to its joint */
function nearEnd(p) { let best = p.P, bv = Infinity; for (let i = 0; i < p.spr.w * p.spr.h; i++) if (p.spr.rgba[i * 4 + 3] >= 128) { const q = { x: p.x + i % p.spr.w + 0.5, y: p.y + ((i / p.spr.w) | 0) + 0.5 }, d = far(q, p.P); if (d < bv) { bv = d; best = q; } } return best; }
/** the pixel of a placed part that is furthest from its joint */
function farEnd(p) { let best = p.P, bv = -1; for (let i = 0; i < p.spr.w * p.spr.h; i++) if (p.spr.rgba[i * 4 + 3] >= 128) { const q = { x: p.x + i % p.spr.w + 0.5, y: p.y + ((i / p.spr.w) | 0) + 0.5 }, d = far(q, p.P); if (d > bv) { bv = d; best = q; } } return best; }

function animationFor(rig, id) {
  if (!Object.hasOwn(TEMPLATES, id)) return null;
  const B = frameOf(rig);
  return B ? { id, ...TEMPLATES[id](rig, B) } : { id, fps: 8, loop: id === "walk" || id === "idle", frames: [still()] };
}
// ─── is it one at all ──────────────────────────────────────────────────────────

/**
 * The outline measured: { from, to: where the feet are, hole: the widest gap between them, under: the row of the belly above it, bump: how far something stands up from the back behind the shoulders, measured in depths of the trunk, v: numbers for `LIKE` }. The measure is the height H or the distance span
 * from the first to the last foot, so that size doesn't matter.
 */
export function outlineOf(P) {
  const { w, op, x0, x1, y0, y1, H } = P, W = x1 - x0 + 1, top = [], low = [], full = [], mid0 = l => l.slice().sort((a, b) => a - b)[l.length >> 1];
  for (let x = x0; x <= x1; x++) { let a = -1, b = -1, c = 0; for (let y = y0; y <= y1; y++) if (op[y * w + x]) { if (a < 0) a = y; b = y; c++; } top.push(a < 0 ? y1 : a); low.push(b < 0 ? y0 : b); full.push(c); }
  // feet: columns that go down to the ground and are more than a thread
  const near = Math.max(1, Math.round(0.07 * H)), feet = [];
  for (let k = 0; k < W; k++) if (low[k] >= y1 - near && full[k] > 0.12 * H) feet.push(k);
  const a = feet[0] ?? 0, b = feet.at(-1) ?? 0, span = b - a + 1;
  let gap = 0, at = 0;
  for (let k = 1; k < feet.length; k++) if (feet[k] - feet[k - 1] - 1 > gap) { gap = feet[k] - feet[k - 1] - 1; at = (feet[k] + feet[k - 1]) / 2; }
  // over the gap: how high the back is, how high the belly, how much of what is between them is filled
  const over = [];
  for (let k = Math.round(at - gap / 2 + 1); k < at + gap / 2; k++) over.push(k);
  const any = over.length > 0, backs = over.map(k => y1 + 1 - top[k]), back = any ? mid0(backs) : H, belly = any ? mid0(over.map(k => y1 - low[k])) : 0, thick = any ? mid0(over.map(k => full[k])) : 0;
  let high = 0, all = 0, right = 0;
  for (let k = 0; k < W; k++) { all += full[k]; if (k >= a + 0.1 * span && k < a + 0.75 * span) high = Math.max(high, y1 + 1 - top[k]); if (k >= Math.round(a + 0.6 * span)) right += full[k]; }
  // the legs cut across: how many, how thick
  const runs = [], wide = [], legs = any ? belly : 0.2 * H;
  for (let t = 0.25; t <= 0.75; t += 0.1) { let n = 0, r = 0; const y = Math.round(y1 - t * legs); for (let x = x0 + a - 1; x <= x0 + b + 2; x++) { if (x >= 0 && x < w && op[y * w + x]) r++; else { if (r) { n++; wide.push(r); } r = 0; } } runs.push(n); }
  const leg = wide.length ? mid0(wide) : 0, v = [
    Math.min(3, W / H) / 3, span / H, gap / span, gap / H, belly / H, back / H, any ? Math.max(...backs) / Math.max(1, back) : 2, any ? thick / span : 2, any ? thick / Math.max(1, back - belly) : 0,
    a / W, (W - 1 - b) / W, feet.length / span, high / H, all / (W * H), right / all, mid0(runs) / 3, leg ? leg / span : 1, leg ? leg / H : 1
  ].map(q => Math.min(2, q));
  v[15] /= 2;
  // the outline itself: the top and the underside in eight columns, how much of eight rows is filled
  for (let k = 0; k < 8; k++) { const i = Math.round(k * W / 8), j = Math.max(i + 1, Math.round((k + 1) * W / 8)), m = l => l.slice(i, j).reduce((s, q) => s + q, 0) / (j - i); v.push((y1 + 1 - m(top)) / H, (y1 - m(low)) / H); }
  for (let k = 0; k < 8; k++) { const i = y0 + Math.round(k * H / 8), j = Math.max(i + 1, y0 + Math.round((k + 1) * H / 8)); let s = 0; for (let q = i * w; q < Math.min(P.h, j) * w; q++) s += op[q]; v.push(s / (j - i) / W); }
  const under = gap > 1 ? y1 - belly : y1 - Math.max(2, Math.round(0.13 * H)), line = top.slice(Math.round(a + 0.02 * span), Math.max(Math.round(a + 0.02 * span) + 1, Math.ceil(a + 0.68 * span))).map(y => y1 + 1 - y).sort((p, q) => p - q), usual = line[Math.floor(0.3 * (line.length - 1))];
  return { from: x0 + a, to: x0 + b, hole: [x0 + at - gap / 2, x0 + at + gap / 2], under, bump: (line[Math.floor(0.97 * (line.length - 1))] - usual) / Math.max(2, usual - (y1 - under)), wide: W / H, span: span / H, thick: any ? thick / span : 9, v };
}

/** Twelve sums of those numbers and one sum of them, in hundredths: animal or one of the other kinds (people, slimes, spiders, birds and bats, snakes). Fitted on made-up figures of all of them: tools/seer/kinds/beast-outline.mjs */
const LIKE = [
  82, 4, -19, 36, -25, 14, 30, 39, -28, 97, 50, 7, -21, -48, 14, -88, 44, 59, -17, -15, 3, 23, -18, 57, -49, 110, -50, 55, -20, 73, -4, 11, 48, 6, 33, 30, -11, -24, -52, -95, -150, -114, 15,
  25, 36, 45, -33, 61, 82, -3, 5, -3, 46, -4, 60, -104, 34, -18, -29, 7, 50, 43, 29, -1, 39, 12, -33, 27, 30, 29, -6, 21, -20, 77, 43, -40, 39, -71, -23, 42, 97, 74, -20, -105, 244, -16, -13,
  33, -13, 21, 41, -55, 22, -42, 4, -92, 19, -77, 142, -3, -5, 37, -15, 53, 1, 2, 21, -10, -4, 48, 0, -16, 22, 24, -27, 38, -80, -27, 39, -74, -30, -4, -3, 3, -26, 96, 182, -210, 3, 101, 113,
  -62, -7, -61, -78, 2, -75, 9, -59, 74, -17, 75, -39, 71, 64, 30, 136, 3, 72, -26, -27, -59, -6, -28, -89, 1, 36, -29, 140, -54, 94, 81, 12, -6, -17, -36, -38, -91, 56, 123, -238, -6, 37,
  35, -10, 68, 2, -50, 60, -15, -41, -86, 37, -33, 122, -8, 7, 61, -29, -49, -36, -86, -3, 16, 2, 81, 18, -33, 41, -1, 29, 117, -68, 10, 20, -35, 36, 1, -54, -83, -85, 62, 80, -166, 15, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, -29, -17, 6, -68, 103, -30, 26, -26, -23, 30, -132, -78, 86, 27,
  -136, 26, -14, 56, 73, 28, 134, 12, 69, -45, -11, 27, 1, 66, -61, -146, -118, -76, -18, -137, 9, -11, -12, 4, 69, 120, 155, -107, 24, -41, -70, -36, 36, 53, -36, 18, 81, -30, 71, 28, -122,
  108, 3, -50, 21, -29, -218, 5, 4, 70, 109, 78, 19, -19, 31, 13, 142, -41, 34, -108, -94, 36, -46, -3, -4, 52, 59, 69, 102, 57, -358, 18, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, -104, -140, -5, -108, -128, -56, 6, 60, 64, 71, -26, 142, 125, 7, 83, -158, 75, 2, -72, 16, 3, -106, 10, 9,
  -19, -43, 61, -104, 61, -125, -55, -85, 109, 125, 78, 35, -1, -33, -97, -75, 191, -7, 47, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 27, 23, 39, -8, 78, 67, -13, 19, -47, 41, -18, 30, -95, 17, -36, -6, 16, 54, 57, 40, 17, 39, 37, -39, 47, 45, 19, -20, -10, -51, 85, 36, -11, 23, -54, 7, 39,
  88, 74, -16, -88, 246, -5, -272, 134, -221, -328, -208, 0, -429, -387, 0, -369, 0, 145, 11
];
export function likeness(v, n = LIKE) {
  const F = v.length, M = (n.length - 1) / (F + 2);
  let o = n[n.length - 1];
  for (let j = 0; j < M; j++) { let s = n[j * (F + 1) + F]; for (let i = 0; i < F; i++) s += n[j * (F + 1) + i] * v[i]; s /= 100; o += (s > 0 ? s : 0.05 * s) * n[(F + 1) * M + j]; }
  return 1 / (1 + Math.exp(-o / 100));
}
/** A trunk lying on legs that stand far apart: much wider than anybody who stands upright, his cape and his sword included. Nothing stands up from the back, or it is a rider */
function looksLike(P) {
  const o = outlineOf(P), part = (v, a, b) => clamp((v - a) / (b - a), 0, 1);
  return { score: Math.min(part(o.wide, 0.8, 1.05), part(o.span, 0.4, 0.55), part(-o.thick, -1.25, -0.95), part(-o.bump, -0.47, -0.28), likeness(o.v)), why: "身子是横着的，底下前后都有腿" };
}

export const beast = kind({
  certain: 0.6,   // (of 800 made-up flyers and 800 snakes one each gets that, of 800 people and 800 slimes nobody)
  id: "beast", name: "四条腿", about: "狼、狗、马、野猪、熊、猫、蜥蜴这类四条腿走路的", pieces: "身体（前后两半）、脖子、头、下巴、角、尾巴、四条腿、背上的东西",
  root: "body", parts: PARTS, joints: JOINTS, hands: false, first: "head",
  stays: { text: "只转身体，后腿不跟着转", title: "勾着：后腿站着不动，前身抬起来、压下去；不勾：连后腿一起整个转", parts: rig => rig.parts.filter(q => q.parent === "body" && /^hind_/.test(q.id)).map(q => q.id) },
  templates: [["walk", "走"], ["idle", "待机（喘气）"], ["swing", "扑咬（有角的用角顶）"], ["death", "倒地"]],
  fields: { body: ["size"], chest: ["size"] },
  version: 2, templateVersion: 1, net, ready,
  note: () => (blind ? "认部件用的数据（beast-weights.js）没加载上或者坏了，这次只按外形分，远近两条腿容易分错，请自己检查一遍" : null),
  cutVersion: () => (blind ? 1 : 2),
  guessJoints, guessLabels, rigFromLabels, checkCut, animationFor, looksLike,
  // (short legs: it jumps)
  inAir: (id, i) => id === "swing" && JUMP.includes(i)
});
