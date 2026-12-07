// the numbers of a net (one Float32Array, layer after layer: weights, biases) ↔ the file the workbench loads (one byte a weight). net: seerOf() of seer.js
import { HUMAN } from "../../shared/seer.js";
export function pack(f, net = HUMAN) {
  const out = [], num = v => { const q = Buffer.alloc(4); q.writeFloatLE(v); out.push(q); };
  let at = 0;
  for (const [, a, c, k] of net.layers) {
    const size = a * k * k, w = f.subarray(at, at + size * c), bias = f.subarray(at + size * c, at + size * c + c), scale = Array.from({ length: c }, (_, o) => Math.max(1e-9, ...w.subarray(o * size, o * size + size).map(Math.abs)) / 127);
    at += size * c + c;
    scale.forEach(num); out.push(Buffer.from(Int8Array.from(w, (v, i) => Math.round(v / scale[Math.floor(i / size)])).buffer)); bias.forEach(num);
  }
  if (at !== f.length) throw new Error(`${f.length} numbers, ${at} expected`);
  return `// made by tools/seer: the numbers of the net in seer.js, and what it was trained for\nexport const BODY = ${JSON.stringify({ type: net.type, parts: net.parts, joints: net.joints })};\nexport const WEIGHTS = "${Buffer.concat(out).toString("base64")}";\n`;
}
export function flat(text, net = HUMAN) { const layers = net.unpack(text); return Float32Array.from(net.layers.flatMap(([name]) => [...layers[name].w, ...layers[name].bias])); }
