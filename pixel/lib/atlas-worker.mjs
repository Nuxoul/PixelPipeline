/** The worker of one 合批 (lib/atlas-job.mjs): { add } … { finish } → { say } … { added } … { done } | { error } */
import { parentPort } from "node:worker_threads";
import { atlasBuilder, helpers } from "./atlas-build.mjs";

let last = 0, step = "";
const say = x => { const t = Date.now(); if (x.step !== step || t - last > 250 || x.i === x.n) { step = x.step; last = t; parentPort?.postMessage({ say: x }); } };
const help = await helpers(), b = atlasBuilder(say, () => false, help);
let added = 0;
parentPort?.on("message", async m => {
  try {
    if (m.add) { await b.add(m.add); parentPort?.postMessage({ added: ++added }); return; }
    if (m.finish) { const r = await b.finish(m.finish); await help?.close(); parentPort?.postMessage({ done: r }); }
  } catch (err) { parentPort?.postMessage({ error: err?.message || String(err) }); }
});
parentPort?.postMessage({ up: true });
