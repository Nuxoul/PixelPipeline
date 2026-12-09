/**
 * The skeleton editor saves by itself (docs/新界面-约定.md): WAIT ms after his last change, never while something is dragged, painted or typed into a box. Ctrl+S: at once.
 * What is never done: saving over somebody else's version. Every save says which version it belongs to (base: rev in rig.js save()); when the disk has another one, saving stops
 * until he has chosen (rig-follow.js), and everything he changes meanwhile stays here.
 * The workbench doesn't answer: tried again after 2, 4, 8 … 30 seconds; the bar says so.
 * A draft (localStorage, one for each character): what wasn't on the disk when the window was closed, or when saving failed. At the next opening it is put back when the skeleton is
 * still the one it was made on; otherwise he is asked (R.draftLine).
 * Opening a character never saves anything: only edits (and undo) make a document that differs from S.saved. New templates and better cuts are therefore on the disk only together
 * with his next change, and only for actions he never changed by hand; his own frames and cuts change only when he clicks.
 * rig.js calls createSave(R): open(S), touch() after every change, flush() → is everything on the disk
 */
import { toast } from "./util.js";

const WAIT = 700, AGAIN = [2000, 4000, 8000, 15000, 30000], KEEP = 8, LS = "pp.rig.draft.", MAX = 1500000;
const sleep = ms => new Promise(r => setTimeout(r, ms));

export function createSave(R) {
  let S = null, root = null, timer = 0, typing = null, failed = 0, flushing = null;

  function open(s, el) {
    close();
    S = s; root = el; failed = 0;
    // a number is being typed: it counts when he is done (change), so until then nothing is saved
    root.addEventListener("input", onInput, true);
    for (const t of ["change", "focusout"]) root.addEventListener(t, doneTyping, true);
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onHide);
    show();
  }
  function close() {
    clearTimeout(timer); timer = 0; typing = null;
    if (root) { root.removeEventListener("input", onInput, true); for (const t of ["change", "focusout"]) root.removeEventListener(t, doneTyping, true); }
    document.removeEventListener("visibilitychange", onHide);
    window.removeEventListener("pagehide", onHide);
    S = root = null;
  }
  const onInput = e => { if (e.target.matches?.("input[type=number], input[type=text], input:not([type]), textarea")) typing = e.target; };
  const doneTyping = e => { if (typing === e.target) { typing = null; touch(); } };
  /** the window goes out of sight (another tab, closed): don't wait for the timer */
  function onHide() { if (S?.doc && document.visibilityState === "hidden" && R.dirty() && !inHand() && !R.clash()) save(); }

  /** something that must not be cut in two */
  const inHand = () => Boolean(S.live || S.drag || S.busy || (typing && typing.isConnected));

  function plan(ms) { clearTimeout(timer); timer = setTimeout(tick, ms); }
  /** he changed something (or undid it) */
  function touch() {
    if (!S?.doc) return;
    show();
    if (R.dirty()) plan(failed ? Math.min(AGAIN[0], AGAIN[failed - 1]) : WAIT); else { clearTimeout(timer); timer = 0; }
  }
  async function tick() {
    timer = 0;
    const s = S;
    if (!s?.doc || !R.dirty() || R.clash()) return;
    if (inHand() || s.saving) { plan(250); return; }
    await save();
  }
  /** once, now → is it on the disk */
  async function save() {
    const s = S, ok = await R.save({ quiet: failed > 0 });
    if (S !== s) return ok;
    if (ok) { if (failed) toast("连上了，改动都存好了", "ok"); failed = 0; drop(s.id); if (R.dirty()) plan(WAIT); } else if (!R.clash() && !s.saving) { failed = Math.min(failed + 1, AGAIN.length); draft(); plan(AGAIN[failed - 1]); } else if (R.clash()) draft();
    show();
    return ok;
  }
  /** everything on the disk, whatever it takes → false = it isn't (somebody else's version, no answer) */
  function flush() {
    if (flushing) return flushing;
    flushing = (async () => {
      const s = S;
      for (let i = 0; s?.doc && S === s && i < 200; i++) {
        if (s.saving) { await sleep(50); continue; }
        // a typed number is taken before everything else
        if (typing?.isConnected) { const t = typing; typing = null; t.blur(); }
        if (s.live && !s.drag) R.endLive();
        if (!R.dirty()) return true;
        if (R.clash()) return false;
        clearTimeout(timer); timer = 0;
        if (!(await save()) && !s.saving) return false;
      }
      return S === s && !R.dirty();
    })().finally(() => { flushing = null; });
    return flushing;
  }
  /** Ctrl+S */
  async function now() {
    if (!S?.doc || R.clash()) { if (S && R.clash()) toast("先在上面选一下用哪边的", "err"); return; }
    if (!R.dirty() && !typing && !S.live) { R.say("saved", "都存好了"); return; }
    if (await flush()) R.say("saved", "存好了");   // (said in the bar: a message would cover the frames each time)
  }

  /** what the bar says: "saved" | "saving" | "dirty" | "error" */
  function state() {
    if (!S?.doc) return "saved";
    if (R.clash()) return "error";
    if (S.saving) return "saving";
    return !R.dirty() ? "saved" : failed ? "error" : "dirty";
  }
  const TEXT = { saved: "已自动保存", saving: "正在保存…", dirty: "马上自动保存" };
  function show() { if (S) { const k = state(); R.say(k, k !== "error" ? TEXT[k] : R.clash() ? "停下了，先选用哪边的" : "没存上，正在再试"); } }

  // ─── the draft ───────────────────────────────────────────────────────────────

  const all = () => Object.keys(localStorage).filter(k => k.startsWith(LS));
  /** (called while the window closes: everything in here happens at once) */
  function draft() {
    if (!S?.doc || !S.rev || !R.dirty()) return false;
    const text = JSON.stringify({ rev: S.rev, at: Date.now(), doc: R.docKey(), pics: R.draftPics() });
    if (text.length > MAX) return false;
    try { localStorage.setItem(LS + S.id, text); } catch { for (const k of all()) if (k !== LS + S.id) localStorage.removeItem(k); try { localStorage.setItem(LS + S.id, text); } catch { return false; } }
    const old = all().map(k => [k, at(k)]).sort((a, b) => b[1] - a[1]).slice(KEEP);
    for (const [k] of old) localStorage.removeItem(k);
    return true;
  }
  const at = k => { try { return JSON.parse(localStorage.getItem(k)).at || 0; } catch { return 0; } };
  const drop = id => localStorage.removeItem(LS + id);
  /** what was left over of this character: { rev, at, doc (a string), pics } or null */
  function left(id) { try { const d = JSON.parse(localStorage.getItem(LS + id)); return d && typeof d.doc === "string" ? d : null; } catch { return null; } }

  /** the window is being closed or loaded again: true = he has to be asked, what he did can't be kept in any way */
  function closing() {
    if (!S?.doc) return false;
    if (S.busy) return true;
    if (typing?.isConnected) typing.blur();
    if (S.live) R.endLive();
    if (!R.dirty()) return false;
    const kept = draft();
    if (!R.clash() && !S.saving) R.save({ quiet: true });   // (often it still gets through; the draft is compared with the disk next time)
    return !kept;
  }

  return { open, close, touch, flush, now, state, show, left, drop, closing, failed: () => failed > 0 };
}
