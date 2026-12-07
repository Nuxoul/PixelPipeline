/**
 * Trains the net of shared/seer.js for one kind of body: goes on from tools/seer/base-weights.js (which has only seen made-up people) with real
 * figures whose parts are known, half and half with made-up ones. Plain Node, runs where the pictures are. See README.md.
 *
 *   node tune.mjs <folder with pictures and maps, see pictures.mjs> <out: seer-weights.js> [--steps 200] [--workers 2] [--seed 1]
 *        [--without name,name] [--from base-weights.js | human | new] [--rate 0.0004] [--body human]
 *
 * --body <id>: another kind, see kinds.mjs. --from human: everything the net of people has learned about pictures, only the last layer (which
 * part, which joint) starts from nothing; that is where another kind starts that has no numbers of its own yet.
 * A folder "-" = made-up figures only. Same arguments and same number of workers = same numbers.
 */
import fs from "node:fs"; import path from "node:path"; import { pathToFileURL, fileURLToPath } from "node:url"; import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { SIZE, HALF, IN, seen, fillIn } from "../../shared/seer.js"; import { look } from "../../shared/cut.js"; import { load } from "./kinds.mjs"; import { read } from "./pictures.mjs"; import { pack, flat } from "./pack.mjs";
const BODY = workerData?.body ?? (process.argv.includes("--body") ? process.argv[process.argv.indexOf("--body") + 1] : "human"), KIND = await load(BODY), { net, label } = KIND, { layers: LAYERS, joints: SEER_JOINTS, placing } = net, PARTS = net.parts.length;
const SLOPE = 0.1, M = {}; let NP = 0;
for (const [name, a, b, k] of LAYERS) { M[name] = { a, b, k, w: NP, bias: NP + a * b * k * k }; NP += a * b * k * k + b; }

// ─── one picture through the net and back ───
const tensor = (c, n) => ({ c, n, v: new Float32Array(c * (n + 2) ** 2), g: new Float32Array(c * (n + 2) ** 2) });
function conv(W, l, x, y, act) {
  const n = x.n, m = n + 2, mm = m * m, X = x.v, Y = y.v;
  Y.fill(0);
  for (let o = 0; o < l.b; o++) {
    const O = o * mm;
    for (let i = 0; i < l.a; i++) {
      const I = i * mm;
      if (l.k === 1) { const v = W[l.w + o * l.a + i]; for (let r = 1; r <= n; r++) for (let q = r * m + 1, e = q + n; q < e; q++) Y[O + q] += v * X[I + q]; continue; }
      const s = l.w + (o * l.a + i) * 9, w0 = W[s], w1 = W[s + 1], w2 = W[s + 2], w3 = W[s + 3], w4 = W[s + 4], w5 = W[s + 5], w6 = W[s + 6], w7 = W[s + 7], w8 = W[s + 8];
      for (let r = 1; r <= n; r++) for (let q = r * m + 1, e = q + n; q < e; q++) { const t = I + q; Y[O + q] += w0 * X[t - m - 1] + w1 * X[t - m] + w2 * X[t - m + 1] + w3 * X[t - 1] + w4 * X[t] + w5 * X[t + 1] + w6 * X[t + m - 1] + w7 * X[t + m] + w8 * X[t + m + 1]; }
    }
    const b = W[l.bias + o];
    for (let r = 1; r <= n; r++) for (let q = O + r * m + 1, e = q + n; q < e; q++) { const v = Y[q] + b; Y[q] = act && v < 0 ? SLOPE * v : v; }
  }
}
function back(W, G, l, x, y, act, first) {
  const n = x.n, m = n + 2, mm = m * m, X = x.v, g = x.g, D = y.g, Y = y.v;
  for (let o = 0; o < l.b; o++) {
    const O = o * mm;
    let sum = 0;
    for (let r = 1; r <= n; r++) for (let q = O + r * m + 1, e = q + n; q < e; q++) { if (act && Y[q] <= 0) D[q] *= SLOPE; sum += D[q]; }
    G[l.bias + o] += sum;
    for (let i = 0; i < l.a; i++) {
      const I = i * mm;
      if (l.k === 1) { const s = l.w + o * l.a + i, v = W[s]; let a = 0; for (let r = 1; r <= n; r++) for (let q = r * m + 1, e = q + n; q < e; q++) { const d = D[O + q]; a += d * X[I + q]; g[I + q] += v * d; } G[s] += a; continue; }
      const s = l.w + (o * l.a + i) * 9, w0 = W[s], w1 = W[s + 1], w2 = W[s + 2], w3 = W[s + 3], w4 = W[s + 4], w5 = W[s + 5], w6 = W[s + 6], w7 = W[s + 7], w8 = W[s + 8];
      let a0 = 0, a1 = 0, a2 = 0, a3 = 0, a4 = 0, a5 = 0, a6 = 0, a7 = 0, a8 = 0;
      for (let r = 1; r <= n; r++) for (let q = r * m + 1, e = q + n; q < e; q++) {
        const d = D[O + q], t = I + q;
        if (d === 0) continue;
        a0 += d * X[t - m - 1]; a1 += d * X[t - m]; a2 += d * X[t - m + 1]; a3 += d * X[t - 1]; a4 += d * X[t]; a5 += d * X[t + 1]; a6 += d * X[t + m - 1]; a7 += d * X[t + m]; a8 += d * X[t + m + 1];
        if (!first) { g[t - m - 1] += w0 * d; g[t - m] += w1 * d; g[t - m + 1] += w2 * d; g[t - 1] += w3 * d; g[t] += w4 * d; g[t + 1] += w5 * d; g[t + m - 1] += w6 * d; g[t + m] += w7 * d; g[t + m + 1] += w8 * d; }
      }
      G[s] += a0; G[s + 1] += a1; G[s + 2] += a2; G[s + 3] += a3; G[s + 4] += a4; G[s + 5] += a5; G[s + 6] += a6; G[s + 7] += a7; G[s + 8] += a8;
    }
  }
  // the rim isn't part of the picture
  for (let c = 0; c < x.c; c++) for (let k = 0; k < m; k++) { const O = c * mm; g[O + k] = g[O + mm - m + k] = g[O + k * m] = g[O + k * m + m - 1] = 0; }
}
const each = (b, f) => { const n = b.n, m = n + 2; for (let c = 0; c < b.c; c++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) f(c, y, x, c * m * m + (y + 1) * m + x + 1); };
const at = (t, c, y, x) => c * (t.n + 2) ** 2 + (y + 1) * (t.n + 2) + x + 1;
const pool = (a, b) => each(b, (c, y, x, i) => { const s = at(a, c, 2 * y, 2 * x), m = a.n + 2; b.v[i] = 0.25 * (a.v[s] + a.v[s + 1] + a.v[s + m] + a.v[s + m + 1]); });
const poolBack = (a, b) => each(b, (c, y, x, i) => { const s = at(a, c, 2 * y, 2 * x), m = a.n + 2, d = 0.25 * b.g[i]; a.g[s] += d; a.g[s + 1] += d; a.g[s + m] += d; a.g[s + m + 1] += d; });
const join = (a, s, b) => each(b, (c, y, x, i) => { b.v[i] = c < a.c ? a.v[at(a, c, y >> 1, x >> 1)] : s.v[at(s, c - a.c, y, x)]; });
const joinBack = (a, s, b) => each(b, (c, y, x, i) => { if (c < a.c) a.g[at(a, c, y >> 1, x >> 1)] += b.g[i]; else s.g[at(s, c - a.c, y, x)] += b.g[i]; });
const add = (a, b, k) => { for (let i = 0; i < a.length; i++) b[i] += k * a[i]; };

function machine() {
  const sizes = { in: [IN, 32], a1: [24, 32], a2: [24, 32], pa: [24, 16], b1: [40, 16], b2: [40, 16], pb: [40, 8], c1: [56, 8], c2: [56, 8], pc: [56, 4], d1: [64, 4], d2: [64, 4], e0: [120, 8], e1: [56, 8], f0: [96, 16], f1: [40, 16], g0: [64, 32], g1: [32, 32], g2: [32, 32], out: [M.out.b, 32] };
  const t = Object.fromEntries(Object.entries(sizes).map(([k, [c, n]]) => [k, tensor(c, n)]));
  return (W, G, rec) => {
    t.in.v.set(fillIn(rec.pic, rec.look));
    const c = (l, x, y, act = true) => conv(W, M[l], t[x], t[y], act), r = (l, x, y) => { c(l, x, y); add(t[x].v, t[y].v, 1); };
    c("a1", "in", "a1"); r("a2", "a1", "a2"); pool(t.a2, t.pa); c("b1", "pa", "b1"); r("b2", "b1", "b2"); pool(t.b2, t.pb); c("c1", "pb", "c1"); r("c2", "c1", "c2"); pool(t.c2, t.pc); c("d1", "pc", "d1"); r("d2", "d1", "d2");
    join(t.d2, t.c2, t.e0); c("e1", "e0", "e1"); join(t.e1, t.b2, t.f0); c("f1", "f0", "f1"); join(t.f1, t.a2, t.g0); c("g1", "g0", "g1"); r("g2", "g1", "g2"); c("out", "g2", "out", false);
    for (const k in t) t[k].g.fill(0);
    // how wrong it was
    const m = HALF + 2, mm = m * m, o = t.out, cnt = new Array(PARTS + 1).fill(0);
    let loss = 0, tot = 0, sw = 0, right = 0;
    for (const v of rec.main) if (v) { cnt[v]++; tot++; }
    const cw = cnt.map((v, i) => (i && v ? (v / tot) ** -0.4 : 0)); cw.forEach((v, i) => { sw += v * cnt[i]; });
    const z = new Float64Array(PARTS);
    for (let i = 0; i < SIZE * SIZE; i++) {
      if (!rec.main[i]) continue;
      const y = (i / SIZE) | 0, x = i % SIZE, q = (y & 1) * 2 + (x & 1), d = ((y >> 1) + 1) * m + (x >> 1) + 1;
      let top = -Infinity, best = 0, s = 0, g = 0;
      for (let k = 0; k < PARTS; k++) { z[k] = o.v[(k * 4 + q) * mm + d]; if (z[k] > top) { top = z[k]; best = k; } }
      for (let k = 0; k < PARTS; k++) s += z[k] = Math.exp(z[k] - top);
      for (let k = 0; k < PARTS; k++) { z[k] /= s; if ((rec.ok[i] >> k) & 1) g += z[k]; }
      g = Math.max(g, 1e-7);
      const w = cw[rec.main[i]] / sw; loss -= w * Math.log(g); if ((rec.ok[i] >> best) & 1) right++;
      for (let k = 0; k < PARTS; k++) o.g[(k * 4 + q) * mm + d] = w * (z[k] - ((rec.ok[i] >> k) & 1 ? z[k] / g : 0));
    }
    SEER_JOINTS.forEach((id, j) => {
      const p = rec.J[id]; if (!p) return;
      const C = (PARTS * 4 + j) * mm, tx = p.x / 2 - 0.5, ty = p.y / 2 - 0.5, e = new Float64Array(1024), a = new Float64Array(1024);
      let top = -Infinity, s = 0, u = 0;
      for (let i = 0; i < 1024; i++) { e[i] = o.v[C + ((i >> 5) + 1) * m + (i & 31) + 1]; top = Math.max(top, e[i]); u += a[i] = Math.exp(-(((i & 31) - tx) ** 2 + ((i >> 5) - ty) ** 2) / 1.6); }
      if (u < 0.2) return;
      for (let i = 0; i < 1024; i++) s += e[i] = Math.exp(e[i] - top);
      for (let i = 0; i < 1024; i++) o.g[C + ((i >> 5) + 1) * m + (i & 31) + 1] = 0.02 * (e[i] / s - a[i] / u);
    });
    const b = (l, x, y, act = true) => back(W, G, M[l], t[x], t[y], act, l === "a1"), rb = (l, x, y) => { add(t[y].g, t[x].g, 1); add(t[x].v, t[y].v, -1); b(l, x, y); };
    b("out", "g2", "out", false); rb("g2", "g1", "g2"); b("g1", "g0", "g1"); joinBack(t.f1, t.a2, t.g0); b("f1", "f0", "f1"); joinBack(t.e1, t.b2, t.f0); b("e1", "e0", "e1"); joinBack(t.d2, t.c2, t.e0);
    rb("d2", "d1", "d2"); b("d1", "pc", "d1"); poolBack(t.c2, t.pc); rb("c2", "c1", "c2"); b("c1", "pb", "c1"); poolBack(t.b2, t.pb); rb("b2", "b1", "b2"); b("b1", "pa", "b1"); poolBack(t.a2, t.pa); rb("a2", "a1", "a2"); b("a1", "in", "a1");
    return { loss, right: right / Math.max(1, tot) };
  };
}

// ─── pictures: every time a bit different ───
// every picture of every step has its own random numbers
let state = 1;
const random = () => { state = (state + 0x6d2b79f5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const seed = (...v) => { state = v.reduce((s, x) => Math.imul(s ^ (x + 0x9e3779b9), 0x85ebca6b) ^ (s >>> 13), 0x12345678); random(); random(); };
const U = (a, b) => a + (b - a) * random(), gauss = () => Math.sqrt(-2 * Math.log(random() + 1e-12)) * Math.cos(2 * Math.PI * random());
/** other proportions (head, trunk, legs, width), other colours part by part */
function changed(g) {
  const { f, main, ok, J } = g, ys = [0, ...KIND.bands.map((id, i) => J[id]?.y ?? f.h * KIND.at[i]), f.h], k = ys.slice(1).map(() => U(0.8, 1.22)), zoom = U(0.85, 1.35), sx = zoom * U(0.85, 1.18);
  const to = [0]; for (let i = 0; i < k.length; i++) to.push(to[i] + (ys[i + 1] - ys[i]) * k[i] * zoom);
  const map = (v, a, b) => { let i = 0; while (i < a.length - 2 && v > a[i + 1]) i++; return b[i] + (v - a[i]) * (b[i + 1] - b[i]) / (a[i + 1] - a[i] || 1); };
  const w = Math.max(8, Math.round(f.w * sx)), h = Math.max(16, Math.round(to.at(-1))), out = { f: { w, h, rgba: new Uint8ClampedArray(w * h * 4) }, main: new Uint8Array(w * h), ok: new Uint32Array(w * h), J: {} };
  const slant = random() < 0.4 ? U(-0.06, 0.06) : 0, gray = random() < 0.15, one = random() < 0.2 ? random() * 6.28 : null;
  // (turning the colours around the grey axis)
  const turn = a => { const c = Math.cos(a), s = Math.sin(a), u = (1 - c) / 3, v = Math.sqrt(1 / 3) * s; return [c + u, u - v, u + v, u + v, c + u, u - v, u - v, u + v, c + u]; }, same = turn(gauss() * 0.15), by = Array.from({ length: PARTS + 1 }, () => (one !== null ? turn(one) : random() < 0.35 ? turn(U(-3.1, 3.1)) : same)), gain = Array.from({ length: PARTS + 1 }, () => Math.exp(0.12 * gauss()));
  // (the halves of a limb and both sides mostly wear the same; the head keeps its face)
  for (const [a, b] of KIND.alike.map(q => q.map(label))) if (random() < 0.6) { by[b] = by[a]; gain[b] = gain[a]; }
  if (random() < 0.7) by[label(KIND.face)] = same;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const Y = Math.min(f.h - 1, Math.floor(map(y + 0.5, to, ys))), X = Math.floor((x + 0.5 + slant * (h - y)) / sx), s = Y * f.w + X, i = y * w + x;
    if (X < 0 || X >= f.w || !main[s]) continue;
    const c = f.rgba.subarray(s * 4, s * 4 + 3), l = 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2], m = l < 34 ? same : by[main[s]], q = l < 34 ? 1 : gain[main[s]];
    out.f.rgba.set([0, 1, 2].map(k => { const v = m[k * 3] * c[0] + m[k * 3 + 1] * c[1] + m[k * 3 + 2] * c[2]; return q * (gray ? l + 0.15 * (v - l) : v); }).concat(255), i * 4); out.main[i] = main[s]; out.ok[i] = ok[s];
  }
  for (const id in J) { const y = map(J[id].y, ys, to); out.J[id] = { x: J[id].x * sx - slant * (h - y), y }; }
  return out;
}
function record(g) {
  const P = look(g.f), p = placing(P), main = new Uint8Array(SIZE * SIZE), ok = new Uint32Array(SIZE * SIZE), J = {};
  for (let i = 0; i < main.length; i++) { const X = Math.floor((i % SIZE + 0.5 + p.x) / p.k), Y = Math.floor((((i / SIZE) | 0) + 0.5 + p.y) / p.k), s = Y * g.f.w + X; if (X >= 0 && Y >= 0 && X < g.f.w && Y < g.f.h && g.main[s]) { main[i] = g.main[s]; ok[i] = g.ok[s] >>> 1; } }
  for (const id in g.J) J[id] = { x: g.J[id].x * p.k - p.x, y: g.J[id].y * p.k - p.y };
  const all = 1 + 0.1 * gauss();
  return { pic: seen(P, p), main, ok, J, look: { gain: [0, 0, 0].map(() => all * (1 + 0.04 * gauss())), off: 0.02 * gauss(), gamma: Math.exp(0.1 * gauss()), blind: random() < 0.06 } };
}

const BATCH = 32;   // pictures a step, however many workers
if (isMainThread) {
  const args = process.argv.slice(2), opt = {}, rest = [];
  for (let i = 0; i < args.length; i++) if (args[i].startsWith("--")) opt[args[i].slice(2)] = args[++i]; else rest.push(args[i]);
  const [folder, to] = rest, N = +(opt.steps ?? 200), th = +(opt.workers ?? 2), rate = +(opt.rate ?? 4e-4), sd = +(opt.seed ?? 1), without = (opt.without || "").split(",").filter(Boolean);
  if (!folder || !to) { console.error("node tune.mjs <folder> <out.js> [--steps 200] [--workers 2] [--seed 1] [--without a,b] [--from file | human | new] [--body human]"); process.exit(1); }
  const W = new Float32Array(new SharedArrayBuffer(NP * 4)), from = opt.from ?? KIND.base ?? "human";
  if (from === "new" || from === "human") { seed(sd, 0, 0); for (const [name, a, b, k] of LAYERS) for (let i = 0; i < a * b * k * k; i++) W[M[name].w + i] = gauss() * Math.sqrt(2 / (a * k * k)) * (name === "out" ? 0.1 : 1); }
  if (from === "human") { const h = flat((await import("./base-weights.js")).WEIGHTS); W.set(h.subarray(0, M.out.w)); }   // (the layers before the last one are the same for every kind)
  else if (from !== "new") W.set(flat((await import(pathToFileURL(path.resolve(from)))).WEIGHTS, net));
  if (folder !== "-") { const tags = read(folder, KIND).map(g => g.tag); for (const t of without) if (!tags.includes(t)) throw new Error(`--without ${t}: no such picture`); console.log(`${tags.filter(t => !without.includes(t)).join(" ")}; ${N} steps, seed ${sd}`); }
  const gs = Array.from({ length: th }, () => new Float32Array(new SharedArrayBuffer(NP * 4))), ws = gs.map((G, me) => new Worker(fileURLToPath(import.meta.url), { workerData: { body: BODY, W, G, folder, without, me, th, sd } })), m1 = new Float32Array(NP), m2 = new Float32Array(NP), avg = W.slice();
  for (const w of ws) w.on("error", err => { console.error(err); process.exit(1); });
  const step = s => Promise.all(ws.map(w => new Promise(ok => { w.once("message", ok); w.postMessage(s); })));
  let loss = 0, right = 0, n = 0;
  const t0 = Date.now();
  for (let s = 1; s <= N; s++) {
    const r = await step(s), G = gs[0];
    for (let i = 1; i < th; i++) add(gs[i], G, 1);
    let nn = 0;
    for (let i = 0; i < NP; i++) { G[i] /= BATCH; nn += G[i] * G[i]; }
    const clip = nn > 1 ? 1 / Math.sqrt(nn) : 1, lr = rate * Math.min(1, s / 20) * (0.5 * (1 + Math.cos(Math.PI * s / N)) * 0.97 + 0.03), b1 = 1 - 0.9 ** s, b2 = 1 - 0.999 ** s, keep = Math.min(0.98, (1 + s) / (10 + s));
    for (let i = 0; i < NP; i++) { const g = G[i] * clip; m1[i] = 0.9 * m1[i] + 0.1 * g; m2[i] = 0.999 * m2[i] + 0.001 * g * g; W[i] -= lr * m1[i] / b1 / (Math.sqrt(m2[i] / b2) + 1e-8); avg[i] = keep * avg[i] + (1 - keep) * W[i]; }
    for (const q of r) { loss += q.loss; right += q.right; n += q.n; }
    if (s % 50 === 0 || s === N) { console.log(`${s}: loss ${(loss / ((s % 50 || 50) * BATCH)).toFixed(3)}${n ? `, real pictures ${(100 * right / n).toFixed(1)}% right` : ""}, ${((Date.now() - t0) / 1000).toFixed(0)} s`); loss = right = n = 0; }
  }
  fs.writeFileSync(to, pack(avg, net));
  for (const w of ws) w.terminate();
} else {
  const { W, G, folder, without, me, th, sd } = workerData, real = folder === "-" ? [] : read(folder, KIND).filter(g => !without.includes(g.tag)), run = machine();
  parentPort.on("message", s => {
    G.fill(0);
    let loss = 0, right = 0, n = 0;
    for (let k = me; k < BATCH; k += th) {
      seed(sd, s, k);
      const r = real.length && k % 4 < 2, c = r ? changed(real[Math.floor(random() * real.length)]) : KIND.figure(400000 + Math.floor(random() * 1e6)), q = run(W, G, record(r ? c : { ...c, J: c.bones }));
      loss += q.loss;
      if (r) { right += q.right; n++; }
    }
    parentPort.postMessage({ loss, right, n });
  });
}
