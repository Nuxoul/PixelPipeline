/** for tune.mjs, per kind of body (shared/bodies.js): who draws made-up ones, and what may be changed in a real picture without making it wrong */
import { castFigure } from "../../test/cast-figures.mjs";
export const KINDS = {
  human: {
    figure: castFigure,                  // (seed) → { f, main, ok, bones }
    bands: ["neck", "waist"],            // stretched differently above, between, below these joints (and where they are when there is none, as share of the height)
    at: [0.35, 0.6],
    face: "head",                        // mostly keeps its colours
    alike: [["arm_front_upper", "arm_front_lower"], ["arm_back_upper", "arm_back_lower"], ["leg_front_upper", "leg_front_lower"], ["leg_back_upper", "leg_back_lower"], ["leg_front_upper", "leg_back_upper"], ["arm_front_upper", "arm_back_upper"]]   // mostly dressed the same
  }
};
