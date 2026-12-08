/**
 * Something drawn in a hand on the standing picture (parts `held`, `held_front`), and a weapon of the library in the same hand: never both.
 *   isThing(id)               is this part something in a hand?
 *   nearThing(rig)            the one in the near hand, where a weapon of the library goes, or null
 *   withWeapon(rig, weapon)   the figure as it is shown, moved and baked: with a weapon of the library the drawn one in that hand is put away. What is in the far hand stays.
 * The skeleton itself keeps the part: without the weapon it is there again. Used by the page (web/js/rig.js) and by baking (lib/rig-routes.mjs), so both show the same.
 */
export const isThing = id => id === "held" || id === "held_front";
export const nearThing = rig => (rig?.parts || []).find(p => isThing(p.id) && p.parent === "arm_front_lower") || null;
export function withWeapon(rig, weapon) {
  const t = weapon && nearThing(rig);
  return t ? { ...rig, parts: rig.parts.filter(p => p !== t) } : rig;
}
