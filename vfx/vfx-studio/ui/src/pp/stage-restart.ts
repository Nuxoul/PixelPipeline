/**
 * PixelPipeline: 工作台有更新，重启才生效, on this page. How it works: pixel/shared/life.js, which the server hands out as /pp-shared/life.js; without it (this folder alone) nothing
 * happens. Effects are saved by themselves; here that is done before a restart. The open tabs come back after loading the page again.
 */
import { useStudioStore } from "@ui/store/studio-store";
import { saveAll, unsaved } from "./stage-save";
import { tr } from "./texts-stage";
import "./stage.css";

const TABS_SS = "pp.tabs";
let touched = false;
for (const e of ["pointerdown", "keydown"]) document.addEventListener(e, () => { touched = true; }, true);

const shown = (e: Element) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden";
/** a window is open: the curve editor, the sketch pad, an export … */
const windowOpen = () => [...document.querySelectorAll('[class*="modal"], [class*="backdrop"], dialog[open]')].some(e => !e.closest(".life-ask") && shown(e) && getComputedStyle(e).position === "fixed");

interface Question { title: string; text: string; yes: string; danger?: boolean }
const ask = ({ title, text, yes, danger }: Question) => new Promise<boolean>(resolve => {
  const el = (tag: string, cls: string, ...kids: Array<Node | string>) => { const e = document.createElement(tag); e.className = cls; e.append(...kids); return e; };
  const no = el("button", "v2-btn", tr("notNow")), ok = el("button", `v2-btn ${danger ? "danger" : "lime"}`, yes), m = el("div", "life-ask", el("div", "life-ask-box", el("b", "", title), el("div", "", text), el("div", "life-ask-foot", no, ok)));
  ok.dataset.act = "life-yes";
  const end = (v: boolean) => { m.remove(); window.removeEventListener("keydown", esc, true); resolve(v); }, esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); end(false); } };
  no.addEventListener("click", () => end(false));
  ok.addEventListener("click", () => end(true));
  window.addEventListener("keydown", esc, true);
  document.body.append(m);
  ok.focus();
});

/** the tabs from before the page was loaded again → true when they are open */
export async function tabsBack(): Promise<boolean> {
  let was: { paths?: string[]; active?: string } | null = null;
  try { was = JSON.parse(sessionStorage.getItem(TABS_SS) || "null"); } catch { /* none */ }
  sessionStorage.removeItem(TABS_SS);
  if (!was?.paths?.length) return false;
  for (const p of was.paths) await useStudioStore.getState().openFile(p).catch(() => null);
  const s = useStudioStore.getState();
  if (was.active && s.tabs.some(t => t.path === was!.active) && s.activePath !== was.active) s.switchTab(was.active);
  return useStudioStore.getState().tabs.length > 0;
}

export async function watchLife() {
  let life: any;
  try { life = await import(/* @vite-ignore */ "/pp-shared/life.js" as string); } catch { return; }
  life.startLife({
    info: "/api/pp/info", restart: "/api/pp/restart", btn: { all: "v2-btn sm", primary: "pp-go", ghost: "pp-quiet" }, ask, toast: (t: string) => useStudioStore.getState().showToast(t),
    put: (box: HTMLElement) => document.body.append(box),
    untouched: () => !touched,
    inHand() {
      if (windowOpen()) return { what: tr("handWindow") };
      if (useStudioStore.getState().activeSection === "settings") return { what: tr("handSettings") };
      if ([...document.querySelectorAll("textarea")].some(t => t.value.trim() && shown(t))) return { what: tr("handText") };
      return unsaved().length ? { what: tr("handSaving"), quiet: true, save: saveAll } : null;
    },
    load() {
      const s = useStudioStore.getState();
      sessionStorage.setItem(TABS_SS, JSON.stringify({ paths: s.tabs.map(t => t.path), active: s.activePath }));
      location.reload();
    }
  });
}
