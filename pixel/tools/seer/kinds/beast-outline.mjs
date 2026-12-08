// node beast-outline.mjs — fits the numbers LIKE in shared/bodies/beast.js (is this outline a four-legged animal or one of the other kinds) and prints them, to be pasted there.
// It looks at the made-up figures of every kind there is one for in test/bodies, seeds from 500000; the line for every kind at the end is for figures it has not seen.
import fs from "node:fs";
import { look, realSize } from "../../../shared/cut.js";
import { outlineOf, likeness } from "../../../shared/bodies/beast.js";
import { castFigure } from "../../../test/cast-figures.mjs";

const dir = new URL("../../../test/bodies/", import.meta.url), draw = { human: castFigure }, NUMBER = { beast: 6000, flyer: 5000, human: 4000, spider: 4000, snake: 3000, slime: 600 };
for (const f of fs.readdirSync(dir)) { const id = /^(\w+)-figures\.mjs$/.exec(f)?.[1]; if (id) draw[id] = (await import(new URL(f, dir).href))[`${id}Figure`]; }
const measure = (id, seed) => outlineOf(look(realSize(draw[id](seed).f).frame)).v, X = [], Y = [];
for (const id of Object.keys(draw)) for (let s = 0; s < (NUMBER[id] || 3000); s++) { X.push(measure(id, 500000 + s)); Y.push(id === "beast" ? 1 : 0); }

// 12 sums with a bend, one sum of them: plain gradient descent (Adam)
let seed = 7;
const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff, F = X[0].length, M = 12, size = (F + 1) * M + M + 1, W = Float64Array.from({ length: size }, () => (rnd() - 0.5) * 0.6), m = new Float64Array(size), v = new Float64Array(size), g = new Float64Array(size), h = new Float64Array(M), EPOCHS = 60, B = 64, n = X.length;
const run = x => { let o = W[size - 1]; for (let j = 0; j < M; j++) { let s = W[j * (F + 1) + F]; for (let i = 0; i < F; i++) s += W[j * (F + 1) + i] * x[i]; h[j] = s > 0 ? s : 0.05 * s; o += h[j] * W[(F + 1) * M + j]; } return o; };
for (let e = 0, t = 0; e < EPOCHS; e++) {
  const order = X.map((_, i) => i);
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  for (let s = 0; s + B <= n; s += B) {
    g.fill(0);
    for (let q = s; q < s + B; q++) {
      const i = order[q], x = X[i].map(u => u + 0.03 * (rnd() - 0.5)), d = (1 / (1 + Math.exp(-run(x))) - Y[i]) * (Y[i] ? 1 : 1.5);
      for (let j = 0; j < M; j++) { const a = (F + 1) * M + j, z = d * W[a] * (h[j] > 0 ? 1 : 0.05); g[a] += d * h[j]; for (let k = 0; k < F; k++) g[j * (F + 1) + k] += z * x[k]; g[j * (F + 1) + F] += z; }
      g[size - 1] += d;
    }
    t++;
    const rate = 0.002 * (1 + Math.cos(Math.PI * (e + s / n) / EPOCHS));
    for (let k = 0; k < size; k++) { const G = g[k] / B + 3e-5 * W[k]; m[k] = 0.9 * m[k] + 0.1 * G; v[k] = 0.999 * v[k] + 0.001 * G * G; W[k] -= rate * (m[k] / (1 - 0.9 ** t)) / (Math.sqrt(v[k] / (1 - 0.999 ** t)) + 1e-8); }
  }
}
const out = Array.from(W, q => Math.round(q * 100)), lines = [""];
for (const q of out) { if (lines.at(-1).length > 185) lines.push(""); lines[lines.length - 1] += `${q}, `; }
console.log(`const LIKE = [\n${lines.map(l => `  ${l.trimEnd()}`).join("\n").replace(/,$/, "")}\n];`);
for (const id of Object.keys(draw)) { let yes = 0; for (let s = 0; s < 400; s++) if (likeness(measure(id, 490000 + s), out) >= 0.6) yes++; console.log(`// ${id}: ${yes} of 400 new ones look like an animal`); }
