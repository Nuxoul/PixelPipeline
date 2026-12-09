/**
 * PixelPipeline: saving an open effect.
 *   saveTab(path)   now → is it on the disk. One after the other for each file; what he changes meanwhile stays "not saved" and is saved by the next one
 *   saveAll()       everything that isn't saved yet (he leaves the window, a restart) → did it all work
 *   cancelSave(path)  the timer of an old name must not bring the old file back
 * A file is saved before it is renamed or moved, so that nothing of what he did a moment ago is missing under the new name.
 */
import { getHostBridge } from "@ui/bridge/index";
import { useStudioStore } from "@ui/store/studio-store";
import i18n from "@ui/i18n";
import type { OpenTab } from "@ui/types/studio";

const running = new Map<string, Promise<boolean>>();
const tabOf = (path: string) => useStudioStore.getState().tabs.find(t => t.path === path) || null;
const patch = (path: string, f: (t: OpenTab) => Partial<OpenTab>) => useStudioStore.setState(s => ({ tabs: s.tabs.map(t => (t.path === path ? { ...t, ...f(t) } : t)) }));

export function saveTab(path: string): Promise<boolean> {
  const before = running.get(path);
  if (before) return before.then(() => (tabOf(path)?.dirty ? saveTab(path) : true));
  const run = (async () => {
    const tab = tabOf(path);
    if (!tab) return true;
    const file = tab.file;
    patch(path, () => ({ saveState: "saving" }));
    try {
      await getHostBridge().writeFile(path, file);
      patch(path, t => (t.file === file ? { dirty: false, saveState: "saved" } : { dirty: true, saveState: "dirty" }));
      return true;
    } catch (err) {
      console.error("[save] failed", err);
      patch(path, () => ({ saveState: "error" }));
      useStudioStore.getState().showToast(i18n.t("store.toastSaveFailed"));
      return false;
    }
  })().finally(() => { running.delete(path); });
  running.set(path, run);
  return run;
}

export const unsaved = () => useStudioStore.getState().tabs.filter(t => t.dirty || running.has(t.path));
export const saveAll = async () => (await Promise.all(unsaved().map(t => saveTab(t.path)))).every(Boolean);
export const saveUnder = (path: string) => Promise.all(unsaved().filter(t => t.path === path || t.path.startsWith(`${path}/`)).map(t => saveTab(t.path)));
