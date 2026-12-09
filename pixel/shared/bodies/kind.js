/**
 * kind(spec) → a kind of body, complete: what a module doesn't say itself is filled in here. What the fields mean: docs/体型-接口约定.md.
 * Besides: label { <part>: its number }, info Map(part → { ...part, v: its number }), jointOf { <part>: the joint it turns around }.
 */
import { cleanedLabels, pieceAt } from "../cut.js";

export const TEMPLATE_IDS = Object.freeze(["walk", "idle", "swing", "death"]);

export function kind(spec) {
  const z = [-1, ...spec.parts.map(p => p.z)], k = {
    hands: false, gripJoint: null, pics: 1, pics: 1, fields: {}, drag: {}, net: null, first: spec.root,
    /** parts that keep their direction when the root turns, if he wants: { text, title, parts(rig) → [ids] } */
    stays: null,
    /** before anything that guesses; loads a net if there is one. note(): what to tell him when that failed */
    ready: async () => {}, note: () => null, cutVersion: () => k.version,
    cleanLabels: (frame, labels, joints = null) => cleanedLabels(frame, labels, spec.parts.length, () => k.guessLabels(frame, joints)),
    pieceAt: (frame, labels, at, to) => pieceAt(frame, labels, at, to, z),
    /** he painted: joints that go with it. (frame, labels before, labels now, joints, theirs(id) = is that joint the program's?) → { <joint>: point } */
    follow: () => ({}),
    /** the template as it was before (rig.json anims.*.v < templateVersion), to tell saved actions nobody changed; null = none */
    oldAnimationFor: () => null,
    /** may frame i of n of a template be off the ground? */
    inAir: () => false,
    looksLike: () => ({ score: 0, why: "" }),
    /** a score from here on is only ever given to its own kind (measured against all others): then nobody else's score counts */
    certain: 2,
    ...spec
  };
  k.label = Object.freeze(Object.fromEntries(spec.parts.map((p, i) => [p.id, i + 1])));
  k.info = new Map(spec.parts.map((p, i) => [p.id, { ...p, v: i + 1 }]));
  k.jointOf = Object.freeze(Object.fromEntries(spec.joints.filter(j => j.part).map(j => [j.part, j.id])));
  return Object.freeze(k);
}
