/**
 * What a standing picture shows, seen by a small neural network: for every pixel how likely each part is, and where the joints are,
 * hidden ones too. It is the general evidence of the automatic cut (slice.js), which turns it into whole parts along the outlines.
 *
 *   seerOf({ type, parts, joints, file, fit })   the net of one kind of body (shared/bodies/): what it tells apart, and the file with its
 *                                           numbers, which names the kind and repeats both lists and only fits when they are equal.
 *                                           fit: "height" = the figure's height fills the 64 pixels (people; what is wider is cut off),
 *                                           "all" = all of it is seen, standing on the lower edge (anything that may be wider than high)
 *                                           → { type, parts, joints, layers, placing(P), wake(), awake(), unpack(text), lookAt(P) }
 *   lookAt(P) → { p: Float32Array(w · h · parts) (part i of pixel q at q · parts + i), joints: { neck: { x, y, sure }, … } }
 *
 * The exports without a kind (lookAt, wake, LAYERS, …) are the human one's. P = what look() of cut.js knows about a picture. The picture is
 * brought to 64 × 64 (any size of figure looks the same), goes through a net with about 280 000 numbers (seer-weights.js) and comes back. The net learned from the made-up people of
 * test/cast-figures.mjs; the one installed may have been trained on with real figures after that (tools/seer/README.md). No dependencies,
 * about 60 ms. wake() loads the numbers, before the first lookAt.
 */

export const SIZE = 64, HALF = SIZE / 2, IN = 22;
/** [name, channels in, channels out, kernel]; the order the numbers are stored in */
const layersOf = OUT => Object.freeze([["a1", IN, 24, 3], ["a2", 24, 24, 3], ["b1", 24, 40, 3], ["b2", 40, 40, 3], ["c1", 40, 56, 3], ["c2", 56, 56, 3], ["d1", 56, 64, 3], ["d2", 64, 64, 3], ["e1", 120, 56, 3], ["f1", 96, 40, 3], ["g1", 64, 32, 3], ["g2", 32, 32, 3], ["out", 32, OUT, 1]]);

/** where the 64 × 64 picture lies on the real one: real = (seen + offset) / k */
export function placing(P, fit = "height") {
  const k = SIZE / Math.max(P.h, fit === "all" ? P.w : 1, 1);
  let s = 0, c = 0;
  for (let i = 0; i < P.n; i++) if (P.op[i]) { s += i % P.w + 0.5; c++; }
  const W = P.w * k, mid = c ? s / c * k : W / 2;
  // the middle of the figure in the middle, but nothing cut off when it fits
  let x = mid - HALF;
  if (W <= SIZE) x = Math.max(W - SIZE, Math.min(0, x)); else x = Math.max(0, Math.min(W - SIZE, x));
  return { k, x, y: fit === "all" ? P.h * k - SIZE : 0 };
}
/** the picture as the net sees it: 5 bytes a pixel: r, g, b (mean of what is there), how much is there, how much of it is outline */
export function seen(P, at = placing(P)) {
  const { k } = at, out = new Uint8Array(SIZE * SIZE * 5), { w, h, rgba, op, dark } = P;
  for (let y = 0; y < SIZE; y++) {
    const y0 = (y + at.y) / k, y1 = (y + 1 + at.y) / k;
    for (let x = 0; x < SIZE; x++) {
      const x0 = (x + at.x) / k, x1 = (x + 1 + at.x) / k;
      let r = 0, g = 0, b = 0, a = 0, d = 0;
      for (let Y = Math.max(0, Math.floor(y0)); Y < Math.min(h, y1); Y++) {
        const wy = Math.min(Y + 1, y1) - Math.max(Y, y0);
        for (let X = Math.max(0, Math.floor(x0)); X < Math.min(w, x1); X++) {
          const i = Y * w + X;
          if (!op[i]) continue;
          const v = wy * (Math.min(X + 1, x1) - Math.max(X, x0));
          a += v; r += v * rgba[i * 4]; g += v * rgba[i * 4 + 1]; b += v * rgba[i * 4 + 2]; if (dark[i]) d += v;
        }
      }
      const o = (y * SIZE + x) * 5;
      if (a > 1e-6) { out[o] = r / a + 0.5; out[o + 1] = g / a + 0.5; out[o + 2] = b / a + 0.5; out[o + 3] = Math.min(255, 255 * a * k * k + 0.5); out[o + 4] = 255 * d / a + 0.5; }
    }
  }
  return out;
}

// ─── the net ───────────────────────────────────────────────────────────────────
// a picture inside it: Float32Array [channel][row + 2][column + 2], a rim of zeros around

/** the stored numbers: base64, for every layer: a scale per output channel (float32), the weights (signed bytes), the biases (float32) */
function unpackWith(LAYERS, text) {
  const bin = typeof atob === "function" ? Uint8Array.from(atob(text), c => c.charCodeAt(0)) : new Uint8Array(Buffer.from(text, "base64")), view = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  if (bin.length !== LAYERS.reduce((s, [, a, b, k]) => s + b * (a * k * k + 8), 0)) throw new Error("seer-weights.js: wrong length");
  let at = 0;
  const f32 = () => { const v = view.getFloat32(at, true); at += 4; if (!Number.isFinite(v)) throw new Error("seer-weights.js: not a number"); return v; }, out = {};
  for (const [name, a, b, k] of LAYERS) {
    const size = a * k * k, w = new Float32Array(b * size), scale = Array.from({ length: b }, f32);
    for (let o = 0; o < b; o++) for (let i = 0; i < size; i++) w[o * size + i] = view.getInt8(at++) * scale[o];
    out[name] = { a, b, k, w, bias: Float32Array.from({ length: b }, f32) };
  }
  return out;
}

/** convolution, then small negative values nearly cut off */
function conv({ a, b, k, w, bias }, x, n, act = true) {
  const m = n + 2, mm = m * m, out = new Float32Array(b * mm);
  for (let o = 0; o < b; o++) {
    const O = o * mm;
    for (let i = 0; i < a; i++) {
      const X = i * mm;
      if (k === 1) { const v = w[o * a + i]; for (let q = m; q < mm - m; q++) out[O + q] += v * x[X + q]; continue; }
      const s = (o * a + i) * 9, w0 = w[s], w1 = w[s + 1], w2 = w[s + 2], w3 = w[s + 3], w4 = w[s + 4], w5 = w[s + 5], w6 = w[s + 6], w7 = w[s + 7], w8 = w[s + 8];
      for (let y = 1; y <= n; y++) {
        // (nine neighbours, moved along by one column at a time)
        let p = X + (y - 1) * m, q = p + m, r = q + m, d = O + y * m + 1, a0 = x[p], a1 = x[p + 1], b0 = x[q], b1 = x[q + 1], c0 = x[r], c1 = x[r + 1];
        for (const end = d + n; d < end; d++, p++, q++, r++) {
          const a2 = x[p + 2], b2 = x[q + 2], c2 = x[r + 2];
          out[d] += w0 * a0 + w1 * a1 + w2 * a2 + w3 * b0 + w4 * b1 + w5 * b2 + w6 * c0 + w7 * c1 + w8 * c2;
          a0 = a1; a1 = a2; b0 = b1; b1 = b2; c0 = c1; c1 = c2;
        }
      }
    }
    const v0 = bias[o];
    for (let y = 1; y <= n; y++) for (let d = O + y * m + 1, e = d + n; d < e; d++) { const v = out[d] + v0; out[d] = act && v < 0 ? 0.1 * v : v; }
    if (k === 1) for (let y = 0; y < m; y++) { out[O + y * m] = 0; out[O + y * m + m - 1] = 0; }
  }
  return out;
}
const plus = (x, y) => { for (let i = 0; i < y.length; i++) y[i] += x[i]; return y; };
/** half the size: means of 2 × 2 */
function pool(x, c, n) {
  const m = n + 2, h = n / 2, k = h + 2, out = new Float32Array(c * k * k);
  for (let i = 0; i < c; i++) for (let y = 0; y < h; y++) for (let a = 0; a < h; a++) { const s = i * m * m + (2 * y + 1) * m + 2 * a + 1; out[i * k * k + (y + 1) * k + a + 1] = 0.25 * (x[s] + x[s + 1] + x[s + m] + x[s + m + 1]); }
  return out;
}
/** x twice as big, and what was seen at that size on the way down */
function join(x, c, n, skip, cs) {
  const m = n + 2, N = 2 * n, k = N + 2, out = new Float32Array((c + cs) * k * k);
  for (let i = 0; i < c; i++) for (let y = 0; y < N; y++) for (let a = 0; a < N; a++) out[i * k * k + (y + 1) * k + a + 1] = x[i * m * m + ((y >> 1) + 1) * m + (a >> 1) + 1];
  out.set(skip, c * k * k);
  return out;
}
/** 5 bytes a pixel → what goes into the net. (look: only for training, other light) */
export function fillIn(pic, { gain = [1, 1, 1], off = 0, gamma = 1, blind = false } = {}) {
  const m = HALF + 2, x = new Float32Array(IN * m * m), plain = gamma === 1 && !off, tone = (v, k) => (plain ? v * gain[k] : v ** gamma * gain[k] + off);
  for (let y = 0; y < HALF; y++) for (let a = 0; a < HALF; a++) {
    const d = (y + 1) * m + a + 1;
    for (let q = 0; q < 4; q++) {
      const s = ((2 * y + (q >> 1)) * SIZE + 2 * a + (q & 1)) * 5, v = pic[s + 3] / 255, c = q * 5 * m * m + d;
      for (let k = 0; k < 3; k++) x[c + k * m * m] = v > 0 ? (tone(pic[s + k] / 255, k) - 0.4) * 2 * v : 0;
      x[c + 3 * m * m] = v; x[c + 4 * m * m] = blind ? 0 : pic[s + 4] / 255;
    }
    x[20 * m * m + d] = (y - 15.5) / 16; x[21 * m * m + d] = (a - 15.5) / 16;
  }
  return x;
}
/** → the raw output, [channel][34][34] */
function thinkWith(w, pic) {
  const x = fillIn(pic);
  const a1 = conv(w.a1, x, 32), a2 = plus(a1, conv(w.a2, a1, 32)), b1 = conv(w.b1, pool(a2, 24, 32), 16), b2 = plus(b1, conv(w.b2, b1, 16));
  const c1 = conv(w.c1, pool(b2, 40, 16), 8), c2 = plus(c1, conv(w.c2, c1, 8)), d1 = conv(w.d1, pool(c2, 56, 8), 4), d2 = plus(d1, conv(w.d2, d1, 4));
  const e = conv(w.e1, join(d2, 64, 4, c2, 56), 8), f = conv(w.f1, join(e, 56, 8, b2, 40), 16), g1 = conv(w.g1, join(f, 40, 16, a2, 24), 32), g2 = plus(g1, conv(w.g2, g1, 32));
  return conv(w.out, g2, 32, false);
}

// ─── back to the picture ───────────────────────────────────────────────────────

function lookWith(net, parts, SEER_JOINTS, P, at) {
  const PARTS = parts.length, out = thinkWith(net, seen(P, at)), m = HALF + 2, mm = m * m, N = SIZE * SIZE, small = new Float32Array(N * PARTS);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const q = (y & 1) * 2 + (x & 1), d = ((y >> 1) + 1) * m + (x >> 1) + 1, o = (y * SIZE + x) * PARTS;
    let top = -Infinity, s = 0;
    for (let c = 0; c < PARTS; c++) top = Math.max(top, out[(c * 4 + q) * mm + d]);
    for (let c = 0; c < PARTS; c++) s += small[o + c] = Math.exp(out[(c * 4 + q) * mm + d] - top);
    for (let c = 0; c < PARTS; c++) small[o + c] /= s;
  }
  // every real pixel: the mean of what it covers (or the one it lies in)
  const p = new Float32Array(P.n * PARTS), { k } = at, pic = (x, y) => (clamp(y) * SIZE + clamp(x)) * PARTS, clamp = v => Math.max(0, Math.min(SIZE - 1, v));
  for (let i = 0; i < P.n; i++) {
    if (!P.op[i]) continue;
    const x = (i % P.w + 0.5) * k - at.x - 0.5, y = (((i / P.w) | 0) + 0.5) * k - at.y - 0.5, x0 = Math.floor(x), y0 = Math.floor(y), u = x - x0, v = y - y0;
    for (const [X, Y, f] of [[x0, y0, (1 - u) * (1 - v)], [x0 + 1, y0, u * (1 - v)], [x0, y0 + 1, (1 - u) * v], [x0 + 1, y0 + 1, u * v]]) if (f > 1e-4) { const s = pic(X, Y); for (let c = 0; c < PARTS; c++) p[i * PARTS + c] += f * small[s + c]; }
  }
  const joints = {};
  SEER_JOINTS.forEach((id, j) => {
    const c = (PARTS * 4 + j) * mm;
    let top = -Infinity, best = 0, all = 0, s = 0, sx = 0, sy = 0;
    for (let y = 0; y < HALF; y++) for (let x = 0; x < HALF; x++) { const v = out[c + (y + 1) * m + x + 1]; if (v > top) { top = v; best = y * HALF + x; } }
    for (let y = 0; y < HALF; y++) for (let x = 0; x < HALF; x++) { const v = Math.exp(out[c + (y + 1) * m + x + 1] - top); all += v; if (Math.abs(x - best % HALF) <= 2 && Math.abs(y - ((best / HALF) | 0)) <= 2) { s += v; sx += v * x; sy += v * y; } }
    joints[id] = { x: ((sx / s + 0.5) * 2 + at.x) / k, y: ((sy / s + 0.5) * 2 + at.y) / k, sure: s / all };
  });
  return { p, joints };
}

// ─── one for every kind of body that has one ───────────────────────────────────

export function seerOf({ type, parts, joints, file, fit = "height" }) {
  const layers = layersOf(parts.length * 4 + joints.length), unpack = text => unpackWith(layers, text);
  let net = null;
  return Object.freeze({
    type, parts: Object.freeze(parts), joints: Object.freeze(joints), layers, unpack, placing: P => placing(P, fit),
    /** loads the numbers (once, only when somebody wants a cut); fails when the file is missing or broken */
    async wake(from = file) {
      if (net) return;
      const m = await import(from);
      if (m.BODY?.type !== type || String(m.BODY.parts) !== String(parts) || String(m.BODY.joints) !== String(joints)) throw new Error("seer-weights.js: trained for other parts");
      net = unpack(m.WEIGHTS);
    },
    awake: () => Boolean(net),
    lookAt(P) { if (!net) throw new Error("seer.js: wake() first"); return lookWith(net, parts, joints, P, placing(P, fit)); }
  });
}

/**
 * the human one. Parts in the order of the labels (slice.js SLICE_PARTS), but without the feet, which are divided afterwards. `held` is for it what the far hand holds and
 * `held_front` what the near hand holds, always (in the cut one thing alone is `held`, whichever hand it is in)
 */
export const HUMAN = seerOf({
  type: "human", file: "./seer-weights.js",
  parts: ["cape", "arm_back_upper", "arm_back_lower", "leg_back_upper", "leg_back_lower", "torso", "leg_front_upper", "leg_front_lower", "head", "arm_front_upper", "arm_front_lower", "skirt", "held", "held_front", "mantle"],
  joints: ["neck", "waist", "shoulder_front", "elbow_front", "hand_front", "shoulder_back", "elbow_back", "hand_back", "hip_front", "knee_front", "hip_back", "knee_back"]
});
export const { wake, awake, unpack, lookAt, layers: LAYERS, joints: SEER_JOINTS } = HUMAN, PARTS = HUMAN.parts.length, OUT = PARTS * 4 + SEER_JOINTS.length;
