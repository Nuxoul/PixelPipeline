/**
 * The kinds of body the automatic cut knows, as data: what the net (seer.js) tells apart (parts in the order of the labels, 1 = the first)
 * and which joints it shows. A weights file names the kind it was trained for and repeats these lists, and only fits when they are equal.
 * A rig says its kind in rig.json `body`; a rig that says nothing is a human.
 */
export const BODIES = Object.freeze({
  human: Object.freeze({
    name: "人",
    parts: Object.freeze(["cape", "arm_back_upper", "arm_back_lower", "leg_back_upper", "leg_back_lower", "torso", "leg_front_upper", "leg_front_lower", "head", "arm_front_upper", "arm_front_lower", "skirt", "held"]),
    joints: Object.freeze(["neck", "waist", "shoulder_front", "elbow_front", "hand_front", "shoulder_back", "elbow_back", "hand_back", "hip_front", "knee_front", "hip_back", "knee_back"])
  })
});
export const bodyTypeOf = rig => (rig?.body && Object.hasOwn(BODIES, rig.body) ? rig.body : "human");
