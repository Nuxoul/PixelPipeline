/**
 * What all tool files of the MCP server share (tools.mjs, tools-character.mjs, tools-clear.mjs, tools-rest.mjs).
 *   no(text)             an error the other AI is meant to read
 *   change(s, what, who, body, signal)   a change to a character through /api/mcp/<what>, with what it saw last
 *   str / obj / WHO / ACT / READ         the words of the input schemas
 */
export const no = message => Object.assign(new Error(message), { expected: true });

/** a change to a character. He changed it since the AI looked → what to do */
export async function change(s, what, who, body, signal) {
  const { id } = await s.pixel(`/api/mcp/who?${q({ who })}`, { signal }), base = s.seen.get(id);
  try { return s.saw(await s.pixel(`/api/mcp/${what}`, { body: { who: id, ...body, ...(base ? { base } : {}) }, signal })); } catch (err) {
    if (err.body?.changed && err.body.rev === null) { s.seen.delete(id); throw no("The user has cleared the skeleton of this character since you last looked. Nothing was changed. If he wants a new one: cut_skeleton. To bring the old one back, when he asks for it: clear_skeleton with \"restore\"."); }
    if (err.body?.changed) throw no(`${err.message}. Nothing was changed. The user (or another program) saved this character after you last looked at it: call get_character or look again, check that your change still fits, then repeat it.`);
    throw err;
  }
}

export const q = o => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== "")).toString();
export const parsed = v => { if (typeof v !== "string") return v; try { return JSON.parse(v.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, "")); } catch { throw no("The motion isn't valid JSON. Pass the script as an object."); } };

/** effects are named by him, too */
export const one = s => String(s ?? "").replace(/[\s\u0000-\u001f\u007f-\u009f\u2028\u2029"]+/g, " ").trim().slice(0, 60);
export const str = description => ({ type: "string", description }), WHO = str("name or id"), ACT = str("id or name, e.g. attack"), obj = (properties, required = []) => ({ type: "object", properties, ...(required.length ? { required } : {}) }), READ = { readOnlyHint: true };
