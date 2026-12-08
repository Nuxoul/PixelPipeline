// node dragon-outline.mjs [--write] — fits the numbers LIKE in shared/bodies/dragon.js (does this outline look like something with legs and wings, or like one of the other kinds) and prints
// them; --write puts them into the file. It draws the made-up figures of every kind there is one for in test/bodies, seeds from
// 850000; the lines at the end are for figures it has not seen (seeds from 490000). A new kind: give it a number in NUMBER and run it again.
import fs from "node:fs";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { look, realSize } from "../../../shared/cut.js";
import { outlineOf, likeness } from "../../../shared/bodies/flyer.js";   // (the outline is measured as for the flyer)
import { castFigure } from "../../../test/cast-figures.mjs";

const THREADS = +(process.env.THREADS || 2), NETS = [32, 24], EPOCHS = 36, BATCH = 64, NUMBER = { human: 26000, dragon: 7000, flyer: 7000, beast: 7000, spider: 2500, snake: 1200, slime: 800 }, COUNTS = { dragon: 3, human: 30, beast: 3, flyer: 3 };   // what it counts to miss a dragon, to take a person, an animal or a bird for one (1: another kind)
/** what a made-up person has to have: one of four as they come, the others with things piled on them that make them as wide and as ragged as a dragon, some very small */
function wanted(seed) {
  let q = Math.imul(seed, 2654435761) >>> 0;
  const r = () => { q = (Math.imul(q ^ (q >>> 15), 2246822519) + 0x9e3779b9) >>> 0; return ((q ^ (q >>> 13)) >>> 0) / 4294967296; }, of = (...l) => l[Math.floor(r() * l.length)], w = {};
  if (seed % 4 === 0) return w;
  if (r() < 0.55) w.hair = of("long", "long", "long", "spiky", "tail", "bun");
  if (r() < 0.55) w.hat = of("wide", "wide", "pointed", "pointed", "hood", "crown", "helmet", "cap");
  if (r() < 0.5) w.back = of("quiver", "pack", "tail", "wings", "wings", "scarf");
  if (r() < 0.35) w.cape = true;
  if (r() < 0.3) w.shield = true; else if (r() < 0.45) w.holds = of("staff", "sword", "spear", "bow", "axe");
  if (r() < 0.5) w.head = 0.2 + 0.23 * r();
  if (r() < 0.3) w.lower = of("gown", "gown", "skirt", "tabard");
  if (r() < 0.3) w.sleeve = of("wide", "long");
  if (r() < 0.3) w.ears = of("cat", "elf", "horns", "wing");
  if (r() < 0.3) w.build = of("stout", "thin");
  if (r() < 0.2) w.H = 18 + Math.floor(40 * r());
  return w;
}
const dir = new URL("../../../test/bodies/", import.meta.url), draw = { human: s => castFigure(s, wanted(s)) };
for (const f of fs.readdirSync(dir).sort()) { const id = /^(\w+)-figures\.mjs$/.exec(f)?.[1]; if (id) draw[id] = (await import(new URL(f, dir).href))[`${id}Figure`]; }
const ids = Object.keys(draw), measure = (id, seed) => outlineOf(look(realSize(draw[id](seed).f).frame));

if (!isMainThread) {
  for (const { id, first, count } of workerData.jobs) for (let s = workerData.part; s < count; s += THREADS) parentPort.postMessage({ id, v: measure(id, first + s) });
} else {
  /** [[kind, outline], …] of many figures, always in the same order */
  const drawn = async jobs => (await Promise.all(Array.from({ length: THREADS }, (_, part) => new Promise((done, fail) => { const got = [], w = new Worker(new URL(import.meta.url), { workerData: { jobs, part } }); w.on("message", m => got.push(m)); w.on("error", fail); w.on("exit", () => done(got)); })))).flat();
  const data = await drawn(ids.map(id => ({ id, first: 850000, count: NUMBER[id] || 6000 }))), n = data.length, F = data[0].v.length, X = new Float32Array(n * F), Y = Uint8Array.from(data, d => (d.id === "dragon" ? 1 : 0)), C = Float32Array.from(data, d => COUNTS[d.id] || 1);
  data.forEach((d, i) => X.set(d.v, i * F));

  // a sum with a bend, SUMS of them, one sum of those: plain gradient descent (Adam). Two of them, the lower answer counts
  const fit = (SUMS, seed) => {
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, gauss = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd()), noise = Float32Array.from({ length: 65536 }, () => 0.04 * gauss());
  const size = (F + 1) * SUMS + SUMS + 1, bend = F * SUMS, last = (F + 1) * SUMS, W = Float32Array.from({ length: size }, (_, i) => (i < bend ? 1.4 / Math.sqrt(F) * gauss() : i < last ? 0 : 0.3 * gauss())), g = new Float32Array(size), a1 = new Float32Array(size), a2 = new Float32Array(size), h = new Float32Array(SUMS), v = new Float32Array(F), order = Array.from({ length: n }, (_, i) => i), steps = Math.floor(n / BATCH) * EPOCHS;
  for (let e = 0, t = 0; e < EPOCHS; e++) {
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    for (let s = 0; s + BATCH <= n; s += BATCH) {
      g.fill(0);
      for (let q = s; q < s + BATCH; q++) {
        const r = order[q], from = Math.floor(rnd() * 65000);
        let z = W[size - 1];
        for (let i = 0; i < F; i++) v[i] = X[r * F + i] + noise[(from + 7 * i) & 65535];
        for (let c = 0; c < SUMS; c++) { let a = W[bend + c]; for (let i = 0; i < F; i++) a += W[c * F + i] * v[i]; h[c] = Math.tanh(a); z += W[last + c] * h[c]; }
        const d = C[r] * (1 / (1 + Math.exp(-z)) - Y[r]);
        g[size - 1] += d;
        for (let c = 0; c < SUMS; c++) { const b = d * W[last + c] * (1 - h[c] * h[c]); g[last + c] += d * h[c]; g[bend + c] += b; for (let i = 0; i < F; i++) g[c * F + i] += b * v[i]; }
      }
      t++;
      const rate = 0.002 * (1 + Math.cos(Math.PI * t / steps)) + 1e-5;
      for (let i = 0; i < size; i++) { const G = g[i] / BATCH; a1[i] = 0.9 * a1[i] + 0.1 * G; a2[i] = 0.999 * a2[i] + 0.001 * G * G; W[i] -= rate * (a1[i] / (1 - 0.9 ** t) / (Math.sqrt(a2[i] / (1 - 0.999 ** t)) + 1e-8) + 0.01 * W[i]); }
    }
  }

  // one byte for each: those of the outline in one measure, the rest in another
  const most = l => l.reduce((m, q) => Math.max(m, Math.abs(q)), 0) / 127, m = most(W.subarray(0, bend)), top = most(W.subarray(bend));
  return { n: SUMS, m: +m.toPrecision(6), top: +top.toPrecision(6), d: Buffer.from(Int8Array.from(W, (q, i) => Math.round(q / (i < bend ? m : top))).buffer).toString("base64") };
  };
  const L = NETS.map((sums, i) => fit(sums, 7 + 4 * i)), line = `const LIKE = [${L.map(l => `{ n: ${l.n}, m: ${l.m}, top: ${l.top}, d: "${l.d}" }`).join(", ")}];`;
  if (process.argv.includes("--write")) { const file = new URL("../../../shared/bodies/dragon.js", import.meta.url), s = fs.readFileSync(file, "utf8"); fs.writeFileSync(file, s.replace(/^const LIKE = \[.*\];$/m, () => line)); } else console.log(line);
  const fresh = await drawn(ids.map(id => ({ id, first: 490000, count: 1000 })));
  for (const id of ids) { const s = fresh.filter(d => d.id === id).map(d => likeness(d.v, L)), over = t => s.filter(q => q >= t).length; console.log(`// ${id}: of ${s.length} new ones ${over(0.6)} look like a dragon (0.6), ${over(0.35)} a bit (0.35), ${over(0.95)} as much as can be`); }
}
