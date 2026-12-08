/**
 * Work on a character that takes a while and writes at its end (baking, an AI's change): clearing its skeleton in the middle would leave half of it.
 *   during(id, text, make) → what make() gives     busyWith(id) → the text (中文) of what is going on, or null
 */
const now = new Map();

export async function during(id, text, make) {
  if (!id) return make();
  const list = now.get(id) || [], me = { text };
  now.set(id, [...list, me]);
  try { return await make(); } finally { const rest = now.get(id).filter(x => x !== me); if (rest.length) now.set(id, rest); else now.delete(id); }
}

export const busyWith = id => now.get(id)?.[0].text || null;
