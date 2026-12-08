/** Draws the cards of 换一个动作… one after the other, away from the page. In: { figure, rev } | { jobs: [{ key, … }], rev }; out: { key, rev, card | error } */
import { makeCard } from "./motion-card.js";

let fig = null, rev = "", jobs = [], on = false;

function next() {
  const j = jobs.shift();
  if (!j) { on = false; return; }
  try {
    const c = makeCard(fig, j), strip = c.strip.transferToImageBitmap();
    postMessage({ key: j.key, rev, card: { ...c, strip } }, [strip]);
  } catch (err) { postMessage({ key: j.key, rev, error: err?.message || String(err) }); }
  setTimeout(next);   // (a newer list of what is seen comes first)
}
onmessage = e => {
  const m = e.data;
  if (m.figure) { fig = m.figure; rev = m.rev; jobs = []; }
  else if (m.rev === rev) { jobs = m.jobs; if (!on && jobs.length) { on = true; next(); } }
};
