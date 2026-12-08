/**
 * Who changed what: so that an open page follows when another AI (MCP) or another window changed a character, and nobody overwrites what he hasn't seen.
 * Contract: docs/MCP-接口约定.md, section 2. Kept in memory, the last 200 changes since the server started.
 *   GET /api/changes                 { ok, cursor, changes: [] }   at once: where we are now
 *   GET /api/changes?since=<cursor>  waits until there is something new (at most 25 seconds), → { ok, cursor, changes: [change], reset? }
 *                                    reset: true = the server was started again (or it is too long ago): read everything again
 *   change   { n, at, by: "mcp" | "page", client, id (character, null = not about one), name, what: "rig" | "action" | "effects" | "bake" | "motion" | "effect" | "asset" | "actions" | "cells" (cells: their keys) | "undo" | "clear" (no skeleton any more) | "restore",
 *              act, actName, text (中文, what to tell him), rev (the skeleton's, after it), undo (number for POST /api/mcp/undo, null = can't be) }
 *   client   what the page sent as header X-PP-Client when it saved: it knows its own changes by that
 */
import { randomBytes } from "node:crypto";

const BOOT = randomBytes(4).toString("hex"), KEEP = 200, WAIT_MS = 25000;
const log = [], waiting = new Set();
let n = 0;

const cursor = () => `${BOOT}.${n}`;

export function noteChange(c) {
  const e = { n: ++n, at: new Date().toISOString(), by: "page", client: null, id: null, name: "", what: "rig", act: null, actName: null, text: "", rev: null, undo: null, ...c };
  log.push(e);
  if (log.length > KEEP) log.shift();
  for (const w of [...waiting]) w();
  return e;
}

/** the last change of a character that led to this rev → { by, text } or null (from before the server started) */
export const whoMade = (id, rev) => log.findLast(c => c.id === id && c.rev === rev) || null;

export function handleChangesApi(req, res, url, { sendJson }) {
  const since = url.searchParams.get("since"), [boot, at] = String(since || "").split("."), from = Number(at);
  if (!since) { sendJson(res, 200, { ok: true, cursor: cursor(), changes: [] }); return; }
  if (boot !== BOOT || !Number.isInteger(from) || from > n || (log.length && from < log[0].n - 1)) { sendJson(res, 200, { ok: true, cursor: cursor(), changes: [], reset: true }); return; }
  const answer = () => { done(); if (!res.destroyed) sendJson(res, 200, { ok: true, cursor: cursor(), changes: log.filter(c => c.n > from) }); };
  const timer = setTimeout(answer, WAIT_MS), done = () => { clearTimeout(timer); waiting.delete(answer); };
  if (n > from) { answer(); return; }
  waiting.add(answer);
  res.on("close", done);
}
