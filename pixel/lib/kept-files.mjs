/**
 * Small files that are read again and again (asset.json of the whole library at every question): their text, as long as the file is the same.
 *   textOf(file) → text or null (not there)         aboutOf(file, what, f) → f(text), kept the same way: nobody may change what it gives
 * A file that was written a moment ago isn't kept: a second change in the same moment could not be told from the first.
 */
import fs from "node:fs";

const kept = new Map(), MOST = 4000;
function entry(file) {
  let s;
  try { s = fs.statSync(file); } catch { kept.delete(file); return null; }
  const had = kept.get(file);
  if (had && had.m === s.mtimeMs && had.n === s.size && had.i === s.ino) return had;
  let text;
  try { text = fs.readFileSync(file, "utf8"); } catch { kept.delete(file); return null; }
  const e = { m: s.mtimeMs, n: s.size, i: s.ino, text, about: new Map() };
  if (Date.now() - s.mtimeMs > 250) { kept.delete(file); kept.set(file, e); if (kept.size > MOST) kept.delete(kept.keys().next().value); } else kept.delete(file);
  return e;
}
export const textOf = file => entry(file)?.text ?? null;
export function aboutOf(file, what, f) { const e = entry(file); if (!e) return f(null); if (!e.about.has(what)) e.about.set(what, f(e.text)); return e.about.get(what); }
