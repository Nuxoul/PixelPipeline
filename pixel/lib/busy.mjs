/**
 * Work on a character that takes a while and writes at its end (baking, an AI's change): clearing its skeleton in the middle would leave half of it.
 *   during(id, text, make) → what make() gives     busyWith(id) → the text (中文) of what is going on, or null
 *   quiet(id)   the pages bake by themselves (ready.mjs, its text is QUIET), nobody should be told to come back later because of it: waits until that is over, at most 20 seconds
 */
const now = new Map();
export const QUIET = "正在更新动画";

export async function during(id, text, make) {
  if (!id) return make();
  const list = now.get(id) || [], me = { text };
  now.set(id, [...list, me]);
  try { return await make(); } finally { const rest = now.get(id).filter(x => x !== me); if (rest.length) now.set(id, rest); else now.delete(id); }
}

export const busyWith = id => now.get(id)?.[0].text || null;
export async function quiet(id) { for (let t = 0; t < 20000 && busyWith(id) === QUIET; t += 50) await new Promise(r => setTimeout(r, 50)); }
