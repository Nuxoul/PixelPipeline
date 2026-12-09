/** PixelPipeline: the keys of the page, before upstream's own (App.tsx). → true: it was for here, or nothing is to happen. The list for him is in files-windows.tsx */
import { useStudioStore } from "@ui/store/studio-store";
import { windowOpen } from "@ui/pp/files-ask";
import { renameNodeBox } from "@ui/pp/files-Dock";
import { openKeys } from "@ui/pp/files-windows";

export function ppKeys(e: KeyboardEvent): boolean {
  const s = useStudioStore.getState(), k = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey, el = e.target as HTMLElement | null, typing = Boolean(el?.closest?.("input, textarea, select, [contenteditable]")), is = (f: () => unknown) => { e.preventDefault(); if (!e.repeat) void f(); return true; };
  if (e.defaultPrevented || e.isComposing) return true;
  if (ctrl && k === "s") return is(() => s.saveActiveNow());   // (also while he is typing: never the browser's own)
  if (windowOpen()) { if (k === "escape") [...document.querySelectorAll<HTMLElement>(".v2-modal-backdrop")].at(-1)?.click(); return true; }   // (ours close themselves)
  if (typing) return false;
  if (e.key === "?") return is(openKeys);
  if (s.activeSection !== "workbench" || !s.activePath) return false;
  const picked = s.selectedNodeIds;
  if (k === " " && el?.closest?.("button, a, summary")) return true;   // the key presses that button
  if (ctrl && k === "y") return is(() => s.redo());
  if (ctrl && k === "a") return is(() => s.setSelection(s.tabs.find(t => t.path === s.activePath)!.file.graph.nodes.map(n => n.id)));
  if (ctrl && k === "d") return is(() => { const made: string[] = []; for (const id of picked) { s.duplicateNode(id); made.push(...useStudioStore.getState().selectedNodeIds); } if (made.length) s.setSelection(made); });
  if (ctrl || e.altKey) return false;
  if (k === "f2") return is(() => picked.length === 1 && renameNodeBox(picked[0]));
  if (e.shiftKey && k === "l") return is(() => s.autoLayoutNodes());
  if (e.shiftKey && k === "f") return is(() => window.dispatchEvent(new CustomEvent("vfx-fit-canvas")));
  if (k === "b") return is(() => { for (const id of picked) s.toggleBypass(id); });
  if (k === "escape" && picked.length) return is(() => s.setSelection([]));
  return false;
}
