/** PixelPipeline: what the page does once when everything is read (boot() in studio-store.ts) → true: an effect is open already (asked for by the skeleton editor, or from before a restart) */
import { useStudioStore } from "@ui/store/studio-store";
import { followFiles } from "./stage-follow";
import { tabsBack, watchLife } from "./stage-restart";
import { LOCAL, listenToEditor, openAsked, type Ask } from "./stage-rig";

export async function startStage(): Promise<boolean> {
  listenToEditor();
  const q = new URLSearchParams(location.search), ask = Object.fromEntries(["key", "id", "act", "fx", "px"].map(k => [k, q.get(`pp-${k}`) || ""])) as unknown as Ask;
  void watchLife();
  void followFiles();
  const back = await tabsBack(), opened = ask.key && LOCAL.test(ask.px) ? await openAsked(ask) : false;
  return back || opened;
}
/** a file is open now. ?pp-ai=1: the skeleton editor sends him here to set up the AI, which both workbenches use */
export function stageStarted() { if (new URLSearchParams(location.search).has("pp-ai")) useStudioStore.getState().setActiveSection("settings"); }
