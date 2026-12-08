// for tune.mjs and pictures.mjs (what the fields mean: ../kinds.mjs)
import { spiderFigure } from "../../../test/bodies/spider-figures.mjs";
import { halves, LEGS } from "../../../shared/bodies/spider.js";
import { look } from "../../../shared/cut.js";

/** a wide one is looked at as a whole and in two halves (shared/bodies/spider.js): two of three are only a half, if they are wide enough */
function figure(seed) {
  const g = spiderFigure(seed), list = halves(look(g.f)), k = seed % 3;
  if (!k || !list.length) return g;
  const [a, b] = list[k - 1], w = b - a, { h } = g.f, cut = (t, m) => { const o = new t.constructor(w * h * m); for (let y = 0; y < h; y++) o.set(t.subarray((y * g.f.w + a) * m, (y * g.f.w + b) * m), y * w * m); return o; };
  return { ...g, f: { rgba: cut(g.f.rgba, 4), w, h }, main: cut(g.main, 1), ok: cut(g.ok, 1), bones: Object.fromEntries(Object.entries(g.bones).filter(([, p]) => p.x >= a - 1 && p.x <= b + 1).map(([id, p]) => [id, { x: p.x - a, y: p.y }])) };
}
const legs = (s, up, low) => LEGS.filter(l => l.side === s).flatMap((l, i) => [[up[i], l.upper], [low[i], l.lower]]);
export default {
  figure,
  bands: ["middle"], at: [0.6],
  face: "head",
  alike: [...LEGS.map(l => [l.upper, l.lower]), ...LEGS.filter(l => l.side === "front").map(l => [l.upper, l.upper.replace("front", "back")]), ["leg1_upper_front", "leg2_upper_front"], ["leg2_upper_front", "leg3_upper_front"], ["leg3_upper_front", "leg4_upper_front"], ["arm_front", "claw_front"], ["claw_front", "finger_front"], ["arm_back", "claw_back"], ["claw_back", "finger_back"], ["tail1", "tail2"], ["tail2", "tail3"], ["tail1", "body"]],
  // near legs PQRS (upper) pqrs (lower), far legs WXYZ wxyz, near arm M claw N finger n, far arm U claw V finger v, tail T E G, sting I
  letters: { B: "body", A: "abdomen", H: "head", J: "jaws", F: "feelers", ...Object.fromEntries([...legs("front", "PQRS", "pqrs"), ...legs("back", "WXYZ", "wxyz")]), M: "arm_front", N: "claw_front", n: "finger_front", U: "arm_back", V: "claw_back", v: "finger_back", T: "tail1", E: "tail2", G: "tail3", I: "sting" }
};
