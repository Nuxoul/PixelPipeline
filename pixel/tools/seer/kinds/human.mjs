// for tune.mjs and pictures.mjs (what the fields mean: ../kinds.mjs)
import { castFigure } from "../../../test/cast-figures.mjs";
export default {
  figure: castFigure,
  bands: ["neck", "waist"], at: [0.35, 0.6],
  face: "head",
  alike: [["arm_front_upper", "arm_front_lower"], ["arm_back_upper", "arm_back_lower"], ["leg_front_upper", "leg_front_lower"], ["leg_back_upper", "leg_back_lower"], ["leg_front_upper", "leg_back_upper"], ["arm_front_upper", "arm_back_upper"]],
  letters: { H: "head", T: "torso", C: "cape", S: "skirt", K: "held", A: "arm_front_upper", a: "arm_front_lower", B: "arm_back_upper", b: "arm_back_lower", L: "leg_front_upper", l: "leg_front_lower", R: "leg_back_upper", r: "leg_back_lower" },
  hair: ["cape", "head"]
};
