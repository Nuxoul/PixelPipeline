/** Router: #/<page>/<arg>?k=v — each page module exports render(el, ctx) and optionally leave(). */
import { h, api } from "./util.js";

const PAGES = [
  { id: "generate", title: "出图", load: () => import("./generate.js") },
  { id: "character", title: "人物动画", load: () => import("./character.js") },
  { id: "library", title: "素材库", load: () => import("./library.js") },
  { id: "settings", title: "设置", load: () => import("./settings.js") }
];

const nav = document.getElementById("nav");
const main = document.getElementById("main");
let current = null;

for (const p of PAGES) nav.append(h("a", { href: `#/${p.id}`, "data-page": p.id }, p.title));

async function route() {
  const raw = location.hash.replace(/^#\/?/, "") || "generate";
  const [pathPart, queryPart = ""] = raw.split("?");
  const [pageId, ...rest] = pathPart.split("/");
  const page = PAGES.find(p => p.id === pageId) || PAGES[0];
  for (const a of nav.children) a.classList.toggle("on", a.dataset.page === page.id);
  try { current?.leave?.(); } catch {}
  main.innerHTML = "";
  const el = h("div", { class: `page page-${page.id}` });
  main.append(el);
  try {
    current = await page.load();
    await current.render(el, { arg: rest.map(decodeURIComponent).join("/"), query: Object.fromEntries(new URLSearchParams(queryPart)) });
  } catch (err) {
    console.error(err);
    el.append(h("div", { class: "card err" }, `这一页出错了：${err.message}`));
  }
}

window.addEventListener("hashchange", route);
api("/api/info").then(info => { document.getElementById("vfx-link").href = info.vfxUrl; }).catch(() => {});
route();
