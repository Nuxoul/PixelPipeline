/**
 * Router: #/<page>/<arg>?k=v — each page module exports render(el, ctx) and optionally leave() and
 * mayLeave(go): false = stay (unsaved work; the page asks the user and calls go() when leaving is fine).
 * unsaved() and bookmark(): what restart.js asks before it loads the page again.
 * The top bar has 素材, 出图, 设置; the two pages of a character (#/character/<id>, #/rig/<id>) belong to 素材. Without an id they are the tab 人物 there.
 */
import { h, api, leavePage } from "./util.js";
import { icon } from "./icons.js";
import { watchLife, pageOpened } from "./restart.js";
import { themeButton } from "./theme.js";
import { openShortcuts } from "./shortcuts.js";

const PAGES = [
  { id: "library", title: "素材", ico: "library", load: () => import("./library.js") },
  { id: "generate", title: "出图", ico: "sparkle", load: () => import("./generate.js") },
  { id: "settings", title: "设置", ico: "settings", load: () => import("./settings.js") },
  { id: "character", under: "library", load: () => import("./character.js") },
  { id: "rig", under: "library", load: () => import("./rig.js") }
];

let current = null;
watchLife(() => current);

const nav = document.getElementById("nav");
const main = document.getElementById("main");
let shownUrl = location.href;   // the address of the page on screen

for (const p of PAGES) if (!p.under) {
  nav.append(h("a", { href: `#/${p.id}`, "data-page": p.id }, icon(p.ico, 15), h("span", {}, p.title)));
}

document.getElementById("top-tools").append(themeButton(), h("button", { type: "button", class: "btn ghost sm", "data-act": "keys", title: "所有快捷键 (?)", onclick: openShortcuts }, icon("keyboard", 15), "快捷键"));
document.addEventListener("keydown", e => { if (e.key === "?" && !e.ctrlKey && !e.altKey && !e.defaultPrevented && !e.target.closest?.("input, textarea, select, [contenteditable]") && !document.querySelector(".modal-mask")) { e.preventDefault(); openShortcuts(); } });

async function route() {
  const target = location.href;
  if (target !== shownUrl && current?.mayLeave && !current.mayLeave(() => { location.href = target; })) {
    history.replaceState(null, "", shownUrl);
    return;
  }
  // (the lists of characters were pages of their own once)
  if (/^#\/(character|rig)\/?(\?|$)/.test(location.hash)) history.replaceState(null, "", "#/library?kind=character");
  shownUrl = location.href;
  const raw = location.hash.replace(/^#\/?/, "") || "library";
  const [pathPart, queryPart = ""] = raw.split("?");
  const [pageId, ...rest] = pathPart.split("/");
  const page = PAGES.find(p => p.id === pageId) || PAGES[0];
  for (const a of nav.children) {
    const active = a.dataset.page === (page.under || page.id);
    a.classList.toggle("on", active);
    a.setAttribute("aria-current", active ? "page" : "false");
  }
  try { current?.leave?.(); } catch {}
  leavePage();
  pageOpened();
  main.innerHTML = "";
  const el = h("div", { class: `page page-${page.id}` });
  main.append(el);
  try {
    current = await page.load();
    await current.render(el, { arg: rest.map(decodeURIComponent).join("/"), query: Object.fromEntries(new URLSearchParams(queryPart)) });
  } catch (err) {
    console.error(err);
    el.append(h("div", { class: "card" },
      h("div", { class: "callout err" }, icon("warn", 16), h("span", {}, `这一页出错了：${err.message}`))));
  }
}

window.addEventListener("hashchange", route);
api("/api/info", { keep: true }).then(info => { document.getElementById("vfx-link").href = info.vfxUrl; }).catch(() => {});
// the app's own window: links to the other workbench open in a window of the same kind
document.addEventListener("click", async e => {
  const a = e.target.closest?.('a[target="_blank"]');
  if (!a || e.defaultPrevented || !matchMedia("(display-mode: standalone)").matches || !document.getElementById("vfx-link").href || new URL(a.href).origin !== new URL(document.getElementById("vfx-link").href).origin) return;
  e.preventDefault();
  const look = `popup,width=${Math.min(1500, screen.availWidth)},height=${Math.min(940, screen.availHeight)}`;
  // (the top link: the window that is open already, as it is)
  if (a.id !== "vfx-link") { window.open(a.href, "_blank", look); return; }
  const w = window.open("", "pp-vfx", look);
  let blank = false;
  try { blank = w.location.href === "about:blank"; } catch { /* the workbench itself */ }
  if (blank) w.location.href = a.href;
  w.focus();
});
route().finally(() => {
  // the two pages of a character are the biggest: loaded while he is still looking for one
  const ahead = () => { for (const id of ["character", "rig"]) PAGES.find(p => p.id === id).load().catch(() => null); };
  setTimeout(() => (window.requestIdleCallback ? requestIdleCallback(ahead, { timeout: 3000 }) : ahead()), 400);
});
