/**
 * What others change while this page is open: an AI through the MCP server, or another window. The server's side: lib/changes.mjs.
 *   follow(f) → stop()     f(change) for every change that isn't this page's own; f({ reset: true }) = nobody knows what was missed, look yourself
 *   CLIENT                 this page's name: goes along with everything it saves (util.js, rig.js), so it knows its own changes
 * One question at a time stays open at the server, and only while the page is seen: a browser has only six connections to one server for all its windows.
 */
import { CLIENT } from "./util.js";

const fans = new Set();
let running = false, cursor = null, ac = null;
const seen = () => document.visibilityState === "visible", sleep = ms => new Promise(r => setTimeout(r, ms));

async function run() {
  if (running) return;
  running = true;
  while (fans.size) {
    if (!seen()) { await new Promise(r => document.addEventListener("visibilitychange", r, { once: true })); continue; }
    ac = new AbortController();
    try {
      const r = await fetch(`/api/changes${cursor ? `?since=${encodeURIComponent(cursor)}` : ""}`, { signal: ac.signal, cache: "no-store" }), d = await r.json();
      if (!r.ok || !d.ok) { if (r.status === 404) break; throw new Error(d.error); }   // (an older server: then nobody follows anything)
      cursor = d.cursor;
      const list = [...(d.reset ? [{ reset: true }] : []), ...d.changes.filter(c => c.client !== CLIENT)];
      for (const c of list) for (const f of [...fans]) try { f(c); } catch (err) { console.error(err); }
    } catch { if (seen() && !ac.signal.aborted) await sleep(2000); }
  }
  running = false;
}
document.addEventListener("visibilitychange", () => { if (!seen()) ac?.abort(); });

export function follow(f) {
  fans.add(f);
  run();
  return () => { fans.delete(f); if (!fans.size) ac?.abort(); };
}
