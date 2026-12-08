// for tune.mjs and pictures.mjs (what the fields mean: ../kinds.mjs)
import { beastFigure } from "../../../test/bodies/beast-figures.mjs";
import { beast } from "../../../shared/bodies/beast.js";
const bit = id => 1 << beast.label[id], BODY = bit("body") | bit("chest"), TAIL = bit("tail") | bit("tail_tip");
export default {
  // where the body and the tail are cut in two is measured, not seen (shared/bodies/beast.js): for the net either half is right
  // Every eighth one more wears something, and every eleventh one more has the horns of a ram: both are rare and were learned last
  figure: seed => { const g = beastFigure(seed, seed % 8 === 3 ? { pack: ["saddle", "cloth", "bags", "plates"][(seed >> 3) & 3] } : seed % 11 === 5 ? { sort: "ram", horns: "ram" } : {}); return { ...g, ok: g.ok.map(v => v | (v & BODY ? BODY : 0) | (v & TAIL ? TAIL : 0)) }; },
  bands: ["rump", "hock_front"], at: [0.4, 0.75],
  face: "head",
  alike: [...["fore", "hind"].flatMap(p => [[`${p}_upper_front`, `${p}_lower_front`], [`${p}_upper_back`, `${p}_lower_back`], [`${p}_upper_front`, `${p}_upper_back`]]), ["fore_upper_front", "hind_upper_front"], ["body", "chest"], ["body", "hind_upper_front"], ["chest", "fore_upper_front"], ["chest", "neck"], ["head", "jaw"], ["tail", "tail_tip"]],
  letters: { B: "body", C: "chest", N: "neck", H: "head", J: "jaw", K: "horns", T: "tail", t: "tail_tip", F: "fore_upper_front", f: "fore_lower_front", G: "fore_upper_back", g: "fore_lower_back", L: "hind_upper_front", l: "hind_lower_front", R: "hind_upper_back", r: "hind_lower_back", S: "pack" }
};
