// for tune.mjs and pictures.mjs (what the fields mean: ../kinds.mjs)
import { flyerFigure } from "../../../test/bodies/flyer-figures.mjs";
export default {
  figure: flyerFigure,
  bands: ["neck", "trail"], at: [0.4, 0.7],
  face: "eyes",
  alike: [["body", "head"], ["body", "tail"], ["wing_front", "wing_front_tip"], ["wing_back", "wing_back_tip"], ["wing_front", "wing_back"], ["trail", "trail_tip"], ["body", "trail"]],
  letters: { B: "body", H: "head", W: "wing_front", w: "wing_front_tip", F: "wing_back", f: "wing_back_tip", T: "tail", L: "legs", C: "trail", c: "trail_tip", E: "eyes" }
};
