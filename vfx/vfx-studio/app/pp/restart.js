/**
 * PixelPipeline: 工作台有更新，重启才生效, on this page (not part of upstream anormal-vfx-pix). How it works: pixel/shared/life.js, which the server hands out as
 * /pp-shared/life.js; without it (this folder alone) nothing happens. rig-stage.js calls watchLife() when the page has started.
 * Effects are saved by themselves a second after the last change; here that is done before a restart. The open tabs come back after loading the page again.
 */
const TABS_SS = "pp.tabs";
let touched = false;
for (const e of ["pointerdown", "keydown"]) document.addEventListener(e, () => { touched = true; }, true);

const shown = e => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden";
/** a window is open: the curve editor, the sketch pad, the export window … */
const windowOpen = () => [...document.querySelectorAll('[class*="modal"], [class*="backdrop"], dialog[open]')].some(e => !e.closest(".life-ask") && shown(e) && getComputedStyle(e).position === "fixed");

const ask = ({ title, text, yes, danger }) => new Promise(resolve => {
  const el = (tag, cls, ...kids) => { const e = document.createElement(tag); e.className = cls; e.append(...kids); return e; }, no = el("button", "tbtn", "先不"), ok = el("button", `tbtn ${danger ? "danger" : "primary"}`, yes);
  const m = el("div", "life-ask", el("div", "life-ask-box glass", el("b", "", title), el("div", "", text), el("div", "life-ask-foot", no, ok)));
  ok.dataset.act = "life-yes";
  const end = v => { m.remove(); resolve(v); };
  no.addEventListener("click", () => end(false));
  ok.addEventListener("click", () => end(true));
  document.body.append(m);
  ok.focus();
});

/** the tabs from before the page was loaded again → true when they are open */
export async function tabsBack(H) {
  let was = null;
  try { was = JSON.parse(sessionStorage.getItem(TABS_SS)); } catch { /* none */ }
  sessionStorage.removeItem(TABS_SS);
  if (!was?.paths?.length) return false;
  for (const p of was.paths) await H.openFile(p);
  if (H.tabs.getTab(was.active)) H.tabs.switchTab(was.active);
  return H.tabs.tabs.length > 0;
}

export async function watchLife(H) {
  let life;
  try { life = await import("/pp-shared/life.js"); } catch { return; }
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = new URL("./restart.css", import.meta.url).href;
  document.head.append(link);
  life.startLife({
    info: "/api/pp/info", restart: "/api/pp/restart", btn: { all: "tbtn sm", primary: "primary", ghost: "ghost" }, ask, toast: t => H.toast(t),
    put: box => document.body.append(box),
    untouched: () => !touched,
    inHand() {
      if (windowOpen()) return { what: "有一个窗口还开着" };
      const dirty = H.tabs.tabs.filter(t => t.dirty || t.saving);
      return dirty.length ? { what: "特效还在自动保存", quiet: true, save: async () => (await Promise.all(dirty.map(t => H.fsClient.saveNow(t.path, t.store.file)))).every(Boolean) } : null;
    },
    load() {
      sessionStorage.setItem(TABS_SS, JSON.stringify({ paths: H.tabs.tabs.map(t => t.path), active: H.tabs.activePath }));
      location.reload();
    }
  });
}
