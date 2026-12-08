/**
 * The kinds of body the skeleton editor knows, each one a module in bodies/ (what it has to give: docs/体型-接口约定.md). A rig says its kind in
 * rig.json `body`; a rig that says nothing is a human. Everything else asks here: what parts are there, how is a picture cut, how does it move.
 * A new kind: write its module, put it into KINDS, and the pages show it.
 *
 *   KINDS                          in the order the page shows them, the human first
 *   kindOf(rig)                    its kind (also kindOf({ body: "slime" })); one nobody knows counts as a human, isKind(id) tells
 *   animationFor(rig, id, opts)    the template of its kind: "walk" | "idle" | "swing" | "death" → { id, fps, loop, frames }
 *   guessKind(frame)               → { id, sure, why (中文), scores: { <id>: 0 … 1 } }: which kind a standing picture shows
 */
import { look, realSize } from "./cut.js";
import { human } from "./bodies/human.js";
import { slime } from "./bodies/slime.js";
import { dragon } from "./bodies/dragon.js";
import { beast } from "./bodies/beast.js";
import { flyer } from "./bodies/flyer.js";
import { snake } from "./bodies/snake.js";
import { spider } from "./bodies/spider.js";

export const KINDS = Object.freeze([human, dragon, beast, flyer, slime, snake, spider]);

const BY_ID = new Map(KINDS.map(k => [k.id, k]));
export const isKind = id => BY_ID.has(id);
export const kindOf = rig => BY_ID.get(rig?.body) || human;
export const bodyTypeOf = rig => kindOf(rig).id;
export const animationFor = (rig, id, opts = {}) => kindOf(rig).animationFor(rig, id, opts);

/**
 * Every kind says how much a picture looks like it. Another kind than the human has to be clearly that (≥ CLEAR) and clearly more than the other
 * ones (by APART): cutting a person as a spider is worse than the other way round, and he can change it with one click. Not sure = human, and said.
 */
const CLEAR = 0.6, APART = 0.15;
export function guessKind(frame) {
  const P = look(realSize(frame).frame);
  if (P.x1 < 0) return { id: human.id, sure: false, why: "图是空的", scores: {} };
  const seen = KINDS.map(k => { let r; try { r = k.looksLike(P); } catch (err) { console.error(err); r = { score: 0, why: "" }; } return { id: k.id, score: r.score || 0, why: r.why || "" }; });
  const scores = Object.fromEntries(seen.map(s => [s.id, Math.round(100 * s.score) / 100])), man = seen[0], rest = seen.slice(1).sort((a, b) => b.score - a.score), [a, b] = rest;
  const own = seen.slice(1).find(s => s.score >= kindOf({ body: s.id }).certain);   // (two of them: the first in KINDS)
  if (own) return { id: own.id, sure: true, why: own.why, scores };
  if (a && a.score >= CLEAR && a.score - (b?.score || 0) >= APART) return { id: a.id, sure: true, why: a.why, scores };
  const sure = man.score >= 0.3 && (!a || a.score < 0.35);
  return { id: human.id, sure, why: sure ? man.why : a && a.score >= 0.35 ? `也有点像「${kindOf({ body: a.id }).name}」` : "看不出是哪一种", scores };
}
