// for tune.mjs and pictures.mjs (what the fields mean: ../kinds.mjs)
import { castFigure } from "../../../test/cast-figures.mjs";
import { SLICE_PARTS } from "../../../shared/slice.js"; import { HUMAN } from "../../../shared/seer.js";
// labels of the cut → labels of the net: it knows no feet (they are lower leg), and a thing in the near hand is always `held_front` for it
const TO = [0, ...SLICE_PARTS.map(p => HUMAN.parts.indexOf(p.id.replace(/^foot_(\w+)$/, "leg_$1_lower")) + 1)], HELD = HUMAN.parts.indexOf("held") + 1, NEAR = HUMAN.parts.indexOf("held_front") + 1;
const cut = (main, ok, near) => { for (let i = 0; i < main.length; i++) if (main[i]) { let b = 0; for (let l = 1; l < TO.length; l++) if ((ok[i] >>> l) & 1) b |= 1 << (near && TO[l] === HELD ? NEAR : TO[l]); main[i] = near && TO[main[i]] === HELD ? NEAR : TO[main[i]]; ok[i] = b; } };
/** the outline takes the colour beside it, a little darker */
function unlined(g) {
  const { w, h, rgba } = g.f, was = rgba.slice();
  for (let i = 0; i < w * h; i++) if (g.main[i] && g.dark[i]) { let n = 0, c = [0, 0, 0]; for (let r = 1; r < 4 && !n; r++) for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) { const x = i % w + a, y = ((i / w) | 0) + b, j = y * w + x; if (x >= 0 && y >= 0 && x < w && y < h && g.main[j] === g.main[i] && !g.dark[j]) { n++; c = c.map((v, k) => v + was[j * 4 + k]); } } if (n) rgba.set(c.map(v => 0.85 * v / n), i * 4); }
}
export default {
  /** half of them heroes in capes, coats and with swords; of the others some in loose trousers, some straight from the side, some small and without outlines */
  figure: seed => {
    const k = seed % 8, g = castFigure(seed, k < 4 ? { hero: true } : k === 4 ? { baggy: true } : k === 5 ? { turn: seed * 0.6180339 % 1 * 0.42 } : seed % 16 === 7 ? { H: 30 + seed * 7 % 41, turn: seed * 0.6180339 % 1 } : {});
    if (seed % 16 === 7) unlined(g);
    cut(g.main, g.ok, g.what.holds && g.what.holder === "front");
    return g;
  },
  /** a cut he corrected (pictures.mjs): its labels → those of the net */
  cut: (main, ok, J) => { const d = id => (J.held && J[id] ? Math.hypot(J.held.x - J[id].x, J.held.y - J[id].y) : Infinity); cut(main, ok, !J.held_front && d("hand_front") < d("hand_back")); },
  bands: ["neck", "waist"], at: [0.35, 0.6],
  face: "head",
  alike: [["arm_front_upper", "arm_front_lower"], ["arm_back_upper", "arm_back_lower"], ["leg_front_upper", "leg_front_lower"], ["leg_back_upper", "leg_back_lower"], ["leg_front_upper", "leg_back_upper"], ["arm_front_upper", "arm_back_upper"]],
  letters: { H: "head", T: "torso", C: "cape", S: "skirt", K: "held", k: "held_front", M: "mantle", A: "arm_front_upper", a: "arm_front_lower", B: "arm_back_upper", b: "arm_back_lower", L: "leg_front_upper", l: "leg_front_lower", R: "leg_back_upper", r: "leg_back_lower" },
  hair: ["cape", "head"]
};
