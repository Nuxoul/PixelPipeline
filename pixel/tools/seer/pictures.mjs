/**
 * Real figures whose parts are known, for tune.mjs: read(folder) → [{ tag, f: frame, main: labels, ok: accepted labels as bits, J: joints }]
 *
 *   <name>.png          the standing picture (char/dir_right.png of a figure), with one of
 *   <name>.txt          a hand-written map: "row[-row]: letters[end column] …", the last one goes to the end of the row; a|S = a, but S is right too;
 *                       "@joint x y". Letters: H head T torso C cape S skirt K held A/a near arm upper/lower B/b far arm L/l near leg R/r far leg.
 *                       Long hair is H.
 *   <name>.labels.png + <name>.rig.json   a cut he corrected in the workbench: char/rig/labels.png and char/rig/rig.json of that figure.
 *                       Put an empty file <name>.hair beside it when the part 披风 / 长发 is hair in this figure.
 */
import fs from "node:fs"; import path from "node:path";
import { decodePng } from "../../lib/png.mjs"; import { frameFromRegion } from "../../shared/character.js"; import { SLICE_PARTS } from "../../shared/slice.js"; import { SEER_JOINTS } from "../../shared/seer.js";
const L = Object.fromEntries(SLICE_PARTS.map((p, i) => [p.id, i + 1]));
const ID = { H: "head", T: "torso", C: "cape", S: "skirt", K: "held", A: "arm_front_upper", a: "arm_front_lower", B: "arm_back_upper", b: "arm_back_lower", L: "leg_front_upper", l: "leg_front_lower", R: "leg_back_upper", r: "leg_back_lower" };

function fromText(file, f) {
  const main = new Uint8Array(f.w * f.h), ok = new Uint32Array(f.w * f.h), J = {}, rows = new Set(), bad = t => { throw new Error(`${file}: ${t}`); };
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line.trim()) continue;
    if (line[0] === "@") { const [k, x, y] = line.slice(1).split(" "); J[k] = { x: +x, y: +y }; continue; }
    const m = line.match(/^(\d+)(?:-(\d+))?: (.*)$/) || bad(line);
    for (let y = +m[1]; y <= +(m[2] ?? m[1]); y++) {
      rows.add(y);
      let x = 0;
      for (const t of m[3].trim().split(/\s+/)) {
        const q = t.match(/^([A-Za-z](?:\|[A-Za-z])*)(\d+)?$/) || bad(line), ls = q[1].split("|").map(c => L[ID[c]] || bad(line)), end = q[2] === undefined ? f.w - 1 : +q[2];
        for (; x <= end; x++) { const i = y * f.w + x; if (f.rgba[i * 4 + 3] >= 128) { main[i] = ls[0]; for (const l of ls) ok[i] |= 1 << l; } }
      }
    }
  }
  for (let y = 0; y < f.h; y++) if (!rows.has(y)) bad(`row ${y} is missing`);
  return { main, ok, J };
}
function fromCut(base, f) {
  const im = decodePng(fs.readFileSync(`${base}.labels.png`)), rig = JSON.parse(fs.readFileSync(`${base}.rig.json`, "utf8")), hair = fs.existsSync(`${base}.hair`), main = new Uint8Array(f.w * f.h), ok = new Uint32Array(f.w * f.h);
  if (im.w !== f.w || im.h !== f.h) throw new Error(`${base}: the cut is ${im.w} × ${im.h}, the picture ${f.w} × ${f.h}`);
  for (let i = 0; i < main.length; i++) if (f.rgba[i * 4 + 3] >= 128) { const v = im.rgba[i * 4]; main[i] = hair && v === L.cape ? L.head : v; ok[i] = 1 << main[i]; }
  return { main, ok, J: Object.fromEntries(Object.entries(rig.slice.joints).filter(([, p]) => p)) };
}
export function read(folder) {
  return fs.readdirSync(folder).filter(n => /\.png$/.test(n) && !/\.labels\.png$/.test(n)).sort().map(n => {
    const tag = n.slice(0, -4), base = path.join(folder, tag), im = decodePng(fs.readFileSync(`${base}.png`)), f = frameFromRegion(im.rgba, im.w, im.h), t = fs.existsSync(`${base}.txt`) ? fromText(`${base}.txt`, f) : fromCut(base, f), own = t.ok.slice();
    // an outline may belong to any part it touches
    for (let i = 0; i < own.length; i++) if (own[i] && 0.3 * f.rgba[i * 4] + 0.59 * f.rgba[i * 4 + 1] + 0.11 * f.rgba[i * 4 + 2] < 32) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const x = i % f.w + a, y = ((i / f.w) | 0) + b; if (x >= 0 && y >= 0 && x < f.w && y < f.h) t.ok[i] |= own[y * f.w + x]; }
    for (const id in t.J) if (!SEER_JOINTS.includes(id)) delete t.J[id];
    return { tag, f, ...t };
  });
}
