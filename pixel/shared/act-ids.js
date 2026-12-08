/**
 * The ids of a character's actions (act5, act6 …). Pictures (char/cell_<id>_…) and the skeleton's poses are kept under the id, so one that was ever used must not come
 * back: a new action would show the pictures of an old one, two with the same id would share them.
 *   actNumber(ids)            the highest number in act<number> among them, 0 = none
 *   freshAct(used, last)      → { id, last }: never used before. last: the highest one given so far (saved with the character, so that deleted ones count too)
 *   freeAct(id, used)         the id he typed, with a number when another action has it
 */
export const actNumber = ids => Math.max(0, ...[...ids].map(i => +(/^act(\d{1,6})$/.exec(String(i))?.[1] || 0)));
export function freshAct(used, last = 0) { const n = Math.max(actNumber(used), last || 0, used.size ?? used.length) + 1; return { id: `act${n}`, last: n }; }
export function freeAct(id, used) { const all = new Set(used); if (!all.has(id)) return id; const stem = id.replace(/_\d{1,4}$/, ""); for (let n = 2; ; n++) if (!all.has(`${stem}_${n}`)) return `${stem}_${n}`; }
