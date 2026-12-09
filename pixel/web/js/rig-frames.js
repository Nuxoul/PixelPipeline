/**
 * Frames as things, in the skeleton editor: picking several (Ctrl, Shift, Ctrl+A), Delete, Ctrl+C / V / D, the menu of the right click, dragging several at once.
 * Copied frames can be put into another action, or into another character with the same kind of body. Effects are copied on their own (rig-fx.js): Ctrl+V puts down what was
 * copied last. Nothing picked = the frame that is open. Every change is one step of undo; effects go along with their frames (FXT.framesChanged).
 * rig.js calls createFrames(R).
 */
import { toast } from "./util.js";
import { openMenu } from "./things.js";

const MOST = 120;
let clip = null;   // { body, name, poses, count }: stays when another character is opened

export function createFrames(R) {
  let S = null, picked = new Set(), of = null, last = null;
  const open = s => { S = s; picked = new Set(); of = s.act; last = null; };
  const fresh = () => { const n = R.frameCount(); if (of !== S.act) { picked.clear(); of = S.act; last = null; } for (const i of [...picked]) if (i >= n) picked.delete(i); };
  /** what a command is about */
  const about = () => { fresh(); return picked.size ? [...picked].sort((a, b) => a - b) : [S.frame]; };
  const words = l => (l.length > 1 ? `${l.length} 帧` : `第 ${l[0] + 1} 帧`);
  const none = () => { if (!picked.size) return false; picked.clear(); R.markFrame(S.frame); return true; };
  const pick = l => { picked = new Set(l); of = S.act; R.markFrame(S.frame, true); };

  /** a click on a small picture */
  function click(i, e) {
    fresh();
    if (S.mode === "slice") { R.selectFrame(i); return; }
    if (e?.shiftKey) { const a = last ?? S.frame, all = e.ctrlKey || e.metaKey ? new Set(picked) : new Set(); for (let k = Math.min(a, i); k <= Math.max(a, i); k++) all.add(k); picked = all; R.markFrame(S.frame); return; }
    if (e?.ctrlKey || e?.metaKey) { if (!picked.size && i !== S.frame) picked.add(S.frame); if (!picked.delete(i)) picked.add(i); last = i; R.markFrame(S.frame); return; }
    picked.clear(); last = i;
    R.unselectFx();   // (what Ctrl+C and Delete are about now: the frame)
    R.selectFrame(i);
  }
  const mark = (t, i) => t.classList.toggle("picked", of === S?.act && picked.has(i));

  function copy() {
    const l = about(), f = R.framesOf();
    clip = { body: R.K().id, name: R.K().name, poses: l.map(i => structuredClone(f[i])) };
    R.copied("frames");
    toast(`${words(l)}复制好了。到别的帧（别的动作也行）点「贴姿势」就换成它，按 Ctrl+V 就放在它后面`, "ok");
  }
  function fits() {
    if (!clip) return false;
    if (clip.body !== R.K().id) { toast(`复制的是「${clip.name}」的姿势，贴不到「${R.K().name}」身上`, "err"); return false; }
    return true;
  }
  /** behind frame `at`, and picked */
  function insert(poses, at) {
    if (R.frameCount() + poses.length > MOST) { toast(`一个动作最多 ${MOST} 帧`, "err"); return false; }
    R.setPlaying(false);
    if (S.mode !== "pose") R.setMode("pose");
    R.edit(() => { const f = R.ownFrames(); poses.forEach((p, k) => { f.splice(at + 1 + k, 0, structuredClone(p)); R.fxFrames({ insert: at + 1 + k }, f.length - 1); }); S.frame = at + 1; });
    if (poses.length > 1) pick(poses.map((_, k) => at + 1 + k)); else { picked.clear(); R.markFrame(S.frame, true); }
    return true;
  }
  const paste = () => { if (fits()) insert(clip.poses, Math.max(...about())); };
  /** the copied pose in place of this frame's */
  function over() {
    if (!fits()) return;
    const l = about();
    R.setPlaying(false);
    R.edit(() => { const f = R.ownFrames(); l.forEach((i, k) => { f[i] = structuredClone(clip.poses[k % clip.poses.length]); }); });
    toast(`${words(l)}换成复制的姿势了`, "ok");
  }
  const twice = () => { const l = about(), f = R.framesOf(); insert(l.map(i => f[i]), Math.max(...l)); };
  function remove() {
    const l = about(), n = R.frameCount();
    if (l.length >= n) { toast(n === 1 ? "只剩这一帧了，不能删" : "至少要留一帧"); return; }
    R.setPlaying(false);
    R.edit(() => { const f = R.ownFrames(); for (const i of [...l].reverse()) { f.splice(i, 1); R.fxFrames({ remove: i }, f.length + 1); } S.frame = Math.min(l[0], f.length - 1); });
    picked.clear(); R.markFrame(S.frame, true);
    if (l.length > 1) toast(`删掉了 ${l.length} 帧，按 Ctrl+Z 回来`, "ok");
  }
  /** picked up at `from`, put down at `to`: all picked ones when it is one of them */
  function move(from, to) {
    fresh();
    const l = picked.has(from) && picked.size > 1 ? about() : [from], n = R.frameCount();
    if (l.length === 1) { picked.clear(); R.moveFrame(from, to); return; }
    if (l.includes(to)) return;
    const rest = Array.from({ length: n }, (_, i) => i).filter(i => !l.includes(i)), at = rest.indexOf(to) + (to > from ? 1 : 0), order = [...rest.slice(0, at), ...l, ...rest.slice(at)];
    R.setPlaying(false);
    R.edit(() => {
      const f = R.ownFrames(), now = Array.from({ length: n }, (_, i) => i);
      // one after the other, so that the effects can follow each
      order.forEach((v, i) => { const j = now.indexOf(v); if (j === i) return; now.splice(i, 0, ...now.splice(j, 1)); f.splice(i, 0, ...f.splice(j, 1)); R.fxFrames({ move: [j, i] }, n); });
      S.frame = at;
    });
    pick(l.map((_, k) => at + k));
  }

  function menu(i, e) {
    e.preventDefault();
    if (S.mode === "slice") return;
    fresh();
    if (!picked.has(i)) { picked.clear(); R.selectFrame(i); }
    const l = about(), n = l.length > 1 ? ` ${l.length} 帧` : "", ok = clip && clip.body === R.K().id;
    openMenu(e.clientX, e.clientY, [
      { label: `复制${n}`, icon: "copy", key: "Ctrl+C", act: "frame-copy", run: copy },
      { label: ok ? `粘贴 ${clip.poses.length > 1 ? `${clip.poses.length} 帧` : ""}到后面`.replace("  ", " ") : "粘贴到后面", icon: "plus", key: "Ctrl+V", act: "frame-paste", off: !ok, run: paste },
      { label: "换成复制的姿势", icon: "refresh", act: "frame-over", off: !ok, run: over },
      { label: `再来一份${n}`, icon: "layers", key: "Ctrl+D", act: "frame-twice", run: twice },
      null,
      { label: "全选", icon: "checkSquare", key: "Ctrl+A", act: "frame-all", run: all },
      null,
      { label: `删除${n}`, icon: "trash", key: "Delete", act: "frame-remove", danger: true, off: l.length >= R.frameCount() ? "至少要留一帧" : false, run: remove }
    ]);
  }
  const all = () => pick(Array.from({ length: R.frameCount() }, (_, i) => i));

  /** Ctrl + a letter (after the effects had their turn) → true = it was for here */
  function ctrl(e, k) {
    if (e.shiftKey || S.mode === "slice" || S.live) return false;
    if (k === "c" && !String(window.getSelection() || "")) { copy(); return true; }
    if (k === "v" && clip) { if (!e.repeat) paste(); return true; }
    if (k === "d") { if (!e.repeat) twice(); return true; }
    if (k === "a") { all(); return true; }
    return false;
  }
  function key(e, k) {
    if (S.mode !== "pose") return false;
    if (k === "delete" || k === "backspace") { e.preventDefault(); if (!e.repeat) remove(); return true; }
    if (k === "escape" && none()) { e.preventDefault(); return true; }
    return false;
  }
  /** the frames he picked in the strip (sorted), null when he picked none */
  const pickedList = () => { fresh(); return picked.size ? [...picked].sort((a, b) => a - b) : null; };
  return { pickedList, open, click, mark, menu, ctrl, key, move, remove, twice, copy, over, canPaste: () => Boolean(clip) && clip.body === R.K().id, count: () => (S ? about().length : 0), none };
}
