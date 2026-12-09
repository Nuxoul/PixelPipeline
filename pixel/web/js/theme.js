/**
 * Dark is the default; light only when he chose it (pp.theme, set before the first picture in index.html). Every window of the workbench goes along, also the effects page:
 * it is on another port and can't see pp.theme, but cookies don't know ports. pp_theme = what he chose last in either page, pp_pixel = where this page is (for its way back).
 *   theme() → "dark" | "light"      setTheme(t)      onTheme(f)   f(t) after a change (canvases that draw with colours of their own)      themeButton() → the switch
 */
import { h } from "./util.js";
import { icon } from "./icons.js";

const fans = new Set(), root = document.documentElement;
export const theme = () => (root.dataset.theme === "light" ? "light" : "dark");
function put(t) { if (t === "light") root.dataset.theme = "light"; else delete root.dataset.theme; for (const f of fans) f(t); }
const keep = (k, v) => { document.cookie = `${k}=${encodeURIComponent(v)}; path=/; max-age=31536000; SameSite=Strict`; }, kept = () => /(?:^|; )pp_theme=(light|dark)/.exec(document.cookie)?.[1];
keep("pp_pixel", location.origin); if (!kept()) keep("pp_theme", theme());
const look = () => { const t = kept(); if (t && t !== theme()) { try { localStorage.setItem("pp.theme", t); } catch { /* only for now */ } put(t); } };
window.addEventListener("focus", look); document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") look(); });
export function setTheme(t) { keep("pp_theme", t); try { localStorage.setItem("pp.theme", t); } catch { /* only for now */ } put(t); }
export const onTheme = f => { fans.add(f); return () => fans.delete(f); };
window.addEventListener("storage", e => { if (e.key === "pp.theme") put(e.newValue === "light" ? "light" : "dark"); });

export function themeButton() {
  const b = h("button", { type: "button", class: "btn ghost icon-only sm", "data-act": "theme", onclick: () => setTheme(theme() === "light" ? "dark" : "light") });
  const draw = () => { const light = theme() === "light"; b.replaceChildren(icon(light ? "moon" : "sun", 15)); b.title = light ? "换成深色" : "换成浅色"; b.setAttribute("aria-label", b.title); };
  draw(); onTheme(draw);
  return b;
}
