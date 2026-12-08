/**
 * What training needs to know about one kind of body: load("human") → { id, net, label(part), figure, bands, at, face, alike, letters, hair, base }
 *
 * The parts, the joints and the net come from the workbench's own module of the kind (shared/bodies/<id>.js: `export const <id>`, with `net` from
 * seerOf); it doesn't have to be in the list of shared/bodies.js yet. The rest is kinds/<id>.mjs, `export default`:
 *   figure   (seed) → { f: frame, main: label of every pixel, ok: accepted labels as bits (1 << label), bones: { <joint>: { x, y } } }: draws a made-up one
 *   bands    joints from top to bottom: a real picture is stretched differently above, between and below them; at: where they are when there is none
 *            (share of the height)
 *   face     the part that mostly keeps its colours
 *   alike    pairs of parts that mostly have the same colours
 *   letters  for hand-written maps (pictures.mjs): { <letter>: <part> }
 *   hair     optional [from, to]: with a file <name>.hair beside a corrected cut, pixels of part `from` count as `to`
 *   cut      optional (labels, accepted bits, joints): changes the labels of a corrected cut to the net's, when the cut has more parts than the net
 * base: the numbers to start from: base-weights.js for the human, kinds/<id>-base.js for another kind if there is one, else null.
 */
import fs from "node:fs";
import { fileURLToPath } from "node:url";

export async function load(id) {
  const at = rel => new URL(rel, import.meta.url), own = at(`../../shared/bodies/${id}.js`), how = at(`./kinds/${id}.mjs`);
  if (!/^[a-z]+$/.test(id) || !fs.existsSync(own)) throw new Error(`--body ${id}: there is no shared/bodies/${id}.js`);
  const kind = (await import(own.href))[id], base = fileURLToPath(at(id === "human" ? "./base-weights.js" : `./kinds/${id}-base.js`));
  if (!kind?.net) throw new Error(`--body ${id}: this kind is cut without a net`);
  if (!fs.existsSync(how)) throw new Error(`--body ${id}: there is no tools/seer/kinds/${id}.mjs`);
  return { id, net: kind.net, label: part => kind.net.parts.indexOf(part) + 1, ...(await import(how.href)).default, base: fs.existsSync(base) ? base : null };
}
