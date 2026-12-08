/**
 * 工作台有更新，重启才生效: this page's part of /shared/life.js (there it says how it works).
 * A page module may export   unsaved() → null | { what: 中文, save?: async () => boolean, quiet?: save without asking }   and   bookmark() → the address that
 * brings him back to the same place. Without unsaved(), everything he typed or did in a window since the page was opened counts.
 */
import { startLife } from "/shared/life.js";
import { h, toast, modal } from "./util.js";

let touched = false;       // typed, or a window was open, since this page was opened
let everTouched = false;   // anything at all since it was loaded

/** another page was opened (app.js): nothing done on it yet */
export function pageOpened() { touched = false; }

const ask = ({ title, text, yes, danger }) => new Promise(resolve => {
  let v = false;
  const m = modal(title, { onClose: () => resolve(v) });
  m.body.append(h("div", {}, text), h("div", { class: "modal-foot" }, h("span", { class: "grow" }),
    h("button", { class: "btn", onclick: () => m.close() }, "先不"), h("button", { class: `btn ${danger ? "danger" : "primary"}`, "data-act": "life-yes", onclick: () => { v = true; m.close(); } }, yes)));
});

/** current: () => the module of the page that is open */
export function watchLife(current) {
  const mark = () => { touched = everTouched = true; };
  for (const e of ["input", "change", "drop", "paste"]) document.getElementById("main").addEventListener(e, mark, true);
  document.addEventListener("pointerdown", e => { if (e.target.closest?.("#main, .modal-mask")) everTouched = true; }, true);
  document.addEventListener("keydown", () => { everTouched = true; }, true);
  // (the questions asked here don't count)
  new MutationObserver(l => queueMicrotask(() => { if (l.some(m => [...m.addedNodes].some(n => n.classList?.contains("modal-mask") && !n.querySelector('[data-act="life-yes"]')))) mark(); })).observe(document.body, { childList: true });
  return startLife({
    info: "/api/info", restart: "/api/restart", btn: { all: "btn sm", primary: "primary", ghost: "ghost" }, ask, toast,
    put: box => document.getElementById("vfx-link").before(box),
    untouched: () => !everTouched,
    inHand() {
      const p = current();
      return (p?.unsaved ? p.unsaved() : touched ? { what: "这一页你填过、改过的东西还没存" } : null) || (document.querySelector(".modal-mask") ? { what: "有一个窗口还开着" } : null);
    },
    load() {
      const to = current()?.bookmark?.();
      if (to) history.replaceState(null, "", to);
      location.reload();
    }
  });
}
