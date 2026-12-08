// for tune.mjs and pictures.mjs (what the fields mean: ../kinds.mjs)
import { dragonFigure } from "../../../test/bodies/dragon-figures.mjs";
import { dragon } from "../../../shared/bodies/dragon.js";
const bits = (...ids) => ids.reduce((s, id) => s | (1 << dragon.label[id]), 0), SAME = [bits("body", "chest"), bits("neck", "neck_top"), bits("tail", "tail_mid", "tail_tip")];
export default {
  // where trunk, neck and tail are cut is measured, not seen (shared/bodies/dragon.js): for the net every piece of them is right
  figure: seed => { const g = dragonFigure(seed); return { ...g, ok: g.ok.map(v => SAME.reduce((s, b) => (s & b ? s | b : s), v)) }; },
  bands: ["rump", "hock_front"], at: [0.6, 0.8],
  face: "head",
  alike: [...["fore", "hind"].flatMap(p => [[`${p}_upper_front`, `${p}_lower_front`], [`${p}_upper_back`, `${p}_lower_back`], [`${p}_upper_front`, `${p}_upper_back`]]), ["fore_upper_front", "hind_upper_front"], ["body", "chest"], ["body", "hind_upper_front"], ["chest", "fore_upper_front"], ["chest", "neck"], ["neck", "neck_top"], ["neck_top", "head"], ["head", "jaw"], ["tail", "tail_mid"], ["tail_mid", "tail_tip"], ["body", "tail"], ["wing_front", "chest"], ["wing_front", "wing_back"], ["wing_front_tip", "wing_back_tip"]],
  letters: { B: "body", C: "chest", N: "neck", n: "neck_top", H: "head", J: "jaw", T: "tail", t: "tail_mid", u: "tail_tip", F: "fore_upper_front", f: "fore_lower_front", G: "fore_upper_back", g: "fore_lower_back", L: "hind_upper_front", l: "hind_lower_front", R: "hind_upper_back", r: "hind_lower_back", W: "wing_front", w: "wing_front_tip", V: "wing_back", v: "wing_back_tip" }
};
