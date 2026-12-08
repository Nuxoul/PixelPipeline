/**
 * clear_skeleton: a character's skeleton away, and back. The work is done in pixel/lib/mcp-clear.mjs (docs/清除骨骼.md).
 */
import { no, change, one, WHO, obj } from "./common.mjs";

const yes = description => ({ type: "boolean", description }), names = l => l.map(n => `"${one(n)}"`).join(", ");

export const CLEAR_TOOLS = [
  {
    name: "clear_skeleton", description: "Removes a character's whole skeleton: parts, joints, poses, effects on its actions. The character, its standing picture and drawn animations stay. It goes into a trash, restore brings the last one back. 清除骨骼 / 恢复骨骼。",
    inputSchema: obj({ character: WHO, baked_too: yes("also the animations baked from it"), restore: yes("instead: bring back the one cleared last"), replace: yes("with restore, when there is a new skeleton: that one goes into the trash") }, ["character"]),
    async run(s, a, signal) {
      if (a.restore) {
        const r = await change(s, "restore_rig", a.character, { replace: a.replace === true }, signal).catch(err => { throw err.body?.exists ? no(`"${one(a.character)}" has got a new skeleton since. Nothing was changed. "replace": true puts that one into the trash and brings the old one back.`) : err; });
        return `Done, "${r.name}": the skeleton (${r.body_name}) is back${r.replaced ? ", the newer one is in the trash" : ""}.${r.left.length ? ` Not brought back, there are other frames now: ${names(r.left)} (bake makes them again).` : ""} To take it back: undo_last.`;
      }
      const r = await change(s, "clear_rig", a.character, { baked: a.baked_too === true }, signal);
      return `Done, "${r.name}" has no skeleton any more.${r.edited.length ? ` Poses the user had made himself were in ${names(r.edited)}: tell him.` : ""}${r.effects ? ` ${r.effects} effects on its actions went with it.` : ""}${r.baked.length ? ` Baked animations removed: ${names(r.baked)}.` : r.stay.length ? ` Baked animations that stay: ${names(r.stay)}.` : ""}\nA new one: cut_skeleton. To get this one back: undo_last, or clear_skeleton with "restore".`;
    }
  }
];
